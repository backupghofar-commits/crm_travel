import { jsPDF } from "jspdf";
import type { BoardingPassData, RoutePassMetaCell } from "@/components/mobile-boarding-pass";

/* ==========================================================================
   MOBILE BOARDING PASS DOWNLOADER (PNG + PDF)
   --------------------------------------------------------------------------
   - Pure HTML5 Canvas 2D renderer (no html2canvas / CORS taint issues).
   - High-contrast 2x resolution card (792 x 1260 px) suitable for mobile
     wallets, WhatsApp sharing, offline screenshots, and A6/portrait printing.
   - Always draws the exact supplied QR image URL verbatim (preserves stored
     original HHR QR codes unchanged; uses generated ISO QR for other routes).
   ========================================================================== */

const CARD_W = 792;
const CANVAS_PAD = 36;
const TOTAL_W = CARD_W + CANVAS_PAD * 2;
const TOTAL_H = 1260;

export function sanitizePassFilename(pass: BoardingPassData): string {
  const code = String(pass.flightCode || pass.pnr || "PASS")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const route =
    pass.routeStops && pass.routeStops.length > 2
      ? pass.routeStops.join("-")
      : `${pass.originCode || "ORG"}-${pass.destinationCode || "DST"}`;
  const cleanRoute = route
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `boarding-pass-${code}-${cleanRoute}`.toLowerCase();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const s = String(text || "").trim();
  if (!s) return "";
  if (ctx.measureText(s).width <= maxWidth) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${s.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, Math.max(1, lo))}…`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat gambar QR code untuk diunduh."));
    img.src = src;
  });
}

function triggerDownload(dataUrlOrBlobUrl: string, filename: string, revokeAfter = false) {
  const a = document.createElement("a");
  a.href = dataUrlOrBlobUrl;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (revokeAfter) {
    setTimeout(() => URL.revokeObjectURL(dataUrlOrBlobUrl), 2500);
  }
}

export async function renderBoardingPassCanvas(
  pass: BoardingPassData,
  qrUrl: string,
  metaCells: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell]
): Promise<HTMLCanvasElement> {
  if (!qrUrl) {
    throw new Error("QR code belum siap. Tunggu sebentar lalu coba unduh kembali.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = TOTAL_W;
  canvas.height = TOTAL_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak didukung pada browser ini.");

  const fontSans = `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const fontMono = `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace`;

  // Neutral background frame
  ctx.fillStyle = "#f4f4f5";
  ctx.fillRect(0, 0, TOTAL_W, TOTAL_H);

  const cardX = CANVAS_PAD;
  const cardY = CANVAS_PAD;
  const cardH = TOTAL_H - CANVAS_PAD * 2;
  const cardR = 40;

  // Card subtle shadow + white surface
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.14)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  drawRoundedRect(ctx, cardX, cardY, CARD_W, cardH, cardR);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  // Clip card shape for clean edge sections
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, CARD_W, cardH, cardR);
  ctx.clip();

  // Bottom QR half tint
  const perfY = cardY + 516;
  ctx.fillStyle = "#fafafa";
  ctx.fillRect(cardX, perfY, CARD_W, cardH - (perfY - cardY));

  const padX = 52;
  const leftX = cardX + padX;
  const rightX = cardX + CARD_W - padX;
  const contentW = CARD_W - padX * 2;

  // 1. Top meta line: flight code · airline | date
  const topY = cardY + 62;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `800 21px ${fontSans}`;
  ctx.fillStyle = "#0a0a0a";
  const codeText = String(pass.flightCode || "").toUpperCase();
  ctx.fillText(codeText, leftX, topY);
  const codeW = ctx.measureText(codeText).width;
  ctx.font = `600 20px ${fontSans}`;
  ctx.fillStyle = "#737373";
  ctx.fillText(
    truncateText(ctx, ` · ${String(pass.airline || "").toUpperCase()}`, contentW - codeW - 220),
    leftX + codeW,
    topY
  );

  ctx.textAlign = "right";
  ctx.font = `700 18px ${fontSans}`;
  ctx.fillStyle = "#737373";
  ctx.fillText(String(pass.dateLabel || "").toUpperCase(), rightX, topY);

  // 2. Oversized Route Hero
  const isMultiStop = Boolean(pass.routeStops && pass.routeStops.length > 2);
  if (isMultiStop) {
    const stops = pass.routeStops!;
    ctx.textAlign = "center";
    ctx.font = `900 ${stops.length > 4 ? 46 : 56}px ${fontSans}`;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillText(
      truncateText(ctx, stops.join(" → "), contentW),
      cardX + CARD_W / 2,
      cardY + 158
    );

    ctx.font = `600 22px ${fontSans}`;
    ctx.fillStyle = "#525252";
    ctx.textAlign = "left";
    ctx.fillText(`Start ${pass.departureTime}`, leftX, cardY + 216);
    ctx.textAlign = "center";
    ctx.font = `700 18px ${fontSans}`;
    ctx.fillStyle = "#a3a3a3";
    ctx.fillText(String(pass.durationLabel || `${stops.length} stops`).toUpperCase(), cardX + CARD_W / 2, cardY + 216);
    ctx.textAlign = "right";
    ctx.font = `600 22px ${fontSans}`;
    ctx.fillStyle = "#525252";
    ctx.fillText(pass.arrivalTime && pass.arrivalTime !== "—" ? `End ${pass.arrivalTime}` : "Round Trip", rightX, cardY + 216);
  } else {
    // Origin
    ctx.textAlign = "left";
    ctx.font = `900 94px ${fontSans}`;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillText(String(pass.originCode || "—").toUpperCase(), leftX, cardY + 146);

    ctx.font = `600 23px ${fontSans}`;
    ctx.fillStyle = "#525252";
    ctx.fillText(truncateText(ctx, pass.originAirport || pass.originCity || "", 260), leftX, cardY + 210);

    ctx.font = `800 28px ${fontSans}`;
    ctx.fillStyle = "#171717";
    ctx.fillText(String(pass.departureTime || "—"), leftX, cardY + 248);

    // Arrow + duration center
    const midX = cardX + CARD_W / 2;
    ctx.strokeStyle = "#a3a3a3";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(midX - 34, cardY + 142);
    ctx.lineTo(midX + 34, cardY + 142);
    ctx.moveTo(midX + 16, cardY + 124);
    ctx.lineTo(midX + 34, cardY + 142);
    ctx.lineTo(midX + 16, cardY + 160);
    ctx.stroke();

    if (pass.durationLabel) {
      ctx.textAlign = "center";
      ctx.font = `700 18px ${fontSans}`;
      ctx.fillStyle = "#a3a3a3";
      ctx.fillText(String(pass.durationLabel).toUpperCase(), midX, cardY + 186);
    }

    // Destination
    ctx.textAlign = "right";
    ctx.font = `900 94px ${fontSans}`;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillText(String(pass.destinationCode || "—").toUpperCase(), rightX, cardY + 146);

    ctx.font = `600 23px ${fontSans}`;
    ctx.fillStyle = "#525252";
    ctx.fillText(truncateText(ctx, pass.destinationAirport || pass.destinationCity || "", 260), rightX, cardY + 210);

    ctx.font = `800 28px ${fontSans}`;
    ctx.fillStyle = "#171717";
    ctx.fillText(String(pass.arrivalTime || "—"), rightX, cardY + 248);
  }

  // 3. Status bar
  const statusY = cardY + 286;
  const statusH = 82;
  drawRoundedRect(ctx, leftX, statusY, contentW, statusH, 20);
  ctx.fillStyle = "#fafafa";
  ctx.fill();
  ctx.strokeStyle = "#e5e5e5";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand accent dot (#1d4ed8)
  ctx.beginPath();
  ctx.arc(leftX + 30, statusY + statusH / 2, 9, 0, Math.PI * 2);
  ctx.fillStyle = "#1d4ed8";
  ctx.fill();

  const flapLabel = pass.flapLabel ?? metaCells[0].label;
  const statusLabel =
    pass.status === "GATE_CHANGED"
      ? `${flapLabel} Changed`
      : pass.status === "BOARDING"
      ? "Boarding Now"
      : pass.status === "CONFIRMED"
      ? "Confirmed"
      : pass.status === "REVIEW"
      ? "Review Required"
      : "On Time";

  ctx.textAlign = "left";
  ctx.font = `800 20px ${fontSans}`;
  ctx.fillStyle = "#0a0a0a";
  ctx.fillText(statusLabel.toUpperCase(), leftX + 54, statusY + 29);

  ctx.font = `500 19px ${fontSans}`;
  ctx.fillStyle = "#525252";
  ctx.fillText(truncateText(ctx, pass.statusNote || "", contentW - 180), leftX + 54, statusY + 56);

  ctx.textAlign = "right";
  ctx.font = `700 18px ${fontSans}`;
  ctx.fillStyle = "#737373";
  ctx.fillText(pass.updatedAt || "", rightX - 24, statusY + statusH / 2);

  // 4. Single-row 4-column metadata strip
  const metaTop = cardY + 392;
  const metaH = 124;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(cardX, metaTop, CARD_W, metaH);
  ctx.strokeStyle = "#e5e5e5";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX, metaTop);
  ctx.lineTo(cardX + CARD_W, metaTop);
  ctx.moveTo(cardX, perfY);
  ctx.lineTo(cardX + CARD_W, perfY);
  ctx.stroke();

  const colW = CARD_W / 4;
  metaCells.forEach((cell, idx) => {
    const cx = cardX + colW * idx + colW / 2;
    if (idx > 0) {
      ctx.strokeStyle = "#e5e5e5";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cardX + colW * idx, metaTop + 20);
      ctx.lineTo(cardX + colW * idx, perfY - 20);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.font = `700 17px ${fontSans}`;
    ctx.fillStyle = "#737373";
    ctx.fillText(String(cell.label || "").toUpperCase(), cx, metaTop + 34);

    if (cell.flap) {
      // Split-flap tile pill
      const valStr = String(cell.value || "—").toUpperCase();
      const tileW = Math.min(colW - 28, Math.max(92, valStr.length * 32 + 26));
      const tileH = 54;
      const tileX = cx - tileW / 2;
      const tileY = metaTop + 54;
      drawRoundedRect(ctx, tileX, tileY, tileW, tileH, 10);
      ctx.fillStyle = "#111827";
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.65)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tileX, tileY + tileH / 2);
      ctx.lineTo(tileX + tileW, tileY + tileH / 2);
      ctx.stroke();
      ctx.font = `900 ${valStr.length > 4 ? 26 : 32}px ${fontMono}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(truncateText(ctx, valStr, tileW - 14), cx, tileY + tileH / 2 + 1);
    } else {
      ctx.font = `900 34px ${fontSans}`;
      ctx.fillStyle = "#0a0a0a";
      ctx.fillText(truncateText(ctx, String(cell.value || "—"), colW - 22), cx, metaTop + 81);
    }
  });

  // 5. Perforated dashed divider
  ctx.save();
  ctx.strokeStyle = "#d4d4d4";
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(cardX + 36, perfY);
  ctx.lineTo(cardX + CARD_W - 36, perfY);
  ctx.stroke();
  ctx.restore();

  // 6. Passenger / Lead & Ref · Seq
  const paxTop = perfY + 48;
  ctx.textAlign = "left";
  ctx.font = `700 17px ${fontSans}`;
  ctx.fillStyle = "#737373";
  const mode = pass.mode ?? "airline";
  ctx.fillText(mode === "vehicle" || mode === "route" ? "LEAD / GROUP" : "PASSENGER", leftX, paxTop);
  ctx.font = `900 28px ${fontSans}`;
  ctx.fillStyle = "#0a0a0a";
  ctx.fillText(truncateText(ctx, String(pass.passengerName || "GUEST").toUpperCase(), contentW - 240), leftX, paxTop + 34);

  ctx.textAlign = "right";
  ctx.font = `700 17px ${fontSans}`;
  ctx.fillStyle = "#737373";
  ctx.fillText("REF · SEQ", rightX, paxTop);
  ctx.font = `800 24px ${fontMono}`;
  ctx.fillStyle = "#171717";
  ctx.fillText(`${pass.pnr || "—"} · ${pass.sequence || "—"}`, rightX, paxTop + 34);

  // 7. Scannable QR card
  const qrBoxSize = 448;
  const qrBoxX = cardX + (CARD_W - qrBoxSize) / 2;
  const qrBoxY = perfY + 124;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 28);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#d4d4d4";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const img = await loadImage(qrUrl);
  const qrPad = 24;
  const drawSize = qrBoxSize - qrPad * 2;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, qrBoxX + qrPad, qrBoxY + qrPad, drawSize, drawSize);
  ctx.imageSmoothingEnabled = true;

  // 8. Footer note
  const footY = cardY + cardH - 44;
  ctx.textAlign = "center";
  ctx.font = `600 18px ${fontSans}`;
  ctx.fillStyle = "#737373";
  ctx.fillText(
    truncateText(
      ctx,
      pass.footerNote ?? `${pass.cabin} · ${pass.terminal ? `Terminal ${pass.terminal} · ` : ""}Saved offline`,
      contentW
    ),
    cardX + CARD_W / 2,
    footY
  );

  ctx.restore();

  // Outer card border + perforation side notches
  drawRoundedRect(ctx, cardX, cardY, CARD_W, cardH, cardR);
  ctx.strokeStyle = "#e5e5e5";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  for (const notchX of [cardX, cardX + CARD_W]) {
    ctx.beginPath();
    ctx.arc(notchX, perfY, 18, 0, Math.PI * 2);
    ctx.fillStyle = "#f4f4f5";
    ctx.fill();
    ctx.strokeStyle = "#e5e5e5";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  return canvas;
}

export async function downloadBoardingPassPng(
  pass: BoardingPassData,
  qrUrl: string,
  metaCells: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell]
): Promise<string> {
  const canvas = await renderBoardingPassCanvas(pass, qrUrl, metaCells);
  const filename = `${sanitizePassFilename(pass)}.png`;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Gagal membuat file PNG."))), "image/png");
  });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename, true);
  return filename;
}

export async function downloadBoardingPassPdf(
  pass: BoardingPassData,
  qrUrl: string,
  metaCells: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell]
): Promise<string> {
  const canvas = await renderBoardingPassCanvas(pass, qrUrl, metaCells);
  const dataUrl = canvas.toDataURL("image/png", 1.0);
  const filename = `${sanitizePassFilename(pass)}.pdf`;

  // Portrait boarding pass size (mm) preserving exact canvas aspect ratio
  const pageW = 105;
  const pageH = Math.round((pageW * TOTAL_H) / TOTAL_W);
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [pageW, pageH],
    compress: true,
  });
  pdf.addImage(dataUrl, "PNG", 0, 0, pageW, pageH, undefined, "FAST");
  pdf.save(filename);
  return filename;
}
