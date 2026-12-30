import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  buildBalanceSheetStatement,
  buildCashFlowStatement,
  buildProfitAndLossStatement,
  buildTrialBalanceStatement,
  reconcileSourcesAgainstGl,
  type BalanceSheetStatement,
  type CashFlowStatement,
  type ProfitAndLossStatement,
  type SourceGlReconciliationReport,
  type StatementAccountLike,
  type StatementJournalLike,
  type StatementJournalLineLike,
  type TrialBalanceStatement,
} from "./accounting-statements.ts";
import { classifyPartySegment, type PartySegment } from "./crm-consolidation.ts";
import { isBookingCancelled, isPaymentVoidedOrReversal, normalizeServiceKey } from "./calc.ts";
import { sanitizeExportFilename, sanitizeSpreadsheetCell } from "./table-export.ts";

export type ReportAudience = "INTERNAL" | "CUSTOMER_FACING";
export type CurrencyFilter = "ALL" | "IDR" | "SAR" | "USD";

export type ManagementReportSectionKey =
  | "executive"
  | "revenue-hpp"
  | "profitability"
  | "trial-balance"
  | "balance-sheet"
  | "cashflow"
  | "cash-bank"
  | "aging"
  | "customers"
  | "agents"
  | "vendors"
  | "bookings"
  | "hotel-visa"
  | "operations"
  | "fx"
  | "remittance"
  | "gl-recon"
  | "hhr-vat"
  | "tax-id-audit";

export const MANAGEMENT_REPORT_SECTIONS: Array<{
  key: ManagementReportSectionKey;
  label: string;
  internalOnly: boolean;
}> = [
  { key: "executive", label: "Executive Dashboard", internalOnly: false },
  { key: "revenue-hpp", label: "Revenue & HPP", internalOnly: true },
  { key: "profitability", label: "Gross & Net Profit", internalOnly: true },
  { key: "trial-balance", label: "Trial Balance", internalOnly: true },
  { key: "balance-sheet", label: "Balance Sheet", internalOnly: true },
  { key: "cashflow", label: "Cashflow", internalOnly: true },
  { key: "cash-bank", label: "Cash & Bank", internalOnly: true },
  { key: "aging", label: "AR / AP Aging", internalOnly: true },
  { key: "customers", label: "Customer Profitability", internalOnly: true },
  { key: "agents", label: "Agent Profitability", internalOnly: true },
  { key: "vendors", label: "Vendor Profitability", internalOnly: true },
  { key: "bookings", label: "Booking Profitability", internalOnly: false },
  { key: "hotel-visa", label: "Hotel & Visa", internalOnly: true },
  { key: "operations", label: "Operational Performance", internalOnly: true },
  { key: "fx", label: "FX Gain / Loss", internalOnly: true },
  { key: "remittance", label: "Remittance", internalOnly: true },
  { key: "gl-recon", label: "Source vs GL Recon", internalOnly: true },
  { key: "hhr-vat", label: "HHR Ticket VAT Summary", internalOnly: true },
  { key: "tax-id-audit", label: "Tax ID / NPWP Completeness", internalOnly: true },
];

export interface MgmtPartyLike {
  id: number;
  name: string;
  code: string;
  kind: string;
  country?: string | null;
  status?: string | null;
  taxNumber?: string | null;
  paymentTerms?: number | null;
}

export interface MgmtHhrTicketLike {
  id: number;
  ticketNumber: string;
  pnr?: string | null;
  route?: string | null;
  departureDate?: string | Date | null;
  status: string;
  fareCurrency: string;
  fareAmount: string | number;
  vatAmount?: string | number | null;
  totalAmount?: string | number | null;
  createdAt?: string | Date | null;
}

export interface MgmtBookingLike {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  vendorId: number | null;
  currency: string;
  clientCurrency?: string | null;
  vendorCurrency?: string | null;
  sell: string | number;
  hpp: string | number;
  invoiceDate: string;
  status: string;
  clientContractRate?: string | number | null;
  vendorContractRate?: string | number | null;
  arJournalEntryId?: number | null;
  apJournalEntryId?: number | null;
}

export interface MgmtPaymentLike {
  id: number;
  number: string;
  direction: string;
  transactionDate: string;
  partyId: number;
  bookingId: number | null;
  accountId: number;
  description: string;
  currency: string;
  amount: string | number;
  actualRate: string | number;
  baseAmount: string | number;
  grossBaseIdr?: string | number | null;
  feeBaseIdr?: string | number | null;
  adminFeeBaseAmount?: string | number | null;
  netBaseIdr?: string | number | null;
  bankOutflowBaseIdr?: string | number | null;
  feeBearer?: string | null;
  approvalStatus?: string | null;
  journalEntryId?: number | null;
  voidedByPaymentId?: number | null;
  reversesPaymentId?: number | null;
  notes?: string | null;
}

export interface MgmtAccountLike extends StatementAccountLike {
  active?: boolean;
  nativeOpeningBalance?: string | number | null;
}

export interface MgmtRemittanceProviderLike {
  id: number;
  name: string;
  code: string;
}

export interface MgmtRemittanceTransferLike {
  id: number;
  paymentId: number;
  remittanceId: number;
  status: string;
  workflowStage?: string | null;
  requestedSarAmount?: string | number | null;
  exchangeRate?: string | number | null;
  adminFeeBaseIdr?: string | number | null;
  vendorId?: number | null;
  vendorName?: string | null;
  invoiceReference?: string | null;
  sentDate: string;
  confirmedDate?: string | null;
}

export interface MgmtUmrahGroupLike {
  id: number;
  groupCode: string;
  name: string;
  departureDate: string;
  returnDate: string;
  paxTarget: number;
  status: string;
  bookingId?: number | null;
}

export interface MgmtUmrahPassengerLike {
  id: number;
  groupId: number | null;
  status: string;
}

export interface MgmtUmrahHotelLike {
  id: number;
  name: string;
  city: string;
  vendorPartyId?: number | null;
}

export interface MgmtUmrahHotelStayLike {
  id: number;
  groupId: number;
  hotelId: number;
  bookingId?: number | null;
  city: string;
  checkInDate: string;
  checkOutDate: string;
  status: string;
}

export interface MgmtUmrahFlightLike {
  id: number;
  groupId: number;
  direction: string;
  flightNumber: string;
  scheduledAt: string | Date;
  paxCount: number;
  status: string;
}

export interface MgmtUmrahBusLike {
  id: number;
  code: string;
  capacity: number;
  status: string;
}

export interface MgmtUmrahBusAssignmentLike {
  id: number;
  busId: number;
  groupId: number;
  paxCount: number;
  departureAt: string | Date;
  status: string;
}

export interface MgmtUmrahOpCostLike {
  id: number;
  groupId: number;
  category: string;
  baseAmountIdr: string | number;
  costDate: string;
  paymentStatus: string;
}

export interface MgmtVisaApplicationLike {
  id: number;
  applicationCode: string;
  bookingId: number;
  applicantName: string;
  visaType: string;
  status: string;
  submittedDate?: string | null;
  issuedDate?: string | null;
  expiryDate?: string | null;
  currency: string;
  providerCostIdr: string | number;
  sellPriceIdr: string | number;
}

export interface MgmtZiaratDepartureLike {
  id: number;
  departureCode: string;
  departureDate: string;
  paxQuota: number;
  paxBooked: number;
  status: string;
  sellPriceIdr: string | number;
  providerCostIdr: string | number;
}

export interface MgmtServiceVoucherLike {
  id: number;
  voucherCode: string;
  status: string;
  issueDate?: string | null;
}

export interface ManagementReportFilter {
  fromDate: string;
  toDate: string;
  currency: CurrencyFilter;
  audience: ReportAudience;
  partyId?: number | null;
}

export interface ManagementReportSourceData {
  parties: MgmtPartyLike[];
  partySegments?: Record<string, string> | null;
  accounts: MgmtAccountLike[];
  bookings: MgmtBookingLike[];
  payments: MgmtPaymentLike[];
  journals: StatementJournalLike[];
  journalLines: StatementJournalLineLike[];
  remittances?: MgmtRemittanceProviderLike[];
  remittanceTransfers?: MgmtRemittanceTransferLike[];
  umrahGroups?: MgmtUmrahGroupLike[];
  umrahPassengers?: MgmtUmrahPassengerLike[];
  umrahHotels?: MgmtUmrahHotelLike[];
  umrahHotelStays?: MgmtUmrahHotelStayLike[];
  umrahFlights?: MgmtUmrahFlightLike[];
  umrahBuses?: MgmtUmrahBusLike[];
  umrahBusAssignments?: MgmtUmrahBusAssignmentLike[];
  umrahOpCosts?: MgmtUmrahOpCostLike[];
  visaApplications?: MgmtVisaApplicationLike[];
  ziaratDepartures?: MgmtZiaratDepartureLike[];
  serviceVouchers?: MgmtServiceVoucherLike[];
  hhrTickets?: MgmtHhrTicketLike[];
  companyName?: string;
  companyLegalName?: string | null;
  companyTaxNumber?: string | null;
}

export interface BookingProfitRow {
  bookingId: number;
  reference: string;
  invoiceDate: string;
  service: string;
  serviceKey: string;
  status: string;
  clientId: number | null;
  clientName: string;
  clientSegment: PartySegment;
  vendorId: number | null;
  vendorName: string | null;
  clientCurrency: string;
  vendorCurrency: string | null;
  sellNative: number;
  hppNative: number | null;
  clientContractRate: number;
  vendorContractRate: number | null;
  sellIdr: number;
  hppIdr: number | null;
  grossProfitIdr: number | null;
  marginPct: number | null;
  collectedIdr: number;
  paidOutIdr: number | null;
  arBalanceIdr: number;
  apBalanceIdr: number | null;
  arPosted: boolean;
  apPosted: boolean | null;
}

export interface PartyProfitRow {
  partyId: number;
  code: string;
  name: string;
  segment: PartySegment;
  bookingsCount: number;
  revenueIdr: number;
  hppIdr: number;
  grossProfitIdr: number;
  marginPct: number;
  settledIdr: number;
  outstandingIdr: number;
  bookingIds: number[];
}

export interface AgingRow {
  bookingId: number;
  reference: string;
  invoiceDate: string;
  dueDate: string;
  partyId: number | null;
  partyName: string;
  daysOverdue: number;
  bucket: "CURRENT" | "1-30" | "31-60" | "61-90" | ">90";
  currency: string;
  totalIdr: number;
  settledIdr: number;
  outstandingIdr: number;
}

export interface AgingSummary {
  totalOutstandingIdr: number;
  buckets: {
    current: number;
    d1_30: number;
    d31_60: number;
    d61_90: number;
    over90: number;
  };
  rows: AgingRow[];
}

export interface CashBankAccountRow {
  accountId: number;
  code: string;
  name: string;
  currency: string;
  isCash: boolean;
  openingIdr: number;
  inflowIdr: number;
  outflowIdr: number;
  glClosingIdr: number;
  paymentMovementIdr: number;
  varianceIdr: number;
}

export interface FxLedgerRow {
  journalEntryId: number;
  journalNumber: string;
  entryDate: string;
  accountCode: string;
  accountName: string;
  kind: "REALIZED_GAIN" | "REALIZED_LOSS" | "UNREALIZED_GAIN" | "UNREALIZED_LOSS";
  currency: string;
  amountIdr: number;
  signedImpactIdr: number;
  description: string;
}

export interface RemittanceReportRow {
  transferId: number;
  paymentId: number;
  paymentNumber: string;
  sentDate: string;
  confirmedDate: string | null;
  providerName: string;
  providerCode: string;
  vendorName: string;
  invoiceReference: string | null;
  status: string;
  workflowStage: string;
  grossSentIdr: number;
  requestedSar: number;
  exchangeRate: number;
  adminFeeIdr: number;
  netAfterFeeIdr: number;
  feeBearer: string;
}

export interface HotelSummaryRow {
  hotelId: number;
  name: string;
  city: string;
  staysCount: number;
  totalNights: number;
  linkedBookingsCount: number;
  revenueIdr: number;
  hppIdr: number;
  grossProfitIdr: number;
}

export interface VisaStatusSummaryRow {
  status: string;
  count: number;
  sellPriceIdr: number;
  providerCostIdr: number;
  marginIdr: number;
}

export interface ServiceRevenueHppRow {
  serviceKey: string;
  label: string;
  bookingsCount: number;
  revenueIdr: number;
  hppIdr: number | null;
  grossProfitIdr: number | null;
  marginPct: number | null;
}

export interface MonthlyTrendPoint {
  month: string; // YYYY-MM
  revenueIdr: number;
  hppIdr: number | null;
  grossProfitIdr: number | null;
  inflowIdr: number;
  outflowIdr: number | null;
  bookingsCount: number;
}

export interface ManagementReportsBundle {
  filter: ManagementReportFilter;
  generatedAt: string;
  redactedForCustomer: boolean;
  kpis: {
    activeBookings: number;
    revenueIdr: number;
    hppIdr: number | null;
    grossProfitIdr: number | null;
    grossMarginPct: number | null;
    glRevenueIdr: number | null;
    glCogsIdr: number | null;
    glExpensesIdr: number | null;
    glNetProfitIdr: number | null;
    cashAndBankIdr: number | null;
    openReceivablesIdr: number;
    openPayablesIdr: number | null;
    realizedFxNetIdr: number | null;
    unrealizedFxNetIdr: number | null;
    totalPax: number;
  };
  monthlyTrend: MonthlyTrendPoint[];
  serviceBreakdown: ServiceRevenueHppRow[];
  bookingProfitability: BookingProfitRow[];
  customerProfitability: PartyProfitRow[];
  agentProfitability: PartyProfitRow[];
  vendorProfitability: PartyProfitRow[];
  arAging: AgingSummary;
  apAging: AgingSummary | null;
  cashBank: CashBankAccountRow[];
  cashFlow: CashFlowStatement | null;
  profitAndLoss: ProfitAndLossStatement | null;
  trialBalance: TrialBalanceStatement | null;
  balanceSheet: BalanceSheetStatement | null;
  glCrossCheck: {
    bookingRevenueIdr: number;
    glRevenueIdr: number;
    revenueVarianceIdr: number;
    bookingHppIdr: number;
    glCogsIdr: number;
    hppVarianceIdr: number;
    reconciliation: SourceGlReconciliationReport;
  } | null;
  hotelReport: {
    staysTotal: number;
    totalNights: number;
    bookingRevenueIdr: number;
    bookingHppIdr: number;
    bookingMarginIdr: number;
    hotels: HotelSummaryRow[];
  } | null;
  visaReport: {
    applicationsTotal: number;
    expiringWithin30Days: number;
    sellTotalIdr: number;
    costTotalIdr: number;
    marginTotalIdr: number;
    byStatus: VisaStatusSummaryRow[];
    applications: Array<{
      id: number;
      applicationCode: string;
      bookingId: number;
      applicantName: string;
      visaType: string;
      status: string;
      expiryDate: string | null;
      sellPriceIdr: number;
      providerCostIdr: number;
      marginIdr: number;
    }>;
  } | null;
  operations: {
    totalGroups: number;
    completedGroups: number;
    totalPassengers: number;
    flightsTotal: number;
    arrivalsCount: number;
    departuresCount: number;
    busesTotal: number;
    totalBusCapacity: number;
    busPaxAssigned: number;
    busUtilizationPct: number;
    ziaratDeparturesTotal: number;
    ziaratPaxBooked: number;
    vouchersTotal: number;
    vouchersIssued: number;
    operationalCostIdr: number;
    costByCategory: Array<{ category: string; amountIdr: number }>;
  } | null;
  fxReport: {
    realizedGainIdr: number;
    realizedLossIdr: number;
    realizedNetIdr: number;
    unrealizedGainIdr: number;
    unrealizedLossIdr: number;
    unrealizedNetIdr: number;
    rows: FxLedgerRow[];
  } | null;
  remittanceReport: {
    transfersCount: number;
    grossSentIdr: number;
    totalRequestedSar: number;
    totalAdminFeeIdr: number;
    netAfterFeeIdr: number;
    pendingCount: number;
    completedCount: number;
    rows: RemittanceReportRow[];
  } | null;
  taxReport: {
    companyName: string;
    companyLegalName: string | null;
    companyTaxNumber: string | null;
    hhrVat: {
      ticketsCount: number;
      ticketsWithVatCount: number;
      ticketsWithoutVatCount: number;
      byCurrency: Array<{
        currency: string;
        count: number;
        withVatCount: number;
        fareTotal: number;
        vatTotal: number;
        grossTotal: number;
      }>;
      byRoute: Array<{
        route: string;
        currency: string;
        count: number;
        fareTotal: number;
        vatTotal: number;
        grossTotal: number;
      }>;
      rows: Array<{
        id: number;
        ticketNumber: string;
        pnr: string | null;
        route: string;
        effectiveDate: string;
        status: string;
        currency: string;
        fareAmount: number;
        vatAmount: number;
        totalAmount: number;
        hasVat: boolean;
      }>;
    };
    taxIdAudit: {
      totalParties: number;
      withTaxIdCount: number;
      missingTaxIdCount: number;
      completenessPct: number;
      byKind: Array<{
        kind: string;
        total: number;
        withTaxId: number;
        missingTaxId: number;
        completenessPct: number;
      }>;
      rows: Array<{
        partyId: number;
        code: string;
        name: string;
        kind: string;
        segment: PartySegment;
        country: string;
        status: string;
        taxNumber: string | null;
        hasTaxId: boolean;
      }>;
    };
  } | null;
}

function r2(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

function pct(part: number, whole: number): number {
  if (!whole || Math.abs(whole) < 0.01) return 0;
  return r2((part / whole) * 100);
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

function addDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

function resolveAgingBucket(daysOverdue: number): AgingRow["bucket"] {
  if (daysOverdue <= 0) return "CURRENT";
  if (daysOverdue <= 30) return "1-30";
  if (daysOverdue <= 60) return "31-60";
  if (daysOverdue <= 90) return "61-90";
  return ">90";
}

function normalizeRate(raw: unknown, currency: string): number {
  const cur = String(currency || "IDR").toUpperCase();
  if (cur === "IDR") return 1;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function isApprovedPayment(p: MgmtPaymentLike): boolean {
  const st = String(p.approvalStatus || "APPROVED").toUpperCase();
  if (st === "REJECTED" || st === "PENDING" || st === "VOIDED") return false;
  if (p.voidedByPaymentId != null || p.reversesPaymentId != null) return false;
  return !isPaymentVoidedOrReversal(p);
}

function isCashOrBank(acc: MgmtAccountLike): boolean {
  if (acc.isBankAccount) return true;
  const code = String(acc.code || "").trim();
  const name = String(acc.name || "").toLowerCase();
  return /^110\d|^12[0-2]\d/.test(code) || name.includes("kas") || name.includes("cash") || name.includes("bank");
}

function isDateInRange(d: string | Date | null | undefined, fromDate: string, toDate: string): boolean {
  if (!d) return false;
  const iso = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return iso >= fromDate && iso <= toDate;
}

function serviceLabel(key: string): string {
  const map: Record<string, string> = {
    hotel: "Hotel",
    ticket: "Flights & Tickets",
    visa: "Visa",
    vehicle: "Vehicle & Fleet",
    haramain: "Haramain Rail",
    "la-b2b": "LA B2B Packages",
    other: "Ziarat / Other",
  };
  return map[key] || key.toUpperCase();
}

export function buildManagementReportsBundle(
  source: ManagementReportSourceData,
  rawFilter: Partial<ManagementReportFilter>
): ManagementReportsBundle {
  const today = new Date().toISOString().slice(0, 10);
  const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(String(rawFilter.fromDate || ""))
    ? String(rawFilter.fromDate)
    : `${today.slice(0, 4)}-01-01`;
  const toDate = /^\d{4}-\d{2}-\d{2}$/.test(String(rawFilter.toDate || ""))
    ? String(rawFilter.toDate)
    : today;
  const curRaw = String(rawFilter.currency || "ALL").toUpperCase();
  const currency: CurrencyFilter =
    curRaw === "IDR" || curRaw === "SAR" || curRaw === "USD" ? curRaw : "ALL";
  const audience: ReportAudience =
    rawFilter.audience === "CUSTOMER_FACING" ? "CUSTOMER_FACING" : "INTERNAL";
  const partyId =
    rawFilter.partyId && Number.isInteger(Number(rawFilter.partyId)) && Number(rawFilter.partyId) > 0
      ? Number(rawFilter.partyId)
      : null;
  const isInternal = audience === "INTERNAL";

  const filter: ManagementReportFilter = { fromDate, toDate, currency, audience, partyId };

  const partyById = new Map(source.parties.map((p) => [p.id, p]));
  const accountById = new Map(source.accounts.map((a) => [a.id, a]));
  const segmentCache = new Map<number, PartySegment>();
  for (const p of source.parties) {
    segmentCache.set(p.id, classifyPartySegment(p, source.partySegments));
  }

  // Filter approved non-voided payments up to toDate for settlement tracking
  const allApprovedPayments = source.payments.filter(isApprovedPayment);
  const paymentsByBookingIn = new Map<number, number>();
  const paymentsByBookingOut = new Map<number, number>();
  for (const p of allApprovedPayments) {
    if (p.bookingId == null) continue;
    if (p.transactionDate > toDate) continue;
    const base = r2(p.grossBaseIdr ?? p.baseAmount);
    const dir = String(p.direction || "").toLowerCase();
    if (dir === "in") {
      paymentsByBookingIn.set(p.bookingId, r2((paymentsByBookingIn.get(p.bookingId) || 0) + base));
    } else if (dir === "out") {
      paymentsByBookingOut.set(p.bookingId, r2((paymentsByBookingOut.get(p.bookingId) || 0) + base));
    }
  }

  // Fallback average contract rates from payments when booking contract rate is absent
  const activeBookingsAll = source.bookings.filter((b) => !isBookingCancelled(b));
  const filteredBookings = activeBookingsAll.filter((b) => {
    if (!isDateInRange(b.invoiceDate, fromDate, toDate)) return false;
    if (partyId != null && b.clientId !== partyId && b.vendorId !== partyId) return false;
    if (currency !== "ALL") {
      const cCur = String(b.clientCurrency || b.currency || "IDR").toUpperCase();
      const vCur = String(b.vendorCurrency || b.currency || "IDR").toUpperCase();
      if (isInternal ? cCur !== currency && vCur !== currency : cCur !== currency) return false;
    }
    return true;
  });

  // 1. Booking Profitability (strictly stripped if CUSTOMER_FACING)
  const bookingProfitability: BookingProfitRow[] = filteredBookings.map((b) => {
    const client = b.clientId != null ? partyById.get(b.clientId) : undefined;
    const vendor = b.vendorId != null ? partyById.get(b.vendorId) : undefined;
    const clientCurrency = String(b.clientCurrency || b.currency || "IDR").toUpperCase();
    const vendorCurrency = String(b.vendorCurrency || b.currency || "IDR").toUpperCase();
    const clientRate = normalizeRate(b.clientContractRate, clientCurrency);
    const vendorRate = normalizeRate(b.vendorContractRate, vendorCurrency);
    const sellNative = r2(b.sell);
    const hppNative = r2(b.hpp);
    const sellIdr = r2(sellNative * clientRate);
    const hppIdr = r2(hppNative * vendorRate);
    const grossProfitIdr = r2(sellIdr - hppIdr);
    const collectedIdr = r2(paymentsByBookingIn.get(b.id) || 0);
    const paidOutIdr = r2(paymentsByBookingOut.get(b.id) || 0);
    const arBalanceIdr = r2(Math.max(0, sellIdr - collectedIdr));
    const apBalanceIdr = r2(Math.max(0, hppIdr - paidOutIdr));
    const svcKey = normalizeServiceKey(b.service) || String(b.service || "other").toLowerCase();

    return {
      bookingId: b.id,
      reference: b.reference,
      invoiceDate: String(b.invoiceDate).slice(0, 10),
      service: b.service,
      serviceKey: svcKey,
      status: b.status,
      clientId: b.clientId,
      clientName: client?.name || "Walk-in / Direct",
      clientSegment: b.clientId != null ? segmentCache.get(b.clientId) || "customer" : "customer",
      vendorId: isInternal ? b.vendorId : null,
      vendorName: isInternal ? vendor?.name || "Unassigned Vendor" : null,
      clientCurrency,
      vendorCurrency: isInternal ? vendorCurrency : null,
      sellNative,
      hppNative: isInternal ? hppNative : null,
      clientContractRate: clientRate,
      vendorContractRate: isInternal ? vendorRate : null,
      sellIdr,
      hppIdr: isInternal ? hppIdr : null,
      grossProfitIdr: isInternal ? grossProfitIdr : null,
      marginPct: isInternal ? pct(grossProfitIdr, sellIdr) : null,
      collectedIdr,
      paidOutIdr: isInternal ? paidOutIdr : null,
      arBalanceIdr,
      apBalanceIdr: isInternal ? apBalanceIdr : null,
      arPosted: b.arJournalEntryId != null,
      apPosted: isInternal ? b.apJournalEntryId != null : null,
    };
  });

  const revenueIdr = r2(bookingProfitability.reduce((s, r) => s + r.sellIdr, 0));
  const hppIdr = isInternal ? r2(bookingProfitability.reduce((s, r) => s + (r.hppIdr || 0), 0)) : null;
  const grossProfitIdr = isInternal ? r2(revenueIdr - (hppIdr || 0)) : null;
  const grossMarginPct = isInternal ? pct(grossProfitIdr || 0, revenueIdr) : null;

  // 2. Service Breakdown (Revenue & HPP)
  const svcMap = new Map<string, { bookingsCount: number; revenueIdr: number; hppIdr: number }>();
  for (const row of bookingProfitability) {
    const slot = svcMap.get(row.serviceKey) || { bookingsCount: 0, revenueIdr: 0, hppIdr: 0 };
    slot.bookingsCount += 1;
    slot.revenueIdr = r2(slot.revenueIdr + row.sellIdr);
    slot.hppIdr = r2(slot.hppIdr + (row.hppIdr || 0));
    svcMap.set(row.serviceKey, slot);
  }
  const serviceBreakdown: ServiceRevenueHppRow[] = Array.from(svcMap.entries())
    .map(([serviceKey, v]) => {
      const gp = r2(v.revenueIdr - v.hppIdr);
      return {
        serviceKey,
        label: serviceLabel(serviceKey),
        bookingsCount: v.bookingsCount,
        revenueIdr: v.revenueIdr,
        hppIdr: isInternal ? v.hppIdr : null,
        grossProfitIdr: isInternal ? gp : null,
        marginPct: isInternal ? pct(gp, v.revenueIdr) : null,
      };
    })
    .sort((a, b) => b.revenueIdr - a.revenueIdr);

  // 3. Party Profitability (Customers, Agents, Vendors)
  const buildPartyProfit = (targetSegment: PartySegment): PartyProfitRow[] => {
    const map = new Map<number, PartyProfitRow>();
    for (const row of bookingProfitability) {
      const pId = targetSegment === "vendor" ? row.vendorId : row.clientId;
      if (pId == null) continue;
      if (targetSegment !== "vendor" && row.clientSegment !== targetSegment) continue;
      const party = partyById.get(pId);
      const slot = map.get(pId) || {
        partyId: pId,
        code: party?.code || `P-${pId}`,
        name: party?.name || (targetSegment === "vendor" ? row.vendorName || "Vendor" : row.clientName),
        segment: targetSegment,
        bookingsCount: 0,
        revenueIdr: 0,
        hppIdr: 0,
        grossProfitIdr: 0,
        marginPct: 0,
        settledIdr: 0,
        outstandingIdr: 0,
        bookingIds: [],
      };
      slot.bookingsCount += 1;
      slot.revenueIdr = r2(slot.revenueIdr + row.sellIdr);
      slot.hppIdr = r2(slot.hppIdr + (row.hppIdr || 0));
      slot.grossProfitIdr = r2(slot.revenueIdr - slot.hppIdr);
      slot.marginPct = pct(slot.grossProfitIdr, slot.revenueIdr);
      slot.settledIdr = r2(
        slot.settledIdr + (targetSegment === "vendor" ? row.paidOutIdr || 0 : row.collectedIdr)
      );
      slot.outstandingIdr = r2(
        slot.outstandingIdr + (targetSegment === "vendor" ? row.apBalanceIdr || 0 : row.arBalanceIdr)
      );
      slot.bookingIds.push(row.bookingId);
      map.set(pId, slot);
    }
    return Array.from(map.values()).sort((a, b) =>
      targetSegment === "vendor" ? b.hppIdr - a.hppIdr : b.revenueIdr - a.revenueIdr
    );
  };

  const customerProfitability = isInternal ? buildPartyProfit("customer") : [];
  const agentProfitability = isInternal ? buildPartyProfit("agent") : [];
  const vendorProfitability = isInternal ? buildPartyProfit("vendor") : [];

  // 4. AR / AP Aging (calculated as of toDate using party paymentTerms)
  const buildAging = (side: "AR" | "AP"): AgingSummary => {
    const rows: AgingRow[] = [];
    const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };

    for (const b of bookingProfitability) {
      const totalIdr = side === "AR" ? b.sellIdr : b.hppIdr || 0;
      const settledIdr = side === "AR" ? b.collectedIdr : b.paidOutIdr || 0;
      const outstandingIdr = r2(totalIdr - settledIdr);
      if (outstandingIdr <= 0.5) continue;
      const pId = side === "AR" ? b.clientId : b.vendorId;
      const party = pId != null ? partyById.get(pId) : undefined;
      const terms = Math.max(0, Number(party?.paymentTerms ?? 30));
      const dueDate = addDaysIso(b.invoiceDate, terms);
      const daysOverdue = daysBetweenIso(dueDate, toDate);
      const bucket = resolveAgingBucket(daysOverdue);
      if (bucket === "CURRENT") buckets.current = r2(buckets.current + outstandingIdr);
      else if (bucket === "1-30") buckets.d1_30 = r2(buckets.d1_30 + outstandingIdr);
      else if (bucket === "31-60") buckets.d31_60 = r2(buckets.d31_60 + outstandingIdr);
      else if (bucket === "61-90") buckets.d61_90 = r2(buckets.d61_90 + outstandingIdr);
      else buckets.over90 = r2(buckets.over90 + outstandingIdr);

      rows.push({
        bookingId: b.bookingId,
        reference: b.reference,
        invoiceDate: b.invoiceDate,
        dueDate,
        partyId: pId,
        partyName: side === "AR" ? b.clientName : b.vendorName || "Vendor",
        daysOverdue,
        bucket,
        currency: side === "AR" ? b.clientCurrency : b.vendorCurrency || "IDR",
        totalIdr,
        settledIdr,
        outstandingIdr,
      });
    }

    rows.sort((a, b) => b.daysOverdue - a.daysOverdue || b.outstandingIdr - a.outstandingIdr);
    const totalOutstandingIdr = r2(rows.reduce((s, r) => s + r.outstandingIdr, 0));
    return { totalOutstandingIdr, buckets, rows };
  };

  const arAging = buildAging("AR");
  const apAging = isInternal ? buildAging("AP") : null;

  // 5. Monthly Trend (from bookings & approved payments)
  const monthMap = new Map<string, MonthlyTrendPoint>();
  const ensureMonth = (ym: string) => {
    let m = monthMap.get(ym);
    if (!m) {
      m = {
        month: ym,
        revenueIdr: 0,
        hppIdr: isInternal ? 0 : null,
        grossProfitIdr: isInternal ? 0 : null,
        inflowIdr: 0,
        outflowIdr: isInternal ? 0 : null,
        bookingsCount: 0,
      };
      monthMap.set(ym, m);
    }
    return m;
  };
  for (const b of bookingProfitability) {
    const m = ensureMonth(b.invoiceDate.slice(0, 7));
    m.bookingsCount += 1;
    m.revenueIdr = r2(m.revenueIdr + b.sellIdr);
    if (isInternal) {
      m.hppIdr = r2((m.hppIdr || 0) + (b.hppIdr || 0));
      m.grossProfitIdr = r2(m.revenueIdr - (m.hppIdr || 0));
    }
  }
  const periodPayments = allApprovedPayments.filter((p) => {
    if (!isDateInRange(p.transactionDate, fromDate, toDate)) return false;
    if (currency !== "ALL" && String(p.currency || "").toUpperCase() !== currency) return false;
    if (partyId != null && p.partyId !== partyId) return false;
    return true;
  });
  for (const p of periodPayments) {
    const m = ensureMonth(String(p.transactionDate).slice(0, 7));
    const amt = r2(p.grossBaseIdr ?? p.baseAmount);
    if (String(p.direction).toLowerCase() === "in") {
      m.inflowIdr = r2(m.inflowIdr + amt);
    } else if (isInternal && String(p.direction).toLowerCase() === "out") {
      m.outflowIdr = r2((m.outflowIdr || 0) + amt);
    }
  }
  const monthlyTrend = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  // 6. GL Statements (INTERNAL only)
  const profitAndLoss = isInternal
    ? buildProfitAndLossStatement({
        accounts: source.accounts,
        journals: source.journals,
        journalLines: source.journalLines,
        fromDate,
        toDate,
      })
    : null;

  const cashFlow = isInternal
    ? buildCashFlowStatement({
        accounts: source.accounts,
        journals: source.journals,
        journalLines: source.journalLines,
        fromDate,
        toDate,
      })
    : null;

  const trialBalance = isInternal
    ? buildTrialBalanceStatement({
        accounts: source.accounts,
        journals: source.journals,
        journalLines: source.journalLines,
        asOf: toDate,
      })
    : null;

  const balanceSheet = isInternal
    ? buildBalanceSheetStatement({
        accounts: source.accounts,
        journals: source.journals,
        journalLines: source.journalLines,
        asOf: toDate,
      })
    : null;

  // 7. Cash & Bank Accounts (reconciling GL posted balance vs Payment deltas)
  const cashBank: CashBankAccountRow[] = [];
  if (isInternal) {
    const postedIds = new Set(
      source.journals
        .filter((j) => {
          const st = String(j.status || "").toUpperCase();
          return (st === "POSTED" || st === "REVERSED") && j.entryDate <= toDate;
        })
        .map((j) => j.id)
    );
    const glMovementByAcc = new Map<number, number>();
    for (const ln of source.journalLines) {
      if (!postedIds.has(ln.journalEntryId)) continue;
      const delta = r2((Number(ln.idrDebit) || 0) - (Number(ln.idrCredit) || 0));
      glMovementByAcc.set(ln.accountId, r2((glMovementByAcc.get(ln.accountId) || 0) + delta));
    }

    for (const acc of source.accounts) {
      if (!isCashOrBank(acc)) continue;
      const accCur = String(acc.currency || "IDR").toUpperCase();
      if (currency !== "ALL" && accCur !== currency) continue;
      const openingIdr = r2(acc.idrOpeningBalance ?? acc.openingBalance ?? 0);
      const accPayments = allApprovedPayments.filter(
        (p) => p.accountId === acc.id && p.transactionDate <= toDate
      );
      let inflowIdr = 0;
      let outflowIdr = 0;
      for (const p of accPayments) {
        const dir = String(p.direction).toLowerCase();
        if (dir === "in") {
          inflowIdr = r2(inflowIdr + r2(p.netBaseIdr ?? p.baseAmount));
        } else if (dir === "out") {
          outflowIdr = r2(outflowIdr + r2(p.bankOutflowBaseIdr ?? p.baseAmount));
        }
      }
      const glDelta = glMovementByAcc.get(acc.id) || 0;
      const glClosingIdr = r2(glDelta !== 0 ? glDelta : openingIdr + inflowIdr - outflowIdr);
      const paymentMovementIdr = r2(openingIdr + inflowIdr - outflowIdr);
      const isCash = acc.code.startsWith("110") || acc.name.toLowerCase().includes("kas") || acc.name.toLowerCase().includes("cash");
      cashBank.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        currency: accCur,
        isCash,
        openingIdr,
        inflowIdr,
        outflowIdr,
        glClosingIdr,
        paymentMovementIdr,
        varianceIdr: r2(glClosingIdr - paymentMovementIdr),
      });
    }
    cashBank.sort((a, b) => a.code.localeCompare(b.code));
  }

  // 8. FX Gain / Loss Report (from posted GL accounts 7110, 7120, 7210, 7220)
  let fxReport: ManagementReportsBundle["fxReport"] = null;
  if (isInternal) {
    const journalMap = new Map(source.journals.map((j) => [j.id, j]));
    const rows: FxLedgerRow[] = [];
    let realizedGainIdr = 0;
    let realizedLossIdr = 0;
    let unrealizedGainIdr = 0;
    let unrealizedLossIdr = 0;

    for (const ln of source.journalLines) {
      const acc = accountById.get(ln.accountId);
      if (!acc) continue;
      if (!["7110", "7120", "7210", "7220"].includes(acc.code)) continue;
      const j = journalMap.get(ln.journalEntryId);
      if (!j) continue;
      const st = String(j.status || "").toUpperCase();
      if (st !== "POSTED" && st !== "REVERSED") continue;
      if (!isDateInRange(j.entryDate, fromDate, toDate)) continue;
      const txCur = String(ln.txCurrency || acc.currency || "IDR").toUpperCase();
      if (currency !== "ALL" && txCur !== currency) continue;

      const dr = r2(ln.idrDebit);
      const cr = r2(ln.idrCredit);
      let kind: FxLedgerRow["kind"] = "REALIZED_GAIN";
      let amountIdr = 0;
      let signedImpactIdr = 0;
      if (acc.code === "7110") {
        kind = "REALIZED_GAIN";
        signedImpactIdr = r2(cr - dr);
        amountIdr = Math.abs(signedImpactIdr);
        realizedGainIdr = r2(realizedGainIdr + signedImpactIdr);
      } else if (acc.code === "7120") {
        kind = "REALIZED_LOSS";
        const loss = r2(dr - cr);
        amountIdr = Math.abs(loss);
        signedImpactIdr = -loss;
        realizedLossIdr = r2(realizedLossIdr + loss);
      } else if (acc.code === "7210") {
        kind = "UNREALIZED_GAIN";
        signedImpactIdr = r2(cr - dr);
        amountIdr = Math.abs(signedImpactIdr);
        unrealizedGainIdr = r2(unrealizedGainIdr + signedImpactIdr);
      } else if (acc.code === "7220") {
        kind = "UNREALIZED_LOSS";
        const loss = r2(dr - cr);
        amountIdr = Math.abs(loss);
        signedImpactIdr = -loss;
        unrealizedLossIdr = r2(unrealizedLossIdr + loss);
      }
      if (amountIdr === 0) continue;
      rows.push({
        journalEntryId: j.id,
        journalNumber: j.journalNumber,
        entryDate: j.entryDate,
        accountCode: acc.code,
        accountName: acc.name,
        kind,
        currency: txCur,
        amountIdr,
        signedImpactIdr,
        description: j.description,
      });
    }
    rows.sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.journalEntryId - a.journalEntryId);
    fxReport = {
      realizedGainIdr,
      realizedLossIdr,
      realizedNetIdr: r2(realizedGainIdr - realizedLossIdr),
      unrealizedGainIdr,
      unrealizedLossIdr,
      unrealizedNetIdr: r2(unrealizedGainIdr - unrealizedLossIdr),
      rows,
    };
  }

  // 9. Remittance Report
  let remittanceReport: ManagementReportsBundle["remittanceReport"] = null;
  if (isInternal) {
    const providerMap = new Map((source.remittances || []).map((r) => [r.id, r]));
    const paymentMap = new Map(source.payments.map((p) => [p.id, p]));
    const rows: RemittanceReportRow[] = [];
    for (const tr of source.remittanceTransfers || []) {
      if (!isDateInRange(tr.sentDate, fromDate, toDate)) continue;
      const p = paymentMap.get(tr.paymentId);
      const prov = providerMap.get(tr.remittanceId);
      const grossSentIdr = r2(p?.grossBaseIdr ?? p?.baseAmount ?? 0);
      const adminFeeIdr = r2(tr.adminFeeBaseIdr ?? p?.feeBaseIdr ?? p?.adminFeeBaseAmount ?? 0);
      const requestedSar = r2(tr.requestedSarAmount || 0);
      const exchangeRate = r2(tr.exchangeRate || p?.actualRate || 0);
      rows.push({
        transferId: tr.id,
        paymentId: tr.paymentId,
        paymentNumber: p?.number || `PAY-${tr.paymentId}`,
        sentDate: String(tr.sentDate).slice(0, 10),
        confirmedDate: tr.confirmedDate ? String(tr.confirmedDate).slice(0, 10) : null,
        providerName: prov?.name || `Remittance #${tr.remittanceId}`,
        providerCode: prov?.code || "-",
        vendorName: tr.vendorName || (tr.vendorId ? partyById.get(tr.vendorId)?.name || "-" : "-"),
        invoiceReference: tr.invoiceReference || null,
        status: tr.status,
        workflowStage: tr.workflowStage || tr.status,
        grossSentIdr,
        requestedSar,
        exchangeRate,
        adminFeeIdr,
        netAfterFeeIdr: r2(Math.max(0, grossSentIdr - adminFeeIdr)),
        feeBearer: String(p?.feeBearer || "NONE"),
      });
    }
    rows.sort((a, b) => b.sentDate.localeCompare(a.sentDate) || b.transferId - a.transferId);
    remittanceReport = {
      transfersCount: rows.length,
      grossSentIdr: r2(rows.reduce((s, r) => s + r.grossSentIdr, 0)),
      totalRequestedSar: r2(rows.reduce((s, r) => s + r.requestedSar, 0)),
      totalAdminFeeIdr: r2(rows.reduce((s, r) => s + r.adminFeeIdr, 0)),
      netAfterFeeIdr: r2(rows.reduce((s, r) => s + r.netAfterFeeIdr, 0)),
      pendingCount: rows.filter((r) => String(r.status).toUpperCase() === "PENDING").length,
      completedCount: rows.filter((r) => ["COMPLETED", "CONFIRMED", "DELIVERED", "PAID"].includes(String(r.status).toUpperCase())).length,
      rows,
    };
  }

  // 10. Hotel & Visa Reports
  let hotelReport: ManagementReportsBundle["hotelReport"] = null;
  let visaReport: ManagementReportsBundle["visaReport"] = null;
  if (isInternal) {
    const hotelBookings = bookingProfitability.filter((b) => b.serviceKey === "hotel");
    const bkById = new Map(bookingProfitability.map((b) => [b.bookingId, b]));
    const stays = (source.umrahHotelStays || []).filter((s) => isDateInRange(s.checkInDate, fromDate, toDate));
    const hotelSlot = new Map<number, HotelSummaryRow>();
    for (const h of source.umrahHotels || []) {
      hotelSlot.set(h.id, {
        hotelId: h.id,
        name: h.name,
        city: h.city,
        staysCount: 0,
        totalNights: 0,
        linkedBookingsCount: 0,
        revenueIdr: 0,
        hppIdr: 0,
        grossProfitIdr: 0,
      });
    }
    let totalNights = 0;
    const seenBk = new Set<string>();
    for (const st of stays) {
      const nights = Math.max(1, daysBetweenIso(st.checkInDate, st.checkOutDate));
      totalNights += nights;
      const slot = hotelSlot.get(st.hotelId) || {
        hotelId: st.hotelId,
        name: `Hotel #${st.hotelId}`,
        city: st.city,
        staysCount: 0,
        totalNights: 0,
        linkedBookingsCount: 0,
        revenueIdr: 0,
        hppIdr: 0,
        grossProfitIdr: 0,
      };
      slot.staysCount += 1;
      slot.totalNights += nights;
      if (st.bookingId && !seenBk.has(`${st.hotelId}:${st.bookingId}`)) {
        seenBk.add(`${st.hotelId}:${st.bookingId}`);
        const bk = bkById.get(st.bookingId);
        if (bk) {
          slot.linkedBookingsCount += 1;
          slot.revenueIdr = r2(slot.revenueIdr + bk.sellIdr);
          slot.hppIdr = r2(slot.hppIdr + (bk.hppIdr || 0));
          slot.grossProfitIdr = r2(slot.revenueIdr - slot.hppIdr);
        }
      }
      hotelSlot.set(st.hotelId, slot);
    }
    const hotelRev = r2(hotelBookings.reduce((s, b) => s + b.sellIdr, 0));
    const hotelHpp = r2(hotelBookings.reduce((s, b) => s + (b.hppIdr || 0), 0));
    hotelReport = {
      staysTotal: stays.length,
      totalNights,
      bookingRevenueIdr: hotelRev,
      bookingHppIdr: hotelHpp,
      bookingMarginIdr: r2(hotelRev - hotelHpp),
      hotels: Array.from(hotelSlot.values()).filter((h) => h.staysCount > 0 || h.revenueIdr > 0),
    };

    const visaApps = (source.visaApplications || []).filter((v) => {
      const refDate = v.submittedDate || v.issuedDate || v.expiryDate;
      if (!refDate) return true;
      return isDateInRange(refDate, fromDate, toDate);
    });
    const statusMap = new Map<string, VisaStatusSummaryRow>();
    let expiringWithin30Days = 0;
    const mappedApps = visaApps.map((v) => {
      const sellPriceIdr = r2(v.sellPriceIdr);
      const providerCostIdr = r2(v.providerCostIdr);
      const marginIdr = r2(sellPriceIdr - providerCostIdr);
      const st = String(v.status || "DRAFT").toUpperCase();
      const sSlot = statusMap.get(st) || { status: st, count: 0, sellPriceIdr: 0, providerCostIdr: 0, marginIdr: 0 };
      sSlot.count += 1;
      sSlot.sellPriceIdr = r2(sSlot.sellPriceIdr + sellPriceIdr);
      sSlot.providerCostIdr = r2(sSlot.providerCostIdr + providerCostIdr);
      sSlot.marginIdr = r2(sSlot.marginIdr + marginIdr);
      statusMap.set(st, sSlot);
      if (v.expiryDate) {
        const diff = daysBetweenIso(toDate, v.expiryDate);
        if (diff >= 0 && diff <= 30) expiringWithin30Days += 1;
      }
      return {
        id: v.id,
        applicationCode: v.applicationCode,
        bookingId: v.bookingId,
        applicantName: v.applicantName,
        visaType: v.visaType,
        status: st,
        expiryDate: v.expiryDate || null,
        sellPriceIdr,
        providerCostIdr,
        marginIdr,
      };
    });
    const visaBookings = bookingProfitability.filter((b) => b.serviceKey === "visa");
    const sellTotalIdr = mappedApps.length
      ? r2(mappedApps.reduce((s, a) => s + a.sellPriceIdr, 0))
      : r2(visaBookings.reduce((s, b) => s + b.sellIdr, 0));
    const costTotalIdr = mappedApps.length
      ? r2(mappedApps.reduce((s, a) => s + a.providerCostIdr, 0))
      : r2(visaBookings.reduce((s, b) => s + (b.hppIdr || 0), 0));
    visaReport = {
      applicationsTotal: mappedApps.length,
      expiringWithin30Days,
      sellTotalIdr,
      costTotalIdr,
      marginTotalIdr: r2(sellTotalIdr - costTotalIdr),
      byStatus: Array.from(statusMap.values()).sort((a, b) => b.count - a.count),
      applications: mappedApps.slice(0, 200),
    };
  }

  // 11. Operational Performance
  const groups = (source.umrahGroups || []).filter((g) => isDateInRange(g.departureDate, fromDate, toDate));
  const groupIds = new Set(groups.map((g) => g.id));
  const paxInGroups = (source.umrahPassengers || []).filter((p) => p.groupId == null || groupIds.has(p.groupId));
  const totalPax = paxInGroups.length;
  let operations: ManagementReportsBundle["operations"] = null;
  if (isInternal) {
    const flights = (source.umrahFlights || []).filter((f) => isDateInRange(f.scheduledAt, fromDate, toDate));
    const buses = source.umrahBuses || [];
    const totalBusCapacity = buses.reduce((s, b) => s + (Number(b.capacity) || 0), 0);
    const busAssign = (source.umrahBusAssignments || []).filter((a) => isDateInRange(a.departureAt, fromDate, toDate));
    const busPaxAssigned = busAssign.reduce((s, a) => s + (Number(a.paxCount) || 0), 0);
    const ziaratDeps = (source.ziaratDepartures || []).filter((d) => isDateInRange(d.departureDate, fromDate, toDate));
    const vouchers = (source.serviceVouchers || []).filter((v) => !v.issueDate || isDateInRange(v.issueDate, fromDate, toDate));
    const opCosts = (source.umrahOpCosts || []).filter((c) => isDateInRange(c.costDate, fromDate, toDate));
    const costCat = new Map<string, number>();
    let operationalCostIdr = 0;
    for (const c of opCosts) {
      const amt = r2(c.baseAmountIdr);
      operationalCostIdr = r2(operationalCostIdr + amt);
      const cat = String(c.category || "OTHER").toUpperCase();
      costCat.set(cat, r2((costCat.get(cat) || 0) + amt));
    }

    operations = {
      totalGroups: groups.length,
      completedGroups: groups.filter((g) => String(g.status).toUpperCase() === "COMPLETED").length,
      totalPassengers: totalPax,
      flightsTotal: flights.length,
      arrivalsCount: flights.filter((f) => String(f.direction).toUpperCase() === "ARRIVAL").length,
      departuresCount: flights.filter((f) => String(f.direction).toUpperCase() === "DEPARTURE").length,
      busesTotal: buses.length,
      totalBusCapacity,
      busPaxAssigned,
      busUtilizationPct: totalBusCapacity > 0 ? pct(busPaxAssigned, totalBusCapacity) : 0,
      ziaratDeparturesTotal: ziaratDeps.length,
      ziaratPaxBooked: ziaratDeps.reduce((s, d) => s + (Number(d.paxBooked) || 0), 0),
      vouchersTotal: vouchers.length,
      vouchersIssued: vouchers.filter((v) => String(v.status).toUpperCase() === "ISSUED").length,
      operationalCostIdr,
      costByCategory: Array.from(costCat.entries())
        .map(([category, amountIdr]) => ({ category, amountIdr }))
        .sort((a, b) => b.amountIdr - a.amountIdr),
    };
  }

  // 12. Source-vs-GL Reconciliation Cross-Check
  let glCrossCheck: ManagementReportsBundle["glCrossCheck"] = null;
  if (isInternal && profitAndLoss) {
    const reconciliation = reconcileSourcesAgainstGl({
      bookings: source.bookings,
      payments: source.payments,
      journals: source.journals,
      journalLines: source.journalLines,
    });
    const glRev = r2(
      profitAndLoss.revenue
        .filter((l) => String(l.code || "").startsWith("4"))
        .reduce((s, l) => s + l.balanceIdr, 0)
    );
    const glCogs = r2(
      profitAndLoss.cogs
        .filter((l) => /^5[0-5]/.test(String(l.code || "")))
        .reduce((s, l) => s + l.balanceIdr, 0)
    );
    glCrossCheck = {
      bookingRevenueIdr: revenueIdr,
      glRevenueIdr: glRev,
      revenueVarianceIdr: r2(revenueIdr - glRev),
      bookingHppIdr: hppIdr || 0,
      glCogsIdr: glCogs,
      hppVarianceIdr: r2((hppIdr || 0) - glCogs),
      reconciliation,
    };
  }

  // 13. Tax Reports (Honest scope only: HHR Ticket VAT Summary + Tax ID/NPWP Completeness; no fabricated PPN/PPh/e-Faktur)
  let taxReport: ManagementReportsBundle["taxReport"] = null;
  if (isInternal) {
    const vatRows = (source.hhrTickets || [])
      .map((t) => {
        const depIso =
          t.departureDate instanceof Date
            ? t.departureDate.toISOString().slice(0, 10)
            : String(t.departureDate || "").slice(0, 10);
        const createdIso =
          t.createdAt instanceof Date
            ? t.createdAt.toISOString().slice(0, 10)
            : String(t.createdAt || "").slice(0, 10);
        const effectiveDate = /^\d{4}-\d{2}-\d{2}$/.test(depIso)
          ? depIso
          : /^\d{4}-\d{2}-\d{2}$/.test(createdIso)
            ? createdIso
            : "";
        const cur = String(t.fareCurrency || "SAR").toUpperCase();
        const fareAmount = r2(t.fareAmount);
        const vatAmount = r2(t.vatAmount ?? 0);
        const rawTotal = t.totalAmount != null ? r2(t.totalAmount) : r2(fareAmount + vatAmount);
        return {
          id: t.id,
          ticketNumber: t.ticketNumber,
          pnr: t.pnr ? String(t.pnr) : null,
          route: String(t.route || "Unspecified"),
          effectiveDate,
          status: String(t.status || "ISSUED").toUpperCase(),
          currency: cur,
          fareAmount,
          vatAmount,
          totalAmount: rawTotal,
          hasVat: vatAmount > 0,
        };
      })
      .filter((t) => {
        if (currency !== "ALL" && t.currency !== currency) return false;
        if (t.effectiveDate && !isDateInRange(t.effectiveDate, fromDate, toDate)) return false;
        return true;
      })
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || b.id - a.id);

    const byCurMap = new Map<
      string,
      { currency: string; count: number; withVatCount: number; fareTotal: number; vatTotal: number; grossTotal: number }
    >();
    const byRouteMap = new Map<
      string,
      { route: string; currency: string; count: number; fareTotal: number; vatTotal: number; grossTotal: number }
    >();
    for (const r of vatRows) {
      const cs = byCurMap.get(r.currency) || {
        currency: r.currency,
        count: 0,
        withVatCount: 0,
        fareTotal: 0,
        vatTotal: 0,
        grossTotal: 0,
      };
      cs.count += 1;
      if (r.hasVat) cs.withVatCount += 1;
      cs.fareTotal = r2(cs.fareTotal + r.fareAmount);
      cs.vatTotal = r2(cs.vatTotal + r.vatAmount);
      cs.grossTotal = r2(cs.grossTotal + r.totalAmount);
      byCurMap.set(r.currency, cs);

      const rKey = `${r.route}||${r.currency}`;
      const rs = byRouteMap.get(rKey) || {
        route: r.route,
        currency: r.currency,
        count: 0,
        fareTotal: 0,
        vatTotal: 0,
        grossTotal: 0,
      };
      rs.count += 1;
      rs.fareTotal = r2(rs.fareTotal + r.fareAmount);
      rs.vatTotal = r2(rs.vatTotal + r.vatAmount);
      rs.grossTotal = r2(rs.grossTotal + r.totalAmount);
      byRouteMap.set(rKey, rs);
    }

    const ticketsWithVatCount = vatRows.filter((r) => r.hasVat).length;

    const auditRows = source.parties
      .map((p) => {
        const cleanTax = String(p.taxNumber || "").trim();
        return {
          partyId: p.id,
          code: p.code,
          name: p.name,
          kind: String(p.kind || "client").toLowerCase(),
          segment: segmentCache.get(p.id) || "customer",
          country: String(p.country || "—"),
          status: String(p.status || "Active"),
          taxNumber: cleanTax || null,
          hasTaxId: cleanTax.length > 0,
        };
      })
      .sort((a, b) => Number(a.hasTaxId) - Number(b.hasTaxId) || a.name.localeCompare(b.name));

    const kindMap = new Map<string, { kind: string; total: number; withTaxId: number; missingTaxId: number; completenessPct: number }>();
    for (const p of auditRows) {
      const slot = kindMap.get(p.kind) || { kind: p.kind, total: 0, withTaxId: 0, missingTaxId: 0, completenessPct: 0 };
      slot.total += 1;
      if (p.hasTaxId) slot.withTaxId += 1;
      else slot.missingTaxId += 1;
      slot.completenessPct = pct(slot.withTaxId, slot.total);
      kindMap.set(p.kind, slot);
    }
    const withTaxIdCount = auditRows.filter((r) => r.hasTaxId).length;
    const companyTax = String(source.companyTaxNumber || "").trim() || null;

    taxReport = {
      companyName: source.companyName || "TAMIMA BUSINESS OPERATIONS",
      companyLegalName: source.companyLegalName ? String(source.companyLegalName).trim() || null : null,
      companyTaxNumber: companyTax,
      hhrVat: {
        ticketsCount: vatRows.length,
        ticketsWithVatCount,
        ticketsWithoutVatCount: vatRows.length - ticketsWithVatCount,
        byCurrency: Array.from(byCurMap.values()).sort((a, b) => b.vatTotal - a.vatTotal),
        byRoute: Array.from(byRouteMap.values()).sort((a, b) => b.vatTotal - a.vatTotal),
        rows: vatRows,
      },
      taxIdAudit: {
        totalParties: auditRows.length,
        withTaxIdCount,
        missingTaxIdCount: auditRows.length - withTaxIdCount,
        completenessPct: pct(withTaxIdCount, auditRows.length),
        byKind: Array.from(kindMap.values()).sort((a, b) => b.total - a.total),
        rows: auditRows,
      },
    };
  }

  const cashAndBankIdr = isInternal ? r2(cashBank.reduce((s, a) => s + a.glClosingIdr, 0)) : null;

  return {
    filter,
    generatedAt: new Date().toISOString(),
    redactedForCustomer: !isInternal,
    kpis: {
      activeBookings: bookingProfitability.length,
      revenueIdr,
      hppIdr,
      grossProfitIdr,
      grossMarginPct,
      glRevenueIdr: profitAndLoss?.totalRevenueIdr ?? null,
      glCogsIdr: profitAndLoss?.totalCogsIdr ?? null,
      glExpensesIdr: profitAndLoss?.totalExpensesIdr ?? null,
      glNetProfitIdr: profitAndLoss?.netIncomeIdr ?? null,
      cashAndBankIdr,
      openReceivablesIdr: arAging.totalOutstandingIdr,
      openPayablesIdr: apAging?.totalOutstandingIdr ?? null,
      realizedFxNetIdr: fxReport?.realizedNetIdr ?? null,
      unrealizedFxNetIdr: fxReport?.unrealizedNetIdr ?? null,
      totalPax,
    },
    monthlyTrend,
    serviceBreakdown,
    bookingProfitability,
    customerProfitability,
    agentProfitability,
    vendorProfitability,
    arAging,
    apAging,
    cashBank,
    cashFlow,
    profitAndLoss,
    trialBalance,
    balanceSheet,
    glCrossCheck,
    hotelReport,
    visaReport,
    operations,
    fxReport,
    remittanceReport,
    taxReport,
  };
}

export interface TabularExportSection {
  title: string;
  headers: string[];
  rows: Array<Array<string | number | null>>;
}

export function extractExportSection(
  bundle: ManagementReportsBundle,
  section: ManagementReportSectionKey
): TabularExportSection {
  const internal = !bundle.redactedForCustomer;
  const effectiveSection =
    !internal && MANAGEMENT_REPORT_SECTIONS.find((s) => s.key === section)?.internalOnly
      ? "bookings"
      : section;

  switch (effectiveSection) {
    case "executive":
      return {
        title: internal ? "Executive Dashboard Summary" : "Customer Account Summary",
        headers: ["Metric", "Value (IDR / Count)"],
        rows: [
          ["Date Range", `${bundle.filter.fromDate} to ${bundle.filter.toDate}`],
          ["Currency Filter", bundle.filter.currency],
          ["Active Bookings", bundle.kpis.activeBookings],
          ["Total Revenue (Bookings)", bundle.kpis.revenueIdr],
          ...(internal
            ? [
                ["Total HPP (Bookings)", bundle.kpis.hppIdr ?? 0],
                ["Gross Profit (Bookings)", bundle.kpis.grossProfitIdr ?? 0],
                ["Gross Margin (%)", bundle.kpis.grossMarginPct ?? 0],
                ["GL Revenue (Posted)", bundle.kpis.glRevenueIdr ?? 0],
                ["GL COGS (Posted)", bundle.kpis.glCogsIdr ?? 0],
                ["GL Operating Expenses", bundle.kpis.glExpensesIdr ?? 0],
                ["GL Net Profit", bundle.kpis.glNetProfitIdr ?? 0],
                ["Cash & Bank Balance", bundle.kpis.cashAndBankIdr ?? 0],
                ["Open Vendor Payables (AP)", bundle.kpis.openPayablesIdr ?? 0],
                ["Realized FX Net", bundle.kpis.realizedFxNetIdr ?? 0],
                ["Unrealized FX Net", bundle.kpis.unrealizedFxNetIdr ?? 0],
              ]
            : []),
          ["Open Receivables (AR)", bundle.kpis.openReceivablesIdr],
          ["Total Passengers", bundle.kpis.totalPax],
        ],
      };

    case "revenue-hpp":
      return {
        title: "Revenue & HPP by Service",
        headers: ["Service", "Bookings", "Revenue (IDR)", "HPP (IDR)", "Gross Profit (IDR)", "Margin (%)"],
        rows: bundle.serviceBreakdown.map((s) => [
          s.label,
          s.bookingsCount,
          s.revenueIdr,
          s.hppIdr ?? 0,
          s.grossProfitIdr ?? 0,
          s.marginPct ?? 0,
        ]),
      };

    case "profitability":
      return {
        title: "Gross & Net Profit (Posted GL)",
        headers: ["Section", "Account Code", "Account Name", "Amount (IDR)"],
        rows: [
          ...(bundle.profitAndLoss?.revenue || []).map((l) => ["REVENUE", l.code, l.name, l.balanceIdr]),
          ...(bundle.profitAndLoss?.cogs || []).map((l) => ["COGS", l.code, l.name, l.balanceIdr]),
          ["SUMMARY", "", "Gross Profit (GL)", bundle.profitAndLoss?.grossProfitIdr ?? 0],
          ...(bundle.profitAndLoss?.expenses || []).map((l) => ["EXPENSE", l.code, l.name, l.balanceIdr]),
          ["SUMMARY", "", "Net Income (GL)", bundle.profitAndLoss?.netIncomeIdr ?? 0],
        ],
      };

    case "trial-balance":
      return {
        title: "Trial Balance (Posted GL)",
        headers: ["Account Code", "Account Name", "Type", "Debit (IDR)", "Credit (IDR)", "Balance (IDR)"],
        rows: [
          ...(bundle.trialBalance?.lines || []).map((l) => [
            l.code,
            l.name,
            l.bucket,
            l.debitIdr,
            l.creditIdr,
            l.balanceIdr,
          ]),
          [
            "TOTAL",
            bundle.trialBalance?.isBalanced ? "Balanced" : "Out of Balance",
            "",
            bundle.trialBalance?.totalDebitIdr ?? 0,
            bundle.trialBalance?.totalCreditIdr ?? 0,
            bundle.trialBalance?.differenceIdr ?? 0,
          ],
        ],
      };

    case "balance-sheet":
      return {
        title: "Balance Sheet (Posted GL)",
        headers: ["Section", "Account Code", "Account Name", "Balance (IDR)"],
        rows: [
          ...(bundle.balanceSheet?.assets || []).map((l) => ["ASSET", l.code, l.name, l.balanceIdr]),
          ["SUMMARY", "", "Total Assets", bundle.balanceSheet?.totalAssetsIdr ?? 0],
          ...(bundle.balanceSheet?.liabilities || []).map((l) => ["LIABILITY", l.code, l.name, l.balanceIdr]),
          ["SUMMARY", "", "Total Liabilities", bundle.balanceSheet?.totalLiabilitiesIdr ?? 0],
          ...(bundle.balanceSheet?.equity || []).map((l) => ["EQUITY", l.code, l.name, l.balanceIdr]),
          ["EQUITY", "", "Current Period Earnings", bundle.balanceSheet?.currentEarningsIdr ?? 0],
          ["SUMMARY", "", "Total Equity (incl. Earnings)", (bundle.balanceSheet?.totalEquityIdr ?? 0) + (bundle.balanceSheet?.currentEarningsIdr ?? 0)],
          ["SUMMARY", "", "Total Liabilities & Equity", bundle.balanceSheet?.totalLiabilitiesAndEquityIdr ?? 0],
          ["CHECK", "", "Difference (A - L - E)", bundle.balanceSheet?.differenceIdr ?? 0],
        ],
      };

    case "cashflow":
      return {
        title: "Cashflow Statement (Posted GL)",
        headers: ["Component", "Amount (IDR)"],
        rows: [
          ["Opening Cash", bundle.cashFlow?.openingCashIdr ?? 0],
          ["Operating Cashflow", bundle.cashFlow?.operatingCashFlowIdr ?? 0],
          ["Investing Cashflow", bundle.cashFlow?.investingCashFlowIdr ?? 0],
          ["Financing Cashflow", bundle.cashFlow?.financingCashFlowIdr ?? 0],
          ["Net Cash Change", bundle.cashFlow?.netCashChangeIdr ?? 0],
          ["Closing Cash", bundle.cashFlow?.closingCashIdr ?? 0],
        ],
      };

    case "cash-bank":
      return {
        title: "Cash & Bank Balances",
        headers: ["Code", "Account Name", "Currency", "Opening (IDR)", "Inflow (IDR)", "Outflow (IDR)", "GL Closing (IDR)", "Variance (IDR)"],
        rows: bundle.cashBank.map((a) => [a.code, a.name, a.currency, a.openingIdr, a.inflowIdr, a.outflowIdr, a.glClosingIdr, a.varianceIdr]),
      };

    case "aging":
      return {
        title: "AR & AP Aging Report",
        headers: ["Ledger", "Booking Ref", "Invoice Date", "Due Date", "Party", "Days Overdue", "Bucket", "Outstanding (IDR)"],
        rows: [
          ...bundle.arAging.rows.map((r) => ["AR", r.reference, r.invoiceDate, r.dueDate, r.partyName, r.daysOverdue, r.bucket, r.outstandingIdr]),
          ...(bundle.apAging?.rows || []).map((r) => ["AP", r.reference, r.invoiceDate, r.dueDate, r.partyName, r.daysOverdue, r.bucket, r.outstandingIdr]),
        ],
      };

    case "customers":
    case "agents":
    case "vendors": {
      const list =
        effectiveSection === "customers"
          ? bundle.customerProfitability
          : effectiveSection === "agents"
            ? bundle.agentProfitability
            : bundle.vendorProfitability;
      return {
        title:
          effectiveSection === "customers"
            ? "Customer Profitability"
            : effectiveSection === "agents"
              ? "Agent Profitability"
              : "Vendor Profitability",
        headers: ["Code", "Partner", "Bookings", "Revenue (IDR)", "HPP (IDR)", "Gross Profit (IDR)", "Margin (%)", "Settled (IDR)", "Outstanding (IDR)"],
        rows: list.map((p) => [p.code, p.name, p.bookingsCount, p.revenueIdr, p.hppIdr, p.grossProfitIdr, p.marginPct, p.settledIdr, p.outstandingIdr]),
      };
    }

    case "hotel-visa":
      return {
        title: "Hotel & Visa Performance",
        headers: ["Type", "Name / Status", "Count", "Revenue / Sell (IDR)", "Cost / HPP (IDR)", "Margin (IDR)"],
        rows: [
          ...(bundle.hotelReport?.hotels || []).map((h) => ["HOTEL", `${h.name} (${h.city})`, h.staysCount, h.revenueIdr, h.hppIdr, h.grossProfitIdr]),
          ...(bundle.visaReport?.byStatus || []).map((v) => ["VISA", v.status, v.count, v.sellPriceIdr, v.providerCostIdr, v.marginIdr]),
        ],
      };

    case "operations":
      return {
        title: "Operational Performance",
        headers: ["Metric", "Value"],
        rows: [
          ["Umrah Groups", bundle.operations?.totalGroups ?? 0],
          ["Completed Groups", bundle.operations?.completedGroups ?? 0],
          ["Total Passengers", bundle.operations?.totalPassengers ?? 0],
          ["Flights Total", bundle.operations?.flightsTotal ?? 0],
          ["Bus Capacity Utilization (%)", bundle.operations?.busUtilizationPct ?? 0],
          ["Ziarat Departures", bundle.operations?.ziaratDeparturesTotal ?? 0],
          ["Ziarat Pax Booked", bundle.operations?.ziaratPaxBooked ?? 0],
          ["Vouchers Issued / Total", `${bundle.operations?.vouchersIssued ?? 0} / ${bundle.operations?.vouchersTotal ?? 0}`],
          ["Operational Cost (IDR)", bundle.operations?.operationalCostIdr ?? 0],
        ],
      };

    case "fx":
      return {
        title: "FX Gain / Loss Report (Posted GL)",
        headers: ["Date", "Journal", "Account", "Type", "Currency", "Impact (IDR)", "Description"],
        rows: (bundle.fxReport?.rows || []).map((r) => [r.entryDate, r.journalNumber, r.accountCode, r.kind, r.currency, r.signedImpactIdr, r.description]),
      };

    case "remittance":
      return {
        title: "Remittance Transfer Report",
        headers: ["Sent Date", "Payment Ref", "Provider", "Vendor", "Status", "Gross Sent (IDR)", "Req SAR", "Rate", "Admin Fee (IDR)", "Net After Fee (IDR)"],
        rows: (bundle.remittanceReport?.rows || []).map((r) => [
          r.sentDate,
          r.paymentNumber,
          r.providerName,
          r.vendorName,
          r.status,
          r.grossSentIdr,
          r.requestedSar,
          r.exchangeRate,
          r.adminFeeIdr,
          r.netAfterFeeIdr,
        ]),
      };

    case "gl-recon":
      return {
        title: "Source vs General Ledger Reconciliation",
        headers: ["Severity", "Code", "Entity Type", "Reference", "Detail"],
        rows: (bundle.glCrossCheck?.reconciliation.issues || []).map((i) => [
          i.severity,
          i.code,
          i.entityType,
          i.reference,
          i.detail,
        ]),
      };

    case "hhr-vat":
      return {
        title: "HHR Ticket VAT Summary (Saudi Rail)",
        headers: ["Ticket No", "PNR", "Route", "Date", "Status", "Currency", "Fare", "VAT", "Total"],
        rows: [
          ...(bundle.taxReport?.hhrVat.rows || []).map((r) => [
            r.ticketNumber,
            r.pnr || "-",
            r.route,
            r.effectiveDate || "-",
            r.status,
            r.currency,
            r.fareAmount,
            r.vatAmount,
            r.totalAmount,
          ]),
          ...(bundle.taxReport?.hhrVat.byCurrency || []).map((c) => [
            "SUMMARY",
            `${c.count} tickets`,
            `${c.withVatCount} with VAT`,
            "",
            "",
            c.currency,
            c.fareTotal,
            c.vatTotal,
            c.grossTotal,
          ]),
        ],
      };

    case "tax-id-audit":
      return {
        title: "Tax ID / NPWP Completeness Audit",
        headers: ["Code", "Party Name", "Kind", "Segment", "Country", "Status", "Tax ID / NPWP", "Complete"],
        rows: (bundle.taxReport?.taxIdAudit.rows || []).map((r) => [
          r.code,
          r.name,
          r.kind,
          r.segment,
          r.country,
          r.status,
          r.taxNumber || "MISSING",
          r.hasTaxId ? "YES" : "NO",
        ]),
      };

    case "bookings":
    default:
      if (!internal) {
        return {
          title: "Customer Booking Statement",
          headers: ["Booking Ref", "Invoice Date", "Service", "Client", "Currency", "Invoice Total (IDR)", "Paid (IDR)", "Outstanding (IDR)", "Status"],
          rows: bundle.bookingProfitability.map((b) => [
            b.reference,
            b.invoiceDate,
            b.service,
            b.clientName,
            b.clientCurrency,
            b.sellIdr,
            b.collectedIdr,
            b.arBalanceIdr,
            b.status,
          ]),
        };
      }
      return {
        title: "Booking Profitability",
        headers: ["Booking Ref", "Date", "Service", "Client", "Vendor", "Sell (IDR)", "HPP (IDR)", "Gross Profit (IDR)", "Margin (%)", "AR Bal (IDR)", "AP Bal (IDR)"],
        rows: bundle.bookingProfitability.map((b) => [
          b.reference,
          b.invoiceDate,
          b.service,
          b.clientName,
          b.vendorName || "-",
          b.sellIdr,
          b.hppIdr ?? 0,
          b.grossProfitIdr ?? 0,
          b.marginPct ?? 0,
          b.arBalanceIdr,
          b.apBalanceIdr ?? 0,
        ]),
      };
  }
}

export function buildManagementReportCsv(bundle: ManagementReportsBundle, section: ManagementReportSectionKey): string {
  const sec = extractExportSection(bundle, section);
  const esc = (v: string | number | null | undefined): string => {
    const clean = sanitizeSpreadsheetCell(v);
    const s = String(clean.raw ?? "");
    if (clean.kind === "Number") return s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [
    sec.headers.map(esc).join(","),
    ...sec.rows.map((r) => r.map(esc).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export async function buildManagementReportXlsxBuffer(
  bundle: ManagementReportsBundle,
  section: ManagementReportSectionKey
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TAMIMA Business Operations";
  wb.created = new Date();

  const addSheet = (name: string, sec: TabularExportSection) => {
    const safeName = name.replace(/[*?:\\/[\]]/g, "-").replace(/\s+/g, " ").trim().slice(0, 31) || "Report";
    const ws = wb.addWorksheet(safeName);
    ws.addRow([sec.title]);
    ws.getRow(1).font = { bold: true, size: 13, color: { argb: "FF0F2547" } };
    ws.addRow([
      `Audience: ${bundle.redactedForCustomer ? "CUSTOMER-FACING" : "INTERNAL CONFIDENTIAL"} | Period: ${bundle.filter.fromDate} to ${bundle.filter.toDate} | Currency: ${bundle.filter.currency}`,
    ]);
    ws.getRow(2).font = { italic: true, size: 9, color: { argb: "FF475569" } };
    ws.addRow([]);

    const headerRow = ws.addRow(sec.headers);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2547" } };
    });

    for (const r of sec.rows) {
      const safe = r.map((v) => sanitizeSpreadsheetCell(v).raw);
      const row = ws.addRow(safe);
      row.eachCell((cell) => {
        if (typeof cell.value === "number") {
          cell.numFmt = "#,##0.00";
        }
      });
    }

    sec.headers.forEach((_, idx) => {
      const col = ws.getColumn(idx + 1);
      col.width = Math.min(34, Math.max(14, (sec.headers[idx]?.length || 12) + 4));
    });
  };

  addSheet("Executive", extractExportSection(bundle, "executive"));
  if (section !== "executive") {
    const chosen = extractExportSection(bundle, section);
    addSheet(chosen.title, chosen);
  }
  const ab = await wb.xlsx.writeBuffer();
  return Buffer.from(ab as ArrayBuffer);
}

function pdfSafe(input: unknown): string {
  return String(input ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function buildManagementReportPdfBuffer(
  bundle: ManagementReportsBundle,
  section: ManagementReportSectionKey,
  companyName = "TAMIMA BUSINESS OPERATIONS"
): Promise<Uint8Array> {
  const sec = extractExportSection(bundle, section);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.059, 0.145, 0.278);
  const orange = rgb(0.922, 0.424, 0.086);
  const ink = rgb(0.11, 0.14, 0.2);
  const muted = rgb(0.42, 0.47, 0.55);
  const stripe = rgb(0.96, 0.97, 0.99);
  const white = rgb(1, 1, 1);

  const W = 841.89; // A4 Landscape for wide analytical tables
  const H = 595.28;
  const M = 32;
  const CW = W - M * 2;
  const colW = CW / Math.max(1, sec.headers.length);

  let page = doc.addPage([W, H]);
  let y = H - 30;

  const drawHeader = () => {
    page.drawRectangle({ x: 0, y: H - 68, width: W, height: 68, color: navy });
    page.drawRectangle({ x: 0, y: H - 72, width: W, height: 4, color: orange });
    page.drawText(pdfSafe(companyName).toUpperCase().slice(0, 60), { x: M, y: H - 28, size: 12, font: fontBold, color: white });
    page.drawText(pdfSafe(sec.title).slice(0, 70), { x: M, y: H - 48, size: 14, font: fontBold, color: white });
    const badge = bundle.redactedForCustomer ? "CUSTOMER STATEMENT" : "INTERNAL - CONFIDENTIAL";
    page.drawText(badge, { x: W - M - 170, y: H - 30, size: 9, font: fontBold, color: orange });
    page.drawText(pdfSafe(`Period: ${bundle.filter.fromDate} to ${bundle.filter.toDate} | Currency: ${bundle.filter.currency}`), {
      x: W - M - 240,
      y: H - 48,
      size: 8.5,
      font,
      color: rgb(0.84, 0.88, 0.94),
    });
    y = H - 94;

    // Table header row
    page.drawRectangle({ x: M, y: y - 16, width: CW, height: 20, color: rgb(0.12, 0.22, 0.36) });
    sec.headers.forEach((h, i) => {
      page.drawText(pdfSafe(h).slice(0, 18), {
        x: M + i * colW + 4,
        y: y - 10,
        size: 7.5,
        font: fontBold,
        color: white,
      });
    });
    y -= 20;
  };

  drawHeader();

  for (let ri = 0; ri < sec.rows.length; ri++) {
    if (y < 42) {
      page = doc.addPage([W, H]);
      drawHeader();
    }
    const row = sec.rows[ri];
    if (ri % 2 === 1) {
      page.drawRectangle({ x: M, y: y - 14, width: CW, height: 16, color: stripe });
    }
    row.forEach((val, i) => {
      const txt =
        typeof val === "number"
          ? val.toLocaleString("en-US", { maximumFractionDigits: 2 })
          : pdfSafe(val);
      page.drawText(txt.slice(0, Math.max(8, Math.floor(colW / 4.4))), {
        x: M + i * colW + 4,
        y: y - 10,
        size: 7,
        font,
        color: ink,
      });
    });
    y -= 16;
  }

  page.drawText(
    pdfSafe(`Generated ${bundle.generatedAt.slice(0, 19)}Z | Rows: ${sec.rows.length}`),
    { x: M, y: 18, size: 7.5, font, color: muted }
  );

  return doc.save();
}

export function managementExportFilename(section: ManagementReportSectionKey, ext: "csv" | "xlsx" | "pdf", audience: ReportAudience): string {
  const tag = audience === "CUSTOMER_FACING" ? "customer" : "internal";
  return `${sanitizeExportFilename(`tamima-mgmt-${section}-${tag}`, "tamima-mgmt-report")}.${ext}`;
}
