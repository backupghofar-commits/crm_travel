import assert from "node:assert/strict";
import test from "node:test";
import { calculateVendorPayout, DEFAULT_COA_CODES } from "../src/lib/multi-currency-payment-engine.ts";
import { normalizeAppUserRole, isBootstrappedAdminEmail, BOOTSTRAPPED_ADMIN_EMAIL } from "../src/db/users.ts";

test("D2 DEFECT-08: WITHHELD_NET_WIRE credits 4310 Admin Fee Recovery (never negative 5910/5920 expense)", () => {
  const res = calculateVendorPayout({
    bookingReference: "BK-D2-CHECK",
    vendorCurrency: "SAR",
    vendorContractRate: "4300",
    payoutCurrency: "SAR",
    grossTransferAmount: "1000.00",
    payoutRateToIdr: "4300",
    vendorSettlementModel: "WITHHELD_NET_WIRE",
    adminFee: {
      amount: "50.00",
      currency: "SAR",
      rateToIdr: "4300",
      bearer: "VENDOR",
      evidenceRef: "SWIFT-D2-001",
      idempotencyKey: "FEE-D2-001",
    },
  });

  assert.equal(res.feeBearer, "VENDOR");
  assert.equal(res.feeRecord?.allocationAccountCode, DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY);
  assert.equal(res.netVendorReceiptAmount, "950.00");
  assert.equal(res.bankOutflowAmount, "950.00");
  assert.equal(res.journal.balanced, true);
  assert.equal(res.journal.totalIdrDebit, "4300000");
  assert.equal(res.journal.totalIdrCredit, "4300000");

  // MUST NOT debit or credit 5910 or 5920
  assert.equal(
    res.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE),
    false,
    "WITHHELD_NET_WIRE must never post to 5910"
  );
  assert.equal(
    res.journal.lines.some((l) => l.accountCode === DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE),
    false,
    "WITHHELD_NET_WIRE must never post to 5920"
  );

  // MUST credit 4310 Admin Fee Recovery for exact IDR withheld fee
  const recoveryLine = res.journal.lines.find((l) => l.accountCode === DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY);
  assert.ok(recoveryLine, "Expected credit line on 4310 Admin Fee Recovery");
  assert.equal(recoveryLine.side, "CREDIT");
  assert.equal(recoveryLine.idrCredit, "215000");
});

test("D2 DEFECT-08: Explicit 5910 passed by caller cannot override VENDOR WITHHELD_NET_WIRE credit", () => {
  const res = calculateVendorPayout({
    bookingReference: "BK-D2-OVERRIDE",
    vendorCurrency: "SAR",
    vendorContractRate: "4250",
    payoutCurrency: "SAR",
    grossTransferAmount: "1000.00",
    payoutRateToIdr: "4250",
    vendorSettlementModel: "WITHHELD_NET_WIRE",
    adminFee: {
      amount: "50.00",
      currency: "SAR",
      rateToIdr: "4250",
      bearer: "VENDOR",
      allocationAccountCode: "5910",
      evidenceRef: "SWIFT-D2-002",
      idempotencyKey: "FEE-D2-002",
    },
  });

  assert.equal(res.feeRecord?.allocationAccountCode, "4310");
  assert.equal(res.journal.lines.some((l) => l.accountCode === "5910"), false);
  assert.equal(res.journal.lines.some((l) => l.accountCode === "4310" && l.side === "CREDIT"), true);
});

test("D5 Least-privilege RBAC defaults unknown roles to viewer and preserves bootstrapped admin", () => {
  assert.equal(normalizeAppUserRole(undefined), "viewer");
  assert.equal(normalizeAppUserRole(""), "viewer");
  assert.equal(normalizeAppUserRole("unknown_role"), "viewer");
  assert.equal(normalizeAppUserRole("STAFF"), "staff");
  assert.equal(normalizeAppUserRole("finance"), "finance");
  assert.equal(normalizeAppUserRole("admin"), "admin");
  assert.equal(normalizeAppUserRole("viewer"), "viewer");
  assert.equal(isBootstrappedAdminEmail(BOOTSTRAPPED_ADMIN_EMAIL), true);
  assert.equal(isBootstrappedAdminEmail("random.user@example.com"), false);
});
