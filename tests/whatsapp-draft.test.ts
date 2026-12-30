import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildClWhatsAppContext,
  buildGenericPreviewWhatsAppContext,
  buildInvoiceWhatsAppContext,
  buildReceiptWhatsAppContext,
  buildStatementWhatsAppContext,
  buildVoucherWhatsAppContext,
  buildWhatsAppDraftMessage,
  buildWhatsAppShareUrl,
  normalizeWhatsAppPhone,
} from "../src/lib/whatsapp-draft.ts";
import { WhatsAppDraftPanel } from "../src/components/whatsapp-draft-panel.tsx";
import {
  normalizeCashReceipt,
  normalizeConfirmationLetter,
  normalizeInvoice,
  normalizeReservationVoucher,
} from "../src/lib/invoice.ts";

test("WA-01: normalizeWhatsAppPhone & buildWhatsAppShareUrl format local and international numbers", () => {
  assert.equal(normalizeWhatsAppPhone("0812-3456-7890"), "6281234567890");
  assert.equal(normalizeWhatsAppPhone("+966 50 123 4567"), "966501234567");
  assert.equal(normalizeWhatsAppPhone(""), "");

  const urlWithPhone = buildWhatsAppShareUrl("Halo *TAMIMA*", "0812-3456-7890");
  assert.ok(urlWithPhone.startsWith("https://wa.me/6281234567890?text="));
  assert.ok(urlWithPhone.includes(encodeURIComponent("Halo *TAMIMA*")));

  const urlNoPhone = buildWhatsAppShareUrl("Halo *TAMIMA*", "");
  assert.ok(urlNoPhone.startsWith("https://api.whatsapp.com/send?text="));
});

test("WA-02: Invoice, CL, Receipt, and Voucher builders produce accurate WhatsApp drafts across tones", () => {
  const inv = normalizeInvoice({
    bookingReference: "BK-26-WA01",
    invoiceDate: "2026-12-10",
    dueDate: "2026-12-20",
    customerCompany: "PT Cahaya Haramain",
    sellerName: "TAMIMA",
    service: "Hotel",
    currency: "SAR",
    fxPair: "SAR",
    fxRate: 4500,
    amountForeign: 5000,
    subtotal: 5000,
    total: 22500000,
    deposit: 9000000,
    bankName: "Bank Mandiri",
    bankAccountNumber: "1234567890",
    bankAccountName: "PT TAMIMA",
  });
  const invCtx = buildInvoiceWhatsAppContext(inv, "INV-BK-26-WA01");
  const invFormal = buildWhatsAppDraftMessage(invCtx, "formal");
  const invRingkas = buildWhatsAppDraftMessage(invCtx, "ringkas");
  const invRamah = buildWhatsAppDraftMessage(invCtx, "ramah");
  assert.ok(invFormal.includes("INV-BK-26-WA01"));
  assert.ok(invFormal.includes("PT Cahaya Haramain"));
  assert.ok(invFormal.includes("SAR 5,000.00"));
  assert.ok(invFormal.includes("SAR 3,000.00"));
  assert.ok(invFormal.includes("Bank Mandiri 1234567890"));
  assert.ok(invRingkas.length < invFormal.length);
  assert.ok(invRamah.includes("semoga selalu dalam keadaan sehat"));

  const cl = normalizeConfirmationLetter({
    documentNumber: "CL-BK-26-WA01",
    bookingReference: "BK-26-WA01",
    letterDate: "2026-12-10",
    departureDate: "2026-12-25",
    returnDate: "2026-12-29",
    paxCount: 25,
    hcnResvNumber: "HCN-8899",
    clientCompany: "PT Cahaya Haramain",
    clientPhone: "081122334455",
    sellerName: "TAMIMA",
    serviceType: "Hotel",
    groupName: "Grup Umrah Syawal",
    currency: "SAR",
    totalAmount: 5000,
    balanceDue: 3000,
  });
  const clMsg = buildWhatsAppDraftMessage(buildClWhatsAppContext(cl), "formal");
  assert.ok(clMsg.includes("CL-BK-26-WA01"));
  assert.ok(clMsg.includes("HCN-8899"));
  assert.ok(clMsg.includes("25 Pax"));
  assert.ok(clMsg.includes("25/12/2026 s/d 29/12/2026"));

  const rc = normalizeCashReceipt({
    receiptNumber: "KWT-26-WA01",
    bookingReference: "BK-26-WA01",
    receiptDate: "2026-12-11",
    receivedFromCompany: "PT Cahaya Haramain",
    sellerName: "TAMIMA",
    currency: "SAR",
    amount: 2000,
    paymentMethod: "Bank Transfer",
    forPayment: "DP 40% Reservasi Hotel",
    totalBill: 5000,
    balanceDue: 3000,
  });
  const rcMsg = buildWhatsAppDraftMessage(buildReceiptWhatsAppContext(rc), "ringkas");
  assert.ok(rcMsg.includes("KWT-26-WA01"));
  assert.ok(rcMsg.includes("SAR 2,000.00"));
  assert.ok(rcMsg.includes("SAR 3,000.00"));

  const vchVendor = normalizeReservationVoucher({
    documentNumber: "VCH-BK-26-WA01",
    bookingReference: "BK-26-WA01",
    voucherDate: "2026-12-12",
    hcnResvNumber: "HCN-8899",
    serviceType: "Hotel",
    groupName: "Grup Umrah Syawal",
    checkInDate: "2026-12-25",
    checkOutDate: "2026-12-29",
    paxCount: 25,
    contactPersonName: "Ustadz Ahmad",
    contactPersonPhone: "+62812345678",
    recipientAudience: "VENDOR",
    supplierName: "Makkah Grand Hotel",
    sellerName: "TAMIMA",
  });
  const vchMsg = buildWhatsAppDraftMessage(buildVoucherWhatsAppContext(vchVendor), "formal");
  assert.ok(vchMsg.includes("Makkah Grand Hotel"));
  assert.ok(vchMsg.includes("HCN-8899"));
  assert.ok(vchMsg.includes("Ustadz Ahmad"));
  assert.equal(/\b(?:hpp|profit|loss|margin|laba|rugi)\b/i.test(vchMsg), false);
});

test("WA-03: Statement WhatsApp drafts strictly isolate Client, Vendor, and Internal data", () => {
  const baseFilters = {
    partyId: "1",
    serviceKey: "ALL",
    bookingId: "all",
    paymentStatus: "ALL" as const,
    datePreset: "THIS_MONTH" as const,
    dateFrom: "2026-12-01",
    dateTo: "2026-12-31",
    transactionKind: "ALL" as const,
  };
  const summary = {
    totalDebit: 10000,
    totalCredit: 4000,
    netBalance: 6000,
    totalDebitIdr: 45000000,
    totalCreditIdr: 18000000,
    netBalanceIdr: 27000000,
    bookingCount: 2,
    paymentCount: 1,
    primaryCurrency: "SAR",
    internalGrossProfit: 2500,
    totalAdminFeeIdr: 150000,
  };

  const clientMsg = buildWhatsAppDraftMessage(
    buildStatementWhatsAppContext({
      filters: { ...baseFilters, tab: "Client" },
      summary,
      party: { name: "PT Client A", phone: "0812000111" },
      companyName: "TAMIMA",
      entriesCount: 3,
    })
  );
  assert.ok(clientMsg.includes("PT Client A"));
  assert.ok(clientMsg.includes("SAR 10,000.00"));
  assert.ok(clientMsg.includes("SAR 6,000.00"));
  assert.equal(/\b(?:hpp|vendor|supplier|profit|loss|margin|biaya admin)\b/i.test(clientMsg), false);

  const vendorMsg = buildWhatsAppDraftMessage(
    buildStatementWhatsAppContext({
      filters: { ...baseFilters, tab: "Vendor" },
      summary,
      party: { name: "Hotel Partner B", phone: "+96650111222" },
      companyName: "TAMIMA",
      entriesCount: 3,
    })
  );
  assert.ok(vendorMsg.includes("Hotel Partner B"));
  assert.ok(vendorMsg.includes("Total Settlement"));
  assert.equal(/\b(?:hpp|profit|loss|margin|biaya admin)\b/i.test(vendorMsg), false);

  const internalMsg = buildWhatsAppDraftMessage(
    buildStatementWhatsAppContext({
      filters: { ...baseFilters, tab: "Internal" },
      summary,
      party: null,
      companyName: "TAMIMA",
      entriesCount: 3,
    })
  );
  assert.ok(internalMsg.includes("Proyeksi Gross Profit"));
  assert.ok(internalMsg.includes("Total Biaya Admin"));
});

test("WA-04: Generic builder strips confidential leaks for non-internal audience & WhatsAppDraftPanel renders SSR", () => {
  const ctx = buildGenericPreviewWhatsAppContext({
    title: "Laporan Jadwal",
    badgeText: "CLIENT SCHEDULE",
    audience: "CLIENT",
    summaryLines: [
      { label: "Jumlah Booking", value: "3 booking" },
      { label: "Internal", value: "HPP Rp 10jt · Profit 2jt · Vendor Secret" },
    ],
  });
  const msg = buildWhatsAppDraftMessage(ctx, "formal");
  assert.ok(msg.includes("3 booking"));
  assert.equal(/\b(?:hpp|profit|vendor secret)\b/i.test(msg), false);

  const html = renderToStaticMarkup(
    React.createElement(WhatsAppDraftPanel, {
      context: ctx,
      onClose: () => {},
    })
  );
  assert.ok(html.includes("Draft Kalimat Pengantar WhatsApp"));
  assert.ok(html.includes("Copy Draft WA"));
  assert.ok(html.includes("Buka WhatsApp"));
  assert.ok(html.includes("Formal"));
  assert.ok(html.includes("Ringkas"));
  assert.ok(html.includes("Ramah"));
});
