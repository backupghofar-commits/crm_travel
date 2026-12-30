import { Router } from 'express';
import { asc, desc } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { accounts, bookings, fiscalPeriods, journalEntries, journalLines, payments } from '../db/schema.ts';
import {
  buildBalanceSheetStatement,
  buildCashFlowStatement,
  buildProfitAndLossStatement,
  buildTrialBalanceStatement,
  reconcileSourcesAgainstGl,
} from '../lib/accounting-statements.ts';
import { requireRole } from '../middleware/auth.ts';

export const accountingStatementsRouter = Router();
accountingStatementsRouter.use(requireRole('admin', 'finance'));

function isIsoDate(raw: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw);
}

/**
 * GET /api/accounting/statements?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Strictly derived from live PostgreSQL posted GL journals and source records.
 */
accountingStatementsRouter.get('/', async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const fromDate = isIsoDate(String(req.query.from || '')) ? String(req.query.from) : yearStart;
    const toDate = isIsoDate(String(req.query.to || '')) ? String(req.query.to) : today;

    const [allAccounts, allJournals, allLines, allPayments, allBookings, allPeriods] = await Promise.all([
      db.select().from(accounts).orderBy(asc(accounts.code)),
      db.select().from(journalEntries).orderBy(desc(journalEntries.entryDate), desc(journalEntries.id)),
      db.select().from(journalLines),
      db.select({
        id: payments.id,
        number: payments.number,
        direction: payments.direction,
        transactionDate: payments.transactionDate,
        baseAmount: payments.baseAmount,
        grossBaseIdr: payments.grossBaseIdr,
        approvalStatus: payments.approvalStatus,
        journalEntryId: payments.journalEntryId,
        voidedByPaymentId: payments.voidedByPaymentId,
        reversesPaymentId: payments.reversesPaymentId,
        notes: payments.notes,
      }).from(payments),
      db.select({
        id: bookings.id,
        reference: bookings.reference,
        invoiceDate: bookings.invoiceDate,
        status: bookings.status,
        sell: bookings.sell,
        hpp: bookings.hpp,
        arJournalEntryId: bookings.arJournalEntryId,
        apJournalEntryId: bookings.apJournalEntryId,
      }).from(bookings),
      db.select().from(fiscalPeriods).orderBy(desc(fiscalPeriods.periodCode)),
    ]);

    const trialBalance = buildTrialBalanceStatement({ accounts: allAccounts, journals: allJournals, journalLines: allLines, asOf: toDate });
    const profitAndLoss = buildProfitAndLossStatement({ accounts: allAccounts, journals: allJournals, journalLines: allLines, fromDate, toDate });
    const balanceSheet = buildBalanceSheetStatement({ accounts: allAccounts, journals: allJournals, journalLines: allLines, asOf: toDate });
    const cashFlow = buildCashFlowStatement({ accounts: allAccounts, journals: allJournals, journalLines: allLines, fromDate, toDate });
    const reconciliation = reconcileSourcesAgainstGl({
      bookings: allBookings,
      payments: allPayments,
      journals: allJournals,
      journalLines: allLines,
    });

    res.json({
      range: { fromDate, toDate },
      trialBalance,
      profitAndLoss,
      balanceSheet,
      cashFlow,
      reconciliation,
      fiscalPeriods: allPeriods,
    });
  } catch (err) {
    console.error('Accounting statements error:', err);
    res.status(500).json({ error: 'Unable to generate financial statements.' });
  }
});

accountingStatementsRouter.get('/reconcile', async (_req, res) => {
  try {
    const [allJournals, allLines, allPayments, allBookings] = await Promise.all([
      db.select().from(journalEntries),
      db.select().from(journalLines),
      db.select({
        id: payments.id,
        number: payments.number,
        direction: payments.direction,
        transactionDate: payments.transactionDate,
        baseAmount: payments.baseAmount,
        grossBaseIdr: payments.grossBaseIdr,
        approvalStatus: payments.approvalStatus,
        journalEntryId: payments.journalEntryId,
        voidedByPaymentId: payments.voidedByPaymentId,
        reversesPaymentId: payments.reversesPaymentId,
        notes: payments.notes,
      }).from(payments),
      db.select({
        id: bookings.id,
        reference: bookings.reference,
        invoiceDate: bookings.invoiceDate,
        status: bookings.status,
        sell: bookings.sell,
        hpp: bookings.hpp,
        arJournalEntryId: bookings.arJournalEntryId,
        apJournalEntryId: bookings.apJournalEntryId,
      }).from(bookings),
    ]);
    const reconciliation = reconcileSourcesAgainstGl({
      bookings: allBookings,
      payments: allPayments,
      journals: allJournals,
      journalLines: allLines,
    });
    res.json({ reconciliation });
  } catch (err) {
    console.error('Source-vs-GL reconciliation error:', err);
    res.status(500).json({ error: 'Unable to reconcile source transactions against GL.' });
  }
});
