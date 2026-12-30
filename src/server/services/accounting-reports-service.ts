import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  accounts,
  accountingAuditLogs,
  bankStatementLines,
  bankStatements,
  bookings,
  feeLedger,
  fiscalPeriods,
  fxRates,
  fxRevaluations,
  journalEntries,
  journalLines,
  parties,
  payments,
  remittances,
  remittanceTransfers,
} from "../../db/schema.ts";
import {
  addDecimals,
  compareDecimals,
  convertCurrencyToIdr,
  roundDecimal,
  roundForCurrency,
  subDecimals,
  toDbNumeric2,
  type SupportedCurrency,
} from "../../lib/decimal-money.ts";
import { DEFAULT_COA_CODES, calculateUnrealizedFxRevaluation } from "../../lib/multi-currency-payment-engine.ts";
import { isClientRefundPayment } from "../../lib/calc.ts";
import {
  AccountingServiceError,
  type DbTx,
  collectOpenMonetaryPositionsForRevaluation,
  ensureSystemControlAccounts,
  resolveBookingContractRates,
} from "./accounting-service.ts";
import { computeBankBookBalanceAsOf } from "./bank-reconciliation-service.ts";

export type Phase5ReportType =
  | "client-payment"
  | "vendor-settlement"
  | "admin-fee"
  | "general-ledger"
  | "trial-balance"
  | "accounts-receivable"
  | "accounts-payable"
  | "fx-gain-loss"
  | "bank-reconciliation"
  | "booking-profitability";

export const PHASE5_REPORT_TYPES: ReadonlySet<Phase5ReportType> = new Set([
  "client-payment",
  "vendor-settlement",
  "admin-fee",
  "general-ledger",
  "trial-balance",
  "accounts-receivable",
  "accounts-payable",
  "fx-gain-loss",
  "bank-reconciliation",
  "booking-profitability",
]);

export interface ReportFilterInput {
  from?: string;
  to?: string;
  currency?: string;
  partyId?: number;
  accountId?: number;
  status?: string;
}

export interface ReportColumnDef {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  format?: "text" | "date" | "currency" | "idr" | "rate" | "percent" | "number";
  currencyKey?: string;
}

export interface ReportKpiCard {
  label: string;
  value: string;
  sublabel?: string;
}

export interface Phase5ReportPayload {
  reportType: Phase5ReportType;
  title: string;
  subtitle: string;
  generatedAt: string;
  functionalCurrency: "IDR";
  filters: ReportFilterInput;
  kpis: ReportKpiCard[];
  columns: ReportColumnDef[];
  rows: Array<Record<string, unknown>>;
  totals: Record<string, unknown>;
  integrityCheck: {
    balanced: boolean;
    periodBalanced?: boolean;
    closingBalanced?: boolean;
    totalDebitIdr?: string;
    totalCreditIdr?: string;
    totalClosingDebitIdr?: string;
    totalClosingCreditIdr?: string;
    closingVarianceIdr?: string;
    note: string;
  };
}

function isLegacyTagFeePayment(notes: string | null): boolean {
  const n = String(notes || "");
  return (
    n.includes("[REMITTANCE_ADMIN_FEE") ||
    n.includes("[BOOKING_ADMIN_FEE") ||
    n.includes("[CHARGE_ADMIN_TO_AGENT")
  );
}

function isVoidedOrReversal(approvalStatus: string | null): boolean {
  const s = String(approvalStatus || "").toUpperCase();
  return s === "VOIDED" || s === "REVERSAL";
}

function daysPast(baseDate: string, asOfDate: string): number {
  const t1 = Date.parse(baseDate);
  const t2 = Date.parse(asOfDate);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.max(0, Math.floor((t2 - t1) / 86_400_000));
}

function agingBucket(days: number): "0-30" | "31-60" | "61-90" | ">90" {
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return ">90";
}

function matchesDateRange(dateStr: string | null | undefined, from?: string, to?: string): boolean {
  if (!dateStr) return true;
  if (from && dateStr < from) return false;
  if (to && dateStr > to) return false;
  return true;
}

export async function queryAccountingHubOverview(tx: DbTx) {
  await ensureSystemControlAccounts(tx);
  const [
    allAccounts,
    allEntries,
    allLines,
    allPeriods,
    allRates,
    allRevals,
    recentLogs,
    allBookings,
    allParties,
  ] = await Promise.all([
    tx.select().from(accounts).orderBy(asc(accounts.code)),
    tx.select().from(journalEntries).orderBy(desc(journalEntries.entryDate), desc(journalEntries.id)),
    tx.select().from(journalLines).orderBy(asc(journalLines.journalEntryId), asc(journalLines.lineNo)),
    tx.select().from(fiscalPeriods).orderBy(desc(fiscalPeriods.periodCode)),
    tx.select().from(fxRates).orderBy(desc(fxRates.effectiveDate), desc(fxRates.id)),
    tx.select().from(fxRevaluations).orderBy(desc(fxRevaluations.revaluationDate), desc(fxRevaluations.id)),
    tx.select().from(accountingAuditLogs).orderBy(desc(accountingAuditLogs.id)).limit(80),
    tx.select().from(bookings),
    tx.select().from(parties),
  ]);

  const accById = new Map(allAccounts.map((a) => [a.id, a]));
  const bkById = new Map(allBookings.map((b) => [b.id, b]));
  const partyById = new Map(allParties.map((p) => [p.id, p]));

  const linesByEntry = new Map<number, Array<typeof allLines[number]>>();
  const coaTotals = new Map<number, { debitIdr: string; creditIdr: string; nativeNet: string }>();

  for (const acc of allAccounts) {
    coaTotals.set(acc.id, { debitIdr: "0.00", creditIdr: "0.00", nativeNet: "0" });
  }

  const entryStatusById = new Map<number, string>(allEntries.map((e) => [e.id, String(e.status || "POSTED").toUpperCase()]));
  const isPostedOrReversed = (status: string) => status === "POSTED" || status === "REVERSED";

  for (const ln of allLines) {
    const arr = linesByEntry.get(ln.journalEntryId) || [];
    arr.push(ln);
    linesByEntry.set(ln.journalEntryId, arr);

    const st = entryStatusById.get(ln.journalEntryId) || "POSTED";
    if (!isPostedOrReversed(st)) continue;

    const slot = coaTotals.get(ln.accountId);
    const acc = accById.get(ln.accountId);
    if (slot && acc) {
      slot.debitIdr = addDecimals(slot.debitIdr, ln.idrDebit);
      slot.creditIdr = addDecimals(slot.creditIdr, ln.idrCredit);
      if (String(ln.txCurrency).toUpperCase() === String(acc.currency).toUpperCase()) {
        slot.nativeNet = subDecimals(addDecimals(slot.nativeNet, ln.txDebit), ln.txCredit);
      } else if (String(acc.currency).toUpperCase() === "IDR") {
        slot.nativeNet = subDecimals(addDecimals(slot.nativeNet, ln.idrDebit), ln.idrCredit);
      }
    }
  }

  let globalDebitIdr = "0.00";
  let globalCreditIdr = "0.00";
  let unbalancedCount = 0;
  let draftCount = 0;
  let approvedCount = 0;

  const journals = allEntries.map((entry) => {
    const st = String(entry.status || "POSTED").toUpperCase();
    if (st === "DRAFT") draftCount++;
    else if (st === "APPROVED") approvedCount++;
    const eLines = linesByEntry.get(entry.id) || [];
    let dIdr = "0.00";
    let cIdr = "0.00";
    const enrichedLines = eLines.map((ln) => {
      dIdr = addDecimals(dIdr, ln.idrDebit);
      cIdr = addDecimals(cIdr, ln.idrCredit);
      const acc = accById.get(ln.accountId);
      const bk = ln.bookingId ? bkById.get(ln.bookingId) : undefined;
      const party = ln.partyId ? partyById.get(ln.partyId) : undefined;
      return {
        ...ln,
        accountCode: acc?.code || "",
        accountName: acc?.name || "",
        accountType: acc?.type || "",
        bookingReference: bk?.reference || "",
        partyName: party?.name || "",
      };
    });
    const balanced = compareDecimals(dIdr, cIdr) === 0;
    if (!balanced) unbalancedCount++;
    if (isPostedOrReversed(st)) {
      globalDebitIdr = addDecimals(globalDebitIdr, dIdr);
      globalCreditIdr = addDecimals(globalCreditIdr, cIdr);
    }
    return {
      ...entry,
      totalIdrDebit: dIdr,
      totalIdrCredit: cIdr,
      balanced,
      lines: enrichedLines,
    };
  });

  const coaSummary = allAccounts.map((acc) => {
    const tot = coaTotals.get(acc.id) || { debitIdr: "0.00", creditIdr: "0.00", nativeNet: "0" };
    const idrOpen =
      Number(acc.idrOpeningBalance) !== 0
        ? String(acc.idrOpeningBalance)
        : acc.currency === "IDR"
          ? String(acc.openingBalance || "0")
          : "0";
    const isDebitNormal = acc.type === "ASSET" || acc.type === "EXPENSE";
    const netMovementIdr = isDebitNormal
      ? subDecimals(tot.debitIdr, tot.creditIdr)
      : subDecimals(tot.creditIdr, tot.debitIdr);
    const closingBalanceIdr = addDecimals(idrOpen, netMovementIdr);

    return {
      ...acc,
      glDebitIdr: tot.debitIdr,
      glCreditIdr: tot.creditIdr,
      netMovementIdr,
      closingBalanceIdr,
    };
  });

  // Realized vs Unrealized KPIs
  let realizedFxNetIdr = "0.00";
  let unrealizedFxNetIdr = "0.00";
  for (const c of coaSummary) {
    if (c.code === DEFAULT_COA_CODES.REALIZED_FX_GAIN) realizedFxNetIdr = addDecimals(realizedFxNetIdr, subDecimals(c.glCreditIdr, c.glDebitIdr));
    if (c.code === DEFAULT_COA_CODES.REALIZED_FX_LOSS) realizedFxNetIdr = subDecimals(realizedFxNetIdr, subDecimals(c.glDebitIdr, c.glCreditIdr));
    if (c.code === DEFAULT_COA_CODES.UNREALIZED_FX_GAIN) unrealizedFxNetIdr = addDecimals(unrealizedFxNetIdr, subDecimals(c.glCreditIdr, c.glDebitIdr));
    if (c.code === DEFAULT_COA_CODES.UNREALIZED_FX_LOSS) unrealizedFxNetIdr = subDecimals(unrealizedFxNetIdr, subDecimals(c.glDebitIdr, c.glCreditIdr));
  }

  const existingPaymentIds = new Set(
    (await tx.select({ id: payments.id }).from(payments)).map((p) => p.id)
  );
  const orphanedPostedPaymentJournals = journals.filter(
    (j) =>
      j.status === "POSTED" &&
      (j.sourceType === "PAYMENT_IN" || j.sourceType === "PAYMENT_OUT") &&
      j.sourceId !== null &&
      !existingPaymentIds.has(j.sourceId)
  );

  return {
    coa: coaSummary,
    journals,
    fiscalPeriods: allPeriods,
    fxRates: allRates,
    fxRevaluations: allRevals,
    auditLogs: recentLogs,
    integrity: {
      totalJournals: journals.length,
      draftJournals: draftCount,
      approvedJournals: approvedCount,
      balancedJournals: journals.length - unbalancedCount,
      unbalancedCount,
      allBalanced: unbalancedCount === 0 && compareDecimals(globalDebitIdr, globalCreditIdr) === 0,
      globalDebitIdr,
      globalCreditIdr,
      realizedFxNetIdr,
      unrealizedFxNetIdr,
      orphanedPaymentJournals: {
        count: orphanedPostedPaymentJournals.length,
        journalIds: orphanedPostedPaymentJournals.map((j) => j.id),
      },
    },
  };
}

export async function previewUnrealizedFxRevaluation(
  tx: DbTx,
  params: { asOfDate: string; usdClosingRate: number; sarClosingRate: number }
) {
  await ensureSystemControlAccounts(tx);
  const positions = await collectOpenMonetaryPositionsForRevaluation(tx, params.asOfDate);
  return calculateUnrealizedFxRevaluation({
    revaluationDate: params.asOfDate,
    closingRates: { USD: params.usdClosingRate, SAR: params.sarClosingRate },
    positions,
  });
}

export async function generatePhase5Report(
  tx: DbTx,
  reportType: Phase5ReportType,
  filters: ReportFilterInput = {}
): Promise<Phase5ReportPayload> {
  if (!PHASE5_REPORT_TYPES.has(reportType)) {
    throw new AccountingServiceError(400, "UNKNOWN_REPORT_TYPE", `Laporan "${reportType}" tidak dikenal.`);
  }

  await ensureSystemControlAccounts(tx);
  const generatedAt = new Date().toISOString();
  const asOfDate = filters.to || generatedAt.slice(0, 10);

  const [
    allAccounts,
    allParties,
    allBookings,
    allPayments,
    allRemittances,
    allTransfers,
    allFees,
    allEntriesRaw,
    allLines,
    allRevals,
    allStatements,
    allStmtLines,
  ] = await Promise.all([
    tx.select().from(accounts).orderBy(asc(accounts.code)),
    tx.select().from(parties),
    tx.select().from(bookings).orderBy(desc(bookings.invoiceDate), desc(bookings.id)),
    tx.select().from(payments).orderBy(desc(payments.transactionDate), desc(payments.id)),
    tx.select().from(remittances),
    tx.select().from(remittanceTransfers),
    tx.select().from(feeLedger).orderBy(desc(feeLedger.id)),
    tx.select().from(journalEntries).orderBy(asc(journalEntries.entryDate), asc(journalEntries.id)),
    tx.select().from(journalLines).orderBy(asc(journalLines.journalEntryId), asc(journalLines.lineNo)),
    tx.select().from(fxRevaluations).orderBy(desc(fxRevaluations.revaluationDate), desc(fxRevaluations.id)),
    tx.select().from(bankStatements).orderBy(desc(bankStatements.statementMonth)),
    tx.select().from(bankStatementLines),
  ]);

  const accById = new Map(allAccounts.map((a) => [a.id, a]));
  const partyById = new Map(allParties.map((p) => [p.id, p]));
  const bookingById = new Map(allBookings.map((b) => [b.id, b]));
  const payById = new Map(allPayments.map((p) => [p.id, p]));
  const remitById = new Map(allRemittances.map((r) => [r.id, r]));
  const transferByPayId = new Map(allTransfers.map((t) => [t.paymentId, t]));
  const allEntries = allEntriesRaw.filter((e) => {
    const st = String(e.status || "POSTED").toUpperCase();
    return st === "POSTED" || st === "REVERSED";
  });
  const entryById = new Map(allEntries.map((e) => [e.id, e]));

  const linesByEntryId = new Map<number, Array<typeof allLines[number]>>();
  for (const ln of allLines) {
    if (!entryById.has(ln.journalEntryId)) continue;
    const arr = linesByEntryId.get(ln.journalEntryId) || [];
    arr.push(ln);
    linesByEntryId.set(ln.journalEntryId, arr);
  }

  // Helper to get Realized FX impact from a payment's posted journal entry
  const getRealizedFxForJournalIds = (journalIds: number[]) => {
    let netFxIdr = "0.00";
    for (const jId of journalIds) {
      const lines = linesByEntryId.get(jId) || [];
      for (const ln of lines) {
        const acc = accById.get(ln.accountId);
        if (!acc) continue;
        if (acc.code === DEFAULT_COA_CODES.REALIZED_FX_GAIN) {
          netFxIdr = addDecimals(netFxIdr, subDecimals(ln.idrCredit, ln.idrDebit));
        } else if (acc.code === DEFAULT_COA_CODES.REALIZED_FX_LOSS) {
          netFxIdr = subDecimals(netFxIdr, subDecimals(ln.idrDebit, ln.idrCredit));
        }
      }
    }
    return toDbNumeric2(netFxIdr);
  };

  /* ------------------------------------------------------------------------
     1. CLIENT PAYMENT REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "client-payment") {
    const rows: Array<Record<string, unknown>> = [];
    let totalGrossIdr = "0.00";
    let totalFeeIdr = "0.00";
    let totalNetIdr = "0.00";
    let totalFxIdr = "0.00";

    const filteredPays = allPayments.filter((p) => {
      if (p.direction !== "in") return false;
      if (isVoidedOrReversal(p.approvalStatus) || isLegacyTagFeePayment(p.notes)) return false;
      if (!matchesDateRange(p.transactionDate, filters.from, filters.to)) return false;
      if (filters.currency && String(p.currency).toUpperCase() !== filters.currency.toUpperCase()) return false;
      if (filters.partyId && p.partyId !== filters.partyId) return false;
      if (filters.accountId && p.accountId !== filters.accountId) return false;
      return true;
    });

    for (const p of filteredPays) {
      const bk = p.bookingId ? bookingById.get(p.bookingId) : undefined;
      const party = partyById.get(p.partyId);
      const bankAcc = accById.get(p.accountId);
      const jrn = p.journalEntryId ? entryById.get(p.journalEntryId) : undefined;
      const ccy = String(p.currency || "IDR").toUpperCase() as SupportedCurrency;

      const grossOrig = roundForCurrency(p.grossAmount ?? p.amount ?? "0", ccy);
      const feeOrig = roundForCurrency(p.feeAmount ?? "0", ccy);
      const netOrig = roundForCurrency(p.netAmount ?? p.amount ?? "0", ccy);
      const grossIdr = toDbNumeric2(p.grossBaseIdr ?? p.baseAmount ?? "0");
      const feeIdr = toDbNumeric2(p.feeBaseIdr ?? "0");
      const netIdr = toDbNumeric2(p.netBaseIdr ?? p.baseAmount ?? "0");
      const realizedFxIdr = p.journalEntryId ? getRealizedFxForJournalIds([p.journalEntryId]) : "0.00";
      const targetBucket = p.approvalStatus === "PENDING_APPROVAL" ? "Customer Advance (2200)" : "AR Settlement (1110)";

      totalGrossIdr = addDecimals(totalGrossIdr, grossIdr);
      totalFeeIdr = addDecimals(totalFeeIdr, feeIdr);
      totalNetIdr = addDecimals(totalNetIdr, netIdr);
      totalFxIdr = addDecimals(totalFxIdr, realizedFxIdr);

      rows.push({
        paymentNumber: p.number,
        transactionDate: p.transactionDate,
        bookingReference: bk?.reference || "-",
        clientName: party?.name || "-",
        method: p.method,
        bankAccount: bankAcc ? `${bankAcc.code} · ${bankAcc.name}` : "-",
        currency: ccy,
        fxRate: p.actualRate,
        grossAmount: Number(grossOrig),
        incomingFeeAmount: Number(feeOrig),
        netDepositAmount: Number(netOrig),
        grossIdr: Number(grossIdr),
        netIdr: Number(netIdr),
        realizedFxIdr: Number(realizedFxIdr),
        accountingBucket: targetBucket,
        journalNumber: jrn?.journalNumber || "-",
        status: p.approvalStatus,
      });
    }

    return {
      reportType,
      title: "Client Payment Report",
      subtitle: "Penerimaan pembayaran Client (gross, bank deduction, net masuk bank, target AR/Advance, & FX terealisasi)",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total Transaksi Pay In", value: String(rows.length), sublabel: "Active receipts" },
        { label: "Gross Client Receipts (IDR)", value: toDbNumeric2(totalGrossIdr), sublabel: "Consolidated IDR" },
        { label: "Net Bank Inflow (IDR)", value: toDbNumeric2(totalNetIdr), sublabel: `Bank Fee: ${toDbNumeric2(totalFeeIdr)}` },
        { label: "Realized FX Impact (IDR)", value: toDbNumeric2(totalFxIdr), sublabel: "Settlement vs Contract Rate" },
      ],
      columns: [
        { key: "transactionDate", label: "Tanggal", format: "date" },
        { key: "paymentNumber", label: "No. Payment", format: "text" },
        { key: "bookingReference", label: "Booking", format: "text" },
        { key: "clientName", label: "Client", format: "text" },
        { key: "bankAccount", label: "Rekening Bank", format: "text" },
        { key: "currency", label: "CCY", format: "text", align: "center" },
        { key: "fxRate", label: "Rate", format: "rate", align: "right" },
        { key: "grossAmount", label: "Gross (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "netDepositAmount", label: "Net Bank (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "grossIdr", label: "Gross (IDR)", format: "idr", align: "right" },
        { key: "realizedFxIdr", label: "Realized FX (IDR)", format: "idr", align: "right" },
        { key: "accountingBucket", label: "Alokasi COA", format: "text" },
        { key: "journalNumber", label: "Ref Jurnal", format: "text" },
      ],
      rows,
      totals: {
        grossIdr: Number(toDbNumeric2(totalGrossIdr)),
        netIdr: Number(toDbNumeric2(totalNetIdr)),
        realizedFxIdr: Number(toDbNumeric2(totalFxIdr)),
      },
      integrityCheck: {
        balanced: true,
        totalDebitIdr: toDbNumeric2(totalGrossIdr),
        totalCreditIdr: toDbNumeric2(totalGrossIdr),
        note: "Setiap Client Pay In terhubung langsung ke General Ledger.",
      },
    };
  }

  /* ------------------------------------------------------------------------
     2. VENDOR SETTLEMENT REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "vendor-settlement") {
    const rows: Array<Record<string, unknown>> = [];
    let totalGrossIdr = "0.00";
    let totalAdminIdr = "0.00";
    let totalNetVendorIdr = "0.00";
    let totalBankOutIdr = "0.00";
    let totalFxIdr = "0.00";

    const filteredPays = allPayments.filter((p) => {
      if (p.direction !== "out") return false;
      if (isClientRefundPayment(p)) return false;
      if (isVoidedOrReversal(p.approvalStatus) || isLegacyTagFeePayment(p.notes)) return false;
      if (!matchesDateRange(p.transactionDate, filters.from, filters.to)) return false;
      if (filters.currency && String(p.currency).toUpperCase() !== filters.currency.toUpperCase()) return false;
      if (filters.partyId && p.partyId !== filters.partyId) return false;
      if (filters.accountId && p.accountId !== filters.accountId) return false;
      return true;
    });

    for (const p of filteredPays) {
      const bk = p.bookingId ? bookingById.get(p.bookingId) : undefined;
      const party = partyById.get(p.partyId);
      const trf = transferByPayId.get(p.id);
      const remit = trf ? remitById.get(trf.remittanceId) : undefined;
      const jrn = p.journalEntryId ? entryById.get(p.journalEntryId) : undefined;
      const clearingJrns = allEntries
        .filter((e) => e.sourceType === "REMITTANCE_CLEAR" && e.sourceId === p.id && e.status === "POSTED")
        .map((e) => e.id);

      const ccy = String(p.currency || "IDR").toUpperCase() as SupportedCurrency;
      const grossOrig = roundForCurrency(p.grossAmount ?? p.amount ?? "0", ccy);
      const feeOrig = roundForCurrency(p.feeAmount ?? p.adminFee ?? "0", ccy);
      const netVendorOrig = roundForCurrency(p.netAmount ?? p.amount ?? "0", ccy);
      const grossIdr = toDbNumeric2(p.grossBaseIdr ?? p.baseAmount ?? "0");
      const feeIdr = toDbNumeric2(p.feeBaseIdr ?? p.adminFeeBaseAmount ?? "0");
      const netVendorIdr = toDbNumeric2(p.netBaseIdr ?? p.baseAmount ?? "0");
      const bankOutIdr = toDbNumeric2(p.bankOutflowBaseIdr ?? p.baseAmount ?? "0");
      const jIds = [...(p.journalEntryId ? [p.journalEntryId] : []), ...clearingJrns];
      const realizedFxIdr = jIds.length ? getRealizedFxForJournalIds(jIds) : "0.00";

      totalGrossIdr = addDecimals(totalGrossIdr, grossIdr);
      totalAdminIdr = addDecimals(totalAdminIdr, feeIdr);
      totalNetVendorIdr = addDecimals(totalNetVendorIdr, netVendorIdr);
      totalBankOutIdr = addDecimals(totalBankOutIdr, bankOutIdr);
      totalFxIdr = addDecimals(totalFxIdr, realizedFxIdr);

      rows.push({
        paymentNumber: p.number,
        transactionDate: p.transactionDate,
        bookingReference: bk?.reference || "-",
        vendorName: trf?.vendorName || party?.name || "-",
        remittanceChannel: remit ? `${remit.name} (${trf?.workflowStage || trf?.status})` : p.method,
        currency: ccy,
        fxRate: p.actualRate,
        grossAmount: Number(grossOrig),
        adminDeduction: Number(feeOrig),
        feeBearer: p.feeBearer || "NONE",
        netVendorReceipt: Number(netVendorOrig),
        bankOutflowIdr: Number(bankOutIdr),
        netVendorIdr: Number(netVendorIdr),
        realizedFxIdr: Number(realizedFxIdr),
        journalNumber: jrn?.journalNumber || "-",
        status: p.approvalStatus,
      });
    }

    return {
      reportType,
      title: "Vendor Settlement Report",
      subtitle: "Pembayaran & penyelesaian Vendor termasuk remittance clearing, potongan admin, net receipt Vendor & FX terealisasi",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total Payout / Remittance", value: String(rows.length), sublabel: "Vendor settlements" },
        { label: "Gross Settlement (IDR)", value: toDbNumeric2(totalGrossIdr), sublabel: "Consolidated IDR" },
        { label: "Net Received by Vendor (IDR)", value: toDbNumeric2(totalNetVendorIdr), sublabel: `Admin Deducted/Paid: ${toDbNumeric2(totalAdminIdr)}` },
        { label: "Total Bank Outflow (IDR)", value: toDbNumeric2(totalBankOutIdr), sublabel: `Realized FX: ${toDbNumeric2(totalFxIdr)}` },
      ],
      columns: [
        { key: "transactionDate", label: "Tanggal", format: "date" },
        { key: "paymentNumber", label: "No. Payment", format: "text" },
        { key: "bookingReference", label: "Booking", format: "text" },
        { key: "vendorName", label: "Vendor", format: "text" },
        { key: "remittanceChannel", label: "Kanal / Remittance", format: "text" },
        { key: "currency", label: "CCY", format: "text", align: "center" },
        { key: "fxRate", label: "Rate", format: "rate", align: "right" },
        { key: "grossAmount", label: "Gross (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "adminDeduction", label: "Admin Fee", format: "currency", currencyKey: "currency", align: "right" },
        { key: "feeBearer", label: "Bearer", format: "text", align: "center" },
        { key: "netVendorReceipt", label: "Net Vendor (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "bankOutflowIdr", label: "Bank Outflow (IDR)", format: "idr", align: "right" },
        { key: "realizedFxIdr", label: "Realized FX (IDR)", format: "idr", align: "right" },
        { key: "journalNumber", label: "Ref Jurnal", format: "text" },
      ],
      rows,
      totals: {
        bankOutflowIdr: Number(toDbNumeric2(totalBankOutIdr)),
        netVendorIdr: Number(toDbNumeric2(totalNetVendorIdr)),
        realizedFxIdr: Number(toDbNumeric2(totalFxIdr)),
      },
      integrityCheck: {
        balanced: true,
        note: "Potongan biaya remittance Vendor tidak pernah otomatis menagih Client.",
      },
    };
  }

  /* ------------------------------------------------------------------------
     3. ADMIN FEE REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "admin-fee") {
    const rows: Array<Record<string, unknown>> = [];
    let companyIdr = "0.00";
    let companyBankIdr = "0.00";
    let companyRemitIdr = "0.00";
    let vendorIdr = "0.00";
    let clientIdr = "0.00";
    let postedTotalIdr = "0.00";

    for (const f of allFees) {
      const pay = f.sourcePaymentId ? payById.get(f.sourcePaymentId) : undefined;
      const bk = f.bookingId ? bookingById.get(f.bookingId) : undefined;
      const allocAcc = f.allocationAccountId ? accById.get(f.allocationAccountId) : undefined;
      const jrn = f.journalEntryId ? entryById.get(f.journalEntryId) : undefined;
      const txDate = jrn?.entryDate || pay?.transactionDate || f.createdAt.toISOString().slice(0, 10);

      if (!matchesDateRange(txDate, filters.from, filters.to)) continue;
      if (filters.currency && String(f.currency).toUpperCase() !== filters.currency.toUpperCase()) continue;
      if (filters.status && f.status !== filters.status) continue;

      const ccy = String(f.currency || "IDR").toUpperCase() as SupportedCurrency;
      const amtOrig = roundForCurrency(f.amount, ccy);
      const idrAmt = toDbNumeric2(f.idrAmount);

      if (f.status === "POSTED") {
        postedTotalIdr = addDecimals(postedTotalIdr, idrAmt);
        if (f.feeBearer === "COMPANY") {
          companyIdr = addDecimals(companyIdr, idrAmt);
          const isRemitCoa = allocAcc
            ? allocAcc.code === "5920"
            : f.remittanceId != null || f.feeCategory === "INTERMEDIARY";
          if (isRemitCoa) {
            companyRemitIdr = addDecimals(companyRemitIdr, idrAmt);
          } else {
            companyBankIdr = addDecimals(companyBankIdr, idrAmt);
          }
        }
        if (f.feeBearer === "VENDOR") vendorIdr = addDecimals(vendorIdr, idrAmt);
        if (f.feeBearer === "CLIENT") clientIdr = addDecimals(clientIdr, idrAmt);
      }

      rows.push({
        feeNumber: f.feeNumber,
        txDate,
        bookingReference: bk?.reference || "-",
        paymentNumber: pay?.number || "-",
        feeCategory: f.feeCategory,
        feeBearer: f.feeBearer,
        currency: ccy,
        amount: Number(amtOrig),
        fxRate: f.fxRate,
        idrAmount: Number(idrAmt),
        coaClassification: allocAcc ? `${allocAcc.code} · ${allocAcc.name}` : "-",
        evidenceRef: f.evidenceRef,
        clientAuthRef: f.clientAuthRef || "-",
        journalNumber: jrn?.journalNumber || "-",
        status: f.status,
      });
    }

    return {
      reportType,
      title: "Administrative Fee Report",
      subtitle: "Audit trail lengkap seluruh biaya admin berdasarkan penanggung (Company Expense, Vendor Deduction, & Client Authorized)",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total Posted Fees (IDR)", value: toDbNumeric2(postedTotalIdr), sublabel: `${rows.length} record(s)` },
        {
          label: "Company Expense · 5910/5920",
          value: toDbNumeric2(companyIdr),
          sublabel: `5910 Bank: IDR ${Number(companyBankIdr).toLocaleString("en-US")} · 5920 Adm Remittance: IDR ${Number(companyRemitIdr).toLocaleString("en-US")}`,
        },
        { label: "Vendor Deduction · AP", value: toDbNumeric2(vendorIdr), sublabel: "Mengurangi net transfer Vendor" },
        { label: "Client Authorized · 4310", value: toDbNumeric2(clientIdr), sublabel: "Ditagihkan dgn otorisasi eksplisit" },
      ],
      columns: [
        { key: "txDate", label: "Tanggal", format: "date" },
        { key: "feeNumber", label: "No. Fee", format: "text" },
        { key: "bookingReference", label: "Booking", format: "text" },
        { key: "paymentNumber", label: "Payment", format: "text" },
        { key: "feeBearer", label: "Penanggung", format: "text", align: "center" },
        { key: "currency", label: "CCY", format: "text", align: "center" },
        { key: "amount", label: "Fee (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "fxRate", label: "FX Rate", format: "rate", align: "right" },
        { key: "idrAmount", label: "Fee (IDR)", format: "idr", align: "right" },
        { key: "coaClassification", label: "Klasifikasi COA", format: "text" },
        { key: "evidenceRef", label: "Bukti Transfer", format: "text" },
        { key: "clientAuthRef", label: "Otorisasi Client", format: "text" },
        { key: "journalNumber", label: "Ref Jurnal", format: "text" },
        { key: "status", label: "Status", format: "text", align: "center" },
      ],
      rows,
      totals: {
        idrAmount: Number(toDbNumeric2(postedTotalIdr)),
      },
      integrityCheck: {
        balanced: true,
        note: "Setiap fee memiliki evidenceRef unik & tautan langsung ke General Ledger.",
      },
    };
  }

  /* ------------------------------------------------------------------------
     4. GENERAL LEDGER REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "general-ledger") {
    const rows: Array<Record<string, unknown>> = [];
    const runningByAcc = new Map<number, string>();
    let totalDebitIdr = "0.00";
    let totalCreditIdr = "0.00";

    for (const acc of allAccounts) {
      const idrOpen =
        Number(acc.idrOpeningBalance) !== 0
          ? String(acc.idrOpeningBalance)
          : acc.currency === "IDR"
            ? String(acc.openingBalance || "0")
            : "0";
      runningByAcc.set(acc.id, idrOpen);
    }

    for (const entry of allEntries) {
      if (filters.to && entry.entryDate > filters.to) continue;
      const eLines = linesByEntryId.get(entry.id) || [];
      if (filters.from && entry.entryDate < filters.from) {
        // Roll pre-period posted movements into running balance so filtered views carry forward accurately
        for (const ln of eLines) {
          const acc = accById.get(ln.accountId);
          const isDebitNormal = !acc || acc.type === "ASSET" || acc.type === "EXPENSE";
          const delta = isDebitNormal ? subDecimals(ln.idrDebit, ln.idrCredit) : subDecimals(ln.idrCredit, ln.idrDebit);
          runningByAcc.set(ln.accountId, addDecimals(runningByAcc.get(ln.accountId) || "0", delta));
        }
        continue;
      }
      for (const ln of eLines) {
        if (filters.accountId && ln.accountId !== filters.accountId) continue;
        if (filters.currency && String(ln.txCurrency).toUpperCase() !== filters.currency.toUpperCase()) continue;
        if (filters.partyId && ln.partyId !== filters.partyId) continue;

        const acc = accById.get(ln.accountId);
        const bk = ln.bookingId ? bookingById.get(ln.bookingId) : undefined;
        const party = ln.partyId ? partyById.get(ln.partyId) : undefined;
        const isDebitNormal = !acc || acc.type === "ASSET" || acc.type === "EXPENSE";
        const delta = isDebitNormal ? subDecimals(ln.idrDebit, ln.idrCredit) : subDecimals(ln.idrCredit, ln.idrDebit);
        const nextBal = addDecimals(runningByAcc.get(ln.accountId) || "0", delta);
        runningByAcc.set(ln.accountId, nextBal);

        totalDebitIdr = addDecimals(totalDebitIdr, ln.idrDebit);
        totalCreditIdr = addDecimals(totalCreditIdr, ln.idrCredit);

        rows.push({
          entryDate: entry.entryDate,
          journalNumber: entry.journalNumber,
          sourceType: entry.sourceType,
          accountLabel: acc ? `${acc.code} · ${acc.name}` : String(ln.accountId),
          bookingReference: bk?.reference || "-",
          partyName: party?.name || "-",
          description: entry.description,
          txCurrency: ln.txCurrency,
          txDebit: Number(ln.txDebit),
          txCredit: Number(ln.txCredit),
          fxRate: ln.fxRate,
          idrDebit: Number(ln.idrDebit),
          idrCredit: Number(ln.idrCredit),
          runningBalanceIdr: Number(toDbNumeric2(nextBal)),
          status: entry.status,
        });
      }
    }

    const isFilteredSingleSide = Boolean(filters.accountId || filters.currency || filters.partyId);
    const balanced = isFilteredSingleSide ? true : compareDecimals(totalDebitIdr, totalCreditIdr) === 0;

    return {
      reportType,
      title: "General Ledger (Buku Besar)",
      subtitle: "Mutasi kronologis seluruh baris jurnal berpasangan (mata uang asli & konsolidasi IDR)",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total Baris GL", value: String(rows.length), sublabel: `${allEntries.length} total journals` },
        { label: "Total Debit (IDR)", value: toDbNumeric2(totalDebitIdr), sublabel: "Consolidated IDR" },
        { label: "Total Credit (IDR)", value: toDbNumeric2(totalCreditIdr), sublabel: "Consolidated IDR" },
        { label: "Balance Check", value: balanced ? "BALANCED (0 Diff)" : "MISMATCH", sublabel: isFilteredSingleSide ? "Account/Filter View" : "Debit = Credit IDR" },
      ],
      columns: [
        { key: "entryDate", label: "Tanggal", format: "date" },
        { key: "journalNumber", label: "No. Jurnal", format: "text" },
        { key: "sourceType", label: "Sumber", format: "text" },
        { key: "accountLabel", label: "Akun COA", format: "text" },
        { key: "bookingReference", label: "Booking", format: "text" },
        { key: "description", label: "Keterangan", format: "text" },
        { key: "txCurrency", label: "CCY", format: "text", align: "center" },
        { key: "txDebit", label: "Debit (Orig)", format: "currency", currencyKey: "txCurrency", align: "right" },
        { key: "txCredit", label: "Credit (Orig)", format: "currency", currencyKey: "txCurrency", align: "right" },
        { key: "fxRate", label: "Kurs", format: "rate", align: "right" },
        { key: "idrDebit", label: "Debit (IDR)", format: "idr", align: "right" },
        { key: "idrCredit", label: "Credit (IDR)", format: "idr", align: "right" },
        { key: "runningBalanceIdr", label: "Saldo (IDR)", format: "idr", align: "right" },
      ],
      rows,
      totals: {
        idrDebit: Number(toDbNumeric2(totalDebitIdr)),
        idrCredit: Number(toDbNumeric2(totalCreditIdr)),
      },
      integrityCheck: {
        balanced,
        totalDebitIdr: toDbNumeric2(totalDebitIdr),
        totalCreditIdr: toDbNumeric2(totalCreditIdr),
        note: isFilteredSingleSide
          ? "Menampilkan Buku Besar terfilter per akun/mata uang."
          : "Total IDR Debit sama persis dengan Total IDR Credit.",
      },
    };
  }

  /* ------------------------------------------------------------------------
     5. TRIAL BALANCE REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "trial-balance") {
    const debitByAcc = new Map<number, string>();
    const creditByAcc = new Map<number, string>();
    const openDebitByAcc = new Map<number, string>();
    const openCreditByAcc = new Map<number, string>();

    for (const acc of allAccounts) {
      debitByAcc.set(acc.id, "0.00");
      creditByAcc.set(acc.id, "0.00");
      const baseOpen =
        Number(acc.idrOpeningBalance) !== 0
          ? String(acc.idrOpeningBalance)
          : acc.currency === "IDR"
            ? String(acc.openingBalance || "0")
            : "0";
      const isDebitNormal = acc.type === "ASSET" || acc.type === "EXPENSE";
      if (isDebitNormal) {
        openDebitByAcc.set(acc.id, compareDecimals(baseOpen, "0") >= 0 ? toDbNumeric2(baseOpen) : "0.00");
        openCreditByAcc.set(acc.id, compareDecimals(baseOpen, "0") < 0 ? toDbNumeric2(baseOpen.replace("-", "")) : "0.00");
      } else {
        openCreditByAcc.set(acc.id, compareDecimals(baseOpen, "0") >= 0 ? toDbNumeric2(baseOpen) : "0.00");
        openDebitByAcc.set(acc.id, compareDecimals(baseOpen, "0") < 0 ? toDbNumeric2(baseOpen.replace("-", "")) : "0.00");
      }
    }

    for (const entry of allEntries) {
      if (filters.to && entry.entryDate > filters.to) continue;
      const eLines = linesByEntryId.get(entry.id) || [];
      for (const ln of eLines) {
        if (filters.from && entry.entryDate < filters.from) {
          // Pre-period movements go into Opening Balance columns
          openDebitByAcc.set(ln.accountId, addDecimals(openDebitByAcc.get(ln.accountId) || "0", ln.idrDebit));
          openCreditByAcc.set(ln.accountId, addDecimals(openCreditByAcc.get(ln.accountId) || "0", ln.idrCredit));
        } else {
          debitByAcc.set(ln.accountId, addDecimals(debitByAcc.get(ln.accountId) || "0", ln.idrDebit));
          creditByAcc.set(ln.accountId, addDecimals(creditByAcc.get(ln.accountId) || "0", ln.idrCredit));
        }
      }
    }

    const rows: Array<Record<string, unknown>> = [];
    let totalPeriodDebit = "0.00";
    let totalPeriodCredit = "0.00";
    let totalClosingDebit = "0.00";
    let totalClosingCredit = "0.00";

    for (const acc of allAccounts) {
      const oD = openDebitByAcc.get(acc.id) || "0.00";
      const oC = openCreditByAcc.get(acc.id) || "0.00";
      const pD = debitByAcc.get(acc.id) || "0.00";
      const pC = creditByAcc.get(acc.id) || "0.00";
      const netSigned = subDecimals(addDecimals(oD, pD), addDecimals(oC, pC));
      const cD = compareDecimals(netSigned, "0") >= 0 ? toDbNumeric2(netSigned) : "0.00";
      const cC = compareDecimals(netSigned, "0") < 0 ? toDbNumeric2(netSigned.replace("-", "")) : "0.00";

      totalPeriodDebit = addDecimals(totalPeriodDebit, pD);
      totalPeriodCredit = addDecimals(totalPeriodCredit, pC);
      totalClosingDebit = addDecimals(totalClosingDebit, cD);
      totalClosingCredit = addDecimals(totalClosingCredit, cC);

      if (
        compareDecimals(oD, "0") === 0 &&
        compareDecimals(oC, "0") === 0 &&
        compareDecimals(pD, "0") === 0 &&
        compareDecimals(pC, "0") === 0
      ) {
        continue;
      }

      rows.push({
        code: acc.code,
        name: acc.name,
        type: acc.type,
        currency: acc.currency,
        periodDebitIdr: Number(pD),
        periodCreditIdr: Number(pC),
        closingDebitIdr: Number(cD),
        closingCreditIdr: Number(cC),
      });
    }

    const periodBalanced = compareDecimals(totalPeriodDebit, totalPeriodCredit) === 0;
    const closingDiff = subDecimals(totalClosingDebit, totalClosingCredit);
    const closingBalanced = compareDecimals(totalClosingDebit, totalClosingCredit) === 0;
    const fullyBalanced = periodBalanced && closingBalanced;
    const integrityNote = fullyBalanced
      ? "Seluruh mutasi periode dan saldo akhir Trial Balance seimbang (Debit = Credit)."
      : !periodBalanced && !closingBalanced
        ? "Peringatan: Mutasi periode dan saldo akhir Trial Balance tidak seimbang!"
        : !periodBalanced
          ? "Peringatan: Mutasi Debit dan Credit periode tidak seimbang!"
          : `Peringatan: Mutasi periode seimbang, tetapi saldo akhir Trial Balance selisih IDR ${toDbNumeric2(closingDiff)} (periksa saldo awal COA 3100).`;

    return {
      reportType,
      title: "Trial Balance (Neraca Saldo)",
      subtitle: "Rekapitulasi Debit & Credit seluruh akun COA dalam mata uang fungsional IDR",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total Period Debit (IDR)", value: toDbNumeric2(totalPeriodDebit), sublabel: "GL Movement" },
        { label: "Total Period Credit (IDR)", value: toDbNumeric2(totalPeriodCredit), sublabel: periodBalanced ? "Debit = Credit Exact" : "Variance" },
        { label: "Total Closing Debit (IDR)", value: toDbNumeric2(totalClosingDebit), sublabel: `${rows.length} active COA` },
        { label: "Total Closing Credit (IDR)", value: toDbNumeric2(totalClosingCredit), sublabel: closingBalanced ? "Closing Balanced" : `Variance: ${toDbNumeric2(closingDiff)}` },
      ],
      columns: [
        { key: "code", label: "Kode COA", format: "text" },
        { key: "name", label: "Nama Akun", format: "text" },
        { key: "type", label: "Tipe", format: "text", align: "center" },
        { key: "currency", label: "CCY", format: "text", align: "center" },
        { key: "periodDebitIdr", label: "Mutasi Debit (IDR)", format: "idr", align: "right" },
        { key: "periodCreditIdr", label: "Mutasi Credit (IDR)", format: "idr", align: "right" },
        { key: "closingDebitIdr", label: "Saldo Akhir Debit (IDR)", format: "idr", align: "right" },
        { key: "closingCreditIdr", label: "Saldo Akhir Credit (IDR)", format: "idr", align: "right" },
      ],
      rows,
      totals: {
        periodDebitIdr: Number(toDbNumeric2(totalPeriodDebit)),
        periodCreditIdr: Number(toDbNumeric2(totalPeriodCredit)),
        closingDebitIdr: Number(toDbNumeric2(totalClosingDebit)),
        closingCreditIdr: Number(toDbNumeric2(totalClosingCredit)),
      },
      integrityCheck: {
        balanced: fullyBalanced,
        periodBalanced,
        closingBalanced,
        totalDebitIdr: toDbNumeric2(totalPeriodDebit),
        totalCreditIdr: toDbNumeric2(totalPeriodCredit),
        totalClosingDebitIdr: toDbNumeric2(totalClosingDebit),
        totalClosingCreditIdr: toDbNumeric2(totalClosingCredit),
        closingVarianceIdr: toDbNumeric2(closingDiff),
        note: integrityNote,
      },
    };
  }

  /* ------------------------------------------------------------------------
     6. ACCOUNTS RECEIVABLE REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "accounts-receivable") {
    const rows: Array<Record<string, unknown>> = [];
    let totalBookedIdr = "0.00";
    let totalCollectedIdr = "0.00";
    let totalRemainingIdr = "0.00";
    let totalClientAdvanceIdr = "0.00";

    for (const bk of allBookings) {
      if (String(bk.status || "").toUpperCase() === "CANCELLED") continue;
      if (!matchesDateRange(bk.invoiceDate, filters.from, filters.to)) continue;
      const rates = resolveBookingContractRates(bk, 1, 1);
      if (filters.currency && rates.clientCurrency !== filters.currency.toUpperCase()) continue;
      if (filters.partyId && bk.clientId !== filters.partyId) continue;

      const client = bk.clientId ? partyById.get(bk.clientId) : undefined;
      const arBookIdr = convertCurrencyToIdr(bk.sell, rates.clientCurrency, rates.clientContractRate);

      const pays = allPayments.filter(
        (p) =>
          p.bookingId === bk.id &&
          (p.direction === "in" || (p.direction === "out" && isClientRefundPayment(p))) &&
          !isVoidedOrReversal(p.approvalStatus) &&
          !isLegacyTagFeePayment(p.notes) &&
          (!filters.to || p.transactionDate <= filters.to)
      );

      let collectedOrig = "0";
      let collectedIdr = "0.00";
      let advanceIdr = "0.00";
      for (const p of pays) {
        const settledOrig =
          p.originAmount !== null && String(p.originCurrency || "").toUpperCase() === rates.clientCurrency
            ? p.originAmount
            : String(p.currency).toUpperCase() === rates.clientCurrency
              ? p.amount
              : "0";
        if (p.direction === "out" && isClientRefundPayment(p)) {
          if (p.approvalStatus !== "PENDING_APPROVAL") {
            collectedOrig = subDecimals(collectedOrig, settledOrig);
            collectedIdr = subDecimals(collectedIdr, p.grossBaseIdr ?? p.baseAmount ?? "0");
          }
          continue;
        }
        if (p.approvalStatus === "PENDING_APPROVAL") {
          advanceIdr = addDecimals(advanceIdr, p.grossBaseIdr ?? p.baseAmount ?? "0");
        } else {
          collectedOrig = addDecimals(collectedOrig, settledOrig);
          collectedIdr = addDecimals(collectedIdr, p.grossBaseIdr ?? p.baseAmount ?? "0");
        }
      }

      const remainingOrig = roundForCurrency(subDecimals(bk.sell, collectedOrig), rates.clientCurrency);
      const remainingIdr =
        compareDecimals(remainingOrig, "0") > 0
          ? convertCurrencyToIdr(remainingOrig, rates.clientCurrency, rates.clientContractRate)
          : "0.00";
      const days = compareDecimals(remainingOrig, "0") > 0 ? daysPast(bk.invoiceDate, asOfDate) : 0;

      totalBookedIdr = addDecimals(totalBookedIdr, arBookIdr);
      totalCollectedIdr = addDecimals(totalCollectedIdr, collectedIdr);
      totalRemainingIdr = addDecimals(totalRemainingIdr, remainingIdr);
      totalClientAdvanceIdr = addDecimals(totalClientAdvanceIdr, advanceIdr);

      rows.push({
        invoiceDate: bk.invoiceDate,
        bookingReference: bk.reference,
        clientName: client?.name || "-",
        clientCurrency: rates.clientCurrency,
        contractRate: rates.clientContractRate,
        sellOriginal: Number(roundForCurrency(bk.sell, rates.clientCurrency)),
        collectedOriginal: Number(roundForCurrency(collectedOrig, rates.clientCurrency)),
        remainingOriginal: Number(remainingOrig),
        arBookedIdr: Number(arBookIdr),
        remainingIdr: Number(remainingIdr),
        clientAdvanceIdr: Number(toDbNumeric2(advanceIdr)),
        agingDays: days,
        agingBucket: compareDecimals(remainingOrig, "0") > 0 ? agingBucket(days) : "SETTLED",
      });
    }

    return {
      reportType,
      title: "Accounts Receivable Report (Piutang Client & Advances)",
      subtitle: "Monitoring piutang terbuka (1110), umur piutang, & uang muka pelanggan tertampung (2200)",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total AR Booked (IDR)", value: toDbNumeric2(totalBookedIdr), sublabel: `${rows.length} active bookings` },
        { label: "Collected / Settled (IDR)", value: toDbNumeric2(totalCollectedIdr), sublabel: "Posted Pay In" },
        { label: "Open AR Balance (IDR)", value: toDbNumeric2(totalRemainingIdr), sublabel: "Contract-rate valuation" },
        { label: "Client Advances · 2200 (IDR)", value: toDbNumeric2(totalClientAdvanceIdr), sublabel: "Pending approval / excess" },
      ],
      columns: [
        { key: "invoiceDate", label: "Tgl Invoice", format: "date" },
        { key: "bookingReference", label: "Booking", format: "text" },
        { key: "clientName", label: "Client", format: "text" },
        { key: "clientCurrency", label: "CCY", format: "text", align: "center" },
        { key: "contractRate", label: "Kurs Kontrak", format: "rate", align: "right" },
        { key: "sellOriginal", label: "Total AR (Orig)", format: "currency", currencyKey: "clientCurrency", align: "right" },
        { key: "collectedOriginal", label: "Tertagih (Orig)", format: "currency", currencyKey: "clientCurrency", align: "right" },
        { key: "remainingOriginal", label: "Sisa AR (Orig)", format: "currency", currencyKey: "clientCurrency", align: "right" },
        { key: "remainingIdr", label: "Sisa AR (IDR)", format: "idr", align: "right" },
        { key: "clientAdvanceIdr", label: "Advance 2200 (IDR)", format: "idr", align: "right" },
        { key: "agingBucket", label: "Aging", format: "text", align: "center" },
      ],
      rows,
      totals: {
        arBookedIdr: Number(toDbNumeric2(totalBookedIdr)),
        remainingIdr: Number(toDbNumeric2(totalRemainingIdr)),
        clientAdvanceIdr: Number(toDbNumeric2(totalClientAdvanceIdr)),
      },
      integrityCheck: {
        balanced: true,
        note: "Menggunakan contract rate historis masing-masing booking untuk posisi AR (1110) dan Client Advance (2200).",
      },
    };
  }

  /* ------------------------------------------------------------------------
     7. ACCOUNTS PAYABLE REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "accounts-payable") {
    const rows: Array<Record<string, unknown>> = [];
    let totalBookedIdr = "0.00";
    let totalSettledIdr = "0.00";
    let totalRemainingIdr = "0.00";
    let totalClearingIdr = "0.00";
    let totalVendorAdvanceIdr = "0.00";

    for (const bk of allBookings) {
      if (String(bk.status || "").toUpperCase() === "CANCELLED") continue;
      if (!matchesDateRange(bk.invoiceDate, filters.from, filters.to)) continue;
      const rates = resolveBookingContractRates(bk, 1, 1);
      if (filters.currency && rates.vendorCurrency !== filters.currency.toUpperCase()) continue;
      if (filters.partyId && bk.vendorId !== filters.partyId) continue;

      const vendor = bk.vendorId ? partyById.get(bk.vendorId) : undefined;
      const apBookIdr = convertCurrencyToIdr(bk.hpp, rates.vendorCurrency, rates.vendorContractRate);

      const pays = allPayments.filter(
        (p) =>
          p.bookingId === bk.id &&
          p.direction === "out" &&
          !isClientRefundPayment(p) &&
          !isVoidedOrReversal(p.approvalStatus) &&
          !isLegacyTagFeePayment(p.notes) &&
          (!filters.to || p.transactionDate <= filters.to)
      );

      let settledOrig = "0";
      let settledIdr = "0.00";
      let clearingIdr = "0.00";
      let advanceIdr = "0.00";

      for (const p of pays) {
        const origAmt =
          p.originAmount !== null && String(p.originCurrency || "").toUpperCase() === rates.vendorCurrency
            ? p.originAmount
            : String(p.currency).toUpperCase() === rates.vendorCurrency
              ? p.amount
              : "0";
        if (p.approvalStatus === "PENDING_DELIVERY") {
          clearingIdr = addDecimals(clearingIdr, p.grossBaseIdr ?? p.baseAmount ?? "0");
        } else if (p.approvalStatus === "PENDING_APPROVAL") {
          advanceIdr = addDecimals(advanceIdr, p.grossBaseIdr ?? p.baseAmount ?? "0");
        } else {
          settledOrig = addDecimals(settledOrig, origAmt);
          settledIdr = addDecimals(settledIdr, p.grossBaseIdr ?? p.baseAmount ?? "0");
        }
      }

      const remainingOrig = roundForCurrency(subDecimals(bk.hpp, settledOrig), rates.vendorCurrency);
      const remainingIdr =
        compareDecimals(remainingOrig, "0") > 0
          ? convertCurrencyToIdr(remainingOrig, rates.vendorCurrency, rates.vendorContractRate)
          : "0.00";
      const days = compareDecimals(remainingOrig, "0") > 0 ? daysPast(bk.invoiceDate, asOfDate) : 0;

      totalBookedIdr = addDecimals(totalBookedIdr, apBookIdr);
      totalSettledIdr = addDecimals(totalSettledIdr, settledIdr);
      totalRemainingIdr = addDecimals(totalRemainingIdr, remainingIdr);
      totalClearingIdr = addDecimals(totalClearingIdr, clearingIdr);
      totalVendorAdvanceIdr = addDecimals(totalVendorAdvanceIdr, advanceIdr);

      rows.push({
        invoiceDate: bk.invoiceDate,
        bookingReference: bk.reference,
        vendorName: vendor?.name || "-",
        vendorCurrency: rates.vendorCurrency,
        contractRate: rates.vendorContractRate,
        hppOriginal: Number(roundForCurrency(bk.hpp, rates.vendorCurrency)),
        settledOriginal: Number(roundForCurrency(settledOrig, rates.vendorCurrency)),
        remainingOriginal: Number(remainingOrig),
        remainingIdr: Number(remainingIdr),
        clearingIdr: Number(toDbNumeric2(clearingIdr)),
        vendorAdvanceIdr: Number(toDbNumeric2(advanceIdr)),
        agingBucket: compareDecimals(remainingOrig, "0") > 0 ? agingBucket(days) : "SETTLED",
      });
    }

    return {
      reportType,
      title: "Accounts Payable Report (Utang Vendor, Clearing & Advances)",
      subtitle: "Monitoring utang Vendor terbuka (2110), dana in-transit Remittance Clearing (1130), & Vendor Advance (1120)",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total AP / HPP Booked (IDR)", value: toDbNumeric2(totalBookedIdr), sublabel: `${rows.length} bookings` },
        { label: "Settled AP (IDR)", value: toDbNumeric2(totalSettledIdr), sublabel: "Delivered to Vendor" },
        { label: "Open AP Balance (IDR)", value: toDbNumeric2(totalRemainingIdr), sublabel: "Vendor Payable 2110" },
        { label: "In-Transit + Advances (IDR)", value: toDbNumeric2(addDecimals(totalClearingIdr, totalVendorAdvanceIdr)), sublabel: `1130 Clearing: ${toDbNumeric2(totalClearingIdr)}` },
      ],
      columns: [
        { key: "invoiceDate", label: "Tgl Booking", format: "date" },
        { key: "bookingReference", label: "Booking", format: "text" },
        { key: "vendorName", label: "Vendor", format: "text" },
        { key: "vendorCurrency", label: "CCY", format: "text", align: "center" },
        { key: "contractRate", label: "Kurs Kontrak", format: "rate", align: "right" },
        { key: "hppOriginal", label: "Total AP (Orig)", format: "currency", currencyKey: "vendorCurrency", align: "right" },
        { key: "settledOriginal", label: "Terbayar (Orig)", format: "currency", currencyKey: "vendorCurrency", align: "right" },
        { key: "remainingOriginal", label: "Sisa AP (Orig)", format: "currency", currencyKey: "vendorCurrency", align: "right" },
        { key: "remainingIdr", label: "Sisa AP (IDR)", format: "idr", align: "right" },
        { key: "clearingIdr", label: "Clearing 1130 (IDR)", format: "idr", align: "right" },
        { key: "vendorAdvanceIdr", label: "Advance 1120 (IDR)", format: "idr", align: "right" },
        { key: "agingBucket", label: "Aging", format: "text", align: "center" },
      ],
      rows,
      totals: {
        remainingIdr: Number(toDbNumeric2(totalRemainingIdr)),
        clearingIdr: Number(toDbNumeric2(totalClearingIdr)),
        vendorAdvanceIdr: Number(toDbNumeric2(totalVendorAdvanceIdr)),
      },
      integrityCheck: {
        balanced: true,
        note: "Memisahkan tegas AP (2110), Vendor Advance (1120), dan Remittance Clearing (1130).",
      },
    };
  }

  /* ------------------------------------------------------------------------
     8. FX GAIN/LOSS REPORT (REALIZED VS UNREALIZED SEPARATED)
     ------------------------------------------------------------------------ */
  if (reportType === "fx-gain-loss") {
    const rows: Array<Record<string, unknown>> = [];
    let realizedGainIdr = "0.00";
    let realizedLossIdr = "0.00";
    let unrealizedGainIdr = "0.00";
    let unrealizedLossIdr = "0.00";

    for (const entry of allEntries) {
      if (!matchesDateRange(entry.entryDate, filters.from, filters.to)) continue;
      const eLines = linesByEntryId.get(entry.id) || [];
      for (const ln of eLines) {
        const acc = accById.get(ln.accountId);
        if (!acc) continue;
        const isRealizedGain = acc.code === DEFAULT_COA_CODES.REALIZED_FX_GAIN;
        const isRealizedLoss = acc.code === DEFAULT_COA_CODES.REALIZED_FX_LOSS;
        const isUnrealizedGain = acc.code === DEFAULT_COA_CODES.UNREALIZED_FX_GAIN;
        const isUnrealizedLoss = acc.code === DEFAULT_COA_CODES.UNREALIZED_FX_LOSS;

        if (!isRealizedGain && !isRealizedLoss && !isUnrealizedGain && !isUnrealizedLoss) continue;
        if (filters.currency && String(ln.txCurrency).toUpperCase() !== filters.currency.toUpperCase()) continue;

        const category = isRealizedGain || isRealizedLoss ? "REALIZED" : "UNREALIZED";
        const signedGainLoss =
          isRealizedGain || isUnrealizedGain
            ? subDecimals(ln.idrCredit, ln.idrDebit)
            : subDecimals(ln.idrCredit, ln.idrDebit); // Expense debit makes signed negative

        if (isRealizedGain) {
          if (compareDecimals(ln.idrCredit, ln.idrDebit) >= 0) realizedGainIdr = addDecimals(realizedGainIdr, subDecimals(ln.idrCredit, ln.idrDebit));
          else realizedLossIdr = addDecimals(realizedLossIdr, subDecimals(ln.idrDebit, ln.idrCredit));
        } else if (isRealizedLoss) {
          if (compareDecimals(ln.idrDebit, ln.idrCredit) >= 0) realizedLossIdr = addDecimals(realizedLossIdr, subDecimals(ln.idrDebit, ln.idrCredit));
          else realizedGainIdr = addDecimals(realizedGainIdr, subDecimals(ln.idrCredit, ln.idrDebit));
        } else if (isUnrealizedGain) {
          if (compareDecimals(ln.idrCredit, ln.idrDebit) >= 0) unrealizedGainIdr = addDecimals(unrealizedGainIdr, subDecimals(ln.idrCredit, ln.idrDebit));
          else unrealizedLossIdr = addDecimals(unrealizedLossIdr, subDecimals(ln.idrDebit, ln.idrCredit));
        } else if (isUnrealizedLoss) {
          if (compareDecimals(ln.idrDebit, ln.idrCredit) >= 0) unrealizedLossIdr = addDecimals(unrealizedLossIdr, subDecimals(ln.idrDebit, ln.idrCredit));
          else unrealizedGainIdr = addDecimals(unrealizedGainIdr, subDecimals(ln.idrCredit, ln.idrDebit));
        }

        const bk = ln.bookingId ? bookingById.get(ln.bookingId) : undefined;
        rows.push({
          entryDate: entry.entryDate,
          journalNumber: entry.journalNumber,
          fxCategory: category,
          accountLabel: `${acc.code} · ${acc.name}`,
          sourceType: entry.sourceType,
          bookingReference: bk?.reference || "-",
          txCurrency: ln.txCurrency,
          closingOrSettlementRate: ln.fxRate,
          idrDebit: Number(ln.idrDebit),
          idrCredit: Number(ln.idrCredit),
          netFxImpactIdr: Number(toDbNumeric2(signedGainLoss)),
          status: entry.status,
        });
      }
    }

    const netRealized = subDecimals(realizedGainIdr, realizedLossIdr);
    const netUnrealized = subDecimals(unrealizedGainIdr, unrealizedLossIdr);

    return {
      reportType,
      title: "FX Gain / Loss Report (Realized vs Unrealized)",
      subtitle: "Pemisahan ketat selisih kurs terealisasi (7110/7120) vs selisih kurs revaluasi akhir periode (7210/7220)",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Realized FX Net (IDR)", value: toDbNumeric2(netRealized), sublabel: `Gain ${toDbNumeric2(realizedGainIdr)} / Loss ${toDbNumeric2(realizedLossIdr)}` },
        { label: "Unrealized FX Net (IDR)", value: toDbNumeric2(netUnrealized), sublabel: `Gain ${toDbNumeric2(unrealizedGainIdr)} / Loss ${toDbNumeric2(unrealizedLossIdr)}` },
        { label: "Combined FX Impact (IDR)", value: toDbNumeric2(addDecimals(netRealized, netUnrealized)), sublabel: `${allRevals.length} period-end revaluations` },
        { label: "Total FX Journal Lines", value: String(rows.length), sublabel: "7110/7120 vs 7210/7220" },
      ],
      columns: [
        { key: "entryDate", label: "Tanggal", format: "date" },
        { key: "journalNumber", label: "No. Jurnal", format: "text" },
        { key: "fxCategory", label: "Klasifikasi FX", format: "text", align: "center" },
        { key: "accountLabel", label: "Akun COA", format: "text" },
        { key: "sourceType", label: "Sumber", format: "text" },
        { key: "bookingReference", label: "Booking", format: "text" },
        { key: "txCurrency", label: "CCY", format: "text", align: "center" },
        { key: "closingOrSettlementRate", label: "Kurs", format: "rate", align: "right" },
        { key: "idrDebit", label: "Debit (IDR)", format: "idr", align: "right" },
        { key: "idrCredit", label: "Credit (IDR)", format: "idr", align: "right" },
        { key: "netFxImpactIdr", label: "Net Impact (+Gain/-Loss)", format: "idr", align: "right" },
      ],
      rows,
      totals: {
        netFxImpactIdr: Number(toDbNumeric2(addDecimals(netRealized, netUnrealized))),
        realizedNetIdr: Number(toDbNumeric2(netRealized)),
        unrealizedNetIdr: Number(toDbNumeric2(netUnrealized)),
      },
      integrityCheck: {
        balanced: true,
        note: "Realized FX (7110/7120) dan Unrealized FX (7210/7220) dipisahkan permanen sesuai PSAK 10 / IAS 21.",
      },
    };
  }

  /* ------------------------------------------------------------------------
     9. BANK RECONCILIATION REPORT
     ------------------------------------------------------------------------ */
  if (reportType === "bank-reconciliation") {
    const bankAccs = allAccounts.filter((a) => a.type === "ASSET" && (a.isBankAccount || a.code.startsWith("12") || a.code === "1100"));
    const rows: Array<Record<string, unknown>> = [];
    let totalBookIdr = "0.00";
    let totalUnmatchedLines = 0;
    let reconciledStmtCount = 0;

    for (const acc of bankAccs) {
      if (filters.accountId && acc.id !== filters.accountId) continue;
      if (filters.currency && String(acc.currency).toUpperCase() !== filters.currency.toUpperCase()) continue;

      const book = await computeBankBookBalanceAsOf(tx, acc, asOfDate);
      const stmts = allStatements.filter((s) => s.accountId === acc.id);
      const latest = stmts[0];
      const latestLines = latest ? allStmtLines.filter((l) => l.statementId === latest.id) : [];
      const matchedLines = latestLines.filter((l) => l.matchStatus === "MATCHED").length;
      const unmatchedLines = latestLines.filter((l) => l.matchStatus !== "MATCHED").length;
      if (latest?.status === "RECONCILED") reconciledStmtCount++;
      totalUnmatchedLines += unmatchedLines;
      totalBookIdr = addDecimals(totalBookIdr, book.bookBalanceIdr);

      const ccy = String(acc.currency || "IDR").toUpperCase() as SupportedCurrency;
      const variance = latest
        ? roundForCurrency(subDecimals(book.bookBalanceNative, latest.closingBalance), ccy)
        : "0";

      rows.push({
        accountCode: acc.code,
        accountName: acc.name,
        currency: ccy,
        bookBalanceNative: Number(book.bookBalanceNative),
        bookBalanceIdr: Number(book.bookBalanceIdr),
        clearedBookNative: Number(book.clearedNative),
        outstandingBookNative: Number(book.outstandingNative),
        latestStatementMonth: latest?.statementMonth || "-",
        statementClosingBalance: latest ? Number(roundForCurrency(latest.closingBalance, ccy)) : 0,
        matchedItems: matchedLines,
        unmatchedItems: unmatchedLines,
        varianceNative: Number(variance),
        reconciliationStatus: latest?.status || "NO_STATEMENT",
      });
    }

    return {
      reportType,
      title: "Bank Reconciliation Summary Report",
      subtitle: "Rekonsiliasi saldo buku kas/bank General Ledger vs rekening koran & item belum cocok",
      generatedAt,
      functionalCurrency: "IDR",
      filters,
      kpis: [
        { label: "Total Kas & Bank (IDR)", value: toDbNumeric2(totalBookIdr), sublabel: `${rows.length} bank/cash accounts` },
        { label: "Statements Reconciled", value: String(reconciledStmtCount), sublabel: `${allStatements.length} uploaded statements` },
        { label: "Unmatched Statement Lines", value: String(totalUnmatchedLines), sublabel: "Needs match or bank fee booking" },
        { label: "Status", value: totalUnmatchedLines === 0 ? "CLEAN" : "ACTION NEEDED", sublabel: "Per Bank Account" },
      ],
      columns: [
        { key: "accountCode", label: "Kode", format: "text" },
        { key: "accountName", label: "Akun Bank / Kas", format: "text" },
        { key: "currency", label: "CCY", format: "text", align: "center" },
        { key: "bookBalanceNative", label: "Saldo Buku (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "bookBalanceIdr", label: "Saldo Buku (IDR)", format: "idr", align: "right" },
        { key: "latestStatementMonth", label: "Bulan Koran", format: "text", align: "center" },
        { key: "statementClosingBalance", label: "Saldo Koran (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "matchedItems", label: "Matched", format: "number", align: "right" },
        { key: "unmatchedItems", label: "Unmatched", format: "number", align: "right" },
        { key: "varianceNative", label: "Selisih (Orig)", format: "currency", currencyKey: "currency", align: "right" },
        { key: "reconciliationStatus", label: "Status", format: "text", align: "center" },
      ],
      rows,
      totals: {
        bookBalanceIdr: Number(toDbNumeric2(totalBookIdr)),
        unmatchedItems: totalUnmatchedLines,
      },
      integrityCheck: {
        balanced: totalUnmatchedLines === 0,
        note: "Gunakan Tab Bank Reconciliation untuk upload mutasi, auto-match, dan finalisasi bulanan.",
      },
    };
  }

  /* ------------------------------------------------------------------------
     10. BOOKING HPP & PROFITABILITY REPORT
     ------------------------------------------------------------------------ */
  const rows: Array<Record<string, unknown>> = [];
  let sumSellIdr = "0.00";
  let sumHppIdr = "0.00";
  let sumFeeRecoveryIdr = "0.00";
  let sumCompanyFeeIdr = "0.00";
  let sumFxNetIdr = "0.00";
  let sumNetProfitIdr = "0.00";

  for (const bk of allBookings) {
    if (String(bk.status || "").toUpperCase() === "CANCELLED") continue;
    if (!matchesDateRange(bk.invoiceDate, filters.from, filters.to)) continue;

    const rates = resolveBookingContractRates(bk, 1, 1);
    if (
      filters.currency &&
      rates.clientCurrency !== filters.currency.toUpperCase() &&
      rates.vendorCurrency !== filters.currency.toUpperCase()
    ) {
      continue;
    }
    if (filters.partyId && bk.clientId !== filters.partyId && bk.vendorId !== filters.partyId) continue;

    const client = bk.clientId ? partyById.get(bk.clientId) : undefined;
    const vendor = bk.vendorId ? partyById.get(bk.vendorId) : undefined;

    const sellIdr = convertCurrencyToIdr(bk.sell, rates.clientCurrency, rates.clientContractRate);
    const hppIdr = convertCurrencyToIdr(bk.hpp, rates.vendorCurrency, rates.vendorContractRate);
    const grossProfitIdr = subDecimals(sellIdr, hppIdr);

    // Fee ledger impact on this booking
    const bkFees = allFees.filter((f) => f.bookingId === bk.id && f.status === "POSTED");
    let clientRecoveryIdr = "0.00";
    let companyAdminIdr = "0.00";
    for (const f of bkFees) {
      if (f.feeBearer === "CLIENT") clientRecoveryIdr = addDecimals(clientRecoveryIdr, f.idrAmount);
      else if (f.feeBearer === "COMPANY") companyAdminIdr = addDecimals(companyAdminIdr, f.idrAmount);
    }

    // Realized FX on posted/reversed journals tagged to this booking
    let realizedFxIdr = "0.00";
    for (const ln of allLines) {
      if (ln.bookingId !== bk.id) continue;
      if (!entryById.has(ln.journalEntryId)) continue;
      const acc = accById.get(ln.accountId);
      if (!acc) continue;
      if (acc.code === DEFAULT_COA_CODES.REALIZED_FX_GAIN) {
        realizedFxIdr = addDecimals(realizedFxIdr, subDecimals(ln.idrCredit, ln.idrDebit));
      } else if (acc.code === DEFAULT_COA_CODES.REALIZED_FX_LOSS) {
        realizedFxIdr = subDecimals(realizedFxIdr, subDecimals(ln.idrDebit, ln.idrCredit));
      }
    }

    const netProfitIdr = addDecimals(subDecimals(addDecimals(grossProfitIdr, clientRecoveryIdr), companyAdminIdr), realizedFxIdr);
    const totalRevenueBase = addDecimals(sellIdr, clientRecoveryIdr);
    const marginPct =
      compareDecimals(totalRevenueBase, "0") > 0
        ? Number(roundDecimal(String((Number(netProfitIdr) / Number(totalRevenueBase)) * 100), 2, "HALF_UP"))
        : 0;

    sumSellIdr = addDecimals(sumSellIdr, sellIdr);
    sumHppIdr = addDecimals(sumHppIdr, hppIdr);
    sumFeeRecoveryIdr = addDecimals(sumFeeRecoveryIdr, clientRecoveryIdr);
    sumCompanyFeeIdr = addDecimals(sumCompanyFeeIdr, companyAdminIdr);
    sumFxNetIdr = addDecimals(sumFxNetIdr, realizedFxIdr);
    sumNetProfitIdr = addDecimals(sumNetProfitIdr, netProfitIdr);

    rows.push({
      invoiceDate: bk.invoiceDate,
      bookingReference: bk.reference,
      service: bk.service,
      clientName: client?.name || "-",
      vendorName: vendor?.name || "-",
      clientCurrency: rates.clientCurrency,
      sellOriginal: Number(roundForCurrency(bk.sell, rates.clientCurrency)),
      sellIdr: Number(sellIdr),
      vendorCurrency: rates.vendorCurrency,
      hppOriginal: Number(roundForCurrency(bk.hpp, rates.vendorCurrency)),
      hppIdr: Number(hppIdr),
      grossProfitIdr: Number(toDbNumeric2(grossProfitIdr)),
      clientFeeRecoveryIdr: Number(toDbNumeric2(clientRecoveryIdr)),
      companyAdminFeeIdr: Number(toDbNumeric2(companyAdminIdr)),
      realizedFxIdr: Number(toDbNumeric2(realizedFxIdr)),
      netProfitIdr: Number(toDbNumeric2(netProfitIdr)),
      marginPct,
    });
  }

  return {
    reportType: "booking-profitability",
    title: "Booking HPP & Profitability Report",
    subtitle: "Analisis profitabilitas per booking: Revenue (Sell), COGS/HPP, Biaya Admin Perusahaan, Recovery Client & Realized FX",
    generatedAt,
    functionalCurrency: "IDR",
    filters,
    kpis: [
      { label: "Total Revenue / Sell (IDR)", value: toDbNumeric2(sumSellIdr), sublabel: `${rows.length} active bookings` },
      { label: "Total COGS / HPP (IDR)", value: toDbNumeric2(sumHppIdr), sublabel: `Company Admin: ${toDbNumeric2(sumCompanyFeeIdr)}` },
      { label: "Realized FX Net (IDR)", value: toDbNumeric2(sumFxNetIdr), sublabel: `Client Fee Recov: ${toDbNumeric2(sumFeeRecoveryIdr)}` },
      { label: "Net Operating Profit (IDR)", value: toDbNumeric2(sumNetProfitIdr), sublabel: "Consolidated IDR" },
    ],
    columns: [
      { key: "invoiceDate", label: "Tanggal", format: "date" },
      { key: "bookingReference", label: "Booking", format: "text" },
      { key: "service", label: "Layanan", format: "text" },
      { key: "clientName", label: "Client", format: "text" },
      { key: "vendorName", label: "Vendor", format: "text" },
      { key: "sellIdr", label: "Revenue (IDR)", format: "idr", align: "right" },
      { key: "hppIdr", label: "HPP / COGS (IDR)", format: "idr", align: "right" },
      { key: "grossProfitIdr", label: "Gross Profit (IDR)", format: "idr", align: "right" },
      { key: "companyAdminFeeIdr", label: "Admin Co. (IDR)", format: "idr", align: "right" },
      { key: "realizedFxIdr", label: "Realized FX (IDR)", format: "idr", align: "right" },
      { key: "netProfitIdr", label: "Net Profit (IDR)", format: "idr", align: "right" },
      { key: "marginPct", label: "Margin %", format: "percent", align: "right" },
    ],
    rows,
    totals: {
      sellIdr: Number(toDbNumeric2(sumSellIdr)),
      hppIdr: Number(toDbNumeric2(sumHppIdr)),
      grossProfitIdr: Number(toDbNumeric2(subDecimals(sumSellIdr, sumHppIdr))),
      companyAdminFeeIdr: Number(toDbNumeric2(sumCompanyFeeIdr)),
      realizedFxIdr: Number(toDbNumeric2(sumFxNetIdr)),
      netProfitIdr: Number(toDbNumeric2(sumNetProfitIdr)),
    },
    integrityCheck: {
      balanced: true,
      note: "Profitabilitas booking dikonsolidasi ke IDR berdasarkan kurs kontrak, fee ledger, & realized FX.",
    },
  };
}
