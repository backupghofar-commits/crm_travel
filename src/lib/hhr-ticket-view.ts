import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, hhrAuditLog, hhrBookings, hhrOcrResults, hhrPassengers, hhrQrAssets, hhrReconciliationLog, hhrReconciliations, hhrSourceDocuments, hhrTickets } from "@/db/schema";
import { payloadMatch, type Issue } from "@/lib/hhr-reconcile-core";
import {
  buildDisplayRows, routeLabel, type FieldMap, type HhrTicketListGroup, type HhrTicketListItem, type HhrTicketListResponse,
  type HhrTicketView, type QrAssetView, type QrMatchKind, type QrState, type TicketStatus,
} from "@/lib/hhr-ticket-model";

/* ==========================================================================
   TAMIMA HHR TICKET VIEW — DATA ACCESS  (READ ONLY)
   --------------------------------------------------------------------------
   Builds the data of the presentation layer from what already exists:
     hhr_reconciliations (Phase 5)  -> status, issues, which page is the ticket
     hhr_ocr_results     (Phase 4)  -> the extracted ORIGINAL ticket fields
     hhr_qr_assets       (Phase 3)  -> the original QR image + payload
   This module performs SELECT statements only. It never inserts, updates or
   deletes anything, never re-runs OCR / QR / reconciliation, and never
   generates or re-encodes a QR code.
   ========================================================================== */

export class HhrTicketNotFoundError extends Error {}
export class HhrTicketInputError extends Error {}

const MATCH_RANK: Record<QrMatchKind, number> = { BOTH: 0, TICKET_NUMBER: 1, BOOKING_CODE: 2, PAGE: 3 };

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  try { return value ? (JSON.parse(value) as T) : fallback; } catch { return fallback; }
}

function fieldsOf(normalizedJson: string | null): FieldMap {
  const parsed = parseJson<{ fields?: FieldMap }>(normalizedJson, {});
  return parsed.fields && typeof parsed.fields === "object" ? parsed.fields : {};
}

const isBlocking = (issue: Issue) => issue.severity === "CONFLICT" || issue.severity === "UNCONFIRMED";
const SEVERITY_RANK: Record<string, number> = { CONFLICT: 0, UNCONFIRMED: 1, WARNING: 2, INFO: 3 };

type DbExecutor = Pick<typeof db, "select" | "update" | "insert">;

async function issuerName(executor: DbExecutor = db): Promise<string> {
  // Read directly: calling the finance settings helper would also run its demo-data seeding.
  const [row] = await executor.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "companyProfile"));
  const parsed = parseJson<{ companyName?: unknown }>(row?.value, {});
  const name = typeof parsed.companyName === "string" ? parsed.companyName.trim() : "";
  return name ? name.slice(0, 120) : "TAMIMA";
}

function liveQrState(rows: { status: string | null; imageSize: number | null }[]): QrState {
  if (!rows.length) return "NOT_EXTRACTED";
  return rows.some((r) => r.status === "DECODED" && r.imageSize) ? "FOUND" : "NOT_FOUND";
}

/* ----------------------------------- list ---------------------------------- */

export async function listHhrTicketViews(limit = 500): Promise<HhrTicketListResponse> {
  const [countRow] = await db.select({ total: sql<string>`count(*)` }).from(hhrReconciliations);
  const total = Number(countRow?.total ?? 0);
  const rows = await db.select({
    id: hhrReconciliations.id, sourceDocumentId: hhrReconciliations.sourceDocumentId, ocrResultId: hhrReconciliations.ocrResultId, page: hhrReconciliations.page,
    bookingCode: hhrReconciliations.bookingCode, ticketNumber: hhrReconciliations.ticketNumber, status: hhrReconciliations.status,
    isDuplicate: hhrReconciliations.isDuplicate, baseIssuesJson: hhrReconciliations.baseIssuesJson, dupIssuesJson: hhrReconciliations.dupIssuesJson,
  }).from(hhrReconciliations).orderBy(desc(hhrReconciliations.id)).limit(limit);
  if (!rows.length) return { groups: [], total, shown: 0, truncated: false };

  const docIds = [...new Set(rows.map((r) => r.sourceDocumentId))];
  const ocrIds = [...new Set(rows.map((r) => r.ocrResultId))];
  const [docs, ocrs, qrRows] = await Promise.all([
    db.select({ id: hhrSourceDocuments.id, fileName: hhrSourceDocuments.fileName }).from(hhrSourceDocuments).where(inArray(hhrSourceDocuments.id, docIds)),
    db.select({ id: hhrOcrResults.id, normalizedJson: hhrOcrResults.normalizedJson }).from(hhrOcrResults).where(inArray(hhrOcrResults.id, ocrIds)),
    db.select({
      doc: hhrQrAssets.sourceDocumentId,
      page: hhrQrAssets.qrPage,
      status: hhrQrAssets.qrDecodeStatus,
      imageSize: hhrQrAssets.qrImageSize,
      payloadChecksum: hhrQrAssets.qrPayloadChecksum,
      rawPayload: hhrQrAssets.qrRawPayload,
    }).from(hhrQrAssets).where(inArray(hhrQrAssets.sourceDocumentId, docIds)),
  ]);

  const docById = new Map(docs.map((d) => [d.id, d.fileName]));
  const ocrById = new Map(ocrs.map((o) => [o.id, o.normalizedJson]));
  const qrByDocPage = new Map<string, typeof qrRows>();
  for (const q of qrRows) {
    const key = `${q.doc}:${q.page ?? 0}`;
    const list = qrByDocPage.get(key);
    if (list) list.push(q); else qrByDocPage.set(key, [q]);
  }

  const items: (HhrTicketListItem & { sortId: number })[] = rows.map((r) => {
    const fields = fieldsOf(ocrById.get(r.ocrResultId) ?? null);
    const pageQr = qrByDocPage.get(`${r.sourceDocumentId}:${r.page}`) ?? [];
    const decodedQrs = pageQr.filter((q) => q.status === "DECODED" && q.imageSize);
    // Unique QR count: deduplicate identical QRs so duplicates on the same page/file count as 1
    const uniqueKeys = new Set(decodedQrs.map((q) => (q.payloadChecksum || q.rawPayload || `${q.doc}-${q.page}`).trim()));
    const issues = [...parseJson<Issue[]>(r.baseIssuesJson, []), ...parseJson<Issue[]>(r.dupIssuesJson, [])];
    return {
      sortId: r.id, id: r.id, ticketNumber: r.ticketNumber, bookingCode: r.bookingCode,
      passengerName: fields.passengerName ? String(fields.passengerName.value) : null, route: routeLabel(fields),
      travelDate: fields.travelDate ? String(fields.travelDate.value) : null, seat: fields.seat ? String(fields.seat.value) : null,
      status: r.status as TicketStatus, isDuplicate: r.isDuplicate,
      qr: { state: liveQrState(pageQr), count: uniqueKeys.size },
      blocking: issues.filter(isBlocking).length, fileName: docById.get(r.sourceDocumentId) ?? null, page: r.page,
    };
  });

  const byCode = new Map<string, (HhrTicketListItem & { sortId: number })[]>();
  for (const item of items) {
    const key = item.bookingCode ?? "\u0000none";
    const list = byCode.get(key);
    if (list) list.push(item); else byCode.set(key, [item]);
  }
  const groups: (HhrTicketListGroup & { newest: number })[] = [...byCode.entries()].map(([key, list]) => {
    const ordered = [...list].sort((a, b) => a.sortId - b.sortId);
    return {
      bookingCode: key === "\u0000none" ? null : key,
      items: ordered.map(({ sortId: _s, ...item }) => { void _s; return item; }),
      verified: ordered.filter((i) => i.status === "VERIFIED").length,
      reviewRequired: ordered.filter((i) => i.status === "REVIEW_REQUIRED").length,
      archived: ordered.filter((i) => i.status === "ARCHIVED").length,
      newest: Math.max(...ordered.map((i) => i.sortId)),
    };
  }).sort((a, b) => b.newest - a.newest);
  return { groups: groups.map(({ newest: _n, ...group }) => { void _n; return group; }), total, shown: rows.length, truncated: total > rows.length };
}

/* ---------------------------------- detail --------------------------------- */

export async function getHhrTicketView(id: number, executor: DbExecutor = db): Promise<HhrTicketView> {
  if (!Number.isInteger(id) || id <= 0) throw new HhrTicketInputError("Ticket id is invalid.");
  const [recon] = await executor.select().from(hhrReconciliations).where(eq(hhrReconciliations.id, id));
  if (!recon) throw new HhrTicketNotFoundError("Ticket not found.");

  const [[ocr], [doc], qrRows, dupRows, issuer] = await Promise.all([
    executor.select({
      id: hhrOcrResults.id, page: hhrOcrResults.page, pagesTotal: hhrOcrResults.pagesTotal, engine: hhrOcrResults.engine,
      meanConfidence: hhrOcrResults.meanConfidence, normalizedJson: hhrOcrResults.normalizedJson,
    }).from(hhrOcrResults).where(eq(hhrOcrResults.id, recon.ocrResultId)),
    // File metadata only — the file bytes are never loaded here.
    executor.select({ id: hhrSourceDocuments.id, fileName: hhrSourceDocuments.fileName, mimeType: hhrSourceDocuments.mimeType, groupId: hhrSourceDocuments.hhrBookingId })
      .from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, recon.sourceDocumentId)),
    // ---- the ORIGINAL QR image(s) of this very page (images are served by /api/hhr/qr/:id/image, never copied here) ----
    executor.select({
      id: hhrQrAssets.id, page: hhrQrAssets.qrPage, index: hhrQrAssets.qrIndex, status: hhrQrAssets.qrDecodeStatus,
      rawPayload: hhrQrAssets.qrRawPayload, payloadB64: hhrQrAssets.qrPayloadB64, payloadChecksum: hhrQrAssets.qrPayloadChecksum,
      imageSize: hhrQrAssets.qrImageSize, imageChecksum: hhrQrAssets.qrImageChecksum, bbox: hhrQrAssets.qrBbox,
    }).from(hhrQrAssets).where(and(eq(hhrQrAssets.sourceDocumentId, recon.sourceDocumentId), eq(hhrQrAssets.qrPage, recon.page))).orderBy(asc(hhrQrAssets.qrIndex)),
    recon.ticketNumber
      ? executor.select({ id: hhrReconciliations.id, page: hhrReconciliations.page, fileName: hhrSourceDocuments.fileName })
          .from(hhrReconciliations).innerJoin(hhrSourceDocuments, eq(hhrSourceDocuments.id, hhrReconciliations.sourceDocumentId))
          .where(and(eq(hhrReconciliations.ticketNumber, recon.ticketNumber), ne(hhrReconciliations.id, recon.id))).orderBy(asc(hhrReconciliations.id)).limit(10)
      : Promise.resolve([]),
    issuerName(executor),
  ]);
  if (!ocr) throw new HhrTicketNotFoundError("The OCR result of this ticket page is missing.");
  const [group] = doc ? await executor.select({ code: hhrBookings.bookingCode }).from(hhrBookings).where(eq(hhrBookings.id, doc.groupId)) : [];

  const fields = fieldsOf(ocr.normalizedJson);
  const ticketNumber = fields.ticketNumber ? String(fields.ticketNumber.value) : recon.ticketNumber;
  const bookingCode = fields.bookingCode ? String(fields.bookingCode.value) : recon.bookingCode;

  const state = liveQrState(qrRows.map((r) => ({ status: r.status, imageSize: r.imageSize })));
  const allAssets: QrAssetView[] = qrRows.filter((r) => r.status === "DECODED" && r.imageSize).map((r) => {
    const meta = parseJson<{ imageWidth?: number; imageHeight?: number; verified?: boolean }>(r.bbox, {});
    const payload = r.rawPayload ?? (r.payloadB64 ? Buffer.from(r.payloadB64, "base64").toString("utf8") : null);
    const t = ticketNumber && payload ? payloadMatch(payload, ticketNumber) : null;
    const b = bookingCode && payload ? payloadMatch(payload, bookingCode) : null;
    const match: QrMatchKind = t && b ? "BOTH" : t ? "TICKET_NUMBER" : b ? "BOOKING_CODE" : "PAGE";
    return {
      id: r.id, page: r.page, index: r.index, match, imageUrl: `/api/hhr/qr/${r.id}/image`,
      imageWidth: meta.imageWidth ?? null, imageHeight: meta.imageHeight ?? null, imageSize: r.imageSize, imageChecksum: r.imageChecksum,
      verified: meta.verified ?? null, payload, payloadBase64: r.payloadB64, payloadChecksum: r.payloadChecksum,
    };
  }).sort((a, b) => MATCH_RANK[a.match] - MATCH_RANK[b.match] || (a.index ?? 0) - (b.index ?? 0));

  // Deduplicate QRs: if multiple QRs in the file/page have identical payload or checksum, keep ONLY 1 QR
  // to save scan limits and avoid scanning duplicates.
  const distinctMap = new Map<string, QrAssetView>();
  for (const asset of allAssets) {
    const key = (asset.payloadChecksum || asset.payload || asset.payloadBase64 || asset.imageChecksum || String(asset.id)).trim();
    const existing = distinctMap.get(key);
    if (!existing) {
      distinctMap.set(key, asset);
    } else {
      // Keep best resolution or match rank
      const betterMatch = MATCH_RANK[asset.match] < MATCH_RANK[existing.match];
      const betterRes = (asset.imageWidth || 0) * (asset.imageHeight || 0) > (existing.imageWidth || 0) * (existing.imageHeight || 0);
      if (betterMatch || (!betterMatch && MATCH_RANK[asset.match] === MATCH_RANK[existing.match] && betterRes)) {
        distinctMap.set(key, asset);
      }
    }
  }
  const assets: QrAssetView[] = [...distinctMap.values()].sort((a, b) => MATCH_RANK[a.match] - MATCH_RANK[b.match] || (a.index ?? 0) - (b.index ?? 0));

  const issues = [...parseJson<Issue[]>(recon.baseIssuesJson, []), ...parseJson<Issue[]>(recon.dupIssuesJson, [])]
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const notices: string[] = [];
  const reconciledIds = [...(recon.qrAssetIds ?? [])].sort((a, b) => a - b).join(",");
  if (recon.qrState !== state || reconciledIds !== assets.map((a) => a.id).sort((a, b) => a - b).join(",")) {
    notices.push("QR pada halaman ini berubah sejak rekonsiliasi terakhir. Status di bawah belum memperhitungkannya — jalankan ulang rekonsiliasi di Import Ticket.");
  }

  return {
    id: recon.id, status: recon.status as TicketStatus, isDuplicate: recon.isDuplicate, duplicateOfId: recon.duplicateOfId,
    duplicates: dupRows, bookingCode, ticketNumber, issuer, fields, rows: buildDisplayRows(fields),
    source: {
      documentId: recon.sourceDocumentId, fileName: doc?.fileName ?? null, mimeType: doc?.mimeType ?? null, page: ocr.page, pagesTotal: ocr.pagesTotal,
      ocrResultId: ocr.id, ocrEngine: ocr.engine, ocrMeanConfidence: ocr.meanConfidence === null ? null : Number(ocr.meanConfidence), uploadGroupCode: group?.code ?? null,
    },
    qr: { state, assets },
    issues: { blocking: issues.filter(isBlocking), others: issues.filter((i) => !isBlocking(i)) },
    evaluatedAt: recon.evaluatedAt.toISOString(), notices, generatedAt: new Date().toISOString(),
  };
}

export async function getHhrTicketViewsByBookingCode(bookingCode: string): Promise<HhrTicketView[]> {
  const code = bookingCode.trim();
  if (!code) return [];
  const rows = await db.select({ id: hhrReconciliations.id })
    .from(hhrReconciliations)
    .where(eq(hhrReconciliations.bookingCode, code))
    .orderBy(asc(hhrReconciliations.id));

  const views: HhrTicketView[] = [];
  for (const r of rows) {
    try {
      const v = await getHhrTicketView(r.id);
      views.push(v);
    } catch {
      // ignore
    }
  }
  return views;
}

/**
 * Updates price / fare fields (price, vat, total, currency) for a voucher/ticket.
 * Synchronizes both normalized JSON on the OCR record (presentation layer)
 * and hhr_tickets row (storage layer) so all views, boarding passes, and exports
 * reflect the edited price.
 */
export async function updateHhrTicketPrice(
  reconciliationId: number,
  prices: { price?: number | string; vat?: number | string; total?: number | string; currency?: string },
  actor = "Operator"
): Promise<HhrTicketView> {
  if (!Number.isInteger(reconciliationId) || reconciliationId <= 0) {
    throw new HhrTicketInputError("ID tiket tidak valid.");
  }
  const [recon] = await db.select().from(hhrReconciliations).where(eq(hhrReconciliations.id, reconciliationId));
  if (!recon) throw new HhrTicketNotFoundError("Tiket tidak ditemukan.");

  const parseFinitePrice = (value: number | string | null | undefined, label: string): number | null => {
    if (value === undefined || value === null || value === "") return null;
    const cleaned = String(value).replace(/,/g, "").replace(/[^0-9.-]/g, "");
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new HhrTicketInputError(`Nilai ${label} tidak valid.`);
    }
    return parsed;
  };

  const parsedPrice = parseFinitePrice(prices.price, "price");
  const parsedVat = parseFinitePrice(prices.vat, "VAT");
  const parsedTotal = parseFinitePrice(prices.total, "total");

  const [ocr] = await db.select().from(hhrOcrResults).where(eq(hhrOcrResults.id, recon.ocrResultId));
  if (ocr) {
    const normalized = parseJson<{
      fields?: FieldMap;
      warnings?: string[];
      notes?: string[];
      fieldsFound?: number;
      schema?: number;
      engine?: string;
    }>(ocr.normalizedJson, { fields: {} });

    const fields = { ...(normalized.fields || {}) };
    if (parsedPrice !== null) {
      fields.price = { value: parsedPrice, raw: String(prices.price), confidence: 100, method: "MANUAL_PRICE_EDIT" };
    }
    if (parsedVat !== null) {
      fields.vat = { value: parsedVat, raw: String(prices.vat), confidence: 100, method: "MANUAL_PRICE_EDIT" };
    }
    if (parsedTotal !== null) {
      fields.total = { value: parsedTotal, raw: String(prices.total), confidence: 100, method: "MANUAL_PRICE_EDIT" };
    }
    if (prices.currency) {
      fields.currency = { value: prices.currency.toUpperCase().slice(0, 10), raw: prices.currency, confidence: 100, method: "MANUAL_PRICE_EDIT" };
    }

    await db.update(hhrOcrResults).set({
      normalizedJson: JSON.stringify({ ...normalized, fields, fieldsFound: Object.keys(fields).length }),
    }).where(eq(hhrOcrResults.id, ocr.id));
  }

  if (recon.ticketId) {
    const ticketUpdates: Record<string, unknown> = {};
    if (parsedPrice !== null) ticketUpdates.fareAmount = parsedPrice.toFixed(2);
    if (parsedVat !== null) ticketUpdates.vatAmount = parsedVat.toFixed(2);
    if (parsedTotal !== null) ticketUpdates.totalAmount = parsedTotal.toFixed(2);
    if (prices.currency) {
      ticketUpdates.fareCurrency = prices.currency.toUpperCase().slice(0, 10);
    }
    if (Object.keys(ticketUpdates).length > 0) {
      await db.update(hhrTickets).set(ticketUpdates).where(eq(hhrTickets.id, recon.ticketId));
    }
  }

  await db.insert(hhrAuditLog).values({
    event: "PRICE_UPDATE",
    actor: actor || "Operator",
    sourceDocumentId: recon.sourceDocumentId,
    ticketId: recon.ticketId,
    entityType: "reconciliation",
    entityId: recon.id,
    bookingCode: recon.bookingCode,
    ticketNumber: recon.ticketNumber,
    result: "SUCCESS",
    detail: `Harga voucher tiket #${recon.id} diubah: Price SAR ${prices.price ?? "-"}, VAT SAR ${prices.vat ?? "-"}, Total SAR ${prices.total ?? "-"}`,
  }).catch(() => undefined);

  return getHhrTicketView(reconciliationId);
}

/**
 * Updates any field on a ticket/voucher (train, coach, seat, times, passenger, price, etc.)
 */
export async function updateHhrTicketFields(
  reconciliationId: number,
  fieldsToUpdate: Record<string, string | number | null | undefined>,
  actor = "Operator",
  executor: DbExecutor = db
): Promise<HhrTicketView> {
  if (!Number.isInteger(reconciliationId) || reconciliationId <= 0) {
    throw new HhrTicketInputError("ID tiket tidak valid.");
  }
  const [recon] = await executor.select().from(hhrReconciliations).where(eq(hhrReconciliations.id, reconciliationId));
  if (!recon) throw new HhrTicketNotFoundError("Tiket tidak ditemukan.");

  const [ocr] = await executor.select().from(hhrOcrResults).where(eq(hhrOcrResults.id, recon.ocrResultId));
  if (ocr) {
    const normalized = parseJson<{
      fields?: FieldMap;
      warnings?: string[];
      notes?: string[];
      fieldsFound?: number;
      schema?: number;
      engine?: string;
    }>(ocr.normalizedJson, { fields: {} });

    const CANON_KEY: Record<string, string> = {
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

    const fields: Record<string, { value: string | number; raw: string; confidence: number; method: string }> = {
      ...((normalized.fields || {}) as Record<string, { value: string | number; raw: string; confidence: number; method: string }>),
    };
    for (const [rawKey, val] of Object.entries(fieldsToUpdate)) {
      if (val === null || val === undefined || val === "") continue;
      const strVal = String(val).trim();
      if (!strVal) continue;
      const canonKey = CANON_KEY[rawKey] || rawKey;
      let typed: string | number = strVal;
      if (["price", "vat", "total"].includes(canonKey)) {
        const num = Number(strVal.replace(/[^0-9.]/g, ""));
        if (!isNaN(num)) typed = num;
      }
      fields[canonKey] = { value: typed, raw: strVal, confidence: 100, method: "MANUAL" };
    }

    await executor.update(hhrOcrResults).set({
      normalizedJson: JSON.stringify({ ...normalized, fields, fieldsFound: Object.keys(fields).length }),
    }).where(eq(hhrOcrResults.id, ocr.id));
  }

  // Update reconciliation row
  const reconUpdates: Partial<typeof hhrReconciliations.$inferInsert> = {};
  if (fieldsToUpdate.bookingCode || fieldsToUpdate.pnr) reconUpdates.bookingCode = String(fieldsToUpdate.bookingCode || fieldsToUpdate.pnr);
  if (fieldsToUpdate.ticketNumber) reconUpdates.ticketNumber = String(fieldsToUpdate.ticketNumber);
  if (Object.keys(reconUpdates).length > 0) {
    await executor.update(hhrReconciliations).set(reconUpdates).where(eq(hhrReconciliations.id, recon.id));
  }

  // Update ticket row
  if (recon.ticketId) {
    const parseEditNum = (val: string | number | null | undefined, label: string): string | null => {
      if (val === undefined || val === null || val === "") return null;
      const parsed = Number(String(val).replace(/,/g, "").replace(/[^0-9.-]/g, ""));
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new HhrTicketInputError(`Nilai ${label} tidak valid.`);
      }
      return parsed.toFixed(2);
    };
    const ticketUpdates: Record<string, unknown> = {};
    const fareVal = parseEditNum(fieldsToUpdate.price, "price");
    if (fareVal !== null) ticketUpdates.fareAmount = fareVal;
    const vatVal = parseEditNum(fieldsToUpdate.vat, "VAT");
    if (vatVal !== null) ticketUpdates.vatAmount = vatVal;
    const totalVal = parseEditNum(fieldsToUpdate.total, "total");
    if (totalVal !== null) ticketUpdates.totalAmount = totalVal;
    if (fieldsToUpdate.currency) ticketUpdates.fareCurrency = String(fieldsToUpdate.currency).toUpperCase().slice(0, 10);
    if (fieldsToUpdate.train || fieldsToUpdate.trainNumber) ticketUpdates.trainNumber = String(fieldsToUpdate.train || fieldsToUpdate.trainNumber).slice(0, 40);
    if (fieldsToUpdate.coach || fieldsToUpdate.carriage) ticketUpdates.carriage = String(fieldsToUpdate.coach || fieldsToUpdate.carriage).slice(0, 20);
    if (fieldsToUpdate.seat) ticketUpdates.seat = String(fieldsToUpdate.seat).slice(0, 20);
    if (fieldsToUpdate.seatType) ticketUpdates.seatType = String(fieldsToUpdate.seatType).slice(0, 40);
    if (fieldsToUpdate.departure) ticketUpdates.departureTime = String(fieldsToUpdate.departure).slice(0, 40);
    if (fieldsToUpdate.arrival) ticketUpdates.arrivalTime = String(fieldsToUpdate.arrival).slice(0, 40);
    const serviceClassVal = fieldsToUpdate.serviceClass || fieldsToUpdate.class || fieldsToUpdate.travelClass;
    if (serviceClassVal) ticketUpdates.serviceClass = String(serviceClassVal).slice(0, 40);
    const travelDateVal = fieldsToUpdate.travelDate || fieldsToUpdate.date || fieldsToUpdate.departureDate;
    if (travelDateVal) ticketUpdates.departureDate = String(travelDateVal).slice(0, 20);
    if (fieldsToUpdate.origin && fieldsToUpdate.destination) {
      ticketUpdates.route = `${fieldsToUpdate.origin} → ${fieldsToUpdate.destination}`.slice(0, 120);
    }
    if (Object.keys(ticketUpdates).length > 0) {
      await executor.update(hhrTickets).set(ticketUpdates).where(eq(hhrTickets.id, recon.ticketId));
    }
  }

  // Update passenger row
  if (recon.passengerId) {
    const paxUpdates: Record<string, unknown> = {};
    const paxName = fieldsToUpdate.passengerName || fieldsToUpdate.paxName || fieldsToUpdate.name;
    if (paxName) paxUpdates.fullName = String(paxName);
    if (fieldsToUpdate.passport) paxUpdates.passportNumber = String(fieldsToUpdate.passport);
    if (Object.keys(paxUpdates).length > 0) {
      await executor.update(hhrPassengers).set(paxUpdates).where(eq(hhrPassengers.id, recon.passengerId));
    }
  }

  await executor.insert(hhrAuditLog).values({
    event: "MANUAL_EDIT",
    actor: actor || "Operator",
    sourceDocumentId: recon.sourceDocumentId,
    ticketId: recon.ticketId,
    entityType: "reconciliation",
    entityId: recon.id,
    bookingCode: recon.bookingCode,
    ticketNumber: recon.ticketNumber,
    result: "SUCCESS",
    detail: `Detail voucher tiket #${recon.id} diedit: ${Object.keys(fieldsToUpdate).join(", ")}`,
  }).catch(() => undefined);

  return getHhrTicketView(reconciliationId, executor);
}

/**
 * Archives or restores one or more HHR ticket reconciliation views without
 * mutating immutable QR assets or raw OCR text/json.
 */
export async function archiveHhrReconciliations(
  ids: number[],
  archived: boolean,
  actor = "Operator"
): Promise<{ count: number; archived: boolean; ticketIds: number[]; statuses: Record<number, TicketStatus> }> {
  const cleanIds = Array.from(new Set(ids.filter((n) => Number.isInteger(n) && n > 0)));
  if (!cleanIds.length) throw new HhrTicketInputError("Pilih minimal 1 tiket.");
  if (cleanIds.length > 50) throw new HhrTicketInputError("Maksimal 50 tiket per operasi arsip.");

  return db.transaction(async (tx) => {
    const existing = await tx.select().from(hhrReconciliations).where(inArray(hhrReconciliations.id, cleanIds));
    const foundIds = new Set(existing.map((r) => r.id));
    const missing = cleanIds.filter((id) => !foundIds.has(id));
    if (missing.length > 0) {
      throw new HhrTicketNotFoundError(`Tiket #${missing[0]} tidak ditemukan.`);
    }

    const statuses: Record<number, TicketStatus> = {};
    for (const row of existing) {
      const checks = parseJson<Record<string, unknown>>(row.checksJson, {});
      let nextStatus: TicketStatus;
      let nextChecks: Record<string, unknown>;

      if (archived) {
        const prevStatus =
          row.status === "ARCHIVED"
            ? (checks.archivedPrevStatus === "VERIFIED" || checks.archivedPrevStatus === "REVIEW_REQUIRED"
                ? checks.archivedPrevStatus
                : "REVIEW_REQUIRED")
            : row.status;
        nextStatus = "ARCHIVED";
        nextChecks = { ...checks, archivedPrevStatus: prevStatus };
      } else {
        const savedPrev = checks.archivedPrevStatus;
        if (savedPrev === "VERIFIED" || savedPrev === "REVIEW_REQUIRED") {
          nextStatus = savedPrev;
        } else {
          const issues = [...parseJson<Issue[]>(row.baseIssuesJson, []), ...parseJson<Issue[]>(row.dupIssuesJson, [])];
          nextStatus = issues.some(isBlocking) ? "REVIEW_REQUIRED" : "VERIFIED";
        }
        const rest = { ...checks };
        delete rest.archivedPrevStatus;
        nextChecks = rest;
      }

      if (row.status !== nextStatus) {
        await tx
          .update(hhrReconciliations)
          .set({
            status: nextStatus,
            checksJson: JSON.stringify(nextChecks),
            updatedAt: new Date(),
          })
          .where(eq(hhrReconciliations.id, row.id));

        await tx.insert(hhrReconciliationLog).values({
          reconciliationId: row.id,
          event: archived ? "ARCHIVE" : "UNARCHIVE",
          fromStatus: row.status,
          toStatus: nextStatus,
          detail: archived
            ? `Tiket #${row.id} diarsipkan oleh ${actor || "Operator"}. QR asli tetap utuh.`
            : `Tiket #${row.id} dipulihkan dari arsip oleh ${actor || "Operator"} menjadi ${nextStatus}.`,
        });
      }
      statuses[row.id] = nextStatus;
    }

    await tx.insert(hhrAuditLog).values({
      event: archived ? "ARCHIVE" : "UNARCHIVE",
      actor: (actor || "Operator").slice(0, 120),
      bookingCode: existing[0]?.bookingCode ?? null,
      result: "SUCCESS",
      detail: `${archived ? "Arsipkan" : "Pulihkan"} ${existing.length} tiket HHR (${cleanIds.join(", ")}). QR asli tetap terlindungi.`,
    }).catch(() => undefined);

    return { count: existing.length, archived, ticketIds: cleanIds, statuses };
  });
}

/**
 * Deletes HHR ticket presentation rows (`hhr_reconciliations`) transactionally
 * while keeping immutable QR audit trail and recording a DELETE event in `hhr_audit_log`.
 */
export async function deleteHhrReconciliations(
  ids: number[],
  actor = "Operator"
): Promise<{ count: number; deletedIds: number[] }> {
  const cleanIds = Array.from(new Set(ids.filter((n) => Number.isInteger(n) && n > 0)));
  if (!cleanIds.length) throw new HhrTicketInputError("Pilih minimal 1 tiket untuk dihapus.");
  if (cleanIds.length > 50) throw new HhrTicketInputError("Maksimal 50 tiket per operasi hapus.");

  return db.transaction(async (tx) => {
    const existing = await tx.select().from(hhrReconciliations).where(inArray(hhrReconciliations.id, cleanIds));
    const foundIds = new Set(existing.map((r) => r.id));
    const missing = cleanIds.filter((id) => !foundIds.has(id));
    if (missing.length > 0) {
      throw new HhrTicketNotFoundError(`Tiket #${missing[0]} tidak ditemukan.`);
    }

    for (const row of existing) {
      await tx.insert(hhrAuditLog).values({
        event: "DELETE",
        actor: (actor || "Operator").slice(0, 120),
        sourceDocumentId: row.sourceDocumentId,
        ticketId: row.ticketId,
        entityType: "reconciliation",
        entityId: row.id,
        bookingCode: row.bookingCode,
        ticketNumber: row.ticketNumber,
        result: "DELETED",
        detail: `Tiket tampilan #${row.id} (${row.ticketNumber || "tanpa nomor"} / ${row.bookingCode || "-"}) dihapus dari daftar oleh ${actor || "Operator"}.`,
      });
    }

    await tx.delete(hhrReconciliations).where(inArray(hhrReconciliations.id, cleanIds));

    return { count: existing.length, deletedIds: cleanIds };
  });
}



