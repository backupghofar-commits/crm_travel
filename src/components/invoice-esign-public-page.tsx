"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eraser,
  Loader2,
  PenTool,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  computeEffectiveEsignStatus,
  formatRemainingEsignTime,
  getEsignStatusMeta,
  type InvoiceEsignRequest,
} from "@/lib/invoice-esign";

export function InvoiceEsignPublicPage() {
  const token =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("token") || ""
      : "";

  const [record, setRecord] = useState<InvoiceEsignRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [signedByName, setSignedByName] = useState("");
  const [signedByTitle, setSignedByTitle] = useState("Direktur Utama");
  const [decisionNote, setDecisionNote] = useState("");
  const [hasDrawn, setHasDrawn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  const fetchDoc = useCallback(async () => {
    if (!token) {
      setLoadError("Token approval tidak ditemukan pada tautan.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch(`/api/invoice-esign/public/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Tautan approval tidak valid.");
      const reqData = json.request as InvoiceEsignRequest;
      setRecord(reqData);
      setSignedByName(reqData.directorName || "JITO");
      setSignedByTitle(reqData.directorTitle || "Direktur Utama");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Gagal memuat dokumen.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchDoc();
  }, [fetchDoc]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getCanvasPoint(e);
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCanvasPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const submitDecision = async (decision: "APPROVE" | "DECLINE") => {
    setSubmitError("");
    if (!signedByName.trim()) {
      setSubmitError("Nama lengkap Direksi wajib diisi.");
      return;
    }
    if (decision === "APPROVE" && !hasDrawn) {
      setSubmitError("Silakan gambar tanda tangan digital Anda terlebih dahulu pada kotak tanda tangan.");
      return;
    }
    const signatureDataUrl =
      hasDrawn && canvasRef.current ? canvasRef.current.toDataURL("image/png") : "";

    setSubmitting(true);
    try {
      const res = await fetch(`/api/invoice-esign/public/${encodeURIComponent(token)}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          signedByName: signedByName.trim(),
          signedByTitle: signedByTitle.trim() || "Direktur Utama",
          decisionNote: decisionNote.trim(),
          signatureDataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan keputusan.");
      setRecord(json.request as InvoiceEsignRequest);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Gagal memproses persetujuan.");
    } finally {
      setSubmitting(false);
    }
  };

  const formatMoney = (val: number, cur: string) =>
    `${cur} ${Number(val || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })}`;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm font-semibold text-slate-700 shadow-sm">
          <Loader2 size={18} className="animate-spin text-[#F97316]" />
          <span>Memuat dokumen approval draft invoice...</span>
        </div>
      </div>
    );
  }

  if (loadError || !record) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-lg">
          <AlertTriangle size={40} className="mx-auto text-amber-500" />
          <h1 className="mt-3 text-lg font-black text-[#0F172A]">
            Tautan Tidak Valid / Kedaluwarsa
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {loadError || "Tautan persetujuan e-sign tidak ditemukan."}
          </p>
          <p className="mt-4 text-xs text-slate-500">
            Hubungi tim keuangan PT. TAMIMA JAYA WISATA untuk meminta tautan approval terbaru.
          </p>
        </div>
      </div>
    );
  }

  const effStatus = computeEffectiveEsignStatus(record, nowMs);
  const statusMeta = getEsignStatusMeta(effStatus);
  const remain = formatRemainingEsignTime(record.expiresAt, nowMs);
  const canSign = effStatus === "PENDING";

  return (
    <div className="min-h-screen bg-slate-100 px-3 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Top Corporate Banner */}
        <div className="border-b-4 border-[#F97316] bg-[#0F172A] px-6 py-5 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[10.5px] font-extrabold tracking-widest text-orange-300 uppercase">
                PT. TAMIMA JAYA WISATA · Otoritas Approval Direksi
              </div>
              <h1 className="mt-1 text-xl font-black">
                Persetujuan E-Sign Draft Invoice
              </h1>
              <p className="mt-0.5 font-mono text-xs text-slate-300">
                {record.documentNumber} · Kode Verifikasi: {record.verificationCode}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span
                className={`inline-flex items-center rounded-md border px-2.5 py-1 text-[11px] font-extrabold ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
              {canSign && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-orange-300 tabular-nums">
                  <Clock size={13} /> Berlaku {remain.label}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-6 p-6">
          {/* Draft Invoice Summary */}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-2">
            <div>
              <div className="text-[10.5px] font-bold text-slate-500 uppercase">
                Tagihan Kepada (Client)
              </div>
              <div className="mt-0.5 text-sm font-black text-[#0F172A]">
                {record.clientName}
              </div>
              <div className="text-xs text-slate-600">{record.serviceName}</div>
            </div>
            <div className="sm:text-right">
              <div className="text-[10.5px] font-bold text-slate-500 uppercase">
                Total Draft Invoice
              </div>
              <div className="mt-0.5 text-2xl font-black text-[#F97316] tabular-nums">
                {formatMoney(record.grandTotal, record.currency)}
              </div>
              <div className="text-xs text-slate-600">
                Terbit: {record.issueDate}
                {record.dueDate ? ` · Jatuh Tempo: ${record.dueDate}` : ""}
              </div>
            </div>
          </div>

          {/* Line Items */}
          {record.lineItems.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[480px] border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-[#0F172A] text-[10.5px] font-bold tracking-wide text-white uppercase">
                    <th className="px-3 py-2.5">Deskripsi Layanan</th>
                    <th className="px-3 py-2.5 text-center">Qty</th>
                    <th className="px-3 py-2.5 text-right">Harga</th>
                    <th className="px-3 py-2.5 text-right">Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {record.lineItems.map((li, i) => (
                    <tr
                      key={i}
                      className={`border-b border-slate-100 ${i % 2 === 1 ? "bg-slate-50/60" : "bg-white"}`}
                    >
                      <td className="px-3 py-2 font-medium text-slate-800">{li.description}</td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {li.quantity} {li.unit || ""}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {Number(li.price || 0).toLocaleString("id-ID")}
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums">
                        {Number(li.total || 0).toLocaleString("id-ID")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {record.notes && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-blue-950">
              <strong>Catatan Tim Keuangan:</strong> {record.notes}
            </div>
          )}

          {/* Decision State or Interactive Signature Pad */}
          {effStatus === "APPROVED_SIGNED" ? (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-5 text-center">
              <CheckCircle2 size={36} className="mx-auto text-emerald-600" />
              <h2 className="mt-2 text-base font-black text-emerald-950">
                Draft Invoice Telah Disetujui &amp; Ditandatangani
              </h2>
              {record.signatureDataUrl && (
                <img
                  src={record.signatureDataUrl}
                  alt={`Tanda tangan ${record.signedByName}`}
                  className="mx-auto mt-3 h-20 max-w-[260px] rounded-lg border border-emerald-200 bg-white object-contain p-2"
                />
              )}
              <div className="mt-3 text-sm font-bold text-slate-900">
                {record.signedByName} — {record.signedByTitle}
              </div>
              <div className="text-xs text-slate-600">
                Diverifikasi pada {record.signedAt ? new Date(record.signedAt).toLocaleString("id-ID") : "—"} ·{" "}
                Kode: <strong className="font-mono">{record.verificationCode}</strong>
              </div>
              {record.decisionNote && (
                <p className="mt-2 text-xs italic text-slate-700">&ldquo;{record.decisionNote}&rdquo;</p>
              )}
            </div>
          ) : effStatus === "DECLINED" ? (
            <div className="rounded-xl border border-rose-300 bg-rose-50/80 p-5 text-center">
              <XCircle size={36} className="mx-auto text-rose-600" />
              <h2 className="mt-2 text-base font-black text-rose-950">
                Draft Invoice Ditolak Direksi
              </h2>
              <div className="mt-1 text-xs text-slate-700">
                Oleh <strong>{record.signedByName}</strong> ({record.signedByTitle})
              </div>
              {record.decisionNote && (
                <p className="mt-2 text-xs italic text-rose-900">&ldquo;{record.decisionNote}&rdquo;</p>
              )}
            </div>
          ) : effStatus === "EXPIRED" || effStatus === "REVOKED" ? (
            <div className="rounded-xl border border-slate-300 bg-slate-100 p-5 text-center">
              <AlertTriangle size={34} className="mx-auto text-amber-600" />
              <h2 className="mt-2 text-base font-black text-slate-800">
                {effStatus === "EXPIRED"
                  ? "Tautan Approval Telah Kedaluwarsa"
                  : "Tautan Approval Telah Dicabut"}
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Silakan minta tim keuangan menerbitkan tautan approval baru dengan waktu berlaku aktif.
              </p>
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5">
              <div className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
                <PenTool size={16} className="text-[#F97316]" />
                <span>Formulir Tanda Tangan Digital (E-Sign Direksi)</span>
              </div>

              {submitError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {submitError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Nama Lengkap Direksi
                  </label>
                  <input
                    type="text"
                    value={signedByName}
                    onChange={(e) => setSignedByName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-[#002B8F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Jabatan / Otoritas
                  </label>
                  <input
                    type="text"
                    value={signedByTitle}
                    onChange={(e) => setSignedByTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-[#002B8F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">
                    Tanda Tangan Digital (Goreskan dengan mouse / layar sentuh)
                  </label>
                  <button
                    type="button"
                    onClick={clearSignature}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <Eraser size={12} /> Bersihkan
                  </button>
                </div>
                <canvas
                  ref={canvasRef}
                  width={680}
                  height={190}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  className="h-44 w-full touch-none cursor-crosshair rounded-xl border-2 border-dashed border-slate-300 bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Catatan / Arahan Direksi (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Contoh: Disetujui untuk penerbitan resmi & penagihan klien..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#002B8F] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitDecision("DECLINE")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
                >
                  <XCircle size={15} />
                  <span>Tolak Draft Invoice</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitDecision("APPROVE")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Memproses...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={15} />
                      <span>Setujui &amp; Tanda Tangani (E-Sign)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          <div className="text-center text-[10.5px] text-slate-500">
            Dokumen ini diverifikasi secara digital oleh sistem PT. TAMIMA JAYA WISATA · Tautan akan terkunci otomatis setelah ditandatangani atau melewati batas waktu expiry.
          </div>
        </div>
      </div>
    </div>
  );
}
