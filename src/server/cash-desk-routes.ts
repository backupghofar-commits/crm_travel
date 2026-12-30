import { Router } from 'express';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accountingAuditLogs,
  accounts,
  bookings,
  feeLedger,
  journalEntries,
  parties,
  payments,
  remittanceTransfers,
  remittances,
} from '../db/schema.ts';
import {
  buildArRecoveryQueue,
  buildReceivablesAndPayables,
  buildRemittanceClearingRows,
  computeBookLedger,
  detectDuplicatePaymentAllocation,
  isIsoDate,
} from '../lib/cash-desk.ts';
import { postRemittanceClearingDeliveryAccounting } from './services/accounting-service.ts';
import { getVerifiedActor, requireRole } from '../middleware/auth.ts';
import { extractRequestId, logSecurityEvent } from '../lib/security-log.ts';

export const cashDeskRouter = Router();

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthStartIso(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * GET /api/cash-desk/overview
 * Read-only projection directly over existing accounts, bookings, payments,
 * remittance_transfers, fee_ledger, journal_entries, and accounting_audit_logs.
 * Zero duplicate payment or ledger tables.
 */
cashDeskRouter.get('/overview', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const today = todayIso();
    const rawFrom = String(req.query.from || '').trim();
    const rawTo = String(req.query.to || '').trim();
    const fromDate = isIsoDate(rawFrom) ? rawFrom : monthStartIso();
    const toDate = isIsoDate(rawTo) ? rawTo : today;
    const rawAccountId = Number(req.query.accountId);
    const accountIdFilter: number | 'ALL' =
      Number.isInteger(rawAccountId) && rawAccountId > 0 ? rawAccountId : 'ALL';

    const [
      allAccounts,
      allParties,
      allBookings,
      allPayments,
      allRemittances,
      allTransfers,
      recentFees,
      recentJournals,
      recentAudit,
    ] = await Promise.all([
      db.select().from(accounts).orderBy(asc(accounts.code)),
      db.select({ id: parties.id, name: parties.name, code: parties.code, kind: parties.kind }).from(parties).orderBy(asc(parties.name)),
      db.select().from(bookings).orderBy(desc(bookings.invoiceDate), desc(bookings.id)),
      db.select().from(payments).orderBy(desc(payments.transactionDate), desc(payments.id)).limit(2000),
      db.select().from(remittances).orderBy(asc(remittances.name)),
      db.select().from(remittanceTransfers).orderBy(desc(remittanceTransfers.sentDate), desc(remittanceTransfers.id)),
      db.select().from(feeLedger).orderBy(desc(feeLedger.id)).limit(200),
      db.select({
        id: journalEntries.id,
        journalNumber: journalEntries.journalNumber,
        entryDate: journalEntries.entryDate,
        sourceType: journalEntries.sourceType,
        sourceId: journalEntries.sourceId,
        status: journalEntries.status,
        description: journalEntries.description,
      }).from(journalEntries).orderBy(desc(journalEntries.id)).limit(300),
      db.select().from(accountingAuditLogs).orderBy(desc(accountingAuditLogs.id)).limit(150),
    ]);

    const cashbook = computeBookLedger({
      bookType: 'CASHBOOK',
      accounts: allAccounts,
      payments: allPayments,
      parties: allParties,
      bookings: allBookings,
      fromDate,
      toDate,
      accountId: accountIdFilter,
    });

    const bankbook = computeBookLedger({
      bookType: 'BANKBOOK',
      accounts: allAccounts,
      payments: allPayments,
      parties: allParties,
      bookings: allBookings,
      fromDate,
      toDate,
      accountId: accountIdFilter,
    });

    const { receivables, payables, arAgingIdr, apAgingIdr } = buildReceivablesAndPayables({
      bookings: allBookings,
      payments: allPayments,
      parties: allParties,
      referenceDate: today,
    });

    const arRecovery = buildArRecoveryQueue(receivables);
    const remittanceClearing = buildRemittanceClearingRows({
      transfers: allTransfers,
      remittances: allRemittances,
      payments: allPayments,
    });

    // Daybook: combined chronological entries inside [fromDate, toDate]
    const partyMap = new Map(allParties.map((p) => [p.id, p]));
    const bookingMap = new Map(allBookings.map((b) => [b.id, b]));
    const accountMap = new Map(allAccounts.map((a) => [a.id, a]));
    const journalByPaymentId = new Map<number, string>();
    for (const j of recentJournals) {
      if (j.sourceId && ['PAYMENT_IN', 'PAYMENT_OUT', 'PAY_IN', 'PAY_OUT'].includes(String(j.sourceType).toUpperCase())) {
        journalByPaymentId.set(j.sourceId, j.journalNumber);
      }
    }

    const daybook = allPayments
      .filter((p) => p.transactionDate >= fromDate && p.transactionDate <= toDate)
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.id - a.id)
      .map((p) => ({
        id: p.id,
        number: p.number,
        transactionDate: p.transactionDate,
        direction: p.direction,
        partyName: partyMap.get(p.partyId)?.name || `Party #${p.partyId}`,
        partyKind: partyMap.get(p.partyId)?.kind || 'unknown',
        bookingId: p.bookingId,
        bookingRef: p.bookingId ? bookingMap.get(p.bookingId)?.reference || `BK-${p.bookingId}` : null,
        accountName: accountMap.get(p.accountId)?.name || `Account #${p.accountId}`,
        isBankAccount: Boolean(accountMap.get(p.accountId)?.isBankAccount),
        currency: p.currency,
        amount: Number(p.amount) || 0,
        actualRate: Number(p.actualRate) || 1,
        baseAmountIdr: Number(p.baseAmount) || 0,
        originCurrency: p.originCurrency || p.currency,
        originRate: Number(p.originRate ?? p.actualRate ?? 1),
        originAmount: p.originAmount !== null ? Number(p.originAmount) : null,
        feeBaseIdr: Number(p.feeBaseIdr ?? p.adminFeeBaseAmount ?? 0) || 0,
        feeBearer: String(p.feeBearer || 'NONE').toUpperCase(),
        method: p.method,
        approvalStatus: p.approvalStatus,
        description: p.description,
        journalEntryId: p.journalEntryId,
        journalNumber: journalByPaymentId.get(p.id) || null,
        voidedByPaymentId: p.voidedByPaymentId,
        reversesPaymentId: p.reversesPaymentId,
      }));

    res.json({
      range: { fromDate, toDate, today },
      accounts: allAccounts.filter((a) => a.type === 'ASSET' && !a.isSystemControl),
      cashbook,
      bankbook,
      daybook,
      receivables,
      arRecovery,
      payables,
      arAgingIdr,
      apAgingIdr,
      remittanceClearing,
      feeSummary: {
        count: recentFees.length,
        companyBorneIdr: recentFees
          .filter((f) => String(f.feeBearer).toUpperCase() === 'COMPANY')
          .reduce((s, f) => s + (Number(f.idrAmount) || 0), 0),
        vendorBorneIdr: recentFees
          .filter((f) => String(f.feeBearer).toUpperCase() === 'VENDOR')
          .reduce((s, f) => s + (Number(f.idrAmount) || 0), 0),
      },
      auditLogs: recentAudit,
    });
  } catch (err) {
    console.error('Cash Desk overview error:', err);
    res.status(500).json({ error: 'Unable to load Cash Desk overview.' });
  }
});

/**
 * POST /api/cash-desk/check-duplicate
 * Pre-flight duplicate payment allocation check reusing live payments table.
 */
cashDeskRouter.post('/check-duplicate', async (req, res) => {
  try {
    const body = req.body || {};
    const bookingId = Number(body.bookingId);
    const partyId = Number(body.partyId);
    const amount = Number(body.amount);
    const direction = String(body.direction || '').toLowerCase() === 'out' ? 'out' : 'in';
    const currency = String(body.currency || 'SAR').toUpperCase();
    const transactionDate = String(body.transactionDate || todayIso()).slice(0, 10);

    if (!Number.isInteger(bookingId) || bookingId <= 0 || !Number.isInteger(partyId) || partyId <= 0 || !(amount > 0)) {
      return res.status(400).json({ error: 'Valid bookingId, partyId, and amount > 0 are required.' });
    }
    const existing = await db.select().from(payments).where(eq(payments.bookingId, bookingId));
    const check = detectDuplicatePaymentAllocation(
      { bookingId, direction, partyId, currency, amount, transactionDate },
      existing
    );
    res.json({
      isDuplicate: check.isDuplicate,
      reason: check.reason,
      matchedPaymentNumber: check.matchedPayment?.number || null,
      matchedPaymentDate: check.matchedPayment?.transactionDate || null,
    });
  } catch (err) {
    console.error('Cash Desk duplicate check error:', err);
    res.status(500).json({ error: 'Unable to check duplicate payment allocation.' });
  }
});

/**
 * POST /api/cash-desk/remittance/:transferId/confirm-delivery
 * Confirms remittance delivery and clears 1130 REMITTANCE_CLEARING -> AP Vendor
 * using the EXISTING accounting service (postRemittanceClearingDeliveryAccounting).
 */
cashDeskRouter.post(
  '/remittance/:transferId/confirm-delivery',
  requireRole('admin', 'finance'),
  async (req, res) => {
    try {
      const transferId = Number(req.params.transferId);
      if (!Number.isInteger(transferId) || transferId <= 0) {
        return res.status(400).json({ error: 'Invalid remittance transfer ID.' });
      }
      const actor = getVerifiedActor(req);
      const deliveryDate = isIsoDate(String(req.body?.deliveryDate || ''))
        ? String(req.body.deliveryDate)
        : todayIso();

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7306, ${transferId})`);
        const [leg] = await tx.select().from(remittanceTransfers).where(eq(remittanceTransfers.id, transferId));
        if (!leg) return { error: 'Remittance transfer not found.', status: 404 as const };
        if (leg.workflowStage === 'DELIVERED_TO_VENDOR' && leg.status === 'SUCCESS') {
          return { leg, alreadyDelivered: true, clearingJournalId: null };
        }
        const [pay] = await tx.select().from(payments).where(eq(payments.id, leg.paymentId));
        if (!pay) return { error: 'Linked payment not found.', status: 404 as const };
        const [bk] = pay.bookingId
          ? await tx.select().from(bookings).where(eq(bookings.id, pay.bookingId))
          : [];

        const clearingRes = await postRemittanceClearingDeliveryAccounting(tx, {
          payment: pay,
          booking: bk || null,
          deliveryDate,
          actorUid: actor.uid,
          actorEmail: actor.email,
        });

        const [updatedLeg] = await tx
          .update(remittanceTransfers)
          .set({
            status: 'SUCCESS',
            workflowStage: 'DELIVERED_TO_VENDOR',
            confirmedDate: deliveryDate,
          })
          .where(eq(remittanceTransfers.id, transferId))
          .returning();

        return {
          leg: updatedLeg,
          alreadyDelivered: false,
          clearingJournalId: clearingRes.clearingJournal?.id ?? null,
        };
      });

      if ('error' in result && result.error) {
        return res.status(result.status ?? 400).json({ error: result.error });
      }

      logSecurityEvent({
        level: 'info',
        event: 'cash_desk.remittance.confirmed',
        requestId: extractRequestId(req.headers),
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        targetType: 'remittance_transfer',
        targetId: String(transferId),
        detail: { clearingJournalId: result.clearingJournalId, alreadyDelivered: result.alreadyDelivered },
      });

      res.json(result);
    } catch (err) {
      console.error('Cash Desk confirm remittance delivery error:', err);
      res.status(500).json({ error: 'Unable to confirm remittance delivery.' });
    }
  }
);
