import "./_test-auth-harness.ts";
import { TEST_USERS } from "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { count, eq, gt, inArray, or, sql } from "drizzle-orm";
import { db, pool } from "../src/db/index.ts";
import {
  accountingAuditLogs,
  bookings,
  documents,
  feeLedger,
  journalEntries,
  journalLines,
  parties,
  payments,
} from "../src/db/schema.ts";
import {
  calcDurationDays,
  computeLaSummaryItems,
  createDefaultLaSummaryItem,
  describeServiceDetails,
  isLaSummaryMode,
  normalizeLaSummaryItems,
  resolveBookingSpecProfile,
  sumLaSummaryItemsDecimal,
  type ServiceDetails,
} from "../src/lib/calc.ts";
import {
  buildBookingServiceDescription,
  buildClFromBooking,
  buildInvoiceFromBooking,
  buildInvoiceLinesFromBooking,
  normalizeInvoice,
} from "../src/lib/invoice.ts";

const API_BASE = "http://127.0.0.1:3000/api";
const TEST_DATE = new Date().toISOString().slice(0, 10);

function authHeaders(token: string = TEST_USERS.admin.token): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

const createdBookingIds: number[] = [];
const createdFeeKeys: string[] = [];
let maxAuditIdBefore = 0;
let clientId = 0;
let vendorId = 0;
let bookingCountBefore = 0;

async function assertAllBookingJournalsBalanced(bookingId: number) {
  const lineJournalRows = await db
    .select({ journalEntryId: journalLines.journalEntryId })
    .from(journalLines)
    .where(eq(journalLines.bookingId, bookingId));
  const feeRows = await db
    .select({ journalEntryId: feeLedger.journalEntryId })
    .from(feeLedger)
    .where(eq(feeLedger.bookingId, bookingId));

  const jIds = Array.from(
    new Set(
      [
        ...lineJournalRows.map((r) => r.journalEntryId),
        ...feeRows.map((r) => r.journalEntryId).filter((id): id is number => id != null),
      ].filter((id) => Number.isFinite(id))
    )
  );
  if (jIds.length === 0) return [];
  const entries = await db.select().from(journalEntries).where(inArray(journalEntries.id, jIds));
  for (const je of entries) {
    const [sums] = await db
      .select({
        debit: sql<string>`COALESCE(SUM(${journalLines.idrDebit}), 0)::text`,
        credit: sql<string>`COALESCE(SUM(${journalLines.idrCredit}), 0)::text`,
      })
      .from(journalLines)
      .where(eq(journalLines.journalEntryId, je.id));
    assert.equal(
      Number(sums?.debit ?? 0).toFixed(2),
      Number(sums?.credit ?? 0).toFixed(2),
      `Journal ${je.journalNumber} (${je.sourceType}) must be balanced in IDR`
    );
  }
  return entries;
}

test.before(async () => {
  const [auditRow] = await db
    .select({ maxId: sql<number>`COALESCE(MAX(${accountingAuditLogs.id}), 0)::int` })
    .from(accountingAuditLogs);
  maxAuditIdBefore = Number(auditRow?.maxId ?? 0);

  const [bCount] = await db.select({ total: count() }).from(bookings);
  bookingCountBefore = Number(bCount?.total ?? 0);

  const [client] = await db.select({ id: parties.id }).from(parties).where(eq(parties.kind, "client")).limit(1);
  const [vendor] = await db.select({ id: parties.id }).from(parties).where(eq(parties.kind, "vendor")).limit(1);
  assert.ok(client?.id, "Expected at least one client party");
  assert.ok(vendor?.id, "Expected at least one vendor party");
  clientId = client.id;
  vendorId = vendor.id;
});

test.after(async () => {
  const bIds = Array.from(new Set(createdBookingIds.filter((id) => Number.isFinite(id) && id > 0)));
  if (bIds.length > 0 || createdFeeKeys.length > 0) {
    const feeRows = await db
      .select({ id: feeLedger.id, journalEntryId: feeLedger.journalEntryId })
      .from(feeLedger)
      .where(
        bIds.length > 0 && createdFeeKeys.length > 0
          ? or(inArray(feeLedger.bookingId, bIds), inArray(feeLedger.idempotencyKey, createdFeeKeys))
          : bIds.length > 0
            ? inArray(feeLedger.bookingId, bIds)
            : inArray(feeLedger.idempotencyKey, createdFeeKeys)
      );
    const lineRows =
      bIds.length > 0
        ? await db.select({ journalEntryId: journalLines.journalEntryId }).from(journalLines).where(inArray(journalLines.bookingId, bIds))
        : [];
    const jIds = Array.from(
      new Set([
        ...lineRows.map((r) => r.journalEntryId),
        ...feeRows.map((r) => r.journalEntryId).filter((id): id is number => id != null),
      ])
    );

    if (feeRows.length > 0) {
      await db.delete(feeLedger).where(inArray(feeLedger.id, feeRows.map((r) => r.id)));
    }
    if (bIds.length > 0) {
      await db.delete(documents).where(inArray(documents.bookingId, bIds));
      await db.delete(payments).where(inArray(payments.bookingId, bIds));
    }
    if (jIds.length > 0) {
      await db.delete(journalLines).where(inArray(journalLines.journalEntryId, jIds));
      await db.delete(journalEntries).where(inArray(journalEntries.id, jIds));
    }
    if (bIds.length > 0) {
      await db.delete(bookings).where(inArray(bookings.id, bIds));
    }
  }
  await db.delete(accountingAuditLogs).where(gt(accountingAuditLogs.id, maxAuditIdBefore));

  const [bCountAfter] = await db.select({ total: count() }).from(bookings);
  assert.equal(Number(bCountAfter?.total ?? 0), bookingCountBefore, "Test cleanup must restore bookings count exactly");
  await pool.end();
});

test("UNIT: exact decimal arithmetic, duration sync, and zero-discrepancy Invoice parity", () => {
  assert.equal(calcDurationDays("2026-05-01", "2026-05-10"), 9);
  assert.equal(calcDurationDays("2026-05-10", "2026-05-10"), 1);

  const items = normalizeLaSummaryItems([
    {
      productName: "Paket LA Umrah Reguler 9 Hari",
      quantity: 2,
      unit: "grup",
      checkIn: "2026-05-01",
      checkOut: "2026-05-10",
      duration: 9,
      unitPrice: 125.55,
      discountPercent: 10,
      costRate: 90.25,
    },
    {
      productName: "Addon Lounge & Fast Track",
      quantity: 3,
      unit: "pax",
      checkIn: "2026-05-01",
      checkOut: "2026-05-02",
      duration: 1,
      unitPrice: 33.33,
      discountPercent: 12.5,
      costRate: 20.1,
    },
  ]);

  const dec = sumLaSummaryItemsDecimal(items);
  // Item 1: 2 * 125.55 = 251.10 * 0.90 = 225.99 (duration 9 is info only)
  assert.equal(dec.itemTotals[0].grossStr, "251.10");
  assert.equal(dec.itemTotals[0].totalStr, "225.99");
  assert.equal(dec.itemTotals[0].discountStr, "25.11");
  assert.equal(dec.itemTotals[0].subtotalCostStr, "180.50");

  // Item 2: 3 * 33.33 = 99.99 * 0.875 = 87.49125 -> 87.49 HALF_UP
  assert.equal(dec.itemTotals[1].grossStr, "99.99");
  assert.equal(dec.itemTotals[1].totalStr, "87.49");
  assert.equal(dec.itemTotals[1].discountStr, "12.50");
  assert.equal(dec.itemTotals[1].subtotalCostStr, "60.30");

  const calc = computeLaSummaryItems(items);
  assert.equal(calc.grossSell, 351.09);
  assert.equal(calc.discountTotal, 37.61);
  assert.equal(calc.totalSell, 313.48);
  assert.equal(calc.totalHpp, 240.8);
  assert.equal(calc.minCheckIn, "2026-05-01");
  assert.equal(calc.maxCheckOut, "2026-05-10");
  assert.equal(calc.maxDuration, 9);
  assert.equal(calc.discrepancy, 0);

  const details: ServiceDetails = {
    isLaB2B: true,
    laMode: "SUMMARY",
    hideComponentBreakdown: true,
    packageName: "Paket LA Mei 2026",
    quantities: { pax: 5, days: 9 },
    sellRate: calc.sellPerPax,
    costRate: calc.hppPerPax,
    sellCurrency: "USD",
    costCurrency: "SAR",
    laSummaryItems: items,
    grossSellTotal: calc.grossSell,
    discountTotal: calc.discountTotal,
    componentSellTotal: calc.totalSell,
    componentCostTotal: calc.totalHpp,
    calculationDiscrepancy: 0,
  };

  assert.equal(isLaSummaryMode(details, "LA B2B"), true);
  const desc = describeServiceDetails("LA B2B", details);
  assert.ok(!/komponen/i.test(desc), `describeServiceDetails must omit "komponen": ${desc}`);

  const fakeBooking = {
    id: 999999,
    reference: "BK-UNIT-LA-SUM",
    service: "LA B2B",
    description: "Paket LA Mei 2026",
    invoiceDate: "2026-05-01",
    currency: "USD",
    clientCurrency: "USD",
    vendorCurrency: "SAR",
    sell: calc.totalSell,
    hpp: calc.totalHpp,
    serviceDetails: JSON.stringify(details),
  };

  const spec = resolveBookingSpecProfile(fakeBooking, details);
  assert.equal(spec.laMode, "SUMMARY");
  assert.equal(spec.hideComponentBreakdown, true);
  assert.equal(spec.laComponents, undefined);
  assert.ok(!/komponen/i.test(spec.quantityBreakdown || ""));

  const invDesc = buildBookingServiceDescription(fakeBooking, details);
  assert.ok(!/komponen/i.test(invDesc), `buildBookingServiceDescription must omit "komponen": ${invDesc}`);

  const lines = buildInvoiceLinesFromBooking(fakeBooking);
  assert.equal(lines.length, 2);
  const invoiceSum = Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;
  assert.equal(invoiceSum, calc.totalSell, "InvoiceLine total must match computeLaSummaryItems with 0.00 discrepancy");
  assert.equal(lines[0].discount, 10);
  assert.equal(lines[0].day, 9);
  assert.equal(lines[0].ignoreDayMultiplier, true);
  assert.equal(lines[1].discount, 12.5);
  assert.equal(lines[1].checkIn, "2026-05-01");
  assert.equal(lines[1].checkOut, "2026-05-02");
  assert.equal(lines[1].ignoreDayMultiplier, true);

  const builtInv = buildInvoiceFromBooking({ booking: fakeBooking, fxPair: "USD", fxRate: 16200 });
  const normalizedInv = normalizeInvoice(builtInv);
  assert.equal(normalizedInv.lineItems[0].ignoreDayMultiplier, true);
  assert.equal(normalizedInv.lineItems[0].lineTotal, 225.99);
  assert.equal(normalizedInv.subtotal, calc.totalSell);

  const cl = buildClFromBooking({ booking: fakeBooking });
  assert.equal(cl.hotels.length, 0, "CL in SUMMARY mode must hide hotels component breakdown");
  assert.equal(cl.serviceItems?.length || 0, 0, "CL in SUMMARY mode must hide serviceItems component breakdown");
  assert.equal(cl.departureDate, "2026-05-01");
  assert.equal(cl.returnDate, "2026-05-10");
  assert.equal(cl.programDuration, "9 Hari");
  assert.ok(!/komponen/i.test(cl.quantitySummary || ""));

  const def = createDefaultLaSummaryItem({ productName: "Test", checkIn: "2026-06-01", duration: 5 });
  assert.equal(def.checkOut, "2026-06-06");
  assert.equal(def.duration, 5);
});

test("UNIT: backward compatibility preserved for LA B2B COMPONENTS mode", () => {
  const details: ServiceDetails = {
    isLaB2B: true,
    packageName: "Legacy LA Package",
    quantities: { pax: 40, days: 9 },
    sellRate: 100,
    costRate: 80,
    laComponents: [
      {
        id: "c1",
        type: "hotel_makkah",
        name: "Pullman Makkah",
        quantity: 10,
        unit: "kamar",
        daysOrNights: 4,
        sellRate: 100,
        costRate: 80,
        subtotalSell: 4000,
        subtotalCost: 3200,
      },
    ],
  };
  assert.equal(isLaSummaryMode(details, "LA B2B"), false);
  assert.match(describeServiceDetails("LA B2B", details), /1 Komponen Terpadu/);
});

test("INTEGRATION: LA B2B SUMMARY create, multi-currency journals, Invoice/CL, edit PATCH, and validation guards", async () => {
  // 1. Validation guards
  const badCases = [
    {
      name: "empty laSummaryItems",
      body: { laSummaryItems: [] },
    },
    {
      name: "empty productName",
      body: {
        laSummaryItems: [{ productName: "  ", quantity: 1, checkIn: "2026-07-01", checkOut: "2026-07-05", duration: 4, unitPrice: 100, discountPercent: 0, costRate: 80 }],
      },
    },
    {
      name: "qty <= 0",
      body: {
        laSummaryItems: [{ productName: "Paket Test", quantity: 0, checkIn: "2026-07-01", checkOut: "2026-07-05", duration: 4, unitPrice: 100, discountPercent: 0, costRate: 80 }],
      },
    },
    {
      name: "discount > 100",
      body: {
        laSummaryItems: [{ productName: "Paket Test", quantity: 1, checkIn: "2026-07-01", checkOut: "2026-07-05", duration: 4, unitPrice: 100, discountPercent: 120, costRate: 80 }],
      },
    },
    {
      name: "checkOut < checkIn",
      body: {
        laSummaryItems: [{ productName: "Paket Test", quantity: 1, checkIn: "2026-07-10", checkOut: "2026-07-05", duration: 4, unitPrice: 100, discountPercent: 0, costRate: 80 }],
      },
    },
  ];

  for (const tc of badCases) {
    const res = await fetch(`${API_BASE}/bookings`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        service: "LA B2B",
        laMode: "SUMMARY",
        hideComponentBreakdown: true,
        invoiceDate: TEST_DATE,
        clientId,
        vendorId,
        clientCurrency: "USD",
        vendorCurrency: "SAR",
        description: `Guard Test ${tc.name}`,
        ...tc.body,
      }),
    });
    assert.equal(res.status, 400, `Expected 400 for ${tc.name}, got ${res.status}`);
  }

  // 2. Create multi-currency LA B2B SUMMARY booking with explicit Client Admin Fee toggle
  const feeKey = `test-la-sum-fee-${randomUUID()}`;
  createdFeeKeys.push(feeKey);

  const createRes = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      service: "LA B2B",
      laMode: "SUMMARY",
      hideComponentBreakdown: true,
      packageName: "Paket LA Ringkas Multi-Kurs",
      description: "Paket LA Ringkas Multi-Kurs",
      invoiceDate: TEST_DATE,
      clientId,
      vendorId,
      clientCurrency: "USD",
      vendorCurrency: "SAR",
      manualExchangeRate: 16200,
      laSummaryItems: [
        {
          productName: "LA Package Gold 9D",
          quantity: 10,
          unit: "pax",
          checkIn: "2026-08-01",
          checkOut: "2026-08-10",
          duration: 9,
          unitPrice: 150,
          discountPercent: 10,
          costRate: 420,
        },
        {
          productName: "Private Handling VIP",
          quantity: 1,
          unit: "grup",
          checkIn: "2026-08-01",
          checkOut: "2026-08-02",
          duration: 1,
          unitPrice: 500,
          discountPercent: 5,
          costRate: 1100,
        },
      ],
      adminFee: {
        enabled: true,
        bearer: "CLIENT",
        currency: "USD",
        amount: 25,
        rateToIdr: 16200,
        category: "ADMIN",
        description: "Biaya Admin Kontraktual LA B2B",
        authorizationRef: "AUTH-LA-SUM-001",
        evidenceRef: "EVID-LA-SUM-001",
        idempotencyKey: feeKey,
      },
    }),
  });
  const createdJson = await createRes.json();
  assert.equal(createRes.status, 201, `Expected 201 creating LA B2B SUMMARY booking: ${JSON.stringify(createdJson)}`);
  const bookingId = Number(createdJson.booking?.id ?? createdJson.id);
  assert.ok(bookingId > 0, "Expected valid bookingId");
  createdBookingIds.push(bookingId);

  // Item 1: 10 * 150 * 0.90 = 1350.00 ; Item 2: 1 * 500 * 0.95 = 475.00 => 1825.00 USD
  // HPP: 10 * 420 + 1 * 1100 = 4200 + 1100 = 5300.00 SAR
  const [saved] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  assert.ok(saved, "Saved booking row must exist");
  assert.equal(Number(saved.sell), 1825);
  assert.equal(Number(saved.hpp), 5300);
  assert.equal(saved.clientCurrency, "USD");
  assert.equal(saved.vendorCurrency, "SAR");

  const savedDetails = JSON.parse(saved.serviceDetails || "{}") as ServiceDetails;
  assert.equal(savedDetails.laMode, "SUMMARY");
  assert.equal(savedDetails.hideComponentBreakdown, true);
  assert.equal(savedDetails.laComponents, undefined, "SUMMARY mode must NOT store laComponents");
  assert.equal(savedDetails.laSummaryItems?.length, 2);
  assert.equal(savedDetails.grossSellTotal, 2000);
  assert.equal(savedDetails.discountTotal, 175);
  assert.equal(savedDetails.startDate, "2026-08-01");
  assert.equal(savedDetails.endDate, "2026-08-10");

  // Verify AR/AP + Fee journals strictly balanced in IDR
  const jes = await assertAllBookingJournalsBalanced(bookingId);
  assert.ok(jes.length >= 1, "Expected posted double-entry journal(s)");

  // Verify Invoice & CL snapshots
  const inv = buildInvoiceFromBooking({ booking: saved, fxPair: "USD", fxRate: 16200 });
  assert.equal(inv.lineItems.length, 2);
  assert.equal(inv.subtotal, 1825);
  assert.equal(inv.lineItems[0].ignoreDayMultiplier, true);
  assert.ok(!/komponen/i.test(inv.productDetail || ""));
  const cl = buildClFromBooking({ booking: saved });
  assert.equal(cl.hotels.length, 0);
  assert.equal(cl.serviceItems?.length || 0, 0);

  // 3. PATCH edit laSummaryItems & verify editLogs diff + recomputed total
  const patchRes = await fetch(`${API_BASE}/bookings/${bookingId}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify({
      laMode: "SUMMARY",
      hideComponentBreakdown: true,
      editNote: "Revisi diskon item pertama LA B2B Ringkas",
      laSummaryItems: [
        {
          productName: "LA Package Gold 9D (Updated)",
          quantity: 10,
          unit: "pax",
          checkIn: "2026-08-01",
          checkOut: "2026-08-10",
          duration: 9,
          unitPrice: 150,
          discountPercent: 5,
          costRate: 420,
        },
      ],
    }),
  });
  const patchJson = await patchRes.json();
  assert.equal(patchRes.status, 200, `Expected 200 on PATCH: ${JSON.stringify(patchJson)}`);

  const [updated] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  // 10 * 150 * 0.95 = 1425.00 USD ; HPP: 10 * 420 = 4200.00 SAR
  assert.equal(Number(updated.sell), 1425);
  assert.equal(Number(updated.hpp), 4200);
  const updDetails = JSON.parse(updated.serviceDetails || "{}") as ServiceDetails;
  assert.equal(updDetails.laMode, "SUMMARY");
  assert.equal(updDetails.hideComponentBreakdown, true);
  assert.equal(updDetails.laComponents, undefined);
  assert.ok(
    (updDetails.editLogs || []).some((log) =>
      log.changes.some((c) => c.field === "laSummaryItems")
    ),
    "PATCH edit must record laSummaryItems diff in editLogs"
  );

  await assertAllBookingJournalsBalanced(bookingId);
});
