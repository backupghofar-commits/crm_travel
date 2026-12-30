import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { sanitizeExportFilename, sanitizeSpreadsheetCell } from "./table-export.ts";

export type AuditSource = "ACCOUNTING" | "HHR" | "TRAVEL_DOCS";
export type AuditSourceFilter = "ALL" | AuditSource;

export interface AccountingAuditLike {
  id: number;
  entityType: string;
  entityId: number | null;
  action: string;
  actorUid?: string | null;
  actorEmail?: string | null;
  reason?: string | null;
  beforeJson?: string | null;
  afterJson?: string | null;
  createdAt: Date | string;
}

export interface HhrAuditLike {
  id: number;
  event: string;
  entityType?: string | null;
  entityId?: number | null;
  bookingCode?: string | null;
  ticketNumber?: string | null;
  passengerName?: string | null;
  actor: string;
  gate?: string | null;
  result?: string | null;
  detail?: string | null;
  createdAt: Date | string;
}

export interface TravelDocAuditLike {
  id: number;
  entityType: string;
  entityId: number;
  version?: number | null;
  action: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  actorEmail?: string | null;
  actorUid?: string | null;
  actorRole?: string | null;
  summary: string;
  createdAt: Date | string;
}

export interface UnifiedAuditRow {
  key: string;
  source: AuditSource;
  sourceId: number;
  createdAt: string; // ISO string
  event: string;
  entityType: string;
  entityId: number | null;
  reference: string | null;
  actor: string;
  result: string | null;
  detail: string;
}

export interface UnifiedAuditFilter {
  source?: AuditSourceFilter;
  fromDate?: string;
  toDate?: string;
  action?: string;
  entityType?: string;
  actor?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface UnifiedAuditResult {
  items: UnifiedAuditRow[];
  allFilteredCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  summary: {
    total: number;
    bySource: {
      ACCOUNTING: number;
      HHR: number;
      TRAVEL_DOCS: number;
    };
    uniqueActors: number;
    topActions: Array<{ action: string; count: number }>;
  };
  facetOptions: {
    actions: string[];
    entityTypes: string[];
  };
}

function toIso(d: Date | string | null | undefined): string {
  if (!d) return "";
  if (d instanceof Date) {
    return Number.isFinite(d.getTime()) ? d.toISOString() : "";
  }
  const s = String(d).trim();
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : s;
}

function shortText(val: string | null | undefined, max = 280): string {
  const s = String(val ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function normalizeAccountingAuditRow(row: AccountingAuditLike): UnifiedAuditRow {
  const ref = row.entityId != null ? `${row.entityType}#${row.entityId}` : null;
  const actor = String(row.actorEmail || row.actorUid || "system").trim();
  const detail = shortText(row.reason) || (row.afterJson ? "State snapshot recorded" : "—");
  return {
    key: `ACCOUNTING:${row.id}`,
    source: "ACCOUNTING",
    sourceId: row.id,
    createdAt: toIso(row.createdAt),
    event: String(row.action || "UNKNOWN").toUpperCase(),
    entityType: String(row.entityType || "UNKNOWN").toUpperCase(),
    entityId: row.entityId ?? null,
    reference: ref,
    actor,
    result: "RECORDED",
    detail,
  };
}

export function normalizeHhrAuditRow(row: HhrAuditLike): UnifiedAuditRow {
  const refParts = [row.bookingCode, row.ticketNumber].filter((v) => v && String(v).trim());
  const detailParts = [
    row.passengerName ? `Pax: ${row.passengerName}` : "",
    row.gate ? `Gate: ${row.gate}` : "",
    row.detail ? String(row.detail) : "",
  ].filter(Boolean);
  return {
    key: `HHR:${row.id}`,
    source: "HHR",
    sourceId: row.id,
    createdAt: toIso(row.createdAt),
    event: String(row.event || "UNKNOWN").toUpperCase(),
    entityType: String(row.entityType || "HHR").toUpperCase(),
    entityId: row.entityId ?? null,
    reference: refParts.length ? refParts.join(" / ") : row.entityId != null ? `HHR#${row.entityId}` : null,
    actor: String(row.actor || "system").trim(),
    result: row.result ? String(row.result).toUpperCase() : null,
    detail: shortText(detailParts.join(" · ")) || "—",
  };
}

export function normalizeTravelDocAuditRow(row: TravelDocAuditLike): UnifiedAuditRow {
  const transition =
    row.previousStatus || row.newStatus
      ? `${row.previousStatus || "—"} → ${row.newStatus || "—"}`
      : null;
  const ref = `${row.entityType}#${row.entityId}${row.version != null ? ` v${row.version}` : ""}`;
  const actorBase = String(row.actorEmail || row.actorUid || "system").trim();
  const actor = row.actorRole ? `${actorBase} (${row.actorRole})` : actorBase;
  return {
    key: `TRAVEL_DOCS:${row.id}`,
    source: "TRAVEL_DOCS",
    sourceId: row.id,
    createdAt: toIso(row.createdAt),
    event: String(row.action || "UNKNOWN").toUpperCase(),
    entityType: String(row.entityType || "TRAVEL_DOC").toUpperCase(),
    entityId: row.entityId,
    reference: ref,
    actor,
    result: transition,
    detail: shortText(row.summary) || "—",
  };
}

export function filterUnifiedAuditRows(
  allRows: readonly UnifiedAuditRow[],
  rawFilter: UnifiedAuditFilter
): UnifiedAuditRow[] {
  const source = rawFilter.source && rawFilter.source !== "ALL" ? rawFilter.source : "ALL";
  const fromDate = rawFilter.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(rawFilter.fromDate) ? rawFilter.fromDate : "";
  const toDate = rawFilter.toDate && /^\d{4}-\d{2}-\d{2}$/.test(rawFilter.toDate) ? rawFilter.toDate : "";
  const action = String(rawFilter.action || "").trim().toUpperCase();
  const entityType = String(rawFilter.entityType || "").trim().toUpperCase();
  const actor = String(rawFilter.actor || "").trim().toLowerCase();
  const search = String(rawFilter.search || "").trim().toLowerCase();

  return allRows
    .filter((r) => {
      if (source !== "ALL" && r.source !== source) return false;
      const day = r.createdAt.slice(0, 10);
      if (fromDate && day && day < fromDate) return false;
      if (toDate && day && day > toDate) return false;
      if (action && action !== "ALL" && r.event !== action) return false;
      if (entityType && entityType !== "ALL" && r.entityType !== entityType) return false;
      if (actor && !r.actor.toLowerCase().includes(actor)) return false;
      if (search) {
        const hay = `${r.source} ${r.event} ${r.entityType} ${r.reference || ""} ${r.actor} ${r.result || ""} ${r.detail}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.sourceId - a.sourceId);
}

export function filterAndPaginateUnifiedAudit(
  allRows: readonly UnifiedAuditRow[],
  rawFilter: UnifiedAuditFilter
): UnifiedAuditResult {
  const filtered = filterUnifiedAuditRows(allRows, rawFilter);
  const bySource = { ACCOUNTING: 0, HHR: 0, TRAVEL_DOCS: 0 };
  const actorSet = new Set<string>();
  const actionCounts = new Map<string, number>();

  for (const r of filtered) {
    bySource[r.source] += 1;
    if (r.actor) actorSet.add(r.actor.toLowerCase());
    actionCounts.set(r.event, (actionCounts.get(r.event) || 0) + 1);
  }

  const topActions = Array.from(actionCounts.entries())
    .map(([action, count]) => ({ action, count }))
    .sort((a, b) => b.count - a.count || a.action.localeCompare(b.action))
    .slice(0, 6);

  const actions = Array.from(new Set(allRows.map((r) => r.event))).sort();
  const entityTypes = Array.from(new Set(allRows.map((r) => r.entityType))).sort();

  const pageSize = Math.max(1, Math.min(200, Math.floor(Number(rawFilter.pageSize) || 25)));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, Math.floor(Number(rawFilter.page) || 1)));
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    items,
    allFilteredCount: total,
    page,
    pageSize,
    totalPages,
    startIndex: total === 0 ? 0 : start + 1,
    endIndex: Math.min(total, start + items.length),
    summary: {
      total,
      bySource,
      uniqueActors: actorSet.size,
      topActions,
    },
    facetOptions: {
      actions,
      entityTypes,
    },
  };
}

export function buildUnifiedAuditCsv(rows: readonly UnifiedAuditRow[]): string {
  const headers = ["Timestamp (UTC)", "Source", "Event / Action", "Entity Type", "Reference", "Actor", "Outcome", "Detail"];
  const esc = (v: string | number | null | undefined): string => {
    const clean = sanitizeSpreadsheetCell(v);
    if (clean.kind === "Number") return String(clean.raw);
    return `"${String(clean.raw ?? "").replace(/"/g, '""')}"`;
  };
  const lines = [
    headers.map(esc).join(","),
    ...rows.map((r) =>
      [r.createdAt, r.source, r.event, r.entityType, r.reference || "-", r.actor, r.result || "-", r.detail]
        .map(esc)
        .join(",")
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export async function buildUnifiedAuditXlsxBuffer(
  rows: readonly UnifiedAuditRow[],
  filter: UnifiedAuditFilter
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TAMIMA Business Operations";
  wb.created = new Date();

  const ws = wb.addWorksheet("Unified Audit Log");
  ws.addRow(["Unified Audit Trail Report (Admin Only)"]);
  ws.getRow(1).font = { bold: true, size: 13, color: { argb: "FF0F2547" } };
  ws.addRow([
    `Source: ${filter.source || "ALL"} | Period: ${filter.fromDate || "ALL"} to ${filter.toDate || "ALL"} | Rows: ${rows.length}`,
  ]);
  ws.getRow(2).font = { italic: true, size: 9, color: { argb: "FF475569" } };
  ws.addRow([]);

  const headers = ["Timestamp (UTC)", "Source", "Event / Action", "Entity Type", "Reference", "Actor", "Outcome", "Detail"];
  const headerRow = ws.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2547" } };
  });

  for (const r of rows) {
    const vals = [r.createdAt, r.source, r.event, r.entityType, r.reference || "-", r.actor, r.result || "-", r.detail];
    ws.addRow(vals.map((v) => sanitizeSpreadsheetCell(v).raw));
  }

  const widths = [22, 14, 22, 18, 22, 26, 16, 46];
  widths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  const ab = await wb.xlsx.writeBuffer();
  return Buffer.from(ab as ArrayBuffer);
}

function pdfSafe(input: unknown): string {
  return String(input ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function buildUnifiedAuditPdfBuffer(
  rows: readonly UnifiedAuditRow[],
  filter: UnifiedAuditFilter,
  companyName = "TAMIMA BUSINESS OPERATIONS"
): Promise<Uint8Array> {
  const MAX_PDF_ROWS = 500;
  const visible = rows.slice(0, MAX_PDF_ROWS);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.059, 0.145, 0.278);
  const orange = rgb(0.922, 0.424, 0.086);
  const ink = rgb(0.11, 0.14, 0.2);
  const muted = rgb(0.42, 0.47, 0.55);
  const stripe = rgb(0.96, 0.97, 0.99);
  const white = rgb(1, 1, 1);

  const W = 841.89;
  const H = 595.28;
  const M = 28;
  const CW = W - M * 2;
  const cols = [
    { label: "Timestamp", width: 92 },
    { label: "Source", width: 64 },
    { label: "Event", width: 100 },
    { label: "Entity", width: 78 },
    { label: "Reference", width: 88 },
    { label: "Actor", width: 112 },
    { label: "Outcome", width: 62 },
    { label: "Detail", width: CW - 596 },
  ];

  let page = doc.addPage([W, H]);
  let y = H - 30;

  const drawHeader = () => {
    page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: navy });
    page.drawRectangle({ x: 0, y: H - 68, width: W, height: 4, color: orange });
    page.drawText(pdfSafe(companyName).toUpperCase().slice(0, 60), { x: M, y: H - 25, size: 11, font: fontBold, color: white });
    page.drawText("Unified Audit Trail Report", { x: M, y: H - 45, size: 13.5, font: fontBold, color: white });
    page.drawText("ADMIN CONFIDENTIAL", { x: W - M - 135, y: H - 25, size: 8.5, font: fontBold, color: orange });
    page.drawText(
      pdfSafe(`Source: ${filter.source || "ALL"} | Period: ${filter.fromDate || "ALL"} to ${filter.toDate || "ALL"}`),
      { x: W - M - 235, y: H - 45, size: 8, font, color: rgb(0.84, 0.88, 0.94) }
    );
    y = H - 88;
    page.drawRectangle({ x: M, y: y - 15, width: CW, height: 18, color: rgb(0.12, 0.22, 0.36) });
    let cx = M;
    for (const c of cols) {
      page.drawText(c.label, { x: cx + 3, y: y - 9, size: 7, font: fontBold, color: white });
      cx += c.width;
    }
    y -= 18;
  };

  drawHeader();

  for (let i = 0; i < visible.length; i++) {
    if (y < 38) {
      page = doc.addPage([W, H]);
      drawHeader();
    }
    const r = visible[i];
    if (i % 2 === 1) {
      page.drawRectangle({ x: M, y: y - 13, width: CW, height: 15, color: stripe });
    }
    const vals = [
      r.createdAt.replace("T", " ").slice(0, 19),
      r.source,
      r.event,
      r.entityType,
      r.reference || "-",
      r.actor,
      r.result || "-",
      r.detail,
    ];
    let cx = M;
    vals.forEach((v, idx) => {
      const colW = cols[idx].width;
      const maxChars = Math.max(8, Math.floor(colW / 4.1));
      page.drawText(pdfSafe(v).slice(0, maxChars), {
        x: cx + 3,
        y: y - 9,
        size: 6.5,
        font,
        color: ink,
      });
      cx += colW;
    });
    y -= 15;
  }

  const footer =
    rows.length > MAX_PDF_ROWS
      ? `Showing latest ${MAX_PDF_ROWS} of ${rows.length} matching events. Export CSV or XLSX for complete dataset.`
      : `Total matching events: ${rows.length}`;
  page.drawText(pdfSafe(footer), { x: M, y: 18, size: 7.5, font, color: muted });

  return doc.save();
}

export function unifiedAuditExportFilename(ext: "csv" | "xlsx" | "pdf", source: AuditSourceFilter): string {
  const tag = String(source || "all").toLowerCase();
  return `${sanitizeExportFilename(`tamima-audit-${tag}`, "tamima-audit")}.${ext}`;
}
