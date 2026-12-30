import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ERP_NAV_GROUPS,
  canRoleAccessNavItem,
  canRoleAccessPage,
  canRoleAccessSettingsTab,
  filterNavGroupsForRole,
  getSearchableRoutesForRole,
  normalizeNavRole,
  parseTravelDocsTab,
  resolveActiveNav,
} from "../src/lib/erp-nav.ts";
import { DEFAULT_ACCESS_MATRIX, type AccessMatrix } from "../src/lib/admin-settings.ts";

test("normalizeNavRole defaults unknown or missing roles to least-privilege viewer", () => {
  assert.equal(normalizeNavRole("admin"), "admin");
  assert.equal(normalizeNavRole("FINANCE"), "finance");
  assert.equal(normalizeNavRole("staff"), "staff");
  assert.equal(normalizeNavRole("viewer"), "viewer");
  assert.equal(normalizeNavRole("superadmin"), "viewer");
  assert.equal(normalizeNavRole(undefined), "viewer");
  assert.equal(normalizeNavRole(null), "viewer");
});

test("sidebar navigation visibility matches DEFAULT_ACCESS_MATRIX for all 4 roles", () => {
  const adminGroups = filterNavGroupsForRole(ERP_NAV_GROUPS, "admin");
  assert.equal(adminGroups.length, 8);

  const financeGroups = filterNavGroupsForRole(ERP_NAV_GROUPS, "finance");
  const financeIds = financeGroups.map((g) => g.id);
  assert.equal(financeGroups.length, 8);
  assert.ok(financeIds.includes("cash-desk"));
  assert.ok(financeIds.includes("accounting"));
  assert.ok(financeIds.includes("settings"));

  const staffGroups = filterNavGroupsForRole(ERP_NAV_GROUPS, "staff");
  const staffIds = staffGroups.map((g) => g.id);
  assert.ok(staffIds.includes("management"));
  assert.ok(staffIds.includes("crm-sales"));
  assert.ok(staffIds.includes("travel-ops"));
  assert.ok(staffIds.includes("umrah"));
  assert.ok(staffIds.includes("ziarat"));
  assert.ok(!staffIds.includes("cash-desk"));
  assert.ok(!staffIds.includes("accounting"));
  assert.ok(!staffIds.includes("settings"));
  const staffMgmtItems = staffGroups.find((g) => g.id === "management")?.items.map((i) => i.id) || [];
  assert.ok(staffMgmtItems.includes("dashboard"));
  assert.ok(staffMgmtItems.includes("approvals"));
  assert.ok(staffMgmtItems.includes("storage"));
  assert.ok(!staffMgmtItems.includes("analytics"));
  assert.ok(!staffMgmtItems.includes("reports"));

  const viewerGroups = filterNavGroupsForRole(ERP_NAV_GROUPS, "viewer");
  const viewerIds = viewerGroups.map((g) => g.id);
  assert.ok(viewerIds.includes("management"));
  assert.ok(viewerIds.includes("crm-sales"));
  assert.ok(viewerIds.includes("travel-ops"));
  assert.ok(viewerIds.includes("umrah"));
  assert.ok(viewerIds.includes("ziarat"));
  assert.ok(!viewerIds.includes("cash-desk"));
  assert.ok(!viewerIds.includes("accounting"));
  assert.ok(!viewerIds.includes("settings"));
});

test("dynamic custom AccessMatrix updates sidebar, page access, and command search immediately", () => {
  const custom: AccessMatrix = {
    ...DEFAULT_ACCESS_MATRIX,
    staff: {
      ...DEFAULT_ACCESS_MATRIX.staff,
      financeRead: true,
    },
  };
  assert.equal(canRoleAccessPage("accounting", "staff", DEFAULT_ACCESS_MATRIX), false);
  assert.equal(canRoleAccessPage("accounting", "staff", custom), true);
  assert.equal(canRoleAccessNavItem("cash-desk", "remittance", "staff", custom), true);
  const staffSearchPaths = getSearchableRoutesForRole("staff", custom).map((r) => r.path);
  assert.ok(staffSearchPaths.includes("/payment/accounting"));
  assert.ok(staffSearchPaths.includes("/cash-desk"));
});

test("direct URL access guard and settings tabs honor role boundaries", () => {
  // Legacy alias and cross-linked routes
  assert.equal(canRoleAccessPage("city-tour", "staff"), true);
  assert.equal(canRoleAccessPage("other", "viewer"), true);
  assert.equal(canRoleAccessPage("visa", "viewer"), true);
  assert.equal(canRoleAccessPage("travel-docs", "staff"), true);

  // Restricted finance/ledger/admin routes
  assert.equal(canRoleAccessPage("payment", "staff"), false);
  assert.equal(canRoleAccessPage("pay-in", "viewer"), false);
  assert.equal(canRoleAccessPage("remittance", "staff"), false);
  assert.equal(canRoleAccessPage("accounting", "viewer"), false);
  assert.equal(canRoleAccessPage("accounts", "staff"), false);
  assert.equal(canRoleAccessPage("analytics", "viewer"), false);
  assert.equal(canRoleAccessPage("reports", "staff"), false);
  assert.equal(canRoleAccessPage("settings", "staff"), false);
  assert.equal(canRoleAccessPage("settings", "finance"), true);
  assert.equal(canRoleAccessPage("settings", "admin"), true);

  // Settings tab alignment
  assert.equal(canRoleAccessSettingsTab("new-company", "admin"), true);
  assert.equal(canRoleAccessSettingsTab("new-company", "finance"), false);
  assert.equal(canRoleAccessSettingsTab("access", "admin"), true);
  assert.equal(canRoleAccessSettingsTab("access", "finance"), false);
  assert.equal(canRoleAccessSettingsTab("accounts", "finance"), true);
  assert.equal(canRoleAccessSettingsTab("accounts", "staff"), false);
  assert.equal(canRoleAccessSettingsTab("profile", "finance"), true);
  assert.equal(canRoleAccessSettingsTab("profile", "viewer"), false);
});

test("command search never leaks unauthorized module routes", () => {
  const viewerPaths = getSearchableRoutesForRole("viewer").map((r) => r.path);
  assert.ok(viewerPaths.includes("/dashboard"));
  assert.ok(viewerPaths.includes("/visa"));
  assert.ok(viewerPaths.includes("/other"));
  assert.ok(viewerPaths.includes("/travel-docs"));
  assert.ok(!viewerPaths.includes("/cash-desk"));
  assert.ok(!viewerPaths.includes("/payment/accounting"));
  assert.ok(!viewerPaths.includes("/remittance"));
  assert.ok(!viewerPaths.includes("/settings"));
  assert.ok(!viewerPaths.includes("/analytics"));
});

test("deep links for /visa, /other, /city-tour, and /travel-docs?tab=* resolve cleanly", () => {
  assert.equal(resolveActiveNav("visa").group.id, "umrah");
  assert.equal(resolveActiveNav("other").group.id, "ziarat");
  assert.equal(resolveActiveNav("city-tour").group.id, "ziarat");
  assert.equal(resolveActiveNav("travel-docs").group.id, "ziarat");

  assert.equal(parseTravelDocsTab("visas"), "visas");
  assert.equal(parseTravelDocsTab("PACKAGES"), "packages");
  assert.equal(parseTravelDocsTab("departures"), "departures");
  assert.equal(parseTravelDocsTab("documents"), "documents");
  assert.equal(parseTravelDocsTab("vouchers"), "vouchers");
  assert.equal(parseTravelDocsTab("invalid-tab"), "overview");
  assert.equal(parseTravelDocsTab(null), "overview");
});

test("backend remains authoritative for sensitive endpoints and mutations", () => {
  const root = path.resolve(process.cwd());
  const apiSrc = fs.readFileSync(path.join(root, "src/server/api.ts"), "utf8");
  assert.match(apiSrc, /apiRouter\.use\(requireAuth\)/);
  assert.match(apiSrc, /apiRouter\.use\(blockViewerWrites\)/);
  assert.match(apiSrc, /apiRouter\.post\('\/remittances',\s*requireRole\('admin',\s*'finance'\)/);
  assert.match(apiSrc, /apiRouter\.patch\('\/remittances',\s*requireRole\('admin',\s*'finance'\)/);
  assert.match(apiSrc, /apiRouter\.post\('\/accounts',\s*requireRole\('admin',\s*'finance'\)/);
  assert.match(apiSrc, /apiRouter\.patch\('\/accounts',\s*requireRole\('admin',\s*'finance'\)/);
  assert.match(apiSrc, /apiRouter\.post\('\/settings\/new-company',\s*requireRole\('admin'\)/);
  assert.match(apiSrc, /apiRouter\.get\('\/settings\/backup\/verify',\s*requireRole\('admin'\)/);

  const adminSrc = fs.readFileSync(path.join(root, "src/server/admin-settings-routes.ts"), "utf8");
  assert.match(adminSrc, /adminSettingsRouter\.put\('\/entitlements',\s*requireRole\('admin'\)/);
  assert.match(adminSrc, /isAdminOnly\s*=\s*section\s*===\s*'security'\s*\|\|\s*section\s*===\s*'system'/);

  const workspaceSrc = fs.readFileSync(path.join(root, "src/components/workspace.tsx"), "utf8");
  assert.match(workspaceSrc, /filterNavGroupsForRole\(ERP_NAV_GROUPS/);
  assert.match(workspaceSrc, /!canAccessCurrentPage\s*\?\s*<ErrorState\s+title="Access restricted"/);
  assert.match(workspaceSrc, /\/travel-docs\?tab=visas/);
  assert.match(workspaceSrc, /\/travel-docs\?tab=packages/);
  assert.match(workspaceSrc, /\/travel-docs\?tab=departures/);
  assert.match(workspaceSrc, /\/travel-docs\?tab=vouchers/);
  assert.match(workspaceSrc, /userRole=\{currentUser\?\.role\}/);
});
