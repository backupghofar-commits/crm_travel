import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  bookings,
  journalEntries,
  journalLines,
  parties,
  payments,
} from '../db/schema.ts';
import {
  DEFAULT_COA_CODES,
  assertBalancedJournalLines,
} from '../lib/multi-currency-payment-engine.ts';
import {
  convertCurrencyToIdr,
  roundForCurrency,
  toDbNumeric2,
  toDbRate6,
  type SupportedCurrency,
} from '../lib/decimal-money.ts';
import {
  isClientRefundPayment,
  isPaymentVoidedOrReversal,
} from '../lib/calc.ts';
import { computeRefundableByOriginalPayment } from '../lib/crm-consolidation.ts';
import { aggregateLedgerSaldo, isCashOrBankAccount } from '../lib/refund-saldo.ts';
import { isIsoDate } from '../lib/cash-desk.ts';
import {
  AccountingServiceError,
  ensureSystemControlAccounts,
  postJournalWithLines,
} from './services/accounting-service.ts';
import { getVerifiedActor, requireRole } from '../middleware/auth.ts';
import { extractRequestId, logSecurityEvent } from '../lib/security-log.ts';

export const refundSaldoRouter = Router();

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * GET /api/refund-saldo/overview
 * Strictly derives all balances and refund history from General Ledger
 * (`journal_entries` + `journal_lines` + `accounts`).
 * Zero fabricated or duplicated balance tables.
 */
refundSaldoRouter.get('/overview', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const rawFrom = String(req.query.from || '').trim();
    const rawTo = String(req.query.to || '').trim();
    const fromDate = isIsoDate(rawFrom) ? rawFrom : '';
    const toDate = isIsoDate(rawTo) ? rawTo : '';
    const rawPartyId = Number(req.query.partyId);
    const partyIdFilter = Number.isInteger(rawPartyId) && rawPartyId > 0 ? rawPartyId : null;
    const accountCodeFilter = String(req.query.accountCode || '').trim();

    const [allAccounts, allParties, allBookings, allPayments, glRows] = await Promise.all([
      db.select().from(accounts).orderBy(asc(accounts.code)),
      db
        .select({
          id: parties.id,
          name: parties.name,
          code: parties.code,
          kind: parties.kind,
        })
        .from(parties)
        .orderBy(asc(parties.name)),
      db
        .select({
          id: bookings.id,
          reference: bookings.reference,
          service: bookings.service,
          description: bookings.description,
          clientId: bookings.clientId,
          vendorId: bookings.vendorId,
          currency: bookings.currency,
          clientCurrency: bookings.clientCurrency,
          vendorCurrency: bookings.vendorCurrency,
          sell: bookings.sell,
          hpp: bookings.hpp,
          clientContractRate: bookings.clientContractRate,
          vendorContractRate: bookings.vendorContractRate,
          invoiceDate: bookings.invoiceDate,
          status: bookings.status,
        })
        .from(bookings)
        .orderBy(desc(bookings.id)),
      db
        .select({
          id: payments.id,
          number: payments.number,
          direction: payments.direction,
          transactionDate: payments.transactionDate,
          partyId: payments.partyId,
          bookingId: payments.bookingId,
          description: payments.description,
          currency: payments.currency,
          amount: payments.amount,
          actualRate: payments.actualRate,
          baseAmount: payments.baseAmount,
          originCurrency: payments.originCurrency,
          originRate: payments.originRate,
          originAmount: payments.originAmount,
          method: payments.method,
          accountId: payments.accountId,
          termin: payments.termin,
          approvalStatus: payments.approvalStatus,
          notes: payments.notes,
          journalEntryId: payments.journalEntryId,
          voidedByPaymentId: payments.voidedByPaymentId,
          reversesPaymentId: payments.reversesPaymentId,
        })
        .from(payments)
        .orderBy(desc(payments.transactionDate), desc(payments.id))
        .limit(3000),
      db
        .select({
          lineId: journalLines.id,
          journalEntryId: journalLines.journalEntryId,
          journalNumber: journalEntries.journalNumber,
          entryDate: journalEntries.entryDate,
          sourceType: journalEntries.sourceType,
          sourceId: journalEntries.sourceId,
          journalStatus: journalEntries.status,
          description: journalEntries.description,
          accountId: journalLines.accountId,
          accountCode: accounts.code,
          accountName: accounts.name,
          accountType: accounts.type,
          isBankAccount: accounts.isBankAccount,
          partyId: journalLines.partyId,
          bookingId: journalLines.bookingId,
          txCurrency: journalLines.txCurrency,
          txDebit: journalLines.txDebit,
          txCredit: journalLines.txCredit,
          fxRate: journalLines.fxRate,
          idrDebit: journalLines.idrDebit,
          idrCredit: journalLines.idrCredit,
        })
        .from(journalLines)
        .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
        .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
        .where(inArray(journalEntries.status, ['POSTED', 'REVERSED']))
        .orderBy(desc(journalEntries.entryDate), desc(journalLines.id)),
    ]);

    const bookingRefMap = new Map<number, string>();
    const bookingById = new Map<number, (typeof allBookings)[number]>();
    for (const bk of allBookings) {
      bookingRefMap.set(bk.id, bk.reference);
      bookingById.set(bk.id, bk);
    }

    const partyById = new Map<number, (typeof allParties)[number]>();
    for (const pt of allParties) {
      partyById.set(pt.id, pt);
    }

    // Aggregate full ledger saldo (unfiltered by date so control balances stay exact)
    const aggregated = aggregateLedgerSaldo({
      accounts: allAccounts,
      parties: allParties,
      lines: glRows,
      bookingRefs: bookingRefMap,
    });

    // Refund payments register (RFND / CLIENT_REFUND rows joined with journal numbers)
    const journalNumById = new Map<number, string>();
    for (const ln of glRows) {
      if (!journalNumById.has(ln.journalEntryId)) {
        journalNumById.set(ln.journalEntryId, ln.journalNumber);
      }
    }

    const refundPayments = allPayments
      .filter((p) => isClientRefundPayment(p) || p.number.startsWith('RFND'))
      .map((p) => {
        const origMatch = String(p.notes || '').match(/ORIG_ID:(\d+)/);
        const originalPaymentId = origMatch ? Number(origMatch[1]) : null;
        return {
          id: p.id,
          number: p.number,
          transactionDate: p.transactionDate,
          partyId: p.partyId,
          partyName: partyById.get(p.partyId)?.name || `Party #${p.partyId}`,
          bookingId: p.bookingId,
          bookingRef: p.bookingId ? bookingRefMap.get(p.bookingId) || `#${p.bookingId}` : '—',
          currency: p.currency,
          amount: Number(p.amount) || 0,
          actualRate: Number(p.actualRate) || 1,
          baseAmountIdr: Number(p.baseAmount) || 0,
          method: p.method,
          notes: p.notes || '',
          originalPaymentId,
          journalEntryId: p.journalEntryId,
          journalNumber: p.journalEntryId ? journalNumById.get(p.journalEntryId) || `#${p.journalEntryId}` : null,
          isVoided: isPaymentVoidedOrReversal(p),
        };
      });

    // Group payments by booking to evaluate refundable Pay In options accurately
    const paymentsByBookingId = new Map<number, typeof allPayments>();
    for (const p of allPayments) {
      if (p.bookingId == null) continue;
      const list = paymentsByBookingId.get(p.bookingId) || [];
      list.push(p);
      paymentsByBookingId.set(p.bookingId, list);
    }

    const refundablePayments: Array<{
      paymentId: number;
      number: string;
      transactionDate: string;
      bookingId: number;
      bookingRef: string;
      bookingService: string;
      partyId: number;
      partyName: string;
      sellCurrency: string;
      currency: string;
      originalAmount: number;
      alreadyRefunded: number;
      refundableAmount: number;
      actualRate: number;
      accountId: number;
    }> = [];

    for (const [bId, bPayments] of paymentsByBookingId.entries()) {
      const bk = bookingById.get(bId);
      if (!bk) continue;
      const opts = computeRefundableByOriginalPayment(bk, bPayments);
      const sellCurrency = String(bk.clientCurrency || bk.currency || 'SAR').toUpperCase();
      for (const opt of opts) {
        if (opt.remainingRefundable <= 0.009) continue;
        const pay = opt.payment;
        refundablePayments.push({
          paymentId: pay.id,
          number: pay.number,
          transactionDate: pay.transactionDate,
          bookingId: bId,
          bookingRef: bk.reference,
          bookingService: bk.service,
          partyId: pay.partyId,
          partyName: partyById.get(pay.partyId)?.name || `Party #${pay.partyId}`,
          sellCurrency,
          currency: pay.currency,
          originalAmount: opt.originalAmount,
          alreadyRefunded: opt.refundedAmount,
          refundableAmount: opt.remainingRefundable,
          actualRate: Number(pay.actualRate) || 1,
          accountId: pay.accountId,
        });
      }
    }
    refundablePayments.sort((a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.paymentId - a.paymentId);
    refundablePayments.splice(300);

    // Drill-down ledger lines with optional filters (date, partyId, accountCode)
    const filteredLines = glRows
      .filter((ln) => {
        if (fromDate && ln.entryDate < fromDate) return false;
        if (toDate && ln.entryDate > toDate) return false;
        if (partyIdFilter && ln.partyId !== partyIdFilter) return false;
        if (accountCodeFilter && ln.accountCode !== accountCodeFilter) return false;
        return true;
      })
      .slice(0, 400)
      .map((ln) => ({
        lineId: ln.lineId,
        journalEntryId: ln.journalEntryId,
        journalNumber: ln.journalNumber,
        entryDate: ln.entryDate,
        sourceType: ln.sourceType,
        journalStatus: ln.journalStatus,
        description: ln.description,
        accountCode: ln.accountCode,
        accountName: ln.accountName,
        partyId: ln.partyId,
        partyName: ln.partyId ? partyById.get(ln.partyId)?.name || `Party #${ln.partyId}` : '—',
        bookingId: ln.bookingId,
        bookingRef: ln.bookingId ? bookingRefMap.get(ln.bookingId) || `#${ln.bookingId}` : '—',
        txCurrency: ln.txCurrency,
        txDebit: Number(ln.txDebit) || 0,
        txCredit: Number(ln.txCredit) || 0,
        fxRate: Number(ln.fxRate) || 1,
        idrDebit: Number(ln.idrDebit) || 0,
        idrCredit: Number(ln.idrCredit) || 0,
      }));

    res.json({
      generatedAt: new Date().toISOString(),
      filters: {
        from: fromDate || null,
        to: toDate || null,
        partyId: partyIdFilter,
        accountCode: accountCodeFilter || null,
      },
      coaCodes: {
        arClient: DEFAULT_COA_CODES.AR_CLIENT,
        customerAdvance: DEFAULT_COA_CODES.CUSTOMER_ADVANCE,
        vendorAdvance: DEFAULT_COA_CODES.VENDOR_ADVANCE,
        apVendor: DEFAULT_COA_CODES.AP_VENDOR,
      },
      summary: aggregated.summary,
      cashBankAccounts: aggregated.cashBankAccounts,
      partyBalances: aggregated.partyBalances,
      refundJournals: aggregated.refundJournals,
      refundPayments,
      refundablePayments,
      ledgerLines: filteredLines,
      availableAccounts: allAccounts.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        currency: a.currency,
        isBankAccount: isCashOrBankAccount(a),
      })),
    });
  } catch (error) {
    console.error('GET /api/refund-saldo/overview error:', error);
    res.status(500).json({ error: 'Gagal memuat data Refund & Saldo dari General Ledger.' });
  }
});

/**
 * POST /api/refund-saldo/issue-advance-refund
 * Issues a ledger-posted refund directly from a client's Customer Advance (2200)
 * credit saldo. Enforces strict balance check against posted GL entries so a party
 * can never be refunded more than their actual recorded credit balance.
 */
refundSaldoRouter.post('/issue-advance-refund', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const partyId = Number(body.partyId);
    const bankAccountId = Number(body.bankAccountId);
    const rawCurrency = String(body.currency || 'IDR').trim().toUpperCase();
    const rawAmount = Number(body.amount);
    const transactionDate = String(body.transactionDate || todayIso()).trim().slice(0, 10);
    const method = String(body.method || 'Bank Transfer').trim().slice(0, 40) || 'Bank Transfer';
    const notes = String(body.notes || '').trim().slice(0, 500);

    if (!Number.isInteger(partyId) || partyId <= 0) {
      return res.status(400).json({ error: 'Pilih Klien / Agen yang valid.' });
    }
    if (!Number.isInteger(bankAccountId) || bankAccountId <= 0) {
      return res.status(400).json({ error: 'Pilih akun Kas / Bank sumber dana refund.' });
    }
    if (!['IDR', 'SAR', 'USD'].includes(rawCurrency)) {
      return res.status(400).json({ error: 'Mata uang refund harus IDR, SAR, atau USD.' });
    }
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      return res.status(400).json({ error: 'Nominal refund harus lebih besar dari 0.' });
    }
    if (!isIsoDate(transactionDate)) {
      return res.status(400).json({ error: 'Format tanggal refund tidak valid (YYYY-MM-DD).' });
    }
    if (!notes) {
      return res.status(400).json({ error: 'Alasan / referensi refund saldo wajib diisi untuk jejak audit.' });
    }

    const refundCurrency = rawCurrency as SupportedCurrency;
    const rawRate = refundCurrency === 'IDR' ? 1 : Number(body.actualRate);
    if (!Number.isFinite(rawRate) || rawRate <= 0) {
      return res.status(400).json({ error: `Kurs aktual ${refundCurrency} ke IDR harus lebih besar dari 0.` });
    }

    const refundAmount = roundForCurrency(rawAmount, refundCurrency, 'HALF_UP');
    const refundRate = refundCurrency === 'IDR' ? toDbRate6('1') : toDbRate6(rawRate);
    const refundIdr = convertCurrencyToIdr(refundAmount, refundCurrency, refundRate, 'HALF_UP');
    const refundIdrNum = Number(refundIdr);

    const result = await db.transaction(async (tx) => {
      // Prevent concurrent double-refund against the same party's advance saldo
      await tx.execute(sql`SELECT pg_advisory_xact_lock(8804, ${partyId})`);

      const [party] = await tx.select().from(parties).where(eq(parties.id, partyId));
      if (!party) {
        throw new AccountingServiceError(404, 'PARTY_NOT_FOUND', 'Klien / Agen tidak ditemukan.');
      }
      const [bankAcc] = await tx.select().from(accounts).where(eq(accounts.id, bankAccountId));
      if (!bankAcc || !isCashOrBankAccount(bankAcc)) {
        throw new AccountingServiceError(400, 'INVALID_BANK_ACCOUNT', 'Akun yang dipilih bukan akun Kas / Bank aktif.');
      }

      const accMap = await ensureSystemControlAccounts(tx);
      const customerAdvAcc = accMap.get(DEFAULT_COA_CODES.CUSTOMER_ADVANCE);
      if (!customerAdvAcc) {
        throw new AccountingServiceError(500, 'MISSING_CONTROL_ACCOUNT', 'Akun kontrol Customer Advance (2200) tidak ditemukan.');
      }

      // Compute authoritative posted GL balance of Customer Advance (2200) for this party
      const advRows = await tx
        .select({
          idrDebit: journalLines.idrDebit,
          idrCredit: journalLines.idrCredit,
        })
        .from(journalLines)
        .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
        .where(
          and(
            eq(journalLines.accountId, customerAdvAcc.id),
            eq(journalLines.partyId, partyId),
            inArray(journalEntries.status, ['POSTED', 'REVERSED'])
          )
        );

      const availableAdvanceIdr = Math.round(
        advRows.reduce((sum, r) => sum + (Number(r.idrCredit) || 0) - (Number(r.idrDebit) || 0), 0) * 100
      ) / 100;

      if (availableAdvanceIdr + 0.05 < refundIdrNum) {
        throw new AccountingServiceError(
          400,
          'INSUFFICIENT_ADVANCE_BALANCE',
          `Saldo Customer Advance (2200) di ledger untuk ${party.name} tidak mencukupi. Tersedia: IDR ${availableAdvanceIdr.toLocaleString('id-ID')}, diminta: IDR ${refundIdrNum.toLocaleString('id-ID')}.`
        );
      }

      const rfndNumber = `RFND-${transactionDate.slice(0, 4)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const [insertedPayment] = await tx
        .insert(payments)
        .values({
          number: rfndNumber,
          direction: 'out',
          transactionDate,
          partyId,
          bookingId: null,
          description: `Refund Saldo Deposit · ${party.name}`.slice(0, 240),
          currency: refundCurrency,
          amount: toDbNumeric2(refundAmount),
          actualRate: refundRate,
          baseAmount: toDbNumeric2(refundIdr),
          originCurrency: refundCurrency,
          originRate: refundRate,
          originAmount: toDbNumeric2(refundAmount),
          method,
          accountId: bankAcc.id,
          sourceAccountId: bankAcc.id,
          sourceAccountName: bankAcc.name,
          approvalStatus: 'APPROVED',
          notes: `[REFUND-ADVANCE] ${notes}`,
          createdByUid: actor.uid,
          approvedByUid: actor.uid,
          approvedAt: new Date(),
        })
        .returning();

      const journal = assertBalancedJournalLines([
        {
          accountCode: DEFAULT_COA_CODES.CUSTOMER_ADVANCE,
          side: 'DEBIT',
          txCurrency: refundCurrency,
          txDebit: refundAmount,
          txCredit: '0',
          fxRate: refundRate,
          idrDebit: toDbNumeric2(refundIdr),
          idrCredit: '0',
          memo: `Refund saldo deposit ${rfndNumber} · ${party.name}`,
        },
        {
          accountCode: bankAcc.code,
          side: 'CREDIT',
          txCurrency: refundCurrency,
          txDebit: '0',
          txCredit: refundAmount,
          fxRate: refundRate,
          idrDebit: '0',
          idrCredit: toDbNumeric2(refundIdr),
          memo: `Cash refund disbursed from ${bankAcc.name} (${rfndNumber})`,
        },
      ]);

      const { journalEntry } = await postJournalWithLines(tx, {
        entryDate: transactionDate,
        sourceType: 'ADVANCE_REFUND',
        sourceId: insertedPayment.id,
        description: `Refund Saldo Deposit ${rfndNumber} · ${party.name}`,
        journal,
        partyId,
        bookingId: null,
        primaryBankAccountId: bankAcc.id,
        primaryBankAccountCode: bankAcc.code,
        actorUid: actor.uid,
        actorEmail: actor.email,
        prefix: 'JRN-RFD',
      });

      const [updatedPayment] = await tx
        .update(payments)
        .set({ journalEntryId: journalEntry.id })
        .where(eq(payments.id, insertedPayment.id))
        .returning();

      return {
        payment: updatedPayment ?? insertedPayment,
        journalEntry,
        previousAdvanceIdr: availableAdvanceIdr,
        remainingAdvanceIdr: Math.round((availableAdvanceIdr - refundIdrNum) * 100) / 100,
      };
    });

    logSecurityEvent({
      level: 'info',
      event: 'refund_saldo_advance_refund_posted',
      requestId: extractRequestId(req.headers as Record<string, unknown>),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl,
      targetType: 'payment',
      targetId: result.payment.number,
      detail: {
        partyId,
        journalNumber: result.journalEntry.journalNumber,
        idrAmount: refundIdrNum,
      },
    });

    res.status(201).json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('POST /api/refund-saldo/issue-advance-refund error:', error);
    res.status(500).json({ error: 'Gagal memproses refund saldo ke General Ledger.' });
  }
});
