import {
  computeBookingSideProgress,
  computePaymentAdminFeeBaseIdr,
  convertPaymentToOriginCurrency,
  extractPaymentAdminFeeNote,
  extractPaymentTenorFromBooking,
  extractBookingHcnResv,
  extractLaB2bLink,
  getDefaultManualRate,
  isAdminFeeLinkedToBookingRef,
  isAgentAdminFeeChargePayment,
  isBookingCancelled,
  isBookingRevenueIncludedInLaB2b,
  isPaymentPendingVendorDelivery,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
  resolveBookingOriginRate,
  resolvePaymentDestinationLabel,
  resolvePaymentSourceLabel,
  sanitizeExternalText,
  stripInternalSystemTags,
  stripServiceCompositionAndPrice,
  type DocumentAudience,
} from "@/lib/calc";

export type BookingLike = {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  vendorId: number | null;
  currency: string;
  clientCurrency: string;
  vendorCurrency: string;
  sell: string;
  hpp: string;
  serviceDetails: string | null;
  invoiceDate: string;
  status: string;
};

export type PartyLike = {
  id: number;
  name: string;
  kind: string;
  code: string;
  status: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  website: string | null;
  taxNumber: string | null;
  picName: string | null;
  picRole: string | null;
  picPhone: string | null;
  picEmail: string | null;
  billingAddress: string | null;
  paymentTerms: number;
  preferredCurrency: string;
  bankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
};

export type PaymentLike = {
  id: number;
  number: string;
  direction: string;
  transactionDate: string;
  partyId: number;
  bookingId: number | null;
  description: string;
  currency: string;
  amount: string;
  actualRate: string;
  baseAmount: string;
  originCurrency?: string | null;
  originRate?: string | null;
  originAmount?: string | null;
  method: string;
  accountId: number;
  adminFee?: string | number | null;
  adminFeeCurrency?: string | null;
  adminFeeRate?: string | number | null;
  adminFeeBaseAmount?: string | number | null;
  adminFeeAllocationAccountId?: number | null;
  sourceAccountId?: number | null;
  sourceAccountName?: string | null;
  destinationAccountId?: number | null;
  destinationAccountName?: string | null;
  termin: number | null;
  approvalStatus: string;
  notes: string | null;
  attachmentName: string | null;
  grossAmount?: string | number | null;
  feeAmount?: string | number | null;
  netAmount?: string | number | null;
  feeBearer?: string | null;
  vendorSettlementModel?: string | null;
  journalEntryId?: number | null;
  bankOutflowAmount?: string | number | null;
  bankOutflowBaseIdr?: string | number | null;
};

export type FeeLedgerSummaryLike = {
  id: number;
  feeNumber: string;
  sourcePaymentId?: number | null;
  bookingId?: number | null;
  feeBearer: string;
  feeCategory?: string | null;
  currency: string;
  amount: string | number;
  fxRate: string | number;
  idrAmount: string | number;
  allocationAccountId?: number | null;
  evidenceRef: string;
  journalEntryId?: number | null;
  status: string;
};

export type JournalEntrySummaryLike = {
  id: number;
  journalNumber: string;
  entryDate?: string;
  sourceType?: string;
  sourceId?: number | null;
  status?: string;
};

export type AccountLike = {
  id: number;
  code?: string;
  name: string;
  type?: string;
  currency?: string;
  openingBalance?: string;
  balance?: string | number;
  accountNumber?: string | null;
  bankName?: string | null;
};

export type StatementType = "Client" | "Vendor" | "Internal";

export type LedgerReportKind = StatementType | "Profit & Loss";

export interface SignatoryUserLike {
  displayName?: string | null;
  email?: string | null;
  role?: string | null;
}

export interface CompanySignatoryLike {
  companyName?: string | null;
  signerName?: string | null;
  signerRole?: string | null;
  signatureData?: string | null;
  stampData?: string | null;
}

export interface LedgerSignatories {
  receivedByName: string;
  receivedByRole: string;
  issuedByName: string;
  issuedByRole: string;
  approvedByName: string;
  approvedByRole: string;
  showSignature: boolean;
  showStamp: boolean;
}

export function mapUserRoleLabel(role?: string | null): string {
  const key = String(role || "").trim().toLowerCase();
  if (key === "admin") return "Admin / Finance Manager";
  if (key === "finance") return "Staff Keuangan";
  if (key === "staff") return "Staff Operasional";
  if (key === "viewer") return "Auditor / Viewer";
  return "Staff Keuangan & Operasional";
}

export function resolveDefaultLedgerSignatories(input: {
  tab: LedgerReportKind;
  party?: Pick<PartyLike, "name" | "picName" | "picRole" | "kind"> | null;
  companyProfile?: CompanySignatoryLike | null;
  currentUser?: SignatoryUserLike | null;
}): LedgerSignatories {
  const { tab, party, companyProfile, currentUser } = input;
  const isVendor = tab === "Vendor";
  const isInternalOrPnl = tab === "Internal" || tab === "Profit & Loss";

  const receivedByName = party
    ? (party.picName?.trim() || party.name?.trim() || (isVendor ? "Vendor / Partner" : "Agent / Customer"))
    : isInternalOrPnl
      ? "Management / Internal Audit"
      : isVendor
        ? "All Vendors / Partner"
        : "All Agents / Customers";

  const receivedByRole = party
    ? (party.picRole?.trim() || (isVendor ? "Vendor / Partner" : "Agent / Customer"))
    : isInternalOrPnl
      ? "Internal Review"
      : isVendor
        ? "Vendor / Partner"
        : "Agent / Customer";

  const emailLocal = currentUser?.email?.split("@")[0]?.trim() || "";
  const issuedByName = currentUser?.displayName?.trim() || emailLocal || "Staff Keuangan & Operasional";
  const issuedByRole = mapUserRoleLabel(currentUser?.role);

  const approvedByName = companyProfile?.signerName?.trim() || "Direksi";
  const approvedByRole = companyProfile?.signerRole?.trim() || "Director / Authorized Signer";

  return {
    receivedByName,
    receivedByRole,
    issuedByName,
    issuedByRole,
    approvedByName,
    approvedByRole,
    showSignature: true,
    showStamp: true,
  };
}

export interface StatementFilterState {
  tab: StatementType;
  partyId: string;
  serviceKey: string;
  bookingId: string;
  paymentStatus: "ALL" | "PAID" | "PARTIAL" | "UNPAID";
  datePreset: "ALL" | "TODAY" | "THIS_WEEK" | "THIS_MONTH" | "LAST_MONTH" | "CUSTOM";
  dateFrom: string;
  dateTo: string;
  transactionKind: "ALL" | "BOOKING_ONLY" | "PAYMENT_ONLY";
  showRunningBalance?: boolean;
  showTenorInfo?: boolean;
  includeCancelled?: boolean;
}

export interface CurrencyBreakdownItem {
  currency: string;
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
  totalDebitIdr: number;
  totalCreditIdr: number;
  netBalanceIdr: number;
  bookingCount: number;
  paymentCount: number;
}

export interface CashFlowCurrencyBreakdownItem {
  currency: string;
  cashIn: number;
  cashOut: number;
  netCash: number;
  cashInIdr: number;
  cashOutIdr: number;
  netCashIdr: number;
  transactionCount: number;
}

export interface InternalCurrencyBreakdownItem {
  currency: string;
  sell: number;
  hpp: number;
  cashIn: number;
  cashOut: number;
  receivable: number;
  payable: number;
  grossProfit: number;
  sellIdr: number;
  hppIdr: number;
  cashInIdr: number;
  cashOutIdr: number;
}

export interface StatementLedgerRow {
  id: string;
  date: string;
  type: "BOOKING" | "PAYMENT";
  direction: "in" | "out";
  bookingId: number | null;
  bookingRef: string;
  hcnResvNumber?: string;
  documentNumber: string;
  service: string;
  description: string;
  partyId: number | null;
  partyName: string;
  currency: string;
  debitAmount: number;
  creditAmount: number;
  runningBalance: number;
  originTotalBill?: number;
  originRemainingAfter?: number;
  bookingClientCurrency?: string;
  bookingVendorCurrency?: string;
  actualRate?: number;
  baseAmountIdr?: number;
  originalPaymentAmount?: number;
  originalPaymentCurrency?: string;
  originRate?: number;
  percentageOfBill?: number;
  termin?: number | null;
  milestoneName?: string;
  manualExchangeRate?: number;
  tenorCount?: number;
  method?: string;
  accountName?: string;
  sourceAccountName?: string;
  destinationAccountName?: string;
  adminFee?: number;
  adminFeeCurrency?: string;
  adminFeeBaseIdr?: number;
  adminFeeNote?: string;
  adminFeeAllocationAccountName?: string;
  grossAmount?: number;
  netAmount?: number;
  feeBearer?: string;
  vendorSettlementModel?: string | null;
  evidenceRef?: string;
  journalNumber?: string;
  coaClassification?: string;
  transferRef?: string;
  status?: string;
}

export interface StatementSummary {
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
  totalDebitIdr: number;
  totalCreditIdr: number;
  netBalanceIdr: number;
  totalAdminFeeIdr?: number;
  adminFeeCount?: number;
  bookingCount: number;
  paymentCount: number;
  primaryCurrency: string;
  hasMixedCurrencies?: boolean;
  currenciesPresent?: string[];
  totalsByCurrency?: CurrencyBreakdownItem[];
  cashFlowByCurrency?: CashFlowCurrencyBreakdownItem[];
  internalTotalsByCurrency?: InternalCurrencyBreakdownItem[];
  internalTotalSell?: number;
  internalTotalHpp?: number;
  internalGrossProfit?: number;
  internalTotalSellIdr?: number;
  internalTotalHppIdr?: number;
  internalGrossProfitIdr?: number;
  internalCashIn?: number;
  internalCashOut?: number;
  internalNetCash?: number;
  internalCashInIdr?: number;
  internalCashOutIdr?: number;
  internalNetCashIdr?: number;
}

const num = (v: number | string | null | undefined) => Number(v || 0);
const sellCur = (b: BookingLike) => b.clientCurrency || b.currency || "SAR";
const costCur = (b: BookingLike) => b.vendorCurrency || b.currency || "SAR";
const currencySortOrder = (cur: string) =>
  cur === "SAR" ? 0 : cur === "USD" ? 1 : cur === "IDR" ? 2 : 3;
const sortCurrencyList = <T extends { currency: string }>(items: T[]): T[] =>
  items.slice().sort((a, b) => {
    const diff = currencySortOrder(a.currency) - currencySortOrder(b.currency);
    return diff !== 0 ? diff : a.currency.localeCompare(b.currency);
  });

const CONFIDENTIAL_DESC_CLAUSE_RE =
  /\b(?:hpp|harga\s*(?:pokok|beli|modal|dasar|netto|vendor|supplier)|modal|cost(?:\s*(?:price|rate|base|sheet|breakdown))?|buying\s*rate|vendor|supplier|mitra\s*vendor|pay\s*out|payout|remittance|adm\s*remittance|profit(?:\s*[\/&]\s*loss)?|loss|margin(?:\s*(?:kotor|bersih))?|markup|mark-up|laba(?:\s*(?:\/|\s|&)?\s*(?:rugi|kotor|bersih))?|rugi|p\s*&\s*l|pnl|gross\s*(?:profit|margin)|net\s*(?:profit|margin)|selisih\s*kurs|fx\s*(?:gain|loss)|coa\b|journal|jurnal|jrn-[a-z0-9-]+|pout-[a-z0-9-]+|cadm-[a-z0-9-]+|5910|5920|4310)\b/i;

const VENDOR_EXTRA_CONFIDENTIAL_RE = /\b(?:harga\s*jual|selling(?:\s*price)?)\b/i;

const CONFIDENTIAL_INLINE_PAREN_RE =
  /\(\s*(?:[^)]*\b(?:hpp|harga\s*(?:pokok|beli|modal)|modal|cost|vendor|supplier|remittance|profit|loss|margin|markup|mark-up|laba|rugi|p\s*&\s*l|pnl|pout-[a-z0-9-]+|jrn-[a-z0-9-]+|5910|5920|4310)\b[^)]*)\s*\)/gi;

const MAX_EXTERNAL_STATEMENT_DESC_LEN = 60;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function truncateShort(text: string, maxLen = MAX_EXTERNAL_STATEMENT_DESC_LEN): string {
  const clean = text.replace(/\s{2,}/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).replace(/[·,;\-–—\s]+$/g, "")}…`;
}

function isConfidentialStatementClause(text: string, audience: DocumentAudience): boolean {
  if (CONFIDENTIAL_DESC_CLAUSE_RE.test(text)) return true;
  if (audience === "VENDOR" && VENDOR_EXTRA_CONFIDENTIAL_RE.test(text)) return true;
  return false;
}

/**
 * Formats the "Layanan & Deskripsi Transaksi" text for payment statement documents & exports.
 * - INTERNAL: returns full raw description untouched.
 * - AGENT / VENDOR: removes confidential company info (HPP, cost, vendor/supplier, remittance,
 *   profit/loss, margin, laba/rugi, markup, COA, journal refs, and opposite-party names) and
 *   keeps the text concise.
 */
export function formatStatementDescription(
  row: {
    type: "BOOKING" | "PAYMENT";
    description?: string | null;
    service?: string | null;
    bookingRef?: string | null;
    termin?: number | null;
  },
  audience: DocumentAudience = "AGENT",
  opts?: {
    maxLength?: number;
    forbiddenNames?: string[];
  }
): string {
  const raw = String(row.description ?? "").trim();
  if (audience === "INTERNAL") return raw;

  const maxLen = opts?.maxLength ?? MAX_EXTERNAL_STATEMENT_DESC_LEN;
  const isBooking = row.type === "BOOKING";
  const wasCancelled = /\b(?:CANCELLED|DIBATALKAN)\b/i.test(raw);
  const isAdminCharge =
    !isBooking &&
    /(?:potongan|beban|biaya)\s*(?:biaya\s*)?(?:admin|administrasi)|admin\s*fee\s*charge/i.test(raw);

  const fallbackLabel = (): string => {
    if (isBooking) {
      const svc = String(row.service || "Layanan").trim();
      const ref = String(row.bookingRef || "").trim();
      return ref ? `Reservasi ${svc} (${ref})` : `Reservasi ${svc}`;
    }
    if (isAdminCharge) return "Biaya Administrasi";
    if (row.termin) return `Pembayaran Termin ${row.termin}`;
    return audience === "VENDOR" ? "Pembayaran Tagihan" : "Pembayaran Transaksi";
  };

  let cleaned = stripInternalSystemTags(raw)
    .replace(/\[CANCELLED[^\]]*\]/gi, "")
    .replace(/\r?\n+/g, " | ")
    .trim();

  for (const name of opts?.forbiddenNames || []) {
    const trimmedName = String(name || "").trim();
    if (trimmedName.length >= 3) {
      cleaned = cleaned.replace(new RegExp(escapeRegExp(trimmedName), "gi"), " ");
    }
  }

  cleaned = cleaned.replace(CONFIDENTIAL_INLINE_PAREN_RE, " ");

  if (isBooking) {
    cleaned = stripServiceCompositionAndPrice(cleaned);
  }

  const rawSegments = cleaned
    .split(/\s*(?:\||;|·)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  let result = "";
  for (const rawSeg of rawSegments) {
    if (isConfidentialStatementClause(rawSeg, audience)) continue;
    const sanSeg = sanitizeExternalText(rawSeg, audience)
      .replace(/^[·\-–—,:;\s]+|[·\-–—,:;\s]+$/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (!sanSeg) continue;
    if (isConfidentialStatementClause(sanSeg, audience)) continue;
    if (/^(?:rate|kurs|rp|idr|sar|usd)\s*[\d.,]+$/i.test(sanSeg)) continue;
    if (/\b(?:penyedia layanan|pihak pemesan)\b/i.test(sanSeg)) continue;
    if (sanSeg.replace(/[^A-Za-z0-9]/g, "").length < 2) continue;
    result = sanSeg;
    break;
  }

  if (!result) {
    result = fallbackLabel();
  }

  if (wasCancelled && !/\bdibatalkan\b/i.test(result)) {
    const suffix = " (Dibatalkan)";
    result = `${truncateShort(result, Math.max(12, maxLen - suffix.length))}${suffix}`;
  } else {
    result = truncateShort(result, maxLen);
  }

  if (isConfidentialStatementClause(result, audience)) {
    result = truncateShort(fallbackLabel(), maxLen);
  }

  return result;
}

/**
 * Sanitizes and shortens a payment milestone label for external statements;
 * returns empty string if it contains confidential information.
 */
export function sanitizeStatementMilestone(
  raw: string | null | undefined,
  audience: DocumentAudience = "AGENT",
  maxLen = 32
): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (audience === "INTERNAL") return s;
  const cleaned = stripInternalSystemTags(s)
    .replace(CONFIDENTIAL_INLINE_PAREN_RE, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned || isConfidentialStatementClause(cleaned, audience)) return "";
  const sanitized = sanitizeExternalText(cleaned, audience).trim();
  if (!sanitized || isConfidentialStatementClause(sanitized, audience)) return "";
  if (/\b(?:penyedia layanan|pihak pemesan)\b/i.test(sanitized)) return "";
  return truncateShort(sanitized, maxLen);
}

export function computeStatementData<
  TBooking extends BookingLike = BookingLike,
  TPayment extends PaymentLike = PaymentLike,
  TParty extends PartyLike = PartyLike,
  TAccount extends AccountLike = AccountLike,
>({
  bookings,
  payments,
  parties,
  accounts = [],
  feeLedger = [],
  journalEntries = [],
  filters,
}: {
  bookings: TBooking[];
  payments: TPayment[];
  parties: TParty[];
  accounts?: TAccount[];
  feeLedger?: FeeLedgerSummaryLike[];
  journalEntries?: JournalEntrySummaryLike[];
  filters: StatementFilterState;
}) {
  const isClient = filters.tab === "Client";
  const isVendor = filters.tab === "Vendor";
  const isInternal = filters.tab === "Internal";

  let effectiveDateFrom = filters.dateFrom;
  let effectiveDateTo = filters.dateTo;
  if (filters.datePreset !== "ALL" && filters.datePreset !== "CUSTOM") {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const todayIso = fmt(now);
    if (filters.datePreset === "TODAY") {
      effectiveDateFrom = todayIso;
      effectiveDateTo = todayIso;
    } else if (filters.datePreset === "THIS_WEEK") {
      const day = now.getDay();
      const diffToMon = (day === 0 ? -6 : 1) - day;
      const mon = new Date(now);
      mon.setDate(now.getDate() + diffToMon);
      const sun = new Date(mon);
      sun.setDate(mon.getDate() + 6);
      effectiveDateFrom = fmt(mon);
      effectiveDateTo = fmt(sun);
    } else if (filters.datePreset === "THIS_MONTH") {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      effectiveDateFrom = fmt(first);
      effectiveDateTo = fmt(last);
    } else if (filters.datePreset === "LAST_MONTH") {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      effectiveDateFrom = fmt(first);
      effectiveDateTo = fmt(last);
    }
  }

  const bookingById = new Map<number, TBooking>();
  for (const b of bookings) bookingById.set(b.id, b);
  const partyById = new Map<number, TParty>();
  for (const pt of parties) partyById.set(pt.id, pt);
  const accountById = new Map<number, TAccount>();
  for (const acc of accounts) accountById.set(acc.id, acc);
  const feeByPaymentId = new Map<number, FeeLedgerSummaryLike>();
  for (const fl of feeLedger) {
    if (fl.sourcePaymentId != null && fl.status === "POSTED") {
      feeByPaymentId.set(Number(fl.sourcePaymentId), fl);
    }
  }
  const journalById = new Map<number, JournalEntrySummaryLike>();
  for (const je of journalEntries) {
    journalById.set(je.id, je);
  }

  const paidByBookingDir = new Map<string, number>();
  const remainingByBookingDir = new Map<string, number>();
  const remainingAfterPaymentMap = new Map<string, number>();

  for (const b of bookings) {
    const bPays = payments.filter((p) => p.bookingId === b.id);
    for (const dir of ["in", "out"] as const) {
      const prog = computeBookingSideProgress(b, bPays, dir);
      paidByBookingDir.set(`${b.id}:${dir}`, prog.paidOriginal);
      remainingByBookingDir.set(`${b.id}:${dir}`, prog.remainingOriginal);

      const totalBill =
        isBookingCancelled(b) || (dir === "in" && isBookingRevenueIncludedInLaB2b(b))
          ? 0
          : Math.max(0, num(dir === "in" ? b.sell : b.hpp));
      const sortedItems = prog.items
        .slice()
        .sort((a, c) => {
          const da = String(a.payment.transactionDate || "");
          const dc = String(c.payment.transactionDate || "");
          if (da !== dc) return da.localeCompare(dc);
          const ta = Number(a.payment.termin || 0);
          const tc = Number(c.payment.termin || 0);
          if (ta !== tc) return ta - tc;
          return Number(a.payment.id || 0) - Number(c.payment.id || 0);
        });
      let cumPaid = 0;
      for (const item of sortedItems) {
        const sign = dir === "in" && isAgentAdminFeeChargePayment(item.payment) ? -1 : 1;
        cumPaid = Math.round((cumPaid + sign * item.conversion.convertedAmount) * 100) / 100;
        const rem = Math.max(0, Math.round((totalBill - cumPaid) * 100) / 100);
        if (item.payment.id != null) {
          remainingAfterPaymentMap.set(`${b.id}:${dir}:${item.payment.id}`, rem);
        }
      }
    }
  }

  const filteredBookings = bookings.filter((b) => {
    const isSingleAudit = filters.bookingId !== "all";
    if (!isSingleAudit && !filters.includeCancelled && isBookingCancelled(b)) {
      return false;
    }

    if (filters.partyId !== "all") {
      const targetPartyId = isClient ? b.clientId : isVendor ? b.vendorId : null;
      if (targetPartyId !== null && String(targetPartyId) !== String(filters.partyId)) {
        return false;
      }
      if (isInternal && String(b.clientId) !== String(filters.partyId) && String(b.vendorId) !== String(filters.partyId)) {
        return false;
      }
    }

    if (filters.bookingId !== "all" && String(b.id) !== String(filters.bookingId)) {
      return false;
    }

    if (filters.serviceKey !== "ALL" && (b.service || "").toLowerCase() !== filters.serviceKey.toLowerCase()) {
      return false;
    }

    if (filters.datePreset !== "ALL") {
      const bDate = b.invoiceDate;
      if (effectiveDateFrom && bDate < effectiveDateFrom) return false;
      if (effectiveDateTo && bDate > effectiveDateTo) return false;
    }

    if (filters.paymentStatus !== "ALL") {
      const targetDir = isVendor ? "out" : "in";
      const targetTotal = isBookingCancelled(b) ? 0 : isVendor ? num(b.hpp) : num(b.sell);
      const paidActual = paidByBookingDir.get(`${b.id}:${targetDir}`) || 0;

      if (filters.paymentStatus === "PAID" && (paidActual < targetTotal - 0.01 || targetTotal === 0)) return false;
      if (filters.paymentStatus === "PARTIAL" && (paidActual <= 0 || paidActual >= targetTotal - 0.01)) return false;
      if (filters.paymentStatus === "UNPAID" && paidActual > 0) return false;
    }

    return true;
  });

  const matchedBookingIds = new Set(filteredBookings.map((b) => b.id));

  const filteredPayments = payments.filter((p) => {
    if (isPaymentVoidedOrReversal(p)) return false;
    if (isRemittanceAdminFeePayment(p)) return false;

    const isDirectMatch = p.bookingId !== null && matchedBookingIds.has(p.bookingId);
    const isGeneralMatch =
      filters.bookingId === "all" &&
      filters.serviceKey === "ALL" &&
      filters.paymentStatus === "ALL" &&
      p.bookingId === null;

    if (!isDirectMatch && !isGeneralMatch) return false;

    const dir = (p.direction || "").toLowerCase();
    if (isClient && dir !== "in") return false;
    if (isVendor && dir !== "out") return false;
    if (isVendor && isPaymentPendingVendorDelivery(p)) return false;

    if (filters.partyId !== "all" && String(p.partyId) !== String(filters.partyId)) {
      return false;
    }

    if (filters.datePreset !== "ALL") {
      const pDate = p.transactionDate;
      if (effectiveDateFrom && pDate < effectiveDateFrom) return false;
      if (effectiveDateTo && pDate > effectiveDateTo) return false;
    }

    return true;
  });

  const entries: StatementLedgerRow[] = [];

  if (filters.transactionKind !== "PAYMENT_ONLY") {
    filteredBookings.forEach((b) => {
      const bTenor = extractPaymentTenorFromBooking(b);
      const cur = (isClient ? sellCur(b) : isVendor ? costCur(b) : sellCur(b)).toUpperCase();
      const cancelled = isBookingCancelled(b);
      const laLink = extractLaB2bLink(b);
      const revenueInParent = laLink.excludesRevenueFromTotals;
      const debitVal =
        cancelled
          ? 0
          : isVendor
          ? num(b.hpp)
          : revenueInParent
          ? 0
          : num(b.sell);
      const party = isVendor
        ? (b.vendorId != null ? partyById.get(b.vendorId)?.name : undefined) || "Vendor"
        : (b.clientId != null ? partyById.get(b.clientId)?.name : undefined) || "Client";

      const dirSide: "in" | "out" = isVendor ? "out" : "in";
      const bSidePays = payments.filter((p) => p.bookingId === b.id);
      const resolvedRate = cur === "IDR" ? 1 : resolveBookingOriginRate(b, dirSide, bSidePays);
      const remainingOrig =
        cancelled || (dirSide === "in" && revenueInParent)
          ? 0
          : (remainingByBookingDir.get(`${b.id}:${dirSide}`) ?? debitVal);

      const laTag =
        laLink.isPartOfLaB2b && laLink.parentReference
          ? ` [${revenueInParent ? "Termasuk di LA B2B" : "Tautan LA B2B"}: ${laLink.parentReference}]`
          : "";
      const rawBookingDesc = `${b.description || `Reservasi Layanan ${b.service} (${b.reference})`}${laTag}${cancelled ? " [CANCELLED — Tagihan Dinihilkan]" : ""}`;
      const oppositePartyName = isClient
        ? (b.vendorId != null ? partyById.get(b.vendorId)?.name : undefined)
        : (b.clientId != null ? partyById.get(b.clientId)?.name : undefined);
      const bookingAudience: DocumentAudience = isClient ? "AGENT" : isVendor ? "VENDOR" : "INTERNAL";

      entries.push({
        id: `bkg-${b.id}`,
        date: b.invoiceDate,
        type: "BOOKING",
        direction: isVendor ? "out" : "in",
        bookingId: b.id,
        bookingRef: b.reference,
        hcnResvNumber: extractBookingHcnResv(b) || undefined,
        documentNumber: `INV-${b.reference}`,
        service: b.service,
        description: isInternal
          ? rawBookingDesc
          : formatStatementDescription(
              { type: "BOOKING", description: rawBookingDesc, service: b.service, bookingRef: b.reference },
              bookingAudience,
              { forbiddenNames: oppositePartyName ? [oppositePartyName] : [] }
            ),
        partyId: isVendor ? b.vendorId : b.clientId,
        partyName: party,
        currency: cur,
        debitAmount: debitVal,
        creditAmount: 0,
        runningBalance: 0,
        originTotalBill: debitVal,
        originRemainingAfter: remainingOrig,
        bookingClientCurrency: sellCur(b).toUpperCase(),
        bookingVendorCurrency: costCur(b).toUpperCase(),
        manualExchangeRate: resolvedRate,
        tenorCount: bTenor?.tenorCount,
      });
    });
  }

  if (filters.transactionKind !== "BOOKING_ONLY") {
    filteredPayments.forEach((p) => {
      const b = p.bookingId !== null ? bookingById.get(p.bookingId) : undefined;
      const bTenor = b ? extractPaymentTenorFromBooking(b) : null;
      const bMilestone = bTenor?.milestones?.find((m) => String(m.termin) === String(p.termin));
      const acc = accountById.get(p.accountId);
      const party = partyById.get(p.partyId)?.name || "Pihak Transaksi";

      const isPayIn = (p.direction || "").toLowerCase() === "in";
      const isAgentAdmCharge = isPayIn && isAgentAdminFeeChargePayment(p);
      const inSign = isAgentAdmCharge ? -1 : 1;
      const sideDir: "in" | "out" = isPayIn ? "in" : "out";
      const targetOriginCur = b ? (isPayIn ? sellCur(b) : costCur(b)) : (p.currency || "IDR");
      const bSidePays = b ? payments.filter((x) => x.bookingId === b.id) : [];
      const fallbackRate = b ? resolveBookingOriginRate(b, sideDir, bSidePays) : undefined;
      const totalBill = b ? (isBookingCancelled(b) ? 0 : num(isPayIn ? b.sell : b.hpp)) : 0;
      const conversion = convertPaymentToOriginCurrency(p, targetOriginCur, fallbackRate, totalBill);
      const pCur = conversion.originCurrency;
      const linkedFee = feeByPaymentId.get(Number(p.id));
      const linkedJournal =
        (p.journalEntryId ? journalById.get(Number(p.journalEntryId)) : undefined) ||
        (linkedFee?.journalEntryId ? journalById.get(Number(linkedFee.journalEntryId)) : undefined);
      const rawFeeBearer = String(linkedFee?.feeBearer || p.feeBearer || "").toUpperCase();
      const rawAdminFeeVal = Math.max(0, num(p.feeAmount ?? p.adminFee));
      const resolvedBearer = rawFeeBearer || (rawAdminFeeVal > 0 ? "COMPANY" : "NONE");
      // Strict Vendor Statement Isolation: Vendor sees ONLY VENDOR-borne deductions; COMPANY/NONE fees show 0 deduction to Vendor
      const visibleVendorFee = resolvedBearer === "VENDOR" ? rawAdminFeeVal : 0;
      const adminFeeVal = isClient ? 0 : isVendor ? visibleVendorFee : rawAdminFeeVal;
      const adminFeeBase = isClient
        ? 0
        : isVendor
          ? (resolvedBearer === "VENDOR" ? (linkedFee ? num(linkedFee.idrAmount) : computePaymentAdminFeeBaseIdr(p)) : 0)
          : (linkedFee ? num(linkedFee.idrAmount) : computePaymentAdminFeeBaseIdr(p));
      const allocAcc =
        !isClient && (linkedFee?.allocationAccountId ?? p.adminFeeAllocationAccountId) != null
          ? accountById.get(Number(linkedFee?.allocationAccountId ?? p.adminFeeAllocationAccountId))
          : undefined;
      const grossOriginal = Math.max(0, num(p.grossAmount ?? p.amount));
      const netOriginal = isVendor
        ? (resolvedBearer === "VENDOR" && p.netAmount != null
            ? num(p.netAmount)
            : Math.max(0, Math.round((grossOriginal - visibleVendorFee) * 100) / 100))
        : (p.netAmount != null
            ? num(p.netAmount)
            : Math.max(0, Math.round((grossOriginal - rawAdminFeeVal) * 100) / 100));
      const remainingAfter = b
        ? remainingAfterPaymentMap.get(`${b.id}:${sideDir}:${p.id}`) ??
          remainingByBookingDir.get(`${b.id}:${sideDir}`)
        : undefined;

      const paymentAudience: DocumentAudience = isClient ? "AGENT" : isVendor ? "VENDOR" : "INTERNAL";
      const rawPaymentFallback = isInternal
        ? (isAgentAdmCharge ? "Potongan Biaya Admin Vendor / Remittance" : isPayIn ? "Penerimaan Pembayaran Klien" : "Pembayaran Vendor")
        : isClient
          ? (isAgentAdmCharge ? "Biaya Administrasi" : "Pembayaran Diterima")
          : "Pembayaran Tagihan";
      const rawPaymentDesc = p.description || rawPaymentFallback;
      const oppositePaymentParty = b
        ? (isClient
            ? (b.vendorId != null ? partyById.get(b.vendorId)?.name : undefined)
            : (b.clientId != null ? partyById.get(b.clientId)?.name : undefined))
        : undefined;

      entries.push({
        id: `pay-${p.id}`,
        date: p.transactionDate,
        type: "PAYMENT",
        direction: sideDir,
        bookingId: p.bookingId,
        bookingRef: b?.reference || "General",
        hcnResvNumber: b ? (extractBookingHcnResv(b) || undefined) : undefined,
        documentNumber: p.number,
        service: b?.service || "Pembayaran Kas",
        description: isInternal
          ? rawPaymentDesc
          : formatStatementDescription(
              { type: "PAYMENT", description: rawPaymentDesc, service: b?.service, bookingRef: b?.reference, termin: p.termin },
              paymentAudience,
              { forbiddenNames: oppositePaymentParty ? [oppositePaymentParty] : [] }
            ),
        partyId: p.partyId,
        partyName: party,
        currency: pCur,
        debitAmount: 0,
        creditAmount: Math.round(inSign * conversion.convertedAmount * 100) / 100,
        runningBalance: 0,
        originTotalBill: b ? totalBill : undefined,
        originRemainingAfter: remainingAfter,
        bookingClientCurrency: b ? sellCur(b).toUpperCase() : undefined,
        bookingVendorCurrency: b ? costCur(b).toUpperCase() : undefined,
        actualRate: conversion.transactionRate,
        baseAmountIdr: Math.round(inSign * conversion.baseIdr * 100) / 100,
        originalPaymentAmount: Math.round(inSign * conversion.paymentAmount * 100) / 100,
        originalPaymentCurrency: conversion.paymentCurrency,
        originRate: conversion.originRate,
        percentageOfBill: Math.round(inSign * conversion.percentageOfTotal * 10) / 10,
        termin: p.termin,
        milestoneName: isInternal ? bMilestone?.name : (sanitizeStatementMilestone(bMilestone?.name, paymentAudience) || undefined),
        accountName: acc?.name,
        method: p.method,
        sourceAccountName: resolvePaymentSourceLabel(p, accountById, partyById),
        destinationAccountName: resolvePaymentDestinationLabel(p, accountById, partyById),
        adminFee: adminFeeVal,
        adminFeeCurrency: String(linkedFee?.currency || p.adminFeeCurrency || p.currency || "IDR").toUpperCase(),
        adminFeeBaseIdr: adminFeeBase,
        adminFeeNote: isInternal ? extractPaymentAdminFeeNote(p.notes) : "",
        adminFeeAllocationAccountName: isInternal && allocAcc ? (allocAcc.code ? `${allocAcc.name} (${allocAcc.code})` : allocAcc.name) : undefined,
        grossAmount: grossOriginal,
        netAmount: netOriginal,
        feeBearer: isClient ? "NONE" : isVendor ? (resolvedBearer === "VENDOR" ? "VENDOR" : "NONE") : resolvedBearer,
        vendorSettlementModel: isClient ? null : (p.vendorSettlementModel ?? null),
        evidenceRef: isClient ? undefined : isVendor ? (resolvedBearer === "VENDOR" ? (linkedFee?.evidenceRef || p.number) : p.number) : (linkedFee?.evidenceRef || p.number),
        journalNumber: isInternal ? linkedJournal?.journalNumber : undefined,
        coaClassification: isInternal && allocAcc ? `${allocAcc.code ? `${allocAcc.code} · ` : ""}${allocAcc.name}` : undefined,
        transferRef: isClient ? undefined : isVendor ? (resolvedBearer === "VENDOR" ? (linkedFee?.evidenceRef || p.number) : p.number) : (linkedFee?.evidenceRef || p.number),
        status: p.approvalStatus,
      });
    });
  }

  entries.sort((a, b) => {
    const cmp = (a.date || "").localeCompare(b.date || "");
    if (cmp !== 0) return cmp;
    if (a.type === "BOOKING" && b.type === "PAYMENT") return -1;
    if (a.type === "PAYMENT" && b.type === "BOOKING") return 1;
    return 0;
  });

  const currencySet = new Set<string>();
  entries.forEach((row) => {
    if (row.currency) currencySet.add(row.currency.toUpperCase());
  });
  const currenciesPresent = Array.from(currencySet).sort((a, b) => {
    const diff = currencySortOrder(a) - currencySortOrder(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
  const hasMixedCurrencies = currenciesPresent.length > 1;

  const runningByCurrency = new Map<string, number>();
  const totalsByCurrencyMap = new Map<string, CurrencyBreakdownItem>();
  let totalDebit = 0;
  let totalCredit = 0;
  let totalDebitIdr = 0;
  let totalCreditIdr = 0;

  entries.forEach((row) => {
    const rowCur = (row.currency || "IDR").toUpperCase();
    const rate = row.actualRate || row.manualExchangeRate || (rowCur === "IDR" ? 1 : getDefaultManualRate(rowCur));
    const debitIdr = row.debitAmount !== 0 ? row.debitAmount * rate : 0;
    const creditIdr = row.creditAmount !== 0 ? (row.baseAmountIdr !== undefined ? row.baseAmountIdr : row.creditAmount * rate) : 0;

    totalDebitIdr += debitIdr;
    totalCreditIdr += creditIdr;

    if (!hasMixedCurrencies) {
      totalDebit += row.debitAmount;
      totalCredit += row.creditAmount;
    }
    const nextCurBal = (runningByCurrency.get(rowCur) || 0) + row.debitAmount - row.creditAmount;
    runningByCurrency.set(rowCur, nextCurBal);
    row.runningBalance = nextCurBal;

    const bucket = totalsByCurrencyMap.get(rowCur) || {
      currency: rowCur,
      totalDebit: 0,
      totalCredit: 0,
      netBalance: 0,
      totalDebitIdr: 0,
      totalCreditIdr: 0,
      netBalanceIdr: 0,
      bookingCount: 0,
      paymentCount: 0,
    };
    bucket.totalDebit = Math.round((bucket.totalDebit + row.debitAmount) * 100) / 100;
    bucket.totalCredit = Math.round((bucket.totalCredit + row.creditAmount) * 100) / 100;
    bucket.totalDebitIdr = Math.round((bucket.totalDebitIdr + debitIdr) * 100) / 100;
    bucket.totalCreditIdr = Math.round((bucket.totalCreditIdr + creditIdr) * 100) / 100;
    bucket.netBalance = Math.round((bucket.totalDebit - bucket.totalCredit) * 100) / 100;
    bucket.netBalanceIdr = Math.round((bucket.totalDebitIdr - bucket.totalCreditIdr) * 100) / 100;
    if (row.type === "BOOKING") bucket.bookingCount += 1;
    else bucket.paymentCount += 1;
    totalsByCurrencyMap.set(rowCur, bucket);
  });

  const cashFlowByCurrencyMap = new Map<string, CashFlowCurrencyBreakdownItem>();
  filteredPayments.forEach((p) => {
    if (isAgentAdminFeeChargePayment(p)) return;
    const payCur = String(p.currency || "IDR").toUpperCase();
    const dir = (p.direction || "").toLowerCase() === "out" ? "out" : "in";
    const b = p.bookingId !== null ? bookingById.get(p.bookingId) : undefined;
    const bPays = b ? payments.filter((x) => x.bookingId === b.id) : [];
    const origCur = b ? (dir === "in" ? sellCur(b) : costCur(b)) : payCur;
    const conv = convertPaymentToOriginCurrency(
      p,
      origCur,
      b ? resolveBookingOriginRate(b, dir, bPays) : undefined
    );
    const bucket = cashFlowByCurrencyMap.get(payCur) || {
      currency: payCur,
      cashIn: 0,
      cashOut: 0,
      netCash: 0,
      cashInIdr: 0,
      cashOutIdr: 0,
      netCashIdr: 0,
      transactionCount: 0,
    };
    if (dir === "in") {
      bucket.cashIn = Math.round((bucket.cashIn + conv.paymentAmount) * 100) / 100;
      bucket.cashInIdr = Math.round((bucket.cashInIdr + conv.baseIdr) * 100) / 100;
    } else {
      bucket.cashOut = Math.round((bucket.cashOut + conv.paymentAmount) * 100) / 100;
      bucket.cashOutIdr = Math.round((bucket.cashOutIdr + conv.baseIdr) * 100) / 100;
    }
    bucket.netCash = Math.round((bucket.cashIn - bucket.cashOut) * 100) / 100;
    bucket.netCashIdr = Math.round((bucket.cashInIdr - bucket.cashOutIdr) * 100) / 100;
    bucket.transactionCount += 1;
    cashFlowByCurrencyMap.set(payCur, bucket);
  });

  const netBalanceIdr = totalDebitIdr - totalCreditIdr;
  if (hasMixedCurrencies) {
    totalDebit = totalDebitIdr;
    totalCredit = totalCreditIdr;
  }
  const netBalance = hasMixedCurrencies ? netBalanceIdr : totalDebit - totalCredit;

  let internalTotalSell = 0;
  let internalTotalHpp = 0;
  let internalTotalSellIdr = 0;
  let internalTotalHppIdr = 0;
  let internalCashIn = 0;
  let internalCashOut = 0;
  let internalCashInIdr = 0;
  let internalCashOutIdr = 0;

  const internalCurrencies = new Set<string>();
  filteredBookings.forEach((b) => {
    internalCurrencies.add(sellCur(b).toUpperCase());
    internalCurrencies.add(costCur(b).toUpperCase());
  });
  const internalMixed = internalCurrencies.size > 1;
  const internalCurMap = new Map<string, InternalCurrencyBreakdownItem>();
  const ensureInternalBucket = (cur: string): InternalCurrencyBreakdownItem => {
    const existing = internalCurMap.get(cur);
    if (existing) return existing;
    const created: InternalCurrencyBreakdownItem = {
      currency: cur,
      sell: 0,
      hpp: 0,
      cashIn: 0,
      cashOut: 0,
      receivable: 0,
      payable: 0,
      grossProfit: 0,
      sellIdr: 0,
      hppIdr: 0,
      cashInIdr: 0,
      cashOutIdr: 0,
    };
    internalCurMap.set(cur, created);
    return created;
  };

  if (isInternal) {
    filteredBookings.forEach((b) => {
      if (isBookingCancelled(b)) return;
      const bPays = payments.filter((p) => p.bookingId === b.id);
      const sCur = sellCur(b).toUpperCase();
      const cCur = costCur(b).toUpperCase();
      const sRate = sCur === "IDR" ? 1 : resolveBookingOriginRate(b, "in", bPays);
      const cRate = cCur === "IDR" ? 1 : resolveBookingOriginRate(b, "out", bPays);
      const revenueInParent = isBookingRevenueIncludedInLaB2b(b);
      const sVal = revenueInParent ? 0 : num(b.sell);
      const cVal = num(b.hpp);
      const sIdr = sVal * sRate;
      const cIdr = cVal * cRate;

      internalTotalSell += sVal;
      internalTotalHpp += cVal;
      internalTotalSellIdr += sIdr;
      internalTotalHppIdr += cIdr;

      if (!revenueInParent) {
        const sBucket = ensureInternalBucket(sCur);
        sBucket.sell = Math.round((sBucket.sell + sVal) * 100) / 100;
        sBucket.sellIdr = Math.round((sBucket.sellIdr + sIdr) * 100) / 100;
        sBucket.receivable = Math.round(
          (sBucket.receivable + (remainingByBookingDir.get(`${b.id}:in`) ?? sVal)) * 100
        ) / 100;
        sBucket.grossProfit = Math.round((sBucket.sell - sBucket.hpp) * 100) / 100;
      }

      const cBucket = ensureInternalBucket(cCur);
      cBucket.hpp = Math.round((cBucket.hpp + cVal) * 100) / 100;
      cBucket.hppIdr = Math.round((cBucket.hppIdr + cIdr) * 100) / 100;
      cBucket.payable = Math.round(
        (cBucket.payable + (remainingByBookingDir.get(`${b.id}:out`) ?? cVal)) * 100
      ) / 100;
      cBucket.grossProfit = Math.round((cBucket.sell - cBucket.hpp) * 100) / 100;
    });

    payments
      .filter((p) => p.bookingId !== null && matchedBookingIds.has(p.bookingId) && !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p) && !isAgentAdminFeeChargePayment(p))
      .forEach((p) => {
        const dir = (p.direction || "").toLowerCase() === "out" ? "out" : "in";
        const b = p.bookingId !== null ? bookingById.get(p.bookingId) : undefined;
        const bPays = b ? payments.filter((x) => x.bookingId === b.id) : [];
        const origCur = (b ? (dir === "in" ? sellCur(b) : costCur(b)) : (p.currency || "IDR")).toUpperCase();
        const conv = convertPaymentToOriginCurrency(
          p,
          origCur,
          b ? resolveBookingOriginRate(b, dir, bPays) : undefined
        );
        const bucket = ensureInternalBucket(origCur);
        if (dir === "in") {
          internalCashIn += conv.convertedAmount;
          internalCashInIdr += conv.baseIdr;
          bucket.cashIn = Math.round((bucket.cashIn + conv.convertedAmount) * 100) / 100;
          bucket.cashInIdr = Math.round((bucket.cashInIdr + conv.baseIdr) * 100) / 100;
        } else {
          internalCashOut += conv.convertedAmount;
          internalCashOutIdr += conv.baseIdr;
          bucket.cashOut = Math.round((bucket.cashOut + conv.convertedAmount) * 100) / 100;
          bucket.cashOutIdr = Math.round((bucket.cashOutIdr + conv.baseIdr) * 100) / 100;
        }
      });
  }

  const primaryCurrency = hasMixedCurrencies
    ? "IDR"
    : filteredBookings.length > 0
    ? isClient
      ? sellCur(filteredBookings[0])
      : isVendor
      ? costCur(filteredBookings[0])
      : sellCur(filteredBookings[0])
    : currenciesPresent[0] || "IDR";

  const effectiveInternalSell = internalMixed ? internalTotalSellIdr : internalTotalSell;
  const effectiveInternalHpp = internalMixed ? internalTotalHppIdr : internalTotalHpp;
  const effectiveInternalCashIn = internalMixed ? internalCashInIdr : internalCashIn;
  const effectiveInternalCashOut = internalMixed ? internalCashOutIdr : internalCashOut;

  const getResolvedPaymentFeeIdr = (p: TPayment): { feeIdr: number; bearer: string } => {
    const linkedFee = feeByPaymentId.get(Number(p.id));
    const rawBearer = String(linkedFee?.feeBearer || p.feeBearer || "").toUpperCase();
    const rawAdminFeeVal = Math.max(0, num(p.feeAmount ?? p.adminFee));
    const resolvedBearer = rawBearer || (rawAdminFeeVal > 0 ? "COMPANY" : "NONE");
    const feeIdr = linkedFee ? num(linkedFee.idrAmount) : computePaymentAdminFeeBaseIdr(p);
    return { feeIdr, bearer: resolvedBearer };
  };
  let inlineAdminFeeIdr = 0;
  let inlineAdminFeeCount = 0;
  if (!isClient) {
    for (const p of filteredPayments) {
      if ((p.direction || "").toLowerCase() !== "out") continue;
      const { feeIdr, bearer } = getResolvedPaymentFeeIdr(p);
      if (isVendor && bearer !== "VENDOR") continue;
      if (feeIdr > 0) {
        inlineAdminFeeIdr += feeIdr;
        inlineAdminFeeCount += 1;
      }
    }
  }
  const matchedSlipAdminPayments = !isClient
    ? payments.filter((p) => {
        if (isPaymentVoidedOrReversal(p) || !isRemittanceAdminFeePayment(p)) return false;
        if (isVendor) {
          const linkedFee = feeByPaymentId.get(Number(p.id));
          const slipBearer = String(linkedFee?.feeBearer || p.feeBearer || "COMPANY").toUpperCase();
          if (slipBearer !== "VENDOR") return false;
        }
        if (filters.datePreset !== "ALL") {
          const pDate = p.transactionDate;
          if (effectiveDateFrom && pDate < effectiveDateFrom) return false;
          if (effectiveDateTo && pDate > effectiveDateTo) return false;
        }
        const linkedToMatchedBooking = filteredBookings.some((b) =>
          isAdminFeeLinkedToBookingRef(p, b.reference)
        );
        if (linkedToMatchedBooking) return true;
        if (
          filters.bookingId === "all" &&
          filters.serviceKey === "ALL" &&
          filters.paymentStatus === "ALL" &&
          (filters.partyId === "all" || String(p.partyId) === String(filters.partyId))
        ) {
          return true;
        }
        return false;
      })
    : [];
  const totalAdminFeeIdr =
    inlineAdminFeeIdr + matchedSlipAdminPayments.reduce((s, p) => s + Math.max(0, num(p.baseAmount)), 0);
  const adminFeeCount = inlineAdminFeeCount + matchedSlipAdminPayments.length;

  const totalsByCurrency = sortCurrencyList(Array.from(totalsByCurrencyMap.values()));
  const cashFlowByCurrency = sortCurrencyList(Array.from(cashFlowByCurrencyMap.values()));
  const internalTotalsByCurrency = isInternal
    ? sortCurrencyList(Array.from(internalCurMap.values()))
    : undefined;

  const summary: StatementSummary = {
    totalDebit,
    totalCredit,
    netBalance,
    totalDebitIdr,
    totalCreditIdr,
    netBalanceIdr,
    totalAdminFeeIdr,
    adminFeeCount,
    bookingCount: filteredBookings.length,
    paymentCount: filteredPayments.length,
    primaryCurrency,
    hasMixedCurrencies: hasMixedCurrencies || (isInternal && internalMixed),
    currenciesPresent,
    totalsByCurrency,
    cashFlowByCurrency,
    internalTotalsByCurrency,
    internalTotalSell: effectiveInternalSell,
    internalTotalHpp: effectiveInternalHpp,
    internalGrossProfit: effectiveInternalSell - effectiveInternalHpp,
    internalTotalSellIdr,
    internalTotalHppIdr,
    internalGrossProfitIdr: internalTotalSellIdr - internalTotalHppIdr,
    internalCashIn: effectiveInternalCashIn,
    internalCashOut: effectiveInternalCashOut,
    internalNetCash: effectiveInternalCashIn - effectiveInternalCashOut,
    internalCashInIdr,
    internalCashOutIdr,
    internalNetCashIdr: internalCashInIdr - internalCashOutIdr,
  };

  return {
    entries,
    summary,
    filteredBookings,
    filteredPayments,
  };
}
