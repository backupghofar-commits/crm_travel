/* ============================================================================
   CLIENT-SIDE PDF.JS RENDERER, TESSERACT.JS OCR ENGINE & JSZIP EXPORTER
   ----------------------------------------------------------------------------
   Runs 100% in the browser for instant preview, offline-friendly privacy,
   multi-page PDF splitting (hal. 2–3 identitas, hal. 4–5 endorsement), and
   structured ZIP batch downloads.
   ============================================================================ */

import JSZip from "jszip";
import type { Worker as TesseractWorker } from "tesseract.js";
import {
  buildPassportManifestCsv,
  dataUrlToUint8Array,
  estimateDataUrlBytes,
  loadImageFromDataUrl,
  parseIndonesianPassportText,
  rotateImageByDegrees,
  sanitizeFileStem,
  triggerBlobDownload,
  type PassportManifestRecord,
  type PassportParsedFields,
  type PassportQueueItem,
} from "@/lib/id-passport-scanner";

let pdfjsLoadedPromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function getPdfJs() {
  if (!pdfjsLoadedPromise) {
    pdfjsLoadedPromise = (async () => {
      const pdfjs = await import("pdfjs-dist");
      const workerUrlMod = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;
      return pdfjs;
    })();
  }
  return pdfjsLoadedPromise;
}

export interface RenderedPdfPage {
  pageNumber: number;
  totalPages: number;
  dataUrl: string;
  byteSize: number;
  width: number;
  height: number;
}

/**
 * Renders every page of a multi-page PDF into a high-resolution JPEG data URL
 * strictly on the client using PDF.js so each page (e.g., hal. 2–3 identitas &
 * hal. 4–5 endorsement) becomes an independent queue item.
 */
export async function renderPdfPagesToImages(
  file: File,
  onProgress?: (page: number, total: number) => void
): Promise<RenderedPdfPage[]> {
  const pdfjs = await getPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const doc = await loadingTask.promise;
  const totalPages = Math.min(doc.numPages, 30); // safety cap for huge PDFs
  const results: RenderedPdfPage[] = [];

  for (let p = 1; p <= totalPages; p++) {
    onProgress?.(p, totalPages);
    const page = await doc.getPage(p);
    const baseViewport = page.getViewport({ scale: 1 });
    const longest = Math.max(baseViewport.width, baseViewport.height, 1);
    const targetScale = Math.min(2.6, Math.max(1.5, 2200 / longest));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      page.cleanup();
      continue;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      canvas,
      viewport,
    }).promise;

    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    results.push({
      pageNumber: p,
      totalPages: doc.numPages,
      dataUrl,
      byteSize: estimateDataUrlBytes(dataUrl),
      width: canvas.width,
      height: canvas.height,
    });
    page.cleanup();
  }

  await loadingTask.destroy().catch(() => undefined);
  return results;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Gagal membaca file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

/* ----------------------------- ZIP EXTRACTOR ------------------------------ */

const ZIP_MAX_EXTRACTED_FILES = 60;
const ZIP_MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB safety cap

function guessMimeFromExt(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

/**
 * Safely unpacks supported passport files (JPG, PNG, WEBP, PDF) from a user-
 * uploaded ZIP archive entirely in the browser. Skips __MACOSX metadata,
 * dotfiles, directories, unsafe paths, and caps file count / uncompressed size.
 */
export async function extractSupportedFilesFromZip(
  zipFile: File,
  onProgress?: (text: string) => void
): Promise<{ files: File[]; skipped: string[] }> {
  onProgress?.(`Membuka arsip ZIP: ${zipFile.name}...`);
  const zip = await JSZip.loadAsync(await zipFile.arrayBuffer());
  const files: File[] = [];
  const skipped: string[] = [];
  let totalBytes = 0;

  const entries = Object.values(zip.files).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  for (const entry of entries) {
    if (entry.dir) continue;
    const rawPath = entry.name.replace(/\\/g, "/");
    const baseName = rawPath.split("/").pop() || "";

    // Security & metadata filtering
    if (
      !baseName ||
      rawPath.startsWith("/") ||
      rawPath.includes("..") ||
      rawPath.includes("__MACOSX/") ||
      baseName.startsWith(".")
    ) {
      continue;
    }

    if (!/\.(jpe?g|png|webp|pdf)$/i.test(baseName)) {
      skipped.push(`"${baseName}" (format di dalam ZIP tidak didukung)`);
      continue;
    }

    if (files.length >= ZIP_MAX_EXTRACTED_FILES) {
      skipped.push(
        `"${baseName}" dilewati (batas maksimal ${ZIP_MAX_EXTRACTED_FILES} file per ZIP)`
      );
      continue;
    }

    onProgress?.(`Mengekstrak ${baseName} dari ${zipFile.name}...`);
    const u8 = await entry.async("uint8array");
    totalBytes += u8.byteLength;
    if (totalBytes > ZIP_MAX_UNCOMPRESSED_BYTES) {
      skipped.push(
        `"${baseName}" dilewati (total ukuran isi ZIP melebihi batas 100 MB)`
      );
      break;
    }

    // Copy into an independent ArrayBuffer to satisfy strict BlobPart typing
    const safeBytes = new Uint8Array(u8.byteLength);
    safeBytes.set(u8);
    const mime = guessMimeFromExt(baseName);
    files.push(new File([safeBytes], baseName, { type: mime }));
  }

  return { files, skipped };
}

/* ---------------------------- TESSERACT OCR ------------------------------- */

let ocrWorkerPromise: Promise<TesseractWorker> | null = null;
let ocrQueue: Promise<unknown> = Promise.resolve();

async function getOcrWorker(): Promise<TesseractWorker> {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng");
      return worker;
    })().catch((err) => {
      ocrWorkerPromise = null;
      throw err;
    });
  }
  return ocrWorkerPromise;
}

/**
 * Scales an oversized image down strictly for Tesseract OCR input so scanning
 * stays fast without modifying the stored original or reduced images.
 */
function prepareOcrInputDataUrl(
  img: HTMLImageElement,
  originalDataUrl: string,
  maxLongSide = 1600
): string {
  const srcW = img.naturalWidth || 1;
  const srcH = img.naturalHeight || 1;
  const longest = Math.max(srcW, srcH);
  if (longest <= maxLongSide) return originalDataUrl;

  const scale = maxLongSide / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return originalDataUrl;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

type MrzContrastProfile = "soft" | "bin150" | "bin185";

/**
 * Generates a crisp, watermark-cleared high-contrast crop of the TD3 MRZ region
 * with a white quiet-zone border so Tesseract reads every letter, digit, and
 * chevron (<) accurately without confusing '<' with L or K.
 */
async function buildMrzBoostedCanvas(
  source: HTMLImageElement | string,
  isMrzStrip: boolean,
  profile: MrzContrastProfile = "soft"
): Promise<{ dataUrl: string; canvas: HTMLCanvasElement | null }> {
  const img =
    typeof source === "string" ? await loadImageFromDataUrl(source) : source;
  const srcW = img.naturalWidth || 1;
  const srcH = img.naturalHeight || 1;
  const cropY = isMrzStrip ? 0 : Math.round(srcH * 0.62);
  const cropH = Math.max(40, srcH - cropY);
  const scale =
    profile === "soft"
      ? isMrzStrip
        ? srcW < 1000
          ? 2
          : srcW < 1500
          ? 1.5
          : 1
        : srcW < 1400
        ? 1.5
        : 1
      : srcW < 1200
      ? 2.5
      : 1.5;
  const pad = isMrzStrip ? 32 : 20;

  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(cropH * scale);
  const canvas = document.createElement("canvas");
  canvas.width = drawW + pad * 2;
  canvas.height = drawH + pad * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { dataUrl: typeof source === "string" ? source : "", canvas: null };

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, cropY, srcW, cropH, pad, pad, drawW, drawH);

  try {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let v: number;
      if (profile === "bin150") {
        v = gray < 150 ? 0 : 255;
      } else if (profile === "bin185") {
        v = gray < 185 ? 0 : 255;
      } else {
        // Clear faint guilloché passport watermarks to white while preserving crisp OCR-B ink
        if (gray >= 170) {
          v = 255;
        } else if (gray <= 125) {
          v = Math.max(0, Math.round(gray * 0.45));
        } else {
          const t = (gray - 125) / 45;
          v = Math.round(56 + t * 199);
        }
      }
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
    ctx.putImageData(imageData, 0, 0);
  } catch {
    // Fallback without pixel boost if canvas read fails
  }

  return { dataUrl: canvas.toDataURL("image/png"), canvas };
}

/**
 * Generates a clean high-contrast grayscale crop of the Indonesian e-passport
 * VIZ right/middle text zone (avoiding the portrait and MRZ) to rescue any
 * missing Tempat Lahir, Tgl Terbit, Kantor Imigrasi, or No. Reg fields.
 */
function buildVizBoostedDataUrl(img: HTMLImageElement): string | null {
  const srcW = img.naturalWidth || 1;
  const srcH = img.naturalHeight || 1;
  const cropX = Math.round(srcW * 0.22);
  const cropY = Math.round(srcH * 0.12);
  const cropW = Math.max(60, srcW - cropX);
  const cropH = Math.max(60, Math.round(srcH * 0.7));
  const scale = cropW < 1200 ? 1.5 : 1;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cropW * scale);
  canvas.height = Math.round(cropH * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height);

  try {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      // Push colored guilloché background toward white while keeping dark label/value ink crisp
      let v: number;
      if (gray >= 168) v = 255;
      else if (gray <= 110) v = Math.max(0, Math.round(gray * 0.5));
      else v = Math.round(55 + ((gray - 110) / 58) * 200);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
    ctx.putImageData(imageData, 0, 0);
  } catch {
    return null;
  }

  return canvas.toDataURL("image/png");
}

interface DetectedMrzLineGeometry {
  count: number;
  chevrons: Array<{ idx: number; normPos: number }>;
}

/**
 * Uses pure pixel geometry on the binarized MRZ canvas to identify '<' chevrons
 * (hollow top-left/bottom-left corners, centered left vertex, open right mouth,
 * top & bottom arms leaning right). Distinguishes real '<' from L, K, C, and E
 * in ~2 ms with zero hardcoding of names.
 */
function detectMrzChevronGeometry(
  canvas: HTMLCanvasElement | null
): DetectedMrzLineGeometry[] {
  if (!canvas) return [];
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  const w = canvas.width;
  const h = canvas.height;
  if (w < 120 || h < 40) return [];

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return [];
  }

  const isDark = (x: number, y: number): boolean => {
    const idx = (y * w + x) * 4;
    return data[idx] < 140;
  };

  // 1. Horizontal projection -> detect the two MRZ text line bands
  const rowCounts = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let cnt = 0;
    for (let x = 0; x < w; x++) {
      if (isDark(x, y)) cnt++;
    }
    rowCounts[y] = cnt;
  }
  const minRowInk = Math.max(20, Math.round(w * 0.025));
  const rawBands: Array<{ y0: number; y1: number; ink: number }> = [];
  let inBand = false;
  let bStart = 0;
  let bInk = 0;
  for (let y = 0; y < h; y++) {
    if (rowCounts[y] >= minRowInk) {
      if (!inBand) {
        inBand = true;
        bStart = y;
        bInk = 0;
      }
      bInk += rowCounts[y];
    } else if (inBand) {
      inBand = false;
      if (y - bStart >= 10) {
        rawBands.push({ y0: bStart, y1: y - 1, ink: bInk });
      }
    }
  }
  if (inBand && h - bStart >= 10) {
    rawBands.push({ y0: bStart, y1: h - 1, ink: bInk });
  }
  if (rawBands.length < 2) return [];

  // Take the 2 strongest (bottom-most/heaviest) bands in top-to-bottom order
  const twoBands = [...rawBands]
    .sort((a, b) => b.ink - a.ink)
    .slice(0, 2)
    .sort((a, b) => a.y0 - b.y0);

  // 2. For each line band, segment character boxes along X and test '<' geometry
  const out: DetectedMrzLineGeometry[] = [];
  for (const band of twoBands) {
    const colCounts = new Int32Array(w);
    for (let x = 0; x < w; x++) {
      let cnt = 0;
      for (let y = band.y0; y <= band.y1; y++) {
        if (isDark(x, y)) cnt++;
      }
      colCounts[x] = cnt;
    }

    const boxes: Array<{ x0: number; x1: number }> = [];
    let inBox = false;
    let xStart = 0;
    for (let x = 0; x < w; x++) {
      if (colCounts[x] > 0) {
        if (!inBox) {
          inBox = true;
          xStart = x;
        }
      } else if (inBox) {
        inBox = false;
        if (x - xStart >= 4) {
          boxes.push({ x0: xStart, x1: x - 1 });
        }
      }
    }
    if (inBox && w - xStart >= 4) {
      boxes.push({ x0: xStart, x1: w - 1 });
    }
    if (boxes.length < 16) {
      out.push({ count: boxes.length, chevrons: [] });
      continue;
    }

    // Split touching double/multi-character boxes (classic touching '<<' chevrons)
    const widths = boxes.map((b) => b.x1 - b.x0 + 1).sort((a, b) => a - b);
    const medianW = Math.max(6, widths[Math.floor(widths.length * 0.45)] || 12);
    const splitBoxes: Array<{ x0: number; x1: number }> = [];
    for (const b of boxes) {
      const bw = b.x1 - b.x0 + 1;
      if (bw >= medianW * 1.65) {
        const pieces = Math.max(2, Math.min(8, Math.round(bw / medianW)));
        for (let p = 0; p < pieces; p++) {
          const sx0 = Math.round(b.x0 + (bw * p) / pieces);
          const sx1 = Math.round(b.x0 + (bw * (p + 1)) / pieces) - 1;
          if (sx1 - sx0 >= 3) splitBoxes.push({ x0: sx0, x1: sx1 });
        }
      } else {
        splitBoxes.push(b);
      }
    }

    const lineMinX = splitBoxes[0].x0;
    const lineMaxX = splitBoxes[splitBoxes.length - 1].x1;
    const lineSpan = Math.max(1, lineMaxX - lineMinX);
    const chevrons: Array<{ idx: number; normPos: number }> = [];

    for (let bi = 0; bi < splitBoxes.length; bi++) {
      const box = splitBoxes[bi];
      // Tight vertical ink bounds for this glyph
      let iy0 = band.y1;
      let iy1 = band.y0;
      for (let y = band.y0; y <= band.y1; y++) {
        for (let x = box.x0; x <= box.x1; x++) {
          if (isDark(x, y)) {
            if (y < iy0) iy0 = y;
            if (y > iy1) iy1 = y;
          }
        }
      }
      const bw = box.x1 - box.x0 + 1;
      const bh = iy1 - iy0 + 1;
      if (bw < 4 || bh < 8) continue;

      let tl = 0, tlN = 0;
      let ml = 0, mlN = 0;
      let mr = 0, mrN = 0;
      let bl = 0, blN = 0;
      let topSumX = 0, topN = 0;
      let midSumX = 0, midN = 0;
      let botSumX = 0, botN = 0;

      for (let y = iy0; y <= iy1; y++) {
        const ny = (y - iy0) / Math.max(1, bh - 1);
        for (let x = box.x0; x <= box.x1; x++) {
          const nx = (x - box.x0) / Math.max(1, bw - 1);
          const dark = isDark(x, y) ? 1 : 0;

          if (ny <= 0.30) {
            if (dark) { topSumX += nx; topN++; }
            if (nx <= 0.32) { tl += dark; tlN++; }
          } else if (ny >= 0.36 && ny <= 0.64) {
            if (dark) { midSumX += nx; midN++; }
            if (nx <= 0.32) { ml += dark; mlN++; }
            if (nx >= 0.68) { mr += dark; mrN++; }
          } else if (ny >= 0.70) {
            if (dark) { botSumX += nx; botN++; }
            if (nx <= 0.32) { bl += dark; blN++; }
          }
        }
      }

      if (!topN || !midN || !botN) continue;
      const topMeanX = topSumX / topN;
      const midMeanX = midSumX / midN;
      const botMeanX = botSumX / botN;
      const tlRatio = tlN ? tl / tlN : 0;
      const mlRatio = mlN ? ml / mlN : 0;
      const mrRatio = mrN ? mr / mrN : 0;
      const blRatio = blN ? bl / blN : 0;

      // Geometric '<': vertex sits left in middle band; both top & bottom arms lean right;
      // top-left and bottom-left corners are hollow (unlike L, K, E vertical stems);
      // right-middle mouth is open (unlike E, B, 8, D).
      const isChevron =
        midMeanX < topMeanX - 0.09 &&
        midMeanX < botMeanX - 0.09 &&
        Math.abs(topMeanX - botMeanX) < 0.30 &&
        tlRatio < 0.23 &&
        blRatio < 0.23 &&
        mlRatio >= 0.07 &&
        mrRatio < 0.24;

      if (isChevron) {
        const cx = (box.x0 + box.x1) / 2;
        chevrons.push({
          idx: bi,
          normPos: Math.max(0, Math.min(1, (cx - lineMinX) / lineSpan)),
        });
      }
    }

    out.push({ count: splitBoxes.length, chevrons });
  }

  return out;
}

/**
 * Applies pixel-geometry chevron corrections onto raw Tesseract MRZ output so
 * any middle-name '<' (e.g. SITI<ASIYAH, NUR<FALAH) or filler '<' that OCR
 * emitted as L, K, C, E, I, (, or 1 is restored to '<' — while leaving real
 * letters (which have vertical left stems / curves) completely untouched.
 */
function applyGeometryChevronFix(
  rawMrzText: string,
  geom: DetectedMrzLineGeometry[]
): string {
  if (!rawMrzText || geom.length < 2) return rawMrzText;
  const rawLines = rawMrzText
    .split(/\r?\n/)
    .map((l) => l.toUpperCase().replace(/\s+/g, "").trim())
    .filter((l) => l.length >= 28);
  const lines: string[] = [];
  for (const rl of rawLines) {
    if (rl.length >= 72) {
      const mStart = rl.search(/P[<CLKEI1][A-Z1]{3}/);
      if (mStart >= 0 && rl.length - mStart >= 72) {
        lines.push(rl.slice(mStart, mStart + 44));
        lines.push(rl.slice(mStart + 44, mStart + 88));
        continue;
      }
      if (rl.length >= 84) {
        lines.push(rl.slice(0, 44));
        lines.push(rl.slice(44, 88));
        continue;
      }
    }
    lines.push(rl);
  }
  if (lines.length < 2) return rawMrzText;

  const fixedLines = lines.slice(0, 2).map((line, li) => {
    const g = geom[li];
    if (!g || !g.chevrons.length) return line;
    const chars = line.split("");
    const len = chars.length;

    const chevronSlots = new Set<number>();
    if (g.count === len) {
      for (const ch of g.chevrons) chevronSlots.add(ch.idx);
    } else {
      for (const ch of g.chevrons) {
        const mapped = Math.round(ch.normPos * Math.max(1, len - 1));
        chevronSlots.add(mapped);
      }
    }

    for (const slot of chevronSlots) {
      if (slot < 0 || slot >= len) continue;
      // Protect fixed non-chevron positions (doc type P, country code IDN, DOB/EXP)
      if (li === 0 && (slot === 0 || (slot >= 2 && slot <= 4))) continue;
      if (li === 1 && !(slot === 7 || slot === 8 || slot >= 28)) continue;
      if (/[KLCEI1()[\]{}«»‹›>]/.test(chars[slot])) {
        chars[slot] = "<";
      }
    }
    return chars.join("");
  });

  return fixedLines.join("\n");
}

function scorePassportOcrResult(
  rawText: string,
  parsed: PassportParsedFields
): number {
  const upper = rawText.toUpperCase();
  let score = 0;
  if (parsed.mrzValid === true) score += 100;
  else if (parsed.mrzLine1 && parsed.mrzLine2) score += 45;
  if (parsed.passportNumber) score += 18;
  if (parsed.fullName) score += 14;
  if (parsed.dateOfBirth) score += 10;
  if (parsed.expiryDate) score += 10;
  if (parsed.issueDate) score += 8;
  if (parsed.placeOfBirth) score += 8;
  if (parsed.issuingOffice) score += 8;
  if (parsed.registrationNo) score += 10;
  if (parsed.gender) score += 6;
  if (/REPUBLIK\s+INDONESIA/.test(upper)) score += 20;
  else if (/PASPOR|PASSPORT/.test(upper)) score += 12;
  if (/INDONESIA|\bIDN\b/.test(upper)) score += 10;
  if (/NAMA\s+LENGKAP|FULL\s+NAME/.test(upper)) score += 10;
  if (/TGL\.?\s*PENGELUARAN|DATE\s+OF\s+ISSUE/.test(upper)) score += 10;
  if (/HABIS\s+BERLAKU|DATE\s+OF\s+EXPIRY/.test(upper)) score += 10;
  if (/KANTOR\s+YANG|ISSUING\s+OFFICE/.test(upper)) score += 10;
  if (parsed.endorsementName) score += 25;
  if (
    /ENDORS|PENGESAHAN|PENAMBAHAN\s+NAMA|NAMA\s+TAMBAHAN|ADDITIONAL\s+NAME/.test(
      upper
    )
  ) {
    score += 35;
  }
  return score;
}

const MRZ_WHITELIST = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<";

function scoreMrzCandidate(parsed: PassportParsedFields): number {
  if (!parsed.mrzLine1 || !parsed.mrzLine2) return 0;
  let score = 10;
  if (parsed.mrzValid === true) score += 200;
  if (parsed.checks.passportNoOk) score += 25;
  if (parsed.checks.dobOk) score += 20;
  if (parsed.checks.expiryOk) score += 20;
  if (parsed.checks.compositeOk) score += 30;
  if (parsed.checks.personalNoOk) score += 15;
  if (parsed.mrzLine1.startsWith("P<IDN")) score += 10;
  if (parsed.mrzLine1.includes("<<")) score += 10;
  const namePart = parsed.mrzLine1.slice(5).replace(/<+$/, "");
  if (namePart.includes("<<")) score += 12;
  const trailing = parsed.mrzLine1.slice(24);
  score += (trailing.match(/</g) || []).length;
  return score;
}

/**
 * Reads the TD3 MRZ region with dictionary bias disabled (load_*_dawg = 0),
 * verifies every '<' chevron via pixel geometry on the canvas (fixing L/K/C/E
 * misreads even in the middle of given names like SITI<ASIYAH or NUR<FALAH),
 * and retries alternate contrast profiles only when check digits fail.
 */
async function recognizeMrzUntilValid(
  worker: TesseractWorker,
  source: HTMLImageElement | string,
  isMrzStrip: boolean,
  baseVizText: string,
  onAttempt?: (attempt: number, label: string) => void
): Promise<{ mrzText: string; parsed: PassportParsedFields }> {
  const attempts: Array<{ profile: MrzContrastProfile; psm: string; label: string }> = [
    { profile: "soft", psm: "6", label: "Membaca MRZ TD3 & verifikasi simbol <..." },
    { profile: "bin150", psm: "6", label: "Mengulang MRZ (kontras tajam B/W)..." },
    { profile: "bin185", psm: "4", label: "Mengulang MRZ (penyelamatan simbol <)..." },
  ];

  let bestMrzText = "";
  let bestParsed = parseIndonesianPassportText(baseVizText, "");
  let bestScore = scoreMrzCandidate(bestParsed);

  try {
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i];
      onAttempt?.(i + 1, a.label);
      const { dataUrl, canvas } = await buildMrzBoostedCanvas(
        source,
        isMrzStrip,
        a.profile
      );
      await worker.setParameters({
        tessedit_char_whitelist: MRZ_WHITELIST,
        tessedit_pageseg_mode: a.psm as never,
        preserve_interword_spaces: "0",
        // Disable English word dictionaries so '<' never gets coerced into L/K/C/E
        load_system_dawg: "0",
        load_freq_dawg: "0",
      });
      const res = await worker.recognize(dataUrl);
      const rawMrz = String(res?.data?.text || "").trim();
      const geom = detectMrzChevronGeometry(canvas);
      const text = applyGeometryChevronFix(rawMrz, geom);
      const parsed = parseIndonesianPassportText(baseVizText || text, text);
      const sc = scoreMrzCandidate(parsed);

      if (sc > bestScore || (!bestMrzText && text)) {
        bestMrzText = text;
        bestParsed = parsed;
        bestScore = sc;
      }

      // Exit immediately as soon as MRZ passes all ICAO check digits
      if (parsed.mrzValid === true) {
        break;
      }
    }
  } finally {
    // Restore default parameters for subsequent full-page VIZ OCR calls
    await worker
      .setParameters({
        tessedit_char_whitelist: "",
        tessedit_pageseg_mode: "3" as never,
        load_system_dawg: "1",
        load_freq_dawg: "1",
      })
      .catch(() => undefined);
  }

  return { mrzText: bestMrzText, parsed: bestParsed };
}

export interface PassportOcrOutput {
  rawText: string;
  mrzText: string;
  parsed: PassportParsedFields;
  workingDataUrl: string;
  rotatedByDeg: 0 | 90 | 180 | 270;
  isMrzStrip: boolean;
}

export function runPassportOcr(
  imageDataUrl: string,
  onProgress?: (pct: number, message: string) => void
): Promise<PassportOcrOutput> {
  const job = ocrQueue.then(async () => {
    onProgress?.(10, "Menyiapkan mesin OCR...");
    const worker = await getOcrWorker();

    // Load once to determine strip fast-path, orientation order, and downscaled OCR input
    const img = await loadImageFromDataUrl(imageDataUrl);
    const isMrzStrip = (img.naturalWidth || 1) > (img.naturalHeight || 1) * 2.8;

    // Fast path for cropped MRZ-only strips: retries only if check digit fails
    if (isMrzStrip) {
      const { mrzText, parsed } = await recognizeMrzUntilValid(
        worker,
        img,
        true,
        "",
        (attempt, label) => onProgress?.(25 + attempt * 20, label)
      );
      onProgress?.(100, parsed.mrzValid ? "MRZ Valid" : "Selesai (cek manual)");
      return {
        rawText: mrzText,
        mrzText,
        parsed,
        workingDataUrl: imageDataUrl,
        rotatedByDeg: 0 as const,
        isMrzStrip: true,
      };
    }

    const isPortrait = (img.naturalHeight || 1) > (img.naturalWidth || 1) * 1.05;
    // Keep 1800px cap so small fields (Tempat Lahir, Kantor Imigrasi, Tgl Terbit) stay sharp
    const ocrInputUrl = prepareOcrInputDataUrl(img, imageDataUrl, 1800);

    onProgress?.(22, "Membaca teks halaman...");
    const initialRes = await worker.recognize(ocrInputUrl);
    const initialRaw = String(initialRes?.data?.text || "").trim();
    const initialParsed = parseIndonesianPassportText(initialRaw);

    let bestDeg: 0 | 90 | 180 | 270 = 0;
    let bestOcrUrl = ocrInputUrl;
    let bestRaw = initialRaw;
    let bestParsed = initialParsed;
    let bestScore = scorePassportOcrResult(initialRaw, initialParsed);

    // Only try extra rotations when the page truly appears sideways/upside-down
    const endorsementReadable =
      bestParsed.pageKind === "ENDORSEMENT" && Boolean(bestParsed.endorsementName);
    const alreadyReadable =
      bestParsed.mrzValid === true ||
      Boolean(bestParsed.mrzLine1 && bestParsed.mrzLine2) ||
      endorsementReadable ||
      bestScore >= 40;

    if (!alreadyReadable) {
      const trialAngles: Array<90 | 180 | 270> = isPortrait
        ? [90, 270, 180]
        : [180, 90, 270];

      for (let i = 0; i < trialAngles.length; i++) {
        const deg = trialAngles[i];
        onProgress?.(34 + i * 12, `Mencoba orientasi ${deg}°...`);
        const rotatedOcrUrl = await rotateImageByDegrees(ocrInputUrl, deg);
        const res = await worker.recognize(rotatedOcrUrl);
        const raw = String(res?.data?.text || "").trim();
        const parsed = parseIndonesianPassportText(raw);
        const score = scorePassportOcrResult(raw, parsed);

        if (score > bestScore + 8) {
          bestDeg = deg;
          bestOcrUrl = rotatedOcrUrl;
          bestRaw = raw;
          bestParsed = parsed;
          bestScore = score;
        }
        if (
          bestParsed.mrzValid === true ||
          Boolean(bestParsed.mrzLine1 && bestParsed.mrzLine2) ||
          (bestParsed.pageKind === "ENDORSEMENT" &&
            Boolean(bestParsed.endorsementName)) ||
          bestScore >= 55
        ) {
          break;
        }
      }
    }

    // Rotate the full-resolution image once only if auto-rotation actually changed angle
    const bestFullUrl =
      bestDeg > 0
        ? await rotateImageByDegrees(imageDataUrl, bestDeg)
        : imageDataUrl;

    // Targeted high-contrast VIZ middle-band pass if any key Indonesian passport field is still blank
    let combinedVizRaw = bestRaw;
    const missingKeyViz =
      bestParsed.pageKind === "IDENTITAS" &&
      (!bestParsed.placeOfBirth ||
        !bestParsed.issueDate ||
        !bestParsed.issuingOffice ||
        !bestParsed.registrationNo);

    if (missingKeyViz) {
      onProgress?.(62, "Membaca ulang kolom Tempat Lahir, Tgl Terbit & Kanim...");
      const vizImg =
        bestDeg > 0 ? await loadImageFromDataUrl(bestOcrUrl) : img;
      const vizBoosted = buildVizBoostedDataUrl(vizImg);
      if (vizBoosted) {
        const vizRes = await worker.recognize(vizBoosted);
        const vizText = String(vizRes?.data?.text || "").trim();
        if (vizText) {
          combinedVizRaw = `${bestRaw}\n${vizText}`;
          bestParsed = parseIndonesianPassportText(combinedVizRaw);
        }
      }
    }

    // Retry MRZ strip with dictionary disabled + geometry '<' check until mrzValid === true
    let mrzText = "";
    let finalParsed = bestParsed;
    const needsMrzPass =
      bestParsed.mrzValid !== true && bestParsed.pageKind !== "ENDORSEMENT";

    if (needsMrzPass) {
      const boostedSource = bestDeg > 0 ? bestOcrUrl : img;
      const mrzOutcome = await recognizeMrzUntilValid(
        worker,
        boostedSource,
        false,
        combinedVizRaw,
        (attempt, label) => onProgress?.(72 + attempt * 8, label)
      );
      mrzText = mrzOutcome.mrzText;
      finalParsed = mrzOutcome.parsed;
    }

    onProgress?.(
      100,
      bestDeg > 0
        ? `${finalParsed.mrzValid ? "MRZ Valid" : "Selesai"} (auto-rotasi ${bestDeg}°)`
        : finalParsed.mrzValid
        ? "MRZ Valid"
        : "Selesai"
    );
    return {
      rawText: combinedVizRaw,
      mrzText,
      parsed: finalParsed,
      workingDataUrl: bestFullUrl,
      rotatedByDeg: bestDeg,
      isMrzStrip: false,
    };
  });

  ocrQueue = job.catch(() => undefined);
  return job;
}

/* ----------------------------- ZIP EXPORTER ------------------------------- */

export async function downloadPassportBatchZip(
  records: PassportManifestRecord[],
  queueItems: PassportQueueItem[],
  onProgress?: (label: string) => void
): Promise<{ fileCount: number; zipName: string }> {
  const zip = new JSZip();
  const cropFolder = zip.folder("foto_crop");
  const reducedFolder = zip.folder("paspor_reduced");
  const originalFolder = zip.folder("paspor_asli");
  let fileCount = 0;

  const queueById = new Map<string, PassportQueueItem>();
  for (const q of queueItems) queueById.set(q.id, q);

  onProgress?.("Menyusun tabel CSV manifest...");
  const csv = buildPassportManifestCsv(records);
  zip.file("manifest_paspor_jamaah.csv", csv);
  fileCount += 1;

  const usedNames = new Set<string>();
  const uniqueStem = (base: string) => {
    let stem = base;
    let i = 2;
    while (usedNames.has(stem)) {
      stem = `${base}_${i++}`;
    }
    usedNames.add(stem);
    return stem;
  };

  // Track which queue items were already added via records
  const handledQueueIds = new Set<string>();

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const q = r.queueItemId ? queueById.get(r.queueItemId) : undefined;
    if (q) handledQueueIds.add(q.id);
    const stem = uniqueStem(
      sanitizeFileStem(`${r.passportNumber || `JMH${i + 1}`}_${r.fullName || "JAMAAH"}`)
    );

    const cropUrl = r.cropPhotoDataUrl || q?.cropPhotoDataUrl;
    if (cropUrl && cropFolder) {
      cropFolder.file(`${stem}_foto.jpg`, dataUrlToUint8Array(cropUrl));
      fileCount += 1;
    }

    const reducedUrl = r.reducedImageDataUrl || q?.reducedDataUrl;
    if (reducedUrl && reducedFolder) {
      reducedFolder.file(`${stem}_reduced.jpg`, dataUrlToUint8Array(reducedUrl));
      fileCount += 1;
    }

    if (q && originalFolder) {
      if (q.originalBlob && q.mimeType !== "application/pdf") {
        const ext = q.mimeType === "image/png" ? "png" : q.mimeType === "image/webp" ? "webp" : "jpg";
        originalFolder.file(`${stem}_asli.${ext}`, q.originalBlob);
        fileCount += 1;
      } else if (q.originalDataUrl) {
        originalFolder.file(`${stem}_hal${q.pageNumber}_asli.jpg`, dataUrlToUint8Array(q.originalDataUrl));
        fileCount += 1;
      }
    }
  }

  // Also include any remaining queue items not yet sent to the manifest table
  for (let i = 0; i < queueItems.length; i++) {
    const q = queueItems[i];
    if (handledQueueIds.has(q.id)) continue;
    const stem = uniqueStem(
      sanitizeFileStem(
        `${q.parsed?.passportNumber || `HAL${q.pageNumber}`}_${q.parsed?.fullName || q.fileName.replace(/\.[^.]+$/, "")}`
      )
    );
    if (q.cropPhotoDataUrl && cropFolder) {
      cropFolder.file(`${stem}_foto.jpg`, dataUrlToUint8Array(q.cropPhotoDataUrl));
      fileCount += 1;
    }
    if (q.reducedDataUrl && reducedFolder) {
      reducedFolder.file(`${stem}_reduced.jpg`, dataUrlToUint8Array(q.reducedDataUrl));
      fileCount += 1;
    }
    if (originalFolder) {
      if (q.originalBlob && q.mimeType !== "application/pdf") {
        const ext = q.mimeType === "image/png" ? "png" : q.mimeType === "image/webp" ? "webp" : "jpg";
        originalFolder.file(`${stem}_asli.${ext}`, q.originalBlob);
        fileCount += 1;
      } else if (q.originalDataUrl) {
        originalFolder.file(`${stem}_hal${q.pageNumber}_asli.jpg`, dataUrlToUint8Array(q.originalDataUrl));
        fileCount += 1;
      }
    }
  }

  onProgress?.("Mengompresi arsip ZIP...");
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
  const dateTag = new Date().toISOString().slice(0, 10);
  const zipName = `tamima-paspor-manifest-${dateTag}.zip`;
  triggerBlobDownload(blob, zipName);
  return { fileCount, zipName };
}
