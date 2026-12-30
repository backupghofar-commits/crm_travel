import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { Canvas, Image, SKRSContext2D } from "@napi-rs/canvas";
import type { OcrLine, OcrWord } from "@/lib/hhr-ocr-parse";

/* ==========================================================================
   HHR OCR ENGINE  (pure — no database, no HTTP)
   --------------------------------------------------------------------------
   - PDF page WITH an embedded text layer  -> that text is read directly
     (engine = TEXT_LAYER, exact characters, no recognition errors).
   - Image, scanned PDF, or PDF page without usable text -> Tesseract OCR
     (engine = TESSERACT, per-word confidence).
   The engine only READS the uploaded file. It never writes anywhere except a
   throw-away temp directory for the OCR runtime, and it never touches QR data.
   ========================================================================== */

export class OcrProcessingError extends Error {}

export type OcrPage = {
  page: number;
  engine: "TEXT_LAYER" | "TESSERACT";
  lang: string | null;
  width: number;
  height: number;
  scale: number;
  lines: OcrLine[];
  rawText: string;
  meanConfidence: number | null;
  durationMs: number;
};

export type OcrScanResult = { kind: "pdf" | "image"; pagesTotal: number; pages: OcrPage[]; remaining: number[]; cappedAt: number | null };
export type OcrScanOptions = { skipPages?: Set<number>; onlyPages?: number[]; mode?: "auto" | "ocr"; deadlineMs?: number; maxPages?: number };

const MAX_IMAGE_PIXELS = 40_000_000;
const OCR_LONG_SIDE = 2480;
const DEFAULT_MAX_PAGES = 20;
const DEFAULT_DEADLINE_MS = 80_000;
const PAGE_TIMEOUT_MS = 90_000;
const MIN_TEXT_LAYER_CHARS = 40;
const LANG = "eng";

/* ----------------------- runtime (non-bundled) loaders -------------------- */
const runtimeRequire = createRequire(path.join(process.cwd(), "package.json"));

type CanvasModule = { createCanvas(width: number, height: number): Canvas; loadImage(source: Buffer): Promise<Image> };
let canvasModule: CanvasModule | null = null;
const canvasLib = (): CanvasModule => (canvasModule ??= runtimeRequire("@napi-rs/canvas") as CanvasModule);

type TextItem = { str: string; transform: number[]; width: number; height: number };
type PdfPage = {
  rotate: number;
  getViewport(options: { scale: number }): { width: number; height: number };
  getTextContent(): Promise<{ items: Array<TextItem | Record<string, unknown>> }>;
  render(options: { canvasContext: unknown; canvas: unknown; viewport: unknown }): { promise: Promise<void> };
  cleanup(): void;
};
type PdfDocument = { numPages: number; getPage(pageNumber: number): Promise<PdfPage> };
type PdfLoadingTask = { promise: Promise<PdfDocument>; destroy(): Promise<void> };
type PdfjsModule = { getDocument(options: Record<string, unknown>): PdfLoadingTask };
let pdfjsPromise: Promise<PdfjsModule> | null = null;
function pdfjsLib(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    const file = path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs");
    pdfjsPromise = import(/* @vite-ignore */ pathToFileURL(file).href) as Promise<PdfjsModule>;
  }
  return pdfjsPromise;
}

/* ------------------------------ tesseract worker -------------------------- */

type TessData = { text?: string; confidence?: number; blocks?: Array<{ paragraphs: Array<{ lines: Array<{ text: string; confidence: number; bbox: BoxLike; words: Array<{ text: string; confidence: number; bbox: BoxLike }> }> }> }> | null };
type BoxLike = { x0: number; y0: number; x1: number; y1: number };
type TessWorker = {
  recognize(image: Buffer, options?: Record<string, unknown>, output?: Record<string, boolean>): Promise<{ data: TessData }>;
  terminate(): Promise<unknown>;
};
let workerPromise: Promise<TessWorker> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function getWorker(): Promise<TessWorker> {
  if (!workerPromise) {
    const { createWorker } = runtimeRequire("tesseract.js") as { createWorker: (langs: string, oem: number, options: Record<string, unknown>) => Promise<TessWorker> };
    const langPath = path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int");
    workerPromise = createWorker(LANG, 1, {
      langPath, gzip: true, cachePath: path.join(os.tmpdir(), "tamima-tesseract"), cacheMethod: "none",
      errorHandler: () => undefined, logger: () => undefined,
    }).catch((error) => { workerPromise = null; throw error; });
  }
  return workerPromise;
}

async function resetWorker() {
  const current = workerPromise;
  workerPromise = null;
  if (current) await current.then((worker) => worker.terminate()).catch(() => undefined);
}

function scheduleIdleShutdown() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { void resetWorker(); }, 90_000);
  idleTimer.unref?.();
}

/** Runs one recognition at a time (the worker is single-threaded) with a hard timeout. */
function recognize(png: Buffer): Promise<TessData> {
  const job = queue.then(async () => {
    const worker = await getWorker();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        worker.recognize(png, {}, { text: true, blocks: true }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new OcrProcessingError("OCR melebihi batas waktu untuk satu halaman.")), PAGE_TIMEOUT_MS); }),
      ]);
      return result.data;
    } catch (error) {
      if (error instanceof OcrProcessingError) await resetWorker();
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      scheduleIdleShutdown();
    }
  });
  queue = job.catch(() => undefined);
  return job;
}

/* --------------------------------- helpers -------------------------------- */

type Kind = "pdf" | "png" | "jpeg";
function detectKind(bytes: Buffer): Kind | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return null;
}

function whiteCanvas(width: number, height: number): { canvas: Canvas; ctx: SKRSContext2D } {
  const canvas = canvasLib().createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function meanOf(lines: OcrLine[]): number | null {
  const confs = lines.flatMap((l) => l.words).map((w) => w.conf).filter((c): c is number => c !== null);
  return confs.length ? round1(confs.reduce((a, b) => a + b, 0) / confs.length) : null;
}

async function ocrCanvas(canvas: Canvas, page: number, scale: number, started: number): Promise<OcrPage> {
  const data = await recognize(canvas.toBuffer("image/png"));
  const lines: OcrLine[] = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const words: OcrWord[] = line.words
          .filter((w) => w.text.trim())
          .map((w) => ({ text: w.text.trim(), conf: round1(w.confidence), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
        if (!words.length) continue;
        lines.push({ text: words.map((w) => w.text).join(" "), conf: round1(line.confidence), words, x0: line.bbox.x0, y0: line.bbox.y0, x1: line.bbox.x1, y1: line.bbox.y1 });
      }
    }
  }
  lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const rawText = (data.text ?? lines.map((l) => l.text).join("\n")).replace(/\0/g, "").replace(/\s+$/, "");
  return { page, engine: "TESSERACT", lang: LANG, width: canvas.width, height: canvas.height, scale, lines, rawText, meanConfidence: meanOf(lines), durationMs: Date.now() - started };
}

/** Groups PDF text items into reading-order lines. Characters are kept clean of null bytes (0x00). */
function textLayerLines(items: Array<TextItem | Record<string, unknown>>, pageHeight: number): OcrLine[] {
  const words: (OcrWord & { h: number })[] = [];
  for (const raw of items) {
    const item = raw as TextItem;
    if (typeof item.str !== "string" || !Array.isArray(item.transform)) continue;
    const cleanStr = item.str.replace(/\0/g, "").replace(/\s+/g, " ").trim();
    if (!cleanStr) continue;
    const h = Math.abs(item.height) || Math.abs(item.transform[3]) || 10;
    const x0 = item.transform[4];
    const y1 = pageHeight - item.transform[5];
    words.push({ text: cleanStr, conf: null, x0, x1: x0 + (item.width || cleanStr.length * h * 0.5), y0: y1 - h, y1, h });
  }
  words.sort((a, b) => a.y1 - b.y1 || a.x0 - b.x0);
  const rows: (OcrWord & { h: number })[][] = [];
  for (const word of words) {
    const row = rows.find((r) => Math.abs(r[0].y1 - word.y1) <= Math.max(2, Math.min(r[0].h, word.h) * 0.5));
    if (row) row.push(word); else rows.push([word]);
  }
  return rows
    .map((row) => {
      row.sort((a, b) => a.x0 - b.x0);
      const clean = row.map(({ h: _h, ...w }) => { void _h; return w; });
      return { text: clean.map((w) => w.text).join(" "), conf: null, words: clean, x0: Math.min(...clean.map((w) => w.x0)), y0: Math.min(...clean.map((w) => w.y0)), x1: Math.max(...clean.map((w) => w.x1)), y1: Math.max(...clean.map((w) => w.y1)) };
    })
    .sort((a, b) => a.y1 - b.y1);
}

/* ------------------------------- entry point ------------------------------ */

export async function ocrFilePages(bytes: Buffer, declaredMime: string, options: OcrScanOptions = {}): Promise<OcrScanResult> {
  const started = Date.now();
  const deadline = started + (options.deadlineMs ?? DEFAULT_DEADLINE_MS);
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const kind = detectKind(bytes);
  if (!kind) throw new OcrProcessingError("Isi file bukan PDF, JPG, atau PNG yang valid.");
  const declared = declaredMime === "application/pdf" ? "pdf" : declaredMime === "image/png" ? "png" : declaredMime === "image/jpeg" ? "jpeg" : null;
  if (declared !== kind) throw new OcrProcessingError("Isi file tidak sesuai dengan tipe yang dideklarasikan.");
  const skip = options.skipPages ?? new Set<number>();

  if (kind !== "pdf") {
    if (skip.has(1) || (options.onlyPages && !options.onlyPages.includes(1))) return { kind: "image", pagesTotal: 1, pages: [], remaining: [], cappedAt: null };
    let image: Image;
    try { image = await canvasLib().loadImage(bytes); } catch { throw new OcrProcessingError("Gambar tidak dapat dibaca atau rusak."); }
    if (!image.width || !image.height) throw new OcrProcessingError("Gambar tidak valid.");
    if (image.width * image.height > MAX_IMAGE_PIXELS) throw new OcrProcessingError("Resolusi gambar terlalu besar (maks 40 megapiksel).");
    // Small photos are enlarged (smooth) for the recogniser; large ones are used as-is.
    const longSide = Math.max(image.width, image.height);
    const scale = longSide < 1500 ? Math.min(3, 2000 / longSide) : 1;
    const { canvas, ctx } = whiteCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const page = await ocrCanvas(canvas, 1, Math.round(scale * 1000) / 1000, Date.now());
    return { kind: "image", pagesTotal: 1, pages: [page], remaining: [], cappedAt: null };
  }

  const pdfjs = await pdfjsLib();
  const loading = pdfjs.getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0,
    standardFontDataUrl: `${path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts")}${path.sep}`,
  });
  let pdf: PdfDocument;
  try { pdf = await loading.promise; } catch { await loading.destroy().catch(() => undefined); throw new OcrProcessingError("PDF tidak dapat dibaca (rusak atau terkunci)."); }
  try {
    const pagesTotal = pdf.numPages;
    const limit = Math.min(pagesTotal, maxPages);
    const wanted = Array.from({ length: limit }, (_, i) => i + 1).filter((n) => !skip.has(n) && (!options.onlyPages || options.onlyPages.includes(n)));
    const pages: OcrPage[] = [];
    const remaining: number[] = [];
    for (const pageNumber of wanted) {
      if (Date.now() >= deadline) { remaining.push(pageNumber); continue; }
      const pageStarted = Date.now();
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      if (options.mode !== "ocr" && !page.rotate) {
        const content = await page.getTextContent();
        const lines = textLayerLines(content.items, base.height);
        const chars = lines.reduce((sum, line) => sum + line.text.replace(/\s/g, "").length, 0);
        if (chars >= MIN_TEXT_LAYER_CHARS) {
          page.cleanup();
          const rawText = lines.map((l) => l.text).join("\n").replace(/\0/g, "");
          pages.push({ page: pageNumber, engine: "TEXT_LAYER", lang: null, width: Math.round(base.width), height: Math.round(base.height), scale: 1, lines, rawText, meanConfidence: null, durationMs: Date.now() - pageStarted });
          continue;
        }
      }
      const scale = Math.min(4, Math.max(1.5, OCR_LONG_SIDE / Math.max(base.width, base.height)));
      const viewport = page.getViewport({ scale });
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      if (width * height > MAX_IMAGE_PIXELS) throw new OcrProcessingError("Ukuran halaman PDF terlalu besar.");
      const { canvas, ctx } = whiteCanvas(width, height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      page.cleanup();
      pages.push(await ocrCanvas(canvas, pageNumber, Math.round(scale * 1000) / 1000, pageStarted));
    }
    return { kind: "pdf", pagesTotal, pages, remaining, cappedAt: pagesTotal > maxPages ? maxPages : null };
  } catch (error) {
    if (error instanceof OcrProcessingError) throw error;
    throw new OcrProcessingError("Dokumen gagal diproses. Pastikan file tidak rusak.");
  } finally {
    await loading.destroy().catch(() => undefined);
  }
}

/** Frees the OCR worker (used by tests / graceful shutdown). */
export async function shutdownOcrWorker(): Promise<void> {
  if (idleTimer) clearTimeout(idleTimer);
  await resetWorker();
}
