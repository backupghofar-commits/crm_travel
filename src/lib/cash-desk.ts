export type CashDeskCurrency = "IDR" | "SAR" | "USD";
export type AgingBucketKey = "CURRENT" | "1_30" | "31_60" | "61_90" | "90_PLUS";
export type RecoveryPriority = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export interface CashDeskAccountLike {
  id: number;
  code: string;
  name: string;
  type: string;
  currency: string;
  openingBalance: string | number;
  nativeOpeningBalance?: string | number | null;
  idrOpeningBalance?: string | number | null;
  isBankAccount: boolean;
  isSystemControl?: boolean;
  active: boolean;
}

export interface CashDeskPartyLike {
  id: number;
  name: string;
  code: string;
  kind: string;
}

export interface CashDeskBookingLike {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  vendorId: number | null;
  currency: string;
  clientCurrency: string;
  vendorCurrency: string;
  sell: string | number;
  hpp: string | number;
  invoiceDate: string;
  status: string;
  clientContractRate?: string | number | null;
  vendorContractRate?: string | number | null;
}

export interface CashDeskPaymentLike {
  id: number;
  number: string;
  direction: string;
  transactionDate: string;
  partyId: number;
  bookingId: number | null;
  description: string;
  currency: string;
  amount: string | number;
  actualRate: string | number;
  baseAmount: string | number;
  originCurrency?: string | null;
  originRate?: string | number | null;
  originAmount?: string | number | null;
  method: string;
  accountId: number;
  adminFee?: string | number | null;
  adminFeeCurrency?: string | null;
  adminFeeBaseAmount?: string | number | null;
  grossAmount?: string | number | null;
  feeAmount?: string | number | null;
  netAmount?: string | number | null;
  grossBaseIdr?: string | number | null;
  feeBaseIdr?: string | number | null;
  netBaseIdr?: string | number | null;
  bankOutflowAmount?: string | number | null;
  bankOutflowBaseIdr?: string | number | null;
  feeBearer?: string | null;
  vendorSettlementModel?: string | null;
  approvalStatus?: string | null;
  notes?: string | null;
  journalEntryId?: number | null;
  voidedByPaymentId?: number | null;
  reversesPaymentId?: number | null;
  createdAt?: string | Date | null;
}

export interface CashDeskRemittanceLike {
  id: number;
  name: string;
  code: string;
  status: string;
}

export interface CashDeskRemittanceTransferLike {
  id: number;
  paymentId: number;
  remittanceId: number;
  status: string;
  workflowStage: string;
  requestedSarAmount?: string | number | null;
  exchangeRate?: string | number | null;
  adminFeeBaseIdr?: string | number | null;
  vendorId?: number | null;
  vendorName?: string | null;
  invoiceReference?: string | null;
  recipientName?: string | null;
  sentDate: string;
  confirmedDate?: string | null;
  notes?: string | null;
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").trim());
}

export function isPaymentActiveForSettlement(p: CashDeskPaymentLike): boolean {
  const approval = String(p.approvalStatus || "APPROVED").toUpperCase();
  if (approval === "REJECTED" || approval === "VOIDED" || approval === "PENDING") return false;
  if (p.voidedByPaymentId != null || p.reversesPaymentId != null) return false;
  const notes = String(p.notes || "");
  if (notes.includes("[REMITTANCE_ADMIN_FEE]") || notes.includes("[ADMIN_FEE_ONLY]")) return false;
  return true;
}

export function isClientRefundPayment(
  p: CashDeskPaymentLike,
  partyMap: Map<number, CashDeskPartyLike>
): boolean {
  if (String(p.direction).toLowerCase() !== "out") return false;
  const party = partyMap.get(p.partyId);
  return party?.kind === "client" || String(p.notes || "").includes("[CLIENT_REFUND|");
}

/**
 * Signed cash impact in IDR for Cashbook/Bankbook equations.
 * Honors explicit bankOutflowBaseIdr when recorded on Pay Out with COMPANY fee bearer.
 */
export function computeCashMovementIdr(p: CashDeskPaymentLike): number {
  const dir = String(p.direction || "").toLowerCase();
  const baseIdr = Number(p.baseAmount) || 0;
  const feeIdr = Number(p.feeBaseIdr ?? p.adminFeeBaseAmount ?? 0) || 0;
  const bearer = String(p.feeBearer || "NONE").toUpperCase();

  if (dir === "in") {
    // Bank receives net after incoming bank fee only if bearer is COMPANY and recorded explicitly
    const netIn =
      p.netBaseIdr !== null && p.netBaseIdr !== undefined && Number(p.netBaseIdr) > 0
        ? Number(p.netBaseIdr)
        : Math.max(0, baseIdr - (bearer === "COMPANY" ? feeIdr : 0));
    return round2(netIn);
  }

  // Pay Out: use bankOutflowBaseIdr when persisted by accounting engine
  if (
    p.bankOutflowBaseIdr !== null &&
    p.bankOutflowBaseIdr !== undefined &&
    Number(p.bankOutflowBaseIdr) > 0
  ) {
    return -round2(Number(p.bankOutflowBaseIdr));
  }
  const outflow = bearer === "COMPANY" ? baseIdr + feeIdr : baseIdr;
  return -round2(outflow);
}

export interface BookLedgerRow {
  paymentId: number;
  number: string;
  date: string;
  direction: string;
  accountId: number;
  accountCode: string;
  accountName: string;
  partyName: string;
  bookingRef: string | null;
  description: string;
  method: string;
  currency: string;
  amount: number;
  rate: number;
  inflowIdr: number;
  outflowIdr: number;
  feeIdr: number;
  feeBearer: string;
  runningBalanceIdr: number;
  journalEntryId: number | null;
  isVoidedOrReversal: boolean;
}

export interface BookLedgerSummary {
  bookType: "CASHBOOK" | "BANKBOOK";
  fromDate: string;
  toDate: string;
  accountId: number | "ALL";
  openingBalanceIdr: number;
  totalInflowIdr: number;
  totalOutflowIdr: number;
  closingBalanceIdr: number;
  equationBalanced: boolean;
  rows: BookLedgerRow[];
}

/**
 * Exact Cashbook / Bankbook ledger enforcing:
 *   Opening + Inflow - Outflow = Closing
 */
export function computeBookLedger(params: {
  bookType: "CASHBOOK" | "BANKBOOK";
  accounts: CashDeskAccountLike[];
  payments: CashDeskPaymentLike[];
  parties: CashDeskPartyLike[];
  bookings: CashDeskBookingLike[];
  fromDate: string;
  toDate: string;
  accountId?: number | "ALL";
}): BookLedgerSummary {
  const { bookType, accounts, payments, parties, bookings, fromDate, toDate, accountId = "ALL" } = params;
  const wantBank = bookType === "BANKBOOK";

  const scopedAccounts = accounts.filter(
    (a) =>
      String(a.type).toUpperCase() === "ASSET" &&
      !a.isSystemControl &&
      Boolean(a.isBankAccount) === wantBank &&
      (accountId === "ALL" || a.id === accountId)
  );
  const accountMap = new Map(scopedAccounts.map((a) => [a.id, a]));
  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));

  const baseOpening = round2(
    scopedAccounts.reduce((s, a) => s + (Number(a.idrOpeningBalance ?? a.openingBalance) || 0), 0)
  );

  const relevantPayments = payments
    .filter((p) => {
      if (!accountMap.has(p.accountId)) return false;
      const approval = String(p.approvalStatus || "APPROVED").toUpperCase();
      return approval !== "REJECTED" && approval !== "PENDING";
    })
    .sort((a, b) => {
      const cmp = String(a.transactionDate).localeCompare(String(b.transactionDate));
      return cmp !== 0 ? cmp : a.id - b.id;
    });

  let openingBalanceIdr = baseOpening;
  let totalInflowIdr = 0;
  let totalOutflowIdr = 0;
  const rows: BookLedgerRow[] = [];

  // Calculate opening first
  for (const p of relevantPayments) {
    if (p.transactionDate < fromDate) {
      openingBalanceIdr = round2(openingBalanceIdr + computeCashMovementIdr(p));
    }
  }

  let running = openingBalanceIdr;
  for (const p of relevantPayments) {
    if (p.transactionDate < fromDate || p.transactionDate > toDate) continue;
    const acc = accountMap.get(p.accountId)!;
    const signed = computeCashMovementIdr(p);
    const inflowIdr = signed > 0 ? signed : 0;
    const outflowIdr = signed < 0 ? Math.abs(signed) : 0;
    totalInflowIdr = round2(totalInflowIdr + inflowIdr);
    totalOutflowIdr = round2(totalOutflowIdr + outflowIdr);
    running = round2(running + signed);

    rows.push({
      paymentId: p.id,
      number: p.number,
      date: p.transactionDate,
      direction: p.direction,
      accountId: p.accountId,
      accountCode: acc.code,
      accountName: acc.name,
      partyName: partyMap.get(p.partyId)?.name || `Party #${p.partyId}`,
      bookingRef: p.bookingId ? bookingMap.get(p.bookingId)?.reference || `BK-${p.bookingId}` : null,
      description: p.description,
      method: p.method,
      currency: p.currency,
      amount: Number(p.amount) || 0,
      rate: Number(p.actualRate) || 1,
      inflowIdr,
      outflowIdr,
      feeIdr: round2(Number(p.feeBaseIdr ?? p.adminFeeBaseAmount ?? 0) || 0),
      feeBearer: String(p.feeBearer || "NONE").toUpperCase(),
      runningBalanceIdr: running,
      journalEntryId: p.journalEntryId ?? null,
      isVoidedOrReversal: p.voidedByPaymentId != null || p.reversesPaymentId != null,
    });
  }

  const closingBalanceIdr = round2(openingBalanceIdr + totalInflowIdr - totalOutflowIdr);
  const equationBalanced = Math.abs(closingBalanceIdr - running) < 0.01;

  return {
    bookType,
    fromDate,
    toDate,
    accountId,
    openingBalanceIdr,
    totalInflowIdr,
    totalOutflowIdr,
    closingBalanceIdr,
    equationBalanced,
    rows,
  };
}

export function computeAgingBucket(
  invoiceDate: string,
  referenceDate: string
): { bucket: AgingBucketKey; daysPast: number; label: string } {
  if (!isIsoDate(invoiceDate) || !isIsoDate(referenceDate)) {
    return { bucket: "CURRENT", daysPast: 0, label: "Current" };
  }
  const diff = Math.round(
    (new Date(`${referenceDate}T12:00:00Z`).getTime() - new Date(`${invoiceDate}T12:00:00Z`).getTime()) /
      86400000
  );
  const daysPast = Math.max(0, diff);
  if (daysPast === 0) return { bucket: "CURRENT", daysPast: 0, label: "Current" };
  if (daysPast <= 30) return { bucket: "1_30", daysPast, label: "1–30 days" };
  if (daysPast <= 60) return { bucket: "31_60", daysPast, label: "31–60 days" };
  if (daysPast <= 90) return { bucket: "61_90", daysPast, label: "61–90 days" };
  return { bucket: "90_PLUS", daysPast, label: "90+ days" };
}

export interface OutstandingBookingRow {
  bookingId: number;
  bookingRef: string;
  service: string;
  invoiceDate: string;
  partyId: number | null;
  partyName: string;
  side: "AR" | "AP";
  nativeCurrency: string;
  contractRate: number;
  billedNative: number;
  settledNative: number;
  outstandingNative: number;
  billedIdr: number;
  settledIdr: number;
  outstandingIdr: number;
  settlementCount: number;
  lastPaymentDate: string | null;
  daysOutstanding: number;
  agingBucket: AgingBucketKey;
  agingLabel: string;
  status: "SETTLED" | "PARTIAL" | "OPEN";
}

export interface AgingSummaryBuckets {
  CURRENT: number;
  "1_30": number;
  "31_60": number;
  "61_90": number;
  "90_PLUS": number;
  totalIdr: number;
}

function defaultRateForCurrency(currency: string): number {
  const c = String(currency || "SAR").toUpperCase();
  if (c === "IDR") return 1;
  if (c === "USD") return 16200;
  return 4300;
}

/**
 * Computes Receivables (AR) and Vendor Payables (AP) strictly preserving
 * independent clientCurrency/clientContractRate vs vendorCurrency/vendorContractRate.
 */
export function buildReceivablesAndPayables(params: {
  bookings: CashDeskBookingLike[];
  payments: CashDeskPaymentLike[];
  parties: CashDeskPartyLike[];
  referenceDate: string;
}): {
  receivables: OutstandingBookingRow[];
  payables: OutstandingBookingRow[];
  arAgingIdr: AgingSummaryBuckets;
  apAgingIdr: AgingSummaryBuckets;
} {
  const { bookings, payments, parties, referenceDate } = params;
  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const activePayments = payments.filter(isPaymentActiveForSettlement);

  const receivables: OutstandingBookingRow[] = [];
  const payables: OutstandingBookingRow[] = [];
  const arAgingIdr: AgingSummaryBuckets = { CURRENT: 0, "1_30": 0, "31_60": 0, "61_90": 0, "90_PLUS": 0, totalIdr: 0 };
  const apAgingIdr: AgingSummaryBuckets = { CURRENT: 0, "1_30": 0, "31_60": 0, "61_90": 0, "90_PLUS": 0, totalIdr: 0 };

  for (const b of bookings) {
    if (String(b.status || "").toLowerCase() === "cancelled") continue;
    const bPays = activePayments.filter((p) => p.bookingId === b.id);

    // ---- AR (Client side — independent client currency & contract rate) ----
    const clientCur = String(b.clientCurrency || b.currency || "SAR").toUpperCase();
    const clientRate =
      Number(b.clientContractRate) > 0
        ? Number(b.clientContractRate)
        : defaultRateForCurrency(clientCur);
    const sellNative = round2(Number(b.sell) || 0);
    if (sellNative > 0) {
      const inPays = bPays.filter((p) => String(p.direction).toLowerCase() === "in");
      const refunds = bPays.filter((p) => isClientRefundPayment(p, partyMap));

      const paidNative = round2(
        inPays.reduce((s, p) => {
          if (p.originCurrency && String(p.originCurrency).toUpperCase() === clientCur && Number(p.originAmount) > 0) {
            return s + Number(p.originAmount);
          }
          if (String(p.currency).toUpperCase() === clientCur) {
            return s + Number(p.amount);
          }
          return s + (Number(p.baseAmount) || 0) / clientRate;
        }, 0) -
          refunds.reduce((s, p) => {
            if (String(p.currency).toUpperCase() === clientCur) return s + Number(p.amount);
            return s + (Number(p.baseAmount) || 0) / clientRate;
          }, 0)
      );
      const settledNative = Math.max(0, round2(paidNative));
      const outstandingNative = Math.max(0, round2(sellNative - settledNative));
      const billedIdr = round2(sellNative * clientRate);
      const settledIdr = round2(Math.min(billedIdr, settledNative * clientRate));
      const outstandingIdr = round2(outstandingNative * clientRate);
      const aging = computeAgingBucket(b.invoiceDate, referenceDate);
      const lastDate = inPays.map((p) => p.transactionDate).sort().at(-1) || null;
      const status = outstandingNative <= 0.01 ? "SETTLED" : settledNative > 0.01 ? "PARTIAL" : "OPEN";

      const row: OutstandingBookingRow = {
        bookingId: b.id,
        bookingRef: b.reference,
        service: b.service,
        invoiceDate: b.invoiceDate,
        partyId: b.clientId,
        partyName: b.clientId ? partyMap.get(b.clientId)?.name || `Client #${b.clientId}` : "Unassigned",
        side: "AR",
        nativeCurrency: clientCur,
        contractRate: clientRate,
        billedNative: sellNative,
        settledNative,
        outstandingNative,
        billedIdr,
        settledIdr,
        outstandingIdr,
        settlementCount: inPays.length,
        lastPaymentDate: lastDate,
        daysOutstanding: aging.daysPast,
        agingBucket: aging.bucket,
        agingLabel: aging.label,
        status,
      };
      receivables.push(row);
      if (outstandingIdr > 0) {
        arAgingIdr[aging.bucket] = round2(arAgingIdr[aging.bucket] + outstandingIdr);
        arAgingIdr.totalIdr = round2(arAgingIdr.totalIdr + outstandingIdr);
      }
    }

    // ---- AP (Vendor side — independent vendor currency & contract rate) ----
    const vendorCur = String(b.vendorCurrency || b.currency || "SAR").toUpperCase();
    const vendorRate =
      Number(b.vendorContractRate) > 0
        ? Number(b.vendorContractRate)
        : defaultRateForCurrency(vendorCur);
    const hppNative = round2(Number(b.hpp) || 0);
    if (hppNative > 0) {
      const outPays = bPays.filter(
        (p) => String(p.direction).toLowerCase() === "out" && !isClientRefundPayment(p, partyMap)
      );
      const settledNative = round2(
        outPays.reduce((s, p) => {
          if (p.originCurrency && String(p.originCurrency).toUpperCase() === vendorCur && Number(p.originAmount) > 0) {
            return s + Number(p.originAmount);
          }
          if (String(p.currency).toUpperCase() === vendorCur) {
            return s + Number(p.amount);
          }
          return s + (Number(p.baseAmount) || 0) / vendorRate;
        }, 0)
      );
      const outstandingNative = Math.max(0, round2(hppNative - settledNative));
      const billedIdr = round2(hppNative * vendorRate);
      const settledIdr = round2(Math.min(billedIdr, settledNative * vendorRate));
      const outstandingIdr = round2(outstandingNative * vendorRate);
      const aging = computeAgingBucket(b.invoiceDate, referenceDate);
      const lastDate = outPays.map((p) => p.transactionDate).sort().at(-1) || null;
      const status = outstandingNative <= 0.01 ? "SETTLED" : settledNative > 0.01 ? "PARTIAL" : "OPEN";

      const row: OutstandingBookingRow = {
        bookingId: b.id,
        bookingRef: b.reference,
        service: b.service,
        invoiceDate: b.invoiceDate,
        partyId: b.vendorId,
        partyName: b.vendorId ? partyMap.get(b.vendorId)?.name || `Vendor #${b.vendorId}` : "Unassigned",
        side: "AP",
        nativeCurrency: vendorCur,
        contractRate: vendorRate,
        billedNative: hppNative,
        settledNative,
        outstandingNative,
        billedIdr,
        settledIdr,
        outstandingIdr,
        settlementCount: outPays.length,
        lastPaymentDate: lastDate,
        daysOutstanding: aging.daysPast,
        agingBucket: aging.bucket,
        agingLabel: aging.label,
        status,
      };
      payables.push(row);
      if (outstandingIdr > 0) {
        apAgingIdr[aging.bucket] = round2(apAgingIdr[aging.bucket] + outstandingIdr);
        apAgingIdr.totalIdr = round2(apAgingIdr.totalIdr + outstandingIdr);
      }
    }
  }

  return { receivables, payables, arAgingIdr, apAgingIdr };
}

export interface ArRecoveryItem extends OutstandingBookingRow {
  priority: RecoveryPriority;
  recommendedAction: string;
}

export function buildArRecoveryQueue(receivables: OutstandingBookingRow[]): ArRecoveryItem[] {
  return receivables
    .filter((r) => r.status !== "SETTLED" && r.outstandingIdr > 0)
    .map((r) => {
      let priority: RecoveryPriority = "LOW";
      let recommendedAction = "Send payment reminder";
      if (r.daysOutstanding >= 61) {
        priority = "CRITICAL";
        recommendedAction = "Immediate escalation & formal SOA";
      } else if (r.daysOutstanding >= 31) {
        priority = "HIGH";
        recommendedAction = "Call client finance & agree schedule";
      } else if (r.daysOutstanding >= 14) {
        priority = "MEDIUM";
        recommendedAction = "Send WhatsApp follow-up with invoice";
      }
      return { ...r, priority, recommendedAction };
    })
    .sort((a, b) => b.daysOutstanding - a.daysOutstanding || b.outstandingIdr - a.outstandingIdr);
}

export interface RemittanceClearingRow {
  transferId: number;
  paymentId: number;
  paymentNumber: string;
  remittanceId: number;
  remittanceName: string;
  vendorName: string;
  invoiceReference: string | null;
  workflowStage: string;
  status: string;
  sentDate: string;
  confirmedDate: string | null;
  currency: string;
  grossAmountIdr: number;
  adminFeeIdr: number;
  netRemittanceIdr: number;
  bankOutflowIdr: number;
  feeBearer: string;
  requestedSarAmount: number | null;
  exchangeRate: number | null;
  reconciled: boolean;
  autoClientChargeViolation: boolean;
  discrepancyNote: string | null;
}

/**
 * Reconciles gross, admin fee, net remittance, explicit fee bearer, and enforces Rule 8:
 * vendor remittance fees must NEVER be automatically charged to clients.
 */
export function buildRemittanceClearingRows(params: {
  transfers: CashDeskRemittanceTransferLike[];
  remittances: CashDeskRemittanceLike[];
  payments: CashDeskPaymentLike[];
}): RemittanceClearingRow[] {
  const remitMap = new Map(params.remittances.map((r) => [r.id, r]));
  const payMap = new Map(params.payments.map((p) => [p.id, p]));

  return params.transfers.map((t) => {
    const p = payMap.get(t.paymentId);
    const remit = remitMap.get(t.remittanceId);
    const bearer = String(p?.feeBearer || "NONE").toUpperCase();
    const grossIdr = round2(Number(p?.grossBaseIdr ?? p?.baseAmount ?? 0) || 0);
    const feeIdr = round2(Number(t.adminFeeBaseIdr ?? p?.feeBaseIdr ?? p?.adminFeeBaseAmount ?? 0) || 0);
    const netIdr =
      bearer === "VENDOR"
        ? round2(Math.max(0, grossIdr - feeIdr))
        : grossIdr;
    const bankOutflowIdr =
      p?.bankOutflowBaseIdr !== null && p?.bankOutflowBaseIdr !== undefined && Number(p.bankOutflowBaseIdr) > 0
        ? round2(Number(p.bankOutflowBaseIdr))
        : bearer === "COMPANY"
        ? round2(grossIdr + feeIdr)
        : grossIdr;

    const autoClientChargeViolation = bearer === "CLIENT";
    const expectedOutflow = bearer === "COMPANY" ? round2(grossIdr + feeIdr) : grossIdr;
    const diff = Math.abs(bankOutflowIdr - expectedOutflow);
    const reconciled = !autoClientChargeViolation && diff < 1;

    let discrepancyNote: string | null = null;
    if (autoClientChargeViolation) {
      discrepancyNote = "Blocked policy violation: vendor remittance fee marked CLIENT bearer.";
    } else if (diff >= 1) {
      discrepancyNote = `Bank outflow mismatch: expected ${expectedOutflow.toLocaleString("en-US")}, recorded ${bankOutflowIdr.toLocaleString("en-US")}.`;
    }

    return {
      transferId: t.id,
      paymentId: t.paymentId,
      paymentNumber: p?.number || `PAY-${t.paymentId}`,
      remittanceId: t.remittanceId,
      remittanceName: remit?.name || `Remittance #${t.remittanceId}`,
      vendorName: t.vendorName || "Vendor",
      invoiceReference: t.invoiceReference ?? null,
      workflowStage: t.workflowStage,
      status: t.status,
      sentDate: t.sentDate,
      confirmedDate: t.confirmedDate ?? null,
      currency: p?.currency || "SAR",
      grossAmountIdr: grossIdr,
      adminFeeIdr: feeIdr,
      netRemittanceIdr: netIdr,
      bankOutflowIdr,
      feeBearer: bearer,
      requestedSarAmount: t.requestedSarAmount !== null && t.requestedSarAmount !== undefined ? Number(t.requestedSarAmount) : null,
      exchangeRate: t.exchangeRate !== null && t.exchangeRate !== undefined ? Number(t.exchangeRate) : null,
      reconciled,
      autoClientChargeViolation,
      discrepancyNote,
    };
  });
}

export interface DuplicateCheckInput {
  bookingId: number;
  direction: "in" | "out";
  partyId: number;
  currency: string;
  amount: number;
  transactionDate: string;
  referenceNote?: string;
}

/**
 * Prevents accidental duplicate payment allocation on the same booking/party/direction/currency/amount
 * on the same day (while permitting distinct partial settlements or different dates).
 */
export function detectDuplicatePaymentAllocation(
  candidate: DuplicateCheckInput,
  existingPayments: CashDeskPaymentLike[]
): { isDuplicate: boolean; matchedPayment: CashDeskPaymentLike | null; reason: string | null } {
  const candAmt = round2(candidate.amount);
  const candCur = String(candidate.currency || "").toUpperCase();
  const candDir = String(candidate.direction || "").toLowerCase();
  const candDate = String(candidate.transactionDate || "").slice(0, 10);

  for (const p of existingPayments) {
    if (!isPaymentActiveForSettlement(p)) continue;
    if (p.bookingId !== candidate.bookingId) continue;
    if (String(p.direction).toLowerCase() !== candDir) continue;
    if (p.partyId !== candidate.partyId) continue;
    if (String(p.currency).toUpperCase() !== candCur) continue;
    if (Math.abs(round2(Number(p.amount)) - candAmt) > 0.009) continue;
    if (String(p.transactionDate).slice(0, 10) !== candDate) continue;

    return {
      isDuplicate: true,
      matchedPayment: p,
      reason: `Exact duplicate allocation matches ${p.number} (${candCur} ${candAmt.toLocaleString("en-US")} on ${candDate}).`,
    };
  }
  return { isDuplicate: false, matchedPayment: null, reason: null };
}

export function safeCashDeskCsvCell(value: unknown): string {
  let s = String(value ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}
