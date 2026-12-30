/**
 * TAMIMA Phase 3 — Multi-Currency Payment, Settlement, Fee Bearer, FX & Double-Entry Engine
 *
 * Pure, deterministic accounting calculation engine supporting IDR (functional), USD, and SAR.
 * All monetary arithmetic uses exact BigInt fixed-point decimals (`decimal-money.ts`).
 *
 * Strictly enforces Business Rules 1–13:
 * - Independent Client vs Vendor exchange rates; historical rates are immutable.
 * - Client Pay In records actual gross money received.
 * - Vendor Pay Out records gross transfer, admin fee, net vendor receipt, and bank outflow separately.
 * - Admin fee deduction from Vendor remittance NEVER automatically generates a Client invoice fee.
 * - Fee bearer must be explicitly authorized: COMPANY (expense), VENDOR (settlement deduction),
 *   CLIENT (separate authorized invoice line only).
 * - Never charges the same fee twice (idempotency check) and requires evidence linkage.
 * - Preserves original currency + IDR functional equivalent on all amounts and double-entry lines.
 * - Separates Realized & Unrealized FX Gain/Loss into dedicated COA accounts.
 */

import {
  CURRENCY_RULES,
  FUNCTIONAL_CURRENCY,
  absDecimal,
  addDecimals,
  compareDecimals,
  convertCurrencyToIdr,
  divAndRound,
  isDecimalZero,
  normalizeSupportedCurrency,
  roundDecimal,
  roundForCurrency,
  subDecimals,
  sumDecimals,
  toDbRate6,
  type DecimalInput,
  type RoundingMode,
  type SupportedCurrency,
} from "./decimal-money";

export type FeeBearer = "NONE" | "COMPANY" | "VENDOR" | "CLIENT";
export type ActiveFeeBearer = Exclude<FeeBearer, "NONE">;
export type VendorSettlementModel = "GROSS_WIRE" | "WITHHELD_NET_WIRE";
export type FeeCategory = "BANK_WIRE" | "INTERMEDIARY" | "ADMIN" | "CORRESPONDENT";

export type PaymentEngineErrorCode =
  | "UNSUPPORTED_CURRENCY"
  | "INVALID_AMOUNT"
  | "INVALID_RATE"
  | "HISTORICAL_RATE_IMMUTABLE"
  | "AUTO_CLIENT_FEE_FORBIDDEN"
  | "CLIENT_FEE_UNAUTHORIZED"
  | "INVALID_FEE_BEARER"
  | "FEE_EVIDENCE_REQUIRED"
  | "DUPLICATE_FEE_IDEMPOTENCY"
  | "NET_PAYOUT_INVALID"
  | "JOURNAL_UNBALANCED";

export class PaymentEngineError extends Error {
  readonly code: PaymentEngineErrorCode;
  constructor(code: PaymentEngineErrorCode, message: string) {
    super(message);
    this.name = "PaymentEngineError";
    this.code = code;
  }
}

export const DEFAULT_COA_CODES = {
  CASH_IDR: "1100",
  AR_CLIENT: "1110",
  VENDOR_ADVANCE: "1120",
  REMITTANCE_CLEARING: "1130",
  BANK_IDR: "1200",
  BANK_SAR: "1210",
  BANK_USD: "1220",
  AP_VENDOR: "2110",
  CUSTOMER_ADVANCE: "2200",
  OPENING_BALANCE_EQUITY: "3100",
  REVENUE: "4100",
  ADMIN_FEE_RECOVERY: "4310",
  COGS_HOTEL: "5100",
  COGS_VISA: "5200",
  COGS_TICKET: "5300",
  COGS_VEHICLE: "5400",
  COGS_LA: "5500",
  BANK_ADMIN_FEE_EXPENSE: "5910",
  REMITTANCE_ADMIN_FEE_EXPENSE: "5920",
  REALIZED_FX_GAIN: "7110",
  REALIZED_FX_LOSS: "7120",
  UNREALIZED_FX_GAIN: "7210",
  UNREALIZED_FX_LOSS: "7220",
} as const;

export function resolveCogsAccountCodeForService(service: string): string {
  const s = String(service || "").toLowerCase();
  if (s.includes("hotel")) return DEFAULT_COA_CODES.COGS_HOTEL;
  if (s.includes("visa")) return DEFAULT_COA_CODES.COGS_VISA;
  if (s.includes("ticket") || s.includes("haramain") || s.includes("flight") || s.includes("rail")) {
    return DEFAULT_COA_CODES.COGS_TICKET;
  }
  if (s.includes("vehicle") || s.includes("transport") || s.includes("bus")) {
    return DEFAULT_COA_CODES.COGS_VEHICLE;
  }
  return DEFAULT_COA_CODES.COGS_LA;
}

export interface DoubleEntryLine {
  lineNo: number;
  accountCode: string;
  side: "DEBIT" | "CREDIT";
  txCurrency: SupportedCurrency;
  txDebit: string;
  txCredit: string;
  fxRate: string;
  idrDebit: string;
  idrCredit: string;
  memo: string;
}

export interface BalancedJournalResult {
  balanced: true;
  functionalCurrency: "IDR";
  totalIdrDebit: string;
  totalIdrCredit: string;
  lines: DoubleEntryLine[];
}

export interface FeeEvidenceInput {
  amount: DecimalInput;
  currency: SupportedCurrency;
  rateToIdr: DecimalInput;
  bearer: ActiveFeeBearer;
  category?: FeeCategory;
  allocationAccountCode?: string;
  evidenceRef: string;
  idempotencyKey: string;
  /** Must be true ONLY for explicitly authorized Client fees; rejected if linked to vendor remittance deduction */
  clientContractualAuthorization?: {
    authorizationRef: string;
    authorizedByUid: string;
    authorizedAt: string;
  };
  /** Guard flag: true when triggered automatically by a vendor remittance fee deduction */
  triggeredAutomaticallyByVendorRemittance?: boolean;
}

export interface ComputedFeeRecord {
  feeBearer: ActiveFeeBearer;
  feeCategory: FeeCategory;
  currency: SupportedCurrency;
  amount: string;
  fxRate: string;
  idrAmount: string;
  allocationAccountCode: string;
  evidenceRef: string;
  idempotencyKey: string;
  clientAuthRef: string | null;
}

export interface BookingRateSnapshotInput {
  bookingReference: string;
  clientCurrency: SupportedCurrency;
  vendorCurrency: SupportedCurrency;
  clientContractRate?: DecimalInput | null;
  vendorContractRate?: DecimalInput | null;
  lockedAt?: string | null;
}

export interface BookingRateSnapshot {
  bookingReference: string;
  clientCurrency: SupportedCurrency;
  vendorCurrency: SupportedCurrency;
  clientContractRate: string;
  vendorContractRate: string;
  isImmutable: true;
  lockedAt: string;
}

export interface ClientPayInInput {
  bookingReference: string;
  clientCurrency: SupportedCurrency;
  /** Immutable contract rate locked on the Client Booking/Invoice */
  clientContractRate: DecimalInput;
  /** Currency actually received by the company bank */
  receiptCurrency: SupportedCurrency;
  /** Actual gross money received from the client (Rule 3) */
  grossReceivedAmount: DecimalInput;
  /** Prevailing rate of receiptCurrency -> IDR on transaction date */
  settlementRateToIdr: DecimalInput;
  /**
   * Optional explicit cross-currency conversion when receiptCurrency !== clientCurrency:
   * exact amount of clientCurrency AR settled by this gross receipt.
   * When receiptCurrency === clientCurrency, defaults to grossReceivedAmount.
   */
  settledClientArAmount?: DecimalInput;
  /** Optional bank account code (defaults to 1200/1210/1220 per receiptCurrency) */
  bankAccountCode?: string;
  /** Optional receiving bank deduction borne by COMPANY (requires evidence + idempotencyKey) */
  incomingBankFee?: Omit<FeeEvidenceInput, "bearer"> & {
    bearer: "COMPANY";
  };
  /** Optional idempotency registry to prevent double-charging the same fee */
  existingFeeIdempotencyKeys?: ReadonlySet<string>;
  /** Controls whether receipt settles AR (1110), Customer Advance (2200), or splits excess over arRemainingOriginal */
  settlementTarget?: "AR" | "CUSTOMER_ADVANCE";
  arRemainingOriginal?: DecimalInput;
  roundingMode?: RoundingMode;
}

export interface ClientPayInCalculation {
  direction: "IN";
  bookingReference: string;
  receiptCurrency: SupportedCurrency;
  clientCurrency: SupportedCurrency;
  grossReceivedAmount: string;
  grossReceivedIdr: string;
  incomingFeeAmount: string;
  incomingFeeCurrency: SupportedCurrency;
  incomingFeeIdr: string;
  netBankDepositAmount: string;
  netBankDepositIdr: string;
  arSettledOriginalAmount: string;
  arSettledIdrAtContractRate: string;
  customerAdvanceOriginalAmount?: string;
  customerAdvanceIdr?: string;
  settlementTarget?: "AR" | "CUSTOMER_ADVANCE" | "MIXED";
  clientContractRate: string;
  settlementRateToIdr: string;
  /** Positive = Gain, Negative = Loss, "0" = Neutral */
  realizedFxGainLossIdr: string;
  realizedFxType: "GAIN" | "LOSS" | "NONE";
  feeRecord: ComputedFeeRecord | null;
  journal: BalancedJournalResult;
}

export interface VendorPayoutInput {
  bookingReference: string;
  vendorCurrency: SupportedCurrency;
  /** Immutable contract rate locked on Vendor Payable/HPP */
  vendorContractRate: DecimalInput;
  payoutCurrency: SupportedCurrency;
  /** Gross transfer amount on the payout instruction (Rule 5) */
  grossTransferAmount: DecimalInput;
  /** Prevailing payout rate (payoutCurrency -> IDR) */
  payoutRateToIdr: DecimalInput;
  /**
   * When payoutCurrency !== vendorCurrency, explicit Vendor AP amount settled in vendorCurrency.
   * When payoutCurrency === vendorCurrency, defaults to grossTransferAmount (under both GROSS_WIRE and WITHHELD_NET_WIRE).
   */
  settledVendorApAmount?: DecimalInput;
  bankAccountCode?: string;
  /** Optional admin / transfer fee in IDR, USD, or SAR */
  adminFee?: {
    amount: DecimalInput;
    currency: SupportedCurrency;
    rateToIdr: DecimalInput;
    bearer: ActiveFeeBearer;
    category?: FeeCategory;
    allocationAccountCode?: string;
    evidenceRef: string;
    idempotencyKey: string;
    triggeredAutomaticallyByVendorRemittance?: boolean;
  };
  /**
   * Controls physical bank outflow when feeBearer = 'VENDOR':
   * - 'GROSS_WIRE': Bank wires full Gross (correspondent bank deducts fee before vendor nets it; Bank Cr = Gross, AP Dr = Gross).
   * - 'WITHHELD_NET_WIRE': Bank wires Net = Gross - Fee; Vendor AP still settles Gross, and withheld fee is recorded cleanly (Bank Cr = Net, Fee Recovery/Offset Cr = Fee, AP Dr = Gross).
   */
  vendorSettlementModel?: VendorSettlementModel;
  /** Controls whether payout debits AP (2110), Vendor Advance (1120), or Remittance Clearing (1130) */
  settlementTarget?: "AP" | "VENDOR_ADVANCE" | "REMITTANCE_CLEARING";
  apRemainingOriginal?: DecimalInput;
  existingFeeIdempotencyKeys?: ReadonlySet<string>;
  roundingMode?: RoundingMode;
}

export interface VendorPayoutCalculation {
  direction: "OUT";
  bookingReference: string;
  vendorCurrency: SupportedCurrency;
  payoutCurrency: SupportedCurrency;
  vendorContractRate: string;
  payoutRateToIdr: string;
  grossTransferAmount: string;
  grossTransferIdr: string;
  adminFeeAmount: string;
  adminFeeCurrency: SupportedCurrency;
  adminFeeRateToIdr: string;
  adminFeeIdr: string;
  feeBearer: FeeBearer;
  netVendorReceiptAmount: string;
  netVendorReceiptIdr: string;
  bankOutflowAmount: string;
  bankOutflowIdr: string;
  apSettledOriginalAmount: string;
  apSettledIdrAtContractRate: string;
  vendorSettlementModel: VendorSettlementModel | null;
  /** Positive = FX Gain (paid less IDR than booked AP), Negative = FX Loss */
  realizedFxGainLossIdr: string;
  realizedFxType: "GAIN" | "LOSS" | "NONE";
  feeRecord: ComputedFeeRecord | null;
  journal: BalancedJournalResult;
}

export interface AuthorizeClientFeeInput {
  bookingReference: string;
  feeCurrency: SupportedCurrency;
  feeAmount: DecimalInput;
  rateToIdr: DecimalInput;
  category?: FeeCategory;
  description: string;
  evidenceRef: string;
  idempotencyKey: string;
  authorizationRef: string;
  authorizedByUid: string;
  authorizedAt: string;
  /** Hard guard: must NEVER be called automatically from vendor remittance deductions */
  sourceTrigger: "EXPLICIT_CLIENT_CONTRACT_CHARGE" | "VENDOR_REMITTANCE_AUTO_DEDUCTION";
  existingFeeIdempotencyKeys?: ReadonlySet<string>;
  roundingMode?: RoundingMode;
}

export interface AuthorizedClientFeeInvoiceResult {
  invoiceLine: {
    lineType: "AUTHORIZED_ADMIN_FEE";
    isSeparatelyIdentifiable: true;
    bookingReference: string;
    description: string;
    currency: SupportedCurrency;
    amount: string;
    fxRateToIdr: string;
    idrAmount: string;
    authorizationRef: string;
    authorizedByUid: string;
    authorizedAt: string;
    evidenceRef: string;
  };
  feeRecord: ComputedFeeRecord;
  journal: BalancedJournalResult;
}

export interface MonetaryPositionInput {
  positionId: string;
  positionType: "BANK" | "AR" | "AP";
  accountCode: string;
  currency: SupportedCurrency;
  nativeBalance: DecimalInput;
  bookValuationIdr: DecimalInput;
}

export interface PositionRevaluationLine {
  positionId: string;
  positionType: "BANK" | "AR" | "AP";
  accountCode: string;
  currency: SupportedCurrency;
  nativeBalance: string;
  bookValuationIdr: string;
  closingRateToIdr: string;
  revaluedIdr: string;
  unrealizedGainLossIdr: string; // positive = Gain, negative = Loss
  effectType: "GAIN" | "LOSS" | "NONE";
}

export interface UnrealizedFxRevaluationResult {
  revaluationDate: string;
  ratesUsed: {
    USD: string;
    SAR: string;
  };
  positions: PositionRevaluationLine[];
  netUnrealizedGainLossIdr: string;
  journal: BalancedJournalResult | null;
}

export class FeeIdempotencyRegistry {
  private readonly seenKeys = new Set<string>();

  constructor(initialKeys?: Iterable<string>) {
    if (initialKeys) {
      for (const k of initialKeys) {
        const cleaned = String(k || "").trim();
        if (cleaned) this.seenKeys.add(cleaned);
      }
    }
  }

  has(key: string): boolean {
    return this.seenKeys.has(key.trim());
  }

  assertAndReserve(key: string): string {
    const cleaned = String(key || "").trim();
    if (!cleaned) {
      throw new PaymentEngineError("FEE_EVIDENCE_REQUIRED", "Fee idempotency key is required.");
    }
    if (this.seenKeys.has(cleaned)) {
      throw new PaymentEngineError(
        "DUPLICATE_FEE_IDEMPOTENCY",
        `Duplicate fee detected for idempotencyKey "${cleaned}". Charging the same fee twice is prohibited.`
      );
    }
    this.seenKeys.add(cleaned);
    return cleaned;
  }

  snapshot(): ReadonlySet<string> {
    return new Set(this.seenKeys);
  }
}

export function defaultBankCodeForCurrency(currency: SupportedCurrency): string {
  switch (currency) {
    case "IDR":
      return DEFAULT_COA_CODES.BANK_IDR;
    case "SAR":
      return DEFAULT_COA_CODES.BANK_SAR;
    case "USD":
      return DEFAULT_COA_CODES.BANK_USD;
  }
}

function assertPositiveAmount(val: DecimalInput, label: string): void {
  if (compareDecimals(val, "0") <= 0) {
    throw new PaymentEngineError("INVALID_AMOUNT", `${label} must be greater than 0.`);
  }
}

function assertPositiveRateForCurrency(currency: SupportedCurrency, rate: DecimalInput, label: string): string {
  if (currency === FUNCTIONAL_CURRENCY) {
    return toDbRate6("1");
  }
  if (compareDecimals(rate, "0") <= 0) {
    throw new PaymentEngineError("INVALID_RATE", `${label} for ${currency} must be strictly positive.`);
  }
  return toDbRate6(rate);
}

/**
 * Verifies balanced double-entry invariant strictly in functional IDR currency:
 * SUM(idrDebit) === SUM(idrCredit).
 */
export function assertBalancedJournalLines(lines: Omit<DoubleEntryLine, "lineNo">[]): BalancedJournalResult {
  if (!lines.length) {
    throw new PaymentEngineError("JOURNAL_UNBALANCED", "Journal must contain at least one debit and one credit line.");
  }

  const numbered: DoubleEntryLine[] = [];
  let totalDebit = "0";
  let totalCredit = "0";
  const idrScale = CURRENCY_RULES.IDR.accountingDecimals;

  lines.forEach((line, idx) => {
    const idrDebit = roundDecimal(line.idrDebit, idrScale, "HALF_UP");
    const idrCredit = roundDecimal(line.idrCredit, idrScale, "HALF_UP");
    if (compareDecimals(idrDebit, "0") < 0 || compareDecimals(idrCredit, "0") < 0) {
      throw new PaymentEngineError("JOURNAL_UNBALANCED", `Negative debit/credit on account ${line.accountCode}.`);
    }
    if (isDecimalZero(idrDebit) && isDecimalZero(idrCredit)) {
      return; // Skip zero-value no-op lines cleanly
    }
    totalDebit = addDecimals(totalDebit, idrDebit);
    totalCredit = addDecimals(totalCredit, idrCredit);
    numbered.push({
      ...line,
      lineNo: numbered.length + 1,
      txDebit: roundForCurrency(line.txDebit, line.txCurrency),
      txCredit: roundForCurrency(line.txCredit, line.txCurrency),
      fxRate: toDbRate6(line.fxRate),
      idrDebit,
      idrCredit,
    });
    void idx;
  });

  if (numbered.length < 2) {
    throw new PaymentEngineError("JOURNAL_UNBALANCED", "Double-entry journal requires at least two non-zero lines.");
  }

  if (compareDecimals(totalDebit, totalCredit) !== 0) {
    throw new PaymentEngineError(
      "JOURNAL_UNBALANCED",
      `Journal out of balance in IDR: Debit ${totalDebit} != Credit ${totalCredit}.`
    );
  }

  return {
    balanced: true,
    functionalCurrency: "IDR",
    totalIdrDebit: roundDecimal(totalDebit, idrScale, "HALF_UP"),
    totalIdrCredit: roundDecimal(totalCredit, idrScale, "HALF_UP"),
    lines: numbered,
  };
}

/**
 * Rule 4 & 13: Build immutable independent Client & Vendor contract exchange rate snapshot.
 */
export function buildBookingRateSnapshot(input: BookingRateSnapshotInput): BookingRateSnapshot {
  const clientCurrency = normalizeSupportedCurrency(input.clientCurrency, "clientCurrency");
  const vendorCurrency = normalizeSupportedCurrency(input.vendorCurrency, "vendorCurrency");

  const clientContractRate = assertPositiveRateForCurrency(
    clientCurrency,
    input.clientContractRate ?? (clientCurrency === "IDR" ? "1" : "0"),
    "clientContractRate"
  );
  const vendorContractRate = assertPositiveRateForCurrency(
    vendorCurrency,
    input.vendorContractRate ?? (vendorCurrency === "IDR" ? "1" : "0"),
    "vendorContractRate"
  );

  return {
    bookingReference: String(input.bookingReference || "").trim(),
    clientCurrency,
    vendorCurrency,
    clientContractRate,
    vendorContractRate,
    isImmutable: true,
    lockedAt: input.lockedAt || new Date().toISOString(),
  };
}

/**
 * Rule 13: Hard guard prohibiting overwriting or rewriting locked historical FX rates.
 */
export function assertHistoricalRateImmutable(
  lockedRate: DecimalInput,
  attemptedRate: DecimalInput,
  label = "exchangeRate"
): void {
  if (compareDecimals(toDbRate6(lockedRate), toDbRate6(attemptedRate)) !== 0) {
    throw new PaymentEngineError(
      "HISTORICAL_RATE_IMMUTABLE",
      `Historical ${label} is locked at ${toDbRate6(lockedRate)} and cannot be modified to ${toDbRate6(attemptedRate)}.`
    );
  }
}

function validateAndComputeFee(
  fee: FeeEvidenceInput,
  existingKeys?: ReadonlySet<string>,
  roundingMode: RoundingMode = "HALF_UP"
): ComputedFeeRecord {
  const currency = normalizeSupportedCurrency(fee.currency, "fee.currency");
  assertPositiveAmount(fee.amount, "Admin fee amount");

  if (fee.triggeredAutomaticallyByVendorRemittance && fee.bearer === "CLIENT") {
    throw new PaymentEngineError(
      "AUTO_CLIENT_FEE_FORBIDDEN",
      "Admin fee deduction from Vendor remittance must NEVER automatically generate a Client invoice fee."
    );
  }

  const evidenceRef = String(fee.evidenceRef || "").trim();
  if (!evidenceRef) {
    throw new PaymentEngineError(
      "FEE_EVIDENCE_REQUIRED",
      "Every fee requires explicit evidence linkage (evidenceRef)."
    );
  }

  const idempotencyKey = String(fee.idempotencyKey || "").trim();
  if (!idempotencyKey) {
    throw new PaymentEngineError(
      "FEE_EVIDENCE_REQUIRED",
      "Every fee requires a unique idempotencyKey to prevent duplicate charging."
    );
  }
  if (existingKeys && existingKeys.has(idempotencyKey)) {
    throw new PaymentEngineError(
      "DUPLICATE_FEE_IDEMPOTENCY",
      `Fee "${idempotencyKey}" has already been recorded. Never charge the same fee twice.`
    );
  }

  if (fee.bearer === "CLIENT") {
    const authRef = String(fee.clientContractualAuthorization?.authorizationRef || "").trim();
    const authBy = String(fee.clientContractualAuthorization?.authorizedByUid || "").trim();
    if (!authRef || !authBy) {
      throw new PaymentEngineError(
        "CLIENT_FEE_UNAUTHORIZED",
        "Client-borne fee requires explicit contractual authorization (authorizationRef and authorizedByUid)."
      );
    }
  }

  const amount = roundForCurrency(fee.amount, currency, roundingMode);
  const fxRate = assertPositiveRateForCurrency(currency, fee.rateToIdr, "fee.rateToIdr");
  const idrAmount = convertCurrencyToIdr(amount, currency, fxRate, roundingMode);

  return {
    feeBearer: fee.bearer,
    feeCategory: fee.category ?? "BANK_WIRE",
    currency,
    amount,
    fxRate,
    idrAmount,
    allocationAccountCode:
      fee.bearer === "VENDOR"
        ? DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY
        : fee.allocationAccountCode ||
          (fee.bearer === "CLIENT" ? DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY : DEFAULT_COA_CODES.BANK_ADMIN_FEE_EXPENSE),
    evidenceRef,
    idempotencyKey,
    clientAuthRef: fee.bearer === "CLIENT" ? fee.clientContractualAuthorization!.authorizationRef.trim() : null,
  };
}

/**
 * Computes Client Pay In settlement:
 * - Preserves actual gross money received (Rule 3)
 * - Separates optional COMPANY-borne incoming wire deduction
 * - Preserves independent Client Contract Rate & Realized FX Gain/Loss (Rules 4, 11, 13)
 * - Outputs balanced double-entry IDR journal lines (Rule 12)
 */
export function calculateClientPayIn(input: ClientPayInInput): ClientPayInCalculation {
  const mode = input.roundingMode ?? "HALF_UP";
  const clientCurrency = normalizeSupportedCurrency(input.clientCurrency, "clientCurrency");
  const receiptCurrency = normalizeSupportedCurrency(input.receiptCurrency, "receiptCurrency");
  assertPositiveAmount(input.grossReceivedAmount, "grossReceivedAmount");

  const clientContractRate = assertPositiveRateForCurrency(clientCurrency, input.clientContractRate, "clientContractRate");
  const settlementRateToIdr = assertPositiveRateForCurrency(receiptCurrency, input.settlementRateToIdr, "settlementRateToIdr");

  const grossReceivedAmount = roundForCurrency(input.grossReceivedAmount, receiptCurrency, mode);
  const grossReceivedIdr = convertCurrencyToIdr(grossReceivedAmount, receiptCurrency, settlementRateToIdr, mode);

  let feeRecord: ComputedFeeRecord | null = null;
  let incomingFeeAmount = roundForCurrency("0", receiptCurrency, mode);
  let incomingFeeIdr = "0";
  let incomingFeeCurrency: SupportedCurrency = receiptCurrency;

  if (input.incomingBankFee && compareDecimals(input.incomingBankFee.amount, "0") > 0) {
    if ((input.incomingBankFee.bearer as string) !== "COMPANY") {
      throw new PaymentEngineError(
        "INVALID_FEE_BEARER",
        "Incoming bank deduction on Client Pay In must be borne by COMPANY (use separate invoice authorization for CLIENT fees)."
      );
    }
    feeRecord = validateAndComputeFee(input.incomingBankFee, input.existingFeeIdempotencyKeys, mode);
    incomingFeeAmount = feeRecord.amount;
    incomingFeeCurrency = feeRecord.currency;
    incomingFeeIdr = feeRecord.idrAmount;
  }

  // Derive net cash deposited into the bank in IDR without breaking Gross = Net + Fee balance
  const netBankDepositIdr = subDecimals(grossReceivedIdr, incomingFeeIdr);
  if (compareDecimals(netBankDepositIdr, "0") <= 0) {
    throw new PaymentEngineError(
      "NET_PAYOUT_INVALID",
      `Incoming bank fee (${incomingFeeIdr} IDR) cannot equal or exceed gross receipt (${grossReceivedIdr} IDR).`
    );
  }

  let netBankDepositAmount: string;
  if (incomingFeeCurrency === receiptCurrency) {
    netBankDepositAmount = roundForCurrency(subDecimals(grossReceivedAmount, incomingFeeAmount), receiptCurrency, mode);
  } else {
    // Fee quoted in IDR/other currency while bank account is USD/SAR: convert fee back into receipt currency deterministically
    const feeInReceiptCcy =
      receiptCurrency === "IDR"
        ? incomingFeeIdr
        : divAndRound(incomingFeeIdr, settlementRateToIdr, CURRENCY_RULES[receiptCurrency].accountingDecimals, mode);
    netBankDepositAmount = roundForCurrency(subDecimals(grossReceivedAmount, feeInReceiptCcy), receiptCurrency, mode);
  }

  const targetMode = input.settlementTarget ?? "AR";

  // Determine Client AR settled vs Customer Advance (2200)
  let rawOriginSettled: string;
  if (receiptCurrency === clientCurrency) {
    rawOriginSettled = grossReceivedAmount;
  } else if (input.settledClientArAmount !== undefined) {
    assertPositiveAmount(input.settledClientArAmount, "settledClientArAmount");
    rawOriginSettled = roundForCurrency(input.settledClientArAmount, clientCurrency, mode);
  } else {
    // Derive implied AR settled by valuing IDR gross receipt at clientContractRate
    rawOriginSettled =
      clientCurrency === "IDR"
        ? grossReceivedIdr
        : divAndRound(grossReceivedIdr, clientContractRate, CURRENCY_RULES[clientCurrency].accountingDecimals, mode);
  }

  let arSettledOriginalAmount = rawOriginSettled;
  let arSettledIdrAtContractRate = convertCurrencyToIdr(arSettledOriginalAmount, clientCurrency, clientContractRate, mode);
  let customerAdvanceOriginalAmount = roundForCurrency("0", receiptCurrency, mode);
  let customerAdvanceIdr = "0";
  let resolvedTarget: "AR" | "CUSTOMER_ADVANCE" | "MIXED" = "AR";
  let realizedFxGainLossIdr = "0";
  let realizedFxType: "GAIN" | "LOSS" | "NONE" = "NONE";

  if (targetMode === "CUSTOMER_ADVANCE") {
    resolvedTarget = "CUSTOMER_ADVANCE";
    arSettledOriginalAmount = roundForCurrency("0", clientCurrency, mode);
    arSettledIdrAtContractRate = "0";
    customerAdvanceOriginalAmount = grossReceivedAmount;
    customerAdvanceIdr = grossReceivedIdr;
  } else if (
    input.arRemainingOriginal !== undefined &&
    compareDecimals(rawOriginSettled, roundForCurrency(input.arRemainingOriginal, clientCurrency, mode)) > 0
  ) {
    const arRem = roundForCurrency(input.arRemainingOriginal, clientCurrency, mode);
    if (compareDecimals(arRem, "0") <= 0) {
      resolvedTarget = "CUSTOMER_ADVANCE";
      arSettledOriginalAmount = roundForCurrency("0", clientCurrency, mode);
      arSettledIdrAtContractRate = "0";
      customerAdvanceOriginalAmount = grossReceivedAmount;
      customerAdvanceIdr = grossReceivedIdr;
    } else {
      resolvedTarget = "MIXED";
      arSettledOriginalAmount = arRem;
      arSettledIdrAtContractRate = convertCurrencyToIdr(arRem, clientCurrency, clientContractRate, mode);
      const arCashIdr = convertCurrencyToIdr(arRem, receiptCurrency, settlementRateToIdr, mode);
      const excessIdr = subDecimals(grossReceivedIdr, arCashIdr);
      customerAdvanceIdr = compareDecimals(excessIdr, "0") > 0 ? roundForCurrency(excessIdr, "IDR", mode) : "0";
      customerAdvanceOriginalAmount =
        receiptCurrency === "IDR"
          ? customerAdvanceIdr
          : divAndRound(customerAdvanceIdr, settlementRateToIdr, CURRENCY_RULES[receiptCurrency].accountingDecimals, mode);
      realizedFxGainLossIdr = roundDecimal(
        subDecimals(subDecimals(grossReceivedIdr, customerAdvanceIdr), arSettledIdrAtContractRate),
        CURRENCY_RULES.IDR.accountingDecimals,
        mode
      );
      const fxCmp = compareDecimals(realizedFxGainLossIdr, "0");
      realizedFxType = fxCmp > 0 ? "GAIN" : fxCmp < 0 ? "LOSS" : "NONE";
    }
  } else {
    // Realized FX Gain (>0) or Loss (<0) on AR settlement
    realizedFxGainLossIdr = roundDecimal(
      subDecimals(grossReceivedIdr, arSettledIdrAtContractRate),
      CURRENCY_RULES.IDR.accountingDecimals,
      mode
    );
    const fxCmp = compareDecimals(realizedFxGainLossIdr, "0");
    realizedFxType = fxCmp > 0 ? "GAIN" : fxCmp < 0 ? "LOSS" : "NONE";
  }

  const bankCode = input.bankAccountCode || defaultBankCodeForCurrency(receiptCurrency);
  const lines: Omit<DoubleEntryLine, "lineNo">[] = [
    {
      accountCode: bankCode,
      side: "DEBIT",
      txCurrency: receiptCurrency,
      txDebit: netBankDepositAmount,
      txCredit: "0",
      fxRate: settlementRateToIdr,
      idrDebit: netBankDepositIdr,
      idrCredit: "0",
      memo: `Client Pay In net deposit (${input.bookingReference})`,
    },
  ];

  if (feeRecord) {
    lines.push({
      accountCode: feeRecord.allocationAccountCode,
      side: "DEBIT",
      txCurrency: feeRecord.currency,
      txDebit: feeRecord.amount,
      txCredit: "0",
      fxRate: feeRecord.fxRate,
      idrDebit: feeRecord.idrAmount,
      idrCredit: "0",
      memo: `Incoming bank fee (COMPANY) · ${feeRecord.evidenceRef}`,
    });
  }

  if (compareDecimals(arSettledIdrAtContractRate, "0") > 0) {
    lines.push({
      accountCode: DEFAULT_COA_CODES.AR_CLIENT,
      side: "CREDIT",
      txCurrency: clientCurrency,
      txDebit: "0",
      txCredit: arSettledOriginalAmount,
      fxRate: clientContractRate,
      idrDebit: "0",
      idrCredit: arSettledIdrAtContractRate,
      memo: `Settle AR - Client (${input.bookingReference})`,
    });
  }

  if (compareDecimals(customerAdvanceIdr, "0") > 0) {
    lines.push({
      accountCode: DEFAULT_COA_CODES.CUSTOMER_ADVANCE,
      side: "CREDIT",
      txCurrency: receiptCurrency,
      txDebit: "0",
      txCredit: customerAdvanceOriginalAmount,
      fxRate: settlementRateToIdr,
      idrDebit: "0",
      idrCredit: customerAdvanceIdr,
      memo: `Client Advance / Deposit (${input.bookingReference})`,
    });
  }

  if (realizedFxType === "GAIN") {
    lines.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_GAIN,
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: realizedFxGainLossIdr,
      fxRate: "1",
      idrDebit: "0",
      idrCredit: realizedFxGainLossIdr,
      memo: `Realized FX Gain on Client settlement (${input.bookingReference})`,
    });
  } else if (realizedFxType === "LOSS") {
    const lossAbs = absDecimal(realizedFxGainLossIdr);
    lines.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_LOSS,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: lossAbs,
      txCredit: "0",
      fxRate: "1",
      idrDebit: lossAbs,
      idrCredit: "0",
      memo: `Realized FX Loss on Client settlement (${input.bookingReference})`,
    });
  }

  const journal = assertBalancedJournalLines(lines);

  return {
    direction: "IN",
    bookingReference: input.bookingReference,
    receiptCurrency,
    clientCurrency,
    grossReceivedAmount,
    grossReceivedIdr,
    incomingFeeAmount,
    incomingFeeCurrency,
    incomingFeeIdr,
    netBankDepositAmount,
    netBankDepositIdr,
    arSettledOriginalAmount,
    arSettledIdrAtContractRate,
    customerAdvanceOriginalAmount,
    customerAdvanceIdr,
    settlementTarget: resolvedTarget,
    clientContractRate,
    settlementRateToIdr,
    realizedFxGainLossIdr,
    realizedFxType,
    feeRecord,
    journal,
  };
}

/**
 * Computes Vendor Pay Out / Remittance settlement:
 * - Records Gross transfer, Admin fee (IDR/USD/SAR), Net vendor receipt, and Bank outflow separately (Rule 5)
 * - Enforces fee bearer: COMPANY (expense) or VENDOR (reduces vendor settlement payable/net receipt)
 * - Strictly blocks automatic CLIENT charging from vendor remittance deductions (Rule 6)
 * - Isolates Realized FX Gain/Loss against independent Vendor Contract Rate (Rules 4, 11, 13)
 */
export function calculateVendorPayout(input: VendorPayoutInput): VendorPayoutCalculation {
  const mode = input.roundingMode ?? "HALF_UP";
  const vendorCurrency = normalizeSupportedCurrency(input.vendorCurrency, "vendorCurrency");
  const payoutCurrency = normalizeSupportedCurrency(input.payoutCurrency, "payoutCurrency");
  assertPositiveAmount(input.grossTransferAmount, "grossTransferAmount");

  const vendorContractRate = assertPositiveRateForCurrency(vendorCurrency, input.vendorContractRate, "vendorContractRate");
  const payoutRateToIdr = assertPositiveRateForCurrency(payoutCurrency, input.payoutRateToIdr, "payoutRateToIdr");

  const grossTransferAmount = roundForCurrency(input.grossTransferAmount, payoutCurrency, mode);
  const grossTransferIdr = convertCurrencyToIdr(grossTransferAmount, payoutCurrency, payoutRateToIdr, mode);

  let feeRecord: ComputedFeeRecord | null = null;
  let feeBearer: FeeBearer = "NONE";
  let adminFeeAmount = roundForCurrency("0", payoutCurrency, mode);
  let adminFeeCurrency: SupportedCurrency = payoutCurrency;
  let adminFeeRateToIdr = payoutRateToIdr;
  let adminFeeIdr = "0";

  if (input.adminFee && compareDecimals(input.adminFee.amount, "0") > 0) {
    if (input.adminFee.bearer === "CLIENT" || input.adminFee.triggeredAutomaticallyByVendorRemittance) {
      throw new PaymentEngineError(
        "AUTO_CLIENT_FEE_FORBIDDEN",
        "Admin fee deduction from Vendor remittance MUST NOT automatically generate a Client invoice fee. Use explicit Client invoice authorization separately."
      );
    }
    feeRecord = validateAndComputeFee(
      {
        amount: input.adminFee.amount,
        currency: input.adminFee.currency,
        rateToIdr: input.adminFee.rateToIdr,
        bearer: input.adminFee.bearer,
        category: input.adminFee.category ?? "BANK_WIRE",
        allocationAccountCode: input.adminFee.allocationAccountCode,
        evidenceRef: input.adminFee.evidenceRef,
        idempotencyKey: input.adminFee.idempotencyKey,
      },
      input.existingFeeIdempotencyKeys,
      mode
    );
    feeBearer = feeRecord.feeBearer;
    adminFeeAmount = feeRecord.amount;
    adminFeeCurrency = feeRecord.currency;
    adminFeeRateToIdr = feeRecord.fxRate;
    adminFeeIdr = feeRecord.idrAmount;
  }

  let vendorSettlementModel: VendorSettlementModel | null = null;
  let netVendorReceiptAmount = grossTransferAmount;
  let netVendorReceiptIdr = grossTransferIdr;
  let bankOutflowAmount = grossTransferAmount;
  let bankOutflowIdr = grossTransferIdr;

  if (feeRecord && feeBearer === "COMPANY") {
    // Company absorbs transfer fee: Vendor receives full grossTransferAmount; Bank pays gross + fee
    netVendorReceiptAmount = grossTransferAmount;
    netVendorReceiptIdr = grossTransferIdr;
    bankOutflowIdr = addDecimals(grossTransferIdr, adminFeeIdr);

    const feeInPayoutCcy =
      adminFeeCurrency === payoutCurrency
        ? adminFeeAmount
        : payoutCurrency === "IDR"
          ? adminFeeIdr
          : divAndRound(adminFeeIdr, payoutRateToIdr, CURRENCY_RULES[payoutCurrency].accountingDecimals, mode);

    bankOutflowAmount = roundForCurrency(addDecimals(grossTransferAmount, feeInPayoutCcy), payoutCurrency, mode);
  } else if (feeRecord && feeBearer === "VENDOR") {
    vendorSettlementModel = input.vendorSettlementModel ?? "GROSS_WIRE";
    // Vendor bears fee: Vendor net receipt = Gross transfer - Fee
    netVendorReceiptIdr = subDecimals(grossTransferIdr, adminFeeIdr);
    if (compareDecimals(netVendorReceiptIdr, "0") <= 0) {
      throw new PaymentEngineError(
        "NET_PAYOUT_INVALID",
        `Vendor-borne fee (${adminFeeIdr} IDR) cannot equal or exceed gross transfer (${grossTransferIdr} IDR).`
      );
    }
    const feeInPayoutCcy =
      adminFeeCurrency === payoutCurrency
        ? adminFeeAmount
        : payoutCurrency === "IDR"
          ? adminFeeIdr
          : divAndRound(adminFeeIdr, payoutRateToIdr, CURRENCY_RULES[payoutCurrency].accountingDecimals, mode);

    netVendorReceiptAmount = roundForCurrency(subDecimals(grossTransferAmount, feeInPayoutCcy), payoutCurrency, mode);

    if (vendorSettlementModel === "WITHHELD_NET_WIRE") {
      // Company remits Net from bank and deducts Fee from AP settlement
      bankOutflowAmount = netVendorReceiptAmount;
      bankOutflowIdr = netVendorReceiptIdr;
    } else {
      // GROSS_WIRE: Bank wires full Gross; correspondent deducts fee from Vendor proceeds
      bankOutflowAmount = grossTransferAmount;
      bankOutflowIdr = grossTransferIdr;
    }
  }

  const outTarget = input.settlementTarget ?? "AP";
  const bankCode = input.bankAccountCode || defaultBankCodeForCurrency(payoutCurrency);

  // Vendor AP vs Remittance Clearing (1130) vs Vendor Advance (1120)
  let apSettledOriginalAmount: string;
  let apSettledIdrAtContractRate: string;
  let realizedFxGainLossIdr = "0";
  let realizedFxType: "GAIN" | "LOSS" | "NONE" = "NONE";
  const lines: Omit<DoubleEntryLine, "lineNo">[] = [];

  if (outTarget === "REMITTANCE_CLEARING" || outTarget === "VENDOR_ADVANCE") {
    const clearingCode =
      outTarget === "REMITTANCE_CLEARING"
        ? DEFAULT_COA_CODES.REMITTANCE_CLEARING
        : DEFAULT_COA_CODES.VENDOR_ADVANCE;
    apSettledOriginalAmount =
      payoutCurrency === vendorCurrency
        ? grossTransferAmount
        : input.settledVendorApAmount !== undefined
          ? roundForCurrency(input.settledVendorApAmount, vendorCurrency, mode)
          : vendorCurrency === "IDR"
            ? grossTransferIdr
            : divAndRound(grossTransferIdr, vendorContractRate, CURRENCY_RULES[vendorCurrency].accountingDecimals, mode);
    apSettledIdrAtContractRate = grossTransferIdr;
    lines.push({
      accountCode: clearingCode,
      side: "DEBIT",
      txCurrency: payoutCurrency,
      txDebit: grossTransferAmount,
      txCredit: "0",
      fxRate: payoutRateToIdr,
      idrDebit: grossTransferIdr,
      idrCredit: "0",
      memo:
        outTarget === "REMITTANCE_CLEARING"
          ? `Remittance Clearing in-transit (${input.bookingReference})`
          : `Vendor Advance / Prepayment (${input.bookingReference})`,
    });
  } else {
    if (payoutCurrency === vendorCurrency) {
      apSettledOriginalAmount = grossTransferAmount;
    } else if (input.settledVendorApAmount !== undefined) {
      assertPositiveAmount(input.settledVendorApAmount, "settledVendorApAmount");
      apSettledOriginalAmount = roundForCurrency(input.settledVendorApAmount, vendorCurrency, mode);
    } else {
      apSettledOriginalAmount =
        vendorCurrency === "IDR"
          ? grossTransferIdr
          : divAndRound(grossTransferIdr, vendorContractRate, CURRENCY_RULES[vendorCurrency].accountingDecimals, mode);
    }

    apSettledIdrAtContractRate = convertCurrencyToIdr(
      apSettledOriginalAmount,
      vendorCurrency,
      vendorContractRate,
      mode
    );

    // Realized FX G/L on Vendor AP settlement:
    // If AP booked IDR > actual Gross Transfer IDR at payout rate => we paid fewer IDR => Realized FX Gain (> 0)
    // If AP booked IDR < actual Gross Transfer IDR at payout rate => we paid more IDR => Realized FX Loss (< 0)
    realizedFxGainLossIdr = roundDecimal(
      subDecimals(apSettledIdrAtContractRate, grossTransferIdr),
      CURRENCY_RULES.IDR.accountingDecimals,
      mode
    );
    const fxCmp = compareDecimals(realizedFxGainLossIdr, "0");
    realizedFxType = fxCmp > 0 ? "GAIN" : fxCmp < 0 ? "LOSS" : "NONE";

    lines.push({
      accountCode: DEFAULT_COA_CODES.AP_VENDOR,
      side: "DEBIT",
      txCurrency: vendorCurrency,
      txDebit: apSettledOriginalAmount,
      txCredit: "0",
      fxRate: vendorContractRate,
      idrDebit: apSettledIdrAtContractRate,
      idrCredit: "0",
      memo: `Settle AP - Vendor (${input.bookingReference})`,
    });
  }

  if (feeRecord && feeBearer === "COMPANY") {
    lines.push({
      accountCode: feeRecord.allocationAccountCode,
      side: "DEBIT",
      txCurrency: feeRecord.currency,
      txDebit: feeRecord.amount,
      txCredit: "0",
      fxRate: feeRecord.fxRate,
      idrDebit: feeRecord.idrAmount,
      idrCredit: "0",
      memo: `Vendor payout admin fee (COMPANY expense) · ${feeRecord.evidenceRef}`,
    });
  } else if (feeRecord && feeBearer === "VENDOR" && vendorSettlementModel === "WITHHELD_NET_WIRE") {
    // Bank only disburses Net; credit 4310 Admin Fee Recovery (never contra-expense 5910/5920)
    lines.push({
      accountCode: DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY,
      side: "CREDIT",
      txCurrency: feeRecord.currency,
      txDebit: "0",
      txCredit: feeRecord.amount,
      fxRate: feeRecord.fxRate,
      idrDebit: "0",
      idrCredit: feeRecord.idrAmount,
      memo: `Vendor-borne fee withheld from payout (recovery offset) · ${feeRecord.evidenceRef}`,
    });
  }

  lines.push({
    accountCode: bankCode,
    side: "CREDIT",
    txCurrency: payoutCurrency,
    txDebit: "0",
    txCredit: bankOutflowAmount,
    fxRate: payoutRateToIdr,
    idrDebit: "0",
    idrCredit: bankOutflowIdr,
    memo: `Vendor Pay Out cash disbursement (${input.bookingReference})`,
  });

  if (realizedFxType === "GAIN") {
    lines.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_GAIN,
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: realizedFxGainLossIdr,
      fxRate: "1",
      idrDebit: "0",
      idrCredit: realizedFxGainLossIdr,
      memo: `Realized FX Gain on Vendor AP settlement (${input.bookingReference})`,
    });
  } else if (realizedFxType === "LOSS") {
    const lossAbs = absDecimal(realizedFxGainLossIdr);
    lines.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_LOSS,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: lossAbs,
      txCredit: "0",
      fxRate: "1",
      idrDebit: lossAbs,
      idrCredit: "0",
      memo: `Realized FX Loss on Vendor AP settlement (${input.bookingReference})`,
    });
  }

  const journal = assertBalancedJournalLines(lines);

  return {
    direction: "OUT",
    bookingReference: input.bookingReference,
    vendorCurrency,
    payoutCurrency,
    vendorContractRate,
    payoutRateToIdr,
    grossTransferAmount,
    grossTransferIdr,
    adminFeeAmount,
    adminFeeCurrency,
    adminFeeRateToIdr,
    adminFeeIdr,
    feeBearer,
    netVendorReceiptAmount,
    netVendorReceiptIdr,
    bankOutflowAmount,
    bankOutflowIdr,
    apSettledOriginalAmount,
    apSettledIdrAtContractRate,
    vendorSettlementModel,
    realizedFxGainLossIdr,
    realizedFxType,
    feeRecord,
    journal,
  };
}

/**
 * Mandatory Explicit Client Fee Invoice Line Authorization (Rule 7):
 * - Cannot be triggered automatically by Vendor remittance deductions (Rule 6)
 * - Requires authorizationRef, authorizedByUid, evidenceRef, and unique idempotencyKey (Rules 7, 8, 9)
 * - Outputs a separately identifiable Client invoice line + balanced AR/Recovery GL journal
 */
export function authorizeClientFeeInvoiceLine(
  input: AuthorizeClientFeeInput
): AuthorizedClientFeeInvoiceResult {
  if (input.sourceTrigger === "VENDOR_REMITTANCE_AUTO_DEDUCTION") {
    throw new PaymentEngineError(
      "AUTO_CLIENT_FEE_FORBIDDEN",
      "Admin fee deduction from Vendor remittance MUST NOT automatically generate a Client invoice fee."
    );
  }

  const mode = input.roundingMode ?? "HALF_UP";
  const feeCurrency = normalizeSupportedCurrency(input.feeCurrency, "feeCurrency");

  const feeRecord = validateAndComputeFee(
    {
      amount: input.feeAmount,
      currency: feeCurrency,
      rateToIdr: input.rateToIdr,
      bearer: "CLIENT",
      category: input.category ?? "ADMIN",
      allocationAccountCode: DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY,
      evidenceRef: input.evidenceRef,
      idempotencyKey: input.idempotencyKey,
      clientContractualAuthorization: {
        authorizationRef: input.authorizationRef,
        authorizedByUid: input.authorizedByUid,
        authorizedAt: input.authorizedAt,
      },
      triggeredAutomaticallyByVendorRemittance: false,
    },
    input.existingFeeIdempotencyKeys,
    mode
  );

  const journal = assertBalancedJournalLines([
    {
      accountCode: DEFAULT_COA_CODES.AR_CLIENT,
      side: "DEBIT",
      txCurrency: feeRecord.currency,
      txDebit: feeRecord.amount,
      txCredit: "0",
      fxRate: feeRecord.fxRate,
      idrDebit: feeRecord.idrAmount,
      idrCredit: "0",
      memo: `Authorized Client Admin Fee Invoice Line (${input.authorizationRef})`,
    },
    {
      accountCode: DEFAULT_COA_CODES.ADMIN_FEE_RECOVERY,
      side: "CREDIT",
      txCurrency: feeRecord.currency,
      txDebit: "0",
      txCredit: feeRecord.amount,
      fxRate: feeRecord.fxRate,
      idrDebit: "0",
      idrCredit: feeRecord.idrAmount,
      memo: `${input.description} · Auth ${input.authorizationRef}`,
    },
  ]);

  return {
    invoiceLine: {
      lineType: "AUTHORIZED_ADMIN_FEE",
      isSeparatelyIdentifiable: true,
      bookingReference: input.bookingReference,
      description: String(input.description || "").trim() || "Authorized Transfer / Admin Fee",
      currency: feeRecord.currency,
      amount: feeRecord.amount,
      fxRateToIdr: feeRecord.fxRate,
      idrAmount: feeRecord.idrAmount,
      authorizationRef: input.authorizationRef.trim(),
      authorizedByUid: input.authorizedByUid.trim(),
      authorizedAt: input.authorizedAt,
      evidenceRef: feeRecord.evidenceRef,
    },
    feeRecord,
    journal,
  };
}

/**
 * Period-End Unrealized FX Revaluation Engine (Rule 11 & 12):
 * Revalues open USD and SAR Bank, AR, and AP balances to closing spot rate in functional IDR
 * without altering native foreign-currency balances (txDebit/txCredit = 0 on revaluation).
 */
export function calculateUnrealizedFxRevaluation(params: {
  revaluationDate: string;
  closingRates: { USD: DecimalInput; SAR: DecimalInput };
  positions: MonetaryPositionInput[];
  roundingMode?: RoundingMode;
}): UnrealizedFxRevaluationResult {
  const mode = params.roundingMode ?? "HALF_UP";
  const usdRate = assertPositiveRateForCurrency("USD", params.closingRates.USD, "closingRates.USD");
  const sarRate = assertPositiveRateForCurrency("SAR", params.closingRates.SAR, "closingRates.SAR");

  const revalLines: PositionRevaluationLine[] = [];
  const journalDraftLines: Omit<DoubleEntryLine, "lineNo">[] = [];
  let netGainLossIdr = "0";

  for (const pos of params.positions) {
    const ccy = normalizeSupportedCurrency(pos.currency, `position(${pos.positionId}).currency`);
    if (ccy === "IDR") {
      continue; // Functional currency does not revalue
    }
    const closingRate = ccy === "USD" ? usdRate : sarRate;
    const nativeBalance = roundForCurrency(pos.nativeBalance, ccy, mode);
    const bookValuationIdr = roundForCurrency(pos.bookValuationIdr, "IDR", mode);
    const revaluedIdr = convertCurrencyToIdr(nativeBalance, ccy, closingRate, mode);

    // Assets (BANK, AR): higher IDR valuation = Gain; Liabilities (AP): higher IDR valuation = Loss
    const rawDiff = subDecimals(revaluedIdr, bookValuationIdr);
    const gainLossIdr = pos.positionType === "AP" ? subDecimals("0", rawDiff) : rawDiff;
    const cmp = compareDecimals(gainLossIdr, "0");
    const effectType: "GAIN" | "LOSS" | "NONE" = cmp > 0 ? "GAIN" : cmp < 0 ? "LOSS" : "NONE";

    revalLines.push({
      positionId: pos.positionId,
      positionType: pos.positionType,
      accountCode: pos.accountCode,
      currency: ccy,
      nativeBalance,
      bookValuationIdr,
      closingRateToIdr: closingRate,
      revaluedIdr,
      unrealizedGainLossIdr: roundForCurrency(gainLossIdr, "IDR", mode),
      effectType,
    });

    if (effectType === "NONE") continue;
    netGainLossIdr = addDecimals(netGainLossIdr, gainLossIdr);

    const absAssetOrLiabilityDelta = absDecimal(rawDiff);
    const increaseValue = compareDecimals(rawDiff, "0") > 0;
    const isLiability = pos.positionType === "AP";
    // Asset increases via DEBIT, decreases via CREDIT; Liability increases via CREDIT, decreases via DEBIT
    const positionSide: "DEBIT" | "CREDIT" = isLiability
      ? increaseValue
        ? "CREDIT"
        : "DEBIT"
      : increaseValue
        ? "DEBIT"
        : "CREDIT";

    journalDraftLines.push({
      accountCode: pos.accountCode,
      side: positionSide,
      txCurrency: ccy,
      txDebit: "0",
      txCredit: "0",
      fxRate: closingRate,
      idrDebit: positionSide === "DEBIT" ? absAssetOrLiabilityDelta : "0",
      idrCredit: positionSide === "CREDIT" ? absAssetOrLiabilityDelta : "0",
      memo: `Period-end FX revaluation (${pos.positionId}) @ ${closingRate}`,
    });

    const absFx = absDecimal(gainLossIdr);
    if (effectType === "GAIN") {
      journalDraftLines.push({
        accountCode: DEFAULT_COA_CODES.UNREALIZED_FX_GAIN,
        side: "CREDIT",
        txCurrency: "IDR",
        txDebit: "0",
        txCredit: absFx,
        fxRate: "1",
        idrDebit: "0",
        idrCredit: absFx,
        memo: `Unrealized FX Gain (${pos.positionId})`,
      });
    } else {
      journalDraftLines.push({
        accountCode: DEFAULT_COA_CODES.UNREALIZED_FX_LOSS,
        side: "DEBIT",
        txCurrency: "IDR",
        txDebit: absFx,
        txCredit: "0",
        fxRate: "1",
        idrDebit: absFx,
        idrCredit: "0",
        memo: `Unrealized FX Loss (${pos.positionId})`,
      });
    }
  }

  return {
    revaluationDate: params.revaluationDate,
    ratesUsed: { USD: usdRate, SAR: sarRate },
    positions: revalLines,
    netUnrealizedGainLossIdr: roundForCurrency(netGainLossIdr, "IDR", mode),
    journal: journalDraftLines.length >= 2 ? assertBalancedJournalLines(journalDraftLines) : null,
  };
}

export function sumNativeAmounts(amounts: DecimalInput[], currency: SupportedCurrency, mode: RoundingMode = "HALF_UP"): string {
  return roundForCurrency(sumDecimals(amounts), currency, mode);
}

/**
 * Phase 5: Booking Recognition Journal Builders (AR / Revenue & COGS / AP)
 * Preserves native transaction currency + IDR functional equivalent at locked contract rate.
 */
export function buildBookingRecognitionJournals(params: {
  bookingReference: string;
  service: string;
  clientCurrency: SupportedCurrency;
  vendorCurrency: SupportedCurrency;
  sellAmount: DecimalInput;
  hppAmount: DecimalInput;
  clientContractRate: DecimalInput;
  vendorContractRate: DecimalInput;
  roundingMode?: RoundingMode;
}): {
  arJournal: BalancedJournalResult | null;
  apJournal: BalancedJournalResult | null;
  sellIdr: string;
  hppIdr: string;
} {
  const mode = params.roundingMode ?? "HALF_UP";
  const clientCurrency = normalizeSupportedCurrency(params.clientCurrency, "clientCurrency");
  const vendorCurrency = normalizeSupportedCurrency(params.vendorCurrency, "vendorCurrency");
  const clientRate = assertPositiveRateForCurrency(clientCurrency, params.clientContractRate, "clientContractRate");
  const vendorRate = assertPositiveRateForCurrency(vendorCurrency, params.vendorContractRate, "vendorContractRate");

  const sellAmt = roundForCurrency(params.sellAmount, clientCurrency, mode);
  const hppAmt = roundForCurrency(params.hppAmount, vendorCurrency, mode);
  const sellIdr = convertCurrencyToIdr(sellAmt, clientCurrency, clientRate, mode);
  const hppIdr = convertCurrencyToIdr(hppAmt, vendorCurrency, vendorRate, mode);

  let arJournal: BalancedJournalResult | null = null;
  if (compareDecimals(sellAmt, "0") > 0 && compareDecimals(sellIdr, "0") > 0) {
    arJournal = assertBalancedJournalLines([
      {
        accountCode: DEFAULT_COA_CODES.AR_CLIENT,
        side: "DEBIT",
        txCurrency: clientCurrency,
        txDebit: sellAmt,
        txCredit: "0",
        fxRate: clientRate,
        idrDebit: sellIdr,
        idrCredit: "0",
        memo: `Recognize AR - Client (${params.bookingReference})`,
      },
      {
        accountCode: DEFAULT_COA_CODES.REVENUE,
        side: "CREDIT",
        txCurrency: clientCurrency,
        txDebit: "0",
        txCredit: sellAmt,
        fxRate: clientRate,
        idrDebit: "0",
        idrCredit: sellIdr,
        memo: `Recognize Revenue ${params.service} (${params.bookingReference})`,
      },
    ]);
  }

  let apJournal: BalancedJournalResult | null = null;
  if (compareDecimals(hppAmt, "0") > 0 && compareDecimals(hppIdr, "0") > 0) {
    const cogsCode = resolveCogsAccountCodeForService(params.service);
    apJournal = assertBalancedJournalLines([
      {
        accountCode: cogsCode,
        side: "DEBIT",
        txCurrency: vendorCurrency,
        txDebit: hppAmt,
        txCredit: "0",
        fxRate: vendorRate,
        idrDebit: hppIdr,
        idrCredit: "0",
        memo: `Recognize COGS / HPP ${params.service} (${params.bookingReference})`,
      },
      {
        accountCode: DEFAULT_COA_CODES.AP_VENDOR,
        side: "CREDIT",
        txCurrency: vendorCurrency,
        txDebit: "0",
        txCredit: hppAmt,
        fxRate: vendorRate,
        idrDebit: "0",
        idrCredit: hppIdr,
        memo: `Recognize AP - Vendor (${params.bookingReference})`,
      },
    ]);
  }

  return { arJournal, apJournal, sellIdr, hppIdr };
}

/**
 * Phase 5: Clears Remittance Clearing (1130) against AP - Vendor (2110) upon confirmed delivery
 * and records Realized FX Gain/Loss between contract rate and remittance exchange rate.
 */
export function buildRemittanceClearingDeliveryJournal(params: {
  bookingReference: string;
  vendorCurrency: SupportedCurrency;
  clearingCurrency: SupportedCurrency;
  vendorContractRate: DecimalInput;
  clearingRateToIdr: DecimalInput;
  clearingAmount: DecimalInput;
  apSettledOriginalAmount?: DecimalInput;
  roundingMode?: RoundingMode;
}): {
  apSettledOriginalAmount: string;
  apSettledIdrAtContractRate: string;
  clearingAmountIdr: string;
  realizedFxGainLossIdr: string;
  realizedFxType: "GAIN" | "LOSS" | "NONE";
  journal: BalancedJournalResult;
} {
  const mode = params.roundingMode ?? "HALF_UP";
  const vendorCurrency = normalizeSupportedCurrency(params.vendorCurrency, "vendorCurrency");
  const clearingCurrency = normalizeSupportedCurrency(params.clearingCurrency, "clearingCurrency");
  const vendorRate = assertPositiveRateForCurrency(vendorCurrency, params.vendorContractRate, "vendorContractRate");
  const clearingRate = assertPositiveRateForCurrency(clearingCurrency, params.clearingRateToIdr, "clearingRateToIdr");

  assertPositiveAmount(params.clearingAmount, "clearingAmount");
  const clearingAmount = roundForCurrency(params.clearingAmount, clearingCurrency, mode);
  const clearingAmountIdr = convertCurrencyToIdr(clearingAmount, clearingCurrency, clearingRate, mode);

  const apSettledOriginalAmount =
    clearingCurrency === vendorCurrency
      ? clearingAmount
      : params.apSettledOriginalAmount !== undefined
        ? roundForCurrency(params.apSettledOriginalAmount, vendorCurrency, mode)
        : vendorCurrency === "IDR"
          ? clearingAmountIdr
          : divAndRound(clearingAmountIdr, vendorRate, CURRENCY_RULES[vendorCurrency].accountingDecimals, mode);

  const apSettledIdrAtContractRate = convertCurrencyToIdr(apSettledOriginalAmount, vendorCurrency, vendorRate, mode);
  const realizedFxGainLossIdr = roundDecimal(
    subDecimals(apSettledIdrAtContractRate, clearingAmountIdr),
    CURRENCY_RULES.IDR.accountingDecimals,
    mode
  );
  const cmp = compareDecimals(realizedFxGainLossIdr, "0");
  const realizedFxType: "GAIN" | "LOSS" | "NONE" = cmp > 0 ? "GAIN" : cmp < 0 ? "LOSS" : "NONE";

  const lines: Omit<DoubleEntryLine, "lineNo">[] = [
    {
      accountCode: DEFAULT_COA_CODES.AP_VENDOR,
      side: "DEBIT",
      txCurrency: vendorCurrency,
      txDebit: apSettledOriginalAmount,
      txCredit: "0",
      fxRate: vendorRate,
      idrDebit: apSettledIdrAtContractRate,
      idrCredit: "0",
      memo: `Clear AP - Vendor on Remittance Delivery (${params.bookingReference})`,
    },
    {
      accountCode: DEFAULT_COA_CODES.REMITTANCE_CLEARING,
      side: "CREDIT",
      txCurrency: clearingCurrency,
      txDebit: "0",
      txCredit: clearingAmount,
      fxRate: clearingRate,
      idrDebit: "0",
      idrCredit: clearingAmountIdr,
      memo: `Release Remittance Clearing 1130 (${params.bookingReference})`,
    },
  ];

  if (realizedFxType === "GAIN") {
    lines.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_GAIN,
      side: "CREDIT",
      txCurrency: "IDR",
      txDebit: "0",
      txCredit: realizedFxGainLossIdr,
      fxRate: "1",
      idrDebit: "0",
      idrCredit: realizedFxGainLossIdr,
      memo: `Realized FX Gain on Remittance delivery (${params.bookingReference})`,
    });
  } else if (realizedFxType === "LOSS") {
    const lossAbs = absDecimal(realizedFxGainLossIdr);
    lines.push({
      accountCode: DEFAULT_COA_CODES.REALIZED_FX_LOSS,
      side: "DEBIT",
      txCurrency: "IDR",
      txDebit: lossAbs,
      txCredit: "0",
      fxRate: "1",
      idrDebit: lossAbs,
      idrCredit: "0",
      memo: `Realized FX Loss on Remittance delivery (${params.bookingReference})`,
    });
  }

  return {
    apSettledOriginalAmount,
    apSettledIdrAtContractRate,
    clearingAmountIdr,
    realizedFxGainLossIdr,
    realizedFxType,
    journal: assertBalancedJournalLines(lines),
  };
}
