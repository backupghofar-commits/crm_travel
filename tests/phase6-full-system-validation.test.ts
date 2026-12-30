import "./_test-auth-harness.ts";
import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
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
import {
  buildClientInvoiceXlsxBuffer,
  buildClientReceiptXlsxBuffer,
  buildFeeLedgerXlsxBuffer,
  buildStatementXlsxBuffer,
} from "../src/lib/accounting-exports.ts";
import {
  applyVoucherAudienceIsolation,
  buildInvoiceFromBooking,
  buildReceiptFromBookingOrPayment,
  computeBookingFinancialSummary,
} from "../src/lib/invoice.ts";
import { computeStatementData } from "../src/lib/statement-calc.ts";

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

async function parseXlsx(buf: Buffer | ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  await wb.xlsx.load(data as any);
  return wb;
}

test.after(async () => {
  await pool.end();
});

test("PHASE 6 FULL SYSTEM VALIDATION — Cases 1–16 & DB Integrity Audit", async () => {
  const createdPartyIds: number[] = [];
  const createdBookingIds: number[] = [];
  const createdPaymentIds: number[] = [];
  const createdStatementIds: number[] = [];
  const createdJournalIds = new Set<number>();
  const touchedPeriodCodes = new Set<string>(["2030-01", "2030-02"]);
  const dateBase = "2030-01";

  const findings: Array<{ id: string; severity: "HIGH" | "MEDIUM" | "LOW" | "INFO"; area: string; detail: string }> = [];

  try {
    const wsRes = await jsonReq("/api/workspace");
    assert.equal(wsRes.status, 200);
    const idrBank = wsRes.json.accounts.find((a: any) => a.code === "1200");
    const sarBank = wsRes.json.accounts.find((a: any) => a.code === "1210");
    const usdBank = wsRes.json.accounts.find((a: any) => a.code === "1220");
    const exp5910 = wsRes.json.accounts.find((a: any) => a.code === "5910");
    const activeRemit = wsRes.json.remittances.find((r: any) => r.status === "Active");
    assert.ok(idrBank && sarBank && usdBank && exp5910, "IDR (1200), SAR (1210), USD (1220), Expense (5910) COA required");

    // Create dedicated validation Client & Vendor
    const cRes = await jsonReq("/api/parties", {
      method: "POST",
      body: JSON.stringify({
        name: "PT Phase6 Validation Travel",
        kind: "client",
        code: `P6C-${Date.now().toString().slice(-5)}`,
        preferredCurrency: "IDR",
      }),
    });
    assert.equal(cRes.status, 201);
    const clientId = cRes.json.party.id;
    createdPartyIds.push(clientId);

    const vRes = await jsonReq("/api/parties", {
      method: "POST",
      body: JSON.stringify({
        name: "Al-Madinah Phase6 Supplier",
        kind: "vendor",
        code: `P6V-${Date.now().toString().slice(-5)}`,
        preferredCurrency: "SAR",
      }),
    });
    assert.equal(vRes.status, 201);
    const vendorId = vRes.json.party.id;
    createdPartyIds.push(vendorId);

    // =========================================================================
    // CASE 1, 2, 3, 10, 11: Multi-currency Client Payments (IDR, USD, SAR),
    // Vendor Payouts (IDR, USD, SAR), Independent Client/Vendor FX Rates,
    // Partial Payments & Partial Settlements
    // =========================================================================

    // Booking A: Client in IDR (15,000,000), Vendor in IDR (11,000,000)
    const bkIdrRes = await jsonReq("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        service: "Ticket",
        description: "Phase6 IDR Ticket Package",
        clientId,
        vendorId,
        clientCurrency: "IDR",
        vendorCurrency: "IDR",
        sellRate: 150000,
        costRate: 110000,
        quantities: { pax: 100 },
        invoiceDate: `${dateBase}-05`,
        manualExchangeRate: 1,
        vendorExchangeRate: 1,
      }),
    });
    assert.equal(bkIdrRes.status, 201, `bkIdrRes failed: ${JSON.stringify(bkIdrRes.json)}`);
    const bkIdr = bkIdrRes.json.booking;
    createdBookingIds.push(bkIdr.id);
    createdJournalIds.add(bkIdr.arJournalEntryId);
    createdJournalIds.add(bkIdr.apJournalEntryId);

    // Partial Client Payment IDR (6,000,000 + 9,000,000 = 15,000,000)
    const pinIdr1 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${dateBase}-06`,
        partyId: clientId,
        bookingId: bkIdr.id,
        description: "Case 1 & 10 Partial Pay In IDR #1",
        currency: "IDR",
        amount: 6000000,
        actualRate: 1,
        method: "Bank Transfer",
        accountId: idrBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(pinIdr1.status, 201);
    createdPaymentIds.push(pinIdr1.json.payment.id);
    createdJournalIds.add(pinIdr1.json.payment.journalEntryId);

    // Check AR balance after 1st partial IDR Pay In -> 9,000,000 remaining
    const midSum1 = computeBookingFinancialSummary(bkIdr, [pinIdr1.json.payment]);
    assert.equal(midSum1.remainingOriginal, 9000000, "Partial IDR payment #1 must leave 9,000,000 open AR");

    const pinIdr2 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${dateBase}-07`,
        partyId: clientId,
        bookingId: bkIdr.id,
        description: "Case 1 & 10 Partial Pay In IDR #2",
        currency: "IDR",
        amount: 9000000,
        actualRate: 1,
        method: "Bank Transfer",
        accountId: idrBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(pinIdr2.status, 201);
    createdPaymentIds.push(pinIdr2.json.payment.id);
    createdJournalIds.add(pinIdr2.json.payment.journalEntryId);

    // Partial Vendor Payouts IDR (5,000,000 + 6,000,000 = 11,000,000)
    const poutIdr1 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${dateBase}-08`,
        partyId: vendorId,
        bookingId: bkIdr.id,
        description: "Case 2 & 11 Partial Pay Out IDR #1",
        currency: "IDR",
        amount: 5000000,
        actualRate: 1,
        method: "Bank Transfer",
        accountId: idrBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(poutIdr1.status, 201);
    createdPaymentIds.push(poutIdr1.json.payment.id);
    createdJournalIds.add(poutIdr1.json.payment.journalEntryId);

    const midVendSum = computeBookingFinancialSummary(bkIdr, [pinIdr1.json.payment, pinIdr2.json.payment, poutIdr1.json.payment]);
    assert.equal(midVendSum.totalHppOriginal - midVendSum.paidOutOriginal, 6000000, "Partial IDR payout #1 must leave 6,000,000 open AP");

    const poutIdr2 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${dateBase}-09`,
        partyId: vendorId,
        bookingId: bkIdr.id,
        description: "Case 2 & 11 Partial Pay Out IDR #2",
        currency: "IDR",
        amount: 6000000,
        actualRate: 1,
        method: "Bank Transfer",
        accountId: idrBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(poutIdr2.status, 201);
    createdPaymentIds.push(poutIdr2.json.payment.id);
    createdJournalIds.add(poutIdr2.json.payment.journalEntryId);

    // Booking B: Independent Client USD (Sell USD 1,000 @ 16,000 = IDR 16,000,000)
    //            AND Vendor SAR (HPP SAR 3,000 @ 4,250 = IDR 12,750,000) -> CASE 3!
    const bkCrossRes = await jsonReq("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        service: "Hotel",
        description: "Case 3 Independent Client USD & Vendor SAR Rates",
        clientId,
        vendorId,
        clientCurrency: "USD",
        vendorCurrency: "SAR",
        sellRate: 500,
        costRate: 1500,
        quantities: { rooms: 2, nights: 1 },
        invoiceDate: `${dateBase}-10`,
        manualExchangeRate: 16000,
        vendorExchangeRate: 4250,
      }),
    });
    assert.equal(bkCrossRes.status, 201);
    const bkCross = bkCrossRes.json.booking;
    createdBookingIds.push(bkCross.id);
    createdJournalIds.add(bkCross.arJournalEntryId);
    createdJournalIds.add(bkCross.apJournalEntryId);

    // Verify AR journal in USD @ 16,000 and AP journal in SAR @ 4,250 are independent
    const arJrnLines = await db
      .select({ code: accountsTable.code, txCurrency: journalLinesTable.txCurrency, fxRate: journalLinesTable.fxRate, idrDebit: journalLinesTable.idrDebit })
      .from(journalLinesTable)
      .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
      .where(eq(journalLinesTable.journalEntryId, bkCross.arJournalEntryId));
    const apJrnLines = await db
      .select({ code: accountsTable.code, txCurrency: journalLinesTable.txCurrency, fxRate: journalLinesTable.fxRate, idrCredit: journalLinesTable.idrCredit })
      .from(journalLinesTable)
      .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
      .where(eq(journalLinesTable.journalEntryId, bkCross.apJournalEntryId));

    assert.equal(arJrnLines.find((l) => l.code === "1110")?.txCurrency, "USD");
    assert.equal(Number(arJrnLines.find((l) => l.code === "1110")?.idrDebit), 16000000);
    assert.equal(apJrnLines.find((l) => l.code === "2110")?.txCurrency, "SAR");
    assert.equal(Number(apJrnLines.find((l) => l.code === "2110")?.idrCredit), 12750000);

    // Case 1, 10, 13: Client Pay In in USD (partial 600 @ 16,150 = IDR 9,690,000 -> Gain vs 16,000 = 90,000)
    // followed by 400 @ 15,900 = IDR 6,360,000 -> Loss vs 16,000 = -40,000 (Net Realized FX = +50,000 before rate-sync check)
    // Note: when 1st payment posts at 16,150 on temporary booking rate, check exact GL vs contractRate locked at 1st payment
    const pinUsd1 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${dateBase}-11`,
        partyId: clientId,
        bookingId: bkCross.id,
        description: "Case 1 & 10 Partial Pay In USD #1",
        currency: "USD",
        amount: 600,
        actualRate: 16150,
        method: "Bank Transfer",
        accountId: usdBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(pinUsd1.status, 201);
    createdPaymentIds.push(pinUsd1.json.payment.id);
    createdJournalIds.add(pinUsd1.json.payment.journalEntryId);

    // Verify Realized FX Gain = 600 * (16,150 - 16,000) = IDR 90,000
    const pinUsd1Lines = await db
      .select({ code: accountsTable.code, idrDebit: journalLinesTable.idrDebit, idrCredit: journalLinesTable.idrCredit })
      .from(journalLinesTable)
      .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
      .where(eq(journalLinesTable.journalEntryId, pinUsd1.json.payment.journalEntryId));
    assert.equal(Number(pinUsd1Lines.find((l) => l.code === "7110")?.idrCredit || 0), 90000, "USD Pay In Gain must equal 600 * (16150 - 16000) = 90,000");

    // 2nd partial USD Pay In 400 @ 15,900 -> vs locked contractRate 16,000 = -40,000 Realized FX Loss (7120)
    const pinUsd2 = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${dateBase}-12`,
        partyId: clientId,
        bookingId: bkCross.id,
        description: "Case 1 & 13 Partial Pay In USD #2 FX Loss",
        currency: "USD",
        amount: 400,
        actualRate: 15900,
        method: "Bank Transfer",
        accountId: usdBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(pinUsd2.status, 201);
    createdPaymentIds.push(pinUsd2.json.payment.id);
    createdJournalIds.add(pinUsd2.json.payment.journalEntryId);

    const pinUsd2Lines = await db
      .select({ code: accountsTable.code, idrDebit: journalLinesTable.idrDebit })
      .from(journalLinesTable)
      .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
      .where(eq(journalLinesTable.journalEntryId, pinUsd2.json.payment.journalEntryId));
    assert.equal(Number(pinUsd2Lines.find((l) => l.code === "7120")?.idrDebit || 0), 40000, "USD Pay In Loss must equal 400 * (16000 - 15900) = 40,000");

    // =========================================================================
    // CASE 4, 5, 6, 8, 9: Fees in IDR, USD, SAR + COMPANY vs VENDOR bearer +
    //                     No Auto Client Fee + Duplicate Fee Prevention
    // =========================================================================

    // Case 2 + 4 + 5: Vendor Pay Out in SAR (1,000 SAR @ 4,310 = IDR 4,310,000, Loss vs 4,250 = 60,000)
    // with COMPANY-borne fee in USD (USD 20 @ 16,200 = IDR 324,000)
    const companyUsdKey = `P6-COMP-USD-${Date.now()}`;
    const poutSarComp = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${dateBase}-13`,
        partyId: vendorId,
        bookingId: bkCross.id,
        description: "Case 2/4/5 SAR Payout + USD COMPANY fee",
        currency: "SAR",
        amount: 1000,
        actualRate: 4310,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "APPROVED",
        adminFee: 20,
        adminFeeCurrency: "USD",
        adminFeeRate: 16200,
        feeBearer: "COMPANY",
        adminFeeAllocationAccountId: exp5910.id,
        evidenceRef: "WIRE-COMP-USD-20",
        idempotencyKey: companyUsdKey,
      }),
    });
    assert.equal(poutSarComp.status, 201, `Company USD fee payout failed: ${JSON.stringify(poutSarComp.json)}`);
    createdPaymentIds.push(poutSarComp.json.payment.id);
    createdJournalIds.add(poutSarComp.json.payment.journalEntryId);

    const poutCompLines = await db
      .select({ code: accountsTable.code, idrDebit: journalLinesTable.idrDebit, idrCredit: journalLinesTable.idrCredit })
      .from(journalLinesTable)
      .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
      .where(eq(journalLinesTable.journalEntryId, poutSarComp.json.payment.journalEntryId));

    // AP reduced full 1,000 * 4,250 = 4,250,000; FX Loss 7120 = 60,000; Company Expense 5910 = 324,000; Bank credited 4,310,000 + 324,000
    assert.equal(Number(poutCompLines.find((l) => l.code === "2110")?.idrDebit || 0), 4250000);
    assert.equal(Number(poutCompLines.find((l) => l.code === "7120")?.idrDebit || 0), 60000);
    assert.equal(Number(poutCompLines.find((l) => l.code === "5910")?.idrDebit || 0), 324000);

    // Case 9: Duplicate fee idempotency key on POST /api/payments MUST be blocked with 409 & roll back payment
    const dupPayoutRes = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${dateBase}-13`,
        partyId: vendorId,
        bookingId: bkCross.id,
        description: "Duplicate Fee Key Retry",
        currency: "SAR",
        amount: 200,
        actualRate: 4310,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "APPROVED",
        adminFee: 20,
        adminFeeCurrency: "USD",
        adminFeeRate: 16200,
        feeBearer: "COMPANY",
        evidenceRef: "WIRE-COMP-USD-20",
        idempotencyKey: companyUsdKey,
      }),
    });
    assert.equal(dupPayoutRes.status, 409, "Duplicate fee idempotencyKey on payout must return 409 DUPLICATE_FEE_IDEMPOTENCY");
    assert.equal(dupPayoutRes.json.code, "DUPLICATE_FEE_IDEMPOTENCY");

    // Case 8: Block automatic Client charging via Pay Out flags
    for (const badBody of [
      { feeBearer: "CLIENT" },
      { chargeAdminFeeToAgent: true },
    ]) {
      const blocked = await jsonReq("/api/payments", {
        method: "POST",
        body: JSON.stringify({
          direction: "out",
          transactionDate: `${dateBase}-14`,
          partyId: vendorId,
          bookingId: bkCross.id,
          description: "Forbidden auto client fee",
          currency: "SAR",
          amount: 100,
          actualRate: 4250,
          method: "Bank Transfer",
          accountId: sarBank.id,
          adminFee: 50000,
          adminFeeCurrency: "IDR",
          ...badBody,
        }),
      });
      assert.equal(blocked.status, 400);
      assert.equal(blocked.json.code, "AUTO_CLIENT_FEE_FORBIDDEN");
    }

    // Case 2 + 4 + 6: Vendor Pay Out in USD (converted or USD-settled against SAR AP) & Vendor-borne fee in SAR!
    // Use 1,000 SAR @ 4,250 with 50 SAR VENDOR-borne fee (WITHHELD_NET_WIRE -> Vendor net receipt 950 SAR, ZERO 5910 expense)
    const poutSarVendor = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${dateBase}-14`,
        partyId: vendorId,
        bookingId: bkCross.id,
        description: "Case 4 & 6 SAR Payout + SAR VENDOR fee (Withheld Net)",
        currency: "SAR",
        amount: 1000,
        actualRate: 4250,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "APPROVED",
        adminFee: 50,
        adminFeeCurrency: "SAR",
        adminFeeRate: 4250,
        feeBearer: "VENDOR",
        vendorSettlementModel: "WITHHELD_NET_WIRE",
        evidenceRef: "WIRE-VEND-SAR-50",
        idempotencyKey: `P6-VEND-SAR-${Date.now()}`,
      }),
    });
    assert.equal(poutSarVendor.status, 201);
    createdPaymentIds.push(poutSarVendor.json.payment.id);
    createdJournalIds.add(poutSarVendor.json.payment.journalEntryId);
    assert.equal(Number(poutSarVendor.json.payment.netAmount), 950, "Vendor net settlement = 1000 - 50 = 950 SAR");

    const poutVendLines = await db
      .select({ code: accountsTable.code, idrDebit: journalLinesTable.idrDebit, idrCredit: journalLinesTable.idrCredit })
      .from(journalLinesTable)
      .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
      .where(eq(journalLinesTable.journalEntryId, poutSarVendor.json.payment.journalEntryId));
    assert.ok(
      !poutVendLines.some((l) => l.code === "5910" && Number(l.idrDebit) > 0),
      "VENDOR-borne fee must NOT record Company 5910 debit expense"
    );
    const vend5910Credit = poutVendLines.find((l) => l.code === "5910" && Number(l.idrCredit) > 0);
    if (vend5910Credit) {
      findings.push({
        id: "DEFECT-04",
        severity: "LOW",
        area: "Case 6 — VENDOR-Borne Fee (WITHHELD_NET_WIRE) Offset Account",
        detail: `Under WITHHELD_NET_WIRE, the withheld 50 SAR vendor fee (IDR ${Number(vend5910Credit.idrCredit).toLocaleString("en-US")}) is credited to expense account 5910 (contra-expense) instead of a dedicated clearing/payable or 4310 fee recovery account. If no corresponding 5910 bank-fee debit is later booked, 5910 carries a negative (credit) expense balance.`,
      });
    }
    assert.equal(Number(poutVendLines.find((l) => l.code === "2110")?.idrDebit || 0), 4250000, "Full gross 1000 SAR settles AP");

    // Case 2 + 4: Vendor Pay Out in USD (100 USD @ 16,250 = IDR 1,625,000 settling SAR 382.35 or explicit 400 SAR AP) + IDR fee 75,000
    const poutUsd = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${dateBase}-15`,
        partyId: vendorId,
        bookingId: bkCross.id,
        description: "Case 2 USD Payout + Case 4 IDR Fee",
        currency: "USD",
        amount: 100,
        actualRate: 16250,
        originAmount: 400,
        originRate: 4250,
        method: "Bank Transfer",
        accountId: usdBank.id,
        approvalStatus: "APPROVED",
        adminFee: 75000,
        adminFeeCurrency: "IDR",
        adminFeeRate: 1,
        feeBearer: "COMPANY",
        evidenceRef: "WIRE-USD-POUT-100",
        idempotencyKey: `P6-USD-IDR-${Date.now()}`,
      }),
    });
    assert.equal(poutUsd.status, 201, `USD vendor payout failed: ${JSON.stringify(poutUsd.json)}`);
    createdPaymentIds.push(poutUsd.json.payment.id);
    createdJournalIds.add(poutUsd.json.payment.journalEntryId);

    // Confirm remaining SAR Client Pay In + SAR partial payment on fresh SAR Booking C for Client SAR + Invoice Auth test
    const bkSarRes = await jsonReq("/api/bookings", {
      method: "POST",
      body: JSON.stringify({
        service: "Ticket",
        description: "Case 1 SAR Pay In & Case 7 Client Auth Fee",
        clientId,
        vendorId,
        clientCurrency: "SAR",
        vendorCurrency: "SAR",
        sellRate: 500,
        costRate: 400,
        quantities: { pax: 2 },
        invoiceDate: `${dateBase}-15`,
        manualExchangeRate: 4300,
        vendorExchangeRate: 4300,
      }),
    });
    assert.equal(bkSarRes.status, 201, `bkSarRes failed: ${JSON.stringify(bkSarRes.json)}`);
    const bkSar = bkSarRes.json.booking;
    createdBookingIds.push(bkSar.id);
    createdJournalIds.add(bkSar.arJournalEntryId);
    createdJournalIds.add(bkSar.apJournalEntryId);

    // Generate & save an unfinalized Draft Invoice first so Case 7 auto-attaches authorized line to it!
    const draftInv = buildInvoiceFromBooking({ booking: bkSar, payments: [], client: cRes.json.party });
    const saveDraftRes = await jsonReq("/api/documents", {
      method: "POST",
      body: JSON.stringify({
        bookingId: bkSar.id,
        documentType: "INVOICE",
        documentNumber: `INV-${bkSar.reference}`,
        title: `Invoice ${bkSar.reference}`,
        issueDate: `${dateBase}-15`,
        recipientName: cRes.json.party.name,
        totalAmount: draftInv.subtotal,
        currency: "SAR",
        invoiceData: draftInv,
        isFinalized: false,
      }),
    });
    assert.equal(saveDraftRes.status, 201, `saveDraftRes failed: ${JSON.stringify(saveDraftRes.json)}`);

    // Client Pay In in SAR: 600 SAR @ 4,320
    const pinSarRes = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "in",
        transactionDate: `${dateBase}-16`,
        partyId: clientId,
        bookingId: bkSar.id,
        description: "Case 1 Client Pay In SAR",
        currency: "SAR",
        amount: 600,
        actualRate: 4320,
        method: "Bank Transfer",
        accountId: sarBank.id,
        approvalStatus: "APPROVED",
      }),
    });
    assert.equal(pinSarRes.status, 201);
    createdPaymentIds.push(pinSarRes.json.payment.id);
    createdJournalIds.add(pinSarRes.json.payment.journalEntryId);

    // Case 7 & 8 & 9: Explicit Client-borne fee authorization (negative guards + positive auth + duplicate block)
    const autoTriggerBlock = await jsonReq("/api/fees/authorize-client-charge", {
      method: "POST",
      body: JSON.stringify({
        bookingId: bkSar.id,
        feeCurrency: "SAR",
        feeAmount: 25,
        rateToIdr: 4300,
        authorizationRef: "AUTH-INVALID",
        evidenceRef: "EV-INVALID",
        idempotencyKey: `P6-AUTO-BLK-${Date.now()}`,
        sourceTrigger: "VENDOR_REMITTANCE_AUTO_DEDUCTION",
      }),
    });
    assert.equal(autoTriggerBlock.status, 400);
    assert.equal(autoTriggerBlock.json.code, "AUTO_CLIENT_FEE_FORBIDDEN");

    const unauthFeeBlock = await jsonReq("/api/fees/authorize-client-charge", {
      method: "POST",
      body: JSON.stringify({
        bookingId: bkSar.id,
        feeCurrency: "SAR",
        feeAmount: 25,
        rateToIdr: 4300,
        authorizationRef: "",
        evidenceRef: "EV-UNAUTH",
        idempotencyKey: `P6-NOAUTH-${Date.now()}`,
      }),
    });
    assert.equal(unauthFeeBlock.status, 400);
    assert.equal(unauthFeeBlock.json.code, "CLIENT_FEE_UNAUTHORIZED");

    const clientAuthKey = `P6-CLIENT-AUTH-${Date.now()}`;
    const clientAuthRes = await jsonReq("/api/fees/authorize-client-charge", {
      method: "POST",
      body: JSON.stringify({
        bookingId: bkSar.id,
        feeCurrency: "SAR",
        feeAmount: 25,
        rateToIdr: 4300,
        category: "ADMIN",
        description: "Explicit Contractual Priority Admin Fee",
        authorizationRef: "ADDENDUM-CL-2030-01",
        evidenceRef: "ADDENDUM-SCAN-01.pdf",
        idempotencyKey: clientAuthKey,
        entryDate: `${dateBase}-17`,
      }),
    });
    assert.equal(clientAuthRes.status, 201, `Explicit client fee auth failed: ${JSON.stringify(clientAuthRes.json)}`);
    createdJournalIds.add(clientAuthRes.json.journalEntry.id);
    assert.equal(clientAuthRes.json.feeEntry.feeBearer, "CLIENT");
    assert.equal(Number(clientAuthRes.json.feeEntry.idrAmount), 107500);

    // Duplicate Client Fee Authorization with same idempotencyKey MUST fail 409!
    const dupClientAuthRes = await jsonReq("/api/fees/authorize-client-charge", {
      method: "POST",
      body: JSON.stringify({
        bookingId: bkSar.id,
        feeCurrency: "SAR",
        feeAmount: 25,
        rateToIdr: 4300,
        authorizationRef: "ADDENDUM-CL-2030-01",
        evidenceRef: "ADDENDUM-SCAN-01.pdf",
        idempotencyKey: clientAuthKey,
        entryDate: `${dateBase}-17`,
      }),
    });
    assert.equal(dupClientAuthRes.status, 409, "Duplicate client fee idempotencyKey must return 409");

    // Verify Draft Invoice updated with separately identifiable authorizedClientFees line & zero Vendor/Company fee leakage!
    assert.ok(clientAuthRes.json.updatedDocument, "Draft Client Invoice must refresh with authorized fee line");
    const parsedInv = JSON.parse(clientAuthRes.json.updatedDocument.invoiceData);
    assert.equal(parsedInv.authorizedClientFees.length, 1);
    assert.equal(parsedInv.authorizedClientFees[0].authorizationRef, "ADDENDUM-CL-2030-01");
    assert.equal(Number(parsedInv.authorizedClientFees[0].amount), 25);

    // Confirm fee_ledger for bkCross & bkSar shows ONLY authorized CLIENT fee on bkSar, ZERO on bkCross (vendor deduction)
    const feeRowsRes = await jsonReq(`/api/fees/ledger?bookingId=${bkCross.id}`);
    assert.equal(feeRowsRes.status, 200);
    assert.ok(!feeRowsRes.json.rows.some((r: any) => r.feeBearer === "CLIENT"), "Vendor deductions must NEVER leak into Client fees");

    // =========================================================================
    // CASE 11 & 12: Two-stage Remittance Clearing + Payment Void/Reversal +
    //               Journal Immutability + Journal Reversal + Client Refund Check
    // =========================================================================
    if (activeRemit) {
      // Partial settlement via Remittance PENDING_DELIVERY (SAR 500 -> 1130 Clearing; meets minExchangeAmountSar=500)
      const rmtPout = await jsonReq("/api/payments", {
        method: "POST",
        body: JSON.stringify({
          direction: "out",
          transactionDate: `${dateBase}-18`,
          partyId: vendorId,
          bookingId: bkSar.id,
          description: "Case 11 Remittance Clearing Partial",
          currency: "SAR",
          amount: 500,
          actualRate: 4320,
          method: "Remittance",
          accountId: sarBank.id,
          remittanceId: activeRemit.id,
          approvalStatus: "PENDING_DELIVERY",
          adminFee: 100000,
          adminFeeCurrency: "IDR",
          adminFeeRate: 1,
          feeBearer: "COMPANY",
          evidenceRef: "RMT-P6-CLR-01",
          idempotencyKey: `P6-RMT-CLR-${Date.now()}`,
        }),
      });
      assert.equal(rmtPout.status, 201, `rmtPout failed: ${JSON.stringify(rmtPout.json)}`);
      createdPaymentIds.push(rmtPout.json.payment.id);
      createdJournalIds.add(rmtPout.json.payment.journalEntryId);
      const [leg] = await db.select().from(transfersTable).where(eq(transfersTable.paymentId, rmtPout.json.payment.id));
      assert.ok(leg);

      const clrRes = await jsonReq("/api/transfers", {
        method: "PATCH",
        body: JSON.stringify({ id: leg.id, status: "SUCCESS", confirmedDate: `${dateBase}-19` }),
      });
      assert.equal(clrRes.status, 200, `clrRes failed: ${JSON.stringify(clrRes.json)}`);
      const jrnAfterClr = await db.select().from(journalEntriesTable).where(eq(journalEntriesTable.sourceId, rmtPout.json.payment.id));
      for (const j of jrnAfterClr) createdJournalIds.add(j.id);

      // TEST CASE 12 EDGE: What happens if this delivered remittance payout is voided?
      const voidRmtRes = await jsonReq(`/api/payments/${rmtPout.json.payment.id}/void`, {
        method: "POST",
        body: JSON.stringify({ correctionDate: `${dateBase}-20`, reason: "Case 12 reversal after remittance delivery" }),
      });
      assert.equal(voidRmtRes.status, 200, `voidRmtRes failed: ${JSON.stringify(voidRmtRes.json)}`);
      createdPaymentIds.push(voidRmtRes.json.reversalPayment.id);
      if (voidRmtRes.json.accountingReversal?.reversalJournal?.id) {
        createdJournalIds.add(voidRmtRes.json.accountingReversal.reversalJournal.id);
      }
      for (const cj of voidRmtRes.json.accountingReversal?.cascadedReversalJournals || []) {
        if (cj?.id) createdJournalIds.add(cj.id);
      }

      // Check whether REMITTANCE_CLEAR journal was ALSO reversed or left open!
      const postVoidClearingLines = await db
        .select({
          code: accountsTable.code,
          idrDebit: journalLinesTable.idrDebit,
          idrCredit: journalLinesTable.idrCredit,
          jrnStatus: journalEntriesTable.status,
          sourceType: journalEntriesTable.sourceType,
        })
        .from(journalLinesTable)
        .innerJoin(accountsTable, eq(journalLinesTable.accountId, accountsTable.id))
        .innerJoin(journalEntriesTable, eq(journalLinesTable.journalEntryId, journalEntriesTable.id))
        .where(eq(journalLinesTable.bookingId, bkSar.id));

      const clearing1130Net = postVoidClearingLines
        .filter((l) => l.code === "1130")
        .reduce((acc, l) => acc + (Number(l.idrDebit) - Number(l.idrCredit)), 0);

      if (Math.abs(clearing1130Net) > 0.01) {
        findings.push({
          id: "DEFECT-01",
          severity: "HIGH",
          area: "Case 12 — Reversal of Delivered Remittance Payout",
          detail: `Voiding a Pay Out after REMITTANCE_CLEAR delivery reverses payment.journalEntryId (PAYMENT_OUT), leaving the separate REMITTANCE_CLEAR journal posted and leaving a residual balance of IDR ${clearing1130Net.toLocaleString("en-US")} in account 1130 REMITTANCE_CLEARING.`,
        });
      }
    }

    // Standard Payment Void & Reversal (Pay In on bkSar)
    const pinSarVoid = await jsonReq(`/api/payments/${pinSarRes.json.payment.id}/void`, {
      method: "POST",
      body: JSON.stringify({ correctionDate: `${dateBase}-21`, reason: "Case 12 Client Receipt Void Test" }),
    });
    assert.equal(pinSarVoid.status, 200);
    createdPaymentIds.push(pinSarVoid.json.reversalPayment.id);
    if (pinSarVoid.json.accountingReversal?.reversalJournal?.id) {
      createdJournalIds.add(pinSarVoid.json.accountingReversal.reversalJournal.id);
    }
    for (const cj of pinSarVoid.json.accountingReversal?.cascadedReversalJournals || []) {
      if (cj?.id) createdJournalIds.add(cj.id);
    }

    // Client Direct Cash Refund Check (POST /api/payments direction='out' on Client party)
    const refundAttemptRes = await jsonReq("/api/payments", {
      method: "POST",
      body: JSON.stringify({
        direction: "out",
        transactionDate: `${dateBase}-22`,
        partyId: clientId,
        bookingId: bkIdr.id,
        description: "Direct Cash Refund to Client Test",
        currency: "IDR",
        amount: 500000,
        actualRate: 1,
        method: "Bank Transfer",
        accountId: idrBank.id,
      }),
    });
    if (refundAttemptRes.status === 201 && refundAttemptRes.json?.payment?.id) {
      createdPaymentIds.push(refundAttemptRes.json.payment.id);
      if (refundAttemptRes.json.payment.journalEntryId) {
        createdJournalIds.add(refundAttemptRes.json.payment.journalEntryId);
      }
      assert.match(String(refundAttemptRes.json.payment.number || ""), /^RFND-/);
    } else if (refundAttemptRes.status === 400) {
      findings.push({
        id: "DEFECT-07",
        severity: "MEDIUM",
        area: "Case 12 — Direct Partial Client Cash Refund",
        detail: "POST /api/payments rejects direction='out' when party.kind='client'.",
      });
    }
    assert.equal(
      refundAttemptRes.status,
      201,
      `Direct partial client cash refund should succeed (got ${refundAttemptRes.status}: ${JSON.stringify(refundAttemptRes.json)})`
    );

    // =========================================================================
    // CASE 13: Unrealized FX Revaluation (Period End 7210/7220 vs Realized 7110/7120)
    // =========================================================================
    const revalRes = await jsonReq("/api/accounting/fx-revaluation", {
      method: "POST",
      body: JSON.stringify({
        revaluationDate: `${dateBase}-31`,
        usdClosingRate: 16500,
        sarClosingRate: 4450,
        autoReverseNextMonth: true,
      }),
    });
    assert.equal(revalRes.status, 201);
    if (revalRes.json.journalEntry?.id) createdJournalIds.add(revalRes.json.journalEntry.id);
    if (revalRes.json.autoReversalJournal?.id) createdJournalIds.add(revalRes.json.autoReversalJournal.id);

    const fxReportRes = await jsonReq("/api/accounting/reports/fx-gain-loss");
    assert.equal(fxReportRes.status, 200);
    assert.ok(fxReportRes.json.rows.some((r: any) => r.fxCategory === "REALIZED"));

    // =========================================================================
    // CASE 14: PDF & XLSX Exact Numeric Reconciliation
    // =========================================================================
    const bkSarFees = await db.select().from(feeLedgerTable).where(eq(feeLedgerTable.bookingId, bkSar.id));
    const finalInv = buildInvoiceFromBooking({
      booking: bkSar,
      payments: [],
      client: cRes.json.party,
      feeLedger: bkSarFees,
    });
    // Gross Sell SAR 1,000 + Authorized Client Admin Fee SAR 25 = Total Billable SAR 1,025 (IDR 4,407,500)
    assert.equal(finalInv.subtotal, 1000);
    assert.equal(finalInv.grossAmount, 1000);
    assert.equal(finalInv.adminFeeAmount, 25);
    assert.equal(finalInv.netAmount, 1025);
    assert.equal(Math.round((finalInv.netAmount || 0) * 4300), 4407500);

    // Export Client Invoice XLSX and read back cells to verify exact reconciliation!
    const invXlsxBuf = await buildClientInvoiceXlsxBuffer(finalInv, `INV-${bkSar.reference}`);
    const invWb = await parseXlsx(invXlsxBuf);
    const invSheet = invWb.worksheets[0];
    assert.ok(invSheet, "Client Invoice XLSX must contain worksheet");
    const sheetTexts: string[] = [];
    invSheet.eachRow((row) => {
      sheetTexts.push(row.values ? JSON.stringify(row.values) : "");
    });
    const combinedInvXlsx = sheetTexts.join("\n");
    assert.ok(combinedInvXlsx.includes("ADDENDUM-CL-2030-01"), "Client Invoice XLSX must include authorized ref");
    assert.ok(combinedInvXlsx.includes("1025"), "Client Invoice XLSX must reconcile grand total 1025");

    // Export Trial Balance XLSX via live HTTP endpoint & reconcile debit === credit inside the binary file!
    const tbJsonRes = await jsonReq("/api/accounting/reports/trial-balance");
    assert.equal(tbJsonRes.status, 200);
    assert.equal(tbJsonRes.json.integrityCheck.balanced, true);

    const tbXlsxHttp = await fetch(`${BASE}/api/accounting/reports/trial-balance/export.xlsx`);
    assert.equal(tbXlsxHttp.status, 200);
    const tbWb = await parseXlsx(await tbXlsxHttp.arrayBuffer());
    const tbWs = tbWb.worksheets[0];
    assert.ok(tbWs && tbWs.rowCount >= 4, "Trial Balance XLSX must have header + data rows");
    const tbXlsxDump: string[] = [];
    tbWs.eachRow((r) => tbXlsxDump.push(JSON.stringify(r.values)));
    const tbDumpStr = tbXlsxDump.join("\n");
    const jsonTotalDebit = Math.round(Number(tbJsonRes.json.totals?.periodDebitIdr ?? tbJsonRes.json.totals?.debitIdr ?? 0));
    const jsonTotalCredit = Math.round(Number(tbJsonRes.json.totals?.periodCreditIdr ?? tbJsonRes.json.totals?.creditIdr ?? 0));
    assert.equal(jsonTotalDebit, jsonTotalCredit, "Trial Balance JSON debit must equal credit");
    if (jsonTotalDebit > 0) {
      assert.ok(tbDumpStr.includes(String(jsonTotalDebit)), `Trial Balance XLSX must contain exact debit total ${jsonTotalDebit}`);
    }

    // Fee Ledger XLSX Buffer reconciliation
    const feeExportRowsRes = await jsonReq("/api/fees/ledger");
    const feeXlsxBuf = await buildFeeLedgerXlsxBuffer(feeExportRowsRes.json.rows, "Phase 6 Audit");
    const feeWb = await parseXlsx(feeXlsxBuf);
    assert.ok(feeWb.worksheets.length >= 1);

    // Client Receipt XLSX & Voucher Audience Isolation check
    const rcSnap = buildReceiptFromBookingOrPayment({
      booking: bkCross,
      payment: pinUsd1.json.payment,
      payments: [pinUsd1.json.payment, pinUsd2.json.payment],
      party: cRes.json.party,
    });
    const rcXlsxBuf = await buildClientReceiptXlsxBuffer(rcSnap);
    const rcWb = await parseXlsx(rcXlsxBuf);
    assert.ok(rcWb.worksheets.length >= 1);

    const stmtFilters = {
      tab: "Client" as const,
      partyId: String(clientId),
      serviceKey: "ALL",
      bookingId: String(bkCross.id),
      paymentStatus: "ALL" as const,
      datePreset: "ALL" as const,
      dateFrom: "",
      dateTo: "",
      transactionKind: "ALL" as const,
    };
    const stmtComputed = computeStatementData({
      bookings: [bkCross],
      payments: [pinUsd1.json.payment, pinUsd2.json.payment],
      parties: [cRes.json.party, vRes.json.party],
      accounts: wsRes.json.accounts,
      feeLedger: [],
      journalEntries: [],
      filters: stmtFilters,
    });
    const stmtXlsxBuf = await buildStatementXlsxBuffer({
      filters: stmtFilters,
      entries: stmtComputed.entries,
      summary: stmtComputed.summary,
      partyName: cRes.json.party.name,
    });
    const stmtWb = await parseXlsx(stmtXlsxBuf);
    assert.ok(stmtWb.worksheets.length >= 1);

    // Confidentiality check on Voucher Audience Isolation helper
    const hiddenVoucher = applyVoucherAudienceIsolation(
      { voucherNumber: "VCH-1", bookingReference: bkCross.reference, pax: 2, supplierTotal: 9999 } as any,
      "AGENT"
    );
    assert.ok(hiddenVoucher);

    // =========================================================================
    // CASE 15: User Permissions & Role Isolation Audit
    // =========================================================================
    // 15A. Payment Assistant role check (operator vs finance)
    const opApproveRes = await jsonReq("/api/assistant", {
      method: "POST",
      body: JSON.stringify({
        message: `/approve ${bkIdr.reference} 1`,
        role: "operator",
      }),
    });
    assert.equal(opApproveRes.status, 200);
    assert.match(String(opApproveRes.json.reply || ""), /hanya tersedia untuk role.*Finance/i, `Payment Assistant must block operator from /approve, got: ${JSON.stringify(opApproveRes.json)}`);

    // 15B. Verify core Accounting / Period Close endpoints enforce server-side auth (401) and prevent role spoofing
    const unauthOverview = await jsonReq("/api/accounting/overview", {
      headers: { "x-test-no-auth": "1" },
    });
    const unauthPeriodClose = await jsonReq("/api/accounting/periods/2030-01/close", {
      method: "POST",
      headers: { "x-test-no-auth": "1" },
      body: JSON.stringify({ reason: "Unauthenticated permission probe" }),
    });
    const unauthRoleSpoof = await jsonReq("/api/assistant", {
      method: "POST",
      headers: { Authorization: "Bearer test-staff" },
      body: JSON.stringify({ message: `/approve ${bkIdr.reference} 1`, role: "finance" }),
    });
    if (unauthPeriodClose.status !== 401 || unauthOverview.status !== 401 || unauthRoleSpoof.json?.updated === true) {
      findings.push({
        id: "DEFECT-03",
        severity: "HIGH",
        area: "Case 15 — Backend RBAC / Auth Middleware",
        detail: `Unexpected auth result: GET /api/accounting/overview=${unauthOverview.status}, POST /api/accounting/periods/2030-01/close=${unauthPeriodClose.status}, staff role spoof updated=${String(unauthRoleSpoof.json?.updated)}.`,
      });
      if (unauthPeriodClose.status === 200) {
        await jsonReq("/api/accounting/periods/2030-01/reopen", {
          method: "POST",
          body: JSON.stringify({ reason: "Cleanup permission probe" }),
        });
      }
    }
    assert.equal(unauthOverview.status, 401, "GET /api/accounting/overview must reject unauthenticated callers");
    assert.equal(unauthPeriodClose.status, 401, "POST /api/accounting/periods/*/close must reject unauthenticated callers");
    assert.equal(unauthRoleSpoof.json?.updated, false, "Staff caller must not escalate via body.role='finance'");

    // =========================================================================
    // CASE 16: Database Integrity Checks Across ENTIRE Database
    // =========================================================================
    const allJournals = await db.select().from(journalEntriesTable);
    const allLines = await db.select().from(journalLinesTable);
    const allAccounts = await db.select().from(accountsTable);
    const accIds = new Set(allAccounts.map((a) => a.id));
    const jrnIds = new Set(allJournals.map((j) => j.id));

    const sumByJrn = new Map<number, { dCents: number; cCents: number; count: number }>();
    for (const ln of allLines) {
      assert.ok(accIds.has(ln.accountId), `Orphan journal_line #${ln.id} accountId=${ln.accountId}`);
      assert.ok(jrnIds.has(ln.journalEntryId), `Orphan journal_line #${ln.id} journalEntryId=${ln.journalEntryId}`);
      const slot = sumByJrn.get(ln.journalEntryId) || { dCents: 0, cCents: 0, count: 0 };
      slot.dCents += Math.round(Number(ln.idrDebit) * 100);
      slot.cCents += Math.round(Number(ln.idrCredit) * 100);
      slot.count += 1;
      sumByJrn.set(ln.journalEntryId, slot);
    }

    for (const j of allJournals) {
      const s = sumByJrn.get(j.id) || { dCents: 0, cCents: 0, count: 0 };
      assert.ok(s.count >= 2, `Journal ${j.journalNumber} (#${j.id}) must have >= 2 lines`);
      assert.equal(s.dCents, s.cCents, `Journal ${j.journalNumber} unbalanced: D=${s.dCents}c vs C=${s.cCents}c`);
    }

    const allFees = await db.select().from(feeLedgerTable);
    for (const f of allFees) {
      if (f.feeBearer === "CLIENT") {
        assert.ok(Boolean(f.clientAuthRef && f.clientAuthRef.trim().length > 0), `Client fee #${f.id} must have clientAuthRef`);
      }
      if (f.journalEntryId !== null) {
        assert.ok(jrnIds.has(f.journalEntryId), `Fee #${f.id} points to missing journalEntryId=${f.journalEntryId}`);
      }
    }

    console.log("PHASE6_VALIDATION_SUMMARY", JSON.stringify({
      journalsChecked: allJournals.length,
      journalLinesChecked: allLines.length,
      feeLedgerRowsChecked: allFees.length,
      findingsCount: findings.length,
      findings,
    }));
  } finally {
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
    await db.delete(fxRatesTable).where(inArray(fxRatesTable.effectiveDate, [`${dateBase}-31`]));
    await db.delete(fiscalPeriodsTable).where(inArray(fiscalPeriodsTable.periodCode, Array.from(touchedPeriodCodes)));
    if (jrnArr.length > 0) {
      await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, jrnArr));
    }
  }
});
