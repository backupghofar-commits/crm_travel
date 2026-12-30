import "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db, pool } from "../src/db/index.ts";
import {
  accounts as accountsTable,
  accountingAuditLogs as auditLogsTable,
  bankStatementLines as stmtLinesTable,
  bankStatements as stmtsTable,
  bookings as bookingsTable,
  documents as documentsTable,
  feeLedger as feeLedgerTable,
  fiscalPeriods as fiscalPeriodsTable,
  fxRates as fxRatesTable,
  fxRevaluations as fxRevalTable,
  journalEntries as journalEntriesTable,
  journalLines as journalLinesTable,
  parties as partiesTable,
  payments as paymentsTable,
  remittanceTransfers as transfersTable,
} from "../src/db/schema.ts";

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
    json = text;
  }
  return { status: res.status, json, headers: res.headers };
}

test.after(async () => {
  await pool.end();
});

test("PHASE 5 END-TO-END: Booking AR/AP recognition, Advances, Remittance Clearing, Immutable Journals, Period Locks, Realized vs Unrealized FX, Bank Recon & 10 Financial Reports", async () => {
  const createdPartyIds: number[] = [];
  const createdBookingIds: number[] = [];
  const createdPaymentIds: number[] = [];
  const createdStatementIds: number[] = [];
  const createdJournalIds = new Set<number>();
  const touchedPeriodCodes = new Set<string>(["2029-11", "2029-12"]);
  const testDate = "2029-11-15";

  try {
    // 1. Setup Client, Vendor, Remittance, and Bank Account IDs
    const cRes = await jsonReq("/api/parties", {
      method: "POST",
      body: JSON.stringify({
        name: "PT Phase5 Travel Test",
        kind: "client",
        code: `P5C-${Date.now().toString().slice(-5)}`,
        preferredCurrency: "SAR",
      }),
    });
    assert.equal(cRes.status, 201);
    const clientId = cRes.json.party.id;
    createdPartyIds.push(clientId);

    const vRes = await jsonReq("/api/parties", {
      method: "POST",
      body: JSON.stringify({
        name: "Al-Haramain Phase5 Hotel Vendor",
        kind: "vendor",
        code: `P5V-${Date.now().toString().slice(-5)}`,
        preferredCurrency: "SAR",
      }),
    });
    assert.equal(vRes.status, 201);
    const vendorId = vRes.json.party.id;
    createdPartyIds.push(vendorId);

    const wsRes = await jsonReq("/api/workspace");
    assert.equal(wsRes.status, 200);
    const idrBank = wsRes.json.accounts.find((a: any) => a.code === "1200" || (a.type === "ASSET" && a.currency === "IDR"));
    const sarBank = wsRes.json.accounts.find((a: any) => a.code === "1210" || (a.type === "ASSET" && a.currency === "SAR"));
    const activeRemit = wsRes.json.remittances.find((r: any) => r.status === "Active");
    assert.ok(idrBank, "IDR bank account required");
    assert.ok(sarBank, "SAR bank account required");

    // 2. Create Booking -> automatic AR (1110/4100) & AP/COGS (5100/2110) recognition
    // Sell: SAR 1,000 @ 4,300 = IDR 4,300,000 | HPP: SAR 800 @ 4,300 = IDR 3,440,000
    const bkRes = await jsonReq("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        service: "Hotel",
        description: "Phase5 Automated Accounting Hotel Package",
        clientId,
        vendorId,
        clientCurrency: "SAR",
        vendorCurrency: "SAR",
        sellRate: 1000,
        costRate: 800,
        quantities: { rooms: 1, nights: 1 },
        invoiceDate: testDate,
        manualExchangeRate: 4300,
        vendorExchangeRate: 4300,
      }),
    });
    assert.equal(bkRes.status, 201, `Booking creation failed: ${JSON.stringify(bkRes.json)}`);
    const booking = bkRes.json.booking;
    createdBookingIds.push(booking.id);
    assert.ok(booking.arJournalEntryId, "Booking must auto-post AR recognition journal");
    assert.ok(booking.apJournalEntryId, "Booking must auto-post AP/COGS recognition journal");
    createdJournalIds.add(booking.arJournalEntryId);
    createdJournalIds.add(booking.apJournalEntryId);

    // 3. Post Client Pay In with FX gain (1,000 SAR @ 4,350 = IDR 4,350,000 vs contract 4,300 -> Realized FX Gain IDR 50,000)
    const pinRes = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: "2029-11-16",
        partyId: clientId,
        bookingId: booking.id,
        description: "Pelunasan Client SAR via Bank SAR",
        currency: "SAR",
        amount: 1000,
        actualRate: 4350,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(pinRes.status, 201, `Pay In failed: ${JSON.stringify(pinRes.json)}`);
    const pinPay = pinRes.json.payment;
    createdPaymentIds.push(pinPay.id);
    assert.ok(pinPay.journalEntryId);
    createdJournalIds.add(pinPay.journalEntryId);

    // Verify 7110 Realized FX Gain line exists on Pay In journal
    const pinLines = await db
      .select({ code: accountsTable.code, idrCredit: journalLinesTable.idrCredit })
      .from(journalLinesTable)
      .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
      .where(eq(journalLinesTable.journalEntryId, pinPay.journalEntryId));
    const realizedGainLine = pinLines.find((l) => l.code === "7110");
    assert.ok(realizedGainLine, "Pay In settlement variance must credit 7110 Realized FX Gain");
    assert.equal(Number(realizedGainLine.idrCredit), 50000);

    // 4. Post Remittance Pay Out in PENDING_DELIVERY -> debits 1130 REMITTANCE_CLEARING
    // Gross 800 SAR @ 4,320 with IDR 100,000 COMPANY fee -> Bank outflow IDR 3,456,000 + fee 100,000
    if (activeRemit) {
      const poutRes = await jsonReq("/api/payments", {
        method: "POST",
        body: JSON.stringify({
          direction: "out",
          transactionDate: "2029-11-17",
          partyId: vendorId,
          bookingId: booking.id,
          description: "Remittance ke Vendor Makkah via Partner",
          currency: "SAR",
          amount: 800,
          actualRate: 4320,
          method: "Remittance",
          accountId: sarBank.id,
          remittanceId: activeRemit.id,
          approvalStatus: "PENDING_DELIVERY",
          adminFee: 100000,
          adminFeeCurrency: "IDR",
          adminFeeRate: 1,
          feeBearer: "COMPANY",
          evidenceRef: "RMT-WIRE-P5-001",
          idempotencyKey: `P5-RMT-FEE-${Date.now()}`,
        }),
      });
      assert.equal(poutRes.status, 201, `Remittance Pay Out failed: ${JSON.stringify(poutRes.json)}`);
      const poutPay = poutRes.json.payment;
      createdPaymentIds.push(poutPay.id);
      assert.ok(poutPay.journalEntryId);
      createdJournalIds.add(poutPay.journalEntryId);

      // Confirm 1130 REMITTANCE_CLEARING was debited
      const poutLines = await db
        .select({ code: accountsTable.code, idrDebit: journalLinesTable.idrDebit })
        .from(journalLinesTable)
        .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
        .where(eq(journalLinesTable.journalEntryId, poutPay.journalEntryId));
      const clearingDebit = poutLines.find((l) => l.code === "1130");
      assert.ok(clearingDebit && Number(clearingDebit.idrDebit) === 3456000, "PENDING_DELIVERY Pay Out must debit 1130 Remittance Clearing");

      // Confirm delivery on /api/transfers -> should post REMITTANCE_CLEAR clearing 1130 -> 2110 AP + FX
      const [leg] = await db
        .select()
        .from(transfersTable)
        .where(eq(transfersTable.paymentId, poutPay.id));
      assert.ok(leg, "Remittance transfer leg must exist");
      const clearRes = await jsonReq("/api/transfers", {
        method: "PATCH",
        body: JSON.stringify({
          id: leg.id,
          status: "SUCCESS",
          confirmedDate: "2029-11-18",
          recipientName: "Hotel Treasury",
        }),
      });
      assert.equal(clearRes.status, 200, `Confirm delivery failed: ${JSON.stringify(clearRes.json)}`);
      const [clearJrn] = await db
        .select()
        .from(journalEntriesTable)
        .where(eq(journalEntriesTable.sourceId, poutPay.id));
      const allSrcJrns = await db
        .select()
        .from(journalEntriesTable)
        .where(eq(journalEntriesTable.sourceId, poutPay.id));
      for (const sj of allSrcJrns) createdJournalIds.add(sj.id);
      assert.ok(
        allSrcJrns.some((j) => j.sourceType === "REMITTANCE_CLEAR"),
        "Confirming remittance delivery must post REMITTANCE_CLEAR journal clearing 1130 to 2110 AP"
      );
      void clearJrn;
    }

    // 5. Manual Journal validation + Immutability enforcement + Reversal
    const unbalRes = await jsonReq("/api/accounting/journals", {
      method: "POST",
      body: JSON.stringify({
        entryDate: "2029-11-20",
        description: "Invalid unbalanced entry",
        lines: [
          { accountCode: "5910", txCurrency: "IDR", fxRate: 1, txDebit: 100000, txCredit: 0 },
          { accountCode: "1200", txCurrency: "IDR", fxRate: 1, txDebit: 0, txCredit: 90000 },
        ],
      }),
    });
    assert.equal(unbalRes.status, 400, "Unbalanced manual journal must be rejected");

    const manRes = await jsonReq("/api/accounting/journals", {
      method: "POST",
      body: JSON.stringify({
        entryDate: "2029-11-20",
        description: "Phase5 Manual Balanced Accrual Adjustment",
        lines: [
          { accountCode: "5910", txCurrency: "IDR", fxRate: 1, txDebit: 250000, txCredit: 0 },
          { accountCode: "1200", txCurrency: "IDR", fxRate: 1, txDebit: 0, txCredit: 250000 },
        ],
      }),
    });
    assert.equal(manRes.status, 201, `Manual balanced journal failed: ${JSON.stringify(manRes.json)}`);
    const manualJrnId = manRes.json.journalEntry.id;
    createdJournalIds.add(manualJrnId);

    // Block PATCH/PUT/DELETE on posted journal
    for (const method of ["PATCH", "PUT", "DELETE"] as const) {
      const blockRes = await jsonReq(`/api/accounting/journals/${manualJrnId}`, {
        method,
        body: JSON.stringify({ description: "Silent tamper attempt" }),
      });
      assert.equal(blockRes.status, 409, `${method} on posted journal must be rejected with 409`);
      assert.equal(blockRes.json.code, "JOURNAL_IMMUTABLE");
    }

    // Reverse journal cleanly (no silent edit)
    const revRes = await jsonReq(`/api/accounting/journals/${manualJrnId}/reverse`, {
      method: "POST",
      body: JSON.stringify({
        reversalDate: "2029-11-21",
        reason: "Koreksi accrual Phase 5 via contra entry",
      }),
    });
    assert.equal(revRes.status, 201, `Journal reversal failed: ${JSON.stringify(revRes.json)}`);
    const revJrnId = revRes.json.reversalJournal.id;
    createdJournalIds.add(revJrnId);
    assert.equal(revRes.json.originalJournal.status, "REVERSED");

    // Double reversal must be blocked
    const dupRevRes = await jsonReq(`/api/accounting/journals/${manualJrnId}/reverse`, {
      method: "POST",
      body: JSON.stringify({ reversalDate: "2029-11-21", reason: "Second attempt" }),
    });
    assert.equal(dupRevRes.status, 409);

    // 6. Period-End Unrealized FX Revaluation (separately from Realized FX 7110/7120 -> posts 7210/7220)
    const revalRes = await jsonReq("/api/accounting/fx-revaluation", {
      method: "POST",
      body: JSON.stringify({
        revaluationDate: "2029-11-30",
        usdClosingRate: 16400,
        sarClosingRate: 4400,
        autoReverseNextMonth: true,
      }),
    });
    assert.equal(revalRes.status, 201, `FX Revaluation failed: ${JSON.stringify(revalRes.json)}`);
    if (revalRes.json.journalEntry?.id) createdJournalIds.add(revalRes.json.journalEntry.id);
    if (revalRes.json.autoReversalJournal?.id) createdJournalIds.add(revalRes.json.autoReversalJournal.id);

    // Verify period-end revaluation posted to 7210/7220 (Unrealized), NOT 7110/7120
    if (revalRes.json.journalEntry?.id) {
      const fxuLines = await db
        .select({ code: accountsTable.code })
        .from(journalLinesTable)
        .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
        .where(eq(journalLinesTable.journalEntryId, revalRes.json.journalEntry.id));
      assert.ok(
        fxuLines.some((l) => l.code === "7210" || l.code === "7220"),
        "Unrealized FX Revaluation must use 7210/7220 accounts"
      );
      assert.ok(
        !fxuLines.some((l) => l.code === "7110" || l.code === "7120"),
        "Unrealized FX Revaluation must NEVER post to Realized FX 7110/7120"
      );
    }

    // 7. Fiscal Period Lock & Reopen control
    const closeRes = await jsonReq("/api/accounting/periods/2029-11/close", {
      method: "POST",
      body: JSON.stringify({ reason: "Close Nov 2029 after revaluation" }),
    });
    assert.equal(closeRes.status, 200, `Period close failed: ${JSON.stringify(closeRes.json)}`);
    assert.equal(closeRes.json.period.status, "CLOSED");

    const lockedPostRes = await jsonReq("/api/accounting/journals", {
      method: "POST",
      body: JSON.stringify({
        entryDate: "2029-11-25",
        description: "Attempt into closed period",
        lines: [
          { accountCode: "5910", txCurrency: "IDR", fxRate: 1, txDebit: 10000, txCredit: 0 },
          { accountCode: "1200", txCurrency: "IDR", fxRate: 1, txDebit: 0, txCredit: 10000 },
        ],
      }),
    });
    assert.equal(lockedPostRes.status, 409);
    assert.equal(lockedPostRes.json.code, "FISCAL_PERIOD_CLOSED");

    const reopenRes = await jsonReq("/api/accounting/periods/2029-11/reopen", {
      method: "POST",
      body: JSON.stringify({ reason: "Test cleanup reopen" }),
    });
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.json.period.status, "OPEN");

    // 8. Bank Reconciliation Workflow: upload CSV statement -> auto-match SAR Pay In -> book bank fee -> finalize
    const stmtMonth = "2029-11";
    const uniqSuffix = Date.now().toString().slice(-4);
    // Clean any pre-existing test statement on same account+month
    const existingStmt = await db
      .select({ id: stmtsTable.id })
      .from(stmtsTable)
      .where(eq(stmtsTable.statementMonth, stmtMonth));
    if (existingStmt.length > 0) {
      await db.delete(stmtsTable).where(inArray(stmtsTable.id, existingStmt.map((s) => s.id)));
    }

    // Use a dedicated fresh IDR Bank Account for deterministic variance=0 bank reconciliation test
    const testBankRes = await jsonReq("/api/accounts", {
      method: "POST",
      body: JSON.stringify({
        code: `129${uniqSuffix.slice(-2)}`,
        name: `Bank Test Recon ${uniqSuffix}`,
        type: "ASSET",
        currency: "IDR",
        openingBalance: 0,
      }),
    });
    assert.equal(testBankRes.status, 201);
    const reconBankId = testBankRes.json.account.id;
    const reconBankCode = testBankRes.json.account.code;

    // Post an IDR manual receipt into this fresh test bank account (IDR 5,000,000 deposit)
    const depJrnRes = await jsonReq("/api/accounting/journals", {
      method: "POST",
      body: JSON.stringify({
        entryDate: "2029-11-10",
        description: "Test Recon Deposit",
        lines: [
          { accountCode: reconBankCode, txCurrency: "IDR", fxRate: 1, txDebit: 5000000, txCredit: 0 },
          { accountCode: "2200", txCurrency: "IDR", fxRate: 1, txDebit: 0, txCredit: 5000000 },
        ],
      }),
    });
    assert.equal(depJrnRes.status, 201);
    createdJournalIds.add(depJrnRes.json.journalEntry.id);

    // Upload CSV statement with 5,000,000 credit deposit and 25,000 debit unbooked bank fee -> ending balance = 4,975,000
    const stmtRes = await jsonReq("/api/accounting/bank-reconciliations", {
      method: "POST",
      body: JSON.stringify({
        accountId: reconBankId,
        statementMonth: stmtMonth,
        openingBalance: 0,
        closingBalance: 4975000,
        csvText: [
          "date,reference,description,debit,credit",
          "2029-11-10,DEP-P5,Setoran Client Recon,0,5000000",
          "2029-11-28,BANK-FEE-P5,Biaya Admin Bulanan Bank,25000,0",
        ].join("\n"),
      }),
    });
    assert.equal(stmtRes.status, 201, `Create bank statement failed: ${JSON.stringify(stmtRes.json)}`);
    const stmtId = stmtRes.json.statement.id;
    createdStatementIds.push(stmtId);

    const autoRes = await jsonReq(`/api/accounting/bank-reconciliations/${stmtId}/auto-match`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert.equal(autoRes.status, 200);
    assert.equal(autoRes.json.matchedCount, 1, "Deposit of 5,000,000 must auto-match");

    const feeLine = stmtRes.json.lines.find((l: any) => Number(l.debit) === 25000);
    assert.ok(feeLine);
    const bookFeeRes = await jsonReq(`/api/accounting/bank-reconciliations/${stmtId}/book-fee`, {
      method: "POST",
      body: JSON.stringify({ lineId: feeLine.id, feeAccountCode: "5910" }),
    });
    assert.equal(bookFeeRes.status, 201, `Book bank fee failed: ${JSON.stringify(bookFeeRes.json)}`);
    createdJournalIds.add(bookFeeRes.json.journalEntry.id);

    const finRes = await jsonReq(`/api/accounting/bank-reconciliations/${stmtId}/finalize`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert.equal(finRes.status, 200, `Finalize reconciliation failed: ${JSON.stringify(finRes.json)}`);
    assert.equal(finRes.json.statement.status, "RECONCILED");
    assert.equal(Number(finRes.json.variance), 0, "Finalized variance must be exact 0");

    // 9. Verify all 10 Financial Reports & XLSX export
    const requiredReports = [
      "client-payment",
      "vendor-settlement",
      "admin-fee",
      "general-ledger",
      "trial-balance",
      "accounts-receivable",
      "accounts-payable",
      "fx-gain-loss",
      "bank-reconciliation",
      "booking-profitability",
    ];

    for (const rpt of requiredReports) {
      const rRes = await jsonReq(`/api/accounting/reports/${rpt}`);
      assert.equal(rRes.status, 200, `Report ${rpt} failed with status ${rRes.status}`);
      assert.equal(rRes.json.reportType, rpt);
      assert.equal(rRes.json.functionalCurrency, "IDR");
      assert.ok(Array.isArray(rRes.json.columns) && rRes.json.columns.length > 0);
      assert.ok(Array.isArray(rRes.json.rows));
    }

    const tbRes = await jsonReq("/api/accounting/reports/trial-balance");
    assert.equal(tbRes.json.integrityCheck.balanced, true, "Trial Balance period debit must equal period credit");

    const fxRptRes = await jsonReq("/api/accounting/reports/fx-gain-loss");
    const hasRealizedRow = fxRptRes.json.rows.some((r: any) => r.fxCategory === "REALIZED");
    assert.ok(hasRealizedRow, "FX Gain/Loss report must contain REALIZED FX entries");

    const xlsxRes = await fetch(`${BASE}/api/accounting/reports/trial-balance/export.xlsx`);
    assert.equal(xlsxRes.status, 200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.ok(xlsxBuf.length > 1000, "XLSX buffer must be non-empty");
    assert.equal(xlsxBuf.subarray(0, 2).toString("utf8"), "PK", "XLSX output must be valid ZIP/OpenXML container");

    // 10. MANDATORY GLOBAL INVARIANT: Assert Debit === Credit for EVERY journal_entry in the DB!
    const allDbJournals = await db.select({ id: journalEntriesTable.id, journalNumber: journalEntriesTable.journalNumber }).from(journalEntriesTable);
    const allDbLines = await db
      .select({
        journalEntryId: journalLinesTable.journalEntryId,
        idrDebit: journalLinesTable.idrDebit,
        idrCredit: journalLinesTable.idrCredit,
      })
      .from(journalLinesTable);

    const sumsByJrn = new Map<number, { debitCents: number; creditCents: number }>();
    for (const ln of allDbLines) {
      const slot = sumsByJrn.get(ln.journalEntryId) || { debitCents: 0, creditCents: 0 };
      slot.debitCents += Math.round(Number(ln.idrDebit) * 100);
      slot.creditCents += Math.round(Number(ln.idrCredit) * 100);
      sumsByJrn.set(ln.journalEntryId, slot);
    }

    for (const j of allDbJournals) {
      const sum = sumsByJrn.get(j.id) || { debitCents: 0, creditCents: 0 };
      assert.equal(
        sum.debitCents,
        sum.creditCents,
        `Journal ${j.journalNumber} (#${j.id}) violated Debit = Credit! Debit=${sum.debitCents}c Credit=${sum.creditCents}c`
      );
    }

    // Cleanup temporary test bank account at end
    await db.update(journalLinesTable).set({ accountId: idrBank.id }).where(eq(journalLinesTable.accountId, reconBankId));
    await db.update(feeLedgerTable).set({ allocationAccountId: idrBank.id }).where(eq(feeLedgerTable.allocationAccountId, reconBankId));
    if (stmtId) {
      await db.delete(stmtLinesTable).where(eq(stmtLinesTable.statementId, stmtId));
      await db.delete(stmtsTable).where(eq(stmtsTable.id, stmtId));
    }
    await db.delete(accountsTable).where(eq(accountsTable.id, reconBankId));
  } finally {
    // Thorough cleanup in FK-safe order
    if (createdStatementIds.length > 0) {
      await db.delete(stmtLinesTable).where(inArray(stmtLinesTable.statementId, createdStatementIds));
      await db.delete(stmtsTable).where(inArray(stmtsTable.id, createdStatementIds));
    }
    if (createdPaymentIds.length > 0) {
      await db.update(paymentsTable).set({ journalEntryId: null }).where(inArray(paymentsTable.id, createdPaymentIds));
      await db.delete(transfersTable).where(inArray(transfersTable.paymentId, createdPaymentIds));
      await db.delete(feeLedgerTable).where(inArray(feeLedgerTable.sourcePaymentId, createdPaymentIds));
    }
    if (createdBookingIds.length > 0) {
      await db.delete(feeLedgerTable).where(inArray(feeLedgerTable.bookingId, createdBookingIds));
      await db.delete(documentsTable).where(inArray(documentsTable.bookingId, createdBookingIds));
      await db.delete(paymentsTable).where(inArray(paymentsTable.bookingId, createdBookingIds));
    }
    if (createdPaymentIds.length > 0) {
      await db.delete(paymentsTable).where(inArray(paymentsTable.id, createdPaymentIds));
    }
    const jrnArr = Array.from(createdJournalIds);
    if (jrnArr.length > 0) {
      await db.delete(fxRevalTable).where(inArray(fxRevalTable.journalEntryId, jrnArr));
      await db.delete(feeLedgerTable).where(inArray(feeLedgerTable.journalEntryId, jrnArr));
      await db.update(journalEntriesTable).set({ reversesJournalId: null }).where(inArray(journalEntriesTable.id, jrnArr));
      await db.update(journalEntriesTable).set({ reversesJournalId: null }).where(inArray(journalEntriesTable.reversesJournalId, jrnArr));
      await db.delete(journalLinesTable).where(inArray(journalLinesTable.journalEntryId, jrnArr));
      await db.delete(journalEntriesTable).where(inArray(journalEntriesTable.id, jrnArr));
    }
    if (createdBookingIds.length > 0) {
      await db.delete(journalLinesTable).where(inArray(journalLinesTable.bookingId, createdBookingIds));
      await db.delete(bookingsTable).where(inArray(bookingsTable.id, createdBookingIds));
    }
    if (createdPartyIds.length > 0) {
      await db.delete(partiesTable).where(inArray(partiesTable.id, createdPartyIds));
    }
    await db.delete(fxRatesTable).where(inArray(fxRatesTable.effectiveDate, ["2029-11-30"]));
    await db.delete(fiscalPeriodsTable).where(inArray(fiscalPeriodsTable.periodCode, Array.from(touchedPeriodCodes)));
    // Clean audit logs referencing synthetic future entries
    if (jrnArr.length > 0) {
      await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, jrnArr));
    }
  }
});
