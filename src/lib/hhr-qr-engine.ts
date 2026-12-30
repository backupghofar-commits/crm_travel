import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import jsQR from "jsqr";
import type { Canvas, Image, SKRSContext2D } from "@napi-rs/canvas";

/* ==========================================================================
   HHR QR EXTRACTION ENGINE  (pure — no database, no HTTP)
   --------------------------------------------------------------------------
   Rules enforced here:
   - The engine only READS QR codes that already exist in the uploaded file.
   - It never generates, re-encodes, repairs or reconstructs a QR code.
   - The payload is returned byte-exact (no trim / normalise / re-case).
   - The stored original image is a pixel-exact lossless PNG of the source QR
     (native embedded PDF bitmap when present, otherwise a direct crop).
   - HD display/print exports (`buildHdQrPng`) derive strictly from the original
     source pixels (native PDF XObject -> clipped high-DPI PDF render -> exact
     integer nearest-neighbor pixel block replication) and are verified by jsQR
     to decode to the byte-exact original payload before returning.
   Detection is done on a throw-away working copy; the original pixels are
   only ever copied, never mutated.
   ========================================================================== */

export class QrProcessingError extends Error {}

export type QrBox = { x: number; y: number; width: number; height: number };

export type QrFinding = {
  page: number;
  index: number;
  status: "DECODED";
  /** Exact decoded text of the QR payload. */
  payload: string;
  /** Exact decoded bytes of the QR payload. */
  payloadBytes: Buffer;
  /** Lossless PNG crop of the original QR pixels. */
  image: Buffer;
  imageWidth: number;
  imageHeight: number;
  box: QrBox;
  pageWidth: number;
  pageHeight: number;
  renderScale: number;
  /** True when the stored crop was decoded again and produced the identical payload bytes. */
  verified: boolean;
  version: number;
};

export type QrPageNotFound = { page: number; index: 0; status: "QR_NOT_FOUND"; pageWidth: number; pageHeight: number; renderScale: number };

export type QrScanResult = {
  kind: "pdf" | "image";
  pagesTotal: number;
  pagesProcessed: number;
  truncated: boolean;
  findings: (QrFinding | QrPageNotFound)[];
  durationMs: number;
};

export type QrScanOptions = { maxPages?: number; deadlineMs?: number; maxQrPerPage?: number };

export type HdQrSource = "pdf-xobject-native" | "pdf-high-dpi" | "integer-upscale" | "original";

export type HdQrResult = {
  image: Buffer;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  scaleFactor: number;
  source: HdQrSource;
  verified: boolean;
};

export const MIN_HD_QR_DIMENSION = 1024;
export const MAX_HD_QR_DIMENSION = 2048;

const MAX_IMAGE_PIXELS = 40_000_000;
const PDF_TARGET_LONG_SIDE = 2800;
const DEFAULT_MAX_PAGES = 20;
const DEFAULT_DEADLINE_MS = 60_000;
const DEFAULT_MAX_QR_PER_PAGE = 8;

/* ----------------------- runtime (non-bundled) loaders -------------------- */
// Native / ESM-only packages are loaded at runtime on purpose so the bundler never
// tries to inline them (next.config.ts stays untouched).
const runtimeRequire = createRequire(path.join(process.cwd(), "package.json"));

type CanvasModule = {
  createCanvas(width: number, height: number): Canvas;
  loadImage(source: Buffer): Promise<Image>;
};
let canvasModule: CanvasModule | null = null;
function canvasLib(): CanvasModule {
  if (!canvasModule) canvasModule = runtimeRequire("@napi-rs/canvas") as CanvasModule;
  return canvasModule;
}

type PdfImageObj = {
  width?: number;
  height?: number;
  data?: Uint8Array | Uint8ClampedArray;
  kind?: number;
  bitmap?: Image;
};
type PdfPage = {
  getViewport(options: { scale: number; offsetX?: number; offsetY?: number }): { width: number; height: number };
  render(options: { canvasContext: unknown; canvas: unknown; viewport: unknown; transform?: number[] }): { promise: Promise<void> };
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  objs: { has(name: string): boolean; get(name: string): PdfImageObj };
  cleanup(): void;
};
type PdfDocument = { numPages: number; getPage(pageNumber: number): Promise<PdfPage> };
type PdfLoadingTask = { promise: Promise<PdfDocument>; destroy(): Promise<void> };
type PdfOps = {
  paintImageXObject?: number;
  paintImageMaskXObject?: number;
  paintImageXObjectRepeat?: number;
};
type PdfjsModule = { getDocument(options: Record<string, unknown>): PdfLoadingTask; OPS?: PdfOps };
let pdfjsPromise: Promise<PdfjsModule> | null = null;
function pdfjsLib(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    const file = path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs");
    pdfjsPromise = import(/* @vite-ignore */ pathToFileURL(file).href) as Promise<PdfjsModule>;
  }
  return pdfjsPromise;
}

async function openPdfDocument(bytes: Buffer): Promise<{ pdfjs: PdfjsModule; loading: PdfLoadingTask; pdf: PdfDocument }> {
  const pdfjs = await pdfjsLib();
  const loading = pdfjs.getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0,
    standardFontDataUrl: `${path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts")}${path.sep}`,
  });
  try {
    const pdf = await loading.promise;
    return { pdfjs, loading, pdf };
  } catch {
    await loading.destroy().catch(() => undefined);
    throw new QrProcessingError("PDF tidak dapat dibaca (rusak atau terkunci).");
  }
}

/* --------------------------------- helpers -------------------------------- */

export const sha256 = (bytes: Buffer | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function detectFileKind(bytes: Buffer): "pdf" | "png" | "jpeg" | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return null;
}

export function readPngDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || detectFileKind(bytes) !== "png") return null;
  if (bytes.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** Smallest integer factor >= 1 bringing the longest side to at least `targetMin` without exceeding `maxDim`. */
export function computeIntegerUpscaleFactor(
  width: number,
  height: number,
  targetMin = MIN_HD_QR_DIMENSION,
  maxDim = MAX_HD_QR_DIMENSION
): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  const maxSide = Math.max(width, height);
  if (maxSide >= targetMin) return 1;
  const maxAllowed = Math.max(1, Math.floor(maxDim / maxSide));
  return Math.max(1, Math.min(Math.ceil(targetMin / maxSide), maxAllowed));
}

/**
 * Exact integer nearest-neighbor pixel block replication.
 * Every source pixel becomes an identical `factor × factor` square with zero interpolation or blur.
 */
export function integerNearestUpscaleRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  factor: number
): { rgba: Uint8ClampedArray; width: number; height: number } {
  if (factor <= 1) return { rgba, width, height };
  const outW = width * factor;
  const outH = height * factor;
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < height; y += 1) {
    const srcRow = y * width * 4;
    const dstRowStart = y * factor * outW * 4;
    for (let x = 0; x < width; x += 1) {
      const si = srcRow + x * 4;
      const r = rgba[si];
      const g = rgba[si + 1];
      const b = rgba[si + 2];
      const a = rgba[si + 3];
      const dstColStart = dstRowStart + x * factor * 4;
      for (let dx = 0; dx < factor; dx += 1) {
        const di = dstColStart + dx * 4;
        out[di] = r;
        out[di + 1] = g;
        out[di + 2] = b;
        out[di + 3] = a;
      }
    }
    const rowSlice = out.subarray(dstRowStart, dstRowStart + outW * 4);
    for (let dy = 1; dy < factor; dy += 1) {
      out.set(rowSlice, dstRowStart + dy * outW * 4);
    }
  }
  return { rgba: out, width: outW, height: outH };
}

function invertRgba(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    out[i] = 255 - rgba[i];
    out[i + 1] = 255 - rgba[i + 1];
    out[i + 2] = 255 - rgba[i + 2];
    out[i + 3] = rgba[i + 3];
  }
  return out;
}

/**
 * Adds a pure-white outer border ONLY when a QR's existing white margin is thinner
 * than the ISO 4-module quiet zone (leaves properly padded QR bitmaps untouched).
 */
export function ensureMinimumQuietZone(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  version: number
): { rgba: Uint8ClampedArray; width: number; height: number; padded: boolean } {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] < 64) continue;
      const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (luma < 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return { rgba, width, height, padded: false };
  const span = Math.max(maxX - minX + 1, maxY - minY + 1);
  const modules = 17 + 4 * Math.max(1, Math.min(40, version));
  const modulePx = span / modules;
  const required = Math.min(Math.max(4, Math.ceil(modulePx * 4)), Math.ceil(Math.max(width, height) * 0.15), 64);
  const padLeft = Math.max(0, required - minX);
  const padRight = Math.max(0, required - (width - 1 - maxX));
  const padTop = Math.max(0, required - minY);
  const padBottom = Math.max(0, required - (height - 1 - maxY));
  if (padLeft === 0 && padRight === 0 && padTop === 0 && padBottom === 0) {
    return { rgba, width, height, padded: false };
  }
  const outW = width + padLeft + padRight;
  const outH = height + padTop + padBottom;
  const out = new Uint8ClampedArray(outW * outH * 4);
  out.fill(255);
  for (let y = 0; y < height; y += 1) {
    const srcStart = y * width * 4;
    const dstStart = ((y + padTop) * outW + padLeft) * 4;
    out.set(rgba.subarray(srcStart, srcStart + width * 4), dstStart);
  }
  return { rgba: out, width: outW, height: outH, padded: true };
}

function encodeRgbaPng(rgba: Uint8ClampedArray, width: number, height: number): Buffer {
  const canvas = canvasLib().createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(rgba);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toBuffer("image/png");
}

type Point = { x: number; y: number };
type Found = { data: string; bytes: Buffer; corners: Point[]; version: number };
// jsQR's "onlyInvert" option is broken upstream (it crashes when no QR exists), so it is never used.
type Inversion = "dontInvert" | "attemptBoth";

function decodePixels(data: Uint8ClampedArray, width: number, height: number, inversion: Inversion, offset: Point = { x: 0, y: 0 }, scale = 1): Found | null {
  let result: ReturnType<typeof jsQR>;
  try { result = jsQR(data, width, height, { inversionAttempts: inversion }); } catch { return null; }
  if (!result) return null;
  // A real ticket QR carries data. jsQR can "decode" dense text texture into a version-1 symbol with an EMPTY payload;
  // that is a false positive, not a QR, so it is treated as "not detected" (never stored as an original QR).
  if (!result.binaryData || result.binaryData.length === 0) return null;
  const l = result.location;
  const corners = [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner].map((p) => ({ x: p.x / scale + offset.x, y: p.y / scale + offset.y }));
  return { data: result.data, bytes: Buffer.from(result.binaryData), corners, version: result.version };
}

function newWhiteCanvas(width: number, height: number): { canvas: Canvas; ctx: SKRSContext2D } {
  const canvas = canvasLib().createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

function copyCanvas(source: Canvas): { canvas: Canvas; ctx: SKRSContext2D } {
  const { canvas, ctx } = newWhiteCanvas(source.width, source.height);
  ctx.drawImage(source, 0, 0);
  return { canvas, ctx };
}

function decodeFull(canvas: Canvas, factor: number, inversion: Inversion): Found | null {
  if (factor === 1) {
    const ctx = canvas.getContext("2d");
    return decodePixels(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, inversion);
  }
  const width = Math.max(32, Math.round(canvas.width * factor));
  const height = Math.max(32, Math.round(canvas.height * factor));
  const { ctx } = newWhiteCanvas(width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, width, height);
  return decodePixels(ctx.getImageData(0, 0, width, height).data, width, height, inversion, { x: 0, y: 0 }, width / canvas.width);
}

function decodeTiles(canvas: Canvas, grid: number, inversion: Inversion): Found | null {
  const ctx = canvas.getContext("2d");
  const stepX = Math.ceil(canvas.width / grid);
  const stepY = Math.ceil(canvas.height / grid);
  const overlapX = Math.round(stepX * 0.25);
  const overlapY = Math.round(stepY * 0.25);
  for (let row = 0; row < grid; row += 1) {
    for (let col = 0; col < grid; col += 1) {
      const x = Math.max(0, col * stepX - overlapX);
      const y = Math.max(0, row * stepY - overlapY);
      const width = Math.min(canvas.width, (col + 1) * stepX + overlapX) - x;
      const height = Math.min(canvas.height, (row + 1) * stepY + overlapY) - y;
      if (width < 48 || height < 48) continue;
      const found = decodePixels(ctx.getImageData(x, y, width, height).data, width, height, inversion, { x, y });
      if (found) return found;
    }
  }
  return null;
}

function decodeOtsu(canvas: Canvas, inversion: Inversion): Found | null {
  if (canvas.width * canvas.height > 8_000_000) return null;
  const ctx = canvas.getContext("2d");
  const src = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const total = canvas.width * canvas.height;
  const hist = new Uint32Array(256);
  const gray = new Uint8Array(total);
  for (let i = 0, p = 0; p < total; i += 4, p += 1) {
    const l = Math.round(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]);
    gray[p] = l;
    hist[l] += 1;
  }
  let sum = 0;
  for (let t = 0; t < 256; t += 1) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  const bin = new Uint8ClampedArray(src.length);
  for (let i = 0, p = 0; p < total; i += 4, p += 1) {
    const v = gray[p] <= threshold ? 0 : 255;
    bin[i] = v;
    bin[i + 1] = v;
    bin[i + 2] = v;
    bin[i + 3] = 255;
  }
  return decodePixels(bin, canvas.width, canvas.height, inversion);
}

/** Looks for one QR code. Cheap strategies first; heavier ones only when nothing was found on the page yet. */
function findOneQr(work: Canvas, pageHasQr: boolean, deadline: number): Found | null {
  const attempts: Array<() => Found | null> = [
    () => decodeFull(work, 1, "dontInvert"),
    () => decodeFull(work, 0.5, "dontInvert"),
    () => decodeTiles(work, 2, "dontInvert"),
  ];
  if (!pageHasQr) {
    if (work.width * work.height <= 2_500_000) {
      attempts.push(() => decodeFull(work, 1.5, "dontInvert"));
    }
    attempts.push(
      () => decodeFull(work, 0.35, "dontInvert"),
      () => decodeOtsu(work, "dontInvert"),
      () => decodeFull(work, 1, "attemptBoth"),
      () => decodeFull(work, 0.5, "attemptBoth"),
      () => decodeTiles(work, 2, "attemptBoth"),
      () => decodeTiles(work, 3, "dontInvert"),
    );
  }
  for (const attempt of attempts) {
    if (Date.now() >= deadline) break;
    const found = attempt();
    if (found) return found;
  }
  return null;
}

function boundsOf(corners: Point[], version: number, padModules: number, width: number, height: number): QrBox {
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const side = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
  const modules = 17 + 4 * Math.max(1, version);
  const modulePx = side / modules;
  const pad = Math.ceil(modulePx * padModules);
  const x = Math.max(0, Math.floor(Math.min(...xs)) - pad);
  const y = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  const x2 = Math.min(width, Math.ceil(Math.max(...xs)) + pad);
  const y2 = Math.min(height, Math.ceil(Math.max(...ys)) + pad);
  return { x, y, width: Math.max(1, x2 - x), height: Math.max(1, y2 - y) };
}

/** Pixel-exact crop of the ORIGINAL canvas, with white padding added only if the QR touches a page edge. */
function cropPng(original: Canvas, box: QrBox, version: number): { image: Buffer; width: number; height: number } {
  const source = original.getContext("2d").getImageData(box.x, box.y, box.width, box.height);
  const touchesEdge =
    box.x === 0 || box.y === 0 || box.x + box.width >= original.width || box.y + box.height >= original.height;
  if (touchesEdge) {
    const padded = ensureMinimumQuietZone(source.data, box.width, box.height, version);
    if (padded.padded) {
      return { image: encodeRgbaPng(padded.rgba, padded.width, padded.height), width: padded.width, height: padded.height };
    }
  }
  const target = canvasLib().createCanvas(box.width, box.height);
  target.getContext("2d").putImageData(source, 0, 0);
  return { image: target.toBuffer("image/png"), width: box.width, height: box.height };
}

export async function verifyCrop(png: Buffer, expected: Buffer): Promise<boolean> {
  try {
    const image = await canvasLib().loadImage(png);
    const { canvas, ctx } = newWhiteCanvas(image.width, image.height);
    ctx.drawImage(image, 0, 0);
    const first = image.width > 640 || image.height > 640
      ? decodeFull(canvas, 0.5, "dontInvert") ?? decodeFull(canvas, 1, "dontInvert")
      : decodeFull(canvas, 1, "dontInvert") ?? decodeFull(canvas, 0.5, "dontInvert");
    const found = first ?? decodeFull(canvas, 1, "attemptBoth") ?? decodeFull(canvas, 0.5, "attemptBoth");
    return !!found && found.bytes.equals(expected);
  } catch {
    return false;
  }
}

type NativePdfQr = { rgba: Uint8ClampedArray; width: number; height: number; found: Found };

function pdfImageObjToRgba(obj: PdfImageObj): Uint8ClampedArray | null {
  const width = obj.width ?? 0;
  const height = obj.height ?? 0;
  if (width <= 0 || height <= 0) return null;
  if (obj.bitmap) {
    const { ctx } = newWhiteCanvas(width, height);
    ctx.drawImage(obj.bitmap, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  }
  const data = obj.data;
  if (!data) return null;
  if (obj.kind === 1) {
    // GRAYSCALE_1BPP (packed MSB-first)
    const stride = Math.ceil(width / 8);
    if (data.length < stride * height) return null;
    const out = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      const rowOff = y * stride;
      for (let x = 0; x < width; x += 1) {
        const bit = (data[rowOff + (x >> 3)] >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        const o = (y * width + x) * 4;
        out[o] = v;
        out[o + 1] = v;
        out[o + 2] = v;
        out[o + 3] = 255;
      }
    }
    return out;
  }
  if (obj.kind === 2 && data.length >= width * height * 3) {
    // RGB_24BPP
    const out = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, j = 0; i < width * height; i += 1, j += 3) {
      const o = i * 4;
      out[o] = data[j];
      out[o + 1] = data[j + 1];
      out[o + 2] = data[j + 2];
      out[o + 3] = 255;
    }
    return out;
  }
  if (data.length === width * height * 4) {
    // Composite RGBA over white so transparent margins become pure white.
    const out = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] / 255;
      const inv = 1 - a;
      out[i] = Math.round(data[i] * a + 255 * inv);
      out[i + 1] = Math.round(data[i + 1] * a + 255 * inv);
      out[i + 2] = Math.round(data[i + 2] * a + 255 * inv);
      out[i + 3] = 255;
    }
    return out;
  }
  if (data.length === width * height) {
    const out = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 1) {
      const o = i * 4;
      const v = data[i];
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
      out[o + 3] = 255;
    }
    return out;
  }
  return null;
}

async function extractPdfPageNativeQrObjects(page: PdfPage, ops: PdfOps | undefined, alreadyRendered: boolean): Promise<NativePdfQr[]> {
  const imageOps = new Set<number>(
    [ops?.paintImageXObject, ops?.paintImageMaskXObject, ops?.paintImageXObjectRepeat].filter(
      (n): n is number => typeof n === "number"
    )
  );
  if (!imageOps.size) return [];
  const opList = await page.getOperatorList();
  const names: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < opList.fnArray.length; i += 1) {
    if (!imageOps.has(opList.fnArray[i])) continue;
    const name = opList.argsArray[i]?.[0];
    if (typeof name === "string" && name && !seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }
  if (!names.length) return [];
  if (!alreadyRendered && names.some((name) => !page.objs.has(name))) {
    const vp = page.getViewport({ scale: 0.25 });
    const { canvas, ctx } = newWhiteCanvas(Math.max(1, Math.ceil(vp.width)), Math.max(1, Math.ceil(vp.height)));
    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
  }
  const matches: NativePdfQr[] = [];
  for (const name of names) {
    if (!page.objs.has(name)) continue;
    let obj: PdfImageObj;
    try { obj = page.objs.get(name); } catch { continue; }
    const width = obj?.width ?? 0;
    const height = obj?.height ?? 0;
    if (width < 21 || height < 21 || width > 1600 || height > 1600) continue;
    let rgba = pdfImageObjToRgba(obj);
    if (!rgba) continue;
    let found = decodePixels(rgba, width, height, "dontInvert");
    if (!found && Math.max(width, height) < 200) {
      const up = integerNearestUpscaleRgba(rgba, width, height, 4);
      found = decodePixels(up.rgba, up.width, up.height, "dontInvert");
    }
    if (!found) {
      found = decodePixels(rgba, width, height, "attemptBoth");
      if (!found && Math.max(width, height) < 200) {
        const up = integerNearestUpscaleRgba(rgba, width, height, 4);
        found = decodePixels(up.rgba, up.width, up.height, "attemptBoth");
      }
      if (found) {
        rgba = invertRgba(rgba);
      }
    }
    if (found) {
      matches.push({ rgba, width, height, found });
    }
  }
  return matches;
}

async function renderPdfRegionHighDpi(
  page: PdfPage,
  box: QrBox,
  sourceRenderScale: number,
  targetMin: number
): Promise<{ png: Buffer; width: number; height: number } | null> {
  if (!Number.isFinite(sourceRenderScale) || sourceRenderScale <= 0) return null;
  const maxBoxSide = Math.max(box.width, box.height);
  if (maxBoxSide <= 0) return null;
  const desiredRatio = Math.max(1, targetMin / maxBoxSide);
  const maxScaleByCap = 20 / sourceRenderScale;
  const maxScaleByDim = MAX_HD_QR_DIMENSION / maxBoxSide;
  const ratio = Math.min(desiredRatio, maxScaleByCap, maxScaleByDim);
  if (ratio <= 1.05) return null;
  const hdScale = sourceRenderScale * ratio;
  const destX = Math.floor(box.x * ratio);
  const destY = Math.floor(box.y * ratio);
  const destW = Math.min(MAX_HD_QR_DIMENSION, Math.max(1, Math.ceil(box.width * ratio)));
  const destH = Math.min(MAX_HD_QR_DIMENSION, Math.max(1, Math.ceil(box.height * ratio)));
  if (destW * destH > MAX_HD_QR_DIMENSION * MAX_HD_QR_DIMENSION) return null;
  const viewport = page.getViewport({ scale: hdScale });
  const { canvas, ctx } = newWhiteCanvas(destW, destH);
  await page.render({
    canvasContext: ctx,
    canvas,
    viewport,
    transform: [1, 0, 0, 1, -destX, -destY],
  }).promise;
  return { png: canvas.toBuffer("image/png"), width: destW, height: destH };
}

/**
 * Produces a razor-sharp, lossless HD PNG from an existing stored QR crop and its original source document.
 * Never re-encodes or redraws QR modules; every candidate is verified with jsQR against `expectedPayloadBytes`.
 */
export async function buildHdQrPng(params: {
  storedPng: Buffer;
  expectedPayloadBytes: Buffer | null;
  sourcePdfBytes?: Buffer | null;
  sourcePage?: number | null;
  meta?: { box?: QrBox; pageWidth?: number; pageHeight?: number; renderScale?: number } | null;
  targetMinDim?: number;
}): Promise<HdQrResult> {
  const targetMin = Math.max(256, Math.min(MAX_HD_QR_DIMENSION, params.targetMinDim ?? MIN_HD_QR_DIMENSION));
  const storedImg = await canvasLib().loadImage(params.storedPng);
  const origW = storedImg.width;
  const origH = storedImg.height;
  const expected = params.expectedPayloadBytes;

  const checkPayload = async (png: Buffer): Promise<boolean> => {
    if (!expected || expected.length === 0) return true;
    return verifyCrop(png, expected);
  };

  // Strategy 1 & 2: Inspect the original immutable PDF page for an un-resampled native QR XObject
  // (e.g. HHR's native 116×116 1-bit bitmap), or render a high-DPI clipped region for vector PDFs.
  if (
    params.sourcePdfBytes &&
    detectFileKind(params.sourcePdfBytes) === "pdf" &&
    params.sourcePage &&
    Number.isInteger(params.sourcePage) &&
    params.sourcePage >= 1
  ) {
    let loading: PdfLoadingTask | null = null;
    try {
      const opened = await openPdfDocument(params.sourcePdfBytes);
      loading = opened.loading;
      if (params.sourcePage <= opened.pdf.numPages) {
        const page = await opened.pdf.getPage(params.sourcePage);
        try {
          if (expected && expected.length > 0) {
            const nativeCandidates = await extractPdfPageNativeQrObjects(page, opened.pdfjs.OPS, false);
            const matched = nativeCandidates.find((c) => c.found.bytes.equals(expected));
            if (matched) {
              const qz = ensureMinimumQuietZone(matched.rgba, matched.width, matched.height, matched.found.version);
              const factor = computeIntegerUpscaleFactor(qz.width, qz.height, targetMin, MAX_HD_QR_DIMENSION);
              const up = integerNearestUpscaleRgba(qz.rgba, qz.width, qz.height, factor);
              const hdPng = encodeRgbaPng(up.rgba, up.width, up.height);
              if (await checkPayload(hdPng)) {
                return {
                  image: hdPng,
                  width: up.width,
                  height: up.height,
                  originalWidth: matched.width,
                  originalHeight: matched.height,
                  scaleFactor: factor,
                  source: "pdf-xobject-native",
                  verified: true,
                };
              }
            }
          }
          if (Math.max(origW, origH) < targetMin && params.meta?.box && params.meta?.renderScale) {
            const rendered = await renderPdfRegionHighDpi(page, params.meta.box, params.meta.renderScale, targetMin);
            if (rendered && (await checkPayload(rendered.png))) {
              return {
                image: rendered.png,
                width: rendered.width,
                height: rendered.height,
                originalWidth: origW,
                originalHeight: origH,
                scaleFactor: Math.round((rendered.width / Math.max(1, origW)) * 100) / 100,
                source: "pdf-high-dpi",
                verified: true,
              };
            }
          }
        } finally {
          page.cleanup();
        }
      }
    } catch {
      // Fall through safely to stored-crop integer upscaling.
    } finally {
      if (loading) await loading.destroy().catch(() => undefined);
    }
  }

  // Strategy 3: Exact integer nearest-neighbor pixel block replication on the stored original crop.
  const { canvas, ctx } = newWhiteCanvas(origW, origH);
  ctx.drawImage(storedImg, 0, 0);
  const rawRgba = ctx.getImageData(0, 0, origW, origH).data;
  const decoded = decodeFull(canvas, 1, "dontInvert") ?? decodeFull(canvas, 1, "attemptBoth");
  const version = decoded?.version ?? 7;
  const qz = ensureMinimumQuietZone(rawRgba, origW, origH, version);
  const factor = computeIntegerUpscaleFactor(qz.width, qz.height, targetMin, MAX_HD_QR_DIMENSION);
  if (factor > 1 || qz.padded) {
    const up = integerNearestUpscaleRgba(qz.rgba, qz.width, qz.height, factor);
    const hdPng = encodeRgbaPng(up.rgba, up.width, up.height);
    if (await checkPayload(hdPng)) {
      return {
        image: hdPng,
        width: up.width,
        height: up.height,
        originalWidth: origW,
        originalHeight: origH,
        scaleFactor: factor,
        source: "integer-upscale",
        verified: true,
      };
    }
  }

  // Strategy 4: Return the exact original stored PNG bytes unchanged.
  return {
    image: params.storedPng,
    width: origW,
    height: origH,
    originalWidth: origW,
    originalHeight: origH,
    scaleFactor: 1,
    source: "original",
    verified: !!decoded && (!expected || decoded.bytes.equals(expected)),
  };
}

async function scanCanvas(
  original: Canvas,
  page: number,
  renderScale: number,
  maxQr: number,
  deadline: number,
  nativePdfQrs: NativePdfQr[] = []
): Promise<(QrFinding | QrPageNotFound)[]> {
  const work = copyCanvas(original);
  const results: (QrFinding | QrPageNotFound)[] = [];
  let index = 0;
  while (index < maxQr && Date.now() < deadline) {
    const found = findOneQr(work.canvas, index > 0, deadline);
    if (!found) break;
    index += 1;
    // Try a standard quiet zone first, then progressively wider crops until the crop decodes to the same bytes.
    let box = boundsOf(found.corners, found.version, 5, original.width, original.height);
    let cropped = cropPng(original, box, found.version);
    let verified = await verifyCrop(cropped.image, found.bytes);
    for (const pad of [8, 12]) {
      if (verified) break;
      box = boundsOf(found.corners, found.version, pad, original.width, original.height);
      cropped = cropPng(original, box, found.version);
      verified = await verifyCrop(cropped.image, found.bytes);
    }
    // Prefer the exact un-resampled native PDF bitmap XObject when its decoded payload matches byte-for-byte.
    if (nativePdfQrs.length > 0) {
      const nativeMatch = nativePdfQrs.find((n) => n.found.bytes.equals(found.bytes));
      if (nativeMatch) {
        const qz = ensureMinimumQuietZone(nativeMatch.rgba, nativeMatch.width, nativeMatch.height, nativeMatch.found.version);
        const nativePng = encodeRgbaPng(qz.rgba, qz.width, qz.height);
        if (await verifyCrop(nativePng, found.bytes)) {
          cropped = { image: nativePng, width: qz.width, height: qz.height };
          verified = true;
        }
      }
    }
    results.push({
      page, index, status: "DECODED", payload: found.data, payloadBytes: found.bytes, image: cropped.image,
      imageWidth: cropped.width, imageHeight: cropped.height, box, pageWidth: original.width, pageHeight: original.height,
      renderScale, verified, version: found.version,
    });
    // Mask the area on the WORKING COPY only, so a further QR on the same page can be found.
    const mask = boundsOf(found.corners, found.version, 6, work.canvas.width, work.canvas.height);
    work.ctx.fillStyle = "#ffffff";
    work.ctx.fillRect(mask.x, mask.y, mask.width, mask.height);
  }
  if (!results.length) results.push({ page, index: 0, status: "QR_NOT_FOUND", pageWidth: original.width, pageHeight: original.height, renderScale });
  return results;
}

/* ------------------------------- entry point ------------------------------ */

export async function scanFileForQr(bytes: Buffer, declaredMime: string, options: QrScanOptions = {}): Promise<QrScanResult> {
  const started = Date.now();
  const deadline = started + (options.deadlineMs ?? DEFAULT_DEADLINE_MS);
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const maxQr = options.maxQrPerPage ?? DEFAULT_MAX_QR_PER_PAGE;
  const kind = detectFileKind(bytes);
  if (!kind) throw new QrProcessingError("Isi file bukan PDF, JPG, atau PNG yang valid.");
  const declaredKind = declaredMime === "application/pdf" ? "pdf" : declaredMime === "image/png" ? "png" : declaredMime === "image/jpeg" ? "jpeg" : null;
  if (declaredKind !== kind) throw new QrProcessingError("Isi file tidak sesuai dengan tipe yang dideklarasikan.");

  if (kind !== "pdf") {
    let image: Image;
    try { image = await canvasLib().loadImage(bytes); } catch { throw new QrProcessingError("Gambar tidak dapat dibaca atau rusak."); }
    if (!image.width || !image.height) throw new QrProcessingError("Gambar tidak valid.");
    if (image.width * image.height > MAX_IMAGE_PIXELS) throw new QrProcessingError("Resolusi gambar terlalu besar (maks 40 megapiksel).");
    const { canvas, ctx } = newWhiteCanvas(image.width, image.height);
    ctx.drawImage(image, 0, 0);
    const findings = await scanCanvas(canvas, 1, 1, maxQr, deadline);
    return { kind: "image", pagesTotal: 1, pagesProcessed: 1, truncated: false, findings, durationMs: Date.now() - started };
  }

  const { pdfjs, loading, pdf } = await openPdfDocument(bytes);
  try {
    const pagesTotal = pdf.numPages;
    const limit = Math.min(pagesTotal, maxPages);
    const findings: (QrFinding | QrPageNotFound)[] = [];
    let processed = 0;
    for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
      if (Date.now() >= deadline) break;
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(4, Math.max(1.5, PDF_TARGET_LONG_SIDE / Math.max(base.width, base.height)));
      const viewport = page.getViewport({ scale });
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      if (width * height > MAX_IMAGE_PIXELS) throw new QrProcessingError("Ukuran halaman PDF terlalu besar.");
      const { canvas, ctx } = newWhiteCanvas(width, height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      let nativePdfQrs: NativePdfQr[] = [];
      try {
        nativePdfQrs = await extractPdfPageNativeQrObjects(page, pdfjs.OPS, true);
      } catch {
        nativePdfQrs = [];
      }
      page.cleanup();
      findings.push(...(await scanCanvas(canvas, pageNumber, Math.round(scale * 1000) / 1000, maxQr, deadline, nativePdfQrs)));
      processed += 1;
    }
    return { kind: "pdf", pagesTotal, pagesProcessed: processed, truncated: processed < pagesTotal, findings, durationMs: Date.now() - started };
  } catch (error) {
    if (error instanceof QrProcessingError) throw error;
    throw new QrProcessingError("PDF gagal diproses. Pastikan file tidak rusak.");
  } finally {
    await loading.destroy().catch(() => undefined);
  }
}
