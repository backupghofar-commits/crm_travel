import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_ACCESS_MATRIX,
  DEFAULT_FEATURE_ENTITLEMENTS,
  DEFAULT_FINANCE_SETTINGS,
  FEATURE_CATALOG,
  diffSettingsObjects,
  isFeatureEntitled,
  validateAndNormalizeAccessMatrix,
  validateAndNormalizeDisplay,
  validateAndNormalizeEntitlements,
  validateAndNormalizeFinance,
  validateAndNormalizeNotifications,
  validateAndNormalizeSecurity,
  validateAndNormalizeSystem,
  validateAndNormalizeTransactions,
} from "../src/lib/admin-settings.ts";

test("backward-compatible defaults enable all existing modules with no external billing", () => {
  assert.equal(DEFAULT_FINANCE_SETTINGS.baseCurrency, "IDR");
  assert.deepEqual(DEFAULT_FINANCE_SETTINGS.enabledCurrencies, ["IDR", "SAR", "USD"]);
  assert.equal(DEFAULT_FEATURE_ENTITLEMENTS.billingMode, "INTERNAL_MANAGED");
  assert.equal(DEFAULT_FEATURE_ENTITLEMENTS.externalBillingConnected, false);
  for (const feat of FEATURE_CATALOG) {
    assert.equal(isFeatureEntitled(null, feat.key), true);
    assert.equal(isFeatureEntitled(DEFAULT_FEATURE_ENTITLEMENTS, feat.key), true);
  }
});

test("finance and transaction validators enforce bounds and normalize prefixes", () => {
  assert.ok(validateAndNormalizeFinance({ fiscalYearStartMonth: 13 }).error);
  assert.ok(validateAndNormalizeFinance({ defaultTaxRatePct: 120 }).error);
  assert.ok(validateAndNormalizeFinance({ autoRequireApprovalAboveIdr: -100 }).error);

  const finOk = validateAndNormalizeFinance({
    enabledCurrencies: ["SAR"],
    fiscalYearStartMonth: 4,
    defaultTaxRatePct: 11,
    defaultClientPaymentTermsDays: 30,
  });
  assert.equal(finOk.error, undefined);
  assert.ok(finOk.value?.enabledCurrencies.includes("IDR"));
  assert.ok(finOk.value?.enabledCurrencies.includes("SAR"));
  assert.equal(finOk.value?.fiscalYearStartMonth, 4);

  assert.ok(validateAndNormalizeTransactions({ defaultVendorFeeBearer: "INVALID" }).error);
  assert.ok(validateAndNormalizeTransactions({ defaultBookingStatus: "Unknown" }).error);
  const txOk = validateAndNormalizeTransactions({
    bookingPrefix: " tm-bk! ",
    invoicePrefix: "inv-2026",
    defaultVendorFeeBearer: "COMPANY",
  });
  assert.equal(txOk.value?.bookingPrefix, "TM-BK");
  assert.equal(txOk.value?.invoicePrefix, "INV-2026");
});

test("display, notification, security, and system validators enforce invariants", () => {
  assert.ok(validateAndNormalizeDisplay({ language: "fr" }).error);
  assert.ok(validateAndNormalizeDisplay({ defaultDashboardMode: "tiles" }).error);
  assert.equal(
    validateAndNormalizeDisplay({ language: "en", defaultDashboardMode: "classic" }).value?.language,
    "en"
  );

  assert.ok(validateAndNormalizeNotifications({ quietHoursStart: "25:00" }).error);
  assert.ok(validateAndNormalizeNotifications({ whatsappDefaultTone: "angry" }).error);
  assert.equal(
    validateAndNormalizeNotifications({ notifyDocumentExpiryDays: 999, whatsappDefaultTone: "urgent" }).value
      ?.notifyDocumentExpiryDays,
    180
  );

  assert.ok(validateAndNormalizeSecurity({ sessionIdleTimeoutMinutes: 5 }).error);
  assert.ok(validateAndNormalizeSecurity({ maxUploadSizeMb: 100 }).error);
  assert.ok(validateAndNormalizeSecurity({ auditRetentionDays: 30 }).error);
  // Attempting to disable locked security invariants must keep them true
  const sec = validateAndNormalizeSecurity({
    sessionIdleTimeoutMinutes: 60,
    requireVerifiedEmail: false,
    enforceViewerReadOnly: false,
    enforceMagicByteUploadCheck: false,
    maxUploadSizeMb: 10,
    auditRetentionDays: 365,
  });
  assert.equal(sec.value?.requireVerifiedEmail, true);
  assert.equal(sec.value?.enforceViewerReadOnly, true);
  assert.equal(sec.value?.enforceMagicByteUploadCheck, true);

  assert.ok(validateAndNormalizeSystem({ csvDelimiter: "|" }).error);
  const sys = validateAndNormalizeSystem({ csvDelimiter: ";", preserveDocumentTemplates: false }, "production");
  assert.equal(sys.value?.csvDelimiter, ";");
  assert.equal(sys.value?.preserveDocumentTemplates, true);
  assert.equal(sys.value?.environmentLabel, "production");
});

test("access matrix enforces non-overridable admin, staff, and viewer boundaries", () => {
  const res = validateAndNormalizeAccessMatrix({
    admin: { usersManage: false, settingsManage: false },
    viewer: { crmWrite: true, financeWrite: true, approvalsDecide: true, usersManage: true },
    staff: { approvalsDecide: true, settingsManage: true, usersManage: true },
    finance: { financeWrite: true, approvalsDecide: true },
  });
  assert.equal(res.error, undefined);
  assert.equal(res.value?.admin.usersManage, true);
  assert.equal(res.value?.admin.settingsManage, true);
  assert.equal(res.value?.viewer.crmWrite, false);
  assert.equal(res.value?.viewer.financeWrite, false);
  assert.equal(res.value?.viewer.approvalsDecide, false);
  assert.equal(res.value?.viewer.usersManage, false);
  assert.equal(res.value?.staff.approvalsDecide, false);
  assert.equal(res.value?.staff.settingsManage, false);
  assert.equal(res.value?.staff.usersManage, false);
  assert.equal(DEFAULT_ACCESS_MATRIX.finance.approvalsDecide, true);
});

test("feature entitlements lock explicitly disabled features without enabling external billing", () => {
  assert.ok(validateAndNormalizeEntitlements({ planTier: "ULTIMATE" }).error);
  const ent = validateAndNormalizeEntitlements({
    planTier: "STANDARD",
    externalBillingConnected: true,
    features: { aiFinanceAssistant: false, aiOcrIntake: false },
    updatedReason: "Manual internal restriction",
  });
  assert.equal(ent.error, undefined);
  assert.equal(ent.value?.planTier, "STANDARD");
  assert.equal(ent.value?.externalBillingConnected, false);
  assert.equal(ent.value?.billingMode, "INTERNAL_MANAGED");
  assert.equal(isFeatureEntitled(ent.value, "aiFinanceAssistant"), false);
  assert.equal(isFeatureEntitled(ent.value, "aiOcrIntake"), false);
  assert.equal(isFeatureEntitled(ent.value, "managementAnalytics"), true);
});

test("diff helper tracks changed fields and compacts large base64 payloads", () => {
  const changes = diffSettingsObjects(
    { companyName: "Old Co", logoData: "data:image/png;base64," + "A".repeat(300), tax: 0 },
    { companyName: "New Co", logoData: "data:image/png;base64," + "B".repeat(300), tax: 0 }
  );
  assert.equal(changes.length, 2);
  assert.equal(changes[0].field, "companyName");
  assert.match(String(changes[1].after), /^\[string:\d+chars\]$/);
});

test("backend route guards enforce auth, admin RBAC, owner protection, and feature locks", () => {
  const routes = readFileSync("src/server/admin-settings-routes.ts", "utf8");
  assert.match(routes, /section === 'security' \|\| section === 'system'/);
  assert.match(routes, /adminSettingsRouter\.put\('\/access-matrix', requireRole\('admin'\)/);
  assert.match(routes, /adminSettingsRouter\.put\('\/entitlements', requireRole\('admin'\)/);
  assert.match(routes, /adminSettingsRouter\.get\('\/users', requireRole\('admin'\)/);
  assert.match(routes, /adminSettingsRouter\.patch\('\/users\/:id', requireRole\('admin'\)/);
  assert.match(routes, /adminSettingsRouter\.get\('\/audit-log', requireRole\('admin'\)/);
  assert.match(routes, /isBootstrappedAdminEmail/);
  assert.match(routes, /last active admin/i);
  assert.match(routes, /FEATURE_LOCKED/);

  const api = readFileSync("src/server/api.ts", "utf8");
  const authIdx = api.indexOf("apiRouter.use(requireAuth)");
  const viewerIdx = api.indexOf("apiRouter.use(blockViewerWrites)");
  const mountIdx = api.indexOf("apiRouter.use('/admin-settings', adminSettingsRouter)");
  assert.ok(authIdx > 0 && viewerIdx > 0 && mountIdx > authIdx && mountIdx > viewerIdx);

  const approvals = readFileSync("src/server/approvals-ocr-routes.ts", "utf8");
  assert.match(approvals, /requireFeatureEntitlement\('approvalsWorkflow'\)/);
  assert.match(approvals, /requireFeatureEntitlement\('aiOcrIntake'\)/);
  assert.match(approvals, /requireFeatureEntitlement\('aiFinanceAssistant'\)/);
});
