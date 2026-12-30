import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { NextFunction, Response } from "express";
import { requireRole, type AuthRequest } from "../src/middleware/auth.ts";

test("management-reports-routes reads canonical party_segments and companyProfile settings keys", () => {
  const src = readFileSync("src/server/management-reports-routes.ts", "utf8");
  assert.ok(!src.includes("crm_party_segments"), "Must not reference nonexistent crm_party_segments key");
  assert.ok(!src.includes("'company_profile'"), "Must not reference nonexistent company_profile key");
  assert.ok(src.includes("'party_segments'"), "Must query canonical party_segments key");
  assert.ok(src.includes("'companyProfile'"), "Must query canonical companyProfile key");
  assert.ok(src.includes("parsed?.companyName"), "Must resolve companyProfile.companyName");
  assert.ok(src.includes("inArray(appSettings.key, ['party_segments', 'companyProfile'])"));
});

test("internal financial and audit report routes enforce admin/finance RBAC", () => {
  const statements = readFileSync("src/server/accounting-statements-routes.ts", "utf8");
  assert.ok(
    statements.includes("accountingStatementsRouter.use(requireRole('admin', 'finance'))"),
    "accountingStatementsRouter must require admin or finance role"
  );

  const cashDesk = readFileSync("src/server/cash-desk-routes.ts", "utf8");
  assert.ok(
    cashDesk.includes("cashDeskRouter.get('/overview', requireRole('admin', 'finance')"),
    "cashDeskRouter GET /overview must require admin or finance role"
  );

  const travelDocs = readFileSync("src/server/travel-docs-routes.ts", "utf8");
  assert.ok(
    travelDocs.includes("travelDocsRouter.get('/audit-logs', requireRole('admin', 'finance')"),
    "travelDocsRouter GET /audit-logs must require admin or finance role"
  );

  const api = readFileSync("src/server/api.ts", "utf8");
  assert.ok(
    api.includes("apiRouter.get('/accounting/reports/:reportType/export.xlsx', requireRole('admin', 'finance')"),
    "GET /accounting/reports/:reportType/export.xlsx must require admin or finance role"
  );
  assert.ok(
    api.includes("apiRouter.get('/accounting/reports/:reportType', requireRole('admin', 'finance')"),
    "GET /accounting/reports/:reportType must require admin or finance role"
  );
});

test("requireRole('admin', 'finance') denies staff and viewer with 403 and allows admin and finance", () => {
  const guard = requireRole("admin", "finance");

  const run = (role: "admin" | "finance" | "staff" | "viewer") => {
    let statusCode = 200;
    let body: unknown = null;
    let nextCalled = false;

    const req = {
      headers: {},
      method: "GET",
      originalUrl: "/api/accounting/statements",
      path: "/",
      appUser: {
        id: 1,
        uid: `uid-${role}`,
        email: `${role}@tamima.local`,
        displayName: role,
        role,
        active: true,
      },
    } as unknown as AuthRequest;

    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
    } as unknown as Response;

    const next: NextFunction = () => {
      nextCalled = true;
    };

    guard(req, res, next);
    return { statusCode, body, nextCalled };
  };

  const adminRes = run("admin");
  assert.equal(adminRes.nextCalled, true);
  assert.equal(adminRes.statusCode, 200);

  const financeRes = run("finance");
  assert.equal(financeRes.nextCalled, true);
  assert.equal(financeRes.statusCode, 200);

  const staffRes = run("staff");
  assert.equal(staffRes.nextCalled, false);
  assert.equal(staffRes.statusCode, 403);

  const viewerRes = run("viewer");
  assert.equal(viewerRes.nextCalled, false);
  assert.equal(viewerRes.statusCode, 403);
});
