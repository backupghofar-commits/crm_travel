"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { HhrReconcilePanel } from "@/components/hhr-reconcile-panel";
import { HhrQrImage } from "@/components/hhr-qr-image";
import { apiFetch, getApiBearerToken } from "@/lib/api-auth";
import { AlertCircle, Calculator, Check, CheckCircle2, Edit3, FileSearch, FileText, Image as ImageIcon, Loader2, Plus, QrCode, RefreshCw, Save, ScanLine, ShieldCheck, Sparkles, Trash2, UploadCloud, X } from "lucide-react";

type QrAssetView = {
  id: number;
  page: number | null;
  index: number | null;
  status: "DECODED" | "QR_NOT_FOUND";
  rawPayload: string | null;
  payloadBase64: string | null;
  payloadChecksum: string | null;
  imageUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  verified: boolean | null;
};

type Extraction = {
  sourceDocumentId: number;
  status: "DECODED" | "QR_NOT_FOUND";
  alreadyExtracted: boolean;
  pagesTotal: number | null;
  pagesProcessed: number | null;
  truncated: boolean;
  decodedCount: number;
  notFoundPages: number[];
  assets: QrAssetView[];
};

type QrState = { state: "running" | "done" | "error"; extraction?: Extraction; error?: string };

type OcrField = { value: string | number; raw: string; confidence: number | null; method: string };
type OcrPageView = {
  id: number; page: number; status: "EXTRACTED" | "NO_FIELDS" | "NO_TEXT"; engine: "TEXT_LAYER" | "TESSERACT";
  meanConfidence: number | null; fieldsFound: number; fields: Record<string, OcrField>; warnings: string[]; notes: string[]; rawText: string | null;
};
type OcrExtraction = {
  sourceDocumentId: number; pagesTotal: number; pagesStored: number; remainingPages: number[]; complete: boolean; truncatedPages: boolean;
  status: "EXTRACTED" | "NO_FIELDS" | "NO_TEXT" | "PENDING"; newlyProcessed: number; pages: OcrPageView[];
};
type OcrState = { state: "running" | "done" | "error"; extraction?: OcrExtraction; error?: string };

const OCR_FIELDS: [string, string][] = [
  ["bookingCode", "Booking Code"], ["ticketNumber", "Ticket Number"], ["passengerName", "Passenger Name"], ["passport", "Passport"],
  ["origin", "Origin"], ["destination", "Destination"], ["travelDate", "Travel Date"], ["departure", "Departure"], ["arrival", "Arrival"],
  ["train", "Train"], ["coach", "Coach"], ["seat", "Seat"], ["seatType", "Seat Type"], ["serviceClass", "Class"],
  ["currency", "Currency"], ["price", "Price"], ["vat", "VAT"], ["total", "Total"],
];

type QueueFile = {
  id: string;
  file: File;
  previewUrl: string | null;
  pages: number;
  progress: number;
  status: "queued" | "uploading" | "done" | "error";
  error?: string;
  documentId?: number;
  qr?: QrState;
  ocr?: OcrState;
};

type ImportResult = {
  bookingCode: string;
  created: boolean;
  imported: number;
  documents: { id: number; fileName: string | null; mimeType: string | null; fileSize: number | null; documentType: string; checksum: string | null }[];
  group: { passengers: number; tickets: number; documents: number };
};

const ALLOWED = ["application/pdf", "image/jpeg", "image/png"];
const ACCEPT = ".pdf,.jpg,.jpeg,application/pdf,image/jpeg,image/png";
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 10;

const formatBytes = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[12px] text-slate-800 outline-none transition focus:border-[#FF5A00] focus:ring-2 focus:ring-[#FF5A00]/15";

/** Page count without extra dependencies: images are 1 page, PDFs are counted from page objects. */
async function inspectFile(file: File): Promise<{ pages: number; previewUrl: string | null }> {
  if (file.type.startsWith("image/")) return { pages: 1, previewUrl: URL.createObjectURL(file) };
  try {
    const buffer = await file.arrayBuffer();
    const text = new TextDecoder("latin1").decode(new Uint8Array(buffer));
    const pageObjects = text.match(/\/Type\s*\/Page[^s]/g);
    if (pageObjects?.length) return { pages: pageObjects.length, previewUrl: null };
    const declared = text.match(/\/Count\s+(\d+)/);
    return { pages: declared ? Math.max(1, Number(declared[1])) : 1, previewUrl: null };
  } catch { return { pages: 1, previewUrl: null }; }
}

function QrResult({ qr, onRetry, disabled }: { qr: QrState; onRetry: () => void; disabled: boolean }) {
  if (qr.state === "running") {
    return <div className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-blue-600"><Loader2 size={12} className="animate-spin" /> Mendeteksi & membaca QR…</div>;
  }
  if (qr.state === "error") {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-bold text-red-600">
        <AlertCircle size={12} /> <span>Ekstraksi QR gagal: {qr.error}</span>
        <button type="button" onClick={onRetry} disabled={disabled} className="rounded border border-red-200 bg-white px-1.5 py-0.5 text-red-700 transition hover:bg-red-50 disabled:opacity-50">Coba lagi</button>
      </div>
    );
  }
  const extraction = qr.extraction;
  if (!extraction) return null;
  const decoded = extraction.assets.filter((asset) => asset.status === "DECODED");
  return (
    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[10px]">
        {extraction.status === "DECODED"
          ? <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 font-extrabold text-emerald-700"><QrCode size={11} /> DECODED · {extraction.decodedCount} QR</span>
          : <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-extrabold text-amber-700"><ScanLine size={11} /> QR_NOT_FOUND</span>}
        {extraction.pagesProcessed !== null && <span className="text-slate-400">{extraction.pagesProcessed}/{extraction.pagesTotal} halaman dipindai</span>}
        {extraction.alreadyExtracted && <span className="text-slate-400">· hasil tersimpan sebelumnya</span>}
        {extraction.truncated && <span className="font-bold text-amber-600">· sebagian halaman tidak dipindai (batas halaman/waktu)</span>}
      </div>
      {extraction.status === "QR_NOT_FOUND" && <p className="mt-1.5 text-[10px] text-slate-500">Tidak ada QR yang terdeteksi pada file ini. File asli tetap tersimpan; tidak ada QR yang dibuat atau ditebak.</p>}
      {extraction.status === "DECODED" && extraction.notFoundPages.length > 0 && <p className="mt-1.5 text-[10px] text-amber-700">Halaman tanpa QR: {extraction.notFoundPages.join(", ")}</p>}
      {decoded.length > 0 && (
        <ul className="mt-2 space-y-2">
          {decoded.map((asset) => (
            <li key={asset.id} className="flex gap-3 rounded-md border border-slate-200 bg-white p-2">
              {asset.imageUrl ? (
                <HhrQrImage
                  src={asset.imageUrl}
                  hd
                  dataQrAsset={asset.id}
                  alt={`QR asli halaman ${asset.page}`}
                  width={80}
                  height={80}
                  className="h-20 w-20 shrink-0 rounded border border-slate-200 bg-white p-1"
                  fallback={<div className="grid h-20 w-20 shrink-0 place-items-center rounded border border-slate-200 bg-slate-50 text-[9px] text-slate-400">gagal muat</div>}
                />
              ) : null}
              <div className="min-w-0 flex-1 text-[10px]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500">
                  <strong className="text-slate-700">Halaman {asset.page}{(extraction.assets.filter((a) => a.page === asset.page && a.status === "DECODED").length > 1) ? ` · QR #${asset.index}` : ""}</strong>
                  {asset.imageWidth && <span>{asset.imageWidth}×{asset.imageHeight}px</span>}
                  {asset.verified ? <span className="inline-flex items-center gap-0.5 font-bold text-emerald-600"><ShieldCheck size={11} /> crop terverifikasi</span> : <span className="font-bold text-amber-600">crop belum terverifikasi</span>}
                </div>
                <div className="mt-1 text-[9px] font-bold uppercase tracking-wide text-slate-400">Raw payload (apa adanya, tidak diubah)</div>
                <pre className="mt-0.5 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded bg-slate-50 p-1.5 font-mono text-[10px] leading-snug text-slate-700 select-all">{asset.rawPayload ?? "(payload biner — tersimpan sebagai byte)"}</pre>
                {asset.payloadChecksum && <div className="mt-0.5 font-mono text-[9px] text-slate-400">sha256 {asset.payloadChecksum.slice(0, 16)}…</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function confidenceTone(value: number | null) {
  if (value === null) return "bg-slate-100 text-slate-500";
  if (value >= 85) return "bg-emerald-100 text-emerald-700";
  if (value >= 60) return "bg-amber-100 text-amber-700";
  return "bg-red-100 text-red-700";
}

function OcrManualEditor({
  page,
  onSave,
  onCancel,
}: {
  page: OcrPageView;
  onSave: (fields: Record<string, string | number>) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const [key] of OCR_FIELDS) {
      init[key] = page.fields[key]?.value !== undefined && page.fields[key]?.value !== null ? String(page.fields[key]?.value) : "";
    }
    if (!init.currency) init.currency = "SAR";
    return init;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const updateField = (key: string, val: string) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handlePriceChange = (val: string) => {
    updateField("price", val);
    const num = parseFloat(val.replace(/[^0-9.]/g, ""));
    if (!isNaN(num) && num > 0) {
      const vat = (num * 0.15).toFixed(2);
      const total = (num + parseFloat(vat)).toFixed(2);
      setForm((prev) => ({
        ...prev,
        price: val,
        vat: prev.vat && prev.vat !== "0" && prev.vat !== "" ? prev.vat : vat,
        total: prev.total && prev.total !== "0" && prev.total !== "" ? prev.total : total,
      }));
    }
  };

  const applyVat15 = () => {
    const num = parseFloat(form.price?.replace(/[^0-9.]/g, "") || "0");
    if (!isNaN(num) && num > 0) {
      const vat = (num * 0.15).toFixed(2);
      const total = (num + parseFloat(vat)).toFixed(2);
      setForm((prev) => ({ ...prev, vat, total }));
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(form);
      onCancel();
    } catch (err: any) {
      setError(err?.message || "Gagal menyimpan input manual.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-3 rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#002B8F]">
          <Edit3 size={13} className="text-[#FF5A00]" />
          <span>Input Manual &amp; Koreksi Field OCR — Halaman {page.page}</span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="Tutup editor"
        >
          <X size={14} />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Kolom 1: Identitas Tiket & Penumpang */}
        <div className="rounded-md border border-slate-200 bg-slate-50/60 p-2.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-600 border-b border-slate-200 pb-1 mb-2">
            1. Tiket & Penumpang
          </div>
          <div className="space-y-2">
            {[
              { key: "bookingCode", label: "Booking Code", placeholder: "e.g. 3052733E8" },
              { key: "ticketNumber", label: "Ticket Number", placeholder: "e.g. 0031349CE4586703" },
              { key: "passengerName", label: "Passenger Name", placeholder: "e.g. SALMAN ALFARISI" },
              { key: "passport", label: "Passport", placeholder: "e.g. A12345678" },
            ].map(({ key, label, placeholder }) => {
              const isEmpty = !form[key];
              return (
                <div key={key}>
                  <label className="flex items-center justify-between text-[9px] font-bold uppercase text-slate-500">
                    <span>{label}</span>
                    {isEmpty && <span className="text-[8px] font-extrabold text-amber-600 bg-amber-50 px-1 rounded">Kosong</span>}
                  </label>
                  <input
                    type="text"
                    value={form[key] || ""}
                    onChange={(e) => updateField(key, e.target.value)}
                    placeholder={placeholder}
                    className={`mt-0.5 w-full rounded border px-2 py-1 text-[11px] outline-none transition focus:border-[#FF5A00] ${
                      isEmpty ? "border-amber-300 bg-amber-50/30" : "border-slate-300 bg-white"
                    }`}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Kolom 2: Rute & Jadwal */}
        <div className="rounded-md border border-slate-200 bg-slate-50/60 p-2.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-600 border-b border-slate-200 pb-1 mb-2">
            2. Rute & Jadwal
          </div>
          <div className="space-y-2">
            {[
              { key: "origin", label: "Origin (Stasiun Asal)", placeholder: "e.g. MAKKAH" },
              { key: "destination", label: "Destination (Tujuan)", placeholder: "e.g. MADINAH" },
              { key: "travelDate", label: "Travel Date", placeholder: "YYYY-MM-DD" },
              { key: "departure", label: "Departure Time", placeholder: "15:30" },
              { key: "arrival", label: "Arrival Time", placeholder: "17:50" },
            ].map(({ key, label, placeholder }) => {
              const isEmpty = !form[key];
              return (
                <div key={key}>
                  <label className="flex items-center justify-between text-[9px] font-bold uppercase text-slate-500">
                    <span>{label}</span>
                    {isEmpty && <span className="text-[8px] font-extrabold text-amber-600 bg-amber-50 px-1 rounded">Kosong</span>}
                  </label>
                  <input
                    type="text"
                    value={form[key] || ""}
                    onChange={(e) => updateField(key, e.target.value)}
                    placeholder={placeholder}
                    className={`mt-0.5 w-full rounded border px-2 py-1 text-[11px] outline-none transition focus:border-[#FF5A00] ${
                      isEmpty ? "border-amber-300 bg-amber-50/30" : "border-slate-300 bg-white"
                    }`}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Kolom 3: Kereta & Kursi */}
        <div className="rounded-md border border-slate-200 bg-slate-50/60 p-2.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-600 border-b border-slate-200 pb-1 mb-2">
            3. Kereta & Kursi
          </div>
          <div className="space-y-2">
            {[
              { key: "train", label: "Train (No. Kereta)", placeholder: "e.g. 01150 / -" },
              { key: "coach", label: "Coach (Gerbong)", placeholder: "e.g. 03 / -" },
              { key: "seat", label: "Seat (Kursi)", placeholder: "e.g. 12A / -" },
              { key: "seatType", label: "Seat Type", placeholder: "Window / Aisle" },
              { key: "serviceClass", label: "Class", placeholder: "Economy / Business" },
            ].map(({ key, label, placeholder }) => {
              const isEmpty = !form[key];
              return (
                <div key={key}>
                  <label className="flex items-center justify-between text-[9px] font-bold uppercase text-slate-500">
                    <span>{label}</span>
                    {isEmpty && <span className="text-[8px] font-extrabold text-amber-600 bg-amber-50 px-1 rounded">Kosong</span>}
                  </label>
                  <input
                    type="text"
                    value={form[key] || ""}
                    onChange={(e) => updateField(key, e.target.value)}
                    placeholder={placeholder}
                    className={`mt-0.5 w-full rounded border px-2 py-1 text-[11px] outline-none transition focus:border-[#FF5A00] ${
                      isEmpty ? "border-amber-300 bg-amber-50/30" : "border-slate-300 bg-white"
                    }`}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Kolom 4: Tarif & Harga Voucher (Editable) */}
        <div className="rounded-md border border-[#FFB98A] bg-[#FFF2EA]/70 p-2.5">
          <div className="flex items-center justify-between border-b border-[#FFB98A] pb-1 mb-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#002B8F]">
              4. Harga Voucher
            </span>
            <button
              type="button"
              onClick={applyVat15}
              className="inline-flex items-center gap-1 rounded bg-[#002B8F] px-1.5 py-0.5 text-[8.5px] font-bold text-white hover:bg-[#0D47C9]"
              title="Hitung otomatis 15% VAT dari harga"
            >
              <Calculator size={10} /> Auto 15% VAT
            </button>
          </div>
          <div className="space-y-2">
            <div>
              <label className="text-[9px] font-bold uppercase text-slate-500">Currency</label>
              <select
                value={form.currency || "SAR"}
                onChange={(e) => updateField("currency", e.target.value)}
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] outline-none focus:border-[#FF5A00]"
              >
                <option value="SAR">SAR (Saudi Riyal)</option>
                <option value="IDR">IDR (Rupiah)</option>
                <option value="USD">USD (US Dollar)</option>
              </select>
            </div>
            <div>
              <label className="flex items-center justify-between text-[9px] font-bold uppercase text-slate-600">
                <span>Fare Price (Pokok)</span>
                {!form.price && <span className="text-[8px] font-extrabold text-amber-600 bg-amber-50 px-1 rounded">Kosong</span>}
              </label>
              <input
                type="text"
                value={form.price || ""}
                onChange={(e) => handlePriceChange(e.target.value)}
                placeholder="162.00"
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-bold outline-none focus:border-[#FF5A00]"
              />
            </div>
            <div>
              <label className="flex items-center justify-between text-[9px] font-bold uppercase text-slate-600">
                <span>VAT (PPN 15%)</span>
                {!form.vat && <span className="text-[8px] font-extrabold text-amber-600 bg-amber-50 px-1 rounded">Kosong</span>}
              </label>
              <input
                type="text"
                value={form.vat || ""}
                onChange={(e) => updateField("vat", e.target.value)}
                placeholder="24.30"
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-bold outline-none focus:border-[#FF5A00]"
              />
            </div>
            <div>
              <label className="flex items-center justify-between text-[9px] font-bold uppercase text-[#002B8F]">
                <span>Total Fare (Total)</span>
                {!form.total && <span className="text-[8px] font-extrabold text-amber-600 bg-amber-50 px-1 rounded">Kosong</span>}
              </label>
              <input
                type="text"
                value={form.total || ""}
                onChange={(e) => updateField("total", e.target.value)}
                placeholder="186.30"
                className="mt-0.5 w-full rounded border-2 border-[#002B8F] bg-white px-2 py-1 font-mono text-[12px] font-black text-[#002B8F] outline-none focus:border-[#FF5A00]"
              />
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="mt-2.5 rounded border border-red-200 bg-red-50 p-2 text-[10px] font-bold text-red-700">
          {error}
        </div>
      )}

      <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50"
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#FF5A00] px-3.5 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-[#E04E00] disabled:opacity-50"
        >
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
          Simpan Input Manual
        </button>
      </div>
    </form>
  );
}

function OcrResult({
  ocr,
  onRetry,
  disabled,
  onSaveManualFields,
  onReconcileAgain,
}: {
  ocr: OcrState;
  onRetry: () => void;
  disabled: boolean;
  onSaveManualFields?: (pageId: number, fields: Record<string, string | number>) => Promise<void>;
  onReconcileAgain?: () => void;
}) {
  const [editingPageId, setEditingPageId] = useState<number | null>(null);
  const extraction = ocr.extraction;
  if (ocr.state === "error") {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-bold text-red-600">
        <AlertCircle size={12} /> <span>Ekstraksi OCR gagal: {ocr.error}</span>
        <button type="button" onClick={onRetry} disabled={disabled} className="rounded border border-red-200 bg-white px-1.5 py-0.5 text-red-700 transition hover:bg-red-50 disabled:opacity-50">Coba lagi</button>
      </div>
    );
  }
  if (ocr.state === "running" && !extraction?.pagesStored) {
    return <div className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-blue-600"><Loader2 size={12} className="animate-spin" /> Membaca teks tiket (OCR)…</div>;
  }
  if (!extraction) return null;
  return (
    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[10px]">
        <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-extrabold ${extraction.status === "EXTRACTED" ? "bg-sky-100 text-sky-700" : "bg-amber-100 text-amber-700"}`}><FileSearch size={11} /> OCR · {extraction.status}</span>
        <span className="text-slate-400">{extraction.pagesStored}/{Math.min(extraction.pagesTotal, extraction.pagesStored + extraction.remainingPages.length)} halaman dibaca</span>
        {ocr.state === "running" && <span className="inline-flex items-center gap-1 font-bold text-blue-600"><Loader2 size={11} className="animate-spin" /> melanjutkan…</span>}
        {ocr.state === "done" && extraction.remainingPages.length > 0 && <span className="font-bold text-amber-600">halaman {extraction.remainingPages.join(", ")} belum diproses <button type="button" onClick={onRetry} disabled={disabled} className="ml-1 rounded border border-amber-200 bg-white px-1 py-0.5 text-amber-700 hover:bg-amber-50">lanjutkan</button></span>}
        {extraction.truncatedPages && <span className="font-bold text-amber-600">· dokumen dibatasi 20 halaman</span>}
      </div>
      <p className="mt-1 text-[10px] text-slate-400">Hasil OCR disimpan terpisah dari QR. Jika ada field yang kosong atau belum terdeteksi, gunakan tombol <strong>Input Manual</strong> untuk melengkapi data sebelum rekonsiliasi.</p>
      <div className="mt-2 space-y-3">
        {extraction.pages.map((page) => {
          const missingKeys = OCR_FIELDS.filter(([k]) => !page.fields[k] || !page.fields[k]?.value);
          const missingCount = missingKeys.length;
          const isEditing = editingPageId === page.id;

          return (
            <div key={page.id} className="rounded-md border border-slate-200 bg-white p-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                <strong className="text-slate-700">Halaman {page.page}</strong>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-500">{page.engine === "TEXT_LAYER" ? "Teks PDF" : "OCR Tesseract"}</span>
                {page.meanConfidence !== null && <span className={`rounded px-1.5 py-0.5 font-bold ${confidenceTone(page.meanConfidence)}`}>rata-rata {page.meanConfidence}%</span>}
                <span className="text-slate-400">{page.fieldsFound}/{OCR_FIELDS.length} field</span>
                {page.status !== "EXTRACTED" && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-extrabold text-amber-700">{page.status === "NO_TEXT" ? "Tidak ada teks terbaca" : "Teks ada, tidak ada data tiket dikenali"}</span>}
                {missingCount > 0 && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 font-extrabold text-amber-700 border border-amber-200">
                    {missingCount} field kosong
                  </span>
                )}
                {onSaveManualFields && (
                  <button
                    type="button"
                    onClick={() => setEditingPageId(isEditing ? null : page.id)}
                    className="ml-auto inline-flex items-center gap-1 rounded border border-[#FFB98A] bg-[#FFF2EA] px-2 py-0.5 text-[9.5px] font-extrabold text-[#E04E00] transition hover:bg-[#FF5A00] hover:text-white"
                  >
                    <Edit3 size={10} />
                    {isEditing ? "Tutup Editor" : missingCount > 0 ? `Input Manual (${missingCount} field kosong)` : "Edit / Input Manual"}
                  </button>
                )}
              </div>

              {isEditing && onSaveManualFields && (
                <OcrManualEditor
                  page={page}
                  onSave={async (fields) => {
                    await onSaveManualFields(page.id, fields);
                    setEditingPageId(null);
                    onReconcileAgain?.();
                  }}
                  onCancel={() => setEditingPageId(null)}
                />
              )}

              <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {OCR_FIELDS.map(([key, label]) => {
                  const field = page.fields[key];
                  const hasValue = field && field.value !== null && field.value !== undefined && String(field.value).trim() !== "";
                  return (
                    <div key={key} className="min-w-0 border-b border-slate-100 pb-1">
                      <dt className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</dt>
                      {hasValue ? (
                        <dd className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-800">
                          <span className="break-all font-semibold">{String(field.value)}</span>
                          {field.method === "MANUAL_INPUT" ? (
                            <span className="rounded bg-emerald-100 px-1 py-px text-[8.5px] font-black text-emerald-800">
                              Manual
                            </span>
                          ) : field.confidence !== null ? (
                            <span className={`rounded px-1 py-px text-[9px] font-bold ${confidenceTone(field.confidence)}`}>{field.confidence}%</span>
                          ) : null}
                          {String(field.value) !== field.raw && field.method !== "MANUAL_INPUT" && (
                            <span className="break-all text-[9px] text-slate-400" title="Teks asli yang terbaca">asli: “{field.raw}”</span>
                          )}
                        </dd>
                      ) : (
                        <dd className="mt-0.5">
                          {onSaveManualFields ? (
                            <button
                              type="button"
                              onClick={() => setEditingPageId(page.id)}
                              className="inline-flex items-center gap-1 rounded border border-dashed border-amber-300 bg-amber-50/70 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 transition hover:bg-amber-100"
                              title="Klik untuk mengisi data field ini secara manual"
                            >
                              <Plus size={9} /> Kosong · Input manual
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-300">—</span>
                          )}
                        </dd>
                      )}
                    </div>
                  );
                })}
              </dl>

              {page.warnings.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{page.warnings.map((w) => <span key={w} className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-700">{w}</span>)}</div>}
              {page.rawText && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[10px] font-bold text-slate-500">Teks mentah (raw OCR)</summary>
                  <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 font-mono text-[10px] leading-snug text-slate-700">{page.rawText}</pre>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HhrImportPage({ onToast }: { onToast: (message: string) => void }) {
  const [bookingCode, setBookingCode] = useState("");
  const [queue, setQueue] = useState<QueueFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<"idle" | "uploading" | "processing" | "extracting" | "ocr" | "done" | "error">("idle");
  const [globalError, setGlobalError] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [reconcileGroup, setReconcileGroup] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const patch = useCallback((id: string, values: Partial<QueueFile>) => setQueue((current) => current.map((item) => (item.id === id ? { ...item, ...values } : item))), []);

  const addFiles = useCallback(async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    setGlobalError("");
    const incoming = Array.from(fileList);
    const accepted: QueueFile[] = [];
    const rejected: string[] = [];
    for (const file of incoming) {
      if (!ALLOWED.includes(file.type)) { rejected.push(`${file.name} — format harus PDF, JPG, JPEG, atau PNG`); continue; }
      if (file.size > MAX_BYTES) { rejected.push(`${file.name} — melebihi 8 MB`); continue; }
      const inspected = await inspectFile(file);
      accepted.push({ id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`, file, previewUrl: inspected.previewUrl, pages: inspected.pages, progress: 0, status: "queued" });
    }
    setQueue((current) => {
      const merged = [...current, ...accepted];
      if (merged.length > MAX_FILES) { rejected.push(`Maksimal ${MAX_FILES} file per import`); return merged.slice(0, MAX_FILES); }
      return merged;
    });
    if (rejected.length) setGlobalError(rejected.join(" · "));
  }, []);

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    void addFiles(event.dataTransfer.files);
  };
  const onPick = (event: ChangeEvent<HTMLInputElement>) => { void addFiles(event.target.files); event.target.value = ""; };
  const queueRef = useRef<QueueFile[]>(queue);
  queueRef.current = queue;
  useEffect(() => {
    return () => {
      queueRef.current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);
  const removeFile = (id: string) => setQueue((current) => {
    const target = current.find((item) => item.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    return current.filter((item) => item.id !== id);
  });
  const reset = () => { queue.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl)); setQueue([]); setResult(null); setReconcileGroup(null); setGlobalError(""); setPhase("idle"); };

  /** Reads QR codes from one stored source document. Never creates or edits a QR. */
  const extractQr = useCallback(async (itemId: string, documentId: number): Promise<Extraction | null> => {
    patch(itemId, { qr: { state: "running" } });
    try {
      const response = await apiFetch("/api/hhr/qr/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceDocumentId: documentId }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.extraction) throw new Error(body.error || "Ekstraksi QR gagal.");
      patch(itemId, { qr: { state: "done", extraction: body.extraction as Extraction } });
      return body.extraction as Extraction;
    } catch (error) {
      patch(itemId, { qr: { state: "error", error: error instanceof Error ? error.message : "Ekstraksi QR gagal." } });
      return null;
    }
  }, [patch]);

  /** Reads the ticket text of one stored source document. Never touches QR data and never creates tickets/passengers. */
  const runOcr = useCallback(async (itemId: string, documentId: number): Promise<OcrExtraction | null> => {
    patch(itemId, { ocr: { state: "running" } });
    try {
      let latest: OcrExtraction | null = null;
      for (let round = 0; round < 12; round += 1) {
        const response = await apiFetch("/api/hhr/ocr/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceDocumentId: documentId }) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.extraction) throw new Error(body.error || "Ekstraksi OCR gagal.");
        latest = body.extraction as OcrExtraction;
        patch(itemId, { ocr: { state: latest.complete ? "done" : "running", extraction: latest } });
        if (latest.complete || latest.newlyProcessed === 0) break;
      }
      if (latest) patch(itemId, { ocr: { state: "done", extraction: latest } });
      return latest;
    } catch (error) {
      patch(itemId, { ocr: { state: "error", error: error instanceof Error ? error.message : "Ekstraksi OCR gagal." } });
      return null;
    }
  }, [patch]);

  const handleSaveOcrManualFields = useCallback(
    async (fileItemId: string, pageId: number, fields: Record<string, string | number>) => {
      const response = await apiFetch(`/api/hhr/ocr/page/${pageId}/manual`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields, actor: "Operator" }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Gagal menyimpan input manual.");

      setQueue((current) =>
        current.map((item) => {
          if (item.id !== fileItemId || !item.ocr?.extraction) return item;
          const updatedPages = item.ocr.extraction.pages.map((p) =>
            p.id === pageId ? (body.page as OcrPageView) || p : p
          );
          return {
            ...item,
            ocr: {
              ...item.ocr,
              extraction: {
                ...item.ocr.extraction,
                pages: updatedPages,
                status: updatedPages.some((p) => p.status === "EXTRACTED")
                  ? "EXTRACTED"
                  : item.ocr.extraction.status,
              },
            },
          };
        })
      );
      onToast("Input manual field OCR tersimpan.");
    },
    [onToast]
  );

  const startImport = async () => {
    if (!queue.length) { setGlobalError("Pilih minimal satu file tiket."); return; }
    setPhase("uploading"); setGlobalError(""); setResult(null);
    const jobsSource = queue;
    const payload = {
      bookingCode: bookingCode.trim() || undefined,
      files: await Promise.all(jobsSource.map(async (item) => ({ fileName: item.file.name, fileData: await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error(`Gagal membaca ${item.file.name}`)); reader.readAsDataURL(item.file); }) }))),
    };
    try {
      const bearerToken = await getApiBearerToken();
      const outcome = await new Promise<ImportResult>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/hhr/import");
        xhr.setRequestHeader("Content-Type", "application/json");
        if (bearerToken) {
          xhr.setRequestHeader("Authorization", `Bearer ${bearerToken}`);
        }
        xhr.upload.onprogress = (event) => { if (!event.lengthComputable) return; const percent = Math.round((event.loaded / event.total) * 100); setQueue((current) => current.map((item) => ({ ...item, progress: percent, status: item.status === "error" ? "error" : "uploading" }))); };
        xhr.onload = () => {
          let parsed: { error?: string } & Partial<ImportResult> = {};
          try { parsed = JSON.parse(xhr.responseText); } catch { parsed = {}; }
          if (xhr.status >= 200 && xhr.status < 300 && parsed.bookingCode) resolve(parsed as ImportResult);
          else reject(new Error(parsed.error || "Import gagal. Coba lagi."));
        };
        xhr.onerror = () => reject(new Error("Koneksi gagal saat mengunggah."));
        xhr.send(JSON.stringify(payload));
      });
      setPhase("processing");
      await new Promise((resolve) => setTimeout(resolve, 300));
      setQueue((current) => current.map((item, index) => ({ ...item, progress: 100, status: "done", documentId: outcome.documents[index]?.id })));
      setResult(outcome);

      // Files are saved. Now read the QR codes that already exist in each stored file.
      setPhase("extracting");
      let decodedFiles = 0;
      let notFoundFiles = 0;
      let qrTotal = 0;
      for (let index = 0; index < jobsSource.length; index += 1) {
        const documentId = outcome.documents[index]?.id;
        if (!documentId) continue;
        const extraction = await extractQr(jobsSource[index].id, documentId);
        if (!extraction) continue;
        if (extraction.status === "DECODED") { decodedFiles += 1; qrTotal += extraction.decodedCount; } else notFoundFiles += 1;
      }
      // Then read the ticket text (separate from QR; never overwrites it).
      setPhase("ocr");
      let ocrFilesWithFields = 0;
      for (let index = 0; index < jobsSource.length; index += 1) {
        const documentId = outcome.documents[index]?.id;
        if (!documentId) continue;
        const ocr = await runOcr(jobsSource[index].id, documentId);
        if (ocr?.status === "EXTRACTED") ocrFilesWithFields += 1;
      }
      // QR and OCR are stored; now connect them with the existing booking data (grouped by Booking Code).
      setReconcileGroup(outcome.bookingCode);
      setPhase("done");
      onToast(`${outcome.imported} file tersimpan di ${outcome.bookingCode} · ${qrTotal} QR terbaca${notFoundFiles ? ` · ${notFoundFiles} file QR_NOT_FOUND` : ""} · OCR: ${ocrFilesWithFields}/${outcome.imported} file memuat data tiket${decodedFiles ? "" : ""}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import gagal.";
      setGlobalError(message);
      setPhase("error");
      setQueue((current) => current.map((item) => (item.status === "done" ? item : { ...item, status: "error", error: message })));
    }
  };

  const totalPages = queue.reduce((sum, item) => sum + item.pages, 0);
  const busy = phase === "uploading" || phase === "processing" || phase === "extracting" || phase === "ocr";

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="mb-3 border-b border-slate-100 pb-2 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#002B8F]">Grup Booking</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Booking code (opsional)</span>
            <input className={inputClass} value={bookingCode} onChange={(event) => setBookingCode(event.target.value)} placeholder="Kosongkan untuk membuat grup baru" />
            <span className="mt-1 block text-[10px] text-slate-400">Booking code adalah kunci pengelompokan file tiket. Contoh: HHR-BKG-2026-014</span>
          </label>
          <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-3 text-[11px] text-slate-500">
            <strong className="mb-1 block text-slate-600">Format & batas</strong>
            PDF, JPG, JPEG, PNG · maksimal 8 MB per file · maksimal {MAX_FILES} file per import. QR yang sudah ada pada tiket dibaca otomatis dan disimpan apa adanya; teks tiket dibaca terpisah (OCR).
          </div>
        </div>
      </div>

      <div
        onDragEnter={(event) => { event.preventDefault(); dragDepth.current += 1; setDragging(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => { event.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
        onDrop={onDrop}
        onClick={() => !busy && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inputRef.current?.click(); } }}
        className={`cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition ${dragging ? "border-[#FF5A00] bg-[#FFF2EA]" : "border-slate-300 bg-white hover:border-[#FF5A00]/60"} ${busy ? "pointer-events-none opacity-70" : ""}`}
      >
        <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={onPick} />
        <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-[#FFF2EA] text-[#FF5A00]"><UploadCloud size={20} /></div>
        <p className="text-[13px] font-bold text-slate-700">Tarik & lepas file tiket di sini</p>
        <p className="mt-1 text-[11px] text-slate-500">atau klik untuk memilih file dari perangkat · PDF / JPG / JPEG / PNG</p>
      </div>

      {globalError && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
          <AlertCircle size={14} className="mt-0.5 shrink-0" /> <span>{globalError}</span>
        </div>
      )}

      {queue.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div className="text-[12px] font-bold text-slate-700">Antrian import <span className="ml-1 font-normal text-slate-400">{queue.length} file · {totalPages} halaman</span></div>
            <div className="flex gap-2">
              <button type="button" onClick={reset} disabled={busy} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={13} /> Reset</button>
              <button type="button" onClick={() => void startImport()} disabled={busy || phase === "done"} className="inline-flex items-center gap-1.5 rounded-md bg-[#FF5A00] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#E04E00] disabled:opacity-60">
                {busy ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />}
                {phase === "uploading" ? "Mengunggah…" : phase === "processing" ? "Memproses…" : phase === "extracting" ? "Membaca QR…" : phase === "ocr" ? "Membaca teks (OCR)…" : "Import Ticket"}
              </button>
            </div>
          </div>
          <ul className="divide-y divide-slate-100">
            {queue.map((item) => (
              <li key={item.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                    {item.previewUrl ?
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.previewUrl} alt={item.file.name} className="h-full w-full object-cover" /> : item.file.type === "application/pdf" ? <FileText size={18} /> : <ImageIcon size={18} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <strong className="truncate text-[12px] text-slate-800">{item.file.name}</strong>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-500">{item.file.type === "application/pdf" ? "PDF" : item.file.type === "image/png" ? "PNG" : "JPG"}</span>
                      <span className="shrink-0 text-[10px] text-slate-400">{formatBytes(item.file.size)} · {item.pages} halaman</span>
                    </div>
                    {item.status === "uploading" && (
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-[#FF5A00] transition-all" style={{ width: `${item.progress}%` }} />
                      </div>
                    )}
                    {item.status === "done" && <div className="mt-1 flex items-center gap-1 text-[10px] font-bold text-emerald-600"><CheckCircle2 size={12} /> Tersimpan</div>}
                    {item.status === "error" && <div className="mt-1 flex items-center gap-1 text-[10px] font-bold text-red-600"><AlertCircle size={12} /> {item.error || "Gagal"}</div>}
                  </div>
                  {!busy && phase !== "done" && <button type="button" onClick={() => removeFile(item.id)} className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition hover:bg-red-50 hover:text-red-600" aria-label={`Hapus ${item.file.name}`}><Trash2 size={13} /></button>}
                </div>
                {item.qr && <QrResult qr={item.qr} disabled={busy} onRetry={() => item.documentId && void extractQr(item.id, item.documentId)} />}
                {item.ocr && (
                  <OcrResult
                    ocr={item.ocr}
                    disabled={busy}
                    onRetry={() => item.documentId && void runOcr(item.id, item.documentId)}
                    onSaveManualFields={(pageId, fields) => handleSaveOcrManualFields(item.id, pageId, fields)}
                    onReconcileAgain={() => {
                      if (reconcileGroup) {
                        const group = reconcileGroup;
                        setReconcileGroup(null);
                        setTimeout(() => setReconcileGroup(group), 150);
                      }
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(phase === "processing" || phase === "extracting" || phase === "ocr") && (
        <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-bold text-blue-700"><Loader2 size={14} className="animate-spin" /> {phase === "processing" ? "Memproses & menyimpan file ke grup booking…" : phase === "extracting" ? "Mendeteksi dan membaca QR dari file yang tersimpan…" : "Membaca teks tiket (OCR) per halaman — dokumen tebal dapat memakan waktu…"}</div>
      )}

      {reconcileGroup && <HhrReconcilePanel key={reconcileGroup} groupCode={reconcileGroup} onToast={onToast} />}

      {phase === "done" && result && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center gap-2 text-[13px] font-extrabold text-emerald-800"><CheckCircle2 size={16} /> Import berhasil</div>
          <dl className="mt-3 grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-3">
            <div><dt className="text-emerald-700/70">Booking code</dt><dd className="font-mono font-bold text-emerald-900">{result.bookingCode}</dd></div>
            <div><dt className="text-emerald-700/70">File tersimpan</dt><dd className="font-bold text-emerald-900">{result.imported} file</dd></div>
            <div><dt className="text-emerald-700/70">Status grup</dt><dd className="font-bold text-emerald-900">{result.created ? "Grup baru dibuat (DRAFT)" : "Ditambahkan ke grup yang ada"}</dd></div>
          </dl>
          <p className="mt-3 text-[11px] text-emerald-800/80">File asli dan QR asli tersimpan permanen dan tidak dapat diubah. Hasil OCR (mentah + ternormalisasi) tersimpan terpisah. Rekonsiliasi mengelompokkan tiket per Booking Code tanpa pernah menimpa data sumber; validasi gate aktif pada fase berikutnya.</p>
        </div>
      )}
    </div>
  );
}
