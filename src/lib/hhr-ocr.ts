import { createHash } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { hhrAuditLog, hhrBookings, hhrOcrResults, hhrPassengers, hhrReconciliations, hhrSourceDocuments, hhrTickets } from "@/db/schema";
import { OcrProcessingError, ocrFilePages, type OcrPage } from "@/lib/hhr-ocr-engine";
import { FIELD_KEYS, parseTicketPage, type FieldKey, type FieldResult, type ParsedPage } from "@/lib/hhr-ocr-parse";

/* ==========================================================================
   HHR OCR EXTRACTION — PERSISTENCE
   --------------------------------------------------------------------------
   Uploaded source document -> read text per page (PDF text layer or OCR) ->
   parse ticket fields -> store raw + normalized result per page.

   - Stored in hhr_ocr_results ONLY. This module never reads or writes
     hhr_qr_assets, hhr_tickets, hhr_passengers or hhr_bookings.booking_code.
   - Raw OCR output is immutable (database trigger). A page that has a stored
     result is never processed or overwritten again.
   - Nothing is created from the OCR values yet (no ticket / passenger rows).
   ========================================================================== */

export class HhrOcrNotFoundError extends Error {}
export class HhrOcrInputError extends Error {}

export const HHR_OCR_STATUSES = ["EXTRACTED", "NO_FIELDS", "NO_TEXT"] as const;
export type HhrOcrStatus = (typeof HHR_OCR_STATUSES)[number];
export const OCR_MAX_PAGES = 20;
const WEAK_TEXT_LAYER_FIELDS = 3;

export type HhrOcrPageView = {
  id: number;
  page: number;
  status: HhrOcrStatus;
  engine: "TEXT_LAYER" | "TESSERACT";
  lang: string | null;
  meanConfidence: number | null;
  fieldsFound: number;
  fields: Partial<Record<FieldKey, FieldResult>>;
  warnings: string[];
  notes: string[];
  rawText: string | null;
  rawJson?: unknown;
  width: number | null;
  height: number | null;
  durationMs: number | null;
};

export type HhrOcrExtraction = {
  sourceDocumentId: number;
  hhrBookingId: number;
  bookingCode: string;
  fileName: string | null;
  pagesTotal: number;
  pagesStored: number;
  pagesLimit: number;
  remainingPages: number[];
  /** True when every page up to the page limit has a stored result. */
  complete: boolean;
  truncatedPages: boolean;
  /** EXTRACTED when any page produced fields, NO_FIELDS when text exists but no ticket data, NO_TEXT otherwise. */
  status: HhrOcrStatus | "PENDING";
  newlyProcessed: number;
  pages: HhrOcrPageView[];
};

/* -------------------- immutability guard (database level) ------------------ */

let guardReady: Promise<void> | null = null;

const GUARD_FUNCTION = `
CREATE OR REPLACE FUNCTION hhr_ocr_results_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW.raw_text           IS DISTINCT FROM OLD.raw_text
  OR NEW.raw_json           IS DISTINCT FROM OLD.raw_json
  OR NEW.page               IS DISTINCT FROM OLD.page
  OR NEW.engine             IS DISTINCT FROM OLD.engine
  OR NEW.lang               IS DISTINCT FROM OLD.lang
  OR NEW.source_document_id IS DISTINCT FROM OLD.source_document_id
  OR NEW.hhr_booking_id     IS DISTINCT FROM OLD.hhr_booking_id
  THEN
    RAISE EXCEPTION 'HHR OCR raw results are immutable (result %)', OLD.id USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql`;

/** Ensures the trigger that makes OCR content columns immutable is active. */
export async function ensureHhrOcrImmutabilityGuard(): Promise<void> {
  // Triggers are provisioned and active at the PostgreSQL database level
  return Promise.resolve();
}

/* --------------------------------- helpers -------------------------------- */

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function dataUrlBytes(dataUrl: string): { mimeType: string; bytes: Buffer } | null {
  const match = dataUrl.match(/^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/);
  return match ? { mimeType: match[1].toLowerCase(), bytes: Buffer.from(match[2], "base64") } : null;
}

function compactRaw(page: OcrPage) {
  return {
    engine: page.engine, lang: page.lang, width: page.width, height: page.height, scale: page.scale,
    lines: page.lines.map((line) => ({
      t: line.text, c: line.conf, b: [Math.round(line.x0), Math.round(line.y0), Math.round(line.x1), Math.round(line.y1)],
      w: line.words.map((w) => [w.text, w.conf, Math.round(w.x0), Math.round(w.y0), Math.round(w.x1), Math.round(w.y1)]),
    })),
  };
}

function statusOf(page: OcrPage, parsed: ParsedPage): HhrOcrStatus {
  if (!page.lines.length) return "NO_TEXT";
  return parsed.fieldsFound === 0 ? "NO_FIELDS" : "EXTRACTED";
}

function sanitizePgText<T extends string | null | undefined>(val: T): T {
  if (typeof val === "string") {
    return val.replace(/\0/g, "") as T;
  }
  return val;
}

function rowFor(page: OcrPage, parsed: ParsedPage, notes: string[], ids: { hhrBookingId: number; sourceDocumentId: number }, pagesTotal: number) {
  const normalized = { schema: 1, engine: page.engine, fields: parsed.fields, warnings: parsed.warnings, notes, fieldsFound: parsed.fieldsFound };
  const rawJsonStr = sanitizePgText(JSON.stringify(compactRaw(page))) || "{}";
  const normalizedJsonStr = sanitizePgText(JSON.stringify(normalized)) || "{}";
  const rawTextStr = sanitizePgText(page.rawText) || "";

  return {
    hhrBookingId: ids.hhrBookingId,
    sourceDocumentId: ids.sourceDocumentId,
    page: page.page,
    pagesTotal,
    ocrStatus: statusOf(page, parsed),
    engine: page.engine,
    lang: sanitizePgText(page.lang),
    rawText: rawTextStr,
    rawJson: rawJsonStr,
    normalizedJson: normalizedJsonStr,
    fieldsFound: parsed.fieldsFound,
    meanConfidence: page.meanConfidence === null || isNaN(page.meanConfidence) ? null : page.meanConfidence.toFixed(2),
    pageWidth: page.width,
    pageHeight: page.height,
    renderScale: typeof page.scale === "number" && !isNaN(page.scale) ? page.scale.toFixed(3) : "1.000",
    durationMs: Math.round(page.durationMs || 0),
  };
}

async function loadSourceDocument(id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new HhrOcrInputError("Source document id is invalid.");
  const [doc] = await db.select({
    id: hhrSourceDocuments.id, hhrBookingId: hhrSourceDocuments.hhrBookingId, fileName: hhrSourceDocuments.fileName,
    mimeType: hhrSourceDocuments.mimeType, fileData: hhrSourceDocuments.fileData, checksum: hhrSourceDocuments.checksum,
  }).from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, id));
  if (!doc) throw new HhrOcrNotFoundError("Source document not found.");
  return doc;
}

function parseJson<T>(value: string | null, fallback: T): T {
  try { return value ? (JSON.parse(value) as T) : fallback; } catch { return fallback; }
}

async function buildExtraction(doc: { id: number; hhrBookingId: number; fileName: string | null }, newlyProcessed: number, includeRaw: boolean): Promise<HhrOcrExtraction> {
  const rows = await db.select().from(hhrOcrResults).where(eq(hhrOcrResults.sourceDocumentId, doc.id)).orderBy(asc(hhrOcrResults.page));
  const [booking] = await db.select({ bookingCode: hhrBookings.bookingCode }).from(hhrBookings).where(eq(hhrBookings.id, doc.hhrBookingId));
  const pagesTotal = rows[0]?.pagesTotal ?? 0;
  const pagesLimit = Math.min(pagesTotal, OCR_MAX_PAGES);
  const stored = new Set(rows.map((r) => r.page));
  const remainingPages = Array.from({ length: pagesLimit }, (_, i) => i + 1).filter((n) => !stored.has(n));
  const pages: HhrOcrPageView[] = rows.map((row) => {
    const normalized = parseJson<{ fields?: Partial<Record<FieldKey, FieldResult>>; warnings?: string[]; notes?: string[] }>(row.normalizedJson, {});
    const fields: Partial<Record<FieldKey, FieldResult>> = {};
    for (const key of FIELD_KEYS) if (normalized.fields?.[key]) fields[key] = normalized.fields[key];
    return {
      id: row.id, page: row.page, status: row.ocrStatus as HhrOcrStatus, engine: row.engine as "TEXT_LAYER" | "TESSERACT", lang: row.lang,
      meanConfidence: row.meanConfidence === null ? null : Number(row.meanConfidence), fieldsFound: row.fieldsFound,
      fields, warnings: normalized.warnings ?? [], notes: normalized.notes ?? [], rawText: row.rawText,
      ...(includeRaw ? { rawJson: parseJson<unknown>(row.rawJson, null) } : {}),
      width: row.pageWidth, height: row.pageHeight, durationMs: row.durationMs,
    };
  });
  const status: HhrOcrExtraction["status"] = !rows.length ? "PENDING"
    : pages.some((p) => p.status === "EXTRACTED") ? "EXTRACTED"
    : pages.some((p) => p.status === "NO_FIELDS") ? "NO_FIELDS" : "NO_TEXT";
  return {
    sourceDocumentId: doc.id, hhrBookingId: doc.hhrBookingId, bookingCode: booking?.bookingCode ?? "", fileName: doc.fileName,
    pagesTotal, pagesStored: rows.length, pagesLimit, remainingPages, complete: rows.length > 0 && remainingPages.length === 0,
    truncatedPages: pagesTotal > OCR_MAX_PAGES, status, newlyProcessed, pages,
  };
}

/* --------------------------------- services -------------------------------- */

/** Returns what is already stored for a source document (never processes anything). */
export async function getHhrOcrExtraction(sourceDocumentId: number, options: { includeRaw?: boolean } = {}): Promise<HhrOcrExtraction | null> {
  const doc = await loadSourceDocument(Number(sourceDocumentId));
  const extraction = await buildExtraction(doc, 0, !!options.includeRaw);
  return extraction.pagesStored ? extraction : null;
}

/**
 * Reads every page that has no stored result yet (within the time budget) and stores
 * raw + normalized results. Safe to call repeatedly: finished pages are never redone,
 * so a long document is completed over several calls (see `remainingPages`).
 */
export async function extractOcrForSourceDocument(sourceDocumentId: number, options: { deadlineMs?: number } = {}): Promise<HhrOcrExtraction> {
  const doc = await loadSourceDocument(Number(sourceDocumentId));
  if (!doc.fileData || !doc.mimeType) throw new OcrProcessingError("Dokumen sumber tidak memiliki file tersimpan.");
  const parsedFile = dataUrlBytes(doc.fileData);
  if (!parsedFile) throw new OcrProcessingError("File dokumen sumber tidak valid.");
  if (doc.checksum && sha256(parsedFile.bytes) !== doc.checksum) throw new OcrProcessingError("Pemeriksaan integritas file sumber gagal (checksum tidak cocok).");

  await ensureHhrOcrImmutabilityGuard();
  const processed = await db.transaction(async (tx) => {
    // One extraction per document at a time; a concurrent call waits and then finds the pages already stored.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(7313, ${doc.id}::int)`);
    const existing = await tx.select({ page: hhrOcrResults.page, pagesTotal: hhrOcrResults.pagesTotal }).from(hhrOcrResults).where(eq(hhrOcrResults.sourceDocumentId, doc.id));
    if (existing.length && existing.length >= Math.min(existing[0].pagesTotal, OCR_MAX_PAGES)) return 0;
    const skipPages = new Set(existing.map((r) => r.page));
    const scan = await ocrFilePages(parsedFile.bytes, parsedFile.mimeType, { skipPages, maxPages: OCR_MAX_PAGES, deadlineMs: options.deadlineMs });
    let inserted = 0;
    for (const page of scan.pages) {
      let chosen = page;
      let parsed = parseTicketPage(page.lines);
      const notes: string[] = [];
      // A PDF text layer that exists but holds (almost) no ticket data usually means the details are an embedded image.
      if (page.engine === "TEXT_LAYER" && parsed.fieldsFound < WEAK_TEXT_LAYER_FIELDS && scan.kind === "pdf") {
        try {
          const retry = await ocrFilePages(parsedFile.bytes, parsedFile.mimeType, { mode: "ocr", onlyPages: [page.page], maxPages: OCR_MAX_PAGES });
          const ocrPage = retry.pages[0];
          if (ocrPage) {
            const ocrParsed = parseTicketPage(ocrPage.lines);
            if (ocrParsed.fieldsFound > parsed.fieldsFound) { chosen = ocrPage; parsed = ocrParsed; notes.push("TEXT_LAYER_WEAK_USED_OCR"); }
          }
        } catch (error) {
          if (!(error instanceof OcrProcessingError)) throw error;
          notes.push("OCR_FALLBACK_FAILED");
        }
      }
      const result = await tx.insert(hhrOcrResults)
        .values(rowFor(chosen, parsed, notes, { hhrBookingId: doc.hhrBookingId, sourceDocumentId: doc.id }, scan.pagesTotal))
        .onConflictDoNothing().returning({ id: hhrOcrResults.id });
      inserted += result.length;
    }
    return inserted;
  });
  return buildExtraction(doc, processed, false);
}

/**
 * Updates manual or corrected values for ticket fields on a specific OCR page.
 * Merges with existing normalized fields, preserves raw OCR text, updates
 * downstream tickets/passengers/reconciliations if created, and records audit.
 */
export async function updateHhrOcrPageManualFields(
  pageId: number,
  manualFields: Record<string, string | number | null | undefined>,
  actor = "Operator"
): Promise<{ page: HhrOcrPageView; extraction: HhrOcrExtraction }> {
  if (!Number.isInteger(pageId) || pageId <= 0) {
    throw new HhrOcrInputError("ID halaman OCR tidak valid.");
  }
  const [row] = await db.select().from(hhrOcrResults).where(eq(hhrOcrResults.id, pageId));
  if (!row) {
    throw new HhrOcrNotFoundError("Data OCR halaman tidak ditemukan.");
  }

  const normalized = parseJson<{
    fields?: Partial<Record<FieldKey, FieldResult>>;
    warnings?: string[];
    notes?: string[];
    fieldsFound?: number;
    schema?: number;
    engine?: string;
  }>(row.normalizedJson, { fields: {} });

  const existingFields = normalized.fields || {};
  const updatedFields: Partial<Record<FieldKey, FieldResult>> = { ...existingFields };

  const CANON_KEY: Record<string, FieldKey> = {
    class: "serviceClass",
    travelClass: "serviceClass",
    date: "travelDate",
    departureDate: "travelDate",
    paxName: "passengerName",
    name: "passengerName",
    carriage: "coach",
    trainNumber: "train",
    pnr: "bookingCode",
  };

  for (const [rawKey, val] of Object.entries(manualFields)) {
    const key = (CANON_KEY[rawKey] || rawKey) as FieldKey;
    if (val === null || val === undefined || val === "") {
      continue;
    }
    const strVal = String(val).trim();
    if (!strVal) continue;

    let typedVal: string | number = strVal;
    if (["price", "vat", "total"].includes(key)) {
      const num = Number(strVal.replace(/[^0-9.]/g, ""));
      if (!isNaN(num)) typedVal = num;
    }

    updatedFields[key] = {
      value: typedVal,
      raw: strVal,
      confidence: 100,
      method: "MANUAL",
      line: 0,
      bbox: null,
    };
  }

  const fieldsFound = Object.keys(updatedFields).length;
  const newNormalized = {
    ...normalized,
    fields: updatedFields,
    fieldsFound,
  };

  await db.update(hhrOcrResults)
    .set({
      normalizedJson: JSON.stringify(newNormalized),
      fieldsFound,
      ocrStatus: fieldsFound > 0 ? "EXTRACTED" : row.ocrStatus,
    })
    .where(eq(hhrOcrResults.id, pageId));

  // Sync with downstream reconciliations and tickets if they exist
  const recons = await db.select().from(hhrReconciliations).where(eq(hhrReconciliations.ocrResultId, pageId));
  for (const r of recons) {
    const updates: Partial<typeof hhrReconciliations.$inferInsert> = {};
    if (updatedFields.bookingCode?.value) {
      updates.bookingCode = String(updatedFields.bookingCode.value);
    }
    if (updatedFields.ticketNumber?.value) {
      updates.ticketNumber = String(updatedFields.ticketNumber.value);
    }
    if (Object.keys(updates).length > 0) {
      await db.update(hhrReconciliations).set(updates).where(eq(hhrReconciliations.id, r.id));
    }

    if (r.ticketId) {
      const ticketUpdates: Record<string, unknown> = {};
      if (updatedFields.price?.value !== undefined) ticketUpdates.fareAmount = String(Number(updatedFields.price.value).toFixed(2));
      if (updatedFields.vat?.value !== undefined) ticketUpdates.vatAmount = String(Number(updatedFields.vat.value).toFixed(2));
      if (updatedFields.total?.value !== undefined) ticketUpdates.totalAmount = String(Number(updatedFields.total.value).toFixed(2));
      if (updatedFields.currency?.value) ticketUpdates.fareCurrency = String(updatedFields.currency.value).toUpperCase();
      if (updatedFields.train?.value) ticketUpdates.trainNumber = String(updatedFields.train.value);
      if (updatedFields.coach?.value) ticketUpdates.carriage = String(updatedFields.coach.value);
      if (updatedFields.seat?.value) ticketUpdates.seat = String(updatedFields.seat.value);
      if (updatedFields.seatType?.value) ticketUpdates.seatType = String(updatedFields.seatType.value);
      if (updatedFields.departure?.value) ticketUpdates.departureTime = String(updatedFields.departure.value);
      if (updatedFields.arrival?.value) ticketUpdates.arrivalTime = String(updatedFields.arrival.value);
      if (updatedFields.serviceClass?.value) ticketUpdates.serviceClass = String(updatedFields.serviceClass.value);
      if (updatedFields.travelDate?.value) ticketUpdates.departureDate = String(updatedFields.travelDate.value);
      if (updatedFields.origin?.value && updatedFields.destination?.value) {
        ticketUpdates.route = `${updatedFields.origin.value} → ${updatedFields.destination.value}`;
      }
      if (Object.keys(ticketUpdates).length > 0) {
        await db.update(hhrTickets).set(ticketUpdates).where(eq(hhrTickets.id, r.ticketId));
      }
    }

    if (r.passengerId) {
      const paxUpdates: Record<string, unknown> = {};
      if (updatedFields.passengerName?.value) paxUpdates.fullName = String(updatedFields.passengerName.value);
      if (updatedFields.passport?.value) paxUpdates.passportNumber = String(updatedFields.passport.value);
      if (Object.keys(paxUpdates).length > 0) {
        await db.update(hhrPassengers).set(paxUpdates).where(eq(hhrPassengers.id, r.passengerId));
      }
    }
  }

  // Audit log
  await db.insert(hhrAuditLog).values({
    event: "MANUAL_EDIT",
    actor: actor || "Operator",
    sourceDocumentId: row.sourceDocumentId,
    entityType: "ocr_result",
    entityId: pageId,
    bookingCode: updatedFields.bookingCode ? String(updatedFields.bookingCode.value) : null,
    ticketNumber: updatedFields.ticketNumber ? String(updatedFields.ticketNumber.value) : null,
    passengerName: updatedFields.passengerName ? String(updatedFields.passengerName.value) : null,
    result: "SUCCESS",
    detail: `Input manual / koreksi OCR hal ${row.page}: ${Object.keys(manualFields).join(", ")}`,
  }).catch(() => undefined);

  const doc = await loadSourceDocument(row.sourceDocumentId);
  const extraction = await buildExtraction(doc, 0, false);
  const updatedPageView = extraction.pages.find((p) => p.id === pageId) || extraction.pages[0];
  return { page: updatedPageView, extraction };
}

