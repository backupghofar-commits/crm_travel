/* ============================================================================
   INDONESIAN PASSPORT SCANNER — PURE PARSER, STORAGE & IMAGE UTILITIES
   ----------------------------------------------------------------------------
   - TD3 Machine Readable Zone (2 × 44 chars) parser with ICAO 9303 check digits
   - Visual Inspection Zone (VIZ) extractor for Indonesian passports
     (identitas hal. 2–3 & endorsement hal. 4–5)
   - LocalStorage auto-save helpers (key: tamima_id_passport_manifest_v1)
   - Canvas rotation, compression (reduce size), and cropping helpers
   - Safe CSV export (UTF-8 BOM + spreadsheet formula injection neutralization)
   ============================================================================ */

export type PassportPageKind = "IDENTITAS" | "ENDORSEMENT" | "LAINNYA";

export interface PassportCropRect {
  /** Normalized coordinates (0..1) relative to rendered image dimensions */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CompressionSettings {
  /** JPEG quality 0.30 .. 0.95 */
  quality: number;
  /** Maximum dimension (width or height) in pixels */
  maxDimension: number;
}

export interface PassportMrzChecks {
  passportNoOk: boolean | null;
  dobOk: boolean | null;
  expiryOk: boolean | null;
  compositeOk: boolean | null;
  personalNoOk?: boolean | null;
}

export interface PassportManifestRecord {
  id: string;
  queueItemId?: string;
  sourceFileName: string;
  sourcePageNumber?: number;
  passportNumber: string;
  fullName: string;
  endorsementName: string;
  nationality: string;
  gender: "L" | "P" | "";
  placeOfBirth: string;
  dateOfBirth: string; // YYYY-MM-DD
  issueDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  issuingOffice: string;
  registrationNo: string;
  personalNumber?: string; // Optional / NIK from MRZ TD3 line 2 (indices 28-41)
  mrzLine1: string;
  mrzLine2: string;
  mrzValid: boolean | null;
  mrzChecks?: PassportMrzChecks;
  cropPhotoDataUrl?: string;
  reducedImageDataUrl?: string;
  originalBytes?: number;
  reducedBytes?: number;
  notes?: string;
  updatedAt: string;
  syncedToErp?: boolean;
}

export interface PassportQueueItem {
  id: string;
  fileName: string;
  sourceGroupId: string;
  pageNumber: number;
  totalPages: number;
  mimeType: string;
  pageKind: PassportPageKind;
  originalDataUrl: string;
  originalBytes: number;
  /** Original raw file blob stored in-memory only for ZIP paspor_asli/ */
  originalBlob?: Blob;
  workingDataUrl: string;
  rotationDeg: number; // 0, 90, 180, 270
  reducedDataUrl: string;
  reducedBytes: number;
  cropRect: PassportCropRect | null;
  cropPhotoDataUrl: string | null;
  ocrStatus: "IDLE" | "PROCESSING" | "DONE" | "ERROR";
  ocrProgress: number;
  ocrMessage: string;
  rawText: string;
  parsed: PassportParsedFields | null;
  qualityReport?: import("@/lib/passport-image-quality").PassportImageQualityReport | null;
  cornerOverride?: import("@/lib/passport-image-quality").DocumentQuad | null;
}

export interface PassportParsedFields {
  pageKind: PassportPageKind;
  passportNumber: string;
  fullName: string;
  endorsementName: string;
  nationality: string;
  gender: "L" | "P" | "";
  placeOfBirth: string;
  dateOfBirth: string;
  issueDate: string;
  expiryDate: string;
  issuingOffice: string;
  registrationNo: string;
  personalNumber: string;
  mrzLine1: string;
  mrzLine2: string;
  mrzValid: boolean | null;
  checks: PassportMrzChecks;
}

export const PASSPORT_MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
export const PASSPORT_STORAGE_KEY = "tamima_id_passport_manifest_v1";
export const PASSPORT_DEFAULT_COMPRESSION: CompressionSettings = {
  quality: 0.72,
  maxDimension: 1400,
};

export function formatBytesCompact(bytes?: number | null): string {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 KB";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeFileStem(raw: string): string {
  return String(raw || "jamaah")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "JAMAAH";
}

export function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl) return 0;
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return 0;
  const b64 = dataUrl.slice(comma + 1);
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/* ----------------------------- LOCAL STORAGE ------------------------------ */

export function normalizeNationalityCode(raw: string): string {
  const up = String(raw || "").trim().toUpperCase();
  if (!up) return "ID";
  if (
    up === "INDONESIA" ||
    up === "IDN" ||
    up === "ID" ||
    up === "WNI" ||
    up === "REPUBLIK INDONESIA"
  ) {
    return "ID";
  }
  return up;
}

export function loadPassportManifest(): PassportManifestRecord[] {
  if (typeof window === "undefined") return [PRELOADED_PASSPORT_RECORD];
  try {
    const raw = window.localStorage.getItem(PASSPORT_STORAGE_KEY);
    if (!raw) return [PRELOADED_PASSPORT_RECORD];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [PRELOADED_PASSPORT_RECORD];
    return parsed
      .filter(
        (r): r is PassportManifestRecord =>
          Boolean(r && typeof r === "object" && typeof r.id === "string")
      )
      .map((r) => ({
        ...r,
        nationality: normalizeNationalityCode(r.nationality),
      }));
  } catch {
    return [PRELOADED_PASSPORT_RECORD];
  }
}

export function savePassportManifest(records: PassportManifestRecord[]): {
  ok: boolean;
  strippedImages?: boolean;
} {
  if (typeof window === "undefined") return { ok: false };
  try {
    window.localStorage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(records));
    return { ok: true };
  } catch {
    // Quota exceeded: retry stripping heavy reducedImageDataUrl while keeping crop photos
    try {
      const compact = records.map(({ reducedImageDataUrl: _r, ...rest }) => {
        void _r;
        return rest;
      });
      window.localStorage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(compact));
      return { ok: true, strippedImages: true };
    } catch {
      try {
        const textOnly = records.map(
          ({ reducedImageDataUrl: _r, cropPhotoDataUrl: _c, ...rest }) => {
            void _r;
            void _c;
            return rest;
          }
        );
        window.localStorage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(textOnly));
        return { ok: true, strippedImages: true };
      } catch {
        return { ok: false };
      }
    }
  }
}

/* ---------------------------- IMAGE HELPERS ------------------------------- */

export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat preview gambar."));
    img.src = dataUrl;
  });
}

export async function rotateImageDataUrl(
  dataUrl: string,
  direction: "left" | "right"
): Promise<string> {
  const img = await loadImageFromDataUrl(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalHeight;
  canvas.height = img.naturalWidth;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(direction === "right" ? Math.PI / 2 : -Math.PI / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return canvas.toDataURL("image/jpeg", 0.92);
}

export async function rotateImageByDegrees(
  dataUrl: string,
  degrees: 0 | 90 | 180 | 270
): Promise<string> {
  const norm = ((degrees % 360) + 360) % 360;
  if (norm === 0) return dataUrl;
  const img = await loadImageFromDataUrl(dataUrl);
  const swap = norm === 90 || norm === 270;
  const canvas = document.createElement("canvas");
  canvas.width = swap ? img.naturalHeight : img.naturalWidth;
  canvas.height = swap ? img.naturalWidth : img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((norm * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return canvas.toDataURL("image/jpeg", 0.92);
}

export async function compressImageDataUrl(
  dataUrl: string,
  settings: CompressionSettings
): Promise<{ dataUrl: string; byteSize: number; width: number; height: number }> {
  const img = await loadImageFromDataUrl(dataUrl);
  const srcW = img.naturalWidth || 1;
  const srcH = img.naturalHeight || 1;
  const maxDim = Math.max(400, Math.min(3200, Math.round(settings.maxDimension || 1400)));
  const quality = Math.max(0.25, Math.min(0.95, settings.quality || 0.72));
  const longest = Math.max(srcW, srcH);
  const scale = longest > maxDim ? maxDim / longest : 1;
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, outW, outH);
  const outUrl = canvas.toDataURL("image/jpeg", quality);
  return {
    dataUrl: outUrl,
    byteSize: estimateDataUrlBytes(outUrl),
    width: outW,
    height: outH,
  };
}

export async function cropImageDataUrl(
  dataUrl: string,
  rect: PassportCropRect,
  quality = 0.92
): Promise<string> {
  const img = await loadImageFromDataUrl(dataUrl);
  const sx = Math.max(0, Math.round(rect.x * img.naturalWidth));
  const sy = Math.max(0, Math.round(rect.y * img.naturalHeight));
  const sw = Math.max(10, Math.min(img.naturalWidth - sx, Math.round(rect.w * img.naturalWidth)));
  const sh = Math.max(10, Math.min(img.naturalHeight - sy, Math.round(rect.h * img.naturalHeight)));
  // Auto-upscale small crops so thumbnails & ZIP portraits remain crisp
  const longest = Math.max(sw, sh);
  const upscale = longest < 320 ? Math.min(3, 320 / longest) : 1;
  const outW = Math.round(sw * upscale);
  const outH = Math.round(sh * upscale);
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  return canvas.toDataURL("image/jpeg", quality);
}

/**
 * Automatically detects and crops the face portrait region on an Indonesian
 * passport biodata page. Handles both 2-page vertical spreads (Hal. 2-3 where
 * biodata is on the bottom page) and single landscape biodata pages, with a
 * lightweight skin-tone density pass for gentle centering refinement.
 */
export async function detectAndCropPassportPhoto(
  dataUrl: string,
  quality = 0.92
): Promise<{ rect: PassportCropRect; cropDataUrl: string }> {
  const img = await loadImageFromDataUrl(dataUrl);
  const srcW = img.naturalWidth || 1;
  const srcH = img.naturalHeight || 1;
  const aspect = srcH / srcW;

  // Calibrated Indonesian passport biodata photo zones (expects upright image)
  let base: PassportCropRect;
  if (aspect > 1.15) {
    // Vertical 2-page booklet spread (Hal. 2 top, Hal. 3 biodata bottom)
    base = { x: 0.035, y: 0.59, w: 0.295, h: 0.285 };
  } else if (srcW >= srcH * 0.87) {
    // Single landscape biodata page (e.g. Indonesian e-passport Hal. 2–3)
    base = { x: 0.035, y: 0.22, w: 0.295, h: 0.52 };
  } else {
    // Compact portrait fallback
    base = { x: 0.04, y: 0.14, w: 0.32, h: 0.38 };
  }

  let rect: PassportCropRect = { ...base };

  // Lightweight skin-tone density refinement on a downscaled offscreen canvas
  try {
    const scale = Math.min(1, 320 / Math.max(srcW, srcH));
    const tw = Math.max(32, Math.round(srcW * scale));
    const th = Math.max(32, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(img, 0, 0, tw, th);
      const searchX = Math.max(0, Math.floor((base.x - 0.02) * tw));
      const searchY = Math.max(0, Math.floor((base.y - 0.04) * th));
      const searchW = Math.max(8, Math.min(tw - searchX, Math.ceil((base.w + 0.05) * tw)));
      const searchH = Math.max(8, Math.min(th - searchY, Math.ceil((base.h + 0.08) * th)));
      const pixels = ctx.getImageData(searchX, searchY, searchW, searchH).data;

      let count = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = searchW;
      let maxX = 0;
      let minY = searchH;
      let maxY = 0;

      for (let py = 0; py < searchH; py++) {
        for (let px = 0; px < searchW; px++) {
          const i = (py * searchW + px) * 4;
          const r = pixels[i];
          const g = pixels[i + 1];
          const b = pixels[i + 2];
          // Broad skin-tone heuristic in RGB (handles warm/cool studio & scan casts)
          const isSkin =
            r > 85 &&
            g > 40 &&
            b > 25 &&
            r > g &&
            r > b &&
            r - Math.min(g, b) > 15 &&
            Math.abs(r - g) > 8 &&
            r < 248;
          if (isSkin) {
            count++;
            sumX += px;
            sumY += py;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        }
      }

      const area = searchW * searchH;
      if (count >= area * 0.03 && count <= area * 0.65 && maxX > minX && maxY > minY) {
        const cx = (searchX + sumX / count) / tw;
        const cy = (searchY + sumY / count) / th;
        const faceSpanW = Math.max(0.08, (maxX - minX) / tw);
        const faceSpanH = Math.max(0.1, (maxY - minY) / th);

        // Expand safely around detected face so hair, ears & shoulders are never cut off
        const targetW = Math.max(base.w * 0.85, Math.min(base.w * 1.12, faceSpanW * 1.65));
        const targetH = Math.max(base.h * 0.88, Math.min(base.h * 1.12, faceSpanH * 1.55));

        const nx = Math.max(
          Math.max(0.01, base.x - 0.025),
          Math.min(base.x + base.w - targetW * 0.8, cx - targetW / 2)
        );
        const ny = Math.max(
          Math.max(0.01, base.y - 0.04),
          Math.min(base.y + base.h - targetH * 0.82, cy - targetH * 0.46)
        );

        rect = {
          x: Math.max(0, Math.min(0.95, nx)),
          y: Math.max(0, Math.min(0.95, ny)),
          w: Math.max(0.15, Math.min(1 - nx, targetW)),
          h: Math.max(0.15, Math.min(1 - ny, targetH)),
        };
      }
    }
  } catch {
    // Keep calibrated Indonesian passport rectangle on any canvas read failure
    rect = { ...base };
  }

  const cropDataUrl = await cropImageDataUrl(dataUrl, rect, quality);
  return { rect, cropDataUrl };
}

/* ----------------------------- DATE & MRZ --------------------------------- */

const ID_MONTHS: Record<string, string> = {
  JAN: "01",
  JANUARI: "01",
  JANUARY: "01",
  FEB: "02",
  FEBRUARI: "02",
  FEBRUARY: "02",
  MAR: "03",
  MARET: "03",
  MARCH: "03",
  APR: "04",
  APRIL: "04",
  MEI: "05",
  MAY: "05",
  JUN: "06",
  JUNI: "06",
  JUNE: "06",
  JUL: "07",
  JULI: "07",
  JULY: "07",
  AGU: "08",
  AGT: "08",
  AGUSTUS: "08",
  AUG: "08",
  AUGUST: "08",
  SEP: "09",
  SEPT: "09",
  SEPTEMBER: "09",
  OKT: "10",
  OCT: "10",
  OKTOBER: "10",
  OCTOBER: "10",
  NOV: "11",
  NOVEMBER: "11",
  DES: "12",
  DEC: "12",
  DESEMBER: "12",
  DECEMBER: "12",
};

function parseIndoDateToken(raw: string): string {
  const s = raw.toUpperCase().replace(/[^A-Z0-9\s/-]/g, " ").trim();
  // Format: DD MMM YYYY (e.g. 12 JAN 2025 or 12 MEI 1988)
  const mWord = s.match(/\b(\d{1,2})\s+([A-Z]{3,9})\s+(\d{4})\b/);
  if (mWord) {
    const dd = mWord[1].padStart(2, "0");
    const mm = ID_MONTHS[mWord[2]] || ID_MONTHS[mWord[2].slice(0, 3)];
    const yyyy = mWord[3];
    if (mm && Number(dd) >= 1 && Number(dd) <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  // Format: DD-MM-YYYY or DD/MM/YYYY
  const mNum = s.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (mNum) {
    const dd = mNum[1].padStart(2, "0");
    const mm = mNum[2].padStart(2, "0");
    const yyyy = mNum[3];
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  // Format: YYYY-MM-DD
  const mIso = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
  return "";
}

const DISPLAY_MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

/** Converts ISO YYYY-MM-DD to Indonesian passport format, e.g. "12 APR 1981" */
export function isoToPassportDisplayDate(iso?: string | null): string {
  const s = String(iso || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s;
  const mm = Number(m[2]);
  if (mm < 1 || mm > 12) return s;
  return `${m[3]} ${DISPLAY_MONTHS[mm - 1]} ${m[1]}`;
}

/** Parses "12 APR 1981", "05 AUG 2026", "DD/MM/YYYY", or "YYYY-MM-DD" to ISO YYYY-MM-DD */
export function parsePassportDateInput(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  return parseIndoDateToken(s);
}

function icaoCharValue(ch: string): number {
  if (ch >= "0" && ch <= "9") return ch.charCodeAt(0) - 48;
  if (ch >= "A" && ch <= "Z") return ch.charCodeAt(0) - 55;
  return 0;
}

export function computeIcaoCheckDigit(input: string): string {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < input.length; i++) {
    sum += icaoCharValue(input[i]) * weights[i % 3];
  }
  return String(sum % 10);
}

function fixMrzDigits(s: string): string {
  return s
    .replace(/O/g, "0")
    .replace(/Q/g, "0")
    .replace(/D/g, "0")
    .replace(/I/g, "1")
    .replace(/L/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/G/g, "6")
    .replace(/B/g, "8");
}

function fixMrzAlpha(s: string): string {
  return s
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/2/g, "Z")
    .replace(/5/g, "S")
    .replace(/6/g, "G")
    .replace(/8/g, "B");
}

/** Sanitizes a single MRZ line: removes all whitespace & invalid symbols, uppercase only [A-Z0-9<]. */
export function normalizeMrzLine(line: string): string {
  return line
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[«»‹›<>]/g, "<")
    .replace(/[()[\]{}]/g, "<")
    .replace(/[^A-Z0-9<]/g, "");
}

/**
 * Repairs OCR digit confusions inside the 9-char TD3 passport number field
 * while preserving the leading letter prefix (e.g. X, C, Y, or 2-letter code)
 * and using the check digit to rescue trailing '<' misread as L/K/C/E/I.
 */
function sanitizeTd3PassportField(raw9: string, expectedCheckDigit?: string): string {
  const clean = raw9.padEnd(9, "<").slice(0, 9);
  const keepTwoAlpha =
    /^[A-Z]{2}/.test(clean) &&
    !/^[OQDILZSBG]/.test(clean[1]) &&
    clean[1] !== "<";
  const prefixLen = keepTwoAlpha ? 2 : 1;
  const prefix = fixMrzAlpha(clean.slice(0, prefixLen).replace(/</g, "")).padEnd(
    prefixLen,
    "<"
  );
  const restChars = clean
    .slice(prefixLen)
    .split("")
    .map((ch) => (ch === "<" ? "<" : fixMrzDigits(ch)));
  let candidate = (prefix + restChars.join("")).padEnd(9, "<").slice(0, 9);

  // Indonesian TD3 passport numbers are prefix letter(s) + digits + optional trailing '<' filler.
  // Note: ICAO value('K') === 20 === 0 (mod 10), which collides with '<' (0) in check digits!
  // So repair trailing K/L/C/E filler unconditionally when preceded by a digit.
  const rawArr = clean.split("");
  if (rawArr[8] !== "<" && /[KLCE]/.test(rawArr[8]) && /\d/.test(restChars[6] || "")) {
    candidate = candidate.slice(0, 8) + "<";
  }

  // If check digit still doesn't match and trailing raw slots were likely misread '<' (L/K/C/E/I/1)
  if (
    expectedCheckDigit &&
    /^\d$/.test(expectedCheckDigit) &&
    computeIcaoCheckDigit(candidate) !== expectedCheckDigit
  ) {
    for (const idx of [8, 7]) {
      const orig = rawArr[idx];
      if (/[KLCEI1<]/.test(orig)) {
        const trial = candidate.slice(0, idx) + "<" + candidate.slice(idx + 1);
        if (computeIcaoCheckDigit(trial) === expectedCheckDigit) {
          candidate = trial;
          break;
        }
      }
    }
    // Also test replacing both trailing positions [7, 8] with '<<'
    if (
      computeIcaoCheckDigit(candidate) !== expectedCheckDigit &&
      /[KLCEI1<]/.test(rawArr[7]) &&
      /[KLCEI1<]/.test(rawArr[8])
    ) {
      const trialBoth = candidate.slice(0, 7) + "<<";
      if (computeIcaoCheckDigit(trialBoth) === expectedCheckDigit) {
        candidate = trialBoth;
      }
    }
  }

  return candidate;
}

/**
 * Repairs OCR misreads of MRZ chevron '<' as 'L', 'K', 'C', or 'E' in Line 1
 * (e.g. P<IDN, trailing <<<<<<< filler runs, and << surname/given separators).
 */
function repairMrzLine1Chevrons(rawLine: string): string {
  let l = rawLine.trim();
  // Normalize misread P<IDN header including dropped '<' (e.g. PLIDN, PKIDN, PCIDN, PIDN, P<1DN)
  if (/^P[<CLKEI1]?(?:IDN|1DN)/.test(l)) {
    const m = l.match(/^P[<CLKEI1]?(?:IDN|1DN)(.*)$/);
    if (m) l = `P<IDN${m[1]}`;
  } else if (/^P[CLKEI1][A-Z1]{3}/.test(l)) {
    l = `P<${l.slice(2)}`;
  }

  // Convert trailing filler runs where '<' got read as K, L, C, or E (length >= 4)
  l = l.replace(/([<KLCE]{4,})$/, (run) => {
    const chevronCount = (run.match(/</g) || []).length;
    const klCount = (run.match(/[KL]/g) || []).length;
    if (chevronCount >= 1 || klCount >= 2 || /^([<KLCE])\1+$/.test(run)) {
      return "<".repeat(run.length);
    }
    return run;
  });

  // Pad/repair any mixed chevron/K/L/C/E inside chevron runs (e.g. <L< -> <<<)
  const body = l.slice(5).replace(/([<])([KLCE]{1,})([<])/g, (_, a, mid, c) =>
    `${a}${"<".repeat(mid.length)}${c}`
  );
  l = l.slice(0, 5) + body;

  // Check the name zone (EXCLUDING trailing '<' filler!) for missing '<<' separator
  const tailMatch = l.slice(5).match(/^(.*?)(<*)$/);
  const nameZone = tailMatch ? tailMatch[1] : l.slice(5);
  const tailChevrons = tailMatch ? tailMatch[2] : "";
  let fixedName = nameZone;
  if (!fixedName.includes("<<")) {
    fixedName = fixedName
      .replace(/<+[KLCE]<+/g, "<<")
      .replace(/([A-Z]{2,})(?:KK|LL|KL|LK|KC|CK|LC|CL)([A-Z]{2,})/g, "$1<<$2")
      .replace(/([A-Z]{3,})(?:<K|K<|<L|L<|<C|C<)([A-Z]{2,})/g, "$1<<$2");
  }
  // Also repair residual K/L/C flanking an existing '<' inside the name zone (e.g. <K or K< -> <<)
  fixedName = fixedName.replace(/([A-Z])<<([KLCE])([A-Z])/g, "$1<<$3");
  l = l.slice(0, 5) + fixedName + tailChevrons;

  return l;
}

function yymmddToIso(raw: string, kind: "dob" | "expiry"): string {
  const digits = fixMrzDigits(raw);
  if (!/^\d{6}$/.test(digits)) return "";
  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return "";
  const currentYY = new Date().getFullYear() % 100;
  const fullYear =
    kind === "dob" ? (yy > currentYY ? 1900 + yy : 2000 + yy) : 2000 + yy;
  return `${fullYear}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export function extractMrzTd3(text: string): {
  line1: string;
  line2: string;
  passportNumber: string;
  fullName: string;
  nationality: string;
  gender: "L" | "P" | "";
  dateOfBirth: string;
  expiryDate: string;
  personalNumber: string;
  mrzValid: boolean;
  checks: {
    passportNoOk: boolean;
    dobOk: boolean;
    expiryOk: boolean;
    compositeOk: boolean;
    personalNoOk: boolean;
  };
} | null {
  const rawLines = text
    .split(/\r?\n/)
    .map(normalizeMrzLine)
    .filter((l) => l.length >= 28);

  // Split concatenated single-line TD3 MRZ strings (e.g. 88 chars: line1 + line2 with no newline)
  const candidates: string[] = [];
  for (const line of rawLines) {
    if (line.length >= 72) {
      const mStart = line.search(/P[<CLKEI1][A-Z1]{3}/);
      if (mStart >= 0 && line.length - mStart >= 72) {
        candidates.push(line.slice(mStart, mStart + 44));
        candidates.push(line.slice(mStart + 44, mStart + 88));
        continue;
      }
      if (line.length >= 84) {
        candidates.push(line.slice(0, 44));
        candidates.push(line.slice(44, 88));
        continue;
      }
    }
    candidates.push(line);
  }

  let line1Idx = -1;
  for (let i = 0; i < candidates.length - 1; i++) {
    const l = candidates[i];
    // Tolerate OCR misreads of P<IDN such as PCIDN, PKIDN, PLIDN, P1DN, P<1DN
    if (
      /^P[<CLKEI1][A-Z1]{3}/.test(l) &&
      (l.includes("<<") || l.includes("IDN") || l.includes("1DN"))
    ) {
      line1Idx = i;
      break;
    }
    if (l.startsWith("P<") && l.includes("<<")) {
      line1Idx = i;
      break;
    }
  }

  // Fallback: locate a strong TD3 line 2 containing 3-letter country code + digits
  if (line1Idx === -1) {
    for (let i = 1; i < candidates.length; i++) {
      const probe = candidates[i];
      if (
        /^[A-Z0-9<]{9}[0-9OQDILZSGB][A-Z12568]{3}[0-9OQDILZSGB]{6}[0-9OQDILZSGB][MF<][0-9OQDILZSGB]{6}/.test(
          probe
        )
      ) {
        line1Idx = i - 1;
        break;
      }
    }
  }
  if (line1Idx === -1) return null;

  let line1Raw = repairMrzLine1Chevrons(candidates[line1Idx]);
  const line1 = line1Raw.padEnd(44, "<").slice(0, 44);
  const line2Raw = candidates[line1Idx + 1] || "";
  if (line2Raw.length < 28) return null;
  const line2Base = line2Raw.padEnd(44, "<").slice(0, 44);

  // Position-aware sanitization strictly conforming to 44-char ICAO 9303 TD3
  const passportCheck = fixMrzDigits(line2Base.slice(9, 10));
  const passportField = sanitizeTd3PassportField(line2Base.slice(0, 9), passportCheck);
  const natField = fixMrzAlpha(line2Base.slice(10, 13));
  const dobField = fixMrzDigits(line2Base.slice(13, 19));
  const dobCheck = fixMrzDigits(line2Base.slice(19, 20));
  const rawSex = line2Base.slice(20, 21);
  const sexField = rawSex === "M" || rawSex === "F" ? rawSex : "<";
  const expField = fixMrzDigits(line2Base.slice(21, 27));
  const expCheck = fixMrzDigits(line2Base.slice(27, 28));
  const optionalRaw = line2Base.slice(28, 42);
  const optionalCheckRaw = line2Base.slice(42, 43);
  const optionalAllEmpty =
    /^<+$/.test(optionalRaw) ||
    (/^[<KLC]{14}$/.test(optionalRaw) &&
      ((optionalRaw.match(/</g) || []).length >= 5 || /^[KL]+$/.test(optionalRaw)) &&
      /[<KLC0]/.test(optionalCheckRaw));
  const optionalField = optionalAllEmpty
    ? "<<<<<<<<<<<<<<"
    : optionalRaw
        .split("")
        .map((ch) => (ch === "<" ? "<" : fixMrzDigits(ch)))
        .join("");
  const optionalCheck = optionalAllEmpty
    ? optionalCheckRaw === "0"
      ? "0"
      : "<"
    : optionalCheckRaw === "<"
    ? "<"
    : fixMrzDigits(optionalCheckRaw);
  const compositeCheck = fixMrzDigits(line2Base.slice(43, 44));

  // Reconstruct sanitized 44-char TD3 line 2
  const line2 =
    passportField +
    passportCheck +
    natField +
    dobField +
    dobCheck +
    sexField +
    expField +
    expCheck +
    optionalField +
    optionalCheck +
    compositeCheck;

  // Name parsing: SELAMET<<SITI<ASIYAH -> SITI ASIYAH SELAMET
  const issuingState = fixMrzAlpha(line1.slice(2, 5)).replace(/<+/g, "");
  const namesRaw = line1.slice(5);
  const [surnamePart = "", givenPart = ""] = namesRaw.split("<<");
  const surname = fixMrzAlpha(surnamePart).replace(/<+/g, " ").trim();
  const given = fixMrzAlpha(givenPart).replace(/<+/g, " ").trim();
  const fullName = [given, surname]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  // Modulo 10 / Weights 7-3-1 check digits (ICAO 9303 TD3)
  const passportNoOk = computeIcaoCheckDigit(passportField) === passportCheck;
  const dobOk = computeIcaoCheckDigit(dobField) === dobCheck;
  const expiryOk = computeIcaoCheckDigit(expField) === expCheck;
  const personalNoOk = optionalAllEmpty
    ? optionalCheck === "<" || optionalCheck === "0"
    : computeIcaoCheckDigit(optionalField) === optionalCheck;
  const compositeInput =
    line2.slice(0, 10) + line2.slice(13, 20) + line2.slice(21, 43);
  const compositeOk = computeIcaoCheckDigit(compositeInput) === compositeCheck;

  const passportNumber = passportField.replace(/<+/g, "").trim();
  const personalNumber = optionalField.replace(/<+/g, "").trim();
  const gender: "L" | "P" | "" =
    sexField === "M" ? "L" : sexField === "F" ? "P" : "";
  const natRaw = natField.replace(/<+/g, "");
  const natCode = natRaw || issuingState || "IDN";
  const nationality = normalizeNationalityCode(natCode);

  return {
    line1,
    line2,
    passportNumber,
    fullName,
    nationality,
    gender,
    dateOfBirth: yymmddToIso(dobField, "dob"),
    expiryDate: yymmddToIso(expField, "expiry"),
    personalNumber,
    mrzValid: passportNoOk && dobOk && expiryOk && compositeOk,
    checks: {
      passportNoOk,
      dobOk,
      expiryOk,
      compositeOk,
      personalNoOk,
    },
  };
}

export interface MrzTd3BreakdownRow {
  label: string;
  value: string;
  note: string;
  valid?: boolean;
}

/**
 * Produces the structured ICAO 9303 TD3 field-by-field breakdown directly
 * from already-extracted 44-character MRZ lines (zero extra OCR work).
 */
export function describeMrzTd3Breakdown(
  line1Raw: string,
  line2Raw: string
): {
  line1: string;
  line2: string;
  mrzValid: boolean;
  rows: MrzTd3BreakdownRow[];
} | null {
  const l1 = normalizeMrzLine(line1Raw);
  const l2 = normalizeMrzLine(line2Raw);
  const parsed = extractMrzTd3(l2 ? `${l1}\n${l2}` : l1);
  if (!parsed) return null;

  const { line1, line2, checks, mrzValid } = parsed;
  const docType = line1.slice(0, 1) || "P";
  const issuingCode = line1.slice(2, 5).replace(/<+/g, "") || "IDN";
  const issuingLabel = issuingCode === "IDN" ? "Indonesia" : issuingCode;
  const namesPart = line1.slice(5);
  const [rawSurname = "", rawGiven = ""] = namesPart.split("<<");
  const surnameClean = rawSurname.replace(/<+$/g, "");
  const givenClean = rawGiven.replace(/<+$/g, "");
  const surnameDisplay = surnameClean.replace(/<+/g, " ").trim();
  const givenDisplay = givenClean.replace(/<+/g, " ").trim();

  const passportCheck = line2.slice(9, 10);
  const natCode = line2.slice(10, 13).replace(/<+/g, "") || issuingCode;
  const natLabel = natCode === "IDN" ? "Indonesia" : natCode;
  const dobRaw = line2.slice(13, 19);
  const dobCheck = line2.slice(19, 20);
  const sexRaw = line2.slice(20, 21);
  const expRaw = line2.slice(21, 27);
  const expCheck = line2.slice(27, 28);
  const optionalRaw = line2.slice(28, 42);
  const optionalClean = optionalRaw.replace(/<+/g, "");
  const optionalCheck = line2.slice(42, 43);
  const compositeCheck = line2.slice(43, 44);

  const dobDisplay = parsed.dateOfBirth
    ? `${isoToPassportDisplayDate(parsed.dateOfBirth)} (${parsed.dateOfBirth})`
    : dobRaw;
  const expDisplay = parsed.expiryDate
    ? `${isoToPassportDisplayDate(parsed.expiryDate)} (${parsed.expiryDate})`
    : expRaw;
  const sexValue =
    sexRaw === "F" ? "P / F" : sexRaw === "M" ? "L / M" : sexRaw || "—";
  const sexNote =
    sexRaw === "F"
      ? "Perempuan (Female)"
      : sexRaw === "M"
      ? "Laki-laki (Male)"
      : "Tidak tercantum";

  const rows: MrzTd3BreakdownRow[] = [
    {
      label: "Tipe Dokumen",
      value: docType,
      note: docType === "P" ? "Paspor (P<)" : `Kode dokumen (${docType}<)`,
    },
    {
      label: "Negara Penerbit",
      value: issuingCode,
      note: issuingLabel,
    },
    {
      label: "Nama Depan (Given Names)",
      value: givenDisplay || "—",
      note: givenClean ? `Dari ${givenClean}` : "Tidak tercantum",
    },
    {
      label: "Nama Belakang (Surname)",
      value: surnameDisplay || "—",
      note: surnameClean ? `Dari ${surnameClean}<<` : "Tidak tercantum",
    },
    {
      label: "Nama Lengkap (Manifest)",
      value: parsed.fullName || "—",
      note: "Format umum manifest",
    },
    {
      label: "Nomor Paspor",
      value: parsed.passportNumber || "—",
      note: `Check digit: ${passportCheck} (${checks.passportNoOk ? "Valid" : "Cek"})`,
      valid: checks.passportNoOk,
    },
    {
      label: "Kewarganegaraan",
      value: normalizeNationalityCode(natCode),
      note: natCode === "IDN" ? "Indonesia (ID)" : natLabel,
    },
    {
      label: "Tanggal Lahir",
      value: dobDisplay,
      note: `Dari ${dobRaw} (check digit: ${dobCheck})`,
      valid: checks.dobOk,
    },
    {
      label: "Jenis Kelamin",
      value: sexValue,
      note: sexNote,
    },
    {
      label: "Tanggal Habis Berlaku",
      value: expDisplay,
      note: `Dari ${expRaw} (check digit: ${expCheck})`,
      valid: checks.expiryOk,
    },
    {
      label: "Nomor Opsional / Personal",
      value: optionalClean || "—",
      note: optionalClean
        ? `Check digit: ${optionalCheck} (${checks.personalNoOk ? "Valid" : "Cek"})`
        : "Kosong",
      valid: optionalClean ? checks.personalNoOk : undefined,
    },
    {
      label: "Composite Check Digit",
      value: compositeCheck,
      note: checks.compositeOk ? "Seluruh digit cocok" : "Perlu Cek Manual",
      valid: checks.compositeOk,
    },
  ];

  return { line1, line2, mrzValid, rows };
}

function cleanLabelValue(raw: string): string {
  return raw
    .replace(/^[:;.\-\s]+/, "")
    .replace(/[|_~`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectPassportPageKind(rawText: string, hasMrz: boolean): PassportPageKind {
  const upper = rawText.toUpperCase();
  if (hasMrz) return "IDENTITAS";
  if (
    /ENDORS|PENGESAHAN|PENAMBAHAN\s+NAMA|NAMA\s+TAMBAHAN|ADDITIONAL\s+NAME|ADDITION\s+OF\s+NAME|ALSO\s+KNOWN\s+AS|CATATAN\s+PENGESAHAN|NAMA\s+TERTULIS/.test(
      upper
    )
  ) {
    return "ENDORSEMENT";
  }
  if (/REPUBLIK\s+INDONESIA|PASPOR|PASSPORT|TGL\.?\s*PENGELUARAN|KANTOR\s+YANG/.test(upper)) {
    return "IDENTITAS";
  }
  return "LAINNYA";
}

export function parseIndonesianPassportText(
  rawText: string,
  mrzTextOverride?: string
): PassportParsedFields {
  const mrz = extractMrzTd3(mrzTextOverride || "") || extractMrzTd3(rawText);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const upper = rawText.toUpperCase();
  const pageKind = detectPassportPageKind(rawText, Boolean(mrz));

  let passportNumber = mrz?.passportNumber || "";
  let fullName = mrz?.fullName || "";
  let endorsementName = "";
  let nationality = normalizeNationalityCode(
    mrz?.nationality || (upper.includes("INDONESIA") ? "ID" : "")
  );
  let gender: "L" | "P" | "" = mrz?.gender || "";
  let placeOfBirth = "";
  let dateOfBirth = mrz?.dateOfBirth || "";
  let issueDate = "";
  let expiryDate = mrz?.expiryDate || "";
  let issuingOffice = "";
  let registrationNo = "";

  // Passport Number fallback (e.g. X1234567, C1234567, E1234567)
  if (!passportNumber) {
    const pMatch = upper.match(/\b([A-Z]\d{7}|[A-Z]{2}\d{6})\b/);
    if (pMatch) passportNumber = pMatch[1];
  }

  // Collect ALL date tokens present in the OCR text (tolerates OCR spacing/punctuation/0-O errors)
  const fixYearDigits = (y: string) =>
    y.replace(/O/g, "0").replace(/I/g, "1").replace(/L/g, "1").replace(/S/g, "5").replace(/B/g, "8");
  const fixMonthToken = (tok: string): string => {
    const clean = tok
      .toUpperCase()
      .replace(/0/g, "O")
      .replace(/3/g, "E")
      .replace(/1/g, "I")
      .replace(/5/g, "S");
    return ID_MONTHS[clean] || ID_MONTHS[clean.slice(0, 3)] || "";
  };
  const extractAllIsoDates = (input: string): string[] => {
    const s = input.toUpperCase().replace(/[^A-Z0-9\s./-]/g, " ");
    const out: string[] = [];
    const seen = new Set<string>();
    const push = (iso: string) => {
      if (iso && !seen.has(iso)) {
        seen.add(iso);
        out.push(iso);
      }
    };
    const reWord = /\b(\d{1,2})[\s./-]*([A-Z0-9]{3,9})[\s./-]*([0-9OISBL]{4})\b/g;
    let m: RegExpExecArray | null;
    while ((m = reWord.exec(s)) !== null) {
      const ddNum = Number(m[1]);
      const mm = fixMonthToken(m[2]);
      const yyyy = fixYearDigits(m[3]);
      if (
        mm &&
        /^\d{4}$/.test(yyyy) &&
        ddNum >= 1 &&
        ddNum <= 31 &&
        Number(yyyy) >= 1900 &&
        Number(yyyy) <= 2060
      ) {
        push(`${yyyy}-${mm}-${String(ddNum).padStart(2, "0")}`);
      }
    }
    const reNum = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g;
    while ((m = reNum.exec(s)) !== null) {
      const dd = m[1].padStart(2, "0");
      const mm = m[2].padStart(2, "0");
      if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
        push(`${m[3]}-${mm}-${dd}`);
      }
    }
    return out;
  };

  const REG_CODE_RE = /\b([0-9][A-Z][0-9A-Z]{5,18}(?:-[A-Z0-9]{2,6})?)\b/i;
  const NOISE_WORD_RE =
    /\b(?:TEMPAT|LAHIR|PLACE|OF|BIRTH|TGL|TANGGAL|DATE|ISSUE|EXPIRY|HABIS|BERLAKU|PENGELUARAN|KELAMIN|SEX|KANTOR|YANG|MENGELUARKAN|ISSUING|OFFICE|IMIGRASI|KANIM|NO|REG|REGISTRASI|REPUBLIK|INDONESIA|PASPOR|PASSPORT|KEWARGANEGARAAN|NATIONALITY|NAMA|LENGKAP|FULL|NAME|JENIS|TYPE|KODE|NEGARA|COUNTRY|CODE|IDN|L\/M|P\/F)\b/gi;

  const stripRegAndNoise = (raw: string): string =>
    cleanLabelValue(
      raw
        .toUpperCase()
        .replace(REG_CODE_RE, " ")
        .replace(/\b\d{1,2}[\s./-]*[A-Z0-9]{3,9}[\s./-]*[0-9OISBL]{4}\b/g, " ")
        .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/g, " ")
        .replace(/\b[LP]\s*\/\s*[MF]\b/g, " ")
        .replace(NOISE_WORD_RE, " ")
        .replace(/[^A-Z\s.,'-]/g, " ")
    );

  const pickCityTokens = (raw: string): string => {
    const cleaned = stripRegAndNoise(raw);
    if (!cleaned || cleaned.length < 3 || cleaned.length > 48) return "";
    const parts = cleaned.split(/\s+/).filter((t) => t.length >= 2);
    if (!parts.length) return "";
    return parts.slice(-3).join(" ");
  };

  // Extract fields line-by-line (handles wrapped labels & 2-column Indonesian e-passport rows)
  for (let i = 0; i < lines.length; i++) {
    const lineU = lines[i].toUpperCase();
    const nextLine = lines[i + 1] || "";
    const nextLine2 = lines[i + 2] || "";
    const nextLine3 = lines[i + 3] || "";

    if (
      !fullName &&
      /(?:NAMA\s+LENGKAP|FULL\s+NAME|SURNAME\/GIVEN)/.test(lineU) &&
      !lineU.includes("PENAMBAHAN") &&
      !lineU.includes("TAMBAHAN") &&
      !lineU.includes("ADDITIONAL")
    ) {
      const same = lineU.split(/NAMA\s+LENGKAP|FULL\s+NAME/)[1] || "";
      const val = cleanLabelValue(same) || cleanLabelValue(nextLine);
      if (val && val.length >= 3 && !/PASPOR|PASSPORT|KELAMIN|SEX|KEWARGANEGARAAN|NATIONALITY/.test(val)) {
        fullName = val.toUpperCase();
      }
    }

    if (
      !endorsementName &&
      /(?:PENAMBAHAN\s+NAMA|ADDITION\s+OF\s+NAME|NAMA\s+TAMBAHAN|ADDITIONAL\s+NAME|ALSO\s+KNOWN\s+AS|BEARER.?S?\s+NAME\s+IS)/.test(
        lineU
      )
    ) {
      const ENDORSE_NOISE_RE =
        /^(?:CATATAN|PENGESAHAN|ENDORS\w*|NAMA\s+TAMBAHAN|ADDITIONAL\s+NAME|PENAMBAHAN\s+NAMA|ADDITION\s+OF\s+NAME|REPUBLIK|INDONESIA|IMIGRASI|KANTOR|PASPOR|PASSPORT|HALAMAN|PAGE|TANGGAL|DATE|NO\.?\s*REG|TANDA\s+TANGAN|SIGNATURE)$/i;
      const stripEndorseLabel = (s: string) =>
        cleanLabelValue(
          s
            .replace(
              /^.*?(?:ADDITIONAL\s+NAME|NAMA\s+TAMBAHAN|ADDITION\s+OF\s+NAME|PENAMBAHAN\s+NAMA|ALSO\s+KNOWN\s+AS|BEARER.?S?\s+NAME\s+IS|ADALAH|SEBAGAI)\s*[:\-/]?\s*/i,
              ""
            )
            .replace(/^[\s:/.,\-]+/, "")
        )
          .toUpperCase()
          .replace(/[^A-Z0-9\s'./-]/g, " ")
          .replace(/\s+/g, " ")
          .replace(/\s*\/\s*$/, "")
          .trim();

      const candidates = [
        stripEndorseLabel(lines[i]),
        cleanLabelValue(nextLine).toUpperCase().replace(/[^A-Z\s'./-]/g, " ").replace(/\s+/g, " ").trim(),
        cleanLabelValue(nextLine2).toUpperCase().replace(/[^A-Z\s'./-]/g, " ").replace(/\s+/g, " ").trim(),
        cleanLabelValue(nextLine3).toUpperCase().replace(/[^A-Z\s'./-]/g, " ").replace(/\s+/g, " ").trim(),
      ];

      for (const rawCand of candidates) {
        const cleaned = rawCand.replace(/^[\s:/.,\-]+|[\s:/.,\-]+$/g, "").trim();
        if (!cleaned || cleaned.length < 3) continue;
        if (ENDORSE_NOISE_RE.test(cleaned)) continue;
        if (
          /\b(?:CATATAN\s+PENGESAHAN|ENDORS\w*|NAMA\s+TAMBAHAN|ADDITIONAL\s+NAME|PENAMBAHAN\s+NAMA|ADDITION\s+OF\s+NAME)\b/.test(
            cleaned
          )
        ) {
          continue;
        }
        const words = cleaned.split(/\s+/).filter((w) => /^[A-Z]{2,}$/.test(w));
        if (words.length >= 1) {
          endorsementName = cleaned;
          break;
        }
      }
    }

    if (!placeOfBirth && /(?:TEMPAT\s+LAHIR|PLACE\s+OF\s+BIRTH|TEMPAT\/TGL)/.test(lineU)) {
      const afterLabel = lines[i].split(/(?:PLACE\s+OF\s+BIRTH|TEMPAT\s+LAHIR)[:\s]*/i)[1] || "";
      const candidates = [afterLabel, nextLine, nextLine2];
      for (const cand of candidates) {
        const city = pickCityTokens(cand);
        if (city && !/^P[<CLKEI]/.test(cand.replace(/\s+/g, "").toUpperCase())) {
          placeOfBirth = city;
          break;
        }
      }
      if (!dateOfBirth) {
        const poolDates = [
          ...extractAllIsoDates(lines[i]),
          ...extractAllIsoDates(nextLine),
          ...extractAllIsoDates(nextLine2),
        ];
        if (poolDates[0]) dateOfBirth = poolDates[0];
      }
    }

    if (!gender && /(?:JENIS\s+KELAMIN|KELAMIN|SEX)/.test(lineU)) {
      const pool = `${lineU} ${nextLine.toUpperCase()} ${nextLine2.toUpperCase()}`;
      if (/\bL\s*\/\s*M\b/.test(pool) || /\b(?:LAKI|MALE|PRIA)\b/.test(pool)) gender = "L";
      else if (/\bP\s*\/\s*F\b/.test(pool) || /\b(?:PEREMPUAN|FEMALE|WANITA)\b/.test(pool)) gender = "P";
      else if (/\bP\b/.test(nextLine.toUpperCase()) || /\bF\b/.test(nextLine.toUpperCase())) gender = "P";
      else if (/\bL\b/.test(nextLine.toUpperCase()) || /\bM\b/.test(nextLine.toUpperCase())) gender = "L";
    }

    if (/(?:TGL\.?\s*PENGELUARAN|TANGGAL\s+PENGELUARAN|DATE\s+OF\s+ISSUE|DIKELUARKAN\s+TGL|TGL\.?\s*TERBIT)/.test(lineU)) {
      const rowDates = [
        ...extractAllIsoDates(lines[i]),
        ...extractAllIsoDates(nextLine),
        ...extractAllIsoDates(nextLine2),
      ].filter((d) => d !== dateOfBirth);
      if (!issueDate && rowDates.length >= 1) {
        const nonExpiry = rowDates.find((d) => d !== expiryDate);
        issueDate = nonExpiry || rowDates[0];
      }
      if (!expiryDate && rowDates.length >= 2 && /(?:HABIS|EXPIRY)/.test(lineU)) {
        expiryDate = rowDates[rowDates.length - 1];
      }
    }

    if (!expiryDate && /(?:HABIS\s+BERLAKU|DATE\s+OF\s+EXPIRY|BERLAKU\s+S\.?D|EXPIRY)/.test(lineU)) {
      const rowDates = [
        ...extractAllIsoDates(lines[i]),
        ...extractAllIsoDates(nextLine),
        ...extractAllIsoDates(nextLine2),
      ];
      if (rowDates.length) {
        expiryDate = rowDates[rowDates.length - 1];
      }
    }

    if (!registrationNo && /(?:NO\.?\s*REG|REG\.?\s*NO|REGISTRASI)/.test(lineU)) {
      const pool = `${lines[i]} ${nextLine} ${nextLine2}`;
      const mCode = pool.match(REG_CODE_RE);
      if (mCode) {
        registrationNo = mCode[1].toUpperCase();
      } else {
        const mReg = pool.match(/(?:NO\.?\s*REG(?:ISTRASI)?|REG\.?\s*NO)[.:\s#-]*([A-Z0-9./-]{5,32})/i);
        if (mReg) registrationNo = mReg[1].toUpperCase();
      }
    }

    if (!issuingOffice && /(?:KANTOR\s+YANG\s+MENGELUARKAN|ISSUING\s+OFFICE|KANTOR\s+IMIGRASI|\bKANIM\b)/.test(lineU)) {
      const block = `${lines[i]} ${nextLine} ${nextLine2}`;
      const mKanim = block.match(/((?:KANIM|KANTOR\s+IMIGRASI)[^,\n]{2,50})/i);
      if (mKanim) {
        issuingOffice = cleanLabelValue(mKanim[1]).toUpperCase();
      } else {
        const inline = lines[i].split(/(?:MENGELUARKAN|ISSUING\s+OFFICE|IMIGRASI)[:\s/-]*/i)[1] || "";
        const candidates = [inline, nextLine, nextLine2, nextLine3];
        for (const cand of candidates) {
          if (/^P[<CLKEI]/.test(cand.replace(/\s+/g, "").toUpperCase())) break;
          const city = pickCityTokens(cand);
          if (city) {
            issuingOffice = city;
            break;
          }
        }
      }
    }
  }

  // Fallback registration number for Indonesian e-passport codes (e.g. 1A53LF4717-BRS or 1A51LF4155ACQX)
  if (!registrationNo) {
    const mCode = upper.match(REG_CODE_RE);
    if (mCode && mCode[1].toUpperCase() !== passportNumber) {
      registrationNo = mCode[1].toUpperCase();
    }
  }

  // Fallback Kantor Imigrasi from the same row as the registration code (standard Indonesian layout)
  if (!issuingOffice && registrationNo) {
    for (const ln of lines) {
      if (ln.toUpperCase().includes(registrationNo)) {
        const city = pickCityTokens(ln);
        if (city) {
          issuingOffice = city;
          break;
        }
      }
    }
  }

  // Fallback Tempat Lahir from the same row as the gender marker (L/M or P/F)
  if (!placeOfBirth) {
    for (const ln of lines) {
      if (/\b[LP]\s*\/\s*[MF]\b/i.test(ln)) {
        const city = pickCityTokens(ln);
        if (city) {
          placeOfBirth = city;
          break;
        }
      }
    }
  }

  // Cross-check ALL dates chronologically (fixes 2-column horizontal rows!)
  const allDates = extractAllIsoDates(rawText).sort();
  if (!dateOfBirth && allDates.length >= 1) {
    const oldest = allDates[0];
    if (oldest !== expiryDate && oldest !== issueDate) dateOfBirth = oldest;
  }
  if (!expiryDate && allDates.length >= 2) {
    expiryDate = allDates[allDates.length - 1];
  }
  if (!issueDate && expiryDate) {
    const expYear = Number(expiryDate.slice(0, 4));
    const expMD = expiryDate.slice(4); // "-MM-DD"
    const matchIssue = allDates.find((d) => {
      if (d === expiryDate || d === dateOfBirth) return false;
      const y = Number(d.slice(0, 4));
      return (expYear - y === 5 || expYear - y === 10) && d.slice(4) === expMD;
    });
    if (matchIssue) {
      issueDate = matchIssue;
    } else {
      const between = allDates.find(
        (d) => d !== dateOfBirth && d !== expiryDate && d < expiryDate
      );
      if (between) issueDate = between;
    }
  }

  // Fallback for endorsement page without explicit header phrasing
  if (pageKind === "ENDORSEMENT" && !endorsementName) {
    const mAnak = rawText.match(/\b([A-Z][A-Z\s'.-]{3,50}(?:ANAK\s+DARI|BIN|BINTI)\s+[A-Z][A-Z\s'.-]{2,40})\b/i);
    if (mAnak) {
      endorsementName = cleanLabelValue(mAnak[1]).toUpperCase();
    } else {
      const headerBanRe =
        /REPUBLIK|INDONESIA|IMIGRASI|KANTOR|PASPOR|PASSPORT|ENDORS|CATATAN|PENGESAHAN|TAMBAHAN|ADDITIONAL|ADDITION|NAMA|NAME|HALAMAN|PAGE|NO\.?\s*REG/;
      for (const ln of lines) {
        const up = ln.toUpperCase().replace(/[^A-Z\s'.-]/g, " ").replace(/\s+/g, " ").trim();
        if (!up || headerBanRe.test(up)) continue;
        if (/^[A-Z]{2,}(?:\s+[A-Z]{2,}){1,4}$/.test(up)) {
          endorsementName = up;
          break;
        }
      }
    }
  }

  return {
    pageKind,
    passportNumber,
    fullName,
    endorsementName,
    nationality,
    gender,
    placeOfBirth,
    dateOfBirth,
    issueDate,
    expiryDate,
    issuingOffice,
    registrationNo,
    personalNumber: mrz?.personalNumber || "",
    mrzLine1: mrz?.line1 || "",
    mrzLine2: mrz?.line2 || "",
    mrzValid: mrz ? mrz.mrzValid : null,
    checks: mrz
      ? mrz.checks
      : {
          passportNoOk: null,
          dobOk: null,
          expiryOk: null,
          compositeOk: null,
          personalNoOk: null,
        },
  };
}

/* --------------------- ENDORSEMENT PROGRESSIVE MATCH ---------------------- */

export interface EndorsementMatchResult {
  record: PassportManifestRecord;
  index: number;
  matchedWords: number;
  exact: boolean;
}

function tokenizePersonName(name: string): string[] {
  return String(name || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) dp[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

/**
 * Matches an endorsement name (e.g. "SUMISEH SUKARYO") against manifest records
 * progressively: starts by matching word 1; if >1 candidate matches, narrows by
 * word 2, then word 3, etc., until a single unique record matches.
 * Allows Levenshtein distance <= 1 (for words >= 4 chars) only when exact
 * matching produces 0 candidates on that step.
 */
export function findBestEndorsementMatch(
  records: PassportManifestRecord[],
  endorsementName: string
): EndorsementMatchResult | null {
  const eTokens = tokenizePersonName(endorsementName);
  if (eTokens.length === 0 || records.length === 0) return null;

  let pool = records
    .map((record, index) => ({
      record,
      index,
      tokens: tokenizePersonName(record.fullName),
    }))
    .filter((entry) => entry.tokens.length > 0);

  if (pool.length === 0) return null;

  let usedExact = true;

  for (let k = 0; k < eTokens.length; k++) {
    const targetWord = eTokens[k];
    let stepMatches = pool.filter((entry) => entry.tokens[k] === targetWord);

    if (stepMatches.length === 0 && targetWord.length >= 4) {
      const fuzzyMatches = pool.filter((entry) => {
        const w = entry.tokens[k];
        return Boolean(w && w.length >= 4 && levenshteinDistance(w, targetWord) <= 1);
      });
      if (fuzzyMatches.length > 0) {
        stepMatches = fuzzyMatches;
        usedExact = false;
      }
    }

    if (stepMatches.length === 1) {
      return {
        record: stepMatches[0].record,
        index: stepMatches[0].index,
        matchedWords: k + 1,
        exact: usedExact,
      };
    }
    if (stepMatches.length === 0) {
      return null;
    }
    pool = stepMatches;
  }

  return null;
}

/* ----------------------------- SAMPLE DATA -------------------------------- */

export const PRELOADED_PASSPORT_ASSET_URL =
  "/assets/aistudio/Screenshot_2026-12-30-19-51-01-635_com.mi.android.globalFileexplorer_06774b26.png";

export const PRELOADED_PASSPORT_RECORD: PassportManifestRecord = {
  id: "preload-x5291130",
  queueItemId: "preload-q-x5291130",
  sourceFileName: "PASPOR_NUR_FALAH_SYARIF_X5291130.png",
  sourcePageNumber: 1,
  passportNumber: "X5291130",
  fullName: "NUR FALAH SYARIF",
  endorsementName: "",
  nationality: "ID",
  gender: "L",
  placeOfBirth: "PEMALANG",
  dateOfBirth: "1976-07-05",
  issueDate: "2025-02-25",
  expiryDate: "2035-02-25",
  issuingOffice: "PEMALANG",
  registrationNo: "1A53LF4717-BRS",
  personalNumber: "33271205070002",
  mrzLine1: "P<IDNSYARIF<<NUR<FALAH<<<<<<<<<<<<<<<<<<<<<<",
  mrzLine2: "X5291130<6IDN7607051M35022513327120507000266",
  mrzValid: true,
  mrzChecks: {
    passportNoOk: true,
    dobOk: true,
    expiryOk: true,
    compositeOk: true,
    personalNoOk: true,
  },
  notes: "Pre-load otomatis — MRZ Valid (5/5 check digit cocok)",
  updatedAt: new Date().toISOString(),
};

export const SAMPLE_PASSPORT_RECORDS: PassportManifestRecord[] = [
  PRELOADED_PASSPORT_RECORD,
  {
    id: "sample-1",
    sourceFileName: "CONTOH_PASPOR_AHMAD.pdf",
    sourcePageNumber: 2,
    passportNumber: "C4829104",
    fullName: "AHMAD FAUZI",
    endorsementName: "AHMAD FAUZI BIN HASYIM",
    nationality: "ID",
    gender: "L",
    placeOfBirth: "YOGYAKARTA",
    dateOfBirth: "1984-05-14",
    issueDate: "2023-08-10",
    expiryDate: "2033-08-10",
    issuingOffice: "KANIM KELAS I TPI YOGYAKARTA",
    registrationNo: "1H11AD1490-ABM",
    personalNumber: "",
    mrzLine1: "P<IDNFAUZI<<AHMAD<<<<<<<<<<<<<<<<<<<<<<<<<<<",
    mrzLine2: "C4829104<8IDN8405140M3308109<<<<<<<<<<<<<<04",
    mrzValid: true,
    mrzChecks: {
      passportNoOk: true,
      dobOk: true,
      expiryOk: true,
      compositeOk: true,
      personalNoOk: true,
    },
    originalBytes: 2_450_000,
    reducedBytes: 312_000,
    notes: "Data contoh — termasuk halaman endorsement 3 suku kata",
    updatedAt: new Date().toISOString(),
  },
  {
    id: "sample-2",
    sourceFileName: "CONTOH_PASPOR_SITI.jpg",
    sourcePageNumber: 1,
    passportNumber: "X7190342",
    fullName: "SITI NURHALIZA",
    endorsementName: "SITI NURHALIZA BINTI RAHMAN",
    nationality: "ID",
    gender: "P",
    placeOfBirth: "SURABAYA",
    dateOfBirth: "1990-11-22",
    issueDate: "2024-02-05",
    expiryDate: "2034-02-05",
    issuingOffice: "KANIM KELAS I KHUSUS TPI SURABAYA",
    registrationNo: "1K22SB0911-YTR",
    personalNumber: "",
    mrzLine1: "P<IDNNURHALIZA<<SITI<<<<<<<<<<<<<<<<<<<<<<<<",
    mrzLine2: "X7190342<3IDN9011229F3402052<<<<<<<<<<<<<<04",
    mrzValid: true,
    mrzChecks: {
      passportNoOk: true,
      dobOk: true,
      expiryOk: true,
      compositeOk: true,
      personalNoOk: true,
    },
    originalBytes: 1_890_000,
    reducedBytes: 248_000,
    notes: "Data contoh siap export CSV / ZIP",
    updatedAt: new Date().toISOString(),
  },
  {
    id: "sample-3",
    sourceFileName: "CONTOH_PASPOR_BUDI.pdf",
    sourcePageNumber: 2,
    passportNumber: "E3051928",
    fullName: "BUDI SANTOSO",
    endorsementName: "",
    nationality: "ID",
    gender: "L",
    placeOfBirth: "SEMARANG",
    dateOfBirth: "1976-03-08",
    issueDate: "2022-06-18",
    expiryDate: "2027-06-18",
    issuingOffice: "KANIM KELAS I TPI SEMARANG",
    registrationNo: "1E09SM4412-KLP",
    personalNumber: "",
    mrzLine1: "P<IDNSANTOSO<<BUDI<<<<<<<<<<<<<<<<<<<<<<<<<<",
    mrzLine2: "E3051928<2IDN7603086M2706188<<<<<<<<<<<<<<02",
    mrzValid: true,
    mrzChecks: {
      passportNoOk: true,
      dobOk: true,
      expiryOk: true,
      compositeOk: true,
      personalNoOk: true,
    },
    originalBytes: 3_120_000,
    reducedBytes: 398_000,
    notes: "Data contoh — cek masa berlaku H-6 bulan sebelum keberangkatan",
    updatedAt: new Date().toISOString(),
  },
];

/* ------------------------------ CSV EXPORT -------------------------------- */

function escapeCsvFormula(raw: string): string {
  const s = String(raw ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildPassportManifestCsv(records: PassportManifestRecord[]): string {
  const headers = [
    "No",
    "Nomor Paspor",
    "Nama Lengkap",
    "Nama Tambahan (Endorsement)",
    "Kewarganegaraan",
    "L/P",
    "Tempat Lahir",
    "Tanggal Lahir",
    "Tanggal Terbit",
    "Tanggal Habis Berlaku",
    "Kantor Imigrasi",
    "No. Registrasi",
    "NIK / No. Opsional MRZ",
    "Status MRZ",
    "File Sumber",
    "Ukuran Asli (KB)",
    "Ukuran Reduced (KB)",
    "Catatan",
  ];
  const rows = records.map((r, idx) => [
    String(idx + 1),
    r.passportNumber,
    r.fullName,
    r.endorsementName,
    normalizeNationalityCode(r.nationality),
    r.gender,
    r.placeOfBirth,
    r.dateOfBirth,
    r.issueDate,
    r.expiryDate,
    r.issuingOffice,
    r.registrationNo,
    r.personalNumber || "",
    r.mrzValid === true
      ? "MRZ VALID"
      : r.mrzValid === false
      ? "PERLU CEK MANUAL"
      : "MANUAL",
    r.sourceFileName,
    r.originalBytes ? String(Math.round(r.originalBytes / 1024)) : "",
    r.reducedBytes ? String(Math.round(r.reducedBytes / 1024)) : "",
    r.notes || "",
  ]);
  const body = [headers, ...rows]
    .map((line) => line.map(escapeCsvFormula).join(","))
    .join("\r\n");
  // UTF-8 BOM for Microsoft Excel compatibility
  return `\uFEFF${body}`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
