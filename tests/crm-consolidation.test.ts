import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildBookingSeedFromPackage,
  buildParty360Summary,
  classifyPartySegment,
  computeRefundableByOriginalPayment,
  extractOriginalPaymentRef,
  findDuplicateParties,
  formatRefundReferenceTag,
  validateServicePackageInput,
  type CrmBookingLike,
  type CrmDocumentLike,
  type CrmLeadLike,
  type CrmPartyLike,
  type CrmPaymentLike,
} from "../src/lib/crm-consolidation.ts";

test("classifyPartySegment distinguishes Customer, B2B Agent, and Vendor from one master table", () => {
  assert.equal(classifyPartySegment({ id: 1, kind: "vendor", name: "Al Rajhi Hotel", code: "VN-001" }), "vendor");
  assert.equal(classifyPartySegment({ id: 2, kind: "client", name: "Al Madinah Travel", code: "CL-002" }), "agent");
  assert.equal(classifyPartySegment({ id: 3, kind: "client", name: "Budi Santoso", code: "CL-003" }), "customer");
  assert.equal(
    classifyPartySegment({ id: 4, kind: "client", name: "Sinar Jaya", code: "CL-004" }, { "4": "agent" }),
    "agent"
  );
  assert.equal(
    classifyPartySegment({ id: 5, kind: "client", name: "PT Barokah Travel", code: "CL-005" }, { "5": "customer" }),
    "customer"
  );
});

test("findDuplicateParties catches matching code, email, phone, and name while excluding self", () => {
  const existing: CrmPartyLike[] = [
    {
      id: 1,
      kind: "client",
      code: "CL-001",
      name: "Al Madinah Travel",
      status: "Active",
      email: "finance@almadinah.test",
      phone: "+62 812-3456-7890",
    },
    {
      id: 2,
      kind: "vendor",
      code: "VN-010",
      name: "Makkah Transport Co",
      status: "Active",
      email: "billing@makkahtrans.test",
      phone: "+966 50 111 2233",
    },
  ];

  const dup = findDuplicateParties(existing, {
    code: "cl-001",
    name: "Al Madinah Travel!",
    email: "FINANCE@almadinah.test",
    phone: "081234567890",
  });
  assert.equal(dup.length, 1);
  assert.equal(dup[0].partyId, 1);
  assert.deepEqual(dup[0].reasons.sort(), ["code", "email", "name", "phone"]);

  const selfExcluded = findDuplicateParties(
    existing,
    { code: "CL-001", name: "Al Madinah Travel", email: "finance@almadinah.test" },
    1
  );
  assert.equal(selfExcluded.length, 0);
});

test("validateServicePackageInput keeps sell & HPP separate and rejects invalid amounts", () => {
  const valid = validateServicePackageInput({
    code: "pkg umr 9d",
    name: "Umrah Reguler 9 Hari",
    service: "LA B2B",
    clientCurrency: "SAR",
    vendorCurrency: "SAR",
    defaultPax: 40,
    defaultDays: 9,
    items: [
      { label: "Hotel Makkah", service: "Hotel", qty: 40, unit: "pax", sellUnitPrice: 2000, hppUnitPrice: 1700 },
      { label: "Visa Umrah", service: "Visa", qty: 40, unit: "pax", sellUnitPrice: 600, hppUnitPrice: 500 },
    ],
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.pkg.code, "PKG-UMR-9D");
    assert.equal(valid.pkg.sellPrice, 104000);
    assert.equal(valid.pkg.hppPrice, 88000);
    const seed = buildBookingSeedFromPackage(valid.pkg);
    assert.equal(seed.sellRate, 2600);
    assert.equal(seed.costRate, 2200);
    assert.equal(seed.items.length, 2);
  }

  const badSell = validateServicePackageInput({
    code: "PKG-BAD",
    name: "Invalid",
    service: "Visa",
    sellPrice: -100,
    hppPrice: 50,
  });
  assert.equal(badSell.ok, false);

  const badItem = validateServicePackageInput({
    code: "PKG-BAD2",
    name: "Invalid Item",
    service: "Hotel",
    items: [{ label: "Room", service: "Hotel", qty: 0, sellUnitPrice: 100, hppUnitPrice: 80 }],
  });
  assert.equal(badItem.ok, false);
});

test("Refund reference tag round-trips and enforces per-original-payment refundable balance", () => {
  const tag = formatRefundReferenceTag({
    bookingRef: "TM-2601",
    originalPaymentId: 101,
    originalPaymentNumber: "PIN-26-AAA111",
  });
  assert.equal(tag, "[CLIENT_REFUND|BOOKING:TM-2601|ORIG_PAY:PIN-26-AAA111|ORIG_ID:101]");
  const parsed = extractOriginalPaymentRef(`${tag} Partial cancellation`);
  assert.deepEqual(parsed, {
    bookingRef: "TM-2601",
    originalPaymentNumber: "PIN-26-AAA111",
    originalPaymentId: 101,
  });

  const booking: CrmBookingLike = {
    id: 10,
    reference: "TM-2601",
    service: "LA B2B",
    description: "Umrah group",
    clientId: 1,
    vendorId: 2,
    currency: "SAR",
    clientCurrency: "SAR",
    vendorCurrency: "SAR",
    sell: 10000,
    hpp: 8000,
    invoiceDate: "2026-03-01",
    status: "Confirmed",
  };
  const bookingPayments: CrmPaymentLike[] = [
    {
      id: 101,
      number: "PIN-26-AAA111",
      direction: "in",
      transactionDate: "2026-03-02",
      partyId: 1,
      bookingId: 10,
      description: "DP Termin 1",
      currency: "SAR",
      amount: 4000,
      actualRate: 4200,
      baseAmount: 16800000,
      originCurrency: "SAR",
      originRate: 4200,
      originAmount: 4000,
      method: "Bank Transfer",
      accountId: 1,
      termin: 1,
      approvalStatus: "APPROVED",
    },
    {
      id: 102,
      number: "PIN-26-BBB222",
      direction: "in",
      transactionDate: "2026-03-05",
      partyId: 1,
      bookingId: 10,
      description: "Termin 2",
      currency: "SAR",
      amount: 3000,
      actualRate: 4200,
      baseAmount: 12600000,
      originCurrency: "SAR",
      originRate: 4200,
      originAmount: 3000,
      method: "Bank Transfer",
      accountId: 1,
      termin: 2,
      approvalStatus: "APPROVED",
    },
    {
      id: 103,
      number: "RFND-26-CCC333",
      direction: "out",
      transactionDate: "2026-03-06",
      partyId: 1,
      bookingId: 10,
      description: "Partial refund DP",
      currency: "SAR",
      amount: 1500,
      actualRate: 4200,
      baseAmount: 6300000,
      originCurrency: "SAR",
      originRate: 4200,
      originAmount: 1500,
      method: "Bank Transfer",
      accountId: 1,
      termin: null,
      approvalStatus: "APPROVED",
      notes: `${tag} 2 pax cancelled`,
    },
  ];

  const options = computeRefundableByOriginalPayment(booking, bookingPayments);
  assert.equal(options.length, 2);
  const opt1 = options.find((o) => o.payment.id === 101)!;
  const opt2 = options.find((o) => o.payment.id === 102)!;
  assert.equal(opt1.originalAmount, 4000);
  assert.equal(opt1.refundedAmount, 1500);
  assert.equal(opt1.remainingRefundable, 2500);
  assert.deepEqual(opt1.linkedRefundNumbers, ["RFND-26-CCC333"]);
  assert.equal(opt2.refundedAmount, 0);
  assert.equal(opt2.remainingRefundable, 3000);
});

test("buildParty360Summary aggregates multi-currency balances, docs, lead origin, and refund audit trail", () => {
  const party: CrmPartyLike = { id: 1, kind: "client", code: "CL-001", name: "Al Madinah Travel", status: "Active" };
  const bookings: CrmBookingLike[] = [
    {
      id: 10,
      reference: "TM-2601",
      service: "LA B2B",
      description: "Group Umrah",
      clientId: 1,
      vendorId: 2,
      currency: "SAR",
      clientCurrency: "SAR",
      vendorCurrency: "SAR",
      sell: 10000,
      hpp: 8000,
      invoiceDate: "2026-03-01",
      status: "Confirmed",
    },
  ];
  const payments: CrmPaymentLike[] = [
    {
      id: 101,
      number: "PIN-26-AAA111",
      direction: "in",
      transactionDate: "2026-03-02",
      partyId: 1,
      bookingId: 10,
      description: "DP 1",
      currency: "SAR",
      amount: 6000,
      actualRate: 4200,
      baseAmount: 25200000,
      originCurrency: "SAR",
      originRate: 4200,
      originAmount: 6000,
      method: "Bank Transfer",
      accountId: 1,
      termin: 1,
      approvalStatus: "APPROVED",
    },
    {
      id: 102,
      number: "RFND-26-DDD444",
      direction: "out",
      transactionDate: "2026-03-04",
      partyId: 1,
      bookingId: 10,
      description: "Refund 1 pax",
      currency: "SAR",
      amount: 1000,
      actualRate: 4200,
      baseAmount: 4200000,
      originCurrency: "SAR",
      originRate: 4200,
      originAmount: 1000,
      method: "Bank Transfer",
      accountId: 1,
      termin: null,
      approvalStatus: "APPROVED",
      notes: "[CLIENT_REFUND|BOOKING:TM-2601|ORIG_PAY:PIN-26-AAA111|ORIG_ID:101] Cancelled",
    },
  ];
  const docs: CrmDocumentLike[] = [
    { id: 1, documentNumber: "INV-2601", documentType: "INVOICE", bookingId: 10, partyId: 1, title: "Invoice", issueDate: "2026-03-01" },
    { id: 2, documentNumber: "RCPT-2601", documentType: "RECEIPT", bookingId: 10, partyId: 1, title: "Receipt", issueDate: "2026-03-02" },
  ];
  const leads: CrmLeadLike[] = [
    { id: 5, leadCode: "LD-005", contact: "Ustadz Ahmad", company: "Al Madinah Travel", stage: "Won", convertedPartyId: 1 },
  ];

  const summary = buildParty360Summary(party, bookings, payments, docs, leads);
  assert.equal(summary.segment, "agent");
  assert.equal(summary.totalBookings, 1);
  assert.equal(summary.invoiceCount, 1);
  assert.equal(summary.receiptCount, 1);
  assert.equal(summary.refundCount, 1);
  assert.equal(summary.originLead?.leadCode, "LD-005");
  assert.equal(summary.totalsByCurrency.length, 1);
  assert.equal(summary.totalsByCurrency[0].billed, 10000);
  assert.equal(summary.totalsByCurrency[0].paid, 6000);
  assert.equal(summary.totalsByCurrency[0].refunded, 1000);
  assert.equal(summary.totalsByCurrency[0].outstanding, 5000);
  assert.equal(summary.totalsByCurrency[0].margin, 2000);
  assert.equal(summary.transactions[0].kind, "refund");
  assert.equal(summary.transactions[0].originalPaymentRef?.originalPaymentNumber, "PIN-26-AAA111");
});

test("Server API enforces refund original-payment validation, RBAC on CRM routes, and avoids duplicate customer tables", () => {
  const apiSrc = readFileSync("src/server/api.ts", "utf8");
  assert.match(apiSrc, /reqOriginalPaymentId/);
  assert.match(apiSrc, /computeRefundableByOriginalPayment/);
  assert.match(apiSrc, /formatRefundReferenceTag/);
  assert.match(apiSrc, /apiRouter\.get\('\/crm\/packages'/);
  assert.match(apiSrc, /apiRouter\.post\('\/crm\/packages',\s*requireRole\('admin',\s*'finance',\s*'staff'\)/);
  assert.match(apiSrc, /apiRouter\.delete\('\/crm\/packages\/:id',\s*requireRole\('admin',\s*'finance'\)/);
  assert.match(apiSrc, /apiRouter\.patch\('\/crm\/parties\/:id\/segment',\s*requireRole\('admin',\s*'finance',\s*'staff'\)/);
  const schemaSrc = readFileSync("src/db/schema.ts", "utf8");
  assert.doesNotMatch(schemaSrc, /pgTable\(["']customers["']/);
  assert.doesNotMatch(schemaSrc, /pgTable\(["']travel_agents["']/);
});
