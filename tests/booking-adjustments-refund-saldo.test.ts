import assert from "node:assert/strict";
import {
  computeBookingAdjustments,
  normalizeBookingAdjustments,
  formatBookingAdjustmentsSummary,
} from "../src/lib/calc.ts";
import {
  buildInvoiceLinesFromBooking,
  computeInvoiceTotals,
  computeLine,
} from "../src/lib/invoice.ts";
import { aggregateLedgerSaldo } from "../src/lib/refund-saldo.ts";

// 1. Booking adjustments normalization & computation
const rawAdjustments = [
  { id: "a1", type: "ADD", appliesTo: "SELL", description: "Extra Handling", quantity: 2, unit: "pax", unitPrice: 150 },
  { id: "a2", type: "DEDUCT", appliesTo: "SELL", description: "Diskon Repeat Agent", quantity: 1, unit: "paket", unitPrice: 200 },
  { id: "a3", type: "ADD", appliesTo: "HPP", description: "Biaya Tambahan Vendor", quantity: 1, unit: "paket", unitPrice: 120 },
  { id: "a4", type: "DEDUCT", appliesTo: "BOTH", description: "Potongan Upgrade", quantity: 1, unit: "paket", unitPrice: 50 },
  { id: "empty", type: "ADD", appliesTo: "SELL", description: "", quantity: 1, unitPrice: 0 }, // filtered out
];
const norm = normalizeBookingAdjustments(rawAdjustments);
assert.equal(norm.length, 4, "Should skip empty zero-amount adjustment rows");
assert.equal(norm[0].amount, 300);
assert.equal(norm[1].amount, -200);

const adjTotals = computeBookingAdjustments(norm);
assert.equal(adjTotals.addSell, 300);
assert.equal(adjTotals.deductSell, 250); // 200 + 50
assert.equal(adjTotals.netSell, 50);     // 300 - 250
assert.equal(adjTotals.addHpp, 120);
assert.equal(adjTotals.deductHpp, 50);
assert.equal(adjTotals.netHpp, 70);      // 120 - 50
assert.ok(formatBookingAdjustmentsSummary(norm).includes("Diskon Repeat Agent"));

// 2. Invoice lines integration (signed DEDUCT lines preserved, exact totals)
const deductLine = computeLine({
  itemNo: "2",
  description: "[PENGURANGAN] Diskon Repeat Agent",
  quantity: 1,
  unit: "paket",
  day: 5, // must be ignored for adjustments
  price: -200,
  isAdjustment: true,
  adjustmentType: "DEDUCT",
});
assert.equal(deductLine.lineTotal, -200, "DEDUCT adjustment line must keep negative signed total and ignore day multiplier");

const booking = {
  id: 99,
  reference: "BK-2026-ADJ01",
  service: "Visa",
  description: "Visa Umrah Grup A",
  currency: "SAR",
  clientCurrency: "SAR",
  vendorCurrency: "SAR",
  sell: 1050, // 1000 base + 50 netSell adjustment
  hpp: 770,   // 700 base + 70 netHpp adjustment
  invoiceDate: "2026-12-28",
  serviceDetails: JSON.stringify({
    quantities: { pax: 10 },
    sellRate: 100,
    costRate: 70,
    sellCurrency: "SAR",
    costCurrency: "SAR",
    adjustments: norm,
  }),
};

const invLines = buildInvoiceLinesFromBooking(booking);
// Base (1) + 3 SELL/BOTH adjustments (a1, a2, a4) — a3 is HPP-only so excluded from client invoice
assert.equal(invLines.length, 4, "Client invoice must include base line + SELL/BOTH adjustment rows only");
const invTotals = computeInvoiceTotals(invLines, "SAR", 4250, 0);
assert.equal(invTotals.subtotal, 1050, "Invoice subtotal must exactly equal net booking sell total (1000 + 300 - 200 - 50)");
assert.equal(invTotals.amountForeign, 1050);
assert.equal(invTotals.amountIdr, 1050 * 4250);

// 3. Ledger-derived Refund & Saldo aggregation
const accounts = [
  { id: 1, code: "1110", name: "AR Client", type: "ASSET", currency: "IDR", isBankAccount: false },
  { id: 2, code: "1120", name: "Vendor Advance", type: "ASSET", currency: "IDR", isBankAccount: false },
  { id: 3, code: "1200", name: "Bank IDR", type: "ASSET", currency: "IDR", isBankAccount: true },
  { id: 4, code: "2110", name: "AP Vendor", type: "LIABILITY", currency: "IDR", isBankAccount: false },
  { id: 5, code: "2200", name: "Customer Advance", type: "LIABILITY", currency: "IDR", isBankAccount: false },
  { id: 6, code: "4100", name: "Revenue", type: "INCOME", currency: "IDR", isBankAccount: false },
  { id: 7, code: "7110", name: "FX Gain", type: "INCOME", currency: "IDR", isBankAccount: false },
];
const parties = [
  { id: 10, name: "Agen Berkah", code: "CL-01", kind: "client" },
  { id: 20, name: "Hotel Makkah Co", code: "VN-01", kind: "vendor" },
];
const lines = [
  // Journal 1: Booking AR recognition (10M)
  { lineId: 1, journalEntryId: 101, journalNumber: "JRN-AR-1", entryDate: "2026-12-01", sourceType: "BOOKING_AR", sourceId: 99, journalStatus: "POSTED", description: "Booking", accountId: 1, accountCode: "1110", accountName: "AR Client", accountType: "ASSET", isBankAccount: false, partyId: 10, bookingId: 99, txCurrency: "IDR", txDebit: 10000000, txCredit: 0, fxRate: 1, idrDebit: 10000000, idrCredit: 0 },
  { lineId: 2, journalEntryId: 101, journalNumber: "JRN-AR-1", entryDate: "2026-12-01", sourceType: "BOOKING_AR", sourceId: 99, journalStatus: "POSTED", description: "Booking", accountId: 6, accountCode: "4100", accountName: "Revenue", accountType: "INCOME", isBankAccount: false, partyId: 10, bookingId: 99, txCurrency: "IDR", txDebit: 0, txCredit: 10000000, fxRate: 1, idrDebit: 0, idrCredit: 10000000 },
  // Journal 2: Client deposit into 2200 (4M)
  { lineId: 3, journalEntryId: 102, journalNumber: "JRN-IN-1", entryDate: "2026-12-02", sourceType: "CLIENT_PAYMENT", sourceId: 1, journalStatus: "POSTED", description: "Deposit", accountId: 3, accountCode: "1200", accountName: "Bank IDR", accountType: "ASSET", isBankAccount: true, partyId: 10, bookingId: null, txCurrency: "IDR", txDebit: 4000000, txCredit: 0, fxRate: 1, idrDebit: 4000000, idrCredit: 0 },
  { lineId: 4, journalEntryId: 102, journalNumber: "JRN-IN-1", entryDate: "2026-12-02", sourceType: "CLIENT_PAYMENT", sourceId: 1, journalStatus: "POSTED", description: "Deposit", accountId: 5, accountCode: "2200", accountName: "Customer Advance", accountType: "LIABILITY", isBankAccount: false, partyId: 10, bookingId: null, txCurrency: "IDR", txDebit: 0, txCredit: 4000000, fxRate: 1, idrDebit: 0, idrCredit: 4000000 },
  // Journal 3: Advance refund (1.5M) with 50k FX gain
  { lineId: 5, journalEntryId: 103, journalNumber: "JRN-RFD-1", entryDate: "2026-12-05", sourceType: "ADVANCE_REFUND", sourceId: 2, journalStatus: "POSTED", description: "Refund deposit", accountId: 5, accountCode: "2200", accountName: "Customer Advance", accountType: "LIABILITY", isBankAccount: false, partyId: 10, bookingId: null, txCurrency: "IDR", txDebit: 1500000, txCredit: 0, fxRate: 1, idrDebit: 1500000, idrCredit: 0 },
  { lineId: 6, journalEntryId: 103, journalNumber: "JRN-RFD-1", entryDate: "2026-12-05", sourceType: "ADVANCE_REFUND", sourceId: 2, journalStatus: "POSTED", description: "Refund deposit", accountId: 3, accountCode: "1200", accountName: "Bank IDR", accountType: "ASSET", isBankAccount: true, partyId: 10, bookingId: null, txCurrency: "IDR", txDebit: 0, txCredit: 1450000, fxRate: 1, idrDebit: 0, idrCredit: 1450000 },
  { lineId: 7, journalEntryId: 103, journalNumber: "JRN-RFD-1", entryDate: "2026-12-05", sourceType: "ADVANCE_REFUND", sourceId: 2, journalStatus: "POSTED", description: "FX Gain", accountId: 7, accountCode: "7110", accountName: "FX Gain", accountType: "INCOME", isBankAccount: false, partyId: 10, bookingId: null, txCurrency: "IDR", txDebit: 0, txCredit: 50000, fxRate: 1, idrDebit: 0, idrCredit: 50000 },
  // Journal 4: Vendor advance (3M)
  { lineId: 8, journalEntryId: 104, journalNumber: "JRN-VA-1", entryDate: "2026-12-06", sourceType: "VENDOR_PAYMENT", sourceId: 3, journalStatus: "POSTED", description: "Vendor deposit", accountId: 2, accountCode: "1120", accountName: "Vendor Advance", accountType: "ASSET", isBankAccount: false, partyId: 20, bookingId: null, txCurrency: "IDR", txDebit: 3000000, txCredit: 0, fxRate: 1, idrDebit: 3000000, idrCredit: 0 },
  { lineId: 9, journalEntryId: 104, journalNumber: "JRN-VA-1", entryDate: "2026-12-06", sourceType: "VENDOR_PAYMENT", sourceId: 3, journalStatus: "POSTED", description: "Vendor deposit", accountId: 3, accountCode: "1200", accountName: "Bank IDR", accountType: "ASSET", isBankAccount: true, partyId: 20, bookingId: null, txCurrency: "IDR", txDebit: 0, txCredit: 3000000, fxRate: 1, idrDebit: 0, idrCredit: 3000000 },
];

const agg = aggregateLedgerSaldo({
  accounts,
  parties,
  lines,
  bookingRefs: new Map([[99, "BK-2026-ADJ01"]]),
});
assert.equal(agg.summary.arClientBalanceIdr, 10000000);
assert.equal(agg.summary.customerAdvanceBalanceIdr, 2500000); // 4M - 1.5M
assert.equal(agg.summary.vendorAdvanceBalanceIdr, 3000000);
assert.equal(agg.summary.apVendorBalanceIdr, 0);
assert.equal(agg.summary.cashBankBalanceIdr, -450000); // 4M - 1.45M - 3M
assert.equal(agg.summary.totalRefundedIdr, 1450000);
assert.equal(agg.summary.totalRefundedCount, 1);
assert.equal(agg.summary.unbalancedJournalCount, 0);
assert.equal(agg.refundJournals[0].fxGainIdr, 50000);

const client = agg.partyBalances.find((p) => p.partyId === 10)!;
assert.equal(client.customerAdvanceBalanceIdr, 2500000);
assert.equal(client.netClientSaldoIdr, -7500000); // 2.5M - 10M
assert.equal(client.refundedTotalIdr, 1500000);
assert.equal(client.refundCount, 1);

console.log("ALL_TESTS_PASSED");
