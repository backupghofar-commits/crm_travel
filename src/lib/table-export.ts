export type TableExportCell = string | number | boolean | null | undefined;

export interface TableExportPayload {
  filename: string;
  sheetName?: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: TableExportCell[][];
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel CWE-1236).
 * Preserves pure JavaScript numbers as numbers; prefixes potentially dangerous string values with `'`.
 */
export function sanitizeSpreadsheetCell(value: TableExportCell): {
  kind: "Number" | "String";
  raw: string | number;
} {
  if (value === null || value === undefined) {
    return { kind: "String", raw: "" };
  }
  if (typeof value === "number") {
    if (Number.isFinite(value)) {
      return { kind: "Number", raw: value };
    }
    return { kind: "String", raw: "" };
  }
  if (typeof value === "boolean") {
    return { kind: "String", raw: value ? "TRUE" : "FALSE" };
  }
  const str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    return { kind: "String", raw: `'${str}` };
  }
  return { kind: "String", raw: str };
}

export function sanitizeExportFilename(name: string, fallback = "tamima-export"): string {
  const cleaned = String(name || "")
    .trim()
    .replace(/[\s\\/:*?"<>|]+/g, "-")
    .replace(/-+/g, "-");
  return cleaned || fallback;
}

function escapeCsvField(raw: string | number): string {
  const s = String(raw);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeSheetName(name?: string): string {
  const cleaned = String(name || "Data")
    .replace(/[\\/:*?[\]]+/g, " ")
    .trim()
    .slice(0, 31);
  return cleaned || "Data";
}

export function buildCsvContent(payload: TableExportPayload): string {
  const lines: string[] = [];
  lines.push(
    payload.headers
      .map((h) => escapeCsvField(sanitizeSpreadsheetCell(h).raw))
      .join(",")
  );
  for (const row of payload.rows) {
    const cells = payload.headers.map((_, idx) => {
      const sanitized = sanitizeSpreadsheetCell(row[idx]);
      return escapeCsvField(sanitized.raw);
    });
    lines.push(cells.join(","));
  }
  // UTF-8 BOM ensures Excel opens Indonesian / UTF-8 characters without mojibake
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildExcelXmlContent(payload: TableExportPayload): string {
  const sheet = escapeXml(sanitizeSheetName(payload.sheetName || payload.title || "Data"));
  const colCount = Math.max(1, payload.headers.length);

  const metaRows: string[] = [];
  if (payload.title) {
    const safeTitle = sanitizeSpreadsheetCell(payload.title).raw;
    metaRows.push(
      `<Row><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Title"><Data ss:Type="String">${escapeXml(
        safeTitle
      )}</Data></Cell></Row>`
    );
  }
  if (payload.subtitle) {
    const safeSub = sanitizeSpreadsheetCell(payload.subtitle).raw;
    metaRows.push(
      `<Row><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Subtitle"><Data ss:Type="String">${escapeXml(
        safeSub
      )}</Data></Cell></Row>`
    );
  }
  if (metaRows.length > 0) {
    metaRows.push(`<Row/>`);
  }

  const headerCells = payload.headers
    .map((h) => {
      const safe = sanitizeSpreadsheetCell(h).raw;
      return `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(safe)}</Data></Cell>`;
    })
    .join("");
  const headerRow = `<Row>${headerCells}</Row>`;

  const dataRows = payload.rows
    .map((row) => {
      const cells = payload.headers
        .map((_, idx) => {
          const { kind, raw } = sanitizeSpreadsheetCell(row[idx]);
          return `<Cell ss:StyleID="${kind === "Number" ? "Num" : "Cell"}"><Data ss:Type="${kind}">${escapeXml(
            raw
          )}</Data></Cell>`;
        })
        .join("");
      return `<Row>${cells}</Row>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Title"><Font ss:Bold="1" ss:Size="13" ss:Color="#002B8F"/></Style>
  <Style ss:ID="Subtitle"><Font ss:Size="9.5" ss:Color="#64748B"/></Style>
  <Style ss:ID="Header"><Interior ss:Color="#002B8F" ss:Pattern="Solid"/><Font ss:Bold="1" ss:Color="#FFFFFF" ss:Size="10"/><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style>
  <Style ss:ID="Cell"><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style>
  <Style ss:ID="Num"><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders><Alignment ss:Horizontal="Right" ss:Vertical="Center"/></Style>
 </Styles>
 <Worksheet ss:Name="${sheet}">
  <Table>
   ${metaRows.join("")}
   ${headerRow}
   ${dataRows}
  </Table>
 </Worksheet>
</Workbook>`;
}

function triggerBlobDownload(content: string, mimeType: string, fullFilename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fullFilename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTableAsCsv(payload: TableExportPayload): string {
  const base = sanitizeExportFilename(payload.filename);
  const fullName = base.toLowerCase().endsWith(".csv") ? base : `${base}.csv`;
  const csv = buildCsvContent(payload);
  triggerBlobDownload(csv, "text/csv;charset=utf-8", fullName);
  return fullName;
}

export function downloadTableAsExcel(payload: TableExportPayload): string {
  const base = sanitizeExportFilename(payload.filename);
  const fullName = base.toLowerCase().endsWith(".xls") ? base : `${base}.xls`;
  const xml = buildExcelXmlContent(payload);
  triggerBlobDownload(xml, "application/vnd.ms-excel;charset=utf-8", fullName);
  return fullName;
}
