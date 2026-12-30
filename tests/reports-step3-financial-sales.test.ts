import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  MANAGEMENT_REPORT_SECTIONS,
  buildManagementReportCsv,
  buildManagementReportPdfBuffer,
  buildManagementReportXlsxBuffer,
  buildManagementReportsBundle,
  extractExportSection,
  type ManagementReportSourceData,
} from "../src/lib/management-reports.ts";
import { REPORT_DOMAINS, getDomainForSection } from "../src/lib/reports-domains.ts";

function buildStep3Fixture(): ManagementReportSourceData {
  return {
    parties: [
      { id: 1, code: "CUST-1", name: "Al Hijrah Travel", kind: "client", paymentTerms: 14 },
      { id: 2, code: "VEND-1", name: "Makkah Hospitality", kind: "vendor", paymentTerms: 30 },
    ],
    accounts: [
      { id: 10, code: "1101", name: "Cash IDR", type: "ASSET", currency: "IDR", isBankAccount: true },
      { id: 11, code: "1201", name: "Accounts Receivable", type: "ASSET", currency: "IDR" },
      { id: 21, code: "2101", name: "Accounts Payable", type: "LIABILITY", currency: "IDR" },
      { id: 31, code: "3101", name: "Paid-in Capital", type: "EQUITY", currency: "IDR" },
      { id: 41, code: "4101", name: "Hotel Revenue", type: "REVENUE", currency: "IDR" },
      { id: 51, code: "5101", name: "Hotel COGS", type: "COGS", currency: "IDR" },
    ],
    bookings: [
      {
        id: 101,
        reference: "BK-2026-001",
        service: "Hotel",
        description: "Makkah Stay",
        clientId: 1,
        vendorId: 2,
        currency: "SAR",
        clientCurrency: "SAR",
        vendorCurrency: "SAR",
        sell: 10000,
        hpp: 7500,
        clientContractRate: 4200,
        vendorContractRate: 4200,
        invoiceDate: "2026-02-10",
        status: "Confirmed",
        arJournalEntryId: 1001,
        apJournalEntryId: 1002,
      },
      {
        id: 102,
        reference: "BK-2026-002",
        service: "Visa",
        description: "Umrah Visa",
        clientId: 1,
        vendorId: 2,
        currency: "USD",
        clientCurrency: "USD",
        vendorCurrency: "USD",
        sell: 500,
        hpp: 350,
        clientContractRate: 16000,
        vendorContractRate: 16000,
        invoiceDate: "2026-02-15",
        status: "Completed",
        arJournalEntryId: null,
        apJournalEntryId: null,
      },
    ],
    payments: [],
    journals: [
      {
        id: 1000,
        journalNumber: "JE-CAP-1",
        entryDate: "2026-01-01",
        sourceType: "OPENING_EQUITY",
        sourceId: 1,
        status: "POSTED",
        description: "Initial capital",
      },
      {
        id: 1001,
        journalNumber: "JE-AR-101",
        entryDate: "2026-02-10",
        sourceType: "BOOKING_AR",
        sourceId: 101,
        status: "POSTED",
        description: "AR recognition BK-2026-001",
      },
      {
        id: 1002,
        journalNumber: "JE-AP-101",
        entryDate: "2026-02-10",
        sourceType: "BOOKING_AP",
        sourceId: 101,
        status: "POSTED",
        description: "AP recognition BK-2026-001",
      },
      {
        id: 1003,
        journalNumber: "JE-DRAFT-99",
        entryDate: "2026-02-12",
        sourceType: "MANUAL",
        sourceId: null,
        status: "DRAFT",
        description: "Unposted draft must not hit TB or BS",
      },
    ],
    journalLines: [
      { journalEntryId: 1000, accountId: 10, idrDebit: 50_000_000, idrCredit: 0 },
      { journalEntryId: 1000, accountId: 31, idrDebit: 0, idrCredit: 50_000_000 },
      { journalEntryId: 1001, accountId: 11, idrDebit: 42_000_000, idrCredit: 0 },
      { journalEntryId: 1001, accountId: 41, idrDebit: 0, idrCredit: 42_000_000 },
      { journalEntryId: 1002, accountId: 51, idrDebit: 31_500_000, idrCredit: 0 },
      { journalEntryId: 1002, accountId: 21, idrDebit: 0, idrCredit: 31_500_000 },
      // Draft journal intentionally unbalanced to prove it is excluded from statements
      { journalEntryId: 1003, accountId: 10, idrDebit: 999_999, idrCredit: 0 },
    ],
  };
}

test("Step 3: Trial Balance, Balance Sheet, and GL Recon populate for INTERNAL and redact to null for CUSTOMER_FACING", () => {
  const internal = buildManagementReportsBundle(buildStep3Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "INTERNAL",
  });

  assert.ok(internal.trialBalance, "trialBalance should exist for INTERNAL");
  assert.equal(internal.trialBalance.isBalanced, true);
  assert.equal(internal.trialBalance.totalDebitIdr, 123_500_000);
  assert.equal(internal.trialBalance.totalCreditIdr, 123_500_000);
  assert.equal(internal.trialBalance.differenceIdr, 0);

  assert.ok(internal.balanceSheet, "balanceSheet should exist for INTERNAL");
  assert.equal(internal.balanceSheet.isBalanced, true);
  assert.equal(internal.balanceSheet.totalAssetsIdr, 92_000_000);
  assert.equal(internal.balanceSheet.totalLiabilitiesIdr, 31_500_000);
  assert.equal(internal.balanceSheet.totalEquityIdr, 50_000_000);
  assert.equal(internal.balanceSheet.currentEarningsIdr, 10_500_000);
  assert.equal(internal.balanceSheet.totalLiabilitiesAndEquityIdr, 92_000_000);
  assert.equal(internal.balanceSheet.differenceIdr, 0);

  assert.ok(internal.glCrossCheck, "glCrossCheck should exist for INTERNAL");
  assert.equal(internal.glCrossCheck.glRevenueIdr, 42_000_000);
  assert.equal(internal.glCrossCheck.bookingRevenueIdr, 50_000_000);
  assert.equal(internal.glCrossCheck.revenueVarianceIdr, 8_000_000);
  assert.ok(
    internal.glCrossCheck.reconciliation.issues.some(
      (i) => i.code === "UNPOSTED_BOOKING_AR" && i.reference === "BK-2026-002"
    ),
    "Should flag BK-2026-002 missing AR journal"
  );

  const customer = buildManagementReportsBundle(buildStep3Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "CUSTOMER_FACING",
  });
  assert.equal(customer.trialBalance, null);
  assert.equal(customer.balanceSheet, null);
  assert.equal(customer.glCrossCheck, null);
});

test("Step 3: CSV, XLSX, and PDF exports work for trial-balance, balance-sheet, and gl-recon", async () => {
  const internal = buildManagementReportsBundle(buildStep3Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "INTERNAL",
  });

  for (const section of ["trial-balance", "balance-sheet", "gl-recon"] as const) {
    const table = extractExportSection(internal, section);
    assert.ok(table.headers.length >= 4, `${section} export headers present`);
    assert.ok(table.rows.length >= 1, `${section} export rows present`);

    const csv = buildManagementReportCsv(internal, section);
    assert.ok(csv.startsWith("\uFEFF"), `${section} CSV includes UTF-8 BOM`);
    assert.ok(csv.includes(table.headers[0]), `${section} CSV includes first header`);

    const xlsx = await buildManagementReportXlsxBuffer(internal, section);
    assert.ok(xlsx.byteLength > 1000, `${section} XLSX buffer non-empty`);

    const pdf = await buildManagementReportPdfBuffer(internal, section, "TAMIMA TEST");
    assert.ok(pdf.byteLength > 800, `${section} PDF buffer non-empty`);
  }

  // CUSTOMER_FACING redaction must prevent exporting internal-only sections
  const customer = buildManagementReportsBundle(buildStep3Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "CUSTOMER_FACING",
  });
  const fallback = extractExportSection(customer, "trial-balance");
  assert.equal(fallback.title, "Customer Booking Statement");
  assert.ok(!fallback.headers.includes("HPP (IDR)"));
});

test("Step 3: Financial domain registers new internal sections and UI exposes filters safely", () => {
  const financial = REPORT_DOMAINS.find((d) => d.key === "financial");
  assert.ok(financial, "financial domain exists");
  for (const key of ["trial-balance", "balance-sheet", "gl-recon"] as const) {
    assert.ok(financial.sections.includes(key), `financial domain includes ${key}`);
    assert.equal(getDomainForSection(key), "financial");
    const meta = MANAGEMENT_REPORT_SECTIONS.find((s) => s.key === key);
    assert.equal(meta?.internalOnly, true, `${key} must be internalOnly`);
  }

  const hubSrc = readFileSync(
    path.resolve(process.cwd(), "src/components/management-reports-hub.tsx"),
    "utf8"
  );
  assert.ok(hubSrc.includes('activeSection === "trial-balance"'), "Trial Balance view wired");
  assert.ok(hubSrc.includes('activeSection === "balance-sheet"'), "Balance Sheet view wired");
  assert.ok(hubSrc.includes('activeSection === "gl-recon"'), "Source vs GL Recon view wired");
  assert.ok(hubSrc.includes("bookingServiceFilter"), "Bookings service filter present");
  assert.ok(hubSrc.includes("bookingStatusFilter"), "Bookings status filter present");
  assert.ok(hubSrc.includes("reconSeverityFilter"), "Recon severity filter present");
  assert.ok(hubSrc.includes('navigateToSection("gl-recon")'), "GL verification strip links to gl-recon");
});
