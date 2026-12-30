"use client";

import { apiFetch } from "@/lib/api-auth";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, BadgeCheck, CopyCheck, Eye, FileText, GitMerge, Loader2, QrCode, RefreshCw, Users } from "lucide-react";
import type { ReconBookingTree, ReconPassengerView, ReconRowView, ReconTicketView, ReconcileResult } from "@/lib/hhr-reconcile";
import type { Issue } from "@/lib/hhr-reconcile-core";
import { HhrQrImage } from "@/components/hhr-qr-image";

const SEVERITY_TONE: Record<Issue["severity"], string> = {
  CONFLICT: "bg-red-100 text-red-700 border-red-200",
  UNCONFIRMED: "bg-amber-100 text-amber-800 border-amber-200",
  WARNING: "bg-yellow-50 text-yellow-800 border-yellow-200",
  INFO: "bg-slate-100 text-slate-500 border-slate-200",
};
const SEVERITY_RANK: Record<Issue["severity"], number> = { CONFLICT: 0, UNCONFIRMED: 1, WARNING: 2, INFO: 3 };
const RESULT_TONE: Record<string, string> = {
  MATCH: "text-emerald-700", MISMATCH: "text-red-700 font-bold", UNCONFIRMED: "text-amber-700 font-bold", MISSING: "text-slate-400", NO_REFERENCE: "text-slate-400",
};

function StatusBadge({ status }: { status: "VERIFIED" | "REVIEW_REQUIRED" | "UNRECONCILED" }) {
  if (status === "VERIFIED") return <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700"><BadgeCheck size={11} /> VERIFIED</span>;
  if (status === "REVIEW_REQUIRED") return <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800"><AlertTriangle size={11} /> REVIEW_REQUIRED</span>;
  return <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-500">TANPA REKONSILIASI</span>;
}

function IssueChips({ issues }: { issues: Issue[] }) {
  const shown = [...issues].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  if (!shown.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {shown.map((issue, index) => (
        <span key={`${issue.code}-${issue.field ?? ""}-${index}`} title={issue.message} className={`inline-flex max-w-full items-center rounded border px-1.5 py-0.5 text-[9px] font-bold ${SEVERITY_TONE[issue.severity]}`}>
          {issue.code}{issue.field ? ` · ${issue.field}` : ""}
        </span>
      ))}
    </div>
  );
}

function blockingMessages(row: ReconRowView) {
  return row.issues.filter((i) => i.severity === "CONFLICT" || i.severity === "UNCONFIRMED").sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

function EvidenceRow({ row }: { row: ReconRowView }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
      <span className="inline-flex items-center gap-1"><FileText size={11} /> <span className="font-semibold text-slate-600">{row.fileName ?? `dokumen #${row.sourceDocumentId}`}</span> · hal. {row.page}</span>
      <span>{row.ocrEngine === "TEXT_LAYER" ? "Teks PDF" : "OCR"}{row.ocrMeanConfidence !== null ? ` ${row.ocrMeanConfidence}%` : ""}</span>
      <span className="inline-flex items-center gap-1"><QrCode size={11} /> QR: {row.qrState === "FOUND" ? `${row.qrLinks.length} terbaca` : row.qrState === "NOT_FOUND" ? "tidak ada" : "belum diekstrak"}</span>
      {row.qrLinks.filter((link) => Boolean(link.imageUrl)).map((link) => (
        <span key={link.assetId} className="inline-flex items-center gap-1.5" title={`Gambar QR asli (tidak diubah) · kecocokan: ${link.match}`}>
          <HhrQrImage
            src={link.imageUrl}
            hd
            dataQrAsset={link.assetId}
            alt={`QR asli #${link.assetId}`}
            width={36}
            height={36}
            className="h-9 w-9 rounded border border-slate-200 bg-white p-0.5"
            fallback={<span className="grid h-9 w-9 place-items-center rounded border border-slate-200 bg-slate-50 text-[8px] text-slate-400">QR</span>}
          />
          <span className={`rounded px-1 py-px text-[9px] font-bold ${link.match === "PAGE" ? "bg-slate-100 text-slate-500" : "bg-emerald-100 text-emerald-700"}`}>{link.match === "PAGE" ? "hanya halaman" : link.match === "BOTH" ? "no. tiket + kode" : link.match === "TICKET_NUMBER" ? "no. tiket" : "booking code"}</span>
        </span>
      ))}
    </div>
  );
}

function ChecksTable({ row }: { row: ReconRowView }) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-[10px] font-bold text-slate-500">Rincian pencocokan (QR · OCR · data yang ada)</summary>
      <div className="mt-1 min-w-0 max-w-full overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-[10px]">
          <thead><tr className="text-[9px] uppercase tracking-wide text-slate-400"><th className="whitespace-nowrap py-1 pr-2">Field</th><th className="whitespace-nowrap pr-2">OCR</th><th className="whitespace-nowrap pr-2">QR</th><th className="whitespace-nowrap pr-2">Data yang ada</th><th className="whitespace-nowrap">Hasil</th></tr></thead>
          <tbody>
            {row.checks.map((check) => (
              <tr key={check.field} className="border-t border-slate-100">
                <td className="py-1 pr-2 font-semibold text-slate-600">{check.field}{check.tier === "PRIMARY" ? " ★" : ""}</td>
                <td className="pr-2 font-mono text-slate-700 break-all">{check.ocr ?? "—"}</td>
                <td className="pr-2 text-slate-500">{check.qr === "N/A" ? "—" : check.qr === "CONTAINS" ? "memuat" : "tidak memuat"}</td>
                <td className="pr-2 font-mono text-slate-700 break-all">{check.existing ? `${check.existing.value} (${check.existing.source === "TICKET" ? "tiket" : "booking"}${check.existing.origin === "SELF" ? ", dari OCR sendiri" : check.existing.origin === "INDEPENDENT" ? ", independen" : ""})` : "—"}</td>
                <td className={RESULT_TONE[check.result]}>{check.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-[9px] text-slate-400">★ identitas utama: harus dikuatkan oleh QR atau data booking independen, bukan OCR saja.</p>
      </div>
    </details>
  );
}

function TicketCard({ ticket }: { ticket: ReconTicketView }) {
  const row = ticket.primary;
  const d = ticket.details;
  const facts = [
    d.route, d.travelDate, d.trainNumber ? `Kereta ${d.trainNumber}` : null, d.departureTime && d.arrivalTime ? `${d.departureTime}–${d.arrivalTime}` : d.departureTime,
    d.coach ? `Gerbong ${d.coach}` : null, d.seat ? `Kursi ${d.seat}${d.seatType ? ` (${d.seatType})` : ""}` : null, d.serviceClass,
    Number(d.price) > 0 ? `${d.fareCurrency} ${Number(d.price).toLocaleString("en-US")}` : null,
  ].filter(Boolean);
  const blockers = row ? blockingMessages(row) : [];
  return (
    <div className="rounded-md border border-slate-200 bg-white p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-bold text-slate-800">{ticket.ticketNumber}</span>
        <StatusBadge status={ticket.status} />
        {row?.created.ticket && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold text-sky-700">dibuat dari OCR</span>}
        {row && <Link href={`/ticket/hhr-tickets?ticket=${row.id}`} className="ml-auto inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#002B8F] transition hover:border-[#FF5A00] hover:text-[#E04E00]"><Eye size={11} /> Tamima Ticket View</Link>}
      </div>
      <p className="mt-1 text-[10px] text-slate-500">{facts.length ? facts.join(" · ") : "Detail perjalanan belum terbaca."}</p>
      {row && (
        <>
          <EvidenceRow row={row} />
          {blockers.length > 0 && (
            <ul className="mt-1.5 space-y-0.5">
              {blockers.map((issue, index) => <li key={`${issue.code}-${index}`} className={`text-[10px] ${issue.severity === "CONFLICT" ? "text-red-700" : "text-amber-800"}`}>• {issue.message}</li>)}
            </ul>
          )}
          <IssueChips issues={row.issues} />
          <ChecksTable row={row} />
        </>
      )}
      {ticket.duplicates.length > 0 && (
        <div className="mt-2 rounded border border-dashed border-slate-300 bg-slate-50 p-1.5">
          <div className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600"><CopyCheck size={11} /> {ticket.duplicates.length} duplikat nomor tiket ini</div>
          {ticket.duplicates.map((dup) => (
            <div key={dup.id} className="mt-1 text-[10px] text-slate-500">
              <span className="font-semibold text-slate-600">{dup.fileName ?? `dokumen #${dup.sourceDocumentId}`}</span> · hal. {dup.page} · <StatusBadge status={dup.status} />
              <IssueChips issues={dup.issues.filter((i) => i.severity !== "INFO")} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PassengerBlock({ passenger, index }: { passenger: ReconPassengerView; index: number }) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50/60 p-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-[#002B8F] px-1 text-[10px] font-bold text-white">{passenger.id === null ? "—" : String(index + 1).padStart(2, "0")}</span>
        <strong className="text-slate-800">{passenger.fullName ?? "Tiket tanpa data penumpang"}</strong>
        {passenger.passportNumber && <span className="font-mono text-[10px] text-slate-500">Paspor {passenger.passportNumber}</span>}
        <span className="text-[10px] text-slate-400">{passenger.tickets.length} tiket</span>
      </div>
      <div className="mt-2 space-y-2 border-l-2 border-slate-200 pl-3">
        {passenger.tickets.map((ticket) => <TicketCard key={ticket.ticketId} ticket={ticket} />)}
      </div>
    </div>
  );
}

function BookingBlock({ tree }: { tree: ReconBookingTree }) {
  const s = tree.summary;
  let numbered = 0;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <GitMerge size={14} className="text-[#FF5A00]" />
        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Booking Code</span>
        <strong className="font-mono text-[13px] text-slate-900">{tree.bookingCode}</strong>
        <StatusBadge status={tree.status} />
        {tree.preRegistered ? <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold text-sky-700">terdaftar sebelumnya</span> : <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">dibuat otomatis (DRAFT)</span>}
        {tree.linkedBooking && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[9px] font-bold text-violet-700">{tree.linkedBooking.service} · {tree.linkedBooking.reference}</span>}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-slate-500">
        <span className="inline-flex items-center gap-1"><Users size={11} /> {s.passengers} penumpang</span>
        <span>{s.tickets} tiket</span>
        <span className="font-semibold text-emerald-700">{s.verified} verified</span>
        <span className={s.reviewRequired ? "font-semibold text-amber-700" : ""}>{s.reviewRequired} perlu review</span>
        {s.unreconciled > 0 && <span>{s.unreconciled} tanpa rekonsiliasi</span>}
        {s.duplicates > 0 && <span className="font-semibold text-slate-600">{s.duplicates} duplikat</span>}
        {s.expectedPax !== null && <span className={s.paxStatus === "COMPLETE" ? "text-emerald-700" : "font-semibold text-amber-700"}>jumlah pax {s.tickets}/{s.expectedPax} ({s.paxStatus})</span>}
      </div>
      <div className="mt-3 space-y-2">
        {tree.passengers.map((passenger) => {
          const index = passenger.id === null ? 0 : numbered++;
          return <PassengerBlock key={passenger.id ?? "loose"} passenger={passenger} index={index} />;
        })}
        {!tree.passengers.length && <p className="text-[11px] text-slate-400">Belum ada tiket pada booking ini.</p>}
      </div>
    </div>
  );
}

export function HhrReconcilePanel({ groupCode, onToast }: { groupCode: string; onToast?: (message: string) => void }) {
  const [state, setState] = useState<"running" | "done" | "error">("running");
  const [result, setResult] = useState<ReconcileResult | null>(null);
  const [error, setError] = useState("");
  const started = useRef(false);

  const run = useCallback(async () => {
    setState("running"); setError("");
    try {
      const response = await apiFetch("/api/hhr/reconcile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ groupCode }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.result) throw new Error(body.error || "Rekonsiliasi gagal.");
      const next = body.result as ReconcileResult;
      setResult(next); setState("done");
      onToast?.(`Rekonsiliasi: ${next.counts.verified} VERIFIED · ${next.counts.reviewRequired} REVIEW_REQUIRED · ${next.counts.duplicates} duplikat.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Rekonsiliasi gagal."); setState("error"); }
  }, [groupCode, onToast]);

  useEffect(() => { if (!started.current) { started.current = true; void run(); } }, [run]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <div className="text-[12px] font-bold text-slate-700">Rekonsiliasi QR + OCR + data booking</div>
          <div className="text-[10px] text-slate-400">Dikelompokkan per Booking Code · tiket dinyatakan VERIFIED hanya jika Booking Code dan Nomor Tiket dikuatkan sumber selain OCR.</div>
        </div>
        <button type="button" onClick={() => void run()} disabled={state === "running"} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">
          {state === "running" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Jalankan ulang
        </button>
      </div>
      <div className="space-y-3 p-4">
        {state === "running" && !result && <div className="flex items-center gap-2 text-[11px] font-bold text-blue-600"><Loader2 size={13} className="animate-spin" /> Mencocokkan QR, OCR, dan data booking…</div>}
        {state === "error" && <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}</div>}
        {result && (
          <>
            <div className="flex flex-wrap gap-2 text-[11px]">
              <span className="rounded bg-emerald-50 px-2 py-1 font-bold text-emerald-700">{result.counts.verified} VERIFIED</span>
              <span className="rounded bg-amber-50 px-2 py-1 font-bold text-amber-800">{result.counts.reviewRequired} REVIEW_REQUIRED</span>
              <span className="rounded bg-slate-100 px-2 py-1 font-bold text-slate-600">{result.counts.duplicates} duplikat</span>
              <span className="rounded bg-slate-100 px-2 py-1 text-slate-500">{result.processed} halaman diproses{result.created.tickets ? ` · ${result.created.tickets} tiket, ${result.created.passengers} penumpang, ${result.created.bookings} booking baru` : " · tidak ada rekaman baru"}</span>
            </div>
            {result.needsOcr.length > 0 && <p className="text-[11px] text-amber-700">{result.needsOcr.length} dokumen belum memiliki hasil OCR sehingga belum dapat direkonsiliasi.</p>}
            {result.skipped.length > 0 && <p className="text-[10px] text-slate-400">Dilewati: {result.skipped.map((s) => `dok #${s.sourceDocumentId} hal. ${s.page} (${s.reason})`).join(" · ")}</p>}
            {result.bookings.map((tree) => <BookingBlock key={tree.hhrBookingId} tree={tree} />)}
            {result.unassigned.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <div className="text-[11px] font-bold text-amber-800">Tidak dapat dikelompokkan ({result.unassigned.length}) — Booking Code atau Nomor Tiket tidak terbaca</div>
                <div className="mt-2 space-y-2">
                  {result.unassigned.map((row) => (
                    <div key={row.id} className="rounded-md border border-amber-200 bg-white p-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]"><StatusBadge status={row.status} /><span className="font-mono text-slate-700">{row.ticketNumber ?? "tanpa nomor tiket"}</span><span className="text-slate-400">· kode {row.bookingCode ?? "tidak terbaca"}</span></div>
                      <EvidenceRow row={row} />
                      <IssueChips issues={row.issues} />
                    </div>
                  ))}
                </div>
              </div>
            )}
            {!result.bookings.length && !result.unassigned.length && <p className="text-[11px] text-slate-400">Tidak ada halaman tiket yang dapat direkonsiliasi (jalankan OCR terlebih dahulu).</p>}
          </>
        )}
      </div>
    </div>
  );
}
