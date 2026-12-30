"use client";

export type PrintOrientationMode = "auto" | "portrait" | "landscape";
export type ResolvedPrintOrientation = "portrait" | "landscape";
export type PaperSize = "A4" | "LETTER" | "LEGAL";
export type MarginPreset = "minimal" | "compact" | "standard";

export interface PrintExportSettings {
  paperSize: PaperSize;
  orientationMode: PrintOrientationMode;
  marginPreset: MarginPreset;
  scaleMode: "auto" | "manual";
  manualScalePct: number; // 55..100
}

export const DEFAULT_PRINT_SETTINGS: PrintExportSettings = {
  paperSize: "A4",
  orientationMode: "auto",
  marginPreset: "minimal",
  scaleMode: "auto",
  manualScalePct: 100,
};

// Safe printable widths for A4 with 4mm 5mm margins at 96dpi (exported for compatibility)
export const A4_PORTRAIT_MAX_CONTENT_WIDTH_PX = 735;
export const A4_LANDSCAPE_MAX_CONTENT_WIDTH_PX = 1055;

const DYNAMIC_PRINT_STYLE_ID = "tamima-dynamic-print-page-style";

export function getPaperDimensionsMm(
  paperSize: PaperSize = "A4",
  orientation: ResolvedPrintOrientation = "portrait"
): { widthMm: number; heightMm: number; cssName: string; label: string } {
  const base =
    paperSize === "LETTER"
      ? { w: 215.9, h: 279.4, cssName: "letter", label: "Letter (216 × 279 mm)" }
      : paperSize === "LEGAL"
      ? { w: 215.9, h: 355.6, cssName: "legal", label: "Legal (216 × 356 mm)" }
      : { w: 210, h: 297, cssName: "A4", label: "A4 (210 × 297 mm)" };

  return orientation === "landscape"
    ? { widthMm: base.h, heightMm: base.w, cssName: base.cssName, label: base.label }
    : { widthMm: base.w, heightMm: base.h, cssName: base.cssName, label: base.label };
}

export function getMarginMetrics(marginPreset: MarginPreset = "minimal"): {
  css: string;
  horizontalMm: number;
  verticalMm: number;
  label: string;
} {
  if (marginPreset === "standard") {
    return { css: "12mm 14mm", horizontalMm: 28, verticalMm: 24, label: "Standard (12 × 14 mm)" };
  }
  if (marginPreset === "compact") {
    return { css: "8mm 9mm", horizontalMm: 18, verticalMm: 16, label: "Compact (8 × 9 mm)" };
  }
  return { css: "4mm 5mm", horizontalMm: 10, verticalMm: 8, label: "Minimal (4 × 5 mm)" };
}

export function getPrintableMaxWidthPx(
  paperSize: PaperSize = "A4",
  orientation: ResolvedPrintOrientation = "portrait",
  marginPreset: MarginPreset = "minimal"
): number {
  const dims = getPaperDimensionsMm(paperSize, orientation);
  const margins = getMarginMetrics(marginPreset);
  const printableMm = Math.max(80, dims.widthMm - margins.horizontalMm);
  // 1mm at 96dpi = 96 / 25.4 ≈ 3.7795px, with ~20px safety slack
  return Math.round(printableMm * 3.7795 - 20);
}

function measureMaxContentWidthAt(
  rootEl: HTMLElement,
  testWidthPx: number,
  isPortraitCheck: boolean
): { maxMeasuredWidth: number; hasOverflow: boolean; reason: string } {
  const prevWidth = rootEl.style.width;
  const prevMaxWidth = rootEl.style.maxWidth;
  const prevMinWidth = rootEl.style.minWidth;
  const prevZoom = rootEl.style.zoom;
  const scaleWrapper = rootEl.closest(".print-doc-scale") as HTMLElement | null;
  const contentZoomHost = rootEl.closest(".print-content-scale-host") as HTMLElement | null;
  const prevWrapperZoom = scaleWrapper ? scaleWrapper.style.zoom : "";
  const prevWrapperWidth = scaleWrapper ? scaleWrapper.style.width : "";
  const prevWrapperPadding = scaleWrapper ? scaleWrapper.style.padding : "";
  const prevWrapperMinHeight = scaleWrapper ? scaleWrapper.style.minHeight : "";
  const prevHostZoom = contentZoomHost ? contentZoomHost.style.zoom : "";

  let maxMeasuredWidth = 0;
  let reason = "";

  // Temporarily apply print-like text wrapping on .block-muted / text cells for realistic measurement
  rootEl.classList.add("tamima-measure-print");

  try {
    if (scaleWrapper) {
      scaleWrapper.style.zoom = "1";
      scaleWrapper.style.width = `${testWidthPx}px`;
      scaleWrapper.style.padding = "0";
      scaleWrapper.style.minHeight = "auto";
    }
    if (contentZoomHost && contentZoomHost !== rootEl) {
      contentZoomHost.style.zoom = "1";
    }
    rootEl.style.zoom = "1";
    rootEl.style.width = `${testWidthPx}px`;
    rootEl.style.maxWidth = `${testWidthPx}px`;
    rootEl.style.minWidth = `${testWidthPx}px`;

    const rootScrollWidth = rootEl.scrollWidth;
    const rootClientWidth = rootEl.clientWidth;
    maxMeasuredWidth = Math.max(maxMeasuredWidth, rootScrollWidth);

    if (rootScrollWidth > rootClientWidth + 4 || rootScrollWidth > testWidthPx + 8) {
      reason = `Lebar konten (${rootScrollWidth}px) melebihi batas cetak (${testWidthPx}px)`;
    }

    const candidates = rootEl.querySelectorAll<HTMLElement>(
      "table, .table-wrap, .pnl-service-table, .report-table, .overflow-x-auto"
    );

    candidates.forEach((el) => {
      const sWidth = el.scrollWidth;
      const cWidth = el.clientWidth;
      maxMeasuredWidth = Math.max(maxMeasuredWidth, sWidth);

      if (sWidth > cWidth + 3) {
        reason =
          reason ||
          `Tabel melebihi container (${sWidth}px > ${cWidth}px)`;
      }

      if (el.tagName === "TABLE") {
        const headerCols = el.querySelectorAll("thead th").length;
        if (sWidth > testWidthPx + 4) {
          reason =
            reason ||
            `Lebar tabel ${sWidth}px melebihi batas halaman (${testWidthPx}px)`;
        } else if (
          isPortraitCheck &&
          headerCols >= 8 &&
          sWidth > testWidthPx - 24
        ) {
          reason =
            reason ||
            `Tabel dengan ${headerCols} kolom lebih optimal dalam mode Landscape`;
        }
      }
    });
  } finally {
    rootEl.classList.remove("tamima-measure-print");
    rootEl.style.width = prevWidth;
    rootEl.style.maxWidth = prevMaxWidth;
    rootEl.style.minWidth = prevMinWidth;
    rootEl.style.zoom = prevZoom;
    if (scaleWrapper) {
      scaleWrapper.style.zoom = prevWrapperZoom;
      scaleWrapper.style.width = prevWrapperWidth;
      scaleWrapper.style.padding = prevWrapperPadding;
      scaleWrapper.style.minHeight = prevWrapperMinHeight;
    }
    if (contentZoomHost && contentZoomHost !== rootEl) {
      contentZoomHost.style.zoom = prevHostZoom;
    }
  }

  return {
    maxMeasuredWidth,
    hasOverflow: Boolean(reason),
    reason,
  };
}

/**
 * Measures a rendered report/statement DOM element to:
 * 1. Decide whether Portrait clips/overflows (auto -> Landscape)
 * 2. Compute exact fitScale (zoom <= 1) so zero content is clipped in either Portrait or Landscape.
 */
export function detectReportPrintLayout(
  rootEl: HTMLElement | null,
  mode: PrintOrientationMode = "auto",
  paperSize: PaperSize = "A4",
  marginPreset: MarginPreset = "minimal"
): {
  isOverflowingPortrait: boolean;
  orientation: ResolvedPrintOrientation;
  measuredWidth: number;
  fitScale: number;
  reason: string;
} {
  const portraitTargetWidth = getPrintableMaxWidthPx(paperSize, "portrait", marginPreset);
  const landscapeTargetWidth = getPrintableMaxWidthPx(paperSize, "landscape", marginPreset);

  if (!rootEl || typeof window === "undefined") {
    const fallbackOrientation: ResolvedPrintOrientation =
      mode === "landscape" ? "landscape" : "portrait";
    return {
      isOverflowingPortrait: false,
      orientation: fallbackOrientation,
      measuredWidth: 0,
      fitScale: 1,
      reason: "Default layout",
    };
  }

  const portraitCheck = measureMaxContentWidthAt(rootEl, portraitTargetWidth, true);

  const resolvedOrientation: ResolvedPrintOrientation =
    mode === "landscape"
      ? "landscape"
      : mode === "portrait"
      ? "portrait"
      : portraitCheck.hasOverflow
      ? "landscape"
      : "portrait";

  const targetWidthPx =
    resolvedOrientation === "landscape" ? landscapeTargetWidth : portraitTargetWidth;

  const targetCheck =
    resolvedOrientation === "portrait"
      ? portraitCheck
      : measureMaxContentWidthAt(rootEl, targetWidthPx, false);

  let fitScale = 1;
  if (targetCheck.maxMeasuredWidth > targetWidthPx) {
    fitScale = Math.max(
      0.55,
      Math.min(1, (targetWidthPx - 6) / targetCheck.maxMeasuredWidth)
    );
  }

  return {
    isOverflowingPortrait: portraitCheck.hasOverflow,
    orientation: resolvedOrientation,
    measuredWidth: targetCheck.maxMeasuredWidth,
    fitScale,
    reason:
      resolvedOrientation === "landscape"
        ? portraitCheck.reason || `Mode Landscape aktif agar tabel lebar muat di ${paperSize}`
        : targetCheck.reason || `Muat penuh di ${paperSize} Portrait tanpa terpotong`,
  };
}

export function detectReportOverflowForPortrait(rootEl: HTMLElement | null): {
  isOverflowing: boolean;
  orientation: ResolvedPrintOrientation;
  measuredWidth: number;
  fitScale: number;
  reason: string;
} {
  const layout = detectReportPrintLayout(rootEl, "auto");
  return {
    isOverflowing: layout.isOverflowingPortrait,
    orientation: layout.orientation,
    measuredWidth: layout.measuredWidth,
    fitScale: layout.fitScale,
    reason: layout.reason,
  };
}

/**
 * Injects dynamic @page rules with configured paper size & margins, applies fit-to-page zoom,
 * and toggles body.print-landscape.
 */
export function applyDynamicPrintPageStyle(
  orientation: ResolvedPrintOrientation,
  fitScale = 1,
  paperSize: PaperSize = "A4",
  marginPreset: MarginPreset = "minimal"
): void {
  if (typeof document === "undefined") return;

  let styleEl = document.getElementById(DYNAMIC_PRINT_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = DYNAMIC_PRINT_STYLE_ID;
    document.head.appendChild(styleEl);
  }

  const safeZoom = Math.max(0.55, Math.min(1, Number(fitScale) || 1)).toFixed(4);
  const dims = getPaperDimensionsMm(paperSize, orientation);
  const margins = getMarginMetrics(marginPreset);

  styleEl.textContent = `
    @page {
      size: ${dims.cssName} ${orientation};
      margin: ${margins.css};
    }
    @page a4document {
      size: ${dims.cssName} ${orientation};
      margin: ${margins.css};
    }
    @media print {
      .print-doc-scale {
        zoom: 1 !important;
        width: 100% !important;
        min-height: 0 !important;
        padding: 0 !important;
        border: 0 !important;
        box-shadow: none !important;
      }
      .print-content-scale-host {
        zoom: 1 !important;
        border: 0 !important;
      }
      .report-paper,
      .print-paper-a4 {
        zoom: ${safeZoom} !important;
        width: 100% !important;
        max-width: none !important;
      }
    }
  `;

  if (orientation === "landscape") {
    document.body.classList.add("print-landscape");
  } else {
    document.body.classList.remove("print-landscape");
  }
}

export function clearDynamicPrintPageStyle(): void {
  if (typeof document === "undefined") return;
  document.body.classList.remove("print-landscape");
  const styleEl = document.getElementById(DYNAMIC_PRINT_STYLE_ID);
  if (styleEl) {
    styleEl.remove();
  }
}

/**
 * Automatically detects whether the target report DOM element clips in portrait,
 * computes exact fit-page zoom for the chosen orientation & paper size, applies @page styles,
 * runs window.print(), and restores classes cleanly afterwards.
 */
export function executeReportPrint({
  targetElement,
  targetSelector = ".report-paper",
  orientationMode = "auto",
  paperSize = "A4",
  marginPreset = "minimal",
  scaleMode = "auto",
  manualScalePct = 100,
  documentTitle,
  isPrintDocumentModal = false,
}: {
  targetElement?: HTMLElement | null;
  targetSelector?: string;
  orientationMode?: PrintOrientationMode;
  paperSize?: PaperSize;
  marginPreset?: MarginPreset;
  scaleMode?: "auto" | "manual";
  manualScalePct?: number;
  documentTitle?: string;
  isPrintDocumentModal?: boolean;
}): ResolvedPrintOrientation {
  const el =
    targetElement ||
    (typeof document !== "undefined"
      ? document.querySelector<HTMLElement>(targetSelector)
      : null);

  const layout = detectReportPrintLayout(el, orientationMode, paperSize, marginPreset);
  const chosenScale =
    scaleMode === "manual"
      ? Math.max(0.55, Math.min(1, (Number(manualScalePct) || 100) / 100))
      : layout.fitScale;

  applyDynamicPrintPageStyle(layout.orientation, chosenScale, paperSize, marginPreset);

  if (isPrintDocumentModal) {
    document.body.classList.add("print-document");
  }

  const prevTitle = document.title;
  if (documentTitle) {
    document.title = documentTitle;
  }

  const cleanup = () => {
    if (isPrintDocumentModal) {
      document.body.classList.remove("print-document");
    }
    clearDynamicPrintPageStyle();
    if (documentTitle) {
      document.title = prevTitle;
    }
    window.removeEventListener("afterprint", cleanup);
  };

  window.addEventListener("afterprint", cleanup);

  window.setTimeout(() => {
    window.print();
    window.setTimeout(cleanup, 1200);
  }, 60);

  return layout.orientation;
}
