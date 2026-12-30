import type {
  DocumentDensity,
  DocumentDesignSettings,
  DocumentFontFamily,
  DocumentHeaderStyle,
  DocumentReceiptBorder,
  DocumentThemeColor,
} from "./invoice";

export type DocTemplateId =
  | "classic_corporate"
  | "modern_a4"
  | "emerald_haramain"
  | "executive_modern"
  | "minimal_editorial"
  | "royal_gold"
  | "compact_ledger";

export type DocLayoutStyle = "cards" | "table" | "timeline";

export interface DocDesignTemplate {
  id: DocTemplateId;
  name: string;
  shortName: string;
  description: string;
  badge: string;
  primary: string;
  accent: string;
  softBg: string;
  border: string;
  textMuted: string;
  themeColor: DocumentThemeColor;
  fontFamily: DocumentFontFamily;
  fontCss: string;
  headingFontCss: string;
  density: DocumentDensity;
  headerStyle: DocumentHeaderStyle;
  receiptBorderStyle: DocumentReceiptBorder;
  paperPaddingMm: number;
  headerLayout: "split" | "banner" | "minimal_rule" | "framed" | "ribbon" | "compact_strip";
  tableStyle: "solid" | "striped" | "minimal_lines" | "bordered";
  borderRadiusPx: number;
}

export const DOC_DESIGN_TEMPLATES: DocDesignTemplate[] = [
  {
    id: "classic_corporate",
    name: "Classic Corporate",
    shortName: "Classic",
    description: "Kop dua kolom formal Navy & Amber, seimbang untuk semua dokumen resmi.",
    badge: "Default",
    primary: "#0f284e",
    accent: "#d97706",
    softBg: "#f1f5f9",
    border: "#cbd5e1",
    textMuted: "#475569",
    themeColor: "navy",
    fontFamily: "sans",
    fontCss: "'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif",
    headingFontCss: "'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif",
    density: "standard",
    headerStyle: "corporate",
    receiptBorderStyle: "double",
    paperPaddingMm: 10,
    headerLayout: "split",
    tableStyle: "solid",
    borderRadiusPx: 4,
  },
  {
    id: "modern_a4",
    name: "Modern A4 (Tamima Corporate)",
    shortName: "Modern A4",
    description: "PT. TAMIMA JAYA WISATA — Navy #0F172A & Oranye #F97316, minim garis kisi, header membulat, fit 1 halaman A4.",
    badge: "A4 1-Hal",
    primary: "#0F172A",
    accent: "#F97316",
    softBg: "#F8FAFC",
    border: "#E2E8F0",
    textMuted: "#64748B",
    themeColor: "navy",
    fontFamily: "sans",
    fontCss: "'Inter', 'Plus Jakarta Sans', 'Segoe UI', -apple-system, sans-serif",
    headingFontCss: "'Inter', 'Plus Jakarta Sans', 'Segoe UI', sans-serif",
    density: "compact",
    headerStyle: "modern",
    receiptBorderStyle: "modern",
    paperPaddingMm: 8,
    headerLayout: "ribbon",
    tableStyle: "minimal_lines",
    borderRadiusPx: 8,
  },
  {
    id: "emerald_haramain",
    name: "Emerald Haramain",
    shortName: "Emerald",
    description: "Nuansa hijau zamrud & emas syariah dengan tipografi serif elegan untuk Umroh & Visa.",
    badge: "Umroh",
    primary: "#065f46",
    accent: "#b45309",
    softBg: "#ecfdf5",
    border: "#a7f3d0",
    textMuted: "#047857",
    themeColor: "emerald",
    fontFamily: "serif",
    fontCss: "Georgia, 'Times New Roman', Cambria, serif",
    headingFontCss: "Georgia, 'Times New Roman', Cambria, serif",
    density: "spacious",
    headerStyle: "modern",
    receiptBorderStyle: "guilloche",
    paperPaddingMm: 12,
    headerLayout: "ribbon",
    tableStyle: "striped",
    borderRadiusPx: 6,
  },
  {
    id: "executive_modern",
    name: "Executive Modern Banner",
    shortName: "Modern",
    description: "Header banner penuh biru safir dengan kartu modern dan aksen langit cerah.",
    badge: "Modern",
    primary: "#1e3a8a",
    accent: "#0284c7",
    softBg: "#eff6ff",
    border: "#bfdbfe",
    textMuted: "#334155",
    themeColor: "royal",
    fontFamily: "sans",
    fontCss: "'Inter', 'Segoe UI', Arial, sans-serif",
    headingFontCss: "'Outfit', 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif",
    density: "standard",
    headerStyle: "modern",
    receiptBorderStyle: "modern",
    paperPaddingMm: 9,
    headerLayout: "banner",
    tableStyle: "solid",
    borderRadiusPx: 8,
  },
  {
    id: "minimal_editorial",
    name: "Minimalist Clean",
    shortName: "Minimal",
    description: "Hemat tinta dengan garis tipis bersih monokrom, profesional & ringan dicetak.",
    badge: "Eco Print",
    primary: "#18181b",
    accent: "#52525b",
    softBg: "#fafafa",
    border: "#d4d4d8",
    textMuted: "#52525b",
    themeColor: "monochrome",
    fontFamily: "sans",
    fontCss: "'DM Sans', 'Segoe UI', Arial, sans-serif",
    headingFontCss: "'DM Sans', 'Segoe UI', Arial, sans-serif",
    density: "standard",
    headerStyle: "minimal",
    receiptBorderStyle: "clean",
    paperPaddingMm: 10,
    headerLayout: "minimal_rule",
    tableStyle: "minimal_lines",
    borderRadiusPx: 2,
  },
  {
    id: "royal_gold",
    name: "Royal Luxury Gold",
    shortName: "Royal Gold",
    description: "Bingkai ganda prestisius warna perunggu & emas untuk paket VIP & dokumen kehormatan.",
    badge: "VIP",
    primary: "#5c2d0c",
    accent: "#c27803",
    softBg: "#fffbeb",
    border: "#e5c687",
    textMuted: "#78350f",
    themeColor: "amber",
    fontFamily: "serif",
    fontCss: "Georgia, 'Palatino Linotype', 'Book Antiqua', serif",
    headingFontCss: "Georgia, 'Palatino Linotype', serif",
    density: "spacious",
    headerStyle: "corporate",
    receiptBorderStyle: "double",
    paperPaddingMm: 12,
    headerLayout: "framed",
    tableStyle: "bordered",
    borderRadiusPx: 4,
  },
  {
    id: "compact_ledger",
    name: "Compact Tabular",
    shortName: "Compact",
    description: "Tata letak padat & presisi tinggi agar banyak baris data muat dalam 1 halaman A4.",
    badge: "1-Page",
    primary: "#1e293b",
    accent: "#ea580c",
    softBg: "#f8fafc",
    border: "#cbd5e1",
    textMuted: "#475569",
    themeColor: "navy",
    fontFamily: "mono",
    fontCss: "'IBM Plex Sans', 'Segoe UI', Arial, sans-serif",
    headingFontCss: "'IBM Plex Sans', 'Segoe UI', Arial, sans-serif",
    density: "compact",
    headerStyle: "minimal",
    receiptBorderStyle: "clean",
    paperPaddingMm: 6,
    headerLayout: "compact_strip",
    tableStyle: "bordered",
    borderRadiusPx: 2,
  },
];

export const DOC_TEMPLATE_MAP: Record<DocTemplateId, DocDesignTemplate> =
  DOC_DESIGN_TEMPLATES.reduce((acc, tpl) => {
    acc[tpl.id] = tpl;
    return acc;
  }, {} as Record<DocTemplateId, DocDesignTemplate>);

export function getDocTemplate(id?: DocTemplateId | string | null): DocDesignTemplate {
  if (id && id in DOC_TEMPLATE_MAP) {
    return DOC_TEMPLATE_MAP[id as DocTemplateId];
  }
  return DOC_TEMPLATE_MAP.classic_corporate;
}

/** Converts a shared template preset into a partial DocumentDesignSettings update for Invoice/CL/Receipt/Voucher. */
export function applyTemplateToDocumentDesign(
  current: DocumentDesignSettings,
  templateId: DocTemplateId
): DocumentDesignSettings {
  const tpl = getDocTemplate(templateId);
  return {
    ...current,
    themeColor: tpl.themeColor,
    primaryColor: tpl.primary,
    accentColor: tpl.accent,
    fontFamily: tpl.fontFamily,
    density: tpl.density,
    headerStyle: tpl.headerStyle,
    receiptBorderStyle: tpl.receiptBorderStyle,
    paperPaddingMm: tpl.paperPaddingMm,
  };
}

/** Optional persistence of user's preferred template across sessions & all preview menus. */
const PREF_STORAGE_KEY = "tamima_doc_template_prefs_v1";
const PREF_SYNC_EVENT = "tamima:doc-template-prefs-changed";

export interface DocTemplatePrefs {
  templateId: DocTemplateId;
  itineraryLayout: DocLayoutStyle;
  showWatermark: boolean;
  watermarkText: string;
  showSignature: boolean;
  densityOverride?: DocumentDensity;
  fontOverride?: DocumentFontFamily;
  paperSize?: "A4" | "LETTER" | "LEGAL";
  marginPreset?: "minimal" | "compact" | "standard";
}

export const DEFAULT_DOC_TEMPLATE_PREFS: DocTemplatePrefs = {
  templateId: "modern_a4",
  itineraryLayout: "cards",
  showWatermark: false,
  watermarkText: "DOKUMEN RESMI",
  showSignature: true,
  paperSize: "A4",
  marginPreset: "compact",
};

export function loadDocTemplatePrefs(): DocTemplatePrefs {
  if (typeof window === "undefined") return { ...DEFAULT_DOC_TEMPLATE_PREFS };
  try {
    const raw = window.localStorage.getItem(PREF_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DOC_TEMPLATE_PREFS };
    const parsed = JSON.parse(raw) as Partial<DocTemplatePrefs>;
    const templateId =
      parsed.templateId && parsed.templateId in DOC_TEMPLATE_MAP
        ? parsed.templateId
        : DEFAULT_DOC_TEMPLATE_PREFS.templateId;
    const itineraryLayout: DocLayoutStyle =
      parsed.itineraryLayout === "table" ||
      parsed.itineraryLayout === "timeline" ||
      parsed.itineraryLayout === "cards"
        ? parsed.itineraryLayout
        : "cards";
    return {
      templateId,
      itineraryLayout,
      showWatermark: Boolean(parsed.showWatermark),
      watermarkText:
        typeof parsed.watermarkText === "string" && parsed.watermarkText.trim()
          ? parsed.watermarkText
          : DEFAULT_DOC_TEMPLATE_PREFS.watermarkText,
      showSignature: parsed.showSignature !== false,
      densityOverride:
        parsed.densityOverride === "compact" ||
        parsed.densityOverride === "standard" ||
        parsed.densityOverride === "spacious"
          ? parsed.densityOverride
          : undefined,
      fontOverride:
        parsed.fontOverride === "sans" ||
        parsed.fontOverride === "serif" ||
        parsed.fontOverride === "mono"
          ? parsed.fontOverride
          : undefined,
      paperSize:
        parsed.paperSize === "A4" ||
        parsed.paperSize === "LETTER" ||
        parsed.paperSize === "LEGAL"
          ? parsed.paperSize
          : DEFAULT_DOC_TEMPLATE_PREFS.paperSize,
      marginPreset:
        parsed.marginPreset === "minimal" ||
        parsed.marginPreset === "compact" ||
        parsed.marginPreset === "standard"
          ? parsed.marginPreset
          : DEFAULT_DOC_TEMPLATE_PREFS.marginPreset,
    };
  } catch {
    return { ...DEFAULT_DOC_TEMPLATE_PREFS };
  }
}

export function saveDocTemplatePrefs(prefs: DocTemplatePrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent<DocTemplatePrefs>(PREF_SYNC_EVENT, { detail: prefs }));
  } catch {
    // Ignore storage quota errors
  }
}

/** Subscribe to live template/layout preference changes across all open preview modules. */
export function subscribeDocTemplatePrefs(
  handler: (prefs: DocTemplatePrefs) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<DocTemplatePrefs>).detail;
    if (detail) handler(detail);
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === PREF_STORAGE_KEY) {
      handler(loadDocTemplatePrefs());
    }
  };
  window.addEventListener(PREF_SYNC_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(PREF_SYNC_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

export function getDocFontCss(font?: DocumentFontFamily, fallback?: string): string {
  if (font === "serif") return "Georgia, 'Times New Roman', Cambria, serif";
  if (font === "mono") return "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  if (font === "sans") return "'Inter', 'Plus Jakarta Sans', 'Segoe UI', -apple-system, sans-serif";
  return fallback || "'Inter', 'Plus Jakarta Sans', 'Segoe UI', -apple-system, sans-serif";
}

export interface PreviewTemplateOverrides {
  fontFamily?: DocumentFontFamily;
  density?: DocumentDensity;
  primaryColor?: string;
  accentColor?: string;
  showSignature?: boolean;
}

/**
 * Generates scoped CSS rules for FloatingPrintPreviewModal so optional templates
 * (including Modern A4) apply dynamically to any printable report / statement / manifest / ledger.
 */
export function buildPreviewTemplateOverrideCss(
  templateId: DocTemplateId | "default",
  overrides?: PreviewTemplateOverrides
): string {
  if (templateId === "default") return "";
  const tpl = getDocTemplate(templateId);
  const effPrimary = overrides?.primaryColor || tpl.primary;
  const effAccent = overrides?.accentColor || tpl.accent;
  const effDensity = overrides?.density || tpl.density;
  const effFont = overrides?.fontFamily
    ? getDocFontCss(overrides.fontFamily, tpl.fontCss)
    : tpl.fontCss;
  const effHeadingFont = overrides?.fontFamily
    ? getDocFontCss(overrides.fontFamily, tpl.headingFontCss)
    : tpl.headingFontCss;
  const densityPad =
    effDensity === "compact"
      ? "4px 6px"
      : effDensity === "spacious"
      ? "8px 11px"
      : "5px 8px";
  const bodySize =
    effDensity === "compact"
      ? "9.5px"
      : effDensity === "spacious"
      ? "11.5px"
      : "10.5px";
  const thSize =
    effDensity === "compact"
      ? "8.5px"
      : effDensity === "spacious"
      ? "10px"
      : "9.2px";
  const isModernA4 = tpl.id === "modern_a4";
  const hideSigCss =
    overrides?.showSignature === false
      ? `
    [data-preview-template="${tpl.id}"] [data-signature-block="true"],
    [data-preview-template="${tpl.id}"] .signature-block,
    [data-preview-template="${tpl.id}"] .sig-section {
      display: none !important;
    }`
      : "";

  return `
    [data-preview-template="${tpl.id}"] {
      font-family: ${effFont} !important;
      color: ${isModernA4 ? "#1E293B" : "#0f172a"} !important;
      border-top: ${
        tpl.headerLayout === "banner"
          ? `8px solid ${effPrimary}`
          : tpl.headerLayout === "ribbon"
          ? `4px solid ${effAccent}`
          : tpl.headerLayout === "framed"
          ? `3px double ${effPrimary}`
          : tpl.headerLayout === "minimal_rule"
          ? `1.5px solid ${effPrimary}`
          : `4px solid ${effPrimary}`
      } !important;
      ${
        tpl.headerLayout === "framed"
          ? `border: 3px double ${effPrimary} !important; padding: 10px !important;`
          : ""
      }
      ${isModernA4 ? `border-radius: 8px 8px 0 0 !important;` : ""}
      background: #ffffff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="${tpl.id}"] h1,
    [data-preview-template="${tpl.id}"] h2,
    [data-preview-template="${tpl.id}"] h3,
    [data-preview-template="${tpl.id}"] h4 {
      font-family: ${effHeadingFont} !important;
      color: ${effPrimary} !important;
    }
    ${
      isModernA4
        ? `
    [data-preview-template="modern_a4"] header,
    [data-preview-template="modern_a4"] [data-modern-header="true"] {
      background: #F8FAFC !important;
      border-bottom: 2px solid ${effPrimary} !important;
      border-radius: 6px 6px 0 0 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="modern_a4"] .rounded-lg,
    [data-preview-template="modern_a4"] .rounded-xl,
    [data-preview-template="modern_a4"] .rounded-md {
      border-color: #E2E8F0 !important;
      border-radius: 8px !important;
    }
    [data-preview-template="modern_a4"] .bg-slate-50,
    [data-preview-template="modern_a4"] .bg-slate-100,
    [data-preview-template="modern_a4"] .bg-gray-50 {
      background-color: #F8FAFC !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="modern_a4"] .bg-amber-50,
    [data-preview-template="modern_a4"] .bg-orange-50,
    [data-preview-template="modern_a4"] .bg-\\[\\#FFF2EA\\] {
      background-color: #FFF7ED !important;
      border-color: #FED7AA !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="modern_a4"] table {
      border-collapse: separate !important;
      border-spacing: 0 !important;
      border: none !important;
      margin-top: 6px !important;
      margin-bottom: 8px !important;
      break-inside: avoid;
    }
    [data-preview-template="modern_a4"] table tr {
      break-inside: avoid;
    }
    [data-preview-template="modern_a4"] table thead th,
    [data-preview-template="modern_a4"] table th {
      background: ${effPrimary} !important;
      color: #FFFFFF !important;
      border: none !important;
      border-left: none !important;
      border-right: none !important;
      padding: ${densityPad} !important;
      font-size: ${thSize} !important;
      font-weight: 700 !important;
      text-transform: uppercase !important;
      letter-spacing: 0.03em !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="modern_a4"] table thead th:first-child,
    [data-preview-template="modern_a4"] table tr:first-child th:first-child {
      border-top-left-radius: 8px !important;
      border-bottom-left-radius: 8px !important;
    }
    [data-preview-template="modern_a4"] table thead th:last-child,
    [data-preview-template="modern_a4"] table tr:first-child th:last-child {
      border-top-right-radius: 8px !important;
      border-bottom-right-radius: 8px !important;
    }
    [data-preview-template="modern_a4"] table td {
      padding: ${densityPad} !important;
      font-size: ${bodySize} !important;
      color: #1E293B !important;
      border-top: none !important;
      border-left: none !important;
      border-right: none !important;
      border-bottom: 1px solid #E2E8F0 !important;
      font-variant-numeric: tabular-nums !important;
    }
    [data-preview-template="modern_a4"] table tbody tr:nth-child(even) td {
      background: #F8FAFC !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="modern_a4"] table tfoot td,
    [data-preview-template="modern_a4"] table tfoot th {
      background: #FFF7ED !important;
      color: ${effPrimary} !important;
      border-top: 2px solid ${effAccent} !important;
      border-bottom: none !important;
      border-left: none !important;
      border-right: none !important;
      font-weight: 800 !important;
      font-variant-numeric: tabular-nums !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="modern_a4"] footer,
    [data-preview-template="modern_a4"] [data-modern-footer="true"] {
      background: #F8FAFC !important;
      border-top: 1px solid #E2E8F0 !important;
      border-radius: 8px !important;
      break-inside: avoid;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="modern_a4"] .tabular-nums {
      font-variant-numeric: tabular-nums !important;
    }
    `
        : `
    [data-preview-template="${tpl.id}"] table th {
      background: ${
        tpl.tableStyle === "minimal_lines" ? "#ffffff" : effPrimary
      } !important;
      color: ${
        tpl.tableStyle === "minimal_lines" ? effPrimary : "#ffffff"
      } !important;
      border-color: ${
        tpl.tableStyle === "minimal_lines" ? effPrimary : tpl.border
      } !important;
      border-bottom: ${
        tpl.tableStyle === "minimal_lines"
          ? `2px solid ${effPrimary}`
          : `1px solid ${effPrimary}`
      } !important;
      padding: ${densityPad} !important;
      font-size: ${bodySize} !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="${tpl.id}"] table td {
      padding: ${densityPad} !important;
      font-size: ${bodySize} !important;
      border-color: ${tpl.border} !important;
    }
    [data-preview-template="${tpl.id}"] table tbody tr:nth-child(even) td {
      ${
        tpl.tableStyle === "striped" || tpl.tableStyle === "solid"
          ? `background: ${tpl.softBg} !important;`
          : ""
      }
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    `
    }
    [data-preview-template="${tpl.id}"] .border-b-2,
    [data-preview-template="${tpl.id}"] .border-t-2 {
      border-color: ${effPrimary} !important;
    }
    [data-preview-template="${tpl.id}"] [data-accent-bar="true"],
    [data-preview-template="${tpl.id}"] .bg-\\[\\#002B8F\\],
    [data-preview-template="${tpl.id}"] .bg-\\[\\#0f284e\\],
    [data-preview-template="${tpl.id}"] .bg-\\[\\#16325c\\] {
      background-color: ${effPrimary} !important;
      border-color: ${effPrimary} !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-preview-template="${tpl.id}"] .text-\\[\\#002B8F\\],
    [data-preview-template="${tpl.id}"] .text-\\[\\#0f284e\\],
    [data-preview-template="${tpl.id}"] .text-\\[\\#16325c\\] {
      color: ${effPrimary} !important;
    }
    [data-preview-template="${tpl.id}"] .text-\\[\\#FF5A00\\],
    [data-preview-template="${tpl.id}"] .text-\\[\\#E04E00\\] {
      color: ${effAccent} !important;
    }
    ${hideSigCss}
    @media print {
      [data-preview-template="${tpl.id}"] {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  `;
}

/**
 * Generates Modern A4 scoped styles for Confirmation Letter, Cash Receipt, and
 * Reservation Voucher inside DocumentTemplateViewerModal so every booking doc shares
 * the same minimal-gridline, rounded-header corporate identity while honoring user design settings.
 */
export function buildModernA4DocumentScopeCss(
  design?: Partial<DocumentDesignSettings>
): string {
  const primary = design?.primaryColor || "#0F172A";
  const accent = design?.accentColor || "#F97316";
  const fontCss = getDocFontCss(design?.fontFamily);
  const density = design?.density || "compact";
  const pad =
    density === "spacious" ? "8px 10px" : density === "standard" ? "6px 8px" : "4px 6px";
  const tdSize =
    density === "spacious" ? "11px" : density === "standard" ? "10px" : "9.2px";

  return `
    [data-modern-a4-doc="true"] [data-print-target="true"] {
      font-family: ${fontCss} !important;
      color: #1E293B !important;
      border-top: 4px solid ${accent} !important;
      border-radius: 8px 8px 0 0 !important;
      background: #FFFFFF !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-modern-a4-doc="true"] table {
      border-collapse: separate !important;
      border-spacing: 0 !important;
      border: none !important;
      break-inside: avoid;
    }
    [data-modern-a4-doc="true"] table tr {
      break-inside: avoid;
    }
    [data-modern-a4-doc="true"] table thead th,
    [data-modern-a4-doc="true"] table th {
      background: ${primary} !important;
      color: #FFFFFF !important;
      border: none !important;
      padding: ${pad} !important;
      font-size: 8.8px !important;
      font-weight: 700 !important;
      text-transform: uppercase !important;
      letter-spacing: 0.03em !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-modern-a4-doc="true"] table thead th:first-child,
    [data-modern-a4-doc="true"] table tr:first-child th:first-child {
      border-top-left-radius: 8px !important;
      border-bottom-left-radius: 8px !important;
    }
    [data-modern-a4-doc="true"] table thead th:last-child,
    [data-modern-a4-doc="true"] table tr:first-child th:last-child {
      border-top-right-radius: 8px !important;
      border-bottom-right-radius: 8px !important;
    }
    [data-modern-a4-doc="true"] table td {
      padding: ${pad} !important;
      font-size: ${tdSize} !important;
      color: #1E293B !important;
      border-top: none !important;
      border-left: none !important;
      border-right: none !important;
      border-bottom: 1px solid #E2E8F0 !important;
      font-variant-numeric: tabular-nums !important;
    }
    [data-modern-a4-doc="true"] table tbody tr:nth-child(even) td {
      background: #F8FAFC !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [data-modern-a4-doc="true"] table tfoot td {
      background: #FFF7ED !important;
      color: ${primary} !important;
      border-top: 2px solid ${accent} !important;
      border-bottom: none !important;
      font-weight: 800 !important;
      font-variant-numeric: tabular-nums !important;
    }
    [data-modern-a4-doc="true"] .border-2,
    [data-modern-a4-doc="true"] .border-double {
      border-color: #E2E8F0 !important;
    }
    [data-modern-a4-doc="true"] header,
    [data-modern-a4-doc="true"] footer {
      background: #F8FAFC !important;
      border-radius: 8px !important;
      break-inside: avoid;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @media print {
      [data-modern-a4-doc="true"] [data-print-target="true"] {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  `;
}
