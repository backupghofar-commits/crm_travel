"use client";

import { apiFetch } from "@/lib/api-auth";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarDays, ChevronDown, ChevronRight, Eye, FileText, Loader2, QrCode, RefreshCw, Search, Users } from "lucide-react";
import type { HhrManageData, ManageBooking, ManagePassenger, ManageTicket } from "@/lib/hhr-manage";
import type { QrMatchKind } from "@/lib/hhr-ticket-model";
import { TableExportButton } from "@/components/table-export-button";
import { HhrQrImage } from "@/components/hhr-qr-image";

/* ==========================================================================
   HHR MANAGEMENT SCREENS  (Booking · Passenger · Ticket List)
   Read-only: lists and detail panels over the reconciled HHR data, with search
   on Booking Code / Ticket Number / Passenger / Passport / Train / Date.
   ========================================================================== */

export type ManageTab = "bookings" | "passengers" | "tickets";

const MATCH_TONE: Record<QrMatchKind, string> = {
  BOTH: "bg-emerald-100 text-emerald-700", TICKET_NUMBER: "bg-emerald-100 text-emerald-700", BOOKING_CODE: "bg-emerald-100 text-emerald-700", PAGE: "bg-slate-100 text-slate-500",
};

function ReconBadge({ status }: { status: "VERIFIED" | "REVIEW_REQUIRED" | "UNRECONCILED" }) {
  if (status === "VERIFIED") return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-700">VERIFIED</span>;
  if (status === "REVIEW_REQUIRED") return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-800">REVIEW_REQUIRED</span>;
  return <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-extrabold text-slate-500">UNRECONCILED</span>;
}

function QrBadge({ qr }: { qr: ManageTicket["qr"] }) {
  if (qr.state === "FOUND") return <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold text-sky-700"><QrCode size={10} /> QR asli{qr.decodedCount > 1 ? ` ×${qr.decodedCount}` : ""}</span>;
  return <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">{qr.state === "NOT_FOUND" ? "tanpa QR" : "QR belum diekstrak"}</span>;
}

const cell = "px-2 py-2 text-left align-middle break-words";
const head = "bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-400";

function EmptyRows({ label }: { label: string }) {
  return <tr><td className={`${cell} py-8 text-center text-[11px] text-slate-400`} colSpan={9}>{label}</td></tr>;
}

/* -------------------------------- ticket row ------------------------------- */

export function TicketDetail({ ticket }: { ticket: ManageTicket }) {
  const [reviewActor, setReviewActor] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [reviewOutcome, setReviewOutcome] = useState("REVIEWED");
  const [reviewState, setReviewState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [reviewMessage, setReviewMessage] = useState("");
  const recordReview = async () => {
    if (!reviewActor.trim()) { setReviewState("error"); setReviewMessage("Isi nama operator sebelum mencatat tinjauan."); return; }
    setReviewState("saving");
    try {
      const response = await apiFetch("/api/hhr/audit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        event: "MANUAL_REVIEW", actor: reviewActor.trim(), result: reviewOutcome,
        detail: reviewNote.trim() ? `${reviewOutcome === "REVIEWED" ? "Tinjauan manual selesai" : "Perlu tindak lanjut"} — ${reviewNote.trim()}` : (reviewOutcome === "REVIEWED" ? "Tinjauan manual selesai." : "Perlu tindak lanjut."),
        entityType: "ticket", entityId: ticket.ticketId, bookingId: ticket.bookingId, passengerId: ticket.passengerId,
        bookingCode: ticket.bookingCode, ticketNumber: ticket.ticketNumber, passengerName: ticket.passengerName,
      }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Gagal mencatat tinjauan.");
      setReviewState("saved"); setReviewMessage("Tinjauan manual tercatat di HHR audit history."); setReviewNote("");
    } catch (error) { setReviewState("error"); setReviewMessage(error instanceof Error ? error.message : "Gagal mencatat tinjauan."); }
  };
  return (
    <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div>
          <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Original source</div>
          <p className="mt-1 text-[11px] text-slate-700">{ticket.source.fileName ?? "—"} · hal. {ticket.source.page ?? "—"}{ticket.source.pagesTotal ? `/${ticket.source.pagesTotal}` : ""}</p>
          <p className="text-[10px] text-slate-500">Dokumen #{ticket.source.documentId ?? "—"} · {ticket.source.engine === "TEXT_LAYER" ? "teks PDF" : ticket.source.engine === "TESSERACT" ? "OCR Tesseract" : "belum dibaca"}{ticket.source.meanConfidence !== null ? ` ${ticket.source.meanConfidence}%` : ""}</p>
          <div className="mt-3.5 border-t border-slate-200/70 pt-2.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">OCR result</div>
          <p className="mt-1 text-[11px] text-slate-700">{ticket.ocr.fieldsFound ?? 0} field terbaca{ticket.ocr.rawTextLength ? ` · ${ticket.ocr.rawTextLength} karakter teks mentah` : ""}</p>
          <div className="mt-3.5 border-t border-slate-200/70 pt-2.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">Reconciliation status</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5"><ReconBadge status={ticket.reconciliationStatus} />{ticket.isDuplicate && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">duplikat</span>}{ticket.blocking > 0 && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold text-red-700">{ticket.blocking} isu blokir</span>}</div>
        </div>
        <div>
          <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Original QR</div>
          {(() => {
            const seen = new Set<string>();
            const uniqueQr = ticket.qr.assets.filter((a) => {
              const k = (a.payloadChecksum || a.payload || a.imageChecksum || String(a.id)).trim();
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            });
            return uniqueQr.length ? (
              <div className="mt-1 flex flex-wrap gap-2">
                {uniqueQr.map((a) => (
                  <div key={a.id} className="text-center">
                    {a.imageUrl ? (
                      <HhrQrImage
                        src={a.imageUrl}
                        hd
                        dataQrAsset={a.id}
                        alt={`QR asli #${a.id}`}
                        width={84}
                        height={84}
                        className="h-[84px] w-[84px] rounded border border-slate-200 bg-white p-1"
                        fallback={<div className="grid h-[84px] w-[84px] place-items-center rounded border border-slate-200 text-[9px] text-slate-400">gagal muat</div>}
                      />
                    ) : <div className="grid h-[84px] w-[84px] place-items-center rounded border border-slate-200 text-[9px] text-slate-400">tanpa gambar</div>}
                    <div className={`mt-0.5 rounded px-1 text-[8px] font-bold ${MATCH_TONE[a.match]}`}>{a.match === "PAGE" ? "halaman saja" : a.match === "BOTH" ? "kode + no." : a.match === "TICKET_NUMBER" ? "no. tiket" : "booking"}</div>
                  </div>
                ))}
              </div>
            ) : <p className="mt-1 text-[11px] text-slate-500">{ticket.qr.state === "NOT_EXTRACTED" ? "QR belum diekstrak (jalankan ekstraksi QR di Import Ticket)." : "Tidak ada QR pada halaman ini."}</p>;
          })()}
        </div>
        <div>
          <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Decoded QR</div>
          {(() => {
            const seen = new Set<string>();
            const uniqueQr = ticket.qr.assets.filter((a) => {
              const k = (a.payloadChecksum || a.payload || a.imageChecksum || String(a.id)).trim();
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            });
            return uniqueQr.length ? (
              <div className="mt-1 space-y-1.5">
                {uniqueQr.map((a) => (
                  <div key={a.id}>
                    <pre className="max-h-20 overflow-auto whitespace-pre-wrap break-all rounded bg-white p-1.5 font-mono text-[9px] leading-snug text-slate-700 select-all">{a.payload ?? "(payload biner — tersimpan sebagai byte)"}</pre>
                    {a.payloadChecksum && <div className="font-mono text-[8px] text-slate-400">sha256 {a.payloadChecksum.slice(0, 16)}…</div>}
                  </div>
                ))}
              </div>
            ) : <p className="mt-1 text-[11px] text-slate-500">Tidak ada payload terbaca.</p>;
          })()}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-end gap-2.5 rounded-md border border-slate-200 bg-white p-3">
        <div><div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Manual review</div><div className="text-[10px] text-slate-500">Catat hasil peninjauan operator. Status rekonsiliasi tidak diubah.</div></div>
        <label className="block"><span className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Operator</span><input value={reviewActor} onChange={(e) => setReviewActor(e.target.value)} placeholder="Nama petugas" className="mt-0.5 block w-[150px] rounded-md border border-slate-300 px-2 py-1 text-[10px] outline-none focus:border-[#6380a8]" /></label>
        <label className="block"><span className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Hasil</span><select value={reviewOutcome} onChange={(e) => setReviewOutcome(e.target.value)} className="mt-0.5 block rounded-md border border-slate-300 px-2 py-1 text-[10px] outline-none focus:border-[#6380a8]"><option value="REVIEWED">Selesai ditinjau</option><option value="FOLLOW_UP">Perlu tindak lanjut</option></select></label>
        <label className="block min-w-0 sm:min-w-[180px] w-full sm:w-auto flex-1"><span className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Catatan</span><input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Catatan tinjauan (opsional)" className="mt-0.5 block w-full rounded-md border border-slate-300 px-2 py-1 text-[10px] outline-none focus:border-[#6380a8]" /></label>
        <button type="button" onClick={() => void recordReview()} disabled={reviewState === "saving"} className="rounded-md bg-[#1a2c48] px-2.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-[#304665] disabled:opacity-60">{reviewState === "saving" ? "Menyimpan…" : "Catat tinjauan"}</button>
        {reviewState !== "idle" && reviewState !== "saving" && <div className={`text-[10px] ${reviewState === "saved" ? "text-emerald-600" : "text-red-600"}`}>{reviewMessage}</div>}
      </div>
      {ticket.reconId && (
        <a href={`/ticket/hhr-tickets?ticket=${ticket.reconId}`} className="mt-3 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-[#1d4f9c] transition hover:bg-slate-50"><Eye size={11} /> Buka Tamima Ticket View</a>
      )}
    </div>
  );
}

/* --------------------------------- screens --------------------------------- */

function BookingsScreen({ data }: { data: HhrManageData }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.bookings;
    return data.bookings.filter((b) => [b.bookingCode, b.status, b.linkedBooking, ...b.routes, ...b.dates, ...b.trains].join(" ").toLowerCase().includes(q));
  }, [data.bookings, query]);
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <label className="flex min-w-0 sm:min-w-[220px] w-full sm:w-auto flex-1 items-center gap-2 rounded-md border border-slate-300 px-2.5 py-1.5">
          <Search size={14} className="text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari Booking Code, rute, tanggal, kereta…" className="w-full bg-transparent text-[12px] outline-none" aria-label="Cari booking" />
        </label>
        <span className="text-[10px] text-slate-400">{filtered.length} booking</span>
        <TableExportButton
          size="xs"
          disabled={!filtered.length}
          getData={() => ({
            filename: `tamima-hhr-bookings-${new Date().toISOString().slice(0, 10)}`,
            sheetName: "HHR Bookings",
            title: "Daftar Booking HHR Haramain",
            subtitle: `${filtered.length} booking terfilter`,
            headers: ["Booking Code", "Origin Source", "Linked Booking", "Passengers", "Tickets", "Routes", "Dates", "Trains", "Verified", "Review Required", "Unreconciled", "Status"],
            rows: filtered.map((b) => [
              b.bookingCode,
              b.preRegistered ? "Terdaftar Sebelumnya" : "Dibuat Otomatis",
              b.linkedBooking || "-",
              b.passengerCount,
              b.ticketCount,
              b.routes.join(" | ") || "-",
              b.dates.join(" | ") || "-",
              b.trains.join(", ") || "-",
              b.verified,
              b.reviewRequired,
              b.unreconciled,
              b.status,
            ]),
          })}
        />
      </div>
      <div className="table-wrap overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse">
        <thead><tr>{["Booking Code", "Passengers", "Tickets", "Route", "Date", "Train", "Status", ""].map((h) => <th key={h} className={`${cell} ${head} whitespace-nowrap`}>{h}</th>)}</tr></thead>
        <tbody>
          {filtered.length ? filtered.map((b) => (
            <BookingRow key={b.id} booking={b} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} data={data} />
          )) : <EmptyRows label="Tidak ada booking yang cocok." />}
        </tbody>
        </table>
      </div>
    </section>
  );
}

function BookingRow({ booking, open, onToggle, data }: { booking: ManageBooking; open: boolean; onToggle: () => void; data: HhrManageData }) {
  const people = data.passengers.filter((p) => p.bookingId === booking.id);
  return (
    <>
      <tr
        onClick={onToggle}
        tabIndex={0}
        role="button"
        aria-expanded={open}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-100"
      >
        <td className={cell}>
          <div className="flex items-center gap-1.5">
            {open ? <ChevronDown size={13} className="text-slate-400" /> : <ChevronRight size={13} className="text-slate-400" />}
            <span className="font-mono text-[11px] font-bold text-slate-800">{booking.bookingCode}</span>
          </div>
          <div className="ml-5 text-[9px] text-slate-400">{booking.preRegistered ? "terdaftar sebelumnya" : "dibuat otomatis"}{booking.linkedBooking ? ` · ${booking.linkedBooking}` : ""}</div>
        </td>
        <td className={`${cell} text-[11px] text-slate-700`}>{booking.passengerCount}</td>
        <td className={`${cell} text-[11px] text-slate-700`}>{booking.ticketCount}</td>
        <td className={`${cell} text-[11px] text-slate-600`}>{booking.routes.length ? booking.routes.join(" · ") : "—"}</td>
        <td className={`${cell} text-[11px] text-slate-600`}>{booking.dates.length ? booking.dates.join(" · ") : "—"}</td>
        <td className={`${cell} text-[11px] text-slate-600`}>{booking.trains.length ? booking.trains.join(", ") : "—"}</td>
        <td className={cell}>
          <div className="flex flex-wrap gap-1">
            {booking.verified > 0 && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">{booking.verified} verified</span>}
            {booking.reviewRequired > 0 && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">{booking.reviewRequired} review</span>}
            {booking.unreconciled > 0 && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">{booking.unreconciled} belum</span>}
            {booking.duplicates > 0 && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">{booking.duplicates} duplikat</span>}
          </div>
        </td>
        <td className={`${cell} text-[10px] text-slate-400`}>{booking.status}</td>
      </tr>
      {open && (
        <tr className="bg-slate-50/60">
          <td colSpan={8} className={`${cell} p-0`}>
            <div className="px-4 py-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[["Booking Code", booking.bookingCode], ["Passenger count", String(booking.passengerCount)], ["Route", booking.routes.join(" · ") || "—"], ["Date", booking.dates.join(" · ") || "—"], ["Train", booking.trains.join(", ") || "—"], ["Currency", booking.currency], ["Jumlah pax (rencana)", booking.totalSeats !== null ? String(booking.totalSeats) : "—"], ["Catatan", booking.notes ?? "—"]].map(([label, value]) => (
                  <div key={label}><div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</div><div className="mt-0.5 text-[11px] text-slate-700">{value}</div></div>
                ))}
              </div>
              {people.length > 0 && (
                <div className="mt-3">
                  <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Penumpang & tiket</div>
                  <div className="mt-1 space-y-1">
                    {people.map((p) => (
                      <div key={p.id ?? "loose"} className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[10px]">
                        <strong className="text-slate-700">{p.fullName ?? "Tanpa data penumpang"}</strong>{p.passportNumber && <span className="ml-2 font-mono text-slate-500">{p.passportNumber}</span>}
                        <div className="mt-0.5 text-slate-500">{p.tickets.map((t) => `${t.ticketNumber}${t.seat ? ` · ${t.coach ? `Gerbong ${t.coach} ` : ""}Kursi ${t.seat}` : ""}`).join("  |  ")}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  href="/ticket/hhr-tickets"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#16325c] px-3 py-1.5 text-[10px] font-bold text-white transition hover:bg-[#254677]"
                >
                  <Users size={12} /> Buka Tiket &amp; Cetak Dokumen Rombongan ({booking.bookingCode})
                </Link>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function PassengersScreen({ data }: { data: HhrManageData }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.passengers;
    return data.passengers.filter((p) => [p.fullName, p.passportNumber, p.bookingCode, p.status, ...p.tickets.map((t) => `${t.ticketNumber} ${t.seat ?? ""} ${t.coach ?? ""}`)].join(" ").toLowerCase().includes(q));
  }, [data.passengers, query]);
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <label className="flex min-w-0 sm:min-w-[220px] w-full sm:w-auto flex-1 items-center gap-2 rounded-md border border-slate-300 px-2.5 py-1.5">
          <Search size={14} className="text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari penumpang, paspor, nomor tiket, kursi…" className="w-full bg-transparent text-[12px] outline-none" aria-label="Cari penumpang" />
        </label>
        <span className="text-[10px] text-slate-400">{filtered.length} penumpang</span>
        <TableExportButton
          size="xs"
          disabled={!filtered.length}
          getData={() => ({
            filename: `tamima-hhr-passengers-${new Date().toISOString().slice(0, 10)}`,
            sheetName: "HHR Passengers",
            title: "Daftar Penumpang HHR Haramain",
            subtitle: `${filtered.length} penumpang terfilter`,
            headers: ["Passenger", "Passport", "Booking Code", "Tickets", "Seat Number", "Ticket Details", "Status"],
            rows: filtered.map((p) => [
              p.fullName ?? "Tanpa data penumpang",
              p.passportNumber ?? "-",
              p.bookingCode ?? "-",
              p.ticketCount,
              p.seatNumber ?? "-",
              p.tickets.map((t) => `${t.ticketNumber}${t.seat ? ` (G.${t.coach ?? "-"}/K.${t.seat})` : ""}`).join(" | "),
              p.status,
            ]),
          })}
        />
      </div>
      <div className="table-wrap overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse">
          <thead><tr>{["Passenger", "Passport", "Booking Code", "Tickets", "Status", ""].map((h) => <th key={h} className={`${cell} ${head} whitespace-nowrap`}>{h}</th>)}</tr></thead>
          <tbody>
            {filtered.length ? filtered.map((p, i) => (
              <PassengerRow key={p.id ?? `loose-${i}`} passenger={p} open={open === (p.id ?? -1)} onToggle={() => setOpen(open === (p.id ?? -1) ? null : p.id ?? -1)} />
            )) : <EmptyRows label="Tidak ada penumpang yang cocok." />}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PassengerRow({ passenger, open, onToggle }: { passenger: ManagePassenger; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr
        onClick={onToggle}
        tabIndex={0}
        role="button"
        aria-expanded={open}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-100"
      >
        <td className={cell}>
          <div className="flex items-center gap-1.5">
            {open ? <ChevronDown size={13} className="text-slate-400" /> : <ChevronRight size={13} className="text-slate-400" />}
            <span className="text-[11px] font-bold text-slate-800">{passenger.fullName ?? "Tanpa data penumpang"}</span>
          </div>
          {passenger.seatNumber && <div className="ml-5 text-[9px] text-slate-400">Kursi {passenger.seatNumber}</div>}
        </td>
        <td className={`${cell} font-mono text-[11px] text-slate-600`}>{passenger.passportNumber ?? "—"}</td>
        <td className={`${cell} font-mono text-[10px] text-slate-600`}>{passenger.bookingCode ?? "—"}</td>
        <td className={`${cell} text-[11px] text-slate-700`}>{passenger.ticketCount}</td>
        <td className={`${cell}`}><span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">{passenger.status}</span></td>
        <td className={`${cell} text-[10px] text-slate-400`}>{passenger.id ? `#${passenger.id}` : ""}</td>
      </tr>
      {open && (
        <tr className="bg-slate-50/60">
          <td colSpan={6} className={`${cell} p-0`}>
            <div className="px-4 py-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[["Passenger", passenger.fullName ?? "—"], ["Passport", passenger.passportNumber ?? "—"], ["Booking Code", passenger.bookingCode ?? "—"], ["Jumlah tiket", String(passenger.ticketCount)]].map(([label, value]) => (
                  <div key={label}><div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</div><div className="mt-0.5 text-[11px] text-slate-700">{value}</div></div>
                ))}
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse">
                  <thead><tr>{["Ticket", "Coach", "Seat", "Date", "Status", ""].map((h) => <th key={h} className={`${cell} ${head} whitespace-nowrap`}>{h}</th>)}</tr></thead>
                  <tbody>
                    {passenger.tickets.map((t) => (
                      <tr key={t.ticketId} className="border-t border-slate-100">
                        <td className={`${cell} font-mono text-[10px] font-bold text-slate-700 whitespace-nowrap`}>{t.ticketNumber}</td>
                        <td className={`${cell} text-[10px] text-slate-600 whitespace-nowrap`}>{t.coach ?? "—"}</td>
                        <td className={`${cell} text-[10px] text-slate-600 whitespace-nowrap`}>{t.seat ?? "—"}</td>
                        <td className={`${cell} text-[10px] text-slate-600 whitespace-nowrap`}>{t.travelDate ?? "—"}</td>
                        <td className={cell}><ReconBadge status={t.reconciliationStatus} /></td>
                        <td className={cell}>{t.reconId ? <a href={`/ticket/hhr-tickets?ticket=${t.reconId}`} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[9px] font-bold text-[#1d4f9c] hover:bg-slate-50 whitespace-nowrap"><Eye size={10} /> Detail</a> : <span className="text-[9px] text-slate-400">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function TicketsScreen({ data }: { data: HhrManageData }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.tickets;
    return data.tickets.filter((t) => [t.ticketNumber, t.bookingCode, t.passengerName, t.passport, t.train, t.travelDate, t.route, t.seat, t.coach, t.source.fileName].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [data.tickets, query]);
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <label className="flex min-w-0 sm:min-w-[220px] w-full sm:w-auto flex-1 items-center gap-2 rounded-md border border-slate-300 px-2.5 py-1.5">
          <Search size={14} className="text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari Booking Code, nomor tiket, penumpang, paspor, kereta, tanggal…" className="w-full bg-transparent text-[12px] outline-none" aria-label="Cari tiket" />
        </label>
        <span className="text-[10px] text-slate-400">{filtered.length} tiket</span>
        <TableExportButton
          size="xs"
          disabled={!filtered.length}
          getData={() => ({
            filename: `tamima-hhr-ticket-list-${new Date().toISOString().slice(0, 10)}`,
            sheetName: "HHR Tickets",
            title: "Daftar Tiket HHR Haramain",
            subtitle: `${filtered.length} tiket terfilter`,
            headers: ["Ticket Number", "Booking Code", "Passenger", "Passport", "Train", "Travel Date", "Route", "Coach", "Seat", "QR State", "Reconciliation Status", "Record Status"],
            rows: filtered.map((t) => [
              t.ticketNumber,
              t.bookingCode ?? "-",
              t.passengerName ?? "-",
              t.passport ?? "-",
              t.train ?? "-",
              t.travelDate ?? "-",
              t.route ?? "-",
              t.coach ?? "-",
              t.seat ?? "-",
              t.qr.state,
              t.reconciliationStatus,
              t.recordStatus,
            ]),
          })}
        />
      </div>
      <div className="table-wrap overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse">
          <thead><tr>{["Ticket Number", "Booking Code", "Passenger", "Passport", "Train", "Date", "Coach / Seat", "QR", "Status", ""].map((h) => <th key={h} className={`${cell} ${head} whitespace-nowrap`}>{h}</th>)}</tr></thead>
          <tbody>
            {filtered.length ? filtered.map((t) => (
              <TicketRow key={t.ticketId} ticket={t} open={open === t.ticketId} onToggle={() => setOpen(open === t.ticketId ? null : t.ticketId)} />
            )) : <EmptyRows label="Tidak ada tiket yang cocok." />}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TicketRow({ ticket, open, onToggle }: { ticket: ManageTicket; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr
        onClick={onToggle}
        tabIndex={0}
        role="button"
        aria-expanded={open}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-100"
      >
        <td className={cell}>
          <div className="flex items-center gap-1.5">
            {open ? <ChevronDown size={13} className="text-slate-400" /> : <ChevronRight size={13} className="text-slate-400" />}
            <span className="font-mono text-[11px] font-bold text-slate-800">{ticket.ticketNumber}</span>
          </div>
          <div className="ml-5 text-[9px] text-slate-400">{ticket.recordStatus}</div>
        </td>
        <td className={`${cell} font-mono text-[10px] text-slate-600`}>{ticket.bookingCode ?? "—"}</td>
        <td className={`${cell} text-[11px] text-slate-700`}>{ticket.passengerName ?? "—"}</td>
        <td className={`${cell} font-mono text-[10px] text-slate-600`}>{ticket.passport ?? "—"}</td>
        <td className={`${cell} text-[11px] text-slate-600`}>{ticket.train ?? "—"}</td>
        <td className={`${cell} text-[11px] text-slate-600`}>{ticket.travelDate ?? "—"}{ticket.route ? <div className="text-[9px] text-slate-400">{ticket.route}</div> : null}</td>
        <td className={`${cell} text-[11px] text-slate-600`}>{ticket.coach ?? "—"} / {ticket.seat ?? "—"}</td>
        <td className={cell}><QrBadge qr={ticket.qr} /></td>
        <td className={cell}><ReconBadge status={ticket.reconciliationStatus} /></td>
        <td className={cell}>{ticket.reconId ? <Link href={`/ticket/hhr-tickets?ticket=${ticket.reconId}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[9px] font-bold text-[#1d4f9c] hover:bg-slate-50"><Eye size={10} /> Detail</Link> : <span className="text-[9px] text-slate-400">—</span>}</td>
      </tr>
      {open && <tr><td colSpan={10} className={`${cell} p-0`}><TicketDetail ticket={ticket} /></td></tr>}
    </>
  );
}

/* ---------------------------------- page ---------------------------------- */

const TABS: { key: ManageTab; label: string; icon: typeof Users; href: string }[] = [
  { key: "bookings", label: "Booking", icon: CalendarDays, href: "/ticket/hhr-booking" },
  { key: "passengers", label: "Passenger", icon: Users, href: "/ticket/hhr-passenger" },
  { key: "tickets", label: "Ticket List", icon: FileText, href: "/ticket/hhr-ticket-list" },
];

export function HhrManagePage({ tab, initialData }: { tab: ManageTab; initialData?: HhrManageData }) {
  // `initialData` lets the screen be server-rendered with data (and tested without a browser).
  const [data, setData] = useState<HhrManageData | null>(initialData ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!initialData);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await apiFetch("/api/hhr/manage", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.bookings) throw new Error(body.error || "Gagal memuat data HHR.");
      setData(body as HhrManageData);
    } catch (err) { setError(err instanceof Error ? err.message : "Gagal memuat data HHR."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { if (!initialData) void load(); }, [load, initialData]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-1">
          {TABS.map((t) => (
            <Link key={t.key} href={t.href} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-bold transition ${tab === t.key ? "bg-[#1a2c48] text-white" : "text-slate-600 hover:bg-slate-50"}`}>
              <t.icon size={13} /> {t.label}
            </Link>
          ))}
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">
          {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Muat ulang
        </button>
      </div>
      {error && <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}</div>}
      {loading && !data && <div className="flex items-center gap-2 text-[11px] font-bold text-blue-600"><Loader2 size={13} className="animate-spin" /> Memuat data HHR…</div>}
      {data && (
        <>
          <div className="flex flex-wrap gap-2 text-[10px]">
            <span className="rounded bg-slate-100 px-2 py-1 font-bold text-slate-600">{data.counts.bookings} booking</span>
            <span className="rounded bg-slate-100 px-2 py-1 font-bold text-slate-600">{data.counts.passengers} penumpang</span>
            <span className="rounded bg-slate-100 px-2 py-1 font-bold text-slate-600">{data.counts.tickets} tiket</span>
            <span className="rounded bg-emerald-50 px-2 py-1 font-bold text-emerald-700">{data.counts.verified} verified</span>
            {data.counts.reviewRequired > 0 && <span className="rounded bg-amber-50 px-2 py-1 font-bold text-amber-800">{data.counts.reviewRequired} perlu review</span>}
            {data.counts.unreconciled > 0 && <span className="rounded bg-slate-100 px-2 py-1 font-bold text-slate-500">{data.counts.unreconciled} belum direkonsiliasi</span>}
            {data.counts.duplicates > 0 && <span className="rounded bg-slate-100 px-2 py-1 font-bold text-slate-500">{data.counts.duplicates} duplikat</span>}
          </div>
          {tab === "bookings" && (data.bookings.length ? <BookingsScreen data={data} /> : <EmptyState />)}
          {tab === "passengers" && (data.passengers.length ? <PassengersScreen data={data} /> : <EmptyState />)}
          {tab === "tickets" && (data.tickets.length ? <TicketsScreen data={data} /> : <EmptyState />)}
        </>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
      <p className="text-[13px] font-bold text-slate-700">Belum ada data HHR</p>
      <p className="mt-1 text-[11px] text-slate-500">Impor tiket di Ticket → HHR. Booking, penumpang, dan tiket yang direkonsiliasi muncul di sini.</p>
      <Link href="/ticket/hhr" className="mt-3 inline-block rounded-md bg-[#1a2c48] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#304665]">Buka Import Ticket</Link>
    </div>
  );
}
