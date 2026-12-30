import {
  addDays,
  buildActualPaymentTenorSnapshot,
  computeBookingSideProgress,
  computeHotelRoomQuantityAndPaxSummary,
  computeTenorSchedule,
  convertPaymentToOriginCurrency,
  extractPaymentTenorFromBooking,
  extractBookingContactPerson,
  extractBookingHcnResv,
  getDefaultManualRate,
  getServiceDisplayLabel,
  isAgentAdminFeeChargePayment,
  isLaSummaryMode,
  isOtherService,
  isPaymentPendingVendorDelivery,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
  isServiceKey,
  LA_COMPONENT_TYPE_LABELS,
  normalizeContactPersonName,
  normalizeContactPersonPhone,
  normalizeHcnResvNumber,
  formatTripTypeLabel,
  formatSeatClassLabel,
  resolveBookingOriginRate,
  resolveBookingSpecProfile,
  resolveCleanServiceItemName,
  sanitizeExternalPaymentMethod,
  sanitizeExternalText,
  stripServiceCompositionAndPrice,
  SERVICE_FORMULAS,
  normalizeBookingAdjustments,
  type BookingAdjustmentType,
  type DocumentAudience,
  type PaymentTenor,
  type PaymentTenorMilestone,
  type ServiceDetails,
} from "./calc.ts";

export type InvoiceCurrency = "SAR" | "USD" | "IDR";

export type InvoiceLine = {
  itemNo: string;
  description: string;
  quantity: number;
  unit: string;
  checkIn: string;
  checkOut: string;
  day: number;
  price: number;
  discount: number;
  lineTotal: number;
  /** When true (e.g. LA B2B Summary), lineTotal = qty × price × (1 - discount/100) without multiplying by day. */
  ignoreDayMultiplier?: boolean;
  /** Marks a line as a booking/invoice adjustment (penambahan / pengurangan biaya lain). */
  isAdjustment?: boolean;
  /** ADD increases total; DEDUCT preserves signed negative lineTotal. */
  adjustmentType?: BookingAdjustmentType;
};

export type InvoiceSnapshot = {
  invoiceDate: string;
  dueDate: string;
  currency: string;
  poNumber: string;
  refPo: string;
  customerName: string;
  customerCompany: string;
  customerCity: string;
  customerPoNote: string;
  sellerName: string;
  sellerLegalName: string;
  sellerRegistrationNumber: string;
  sellerTaxNumber: string;
  sellerAddress: string;
  sellerCity: string;
  sellerCountry: string;
  sellerPostalCode: string;
  sellerEmail: string;
  sellerPhone: string;
  sellerFax: string;
  sellerWebsite: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  iban: string;
  billToName: string;
  billToAddress: string;
  billToEmail: string;
  billToTaxNumber: string;
  bookingReference: string;
  hcnResvNumber?: string;
  service: string;
  lineItems: InvoiceLine[];
  subtotal: number;
  discount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  fxPair: InvoiceCurrency;
  fxRate: number;
  deposit: number;
  remaining: number;
  amountForeign: number;
  amountIdr: number;
  productDetail: string;
  terms: string;
  notes: string;
  importantNotice: string;
  terbilang: string;
  preparedBy: string;
  approvedBy: string;
  receivedBy: string;
  invoiceFooter: string;
  logoData?: string;
  stampData?: string;
  signatureData?: string;
  signerName?: string;
  signerRole?: string;
  signedAt?: string;
  paymentTenor?: PaymentTenor;
  manualExchangeRate?: number;
  grossAmount?: number;
  adminFeeAmount?: number;
  adminFeeIdr?: number;
  netAmount?: number;
  authorizedClientFees?: AuthorizedClientFeeLine[];
};

export type AuthorizedClientFeeLine = {
  id?: string;
  feeNumber?: string;
  description: string;
  currency: string;
  amount: number;
  fxRateToIdr: number;
  idrAmount: number;
  amountInInvoiceCurrency?: number;
  authorizationRef: string;
  evidenceRef: string;
};

export const DEFAULT_INVOICE_TERMS = [
  "Pembayaran DP minimal sesuai ketentuan termin yang disepakati.",
  "Pelunasan paling lambat H-15 sebelum tanggal keberangkatan / check-in.",
  "Deposit Non-refundable apabila terjadi pembatalan sepihak setelah konfirmasi.",
  "Pembayaran USD & SAR mengikuti nilai tukar / kurs acuan kontrak yang berlaku.",
  "Perubahan jadwal atau peserta mengikuti ketersediaan dan ketentuan penyedia layanan terkait.",
].join("\n");

export const DEFAULT_IMPORTANT_NOTICE = "DOKUMEN PENAGIHAN RESMI — MOHON CANTUMKAN NOMOR REFERENSI BOOKING PADA BERITA TRANSFER";
export const DEFAULT_PRODUCT_DETAIL = "Rincian layanan sesuai spesifikasi kontrak booking yang tertera pada tabel di atas.";

const UNITS = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan"];
function threeDigits(n: number): string {
  const ratus = Math.floor(n / 100);
  const puluh = Math.floor((n % 100) / 10);
  const satu = n % 10;
  const parts: string[] = [];
  if (ratus) parts.push(ratus === 1 ? "seratus" : `${UNITS[ratus]} ratus`);
  if (puluh === 1) parts.push(satu === 0 ? "sepuluh" : satu === 1 ? "sebelas" : `${UNITS[satu]} belas`);
  else {
    if (puluh) parts.push(`${UNITS[puluh]} puluh`);
    if (satu) parts.push(UNITS[satu]);
  }
  return parts.join(" ");
}

export function terbilangId(amount: number, currency = "IDR"): string {
  const cur = String(currency || "IDR").toUpperCase();
  const n = Math.round(Math.abs(Number(amount) || 0));
  if (!n) return cur === "USD" ? "Nol Dolar Amerika" : cur === "SAR" ? "Nol Riyal" : "Nol Rupiah";
  const scales = ["", "ribu", "juta", "miliar", "triliun"];
  const chunks: string[] = [];
  let rest = n;
  let scale = 0;
  while (rest > 0 && scale < scales.length) {
    const group = rest % 1000;
    if (group) {
      let words = threeDigits(group);
      if (scale === 1 && group === 1) words = "seribu";
      else if (scales[scale]) words = `${words} ${scales[scale]}`;
      chunks.unshift(words);
    }
    rest = Math.floor(rest / 1000);
    scale += 1;
  }
  const unit = cur === "USD" ? "Dolar Amerika" : cur === "SAR" ? "Riyal" : "Rupiah";
  const text = chunks.join(" ").replace(/\s+/g, " ").trim();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${unit}`;
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) return 0;
  const a = new Date(`${checkIn}T12:00:00`).getTime();
  const b = new Date(`${checkOut}T12:00:00`).getTime();
  const days = Math.round((b - a) / 86400000);
  return days > 0 ? days : 0;
}

export function computeLine(item: Partial<InvoiceLine>): InvoiceLine {
  const quantity = Math.max(0, Number(item.quantity) || 0);
  const day = Math.max(0, Number(item.day) || 0);
  const rawPrice = Number(item.price) || 0;
  const isDeduct = item.adjustmentType === "DEDUCT" || (item.isAdjustment === true && rawPrice < 0);
  const isAdd = item.adjustmentType === "ADD";
  const isAdjustment = item.isAdjustment === true || isDeduct || isAdd;
  const adjustmentType: BookingAdjustmentType | undefined = isDeduct
    ? "DEDUCT"
    : isAdd
      ? "ADD"
      : undefined;
  const price = isDeduct
    ? -Math.abs(rawPrice)
    : isAdjustment
      ? rawPrice
      : Math.max(0, rawPrice);
  const discount = isAdjustment ? 0 : Math.min(100, Math.max(0, Number(item.discount) || 0));
  const ignoreDayMultiplier = item.ignoreDayMultiplier === true || isAdjustment;
  const multiplier = ignoreDayMultiplier ? quantity : (day || 1) * quantity;
  const lineTotal = Math.round(multiplier * price * (1 - discount / 100) * 100) / 100;
  return {
    itemNo: String(item.itemNo || "").trim().slice(0, 40),
    description: String(item.description || "").trim().slice(0, 240),
    quantity, unit: String(item.unit || "").trim().slice(0, 40),
    checkIn: /^\d{4}-\d{2}-\d{2}$/.test(String(item.checkIn || "")) ? String(item.checkIn) : "",
    checkOut: /^\d{4}-\d{2}-\d{2}$/.test(String(item.checkOut || "")) ? String(item.checkOut) : "",
    day, price, discount, lineTotal,
    ...(ignoreDayMultiplier ? { ignoreDayMultiplier: true } : {}),
    ...(isAdjustment ? { isAdjustment: true } : {}),
    ...(adjustmentType ? { adjustmentType } : {}),
  };
}

export function normalizeInvoiceCurrency(rawCurrency?: unknown): InvoiceCurrency {
  const upper = String(rawCurrency || "SAR").toUpperCase();
  if (upper === "USD") return "USD";
  if (upper === "IDR") return "IDR";
  return "SAR";
}

export function computeInvoiceTotals(lines: InvoiceLine[], fxPair: InvoiceCurrency, fxRate: number, deposit: number) {
  const subtotal = Math.round(lines.reduce((sum, line) => sum + line.lineTotal, 0) * 100) / 100;
  const isIdr = fxPair === "IDR";
  const rate = isIdr ? 1 : Math.max(0, Number(fxRate) || 0);
  const amountForeign = subtotal;
  const amountIdr = isIdr
    ? Math.round(amountForeign * 100) / 100
    : rate > 0
      ? Math.round(amountForeign * rate * 100) / 100
      : amountForeign;
  const depositSafe = Math.min(Math.max(0, Number(deposit) || 0), amountIdr);
  const remaining = Math.round((amountIdr - depositSafe) * 100) / 100;
  return { subtotal, discount: 0, taxRate: 0, taxAmount: 0, total: amountIdr, fxPair, fxRate: rate, deposit: depositSafe, remaining, amountForeign, amountIdr };
}

/**
 * Allocates cumulative paid amount sequentially across tenor milestones so milestone badges
 * reflect actual progressive payment fulfillment instead of checking only single-row thresholds.
 */
export function allocateTenorMilestones(
  milestones: PaymentTenorMilestone[] | undefined,
  totalPaidAmount: number,
  compareInIdr: boolean,
  fallbackRate = 1
): Array<PaymentTenorMilestone & { targetAmount: number; paidPortion: number; isPaid: boolean; isPartial: boolean }> {
  if (!Array.isArray(milestones) || milestones.length === 0) return [];
  let remainingPool = Math.max(0, Number(totalPaidAmount) || 0);
  const tolerance = compareInIdr ? 1 : 0.01;
  return milestones.map((m) => {
    const rate = m.manualRate || fallbackRate || 1;
    const targetAmount = compareInIdr
      ? (m.amountBaseIdr || Math.round((Number(m.amountOriginal) || 0) * rate))
      : (Number(m.amountOriginal) || 0);
    const paidPortion = Math.min(targetAmount, remainingPool);
    remainingPool = Math.max(0, remainingPool - paidPortion);
    const isPaid = targetAmount > 0 && paidPortion + tolerance >= targetAmount;
    const isPartial = !isPaid && paidPortion > tolerance;
    return {
      ...m,
      targetAmount,
      paidPortion,
      isPaid,
      isPartial,
    };
  });
}

export function xmlEscape(value: unknown) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function normalizeInvoice(raw: Record<string, unknown>): InvoiceSnapshot {
  const text = (value: unknown, fallback = "") => String(value ?? fallback);
  const fxPair = normalizeInvoiceCurrency(raw.fxPair || raw.currency);
  const rawLines = Array.isArray(raw.lineItems) ? raw.lineItems as Record<string, unknown>[] : [];
  const lines = rawLines.map((item, index) => computeLine({
    itemNo: String(item.itemNo || index + 1),
    description: String(item.description || ""),
    quantity: Number(item.quantity ?? item.qty),
    unit: String(item.unit || ""),
    checkIn: String(item.checkIn || ""),
    checkOut: String(item.checkOut || ""),
    day: Number(item.day),
    price: Number(item.price ?? item.unitPrice),
    discount: Number(item.discount),
    ignoreDayMultiplier: item.ignoreDayMultiplier === true,
    isAdjustment: item.isAdjustment === true,
    adjustmentType: item.adjustmentType === "DEDUCT" ? "DEDUCT" : item.adjustmentType === "ADD" ? "ADD" : undefined,
  }));
  const rawRate = fxPair === "IDR" ? 1 : (Number(raw.fxRate) || Number(raw.manualExchangeRate) || 0);
  const rawAuthFees = Array.isArray(raw.authorizedClientFees)
    ? (raw.authorizedClientFees as Record<string, unknown>[]).map((f) => {
        const feeCcy = String(f.currency || fxPair).toUpperCase();
        const feeAmt = Math.max(0, Number(f.amount) || 0);
        const feeRate = feeCcy === "IDR" ? 1 : Math.max(0, Number(f.fxRateToIdr ?? f.fxRate) || 1);
        const feeIdr = Math.max(0, Number(f.idrAmount) || Math.round(feeAmt * feeRate));
        const inInvCcy =
          f.amountInInvoiceCurrency !== undefined
            ? Math.max(0, Number(f.amountInInvoiceCurrency) || 0)
            : feeCcy === fxPair
              ? feeAmt
              : fxPair === "IDR"
                ? feeIdr
                : rawRate > 0
                  ? Math.round((feeIdr / rawRate) * 100) / 100
                  : feeAmt;
        return {
          id: f.id ? String(f.id) : undefined,
          feeNumber: f.feeNumber ? String(f.feeNumber) : undefined,
          description: String(f.description || "Biaya Admin Terotorisasi"),
          currency: feeCcy,
          amount: feeAmt,
          fxRateToIdr: feeRate,
          idrAmount: feeIdr,
          amountInInvoiceCurrency: inInvCcy,
          authorizationRef: String(f.authorizationRef || f.clientAuthRef || ""),
          evidenceRef: String(f.evidenceRef || ""),
        } satisfies AuthorizedClientFeeLine;
      }).filter((f) => f.amount > 0 && Boolean(f.authorizationRef))
    : [];

  const totals = computeInvoiceTotals(lines, fxPair, rawRate, Number(raw.deposit) || 0);
  const explicitTotal = Number(raw.amountIdr ?? raw.total);
  const baseSubtotalForeign = totals.subtotal;
  const baseSubtotalIdr = lines.length > 0 ? totals.amountIdr : (Number.isFinite(explicitTotal) && explicitTotal > 0 ? explicitTotal : totals.amountIdr);
  const adminFeeAmount = Math.round(rawAuthFees.reduce((s, f) => s + (f.amountInInvoiceCurrency ?? f.amount), 0) * 100) / 100;
  const adminFeeIdr = Math.round(rawAuthFees.reduce((s, f) => s + f.idrAmount, 0));
  const netForeign = Math.round((baseSubtotalForeign + adminFeeAmount) * 100) / 100;
  const finalAmountIdr = Math.round(baseSubtotalIdr + adminFeeIdr);
  const finalDeposit = Math.min(Math.max(0, Number(raw.deposit) || 0), finalAmountIdr);
  const finalRemaining = Math.max(0, Math.round((finalAmountIdr - finalDeposit) * 100) / 100);
  return {
    invoiceDate: text(raw.invoiceDate), dueDate: text(raw.dueDate || raw.invoiceDate), currency: fxPair,
    poNumber: text(raw.poNumber), refPo: text(raw.refPo || raw.bookingReference),
    customerName: text(raw.customerName || raw.billToName), customerCompany: text(raw.customerCompany), customerCity: text(raw.customerCity), customerPoNote: text(raw.customerPoNote),
    sellerName: text(raw.sellerName), sellerLegalName: text(raw.sellerLegalName), sellerRegistrationNumber: text(raw.sellerRegistrationNumber), sellerTaxNumber: text(raw.sellerTaxNumber),
    sellerAddress: text(raw.sellerAddress), sellerCity: text(raw.sellerCity), sellerCountry: text(raw.sellerCountry), sellerPostalCode: text(raw.sellerPostalCode),
    sellerEmail: text(raw.sellerEmail), sellerPhone: text(raw.sellerPhone), sellerFax: text(raw.sellerFax), sellerWebsite: text(raw.sellerWebsite),
    bankName: text(raw.bankName), bankAccountName: text(raw.bankAccountName), bankAccountNumber: text(raw.bankAccountNumber), iban: text(raw.iban),
    billToName: text(raw.billToName), billToAddress: text(raw.billToAddress), billToEmail: text(raw.billToEmail), billToTaxNumber: text(raw.billToTaxNumber),
    bookingReference: text(raw.bookingReference),
    hcnResvNumber: normalizeHcnResvNumber(raw.hcnResvNumber) || undefined,
    service: text(raw.service), lineItems: lines,
    ...totals,
    grossAmount: baseSubtotalForeign,
    adminFeeAmount,
    adminFeeIdr,
    netAmount: netForeign,
    authorizedClientFees: rawAuthFees,
    amountForeign: netForeign,
    total: finalAmountIdr,
    amountIdr: finalAmountIdr,
    deposit: finalDeposit,
    remaining: finalRemaining,
    productDetail: text(raw.productDetail, DEFAULT_PRODUCT_DETAIL), terms: text(raw.terms, DEFAULT_INVOICE_TERMS), notes: text(raw.notes),
    importantNotice: text(raw.importantNotice, DEFAULT_IMPORTANT_NOTICE),
    terbilang: text(
      raw.terbilang,
      (() => {
        const depositOrig = fxPair === "IDR" ? finalDeposit : (rawRate > 0 ? Math.round((finalDeposit / rawRate) * 100) / 100 : 0);
        const remainingOrig = fxPair === "IDR" ? finalRemaining : Math.max(0, Math.round((netForeign - depositOrig) * 100) / 100);
        return remainingOrig <= 0
          ? `${terbilangId(0, fxPair)} (Lunas)`
          : terbilangId(remainingOrig, fxPair);
      })()
    ),
    preparedBy: text(raw.preparedBy), approvedBy: text(raw.approvedBy), receivedBy: text(raw.receivedBy), invoiceFooter: text(raw.invoiceFooter),
    logoData: typeof raw.logoData === "string" ? raw.logoData : undefined,
    stampData: typeof raw.stampData === "string" ? raw.stampData : undefined,
    signatureData: typeof raw.signatureData === "string" ? raw.signatureData : undefined,
    signerName: typeof raw.signerName === "string" ? raw.signerName : undefined,
    signerRole: typeof raw.signerRole === "string" ? raw.signerRole : undefined,
    signedAt: typeof raw.signedAt === "string" ? raw.signedAt : undefined,
    paymentTenor: raw.paymentTenor && typeof raw.paymentTenor === "object" ? (raw.paymentTenor as PaymentTenor) : undefined,
    manualExchangeRate: Number(raw.manualExchangeRate) || (rawRate > 0 ? rawRate : undefined),
  };
}

export function invoiceToXls(invoice: InvoiceSnapshot, documentNumber: string) {
  const headers = ["NO", "ITEM # / DESCRIPTION", "QTY", "UNIT", "EST. CHECK IN", "EST. CHECK OUT", "DAY", "PRICE", "DISC. %", "LINE TOTAL"];
  const rows = invoice.lineItems.map((line, i) => [
    i + 1, line.description, line.quantity, line.unit, line.checkIn, line.checkOut, line.day, line.price, line.discount, line.lineTotal,
  ]);
  const meta = [
    ["COMPANY", invoice.sellerName],
    ["LEGAL ENTITY", invoice.sellerLegalName || invoice.sellerName],
    ["ADDRESS", [invoice.sellerAddress, invoice.sellerCity, invoice.sellerPostalCode, invoice.sellerCountry].filter(Boolean).join(", ")],
    ["PHONE / EMAIL", [invoice.sellerPhone, invoice.sellerEmail].filter(Boolean).join(" · ")],
    ["TAX ID / NPWP", invoice.sellerTaxNumber || "-"],
    ["BANK ACCOUNT", `${invoice.bankName} - A.N ${invoice.bankAccountName} - NO REK: ${invoice.bankAccountNumber}`],
    ["INVOICE #", documentNumber],
    ["DATE", invoice.invoiceDate],
    ["EXPIRATION", invoice.dueDate],
    ["CUSTOMER", invoice.customerName || invoice.billToName],
    ["COMPANY / TRAVEL", invoice.customerCompany],
    ["CITY", invoice.customerCity],
    ["PO", invoice.poNumber],
    ["BOOKING", invoice.bookingReference],
    ["HCN / RESV NO.", invoice.hcnResvNumber || "-"],
    ["PRODUCT DETAIL", invoice.productDetail],
    [`RATE ${invoice.fxPair} -> IDR`, invoice.fxRate],
    ["DEPOSIT / DP IDR", invoice.deposit],
    ["SISA PEMBAYARAN IDR", invoice.remaining],
    [`JUMLAH HARUS DIBAYAR (${invoice.fxPair})`, invoice.amountForeign],
    ["JUMLAH HARUS DIBAYAR (IDR)", invoice.amountIdr],
    ["TERBILANG", invoice.terbilang],
    ["E-SIGNATURE", invoice.signatureData ? `DIGITALLY SIGNED BY ${invoice.approvedBy || invoice.signerName || "AUTHORIZED FINANCE"}` : (invoice.approvedBy ? `Approved by ${invoice.approvedBy}` : "Pending Approval")],
  ];
  const cellXml = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) {
      return `<Cell><Data ss:Type="Number">${value}</Data></Cell>`;
    }
    const raw = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(raw) && raw !== "-" ? `'${raw}` : raw;
    return `<Cell><Data ss:Type="String">${xmlEscape(safe)}</Data></Cell>`;
  };
  const rowXml = (values: unknown[]) => `<Row>${values.map(cellXml).join("")}</Row>`;
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Invoice"><Table>${meta.map((row) => rowXml(row)).join("")}${rowXml([])}${rowXml(headers)}${rows.map(rowXml).join("")}</Table></Worksheet></Workbook>`;
}

/* ==========================================================================
   CONFIRMATION LETTER (CL) DATA MODEL & HELPERS
   ========================================================================== */

export type ClHotelItem = {
  city: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  durationNights: number;
  roomType?: string;
  mealPlan?: string;
};

export type ClServiceItem = {
  category: string;
  name: string;
  startDate?: string;
  endDate?: string;
  qtyLabel: string;
  confirmationCode?: string;
  notes?: string;
};

export type ClItineraryItem = {
  date: string;
  time?: string;
  activity: string;
};

export type ConfirmationLetterSnapshot = {
  documentNumber: string;
  letterDate: string;
  bookingReference: string;
  hcnResvNumber?: string;
  serviceType?: string;
  groupName: string;
  quantitySummary?: string;
  paxCount: number;
  adultPax: number;
  childPax: number;
  infantPax: number;
  programDuration: string;
  departureDate: string;
  returnDate: string;
  airlineCarrier: string;
  flightDeparture: string;
  flightReturn: string;
  clientName: string;
  clientCompany: string;
  clientPic: string;
  clientPhone: string;
  clientCity: string;
  hotels: ClHotelItem[];
  serviceItems?: ClServiceItem[];
  transportRoute: string;
  transportType: string;
  tripType?: string;
  seatClass?: string;
  itinerary: ClItineraryItem[];
  trainHhr: string;
  visaInfo: string;
  totalAmount: number;
  depositAmount: number;
  balanceDue: number;
  currency: string;
  paymentDeadline: string;
  notes: string;
  terms: string[];
  sellerName: string;
  sellerLegalName: string;
  sellerAddress: string;
  sellerCity: string;
  sellerPhone: string;
  sellerEmail: string;
  sellerWebsite: string;
  sellerLicenseNumber: string;
  logoData?: string;
  stampData?: string;
  signatureData?: string;
  signerName?: string;
  signerRole?: string;
  signedAt?: string;
  paymentTenor?: PaymentTenor;
  manualExchangeRate?: number;
};

export const DEFAULT_CL_TERMS = [
  "Konfirmasi ini berlaku sebagai kesepakatan resmi penyediaan akomodasi dan layanan perjalanan sesuai spesifikasi di atas.",
  "Data peserta / manifest / rooming list wajib diserahkan sesuai jadwal operasional yang disepakati.",
  "Pelunasan sisa pembayaran wajib diselesaikan sebelum tanggal jatuh tempo atau sebelum tanggal layanan dimulai.",
  "Perubahan jadwal, unit, atau pembatalan mengikuti ketentuan dan kebijakan penalty dari penyedia layanan terkait.",
];

export function normalizeConfirmationLetter(raw: Record<string, unknown>): ConfirmationLetterSnapshot {
  const text = (value: unknown, fallback = "") => String(value ?? fallback);
  const num = (value: unknown, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  const rawHotels = Array.isArray(raw.hotels) ? raw.hotels : [];
  const hotels: ClHotelItem[] = rawHotels.map((h: any) => ({
    city: text(h.city, "-"),
    hotelName: text(h.hotelName, "-"),
    checkIn: text(h.checkIn, ""),
    checkOut: text(h.checkOut, ""),
    durationNights: num(h.durationNights, 0),
    roomType: text(h.roomType, "-"),
    mealPlan: text(h.mealPlan, "Sesuai Paket"),
  }));

  const rawServiceItems = Array.isArray(raw.serviceItems) ? raw.serviceItems : [];
  const serviceItems: ClServiceItem[] = rawServiceItems.map((item: any) => ({
    category: text(item.category, "Layanan"),
    name: text(item.name, "-"),
    startDate: item.startDate ? text(item.startDate) : undefined,
    endDate: item.endDate ? text(item.endDate) : undefined,
    qtyLabel: text(item.qtyLabel, "-"),
    confirmationCode: item.confirmationCode ? text(item.confirmationCode) : undefined,
    notes: item.notes ? text(item.notes) : undefined,
  }));

  const rawItin = Array.isArray(raw.itinerary) ? raw.itinerary : [];
  const itinerary: ClItineraryItem[] = rawItin.map((item: any) => ({
    date: text(item.date, ""),
    time: text(item.time, ""),
    activity: text(item.activity, ""),
  }));

  const rawTerms = Array.isArray(raw.terms)
    ? raw.terms.map((t: unknown) => String(t)).filter(Boolean)
    : DEFAULT_CL_TERMS;

  const total = num(raw.totalAmount, 0);
  const deposit = num(raw.depositAmount, 0);
  const balance = Math.max(0, Math.round((total - deposit) * 100) / 100);
  const paxCount = num(raw.paxCount, 0);

  return {
    documentNumber: text(raw.documentNumber, "CL-2026-001"),
    letterDate: text(raw.letterDate, new Date().toISOString().slice(0, 10)),
    bookingReference: text(raw.bookingReference, "-"),
    hcnResvNumber: normalizeHcnResvNumber(raw.hcnResvNumber) || undefined,
    serviceType: typeof raw.serviceType === "string" && raw.serviceType ? raw.serviceType : undefined,
    groupName:
      stripServiceCompositionAndPrice(text(raw.groupName, "KONFIRMASI LAYANAN BOOKING")) ||
      text(raw.groupName, "KONFIRMASI LAYANAN BOOKING"),
    quantitySummary: typeof raw.quantitySummary === "string" && raw.quantitySummary ? raw.quantitySummary : undefined,
    paxCount,
    adultPax: num(raw.adultPax, paxCount),
    childPax: num(raw.childPax, 0),
    infantPax: num(raw.infantPax, 0),
    programDuration: text(raw.programDuration, ""),
    departureDate: text(raw.departureDate, ""),
    returnDate: text(raw.returnDate, ""),
    airlineCarrier: text(raw.airlineCarrier, ""),
    flightDeparture: text(raw.flightDeparture, ""),
    flightReturn: text(raw.flightReturn, ""),
    clientName: text(raw.clientName, "-"),
    clientCompany: text(raw.clientCompany, "-"),
    clientPic: text(raw.clientPic, "-"),
    clientPhone: text(raw.clientPhone, "-"),
    clientCity: text(raw.clientCity, "-"),
    hotels,
    serviceItems: serviceItems.length ? serviceItems : undefined,
    transportRoute: text(raw.transportRoute, ""),
    transportType: text(raw.transportType, ""),
    tripType: typeof raw.tripType === "string" && raw.tripType ? raw.tripType : undefined,
    seatClass: typeof raw.seatClass === "string" && raw.seatClass ? raw.seatClass : undefined,
    itinerary,
    trainHhr: text(raw.trainHhr, ""),
    visaInfo: text(raw.visaInfo, ""),
    totalAmount: total,
    depositAmount: deposit,
    balanceDue: raw.balanceDue !== undefined ? num(raw.balanceDue, balance) : balance,
    currency: text(raw.currency, "IDR"),
    paymentDeadline: text(raw.paymentDeadline, ""),
    notes: text(raw.notes, "Fasilitas dan jadwal sesuai data booking yang terkonfirmasi."),
    terms: rawTerms,
    sellerName: text(raw.sellerName, "TAMIMA HAJJ & UMRAH SERVICE"),
    sellerLegalName: text(raw.sellerLegalName, "PT TAMIMA TOUR & TRAVEL"),
    sellerAddress: text(raw.sellerAddress, ""),
    sellerCity: text(raw.sellerCity, "Jakarta"),
    sellerPhone: text(raw.sellerPhone, ""),
    sellerEmail: text(raw.sellerEmail, ""),
    sellerWebsite: text(raw.sellerWebsite, ""),
    sellerLicenseNumber: text(raw.sellerLicenseNumber, ""),
    logoData: typeof raw.logoData === "string" ? raw.logoData : undefined,
    stampData: typeof raw.stampData === "string" ? raw.stampData : undefined,
    signatureData: typeof raw.signatureData === "string" ? raw.signatureData : undefined,
    signerName: typeof raw.signerName === "string" ? raw.signerName : undefined,
    signerRole: typeof raw.signerRole === "string" ? raw.signerRole : undefined,
    signedAt: typeof raw.signedAt === "string" ? raw.signedAt : undefined,
    paymentTenor: raw.paymentTenor && typeof raw.paymentTenor === "object" ? (raw.paymentTenor as PaymentTenor) : undefined,
    manualExchangeRate: Number(raw.manualExchangeRate) || undefined,
  };
}

/* ==========================================================================
   RESERVATION VOUCHER DATA MODEL & HELPERS (STRICTLY NO PRICE / FINANCIAL DATA)
   ========================================================================== */

export type ReservationVoucherSnapshot = {
  documentNumber: string;
  voucherDate: string;
  bookingReference: string;
  hcnResvNumber?: string;
  serviceType?: string;
  groupName: string;
  description: string;
  quantitySummary?: string;
  paxCount: number;
  programDuration: string;
  checkInDate: string;
  checkOutDate: string;
  startEta?: string;
  endEtd?: string;
  contactPersonName: string;
  contactPersonPhone: string;
  guestOrAgencyName: string;
  guestOrAgencyCompany: string;
  guestOrAgencyCity: string;
  recipientAudience?: "AGENT" | "VENDOR";
  supplierName?: string;
  supplierCity?: string;
  hotels: ClHotelItem[];
  serviceItems?: ClServiceItem[];
  airlineCarrier?: string;
  flightDeparture?: string;
  flightReturn?: string;
  transportType?: string;
  transportRoute?: string;
  tripType?: string;
  seatClass?: string;
  trainHhr?: string;
  visaInfo?: string;
  notes: string;
  terms: string[];
  sellerName: string;
  sellerLegalName: string;
  sellerAddress: string;
  sellerCity: string;
  sellerPhone: string;
  sellerEmail: string;
  sellerWebsite: string;
  sellerLicenseNumber: string;
  logoData?: string;
  stampData?: string;
  signatureData?: string;
  signerName?: string;
  signerRole?: string;
  signedAt?: string;
};

export const DEFAULT_VOUCHER_TERMS = [
  "Harap tunjukkan Voucher Reservasi ini beserta nomor HCN / RESV dan identitas resmi (Paspor / ID) saat proses check-in atau penggunaan layanan.",
  "Voucher ini merupakan bukti reservasi operasional resmi dan tidak mencantumkan rincian harga ataupun nilai transaksi.",
  "Untuk koordinasi kedatangan, penjemputan, rooming list, atau perubahan jadwal di lapangan, silakan hubungi Contact Person yang tercantum.",
  "Check-in / check-out dan pemanfaatan fasilitas mengikuti ketentuan operasional penyedia layanan terkait.",
];

export function normalizeReservationVoucher(raw: Record<string, unknown>): ReservationVoucherSnapshot {
  const text = (value: unknown, fallback = "") => String(value ?? fallback);
  const num = (value: unknown, fallback = 0) => {
    const v = Number(value);
    return Number.isFinite(v) ? v : fallback;
  };

  const rawHotels = Array.isArray(raw.hotels) ? raw.hotels : [];
  const hotels: ClHotelItem[] = rawHotels.map((h: any) => ({
    city: text(h.city, "-"),
    hotelName: text(h.hotelName, "-"),
    checkIn: text(h.checkIn, ""),
    checkOut: text(h.checkOut, ""),
    durationNights: num(h.durationNights, 0),
    roomType: text(h.roomType, "-"),
    mealPlan: text(h.mealPlan, "Sesuai Paket"),
  }));

  const rawServiceItems = Array.isArray(raw.serviceItems) ? raw.serviceItems : [];
  const serviceItems: ClServiceItem[] = rawServiceItems.map((item: any) => ({
    category: text(item.category, "Layanan"),
    name: text(item.name, "-"),
    startDate: item.startDate ? text(item.startDate) : undefined,
    endDate: item.endDate ? text(item.endDate) : undefined,
    qtyLabel: text(item.qtyLabel, "-"),
    confirmationCode: item.confirmationCode ? text(item.confirmationCode) : undefined,
    notes: item.notes ? text(item.notes) : undefined,
  }));

  const rawTerms = Array.isArray(raw.terms)
    ? raw.terms.map((t: unknown) => String(t)).filter(Boolean)
    : DEFAULT_VOUCHER_TERMS;

  return {
    documentNumber: text(raw.documentNumber, "VCH-2026-001"),
    voucherDate: text(raw.voucherDate, new Date().toISOString().slice(0, 10)),
    bookingReference: text(raw.bookingReference, "-"),
    hcnResvNumber: normalizeHcnResvNumber(raw.hcnResvNumber) || undefined,
    serviceType: typeof raw.serviceType === "string" && raw.serviceType ? raw.serviceType : undefined,
    groupName:
      stripServiceCompositionAndPrice(text(raw.groupName, "VOUCHER RESERVASI LAYANAN")) ||
      text(raw.groupName, "VOUCHER RESERVASI LAYANAN"),
    description: text(raw.description, "-"),
    quantitySummary: typeof raw.quantitySummary === "string" && raw.quantitySummary ? raw.quantitySummary : undefined,
    paxCount: num(raw.paxCount, 0),
    programDuration: text(raw.programDuration, ""),
    checkInDate: text(raw.checkInDate, ""),
    checkOutDate: text(raw.checkOutDate, ""),
    startEta: typeof raw.startEta === "string" && raw.startEta ? raw.startEta : undefined,
    endEtd: typeof raw.endEtd === "string" && raw.endEtd ? raw.endEtd : undefined,
    contactPersonName: normalizeContactPersonName(raw.contactPersonName),
    contactPersonPhone: normalizeContactPersonPhone(raw.contactPersonPhone),
    guestOrAgencyName: text(raw.guestOrAgencyName, "-"),
    guestOrAgencyCompany: text(raw.guestOrAgencyCompany, "-"),
    guestOrAgencyCity: text(raw.guestOrAgencyCity, "-"),
    recipientAudience: raw.recipientAudience === "VENDOR" ? "VENDOR" : "AGENT",
    supplierName:
      raw.recipientAudience === "VENDOR" && typeof raw.supplierName === "string" && raw.supplierName
        ? raw.supplierName
        : undefined,
    supplierCity:
      raw.recipientAudience === "VENDOR" && typeof raw.supplierCity === "string" && raw.supplierCity
        ? raw.supplierCity
        : undefined,
    hotels,
    serviceItems: serviceItems.length ? serviceItems : undefined,
    airlineCarrier: typeof raw.airlineCarrier === "string" && raw.airlineCarrier ? raw.airlineCarrier : undefined,
    flightDeparture: typeof raw.flightDeparture === "string" && raw.flightDeparture ? raw.flightDeparture : undefined,
    flightReturn: typeof raw.flightReturn === "string" && raw.flightReturn ? raw.flightReturn : undefined,
    transportType: typeof raw.transportType === "string" && raw.transportType ? raw.transportType : undefined,
    transportRoute: typeof raw.transportRoute === "string" && raw.transportRoute ? raw.transportRoute : undefined,
    tripType: typeof raw.tripType === "string" && raw.tripType ? raw.tripType : undefined,
    seatClass: typeof raw.seatClass === "string" && raw.seatClass ? raw.seatClass : undefined,
    trainHhr: typeof raw.trainHhr === "string" && raw.trainHhr ? raw.trainHhr : undefined,
    visaInfo: typeof raw.visaInfo === "string" && raw.visaInfo ? raw.visaInfo : undefined,
    notes: text(raw.notes, "Voucher reservasi resmi. Tunjukkan dokumen ini bersama nomor HCN/RESV saat check-in."),
    terms: rawTerms,
    sellerName: text(raw.sellerName, "TAMIMA HAJJ & UMRAH SERVICE"),
    sellerLegalName: text(raw.sellerLegalName, "PT TAMIMA TOUR & TRAVEL"),
    sellerAddress: text(raw.sellerAddress, ""),
    sellerCity: text(raw.sellerCity, "Jakarta"),
    sellerPhone: text(raw.sellerPhone, ""),
    sellerEmail: text(raw.sellerEmail, ""),
    sellerWebsite: text(raw.sellerWebsite, ""),
    sellerLicenseNumber: text(raw.sellerLicenseNumber, ""),
    logoData: typeof raw.logoData === "string" ? raw.logoData : undefined,
    stampData: typeof raw.stampData === "string" ? raw.stampData : undefined,
    signatureData: typeof raw.signatureData === "string" ? raw.signatureData : undefined,
    signerName: typeof raw.signerName === "string" ? raw.signerName : undefined,
    signerRole: typeof raw.signerRole === "string" ? raw.signerRole : undefined,
    signedAt: typeof raw.signedAt === "string" ? raw.signedAt : undefined,
  };
}

/* ==========================================================================
   CASH RECEIPT (KWITANSI) DATA MODEL & HELPERS
   ========================================================================== */

export function applyVoucherAudienceIsolation(
  voucher: ReservationVoucherSnapshot,
  audience: "AGENT" | "VENDOR",
  vendorFallback?: { name?: string | null; city?: string | null }
): ReservationVoucherSnapshot {
  if (audience === "VENDOR") {
    return {
      ...voucher,
      recipientAudience: "VENDOR",
      description: sanitizeExternalText(voucher.description, "VENDOR") || voucher.description,
      notes: sanitizeExternalText(voucher.notes, "VENDOR") || voucher.notes,
      guestOrAgencyName: "Tamu / Grup Terkonfirmasi",
      guestOrAgencyCompany: voucher.sellerName || "Tamima Operations",
      guestOrAgencyCity: voucher.sellerCity || "-",
      supplierName: vendorFallback?.name || voucher.supplierName || undefined,
      supplierCity: vendorFallback?.city || voucher.supplierCity || undefined,
    };
  }
  return {
    ...voucher,
    recipientAudience: "AGENT",
    description: sanitizeExternalText(voucher.description, "AGENT") || voucher.description,
    notes: sanitizeExternalText(voucher.notes, "AGENT") || voucher.notes,
    supplierName: undefined,
    supplierCity: undefined,
  };
}

export type CashReceiptSnapshot = {
  receiptNumber: string;
  receiptDate: string;
  receiptDirection?: "in" | "out";
  receivedFrom: string;
  receivedFromCompany: string;
  receivedFromPic: string;
  amount: number;
  currency: string;
  amountInWords: string;
  forPayment: string;
  bookingReference: string;
  hcnResvNumber?: string;
  invoiceNumber: string;
  paymentMethod: "CASH" | "BANK_TRANSFER" | "GIRO" | string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  paymentTermin: string;
  totalBill: number;
  paidAmount: number;
  balanceDue: number;
  sellerName: string;
  sellerLegalName: string;
  sellerAddress: string;
  sellerPhone: string;
  sellerCity: string;
  logoData?: string;
  stampData?: string;
  signatureData?: string;
  signerName?: string;
  signerRole?: string;
  signedAt?: string;
  notes: string;
  paymentTenorMilestone?: string;
  manualRate?: number;
  bookingManualRate?: number;
  grossAmount?: number;
  adminFeeAmount?: number;
  netAmount?: number;
  grossIdrAmount?: number;
  adminFeeIdrAmount?: number;
  netIdrAmount?: number;
  feeBearer?: string;
  evidenceRef?: string;
  authorizedClientFees?: AuthorizedClientFeeLine[];
};

export function normalizeCashReceipt(raw: Record<string, unknown>): CashReceiptSnapshot {
  const text = (value: unknown, fallback = "") => String(value ?? fallback);
  const num = (value: unknown, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  const amount = num(raw.amount, 0);
  const currency = text(raw.currency, "IDR").toUpperCase();
  const explicitWords = typeof raw.amountInWords === "string" ? raw.amountInWords.trim() : "";
  const words = explicitWords || terbilangId(amount, currency);
  const effRate = currency === "IDR" ? 1 : (num(raw.manualRate, 0) || num(raw.actualRate, 0) || num(raw.bookingManualRate, 0) || 1);
  const grossAmount = raw.grossAmount !== undefined ? num(raw.grossAmount, amount) : amount;
  const adminFeeAmount = Math.max(0, num(raw.adminFeeAmount, 0));
  const netAmount = raw.netAmount !== undefined
    ? num(raw.netAmount, amount)
    : raw.receiptDirection === "out"
      ? Math.max(0, Math.round((grossAmount - adminFeeAmount) * 100) / 100)
      : Math.round((grossAmount + adminFeeAmount) * 100) / 100;
  const grossIdrAmount = raw.grossIdrAmount !== undefined ? num(raw.grossIdrAmount, 0) : Math.round(grossAmount * effRate);
  const adminFeeIdrAmount = raw.adminFeeIdrAmount !== undefined ? num(raw.adminFeeIdrAmount, 0) : Math.round(adminFeeAmount * effRate);
  const netIdrAmount = raw.netIdrAmount !== undefined ? num(raw.netIdrAmount, 0) : Math.round(netAmount * effRate);

  return {
    receiptNumber: text(raw.receiptNumber, "KWT-2026-001"),
    receiptDate: text(raw.receiptDate, new Date().toISOString().slice(0, 10)),
    receiptDirection: raw.receiptDirection === "out" ? "out" : "in",
    receivedFrom: text(raw.receivedFrom, "Bapak / Ibu Pelanggan"),
    receivedFromCompany: text(raw.receivedFromCompany, "-"),
    receivedFromPic: text(raw.receivedFromPic, "-"),
    amount,
    currency,
    amountInWords: words,
    forPayment: text(raw.forPayment, "Pembayaran Reservasi Layanan"),
    bookingReference: text(raw.bookingReference, "-"),
    hcnResvNumber: normalizeHcnResvNumber(raw.hcnResvNumber) || undefined,
    invoiceNumber: text(raw.invoiceNumber, "-"),
    paymentMethod: text(raw.paymentMethod, "BANK_TRANSFER"),
    bankName: text(raw.bankName, ""),
    bankAccountName: text(raw.bankAccountName, ""),
    bankAccountNumber: text(raw.bankAccountNumber, ""),
    paymentTermin: text(raw.paymentTermin, "Pembayaran Kas"),
    totalBill: num(raw.totalBill, amount),
    paidAmount: num(raw.paidAmount, amount),
    balanceDue: Math.max(0, num(raw.balanceDue, 0)),
    sellerName: text(raw.sellerName, "TAMIMA HAJJ & UMRAH SERVICE"),
    sellerLegalName: text(raw.sellerLegalName, "PT TAMIMA TOUR & TRAVEL"),
    sellerAddress: text(raw.sellerAddress, ""),
    sellerPhone: text(raw.sellerPhone, ""),
    sellerCity: text(raw.sellerCity, "Jakarta"),
    logoData: typeof raw.logoData === "string" ? raw.logoData : undefined,
    stampData: typeof raw.stampData === "string" ? raw.stampData : undefined,
    signatureData: typeof raw.signatureData === "string" ? raw.signatureData : undefined,
    signerName: typeof raw.signerName === "string" ? raw.signerName : undefined,
    signerRole: typeof raw.signerRole === "string" ? raw.signerRole : undefined,
    signedAt: typeof raw.signedAt === "string" ? raw.signedAt : undefined,
    notes: text(raw.notes, "Pembayaran melalui transfer bank sah setelah dana efektif masuk ke rekening perusahaan."),
    paymentTenorMilestone: typeof raw.paymentTenorMilestone === "string" ? raw.paymentTenorMilestone : undefined,
    manualRate: Number(raw.manualRate) || Number(raw.actualRate) || undefined,
    bookingManualRate: Number(raw.bookingManualRate) || undefined,
    grossAmount,
    adminFeeAmount,
    netAmount,
    grossIdrAmount,
    adminFeeIdrAmount,
    netIdrAmount,
    feeBearer: typeof raw.feeBearer === "string" ? raw.feeBearer : undefined,
    evidenceRef: typeof raw.evidenceRef === "string" ? raw.evidenceRef : undefined,
    authorizedClientFees: Array.isArray(raw.authorizedClientFees)
      ? (raw.authorizedClientFees as AuthorizedClientFeeLine[])
      : undefined,
  };
}

/* ==========================================================================
   UNIFIED BOOKING & PAYMENT -> INVOICE / CL / KWITANSI BUILDERS
   ========================================================================== */

export interface BookingLike {
  id?: number;
  reference: string;
  service: string;
  description: string;
  clientId?: number | null;
  vendorId?: number | null;
  currency: string;
  clientCurrency?: string | null;
  vendorCurrency?: string | null;
  sell: string | number;
  hpp?: string | number | null;
  serviceDetails?: string | null;
  invoiceDate: string;
  status?: string;
}

export interface PaymentLike {
  id?: number;
  number?: string;
  direction: string;
  transactionDate?: string;
  partyId?: number | null;
  bookingId?: number | null;
  description?: string | null;
  currency: string;
  amount: string | number;
  actualRate?: string | number | null;
  baseAmount?: string | number | null;
  originCurrency?: string | null;
  originRate?: string | number | null;
  originAmount?: string | number | null;
  method?: string | null;
  termin?: number | null;
  notes?: string | null;
  approvalStatus?: string | null;
}

export interface PartyLike {
  id?: number;
  name?: string | null;
  kind?: string | null;
  code?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  taxNumber?: string | null;
  picName?: string | null;
  picRole?: string | null;
  picPhone?: string | null;
  picEmail?: string | null;
  billingAddress?: string | null;
  paymentTerms?: number | null;
  bankName?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
}

export interface CompanyLike {
  companyName?: string;
  legalName?: string;
  registrationNumber?: string;
  taxNumber?: string;
  address?: string;
  city?: string;
  country?: string;
  postalCode?: string;
  email?: string;
  phone?: string;
  fax?: string;
  website?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  iban?: string;
  invoiceFooter?: string;
  productDetail?: string;
  termsText?: string;
  importantNotice?: string;
  logoData?: string;
  stampData?: string;
  signatureData?: string;
  signerName?: string;
  signerRole?: string;
}

export function safeParseServiceDetails(raw?: string | null): ServiceDetails | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as ServiceDetails) : null;
  } catch {
    return null;
  }
}

function paymentToIdr(p: PaymentLike, fallbackCurrency: string, fallbackRate: number): number {
  const explicitBase = Number(p.baseAmount);
  if (Number.isFinite(explicitBase) && explicitBase > 0) return explicitBase;
  const pCur = String(p.currency || fallbackCurrency || "IDR").toUpperCase();
  const rate = Number(p.actualRate) > 0
    ? Number(p.actualRate)
    : pCur === "IDR"
      ? 1
      : pCur === fallbackCurrency
        ? fallbackRate
        : getDefaultManualRate(pCur);
  return Math.round((Number(p.amount) || 0) * rate * 100) / 100;
}

function paymentToTargetCurrency(
  p: PaymentLike,
  targetCurrency: string,
  targetToIdrRate: number,
  fallbackBookingRate: number
): number {
  const tCur = String(targetCurrency || "IDR").toUpperCase();
  const effectiveFallback = targetToIdrRate > 0 ? targetToIdrRate : fallbackBookingRate;
  return convertPaymentToOriginCurrency(p, tCur, effectiveFallback).convertedAmount;
}

export function computeBookingFinancialSummary(booking: BookingLike, payments: PaymentLike[] = []) {
  const details = safeParseServiceDetails(booking.serviceDetails);
  const relevant = (payments || []).filter((p) =>
    !isPaymentVoidedOrReversal(p) &&
    !isRemittanceAdminFeePayment(p) &&
    !isPaymentPendingVendorDelivery(p) &&
    (booking.id == null || p.bookingId === undefined
      ? true
      : p.bookingId !== null && Number(p.bookingId) === Number(booking.id))
  );
  const inPayments = relevant.filter((p) => String(p.direction || "").toLowerCase() === "in");
  const outPayments = relevant.filter((p) => String(p.direction || "").toLowerCase() === "out");

  const extractedTenor = extractPaymentTenorFromBooking({
    ...booking,
    clientCurrency: booking.clientCurrency || undefined,
  });
  const tenor =
    extractedTenor?.tenorType === "ACTUAL" && inPayments.length > 0
      ? buildActualPaymentTenorSnapshot(booking, inPayments)
      : extractedTenor;
  const sellCurrency = normalizeInvoiceCurrency(booking.clientCurrency || booking.currency || "SAR");
  const costCurrency = normalizeInvoiceCurrency(booking.vendorCurrency || booking.currency || "SAR");
  const bookingRate = sellCurrency === "IDR"
    ? 1
    : resolveBookingOriginRate(booking, "in", inPayments);

  const totalSellOriginal = Math.max(0, Number(booking.sell) || 0);
  const totalSellIdr = sellCurrency === "IDR"
    ? Math.round(totalSellOriginal)
    : Math.round(totalSellOriginal * bookingRate);

  const inProgress = computeBookingSideProgress(booking, inPayments, "in");
  const outProgress = computeBookingSideProgress(booking, outPayments, "out");

  const paidInOriginal = inProgress.paidOriginal;
  const paidInIdr = Math.round(inProgress.paidIdr);
  const remainingOriginal = Math.max(0, Math.round((totalSellOriginal - paidInOriginal) * 100) / 100);
  const remainingIdr = Math.max(0, totalSellIdr - paidInIdr);

  const paidOutOriginal = outProgress.paidOriginal;
  const paidOutIdr = Math.round(outProgress.paidIdr);

  return {
    details,
    tenor,
    sellCurrency,
    costCurrency,
    bookingRate,
    totalSellOriginal,
    totalSellIdr,
    totalHppOriginal: outProgress.totalBill,
    paidInOriginal,
    paidInIdr,
    paidInPct: inProgress.percentage,
    remainingOriginal,
    remainingIdr,
    paidOutOriginal,
    paidOutIdr,
    paidOutPct: outProgress.percentage,
    inPayments,
    outPayments,
  };
}

export function buildBookingServiceDescription(booking: BookingLike, details: ServiceDetails | null): string {
  const sp = resolveBookingSpecProfile({ ...booking, hpp: booking.hpp ?? 0 }, details);
  const q = sp.quantities || details?.quantities || {};
  if (booking.service === "Hotel") {
    const isVilla = sp.hotelPropertyType === "Villa";
    const hotelTitle = [sp.hotelName, sp.hotelCity ? `(${sp.hotelCity})` : ""].filter(Boolean).join(" ");
    const nights = q.nights || 1;
    if (isVilla) {
      const units = q.rooms || sp.hotelRoomItems?.reduce((s, r) => s + (Number(r.rooms) || 0), 0) || 1;
      const paxInfo = sp.villaPax ? ` (${sp.villaPax} Pax · Max ${units * 45} Pax)` : ` (Max ${units * 45} Pax)`;
      return `${hotelTitle || "Akomodasi Villa"} · ${units} Unit Villa${paxInfo} (${nights} malam)`;
    }
    if (sp.hotelRoomItems?.length) {
      const roomsSummary = sp.hotelRoomItems.map((i) => `${i.rooms} ${i.roomType}`).join(", ");
      return `${hotelTitle || "Akomodasi Hotel"} · ${roomsSummary} (${nights} malam)`;
    }
    return `${hotelTitle || sp.cleanOrderDescription} · ${q.rooms || 1} kamar (${nights} malam)`;
  }
  if (booking.service === "LA B2B" || details?.isLaB2B) {
    const pkg = sp.packageName || sp.cleanOrderDescription || "Paket LA B2B";
    if (isLaSummaryMode(details, booking.service)) {
      const itemCount = details?.laSummaryItems?.length || 0;
      const days = q.days || details?.daysTotal || 1;
      const itemTag = itemCount > 0 ? `${itemCount} Item Produk` : `${q.pax || details?.paxTotal || 1} Pax`;
      return `${pkg} · ${itemTag} · ${days} Hari`;
    }
    if (details?.laComponents?.length) {
      return `${pkg} · ${q.pax || details.paxTotal || 1} Pax · ${q.days || details.daysTotal || 1} Hari · ${details.laComponents.length} komponen`;
    }
  }
  if (isOtherService(booking.service) && details?.laComponents?.length) {
    const pkg = sp.packageName || sp.cleanOrderDescription || "Other";
    const names = details.laComponents.map((c) => c.name).filter(Boolean).slice(0, 3).join(", ");
    const more = details.laComponents.length > 3 ? ` +${details.laComponents.length - 3} lainnya` : "";
    const suffix = names && !pkg.toLowerCase().includes(names.toLowerCase()) ? ` (${names}${more})` : "";
    return `${pkg}${suffix} · ${details.laComponents.length} komponen`;
  }
  if (booking.service === "Ticket") {
    return `${sp.airline ? `[${sp.airline}] ` : ""}${sp.route ? `Tiket Pesawat ${sp.route}` : sp.cleanOrderDescription} · ${q.pax || 1} Pax`;
  }
  if (booking.service === "Vehicle") {
    return `${sp.vehicleType || "Armada Transport"} ${sp.armadaRoute ? `Rute ${sp.armadaRoute}` : sp.cleanOrderDescription} · ${q.units || q.qty || 1} unit × ${q.days || 1} hari`;
  }
  if (booking.service === "Haramain") {
    return `Kereta Cepat Haramain (HHR) ${sp.route ? `(${sp.route})` : sp.cleanOrderDescription} · ${q.pax || 1} Pax`;
  }
  if (booking.service === "Visa") {
    return `${sp.visaProduct || "Visa"} (${q.pax || 1} Pax)${sp.fullGroup ? ` · Full Group ${sp.fullGroup} Pax` : ""}`;
  }
  return `${sp.cleanOrderDescription || getServiceDisplayLabel(booking.service)} · ${q.pax || 1} Pax × ${q.days || 1} Hari`;
}

function appendBookingAdjustmentLines(
  baseLines: InvoiceLine[],
  details: ServiceDetails | null | undefined,
  baseDate: string
): InvoiceLine[] {
  const adjustments = normalizeBookingAdjustments(details?.adjustments).filter(
    (adj) => adj.appliesTo === "SELL" || adj.appliesTo === "BOTH"
  );
  if (adjustments.length === 0) return baseLines;
  const startNo = baseLines.length;
  const adjLines = adjustments.map((adj, idx) =>
    computeLine({
      itemNo: String(startNo + idx + 1),
      description: `${adj.type === "DEDUCT" ? "[PENGURANGAN] " : "[BIAYA LAIN] "}${adj.description}`,
      quantity: adj.quantity,
      unit: adj.unit || "paket",
      checkIn: baseDate,
      checkOut: "",
      day: 1,
      price: adj.type === "DEDUCT" ? -Math.abs(adj.unitPrice) : Math.abs(adj.unitPrice),
      discount: 0,
      ignoreDayMultiplier: true,
      isAdjustment: true,
      adjustmentType: adj.type,
    })
  );
  return [...baseLines, ...adjLines];
}

export function buildInvoiceLinesFromBooking(booking: BookingLike): InvoiceLine[] {
  const details = safeParseServiceDetails(booking.serviceDetails);
  const sp = resolveBookingSpecProfile({ ...booking, hpp: booking.hpp ?? 0 }, details);
  const q = sp.quantities || details?.quantities || {};
  const sellNum = Math.max(0, Number(booking.sell) || 0);
  const baseDate = details?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(details.startDate)
    ? details.startDate
    : (booking.invoiceDate || new Date().toISOString().slice(0, 10));
  const explicitEnd = details?.endDate && /^\d{4}-\d{2}-\d{2}$/.test(details.endDate) && details.endDate >= baseDate
    ? details.endDate
    : "";
  const etaEtdSuffix =
    details?.startEta || details?.endEtd
      ? ` [${[details?.startEta, details?.endEtd].filter(Boolean).join(" → ")}]`
      : "";
  const finalize = (lines: InvoiceLine[]) => appendBookingAdjustmentLines(lines, details, baseDate);

  if (booking.service === "Hotel") {
    const isVilla = sp.hotelPropertyType === "Villa";
    const defaultNights = Math.max(1, Number(q.nights) || 1);
    const hotelLabel = [sp.hotelName, sp.hotelCity ? `(${sp.hotelCity})` : ""].filter(Boolean).join(" ");
    const unitWord = isVilla ? "unit" : "kamar";
    if (sp.hotelRoomItems && sp.hotelRoomItems.length > 0) {
      return finalize(sp.hotelRoomItems.map((item, idx) => {
        const nights = Math.max(1, Number(item.nights) || defaultNights);
        const itemLabel = isVilla
          ? `Villa Unit${sp.villaPax ? ` (${sp.villaPax} Pax · Max ${(Number(item.rooms) || 1) * 45} Pax)` : ` (Max ${(Number(item.rooms) || 1) * 45} Pax)`}`
          : `Room ${item.roomType}`;
        return computeLine({
          itemNo: String(idx + 1),
          description: `${hotelLabel ? `${hotelLabel} · ` : ""}${itemLabel}${etaEtdSuffix}`,
          quantity: item.rooms,
          unit: unitWord,
          checkIn: baseDate,
          checkOut: explicitEnd || addDays(baseDate, nights),
          day: nights,
          price: item.sellRate,
          discount: 0,
        });
      }));
    }
    const rooms = Math.max(1, Number(q.rooms) || 1);
    const rate = sp.unitSellRate > 0 ? sp.unitSellRate : sellNum / rooms / defaultNights;
    return finalize([
      computeLine({
        itemNo: "1",
        description: `${hotelLabel ? `${isVilla ? "Villa" : "Hotel"} ${hotelLabel}` : sp.cleanOrderDescription || (isVilla ? "Akomodasi Villa" : "Akomodasi Hotel")}${sp.roomBreakdownText ? ` [${sp.roomBreakdownText}]` : ""}${etaEtdSuffix}`,
        quantity: rooms,
        unit: unitWord,
        checkIn: baseDate,
        checkOut: explicitEnd || addDays(baseDate, defaultNights),
        day: defaultNights,
        price: rate,
        discount: 0,
      }),
    ]);
  }

  if (
    (booking.service === "LA B2B" || details?.isLaB2B) &&
    isLaSummaryMode(details, booking.service) &&
    details?.laSummaryItems &&
    details.laSummaryItems.length > 0
  ) {
    return finalize(details.laSummaryItems.map((item, idx) => {
      const start = item.checkIn && /^\d{4}-\d{2}-\d{2}$/.test(item.checkIn) ? item.checkIn : baseDate;
      const dur = Math.max(1, Number(item.duration) || 1);
      const end =
        item.checkOut && /^\d{4}-\d{2}-\d{2}$/.test(item.checkOut)
          ? item.checkOut
          : addDays(start, dur);
      return computeLine({
        itemNo: String(idx + 1),
        description: item.productName || sp.packageName || "Paket LA B2B",
        quantity: item.quantity,
        unit: item.unit || "paket",
        checkIn: start,
        checkOut: end,
        day: dur,
        price: item.unitPrice,
        discount: item.discountPercent,
        ignoreDayMultiplier: true,
      });
    }));
  }

  if ((booking.service === "LA B2B" || isOtherService(booking.service) || details?.isLaB2B) && details?.laComponents && details.laComponents.length > 0) {
    return finalize(details.laComponents.map((comp, idx) => {
      const start = comp.startDate || baseDate;
      const dur = Math.max(1, Number(comp.daysOrNights) || 1);
      const end = comp.endDate || (dur > 1 || comp.type.startsWith("hotel") || comp.type === "vehicle" ? addDays(start, dur) : "");
      const extras = [
        comp.roomType ? `(${comp.roomType})` : "",
        comp.route ? `[${comp.route}]` : "",
        comp.confirmationCode ? `Ref: ${comp.confirmationCode}` : "",
      ].filter(Boolean).join(" ");
      return computeLine({
        itemNo: String(idx + 1),
        description: `${comp.name}${extras ? ` ${extras}` : ""}`,
        quantity: comp.quantity,
        unit: comp.unit || "unit",
        checkIn: start,
        checkOut: end,
        day: dur,
        price: comp.sellRate,
        discount: 0,
      });
    }));
  }

  if (booking.service === "Vehicle") {
    const units = Math.max(1, Number(q.units ?? q.qty) || 1);
    const days = Math.max(1, Number(q.days) || 1);
    const rate = Number(details?.sellRate) > 0 ? Number(details?.sellRate) : sellNum / units / days;
    return finalize([
      computeLine({
        itemNo: "1",
        description: `${details?.armadaRoute ? `Armada: ${details.armadaRoute}${details.vehicleType ? ` (${details.vehicleType})` : ""}` : (booking.description || "Armada / Transport")}${etaEtdSuffix}`,
        quantity: units,
        unit: "unit",
        checkIn: baseDate,
        checkOut: explicitEnd || addDays(baseDate, days),
        day: days,
        price: rate,
        discount: 0,
      }),
    ]);
  }

  if (isOtherService(booking.service)) {
    const pax = Math.max(1, Number(q.pax) || 1);
    const days = Math.max(1, Number(q.days) || 1);
    const rate = Number(details?.sellRate) > 0 ? Number(details?.sellRate) : sellNum / pax / days;
    return finalize([
      computeLine({
        itemNo: "1",
        description: `${booking.description || "Other"}${etaEtdSuffix}`,
        quantity: pax,
        unit: "pax",
        checkIn: baseDate,
        checkOut: explicitEnd || addDays(baseDate, days),
        day: days,
        price: rate,
        discount: 0,
      }),
    ]);
  }

  // Visa, Ticket, Haramain, or fallback LA B2B without component array: formula is pax * sellRate (day = 1)
  const pax = Math.max(1, Number(q.pax ?? q.rooms ?? q.units ?? q.qty) || 1);
  const rate = Number(details?.sellRate) > 0 ? Number(details?.sellRate) : sellNum / pax;
  let desc = booking.description || `${booking.service} service`;
  if (booking.service === "Ticket") {
    desc = `${details?.airline ? `[${details.airline}] ` : ""}${details?.route ? `Tiket Pesawat ${details.route}` : desc}`;
  } else if (booking.service === "Haramain") {
    desc = `${details?.route ? `Kereta Cepat Haramain (${details.route})` : desc}`;
  } else if (booking.service === "Visa" && details?.visaProduct && !desc.toLowerCase().includes(details.visaProduct.toLowerCase())) {
    desc = `${desc} · ${details.visaProduct}`;
  }
  return finalize([
    computeLine({
      itemNo: "1",
      description: `${desc}${etaEtdSuffix}`,
      quantity: pax,
      unit: "pax",
      checkIn: baseDate,
      checkOut: explicitEnd,
      day: 1,
      price: rate,
      discount: 0,
    }),
  ]);
}

export function buildInvoiceFromBooking(params: {
  booking: BookingLike;
  payments?: PaymentLike[];
  client?: PartyLike | null;
  company?: CompanyLike | null;
  issueDate?: string;
  dueDate?: string;
  fxPair?: InvoiceCurrency;
  fxRate?: number;
  deposit?: number;
  lineItems?: InvoiceLine[];
  authorizedClientFees?: AuthorizedClientFeeLine[];
  feeLedger?: Array<{
    id?: number;
    feeNumber?: string;
    bookingId?: number | null;
    feeBearer?: string;
    currency?: string;
    amount?: string | number;
    fxRate?: string | number;
    idrAmount?: string | number;
    clientAuthRef?: string | null;
    evidenceRef?: string;
    clientInvoiceLineId?: string | null;
    status?: string;
    notes?: string | null;
  }>;
  overrides?: Record<string, unknown>;
}): InvoiceSnapshot {
  const { booking, payments = [], client, company = {}, overrides = {} } = params;
  const summary = computeBookingFinancialSummary(booking, payments);
  const fxPair = params.fxPair || summary.sellCurrency;
  const fxRate = params.fxRate !== undefined ? params.fxRate : (fxPair === "IDR" ? 1 : summary.bookingRate);
  const issueDate = params.issueDate || booking.invoiceDate || new Date().toISOString().slice(0, 10);
  const dueDate = params.dueDate || summary.tenor?.milestones?.[summary.tenor.milestones.length - 1]?.dueDate || addDays(issueDate, client?.paymentTerms || 14);
  const lines = params.lineItems && params.lineItems.length > 0 ? params.lineItems : buildInvoiceLinesFromBooking(booking);
  const deposit = params.deposit !== undefined ? params.deposit : summary.paidInIdr;
  const baseSpecSummary = buildBookingServiceDescription(booking, summary.details);
  const scheduleTag = [
    summary.details?.startDate && summary.details?.endDate
      ? `Periode: ${summary.details.startDate} s/d ${summary.details.endDate}`
      : summary.details?.startDate
      ? `Mulai: ${summary.details.startDate}`
      : "",
    summary.details?.startEta || summary.details?.endEtd
      ? `Rute/ETA–ETD: ${[summary.details?.startEta, summary.details?.endEtd].filter(Boolean).join(" → ")}`
      : "",
  ].filter(Boolean).join(" · ");
  const specSummary = [baseSpecSummary, scheduleTag].filter(Boolean).join(" | ");

  // Strictly include ONLY contractually authorized CLIENT fees (never COMPANY or VENDOR fees)
  const resolvedClientFees: AuthorizedClientFeeLine[] =
    params.authorizedClientFees !== undefined
      ? params.authorizedClientFees
      : (params.feeLedger || [])
          .filter(
            (f) =>
              Number(f.bookingId) === Number(booking.id) &&
              String(f.feeBearer || "").toUpperCase() === "CLIENT" &&
              String(f.status || "POSTED").toUpperCase() === "POSTED" &&
              Boolean(f.clientAuthRef)
          )
          .map((f) => ({
            id: f.clientInvoiceLineId || (f.id ? `FEE-${f.id}` : undefined),
            feeNumber: f.feeNumber,
            description: f.notes || "Biaya Administrasi Terotorisasi Kontrak",
            currency: String(f.currency || fxPair).toUpperCase(),
            amount: Number(f.amount || 0),
            fxRateToIdr: Number(f.fxRate || 1),
            idrAmount: Number(f.idrAmount || 0),
            authorizationRef: String(f.clientAuthRef || ""),
            evidenceRef: String(f.evidenceRef || ""),
          }));

  return normalizeInvoice({
    invoiceDate: issueDate,
    dueDate,
    fxPair,
    currency: fxPair,
    fxRate,
    deposit,
    authorizedClientFees: resolvedClientFees,
    poNumber: "",
    refPo: booking.reference,
    customerName: client?.picName || client?.name || "Pelanggan",
    customerCompany: client?.name || "",
    customerCity: client?.city || "",
    billToName: client?.name || "",
    billToAddress: client?.billingAddress || client?.address || "",
    billToEmail: client?.email || "",
    billToTaxNumber: client?.taxNumber || "",
    sellerName: company?.companyName || "",
    sellerLegalName: company?.legalName || "",
    sellerRegistrationNumber: company?.registrationNumber || "",
    sellerTaxNumber: company?.taxNumber || "",
    sellerAddress: company?.address || "",
    sellerCity: company?.city || "",
    sellerCountry: company?.country || "",
    sellerPostalCode: company?.postalCode || "",
    sellerEmail: company?.email || "",
    sellerPhone: company?.phone || "",
    sellerFax: company?.fax || "",
    sellerWebsite: company?.website || "",
    bankName: company?.bankName || "",
    bankAccountName: company?.bankAccountName || "",
    bankAccountNumber: company?.bankAccountNumber || "",
    iban: company?.iban || "",
    invoiceFooter: company?.invoiceFooter || "",
    bookingReference: booking.reference,
    hcnResvNumber: extractBookingHcnResv(booking) || undefined,
    service: getServiceDisplayLabel(booking.service),
    lineItems: lines.map((ln) => ({
      ...ln,
      description: sanitizeExternalText(ln.description, "AGENT") || ln.description,
    })),
    productDetail:
      sanitizeExternalText(specSummary, "AGENT") ||
      company?.productDetail ||
      DEFAULT_PRODUCT_DETAIL,
    terms: company?.termsText || DEFAULT_INVOICE_TERMS,
    importantNotice: company?.importantNotice || DEFAULT_IMPORTANT_NOTICE,
    approvedBy: company?.signerName || "",
    receivedBy: client?.picName || client?.name || "",
    logoData: company?.logoData,
    stampData: company?.stampData,
    signatureData: company?.signatureData,
    signerName: company?.signerName,
    signerRole: company?.signerRole,
    signedAt: company?.signatureData ? new Date().toISOString() : undefined,
    paymentTenor: summary.tenor || undefined,
    manualExchangeRate: fxPair === "IDR" ? 1 : fxRate,
    ...overrides,
  });
}

export function buildClFromBooking(params: {
  booking: BookingLike;
  payments?: PaymentLike[];
  client?: PartyLike | null;
  company?: CompanyLike | null;
  letterDate?: string;
  overrides?: Record<string, unknown>;
}): ConfirmationLetterSnapshot {
  const { booking, payments = [], client, company = {}, overrides = {} } = params;
  const summary = computeBookingFinancialSummary(booking, payments);
  const details = summary.details;
  const q = details?.quantities || {};
  const baseDate = details?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(details.startDate)
    ? details.startDate
    : (booking.invoiceDate || new Date().toISOString().slice(0, 10));
  const explicitEndDate = details?.endDate && /^\d{4}-\d{2}-\d{2}$/.test(details.endDate) && details.endDate >= baseDate
    ? details.endDate
    : "";
  const explicitEta = details?.startEta || "";
  const explicitEtd = details?.endEtd || "";

  let hotels: ClHotelItem[] = [];
  let serviceItems: ClServiceItem[] = [];
  let departureDate = baseDate;
  let returnDate = explicitEndDate;
  let programDuration = "";
  let airlineCarrier = "";
  let flightDeparture = "";
  let flightReturn = "";
  let transportType = "";
  let transportRoute = "";
  let trainHhr = "";
  let visaInfo = "";
  let paxCount = Number(q.pax || details?.paxTotal || 0);
  let quantitySummary = "";

  if (booking.service === "Hotel" || (!details?.isLaB2B && Boolean(details?.hotelRoomItems?.length))) {
    const sp = resolveBookingSpecProfile({ ...booking, hpp: booking.hpp ?? 0 }, details);
    const isVilla = sp.hotelPropertyType === "Villa";
    const defaultNights = Math.max(1, Number(sp.quantities.nights) || 1);
    const totalRooms = sp.hotelRoomItems?.length
      ? sp.hotelRoomItems.reduce((s, r) => s + (Number(r.rooms) || 0), 0)
      : (Number(sp.quantities.rooms) || 1);
    const hotelQtyPax = computeHotelRoomQuantityAndPaxSummary({
      hotelRoomItems: sp.hotelRoomItems,
      fallbackRooms: totalRooms,
      roomTypes: details?.roomTypes,
      multiRoomType: details?.multiRoomType || sp.roomBreakdownText,
      hotelPropertyType: sp.hotelPropertyType,
      villaPax: sp.villaPax,
      fallbackPax: paxCount,
    });
    programDuration = `${defaultNights} Malam`;
    returnDate = explicitEndDate || addDays(baseDate, defaultNights);
    if (hotelQtyPax.totalPax > 0) paxCount = hotelQtyPax.totalPax;
    quantitySummary = hotelQtyPax.summary;
    if (sp.hotelRoomItems && sp.hotelRoomItems.length > 0) {
      hotels = sp.hotelRoomItems.map((item) => {
        const nights = Math.max(1, Number(item.nights) || defaultNights);
        return {
          city: sp.hotelCity || "-",
          hotelName: sp.hotelName || sp.cleanOrderDescription || (isVilla ? "Villa" : "Hotel"),
          checkIn: baseDate,
          checkOut: explicitEndDate || addDays(baseDate, nights),
          durationNights: nights,
          roomType: isVilla
            ? `${item.rooms} Unit Villa${sp.villaPax ? ` (${sp.villaPax} Pax · Max ${(Number(item.rooms) || 1) * 45} Pax)` : ` (Max ${(Number(item.rooms) || 1) * 45} Pax)`}`
            : `${item.rooms} Kamar ${item.roomType}`,
          mealPlan: isVilla ? "Sesuai Kontrak Villa" : "Sesuai Kontrak Hotel",
        };
      });
    } else {
      hotels = [
        {
          city: sp.hotelCity || "-",
          hotelName: sp.hotelName || sp.cleanOrderDescription || (isVilla ? "Villa" : "Hotel"),
          checkIn: baseDate,
          checkOut: returnDate,
          durationNights: defaultNights,
          roomType: sp.roomBreakdownText || `${totalRooms} ${isVilla ? "Unit Villa" : "Kamar"}`,
          mealPlan: isVilla ? "Sesuai Kontrak Villa" : "Sesuai Kontrak Hotel",
        },
      ];
    }
  } else if (
    (booking.service === "LA B2B" || details?.isLaB2B) &&
    isLaSummaryMode(details, booking.service)
  ) {
    const items = details?.laSummaryItems || [];
    const totalQty = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const maxDur = items.reduce((m, it) => Math.max(m, Number(it.duration) || 1), 1);
    const days = Math.max(1, Number(q.days || details?.daysTotal || maxDur) || 1);
    programDuration = `${days} Hari`;
    paxCount = Number(q.pax || details?.paxTotal || (totalQty > 0 ? totalQty : 1));
    quantitySummary =
      items.length > 0
        ? `${items.length} Item Produk · ${days} Hari`
        : `${paxCount} Pax · ${days} Hari`;
    const startDates = items.map((it) => it.checkIn).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const endDates = items
      .map((it) => (it.checkOut && /^\d{4}-\d{2}-\d{2}$/.test(it.checkOut) ? it.checkOut : it.checkIn ? addDays(it.checkIn, Math.max(1, Number(it.duration) || 1)) : ""))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    departureDate = details?.startDate || startDates[0] || baseDate;
    returnDate = explicitEndDate || endDates[endDates.length - 1] || addDays(departureDate, days);
    // Explicitly omit internal component breakdown (hotels, transport, HHR, visa, serviceItems)
    hotels = [];
    serviceItems = [];
    transportType = "";
    trainHhr = "";
    visaInfo = "";
  } else if ((booking.service === "LA B2B" || isOtherService(booking.service) || details?.isLaB2B) && details?.laComponents?.length) {
    const days = Math.max(1, Number(q.days || details.daysTotal) || 1);
    programDuration = `${days} Hari`;
    paxCount = Number(q.pax || details.paxTotal || 1);
    quantitySummary = isOtherService(booking.service)
      ? `${details.laComponents.length} Komponen · ${paxCount} Pax${days > 1 ? ` · ${days} Hari` : ""}`
      : `${paxCount} Pax · ${days} Hari (${details.laComponents.length} Komponen)`;

    const startDates = details.laComponents.map((c) => c.startDate).filter(Boolean).sort() as string[];
    const endDates = details.laComponents.map((c) => c.endDate || (c.startDate && c.daysOrNights ? addDays(c.startDate, c.daysOrNights) : c.startDate)).filter(Boolean).sort() as string[];
    departureDate = details?.startDate || startDates[0] || baseDate;
    returnDate = explicitEndDate || endDates[endDates.length - 1] || addDays(departureDate, days);

    hotels = details.laComponents
      .filter((c) => c.type === "hotel_makkah" || c.type === "hotel_madinah")
      .map((c) => {
        const sDate = c.startDate || baseDate;
        const nights = Math.max(1, Number(c.daysOrNights) || 1);
        return {
          city: c.type === "hotel_makkah" ? "Makkah" : "Madinah",
          hotelName: c.name,
          checkIn: sDate,
          checkOut: c.endDate || addDays(sDate, nights),
          durationNights: nights,
          roomType: `${c.quantity} ${c.unit}${c.roomType ? ` (${c.roomType})` : ""}`,
          mealPlan: c.confirmationCode ? `Ref: ${c.confirmationCode}` : "Sesuai Paket LA",
        };
      });

    serviceItems = details.laComponents.map((c) => ({
      category: LA_COMPONENT_TYPE_LABELS[c.type] || c.type,
      name: c.name,
      startDate: c.startDate || baseDate,
      endDate: c.endDate,
      qtyLabel: `${c.quantity} ${c.unit}${c.daysOrNights && c.daysOrNights > 1 ? ` × ${c.daysOrNights}` : ""}`,
      confirmationCode: c.confirmationCode,
      notes: [c.route, c.roomType, c.notes].filter(Boolean).join(" · ") || undefined,
    }));

    const vehicleComp = details.laComponents.find((c) => c.type === "vehicle");
    if (vehicleComp) {
      transportType = `${vehicleComp.name} (${vehicleComp.quantity} ${vehicleComp.unit})`;
      transportRoute = vehicleComp.route || vehicleComp.notes || "";
    }
    const hhrComp = details.laComponents.find((c) => c.type === "haramain");
    if (hhrComp) {
      trainHhr = `${hhrComp.name}${hhrComp.route ? ` (${hhrComp.route})` : ""} · ${hhrComp.quantity} ${hhrComp.unit}`;
    }
    const visaComp = details.laComponents.find((c) => c.type === "visa");
    if (visaComp) {
      visaInfo = `${visaComp.name} · ${visaComp.quantity} ${visaComp.unit}${visaComp.confirmationCode ? ` (Ref: ${visaComp.confirmationCode})` : ""}`;
    }
  } else if (booking.service === "Ticket") {
    paxCount = Math.max(1, Number(q.pax) || 1);
    quantitySummary = `${paxCount} Pax`;
    programDuration = explicitEndDate
      ? `${Math.max(1, nightsBetween(baseDate, explicitEndDate) || 1)} Hari`
      : "Tiket Penerbangan";
    airlineCarrier = details?.airline || "Tiket Pesawat";
    flightDeparture = details?.route || explicitEta || booking.description;
    flightReturn = explicitEtd || "";
    const travelMeta = [formatTripTypeLabel(details?.tripType), formatSeatClassLabel(details?.seatClass)].filter(Boolean).join(" · ");
    serviceItems = [
      {
        category: "Tiket Pesawat",
        name: `${airlineCarrier}${details?.route ? ` · ${details.route}` : ""}`,
        startDate: baseDate,
        endDate: explicitEndDate || undefined,
        qtyLabel: `${paxCount} Pax`,
        notes: [travelMeta, explicitEta ? `Start/ETA: ${explicitEta}` : "", explicitEtd ? `End/ETD: ${explicitEtd}` : "", booking.description].filter(Boolean).join(" · "),
      },
    ];
  } else if (booking.service === "Vehicle") {
    const units = Math.max(1, Number(q.units ?? q.qty) || 1);
    const days = Math.max(1, Number(q.days) || 1);
    programDuration = `${days} Hari`;
    returnDate = explicitEndDate || addDays(baseDate, days);
    quantitySummary = `${units} Unit · ${days} Hari`;
    transportType = `${details?.vehicleType || booking.description || "Armada Transport"} (${units} Unit)`;
    const travelMeta = [formatTripTypeLabel(details?.tripType), formatSeatClassLabel(details?.seatClass)].filter(Boolean).join(" · ");
    const etaEtdNote = [
      explicitEta ? `Pickup/ETA: ${explicitEta}` : "",
      explicitEtd ? `Dropoff/ETD: ${explicitEtd}` : "",
    ].filter(Boolean).join(" · ");
    transportRoute = details?.armadaRoute || "";
    serviceItems = [
      {
        category: "Armada / Vehicle",
        name: details?.vehicleType || booking.description || "Sewa Armada",
        startDate: baseDate,
        endDate: returnDate,
        qtyLabel: `${units} Unit × ${days} Hari`,
        notes: [transportRoute, travelMeta, etaEtdNote].filter(Boolean).join(" · ") || undefined,
      },
    ];
  } else if (booking.service === "Haramain") {
    paxCount = Math.max(1, Number(q.pax) || 1);
    quantitySummary = `${paxCount} Pax`;
    programDuration = explicitEndDate
      ? `${Math.max(1, nightsBetween(baseDate, explicitEndDate) || 1)} Hari`
      : "Kereta Cepat HHR";
    const routeLabel = details?.route || "";
    const travelMeta = [formatTripTypeLabel(details?.tripType), formatSeatClassLabel(details?.seatClass)].filter(Boolean).join(" · ");
    transportRoute = routeLabel;
    trainHhr = routeLabel ? `Kereta Cepat Haramain (${routeLabel})${travelMeta ? ` · ${travelMeta}` : ""} · ${paxCount} Pax` : `${booking.description}${travelMeta ? ` · ${travelMeta}` : ""} · ${paxCount} Pax`;
    serviceItems = [
      {
        category: "Kereta Cepat HHR",
        name: booking.description || "Haramain High Speed Railway",
        startDate: baseDate,
        endDate: explicitEndDate || undefined,
        qtyLabel: `${paxCount} Pax`,
        notes: [routeLabel, travelMeta, explicitEta ? `Berangkat: ${explicitEta}` : "", explicitEtd ? `Tiba: ${explicitEtd}` : ""].filter(Boolean).join(" · ") || undefined,
      },
    ];
  } else if (booking.service === "Visa") {
    paxCount = Math.max(1, Number(q.pax) || 1);
    quantitySummary = `${paxCount} Pax`;
    programDuration = explicitEndDate
      ? `${Math.max(1, nightsBetween(baseDate, explicitEndDate) || 1)} Hari (${details?.visaProduct || "Visa"})`
      : (details?.visaProduct || "Pengurusan Visa");
    visaInfo = `${details?.visaProduct || booking.description} · ${paxCount} Pax${details?.fullGroup ? ` (Full Group ${details.fullGroup} Pax)` : ""}`;
    serviceItems = [
      {
        category: "Layanan Visa",
        name: details?.visaProduct || booking.description || "Visa",
        startDate: baseDate,
        endDate: explicitEndDate || undefined,
        qtyLabel: `${paxCount} Pax`,
        notes: [explicitEta ? `Start/ETA: ${explicitEta}` : "", explicitEtd ? `End/ETD: ${explicitEtd}` : "", details?.fullGroup ? `Full Group: ${details.fullGroup} Pax` : ""].filter(Boolean).join(" · ") || undefined,
      },
    ];
  } else {
    paxCount = Math.max(1, Number(q.pax) || 1);
    const days = Math.max(1, Number(q.days) || 1);
    programDuration = `${days} Hari`;
    returnDate = explicitEndDate || addDays(baseDate, days);
    quantitySummary = `${paxCount} Pax · ${days} Hari`;
    const displaySvc = getServiceDisplayLabel(booking.service);
    const otherRoute = details?.route || details?.armadaRoute || "";
    if (otherRoute) transportRoute = otherRoute;
    serviceItems = [
      {
        category: displaySvc,
        name: booking.description || displaySvc,
        startDate: baseDate,
        endDate: returnDate,
        qtyLabel: quantitySummary,
        notes: [otherRoute, explicitEta ? `Mulai: ${explicitEta}` : "", explicitEtd ? `Selesai: ${explicitEtd}` : ""].filter(Boolean).join(" · ") || undefined,
      },
    ];
  }

  const deadline = summary.tenor?.milestones?.[summary.tenor.milestones.length - 1]?.dueDate
    || addDays(baseDate, client?.paymentTerms || 14);

  const cleanItemName = resolveCleanServiceItemName(booking, details);
  const serviceDisplay = getServiceDisplayLabel(booking.service);

  return normalizeConfirmationLetter({
    documentNumber: `CL-${booking.reference}`,
    letterDate: params.letterDate || booking.invoiceDate || new Date().toISOString().slice(0, 10),
    bookingReference: booking.reference,
    hcnResvNumber: extractBookingHcnResv(booking, details) || undefined,
    serviceType: serviceDisplay,
    groupName:
      sanitizeExternalText(cleanItemName, "AGENT") || `${serviceDisplay} · ${booking.reference}`,
    quantitySummary,
    paxCount,
    adultPax: paxCount,
    childPax: 0,
    infantPax: 0,
    programDuration,
    departureDate,
    returnDate,
    airlineCarrier,
    flightDeparture,
    flightReturn,
    clientName: client?.name || "Pelanggan",
    clientCompany: client?.name || "-",
    clientPic: client?.picName || "-",
    clientPhone: client?.picPhone || client?.phone || "-",
    clientCity: client?.city || "-",
    hotels,
    serviceItems: serviceItems.map((item) => ({
      ...item,
      name: sanitizeExternalText(item.name, "AGENT") || item.name,
      notes: item.notes ? sanitizeExternalText(item.notes, "AGENT") : undefined,
    })),
    transportType,
    transportRoute,
    tripType: formatTripTypeLabel(details?.tripType) || undefined,
    seatClass: formatSeatClassLabel(details?.seatClass) || undefined,
    trainHhr,
    visaInfo,
    totalAmount: summary.totalSellOriginal,
    depositAmount: summary.paidInOriginal,
    balanceDue: summary.remainingOriginal,
    currency: summary.sellCurrency,
    paymentDeadline: deadline,
    paymentTenor: summary.tenor || undefined,
    manualExchangeRate: summary.bookingRate,
    notes: `Konfirmasi resmi layanan ${serviceDisplay} untuk booking ${booking.reference}.`,
    sellerName: company?.companyName || "TAMIMA HAJJ & UMRAH SERVICE",
    sellerLegalName: company?.legalName || "PT TAMIMA TOUR & TRAVEL",
    sellerAddress: company?.address || "",
    sellerCity: company?.city || "Jakarta",
    sellerPhone: company?.phone || "",
    sellerEmail: company?.email || "",
    sellerWebsite: company?.website || "",
    logoData: company?.logoData,
    stampData: company?.stampData,
    signatureData: company?.signatureData,
    signerName: company?.signerName,
    signerRole: company?.signerRole,
    signedAt: company?.signatureData ? new Date().toISOString() : undefined,
    ...overrides,
  });
}

export function buildVoucherFromBooking(params: {
  booking: BookingLike;
  client?: PartyLike | null;
  vendor?: PartyLike | null;
  company?: CompanyLike | null;
  voucherDate?: string;
  audience?: "AGENT" | "VENDOR";
  overrides?: Record<string, unknown>;
}): ReservationVoucherSnapshot {
  const { booking, client, vendor, company = {}, overrides = {} } = params;
  const targetAudience: "AGENT" | "VENDOR" =
    params.audience === "VENDOR" || overrides.recipientAudience === "VENDOR"
      ? "VENDOR"
      : "AGENT";

  // Reuse structural non-financial extraction from CL builder (zero prices exposed)
  const clBase = buildClFromBooking({
    booking,
    payments: [],
    client,
    company,
    letterDate: params.voucherDate || booking.invoiceDate || new Date().toISOString().slice(0, 10),
  });
  let parsedDetails: ServiceDetails | null = null;
  if (booking.serviceDetails) {
    try {
      parsedDetails = JSON.parse(booking.serviceDetails) as ServiceDetails;
    } catch {
      parsedDetails = null;
    }
  }
  const sp = resolveBookingSpecProfile({ ...booking, hpp: booking.hpp ?? 0 }, parsedDetails);
  const cp = extractBookingContactPerson(booking, parsedDetails);
  const fallbackCpName =
    targetAudience === "VENDOR"
      ? normalizeContactPersonName(vendor?.picName || company?.signerName || company?.companyName || "")
      : normalizeContactPersonName(client?.picName || client?.name || "");
  const fallbackCpPhone =
    targetAudience === "VENDOR"
      ? normalizeContactPersonPhone(vendor?.picPhone || vendor?.phone || company?.phone || "")
      : normalizeContactPersonPhone(client?.picPhone || client?.phone || "");
  const resolvedCpName =
    normalizeContactPersonName(overrides.contactPersonName) ||
    cp.name ||
    fallbackCpName;
  const resolvedCpPhone =
    normalizeContactPersonPhone(overrides.contactPersonPhone) ||
    cp.phone ||
    fallbackCpPhone;

  const serviceDisplay = getServiceDisplayLabel(booking.service);
  const cleanItemName = resolveCleanServiceItemName(booking, parsedDetails, sp);
  const cleanDesc =
    sanitizeExternalText(
      cleanItemName || booking.description || `${serviceDisplay} · ${booking.reference}`,
      targetAudience
    ) || `${serviceDisplay} · ${booking.reference}`;
  const cleanNotes =
    sanitizeExternalText(
      parsedDetails?.notes || `Voucher reservasi resmi layanan ${serviceDisplay} untuk referensi ${booking.reference}.`,
      targetAudience
    ) || `Voucher reservasi resmi layanan ${serviceDisplay} untuk referensi ${booking.reference}.`;

  const built = normalizeReservationVoucher({
    documentNumber: `VCH-${booking.reference}`,
    voucherDate: params.voucherDate || booking.invoiceDate || new Date().toISOString().slice(0, 10),
    bookingReference: booking.reference,
    hcnResvNumber: extractBookingHcnResv(booking, parsedDetails) || undefined,
    serviceType: serviceDisplay,
    groupName: sanitizeExternalText(clBase.groupName, targetAudience) || clBase.groupName,
    description: cleanDesc,
    quantitySummary: clBase.quantitySummary,
    paxCount: clBase.paxCount,
    programDuration: clBase.programDuration,
    checkInDate: clBase.departureDate,
    checkOutDate: clBase.returnDate,
    startEta: parsedDetails?.startEta || undefined,
    endEtd: parsedDetails?.endEtd || undefined,
    guestOrAgencyName:
      targetAudience === "VENDOR"
        ? "Tamu / Grup Terkonfirmasi"
        : client?.picName || client?.name || "Tamu / Partner",
    guestOrAgencyCompany:
      targetAudience === "VENDOR"
        ? company?.companyName || "Tamima Operations"
        : client?.name || "-",
    guestOrAgencyCity:
      targetAudience === "VENDOR"
        ? company?.city || "-"
        : client?.city || "-",
    hotels: clBase.hotels,
    serviceItems: clBase.serviceItems?.map((item) => ({
      ...item,
      name: sanitizeExternalText(item.name, targetAudience) || item.name,
      notes: item.notes ? sanitizeExternalText(item.notes, targetAudience) : undefined,
    })),
    airlineCarrier: clBase.airlineCarrier || undefined,
    flightDeparture: clBase.flightDeparture || undefined,
    flightReturn: clBase.flightReturn || undefined,
    transportType: clBase.transportType || undefined,
    transportRoute: clBase.transportRoute || undefined,
    tripType: clBase.tripType || undefined,
    seatClass: clBase.seatClass || undefined,
    trainHhr: clBase.trainHhr || undefined,
    visaInfo: clBase.visaInfo || undefined,
    notes: cleanNotes,
    sellerName: company?.companyName || "TAMIMA HAJJ & UMRAH SERVICE",
    sellerLegalName: company?.legalName || "PT TAMIMA TOUR & TRAVEL",
    sellerAddress: company?.address || "",
    sellerCity: company?.city || "Jakarta",
    sellerPhone: company?.phone || "",
    sellerEmail: company?.email || "",
    sellerWebsite: company?.website || "",
    logoData: company?.logoData,
    stampData: company?.stampData,
    signatureData: company?.signatureData,
    signerName: company?.signerName,
    signerRole: company?.signerRole,
    signedAt: company?.signatureData ? new Date().toISOString() : undefined,
    ...overrides,
    recipientAudience: targetAudience,
    supplierName: targetAudience === "VENDOR" ? vendor?.name || (typeof overrides.supplierName === "string" ? overrides.supplierName : undefined) : undefined,
    supplierCity: targetAudience === "VENDOR" ? vendor?.city || (typeof overrides.supplierCity === "string" ? overrides.supplierCity : undefined) : undefined,
    contactPersonName: resolvedCpName,
    contactPersonPhone: resolvedCpPhone,
  });

  return applyVoucherAudienceIsolation(built, targetAudience, {
    name: vendor?.name,
    city: vendor?.city,
  });
}

export function buildReceiptFromBookingOrPayment(params: {
  booking?: BookingLike | null;
  payment?: PaymentLike | null;
  payments?: PaymentLike[];
  party?: PartyLike | null;
  company?: CompanyLike | null;
  feeLedger?: Array<{
    id?: number;
    feeNumber?: string;
    bookingId?: number | null;
    feeBearer?: string;
    currency?: string;
    amount?: string | number;
    fxRate?: string | number;
    idrAmount?: string | number;
    clientAuthRef?: string | null;
    evidenceRef?: string;
    clientInvoiceLineId?: string | null;
    status?: string;
    notes?: string | null;
  }>;
  amount?: number;
  currency?: string;
  receiptDate?: string;
  paymentMethod?: string;
  termin?: number | string | null;
  forPayment?: string;
  notes?: string;
  overrides?: Record<string, unknown>;
}): CashReceiptSnapshot {
  const { booking, payment, payments = [], party, company = {}, overrides = {} } = params;
  const isPayIn = payment ? String(payment.direction || "in").toLowerCase() === "in" : true;
  const direction = isPayIn ? "in" : "out";
  const receiptAudience: DocumentAudience = isPayIn ? "AGENT" : "VENDOR";

  const bookingSummary = booking ? computeBookingFinancialSummary(booking, payments) : null;
  const targetCurrency = String(
    params.currency || payment?.currency || (isPayIn ? bookingSummary?.sellCurrency : bookingSummary?.costCurrency) || "IDR"
  ).toUpperCase();

  const sideCostOriginRate = booking
    ? (String(booking.vendorCurrency || booking.currency || "IDR").toUpperCase() === "IDR"
        ? 1
        : resolveBookingOriginRate(booking, "out", bookingSummary?.outPayments || []))
    : 1;
  const bookingSideRate = isPayIn
    ? (bookingSummary?.bookingRate || 1)
    : sideCostOriginRate;

  const paymentRate = payment && Number(payment.actualRate) > 0
    ? Number(payment.actualRate)
    : targetCurrency === "IDR"
      ? 1
      : (bookingSideRate || getDefaultManualRate(targetCurrency));

  const bookingRate = bookingSideRate || paymentRate;

  // Total contract value converted cleanly into receipt currency
  const contractBaseCurrency = booking
    ? (isPayIn ? (booking.clientCurrency || booking.currency) : (booking.vendorCurrency || booking.currency))
    : targetCurrency;
  const contractRaw = booking ? (Number(isPayIn ? booking.sell : booking.hpp) || 0) : 0;

  const contractInIdr = contractBaseCurrency === "IDR"
    ? contractRaw
    : contractRaw * bookingRate;

  const totalBill = booking
    ? (contractBaseCurrency.toUpperCase() === targetCurrency
        ? contractRaw
        : targetCurrency === "IDR"
          ? Math.round(contractInIdr)
          : Math.round((contractInIdr / (paymentRate || getDefaultManualRate(targetCurrency))) * 100) / 100)
    : 0;

  // Actual accumulated non-voided payments on this booking in the matching direction, converted to receipt currency
  const relatedPayments = booking
    ? (payments || []).filter((x) =>
        !isPaymentVoidedOrReversal(x) &&
        !isRemittanceAdminFeePayment(x) &&
        (x.bookingId == null || Number(x.bookingId) === Number(booking.id)) &&
        String(x.direction || "in").toLowerCase() === direction
      )
    : (payment && !isPaymentVoidedOrReversal(payment) ? [payment] : []);

  const paidFromHistory = Math.round(
    relatedPayments.reduce(
      (sum, x) =>
        sum +
        (isPayIn && isAgentAdminFeeChargePayment(x) ? -1 : 1) *
          paymentToTargetCurrency(x, targetCurrency, paymentRate, bookingRate),
      0
    ) * 100
  ) / 100;

  const effectivePayment = payment && !isPaymentVoidedOrReversal(payment) ? payment : null;
  const onlyVoidedHistory = Boolean(booking && payments.length > 0 && relatedPayments.length === 0);

  const defaultAmount = effectivePayment
    ? (Number(effectivePayment.amount) || 0)
    : params.amount !== undefined
      ? Number(params.amount) || 0
      : paidFromHistory > 0
        ? paidFromHistory
        : onlyVoidedHistory
          ? 0
          : totalBill;

  const receiptAmount = Math.max(0, params.amount !== undefined ? (Number(params.amount) || 0) : defaultAmount);

  // Accumulated paid total: if printing an existing recorded payment, paidFromHistory already includes it;
  // if issuing a standalone/new receipt not yet in payments, add receiptAmount onto paidFromHistory (capped logically for balance).
  const isAlreadyRecorded = Boolean(
    effectivePayment &&
      relatedPayments.some((r) => (effectivePayment.id != null ? r.id === effectivePayment.id : r === effectivePayment))
  );
  const hasAgentAdminCharges = isPayIn && relatedPayments.some((r) => isAgentAdminFeeChargePayment(r));
  const cumulativePaid = isAlreadyRecorded
    ? hasAgentAdminCharges
      ? paidFromHistory
      : Math.max(receiptAmount, paidFromHistory)
    : Math.max(receiptAmount, paidFromHistory > 0 && params.amount === undefined ? paidFromHistory : paidFromHistory + receiptAmount);

  const effectiveTotalBill = totalBill > 0 ? totalBill : receiptAmount;
  const balanceDue = booking ? Math.max(0, Math.round((effectiveTotalBill - cumulativePaid) * 100) / 100) : 0;

  const terminVal = params.termin !== undefined ? params.termin : payment?.termin;
  const isActualTenor = bookingSummary?.tenor?.tenorType === "ACTUAL";
  const milestone = !isActualTenor
    ? bookingSummary?.tenor?.milestones?.find((m) => String(m.termin) === String(terminVal)) || null
    : null;
  const rateSuffix = targetCurrency === "IDR" ? "" : ` · Kurs Rp ${paymentRate.toLocaleString("id-ID")}`;
  const paymentTerminText = isActualTenor
    ? terminVal
      ? `Tahap ${terminVal} — Realisasi Aktual (${balanceDue === 0 ? "Pelunasan" : "Fleksibel"}${rateSuffix})`
      : balanceDue === 0
        ? `Pelunasan Aktual (${rateSuffix ? `Kurs Rp ${paymentRate.toLocaleString("id-ID")}` : "IDR"})`
        : `Pembayaran Aktual (${rateSuffix ? `Kurs Rp ${paymentRate.toLocaleString("id-ID")}` : "Fleksibel"})`
    : milestone
      ? `Termin ${milestone.termin} - ${milestone.name} (${milestone.percentage}%)`
      : terminVal
        ? `Pembayaran Tahap ${terminVal} (${balanceDue === 0 ? "Pelunasan" : "Cicilan / DP"})`
        : balanceDue === 0
          ? "Pelunasan (Lunas)"
          : "Pembayaran Kas";

  const rawMethod = params.paymentMethod || payment?.method || "Bank Transfer";
  const sanitizedMethod = sanitizeExternalPaymentMethod(rawMethod, receiptAudience);
  const mappedMethod =
    sanitizedMethod === "Cash"
      ? "CASH"
      : sanitizedMethod === "Bank Transfer"
        ? "BANK_TRANSFER"
        : sanitizedMethod;

  const rawPaymentDesc = sanitizeExternalText(
    payment?.description || booking?.description || "Layanan Reservasi",
    receiptAudience
  );
  const defaultForPayment = payment
    ? `${isPayIn ? "Penerimaan pembayaran" : "Pembayaran layanan"} ${milestone ? `Termin ${milestone.termin} (${milestone.name})` : terminVal ? `Tahap ${terminVal}` : ""} · ${rawPaymentDesc || "Layanan Reservasi"} (Ref: ${booking?.reference || payment.number || "-"})`
    : `Pembayaran ${milestone ? `Termin ${milestone.termin} (${milestone.name}) · ` : ""}${booking?.service || "Layanan"} ${rawPaymentDesc ? `(${rawPaymentDesc})` : ""} · Booking ${booking?.reference || "-"}`;

  const cleanForPayment =
    sanitizeExternalText(params.forPayment || defaultForPayment, receiptAudience) ||
    defaultForPayment;
  const cleanNotes =
    sanitizeExternalText(
      params.notes || payment?.notes || "Kwitansi sah ini dicetak otomatis dari sistem keuangan terintegrasi.",
      receiptAudience
    ) || "Kwitansi sah ini dicetak otomatis dari sistem keuangan terintegrasi.";
  const cleanMilestoneLabel = isActualTenor
    ? `Tahap ${terminVal || 1} · Realisasi Kas Aktual${rateSuffix}`
    : milestone
      ? `Termin ${milestone.termin} - ${milestone.name} (${milestone.percentage}%)`
      : terminVal
        ? `Termin ${terminVal}`
        : undefined;

  const effReceiptRate = targetCurrency === "IDR" ? 1 : paymentRate;
  const paymentAny = payment as (PaymentLike & {
    grossAmount?: string | number | null;
    feeAmount?: string | number | null;
    netAmount?: string | number | null;
    feeBearer?: string | null;
  }) | null | undefined;
  const rawGross = paymentAny?.grossAmount != null ? Number(paymentAny.grossAmount) : receiptAmount;
  const rawPaymentFee = Math.max(0, Number(paymentAny?.feeAmount ?? 0));
  const rawPaymentBearer = String(paymentAny?.feeBearer || "").toUpperCase();

  // Strictly extract ONLY contractually authorized CLIENT fees when rendering Client Pay In receipts
  const authorizedReceiptClientFees: AuthorizedClientFeeLine[] =
    isPayIn && booking
      ? (params.feeLedger || [])
          .filter(
            (f) =>
              Number(f.bookingId) === Number(booking.id) &&
              String(f.feeBearer || "").toUpperCase() === "CLIENT" &&
              String(f.status || "POSTED").toUpperCase() === "POSTED" &&
              Boolean(f.clientAuthRef)
          )
          .map((f) => {
            const feeCur = String(f.currency || targetCurrency).toUpperCase();
            const feeOrigAmt = Number(f.amount || 0);
            const feeIdr = Number(f.idrAmount || Math.round(feeOrigAmt * Number(f.fxRate || 1)));
            const amtInReceiptCur =
              feeCur === targetCurrency
                ? feeOrigAmt
                : targetCurrency === "IDR"
                  ? feeIdr
                  : effReceiptRate > 0
                    ? Math.round((feeIdr / effReceiptRate) * 100) / 100
                    : feeOrigAmt;
            return {
              id: f.clientInvoiceLineId || (f.id ? `FEE-${f.id}` : undefined),
              feeNumber: f.feeNumber,
              description: f.notes || "Biaya Administrasi Terotorisasi Kontrak",
              currency: feeCur,
              amount: feeOrigAmt,
              fxRateToIdr: Number(f.fxRate || 1),
              idrAmount: feeIdr,
              amountInInvoiceCurrency: amtInReceiptCur,
              authorizationRef: String(f.clientAuthRef || ""),
              evidenceRef: String(f.evidenceRef || ""),
            };
          })
      : [];

  const authorizedFeeIdrSum = authorizedReceiptClientFees.reduce((s, f) => s + Number(f.idrAmount || 0), 0);
  const authorizedFeeReceiptCurSum = authorizedReceiptClientFees.reduce(
    (s, f) => s + Number(f.amountInInvoiceCurrency ?? f.amount ?? 0),
    0
  );

  // Strict Fee Isolation on Receipt:
  // - Client Pay In: NEVER include COMPANY-borne bank fees or Vendor deductions. Show only explicitly authorized CLIENT fees.
  // - Vendor Pay Out: Show VENDOR-borne deduction only (`feeBearer === 'VENDOR'`); COMPANY fees show 0.
  const hasExplicitOverrideFee = overrides.adminFeeAmount !== undefined && overrides.adminFeeAmount !== null;
  const receiptAdminFee = isPayIn
    ? hasExplicitOverrideFee
      ? Math.max(0, Number(overrides.adminFeeAmount))
      : Math.round(authorizedFeeReceiptCurSum * 100) / 100
    : rawPaymentBearer === "VENDOR"
      ? rawPaymentFee
      : 0;
  const receiptAdminFeeIdr = isPayIn
    ? hasExplicitOverrideFee
      ? Math.round(receiptAdminFee * effReceiptRate)
      : Math.round(authorizedFeeIdrSum)
    : Math.round(receiptAdminFee * effReceiptRate);
  const receiptNetAmount = isPayIn
    ? Math.round((rawGross + receiptAdminFee) * 100) / 100
    : Math.max(0, Math.round((rawGross - receiptAdminFee) * 100) / 100);
  const receiptNetIdr = isPayIn
    ? Math.round(rawGross * effReceiptRate) + receiptAdminFeeIdr
    : Math.max(0, Math.round(rawGross * effReceiptRate) - receiptAdminFeeIdr);

  return normalizeCashReceipt({
    receiptNumber: payment ? `KWT-${payment.number || payment.id}` : `KWT-${booking?.reference || "DRAFT"}`,
    receiptDate: params.receiptDate || payment?.transactionDate || booking?.invoiceDate || new Date().toISOString().slice(0, 10),
    receiptDirection: isPayIn ? "in" : "out",
    receivedFrom: party?.name || (isPayIn ? "Pelanggan" : "Vendor / Supplier"),
    receivedFromCompany: party?.name || "-",
    receivedFromPic: party?.picName || "-",
    amount: receiptAmount,
    currency: targetCurrency,
    amountInWords: terbilangId(receiptAmount, targetCurrency),
    forPayment: cleanForPayment,
    bookingReference: booking?.reference || "-",
    hcnResvNumber: booking ? (extractBookingHcnResv(booking) || undefined) : undefined,
    invoiceNumber: isPayIn
      ? (booking ? `INV-${booking.reference}` : (payment?.number || "-"))
      : (booking ? booking.reference : (payment?.number || "-")),
    paymentMethod: mappedMethod,
    bankName: isPayIn ? (company?.bankName || "Bank Mandiri") : "",
    bankAccountName: isPayIn ? (company?.bankAccountName || company?.companyName || "") : "",
    bankAccountNumber: isPayIn ? (company?.bankAccountNumber || "") : "",
    paymentTermin: paymentTerminText,
    paymentTenorMilestone: cleanMilestoneLabel,
    manualRate: targetCurrency === "IDR" ? (bookingRate !== 1 ? bookingRate : undefined) : paymentRate,
    bookingManualRate: bookingRate && bookingRate !== 1 ? bookingRate : undefined,
    grossAmount: rawGross,
    adminFeeAmount: receiptAdminFee,
    netAmount: receiptNetAmount,
    grossIdrAmount: Math.round(rawGross * effReceiptRate),
    adminFeeIdrAmount: receiptAdminFeeIdr,
    netIdrAmount: receiptNetIdr,
    feeBearer: isPayIn ? (receiptAdminFee > 0 ? "CLIENT" : "NONE") : (rawPaymentBearer === "VENDOR" ? "VENDOR" : "NONE"),
    evidenceRef: payment?.number || undefined,
    authorizedClientFees: authorizedReceiptClientFees.length ? authorizedReceiptClientFees : undefined,
    totalBill: effectiveTotalBill,
    paidAmount: cumulativePaid,
    balanceDue,
    sellerName: company?.companyName || "TAMIMA HAJJ & UMRAH SERVICE",
    sellerLegalName: company?.legalName || "PT TAMIMA TOUR & TRAVEL",
    sellerAddress: company?.address || "",
    sellerPhone: company?.phone || "",
    sellerCity: company?.city || "Jakarta",
    logoData: company?.logoData,
    stampData: company?.stampData,
    signatureData: company?.signatureData,
    signerName: company?.signerName,
    signerRole: company?.signerRole,
    signedAt: company?.signatureData ? new Date().toISOString() : undefined,
    notes: cleanNotes,
    ...overrides,
  });
}

export function syncSavedDocumentWithBooking(params: {
  documentType: string;
  documentNumber: string;
  existingInvoiceData?: string | null;
  booking: BookingLike;
  payments: PaymentLike[];
  client?: PartyLike | null;
  vendor?: PartyLike | null;
  company?: CompanyLike | null;
  feeLedger?: Array<{
    id?: number;
    feeNumber?: string;
    bookingId?: number | null;
    feeBearer?: string;
    currency?: string;
    amount?: string | number;
    fxRate?: string | number;
    idrAmount?: string | number;
    clientAuthRef?: string | null;
    evidenceRef?: string;
    clientInvoiceLineId?: string | null;
    status?: string;
    notes?: string | null;
  }>;
}): {
  invoiceDataJson: string;
  total: number;
  currency: string;
  description: string;
  partyId: number | null;
} | null {
  const docType = String(params.documentType || "").toUpperCase();
  let existing: Record<string, unknown> = {};
  if (params.existingInvoiceData) {
    try {
      const parsed = JSON.parse(params.existingInvoiceData);
      if (parsed && typeof parsed === "object") existing = parsed as Record<string, unknown>;
    } catch {
      existing = {};
    }
  }

  const activePayments = (params.payments || []).filter(
    (p) =>
      !isPaymentVoidedOrReversal(p) &&
      !isRemittanceAdminFeePayment(p) &&
      !isPaymentPendingVendorDelivery(p)
  );

  if (docType === "INVOICE") {
    const fresh = buildInvoiceFromBooking({
      booking: params.booking,
      payments: activePayments,
      client: params.client,
      company: params.company,
      issueDate: typeof existing.invoiceDate === "string" && existing.invoiceDate ? existing.invoiceDate : undefined,
      feeLedger: params.feeLedger,
      overrides: {
        invoiceNumber: params.documentNumber || (typeof existing.invoiceNumber === "string" ? existing.invoiceNumber : undefined),
        poNumber: typeof existing.poNumber === "string" ? existing.poNumber : "",
        terms: typeof existing.terms === "string" && existing.terms ? existing.terms : undefined,
        importantNotice: typeof existing.importantNotice === "string" && existing.importantNotice ? existing.importantNotice : undefined,
        documentDesign: existing.documentDesign,
      },
    });
    const subtotalForeign = fresh.lineItems.reduce(
      (s, l) => s + Math.max(0, Number(l.lineTotal) || Number(l.quantity) * (l.ignoreDayMultiplier ? 1 : Number(l.day || 1)) * Number(l.price) - Number(l.discount || 0)),
      0
    );
    const totalVal = Math.round(subtotalForeign * 100) / 100;
    return {
      invoiceDataJson: JSON.stringify(fresh),
      total: totalVal,
      currency: fresh.fxPair || params.booking.clientCurrency || params.booking.currency || "SAR",
      description: `${params.booking.service} · ${params.booking.description || params.booking.reference}`,
      partyId: params.booking.clientId ?? null,
    };
  }

  if (docType === "CL") {
    const freshCl = buildClFromBooking({
      booking: params.booking,
      payments: activePayments,
      client: params.client,
      company: params.company,
      letterDate: typeof existing.letterDate === "string" && existing.letterDate ? existing.letterDate : undefined,
      overrides: {
        documentNumber: params.documentNumber || (typeof existing.documentNumber === "string" ? existing.documentNumber : undefined),
        terms: typeof existing.terms === "string" && existing.terms ? existing.terms : undefined,
        importantNotes: typeof existing.importantNotes === "string" && existing.importantNotes ? existing.importantNotes : undefined,
      },
    });
    return {
      invoiceDataJson: JSON.stringify(freshCl),
      total: Number(freshCl.totalAmount || params.booking.sell || 0),
      currency: freshCl.currency || params.booking.clientCurrency || params.booking.currency || "SAR",
      description: `${params.booking.service} · ${params.booking.description || params.booking.reference}`,
      partyId: params.booking.clientId ?? null,
    };
  }

  if (docType === "RECEIPT") {
    const matchedPayment =
      activePayments.find((p) => `KWT-${p.number}` === params.documentNumber) ||
      activePayments.find((p) => String(existing.receiptNumber || "") === `KWT-${p.number}`) ||
      activePayments[0];
    const isPayOut = matchedPayment ? String(matchedPayment.direction || "").toLowerCase() === "out" : false;
    const receiptParty = isPayOut ? params.vendor : params.client;
    const freshReceipt = buildReceiptFromBookingOrPayment({
      payment: matchedPayment,
      booking: params.booking,
      payments: activePayments,
      party: receiptParty,
      company: params.company,
      feeLedger: params.feeLedger,
      amount: matchedPayment ? undefined : 0,
      receiptDate: typeof existing.receiptDate === "string" && existing.receiptDate ? existing.receiptDate : undefined,
      overrides: {
        receiptNumber: params.documentNumber || (typeof existing.receiptNumber === "string" ? existing.receiptNumber : undefined),
      },
    });
    return {
      invoiceDataJson: JSON.stringify(freshReceipt),
      total: Number(freshReceipt.amount || 0),
      currency: freshReceipt.currency || params.booking.clientCurrency || params.booking.currency || "IDR",
      description: freshReceipt.forPayment || `${params.booking.service} · ${params.booking.reference}`,
      partyId: (isPayOut ? params.booking.vendorId : params.booking.clientId) ?? null,
    };
  }

  if (docType === "VOUCHER" && params.existingInvoiceData) {
    const freshVoucher = buildVoucherFromBooking({
      booking: params.booking,
      client: params.client,
      vendor: params.vendor,
      company: params.company,
      voucherDate: typeof existing.voucherDate === "string" && existing.voucherDate ? existing.voucherDate : undefined,
      overrides: {
        documentNumber: params.documentNumber || (typeof existing.documentNumber === "string" ? existing.documentNumber : undefined),
        notes: typeof existing.notes === "string" && existing.notes ? existing.notes : undefined,
      },
    });
    return {
      invoiceDataJson: JSON.stringify(freshVoucher),
      total: 0,
      currency: "",
      description: `${params.booking.service} · ${params.booking.description || params.booking.reference}`,
      partyId: params.booking.clientId ?? null,
    };
  }

  return null;
}

/* ==========================================================================
   DOCUMENT DESIGN & LAYOUT SETTINGS (PDF / A4 PRINT CUSTOMIZATION)
   ========================================================================== */

export type DocumentThemeColor = 'navy' | 'emerald' | 'amber' | 'royal' | 'crimson' | 'monochrome';
export type DocumentHeaderStyle = 'corporate' | 'modern' | 'minimal';
export type DocumentFontFamily = 'sans' | 'serif' | 'mono';
export type DocumentDensity = 'compact' | 'standard' | 'spacious';
export type DocumentWatermark = 'none' | 'lunas' | 'paid' | 'draft' | 'official' | 'custom';
export type DocumentReceiptBorder = 'guilloche' | 'double' | 'clean' | 'modern';

export type DocumentDesignSettings = {
  themeColor: DocumentThemeColor;
  primaryColor: string; // hex
  accentColor: string; // hex
  fontFamily: DocumentFontFamily;
  density: DocumentDensity;
  headerStyle: DocumentHeaderStyle;
  showLogo: boolean;
  showHeaderCompanyDetails: boolean;
  showLegalName: boolean;
  showLicenseKemenag: boolean;
  showTaxNumber: boolean;
  showBankDetails: boolean;
  showQrStamp: boolean;
  showStamp: boolean;
  showSignature: boolean;
  showWatermark: boolean;
  watermarkType: DocumentWatermark;
  customWatermarkText: string;
  watermarkOpacity: number;
  showTerms: boolean;
  receiptBorderStyle: DocumentReceiptBorder;
  clShowFlightDetails: boolean;
  clShowHotelsTable: boolean;
  clShowTransport: boolean;
  clShowHhr: boolean;
  clShowVisaHandling: boolean;
  clShowFinancialRecap: boolean;
  paperPaddingMm: number;
};

export const THEME_COLOR_PRESETS: Record<DocumentThemeColor, { name: string; primary: string; accent: string; bgSoft: string; border: string }> = {
  navy: {
    name: "Tamima Navy (Default)",
    primary: "#0f284e",
    accent: "#d97706",
    bgSoft: "#f8fafc",
    border: "#16325c",
  },
  emerald: {
    name: "Emerald Syariah (Umrah)",
    primary: "#065f46",
    accent: "#b45309",
    bgSoft: "#f0fdf4",
    border: "#047857",
  },
  royal: {
    name: "Royal Sapphire",
    primary: "#1e3a8a",
    accent: "#0284c7",
    bgSoft: "#eff6ff",
    border: "#1d4ed8",
  },
  amber: {
    name: "Warm Gold / Bronze",
    primary: "#78350f",
    accent: "#d97706",
    bgSoft: "#fffbeb",
    border: "#92400e",
  },
  crimson: {
    name: "Executive Crimson",
    primary: "#881337",
    accent: "#e11d48",
    bgSoft: "#fff1f2",
    border: "#9f1239",
  },
  monochrome: {
    name: "Monochrome Minimalist",
    primary: "#18181b",
    accent: "#52525b",
    bgSoft: "#f4f4f5",
    border: "#27272a",
  },
};

export const DEFAULT_DOCUMENT_DESIGN: DocumentDesignSettings = {
  themeColor: "navy",
  primaryColor: "#0f284e",
  accentColor: "#d97706",
  fontFamily: "sans",
  density: "standard",
  headerStyle: "corporate",
  showLogo: true,
  showHeaderCompanyDetails: true,
  showLegalName: true,
  showLicenseKemenag: true,
  showTaxNumber: true,
  showBankDetails: true,
  showQrStamp: true,
  showStamp: true,
  showSignature: true,
  showWatermark: false,
  watermarkType: "none",
  customWatermarkText: "TAMIMA OFFICIAL",
  watermarkOpacity: 0.08,
  showTerms: true,
  receiptBorderStyle: "guilloche",
  clShowFlightDetails: true,
  clShowHotelsTable: true,
  clShowTransport: true,
  clShowHhr: true,
  clShowVisaHandling: true,
  clShowFinancialRecap: true,
  paperPaddingMm: 8,
};

export function normalizeDocumentDesign(raw?: Partial<DocumentDesignSettings> | null): DocumentDesignSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_DOCUMENT_DESIGN };
  const theme = (raw.themeColor && THEME_COLOR_PRESETS[raw.themeColor]) ? raw.themeColor : DEFAULT_DOCUMENT_DESIGN.themeColor;
  const preset = THEME_COLOR_PRESETS[theme];

  return {
    themeColor: theme,
    primaryColor: typeof raw.primaryColor === "string" && raw.primaryColor ? raw.primaryColor : preset.primary,
    accentColor: typeof raw.accentColor === "string" && raw.accentColor ? raw.accentColor : preset.accent,
    fontFamily: ["sans", "serif", "mono"].includes(raw.fontFamily as string) ? (raw.fontFamily as DocumentFontFamily) : DEFAULT_DOCUMENT_DESIGN.fontFamily,
    density: ["compact", "standard", "spacious"].includes(raw.density as string) ? (raw.density as DocumentDensity) : DEFAULT_DOCUMENT_DESIGN.density,
    headerStyle: ["corporate", "modern", "minimal"].includes(raw.headerStyle as string) ? (raw.headerStyle as DocumentHeaderStyle) : DEFAULT_DOCUMENT_DESIGN.headerStyle,
    showLogo: raw.showLogo ?? DEFAULT_DOCUMENT_DESIGN.showLogo,
    showHeaderCompanyDetails: raw.showHeaderCompanyDetails ?? DEFAULT_DOCUMENT_DESIGN.showHeaderCompanyDetails,
    showLegalName: raw.showLegalName ?? DEFAULT_DOCUMENT_DESIGN.showLegalName,
    showLicenseKemenag: raw.showLicenseKemenag ?? DEFAULT_DOCUMENT_DESIGN.showLicenseKemenag,
    showTaxNumber: raw.showTaxNumber ?? DEFAULT_DOCUMENT_DESIGN.showTaxNumber,
    showBankDetails: raw.showBankDetails ?? DEFAULT_DOCUMENT_DESIGN.showBankDetails,
    showQrStamp: raw.showQrStamp ?? DEFAULT_DOCUMENT_DESIGN.showQrStamp,
    showStamp: raw.showStamp ?? DEFAULT_DOCUMENT_DESIGN.showStamp,
    showSignature: raw.showSignature ?? DEFAULT_DOCUMENT_DESIGN.showSignature,
    showWatermark: raw.showWatermark ?? DEFAULT_DOCUMENT_DESIGN.showWatermark,
    watermarkType: ["none", "lunas", "paid", "draft", "official", "custom"].includes(raw.watermarkType as string) ? (raw.watermarkType as DocumentWatermark) : DEFAULT_DOCUMENT_DESIGN.watermarkType,
    customWatermarkText: typeof raw.customWatermarkText === "string" ? raw.customWatermarkText : DEFAULT_DOCUMENT_DESIGN.customWatermarkText,
    watermarkOpacity: typeof raw.watermarkOpacity === "number" ? Math.max(0.02, Math.min(0.4, raw.watermarkOpacity)) : DEFAULT_DOCUMENT_DESIGN.watermarkOpacity,
    showTerms: raw.showTerms ?? DEFAULT_DOCUMENT_DESIGN.showTerms,
    receiptBorderStyle: ["guilloche", "double", "clean", "modern"].includes(raw.receiptBorderStyle as string) ? (raw.receiptBorderStyle as DocumentReceiptBorder) : DEFAULT_DOCUMENT_DESIGN.receiptBorderStyle,
    clShowFlightDetails: raw.clShowFlightDetails ?? DEFAULT_DOCUMENT_DESIGN.clShowFlightDetails,
    clShowHotelsTable: raw.clShowHotelsTable ?? DEFAULT_DOCUMENT_DESIGN.clShowHotelsTable,
    clShowTransport: raw.clShowTransport ?? DEFAULT_DOCUMENT_DESIGN.clShowTransport,
    clShowHhr: raw.clShowHhr ?? DEFAULT_DOCUMENT_DESIGN.clShowHhr,
    clShowVisaHandling: raw.clShowVisaHandling ?? DEFAULT_DOCUMENT_DESIGN.clShowVisaHandling,
    clShowFinancialRecap: raw.clShowFinancialRecap ?? DEFAULT_DOCUMENT_DESIGN.clShowFinancialRecap,
    paperPaddingMm: typeof raw.paperPaddingMm === "number" ? Math.max(4, Math.min(20, raw.paperPaddingMm)) : DEFAULT_DOCUMENT_DESIGN.paperPaddingMm,
  };
}

