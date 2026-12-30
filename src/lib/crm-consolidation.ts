import {
  SERVICE_KEYS,
  type ServiceKey,
  convertPaymentToOriginCurrency,
  isAgentAdminFeeChargePayment,
  isClientRefundPayment,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
  normalizeServiceKey,
  resolveBookingOriginRate,
} from "./calc.ts";

export type PartySegment = "customer" | "agent" | "vendor";
export type CrmCurrency = "IDR" | "SAR" | "USD";

export const CRM_CURRENCIES: readonly CrmCurrency[] = ["IDR", "SAR", "USD"];

export interface CrmPartyLike {
  id: number;
  name: string;
  kind: string;
  code: string;
  status: string;
  email?: string | null;
  phone?: string | null;
  picName?: string | null;
  picRole?: string | null;
  picPhone?: string | null;
  picEmail?: string | null;
  city?: string | null;
  country?: string | null;
  paymentTerms?: number | null;
  preferredCurrency?: string | null;
}

export interface CrmBookingLike {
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
  clientContractRate?: string | number | null;
  vendorContractRate?: string | number | null;
  serviceDetails?: string | null;
  invoiceDate: string;
  status: string;
}

export interface CrmPaymentLike {
  id: number;
  number: string;
  direction: string;
  transactionDate: string;
  partyId: number;
  bookingId: number | null;
  description: string;
  currency: string;
  amount: string | number;
  actualRate: string | number;
  baseAmount: string | number;
  originCurrency?: string | null;
  originRate?: string | number | null;
  originAmount?: string | number | null;
  method: string;
  accountId: number;
  termin: number | null;
  approvalStatus?: string | null;
  notes?: string | null;
}

export interface CrmDocumentLike {
  id: number;
  documentNumber: string;
  documentType: string;
  bookingId: number;
  partyId: number | null;
  title: string;
  issueDate: string;
  invoiceTotal?: number | null;
  invoiceCurrency?: string | null;
}

export interface CrmLeadLike {
  id: number;
  leadCode?: string | null;
  contact?: string | null;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  stage: string;
  value?: string | number | null;
  ccy?: string | null;
  convertedPartyId?: number | null;
}

export interface DuplicatePartyMatch {
  partyId: number;
  name: string;
  code: string;
  kind: string;
  reasons: Array<"code" | "email" | "phone" | "name">;
}

export interface ServicePackageItem {
  id: string;
  label: string;
  service: ServiceKey;
  qty: number;
  unit: string;
  sellUnitPrice: number;
  hppUnitPrice: number;
}

export interface ServicePackage {
  id: string;
  code: string;
  name: string;
  service: ServiceKey;
  description: string;
  clientCurrency: CrmCurrency;
  vendorCurrency: CrmCurrency;
  defaultPax: number;
  defaultDays: number;
  sellPrice: number;
  hppPrice: number;
  status: "Active" | "Inactive";
  items: ServicePackageItem[];
  updatedAt: string;
}

export interface BookingSeedFromPackage {
  service: ServiceKey;
  description: string;
  clientCurrency: CrmCurrency;
  vendorCurrency: CrmCurrency;
  pax: number;
  days: number;
  sellRate: number;
  costRate: number;
  packageName: string;
  packageCode: string;
  items: ServicePackageItem[];
}

export interface OriginalPaymentRef {
  bookingRef?: string;
  originalPaymentId?: number;
  originalPaymentNumber?: string;
}

export interface RefundablePaymentOption {
  payment: CrmPaymentLike;
  originCurrency: string;
  originalAmount: number;
  refundedAmount: number;
  remainingRefundable: number;
  linkedRefundNumbers: string[];
}

export interface PartyCurrencyTotals {
  currency: string;
  billed: number;
  paid: number;
  refunded: number;
  outstanding: number;
  hpp: number;
  margin: number;
}

export type PartyTransactionKind = "pay_in" | "pay_out" | "refund" | "reversal" | "admin_fee";

export interface PartyTransactionAuditRow {
  id: number;
  number: string;
  transactionDate: string;
  kind: PartyTransactionKind;
  direction: string;
  bookingId: number | null;
  bookingRef: string | null;
  termin: number | null;
  method: string;
  currency: string;
  amount: number;
  baseAmount: number;
  approvalStatus: string;
  description: string;
  notes: string | null;
  originalPaymentRef: OriginalPaymentRef | null;
  isVoidedOrReversal: boolean;
}

export interface Party360Summary {
  party: CrmPartyLike;
  segment: PartySegment;
  bookings: CrmBookingLike[];
  documents: CrmDocumentLike[];
  transactions: PartyTransactionAuditRow[];
  totalsByCurrency: PartyCurrencyTotals[];
  totalBookings: number;
  activeBookings: number;
  cancelledBookings: number;
  invoiceCount: number;
  receiptCount: number;
  refundCount: number;
  originLead: CrmLeadLike | null;
}

const AGENT_NAME_RE =
  /\b(travel|tour|tours|agen|agent|biro|umrah|umroh|hajj|haji|pt\.?|cv\.?|corp|group|holiday|holidays|aviation|air|wisata|kbihu|kbih)\b/i;

function num(v: unknown): number {
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function normText(v: unknown): string {
  return String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normDigits(v: unknown): string {
  return String(v ?? "").replace(/\D+/g, "");
}

function normalizeCurrency(raw: unknown, fallback: CrmCurrency = "SAR"): CrmCurrency {
  const up = String(raw ?? "").trim().toUpperCase();
  if (up === "IDR" || up === "SAR" || up === "USD") return up;
  return fallback;
}

/**
 * Classifies a record from the SINGLE `parties` master table into
 * `customer` (direct), `agent` (B2B travel agent), or `vendor`.
 */
export function classifyPartySegment(
  party: Pick<CrmPartyLike, "id" | "kind" | "name" | "code">,
  segmentMap?: Record<string, string> | null
): PartySegment {
  if (String(party.kind || "").toLowerCase() === "vendor") return "vendor";
  const mapped = String(segmentMap?.[String(party.id)] || "").toLowerCase();
  if (mapped === "agent" || mapped === "customer") return mapped;
  const code = String(party.code || "").trim().toUpperCase();
  if (code.startsWith("AG-") || code.startsWith("AGT-") || code.startsWith("B2B-")) {
    return "agent";
  }
  if (AGENT_NAME_RE.test(String(party.name || ""))) {
    return "agent";
  }
  return "customer";
}

/**
 * Detects potential duplicate partners inside the single `parties` master table
 * before creating or editing a customer, agent, or vendor.
 */
export function findDuplicateParties(
  existing: CrmPartyLike[],
  candidate: {
    name?: string;
    code?: string;
    email?: string;
    phone?: string;
    kind?: string;
  },
  excludeId?: number | null
): DuplicatePartyMatch[] {
  const cName = normText(candidate.name);
  const cCode = String(candidate.code ?? "").trim().toLowerCase();
  const cEmail = String(candidate.email ?? "").trim().toLowerCase();
  const cPhone = normDigits(candidate.phone);
  const matches: DuplicatePartyMatch[] = [];

  for (const p of existing) {
    if (excludeId != null && p.id === excludeId) continue;
    const reasons: DuplicatePartyMatch["reasons"] = [];
    if (cCode && cCode.length >= 2 && String(p.code || "").trim().toLowerCase() === cCode) {
      reasons.push("code");
    }
    if (cEmail && cEmail.includes("@")) {
      const emails = [p.email, p.picEmail]
        .map((e) => String(e ?? "").trim().toLowerCase())
        .filter(Boolean);
      if (emails.includes(cEmail)) reasons.push("email");
    }
    if (cPhone.length >= 7) {
      const phones = [p.phone, p.picPhone].map((ph) => normDigits(ph)).filter((ph) => ph.length >= 7);
      const tail = cPhone.slice(-8);
      if (phones.some((ph) => ph === cPhone || ph.slice(-8) === tail)) {
        reasons.push("phone");
      }
    }
    if (cName.length >= 3 && normText(p.name) === cName) {
      reasons.push("name");
    }
    if (reasons.length > 0) {
      matches.push({
        partyId: p.id,
        name: p.name,
        code: p.code,
        kind: p.kind,
        reasons,
      });
    }
  }
  return matches;
}

export function validateServicePackageInput(raw: unknown): {
  ok: true;
  pkg: ServicePackage;
} | {
  ok: false;
  error: string;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid service package payload." };
  }
  const input = raw as Record<string, unknown>;
  const name = String(input.name ?? "").trim().slice(0, 140);
  const code = String(input.code ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9._-]+/g, "-")
    .slice(0, 40);
  if (!name) return { ok: false, error: "Package name is required." };
  if (!code) return { ok: false, error: "Package code is required." };

  const service = normalizeServiceKey(input.service);
  if (!service || !(SERVICE_KEYS as readonly string[]).includes(service)) {
    return { ok: false, error: "Choose a valid service category." };
  }

  const clientCurrency = normalizeCurrency(input.clientCurrency, "SAR");
  const vendorCurrency = normalizeCurrency(input.vendorCurrency, clientCurrency);
  const defaultPax = Math.max(1, Math.min(1000, Math.floor(num(input.defaultPax) || 1)));
  const defaultDays = Math.max(1, Math.min(365, Math.floor(num(input.defaultDays) || 1)));
  const status: "Active" | "Inactive" = input.status === "Inactive" ? "Inactive" : "Active";
  const description = String(input.description ?? "").trim().slice(0, 600);

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length > 30) {
    return { ok: false, error: "A package can contain at most 30 service items." };
  }

  const items: ServicePackageItem[] = [];
  for (let i = 0; i < rawItems.length; i += 1) {
    const row = rawItems[i] as Record<string, unknown> | null;
    if (!row || typeof row !== "object") continue;
    const label = String(row.label ?? "").trim().slice(0, 120);
    if (!label) return { ok: false, error: `Line item ${i + 1} requires a label.` };
    const itemService = normalizeServiceKey(row.service) || service;
    const qty = num(row.qty);
    const sellUnitPrice = num(row.sellUnitPrice);
    const hppUnitPrice = num(row.hppUnitPrice);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) {
      return { ok: false, error: `Line item "${label}" requires a valid positive quantity.` };
    }
    if (!Number.isFinite(sellUnitPrice) || sellUnitPrice < 0 || sellUnitPrice > 1_000_000_000_000) {
      return { ok: false, error: `Line item "${label}" has an invalid selling price.` };
    }
    if (!Number.isFinite(hppUnitPrice) || hppUnitPrice < 0 || hppUnitPrice > 1_000_000_000_000) {
      return { ok: false, error: `Line item "${label}" has an invalid HPP cost.` };
    }
    items.push({
      id: String(row.id ?? `item-${i + 1}`).trim().slice(0, 48) || `item-${i + 1}`,
      label,
      service: itemService,
      qty: round2(qty),
      unit: String(row.unit ?? "unit").trim().slice(0, 24) || "unit",
      sellUnitPrice: round2(sellUnitPrice),
      hppUnitPrice: round2(hppUnitPrice),
    });
  }

  let sellPrice = num(input.sellPrice);
  let hppPrice = num(input.hppPrice);
  if (items.length > 0) {
    const computedSell = round2(items.reduce((s, item) => s + item.qty * item.sellUnitPrice, 0));
    const computedHpp = round2(items.reduce((s, item) => s + item.qty * item.hppUnitPrice, 0));
    if (input.sellPrice === undefined || input.sellPrice === "" || sellPrice === 0) {
      sellPrice = computedSell;
    }
    if (input.hppPrice === undefined || input.hppPrice === "" || hppPrice === 0) {
      hppPrice = computedHpp;
    }
  }
  if (!Number.isFinite(sellPrice) || sellPrice < 0 || sellPrice > 1_000_000_000_000) {
    return { ok: false, error: "Selling price must be a non-negative number." };
  }
  if (!Number.isFinite(hppPrice) || hppPrice < 0 || hppPrice > 1_000_000_000_000) {
    return { ok: false, error: "HPP cost must be a non-negative number." };
  }

  const id = String(input.id ?? "").trim().replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 64) ||
    `PKG-${code}`;

  return {
    ok: true,
    pkg: {
      id,
      code,
      name,
      service,
      description,
      clientCurrency,
      vendorCurrency,
      defaultPax,
      defaultDays,
      sellPrice: round2(sellPrice),
      hppPrice: round2(hppPrice),
      status,
      items,
      updatedAt: new Date().toISOString(),
    },
  };
}

export function normalizeServicePackagesList(raw: unknown): ServicePackage[] {
  if (!Array.isArray(raw)) return [];
  const out: ServicePackage[] = [];
  for (const item of raw) {
    const check = validateServicePackageInput(item);
    if (check.ok) {
      const updatedAt =
        typeof (item as Record<string, unknown>)?.updatedAt === "string"
          ? String((item as Record<string, unknown>).updatedAt)
          : check.pkg.updatedAt;
      out.push({ ...check.pkg, updatedAt });
    }
  }
  return out;
}

/**
 * Produces a booking creation seed from a reusable Service Package while
 * preserving Selling Price and HPP separately.
 */
export function buildBookingSeedFromPackage(pkg: ServicePackage): BookingSeedFromPackage {
  const pax = Math.max(1, pkg.defaultPax || 1);
  const sellPerPax = pkg.sellPrice > 0 ? round2(pkg.sellPrice / pax) : 0;
  const hppPerPax = pkg.hppPrice > 0 ? round2(pkg.hppPrice / pax) : 0;
  return {
    service: pkg.service,
    description: pkg.description || `${pkg.name} (${pkg.code})`,
    clientCurrency: pkg.clientCurrency,
    vendorCurrency: pkg.vendorCurrency,
    pax,
    days: Math.max(1, pkg.defaultDays || 1),
    sellRate: sellPerPax,
    costRate: hppPerPax,
    packageName: pkg.name,
    packageCode: pkg.code,
    items: pkg.items.map((item) => ({ ...item })),
  };
}

export function formatRefundReferenceTag(params: {
  bookingRef: string;
  originalPaymentId?: number | null;
  originalPaymentNumber?: string | null;
}): string {
  const parts = [`CLIENT_REFUND`, `BOOKING:${String(params.bookingRef || "").trim()}`];
  if (params.originalPaymentNumber) {
    parts.push(`ORIG_PAY:${String(params.originalPaymentNumber).replace(/[\]|]/g, "").trim()}`);
  }
  if (params.originalPaymentId && Number.isInteger(params.originalPaymentId) && params.originalPaymentId > 0) {
    parts.push(`ORIG_ID:${params.originalPaymentId}`);
  }
  return `[${parts.join("|")}]`;
}

export function extractOriginalPaymentRef(notes?: string | null): OriginalPaymentRef | null {
  const text = String(notes || "");
  if (!text.includes("[CLIENT_REFUND")) return null;
  const bracketMatch = text.match(/\[CLIENT_REFUND[^\]]*\]/);
  if (!bracketMatch) return null;
  const tag = bracketMatch[0];
  const bookingMatch = tag.match(/BOOKING:([^|\]]+)/);
  const numMatch = tag.match(/ORIG_PAY:([^|\]]+)/);
  const idMatch = tag.match(/ORIG_ID:(\d+)/);
  return {
    bookingRef: bookingMatch?.[1]?.trim() || undefined,
    originalPaymentNumber: numMatch?.[1]?.trim() || undefined,
    originalPaymentId: idMatch ? Number(idMatch[1]) : undefined,
  };
}

/**
 * Computes how much of each active approved client Pay In payment can still be
 * refunded after accounting for existing active refunds referencing it.
 */
export function computeRefundableByOriginalPayment(
  booking: Pick<
    CrmBookingLike,
    "id" | "currency" | "clientCurrency" | "vendorCurrency" | "sell" | "hpp" | "clientContractRate" | "vendorContractRate"
  >,
  bookingPayments: CrmPaymentLike[]
): RefundablePaymentOption[] {
  const sellCurrency = String(booking.clientCurrency || booking.currency || "SAR").toUpperCase();
  const totalBill = num(booking.sell);
  const activePayIns = bookingPayments.filter(
    (p) =>
      p.direction === "in" &&
      !isPaymentVoidedOrReversal(p) &&
      !isRemittanceAdminFeePayment(p) &&
      !isAgentAdminFeeChargePayment(p) &&
      !isClientRefundPayment(p) &&
      String(p.approvalStatus || "APPROVED").toUpperCase() !== "PENDING_APPROVAL"
  );
  const fallbackRate = resolveBookingOriginRate(booking, "in", bookingPayments);

  const activeRefunds = bookingPayments.filter(
    (p) =>
      p.direction === "out" &&
      isClientRefundPayment(p) &&
      !isPaymentVoidedOrReversal(p) &&
      String(p.approvalStatus || "APPROVED").toUpperCase() !== "PENDING_APPROVAL"
  );

  const refundedByOrigId = new Map<number, { amount: number; refs: string[] }>();
  const refundedByOrigNum = new Map<string, { amount: number; refs: string[] }>();

  for (const r of activeRefunds) {
    const conv = convertPaymentToOriginCurrency(
      {
        direction: r.direction,
        currency: r.currency,
        amount: r.amount,
        actualRate: r.actualRate,
        baseAmount: r.baseAmount,
        originCurrency: r.originCurrency || sellCurrency,
        originRate: r.originRate || fallbackRate,
        originAmount: r.originAmount,
      },
      sellCurrency,
      fallbackRate,
      totalBill
    ).convertedAmount;
    const ref = extractOriginalPaymentRef(r.notes);
    if (ref?.originalPaymentId) {
      const prev = refundedByOrigId.get(ref.originalPaymentId) || { amount: 0, refs: [] };
      prev.amount = round2(prev.amount + conv);
      prev.refs.push(r.number);
      refundedByOrigId.set(ref.originalPaymentId, prev);
    } else if (ref?.originalPaymentNumber) {
      const key = ref.originalPaymentNumber.toUpperCase();
      const prev = refundedByOrigNum.get(key) || { amount: 0, refs: [] };
      prev.amount = round2(prev.amount + conv);
      prev.refs.push(r.number);
      refundedByOrigNum.set(key, prev);
    }
  }

  return activePayIns.map((pay) => {
    const origAmt = round2(
      convertPaymentToOriginCurrency(
        {
          direction: pay.direction,
          currency: pay.currency,
          amount: pay.amount,
          actualRate: pay.actualRate,
          baseAmount: pay.baseAmount,
          originCurrency: pay.originCurrency || sellCurrency,
          originRate: pay.originRate || fallbackRate,
          originAmount: pay.originAmount,
        },
        sellCurrency,
        fallbackRate,
        totalBill
      ).convertedAmount
    );
    const byId = refundedByOrigId.get(pay.id);
    const byNum = refundedByOrigNum.get(String(pay.number || "").toUpperCase());
    const refundedAmount = round2((byId?.amount || 0) + (byNum?.amount || 0));
    const linkedRefundNumbers = [...(byId?.refs || []), ...(byNum?.refs || [])];
    return {
      payment: pay,
      originCurrency: sellCurrency,
      originalAmount: origAmt,
      refundedAmount,
      remainingRefundable: Math.max(0, round2(origAmt - refundedAmount)),
      linkedRefundNumbers,
    };
  });
}

/**
 * Builds a complete 360-degree summary for a single customer, B2B agent, or vendor
 * record from the existing bookings, payments, documents, and leads datasets.
 */
export function buildParty360Summary(
  party: CrmPartyLike,
  allBookings: CrmBookingLike[],
  allPayments: CrmPaymentLike[],
  allDocuments: CrmDocumentLike[],
  allLeads: CrmLeadLike[] = [],
  segmentMap?: Record<string, string> | null
): Party360Summary {
  const segment = classifyPartySegment(party, segmentMap);
  const isVendor = segment === "vendor";
  const linkedBookings = allBookings
    .filter((b) => (isVendor ? b.vendorId === party.id : b.clientId === party.id))
    .sort((a, b) => String(b.invoiceDate || "").localeCompare(String(a.invoiceDate || "")));

  const bookingMap = new Map<number, CrmBookingLike>();
  for (const b of linkedBookings) bookingMap.set(b.id, b);

  const linkedPayments = allPayments.filter(
    (p) => p.partyId === party.id || (p.bookingId != null && bookingMap.has(p.bookingId))
  );

  const totalsMap = new Map<string, PartyCurrencyTotals>();
  const ensureCurrency = (ccy: string): PartyCurrencyTotals => {
    const key = String(ccy || "SAR").toUpperCase();
    let bucket = totalsMap.get(key);
    if (!bucket) {
      bucket = { currency: key, billed: 0, paid: 0, refunded: 0, outstanding: 0, hpp: 0, margin: 0 };
      totalsMap.set(key, bucket);
    }
    return bucket;
  };

  let activeBookings = 0;
  let cancelledBookings = 0;
  for (const b of linkedBookings) {
    const cancelled = String(b.status || "").toLowerCase() === "cancelled";
    if (cancelled) cancelledBookings += 1;
    else activeBookings += 1;
    if (cancelled) continue;
    const ccy = isVendor
      ? String(b.vendorCurrency || b.currency || "SAR").toUpperCase()
      : String(b.clientCurrency || b.currency || "SAR").toUpperCase();
    const bucket = ensureCurrency(ccy);
    const sellAmt = num(b.sell);
    const hppAmt = num(b.hpp);
    bucket.billed = round2(bucket.billed + (isVendor ? hppAmt : sellAmt));
    bucket.hpp = round2(bucket.hpp + hppAmt);
    if (String(b.clientCurrency || b.currency).toUpperCase() === String(b.vendorCurrency || b.currency).toUpperCase()) {
      bucket.margin = round2(bucket.margin + (sellAmt - hppAmt));
    }
  }

  let refundCount = 0;
  const transactions: PartyTransactionAuditRow[] = [];

  for (const p of linkedPayments) {
    const voided = isPaymentVoidedOrReversal(p);
    const isAdminFee = isRemittanceAdminFeePayment(p) || isAgentAdminFeeChargePayment(p);
    const isRefund = isClientRefundPayment(p) && p.direction === "out";
    const kind: PartyTransactionKind = voided
      ? "reversal"
      : isAdminFee
        ? "admin_fee"
        : isRefund
          ? "refund"
          : p.direction === "in"
            ? "pay_in"
            : "pay_out";
    if (isRefund && !voided) refundCount += 1;

    const bk = p.bookingId != null ? bookingMap.get(p.bookingId) : undefined;
    transactions.push({
      id: p.id,
      number: p.number,
      transactionDate: p.transactionDate,
      kind,
      direction: p.direction,
      bookingId: p.bookingId,
      bookingRef: bk?.reference || null,
      termin: p.termin,
      method: p.method,
      currency: String(p.currency || "SAR").toUpperCase(),
      amount: num(p.amount),
      baseAmount: num(p.baseAmount),
      approvalStatus: String(p.approvalStatus || "APPROVED").toUpperCase(),
      description: p.description,
      notes: p.notes || null,
      originalPaymentRef: isRefund ? extractOriginalPaymentRef(p.notes) : null,
      isVoidedOrReversal: voided,
    });

    if (voided || isAdminFee) continue;
    if (bk && String(bk.status || "").toLowerCase() === "cancelled") continue;

    const sideCurrency = bk
      ? isVendor
        ? String(bk.vendorCurrency || bk.currency || p.originCurrency || p.currency).toUpperCase()
        : String(bk.clientCurrency || bk.currency || p.originCurrency || p.currency).toUpperCase()
      : String(p.originCurrency || p.currency || "SAR").toUpperCase();
    const fallbackRate = bk ? resolveBookingOriginRate(bk, isVendor ? "out" : "in", linkedPayments) : num(p.originRate || p.actualRate) || 1;
    const conv = convertPaymentToOriginCurrency(
      {
        direction: p.direction,
        currency: p.currency,
        amount: p.amount,
        actualRate: p.actualRate,
        baseAmount: p.baseAmount,
        originCurrency: p.originCurrency || sideCurrency,
        originRate: p.originRate || fallbackRate,
        originAmount: p.originAmount,
      },
      sideCurrency,
      fallbackRate,
      bk ? num(isVendor ? bk.hpp : bk.sell) : undefined
    ).convertedAmount;

    const bucket = ensureCurrency(sideCurrency);
    if (isVendor) {
      if (p.direction === "out" && !isRefund) {
        bucket.paid = round2(bucket.paid + conv);
      }
    } else {
      if (p.direction === "in") {
        bucket.paid = round2(bucket.paid + conv);
      } else if (isRefund) {
        bucket.refunded = round2(bucket.refunded + conv);
      }
    }
  }

  for (const bucket of totalsMap.values()) {
    const netPaid = isVendor ? bucket.paid : bucket.paid - bucket.refunded;
    bucket.outstanding = Math.max(0, round2(bucket.billed - netPaid));
  }

  transactions.sort((a, b) => {
    const d = String(b.transactionDate || "").localeCompare(String(a.transactionDate || ""));
    if (d !== 0) return d;
    return b.id - a.id;
  });

  const linkedDocuments = allDocuments
    .filter((doc) => doc.partyId === party.id || bookingMap.has(doc.bookingId))
    .sort((a, b) => String(b.issueDate || "").localeCompare(String(a.issueDate || "")));

  const invoiceCount = linkedDocuments.filter((d) => String(d.documentType || "").toUpperCase() === "INVOICE").length;
  const receiptCount = linkedDocuments.filter((d) => String(d.documentType || "").toUpperCase() === "RECEIPT").length;
  const originLead = allLeads.find((l) => l.convertedPartyId === party.id) || null;

  return {
    party,
    segment,
    bookings: linkedBookings,
    documents: linkedDocuments,
    transactions,
    totalsByCurrency: Array.from(totalsMap.values()),
    totalBookings: linkedBookings.length,
    activeBookings,
    cancelledBookings,
    invoiceCount,
    receiptCount,
    refundCount,
    originLead,
  };
}
