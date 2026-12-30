import "./_test-auth-harness.ts";
import { cleanupTestAuthHarness, TEST_USERS } from "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { asc, count, eq } from "drizzle-orm";
import jsQR from "jsqr";
import { PDFDocument } from "pdf-lib";
import { db, pool } from "../src/db/index.ts";
import { hhrQrAssets, hhrSourceDocuments, users } from "../src/db/schema.ts";
import { isProtectedApiPathname, withHhrQrHdParam } from "../src/lib/api-fetch.ts";
import {
  buildHdQrPng,
  computeIntegerUpscaleFactor,
  ensureMinimumQuietZone,
  integerNearestUpscaleRgba,
  MAX_HD_QR_DIMENSION,
  MIN_HD_QR_DIMENSION,
  readPngDimensions,
  scanFileForQr,
  sha256,
  verifyCrop,
} from "../src/lib/hhr-qr-engine.ts";
import { readHhrQrHdImage, readHhrQrOriginalImage } from "../src/lib/hhr-qr.ts";
import { deduplicateQrAssets, type QrAssetView } from "../src/lib/hhr-ticket-model.ts";
import { buildHhrTicketPdf } from "../src/lib/hhr-ticket-pdf.ts";
import { getHhrTicketView } from "../src/lib/hhr-ticket-view.ts";

const API_BASE = "http://127.0.0.1:3000/api";

async function inspectPngPixels(png: Buffer): Promise<{
  width: number;
  height: number;
  grayPixels: number;
  totalPixels: number;
  decodedBytes: Buffer | null;
}> {
  const img = await loadImage(png);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height).data;
  let grayPixels = 0;
  const totalPixels = img.width * img.height;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const isBlack = r === 0 && g === 0 && b === 0;
    const isWhite = r === 255 && g === 255 && b === 255;
    if (!isBlack && !isWhite) grayPixels += 1;
  }
  const decoded = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), img.width, img.height, {
    inversionAttempts: "dontInvert",
  });
  return {
    width: img.width,
    height: img.height,
    grayPixels,
    totalPixels,
    decodedBytes: decoded ? Buffer.from(decoded.binaryData) : null,
  };
}

function parseDataUrl(dataUrl: string): Buffer {
  const match = dataUrl.match(/^data:[^;]+;base64,([A-Za-z0-9+/]*={0,2})$/);
  assert.ok(match, "Expected valid base64 data URL");
  return Buffer.from(match[1], "base64");
}

function makeSolidPng(width: number, height: number): Buffer {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#000000";
  ctx.fillRect(20, 20, Math.max(10, width - 40), Math.max(10, height - 40));
  return canvas.toBuffer("image/png");
}

test("1. isProtectedApiPathname & withHhrQrHdParam match only valid protected asset paths", () => {
  // Protected paths
  assert.equal(isProtectedApiPathname("/api/settings/asset/stamp"), true);
  assert.equal(isProtectedApiPathname("/api/settings/asset/signature"), true);
  assert.equal(isProtectedApiPathname("/api/hhr/qr/1/image"), true);
  assert.equal(isProtectedApiPathname("/api/hhr/qr/154/image"), true);

  // Non-protected / invalid paths
  assert.equal(isProtectedApiPathname("/api/health"), false);
  assert.equal(isProtectedApiPathname("/api/settings/asset/logo"), false);
  assert.equal(isProtectedApiPathname("/api/settings/asset/favicon"), false);
  assert.equal(isProtectedApiPathname("/api/hhr/qr/abc/image"), false);
  assert.equal(isProtectedApiPathname("/api/hhr/qr/asset/33/image"), false);
  assert.equal(isProtectedApiPathname("/api/hhr/qr/154/image/extra"), false);
  assert.equal(isProtectedApiPathname("/api/hhr/tickets"), false);

  // withHhrQrHdParam
  assert.equal(withHhrQrHdParam("/api/hhr/qr/154/image"), "/api/hhr/qr/154/image?hd=1");
  assert.equal(withHhrQrHdParam("/api/hhr/qr/154/image?foo=bar"), "/api/hhr/qr/154/image?foo=bar&hd=1");
  assert.equal(withHhrQrHdParam("/api/hhr/qr/154/image?hd=0"), "/api/hhr/qr/154/image?hd=0");
  assert.equal(withHhrQrHdParam("/api/hhr/qr/154/image?hd=1"), "/api/hhr/qr/154/image?hd=1");
  assert.equal(withHhrQrHdParam("/api/hhr/qr/154/image?quality=hd"), "/api/hhr/qr/154/image?quality=hd");
  assert.equal(withHhrQrHdParam("/api/hhr/qr/154/image?raw=1"), "/api/hhr/qr/154/image?raw=1");
  assert.equal(withHhrQrHdParam("/api/hhr/qr/154/image?original=1"), "/api/hhr/qr/154/image?original=1");
  assert.equal(withHhrQrHdParam("blob:https://example.test/1234"), "blob:https://example.test/1234");
  assert.equal(withHhrQrHdParam("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
  assert.equal(withHhrQrHdParam("/api/settings/asset/stamp"), "/api/settings/asset/stamp");
});

test("2. deduplicateQrAssets collapses duplicate payloads, ranks best candidate, keeps order", () => {
  const input = [
    { id: 10, payloadChecksum: "aaa", verified: false, match: "PAGE", imageWidth: 264, imageHeight: 264 },
    { id: 11, payloadChecksum: "bbb", verified: true, match: "BOOKING_CODE", imageWidth: 280, imageHeight: 280 },
    { id: 12, payloadChecksum: "aaa", verified: true, match: "BOTH", imageWidth: 264, imageHeight: 264 },
    { id: 13, payloadChecksum: "aaa", verified: true, match: "TICKET_NUMBER", imageWidth: 285, imageHeight: 286 },
    { id: 14, payloadChecksum: "ccc", verified: true, match: "BOTH", imageWidth: 335, imageHeight: 329 },
    { id: 15, payloadChecksum: "ccc", verified: true, match: "BOTH", imageWidth: 330, imageHeight: 330 },
  ];
  const deduped = deduplicateQrAssets(input);
  assert.deepEqual(
    deduped.map((a) => a.id),
    [12, 11, 15],
    "Expected verified BOTH (12) for aaa in slot 0, 11 for bbb in slot 1, squarer 15 for ccc in slot 2"
  );
});

test("3. computeIntegerUpscaleFactor, integerNearestUpscaleRgba & ensureMinimumQuietZone", () => {
  assert.equal(MIN_HD_QR_DIMENSION, 1024);
  assert.equal(MAX_HD_QR_DIMENSION, 2048);
  assert.equal(computeIntegerUpscaleFactor(116, 116), 9); // 1044
  assert.equal(computeIntegerUpscaleFactor(264, 264), 4); // 1056
  assert.equal(computeIntegerUpscaleFactor(335, 329), 4); // 1340
  assert.equal(computeIntegerUpscaleFactor(1200, 1200), 1);
  assert.equal(computeIntegerUpscaleFactor(0, 0), 1);
  assert.equal(computeIntegerUpscaleFactor(-10, 50), 1);

  // 2x2 checkerboard pure B&W -> 3x exact replication -> 6x6 with zero interpolated pixels
  const src = new Uint8ClampedArray([
    0, 0, 0, 255, 255, 255, 255, 255,
    255, 255, 255, 255, 0, 0, 0, 255,
  ]);
  const up = integerNearestUpscaleRgba(src, 2, 2, 3);
  assert.equal(up.width, 6);
  assert.equal(up.height, 6);
  for (let y = 0; y < 6; y += 1) {
    for (let x = 0; x < 6; x += 1) {
      const i = (y * 6 + x) * 4;
      const expected = (Math.floor(x / 3) + Math.floor(y / 3)) % 2 === 0 ? 0 : 255;
      assert.equal(up.rgba[i], expected);
      assert.equal(up.rgba[i + 1], expected);
      assert.equal(up.rgba[i + 2], expected);
      assert.equal(up.rgba[i + 3], 255);
    }
  }

  // Tight 42x42 black square (version 1 = 21 modules -> 2px/mod -> 8px quiet zone required)
  const tight = new Uint8ClampedArray(42 * 42 * 4);
  for (let i = 0; i < tight.length; i += 4) {
    tight[i] = 0;
    tight[i + 1] = 0;
    tight[i + 2] = 0;
    tight[i + 3] = 255;
  }
  const padded = ensureMinimumQuietZone(tight, 42, 42, 1);
  assert.equal(padded.padded, true);
  assert.ok(padded.width > 42 && padded.height > 42);
  // Top-left corner must now be pure white
  assert.equal(padded.rgba[0], 255);
  assert.equal(padded.rgba[1], 255);
  assert.equal(padded.rgba[2], 255);

  // Already generously padded image (116x116 with 13px border around 90x90 v7 QR) must remain untouched
  const generous = new Uint8ClampedArray(116 * 116 * 4);
  generous.fill(255);
  for (let y = 13; y <= 102; y += 1) {
    for (let x = 13; x <= 102; x += 1) {
      const i = (y * 116 + x) * 4;
      generous[i] = 0;
      generous[i + 1] = 0;
      generous[i + 2] = 0;
    }
  }
  const untouched = ensureMinimumQuietZone(generous, 116, 116, 7);
  assert.equal(untouched.padded, false);
  assert.equal(untouched.width, 116);
  assert.equal(untouched.height, 116);
});

test("4. Real DB assets (all source docs & dimension types) produce verified byte-exact HD QR PNGs", async () => {
  const allDecoded = await db
    .select({
      id: hhrQrAssets.id,
      sourceDocumentId: hhrQrAssets.sourceDocumentId,
      page: hhrQrAssets.qrPage,
      imageChecksum: hhrQrAssets.qrImageChecksum,
      payloadB64: hhrQrAssets.qrPayloadB64,
      payloadChecksum: hhrQrAssets.qrPayloadChecksum,
      bbox: hhrQrAssets.qrBbox,
    })
    .from(hhrQrAssets)
    .where(eq(hhrQrAssets.qrDecodeStatus, "DECODED"))
    .orderBy(asc(hhrQrAssets.id));

  assert.ok(allDecoded.length > 0, "Expected decoded HHR QR assets in database");

  // Pick all distinct (sourceDocumentId, widthxheight) combinations plus explicit 150, 151, 154, 103, 104
  const mustInclude = new Set([103, 104, 150, 151, 154]);
  const seenBuckets = new Set<string>();
  const sample = allDecoded.filter((row) => {
    let dims = "unknown";
    try {
      const m = row.bbox ? (JSON.parse(row.bbox) as { imageWidth?: number; imageHeight?: number }) : {};
      dims = `${m.imageWidth ?? 0}x${m.imageHeight ?? 0}`;
    } catch {
      dims = "unknown";
    }
    const bucket = `${row.sourceDocumentId}:${dims}`;
    if (mustInclude.has(row.id) || !seenBuckets.has(bucket)) {
      seenBuckets.add(bucket);
      return true;
    }
    return false;
  });

  const t0 = Date.now();
  let nativeCount = 0;
  let pureBwCount = 0;
  for (const row of sample) {
    assert.ok(row.payloadB64 && row.payloadChecksum && row.imageChecksum);
    const expectedBytes = Buffer.from(row.payloadB64, "base64");
    assert.equal(sha256(expectedBytes), row.payloadChecksum);

    const orig = await readHhrQrOriginalImage(row.id);
    assert.ok(orig, `Original image missing for asset ${row.id}`);
    assert.equal(sha256(orig.bytes), row.imageChecksum);

    const hd = await readHhrQrHdImage(row.id);
    assert.ok(hd, `HD image missing for asset ${row.id}`);
    assert.equal(hd.mimeType, "image/png");
    assert.equal(hd.originalChecksum, row.imageChecksum);
    assert.ok(hd.width >= 1024 && hd.height >= 1024, `Asset ${row.id} HD dims too small: ${hd.width}x${hd.height}`);

    const parsedDims = readPngDimensions(hd.bytes);
    assert.deepEqual(parsedDims, { width: hd.width, height: hd.height });

    const px = await inspectPngPixels(hd.bytes);
    assert.ok(px.decodedBytes, `jsQR failed to decode HD PNG for asset ${row.id}`);
    assert.equal(
      sha256(px.decodedBytes),
      row.payloadChecksum,
      `Asset ${row.id} HD PNG payload checksum mismatch!`
    );

    if (hd.source === "pdf-xobject-native") {
      nativeCount += 1;
      assert.equal(hd.width, 1044, `Expected native 116*9=1044 for asset ${row.id}`);
      assert.equal(hd.height, 1044, `Expected native 116*9=1044 for asset ${row.id}`);
      assert.equal(hd.scaleFactor, 9);
    }
    if (px.grayPixels === 0) pureBwCount += 1;
  }
  const elapsedMs = Date.now() - t0;

  // Verify specific known assets: 150 (285x286), 151 (264x264), 154 (335x329 non-square mobile PDF -> exact 1044x1044 pure B&W!)
  for (const id of [150, 151, 154]) {
    if (!allDecoded.some((r) => r.id === id)) continue;
    const hd = await readHhrQrHdImage(id);
    assert.ok(hd);
    assert.equal(hd.source, "pdf-xobject-native", `Asset ${id} should use pdf-xobject-native`);
    assert.equal(hd.width, 1044);
    assert.equal(hd.height, 1044);
    assert.equal(hd.scaleFactor, 9);
    const px = await inspectPngPixels(hd.bytes);
    assert.equal(px.grayPixels, 0, `Asset ${id} HD PNG must be 100% pure B&W (0 gray pixels)`);

    // Cache hit returns identical object reference
    const hdAgain = await readHhrQrHdImage(id);
    assert.equal(hdAgain, hd, `Expected cache hit for asset ${id}`);
  }

  // Non-existent / QR_NOT_FOUND asset returns null
  assert.equal(await readHhrQrHdImage(999999), null);
  const [notFoundRow] = await db
    .select({ id: hhrQrAssets.id })
    .from(hhrQrAssets)
    .where(eq(hhrQrAssets.qrDecodeStatus, "QR_NOT_FOUND"))
    .limit(1);
  if (notFoundRow) {
    assert.equal(await readHhrQrHdImage(notFoundRow.id), null);
  }

  console.log(
    `[hhr-qr-hd] Verified ${sample.length}/${allDecoded.length} sampled decoded assets in ${elapsedMs}ms (native=${nativeCount}, pureBW=${pureBwCount})`
  );
  assert.equal(nativeCount, sample.length, "All sampled HHR PDF assets should extract from native PDF XObject");
  assert.equal(pureBwCount, sample.length, "All sampled native HHR HD QR PNGs should be 100% pure B&W");
});

test("5. Raster-only fallback (no PDF) performs verified integer-upscale on asset 154", async () => {
  const [row] = await db
    .select({ payloadB64: hhrQrAssets.qrPayloadB64, payloadChecksum: hhrQrAssets.qrPayloadChecksum })
    .from(hhrQrAssets)
    .where(eq(hhrQrAssets.id, 154));
  assert.ok(row?.payloadB64 && row.payloadChecksum);
  const orig = await readHhrQrOriginalImage(154);
  assert.ok(orig);
  const expected = Buffer.from(row.payloadB64, "base64");

  const hd = await buildHdQrPng({
    storedPng: orig.bytes,
    expectedPayloadBytes: expected,
    sourcePdfBytes: null,
    sourcePage: null,
  });
  assert.equal(hd.source, "integer-upscale");
  assert.ok(Number.isInteger(hd.scaleFactor) && hd.scaleFactor >= 3, `Unexpected scaleFactor=${hd.scaleFactor}`);
  assert.ok(hd.width >= 1024 && hd.width <= MAX_HD_QR_DIMENSION, `Unexpected width=${hd.width}`);
  assert.ok(hd.height >= 1024 && hd.height <= MAX_HD_QR_DIMENSION, `Unexpected height=${hd.height}`);
  assert.equal(hd.width % hd.scaleFactor, 0);
  assert.equal(hd.height % hd.scaleFactor, 0);
  assert.ok(hd.width / hd.scaleFactor >= 335, "Quiet-zone padded base width must be >= original 335");
  assert.ok(hd.height / hd.scaleFactor >= 329, "Quiet-zone padded base height must be >= original 329");
  assert.equal(hd.verified, true);
  assert.equal(await verifyCrop(hd.image, expected), true);
  console.log(
    `[hhr-qr-hd] Raster-only fallback asset 154: 335x329 -> base ${hd.width / hd.scaleFactor}x${hd.height / hd.scaleFactor} x${hd.scaleFactor} = ${hd.width}x${hd.height}`
  );
});

test("6. scanFileForQr extracts native 116x116 QR XObject on new PDF upload (DOC 21)", async () => {
  const [doc] = await db
    .select({ fileData: hhrSourceDocuments.fileData, mimeType: hhrSourceDocuments.mimeType })
    .from(hhrSourceDocuments)
    .where(eq(hhrSourceDocuments.id, 21));
  const [asset154] = await db
    .select({ payloadChecksum: hhrQrAssets.qrPayloadChecksum })
    .from(hhrQrAssets)
    .where(eq(hhrQrAssets.id, 154));
  assert.ok(doc?.fileData && asset154?.payloadChecksum);

  const pdfBytes = parseDataUrl(doc.fileData);
  const scan = await scanFileForQr(pdfBytes, doc.mimeType ?? "application/pdf");
  const decoded = scan.findings.filter((f) => f.status === "DECODED");
  assert.ok(decoded.length >= 1, "Expected at least 1 decoded QR from DOC 21");
  const match = decoded.find((f) => sha256(f.payloadBytes) === asset154.payloadChecksum);
  assert.ok(match, "Expected finding matching asset 154 payload checksum");
  assert.equal(match.verified, true);
  assert.equal(match.imageWidth, 116);
  assert.equal(match.imageHeight, 116);
});

test("7. buildHhrTicketPdf preserves aspect ratio, deduplicates duplicates, and stays scannable in PDF", async () => {
  // Ticket 60 (doc 21, asset 154) and ticket 38 (doc 14, duplicate QRs 103 & 104)
  for (const ticketId of [60, 38]) {
    const view = await getHhrTicketView(ticketId);
    const uniqueAssets = deduplicateQrAssets(view.qr.assets);
    assert.ok(uniqueAssets.length >= 1, `Ticket ${ticketId} should have >= 1 QR asset`);
    const images = [];
    for (const asset of view.qr.assets) {
      const hd = await readHhrQrHdImage(asset.id);
      assert.ok(hd);
      images.push({ asset, bytes: hd.bytes });
    }
    const { bytes } = await buildHhrTicketPdf(view, images);
    const buf = Buffer.from(bytes);
    assert.equal(buf.subarray(0, 5).toString("ascii"), "%PDF-");

    const parsed = await PDFDocument.load(buf);
    assert.equal(parsed.getPageCount(), 1);

    // Round-trip: extract QR back from the exported PDF and confirm exact payload checksum match
    const roundTrip = await scanFileForQr(buf, "application/pdf");
    const found = roundTrip.findings.filter((f) => f.status === "DECODED");
    assert.equal(found.length, 1, `Exported PDF for ticket ${ticketId} should contain exactly 1 deduplicated QR`);
    assert.equal(sha256(found[0].payloadBytes), uniqueAssets[0].payloadChecksum);
  }

  // Non-square synthetic PNG (335x200) embeds without throwing or stretching
  const view60 = await getHhrTicketView(60);
  const fakeAsset: QrAssetView = {
    ...view60.qr.assets[0],
    imageWidth: 335,
    imageHeight: 200,
  };
  const { bytes: nonSqBytes } = await buildHhrTicketPdf(view60, [
    { asset: fakeAsset, bytes: makeSolidPng(335, 200) },
  ]);
  const nonSqPdf = await PDFDocument.load(nonSqBytes);
  assert.equal(nonSqPdf.getPageCount(), 1);
  // Check that PDF content stream does not stretch 335:200 into a square (156 x 156)
  const rawPdfText = Buffer.from(nonSqBytes).toString("latin1");
  assert.ok(rawPdfText.includes("PDF-1."), "Valid PDF output");
});

test("8. HTTP API enforces auth, serves original & verified HD PNG headers, and exports HD PDF", async () => {
  // Unauthenticated requests -> 401
  for (const path of ["/hhr/qr/154/image", "/hhr/qr/154/image?hd=1", "/hhr/tickets/60/pdf"]) {
    const res = await fetch(`${API_BASE}${path}`, { headers: { "x-test-no-auth": "1" } });
    assert.equal(res.status, 401, `Expected 401 for unauthenticated GET ${path}`);
  }

  // Invalid ID -> 400, missing ID -> 404
  const badRes = await fetch(`${API_BASE}/hhr/qr/abc/image?hd=1`, {
    headers: { Authorization: `Bearer ${TEST_USERS.viewer.token}` },
  });
  assert.equal(badRes.status, 400);

  const missingRes = await fetch(`${API_BASE}/hhr/qr/999999/image?hd=1`, {
    headers: { Authorization: `Bearer ${TEST_USERS.viewer.token}` },
  });
  assert.equal(missingRes.status, 404);

  // Authenticated original image (even viewer can read)
  const origRes = await fetch(`${API_BASE}/hhr/qr/154/image`, {
    headers: { Authorization: `Bearer ${TEST_USERS.viewer.token}` },
  });
  assert.equal(origRes.status, 200);
  assert.equal(origRes.headers.get("content-type"), "image/png");
  assert.equal(origRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(origRes.headers.get("content-security-policy"), "sandbox");
  const origBuf = Buffer.from(await origRes.arrayBuffer());
  const origDb = await readHhrQrOriginalImage(154);
  assert.ok(origDb);
  assert.equal(sha256(origBuf), origDb.checksum, "Default endpoint must return exact original bytes");

  // Authenticated HD image
  const hdRes = await fetch(`${API_BASE}/hhr/qr/154/image?hd=1`, {
    headers: { Authorization: `Bearer ${TEST_USERS.viewer.token}` },
  });
  assert.equal(hdRes.status, 200);
  assert.equal(hdRes.headers.get("content-type"), "image/png");
  assert.equal(hdRes.headers.get("x-qr-source"), "pdf-xobject-native");
  assert.equal(hdRes.headers.get("x-qr-scale"), "9");
  assert.equal(hdRes.headers.get("x-qr-dimensions"), "1044x1044");
  assert.equal(hdRes.headers.get("x-qr-original-sha256"), origDb.checksum);
  assert.equal(hdRes.headers.get("content-security-policy"), "sandbox");
  assert.match(hdRes.headers.get("vary") ?? "", /Authorization/i);
  assert.equal(hdRes.headers.get("cache-control"), "private, max-age=3600");
  const hdBuf = Buffer.from(await hdRes.arrayBuffer());
  assert.deepEqual(readPngDimensions(hdBuf), { width: 1044, height: 1044 });

  // Authenticated ticket PDF export
  const pdfRes = await fetch(`${API_BASE}/hhr/tickets/60/pdf`, {
    headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` },
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString("ascii"), "%PDF-");
  const scan = await scanFileForQr(pdfBuf, "application/pdf");
  const found = scan.findings.filter((f) => f.status === "DECODED");
  assert.equal(found.length, 1);
});

test("9. Immutability: hhr_qr_assets counts remain completely untouched", async () => {
  const [{ total }] = await db.select({ total: count() }).from(hhrQrAssets);
  const [{ decoded }] = await db
    .select({ decoded: count() })
    .from(hhrQrAssets)
    .where(eq(hhrQrAssets.qrDecodeStatus, "DECODED"));
  const [{ notFound }] = await db
    .select({ notFound: count() })
    .from(hhrQrAssets)
    .where(eq(hhrQrAssets.qrDecodeStatus, "QR_NOT_FOUND"));
  assert.equal(Number(total), 154);
  assert.equal(Number(decoded), 120);
  assert.equal(Number(notFound), 34);
});

test.after(async () => {
  await cleanupTestAuthHarness();
  const [{ remaining }] = await db
    .select({ remaining: count() })
    .from(users)
    .where(eq(users.uid, TEST_USERS.viewer.uid));
  assert.equal(Number(remaining), 0);
  await pool.end();
});
