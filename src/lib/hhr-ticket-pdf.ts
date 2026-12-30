import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import {
  QR_MATCH_LABEL,
  computeJourneyDuration,
  deduplicateQrAssets,
  formatTimeDisplay,
  resolveStationEndpoint,
  type DisplayRow,
  type HhrTicketView,
  type QrAssetView,
  type RowKey,
} from "@/lib/hhr-ticket-model";

/* ==========================================================================
   TAMIMA HHR TICKET — PDF EXPORT  (presentation layer)
   --------------------------------------------------------------------------
   Draws the Tamima ticket document as a real PDF.
   - The QR on the page is the ORIGINAL stored crop, embedded from its stored
     bytes (the caller passes bytes that already passed the checksum check).
     No QR is generated, re-encoded or redrawn here; the module has no QR
     encoder at all.
   - Nothing is written anywhere: the function returns bytes to the caller.
   - Text is drawn with a standard PDF font (Latin only). A character that font
     cannot draw is replaced by "?" AND the document says so (see `lossy`),
     it is never dropped silently.
   ========================================================================== */

export type PdfQrImage = { asset: QrAssetView; bytes: Buffer };

const PW = 595.28;
const PH = 841.89;
const M = 34;
const CW = PW - M * 2;
const MAX_QR_IN_PDF = 4;

const NAVY = rgb(0.086, 0.196, 0.361);
const INK = rgb(0.09, 0.12, 0.18);
const MUTED = rgb(0.46, 0.51, 0.58);
const LINE = rgb(0.87, 0.89, 0.92);
const WHITE = rgb(1, 1, 1);

type Fonts = { r: PDFFont; b: PDFFont; m: PDFFont; mb: PDFFont };
type Ctx = { page: PDFPage; fonts: Fonts; lossy: boolean; truncated: boolean };

/** Replaces characters the PDF font cannot draw. Returns whether anything was replaced. */
export function pdfSafe(font: PDFFont, input: string): { text: string; lossy: boolean } {
  let lossy = false;
  let out = "";
  const prepared = String(input ?? "").replace(/[\r\n\t\u00A0]+/g, " ").replace(/\u2192/g, "->");
  for (const ch of Array.from(prepared)) {
    try { font.encodeText(ch); out += ch; } catch { out += "?"; lossy = true; }
  }
  return { text: out, lossy };
}

function fit(ctx: Ctx, input: string, font: PDFFont, size: number, maxWidth: number, minSize = 6): { text: string; size: number } {
  const safe = pdfSafe(font, input);
  if (safe.lossy) ctx.lossy = true;
  let s = size;
  while (s > minSize && font.widthOfTextAtSize(safe.text, s) > maxWidth) s -= 0.5;
  if (font.widthOfTextAtSize(safe.text, s) <= maxWidth) return { text: safe.text, size: s };
  let t = safe.text;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, s) > maxWidth) t = t.slice(0, -1);
  ctx.truncated = true;
  return { text: `${t}...`, size: s };
}

function wrap(ctx: Ctx, input: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = pdfSafe(font, input);
  if (safe.lossy) ctx.lossy = true;
  const lines: string[] = [];
  let line = "";
  for (const word of safe.text.split(" ")) {
    let w = word;
    while (font.widthOfTextAtSize(w, size) > maxWidth && w.length > 1) {
      let cut = w.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > maxWidth) cut -= 1;
      if (line) { lines.push(line); line = ""; }
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
    }
    const candidate = line ? `${line} ${w}` : w;
    if (line && font.widthOfTextAtSize(candidate, size) > maxWidth) { lines.push(line); line = w; } else line = candidate;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

const top = (y: number) => PH - y;

function drawText(ctx: Ctx, text: string, x: number, baseline: number, font: PDFFont, size: number, color = INK, align: "left" | "right" | "center" = "left") {
  const safe = pdfSafe(font, text);
  if (safe.lossy) ctx.lossy = true;
  const width = font.widthOfTextAtSize(safe.text, size);
  const px = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
  ctx.page.drawText(safe.text, { x: px, y: top(baseline), size, font, color });
}

function drawRect(ctx: Ctx, x: number, y: number, w: number, h: number, opts: { fill?: ReturnType<typeof rgb>; border?: ReturnType<typeof rgb>; borderWidth?: number; dash?: number[] }) {
  ctx.page.drawRectangle({
    x, y: top(y) - h, width: w, height: h,
    ...(opts.fill ? { color: opts.fill } : {}),
    ...(opts.border ? { borderColor: opts.border, borderWidth: opts.borderWidth ?? 0.8 } : {}),
    ...(opts.dash ? { borderDashArray: opts.dash } : {}),
  });
}

function drawLine(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, color = LINE, thickness = 0.6) {
  ctx.page.drawLine({ start: { x: x1, y: top(y1) }, end: { x: x2, y: top(y2) }, thickness, color });
}

function drawImageContained(page: PDFPage, img: PDFImage, boxX: number, boxTopY: number, boxW: number, boxH: number) {
  if (img.width <= 0 || img.height <= 0) return;
  const scale = Math.min(boxW / img.width, boxH / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  page.drawImage(img, {
    x: boxX + (boxW - dw) / 2,
    y: top(boxTopY) - boxH + (boxH - dh) / 2,
    width: dw,
    height: dh,
  });
}

/** Label + value cell. Returns nothing; the caller owns the row geometry. */
function cell(ctx: Ctx, row: DisplayRow | undefined, x: number, y: number, w: number, opts: { size: number; mono?: boolean }) {
  if (!row) return;
  drawText(ctx, row.label.toUpperCase(), x, y + 7, ctx.fonts.b, 6.5, MUTED);
  const font = opts.mono ? ctx.fonts.mb : ctx.fonts.b;
  const f = fit(ctx, row.display, font, opts.size, w - 6);
  drawText(ctx, f.text, x, y + 8 + opts.size + 3, font, f.size, row.missing ? MUTED : INK);
}

const HERO_BG = rgb(0.965, 0.975, 0.99);

function drawRouteHeroBand(ctx: Ctx, view: HhrTicketView, dateRow: DisplayRow | undefined, depRow: DisplayRow | undefined, arrRow: DisplayRow | undefined, x: number, y: number, w: number): number {
  const h = 104;
  drawRect(ctx, x, y, w, h, { fill: HERO_BG, border: LINE, borderWidth: 0.9 });

  const originEp = resolveStationEndpoint(view.fields.origin ? String(view.fields.origin.value) : null);
  const destEp = resolveStationEndpoint(view.fields.destination ? String(view.fields.destination.value) : null);
  const depText = formatTimeDisplay(view.fields.departure ? String(view.fields.departure.value) : depRow?.display);
  const arrText = formatTimeDisplay(view.fields.arrival ? String(view.fields.arrival.value) : arrRow?.display);
  const duration = computeJourneyDuration(depText, arrText);
  const dateText = dateRow && !dateRow.missing ? dateRow.display : "-";

  const padX = 18;
  const colW = 165;
  const leftX = x + padX;
  const rightX = x + w - padX;
  const centerX = x + w / 2;

  // Origin (left)
  drawText(ctx, "FROM  |  DEPART", leftX, y + 17, ctx.fonts.b, 6.8, MUTED, "left");
  const oCodeText = originEp.missing ? "-" : originEp.code;
  const oCode = fit(ctx, oCodeText, ctx.fonts.b, 34, colW, 18);
  drawText(ctx, oCode.text, leftX, y + 51, ctx.fonts.b, oCode.size, originEp.missing ? MUTED : NAVY, "left");
  const oTimeText = depText === "—" ? "-" : depText;
  const oTime = fit(ctx, oTimeText, ctx.fonts.b, 22, colW, 12);
  drawText(ctx, oTime.text, leftX, y + 76, ctx.fonts.b, oTime.size, depText === "—" ? MUTED : INK, "left");
  const oName = originEp.missing ? "-" : originEp.subLabel ? `${originEp.name} - ${originEp.subLabel}` : originEp.name;
  const oNameFit = fit(ctx, oName, ctx.fonts.b, 7.6, colW, 6);
  drawText(ctx, oNameFit.text, leftX, y + 91, ctx.fonts.b, oNameFit.size, MUTED, "left");

  // Destination (right)
  drawText(ctx, "TO  |  ARRIVE", rightX, y + 17, ctx.fonts.b, 6.8, MUTED, "right");
  const dCodeText = destEp.missing ? "-" : destEp.code;
  const dCode = fit(ctx, dCodeText, ctx.fonts.b, 34, colW, 18);
  drawText(ctx, dCode.text, rightX, y + 51, ctx.fonts.b, dCode.size, destEp.missing ? MUTED : NAVY, "right");
  const dTimeText = arrText === "—" ? "-" : arrText;
  const dTime = fit(ctx, dTimeText, ctx.fonts.b, 22, colW, 12);
  drawText(ctx, dTime.text, rightX, y + 76, ctx.fonts.b, dTime.size, arrText === "—" ? MUTED : INK, "right");
  const dName = destEp.missing ? "-" : destEp.subLabel ? `${destEp.name} - ${destEp.subLabel}` : destEp.name;
  const dNameFit = fit(ctx, dName, ctx.fonts.b, 7.6, colW, 6);
  drawText(ctx, dNameFit.text, rightX, y + 91, ctx.fonts.b, dNameFit.size, MUTED, "right");

  // Center track & date/duration
  const dateFit = fit(ctx, dateText.toUpperCase(), ctx.fonts.b, 9.2, 148, 6.5);
  drawText(ctx, dateFit.text, centerX, y + 36, ctx.fonts.b, dateFit.size, dateRow?.missing ? MUTED : NAVY, "center");

  const trackHalf = 62;
  const ty = y + 51;
  drawLine(ctx, centerX - trackHalf, ty, centerX + trackHalf, ty, NAVY, 1.5);
  drawRect(ctx, centerX - trackHalf - 3, ty - 3, 6, 6, { fill: WHITE, border: NAVY, borderWidth: 1.2 });
  drawLine(ctx, centerX + trackHalf - 6, ty - 4, centerX + trackHalf, ty, NAVY, 1.5);
  drawLine(ctx, centerX + trackHalf - 6, ty + 4, centerX + trackHalf, ty, NAVY, 1.5);

  if (duration) {
    drawText(ctx, duration, centerX, y + 67, ctx.fonts.b, 9.5, INK, "center");
  }
  drawText(ctx, "HARAMAIN HIGH SPEED", centerX, y + 81, ctx.fonts.b, 6.2, MUTED, "center");

  return y + h;
}

function engineLabel(engine: string) { return engine === "TEXT_LAYER" ? "teks PDF" : "OCR"; }

export async function buildHhrTicketPdf(
  view: HhrTicketView,
  images: PdfQrImage[],
  opts?: { hideFare?: boolean; customTitle?: string }
): Promise<{ bytes: Uint8Array; lossy: boolean; truncated: boolean }> {
  const hideFare = opts?.hideFare === true;
  const customTitle = (opts?.customTitle || "").trim().slice(0, 120);
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([PW, PH]);
  const fonts: Fonts = {
    r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold),
    m: await pdf.embedFont(StandardFonts.Courier), mb: await pdf.embedFont(StandardFonts.CourierBold),
  };
  const ctx: Ctx = { page, fonts, lossy: false, truncated: false };
  const row = (key: RowKey) => view.rows.find((r) => r.key === key);
  const verified = view.status === "VERIFIED";

  /* ---- header band ---- */
  drawRect(ctx, 0, 0, PW, 86, { fill: NAVY });
  const headerBrandText = (customTitle || view.issuer || "Haramain High Speed Railway").toUpperCase();
  const brand = fit(ctx, headerBrandText, fonts.b, customTitle ? 16 : 19, 330, 10);
  drawText(ctx, brand.text, M, 38, fonts.b, brand.size, WHITE);
  drawText(
    ctx,
    customTitle
      ? "HARAMAIN HIGH SPEED RAILWAY  |  E-TICKET"
      : "HARAMAIN HIGH SPEED RAILWAY  |  E-TICKET  |  SALINAN TAMPILAN TAMIMA",
    M,
    55,
    fonts.r,
    6.8,
    rgb(0.78, 0.85, 0.95)
  );
  drawText(ctx, "E-TICKET", PW - M, 34, fonts.b, 16, WHITE, "right");
  drawText(ctx, view.ticketNumber ?? "-", PW - M, 52, fonts.mb, 10, WHITE, "right");
  drawText(ctx, customTitle ? `REF: ${view.bookingCode ?? view.id}` : `TAMIMA-HHR-${view.id}`, PW - M, 68, fonts.r, 7, rgb(0.78, 0.85, 0.95), "right");

  /* ---- status strip ---- */
  const chip = verified ? "VERIFIED" : view.status === "ARCHIVED" ? "ARCHIVED" : "REVIEW REQUIRED";
  const chipW = fonts.b.widthOfTextAtSize(chip, 8.5) + 16;
  const messageW = CW - chipW - 26;
  const messageLines = verified
    ? wrap(ctx, "Booking Code dan Nomor Tiket dikuatkan oleh QR asli atau data booking independen.", fonts.r, 7.5, messageW)
    : (() => {
        const reasons = view.issues.blocking.map((i) => `- ${i.message}`);
        const lines = reasons.flatMap((reason) => wrap(ctx, reason, fonts.r, 7.5, messageW));
        const capped = lines.slice(0, 6);
        if (lines.length > capped.length) capped.push(`... dan ${lines.length - capped.length} baris lain (lihat tampilan layar).`);
        return capped.length ? capped : [view.status === "ARCHIVED" ? "Tiket berada dalam arsip Tamima." : "Perlu ditinjau sebelum dipakai."];
      })();
  const stripY = 96;
  const stripH = Math.max(28, 14 + messageLines.length * 9.6);
  drawRect(ctx, 0, stripY, PW, stripH, { fill: verified ? rgb(0.91, 0.97, 0.93) : rgb(1, 0.96, 0.9) });
  drawRect(ctx, M, stripY + 7, chipW, 15, { fill: verified ? rgb(0.09, 0.51, 0.36) : rgb(0.71, 0.45, 0.14) });
  drawText(ctx, chip, M + chipW / 2, stripY + 17.5, fonts.b, 8.5, WHITE, "center");
  messageLines.forEach((line, i) => drawText(ctx, line, M + chipW + 12, stripY + 16 + i * 9.6, fonts.r, 7.5, verified ? rgb(0.09, 0.4, 0.3) : rgb(0.5, 0.3, 0.05)));

  /* ---- arm's-length route & schedule hero band ---- */
  const heroBottom = drawRouteHeroBand(ctx, view, row("date"), row("departure"), row("arrival"), M, stripY + stripH + 14, CW);

  /* ---- body: details (left) + original QR (right) ---- */
  const bodyY = heroBottom + 16;
  const LW = 318;
  const RX = M + LW + 16;
  const RW = PW - M - RX;
  let y = bodyY;
  const rule = (at: number) => drawLine(ctx, M, at, M + LW, at);

  cell(ctx, row("bookingCode"), M, y, LW, { size: 17, mono: true }); y += 40; rule(y - 4);
  cell(ctx, row("ticketNumber"), M, y, LW, { size: 13.5, mono: true }); y += 36; rule(y - 4);
  cell(ctx, row("passenger"), M, y, LW, { size: 13 }); y += 36; rule(y - 4);
  cell(ctx, row("passport"), M, y, 190, { size: 11.5, mono: true }); cell(ctx, row("class"), M + 190, y, LW - 190, { size: 11.5 }); y += 40;
  const third = LW / 3;
  drawRect(ctx, M, y, LW, 44, { fill: HERO_BG, border: LINE, borderWidth: 0.8 });
  cell(ctx, row("train"), M + 10, y + 7, third - 10, { size: 14, mono: true });
  cell(ctx, row("coach"), M + third + 8, y + 7, third - 8, { size: 14, mono: true });
  cell(ctx, row("seat"), M + third * 2 + 8, y + 7, third - 12, { size: 14, mono: true });
  y += 44;
  const leftBottom = y;

  // QR card: deduplicate identical QRs so only 1 QR is printed when a file has duplicates
  const byId = new Map<number, PdfQrImage>();
  for (const img of images) byId.set(img.asset.id, img);
  const uniqueImages = deduplicateQrAssets(images.map((img) => img.asset))
    .map((asset) => byId.get(asset.id))
    .filter((entry): entry is PdfQrImage => Boolean(entry));
  const shown = uniqueImages.slice(0, MAX_QR_IN_PDF);
  const [primary, ...extras] = shown;
  const S = Math.min(156, RW - 24);
  const captionLines = wrap(ctx, "Gambar QR asli dari dokumen sumber. Tidak dibuat ulang dan tidak diubah.", fonts.r, 6.5, RW - 20);
  let cardH = 24 + S + 14 + captionLines.length * 8 + 10 + 9 + 9 + 12;
  if (extras.length) cardH += 8 + 46 + 10;
  if (!primary) cardH = 24 + S + 14 + 40;
  drawRect(ctx, RX, bodyY - 4, RW, cardH, { border: LINE, borderWidth: 1 });
  drawText(ctx, "QR ASLI HHR", RX + RW / 2, bodyY + 10, fonts.b, 8, NAVY, "center");
  const qrTop = bodyY + 20;
  let cy = qrTop;
  if (primary) {
    const embedded: PDFImage = await pdf.embedPng(primary.bytes);
    const qx = RX + (RW - S) / 2;
    drawRect(ctx, qx - 4, qrTop - 4, S + 8, S + 8, { fill: WHITE, border: LINE, borderWidth: 0.6 });
    drawImageContained(page, embedded, qx, qrTop, S, S);
    cy = qrTop + S + 16;
    captionLines.forEach((line, i) => drawText(ctx, line, RX + RW / 2, cy + i * 8, fonts.r, 6.5, MUTED, "center"));
    cy += captionLines.length * 8 + 4;
    drawText(ctx, `sha256 ${(primary.asset.imageChecksum ?? "").slice(0, 16)}...`, RX + RW / 2, cy, fonts.m, 6.2, MUTED, "center");
    cy += 9;
    const src = fit(ctx, `${view.source.fileName ?? `dokumen #${view.source.documentId}`} - hal. ${view.source.page}`, fonts.r, 6.5, RW - 16, 5);
    drawText(ctx, src.text, RX + RW / 2, cy, fonts.r, src.size, MUTED, "center");
    cy += 9;
    const match = fit(ctx, QR_MATCH_LABEL[primary.asset.match], fonts.b, 6.3, RW - 16, 5);
    drawText(ctx, match.text, RX + RW / 2, cy, fonts.b, match.size, primary.asset.match === "PAGE" ? MUTED : rgb(0.09, 0.45, 0.33), "center");
    cy += 8;
    if (extras.length) {
      cy += 6;
      const small = 46;
      const gap = 8;
      const total = extras.length * small + (extras.length - 1) * gap;
      let ex = RX + (RW - total) / 2;
      for (const extra of extras) {
        const img = await pdf.embedPng(extra.bytes);
        drawRect(ctx, ex - 1, cy - 1, small + 2, small + 2, { fill: WHITE, border: LINE, borderWidth: 0.4 });
        drawImageContained(page, img, ex, cy, small, small);
        drawText(ctx, extra.asset.match === "PAGE" ? "hal. saja" : "tertaut", ex + small / 2, cy + small + 7, fonts.r, 5.5, MUTED, "center");
        ex += small + gap;
      }
    }
  } else {
    drawRect(ctx, RX + 12, qrTop, RW - 24, S, { border: MUTED, borderWidth: 0.8, dash: [3, 3] });
    const message = view.qr.state === "NOT_EXTRACTED" ? "QR belum diekstrak untuk halaman ini" : "Tidak ada QR pada dokumen sumber";
    wrap(ctx, message, fonts.b, 8, RW - 48).forEach((line, i, all) => drawText(ctx, line, RX + RW / 2, qrTop + S / 2 - ((all.length - 1) * 11) / 2 + i * 11, fonts.b, 8, MUTED, "center"));
    wrap(ctx, "Tamima tidak membuat QR pengganti.", fonts.r, 6.8, RW - 40).forEach((line, i) => drawText(ctx, line, RX + RW / 2, qrTop + S / 2 + 24 + i * 9, fonts.r, 6.8, MUTED, "center"));
  }
  const rightBottom = bodyY - 4 + cardH;

  /* ---- fare ---- */
  const fareY = Math.max(leftBottom, rightBottom) + 16;
  if (!hideFare) {
    const fw = CW / 3;
    drawRect(ctx, M, fareY, CW, 46, { border: LINE, borderWidth: 1 });
    drawRect(ctx, M + fw * 2, fareY, fw, 46, { fill: NAVY });
    const fare = (key: RowKey, i: number, highlight: boolean) => {
      const r = row(key);
      const x = M + fw * i + 12;
      drawText(ctx, (r?.label ?? key).toUpperCase(), x, fareY + 14, fonts.b, 6.5, highlight ? rgb(0.78, 0.85, 0.95) : MUTED);
      const f = fit(ctx, r?.display ?? "—", fonts.b, 14, fw - 24, 8);
      drawText(ctx, f.text, x, fareY + 34, fonts.b, f.size, highlight ? WHITE : r?.missing ? MUTED : INK);
    };
    fare("price", 0, false); fare("vat", 1, false); fare("total", 2, true);
  }

  /* ---- source line ---- */
  const sourceY = hideFare ? fareY + 14 : fareY + 46 + 14;
  const sourceLine = `Sumber data: ${view.source.fileName ?? `dokumen #${view.source.documentId}`} - halaman ${view.source.page}/${view.source.pagesTotal} - dibaca dengan ${engineLabel(view.source.ocrEngine)}${view.source.ocrMeanConfidence !== null ? ` (rata-rata ${view.source.ocrMeanConfidence}%)` : ""}`;
  const sl = fit(ctx, sourceLine, fonts.r, 7, CW, 5.5);
  drawText(ctx, sl.text, M, sourceY, fonts.r, sl.size, MUTED);
  if (images.length > MAX_QR_IN_PDF) drawText(ctx, `${images.length - MAX_QR_IN_PDF} QR lain pada halaman ini tidak ditampilkan di PDF (lihat tampilan layar).`, M, sourceY + 11, fonts.r, 6.8, MUTED);

  /* ---- footer (drawn last so a "lossy" note can be included) ---- */
  const notes: string[] = [
    "Dokumen ini adalah salinan tampilan (presentation copy) yang dibuat Tamima dari tiket HHR. Data ditampilkan sebagaimana terbaca dari dokumen sumber; dokumen sumber tidak diubah.",
    "QR pada dokumen ini adalah gambar QR asli dari dokumen sumber (tidak dibuat ulang, isinya tidak diubah). Validitas perjalanan mengikuti tiket HHR asli.",
  ];
  if (!verified) notes.push("STATUS: PERLU REVIEW - jangan dianggap terverifikasi sebelum alasan di bagian atas diselesaikan.");
  const generated = view.generatedAt.replace("T", " ").slice(0, 16);
  const probe = notes.flatMap((n) => wrap(ctx, n, fonts.r, 6.8, CW));
  const lossyNote = ctx.lossy ? wrap(ctx, "Catatan: sebagian karakter non-Latin tidak dapat ditampilkan pada PDF ini dan diganti '?'. Lihat tampilan layar untuk teks lengkap.", fonts.b, 6.8, CW) : [];
  const truncNote = ctx.truncated ? wrap(ctx, "Catatan: sebagian nilai terlalu panjang dan dipotong (...) pada PDF ini. Lihat tampilan layar untuk nilai lengkap.", fonts.b, 6.8, CW) : [];
  const footerLines = [...probe, ...lossyNote, ...truncNote];
  const footerTop = PH - M - 22 - footerLines.length * 8.6;
  drawLine(ctx, M, footerTop - 8, PW - M, footerTop - 8, LINE, 0.8);
  footerLines.forEach((line, i) => drawText(ctx, line, M, footerTop + i * 8.6 + 2, i >= probe.length ? fonts.b : fonts.r, 6.8, i >= probe.length ? rgb(0.6, 0.3, 0.05) : MUTED));
  drawText(ctx, `Dibuat ${generated} UTC - TAMIMA-HHR-${view.id} - Halaman 1/1`, PW - M, PH - M + 2, fonts.r, 6.5, MUTED, "right");

  pdf.setTitle(customTitle ? `${customTitle} - ${view.ticketNumber ?? view.id}` : `Tamima HHR Ticket ${view.ticketNumber ?? view.id}`);
  pdf.setSubject(
    pdfSafe(
      fonts.r,
      `HHR ticket ${view.bookingCode ?? ""} - ${view.issuer || "Haramain High Speed Railway"} - presentation copy (original QR embedded unchanged)`
    ).text.trim()
  );
  pdf.setAuthor("TAMIMA Business Operations");
  pdf.setCreator("TAMIMA Business Operations");
  pdf.setProducer("TAMIMA HHR Ticket View");
  pdf.setCreationDate(new Date(view.generatedAt));
  return { bytes: await pdf.save(), lossy: ctx.lossy, truncated: ctx.truncated };
}
