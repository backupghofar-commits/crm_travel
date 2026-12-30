"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Crop,
  Download,
  Edit3,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  PASSPORT_DEFAULT_COMPRESSION,
  PASSPORT_MAX_FILE_BYTES,
  PRELOADED_PASSPORT_ASSET_URL,
  PRELOADED_PASSPORT_RECORD,
  SAMPLE_PASSPORT_RECORDS,
  buildPassportManifestCsv,
  compressImageDataUrl,
  cropImageDataUrl,
  describeMrzTd3Breakdown,
  detectAndCropPassportPhoto,
  extractMrzTd3,
  findBestEndorsementMatch,
  formatBytesCompact,
  isoToPassportDisplayDate,
  loadImageFromDataUrl,
  loadPassportManifest,
  normalizeNationalityCode,
  parsePassportDateInput,
  rotateImageByDegrees,
  rotateImageDataUrl,
  sanitizeFileStem,
  savePassportManifest,
  triggerBlobDownload,
  type CompressionSettings,
  type PassportCropRect,
  type PassportManifestRecord,
  type PassportMrzChecks,
  type PassportPageKind,
  type PassportQueueItem,
} from "@/lib/id-passport-scanner";
import {
  downloadPassportBatchZip,
  extractSupportedFilesFromZip,
  readFileAsDataUrl,
  renderPdfPagesToImages,
  runPassportOcr,
} from "@/lib/id-passport-client-engine";
import {
  analyzePassportImageQuality,
  applyPerspectiveCorrection,
  type DocumentQuad,
  type PassportImageQualityReport,
  type PassportQualityStatus,
} from "@/lib/passport-image-quality";
import { BatchActionBar, useTableSelection } from "@/components/table-batch-kit";

export interface PassportScannerModuleProps {
  /** Optional Umrah ERP groups for one-click sync into People table */
  groups?: Array<{ id: number; groupCode: string; name: string }>;
  onSyncRecordsToErp?: (
    records: PassportManifestRecord[],
    groupId: number | null
  ) => Promise<void>;
  onToast?: (message: string) => void;
}

const ACCEPTED_MIME_SET = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/zip",
  "application/x-zip-compressed",
]);

function isZipFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  return (
    mime === "application/zip" ||
    mime === "application/x-zip-compressed" ||
    /\.zip$/i.test(file.name)
  );
}

function isSupportedPassportFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (ACCEPTED_MIME_SET.has(mime)) return true;
  return /\.(jpe?g|png|webp|pdf|zip)$/i.test(file.name);
}

interface PassportFormDraft {
  editingId: string | null;
  queueItemId: string | null;
  sourceFileName: string;
  sourcePageNumber?: number;
  passportNumber: string;
  nationality: string;
  fullName: string;
  endorsementName: string;
  gender: "P" | "L" | "";
  placeOfBirth: string;
  dateOfBirth: string;
  issueDate: string;
  expiryDate: string;
  issuingOffice: string;
  registrationNo: string;
  personalNumber: string;
  cropPhotoDataUrl: string | null;
  mrzLine1: string;
  mrzLine2: string;
  mrzValid: boolean | null;
  mrzChecks?: PassportMrzChecks;
  originalBytes?: number;
  reducedBytes?: number;
  reducedImageDataUrl?: string;
}

function makeEmptyFormDraft(): PassportFormDraft {
  return {
    editingId: null,
    queueItemId: null,
    sourceFileName: "INPUT MANUAL",
    passportNumber: "",
    nationality: "ID",
    fullName: "",
    endorsementName: "",
    gender: "P",
    placeOfBirth: "",
    dateOfBirth: "",
    issueDate: "",
    expiryDate: "",
    issuingOffice: "",
    registrationNo: "",
    personalNumber: "",
    cropPhotoDataUrl: null,
    mrzLine1: "",
    mrzLine2: "",
    mrzValid: null,
    mrzChecks: undefined,
  };
}

function recordToFormDraft(r: PassportManifestRecord): PassportFormDraft {
  return {
    editingId: r.id,
    queueItemId: r.queueItemId || null,
    sourceFileName: r.sourceFileName || "INPUT MANUAL",
    sourcePageNumber: r.sourcePageNumber,
    passportNumber: r.passportNumber || "",
    nationality: normalizeNationalityCode(r.nationality),
    fullName: r.fullName || "",
    endorsementName: r.endorsementName || "",
    gender: r.gender || "P",
    placeOfBirth: r.placeOfBirth || "",
    dateOfBirth: isoToPassportDisplayDate(r.dateOfBirth),
    issueDate: isoToPassportDisplayDate(r.issueDate),
    expiryDate: isoToPassportDisplayDate(r.expiryDate),
    issuingOffice: r.issuingOffice || "",
    registrationNo: r.registrationNo || "",
    personalNumber: r.personalNumber || "",
    cropPhotoDataUrl: r.cropPhotoDataUrl || null,
    mrzLine1: r.mrzLine1 || "",
    mrzLine2: r.mrzLine2 || "",
    mrzValid: r.mrzValid,
    mrzChecks: r.mrzChecks,
    originalBytes: r.originalBytes,
    reducedBytes: r.reducedBytes,
    reducedImageDataUrl: r.reducedImageDataUrl,
  };
}

function makeEmptyRecord(): PassportManifestRecord {
  return {
    id: `pax-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceFileName: "INPUT MANUAL",
    passportNumber: "",
    fullName: "",
    endorsementName: "",
    nationality: "ID",
    gender: "P",
    placeOfBirth: "",
    dateOfBirth: "",
    issueDate: "",
    expiryDate: "",
    issuingOffice: "",
    registrationNo: "",
    personalNumber: "",
    mrzLine1: "",
    mrzLine2: "",
    mrzValid: null,
    notes: "",
    updatedAt: new Date().toISOString(),
  };
}

function MrzCheckSummaryStrip({
  mrzValid,
  checks,
}: {
  mrzValid: boolean | null;
  checks?: PassportMrzChecks;
}) {
  if (mrzValid === null && !checks) return null;
  const items: Array<{ label: string; ok: boolean | null | undefined }> = [
    { label: "No. Paspor", ok: checks?.passportNoOk },
    { label: "Tgl Lahir", ok: checks?.dobOk },
    { label: "Habis Berlaku", ok: checks?.expiryOk },
    ...(checks?.personalNoOk !== undefined
      ? [{ label: "Opsional/NIK", ok: checks.personalNoOk }]
      : []),
    { label: "Composite", ok: checks?.compositeOk },
  ];
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[10.5px] ${
        mrzValid === true
          ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
          : mrzValid === false
          ? "border-amber-300 bg-amber-50/80 text-amber-900"
          : "border-slate-200 bg-slate-50 text-slate-600"
      }`}
    >
      <span className="font-bold">
        {mrzValid === true
          ? "MRZ Valid"
          : mrzValid === false
          ? "Perlu Cek Manual"
          : "Manual"}
      </span>
      {checks && (
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
          {items.map((it) => (
            <span
              key={it.label}
              className={`rounded px-1.5 py-0.5 font-bold ${
                it.ok === true
                  ? "bg-emerald-100 text-emerald-800"
                  : it.ok === false
                  ? "bg-amber-200/80 text-amber-900"
                  : "bg-slate-200/70 text-slate-600"
              }`}
            >
              {it.label}: {it.ok === true ? "OK" : it.ok === false ? "CEK" : "—"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function MrzTd3BreakdownTable({
  line1,
  line2,
}: {
  line1: string;
  line2: string;
}) {
  const breakdown = useMemo(
    () => (line1 && line2 ? describeMrzTd3Breakdown(line1, line2) : null),
    [line1, line2]
  );
  if (!breakdown) return null;

  return (
    <details
      open
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 bg-slate-900 px-3 py-2 text-[10.5px] font-bold text-white">
        <span>Teks MRZ Mentah &amp; Hasil Parsing Standar ICAO (TD3)</span>
        <span
          className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
            breakdown.mrzValid
              ? "bg-emerald-500/20 text-emerald-300"
              : "bg-amber-500/25 text-amber-300"
          }`}
        >
          {breakdown.mrzValid ? "MRZ VALID ✓" : "PERLU CEK MANUAL"}
        </span>
      </summary>
      <div className="space-y-2 p-2.5">
        <div className="rounded-lg bg-slate-950 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-emerald-300 overflow-x-auto">
          <div className="mb-0.5 text-[9px] uppercase tracking-wider text-slate-400">
            Teks MRZ Mentah (2 Baris · 44 Karakter)
          </div>
          <div className="whitespace-pre">{breakdown.line1}</div>
          <div className="whitespace-pre">{breakdown.line2}</div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-[10px]">
            <thead className="bg-slate-50 text-[9.5px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-1.5">Kolom</th>
                <th className="px-2 py-1.5">Hasil Ekstraksi</th>
                <th className="px-2 py-1.5">Keterangan / Validasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {breakdown.rows.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70">
                  <td className="px-2 py-1 font-semibold text-slate-600 whitespace-nowrap">
                    {row.label}
                  </td>
                  <td className="px-2 py-1 font-mono font-bold text-[#0F172A] break-all">
                    {row.value}
                  </td>
                  <td className="px-2 py-1">
                    <span
                      className={
                        row.valid === true
                          ? "font-semibold text-emerald-700"
                          : row.valid === false
                          ? "font-semibold text-amber-700"
                          : "text-slate-500"
                      }
                    >
                      {row.note}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}

function kindBadgeClasses(kind: PassportPageKind): string {
  if (kind === "IDENTITAS") return "bg-blue-100 text-blue-800 border-blue-200";
  if (kind === "ENDORSEMENT") return "bg-amber-100 text-amber-800 border-amber-200";
  return "bg-slate-100 text-slate-600 border-slate-200";
}

function kindLabel(kind: PassportPageKind): string {
  if (kind === "IDENTITAS") return "Identitas (Hal. 2–3)";
  if (kind === "ENDORSEMENT") return "Endorsement (Hal. 4–5)";
  return "Halaman Lain";
}

/* ============================================================================
   INTERACTIVE HTML5 CANVAS PHOTO CROPPER
   ============================================================================ */

function qualityStatusBadgeClasses(status: PassportQualityStatus): string {
  if (status === "Good") return "bg-emerald-100 text-emerald-800 border-emerald-300";
  if (status === "Warning") return "bg-amber-100 text-amber-800 border-amber-300";
  if (status === "Manual Review") return "bg-violet-100 text-violet-800 border-violet-300";
  return "bg-rose-100 text-rose-800 border-rose-300";
}

function qualityStatusShortLabel(status: PassportQualityStatus): string {
  if (status === "Manual Review") return "Review";
  return status;
}

function PassportQualityBanner({
  report,
  busy,
  cornerMode,
  onToggleCornerMode,
  onAutoRotate,
  onApplyPerspective,
  onRecheck,
}: {
  report: PassportImageQualityReport | null | undefined;
  busy: boolean;
  cornerMode: boolean;
  onToggleCornerMode: () => void;
  onAutoRotate: (deg: 90 | 180 | 270) => void;
  onApplyPerspective: () => void;
  onRecheck: () => void;
}) {
  if (!report) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
        <span>Kualitas gambar belum dianalisis.</span>
        <button
          type="button"
          disabled={busy}
          onClick={onRecheck}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10.5px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          {busy ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
          Cek Kualitas
        </button>
      </div>
    );
  }

  const wrapTone =
    report.status === "Good"
      ? "border-emerald-200 bg-emerald-50/70"
      : report.status === "Warning"
      ? "border-amber-200 bg-amber-50/75"
      : report.status === "Manual Review"
      ? "border-violet-200 bg-violet-50/75"
      : "border-rose-200 bg-rose-50/80";

  return (
    <div className={`rounded-xl border p-2.5 space-y-2 ${wrapTone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {report.status === "Good" ? (
            <CheckCircle2 size={14} className="text-emerald-700" />
          ) : report.status === "Failed" ? (
            <AlertCircle size={14} className="text-rose-700" />
          ) : (
            <AlertTriangle
              size={14}
              className={
                report.status === "Manual Review" ? "text-violet-700" : "text-amber-700"
              }
            />
          )}
          <span className="text-[11px] font-black text-[#0F172A]">
            Kualitas Gambar (Pra-OCR):
          </span>
          <span
            className={`rounded border px-2 py-0.5 text-[10px] font-black ${qualityStatusBadgeClasses(
              report.status
            )}`}
          >
            {report.status}
          </span>
          <span className="font-mono text-[10.5px] font-bold text-slate-700">
            Skor {report.score}/100
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {report.suggestedRotateDeg !== 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAutoRotate(report.suggestedRotateDeg as 90 | 180 | 270)}
              className="inline-flex items-center gap-1 rounded-md bg-[#F97316] px-2 py-1 text-[10px] font-bold text-white hover:bg-[#ea580c] disabled:opacity-50"
            >
              <RotateCw size={11} /> Auto-Rotasi {report.suggestedRotateDeg}°
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onToggleCornerMode}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-bold transition disabled:opacity-50 ${
              cornerMode
                ? "border-sky-600 bg-sky-600 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Maximize2 size={11} /> {cornerMode ? "Selesai Sudut" : "Atur 4 Sudut"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onApplyPerspective}
            className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
            title="Luruskan gambar berdasarkan 4 sudut dokumen"
          >
            {busy ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
            Koreksi Perspektif
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onRecheck}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={11} /> Cek Ulang
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        {report.checks.map((c) => (
          <span
            key={c.key}
            title={c.detail}
            className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
              c.severity === "ok"
                ? "border-emerald-200 bg-emerald-100/70 text-emerald-800"
                : c.severity === "warn"
                ? "border-amber-200 bg-amber-100/80 text-amber-900"
                : "border-rose-200 bg-rose-100/80 text-rose-900"
            }`}
          >
            {c.label}: {c.value || (c.severity === "ok" ? "OK" : c.severity === "warn" ? "Cek" : "Gagal")}
          </span>
        ))}
      </div>

      {report.instructions.length > 0 && (
        <ul className="list-disc pl-4 space-y-0.5 text-[10.5px] leading-snug text-slate-800">
          {report.instructions.map((tip, idx) => (
            <li key={idx}>{tip}</li>
          ))}
        </ul>
      )}

      {report.status === "Failed" && (
        <div className="rounded-md bg-rose-100/90 px-2 py-1 text-[10px] font-bold text-rose-900">
          OCR otomatis ditahan sampai kualitas gambar diperbaiki. Anda tetap bisa klik{" "}
          <span className="underline">Baca Ulang OCR</span> jika ingin memaksa pembacaan.
        </div>
      )}
    </div>
  );
}

type CornerKey = "topLeft" | "topRight" | "bottomRight" | "bottomLeft";

function InteractivePassportCanvas({
  imageUrl,
  cropMode,
  cropRect,
  onCropRectChange,
  cornerMode = false,
  cornerQuad = null,
  onCornerQuadChange,
}: {
  imageUrl: string;
  cropMode: boolean;
  cropRect: PassportCropRect | null;
  onCropRectChange: (rect: PassportCropRect | null) => void;
  cornerMode?: boolean;
  cornerQuad?: DocumentQuad | null;
  onCornerQuadChange?: (quad: DocumentQuad) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragCornerRef = useRef<CornerKey | null>(null);
  const [imgVersion, setImgVersion] = useState(0);

  useEffect(() => {
    let active = true;
    imgRef.current = null;
    if (!imageUrl) return;
    loadImageFromDataUrl(imageUrl)
      .then((img) => {
        if (!active) return;
        imgRef.current = img;
        setImgVersion((v) => v + 1);
      })
      .catch(() => {
        if (!active) return;
        imgRef.current = null;
      });
    return () => {
      active = false;
    };
  }, [imageUrl]);

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const maxW = 900;
    const maxH = 620;
    const natW = img.naturalWidth || 1;
    const natH = img.naturalHeight || 1;
    // Auto-zoom small passport images (up to 3x) so they fit the media frame cleanly
    // and the auto-crop rectangle aligns tightly over the face portrait.
    const ratio = Math.min(maxW / natW, maxH / natH, 3);
    const drawW = Math.max(160, Math.round(natW * ratio));
    const drawH = Math.max(120, Math.round(natH * ratio));
    if (canvas.width !== drawW || canvas.height !== drawH) {
      canvas.width = drawW;
      canvas.height = drawH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, drawW, drawH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, drawW, drawH);

    if (cornerQuad) {
      const showSubtle =
        cornerMode || cornerQuad.hasOuterBackground || !cornerQuad.allDetected;
      if (showSubtle) {
        const pts: Array<{ key: CornerKey; label: string; x: number; y: number }> = [
          { key: "topLeft", label: "TL", x: cornerQuad.topLeft.x * drawW, y: cornerQuad.topLeft.y * drawH },
          { key: "topRight", label: "TR", x: cornerQuad.topRight.x * drawW, y: cornerQuad.topRight.y * drawH },
          { key: "bottomRight", label: "BR", x: cornerQuad.bottomRight.x * drawW, y: cornerQuad.bottomRight.y * drawH },
          { key: "bottomLeft", label: "BL", x: cornerQuad.bottomLeft.x * drawW, y: cornerQuad.bottomLeft.y * drawH },
        ];
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.strokeStyle = cornerMode
          ? "#0EA5E9"
          : cornerQuad.allDetected
          ? "#10B981"
          : "#F43F5E";
        ctx.lineWidth = cornerMode ? 2.5 : 2;
        ctx.setLineDash(cornerMode ? [] : [8, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (cornerMode) {
          ctx.fillStyle = "rgba(14, 165, 233, 0.12)";
          ctx.fill();
          for (const p of pts) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
            ctx.fillStyle = "#0EA5E9";
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = "#FFFFFF";
            ctx.stroke();
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "bold 8.5px sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(p.label, p.x, p.y);
          }
        }
        ctx.restore();
      }
    }

    if (!cornerMode && cropRect && cropRect.w > 0.01 && cropRect.h > 0.01) {
      const rx = cropRect.x * drawW;
      const ry = cropRect.y * drawH;
      const rw = cropRect.w * drawW;
      const rh = cropRect.h * drawH;

      // Darken outer region
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.52)";
      ctx.fillRect(0, 0, drawW, ry);
      ctx.fillRect(0, ry + rh, drawW, drawH - (ry + rh));
      ctx.fillRect(0, ry, rx, rh);
      ctx.fillRect(rx + rw, ry, drawW - (rx + rw), rh);

      // Selection border & corner markers
      ctx.strokeStyle = "#F97316";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);

      // Solid corners
      const corner = Math.min(16, rw * 0.25, rh * 0.25);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 3;
      const drawCorner = (x: number, y: number, dx: number, dy: number) => {
        ctx.beginPath();
        ctx.moveTo(x + dx * corner, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + dy * corner);
        ctx.stroke();
      };
      drawCorner(rx, ry, 1, 1);
      drawCorner(rx + rw, ry, -1, 1);
      drawCorner(rx, ry + rh, 1, -1);
      drawCorner(rx + rw, ry + rh, -1, -1);
      ctx.restore();
    }
  }, [cornerMode, cornerQuad, cropRect]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas, imgVersion]);

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (cornerMode && cornerQuad && onCornerQuadChange) {
      const keys: CornerKey[] = ["topLeft", "topRight", "bottomRight", "bottomLeft"];
      let nearest: CornerKey | null = null;
      let bestDist = 0.09;
      for (const k of keys) {
        const d = Math.hypot(cornerQuad[k].x - pt.x, cornerQuad[k].y - pt.y);
        if (d < bestDist) {
          bestDist = d;
          nearest = k;
        }
      }
      if (nearest) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragCornerRef.current = nearest;
        onCornerQuadChange({
          ...cornerQuad,
          [nearest]: pt,
          touchesBorder: false,
          allDetected: true,
        });
      }
      return;
    }

    if (!cropMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = pt;
    onCropRectChange({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (cornerMode && dragCornerRef.current && cornerQuad && onCornerQuadChange) {
      const key = dragCornerRef.current;
      onCornerQuadChange({
        ...cornerQuad,
        [key]: pt,
      });
      return;
    }

    if (!cropMode || !dragStartRef.current) return;
    const start = dragStartRef.current;
    onCropRectChange({
      x: Math.min(start.x, pt.x),
      y: Math.min(start.y, pt.y),
      w: Math.abs(pt.x - start.x),
      h: Math.abs(pt.y - start.y),
    });
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
    dragCornerRef.current = null;
  };

  return (
    <div className="relative flex min-h-[280px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-950/95 p-2">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`max-h-[460px] w-auto max-w-full rounded-lg shadow-lg touch-none ${
          cornerMode ? "cursor-move" : cropMode ? "cursor-crosshair" : "cursor-default"
        }`}
      />
      {cornerMode ? (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-sky-950/90 px-2.5 py-1 text-[11px] font-semibold text-sky-200 shadow">
          Seret 4 titik biru (TL, TR, BR, BL) ke sudut paspor lalu klik Koreksi Perspektif
        </div>
      ) : (
        cropMode && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-slate-900/85 px-2.5 py-1 text-[11px] font-semibold text-orange-300 shadow">
            Drag kotak langsung di atas pas foto wajah pada paspor
          </div>
        )
      )}
    </div>
  );
}

/* ============================================================================
   MAIN PASSPORT SCANNER & MANIFEST MODULE
   ============================================================================ */

export function PassportScannerModule({
  groups = [],
  onSyncRecordsToErp,
  onToast,
}: PassportScannerModuleProps) {
  const [records, setRecords] = useState<PassportManifestRecord[]>(() =>
    loadPassportManifest()
  );
  const [queue, setQueue] = useState<PassportQueueItem[]>([]);
  const [selectedQueueId, setSelectedQueueId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [importingFiles, setImportingFiles] = useState(false);
  const [importStatusText, setImportStatusText] = useState("");
  const [compression, setCompression] = useState<CompressionSettings>(
    PASSPORT_DEFAULT_COMPRESSION
  );
  const [compressingAll, setCompressingAll] = useState(false);
  const [cropMode, setCropMode] = useState(true);
  const [cornerMode, setCornerMode] = useState(false);
  const [qualityBusy, setQualityBusy] = useState(false);
  const [liveCropPreview, setLiveCropPreview] = useState<string | null>(null);
  const [scanningAll, setScanningAll] = useState(false);
  const [autoScanOnUpload, setAutoScanOnUpload] = useState(true);
  const [autoCropBusy, setAutoCropBusy] = useState(false);
  const [formDraft, setFormDraft] = useState<PassportFormDraft>(() => {
    const existing = loadPassportManifest().find(
      (r) => r.passportNumber.toUpperCase() === PRELOADED_PASSPORT_RECORD.passportNumber
    );
    const draft = recordToFormDraft(existing || PRELOADED_PASSPORT_RECORD);
    if (!existing) draft.editingId = null;
    return draft;
  });
  const [mrzPasteInput, setMrzPasteInput] = useState(
    `${PRELOADED_PASSPORT_RECORD.mrzLine1}\n${PRELOADED_PASSPORT_RECORD.mrzLine2}`
  );
  const [zipBusy, setZipBusy] = useState(false);
  const [zipStatus, setZipStatus] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncGroupId, setSyncGroupId] = useState<string>(
    groups[0] ? String(groups[0].id) : ""
  );
  const [search, setSearch] = useState("");
  const [editingRecord, setEditingRecord] = useState<PassportManifestRecord | null>(
    null
  );
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const [saveStateLabel, setSaveStateLabel] = useState<string>("Tersimpan lokal");
  const manifestSel = useTableSelection<string>();

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (showPrintModal) {
      document.body.classList.add("print-passport-manifest");
    } else {
      document.body.classList.remove("print-passport-manifest");
    }
    return () => {
      document.body.classList.remove("print-passport-manifest");
    };
  }, [showPrintModal]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<PassportQueueItem[]>([]);
  queueRef.current = queue;
  const recordsRef = useRef<PassportManifestRecord[]>([]);
  recordsRef.current = records;
  const selectedQueueIdRef = useRef<string | null>(null);
  selectedQueueIdRef.current = selectedQueueId;

  const notify = useCallback(
    (msg: string) => {
      onToast?.(msg);
    },
    [onToast]
  );

  // Hydrate the pre-loaded NUR FALAH SYARIF (X5291130) passport preview upright (90° CW)
  // with auto-cropped face photo & compressed size once on mount — ZERO OCR wait.
  const preloadedHydratedRef = useRef(false);
  useEffect(() => {
    if (preloadedHydratedRef.current) return;
    preloadedHydratedRef.current = true;
    let active = true;
    (async () => {
      try {
        const resp = await fetch(PRELOADED_PASSPORT_ASSET_URL);
        if (!resp.ok) return;
        const blob = await resp.blob();
        const rawDataUrl = await readFileAsDataUrl(
          new File([blob], PRELOADED_PASSPORT_RECORD.sourceFileName, {
            type: blob.type || "image/png",
          })
        );
        if (!active) return;

        // Rotate 90° clockwise so the sideways Indonesian e-passport sits upright
        const uprightDataUrl = await rotateImageByDegrees(rawDataUrl, 90);
        if (!active) return;

        const [compressed, detected, qualityReport] = await Promise.all([
          compressImageDataUrl(uprightDataUrl, PASSPORT_DEFAULT_COMPRESSION),
          detectAndCropPassportPhoto(uprightDataUrl, 0.92).catch(() => null),
          analyzePassportImageQuality(uprightDataUrl).catch(() => null),
        ]);
        if (!active) return;

        const parsedPreload = {
          pageKind: "IDENTITAS" as const,
          passportNumber: PRELOADED_PASSPORT_RECORD.passportNumber,
          fullName: PRELOADED_PASSPORT_RECORD.fullName,
          endorsementName: PRELOADED_PASSPORT_RECORD.endorsementName,
          nationality: PRELOADED_PASSPORT_RECORD.nationality,
          gender: PRELOADED_PASSPORT_RECORD.gender,
          placeOfBirth: PRELOADED_PASSPORT_RECORD.placeOfBirth,
          dateOfBirth: PRELOADED_PASSPORT_RECORD.dateOfBirth,
          issueDate: PRELOADED_PASSPORT_RECORD.issueDate,
          expiryDate: PRELOADED_PASSPORT_RECORD.expiryDate,
          issuingOffice: PRELOADED_PASSPORT_RECORD.issuingOffice,
          registrationNo: PRELOADED_PASSPORT_RECORD.registrationNo,
          personalNumber: PRELOADED_PASSPORT_RECORD.personalNumber || "",
          mrzLine1: PRELOADED_PASSPORT_RECORD.mrzLine1,
          mrzLine2: PRELOADED_PASSPORT_RECORD.mrzLine2,
          mrzValid: true,
          checks: {
            passportNoOk: true,
            dobOk: true,
            expiryOk: true,
            compositeOk: true,
            personalNoOk: true,
          },
        };

        const qItem: PassportQueueItem = {
          id: PRELOADED_PASSPORT_RECORD.queueItemId || "preload-q-x5291130",
          sourceGroupId: "preload-x5291130",
          fileName: PRELOADED_PASSPORT_RECORD.sourceFileName,
          mimeType: blob.type || "image/png",
          pageNumber: 1,
          totalPages: 1,
          originalBytes: blob.size,
          originalBlob: blob,
          originalDataUrl: rawDataUrl,
          workingDataUrl: uprightDataUrl,
          rotationDeg: 90,
          reducedDataUrl: compressed.dataUrl,
          reducedBytes: compressed.byteSize,
          cropRect: detected?.rect || null,
          cropPhotoDataUrl: detected?.cropDataUrl || null,
          ocrStatus: "DONE",
          ocrProgress: 100,
          ocrMessage: "MRZ Valid · Pre-load otomatis",
          pageKind: "IDENTITAS",
          rawText: `${PRELOADED_PASSPORT_RECORD.mrzLine1}\n${PRELOADED_PASSPORT_RECORD.mrzLine2}`,
          parsed: parsedPreload,
          qualityReport,
          cornerOverride: null,
        };

        setQueue((prev) => (prev.length > 0 ? prev : [qItem]));
        setSelectedQueueId((cur) => cur || qItem.id);
        if (detected?.cropDataUrl) {
          setLiveCropPreview((cur) => cur || detected.cropDataUrl);
        }

        // Attach preview/crop/size to the preloaded manifest row & form draft if still active
        setRecords((prev) => {
          const idx = prev.findIndex(
            (r) =>
              r.passportNumber.toUpperCase() ===
              PRELOADED_PASSPORT_RECORD.passportNumber
          );
          if (idx === -1) return prev;
          const cur = prev[idx];
          if (cur.cropPhotoDataUrl && cur.reducedImageDataUrl) return prev;
          const next = [...prev];
          next[idx] = {
            ...cur,
            queueItemId: qItem.id,
            originalBytes: cur.originalBytes || blob.size,
            reducedBytes: cur.reducedBytes || compressed.byteSize,
            reducedImageDataUrl: cur.reducedImageDataUrl || compressed.dataUrl,
            cropPhotoDataUrl: cur.cropPhotoDataUrl || detected?.cropDataUrl,
          };
          return next;
        });

        setFormDraft((prev) => {
          if (
            prev.passportNumber.toUpperCase() !==
            PRELOADED_PASSPORT_RECORD.passportNumber
          ) {
            return prev;
          }
          return {
            ...prev,
            queueItemId: prev.queueItemId || qItem.id,
            originalBytes: prev.originalBytes || blob.size,
            reducedBytes: prev.reducedBytes || compressed.byteSize,
            reducedImageDataUrl: prev.reducedImageDataUrl || compressed.dataUrl,
            cropPhotoDataUrl: prev.cropPhotoDataUrl || detected?.cropDataUrl || null,
          };
        });
      } catch {
        // Ignore if asset isn't accessible in offline/test context
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const applyParsedMrzInput = useCallback(
    (rawInput: string) => {
      const raw = rawInput.trim();
      if (!raw) {
        notify("Tempel 2 baris MRZ (44 karakter/baris) atau 1 baris gabungan 88 karakter.");
        return;
      }
      const parsedMrz = extractMrzTd3(raw);
      if (!parsedMrz) {
        notify("Format MRZ TD3 tidak dikenali. Pastikan berisi baris P<IDN... dan baris ke-2 (88 karakter).");
        return;
      }
      setFormDraft((prev) => ({
        ...prev,
        passportNumber: parsedMrz.passportNumber || prev.passportNumber,
        fullName: parsedMrz.fullName || prev.fullName,
        nationality: normalizeNationalityCode(
          parsedMrz.nationality || prev.nationality || "ID"
        ),
        gender: parsedMrz.gender || prev.gender,
        dateOfBirth: parsedMrz.dateOfBirth
          ? isoToPassportDisplayDate(parsedMrz.dateOfBirth)
          : prev.dateOfBirth,
        expiryDate: parsedMrz.expiryDate
          ? isoToPassportDisplayDate(parsedMrz.expiryDate)
          : prev.expiryDate,
        personalNumber: parsedMrz.personalNumber || prev.personalNumber,
        mrzLine1: parsedMrz.line1,
        mrzLine2: parsedMrz.line2,
        mrzValid: parsedMrz.mrzValid,
        mrzChecks: parsedMrz.checks,
      }));
      notify(
        parsedMrz.mrzValid
          ? `MRZ Valid: ${parsedMrz.fullName || parsedMrz.passportNumber} (semua check digit cocok).`
          : "MRZ terbaca — Perlu Cek Manual (ada check digit yang tidak cocok)."
      );
    },
    [notify]
  );

  const handleParseManualMrz = useCallback(() => {
    applyParsedMrzInput(mrzPasteInput);
  }, [applyParsedMrzInput, mrzPasteInput]);

  // Auto-save manifest to LocalStorage on every change
  useEffect(() => {
    const res = savePassportManifest(records);
    if (res.ok) {
      setSaveStateLabel(
        res.strippedImages
          ? "Tersimpan (teks ringkas)"
          : `Auto-saved ${new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`
      );
    } else {
      setSaveStateLabel("Penyimpanan browser penuh");
    }
  }, [records]);

  const selectedItem = useMemo(
    () => queue.find((q) => q.id === selectedQueueId) || queue[0] || null,
    [queue, selectedQueueId]
  );

  // Keep live crop preview synced when user adjusts rectangle
  useEffect(() => {
    let active = true;
    if (
      !selectedItem ||
      !selectedItem.cropRect ||
      selectedItem.cropRect.w < 0.02 ||
      selectedItem.cropRect.h < 0.02
    ) {
      setLiveCropPreview(selectedItem?.cropPhotoDataUrl || null);
      return;
    }
    const timer = window.setTimeout(() => {
      cropImageDataUrl(selectedItem.workingDataUrl, selectedItem.cropRect!, 0.9)
        .then((url) => {
          if (active) setLiveCropPreview(url);
        })
        .catch(() => {
          if (active) setLiveCropPreview(null);
        });
    }, 90);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [selectedItem]);

  // Aggregate size statistics (Asli vs Reduced)
  const sizeStats = useMemo(() => {
    const originalTotal = queue.reduce((s, q) => s + (q.originalBytes || 0), 0);
    const reducedTotal = queue.reduce((s, q) => s + (q.reducedBytes || 0), 0);
    const savedPct =
      originalTotal > 0
        ? Math.max(0, Math.round(((originalTotal - reducedTotal) / originalTotal) * 100))
        : 0;
    return { originalTotal, reducedTotal, savedPct };
  }, [queue]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      [
        r.passportNumber,
        r.fullName,
        r.endorsementName,
        r.nationality,
        r.placeOfBirth,
        r.issuingOffice,
        r.registrationNo,
        r.personalNumber || "",
        r.sourceFileName,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [records, search]);

  const mrzValidCount = useMemo(
    () => records.filter((r) => r.mrzValid === true).length,
    [records]
  );

  const syncFormFromQueueItem = useCallback((item: PassportQueueItem) => {
    const p = item.parsed;
    const allRecs = recordsRef.current;
    const matched =
      allRecs.find((r) => r.queueItemId === item.id) ||
      (p?.passportNumber
        ? allRecs.find(
            (r) =>
              r.passportNumber &&
              r.passportNumber.toUpperCase() === p.passportNumber.toUpperCase()
          )
        : undefined) ||
      (p?.pageKind === "ENDORSEMENT" ||
      item.pageKind === "ENDORSEMENT" ||
      (!p?.mrzLine1 && Boolean(p?.endorsementName))
        ? allRecs.find((r) => r.sourceFileName === item.fileName) ||
          (p?.endorsementName
            ? findBestEndorsementMatch(allRecs, p.endorsementName)?.record
            : undefined)
        : undefined);

    setFormDraft({
      editingId: matched?.id || null,
      queueItemId: matched?.queueItemId || item.id,
      sourceFileName: matched?.sourceFileName || item.fileName,
      sourcePageNumber: matched?.sourcePageNumber ?? item.pageNumber,
      passportNumber: p?.passportNumber || matched?.passportNumber || "",
      nationality: normalizeNationalityCode(
        p?.nationality || matched?.nationality || "ID"
      ),
      fullName: p?.fullName || matched?.fullName || "",
      endorsementName: p?.endorsementName || matched?.endorsementName || "",
      gender: p?.gender || matched?.gender || "P",
      placeOfBirth: p?.placeOfBirth || matched?.placeOfBirth || "",
      dateOfBirth: isoToPassportDisplayDate(p?.dateOfBirth || matched?.dateOfBirth || ""),
      issueDate: isoToPassportDisplayDate(p?.issueDate || matched?.issueDate || ""),
      expiryDate: isoToPassportDisplayDate(p?.expiryDate || matched?.expiryDate || ""),
      issuingOffice: p?.issuingOffice || matched?.issuingOffice || "",
      registrationNo: p?.registrationNo || matched?.registrationNo || "",
      personalNumber: p?.personalNumber || matched?.personalNumber || "",
      cropPhotoDataUrl: item.cropPhotoDataUrl || matched?.cropPhotoDataUrl || null,
      mrzLine1: p?.mrzLine1 || matched?.mrzLine1 || "",
      mrzLine2: p?.mrzLine2 || matched?.mrzLine2 || "",
      mrzValid:
        p?.mrzValid !== undefined && p?.mrzValid !== null
          ? p.mrzValid
          : matched?.mrzValid ?? null,
      mrzChecks: p?.mrzLine1 ? p.checks : matched?.mrzChecks,
      originalBytes: item.originalBytes || matched?.originalBytes,
      reducedBytes: item.reducedBytes || matched?.reducedBytes,
      reducedImageDataUrl: item.reducedDataUrl || matched?.reducedImageDataUrl,
    });
    const nextL1 = p?.mrzLine1 || matched?.mrzLine1 || "";
    const nextL2 = p?.mrzLine2 || matched?.mrzLine2 || "";
    setMrzPasteInput(nextL1 && nextL2 ? `${nextL1}\n${nextL2}` : nextL1);
  }, []);

  const mergeParsedIntoRecords = useCallback(
    (item: PassportQueueItem) => {
      const parsed = item.parsed;
      if (!parsed) return;
      const nowIso = new Date().toISOString();

      setRecords((prev) => {
        // 1. If this queue item already has a row, update it
        const byQueueIdx = prev.findIndex((r) => r.queueItemId === item.id);
        if (byQueueIdx >= 0) {
          const cur = prev[byQueueIdx];
          const next = [...prev];
          next[byQueueIdx] = {
            ...cur,
            passportNumber: parsed.passportNumber || cur.passportNumber,
            fullName: parsed.fullName || cur.fullName,
            endorsementName: parsed.endorsementName || cur.endorsementName,
            nationality: normalizeNationalityCode(
              parsed.nationality || cur.nationality || "ID"
            ),
            gender: parsed.gender || cur.gender,
            placeOfBirth: parsed.placeOfBirth || cur.placeOfBirth,
            dateOfBirth: parsed.dateOfBirth || cur.dateOfBirth,
            issueDate: parsed.issueDate || cur.issueDate,
            expiryDate: parsed.expiryDate || cur.expiryDate,
            issuingOffice: parsed.issuingOffice || cur.issuingOffice,
            registrationNo: parsed.registrationNo || cur.registrationNo,
            personalNumber: parsed.personalNumber || cur.personalNumber,
            mrzLine1: parsed.mrzLine1 || cur.mrzLine1,
            mrzLine2: parsed.mrzLine2 || cur.mrzLine2,
            mrzValid: parsed.mrzValid !== null ? parsed.mrzValid : cur.mrzValid,
            mrzChecks: parsed.mrzLine1 ? parsed.checks : cur.mrzChecks,
            cropPhotoDataUrl: item.cropPhotoDataUrl || cur.cropPhotoDataUrl,
            reducedImageDataUrl: item.reducedDataUrl || cur.reducedImageDataUrl,
            originalBytes: item.originalBytes,
            reducedBytes: item.reducedBytes,
            updatedAt: nowIso,
          };
          return next;
        }

        // 2. If it's an ENDORSEMENT page, attach to matching passport, same source PDF,
        // or progressively match by word 1, word 2, word 3, ... of Nama Lengkap
        if (parsed.pageKind === "ENDORSEMENT" || (!parsed.mrzLine1 && parsed.endorsementName)) {
          let matchIdx = prev.findIndex(
            (r) =>
              (parsed.passportNumber &&
                r.passportNumber.toUpperCase() === parsed.passportNumber.toUpperCase()) ||
              r.sourceFileName === item.fileName
          );
          let matchNote = `Endorsement hal. ${item.pageNumber}`;
          if (matchIdx < 0 && parsed.endorsementName) {
            const nameMatch = findBestEndorsementMatch(prev, parsed.endorsementName);
            if (nameMatch) {
              matchIdx = nameMatch.index;
              const wordLabel =
                nameMatch.matchedWords > 1
                  ? `1–${nameMatch.matchedWords}`
                  : "1";
              matchNote = `Endorsement hal. ${item.pageNumber} (cocok kata ${wordLabel})`;
            }
          }
          if (matchIdx >= 0) {
            const cur = prev[matchIdx];
            const next = [...prev];
            next[matchIdx] = {
              ...cur,
              endorsementName: parsed.endorsementName || cur.endorsementName,
              issuingOffice: parsed.issuingOffice || cur.issuingOffice,
              registrationNo: parsed.registrationNo || cur.registrationNo,
              notes: cur.notes ? `${cur.notes}; ${matchNote}` : matchNote,
              updatedAt: nowIso,
            };
            return next;
          }
        }

        // 3. Otherwise if passport number matches an existing row, enrich it
        if (parsed.passportNumber) {
          const matchPassIdx = prev.findIndex(
            (r) =>
              r.passportNumber &&
              r.passportNumber.toUpperCase() === parsed.passportNumber.toUpperCase()
          );
          if (matchPassIdx >= 0) {
            const cur = prev[matchPassIdx];
            const next = [...prev];
            next[matchPassIdx] = {
              ...cur,
              queueItemId: cur.queueItemId || item.id,
              fullName: parsed.fullName || cur.fullName,
              endorsementName: parsed.endorsementName || cur.endorsementName,
              nationality: normalizeNationalityCode(
                parsed.nationality || cur.nationality || "ID"
              ),
              gender: parsed.gender || cur.gender,
              placeOfBirth: parsed.placeOfBirth || cur.placeOfBirth,
              dateOfBirth: parsed.dateOfBirth || cur.dateOfBirth,
              issueDate: parsed.issueDate || cur.issueDate,
              expiryDate: parsed.expiryDate || cur.expiryDate,
              issuingOffice: parsed.issuingOffice || cur.issuingOffice,
              registrationNo: parsed.registrationNo || cur.registrationNo,
              personalNumber: parsed.personalNumber || cur.personalNumber,
              mrzLine1: parsed.mrzLine1 || cur.mrzLine1,
              mrzLine2: parsed.mrzLine2 || cur.mrzLine2,
              mrzValid: parsed.mrzValid !== null ? parsed.mrzValid : cur.mrzValid,
              mrzChecks: parsed.mrzLine1 ? parsed.checks : cur.mrzChecks,
              cropPhotoDataUrl: item.cropPhotoDataUrl || cur.cropPhotoDataUrl,
              reducedImageDataUrl: item.reducedDataUrl || cur.reducedImageDataUrl,
              updatedAt: nowIso,
            };
            return next;
          }
        }

        // 4. Create new manifest record
        const created: PassportManifestRecord = {
          id: `pax-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          queueItemId: item.id,
          sourceFileName: item.fileName,
          sourcePageNumber: item.pageNumber,
          passportNumber: parsed.passportNumber,
          fullName: parsed.fullName,
          endorsementName: parsed.endorsementName,
          nationality: normalizeNationalityCode(parsed.nationality || "ID"),
          gender: parsed.gender,
          placeOfBirth: parsed.placeOfBirth,
          dateOfBirth: parsed.dateOfBirth,
          issueDate: parsed.issueDate,
          expiryDate: parsed.expiryDate,
          issuingOffice: parsed.issuingOffice,
          registrationNo: parsed.registrationNo,
          personalNumber: parsed.personalNumber || undefined,
          mrzLine1: parsed.mrzLine1,
          mrzLine2: parsed.mrzLine2,
          mrzValid: parsed.mrzValid,
          mrzChecks: parsed.mrzLine1 ? parsed.checks : undefined,
          cropPhotoDataUrl: item.cropPhotoDataUrl || undefined,
          reducedImageDataUrl: item.reducedDataUrl || undefined,
          originalBytes: item.originalBytes,
          reducedBytes: item.reducedBytes,
          updatedAt: nowIso,
        };
        return [...prev, created];
      });
    },
    []
  );

  const runOcrForQueueItem = useCallback(
    async (itemId: string, itemOverride?: PassportQueueItem) => {
      const target = itemOverride || queueRef.current.find((q) => q.id === itemId);
      if (!target) return;

      setQueue((prev) =>
        prev.map((q) =>
          q.id === itemId
            ? { ...q, ocrStatus: "PROCESSING", ocrProgress: 5, ocrMessage: "Memulai OCR..." }
            : q
        )
      );

      try {
        const result = await runPassportOcr(target.workingDataUrl, (pct, message) => {
          setQueue((prev) =>
            prev.map((q) =>
              q.id === itemId ? { ...q, ocrProgress: pct, ocrMessage: message } : q
            )
          );
        });

        // If OCR auto-rotated a sideways/upside-down passport, keep the upright image
        const uprightDataUrl = result.workingDataUrl || target.workingDataUrl;
        const appliedRot = result.rotatedByDeg || 0;
        let reducedDataUrl = target.reducedDataUrl;
        let reducedBytes = target.reducedBytes;
        if (appliedRot > 0) {
          try {
            const recompressed = await compressImageDataUrl(
              uprightDataUrl,
              compression
            );
            reducedDataUrl = recompressed.dataUrl;
            reducedBytes = recompressed.byteSize;
          } catch {
            // Keep existing compressed image if re-compression fails
          }
        }

        // Auto-crop face portrait automatically on IDENTITAS pages (skip tight MRZ-only strips)
        let autoCropRect: PassportCropRect | null =
          appliedRot > 0 ? null : target.cropRect;
        let autoCropUrl: string | null =
          appliedRot > 0 ? null : target.cropPhotoDataUrl;
        if (
          result.parsed.pageKind === "IDENTITAS" &&
          !autoCropUrl &&
          !result.isMrzStrip
        ) {
          try {
            const detected = await detectAndCropPassportPhoto(uprightDataUrl, 0.92);
            autoCropRect = detected.rect;
            autoCropUrl = detected.cropDataUrl;
          } catch {
            // Leave crop empty if auto-detection encounters an image error
          }
        }

        const isEndorsement =
          result.parsed.pageKind === "ENDORSEMENT" ||
          (!result.parsed.mrzLine1 && Boolean(result.parsed.endorsementName));

        const endorsementDirectMatch = isEndorsement
          ? recordsRef.current.find(
              (r) =>
                (result.parsed.passportNumber &&
                  r.passportNumber.toUpperCase() ===
                    result.parsed.passportNumber.toUpperCase()) ||
                r.sourceFileName === target.fileName
            )
          : undefined;
        const endorsementNameMatch =
          isEndorsement && !endorsementDirectMatch && result.parsed.endorsementName
            ? findBestEndorsementMatch(recordsRef.current, result.parsed.endorsementName)
            : null;
        const endorsementMatchedRecord =
          endorsementDirectMatch || endorsementNameMatch?.record;

        const baseStatus = result.parsed.mrzValid
          ? "MRZ Valid"
          : isEndorsement
          ? endorsementMatchedRecord
            ? `Endorsement tersinkron: ${endorsementMatchedRecord.fullName || endorsementMatchedRecord.passportNumber}`
            : "Endorsement terdeteksi"
          : "Selesai (periksa hasil)";

        const updatedItem: PassportQueueItem = {
          ...target,
          workingDataUrl: uprightDataUrl,
          rotationDeg: (target.rotationDeg + appliedRot) % 360,
          reducedDataUrl,
          reducedBytes,
          ocrStatus: "DONE",
          ocrProgress: 100,
          ocrMessage:
            appliedRot > 0 ? `${baseStatus} · Auto-rotasi ${appliedRot}°` : baseStatus,
          pageKind: result.parsed.pageKind,
          rawText: result.rawText,
          parsed: result.parsed,
          cropRect: autoCropRect,
          cropPhotoDataUrl: autoCropUrl,
        };

        setQueue((prev) =>
          prev.map((q) => (q.id === itemId ? updatedItem : q))
        );

        if (
          updatedItem.parsed?.passportNumber ||
          updatedItem.parsed?.fullName ||
          updatedItem.parsed?.endorsementName
        ) {
          mergeParsedIntoRecords(updatedItem);
        }

        if (isEndorsement && result.parsed.endorsementName) {
          if (endorsementNameMatch) {
            const wordRange =
              endorsementNameMatch.matchedWords > 1
                ? `1–${endorsementNameMatch.matchedWords}`
                : "1";
            notify(
              `Endorsement "${result.parsed.endorsementName}" disinkronkan ke ${endorsementNameMatch.record.fullName} (cocok kata ${wordRange}).`
            );
          } else if (endorsementDirectMatch) {
            notify(
              `Endorsement "${result.parsed.endorsementName}" disinkronkan ke ${endorsementDirectMatch.fullName || endorsementDirectMatch.passportNumber}.`
            );
          } else {
            notify(
              `Endorsement "${result.parsed.endorsementName}" belum menemukan 1 kecocokan unik di manifest.`
            );
          }
        }

        // Sync Form Data Paspor if this is the active item, IDENTITAS, or an endorsement matching a record
        const isActive =
          selectedQueueIdRef.current === itemId || !selectedQueueIdRef.current;
        if (isActive || updatedItem.pageKind === "IDENTITAS") {
          setSelectedQueueId((cur) => cur || itemId);
          syncFormFromQueueItem(updatedItem);
          if (autoCropUrl && isActive) {
            setLiveCropPreview(autoCropUrl);
          }
        } else if (isEndorsement && updatedItem.parsed?.endorsementName) {
          setFormDraft((prev) => {
            const matchesCurrent =
              (endorsementMatchedRecord &&
                prev.editingId === endorsementMatchedRecord.id) ||
              prev.sourceFileName === updatedItem.fileName ||
              (updatedItem.parsed?.passportNumber &&
                prev.passportNumber.toUpperCase() ===
                  updatedItem.parsed.passportNumber.toUpperCase());
            if (matchesCurrent) {
              return {
                ...prev,
                endorsementName:
                  updatedItem.parsed?.endorsementName || prev.endorsementName,
                issuingOffice:
                  prev.issuingOffice || updatedItem.parsed?.issuingOffice || "",
                registrationNo:
                  prev.registrationNo || updatedItem.parsed?.registrationNo || "",
              };
            }
            return prev;
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "OCR gagal diproses.";
        setQueue((prev) =>
          prev.map((q) =>
            q.id === itemId
              ? { ...q, ocrStatus: "ERROR", ocrProgress: 0, ocrMessage: msg }
              : q
          )
        );
        notify(`OCR gagal (${target.fileName}): ${msg}`);
      }
    },
    [compression, mergeParsedIntoRecords, notify, syncFormFromQueueItem]
  );

  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (!files.length) return;

      const errors: string[] = [];
      const accepted: File[] = [];

      for (const f of files) {
        if (f.size > PASSPORT_MAX_FILE_BYTES) {
          errors.push(
            `"${f.name}" ditolak (${formatBytesCompact(f.size)}) — melebihi batas maksimal 20 MB per file.`
          );
          continue;
        }
        if (!isSupportedPassportFile(f)) {
          errors.push(
            `"${f.name}" tidak didukung. Gunakan JPG, PNG, WEBP, PDF multi-halaman, atau ZIP.`
          );
          continue;
        }
        accepted.push(f);
      }

      if (!accepted.length) {
        setUploadErrors(errors);
        if (errors.length) notify(errors[0]);
        return;
      }

      setImportingFiles(true);
      const newItems: PassportQueueItem[] = [];

      try {
        // Unpack any uploaded ZIP archives first
        const expandedFiles: File[] = [];
        for (const f of accepted) {
          if (isZipFile(f)) {
            const unpacked = await extractSupportedFilesFromZip(f, (txt) =>
              setImportStatusText(txt)
            );
            expandedFiles.push(...unpacked.files);
            if (unpacked.skipped.length) {
              errors.push(...unpacked.skipped.slice(0, 6));
            }
            if (!unpacked.files.length) {
              errors.push(
                `"${f.name}" tidak berisi file JPG, PNG, WEBP, atau PDF yang didukung.`
              );
            }
          } else {
            expandedFiles.push(f);
          }
        }

        setUploadErrors(errors);

        for (const file of expandedFiles) {
          const groupId = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const isPdf =
            file.type.toLowerCase() === "application/pdf" ||
            /\.pdf$/i.test(file.name);

          if (isPdf) {
            setImportStatusText(`Merender halaman PDF: ${file.name}...`);
            const pages = await renderPdfPagesToImages(file, (p, total) => {
              setImportStatusText(`Merender ${file.name} (Hal. ${p}/${total})...`);
            });
            for (const pg of pages) {
              const reduced = await compressImageDataUrl(pg.dataUrl, compression);
              // Hint page kind from Indonesian standard booklet layout (p2–3 bio, p4–5 endorsement)
              const inferredKind: PassportPageKind =
                pg.pageNumber === 4 || pg.pageNumber === 5
                  ? "ENDORSEMENT"
                  : pg.pageNumber === 2 || pg.pageNumber === 3 || pg.totalPages === 1
                  ? "IDENTITAS"
                  : "LAINNYA";
              newItems.push({
                id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                fileName: file.name,
                sourceGroupId: groupId,
                pageNumber: pg.pageNumber,
                totalPages: pg.totalPages,
                mimeType: "application/pdf",
                pageKind: inferredKind,
                originalDataUrl: pg.dataUrl,
                originalBytes: Math.max(
                  pg.byteSize,
                  Math.round(file.size / Math.max(1, pages.length))
                ),
                originalBlob: file,
                workingDataUrl: pg.dataUrl,
                rotationDeg: 0,
                reducedDataUrl: reduced.dataUrl,
                reducedBytes: reduced.byteSize,
                cropRect: null,
                cropPhotoDataUrl: null,
                ocrStatus: "IDLE",
                ocrProgress: 0,
                ocrMessage: autoScanOnUpload ? "Menunggu baca otomatis..." : "Siap dipindai",
                rawText: "",
                parsed: null,
              });
            }
          } else {
            setImportStatusText(`Memuat & mengompresi gambar: ${file.name}...`);
            const dataUrl = await readFileAsDataUrl(file);
            const reduced = await compressImageDataUrl(dataUrl, compression);
            newItems.push({
              id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              fileName: file.name,
              sourceGroupId: groupId,
              pageNumber: 1,
              totalPages: 1,
              mimeType: file.type || "image/jpeg",
              pageKind: "IDENTITAS",
              originalDataUrl: dataUrl,
              originalBytes: file.size,
              originalBlob: file,
              workingDataUrl: dataUrl,
              rotationDeg: 0,
              reducedDataUrl: reduced.dataUrl,
              reducedBytes: reduced.byteSize,
              cropRect: null,
              cropPhotoDataUrl: null,
              ocrStatus: "IDLE",
              ocrProgress: 0,
              ocrMessage: autoScanOnUpload ? "Menunggu baca otomatis..." : "Siap dipindai",
              rawText: "",
              parsed: null,
            });
          }
        }

        if (newItems.length) {
          setQueue((prev) => [...prev, ...newItems]);
          setSelectedQueueId(newItems[0].id);
          selectedQueueIdRef.current = newItems[0].id;
          notify(
            autoScanOnUpload
              ? `${newItems.length} halaman masuk antrean — membaca paspor & auto-crop pas foto otomatis...`
              : `${newItems.length} halaman/gambar masuk antrean dari ${accepted.length} file.`
          );
          setImportingFiles(false);
          setImportStatusText("");

          // Phase 2: Pre-OCR image quality detection on every newly queued page
          const analyzedItems: PassportQueueItem[] = [];
          for (const item of newItems) {
            try {
              const qReport = await analyzePassportImageQuality(item.workingDataUrl);
              analyzedItems.push({
                ...item,
                qualityReport: qReport,
                ocrMessage:
                  qReport.status === "Failed"
                    ? "Kualitas gagal — perbaiki gambar dulu atau klik Baca Ulang OCR"
                    : item.ocrMessage,
              });
            } catch {
              analyzedItems.push(item);
            }
          }
          setQueue((prev) =>
            prev.map((q) => {
              const found = analyzedItems.find((a) => a.id === q.id);
              return found || q;
            })
          );

          if (autoScanOnUpload) {
            setScanningAll(true);
            let skippedFailed = 0;
            try {
              for (const item of analyzedItems) {
                if (item.qualityReport?.status === "Failed") {
                  skippedFailed += 1;
                  continue;
                }
                await runOcrForQueueItem(item.id, item);
              }
              if (skippedFailed > 0) {
                notify(
                  `${skippedFailed} halaman ditahan pra-OCR (status kualitas Failed). Perbaiki gambar sesuai instruksi sebelum OCR.`
                );
              } else {
                notify(
                  `Pembacaan otomatis & auto-crop selesai untuk ${analyzedItems.length} halaman.`
                );
              }
            } finally {
              setScanningAll(false);
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal memproses file upload.";
        setUploadErrors((prev) => [...prev, msg]);
        notify(msg);
      } finally {
        setImportingFiles(false);
        setImportStatusText("");
      }
    },
    [autoScanOnUpload, compression, notify, runOcrForQueueItem]
  );

  const handleRotateSelected = async (direction: "left" | "right") => {
    if (!selectedItem) return;
    try {
      const rotated = await rotateImageDataUrl(selectedItem.workingDataUrl, direction);
      const [reduced, qualityReport] = await Promise.all([
        compressImageDataUrl(rotated, compression),
        analyzePassportImageQuality(rotated).catch(() => null),
      ]);
      const delta = direction === "right" ? 90 : 270;
      setQueue((prev) =>
        prev.map((q) =>
          q.id === selectedItem.id
            ? {
                ...q,
                workingDataUrl: rotated,
                rotationDeg: (q.rotationDeg + delta) % 360,
                reducedDataUrl: reduced.dataUrl,
                reducedBytes: reduced.byteSize,
                cropRect: null,
                cornerOverride: null,
                qualityReport,
              }
            : q
        )
      );
      notify(
        `Gambar diputar 90° ke ${direction === "right" ? "kanan" : "kiri"}${
          qualityReport ? ` · Kualitas: ${qualityReport.status}` : ""
        }.`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal memutar gambar.");
    }
  };

  const handleCheckQualitySelected = async () => {
    if (!selectedItem) return;
    setQualityBusy(true);
    try {
      const qualityReport = await analyzePassportImageQuality(selectedItem.workingDataUrl);
      setQueue((prev) =>
        prev.map((q) =>
          q.id === selectedItem.id
            ? { ...q, qualityReport }
            : q
        )
      );
      notify(
        `Kualitas gambar: ${qualityReport.status} (Skor ${qualityReport.score}/100).`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal memeriksa kualitas gambar.");
    } finally {
      setQualityBusy(false);
    }
  };

  const handleAutoRotateSelected = async (degCw: 90 | 180 | 270) => {
    if (!selectedItem) return;
    setQualityBusy(true);
    try {
      const rotated = await rotateImageByDegrees(selectedItem.workingDataUrl, degCw);
      const [reduced, qualityReport] = await Promise.all([
        compressImageDataUrl(rotated, compression),
        analyzePassportImageQuality(rotated).catch(() => null),
      ]);
      setQueue((prev) =>
        prev.map((q) =>
          q.id === selectedItem.id
            ? {
                ...q,
                workingDataUrl: rotated,
                rotationDeg: (q.rotationDeg + degCw) % 360,
                reducedDataUrl: reduced.dataUrl,
                reducedBytes: reduced.byteSize,
                cropRect: null,
                cornerOverride: null,
                qualityReport,
              }
            : q
        )
      );
      notify(
        `Auto-rotasi ${degCw}° selesai${
          qualityReport ? ` · Kualitas: ${qualityReport.status} (${qualityReport.score}/100)` : ""
        }.`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal melakukan auto-rotasi.");
    } finally {
      setQualityBusy(false);
    }
  };

  const handleApplyPerspectiveSelected = async () => {
    if (!selectedItem) return;
    const activeQuad =
      selectedItem.cornerOverride || selectedItem.qualityReport?.corners;
    if (!activeQuad) {
      notify("Sudut dokumen belum tersedia. Klik Cek Kualitas terlebih dahulu.");
      return;
    }
    setQualityBusy(true);
    try {
      const warped = await applyPerspectiveCorrection(
        selectedItem.workingDataUrl,
        activeQuad
      );
      const [reduced, qualityReport] = await Promise.all([
        compressImageDataUrl(warped, compression),
        analyzePassportImageQuality(warped).catch(() => null),
      ]);
      setQueue((prev) =>
        prev.map((q) =>
          q.id === selectedItem.id
            ? {
                ...q,
                workingDataUrl: warped,
                reducedDataUrl: reduced.dataUrl,
                reducedBytes: reduced.byteSize,
                cropRect: null,
                cornerOverride: null,
                qualityReport,
              }
            : q
        )
      );
      setCornerMode(false);
      notify(
        `Koreksi perspektif selesai${
          qualityReport ? ` · Kualitas: ${qualityReport.status} (${qualityReport.score}/100)` : ""
        }.`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal menerapkan koreksi perspektif.");
    } finally {
      setQualityBusy(false);
    }
  };

  const handleAutoCropSelected = async () => {
    if (!selectedItem) {
      notify("Upload & pilih halaman identitas paspor terlebih dahulu.");
      return;
    }
    setAutoCropBusy(true);
    try {
      const detected = await detectAndCropPassportPhoto(
        selectedItem.workingDataUrl,
        0.92
      );
      setQueue((prev) =>
        prev.map((q) =>
          q.id === selectedItem.id
            ? {
                ...q,
                cropRect: detected.rect,
                cropPhotoDataUrl: detected.cropDataUrl,
              }
            : q
        )
      );
      setLiveCropPreview(detected.cropDataUrl);
      setFormDraft((prev) => ({ ...prev, cropPhotoDataUrl: detected.cropDataUrl }));
      setRecords((prev) =>
        prev.map((r) =>
          r.queueItemId === selectedItem.id ||
          (formDraft.passportNumber &&
            r.passportNumber.toUpperCase() ===
              formDraft.passportNumber.trim().toUpperCase())
            ? {
                ...r,
                cropPhotoDataUrl: detected.cropDataUrl,
                updatedAt: new Date().toISOString(),
              }
            : r
        )
      );
      notify("Pas foto wajah berhasil di-auto crop. Anda tetap dapat menggeser kotak di preview.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Auto crop pas foto gagal.");
    } finally {
      setAutoCropBusy(false);
    }
  };

  const handleSaveCrop = async () => {
    if (!selectedItem || !selectedItem.cropRect || selectedItem.cropRect.w < 0.02) {
      notify("Tarik kotak seleksi pada pas foto wajah terlebih dahulu.");
      return;
    }
    try {
      const croppedUrl = await cropImageDataUrl(
        selectedItem.workingDataUrl,
        selectedItem.cropRect,
        0.92
      );
      setQueue((prev) =>
        prev.map((q) =>
          q.id === selectedItem.id ? { ...q, cropPhotoDataUrl: croppedUrl } : q
        )
      );
      setFormDraft((prev) => ({ ...prev, cropPhotoDataUrl: croppedUrl }));
      // Sync cropped photo to any matching manifest record
      setRecords((prev) =>
        prev.map((r) =>
          r.queueItemId === selectedItem.id ||
          (selectedItem.parsed?.passportNumber &&
            r.passportNumber.toUpperCase() ===
              selectedItem.parsed.passportNumber.toUpperCase())
            ? { ...r, cropPhotoDataUrl: croppedUrl, updatedAt: new Date().toISOString() }
            : r
        )
      );
      setLiveCropPreview(croppedUrl);
      notify("Pas foto wajah berhasil dipotong & disimpan.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal memotong foto.");
    }
  };

  const handleResetCrop = () => {
    if (selectedItem) {
      setQueue((prev) =>
        prev.map((q) =>
          q.id === selectedItem.id
            ? { ...q, cropRect: null, cropPhotoDataUrl: null }
            : q
        )
      );
    }
    setLiveCropPreview(null);
    setFormDraft((prev) => ({ ...prev, cropPhotoDataUrl: null }));
    notify("Pas foto hasil crop direset.");
  };

  const handleDownloadCrop = async () => {
    const url =
      formDraft.cropPhotoDataUrl ||
      liveCropPreview ||
      selectedItem?.cropPhotoDataUrl;
    if (!url) {
      notify("Belum ada pas foto hasil crop untuk diunduh.");
      return;
    }
    const stem = sanitizeFileStem(
      `${formDraft.passportNumber || selectedItem?.parsed?.passportNumber || "PASPOR"}_${
        formDraft.fullName || selectedItem?.parsed?.fullName || "JAMAAH"
      }`
    );
    const res = await fetch(url);
    const blob = await res.blob();
    triggerBlobDownload(blob, `${stem}_foto.jpg`);
  };

  const handleSubmitFormDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const passportNo = formDraft.passportNumber.trim().toUpperCase();
    const name = formDraft.fullName.trim().toUpperCase();
    if (!passportNo || !name) {
      notify("No. Paspor dan Nama Lengkap wajib diisi.");
      return;
    }

    const cropUrl =
      formDraft.cropPhotoDataUrl ||
      liveCropPreview ||
      selectedItem?.cropPhotoDataUrl ||
      undefined;

    const recordId =
      formDraft.editingId ||
      `pax-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const savedRecord: PassportManifestRecord = {
      id: recordId,
      queueItemId: formDraft.queueItemId || selectedItem?.id || undefined,
      sourceFileName:
        formDraft.sourceFileName || selectedItem?.fileName || "INPUT MANUAL",
      sourcePageNumber: formDraft.sourcePageNumber ?? selectedItem?.pageNumber,
      passportNumber: passportNo,
      fullName: name,
      endorsementName: formDraft.endorsementName.trim().toUpperCase(),
      nationality: normalizeNationalityCode(formDraft.nationality),
      gender: formDraft.gender,
      placeOfBirth: formDraft.placeOfBirth.trim().toUpperCase(),
      dateOfBirth: parsePassportDateInput(formDraft.dateOfBirth),
      issueDate: parsePassportDateInput(formDraft.issueDate),
      expiryDate: parsePassportDateInput(formDraft.expiryDate),
      issuingOffice: formDraft.issuingOffice.trim().toUpperCase(),
      registrationNo: formDraft.registrationNo.trim().toUpperCase(),
      personalNumber: formDraft.personalNumber.trim().toUpperCase() || undefined,
      mrzLine1: formDraft.mrzLine1,
      mrzLine2: formDraft.mrzLine2,
      mrzValid: formDraft.mrzValid,
      mrzChecks: formDraft.mrzChecks,
      cropPhotoDataUrl: cropUrl,
      reducedImageDataUrl:
        formDraft.reducedImageDataUrl || selectedItem?.reducedDataUrl || undefined,
      originalBytes: formDraft.originalBytes ?? selectedItem?.originalBytes,
      reducedBytes: formDraft.reducedBytes ?? selectedItem?.reducedBytes,
      updatedAt: new Date().toISOString(),
    };

    setRecords((prev) => {
      const idxById = prev.findIndex((r) => r.id === recordId);
      if (idxById >= 0) {
        const next = [...prev];
        next[idxById] = { ...prev[idxById], ...savedRecord };
        return next;
      }
      const idxByNo = prev.findIndex(
        (r) => r.passportNumber.toUpperCase() === passportNo
      );
      if (idxByNo >= 0) {
        const next = [...prev];
        next[idxByNo] = { ...prev[idxByNo], ...savedRecord, id: prev[idxByNo].id };
        return next;
      }
      return [...prev, savedRecord];
    });

    setFormDraft((prev) => ({
      ...prev,
      editingId: recordId,
      cropPhotoDataUrl: cropUrl || null,
    }));
    notify(`Data paspor ${passportNo} (${name}) disimpan ke tabel manifest.`);
  };

  const handleRecompressAll = async () => {
    if (!queue.length) return;
    setCompressingAll(true);
    try {
      const updated: PassportQueueItem[] = [];
      for (const q of queue) {
        const reduced = await compressImageDataUrl(q.workingDataUrl, compression);
        updated.push({
          ...q,
          reducedDataUrl: reduced.dataUrl,
          reducedBytes: reduced.byteSize,
        });
      }
      setQueue(updated);
      notify("Seluruh gambar antrean berhasil dikompresi ulang.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal mengompresi gambar.");
    } finally {
      setCompressingAll(false);
    }
  };

  const handleScanAll = async () => {
    const pending = queue.filter((q) => q.ocrStatus !== "DONE");
    const targets = pending.length ? pending : queue;
    if (!targets.length) {
      notify("Unggah file paspor terlebih dahulu.");
      return;
    }
    setScanningAll(true);
    try {
      for (const item of targets) {
        await runOcrForQueueItem(item.id);
      }
      notify(`Pemindaian OCR selesai untuk ${targets.length} halaman.`);
    } finally {
      setScanningAll(false);
    }
  };

  const handleDownloadZip = async () => {
    if (!records.length && !queue.length) {
      notify("Belum ada data manifest atau file paspor untuk diunduh.");
      return;
    }
    setZipBusy(true);
    try {
      const { fileCount, zipName } = await downloadPassportBatchZip(
        records,
        queue,
        (lbl) => setZipStatus(lbl)
      );
      notify(`ZIP siap (${fileCount} file): ${zipName}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal membuat file ZIP.");
    } finally {
      setZipBusy(false);
      setZipStatus("");
    }
  };

  const handleExportCsv = () => {
    if (!records.length) {
      notify("Belum ada baris manifest untuk di-export.");
      return;
    }
    const csv = buildPassportManifestCsv(records);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerBlobDownload(
      blob,
      `manifest-paspor-jamaah-${new Date().toISOString().slice(0, 10)}.csv`
    );
    notify("CSV UTF-8 BOM berhasil diunduh (siap buka di Excel).");
  };

  const handleLoadSamples = () => {
    setRecords((prev) => {
      const existingNos = new Set(prev.map((r) => r.passportNumber.toUpperCase()));
      const fresh = SAMPLE_PASSPORT_RECORDS.filter(
        (s) => !existingNos.has(s.passportNumber.toUpperCase())
      ).map((s) => ({
        ...s,
        id: `sample-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: new Date().toISOString(),
      }));
      if (!fresh.length) {
        notify("Contoh data sudah ada di tabel manifest.");
        return prev;
      }
      notify(`${fresh.length} contoh data jamaah dimuat.`);
      return [...prev, ...fresh];
    });
  };

  const handleSyncToErp = async () => {
    if (!onSyncRecordsToErp || !records.length) return;
    setSyncBusy(true);
    try {
      const targetGroup = syncGroupId ? Number(syncGroupId) : null;
      await onSyncRecordsToErp(records, targetGroup);
      setRecords((prev) => prev.map((r) => ({ ...r, syncedToErp: true })));
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-gradient-to-r from-[#0F172A] to-[#1E293B] p-4 text-white">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#F97316] text-white">
              <ScanLine size={16} />
            </span>
            <div>
              <h2 className="text-sm font-black tracking-tight">
                Scan Paspor Indonesia &amp; Manifest Jamaah (MRZ TD3)
              </h2>
              <p className="text-[11px] text-slate-300">
                Upload PDF multi-halaman atau foto paspor (maks. 20 MB/file), rotasi &amp; crop pas foto, OCR otomatis, kompres ukuran, dan unduh ZIP.
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 font-semibold text-emerald-300">
            <Save size={12} /> {saveStateLabel}
          </span>
          <span className="rounded-full bg-white/10 px-2.5 py-1 font-semibold">
            {records.length} Jamaah · {mrzValidCount} MRZ Valid
          </span>
          {sizeStats.originalTotal > 0 && (
            <span className="rounded-full bg-[#F97316]/25 px-2.5 py-1 font-semibold text-orange-200">
              Hemat {sizeStats.savedPct}% ({formatBytesCompact(sizeStats.originalTotal)} → {formatBytesCompact(sizeStats.reducedTotal)})
            </span>
          )}
        </div>
      </div>

      {/* Upload Drop Zone & Compression Controls */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer?.files?.length) {
              void handleFilesSelected(e.dataTransfer.files);
            }
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`lg:col-span-2 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition ${
            isDragging
              ? "border-[#F97316] bg-orange-50/70"
              : "border-slate-300 bg-white hover:border-[#0F172A] hover:bg-slate-50/60"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,application/pdf,application/zip,application/x-zip-compressed,.jpg,.jpeg,.png,.webp,.pdf,.zip"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleFilesSelected(e.target.files);
              }
              e.target.value = "";
            }}
          />
          {importingFiles ? (
            <div className="flex flex-col items-center gap-2 py-2">
              <Loader2 size={26} className="animate-spin text-[#F97316]" />
              <div className="text-xs font-bold text-slate-800">
                {importStatusText || "Memproses file..."}
              </div>
              <div className="text-[11px] text-slate-500">
                PDF multi-halaman &amp; arsip ZIP diekstrak otomatis di browser
              </div>
            </div>
          ) : (
            <>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-[#0F172A]">
                <Upload size={20} />
              </div>
              <div className="text-xs font-bold text-[#0F172A]">
                Drag &amp; Drop atau Klik untuk Upload Paspor / Arsip ZIP
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Mendukung <strong>JPG, PNG, WEBP, PDF Multi-Halaman, dan ZIP</strong> (maks. <strong>20 MB/file</strong>). Sistem otomatis membaca OCR, auto-crop pas foto &amp; mencocokkan ke <strong>Form Data Paspor</strong>.
              </p>
              <label
                onClick={(e) => e.stopPropagation()}
                className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
              >
                <input
                  type="checkbox"
                  checked={autoScanOnUpload}
                  onChange={(e) => setAutoScanOnUpload(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#F97316]"
                />
                Otomatis baca OCR &amp; auto-crop pas foto saat upload
              </label>
            </>
          )}
        </div>

        {/* Compression Settings Panel */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#0F172A]">
              Kompresi (Reduce Size)
            </h3>
            <span className="text-[10.5px] font-bold text-[#F97316]">
              {sizeStats.savedPct > 0 ? `Hemat ${sizeStats.savedPct}%` : "Auto JPEG"}
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-600">
              <span>Kualitas JPEG</span>
              <strong className="font-mono">{Math.round(compression.quality * 100)}%</strong>
            </div>
            <input
              type="range"
              min={30}
              max={95}
              step={5}
              value={Math.round(compression.quality * 100)}
              onChange={(e) =>
                setCompression((c) => ({ ...c, quality: Number(e.target.value) / 100 }))
              }
              className="w-full accent-[#F97316]"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-600">
              <span>Resolusi Maksimal</span>
              <strong className="font-mono">{compression.maxDimension} px</strong>
            </div>
            <input
              type="range"
              min={800}
              max={2400}
              step={100}
              value={compression.maxDimension}
              onChange={(e) =>
                setCompression((c) => ({ ...c, maxDimension: Number(e.target.value) }))
              }
              className="w-full accent-[#0F172A]"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] font-mono text-slate-600">
            <span>Asli: {formatBytesCompact(sizeStats.originalTotal)}</span>
            <ArrowRight size={12} className="text-slate-400" />
            <span className="font-bold text-emerald-700">
              {formatBytesCompact(sizeStats.reducedTotal)}
            </span>
          </div>

          <button
            type="button"
            disabled={!queue.length || compressingAll}
            onClick={() => void handleRecompressAll()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0F172A] hover:bg-slate-50 disabled:opacity-50"
          >
            {compressingAll ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
            Terapkan Kompresi ke Semua
          </button>
        </div>
      </div>

      {/* File Validation Alerts */}
      {uploadErrors.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle size={14} /> Beberapa file tidak dapat diproses:
              </div>
              {uploadErrors.map((err, i) => (
                <div key={i} className="pl-5 text-[11px]">• {err}</div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setUploadErrors([])}
              className="rounded p-1 hover:bg-rose-100"
              aria-label="Tutup peringatan"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Horizontal Queue Strip (only when files are uploaded) */}
      {queue.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-black text-[#0F172A]">
                Antrean Halaman Uploaded ({queue.length})
              </div>
              <div className="text-[10.5px] text-slate-500">
                Klik halaman untuk preview, rotasi, crop ulang &amp; mencocokkan ke Form Data Paspor
              </div>
            </div>
            <button
              type="button"
              disabled={scanningAll}
              onClick={() => void handleScanAll()}
              className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#ea580c] disabled:opacity-50"
            >
              {scanningAll ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <ScanLine size={12} />
              )}
              {scanningAll ? "Membaca OCR..." : "Scan OCR Semua"}
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto p-2.5">
            {queue.map((item) => {
              const active = selectedItem?.id === item.id;
              const itemPct =
                item.originalBytes > 0
                  ? Math.max(
                      0,
                      Math.round(
                        ((item.originalBytes - item.reducedBytes) / item.originalBytes) * 100
                      )
                    )
                  : 0;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    setSelectedQueueId(item.id);
                    syncFormFromQueueItem(item);
                  }}
                  className={`flex w-[235px] shrink-0 cursor-pointer gap-2 rounded-lg border p-2 transition ${
                    active
                      ? "border-[#F97316] bg-orange-50/55 shadow-sm"
                      : "border-slate-200/80 hover:bg-slate-50"
                  }`}
                >
                  <img
                    src={item.workingDataUrl}
                    alt={item.fileName}
                    className="h-14 w-11 shrink-0 rounded border border-slate-200 bg-slate-100 object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-start justify-between gap-1">
                      <div
                        className="truncate text-[11px] font-bold text-[#0F172A]"
                        title={item.fileName}
                      >
                        {item.fileName}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setQueue((prev) => prev.filter((x) => x.id !== item.id));
                        }}
                        title="Hapus dari antrean"
                        className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <X size={12} />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold text-slate-700">
                        Hal.{item.pageNumber}/{item.totalPages}
                      </span>
                      <span
                        className={`rounded border px-1 py-0.5 text-[9px] font-bold ${kindBadgeClasses(
                          item.pageKind
                        )}`}
                      >
                        {item.pageKind === "ENDORSEMENT"
                          ? "Endors"
                          : item.pageKind === "IDENTITAS"
                          ? "Bio"
                          : "Lain"}
                      </span>
                      {item.cropPhotoDataUrl && (
                        <span className="rounded bg-emerald-100 px-1 py-0.5 text-[9px] font-bold text-emerald-800">
                          Foto ✓
                        </span>
                      )}
                      {item.qualityReport && (
                        <span
                          className={`rounded border px-1 py-0.5 text-[9px] font-bold ${qualityStatusBadgeClasses(
                            item.qualityReport.status
                          )}`}
                        >
                          {qualityStatusShortLabel(item.qualityReport.status)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[9.5px] text-slate-500">
                      <span className="font-mono">
                        {formatBytesCompact(item.reducedBytes)}{" "}
                        {itemPct > 0 ? `(-${itemPct}%)` : ""}
                      </span>
                      <span
                        className={`font-bold ${
                          item.ocrStatus === "DONE"
                            ? "text-emerald-700"
                            : item.ocrStatus === "PROCESSING"
                            ? "text-blue-700"
                            : item.ocrStatus === "ERROR"
                            ? "text-rose-600"
                            : "text-slate-400"
                        }`}
                      >
                        {item.ocrStatus === "PROCESSING"
                          ? `${item.ocrProgress}%`
                          : item.ocrStatus === "DONE"
                          ? "OCR OK"
                          : item.ocrStatus === "ERROR"
                          ? "Error"
                          : "Idle"}
                      </span>
                    </div>
                    {item.ocrStatus === "PROCESSING" && (
                      <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full bg-[#F97316] transition-all"
                          style={{ width: `${item.ocrProgress}%` }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split Workbench: Canvas Preview + Form Data Paspor */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {selectedItem && (
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-black text-[#0F172A]">
                    {selectedItem.fileName} (Hal. {selectedItem.pageNumber})
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 text-[10px] font-bold ${kindBadgeClasses(
                      selectedItem.pageKind
                    )}`}
                  >
                    {kindLabel(selectedItem.pageKind)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Status OCR: <strong>{selectedItem.ocrMessage}</strong> · Rotasi:{" "}
                  {selectedItem.rotationDeg}°
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleRotateSelected("left")}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  title="Putar 90° ke Kiri"
                >
                  <RotateCcw size={12} /> 90°
                </button>
                <button
                  type="button"
                  onClick={() => void handleRotateSelected("right")}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  title="Putar 90° ke Kanan"
                >
                  <RotateCw size={12} /> 90°
                </button>
                <button
                  type="button"
                  onClick={() => setCropMode((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                    cropMode
                      ? "border-[#F97316] bg-orange-50 text-orange-700"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Crop size={12} /> {cropMode ? "Crop Aktif" : "Crop"}
                </button>
                <button
                  type="button"
                  disabled={autoCropBusy}
                  onClick={() => void handleAutoCropSelected()}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  {autoCropBusy ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Sparkles size={12} />
                  )}
                  Auto Crop
                </button>
                <button
                  type="button"
                  disabled={selectedItem.ocrStatus === "PROCESSING"}
                  onClick={() => void runOcrForQueueItem(selectedItem.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1e293b] disabled:opacity-50"
                >
                  {selectedItem.ocrStatus === "PROCESSING" ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <ScanLine size={12} />
                  )}
                  Baca Ulang OCR
                </button>
              </div>
            </div>

            <PassportQualityBanner
              report={selectedItem.qualityReport}
              busy={qualityBusy}
              cornerMode={cornerMode}
              onToggleCornerMode={() => setCornerMode((v) => !v)}
              onAutoRotate={(deg) => void handleAutoRotateSelected(deg)}
              onApplyPerspective={() => void handleApplyPerspectiveSelected()}
              onRecheck={() => void handleCheckQualitySelected()}
            />

            <InteractivePassportCanvas
              imageUrl={selectedItem.workingDataUrl}
              cropMode={cropMode && !cornerMode}
              cropRect={selectedItem.cropRect}
              onCropRectChange={(rect) =>
                setQueue((prev) =>
                  prev.map((q) =>
                    q.id === selectedItem.id ? { ...q, cropRect: rect } : q
                  )
                )
              }
              cornerMode={cornerMode}
              cornerQuad={
                selectedItem.cornerOverride || selectedItem.qualityReport?.corners || null
              }
              onCornerQuadChange={(quad) =>
                setQueue((prev) =>
                  prev.map((q) =>
                    q.id === selectedItem.id ? { ...q, cornerOverride: quad } : q
                  )
                )
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="text-slate-500">
                Seret kotak di atas foto wajah untuk menyesuaikan, lalu klik{" "}
                <strong>Simpan Crop</strong>.
              </div>
              <button
                type="button"
                onClick={() => void handleSaveCrop()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#ea580c]"
              >
                <Save size={12} /> Simpan Crop Manual
              </button>
            </div>

            {selectedItem.parsed?.mrzLine1 && (
              <div className="rounded-lg bg-slate-900 p-2 font-mono text-[10px] leading-snug text-emerald-300 break-all">
                <div className="mb-0.5 flex items-center justify-between text-[9px] uppercase tracking-wider text-slate-400">
                  <span>MRZ TD3 Terbaca (44 Karakter · Modulo 10 / 7-3-1)</span>
                  <span
                    className={
                      selectedItem.parsed.mrzValid
                        ? "font-bold text-emerald-400"
                        : "font-bold text-amber-400"
                    }
                  >
                    {selectedItem.parsed.mrzValid
                      ? "MRZ VALID ✓"
                      : "PERLU CEK MANUAL"}
                  </span>
                </div>
                <div>{selectedItem.parsed.mrzLine1}</div>
                <div>{selectedItem.parsed.mrzLine2}</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-[9px]">
                  {[
                    ["Paspor", selectedItem.parsed.checks.passportNoOk],
                    ["Tgl Lahir", selectedItem.parsed.checks.dobOk],
                    ["Habis", selectedItem.parsed.checks.expiryOk],
                    ["Opsional/NIK", selectedItem.parsed.checks.personalNoOk],
                    ["Composite", selectedItem.parsed.checks.compositeOk],
                  ].map(([lbl, ok]) => (
                    <span
                      key={String(lbl)}
                      className={`rounded px-1.5 py-0.5 font-bold ${
                        ok === true
                          ? "bg-emerald-500/20 text-emerald-300"
                          : ok === false
                          ? "bg-amber-500/25 text-amber-300"
                          : "bg-white/10 text-slate-300"
                      }`}
                    >
                      {String(lbl)}: {ok === true ? "OK" : ok === false ? "CEK" : "—"}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* FORM DATA PASPOR — Auto-Matched Side-by-Side Panel */}
        <form
          onSubmit={handleSubmitFormDraft}
          className={`${
            selectedItem ? "lg:col-span-5" : "lg:col-span-12"
          } rounded-xl border border-slate-200 bg-white p-4 space-y-3`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h3 className="text-sm font-black text-[#0F172A]">
                Form Data Paspor
              </h3>
              <p className="text-[10.5px] text-slate-500">
                {selectedItem
                  ? `Tersambung ke: ${formDraft.sourceFileName}`
                  : "Upload file paspor di atas agar terisi otomatis, atau input manual."}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {formDraft.mrzValid !== null && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    formDraft.mrzValid
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {formDraft.mrzValid ? "MRZ Valid" : "Perlu Cek Manual"}
                </span>
              )}
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  formDraft.editingId
                    ? "bg-blue-100 text-blue-800"
                    : "bg-orange-100 text-orange-800"
                }`}
              >
                {formDraft.editingId ? "Edit Tersimpan" : "Data Baru"}
              </span>
            </div>
          </div>

          <MrzCheckSummaryStrip
            mrzValid={formDraft.mrzValid}
            checks={formDraft.mrzChecks}
          />

          <MrzTd3BreakdownTable
            line1={formDraft.mrzLine1}
            line2={formDraft.mrzLine2}
          />

          {/* Paste / Parse MRZ TD3 Manual (2 baris atau 1 baris 88 karakter) */}
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <label className="block text-[10.5px] font-bold text-slate-600">
              Paste / Parse MRZ TD3 Manual (2 baris atau 1 baris 88 karakter)
            </label>
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-stretch">
              <textarea
                rows={2}
                value={mrzPasteInput}
                onChange={(e) => setMrzPasteInput(e.target.value.toUpperCase())}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text");
                  if (pasted && pasted.replace(/\s+/g, "").length >= 80) {
                    setTimeout(() => applyParsedMrzInput(pasted), 0);
                  }
                }}
                placeholder={"P<IDNSANTOSO<<BUDI<<<<<<<<<<<<<<<<<<<<<<<<<<\nC4829104<8IDN8405140M3308109<<<<<<<<<<<<<<04"}
                className="min-w-0 flex-1 resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[10px] leading-snug text-slate-800 uppercase outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={handleParseManualMrz}
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[10.5px] font-bold text-white hover:bg-[#1e293b]"
              >
                <ScanLine size={12} />
                Parse MRZ
              </button>
            </div>
          </div>

          {/* Pas Foto (Hasil Crop) */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex h-24 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white">
              {formDraft.cropPhotoDataUrl || liveCropPreview ? (
                <img
                  src={formDraft.cropPhotoDataUrl || liveCropPreview || ""}
                  alt="Pas Foto (Hasil Crop)"
                  className="h-full w-full object-cover"
                />
              ) : (
                <ImageIcon size={20} className="text-slate-300" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div>
                <div className="text-xs font-bold text-[#0F172A]">
                  Pas Foto (Hasil Crop)
                </div>
                <p className="text-[10.5px] text-slate-500">
                  Akan ditampilkan di tabel manifest &amp; disertakan dalam ZIP.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!selectedItem || autoCropBusy}
                  onClick={() => void handleAutoCropSelected()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#1e293b] disabled:opacity-40"
                >
                  {autoCropBusy ? (
                    <Loader2 size={11} className="animate-spin" />
                  ) : (
                    <Sparkles size={11} />
                  )}
                  Auto Crop
                </button>
                <button
                  type="button"
                  disabled={!formDraft.cropPhotoDataUrl && !liveCropPreview}
                  onClick={() => void handleDownloadCrop()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Download size={11} /> Unduh
                </button>
                <button
                  type="button"
                  disabled={!formDraft.cropPhotoDataUrl && !liveCropPreview}
                  onClick={handleResetCrop}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 gap-2.5 text-xs ${
              selectedItem ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"
            }`}
          >
            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                No. Paspor *
              </span>
              <input
                required
                value={formDraft.passportNumber}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    passportNumber: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="Cth: Y0007075"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                Kewarganegaraan (WN)
              </span>
              <input
                value={formDraft.nationality}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    nationality: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="ID"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-bold text-slate-700">
                Nama Lengkap *
              </span>
              <input
                required
                value={formDraft.fullName}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    fullName: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="Cth: ERNAWATI"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label
              className={`space-y-1 ${
                selectedItem ? "sm:col-span-2" : "sm:col-span-2 lg:col-span-3"
              }`}
            >
              <span className="text-[11px] font-bold text-amber-800">
                Nama Tambahan / Endorsement (Hal. 4-5)
              </span>
              <input
                value={formDraft.endorsementName}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    endorsementName: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="Cth: ERNAWATI CASNAWI / ANAK DARI..."
                className="w-full rounded-lg border border-amber-300 bg-amber-50/40 px-2.5 py-1.5 uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                Jenis Kelamin
              </span>
              <select
                value={formDraft.gender}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    gender: e.target.value as "P" | "L" | "",
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 uppercase focus:border-[#F97316] focus:outline-none"
              >
                <option value="P">P / F (PEREMPUAN)</option>
                <option value="L">L / M (LAKI-LAKI)</option>
                <option value="">—</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                Tempat Lahir
              </span>
              <input
                value={formDraft.placeOfBirth}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    placeOfBirth: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="Cth: PEMALANG"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                Tgl Lahir
              </span>
              <input
                value={formDraft.dateOfBirth}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    dateOfBirth: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="12 APR 1981"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                Tgl Terbit
              </span>
              <input
                value={formDraft.issueDate}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    issueDate: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="05 AUG 2026"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                Tgl Habis Berlaku
              </span>
              <input
                value={formDraft.expiryDate}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    expiryDate: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="05 AUG 2031"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                Kantor Imigrasi
              </span>
              <input
                value={formDraft.issuingOffice}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    issuingOffice: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="Cth: PEMALANG"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                No. Reg
              </span>
              <input
                value={formDraft.registrationNo}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    registrationNo: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="Cth: 1A51LF4155ACQX"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-700">
                NIK / No. Opsional (MRZ)
              </span>
              <input
                value={formDraft.personalNumber}
                onChange={(e) =>
                  setFormDraft((f) => ({
                    ...f,
                    personalNumber: e.target.value.toUpperCase(),
                  }))
                }
                placeholder="OTOMATIS JIKA TERSEDIA"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase focus:border-[#F97316] focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => setFormDraft(makeEmptyFormDraft())}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reset Form
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#ea580c]"
            >
              <CheckCircle2 size={13} />
              {formDraft.editingId
                ? "Update di Tabel Manifest"
                : "Simpan ke Tabel Manifest"}
            </button>
          </div>
        </form>
      </div>

      {/* Interactive Manifest Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-black text-[#0F172A]">
              Tabel Manifest Data Jamaah ({filteredRecords.length})
            </h3>
            <div className="relative">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, paspor, kanim, reg..."
                className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEditingRecord(makeEmptyRecord())}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
            >
              <Plus size={13} /> Tambah Baris
            </button>
            <button
              type="button"
              onClick={handleLoadSamples}
              className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1.5 text-xs font-bold text-orange-800 hover:bg-orange-100"
            >
              <Sparkles size={13} /> Muat Contoh Data
            </button>
            <button
              type="button"
              disabled={zipBusy || (!records.length && !queue.length)}
              onClick={() => void handleDownloadZip()}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1e293b] disabled:opacity-50"
            >
              {zipBusy ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <FileArchive size={13} />
              )}
              {zipBusy ? zipStatus || "Membuat ZIP..." : "Download Semua (ZIP)"}
            </button>
            <button
              type="button"
              disabled={!records.length}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <FileSpreadsheet size={13} /> Export CSV (Excel)
            </button>
            <button
              type="button"
              disabled={!records.length}
              onClick={() => setShowPrintModal(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer size={13} /> Cetak / Print
            </button>
            {records.length > 0 &&
              (confirmClearAll ? (
                <div className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px]">
                  <span className="font-semibold text-rose-800">Hapus semua?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRecords([]);
                      setConfirmClearAll(false);
                      notify("Seluruh data manifest lokal dibersihkan.");
                    }}
                    className="rounded bg-rose-600 px-2 py-0.5 font-bold text-white hover:bg-rose-700"
                  >
                    Ya
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="rounded px-1.5 py-0.5 font-semibold text-slate-600 hover:bg-white"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 size={13} /> Reset
                </button>
              ))}
          </div>
        </div>

        {/* Optional Sync to Umrah Operations ERP */}
        {onSyncRecordsToErp && records.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs">
            <div className="text-slate-600">
              <strong className="text-[#0F172A]">Sinkron ke Daftar Jamaah ERP:</strong>{" "}
              Simpan data hasil scan ke database Umrah Operations.
            </div>
            <div className="flex items-center gap-2">
              <select
                value={syncGroupId}
                onChange={(e) => setSyncGroupId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px]"
              >
                <option value="">Tanpa Group</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.groupCode} · {g.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => void handleSyncToErp()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#ea580c] disabled:opacity-50"
              >
                {syncBusy ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                Kirim ke ERP ({records.length})
              </button>
            </div>
          </div>
        )}

        <BatchActionBar
          count={manifestSel.count}
          totalFiltered={filteredRecords.length}
          label="jamaah"
          onSelectAll={() => manifestSel.toggleAll(filteredRecords.map((r) => r.id))}
          onClear={() => {
            manifestSel.clear();
            setConfirmDeleteSelected(false);
          }}
          onExportCsv={() => {
            const picked = filteredRecords.filter((r) => manifestSel.selectedSet.has(r.id));
            if (!picked.length) return;
            const csv = buildPassportManifestCsv(picked);
            const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
            triggerBlobDownload(
              blob,
              `manifest-paspor-terpilih-${new Date().toISOString().slice(0, 10)}.csv`
            );
            notify(`${picked.length} baris terpilih di-export ke CSV.`);
          }}
          extraActions={
            <>
              <button
                type="button"
                disabled={zipBusy}
                onClick={() => {
                  const picked = records.filter((r) => manifestSel.selectedSet.has(r.id));
                  if (!picked.length) return;
                  const linkedIds = new Set(picked.map((p) => p.queueItemId).filter(Boolean));
                  const pickedQueue = queue.filter((q) => linkedIds.has(q.id));
                  setZipBusy(true);
                  void downloadPassportBatchZip(picked, pickedQueue, (lbl) => setZipStatus(lbl))
                    .then(({ fileCount, zipName }) =>
                      notify(`ZIP terpilih siap (${fileCount} file): ${zipName}`)
                    )
                    .catch((err) =>
                      notify(err instanceof Error ? err.message : "Gagal membuat ZIP terpilih.")
                    )
                    .finally(() => {
                      setZipBusy(false);
                      setZipStatus("");
                    });
                }}
                className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-white/25 cursor-pointer disabled:opacity-50"
              >
                <FileArchive size={12} /> ZIP Terpilih
              </button>
              {onSyncRecordsToErp && (
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => {
                    const picked = records.filter((r) => manifestSel.selectedSet.has(r.id));
                    if (!picked.length) return;
                    setSyncBusy(true);
                    const targetGroup = syncGroupId ? Number(syncGroupId) : null;
                    void onSyncRecordsToErp(picked, targetGroup)
                      .then(() => {
                        const ids = new Set(picked.map((p) => p.id));
                        setRecords((prev) =>
                          prev.map((r) => (ids.has(r.id) ? { ...r, syncedToErp: true } : r))
                        );
                        manifestSel.clear();
                      })
                      .finally(() => setSyncBusy(false));
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-[#F97316] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#ea580c] cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 size={12} /> Kirim ke ERP
                </button>
              )}
              {confirmDeleteSelected ? (
                <div className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[11px] font-bold">
                  <span>Hapus {manifestSel.count}?</span>
                  <button
                    type="button"
                    onClick={() => {
                      const ids = manifestSel.selectedSet;
                      setRecords((prev) => prev.filter((x) => !ids.has(x.id)));
                      manifestSel.clear();
                      setConfirmDeleteSelected(false);
                      notify(`${ids.size} baris manifest dihapus.`);
                    }}
                    className="rounded bg-white px-2 py-0.5 text-rose-700 hover:bg-rose-50"
                  >
                    Ya
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSelected(false)}
                    className="rounded px-1.5 py-0.5 text-white/90 hover:bg-white/10"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSelected(true)}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-500/90 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-600 cursor-pointer"
                >
                  <Trash2 size={12} /> Hapus
                </button>
              )}
            </>
          }
        />

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1200px] text-left text-[11.5px]">
            <thead className="border-b border-slate-200 bg-[#0F172A] text-[10px] font-bold uppercase tracking-wider text-white">
              <tr>
                <th className="px-2.5 py-2.5 text-center w-9">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua baris manifest paspor"
                    checked={manifestSel.areAllSelected(filteredRecords.map((r) => r.id))}
                    onChange={() => manifestSel.toggleAll(filteredRecords.map((r) => r.id))}
                    className="h-3.5 w-3.5 accent-[#F97316] cursor-pointer"
                  />
                </th>
                <th className="px-2.5 py-2.5 text-center w-9">No</th>
                <th className="px-2.5 py-2.5 w-14 text-center">Foto</th>
                <th className="px-3 py-2.5">No. Paspor</th>
                <th className="px-3 py-2.5">Nama Lengkap</th>
                <th className="px-3 py-2.5">Nama Endorsement</th>
                <th className="px-2.5 py-2.5">WN</th>
                <th className="px-2 py-2.5 text-center">L/P</th>
                <th className="px-3 py-2.5">Tempat &amp; Tgl Lahir</th>
                <th className="px-3 py-2.5">Tgl Terbit</th>
                <th className="px-3 py-2.5">Habis Berlaku</th>
                <th className="px-3 py-2.5">Kantor Imigrasi &amp; No. Reg</th>
                <th className="px-2.5 py-2.5 text-center">MRZ</th>
                <th className="px-2.5 py-2.5 text-center w-20">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRecords.map((r, idx) => (
                <tr key={r.id} className={manifestSel.isSelected(r.id) ? "bg-orange-50/55" : "hover:bg-slate-50/80"}>
                  <td className="px-2.5 py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Pilih jamaah ${r.fullName || r.passportNumber || idx + 1}`}
                      checked={manifestSel.isSelected(r.id)}
                      onChange={() => manifestSel.toggle(r.id)}
                      className="h-3.5 w-3.5 accent-[#F97316] cursor-pointer"
                    />
                  </td>
                  <td className="px-2.5 py-2 text-center font-mono text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="px-2.5 py-2 text-center">
                    {r.cropPhotoDataUrl ? (
                      <img
                        src={r.cropPhotoDataUrl}
                        alt={r.fullName || "Foto"}
                        className="mx-auto h-10 w-8 rounded border border-slate-200 object-cover"
                      />
                    ) : (
                      <div className="mx-auto flex h-10 w-8 items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-[9px] text-slate-400">
                        —
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono font-bold text-[#0F172A]">
                    {r.passportNumber || <span className="font-sans text-rose-600">KOSONG</span>}
                  </td>
                  <td className="px-3 py-2 font-bold text-slate-900">
                    {r.fullName || "—"}
                    {r.syncedToErp && (
                      <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold text-blue-700">
                        ERP ✓
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-medium text-amber-800">
                    {r.endorsementName || "—"}
                  </td>
                  <td className="px-2.5 py-2 text-center font-bold text-slate-700">
                    {normalizeNationalityCode(r.nationality)}
                  </td>
                  <td className="px-2.5 py-2 text-center font-bold">{r.gender || "—"}</td>
                  <td className="px-3 py-2">
                    <div className="text-slate-800">{r.placeOfBirth || "—"}</div>
                    <div className="font-mono text-[10.5px] text-slate-500">
                      {r.dateOfBirth || "—"}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-600">{r.issueDate || "—"}</td>
                  <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                    {r.expiryDate || "—"}
                  </td>
                  <td className="px-3 py-2">
                    <div className="max-w-[200px] truncate text-slate-700" title={r.issuingOffice}>
                      {r.issuingOffice || "—"}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {r.registrationNo || "—"}
                    </div>
                    {r.personalNumber && (
                      <div className="font-mono text-[9.5px] text-blue-700">
                        NIK: {r.personalNumber}
                      </div>
                    )}
                  </td>
                  <td className="px-2.5 py-2 text-center">
                    <span
                      title={
                        r.mrzChecks
                          ? `Paspor: ${r.mrzChecks.passportNoOk ? "OK" : "CEK"} | Lahir: ${
                              r.mrzChecks.dobOk ? "OK" : "CEK"
                            } | Exp: ${r.mrzChecks.expiryOk ? "OK" : "CEK"} | Composite: ${
                              r.mrzChecks.compositeOk ? "OK" : "CEK"
                            }`
                          : r.mrzValid === null
                          ? "Input manual tanpa MRZ"
                          : undefined
                      }
                      className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                        r.mrzValid === true
                          ? "bg-emerald-100 text-emerald-800"
                          : r.mrzValid === false
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {r.mrzValid === true
                        ? "MRZ Valid"
                        : r.mrzValid === false
                        ? "Perlu Cek Manual"
                        : "Manual"}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 text-center">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setFormDraft(recordToFormDraft(r));
                          if (r.queueItemId) setSelectedQueueId(r.queueItemId);
                          notify(`Data ${r.fullName || r.passportNumber} dimuat ke Form Data Paspor.`);
                        }}
                        title="Edit di Form Data Paspor"
                        className="rounded border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRecords((prev) => prev.filter((x) => x.id !== r.id));
                          notify("Baris manifest dihapus.");
                        }}
                        title="Hapus Baris"
                        className="rounded border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredRecords.length === 0 && (
                <tr>
                  <td colSpan={14} className="px-4 py-10 text-center">
                    <FileText size={26} className="mx-auto mb-2 text-slate-300" />
                    <div className="text-xs font-bold text-slate-700">
                      {search.trim()
                        ? "Tidak ada jamaah yang cocok dengan kata kunci pencarian."
                        : "Belum ada data manifest paspor tersimpan."}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Upload file paspor di atas lalu klik <strong>Scan OCR Semua</strong>, atau klik <strong>Muat Contoh Data</strong> untuk mencoba fitur CSV, Print &amp; ZIP.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit / Add Manifest Row Modal */}
      {editingRecord && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
          onClick={() => setEditingRecord(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-[#0F172A] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-black">
                  {records.some((r) => r.id === editingRecord.id)
                    ? "Edit Data Paspor Jamaah"
                    : "Tambah Baris Manifest Jamaah"}
                </h3>
                <p className="text-[11px] text-slate-300">
                  Perubahan otomatis tersimpan ke LocalStorage browser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="rounded-lg p-1.5 hover:bg-white/10"
              >
                <X size={16} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const updated: PassportManifestRecord = {
                  ...editingRecord,
                  passportNumber: editingRecord.passportNumber.trim().toUpperCase(),
                  fullName: editingRecord.fullName.trim().toUpperCase(),
                  endorsementName: editingRecord.endorsementName.trim().toUpperCase(),
                  placeOfBirth: editingRecord.placeOfBirth.trim().toUpperCase(),
                  issuingOffice: editingRecord.issuingOffice.trim().toUpperCase(),
                  registrationNo: editingRecord.registrationNo.trim().toUpperCase(),
                  updatedAt: new Date().toISOString(),
                };
                setRecords((prev) => {
                  const idx = prev.findIndex((r) => r.id === updated.id);
                  if (idx >= 0) {
                    const next = [...prev];
                    next[idx] = updated;
                    return next;
                  }
                  return [...prev, updated];
                });
                setEditingRecord(null);
                notify("Data jamaah berhasil disimpan.");
              }}
              className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 text-xs max-h-[75vh] overflow-y-auto"
            >
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Nomor Paspor *</span>
                <input
                  required
                  value={editingRecord.passportNumber}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      passportNumber: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">No. Registrasi</span>
                <input
                  value={editingRecord.registrationNo}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      registrationNo: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-bold text-slate-700">Nama Lengkap (Sesuai MRZ) *</span>
                <input
                  required
                  value={editingRecord.fullName}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      fullName: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-bold text-amber-800">Nama Tambahan (Endorsement)</span>
                <input
                  value={editingRecord.endorsementName}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      endorsementName: e.target.value.toUpperCase(),
                    })
                  }
                  placeholder="CONTOH: AHMAD FAUZI BIN HASYIM"
                  className="w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3 py-2 uppercase"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Kewarganegaraan (WN)</span>
                <input
                  value={editingRecord.nationality}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      nationality: e.target.value.toUpperCase(),
                    })
                  }
                  placeholder="ID"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Jenis Kelamin (L/P)</span>
                <select
                  value={editingRecord.gender}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      gender: e.target.value as "L" | "P" | "",
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 uppercase"
                >
                  <option value="L">L (LAKI-LAKI)</option>
                  <option value="P">P (PEREMPUAN)</option>
                  <option value="">—</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Tempat Lahir</span>
                <input
                  value={editingRecord.placeOfBirth}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      placeOfBirth: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Tanggal Lahir</span>
                <input
                  type="date"
                  value={editingRecord.dateOfBirth}
                  onChange={(e) =>
                    setEditingRecord({ ...editingRecord, dateOfBirth: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Tanggal Terbit</span>
                <input
                  type="date"
                  value={editingRecord.issueDate}
                  onChange={(e) =>
                    setEditingRecord({ ...editingRecord, issueDate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-700">Tanggal Habis Berlaku</span>
                <input
                  type="date"
                  value={editingRecord.expiryDate}
                  onChange={(e) =>
                    setEditingRecord({ ...editingRecord, expiryDate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-bold text-slate-700">Kantor Imigrasi</span>
                <input
                  value={editingRecord.issuingOffice}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      issuingOffice: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-bold text-slate-700">Catatan</span>
                <input
                  value={editingRecord.notes || ""}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      notes: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                />
              </label>

              <div className="sm:col-span-2 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F172A] px-4 py-2 font-bold text-white hover:bg-[#1e293b]"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Clean A4 Landscape Print Preview Modal */}
      {showPrintModal && (
        <div
          className="fixed inset-0 z-[130] flex flex-col bg-slate-900/75 p-4 print:static print:bg-white print:p-0"
          onClick={() => setShowPrintModal(false)}
        >
          <div
            className="mx-auto flex w-full max-w-6xl flex-1 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl print:max-w-none print:rounded-none print:shadow-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F172A] px-5 py-3 text-white print:hidden">
              <div className="text-sm font-black">
                Pratinjau Cetak Manifest Paspor Jamaah ({records.length} orang)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#ea580c]"
                >
                  <Printer size={14} /> Cetak / Simpan PDF
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="rounded-lg p-1.5 hover:bg-white/10"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="passport-manifest-print-sheet flex-1 overflow-auto p-6 print:p-0">
              <div className="mb-4 flex items-end justify-between border-b-2 border-[#0F172A] pb-3">
                <div>
                  <div className="text-base font-black text-[#0F172A]">
                    PT. TAMIMA JAYA WISATA
                  </div>
                  <div className="text-xs font-semibold text-slate-600">
                    MANIFEST DATA PASPOR JAMAAH / PENUMPANG UMROH
                  </div>
                </div>
                <div className="text-right text-[11px] text-slate-500">
                  <div>Tanggal Cetak: {new Date().toLocaleDateString("id-ID")}</div>
                  <div>Total Jamaah: <strong>{records.length} pax</strong></div>
                </div>
              </div>

              <table className="w-full border-collapse text-[10px]">
                <thead>
                  <tr className="bg-[#0F172A] text-white">
                    <th className="border border-slate-300 px-1.5 py-1.5 text-center">No</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">No. Paspor</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Nama Lengkap</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Endorsement</th>
                    <th className="border border-slate-300 px-1.5 py-1.5 text-center">WN</th>
                    <th className="border border-slate-300 px-1.5 py-1.5 text-center">L/P</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Tempat / Tgl Lahir</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Terbit</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Berlaku s.d</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Kantor Imigrasi</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">No. Reg</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r, i) => (
                    <tr key={r.id} className={i % 2 === 1 ? "bg-slate-50" : "bg-white"}>
                      <td className="border border-slate-300 px-1.5 py-1 text-center">{i + 1}</td>
                      <td className="border border-slate-300 px-2 py-1 font-mono font-bold">
                        {r.passportNumber || "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-semibold">
                        {r.fullName || "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1">
                        {r.endorsementName || "—"}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center">
                        {normalizeNationalityCode(r.nationality)}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center">
                        {r.gender || "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1">
                        {[r.placeOfBirth, r.dateOfBirth].filter(Boolean).join(", ") || "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-mono">
                        {r.issueDate || "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-mono">
                        {r.expiryDate || "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1">
                        {r.issuingOffice || "—"}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-mono">
                        {r.registrationNo || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
