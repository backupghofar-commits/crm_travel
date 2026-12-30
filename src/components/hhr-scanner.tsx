"use client";

import { apiFetch } from "@/lib/api-auth";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, AlertTriangle, BadgeCheck, Ban, CheckCircle2, Clock, CopyCheck, Eye, HelpCircle, Loader2, RefreshCw, ScanLine, SearchX, Send, ShieldAlert, UploadCloud, XCircle } from "lucide-react";
import type { ScanHistoryItem, ScanOutcome, ScanResult, ScanStep } from "@/lib/hhr-scan";
import { TableExportButton } from "@/components/table-export-button";

/* ==========================================================================
   INTERNAL TAMIMA QR SCANNER  (validation / simulation layer)
   SCAN -> DECODE -> FIND TICKET -> FIND BOOKING -> FIND PASSENGER ->
   VALIDATE STATUS -> RESULT, with every attempt recorded.
   This is an internal Tamima validation/simulation layer. It is NOT the
   official HHR backend/gate validation and it never modifies a QR payload.
   ========================================================================== */

const RESULT_TONE: Record<ScanResult, { chip: string; text: string }> = {
  VALID: { chip: "bg-emerald-600", text: "text-emerald-700" },
  USED: { chip: "bg-sky-600", text: "text-sky-700" },
  EXPIRED: { chip: "bg-slate-500", text: "text-slate-600" },
  CANCELLED: { chip: "bg-red-600", text: "text-red-700" },
  NOT_FOUND: { chip: "bg-slate-500", text: "text-slate-600" },
  DUPLICATE_SCAN: { chip: "bg-amber-600", text: "text-amber-700" },
  WRONG_DATE: { chip: "bg-amber-600", text: "text-amber-700" },
  WRONG_ROUTE: { chip: "bg-amber-600", text: "text-amber-700" },
  REVIEW_REQUIRED: { chip: "bg-amber-600", text: "text-amber-700" },
};
const RESULT_ICON: Record<ScanResult, typeof CheckCircle2> = {
  VALID: CheckCircle2, USED: BadgeCheck, EXPIRED: Clock, CANCELLED: Ban, NOT_FOUND: SearchX,
  DUPLICATE_SCAN: CopyCheck, WRONG_DATE: AlertTriangle, WRONG_ROUTE: ShieldAlert, REVIEW_REQUIRED: AlertTriangle,
};
const STEP_LABEL: Record<ScanStep["step"], string> = {
  SCAN: "Scan", DECODE: "Decode", FIND_TICKET: "Find ticket", FIND_BOOKING: "Find booking",
  FIND_PASSENGER: "Find passenger", VALIDATE_STATUS: "Validate status", RESULT: "Result",
};
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[12px] text-slate-800 outline-none transition focus:border-[#FF5A00] focus:ring-2 focus:ring-[#FF5A00]/15";
const labelClass = "mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500";

export function Stepper({ steps }: { steps: ScanStep[] }) {
  return (
    <ol className="space-y-1.5">
      {steps.map((s, i) => (
        <li key={`${s.step}-${i}`} className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 ${s.ok ? "border-slate-200 bg-white" : "border-amber-200 bg-amber-50/50"}`}>
          <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-extrabold text-white ${s.ok ? "bg-emerald-500" : "bg-amber-500"}`}>{i + 1}</span>
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-700">{STEP_LABEL[s.step]}</div>
            <div className={`text-[10px] leading-snug ${s.ok ? "text-slate-500" : "text-amber-800"}`}>{s.detail}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function HhrScannerPage({ initialOutcome, initialHistory }: { initialOutcome?: ScanOutcome; initialHistory?: ScanHistoryItem[] }) {
  const [scanner, setScanner] = useState("Tamima Internal");
  const [gate, setGate] = useState("Gate 1");
  const [scanDate, setScanDate] = useState(new Date().toISOString().slice(0, 10));
  const [expectedRoute, setExpectedRoute] = useState("");
  const [payload, setPayload] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(initialOutcome ?? null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<ScanHistoryItem[]>(initialHistory ?? []);
  const [historyTotal, setHistoryTotal] = useState(initialHistory?.length ?? 0);
  const [loadingHistory, setLoadingHistory] = useState(!initialHistory);

  const filePreviewRef = useRef<string | null>(null);
  filePreviewRef.current = filePreview;

  useEffect(() => {
    return () => {
      if (filePreviewRef.current) URL.revokeObjectURL(filePreviewRef.current);
    };
  }, []);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const response = await apiFetch("/api/hhr/scan?limit=50", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        setHistory(body.history ?? []);
        setHistoryTotal(Number(body.total ?? 0));
      } else {
        setError((prev) => prev || body.error || "Gagal memuat riwayat pindaian.");
      }
    } catch {
      setError((prev) => prev || "Koneksi terputus saat memuat riwayat pindaian.");
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => { if (!initialHistory) void loadHistory(); }, [loadHistory, initialHistory]);

  const pickFile = (selected: File | null) => {
    setFile(selected);
    if (filePreview) URL.revokeObjectURL(filePreview);
    setFilePreview(selected && selected.type.startsWith("image/") ? URL.createObjectURL(selected) : null);
    if (selected) setPayload("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(""); setOutcome(null);
    if (!file && !payload.trim()) { setError("Pilih file pindaian atau tempel payload QR."); return; }
    if (file && payload.trim()) { setError("Gunakan salah satu: file pindaian atau payload QR."); return; }
    setBusy(true);
    try {
      let fileData: string | undefined;
      if (file) {
        if (file.size > 8 * 1024 * 1024) throw new Error("File pindaian maksimal 8 MB.");
        fileData = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Gagal membaca file pindaian."));
          reader.readAsDataURL(file);
        });
      }
      const response = await apiFetch("/api/hhr/scan", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: payload.trim() || undefined, fileData, fileName: file?.name, scanner, gate, scanDate, expectedRoute: expectedRoute.trim() || undefined }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.scan) throw new Error(body.error || "Pemindaian gagal.");
      setOutcome(body.scan as ScanOutcome);
      void loadHistory();
    } catch (err) { setError(err instanceof Error ? err.message : "Pemindaian gagal."); }
    finally { setBusy(false); }
  };

  const Icon = outcome ? RESULT_ICON[outcome.result] : HelpCircle;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
        <div className="flex items-start gap-2 text-[11px] leading-snug text-amber-900">
          <ShieldAlert size={15} className="mt-0.5 shrink-0" />
          <div>
            <strong className="text-[11px] font-extrabold">Internal Tamima validation / simulation</strong>
            — bukan validasi resmi HHR backend atau gate. Hasil hanya berlaku untuk kontrol internal Tamima.
            Payload QR hanya dibaca untuk pencocokan; tidak pernah diubah, dibangun ulang, atau diganti.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <form onSubmit={submit} className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="mb-3 border-b border-slate-100 pb-2 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#002B8F]">Scan</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label><span className={labelClass}>Scanner (petugas)</span><input className={inputClass} value={scanner} onChange={(e) => setScanner(e.target.value)} required /></label>
            <label><span className={labelClass}>Gate</span><input className={inputClass} value={gate} onChange={(e) => setGate(e.target.value)} required /></label>
            <label><span className={labelClass}>Tanggal scan</span><input type="date" className={inputClass} value={scanDate} onChange={(e) => setScanDate(e.target.value)} /></label>
            <label><span className={labelClass}>Rute gate (opsional)</span><input className={inputClass} value={expectedRoute} onChange={(e) => setExpectedRoute(e.target.value)} placeholder="Makkah → Madinah" /></label>
          </div>

          <div className="mt-3 rounded-lg border border-dashed border-slate-300 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Sumber pemindaian</div>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files?.[0]) pickFile(e.dataTransfer.files[0]); }}
              className="mt-2 flex items-center gap-3"
            >
              <input id="scan-file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
              <label htmlFor="scan-file" className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50">
                <UploadCloud size={13} /> Pilih file (PDF / JPG / PNG)
              </label>
              {filePreview ? /* eslint-disable-next-line @next/next/no-img-element */
              <img src={filePreview} alt="Pratinjau pindaian" className="h-10 w-10 rounded border border-slate-200 object-contain" /> : null}
              {file && <span className="min-w-0 flex-1 truncate text-[10px] text-slate-500">{file.name} · {(file.size / 1024).toFixed(0)} KB</span>}
            </div>
            <div className="my-2 text-center text-[9px] font-bold uppercase tracking-wide text-slate-400">atau tempel payload QR</div>
            <textarea className={inputClass + " min-h-[72px] font-mono text-[10px]"} value={payload} onChange={(e) => { setPayload(e.target.value); if (e.target.value) pickFile(null); }} placeholder="FIXTURE|NOT-HHR|BK=…" aria-label="Payload QR" />
          </div>

          {error && <div className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" /> {error}</div>}
          <button type="submit" disabled={busy} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#FF5A00] px-3 py-2 text-[11px] font-bold text-white transition hover:bg-[#E04E00] disabled:opacity-60">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <ScanLine size={14} />} {busy ? "Memproses…" : "Scan & validasi"}
          </button>
          <p className="mt-2 text-[9px] leading-snug text-slate-400">Setiap percobaan dicatat: tiket, booking, penumpang, scanner, gate, waktu, dan hasil.</p>
        </form>

        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="mb-3 border-b border-slate-100 pb-2 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#002B8F]">Hasil</div>
          {!outcome && !busy && (
            <div className="flex h-[320px] flex-col items-center justify-center gap-2 text-center text-slate-400">
              <ScanLine size={26} />
              <p className="text-[12px] font-bold text-slate-600">Belum ada pemindaian</p>
              <p className="max-w-[280px] text-[10px]">Pilih file hasil pindaian atau tempel payload QR, lalu tekan <strong>Scan &amp; validasi</strong>.</p>
            </div>
          )}
          {busy && !outcome && <div className="flex h-[320px] items-center justify-center gap-2 text-[11px] font-bold text-blue-600"><Loader2 size={15} className="animate-spin" /> Memindai…</div>}
          {outcome && (
            <div className="space-y-3">
              <div className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${outcome.result === "VALID" ? "bg-emerald-50" : outcome.result === "NOT_FOUND" ? "bg-slate-50" : "bg-amber-50"}`}>
                <span className={`grid h-9 w-9 place-items-center rounded-full text-white ${RESULT_TONE[outcome.result].chip}`}><Icon size={18} /></span>
                <div className="min-w-0">
                  <div className={`text-[15px] font-extrabold ${RESULT_TONE[outcome.result].text}`}>{outcome.result}</div>
                  <div className="text-[10px] leading-snug text-slate-600">{outcome.message}</div>
                </div>
              </div>

              {outcome.ticket ? (
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[10px] sm:grid-cols-3">
                    {[["Ticket", outcome.ticket.ticketNumber], ["Booking Code", outcome.ticket.booking.bookingCode ?? "—"], ["Passenger", outcome.ticket.passenger.fullName ?? "—"], ["Passport", outcome.ticket.passenger.passportNumber ?? "—"], ["Route", outcome.ticket.route ?? "—"], ["Travel date", outcome.ticket.travelDate ?? "—"], ["Train / Coach / Seat", [outcome.ticket.train, outcome.ticket.coach, outcome.ticket.seat].filter(Boolean).join(" / ") || "—"], ["Reconciliation", outcome.ticket.reconciliationStatus], ["Record status", outcome.ticket.recordStatus]].map(([label, value]) => (
                      <div key={label}><div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</div><div className="mt-0.5 font-semibold text-slate-700">{value}</div></div>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {outcome.ticket.reconId && <a href={`/ticket/hhr-tickets?ticket=${outcome.ticket.reconId}`} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-[#002B8F] transition hover:border-[#FF5A00] hover:text-[#E04E00]"><Eye size={11} /> Tamima Ticket View</a>}
                    {outcome.ticket.source.fileName && <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-[10px] text-slate-500">{outcome.ticket.source.fileName}{outcome.ticket.source.page ? ` · hal. ${outcome.ticket.source.page}` : ""}</span>}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 p-3 text-[10px] text-slate-500">
                  Tidak ada tiket yang cocok. Payload:{` `}{outcome.payload.raw ? <code className="break-all rounded bg-slate-50 px-1 py-0.5 font-mono text-[9px]">{outcome.payload.raw.slice(0, 120)}</code> : "(tidak ada payload terbaca)"}
                </div>
              )}

              <div>
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">Alur pemeriksaan</div>
                <Stepper steps={outcome.steps} />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[9px] leading-snug text-slate-500">
                <strong className="text-[10px] text-slate-600">Internal Tamima validation/simulation</strong> — {outcome.disclaimer.split("—")[1]?.trim() ?? outcome.disclaimer}
                {outcome.duplicateOfScanId && <div className="mt-1 font-bold text-amber-700">Duplikat dari pemindaian #{outcome.duplicateOfScanId}.</div>}
                <div className="mt-1 font-mono">Scan #{outcome.historyId ?? "—"} · {outcome.scanner} · {outcome.gate} · {outcome.scanDate} · {outcome.scannedAt.replace("T", " ").slice(0, 19)} UTC</div>
                {outcome.payload.checksum && <div className="font-mono">payload sha256 {outcome.payload.checksum.slice(0, 24)}…{outcome.payload.truncated ? " (dipotong untuk tampilan)" : ""}</div>}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <div className="text-[12px] font-bold text-slate-700">Riwayat pemindaian</div>
          <span className="text-[10px] text-slate-400">{historyTotal} percobaan tercatat</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <TableExportButton
              size="xs"
              disabled={!history.length}
              getData={() => ({
                filename: `tamima-hhr-scan-history-${new Date().toISOString().slice(0, 10)}`,
                sheetName: "HHR Scan History",
                title: "Riwayat Pemindaian QR HHR",
                subtitle: `${history.length} percobaan pemindaian`,
                headers: ["ID", "Hasil", "Duplikat Scan ID", "Tiket", "Booking", "Penumpang", "Scanner", "Gate", "Tanggal Scan", "Waktu UTC"],
                rows: history.map((h) => [
                  h.id,
                  h.result,
                  h.duplicateOfScanId ?? "-",
                  h.ticketNumber ?? "-",
                  h.bookingCode ?? "-",
                  h.passengerName ?? "-",
                  h.scanner,
                  h.gate,
                  h.scanDate,
                  h.scanAt.replace("T", " ").slice(0, 19),
                ]),
              })}
            />
            <button type="button" onClick={() => void loadHistory()} disabled={loadingHistory} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              {loadingHistory ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Muat ulang
            </button>
          </div>
        </div>
        <div className="table-wrap overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse">
            <thead><tr>{["#", "Hasil", "Tiket", "Booking", "Penumpang", "Scanner", "Gate", "Tanggal", "Waktu"].map((h) => <th key={h} className="whitespace-nowrap px-2 py-2 text-left text-[9px] font-bold uppercase tracking-wide text-slate-400">{h}</th>)}</tr></thead>
            <tbody>
              {history.length ? history.map((h) => (
                <tr key={h.id} className="border-t border-slate-100">
                  <td className="px-2 py-2 text-[10px] text-slate-400">{h.id}</td>
                  <td className="px-2 py-2"><span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-extrabold text-white ${RESULT_TONE[h.result]?.chip ?? "bg-slate-500"}`}>{h.result}</span>{h.duplicateOfScanId && <div className="text-[9px] text-amber-700">duplikat #{h.duplicateOfScanId}</div>}</td>
                  <td className="px-2 py-2 font-mono text-[10px] text-slate-700 break-all">{h.ticketNumber ?? "—"}</td>
                  <td className="px-2 py-2 font-mono text-[10px] text-slate-600 break-all">{h.bookingCode ?? "—"}</td>
                  <td className="px-2 py-2 text-[10px] text-slate-600 break-words">{h.passengerName ?? "—"}</td>
                  <td className="px-2 py-2 text-[10px] text-slate-600 break-words">{h.scanner}</td>
                  <td className="px-2 py-2 text-[10px] text-slate-600 break-words">{h.gate}</td>
                  <td className="px-2 py-2 text-[10px] text-slate-600">{h.scanDate}</td>
                  <td className="px-2 py-2 text-[10px] text-slate-400">{h.scanAt.replace("T", " ").slice(0, 19)}</td>
                </tr>
              )) : <tr><td colSpan={9} className="px-2 py-8 text-center text-[11px] text-slate-400">Belum ada pemindaian tercatat.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
