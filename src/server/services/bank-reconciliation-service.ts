import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  accounts,
  accountingAuditLogs,
  bankStatementLines,
  bankStatements,
  journalEntries,
  journalLines,
  payments,
} from "../../db/schema.ts";
import {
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
import { DEFAULT_COA_CODES, assertBalancedJournalLines } from "../../lib/multi-currency-payment-engine.ts";
import {
  AccountingServiceError,
  type DbTx,
  ensureSystemControlAccounts,
  postJournalWithLines,
  recordFeeLedgerEntry,
} from "./accounting-service.ts";

export interface ParsedBankLineInput {
  txDate: string;
  reference?: string | null;
  description: string;
  debit: number | string;
  credit: number | string;
}

function monthEndDate(statementMonth: string): string {
  const [yStr, mStr] = statementMonth.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${statementMonth}-${String(lastDay).padStart(2, "0")}`;
}

function daysBetween(d1: string, d2: string): number {
  const t1 = Date.parse(d1);
  const t2 = Date.parse(d2);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 9999;
  return Math.abs(Math.round((t1 - t2) / 86_400_000));
}

export function parseBankStatementCsv(csvText: string): ParsedBankLineInput[] {
  const rawLines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!rawLines.length) return [];

  const rows: ParsedBankLineInput[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const parts = rawLines[i].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /date|tanggal/i.test(parts[0] || "")) {
      continue; // Header row
    }
    const txDate = parts[0] || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
      throw new AccountingServiceError(
        400,
        "INVALID_CSV_ROW",
        `Baris CSV ke-${i + 1}: format tanggal "${txDate}" harus YYYY-MM-DD (kolom: date,reference,description,debit,credit).`
      );
    }
    const reference = parts[1] || "";
    const description = parts[2] || reference || "Bank statement transaction";
    const debit = Number(String(parts[3] || "0").replace(/[^0-9.-]/g, "")) || 0;
    const credit = Number(String(parts[4] || "0").replace(/[^0-9.-]/g, "")) || 0;
    rows.push({ txDate, reference, description, debit, credit });
  }
  return rows;
}

export async function computeBankBookBalanceAsOf(
  tx: DbTx,
  account: typeof accounts.$inferSelect,
  asOfDate: string
): Promise<{
  bookBalanceNative: string;
  bookBalanceIdr: string;
  clearedNative: string;
  outstandingNative: string;
}> {
  const nativeOpen =
    Number(account.nativeOpeningBalance) !== 0
      ? String(account.nativeOpeningBalance)
      : account.currency === "IDR"
        ? String(account.openingBalance || "0")
        : "0";
  const idrOpen =
    Number(account.idrOpeningBalance) !== 0
      ? String(account.idrOpeningBalance)
      : account.currency === "IDR"
        ? String(account.openingBalance || "0")
        : "0";

  const glRows = await tx
    .select({
      txCurrency: journalLines.txCurrency,
      txDebit: journalLines.txDebit,
      txCredit: journalLines.txCredit,
      idrDebit: journalLines.idrDebit,
      idrCredit: journalLines.idrCredit,
      clearedAt: journalLines.clearedAt,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
    .where(and(eq(journalLines.accountId, account.id), sql`${journalEntries.entryDate} <= ${asOfDate}`));

  let bookNative = nativeOpen;
  let bookIdr = idrOpen;
  let clearedNative = nativeOpen;
  let outstandingNative = "0";

  for (const row of glRows) {
    const netIdr = subDecimals(row.idrDebit, row.idrCredit);
    bookIdr = addDecimals(bookIdr, netIdr);

    const amtNative =
      String(row.txCurrency).toUpperCase() === String(account.currency).toUpperCase()
        ? subDecimals(row.txDebit, row.txCredit)
        : String(account.currency).toUpperCase() === "IDR"
          ? netIdr
          : "0";

    bookNative = addDecimals(bookNative, amtNative);
    if (row.clearedAt) {
      clearedNative = addDecimals(clearedNative, amtNative);
    } else {
      outstandingNative = addDecimals(outstandingNative, amtNative);
    }
  }

  // Fallback for any legacy non-journaled approved payments
  const legacyPays = await tx
    .select({
      direction: payments.direction,
      amount: payments.amount,
      netAmount: payments.netAmount,
      bankOutflowAmount: payments.bankOutflowAmount,
      baseAmount: payments.baseAmount,
      currency: payments.currency,
      approvalStatus: payments.approvalStatus,
    })
    .from(payments)
    .where(
      and(
        eq(payments.accountId, account.id),
        isNull(payments.journalEntryId),
        sql`${payments.transactionDate} <= ${asOfDate}`
      )
    );

  for (const p of legacyPays) {
    const status = String(p.approvalStatus || "").toUpperCase();
    if (status === "VOIDED" || status === "REVERSAL") continue;
    const isIn = p.direction === "in";
    const nativeDelta = isIn
      ? String(p.netAmount ?? p.amount ?? "0")
      : `-${String(p.bankOutflowAmount ?? p.amount ?? "0")}`;
    const idrDelta = isIn ? String(p.baseAmount ?? "0") : `-${String(p.baseAmount ?? "0")}`;
    bookIdr = addDecimals(bookIdr, idrDelta);
    if (String(p.currency).toUpperCase() === String(account.currency).toUpperCase()) {
      bookNative = addDecimals(bookNative, nativeDelta);
      outstandingNative = addDecimals(outstandingNative, nativeDelta);
    }
  }

  const ccy = String(account.currency || "IDR").toUpperCase() as SupportedCurrency;
  return {
    bookBalanceNative: roundForCurrency(bookNative, ccy),
    bookBalanceIdr: toDbNumeric2(bookIdr),
    clearedNative: roundForCurrency(clearedNative, ccy),
    outstandingNative: roundForCurrency(outstandingNative, ccy),
  };
}

export async function listBankStatements(tx: DbTx) {
  await ensureSystemControlAccounts(tx);
  const allAccounts = await tx.select().from(accounts).orderBy(asc(accounts.code));
  const bankAccounts = allAccounts.filter((a) => a.type === "ASSET" && (a.isBankAccount || a.code.startsWith("12") || a.code === "1100"));
  const accById = new Map(allAccounts.map((a) => [a.id, a]));

  const stmts = await tx.select().from(bankStatements).orderBy(desc(bankStatements.statementMonth), desc(bankStatements.id));
  const stmtIds = stmts.map((s) => s.id);
  const allLines = stmtIds.length
    ? await tx
        .select()
        .from(bankStatementLines)
        .where(inArray(bankStatementLines.statementId, stmtIds))
        .orderBy(asc(bankStatementLines.lineNo))
    : [];

  const linesByStmt = new Map<number, Array<typeof bankStatementLines.$inferSelect>>();
  for (const ln of allLines) {
    const arr = linesByStmt.get(ln.statementId) || [];
    arr.push(ln);
    linesByStmt.set(ln.statementId, arr);
  }

  // Candidate GL book lines on bank accounts for matching
  const bankIds = bankAccounts.map((a) => a.id);
  const candidateBookLines = bankIds.length
    ? await tx
        .select({
          journalLineId: journalLines.id,
          journalEntryId: journalLines.journalEntryId,
          accountId: journalLines.accountId,
          txCurrency: journalLines.txCurrency,
          txDebit: journalLines.txDebit,
          txCredit: journalLines.txCredit,
          idrDebit: journalLines.idrDebit,
          idrCredit: journalLines.idrCredit,
          reconciliationLineId: journalLines.reconciliationLineId,
          clearedAt: journalLines.clearedAt,
          entryDate: journalEntries.entryDate,
          journalNumber: journalEntries.journalNumber,
          sourceType: journalEntries.sourceType,
          sourceId: journalEntries.sourceId,
          description: journalEntries.description,
          status: journalEntries.status,
        })
        .from(journalLines)
        .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
        .where(inArray(journalLines.accountId, bankIds))
        .orderBy(desc(journalEntries.entryDate), desc(journalLines.id))
    : [];

  const enrichedStatements = [];
  for (const st of stmts) {
    const acc = accById.get(st.accountId);
    const lines = linesByStmt.get(st.id) || [];
    const endDate = monthEndDate(st.statementMonth);
    const book = acc
      ? await computeBankBookBalanceAsOf(tx, acc, endDate)
      : { bookBalanceNative: "0", bookBalanceIdr: "0", clearedNative: "0", outstandingNative: "0" };

    const ccy = String(st.currency || "IDR").toUpperCase() as SupportedCurrency;
    let totalStmtDebit = "0";
    let totalStmtCredit = "0";
    let matchedCount = 0;
    let unmatchedCount = 0;
    for (const ln of lines) {
      totalStmtDebit = addDecimals(totalStmtDebit, ln.debit);
      totalStmtCredit = addDecimals(totalStmtCredit, ln.credit);
      if (ln.matchStatus === "MATCHED") matchedCount++;
      else unmatchedCount++;
    }
    const computedEndingBalance = roundForCurrency(
      subDecimals(addDecimals(st.openingBalance, totalStmtCredit), totalStmtDebit),
      ccy
    );
    const declaredClosing = roundForCurrency(st.closingBalance, ccy);
    const bookVsStmtVariance = roundForCurrency(subDecimals(book.bookBalanceNative, declaredClosing), ccy);
    const internalStmtDiff = roundForCurrency(subDecimals(computedEndingBalance, declaredClosing), ccy);

    enrichedStatements.push({
      ...st,
      accountCode: acc?.code || "",
      accountName: acc?.name || "",
      lines,
      summary: {
        lineCount: lines.length,
        matchedCount,
        unmatchedCount,
        totalStatementDebit: roundForCurrency(totalStmtDebit, ccy),
        totalStatementCredit: roundForCurrency(totalStmtCredit, ccy),
        computedEndingBalance,
        declaredClosingBalance: declaredClosing,
        internalStatementDiff: internalStmtDiff,
        bookBalanceNative: book.bookBalanceNative,
        bookBalanceIdr: book.bookBalanceIdr,
        clearedBookNative: book.clearedNative,
        outstandingBookNative: book.outstandingNative,
        bookVsStmtVariance,
      },
    });
  }

  return {
    bankAccounts,
    statements: enrichedStatements,
    candidateBookLines,
  };
}

export async function createBankStatementWithLines(
  tx: DbTx,
  params: {
    accountId: number;
    statementMonth: string;
    openingBalance: number | string;
    closingBalance?: number | string;
    lines?: ParsedBankLineInput[];
    csvText?: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
) {
  const [account] = await tx.select().from(accounts).where(eq(accounts.id, params.accountId)).limit(1);
  if (!account) {
    throw new AccountingServiceError(404, "ACCOUNT_NOT_FOUND", "Akun bank tidak ditemukan.");
  }
  if (!/^\d{4}-\d{2}$/.test(String(params.statementMonth || "").trim())) {
    throw new AccountingServiceError(400, "INVALID_PERIOD_CODE", "statementMonth harus berformat YYYY-MM.");
  }

  const parsedLines =
    Array.isArray(params.lines) && params.lines.length > 0
      ? params.lines
      : params.csvText
        ? parseBankStatementCsv(params.csvText)
        : [];

  if (!parsedLines.length) {
    throw new AccountingServiceError(400, "EMPTY_STATEMENT_LINES", "Minimal 1 baris mutasi rekening koran diperlukan.");
  }

  const [dup] = await tx
    .select({ id: bankStatements.id })
    .from(bankStatements)
    .where(and(eq(bankStatements.accountId, account.id), eq(bankStatements.statementMonth, params.statementMonth)))
    .limit(1);

  if (dup) {
    throw new AccountingServiceError(
      409,
      "DUPLICATE_BANK_STATEMENT",
      `Rekening koran untuk akun ${account.code} bulan ${params.statementMonth} sudah ada.`
    );
  }

  const ccy = String(account.currency || "IDR").toUpperCase() as SupportedCurrency;
  const openingBal = roundForCurrency(params.openingBalance ?? 0, ccy);

  let runningDelta = "0";
  const cleanLines = parsedLines.map((ln, idx) => {
    const txDate = String(ln.txDate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
      throw new AccountingServiceError(400, "INVALID_DATE", `Baris ${idx + 1}: tanggal harus YYYY-MM-DD.`);
    }
    const debit = roundForCurrency(Math.max(0, Number(ln.debit || 0)), ccy);
    const credit = roundForCurrency(Math.max(0, Number(ln.credit || 0)), ccy);
    if (compareDecimals(debit, "0") === 0 && compareDecimals(credit, "0") === 0) {
      throw new AccountingServiceError(400, "INVALID_AMOUNT", `Baris ${idx + 1}: Debit atau Credit harus > 0.`);
    }
    if (compareDecimals(debit, "0") > 0 && compareDecimals(credit, "0") > 0) {
      throw new AccountingServiceError(400, "INVALID_AMOUNT", `Baris ${idx + 1}: Satu baris tidak boleh Debit dan Credit sekaligus.`);
    }
    runningDelta = addDecimals(runningDelta, subDecimals(credit, debit));
    return {
      lineNo: idx + 1,
      txDate,
      reference: ln.reference ? String(ln.reference).trim().slice(0, 120) : null,
      description: String(ln.description || "Bank entry").trim().slice(0, 280),
      debit: toDbNumeric4(debit),
      credit: toDbNumeric4(credit),
    };
  });

  const closingBal =
    params.closingBalance !== undefined && params.closingBalance !== ""
      ? roundForCurrency(params.closingBalance, ccy)
      : roundForCurrency(addDecimals(openingBal, runningDelta), ccy);

  const [stmt] = await tx
    .insert(bankStatements)
    .values({
      accountId: account.id,
      currency: ccy,
      statementMonth: params.statementMonth,
      openingBalance: toDbNumeric4(openingBal),
      closingBalance: toDbNumeric4(closingBal),
      status: "DRAFT",
    })
    .returning();

  const insertedLines = await tx
    .insert(bankStatementLines)
    .values(
      cleanLines.map((cl) => ({
        statementId: stmt.id,
        lineNo: cl.lineNo,
        txDate: cl.txDate,
        reference: cl.reference,
        description: cl.description,
        debit: cl.debit,
        credit: cl.credit,
        matchStatus: "UNMATCHED",
      }))
    )
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "BANK_STATEMENT",
    entityId: stmt.id,
    action: "CREATE",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: null,
    afterJson: JSON.stringify({
      accountCode: account.code,
      statementMonth: stmt.statementMonth,
      openingBalance: stmt.openingBalance,
      closingBalance: stmt.closingBalance,
      lineCount: insertedLines.length,
    }),
    reason: `Uploaded bank statement ${account.code} (${stmt.statementMonth})`,
  });

  return { statement: stmt, lines: insertedLines };
}

export async function autoMatchBankStatement(
  tx: DbTx,
  params: { statementId: number; actorUid?: string | null; actorEmail?: string | null }
) {
  const [stmt] = await tx.select().from(bankStatements).where(eq(bankStatements.id, params.statementId)).limit(1);
  if (!stmt) throw new AccountingServiceError(404, "STATEMENT_NOT_FOUND", "Bank statement tidak ditemukan.");
  if (stmt.status === "RECONCILED") {
    throw new AccountingServiceError(409, "STATEMENT_RECONCILED", "Bank statement sudah berstatus RECONCILED.");
  }

  const lines = await tx
    .select()
    .from(bankStatementLines)
    .where(and(eq(bankStatementLines.statementId, stmt.id), eq(bankStatementLines.matchStatus, "UNMATCHED")))
    .orderBy(asc(bankStatementLines.lineNo));

  const endDate = monthEndDate(stmt.statementMonth);
  const candidateGl = await tx
    .select({
      id: journalLines.id,
      journalEntryId: journalLines.journalEntryId,
      txCurrency: journalLines.txCurrency,
      txDebit: journalLines.txDebit,
      txCredit: journalLines.txCredit,
      idrDebit: journalLines.idrDebit,
      idrCredit: journalLines.idrCredit,
      reconciliationLineId: journalLines.reconciliationLineId,
      entryDate: journalEntries.entryDate,
      sourceType: journalEntries.sourceType,
      sourceId: journalEntries.sourceId,
      journalNumber: journalEntries.journalNumber,
      status: journalEntries.status,
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
    .where(
      and(
        eq(journalLines.accountId, stmt.accountId),
        isNull(journalLines.reconciliationLineId),
        eq(journalEntries.status, "POSTED"),
        sql`${journalEntries.entryDate} <= ${endDate}`
      )
    )
    .orderBy(asc(journalEntries.entryDate), asc(journalLines.id));

  const usedGlIds = new Set<number>();
  let matchedCount = 0;
  const ccy = String(stmt.currency || "IDR").toUpperCase() as SupportedCurrency;

  for (const sLine of lines) {
    const isDeposit = compareDecimals(sLine.credit, "0") > 0;
    const stmtAmt = isDeposit ? sLine.credit : sLine.debit;

    // Rank matching candidates by exact amount + ref/date proximity
    const candidates = candidateGl.filter((gl) => {
      if (usedGlIds.has(gl.id)) return false;
      const glAmt = isDeposit
        ? String(gl.txCurrency).toUpperCase() === ccy && Number(gl.txDebit) > 0
          ? gl.txDebit
          : ccy === "IDR"
            ? gl.idrDebit
            : "0"
        : String(gl.txCurrency).toUpperCase() === ccy && Number(gl.txCredit) > 0
          ? gl.txCredit
          : ccy === "IDR"
            ? gl.idrCredit
            : "0";
      if (compareDecimals(glAmt, "0") <= 0) return false;
      return compareDecimals(roundForCurrency(glAmt, ccy), roundForCurrency(stmtAmt, ccy)) === 0;
    });

    if (!candidates.length) continue;

    candidates.sort((a, b) => {
      const refBonusA = sLine.reference && a.journalNumber.includes(sLine.reference) ? -10 : 0;
      const refBonusB = sLine.reference && b.journalNumber.includes(sLine.reference) ? -10 : 0;
      return refBonusA + daysBetween(sLine.txDate, a.entryDate) - (refBonusB + daysBetween(sLine.txDate, b.entryDate));
    });

    const winner = candidates[0];
    if (daysBetween(sLine.txDate, winner.entryDate) > 31) continue;

    usedGlIds.add(winner.id);
    const linkedPayId =
      winner.sourceType.startsWith("PAYMENT") || winner.sourceType === "FEE_STANDALONE" ? winner.sourceId : null;
    const now = new Date();

    await tx
      .update(bankStatementLines)
      .set({
        matchStatus: "MATCHED",
        matchedJournalLineId: winner.id,
        matchedPaymentId: linkedPayId,
        matchedAt: now,
        matchedByUid: params.actorUid ?? "auto-match",
      })
      .where(eq(bankStatementLines.id, sLine.id));

    await tx
      .update(journalLines)
      .set({
        reconciliationLineId: sLine.id,
        clearedAt: now,
      })
      .where(eq(journalLines.id, winner.id));

    matchedCount++;
  }

  return { statementId: stmt.id, matchedCount };
}

export async function matchBankStatementLine(
  tx: DbTx,
  params: {
    statementId: number;
    lineId: number;
    paymentId?: number | null;
    journalLineId?: number | null;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
) {
  const [stmt] = await tx.select().from(bankStatements).where(eq(bankStatements.id, params.statementId)).limit(1);
  if (!stmt) throw new AccountingServiceError(404, "STATEMENT_NOT_FOUND", "Bank statement tidak ditemukan.");
  if (stmt.status === "RECONCILED") {
    throw new AccountingServiceError(409, "STATEMENT_RECONCILED", "Bank statement sudah final RECONCILED.");
  }

  const [sLine] = await tx
    .select()
    .from(bankStatementLines)
    .where(and(eq(bankStatementLines.id, params.lineId), eq(bankStatementLines.statementId, stmt.id)))
    .limit(1);
  if (!sLine) throw new AccountingServiceError(404, "STATEMENT_LINE_NOT_FOUND", "Baris mutasi tidak ditemukan.");

  let targetJournalLineId = params.journalLineId ?? null;
  let targetPaymentId = params.paymentId ?? null;

  if (!targetJournalLineId && targetPaymentId) {
    const [pay] = await tx.select().from(payments).where(eq(payments.id, targetPaymentId)).limit(1);
    if (!pay) throw new AccountingServiceError(404, "PAYMENT_NOT_FOUND", "Payment tidak ditemukan.");
    if (pay.journalEntryId) {
      const [jl] = await tx
        .select({ id: journalLines.id })
        .from(journalLines)
        .where(and(eq(journalLines.journalEntryId, pay.journalEntryId), eq(journalLines.accountId, stmt.accountId)))
        .limit(1);
      if (jl) targetJournalLineId = jl.id;
    }
  }

  if (!targetJournalLineId && !targetPaymentId) {
    throw new AccountingServiceError(400, "MATCH_TARGET_REQUIRED", "Pilih minimal paymentId atau journalLineId untuk matching.");
  }

  if (targetJournalLineId) {
    const [jl] = await tx.select().from(journalLines).where(eq(journalLines.id, targetJournalLineId)).limit(1);
    if (!jl || jl.accountId !== stmt.accountId) {
      throw new AccountingServiceError(400, "INVALID_JOURNAL_LINE", "Journal line tidak berada pada akun bank statement ini.");
    }
    if (jl.reconciliationLineId && jl.reconciliationLineId !== sLine.id) {
      throw new AccountingServiceError(409, "ALREADY_CLEARED", "Journal line sudah terhubung ke baris rekonsiliasi lain.");
    }
  }

  // Clear previous match if re-matching
  if (sLine.matchedJournalLineId && sLine.matchedJournalLineId !== targetJournalLineId) {
    await tx
      .update(journalLines)
      .set({ reconciliationLineId: null, clearedAt: null })
      .where(eq(journalLines.id, sLine.matchedJournalLineId));
  }

  const now = new Date();
  const [updatedLine] = await tx
    .update(bankStatementLines)
    .set({
      matchStatus: "MATCHED",
      matchedPaymentId: targetPaymentId,
      matchedJournalLineId: targetJournalLineId,
      matchedAt: now,
      matchedByUid: params.actorUid ?? null,
    })
    .where(eq(bankStatementLines.id, sLine.id))
    .returning();

  if (targetJournalLineId) {
    await tx
      .update(journalLines)
      .set({ reconciliationLineId: sLine.id, clearedAt: now })
      .where(eq(journalLines.id, targetJournalLineId));
  }

  await tx.insert(accountingAuditLogs).values({
    entityType: "BANK_STATEMENT_LINE",
    entityId: sLine.id,
    action: "MATCH",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({ matchStatus: sLine.matchStatus, matchedJournalLineId: sLine.matchedJournalLineId }),
    afterJson: JSON.stringify({
      matchStatus: "MATCHED",
      matchedPaymentId: targetPaymentId,
      matchedJournalLineId: targetJournalLineId,
    }),
    reason: `Matched bank line #${sLine.lineNo} (${sLine.description})`,
  });

  return updatedLine;
}

export async function unmatchBankStatementLine(
  tx: DbTx,
  params: { statementId: number; lineId: number; actorUid?: string | null; actorEmail?: string | null }
) {
  const [stmt] = await tx.select().from(bankStatements).where(eq(bankStatements.id, params.statementId)).limit(1);
  if (!stmt) throw new AccountingServiceError(404, "STATEMENT_NOT_FOUND", "Bank statement tidak ditemukan.");
  if (stmt.status === "RECONCILED") {
    throw new AccountingServiceError(409, "STATEMENT_RECONCILED", "Bank statement sudah RECONCILED dan terkunci.");
  }

  const [sLine] = await tx
    .select()
    .from(bankStatementLines)
    .where(and(eq(bankStatementLines.id, params.lineId), eq(bankStatementLines.statementId, stmt.id)))
    .limit(1);
  if (!sLine) throw new AccountingServiceError(404, "STATEMENT_LINE_NOT_FOUND", "Baris mutasi tidak ditemukan.");

  if (sLine.feeLedgerId) {
    throw new AccountingServiceError(
      409,
      "FEE_ALREADY_POSTED",
      "Baris ini sudah diposting sebagai Biaya Admin ke Jurnal & Fee Ledger. Gunakan Journal Reversal jika perlu koreksi."
    );
  }

  if (sLine.matchedJournalLineId) {
    await tx
      .update(journalLines)
      .set({ reconciliationLineId: null, clearedAt: null })
      .where(eq(journalLines.id, sLine.matchedJournalLineId));
  }

  const [updated] = await tx
    .update(bankStatementLines)
    .set({
      matchStatus: "UNMATCHED",
      matchedPaymentId: null,
      matchedJournalLineId: null,
      matchedAt: null,
      matchedByUid: null,
    })
    .where(eq(bankStatementLines.id, sLine.id))
    .returning();

  return updated;
}

export async function bookBankStatementFee(
  tx: DbTx,
  params: {
    statementId: number;
    lineId: number;
    feeAccountCode?: string | null;
    fxRateToIdr?: number;
    evidenceRef?: string;
    actorUid?: string | null;
    actorEmail?: string | null;
  }
) {
  const [stmt] = await tx.select().from(bankStatements).where(eq(bankStatements.id, params.statementId)).limit(1);
  if (!stmt) throw new AccountingServiceError(404, "STATEMENT_NOT_FOUND", "Bank statement tidak ditemukan.");
  if (stmt.status === "RECONCILED") {
    throw new AccountingServiceError(409, "STATEMENT_RECONCILED", "Bank statement sudah final RECONCILED.");
  }

  const [sLine] = await tx
    .select()
    .from(bankStatementLines)
    .where(and(eq(bankStatementLines.id, params.lineId), eq(bankStatementLines.statementId, stmt.id)))
    .limit(1);
  if (!sLine) throw new AccountingServiceError(404, "STATEMENT_LINE_NOT_FOUND", "Baris mutasi tidak ditemukan.");
  if (sLine.feeLedgerId) {
    throw new AccountingServiceError(409, "FEE_ALREADY_POSTED", "Biaya bank untuk baris ini sudah dibukukan.");
  }

  const [bankAccount] = await tx.select().from(accounts).where(eq(accounts.id, stmt.accountId)).limit(1);
  if (!bankAccount) throw new AccountingServiceError(404, "ACCOUNT_NOT_FOUND", "Akun bank tidak ditemukan.");

  const ccy = String(stmt.currency || bankAccount.currency || "IDR").toUpperCase() as SupportedCurrency;
  const isBankChargeDebit = compareDecimals(sLine.debit, "0") > 0;
  if (!isBankChargeDebit) {
    throw new AccountingServiceError(400, "INVALID_BANK_FEE_LINE", "Hanya baris Debit (potongan keluar bank) yang dapat dibukukan sebagai biaya admin bank.");
  }

  const feeAmount = roundForCurrency(sLine.debit, ccy);
  const fxRate = ccy === "IDR" ? "1" : toDbRate6(params.fxRateToIdr && params.fxRateToIdr > 0 ? params.fxRateToIdr : 1);
  if (ccy !== "IDR" && Number(fxRate) <= 0) {
    throw new AccountingServiceError(400, "INVALID_RATE", `Kurs ${ccy} ke IDR wajib > 0 untuk membukukan biaya admin bank.`);
  }
  const idrAmount = convertCurrencyToIdr(feeAmount, ccy, fxRate);
  const accountsByCode = await ensureSystemControlAccounts(tx);
  const feeCode = String(params.feeAccountCode || DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE).trim();
  const feeAcc = accountsByCode.get(feeCode);
  if (!feeAcc) {
    throw new AccountingServiceError(400, "COA_ACCOUNT_MISSING", `Akun COA biaya ${feeCode} tidak ditemukan.`);
  }

  const evidenceRef = String(params.evidenceRef || sLine.reference || `RECON-STMT-${stmt.id}-L${sLine.lineNo}`).trim();
  const idempotencyKey = `BANK_RECON_FEE:${stmt.id}:${sLine.id}`;

  const journal = assertBalancedJournalLines([
    {
      accountCode: feeCode,
      side: "DEBIT",
      txCurrency: ccy,
      txDebit: feeAmount,
      txCredit: "0",
      fxRate,
      idrDebit: idrAmount,
      idrCredit: "0",
      memo: `Bank charge · ${sLine.description}`.slice(0, 200),
    },
    {
      accountCode: bankAccount.code,
      side: "CREDIT",
      txCurrency: ccy,
      txDebit: "0",
      txCredit: feeAmount,
      fxRate,
      idrDebit: "0",
      idrCredit: idrAmount,
      memo: `Bank account deduction · ${evidenceRef}`.slice(0, 200),
    },
  ]);

  const posted = await postJournalWithLines(tx, {
    entryDate: sLine.txDate,
    sourceType: "BANK_RECON_FEE",
    sourceId: sLine.id,
    description: `Bank Reconciliation Admin Fee · ${bankAccount.code} · ${sLine.description}`,
    journal,
    primaryBankAccountId: bankAccount.id,
    primaryBankAccountCode: bankAccount.code,
    feeAllocationAccountId: feeAcc.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    prefix: "JRN-REC",
  });

  const bankLine = posted.lines.find((l) => l.accountId === bankAccount.id) ?? posted.lines[1];

  const feeEntry = await recordFeeLedgerEntry(tx, {
    entryDate: sLine.txDate,
    sourcePaymentId: null,
    remittanceId: null,
    bookingId: null,
    feeRecord: {
      feeBearer: "COMPANY",
      feeCategory: "BANK_WIRE",
      currency: ccy,
      amount: feeAmount,
      fxRate,
      idrAmount,
      allocationAccountCode: feeCode,
      evidenceRef,
      idempotencyKey,
      clientAuthRef: null,
    },
    allocationAccountId: feeAcc.id,
    journalEntryId: posted.journalEntry.id,
    notes: `Booked from Bank Reconciliation (${stmt.statementMonth}) · ${sLine.description}`,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
  });

  const now = new Date();
  if (bankLine) {
    await tx
      .update(journalLines)
      .set({ reconciliationLineId: sLine.id, clearedAt: now })
      .where(eq(journalLines.id, bankLine.id));
  }

  const [updatedLine] = await tx
    .update(bankStatementLines)
    .set({
      matchStatus: "MATCHED",
      matchedJournalLineId: bankLine?.id ?? null,
      feeLedgerId: feeEntry.id,
      matchedAt: now,
      matchedByUid: params.actorUid ?? null,
    })
    .where(eq(bankStatementLines.id, sLine.id))
    .returning();

  return {
    line: updatedLine,
    journalEntry: posted.journalEntry,
    feeEntry,
  };
}

export async function finalizeBankStatement(
  tx: DbTx,
  params: { statementId: number; actorUid?: string | null; actorEmail?: string | null; forceWithVarianceNote?: string }
) {
  const [stmt] = await tx.select().from(bankStatements).where(eq(bankStatements.id, params.statementId)).limit(1);
  if (!stmt) throw new AccountingServiceError(404, "STATEMENT_NOT_FOUND", "Bank statement tidak ditemukan.");
  if (stmt.status === "RECONCILED") {
    throw new AccountingServiceError(409, "STATEMENT_ALREADY_RECONCILED", "Bank statement sudah RECONCILED.");
  }

  const [account] = await tx.select().from(accounts).where(eq(accounts.id, stmt.accountId)).limit(1);
  if (!account) throw new AccountingServiceError(404, "ACCOUNT_NOT_FOUND", "Akun bank tidak ditemukan.");

  const lines = await tx.select().from(bankStatementLines).where(eq(bankStatementLines.statementId, stmt.id));
  const unmatched = lines.filter((l) => l.matchStatus !== "MATCHED");
  if (unmatched.length > 0) {
    throw new AccountingServiceError(
      409,
      "UNMATCHED_STATEMENT_LINES",
      `Masih ada ${unmatched.length} baris mutasi rekening koran yang belum di-match atau dibukukan.`
    );
  }

  const ccy = String(stmt.currency || "IDR").toUpperCase() as SupportedCurrency;
  let delta = "0";
  for (const ln of lines) {
    delta = addDecimals(delta, subDecimals(ln.credit, ln.debit));
  }
  const computedEnding = roundForCurrency(addDecimals(stmt.openingBalance, delta), ccy);
  const declaredClosing = roundForCurrency(stmt.closingBalance, ccy);

  if (compareDecimals(computedEnding, declaredClosing) !== 0) {
    throw new AccountingServiceError(
      409,
      "STATEMENT_INTERNAL_MISMATCH",
      `Saldo akhir terhitung (${computedEnding} ${ccy}) tidak sama dengan closingBalance (${declaredClosing} ${ccy}).`
    );
  }

  const book = await computeBankBookBalanceAsOf(tx, account, monthEndDate(stmt.statementMonth));
  const variance = roundForCurrency(subDecimals(book.bookBalanceNative, declaredClosing), ccy);
  if (compareDecimals(variance, "0") !== 0 && !String(params.forceWithVarianceNote || "").trim()) {
    throw new AccountingServiceError(
      409,
      "RECONCILIATION_VARIANCE",
      `Selisih saldo buku (${book.bookBalanceNative} ${ccy}) vs rekening koran (${declaredClosing} ${ccy}) = ${variance} ${ccy}. Sesuaikan transaksi/biaya bank atau sertakan catatan selisih waktu.`
    );
  }

  const now = new Date();
  const [finalized] = await tx
    .update(bankStatements)
    .set({
      status: "RECONCILED",
      reconciledByUid: params.actorUid ?? "finance-controller",
      reconciledAt: now,
    })
    .where(eq(bankStatements.id, stmt.id))
    .returning();

  await tx.insert(accountingAuditLogs).values({
    entityType: "BANK_STATEMENT",
    entityId: stmt.id,
    action: "FINALIZE",
    actorUid: params.actorUid ?? null,
    actorEmail: params.actorEmail ?? null,
    beforeJson: JSON.stringify({ status: stmt.status }),
    afterJson: JSON.stringify({
      status: "RECONCILED",
      bookBalanceNative: book.bookBalanceNative,
      closingBalance: declaredClosing,
      variance,
    }),
    reason: params.forceWithVarianceNote?.trim() || `Finalized reconciliation ${account.code} (${stmt.statementMonth})`,
  });

  return {
    statement: finalized,
    bookBalanceNative: book.bookBalanceNative,
    bookBalanceIdr: book.bookBalanceIdr,
    variance,
  };
}
