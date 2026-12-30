import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ExcelJS from "exceljs";
import {
  computeStatementData,
  resolveDefaultLedgerSignatories,
  type BookingLike,
  type PartyLike,
  type PaymentLike,
  type StatementFilterState,
} from "../src/lib/statement-calc.ts";
import { buildStatementXlsxBuffer } from "../src/lib/accounting-exports.ts";
import { StatementPaper } from "../src/components/statement-template.tsx";

const CLIENT: PartyLike = {
  id: 101,
  name: "PT Berkah Umroh Tour",
  kind: "client",
  code: "AGT-101",
  status: "Active",
  email: "ops@berkah.id",
  phone: "+62811111111",
  address: "Jakarta",
  city: "Jakarta",
  country: "Indonesia",
  website: null,
  taxNumber: null,
  picName: "H. Ahmad Fauzi",
  picRole: "Direktur Operasional Agen",
  picPhone: null,
  picEmail: null,
  billingAddress: null,
  paymentTerms: 7,
  preferredCurrency: "SAR",
  bankName: null,
  bankAccountName: null,
  bankAccountNumber: null,
};

const VENDOR: PartyLike = {
  id: 202,
  name: "Al Haram Hotel Makkah",
  kind: "vendor",
  code: "VND-202",
  status: "Active",
  email: "ar@alharam.sa",
  phone: "+966500000000",
  address: "Makkah",
  city: "Makkah",
  country: "Saudi Arabia",
  website: null,
  taxNumber: null,
  picName: null,
  picRole: null,
  picPhone: null,
  picEmail: null,
  billingAddress: null,
  paymentTerms: 7,
  preferredCurrency: "SAR",
  bankName: "Al Rajhi Bank",
  bankAccountName: "Al Haram Hotel",
  bankAccountNumber: "SA001234567890",
};

const COMPANY_PROFILE = {
  companyName: "PT TAMIMA TRAVEL",
  signerName: "Ir. Budi Santoso",
  signerRole: "Direktur Utama",
  signatureData: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  stampData: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
};

const STAFF_USER = {
  displayName: "Siti Rahma",
  email: "siti@tamima.id",
  role: "finance",
};

const SAMPLE_BOOKING: BookingLike = {
  id: 5001,
  reference: "BK-26-SIGN01",
  service: "Hotel",
  description: "Hotel Makkah 4 Malam",
  clientId: CLIENT.id,
  vendorId: VENDOR.id,
  currency: "SAR",
  clientCurrency: "SAR",
  vendorCurrency: "SAR",
  sell: "10000",
  hpp: "8200",
  serviceDetails: null,
  invoiceDate: "2026-12-01",
  status: "Confirmed",
};

const SAMPLE_PAYMENTS: PaymentLike[] = [
  {
    id: 7001,
    number: "PIN-26-SIGN01",
    direction: "in",
    transactionDate: "2026-12-02",
    partyId: CLIENT.id,
    bookingId: SAMPLE_BOOKING.id,
    description: "DP Paket Hotel",
    currency: "SAR",
    amount: "4000",
    actualRate: "4500",
    baseAmount: "18000000",
    method: "Transfer Bank",
    accountId: 1,
    termin: 1,
    approvalStatus: "Approved",
    notes: null,
    attachmentName: null,
  },
  {
    id: 7002,
    number: "POUT-26-SIGN01",
    direction: "out",
    transactionDate: "2026-12-03",
    partyId: VENDOR.id,
    bookingId: SAMPLE_BOOKING.id,
    description: "Pelunasan Hotel Makkah",
    currency: "SAR",
    amount: "8200",
    actualRate: "4450",
    baseAmount: "36490000",
    method: "SWIFT",
    accountId: 1,
    termin: 1,
    approvalStatus: "Approved",
    notes: null,
    attachmentName: null,
  },
];

const BASE_FILTER: StatementFilterState = {
  tab: "Client",
  partyId: String(CLIENT.id),
  serviceKey: "ALL",
  bookingId: "all",
  paymentStatus: "ALL",
  datePreset: "ALL",
  dateFrom: "",
  dateTo: "",
  transactionKind: "ALL",
  showRunningBalance: true,
  showTenorInfo: true,
};

test("LEDGER-SIG-01: Auto-sync resolves Received by, Issued by, Approved by across all 4 report kinds", () => {
  const clientSig = resolveDefaultLedgerSignatories({
    tab: "Client",
    party: CLIENT,
    companyProfile: COMPANY_PROFILE,
    currentUser: STAFF_USER,
  });
  assert.equal(clientSig.receivedByName, "H. Ahmad Fauzi");
  assert.equal(clientSig.receivedByRole, "Direktur Operasional Agen");
  assert.equal(clientSig.issuedByName, "Siti Rahma");
  assert.equal(clientSig.issuedByRole, "Staff Keuangan");
  assert.equal(clientSig.approvedByName, "Ir. Budi Santoso");
  assert.equal(clientSig.approvedByRole, "Direktur Utama");
  assert.equal(clientSig.showSignature, true);
  assert.equal(clientSig.showStamp, true);

  // Vendor without picName falls back to party.name
  const vendorSig = resolveDefaultLedgerSignatories({
    tab: "Vendor",
    party: VENDOR,
    companyProfile: COMPANY_PROFILE,
    currentUser: { email: "ops@tamima.id", role: "staff" },
  });
  assert.equal(vendorSig.receivedByName, "Al Haram Hotel Makkah");
  assert.equal(vendorSig.receivedByRole, "Vendor / Partner");
  assert.equal(vendorSig.issuedByName, "ops");
  assert.equal(vendorSig.issuedByRole, "Staff Operasional");

  // Consolidated Internal & Profit & Loss
  const internalSig = resolveDefaultLedgerSignatories({
    tab: "Internal",
    party: null,
    companyProfile: COMPANY_PROFILE,
    currentUser: { displayName: "Admin Pusat", role: "admin" },
  });
  assert.equal(internalSig.receivedByName, "Management / Internal Audit");
  assert.equal(internalSig.issuedByRole, "Admin / Finance Manager");

  const pnlSig = resolveDefaultLedgerSignatories({
    tab: "Profit & Loss",
    party: null,
    companyProfile: COMPANY_PROFILE,
    currentUser: STAFF_USER,
  });
  assert.equal(pnlSig.receivedByName, "Management / Internal Audit");
  assert.equal(pnlSig.approvedByName, "Ir. Budi Santoso");
});

test("LEDGER-SIG-02: StatementPaper renders 3-column block and independently toggles Sign & Stamp", () => {
  const computed = computeStatementData({
    bookings: [SAMPLE_BOOKING],
    payments: SAMPLE_PAYMENTS,
    parties: [CLIENT, VENDOR],
    accounts: [{ id: 1, name: "Bank Mandiri SAR", currency: "SAR" }],
    filters: BASE_FILTER,
  });

  const bothOn = renderToStaticMarkup(
    React.createElement(StatementPaper, {
      filters: BASE_FILTER,
      entries: computed.entries,
      summary: computed.summary,
      party: CLIENT as never,
      companyProfile: COMPANY_PROFILE,
      signatories: {
        receivedByName: "H. Ahmad Fauzi",
        receivedByRole: "PIC Agent",
        issuedByName: "Siti Rahma",
        issuedByRole: "Staff Keuangan",
        approvedByName: "Ir. Budi Santoso",
        approvedByRole: "Direktur Utama",
        showSignature: true,
        showStamp: true,
      },
    })
  );
  assert.ok(bothOn.includes("Received by"));
  assert.ok(bothOn.includes("Issued by"));
  assert.ok(bothOn.includes("Approved by"));
  assert.ok(bothOn.includes("H. Ahmad Fauzi"));
  assert.ok(bothOn.includes("Siti Rahma"));
  assert.ok(bothOn.includes("Ir. Budi Santoso"));
  assert.ok(bothOn.includes('data-ledger-signature="true"'));
  assert.ok(bothOn.includes('data-ledger-stamp="true"'));

  const stampOnly = renderToStaticMarkup(
    React.createElement(StatementPaper, {
      filters: BASE_FILTER,
      entries: computed.entries,
      summary: computed.summary,
      party: CLIENT as never,
      companyProfile: COMPANY_PROFILE,
      signatories: {
        receivedByName: "H. Ahmad Fauzi",
        receivedByRole: "PIC Agent",
        issuedByName: "Siti Rahma",
        issuedByRole: "Staff Keuangan",
        approvedByName: "Ir. Budi Santoso",
        approvedByRole: "Direktur Utama",
        showSignature: false,
        showStamp: true,
      },
    })
  );
  assert.equal(stampOnly.includes('data-ledger-signature="true"'), false);
  assert.ok(stampOnly.includes('data-ledger-stamp="true"'));

  const signOnly = renderToStaticMarkup(
    React.createElement(StatementPaper, {
      filters: BASE_FILTER,
      entries: computed.entries,
      summary: computed.summary,
      party: CLIENT as never,
      companyProfile: COMPANY_PROFILE,
      signatories: {
        receivedByName: "H. Ahmad Fauzi",
        receivedByRole: "PIC Agent",
        issuedByName: "Siti Rahma",
        issuedByRole: "Staff Keuangan",
        approvedByName: "Ir. Budi Santoso",
        approvedByRole: "Direktur Utama",
        showSignature: true,
        showStamp: false,
      },
    })
  );
  assert.ok(signOnly.includes('data-ledger-signature="true"'));
  assert.equal(signOnly.includes('data-ledger-stamp="true"'), false);
});

test("LEDGER-SIG-03: Internal General Report aligns Booking Invoice with Client + Pay In & Out in XLSX", async () => {
  const internalFilters: StatementFilterState = {
    ...BASE_FILTER,
    tab: "Internal",
    partyId: "all",
  };
  const internalData = computeStatementData({
    bookings: [SAMPLE_BOOKING],
    payments: SAMPLE_PAYMENTS,
    parties: [CLIENT, VENDOR],
    accounts: [{ id: 1, name: "Bank Mandiri SAR", currency: "SAR" }],
    filters: internalFilters,
  });

  const bookingRow = internalData.entries.find((e) => e.type === "BOOKING");
  assert.ok(bookingRow);
  assert.equal(bookingRow.direction, "in");
  assert.equal(bookingRow.partyName, CLIENT.name);
  assert.equal(internalData.entries.filter((e) => e.type === "PAYMENT").length, 2);

  const xlsxBuf = await buildStatementXlsxBuffer({
    filters: internalFilters,
    entries: internalData.entries,
    summary: internalData.summary,
    companyName: COMPANY_PROFILE.companyName,
    signatories: resolveDefaultLedgerSignatories({
      tab: "Internal",
      party: null,
      companyProfile: COMPANY_PROFILE,
      currentUser: STAFF_USER,
    }),
    companyProfile: COMPANY_PROFILE,
  });

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const sheetText = JSON.stringify(ws.getSheetValues());

  assert.ok(sheetText.includes("LEDGER SUMMARY"));
  assert.ok(sheetText.includes("Bookings: 1"));
  assert.ok(sheetText.includes("Pay In: 1 | Pay Out: 1"));
  assert.ok(sheetText.includes("RECEIVED BY"));
  assert.ok(sheetText.includes("ISSUED BY"));
  assert.ok(sheetText.includes("APPROVED BY"));
  assert.ok(sheetText.includes("Siti Rahma"));
  assert.ok(sheetText.includes("Ir. Budi Santoso"));
  assert.ok(sheetText.includes("SIGN: APPLIED | STAMP: APPLIED"));
  assert.equal(wb.model.media.length >= 2, true);
});
