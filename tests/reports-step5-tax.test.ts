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

function buildStep5Fixture(): ManagementReportSourceData {
  return {
    companyName: "TAMIMA TEST",
    companyLegalName: "PT. TAMIMA TEST WISATA",
    companyTaxNumber: "01.234.567.8-012.000",
    parties: [
      { id: 1, code: "C-1", name: "Al Hijrah Travel", kind: "client", country: "Indonesia", status: "Active", taxNumber: "02.111.222.3-011.000" },
      { id: 2, code: "C-2", name: "Walk-in Agent", kind: "client", country: "Indonesia", status: "Active", taxNumber: null },
      { id: 3, code: "V-1", name: "Haramain Rail", kind: "vendor", country: "Saudi Arabia", status: "Active", taxNumber: "310990011400003" },
      { id: 4, code: "V-2", name: "Local Shuttle", kind: "vendor", country: "Saudi Arabia", status: "Active", taxNumber: "   " },
    ],
    accounts: [],
    bookings: [],
    payments: [],
    journals: [],
    journalLines: [],
    hhrTickets: [
      {
        id: 1,
        ticketNumber: "HHR-1001",
        pnr: "PNRAA1",
        route: "JED -> MAK",
        departureDate: "2026-03-10",
        status: "ISSUED",
        fareCurrency: "SAR",
        fareAmount: "100.00",
        vatAmount: "15.00",
        totalAmount: "115.00",
      },
      {
        id: 2,
        ticketNumber: "HHR-1002",
        pnr: "PNRAA2",
        route: "JED -> MAK",
        departureDate: "2026-03-12",
        status: "ISSUED",
        fareCurrency: "SAR",
        fareAmount: "200.00",
        vatAmount: "30.00",
        totalAmount: "230.00",
      },
      {
        id: 3,
        ticketNumber: "HHR-1003",
        pnr: "PNRBB1",
        route: "MAK -> MED",
        departureDate: "2026-03-15",
        status: "CANCELLED",
        fareCurrency: "SAR",
        fareAmount: "150.00",
        vatAmount: "0.00",
        totalAmount: "150.00",
      },
      {
        id: 4,
        ticketNumber: "HHR-OLD",
        pnr: "PNROLD",
        route: "MED -> JED",
        departureDate: "2025-12-01",
        status: "ISSUED",
        fareCurrency: "SAR",
        fareAmount: "120.00",
        vatAmount: "18.00",
        totalAmount: "138.00",
      },
      {
        id: 5,
        ticketNumber: "HHR-USD",
        pnr: "PNRUSD",
        route: "JED -> MED",
        departureDate: "2026-03-20",
        status: "ISSUED",
        fareCurrency: "USD",
        fareAmount: "50.00",
        vatAmount: "7.50",
        totalAmount: "57.50",
      },
    ],
  };
}

test("Step 5: taxReport computes currency-separated HHR VAT and NPWP completeness strictly for INTERNAL", () => {
  const internal = buildManagementReportsBundle(buildStep5Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "INTERNAL",
  });

  assert.ok(internal.taxReport);
  assert.equal(internal.taxReport.companyTaxNumber, "01.234.567.8-012.000");

  // Date filter excludes 2025-12-01 ticket; keeps 3 SAR + 1 USD
  assert.equal(internal.taxReport.hhrVat.ticketsCount, 4);
  assert.equal(internal.taxReport.hhrVat.ticketsWithVatCount, 3);
  assert.equal(internal.taxReport.hhrVat.ticketsWithoutVatCount, 1);

  const sar = internal.taxReport.hhrVat.byCurrency.find((c) => c.currency === "SAR");
  const usd = internal.taxReport.hhrVat.byCurrency.find((c) => c.currency === "USD");
  assert.ok(sar && usd, "SAR and USD must remain separated, never summed together");
  assert.equal(sar.fareTotal, 450);
  assert.equal(sar.vatTotal, 45);
  assert.equal(sar.grossTotal, 495);
  assert.equal(usd.vatTotal, 7.5);

  // NPWP / Tax ID completeness treats whitespace-only as missing
  assert.equal(internal.taxReport.taxIdAudit.totalParties, 4);
  assert.equal(internal.taxReport.taxIdAudit.withTaxIdCount, 2);
  assert.equal(internal.taxReport.taxIdAudit.missingTaxIdCount, 2);
  assert.equal(internal.taxReport.taxIdAudit.completenessPct, 50);

  // Currency filter applies to HHR VAT
  const sarOnly = buildManagementReportsBundle(buildStep5Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "SAR",
    audience: "INTERNAL",
  });
  assert.equal(sarOnly.taxReport?.hhrVat.ticketsCount, 3);
  assert.equal(sarOnly.taxReport?.hhrVat.byCurrency.length, 1);

  // CUSTOMER_FACING redaction must strip taxReport completely
  const customer = buildManagementReportsBundle(buildStep5Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "CUSTOMER_FACING",
  });
  assert.equal(customer.taxReport, null);
});

test("Step 5: Tax Report exports (CSV, XLSX, PDF) work for hhr-vat and tax-id-audit and block CUSTOMER_FACING", async () => {
  const internal = buildManagementReportsBundle(buildStep5Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "INTERNAL",
  });

  for (const section of ["hhr-vat", "tax-id-audit"] as const) {
    const tbl = extractExportSection(internal, section);
    assert.ok(tbl.headers.length >= 6);
    assert.ok(tbl.rows.length >= 4);

    const csv = buildManagementReportCsv(internal, section);
    assert.ok(csv.startsWith("\uFEFF"));

    const xlsx = await buildManagementReportXlsxBuffer(internal, section);
    assert.ok(xlsx.byteLength > 1000);

    const pdf = await buildManagementReportPdfBuffer(internal, section, "TAMIMA TEST");
    assert.ok(pdf.byteLength > 800);
  }

  const customer = buildManagementReportsBundle(buildStep5Fixture(), {
    fromDate: "2026-01-01",
    toDate: "2026-12-31",
    currency: "ALL",
    audience: "CUSTOMER_FACING",
  });
  assert.equal(extractExportSection(customer, "hhr-vat").title, "Customer Booking Statement");
  assert.equal(extractExportSection(customer, "tax-id-audit").title, "Customer Booking Statement");
});

test("Step 5: Tax domain registers internal-only sections and omits fabricated Indonesian tax schedules", () => {
  const taxDomain = REPORT_DOMAINS.find((d) => d.key === "tax");
  assert.ok(taxDomain);
  assert.deepEqual(taxDomain.sections, ["hhr-vat", "tax-id-audit"]);
  assert.equal(taxDomain.internalOnly, true);

  for (const key of ["hhr-vat", "tax-id-audit"] as const) {
    assert.equal(getDomainForSection(key), "tax");
    assert.equal(MANAGEMENT_REPORT_SECTIONS.find((s) => s.key === key)?.internalOnly, true);
  }

  const hubSrc = readFileSync(
    path.resolve(process.cwd(), "src/components/management-reports-hub.tsx"),
    "utf8"
  );
  assert.ok(hubSrc.includes('activeSection === "hhr-vat"'));
  assert.ok(hubSrc.includes('activeSection === "tax-id-audit"'));
  assert.ok(hubSrc.includes("Indonesian PPN/PPh/e-Faktur schedules are intentionally omitted"));
  assert.ok(hubSrc.includes("taxIdPresenceFilter"));
  assert.ok(hubSrc.includes("hhrStatusFilter"));
});
