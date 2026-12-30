"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  ScanLine,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import {
  HOTEL_AGREEMENT_STATUS_OPTIONS,
  extractHotelAgreementFromDetails,
  getHotelAgreementBadgeClasses,
  parseHotelAgreementText,
  type HotelAgreementInfo,
  type HotelAgreementStatus,
} from "@/lib/hotel-agreement";
import { parseServiceDetails, type Booking } from "@/components/booking-helpers";

export function HotelAgreementModal({
  booking,
  onClose,
  onSaved,
  onToast,
}: {
  booking: Booking;
  onClose: () => void;
  onSaved: (updated: HotelAgreementInfo) => void;
  onToast: (msg: string) => void;
}) {
  const existing = useMemo(
    () => extractHotelAgreementFromDetails(booking.serviceDetails),
    [booking.serviceDetails]
  );
  const serviceDetails = useMemo(() => parseServiceDetails(booking), [booking]);

  const [status, setStatus] = useState<HotelAgreementStatus>(
    existing?.status || "Unconfirmed"
  );
  const [agreementNo, setAgreementNo] = useState(existing?.agreementNo || "");
  const [syarikahName, setSyarikahName] = useState(existing?.syarikahName || "");
  const [syarikahLicenseNo, setSyarikahLicenseNo] = useState(
    existing?.syarikahLicenseNo || ""
  );
  const [syarikahContact, setSyarikahContact] = useState(
    existing?.syarikahContact || ""
  );
  const [hotelName, setHotelName] = useState(
    existing?.hotelName || serviceDetails?.hotelName || ""
  );
  const [validFrom, setValidFrom] = useState(
    existing?.validFrom || serviceDetails?.startDate || ""
  );
  const [validUntil, setValidUntil] = useState(
    existing?.validUntil || serviceDetails?.endDate || ""
  );
  const [notes, setNotes] = useState(existing?.notes || "");
  const [sourceFileName, setSourceFileName] = useState(existing?.sourceFileName || "");
  const [extractionMethod, setExtractionMethod] = useState<"manual" | "ocr" | "text" | "ai">(
    existing?.extractionMethod || "manual"
  );

  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [scanSummary, setScanSummary] = useState("");
  const [rawPreview, setRawPreview] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const applyAutoFill = (
    fields: Partial<HotelAgreementInfo>,
    method: "manual" | "ocr" | "text" | "ai",
    fileName: string
  ) => {
    const filled: string[] = [];
    if (fields.status) {
      setStatus(fields.status);
      filled.push(`Status (${fields.status})`);
    }
    if (fields.agreementNo) {
      setAgreementNo(fields.agreementNo);
      filled.push("No. Agreement");
    }
    if (fields.syarikahName) {
      setSyarikahName(fields.syarikahName);
      filled.push("Syarikah");
    }
    if (fields.syarikahLicenseNo) {
      setSyarikahLicenseNo(fields.syarikahLicenseNo);
      filled.push("No. Lisensi");
    }
    if (fields.syarikahContact) {
      setSyarikahContact(fields.syarikahContact);
      filled.push("Kontak");
    }
    if (fields.hotelName) {
      setHotelName(fields.hotelName);
      filled.push("Nama Hotel");
    }
    if (fields.validFrom) {
      setValidFrom(fields.validFrom);
      filled.push("Valid From");
    }
    if (fields.validUntil) {
      setValidUntil(fields.validUntil);
      filled.push("Valid Until");
    }
    if (fields.notes && !notes.trim()) {
      setNotes(fields.notes);
    }
    setSourceFileName(fileName);
    setExtractionMethod(method);
    setScanSummary(
      filled.length > 0
        ? `Auto-fill berhasil (${method.toUpperCase()}): ${filled.join(", ")}. Silakan periksa sebelum menyimpan.`
        : `File "${fileName}" dipindai, namun field spesifik belum terdeteksi otomatis. Silakan lengkapi manual.`
    );
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setError("Ukuran file melebihi batas maksimum 6 MB.");
      return;
    }
    setError("");
    setScanSummary("");
    setRawPreview("");
    setScanning(true);

    try {
      const lowerName = file.name.toLowerCase();
      const isTextLike =
        file.type.startsWith("text/") ||
        lowerName.endsWith(".txt") ||
        lowerName.endsWith(".csv") ||
        lowerName.endsWith(".json");

      if (isTextLike) {
        const text = await file.text();
        setRawPreview(text.slice(0, 1000));
        const localFields = parseHotelAgreementText(text, file.name);
        applyAutoFill(localFields, "text", file.name);
        onToast(`File "${file.name}" berhasil dibaca & auto-filled.`);
        return;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Gagal membaca file."));
        reader.readAsDataURL(file);
      });

      const res = await apiFetch(`/api/bookings/${booking.id}/hotel-agreement/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          dataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Gagal memindai dokumen agreement hotel.");
      }
      if (json.rawTextPreview) {
        setRawPreview(String(json.rawTextPreview));
      }
      applyAutoFill(
        (json.fields || {}) as Partial<HotelAgreementInfo>,
        (json.extractionMethod || "ocr") as "ocr" | "text" | "ai",
        file.name
      );
      onToast(`Dokumen "${file.name}" selesai dipindai & auto-filled.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memindai dokumen.");
    } finally {
      setScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const payload = {
        status,
        agreementNo: agreementNo.trim(),
        syarikahName: syarikahName.trim(),
        syarikahLicenseNo: syarikahLicenseNo.trim(),
        syarikahContact: syarikahContact.trim(),
        hotelName: hotelName.trim(),
        validFrom: validFrom.trim(),
        validUntil: validUntil.trim(),
        notes: notes.trim(),
        sourceFileName,
        extractionMethod,
      };
      const res = await apiFetch(`/api/bookings/${booking.id}/hotel-agreement`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Gagal menyimpan status agreement hotel.");
      }
      const saved = (json.hotelAgreement || payload) as HotelAgreementInfo;
      onToast(
        `Status agreement hotel ${booking.reference} disimpan: ${saved.status}${
          saved.agreementNo ? ` (${saved.agreementNo})` : ""
        }.`
      );
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan data.");
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#002B8F] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Status Approval Agreement Hotel ${booking.reference}`}
    >
      <div className="flex max-h-[92vh] w-full max-w-[760px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#0F1E36]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-[#0F172A] px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded bg-[#F97316] px-2 py-0.5 text-[10px] font-extrabold tracking-wider uppercase">
                <ShieldCheck size={11} /> Hotel Agreement Status
              </span>
              <span className="font-mono text-xs font-bold text-slate-200">
                {booking.reference}
              </span>
            </div>
            <h2 className="mt-1 truncate text-base font-black">
              Pengajuan Approval Agreement Hotel
            </h2>
            <p className="text-[11px] text-slate-300">
              {serviceDetails?.hotelName || booking.description || "Booking Hotel"} · Input manual atau scan/import file untuk auto-fill.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:bg-white/20"
            aria-label="Tutup modal status agreement"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Current Status Indicator + Scan Import Zone */}
          <div className="rounded-xl border border-dashed border-blue-300 bg-blue-50/50 p-3.5 dark:border-blue-700/60 dark:bg-blue-950/25">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F172A] dark:text-slate-100">
                  <ScanLine size={14} className="text-[#F97316]" />
                  <span>Scan / Import File Agreement (Auto-Fill)</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                  Unggah PDF, gambar (PNG/JPG), atau TXT/CSV/JSON. Sistem akan mengekstrak status, nomor agreement, dan detail syarikah otomatis.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.json,application/pdf,image/png,image/jpeg,text/plain,text/csv,application/json"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#1e293b] disabled:opacity-60 dark:bg-[#F97316] dark:hover:bg-[#ea580c]"
                >
                  {scanning ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Memindai...</span>
                    </>
                  ) : (
                    <>
                      <Upload size={13} />
                      <span>Upload &amp; Auto-Fill</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            {sourceFileName && (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <FileText size={11} className="text-[#002B8F] dark:text-orange-300" />
                <span>File sumber: {sourceFileName}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-bold uppercase dark:bg-slate-700">
                  {extractionMethod}
                </span>
              </div>
            )}
            {scanSummary && (
              <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                {scanSummary}
              </div>
            )}
            {rawPreview && (
              <details className="mt-2">
                <summary className="cursor-pointer text-[10.5px] font-bold text-[#002B8F] dark:text-orange-300">
                  Lihat cuplikan teks hasil scan
                </summary>
                <pre className="mt-1 max-h-28 overflow-auto rounded border border-slate-200 bg-white p-2 text-[10px] whitespace-pre-wrap text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                  {rawPreview}
                </pre>
              </details>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* Status Approval Selector */}
          <div>
            <label className="mb-1.5 block text-[11px] font-extrabold tracking-wide text-slate-700 uppercase dark:text-slate-200">
              Status Agreement Hotel
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {HOTEL_AGREEMENT_STATUS_OPTIONS.map((opt) => {
                const selected = status === opt.value;
                const Icon =
                  opt.value === "Approved"
                    ? CheckCircle2
                    : opt.value === "Declined"
                    ? XCircle
                    : Clock;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setStatus(opt.value);
                      if (extractionMethod !== "ocr" && extractionMethod !== "ai") {
                        setExtractionMethod("manual");
                      }
                    }}
                    className={`flex cursor-pointer flex-col items-start rounded-lg border p-3 text-left transition ${
                      selected
                        ? `${getHotelAgreementBadgeClasses(opt.value)} ring-2 ring-current/25`
                        : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold">
                      <Icon size={14} />
                      <span>{opt.label}</span>
                    </div>
                    <p className="mt-1 text-[10px] leading-snug opacity-85">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Agreement & Syarikah Detail Inputs */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Nomor Agreement / Contract / Tasreh
              </label>
              <input
                type="text"
                value={agreementNo}
                onChange={(e) => setAgreementNo(e.target.value)}
                placeholder="Contoh: AGR-HTL-2026-0092"
                className={`${inputCls} font-mono`}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Nama Hotel
              </label>
              <input
                type="text"
                value={hotelName}
                onChange={(e) => setHotelName(e.target.value)}
                placeholder="Nama properti hotel"
                className={inputCls}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Nama Syarikah / Muassasah
              </label>
              <input
                type="text"
                value={syarikahName}
                onChange={(e) => setSyarikahName(e.target.value)}
                placeholder="Contoh: Al-Haramain Hospitality LLC"
                className={inputCls}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                No. Lisensi / CR / Izin Syarikah
              </label>
              <input
                type="text"
                value={syarikahLicenseNo}
                onChange={(e) => setSyarikahLicenseNo(e.target.value)}
                placeholder="Contoh: CR-4031098212"
                className={`${inputCls} font-mono`}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Kontak Syarikah / PIC (Telepon / Email)
              </label>
              <input
                type="text"
                value={syarikahContact}
                onChange={(e) => setSyarikahContact(e.target.value)}
                placeholder="+966 5x xxx xxxx | reservations@syarikah.com"
                className={inputCls}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Berlaku Dari
              </label>
              <input
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Berlaku Sampai
              </label>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Catatan Approval / Alasan
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan konfirmasi, syarat khusus kamar, atau alasan penolakan..."
                className={inputCls}
              />
            </div>
          </div>

          {existing?.updatedAt && (
            <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
              Terakhir diperbarui:{" "}
              <strong>{new Date(existing.updatedAt).toLocaleString("id-ID")}</strong>
              {existing.submittedBy ? ` oleh ${existing.submittedBy}` : ""}
            </div>
          )}

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <button
              type="button"
              onClick={onClose}
              className="btn btn-outline text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || scanning}
              className="btn btn-primary text-xs"
            >
              {saving ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={14} />
                  <span>Simpan Status Agreement</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
