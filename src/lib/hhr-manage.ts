import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, hhrBookings, hhrOcrResults, hhrPassengers, hhrQrAssets, hhrReconciliations, hhrSourceDocuments, hhrTickets } from "@/db/schema";
import type { FieldKey } from "@/lib/hhr-ocr-parse";
import type { QrMatchKind } from "@/lib/hhr-ticket-model";

/* ==========================================================================
   HHR MANAGEMENT DATA  (READ ONLY)
   Booking / Passenger / Ticket lists with everything the management screens
   need for search and detail panels. SELECT statements only.
   ========================================================================== */

export class HhrManageInputError extends Error {}

export type QrAssetSummary = { id: number; match: QrMatchKind; state: "DECODED" | "QR_NOT_FOUND"; imageUrl: string | null; payload: string | null; payloadChecksum: string | null; imageChecksum: string | null; page: number | null };

export type ManageTicket = {
  reconId: number | null;
  ticketId: number;
  ticketNumber: string;
  bookingId: number | null;
  bookingCode: string | null;
  passengerId: number | null;
  passengerName: string | null;
  passport: string | null;
  coach: string | null;
  seat: string | null;
  seatType: string | null;
  train: string | null;
  departureTime: string | null;
  arrivalTime: string | null;
  travelDate: string | null;
  route: string | null;
  serviceClass: string | null;
  fareCurrency: string;
  fareAmount: string;
  vatAmount: string | null;
  totalAmount: string | null;
  recordStatus: string;
  reconciliationStatus: "VERIFIED" | "REVIEW_REQUIRED" | "UNRECONCILED";
  isDuplicate: boolean;
  blocking: number;
  source: { documentId: number | null; fileName: string | null; page: number | null; pagesTotal: number | null; engine: string | null; meanConfidence: number | null };
  ocr: { fieldsFound: number | null; rawTextLength: number | null };
  qr: { state: "FOUND" | "NOT_FOUND" | "NOT_EXTRACTED"; decodedCount: number; assets: QrAssetSummary[] };
};

export type ManagePassenger = {
  id: number | null;
  bookingId: number | null;
  bookingCode: string | null;
  fullName: string | null;
  passportNumber: string | null;
  nationality: string | null;
  seatNumber: string | null;
  status: string;
  ticketCount: number;
  tickets: { reconId: number | null; ticketId: number; ticketNumber: string; coach: string | null; seat: string | null; travelDate: string | null; reconciliationStatus: ManageTicket["reconciliationStatus"] }[];
};

export type ManageBooking = {
  id: number;
  bookingCode: string;
  status: string;
  preRegistered: boolean;
  passengerCount: number;
  ticketCount: number;
  verified: number;
  reviewRequired: number;
  unreconciled: number;
  duplicates: number;
  routes: string[];
  dates: string[];
  trains: string[];
  currency: string;
  totalSeats: number | null;
  linkedBooking: string | null;
  notes: string | null;
};

export type HhrManageData = {
  bookings: ManageBooking[];
  passengers: ManagePassenger[];
  tickets: ManageTicket[];
  counts: { bookings: number; passengers: number; tickets: number; verified: number; reviewRequired: number; unreconciled: number; duplicates: number };
};

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  try { return value ? (JSON.parse(value) as T) : fallback; } catch { return fallback; }
}
const sval = (fields: Record<string, unknown>, key: FieldKey): string | null => {
  const f = fields[key] as { value?: unknown } | undefined;
  const v = f && f.value !== undefined && f.value !== null ? String(f.value).trim() : "";
  return v || null;
};
const numberOr = (value: unknown): number | null => (value === null || value === undefined || value === "" ? null : Number(value));

export async function getHhrManageData(): Promise<HhrManageData> {
  const [bookingRows, passengerRows, ticketRows, reconRows, ocrRows, qrRows, docRows, linkedRows, preRows] = await Promise.all([
    db.select().from(hhrBookings).orderBy(asc(hhrBookings.id)),
    db.select().from(hhrPassengers).orderBy(asc(hhrPassengers.id)),
    db.select().from(hhrTickets).orderBy(asc(hhrTickets.id)),
    db.select({
      id: hhrReconciliations.id, ticketId: hhrReconciliations.ticketId, hhrBookingId: hhrReconciliations.hhrBookingId, passengerId: hhrReconciliations.passengerId,
      sourceDocumentId: hhrReconciliations.sourceDocumentId, page: hhrReconciliations.page, ocrResultId: hhrReconciliations.ocrResultId,
      ticketNumber: hhrReconciliations.ticketNumber, bookingCode: hhrReconciliations.bookingCode, status: hhrReconciliations.status,
      isDuplicate: hhrReconciliations.isDuplicate, createdTicket: hhrReconciliations.createdTicket,
      baseIssuesJson: hhrReconciliations.baseIssuesJson, dupIssuesJson: hhrReconciliations.dupIssuesJson,
    }).from(hhrReconciliations).orderBy(asc(hhrReconciliations.id)),
    db.select({ id: hhrOcrResults.id, engine: hhrOcrResults.engine, meanConfidence: hhrOcrResults.meanConfidence, fieldsFound: hhrOcrResults.fieldsFound, rawTextLength: sql<number | null>`char_length(${hhrOcrResults.rawText})`, pagesTotal: hhrOcrResults.pagesTotal, normalizedJson: hhrOcrResults.normalizedJson }).from(hhrOcrResults),
    db.select({ id: hhrQrAssets.id, sourceDocumentId: hhrQrAssets.sourceDocumentId, page: hhrQrAssets.qrPage, index: hhrQrAssets.qrIndex, status: hhrQrAssets.qrDecodeStatus, rawPayload: hhrQrAssets.qrRawPayload, payloadB64: hhrQrAssets.qrPayloadB64, payloadChecksum: hhrQrAssets.qrPayloadChecksum, imageChecksum: hhrQrAssets.qrImageChecksum, imageSize: hhrQrAssets.qrImageSize }).from(hhrQrAssets),
    db.select({ id: hhrSourceDocuments.id, hhrBookingId: hhrSourceDocuments.hhrBookingId, fileName: hhrSourceDocuments.fileName }).from(hhrSourceDocuments),
    db.select({ id: bookings.id, reference: bookings.reference, service: bookings.service }).from(bookings),
    db.select({ id: hhrReconciliations.id, hhrBookingId: hhrReconciliations.hhrBookingId }).from(hhrReconciliations).where(sql`${hhrReconciliations.createdBooking} = true`),
  ]);

  const docById = new Map(docRows.map((d) => [d.id, d]));
  const ocrById = new Map(ocrRows.map((o) => [o.id, o]));
  const paxById = new Map(passengerRows.map((p) => [p.id, p]));
  const bookingById = new Map(bookingRows.map((b) => [b.id, b]));
  const linkedById = new Map(linkedRows.map((l) => [l.id, l]));
  const createdByReconcile = new Set(preRows.map((r) => r.hhrBookingId));

  const qrByDocPage = new Map<string, typeof qrRows>();
  for (const q of qrRows) {
    const key = `${q.sourceDocumentId ?? 0}:${q.page ?? 0}`;
    const list = qrByDocPage.get(key);
    if (list) list.push(q); else qrByDocPage.set(key, [q]);
  }

  const qrFor = (documentId: number | null, page: number | null, bookingCode: string | null, ticketNumber: string | null): ManageTicket["qr"] => {
    const pageQr = documentId !== null && page !== null ? (qrByDocPage.get(`${documentId}:${page}`) ?? []) : [];
    const decoded = pageQr.filter((q) => q.status === "DECODED" && q.imageSize);
    const assets: QrAssetSummary[] = decoded.map((q): QrAssetSummary => {
      const payload = q.rawPayload ?? (q.payloadB64 ? Buffer.from(q.payloadB64, "base64").toString("utf8") : null);
      const token = (value: string | null) => (value ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") : null);
      const hit = (value: string | null) => { const n = token(value); return n && n.length >= 6 && payload && payload.toUpperCase().split(/[^A-Z0-9]+/).includes(n); };
      const t = hit(ticketNumber), b = hit(bookingCode);
      const match: QrMatchKind = t && b ? "BOTH" : t ? "TICKET_NUMBER" : b ? "BOOKING_CODE" : "PAGE";
      return { id: q.id, match, state: "DECODED" as const, imageUrl: `/api/hhr/qr/${q.id}/image`, payload, payloadChecksum: q.payloadChecksum, imageChecksum: q.imageChecksum, page: q.page };
    }).sort((a, b) => (a.match === "BOTH" ? 0 : a.match === "PAGE" ? 3 : 1) - (b.match === "BOTH" ? 0 : b.match === "PAGE" ? 3 : 1));
    return { state: !pageQr.length ? "NOT_EXTRACTED" : decoded.length ? "FOUND" : "NOT_FOUND", decodedCount: decoded.length, assets };
  };

  const reconForTicket = new Map<number, typeof reconRows[number]>();
  for (const r of reconRows) if (r.ticketId) { const existing = reconForTicket.get(r.ticketId); if (!existing || (r.createdTicket && !existing.createdTicket)) reconForTicket.set(r.ticketId, r); }

  const tickets: ManageTicket[] = ticketRows.map((t) => {
    const recon = reconForTicket.get(t.id) ?? null;
    const ocr = recon ? ocrById.get(recon.ocrResultId) ?? null : null;
    const fields = parseJson<{ fields?: Record<string, unknown> }>(ocr?.normalizedJson ?? null, {}).fields ?? {};
    const doc = recon ? docById.get(recon.sourceDocumentId) ?? null : null;
    const passenger = t.hhrPassengerId ? paxById.get(t.hhrPassengerId) ?? null : null;
    const issues = recon ? [...parseJson<{ severity: string }[]>(recon.baseIssuesJson, []), ...parseJson<{ severity: string }[]>(recon.dupIssuesJson, [])] : [];
    return {
      reconId: recon?.id ?? null, ticketId: t.id, ticketNumber: t.ticketNumber, bookingId: t.hhrBookingId,
      bookingCode: recon?.bookingCode ?? bookingById.get(t.hhrBookingId)?.bookingCode ?? null, passengerId: t.hhrPassengerId,
      passengerName: passenger?.fullName ?? sval(fields, "passengerName"), passport: passenger?.passportNumber ?? sval(fields, "passport"),
      coach: t.carriage, seat: t.seat, seatType: t.seatType, train: t.trainNumber,
      departureTime: t.departureTime, arrivalTime: t.arrivalTime, travelDate: t.departureDate, route: t.route, serviceClass: t.serviceClass,
      fareCurrency: t.fareCurrency, fareAmount: t.fareAmount, vatAmount: t.vatAmount, totalAmount: t.totalAmount, recordStatus: t.status,
      reconciliationStatus: recon ? (recon.status as "VERIFIED" | "REVIEW_REQUIRED") : "UNRECONCILED",
      isDuplicate: recon?.isDuplicate ?? false, blocking: issues.filter((i) => i.severity === "CONFLICT" || i.severity === "UNCONFIRMED").length,
      source: {
        documentId: recon?.sourceDocumentId ?? null, fileName: doc?.fileName ?? null, page: recon?.page ?? null,
        pagesTotal: ocr?.pagesTotal ?? null,
        engine: ocr?.engine ?? null, meanConfidence: ocr?.meanConfidence === null || ocr?.meanConfidence === undefined ? null : Number(ocr.meanConfidence),
      },
      ocr: { fieldsFound: ocr?.fieldsFound ?? null, rawTextLength: ocr?.rawTextLength !== null && ocr?.rawTextLength !== undefined ? Number(ocr.rawTextLength) : null },
      qr: qrFor(recon?.sourceDocumentId ?? null, recon?.page ?? null, recon?.bookingCode ?? null, t.ticketNumber),
    };
  });

  const reconByBooking = new Map<number, typeof reconRows[number][]>();
  for (const r of reconRows) {
    const key = r.hhrBookingId;
    if (!key) continue;
    const list = reconByBooking.get(key);
    if (list) list.push(r); else reconByBooking.set(key, [r]);
  }
  const paxCountByBooking = new Map<number, number>();
  for (const p of passengerRows) {
    paxCountByBooking.set(p.hhrBookingId, (paxCountByBooking.get(p.hhrBookingId) ?? 0) + 1);
  }
  const ticketsByBooking = new Map<number, ManageTicket[]>();
  const ticketsByPassenger = new Map<number, ManageTicket[]>();
  const looseTickets: ManageTicket[] = [];
  for (const t of tickets) {
    if (t.bookingId) {
      const list = ticketsByBooking.get(t.bookingId);
      if (list) list.push(t); else ticketsByBooking.set(t.bookingId, [t]);
    }
    if (t.passengerId && paxById.has(t.passengerId)) {
      const list = ticketsByPassenger.get(t.passengerId);
      if (list) list.push(t); else ticketsByPassenger.set(t.passengerId, [t]);
    } else {
      looseTickets.push(t);
    }
  }

  const bookingsOut: ManageBooking[] = bookingRows.map((b) => {
    const ticks = ticketsByBooking.get(b.id) ?? [];
    const recs = reconByBooking.get(b.id) ?? [];
    const statuses = ticks.map((t) => t.reconciliationStatus);
    return {
      id: b.id, bookingCode: b.bookingCode, status: b.status, preRegistered: !createdByReconcile.has(b.id),
      passengerCount: paxCountByBooking.get(b.id) ?? 0, ticketCount: ticks.length,
      verified: statuses.filter((s) => s === "VERIFIED").length,
      reviewRequired: statuses.filter((s) => s === "REVIEW_REQUIRED").length,
      unreconciled: statuses.filter((s) => s === "UNRECONCILED").length,
      duplicates: recs.filter((r) => r.isDuplicate).length,
      routes: [...new Set(ticks.map((t) => t.route).filter((v): v is string => !!v))],
      dates: [...new Set(ticks.map((t) => t.travelDate).filter((v): v is string => !!v))].sort(),
      trains: [...new Set(ticks.map((t) => t.train).filter((v): v is string => !!v))],
      currency: b.currency, totalSeats: b.totalSeats > 0 ? b.totalSeats : null,
      linkedBooking: b.bookingId ? linkedById.get(b.bookingId)?.reference ?? null : null, notes: b.notes,
    };
  }).sort((a, b) => b.id - a.id);

  const passengersOut: ManagePassenger[] = [];
  const seen = new Set<number | null>();
  for (const p of passengerRows) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const ticks = ticketsByPassenger.get(p.id) ?? [];
    passengersOut.push({
      id: p.id, bookingId: p.hhrBookingId, bookingCode: bookingById.get(p.hhrBookingId)?.bookingCode ?? null,
      fullName: p.fullName, passportNumber: p.passportNumber, nationality: null, seatNumber: p.seatNumber, status: p.status,
      ticketCount: ticks.length,
      tickets: ticks.map((t) => ({ reconId: t.reconId, ticketId: t.ticketId, ticketNumber: t.ticketNumber, coach: t.coach, seat: t.seat, travelDate: t.travelDate, reconciliationStatus: t.reconciliationStatus })),
    });
  }
  if (looseTickets.length) {
    passengersOut.push({
      id: null, bookingId: looseTickets[0].bookingId, bookingCode: looseTickets[0].bookingCode, fullName: null, passportNumber: null, nationality: null,
      seatNumber: null, status: "NO_PASSENGER_RECORD", ticketCount: looseTickets.length,
      tickets: looseTickets.map((t) => ({ reconId: t.reconId, ticketId: t.ticketId, ticketNumber: t.ticketNumber, coach: t.coach, seat: t.seat, travelDate: t.travelDate, reconciliationStatus: t.reconciliationStatus })),
    });
  }

  return {
    bookings: bookingsOut, passengers: passengersOut, tickets,
    counts: {
      bookings: bookingsOut.length, passengers: passengersOut.length, tickets: tickets.length,
      verified: tickets.filter((t) => t.reconciliationStatus === "VERIFIED").length,
      reviewRequired: tickets.filter((t) => t.reconciliationStatus === "REVIEW_REQUIRED").length,
      unreconciled: tickets.filter((t) => t.reconciliationStatus === "UNRECONCILED").length,
      duplicates: tickets.filter((t) => t.isDuplicate).length,
    },
  };
}

export async function getHhrManageContext(): Promise<{ linked: { id: number; reference: string; service: string }[]; documents: { id: number; fileName: string | null; hhrBookingId: number | null }[] }> {
  const [linked, documents] = await Promise.all([
    db.select({ id: bookings.id, reference: bookings.reference, service: bookings.service }).from(bookings).orderBy(asc(bookings.id)),
    db.select({ id: hhrSourceDocuments.id, fileName: hhrSourceDocuments.fileName, hhrBookingId: hhrSourceDocuments.hhrBookingId }).from(hhrSourceDocuments).orderBy(asc(hhrSourceDocuments.id)),
  ]);
  return { linked, documents };
}
