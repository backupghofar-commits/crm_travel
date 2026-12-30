"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  PenTool,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import {
  ESIGN_EXPIRY_PRESETS,
  buildAbsoluteApprovalUrl,
  computeEffectiveEsignStatus,
  formatRemainingEsignTime,
  getEsignStatusMeta,
  type InvoiceEsignLineSummary,
  type InvoiceEsignRequest,
} from "@/lib/invoice-esign";

export interface InvoiceEsignDraftSeed {
  documentId?: number | null;
  documentNumber: string;
  bookingId?: number | null;
  bookingRef?: string;
  clientName: string;
  serviceName: string;
  currency: string;
  grandTotal: number;
  issueDate: string;
  dueDate?: string;
  notes?: string;
  lineItems?: InvoiceEsignLineSummary[];
  defaultDirectorName?: string;
  defaultDirectorTitle?: string;
}

export function InvoiceEsignModal({
  seed,
  onClose,
  onToast,
}: {
  seed: InvoiceEsignDraftSeed;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [requests, setRequests] = useState<InvoiceEsignRequest[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [directorName, setDirectorName] = useState(seed.defaultDirectorName || "JITO");
  const [directorTitle, setDirectorTitle] = useState(
    seed.defaultDirectorTitle || "Direktur Utama"
  );
  const [expiryHours, setExpiryHours] = useState<number>(24);
  const [useCustomExpiry, setUseCustomExpiry] = useState(false);
  const [customExpiresAt, setCustomExpiresAt] = useState("");
  const [notes, setNotes] = useState(seed.notes || "");
  const [latestCreatedUrl, setLatestCreatedUrl] = useState("");

  const loadRequests = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await apiFetch("/api/invoice-esign", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat data e-sign.");
      setRequests(Array.isArray(json.requests) ? json.requests : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat daftar e-sign.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const relatedRequests = useMemo(() => {
    return requests.filter(
      (r) =>
        (seed.documentId && r.documentId === seed.documentId) ||
        r.documentNumber === seed.documentNumber ||
        (seed.bookingId && r.bookingId === seed.bookingId)
    );
  }, [requests, seed.documentId, seed.documentNumber, seed.bookingId]);

  const copyText = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 2000);
      onToast(`${label} berhasil disalin.`);
    } catch {
      onToast("Browser memblokir salin otomatis — silakan salin manual.");
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setCreating(true);
    try {
      const res = await apiFetch("/api/invoice-esign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: seed.documentId,
          documentNumber: seed.documentNumber,
          bookingId: seed.bookingId,
          bookingRef: seed.bookingRef,
          clientName: seed.clientName,
          serviceName: seed.serviceName,
          currency: seed.currency,
          grandTotal: seed.grandTotal,
          issueDate: seed.issueDate,
          dueDate: seed.dueDate,
          notes: notes.trim(),
          lineItems: seed.lineItems || [],
          directorName: directorName.trim() || "JITO",
          directorTitle: directorTitle.trim() || "Direktur Utama",
          expiryHours,
          customExpiresAt: useCustomExpiry && customExpiresAt ? new Date(customExpiresAt).toISOString() : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal membuat link e-sign direksi.");
      const url = json.approvalUrl || buildAbsoluteApprovalUrl(json.request?.approvalPath || "");
      setLatestCreatedUrl(url);
      onToast("Tautan E-Sign approval Direksi berhasil dibuat!");
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat tautan e-sign.");
    } finally {
      setCreating(false);
    }
  };

  const handleRegenerate = async (id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await apiFetch(`/api/invoice-esign/${id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiryHours }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memperbarui tautan.");
      const url = json.approvalUrl || buildAbsoluteApprovalUrl(json.request?.approvalPath || "");
      setLatestCreatedUrl(url);
      onToast("Tautan baru & waktu expiry berhasil diperbarui.");
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui tautan.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await apiFetch(`/api/invoice-esign/${id}/revoke`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal mencabut tautan.");
      onToast("Tautan e-sign telah dicabut.");
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mencabut tautan.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setError("");
    try {
      const res = await apiFetch(`/api/invoice-esign/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menghapus data e-sign.");
      onToast("Riwayat e-sign dihapus.");
      await loadRequests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus data.");
    } finally {
      setBusyId(null);
    }
  };

  const formatMoney = (val: number, cur: string) =>
    `${cur} ${Number(val || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 })}`;

  const inputCls =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#002B8F] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`E-Sign Approval Direksi ${seed.documentNumber}`}
    >
      <div className="flex max-h-[92vh] w-full max-w-[820px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#0F1E36]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-[#0F172A] px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded bg-[#F97316] px-2 py-0.5 text-[10px] font-extrabold tracking-wider uppercase">
                <PenTool size={11} /> E-Sign Otoritas Direksi
              </span>
              <span className="font-mono text-xs font-bold text-slate-200">
                {seed.documentNumber}
              </span>
            </div>
            <h2 className="mt-1 truncate text-base font-black">
              Approval Draft Invoice &amp; Auto-Generate Link Expiry
            </h2>
            <p className="text-[11px] text-slate-300">
              {seed.clientName} · {seed.serviceName} ·{" "}
              <strong className="text-orange-300 tabular-nums">
                {formatMoney(seed.grandTotal, seed.currency)}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:bg-white/20"
            aria-label="Tutup modal e-sign"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* Newly created link highlight */}
          {latestCreatedUrl && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-3.5 dark:border-emerald-700/60 dark:bg-emerald-950/40">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                <ShieldCheck size={14} />
                <span>Tautan E-Sign Siap Dikirim ke Direksi</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={latestCreatedUrl}
                  className="min-w-0 flex-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:border-emerald-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => void copyText(latestCreatedUrl, "latest", "Link approval")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1e293b]"
                >
                  {copiedId === "latest" ? <Check size={13} /> : <Copy size={13} />}
                  <span>Salin</span>
                </button>
                <a
                  href={latestCreatedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                >
                  <ExternalLink size={13} />
                  <span>Buka</span>
                </a>
              </div>
            </div>
          )}

          {/* Form to generate new approval link */}
          <form
            onSubmit={handleGenerate}
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40"
          >
            <div className="text-xs font-extrabold tracking-wide text-[#0F172A] uppercase dark:text-white">
              Buat Tautan Approval Baru
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Nama Otoritas Direksi
                </label>
                <input
                  type="text"
                  required
                  value={directorName}
                  onChange={(e) => setDirectorName(e.target.value)}
                  placeholder="JITO"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Jabatan
                </label>
                <input
                  type="text"
                  required
                  value={directorTitle}
                  onChange={(e) => setDirectorTitle(e.target.value)}
                  placeholder="Direktur Utama"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Masa Berlaku Link (Expiry Time)
                </label>
                <select
                  disabled={useCustomExpiry}
                  value={expiryHours}
                  onChange={(e) => setExpiryHours(Number(e.target.value))}
                  className={inputCls}
                >
                  {ESIGN_EXPIRY_PRESETS.map((p) => (
                    <option key={p.hours} value={p.hours}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 flex items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={useCustomExpiry}
                    onChange={(e) => setUseCustomExpiry(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#F97316]"
                  />
                  <span>Atur tanggal &amp; jam expiry manual</span>
                </label>
                <input
                  type="datetime-local"
                  disabled={!useCustomExpiry}
                  value={customExpiresAt}
                  onChange={(e) => setCustomExpiresAt(e.target.value)}
                  className={`${inputCls} disabled:opacity-50`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Catatan Pengantar untuk Direksi
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Mohon verifikasi dan tanda tangan digital untuk penerbitan resmi invoice..."
                  className={inputCls}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="btn btn-primary text-xs"
              >
                {creating ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Membuat Link...</span>
                  </>
                ) : (
                  <>
                    <Link2 size={14} />
                    <span>Auto-Generate Link E-Sign</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Existing Requests for this Invoice / Booking */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-extrabold tracking-wide text-[#0F172A] uppercase dark:text-white">
                Riwayat Link Approval ({relatedRequests.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadRequests()}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-[#002B8F] hover:underline dark:text-orange-300"
              >
                <RefreshCw size={11} /> Refresh
              </button>
            </div>

            {loadingList ? (
              <div className="flex items-center justify-center rounded-lg border border-slate-200 p-6 text-xs text-slate-500">
                <Loader2 size={15} className="mr-2 animate-spin" /> Memuat status e-sign...
              </div>
            ) : relatedRequests.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/30">
                Belum ada tautan E-Sign untuk draft invoice ini. Klik <strong>Auto-Generate Link E-Sign</strong> di atas.
              </div>
            ) : (
              <div className="space-y-2.5">
                {relatedRequests.map((rec) => {
                  const eff = computeEffectiveEsignStatus(rec, nowMs);
                  const meta = getEsignStatusMeta(eff);
                  const remain = formatRemainingEsignTime(rec.expiresAt, nowMs);
                  const fullUrl = rec.approvalPath
                    ? buildAbsoluteApprovalUrl(rec.approvalPath)
                    : "";
                  const waText = [
                    `Yth. ${rec.directorName} (${rec.directorTitle}),`,
                    ``,
                    `Mohon persetujuan & tanda tangan digital (E-Sign) untuk Draft Invoice:`,
                    `• No. Invoice: ${rec.documentNumber}`,
                    `• Klien: ${rec.clientName}`,
                    `• Layanan: ${rec.serviceName}`,
                    `• Total: ${formatMoney(rec.grandTotal, rec.currency)}`,
                    `• Kode Verifikasi: ${rec.verificationCode}`,
                    `• Berlaku sampai: ${new Date(rec.expiresAt).toLocaleString("id-ID")}`,
                    fullUrl ? `\nLink Approval E-Sign:\n${fullUrl}` : "",
                  ]
                    .filter(Boolean)
                    .join("\n");

                  return (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900/40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-extrabold ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                            <span className="font-mono text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                              {rec.verificationCode}
                            </span>
                            {eff === "PENDING" && (
                              <span
                                className={`inline-flex items-center gap-1 text-[10.5px] font-bold tabular-nums ${
                                  remain.urgent
                                    ? "text-rose-600 dark:text-rose-300"
                                    : "text-slate-600 dark:text-slate-300"
                                }`}
                              >
                                <Clock size={11} /> {remain.label}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                            {rec.directorName} — {rec.directorTitle}
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            Dibuat: {new Date(rec.createdAt).toLocaleString("id-ID")} · Expiry:{" "}
                            {new Date(rec.expiresAt).toLocaleString("id-ID")}
                          </div>
                        </div>

                        <div className="inline-flex flex-wrap items-center gap-1">
                          {fullUrl && eff === "PENDING" && (
                            <>
                              <button
                                type="button"
                                onClick={() => void copyText(fullUrl, rec.id, "Link approval")}
                                title="Salin Link E-Sign"
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[10.5px] font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              >
                                {copiedId === rec.id ? <Check size={12} /> : <Copy size={12} />}
                                <span>Link</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void copyText(waText, `${rec.id}-wa`, "Pesan WhatsApp Direksi")}
                                title="Salin Pesan WhatsApp"
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 text-[10.5px] font-bold text-emerald-800 hover:bg-emerald-100"
                              >
                                <MessageCircle size={12} />
                                <span>WA</span>
                              </button>
                            </>
                          )}
                          {eff !== "APPROVED_SIGNED" && (
                            <button
                              type="button"
                              disabled={busyId === rec.id}
                              onClick={() => void handleRegenerate(rec.id)}
                              title="Buat Ulang Link & Perpanjang Expiry"
                              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 text-[10.5px] font-bold text-[#002B8F] hover:bg-blue-100"
                            >
                              <RefreshCw size={11} />
                              <span>Baru</span>
                            </button>
                          )}
                          {eff === "PENDING" && (
                            <button
                              type="button"
                              disabled={busyId === rec.id}
                              onClick={() => void handleRevoke(rec.id)}
                              title="Cabut Tautan"
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                            >
                              <XCircle size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === rec.id}
                            onClick={() => void handleDelete(rec.id)}
                            title="Hapus Riwayat"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {rec.status === "APPROVED_SIGNED" && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 dark:border-emerald-800/60 dark:bg-emerald-950/35">
                          {rec.signatureDataUrl && (
                            <img
                              src={rec.signatureDataUrl}
                              alt={`Tanda tangan ${rec.signedByName}`}
                              className="h-12 max-w-[160px] rounded border border-emerald-200 bg-white object-contain px-2 py-1"
                            />
                          )}
                          <div className="text-[11px] text-emerald-900 dark:text-emerald-200">
                            <div>
                              Ditandatangani oleh <strong>{rec.signedByName}</strong> ({rec.signedByTitle})
                            </div>
                            <div className="text-[10.5px] opacity-80">
                              Waktu: {rec.signedAt ? new Date(rec.signedAt).toLocaleString("id-ID") : "—"}
                            </div>
                            {rec.decisionNote && (
                              <div className="mt-0.5 italic">&ldquo;{rec.decisionNote}&rdquo;</div>
                            )}
                          </div>
                        </div>
                      )}

                      {rec.status === "DECLINED" && (
                        <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-200">
                          Ditolak oleh <strong>{rec.signedByName}</strong>
                          {rec.decisionNote ? `: "${rec.decisionNote}"` : ""}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
