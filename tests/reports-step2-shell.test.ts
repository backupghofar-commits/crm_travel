import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MANAGEMENT_REPORT_SECTIONS } from "../src/lib/management-reports.ts";
import {
  REPORT_DOMAINS,
  getDomainForSection,
  getVisibleReportDomains,
  matchesSearchTerm,
  paginateRows,
  resolveReportDatePreset,
} from "../src/lib/reports-domains.ts";

test("REPORT_DOMAINS defines all 7 approved domains and maps every existing report section", () => {
  assert.equal(REPORT_DOMAINS.length, 7);
  assert.deepEqual(
    REPORT_DOMAINS.map((d) => d.key),
    ["sales", "financial", "operations", "arap", "cashdesk", "tax", "audit"]
  );

  const mapped = new Set(REPORT_DOMAINS.flatMap((d) => d.sections));
  for (const sec of MANAGEMENT_REPORT_SECTIONS) {
    assert.ok(mapped.has(sec.key), `Section "${sec.key}" must belong to a report domain`);
    const dom = getDomainForSection(sec.key);
    assert.ok(dom, `Section "${sec.key}" must resolve to a valid domain`);
  }
});

test("getVisibleReportDomains hides internal-only domains from customer-facing viewers", () => {
  const internal = getVisibleReportDomains(true);
  assert.equal(internal.length, 7);

  const financeNonAdmin = getVisibleReportDomains(true, false);
  assert.equal(financeNonAdmin.some((d) => d.key === "audit"), false);
  assert.equal(financeNonAdmin.length, 6);

  const customerFacing = getVisibleReportDomains(false);
  assert.deepEqual(
    customerFacing.map((d) => d.key),
    ["sales"]
  );
});

test("paginateRows computes bounds, clamps pages, and handles empty arrays", () => {
  const empty = paginateRows([], 1, 25);
  assert.equal(empty.total, 0);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.startIndex, 0);
  assert.equal(empty.endIndex, 0);
  assert.deepEqual(empty.items, []);

  const rows = Array.from({ length: 62 }, (_, i) => i + 1);
  const p1 = paginateRows(rows, 1, 25);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.startIndex, 1);
  assert.equal(p1.endIndex, 25);
  assert.equal(p1.items.length, 25);

  const p3 = paginateRows(rows, 99, 25);
  assert.equal(p3.page, 3);
  assert.equal(p3.startIndex, 51);
  assert.equal(p3.endIndex, 62);
  assert.equal(p3.items.length, 12);
});

test("resolveReportDatePreset computes valid ISO bounds and matchesSearchTerm filters accurately", () => {
  assert.deepEqual(resolveReportDatePreset("THIS_MONTH", "2026-12-27"), {
    fromDate: "2026-12-01",
    toDate: "2026-12-27",
  });
  assert.deepEqual(resolveReportDatePreset("LAST_30", "2026-12-27"), {
    fromDate: "2026-11-28",
    toDate: "2026-12-27",
  });
  assert.deepEqual(resolveReportDatePreset("YTD", "2026-12-27"), {
    fromDate: "2026-01-01",
    toDate: "2026-12-27",
  });
  assert.deepEqual(resolveReportDatePreset("ALL", "2026-12-27"), {
    fromDate: "2020-01-01",
    toDate: "2026-12-27",
  });

  assert.equal(matchesSearchTerm("", ["ABC"]), true);
  assert.equal(matchesSearchTerm("swiss", ["BK-101", "Swissotel Makkah"]), true);
  assert.equal(matchesSearchTerm("xyz", ["BK-101", "Swissotel Makkah", null]), false);
});

test("ManagementReportsHub integrates 7-domain shell, search, print, pagination, Tax and Audit views", () => {
  const src = readFileSync("src/components/management-reports-hub.tsx", "utf8");
  assert.ok(src.includes("getVisibleReportDomains"));
  assert.ok(src.includes("ReportPagination"));
  assert.ok(src.includes("window.print()"));
  assert.ok(src.includes("print:hidden"));
  assert.ok(src.includes("applyDatePreset"));
  assert.ok(src.includes("resetFilters"));
  assert.ok(src.includes('activeSection === "hhr-vat"'));
  assert.ok(src.includes('activeSection === "tax-id-audit"'));
  assert.ok(src.includes('activeDomain === "audit" && isAdmin'));
  assert.ok(src.includes('activeDomain !== "tax" && activeDomain !== "audit"'));
});
