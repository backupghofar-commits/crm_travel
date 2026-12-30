import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildUnifiedAuditCsv,
  buildUnifiedAuditPdfBuffer,
  buildUnifiedAuditXlsxBuffer,
  filterAndPaginateUnifiedAudit,
  filterUnifiedAuditRows,
  normalizeAccountingAuditRow,
  normalizeHhrAuditRow,
  normalizeTravelDocAuditRow,
  unifiedAuditExportFilename,
} from "../src/lib/unified-audit.ts";
import { getVisibleReportDomains } from "../src/lib/reports-domains.ts";

function buildAuditFixture() {
  return [
    normalizeAccountingAuditRow({
      id: 1,
      entityType: "JOURNAL_ENTRY",
      entityId: 101,
      action: "POST",
      actorEmail: "admin@tamima.local",
      reason: "Posted booking AR",
      createdAt: "2026-03-10T08:00:00Z",
    }),
    normalizeAccountingAuditRow({
      id: 2,
      entityType: "SYSTEM_SETTINGS",
      entityId: null,
      action: "BACKUP_VERIFIED",
      actorEmail: "admin@tamima.local",
      reason: "=SUM(1,1) checksum verified",
      createdAt: "2026-03-15T10:30:00Z",
    }),
    normalizeHhrAuditRow({
      id: 11,
      event: "TICKET_CREATED",
      entityType: "ticket",
      entityId: 500,
      bookingCode: "HHR-BK-9",
      ticketNumber: "TKT-901",
      passengerName: "Ahmad",
      actor: "finance@tamima.local",
      result: "CREATED",
      detail: "Matched QR + OCR",
      createdAt: "2026-03-12T12:00:00Z",
    }),
    normalizeTravelDocAuditRow({
      id: 21,
      entityType: "VISA",
      entityId: 77,
      version: 2,
      action: "STATUS_CHANGE",
      previousStatus: "SUBMITTED",
      newStatus: "ISSUED",
      actorEmail: "staff@tamima.local",
      actorRole: "staff",
      summary: "Saudi visa approved",
      createdAt: "2026-03-14T09:15:00Z",
    }),
  ];
}

test("Step 6: normalizes, filters, summarizes, and paginates all 3 audit sources", () => {
  const rows = buildAuditFixture();
  const full = filterAndPaginateUnifiedAudit(rows, { page: 1, pageSize: 2 });

  assert.equal(full.allFilteredCount, 4);
  assert.equal(full.totalPages, 2);
  assert.equal(full.startIndex, 1);
  assert.equal(full.endIndex, 2);
  // Sorted newest first
  assert.equal(full.items[0].key, "ACCOUNTING:2");
  assert.equal(full.items[1].key, "TRAVEL_DOCS:21");
  assert.deepEqual(full.summary.bySource, { ACCOUNTING: 2, HHR: 1, TRAVEL_DOCS: 1 });
  assert.equal(full.summary.uniqueActors, 3);
  assert.ok(full.facetOptions.actions.includes("BACKUP_VERIFIED"));
  assert.ok(full.facetOptions.entityTypes.includes("VISA"));

  const hhrOnly = filterAndPaginateUnifiedAudit(rows, { source: "HHR" });
  assert.equal(hhrOnly.allFilteredCount, 1);
  assert.equal(hhrOnly.items[0].reference, "HHR-BK-9 / TKT-901");

  const actorFiltered = filterAndPaginateUnifiedAudit(rows, { actor: "finance@" });
  assert.equal(actorFiltered.allFilteredCount, 1);

  const dateFiltered = filterAndPaginateUnifiedAudit(rows, { fromDate: "2026-03-13", toDate: "2026-03-14" });
  assert.equal(dateFiltered.allFilteredCount, 1);
  assert.equal(dateFiltered.items[0].source, "TRAVEL_DOCS");
});

test("Step 6: CSV (formula-safe), XLSX, and PDF exports succeed for unified audit rows", async () => {
  const rows = filterUnifiedAuditRows(buildAuditFixture(), { source: "ALL" });

  const csv = buildUnifiedAuditCsv(rows);
  assert.ok(csv.startsWith("\uFEFF"), "CSV includes UTF-8 BOM");
  assert.ok(!csv.includes('"=SUM(1,1)'), "Formula injection cell must be escaped");
  assert.ok(unifiedAuditExportFilename("csv", "ALL").endsWith(".csv"));

  const xlsx = await buildUnifiedAuditXlsxBuffer(rows, { source: "ALL", fromDate: "2026-03-01", toDate: "2026-03-31" });
  assert.ok(xlsx.byteLength > 1000);

  const pdf = await buildUnifiedAuditPdfBuffer(rows, { source: "ALL", fromDate: "2026-03-01", toDate: "2026-03-31" }, "TAMIMA TEST");
  assert.ok(pdf.byteLength > 800);
});

test("Step 6: Unified audit routes enforce admin-only RBAC and UI hides Audit from non-admins", () => {
  assert.equal(getVisibleReportDomains(true, true).some((d) => d.key === "audit"), true);
  assert.equal(getVisibleReportDomains(true, false).some((d) => d.key === "audit"), false);
  assert.equal(getVisibleReportDomains(false, false).some((d) => d.key === "audit"), false);

  const routesSrc = readFileSync(
    path.resolve(process.cwd(), "src/server/management-reports-routes.ts"),
    "utf8"
  );
  assert.ok(routesSrc.includes("managementReportsRouter.get('/audit-logs', requireRole('admin')"));
  assert.ok(routesSrc.includes("managementReportsRouter.get('/audit-logs/export', requireRole('admin')"));

  const hubSrc = readFileSync(
    path.resolve(process.cwd(), "src/components/management-reports-hub.tsx"),
    "utf8"
  );
  assert.ok(hubSrc.includes('activeDomain === "audit" && isAdmin'));
  assert.ok(hubSrc.includes("/api/management-reports/audit-logs"));
  assert.ok(hubSrc.includes("/api/management-reports/audit-logs/export"));
});
