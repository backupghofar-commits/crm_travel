import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_COA_CODES,
  assertBalancedJournalLines,
  authorizeClientFeeInvoiceLine,
  buildBookingRecognitionJournals,
  buildRemittanceClearingDeliveryJournal,
  calculateClientPayIn,
  calculateUnrealizedFxRevaluation,
  calculateVendorPayout,
  type BalancedJournalResult,
} from "../src/lib/multi-currency-payment-engine.ts";
import {
  buildBalanceSheetStatement,
  buildCashFlowStatement,
  buildProfitAndLossStatement,
  buildTrialBalanceStatement,
  reconcileSourcesAgainstGl,
  type StatementAccountLike,
  type StatementJournalLike,
  type StatementJournalLineLike,
} from "../src/lib/accounting-statements.ts";

const TEST_ACCOUNTS: StatementAccountLike[] = [
  { id: 1, code: DEFAULT_COA_CODES.BANK_IDR, name: "Bank Mandiri IDR", type: "ASSET", currency: "IDR", isBankAccount: true },
  { id: 2, code: DEFAULT_COA_CODES.BANK_SAR, name: "Bank SAR", type: "ASSET", currency: "SAR", isBankAccount: true },
  { id: 3, code: DEFAULT_COA_CODES.BANK_USD, name: "Bank USD", type: "ASSET", currency: "USD", isBankAccount: true },
  { id: 4, code: DEFAULT_COA_CODES.AR_CLIENT, name: "Piutang Usaha / AR Client", type: "ASSET", currency: "IDR" },
  { id: 5, code: DEFAULT_COA_CODES.REMITTANCE_CLEARING, name: "Remittance Clearing", type: "ASSET", currency: "IDR" },
  { id: 6, code: DEFAULT_COA_CODES.AP_VENDOR, name: "Utang Vendor / AP", type: "LIABILITY", currency: "IDR" },
  { id: 7, code: "3100", name: "Modal Disetor", type: "EQUITY", currency: "IDR" },
  { id: 8, code: DEFAULT_COA_CODES.REVENUE, name: "Pendapatan Umrah & Travel", type: "REVENUE", currency: "IDR" },
  { id: 9, code: DEFAULT_COA_CODES.COGS_LA, name: "HPP Land Arrangement", type: "COGS", currency: "IDR" },
  { id: 10, code: DEFAULT_COA_CODES.COGS_HOTEL, name: "HPP Hotel", type: "COGS", currency: "IDR" },
  { id: 11, code: DEFAULT_COA_CODES.COGS_TICKET, name: "HPP Tiket Pesawat", type: "COGS", currency: "IDR" },
  { id: 12, code: DEFAULT_COA_CODES.COGS_VISA, name: "HPP Visa", type: "COGS", currency: "IDR" },
  { id: 13, code: DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE, name: "Beban Admin Bank", type: "EXPENSE", currency: "IDR" },
  { id: 14, code: DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE, name: "Beban Admin Remittance", type: "EXPENSE", currency: "IDR" },
  { id: 15, code: DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY, name: "Recovery Admin Fee", type: "REVENUE", currency: "IDR" },
  { id: 16, code: DEFAULT_COA_CODES.REALIZED_FX_GAIN, name: "Laba Kurs Terealisasi", type: "REVENUE", currency: "IDR" },
  { id: 17, code: DEFAULT_COA_CODES.REALIZED_FX_LOSS, name: "Rugi Kurs Terealisasi", type: "EXPENSE", currency: "IDR" },
  { id: 18, code: DEFAULT_COA_CODES.UNREALIZED_FX_GAIN, name: "Laba Kurs Belum Terealisasi", type: "REVENUE", currency: "IDR" },
  { id: 19, code: DEFAULT_COA_CODES.UNREALIZED_FX_LOSS, name: "Rugi Kurs Belum Terealisasi", type: "EXPENSE", currency: "IDR" },
];

const accountIdByCode = new Map(TEST_ACCOUNTS.map((a) => [a.code, a.id]));

class InMemoryLedger {
  journals: StatementJournalLike[] = [];
  lines: StatementJournalLineLike[] = [];
  private nextJId = 1;
  private nextLId = 1;

  post(entry: {
    entryDate: string;
    sourceType: string;
    sourceId: number | null;
    status?: string;
    description: string;
    journal: BalancedJournalResult;
    reversesJournalId?: number | null;
  }): number {
    assert.equal(entry.journal.balanced, true, `Journal must be balanced: ${entry.description}`);
    const id = this.nextJId++;
    this.journals.push({
      id,
      journalNumber: `JRN-${String(id).padStart(4, "0")}`,
      entryDate: entry.entryDate,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      status: entry.status ?? "POSTED",
      description: entry.description,
      reversesJournalId: entry.reversesJournalId ?? null,
    });
    for (const ln of entry.journal.lines) {
      const accountId = accountIdByCode.get(ln.accountCode);
      assert.ok(accountId, `Unknown COA code in test: ${ln.accountCode}`);
      this.lines.push({
        id: this.nextLId++,
        journalEntryId: id,
        accountId,
        idrDebit: ln.idrDebit,
        idrCredit: ln.idrCredit,
        txCurrency: ln.txCurrency,
        txDebit: ln.txDebit,
        txCredit: ln.txCredit,
      });
    }
    return id;
  }
}

test("ACC-01: Full end-to-end accounting cycle (Invoice, Customer Pay, Supplier Bill, Vendor Pay, Remittance, Admin Fee, Refund, FX, Statements)", () => {
  const ledger = new InMemoryLedger();

  // Opening capital injection (Financing inflow)
  const capitalJournal = assertBalancedJournalLines([
    {
      accountCode: DEFAULT_COA_CODES.BANK_IDR,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: "200000000",
      txCredit: "0",
      fxRate: "1",
      idrDebit: "200000000",
      idrCredit: "0",
      memo: "Opening capital deposit",
    },
    {
      accountCode: "3100",
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: "200000000",
      fxRate: "1",
      idrDebit: "0",
      idrCredit: "200000000",
      memo: "Paid-in capital",
    },
  ]);
  ledger.post({
    entryDate: "2026-01-01",
    sourceType: "OPENING_CAPITAL",
    sourceId: 1,
    description: "Initial capital",
    journal: capitalJournal,
  });

  // 1. Invoice / Booking AR & Supplier Bill / Booking AP recognition
  // Sell: SAR 10,000 @ 4,200 = IDR 42,000,000 | HPP: USD 2,000 @ 16,000 = IDR 32,000,000
  const rec = buildBookingRecognitionJournals({
    bookingReference: "BK-UMR-001",
    service: "Hotel",
    clientCurrency: "SAR",
    vendorCurrency: "USD",
    sellAmount: "10000",
    hppAmount: "2000",
    clientContractRate: "4200",
    vendorContractRate: "16000",
  });
  assert.ok(rec.arJournal && rec.apJournal);
  assert.equal(rec.sellIdr, "42000000");
  assert.equal(rec.hppIdr, "32000000");

  const arJournalId = ledger.post({
    entryDate: "2026-01-05",
    sourceType: "BOOKING_AR",
    sourceId: 101,
    description: "Invoice BK-UMR-001 AR recognition",
    journal: rec.arJournal,
  });
  const apJournalId = ledger.post({
    entryDate: "2026-01-05",
    sourceType: "BOOKING_AP",
    sourceId: 101,
    description: "Supplier Bill BK-UMR-001 AP recognition",
    journal: rec.apJournal,
  });

  // 2. Customer partial payment (SAR 6,000 @ 4,250 -> Realized FX Gain = +300,000 IDR)
  const payIn1 = calculateClientPayIn({
    bookingReference: "BK-UMR-001",
    clientCurrency: "SAR",
    clientContractRate: "4200",
    receiptCurrency: "SAR",
    grossReceivedAmount: "6000",
    settlementRateToIdr: "4250",
    arRemainingOriginal: "10000",
  });
  assert.equal(payIn1.realizedFxType, "GAIN");
  assert.equal(payIn1.realizedFxGainLossIdr, "300000");
  const payIn1JId = ledger.post({
    entryDate: "2026-01-10",
    sourceType: "PAYMENT_IN",
    sourceId: 201,
    description: "Customer partial payment SAR 6,000",
    journal: payIn1.journal,
  });

  // 3. Vendor payment via remittance clearing (USD 1,200 @ 16,100) with company-borne fee IDR 150,000
  const remitOut = calculateVendorPayout({
    bookingReference: "BK-UMR-001",
    vendorCurrency: "USD",
    vendorContractRate: "16000",
    payoutCurrency: "USD",
    grossTransferAmount: "1200",
    payoutRateToIdr: "16100",
    settlementTarget: "REMITTANCE_CLEARING",
    adminFee: {
      amount: "150000",
      currency: "IDR",
      rateToIdr: "1",
      bearer: "COMPANY",
      category: "BANK_WIRE",
      evidenceRef: "SWIFT-REF-001",
      idempotencyKey: "fee-remit-001",
    },
  });
  const remitOutJId = ledger.post({
    entryDate: "2026-01-12",
    sourceType: "PAYMENT_OUT",
    sourceId: 301,
    description: "Remittance funded USD 1,200 + company fee",
    journal: remitOut.journal,
  });

  // 4. Remittance clearing delivery (1130 -> 2110 AP_VENDOR, Realized FX Loss = -120,000 IDR)
  const remitClear = buildRemittanceClearingDeliveryJournal({
    bookingReference: "BK-UMR-001",
    vendorCurrency: "USD",
    clearingCurrency: "USD",
    vendorContractRate: "16000",
    clearingRateToIdr: "16100",
    clearingAmount: "1200",
  });
  assert.equal(remitClear.realizedFxType, "LOSS");
  assert.equal(remitClear.realizedFxGainLossIdr, "-120000");
  ledger.post({
    entryDate: "2026-01-13",
    sourceType: "REMITTANCE_CLEAR",
    sourceId: 301,
    description: "Remittance delivered to supplier AP",
    journal: remitClear.journal,
  });

  // 5. Vendor direct payout WITHHELD_NET_WIRE with VENDOR-borne fee (USD 25)
  const vendorWithheld = calculateVendorPayout({
    bookingReference: "BK-UMR-001",
    vendorCurrency: "USD",
    vendorContractRate: "16000",
    payoutCurrency: "USD",
    grossTransferAmount: "800",
    payoutRateToIdr: "16000",
    vendorSettlementModel: "WITHHELD_NET_WIRE",
    adminFee: {
      amount: "25",
      currency: "USD",
      rateToIdr: "16000",
      bearer: "VENDOR",
      category: "BANK_WIRE",
      evidenceRef: "WIRE-VENDOR-002",
      idempotencyKey: "fee-vendor-002",
    },
  });
  assert.equal(vendorWithheld.bankOutflowAmount, "775.00");
  const vendorPay2JId = ledger.post({
    entryDate: "2026-01-14",
    sourceType: "PAYMENT_OUT",
    sourceId: 302,
    description: "Vendor final payout withheld net wire",
    journal: vendorWithheld.journal,
  });

  // 6. Explicit Client Fee Authorization succeeds; auto-deduction from vendor remittance MUST fail
  assert.throws(
    () =>
      authorizeClientFeeInvoiceLine({
        bookingReference: "BK-UMR-001",
        feeCurrency: "IDR",
        feeAmount: "150000",
        rateToIdr: "1",
        description: "Auto-passed vendor fee",
        evidenceRef: "SWIFT-REF-001",
        idempotencyKey: "auto-charge-forbidden",
        authorizationRef: "NONE",
        authorizedByUid: "user-1",
        authorizedAt: "2026-01-14",
        sourceTrigger: "VENDOR_REMITTANCE_AUTO_DEDUCTION",
      }),
    /cannot be automatically billed|vendor remittance|unauthorized|forbidden/i
  );

  const authFee = authorizeClientFeeInvoiceLine({
    bookingReference: "BK-UMR-001",
    feeCurrency: "IDR",
    feeAmount: "250000",
    rateToIdr: "1",
    description: "Explicit service admin fee",
    evidenceRef: "INV-FEE-01",
    idempotencyKey: "client-fee-auth-01",
    authorizationRef: "AUTH-2026-01",
    authorizedByUid: "finance-uid",
    authorizedAt: "2026-01-15",
    sourceTrigger: "EXPLICIT_CLIENT_CONTRACT_CHARGE",
  });
  ledger.post({
    entryDate: "2026-01-15",
    sourceType: "FEE_CLIENT_AUTH",
    sourceId: 401,
    description: "Explicitly authorized client admin fee",
    journal: authFee.journal,
  });

  // 7. Customer refund (reverses partial payment SAR 500 @ 4,200 = IDR 2,100,000)
  const refundJournal = assertBalancedJournalLines([
    {
      accountCode: DEFAULT_COA_CODES.AR_CLIENT,
      side: "DEBIT",
      txCurrency: "SAR",
      txDebit: "500",
      txCredit: "0",
      fxRate: "4200",
      idrDebit: "2100000",
      idrCredit: "0",
      memo: "Refund adjustment to client AR",
    },
    {
      accountCode: DEFAULT_COA_CODES.BANK_SAR,
      side: "CREDIT",
      txCurrency: "SAR",
      txDebit: "0",
      txCredit: "500",
      fxRate: "4200",
      idrDebit: "0",
      idrCredit: "2100000",
      memo: "Cash refund paid out",
    },
  ]);
  ledger.post({
    entryDate: "2026-01-18",
    sourceType: "CLIENT_REFUND",
    sourceId: 501,
    description: "Partial customer refund",
    journal: refundJournal,
  });

  // 8. Period-end unrealized FX revaluation on open SAR AR (SAR 4,500 booked @ 4,200 = 18,900,000; closing @ 4,300 = 19,350,000 -> +450,000 unrealized gain)
  const reval = calculateUnrealizedFxRevaluation({
    revaluationDate: "2026-01-31",
    closingRates: { USD: "16200", SAR: "4300" },
    positions: [
      {
        positionId: "AR-BK-001",
        positionType: "AR",
        accountCode: DEFAULT_COA_CODES.AR_CLIENT,
        currency: "SAR",
        nativeBalance: "4500",
        bookValuationIdr: "18900000",
      },
    ],
  });
  assert.equal(reval.netUnrealizedGainLossIdr, "450000");
  assert.ok(reval.journal);
  ledger.post({
    entryDate: "2026-01-31",
    sourceType: "FX_REVALUATION",
    sourceId: 601,
    description: "Period-end unrealized FX revaluation",
    journal: reval.journal,
  });

  // 9. Draft & unposted Approved journals MUST NOT affect any financial statement!
  const fakeDraftJournal = assertBalancedJournalLines([
    {
      accountCode: DEFAULT_COA_CODES.BANK_IDR,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: "999999999",
      txCredit: "0",
      fxRate: "1",
      idrDebit: "999999999",
      idrCredit: "0",
      memo: "Draft bogus deposit",
    },
    {
      accountCode: DEFAULT_COA_CODES.REVENUE,
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: "999999999",
      fxRate: "1",
      idrDebit: "0",
      idrCredit: "999999999",
      memo: "Draft bogus revenue",
    },
  ]);
  ledger.post({
    entryDate: "2026-01-20",
    sourceType: "MANUAL_ADJUSTMENT",
    sourceId: 901,
    status: "DRAFT",
    description: "Unposted draft",
    journal: fakeDraftJournal,
  });
  ledger.post({
    entryDate: "2026-01-21",
    sourceType: "MANUAL_ADJUSTMENT",
    sourceId: 902,
    status: "APPROVED",
    description: "Approved but not yet posted",
    journal: fakeDraftJournal,
  });

  // 10. Validate all 4 Financial Statements
  const tb = buildTrialBalanceStatement({
    accounts: TEST_ACCOUNTS,
    journals: ledger.journals,
    journalLines: ledger.lines,
    asOf: "2026-01-31",
  });
  assert.equal(tb.isBalanced, true);
  assert.equal(tb.differenceIdr, 0);

  const pl = buildProfitAndLossStatement({
    accounts: TEST_ACCOUNTS,
    journals: ledger.journals,
    journalLines: ledger.lines,
    fromDate: "2026-01-01",
    toDate: "2026-01-31",
  });
  assert.ok(pl.totalRevenueIdr < 100000000, "Draft/Approved bogus revenue leaked into P&L!");
  assert.equal(pl.grossProfitIdr, pl.totalRevenueIdr - pl.totalCogsIdr);
  assert.equal(pl.netIncomeIdr, pl.grossProfitIdr - pl.totalExpensesIdr);

  const bs = buildBalanceSheetStatement({
    accounts: TEST_ACCOUNTS,
    journals: ledger.journals,
    journalLines: ledger.lines,
    asOf: "2026-01-31",
  });
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.differenceIdr, 0);
  assert.equal(bs.currentEarningsIdr, pl.netIncomeIdr);

  const cf = buildCashFlowStatement({
    accounts: TEST_ACCOUNTS,
    journals: ledger.journals,
    journalLines: ledger.lines,
    fromDate: "2026-01-01",
    toDate: "2026-01-31",
  });
  assert.equal(cf.equationBalanced, true);
  assert.equal(cf.openingCashIdr, 0);
  assert.equal(cf.financingCashFlowIdr, 200000000);
  assert.equal(cf.closingCashIdr, cf.openingCashIdr + cf.netCashChangeIdr);

  // 11. Source-vs-GL reconciliation passes cleanly
  const cleanRecon = reconcileSourcesAgainstGl({
    bookings: [
      {
        id: 101,
        reference: "BK-UMR-001",
        invoiceDate: "2026-01-05",
        status: "confirmed",
        sell: 42000000,
        hpp: 32000000,
        arJournalEntryId: arJournalId,
        apJournalEntryId: apJournalId,
      },
    ],
    payments: [
      { id: 201, number: "RCV-001", direction: "IN", transactionDate: "2026-01-10", baseAmount: 25500000, grossBaseIdr: 25500000, journalEntryId: payIn1JId },
      { id: 301, number: "PAY-001", direction: "OUT", transactionDate: "2026-01-12", baseAmount: 19320000, grossBaseIdr: 19320000, journalEntryId: remitOutJId },
      { id: 302, number: "PAY-002", direction: "OUT", transactionDate: "2026-01-14", baseAmount: 12800000, grossBaseIdr: 12800000, journalEntryId: vendorPay2JId },
    ],
    journals: ledger.journals,
    journalLines: ledger.lines,
  });
  assert.equal(cleanRecon.isClean, true, `Expected clean reconciliation, got: ${JSON.stringify(cleanRecon.issues)}`);
  assert.equal(cleanRecon.errorCount, 0);
  assert.equal(cleanRecon.warningCount, 0);
});

test("ACC-02: Source-vs-GL reconciliation detects unposted docs, duplicates, imbalanced journals, and amount mismatches", () => {
  const report = reconcileSourcesAgainstGl({
    bookings: [
      { id: 1, reference: "BK-MISS", invoiceDate: "2026-02-01", status: "confirmed", sell: 5000000, hpp: 3000000, arJournalEntryId: null, apJournalEntryId: null },
    ],
    payments: [
      { id: 10, number: "RCV-UNPOSTED", direction: "IN", transactionDate: "2026-02-02", baseAmount: 1000000, journalEntryId: null },
      { id: 11, number: "RCV-SHORT", direction: "IN", transactionDate: "2026-02-03", baseAmount: 5000000, grossBaseIdr: 5000000, journalEntryId: 2 },
    ],
    journals: [
      { id: 1, journalNumber: "J-UNBAL", entryDate: "2026-02-01", sourceType: "MANUAL", sourceId: null, status: "POSTED", description: "Broken" },
      { id: 2, journalNumber: "J-DUP-1", entryDate: "2026-02-03", sourceType: "PAYMENT_IN", sourceId: 11, status: "POSTED", description: "First" },
      { id: 3, journalNumber: "J-DUP-2", entryDate: "2026-02-03", sourceType: "PAYMENT_IN", sourceId: 11, status: "POSTED", description: "Second duplicate" },
    ],
    journalLines: [
      { journalEntryId: 1, accountId: 1, idrDebit: 1000, idrCredit: 0 },
      { journalEntryId: 1, accountId: 8, idrDebit: 0, idrCredit: 900 },
      { journalEntryId: 2, accountId: 1, idrDebit: 1000000, idrCredit: 0 },
      { journalEntryId: 2, accountId: 4, idrDebit: 0, idrCredit: 1000000 },
      { journalEntryId: 3, accountId: 1, idrDebit: 1000000, idrCredit: 0 },
      { journalEntryId: 3, accountId: 4, idrDebit: 0, idrCredit: 1000000 },
    ],
  });

  const codes = new Set(report.issues.map((i) => i.code));
  assert.equal(report.isClean, false);
  assert.ok(codes.has("UNPOSTED_BOOKING_AR"));
  assert.ok(codes.has("UNPOSTED_BOOKING_AP"));
  assert.ok(codes.has("UNPOSTED_PAYMENT"));
  assert.ok(codes.has("IMBALANCED_JOURNAL"));
  assert.ok(codes.has("DUPLICATE_JOURNAL_POSTING"));
  assert.ok(codes.has("AMOUNT_MISMATCH"));
});

test("ACC-03: Governance guards enforced in server & accounting service", () => {
  const root = process.cwd();
  const svc = fs.readFileSync(path.join(root, "src/server/services/accounting-service.ts"), "utf8");
  const api = fs.readFileSync(path.join(root, "src/server/api.ts"), "utf8");

  assert.ok(svc.includes("DUPLICATE_JOURNAL_POSTING"), "Missing duplicate journal guard in accounting-service.ts");
  assert.ok(svc.includes("REOPEN_REASON_REQUIRED"), "Missing reopen reason requirement in accounting-service.ts");
  assert.ok(svc.includes("FISCAL_PERIOD_CLOSED"), "Missing closed period check in accounting-service.ts");

  assert.ok(api.includes("JOURNAL_IMMUTABLE"), "Missing journal immutability guard in api.ts");
  assert.ok(
    /\/accounting\/periods\/:code\/reopen',\s*requireRole\('admin',\s*'finance'\)/.test(api),
    "Fiscal period reopen must require admin/finance role"
  );
  const authIdx = api.indexOf("apiRouter.use(requireAuth)");
  const viewerIdx = api.indexOf("apiRouter.use(blockViewerWrites)");
  const stmtIdx = api.indexOf("apiRouter.use('/accounting/statements', accountingStatementsRouter)");
  assert.ok(authIdx > 0 && viewerIdx > authIdx && stmtIdx > viewerIdx, "Statements route must sit behind requireAuth & blockViewerWrites");
});
