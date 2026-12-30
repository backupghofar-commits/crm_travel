import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildArRecoveryQueue,
  buildReceivablesAndPayables,
  buildRemittanceClearingRows,
  computeAgingBucket,
  computeBookLedger,
  detectDuplicatePaymentAllocation,
  safeCashDeskCsvCell,
  type CashDeskAccountLike,
  type CashDeskBookingLike,
  type CashDeskPartyLike,
  type CashDeskPaymentLike,
} from "../src/lib/cash-desk";
import { ERP_NAV_GROUPS, resolveActiveNav } from "../src/lib/erp-nav";

const parties: CashDeskPartyLike[] = [
  { id: 1, name: "PT Barokah Travel", code: "CL-001", kind: "client" },
  { id: 2, name: "Al Haramain Vendor", code: "VN-001", kind: "vendor" },
];

const accounts: CashDeskAccountLike[] = [
  { id: 10, code: "1101", name: "Petty Cash", type: "ASSET", currency: "IDR", openingBalance: 10_000_000, isBankAccount: false, active: true },
  { id: 20, code: "1111", name: "Bank Mandiri IDR", type: "ASSET", currency: "IDR", openingBalance: 50_000_000, isBankAccount: true, active: true },
];

describe("Cash Desk Engine — Cashbook & Bankbook Equation", () => {
  it("enforces Opening + Inflow - Outflow = Closing across periods and fee bearers", () => {
    const payments: CashDeskPaymentLike[] = [
      // Prior-period inflow rolls into opening balance
      {
        id: 1, number: "PIN-001", direction: "in", transactionDate: "2026-11-28",
        partyId: 1, bookingId: 100, description: "Prior deposit", currency: "IDR",
        amount: 5_000_000, actualRate: 1, baseAmount: 5_000_000, method: "Bank Transfer",
        accountId: 20, feeBearer: "NONE", approvalStatus: "APPROVED",
      },
      // In-period inflow
      {
        id: 2, number: "PIN-002", direction: "in", transactionDate: "2026-12-05",
        partyId: 1, bookingId: 100, description: "Client settlement", currency: "SAR",
        amount: 1000, actualRate: 4300, baseAmount: 4_300_000, method: "Bank Transfer",
        accountId: 20, feeBearer: "NONE", approvalStatus: "APPROVED",
      },
      // In-period outflow with COMPANY fee bearer (bank outflow = base + fee)
      {
        id: 3, number: "POUT-001", direction: "out", transactionDate: "2026-12-10",
        partyId: 2, bookingId: 100, description: "Vendor payout", currency: "SAR",
        amount: 500, actualRate: 4250, baseAmount: 2_125_000, feeBaseIdr: 50_000,
        bankOutflowBaseIdr: 2_175_000, method: "Remittance", accountId: 20,
        feeBearer: "COMPANY", approvalStatus: "APPROVED",
      },
    ];

    const bankbook = computeBookLedger({
      bookType: "BANKBOOK",
      accounts,
      payments,
      parties,
      bookings: [],
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });

    assert.equal(bankbook.openingBalanceIdr, 55_000_000);
    assert.equal(bankbook.totalInflowIdr, 4_300_000);
    assert.equal(bankbook.totalOutflowIdr, 2_175_000);
    assert.equal(bankbook.closingBalanceIdr, 57_125_000);
    assert.equal(bankbook.equationBalanced, true);
    assert.equal(
      bankbook.openingBalanceIdr + bankbook.totalInflowIdr - bankbook.totalOutflowIdr,
      bankbook.closingBalanceIdr
    );

    const cashbook = computeBookLedger({
      bookType: "CASHBOOK",
      accounts,
      payments,
      parties,
      bookings: [],
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });
    assert.equal(cashbook.openingBalanceIdr, 10_000_000);
    assert.equal(cashbook.closingBalanceIdr, 10_000_000);
    assert.equal(cashbook.equationBalanced, true);
  });
});

describe("Cash Desk Engine — Independent FX, Partial Settlements, Aging & AR Recovery", () => {
  it("preserves independent client SAR and vendor USD contract rates across multiple partial settlements", () => {
    const bookings: CashDeskBookingLike[] = [
      {
        id: 100, reference: "BK-FX-01", service: "Umrah", description: "Mixed FX booking",
        clientId: 1, vendorId: 2, currency: "SAR", clientCurrency: "SAR", vendorCurrency: "USD",
        sell: 2000, hpp: 500, invoiceDate: "2026-10-15", status: "Confirmed",
        clientContractRate: 4350, vendorContractRate: 16200,
      },
    ];
    const payments: CashDeskPaymentLike[] = [
      {
        id: 10, number: "PIN-10", direction: "in", transactionDate: "2026-10-20",
        partyId: 1, bookingId: 100, description: "Partial 1", currency: "SAR",
        amount: 600, actualRate: 4350, baseAmount: 2_610_000, originCurrency: "SAR", originAmount: 600,
        method: "Bank Transfer", accountId: 20, approvalStatus: "APPROVED",
      },
      {
        id: 11, number: "PIN-11", direction: "in", transactionDate: "2026-11-01",
        partyId: 1, bookingId: 100, description: "Partial 2", currency: "SAR",
        amount: 400, actualRate: 4350, baseAmount: 1_740_000, originCurrency: "SAR", originAmount: 400,
        method: "Bank Transfer", accountId: 20, approvalStatus: "APPROVED",
      },
      {
        id: 12, number: "POUT-12", direction: "out", transactionDate: "2026-11-05",
        partyId: 2, bookingId: 100, description: "Vendor partial", currency: "USD",
        amount: 200, actualRate: 16200, baseAmount: 3_240_000, originCurrency: "USD", originAmount: 200,
        method: "Bank Transfer", accountId: 20, approvalStatus: "APPROVED",
      },
    ];

    const res = buildReceivablesAndPayables({
      bookings,
      payments,
      parties,
      referenceDate: "2026-12-25",
    });

    const ar = res.receivables[0];
    assert.equal(ar.nativeCurrency, "SAR");
    assert.equal(ar.contractRate, 4350);
    assert.equal(ar.settledNative, 1000);
    assert.equal(ar.outstandingNative, 1000);
    assert.equal(ar.outstandingIdr, 4_350_000);
    assert.equal(ar.settlementCount, 2);
    assert.equal(ar.status, "PARTIAL");
    assert.equal(ar.agingBucket, "61_90");

    const ap = res.payables[0];
    assert.equal(ap.nativeCurrency, "USD");
    assert.equal(ap.contractRate, 16200);
    assert.equal(ap.settledNative, 200);
    assert.equal(ap.outstandingNative, 300);
    assert.equal(ap.outstandingIdr, 4_860_000);
    assert.equal(ap.status, "PARTIAL");

    const recovery = buildArRecoveryQueue(res.receivables);
    assert.equal(recovery.length, 1);
    assert.equal(recovery[0].priority, "CRITICAL");
  });

  it("assigns aging buckets accurately", () => {
    assert.equal(computeAgingBucket("2026-12-25", "2026-12-25").bucket, "CURRENT");
    assert.equal(computeAgingBucket("2026-12-10", "2026-12-25").bucket, "1_30");
    assert.equal(computeAgingBucket("2026-11-10", "2026-12-25").bucket, "31_60");
    assert.equal(computeAgingBucket("2026-10-10", "2026-12-25").bucket, "61_90");
    assert.equal(computeAgingBucket("2026-08-01", "2026-12-25").bucket, "90_PLUS");
  });
});

describe("Cash Desk Engine — Remittance Clearing & Duplicate Prevention", () => {
  it("reconciles gross, admin fee, net remittance, explicit bearer, and flags CLIENT auto-charge violation", () => {
    const remittances = [{ id: 1, name: "Riyadh Express", code: "REM-01", status: "Active" }];
    const payments: CashDeskPaymentLike[] = [
      {
        id: 1, number: "POUT-R1", direction: "out", transactionDate: "2026-12-20",
        partyId: 2, bookingId: 100, description: "Company borne", currency: "SAR",
        amount: 2000, actualRate: 4300, baseAmount: 8_600_000, grossBaseIdr: 8_600_000,
        feeBaseIdr: 50_000, bankOutflowBaseIdr: 8_650_000, feeBearer: "COMPANY",
        method: "Remittance", accountId: 20, approvalStatus: "APPROVED",
      },
      {
        id: 2, number: "POUT-R2", direction: "out", transactionDate: "2026-12-21",
        partyId: 2, bookingId: 100, description: "Vendor borne", currency: "SAR",
        amount: 2000, actualRate: 4300, baseAmount: 8_600_000, grossBaseIdr: 8_600_000,
        feeBaseIdr: 50_000, bankOutflowBaseIdr: 8_600_000, feeBearer: "VENDOR",
        method: "Remittance", accountId: 20, approvalStatus: "APPROVED",
      },
      {
        id: 3, number: "POUT-R3", direction: "out", transactionDate: "2026-12-22",
        partyId: 2, bookingId: 100, description: "Invalid auto client fee", currency: "SAR",
        amount: 1000, actualRate: 4300, baseAmount: 4_300_000, grossBaseIdr: 4_300_000,
        feeBaseIdr: 50_000, bankOutflowBaseIdr: 4_300_000, feeBearer: "CLIENT",
        method: "Remittance", accountId: 20, approvalStatus: "APPROVED",
      },
    ];
    const transfers = [
      { id: 1, paymentId: 1, remittanceId: 1, status: "PENDING", workflowStage: "PAID_TO_REMITTANCE", adminFeeBaseIdr: 50_000, vendorName: "Al Haramain", sentDate: "2026-12-20" },
      { id: 2, paymentId: 2, remittanceId: 1, status: "SUCCESS", workflowStage: "DELIVERED_TO_VENDOR", adminFeeBaseIdr: 50_000, vendorName: "Al Haramain", sentDate: "2026-12-21", confirmedDate: "2026-12-22" },
      { id: 3, paymentId: 3, remittanceId: 1, status: "PENDING", workflowStage: "PAID_TO_REMITTANCE", adminFeeBaseIdr: 50_000, vendorName: "Al Haramain", sentDate: "2026-12-22" },
    ];

    const rows = buildRemittanceClearingRows({ transfers, remittances, payments });
    assert.equal(rows[0].reconciled, true);
    assert.equal(rows[0].netRemittanceIdr, 8_600_000);
    assert.equal(rows[0].bankOutflowIdr, 8_650_000);
    assert.equal(rows[0].autoClientChargeViolation, false);

    assert.equal(rows[1].reconciled, true);
    assert.equal(rows[1].netRemittanceIdr, 8_550_000);
    assert.equal(rows[1].bankOutflowIdr, 8_600_000);

    assert.equal(rows[2].reconciled, false);
    assert.equal(rows[2].autoClientChargeViolation, true);
    assert.match(rows[2].discrepancyNote || "", /CLIENT bearer/i);
  });

  it("blocks duplicate payment allocations while allowing distinct partial settlements", () => {
    const existing: CashDeskPaymentLike[] = [
      {
        id: 50, number: "PIN-050", direction: "in", transactionDate: "2026-12-25",
        partyId: 1, bookingId: 100, description: "Term 1", currency: "SAR",
        amount: 500, actualRate: 4300, baseAmount: 2_150_000, method: "Bank Transfer",
        accountId: 20, approvalStatus: "APPROVED",
      },
      {
        id: 51, number: "PIN-051", direction: "in", transactionDate: "2026-12-25",
        partyId: 1, bookingId: 100, description: "Voided", currency: "SAR",
        amount: 750, actualRate: 4300, baseAmount: 3_225_000, method: "Bank Transfer",
        accountId: 20, approvalStatus: "APPROVED", voidedByPaymentId: 52,
      },
    ];

    const dup = detectDuplicatePaymentAllocation(
      { bookingId: 100, direction: "in", partyId: 1, currency: "SAR", amount: 500, transactionDate: "2026-12-25" },
      existing
    );
    assert.equal(dup.isDuplicate, true);
    assert.equal(dup.matchedPayment?.number, "PIN-050");

    const distinctPartial = detectDuplicatePaymentAllocation(
      { bookingId: 100, direction: "in", partyId: 1, currency: "SAR", amount: 300, transactionDate: "2026-12-25" },
      existing
    );
    assert.equal(distinctPartial.isDuplicate, false);

    const retryAfterVoid = detectDuplicatePaymentAllocation(
      { bookingId: 100, direction: "in", partyId: 1, currency: "SAR", amount: 750, transactionDate: "2026-12-25" },
      existing
    );
    assert.equal(retryAfterVoid.isDuplicate, false);

    assert.equal(safeCashDeskCsvCell("=CMD()"), `"'=CMD()"`);
  });

  it("reuses existing accounting-service.ts, mounts /cash-desk securely, and preserves legacy routes", () => {
    const routeSrc = readFileSync(resolve(process.cwd(), "src/server/cash-desk-routes.ts"), "utf8");
    assert.match(routeSrc, /postRemittanceClearingDeliveryAccounting/);
    assert.doesNotMatch(routeSrc, /CREATE TABLE/i);

    const apiSrc = readFileSync(resolve(process.cwd(), "src/server/api.ts"), "utf8");
    const authIdx = apiSrc.indexOf("apiRouter.use(requireAuth)");
    const viewerIdx = apiSrc.indexOf("apiRouter.use(blockViewerWrites)");
    const cdIdx = apiSrc.indexOf("apiRouter.use('/cash-desk', cashDeskRouter)");
    assert.ok(authIdx > 0 && viewerIdx > authIdx && cdIdx > viewerIdx);
    assert.match(apiSrc, /AUTO_CLIENT_FEE_FORBIDDEN/);
    assert.match(apiSrc, /DUPLICATE_PAYMENT_ALLOCATION/);

    const cdGroup = ERP_NAV_GROUPS.find((g) => g.id === "cash-desk");
    assert.ok(cdGroup);
    assert.equal(cdGroup.defaultPath, "/cash-desk");
    assert.equal(resolveActiveNav("cash-desk").group.id, "cash-desk");
    assert.equal(resolveActiveNav("payment").group.id, "cash-desk");
    assert.equal(resolveActiveNav("pay-in").group.id, "cash-desk");
    assert.equal(resolveActiveNav("pay-out").group.id, "cash-desk");
    assert.equal(resolveActiveNav("remittance").group.id, "cash-desk");
  });
});
