"use client";

import { apiFetch } from "@/lib/api-auth";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Filter, Loader2, RefreshCw, Search } from "lucide-react";
import type { AuditEntry, AuditListResponse, HhrAuditEvent } from "@/lib/hhr-audit";
import { TableExportButton } from "@/components/table-export-button";

/* ==========================================================================
   HHR → SCAN HISTORY  (audit history screen)
   Upload · QR extraction · OCR extraction · Reconciliation · Manual review ·
   Booking/Passenger/Ticket creation · Print · PDF export · QR scan · Gate result.
   Read-only: it shows existing records (hhr_audit_log + the two existing audit
   records) and never writes anything except the two operator events.
   ========================================================================== */

const EVENT_TONE: Record<HhrAuditEvent, string> = {
  UPLOAD: "bg-sky-100 text-sky-700",
  QR_EXTRACTION: "bg-violet-100 text-violet-700",
  OCR_EXTRACTION: "bg-indigo-100 text-indigo-700",
  RECONCILIATION: "bg-blue-100 text-blue-700",
  MANUAL_REVIEW: "bg-amber-100 text-amber-800",
  MANUAL_EDIT: "bg-amber-100 text-amber-800",
  PRICE_UPDATE: "bg-orange-100 text-orange-800",
  NEW_COMPANY_INITIALIZED: "bg-rose-100 text-rose-800",
  BOOKING_CREATED: "bg-emerald-100 text-emerald-700",
  PASSENGER_CREATED: "bg-emerald-100 text-emerald-700",
  TICKET_CREATED: "bg-emerald-100 text-emerald-700",
  PRINT: "bg-slate-100 text-slate-600",
  PDF_EXPORT: "bg-slate-100 text-slate-600",
  QR_SCAN: "bg-cyan-100 text-cyan-700",
  GATE_RESULT: "bg-sky-100 text-sky-700",
  ARCHIVE: "bg-slate-200 text-slate-700",
  UNARCHIVE: "bg-emerald-100 text-emerald-700",
  DELETE: "bg-red-100 text-red-700",
};
const RESULT_TONE = (result: string | null) =>
  result === "VALID" || result === "VERIFIED" ? "bg-emerald-100 text-emerald-700"
    : result === "NOT_FOUND" || result === "CANCELLED" || result === "EXPIRED" ? "bg-slate-100 text-slate-600"
    : result ? "bg-amber-100 text-amber-800" : "bg-slate-50 text-slate-400";

const EVENT_LABEL: Record<HhrAuditEvent, string> = {
  UPLOAD: "Upload", QR_EXTRACTION: "QR extraction", OCR_EXTRACTION: "OCR extraction", RECONCILIATION: "Reconciliation",
  MANUAL_REVIEW: "Manual review", MANUAL_EDIT: "Manual edit", PRICE_UPDATE: "Price update", NEW_COMPANY_INITIALIZED: "New company",
  BOOKING_CREATED: "Booking created", PASSENGER_CREATED: "Passenger created",
  TICKET_CREATED: "Ticket created", PRINT: "Print", PDF_EXPORT: "PDF export", QR_SCAN: "QR scan", GATE_RESULT: "Gate result",
  ARCHIVE: "Diarsipkan", UNARCHIVE: "Dipulihkan", DELETE: "Dihapus",
};

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] text-slate-700 outline-none focus:border-[#FF5A00]";
const labelClass = "mb-1 block text-[9px] font-bold uppercase tracking-wide text-slate-500";

function Select({ label, value, options, onChange, allLabel }: { label: string; value: string; options: string[]; onChange: (v: string) => void; allLabel: string }) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

export function HhrAuditPage({ initialData }: { initialData?: AuditListResponse }) {
  // `initialData` lets the screen be server-rendered with data (and tested without a browser).
  const [data, setData] = useState<AuditListResponse | null>(initialData ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!initialData);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ from: "", to: "", booking: "", passenger: "", ticket: "", result: "", gate: "", operator: "", event: "", q: "" });
  const pageSize = 50;

  const set = (key: keyof typeof filters) => (value: string) => { setFilters((f) => ({ ...f, [key]: value })); setPage(1); };

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams({ limit: "500" });
      if (filters.from) params.set("from", filters.from);
      if (filters.to) params.set("to", filters.to);
      if (filters.booking) params.set("booking", filters.booking);
      if (filters.passenger) params.set("passenger", filters.passenger);
      if (filters.ticket) params.set("ticket", filters.ticket);
      if (filters.result) params.set("result", filters.result);
      if (filters.gate) params.set("gate", filters.gate);
      if (filters.operator) params.set("operator", filters.operator);
      if (filters.event) params.set("event", filters.event);
      const response = await apiFetch(`/api/hhr/audit?${params.toString()}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.entries) throw new Error(body.error || "Gagal memuat riwayat audit.");
      setData(body as AuditListResponse);
    } catch (err) { setError(err instanceof Error ? err.message : "Gagal memuat riwayat audit."); }
    finally { setLoading(false); }
  }, [filters.from, filters.to, filters.booking, filters.passenger, filters.ticket, filters.result, filters.gate, filters.operator, filters.event]);

  useEffect(() => { if (!initialData) void load(); }, [load, initialData]);

  // free-text search is a fast client-side refinement of the already filtered rows
  const entries = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const list = data?.entries ?? [];
    if (!q) return list;
    return list.filter((e) => [e.id, e.event, e.result, e.bookingCode, e.passengerName, e.ticketNumber, e.gate, e.actor, e.detail].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [data, filters.q]);

  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  const shown = entries.slice((page - 1) * pageSize, page * pageSize);
  const activeFilters = [filters.from, filters.to, filters.booking, filters.passenger, filters.ticket, filters.result, filters.gate, filters.operator, filters.event].filter(Boolean).length;

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-2">
          <Filter size={13} className="text-[#FF5A00]" />
          <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#002B8F]">Filter</div>
          {activeFilters > 0 && <span className="rounded bg-[#FFF2EA] px-1.5 py-0.5 text-[9px] font-bold text-[#E04E00]">{activeFilters} aktif</span>}
          <button type="button" onClick={() => { setFilters({ from: "", to: "", booking: "", passenger: "", ticket: "", result: "", gate: "", operator: "", event: "", q: "" }); setPage(1); }} className="ml-auto text-[10px] font-bold text-[#E04E00] hover:underline">Reset</button>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="block"><span className={labelClass}>Date from</span><input type="date" className={inputClass} value={filters.from} onChange={(e) => set("from")(e.target.value)} /></label>
          <label className="block"><span className={labelClass}>Date to</span><input type="date" className={inputClass} value={filters.to} onChange={(e) => set("to")(e.target.value)} /></label>
          <Select label="Event" value={filters.event} options={data?.options.events ?? []} onChange={set("event")} allLabel="Semua peristiwa" />
          <Select label="Result" value={filters.result} options={data?.options.results ?? []} onChange={set("result")} allLabel="Semua hasil" />
          <Select label="Booking" value={filters.booking} options={data?.options.bookingCodes ?? []} onChange={set("booking")} allLabel="Semua booking" />
          <Select label="Passenger" value={filters.passenger} options={data?.options.passengerNames ?? []} onChange={set("passenger")} allLabel="Semua penumpang" />
          <Select label="Ticket" value={filters.ticket} options={data?.options.ticketNumbers ?? []} onChange={set("ticket")} allLabel="Semua tiket" />
          <Select label="Gate" value={filters.gate} options={data?.options.gates ?? []} onChange={set("gate")} allLabel="Semua gate" />
          <Select label="Operator" value={filters.operator} options={data?.options.actors ?? []} onChange={set("operator")} allLabel="Semua operator" />
          <label className="block"><span className={labelClass}>Search detail</span><span className="flex items-center gap-1.5 rounded-md border border-slate-300 px-2 py-1"><Search size={12} className="text-slate-400" /><input className="w-full bg-transparent text-[11px] outline-none" value={filters.q} onChange={(e) => { setFilters((f) => ({ ...f, q: e.target.value })); setPage(1); }} placeholder="Cari di detail…" /></span></label>
          <div className="flex items-end"><button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">{loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Muat ulang</button></div>
        </div>
      </section>

      {error && <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}</div>}

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <div className="text-[12px] font-bold text-slate-700">HHR audit history</div>
          <span className="text-[10px] text-slate-400">{data?.total ?? 0} peristiwa cocok · {shown.length} ditampilkan</span>
          <div className="ml-auto flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
            <TableExportButton
              size="xs"
              disabled={!entries.length}
              getData={() => ({
                filename: `tamima-hhr-audit-${new Date().toISOString().slice(0, 10)}`,
                sheetName: "HHR Audit",
                title: "Riwayat Audit & Scan HHR",
                subtitle: `${entries.length} peristiwa terfilter`,
                headers: ["Time", "Event", "Result", "Booking", "Passenger", "Ticket", "Gate", "Operator", "Detail", "Source"],
                rows: entries.map((e) => [
                  e.timestamp.replace("T", " ").slice(0, 19),
                  EVENT_LABEL[e.event] ?? e.event,
                  e.result ?? "-",
                  e.bookingCode ?? "-",
                  e.passengerName ?? "-",
                  e.ticketNumber ?? "-",
                  e.gate ?? "-",
                  e.actor,
                  e.detail ?? "-",
                  `${e.source.replace("hhr_", "").replace("_log", "")}#${e.sourceId}`,
                ]),
              })}
            />
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border border-slate-300 px-2 py-1 font-bold text-slate-600 disabled:opacity-40">Prev</button>
            <span>{page} / {pageCount}</span>
            <button type="button" disabled={page >= pageCount} onClick={() => setPage((p) => p + 1)} className="rounded border border-slate-300 px-2 py-1 font-bold text-slate-600 disabled:opacity-40">Next</button>
          </div>
        </div>
        <div className="table-wrap overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse">
            <thead><tr>{["Time", "Event", "Result", "Booking", "Passenger", "Ticket", "Gate", "Operator", "Detail", "Source"].map((h) => <th key={h} className="whitespace-nowrap px-2 py-2 text-left text-[9px] font-bold uppercase tracking-wide text-slate-400">{h}</th>)}</tr></thead>
            <tbody>
              {loading && !data ? <tr><td colSpan={10} className="px-2 py-10 text-center text-[11px] text-slate-400">Memuat riwayat…</td></tr>
                : shown.length ? shown.map((e) => <Row key={e.id} entry={e} />)
                : <tr><td colSpan={10} className="px-2 py-10 text-center text-[11px] text-slate-400">Tidak ada peristiwa yang cocok dengan filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Row({ entry }: { entry: AuditEntry }) {
  return (
    <tr className="border-t border-slate-100">
      <td className="px-2 py-2 text-[10px] text-slate-500">{entry.timestamp.replace("T", " ").slice(0, 19)}</td>
      <td className="px-2 py-2"><span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-extrabold ${EVENT_TONE[entry.event] ?? "bg-slate-100 text-slate-700"}`}>{EVENT_LABEL[entry.event] ?? entry.event}</span></td>
      <td className="px-2 py-2">{entry.result ? <span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${RESULT_TONE(entry.result)}`}>{entry.result}</span> : <span className="text-[10px] text-slate-300">—</span>}</td>
      <td className="px-2 py-2 font-mono text-[10px] text-slate-700 break-all">{entry.bookingCode ?? "—"}</td>
      <td className="px-2 py-2 text-[10px] text-slate-600 break-words">{entry.passengerName ?? "—"}</td>
      <td className="px-2 py-2 font-mono text-[10px] text-slate-600 break-all">{entry.ticketNumber ?? "—"}</td>
      <td className="px-2 py-2 text-[10px] text-slate-600 break-words">{entry.gate ?? "—"}</td>
      <td className="px-2 py-2 text-[10px] text-slate-600 break-words">{entry.actor}</td>
      <td className="px-2 py-2 text-[10px] leading-snug text-slate-500 break-words">{entry.detail ?? "—"}</td>
      <td className="px-2 py-2 font-mono text-[9px] text-slate-400 break-all">{entry.source.replace("hhr_", "").replace("_log", "")}#{entry.sourceId}</td>
    </tr>
  );
}
