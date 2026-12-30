export interface StatementAccountLike {
  id: number;
  code: string;
  name: string;
  type: string; // ASSET | LIABILITY | EQUITY | REVENUE | INCOME | COGS | EXPENSE
  currency: string;
  isBankAccount?: boolean;
  openingBalance?: string | number | null;
  idrOpeningBalance?: string | number | null;
}

export interface StatementJournalLike {
  id: number;
  journalNumber: string;
  entryDate: string;
  sourceType: string;
  sourceId: number | null;
  status: string; // DRAFT | APPROVED | POSTED | REVERSED
  description: string;
  reversesJournalId?: number | null;
}

export interface StatementJournalLineLike {
  id?: number;
  journalEntryId: number;
  accountId: number;
  idrDebit: string | number;
  idrCredit: string | number;
  txCurrency?: string | null;
  txDebit?: string | number | null;
  txCredit?: string | number | null;
}

export interface ReconPaymentLike {
  id: number;
  number: string;
  direction: string;
  transactionDate: string;
  baseAmount: string | number;
  grossBaseIdr?: string | number | null;
  approvalStatus?: string | null;
  journalEntryId?: number | null;
  voidedByPaymentId?: number | null;
  reversesPaymentId?: number | null;
  notes?: string | null;
}

export interface ReconBookingLike {
  id: number;
  reference: string;
  invoiceDate: string;
  status: string;
  sell: string | number;
  hpp: string | number;
  arJournalEntryId?: number | null;
  apJournalEntryId?: number | null;
}

function r2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeAccountBucket(acc: StatementAccountLike): "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "COGS" | "EXPENSE" {
  const t = String(acc.type || "").toUpperCase();
  const code = String(acc.code || "").trim();
  if (t === "ASSET" || code.startsWith("1")) return "ASSET";
  if (t === "LIABILITY" || code.startsWith("2")) return "LIABILITY";
  if (t === "EQUITY" || code.startsWith("3")) return "EQUITY";
  if (t === "REVENUE" || t === "INCOME" || code.startsWith("4") || code.startsWith("7")) return "REVENUE";
  if (t === "COGS" || code.startsWith("5")) return "COGS";
  return "EXPENSE";
}

function isCashOrBankAccount(acc: StatementAccountLike): boolean {
  if (acc.isBankAccount) return true;
  const code = String(acc.code || "").trim();
  const name = String(acc.name || "").toLowerCase();
  return /^11[0-2]\d/.test(code) || name.includes("kas") || name.includes("cash") || name.includes("bank");
}

function activePostedJournals(journals: StatementJournalLike[], toDate?: string): StatementJournalLike[] {
  return journals.filter((j) => {
    const st = String(j.status || "").toUpperCase();
    // Draft & unposted approved journals MUST NEVER hit the GL statements
    if (st !== "POSTED" && st !== "REVERSED") return false;
    if (toDate && j.entryDate > toDate) return false;
    return true;
  });
}

export interface StatementLineItem {
  accountId: number;
  code: string;
  name: string;
  bucket: string;
  debitIdr: number;
  creditIdr: number;
  balanceIdr: number;
}

export interface TrialBalanceStatement {
  asOf: string;
  totalDebitIdr: number;
  totalCreditIdr: number;
  differenceIdr: number;
  isBalanced: boolean;
  lines: StatementLineItem[];
}

export function buildTrialBalanceStatement(params: {
  accounts: StatementAccountLike[];
  journals: StatementJournalLike[];
  journalLines: StatementJournalLineLike[];
  asOf: string;
}): TrialBalanceStatement {
  const postedIds = new Set(activePostedJournals(params.journals, params.asOf).map((j) => j.id));
  const totals = new Map<number, { dr: number; cr: number }>();

  for (const ln of params.journalLines) {
    if (!postedIds.has(ln.journalEntryId)) continue;
    const prev = totals.get(ln.accountId) || { dr: 0, cr: 0 };
    prev.dr = r2(prev.dr + (Number(ln.idrDebit) || 0));
    prev.cr = r2(prev.cr + (Number(ln.idrCredit) || 0));
    totals.set(ln.accountId, prev);
  }

  let totalDebitIdr = 0;
  let totalCreditIdr = 0;
  const lines: StatementLineItem[] = [];

  for (const acc of params.accounts) {
    const t = totals.get(acc.id);
    if (!t || (t.dr === 0 && t.cr === 0)) continue;
    const bucket = normalizeAccountBucket(acc);
    const naturalDebit = bucket === "ASSET" || bucket === "COGS" || bucket === "EXPENSE";
    const balanceIdr = r2(naturalDebit ? t.dr - t.cr : t.cr - t.dr);
    totalDebitIdr = r2(totalDebitIdr + t.dr);
    totalCreditIdr = r2(totalCreditIdr + t.cr);
    lines.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      bucket,
      debitIdr: t.dr,
      creditIdr: t.cr,
      balanceIdr,
    });
  }

  lines.sort((a, b) => a.code.localeCompare(b.code));
  const differenceIdr = r2(totalDebitIdr - totalCreditIdr);

  return {
    asOf: params.asOf,
    totalDebitIdr,
    totalCreditIdr,
    differenceIdr,
    isBalanced: Math.abs(differenceIdr) < 0.01,
    lines,
  };
}

export interface ProfitAndLossStatement {
  fromDate: string;
  toDate: string;
  revenue: StatementLineItem[];
  cogs: StatementLineItem[];
  expenses: StatementLineItem[];
  totalRevenueIdr: number;
  totalCogsIdr: number;
  grossProfitIdr: number;
  totalExpensesIdr: number;
  netIncomeIdr: number;
}

export function buildProfitAndLossStatement(params: {
  accounts: StatementAccountLike[];
  journals: StatementJournalLike[];
  journalLines: StatementJournalLineLike[];
  fromDate: string;
  toDate: string;
}): ProfitAndLossStatement {
  const periodPostedIds = new Set(
    activePostedJournals(params.journals, params.toDate)
      .filter((j) => j.entryDate >= params.fromDate)
      .map((j) => j.id)
  );
  const totals = new Map<number, { dr: number; cr: number }>();

  for (const ln of params.journalLines) {
    if (!periodPostedIds.has(ln.journalEntryId)) continue;
    const prev = totals.get(ln.accountId) || { dr: 0, cr: 0 };
    prev.dr = r2(prev.dr + (Number(ln.idrDebit) || 0));
    prev.cr = r2(prev.cr + (Number(ln.idrCredit) || 0));
    totals.set(ln.accountId, prev);
  }

  const revenue: StatementLineItem[] = [];
  const cogs: StatementLineItem[] = [];
  const expenses: StatementLineItem[] = [];

  for (const acc of params.accounts) {
    const t = totals.get(acc.id);
    if (!t || (t.dr === 0 && t.cr === 0)) continue;
    const bucket = normalizeAccountBucket(acc);
    if (bucket === "REVENUE") {
      revenue.push({ accountId: acc.id, code: acc.code, name: acc.name, bucket, debitIdr: t.dr, creditIdr: t.cr, balanceIdr: r2(t.cr - t.dr) });
    } else if (bucket === "COGS") {
      cogs.push({ accountId: acc.id, code: acc.code, name: acc.name, bucket, debitIdr: t.dr, creditIdr: t.cr, balanceIdr: r2(t.dr - t.cr) });
    } else if (bucket === "EXPENSE") {
      expenses.push({ accountId: acc.id, code: acc.code, name: acc.name, bucket, debitIdr: t.dr, creditIdr: t.cr, balanceIdr: r2(t.dr - t.cr) });
    }
  }

  const totalRevenueIdr = r2(revenue.reduce((s, r) => s + r.balanceIdr, 0));
  const totalCogsIdr = r2(cogs.reduce((s, r) => s + r.balanceIdr, 0));
  const grossProfitIdr = r2(totalRevenueIdr - totalCogsIdr);
  const totalExpensesIdr = r2(expenses.reduce((s, r) => s + r.balanceIdr, 0));
  const netIncomeIdr = r2(grossProfitIdr - totalExpensesIdr);

  return {
    fromDate: params.fromDate,
    toDate: params.toDate,
    revenue: revenue.sort((a, b) => a.code.localeCompare(b.code)),
    cogs: cogs.sort((a, b) => a.code.localeCompare(b.code)),
    expenses: expenses.sort((a, b) => a.code.localeCompare(b.code)),
    totalRevenueIdr,
    totalCogsIdr,
    grossProfitIdr,
    totalExpensesIdr,
    netIncomeIdr,
  };
}

export interface BalanceSheetStatement {
  asOf: string;
  assets: StatementLineItem[];
  liabilities: StatementLineItem[];
  equity: StatementLineItem[];
  totalAssetsIdr: number;
  totalLiabilitiesIdr: number;
  totalEquityIdr: number;
  currentEarningsIdr: number;
  totalLiabilitiesAndEquityIdr: number;
  differenceIdr: number;
  isBalanced: boolean;
}

export function buildBalanceSheetStatement(params: {
  accounts: StatementAccountLike[];
  journals: StatementJournalLike[];
  journalLines: StatementJournalLineLike[];
  asOf: string;
}): BalanceSheetStatement {
  const tb = buildTrialBalanceStatement(params);
  const pl = buildProfitAndLossStatement({
    ...params,
    fromDate: "0000-01-01",
    toDate: params.asOf,
  });

  const assets = tb.lines.filter((l) => l.bucket === "ASSET");
  const liabilities = tb.lines.filter((l) => l.bucket === "LIABILITY");
  const equity = tb.lines.filter((l) => l.bucket === "EQUITY");

  const totalAssetsIdr = r2(assets.reduce((s, l) => s + l.balanceIdr, 0));
  const totalLiabilitiesIdr = r2(liabilities.reduce((s, l) => s + l.balanceIdr, 0));
  const totalEquityIdr = r2(equity.reduce((s, l) => s + l.balanceIdr, 0));
  const currentEarningsIdr = pl.netIncomeIdr;
  const totalLiabilitiesAndEquityIdr = r2(totalLiabilitiesIdr + totalEquityIdr + currentEarningsIdr);
  const differenceIdr = r2(totalAssetsIdr - totalLiabilitiesAndEquityIdr);

  return {
    asOf: params.asOf,
    assets,
    liabilities,
    equity,
    totalAssetsIdr,
    totalLiabilitiesIdr,
    totalEquityIdr,
    currentEarningsIdr,
    totalLiabilitiesAndEquityIdr,
    differenceIdr,
    isBalanced: Math.abs(differenceIdr) < 0.01,
  };
}

export interface CashFlowStatement {
  fromDate: string;
  toDate: string;
  openingCashIdr: number;
  operatingCashFlowIdr: number;
  investingCashFlowIdr: number;
  financingCashFlowIdr: number;
  netCashChangeIdr: number;
  closingCashIdr: number;
  equationBalanced: boolean;
}

export function buildCashFlowStatement(params: {
  accounts: StatementAccountLike[];
  journals: StatementJournalLike[];
  journalLines: StatementJournalLineLike[];
  fromDate: string;
  toDate: string;
}): CashFlowStatement {
  const cashAccountIds = new Set(params.accounts.filter(isCashOrBankAccount).map((a) => a.id));
  const posted = activePostedJournals(params.journals, params.toDate);
  const journalMap = new Map(posted.map((j) => [j.id, j]));

  let openingCashIdr = 0;
  let operatingCashFlowIdr = 0;
  let investingCashFlowIdr = 0;
  let financingCashFlowIdr = 0;

  for (const ln of params.journalLines) {
    if (!cashAccountIds.has(ln.accountId)) continue;
    const j = journalMap.get(ln.journalEntryId);
    if (!j) continue;
    const netDelta = r2((Number(ln.idrDebit) || 0) - (Number(ln.idrCredit) || 0));
    if (j.entryDate < params.fromDate) {
      openingCashIdr = r2(openingCashIdr + netDelta);
      continue;
    }
    const src = String(j.sourceType || "").toUpperCase();
    if (src.includes("EQUITY") || src.includes("LOAN") || src.includes("CAPITAL") || src.includes("DIVIDEND")) {
      financingCashFlowIdr = r2(financingCashFlowIdr + netDelta);
    } else if (src.includes("FIXED_ASSET") || src.includes("INVEST") || src.includes("CAPEX")) {
      investingCashFlowIdr = r2(investingCashFlowIdr + netDelta);
    } else {
      operatingCashFlowIdr = r2(operatingCashFlowIdr + netDelta);
    }
  }

  const netCashChangeIdr = r2(operatingCashFlowIdr + investingCashFlowIdr + financingCashFlowIdr);
  const closingCashIdr = r2(openingCashIdr + netCashChangeIdr);
  const equationBalanced = Math.abs(openingCashIdr + netCashChangeIdr - closingCashIdr) < 0.01;

  return {
    fromDate: params.fromDate,
    toDate: params.toDate,
    openingCashIdr,
    operatingCashFlowIdr,
    investingCashFlowIdr,
    financingCashFlowIdr,
    netCashChangeIdr,
    closingCashIdr,
    equationBalanced,
  };
}

export interface ReconciliationIssue {
  severity: "ERROR" | "WARNING";
  code:
    | "UNPOSTED_PAYMENT"
    | "UNPOSTED_BOOKING_AR"
    | "UNPOSTED_BOOKING_AP"
    | "IMBALANCED_JOURNAL"
    | "DUPLICATE_JOURNAL_POSTING"
    | "AMOUNT_MISMATCH";
  entityType: "PAYMENT" | "BOOKING" | "JOURNAL";
  entityId: number;
  reference: string;
  detail: string;
}

export interface SourceGlReconciliationReport {
  checkedPayments: number;
  checkedBookings: number;
  checkedJournals: number;
  errorCount: number;
  warningCount: number;
  isClean: boolean;
  issues: ReconciliationIssue[];
}

const SINGLE_POST_TYPES = new Set([
  "PAYMENT_IN",
  "PAYMENT_OUT",
  "BOOKING_AR",
  "BOOKING_AP",
  "REMITTANCE_CLEAR",
  "CLIENT_REFUND",
]);

export function reconcileSourcesAgainstGl(params: {
  bookings: ReconBookingLike[];
  payments: ReconPaymentLike[];
  journals: StatementJournalLike[];
  journalLines: StatementJournalLineLike[];
}): SourceGlReconciliationReport {
  const issues: ReconciliationIssue[] = [];
  const journalMap = new Map(params.journals.map((j) => [j.id, j]));
  const linesByJournal = new Map<number, StatementJournalLineLike[]>();

  for (const ln of params.journalLines) {
    const arr = linesByJournal.get(ln.journalEntryId) || [];
    arr.push(ln);
    linesByJournal.set(ln.journalEntryId, arr);
  }

  // 1. Check every posted/reversed journal is balanced & non-duplicated
  const seenSourceKey = new Map<string, number>();
  for (const j of params.journals) {
    const st = String(j.status || "").toUpperCase();
    if (st !== "POSTED" && st !== "REVERSED") continue;
    const jLines = linesByJournal.get(j.id) || [];
    const dr = r2(jLines.reduce((s, l) => s + (Number(l.idrDebit) || 0), 0));
    const cr = r2(jLines.reduce((s, l) => s + (Number(l.idrCredit) || 0), 0));
    if (Math.abs(dr - cr) >= 0.01) {
      issues.push({
        severity: "ERROR",
        code: "IMBALANCED_JOURNAL",
        entityType: "JOURNAL",
        entityId: j.id,
        reference: j.journalNumber,
        detail: `Debit (${dr.toLocaleString("en-US")}) != Credit (${cr.toLocaleString("en-US")})`,
      });
    }

    const srcType = String(j.sourceType || "").toUpperCase();
    if (
      st === "POSTED" &&
      !j.reversesJournalId &&
      j.sourceId != null &&
      SINGLE_POST_TYPES.has(srcType)
    ) {
      const key = `${srcType}:${j.sourceId}`;
      const prevId = seenSourceKey.get(key);
      if (prevId != null) {
        issues.push({
          severity: "ERROR",
          code: "DUPLICATE_JOURNAL_POSTING",
          entityType: "JOURNAL",
          entityId: j.id,
          reference: j.journalNumber,
          detail: `Duplicate POSTED journal for ${key} (existing journal #${prevId})`,
        });
      } else {
        seenSourceKey.set(key, j.id);
      }
    }
  }

  // 2. Check active payments link to a posted journal
  const activePayments = params.payments.filter((p) => {
    const appr = String(p.approvalStatus || "APPROVED").toUpperCase();
    if (appr === "REJECTED" || appr === "PENDING" || appr === "VOIDED") return false;
    if (p.voidedByPaymentId != null || p.reversesPaymentId != null) return false;
    return true;
  });

  for (const p of activePayments) {
    const j = p.journalEntryId ? journalMap.get(p.journalEntryId) : undefined;
    if (!j || !["POSTED", "REVERSED"].includes(String(j.status).toUpperCase())) {
      issues.push({
        severity: "WARNING",
        code: "UNPOSTED_PAYMENT",
        entityType: "PAYMENT",
        entityId: p.id,
        reference: p.number,
        detail: `Payment has no active POSTED journal entry.`,
      });
    } else {
      const expected = r2(Number(p.grossBaseIdr ?? p.baseAmount) || 0);
      const jLines = linesByJournal.get(j.id) || [];
      const jDr = r2(jLines.reduce((s, l) => s + (Number(l.idrDebit) || 0), 0));
      if (expected > 0 && jDr + 1 < expected) {
        issues.push({
          severity: "ERROR",
          code: "AMOUNT_MISMATCH",
          entityType: "PAYMENT",
          entityId: p.id,
          reference: p.number,
          detail: `Payment base (${expected}) exceeds posted journal total debit (${jDr}).`,
        });
      }
    }
  }

  // 3. Check confirmed bookings have AR/AP journal linkage
  const activeBookings = params.bookings.filter((b) => String(b.status || "").toLowerCase() !== "cancelled");
  for (const b of activeBookings) {
    if (Number(b.sell) > 0 && !b.arJournalEntryId) {
      issues.push({
        severity: "WARNING",
        code: "UNPOSTED_BOOKING_AR",
        entityType: "BOOKING",
        entityId: b.id,
        reference: b.reference,
        detail: `Confirmed booking with sell price has no AR recognition journal linked.`,
      });
    }
    if (Number(b.hpp) > 0 && !b.apJournalEntryId) {
      issues.push({
        severity: "WARNING",
        code: "UNPOSTED_BOOKING_AP",
        entityType: "BOOKING",
        entityId: b.id,
        reference: b.reference,
        detail: `Confirmed booking with vendor HPP has no AP recognition journal linked.`,
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === "ERROR").length;
  const warningCount = issues.filter((i) => i.severity === "WARNING").length;

  return {
    checkedPayments: activePayments.length,
    checkedBookings: activeBookings.length,
    checkedJournals: params.journals.length,
    errorCount,
    warningCount,
    isClean: errorCount === 0 && warningCount === 0,
    issues,
  };
}
