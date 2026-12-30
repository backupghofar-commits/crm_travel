/**
 * TAMIMA Refund & Saldo (Ledger-Derived) Pure Aggregation Helpers
 *
 * Strictly derives all balances (AR, Customer Advance, Vendor Advance, AP,
 * Cash/Bank, and Refund totals) from General Ledger `journal_entries` +
 * `journal_lines` + `accounts`. No fabricated or duplicated balance tables.
 */

import { DEFAULT_COA_CODES } from "./multi-currency-payment-engine.ts";

export interface LedgerAccountRow {
  id: number;
  code: string;
  name: string;
  type: string;
  currency: string;
  isBankAccount: boolean;
}

export interface LedgerPartyRow {
  id: number;
  name: string;
  code: string | null;
  kind: string;
}

export interface LedgerLineJoinedRow {
  lineId: number;
  journalEntryId: number;
  journalNumber: string;
  entryDate: string;
  sourceType: string;
  sourceId: number | null;
  journalStatus: string;
  description: string;
  accountId: number;
  accountCode: string;
  accountName: string;
  accountType: string;
  isBankAccount: boolean;
  partyId: number | null;
  bookingId: number | null;
  txCurrency: string;
  txDebit: string | number;
  txCredit: string | number;
  fxRate: string | number;
  idrDebit: string | number;
  idrCredit: string | number;
}

export interface PartyLedgerSaldo {
  partyId: number;
  name: string;
  code: string;
  kind: string;
  arDebitIdr: number;
  arCreditIdr: number;
  arBalanceIdr: number; // 1110: Dr - Cr (piutang klien)
  customerAdvanceCreditIdr: number;
  customerAdvanceDebitIdr: number;
  customerAdvanceBalanceIdr: number; // 2200: Cr - Dr (saldo deposit milik klien)
  vendorAdvanceDebitIdr: number;
  vendorAdvanceCreditIdr: number;
  vendorAdvanceBalanceIdr: number; // 1120: Dr - Cr (deposit kita di vendor)
  apCreditIdr: number;
  apDebitIdr: number;
  apBalanceIdr: number; // 2110: Cr - Dr (utang ke vendor)
  netClientSaldoIdr: number; // Customer Advance - AR (+ = klien punya saldo kredit)
  netVendorSaldoIdr: number; // Vendor Advance - AP (+ = kita punya deposit di vendor)
  refundedTotalIdr: number; // Total debit CLIENT_REFUND for this party
  refundCount: number;
  lineCount: number;
  lastEntryDate: string;
}

export interface CashBankAccountSaldo {
  accountId: number;
  code: string;
  name: string;
  currency: string;
  idrDebit: number;
  idrCredit: number;
  idrBalance: number;
  txDebit: number;
  txCredit: number;
  txBalance: number;
  lineCount: number;
}

export interface RefundJournalSummaryItem {
  journalEntryId: number;
  journalNumber: string;
  entryDate: string;
  sourceType: string;
  sourceId: number | null;
  status: string;
  description: string;
  partyId: number | null;
  partyName: string;
  bookingId: number | null;
  bookingRef: string;
  refundTargetAccountCode: string;
  refundTargetAccountName: string;
  bankAccountCode: string;
  bankAccountName: string;
  txCurrency: string;
  txAmount: number;
  idrAmount: number;
  fxGainIdr: number;
  fxLossIdr: number;
}

export interface LedgerSaldoAggregation {
  summary: {
    arClientBalanceIdr: number;
    customerAdvanceBalanceIdr: number;
    vendorAdvanceBalanceIdr: number;
    apVendorBalanceIdr: number;
    cashBankBalanceIdr: number;
    totalRefundedIdr: number;
    totalRefundedCount: number;
    postedJournalCount: number;
    unbalancedJournalCount: number;
    unbalancedJournalNumbers: string[];
  };
  cashBankAccounts: CashBankAccountSaldo[];
  partyBalances: PartyLedgerSaldo[];
  refundJournals: RefundJournalSummaryItem[];
}

function num(v: string | number | null | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function r2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function isCashOrBankAccount(acc: { code: string; isBankAccount?: boolean; type?: string }): boolean {
  if (acc.isBankAccount) return true;
  const code = String(acc.code || "").trim();
  return (
    code === DEFAULT_COA_CODES.CASH_IDR ||
    code === DEFAULT_COA_CODES.BANK_IDR ||
    code === DEFAULT_COA_CODES.BANK_SAR ||
    code === DEFAULT_COA_CODES.BANK_USD ||
    (code.startsWith("12") && String(acc.type || "").toUpperCase() === "ASSET") ||
    (code.startsWith("110") && String(acc.type || "").toUpperCase() === "ASSET")
  );
}

/**
 * Pure aggregator that takes joined ledger lines (already filtered to POSTED/REVERSED
 * journal entries) and computes exact control balances, party subledgers, cash/bank
 * balances, journal balance integrity checks, and refund journal summaries.
 */
export function aggregateLedgerSaldo(params: {
  accounts: LedgerAccountRow[];
  parties: LedgerPartyRow[];
  lines: LedgerLineJoinedRow[];
  bookingRefs?: Map<number, string>;
}): LedgerSaldoAggregation {
  const { accounts, parties, lines, bookingRefs = new Map() } = params;

  const partyById = new Map<number, LedgerPartyRow>();
  for (const p of parties) {
    partyById.set(p.id, p);
  }

  const accTotals = new Map<
    number,
    { idrDebit: number; idrCredit: number; txDebit: number; txCredit: number; count: number }
  >();
  for (const a of accounts) {
    accTotals.set(a.id, { idrDebit: 0, idrCredit: 0, txDebit: 0, txCredit: 0, count: 0 });
  }

  const partyTotals = new Map<number, PartyLedgerSaldo>();
  const ensureParty = (partyId: number): PartyLedgerSaldo => {
    let row = partyTotals.get(partyId);
    if (!row) {
      const p = partyById.get(partyId);
      row = {
        partyId,
        name: p?.name || `Party #${partyId}`,
        code: p?.code || "—",
        kind: p?.kind || "UNKNOWN",
        arDebitIdr: 0,
        arCreditIdr: 0,
        arBalanceIdr: 0,
        customerAdvanceCreditIdr: 0,
        customerAdvanceDebitIdr: 0,
        customerAdvanceBalanceIdr: 0,
        vendorAdvanceDebitIdr: 0,
        vendorAdvanceCreditIdr: 0,
        vendorAdvanceBalanceIdr: 0,
        apCreditIdr: 0,
        apDebitIdr: 0,
        apBalanceIdr: 0,
        netClientSaldoIdr: 0,
        netVendorSaldoIdr: 0,
        refundedTotalIdr: 0,
        refundCount: 0,
        lineCount: 0,
        lastEntryDate: "",
      };
      partyTotals.set(partyId, row);
    }
    return row;
  };

  // Track per-journal totals for integrity verification and refund summary grouping
  const journalBalanceCheck = new Map<number, { journalNumber: string; dr: number; cr: number }>();
  const refundLinesByJournal = new Map<number, LedgerLineJoinedRow[]>();
  const refundPartySeen = new Set<string>();

  let arDrTotal = 0;
  let arCrTotal = 0;
  let caCrTotal = 0;
  let caDrTotal = 0;
  let vaDrTotal = 0;
  let vaCrTotal = 0;
  let apCrTotal = 0;
  let apDrTotal = 0;

  for (const ln of lines) {
    const idrDr = num(ln.idrDebit);
    const idrCr = num(ln.idrCredit);
    const txDr = num(ln.txDebit);
    const txCr = num(ln.txCredit);

    // Journal balance integrity
    const jb = journalBalanceCheck.get(ln.journalEntryId) || {
      journalNumber: ln.journalNumber,
      dr: 0,
      cr: 0,
    };
    jb.dr += idrDr;
    jb.cr += idrCr;
    journalBalanceCheck.set(ln.journalEntryId, jb);

    // Account totals
    const at = accTotals.get(ln.accountId) || {
      idrDebit: 0,
      idrCredit: 0,
      txDebit: 0,
      txCredit: 0,
      count: 0,
    };
    at.idrDebit += idrDr;
    at.idrCredit += idrCr;
    at.txDebit += txDr;
    at.txCredit += txCr;
    at.count += 1;
    accTotals.set(ln.accountId, at);

    // Control account global rollups
    if (ln.accountCode === DEFAULT_COA_CODES.AR_CLIENT) {
      arDrTotal += idrDr;
      arCrTotal += idrCr;
    } else if (ln.accountCode === DEFAULT_COA_CODES.CUSTOMER_ADVANCE) {
      caCrTotal += idrCr;
      caDrTotal += idrDr;
    } else if (ln.accountCode === DEFAULT_COA_CODES.VENDOR_ADVANCE) {
      vaDrTotal += idrDr;
      vaCrTotal += idrCr;
    } else if (ln.accountCode === DEFAULT_COA_CODES.AP_VENDOR) {
      apCrTotal += idrCr;
      apDrTotal += idrDr;
    }

    // Refund journal collection
    if (ln.sourceType === "CLIENT_REFUND" || ln.sourceType === "ADVANCE_REFUND") {
      const list = refundLinesByJournal.get(ln.journalEntryId) || [];
      list.push(ln);
      refundLinesByJournal.set(ln.journalEntryId, list);
    }

    // Party subledger rollup
    if (ln.partyId != null && ln.partyId > 0) {
      const pt = ensureParty(ln.partyId);
      pt.lineCount += 1;
      if (ln.entryDate && (!pt.lastEntryDate || ln.entryDate > pt.lastEntryDate)) {
        pt.lastEntryDate = ln.entryDate;
      }
      if (ln.accountCode === DEFAULT_COA_CODES.AR_CLIENT) {
        pt.arDebitIdr += idrDr;
        pt.arCreditIdr += idrCr;
      } else if (ln.accountCode === DEFAULT_COA_CODES.CUSTOMER_ADVANCE) {
        pt.customerAdvanceCreditIdr += idrCr;
        pt.customerAdvanceDebitIdr += idrDr;
      } else if (ln.accountCode === DEFAULT_COA_CODES.VENDOR_ADVANCE) {
        pt.vendorAdvanceDebitIdr += idrDr;
        pt.vendorAdvanceCreditIdr += idrCr;
      } else if (ln.accountCode === DEFAULT_COA_CODES.AP_VENDOR) {
        pt.apCreditIdr += idrCr;
        pt.apDebitIdr += idrDr;
      }
      if (
        (ln.sourceType === "CLIENT_REFUND" || ln.sourceType === "ADVANCE_REFUND") &&
        (ln.accountCode === DEFAULT_COA_CODES.AR_CLIENT ||
          ln.accountCode === DEFAULT_COA_CODES.CUSTOMER_ADVANCE) &&
        idrDr > 0
      ) {
        pt.refundedTotalIdr += idrDr;
        const key = `${ln.partyId}:${ln.journalEntryId}`;
        if (!refundPartySeen.has(key)) {
          refundPartySeen.add(key);
          pt.refundCount += 1;
        }
      }
    }
  }

  // Finalize cash/bank balances
  const cashBankAccounts: CashBankAccountSaldo[] = [];
  let cashBankBalanceIdr = 0;
  for (const acc of accounts) {
    if (!isCashOrBankAccount(acc)) continue;
    const t = accTotals.get(acc.id) || {
      idrDebit: 0,
      idrCredit: 0,
      txDebit: 0,
      txCredit: 0,
      count: 0,
    };
    const idrBalance = r2(t.idrDebit - t.idrCredit);
    const txBalance = r2(t.txDebit - t.txCredit);
    cashBankBalanceIdr += idrBalance;
    cashBankAccounts.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      currency: acc.currency || "IDR",
      idrDebit: r2(t.idrDebit),
      idrCredit: r2(t.idrCredit),
      idrBalance,
      txDebit: r2(t.txDebit),
      txCredit: r2(t.txCredit),
      txBalance,
      lineCount: t.count,
    });
  }

  // Finalize party balances
  const partyBalances: PartyLedgerSaldo[] = [];
  for (const pt of partyTotals.values()) {
    pt.arDebitIdr = r2(pt.arDebitIdr);
    pt.arCreditIdr = r2(pt.arCreditIdr);
    pt.arBalanceIdr = r2(pt.arDebitIdr - pt.arCreditIdr);
    pt.customerAdvanceCreditIdr = r2(pt.customerAdvanceCreditIdr);
    pt.customerAdvanceDebitIdr = r2(pt.customerAdvanceDebitIdr);
    pt.customerAdvanceBalanceIdr = r2(pt.customerAdvanceCreditIdr - pt.customerAdvanceDebitIdr);
    pt.vendorAdvanceDebitIdr = r2(pt.vendorAdvanceDebitIdr);
    pt.vendorAdvanceCreditIdr = r2(pt.vendorAdvanceCreditIdr);
    pt.vendorAdvanceBalanceIdr = r2(pt.vendorAdvanceDebitIdr - pt.vendorAdvanceCreditIdr);
    pt.apCreditIdr = r2(pt.apCreditIdr);
    pt.apDebitIdr = r2(pt.apDebitIdr);
    pt.apBalanceIdr = r2(pt.apCreditIdr - pt.apDebitIdr);
    pt.netClientSaldoIdr = r2(pt.customerAdvanceBalanceIdr - pt.arBalanceIdr);
    pt.netVendorSaldoIdr = r2(pt.vendorAdvanceBalanceIdr - pt.apBalanceIdr);
    pt.refundedTotalIdr = r2(pt.refundedTotalIdr);
    partyBalances.push(pt);
  }
  partyBalances.sort((a, b) => {
    const absA = Math.abs(a.arBalanceIdr) + Math.abs(a.customerAdvanceBalanceIdr) + Math.abs(a.apBalanceIdr) + Math.abs(a.vendorAdvanceBalanceIdr);
    const absB = Math.abs(b.arBalanceIdr) + Math.abs(b.customerAdvanceBalanceIdr) + Math.abs(b.apBalanceIdr) + Math.abs(b.vendorAdvanceBalanceIdr);
    return absB - absA;
  });

  // Finalize refund journal summaries
  const refundJournals: RefundJournalSummaryItem[] = [];
  let totalRefundedIdr = 0;
  for (const [journalEntryId, jLines] of refundLinesByJournal.entries()) {
    const first = jLines[0];
    const targetLine =
      jLines.find(
        (l) =>
          (l.accountCode === DEFAULT_COA_CODES.AR_CLIENT ||
            l.accountCode === DEFAULT_COA_CODES.CUSTOMER_ADVANCE) &&
          num(l.idrDebit) > 0
      ) || first;
    const bankLine =
      jLines.find((l) => isCashOrBankAccount({ code: l.accountCode, isBankAccount: l.isBankAccount, type: l.accountType }) && num(l.idrCredit) > 0) ||
      jLines.find((l) => num(l.idrCredit) > 0) ||
      first;
    const fxGainIdr = r2(
      jLines
        .filter((l) => l.accountCode === DEFAULT_COA_CODES.REALIZED_FX_GAIN)
        .reduce((s, l) => s + num(l.idrCredit), 0)
    );
    const fxLossIdr = r2(
      jLines
        .filter((l) => l.accountCode === DEFAULT_COA_CODES.REALIZED_FX_LOSS)
        .reduce((s, l) => s + num(l.idrDebit), 0)
    );
    const idrAmount = r2(num(bankLine.idrCredit) || num(targetLine.idrDebit));
    const txAmount = r2(num(bankLine.txCredit) || num(targetLine.txDebit));
    const partyId = targetLine.partyId ?? bankLine.partyId ?? null;
    const bookingId = targetLine.bookingId ?? bankLine.bookingId ?? null;
    totalRefundedIdr += idrAmount;

    refundJournals.push({
      journalEntryId,
      journalNumber: first.journalNumber,
      entryDate: first.entryDate,
      sourceType: first.sourceType,
      sourceId: first.sourceId,
      status: first.journalStatus,
      description: first.description,
      partyId,
      partyName: partyId ? partyById.get(partyId)?.name || `Party #${partyId}` : "—",
      bookingId,
      bookingRef: bookingId ? bookingRefs.get(bookingId) || `#${bookingId}` : "—",
      refundTargetAccountCode: targetLine.accountCode,
      refundTargetAccountName: targetLine.accountName,
      bankAccountCode: bankLine.accountCode,
      bankAccountName: bankLine.accountName,
      txCurrency: bankLine.txCurrency || targetLine.txCurrency || "IDR",
      txAmount,
      idrAmount,
      fxGainIdr,
      fxLossIdr,
    });
  }
  refundJournals.sort((a, b) =>
    b.entryDate.localeCompare(a.entryDate) || b.journalEntryId - a.journalEntryId
  );

  // Check journal balance integrity
  const unbalancedJournalNumbers: string[] = [];
  for (const jb of journalBalanceCheck.values()) {
    if (Math.abs(jb.dr - jb.cr) > 0.05) {
      unbalancedJournalNumbers.push(jb.journalNumber);
    }
  }

  return {
    summary: {
      arClientBalanceIdr: r2(arDrTotal - arCrTotal),
      customerAdvanceBalanceIdr: r2(caCrTotal - caDrTotal),
      vendorAdvanceBalanceIdr: r2(vaDrTotal - vaCrTotal),
      apVendorBalanceIdr: r2(apCrTotal - apDrTotal),
      cashBankBalanceIdr: r2(cashBankBalanceIdr),
      totalRefundedIdr: r2(totalRefundedIdr),
      totalRefundedCount: refundJournals.length,
      postedJournalCount: journalBalanceCheck.size,
      unbalancedJournalCount: unbalancedJournalNumbers.length,
      unbalancedJournalNumbers: unbalancedJournalNumbers.slice(0, 20),
    },
    cashBankAccounts,
    partyBalances,
    refundJournals,
  };
}
