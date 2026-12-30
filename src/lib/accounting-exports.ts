import ExcelJS from "exceljs";
import type { Phase5ReportPayload } from "../server/services/accounting-reports-service.ts";
import type { CashReceiptSnapshot, InvoiceSnapshot } from "./invoice.ts";
import {
  formatStatementDescription,
  resolveDefaultLedgerSignatories,
  type LedgerSignatories,
  type StatementFilterState,
  type StatementLedgerRow,
  type StatementSummary,
} from "./statement-calc.ts";

export type FeeLedgerExportRow = {
  id: number;
  feeNumber: string;
  transactionDate: string;
  bookingReference: string;
  paymentNumber: string;
  direction: string;
  feeBearer: string;
  feeCategory: string;
  settlementModel: string;
  currency: string;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  fxRate: number;
  idrAmount: number;
  coaCode: string;
  coaName: string;
  journalNumber: string;
  evidenceRef: string;
  clientAuthRef: string;
  status: string;
  notes: string;
};

function safeSheetText(val: unknown): string {
  const s = String(val ?? "");
  return /^[=+\-@\t\r]/.test(s) && s !== "-" ? `'${s}` : s;
}

function styleHeaderRow(row: ExcelJS.Row, fillHex = "FF0F172A"): void {
  row.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillHex } };
  row.alignment = { vertical: "middle", horizontal: "left" };
  row.height = 22;
}

function applyThinBorders(row: ExcelJS.Row, colCount: number): void {
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.border = {
      top: { style: "thin", color: { argb: "FFE2E8F0" } },
      bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
      left: { style: "thin", color: { argb: "FFE2E8F0" } },
      right: { style: "thin", color: { argb: "FFE2E8F0" } },
    };
  }
}

export async function buildClientInvoiceXlsxBuffer(
  invoice: InvoiceSnapshot,
  documentNumber: string
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = invoice.sellerName || "TAMIMA Finance";
  wb.created = new Date();
  const ws = wb.addWorksheet("Client Invoice", { views: [{ state: "frozen", ySplit: 1 }] });

  ws.columns = [
    { key: "c1", width: 8 },
    { key: "c2", width: 42 },
    { key: "c3", width: 10 },
    { key: "c4", width: 12 },
    { key: "c5", width: 14 },
    { key: "c6", width: 14 },
    { key: "c7", width: 10 },
    { key: "c8", width: 16 },
    { key: "c9", width: 12 },
    { key: "c10", width: 18 },
  ];

  const titleRow = ws.addRow(["OFFICIAL CLIENT INVOICE", documentNumber]);
  titleRow.font = { bold: true, size: 13 };
  ws.addRow(["Seller", safeSheetText(invoice.sellerLegalName || invoice.sellerName), "", "Invoice Date", safeSheetText(invoice.invoiceDate)]);
  ws.addRow(["Customer / Agent", safeSheetText(invoice.customerCompany || invoice.billToName || invoice.customerName), "", "Due Date", safeSheetText(invoice.dueDate)]);
  ws.addRow(["Booking Reference", safeSheetText(invoice.bookingReference), "", "Currency", safeSheetText(invoice.fxPair)]);
  ws.addRow(["FX Rate to IDR", invoice.fxRate, "", "HCN / Resv No.", safeSheetText(invoice.hcnResvNumber || "-")]);
  ws.addRow([]);

  const hdr = ws.addRow([
    "NO",
    "ITEM / DESCRIPTION",
    "QTY",
    "UNIT",
    "CHECK IN",
    "CHECK OUT",
    "DAY",
    `UNIT PRICE (${invoice.fxPair})`,
    "DISC %",
    `LINE TOTAL (${invoice.fxPair})`,
  ]);
  styleHeaderRow(hdr);

  invoice.lineItems.forEach((line, idx) => {
    const r = ws.addRow([
      idx + 1,
      safeSheetText(line.description),
      line.quantity,
      safeSheetText(line.unit),
      safeSheetText(line.checkIn),
      safeSheetText(line.checkOut),
      line.day,
      line.price,
      line.discount,
      line.lineTotal,
    ]);
    r.getCell(8).numFmt = "#,##0.00";
    r.getCell(10).numFmt = "#,##0.00";
    applyThinBorders(r, 10);
  });

  if (Array.isArray(invoice.authorizedClientFees) && invoice.authorizedClientFees.length > 0) {
    ws.addRow([]);
    const feeHdr = ws.addRow([
      "AUTH",
      "CONTRACTUALLY AUTHORIZED CLIENT ADMIN FEES",
      "CCY",
      "FX RATE",
      "AUTH REF",
      "EVIDENCE REF",
      "",
      `FEE (${invoice.fxPair})`,
      "",
      "IDR EQUIV",
    ]);
    styleHeaderRow(feeHdr, "FF1E3A8A");
    for (const f of invoice.authorizedClientFees) {
      const r = ws.addRow([
        "FEE",
        safeSheetText(f.description || "Authorized Administrative Fee"),
        safeSheetText(f.currency),
        f.fxRateToIdr,
        safeSheetText(f.authorizationRef),
        safeSheetText(f.evidenceRef),
        "",
        f.amountInInvoiceCurrency ?? f.amount,
        "",
        f.idrAmount,
      ]);
      r.getCell(8).numFmt = "#,##0.00";
      r.getCell(10).numFmt = "#,##0";
      applyThinBorders(r, 10);
    }
  }

  ws.addRow([]);
  const grossVal = invoice.grossAmount ?? invoice.subtotal;
  const feeVal = invoice.adminFeeAmount ?? 0;
  const netVal = invoice.netAmount ?? invoice.amountForeign;

  const summaryHeader = ws.addRow(["", "PAYMENT SUMMARY BREAKDOWN", "", "", "", "", "", `AMOUNT (${invoice.fxPair})`, "", "EQUIVALENT (IDR)"]);
  styleHeaderRow(summaryHeader, "FF334155");

  const rGross = ws.addRow(["", "GROSS AMOUNT (Base Package / Service)", "", "", "", "", "", grossVal, "", Math.round(grossVal * (invoice.fxPair === "IDR" ? 1 : invoice.fxRate || 1))]);
  const rFee = ws.addRow(["", "ADMINISTRATIVE FEE (Contractually Authorized Only)", "", "", "", "", "", feeVal, "", invoice.adminFeeIdr ?? Math.round(feeVal * (invoice.fxPair === "IDR" ? 1 : invoice.fxRate || 1))]);
  const rNet = ws.addRow(["", "NET AMOUNT PAYABLE", "", "", "", "", "", netVal, "", invoice.amountIdr]);
  const rDep = ws.addRow(["", "DEPOSIT / PAID TO DATE (IDR)", "", "", "", "", "", "", "", invoice.deposit]);
  const rRem = ws.addRow(["", "REMAINING BALANCE DUE (IDR)", "", "", "", "", "", "", "", invoice.remaining]);

  for (const r of [rGross, rFee, rNet, rDep, rRem]) {
    r.getCell(8).numFmt = "#,##0.00";
    r.getCell(10).numFmt = "#,##0";
    applyThinBorders(r, 10);
  }
  rNet.font = { bold: true };
  rRem.font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function buildClientReceiptXlsxBuffer(receipt: CashReceiptSnapshot): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = receipt.sellerName || "TAMIMA Finance";
  const ws = wb.addWorksheet("Official Receipt");

  ws.columns = [
    { key: "k", width: 34 },
    { key: "v1", width: 28 },
    { key: "v2", width: 22 },
  ];

  const title = ws.addRow([
    receipt.receiptDirection === "out" ? "VENDOR PAYMENT RECEIPT" : "OFFICIAL CLIENT RECEIPT (KWITANSI)",
    receipt.receiptNumber,
    receipt.receiptDate,
  ]);
  title.font = { bold: true, size: 13 };
  ws.addRow([]);

  const hdr = ws.addRow(["FIELD", "VALUE", "IDR EQUIVALENT"]);
  styleHeaderRow(hdr);

  const fxRate = receipt.currency === "IDR" ? 1 : Number(receipt.manualRate || receipt.bookingManualRate || 1);
  const gross = receipt.grossAmount ?? receipt.amount;
  const fee = receipt.adminFeeAmount ?? 0;
  const net = receipt.netAmount ?? receipt.amount;
  const grossIdr = receipt.grossIdrAmount ?? (receipt.currency === "IDR" ? gross : Math.round(gross * fxRate));
  const feeIdr = receipt.adminFeeIdrAmount ?? (receipt.currency === "IDR" ? fee : Math.round(fee * fxRate));
  const netIdr = receipt.netIdrAmount ?? (receipt.currency === "IDR" ? net : Math.round(net * fxRate));

  const kvRows: Array<[string, string | number, string | number]> = [
    ["Received From / Party", safeSheetText(receipt.receivedFromCompany || receipt.receivedFrom), ""],
    ["Booking Reference", safeSheetText(receipt.bookingReference), ""],
    ["Invoice Reference", safeSheetText(receipt.invoiceNumber), ""],
    ["Payment Method", safeSheetText(receipt.paymentMethod), ""],
    ["Termin / Stage", safeSheetText(receipt.paymentTermin), ""],
    ["Transaction Currency", safeSheetText(receipt.currency), ""],
    ["Exchange Rate to IDR", fxRate, ""],
    ["GROSS AMOUNT", gross, grossIdr],
    ["ADMINISTRATIVE FEE (Client Authorized)", fee, feeIdr],
    ["NET AMOUNT", net, netIdr],
    ["Amount in Words", safeSheetText(receipt.amountInWords), ""],
    ["Total Contract Bill", receipt.totalBill, receipt.currency === "IDR" ? receipt.totalBill : Math.round(receipt.totalBill * fxRate)],
    ["Cumulative Paid", receipt.paidAmount, receipt.currency === "IDR" ? receipt.paidAmount : Math.round(receipt.paidAmount * fxRate)],
    ["Remaining Balance", receipt.balanceDue, receipt.currency === "IDR" ? receipt.balanceDue : Math.round(receipt.balanceDue * fxRate)],
    ["Description", safeSheetText(receipt.forPayment), ""],
  ];

  kvRows.forEach(([k, v1, v2], idx) => {
    const r = ws.addRow([k, v1, v2]);
    if (typeof v1 === "number") r.getCell(2).numFmt = receipt.currency === "IDR" ? "#,##0" : "#,##0.00";
    if (typeof v2 === "number") r.getCell(3).numFmt = "#,##0";
    if (idx >= 7 && idx <= 9) r.font = { bold: true };
    applyThinBorders(r, 3);
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

function parseDataUrlImage(
  dataUrl?: string | null
): { base64: string; extension: "png" | "jpeg" } | null {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const match = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const extRaw = match[1].toLowerCase();
  return {
    extension: extRaw === "png" ? "png" : "jpeg",
    base64: match[2].replace(/\s+/g, ""),
  };
}

function appendSignatoryBlockToSheet(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  totalCols: number,
  signatories: LedgerSignatories,
  companyProfile?: { signatureData?: string | null; stampData?: string | null }
): void {
  ws.addRow([]);
  const titleRow = ws.addRow(["AUTHORIZATION & SIGNATORIES"]);
  titleRow.font = { bold: true, size: 10, color: { argb: "FF002B8F" } };

  // Split totalCols into 3 balanced spans
  const c1Start = 1;
  const c1End = Math.max(2, Math.floor(totalCols / 3));
  const c2Start = c1End + 1;
  const c2End = Math.max(c2Start + 1, Math.floor((totalCols * 2) / 3));
  const c3Start = c2End + 1;
  const c3End = Math.max(c3Start, totalCols);

  const labelRow = ws.addRow([]);
  const spaceRow1 = ws.addRow([]);
  const spaceRow2 = ws.addRow([]);
  const spaceRow3 = ws.addRow([]);
  const nameRow = ws.addRow([]);
  const roleRow = ws.addRow([]);
  const badgeRow = ws.addRow([]);

  spaceRow1.height = 18;
  spaceRow2.height = 18;
  spaceRow3.height = 18;

  const blocks = [
    {
      start: c1Start,
      end: c1End,
      label: "RECEIVED BY",
      name: signatories.receivedByName || "-",
      role: signatories.receivedByRole || "-",
      status: "",
    },
    {
      start: c2Start,
      end: c2End,
      label: "ISSUED BY",
      name: signatories.issuedByName || "-",
      role: signatories.issuedByRole || "-",
      status: "",
    },
    {
      start: c3Start,
      end: c3End,
      label: "APPROVED BY",
      name: signatories.approvedByName || "-",
      role: signatories.approvedByRole || "-",
      status: [
        signatories.showSignature ? "SIGN: APPLIED" : "SIGN: HIDDEN",
        signatories.showStamp ? "STAMP: APPLIED" : "STAMP: HIDDEN",
      ].join(" | "),
    },
  ];

  const boxBorder: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FFCBD5E1" } };

  for (const blk of blocks) {
    for (const r of [labelRow, spaceRow1, spaceRow2, spaceRow3, nameRow, roleRow, badgeRow]) {
      if (blk.end > blk.start) {
        ws.mergeCells(r.number, blk.start, r.number, blk.end);
      }
      for (let c = blk.start; c <= blk.end; c++) {
        const cell = r.getCell(c);
        cell.border = {
          top: r === labelRow ? boxBorder : undefined,
          bottom: r === badgeRow ? boxBorder : undefined,
          left: c === blk.start ? boxBorder : undefined,
          right: c === blk.end ? boxBorder : undefined,
        };
      }
    }
    const lCell = labelRow.getCell(blk.start);
    lCell.value = safeSheetText(blk.label);
    lCell.font = { bold: true, size: 9, color: { argb: "FF475569" } };
    lCell.alignment = { horizontal: "center", vertical: "middle" };
    lCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };

    const nCell = nameRow.getCell(blk.start);
    nCell.value = safeSheetText(blk.name);
    nCell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    nCell.alignment = { horizontal: "center", vertical: "middle" };

    const rCell = roleRow.getCell(blk.start);
    rCell.value = safeSheetText(blk.role);
    rCell.font = { size: 9, color: { argb: "FF64748B" } };
    rCell.alignment = { horizontal: "center", vertical: "middle" };

    const bCell = badgeRow.getCell(blk.start);
    bCell.value = safeSheetText(blk.status || " ");
    bCell.font = { bold: Boolean(blk.status), size: 8, color: { argb: "FF047857" } };
    bCell.alignment = { horizontal: "center", vertical: "middle" };
  }

  // Safely attempt embedding company stamp/signature PNG/JPEG inside Approved by cell area
  const imgAnchorCol = Math.max(0, c3Start - 1);
  const imgAnchorRow = spaceRow1.number - 1;
  if (signatories.showStamp && companyProfile?.stampData) {
    try {
      const parsed = parseDataUrlImage(companyProfile.stampData);
      if (parsed) {
        const imgId = wb.addImage({ base64: parsed.base64, extension: parsed.extension });
        ws.addImage(imgId, {
          tl: { col: imgAnchorCol + 0.15, row: imgAnchorRow + 0.05 },
          ext: { width: 68, height: 68 },
        });
      }
    } catch {
      // Ignore malformed/unsupported image format without breaking XLSX export
    }
  }
  if (signatories.showSignature && companyProfile?.signatureData) {
    try {
      const parsed = parseDataUrlImage(companyProfile.signatureData);
      if (parsed) {
        const imgId = wb.addImage({ base64: parsed.base64, extension: parsed.extension });
        ws.addImage(imgId, {
          tl: { col: imgAnchorCol + 0.85, row: imgAnchorRow + 0.2 },
          ext: { width: 105, height: 50 },
        });
      }
    } catch {
      // Ignore malformed/unsupported image format without breaking XLSX export
    }
  }
}

export async function buildStatementXlsxBuffer(input: {
  filters: StatementFilterState;
  entries: StatementLedgerRow[];
  summary: StatementSummary;
  partyName?: string;
  companyName?: string;
  signatories?: LedgerSignatories;
  includeSignatureBlock?: boolean;
  companyProfile?: { signatureData?: string | null; stampData?: string | null };
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = input.companyName || "TAMIMA Finance";
  const isVendor = input.filters.tab === "Vendor";
  const isClient = input.filters.tab === "Client";
  const ws = wb.addWorksheet(isVendor ? "Vendor Settlement" : isClient ? "Client Statement" : "Internal Statement", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  ws.addRow([
    isVendor
      ? "VENDOR SETTLEMENT STATEMENT"
      : isClient
        ? "CLIENT STATEMENT OF ACCOUNT"
        : "INTERNAL MULTI-CURRENCY SETTLEMENT & FEE STATEMENT",
    safeSheetText(input.partyName || `All ${input.filters.tab}`),
    `Primary Ccy: ${input.summary.primaryCurrency}`,
  ]).font = { bold: true, size: 12 };
  ws.addRow([
    "Period Preset",
    safeSheetText(input.filters.datePreset),
    "Generated",
    new Date().toISOString().slice(0, 10),
  ]);
  ws.addRow([]);

  if (isVendor) {
    ws.columns = [
      { width: 12 },
      { width: 18 },
      { width: 16 },
      { width: 32 },
      { width: 10 },
      { width: 14 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 22 },
      { width: 14 },
    ];
    const hdr = ws.addRow([
      "DATE",
      "BOOKING REF",
      "PAYMENT REF",
      "DESCRIPTION",
      "CCY",
      "FX RATE",
      "GROSS SETTLEMENT",
      "ADMIN DEDUCTION",
      "NET RECEIPT",
      "IDR EQUIV",
      "TRANSFER REFERENCE",
      "STATUS",
    ]);
    styleHeaderRow(hdr, "FF115E59");
    for (const row of input.entries) {
      const gross = row.type === "BOOKING" ? row.debitAmount : (row.grossAmount ?? row.creditAmount);
      const fee = row.type === "PAYMENT" && row.feeBearer === "VENDOR" ? (row.adminFee ?? 0) : 0;
      const net =
        row.type === "PAYMENT"
          ? row.feeBearer === "VENDOR"
            ? (row.netAmount ?? Math.max(0, gross - fee))
            : gross
          : row.debitAmount;
      const r = ws.addRow([
        safeSheetText(row.date),
        safeSheetText(row.bookingRef),
        safeSheetText(row.documentNumber || "-"),
        safeSheetText(formatStatementDescription(row, "VENDOR")),
        safeSheetText(row.currency),
        row.actualRate || row.manualExchangeRate || 1,
        gross,
        fee,
        net,
        row.baseAmountIdr ?? Math.round(net * (row.actualRate || row.manualExchangeRate || 1)),
        safeSheetText(row.transferRef || row.evidenceRef || row.documentNumber || "-"),
        safeSheetText(row.status || (row.type === "BOOKING" ? "CONFIRMED" : "SETTLED")),
      ]);
      r.getCell(6).numFmt = "#,##0.0000";
      r.getCell(7).numFmt = "#,##0.00";
      r.getCell(8).numFmt = "#,##0.00";
      r.getCell(9).numFmt = "#,##0.00";
      r.getCell(10).numFmt = "#,##0";
      applyThinBorders(r, 12);
    }
  } else if (isClient) {
    ws.columns = [
      { width: 12 },
      { width: 18 },
      { width: 16 },
      { width: 34 },
      { width: 10 },
      { width: 14 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 14 },
    ];
    const hdr = ws.addRow([
      "DATE",
      "BOOKING REF",
      "DOCUMENT REF",
      "DESCRIPTION",
      "CCY",
      "FX RATE",
      "GROSS AMOUNT",
      "ADMINISTRATIVE FEE",
      "NET AMOUNT",
      "STATUS",
    ]);
    styleHeaderRow(hdr, "FF002B8F");
    for (const row of input.entries) {
      const gross = row.type === "BOOKING" ? row.debitAmount : (row.grossAmount ?? row.creditAmount);
      const fee = row.type === "PAYMENT" && row.feeBearer === "CLIENT" ? (row.adminFee ?? 0) : 0;
      const net = row.type === "PAYMENT" ? gross + fee : row.debitAmount;
      const r = ws.addRow([
        safeSheetText(row.date),
        safeSheetText(row.bookingRef),
        safeSheetText(row.documentNumber || "-"),
        safeSheetText(formatStatementDescription(row, "AGENT")),
        safeSheetText(row.currency),
        row.actualRate || row.manualExchangeRate || 1,
        gross,
        fee,
        net,
        safeSheetText(row.status || (row.type === "BOOKING" ? "CONFIRMED" : "POSTED")),
      ]);
      r.getCell(6).numFmt = "#,##0.0000";
      r.getCell(7).numFmt = "#,##0.00";
      r.getCell(8).numFmt = "#,##0.00";
      r.getCell(9).numFmt = "#,##0.00";
      applyThinBorders(r, 10);
    }
  } else {
    ws.columns = [
      { width: 12 },
      { width: 18 },
      { width: 16 },
      { width: 30 },
      { width: 10 },
      { width: 14 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
      { width: 12 },
      { width: 22 },
      { width: 18 },
      { width: 18 },
      { width: 14 },
    ];
    const hdr = ws.addRow([
      "DATE",
      "BOOKING REF",
      "DOCUMENT REF",
      "DESCRIPTION",
      "CCY",
      "FX RATE",
      "GROSS AMOUNT",
      "ADMIN FEE",
      "NET AMOUNT",
      "FEE BEARER",
      "COA CLASSIFICATION",
      "JOURNAL REF",
      "EVIDENCE REF",
      "STATUS",
    ]);
    styleHeaderRow(hdr, "FF0F172A");
    for (const row of input.entries) {
      const gross = row.type === "BOOKING" ? row.debitAmount : (row.grossAmount ?? row.creditAmount);
      const fee = row.type === "PAYMENT" ? (row.adminFee ?? 0) : 0;
      const net = row.type === "PAYMENT" ? (row.netAmount ?? Math.max(0, gross - fee)) : row.debitAmount;
      const r = ws.addRow([
        safeSheetText(row.date),
        safeSheetText(row.bookingRef),
        safeSheetText(row.documentNumber || "-"),
        safeSheetText(row.description),
        safeSheetText(row.currency),
        row.actualRate || row.manualExchangeRate || 1,
        gross,
        fee,
        net,
        safeSheetText(row.feeBearer || (fee > 0 ? "COMPANY" : "NONE")),
        safeSheetText(row.coaClassification || row.adminFeeAllocationAccountName || "-"),
        safeSheetText(row.journalNumber || "-"),
        safeSheetText(row.evidenceRef || "-"),
        safeSheetText(row.status || "POSTED"),
      ]);
      r.getCell(6).numFmt = "#,##0.0000";
      r.getCell(7).numFmt = "#,##0.00";
      r.getCell(8).numFmt = "#,##0.00";
      r.getCell(9).numFmt = "#,##0.00";
      applyThinBorders(r, 14);
    }

    // Add concise ledger activity recap for General/Internal Report (Invoice Booking + Pay In/Out)
    const bookingCountRows = input.entries.filter((e) => e.type === "BOOKING").length;
    const payInRows = input.entries.filter((e) => e.type === "PAYMENT" && e.direction === "in").length;
    const payOutRows = input.entries.filter((e) => e.type === "PAYMENT" && e.direction === "out").length;
    ws.addRow([]);
    const recapRow = ws.addRow([
      "LEDGER SUMMARY",
      `Bookings: ${bookingCountRows}`,
      `Pay In: ${payInRows} | Pay Out: ${payOutRows}`,
      `Primary: ${input.summary.primaryCurrency}`,
      "",
      "",
      input.summary.internalTotalSell ?? input.summary.totalDebit,
      input.summary.totalAdminFeeIdr ?? 0,
      input.summary.internalTotalHpp ?? 0,
      "ALL",
      `Gross Profit: ${input.summary.internalGrossProfit ?? 0}`,
      `Cash In: ${input.summary.internalCashIn ?? 0}`,
      `Cash Out: ${input.summary.internalCashOut ?? 0}`,
      "SUMMARY",
    ]);
    recapRow.font = { bold: true, size: 9 };
    recapRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    applyThinBorders(recapRow, 14);
  }

  if (input.includeSignatureBlock !== false) {
    const resolvedSigs: LedgerSignatories =
      input.signatories ||
      resolveDefaultLedgerSignatories({
        tab: input.filters.tab,
        party: input.partyName
          ? {
              name: input.partyName,
              picName: null,
              picRole: null,
              kind: isVendor ? "vendor" : "client",
            }
          : null,
        companyProfile: {
          companyName: input.companyName || "TAMIMA",
        },
      });
    const colCount = isVendor ? 12 : isClient ? 10 : 14;
    appendSignatoryBlockToSheet(wb, ws, colCount, resolvedSigs, input.companyProfile);
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function buildFeeLedgerXlsxBuffer(
  rows: FeeLedgerExportRow[],
  filtersSummary = "All Records"
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TAMIMA Finance";
  const ws = wb.addWorksheet("Administrative Fee Ledger", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  ws.columns = [
    { width: 16 },
    { width: 12 },
    { width: 18 },
    { width: 16 },
    { width: 10 },
    { width: 12 },
    { width: 18 },
    { width: 10 },
    { width: 16 },
    { width: 16 },
    { width: 16 },
    { width: 14 },
    { width: 18 },
    { width: 26 },
    { width: 18 },
    { width: 22 },
    { width: 20 },
    { width: 12 },
  ];

  ws.addRow(["TAMIMA — ADMINISTRATIVE FEE LEDGER (INTERNAL AUDIT)", "", `Filter: ${safeSheetText(filtersSummary)}`]).font = {
    bold: true,
    size: 13,
  };
  ws.addRow(["Generated At", new Date().toISOString(), "Total Entries", rows.length]);
  ws.addRow([]);

  const hdr = ws.addRow([
    "FEE NUMBER",
    "DATE",
    "BOOKING REF",
    "PAYMENT REF",
    "DIR",
    "FEE BEARER",
    "SETTLEMENT MODEL",
    "CCY",
    "GROSS AMOUNT",
    "ADMIN FEE",
    "NET AMOUNT",
    "FX RATE",
    "FEE IDR EQUIV",
    "ACCOUNTING CLASSIFICATION",
    "JOURNAL REF",
    "EVIDENCE REF",
    "CLIENT AUTH REF",
    "STATUS",
  ]);
  styleHeaderRow(hdr, "FF0F172A");

  for (const item of rows) {
    const r = ws.addRow([
      safeSheetText(item.feeNumber),
      safeSheetText(item.transactionDate),
      safeSheetText(item.bookingReference),
      safeSheetText(item.paymentNumber),
      safeSheetText(item.direction),
      safeSheetText(item.feeBearer),
      safeSheetText(item.settlementModel || "-"),
      safeSheetText(item.currency),
      item.grossAmount,
      item.feeAmount,
      item.netAmount,
      item.fxRate,
      item.idrAmount,
      safeSheetText(`${item.coaCode} · ${item.coaName}`),
      safeSheetText(item.journalNumber),
      safeSheetText(item.evidenceRef),
      safeSheetText(item.clientAuthRef || "-"),
      safeSheetText(item.status),
    ]);
    r.getCell(9).numFmt = "#,##0.00";
    r.getCell(10).numFmt = "#,##0.00";
    r.getCell(11).numFmt = "#,##0.00";
    r.getCell(12).numFmt = "#,##0.0000";
    r.getCell(13).numFmt = "#,##0";
    applyThinBorders(r, 18);
  }

  const postedRows = rows.filter((r) => r.status === "POSTED");
  const totalFeeIdr = postedRows.reduce((acc, r) => acc + (Number(r.idrAmount) || 0), 0);
  const companyBankIdr = postedRows
    .filter((r) => r.feeBearer === "COMPANY" && r.coaCode !== "5920")
    .reduce((acc, r) => acc + (Number(r.idrAmount) || 0), 0);
  const companyRemittanceIdr = postedRows
    .filter((r) => r.feeBearer === "COMPANY" && r.coaCode === "5920")
    .reduce((acc, r) => acc + (Number(r.idrAmount) || 0), 0);
  const vendorDeductedIdr = postedRows
    .filter((r) => r.feeBearer === "VENDOR")
    .reduce((acc, r) => acc + (Number(r.idrAmount) || 0), 0);
  const clientAuthorizedIdr = postedRows
    .filter((r) => r.feeBearer === "CLIENT")
    .reduce((acc, r) => acc + (Number(r.idrAmount) || 0), 0);

  ws.addRow([]);
  const summaryRows: Array<[string, number, boolean]> = [
    ["Company Bank Fee (COA 5910)", companyBankIdr, false],
    ["Company Remittance Fee (COA 5920)", companyRemittanceIdr, false],
    ["Vendor Deducted (Settlement)", vendorDeductedIdr, false],
    ["Client Authorized (COA 4310)", clientAuthorizedIdr, false],
    ["TOTAL POSTED FEES (IDR)", totalFeeIdr, true],
  ];
  for (const [label, amount, isBold] of summaryRows) {
    const sr = ws.addRow([label, "", "", "", "", "", "", "IDR", "", "", "", "", amount]);
    sr.font = { bold: isBold };
    sr.getCell(13).numFmt = "#,##0";
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function buildPhase5ReportXlsxBuffer(report: Phase5ReportPayload): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TAMIMA Accounting & Reporting";
  wb.created = new Date();

  const sheetTitle = report.title.replace(/[*?:\\/[\]]/g, " ").slice(0, 31).trim() || "Financial Report";
  const ws = wb.addWorksheet(sheetTitle, {
    views: [{ state: "frozen", ySplit: 5 }],
  });

  ws.columns = report.columns.map((col) => ({
    key: col.key,
    width: col.format === "text" ? 24 : col.format === "idr" ? 18 : col.format === "currency" ? 16 : 14,
  }));

  const titleRow = ws.addRow([`TAMIMA — ${report.title.toUpperCase()}`, "", `Functional Ccy: ${report.functionalCurrency}`]);
  titleRow.font = { bold: true, size: 13 };
  ws.addRow([safeSheetText(report.subtitle)]);
  ws.addRow([
    "Generated",
    report.generatedAt.slice(0, 19).replace("T", " "),
    "Integrity",
    report.integrityCheck.balanced ? "BALANCED" : "CHECK REQUIRED",
    safeSheetText(report.integrityCheck.note),
  ]);
  ws.addRow([]);

  const headerRow = ws.addRow(report.columns.map((c) => c.label));
  styleHeaderRow(headerRow, "FF002B8F");

  for (const item of report.rows) {
    const vals = report.columns.map((col) => {
      const v = item[col.key];
      if (col.format === "idr" || col.format === "currency" || col.format === "number" || col.format === "percent") {
        return v === null || v === undefined || v === "" ? 0 : Number(v);
      }
      if (col.format === "rate") {
        return v === null || v === undefined || v === "" ? 1 : Number(v);
      }
      return safeSheetText(v ?? "-");
    });
    const r = ws.addRow(vals);
    report.columns.forEach((col, idx) => {
      const cell = r.getCell(idx + 1);
      if (col.format === "idr") cell.numFmt = "#,##0.00";
      else if (col.format === "currency") cell.numFmt = "#,##0.00";
      else if (col.format === "rate") cell.numFmt = "#,##0.0000";
      else if (col.format === "percent") cell.numFmt = "0.00\"%\"";
    });
    applyThinBorders(r, report.columns.length);
  }

  if (Object.keys(report.totals || {}).length > 0) {
    ws.addRow([]);
    const totVals = report.columns.map((col, idx) => {
      if (idx === 0) return "TOTAL";
      if (col.key in report.totals) return Number(report.totals[col.key] ?? 0);
      return "";
    });
    const tr = ws.addRow(totVals);
    tr.font = { bold: true };
    report.columns.forEach((col, idx) => {
      if (col.key in report.totals && (col.format === "idr" || col.format === "currency" || col.format === "number")) {
        tr.getCell(idx + 1).numFmt = "#,##0.00";
      }
    });
    applyThinBorders(tr, report.columns.length);
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

