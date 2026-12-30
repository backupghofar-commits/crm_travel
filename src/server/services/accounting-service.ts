import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import {
  accounts,
  accountingAuditLogs,
  bookings,
  documents,
  feeLedger,
  fiscalPeriods,
  fxRates,
  fxRevaluations,
  journalEntries,
  journalLines,
  parties,
  payments,
  remittanceTransfers,
} from "../../db/schema.ts";
import {
  CURRENCY_RULES,
  absDecimal,
  addDecimals,
  compareDecimals,
  convertCurrencyToIdr,
  roundForCurrency,
  subDecimals,
  toDbNumeric2,
  toDbNumeric4,
  toDbRate6,
  type SupportedCurrency,
} from "../../lib/decimal-money.ts";
import {
  DEFAULT_COA_CODES,
  PaymentEngineError,
  assertBalancedJournalLines,
  authorizeClientFeeInvoiceLine,
  buildBookingRecognitionJournals,
  buildRemittanceClearingDeliveryJournal,
  calculateClientPayIn,
  calculateUnrealizedFxRevaluation,
  calculateVendorPayout,
  type ActiveFeeBearer,
  type BalancedJournalResult,
  type ComputedFeeRecord,
  type FeeBearer,
  type FeeCategory,
  type MonetaryPositionInput,
  type VendorSettlementModel,
} from "../../lib/multi-currency-payment-engine.ts";
import {
  buildInvoiceFromBooking,
  buildInvoiceLinesFromBooking,
  computeInvoiceTotals,
  normalizeInvoice,
  type AuthorizedClientFeeLine,
} from "../../lib/invoice.ts";
import { getSettings, syncOpeningBalanceEquityAccount } from "../../lib/finance.ts";
import {
  getDefaultManualRate,
  isAgentAdminFeeChargePayment,
  isBookingRevenueIncludedInLaB2b,
  isClientRefundPayment,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
} from "../../lib/calc.ts";

export { syncOpeningBalanceEquityAccount };

export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

export class AccountingServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AccountingServiceError";
    this.status = status;
    this.code = code;
  }
}

export function mapEngineErrorToServiceError(err: unknown): AccountingServiceError | null {
  if (err instanceof AccountingServiceError) return err;
  if (err instanceof PaymentEngineError) {
    const status =
      err.code === "DUPLICATE_FEE_IDEMPOTENCY" || err.code === "HISTORICAL_RATE_IMMUTABLE"
        ? 409
        : 400;
    return new AccountingServiceError(status, err.code, err.message);
  }
  return null;
}

const SYSTEM_CONTROL_ACCOUNTS: Array<{
  code: string;
  name: string;
  type: string;
  currency: string;
  isBankAccount: boolean;
  isSystemControl: boolean;
}> = [
  { code: DEFAULT_COA_CODES.AR_CLIENT, name: "Piutang Usaha / AR - Client", type: "ASSET", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.VENDOR_ADVANCE, name: "Uang Muka Vendor / Vendor Advance", type: "ASSET", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.REMITTANCE_CLEARING, name: "Remittance Clearing / Dana In-Transit", type: "ASSET", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.AP_VENDOR, name: "Utang Usaha / AP - Vendor", type: "LIABILITY", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.CUSTOMER_ADVANCE, name: "Uang Muka Pelanggan / Customer Advance", type: "LIABILITY", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.OPENING_BALANCE_EQUITY, name: "Saldo Awal Ekuitas / Opening Balance Equity", type: "EQUITY", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.REVENUE, name: "Customer Payment / Revenue", type: "INCOME", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY, name: "Admin Fee Recovery (Client Authorized)", type: "INCOME", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.COGS_HOTEL, name: "Hotel (COGS / HPP)", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: false },
  { code: DEFAULT_COA_CODES.COGS_VISA, name: "Visa (COGS / HPP)", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: false },
  { code: DEFAULT_COA_CODES.COGS_TICKET, name: "Ticket (COGS / HPP)", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: false },
  { code: DEFAULT_COA_CODES.COGS_VEHICLE, name: "Vehicle (COGS / HPP)", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: false },
  { code: DEFAULT_COA_CODES.COGS_LA, name: "LA / City Tour (COGS / HPP)", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: false },
  { code: DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE, name: "Biaya Admin Bank & Transaksi", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE, name: "Adm Remittance", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.REALIZED_FX_GAIN, name: "Keuntungan Selisih Kurs Terealisasi (Realized FX Gain)", type: "INCOME", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.REALIZED_FX_LOSS, name: "Kerugian Selisih Kurs Terealisasi (Realized FX Loss)", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.UNREALIZED_FX_GAIN, name: "Keuntungan Selisih Kurs Belum Terealisasi", type: "INCOME", currency: "IDR", isBankAccount: false, isSystemControl: true },
  { code: DEFAULT_COA_CODES.UNREALIZED_FX_LOSS, name: "Kerugian Selisih Kurs Belum Terealisasi", type: "EXPENSE", currency: "IDR", isBankAccount: false, isSystemControl: true },
];

export async function ensureSystemControlAccounts(tx: DbTx): Promise<Map<string, typeof accounts.$inferSelect>> {
  let allRows = await tx.select().from(accounts);
  const byCode = new Map<string, typeof accounts.$inferSelect>();
  for (const row of allRows) {
    byCode.set(row.code, row);
  }
  const missing = SYSTEM_CONTROL_ACCOUNTS.filter((sysAcc) => !byCode.has(sysAcc.code));
  if (missing.length > 0) {
    await tx
      .insert(accounts)
      .values(
        missing.map((sysAcc) => ({
          code: sysAcc.code,
          name: sysAcc.name,
          type: sysAcc.type,
          currency: sysAcc.currency,
          openingBalance: "0",
          isBankAccount: sysAcc.isBankAccount,
          isSystemControl: sysAcc.isSystemControl,
          nativeOpeningBalance: "0",
          idrOpeningBalance: "0",
          active: true,
        }))
      )
      .onConflictDoNothing({ target: accounts.code });
    allRows = await tx.select().from(accounts);
    byCode.clear();
    for (const row of allRows) {
      byCode.set(row.code, row);
    }
  }
  return byCode;
}

export async function ensureOpenFiscalPeriod(tx: DbTx, txDate: string): Promise<typeof fiscalPeriods.$inferSelect> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
    throw new AccountingServiceError(400, "INVALID_DATE", `Invalid accounting date "${txDate}". Expected YYYY-MM-DD.`);
  }
  const periodCode = txDate.slice(0, 7);
  const [existing] = await tx
    .select()
    .from(fiscalPeriods)
    .where(eq(fiscalPeriods.periodCode, periodCode))
    .limit(1);

  if (existing) {
    if (existing.status !== "OPEN") {
      throw new AccountingServiceError(
        409,
        "FISCAL_PERIOD_CLOSED",
        `Fiscal period ${periodCode} is ${existing.status}. Posting or reversing transactions in a closed period is prohibited.`
      );
    }
    return existing;
  }

  const [yearStr, monthStr] = periodCode.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDate = `${periodCode}-01`;
  const endDate = `${periodCode}-${String(lastDay).padStart(2, "0")}`;

  await tx
    .insert(fiscalPeriods)
    .values({
      periodCode,
      startDate,
      endDate,
      status: "OPEN",
    })
    .onConflictDoNothing({ target: fiscalPeriods.periodCode });

  const [created] = await tx
    .select()
    .from(fiscalPeriods)
    .where(eq(fiscalPeriods.periodCode, periodCode))
    .limit(1);

  if (!created) {
    throw new AccountingServiceError(500, "FISCAL_PERIOD_ERROR", `Unable to resolve fiscal period ${periodCode}.`);
  }
  if (created.status !== "OPEN") {
    throw new AccountingServiceError(409, "FISCAL_PERIOD_CLOSED", `Fiscal period ${periodCode} is ${created.status}.`);
  }
  return created;
}

export function generateJournalNumber(entryDate: string, prefix = "JRN"): string {
  const ym = entryDate.slice(0, 7).replace("-", "");
  return `${prefix}-${ym}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

export function generateFeeNumber(entryDate: string): string {
  const ym = entryDate.slice(0, 7).replace("-", "");
  return `FEE-${ym}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

const SINGLE_POST_JOURNAL_TYPES = new Set([
  "PAYMENT_IN",
  "PAYMENT_OUT",
  "BOOKING_AR",
  "BOOKING_AP",
  "REMITTANCE_CLEAR",
  "CLIENT_REFUND",
  "FEE_STANDALONE",
  "FEE_CLIENT_AUTH",
]);

export async function postJournalWithLines(
  tx: DbTx,
  input: {
    entryDate: string;
    sourceType: string;
    sourceId: number | null;
    description: string;
    journal: BalancedJournalResult;
    partyId?: number | null;
    bookingId?: number | null;
    primaryBankAccountId?: number | null;
    primaryBankAccountCode?: string | null;
    feeAllocationAccountId?: number | null;
    reversesJournalId?: number | null;
    actorUid?: string | null;
    actorEmail?: string | null;
    prefix?: string;
  }
): Promise<{
  journalEntry: typeof journalEntries.$inferSelect;
  lines: Array<typeof journalLines.$inferSelect>;
}> {
  const period = await ensureOpenFiscalPeriod(tx, input.entryDate);
  const normalizedSourceType = input.sourceType.trim().toUpperCase().slice(0, 32);

  // Prevent duplicate active POSTED journals for single-post source documents (Rule 11).
  if (
    input.sourceId != null &&
    !input.reversesJournalId &&
    SINGLE_POST_JOURNAL_TYPES.has(normalizedSourceType)
  ) {
    const [existingPosted] = await tx
      .select({ id: journalEntries.id, journalNumber: journalEntries.journalNumber })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.sourceType, normalizedSourceType),
          eq(journalEntries.sourceId, input.sourceId),
          eq(journalEntries.status, "POSTED"),
          isNull(journalEntries.reversesJournalId)
        )
      )
      .limit(1);

    if (existingPosted) {
      throw new AccountingServiceError(
        409,
        "DUPLICATE_JOURNAL_POSTING",
        `Duplicate journal posting blocked: ${normalizedSourceType} #${input.sourceId} already has active POSTED journal ${existingPosted.journalNumber}. Use a reversal entry for corrections.`
      );
    }
  }

  const accountsByCode = await ensureSystemControlAccounts(tx);
  const journalNumber = generateJournalNumber(input.entryDate, input.prefix || "JRN");

  const postedAt = new Date();
  const [entry] = await tx
    .insert(journalEntries)
    .values({
      journalNumber,
      entryDate: input.entryDate,
      fiscalPeriodId: period.id,
      sourceType: normalizedSourceType,
      sourceId: input.sourceId,
      description: input.description.slice(0, 280),
      status: "POSTED",
      reversesJournalId: input.reversesJournalId ?? null,
      createdByUid: input.actorUid ?? null,
      approvedByUid: input.actorUid ?? null,
      approvedAt: postedAt,
      postedByUid: input.actorUid ?? null,
      postedAt,
    })
    .returning();

  const lineValues: Array<typeof journalLines.$inferInsert> = [];
  for (const line of input.journal.lines) {
    let resolvedAccountId: number | null = null;
    if (
      input.primaryBankAccountId &&
      input.primaryBankAccountCode &&
      line.accountCode === input.primaryBankAccountCode
    ) {
      resolvedAccountId = input.primaryBankAccountId;
    } else if (
      input.feeAllocationAccountId &&
      (line.accountCode === DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE ||
        line.accountCode === DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE ||
        line.accountCode === DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY)
    ) {
      resolvedAccountId = input.feeAllocationAccountId;
    }

    if (!resolvedAccountId) {
      const matched = accountsByCode.get(line.accountCode);
      if (!matched) {
        throw new AccountingServiceError(
          400,
          "COA_ACCOUNT_MISSING",
          `Chart of Account code "${line.accountCode}" was not found.`
        );
      }
      resolvedAccountId = matched.id;
    }

    lineValues.push({
      journalEntryId: entry.id,
      lineNo: line.lineNo,
      accountId: resolvedAccountId,
      partyId: input.partyId ?? null,
      bookingId: input.bookingId ?? null,
      txCurrency: line.txCurrency,
      txDebit: toDbNumeric4(line.txDebit),
      txCredit: toDbNumeric4(line.txCredit),
      fxRate: toDbRate6(line.fxRate),
      idrDebit: toDbNumeric2(line.idrDebit),
      idrCredit: toDbNumeric2(line.idrCredit),
    });
  }

  const insertedLines = await tx.insert(journalLines).values(lineValues).returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "JOURNAL_ENTRY",
    entityId: entry.id,
    action: input.reversesJournalId ? "REVERSE" : "POST",
    actorUid: input.actorUid ?? null,
    actorEmail: input.actorEmail ?? null,
    beforeJson: null,
    afterJson: JSON.stringify({
      journalNumber: entry.journalNumber,
      entryDate: entry.entryDate,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      totalIdrDebit: input.journal.totalIdrDebit,
      totalIdrCredit: input.journal.totalIdrCredit,
      lineCount: insertedLines.length,
    }),
    reason: input.description.slice(0, 500),
  });

  return { journalEntry: entry, lines: insertedLines };
}

export async function recordFeeLedgerEntry(
  tx: DbTx,
  input: {
    entryDate: string;
    sourcePaymentId: number | null;
    remittanceId: number | null;
    bookingId: number | null;
    feeRecord: ComputedFeeRecord;
    allocationAccountId: number | null;
    evidenceFileName?: string | null;
    evidenceFileData?: string | null;
    clientAuthorizedByUid?: string | null;
    clientAuthorizedAt?: Date | null;
    clientInvoiceDocumentId?: number | null;
    clientInvoiceLineId?: string | null;
    journalEntryId: number | null;
    notes?: string | null;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<typeof feeLedger.$inferSelect> {
  const [dup] = await tx
    .select({ id: feeLedger.id, feeNumber: feeLedger.feeNumber })
    .from(feeLedger)
    .where(eq(feeLedger.idempotencyKey, input.feeRecord.idempotencyKey))
    .limit(1);

  if (dup) {
    throw new AccountingServiceError(
      409,
      "DUPLICATE_FEE_IDEMPOTENCY",
      `Fee idempotencyKey "${input.feeRecord.idempotencyKey}" already recorded under ${dup.feeNumber}. Charging the same fee twice is prohibited.`
    );
  }

  const accountsByCode = await ensureSystemControlAccounts(tx);
  const resolvedAllocId =
    input.allocationAccountId ||
    accountsByCode.get(input.feeRecord.allocationAccountCode)?.id ||
    accountsByCode.get(DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE)?.id ||
    null;

  const feeNumber = generateFeeNumber(input.entryDate);
  const [savedFee] = await tx
    .insert(feeLedger)
    .values({
      feeNumber,
      sourcePaymentId: input.sourcePaymentId,
      remittanceId: input.remittanceId,
      bookingId: input.bookingId,
      feeCategory: input.feeRecord.feeCategory,
      feeBearer: input.feeRecord.feeBearer,
      currency: input.feeRecord.currency,
      amount: toDbNumeric4(input.feeRecord.amount),
      fxRate: toDbRate6(input.feeRecord.fxRate),
      idrAmount: toDbNumeric2(input.feeRecord.idrAmount),
      allocationAccountId: resolvedAllocId,
      evidenceRef: input.feeRecord.evidenceRef.slice(0, 180),
      evidenceFileName: input.evidenceFileName ? input.evidenceFileName.slice(0, 255) : null,
      evidenceFileData: input.evidenceFileData ?? null,
      clientAuthRef: input.feeRecord.clientAuthRef ? input.feeRecord.clientAuthRef.slice(0, 180) : null,
      clientAuthorizedByUid: input.clientAuthorizedByUid ?? null,
      clientAuthorizedAt: input.clientAuthorizedAt ?? null,
      clientInvoiceDocumentId: input.clientInvoiceDocumentId ?? null,
      clientInvoiceLineId: input.clientInvoiceLineId ?? null,
      journalEntryId: input.journalEntryId,
      status: "POSTED",
      idempotencyKey: input.feeRecord.idempotencyKey.slice(0, 120),
      legacyMigrated: false,
      notes: input.notes ?? null,
      createdByUid: input.actorUid ?? null,
    })
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "FEE_LEDGER",
    entityId: savedFee.id,
    action: "CREATE",
    actorUid: input.actorUid ?? null,
    actorEmail: input.actorEmail ?? null,
    beforeJson: null,
    afterJson: JSON.stringify({
      feeNumber: savedFee.feeNumber,
      feeBearer: savedFee.feeBearer,
      currency: savedFee.currency,
      amount: savedFee.amount,
      idrAmount: savedFee.idrAmount,
      evidenceRef: savedFee.evidenceRef,
      clientAuthRef: savedFee.clientAuthRef,
      journalEntryId: savedFee.journalEntryId,
    }),
    reason: input.notes ?? `Recorded ${savedFee.feeBearer} fee ${savedFee.feeNumber}`,
  });

  return savedFee;
}

export function resolveBookingContractRates(
  booking: typeof bookings.$inferSelect,
  fallbackInRate: number,
  fallbackOutRate: number
): {
  clientContractRate: string;
  vendorContractRate: string;
  clientCurrency: SupportedCurrency;
  vendorCurrency: SupportedCurrency;
} {
  const clientCurrency = (String(booking.clientCurrency || booking.currency || "SAR").toUpperCase() || "SAR") as SupportedCurrency;
  const vendorCurrency = (String(booking.vendorCurrency || booking.currency || "SAR").toUpperCase() || "SAR") as SupportedCurrency;

  let details: Record<string, unknown> = {};
  if (booking.serviceDetails) {
    try {
      const parsed = JSON.parse(booking.serviceDetails);
      if (parsed && typeof parsed === "object") details = parsed;
    } catch {
      details = {};
    }
  }

  const rawClientRate =
    clientCurrency === "IDR"
      ? 1
      : Number(booking.clientContractRate) > 0
        ? Number(booking.clientContractRate)
        : Number(details.initialContractRate) > 0
          ? Number(details.initialContractRate)
          : Number(details.manualExchangeRate) > 0
            ? Number(details.manualExchangeRate)
            : fallbackInRate > 0
              ? fallbackInRate
              : 1;

  const rawVendorRate =
    vendorCurrency === "IDR"
      ? 1
      : Number(booking.vendorContractRate) > 0
        ? Number(booking.vendorContractRate)
        : Number(details.initialVendorExchangeRate) > 0
          ? Number(details.initialVendorExchangeRate)
          : Number(details.vendorExchangeRate) > 0
            ? Number(details.vendorExchangeRate)
            : fallbackOutRate > 0
              ? fallbackOutRate
              : 1;

  return {
    clientContractRate: toDbRate6(rawClientRate),
    vendorContractRate: toDbRate6(rawVendorRate),
    clientCurrency,
    vendorCurrency,
  };
}

export async function postClientPayInAccounting(
  tx: DbTx,
  params: {
    payment: typeof payments.$inferSelect;
    booking: typeof bookings.$inferSelect;
    bankAccount: typeof accounts.$inferSelect;
    incomingFee?: {
      amount: number;
      currency: SupportedCurrency;
      rateToIdr: number;
      allocationAccountId: number | null;
      allocationAccountCode?: string | null;
      evidenceRef: string;
      evidenceFileName?: string | null;
      evidenceFileData?: string | null;
      idempotencyKey: string;
      notes?: string | null;
    } | null;
    settledClientArAmount?: number;
    settlementTarget?: "AR" | "CUSTOMER_ADVANCE";
    arRemainingOriginal?: number;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  updatedPayment: typeof payments.$inferSelect;
  journalEntry: typeof journalEntries.$inferSelect;
  feeEntry: typeof feeLedger.$inferSelect | null;
}> {
  const { payment, booking, bankAccount } = params;
  const receiptCurrency = String(payment.currency || "IDR").toUpperCase() as SupportedCurrency;
  const rates = resolveBookingContractRates(
    booking,
    Number(payment.originRate || payment.actualRate || 1),
    Number(payment.actualRate || 1)
  );

  // Lock clientContractRate on booking on first real monetary posting if not yet locked
  if (!booking.rateLockedAt) {
    await tx
      .update(bookings)
      .set({
        clientContractRate: rates.clientContractRate,
        vendorContractRate: rates.vendorContractRate,
        rateLockedAt: new Date(),
      })
      .where(eq(bookings.id, booking.id));
  }

  let existingKeys: ReadonlySet<string> | undefined;
  if (params.incomingFee && params.incomingFee.amount > 0) {
    const [existing] = await tx
      .select({ idempotencyKey: feeLedger.idempotencyKey })
      .from(feeLedger)
      .where(eq(feeLedger.idempotencyKey, params.incomingFee.idempotencyKey))
      .limit(1);
    if (existing) {
      existingKeys = new Set([existing.idempotencyKey]);
    }
  }

  try {
    const calc = calculateClientPayIn({
      bookingReference: booking.reference,
      clientCurrency: rates.clientCurrency,
      clientContractRate: rates.clientContractRate,
      receiptCurrency,
      grossReceivedAmount: payment.amount,
      settlementRateToIdr: receiptCurrency === "IDR" ? "1" : payment.actualRate,
      settledClientArAmount: params.settledClientArAmount ?? (payment.originAmount !== null ? Number(payment.originAmount) : undefined),
      settlementTarget: params.settlementTarget ?? (payment.approvalStatus === "PENDING_APPROVAL" ? "CUSTOMER_ADVANCE" : "AR"),
      arRemainingOriginal: params.arRemainingOriginal,
      bankAccountCode: bankAccount.code,
      incomingBankFee:
        params.incomingFee && params.incomingFee.amount > 0
          ? {
              amount: params.incomingFee.amount,
              currency: params.incomingFee.currency,
              rateToIdr: params.incomingFee.currency === "IDR" ? 1 : params.incomingFee.rateToIdr,
              bearer: "COMPANY",
              category: "BANK_WIRE",
              allocationAccountCode: params.incomingFee.allocationAccountCode || DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE,
              evidenceRef: params.incomingFee.evidenceRef,
              idempotencyKey: params.incomingFee.idempotencyKey,
            }
          : undefined,
      existingFeeIdempotencyKeys: existingKeys,
    });

    const { journalEntry } = await postJournalWithLines(tx, {
      entryDate: payment.transactionDate,
      sourceType: "PAYMENT_IN",
      sourceId: payment.id,
      description: `Client Pay In ${payment.number} · ${booking.reference}`,
      journal: calc.journal,
      partyId: payment.partyId,
      bookingId: booking.id,
      primaryBankAccountId: bankAccount.id,
      primaryBankAccountCode: bankAccount.code,
      feeAllocationAccountId: params.incomingFee?.allocationAccountId ?? null,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });

    let feeEntry: typeof feeLedger.$inferSelect | null = null;
    if (calc.feeRecord) {
      feeEntry = await recordFeeLedgerEntry(tx, {
        entryDate: payment.transactionDate,
        sourcePaymentId: payment.id,
        remittanceId: null,
        bookingId: booking.id,
        feeRecord: calc.feeRecord,
        allocationAccountId: params.incomingFee?.allocationAccountId ?? null,
        evidenceFileName: params.incomingFee?.evidenceFileName,
        evidenceFileData: params.incomingFee?.evidenceFileData,
        journalEntryId: journalEntry.id,
        notes: params.incomingFee?.notes ?? `Incoming bank fee on Client Pay In ${payment.number}`,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
      });
    }

    const [updatedPayment] = await tx
      .update(payments)
      .set({
        grossAmount: toDbNumeric4(calc.grossReceivedAmount),
        feeAmount: toDbNumeric4(calc.incomingFeeAmount),
        netAmount: toDbNumeric4(calc.netBankDepositAmount),
        grossBaseIdr: toDbNumeric2(calc.grossReceivedIdr),
        feeBaseIdr: toDbNumeric2(calc.incomingFeeIdr),
        netBaseIdr: toDbNumeric2(calc.netBankDepositIdr),
        feeBearer: calc.feeRecord ? "COMPANY" : "NONE",
        vendorSettlementModel: null,
        journalEntryId: journalEntry.id,
        createdByUid: params.actorUid ?? payment.createdByUid ?? null,
        approvedByUid: payment.approvalStatus === "APPROVED" ? params.actorUid ?? payment.approvedByUid ?? null : null,
        approvedAt: payment.approvalStatus === "APPROVED" ? payment.approvedAt ?? new Date() : null,
      })
      .where(eq(payments.id, payment.id))
      .returning();

    return { updatedPayment, journalEntry, feeEntry };
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }
}

export async function postVendorPayoutAccounting(
  tx: DbTx,
  params: {
    payment: typeof payments.$inferSelect;
    booking: typeof bookings.$inferSelect;
    bankAccount: typeof accounts.$inferSelect;
    remittanceId?: number | null;
    adminFee?: {
      amount: number;
      currency: SupportedCurrency;
      rateToIdr: number;
      bearer: ActiveFeeBearer;
      category?: FeeCategory;
      allocationAccountId: number | null;
      allocationAccountCode?: string | null;
      evidenceRef: string;
      evidenceFileName?: string | null;
      evidenceFileData?: string | null;
      idempotencyKey: string;
      notes?: string | null;
    } | null;
    vendorSettlementModel?: VendorSettlementModel | null;
    settledVendorApAmount?: number;
    settlementTarget?: "AP" | "VENDOR_ADVANCE" | "REMITTANCE_CLEARING";
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  updatedPayment: typeof payments.$inferSelect;
  journalEntry: typeof journalEntries.$inferSelect;
  feeEntry: typeof feeLedger.$inferSelect | null;
}> {
  const { payment, booking, bankAccount } = params;
  const payoutCurrency = String(payment.currency || "IDR").toUpperCase() as SupportedCurrency;
  const rates = resolveBookingContractRates(
    booking,
    Number(payment.actualRate || 1),
    Number(payment.originRate || payment.actualRate || 1)
  );

  if (!booking.rateLockedAt) {
    await tx
      .update(bookings)
      .set({
        clientContractRate: rates.clientContractRate,
        vendorContractRate: rates.vendorContractRate,
        rateLockedAt: new Date(),
      })
      .where(eq(bookings.id, booking.id));
  }

  let existingKeys: ReadonlySet<string> | undefined;
  if (params.adminFee && params.adminFee.amount > 0) {
    if (params.adminFee.bearer === "CLIENT") {
      throw new AccountingServiceError(
        400,
        "AUTO_CLIENT_FEE_FORBIDDEN",
        "Admin fee deduction from Vendor remittance MUST NOT automatically generate a Client invoice fee. Use explicit Client invoice authorization separately."
      );
    }
    const [existing] = await tx
      .select({ idempotencyKey: feeLedger.idempotencyKey })
      .from(feeLedger)
      .where(eq(feeLedger.idempotencyKey, params.adminFee.idempotencyKey))
      .limit(1);
    if (existing) {
      existingKeys = new Set([existing.idempotencyKey]);
    }
  }

  try {
    const resolvedOutTarget =
      params.settlementTarget ??
      (payment.approvalStatus === "PENDING_DELIVERY"
        ? "REMITTANCE_CLEARING"
        : payment.approvalStatus === "PENDING_APPROVAL"
          ? "VENDOR_ADVANCE"
          : "AP");

    const calc = calculateVendorPayout({
      bookingReference: booking.reference,
      vendorCurrency: rates.vendorCurrency,
      vendorContractRate: rates.vendorContractRate,
      payoutCurrency,
      grossTransferAmount: payment.amount,
      payoutRateToIdr: payoutCurrency === "IDR" ? "1" : payment.actualRate,
      settledVendorApAmount: params.settledVendorApAmount ?? (payment.originAmount !== null ? Number(payment.originAmount) : undefined),
      bankAccountCode: bankAccount.code,
      adminFee:
        params.adminFee && params.adminFee.amount > 0
          ? {
              amount: params.adminFee.amount,
              currency: params.adminFee.currency,
              rateToIdr: params.adminFee.currency === "IDR" ? 1 : params.adminFee.rateToIdr,
              bearer: params.adminFee.bearer,
              category: params.adminFee.category ?? (params.remittanceId ? "INTERMEDIARY" : "BANK_WIRE"),
              allocationAccountCode:
                params.adminFee.bearer === "VENDOR"
                  ? DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY
                  : params.adminFee.allocationAccountCode ||
                    (params.remittanceId ? DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE : DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE),
              evidenceRef: params.adminFee.evidenceRef,
              idempotencyKey: params.adminFee.idempotencyKey,
            }
          : undefined,
      vendorSettlementModel: params.vendorSettlementModel ?? "GROSS_WIRE",
      settlementTarget: resolvedOutTarget,
      existingFeeIdempotencyKeys: existingKeys,
    });

    const { journalEntry } = await postJournalWithLines(tx, {
      entryDate: payment.transactionDate,
      sourceType: "PAYMENT_OUT",
      sourceId: payment.id,
      description: `Vendor Pay Out ${payment.number} · ${booking.reference}`,
      journal: calc.journal,
      partyId: payment.partyId,
      bookingId: booking.id,
      primaryBankAccountId: bankAccount.id,
      primaryBankAccountCode: bankAccount.code,
      feeAllocationAccountId: calc.feeBearer === "COMPANY" ? (params.adminFee?.allocationAccountId ?? null) : null,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });

    let feeEntry: typeof feeLedger.$inferSelect | null = null;
    if (calc.feeRecord) {
      feeEntry = await recordFeeLedgerEntry(tx, {
        entryDate: payment.transactionDate,
        sourcePaymentId: payment.id,
        remittanceId: params.remittanceId ?? null,
        bookingId: booking.id,
        feeRecord: calc.feeRecord,
        allocationAccountId: params.adminFee?.allocationAccountId ?? null,
        evidenceFileName: params.adminFee?.evidenceFileName,
        evidenceFileData: params.adminFee?.evidenceFileData,
        journalEntryId: journalEntry.id,
        notes: params.adminFee?.notes ?? `Vendor payout admin fee (${calc.feeBearer}) on ${payment.number}`,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
      });
    }

    const [updatedPayment] = await tx
      .update(payments)
      .set({
        grossAmount: toDbNumeric4(calc.grossTransferAmount),
        feeAmount: toDbNumeric4(calc.adminFeeAmount),
        netAmount: toDbNumeric4(calc.netVendorReceiptAmount),
        grossBaseIdr: toDbNumeric2(calc.grossTransferIdr),
        feeBaseIdr: toDbNumeric2(calc.adminFeeIdr),
        netBaseIdr: toDbNumeric2(calc.netVendorReceiptIdr),
        bankOutflowAmount: toDbNumeric4(calc.bankOutflowAmount),
        bankOutflowBaseIdr: toDbNumeric2(calc.bankOutflowIdr),
        feeBearer: calc.feeBearer,
        vendorSettlementModel: calc.vendorSettlementModel,
        journalEntryId: journalEntry.id,
        createdByUid: params.actorUid ?? payment.createdByUid ?? null,
        approvedByUid:
          payment.approvalStatus === "APPROVED" || payment.approvalStatus === "SENT_TO_VENDOR"
            ? params.actorUid ?? payment.approvedByUid ?? null
            : null,
        approvedAt:
          payment.approvalStatus === "APPROVED" || payment.approvalStatus === "SENT_TO_VENDOR"
            ? payment.approvedAt ?? new Date()
            : null,
      })
      .where(eq(payments.id, payment.id))
      .returning();

    return { updatedPayment, journalEntry, feeEntry };
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }
}

export async function postStandaloneCompanyFeeAccounting(
  tx: DbTx,
  params: {
    payment: typeof payments.$inferSelect;
    booking: typeof bookings.$inferSelect | null;
    bankAccount: typeof accounts.$inferSelect;
    remittanceId?: number | null;
    allocationAccountId: number | null;
    allocationAccountCode?: string | null;
    evidenceRef: string;
    evidenceFileName?: string | null;
    evidenceFileData?: string | null;
    idempotencyKey: string;
    notes?: string | null;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  updatedPayment: typeof payments.$inferSelect;
  journalEntry: typeof journalEntries.$inferSelect;
  feeEntry: typeof feeLedger.$inferSelect;
}> {
  const { payment, bankAccount } = params;
  const currency = String(payment.currency || "IDR").toUpperCase() as SupportedCurrency;
  const fxRate = currency === "IDR" ? toDbRate6("1") : toDbRate6(payment.actualRate);
  const amount = roundForCurrency(payment.amount, currency, "HALF_UP");
  const idrAmount = convertCurrencyToIdr(amount, currency, fxRate, "HALF_UP");

  const feeRecord: ComputedFeeRecord = {
    feeBearer: "COMPANY",
    feeCategory: params.remittanceId ? "INTERMEDIARY" : "BANK_WIRE",
    currency,
    amount,
    fxRate,
    idrAmount,
    allocationAccountCode:
      params.allocationAccountCode ||
      (params.remittanceId ? DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE : DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE),
    evidenceRef: params.evidenceRef.trim(),
    idempotencyKey: params.idempotencyKey.trim(),
    clientAuthRef: null,
  };

  if (!feeRecord.evidenceRef) {
    throw new AccountingServiceError(400, "FEE_EVIDENCE_REQUIRED", "Every fee requires explicit evidenceRef.");
  }

  const journal = assertBalancedJournalLines([
    {
      accountCode: feeRecord.allocationAccountCode,
      side: "DEBIT",
      txCurrency: currency,
      txDebit: amount,
      txCredit: "0",
      fxRate,
      idrDebit: idrAmount,
      idrCredit: "0",
      memo: `Company admin fee ${payment.number} · ${feeRecord.evidenceRef}`,
    },
    {
      accountCode: bankAccount.code,
      side: "CREDIT",
      txCurrency: currency,
      txDebit: "0",
      txCredit: amount,
      fxRate,
      idrDebit: "0",
      idrCredit: idrAmount,
      memo: `Cash outflow for admin fee ${payment.number}`,
    },
  ]);

  const { journalEntry } = await postJournalWithLines(tx, {
    entryDate: payment.transactionDate,
    sourceType: "FEE_STANDALONE",
    sourceId: payment.id,
    description: `Standalone Admin Fee ${payment.number}${params.booking ? ` · ${params.booking.reference}` : ""}`,
    journal,
    partyId: payment.partyId,
    bookingId: params.booking?.id ?? null,
    primaryBankAccountId: bankAccount.id,
    primaryBankAccountCode: bankAccount.code,
    feeAllocationAccountId: params.allocationAccountId,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
  });

  const feeEntry = await recordFeeLedgerEntry(tx, {
    entryDate: payment.transactionDate,
    sourcePaymentId: payment.id,
    remittanceId: params.remittanceId ?? null,
    bookingId: params.booking?.id ?? null,
    feeRecord,
    allocationAccountId: params.allocationAccountId,
    evidenceFileName: params.evidenceFileName,
    evidenceFileData: params.evidenceFileData,
    journalEntryId: journalEntry.id,
    notes: params.notes ?? `Standalone Company admin fee ${payment.number}`,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
  });

  const [updatedPayment] = await tx
    .update(payments)
    .set({
      grossAmount: toDbNumeric4(amount),
      feeAmount: toDbNumeric4(amount),
      netAmount: toDbNumeric4("0"),
      grossBaseIdr: toDbNumeric2(idrAmount),
      feeBaseIdr: toDbNumeric2(idrAmount),
      netBaseIdr: toDbNumeric2("0"),
      bankOutflowAmount: toDbNumeric4(amount),
      bankOutflowBaseIdr: toDbNumeric2(idrAmount),
      feeBearer: "COMPANY",
      journalEntryId: journalEntry.id,
    })
    .where(eq(payments.id, payment.id))
    .returning();

  return { updatedPayment, journalEntry, feeEntry };
}

export async function authorizeClientFeeCharge(
  tx: DbTx,
  params: {
    bookingId: number;
    sourcePaymentId?: number | null;
    feeCurrency: SupportedCurrency;
    feeAmount: number;
    rateToIdr: number;
    category?: FeeCategory;
    description: string;
    evidenceRef: string;
    evidenceFileName?: string | null;
    evidenceFileData?: string | null;
    idempotencyKey: string;
    authorizationRef: string;
    authorizedByUid: string;
    authorizedAt?: string;
    entryDate: string;
    sourceTrigger?: string;
    actorEmail?: string | null;
  }
): Promise<{
  feeEntry: typeof feeLedger.$inferSelect;
  journalEntry: typeof journalEntries.$inferSelect;
  updatedDocument: typeof documents.$inferSelect | null;
}> {
  if (params.sourceTrigger === "VENDOR_REMITTANCE_AUTO_DEDUCTION") {
    throw new AccountingServiceError(
      400,
      "AUTO_CLIENT_FEE_FORBIDDEN",
      "Admin fee deduction from Vendor remittance MUST NOT automatically generate a Client invoice fee."
    );
  }

  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, params.bookingId));
  if (!booking) {
    throw new AccountingServiceError(404, "BOOKING_NOT_FOUND", "Booking tidak ditemukan.");
  }
  if (!booking.clientId) {
    throw new AccountingServiceError(400, "BOOKING_NO_CLIENT", `Booking ${booking.reference} belum memiliki Client.`);
  }

  if (params.sourcePaymentId) {
    const [srcPay] = await tx
      .select({ id: payments.id, direction: payments.direction })
      .from(payments)
      .where(eq(payments.id, params.sourcePaymentId));
    if (!srcPay) {
      throw new AccountingServiceError(404, "PAYMENT_NOT_FOUND", "Source payment tidak ditemukan.");
    }
  }

  const [dup] = await tx
    .select({ idempotencyKey: feeLedger.idempotencyKey })
    .from(feeLedger)
    .where(eq(feeLedger.idempotencyKey, params.idempotencyKey.trim()))
    .limit(1);

  const existingKeys = dup ? new Set([dup.idempotencyKey]) : undefined;
  const authorizedAtIso = params.authorizedAt || new Date().toISOString();

  let result;
  try {
    result = authorizeClientFeeInvoiceLine({
      bookingReference: booking.reference,
      feeCurrency: params.feeCurrency,
      feeAmount: params.feeAmount,
      rateToIdr: params.feeCurrency === "IDR" ? 1 : params.rateToIdr,
      category: params.category ?? "ADMIN",
      description: params.description,
      evidenceRef: params.evidenceRef,
      idempotencyKey: params.idempotencyKey,
      authorizationRef: params.authorizationRef,
      authorizedByUid: params.authorizedByUid,
      authorizedAt: authorizedAtIso,
      sourceTrigger: "EXPLICIT_CLIENT_CONTRACT_CHARGE",
      existingFeeIdempotencyKeys: existingKeys,
    });
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }

  const accountsByCode = await ensureSystemControlAccounts(tx);
  const recoveryAccId = accountsByCode.get(DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY)?.id ?? null;

  const { journalEntry } = await postJournalWithLines(tx, {
    entryDate: params.entryDate,
    sourceType: "FEE_CLIENT_AUTH",
    sourceId: params.sourcePaymentId ?? booking.id,
    description: `Authorized Client Admin Fee (${params.authorizationRef}) · ${booking.reference}`,
    journal: result.journal,
    partyId: booking.clientId,
    bookingId: booking.id,
    feeAllocationAccountId: recoveryAccId,
    actorUid: params.authorizedByUid,
    actorEmail: params.actorEmail,
  });

  const lineId = `AUTH-FEE-${randomUUID().slice(0, 8).toUpperCase()}`;

  // Attach separately identifiable line to non-finalized draft Invoice if one exists
  let updatedDocument: typeof documents.$inferSelect | null = null;
  const draftInvoices = await tx
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.bookingId, booking.id),
        eq(documents.documentType, "INVOICE"),
        eq(documents.isFinalized, false)
      )
    )
    .orderBy(desc(documents.id))
    .limit(1);

  const targetDraft = draftInvoices[0];
  if (targetDraft) {
    const [clientParty, bookingPays, settings] = await Promise.all([
      booking.clientId ? tx.select().from(parties).where(eq(parties.id, booking.clientId)) : Promise.resolve([]),
      tx.select().from(payments).where(eq(payments.bookingId, booking.id)),
      getSettings(),
    ]);

    const existingFeeRows = await tx
      .select()
      .from(feeLedger)
      .where(
        and(
          eq(feeLedger.bookingId, booking.id),
          eq(feeLedger.feeBearer, "CLIENT"),
          eq(feeLedger.status, "POSTED")
        )
      );

    const authorizedLines: AuthorizedClientFeeLine[] = [
      ...existingFeeRows.map((f) => ({
        id: f.clientInvoiceLineId || `FEE-${f.id}`,
        feeNumber: f.feeNumber,
        description: f.notes || "Authorized Administrative Fee",
        currency: f.currency,
        amount: Number(f.amount),
        fxRateToIdr: Number(f.fxRate),
        idrAmount: Number(f.idrAmount),
        authorizationRef: f.clientAuthRef || "",
        evidenceRef: f.evidenceRef,
      })),
      {
        id: lineId,
        description: result.invoiceLine.description,
        currency: result.invoiceLine.currency,
        amount: Number(result.invoiceLine.amount),
        fxRateToIdr: Number(result.invoiceLine.fxRateToIdr),
        idrAmount: Number(result.invoiceLine.idrAmount),
        authorizationRef: result.invoiceLine.authorizationRef,
        evidenceRef: result.invoiceLine.evidenceRef,
      },
    ];

    let parsedExisting: Record<string, unknown> = {};
    if (targetDraft.invoiceData) {
      try {
        parsedExisting = JSON.parse(targetDraft.invoiceData);
      } catch {
        parsedExisting = {};
      }
    }

    const refreshed = buildInvoiceFromBooking({
      booking,
      payments: bookingPays,
      client: clientParty[0] || null,
      company: settings.companyProfile,
      issueDate: typeof parsedExisting.invoiceDate === "string" ? parsedExisting.invoiceDate : undefined,
      authorizedClientFees: authorizedLines,
      overrides: {
        invoiceNumber: targetDraft.documentNumber,
        poNumber: typeof parsedExisting.poNumber === "string" ? parsedExisting.poNumber : "",
        terms: typeof parsedExisting.terms === "string" ? parsedExisting.terms : undefined,
        importantNotice: typeof parsedExisting.importantNotice === "string" ? parsedExisting.importantNotice : undefined,
        documentDesign: parsedExisting.documentDesign,
      },
    });

    const [savedDoc] = await tx
      .update(documents)
      .set({ invoiceData: JSON.stringify(refreshed) })
      .where(eq(documents.id, targetDraft.id))
      .returning();
    updatedDocument = savedDoc ?? null;
  }

  const feeEntry = await recordFeeLedgerEntry(tx, {
    entryDate: params.entryDate,
    sourcePaymentId: params.sourcePaymentId ?? null,
    remittanceId: null,
    bookingId: booking.id,
    feeRecord: result.feeRecord,
    allocationAccountId: recoveryAccId,
    evidenceFileName: params.evidenceFileName,
    evidenceFileData: params.evidenceFileData,
    clientAuthorizedByUid: params.authorizedByUid,
    clientAuthorizedAt: new Date(authorizedAtIso),
    clientInvoiceDocumentId: updatedDocument?.id ?? null,
    clientInvoiceLineId: lineId,
    journalEntryId: journalEntry.id,
    notes: result.invoiceLine.description,
    actorUid: params.authorizedByUid,
    actorEmail: params.actorEmail,
  });

  return { feeEntry, journalEntry, updatedDocument };
}

export async function reversePaymentAccounting(
  tx: DbTx,
  params: {
    originalPayment: typeof payments.$inferSelect;
    reversalPayment: typeof payments.$inferSelect;
    correctionDate: string;
    reason: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  reversalJournal: typeof journalEntries.$inferSelect | null;
  cascadedReversalJournals: Array<typeof journalEntries.$inferSelect>;
  reversedFeeCount: number;
}> {
  const { originalPayment, reversalPayment, correctionDate, reason } = params;
  let reversalJournal: typeof journalEntries.$inferSelect | null = null;
  const cascadedReversalJournals: Array<typeof journalEntries.$inferSelect> = [];

  if (originalPayment.journalEntryId) {
    const [origJournal] = await tx
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, originalPayment.journalEntryId));

    if (origJournal && origJournal.status !== "REVERSED") {
      const origLines = await tx
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, origJournal.id));

      const accountsAll = await tx.select().from(accounts);
      const codeById = new Map<number, string>(accountsAll.map((a) => [a.id, a.code]));

      const contraDraft = origLines.map((ln) => ({
        accountCode: codeById.get(ln.accountId) || DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE,
        side: Number(ln.idrDebit) > 0 ? ("CREDIT" as const) : ("DEBIT" as const),
        txCurrency: (String(ln.txCurrency || "IDR").toUpperCase() as SupportedCurrency),
        txDebit: Number(ln.txCredit) > 0 ? ln.txCredit : "0",
        txCredit: Number(ln.txDebit) > 0 ? ln.txDebit : "0",
        fxRate: ln.fxRate,
        idrDebit: Number(ln.idrCredit) > 0 ? ln.idrCredit : "0",
        idrCredit: Number(ln.idrDebit) > 0 ? ln.idrDebit : "0",
        memo: `Reversal of ${origJournal.journalNumber} (${reason})`,
      }));

      const balanced = assertBalancedJournalLines(contraDraft);
      const period = await ensureOpenFiscalPeriod(tx, correctionDate);
      const revJrnNum = generateJournalNumber(correctionDate, "JRN-REV");

      const [revJrn] = await tx
        .insert(journalEntries)
        .values({
          journalNumber: revJrnNum,
          entryDate: correctionDate,
          fiscalPeriodId: period.id,
          sourceType: "PAYMENT_REVERSAL",
          sourceId: reversalPayment.id,
          description: `Reversal ${origJournal.journalNumber} · ${originalPayment.number} (${reason})`.slice(0, 280),
          status: "POSTED",
          reversesJournalId: origJournal.id,
          createdByUid: params.actorUid ?? null,
          approvedByUid: params.actorUid ?? null,
        })
        .returning();

      const revLineRows: Array<typeof journalLines.$inferInsert> = origLines.map((ln, i) => ({
        journalEntryId: revJrn.id,
        lineNo: i + 1,
        accountId: ln.accountId,
        partyId: ln.partyId,
        bookingId: ln.bookingId,
        txCurrency: ln.txCurrency,
        txDebit: ln.txCredit,
        txCredit: ln.txDebit,
        fxRate: ln.fxRate,
        idrDebit: ln.idrCredit,
        idrCredit: ln.idrDebit,
      }));
      if (revLineRows.length > 0) {
        await tx.insert(journalLines).values(revLineRows);
      }

      await tx
        .update(journalEntries)
        .set({ status: "REVERSED" })
        .where(eq(journalEntries.id, origJournal.id));

      await tx
        .update(payments)
        .set({ journalEntryId: revJrn.id })
        .where(eq(payments.id, reversalPayment.id));

      await tx.insert(accountingAuditLogs).values({
        entityType: "JOURNAL_ENTRY",
        entityId: revJrn.id,
        action: "REVERSE",
        actorUid: params.actorUid ?? null,
        actorEmail: params.actorEmail ?? null,
        beforeJson: JSON.stringify({ originalJournalId: origJournal.id, journalNumber: origJournal.journalNumber }),
        afterJson: JSON.stringify({
          reversalJournalId: revJrn.id,
          journalNumber: revJrn.journalNumber,
          totalIdr: balanced.totalIdrDebit,
        }),
        reason,
      });

      reversalJournal = revJrn;
    }
  }

  // Mark linked fee_ledger rows REVERSED
  const linkedFees = await tx
    .select()
    .from(feeLedger)
    .where(and(eq(feeLedger.sourcePaymentId, originalPayment.id), eq(feeLedger.status, "POSTED")));

  if (linkedFees.length > 0) {
    await tx
      .update(feeLedger)
      .set({
        status: "REVERSED",
        notes: sql`COALESCE(${feeLedger.notes}, '') || ' [REVERSED: ' || ${reason} || ']'`,
      })
      .where(inArray(feeLedger.id, linkedFees.map((f) => f.id)));

    for (const fee of linkedFees) {
      await tx.insert(accountingAuditLogs).values({
        entityType: "FEE_LEDGER",
        entityId: fee.id,
        action: "REVERSE",
        actorUid: params.actorUid ?? null,
        actorEmail: params.actorEmail ?? null,
        beforeJson: JSON.stringify({ status: fee.status, feeNumber: fee.feeNumber }),
        afterJson: JSON.stringify({ status: "REVERSED", reversalJournalId: reversalJournal?.id ?? null }),
        reason,
      });
    }
  }

  // Cascade reversal to any posted clearing/reclassification journals linked to this payment
  const linkedSideJournals = await tx
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.sourceId, originalPayment.id),
        ne(journalEntries.status, "REVERSED"),
        inArray(journalEntries.sourceType, [
          "REMITTANCE_CLEAR",
          "CLIENT_ADVANCE_CLEAR",
          "VENDOR_ADVANCE_CLEAR",
        ])
      )
    )
    .orderBy(desc(journalEntries.id));

  for (const sj of linkedSideJournals) {
    if (sj.id === originalPayment.journalEntryId) continue;
    const rev = await reverseJournalEntryById(tx, {
      journalEntryId: sj.id,
      reversalDate: correctionDate,
      reason: `Cascade reversal for ${originalPayment.number}: ${reason}`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });
    cascadedReversalJournals.push(rev.reversalJournal);
  }

  return {
    reversalJournal,
    cascadedReversalJournals,
    reversedFeeCount: linkedFees.length,
  };
}

/* ==========================================================================
   PHASE 5 — BOOKING AR/AP RECOGNITION, REMITTANCE CLEARING, IMMUTABLE JOURNALS,
   FISCAL PERIOD CONTROLS & UNREALIZED FX REVALUATION
   ========================================================================== */

export async function postBookingRecognitionAccounting(
  tx: DbTx,
  params: {
    booking: typeof bookings.$inferSelect;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  arJournalEntry: typeof journalEntries.$inferSelect | null;
  apJournalEntry: typeof journalEntries.$inferSelect | null;
}> {
  const { booking } = params;
  const rates = resolveBookingContractRates(booking, 1, 1);
  const revenueIncludedInLaB2b = isBookingRevenueIncludedInLaB2b(booking);
  let recognized;
  try {
    recognized = buildBookingRecognitionJournals({
      bookingReference: booking.reference,
      service: booking.service,
      clientCurrency: rates.clientCurrency,
      vendorCurrency: rates.vendorCurrency,
      sellAmount: revenueIncludedInLaB2b ? 0 : booking.sell,
      hppAmount: booking.hpp,
      clientContractRate: rates.clientContractRate,
      vendorContractRate: rates.vendorContractRate,
    });
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }

  let arJournalEntry: typeof journalEntries.$inferSelect | null = null;
  let apJournalEntry: typeof journalEntries.$inferSelect | null = null;

  if (recognized.arJournal && !booking.arJournalEntryId) {
    const posted = await postJournalWithLines(tx, {
      entryDate: booking.invoiceDate,
      sourceType: "BOOKING_AR",
      sourceId: booking.id,
      description: `Booking AR Recognition · ${booking.reference} (${booking.service})`,
      journal: recognized.arJournal,
      partyId: booking.clientId ?? null,
      bookingId: booking.id,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      prefix: "JRN-AR",
    });
    arJournalEntry = posted.journalEntry;
  }

  if (recognized.apJournal && !booking.apJournalEntryId) {
    const posted = await postJournalWithLines(tx, {
      entryDate: booking.invoiceDate,
      sourceType: "BOOKING_AP",
      sourceId: booking.id,
      description: `Booking COGS & AP Recognition · ${booking.reference} (${booking.service})`,
      journal: recognized.apJournal,
      partyId: booking.vendorId ?? null,
      bookingId: booking.id,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      prefix: "JRN-AP",
    });
    apJournalEntry = posted.journalEntry;
  }

  if (arJournalEntry || apJournalEntry) {
    const now = new Date();
    await tx
      .update(bookings)
      .set({
        ...(arJournalEntry ? { arJournalEntryId: arJournalEntry.id, arRecognizedAt: now } : {}),
        ...(apJournalEntry ? { apJournalEntryId: apJournalEntry.id, apRecognizedAt: now } : {}),
      })
      .where(eq(bookings.id, booking.id));
  }

  return { arJournalEntry, apJournalEntry };
}

export async function reverseBookingRecognitionAccounting(
  tx: DbTx,
  params: {
    booking: typeof bookings.$inferSelect;
    correctionDate: string;
    reason: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  arReversal: typeof journalEntries.$inferSelect | null;
  apReversal: typeof journalEntries.$inferSelect | null;
}> {
  let arReversal: typeof journalEntries.$inferSelect | null = null;
  let apReversal: typeof journalEntries.$inferSelect | null = null;

  for (const jId of [params.booking.arJournalEntryId, params.booking.apJournalEntryId]) {
    if (!jId) continue;
    const [existing] = await tx.select().from(journalEntries).where(eq(journalEntries.id, jId)).limit(1);
    if (!existing || existing.status === "REVERSED") continue;
    const rev = await reverseJournalEntryById(tx, {
      journalEntryId: jId,
      reversalDate: params.correctionDate,
      reason: `Booking ${params.booking.reference} · ${params.reason}`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });
    if (jId === params.booking.arJournalEntryId) arReversal = rev.reversalJournal;
    else apReversal = rev.reversalJournal;
  }

  return { arReversal, apReversal };
}

export async function postRemittanceClearingDeliveryAccounting(
  tx: DbTx,
  params: {
    payment: typeof payments.$inferSelect;
    booking: typeof bookings.$inferSelect | null;
    deliveryDate: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{ clearingJournal: typeof journalEntries.$inferSelect | null }> {
  const { payment, booking } = params;
  if (!payment.journalEntryId || !booking) {
    return { clearingJournal: null };
  }

  // Idempotency: return existing active clearing journal if already posted
  const [existingClearing] = await tx
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.sourceType, "REMITTANCE_CLEAR"),
        eq(journalEntries.sourceId, payment.id),
        eq(journalEntries.status, "POSTED")
      )
    )
    .orderBy(desc(journalEntries.id))
    .limit(1);
  if (existingClearing) {
    return { clearingJournal: existingClearing };
  }

  // Only clear if the original payout actually posted to 1130 REMITTANCE_CLEARING
  const clearingLines = await tx
    .select({
      idrDebit: journalLines.idrDebit,
      txDebit: journalLines.txDebit,
      txCurrency: journalLines.txCurrency,
      accountCode: accounts.code,
    })
    .from(journalLines)
    .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
    .where(
      and(
        eq(journalLines.journalEntryId, payment.journalEntryId),
        eq(accounts.code, DEFAULT_COA_CODES.REMITTANCE_CLEARING)
      )
    );

  if (!clearingLines.length || Number(clearingLines[0].idrDebit) <= 0) {
    return { clearingJournal: null };
  }

  const rates = resolveBookingContractRates(booking, Number(payment.actualRate || 1), Number(payment.originRate || payment.actualRate || 1));
  const clearingCurrency = String(clearingLines[0].txCurrency || payment.currency || "SAR").toUpperCase() as SupportedCurrency;
  const clearingAmount = Number(clearingLines[0].txDebit) > 0 ? clearingLines[0].txDebit : payment.amount;
  const clearingRate = clearingCurrency === "IDR" ? "1" : payment.actualRate;

  const built = buildRemittanceClearingDeliveryJournal({
    bookingReference: booking.reference,
    vendorCurrency: rates.vendorCurrency,
    clearingCurrency,
    vendorContractRate: rates.vendorContractRate,
    clearingRateToIdr: clearingRate,
    clearingAmount,
    apSettledOriginalAmount: payment.originAmount !== null ? Number(payment.originAmount) : undefined,
  });

  const posted = await postJournalWithLines(tx, {
    entryDate: params.deliveryDate,
    sourceType: "REMITTANCE_CLEAR",
    sourceId: payment.id,
    description: `Clear Remittance 1130 → AP Vendor · ${payment.number} (${booking.reference})`,
    journal: built.journal,
    partyId: payment.partyId,
    bookingId: booking.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    prefix: "JRN-CLR",
  });

  return { clearingJournal: posted.journalEntry };
}

export async function reclassifyClientAdvanceToArAccounting(
  tx: DbTx,
  params: {
    payment: typeof payments.$inferSelect;
    booking: typeof bookings.$inferSelect | null;
    reclassificationDate: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{ clearingJournal: typeof journalEntries.$inferSelect | null }> {
  const { payment, booking } = params;
  if (!payment.journalEntryId || !booking) {
    return { clearingJournal: null };
  }

  const [existing] = await tx
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.sourceType, "CLIENT_ADVANCE_CLEAR"),
        eq(journalEntries.sourceId, payment.id),
        eq(journalEntries.status, "POSTED")
      )
    )
    .orderBy(desc(journalEntries.id))
    .limit(1);
  if (existing) {
    return { clearingJournal: existing };
  }

  const advanceLines = await tx
    .select({
      idrCredit: journalLines.idrCredit,
      txCredit: journalLines.txCredit,
      txCurrency: journalLines.txCurrency,
      fxRate: journalLines.fxRate,
    })
    .from(journalLines)
    .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
    .where(
      and(
        eq(journalLines.journalEntryId, payment.journalEntryId),
        eq(accounts.code, DEFAULT_COA_CODES.CUSTOMER_ADVANCE)
      )
    );

  const positiveLines = advanceLines.filter((l) => Number(l.idrCredit) > 0);
  if (positiveLines.length === 0) {
    return { clearingJournal: null };
  }

  let advIdr = "0.00";
  let advTx = "0";
  for (const ln of positiveLines) {
    advIdr = addDecimals(advIdr, ln.idrCredit);
    advTx = addDecimals(advTx, ln.txCredit);
  }
  const advCurrency = String(positiveLines[0].txCurrency || payment.currency || "IDR").toUpperCase() as SupportedCurrency;
  const advRate = advCurrency === "IDR" ? toDbRate6("1") : toDbRate6(positiveLines[0].fxRate || payment.actualRate || "1");

  const cCur = String(booking.clientCurrency || booking.currency || "SAR").toUpperCase() as SupportedCurrency;
  const vCur = String(booking.vendorCurrency || booking.currency || "SAR").toUpperCase() as SupportedCurrency;
  const rates = resolveBookingContractRates(
    booking,
    Number(payment.originRate || payment.actualRate || (cCur === "IDR" ? 1 : getDefaultManualRate(cCur))),
    Number(vCur === "IDR" ? 1 : getDefaultManualRate(vCur))
  );

  let settledOrig: string | null = null;
  if (payment.originAmount !== null && Number(payment.originAmount) > 0 && String(payment.originCurrency || "").toUpperCase() === rates.clientCurrency) {
    settledOrig = roundForCurrency(payment.originAmount, rates.clientCurrency);
  } else if (advCurrency === rates.clientCurrency && Number(advTx) > 0) {
    settledOrig = roundForCurrency(advTx, rates.clientCurrency);
  } else if (String(payment.currency || "").toUpperCase() === rates.clientCurrency && Number(payment.amount) > 0) {
    settledOrig = roundForCurrency(payment.amount, rates.clientCurrency);
  }

  const arBookIdr =
    settledOrig !== null
      ? convertCurrencyToIdr(settledOrig, rates.clientCurrency, rates.clientContractRate, "HALF_UP")
      : toDbNumeric2(advIdr);

  const draft: Parameters<typeof assertBalancedJournalLines>[0] = [
    {
      accountCode: DEFAULT_COA_CODES.CUSTOMER_ADVANCE,
      side: "DEBIT",
      txCurrency: advCurrency,
      txDebit: roundForCurrency(advTx, advCurrency),
      txCredit: "0",
      fxRate: advRate,
      idrDebit: toDbNumeric2(advIdr),
      idrCredit: "0",
      memo: `Reclassify Customer Advance → AR (${payment.number})`,
    },
    {
      accountCode: DEFAULT_COA_CODES.AR_CLIENT,
      side: "CREDIT",
      txCurrency: settledOrig !== null ? rates.clientCurrency : "IDR",
      txDebit: "0",
      txCredit: settledOrig !== null ? settledOrig : toDbNumeric2(arBookIdr),
      fxRate: settledOrig !== null ? rates.clientContractRate : "1",
      idrDebit: "0",
      idrCredit: toDbNumeric2(arBookIdr),
      memo: `Apply approved Client Advance to AR (${booking.reference})`,
    },
  ];

  const diff = subDecimals(toDbNumeric2(advIdr), toDbNumeric2(arBookIdr));
  if (compareDecimals(diff, "0") > 0) {
    draft.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_GAIN,
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: toDbNumeric2(diff),
      fxRate: "1",
      idrDebit: "0",
      idrCredit: toDbNumeric2(diff),
      memo: `Realized FX Gain on Client Advance approval (${booking.reference})`,
    });
  } else if (compareDecimals(diff, "0") < 0) {
    const lossAbs = toDbNumeric2(absDecimal(diff));
    draft.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_LOSS,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: lossAbs,
      txCredit: "0",
      fxRate: "1",
      idrDebit: lossAbs,
      idrCredit: "0",
      memo: `Realized FX Loss on Client Advance approval (${booking.reference})`,
    });
  }

  const journal = assertBalancedJournalLines(draft);
  const posted = await postJournalWithLines(tx, {
    entryDate: params.reclassificationDate,
    sourceType: "CLIENT_ADVANCE_CLEAR",
    sourceId: payment.id,
    description: `Clear Customer Advance 2200 → AR Client · ${payment.number} (${booking.reference})`,
    journal,
    partyId: payment.partyId,
    bookingId: booking.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    prefix: "JRN-ADV",
  });

  return { clearingJournal: posted.journalEntry };
}

export async function postVendorAdvanceToApClearingAccounting(
  tx: DbTx,
  params: {
    payment: typeof payments.$inferSelect;
    booking: typeof bookings.$inferSelect | null;
    clearingDate: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{ clearingJournal: typeof journalEntries.$inferSelect | null }> {
  const { payment, booking } = params;
  if (!payment.journalEntryId || !booking) {
    return { clearingJournal: null };
  }

  const [existing] = await tx
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.sourceType, "VENDOR_ADVANCE_CLEAR"),
        eq(journalEntries.sourceId, payment.id),
        eq(journalEntries.status, "POSTED")
      )
    )
    .orderBy(desc(journalEntries.id))
    .limit(1);
  if (existing) {
    return { clearingJournal: existing };
  }

  const advanceLines = await tx
    .select({
      idrDebit: journalLines.idrDebit,
      txDebit: journalLines.txDebit,
      txCurrency: journalLines.txCurrency,
      fxRate: journalLines.fxRate,
    })
    .from(journalLines)
    .innerJoin(accounts, eq(journalLines.accountId, accounts.id))
    .where(
      and(
        eq(journalLines.journalEntryId, payment.journalEntryId),
        eq(accounts.code, DEFAULT_COA_CODES.VENDOR_ADVANCE)
      )
    );

  const positiveLines = advanceLines.filter((l) => Number(l.idrDebit) > 0);
  if (positiveLines.length === 0) {
    return { clearingJournal: null };
  }

  let advIdr = "0.00";
  let advTx = "0";
  for (const ln of positiveLines) {
    advIdr = addDecimals(advIdr, ln.idrDebit);
    advTx = addDecimals(advTx, ln.txDebit);
  }
  const advCurrency = String(positiveLines[0].txCurrency || payment.currency || "IDR").toUpperCase() as SupportedCurrency;
  const advRate = advCurrency === "IDR" ? toDbRate6("1") : toDbRate6(positiveLines[0].fxRate || payment.actualRate || "1");

  const cCur = String(booking.clientCurrency || booking.currency || "SAR").toUpperCase() as SupportedCurrency;
  const vCur = String(booking.vendorCurrency || booking.currency || "SAR").toUpperCase() as SupportedCurrency;
  const rates = resolveBookingContractRates(
    booking,
    Number(cCur === "IDR" ? 1 : getDefaultManualRate(cCur)),
    Number(payment.originRate || payment.actualRate || (vCur === "IDR" ? 1 : getDefaultManualRate(vCur)))
  );

  let settledOrig: string | null = null;
  if (payment.originAmount !== null && Number(payment.originAmount) > 0 && String(payment.originCurrency || "").toUpperCase() === rates.vendorCurrency) {
    settledOrig = roundForCurrency(payment.originAmount, rates.vendorCurrency);
  } else if (advCurrency === rates.vendorCurrency && Number(advTx) > 0) {
    settledOrig = roundForCurrency(advTx, rates.vendorCurrency);
  } else if (String(payment.currency || "").toUpperCase() === rates.vendorCurrency && Number(payment.amount) > 0) {
    settledOrig = roundForCurrency(payment.amount, rates.vendorCurrency);
  }

  const apBookIdr =
    settledOrig !== null
      ? convertCurrencyToIdr(settledOrig, rates.vendorCurrency, rates.vendorContractRate, "HALF_UP")
      : toDbNumeric2(advIdr);

  const draft: Parameters<typeof assertBalancedJournalLines>[0] = [
    {
      accountCode: DEFAULT_COA_CODES.AP_VENDOR,
      side: "DEBIT",
      txCurrency: settledOrig !== null ? rates.vendorCurrency : "IDR",
      txDebit: settledOrig !== null ? settledOrig : toDbNumeric2(apBookIdr),
      txCredit: "0",
      fxRate: settledOrig !== null ? rates.vendorContractRate : "1",
      idrDebit: toDbNumeric2(apBookIdr),
      idrCredit: "0",
      memo: `Apply Vendor Advance to AP (${booking.reference})`,
    },
    {
      accountCode: DEFAULT_COA_CODES.VENDOR_ADVANCE,
      side: "CREDIT",
      txCurrency: advCurrency,
      txDebit: "0",
      txCredit: roundForCurrency(advTx, advCurrency),
      fxRate: advRate,
      idrDebit: "0",
      idrCredit: toDbNumeric2(advIdr),
      memo: `Clear Vendor Advance 1120 (${payment.number})`,
    },
  ];

  const diff = subDecimals(toDbNumeric2(apBookIdr), toDbNumeric2(advIdr));
  if (compareDecimals(diff, "0") > 0) {
    draft.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_GAIN,
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: toDbNumeric2(diff),
      fxRate: "1",
      idrDebit: "0",
      idrCredit: toDbNumeric2(diff),
      memo: `Realized FX Gain on Vendor Advance clearing (${booking.reference})`,
    });
  } else if (compareDecimals(diff, "0") < 0) {
    const lossAbs = toDbNumeric2(absDecimal(diff));
    draft.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_LOSS,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: lossAbs,
      txCredit: "0",
      fxRate: "1",
      idrDebit: lossAbs,
      idrCredit: "0",
      memo: `Realized FX Loss on Vendor Advance clearing (${booking.reference})`,
    });
  }

  const journal = assertBalancedJournalLines(draft);
  const posted = await postJournalWithLines(tx, {
    entryDate: params.clearingDate,
    sourceType: "VENDOR_ADVANCE_CLEAR",
    sourceId: payment.id,
    description: `Clear Vendor Advance 1120 → AP Vendor · ${payment.number} (${booking.reference})`,
    journal,
    partyId: payment.partyId,
    bookingId: booking.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    prefix: "JRN-VCL",
  });

  return { clearingJournal: posted.journalEntry };
}

export async function postClientRefundAccounting(
  tx: DbTx,
  params: {
    payment: typeof payments.$inferSelect;
    booking: typeof bookings.$inferSelect;
    bankAccount: typeof accounts.$inferSelect;
    refundTarget?: "AR" | "CUSTOMER_ADVANCE";
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  updatedPayment: typeof payments.$inferSelect;
  journalEntry: typeof journalEntries.$inferSelect;
}> {
  const { payment, booking, bankAccount } = params;
  const refundCurrency = String(payment.currency || "IDR").toUpperCase() as SupportedCurrency;
  const refundAmount = roundForCurrency(payment.amount, refundCurrency, "HALF_UP");
  const refundRate =
    refundCurrency === "IDR"
      ? toDbRate6("1")
      : toDbRate6(Number(payment.actualRate) > 0 ? payment.actualRate : getDefaultManualRate(refundCurrency));
  const refundIdr = convertCurrencyToIdr(refundAmount, refundCurrency, refundRate, "HALF_UP");

  const cCur = String(booking.clientCurrency || booking.currency || "SAR").toUpperCase() as SupportedCurrency;
  const vCur = String(booking.vendorCurrency || booking.currency || "SAR").toUpperCase() as SupportedCurrency;
  const rates = resolveBookingContractRates(
    booking,
    Number(payment.originRate || payment.actualRate || (cCur === "IDR" ? 1 : getDefaultManualRate(cCur))),
    Number(vCur === "IDR" ? 1 : getDefaultManualRate(vCur))
  );

  let originAmt: string | null = null;
  if (
    payment.originAmount !== null &&
    Number(payment.originAmount) > 0 &&
    String(payment.originCurrency || "").toUpperCase() === rates.clientCurrency
  ) {
    originAmt = roundForCurrency(payment.originAmount, rates.clientCurrency, "HALF_UP");
  } else if (refundCurrency === rates.clientCurrency) {
    originAmt = refundAmount;
  }

  const targetCode =
    params.refundTarget === "CUSTOMER_ADVANCE"
      ? DEFAULT_COA_CODES.CUSTOMER_ADVANCE
      : DEFAULT_COA_CODES.AR_CLIENT;

  const arBookIdr =
    originAmt !== null
      ? convertCurrencyToIdr(originAmt, rates.clientCurrency, rates.clientContractRate, "HALF_UP")
      : refundIdr;

  const draft: Parameters<typeof assertBalancedJournalLines>[0] = [
    {
      accountCode: targetCode,
      side: "DEBIT",
      txCurrency: originAmt !== null ? rates.clientCurrency : "IDR",
      txDebit: originAmt !== null ? originAmt : toDbNumeric2(arBookIdr),
      txCredit: "0",
      fxRate: originAmt !== null ? rates.clientContractRate : "1",
      idrDebit: toDbNumeric2(arBookIdr),
      idrCredit: "0",
      memo: `Client refund ${payment.number} · ${booking.reference}`,
    },
    {
      accountCode: bankAccount.code,
      side: "CREDIT",
      txCurrency: refundCurrency,
      txDebit: "0",
      txCredit: refundAmount,
      fxRate: refundRate,
      idrDebit: "0",
      idrCredit: toDbNumeric2(refundIdr),
      memo: `Cash refund disbursed to client (${payment.number})`,
    },
  ];

  const diff = subDecimals(toDbNumeric2(arBookIdr), toDbNumeric2(refundIdr));
  if (compareDecimals(diff, "0") > 0) {
    draft.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_GAIN,
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: toDbNumeric2(diff),
      fxRate: "1",
      idrDebit: "0",
      idrCredit: toDbNumeric2(diff),
      memo: `Realized FX Gain on Client Refund (${booking.reference})`,
    });
  } else if (compareDecimals(diff, "0") < 0) {
    const lossAbs = toDbNumeric2(absDecimal(diff));
    draft.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_LOSS,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: lossAbs,
      txCredit: "0",
      fxRate: "1",
      idrDebit: lossAbs,
      idrCredit: "0",
      memo: `Realized FX Loss on Client Refund (${booking.reference})`,
    });
  }

  let journal: BalancedJournalResult;
  try {
    journal = assertBalancedJournalLines(draft);
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }

  const { journalEntry } = await postJournalWithLines(tx, {
    entryDate: payment.transactionDate,
    sourceType: "CLIENT_REFUND",
    sourceId: payment.id,
    description: `Client Refund ${payment.number} · ${booking.reference}`,
    journal,
    partyId: payment.partyId,
    bookingId: booking.id,
    primaryBankAccountId: bankAccount.id,
    primaryBankAccountCode: bankAccount.code,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    prefix: "JRN-RFD",
  });

  const [updatedPayment] = await tx
    .update(payments)
    .set({
      grossAmount: toDbNumeric4(refundAmount),
      feeAmount: "0.0000",
      netAmount: toDbNumeric4(refundAmount),
      grossBaseIdr: toDbNumeric2(refundIdr),
      feeBaseIdr: "0.00",
      netBaseIdr: toDbNumeric2(refundIdr),
      bankOutflowAmount: toDbNumeric4(refundAmount),
      bankOutflowBaseIdr: toDbNumeric2(refundIdr),
      feeBearer: "NONE",
      vendorSettlementModel: null,
      journalEntryId: journalEntry.id,
      createdByUid: params.actorUid ?? payment.createdByUid ?? null,
      approvedByUid: params.actorUid ?? payment.approvedByUid ?? null,
      approvedAt: payment.approvedAt ?? new Date(),
    })
    .where(eq(payments.id, payment.id))
    .returning();

  return { updatedPayment, journalEntry };
}

export async function postManualJournalEntry(
  tx: DbTx,
  params: {
    entryDate: string;
    description: string;
    sourceType?: string;
    sourceId?: number | null;
    partyId?: number | null;
    bookingId?: number | null;
    lines: Array<{
      accountCode?: string;
      accountId?: number;
      txCurrency?: SupportedCurrency;
      txDebit?: string | number;
      txCredit?: string | number;
      fxRate?: string | number;
      idrDebit?: string | number;
      idrCredit?: string | number;
      memo?: string;
    }>;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  journalEntry: typeof journalEntries.$inferSelect;
  lines: Array<typeof journalLines.$inferSelect>;
}> {
  if (!String(params.description || "").trim()) {
    throw new AccountingServiceError(400, "JOURNAL_DESCRIPTION_REQUIRED", "Deskripsi jurnal wajib diisi.");
  }
  if (!Array.isArray(params.lines) || params.lines.length < 2) {
    throw new AccountingServiceError(400, "JOURNAL_UNBALANCED", "Jurnal manual minimal memiliki 2 baris (Debit & Credit).");
  }

  const accountsByCode = await ensureSystemControlAccounts(tx);
  const allAccs = Array.from(accountsByCode.values());
  const byId = new Map(allAccs.map((a) => [a.id, a]));

  const draftLines = params.lines.map((raw, i) => {
    const acc = raw.accountId
      ? byId.get(Number(raw.accountId))
      : raw.accountCode
        ? accountsByCode.get(String(raw.accountCode).trim())
        : undefined;
    if (!acc) {
      throw new AccountingServiceError(
        400,
        "COA_ACCOUNT_MISSING",
        `Baris ${i + 1}: Akun COA (${raw.accountCode || raw.accountId || "?"}) tidak ditemukan.`
      );
    }

    const txCurrency = (String(raw.txCurrency || acc.currency || "IDR").toUpperCase() || "IDR") as SupportedCurrency;
    if (!["IDR", "USD", "SAR"].includes(txCurrency)) {
      throw new AccountingServiceError(400, "UNSUPPORTED_CURRENCY", `Mata uang tidak didukung: ${txCurrency}`);
    }

    const fxRate = txCurrency === "IDR" ? "1" : toDbRate6(raw.fxRate ?? 1);
    if (txCurrency !== "IDR" && Number(fxRate) <= 0) {
      throw new AccountingServiceError(400, "INVALID_RATE", `Baris ${i + 1}: Kurs mata uang ${txCurrency} harus > 0.`);
    }

    const rawTxD = Number(raw.txDebit ?? 0);
    const rawTxC = Number(raw.txCredit ?? 0);
    const rawIdrD = raw.idrDebit !== undefined && raw.idrDebit !== "" ? Number(raw.idrDebit) : txCurrency === "IDR" ? rawTxD : Number(convertCurrencyToIdr(rawTxD, txCurrency, fxRate));
    const rawIdrC = raw.idrCredit !== undefined && raw.idrCredit !== "" ? Number(raw.idrCredit) : txCurrency === "IDR" ? rawTxC : Number(convertCurrencyToIdr(rawTxC, txCurrency, fxRate));

    if (rawIdrD > 0 && rawIdrC > 0) {
      throw new AccountingServiceError(400, "JOURNAL_LINE_INVALID", `Baris ${i + 1}: Satu baris jurnal tidak boleh memiliki Debit dan Credit sekaligus.`);
    }

    return {
      accountCode: acc.code,
      side: rawIdrD > 0 ? ("DEBIT" as const) : ("CREDIT" as const),
      txCurrency,
      txDebit: roundForCurrency(rawTxD > 0 ? rawTxD : rawIdrD > 0 && txCurrency === "IDR" ? rawIdrD : 0, txCurrency),
      txCredit: roundForCurrency(rawTxC > 0 ? rawTxC : rawIdrC > 0 && txCurrency === "IDR" ? rawIdrC : 0, txCurrency),
      fxRate,
      idrDebit: toDbNumeric2(rawIdrD),
      idrCredit: toDbNumeric2(rawIdrC),
      memo: String(raw.memo || params.description).slice(0, 200),
    };
  });

  let balanced: BalancedJournalResult;
  try {
    balanced = assertBalancedJournalLines(draftLines);
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }

  return postJournalWithLines(tx, {
    entryDate: params.entryDate,
    sourceType: params.sourceType || "MANUAL_ADJUSTMENT",
    sourceId: params.sourceId ?? null,
    description: params.description.trim(),
    journal: balanced,
    partyId: params.partyId ?? null,
    bookingId: params.bookingId ?? null,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    prefix: "JRN-MAN",
  });
}

export async function reverseJournalEntryById(
  tx: DbTx,
  params: {
    journalEntryId: number;
    reversalDate: string;
    reason: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  originalJournal: typeof journalEntries.$inferSelect;
  reversalJournal: typeof journalEntries.$inferSelect;
  reversalLines: Array<typeof journalLines.$inferSelect>;
}> {
  const reason = String(params.reason || "").trim();
  if (!reason) {
    throw new AccountingServiceError(400, "REVERSAL_REASON_REQUIRED", "Alasan reversal jurnal wajib diisi.");
  }

  const [origJournal] = await tx
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, params.journalEntryId))
    .limit(1);

  if (!origJournal) {
    throw new AccountingServiceError(404, "JOURNAL_NOT_FOUND", "Jurnal tidak ditemukan.");
  }
  if (origJournal.status === "DRAFT" || origJournal.status === "APPROVED") {
    throw new AccountingServiceError(
      409,
      "JOURNAL_NOT_POSTED",
      `Jurnal ${origJournal.journalNumber} berstatus ${origJournal.status} dan belum diposting. Batalkan draft alih-alih melakukan reversal.`
    );
  }
  if (origJournal.status === "REVERSED") {
    throw new AccountingServiceError(
      409,
      "JOURNAL_ALREADY_REVERSED",
      `Jurnal ${origJournal.journalNumber} sudah berstatus REVERSED dan tidak boleh di-reverse dua kali.`
    );
  }

  const origLines = await tx
    .select()
    .from(journalLines)
    .where(eq(journalLines.journalEntryId, origJournal.id))
    .orderBy(asc(journalLines.lineNo));

  if (!origLines.length) {
    throw new AccountingServiceError(400, "JOURNAL_EMPTY", `Jurnal ${origJournal.journalNumber} tidak memiliki baris jurnal.`);
  }

  const accountsAll = await tx.select().from(accounts);
  const codeById = new Map<number, string>(accountsAll.map((a) => [a.id, a.code]));

  const contraDraft = origLines.map((ln) => ({
    accountCode: codeById.get(ln.accountId) || DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE,
    side: Number(ln.idrDebit) > 0 ? ("CREDIT" as const) : ("DEBIT" as const),
    txCurrency: (String(ln.txCurrency || "IDR").toUpperCase() as SupportedCurrency),
    txDebit: Number(ln.txCredit) > 0 ? ln.txCredit : "0",
    txCredit: Number(ln.txDebit) > 0 ? ln.txDebit : "0",
    fxRate: ln.fxRate,
    idrDebit: Number(ln.idrCredit) > 0 ? ln.idrCredit : "0",
    idrCredit: Number(ln.idrDebit) > 0 ? ln.idrDebit : "0",
    memo: `Reversal of ${origJournal.journalNumber}: ${reason}`.slice(0, 200),
  }));

  const balanced = assertBalancedJournalLines(contraDraft);
  const period = await ensureOpenFiscalPeriod(tx, params.reversalDate);
  const revJrnNum = generateJournalNumber(params.reversalDate, "JRN-REV");
  const revPostedAt = new Date();

  const [revJrn] = await tx
    .insert(journalEntries)
    .values({
      journalNumber: revJrnNum,
      entryDate: params.reversalDate,
      fiscalPeriodId: period.id,
      sourceType: "JOURNAL_REVERSAL",
      sourceId: origJournal.id,
      description: `Reversal ${origJournal.journalNumber} (${reason})`.slice(0, 280),
      status: "POSTED",
      reversesJournalId: origJournal.id,
      createdByUid: params.actorUid ?? null,
      approvedByUid: params.actorUid ?? null,
      approvedAt: revPostedAt,
      postedByUid: params.actorUid ?? null,
      postedAt: revPostedAt,
    })
    .returning();

  const revLineRows: Array<typeof journalLines.$inferInsert> = origLines.map((ln, idx) => ({
    journalEntryId: revJrn.id,
    lineNo: idx + 1,
    accountId: ln.accountId,
    partyId: ln.partyId,
    bookingId: ln.bookingId,
    txCurrency: ln.txCurrency,
    txDebit: ln.txCredit,
    txCredit: ln.txDebit,
    fxRate: ln.fxRate,
    idrDebit: ln.idrCredit,
    idrCredit: ln.idrDebit,
  }));
  const reversalLines = await tx.insert(journalLines).values(revLineRows).returning();

  const [updatedOriginal] = await tx
    .update(journalEntries)
    .set({ status: "REVERSED" })
    .where(eq(journalEntries.id, origJournal.id))
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "JOURNAL_ENTRY",
    entityId: revJrn.id,
    action: "REVERSE",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({
      originalJournalId: origJournal.id,
      originalJournalNumber: origJournal.journalNumber,
      originalStatus: origJournal.status,
    }),
    afterJson: JSON.stringify({
      reversalJournalId: revJrn.id,
      reversalJournalNumber: revJrn.journalNumber,
      totalIdr: balanced.totalIdrDebit,
    }),
    reason,
  });

  return {
    originalJournal: updatedOriginal ?? origJournal,
    reversalJournal: revJrn,
    reversalLines,
  };
}

export async function createDraftJournalEntry(
  tx: DbTx,
  params: {
    entryDate: string;
    description: string;
    sourceType?: string;
    sourceId?: number | null;
    partyId?: number | null;
    bookingId?: number | null;
    lines: Array<{
      accountCode?: string;
      accountId?: number;
      txCurrency?: SupportedCurrency;
      txDebit?: string | number;
      txCredit?: string | number;
      fxRate?: string | number;
      idrDebit?: string | number;
      idrCredit?: string | number;
      memo?: string;
    }>;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
): Promise<{
  journalEntry: typeof journalEntries.$inferSelect;
  lines: Array<typeof journalLines.$inferSelect>;
}> {
  if (!String(params.description || "").trim()) {
    throw new AccountingServiceError(400, "JOURNAL_DESCRIPTION_REQUIRED", "Deskripsi jurnal wajib diisi.");
  }
  if (!Array.isArray(params.lines) || params.lines.length < 2) {
    throw new AccountingServiceError(400, "JOURNAL_UNBALANCED", "Jurnal draft minimal memiliki 2 baris (Debit & Credit).");
  }

  const period = await ensureOpenFiscalPeriod(tx, params.entryDate);
  const accountsByCode = await ensureSystemControlAccounts(tx);
  const byId = new Map(Array.from(accountsByCode.values()).map((a) => [a.id, a]));

  const draftLines = params.lines.map((raw, i) => {
    const acc = raw.accountId
      ? byId.get(Number(raw.accountId))
      : raw.accountCode
        ? accountsByCode.get(String(raw.accountCode).trim())
        : undefined;
    if (!acc) {
      throw new AccountingServiceError(
        400,
        "COA_ACCOUNT_MISSING",
        `Baris ${i + 1}: Akun COA (${raw.accountCode || raw.accountId || "?"}) tidak ditemukan.`
      );
    }
    const txCurrency = (String(raw.txCurrency || acc.currency || "IDR").toUpperCase() || "IDR") as SupportedCurrency;
    if (!["IDR", "USD", "SAR"].includes(txCurrency)) {
      throw new AccountingServiceError(400, "UNSUPPORTED_CURRENCY", `Mata uang tidak didukung: ${txCurrency}`);
    }
    const fxRate = txCurrency === "IDR" ? "1" : toDbRate6(raw.fxRate ?? 1);
    if (txCurrency !== "IDR" && Number(fxRate) <= 0) {
      throw new AccountingServiceError(400, "INVALID_RATE", `Baris ${i + 1}: Kurs mata uang ${txCurrency} harus > 0.`);
    }
    const rawTxD = Number(raw.txDebit ?? 0);
    const rawTxC = Number(raw.txCredit ?? 0);
    const rawIdrD = raw.idrDebit !== undefined && raw.idrDebit !== "" ? Number(raw.idrDebit) : txCurrency === "IDR" ? rawTxD : Number(convertCurrencyToIdr(rawTxD, txCurrency, fxRate));
    const rawIdrC = raw.idrCredit !== undefined && raw.idrCredit !== "" ? Number(raw.idrCredit) : txCurrency === "IDR" ? rawTxC : Number(convertCurrencyToIdr(rawTxC, txCurrency, fxRate));
    if (rawIdrD > 0 && rawIdrC > 0) {
      throw new AccountingServiceError(400, "JOURNAL_LINE_INVALID", `Baris ${i + 1}: Satu baris jurnal tidak boleh memiliki Debit dan Credit sekaligus.`);
    }
    return {
      accountCode: acc.code,
      side: rawIdrD > 0 ? ("DEBIT" as const) : ("CREDIT" as const),
      txCurrency,
      txDebit: roundForCurrency(rawTxD > 0 ? rawTxD : rawIdrD > 0 && txCurrency === "IDR" ? rawIdrD : 0, txCurrency),
      txCredit: roundForCurrency(rawTxC > 0 ? rawTxC : rawIdrC > 0 && txCurrency === "IDR" ? rawIdrC : 0, txCurrency),
      fxRate,
      idrDebit: toDbNumeric2(rawIdrD),
      idrCredit: toDbNumeric2(rawIdrC),
      memo: String(raw.memo || params.description).slice(0, 200),
    };
  });

  let balanced: BalancedJournalResult;
  try {
    balanced = assertBalancedJournalLines(draftLines);
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }

  const journalNumber = generateJournalNumber(params.entryDate, "JRN-DRF");
  const [entry] = await tx
    .insert(journalEntries)
    .values({
      journalNumber,
      entryDate: params.entryDate,
      fiscalPeriodId: period.id,
      sourceType: String(params.sourceType || "MANUAL_ADJUSTMENT").slice(0, 32),
      sourceId: params.sourceId ?? null,
      description: params.description.trim().slice(0, 280),
      status: "DRAFT",
      reversesJournalId: null,
      createdByUid: params.actorUid ?? null,
      approvedByUid: null,
      approvedAt: null,
      postedByUid: null,
      postedAt: null,
    })
    .returning();

  const lineValues: Array<typeof journalLines.$inferInsert> = balanced.lines.map((line) => {
    const matched = accountsByCode.get(line.accountCode)!;
    return {
      journalEntryId: entry.id,
      lineNo: line.lineNo,
      accountId: matched.id,
      partyId: params.partyId ?? null,
      bookingId: params.bookingId ?? null,
      txCurrency: line.txCurrency,
      txDebit: toDbNumeric4(line.txDebit),
      txCredit: toDbNumeric4(line.txCredit),
      fxRate: toDbRate6(line.fxRate),
      idrDebit: toDbNumeric2(line.idrDebit),
      idrCredit: toDbNumeric2(line.idrCredit),
    };
  });
  const insertedLines = await tx.insert(journalLines).values(lineValues).returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "JOURNAL_ENTRY",
    entityId: entry.id,
    action: "CREATE_DRAFT",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: null,
    afterJson: JSON.stringify({
      journalNumber: entry.journalNumber,
      entryDate: entry.entryDate,
      status: entry.status,
      totalIdrDebit: balanced.totalIdrDebit,
      totalIdrCredit: balanced.totalIdrCredit,
      lineCount: insertedLines.length,
    }),
    reason: params.description.trim().slice(0, 500),
  });

  return { journalEntry: entry, lines: insertedLines };
}

export async function approveJournalEntryById(
  tx: DbTx,
  params: {
    journalEntryId: number;
    actorUid: string;
    actorEmail?: string | null;
    reason?: string;
  }
): Promise<typeof journalEntries.$inferSelect> {
  const [entry] = await tx
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, params.journalEntryId))
    .limit(1);
  if (!entry) {
    throw new AccountingServiceError(404, "JOURNAL_NOT_FOUND", "Jurnal tidak ditemukan.");
  }
  if (entry.status !== "DRAFT") {
    throw new AccountingServiceError(
      409,
      "JOURNAL_INVALID_STATE",
      `Hanya jurnal berstatus DRAFT yang dapat disetujui (status saat ini: ${entry.status}).`
    );
  }
  if (entry.createdByUid && params.actorUid && entry.createdByUid === params.actorUid) {
    throw new AccountingServiceError(
      403,
      "MAKER_CHECKER_VIOLATION",
      "Pembuat jurnal (maker) tidak boleh menyetujui jurnalnya sendiri (checker harus pengguna berbeda)."
    );
  }

  await ensureOpenFiscalPeriod(tx, entry.entryDate);
  const existingLines = await tx
    .select()
    .from(journalLines)
    .where(eq(journalLines.journalEntryId, entry.id));
  if (existingLines.length < 2) {
    throw new AccountingServiceError(400, "JOURNAL_UNBALANCED", "Jurnal draft minimal memiliki 2 baris.");
  }
  const accountsAll = await tx.select().from(accounts);
  const codeById = new Map<number, string>(accountsAll.map((a) => [a.id, a.code]));
  assertBalancedJournalLines(
    existingLines.map((ln) => ({
      accountCode: codeById.get(ln.accountId) || DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE,
      side: Number(ln.idrDebit) > 0 ? ("DEBIT" as const) : ("CREDIT" as const),
      txCurrency: String(ln.txCurrency || "IDR").toUpperCase() as SupportedCurrency,
      txDebit: ln.txDebit,
      txCredit: ln.txCredit,
      fxRate: ln.fxRate,
      idrDebit: ln.idrDebit,
      idrCredit: ln.idrCredit,
      memo: entry.description,
    }))
  );

  const now = new Date();
  const [updated] = await tx
    .update(journalEntries)
    .set({
      status: "APPROVED",
      approvedByUid: params.actorUid,
      approvedAt: now,
    })
    .where(eq(journalEntries.id, entry.id))
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "JOURNAL_ENTRY",
    entityId: entry.id,
    action: "APPROVE",
    actorUid: params.actorUid,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({ status: "DRAFT", createdByUid: entry.createdByUid }),
    afterJson: JSON.stringify({ status: "APPROVED", approvedByUid: params.actorUid, approvedAt: now.toISOString() }),
    reason: params.reason ? String(params.reason).slice(0, 500) : "Draft journal approved (maker-checker verified).",
  });

  return updated ?? entry;
}

export async function postApprovedJournalEntryById(
  tx: DbTx,
  params: {
    journalEntryId: number;
    actorUid: string;
    actorEmail?: string | null;
    reason?: string;
  }
): Promise<typeof journalEntries.$inferSelect> {
  const [entry] = await tx
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, params.journalEntryId))
    .limit(1);
  if (!entry) {
    throw new AccountingServiceError(404, "JOURNAL_NOT_FOUND", "Jurnal tidak ditemukan.");
  }
  if (entry.status !== "APPROVED") {
    throw new AccountingServiceError(
      409,
      "JOURNAL_INVALID_STATE",
      `Hanya jurnal berstatus APPROVED yang dapat diposting (status saat ini: ${entry.status}).`
    );
  }
  await ensureOpenFiscalPeriod(tx, entry.entryDate);
  const existingLines = await tx
    .select()
    .from(journalLines)
    .where(eq(journalLines.journalEntryId, entry.id));
  if (existingLines.length < 2) {
    throw new AccountingServiceError(400, "JOURNAL_UNBALANCED", "Jurnal tidak memiliki baris seimbang.");
  }
  const accountsAll = await tx.select().from(accounts);
  const codeById = new Map<number, string>(accountsAll.map((a) => [a.id, a.code]));
  const balanced = assertBalancedJournalLines(
    existingLines.map((ln) => ({
      accountCode: codeById.get(ln.accountId) || DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE,
      side: Number(ln.idrDebit) > 0 ? ("DEBIT" as const) : ("CREDIT" as const),
      txCurrency: String(ln.txCurrency || "IDR").toUpperCase() as SupportedCurrency,
      txDebit: ln.txDebit,
      txCredit: ln.txCredit,
      fxRate: ln.fxRate,
      idrDebit: ln.idrDebit,
      idrCredit: ln.idrCredit,
      memo: entry.description,
    }))
  );

  const now = new Date();
  const [updated] = await tx
    .update(journalEntries)
    .set({
      status: "POSTED",
      postedByUid: params.actorUid,
      postedAt: now,
    })
    .where(eq(journalEntries.id, entry.id))
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "JOURNAL_ENTRY",
    entityId: entry.id,
    action: "POST_APPROVED",
    actorUid: params.actorUid,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({ status: "APPROVED", approvedByUid: entry.approvedByUid }),
    afterJson: JSON.stringify({
      status: "POSTED",
      postedByUid: params.actorUid,
      postedAt: now.toISOString(),
      totalIdrDebit: balanced.totalIdrDebit,
      totalIdrCredit: balanced.totalIdrCredit,
    }),
    reason: params.reason ? String(params.reason).slice(0, 500) : "Approved journal posted to GL.",
  });

  return updated ?? entry;
}

export async function discardDraftJournalEntryById(
  tx: DbTx,
  params: {
    journalEntryId: number;
    actorUid: string;
    actorEmail?: string | null;
    reason?: string;
  }
): Promise<boolean> {
  const [entry] = await tx
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, params.journalEntryId))
    .limit(1);
  if (!entry) {
    throw new AccountingServiceError(404, "JOURNAL_NOT_FOUND", "Jurnal tidak ditemukan.");
  }
  if (entry.status !== "DRAFT") {
    throw new AccountingServiceError(
      409,
      "JOURNAL_IMMUTABLE",
      "Jurnal akuntansi bersifat permanen (immutable) dan tidak boleh dihapus setelah disetujui/diposting. Gunakan Reverse Journal untuk koreksi."
    );
  }
  await tx.delete(journalLines).where(eq(journalLines.journalEntryId, entry.id));
  await tx.delete(journalEntries).where(eq(journalEntries.id, entry.id));
  await tx.insert(accountingAuditLogs).values({
    entityType: "JOURNAL_ENTRY",
    entityId: entry.id,
    action: "DISCARD_DRAFT",
    actorUid: params.actorUid,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({ journalNumber: entry.journalNumber, status: "DRAFT" }),
    afterJson: null,
    reason: params.reason ? String(params.reason).slice(0, 500) : "Unposted draft journal discarded.",
  });
  return true;
}

export async function recordImmutableJournalAttempt(
  tx: DbTx,
  params: { journalEntryId: number; method: string; actorUid?: string | null; reason?: string }
): Promise<void> {
  await tx.insert(accountingAuditLogs).values({
    entityType: "JOURNAL_ENTRY",
    entityId: params.journalEntryId,
    action: `BLOCKED_${params.method.toUpperCase()}`,
    actorUid: params.actorUid ?? null,
    beforeJson: null,
    afterJson: null,
    reason: params.reason || "Blocked direct mutation on posted immutable journal entry. Use reversal entry instead.",
  });
}

export async function listFiscalPeriods(tx: DbTx) {
  return tx.select().from(fiscalPeriods).orderBy(desc(fiscalPeriods.periodCode));
}

export async function closeFiscalPeriod(
  tx: DbTx,
  params: { periodCode: string; actorUid?: string | null; actorEmail?: string | null; reason?: string }
) {
  const code = String(params.periodCode || "").trim();
  if (!/^\d{4}-\d{2}$/.test(code)) {
    throw new AccountingServiceError(400, "INVALID_PERIOD_CODE", "Kode periode harus berformat YYYY-MM.");
  }
  await ensureOpenFiscalPeriod(tx, `${code}-01`).catch(async (err) => {
    if (err instanceof AccountingServiceError && err.code === "FISCAL_PERIOD_CLOSED") return;
    throw err;
  });

  const [period] = await tx.select().from(fiscalPeriods).where(eq(fiscalPeriods.periodCode, code)).limit(1);
  if (!period) throw new AccountingServiceError(404, "PERIOD_NOT_FOUND", `Periode ${code} tidak ditemukan.`);
  if (period.status === "CLOSED" || period.status === "LOCKED") {
    throw new AccountingServiceError(409, "FISCAL_PERIOD_ALREADY_CLOSED", `Periode ${code} sudah ditutup.`);
  }

  // Integrity check: verify every journal in this period has exact debit = credit
  const periodJournals = await tx
    .select({ id: journalEntries.id, journalNumber: journalEntries.journalNumber })
    .from(journalEntries)
    .where(eq(journalEntries.fiscalPeriodId, period.id));

  if (periodJournals.length > 0) {
    const lines = await tx
      .select({
        journalEntryId: journalLines.journalEntryId,
        idrDebit: journalLines.idrDebit,
        idrCredit: journalLines.idrCredit,
      })
      .from(journalLines)
      .where(inArray(journalLines.journalEntryId, periodJournals.map((j) => j.id)));

    const sums = new Map<number, { d: string; c: string }>();
    for (const l of lines) {
      const slot = sums.get(l.journalEntryId) || { d: "0", c: "0" };
      slot.d = addDecimals(slot.d, l.idrDebit);
      slot.c = addDecimals(slot.c, l.idrCredit);
      sums.set(l.journalEntryId, slot);
    }
    for (const j of periodJournals) {
      const s = sums.get(j.id) || { d: "0", c: "0" };
      if (compareDecimals(s.d, s.c) !== 0) {
        throw new AccountingServiceError(
          409,
          "PERIOD_CLOSE_UNBALANCED_JOURNAL",
          `Tidak dapat menutup periode ${code}: Jurnal ${j.journalNumber} tidak seimbang (${s.d} vs ${s.c}).`
        );
      }
    }
  }

  const [closed] = await tx
    .update(fiscalPeriods)
    .set({
      status: "CLOSED",
      closedByUid: params.actorUid ?? "finance-controller",
      closedAt: new Date(),
    })
    .where(eq(fiscalPeriods.id, period.id))
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "FISCAL_PERIOD",
    entityId: period.id,
    action: "CLOSE",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({ status: period.status, periodCode: period.periodCode }),
    afterJson: JSON.stringify({ status: closed.status, periodCode: closed.periodCode }),
    reason: params.reason || `Closed fiscal period ${code}`,
  });

  return closed;
}

export async function reopenFiscalPeriod(
  tx: DbTx,
  params: { periodCode: string; actorUid?: string | null; actorEmail?: string | null; reason: string }
) {
  const code = String(params.periodCode || "").trim();
  const reason = String(params.reason || "").trim();
  if (!reason) {
    throw new AccountingServiceError(400, "REOPEN_REASON_REQUIRED", "Alasan pembukaan kembali periode wajib diisi.");
  }
  const [period] = await tx.select().from(fiscalPeriods).where(eq(fiscalPeriods.periodCode, code)).limit(1);
  if (!period) throw new AccountingServiceError(404, "PERIOD_NOT_FOUND", `Periode ${code} tidak ditemukan.`);

  const [reopened] = await tx
    .update(fiscalPeriods)
    .set({ status: "OPEN", closedByUid: null, closedAt: null })
    .where(eq(fiscalPeriods.id, period.id))
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "FISCAL_PERIOD",
    entityId: period.id,
    action: "REOPEN",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({ status: period.status, periodCode: period.periodCode }),
    afterJson: JSON.stringify({ status: "OPEN", periodCode: period.periodCode }),
    reason,
  });

  return reopened;
}

export async function upsertFxRate(
  tx: DbTx,
  params: {
    baseCurrency: "USD" | "SAR";
    quoteCurrency?: "IDR";
    rateType?: string;
    rate: number;
    effectiveDate: string;
    source?: string;
    actorUid?: string | null;
  }
) {
  const baseCurrency = String(params.baseCurrency || "").toUpperCase();
  if (baseCurrency !== "USD" && baseCurrency !== "SAR") {
    throw new AccountingServiceError(400, "UNSUPPORTED_CURRENCY", "FX rate pair hanya mendukung USD atau SAR terhadap IDR.");
  }
  if (!Number.isFinite(params.rate) || params.rate <= 0) {
    throw new AccountingServiceError(400, "INVALID_RATE", "Kurs FX harus lebih besar dari 0.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.effectiveDate)) {
    throw new AccountingServiceError(400, "INVALID_DATE", "Tanggal efektif harus YYYY-MM-DD.");
  }

  const rateType = String(params.rateType || "CLOSING").toUpperCase().slice(0, 24);
  const [saved] = await tx
    .insert(fxRates)
    .values({
      baseCurrency,
      quoteCurrency: "IDR",
      rateType,
      rate: toDbRate6(params.rate),
      effectiveDate: params.effectiveDate,
      source: String(params.source || "MANUAL").slice(0, 60),
      createdByUid: params.actorUid ?? null,
    })
    .onConflictDoUpdate({
      target: [fxRates.baseCurrency, fxRates.quoteCurrency, fxRates.rateType, fxRates.effectiveDate],
      set: {
        rate: toDbRate6(params.rate),
        source: String(params.source || "MANUAL").slice(0, 60),
      },
    })
    .returning();

  return saved;
}

export async function collectOpenMonetaryPositionsForRevaluation(
  tx: DbTx,
  asOfDate: string
): Promise<MonetaryPositionInput[]> {
  const allAccounts = await tx.select().from(accounts);
  const allPayments = await tx.select().from(payments);
  const allBookings = await tx.select().from(bookings);
  const accById = new Map(allAccounts.map((a) => [a.id, a]));
  const glLines = await tx
    .select({
      accountId: journalLines.accountId,
      txCurrency: journalLines.txCurrency,
      txDebit: journalLines.txDebit,
      txCredit: journalLines.txCredit,
      idrDebit: journalLines.idrDebit,
      idrCredit: journalLines.idrCredit,
      entryDate: journalEntries.entryDate,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
    .where(sql`${journalEntries.entryDate} <= ${asOfDate}`);

  const positions: MonetaryPositionInput[] = [];

  // 1. Foreign currency bank accounts
  const bankAccTotals = new Map<number, { native: string; idr: string }>();
  for (const acc of allAccounts) {
    const ccy = String(acc.currency || "IDR").toUpperCase();
    if (acc.type === "ASSET" && acc.isBankAccount && (ccy === "USD" || ccy === "SAR")) {
      bankAccTotals.set(acc.id, {
        native: String(acc.nativeOpeningBalance || "0"),
        idr: String(acc.idrOpeningBalance || acc.openingBalance || "0"),
      });
    }
  }
  for (const ln of glLines) {
    const slot = bankAccTotals.get(ln.accountId);
    if (!slot) continue;
    const acc = accById.get(ln.accountId);
    if (acc && String(ln.txCurrency).toUpperCase() === String(acc.currency).toUpperCase()) {
      slot.native = subDecimals(addDecimals(slot.native, ln.txDebit), ln.txCredit);
    }
    slot.idr = subDecimals(addDecimals(slot.idr, ln.idrDebit), ln.idrCredit);
  }

  for (const [accId, totals] of bankAccTotals.entries()) {
    const acc = accById.get(accId)!;
    const ccy = String(acc.currency).toUpperCase() as SupportedCurrency;
    if (Math.abs(Number(totals.native)) > 0.0001) {
      positions.push({
        positionId: `BANK-${acc.code}`,
        positionType: "BANK",
        accountCode: acc.code,
        currency: ccy,
        nativeBalance: totals.native,
        bookValuationIdr: totals.idr,
      });
    }
  }

  // 2. Open foreign-currency AR & AP positions on non-cancelled bookings
  for (const b of allBookings) {
    if (String(b.status || "").toUpperCase() === "CANCELLED" || b.invoiceDate > asOfDate) continue;
    const rates = resolveBookingContractRates(b, 1, 1);
    const activeBkPays = allPayments.filter(
      (p) =>
        p.bookingId === b.id &&
        p.transactionDate <= asOfDate &&
        !["VOIDED", "REVERSAL"].includes(String(p.approvalStatus || "").toUpperCase()) &&
        Number(p.amount) > 0 &&
        !String(p.notes || "").includes("[REMITTANCE_ADMIN_FEE") &&
        !String(p.notes || "").includes("[BOOKING_ADMIN_FEE") &&
        !String(p.notes || "").includes("[CHARGE_ADMIN_TO_AGENT")
    );

    if (rates.clientCurrency === "USD" || rates.clientCurrency === "SAR") {
      const paidOrigin = activeBkPays
        .filter((p) => p.direction === "in")
        .reduce(
          (sum, p) =>
            addDecimals(
              sum,
              p.originAmount !== null && p.originCurrency === rates.clientCurrency
                ? p.originAmount
                : String(p.currency).toUpperCase() === rates.clientCurrency
                  ? p.amount
                  : "0"
            ),
          "0"
        );
      const remAr = subDecimals(b.sell, paidOrigin);
      if (compareDecimals(remAr, "0.01") > 0) {
        positions.push({
          positionId: `AR-${b.reference}`,
          positionType: "AR",
          accountCode: DEFAULT_COA_CODES.AR_CLIENT,
          currency: rates.clientCurrency,
          nativeBalance: roundForCurrency(remAr, rates.clientCurrency),
          bookValuationIdr: convertCurrencyToIdr(remAr, rates.clientCurrency, rates.clientContractRate),
        });
      }
    }

    if (rates.vendorCurrency === "USD" || rates.vendorCurrency === "SAR") {
      const paidOrigin = activeBkPays
        .filter((p) => p.direction === "out")
        .reduce(
          (sum, p) =>
            addDecimals(
              sum,
              p.originAmount !== null && p.originCurrency === rates.vendorCurrency
                ? p.originAmount
                : String(p.currency).toUpperCase() === rates.vendorCurrency
                  ? p.amount
                  : "0"
            ),
          "0"
        );
      const remAp = subDecimals(b.hpp, paidOrigin);
      if (compareDecimals(remAp, "0.01") > 0) {
        positions.push({
          positionId: `AP-${b.reference}`,
          positionType: "AP",
          accountCode: DEFAULT_COA_CODES.AP_VENDOR,
          currency: rates.vendorCurrency,
          nativeBalance: roundForCurrency(remAp, rates.vendorCurrency),
          bookValuationIdr: convertCurrencyToIdr(remAp, rates.vendorCurrency, rates.vendorContractRate),
        });
      }
    }
  }

  return positions;
}

export async function executeUnrealizedFxRevaluation(
  tx: DbTx,
  params: {
    revaluationDate: string;
    usdClosingRate: number;
    sarClosingRate: number;
    autoReverseNextMonth?: boolean;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
) {
  const period = await ensureOpenFiscalPeriod(tx, params.revaluationDate);
  await upsertFxRate(tx, {
    baseCurrency: "USD",
    rateType: "CLOSING",
    rate: params.usdClosingRate,
    effectiveDate: params.revaluationDate,
    source: "REVALUATION",
    actorUid: params.actorUid,
  });
  await upsertFxRate(tx, {
    baseCurrency: "SAR",
    rateType: "CLOSING",
    rate: params.sarClosingRate,
    effectiveDate: params.revaluationDate,
    source: "REVALUATION",
    actorUid: params.actorUid,
  });

  const positions = await collectOpenMonetaryPositionsForRevaluation(tx, params.revaluationDate);
  let calc;
  try {
    calc = calculateUnrealizedFxRevaluation({
      revaluationDate: params.revaluationDate,
      closingRates: { USD: params.usdClosingRate, SAR: params.sarClosingRate },
      positions,
    });
  } catch (err) {
    const mapped = mapEngineErrorToServiceError(err);
    if (mapped) throw mapped;
    throw err;
  }

  if (!calc.journal) {
    return {
      revaluation: null,
      calculation: calc,
      journalEntry: null,
      autoReversalJournal: null,
      message: "Tidak ada selisih revaluasi FX belum terealisasi pada posisi moneter terbuka.",
    };
  }

  const posted = await postJournalWithLines(tx, {
    entryDate: params.revaluationDate,
    sourceType: "FX_REVALUATION",
    sourceId: period.id,
    description: `Period-End Unrealized FX Revaluation (${params.revaluationDate}) · USD=${params.usdClosingRate}, SAR=${params.sarClosingRate}`,
    journal: calc.journal,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    prefix: "JRN-FXU",
  });

  let autoReversalJournal: typeof journalEntries.$inferSelect | null = null;
  if (params.autoReverseNextMonth) {
    const [yStr, mStr] = params.revaluationDate.split("-");
    const nextDate = new Date(Date.UTC(Number(yStr), Number(mStr), 1)).toISOString().slice(0, 10);
    const rev = await reverseJournalEntryById(tx, {
      journalEntryId: posted.journalEntry.id,
      reversalDate: nextDate,
      reason: `Auto-reversal of period-end FX revaluation ${params.revaluationDate}`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });
    autoReversalJournal = rev.reversalJournal;
  }

  const [savedReval] = await tx
    .insert(fxRevaluations)
    .values({
      fiscalPeriodId: period.id,
      revaluationDate: params.revaluationDate,
      usdClosingRate: toDbRate6(params.usdClosingRate),
      sarClosingRate: toDbRate6(params.sarClosingRate),
      totalGainLossIdr: toDbNumeric2(calc.netUnrealizedGainLossIdr),
      journalEntryId: posted.journalEntry.id,
      autoReversalJournalId: autoReversalJournal?.id ?? null,
      createdByUid: params.actorUid ?? null,
    })
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "FX_REVALUATION",
    entityId: savedReval.id,
    action: "POST",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: null,
    afterJson: JSON.stringify({
      revaluationId: savedReval.id,
      revaluationDate: savedReval.revaluationDate,
      usdClosingRate: savedReval.usdClosingRate,
      sarClosingRate: savedReval.sarClosingRate,
      totalGainLossIdr: savedReval.totalGainLossIdr,
      journalEntryId: savedReval.journalEntryId,
    }),
    reason: `Period-end unrealized FX revaluation for ${positions.length} open monetary position(s)`,
  });

  return {
    revaluation: savedReval,
    calculation: calc,
    journalEntry: posted.journalEntry,
    autoReversalJournal,
  };
}

export interface LegacyBackfillReport {
  dryRun: boolean;
  bookingsScanned: number;
  bookingsPosted: number;
  bookingsSkipped: Array<{ id: number; reference: string; reason: string }>;
  paymentsScanned: number;
  paymentsPosted: number;
  standaloneFeesPosted: number;
  paymentsSkipped: Array<{ id: number; number: string; reason: string }>;
  openingBalanceEquityIdr: string;
}

/**
 * Strictly idempotent historical GL backfill for legacy bookings and payments
 * created before Phase 5 automated journal hooks (or via pre-fix Master Import /
 * Assistant flows). Skips already-journaled records, Cancelled bookings, and
 * paired VOIDED/REVERSAL payments.
 */
export async function backfillLegacyAccountingJournals(
  tx: DbTx,
  params: {
    dryRun?: boolean;
    actorUid?: string | null;
    actorEmail?: string | null;
  } = {}
): Promise<LegacyBackfillReport> {
  const dryRun = Boolean(params.dryRun);
  const accountsByCode = await ensureSystemControlAccounts(tx);
  const allAccounts = await tx.select().from(accounts);
  const accountById = new Map<number, typeof accounts.$inferSelect>(allAccounts.map((a) => [a.id, a]));
  const expenseAccId = accountsByCode.get(DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE)?.id ?? null;
  const remitExpenseAccId = accountsByCode.get(DEFAULT_COA_CODES.REMITTANCE_ADMIN_FEE_EXPENSE)?.id ?? expenseAccId;

  let eqRow = accountsByCode.get(DEFAULT_COA_CODES.OPENING_BALANCE_EQUITY);

  const allBookings = await tx.select().from(bookings).orderBy(asc(bookings.invoiceDate), asc(bookings.id));
  const bookingById = new Map<number, typeof bookings.$inferSelect>(allBookings.map((b) => [b.id, b]));
  const bookingByRef = new Map<string, typeof bookings.$inferSelect>(
    allBookings.map((b) => [String(b.reference || "").trim().toUpperCase(), b])
  );

  const report: LegacyBackfillReport = {
    dryRun,
    bookingsScanned: 0,
    bookingsPosted: 0,
    bookingsSkipped: [],
    paymentsScanned: 0,
    paymentsPosted: 0,
    standaloneFeesPosted: 0,
    paymentsSkipped: [],
    openingBalanceEquityIdr: toDbNumeric2(eqRow?.idrOpeningBalance || eqRow?.openingBalance || "0"),
  };

  for (const bk of allBookings) {
    if (bk.arJournalEntryId || bk.apJournalEntryId) continue;
    report.bookingsScanned += 1;
    if (String(bk.status || "").trim().toUpperCase() === "CANCELLED") {
      report.bookingsSkipped.push({ id: bk.id, reference: bk.reference, reason: "CANCELLED" });
      continue;
    }
    const sellNum = Number(bk.sell || 0);
    const hppNum = Number(bk.hpp || 0);
    if (sellNum <= 0 && hppNum <= 0) {
      report.bookingsSkipped.push({ id: bk.id, reference: bk.reference, reason: "ZERO_AMOUNTS" });
      continue;
    }
    const cCur = String(bk.clientCurrency || bk.currency || "SAR").toUpperCase();
    const vCur = String(bk.vendorCurrency || bk.currency || "SAR").toUpperCase();
    const fallbackIn = cCur === "IDR" ? 1 : getDefaultManualRate(cCur);
    const fallbackOut = vCur === "IDR" ? 1 : getDefaultManualRate(vCur);
    const rates = resolveBookingContractRates(bk, fallbackIn, fallbackOut);

    if (dryRun) {
      report.bookingsPosted += 1;
      continue;
    }

    let freshBk = bk;
    if (
      !bk.clientContractRate ||
      Number(bk.clientContractRate) <= 0 ||
      !bk.vendorContractRate ||
      Number(bk.vendorContractRate) <= 0
    ) {
      const [updatedBk] = await tx
        .update(bookings)
        .set({
          clientContractRate: rates.clientContractRate,
          vendorContractRate: rates.vendorContractRate,
          rateLockedAt: bk.rateLockedAt ?? new Date(),
        })
        .where(eq(bookings.id, bk.id))
        .returning();
      if (updatedBk) freshBk = updatedBk;
    }

    const res = await postBookingRecognitionAccounting(tx, {
      booking: freshBk,
      actorUid: params.actorUid ?? "system-backfill",
      actorEmail: params.actorEmail ?? null,
    });
    const [reloaded] = await tx.select().from(bookings).where(eq(bookings.id, bk.id)).limit(1);
    if (reloaded) {
      bookingById.set(reloaded.id, reloaded);
      bookingByRef.set(String(reloaded.reference || "").trim().toUpperCase(), reloaded);
    }
    if (res.arJournalEntry || res.apJournalEntry) {
      report.bookingsPosted += 1;
    } else {
      report.bookingsSkipped.push({ id: bk.id, reference: bk.reference, reason: "NO_JOURNAL_LINES" });
    }
  }

  const allTransfers = await tx.select().from(remittanceTransfers);
  const transferByPaymentId = new Map<number, typeof remittanceTransfers.$inferSelect>(
    allTransfers.filter((t) => t.paymentId !== null).map((t) => [t.paymentId as number, t])
  );
  const existingFeeRows = await tx.select({ idempotencyKey: feeLedger.idempotencyKey }).from(feeLedger);
  const existingFeeKeys = new Set<string>(existingFeeRows.map((f) => f.idempotencyKey));

  const legacyPayments = await tx
    .select()
    .from(payments)
    .where(isNull(payments.journalEntryId))
    .orderBy(asc(payments.transactionDate), asc(payments.id));

  for (const p of legacyPayments) {
    report.paymentsScanned += 1;
    if (isPaymentVoidedOrReversal(p)) {
      report.paymentsSkipped.push({ id: p.id, number: p.number, reason: `STATUS_${p.approvalStatus}` });
      continue;
    }
    if (Number(p.amount || 0) <= 0) {
      report.paymentsSkipped.push({ id: p.id, number: p.number, reason: "NON_POSITIVE_AMOUNT" });
      continue;
    }
    const bankAcc = accountById.get(p.accountId);
    if (!bankAcc) {
      report.paymentsSkipped.push({ id: p.id, number: p.number, reason: "MISSING_ACCOUNT" });
      continue;
    }

    const trf = transferByPaymentId.get(p.id);
    const isAdminSlip = isRemittanceAdminFeePayment(p);

    if (isAdminSlip) {
      const refMatch = String(p.notes || "").match(/REF:([^\]|\s]+)/i);
      const linkedBk =
        (p.bookingId ? bookingById.get(p.bookingId) : undefined) ||
        (refMatch ? bookingByRef.get(refMatch[1].trim().toUpperCase()) : undefined) ||
        null;
      const idemKey = `FEE-LEGACY-${p.id}`;
      if (existingFeeKeys.has(idemKey)) {
        report.paymentsSkipped.push({ id: p.id, number: p.number, reason: "FEE_ALREADY_MIGRATED" });
        continue;
      }
      if (dryRun) {
        report.standaloneFeesPosted += 1;
        report.paymentsPosted += 1;
        continue;
      }
      const pCur = String(p.currency || "IDR").toUpperCase();
      let payRow = p;
      if (pCur !== "IDR" && Number(p.actualRate || 0) <= 0) {
        const [u] = await tx
          .update(payments)
          .set({ actualRate: toDbRate6(getDefaultManualRate(pCur)) })
          .where(eq(payments.id, p.id))
          .returning();
        if (u) payRow = u;
      }
      await postStandaloneCompanyFeeAccounting(tx, {
        payment: payRow,
        booking: linkedBk,
        bankAccount: bankAcc,
        remittanceId: trf?.remittanceId ?? null,
        allocationAccountId:
          p.adminFeeAllocationAccountId ??
          (trf?.remittanceId || String(payRow.method || "").toLowerCase() === "remittance" ? remitExpenseAccId : expenseAccId),
        evidenceRef: `LEGACY-${p.number}`,
        idempotencyKey: idemKey,
        notes: p.notes || `Legacy standalone admin fee ${p.number}`,
        actorUid: params.actorUid ?? "system-backfill",
        actorEmail: params.actorEmail ?? null,
      });
      existingFeeKeys.add(idemKey);
      report.standaloneFeesPosted += 1;
      report.paymentsPosted += 1;
      continue;
    }

    const bk = p.bookingId ? bookingById.get(p.bookingId) : undefined;
    if (!bk) {
      report.paymentsSkipped.push({ id: p.id, number: p.number, reason: "MISSING_BOOKING" });
      continue;
    }
    if (String(bk.status || "").trim().toUpperCase() === "CANCELLED") {
      report.paymentsSkipped.push({ id: p.id, number: p.number, reason: "BOOKING_CANCELLED" });
      continue;
    }
    if (isAgentAdminFeeChargePayment(p)) {
      report.paymentsSkipped.push({ id: p.id, number: p.number, reason: "LEGACY_AGENT_ADMIN_CHARGE" });
      continue;
    }

    if (dryRun) {
      report.paymentsPosted += 1;
      continue;
    }

    const pCur = String(p.currency || "IDR").toUpperCase() as SupportedCurrency;
    let payRow = p;
    if (pCur !== "IDR" && Number(p.actualRate || 0) <= 0) {
      const [u] = await tx
        .update(payments)
        .set({ actualRate: toDbRate6(getDefaultManualRate(pCur)) })
        .where(eq(payments.id, p.id))
        .returning();
      if (u) payRow = u;
    }

    if (isClientRefundPayment(payRow) && String(payRow.direction).toLowerCase() === "out") {
      await postClientRefundAccounting(tx, {
        payment: payRow,
        booking: bk,
        bankAccount: bankAcc,
        actorUid: params.actorUid ?? "system-backfill",
        actorEmail: params.actorEmail ?? null,
      });
      report.paymentsPosted += 1;
      continue;
    }

    if (String(payRow.direction).toLowerCase() === "in") {
      await postClientPayInAccounting(tx, {
        payment: payRow,
        booking: bk,
        bankAccount: bankAcc,
        actorUid: params.actorUid ?? "system-backfill",
        actorEmail: params.actorEmail ?? null,
      });
      report.paymentsPosted += 1;
      continue;
    }

    const absAdminFee = Math.max(0, Number(payRow.adminFee || payRow.feeAmount || 0));
    const rawBearer = String(payRow.feeBearer || "").toUpperCase();
    const resolvedBearer: ActiveFeeBearer = rawBearer === "VENDOR" ? "VENDOR" : "COMPANY";
    const feeCur = String(payRow.adminFeeCurrency || payRow.currency || "IDR").toUpperCase() as SupportedCurrency;
    const feeRate =
      feeCur === "IDR"
        ? 1
        : Number(payRow.adminFeeRate || payRow.actualRate || 0) > 0
          ? Number(payRow.adminFeeRate || payRow.actualRate)
          : getDefaultManualRate(feeCur);
    const feeIdemKey = `FEE-LEGACY-PAY-${payRow.id}`;

    await postVendorPayoutAccounting(tx, {
      payment: payRow,
      booking: bk,
      bankAccount: bankAcc,
      remittanceId: trf?.remittanceId ?? null,
      adminFee:
        absAdminFee > 0 && !existingFeeKeys.has(feeIdemKey)
          ? {
              amount: absAdminFee,
              currency: feeCur,
              rateToIdr: feeRate,
              bearer: resolvedBearer,
              allocationAccountId:
                payRow.adminFeeAllocationAccountId ??
                (trf?.remittanceId || String(payRow.method || "").toLowerCase() === "remittance" ? remitExpenseAccId : expenseAccId),
              evidenceRef: `LEGACY-${payRow.number}`,
              idempotencyKey: feeIdemKey,
              notes: `Legacy admin fee migrated from ${payRow.number}`,
            }
          : null,
      vendorSettlementModel:
        payRow.vendorSettlementModel === "WITHHELD_NET_WIRE" || payRow.vendorSettlementModel === "GROSS_WIRE"
          ? payRow.vendorSettlementModel
          : resolvedBearer === "VENDOR"
            ? "WITHHELD_NET_WIRE"
            : "GROSS_WIRE",
      actorUid: params.actorUid ?? "system-backfill",
      actorEmail: params.actorEmail ?? null,
    });
    if (absAdminFee > 0) existingFeeKeys.add(feeIdemKey);
    report.paymentsPosted += 1;
  }

  if (!dryRun) {
    eqRow = await syncOpeningBalanceEquityAccount(tx);
    report.openingBalanceEquityIdr = toDbNumeric2(eqRow.idrOpeningBalance || eqRow.openingBalance || "0");
  }

  return report;
}
