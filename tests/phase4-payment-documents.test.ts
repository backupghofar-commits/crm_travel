import "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ExcelJS from "exceljs";
import {
  buildInvoiceFromBooking,
  buildReceiptFromBookingOrPayment,
} from "../src/lib/invoice.ts";
import { computeStatementData } from "../src/lib/statement-calc.ts";
import { CashReceiptPaper, InvoicePaper } from "../src/components/document-templates.tsx";
import { StatementPaper } from "../src/components/statement-template.tsx";
import { FeeLedgerPanel } from "../src/components/fee-ledger-panel.tsx";
import {
  buildClientInvoiceXlsxBuffer,
  buildClientReceiptXlsxBuffer,
  buildFeeLedgerXlsxBuffer,
  buildStatementXlsxBuffer,
} from "../src/lib/accounting-exports.ts";
import { db } from "../src/db/index.ts";
import {
  bookings as bookingsTable,
  documents as documentsTable,
  feeLedger as feeLedgerTable,
  journalEntries as journalEntriesTable,
  journalLines as journalLinesTable,
  payments as paymentsTable,
} from "../src/db/schema.ts";
import { eq, inArray } from "drizzle-orm";

const SAMPLE_COMPANY = {
  companyName: "PT Tamima Globalindo",
  legalName: "PT Tamima Globalindo Travel",
  registrationNumber: "REG-9988",
  taxNumber: "01.234.567.8-001.000",
  address: "Jl. Sudirman Kav. 52",
  city: "Jakarta Selatan",
  country: "Indonesia",
  postalCode: "12190",
  email: "finance@tamima.example",
  phone: "+62 21 5550100",
  fax: "",
  website: "https://tamima.example",
  bankName: "Bank Mandiri",
  bankAccountName: "PT Tamima Globalindo",
  bankAccountNumber: "102000999888",
  iban: "",
  invoiceFooter: "Thank you for your business",
  termsText: "Payment due in 14 days",
  importantNotice: "Strictly confidential",
  productDetail: "Umrah & Hajj Hospitality",
  logoData: "",
  stampData: "",
  signatureData: "",
  signerName: "Direktur Keuangan",
  signerRole: "Finance Director",
};

const SAMPLE_CLIENT = {
  id: 301,
  kind: "client",
  code: "AGT-301",
  name: "Al-Munawwarah Travel",
  picName: "H. Ahmad",
  email: "ahmad@almunawwarah.example",
  phone: "+62811999888",
  city: "Bandung",
  address: "Jl. Asia Afrika No. 10",
  billingAddress: "Jl. Asia Afrika No. 10, Bandung",
  paymentTerms: 14,
};

const SAMPLE_VENDOR = {
  id: 302,
  kind: "vendor",
  code: "VND-302",
  name: "Al-Haramain Hospitality LLC",
  picName: "Tariq Al-Mansour",
  email: "ar@haramain.example",
  phone: "+96650111222",
  city: "Makkah",
  address: "King Abdulaziz Road",
  billingAddress: "King Abdulaziz Road, Makkah",
  paymentTerms: 7,
};

const SAMPLE_BOOKING = {
  id: 9501,
  reference: "BK-26-P4TEST",
  service: "Hotel",
  description: "Hotel Makkah 5 Nights Group",
  invoiceDate: "2026-12-01",
  currency: "SAR",
  clientCurrency: "SAR",
  vendorCurrency: "SAR",
  clientContractRate: "4600.000000",
  vendorContractRate: "4500.000000",
  sell: "1000.00",
  hpp: "800.00",
  status: "Confirmed",
  clientId: 301,
  vendorId: 302,
  serviceDetails: JSON.stringify({
    hotelName: "Hilton Suites Jabal Omar",
    hotelCity: "Makkah",
    hotelRoomItems: [{ roomType: "Quad", rooms: 1, nights: 5, sellRate: 200, costRate: 160 }],
    manualExchangeRate: 4600,
    vendorExchangeRate: 4500,
  }),
};

test("PHASE4-DOCS-01: Client Invoice & Receipt isolate fees strictly to contractually authorized Client charges", () => {
  const companyFee = {
    id: 1,
    feeNumber: "FEE-202612-COMP",
    bookingId: 9501,
    sourcePaymentId: 8002,
    feeBearer: "COMPANY",
    currency: "IDR",
    amount: "50000.0000",
    fxRate: "1.000000",
    idrAmount: "50000.00",
    evidenceRef: "SLIP-COMP-01",
    status: "POSTED",
  };
  const vendorFee = {
    id: 2,
    feeNumber: "FEE-202612-VEND",
    bookingId: 9501,
    sourcePaymentId: 8002,
    feeBearer: "VENDOR",
    currency: "SAR",
    amount: "15.0000",
    fxRate: "4500.000000",
    idrAmount: "67500.00",
    evidenceRef: "SWIFT-VND-02",
    status: "POSTED",
  };
  const clientAuthorizedFee = {
    id: 3,
    feeNumber: "FEE-202612-CLNT",
    bookingId: 9501,
    sourcePaymentId: null,
    feeBearer: "CLIENT",
    currency: "IDR",
    amount: "92000.0000",
    fxRate: "1.000000",
    idrAmount: "92000.00",
    evidenceRef: "SLIP-CLT-03",
    clientAuthRef: "ADDENDUM-CL-09",
    status: "POSTED",
    notes: "Contractual bank wire administration fee",
  };

  const payIn = {
    id: 8001,
    number: "PIN-26-P401",
    direction: "in" as const,
    transactionDate: "2026-12-02",
    partyId: 301,
    bookingId: 9501,
    description: "Pay In Termin 1",
    currency: "SAR",
    amount: "500.00",
    grossAmount: "500.0000",
    feeAmount: "0.0000",
    netAmount: "500.0000",
    actualRate: "4600.0000",
    baseAmount: "2300000.00",
    originCurrency: "SAR",
    originRate: "4600.0000",
    originAmount: "500.00",
    method: "Bank Transfer",
    accountId: 1,
    termin: 1,
    feeBearer: "NONE",
    approvalStatus: "APPROVED",
  };

  // Without Client-authorized fees, invoice adminFeeIdr & adminFeeAmount are 0 even if Company & Vendor fees exist
  const invWithoutClientFee = buildInvoiceFromBooking({
    booking: SAMPLE_BOOKING,
    payments: [payIn],
    client: SAMPLE_CLIENT as never,
    company: SAMPLE_COMPANY as never,
    feeLedger: [companyFee, vendorFee],
  });
  assert.equal(invWithoutClientFee.grossAmount, 1000);
  assert.equal(invWithoutClientFee.adminFeeIdr, 0);
  assert.equal(invWithoutClientFee.adminFeeAmount, 0);
  assert.equal(invWithoutClientFee.netAmount, 1000);
  assert.equal(invWithoutClientFee.authorizedClientFees?.length ?? 0, 0);

  // With Client-authorized fee (IDR 92,000 @ 4,600 = 20 SAR), Client Invoice & Receipt expose explicit Gross / Admin Fee / Net
  const invWithClientFee = buildInvoiceFromBooking({
    booking: SAMPLE_BOOKING,
    payments: [payIn],
    client: SAMPLE_CLIENT as never,
    company: SAMPLE_COMPANY as never,
    feeLedger: [companyFee, vendorFee, clientAuthorizedFee],
  });
  assert.equal(invWithClientFee.grossAmount, 1000);
  assert.equal(invWithClientFee.adminFeeIdr, 92000);
  assert.equal(invWithClientFee.adminFeeAmount, 20);
  assert.equal(invWithClientFee.netAmount, 1020);
  assert.equal(invWithClientFee.authorizedClientFees?.length, 1);
  assert.equal(invWithClientFee.authorizedClientFees?.[0].authorizationRef, "ADDENDUM-CL-09");
  // Item price must never be silently mutated
  assert.equal(invWithClientFee.lineItems[0].price, 200);

  const invoiceHtml = renderToStaticMarkup(
    React.createElement(InvoicePaper, { invoice: invWithClientFee, documentNumber: "INV-BK-26-P4TEST" })
  );
  assert.ok(invoiceHtml.includes("GROSS AMOUNT"));
  assert.ok(invoiceHtml.includes("ADMINISTRATIVE FEE"));
  assert.ok(invoiceHtml.includes("NET AMOUNT"));
  assert.ok(invoiceHtml.includes("ADDENDUM-CL-09"));
  assert.equal(invoiceHtml.includes("FEE-202612-COMP"), false);
  assert.equal(invoiceHtml.includes("FEE-202612-VEND"), false);

  const receipt = buildReceiptFromBookingOrPayment({
    booking: SAMPLE_BOOKING,
    payment: payIn,
    payments: [payIn],
    party: SAMPLE_CLIENT as never,
    company: SAMPLE_COMPANY as never,
    feeLedger: [companyFee, vendorFee, clientAuthorizedFee],
  });
  assert.equal(receipt.grossAmount, 500);
  assert.equal(receipt.adminFeeIdrAmount, 92000);
  assert.equal(receipt.authorizedClientFees?.length, 1);
  assert.equal(receipt.netAmount, 520);

  const receiptHtml = renderToStaticMarkup(
    React.createElement(CashReceiptPaper, { receipt, documentNumber: receipt.receiptNumber })
  );
  assert.ok(receiptHtml.includes("GROSS AMOUNT"));
  assert.ok(receiptHtml.includes("ADMINISTRATIVE FEE"));
  assert.ok(receiptHtml.includes("NET AMOUNT"));
  assert.ok(receiptHtml.includes("ADDENDUM-CL-09"));
  assert.equal(receiptHtml.includes("SLIP-COMP-01"), false);
});

test("PHASE4-STATEMENTS-01: Vendor statement hides Company fees/COA/Client rates while Internal ledger shows all bearers & journals", () => {
  const payOutVendorFee = {
    id: 8002,
    number: "POUT-26-VEND1",
    direction: "out" as const,
    transactionDate: "2026-12-03",
    partyId: 302,
    bookingId: 9501,
    description: "Settlement Termin 1",
    currency: "SAR",
    amount: "400.00",
    grossAmount: "400.0000",
    feeAmount: "15.0000",
    netAmount: "385.0000",
    actualRate: "4500.0000",
    baseAmount: "1800000.00",
    originCurrency: "SAR",
    originRate: "4500.0000",
    originAmount: "400.00",
    method: "Bank Transfer",
    accountId: 1,
    termin: 1,
    adminFee: "15.00",
    adminFeeCurrency: "SAR",
    adminFeeRate: "4500.0000",
    adminFeeBaseAmount: "67500.00",
    adminFeeAllocationAccountId: 5910,
    feeBearer: "VENDOR",
    vendorSettlementModel: "WITHHELD_NET_WIRE",
    journalEntryId: 501,
    approvalStatus: "APPROVED",
    notes: "[ADM_NOTE:Potongan bank koresponden Saudi]",
    attachmentName: "SWIFT-MT103-8002.pdf",
  };
  const payOutCompanyFee = {
    id: 8003,
    number: "POUT-26-COMP1",
    direction: "out" as const,
    transactionDate: "2026-12-04",
    partyId: 302,
    bookingId: 9501,
    description: "Settlement Termin 2",
    currency: "SAR",
    amount: "400.00",
    grossAmount: "400.0000",
    feeAmount: "50000.0000",
    netAmount: "400.0000",
    actualRate: "4550.0000",
    baseAmount: "1820000.00",
    originCurrency: "SAR",
    originRate: "4550.0000",
    originAmount: "400.00",
    method: "Bank Transfer",
    accountId: 1,
    termin: 2,
    adminFee: "50000.00",
    adminFeeCurrency: "IDR",
    adminFeeRate: "1.0000",
    adminFeeBaseAmount: "50000.00",
    adminFeeAllocationAccountId: 5910,
    feeBearer: "COMPANY",
    vendorSettlementModel: "GROSS_WIRE",
    journalEntryId: 502,
    approvalStatus: "APPROVED",
    notes: "[ADM_NOTE:Biaya admin lokal Mandiri]",
    attachmentName: "MANDIRI-COMP-8003.pdf",
  };

  const feeEntries = [
    {
      id: 11,
      feeNumber: "FEE-VEND-01",
      sourcePaymentId: 8002,
      bookingId: 9501,
      feeCategory: "INTERMEDIARY",
      feeBearer: "VENDOR",
      currency: "SAR",
      amount: "15.0000",
      fxRate: "4500.000000",
      idrAmount: "67500.00",
      allocationAccountId: 5910,
      evidenceRef: "REF-MT103-VEND",
      journalEntryId: 501,
      status: "POSTED",
    },
    {
      id: 12,
      feeNumber: "FEE-COMP-02",
      sourcePaymentId: 8003,
      bookingId: 9501,
      feeCategory: "BANK_WIRE",
      feeBearer: "COMPANY",
      currency: "IDR",
      amount: "50000.0000",
      fxRate: "1.000000",
      idrAmount: "50000.00",
      allocationAccountId: 5910,
      evidenceRef: "REF-MANDIRI-COMP",
      journalEntryId: 502,
      status: "POSTED",
    },
  ];
  const journals = [
    { id: 501, journalNumber: "JRN-202612-VEND1", entryDate: "2026-12-03", status: "POSTED" },
    { id: 502, journalNumber: "JRN-202612-COMP2", entryDate: "2026-12-04", status: "POSTED" },
  ];
  const coaAccounts = [
    { id: 1, name: "Bank Mandiri IDR", code: "1101", type: "ASSET", currency: "IDR", openingBalance: "0" },
    { id: 5910, name: "Bank Administration Fee", code: "5910", type: "EXPENSE", currency: "IDR", openingBalance: "0" },
  ];

  const vendorFilters = {
    tab: "Vendor" as const,
    partyId: "302",
    serviceKey: "ALL",
    bookingId: "9501",
    paymentStatus: "ALL" as const,
    datePreset: "ALL" as const,
    dateFrom: "",
    dateTo: "",
    transactionKind: "ALL" as const,
  };

  const vendorStmt = computeStatementData({
    bookings: [SAMPLE_BOOKING],
    payments: [payOutVendorFee, payOutCompanyFee],
    parties: [SAMPLE_CLIENT as never, SAMPLE_VENDOR as never],
    accounts: coaAccounts,
    feeLedger: feeEntries,
    journalEntries: journals,
    filters: vendorFilters,
  });

  const rowWithVendorFee = vendorStmt.entries.find((e) => e.documentNumber === "POUT-26-VEND1");
  const rowWithCompanyFee = vendorStmt.entries.find((e) => e.documentNumber === "POUT-26-COMP1");
  assert.ok(rowWithVendorFee && rowWithCompanyFee);
  assert.equal(rowWithVendorFee.grossAmount, 400);
  assert.equal(rowWithVendorFee.adminFee, 15);
  assert.equal(rowWithVendorFee.netAmount, 385);
  assert.equal(rowWithVendorFee.transferRef, "REF-MT103-VEND");
  assert.equal(rowWithVendorFee.journalNumber, undefined);
  // Company-borne fee MUST show 0 deduction on Vendor statement
  assert.equal(rowWithCompanyFee.grossAmount, 400);
  assert.equal(rowWithCompanyFee.adminFee, 0);
  assert.equal(rowWithCompanyFee.netAmount, 400);

  const vendorHtml = renderToStaticMarkup(
    React.createElement(StatementPaper, {
      filters: vendorFilters,
      entries: vendorStmt.entries,
      summary: vendorStmt.summary,
      party: SAMPLE_VENDOR as never,
      companyProfile: SAMPLE_COMPANY as never,
    })
  );
  assert.ok(vendorHtml.includes("Gross Settlement"));
  assert.ok(vendorHtml.includes("Net Receipt"));
  assert.ok(vendorHtml.includes("REF-MT103-VEND"));
  assert.equal(vendorHtml.includes("Al-Munawwarah"), false); // Client hidden
  assert.equal(vendorHtml.includes("5910"), false); // COA hidden
  assert.equal(vendorHtml.includes("JRN-202612-VEND1"), false); // Internal JRN hidden
  assert.equal(vendorHtml.includes("REF-MANDIRI-COMP"), false); // Company fee evidence hidden

  const internalFilters = {
    tab: "Internal" as const,
    partyId: "all",
    serviceKey: "ALL",
    bookingId: "9501",
    paymentStatus: "ALL" as const,
    datePreset: "ALL" as const,
    dateFrom: "",
    dateTo: "",
    transactionKind: "ALL" as const,
  };

  const internalStmt = computeStatementData({
    bookings: [SAMPLE_BOOKING],
    payments: [payOutVendorFee, payOutCompanyFee],
    parties: [SAMPLE_CLIENT as never, SAMPLE_VENDOR as never],
    accounts: coaAccounts,
    feeLedger: feeEntries,
    journalEntries: journals,
    filters: internalFilters,
  });
  const intCompRow = internalStmt.entries.find((e) => e.documentNumber === "POUT-26-COMP1");
  assert.ok(intCompRow);
  assert.equal(intCompRow.journalNumber, "JRN-202612-COMP2");
  assert.equal(intCompRow.feeBearer, "COMPANY");
  assert.equal(intCompRow.coaClassification, "5910 · Bank Administration Fee");

  const internalHtml = renderToStaticMarkup(
    React.createElement(StatementPaper, {
      filters: internalFilters,
      entries: internalStmt.entries,
      summary: internalStmt.summary,
      companyProfile: SAMPLE_COMPANY as never,
    })
  );
  assert.ok(internalHtml.includes("JRN-202612-VEND1"));
  assert.ok(internalHtml.includes("JRN-202612-COMP2"));
  assert.ok(internalHtml.includes("5910"));
  assert.ok(internalHtml.includes("REF-MANDIRI-COMP"));

  // Fee Ledger UI component renders cleanly on SSR
  const feePanelHtml = renderToStaticMarkup(
    React.createElement(FeeLedgerPanel, {
      bookings: [SAMPLE_BOOKING],
      companyName: SAMPLE_COMPANY.companyName,
      onRefreshWorkspace: async () => {},
    })
  );
  assert.ok(feePanelHtml.includes("Administrative Fee Ledger"));
  assert.ok(feePanelHtml.includes("Otorisasi Biaya Admin Client"));
});

test("PHASE4-XLSX-01: Real binary ExcelJS export builders produce readable multi-sheet .xlsx buffers", async () => {
  const clientFeeRow = {
    id: 3,
    feeNumber: "FEE-CL-XLSX",
    bookingId: 9501,
    feeBearer: "CLIENT",
    currency: "IDR",
    amount: "92000.0000",
    fxRate: "1.000000",
    idrAmount: "92000.00",
    evidenceRef: "SLIP-XLSX-01",
    clientAuthRef: "AUTH-XLSX-01",
    status: "POSTED",
  };
  const inv = buildInvoiceFromBooking({
    booking: SAMPLE_BOOKING,
    payments: [],
    client: SAMPLE_CLIENT as never,
    company: SAMPLE_COMPANY as never,
    feeLedger: [clientFeeRow],
  });
  const receipt = buildReceiptFromBookingOrPayment({
    booking: SAMPLE_BOOKING,
    payment: null,
    payments: [],
    party: SAMPLE_CLIENT as never,
    company: SAMPLE_COMPANY as never,
    amount: 500,
    feeLedger: [clientFeeRow],
  });
  const stmtFilters = {
    tab: "Vendor" as const,
    partyId: "302",
    serviceKey: "ALL",
    bookingId: "9501",
    paymentStatus: "ALL" as const,
    datePreset: "ALL" as const,
    dateFrom: "",
    dateTo: "",
    transactionKind: "ALL" as const,
  };
  const stmt = computeStatementData({
    bookings: [SAMPLE_BOOKING],
    payments: [],
    parties: [SAMPLE_CLIENT as never, SAMPLE_VENDOR as never],
    accounts: [],
    filters: stmtFilters,
  });

  const [invBuf, rcBuf, stmtBuf, clientStmtBuf, internalStmtBuf, ledgerBuf] = await Promise.all([
    buildClientInvoiceXlsxBuffer(inv, "INV-BK-26-P4TEST"),
    buildClientReceiptXlsxBuffer(receipt),
    buildStatementXlsxBuffer({
      filters: stmtFilters,
      entries: [
        ...stmt.entries,
        {
          id: "pay-vend-1",
          type: "PAYMENT",
          direction: "out",
          date: "2026-12-03",
          documentNumber: "POUT-VEND-1",
          bookingId: 9501,
          bookingRef: "BK-26-P4TEST",
          service: "Hotel",
          partyId: SAMPLE_VENDOR.id,
          partyName: SAMPLE_VENDOR.name,
          description: "Vendor Settlement With Fee",
          debitAmount: 0,
          creditAmount: 400,
          grossAmount: 400,
          adminFee: 15,
          netAmount: 385,
          feeBearer: "VENDOR",
          currency: "SAR",
          actualRate: 4500,
          baseAmountIdr: 1732500,
          transferRef: "SWIFT-VEND-1",
          runningBalance: 400,
          status: "SETTLED",
        },
        {
          id: "pay-comp-1",
          type: "PAYMENT",
          direction: "out",
          date: "2026-12-04",
          documentNumber: "POUT-COMP-1",
          bookingId: 9501,
          bookingRef: "BK-26-P4TEST",
          service: "Hotel",
          partyId: SAMPLE_VENDOR.id,
          partyName: SAMPLE_VENDOR.name,
          description: "Vendor Settlement Company Fee",
          debitAmount: 0,
          creditAmount: 400,
          grossAmount: 400,
          adminFee: 25,
          netAmount: 375, // Intentionally poisoned to verify XLSX ignores non-vendor fee
          feeBearer: "COMPANY",
          currency: "SAR",
          actualRate: 4500,
          baseAmountIdr: 1800000,
          transferRef: "SWIFT-COMP-1",
          runningBalance: 0,
          status: "SETTLED",
        },
      ],
      summary: stmt.summary,
      partyName: SAMPLE_VENDOR.name,
    }),
    buildStatementXlsxBuffer({
      filters: { ...stmtFilters, tab: "Client" as const, partyId: "301" },
      entries: [
        {
          id: "pay-cli-comp",
          type: "PAYMENT",
          direction: "in",
          date: "2026-12-02",
          documentNumber: "PIN-CLI-1",
          bookingId: 9501,
          bookingRef: "BK-26-P4TEST",
          service: "Hotel",
          partyId: SAMPLE_CLIENT.id,
          partyName: SAMPLE_CLIENT.name,
          description: "Incoming Payment",
          debitAmount: 0,
          creditAmount: 500,
          grossAmount: 500,
          adminFee: 10,
          netAmount: 490,
          feeBearer: "COMPANY",
          coaClassification: "5910 · Bank Administration Fee",
          journalNumber: "JRN-SECRET-01",
          evidenceRef: "INTERNAL-SLIP-01",
          currency: "SAR",
          actualRate: 4600,
          runningBalance: 500,
          status: "POSTED",
        },
        {
          id: "pay-cli-auth",
          type: "PAYMENT",
          direction: "in",
          date: "2026-12-03",
          documentNumber: "PIN-CLI-2",
          bookingId: 9501,
          bookingRef: "BK-26-P4TEST",
          service: "Hotel",
          partyId: SAMPLE_CLIENT.id,
          partyName: SAMPLE_CLIENT.name,
          description: "Authorized Client Fee",
          debitAmount: 0,
          creditAmount: 200,
          grossAmount: 200,
          adminFee: 20,
          netAmount: 220,
          feeBearer: "CLIENT",
          currency: "SAR",
          actualRate: 4600,
          runningBalance: 300,
          status: "POSTED",
        },
      ],
      summary: stmt.summary,
      partyName: SAMPLE_CLIENT.name,
    }),
    buildStatementXlsxBuffer({
      filters: { ...stmtFilters, tab: "Internal" as const, partyId: "all" },
      entries: [
        {
          id: "pay-int-1",
          type: "PAYMENT",
          direction: "out",
          date: "2026-12-04",
          documentNumber: "POUT-INT-1",
          bookingId: 9501,
          bookingRef: "BK-26-P4TEST",
          service: "Hotel",
          partyId: SAMPLE_VENDOR.id,
          partyName: SAMPLE_VENDOR.name,
          description: "Internal Audit Row",
          debitAmount: 0,
          creditAmount: 400,
          grossAmount: 400,
          adminFee: 50000,
          netAmount: 400,
          feeBearer: "COMPANY",
          coaClassification: "5920 · Remittance Administration Fee",
          journalNumber: "JRN-202612-INT",
          evidenceRef: "EV-INT-01",
          currency: "IDR",
          actualRate: 1,
          runningBalance: 0,
          status: "POSTED",
        },
      ],
      summary: stmt.summary,
    }),
    buildFeeLedgerXlsxBuffer([
      {
        id: 1,
        feeNumber: "FEE-COMP-01",
        transactionDate: "2026-12-03",
        bookingReference: "BK-26-P4TEST",
        paymentNumber: "POUT-26-COMP1",
        direction: "out",
        feeBearer: "COMPANY",
        feeCategory: "BANK_WIRE",
        settlementModel: "GROSS_WIRE",
        currency: "IDR",
        grossAmount: 1800000,
        feeAmount: 50000,
        netAmount: 1800000,
        fxRate: 1,
        idrAmount: 50000,
        coaCode: "5910",
        coaName: "Bank Administration Fee",
        journalNumber: "JRN-202612-01",
        evidenceRef: "REF-COMP",
        clientAuthRef: "",
        status: "POSTED",
        notes: "Internal wire cost",
      },
      {
        id: 2,
        feeNumber: "FEE-REM-02",
        transactionDate: "2026-12-04",
        bookingReference: "BK-26-P4TEST",
        paymentNumber: "POUT-26-REM2",
        direction: "out",
        feeBearer: "COMPANY",
        feeCategory: "REMITTANCE",
        settlementModel: "GROSS_WIRE",
        currency: "IDR",
        grossAmount: 2000000,
        feeAmount: 75000,
        netAmount: 2000000,
        fxRate: 1,
        idrAmount: 75000,
        coaCode: "5920",
        coaName: "Remittance Administration Fee",
        journalNumber: "JRN-202612-02",
        evidenceRef: "REF-REM",
        clientAuthRef: "",
        status: "POSTED",
        notes: "Remittance fee",
      },
      {
        id: 3,
        feeNumber: "FEE-VEND-03",
        transactionDate: "2026-12-05",
        bookingReference: "BK-26-P4TEST",
        paymentNumber: "POUT-26-VEND3",
        direction: "out",
        feeBearer: "VENDOR",
        feeCategory: "INTERMEDIARY",
        settlementModel: "WITHHELD_NET_WIRE",
        currency: "SAR",
        grossAmount: 400,
        feeAmount: 15,
        netAmount: 385,
        fxRate: 4500,
        idrAmount: 67500,
        coaCode: "4310",
        coaName: "Admin Fee Recovery",
        journalNumber: "JRN-202612-03",
        evidenceRef: "REF-VEND",
        clientAuthRef: "",
        status: "POSTED",
        notes: "Vendor deducted",
      },
      {
        id: 4,
        feeNumber: "FEE-CLI-04",
        transactionDate: "2026-12-06",
        bookingReference: "BK-26-P4TEST",
        paymentNumber: "INV-26-CLI4",
        direction: "in",
        feeBearer: "CLIENT",
        feeCategory: "BANK_WIRE",
        settlementModel: "CLIENT_AUTHORIZED",
        currency: "IDR",
        grossAmount: 92000,
        feeAmount: 92000,
        netAmount: 92000,
        fxRate: 1,
        idrAmount: 92000,
        coaCode: "4310",
        coaName: "Admin Fee Recovery",
        journalNumber: "JRN-202612-04",
        evidenceRef: "REF-CLI",
        clientAuthRef: "AUTH-04",
        status: "POSTED",
        notes: "Authorized client fee",
      },
    ]),
  ]);

  for (const buf of [invBuf, rcBuf, stmtBuf, clientStmtBuf, internalStmtBuf, ledgerBuf]) {
    assert.ok(buf.length > 500);
    assert.equal(buf.subarray(0, 2).toString("utf8"), "PK"); // Valid ZIP / OOXML .xlsx signature
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    assert.ok(wb.worksheets.length >= 1);
  }

  // Assert Vendor Settlement XLSX hides company-borne fees
  const vendorWb = new ExcelJS.Workbook();
  await vendorWb.xlsx.load(stmtBuf as unknown as ArrayBuffer);
  const vendorWs = vendorWb.worksheets[0];
  let foundVend = false;
  let foundComp = false;
  vendorWs.eachRow((row) => {
    const docRef = String(row.getCell(3).value ?? "");
    if (docRef === "POUT-VEND-1") {
      foundVend = true;
      assert.equal(Number(row.getCell(7).value), 400);
      assert.equal(Number(row.getCell(8).value), 15);
      assert.equal(Number(row.getCell(9).value), 385);
    }
    if (docRef === "POUT-COMP-1") {
      foundComp = true;
      assert.equal(Number(row.getCell(7).value), 400);
      assert.equal(Number(row.getCell(8).value), 0);
      assert.equal(Number(row.getCell(9).value), 400);
    }
  });
  assert.ok(foundVend && foundComp);

  // Assert Client Statement XLSX excludes internal COA/journal/evidence columns and non-client fees
  const clientWb = new ExcelJS.Workbook();
  await clientWb.xlsx.load(clientStmtBuf as unknown as ArrayBuffer);
  const clientWs = clientWb.worksheets[0];
  const clientHeaders = (clientWs.getRow(4).values as unknown[]).map((v) => String(v ?? ""));
  assert.ok(clientHeaders.includes("GROSS AMOUNT"));
  assert.ok(clientHeaders.includes("ADMINISTRATIVE FEE"));
  assert.ok(clientHeaders.includes("NET AMOUNT"));
  assert.equal(clientHeaders.includes("COA CLASSIFICATION"), false);
  assert.equal(clientHeaders.includes("JOURNAL REF"), false);
  assert.equal(clientHeaders.includes("EVIDENCE REF"), false);
  assert.equal(clientHeaders.includes("FEE BEARER"), false);
  clientWs.eachRow((row) => {
    const docRef = String(row.getCell(3).value ?? "");
    if (docRef === "PIN-CLI-1") {
      assert.equal(Number(row.getCell(8).value), 0); // Company fee hidden
      assert.equal(Number(row.getCell(9).value), 500);
    }
    if (docRef === "PIN-CLI-2") {
      assert.equal(Number(row.getCell(8).value), 20); // Authorized client fee kept
      assert.equal(Number(row.getCell(9).value), 220);
    }
  });

  // Assert Internal Statement XLSX retains COA, journal, and evidence
  const internalWb = new ExcelJS.Workbook();
  await internalWb.xlsx.load(internalStmtBuf as unknown as ArrayBuffer);
  const internalText = JSON.stringify(internalWb.worksheets[0].getSheetValues());
  assert.ok(internalText.includes("5920 · Remittance Administration Fee"));
  assert.ok(internalText.includes("JRN-202612-INT"));
  assert.ok(internalText.includes("EV-INT-01"));

  // Assert Fee Ledger XLSX includes 5910/5920/Vendor/Client summary breakdown
  const ledgerWb = new ExcelJS.Workbook();
  await ledgerWb.xlsx.load(ledgerBuf as unknown as ArrayBuffer);
  const ledgerText = JSON.stringify(ledgerWb.worksheets[0].getSheetValues());
  assert.ok(ledgerText.includes("Company Bank Fee (COA 5910)"));
  assert.ok(ledgerText.includes("Company Remittance Fee (COA 5920)"));
  assert.ok(ledgerText.includes("Vendor Deducted (Settlement)"));
  assert.ok(ledgerText.includes("Client Authorized (COA 4310)"));
  assert.ok(ledgerText.includes("284500"));
});

test("PHASE4-DESC-01: Non-internal payment report descriptions are concise and strip HPP, vendor, and profit/loss", async () => {
  const secretBooking = {
    ...SAMPLE_BOOKING,
    id: 9601,
    reference: "BK-26-CONF",
    service: "Hotel",
    description:
      "Hotel Al-Aqsa | HPP SAR 4.000 | Profit/Loss +SAR 1.200 (Margin 23%) | Vendor Al-Haramain Rahasia | Periode 12-16 Des 2026 | Catatan panjang operasional internal yang tidak boleh tampil di dokumen eksternal",
  };
  const secretPayIn = {
    id: 9611,
    number: "PIN-26-CONF",
    direction: "in" as const,
    transactionDate: "2026-12-03",
    partyId: SAMPLE_CLIENT.id,
    bookingId: 9601,
    description:
      "DP 50% | Vendor Al-Haramain Rahasia | HPP 4000 | Laba Rugi +1200 | Margin 23%",
    currency: "SAR",
    amount: "500.00",
    actualRate: "4600.0000",
    baseAmount: "2300000.00",
    originCurrency: "SAR",
    originRate: "4600.0000",
    originAmount: "500.00",
    method: "Bank Transfer",
    accountId: 1,
    adminFee: "0.00",
    adminFeeCurrency: "IDR",
    adminFeeRate: "1.0000",
    adminFeeBaseAmount: "0.00",
    termin: 1,
    approvalStatus: "APPROVED",
    notes: "",
    attachmentName: null,
  };
  const secretPayOut = {
    id: 9612,
    number: "POUT-26-CONF",
    direction: "out" as const,
    transactionDate: "2026-12-04",
    partyId: SAMPLE_VENDOR.id,
    bookingId: 9601,
    description:
      "Pembayaran Vendor Al-Haramain Rahasia untuk HPP SAR 4.000 dan estimasi Profit/Loss perusahaan",
    currency: "SAR",
    amount: "400.00",
    actualRate: "4500.0000",
    baseAmount: "1800000.00",
    originCurrency: "SAR",
    originRate: "4500.0000",
    originAmount: "400.00",
    grossAmount: "400.00",
    feeAmount: "15.00",
    netAmount: "385.00",
    feeBearer: "VENDOR",
    method: "Remittance",
    accountId: 1,
    adminFee: "15.00",
    adminFeeCurrency: "SAR",
    adminFeeRate: "4500.0000",
    adminFeeBaseAmount: "67500.00",
    termin: 1,
    approvalStatus: "APPROVED",
    notes: "",
    attachmentName: null,
  };
  const secretBookingWithLongDesc = {
    ...SAMPLE_BOOKING,
    id: 9602,
    reference: "BK-26-LONG",
    service: "LA",
    description:
      "Paket Umrah Eksekutif Bintang Lima Musim Ramadan Gelombang Pertama Dengan Layanan Tambahan Transportasi VIP Dan Handling Bandara",
  };
  const secretVendorParty = { ...SAMPLE_VENDOR, name: "Al-Haramain Rahasia" };

  const baseFilters = {
    partyId: "all",
    serviceKey: "ALL",
    bookingId: "all",
    paymentStatus: "ALL" as const,
    datePreset: "ALL" as const,
    dateFrom: "",
    dateTo: "",
    transactionKind: "ALL" as const,
  };

  // 1. Client statement: concise & zero HPP/vendor/profit/loss leakage
  const clientFilters = { ...baseFilters, tab: "Client" as const, partyId: String(SAMPLE_CLIENT.id) };
  const clientStmt = computeStatementData({
    bookings: [secretBooking, secretBookingWithLongDesc],
    payments: [secretPayIn],
    parties: [SAMPLE_CLIENT as never, secretVendorParty as never],
    accounts: [],
    filters: clientFilters,
  });
  const clientHtml = renderToStaticMarkup(
    React.createElement(StatementPaper, {
      filters: clientFilters,
      entries: clientStmt.entries,
      summary: clientStmt.summary,
      party: SAMPLE_CLIENT as never,
      companyProfile: SAMPLE_COMPANY as never,
    })
  );
  const clientBkRow = clientStmt.entries.find((e) => e.bookingRef === "BK-26-CONF" && e.type === "BOOKING");
  const clientLongRow = clientStmt.entries.find((e) => e.bookingRef === "BK-26-LONG" && e.type === "BOOKING");
  const clientPayRow = clientStmt.entries.find((e) => e.documentNumber === "PIN-26-CONF");
  assert.ok(clientBkRow && clientLongRow && clientPayRow);
  assert.equal(clientBkRow.description, "Hotel Al-Aqsa");
  assert.equal(clientPayRow.description, "DP 50%");
  assert.ok(clientLongRow.description.length <= 60, `Expected <= 60 chars, got ${clientLongRow.description.length}: ${clientLongRow.description}`);
  const clientText = clientHtml.replace(/<[^>]+>/g, " ");
  assert.equal(/\b(?:hpp|vendor|supplier|profit|loss|margin|laba|rugi|al-haramain rahasia)\b/i.test(clientText), false);

  // 2. Vendor statement: concise & zero HPP/profit/loss/client leakage
  const vendorFilters = { ...baseFilters, tab: "Vendor" as const, partyId: String(SAMPLE_VENDOR.id) };
  const vendorStmt = computeStatementData({
    bookings: [secretBooking],
    payments: [secretPayOut],
    parties: [SAMPLE_CLIENT as never, secretVendorParty as never],
    accounts: [],
    filters: vendorFilters,
  });
  const vendorBkRow = vendorStmt.entries.find((e) => e.bookingRef === "BK-26-CONF" && e.type === "BOOKING");
  const vendorPayRow = vendorStmt.entries.find((e) => e.documentNumber === "POUT-26-CONF");
  assert.ok(vendorBkRow && vendorPayRow);
  assert.equal(vendorBkRow.description, "Hotel Al-Aqsa");
  assert.equal(vendorPayRow.description, "Pembayaran Termin 1");
  const vendorHtml = renderToStaticMarkup(
    React.createElement(StatementPaper, {
      filters: vendorFilters,
      entries: vendorStmt.entries,
      summary: vendorStmt.summary,
      party: secretVendorParty as never,
      companyProfile: SAMPLE_COMPANY as never,
    })
  );
  const vendorText = vendorHtml.replace(/<[^>]+>/g, " ");
  assert.equal(/\b(?:hpp|profit|loss|margin|laba|rugi)\b/i.test(vendorText), false);
  assert.ok(vendorHtml.includes("Total Tagihan Layanan"));
  assert.ok(vendorHtml.includes("Gross Settlement"));
  assert.ok(vendorHtml.includes("Net Receipt"));

  // 3. XLSX export also enforces concise sanitized description even on raw unsanitized payloads
  const rawClientXlsx = await buildStatementXlsxBuffer({
    filters: clientFilters,
    entries: [
      {
        ...clientPayRow,
        description: "Bayar DP | Vendor Rahasia | HPP 4000 | Profit/Loss +1200",
      },
    ],
    summary: clientStmt.summary,
    partyName: SAMPLE_CLIENT.name,
  });
  const rawClientWb = new ExcelJS.Workbook();
  await rawClientWb.xlsx.load(rawClientXlsx as unknown as ArrayBuffer);
  const rawClientDesc = String(rawClientWb.worksheets[0].getRow(5).getCell(4).value ?? "");
  assert.equal(rawClientDesc, "Bayar DP");

  const rawVendorXlsx = await buildStatementXlsxBuffer({
    filters: vendorFilters,
    entries: [
      {
        ...vendorPayRow,
        description: "Settlement Vendor ABC | HPP 4000 | Profit 500 | Loss 0",
      },
    ],
    summary: vendorStmt.summary,
    partyName: secretVendorParty.name,
  });
  const rawVendorWb = new ExcelJS.Workbook();
  await rawVendorWb.xlsx.load(rawVendorXlsx as unknown as ArrayBuffer);
  const rawVendorDesc = String(rawVendorWb.worksheets[0].getRow(5).getCell(4).value ?? "");
  assert.equal(rawVendorDesc, "Pembayaran Termin 1");

  // 4. Internal statement preserves full raw description (HPP, vendor, profit/loss)
  const internalFilters = { ...baseFilters, tab: "Internal" as const, partyId: "all" };
  const internalStmt = computeStatementData({
    bookings: [secretBooking],
    payments: [secretPayOut],
    parties: [SAMPLE_CLIENT as never, secretVendorParty as never],
    accounts: [],
    filters: internalFilters,
  });
  const intBkRow = internalStmt.entries.find((e) => e.bookingRef === "BK-26-CONF" && e.type === "BOOKING");
  const intPayRow = internalStmt.entries.find((e) => e.documentNumber === "POUT-26-CONF");
  assert.ok(intBkRow && intPayRow);
  assert.ok(intBkRow.description.includes("HPP SAR 4.000"));
  assert.ok(intBkRow.description.includes("Profit/Loss +SAR 1.200"));
  assert.ok(intBkRow.description.includes("Vendor Al-Haramain Rahasia"));
  assert.ok(intPayRow.description.includes("HPP SAR 4.000"));
});

test("PHASE4-API-01: Live API enforces evidence, idempotency, Pay In incoming fee, and binary XLSX endpoints", async () => {
  const baseUrl = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
  let bookingId = 0;

  try {
    const wsRes = await fetch(`${baseUrl}/api/workspace`);
    assert.equal(wsRes.status, 200);
    const wsData = (await wsRes.json()) as {
      parties: Array<{ id: number; kind: string; name: string }>;
      accounts: Array<{ id: number; name: string; code: string; type: string; currency: string }>;
    };
    const client = wsData.parties.find((p) => p.kind === "client");
    const vendor = wsData.parties.find((p) => p.kind === "vendor");
    const assetAcc = wsData.accounts.find((a) => a.type === "ASSET");
    assert.ok(client && vendor && assetAcc);

    const createBkRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service: "Hotel",
        clientId: client.id,
        vendorId: vendor.id,
        description: `Phase 4 Full E2E Booking ${Date.now()}`,
        invoiceDate: "2026-12-10",
        startDate: "2026-12-15",
        endDate: "2026-12-19",
        clientCurrency: "SAR",
        vendorCurrency: "SAR",
        hotelPropertyType: "Hotel Room",
        hotelName: "Swissotel Makkah",
        hotelCity: "Makkah",
        hotelRoomItems: [{ roomType: "Quad", rooms: 1, nights: 4, sellRate: 250, costRate: 200 }],
        quantities: { rooms: 1, nights: 4 },
        sellRate: 250,
        costRate: 200,
        manualExchangeRate: 4600,
        vendorExchangeRate: 4500,
      }),
    });
    assert.equal(createBkRes.status, 201);
    const bkJson = (await createBkRes.json()) as {
      booking: { id: number; reference: string; clientContractRate: string; vendorContractRate: string };
    };
    bookingId = bkJson.booking.id;
    assert.equal(Number(bkJson.booking.clientContractRate), 4600);
    assert.equal(Number(bkJson.booking.vendorContractRate), 4500);

    // 1. Missing evidence when requireFeeEvidence=true triggers 400 FEE_EVIDENCE_REQUIRED
    const missingEvRes = await fetch(`${baseUrl}/api/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        direction: "in",
        transactionDate: "2026-12-10",
        partyId: client.id,
        bookingId,
        description: "Pay In with missing incoming bank fee evidence",
        currency: "SAR",
        amount: 500,
        actualRate: 4600,
        originRate: 4600,
        method: "Bank Transfer",
        accountId: assetAcc.id,
        incomingFeeAmount: 25000,
        incomingFeeCurrency: "IDR",
        requireFeeEvidence: true,
      }),
    });
    assert.equal(missingEvRes.status, 400);
    const missingEvJson = (await missingEvRes.json()) as { code?: string };
    assert.equal(missingEvJson.code, "FEE_EVIDENCE_REQUIRED");

    // 2. Pay In with incomingFeeAmount + evidenceRef records 100% gross client AR settlement + COMPANY bank fee
    const payInRes = await fetch(`${baseUrl}/api/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        direction: "in",
        transactionDate: "2026-12-10",
        partyId: client.id,
        bookingId,
        description: "Pay In 500 SAR + incoming bank fee",
        currency: "SAR",
        amount: 500,
        actualRate: 4600,
        originRate: 4600,
        method: "Bank Transfer",
        accountId: assetAcc.id,
        incomingFeeAmount: 25000,
        incomingFeeCurrency: "IDR",
        evidenceRef: "CREDIT-ADVICE-500SAR",
        requireFeeEvidence: true,
      }),
    });
    assert.equal(payInRes.status, 201);
    const payInJson = (await payInRes.json()) as {
      payment: { grossAmount: string; feeAmount: string; netAmount: string; feeBearer: string };
      feeEntry: { id: number; feeBearer: string; evidenceRef: string } | null;
      journalEntry: { journalNumber: string };
    };
    assert.equal(Number(payInJson.payment.grossAmount), 500);
    assert.equal(payInJson.payment.feeBearer, "COMPANY");
    assert.equal(payInJson.feeEntry?.feeBearer, "COMPANY");
    assert.ok(payInJson.journalEntry.journalNumber.startsWith("JRN-"));

    // 3. Explicit Client Fee authorization + duplicate idempotency 409 check
    const idemp = `P4-IDEMP-${bookingId}`;
    const auth1 = await fetch(`${baseUrl}/api/fees/authorize-client-charge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookingId,
        amount: 69000,
        currency: "IDR",
        fxRate: 1,
        clientAuthRef: "CONTRACT-ADD-P4",
        evidenceRef: "SLIP-P4-001",
        idempotencyKey: idemp,
      }),
    });
    assert.equal(auth1.status, 201);

    const authDup = await fetch(`${baseUrl}/api/fees/authorize-client-charge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookingId,
        amount: 69000,
        currency: "IDR",
        fxRate: 1,
        clientAuthRef: "CONTRACT-ADD-P4",
        evidenceRef: "SLIP-P4-001",
        idempotencyKey: idemp,
      }),
    });
    assert.equal(authDup.status, 409);

    // 4. Evidence & Binary XLSX endpoints respond 200 with valid OOXML signature
    const ledgerRes = await fetch(`${baseUrl}/api/fees/ledger?bookingId=${bookingId}`);
    assert.equal(ledgerRes.status, 200);
    const ledgerJson = (await ledgerRes.json()) as { rows: Array<{ id: number; feeBearer: string }> };
    assert.ok(ledgerJson.rows.length >= 2);

    const evRes = await fetch(`${baseUrl}/api/fees/${ledgerJson.rows[0].id}/evidence`);
    assert.equal(evRes.status, 200);

    const xlsxLedgerRes = await fetch(`${baseUrl}/api/fees/ledger/export.xlsx?bookingId=${bookingId}`);
    assert.equal(xlsxLedgerRes.status, 200);
    const xlsxBuf = Buffer.from(await xlsxLedgerRes.arrayBuffer());
    assert.equal(xlsxBuf.subarray(0, 2).toString("utf8"), "PK");

    const invDoc = buildInvoiceFromBooking({
      booking: {
        ...bkJson.booking,
        service: "Hotel",
        description: "Test",
        invoiceDate: "2026-12-10",
        currency: "SAR",
        clientCurrency: "SAR",
        vendorCurrency: "SAR",
        sell: "1000",
        hpp: "800",
      },
      payments: [],
      client: SAMPLE_CLIENT as never,
      company: SAMPLE_COMPANY as never,
    });
    const docXlsxRes = await fetch(`${baseUrl}/api/exports/document.xlsx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentType: "INVOICE", snapshot: invDoc, documentNumber: `INV-${bkJson.booking.reference}` }),
    });
    assert.equal(docXlsxRes.status, 200);
    const docXlsxBuf = Buffer.from(await docXlsxRes.arrayBuffer());
    assert.equal(docXlsxBuf.subarray(0, 2).toString("utf8"), "PK");
  } finally {
    if (bookingId) {
      await db.delete(feeLedgerTable).where(eq(feeLedgerTable.bookingId, bookingId));
      const jrnRows = await db
        .select({ id: journalEntriesTable.id })
        .from(journalEntriesTable)
        .where(eq(journalEntriesTable.sourceId, bookingId));
      await db.update(paymentsTable).set({ journalEntryId: null }).where(eq(paymentsTable.bookingId, bookingId));
      await db.delete(documentsTable).where(eq(documentsTable.bookingId, bookingId));
      await db.delete(paymentsTable).where(eq(paymentsTable.bookingId, bookingId));
      const lineBookRows = await db
        .select({ journalEntryId: journalLinesTable.journalEntryId })
        .from(journalLinesTable)
        .where(eq(journalLinesTable.bookingId, bookingId));
      const jrnIds = Array.from(new Set([...jrnRows.map((j) => j.id), ...lineBookRows.map((l) => l.journalEntryId)]));
      if (jrnIds.length) {
        await db.delete(journalLinesTable).where(inArray(journalLinesTable.journalEntryId, jrnIds));
        await db.delete(journalEntriesTable).where(inArray(journalEntriesTable.id, jrnIds));
      }
      await db.delete(bookingsTable).where(eq(bookingsTable.id, bookingId));
    }
  }
});
