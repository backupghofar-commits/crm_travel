"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { Account } from "@/components/booking-helpers";
import {
  buildMasterScanAuditCsv,
  type MasterImportPlan,
} from "@/lib/master-booking-transfer";

interface MasterBookingModalProps {
  open: boolean;
  initialTab?: "download" | "upload";
  initialPickedFile?: File | null;
  accounts: Account[];
  bookingsCount: number;
  paymentsCount: number;
  onClose: () => void;
  onCommitted: (summaryText: string) => Promise<void> | void;
  onToast?: (message: string) => void;
  onNavigate?: (path: string) => void;
}

const fmtIdr = (v: number) =>
  `Rp ${Math.round(v || 0).toLocaleString("id-ID")}`;

const fmtDeltaIdr = (v: number) => {
  const n = Math.round(v || 0);
  if (n === 0) return "Rp 0";
  return `${n > 0 ? "+" : "-"}Rp ${Math.abs(n).toLocaleString("id-ID")}`;
};

const fmtOrig = (v: number, cur: string) =>
  `${cur} ${Number(v || 0).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

type RowFilter = "ALL" | "NEW" | "ADJUSTED" | "SKIPPED" | "ERROR";

interface CommitSuccessInfo {
  createdBookingsCount: number;
  createdPaymentsCount: number;
  createdPartiesCount: number;
  skippedBookingsCount: number;
  skippedPaymentsCount: number;
  discrepancyIdr: number;
  summaryText: string;
}

export default function MasterBookingModal({
  open,
  initialTab = "upload",
  initialPickedFile = null,
  accounts,
  bookingsCount,
  paymentsCount,
  onClose,
  onCommitted,
  onToast,
  onNavigate,
}: MasterBookingModalProps) {
  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.type === "ASSET"),
    [accounts]
  );

  const [activeTab, setActiveTab] = useState<"download" | "upload">(initialTab);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
    base64: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [defaultAccountId, setDefaultAccountId] = useState<number>(() => {
    const idrAcc = assetAccounts.find((a) => a.currency === "IDR");
    return idrAcc?.id || assetAccounts[0]?.id || 1;
  });
  const [autoCreateParties, setAutoCreateParties] = useState(true);
  const [autoReconcileRounding, setAutoReconcileRounding] = useState(true);
  const [capToRemaining, setCapToRemaining] = useState(true);

  const [previewBusy, setPreviewBusy] = useState(false);
  const [commitBusy, setCommitBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [plan, setPlan] = useState<MasterImportPlan | null>(null);
  const [rowFilter, setRowFilter] = useState<RowFilter>("ALL");
  const [commitSuccess, setCommitSuccess] = useState<CommitSuccessInfo | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setErrorMsg(null);
      setCommitSuccess(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && commitBusy === null) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, commitBusy, onClose]);

  useEffect(() => {
    if (assetAccounts.length > 0 && !assetAccounts.some((a) => a.id === defaultAccountId)) {
      const idrAcc = assetAccounts.find((a) => a.currency === "IDR");
      setDefaultAccountId(idrAcc?.id || assetAccounts[0].id);
    }
  }, [assetAccounts, defaultAccountId]);

  const runPreview = async (
    fileOverride?: { name: string; size: number; base64: string } | null,
    optsOverride?: {
      autoCreateParties?: boolean;
      autoReconcileRounding?: boolean;
      capToRemaining?: boolean;
      defaultAccountId?: number;
      ignoreInvalidRows?: boolean;
      commitBookingsOnly?: boolean;
    }
  ) => {
    const targetFile = fileOverride ?? selectedFile;
    if (!targetFile) return;

    setPreviewBusy(true);
    setErrorMsg(null);
    setCommitSuccess(null);
    try {
      const res = await apiFetch("/api/bookings/master-import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: targetFile.name,
          fileDataBase64: targetFile.base64,
          options: {
            autoCreateParties: optsOverride?.autoCreateParties ?? autoCreateParties,
            autoReconcileRounding: optsOverride?.autoReconcileRounding ?? autoReconcileRounding,
            capToRemaining: optsOverride?.capToRemaining ?? capToRemaining,
            ignoreInvalidRows: optsOverride?.ignoreInvalidRows ?? false,
            commitBookingsOnly: optsOverride?.commitBookingsOnly ?? false,
            defaultAccountId: optsOverride?.defaultAccountId ?? defaultAccountId,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.plan) setPlan(json.plan);
        throw new Error(json.error || "Gagal memproses pratinjau file.");
      }
      setPlan(json.plan as MasterImportPlan);
      setRowFilter("ALL");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menganalisis file upload.");
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleFilePicked = async (file: File | null | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setCommitSuccess(null);
    const low = file.name.toLowerCase();
    if (
      !low.endsWith(".xlsx") &&
      !low.endsWith(".csv") &&
      !low.endsWith(".txt") &&
      !low.endsWith(".json")
    ) {
      setErrorMsg("Format file harus .xlsx, .csv, atau .json.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg("Ukuran file melebihi batas maksimal 10 MB.");
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const base64 = arrayBufferToBase64(buf);
      const fileObj = { name: file.name, size: file.size, base64 };
      setSelectedFile(fileObj);
      setActiveTab("upload");
      await runPreview(fileObj);
    } catch {
      setErrorMsg("Gagal membaca file dari perangkat.");
    }
  };

  useEffect(() => {
    if (open && initialPickedFile) {
      void handleFilePicked(initialPickedFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPickedFile]);

  const filteredBookings = useMemo(() => {
    if (!plan) return [];
    return plan.bookingActions.filter((ba) => {
      if (rowFilter === "NEW") return ba.action === "CREATE_NEW";
      if (rowFilter === "SKIPPED") return ba.action === "SKIP_EXISTING";
      if (rowFilter === "ERROR") return ba.action === "ERROR";
      if (rowFilter === "ADJUSTED") return false;
      return true;
    });
  }, [plan, rowFilter]);

  const filteredPayments = useMemo(() => {
    if (!plan) return [];
    return plan.paymentActions.filter((pa) => {
      if (rowFilter === "NEW") return pa.action === "INSERT_NEW";
      if (rowFilter === "ADJUSTED") return pa.adjustments.length > 0;
      if (rowFilter === "SKIPPED") return pa.action === "SKIP_EXISTING";
      if (rowFilter === "ERROR") return pa.action === "BLOCKED";
      return true;
    });
  }, [plan, rowFilter]);

  if (!open) return null;

  const handleDownload = async (format: "xlsx" | "csv", mode: "data" | "template") => {
    const key = `${format}-${mode}`;
    setDownloadingKey(key);
    setErrorMsg(null);
    try {
      const res = await apiFetch(
        `/api/bookings/master-export?format=${format}&mode=${mode}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Gagal mengunduh file master booking.");
      }
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const match = cd.match(/filename="?([^"]+)"?/i);
      const filename =
        match?.[1] ||
        `TAMIMA-Master-Booking-${mode}-${new Date().toISOString().slice(0, 10)}.${format}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast?.(`File ${filename} berhasil diunduh.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengunduh file.");
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadScanAudit = () => {
    if (!plan) return;
    const csv = buildMasterScanAuditCsv(plan, selectedFile?.name || "master-upload");
    const blob = new Blob([csv], { type: "text/csv; charset=utf-8" });
    const filename = `TAMIMA-Hasil-Scan-Master-${new Date().toISOString().slice(0, 10)}.csv`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast?.(`Laporan hasil scanning (${filename}) diunduh.`);
  };

  const handleCommitImport = async (mode: "all" | "valid-only" | "bookings-only") => {
    if (!selectedFile || !plan) return;
    setCommitBusy(mode);
    setErrorMsg(null);
    try {
      const res = await apiFetch("/api/bookings/master-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: selectedFile.name,
          fileDataBase64: selectedFile.base64,
          options: {
            autoCreateParties,
            autoReconcileRounding,
            capToRemaining,
            ignoreInvalidRows: mode !== "all",
            commitBookingsOnly: mode === "bookings-only",
            defaultAccountId,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.plan) setPlan(json.plan);
        throw new Error(json.error || "Import gagal diterapkan.");
      }

      const committedPlan = (json.plan || plan) as MasterImportPlan;
      const summaryText = `Import Master berhasil: +${json.createdBookingsCount} booking baru, +${json.createdPaymentsCount} pembayaran baru (${json.skippedBookingsCount} booking eksisting tetap utuh).`;
      setPlan(committedPlan);
      setCommitSuccess({
        createdBookingsCount: json.createdBookingsCount ?? 0,
        createdPaymentsCount: json.createdPaymentsCount ?? 0,
        createdPartiesCount: json.createdPartiesCount ?? 0,
        skippedBookingsCount: json.skippedBookingsCount ?? 0,
        skippedPaymentsCount: json.skippedPaymentsCount ?? 0,
        discrepancyIdr: committedPlan.reportReconciliation.cashEquationDiscrepancyIdr,
        summaryText,
      });
      await onCommitted(summaryText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan import.");
    } finally {
      setCommitBusy(null);
    }
  };

  const handleEnableFullAutoAndRescan = async () => {
    setAutoCreateParties(true);
    setAutoReconcileRounding(true);
    setCapToRemaining(true);
    if (selectedFile) {
      await runPreview(selectedFile, {
        autoCreateParties: true,
        autoReconcileRounding: true,
        capToRemaining: true,
      });
      onToast?.("File dianalisis ulang dengan penyesuaian otomatis penuh.");
    }
  };

  const handleResetUpload = () => {
    setSelectedFile(null);
    setPlan(null);
    setErrorMsg(null);
    setCommitSuccess(null);
    setRowFilter("ALL");
  };

  const hasNewData =
    !!plan &&
    (plan.summary.newBookingsCount > 0 || plan.summary.newPaymentsCount > 0);
  const canCommitAll =
    !!plan &&
    plan.errors.length === 0 &&
    plan.reportReconciliation.isBalanced &&
    hasNewData;
  const canCommitValidOnly =
    !!plan &&
    plan.errors.length > 0 &&
    plan.reportReconciliation.isBalanced &&
    hasNewData;
  const canCommitBookingsOnly =
    !!plan &&
    plan.reportReconciliation.isBalanced &&
    plan.summary.newBookingsCount > 0 &&
    plan.summary.newPaymentsCount > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Upload & Download Data Master Booking"
    >
      <div className="flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#CBD2DF] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#002B8F] bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF5A00]/20 text-[#FFB98A]">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h2 className="text-base font-black tracking-tight">
                Master Data Booking & Auto-Rekonsiliasi Pembayaran
              </h2>
              <p className="text-xs text-white/80">
                Mode Append-Only: Data booking & pembayaran yang sudah berjalan tetap utuh 100%, hasil laporan akhir dijamin cocok.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/80 transition hover:bg-white/15 hover:text-white"
            aria-label="Tutup modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E6ED] bg-[#ECEEF2] px-5 py-2.5">
          <div className="inline-flex rounded-lg bg-[#E2E6ED] p-1">
            <button
              type="button"
              onClick={() => setActiveTab("download")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
                activeTab === "download"
                  ? "bg-[#FF5A00] text-white shadow-xs"
                  : "text-[#002B8F] hover:bg-[#FFFFFF]/60"
              }`}
            >
              <Download size={14} />
              <span>Download Master & Template</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("upload")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-bold transition ${
                activeTab === "upload"
                  ? "bg-[#FF5A00] text-white shadow-xs"
                  : "text-[#002B8F] hover:bg-[#FFFFFF]/60"
              }`}
            >
              <Upload size={14} />
              <span>Upload & Perintah Lanjutan</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
            <ShieldCheck size={13} />
            <span>
              {bookingsCount} Booking · {paymentsCount} Payment Eksisting Terlindungi
            </span>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto bg-[#F4F4F4] p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-600" />
              <div className="font-semibold">{errorMsg}</div>
            </div>
          )}

          {commitSuccess && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-600" />
                <div>
                  <h3 className="text-sm font-black text-emerald-950">
                    Data Master Berhasil Diterapkan &amp; Ter-rekonsiliasi
                  </h3>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    +{commitSuccess.createdBookingsCount} booking baru · +
                    {commitSuccess.createdPaymentsCount} pembayaran baru · +
                    {commitSuccess.createdPartiesCount} pihak CRM baru ·{" "}
                    {commitSuccess.skippedBookingsCount} booking &amp;{" "}
                    {commitSuccess.skippedPaymentsCount} pembayaran lama tetap utuh · Selisih kas:{" "}
                    <strong>{fmtIdr(commitSuccess.discrepancyIdr)}</strong>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate("/bookings");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#16325c] px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-[#20447c]"
                  >
                    <span>Buka Manajemen Booking</span>
                    <ArrowRight size={13} />
                  </button>
                )}
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate("/reports");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3.5 py-2 text-xs font-extrabold text-emerald-900 transition hover:bg-emerald-100/60"
                  >
                    <span>Lihat Laporan Akhir</span>
                    <ArrowRight size={13} />
                  </button>
                )}
                <button
                  type="button"
                  disabled={downloadingKey !== null}
                  onClick={() => void handleDownload("xlsx", "data")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  <Download size={13} />
                  <span>Download Master Terbaru (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetUpload}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  <Upload size={13} />
                  <span>Upload File Lainnya</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === "download" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {/* Full XLSX Data Export */}
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div>
                    <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                      <FileSpreadsheet size={18} />
                    </div>
                    <h3 className="text-sm font-black text-slate-900">
                      Excel Master Lengkap (.xlsx)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Berisi 3 sheet: <strong>Master_Bookings</strong> ({bookingsCount} booking),{" "}
                      <strong>Payment_History</strong> ({paymentsCount} transaksi), dan{" "}
                      <strong>Referensi_Sistem</strong> (Client, Vendor, Akun Kas).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={downloadingKey !== null}
                    onClick={() => handleDownload("xlsx", "data")}
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#16325c] px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-[#20447c] disabled:opacity-60"
                  >
                    {downloadingKey === "xlsx-data" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>Download Master (.xlsx)</span>
                  </button>
                </div>

                {/* Template XLSX */}
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div>
                    <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                      <Sparkles size={18} />
                    </div>
                    <h3 className="text-sm font-black text-slate-900">
                      Template Import Baru (.xlsx)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Workbook siap isi dengan contoh baris booking baru, pembayaran multi-kurs (IDR/USD/SAR), serta daftar Referensi Client/Vendor/Akun aktif.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={downloadingKey !== null}
                    onClick={() => handleDownload("xlsx", "template")}
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-extrabold text-blue-800 transition hover:bg-blue-100 disabled:opacity-60"
                  >
                    {downloadingKey === "xlsx-template" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>Download Template (.xlsx)</span>
                  </button>
                </div>

                {/* CSV Data Export */}
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div>
                    <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                      <FileText size={18} />
                    </div>
                    <h3 className="text-sm font-black text-slate-900">
                      CSV Master Bookings (.csv)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Format tabular ringan (UTF-8) untuk audit cepat di Excel, Google Sheets, atau diunggah kembali bersama baris booking baru.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={downloadingKey !== null}
                    onClick={() => handleDownload("csv", "data")}
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                  >
                    {downloadingKey === "csv-data" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>Download Master (.csv)</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-1.5">
                <p className="font-extrabold text-slate-800">
                  Cara Kerja Aman (Tanpa Mengubah Data Eksisting):
                </p>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Booking &amp; Payment Eksisting Terkunci:</strong> Baris dengan <em>Reference</em> atau <em>Payment_Number</em> yang sudah ada otomatis dilewati tanpa diedit maupun dihapus.
                  </li>
                  <li>
                    <strong>Tambah History Pembayaran Baru ke Booking Lama:</strong> Tambahkan baris baru pada sheet <strong>Payment_History</strong> dengan <em>Booking_Reference</em> terkait (kosongkan <em>Payment_Number</em> agar dibuat otomatis).
                  </li>
                  <li>
                    <strong>Spesifikasi Layanan di Rincian Item Booking:</strong> Detail kamar hotel, qty pax/malam/hari, rute, maskapai, &amp; harga satuan dicatat langsung ke <em>Rincian Item Layanan (serviceDetails)</em> — bukan sebagai deskripsi order.
                  </li>
                  <li>
                    <strong>Auto-Rekonsiliasi &amp; Realisasi Kas Aktual:</strong> Sistem mencatat realisasi tenor sesuai jumlah pembayaran aktual dan kurs berlaku (tanpa persentase wajib bayar), serta menjamin saldo laporan akhir 0 selisih.
                  </li>
                </ul>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Dropzone + Configuration */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    void handleFilePicked(f);
                  }}
                  className={`lg:col-span-7 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition ${
                    dragOver
                      ? "border-[#16325c] bg-blue-50/50"
                      : "border-slate-300 bg-slate-50/70 hover:border-slate-400"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.csv,.txt,.json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      void handleFilePicked(f);
                    }}
                  />
                  <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#16325c] shadow-xs">
                    {previewBusy ? (
                      <Loader2 size={20} className="animate-spin" />
                    ) : selectedFile ? (
                      <FileCheck2 size={20} className="text-emerald-600" />
                    ) : (
                      <Upload size={20} />
                    )}
                  </div>
                  <p className="text-xs font-extrabold text-slate-800">
                    {selectedFile
                      ? `${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`
                      : "Pilih atau tarik file Master (.xlsx / .csv / .json)"}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Maksimal 10 MB. Setelah file di-scan, tombol perintah lanjutan aktif otomatis di bawah.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={previewBusy || commitBusy !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#16325c] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#20447c] disabled:opacity-60"
                    >
                      <Upload size={13} />
                      <span>{selectedFile ? "Ganti File" : "Pilih File Master"}</span>
                    </button>
                    {selectedFile && (
                      <button
                        type="button"
                        onClick={() => void runPreview()}
                        disabled={previewBusy || commitBusy !== null}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                      >
                        <RefreshCw size={13} className={previewBusy ? "animate-spin" : ""} />
                        <span>Scan Ulang</span>
                      </button>
                    )}
                    {selectedFile && (
                      <button
                        type="button"
                        onClick={handleResetUpload}
                        disabled={previewBusy || commitBusy !== null}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60"
                      >
                        <RotateCcw size={13} />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Reconciliation Controls */}
                <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="text-xs font-black text-slate-800">
                    Pengaturan Auto-Penyesuaian &amp; Rekonsiliasi
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Akun Kas/Bank Default (jika kolom Akun kosong)
                    </label>
                    <select
                      value={defaultAccountId}
                      onChange={(e) => {
                        const nextId = Number(e.target.value);
                        setDefaultAccountId(nextId);
                        if (selectedFile) void runPreview(selectedFile, { defaultAccountId: nextId });
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      {assetAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.currency})
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoCreateParties}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setAutoCreateParties(v);
                        if (selectedFile) void runPreview(selectedFile, { autoCreateParties: v });
                      }}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <span>Buat otomatis Client/Vendor baru di CRM jika belum ada</span>
                  </label>

                  <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoReconcileRounding}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setAutoReconcileRounding(v);
                        if (selectedFile) void runPreview(selectedFile, { autoReconcileRounding: v });
                      }}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <span>Auto-rekonsiliasi kurs aktual, Base IDR &amp; pembulatan pelunasan</span>
                  </label>

                  <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={capToRemaining}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setCapToRemaining(v);
                        if (selectedFile) void runPreview(selectedFile, { capToRemaining: v });
                      }}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <span>Batasi nominal agar tidak melebihi sisa tagihan (anti-overpay)</span>
                  </label>
                </div>
              </div>

              {/* Dry-Run Preview & Post-Scan Follow-Up Action Panel */}
              {plan && (
                <div className="space-y-4">
                  {/* Summary Pills */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                      <div className="text-[11px] font-bold text-emerald-700">Booking Baru</div>
                      <div className="mt-0.5 text-lg font-black tabular-nums text-emerald-900">
                        +{plan.summary.newBookingsCount}
                      </div>
                      <div className="text-[10px] text-emerald-700">
                        +{plan.summary.newPartiesCount} Client/Vendor CRM baru
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] font-bold text-slate-600">
                        Eksisting Dilewati (Utuh)
                      </div>
                      <div className="mt-0.5 text-lg font-black tabular-nums text-slate-800">
                        {plan.summary.skippedExistingBookingsCount} Bk · {plan.summary.skippedExistingPaymentsCount} Pay
                      </div>
                      <div className="text-[10px] text-slate-500">0 perubahan data lama</div>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                      <div className="text-[11px] font-bold text-blue-700">
                        History Payment Baru
                      </div>
                      <div className="mt-0.5 text-lg font-black tabular-nums text-blue-900">
                        +{plan.summary.newPaymentsCount}
                      </div>
                      <div className="text-[10px] text-blue-700">
                        {plan.summary.adjustmentsCount} penyesuaian otomatis
                      </div>
                    </div>
                    <div
                      className={`rounded-xl border p-3 ${
                        plan.reportReconciliation.isBalanced && plan.errors.length === 0
                          ? "border-emerald-300 bg-emerald-50"
                          : "border-rose-300 bg-rose-50"
                      }`}
                    >
                      <div className="text-[11px] font-bold text-slate-700">
                        Verifikasi Report Akhir
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-sm font-black">
                        {plan.reportReconciliation.isBalanced && plan.errors.length === 0 ? (
                          <>
                            <CheckCircle2 size={16} className="text-emerald-600" />
                            <span className="text-emerald-800">COCOK (Selisih Rp 0)</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={16} className="text-rose-600" />
                            <span className="text-rose-800">
                              {plan.errors.length > 0
                                ? `${plan.errors.length} Kendala`
                                : `Selisih ${fmtIdr(plan.reportReconciliation.cashEquationDiscrepancyIdr)}`}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-600">
                        Persamaan Kas = Pay In - Pay Out
                      </div>
                    </div>
                  </div>

                  {/* ACTIVATED POST-SCAN FOLLOW-UP COMMAND BAR */}
                  {!commitSuccess && (
                    <div className="rounded-xl border-2 border-[#002B8F]/20 bg-[#ECEEF2] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-black text-[#002B8F]">
                            Perintah Lanjutan Terhadap File yang Di-Upload
                          </div>
                          <p className="text-[11px] text-slate-600">
                            File selesai dibaca ({plan.bookingActions.length} baris booking &amp;{" "}
                            {plan.paymentActions.length} baris payment). Pilih tindakan lanjutan di bawah:
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#FFFFFF] px-2.5 py-1 text-[10px] font-extrabold text-[#002B8F] border border-[#E2E6ED]">
                          <FileCheck2 size={12} className="text-emerald-600" />
                          <span>Scan Selesai · Siap Diproses</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {/* Primary: Commit All */}
                        <button
                          type="button"
                          disabled={!canCommitAll || previewBusy || commitBusy !== null}
                          onClick={() => void handleCommitImport("all")}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#E04E00] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {commitBusy === "all" ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          <span>
                            Terapkan Semua Data Baru (+{plan.summary.newBookingsCount} Bk, +
                            {plan.summary.newPaymentsCount} Pay)
                          </span>
                        </button>

                        {/* Conditional: Commit Valid Only when some rows are blocked */}
                        {canCommitValidOnly && (
                          <button
                            type="button"
                            disabled={previewBusy || commitBusy !== null}
                            onClick={() => void handleCommitImport("valid-only")}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#0D47C9] disabled:opacity-50"
                          >
                            {commitBusy === "valid-only" ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <ShieldCheck size={14} />
                            )}
                            <span>
                              Terapkan Baris Valid Saja (Lewati {plan.errors.length} Kendala)
                            </span>
                          </button>
                        )}

                        {/* Bookings Only */}
                        {canCommitBookingsOnly && (
                          <button
                            type="button"
                            disabled={previewBusy || commitBusy !== null}
                            onClick={() => void handleCommitImport("bookings-only")}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-extrabold text-blue-900 transition hover:bg-blue-100 disabled:opacity-50"
                          >
                            {commitBusy === "bookings-only" ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <FileSpreadsheet size={14} />
                            )}
                            <span>
                              Simpan Booking Baru Saja (+{plan.summary.newBookingsCount})
                            </span>
                          </button>
                        )}

                        {/* Download Scanned Audit CSV */}
                        <button
                          type="button"
                          onClick={handleDownloadScanAudit}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
                        >
                          <Download size={13} />
                          <span>Download Hasil Scan (.csv)</span>
                        </button>

                        {/* Full Auto Reconcile Re-scan */}
                        {(!autoCreateParties || !autoReconcileRounding || !capToRemaining || plan.errors.length > 0) && (
                          <button
                            type="button"
                            disabled={previewBusy || commitBusy !== null}
                            onClick={() => void handleEnableFullAutoAndRescan()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                          >
                            <Sparkles size={13} />
                            <span>Auto-Sesuaikan Penuh &amp; Scan Ulang</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Warnings & Errors */}
                  {(plan.errors.length > 0 || plan.warnings.length > 0) && (
                    <div className="space-y-2">
                      {plan.errors.map((e, i) => (
                        <div
                          key={`err-${i}`}
                          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                        >
                          <AlertCircle size={14} className="mt-0.5 shrink-0 text-rose-600" />
                          <span>{e}</span>
                        </div>
                      ))}
                      {plan.warnings.map((w, i) => (
                        <div
                          key={`warn-${i}`}
                          className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
                        >
                          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Before / Delta / After Report Reconciliation Table */}
                  <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                      <span className="text-xs font-black text-slate-800">
                        Simulasi Rekonsiliasi Laporan Keuangan (Sebelum → Tambahan → Hasil Akhir)
                      </span>
                      <span className="text-[11px] font-bold text-emerald-700 whitespace-nowrap tabular-nums">
                        Selisih Persamaan Kas:{" "}
                        {fmtIdr(plan.reportReconciliation.cashEquationDiscrepancyIdr)}
                      </span>
                    </div>
                    <div className="overflow-x-auto rounded-b-xl">
                      <table className="w-full min-w-[680px] text-xs">
                        <thead className="bg-slate-50/70 text-[11px] font-bold text-slate-500">
                          <tr>
                            <th className="whitespace-nowrap px-4 py-2 text-left">Indikator Laporan</th>
                            <th className="whitespace-nowrap px-4 py-2 text-right">Kondisi Sebelum (Utuh)</th>
                            <th className="whitespace-nowrap px-4 py-2 text-right">Tambahan Baru</th>
                            <th className="whitespace-nowrap px-4 py-2 text-right">Hasil Report Akhir</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          <tr>
                            <td className="px-4 py-2 font-semibold text-slate-700">
                              Total Aset Kas &amp; Bank (IDR)
                            </td>
                            <td className="px-4 py-2 text-right text-slate-600">
                              {fmtIdr(plan.reportReconciliation.before.totalCashAssetsIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-blue-700">
                              {fmtDeltaIdr(plan.reportReconciliation.delta.cashAssetsDeltaIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-black text-slate-900">
                              {fmtIdr(plan.reportReconciliation.after.totalCashAssetsIdr)}
                            </td>
                          </tr>
                          <tr>
                            <td className="px-4 py-2 font-semibold text-slate-700">
                              Total Pay In Masuk (IDR)
                            </td>
                            <td className="px-4 py-2 text-right text-slate-600">
                              {fmtIdr(plan.reportReconciliation.before.totalPayInIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-emerald-700">
                              {fmtDeltaIdr(plan.reportReconciliation.delta.payInIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-black text-slate-900">
                              {fmtIdr(plan.reportReconciliation.after.totalPayInIdr)}
                            </td>
                          </tr>
                          <tr>
                            <td className="px-4 py-2 font-semibold text-slate-700">
                              Total Pay Out Vendor (IDR)
                            </td>
                            <td className="px-4 py-2 text-right text-slate-600">
                              {fmtIdr(plan.reportReconciliation.before.totalPayOutIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-amber-700">
                              {fmtDeltaIdr(plan.reportReconciliation.delta.payOutIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-black text-slate-900">
                              {fmtIdr(plan.reportReconciliation.after.totalPayOutIdr)}
                            </td>
                          </tr>
                          <tr>
                            <td className="px-4 py-2 font-semibold text-slate-700">
                              Laba Bersih Arus Kas (IDR)
                            </td>
                            <td className="px-4 py-2 text-right text-slate-600">
                              {fmtIdr(plan.reportReconciliation.before.netCashflowProfitIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-blue-700">
                              {fmtDeltaIdr(plan.reportReconciliation.delta.netProfitIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-black text-slate-900">
                              {fmtIdr(plan.reportReconciliation.after.netCashflowProfitIdr)}
                            </td>
                          </tr>
                          <tr>
                            <td className="px-4 py-2 font-semibold text-slate-700">
                              Sisa Piutang Agen Aktif (IDR)
                            </td>
                            <td className="px-4 py-2 text-right text-slate-600">
                              {fmtIdr(plan.reportReconciliation.before.totalClientReceivableIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-slate-700">
                              {fmtDeltaIdr(plan.reportReconciliation.delta.receivableDeltaIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-black text-slate-900">
                              {fmtIdr(plan.reportReconciliation.after.totalClientReceivableIdr)}
                            </td>
                          </tr>
                          <tr>
                            <td className="px-4 py-2 font-semibold text-slate-700">
                              Sisa Hutang Vendor Aktif (IDR)
                            </td>
                            <td className="px-4 py-2 text-right text-slate-600">
                              {fmtIdr(plan.reportReconciliation.before.totalVendorPayableIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-bold text-slate-700">
                              {fmtDeltaIdr(plan.reportReconciliation.delta.payableDeltaIdr)}
                            </td>
                            <td className="px-4 py-2 text-right font-black text-slate-900">
                              {fmtIdr(plan.reportReconciliation.after.totalVendorPayableIdr)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Row Status Filter Bar */}
                  {(plan.bookingActions.length > 0 || plan.paymentActions.length > 0) && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
                        <Filter size={13} />
                        <span>Filter Baris Hasil Scan:</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            ["ALL", "Semua Baris"],
                            ["NEW", "Masuk Baru"],
                            ["ADJUSTED", "Auto-Penyesuaian"],
                            ["SKIPPED", "Dilewati (Utuh)"],
                            ["ERROR", "Kendala"],
                          ] as Array<[RowFilter, string]>
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setRowFilter(key)}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                              rowFilter === key
                                ? "bg-[#16325c] text-white"
                                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Bookings Preview Table */}
                  {plan.bookingActions.length > 0 && (
                    <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white">
                      <div className="rounded-t-xl border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-black text-slate-800">
                        Hasil Scanning Booking ({filteredBookings.length} dari {plan.bookingActions.length} Baris)
                      </div>
                      <div className="max-h-72 overflow-auto rounded-b-xl">
                        <table className="w-full min-w-[820px] text-xs">
                          <thead className="sticky top-0 bg-slate-50 text-[11px] font-bold text-slate-500">
                            <tr>
                              <th className="whitespace-nowrap px-3 py-2 text-left">Baris</th>
                              <th className="whitespace-nowrap px-3 py-2 text-left">Reference</th>
                              <th className="whitespace-nowrap px-3 py-2 text-left">Rincian Layanan &amp; Komponen</th>
                              <th className="whitespace-nowrap px-3 py-2 text-right">Satuan &amp; Total Sell / HPP</th>
                              <th className="whitespace-nowrap px-3 py-2 text-left">Status Proses</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredBookings.slice(0, 60).map((ba, idx) => {
                              const sp = ba.specProfile;
                              const cleanOrder = sp?.cleanOrderDescription || ba.description;
                              const cleanItem = sp?.cleanItemSummary || ba.serviceSpecSummary;
                              return (
                                <tr key={`${ba.reference}-${idx}`} className="align-top">
                                  <td className="px-3 py-2 text-slate-500">#{ba.rowNumber}</td>
                                  <td className="px-3 py-2 font-bold text-slate-900 whitespace-nowrap">{ba.reference}</td>
                                  <td className="px-3 py-2 min-w-[260px]">
                                    <div className="font-semibold text-slate-800">
                                      {sp?.serviceLabel || ba.service} — {ba.clientName}
                                    </div>
                                    <div className="text-[11px] text-slate-600">
                                      <span className="font-semibold text-slate-500">Order:</span> {cleanOrder}
                                    </div>
                                    {cleanItem && (
                                      <div className="mt-0.5 text-[11px] text-blue-700 font-semibold">
                                        <span className="text-blue-800">Item:</span> {cleanItem}
                                      </div>
                                    )}
                                    {sp && (
                                      <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                                        <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-bold text-slate-700">
                                          Kuantitas: {sp.quantityPrimary}
                                        </span>
                                        {sp.quantityBreakdown && (
                                          <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 font-semibold text-blue-800">
                                            {sp.quantityBreakdown}
                                          </span>
                                        )}
                                        {sp.hotelTotalPax && sp.hotelTotalPax > 0 && (
                                          <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-semibold text-emerald-800">
                                            Peserta: {sp.hotelTotalPax} Pax
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                    <div className="font-bold text-slate-900">
                                      Total Jual: {fmtOrig(ba.sell, ba.clientCurrency)}
                                    </div>
                                    <div className="text-[11px] text-amber-800 font-semibold">
                                      HPP Total: {fmtOrig(ba.hpp, ba.vendorCurrency)}
                                    </div>
                                    {sp && (
                                      <div className="mt-0.5 text-[10px] text-slate-500 space-y-0.5">
                                        <div>
                                          Jual Satuan: {fmtOrig(sp.unitSellRate, sp.sellCurrency)} {sp.unitSellLabel}
                                        </div>
                                        <div>
                                          HPP Satuan: {fmtOrig(sp.unitCostRate, sp.costCurrency)} {sp.unitCostLabel}
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2">
                                    <span
                                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                                        ba.action === "CREATE_NEW"
                                          ? "bg-emerald-100 text-emerald-800"
                                          : ba.action === "SKIP_EXISTING"
                                          ? "bg-slate-100 text-slate-700"
                                          : "bg-rose-100 text-rose-800"
                                      }`}
                                    >
                                      {ba.action === "CREATE_NEW"
                                        ? "TAMBAH BARU"
                                        : ba.action === "SKIP_EXISTING"
                                        ? "LEWATI (UTUH)"
                                        : "KENDALA"}
                                    </span>
                                    {ba.reason && (
                                      <div className="mt-0.5 text-[10px] text-slate-500">
                                        {ba.reason}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                            {filteredBookings.length === 0 && (
                              <tr>
                                <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                                  Tidak ada baris booking pada filter ini.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Payments Preview Table */}
                  {plan.paymentActions.length > 0 && (
                    <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white">
                      <div className="rounded-t-xl border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-black text-slate-800">
                        Hasil Scanning History Pembayaran &amp; Penyesuaian ({filteredPayments.length} dari {plan.paymentActions.length} Baris)
                      </div>
                      <div className="max-h-60 overflow-auto rounded-b-xl">
                        <table className="w-full min-w-[740px] text-xs">
                          <thead className="sticky top-0 bg-slate-50 text-[11px] font-bold text-slate-500">
                            <tr>
                              <th className="whitespace-nowrap px-3 py-2 text-left">Booking Ref</th>
                              <th className="whitespace-nowrap px-3 py-2 text-left">Arah &amp; Termin</th>
                              <th className="whitespace-nowrap px-3 py-2 text-right">Nominal Bayar</th>
                              <th className="whitespace-nowrap px-3 py-2 text-right">Ekuivalen Kontrak</th>
                              <th className="whitespace-nowrap px-3 py-2 text-left">Status &amp; Auto-Penyesuaian</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredPayments.slice(0, 80).map((pa, idx) => (
                              <tr key={`${pa.paymentNumber}-${idx}`}>
                                <td className="px-3 py-2">
                                  <div className="font-bold text-slate-900">{pa.bookingReference}</div>
                                  <div className="text-[10px] text-slate-500">
                                    {pa.paymentNumber} · {pa.transactionDate}
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                                      pa.direction === "in"
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {pa.direction === "in" ? (
                                      <ArrowDownLeft size={11} />
                                    ) : (
                                      <ArrowUpRight size={11} />
                                    )}
                                    {pa.direction === "in" ? "PAY IN" : "PAY OUT"}
                                  </span>
                                  {pa.termin && (
                                    <span className="ml-1.5 text-[11px] font-bold text-slate-600">
                                      T{pa.termin}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">
                                  <div className="font-bold text-slate-900">
                                    {fmtOrig(pa.adjustedAmount, pa.currency)}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {fmtIdr(pa.baseAmountIdr)}
                                  </div>
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">
                                  <div className="font-bold text-slate-800">
                                    {fmtOrig(pa.originAmount, pa.originCurrency)}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    Kurs {pa.originRate.toLocaleString("id-ID")}
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                                      pa.action === "INSERT_NEW"
                                        ? "bg-blue-100 text-blue-800"
                                        : pa.action === "SKIP_EXISTING"
                                        ? "bg-slate-100 text-slate-700"
                                        : "bg-rose-100 text-rose-800"
                                    }`}
                                  >
                                    {pa.action === "INSERT_NEW"
                                      ? "MASUK BARU"
                                      : pa.action === "SKIP_EXISTING"
                                      ? "LEWATI (UTUH)"
                                      : "TERBLOKIR"}
                                  </span>
                                  {pa.adjustments.length > 0 && (
                                    <div className="mt-1 space-y-0.5">
                                      {pa.adjustments.map((adj, aIdx) => (
                                        <div
                                          key={aIdx}
                                          className="text-[10px] font-semibold text-blue-700"
                                        >
                                          • {adj}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  {pa.reason && (
                                    <div className="mt-0.5 text-[10px] text-slate-500">
                                      {pa.reason}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                            {filteredPayments.length === 0 && (
                              <tr>
                                <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                                  Tidak ada baris pembayaran pada filter ini.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E6ED] bg-[#ECEEF2] px-5 py-3.5">
          <div className="text-[11px] text-slate-600">
            Data booking &amp; transaksi eksisting dijamin tidak berubah maupun terhapus.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={commitBusy !== null}
              className="rounded-lg border border-[#CBD2DF] bg-[#FFFFFF] px-4 py-2 text-xs font-bold text-[#002B8F] transition hover:bg-[#F4F4F4]"
            >
              Tutup
            </button>
            {activeTab === "upload" && plan && !commitSuccess && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadScanAudit}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD2DF] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#002B8F] transition hover:bg-[#F4F4F4]"
                >
                  <Download size={13} />
                  <span>Hasil Scan (.csv)</span>
                </button>
                {canCommitValidOnly && (
                  <button
                    type="button"
                    disabled={previewBusy || commitBusy !== null}
                    onClick={() => void handleCommitImport("valid-only")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#0D47C9] disabled:opacity-50"
                  >
                    {commitBusy === "valid-only" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <ShieldCheck size={14} />
                    )}
                    <span>Terapkan Baris Valid Saja</span>
                  </button>
                )}
                <button
                  type="button"
                  data-enter-approve="true"
                  disabled={!canCommitAll || previewBusy || commitBusy !== null}
                  onClick={() => void handleCommitImport("all")}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#E04E00] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {commitBusy === "all" ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                  <span>
                    Terapkan Import (+{plan.summary.newBookingsCount} Booking, +
                    {plan.summary.newPaymentsCount} Payment)
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
