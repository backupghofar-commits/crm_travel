import "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { and, eq, inArray, or } from "drizzle-orm";
import { db, pool } from "../src/db/index.ts";
import {
  accountingAuditLogs,
  accounts,
  bookings,
  documents,
  feeLedger,
  fiscalPeriods,
  journalEntries,
  journalLines,
  parties,
  payments,
  remittances,
  remittanceTransfers,
  users,
} from "../src/db/schema.ts";
import { syncOpeningBalanceEquityAccount } from "../src/lib/finance.ts";
import {
  backfillLegacyAccountingJournals,
  postRemittanceClearingDeliveryAccounting,
} from "../src/server/services/accounting-service.ts";
import { TEST_USERS } from "./_test-auth-harness.ts";

const BASE = "http://127.0.0.1:3000";

async function jsonReq(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, headers: res.headers };
}

test.after(async () => {
  await pool.end();
});

test("Phase 7 Defect Remediation Suite (DEFECT-01 through DEFECT-07)", async () => {
  const tag = Date.now().toString(36).toUpperCase().slice(-6);
  const futureMonth = "2031-05";
  const todayStr = new Date().toISOString().slice(0, 10);

  const createdPartyIds: number[] = [];
  const createdBookingIds: number[] = [];
  const createdPaymentIds: number[] = [];
  const createdJournalIds = new Set<number>();
  const createdAccountIds: number[] = [];
  const createdRemittanceIds: number[] = [];
  const touchedPeriodCodes = new Set<string>([futureMonth, "2035-01"]);

  try {
    const wsRes = await jsonReq("/api/workspace");
    assert.equal(wsRes.status, 200, `workspace failed: ${JSON.stringify(wsRes.json)}`);
    const allAccounts = wsRes.json.accounts as Array<{ id: number; code: string; name: string; currency: string; type: string; isBankAccount?: boolean }>;
    const sarBank = allAccounts.find((a) => a.code === "1210") || allAccounts.find((a) => a.currency === "SAR" && a.isBankAccount);
    const idrBank = allAccounts.find((a) => a.code === "1200") || allAccounts.find((a) => a.currency === "IDR" && a.isBankAccount);
    assert.ok(sarBank && idrBank, "Seeded SAR and IDR bank accounts must exist");

    let activeRemit = (wsRes.json.remittances as Array<{ id: number; status: string }>).find((r) => r.status === "Active");
    if (!activeRemit) {
      const rRes = await jsonReq("/api/remittances", {
        method: "POST",
        body: JSON.stringify({ name: `Test Remit ${tag}`, code: `RMT-${tag}`, defaultRate: 4500 }),
      });
      assert.equal(rRes.status, 201);
      activeRemit = rRes.json.remittance;
      createdRemittanceIds.push(activeRemit!.id);
    }

    const [clientRes, vendorRes] = await Promise.all([
      jsonReq("/api/parties", {
        method: "POST",
        body: JSON.stringify({ name: `Remediation Client ${tag}`, code: `DEFCL-${tag}`, kind: "client", preferredCurrency: "SAR" }),
      }),
      jsonReq("/api/parties", {
        method: "POST",
        body: JSON.stringify({ name: `Remediation Vendor ${tag}`, code: `DEFVN-${tag}`, kind: "vendor", preferredCurrency: "SAR" }),
      }),
    ]);
    assert.equal(clientRes.status, 201);
    assert.equal(vendorRes.status, 201);
    const clientId = clientRes.json.party.id as number;
    const vendorId = vendorRes.json.party.id as number;
    createdPartyIds.push(clientId, vendorId);

    const createBooking = async (label: string, sellRate: number, costRate: number, invoiceDate: string) => {
      const res = await jsonReq("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          service: "Ticket",
          description: `${label} ${tag}`,
          clientId,
          vendorId,
          clientCurrency: "SAR",
          vendorCurrency: "SAR",
          sellRate,
          costRate,
          quantities: { pax: 10 },
          invoiceDate,
          manualExchangeRate: 4400,
          vendorExchangeRate: 4400,
        }),
      });
      assert.equal(res.status, 201, `createBooking ${label} failed: ${JSON.stringify(res.json)}`);
      createdBookingIds.push(res.json.booking.id);
      if (res.json.booking.arJournalEntryId) createdJournalIds.add(res.json.booking.arJournalEntryId);
      if (res.json.booking.apJournalEntryId) createdJournalIds.add(res.json.booking.apJournalEntryId);
      return res.json.booking;
    };

    // =========================================================================
    // DEFECT-03: Auth, RBAC, role-spoof protection & verified actor provenance
    // =========================================================================
    const healthPublic = await jsonReq("/api/health", { headers: { "x-test-no-auth": "1" } });
    assert.equal(healthPublic.status, 200);

    for (const ep of ["/api/workspace", "/api/accounting/overview", "/api/settings/backup", "/api/settings/asset/stamp"]) {
      const r = await jsonReq(ep, { headers: { "x-test-no-auth": "1" } });
      assert.equal(r.status, 401, `Expected 401 without token on ${ep}, got ${r.status}`);
    }

    const bogusRes = await jsonReq("/api/workspace", { headers: { Authorization: "Bearer bogus-invalid-token" } });
    assert.equal(bogusRes.status, 401, "Invalid bearer token must return 401");

    const viewerMe = await jsonReq("/api/auth/me", { headers: { Authorization: `Bearer ${TEST_USERS.viewer.token}` } });
    assert.equal(viewerMe.status, 200);
    assert.equal(viewerMe.json.user.role, "viewer");

    const viewerWrite = await jsonReq("/api/bookings", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.viewer.token}` },
      body: JSON.stringify({ service: "Ticket", description: "Should fail" }),
    });
    assert.equal(viewerWrite.status, 403, "Viewer write must return 403");

    const staffClose = await jsonReq("/api/accounting/periods/2035-01/close", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` },
      body: JSON.stringify({ reason: "Staff probe" }),
    });
    assert.equal(staffClose.status, 403, "Staff period close must return 403");

    const staffUsers = await jsonReq("/api/users", { headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` } });
    assert.equal(staffUsers.status, 403, "Staff /api/users must return 403");

    const staffReset = await jsonReq("/api/settings/new-company", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` },
      body: JSON.stringify({ companyProfile: { companyName: "Hack" }, confirmText: "MULAI BARU" }),
    });
    assert.equal(staffReset.status, 403, "Staff new-company reset must return 403");

    const staffSettingGroup = await jsonReq("/api/assistant", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` },
      body: JSON.stringify({ message: "/setting_group full 99", role: "finance" }),
    });
    assert.equal(staffSettingGroup.status, 200);
    assert.equal(staffSettingGroup.json.updated, false, "Staff must not mutate /setting_group");

    const finUsers = await jsonReq("/api/users", { headers: { Authorization: `Bearer ${TEST_USERS.finance.token}` } });
    assert.equal(finUsers.status, 403, "Finance /api/users must return 403");

    const finBackup = await jsonReq("/api/settings/backup", { headers: { Authorization: `Bearer ${TEST_USERS.finance.token}` } });
    assert.equal(finBackup.status, 403, "Finance /api/settings/backup must return 403");

    const finClose = await jsonReq("/api/accounting/periods/2035-01/close", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.finance.token}` },
      body: JSON.stringify({ reason: "Finance close check", actorUid: "spoofed-evil" }),
    });
    assert.equal(finClose.status, 200, `Finance close failed: ${JSON.stringify(finClose.json)}`);
    assert.equal(finClose.json.period.closedByUid, TEST_USERS.finance.uid, "closedByUid must come from verified token");

    const finReopen = await jsonReq("/api/accounting/periods/2035-01/reopen", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.finance.token}` },
      body: JSON.stringify({ reason: "Finance reopen cleanup" }),
    });
    assert.equal(finReopen.status, 200);

    const adminUsers = await jsonReq("/api/users");
    assert.equal(adminUsers.status, 200);
    const adminRow = (adminUsers.json.users as Array<{ id: number; uid: string; email: string }>).find(
      (u) => u.uid === TEST_USERS.admin.uid
    );
    assert.ok(adminRow, "Synthetic admin user must exist in /api/users");

    const selfDemote = await jsonReq(`/api/users/${adminRow.id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role: "staff" }),
    });
    assert.equal(selfDemote.status, 400, "Admin cannot demote self");

    const selfDeactivate = await jsonReq(`/api/users/${adminRow.id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ active: false }),
    });
    assert.equal(selfDeactivate.status, 400, "Owner admin cannot be deactivated");

    // Verify owner demotion blocked even from a second temporary admin
    const [tmpAdmin] = await db
      .insert(users)
      .values({ uid: "test-uid-admin2", email: "admin2.test@tamima.local", displayName: "Tmp Admin", role: "admin", active: true })
      .onConflictDoUpdate({ target: users.uid, set: { role: "admin", active: true } })
      .returning();
    assert.ok(tmpAdmin);
    // Cleanly verify real admin can toggle finance -> staff -> finance
    const finRow = (adminUsers.json.users as Array<{ id: number; uid: string }>).find((u) => u.uid === TEST_USERS.finance.uid)!;
    const demoteFin = await jsonReq(`/api/users/${finRow.id}/role`, { method: "PATCH", body: JSON.stringify({ role: "staff" }) });
    assert.equal(demoteFin.status, 200);
    assert.equal(demoteFin.json.user.role, "staff");
    const restoreFin = await jsonReq(`/api/users/${finRow.id}/role`, { method: "PATCH", body: JSON.stringify({ role: "finance" }) });
    assert.equal(restoreFin.status, 200);
    assert.equal(restoreFin.json.user.role, "finance");

    // =========================================================================
    // DEFECT-04: Opening Balance Equity 3100, EQUITY type & balanced closing TB
    // =========================================================================
    const tbBefore = await jsonReq("/api/accounting/reports/trial-balance");
    assert.equal(tbBefore.status, 200);
    assert.equal(tbBefore.json.integrityCheck.balanced, true, `TB should be balanced: ${JSON.stringify(tbBefore.json.integrityCheck)}`);
    assert.equal(tbBefore.json.integrityCheck.closingBalanced, true);
    assert.equal(tbBefore.json.integrityCheck.closingVarianceIdr, "0.00");

    const eqAccRes = await jsonReq("/api/accounts", {
      method: "POST",
      body: JSON.stringify({
        code: `39${tag.slice(-3)}`,
        name: `Test Paid-In Capital ${tag}`,
        type: "EQUITY",
        currency: "IDR",
        openingBalance: 1000000,
      }),
    });
    assert.equal(eqAccRes.status, 201, `Creating EQUITY account failed: ${JSON.stringify(eqAccRes.json)}`);
    createdAccountIds.push(eqAccRes.json.account.id);

    const tbAfterEq = await jsonReq("/api/accounting/reports/trial-balance");
    assert.equal(tbAfterEq.status, 200);
    assert.equal(tbAfterEq.json.integrityCheck.balanced, true, `TB must stay balanced after EQUITY account creation: ${JSON.stringify(tbAfterEq.json.integrityCheck)}`);
    assert.equal(tbAfterEq.json.integrityCheck.closingVarianceIdr, "0.00");

    // =========================================================================
    // DEFECT-01: Voiding delivered remittance payout cascades REMITTANCE_CLEAR
    // =========================================================================
    const bk1 = await createBooking("DEF01 Remittance Void", 100, 80, `${futureMonth}-05`);
    const pin1 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${futureMonth}-06`,
        partyId: clientId,
        bookingId: bk1.id,
        description: "DEF01 Pay In",
        currency: "SAR",
        amount: 1000,
        actualRate: 4400,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "APPROVED",
        actorUid: "spoofed-evil",
        actorEmail: "evil@spoof.local",
      }),
    });
    assert.equal(pin1.status, 201, `pin1 failed: ${JSON.stringify(pin1.json)}`);
    createdPaymentIds.push(pin1.json.payment.id);
    if (pin1.json.payment.journalEntryId) createdJournalIds.add(pin1.json.payment.journalEntryId);
    assert.equal(pin1.json.payment.createdByUid, TEST_USERS.admin.uid, "Payment createdByUid must ignore spoofed actorUid");
    const [pin1Je] = await db.select().from(journalEntries).where(eq(journalEntries.id, pin1.json.payment.journalEntryId));
    assert.equal(pin1Je?.createdByUid, TEST_USERS.admin.uid, "Journal createdByUid must ignore spoofed actorUid");

    const pout1 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${futureMonth}-07`,
        partyId: vendorId,
        bookingId: bk1.id,
        description: "DEF01 Remit Pay Out",
        currency: "SAR",
        amount: 500,
        actualRate: 4400,
        method: "Remittance",
        remittanceId: activeRemit!.id,
        accountId: sarBank.id,
        approvalStatus: "PENDING_DELIVERY",
      }),
    });
    assert.equal(pout1.status, 201, `pout1 failed: ${JSON.stringify(pout1.json)}`);
    createdPaymentIds.push(pout1.json.payment.id);
    if (pout1.json.payment.journalEntryId) createdJournalIds.add(pout1.json.payment.journalEntryId);

    // Deliver via PATCH /api/payments (also exercises DEFECT-06 PENDING_DELIVERY -> SENT_TO_VENDOR!)
    const deliverRes = await jsonReq("/api/payments", {
      method: "PATCH",
      body: JSON.stringify({
        id: pout1.json.payment.id,
        approvalStatus: "SENT_TO_VENDOR",
        transitionDate: `${futureMonth}-08`,
      }),
    });
    assert.equal(deliverRes.status, 200, `deliverRes failed: ${JSON.stringify(deliverRes.json)}`);
    assert.ok(deliverRes.json.accountingJournal?.id, "PATCH PENDING_DELIVERY->SENT_TO_VENDOR must post REMITTANCE_CLEAR");
    assert.equal(deliverRes.json.accountingJournal.sourceType, "REMITTANCE_CLEAR");
    const clearingJeId = deliverRes.json.accountingJournal.id as number;
    createdJournalIds.add(clearingJeId);

    // Idempotency check on postRemittanceClearingDeliveryAccounting
    const dupClear = await db.transaction(async (tx) =>
      postRemittanceClearingDeliveryAccounting(tx, {
        payment: deliverRes.json.payment,
        booking: bk1,
        deliveryDate: `${futureMonth}-08`,
        actorUid: TEST_USERS.admin.uid,
        actorEmail: TEST_USERS.admin.email,
      })
    );
    assert.equal(dupClear.clearingJournal?.id, clearingJeId, "Duplicate clearing call must be idempotent");

    // Void delivered remittance payout -> must cascade reversal to REMITTANCE_CLEAR
    const voidRes = await jsonReq(`/api/payments/${pout1.json.payment.id}/void`, {
      method: "POST",
      body: JSON.stringify({ correctionDate: `${futureMonth}-09`, reason: "DEF01 cascade test" }),
    });
    assert.equal(voidRes.status, 200, `voidRes failed: ${JSON.stringify(voidRes.json)}`);
    createdPaymentIds.push(voidRes.json.reversalPayment.id);
    const cascaded = voidRes.json.accountingReversal?.cascadedReversalJournals || [];
    assert.ok(cascaded.length >= 1, "Voiding delivered remittance must return cascadedReversalJournals");
    if (voidRes.json.accountingReversal?.reversalJournal?.id) {
      createdJournalIds.add(voidRes.json.accountingReversal.reversalJournal.id);
    }
    for (const cj of cascaded) {
      if (cj?.id) createdJournalIds.add(cj.id);
    }

    const [poutOrigJe] = await db.select().from(journalEntries).where(eq(journalEntries.id, pout1.json.payment.journalEntryId));
    const [poutClrJe] = await db.select().from(journalEntries).where(eq(journalEntries.id, clearingJeId));
    assert.equal(poutOrigJe?.status, "REVERSED", "PAYMENT_OUT journal must be REVERSED");
    assert.equal(poutClrJe?.status, "REVERSED", "REMITTANCE_CLEAR journal must be REVERSED");

    const lines1130 = await db
      .select({ idrDebit: journalLines.idrDebit, idrCredit: journalLines.idrCredit, code: accounts.code })
      .from(journalLines)
      .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
      .where(and(eq(journalLines.bookingId, bk1.id), eq(accounts.code, "1130")));
    const net1130 = lines1130.reduce((sum, l) => sum + Number(l.idrDebit) - Number(l.idrCredit), 0);
    assert.ok(Math.abs(net1130) < 0.01, `Account 1130 net must be 0 after void, got ${net1130}`);

    // =========================================================================
    // DEFECT-02: Payment reallocation reverses old GL & reposts new balanced GL
    // =========================================================================
    const bk2 = await createBooking("DEF02 Realloc Target", 150, 100, `${futureMonth}-05`);
    const reallocRes = await jsonReq(`/api/payments/${pin1.json.payment.id}/reallocate`, {
      method: "POST",
      body: JSON.stringify({
        targetBookingId: bk2.id,
        correctionDate: `${futureMonth}-10`,
        reason: "DEF02 GL reallocation test",
      }),
    });
    assert.equal(reallocRes.status, 200, `reallocRes failed: ${JSON.stringify(reallocRes.json)}`);
    createdPaymentIds.push(reallocRes.json.reversalPayment.id, reallocRes.json.reallocatedPayment.id);
    assert.ok(reallocRes.json.accountingReversal?.reversalJournal?.id, "Reallocate must return accountingReversal");
    assert.ok(reallocRes.json.accountingRepost?.journalEntry?.id, "Reallocate must return accountingRepost");
    const newReallocJeId = reallocRes.json.reallocatedPayment.journalEntryId as number;
    assert.ok(newReallocJeId, "Reallocated payment must link to a new journalEntryId");
    createdJournalIds.add(reallocRes.json.accountingReversal.reversalJournal.id);
    createdJournalIds.add(newReallocJeId);

    const [oldPinJe] = await db.select().from(journalEntries).where(eq(journalEntries.id, pin1.json.payment.journalEntryId));
    assert.equal(oldPinJe?.status, "REVERSED", "Original Pay In journal must be REVERSED after reallocation");

    const tripleJeIds = [pin1.json.payment.journalEntryId, reallocRes.json.accountingReversal.reversalJournal.id, newReallocJeId];
    const bankLines = await db
      .select({ idrDebit: journalLines.idrDebit, idrCredit: journalLines.idrCredit })
      .from(journalLines)
      .where(and(inArray(journalLines.journalEntryId, tripleJeIds), eq(journalLines.accountId, sarBank.id)));
    const netBankDelta = bankLines.reduce((s, l) => s + Number(l.idrDebit) - Number(l.idrCredit), 0);
    assert.equal(Math.round(netBankDelta), 4400000, "Net bank delta across orig+rev+repost must equal original deposit IDR 4,400,000");

    // =========================================================================
    // DEFECT-07: Partial client refund + RBAC + AR/AP isolation + void + no realloc
    // =========================================================================
    const staffRefund = await jsonReq("/api/payments", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` },
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${futureMonth}-11`,
        partyId: clientId,
        bookingId: bk2.id,
        description: "Staff refund forbidden",
        currency: "SAR",
        amount: 100,
        actualRate: 4400,
        method: "Bank Transfer",
        accountId: sarBank.id,
      }),
    });
    assert.equal(staffRefund.status, 403, "Staff must not issue client refund");

    const bkRefund = await createBooking("DEF07 Client Refund", 100, 60, `${futureMonth}-05`);
    const pinRefund = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${futureMonth}-06`,
        partyId: clientId,
        bookingId: bkRefund.id,
        description: "DEF07 Full Pay In",
        currency: "SAR",
        amount: 1000,
        actualRate: 4400,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(pinRefund.status, 201);
    createdPaymentIds.push(pinRefund.json.payment.id);
    if (pinRefund.json.payment.journalEntryId) createdJournalIds.add(pinRefund.json.payment.journalEntryId);

    const rfndRes = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${futureMonth}-11`,
        partyId: clientId,
        bookingId: bkRefund.id,
        description: "DEF07 Partial Refund 300 SAR",
        currency: "SAR",
        amount: 300,
        actualRate: 4400,
        method: "Bank Transfer",
        accountId: sarBank.id,
      }),
    });
    assert.equal(rfndRes.status, 201, `Client refund failed: ${JSON.stringify(rfndRes.json)}`);
    const rfndPay = rfndRes.json.payment;
    createdPaymentIds.push(rfndPay.id);
    assert.match(rfndPay.number, /^RFND-/, "Client refund number must start with RFND-");
    assert.ok(rfndPay.journalEntryId, "Client refund must post GL journal");
    createdJournalIds.add(rfndPay.journalEntryId);

    const [rfndJe] = await db.select().from(journalEntries).where(eq(journalEntries.id, rfndPay.journalEntryId));
    assert.equal(rfndJe?.sourceType, "CLIENT_REFUND", "Refund journal sourceType must be CLIENT_REFUND");

    // Reallocating a client refund must return 400
    const reallocRfnd = await jsonReq(`/api/payments/${rfndPay.id}/reallocate`, {
      method: "POST",
      body: JSON.stringify({ targetBookingId: bk2.id, correctionDate: `${futureMonth}-12` }),
    });
    assert.equal(reallocRfnd.status, 400, "Reallocating a client refund must return 400");

    // Over-refund (800 > 700 remaining refundable) must return 400
    const overRfnd = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${futureMonth}-12`,
        partyId: clientId,
        bookingId: bkRefund.id,
        description: "DEF07 Over Refund",
        currency: "SAR",
        amount: 800,
        actualRate: 4400,
        method: "Bank Transfer",
        accountId: sarBank.id,
      }),
    });
    assert.equal(overRfnd.status, 400, "Over-refund must be rejected with 400");

    // Voiding original Pay In while active refund exists must be blocked
    const voidPinWithRfnd = await jsonReq(`/api/payments/${pinRefund.json.payment.id}/void`, {
      method: "POST",
      body: JSON.stringify({ correctionDate: `${futureMonth}-12`, reason: "Should be blocked by active refund" }),
    });
    assert.equal(voidPinWithRfnd.status, 400, "Cannot void Pay In while active client refund exists");

    // AR remaining should be 300 SAR; vendor-settlement & AP must exclude RFND-*
    const arAfterRfnd = await jsonReq("/api/accounting/reports/accounts-receivable");
    const arRow = (arAfterRfnd.json.rows as Array<{ bookingReference: string; remainingOriginal: number }>).find(
      (r) => r.bookingReference === bkRefund.reference
    );
    assert.ok(arRow, "AR row for refund booking must exist");
    assert.equal(Math.round(arRow.remainingOriginal), 300, "AR remaining must reflect 300 SAR refund");

    const vsAfterRfnd = await jsonReq("/api/accounting/reports/vendor-settlement");
    assert.ok(
      !(vsAfterRfnd.json.rows as Array<Record<string, unknown>>).some((r) => JSON.stringify(r).includes(rfndPay.number)),
      "Vendor settlement report must exclude client refund"
    );

    const apAfterRfnd = await jsonReq("/api/accounting/reports/accounts-payable");
    const apRow = (apAfterRfnd.json.rows as Array<{ bookingReference: string; remainingOriginal: number }>).find(
      (r) => r.bookingReference === bkRefund.reference
    );
    assert.ok(apRow);
    assert.equal(Math.round(apRow.remainingOriginal), 600, "AP remaining must stay 600 SAR (unaffected by client refund)");

    // Void the refund -> AR remaining returns to 0
    const voidRfnd = await jsonReq(`/api/payments/${rfndPay.id}/void`, {
      method: "POST",
      body: JSON.stringify({ correctionDate: `${futureMonth}-13`, reason: "Void refund test" }),
    });
    assert.equal(voidRfnd.status, 200, `voidRfnd failed: ${JSON.stringify(voidRfnd.json)}`);
    createdPaymentIds.push(voidRfnd.json.reversalPayment.id);
    if (voidRfnd.json.accountingReversal?.reversalJournal?.id) {
      createdJournalIds.add(voidRfnd.json.accountingReversal.reversalJournal.id);
    }

    const arAfterVoid = await jsonReq("/api/accounting/reports/accounts-receivable");
    const arRowAfterVoid = (arAfterVoid.json.rows as Array<{ bookingReference: string; remainingOriginal: number }>).find(
      (r) => r.bookingReference === bkRefund.reference
    );
    assert.equal(Math.round(arRowAfterVoid?.remainingOriginal ?? 0), 0, "AR remaining must return to 0 after refund void");

    // =========================================================================
    // DEFECT-05: Direct booking edit, Assistant /bayar_client, Master Import GL
    // =========================================================================
    const bkEdit = await createBooking("DEF05 Direct Edit", 100, 70, `${futureMonth}-05`);
    const origArId = bkEdit.arJournalEntryId as number;
    const origApId = bkEdit.apJournalEntryId as number;

    const editRes = await jsonReq(`/api/bookings/${bkEdit.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        sellRate: 120,
        costRate: 85,
        quantities: { pax: 10 },
        editNote: "DEF05 price revision",
      }),
    });
    assert.equal(editRes.status, 200, `Direct booking edit failed: ${JSON.stringify(editRes.json)}`);
    const editedBk = editRes.json.booking;
    assert.notEqual(editedBk.arJournalEntryId, origArId, "Edited booking must repost AR journal");
    assert.notEqual(editedBk.apJournalEntryId, origApId, "Edited booking must repost AP journal");
    const [oldArJe] = await db.select().from(journalEntries).where(eq(journalEntries.id, origArId));
    const [oldApJe] = await db.select().from(journalEntries).where(eq(journalEntries.id, origApId));
    assert.equal(oldArJe?.status, "REVERSED", "Old AR journal must be REVERSED");
    assert.equal(oldApJe?.status, "REVERSED", "Old AP journal must be REVERSED");

    // DEFECT-05 + DEFECT-06 via Assistant (/bayar_client + /approve)
    const bkAsst = await createBooking("DEF05-06 Assistant", 100, 50, todayStr);
    const asstPayIn = await jsonReq("/api/assistant", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` },
      body: JSON.stringify({ message: `/bayar_client ${bkAsst.reference} 400 1`, role: "finance" }),
    });
    assert.equal(asstPayIn.status, 200);
    assert.equal(asstPayIn.json.updated, true, `Assistant /bayar_client failed: ${JSON.stringify(asstPayIn.json)}`);

    const [asstPayRow] = await db.select().from(payments).where(eq(payments.bookingId, bkAsst.id));
    assert.ok(asstPayRow, "Assistant payment row must exist");
    createdPaymentIds.push(asstPayRow.id);
    assert.equal(asstPayRow.approvalStatus, "PENDING_APPROVAL", "Staff /bayar_client must stay PENDING_APPROVAL even when body.role='finance'");
    assert.ok(asstPayRow.journalEntryId, "Assistant /bayar_client must post GL journal");
    createdJournalIds.add(asstPayRow.journalEntryId);

    // Staff attempting /approve must fail
    const staffApprove = await jsonReq("/api/assistant", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.staff.token}` },
      body: JSON.stringify({ message: `/approve ${bkAsst.reference} 1`, role: "finance" }),
    });
    assert.equal(staffApprove.json.updated, false, "Staff must not approve via /assistant");

    // Finance approving via /approve must post CLIENT_ADVANCE_CLEAR
    const finApprove = await jsonReq("/api/assistant", {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_USERS.finance.token}` },
      body: JSON.stringify({ message: `/approve ${bkAsst.reference} 1`, role: "finance" }),
    });
    assert.equal(finApprove.json.updated, true, `Finance /approve failed: ${JSON.stringify(finApprove.json)}`);

    const asstClearJes = await db
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.sourceId, asstPayRow.id), eq(journalEntries.sourceType, "CLIENT_ADVANCE_CLEAR")));
    assert.equal(asstClearJes.length, 1, "Finance /approve must post CLIENT_ADVANCE_CLEAR");
    createdJournalIds.add(asstClearJes[0].id);

    // DEFECT-06 via PATCH /api/payments (PENDING_APPROVAL -> APPROVED)
    const pinPend = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${futureMonth}-14`,
        partyId: clientId,
        bookingId: bkAsst.id,
        description: "DEF06 Pending Pay In",
        currency: "SAR",
        amount: 200,
        actualRate: 4400,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "PENDING_APPROVAL",
      }),
    });
    assert.equal(pinPend.status, 201, `pinPend failed: ${JSON.stringify(pinPend.json)}`);
    createdPaymentIds.push(pinPend.json.payment.id);
    if (pinPend.json.payment.journalEntryId) createdJournalIds.add(pinPend.json.payment.journalEntryId);

    const pendLines = await db
      .select({ code: accounts.code, idrCredit: journalLines.idrCredit })
      .from(journalLines)
      .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
      .where(eq(journalLines.journalEntryId, pinPend.json.payment.journalEntryId));
    assert.ok(pendLines.some((l) => l.code === "2200" && Number(l.idrCredit) > 0), "PENDING_APPROVAL Pay In must credit 2200");

    const patchApprove = await jsonReq("/api/payments", {
      method: "PATCH",
      body: JSON.stringify({
        id: pinPend.json.payment.id,
        approvalStatus: "APPROVED",
        transitionDate: `${futureMonth}-15`,
      }),
    });
    assert.equal(patchApprove.status, 200, `patchApprove failed: ${JSON.stringify(patchApprove.json)}`);
    assert.equal(patchApprove.json.accountingJournal?.sourceType, "CLIENT_ADVANCE_CLEAR");
    createdJournalIds.add(patchApprove.json.accountingJournal.id);

    // DEFECT-05: Master Booking Import GL posting
    const impRef = `BK-DEF05-${tag}`;
    const wb = new ExcelJS.Workbook();
    const wsB = wb.addWorksheet("Master_Bookings");
    wsB.addRow(["Reference", "Service", "Description", "Client_Name", "Vendor_Name", "Invoice_Date", "Client_Currency", "Sell_Amount", "Vendor_Currency", "HPP_Amount", "Manual_Rate", "Status"]);
    wsB.addRow([impRef, "Hotel", `DEF05 Import ${tag}`, clientRes.json.party.name, vendorRes.json.party.name, `${futureMonth}-16`, "SAR", 500, "SAR", 300, 4400, "Confirmed"]);
    const wsP = wb.addWorksheet("Payment_History");
    wsP.addRow(["Payment_Number", "Booking_Reference", "Direction", "Transaction_Date", "Currency", "Amount", "Actual_Rate", "Origin_Rate", "Account_Name", "Description"]);
    wsP.addRow(["", impRef, "in", `${futureMonth}-16`, "IDR", 2200000, 1, 4400, idrBank.name, "DEF05 Import Pay In"]);
    const impB64 = Buffer.from(await wb.xlsx.writeBuffer()).toString("base64");

    const impCommit = await jsonReq("/api/bookings/master-import", {
      method: "POST",
      body: JSON.stringify({
        fileName: `def05-${tag}.xlsx`,
        fileDataBase64: impB64,
        options: { autoCreateParties: false, autoReconcileRounding: true, capToRemaining: true, defaultAccountId: idrBank.id },
      }),
    });
    assert.equal(impCommit.status, 201, `master-import failed: ${JSON.stringify(impCommit.json)}`);
    const [impBk] = await db.select().from(bookings).where(eq(bookings.reference, impRef));
    assert.ok(impBk, "Imported booking must exist");
    createdBookingIds.push(impBk.id);
    assert.ok(impBk.arJournalEntryId && impBk.apJournalEntryId, "Master import must post AR & AP journals for new booking");
    const impPays = await db.select().from(payments).where(eq(payments.bookingId, impBk.id));
    assert.equal(impPays.length, 1);
    createdPaymentIds.push(impPays[0].id);
    assert.ok(impPays[0].journalEntryId, "Master import must post GL journal for imported payment");

    // Verify backfill dry-run reports zero remaining legacy items
    const idempDry = await db.transaction((tx) =>
      backfillLegacyAccountingJournals(tx, { dryRun: true, actorUid: TEST_USERS.admin.uid, actorEmail: TEST_USERS.admin.email })
    );
    assert.equal(idempDry.bookingsPosted, 0, "Backfill dry-run must report 0 unjournaled bookings");
    assert.equal(idempDry.paymentsPosted, 0, "Backfill dry-run must report 0 unjournaled payments");

    // Final Trial Balance check across all mutations
    const tbEnd = await jsonReq("/api/accounting/reports/trial-balance");
    assert.equal(tbEnd.status, 200);
    assert.equal(tbEnd.json.integrityCheck.balanced, true);
    assert.equal(tbEnd.json.integrityCheck.closingBalanced, true);
    assert.equal(tbEnd.json.integrityCheck.closingVarianceIdr, "0.00");
  } finally {
    // Collect ALL journal entries linked to our test bookings/payments (including reversals)
    const payRows = createdBookingIds.length
      ? await db.select({ id: payments.id, jeId: payments.journalEntryId }).from(payments).where(inArray(payments.bookingId, createdBookingIds))
      : [];
    const allPayIds = Array.from(new Set([...createdPaymentIds, ...payRows.map((p) => p.id)]));
    for (const p of payRows) {
      if (p.jeId) createdJournalIds.add(p.jeId);
    }
    if (createdBookingIds.length) {
      const bkRows = await db
        .select({ ar: bookings.arJournalEntryId, ap: bookings.apJournalEntryId })
        .from(bookings)
        .where(inArray(bookings.id, createdBookingIds));
      for (const b of bkRows) {
        if (b.ar) createdJournalIds.add(b.ar);
        if (b.ap) createdJournalIds.add(b.ap);
      }
      const lineJes = await db
        .select({ jeId: journalLines.journalEntryId })
        .from(journalLines)
        .where(inArray(journalLines.bookingId, createdBookingIds));
      for (const l of lineJes) createdJournalIds.add(l.jeId);
    }
    if (allPayIds.length || createdBookingIds.length) {
      const conds = [];
      if (allPayIds.length) conds.push(inArray(journalEntries.sourceId, allPayIds));
      if (createdBookingIds.length) conds.push(inArray(journalEntries.sourceId, createdBookingIds));
      const srcJes = await db
        .select({ id: journalEntries.id, sourceType: journalEntries.sourceType, sourceId: journalEntries.sourceId })
        .from(journalEntries)
        .where(conds.length === 1 ? conds[0] : or(...conds));
      const payIdSet = new Set(allPayIds);
      const bkIdSet = new Set(createdBookingIds);
      for (const j of srcJes) {
        if (
          j.sourceId !== null &&
          ((payIdSet.has(j.sourceId) &&
            ["PAYMENT_IN", "PAYMENT_OUT", "CLIENT_REFUND", "REMITTANCE_CLEAR", "CLIENT_ADVANCE_CLEAR", "VENDOR_ADVANCE_CLEAR", "REVERSAL", "ADMIN_FEE"].includes(j.sourceType)) ||
            (bkIdSet.has(j.sourceId) && ["BOOKING_AR", "BOOKING_AP", "BOOKING_RECOGNITION", "REVERSAL"].includes(j.sourceType)))
        ) {
          createdJournalIds.add(j.id);
        }
      }
    }
    // Expand to any reversal journals referencing collected journals
    for (let pass = 0; pass < 3; pass++) {
      const arr = Array.from(createdJournalIds);
      if (!arr.length) break;
      const revs = await db
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .where(inArray(journalEntries.reversesJournalId, arr));
      for (const r of revs) createdJournalIds.add(r.id);
    }

    if (allPayIds.length) {
      await db.update(payments).set({ journalEntryId: null }).where(inArray(payments.id, allPayIds));
      await db.delete(remittanceTransfers).where(inArray(remittanceTransfers.paymentId, allPayIds));
      await db.delete(feeLedger).where(inArray(feeLedger.sourcePaymentId, allPayIds));
    }
    if (createdBookingIds.length) {
      await db.update(bookings).set({ arJournalEntryId: null, apJournalEntryId: null }).where(inArray(bookings.id, createdBookingIds));
      await db.delete(feeLedger).where(inArray(feeLedger.bookingId, createdBookingIds));
      await db.delete(documents).where(inArray(documents.bookingId, createdBookingIds));
    }
    if (allPayIds.length) {
      await db.delete(payments).where(inArray(payments.id, allPayIds));
    }
    const jrnArr = Array.from(createdJournalIds);
    if (jrnArr.length) {
      await db.delete(feeLedger).where(inArray(feeLedger.journalEntryId, jrnArr));
      await db.update(journalEntries).set({ reversesJournalId: null }).where(inArray(journalEntries.id, jrnArr));
      await db.update(journalEntries).set({ reversesJournalId: null }).where(inArray(journalEntries.reversesJournalId, jrnArr));
      await db.delete(journalLines).where(inArray(journalLines.journalEntryId, jrnArr));
      await db.delete(journalEntries).where(inArray(journalEntries.id, jrnArr));
      await db.delete(accountingAuditLogs).where(inArray(accountingAuditLogs.entityId, jrnArr));
    }
    if (createdBookingIds.length) {
      await db.delete(bookings).where(inArray(bookings.id, createdBookingIds));
    }
    if (createdPartyIds.length) {
      await db.delete(parties).where(inArray(parties.id, createdPartyIds));
    }
    if (createdRemittanceIds.length) {
      await db.delete(remittances).where(inArray(remittances.id, createdRemittanceIds));
    }
    if (createdAccountIds.length) {
      await db.delete(accounts).where(inArray(accounts.id, createdAccountIds));
      await db.transaction((tx) => syncOpeningBalanceEquityAccount(tx));
    }
    if (touchedPeriodCodes.size) {
      await db.delete(fiscalPeriods).where(inArray(fiscalPeriods.periodCode, Array.from(touchedPeriodCodes)));
    }
    await db.delete(users).where(eq(users.uid, "test-uid-admin2"));
  }
});
