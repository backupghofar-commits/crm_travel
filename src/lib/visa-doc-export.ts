import type {
  DayItineraryItem,
  UmrahPackageData,
} from "@/components/visa-package-info";
import {
  getDocFontCss,
  getDocTemplate,
  type DocDesignTemplate,
  type DocLayoutStyle,
  type DocTemplateId,
} from "@/lib/doc-design-presets";
import type { DocumentDensity, DocumentFontFamily } from "@/lib/invoice";

export type VisaDocStatus = "DRAFT" | "SIAP_PENGAJUAN" | "DIAJUKAN";

export type VisaPackageRecord = {
  id: string;
  updatedAt: string;
  status: VisaDocStatus;
  data: UmrahPackageData;
  itinerary: DayItineraryItem[];
};

export interface VisaDocRenderOptions {
  templateId?: DocTemplateId;
  itineraryLayout?: DocLayoutStyle;
  showWatermark?: boolean;
  watermarkText?: string;
  showSignature?: boolean;
  fontOverride?: DocumentFontFamily;
  densityOverride?: DocumentDensity;
}

/** Safe HTML escaper to avoid any injection inside generated printable/DOC HTML. */
function esc(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtDateIndo(dateStr?: string): string {
  if (!dateStr) return "-";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  try {
    return d.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

function slugifyFile(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "dokumen-visa-umroh"
  );
}

function buildPrintCss(
  tpl: DocDesignTemplate,
  showWatermark: boolean,
  overrides?: { fontOverride?: DocumentFontFamily; densityOverride?: DocumentDensity }
): string {
  const isModernA4 = tpl.id === "modern_a4";
  const effDensity = overrides?.densityOverride || tpl.density;
  const effFontCss = overrides?.fontOverride
    ? getDocFontCss(overrides.fontOverride, tpl.fontCss)
    : tpl.fontCss;
  const effHeadingCss = overrides?.fontOverride
    ? getDocFontCss(overrides.fontOverride, tpl.headingFontCss)
    : tpl.headingFontCss;
  const pageMargin =
    effDensity === "compact"
      ? "10mm"
      : effDensity === "spacious"
      ? "14mm 16mm"
      : "11mm 13mm";
  const bodySize =
    effDensity === "compact"
      ? "8.6pt"
      : effDensity === "spacious"
      ? "10pt"
      : "9.3pt";
  const cellPad =
    effDensity === "compact"
      ? "4px 6px"
      : effDensity === "spacious"
      ? "7px 9px"
      : "5px 7px";
  const thBg = isModernA4
    ? tpl.primary
    : tpl.tableStyle === "minimal_lines"
    ? "#ffffff"
    : tpl.primary;
  const thColor = isModernA4
    ? "#ffffff"
    : tpl.tableStyle === "minimal_lines"
    ? tpl.primary
    : "#ffffff";
  const thBorder = isModernA4
    ? "none"
    : tpl.tableStyle === "minimal_lines"
    ? `1px solid transparent; border-bottom: 2px solid ${tpl.primary}`
    : `1px solid ${tpl.primary}`;
  const tdBorder = isModernA4 || tpl.tableStyle === "minimal_lines"
    ? `none; border-bottom: 1px solid ${tpl.border}`
    : `1px solid ${tpl.border}`;
  const zebraBg = isModernA4
    ? "#F8FAFC"
    : tpl.tableStyle === "minimal_lines"
    ? "transparent"
    : tpl.softBg;

  return `
  @page {
    size: A4 portrait;
    margin: ${pageMargin};
  }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body {
    margin: 0;
    padding: 0;
    font-family: ${effFontCss};
    font-size: ${bodySize};
    line-height: ${effDensity === "compact" ? "1.34" : effDensity === "spacious" ? "1.52" : "1.42"};
    color: ${isModernA4 ? "#1E293B" : "#0f172a"};
    background: #ffffff;
  }
  .doc-sheet {
    position: relative;
    width: 100%;
    max-width: 192mm;
    margin: 0 auto;
    padding: ${tpl.headerLayout === "framed" ? "12px 14px" : "2mm 0"};
    ${tpl.headerLayout === "framed" ? `border: 3px double ${tpl.primary}; border-radius: 4px;` : ""}
  }
  ${
    showWatermark
      ? `.watermark {
          position: fixed;
          top: 44%;
          left: 50%;
          transform: translate(-50%, -50%) rotate(-30deg);
          font-size: 40pt;
          font-weight: 900;
          letter-spacing: 5px;
          color: ${tpl.primary};
          opacity: 0.08;
          border: 4px solid ${tpl.primary};
          padding: 10px 26px;
          border-radius: 10px;
          white-space: nowrap;
          pointer-events: none;
          z-index: 0;
          text-transform: uppercase;
        }`
      : ""
  }
  .content-layer { position: relative; z-index: 1; }

  /* Letterhead variants */
  .letterhead-split {
    display: table;
    width: 100%;
    border-bottom: 3px solid ${tpl.primary};
    padding-bottom: 9px;
    margin-bottom: 13px;
  }
  .letterhead-banner {
    display: table;
    width: 100%;
    background: ${tpl.primary};
    color: #ffffff;
    padding: 14px 16px;
    border-radius: ${tpl.borderRadiusPx}px;
    border-bottom: 4px solid ${tpl.accent};
    margin-bottom: 13px;
  }
  .letterhead-banner .brand-kicker { color: #e2e8f0; }
  .letterhead-banner .brand-name { color: #ffffff; }
  .letterhead-banner .brand-sub { color: #e2e8f0; }
  .letterhead-banner .letterhead-right { color: #f1f5f9; }
  .letterhead-ribbon {
    display: table;
    width: 100%;
    border-top: 5px solid ${tpl.accent};
    border-bottom: 2px solid ${tpl.primary};
    background: ${tpl.softBg};
    padding: 10px 12px;
    margin-bottom: 13px;
    border-radius: 0 0 ${tpl.borderRadiusPx}px ${tpl.borderRadiusPx}px;
  }
  .letterhead-minimal {
    display: table;
    width: 100%;
    border-bottom: 1.5px solid ${tpl.primary};
    padding-bottom: 8px;
    margin-bottom: 12px;
  }
  .letterhead-compact {
    display: table;
    width: 100%;
    background: ${tpl.softBg};
    border-left: 5px solid ${tpl.primary};
    border-bottom: 1px solid ${tpl.border};
    padding: 7px 10px;
    margin-bottom: 10px;
  }
  .letterhead-framed {
    display: table;
    width: 100%;
    border-bottom: 3px double ${tpl.primary};
    padding-bottom: 9px;
    margin-bottom: 12px;
    background: ${tpl.softBg};
    padding: 10px 12px;
  }

  .letterhead-left { display: table-cell; vertical-align: top; width: 64%; }
  .letterhead-right {
    display: table-cell;
    vertical-align: top;
    text-align: right;
    width: 36%;
    font-size: 8pt;
    color: ${tpl.textMuted};
  }
  .brand-kicker {
    font-size: 7.3pt;
    font-weight: 700;
    letter-spacing: 0.9px;
    text-transform: uppercase;
    color: ${tpl.accent};
    margin-bottom: 2px;
  }
  .brand-name {
    font-family: ${effHeadingCss};
    font-size: ${effDensity === "compact" ? "13pt" : "15pt"};
    font-weight: 800;
    color: ${tpl.primary};
    margin: 0;
  }
  .brand-sub { font-size: 8pt; color: ${tpl.textMuted}; margin: 2px 0 0; }

  .doc-title-box {
    background: ${tpl.headerLayout === "minimal_rule" ? "transparent" : tpl.softBg};
    border-left: 4px solid ${tpl.accent};
    ${tpl.headerLayout === "minimal_rule" ? `border-bottom: 1px solid ${tpl.border};` : ""}
    padding: ${effDensity === "compact" ? "6px 10px" : "8px 12px"};
    margin-bottom: ${effDensity === "compact" ? "9px" : "13px"};
    border-radius: 0 ${tpl.borderRadiusPx}px ${tpl.borderRadiusPx}px 0;
  }
  .doc-title-box h1 {
    font-family: ${effHeadingCss};
    font-size: ${effDensity === "compact" ? "10.5pt" : "11.8pt"};
    font-weight: 800;
    color: ${tpl.primary};
    margin: 0;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .doc-title-box p { font-size: 8.2pt; color: ${tpl.textMuted}; margin: 2px 0 0; }

  .meta-grid {
    width: 100%;
    border-collapse: ${isModernA4 ? "separate" : "collapse"};
    ${isModernA4 ? "border-spacing: 0 2px;" : ""}
    margin-bottom: ${effDensity === "compact" ? "9px" : "13px"};
    font-size: ${effDensity === "compact" ? "8pt" : "8.6pt"};
  }
  .meta-grid td {
    border: ${isModernA4 ? `none; border-bottom: 1px solid ${tpl.border}` : `1px solid ${tpl.border}`};
    padding: ${cellPad};
    vertical-align: top;
  }
  .meta-label {
    background: ${tpl.softBg};
    color: ${tpl.primary};
    font-weight: 700;
    width: 22%;
    font-size: 7.4pt;
    text-transform: uppercase;
    ${isModernA4 ? `border-left: 3px solid ${tpl.accent} !important;` : ""}
  }
  .meta-value { color: #0f172a; font-weight: 600; width: 28%; }

  .section-title {
    font-family: ${effHeadingCss};
    font-size: ${effDensity === "compact" ? "8.6pt" : "9.5pt"};
    font-weight: 800;
    color: ${tpl.primary};
    text-transform: uppercase;
    letter-spacing: 0.5px;
    border-bottom: 1.5px solid ${tpl.accent};
    padding-bottom: 2px;
    margin: ${effDensity === "compact" ? "10px 0 5px" : "14px 0 7px"};
  }

  table.data-table {
    width: 100%;
    border-collapse: ${isModernA4 ? "separate" : "collapse"};
    ${isModernA4 ? "border-spacing: 0;" : ""}
    margin-bottom: 9px;
    font-size: ${effDensity === "compact" ? "7.8pt" : "8.4pt"};
    font-variant-numeric: tabular-nums;
    break-inside: avoid;
  }
  table.data-table th {
    background: ${thBg};
    color: ${thColor};
    font-weight: 700;
    text-align: left;
    padding: ${cellPad};
    border: ${thBorder};
    font-size: ${effDensity === "compact" ? "7.4pt" : "7.8pt"};
    ${isModernA4 ? "text-transform: uppercase; letter-spacing: 0.03em;" : ""}
  }
  ${
    isModernA4
      ? `
  table.data-table thead th:first-child,
  table.data-table tr:first-child th:first-child { border-top-left-radius: 8px; border-bottom-left-radius: 8px; }
  table.data-table thead th:last-child,
  table.data-table tr:first-child th:last-child { border-top-right-radius: 8px; border-bottom-right-radius: 8px; }
  `
      : ""
  }
  table.data-table td {
    padding: ${cellPad};
    border: ${tdBorder};
    vertical-align: top;
    font-variant-numeric: tabular-nums;
  }
  table.data-table tr:nth-child(even) td { background: ${zebraBg}; }

  /* Itinerary Cards */
  .day-card {
    border: 1px solid ${tpl.border};
    border-left: 3.5px solid ${tpl.primary};
    border-radius: ${tpl.borderRadiusPx}px;
    margin-bottom: ${tpl.density === "compact" ? "6px" : "8px"};
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .day-card-head {
    background: ${tpl.softBg};
    border-bottom: 1px solid ${tpl.border};
    padding: ${tpl.density === "compact" ? "4px 8px" : "6px 10px"};
    display: table;
    width: 100%;
  }
  .day-badge {
    display: table-cell;
    width: 58px;
    vertical-align: middle;
    font-weight: 800;
    font-size: 8.2pt;
    color: ${tpl.primary};
  }
  .day-heading { display: table-cell; vertical-align: middle; }
  .day-title { font-family: ${tpl.headingFontCss}; font-weight: 700; font-size: 8.8pt; color: #0f172a; }
  .day-meta { font-size: 7.6pt; color: ${tpl.textMuted}; }
  .day-card-body { padding: ${tpl.density === "compact" ? "4px 9px 4px 20px" : "6px 10px 6px 24px"}; }
  .day-card-body ul { margin: 0; padding: 0; }
  .day-card-body li { font-size: 8.1pt; color: #1e293b; margin-bottom: 2px; }
  .day-highlight {
    font-size: 7.6pt;
    color: ${tpl.primary};
    background: ${tpl.softBg};
    border-top: 1px dashed ${tpl.border};
    padding: 3px 9px;
    font-weight: 700;
  }

  /* Itinerary Timeline */
  .timeline-item {
    position: relative;
    padding-left: 20px;
    margin-bottom: 9px;
    border-left: 2px solid ${tpl.accent};
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .timeline-dot {
    display: inline-block;
    background: ${tpl.primary};
    color: #ffffff;
    font-weight: 800;
    font-size: 7.4pt;
    padding: 1px 6px;
    border-radius: 99px;
    margin-bottom: 3px;
  }
  .timeline-title { font-family: ${tpl.headingFontCss}; font-size: 9pt; font-weight: 800; color: ${tpl.primary}; }
  .timeline-meta { font-size: 7.7pt; color: ${tpl.textMuted}; margin-bottom: 3px; }
  .timeline-item ul { margin: 2px 0 0; padding-left: 16px; }
  .timeline-item li { font-size: 8.1pt; margin-bottom: 1.5px; }

  .note-box {
    border: 1px solid ${tpl.border};
    border-left: 3.5px solid ${tpl.accent};
    background: ${tpl.softBg};
    padding: 7px 10px;
    font-size: 8pt;
    color: #334155;
    margin-top: 10px;
    border-radius: ${tpl.borderRadiusPx}px;
  }
  .sign-block {
    width: 100%;
    border-collapse: collapse;
    margin-top: ${tpl.density === "compact" ? "14px" : "22px"};
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .sign-block td { width: 50%; vertical-align: top; font-size: 8.4pt; padding: 4px 8px; }
  .sign-space { height: ${tpl.density === "compact" ? "34px" : "46px"}; }
  .sign-name { font-weight: 800; text-decoration: underline; color: #0f172a; }
  .footer-note {
    margin-top: 12px;
    padding-top: 6px;
    border-top: 1px dashed ${tpl.border};
    font-size: 7.4pt;
    color: ${tpl.textMuted};
    text-align: center;
  }
  @media print {
    body { background: #ffffff; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .doc-sheet { max-width: 100%; }
  }
`;
}

function wrapStandaloneHtml(
  title: string,
  bodyContent: string,
  tpl: DocDesignTemplate,
  opts?: VisaDocRenderOptions,
  forWord = false
): string {
  const showWatermark = Boolean(opts?.showWatermark);
  const wmLabel = opts?.watermarkText?.trim() || "DOKUMEN RESMI";
  const xmlNs = forWord
    ? ` xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"`
    : "";
  const wordMeta = forWord
    ? `<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->`
    : "";
  return `<!DOCTYPE html>
<html lang="id"${xmlNs}>
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  ${wordMeta}
  <style>${buildPrintCss(tpl, showWatermark, {
    fontOverride: opts?.fontOverride,
    densityOverride: opts?.densityOverride,
  })}</style>
</head>
<body>
  <div class="doc-sheet">
    ${showWatermark ? `<div class="watermark">${esc(wmLabel)}</div>` : ""}
    <div class="content-layer">
      ${bodyContent}
    </div>
  </div>
</body>
</html>`;
}

function renderLetterhead(
  record: VisaPackageRecord,
  docCodeLabel: string,
  tpl: DocDesignTemplate
): string {
  const g = record.data.general;
  const ppiuName = g.ppiuName?.trim() || "PT TAMIMA TRAVEL & UMROH OPERATIONS";
  const ppiuLicense = g.ppiuLicenseNo?.trim() || "-";
  const refNo = g.docRefNumber?.trim() || `VISA/${record.id.slice(-6).toUpperCase()}`;
  const subDate = g.submissionDate
    ? fmtDateIndo(g.submissionDate)
    : fmtDateIndo(new Date().toISOString().slice(0, 10));

  const cls =
    tpl.headerLayout === "banner"
      ? "letterhead-banner"
      : tpl.headerLayout === "ribbon"
      ? "letterhead-ribbon"
      : tpl.headerLayout === "minimal_rule"
      ? "letterhead-minimal"
      : tpl.headerLayout === "compact_strip"
      ? "letterhead-compact"
      : tpl.headerLayout === "framed"
      ? "letterhead-framed"
      : "letterhead-split";

  return `
    <div class="${cls}">
      <div class="letterhead-left">
        <div class="brand-kicker">Dokumen Persyaratan Pengajuan Visa Umroh · ${esc(tpl.shortName)}</div>
        <div class="brand-name">${esc(ppiuName)}</div>
        <div class="brand-sub">No. Izin PPIU / SK Kemenag: <strong>${esc(ppiuLicense)}</strong></div>
      </div>
      <div class="letterhead-right">
        <div><strong>${esc(docCodeLabel)}</strong></div>
        <div>No. Ref: <strong>${esc(refNo)}</strong></div>
        <div>Tgl. Dokumen: ${esc(subDate)}</div>
        <div>Status: <strong>${esc(record.status.replace(/_/g, " "))}</strong></div>
      </div>
    </div>
  `;
}

function renderSignatureBlock(
  record: VisaPackageRecord,
  showSignature: boolean
): string {
  const g = record.data.general;
  const subDate = g.submissionDate
    ? fmtDateIndo(g.submissionDate)
    : fmtDateIndo(new Date().toISOString().slice(0, 10));
  const signerName =
    g.signerName?.trim() || g.tourLeaderName?.trim() || "Direktur / Penanggung Jawab";
  const signerTitle = g.signerTitle?.trim() || "Penanggung Jawab Pengajuan Visa";
  const ppiuName = g.ppiuName?.trim() || "PT TAMIMA TRAVEL & UMROH OPERATIONS";

  const sig = showSignature
    ? `
    <table class="sign-block">
      <tr>
        <td>
          <div>Diterima / Verifikasi Provider Visa:</div>
          <div style="color:#475569;font-size:7.8pt;">${esc(g.visaProvider || "Muasasah / Kedutaan Arab Saudi")}</div>
          <div class="sign-space"></div>
          <div class="sign-name">( .................................................. )</div>
          <div style="font-size:7.8pt;color:#475569;">Cap &amp; Tanda Tangan Verifikator</div>
        </td>
        <td style="text-align:right;">
          <div>${esc(g.embassyCity || "Surabaya")}, ${esc(subDate)}</div>
          <div style="font-weight:700;">${esc(ppiuName)}</div>
          <div class="sign-space"></div>
          <div class="sign-name">${esc(signerName)}</div>
          <div style="font-size:7.8pt;color:#475569;">${esc(signerTitle)}</div>
        </td>
      </tr>
    </table>`
    : "";

  return `
    ${sig}
    <div class="footer-note">
      Dokumen resmi persyaratan pengajuan Visa Umroh · ${esc(g.agencyOrPackageName)} · ${esc(g.programDuration)}
    </div>
  `;
}

/**
 * Generates standalone A4 HTML specifically for PAKET INFO UMROH (without day-by-day itinerary).
 */
export function buildPaketInfoPrintHtml(
  record: VisaPackageRecord,
  forWord = false,
  options?: VisaDocRenderOptions
): string {
  const tpl = getDocTemplate(options?.templateId);
  const showSignature = options?.showSignature !== false;
  const { general: g, flights, hotels, transports, worships } = record.data;

  const flightRows = flights
    .map((fl, idx) => {
      const fromVal = fl.from || (fl.route.includes("-") ? fl.route.split("-")[0].trim() : "-");
      const toVal = fl.to || (fl.route.includes("-") ? fl.route.split("-")[1].trim() : "-");
      return `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${esc(fl.type === "departure" ? "Berangkat" : fl.type === "return" ? "Pulang" : "Transit")}</strong></td>
          <td>${esc(fl.carrier)}<br/><span style="color:#475569;">${esc(fl.flightNumber || "-")}</span></td>
          <td><strong>${esc(fromVal)}</strong></td>
          <td><strong>${esc(toVal)}</strong></td>
          <td>${esc(fmtDateIndo(fl.date))}</td>
          <td>ETD ${esc(fl.etd)}<br/>ETA ${esc(fl.eta)}</td>
          <td>${esc(fl.notes || "-")}</td>
        </tr>`;
    })
    .join("");

  const hotelRows = hotels
    .map(
      (ht, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${esc(ht.city)}</strong></td>
          <td><strong>${esc(ht.hotelName)}</strong></td>
          <td>${esc(fmtDateIndo(ht.checkIn))}</td>
          <td>${esc(fmtDateIndo(ht.checkOut))}</td>
          <td style="text-align:center;"><strong>${esc(ht.durationNights)} Malam</strong></td>
          <td>${esc(ht.roomInfo || "-")}</td>
        </tr>`
    )
    .join("");

  const transportRows = transports
    .map(
      (tr, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${esc(fmtDateIndo(tr.date))}<br/><span style="color:#475569;">Pkl ${esc(tr.time)}</span></td>
          <td><strong>${esc(tr.from)}</strong></td>
          <td><strong>${esc(tr.to)}</strong></td>
          <td>${esc(tr.vehicleType || "-")}</td>
          <td>${esc(tr.notes || "-")}</td>
        </tr>`
    )
    .join("");

  const worshipRows = worships
    .map(
      (w, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${esc(w.title)}</strong></td>
          <td>${esc(w.date === "Menyesuaikan" ? "Menyesuaikan" : fmtDateIndo(w.date))}<br/><span style="color:#475569;">${esc(w.time === "Menyesuaikan" ? "Menyesuaikan" : `Pkl ${w.time}`)}</span></td>
          <td>${esc(w.location || "-")}</td>
          <td>${esc(w.notes || "-")}</td>
        </tr>`
    )
    .join("");

  const body = `
    ${renderLetterhead(record, "DOKUMEN 01 · PAKET INFO", tpl)}
    <div class="doc-title-box">
      <h1>Paket Informasi Perjalanan Umroh (Syarat Pengajuan Visa)</h1>
      <p><strong>${esc(g.agencyOrPackageName)}</strong> · ${esc(g.programDuration)} · Periode ${esc(fmtDateIndo(g.startDate))} s/d ${esc(fmtDateIndo(g.endDate))}</p>
    </div>

    <table class="meta-grid">
      <tr>
        <td class="meta-label">Nama Grup / Paket</td>
        <td class="meta-value">${esc(g.agencyOrPackageName)}</td>
        <td class="meta-label">Negara Tujuan</td>
        <td class="meta-value">${esc(g.destinationCountry || "Arab Saudi (Umroh)")}</td>
      </tr>
      <tr>
        <td class="meta-label">Durasi Program</td>
        <td class="meta-value">${esc(g.programDuration)} (${record.itinerary.length} Hari)</td>
        <td class="meta-label">Provider Visa / Muasasah</td>
        <td class="meta-value">${esc(g.visaProvider || "-")}</td>
      </tr>
      <tr>
        <td class="meta-label">Periode Perjalanan</td>
        <td class="meta-value">${esc(fmtDateIndo(g.startDate))} s/d ${esc(fmtDateIndo(g.endDate))}</td>
        <td class="meta-label">Jumlah Jamaah</td>
        <td class="meta-value">${esc(g.totalPax)} Pax (Dewasa: ${esc(g.adultPax)}, Anak: ${esc(g.childPax)}, Bayi: ${esc(g.infantPax)})</td>
      </tr>
      <tr>
        <td class="meta-label">Tour Leader</td>
        <td class="meta-value">${esc(g.tourLeaderName || "-")} ${g.tourLeaderPhone ? `(${esc(g.tourLeaderPhone)})` : ""}</td>
        <td class="meta-label">Muthawwif</td>
        <td class="meta-value">${esc(g.muthawwifName || "-")}</td>
      </tr>
      <tr>
        <td class="meta-label">Kontak Darurat</td>
        <td class="meta-value">${esc(g.emergencyContact || "-")}</td>
        <td class="meta-label">Lampiran Terkait</td>
        <td class="meta-value">Dokumen 02 — Itinerary Harian (${record.itinerary.length} Hari)</td>
      </tr>
    </table>

    <div class="section-title">1. Jadwal Penerbangan (Flight Schedule)</div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width:26px;text-align:center;">No</th>
          <th style="width:66px;">Arah</th>
          <th style="width:86px;">Maskapai / No.</th>
          <th style="width:102px;">Start (Asal)</th>
          <th style="width:102px;">End (Tujuan)</th>
          <th style="width:90px;">Tanggal</th>
          <th style="width:74px;">ETD / ETA</th>
          <th>Keterangan</th>
        </tr>
      </thead>
      <tbody>
        ${flightRows || `<tr><td colspan="8" style="text-align:center;color:#64748b;">Belum ada jadwal penerbangan.</td></tr>`}
      </tbody>
    </table>

    <div class="section-title">2. Akomodasi &amp; Hotel</div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width:26px;text-align:center;">No</th>
          <th style="width:102px;">Kota</th>
          <th style="width:150px;">Nama Hotel</th>
          <th style="width:92px;">Check In</th>
          <th style="width:92px;">Check Out</th>
          <th style="width:62px;text-align:center;">Durasi</th>
          <th>Keterangan Kamar / Fasilitas</th>
        </tr>
      </thead>
      <tbody>
        ${hotelRows || `<tr><td colspan="7" style="text-align:center;color:#64748b;">Belum ada data hotel.</td></tr>`}
      </tbody>
    </table>

    <div class="section-title">3. Rute Transportasi &amp; City Tour</div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width:26px;text-align:center;">No</th>
          <th style="width:94px;">Tanggal &amp; Jam</th>
          <th style="width:118px;">Rute Start (Asal)</th>
          <th style="width:118px;">Rute End (Tujuan)</th>
          <th style="width:108px;">Armada</th>
          <th>Keterangan</th>
        </tr>
      </thead>
      <tbody>
        ${transportRows || `<tr><td colspan="6" style="text-align:center;color:#64748b;">Belum ada rute transportasi.</td></tr>`}
      </tbody>
    </table>

    <div class="section-title">4. Jadwal Ibadah Utama &amp; Ziarah Raudhah</div>
    <table class="data-table">
      <thead>
        <tr>
          <th style="width:26px;text-align:center;">No</th>
          <th style="width:128px;">Agenda Ibadah</th>
          <th style="width:102px;">Tanggal &amp; Jam</th>
          <th style="width:146px;">Lokasi</th>
          <th>Catatan</th>
        </tr>
      </thead>
      <tbody>
        ${worshipRows || `<tr><td colspan="5" style="text-align:center;color:#64748b;">Belum ada jadwal ibadah.</td></tr>`}
      </tbody>
    </table>

    ${
      g.notes
        ? `<div class="note-box"><strong>Catatan Pengajuan Visa:</strong> ${esc(g.notes)}</div>`
        : ""
    }

    ${renderSignatureBlock(record, showSignature)}
  `;

  return wrapStandaloneHtml(
    `Paket Info Visa Umroh - ${g.agencyOrPackageName}`,
    body,
    tpl,
    options,
    forWord
  );
}

/**
 * Generates standalone A4 HTML specifically for ITINERARY / JADWAL AGENDA JAMAAH
 * with 3 optional layout styles: cards | table | timeline.
 */
export function buildItineraryPrintHtml(
  record: VisaPackageRecord,
  forWord = false,
  options?: VisaDocRenderOptions
): string {
  const tpl = getDocTemplate(options?.templateId);
  const layout: DocLayoutStyle = options?.itineraryLayout || "cards";
  const showSignature = options?.showSignature !== false;
  const g = record.data.general;
  const fDep = record.data.flights[0];
  const fRet = record.data.flights[record.data.flights.length - 1];

  let scheduleHtml = "";
  if (record.itinerary.length === 0) {
    scheduleHtml = `<div class="note-box">Belum ada jadwal agenda harian yang diisi.</div>`;
  } else if (layout === "table") {
    const rows = record.itinerary
      .map(
        (item) => `
          <tr>
            <td style="text-align:center;font-weight:800;white-space:nowrap;">H${esc(item.day)}</td>
            <td style="white-space:nowrap;"><strong>${esc(item.dayName)}</strong><br/><span style="color:#475569;font-size:7.6pt;">${esc(item.dateStr)}</span></td>
            <td><strong>${esc(item.city)}</strong></td>
            <td>
              <strong>${esc(item.title)}</strong>
              <ul style="margin:3px 0 0;padding-left:14px;">
                ${item.activities
                  .filter((a) => a.trim().length > 0)
                  .map((act) => `<li style="margin-bottom:1px;">${esc(act)}</li>`)
                  .join("")}
              </ul>
              ${item.highlights ? `<div style="margin-top:2px;font-size:7.5pt;color:${tpl.primary};font-weight:700;">★ ${esc(item.highlights)}</div>` : ""}
            </td>
            <td style="font-size:7.7pt;">${esc(item.meals || "-")}</td>
          </tr>`
      )
      .join("");
    scheduleHtml = `
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:36px;text-align:center;">Hari</th>
            <th style="width:94px;">Tanggal</th>
            <th style="width:105px;">Kota / Rute</th>
            <th>Agenda &amp; Rincian Kegiatan</th>
            <th style="width:96px;">Konsumsi</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  } else if (layout === "timeline") {
    scheduleHtml = record.itinerary
      .map(
        (item) => `
        <div class="timeline-item">
          <div class="timeline-dot">HARI ${esc(item.day)} · ${esc(item.dayName)}, ${esc(item.dateStr)}</div>
          <div class="timeline-title">${esc(item.title)}</div>
          <div class="timeline-meta">Lokasi: <strong>${esc(item.city)}</strong> · Konsumsi: ${esc(item.meals || "-")}${item.highlights ? ` · ★ ${esc(item.highlights)}` : ""}</div>
          <ul>
            ${item.activities
              .filter((a) => a.trim().length > 0)
              .map((act) => `<li>${esc(act)}</li>`)
              .join("")}
          </ul>
        </div>`
      )
      .join("");
  } else {
    scheduleHtml = record.itinerary
      .map(
        (item) => `
        <div class="day-card">
          <div class="day-card-head">
            <div class="day-badge">HARI ${esc(item.day)}</div>
            <div class="day-heading">
              <div class="day-title">${esc(item.dayName)}, ${esc(item.dateStr)} — ${esc(item.title)}</div>
              <div class="day-meta">Lokasi: <strong>${esc(item.city)}</strong> · Konsumsi: ${esc(item.meals || "-")}</div>
            </div>
          </div>
          <div class="day-card-body">
            <ul>
              ${item.activities
                .filter((a) => a.trim().length > 0)
                .map((act) => `<li>${esc(act)}</li>`)
                .join("")}
            </ul>
          </div>
          ${
            item.highlights
              ? `<div class="day-highlight">Highlight: ${esc(item.highlights)}</div>`
              : ""
          }
        </div>`
      )
      .join("");
  }

  const body = `
    ${renderLetterhead(record, "DOKUMEN 02 · ITINERARY", tpl)}
    <div class="doc-title-box">
      <h1>Itinerary / Jadwal Agenda Harian Jamaah Umroh</h1>
      <p><strong>${esc(g.agencyOrPackageName)}</strong> · ${esc(g.programDuration)} · Total ${record.itinerary.length} Hari Agenda (${layout === "table" ? "Format Tabel" : layout === "timeline" ? "Format Timeline" : "Format Kartu"})</p>
    </div>

    <table class="meta-grid">
      <tr>
        <td class="meta-label">Nama Grup / Paket</td>
        <td class="meta-value">${esc(g.agencyOrPackageName)}</td>
        <td class="meta-label">Periode Tour</td>
        <td class="meta-value">${esc(fmtDateIndo(g.startDate))} s/d ${esc(fmtDateIndo(g.endDate))}</td>
      </tr>
      <tr>
        <td class="meta-label">Total Peserta</td>
        <td class="meta-value">${esc(g.totalPax)} Pax</td>
        <td class="meta-label">Pembimbing / TL</td>
        <td class="meta-value">${esc(g.tourLeaderName || "-")} ${g.muthawwifName ? `· ${esc(g.muthawwifName)}` : ""}</td>
      </tr>
      <tr>
        <td class="meta-label">Referensi Penerbangan</td>
        <td class="meta-value" colspan="3">
          ${fDep ? `Berangkat: ${esc(fDep.carrier)} ${esc(fDep.flightNumber)} (${esc(fDep.from || fDep.route)} → ${esc(fDep.to || "")}, ${esc(fmtDateIndo(fDep.date))} ${esc(fDep.etd)}-${esc(fDep.eta)})` : "-"}
          ${fRet && fRet !== fDep ? ` &nbsp;|&nbsp; Pulang: ${esc(fRet.carrier)} ${esc(fRet.flightNumber)} (${esc(fRet.from || fRet.route)} → ${esc(fRet.to || "")}, ${esc(fmtDateIndo(fRet.date))} ${esc(fRet.etd)}-${esc(fRet.eta)})` : ""}
        </td>
      </tr>
    </table>

    <div class="section-title">Susunan Agenda Perjalanan Harian (Day-by-Day)</div>
    ${scheduleHtml}

    <div class="note-box">
      <strong>Catatan:</strong> Jadwal dapat menyesuaikan kondisi lapangan, regulasi otoritas Arab Saudi, maskapai penerbangan, serta persetujuan Tasreh resmi Muasasah / Aplikasi Nusuk untuk Ziarah Raudhah.
    </div>

    ${renderSignatureBlock(record, showSignature)}
  `;

  return wrapStandaloneHtml(
    `Itinerary Umroh - ${g.agencyOrPackageName}`,
    body,
    tpl,
    options,
    forWord
  );
}

/**
 * Isolated print helper using a hidden iframe so printing works cleanly inside
 * sandboxed iframes without calling window.open or printing the whole ERP UI.
 */
export function printHtmlDocument(html: string): boolean {
  try {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      return false;
    }

    doc.open();
    doc.write(html);
    doc.close();

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1200);
      }
    };

    setTimeout(triggerPrint, 180);
    return true;
  } catch {
    return false;
  }
}

/** Downloads a Word-compatible `.doc` file (opens natively in MS Word / LibreOffice / Google Docs). */
export function downloadWordDoc(html: string, filenameBase: string) {
  const blob = new Blob(["\uFEFF", html], {
    type: "application/msword;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slugifyFile(filenameBase)}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Downloads a standalone print-ready `.html` file. */
export function downloadStandaloneHtml(html: string, filenameBase: string) {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slugifyFile(filenameBase)}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function makeVisaDocFilename(
  record: VisaPackageRecord,
  kind: "paket-info" | "itinerary"
): string {
  const pkgSlug = slugifyFile(record.data.general.agencyOrPackageName);
  const datePart = record.data.general.startDate || new Date().toISOString().slice(0, 10);
  return `${kind === "paket-info" ? "paket-info-visa-umroh" : "itinerary-jamaah-umroh"}-${pkgSlug}-${datePart}`;
}
