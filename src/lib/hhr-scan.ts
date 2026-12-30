import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { hhrBookings, hhrOcrResults, hhrPassengers, hhrQrAssets, hhrReconciliations, hhrSourceDocuments, hhrScanLog, hhrTickets } from "@/db/schema";
import { scanFileForQr, sha256, QrProcessingError } from "@/lib/hhr-qr-engine";
import { routeKeyFromText, stationKey } from "@/lib/hhr-reconcile-core";

/* ==========================================================================
   INTERNAL TAMIMA QR SCANNER  (validation / simulation layer)
   --------------------------------------------------------------------------
   SCAN -> DECODE -> FIND TICKET -> FIND BOOKING -> FIND PASSENGER ->
   VALIDATE STATUS -> RESULT

   IMPORTANT
   - This is an INTERNAL Tamima validation and simulation layer. It does NOT
     connect to, bypass or replace official HHR backend / gate validation.
   - A QR payload is only READ to find the matching ticket. It is never
     modified, rebuilt or regenerated anywhere in this module.
   - Every attempt is written to hhr_scan_log (ticket, booking, passenger,
     scanner, gate, timestamp, result) — including attempts that find nothing.
   - Duplicate-scan protection: if the same ticket already has a successful
     scan (VALID or USED) recorded, the new scan is DUPLICATE_SCAN and points
     at the original scan. It does not create a second "valid" reading.
   - This module never updates ticket, passenger or booking rows. USED is a
     scan RESULT for tickets that are already marked used in the record; the
     scanner itself never marks anything.
   ========================================================================== */

export class ScanInputError extends Error {}

export const HHR_SCAN_RESULTS = [
  "VALID", "USED", "EXPIRED", "CANCELLED", "NOT_FOUND", "DUPLICATE_SCAN", "WRONG_DATE", "WRONG_ROUTE", "REVIEW_REQUIRED",
] as const;
export type ScanResult = (typeof HHR_SCAN_RESULTS)[number];

export type ScanStepName = "SCAN" | "DECODE" | "FIND_TICKET" | "FIND_BOOKING" | "FIND_PASSENGER" | "VALIDATE_STATUS" | "RESULT";
export type ScanStep = { step: ScanStepName; ok: boolean; detail: string };

export type ScanTicketSummary = {
  reconId: number | null;
  ticketId: number; ticketNumber: string; recordStatus: string;
  reconciliationStatus: "VERIFIED" | "REVIEW_REQUIRED" | "UNRECONCILED";
  travelDate: string | null; route: string | null; train: string | null; coach: string | null; seat: string | null;
  booking: { id: number | null; bookingCode: string | null };
  passenger: { id: number | null; fullName: string | null; passportNumber: string | null };
  source: { documentId: number | null; fileName: string | null; page: number | null };
};

export type ScanOutcome = {
  result: ScanResult;
  message: string;
  steps: ScanStep[];
  scannedAt: string;
  scanDate: string;
  scanner: string;
  gate: string;
  expectedRoute: string | null;
  travelDate: string | null;
  ticket: ScanTicketSummary | null;
  matchedBy: "PAYLOAD" | "TICKET_NUMBER" | "BOOKING_CODE" | null;
  duplicateOfScanId: number | null;
  payload: { raw: string; checksum: string; truncated: boolean };
  historyId: number | null;
  /** Notice that this is an internal simulation, always shown to the operator. */
  disclaimer: string;
};

const DISCLAIMER = "Internal Tamima validation/simulation layer — bukan validasi resmi HHR backend/gate. Payload QR tidak pernah diubah.";
const TODAY = () => new Date().toISOString().slice(0, 10);
const alnum = (value: unknown) => String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  try { return value ? (JSON.parse(value) as T) : fallback; } catch { return fallback; }
}

function step(name: ScanStepName, ok: boolean, detail: string): ScanStep {
  return { step: name, ok, detail };
}

/** Resolves the ticket that a QR payload belongs to. The payload is only read. */
async function findTicketByPayload(payload: string): Promise<{ ticket: typeof hhrTickets.$inferSelect; reconId: number | null; qrAssetId: number | null; matchedBy: ScanOutcome["matchedBy"]; source: { documentId: number | null; fileName: string | null; page: number | null } } | null> {
  const needle = payload.trim();
  if (!needle) return null;
  const checksum = sha256(Buffer.from(needle, "utf8"));
  const byPayload = await db.select({ ticket: hhrTickets, assetId: hhrQrAssets.id, documentId: hhrSourceDocuments.id, documentName: hhrSourceDocuments.fileName, page: hhrQrAssets.qrPage })
    .from(hhrQrAssets).innerJoin(hhrSourceDocuments, eq(hhrSourceDocuments.id, hhrQrAssets.sourceDocumentId))
    .innerJoin(hhrReconciliations, and(eq(hhrReconciliations.sourceDocumentId, hhrSourceDocuments.id), eq(hhrReconciliations.page, hhrQrAssets.qrPage)))
    .innerJoin(hhrTickets, eq(hhrTickets.id, hhrReconciliations.ticketId))
    .where(eq(hhrQrAssets.qrPayloadChecksum, checksum));
  if (byPayload.length) {
    const row = byPayload[0];
    const [recon] = await db.select({ id: hhrReconciliations.id }).from(hhrReconciliations).where(eq(hhrReconciliations.ticketId, row.ticket.id)).orderBy(desc(hhrReconciliations.id)).limit(1);
    return { ticket: row.ticket, reconId: recon?.id ?? null, qrAssetId: row.assetId, matchedBy: "PAYLOAD", source: { documentId: row.documentId, fileName: row.documentName ?? null, page: row.page } };
  }
  // Fallback: the payload mentions a known ticket number (format-agnostic, read-only).
  const tickets = await db.select().from(hhrTickets).limit(5000);
  const tokens = needle.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const flat = alnum(needle);
  for (const t of tickets) {
    const n = alnum(t.ticketNumber);
    if (n.length < 6) continue;
    const hit = tokens.includes(n) ? "TICKET_NUMBER" : flat.includes(n) ? "TICKET_NUMBER" : null;
    if (!hit) continue;
    const [recon] = await db.select({ id: hhrReconciliations.id, sourceDocumentId: hhrReconciliations.sourceDocumentId, page: hhrReconciliations.page }).from(hhrReconciliations).where(eq(hhrReconciliations.ticketId, t.id)).orderBy(desc(hhrReconciliations.id)).limit(1);
    const [doc] = recon ? await db.select({ id: hhrSourceDocuments.id, fileName: hhrSourceDocuments.fileName }).from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, recon.sourceDocumentId)) : [];
    return { ticket: t, reconId: recon?.id ?? null, qrAssetId: null, matchedBy: "TICKET_NUMBER", source: { documentId: doc?.id ?? recon?.sourceDocumentId ?? null, fileName: doc?.fileName ?? null, page: recon?.page ?? null } };
  }
  return null;
}

export type ScanInput = {
  payload?: string;
  fileData?: string;
  fileName?: string;
  scanner: string;
  gate: string;
  scanDate?: string;
  expectedRoute?: string;
};

export type ScanHistoryItem = {
  id: number; result: ScanResult; scanner: string; gate: string; scanAt: string; scanDate: string;
  ticketNumber: string | null; bookingCode: string | null; passengerName: string | null;
  travelDate: string | null; expectedRoute: string | null; matchedBy: string | null;
  duplicateOfScanId: number | null; detail: string | null;
};

/** Validates one scan and records it. Every call is recorded, even NOT_FOUND. */
export async function performScan(input: ScanInput): Promise<ScanOutcome> {
  const scanner = String(input.scanner ?? "").trim().slice(0, 120);
  const gate = String(input.gate ?? "").trim().slice(0, 120);
  const scanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.scanDate ?? "")) ? String(input.scanDate) : TODAY();
  const expectedRoute = input.expectedRoute ? String(input.expectedRoute).trim().slice(0, 120) : null;
  if (!scanner) throw new ScanInputError("Nama scanner (petugas) wajib diisi.");
  if (!gate) throw new ScanInputError("Nama gate wajib diisi.");

  const steps: ScanStep[] = [];
  let payload = "";
  let sourceLabel = "";
  steps.push(step("SCAN", true, "Pemindaian dimulai."));

  // ---- DECODE ----
  if (input.payload) {
    payload = String(input.payload);
    sourceLabel = "payload yang ditempel";
  } else if (input.fileData) {
    const match = String(input.fileData).match(/^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/);
    if (!match) throw new ScanInputError("File pemindaian tidak valid.");
    const allowed = new Set(["application/pdf", "image/png", "image/jpeg"]);
    const mime = match[1].toLowerCase();
    if (!allowed.has(mime)) throw new ScanInputError("Format file harus PDF, JPG, atau PNG.");
    const bytes = Buffer.from(match[2], "base64");
    if (!bytes.length) throw new ScanInputError("File pemindaian kosong.");
    if (bytes.length > 8 * 1024 * 1024) throw new ScanInputError("File pemindaian maksimal 8 MB.");
    let scan: Awaited<ReturnType<typeof scanFileForQr>>;
    try {
      scan = await scanFileForQr(bytes, mime);
    } catch (error) {
      if (error instanceof QrProcessingError) {
        steps.push(step("DECODE", false, error.message));
        steps.push(step("RESULT", false, "Hasil: NOT_FOUND (file tidak dapat dibaca)."));
        return recordScan({ steps, result: "NOT_FOUND", message: error.message, payload: "", sourceLabel, scanner, gate, scanDate, expectedRoute, ticket: null, reconId: null, qrAssetId: null, matchedBy: null, duplicateOfScanId: null });
      }
      throw error;
    }
    const decoded = scan.findings.filter((f) => f.status === "DECODED");
    if (!decoded.length) {
      steps.push(step("DECODE", false, "Tidak ada QR yang terbaca pada file."));
      steps.push(step("RESULT", false, "Hasil: NOT_FOUND (tidak ada QR terbaca)."));
      return recordScan({ steps, result: "NOT_FOUND", message: "Tidak ada QR yang terbaca pada file ini.", payload: "", sourceLabel, scanner, gate, scanDate, expectedRoute, ticket: null, reconId: null, qrAssetId: null, matchedBy: null, duplicateOfScanId: null });
    }
    payload = decoded[0].payload;
    sourceLabel = `file ${String(input.fileName || "pindaian").slice(0, 60)}`;
    steps.push(step("DECODE", true, `${decoded.length} QR terbaca; memakai payload QR pertama (tidak diubah).`));
  } else {
    throw new ScanInputError("Masukkan payload QR atau file hasil pindaian.");
  }
  if (!payload.trim()) {
    steps.push(step("DECODE", false, "Payload kosong."));
    steps.push(step("RESULT", false, "Hasil: NOT_FOUND (payload kosong)."));
    return recordScan({ steps, result: "NOT_FOUND", message: "Payload QR kosong.", payload: "", sourceLabel, scanner, gate, scanDate, expectedRoute, ticket: null, reconId: null, qrAssetId: null, matchedBy: null, duplicateOfScanId: null });
  }
  if (steps.length === 1) steps.push(step("DECODE", true, `Payload diterima dari ${sourceLabel} (dibaca apa adanya).`));

  // ---- FIND TICKET ----
  const found = await findTicketByPayload(payload);
  if (!found) {
    steps.push(step("FIND_TICKET", false, "Payload tidak cocok dengan tiket mana pun yang tercatat."));
    steps.push(step("RESULT", false, "Hasil: NOT_FOUND (payload terbaca tetapi tidak terhubung ke tiket)."));
    return recordScan({ steps, result: "NOT_FOUND", message: "QR terbaca tetapi tidak cocok dengan tiket yang tercatat.", payload, sourceLabel, scanner, gate, scanDate, expectedRoute, ticket: null, reconId: null, qrAssetId: null, matchedBy: null, duplicateOfScanId: null });
  }
  steps.push(step("FIND_TICKET", true, `Tiket ${found.ticket.ticketNumber} ditemukan (${found.matchedBy === "PAYLOAD" ? "payload QR identik" : "nomor tiket pada payload"}).`));

  // ---- FIND BOOKING ----
  const [booking] = found.ticket.hhrBookingId ? await db.select().from(hhrBookings).where(eq(hhrBookings.id, found.ticket.hhrBookingId)) : [];
  const bookingOk = !!booking;
  steps.push(step("FIND_BOOKING", bookingOk, booking ? `Booking ${booking.bookingCode} terkait.` : "Booking tiket tidak ditemukan."));

  // ---- FIND PASSENGER ----
  const [passenger] = found.ticket.hhrPassengerId ? await db.select().from(hhrPassengers).where(eq(hhrPassengers.id, found.ticket.hhrPassengerId)) : [];
  const passengerOk = !!passenger;
  steps.push(step("FIND_PASSENGER", passengerOk, passenger ? `Penumpang ${passenger.fullName} terkait.` : "Tiket tidak memiliki data penumpang."));

  const [recon] = found.reconId ? await db.select().from(hhrReconciliations).where(eq(hhrReconciliations.id, found.reconId)) : [];
  const ticketSummary: ScanTicketSummary = {
    reconId: found.reconId, ticketId: found.ticket.id, ticketNumber: found.ticket.ticketNumber, recordStatus: found.ticket.status,
    reconciliationStatus: recon ? (recon.status as "VERIFIED" | "REVIEW_REQUIRED") : "UNRECONCILED",
    travelDate: found.ticket.departureDate, route: found.ticket.route, train: found.ticket.trainNumber,
    coach: found.ticket.carriage, seat: found.ticket.seat,
    booking: { id: booking?.id ?? null, bookingCode: booking?.bookingCode ?? null },
    passenger: { id: passenger?.id ?? null, fullName: passenger?.fullName ?? null, passportNumber: passenger?.passportNumber ?? null },
    source: found.source,
  };

  // ---- VALIDATE STATUS (documented order) ----
  const record = found.ticket.status;
  const earlier = await db.select({ id: hhrScanLog.id }).from(hhrScanLog)
    .where(and(eq(hhrScanLog.ticketId, found.ticket.id), inArray(hhrScanLog.result, ["VALID", "USED"])))
    .orderBy(asc(hhrScanLog.id)).limit(1);
  const duplicateOfScanId = earlier[0]?.id ?? null;

  let result: ScanResult = "VALID";
  let message = "";
  let validated = true;
  const checks: string[] = [];
  if (record === "VOID" || record === "REFUNDED") {
    result = "CANCELLED"; message = `Tiket berstatus ${record}.`; validated = false;
    checks.push(`Status rekaman: ${record} (dibatalkan).`);
  } else if (!recon || recon.status === "REVIEW_REQUIRED") {
    result = "REVIEW_REQUIRED"; message = recon ? "Tiket masih perlu review." : "Tiket belum direkonsiliasi."; validated = false;
    checks.push("Rekonsiliasi: belum terverifikasi.");
  } else if (record === "USED") {
    result = "USED"; message = "Tiket sudah ditandai USED."; validated = false;
    checks.push("Status rekaman: USED.");
  } else {
    checks.push(`Status rekaman: ${record}.`);
    if (duplicateOfScanId) {
      result = "DUPLICATE_SCAN"; message = "Tiket sudah pernah dipindai dengan hasil sukses."; validated = false;
      checks.push(`Pemindaian sebelumnya: #${duplicateOfScanId}.`);
    } else if (found.ticket.departureDate) {
      if (found.ticket.departureDate < scanDate) {
        result = "EXPIRED"; message = `Tanggal perjalanan ${found.ticket.departureDate} sudah lewat (tanggal scan ${scanDate}).`; validated = false;
        checks.push(`Tanggal: ${found.ticket.departureDate} < ${scanDate} (lewat).`);
      } else if (found.ticket.departureDate > scanDate) {
        result = "WRONG_DATE"; message = `Tanggal perjalanan ${found.ticket.departureDate}, tanggal scan ${scanDate}.`; validated = false;
        checks.push(`Tanggal: ${found.ticket.departureDate} ≠ ${scanDate}.`);
      } else checks.push(`Tanggal: ${found.ticket.departureDate} (cocok).`);
      if (result === "VALID" && expectedRoute) {
        const want = routeKeyFromText(expectedRoute) ?? `${stationKey(expectedRoute)}`;
        const got = routeKeyFromText(found.ticket.route ?? "") ?? stationKey(found.ticket.route ?? "");
        if (want !== got) {
          result = "WRONG_ROUTE"; message = `Rute tiket "${found.ticket.route ?? "-"}" tidak sesuai rute gate "${expectedRoute}".`; validated = false;
          checks.push("Rute: tidak sesuai.");
        } else checks.push("Rute: sesuai.");
      }
    } else if (expectedRoute) {
      checks.push("Tanggal perjalanan tidak terbaca; pemeriksaan tanggal dilewati.");
    }
    if (result === "VALID") { message = "Tiket sah untuk dipindai."; checks.push("Lolos semua pemeriksaan status."); }
  }
  steps.push(step("VALIDATE_STATUS", validated, `${checks.join(" ")}`.trim()));
  steps.push(step("RESULT", validated, `Hasil: ${result}. ${message}`));

  return recordScan({
    steps, result, message, payload, sourceLabel, scanner, gate, scanDate, expectedRoute,
    ticket: ticketSummary, reconId: recon?.id ?? null, qrAssetId: found.qrAssetId,
    matchedBy: found.matchedBy, duplicateOfScanId,
  });
}

type RecordArgs = {
  steps: ScanStep[]; result: ScanResult; message: string; payload: string; sourceLabel: string;
  scanner: string; gate: string; scanDate: string; expectedRoute: string | null;
  ticket: ScanTicketSummary | null; reconId: number | null; qrAssetId: number | null;
  matchedBy: ScanOutcome["matchedBy"]; duplicateOfScanId: number | null;
};

async function recordScan(args: RecordArgs): Promise<ScanOutcome> {
  const raw = args.payload.length > 4000 ? `${args.payload.slice(0, 4000)}…` : args.payload;
  const [row] = await db.insert(hhrScanLog).values({
    ticketId: args.ticket?.ticketId ?? null, hhrBookingId: args.ticket?.booking.id ?? null,
    passengerId: args.ticket?.passenger.id ?? null, qrAssetId: args.qrAssetId,
    ticketNumber: args.ticket?.ticketNumber ?? null, bookingCode: args.ticket?.booking.bookingCode ?? null,
    payloadRaw: raw || null, payloadChecksum: args.payload ? sha256(Buffer.from(args.payload, "utf8")) : null,
    matchedBy: args.matchedBy, scanner: args.scanner, gate: args.gate, scanDate: args.scanDate,
    travelDate: args.ticket?.travelDate ?? null, expectedRoute: args.expectedRoute, result: args.result,
    duplicateOfScanId: args.duplicateOfScanId,
    detail: JSON.stringify({ message: args.message, steps: args.steps, source: args.sourceLabel, internal: true }),
  }).returning({ id: hhrScanLog.id });
  return {
    result: args.result, message: args.message, steps: args.steps,
    scannedAt: new Date().toISOString(), scanDate: args.scanDate, scanner: args.scanner, gate: args.gate,
    expectedRoute: args.expectedRoute, travelDate: args.ticket?.travelDate ?? null,
    ticket: args.ticket, matchedBy: args.matchedBy, duplicateOfScanId: args.duplicateOfScanId,
    payload: { raw, checksum: args.payload ? sha256(Buffer.from(args.payload, "utf8")) : "", truncated: args.payload.length > 4000 },
    historyId: row.id, disclaimer: DISCLAIMER,
  };
}

export async function listScanHistory(limit = 50): Promise<ScanHistoryItem[]> {
  const rows = await db.select({
    id: hhrScanLog.id, result: hhrScanLog.result, scanner: hhrScanLog.scanner, gate: hhrScanLog.gate, scanAt: hhrScanLog.scanAt,
    scanDate: hhrScanLog.scanDate, ticketNumber: hhrScanLog.ticketNumber, bookingCode: hhrScanLog.bookingCode,
    travelDate: hhrScanLog.travelDate, expectedRoute: hhrScanLog.expectedRoute, matchedBy: hhrScanLog.matchedBy,
    duplicateOfScanId: hhrScanLog.duplicateOfScanId, detail: hhrScanLog.detail, passengerId: hhrScanLog.passengerId,
  }).from(hhrScanLog).orderBy(desc(hhrScanLog.id)).limit(Math.min(200, Math.max(1, Number(limit) || 50)));
  if (!rows.length) return [];
  const paxIds = [...new Set(rows.map((r) => r.passengerId).filter((v): v is number => v !== null))];
  const people = paxIds.length ? await db.select({ id: hhrPassengers.id, fullName: hhrPassengers.fullName }).from(hhrPassengers).where(inArray(hhrPassengers.id, paxIds)) : [];
  const paxNameById = new Map(people.map((p) => [p.id, p.fullName]));
  return rows.map((r) => ({
    id: r.id, result: r.result as ScanResult, scanner: r.scanner, gate: r.gate,
    scanAt: r.scanAt.toISOString(), scanDate: r.scanDate, ticketNumber: r.ticketNumber, bookingCode: r.bookingCode,
    passengerName: r.passengerId ? (paxNameById.get(r.passengerId) ?? null) : null,
    travelDate: r.travelDate, expectedRoute: r.expectedRoute, matchedBy: r.matchedBy, duplicateOfScanId: r.duplicateOfScanId,
    detail: r.detail ? parseJson<{ message?: string }>(r.detail, {}).message ?? null : null,
  }));
}

export async function countScans(): Promise<number> {
  const [row] = await db.select({ total: sql<string>`count(*)` }).from(hhrScanLog);
  return Number(row?.total ?? 0);
}
