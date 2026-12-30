import test from "node:test";
import assert from "node:assert/strict";
import {
  CURRENCY_RULES,
  addDecimals,
  compareDecimals,
  convertCurrencyToIdr,
  divAndRound,
  mulAndRound,
  normalizeSupportedCurrency,
  roundDecimal,
  roundForCurrency,
  subDecimals,
} from "../src/lib/decimal-money.ts";
import {
  DEFAULT_COA_CODES,
  FeeIdempotencyRegistry,
  PaymentEngineError,
  assertBalancedJournalLines,
  assertHistoricalRateImmutable,
  authorizeClientFeeInvoiceLine,
  buildBookingRateSnapshot,
  buildBookingRecognitionJournals,
  buildRemittanceClearingDeliveryJournal,
  calculateClientPayIn,
  calculateUnrealizedFxRevaluation,
  calculateVendorPayout,
} from "../src/lib/multi-currency-payment-engine.ts";

test("DECIMAL-01: BigInt fixed-point arithmetic eliminates IEEE-754 float drift and supports currency rounding", () => {
  assert.equal(addDecimals("0.1", "0.2"), "0.3");
  assert.equal(subDecimals("1000.00", "0.01"), "999.99");
  assert.equal(mulAndRound("100.25", "4321.55", 0, "HALF_UP"), "433235"); // 433235.3875 -> 433235
  assert.equal(mulAndRound("10.005", "1", 2, "HALF_UP"), "10.01");
  assert.equal(mulAndRound("10.005", "1", 2, "HALF_EVEN"), "10.00");
  assert.equal(divAndRound("100", "3", 2, "HALF_UP"), "33.33");
  assert.equal(divAndRound("1", "8", 2, "HALF_UP"), "0.13"); // 0.125 -> 0.13
  assert.equal(divAndRound("1", "8", 2, "HALF_EVEN"), "0.12"); // 0.125 -> 0.12 (even)

  assert.equal(CURRENCY_RULES.IDR.accountingDecimals, 0);
  assert.equal(CURRENCY_RULES.USD.accountingDecimals, 2);
  assert.equal(CURRENCY_RULES.SAR.accountingDecimals, 2);

  assert.equal(roundForCurrency("146100.5", "IDR"), "146101");
  assert.equal(roundForCurrency("123.455", "USD"), "123.46");
  assert.equal(roundForCurrency("99.994", "SAR"), "99.99");

  assert.equal(convertCurrencyToIdr("12500.50", "IDR", "9999"), "12501"); // IDR ignores foreign rate
  assert.equal(convertCurrencyToIdr("100.00", "USD", "16125.555"), "1612556"); // 1612555.5 -> 1612556
  assert.equal(normalizeSupportedCurrency("sar"), "SAR");
  assert.throws(() => normalizeSupportedCurrency("EUR"), /Unsupported currency/);
});

test("FX-IMMUTABLE-01: Client and Vendor contract rates are independent and historical rates cannot be modified", () => {
  const snapshot = buildBookingRateSnapshot({
    bookingReference: "BK-2026-MC-01",
    clientCurrency: "USD",
    vendorCurrency: "SAR",
    clientContractRate: "16000.25",
    vendorContractRate: "4300.50",
    lockedAt: "2026-12-01T10:00:00.000Z",
  });

  assert.equal(snapshot.clientCurrency, "USD");
  assert.equal(snapshot.vendorCurrency, "SAR");
  assert.equal(snapshot.clientContractRate, "16000.250000");
  assert.equal(snapshot.vendorContractRate, "4300.500000");
  assert.equal(snapshot.isImmutable, true);

  assert.doesNotThrow(() =>
    assertHistoricalRateImmutable(snapshot.clientContractRate, "16000.25", "clientContractRate")
  );
  assert.throws(
    () => assertHistoricalRateImmutable(snapshot.clientContractRate, "16100.00", "clientContractRate"),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "HISTORICAL_RATE_IMMUTABLE"
  );
});

test("CLIENT-PAYIN-01: Client gross receipt in SAR with Realized FX Gain balances strictly in IDR", () => {
  const res = calculateClientPayIn({
    bookingReference: "BK-SAR-01",
    clientCurrency: "SAR",
    clientContractRate: "4300",
    receiptCurrency: "SAR",
    grossReceivedAmount: "5000.00",
    settlementRateToIdr: "4350",
  });

  assert.equal(res.grossReceivedAmount, "5000.00");
  assert.equal(res.grossReceivedIdr, "21750000");
  assert.equal(res.netBankDepositAmount, "5000.00");
  assert.equal(res.netBankDepositIdr, "21750000");
  assert.equal(res.arSettledOriginalAmount, "5000.00");
  assert.equal(res.arSettledIdrAtContractRate, "21500000");
  assert.equal(res.realizedFxType, "GAIN");
  assert.equal(res.realizedFxGainLossIdr, "250000");
  assert.equal(res.journal.balanced, true);
  assert.equal(res.journal.totalIdrDebit, "21750000");
  assert.equal(res.journal.totalIdrCredit, "21750000");
  assert.ok(res.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.BANK_SAR && l.idrDebit === "21750000"));
  assert.ok(res.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.AR_CLIENT && l.idrCredit === "21500000"));
  assert.ok(res.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REALIZED_FX_GAIN && l.idrCredit === "250000"));
});

test("CLIENT-PAYIN-02: Client Pay In separates COMPANY-borne incoming bank fee while crediting full gross to AR and resolving 0.50 rounding ties", () => {
  // Subtle rounding test: gross = 100.00 SAR * 4321.50 = 432,150 IDR
  // incoming fee = 0.50 SAR * 4321.50 -> 2160.75 -> 2161 IDR
  // net cash derived cleanly so netIdr + feeIdr === grossIdr
  const res = calculateClientPayIn({
    bookingReference: "BK-SAR-02",
    clientCurrency: "SAR",
    clientContractRate: "4350", // Settlement rate 4321.50 < 4350 => Realized FX Loss
    receiptCurrency: "SAR",
    grossReceivedAmount: "100.00",
    settlementRateToIdr: "4321.50",
    incomingBankFee: {
      bearer: "COMPANY",
      amount: "0.50",
      currency: "SAR",
      rateToIdr: "4321.50",
      evidenceRef: "SLIP-IN-991",
      idempotencyKey: "FEE-IN-991",
    },
  });

  assert.equal(res.grossReceivedIdr, "432150");
  assert.equal(res.incomingFeeIdr, "2161");
  assert.equal(res.netBankDepositIdr, "429989"); // 432150 - 2161
  assert.equal(res.netBankDepositAmount, "99.50");
  assert.equal(res.arSettledOriginalAmount, "100.00");
  assert.equal(res.arSettledIdrAtContractRate, "435000");
  assert.equal(res.realizedFxType, "LOSS");
  assert.equal(res.realizedFxGainLossIdr, "-2850"); // 432150 - 435000
  assert.equal(res.journal.balanced, true);
  assert.equal(res.journal.totalIdrDebit, "435000");
  assert.equal(res.journal.totalIdrCredit, "435000");
  assert.ok(
    res.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE && l.idrDebit === "2161")
  );
  assert.ok(res.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REALIZED_FX_LOSS && l.idrDebit === "2850"));
});

test("CLIENT-PAYIN-03: Cross-currency Client receipt (USD cash against SAR AR) preserves both currencies and balances", () => {
  const res = calculateClientPayIn({
    bookingReference: "BK-CROSS-IN",
    clientCurrency: "SAR",
    clientContractRate: "4300",
    receiptCurrency: "USD",
    grossReceivedAmount: "1000.00",
    settlementRateToIdr: "16100",
    settledClientArAmount: "3744.19", // Negotiated SAR settlement on SAR invoice
  });

  assert.equal(res.receiptCurrency, "USD");
  assert.equal(res.clientCurrency, "SAR");
  assert.equal(res.grossReceivedIdr, "16100000");
  assert.equal(res.arSettledOriginalAmount, "3744.19");
  assert.equal(res.arSettledIdrAtContractRate, "16100017"); // 3744.19 * 4300
  assert.equal(res.realizedFxType, "LOSS");
  assert.equal(res.realizedFxGainLossIdr, "-17");
  assert.equal(res.journal.balanced, true);
  assert.equal(res.journal.totalIdrDebit, "16100017");
  assert.equal(res.journal.totalIdrCredit, "16100017");
});

test("VENDOR-PAYOUT-01: COMPANY fee bearer records fee as Company expense (5910) and preserves 100% vendor net receipt", () => {
  const res = calculateVendorPayout({
    bookingReference: "BK-VN-CO-01",
    vendorCurrency: "SAR",
    vendorContractRate: "4350",
    payoutCurrency: "SAR",
    grossTransferAmount: "10000.00",
    payoutRateToIdr: "4300", // Paid cheaper IDR => Realized FX Gain
    adminFee: {
      amount: "150000",
      currency: "IDR",
      rateToIdr: "1",
      bearer: "COMPANY",
      evidenceRef: "MT103-CO-881",
      idempotencyKey: "FEE-VN-CO-881",
    },
  });

  assert.equal(res.feeBearer, "COMPANY");
  assert.equal(res.grossTransferAmount, "10000.00");
  assert.equal(res.netVendorReceiptAmount, "10000.00");
  assert.equal(res.adminFeeCurrency, "IDR");
  assert.equal(res.adminFeeIdr, "150000");
  assert.equal(res.bankOutflowIdr, "43150000"); // 43,000,000 + 150,000
  assert.equal(res.apSettledIdrAtContractRate, "43500000");
  assert.equal(res.realizedFxType, "GAIN");
  assert.equal(res.realizedFxGainLossIdr, "500000");
  assert.equal(res.journal.balanced, true);
  assert.equal(res.journal.totalIdrDebit, "43650000"); // AP 43.5M + Expense 150k
  assert.equal(res.journal.totalIdrCredit, "43650000"); // Bank 43.15M + FX Gain 500k
});

test("VENDOR-PAYOUT-02: VENDOR fee bearer reduces net vendor settlement under both WITHHELD_NET_WIRE and GROSS_WIRE models", () => {
  const withheld = calculateVendorPayout({
    bookingReference: "BK-VN-WITHHELD",
    vendorCurrency: "SAR",
    vendorContractRate: "4300",
    payoutCurrency: "SAR",
    grossTransferAmount: "10000.00",
    payoutRateToIdr: "4320", // Paid more IDR => Realized FX Loss of 200,000
    vendorSettlementModel: "WITHHELD_NET_WIRE",
    adminFee: {
      amount: "100.00",
      currency: "SAR",
      rateToIdr: "4320",
      bearer: "VENDOR",
      evidenceRef: "SWIFT-VN-201",
      idempotencyKey: "FEE-VN-201",
    },
  });

  assert.equal(withheld.feeBearer, "VENDOR");
  assert.equal(withheld.grossTransferAmount, "10000.00");
  assert.equal(withheld.adminFeeAmount, "100.00");
  assert.equal(withheld.netVendorReceiptAmount, "9900.00");
  assert.equal(withheld.bankOutflowAmount, "9900.00");
  assert.equal(withheld.bankOutflowIdr, "42768000");
  assert.equal(withheld.apSettledOriginalAmount, "10000.00");
  assert.equal(withheld.realizedFxType, "LOSS");
  assert.equal(withheld.realizedFxGainLossIdr, "-200000");
  assert.equal(withheld.journal.balanced, true);
  assert.equal(withheld.journal.totalIdrDebit, "43200000");
  assert.equal(withheld.journal.totalIdrCredit, "43200000");
  assert.ok(withheld.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY && l.idrCredit === "432000"));
  assert.equal(withheld.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE), false);
  assert.equal(withheld.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE), false);

  const grossWire = calculateVendorPayout({
    bookingReference: "BK-VN-GROSSWIRE",
    vendorCurrency: "USD",
    vendorContractRate: "16000",
    payoutCurrency: "USD",
    grossTransferAmount: "5000.00",
    payoutRateToIdr: "16000",
    vendorSettlementModel: "GROSS_WIRE",
    adminFee: {
      amount: "25.00",
      currency: "USD",
      rateToIdr: "16000",
      bearer: "VENDOR",
      evidenceRef: "SWIFT-BEN-202",
      idempotencyKey: "FEE-VN-202",
    },
  });

  assert.equal(grossWire.netVendorReceiptAmount, "4975.00");
  assert.equal(grossWire.bankOutflowAmount, "5000.00");
  assert.equal(grossWire.realizedFxType, "NONE");
  assert.equal(grossWire.journal.balanced, true);
  assert.equal(grossWire.journal.totalIdrDebit, "80000000");
  assert.equal(grossWire.journal.totalIdrCredit, "80000000");
});

test("MANDATORY-FEE-GUARDS: Vendor remittance fee NEVER auto-charges Client; Client fee requires authorization & separate invoice line; no double-charge or missing evidence", () => {
  // 1. Auto-charging Client on Vendor Payout/Remittance MUST throw AUTO_CLIENT_FEE_FORBIDDEN
  assert.throws(
    () =>
      calculateVendorPayout({
        bookingReference: "BK-FORBID-01",
        vendorCurrency: "SAR",
        vendorContractRate: "4300",
        payoutCurrency: "SAR",
        grossTransferAmount: "2000.00",
        payoutRateToIdr: "4300",
        adminFee: {
          amount: "30.00",
          currency: "SAR",
          rateToIdr: "4300",
          bearer: "CLIENT",
          evidenceRef: "REMIT-SLIP-1",
          idempotencyKey: "FEE-FORBID-1",
        },
      }),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "AUTO_CLIENT_FEE_FORBIDDEN"
  );

  // 2. authorizeClientFeeInvoiceLine triggered from VENDOR_REMITTANCE_AUTO_DEDUCTION MUST throw
  assert.throws(
    () =>
      authorizeClientFeeInvoiceLine({
        bookingReference: "BK-FORBID-02",
        feeCurrency: "USD",
        feeAmount: "35.00",
        rateToIdr: "16000",
        description: "Auto transfer charge",
        evidenceRef: "SLIP-2",
        idempotencyKey: "FEE-FORBID-2",
        authorizationRef: "AUTH-99",
        authorizedByUid: "admin-1",
        authorizedAt: "2026-12-14T09:00:00Z",
        sourceTrigger: "VENDOR_REMITTANCE_AUTO_DEDUCTION",
      }),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "AUTO_CLIENT_FEE_FORBIDDEN"
  );

  // 3. Missing contractual authorization ref or missing evidence throws
  assert.throws(
    () =>
      authorizeClientFeeInvoiceLine({
        bookingReference: "BK-UNAUTH-01",
        feeCurrency: "USD",
        feeAmount: "35.00",
        rateToIdr: "16000",
        description: "Wire fee",
        evidenceRef: "SLIP-3",
        idempotencyKey: "FEE-UNAUTH-1",
        authorizationRef: "   ",
        authorizedByUid: "admin-1",
        authorizedAt: "2026-12-14T09:00:00Z",
        sourceTrigger: "EXPLICIT_CLIENT_CONTRACT_CHARGE",
      }),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "CLIENT_FEE_UNAUTHORIZED"
  );

  assert.throws(
    () =>
      calculateVendorPayout({
        bookingReference: "BK-NOEVIDENCE",
        vendorCurrency: "SAR",
        vendorContractRate: "4300",
        payoutCurrency: "SAR",
        grossTransferAmount: "1000.00",
        payoutRateToIdr: "4300",
        adminFee: {
          amount: "50000",
          currency: "IDR",
          rateToIdr: "1",
          bearer: "COMPANY",
          evidenceRef: "",
          idempotencyKey: "FEE-NOEV-1",
        },
      }),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "FEE_EVIDENCE_REQUIRED"
  );

  // 4. Valid explicit Client authorization produces separately identifiable invoice line & balanced journal
  const registry = new FeeIdempotencyRegistry();
  const key = registry.assertAndReserve("CLIENT-AUTH-FEE-2026-001");
  const authorized = authorizeClientFeeInvoiceLine({
    bookingReference: "BK-CLIENT-FEE-01",
    feeCurrency: "USD",
    feeAmount: "50.00",
    rateToIdr: "16200",
    description: "Contractually approved expedited wire fee",
    evidenceRef: "BANK-ADVICE-551",
    idempotencyKey: key,
    authorizationRef: "ADDENDUM-2026-08",
    authorizedByUid: "owner-uid-01",
    authorizedAt: "2026-12-14T09:10:00Z",
    sourceTrigger: "EXPLICIT_CLIENT_CONTRACT_CHARGE",
  });

  assert.equal(authorized.invoiceLine.lineType, "AUTHORIZED_ADMIN_FEE");
  assert.equal(authorized.invoiceLine.isSeparatelyIdentifiable, true);
  assert.equal(authorized.invoiceLine.idrAmount, "810000");
  assert.equal(authorized.feeRecord.feeBearer, "CLIENT");
  assert.equal(authorized.journal.balanced, true);
  assert.equal(authorized.journal.totalIdrDebit, "810000");
  assert.ok(authorized.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.AR_CLIENT && l.idrDebit === "810000"));
  assert.ok(
    authorized.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY && l.idrCredit === "810000")
  );

  // 5. Never charge the same fee twice (idempotency check)
  assert.throws(
    () =>
      authorizeClientFeeInvoiceLine({
        bookingReference: "BK-CLIENT-FEE-01",
        feeCurrency: "USD",
        feeAmount: "50.00",
        rateToIdr: "16200",
        description: "Duplicate fee charge attempt",
        evidenceRef: "BANK-ADVICE-551",
        idempotencyKey: key,
        authorizationRef: "ADDENDUM-2026-08",
        authorizedByUid: "owner-uid-01",
        authorizedAt: "2026-12-14T09:10:00Z",
        sourceTrigger: "EXPLICIT_CLIENT_CONTRACT_CHARGE",
        existingFeeIdempotencyKeys: registry.snapshot(),
      }),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "DUPLICATE_FEE_IDEMPOTENCY"
  );
});

test("FX-REVAL-01: Period-end Unrealized FX Revaluation handles USD/SAR Bank, AR, AP and balances strictly", () => {
  const reval = calculateUnrealizedFxRevaluation({
    revaluationDate: "2026-12-31",
    closingRates: {
      USD: "16200",
      SAR: "4350",
    },
    positions: [
      {
        positionId: "BANK-SAR-1210",
        positionType: "BANK",
        accountCode: DEFAULT_COA_CODES.BANK_SAR,
        currency: "SAR",
        nativeBalance: "10000.00",
        bookValuationIdr: "43000000", // @ 4300 -> revalued @ 4350 = +500,000 Gain
      },
      {
        positionId: "AR-USD-001",
        positionType: "AR",
        accountCode: DEFAULT_COA_CODES.AR_CLIENT,
        currency: "USD",
        nativeBalance: "2000.00",
        bookValuationIdr: "32600000", // @ 16300 -> revalued @ 16200 = -200,000 Loss
      },
      {
        positionId: "AP-SAR-001",
        positionType: "AP",
        accountCode: DEFAULT_COA_CODES.AP_VENDOR,
        currency: "SAR",
        nativeBalance: "5000.00",
        bookValuationIdr: "21500000", // @ 4300 -> revalued @ 4350 = 21,750,000 => -250,000 AP Loss
      },
      {
        positionId: "BANK-IDR-1200",
        positionType: "BANK",
        accountCode: DEFAULT_COA_CODES.BANK_IDR,
        currency: "IDR",
        nativeBalance: "50000000",
        bookValuationIdr: "50000000", // Ignored cleanly
      },
    ],
  });

  assert.equal(reval.positions.length, 3);
  assert.equal(reval.netUnrealizedGainLossIdr, "50000"); // +500k - 200k - 250k = +50,000 Net Gain
  assert.ok(reval.journal);
  assert.equal(reval.journal.balanced, true);
  assert.equal(compareDecimals(reval.journal.totalIdrDebit, reval.journal.totalIdrCredit), 0);
  // Confirm native txDebit & txCredit stay 0 on revaluation entries (IDR valuation adjustment only)
  assert.ok(reval.journal.lines.filter((l) => l.txCurrency !== "IDR").every((l) => l.txDebit === "0.00" && l.txCredit === "0.00"));
});

test("JOURNAL-GUARD-01: assertBalancedJournalLines rejects unbalanced double-entry journals", () => {
  assert.throws(
    () =>
      assertBalancedJournalLines([
        {
          accountCode: "1200",
          side: "DEBIT",
          txCurrency: "IDR",
          txDebit: "100000",
          txCredit: "0",
          fxRate: "1",
          idrDebit: "100000",
          idrCredit: "0",
          memo: "Debit",
        },
        {
          accountCode: "1110",
          side: "CREDIT",
          txCurrency: "IDR",
          txDebit: "0",
          txCredit: "99999",
          fxRate: "1",
          idrDebit: "0",
          idrCredit: "99999",
          memo: "Credit short by 1 IDR",
        },
      ]),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "JOURNAL_UNBALANCED"
  );
  assert.equal(roundDecimal("1234.5", 0, "HALF_UP"), "1235");
});

test("CLIENT-PAYIN-04: Incoming fee rejects VENDOR/CLIENT bearers and supports cross-currency IDR fee on USD receipt", () => {
  for (const badBearer of ["VENDOR", "CLIENT"] as const) {
    assert.throws(
      () =>
        calculateClientPayIn({
          bookingReference: "BK-BAD-IN-FEE",
          clientCurrency: "USD",
          clientContractRate: "16000",
          receiptCurrency: "USD",
          grossReceivedAmount: "1000.00",
          settlementRateToIdr: "16000",
          incomingBankFee: {
            bearer: badBearer as unknown as "COMPANY",
            amount: "10.00",
            currency: "USD",
            rateToIdr: "16000",
            evidenceRef: "SLIP-BAD",
            idempotencyKey: `FEE-BAD-${badBearer}`,
          },
        }),
      (err: unknown) => err instanceof PaymentEngineError && err.code === "INVALID_FEE_BEARER"
    );
  }

  const crossFee = calculateClientPayIn({
    bookingReference: "BK-CROSS-FEE-IN",
    clientCurrency: "USD",
    clientContractRate: "16000",
    receiptCurrency: "USD",
    grossReceivedAmount: "1000.00",
    settlementRateToIdr: "16000",
    settlementTarget: "CUSTOMER_ADVANCE",
    incomingBankFee: {
      bearer: "COMPANY",
      amount: "160000",
      currency: "IDR",
      rateToIdr: "1",
      evidenceRef: "SLIP-IDR-160K",
      idempotencyKey: "FEE-IDR-160K",
    },
  });
  assert.equal(crossFee.settlementTarget, "CUSTOMER_ADVANCE");
  assert.equal(crossFee.netBankDepositAmount, "990.00");
  assert.equal(crossFee.netBankDepositIdr, "15840000");
  assert.equal(crossFee.incomingFeeIdr, "160000");
  assert.equal(crossFee.journal.balanced, true);
  assert.ok(crossFee.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.CUSTOMER_ADVANCE && l.idrCredit === "16000000"));
});

test("VENDOR-PAYOUT-03: Two-step Remittance clearing (1130 -> 2110 AP) with 5920 fee and cross-currency VENDOR fee balances strictly", () => {
  const step1 = calculateVendorPayout({
    bookingReference: "BK-REMIT-01",
    vendorCurrency: "SAR",
    vendorContractRate: "4300",
    payoutCurrency: "SAR",
    grossTransferAmount: "5000.00",
    payoutRateToIdr: "4350",
    settlementTarget: "REMITTANCE_CLEARING",
    adminFee: {
      amount: "92000",
      currency: "IDR",
      rateToIdr: "1",
      bearer: "COMPANY",
      category: "INTERMEDIARY",
      allocationAccountCode: DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE,
      evidenceRef: "REMIT-5920-01",
      idempotencyKey: "FEE-REMIT-5920-01",
    },
  });
  assert.equal(step1.journal.balanced, true);
  assert.ok(step1.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REMITTANCE_CLEARING && l.idrDebit === "21750000"));
  assert.ok(step1.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE && l.idrDebit === "92000"));

  const step2 = buildRemittanceClearingDeliveryJournal({
    bookingReference: "BK-REMIT-01",
    vendorCurrency: "SAR",
    clearingCurrency: "SAR",
    vendorContractRate: "4300",
    clearingRateToIdr: "4350",
    clearingAmount: "5000.00",
  });
  assert.equal(step2.realizedFxType, "LOSS");
  assert.equal(step2.realizedFxGainLossIdr, "-250000");
  assert.equal(step2.journal.balanced, true);
  assert.ok(step2.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.AP_VENDOR && l.idrDebit === "21500000"));
  assert.ok(step2.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REALIZED_FX_LOSS && l.idrDebit === "250000"));
  assert.ok(step2.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REMITTANCE_CLEARING && l.idrCredit === "21750000"));

  // Cross-currency VENDOR-borne fee (IDR fee deducted from SAR payout)
  const crossVend = calculateVendorPayout({
    bookingReference: "BK-REMIT-CROSS-VEND",
    vendorCurrency: "SAR",
    vendorContractRate: "4300",
    payoutCurrency: "SAR",
    grossTransferAmount: "10000.00",
    payoutRateToIdr: "4300",
    vendorSettlementModel: "WITHHELD_NET_WIRE",
    adminFee: {
      amount: "150000",
      currency: "IDR",
      rateToIdr: "1",
      bearer: "VENDOR",
      evidenceRef: "SWIFT-CROSS-V1",
      idempotencyKey: "FEE-CROSS-V1",
    },
  });
  assert.equal(crossVend.netVendorReceiptIdr, "42850000");
  assert.equal(crossVend.netVendorReceiptAmount, "9965.12"); // 10000 - (150000 / 4300 = 34.88)
  assert.equal(crossVend.journal.balanced, true);
  assert.ok(crossVend.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY && l.idrCredit === "150000"));
});

test("VENDOR-PAYOUT-04: Rejects fee >= gross payout and blocks duplicate vendor payout fee idempotency keys", () => {
  assert.throws(
    () =>
      calculateVendorPayout({
        bookingReference: "BK-FEE-TOO-BIG",
        vendorCurrency: "USD",
        vendorContractRate: "16000",
        payoutCurrency: "USD",
        grossTransferAmount: "100.00",
        payoutRateToIdr: "16000",
        adminFee: {
          amount: "100.00",
          currency: "USD",
          rateToIdr: "16000",
          bearer: "VENDOR",
          evidenceRef: "EV-TOO-BIG",
          idempotencyKey: "KEY-TOO-BIG",
        },
      }),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "NET_PAYOUT_INVALID"
  );

  assert.throws(
    () =>
      calculateVendorPayout({
        bookingReference: "BK-FEE-DUP",
        vendorCurrency: "SAR",
        vendorContractRate: "4300",
        payoutCurrency: "SAR",
        grossTransferAmount: "500.00",
        payoutRateToIdr: "4300",
        adminFee: {
          amount: "20000",
          currency: "IDR",
          rateToIdr: "1",
          bearer: "COMPANY",
          evidenceRef: "EV-DUP",
          idempotencyKey: "EXISTING-KEY-01",
        },
        existingFeeIdempotencyKeys: new Set(["EXISTING-KEY-01"]),
      }),
    (err: unknown) => err instanceof PaymentEngineError && err.code === "DUPLICATE_FEE_IDEMPOTENCY"
  );
});

test("ROUNDING-AND-RATES-01: Deterministic HALF_UP/HALF_EVEN ties, division-by-zero guard, and independent booking AR/AP rates", () => {
  assert.equal(roundDecimal("-1.5", 0, "HALF_UP"), "-2");
  assert.equal(roundDecimal("-2.5", 0, "HALF_EVEN"), "-2");
  assert.equal(roundDecimal("2.5", 0, "HALF_EVEN"), "2");
  assert.equal(roundDecimal("3.5", 0, "HALF_EVEN"), "4");
  assert.equal(roundDecimal("1e-6", 6, "HALF_UP"), "0.000001");
  assert.throws(() => divAndRound("100", "0", 2), /Division by zero/);

  const recog = buildBookingRecognitionJournals({
    bookingReference: "BK-INDEP-01",
    service: "Hotel",
    clientCurrency: "USD",
    vendorCurrency: "SAR",
    sellAmount: "1500.00",
    hppAmount: "4000.00",
    clientContractRate: "16250",
    vendorContractRate: "4320",
  });
  assert.equal(recog.sellIdr, "24375000");
  assert.equal(recog.hppIdr, "17280000");
  assert.ok(recog.arJournal?.balanced);
  assert.ok(recog.apJournal?.balanced);
  assert.ok(recog.apJournal?.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.COGS_HOTEL && l.idrDebit === "17280000"));
});
