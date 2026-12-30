import "./_test-auth-harness.ts";
import { cleanupTestAuthHarness, TEST_USERS } from "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db, pool } from "../src/db/index.ts";
import {
  accountingAuditLogs,
  accounts,
  bookings,
  documents,
  feeLedger,
  journalEntries,
  journalLines,
  parties,
  payments,
  remittances,
  remittanceTransfers,
} from "../src/db/schema.ts";
import {
  isAdminFeeExpenseAccountCode,
  resolveDefaultAdminAllocationAccount,
  resolveRemittanceAdminAllocationAccount,
  sortAdminAllocationAccounts,
} from "../src/lib/calc.ts";
import { computeStatementData } from "../src/lib/statement-calc.ts";

const API_BASE = "http://127.0.0.1:3000/api";
const TEST_DATE = new Date().toISOString().slice(0, 10);

function authHeaders(token: string = TEST_USERS.admin.token): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

async function assertJournalBalanced(journalEntryId: number) {
  const [je] = await db.select().from(journalEntries).where(eq(journalEntries.id, journalEntryId));
  assert.ok(je, `Journal #${journalEntryId} must exist`);
  const [sums] = await db
    .select({
      debit: sql<string>`COALESCE(SUM(${journalLines.idrDebit}), 0)::text`,
      credit: sql<string>`COALESCE(SUM(${journalLines.idrCredit}), 0)::text`,
    })
    .from(journalLines)
    .where(eq(journalLines.journalEntryId, journalEntryId));
  assert.equal(
    Number(sums?.debit ?? 0).toFixed(2),
    Number(sums?.credit ?? 0).toFixed(2),
    `Journal ${je.journalNumber} must be balanced`
  );
  return je;
}

const createdBookingIds: number[] = [];
const createdPaymentIds: number[] = [];
const createdFeeKeys: string[] = [];
let maxAuditIdBefore = 0;

let clientId = 0;
let vendorId = 0;
let assetAccId = 0;
let altAssetAccId = 0;
let acc5910Id = 0;
let acc5920Id = 0;
let remittanceId = 0;
let remittanceMinAdmin = 100000;

test.before(async () => {
  const [auditRow] = await db
    .select({ maxId: sql<number>`COALESCE(MAX(${accountingAuditLogs.id}), 0)::int` })
    .from(accountingAuditLogs);
  maxAuditIdBefore = Number(auditRow?.maxId ?? 0);

  const [client] = await db.select().from(parties).where(eq(parties.kind, "client")).limit(1);
  const [vendor] = await db.select().from(parties).where(eq(parties.kind, "vendor")).limit(1);
  assert.ok(client && vendor, "Seeded client and vendor required");
  clientId = client.id;
  vendorId = vendor.id;

  const allAcc = await db.select().from(accounts);
  const idrBanks = allAcc.filter((a) => a.type === "ASSET" && a.currency === "IDR" && a.isBankAccount);
  const primaryAsset = idrBanks.find((a) => a.code === "1200") || idrBanks[0] || allAcc.find((a) => a.type === "ASSET");
  const secondaryAsset = idrBanks.find((a) => a.id !== primaryAsset?.id) || primaryAsset;
  assert.ok(primaryAsset && secondaryAsset, "Seeded ASSET account required");
  assetAccId = primaryAsset.id;
  altAssetAccId = secondaryAsset.id;

  const a5910 = allAcc.find((a) => a.code === "5910");
  const a5920 = allAcc.find((a) => a.code === "5920");
  assert.ok(a5910, "COA 5910 required");
  assert.ok(a5920, "COA 5920 Adm Remittance required");
  acc5910Id = a5910.id;
  acc5920Id = a5920.id;

  const [remit] = await db.select().from(remittances).where(eq(remittances.status, "Active")).limit(1);
  assert.ok(remit, "Active remittance partner required");
  remittanceId = remit.id;
  remittanceMinAdmin = Math.max(100000, Number(remit.minAdminFee || 0));
});

async function cleanupCreatedRecords() {
  const bIds = Array.from(new Set(createdBookingIds.filter((id) => id > 0)));
  const pIds = Array.from(new Set(createdPaymentIds.filter((id) => id > 0)));

  const bookingPayments =
    bIds.length > 0
      ? await db
          .select({ id: payments.id, journalEntryId: payments.journalEntryId })
          .from(payments)
          .where(inArray(payments.bookingId, bIds))
      : [];
  const allPayIdSet = new Set<number>([...pIds, ...bookingPayments.map((p) => p.id)]);
  const allPayIds = Array.from(allPayIdSet);

  const explicitPayRows =
    allPayIds.length > 0
      ? await db
          .select({ id: payments.id, journalEntryId: payments.journalEntryId })
          .from(payments)
          .where(inArray(payments.id, allPayIds))
      : [];

  const feeConds = [];
  if (bIds.length > 0) feeConds.push(inArray(feeLedger.bookingId, bIds));
  if (allPayIds.length > 0) feeConds.push(inArray(feeLedger.sourcePaymentId, allPayIds));
  if (createdFeeKeys.length > 0) feeConds.push(inArray(feeLedger.idempotencyKey, createdFeeKeys));

  const feeRows =
    feeConds.length > 0
      ? await db
          .select({ id: feeLedger.id, journalEntryId: feeLedger.journalEntryId })
          .from(feeLedger)
          .where(feeConds.length === 1 ? feeConds[0] : or(...feeConds))
      : [];

  const jIdSet = new Set<number>();
  for (const p of explicitPayRows) if (p.journalEntryId) jIdSet.add(p.journalEntryId);
  for (const f of feeRows) if (f.journalEntryId) jIdSet.add(f.journalEntryId);

  if (bIds.length > 0) {
    const bkLines = await db
      .select({ journalEntryId: journalLines.journalEntryId })
      .from(journalLines)
      .where(inArray(journalLines.bookingId, bIds));
    for (const l of bkLines) jIdSet.add(l.journalEntryId);

    const bkRows = await db
      .select({ ar: bookings.arJournalEntryId, ap: bookings.apJournalEntryId })
      .from(bookings)
      .where(inArray(bookings.id, bIds));
    for (const b of bkRows) {
      if (b.ar) jIdSet.add(b.ar);
      if (b.ap) jIdSet.add(b.ap);
    }
  }

  if (allPayIds.length > 0) {
    const payJournals = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(inArray(journalEntries.sourceId, allPayIds), inArray(journalEntries.sourceType, ["PAYMENT_IN", "PAYMENT_OUT", "FEE_STANDALONE", "REVERSAL"])));
    for (const j of payJournals) jIdSet.add(j.id);
  }

  // Expand reversal chain transitively
  let added = true;
  while (added && jIdSet.size > 0) {
    added = false;
    const revRows = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(inArray(journalEntries.reversesJournalId, Array.from(jIdSet)));
    for (const r of revRows) {
      if (!jIdSet.has(r.id)) {
        jIdSet.add(r.id);
        added = true;
      }
    }
  }

  const jIds = Array.from(jIdSet);

  if (feeRows.length > 0) {
    await db.delete(feeLedger).where(inArray(feeLedger.id, feeRows.map((f) => f.id)));
  }
  if (allPayIds.length > 0) {
    await db.delete(remittanceTransfers).where(inArray(remittanceTransfers.paymentId, allPayIds));
    await db.update(payments).set({ journalEntryId: null }).where(inArray(payments.id, allPayIds));
    await db.delete(payments).where(inArray(payments.id, allPayIds));
  }
  if (bIds.length > 0) {
    await db.delete(documents).where(inArray(documents.bookingId, bIds));
    await db.update(bookings).set({ arJournalEntryId: null, apJournalEntryId: null }).where(inArray(bookings.id, bIds));
  }
  if (jIds.length > 0 || bIds.length > 0) {
    const jlConds = [];
    if (jIds.length > 0) jlConds.push(inArray(journalLines.journalEntryId, jIds));
    if (bIds.length > 0) jlConds.push(inArray(journalLines.bookingId, bIds));
    await db.delete(journalLines).where(jlConds.length === 1 ? jlConds[0] : or(...jlConds));
  }
  if (bIds.length > 0) {
    await db.delete(bookings).where(inArray(bookings.id, bIds));
  }
  if (jIds.length > 0) {
    await db.update(journalEntries).set({ reversesJournalId: null }).where(and(inArray(journalEntries.id, jIds), isNotNull(journalEntries.reversesJournalId)));
    await db.delete(journalEntries).where(inArray(journalEntries.id, jIds));
  }

  const testUids = Object.values(TEST_USERS).map((u) => u.uid);
  await db
    .delete(accountingAuditLogs)
    .where(and(gt(accountingAuditLogs.id, maxAuditIdBefore), inArray(accountingAuditLogs.actorUid, testUids)));

  createdBookingIds.length = 0;
  createdPaymentIds.length = 0;
  createdFeeKeys.length = 0;
}

async function createTestBooking(paidInSar = 8000): Promise<{ id: number; reference: string }> {
  const res = await fetch(`${API_BASE}/bookings`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      service: "Hotel",
      description: `Adm Remittance Test ${randomUUID().slice(0, 6)}`,
      clientId,
      vendorId,
      clientCurrency: "SAR",
      vendorCurrency: "SAR",
      sellRate: 2000,
      costRate: 1500,
      manualExchangeRate: 4650,
      quantities: { rooms: 2, nights: 2 }, // Sell 8,000 SAR, HPP 6,000 SAR
      invoiceDate: TEST_DATE,
    }),
  });
  assert.equal(res.status, 201, `Create booking failed: ${await res.clone().text()}`);
  const json = (await res.json()) as { booking: { id: number; reference: string } };
  createdBookingIds.push(json.booking.id);

  // Record Pay In so vendor payout guard allows full Pay Out
  const pinRes = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "in",
      transactionDate: TEST_DATE,
      bookingId: json.booking.id,
      partyId: clientId,
      currency: "SAR",
      amount: paidInSar,
      actualRate: 4650,
      method: "Bank Transfer",
      accountId: assetAccId,
      termin: 1,
      description: "Client full settlement for Adm Remittance test",
    }),
  });
  assert.equal(pinRes.status, 201, `Pay In failed: ${await pinRes.clone().text()}`);
  const pinJson = (await pinRes.json()) as { payment: { id: number } };
  createdPaymentIds.push(pinJson.payment.id);
  return json.booking;
}

test.after(async () => {
  try {
    await cleanupCreatedRecords();
  } finally {
    await cleanupTestAuthHarness();
    await pool.end();
  }
});

test("1. Unit: resolveDefaultAdminAllocationAccount & sortAdminAllocationAccounts handle 5910 and 5920", () => {
  const sample = [
    { id: 1, code: "1200", name: "Bank IDR", type: "ASSET" },
    { id: 2, code: "5100", name: "Hotel", type: "EXPENSE" },
    { id: 3, code: "5910", name: "Biaya Admin Bank & Transaksi", type: "EXPENSE" },
    { id: 4, code: "5920", name: "Adm Remittance", type: "EXPENSE" },
  ];

  assert.equal(resolveDefaultAdminAllocationAccount(sample)?.code, "5910");
  assert.equal(resolveDefaultAdminAllocationAccount(sample, { method: "Bank Transfer" })?.code, "5910");
  assert.equal(resolveDefaultAdminAllocationAccount(sample, { isRemittance: true })?.code, "5920");
  assert.equal(resolveDefaultAdminAllocationAccount(sample, { method: "Remittance" })?.code, "5920");
  assert.equal(resolveRemittanceAdminAllocationAccount(sample)?.code, "5920");

  // Fallback to 5910 when 5920 is absent
  const without5920 = sample.filter((a) => a.code !== "5920");
  assert.equal(resolveDefaultAdminAllocationAccount(without5920, { isRemittance: true })?.code, "5910");

  assert.equal(isAdminFeeExpenseAccountCode("5910"), true);
  assert.equal(isAdminFeeExpenseAccountCode("5920"), true);
  assert.equal(isAdminFeeExpenseAccountCode("5900"), false);

  const sortedDefault = sortAdminAllocationAccounts(sample);
  assert.deepEqual(sortedDefault.map((a) => a.code), ["5910", "5920", "5100", "1200"]);

  const sortedRemit = sortAdminAllocationAccounts(sample, { preferRemittance: true });
  assert.deepEqual(sortedRemit.map((a) => a.code), ["5920", "5910", "5100", "1200"]);
});

test("2. COA 5920 Adm Remittance exists as system control EXPENSE with 0 opening balance and Trial Balance is balanced", async () => {
  const [acc] = await db.select().from(accounts).where(eq(accounts.code, "5920"));
  assert.ok(acc);
  assert.equal(acc.name, "Adm Remittance");
  assert.equal(acc.type, "EXPENSE");
  assert.equal(acc.currency, "IDR");
  assert.equal(acc.isSystemControl, true);
  assert.equal(acc.isBankAccount, false);
  assert.equal(Number(acc.openingBalance), 0);

  const tbRes = await fetch(`${API_BASE}/accounting/reports/trial-balance`, { headers: authHeaders() });
  assert.equal(tbRes.status, 200);
  const tb = (await tbRes.json()) as { integrityCheck?: { balanced?: boolean } };
  assert.equal(tb.integrityCheck?.balanced, true);
});

test("3. Standalone BOOKING_ADMIN_FEE routed explicitly to 5920 Adm Remittance posts Dr 5920 / Cr Bank", async () => {
  const bk = await createTestBooking();
  const idem = `TEST-ADM5920-STD-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(idem);

  const res = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      adminFeeMode: "BOOKING_ADMIN_FEE",
      bookingId: bk.id,
      partyId: vendorId,
      accountId: assetAccId,
      adminFeeAllocationAccountId: acc5920Id,
      feeBearer: "COMPANY",
      evidenceRef: `REF-${idem}`,
      requireFeeEvidence: true,
      idempotencyKey: idem,
      method: "Bank Transfer",
      currency: "IDR",
      amount: 75000,
      actualRate: 1,
      transactionDate: TEST_DATE,
      description: `Adm Remittance Mandiri ${bk.reference}`,
      adminFeeNote: "Transfer biaya adm remittance",
    }),
  });
  assert.equal(res.status, 201, await res.clone().text());
  const json = (await res.json()) as {
    payment: { id: number; number: string; adminFeeAllocationAccountId: number | null; destinationAccountName: string | null; journalEntryId: number | null };
    feeEntry: { id: number; allocationAccountId: number | null };
  };
  createdPaymentIds.push(json.payment.id);
  assert.equal(json.payment.adminFeeAllocationAccountId, acc5920Id);
  assert.match(json.payment.destinationAccountName || "", /Adm Remittance/i);
  assert.equal(json.feeEntry.allocationAccountId, acc5920Id);

  assert.ok(json.payment.journalEntryId);
  await assertJournalBalanced(json.payment.journalEntryId);
  const lines = await db.select().from(journalLines).where(eq(journalLines.journalEntryId, json.payment.journalEntryId));
  const debit5920 = lines.find((l) => l.accountId === acc5920Id && Number(l.idrDebit) === 75000);
  const creditBank = lines.find((l) => l.accountId === assetAccId && Number(l.idrCredit) === 75000);
  assert.ok(debit5920, "Must debit 5920 Adm Remittance for 75,000 IDR");
  assert.ok(creditBank, "Must credit Bank for 75,000 IDR");
});

test("4. Standalone ADMIN_FEE_ONLY via Remittance defaults to 5920 when adminFeeAllocationAccountId is omitted", async () => {
  const bk = await createTestBooking();
  const idem = `TEST-ADM5920-RONLY-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(idem);

  const res = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      remittanceAdminOption: "ADMIN_FEE_ONLY",
      bookingId: bk.id,
      partyId: vendorId,
      accountId: assetAccId,
      remittanceId,
      method: "Remittance",
      currency: "IDR",
      amount: remittanceMinAdmin,
      actualRate: 1,
      transactionDate: TEST_DATE,
      description: "Biaya admin remittance standalone",
      evidenceRef: `REF-${idem}`,
      idempotencyKey: idem,
    }),
  });
  assert.equal(res.status, 201, await res.clone().text());
  const json = (await res.json()) as {
    payment: { id: number; adminFeeAllocationAccountId: number | null; journalEntryId: number | null };
    feeEntry: { allocationAccountId: number | null };
  };
  createdPaymentIds.push(json.payment.id);
  assert.equal(json.payment.adminFeeAllocationAccountId, acc5920Id);
  assert.equal(json.feeEntry.allocationAccountId, acc5920Id);
  assert.ok(json.payment.journalEntryId);
  const lines = await db.select().from(journalLines).where(eq(journalLines.journalEntryId, json.payment.journalEntryId));
  assert.ok(lines.some((l) => l.accountId === acc5920Id && Number(l.idrDebit) === remittanceMinAdmin));
});

test("5. Remittance Pay Out defaults to 5920 when omitted, and honors explicit 5910", async () => {
  const bk = await createTestBooking();
  const idemDefault = `TEST-ADM5920-RDEF-${randomUUID().slice(0, 8)}`;
  const idemExplicit = `TEST-ADM5920-REXP-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(idemDefault, idemExplicit);

  // Omitted -> 5920
  const r1 = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      transactionDate: TEST_DATE,
      bookingId: bk.id,
      partyId: vendorId,
      currency: "SAR",
      amount: 1000,
      actualRate: 4650,
      method: "Remittance",
      remittanceId,
      accountId: assetAccId,
      termin: 1,
      description: "Remittance payout default 5920",
      adminFee: remittanceMinAdmin,
      adminFeeCurrency: "IDR",
      adminFeeRate: 1,
      evidenceRef: `REF-${idemDefault}`,
      idempotencyKey: idemDefault,
    }),
  });
  assert.equal(r1.status, 201, await r1.clone().text());
  const j1 = (await r1.json()) as {
    payment: { id: number; adminFeeAllocationAccountId: number | null; journalEntryId: number | null };
    feeEntry: { allocationAccountId: number | null };
  };
  createdPaymentIds.push(j1.payment.id);
  assert.equal(j1.payment.adminFeeAllocationAccountId, acc5920Id);
  assert.equal(j1.feeEntry.allocationAccountId, acc5920Id);
  const lines1 = await db.select().from(journalLines).where(eq(journalLines.journalEntryId, j1.payment.journalEntryId!));
  assert.ok(lines1.some((l) => l.accountId === acc5920Id && Number(l.idrDebit) === remittanceMinAdmin));

  // Explicit 5910 -> stays 5910
  const r2 = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      transactionDate: TEST_DATE,
      bookingId: bk.id,
      partyId: vendorId,
      currency: "SAR",
      amount: 1100,
      actualRate: 4650,
      method: "Remittance",
      remittanceId,
      accountId: assetAccId,
      termin: 2,
      description: "Remittance payout explicit 5910",
      adminFee: remittanceMinAdmin,
      adminFeeCurrency: "IDR",
      adminFeeRate: 1,
      adminFeeAllocationAccountId: acc5910Id,
      evidenceRef: `REF-${idemExplicit}`,
      idempotencyKey: idemExplicit,
    }),
  });
  assert.equal(r2.status, 201, await r2.clone().text());
  const j2 = (await r2.json()) as {
    payment: { id: number; adminFeeAllocationAccountId: number | null; journalEntryId: number | null };
    feeEntry: { allocationAccountId: number | null };
  };
  createdPaymentIds.push(j2.payment.id);
  assert.equal(j2.payment.adminFeeAllocationAccountId, acc5910Id);
  assert.equal(j2.feeEntry.allocationAccountId, acc5910Id);
  const lines2 = await db.select().from(journalLines).where(eq(journalLines.journalEntryId, j2.payment.journalEntryId!));
  assert.ok(lines2.some((l) => l.accountId === acc5910Id && Number(l.idrDebit) === remittanceMinAdmin));
});

test("6. ADMIN_FEE_WITH_PAYOUT separate POUT-ADM slip defaults to 5920 and rejects non-ASSET adminFeeAccountId", async () => {
  const bk = await createTestBooking();
  const idem = `TEST-ADM5920-SLIP-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(`${idem}-SLIP`);

  // Invalid non-ASSET adminFeeAccountId -> 400
  const badRes = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      transactionDate: TEST_DATE,
      bookingId: bk.id,
      partyId: vendorId,
      currency: "SAR",
      amount: 1000,
      actualRate: 4650,
      method: "Remittance",
      remittanceId,
      remittanceAdminOption: "ADMIN_FEE_WITH_PAYOUT",
      adminFeeAmount: remittanceMinAdmin,
      adminFeeCurrency: "IDR",
      adminFeeRate: 1,
      adminFeeAccountId: acc5920Id, // EXPENSE, not ASSET
      accountId: assetAccId,
      termin: 1,
      description: "Invalid non-asset fee cash account",
    }),
  });
  assert.equal(badRes.status, 400);

  // Valid ASSET adminFeeAccountId -> 201 and slip defaults to 5920
  const okRes = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      transactionDate: TEST_DATE,
      bookingId: bk.id,
      partyId: vendorId,
      currency: "SAR",
      amount: 1000,
      actualRate: 4650,
      method: "Remittance",
      remittanceId,
      remittanceAdminOption: "ADMIN_FEE_WITH_PAYOUT",
      adminFeeAmount: remittanceMinAdmin,
      adminFeeCurrency: "IDR",
      adminFeeRate: 1,
      adminFeeAccountId: altAssetAccId,
      accountId: assetAccId,
      termin: 1,
      description: "Valid separate slip",
      evidenceRef: `REF-${idem}`,
      idempotencyKey: idem,
    }),
  });
  assert.equal(okRes.status, 201, await okRes.clone().text());
  const okJson = (await okRes.json()) as {
    payment: { id: number };
    adminFeePayment: { id: number; accountId: number; adminFeeAllocationAccountId: number | null; journalEntryId: number | null } | null;
  };
  createdPaymentIds.push(okJson.payment.id);
  assert.ok(okJson.adminFeePayment);
  createdPaymentIds.push(okJson.adminFeePayment.id);
  assert.equal(okJson.adminFeePayment.accountId, altAssetAccId);
  assert.equal(okJson.adminFeePayment.adminFeeAllocationAccountId, acc5920Id);
  const slipLines = await db.select().from(journalLines).where(eq(journalLines.journalEntryId, okJson.adminFeePayment.journalEntryId!));
  assert.ok(slipLines.some((l) => l.accountId === acc5920Id && Number(l.idrDebit) === remittanceMinAdmin));
  assert.ok(slipLines.some((l) => l.accountId === altAssetAccId && Number(l.idrCredit) === remittanceMinAdmin));
});

test("7. PATCH /api/payments/:id/admin-fee reclassifies 5910 -> 5920 via reversal journal & repost (no silent edit)", async () => {
  const bk = await createTestBooking();
  const idem = `TEST-ADM5920-PATCH-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(idem);

  const createRes = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      transactionDate: TEST_DATE,
      bookingId: bk.id,
      partyId: vendorId,
      currency: "SAR",
      amount: 1000,
      actualRate: 4650,
      method: "Bank Transfer",
      accountId: assetAccId,
      termin: 1,
      description: "Pay Out initially coded to 5910",
      adminFee: 50000,
      adminFeeCurrency: "IDR",
      adminFeeRate: 1,
      adminFeeAllocationAccountId: acc5910Id,
      evidenceRef: `REF-${idem}`,
      idempotencyKey: idem,
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { payment: { id: number; journalEntryId: number | null } };
  createdPaymentIds.push(created.payment.id);
  const origJournalId = created.payment.journalEntryId!;

  const patchRes = await fetch(`${API_BASE}/payments/${created.payment.id}/admin-fee`, {
    method: "PATCH",
    headers: authHeaders(TEST_USERS.finance.token),
    body: JSON.stringify({
      adminFee: 50000,
      adminFeeCurrency: "IDR",
      adminFeeRate: 1,
      adminFeeAllocationAccountId: acc5920Id,
      feeBearer: "COMPANY",
      evidenceRef: `REF-${idem}-RECLASS`,
      adminFeeNote: "Reklasifikasi ke Adm Remittance",
    }),
  });
  assert.equal(patchRes.status, 200, await patchRes.clone().text());
  const patched = (await patchRes.json()) as { payment: { id: number; adminFeeAllocationAccountId: number | null; journalEntryId: number | null } };
  assert.equal(patched.payment.adminFeeAllocationAccountId, acc5920Id);
  assert.ok(patched.payment.journalEntryId && patched.payment.journalEntryId !== origJournalId);

  const [origJe] = await db.select().from(journalEntries).where(eq(journalEntries.id, origJournalId));
  assert.equal(origJe.status, "REVERSED");

  const [revJe] = await db.select().from(journalEntries).where(eq(journalEntries.reversesJournalId, origJournalId));
  assert.ok(revJe, "Reversal journal must exist");
  assert.equal(revJe.createdByUid, TEST_USERS.finance.uid);
  await assertJournalBalanced(revJe.id);

  await assertJournalBalanced(patched.payment.journalEntryId);
  const newLines = await db.select().from(journalLines).where(eq(journalLines.journalEntryId, patched.payment.journalEntryId));
  assert.ok(newLines.some((l) => l.accountId === acc5920Id && Number(l.idrDebit) === 50000));
  assert.ok(!newLines.some((l) => l.accountId === acc5910Id && Number(l.idrDebit) > 0));

  const fees = await db.select().from(feeLedger).where(eq(feeLedger.sourcePaymentId, created.payment.id));
  assert.ok(fees.some((f) => f.status === "REVERSED" && f.allocationAccountId === acc5910Id));
  assert.ok(fees.some((f) => f.status === "POSTED" && f.allocationAccountId === acc5920Id));
});

test("8. Validation: rejects invalid adminFeeAllocationAccountId on Pay In/PATCH and blocks automatic CLIENT fee", async () => {
  const bk = await createTestBooking(7000);

  // Pay In with nonexistent adminFeeAllocationAccountId -> 400 (with unpaid balance remaining)
  const badIn = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "in",
      transactionDate: TEST_DATE,
      bookingId: bk.id,
      partyId: clientId,
      currency: "IDR",
      amount: 100000,
      actualRate: 1,
      method: "Bank Transfer",
      accountId: assetAccId,
      termin: 2,
      description: "Invalid incoming alloc account",
      incomingFeeAmount: 10000,
      adminFeeAllocationAccountId: 999999999,
    }),
  });
  assert.equal(badIn.status, 400);
  const badInJson = (await badIn.json()) as { error?: string };
  assert.match(badInJson.error || "", /Akun alokasi biaya admin tidak ditemukan/i);

  // Create valid Pay Out to test PATCH validation
  const pout = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      transactionDate: TEST_DATE,
      bookingId: bk.id,
      partyId: vendorId,
      currency: "SAR",
      amount: 500,
      actualRate: 4650,
      method: "Bank Transfer",
      accountId: assetAccId,
      termin: 1,
      description: "Valid payout for PATCH validation",
    }),
  });
  assert.equal(pout.status, 201);
  const poutJson = (await pout.json()) as { payment: { id: number } };
  createdPaymentIds.push(poutJson.payment.id);

  const badPatch = await fetch(`${API_BASE}/payments/${poutJson.payment.id}/admin-fee`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify({
      adminFee: 20000,
      adminFeeCurrency: "IDR",
      adminFeeAllocationAccountId: 999999999,
      evidenceRef: "REF-BAD",
    }),
  });
  assert.equal(badPatch.status, 400);

  const autoClient = await fetch(`${API_BASE}/payments/${poutJson.payment.id}/admin-fee`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify({
      adminFee: 20000,
      adminFeeCurrency: "IDR",
      feeBearer: "CLIENT",
      chargeAdminFeeToAgent: true,
      evidenceRef: "REF-BAD-CLIENT",
    }),
  });
  assert.equal(autoClient.status, 400);
});

test("9. Fee Ledger & Admin Fee report expose 5920 Adm Remittance and accurate 5910/5920 breakdown", async () => {
  const bk = await createTestBooking();
  const idem = `TEST-ADM5920-RPT-${randomUUID().slice(0, 8)}`;
  createdFeeKeys.push(idem);

  const res = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      direction: "out",
      adminFeeMode: "BOOKING_ADMIN_FEE",
      bookingId: bk.id,
      partyId: vendorId,
      accountId: assetAccId,
      adminFeeAllocationAccountId: acc5920Id,
      feeBearer: "COMPANY",
      evidenceRef: `REF-${idem}`,
      idempotencyKey: idem,
      method: "Bank Transfer",
      currency: "IDR",
      amount: 123456,
      actualRate: 1,
      transactionDate: TEST_DATE,
      description: `Report test ${bk.reference}`,
    }),
  });
  assert.equal(res.status, 201);
  const created = (await res.json()) as { payment: { id: number } };
  createdPaymentIds.push(created.payment.id);

  const flRes = await fetch(`${API_BASE}/fees/ledger?q=${encodeURIComponent(idem)}`, { headers: authHeaders() });
  assert.equal(flRes.status, 200);
  const fl = (await flRes.json()) as {
    rows: Array<{ coaCode: string; coaName: string; idrAmount: number }>;
    totals: { companyIdr: number; companyBankIdr: number; companyRemittanceIdr: number };
  };
  assert.equal(fl.rows.length, 1);
  assert.equal(fl.rows[0].coaCode, "5920");
  assert.equal(fl.rows[0].coaName, "Adm Remittance");
  assert.equal(fl.totals.companyRemittanceIdr, 123456);
  assert.equal(fl.totals.companyBankIdr, 0);

  const rptRes = await fetch(`${API_BASE}/accounting/reports/admin-fee?from=${TEST_DATE}&to=${TEST_DATE}`, {
    headers: authHeaders(),
  });
  assert.equal(rptRes.status, 200);
  const rpt = (await rptRes.json()) as {
    kpis: Array<{ label: string; value: string; sublabel: string }>;
    rows: Array<{ evidenceRef: string; coaClassification: string }>;
  };
  const matchRow = rpt.rows.find((r) => r.evidenceRef === `REF-${idem}`);
  assert.ok(matchRow);
  assert.equal(matchRow.coaClassification, "5920 · Adm Remittance");
  const companyKpi = rpt.kpis.find((k) => k.label.includes("5910/5920"));
  assert.ok(companyKpi, "Company Expense KPI must label 5910/5920");
  assert.match(companyKpi.sublabel, /5920 Adm Remittance/);
});

test("10. Phase 4 audience isolation: 5920 Adm Remittance appears in Internal statement only, never Client or Vendor", () => {
  const testAccounts = [
    { id: 1, code: "1200", name: "Bank IDR", type: "ASSET", currency: "IDR", openingBalance: "0" },
    { id: 2, code: "5920", name: "Adm Remittance", type: "EXPENSE", currency: "IDR", openingBalance: "0" },
  ];
  const testParties = [
    { id: 10, kind: "client", name: "Client A" },
    { id: 20, kind: "vendor", name: "Vendor B" },
  ];
  const testBookings = [
    {
      id: 100,
      reference: "BK-ISO-REMIT",
      service: "Hotel",
      description: "Hotel Makkah",
      clientId: 10,
      vendorId: 20,
      currency: "SAR",
      clientCurrency: "SAR",
      vendorCurrency: "SAR",
      sell: "2000",
      hpp: "1500",
      invoiceDate: TEST_DATE,
      status: "Confirmed",
      serviceDetails: null,
    },
  ];
  const testPayments = [
    {
      id: 200,
      number: "POUT-ISO-01",
      direction: "out",
      transactionDate: TEST_DATE,
      partyId: 20,
      bookingId: 100,
      description: "Pay vendor via remittance",
      currency: "SAR",
      amount: "1000",
      actualRate: "4650",
      baseAmount: "4650000",
      method: "Remittance",
      accountId: 1,
      adminFee: "100000",
      adminFeeCurrency: "IDR",
      adminFeeRate: "1",
      adminFeeBaseAmount: "100000",
      adminFeeAllocationAccountId: 2,
      feeBearer: "COMPANY",
      approvalStatus: "SENT_TO_VENDOR",
      termin: 1,
      notes: null,
    },
  ];

  const baseFilter = {
    serviceKey: "ALL",
    bookingId: "all",
    paymentStatus: "ALL",
    datePreset: "ALL",
    dateFrom: "",
    dateTo: "",
    transactionKind: "ALL",
  } as const;

  const internalStmt = computeStatementData({
    bookings: testBookings as never[],
    payments: testPayments as never[],
    parties: testParties as never[],
    accounts: testAccounts as never[],
    filters: { ...baseFilter, tab: "Internal", partyId: "all" },
  });
  const intEntry = internalStmt.entries.find((e) => e.documentNumber === "POUT-ISO-01");
  assert.ok(intEntry);
  assert.match(intEntry.adminFeeAllocationAccountName || "", /5920/);

  const vendorStmt = computeStatementData({
    bookings: testBookings as never[],
    payments: testPayments as never[],
    parties: testParties as never[],
    accounts: testAccounts as never[],
    filters: { ...baseFilter, tab: "Vendor", partyId: "20" },
  });
  assert.equal(vendorStmt.summary.totalAdminFeeIdr, 0);
  assert.equal(vendorStmt.summary.adminFeeCount, 0);
  const vendorPayEntry = vendorStmt.entries.find((e) => e.type === "PAYMENT");
  assert.ok(vendorPayEntry);
  assert.equal(vendorPayEntry.adminFeeBaseIdr, 0);
  assert.equal(vendorPayEntry.adminFeeAllocationAccountName, undefined);
  const vendJson = JSON.stringify(vendorStmt.entries);
  assert.equal(vendJson.includes("5920"), false);
  assert.equal(vendJson.includes("Adm Remittance"), false);

  const clientStmt = computeStatementData({
    bookings: testBookings as never[],
    payments: testPayments as never[],
    parties: testParties as never[],
    accounts: testAccounts as never[],
    filters: { ...baseFilter, tab: "Client", partyId: "10" },
  });
  const clientJson = JSON.stringify(clientStmt.entries);
  assert.equal(clientJson.includes("5920"), false);
  assert.equal(clientJson.includes("Adm Remittance"), false);
});

test("11. RBAC: unauthenticated (401), viewer (403), and staff (403 on PATCH admin-fee)", async () => {
  const unauthRes = await fetch(`${API_BASE}/fees/ledger`, {
    headers: { "x-test-no-auth": "1" },
  });
  assert.equal(unauthRes.status, 401);

  const viewerPost = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: authHeaders(TEST_USERS.viewer.token),
    body: JSON.stringify({ direction: "out", amount: 1000 }),
  });
  assert.equal(viewerPost.status, 403);

  const viewerPatch = await fetch(`${API_BASE}/payments/1/admin-fee`, {
    method: "PATCH",
    headers: authHeaders(TEST_USERS.viewer.token),
    body: JSON.stringify({ adminFee: 10000, adminFeeAllocationAccountId: acc5920Id }),
  });
  assert.equal(viewerPatch.status, 403);

  const staffPatch = await fetch(`${API_BASE}/payments/1/admin-fee`, {
    method: "PATCH",
    headers: authHeaders(TEST_USERS.staff.token),
    body: JSON.stringify({ adminFee: 10000, adminFeeAllocationAccountId: acc5920Id }),
  });
  assert.equal(staffPatch.status, 403);
});
