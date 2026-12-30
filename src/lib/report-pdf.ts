"use client";

import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";
import {
  getMarginMetrics,
  getPaperDimensionsMm,
  type MarginPreset,
  type PaperSize,
  type ResolvedPrintOrientation,
} from "@/lib/print-layout";

export interface ExportElementToPdfOptions {
  element: HTMLElement;
  filename: string;
  paperSize: PaperSize;
  orientation: ResolvedPrintOrientation;
  marginPreset: MarginPreset;
  printScale?: number;
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
}

export const DEFAULT_PDF_AUTHOR = "TAMIMA Business Operations";

export function resolvePdfMetadata(opts: {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  fallbackTitle?: string;
}) {
  const title =
    String(opts.title || "").trim() ||
    String(opts.fallbackTitle || "").trim() ||
    "TAMIMA Operational Report";
  const author = String(opts.author || "").trim() || DEFAULT_PDF_AUTHOR;
  const subject =
    String(opts.subject || "").trim() ||
    `${title} — ${DEFAULT_PDF_AUTHOR}`;
  const creator = DEFAULT_PDF_AUTHOR;
  const keywords =
    String(opts.keywords || "").trim() ||
    "TAMIMA Business Operations, Umrah, Hajj, Operations Report";
  return { title, author, subject, creator, keywords };
}

const CSS_PX_PER_MM = 96 / 25.4;

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

async function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map(async (img) => {
      img.loading = "eager";
      img.decoding = "sync";
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
          window.setTimeout(done, 2500);
        });
      }
      if (typeof img.decode === "function") {
        await img.decode().catch(() => {});
      }
    })
  );
}

function collectAvoidBreakIntervals(root: HTMLElement): Array<{ top: number; bottom: number }> {
  const rootRect = root.getBoundingClientRect();
  const candidates = root.querySelectorAll<HTMLElement>(
    "tr, .print-avoid-break, .pnl-kpi-grid, .pnl-kpi-card, .pnl-breakdown-head, .statement-info, .report-head"
  );
  const intervals: Array<{ top: number; bottom: number }> = [];
  candidates.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.height <= 0) return;
    const top = r.top - rootRect.top;
    const bottom = r.bottom - rootRect.top;
    if (bottom > top) {
      intervals.push({ top, bottom });
    }
  });
  return intervals;
}

export function computePageSlices(
  totalHeight: number,
  pageHeight: number,
  avoidIntervals: Array<{ top: number; bottom: number }>
): Array<{ start: number; end: number }> {
  if (totalHeight <= 0 || pageHeight <= 0) {
    return [{ start: 0, end: Math.max(1, totalHeight) }];
  }

  const slices: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  let guard = 0;

  while (cursor < totalHeight - 1 && guard < 120) {
    guard += 1;
    let nextCut = cursor + pageHeight;
    if (nextCut >= totalHeight - 4) {
      slices.push({ start: cursor, end: totalHeight });
      break;
    }

    // Avoid slicing mid-row or mid-card when the straddling block fits within a single page
    let adjustedCut = nextCut;
    const minCut = cursor + pageHeight * 0.25;
    for (const block of avoidIntervals) {
      const blockHeight = block.bottom - block.top;
      if (blockHeight > pageHeight * 0.85) continue;
      if (block.top < nextCut && block.bottom > nextCut) {
        const candidateCut = Math.floor(block.top) - 2;
        if (candidateCut >= minCut && candidateCut < adjustedCut) {
          adjustedCut = candidateCut;
        }
      }
    }

    if (adjustedCut <= cursor + 24) {
      adjustedCut = nextCut;
    }

    slices.push({ start: cursor, end: adjustedCut });
    cursor = adjustedCut;
  }

  if (!slices.length) {
    slices.push({ start: 0, end: totalHeight });
  }
  return slices;
}

export async function exportElementToPdf({
  element,
  filename,
  paperSize,
  orientation,
  marginPreset,
  printScale = 1,
  title,
  author,
  subject,
  keywords,
}: ExportElementToPdfOptions): Promise<string> {
  if (typeof document === "undefined" || typeof window === "undefined") {
    throw new Error("PDF export hanya tersedia di browser.");
  }

  const dims = getPaperDimensionsMm(paperSize, orientation);
  const margins = getMarginMetrics(marginPreset);

  const printableWidthMm = Math.max(80, dims.widthMm - margins.horizontalMm);
  const printableHeightMm = Math.max(80, dims.heightMm - margins.verticalMm);
  const marginLeftMm = margins.horizontalMm / 2;
  const marginTopMm = margins.verticalMm / 2;

  const safeScale = Math.max(0.55, Math.min(1, Number(printScale) || 1));
  const printableWidthPx = printableWidthMm * CSS_PX_PER_MM;
  const renderWidthPx = Math.round(printableWidthPx / safeScale);
  const domPageHeightPx = (printableHeightMm / printableWidthMm) * renderWidthPx;

  const stagingHost = document.createElement("div");
  stagingHost.setAttribute("aria-hidden", "true");
  stagingHost.style.position = "fixed";
  stagingHost.style.left = "-12000px";
  stagingHost.style.top = "0";
  stagingHost.style.width = `${renderWidthPx}px`;
  stagingHost.style.backgroundColor = "#ffffff";
  stagingHost.style.zIndex = "-1";
  stagingHost.style.pointerEvents = "none";
  if (orientation === "landscape") {
    stagingHost.classList.add("print-landscape");
  }

  const clone = element.cloneNode(true) as HTMLElement;
  clone.classList.add(
    "tamima-pdf-export-root",
    "tamima-measure-print",
    "print-paper-target",
    "print-paper-a4"
  );
  clone.style.zoom = "1";
  clone.style.width = `${renderWidthPx}px`;
  clone.style.minWidth = `${renderWidthPx}px`;
  clone.style.maxWidth = `${renderWidthPx}px`;
  clone.style.border = "0";
  clone.style.boxShadow = "none";
  clone.style.margin = "0";
  clone.style.padding = "0";
  clone.style.backgroundColor = "#ffffff";
  clone.style.overflow = "visible";

  // Remove screen-only elements matching @media print
  clone.querySelectorAll(".hhr-no-print, .hhr-screen-only").forEach((node) => {
    node.remove();
  });

  stagingHost.appendChild(clone);
  document.body.appendChild(stagingHost);

  try {
    await waitForImages(clone);
    await nextAnimationFrame();
    await nextAnimationFrame();

    const totalDomHeight = Math.max(1, clone.scrollHeight);
    const avoidIntervals = collectAvoidBreakIntervals(clone);
    const domSlices = computePageSlices(totalDomHeight, domPageHeightPx, avoidIntervals);

    const canvas = await html2canvas(clone, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: "#ffffff",
      logging: false,
      width: renderWidthPx,
      height: totalDomHeight,
      windowWidth: renderWidthPx,
      windowHeight: totalDomHeight,
    });

    const canvasScale = canvas.width / renderWidthPx;
    const pdfFormat =
      paperSize === "LETTER" ? "letter" : paperSize === "LEGAL" ? "legal" : "a4";

    const safeFilename = normalizePdfFilename(filename);
    const meta = resolvePdfMetadata({
      title,
      author,
      subject,
      keywords,
      fallbackTitle: safeFilename.replace(/\.pdf$/i, ""),
    });

    const pdf = new jsPDF({
      orientation,
      unit: "mm",
      format: pdfFormat,
      compress: true,
    });
    pdf.setProperties({
      title: meta.title,
      author: meta.author,
      subject: meta.subject,
      creator: meta.creator,
      keywords: meta.keywords,
    });

    for (let i = 0; i < domSlices.length; i += 1) {
      const slice = domSlices[i];
      const srcY = Math.max(0, Math.floor(slice.start * canvasScale));
      const remainingCanvasHeight = Math.max(0, canvas.height - srcY);
      const srcH = Math.min(
        remainingCanvasHeight,
        Math.max(1, Math.ceil((slice.end - slice.start) * canvasScale))
      );
      if (srcH <= 0) continue;

      if (i > 0) {
        pdf.addPage(pdfFormat, orientation);
      }

      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = canvas.width;
      pageCanvas.height = srcH;
      const ctx = pageCanvas.getContext("2d");
      if (!ctx) {
        throw new Error("Gagal membuat konteks kanvas halaman PDF.");
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        srcY,
        canvas.width,
        srcH,
        0,
        0,
        canvas.width,
        srcH
      );

      const sliceHeightMm = Math.min(
        printableHeightMm,
        (srcH / canvas.width) * printableWidthMm
      );
      const imgData = pageCanvas.toDataURL("image/png");
      pdf.addImage(
        imgData,
        "PNG",
        marginLeftMm,
        marginTopMm,
        printableWidthMm,
        sliceHeightMm,
        undefined,
        "FAST"
      );
    }

    pdf.save(safeFilename);
    return safeFilename;
  } finally {
    stagingHost.remove();
  }
}

export function normalizePdfFilename(filename: string): string {
  const cleanBase =
    filename.trim().replace(/[\\/:*?"<>|]+/g, "-") || "TAMIMA-Report";
  return cleanBase.toLowerCase().endsWith(".pdf") ? cleanBase : `${cleanBase}.pdf`;
}
