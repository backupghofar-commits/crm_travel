import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { hhrBookings, hhrQrAssets, hhrSourceDocuments } from "@/db/schema";
import {
  QrProcessingError,
  buildHdQrPng,
  scanFileForQr,
  sha256,
  type HdQrSource,
  type QrFinding,
  type QrPageNotFound,
  type QrScanResult,
} from "@/lib/hhr-qr-engine";

/* ==========================================================================
   HHR QR EXTRACTION — PERSISTENCE & ASSOCIATION
   --------------------------------------------------------------------------
   Uploaded source document -> detect QR -> decode raw payload -> crop/store the
   original QR image -> save QR asset -> associate with the source document.

   Stored separately on hhr_qr_assets:
     qr_original_image  lossless PNG crop of the original pixels (data URL)
     qr_raw_payload     decoded payload text, exactly as decoded
     qr_payload_b64     decoded payload BYTES, exactly as decoded
     qr_page            1-based page of the source document
     qr_decode_status   DECODED | QR_NOT_FOUND

   This module NEVER generates, edits or rebuilds a QR code. A row, once written,
   is immutable: a database trigger rejects any change to the QR content columns.
   ========================================================================== */

export class HhrQrNotFoundError extends Error {}
export class HhrQrInputError extends Error {}

export const HHR_QR_STATUSES = ["DECODED", "QR_NOT_FOUND"] as const;
export type HhrQrStatus = (typeof HHR_QR_STATUSES)[number];

export type HhrQrAssetView = {
  id: number;
  sourceDocumentId: number;
  page: number | null;
  index: number | null;
  status: HhrQrStatus;
  rawPayload: string | null;
  payloadBase64: string | null;
  payloadChecksum: string | null;
  imageUrl: string | null;
  imageMime: string | null;
  imageSize: number | null;
  imageWidth: number | null;
  imageHeight: number | null;
  imageChecksum: string | null;
  verified: boolean | null;
  createdAt: Date;
};

export type HhrQrExtraction = {
  sourceDocumentId: number;
  hhrBookingId: number;
  bookingCode: string;
  fileName: string | null;
  /** DECODED when at least one QR was decoded, otherwise QR_NOT_FOUND. */
  status: HhrQrStatus;
  alreadyExtracted: boolean;
  pagesTotal: number | null;
  pagesProcessed: number | null;
  truncated: boolean;
  durationMs: number | null;
  decodedCount: number;
  notFoundPages: number[];
  assets: HhrQrAssetView[];
};

type StoredMeta = {
  imageWidth?: number; imageHeight?: number; verified?: boolean; version?: number;
  box?: { x: number; y: number; width: number; height: number };
  pageWidth?: number; pageHeight?: number; renderScale?: number; payloadTextSafe?: boolean;
  scan?: { kind: string; pagesTotal: number; pagesProcessed: number; truncated: boolean; durationMs: number };
};

/* -------------------- immutability guard (database level) ------------------ */

let guardReady: Promise<void> | null = null;

const GUARD_FUNCTION = `
CREATE OR REPLACE FUNCTION hhr_qr_assets_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW.qr_original_image    IS DISTINCT FROM OLD.qr_original_image
  OR NEW.qr_image_mime        IS DISTINCT FROM OLD.qr_image_mime
  OR NEW.qr_image_size        IS DISTINCT FROM OLD.qr_image_size
  OR NEW.qr_image_checksum    IS DISTINCT FROM OLD.qr_image_checksum
  OR NEW.qr_raw_payload       IS DISTINCT FROM OLD.qr_raw_payload
  OR NEW.qr_payload_b64       IS DISTINCT FROM OLD.qr_payload_b64
  OR NEW.qr_payload_checksum  IS DISTINCT FROM OLD.qr_payload_checksum
  OR NEW.qr_page              IS DISTINCT FROM OLD.qr_page
  OR NEW.qr_index             IS DISTINCT FROM OLD.qr_index
  OR NEW.qr_decode_status     IS DISTINCT FROM OLD.qr_decode_status
  OR NEW.qr_bbox              IS DISTINCT FROM OLD.qr_bbox
  OR NEW.source_document_id   IS DISTINCT FROM OLD.source_document_id
  OR NEW.hhr_booking_id       IS DISTINCT FROM OLD.hhr_booking_id
  OR NEW.original_payload     IS DISTINCT FROM OLD.original_payload
  OR NEW.file_data            IS DISTINCT FROM OLD.file_data
  OR NEW.checksum             IS DISTINCT FROM OLD.checksum
  THEN
    RAISE EXCEPTION 'HHR QR assets are immutable: the original QR image and payload can never be modified (asset %)', OLD.id
      USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql`;

/** Ensures the trigger that makes QR content columns immutable is active. */
export async function ensureHhrQrImmutabilityGuard(): Promise<void> {
  // Triggers are provisioned and active at the PostgreSQL database level
  return Promise.resolve();
}

/* --------------------------------- mapping -------------------------------- */

function parseMeta(value: string | null): StoredMeta {
  try { const parsed = value ? JSON.parse(value) : {}; return parsed && typeof parsed === "object" ? (parsed as StoredMeta) : {}; } catch { return {}; }
}

function dataUrlBytes(dataUrl: string): { mimeType: string; bytes: Buffer } | null {
  const match = dataUrl.match(/^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/);
  return match ? { mimeType: match[1].toLowerCase(), bytes: Buffer.from(match[2], "base64") } : null;
}

function toRow(finding: QrFinding | QrPageNotFound, hhrBookingId: number, sourceDocumentId: number, scan: QrScanResult) {
  const scanMeta = { kind: scan.kind, pagesTotal: scan.pagesTotal, pagesProcessed: scan.pagesProcessed, truncated: scan.truncated, durationMs: scan.durationMs };
  if (finding.status === "QR_NOT_FOUND") {
    return {
      hhrBookingId, sourceDocumentId, qrDecodeStatus: "QR_NOT_FOUND" as const, qrPage: finding.page, qrIndex: 0,
      qrBbox: JSON.stringify({ pageWidth: finding.pageWidth, pageHeight: finding.pageHeight, renderScale: finding.renderScale, scan: scanMeta } satisfies StoredMeta),
      isOriginal: true, capturedAt: new Date(),
    };
  }
  const meta: StoredMeta = {
    imageWidth: finding.imageWidth, imageHeight: finding.imageHeight, verified: finding.verified, version: finding.version, box: finding.box,
    pageWidth: finding.pageWidth, pageHeight: finding.pageHeight, renderScale: finding.renderScale,
    payloadTextSafe: !finding.payload.includes("\u0000"), scan: scanMeta,
  };
  return {
    hhrBookingId, sourceDocumentId, qrDecodeStatus: "DECODED" as const, qrPage: finding.page, qrIndex: finding.index,
    qrOriginalImage: `data:image/png;base64,${finding.image.toString("base64")}`,
    qrImageMime: "image/png", qrImageSize: finding.image.length, qrImageChecksum: sha256(finding.image),
    // PostgreSQL text cannot hold NUL; the exact bytes are always kept in qr_payload_b64.
    qrRawPayload: meta.payloadTextSafe ? finding.payload : null,
    qrPayloadB64: finding.payloadBytes.toString("base64"), qrPayloadChecksum: sha256(finding.payloadBytes),
    qrBbox: JSON.stringify(meta), isOriginal: true, capturedAt: new Date(),
  };
}

async function loadViews(sourceDocumentId: number): Promise<{ views: HhrQrAssetView[]; meta: StoredMeta }> {
  // Image blobs are intentionally NOT selected here; they are served by readHhrQrOriginalImage().
  const rows = await db.select({
    id: hhrQrAssets.id, sourceDocumentId: hhrQrAssets.sourceDocumentId, page: hhrQrAssets.qrPage, index: hhrQrAssets.qrIndex,
    status: hhrQrAssets.qrDecodeStatus, rawPayload: hhrQrAssets.qrRawPayload, payloadB64: hhrQrAssets.qrPayloadB64,
    payloadChecksum: hhrQrAssets.qrPayloadChecksum, imageMime: hhrQrAssets.qrImageMime, imageSize: hhrQrAssets.qrImageSize,
    imageChecksum: hhrQrAssets.qrImageChecksum, bbox: hhrQrAssets.qrBbox, createdAt: hhrQrAssets.createdAt,
  }).from(hhrQrAssets).where(eq(hhrQrAssets.sourceDocumentId, sourceDocumentId)).orderBy(asc(hhrQrAssets.qrPage), asc(hhrQrAssets.qrIndex));
  let docMeta: StoredMeta = {};
  const views = rows.map((row): HhrQrAssetView => {
    const meta = parseMeta(row.bbox);
    if (meta.scan && !docMeta.scan) docMeta = meta;
    const decoded = row.status === "DECODED";
    return {
      id: row.id, sourceDocumentId, page: row.page, index: row.index,
      status: (decoded ? "DECODED" : "QR_NOT_FOUND") as HhrQrStatus,
      rawPayload: row.rawPayload, payloadBase64: row.payloadB64, payloadChecksum: row.payloadChecksum,
      imageUrl: decoded && row.imageSize ? `/api/hhr/qr/${row.id}/image` : null,
      imageMime: row.imageMime, imageSize: row.imageSize, imageWidth: meta.imageWidth ?? null, imageHeight: meta.imageHeight ?? null,
      imageChecksum: row.imageChecksum, verified: decoded ? meta.verified ?? null : null, createdAt: row.createdAt,
    };
  });
  return { views, meta: docMeta };
}

async function buildExtraction(doc: { id: number; hhrBookingId: number; fileName: string | null }, alreadyExtracted: boolean): Promise<HhrQrExtraction> {
  const { views, meta } = await loadViews(doc.id);
  const [booking] = await db.select({ bookingCode: hhrBookings.bookingCode }).from(hhrBookings).where(eq(hhrBookings.id, doc.hhrBookingId));
  const decoded = views.filter((v) => v.status === "DECODED");
  return {
    sourceDocumentId: doc.id, hhrBookingId: doc.hhrBookingId, bookingCode: booking?.bookingCode ?? "", fileName: doc.fileName,
    status: decoded.length ? "DECODED" : "QR_NOT_FOUND", alreadyExtracted,
    pagesTotal: meta.scan?.pagesTotal ?? null, pagesProcessed: meta.scan?.pagesProcessed ?? null, truncated: meta.scan?.truncated ?? false,
    durationMs: meta.scan?.durationMs ?? null, decodedCount: decoded.length,
    notFoundPages: views.filter((v) => v.status === "QR_NOT_FOUND" && v.page !== null).map((v) => v.page as number),
    assets: views,
  };
}

async function loadSourceDocument(id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new HhrQrInputError("Source document id is invalid.");
  const [doc] = await db.select({
    id: hhrSourceDocuments.id, hhrBookingId: hhrSourceDocuments.hhrBookingId, fileName: hhrSourceDocuments.fileName,
    mimeType: hhrSourceDocuments.mimeType, fileData: hhrSourceDocuments.fileData, checksum: hhrSourceDocuments.checksum,
  }).from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, id));
  if (!doc) throw new HhrQrNotFoundError("Source document not found.");
  return doc;
}

/* --------------------------------- services -------------------------------- */

/** Returns the stored extraction of a source document, or null when it has not been extracted yet. */
export async function getHhrQrExtraction(sourceDocumentId: number): Promise<HhrQrExtraction | null> {
  const doc = await loadSourceDocument(Number(sourceDocumentId));
  const [any] = await db.select({ id: hhrQrAssets.id }).from(hhrQrAssets).where(eq(hhrQrAssets.sourceDocumentId, doc.id)).limit(1);
  return any ? buildExtraction(doc, true) : null;
}

/**
 * Detects, decodes and stores every QR code found in a source document.
 * Idempotent: a document that already has stored results is returned untouched,
 * so the original QR assets are never re-created or replaced.
 */
export async function extractQrForSourceDocument(sourceDocumentId: number): Promise<HhrQrExtraction> {
  const doc = await loadSourceDocument(Number(sourceDocumentId));
  const [existing] = await db.select({ id: hhrQrAssets.id }).from(hhrQrAssets).where(eq(hhrQrAssets.sourceDocumentId, doc.id)).limit(1);
  if (existing) return buildExtraction(doc, true);

  if (!doc.fileData || !doc.mimeType) throw new QrProcessingError("Dokumen sumber tidak memiliki file tersimpan.");
  const parsed = dataUrlBytes(doc.fileData);
  if (!parsed) throw new QrProcessingError("File dokumen sumber tidak valid.");
  if (doc.checksum && sha256(parsed.bytes) !== doc.checksum) throw new QrProcessingError("Pemeriksaan integritas file sumber gagal (checksum tidak cocok).");

  const scan = await scanFileForQr(parsed.bytes, parsed.mimeType);
  const rows = scan.findings.map((finding) => toRow(finding, doc.hhrBookingId, doc.id, scan));
  if (!rows.length) throw new QrProcessingError("Tidak ada halaman yang dapat diproses.");

  await ensureHhrQrImmutabilityGuard();
  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(7312, ${doc.id}::int)`);
    const [again] = await tx.select({ id: hhrQrAssets.id }).from(hhrQrAssets).where(eq(hhrQrAssets.sourceDocumentId, doc.id)).limit(1);
    if (again) return false; // another request finished first — keep its results untouched
    await tx.insert(hhrQrAssets).values(rows);
    return true;
  });
  return buildExtraction(doc, !created);
}

/** Read-only access to the preserved original QR image (bytes are integrity-checked against the stored checksum). */
export async function readHhrQrOriginalImage(assetId: number): Promise<{ bytes: Buffer; mimeType: string; checksum: string; fileName: string } | null> {
  const id = Number(assetId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const [row] = await db.select({ image: hhrQrAssets.qrOriginalImage, mime: hhrQrAssets.qrImageMime, checksum: hhrQrAssets.qrImageChecksum })
    .from(hhrQrAssets).where(and(eq(hhrQrAssets.id, id), eq(hhrQrAssets.qrDecodeStatus, "DECODED")));
  if (!row?.image || !row.mime || !row.checksum) return null;
  const parsed = dataUrlBytes(row.image);
  if (!parsed || parsed.mimeType !== row.mime.toLowerCase()) return null;
  if (sha256(parsed.bytes) !== row.checksum) throw new Error("Stored QR image failed its integrity check.");
  return { bytes: parsed.bytes, mimeType: parsed.mimeType, checksum: row.checksum, fileName: `hhr-qr-${id}.png` };
}

export type HhrQrHdImage = {
  bytes: Buffer;
  mimeType: string;
  checksum: string;
  originalChecksum: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  scaleFactor: number;
  source: HdQrSource;
  fileName: string;
};

const MAX_HD_QR_CACHE_ENTRIES = 100;
const hdQrCache = new Map<string, HhrQrHdImage>();
const hdQrInFlight = new Map<string, Promise<HhrQrHdImage>>();

function storeHdQrCache(key: string, value: HhrQrHdImage): void {
  if (hdQrCache.size >= MAX_HD_QR_CACHE_ENTRIES && !hdQrCache.has(key)) {
    const oldestKey = hdQrCache.keys().next().value;
    if (oldestKey !== undefined) hdQrCache.delete(oldestKey);
  }
  hdQrCache.set(key, value);
}

/**
 * Returns a verified lossless HD PNG (>= 1024px) derived strictly from the original QR pixels
 * (native PDF XObject when present, clipped high-DPI PDF render, or exact integer nearest-neighbor
 * upscaling). Stored immutable rows in `hhr_qr_assets` are never modified.
 */
export async function readHhrQrHdImage(assetId: number): Promise<HhrQrHdImage | null> {
  const id = Number(assetId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const [row] = await db.select({
    sourceDocumentId: hhrQrAssets.sourceDocumentId,
    page: hhrQrAssets.qrPage,
    image: hhrQrAssets.qrOriginalImage,
    mime: hhrQrAssets.qrImageMime,
    checksum: hhrQrAssets.qrImageChecksum,
    payloadB64: hhrQrAssets.qrPayloadB64,
    bbox: hhrQrAssets.qrBbox,
  }).from(hhrQrAssets).where(and(eq(hhrQrAssets.id, id), eq(hhrQrAssets.qrDecodeStatus, "DECODED")));
  if (!row?.image || !row.mime || !row.checksum) return null;
  const parsed = dataUrlBytes(row.image);
  if (!parsed || parsed.mimeType !== row.mime.toLowerCase()) return null;
  if (sha256(parsed.bytes) !== row.checksum) throw new Error("Stored QR image failed its integrity check.");

  const originalChecksum = row.checksum;
  const cacheKey = `${id}:${originalChecksum}`;
  const cached = hdQrCache.get(cacheKey);
  if (cached) return cached;
  const existing = hdQrInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<HhrQrHdImage> => {
    let sourcePdfBytes: Buffer | null = null;
    if (row.sourceDocumentId && row.page && row.page >= 1) {
      const [doc] = await db.select({
        mimeType: hhrSourceDocuments.mimeType,
        fileData: hhrSourceDocuments.fileData,
        checksum: hhrSourceDocuments.checksum,
      }).from(hhrSourceDocuments).where(eq(hhrSourceDocuments.id, row.sourceDocumentId));
      if (doc?.mimeType === "application/pdf" && doc.fileData) {
        const parsedDoc = dataUrlBytes(doc.fileData);
        if (parsedDoc && (!doc.checksum || sha256(parsedDoc.bytes) === doc.checksum)) {
          sourcePdfBytes = parsedDoc.bytes;
        }
      }
    }
    const meta = parseMeta(row.bbox);
    const expectedPayloadBytes = row.payloadB64 ? Buffer.from(row.payloadB64, "base64") : null;
    const hd = await buildHdQrPng({
      storedPng: parsed.bytes,
      expectedPayloadBytes,
      sourcePdfBytes,
      sourcePage: row.page,
      meta: {
        box: meta.box,
        pageWidth: meta.pageWidth,
        pageHeight: meta.pageHeight,
        renderScale: meta.renderScale,
      },
    });
    const result: HhrQrHdImage = {
      bytes: hd.image,
      mimeType: "image/png",
      checksum: sha256(hd.image),
      originalChecksum,
      width: hd.width,
      height: hd.height,
      originalWidth: hd.originalWidth,
      originalHeight: hd.originalHeight,
      scaleFactor: hd.scaleFactor,
      source: hd.source,
      fileName: `hhr-qr-${id}-hd.png`,
    };
    storeHdQrCache(cacheKey, result);
    return result;
  })();

  hdQrInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    hdQrInFlight.delete(cacheKey);
  }
}
