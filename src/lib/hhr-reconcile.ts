import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, hhrAuditLog, hhrBookings, hhrOcrResults, hhrPassengers, hhrQrAssets, hhrReconciliationLog, hhrReconciliations, hhrSourceDocuments, hhrTickets } from "@/db/schema";
import {
  alnum, canonicalBookingCode, detectDuplicates, evaluateCandidate, issuesHash, paxKeyOf, seatKeyOf, spaceNorm, stationKey, statusOf,
  type DupRecord, type ExistingContext, type FieldCheck, type Issue, type OcrFieldMap, type QrEvidence, type QrLink, type ReconStatus,
} from "@/lib/hhr-reconcile-core";
import type { FieldKey } from "@/lib/hhr-ocr-parse";

/* ==========================================================================
   HHR RECONCILIATION — PERSISTENCE & GROUPING
   --------------------------------------------------------------------------
   QR (hhr_qr_assets) + OCR (hhr_ocr_results) + existing booking data
     -> one hhr_reconciliations row per ticket page: VERIFIED | REVIEW_REQUIRED

   Grouping:  same Booking Code -> same HHR booking -> many passengers -> many tickets.

   Hard rules
   - READ-ONLY on hhr_qr_assets, hhr_ocr_results, hhr_source_documents and bookings.
   - Only INSERTs new hhr_bookings / hhr_passengers / hhr_tickets rows. An existing
     booking, passenger or ticket row is never updated; contradictions are reported
     as issues instead of being "fixed".
   - A booking / ticket created here is never counted as independent evidence for itself.
   - Every creation and every status change is written to hhr_reconciliation_log.
   - Booking / passenger / ticket creation is additionally recorded in hhr_audit_log
     (Phase 9) so the audit history can see when each record came into being.
   ========================================================================== */

export class HhrReconcileInputError extends Error {}
export class HhrReconcileNotFoundError extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<typeof db, "select">;
type ReconRow = typeof hhrReconciliations.$inferSelect;
type OcrFieldsJson = { fields?: OcrFieldMap; warnings?: string[] };

const AUTO_GROUP_RE = /^HHR-IMP-\d{8}-[0-9A-F]{4}$/i;
const CURRENCIES = ["IDR", "SAR", "USD"];
const CARRY_CODES = new Set(["PASSENGER_MATCHED_BY_NAME_ONLY", "SAME_NAME_DIFFERENT_PASSPORT", "PASSENGER_AMBIGUOUS", "PASSENGER_NAME_DIFFERS"]);
const IDENTITYISH: FieldKey[] = ["bookingCode", "ticketNumber", "passengerName", "passport"];

/* --------------------------------- views ---------------------------------- */

export type ReconRowView = {
  id: number;
  status: ReconStatus;
  isDuplicate: boolean;
  duplicateOfId: number | null;
  bookingCode: string | null;
  ticketNumber: string | null;
  hhrBookingId: number | null;
  ticketId: number | null;
  passengerId: number | null;
  sourceDocumentId: number;
  fileName: string | null;
  page: number;
  ocrResultId: number;
  ocrEngine: string | null;
  ocrMeanConfidence: number | null;
  qrState: string;
  qrLinks: (QrLink & { imageUrl: string })[];
  issues: Issue[];
  checks: FieldCheck[];
  created: { booking: boolean; ticket: boolean; passenger: boolean };
  evaluationCount: number;
  updatedAt: Date;
};

export type ReconTicketView = {
  ticketId: number;
  ticketNumber: string;
  status: ReconStatus | "UNRECONCILED";
  details: {
    route: string | null; travelDate: string | null; trainNumber: string | null; departureTime: string | null; arrivalTime: string | null;
    coach: string | null; seat: string | null; seatType: string | null; serviceClass: string | null;
    fareCurrency: string; price: string; vat: string | null; total: string | null;
  };
  primary: ReconRowView | null;
  duplicates: ReconRowView[];
};

export type ReconPassengerView = { id: number | null; fullName: string | null; passportNumber: string | null; tickets: ReconTicketView[] };

export type ReconBookingTree = {
  bookingCode: string;
  hhrBookingId: number;
  preRegistered: boolean;
  status: ReconStatus;
  summary: {
    passengers: number; tickets: number; verified: number; reviewRequired: number; unreconciled: number; duplicates: number;
    expectedPax: number | null; paxStatus: "COMPLETE" | "INCOMPLETE" | "EXCEEDS" | "UNKNOWN";
  };
  linkedBooking: { reference: string; service: string } | null;
  passengers: ReconPassengerView[];
};

export type ReconcileResult = {
  scope: { sourceDocumentIds: number[]; groupCode: string | null };
  processed: number;
  skipped: { sourceDocumentId: number; page: number; reason: string }[];
  needsOcr: number[];
  created: { bookings: number; passengers: number; tickets: number };
  counts: { verified: number; reviewRequired: number; duplicates: number };
  bookings: ReconBookingTree[];
  unassigned: ReconRowView[];
};

/* --------------------------------- helpers -------------------------------- */

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  try { return value ? (JSON.parse(value) as T) : fallback; } catch { return fallback; }
}
const sv = (fields: OcrFieldMap, key: FieldKey, max?: number): string | null => {
  const f = fields[key];
  if (!f) return null;
  const text = String(f.value).trim();
  return text ? (max ? text.slice(0, max) : text) : null;
};
const sourceText = (fields: OcrFieldMap, key: FieldKey, max = 1024): string | null => {
  const f = fields[key];
  if (!f) return null;
  const raw = String(f.raw ?? f.value);
  return raw ? raw.slice(0, max) : null;
};
const numberOf = (fields: OcrFieldMap, key: FieldKey): number | null => {
  const f = fields[key];
  return f && Number.isFinite(Number(f.value)) ? Number(f.value) : null;
};
const mkIssue = (code: string, severity: Issue["severity"], message: string, field?: string, detail?: Record<string, unknown>): Issue =>
  ({ code, severity, message, ...(field ? { field } : {}), ...(detail ? { detail } : {}) });

async function bookingIsPreRegistered(reader: Reader, bookingId: number): Promise<boolean> {
  const [row] = await reader.select({ id: hhrReconciliations.id }).from(hhrReconciliations)
    .where(and(eq(hhrReconciliations.hhrBookingId, bookingId), eq(hhrReconciliations.createdBooking, true))).limit(1);
  return !row;
}

function signatureOf(fields: OcrFieldMap): Record<string, string> {
  const sig: Record<string, string> = {};
  const put = (key: string, value: string | null) => { if (value) sig[key] = value; };
  put("bookingCode", canonicalBookingCode(sv(fields, "bookingCode")));
  put("passengerName", spaceNorm(sv(fields, "passengerName")));
  put("passport", alnum(sv(fields, "passport")));
  put("train", alnum(sv(fields, "train")));
  put("coach", alnum(sv(fields, "coach")));
  put("seat", alnum(sv(fields, "seat")));
  put("travelDate", sv(fields, "travelDate"));
  const origin = sv(fields, "origin");
  const destination = sv(fields, "destination");
  put("origin", origin ? stationKey(origin) : null);
  put("destination", destination ? stationKey(destination) : null);
  return sig;
}

/** Finds or plans the passenger of a ticket inside one booking. Never edits an existing passenger. */
async function resolvePassenger(tx: Tx, bookingId: number, fields: OcrFieldMap): Promise<{ passengerId: number | null; created: boolean; issues: Issue[] }> {
  const name = sv(fields, "passengerName", 180);
  const passportValue = sv(fields, "passport", 60);
  const passport = passportValue ? alnum(passportValue) : null;
  if (!name) return { passengerId: null, created: false, issues: [] };
  const people = await tx.select().from(hhrPassengers).where(eq(hhrPassengers.hhrBookingId, bookingId)).orderBy(asc(hhrPassengers.passengerIndex), asc(hhrPassengers.id));
  const issues: Issue[] = [];
  const byPassport = passport ? people.find((p) => p.passportNumber && alnum(p.passportNumber) === passport) : undefined;
  if (byPassport) {
    if (spaceNorm(byPassport.fullName) !== spaceNorm(name)) issues.push(mkIssue("PASSENGER_NAME_DIFFERS", "WARNING", `Paspor sama dengan penumpang "${byPassport.fullName}" tetapi nama pada tiket "${name}".`, "passengerName"));
    return { passengerId: byPassport.id, created: false, issues };
  }
  const sameName = people.filter((p) => spaceNorm(p.fullName) === spaceNorm(name));
  if (passport) {
    const reusable = sameName.filter((p) => !p.passportNumber);
    if (reusable.length === 1) {
      issues.push(mkIssue("PASSENGER_MATCHED_BY_NAME_ONLY", "UNCONFIRMED", `Penumpang "${name}" dicocokkan hanya dari nama (rekaman lama tanpa paspor).`, "passengerName"));
      return { passengerId: reusable[0].id, created: false, issues };
    }
    if (sameName.length) issues.push(mkIssue("SAME_NAME_DIFFERENT_PASSPORT", "WARNING", `Sudah ada penumpang bernama "${name}" dengan paspor berbeda; dicatat sebagai penumpang terpisah.`, "passport"));
  } else if (sameName.length === 1) {
    issues.push(mkIssue("PASSENGER_MATCHED_BY_NAME_ONLY", "UNCONFIRMED", `Penumpang "${name}" dicocokkan hanya dari nama (paspor tidak terbaca).`, "passengerName"));
    return { passengerId: sameName[0].id, created: false, issues };
  } else if (sameName.length > 1) {
    issues.push(mkIssue("PASSENGER_AMBIGUOUS", "UNCONFIRMED", `Ada ${sameName.length} penumpang bernama "${name}" dan paspor tidak terbaca; dicatat sebagai penumpang baru.`, "passengerName"));
  }
  const [maxIndex] = await tx.select({ value: sql<number>`coalesce(max(${hhrPassengers.passengerIndex}), 0)` }).from(hhrPassengers).where(eq(hhrPassengers.hhrBookingId, bookingId));
  const passengerIndex = Number(maxIndex?.value || 0) + 1;
  const [created] = await tx.insert(hhrPassengers).values({
    hhrBookingId: bookingId, passengerIndex, fullName: name, passportNumber: passportValue, seatNumber: sv(fields, "seat", 20),
  }).returning({ id: hhrPassengers.id });
  return { passengerId: created.id, created: true, issues };
}

type DocMeta = { id: number; hhrBookingId: number; fileName: string | null; checksum: string | null; groupCode: string };

async function resolveDocs(scope: { sourceDocumentId?: number; groupCode?: string }): Promise<DocMeta[]> {
  const columns = { id: hhrSourceDocuments.id, hhrBookingId: hhrSourceDocuments.hhrBookingId, fileName: hhrSourceDocuments.fileName, checksum: hhrSourceDocuments.checksum, groupCode: hhrBookings.bookingCode };
  if (scope.sourceDocumentId !== undefined) {
    const id = Number(scope.sourceDocumentId);
    if (!Number.isInteger(id) || id <= 0) throw new HhrReconcileInputError("Source document id is invalid.");
    const rows = await db.select(columns).from(hhrSourceDocuments).innerJoin(hhrBookings, eq(hhrBookings.id, hhrSourceDocuments.hhrBookingId)).where(eq(hhrSourceDocuments.id, id));
    if (!rows.length) throw new HhrReconcileNotFoundError("Source document not found.");
    return rows;
  }
  if (scope.groupCode) {
    const code = canonicalBookingCode(scope.groupCode);
    if (!code) throw new HhrReconcileInputError("Group code is invalid.");
    const [group] = await db.select({ id: hhrBookings.id }).from(hhrBookings).where(eq(hhrBookings.bookingCode, code));
    if (!group) throw new HhrReconcileNotFoundError(`HHR booking ${code} not found.`);
    return db.select(columns).from(hhrSourceDocuments).innerJoin(hhrBookings, eq(hhrBookings.id, hhrSourceDocuments.hhrBookingId)).where(eq(hhrSourceDocuments.hhrBookingId, group.id)).orderBy(asc(hhrSourceDocuments.id));
  }
  throw new HhrReconcileInputError("Provide sourceDocumentId or groupCode.");
}

/* ----------------------------------- views --------------------------------- */

async function viewRows(rows: ReconRow[]): Promise<ReconRowView[]> {
  if (!rows.length) return [];
  const docs = await db.select({ id: hhrSourceDocuments.id, fileName: hhrSourceDocuments.fileName }).from(hhrSourceDocuments).where(inArray(hhrSourceDocuments.id, [...new Set(rows.map((r) => r.sourceDocumentId))]));
  const ocrs = await db.select({ id: hhrOcrResults.id, engine: hhrOcrResults.engine, mean: hhrOcrResults.meanConfidence }).from(hhrOcrResults).where(inArray(hhrOcrResults.id, [...new Set(rows.map((r) => r.ocrResultId))]));
  return rows.map((r) => {
    const evidence = parseJson<{ qrLinks?: QrLink[] }>(r.evidenceJson, {});
    const ocr = ocrs.find((o) => o.id === r.ocrResultId);
    return {
      id: r.id, status: r.status as ReconStatus, isDuplicate: r.isDuplicate, duplicateOfId: r.duplicateOfId,
      bookingCode: r.bookingCode, ticketNumber: r.ticketNumber, hhrBookingId: r.hhrBookingId, ticketId: r.ticketId, passengerId: r.passengerId,
      sourceDocumentId: r.sourceDocumentId, fileName: docs.find((d) => d.id === r.sourceDocumentId)?.fileName ?? null, page: r.page,
      ocrResultId: r.ocrResultId, ocrEngine: ocr?.engine ?? null, ocrMeanConfidence: ocr?.mean === null || ocr?.mean === undefined ? null : Number(ocr.mean),
      qrState: r.qrState, qrLinks: (evidence.qrLinks ?? []).map((l) => ({ ...l, imageUrl: `/api/hhr/qr/${l.assetId}/image` })),
      issues: [...parseJson<Issue[]>(r.baseIssuesJson, []), ...parseJson<Issue[]>(r.dupIssuesJson, [])],
      checks: parseJson<FieldCheck[]>(r.checksJson, []),
      created: { booking: r.createdBooking, ticket: r.createdTicket, passenger: r.createdPassenger },
      evaluationCount: r.evaluationCount, updatedAt: r.updatedAt,
    };
  });
}

async function buildTree(bookingId: number): Promise<ReconBookingTree | null> {
  const [booking] = await db.select().from(hhrBookings).where(eq(hhrBookings.id, bookingId));
  if (!booking) return null;
  const passengers = await db.select().from(hhrPassengers).where(eq(hhrPassengers.hhrBookingId, bookingId)).orderBy(asc(hhrPassengers.id));
  const tickets = await db.select().from(hhrTickets).where(eq(hhrTickets.hhrBookingId, bookingId)).orderBy(asc(hhrTickets.id));
  const rows = await db.select().from(hhrReconciliations).where(eq(hhrReconciliations.hhrBookingId, bookingId)).orderBy(asc(hhrReconciliations.id));
  const views = await viewRows(rows);
  const preRegistered = await bookingIsPreRegistered(db, bookingId);
  let linkedBooking: ReconBookingTree["linkedBooking"] = null;
  let expectedPax: number | null = booking.totalSeats > 0 ? booking.totalSeats : null;
  if (booking.bookingId) {
    const [op] = await db.select({ reference: bookings.reference, service: bookings.service, serviceDetails: bookings.serviceDetails }).from(bookings).where(eq(bookings.id, booking.bookingId));
    if (op) {
      linkedBooking = { reference: op.reference, service: op.service };
      const pax = Number(parseJson<{ quantities?: { pax?: number } }>(op.serviceDetails, {}).quantities?.pax);
      if (Number.isFinite(pax) && pax > 0) expectedPax = pax;
    }
  }
  const ticketViews: (ReconTicketView & { passengerId: number | null })[] = tickets.map((t) => {
    const mine = views.filter((v) => v.ticketId === t.id);
    const primary = mine.find((v) => v.created.ticket) ?? mine[0] ?? null;
    return {
      passengerId: t.hhrPassengerId, ticketId: t.id, ticketNumber: t.ticketNumber, status: primary ? primary.status : "UNRECONCILED",
      details: {
        route: t.route, travelDate: t.departureDate, trainNumber: t.trainNumber, departureTime: t.departureTime, arrivalTime: t.arrivalTime,
        coach: t.carriage, seat: t.seat, seatType: t.seatType, serviceClass: t.serviceClass, fareCurrency: t.fareCurrency, price: t.fareAmount, vat: t.vatAmount, total: t.totalAmount,
      },
      primary, duplicates: mine.filter((v) => v !== primary),
    };
  });
  const strip = ({ passengerId: _p, ...rest }: ReconTicketView & { passengerId: number | null }): ReconTicketView => { void _p; return rest; };
  const people: ReconPassengerView[] = passengers.map((p) => ({ id: p.id, fullName: p.fullName, passportNumber: p.passportNumber, tickets: ticketViews.filter((t) => t.passengerId === p.id).map(strip) }));
  const loose = ticketViews.filter((t) => !t.passengerId || !passengers.some((p) => p.id === t.passengerId));
  if (loose.length) people.push({ id: null, fullName: null, passportNumber: null, tickets: loose.map(strip) });
  const verified = ticketViews.filter((t) => t.status === "VERIFIED").length;
  const reviewRequired = ticketViews.filter((t) => t.status === "REVIEW_REQUIRED").length;
  const unreconciled = ticketViews.filter((t) => t.status === "UNRECONCILED").length;
  const paxStatus: ReconBookingTree["summary"]["paxStatus"] = expectedPax === null ? "UNKNOWN" : tickets.length === expectedPax ? "COMPLETE" : tickets.length < expectedPax ? "INCOMPLETE" : "EXCEEDS";
  return {
    bookingCode: booking.bookingCode, hhrBookingId: booking.id, preRegistered,
    status: tickets.length > 0 && verified === tickets.length ? "VERIFIED" : "REVIEW_REQUIRED",
    summary: { passengers: passengers.length, tickets: tickets.length, verified, reviewRequired, unreconciled, duplicates: views.filter((v) => v.isDuplicate).length, expectedPax, paxStatus },
    linkedBooking, passengers: people,
  };
}

/** The reconciled grouping of one booking code (Booking -> Passengers -> Tickets), with evidence. */
export async function getReconciledBooking(bookingCode: string): Promise<ReconBookingTree> {
  const code = canonicalBookingCode(bookingCode);
  if (!code) throw new HhrReconcileInputError("Booking code is invalid.");
  const [row] = await db.select({ id: hhrBookings.id }).from(hhrBookings).where(eq(hhrBookings.bookingCode, code));
  if (!row) throw new HhrReconcileNotFoundError(`HHR booking ${code} not found.`);
  return (await buildTree(row.id)) as ReconBookingTree;
}

async function buildScopeResult(docs: DocMeta[], extra: Pick<ReconcileResult, "processed" | "skipped" | "needsOcr" | "created">, groupCode: string | null): Promise<ReconcileResult> {
  const docIds = docs.map((d) => d.id);
  const rows = docIds.length ? await db.select().from(hhrReconciliations).where(inArray(hhrReconciliations.sourceDocumentId, docIds)).orderBy(asc(hhrReconciliations.id)) : [];
  const bookingIds = [...new Set(rows.map((r) => r.hhrBookingId).filter((id): id is number => id !== null))];
  const trees: ReconBookingTree[] = [];
  for (const id of bookingIds) { const tree = await buildTree(id); if (tree) trees.push(tree); }
  const unassigned = await viewRows(rows.filter((r) => r.hhrBookingId === null));
  return {
    scope: { sourceDocumentIds: docIds, groupCode }, ...extra,
    counts: { verified: rows.filter((r) => r.status === "VERIFIED").length, reviewRequired: rows.filter((r) => r.status === "REVIEW_REQUIRED").length, duplicates: rows.filter((r) => r.isDuplicate).length },
    bookings: trees, unassigned,
  };
}

/** Returns what is already reconciled for a scope (never processes anything). */
export async function getReconciliationForScope(scope: { sourceDocumentId?: number; groupCode?: string }): Promise<ReconcileResult> {
  const docs = await resolveDocs(scope);
  return buildScopeResult(docs, { processed: 0, skipped: [], needsOcr: [], created: { bookings: 0, passengers: 0, tickets: 0 } }, scope.groupCode ? canonicalBookingCode(scope.groupCode) : null);
}

/* ------------------------------- reconcile --------------------------------- */

export async function reconcileScope(scope: { sourceDocumentId?: number; groupCode?: string }): Promise<ReconcileResult> {
  const docs = await resolveDocs(scope);
  if (!docs.length) throw new HhrReconcileInputError("Tidak ada dokumen sumber pada cakupan ini.");
  const docIds = docs.map((d) => d.id);
  const skipped: ReconcileResult["skipped"] = [];
  const created = { bookings: 0, passengers: 0, tickets: 0 };
  let processed = 0;
  let needsOcr: number[] = [];

  await db.transaction(async (tx) => {
    // One reconciliation at a time: grouping and duplicate detection need a consistent view.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(7314, 1)`);
    const ocrRows = await tx.select().from(hhrOcrResults).where(inArray(hhrOcrResults.sourceDocumentId, docIds)).orderBy(asc(hhrOcrResults.id));
    needsOcr = docIds.filter((id) => !ocrRows.some((o) => o.sourceDocumentId === id));
    const qrRows = await tx.select({
      id: hhrQrAssets.id, sourceDocumentId: hhrQrAssets.sourceDocumentId, page: hhrQrAssets.qrPage, index: hhrQrAssets.qrIndex,
      status: hhrQrAssets.qrDecodeStatus, payloadB64: hhrQrAssets.qrPayloadB64, payloadChecksum: hhrQrAssets.qrPayloadChecksum,
    }).from(hhrQrAssets).where(inArray(hhrQrAssets.sourceDocumentId, docIds)).orderBy(asc(hhrQrAssets.qrPage), asc(hhrQrAssets.qrIndex));

    const prev = new Map<number, { status: string; hash: string | null; isNew: boolean }>();
    const scopeRowIds = new Set<number>();

    for (const o of ocrRows) {
      const parsed = parseJson<OcrFieldsJson>(o.normalizedJson, {});
      const fields = parsed.fields ?? {};
      const warnings = parsed.warnings ?? [];
      if (o.ocrStatus !== "EXTRACTED") { skipped.push({ sourceDocumentId: o.sourceDocumentId, page: o.page, reason: `OCR_${o.ocrStatus}` }); continue; }
      if (!IDENTITYISH.some((k) => fields[k])) { skipped.push({ sourceDocumentId: o.sourceDocumentId, page: o.page, reason: "NOT_A_TICKET_PAGE" }); continue; }
      const doc = docs.find((d) => d.id === o.sourceDocumentId)!;

      // ---- QR evidence for this exact page (read only) ----
      const docQr = qrRows.filter((q) => q.sourceDocumentId === o.sourceDocumentId);
      const pageQr = docQr.filter((q) => q.page === o.page);
      const decoded = pageQr.filter((q) => q.status === "DECODED" && q.payloadB64);
      const qr: QrEvidence = {
        state: pageQr.length === 0 ? "NOT_EXTRACTED" : decoded.length ? "FOUND" : "NOT_FOUND",
        assets: decoded.map((q) => ({ id: q.id, payload: Buffer.from(q.payloadB64 as string, "base64").toString("utf8"), payloadChecksum: q.payloadChecksum, page: q.page, index: q.index })),
      };

      // ---- identity + existing data (state BEFORE this candidate creates anything) ----
      const originalBookingCode = sourceText(fields, "bookingCode");
      const ocrCode = canonicalBookingCode(sv(fields, "bookingCode"));
      const ticketRaw = sv(fields, "ticketNumber", 60);
      const originalTicketNumber = sourceText(fields, "ticketNumber");
      const ticketNo = ticketRaw ? ticketRaw.toUpperCase() : null;
      const [existingRow] = await tx.select().from(hhrReconciliations).where(and(eq(hhrReconciliations.sourceDocumentId, o.sourceDocumentId), eq(hhrReconciliations.page, o.page)));
      const [bookingRow] = ocrCode ? await tx.select().from(hhrBookings).where(eq(hhrBookings.bookingCode, ocrCode)) : [];
      const bookingIndependent = bookingRow ? await bookingIsPreRegistered(tx, bookingRow.id) : false;
      const [ticketRow] = ticketNo
        ? await tx.select().from(hhrTickets).where(sql`upper(regexp_replace(${hhrTickets.ticketNumber}, '[^A-Za-z0-9]', '', 'g')) = ${alnum(ticketNo)}`).limit(1)
        : [];
      let ticketContext: ExistingContext["ticket"] = null;
      if (ticketRow) {
        const [tb] = await tx.select({ code: hhrBookings.bookingCode }).from(hhrBookings).where(eq(hhrBookings.id, ticketRow.hhrBookingId));
        const [tp] = ticketRow.hhrPassengerId ? await tx.select().from(hhrPassengers).where(eq(hhrPassengers.id, ticketRow.hhrPassengerId)) : [];
        const makers = await tx.select({ id: hhrReconciliations.id }).from(hhrReconciliations).where(and(eq(hhrReconciliations.ticketId, ticketRow.id), eq(hhrReconciliations.createdTicket, true)));
        const origin = !makers.length ? "INDEPENDENT" : makers.some((m) => m.id === existingRow?.id) ? "SELF" : "OTHER_RECON";
        ticketContext = {
          origin, bookingCode: tb?.code ?? "", passengerName: tp?.fullName ?? null, passportNumber: tp?.passportNumber ?? null,
          trainNumber: ticketRow.trainNumber, coach: ticketRow.carriage, seat: ticketRow.seat, travelDate: ticketRow.departureDate, route: ticketRow.route,
        };
      }
      // Records that reconciliation itself created are not evidence: a derived ticket is only drift-checked (selfTicket),
      // and a derived booking is not passed at all. This keeps the result identical before and after those records exist.
      const context: ExistingContext = {
        ticket: ticketContext && ticketContext.origin !== "SELF" ? ticketContext : null,
        selfTicket: ticketContext && ticketContext.origin === "SELF" ? ticketContext : null,
        booking: bookingRow && bookingIndependent ? { independent: true, code: bookingRow.bookingCode, route: bookingRow.route, departureDate: bookingRow.departureDate } : null,
        filedUnder: { code: doc.groupCode, autoGenerated: AUTO_GROUP_RE.test(doc.groupCode) },
      };

      // ---- grouping: Booking Code -> HHR booking -> passenger -> ticket (insert only) ----
      const extra: Issue[] = existingRow ? parseJson<Issue[]>(existingRow.baseIssuesJson, []).filter((i) => CARRY_CODES.has(i.code)) : [];
      let createdBooking = existingRow?.createdBooking ?? false;
      let createdTicket = existingRow?.createdTicket ?? false;
      let createdPassenger = existingRow?.createdPassenger ?? false;
      let targetBooking = bookingRow;
      let finalTicket = ticketRow;
      if (ocrCode && ticketNo && !ticketRow) {
        if (!targetBooking) {
          const currency = sv(fields, "currency");
          [targetBooking] = await tx.insert(hhrBookings).values({
            bookingCode: ocrCode, originalBookingCode, source: "RECONCILIATION",
            currency: currency && CURRENCIES.includes(currency) ? currency : "SAR", status: "DRAFT",
            notes: "Dibuat otomatis dari rekonsiliasi tiket HHR (QR + OCR). Rute/tanggal tidak diisi: setiap tiket menyimpan perjalanannya sendiri.",
          }).returning();
          createdBooking = true; created.bookings += 1;
          await tx.insert(hhrAuditLog).values({ event: "BOOKING_CREATED", actor: "System (reconciliation)", bookingId: targetBooking.id, bookingCode: targetBooking.bookingCode, entityId: targetBooking.id, entityType: "booking", result: "CREATED", detail: "Grup booking HHR dibuat dari hasil rekonsiliasi tiket." });
        }
        const passenger = await resolvePassenger(tx, targetBooking.id, fields);
        extra.push(...passenger.issues);
        if (passenger.created) {
          createdPassenger = true; created.passengers += 1;
          await tx.insert(hhrAuditLog).values({ event: "PASSENGER_CREATED", actor: "System (reconciliation)", bookingId: targetBooking.id, bookingCode: targetBooking.bookingCode, passengerId: passenger.passengerId, passengerName: sv(fields, "passengerName", 180), entityId: passenger.passengerId, entityType: "passenger", result: "CREATED", detail: "Penumpang tercatat dari hasil baca tiket." });
        }
        const origin = sv(fields, "origin");
        const destination = sv(fields, "destination");
        const currency = sv(fields, "currency");
        [finalTicket] = await tx.insert(hhrTickets).values({
          hhrBookingId: targetBooking.id, hhrPassengerId: passenger.passengerId,
          sourceDocumentId: o.sourceDocumentId, ticketNumber: ticketNo, originalTicketNumber,
          route: origin && destination ? `${origin} - ${destination}`.slice(0, 120) : null, departureDate: sv(fields, "travelDate"),
          serviceClass: sv(fields, "serviceClass", 40), carriage: sv(fields, "coach", 20), seat: sv(fields, "seat", 20),
          fareCurrency: currency && CURRENCIES.includes(currency) ? currency : targetBooking.currency, fareAmount: (numberOf(fields, "price") ?? 0).toFixed(2),
          trainNumber: sv(fields, "train", 20), departureTime: sv(fields, "departure", 5), arrivalTime: sv(fields, "arrival", 5), seatType: sv(fields, "seatType", 24),
          vatAmount: numberOf(fields, "vat")?.toFixed(2) ?? null, totalAmount: numberOf(fields, "total")?.toFixed(2) ?? null,
        }).returning();
        createdTicket = true; created.tickets += 1;
        await tx.insert(hhrAuditLog).values({ event: "TICKET_CREATED", actor: "System (reconciliation)", bookingId: finalTicket.hhrBookingId, bookingCode: targetBooking.bookingCode, passengerId: finalTicket.hhrPassengerId, passengerName: sv(fields, "passengerName", 180), ticketId: finalTicket.id, ticketNumber: finalTicket.ticketNumber, entityId: finalTicket.id, entityType: "ticket", result: "CREATED", detail: "Tiket dibuat dari hasil rekonsiliasi QR + OCR." });
      }

      // ---- evaluate (pure) ----
      const evaluation = evaluateCandidate({ fields, ocrWarnings: warnings, qr, existing: context, extraIssues: extra });
      const sig = signatureOf(fields);
      const primaryQr = evaluation.qrLinks.find((link) => link.match === "BOTH")
        ?? evaluation.qrLinks.find((link) => link.match === "TICKET_NUMBER")
        ?? evaluation.qrLinks.find((link) => link.match === "BOOKING_CODE")
        ?? null;
      const values = {
        hhrBookingId: finalTicket ? finalTicket.hhrBookingId : (targetBooking?.id ?? null),
        ocrResultId: o.id, bookingCode: ocrCode, originalBookingCode, ticketNumber: ticketNo, originalTicketNumber,
        ticketId: finalTicket?.id ?? null, originalQrAssetId: primaryQr?.assetId ?? null, passengerId: finalTicket?.hhrPassengerId ?? null,
        createdBooking, createdTicket, createdPassenger,
        qrState: qr.state, qrAssetIds: evaluation.qrLinks.map((l) => l.assetId),
        qrChecksums: JSON.stringify(qr.assets.map((a) => a.payloadChecksum).filter((c): c is string => !!c)),
        fileChecksum: doc.checksum, seatKey: seatKeyOf(sig), paxKey: paxKeyOf(sig), signatureJson: JSON.stringify(sig),
        checksJson: JSON.stringify(evaluation.checks), baseIssuesJson: JSON.stringify(evaluation.issues),
        evidenceJson: JSON.stringify({ qrLinks: evaluation.qrLinks, ocr: { id: o.id, engine: o.engine, meanConfidence: o.meanConfidence }, filedUnder: context.filedUnder, ticketOrigin: ticketContext && ticketContext.origin !== "SELF" ? ticketContext.origin : null, bookingIndependent }),
      };
      const provisionalHash = issuesHash(evaluation.issues);
      if (existingRow) {
        prev.set(existingRow.id, { status: existingRow.status, hash: existingRow.issuesHash, isNew: false });
        scopeRowIds.add(existingRow.id);
        const same = existingRow.ocrResultId === values.ocrResultId && existingRow.hhrBookingId === values.hhrBookingId && existingRow.ticketId === values.ticketId
          && existingRow.passengerId === values.passengerId && existingRow.bookingCode === values.bookingCode && existingRow.ticketNumber === values.ticketNumber
          && existingRow.qrState === values.qrState && existingRow.createdBooking === createdBooking && existingRow.createdTicket === createdTicket
          && existingRow.createdPassenger === createdPassenger && existingRow.checksJson === values.checksJson && existingRow.baseIssuesJson === values.baseIssuesJson
          && existingRow.evidenceJson === values.evidenceJson && existingRow.signatureJson === values.signatureJson && existingRow.fileChecksum === values.fileChecksum
          && JSON.stringify(existingRow.qrAssetIds) === JSON.stringify(values.qrAssetIds);
        if (!same) {
          await tx.update(hhrReconciliations).set({
            ...values, status: evaluation.status, issuesHash: provisionalHash, evaluationCount: sql`${hhrReconciliations.evaluationCount} + 1`,
            updatedAt: new Date(), evaluatedAt: new Date(),
          }).where(eq(hhrReconciliations.id, existingRow.id));
        }
      } else {
        const [inserted] = await tx.insert(hhrReconciliations).values({
          ...values, sourceDocumentId: o.sourceDocumentId, page: o.page, status: evaluation.status, issuesHash: provisionalHash, dupIssuesJson: "[]",
        }).returning({ id: hhrReconciliations.id });
        prev.set(inserted.id, { status: "", hash: null, isNew: true });
        scopeRowIds.add(inserted.id);
      }
      processed += 1;
    }

    // ---- duplicate detection over everything reconciled so far (global), then final status + audit log ----
    const all = await tx.select({
      id: hhrReconciliations.id, ticketNumber: hhrReconciliations.ticketNumber, sourceDocumentId: hhrReconciliations.sourceDocumentId,
      fileChecksum: hhrReconciliations.fileChecksum, qrChecksums: hhrReconciliations.qrChecksums, seatKey: hhrReconciliations.seatKey,
      paxKey: hhrReconciliations.paxKey, signatureJson: hhrReconciliations.signatureJson, baseIssuesJson: hhrReconciliations.baseIssuesJson,
      dupIssuesJson: hhrReconciliations.dupIssuesJson, status: hhrReconciliations.status, issuesHash: hhrReconciliations.issuesHash,
      isDuplicate: hhrReconciliations.isDuplicate, duplicateOfId: hhrReconciliations.duplicateOfId,
    }).from(hhrReconciliations).orderBy(asc(hhrReconciliations.id));
    const records: DupRecord[] = all.map((r) => ({
      id: r.id, documentId: r.sourceDocumentId, ticketNumber: r.ticketNumber, fileChecksum: r.fileChecksum,
      qrChecksums: parseJson<string[]>(r.qrChecksums, []), seatKey: r.seatKey, paxKey: r.paxKey, sig: parseJson<Record<string, string>>(r.signatureJson, {}),
    }));
    const verdicts = detectDuplicates(records);
    for (const r of all) {
      const verdict = verdicts.get(r.id)!;
      const combined = [...parseJson<Issue[]>(r.baseIssuesJson, []), ...verdict.issues];
      const status = statusOf(combined);
      const hash = issuesHash(combined);
      const dupJson = JSON.stringify(verdict.issues);
      const before = prev.get(r.id) ?? { status: r.status, hash: r.issuesHash, isNew: false };
      const changed = r.status !== status || r.issuesHash !== hash || r.isDuplicate !== verdict.isDuplicate || r.duplicateOfId !== verdict.duplicateOfId || r.dupIssuesJson !== dupJson;
      if (changed) {
        await tx.update(hhrReconciliations).set({ status, issuesHash: hash, isDuplicate: verdict.isDuplicate, duplicateOfId: verdict.duplicateOfId, dupIssuesJson: dupJson, updatedAt: new Date() }).where(eq(hhrReconciliations.id, r.id));
      }
      const detail = JSON.stringify(combined.filter((i) => i.severity === "CONFLICT" || i.severity === "UNCONFIRMED").map((i) => i.code));
      if (before.isNew) await tx.insert(hhrReconciliationLog).values({ reconciliationId: r.id, event: "CREATED", toStatus: status, detail });
      else if (before.status !== status) await tx.insert(hhrReconciliationLog).values({ reconciliationId: r.id, event: "STATUS_CHANGED", fromStatus: before.status, toStatus: status, detail });
      else if (before.hash !== hash) await tx.insert(hhrReconciliationLog).values({ reconciliationId: r.id, event: "ISSUES_CHANGED", fromStatus: before.status, toStatus: status, detail });
    }
    void scopeRowIds;
  });

  return buildScopeResult(docs, { processed, skipped, needsOcr, created }, scope.groupCode ? canonicalBookingCode(scope.groupCode) : null);
}
