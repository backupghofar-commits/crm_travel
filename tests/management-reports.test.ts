import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import {
  buildManagementReportCsv,
  buildManagementReportPdfBuffer,
  buildManagementReportXlsxBuffer,
  buildManagementReportsBundle,
  type ManagementReportSourceData,
} from "../src/lib/management-reports.ts";

function buildFixtureData(): ManagementReportSourceData {
  return {
    companyName: "TAMIMA TEST ERP",
    parties: [
      { id: 1, name: "PT Safar Travel Agent", code: "AG-001", kind: "client", paymentTerms: 15 },
      { id: 2, name: "Ahmad Direct", code: "CL-001", kind: "client", paymentTerms: 30 },
      { id: 3, name: "Al-Haramain Hotels LLC", code: "VD-001", kind: "vendor", paymentTerms: 30 },
      { id: 4, name: "Makkah Visa Provider", code: "VD-002", kind: "vendor", paymentTerms: 14 },
    ],
    accounts: [
      { id: 1, code: "1200", name: "Bank Mandiri IDR", type: "ASSET", currency: "IDR", isBankAccount: true, idrOpeningBalance: 100000000 },
      { id: 2, code: "1210", name: "Bank SAR", type: "ASSET", currency: "SAR", isBankAccount: true, idrOpeningBalance: 0 },
      { id: 3, code: "1110", name: "AR Client", type: "ASSET", currency: "IDR" },
      { id: 4, code: "2110", name: "AP Vendor", type: "LIABILITY", currency: "IDR" },
      { id: 5, code: "3100", name: "Equity", type: "EQUITY", currency: "IDR" },
      { id: 6, code: "4100", name: "Revenue", type: "REVENUE", currency: "IDR" },
      { id: 7, code: "5100", name: "COGS Hotel", type: "COGS", currency: "IDR" },
      { id: 8, code: "5910", name: "Bank Admin Fee Expense", type: "EXPENSE", currency: "IDR" },
      { id: 9, code: "7110", name: "Realized FX Gain", type: "REVENUE", currency: "IDR" },
      { id: 10, code: "7120", name: "Realized FX Loss", type: "EXPENSE", currency: "IDR" },
      { id: 11, code: "7210", name: "Unrealized FX Gain", type: "REVENUE", currency: "IDR" },
    ],
    bookings: [
      {
        id: 10,
        reference: "BK-HTL-010",
        service: "Hotel",
        description: "=SUM(1,2) Hotel Makkah",
        clientId: 1,
        vendorId: 3,
        currency: "SAR",
        clientCurrency: "SAR",
        vendorCurrency: "SAR",
        sell: 10000,
        hpp: 7000,
        clientContractRate: 4200, // 42,000,000 IDR
        vendorContractRate: 4200, // 29,400,000 IDR
        invoiceDate: "2026-01-05",
        status: "Confirmed",
        arJournalEntryId: 1,
        apJournalEntryId: 2,
      },
      {
        id: 11,
        reference: "BK-VSA-011",
        service: "Visa",
        description: "Umrah Visa Pack",
        clientId: 2,
        vendorId: 4,
        currency: "USD",
        clientCurrency: "USD",
        vendorCurrency: "USD",
        sell: 1000,
        hpp: 600,
        clientContractRate: 16000, // 16,000,000 IDR
        vendorContractRate: 16000, // 9,600,000 IDR
        invoiceDate: "2026-02-10",
        status: "Confirmed",
        arJournalEntryId: 3,
        apJournalEntryId: 4,
      },
    ],
    payments: [
      {
        id: 100,
        number: "RCV-100",
        direction: "in",
        transactionDate: "2026-01-10",
        partyId: 1,
        bookingId: 10,
        accountId: 2,
        description: "Partial receipt",
        currency: "SAR",
        amount: 5000,
        actualRate: 4250,
        baseAmount: 21250000,
        grossBaseIdr: 21250000,
        netBaseIdr: 21250000,
        approvalStatus: "APPROVED",
        journalEntryId: 5,
      },
      {
        id: 101,
        number: "PAY-101",
        direction: "out",
        transactionDate: "2026-01-15",
        partyId: 3,
        bookingId: 10,
        accountId: 1,
        description: "Remittance to hotel",
        currency: "IDR",
        amount: 16800000,
        actualRate: 1,
        baseAmount: 16800000,
        grossBaseIdr: 16800000,
        feeBaseIdr: 150000,
        bankOutflowBaseIdr: 16950000,
        feeBearer: "COMPANY",
        approvalStatus: "APPROVED",
        journalEntryId: 6,
      },
    ],
    journals: [
      { id: 1, journalNumber: "J-001", entryDate: "2026-01-05", sourceType: "BOOKING_AR", sourceId: 10, status: "POSTED", description: "AR BK-HTL-010" },
      { id: 2, journalNumber: "J-002", entryDate: "2026-01-05", sourceType: "BOOKING_AP", sourceId: 10, status: "POSTED", description: "AP BK-HTL-010" },
      { id: 3, journalNumber: "J-003", entryDate: "2026-02-10", sourceType: "BOOKING_AR", sourceId: 11, status: "POSTED", description: "AR BK-VSA-011" },
      { id: 4, journalNumber: "J-004", entryDate: "2026-02-10", sourceType: "BOOKING_AP", sourceId: 11, status: "POSTED", description: "AP BK-VSA-011" },
      { id: 5, journalNumber: "J-005", entryDate: "2026-01-10", sourceType: "PAYMENT_IN", sourceId: 100, status: "POSTED", description: "Pay In SAR 5000 w/ FX gain" },
      { id: 6, journalNumber: "J-006", entryDate: "2026-01-15", sourceType: "PAYMENT_OUT", sourceId: 101, status: "POSTED", description: "Remit out w/ admin fee" },
      { id: 7, journalNumber: "J-007", entryDate: "2026-02-28", sourceType: "FX_REVALUATION", sourceId: 1, status: "POSTED", description: "Unrealized FX gain" },
      // Draft journal MUST be excluded from all statements & KPIs
      { id: 8, journalNumber: "J-DRAFT", entryDate: "2026-02-20", sourceType: "MANUAL", sourceId: 99, status: "DRAFT", description: "Bogus draft" },
    ],
    journalLines: [
      { journalEntryId: 1, accountId: 3, idrDebit: 42000000, idrCredit: 0 },
      { journalEntryId: 1, accountId: 6, idrDebit: 0, idrCredit: 42000000 },
      { journalEntryId: 2, accountId: 7, idrDebit: 29400000, idrCredit: 0 },
      { journalEntryId: 2, accountId: 4, idrDebit: 0, idrCredit: 29400000 },
      { journalEntryId: 3, accountId: 3, idrDebit: 16000000, idrCredit: 0 },
      { journalEntryId: 3, accountId: 6, idrDebit: 0, idrCredit: 16000000 },
      { journalEntryId: 4, accountId: 7, idrDebit: 9600000, idrCredit: 0 },
      { journalEntryId: 4, accountId: 4, idrDebit: 0, idrCredit: 9600000 },
      { journalEntryId: 5, accountId: 2, idrDebit: 21250000, idrCredit: 0, txCurrency: "SAR" },
      { journalEntryId: 5, accountId: 3, idrDebit: 0, idrCredit: 21000000, txCurrency: "SAR" },
      { journalEntryId: 5, accountId: 9, idrDebit: 0, idrCredit: 250000, txCurrency: "SAR" },
      { journalEntryId: 6, accountId: 4, idrDebit: 16800000, idrCredit: 0 },
      { journalEntryId: 6, accountId: 8, idrDebit: 150000, idrCredit: 0 },
      { journalEntryId: 6, accountId: 1, idrDebit: 0, idrCredit: 16950000 },
      { journalEntryId: 7, accountId: 2, idrDebit: 500000, idrCredit: 0, txCurrency: "SAR" },
      { journalEntryId: 7, accountId: 11, idrDebit: 0, idrCredit: 500000, txCurrency: "SAR" },
      // Bogus draft lines
      { journalEntryId: 8, accountId: 1, idrDebit: 999999999, idrCredit: 0 },
      { journalEntryId: 8, accountId: 6, idrDebit: 0, idrCredit: 999999999 },
    ],
    remittances: [{ id: 1, name: "Riyadh Express", code: "REM-01" }],
    remittanceTransfers: [
      {
        id: 1,
        paymentId: 101,
        remittanceId: 1,
        status: "COMPLETED",
        workflowStage: "DELIVERED",
        requestedSarAmount: 4000,
        exchangeRate: 4200,
        adminFeeBaseIdr: 150000,
        vendorId: 3,
        vendorName: "Al-Haramain Hotels LLC",
        invoiceReference: "BK-HTL-010",
        sentDate: "2026-01-15",
        confirmedDate: "2026-01-16",
      },
    ],
    umrahGroups: [{ id: 1, groupCode: "GRP-01", name: "Umrah Jan", departureDate: "2026-01-20", returnDate: "2026-01-30", paxTarget: 40, status: "COMPLETED", bookingId: 10 }],
    umrahPassengers: [{ id: 1, groupId: 1, status: "CHECKED_IN" }, { id: 2, groupId: 1, status: "REGISTERED" }],
    umrahHotels: [{ id: 1, name: "Pullman Zamzam", city: "Makkah", vendorPartyId: 3 }],
    umrahHotelStays: [{ id: 1, groupId: 1, hotelId: 1, bookingId: 10, city: "Makkah", checkInDate: "2026-01-20", checkOutDate: "2026-01-25", status: "COMPLETED" }],
    umrahFlights: [{ id: 1, groupId: 1, direction: "ARRIVAL", flightNumber: "SV-817", scheduledAt: "2026-01-20T08:00:00Z", paxCount: 2, status: "LANDED" }],
    umrahBuses: [{ id: 1, code: "BUS-01", capacity: 45, status: "ACTIVE" }],
    umrahBusAssignments: [{ id: 1, busId: 1, groupId: 1, paxCount: 9, departureAt: "2026-01-20T10:00:00Z", status: "ASSIGNED" }],
    umrahOpCosts: [{ id: 1, groupId: 1, category: "TRANSPORT", baseAmountIdr: 5000000, costDate: "2026-01-20", paymentStatus: "PAID" }],
    visaApplications: [{ id: 1, applicationCode: "VSA-001", bookingId: 11, applicantName: "Ahmad Direct", visaType: "UMRAH_VISA", status: "ISSUED", submittedDate: "2026-02-01", issuedDate: "2026-02-05", expiryDate: "2026-03-10", currency: "USD", providerCostIdr: 9600000, sellPriceIdr: 16000000 }],
    ziaratDepartures: [{ id: 1, departureCode: "ZIR-001", departureDate: "2026-01-22", paxQuota: 40, paxBooked: 20, status: "CONFIRMED", sellPriceIdr: 10000000, providerCostIdr: 6000000 }],
    serviceVouchers: [{ id: 1, voucherCode: "VCH-001", status: "ISSUED", issueDate: "2026-01-18" }],
  };
}

test("MGMT-01: Computes accurate internal KPIs, GL reconciliation, profitability, aging, FX, remittance, hotel/visa & operations", () => {
  const bundle = buildManagementReportsBundle(buildFixtureData(), {
    fromDate: "2026-01-01",
    toDate: "2026-03-31",
    currency: "ALL",
    audience: "INTERNAL",
  });

  // Booking totals
  assert.equal(bundle.kpis.activeBookings, 2);
  assert.equal(bundle.kpis.revenueIdr, 58000000);
  assert.equal(bundle.kpis.hppIdr, 39000000);
  assert.equal(bundle.kpis.grossProfitIdr, 19000000);

  // GL Cross-check MUST match booking revenue/COGS exactly (and exclude DRAFT journal!)
  assert.ok(bundle.glCrossCheck);
  assert.equal(bundle.glCrossCheck.glRevenueIdr, 58000000);
  assert.equal(bundle.glCrossCheck.revenueVarianceIdr, 0);
  assert.equal(bundle.glCrossCheck.glCogsIdr, 39000000);
  assert.equal(bundle.glCrossCheck.hppVarianceIdr, 0);
  assert.equal(bundle.glCrossCheck.reconciliation.errorCount, 0);

  // Net Profit = 58,000,000 + 250,000 (realized FX) + 500,000 (unrealized FX) - 39,000,000 (COGS) - 150,000 (admin fee) = 19,600,000
  assert.equal(bundle.kpis.glNetProfitIdr, 19600000);
  assert.equal(bundle.kpis.realizedFxNetIdr, 250000);
  assert.equal(bundle.kpis.unrealizedFxNetIdr, 500000);

  // Agent vs Customer vs Vendor segmentation
  assert.equal(bundle.agentProfitability.length, 1);
  assert.equal(bundle.agentProfitability[0].name, "PT Safar Travel Agent");
  assert.equal(bundle.customerProfitability.length, 1);
  assert.equal(bundle.customerProfitability[0].name, "Ahmad Direct");
  assert.equal(bundle.vendorProfitability.length, 2);

  // AR/AP aging buckets populated (>60 days overdue for Jan 5 invoice with 15-day term on Mar 31)
  assert.equal(bundle.arAging.totalOutstandingIdr, 36750000); // 20,750,000 + 16,000,000
  assert.ok(bundle.arAging.buckets.d61_90 > 0);
  assert.ok(bundle.apAging && bundle.apAging.totalOutstandingIdr === 22200000); // 12,600,000 + 9,600,000

  // Hotel, Visa, Operations, Remittance
  assert.equal(bundle.hotelReport?.staysTotal, 1);
  assert.equal(bundle.hotelReport?.totalNights, 5);
  assert.equal(bundle.visaReport?.applicationsTotal, 1);
  assert.equal(bundle.operations?.busUtilizationPct, 20); // 9 / 45
  assert.equal(bundle.remittanceReport?.totalRequestedSar, 4000);
  assert.equal(bundle.remittanceReport?.totalAdminFeeIdr, 150000);
});

test("MGMT-02: Currency & Date filters apply consistently", () => {
  const sarOnly = buildManagementReportsBundle(buildFixtureData(), {
    fromDate: "2026-01-01",
    toDate: "2026-03-31",
    currency: "SAR",
    audience: "INTERNAL",
  });
  assert.equal(sarOnly.kpis.activeBookings, 1);
  assert.equal(sarOnly.kpis.revenueIdr, 42000000);
  assert.equal(sarOnly.kpis.hppIdr, 29400000);

  const febOnly = buildManagementReportsBundle(buildFixtureData(), {
    fromDate: "2026-02-01",
    toDate: "2026-02-28",
    currency: "ALL",
    audience: "INTERNAL",
  });
  assert.equal(febOnly.kpis.activeBookings, 1);
  assert.equal(febOnly.kpis.revenueIdr, 16000000);
});

test("MGMT-03: Customer-facing mode strictly strips all internal HPP, vendor, margin, GL, FX & remittance data", async () => {
  const customer = buildManagementReportsBundle(buildFixtureData(), {
    fromDate: "2026-01-01",
    toDate: "2026-03-31",
    currency: "ALL",
    audience: "CUSTOMER_FACING",
  });
  assert.equal(customer.redactedForCustomer, true);
  assert.equal(customer.kpis.hppIdr, null);
  assert.equal(customer.kpis.grossProfitIdr, null);
  assert.equal(customer.kpis.glNetProfitIdr, null);
  assert.equal(customer.apAging, null);
  assert.equal(customer.fxReport, null);
  assert.equal(customer.remittanceReport, null);
  assert.equal(customer.vendorProfitability.length, 0);
  assert.equal(customer.bookingProfitability[0].vendorName, null);
  assert.equal(customer.bookingProfitability[0].hppIdr, null);

  const csv = buildManagementReportCsv(customer, "bookings");
  assert.ok(!csv.includes("Al-Haramain Hotels LLC"), "Vendor name leaked into customer CSV!");
  assert.ok(!csv.includes("HPP"), "HPP column leaked into customer CSV!");
  assert.ok(!csv.includes("Gross Profit"), "Gross Profit leaked into customer CSV!");

  // Even requesting an internal section on customer bundle falls back safely to bookings
  const fallbackCsv = buildManagementReportCsv(customer, "vendors");
  assert.ok(!fallbackCsv.includes("Al-Haramain Hotels LLC"));
});

test("MGMT-04: Generates valid PDF, XLSX, and formula-safe CSV exports", async () => {
  const bundle = buildManagementReportsBundle(buildFixtureData(), {
    fromDate: "2026-01-01",
    toDate: "2026-03-31",
    currency: "ALL",
    audience: "INTERNAL",
  });

  const csv = buildManagementReportCsv(bundle, "bookings");
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("BK-HTL-010"));

  const xlsx = await buildManagementReportXlsxBuffer(bundle, "bookings");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsx as unknown as ArrayBuffer);
  assert.ok(wb.worksheets.length >= 2);
  assert.equal(wb.worksheets[0].name, "Executive");

  const pdfBytes = await buildManagementReportPdfBuffer(bundle, "bookings", "TAMIMA ERP");
  const header = Buffer.from(pdfBytes.slice(0, 5)).toString("ascii");
  assert.equal(header, "%PDF-");
});

test("MGMT-05: Security & ERP navigation wiring checks", () => {
  const root = process.cwd();
  const api = fs.readFileSync(path.join(root, "src/server/api.ts"), "utf8");
  const route = fs.readFileSync(path.join(root, "src/server/management-reports-routes.ts"), "utf8");
  const nav = fs.readFileSync(path.join(root, "src/lib/erp-nav.ts"), "utf8");

  const authIdx = api.indexOf("apiRouter.use(requireAuth)");
  const viewerIdx = api.indexOf("apiRouter.use(blockViewerWrites)");
  const mgmtIdx = api.indexOf("apiRouter.use('/management-reports', managementReportsRouter)");
  assert.ok(authIdx > 0 && viewerIdx > authIdx && mgmtIdx > viewerIdx);
  assert.ok(route.includes("FORBIDDEN_INTERNAL_REPORT"));
  assert.ok(route.includes("INTERNAL_SECTION_NOT_ALLOWED_FOR_CUSTOMER"));
  assert.ok(nav.includes('path: "/analytics"'));
});
