"use client";

import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Maximize2,
  MessageCircle,
  Minimize2,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  DEFAULT_PRINT_SETTINGS,
  detectReportPrintLayout,
  executeReportPrint,
  getMarginMetrics,
  getPaperDimensionsMm,
  type MarginPreset,
  type PaperSize,
  type PrintExportSettings,
  type PrintOrientationMode,
  type ResolvedPrintOrientation,
} from "@/lib/print-layout";
import { exportElementToPdf } from "@/lib/report-pdf";
import { WhatsAppDraftPanel } from "@/components/whatsapp-draft-panel";
import {
  buildGenericPreviewWhatsAppContext,
  type WhatsAppDraftContext,
} from "@/lib/whatsapp-draft";
import { DocTemplatePicker } from "@/components/doc-template-picker";
import {
  buildPreviewTemplateOverrideCss,
  getDocTemplate,
  loadDocTemplatePrefs,
  saveDocTemplatePrefs,
  subscribeDocTemplatePrefs,
  type DocTemplateId,
} from "@/lib/doc-design-presets";
import type { DocumentDensity, DocumentFontFamily } from "@/lib/invoice";

export type PreviewExportFormat = "pdf" | "print" | "xls";

export interface PreviewContentToggle {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export interface FloatingPrintPreviewModalProps {
  title: string;
  subtitle?: string;
  badgeText?: string;
  documentSubject?: string;
  defaultFilename: string;
  initialFormat?: PreviewExportFormat;
  initialOrientation?: PrintOrientationMode;
  headerExtras?: ReactNode;
  contentToggles?: PreviewContentToggle[];
  sidebarExtras?: ReactNode;
  onExportXls?: (filename: string) => void;
  onExportPdf?: (filename: string, printCtx: PrintExportSettings) => Promise<void> | void;
  whatsappDraft?: WhatsAppDraftContext | (() => WhatsAppDraftContext);
  onClose: () => void;
  renderDocument: (ctx: {
    paperSize: PaperSize;
    orientation: ResolvedPrintOrientation;
    marginPreset: MarginPreset;
  }) => ReactNode;
  renderKey?: string;
}

export function FloatingPrintPreviewModal({
  title,
  subtitle,
  badgeText,
  documentSubject,
  defaultFilename,
  initialFormat = "pdf",
  initialOrientation = "auto",
  headerExtras,
  contentToggles = [],
  sidebarExtras,
  onExportXls,
  onExportPdf,
  whatsappDraft,
  onClose,
  renderDocument,
  renderKey = "",
}: FloatingPrintPreviewModalProps) {
  const paperRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [mounted, setMounted] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [showSettings, setShowSettings] = useState(true);
  const [format, setFormat] = useState<PreviewExportFormat>(initialFormat);
  const [filename, setFilename] = useState(defaultFilename);
  const [previewZoomMode, setPreviewZoomMode] = useState<"fit" | "actual">("fit");
  const [containerWidth, setContainerWidth] = useState<number>(820);

  const [settings, setSettings] = useState<PrintExportSettings>(() => {
    const prefs = loadDocTemplatePrefs();
    return {
      ...DEFAULT_PRINT_SETTINGS,
      paperSize: prefs.paperSize || DEFAULT_PRINT_SETTINGS.paperSize,
      marginPreset: prefs.marginPreset || DEFAULT_PRINT_SETTINGS.marginPreset,
      orientationMode: initialOrientation,
    };
  });
  const [selectedTemplate, setSelectedTemplate] = useState<DocTemplateId | "default">(
    () => loadDocTemplatePrefs().templateId
  );
  const [fontOverride, setFontOverride] = useState<DocumentFontFamily | undefined>(
    () => loadDocTemplatePrefs().fontOverride
  );
  const [densityOverride, setDensityOverride] = useState<DocumentDensity | undefined>(
    () => loadDocTemplatePrefs().densityOverride
  );
  const [showWatermark, setShowWatermark] = useState<boolean>(
    () => loadDocTemplatePrefs().showWatermark
  );
  const [watermarkText, setWatermarkText] = useState<string>(
    () => loadDocTemplatePrefs().watermarkText
  );
  const [showSignature, setShowSignature] = useState<boolean>(
    () => loadDocTemplatePrefs().showSignature
  );

  const persistPrefsPatch = (patch: Partial<ReturnType<typeof loadDocTemplatePrefs>>) => {
    const cur = loadDocTemplatePrefs();
    saveDocTemplatePrefs({ ...cur, ...patch });
  };

  useEffect(() => {
    return subscribeDocTemplatePrefs((prefs) => {
      setSelectedTemplate(prefs.templateId);
      setFontOverride(prefs.fontOverride);
      setDensityOverride(prefs.densityOverride);
      setShowWatermark(prefs.showWatermark);
      setWatermarkText(prefs.watermarkText);
      setShowSignature(prefs.showSignature);
    });
  }, []);

  const [detectedOrientation, setDetectedOrientation] =
    useState<ResolvedPrintOrientation>("portrait");
  const [fitScale, setFitScale] = useState<number>(1);
  const [overflowReason, setOverflowReason] = useState<string>(
    "Memeriksa ukuran halaman..."
  );
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showWaDraft, setShowWaDraft] = useState(false);
  const [pdfExportStatus, setPdfExportStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!mounted) return;
    const el = viewportRef.current;
    if (!el) return;
    const updateWidth = () => setContainerWidth(el.clientWidth || 820);
    updateWidth();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, [mounted, isMaximized, showSettings]);

  const toggleSignature = contentToggles
    .map((t) => `${t.id}:${t.checked ? "1" : "0"}`)
    .join("|");

  useEffect(() => {
    if (!mounted) return;
    const check = () => {
      if (!paperRef.current) return;
      const result = detectReportPrintLayout(
        paperRef.current,
        settings.orientationMode,
        settings.paperSize,
        settings.marginPreset
      );
      setDetectedOrientation(result.orientation);
      setFitScale(result.fitScale);
      setOverflowReason(result.reason);
    };
    const raf = window.requestAnimationFrame(check);
    return () => window.cancelAnimationFrame(raf);
  }, [
    mounted,
    settings.orientationMode,
    settings.paperSize,
    settings.marginPreset,
    toggleSignature,
    renderKey,
  ]);

  const effectiveOrientation: ResolvedPrintOrientation =
    settings.orientationMode === "auto"
      ? detectedOrientation
      : settings.orientationMode;

  const paperDims = getPaperDimensionsMm(settings.paperSize, effectiveOrientation);
  const marginMetrics = getMarginMetrics(settings.marginPreset);

  const effectivePrintScale =
    settings.scaleMode === "manual"
      ? Math.max(0.55, Math.min(1, settings.manualScalePct / 100))
      : fitScale;

  // Approximate mm -> px at 96dpi for live sheet container sizing
  const nominalPaperPx = Math.round(paperDims.widthMm * 3.7795);
  const availablePreviewPx = Math.max(200, containerWidth - 24);
  const viewportFitZoom = Math.min(0.96, availablePreviewPx / nominalPaperPx);
  const viewportZoom = previewZoomMode === "fit" ? viewportFitZoom : 1;

  const cleanBaseName =
    filename.trim().replace(/[\\/:*?"<>|]+/g, "-") || defaultFilename;

  const triggerPrintOrPdf = () => {
    executeReportPrint({
      targetElement: paperRef.current,
      orientationMode: settings.orientationMode,
      paperSize: settings.paperSize,
      marginPreset: settings.marginPreset,
      scaleMode: settings.scaleMode,
      manualScalePct: settings.manualScalePct,
      documentTitle: cleanBaseName,
      isPrintDocumentModal: true,
    });
  };

  const handlePdfAction = async () => {
    if (isExportingPdf) return;
    setPdfExportStatus(null);
    if (onExportPdf) {
      try {
        setIsExportingPdf(true);
        await onExportPdf(cleanBaseName, settings);
        setPdfExportStatus({
          type: "success",
          message: `File ${cleanBaseName}.pdf berhasil disiapkan untuk diunduh.`,
        });
      } catch (err) {
        setPdfExportStatus({
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "Gagal mengekspor PDF. Anda dapat mencoba tombol Print.",
        });
      } finally {
        setIsExportingPdf(false);
      }
      return;
    }

    if (!paperRef.current) {
      triggerPrintOrPdf();
      return;
    }

    try {
      setIsExportingPdf(true);
      const resolvedSubject =
        documentSubject ||
        [badgeText, title, subtitle].filter(Boolean).join(" — ");
      const savedName = await exportElementToPdf({
        element: paperRef.current,
        filename: cleanBaseName,
        paperSize: settings.paperSize,
        orientation: effectiveOrientation,
        marginPreset: settings.marginPreset,
        printScale: effectivePrintScale,
        title: title || cleanBaseName,
        author: "TAMIMA Business Operations",
        subject: resolvedSubject,
      });
      setPdfExportStatus({
        type: "success",
        message: `File ${savedName} berhasil diunduh.`,
      });
    } catch (err) {
      setPdfExportStatus({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal membuat file PDF. Gunakan tombol Print sebagai alternatif.",
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrimaryExecute = () => {
    if (format === "xls" && onExportXls) {
      onExportXls(cleanBaseName);
      return;
    }
    if (format === "pdf") {
      void handlePdfAction();
      return;
    }
    triggerPrintOrPdf();
  };

  const resetPrintSettings = () => {
    setSettings({
      ...DEFAULT_PRINT_SETTINGS,
      orientationMode: initialOrientation,
    });
    setSelectedTemplate("default");
    setPreviewZoomMode("fit");
    setFilename(defaultFilename);
  };

  const modalContent = (
    <div
      className="print-doc-portal-root print-doc-overlay fixed inset-0 z-[95] flex items-center justify-center bg-[#002B8F]/55 p-2 sm:p-5 backdrop-blur-xs print:static print:inset-auto print:z-auto print:bg-white print:p-0 print:block"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* FLOATING PREVIEW & SETTINGS WINDOW */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${title} — Preview & Print Settings`}
        className={`print-doc-modal flex flex-col overflow-hidden bg-white border border-slate-200 shadow-2xl transition-all duration-150 print:border-0 print:rounded-none print:shadow-none print:w-full print:h-auto ${
          isMaximized
            ? "w-full h-full rounded-none"
            : "w-[min(1280px,96vw)] h-[min(90vh,860px)] rounded-2xl"
        }`}
      >
        {/* TOP FLOATING WINDOW HEADER */}
        <div className="hhr-no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-5 py-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#002B8F] text-white shadow-xs">
              <Eye size={17} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#E04E00]">
                  Print &amp; Export Preview
                </span>
                {badgeText && (
                  <span className="rounded bg-[#EFF3F8] px-1.5 py-0.5 text-[10px] font-bold text-[#002B8F]">
                    {badgeText}
                  </span>
                )}
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    effectiveOrientation === "landscape"
                      ? "bg-orange-50 text-orange-700 border border-orange-200"
                      : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  }`}
                  title={overflowReason}
                >
                  {settings.paperSize} ·{" "}
                  {settings.orientationMode === "auto"
                    ? `Auto → ${effectiveOrientation === "landscape" ? "Landscape" : "Portrait"}`
                    : effectiveOrientation === "landscape"
                    ? "Landscape"
                    : "Portrait"}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-[#002B8F]">
                  {format === "xls"
                    ? "Excel (.xls)"
                    : `Scale: ${Math.round(effectivePrintScale * 100)}%`}
                </span>
              </div>
              <h3 className="truncate text-sm font-extrabold text-[#002B8F] leading-tight mt-0.5">
                {title}
                {subtitle && (
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    · {subtitle}
                  </span>
                )}
              </h3>
            </div>
          </div>

          {/* Window controls */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Zoom toggle */}
            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setPreviewZoomMode("fit")}
                className={`rounded px-2 sm:px-2.5 py-1 text-[10.5px] sm:text-[11px] font-bold transition ${
                  previewZoomMode === "fit"
                    ? "bg-white text-[#002B8F] shadow-xs"
                    : "text-slate-500 hover:text-[#002B8F]"
                }`}
              >
                Fit View
              </button>
              <button
                type="button"
                onClick={() => setPreviewZoomMode("actual")}
                className={`rounded px-2 sm:px-2.5 py-1 text-[10.5px] sm:text-[11px] font-bold transition ${
                  previewZoomMode === "actual"
                    ? "bg-white text-[#002B8F] shadow-xs"
                    : "text-slate-500 hover:text-[#002B8F]"
                }`}
              >
                100%
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowWaDraft(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition whitespace-nowrap"
              title="Generate draft kalimat pengantar WhatsApp (siap copy paste)"
            >
              <MessageCircle size={14} className="text-emerald-700" />
              <span className="hidden sm:inline">Draft WA</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                showSettings
                  ? "border-[#FFB98A] bg-[#FFF2EA] text-[#002B8F]"
                  : "border-slate-300 bg-white text-[#002B8F] hover:bg-slate-50"
              }`}
              title="Tampilkan atau sembunyikan panel pengaturan"
            >
              <SlidersHorizontal size={14} className={showSettings ? "text-[#FF5A00]" : "text-slate-500"} />
              <span className="hidden md:inline">Settings</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMaximized((v) => !v)}
              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 hover:text-[#002B8F] transition"
              title={isMaximized ? "Restore floating window" : "Expand window"}
              aria-label={isMaximized ? "Restore floating window" : "Expand window"}
            >
              {isMaximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-300 text-slate-600 hover:bg-red-50 hover:border-red-200 hover:text-red-700 transition"
              title="Tutup jendela pratinjau"
              aria-label="Close preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {headerExtras && (
          <div className="hhr-no-print border-b border-slate-200 bg-slate-50/75 px-4 sm:px-5 py-2 shrink-0">
            {headerExtras}
          </div>
        )}

        {/* SPLIT WORKSPACE BODY: LIVE PREVIEW + SETTINGS PANEL */}
        <div className="print-doc-split-body flex flex-col md:flex-row flex-1 min-h-0 overflow-hidden bg-slate-100 print:block print:overflow-visible print:bg-white">
          {/* LEFT / CENTER: LIVE DOCUMENT PREVIEW CANVAS */}
          <div
            ref={viewportRef}
            className="print-doc-body flex-1 min-h-[220px] overflow-auto p-3 sm:p-6 flex flex-col items-center bg-slate-200/75 print:p-0 print:m-0 print:bg-white print:overflow-visible"
          >
            {/* Status strip above paper */}
            <div className="hhr-no-print mb-3 flex w-full max-w-[980px] flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Check size={13} className="text-emerald-600" />
                {format === "xls"
                  ? "Pratinjau isi tabel aktif yang akan diekspor ke Excel (.xls)"
                  : overflowReason}
              </span>
              <span className="font-mono text-[10.5px] text-slate-500">
                {paperDims.widthMm} × {paperDims.heightMm} mm · Margin {marginMetrics.label} · Print Scale {Math.round(effectivePrintScale * 100)}%
              </span>
            </div>

            {/* Physical Paper Sheet (widthMm × heightMm, page margins, and viewport fit zoom) */}
            <div
              className="print-doc-scale bg-white border border-slate-300 shadow-lg rounded-sm print:border-0 print:shadow-none print:rounded-none"
              style={{
                zoom: viewportZoom,
                width: `${paperDims.widthMm}mm`,
                minHeight: `${paperDims.heightMm}mm`,
                padding: marginMetrics.css,
                boxSizing: "border-box",
                maxWidth: "none",
                transition: "width 0.18s ease, min-height 0.18s ease, padding 0.18s ease, zoom 0.15s ease",
              }}
            >
              {/* Optional scoped CSS override when a design template is selected */}
              {selectedTemplate !== "default" && (
                <style>
                  {buildPreviewTemplateOverrideCss(selectedTemplate, {
                    fontFamily: fontOverride,
                    density: densityOverride,
                    showSignature,
                  })}
                </style>
              )}
              {/* Printable Margin Area (zoom = effectivePrintScale, matching @media print) */}
              <div
                ref={paperRef}
                data-preview-template={selectedTemplate !== "default" ? selectedTemplate : undefined}
                className="relative print-paper-target print-paper-a4 print-content-scale-host bg-white border border-dashed border-slate-200/90 print:border-0"
                style={{
                  width: "100%",
                  zoom: effectivePrintScale,
                  boxSizing: "border-box",
                  transition: "zoom 0.15s ease",
                }}
              >
                {showWatermark && (
                  <div
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      top: "45%",
                      left: "50%",
                      transform: "translate(-50%, -50%) rotate(-32deg)",
                      fontSize: "42px",
                      fontWeight: 900,
                      letterSpacing: "4px",
                      color:
                        selectedTemplate !== "default"
                          ? getDocTemplate(selectedTemplate).primary
                          : "#0F172A",
                      opacity: 0.08,
                      border: `4px solid ${
                        selectedTemplate !== "default"
                          ? getDocTemplate(selectedTemplate).primary
                          : "#0F172A"
                      }`,
                      padding: "8px 24px",
                      borderRadius: "10px",
                      whiteSpace: "nowrap",
                      pointerEvents: "none",
                      userSelect: "none",
                      zIndex: 0,
                      textTransform: "uppercase",
                    }}
                  >
                    {watermarkText?.trim() || "DOKUMEN RESMI"}
                  </div>
                )}
                <div className="relative z-10">
                  {renderDocument({
                    paperSize: settings.paperSize,
                    orientation: effectiveOrientation,
                    marginPreset: settings.marginPreset,
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT / BOTTOM ON MOBILE: PRINT & EXPORT SETTINGS SIDEBAR */}
          {showSettings && (
            <aside className="hhr-no-print w-full max-h-[45vh] md:max-h-none md:w-[320px] shrink-0 border-t md:border-t-0 md:border-l border-slate-200 bg-white flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#002B8F]">
                    Export &amp; Print Settings
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Sesuaikan tata letak sebelum ekspor atau cetak.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetPrintSettings}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-bold text-slate-600 hover:bg-slate-100 hover:text-[#002B8F]"
                  title="Reset pengaturan ke default"
                >
                  <RotateCcw size={11} /> Reset
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {/* 0. Optional Design & Layout Template (Auto-Sync Everywhere) */}
                <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-2.5 space-y-2">
                  <DocTemplatePicker
                    value={selectedTemplate}
                    onChange={(next) => {
                      setSelectedTemplate(next);
                      if (next !== "default") {
                        persistPrefsPatch({
                          templateId: next,
                          ...(next === "modern_a4"
                            ? { paperSize: "A4", marginPreset: "compact" }
                            : {}),
                        });
                      }
                      if (next === "modern_a4") {
                        setSettings((prev) => ({
                          ...prev,
                          paperSize: "A4",
                          marginPreset: "compact",
                        }));
                      }
                    }}
                    fontOverride={fontOverride || ""}
                    onFontOverrideChange={(v) => {
                      setFontOverride(v);
                      persistPrefsPatch({ fontOverride: v });
                    }}
                    densityOverride={densityOverride || ""}
                    onDensityOverrideChange={(v) => {
                      setDensityOverride(v);
                      persistPrefsPatch({ densityOverride: v });
                    }}
                    showWatermark={showWatermark}
                    onShowWatermarkChange={(v) => {
                      setShowWatermark(v);
                      persistPrefsPatch({ showWatermark: v });
                    }}
                    watermarkText={watermarkText}
                    onWatermarkTextChange={(v) => {
                      setWatermarkText(v);
                      persistPrefsPatch({ watermarkText: v });
                    }}
                    showSignature={showSignature}
                    onShowSignatureChange={(v) => {
                      setShowSignature(v);
                      persistPrefsPatch({ showSignature: v });
                    }}
                    includeOriginalOption
                    compact
                    label="Template Desain & Layout"
                  />
                  {selectedTemplate === "modern_a4" && (
                    <p className="rounded border border-orange-200 bg-orange-50/80 px-2 py-1 text-[10px] leading-snug text-[#9A3412]">
                      <strong>Modern A4 aktif &amp; tersinkron:</strong> berlaku otomatis di semua preview dokumen, laporan, manifest &amp; tiket.
                    </p>
                  )}
                </div>

                {/* 1. Target Output Format */}
                <div>
                  <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Output Action
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFormat("pdf")}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                        format === "pdf"
                          ? "border-[#FF5A00] bg-[#FFF2EA] text-[#002B8F]"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <FileText size={14} className={format === "pdf" ? "text-[#FF5A00]" : "text-slate-400"} />
                      <span>Export PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormat("print")}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                        format === "print"
                          ? "border-[#FF5A00] bg-[#FFF2EA] text-[#002B8F]"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <Printer size={14} className={format === "print" ? "text-[#FF5A00]" : "text-slate-400"} />
                      <span>Print</span>
                    </button>
                    {onExportXls && (
                      <button
                        type="button"
                        onClick={() => setFormat("xls")}
                        className={`col-span-2 flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                          format === "xls"
                            ? "border-[#002B8F] bg-[#EFF3F8] text-[#002B8F]"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <FileSpreadsheet size={14} className={format === "xls" ? "text-[#002B8F]" : "text-slate-400"} />
                        <span>Export Excel (.xls)</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 2. Document Title / File Name */}
                <div>
                  <label
                    htmlFor="preview-filename-input"
                    className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5"
                  >
                    Document Name / Title
                  </label>
                  <input
                    id="preview-filename-input"
                    type="text"
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    placeholder={defaultFilename}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#002B8F] outline-none focus:border-[#FF5A00]"
                  />
                  <span className="mt-1 block text-[10px] text-slate-400 font-mono truncate">
                    {cleanBaseName}.{format === "xls" ? "xls" : "pdf"}
                  </span>
                </div>

                {format === "xls" ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
                    <strong className="block text-[#002B8F]">Excel Spreadsheet Export</strong>
                    <p className="text-[11px] leading-relaxed">
                      Data tabel aktif diekspor ke format spreadsheet `.xls` sesuai filter laporan yang sedang dipilih.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* 3. Paper Size & Orientation */}
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                          Paper Size
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(["A4", "LETTER", "LEGAL"] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() =>
                                setSettings((prev) => ({ ...prev, paperSize: sz }))
                              }
                              className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                                settings.paperSize === sz
                                  ? "border-[#002B8F] bg-[#002B8F] text-white"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {sz === "A4" ? "A4" : sz === "LETTER" ? "Letter" : "Legal"}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                          Orientation
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(["auto", "portrait", "landscape"] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() =>
                                setSettings((prev) => ({ ...prev, orientationMode: mode }))
                              }
                              className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                                settings.orientationMode === mode
                                  ? "border-[#002B8F] bg-[#002B8F] text-white"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {mode === "auto"
                                ? "Auto Fit"
                                : mode === "portrait"
                                ? "Portrait"
                                : "Landscape"}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 4. Margins */}
                      <div>
                        <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                          Page Margins
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: "minimal", label: "Minimal" },
                              { id: "compact", label: "Compact" },
                              { id: "standard", label: "Standard" },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setSettings((prev) => ({ ...prev, marginPreset: m.id }))
                              }
                              className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                                settings.marginPreset === m.id
                                  ? "border-[#002B8F] bg-[#002B8F] text-white"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 5. Scale Mode */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                            Page Scaling
                          </label>
                          <span className="font-mono text-[11px] font-bold text-[#002B8F]">
                            {Math.round(effectivePrintScale * 100)}%
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 mb-2">
                          <button
                            type="button"
                            onClick={() =>
                              setSettings((prev) => ({ ...prev, scaleMode: "auto" }))
                            }
                            className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                              settings.scaleMode === "auto"
                                ? "border-[#FF5A00] bg-[#FFF2EA] text-[#002B8F]"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            Auto Fit ({Math.round(fitScale * 100)}%)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSettings((prev) => ({ ...prev, scaleMode: "manual" }))
                            }
                            className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                              settings.scaleMode === "manual"
                                ? "border-[#FF5A00] bg-[#FFF2EA] text-[#002B8F]"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            Custom ({settings.manualScalePct}%)
                          </button>
                        </div>
                        {settings.scaleMode === "manual" && (
                          <input
                            type="range"
                            min={55}
                            max={100}
                            step={1}
                            aria-label="Custom print scale percentage"
                            value={settings.manualScalePct}
                            onChange={(e) =>
                              setSettings((prev) => ({
                                ...prev,
                                manualScalePct: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-[#FF5A00]"
                          />
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* 6. Content Visibility Options */}
                {contentToggles.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Document Sections
                    </label>
                    <div className="space-y-2">
                      {contentToggles.map((t) => (
                        <label
                          key={t.id}
                          className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-2 cursor-pointer hover:border-slate-300"
                        >
                          <input
                            type="checkbox"
                            checked={t.checked}
                            onChange={(e) => t.onChange(e.target.checked)}
                            className="mt-0.5 accent-[#FF5A00]"
                          />
                          <span className="min-w-0">
                            <strong className="block text-xs font-bold text-[#002B8F]">
                              {t.label}
                            </strong>
                            {t.description && (
                              <small className="block text-[10.5px] text-slate-500 leading-snug">
                                {t.description}
                              </small>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {sidebarExtras}
              </div>

              {/* STICKY ACTION FOOTER */}
              <div className="border-t border-slate-200 bg-slate-50 p-3.5 sm:p-4 space-y-2.5 shrink-0">
                {pdfExportStatus && (
                  <div
                    className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${
                      pdfExportStatus.type === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                    }`}
                  >
                    {pdfExportStatus.message}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowWaDraft(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition"
                >
                  <MessageCircle size={14} className="text-emerald-700" />
                  <span>Generate Draft Pengantar WhatsApp</span>
                </button>

                <div className="flex items-center gap-2">
                  {format === "xls" ? (
                    <button
                      type="button"
                      onClick={handlePrimaryExecute}
                      className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF5A00] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#E04E00] transition"
                    >
                      <FileSpreadsheet size={15} />
                      <span>Download Excel (.xls)</span>
                    </button>
                  ) : format === "print" ? (
                    <>
                      <button
                        type="button"
                        onClick={triggerPrintOrPdf}
                        disabled={isExportingPdf}
                        className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF5A00] px-3.5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#E04E00] transition"
                      >
                        <Printer size={15} />
                        <span>Print ({settings.paperSize})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePdfAction()}
                        disabled={isExportingPdf}
                        title="Download dokumen sebagai file PDF"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-[#002B8F] hover:bg-slate-100 transition"
                      >
                        {isExportingPdf ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Download size={14} />
                        )}
                        <span>{isExportingPdf ? "PDF..." : "PDF"}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handlePrimaryExecute}
                        disabled={isExportingPdf}
                        className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF5A00] px-3.5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#E04E00] transition"
                      >
                        {isExportingPdf ? (
                          <>
                            <Loader2 size={15} className="animate-spin" />
                            <span>Generating PDF...</span>
                          </>
                        ) : (
                          <>
                            <Download size={15} />
                            <span>Download PDF ({settings.paperSize})</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={triggerPrintOrPdf}
                        disabled={isExportingPdf}
                        title="Cetak langsung menggunakan dialog print browser"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-[#002B8F] hover:bg-slate-100 transition"
                      >
                        <Printer size={14} />
                        <span>Print</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isExportingPdf}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
                  >
                    Close
                  </button>
                </div>
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );

  if (!mounted || typeof document === "undefined") {
    return null;
  }

  const resolvedWaContext: WhatsAppDraftContext = showWaDraft
    ? typeof whatsappDraft === "function"
      ? whatsappDraft()
      : whatsappDraft ||
        buildGenericPreviewWhatsAppContext({
          title,
          subtitle,
          badgeText,
          filename: cleanBaseName,
        })
    : buildGenericPreviewWhatsAppContext({ title, filename: cleanBaseName });

  return createPortal(
    <>
      {modalContent}
      {showWaDraft && (
        <WhatsAppDraftPanel
          context={resolvedWaContext}
          onClose={() => setShowWaDraft(false)}
        />
      )}
    </>,
    document.body
  );
}
