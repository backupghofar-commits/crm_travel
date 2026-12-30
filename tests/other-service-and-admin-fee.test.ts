import "./_test-auth-harness.ts";
import { TEST_USERS } from "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, count, eq, gt, inArray, or, sql } from "drizzle-orm";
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
  computeLaComponents,
  createOtherComponentItem,
  getOtherComponentPreset,
  getServiceDisplayLabel,
  isOtherService,
  normalizeServiceKey,
  OTHER_COMPONENT_PRESETS,
  resolveBookingSpecProfile,
  sumLaComponentsDecimal,
} from "../src/lib/calc.ts";
import {
  buildClFromBooking,
  buildInvoiceFromBooking,
  buildInvoiceLinesFromBooking,
  buildVoucherFromBooking,
} from "../src/lib/invoice.ts";

const API_BASE = "http://127.0.0.1:3000/api";
const TEST_DATE = new Date().toISOString().slice(0, 10);

function authHeaders(token: string = TEST_USERS.admin.token): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

async function getBookingCount(): Promise<number> {
  const [row] = await db.select({ total: count() }).from(bookings);
  return Number(row?.total ?? 0);
}

async function assertAllBookingJournalsBalanced(bookingId: number): Promise<typeof journalEntries.$inferSelect[]> {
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

const createdBookingIds: number[] = [];
const createdFeeKeys: string[] = [];
let maxAuditIdBefore = 0;
let clientId = 0;
let vendorId = 0;

test.before(async () => {
  const [auditRow] = await db
    .select({ maxId: sql<number>`COALESCE(MAX(${accountingAuditLogs.id}), 0)::int` })
    .from(accountingAuditLogs);
  maxAuditIdBefore = Number(auditRow?.maxId ?? 0);

  const [client] = await db.select({ id: parties.id }).from(parties).where(eq(parties.kind, "client")).limit(1);
  const [vendor] = await db.select({ id: parties.id }).from(parties).where(eq(parties.kind, "vendor")).limit(1);
  assert.ok(client?.id, "Expected at least one client party in DB");
  assert.ok(vendor?.id, "Expected at least one vendor party in DB");
  clientId = client.id;
  vendorId = vendor.id;
});

async function cleanupCreatedRecords() {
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
        ? await db
            .select({ journalEntryId: journalLines.journalEntryId })
            .from(journalLines)
            .where(inArray(journalLines.bookingId, bIds))
        : [];

    const sourceJeRows =
      bIds.length > 0
        ? await db
            .select({ id: journalEntries.id })
            .from(journalEntries)
            .where(
              and(
                inArray(journalEntries.sourceId, bIds),
                inArray(journalEntries.sourceType, ["BOOKING_AR", "BOOKING_AP", "FEE_CLIENT_AUTH", "REVERSAL"])
              )
            )
        : [];

    const jIdSet = new Set<number>([
      ...feeRows.map((r) => r.journalEntryId).filter((id): id is number => id != null),
      ...lineRows.map((r) => r.journalEntryId),
      ...sourceJeRows.map((r) => r.id),
    ]);

    if (jIdSet.size > 0) {
      const revRows = await db
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .where(inArray(journalEntries.reversesJournalId, Array.from(jIdSet)));
      for (const r of revRows) jIdSet.add(r.id);
    }

    const jIds = Array.from(jIdSet);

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

  const testUids = Object.values(TEST_USERS).map((u) => u.uid);
  await db
    .delete(accountingAuditLogs)
    .where(and(gt(accountingAuditLogs.id, maxAuditIdBefore), inArray(accountingAuditLogs.actorUid, testUids)));

  createdBookingIds.length = 0;
  createdFeeKeys.length = 0;
}

test.after(async () => {
  await cleanupCreatedRecords();
  await pool.end();
});

test("Unit: service display labels, alias normalization, and Other component presets", () => {
  assert.equal(getServiceDisplayLabel("LA / City Tour"), "Other");
  assert.equal(getServiceDisplayLabel("Other"), "Other");
  assert.equal(getServiceDisplayLabel("LA B2B"), "LA B2B");
  assert.equal(getServiceDisplayLabel("Hotel"), "Hotel");

  assert.equal(normalizeServiceKey("LA / City Tour"), "LA / City Tour");
  assert.equal(normalizeServiceKey("Other"), "LA / City Tour");
  assert.equal(normalizeServiceKey("other"), "LA / City Tour");
  assert.equal(normalizeServiceKey("city-tour"), "LA / City Tour");
  assert.equal(normalizeServiceKey("lainnya"), "LA / City Tour");
  assert.equal(normalizeServiceKey("LA B2B"), "LA B2B");

  assert.equal(isOtherService("LA / City Tour"), true);
  assert.equal(isOtherService("Other"), true);
  assert.equal(isOtherService("LA B2B"), false);

  const types = new Set(OTHER_COMPONENT_PRESETS.map((p) => p.type));
  for (const required of ["handling", "catering", "city_tour", "al_baik", "lounge", "other"] as const) {
    assert.ok(types.has(required), `Missing Other preset: ${required}`);
  }

  assert.equal(getOtherComponentPreset("catering").usesDuration, true);
  assert.equal(getOtherComponentPreset("city_tour").usesDuration, true);
  assert.equal(getOtherComponentPreset("handling").usesDuration, false);
  assert.equal(getOtherComponentPreset("al_baik").usesDuration, false);
  assert.equal(getOtherComponentPreset("al_baik").defaultUnit, "box");
  assert.equal(getOtherComponentPreset("lounge").usesDuration, false);
});

test("Unit: exact fixed-point decimal component totals (0.1 + 0.2 = 0.30) and legacy fallback", () => {
  const items = [
    createOtherComponentItem("al_baik", { defaultPax: 1, defaultDays: 1 }),
    createOtherComponentItem("handling", { defaultPax: 1, defaultDays: 1 }),
  ];
  items[0].quantity = 1;
  items[0].sellRate = 0.1;
  items[0].costRate = 0.05;
  items[1].quantity = 1;
  items[1].sellRate = 0.2;
  items[1].costRate = 0.15;

  const dec = sumLaComponentsDecimal(items);
  assert.equal(Number(dec.totalSellStr).toFixed(2), "0.30");
  assert.equal(Number(dec.totalHppStr).toFixed(2), "0.20");

  const calc = computeLaComponents(items.map((i) => ({ ...i })), 1);
  assert.equal(calc.totalSell, 0.3);
  assert.equal(calc.totalHpp, 0.2);
  assert.equal(calc.totalProfit, 0.1);
  assert.equal(calc.discrepancy, 0);

  // Legacy LA / City Tour booking without laComponents keeps pax x days x rate
  const legacyProfile = resolveBookingSpecProfile(
    {
      service: "LA / City Tour",
      description: "City Tour Thaif",
      sell: "18000.00",
      hpp: "12000.00",
      currency: "SAR",
      clientCurrency: "SAR",
      vendorCurrency: "SAR",
    },
    {
      quantities: { pax: 30, days: 2 },
      sellRate: 300,
      costRate: 200,
      sellCurrency: "SAR",
      costCurrency: "SAR",
    }
  );
  assert.equal(legacyProfile.quantityPrimary, "30 Pax × 2 Hari");
  assert.equal(legacyProfile.unitSellRate, 300);
  assert.equal(legacyProfile.unitSellLabel, "/ Pax / Hari");
});

test("Integration: POST /api/bookings with service='Other' and 5 custom components (adminFee OFF)", async () => {
  const components = [
    {
      id: "o-1",
      type: "handling",
      name: "Handling Bandara JED",
      quantity: 20,
      unit: "pax",
      daysOrNights: 1,
      sellRate: 40,
      costRate: 30,
      route: "JED Terminal Haji",
      roomType: "Arrival + Bagasi",
      confirmationCode: "HDL-101",
    },
    {
      id: "o-2",
      type: "catering",
      name: "Catering Box Nusantara",
      quantity: 20,
      unit: "pax",
      daysOrNights: 5,
      sellRate: 30,
      costRate: 22,
      route: "Hotel Makkah",
      roomType: "3x Sehari",
    },
    {
      id: "o-3",
      type: "al_baik",
      name: "Al Baik 4 Pcs Spicy",
      quantity: 25,
      unit: "box",
      daysOrNights: 1,
      sellRate: 18,
      costRate: 14,
      route: "Jeddah",
      roomType: "Spicy",
    },
    {
      id: "o-4",
      type: "lounge",
      name: "Al Fursan Lounge",
      quantity: 10,
      unit: "pax",
      daysOrNights: 1,
      sellRate: 120,
      costRate: 95,
      route: "JED T1",
    },
    {
      id: "o-5",
      type: "other",
      name: "Kursi Roda Dorong",
      quantity: 2,
      unit: "set",
      daysOrNights: 1,
      sellRate: 75,
      costRate: 50,
      route: "Masjidil Haram",
    },
  ];
  // Expected:
  // Sell: 800 + 3000 + 450 + 1200 + 150 = 5600.00
  // HPP:  600 + 2200 + 350 + 950 + 100  = 4200.00
  const res = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      service: "Other",
      description: "Other: Paket Layanan Tambahan Uji",
      packageName: "Layanan Tambahan Uji",
      invoiceDate: TEST_DATE,
      clientId,
      vendorId,
      clientCurrency: "SAR",
      vendorCurrency: "SAR",
      manualExchangeRate: 4250,
      laComponents: components,
    }),
  });
  const json = await res.json();
  assert.equal(res.status, 201, `Unexpected response: ${JSON.stringify(json)}`);
  assert.ok(json.booking?.id);
  createdBookingIds.push(json.booking.id);

  assert.equal(json.booking.service, "LA / City Tour", "Canonical DB service must remain LA / City Tour");
  assert.equal(Number(json.booking.sell).toFixed(2), "5600.00");
  assert.equal(Number(json.booking.hpp).toFixed(2), "4200.00");
  assert.equal(json.adminFee, undefined, "No adminFee must be returned when toggle is OFF");

  const details = JSON.parse(json.booking.serviceDetails);
  assert.equal(details.packageType, "OTHER_CUSTOM_COMPONENTS");
  assert.equal(details.laComponents.length, 5);
  assert.equal(details.isLaB2B, undefined);

  const fees = await db.select().from(feeLedger).where(eq(feeLedger.bookingId, json.booking.id));
  assert.equal(fees.length, 0, "Zero fee_ledger rows when adminFee is omitted");

  const jes = await assertAllBookingJournalsBalanced(json.booking.id);
  assert.ok(jes.length >= 2, "Expected at least BOOKING_AR and BOOKING_AP journals");

  // Documents reflect Other label & all 5 lines with 0 admin fee
  const lines = buildInvoiceLinesFromBooking(json.booking);
  assert.equal(lines.length, 5);
  const inv = buildInvoiceFromBooking({ booking: json.booking, feeLedger: [] });
  assert.equal(inv.service, "Other");
  assert.equal(inv.lineItems.length, 5);
  assert.equal(inv.grossAmount, 5600);
  assert.equal(inv.adminFeeAmount, 0);
  assert.equal(inv.netAmount, 5600);

  const cl = buildClFromBooking({ booking: json.booking });
  assert.equal(cl.serviceType, "Other");

  const voucher = buildVoucherFromBooking({ booking: json.booking });
  assert.equal(voucher.serviceType, "Other");

  // PATCH updates component list and posts balanced reversal + new journals
  const updatedComponents = [
    ...components.slice(0, 4),
    { ...components[4], quantity: 4 }, // +150 sell (5750), +100 hpp (4300)
  ];
  const patchRes = await fetch(`${API_BASE}/bookings/${json.booking.id}`, {
    method: "PATCH",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      editNote: "Tambah kursi roda menjadi 4 set",
      laComponents: updatedComponents,
    }),
  });
  const patchJson = await patchRes.json();
  assert.equal(patchRes.status, 200, `Unexpected PATCH response: ${JSON.stringify(patchJson)}`);
  assert.equal(Number(patchJson.booking.sell).toFixed(2), "5750.00");
  assert.equal(Number(patchJson.booking.hpp).toFixed(2), "4300.00");

  const afterPatchJes = await assertAllBookingJournalsBalanced(json.booking.id);
  assert.ok(afterPatchJes.length > jes.length, "PATCH must append reversal & replacement journals");
});

test("Integration: legacy POST /api/bookings LA / City Tour without laComponents", async () => {
  const res = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      service: "LA / City Tour",
      description: "Legacy City Tour 10x2",
      invoiceDate: TEST_DATE,
      clientId,
      vendorId,
      clientCurrency: "SAR",
      vendorCurrency: "SAR",
      quantities: { pax: 10, days: 2 },
      sellRate: 100,
      costRate: 70,
    }),
  });
  const json = await res.json();
  assert.equal(res.status, 201, `Unexpected response: ${JSON.stringify(json)}`);
  createdBookingIds.push(json.booking.id);
  assert.equal(Number(json.booking.sell).toFixed(2), "2000.00");
  assert.equal(Number(json.booking.hpp).toFixed(2), "1400.00");
  await assertAllBookingJournalsBalanced(json.booking.id);
});

test("Integration: explicit adminFee toggle ON (IDR & SAR) as finance + invoice GROSS/ADMIN/NET", async () => {
  const idemIdr = `TEST-FEE-IDR-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(idemIdr);

  const resIdr = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.finance.token),
    body: JSON.stringify({
      service: "Other",
      description: "Other: Lounge with IDR admin fee",
      invoiceDate: TEST_DATE,
      clientId,
      vendorId,
      clientCurrency: "IDR",
      vendorCurrency: "IDR",
      laComponents: [
        { id: "l-1", type: "lounge", name: "VIP Lounge", quantity: 2, unit: "pax", sellRate: 500000, costRate: 350000 },
      ],
      adminFee: {
        enabled: true,
        bearer: "CLIENT",
        currency: "IDR",
        amount: 50000,
        authorizationRef: "AUTH-TEST-IDR-01",
        evidenceRef: "EV-TEST-IDR-01",
        idempotencyKey: idemIdr,
      },
    }),
  });
  const jsonIdr = await resIdr.json();
  assert.equal(resIdr.status, 201, `Unexpected IDR adminFee response: ${JSON.stringify(jsonIdr)}`);
  createdBookingIds.push(jsonIdr.booking.id);

  assert.equal(Number(jsonIdr.booking.sell).toFixed(2), "1000000.00", "Booking sell must remain unchanged");
  assert.ok(jsonIdr.adminFee?.feeEntry?.id);
  assert.equal(jsonIdr.adminFee.feeEntry.feeBearer, "CLIENT");
  assert.equal(jsonIdr.adminFee.feeEntry.status, "POSTED");
  assert.equal(Number(jsonIdr.adminFee.feeEntry.idrAmount).toFixed(2), "50000.00");

  const jesIdr = await assertAllBookingJournalsBalanced(jsonIdr.booking.id);
  assert.ok(jesIdr.some((j) => j.sourceType === "FEE_CLIENT_AUTH"), "Expected FEE_CLIENT_AUTH journal");

  const invIdr = buildInvoiceFromBooking({
    booking: jsonIdr.booking,
    feeLedger: [jsonIdr.adminFee.feeEntry],
  });
  assert.equal(invIdr.grossAmount, 1000000);
  assert.equal(invIdr.adminFeeAmount, 50000);
  assert.equal(invIdr.netAmount, 1050000);

  // SAR admin fee with explicit rateToIdr = 4250
  const idemSar = `TEST-FEE-SAR-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(idemSar);
  const resSar = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.finance.token),
    body: JSON.stringify({
      service: "Visa",
      visaProduct: "Visa Group",
      description: "Visa with SAR admin fee",
      invoiceDate: TEST_DATE,
      clientId,
      vendorId,
      clientCurrency: "SAR",
      vendorCurrency: "SAR",
      manualExchangeRate: 4250,
      quantities: { pax: 2 },
      sellRate: 500,
      costRate: 400,
      adminFee: {
        enabled: true,
        bearer: "CLIENT",
        currency: "SAR",
        amount: 20,
        rateToIdr: 4250,
        authorizationRef: "AUTH-TEST-SAR-01",
        evidenceRef: "EV-TEST-SAR-01",
        idempotencyKey: idemSar,
      },
    }),
  });
  const jsonSar = await resSar.json();
  assert.equal(resSar.status, 201, `Unexpected SAR adminFee response: ${JSON.stringify(jsonSar)}`);
  createdBookingIds.push(jsonSar.booking.id);
  assert.equal(Number(jsonSar.booking.sell).toFixed(2), "1000.00");
  assert.equal(Number(jsonSar.adminFee.feeEntry.idrAmount).toFixed(2), "85000.00");
  await assertAllBookingJournalsBalanced(jsonSar.booking.id);

  // Duplicate idempotencyKey MUST roll back atomically (no orphaned booking!)
  const countBeforeDup = await getBookingCount();
  const resDup = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      service: "Other",
      description: "Duplicate key should rollback",
      invoiceDate: TEST_DATE,
      clientId,
      vendorId,
      clientCurrency: "IDR",
      vendorCurrency: "IDR",
      laComponents: [
        { id: "d-1", type: "handling", name: "Handling", quantity: 1, unit: "pax", sellRate: 100000, costRate: 50000 },
      ],
      adminFee: {
        enabled: true,
        bearer: "CLIENT",
        currency: "IDR",
        amount: 50000,
        authorizationRef: "AUTH-DUP",
        evidenceRef: "EV-DUP",
        idempotencyKey: idemIdr,
      },
    }),
  });
  assert.ok(resDup.status === 400 || resDup.status === 409, `Expected 400/409 for duplicate key, got ${resDup.status}`);
  assert.equal(await getBookingCount(), countBeforeDup, "Duplicate fee must not leave an orphaned booking");
});

test("Integration: adminFee toggle OFF ignores payload amount; RBAC & validation guards reject cleanly", async () => {
  const baseBody = {
    service: "Other",
    description: "Other: Guard check",
    invoiceDate: TEST_DATE,
    clientId,
    vendorId,
    clientCurrency: "IDR",
    vendorCurrency: "IDR",
    laComponents: [
      { id: "g-1", type: "al_baik", name: "Al Baik", quantity: 2, unit: "box", sellRate: 50000, costRate: 30000 },
    ],
  };

  // Toggle OFF even with amount passed -> 201 and 0 fee_ledger rows
  const resOff = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      ...baseBody,
      adminFee: { enabled: false, amount: 50000, currency: "IDR" },
    }),
  });
  const jsonOff = await resOff.json();
  assert.equal(resOff.status, 201, `Unexpected OFF response: ${JSON.stringify(jsonOff)}`);
  createdBookingIds.push(jsonOff.booking.id);
  const offFees = await db.select().from(feeLedger).where(eq(feeLedger.bookingId, jsonOff.booking.id));
  assert.equal(offFees.length, 0);

  const countBeforeGuards = await getBookingCount();

  // staff role -> 403
  const resStaff = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.staff.token),
    body: JSON.stringify({
      ...baseBody,
      adminFee: {
        enabled: true,
        bearer: "CLIENT",
        currency: "IDR",
        amount: 25000,
        authorizationRef: "AUTH-S",
        evidenceRef: "EV-S",
      },
    }),
  });
  assert.equal(resStaff.status, 403);
  assert.equal(await getBookingCount(), countBeforeGuards);

  // missing authorizationRef -> 400
  const resNoAuth = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      ...baseBody,
      adminFee: {
        enabled: true,
        bearer: "CLIENT",
        currency: "IDR",
        amount: 25000,
        evidenceRef: "EV-ONLY",
      },
    }),
  });
  assert.equal(resNoAuth.status, 400);
  assert.equal(await getBookingCount(), countBeforeGuards);

  // bearer COMPANY -> 400
  const resCompany = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      ...baseBody,
      adminFee: {
        enabled: true,
        bearer: "COMPANY",
        currency: "IDR",
        amount: 25000,
        authorizationRef: "AUTH-C",
        evidenceRef: "EV-C",
      },
    }),
  });
  assert.equal(resCompany.status, 400);
  assert.equal(await getBookingCount(), countBeforeGuards);

  // sourceTrigger VENDOR_REMITTANCE_AUTO_DEDUCTION -> 400
  const resAuto = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      ...baseBody,
      adminFee: {
        enabled: true,
        bearer: "CLIENT",
        currency: "IDR",
        amount: 25000,
        authorizationRef: "AUTH-A",
        evidenceRef: "EV-A",
        sourceTrigger: "VENDOR_REMITTANCE_AUTO_DEDUCTION",
      },
    }),
  });
  assert.equal(resAuto.status, 400);
  assert.equal(await getBookingCount(), countBeforeGuards);

  // Empty component name on Other -> 400
  const resEmptyComp = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.admin.token),
    body: JSON.stringify({
      ...baseBody,
      laComponents: [{ id: "e-1", type: "other", name: "   ", quantity: 1, unit: "unit", sellRate: 100, costRate: 0 }],
    }),
  });
  assert.equal(resEmptyComp.status, 400);
  assert.equal(await getBookingCount(), countBeforeGuards);
});
