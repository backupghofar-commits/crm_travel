import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, hhrBookings, hhrPassengers, hhrQrAssets, hhrReconciliations, hhrSourceDocuments, hhrTickets, parties } from "@/db/schema";

/* ==========================================================================
   HHR (Haramain High Speed Railway) — ISOLATED DATA LAYER
   --------------------------------------------------------------------------
   Scope: models, types and data services only. No UI, no HTTP routes.
   Existing booking / payment / document models are reused where compatible
   and are never modified by this module.

   Grouping hierarchy (booking_code is the primary grouping key):
     HHR Booking -> Passengers -> Tickets -> Source Documents
                                     \----> QR Assets (original preserved)
   ========================================================================== */

/* ---------------------------------- models -------------------------------- */

export type HhrBooking = typeof hhrBookings.$inferSelect;
export type HhrPassenger = typeof hhrPassengers.$inferSelect;
export type HhrTicket = typeof hhrTickets.$inferSelect;
export type HhrSourceDocument = typeof hhrSourceDocuments.$inferSelect;
export type HhrQrAsset = typeof hhrQrAssets.$inferSelect;

export type HhrTicketSourceReference = {
  ticketId: number | null;
  reconciliationId: number;
  sourceDocumentId: number;
  page: number;
  primaryQrAssetId: number | null;
  qrAssetIds: number[];
};
export type HhrBookingTree = {
  booking: HhrBooking;
  client: { id: number; name: string; code: string } | null;
  vendor: { id: number; name: string; code: string } | null;
  passengers: HhrPassenger[];
  tickets: HhrTicket[];
  ticketSources: HhrTicketSourceReference[];
  documents: HhrSourceDocument[];
  qrAssets: HhrQrAsset[];
};

export type HhrBookingSummary = {
  booking: HhrBooking;
  clientName: string | null;
  vendorName: string | null;
  passengerCount: number;
  ticketCount: number;
  documentCount: number;
  qrAssetCount: number;
};

/* ---------------------------------- inputs -------------------------------- */

export type HhrPassengerInput = {
  fullName: string;
  /** 1-based stable ordering within the Booking Code group; assigned automatically when omitted. */
  passengerIndex?: number | null;
  passportNumber?: string | null;
  nationality?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  seatNumber?: string | null;
  pnr?: string | null;
  status?: string;
};

export type HhrTicketInput = {
  ticketNumber: string;
  /** Exact text found on the source ticket. `ticketNumber` remains the unique lookup value. */
  originalTicketNumber?: string | null;
  /** Primary source page/file for this issued ticket. Duplicate pages stay on separate reconciliation rows. */
  sourceDocumentId?: number | null;
  hhrPassengerId?: number | null;
  /** 0-based index into the `passengers` array of the same create request. */
  passengerIndex?: number | null;
  pnr?: string | null;
  route?: string | null;
  departureDate?: string | null;
  arrivalDate?: string | null;
  serviceClass?: string | null;
  carriage?: string | null;
  seat?: string | null;
  status?: string;
  fareCurrency?: string;
  fareAmount?: number | string;
};

export type HhrSourceDocumentInput = {
  documentType: string;
  /** Exact name supplied by the uploading device; separate from the safe display/download filename. */
  originalFileName?: string | null;
  uploadedBy?: string | null;
  pageCount?: number | null;
  processingStatus?: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileData?: string | null;
  source?: string;
  notes?: string | null;
};

export type HhrQrAssetInput = {
  originalPayload?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  fileData?: string | null;
  capturedAt?: string | null;
};

export type HhrBookingInput = {
  /** Canonical group key. It is normalized to uppercase by normalizeBookingCode. */
  bookingCode: string;
  /** Exact original code as received/extracted (including its source formatting); never normalized. */
  originalBookingCode?: string | null;
  source?: string;
  bookingId?: number | null;
  clientId?: number | null;
  vendorId?: number | null;
  route?: string | null;
  departureDate?: string | null;
  serviceClass?: string | null;
  currency?: string;
  totalSeats?: number;
  status?: string;
  notes?: string | null;
  passengers?: HhrPassengerInput[];
  tickets?: HhrTicketInput[];
};

/* --------------------------------- constants ------------------------------ */

export const HHR_BOOKING_STATUSES = ["DRAFT", "CONFIRMED", "TICKETED", "CANCELLED"] as const;
export const HHR_PASSENGER_STATUSES = ["REGISTERED", "TICKETED", "BOARDED", "CANCELLED"] as const;
export const HHR_TICKET_STATUSES = ["ISSUED", "VOID", "REFUNDED", "USED"] as const;
export const HHR_DOCUMENT_TYPES = ["PDF", "CSV", "IMAGE", "QR_TEXT", "OTHER"] as const;
export const HHR_SOURCES = ["IMPORT", "SCAN", "MANUAL", "EMAIL"] as const;
export const HHR_BOOKING_SOURCES = ["IMPORT", "RECONCILIATION", "LINKED_BOOKING", "MANUAL"] as const;
export const HHR_DOCUMENT_PROCESSING_STATUSES = ["UPLOADED", "QR_PARTIAL", "QR_PROCESSED", "OCR_PARTIAL", "OCR_PROCESSED", "RECONCILED", "PROCESSING_ERROR"] as const;
const PROCESSING_RANK: Record<(typeof HHR_DOCUMENT_PROCESSING_STATUSES)[number], number> = { UPLOADED: 0, QR_PARTIAL: 1, QR_PROCESSED: 2, OCR_PARTIAL: 3, OCR_PROCESSED: 4, RECONCILED: 5, PROCESSING_ERROR: 0 };

export const CURRENCIES = ["IDR", "SAR", "USD"] as const;
export const MAX_HHR_FILE_BYTES = 8 * 1024 * 1024;
const ALLOWED_DOC_MIME = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const ALLOWED_QR_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

/* --------------------------------- helpers -------------------------------- */

/** Booking code is the primary grouping key: normalised, uppercase, unique. */
export function normalizeBookingCode(raw: unknown): string {
  const code = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  if (!code) throw new Error("Booking code is required.");
  return code;
}

function assertStatus(value: string | undefined, allowed: readonly string[], fallback: string, label: string): string {
  if (value === undefined || value === null || value === "") return fallback;
  if (!allowed.includes(value)) throw new Error(`Invalid ${label}: ${value}.`);
  return value;
}

function assertDate(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error(`${label} must use YYYY-MM-DD.`);
  return text;
}

function textOrNull(value: unknown, max: number): string | null {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, max) : null;
}

function readDataUrl(fileData: unknown, allowed: Set<string>, label: string): { mimeType: string; bytes: Buffer } {
  const dataUrl = String(fileData ?? "");
  const match = dataUrl.match(/^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/);
  if (!match) throw new Error(`${label}: expected a base64 data URL.`);
  const mimeType = match[1].toLowerCase();
  if (!allowed.has(mimeType)) throw new Error(`${label}: file type ${mimeType} is not supported.`);
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length) throw new Error(`${label}: file is empty.`);
  if (bytes.length > MAX_HHR_FILE_BYTES) throw new Error(`${label}: file must be 8 MB or smaller.`);
  return { mimeType, bytes };
}

function checksumOf(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: string; cause?: { code?: string } | null };
  return candidate.code === "23505" || candidate.cause?.code === "23505";
}

/** Executor abstraction so a tree can be read inside or outside a transaction. */
type QueryExecutor = Pick<typeof db, "select">;

async function loadTree(id: number, executor: QueryExecutor = db): Promise<HhrBookingTree> {
  const [booking] = await executor.select().from(hhrBookings).where(eq(hhrBookings.id, id));
  if (!booking) throw new Error("HHR booking not found.");
  // Sequential reads: a transaction shares one connection, so parallel queries
  // would trigger node-postgres concurrency warnings for no real gain here.
  const client = booking.clientId ? (await executor.select({ id: parties.id, name: parties.name, code: parties.code }).from(parties).where(eq(parties.id, booking.clientId)))[0] ?? null : null;
  const vendor = booking.vendorId ? (await executor.select({ id: parties.id, name: parties.name, code: parties.code }).from(parties).where(eq(parties.id, booking.vendorId)))[0] ?? null : null;
  const passengers = await executor.select().from(hhrPassengers).where(eq(hhrPassengers.hhrBookingId, id)).orderBy(hhrPassengers.id);
  const tickets = await executor.select().from(hhrTickets).where(eq(hhrTickets.hhrBookingId, id)).orderBy(hhrTickets.id);
  const documents = await executor.select().from(hhrSourceDocuments).where(eq(hhrSourceDocuments.hhrBookingId, id)).orderBy(desc(hhrSourceDocuments.id));
  const ticketIds = tickets.map((t) => t.id);
  const ticketSources = ticketIds.length ? await executor.select({
    ticketId: hhrReconciliations.ticketId, reconciliationId: hhrReconciliations.id, sourceDocumentId: hhrReconciliations.sourceDocumentId,
    page: hhrReconciliations.page, primaryQrAssetId: hhrReconciliations.originalQrAssetId, qrAssetIds: hhrReconciliations.qrAssetIds,
  }).from(hhrReconciliations).where(and(eq(hhrReconciliations.hhrBookingId, id), inArray(hhrReconciliations.ticketId, ticketIds))).orderBy(asc(hhrReconciliations.page)) : [];
  const qrAssets = await executor.select().from(hhrQrAssets)
    .where(or(eq(hhrQrAssets.hhrBookingId, id), ticketIds.length ? inArray(hhrQrAssets.hhrTicketId, ticketIds) : undefined))
    .orderBy(desc(hhrQrAssets.id));
  return { booking, client, vendor, passengers, tickets, ticketSources, documents, qrAssets };
}

/* ------------------------------- services -------------------------------- */

/** Creates an HHR booking group (booking_code) with optional passengers/tickets. */
export async function createHhrBooking(input: HhrBookingInput): Promise<HhrBookingTree> {
  // `bookingCode` is the canonical internal grouping key. Keep the external source string separately; an auto-generated import-group code is not a source booking code.
  const originalBookingCode = input.originalBookingCode === undefined || input.originalBookingCode === null ? null : String(input.originalBookingCode);
  if (originalBookingCode !== null && originalBookingCode.length > 240) throw new Error("Original booking code must be 240 characters or fewer.");
  const bookingCode = normalizeBookingCode(input.bookingCode);
  const source = assertStatus(input.source, HHR_BOOKING_SOURCES, "MANUAL", "HHR booking source");
  const currency = input.currency === undefined ? "SAR" : String(input.currency).toUpperCase();
  if (!CURRENCIES.includes(currency as (typeof CURRENCIES)[number])) throw new Error("Unsupported currency.");
  const status = assertStatus(input.status, HHR_BOOKING_STATUSES, "DRAFT", "HHR booking status");
  const departureDate = assertDate(input.departureDate, "Departure date");

  const [existing] = await db.select({ id: hhrBookings.id }).from(hhrBookings).where(eq(hhrBookings.bookingCode, bookingCode));
  if (existing) throw new Error(`Booking code ${bookingCode} already exists.`);
  for (const [id, label] of [[input.bookingId, "Booking"], [input.clientId, "Client"], [input.vendorId, "Vendor"]] as const) {
    if (!id) continue;
    const table = label === "Booking" ? bookings : parties;
    const [row] = await db.select({ id: table.id }).from(table).where(eq(table.id, id));
    if (!row) throw new Error(`${label} not found.`);
  }
  if (input.clientId && input.vendorId && input.clientId === input.vendorId) throw new Error("Client and vendor must differ.");

  const passengerInputs = input.passengers ?? [];
  const ticketInputs = input.tickets ?? [];
  const seenTickets = new Set<string>();

  return db.transaction(async (tx) => {
    const [booking] = await tx.insert(hhrBookings).values({
      bookingCode, originalBookingCode, source, bookingId: input.bookingId ?? null, clientId: input.clientId ?? null, vendorId: input.vendorId ?? null,
      route: textOrNull(input.route, 120), departureDate, serviceClass: textOrNull(input.serviceClass, 40),
      currency, totalSeats: Math.max(0, Math.floor(Number(input.totalSeats) || 0)), status,
      notes: textOrNull(input.notes, 4000),
    }).returning();

    const passengers: HhrPassenger[] = [];
    const passengerIndexes = new Set<number>();
    for (let passengerOffset = 0; passengerOffset < passengerInputs.length; passengerOffset += 1) {
      const passenger = passengerInputs[passengerOffset];
      if (!String(passenger.fullName ?? "").trim()) throw new Error("Passenger name is required.");
      const passengerIndex = passenger.passengerIndex === undefined || passenger.passengerIndex === null ? passengerOffset + 1 : Number(passenger.passengerIndex);
      if (!Number.isInteger(passengerIndex) || passengerIndex < 1 || passengerIndexes.has(passengerIndex)) throw new Error(`Passenger index ${passenger.passengerIndex ?? passengerOffset + 1} is invalid or duplicated for booking ${bookingCode}.`);
      passengerIndexes.add(passengerIndex);
      const [row] = await tx.insert(hhrPassengers).values({
        hhrBookingId: booking.id, passengerIndex, fullName: String(passenger.fullName).trim().slice(0, 180),
        passportNumber: textOrNull(passenger.passportNumber, 60), nationality: textOrNull(passenger.nationality, 80),
        dateOfBirth: assertDate(passenger.dateOfBirth, "Date of birth"), gender: textOrNull(passenger.gender, 12),
        seatNumber: textOrNull(passenger.seatNumber, 20), pnr: textOrNull(passenger.pnr, 40),
        status: assertStatus(passenger.status, HHR_PASSENGER_STATUSES, "REGISTERED", "passenger status"),
      }).returning();
      passengers.push(row);
    }

    const tickets: HhrTicket[] = [];
    for (const ticket of ticketInputs) {
      const ticketNumber = String(ticket.ticketNumber ?? "").trim().slice(0, 60);
      if (!ticketNumber) throw new Error("Ticket number is required.");
      if (seenTickets.has(ticketNumber)) throw new Error(`Duplicate ticket number ${ticketNumber}.`);
      seenTickets.add(ticketNumber);
      let passengerId: number | null = null;
      if (ticket.passengerIndex !== undefined && ticket.passengerIndex !== null) {
        const index = Number(ticket.passengerIndex);
        if (!Number.isInteger(index) || index < 0 || index >= passengers.length) {
          throw new Error(`Passenger index ${ticket.passengerIndex} is out of range for booking ${bookingCode}.`);
        }
        passengerId = passengers[index].id;
      } else if (ticket.hhrPassengerId) {
        passengerId = Number(ticket.hhrPassengerId);
        if (!passengers.some((p) => p.id === passengerId)) throw new Error(`Passenger ${passengerId} does not belong to booking ${bookingCode}.`);
      }
      const originalTicketNumber = String(ticket.originalTicketNumber ?? ticket.ticketNumber ?? "");
      if (!originalTicketNumber || originalTicketNumber.length > 240) throw new Error("Original ticket number is required and must be 240 characters or fewer.");
      const sourceDocumentId = ticket.sourceDocumentId ? Number(ticket.sourceDocumentId) : null;
      if (sourceDocumentId) {
        const [sourceDoc] = await tx.select({ id: hhrSourceDocuments.id, hhrBookingId: hhrSourceDocuments.hhrBookingId }).from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, sourceDocumentId));
        if (!sourceDoc || sourceDoc.hhrBookingId !== booking.id) throw new Error("Ticket source document must belong to the same HHR booking.");
      }
      const fareCurrency = String(ticket.fareCurrency ?? booking.currency).toUpperCase();
      if (!CURRENCIES.includes(fareCurrency as (typeof CURRENCIES)[number])) throw new Error("Unsupported fare currency.");
      const fareAmount = Number(ticket.fareAmount ?? 0);
      if (!Number.isFinite(fareAmount) || fareAmount < 0) throw new Error("Fare amount must be zero or greater.");
      let row: HhrTicket;
      try {
        [row] = await tx.insert(hhrTickets).values({
          hhrBookingId: booking.id, hhrPassengerId: passengerId, sourceDocumentId, ticketNumber, originalTicketNumber, pnr: textOrNull(ticket.pnr, 40),
          route: textOrNull(ticket.route, 120), departureDate: assertDate(ticket.departureDate, "Departure date"),
          arrivalDate: assertDate(ticket.arrivalDate, "Arrival date"), serviceClass: textOrNull(ticket.serviceClass, 40),
          carriage: textOrNull(ticket.carriage, 20), seat: textOrNull(ticket.seat, 20),
          status: assertStatus(ticket.status, HHR_TICKET_STATUSES, "ISSUED", "ticket status"),
          fareCurrency, fareAmount: fareAmount.toFixed(2),
        }).returning();
      } catch (error) {
        if (isUniqueViolation(error)) throw new Error(`Ticket number ${ticketNumber} already exists.`);
        throw error;
      }
      tickets.push(row);
    }
    return loadTree(booking.id, tx as unknown as QueryExecutor);
  });
}

/** Returns the full HHR group (booking, passengers, tickets, documents, QR assets). */
export async function getHhrBookingTreeByCode(bookingCode: string): Promise<HhrBookingTree> {
  const code = normalizeBookingCode(bookingCode);
  const [booking] = await db.select({ id: hhrBookings.id }).from(hhrBookings).where(eq(hhrBookings.bookingCode, code));
  if (!booking) throw new Error(`HHR booking ${code} not found.`);
  return loadTree(booking.id);
}

export async function getHhrBookingTreeById(id: number): Promise<HhrBookingTree> {
  return loadTree(Number(id));
}

export async function listHhrBookings(): Promise<HhrBookingSummary[]> {
  const rows = await db.select().from(hhrBookings).orderBy(desc(hhrBookings.id));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [partyNames, passengers, tickets, documents] = await Promise.all([
    db.select({ id: parties.id, name: parties.name }).from(parties),
    db.select({ hhrBookingId: hhrPassengers.hhrBookingId }).from(hhrPassengers).where(inArray(hhrPassengers.hhrBookingId, ids)),
    db.select({ id: hhrTickets.id, hhrBookingId: hhrTickets.hhrBookingId }).from(hhrTickets).where(inArray(hhrTickets.hhrBookingId, ids)),
    db.select({ hhrBookingId: hhrSourceDocuments.hhrBookingId }).from(hhrSourceDocuments).where(inArray(hhrSourceDocuments.hhrBookingId, ids)),
  ]);
  const ticketIds = tickets.map((t) => t.id);
  const qrAssets = await db.select({ id: hhrQrAssets.id, hhrBookingId: hhrQrAssets.hhrBookingId, hhrTicketId: hhrQrAssets.hhrTicketId, status: hhrQrAssets.qrDecodeStatus })
    .from(hhrQrAssets)
    .where(or(inArray(hhrQrAssets.hhrBookingId, ids), ticketIds.length ? inArray(hhrQrAssets.hhrTicketId, ticketIds) : undefined));
  const partyNameMap = new Map(partyNames.map((p) => [p.id, p.name]));
  const paxCountMap = new Map<number, number>();
  for (const p of passengers) {
    paxCountMap.set(p.hhrBookingId, (paxCountMap.get(p.hhrBookingId) ?? 0) + 1);
  }
  const docCountMap = new Map<number, number>();
  for (const d of documents) {
    docCountMap.set(d.hhrBookingId, (docCountMap.get(d.hhrBookingId) ?? 0) + 1);
  }
  const ticketsByBooking = new Map<number, number[]>();
  const bookingOfTicket = new Map<number, number>();
  for (const t of tickets) {
    bookingOfTicket.set(t.id, t.hhrBookingId);
    const list = ticketsByBooking.get(t.hhrBookingId);
    if (list) list.push(t.id); else ticketsByBooking.set(t.hhrBookingId, [t.id]);
  }
  const qrAssetIdsByBooking = new Map<number, Set<number>>();
  for (const q of qrAssets) {
    if (q.status === "QR_NOT_FOUND") continue;
    const targetBookingId = q.hhrBookingId ?? (q.hhrTicketId ? bookingOfTicket.get(q.hhrTicketId) : undefined);
    if (!targetBookingId) continue;
    let set = qrAssetIdsByBooking.get(targetBookingId);
    if (!set) {
      set = new Set<number>();
      qrAssetIdsByBooking.set(targetBookingId, set);
    }
    set.add(q.id);
  }

  return rows.map((booking) => ({
    booking,
    clientName: booking.clientId ? (partyNameMap.get(booking.clientId) ?? null) : null,
    vendorName: booking.vendorId ? (partyNameMap.get(booking.vendorId) ?? null) : null,
    passengerCount: paxCountMap.get(booking.id) ?? 0,
    ticketCount: ticketsByBooking.get(booking.id)?.length ?? 0,
    documentCount: docCountMap.get(booking.id) ?? 0,
    qrAssetCount: qrAssetIdsByBooking.get(booking.id)?.size ?? 0,
  }));
}

export async function addHhrPassengers(hhrBookingId: number, inputs: HhrPassengerInput[]): Promise<HhrPassenger[]> {
  const id = Number(hhrBookingId);
  const [booking] = await db.select({ id: hhrBookings.id, bookingCode: hhrBookings.bookingCode }).from(hhrBookings).where(eq(hhrBookings.id, id));
  if (!booking) throw new Error("HHR booking not found.");
  if (!Array.isArray(inputs) || !inputs.length) throw new Error("At least one passenger is required.");
  return db.transaction(async (tx) => {
    // Serialize index allocation per booking so concurrent additions cannot reuse an index.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(7315, ${id}::int)`);
    const [maximum] = await tx.select({ value: sql<number>`coalesce(max(${hhrPassengers.passengerIndex}), 0)` }).from(hhrPassengers).where(eq(hhrPassengers.hhrBookingId, id));
    let nextIndex = Number(maximum?.value || 0) + 1;
    const indexes = new Set<number>();
    const created: HhrPassenger[] = [];
    for (const passenger of inputs) {
      if (!String(passenger.fullName ?? "").trim()) throw new Error("Passenger name is required.");
      const passengerIndex = passenger.passengerIndex === undefined || passenger.passengerIndex === null ? nextIndex : Number(passenger.passengerIndex);
      if (!Number.isInteger(passengerIndex) || passengerIndex < 1 || indexes.has(passengerIndex)) throw new Error(`Passenger index ${passengerIndex} is invalid or duplicated for booking ${booking.bookingCode}.`);
      indexes.add(passengerIndex);
      const [row] = await tx.insert(hhrPassengers).values({
        hhrBookingId: id, passengerIndex, fullName: String(passenger.fullName).trim().slice(0, 180),
        passportNumber: textOrNull(passenger.passportNumber, 60), nationality: textOrNull(passenger.nationality, 80),
        dateOfBirth: assertDate(passenger.dateOfBirth, "Date of birth"), gender: textOrNull(passenger.gender, 12),
        seatNumber: textOrNull(passenger.seatNumber, 20), pnr: textOrNull(passenger.pnr, 40),
        status: assertStatus(passenger.status, HHR_PASSENGER_STATUSES, "REGISTERED", "passenger status"),
      }).returning();
      created.push(row);
      nextIndex = Math.max(nextIndex + 1, passengerIndex + 1);
    }
    return created;
  });
}

export async function addHhrTickets(hhrBookingId: number, inputs: HhrTicketInput[]): Promise<HhrTicket[]> {
  const id = Number(hhrBookingId);
  const [booking] = await db.select().from(hhrBookings).where(eq(hhrBookings.id, id));
  if (!booking) throw new Error("HHR booking not found.");
  if (!Array.isArray(inputs) || !inputs.length) throw new Error("At least one ticket is required.");
  const owned = await db.select({ id: hhrPassengers.id }).from(hhrPassengers).where(eq(hhrPassengers.hhrBookingId, id));
  const ownedIds = new Set(owned.map((p) => p.id));
  const created: HhrTicket[] = [];
  for (const ticket of inputs) {
    const ticketNumber = String(ticket.ticketNumber ?? "").trim().slice(0, 60);
    const originalTicketNumber = String(ticket.originalTicketNumber ?? ticket.ticketNumber ?? "");
    if (!ticketNumber) throw new Error("Ticket number is required.");
    if (!originalTicketNumber || originalTicketNumber.length > 240) throw new Error("Original ticket number is required and must be 240 characters or fewer.");
    const passengerId = ticket.hhrPassengerId ? Number(ticket.hhrPassengerId) : null;
    if (passengerId && !ownedIds.has(passengerId)) throw new Error(`Passenger ${passengerId} does not belong to this booking.`);
    const sourceDocumentId = ticket.sourceDocumentId ? Number(ticket.sourceDocumentId) : null;
    if (sourceDocumentId) {
      const [sourceDoc] = await db.select({ id: hhrSourceDocuments.id, hhrBookingId: hhrSourceDocuments.hhrBookingId }).from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, sourceDocumentId));
      if (!sourceDoc || sourceDoc.hhrBookingId !== id) throw new Error("Ticket source document must belong to the same HHR booking.");
    }
    const fareCurrency = String(ticket.fareCurrency ?? booking.currency).toUpperCase();
    if (!CURRENCIES.includes(fareCurrency as (typeof CURRENCIES)[number])) throw new Error("Unsupported fare currency.");
    const fareAmount = Number(ticket.fareAmount ?? 0);
    if (!Number.isFinite(fareAmount) || fareAmount < 0) throw new Error("Fare amount must be zero or greater.");
    try {
      const [row] = await db.insert(hhrTickets).values({
        hhrBookingId: id, hhrPassengerId: passengerId, sourceDocumentId, ticketNumber, originalTicketNumber, pnr: textOrNull(ticket.pnr, 40),
        route: textOrNull(ticket.route, 120), departureDate: assertDate(ticket.departureDate, "Departure date"),
        arrivalDate: assertDate(ticket.arrivalDate, "Arrival date"), serviceClass: textOrNull(ticket.serviceClass, 40),
        carriage: textOrNull(ticket.carriage, 20), seat: textOrNull(ticket.seat, 20),
        status: assertStatus(ticket.status, HHR_TICKET_STATUSES, "ISSUED", "ticket status"),
        fareCurrency, fareAmount: fareAmount.toFixed(2),
      }).returning();
      created.push(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw new Error(`Ticket number ${ticketNumber} already exists.`);
      throw error;
    }
  }
  return created;
}

export async function addHhrSourceDocument(hhrBookingId: number, input: HhrSourceDocumentInput): Promise<HhrSourceDocument> {
  const id = Number(hhrBookingId);
  const [booking] = await db.select({ id: hhrBookings.id }).from(hhrBookings).where(eq(hhrBookings.id, id));
  if (!booking) throw new Error("HHR booking not found.");
  const documentType = assertStatus(input.documentType, HHR_DOCUMENT_TYPES, "OTHER", "document type");
  const source = assertStatus(input.source, HHR_SOURCES, "IMPORT", "document source");
  const processingStatus = assertStatus(input.processingStatus, HHR_DOCUMENT_PROCESSING_STATUSES, "UPLOADED", "source processing status");
  const pageCount = input.pageCount === undefined || input.pageCount === null ? null : Math.floor(Number(input.pageCount));
  if (pageCount !== null && (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10000)) throw new Error("Page count must be 1–10000 or null.");
  const originalFileName = String(input.originalFileName ?? input.fileName ?? "");
  if (originalFileName.length > 1024) throw new Error("Original file name must be 1024 characters or fewer.");
  const uploadedBy = textOrNull(input.uploadedBy, 120) ?? "System (uploader unknown)";
  let fileSize: number | null = null;
  let checksum: string | null = null;
  let fileData: string | null = null;
  let mimeType = textOrNull(input.mimeType, 120);
  if (input.fileData) {
    const parsed = readDataUrl(input.fileData, ALLOWED_DOC_MIME, "Source document");
    fileData = String(input.fileData);
    mimeType = parsed.mimeType;
    fileSize = parsed.bytes.length;
    checksum = checksumOf(parsed.bytes);
  }
  const [row] = await db.insert(hhrSourceDocuments).values({
    hhrBookingId: id, documentType, originalFileName, uploadedBy, pageCount, processingStatus,
    fileName: textOrNull(input.fileName, 255), mimeType, fileSize, fileData, checksum, source,
    notes: textOrNull(input.notes, 4000),
  }).returning();
  return row;
}

/** Updates only HHR document metadata; original filename, bytes and checksum remain untouched. */
export async function updateHhrSourceDocumentProcessing(id: number, patch: { pageCount?: number | null; processingStatus: string }): Promise<HhrSourceDocument> {
  const docId = Number(id);
  if (!Number.isInteger(docId) || docId <= 0) throw new Error("Source document id is invalid.");
  const requested = assertStatus(patch.processingStatus, HHR_DOCUMENT_PROCESSING_STATUSES, "UPLOADED", "source processing status") as (typeof HHR_DOCUMENT_PROCESSING_STATUSES)[number];
  const pageCount = patch.pageCount === undefined ? undefined : patch.pageCount === null ? null : Math.floor(Number(patch.pageCount));
  if (pageCount !== undefined && pageCount !== null && (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10000)) throw new Error("Page count must be 1–10000 or null.");
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, docId)).for("update");
    if (!current) throw new Error("HHR source document not found.");
    const status = requested === "PROCESSING_ERROR" || PROCESSING_RANK[requested] < PROCESSING_RANK[current.processingStatus as keyof typeof PROCESSING_RANK]
      ? current.processingStatus
      : requested;
    const [updated] = await tx.update(hhrSourceDocuments).set({
      processingStatus: status,
      ...(pageCount !== undefined ? { pageCount: pageCount ?? current.pageCount } : {}),
    }).where(eq(hhrSourceDocuments.id, docId)).returning();
    return updated;
  });
}

/**
 * Stores a QR capture for a ticket. The FIRST capture of a ticket is flagged as
 * the original and is never updated or deleted; later captures are appended with
 * isOriginal = false so the original QR is always preserved.
 */
export async function addHhrQrAsset(hhrTicketId: number, input: HhrQrAssetInput): Promise<HhrQrAsset> {
  const id = Number(hhrTicketId);
  const [ticket] = await db.select({ id: hhrTickets.id, hhrBookingId: hhrTickets.hhrBookingId }).from(hhrTickets).where(eq(hhrTickets.id, id));
  if (!ticket) throw new Error("HHR ticket not found.");
  let fileSize: number | null = null;
  let checksum: string | null = null;
  let fileData: string | null = null;
  let mimeType = textOrNull(input.mimeType, 120);
  if (input.fileData) {
    const parsed = readDataUrl(input.fileData, ALLOWED_QR_MIME, "QR asset");
    fileData = String(input.fileData);
    mimeType = parsed.mimeType;
    fileSize = parsed.bytes.length;
    checksum = checksumOf(parsed.bytes);
  }
  if (!fileData && !String(input.originalPayload ?? "").trim()) throw new Error("QR asset needs an image or a payload.");
  const [existingOriginal] = await db.select({ id: hhrQrAssets.id }).from(hhrQrAssets).where(and(eq(hhrQrAssets.hhrTicketId, id), eq(hhrQrAssets.isOriginal, true)));
  const captured = assertDate(input.capturedAt, "Captured at");
  const [row] = await db.insert(hhrQrAssets).values({
    hhrTicketId: id, hhrBookingId: ticket.hhrBookingId, originalPayload: textOrNull(input.originalPayload, 8000), fileName: textOrNull(input.fileName, 255),
    mimeType, fileSize, fileData, checksum, isOriginal: !existingOriginal,
    capturedAt: captured ? new Date(`${captured}T12:00:00`) : new Date(),
  }).returning();
  return row;
}

/** Returns the preserved original QR asset of a ticket, if any. */
export async function getOriginalHhrQrAsset(hhrTicketId: number): Promise<HhrQrAsset | null> {
  const [row] = await db.select().from(hhrQrAssets).where(and(eq(hhrQrAssets.hhrTicketId, Number(hhrTicketId)), eq(hhrQrAssets.isOriginal, true)));
  return row ?? null;
}

/** Decodes a stored QR asset for later file serving (no route is added in this phase). */
export async function readHhrQrAssetFile(id: number): Promise<{ fileName: string; mimeType: string; bytes: Buffer } | null> {
  const [asset] = await db.select({ fileName: hhrQrAssets.fileName, mimeType: hhrQrAssets.mimeType, fileData: hhrQrAssets.fileData }).from(hhrQrAssets).where(eq(hhrQrAssets.id, Number(id)));
  if (!asset?.fileData || !asset.mimeType) return null;
  const match = asset.fileData.match(/^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/);
  if (!match || match[1].toLowerCase() !== asset.mimeType.toLowerCase()) return null;
  return { fileName: String(asset.fileName || "qr").replace(/[\\"\r\n]/g, "_"), mimeType: asset.mimeType, bytes: Buffer.from(match[2], "base64") };
}

export async function updateHhrBookingStatus(id: number, status: string): Promise<HhrBooking> {
  const next = assertStatus(status, HHR_BOOKING_STATUSES, "", "HHR booking status");
  const [row] = await db.update(hhrBookings).set({ status: next, updatedAt: new Date() }).where(eq(hhrBookings.id, Number(id))).returning();
  if (!row) throw new Error("HHR booking not found.");
  return row;
}

export async function updateHhrTicketStatus(id: number, status: string): Promise<HhrTicket> {
  const next = assertStatus(status, HHR_TICKET_STATUSES, "", "ticket status");
  const [row] = await db.update(hhrTickets).set({ status: next }).where(eq(hhrTickets.id, Number(id))).returning();
  if (!row) throw new Error("HHR ticket not found.");
  return row;
}

export async function updateHhrPassengerStatus(id: number, status: string): Promise<HhrPassenger> {
  const next = assertStatus(status, HHR_PASSENGER_STATUSES, "", "passenger status");
  const [row] = await db.update(hhrPassengers).set({ status: next }).where(eq(hhrPassengers.id, Number(id))).returning();
  if (!row) throw new Error("HHR passenger not found.");
  return row;
}

/** Links an HHR group to an existing operational booking (adapter, no duplication). */
export async function linkHhrBookingToBooking(hhrBookingId: number, bookingId: number | null): Promise<HhrBooking> {
  const [group] = await db.select({ id: hhrBookings.id }).from(hhrBookings).where(eq(hhrBookings.id, Number(hhrBookingId)));
  if (!group) throw new Error("HHR booking not found.");
  if (bookingId) {
    const [booking] = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, Number(bookingId)));
    if (!booking) throw new Error("Booking not found.");
  }
  const [row] = await db.update(hhrBookings).set({ bookingId: bookingId ? Number(bookingId) : null, updatedAt: new Date() }).where(eq(hhrBookings.id, Number(hhrBookingId))).returning();
  if (!row) throw new Error("HHR booking not found.");
  return row;
}

/** Adapter: builds HHR booking defaults from an existing booking row (used later by import/UI). */
export function hhrBookingInputFromBooking(booking: {
  reference: string; clientId: number | null; vendorId: number | null;
  vendorCurrency?: string | null; currency?: string | null; invoiceDate?: string | null; description?: string | null;
}): HhrBookingInput {
  return {
    bookingCode: booking.reference,
    clientId: booking.clientId, vendorId: booking.vendorId,
    currency: (booking.vendorCurrency || booking.currency || "SAR").toUpperCase(),
    departureDate: booking.invoiceDate ?? null,
    notes: booking.description ? `Linked from booking ${booking.reference} · ${booking.description}`.slice(0, 4000) : `Linked from booking ${booking.reference}`,
  };
}

/* --------------------------- read lookups (gate/QR) ----------------------- */

export async function findHhrTicketByNumber(ticketNumber: string): Promise<HhrTicket | null> {
  const [row] = await db.select().from(hhrTickets).where(eq(hhrTickets.ticketNumber, String(ticketNumber).trim().slice(0, 60)));
  return row ?? null;
}

export async function findHhrTicketByQrPayload(payload: string): Promise<HhrTicket | null> {
  const needle = String(payload ?? "").trim();
  if (!needle) return null;
  const rows = await db.select({ ticket: hhrTickets, asset: hhrQrAssets })
    .from(hhrQrAssets)
    .innerJoin(hhrTickets, eq(hhrQrAssets.hhrTicketId, hhrTickets.id))
    .where(sql`${hhrQrAssets.originalPayload} = ${needle}`);
  return rows[0]?.ticket ?? null;
}
