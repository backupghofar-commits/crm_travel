"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  LogIn,
  ScanLine,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import type { User } from "firebase/auth";
import {
  BOOKING_DOC_CATEGORIES,
  MAX_BOOKING_DOC_BYTES,
  deleteBookingDocFromFirebase,
  resolveAllowedMimeType,
  saveJamaahManifestEntriesToFirebase,
  updateBookingDocStatusInFirebase,
  uploadBookingDocToFirebase,
  type BookingDocCategory,
  type BookingDocumentRef,
  type JamaahManifestEntry,
} from "@/lib/firebase";
import {
  CATEGORY_DISPLAY_LABELS,
  evaluateBookingDocCompliance,
  type PostgresDocumentSummary,
} from "@/lib/doc-alerts";
import {
  scanMasterFileForManifest,
  type ManifestScanResult,
  type ScannedJamaahCandidate,
} from "@/lib/manifest-scanner";
import { AnimatedAlertPanel } from "@/components/motion-primitives";

interface BookingDocUploadProps {
  booking: {
    id: number;
    reference: string;
    service: string;
    description: string;
    clientId: number | null;
    invoiceDate: string;
    status: string;
    serviceDetails?: string | null;
  };
  firebaseUser: User | null;
  firebaseDocs: BookingDocumentRef[];
  jamaahManifests?: JamaahManifestEntry[];
  pgDocs?: PostgresDocumentSummary[];
  onSignIn: () => Promise<void> | void;
  onToast?: (msg: string) => void;
  onOpenStorageVault?: (bookingId: number) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BookingDocUpload({
  booking,
  firebaseUser,
  firebaseDocs,
  jamaahManifests = [],
  pgDocs = [],
  onSignIn,
  onToast,
  onOpenStorageVault,
}: BookingDocUploadProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState<BookingDocCategory>("PASSPORT");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [autoScan, setAutoScan] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ManifestScanResult | null>(null);
  const [scannedEntries, setScannedEntries] = useState<ScannedJamaahCandidate[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const bookingFirebaseDocs = useMemo(
    () => firebaseDocs.filter((d) => Number(d.bookingId) === Number(booking.id)),
    [firebaseDocs, booking.id]
  );

  const bookingManifests = useMemo(
    () => jamaahManifests.filter((m) => Number(m.bookingId) === Number(booking.id)),
    [jamaahManifests, booking.id]
  );

  const compliance = useMemo(
    () =>
      evaluateBookingDocCompliance({
        booking,
        firebaseDocs,
        pgDocs,
      }),
    [booking, firebaseDocs, pgDocs]
  );

  const isVerifiedUser = Boolean(firebaseUser && firebaseUser.emailVerified);

  const runScan = async (file: File, cat: BookingDocCategory) => {
    setScanning(true);
    setErrorMsg(null);
    try {
      const res = await scanMasterFileForManifest(file, cat);
      setScanResult(res);
      setScannedEntries(res.entries);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memindai dokumen untuk manifestasi data jamaah."
      );
      setScanResult(null);
      setScannedEntries([]);
    } finally {
      setScanning(false);
    }
  };

  const validateAndStageFile = (file: File | null | undefined) => {
    setErrorMsg(null);
    if (!file) return;
    const mime = resolveAllowedMimeType(file);
    if (!mime) {
      setErrorMsg(
        "Format file harus XLSX, XLS, CSV, PDF (scan dokumen), PNG, JPG, atau WEBP."
      );
      return;
    }
    if (file.size < 1 || file.size > MAX_BOOKING_DOC_BYTES) {
      setErrorMsg("Ukuran file maksimal 15 MB dan tidak boleh kosong.");
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      const base = file.name.replace(/\.[^/.]+$/, "");
      setTitle(base.slice(0, 120));
    }
    setScanResult(null);
    setScannedEntries([]);
    if (autoScan) {
      void runScan(file, category);
    }
  };

  const handleUpload = async () => {
    if (!isVerifiedUser || !firebaseUser) {
      setErrorMsg("Masuk dengan akun Google terverifikasi untuk mengunggah dokumen.");
      return;
    }
    if (!selectedFile) {
      setErrorMsg("Pilih file master (.xlsx, .csv, .pdf, atau gambar) terlebih dahulu.");
      return;
    }
    setUploading(true);
    setProgress(0);
    setErrorMsg(null);
    try {
      const cleanEntries = scannedEntries.filter(
        (e) => String(e.fullName || "").trim().length > 0
      );
      const uploadedDoc = await uploadBookingDocToFirebase({
        bookingId: booking.id,
        bookingReference: booking.reference,
        docCategory: category,
        title: title.trim() || selectedFile.name,
        notes: notes.trim() || undefined,
        scanStatus: cleanEntries.length > 0 ? "SCANNED" : "NONE",
        scannedCount: cleanEntries.length,
        file: selectedFile,
        user: firebaseUser,
        onProgress: setProgress,
      });

      if (cleanEntries.length > 0) {
        await saveJamaahManifestEntriesToFirebase({
          bookingId: booking.id,
          bookingReference: booking.reference,
          sourceDocId: uploadedDoc.id,
          sourceCategory: category,
          sourceFileName: uploadedDoc.fileName,
          entries: cleanEntries.map((row) => ({
            ...row,
            verificationStatus: "PENDING",
          })),
          user: firebaseUser,
        });
      }

      setSelectedFile(null);
      setTitle("");
      setNotes("");
      setScanResult(null);
      setScannedEntries([]);
      setProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onToast?.(
        cleanEntries.length > 0
          ? `${CATEGORY_DISPLAY_LABELS[category]} & ${cleanEntries.length} Manifestasi Data Jamaah tersimpan.`
          : `Dokumen ${CATEGORY_DISPLAY_LABELS[category]} tersimpan ke Ruang Penyimpanan.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengunggah dokumen.");
    } finally {
      setUploading(false);
    }
  };

  const handleToggleVerified = async (docItem: BookingDocumentRef) => {
    setBusyDocId(docItem.id);
    setErrorMsg(null);
    try {
      const nextStatus = docItem.status === "VERIFIED" ? "ACTIVE" : "VERIFIED";
      await updateBookingDocStatusInFirebase(docItem.id, nextStatus);
      onToast?.(
        nextStatus === "VERIFIED"
          ? "Dokumen ditandai Terverifikasi."
          : "Status dokumen dikembalikan ke Aktif."
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memperbarui status dokumen.");
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDelete = async (docItem: BookingDocumentRef) => {
    setBusyDocId(docItem.id);
    setErrorMsg(null);
    try {
      await deleteBookingDocFromFirebase(docItem);
      onToast?.(`Referensi ${docItem.fileName} dihapus.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menghapus referensi dokumen.");
    } finally {
      setBusyDocId(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <Upload size={15} className="text-[#0D47C9]" />
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
              Master Upload Dokumen &amp; Scan Manifest Jamaah (Ruang Penyimpanan Firebase)
            </h4>
            <p className="text-[11px] text-slate-500">
              Unggah Passport Copy, Visa, atau Voucher / SPJ (XLSX, CSV, PDF scan dokumen asli, JPG/PNG ≤ 15 MB) untuk {booking.reference}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {onOpenStorageVault && (
            <button
              type="button"
              onClick={() => onOpenStorageVault(booking.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-[#002B8F] hover:bg-slate-100"
            >
              <FolderOpen size={12} />
              <span>Buka Ruang Penyimpanan</span>
            </button>
          )}
          <div className="text-[11px] font-semibold flex items-center gap-1.5">
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                compliance.severity === "OK"
                  ? "bg-emerald-600"
                  : compliance.severity === "CRITICAL"
                  ? "bg-red-600"
                  : "bg-amber-500"
              }`}
            />
            <span
              className={
                compliance.severity === "OK"
                  ? "text-emerald-700"
                  : compliance.severity === "CRITICAL"
                  ? "text-red-700"
                  : "text-amber-700"
              }
            >
              {compliance.severity === "OK"
                ? "Dokumen Kritis Lengkap"
                : `Kurang: ${compliance.missingLabels.join(", ")}`}
            </span>
          </div>
        </div>
      </div>

      {/* Required document checklist */}
      {compliance.requiredCategories.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-slate-600">Syarat Status {compliance.status}:</span>
            {compliance.requiredCategories.map((cat) => {
              const fulfilled = compliance.presentCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    if (!fulfilled) {
                      setCategory(cat);
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`inline-flex items-center gap-1 font-semibold transition ${
                    fulfilled
                      ? "text-emerald-700 cursor-default"
                      : "text-red-700 hover:underline cursor-pointer"
                  }`}
                >
                  {fulfilled ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                  <span>{CATEGORY_DISPLAY_LABELS[cat]}</span>
                </button>
              );
            })}
          </div>
          {bookingManifests.length > 0 && (
            <span className="inline-flex items-center gap-1 font-bold text-[#002B8F]">
              <Users size={12} className="text-[#E04E00]" />
              <span>{bookingManifests.length} Data Jamaah Termuat</span>
            </span>
          )}
        </div>
      )}

      {/* Firebase Auth Gate or Upload Zone */}
      {!isVerifiedUser ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
          <div>
            <strong className="text-slate-900 block">
              Masuk Google Diperlukan untuk Sinkronisasi Dokumen Firebase
            </strong>
            <span className="text-[11px] text-slate-600">
              {firebaseUser && !firebaseUser.emailVerified
                ? "Akun Google Anda belum terverifikasi email."
                : "Autentikasi Google menjaga akses file lampiran Passport, Visa & Manifestasi Jamaah tetap aman."}
            </span>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={async () => {
              setSigningIn(true);
              try {
                await onSignIn();
              } finally {
                setSigningIn(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0D47C9] disabled:opacity-60"
          >
            {signingIn ? <Loader2 size={13} className="animate-spin" /> : <LogIn size={13} />}
            <span>Masuk dengan Google</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                Kategori Dokumen
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const next = e.target.value as BookingDocCategory;
                  setCategory(next);
                  if (selectedFile && autoScan) void runScan(selectedFile, next);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#002B8F] focus:outline-none"
              >
                {BOOKING_DOC_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                Judul / Batch Jamaah
              </label>
              <input
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`Misal: ${CATEGORY_DISPLAY_LABELS[category]} Group`}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#002B8F] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                Catatan (Opsional)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="No. paspor / SPJ / keterangan"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#002B8F] focus:outline-none"
                />
                <label className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[#002B8F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoScan}
                    onChange={(e) => setAutoScan(e.target.checked)}
                    className="accent-[#FF5A00]"
                  />
                  <span>Auto Scan</span>
                </label>
              </div>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              validateAndStageFile(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 text-xs transition ${
              dragging
                ? "border-[#FF5A00] bg-[#FFF2EA]"
                : "border-[#CBD2DF] bg-[#F4F4F4] hover:border-[#FF5A00]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => validateAndStageFile(e.target.files?.[0])}
            />
            <div className="min-w-0 flex-1">
              {selectedFile ? (
                <div className="flex flex-wrap items-center gap-2 text-[#002B8F] font-semibold">
                  <FileCheck2 size={15} className="text-emerald-600 shrink-0" />
                  <span className="truncate max-w-[260px]">{selectedFile.name}</span>
                  <span className="font-mono text-[10.5px] text-slate-500 shrink-0">
                    ({formatBytes(selectedFile.size)})
                  </span>
                  {scanning && (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                      <Loader2 size={12} className="animate-spin" />
                      Scanning...
                    </span>
                  )}
                  {!scanning && scanResult && (
                    <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      {scannedEntries.length} Jamaah Terpindai
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-slate-600">
                  Seret file XLSX / CSV / PDF (scan dokumen asli) / gambar ke sini, atau{" "}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-bold text-[#E04E00] underline"
                  >
                    pilih file dari perangkat
                  </button>
                  <span className="text-slate-400"> · Maks 15 MB</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {selectedFile && !scanning && (
                <button
                  type="button"
                  onClick={() => void runScan(selectedFile, category)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#CBD2DF] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-semibold text-[#002B8F] hover:bg-[#ECEEF2]"
                >
                  <ScanLine size={12} />
                  <span>Scan</span>
                </button>
              )}
              {selectedFile && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg border border-[#CBD2DF] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-semibold text-[#002B8F] hover:bg-[#ECEEF2]"
                >
                  Ganti File
                </button>
              )}
              <button
                type="button"
                disabled={uploading || scanning || !selectedFile}
                onClick={handleUpload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#E04E00] disabled:opacity-50"
              >
                {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                <span>
                  {uploading
                    ? `Mengunggah ${progress}%`
                    : scannedEntries.length > 0
                    ? `Simpan (+${scannedEntries.length} Jamaah)`
                    : "Upload ke Firebase"}
                </span>
              </button>
            </div>
          </div>

          {uploading && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E6ED]">
              <div
                className="h-full bg-[#FF5A00] transition-all duration-150"
                style={{ width: `${Math.max(8, progress)}%` }}
              />
            </div>
          )}

          {/* Compact Scanned Preview */}
          {selectedFile && !scanning && scannedEntries.length > 0 && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5 text-[11px] space-y-1.5">
              <div className="font-bold text-emerald-900 flex items-center justify-between">
                <span>
                  Preview Manifestasi Data Jamaah ({scannedEntries.length} Baris siap disimpan):
                </span>
                <span className="font-mono text-[10px] text-emerald-700">
                  Booking {booking.reference}
                </span>
              </div>
              <div className="max-h-36 min-w-0 max-w-full overflow-auto rounded border border-emerald-200 bg-white">
                <table className="w-full min-w-[540px] text-left border-collapse text-[10.5px]">
                  <thead className="sticky top-0 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="whitespace-nowrap px-2 py-1 border-b">#</th>
                      <th className="whitespace-nowrap px-2 py-1 border-b">Nama Jamaah</th>
                      <th className="whitespace-nowrap px-2 py-1 border-b">No. Paspor</th>
                      <th className="whitespace-nowrap px-2 py-1 border-b">No. Visa</th>
                      <th className="whitespace-nowrap px-2 py-1 border-b">Voucher / SPJ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scannedEntries.slice(0, 12).map((row, idx) => (
                      <tr key={`bscan-${idx}`} className="border-b border-slate-100">
                        <td className="px-2 py-1 text-slate-400">{idx + 1}</td>
                        <td className="px-2 py-1 font-semibold text-slate-800">{row.fullName}</td>
                        <td className="px-2 py-1 font-mono">{row.passportNumber || "—"}</td>
                        <td className="px-2 py-1 font-mono">{row.visaNumber || "—"}</td>
                        <td className="px-2 py-1 font-mono">{row.voucherCode || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <AnimatedAlertPanel show={Boolean(errorMsg)}>
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
          {errorMsg}
        </div>
      </AnimatedAlertPanel>

      {/* Existing Firebase Document References */}
      <div className="space-y-1.5">
        <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
          File Terlampir di Ruang Penyimpanan Firebase ({bookingFirebaseDocs.length})
        </div>
        {bookingFirebaseDocs.length > 0 ? (
          bookingFirebaseDocs.map((docItem) => {
            const lowerName = String(docItem.fileName || "").toLowerCase();
            const isSpreadsheet =
              docItem.mimeType.includes("spreadsheet") ||
              docItem.mimeType.includes("excel") ||
              docItem.mimeType === "text/csv" ||
              lowerName.endsWith(".xlsx") ||
              lowerName.endsWith(".xls") ||
              lowerName.endsWith(".csv");
            const isPdf = docItem.mimeType === "application/pdf";
            const isVerified = docItem.status === "VERIFIED";
            const busy = busyDocId === docItem.id;
            return (
              <div
                key={docItem.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {isSpreadsheet ? (
                    <FileSpreadsheet size={15} className="text-emerald-600 shrink-0" />
                  ) : isPdf ? (
                    <FileText size={15} className="text-red-600 shrink-0" />
                  ) : (
                    <FileImage size={15} className="text-sky-600 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{docItem.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {CATEGORY_DISPLAY_LABELS[docItem.docCategory]} · {docItem.fileName} ·{" "}
                      <span className="font-mono">{formatBytes(docItem.fileSize)}</span>
                      {typeof docItem.scannedCount === "number" && docItem.scannedCount > 0 && (
                        <> · <span className="font-bold text-[#002B8F]">{docItem.scannedCount} Jamaah</span></>
                      )}
                      {" · "}
                      <span className={isVerified ? "font-bold text-emerald-700" : "text-slate-600"}>
                        {isVerified ? "Terverifikasi" : "Aktif"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleVerified(docItem)}
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition disabled:opacity-50 cursor-pointer ${
                      isVerified
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                    title={isVerified ? "Batalkan status terverifikasi" : "Tandai dokumen sudah diperiksa"}
                    aria-label={isVerified ? `Batalkan verifikasi ${docItem.fileName}` : `Verifikasi ${docItem.fileName}`}
                  >
                    {isVerified ? <ShieldCheck size={13} /> : <Check size={13} />}
                  </button>

                  <a
                    href={docItem.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={`Buka ${docItem.fileName}`}
                    aria-label={`Buka ${docItem.fileName}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-[#002B8F] transition hover:bg-blue-50"
                  >
                    <ExternalLink size={13} />
                  </a>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDelete(docItem)}
                    title={`Hapus ${docItem.fileName}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-red-200 bg-white text-red-600 transition hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                    aria-label={`Hapus ${docItem.fileName}`}
                  >
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <p className="text-[11px] text-slate-500">
            Belum ada file dokumen yang diunggah ke Firebase untuk booking ini.
          </p>
        )}
      </div>
    </div>
  );
}
