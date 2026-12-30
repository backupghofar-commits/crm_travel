import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { hhrAuditLog, hhrBookings, hhrPassengers, hhrReconciliationLog, hhrReconciliations, hhrScanLog, hhrTickets } from "@/db/schema";

/* ==========================================================================
   HHR AUDIT HISTORY  (Phase 9)
   --------------------------------------------------------------------------
   One view over every HHR event:
     hhr_audit_log          upload · QR/OCR extraction · manual review ·
                            booking/passenger/ticket creation · print · PDF export
     hhr_scan_log           QR scan + gate result   (existing audit record, REUSED)
     hhr_reconciliation_log reconciliation events   (existing audit record, REUSED)

   The existing audit tables are read as they are: nothing is copied into them,
   nothing is rewritten, and this module only INSERTs into hhr_audit_log.
   ========================================================================== */

export const HHR_AUDIT_EVENTS = [
  "UPLOAD", "QR_EXTRACTION", "OCR_EXTRACTION", "RECONCILIATION", "MANUAL_REVIEW",
  "MANUAL_EDIT", "PRICE_UPDATE", "NEW_COMPANY_INITIALIZED",
  "BOOKING_CREATED", "PASSENGER_CREATED", "TICKET_CREATED", "PRINT", "PDF_EXPORT", "QR_SCAN", "GATE_RESULT",
  "ARCHIVE", "UNARCHIVE", "DELETE",
] as const;
export type HhrAuditEvent = (typeof HHR_AUDIT_EVENTS)[number];

export type AuditSource = "hhr_audit_log" | "hhr_scan_log" | "hhr_reconciliation_log";

export type AuditEntry = {
  id: string;
  event: HhrAuditEvent;
  timestamp: string;
  actor: string;
  gate: string | null;
  bookingCode: string | null;
  passengerName: string | null;
  ticketNumber: string | null;
  result: string | null;
  detail: string | null;
  source: AuditSource;
  sourceId: number;
};

export type AuditFilters = {
  from?: string | null;
  to?: string | null;
  bookingCode?: string | null;
  passengerName?: string | null;
  ticketNumber?: string | null;
  result?: string | null;
  gate?: string | null;
  actor?: string | null;
  event?: string | null;
  limit?: number;
};

export type AuditListResponse = {
  entries: AuditEntry[];
  total: number;
  shown: number;
  truncated: boolean;
  options: { events: string[]; bookingCodes: string[]; passengerNames: string[]; ticketNumbers: string[]; results: string[]; gates: string[]; actors: string[] };
};

export class HhrAuditInputError extends Error {}

const MAX_SCAN_ROWS = 2000;

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  try { return value ? (JSON.parse(value) as T) : fallback; } catch { return fallback; }
}

/** Records one HHR event. Only writes into hhr_audit_log. */
export async function recordHhrAudit(input: {
  event: HhrAuditEvent; actor: string; gate?: string | null; result?: string | null; detail?: string | null;
  entityType?: string | null; entityId?: number | null;
  bookingId?: number | null; passengerId?: number | null; ticketId?: number | null; sourceDocumentId?: number | null;
  bookingCode?: string | null; ticketNumber?: string | null; passengerName?: string | null;
}): Promise<{ id: number }> {
  if (!HHR_AUDIT_EVENTS.includes(input.event)) throw new HhrAuditInputError("Jenis peristiwa audit tidak dikenal.");
  const actor = String(input.actor ?? "").trim().slice(0, 120);
  if (!actor) throw new HhrAuditInputError("Operator/petugas wajib dicatat.");
  const [row] = await db.insert(hhrAuditLog).values({
    event: input.event, actor,
    gate: input.gate ? String(input.gate).trim().slice(0, 120) : null,
    result: input.result ? String(input.result).trim().slice(0, 24) : null,
    detail: input.detail ? String(input.detail).trim().slice(0, 4000) : null,
    entityType: input.entityType ? String(input.entityType).slice(0, 20) : null,
    entityId: input.entityId ?? null,
    bookingId: input.bookingId ?? null, passengerId: input.passengerId ?? null,
    ticketId: input.ticketId ?? null, sourceDocumentId: input.sourceDocumentId ?? null,
    bookingCode: input.bookingCode ? String(input.bookingCode).slice(0, 60) : null,
    ticketNumber: input.ticketNumber ? String(input.ticketNumber).slice(0, 60) : null,
    passengerName: input.passengerName ? String(input.passengerName).slice(0, 180) : null,
  }).returning({ id: hhrAuditLog.id });
  return { id: row.id };
}

async function passengerNames(ids: Set<number>): Promise<Map<number, string>> {
  const list = [...ids];
  if (!list.length) return new Map();
  const rows = await db.select({ id: hhrPassengers.id, name: hhrPassengers.fullName }).from(hhrPassengers).where(inArray(hhrPassengers.id, list));
  return new Map(rows.map((r) => [r.id, r.name]));
}

function isoOf(value: Date | string): string {
  return typeof value === "string" ? value : value.toISOString();
}

const dayOf = (iso: string) => iso.slice(0, 10);
const hit = (value: string | null, needle: string | null | undefined) => !needle || (value ?? "").toLowerCase().includes(needle.trim().toLowerCase());

/** Unified HHR audit history. Reads the two existing audit records and the new audit log. */
export async function listHhrAudit(filters: AuditFilters = {}): Promise<AuditListResponse> {
  const limit = Math.min(500, Math.max(1, Math.floor(Number(filters.limit) || 200)));

  const [auditRows, scanRows, reconRows] = await Promise.all([
    db.select().from(hhrAuditLog).orderBy(desc(hhrAuditLog.id)).limit(MAX_SCAN_ROWS),
    db.select().from(hhrScanLog).orderBy(desc(hhrScanLog.id)).limit(MAX_SCAN_ROWS),
    db.select({
      id: hhrReconciliationLog.id, event: hhrReconciliationLog.event, fromStatus: hhrReconciliationLog.fromStatus,
      toStatus: hhrReconciliationLog.toStatus, detail: hhrReconciliationLog.detail, createdAt: hhrReconciliationLog.createdAt,
      ticketId: hhrReconciliations.ticketId, bookingId: hhrReconciliations.hhrBookingId, passengerId: hhrReconciliations.passengerId,
      bookingCode: hhrReconciliations.bookingCode, ticketNumber: hhrReconciliations.ticketNumber,
    }).from(hhrReconciliationLog)
      .innerJoin(hhrReconciliations, eq(hhrReconciliations.id, hhrReconciliationLog.reconciliationId))
      .orderBy(desc(hhrReconciliationLog.id)).limit(MAX_SCAN_ROWS),
  ]);

  const names = await passengerNames(new Set([
    ...scanRows.map((r) => r.passengerId).filter((v): v is number => v !== null),
    ...reconRows.map((r) => r.passengerId).filter((v): v is number => v !== null),
    ...auditRows.map((r) => r.passengerId).filter((v): v is number => v !== null),
  ]));

  const entries: AuditEntry[] = [];

  for (const row of auditRows) {
    entries.push({
      id: `audit-${row.id}`, event: row.event as HhrAuditEvent, timestamp: isoOf(row.createdAt), actor: row.actor,
      gate: row.gate, bookingCode: row.bookingCode, passengerName: row.passengerName ?? (row.passengerId ? names.get(row.passengerId) ?? null : null),
      ticketNumber: row.ticketNumber, result: row.result, detail: row.detail,
      source: "hhr_audit_log", sourceId: row.id,
    });
  }

  for (const row of scanRows) {
    const shared = {
      timestamp: isoOf(row.scanAt), actor: row.scanner, gate: row.gate,
      bookingCode: row.bookingCode, passengerName: row.passengerId ? names.get(row.passengerId) ?? null : null,
      ticketNumber: row.ticketNumber, source: "hhr_scan_log" as const, sourceId: row.id,
    };
    entries.push({
      ...shared, id: `scan-${row.id}`, event: "QR_SCAN", result: row.matchedBy ?? null,
      detail: `Payload dipindai${row.matchedBy ? ` (cocok via ${row.matchedBy === "PAYLOAD" ? "isi payload" : row.matchedBy === "TICKET_NUMBER" ? "nomor tiket" : row.matchedBy.toLowerCase()})` : " — tidak terhubung ke tiket"}.`,
    });
    entries.push({
      ...shared, id: `gate-${row.id}`, event: "GATE_RESULT", result: row.result,
      detail: `${parseJson<{ message?: string }>(row.detail, {}).message ?? "—"}${row.duplicateOfScanId ? ` · duplikat dari pemindaian #${row.duplicateOfScanId}` : ""}`,
    });
  }

  for (const row of reconRows) {
    entries.push({
      id: `recon-${row.id}`, event: "RECONCILIATION", timestamp: isoOf(row.createdAt),
      actor: "System (reconciliation)", gate: null, bookingCode: row.bookingCode, ticketNumber: row.ticketNumber,
      passengerName: row.passengerId ? names.get(row.passengerId) ?? null : null,
      result: row.toStatus ?? null,
      detail: row.event === "CREATED" ? "Tiket direkonsiliasi." : row.event === "STATUS_CHANGED" ? `Status ${row.fromStatus ?? "—"} → ${row.toStatus ?? "—"}.` : "Rincian isu berubah.",
      source: "hhr_reconciliation_log", sourceId: row.id,
    });
  }

  entries.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : (a.id < b.id ? 1 : -1)));

  const filtered = entries.filter((e) => {
    if (filters.from && dayOf(e.timestamp) < filters.from) return false;
    if (filters.to && dayOf(e.timestamp) > filters.to) return false;
    if (filters.event && e.event !== filters.event) return false;
    if (filters.result && !hit(e.result, filters.result)) return false;
    if (!hit(e.bookingCode, filters.bookingCode)) return false;
    if (!hit(e.passengerName, filters.passengerName)) return false;
    if (!hit(e.ticketNumber, filters.ticketNumber)) return false;
    if (!hit(e.gate, filters.gate)) return false;
    if (!hit(e.actor, filters.actor)) return false;
    return true;
  });

  const distinct = (pick: (e: AuditEntry) => string | null) => [...new Set(entries.map(pick).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
  return {
    entries: filtered.slice(0, limit), total: filtered.length, shown: Math.min(filtered.length, limit),
    truncated: filtered.length > limit,
    options: {
      events: distinct((e) => e.event), bookingCodes: distinct((e) => e.bookingCode),
      passengerNames: distinct((e) => e.passengerName), ticketNumbers: distinct((e) => e.ticketNumber),
      results: distinct((e) => e.result), gates: distinct((e) => e.gate), actors: distinct((e) => e.actor),
    },
  };
}
