import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export type TravelCurrency = "SAR" | "USD" | "IDR";
export type TravelServiceCategory =
  | "ZIARAT"
  | "VISA"
  | "CITY_TOUR"
  | "HANDLING"
  | "TRANSPORT"
  | "CATERING"
  | "LOUNGE"
  | "OTHER";
export type DepartureStatus = "PLANNED" | "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type VisaAppStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "PROCESSING"
  | "APPROVED"
  | "ISSUED"
  | "REJECTED"
  | "EXPIRED"
  | "CANCELLED";
export type TravelDocCategory =
  | "PASSPORT"
  | "VISA"
  | "MOFA"
  | "INSURANCE"
  | "VACCINE"
  | "TICKET"
  | "VOUCHER"
  | "CONFIRMATION"
  | "CONTRACT"
  | "OTHER";
export type TravelDocProcessingStatus =
  | "DRAFT"
  | "PENDING"
  | "SUBMITTED"
  | "PROCESSING"
  | "VERIFIED"
  | "ISSUED"
  | "REJECTED"
  | "EXPIRED"
  | "SUPERSEDED";
export type VoucherType =
  | "SERVICE_VOUCHER"
  | "CONFIRMATION"
  | "ZIARAT_VOUCHER"
  | "VISA_CONFIRMATION"
  | "HOTEL_VOUCHER"
  | "TRANSPORT_VOUCHER";
export type VoucherStatus = "DRAFT" | "ISSUED" | "SENT" | "CONFIRMED" | "COMPLETED" | "CANCELLED";

export type ExpiryState = "EXPIRED" | "EXPIRING_SOON" | "VALID" | "NO_EXPIRY";

export const TRAVEL_SERVICE_CATEGORIES: readonly TravelServiceCategory[] = [
  "ZIARAT",
  "VISA",
  "CITY_TOUR",
  "HANDLING",
  "TRANSPORT",
  "CATERING",
  "LOUNGE",
  "OTHER",
];

export const VISA_TYPES: readonly string[] = [
  "UMRAH_VISA",
  "TOURIST_VISA",
  "BUSINESS_VISA",
  "TRANSIT_VISA",
  "GROUP_VISA",
  "RE_ENTRY",
];

export const TRAVEL_DOC_CATEGORIES: readonly TravelDocCategory[] = [
  "PASSPORT",
  "VISA",
  "MOFA",
  "INSURANCE",
  "VACCINE",
  "TICKET",
  "VOUCHER",
  "CONFIRMATION",
  "CONTRACT",
  "OTHER",
];

export const TRAVEL_DOC_STATUSES: readonly TravelDocProcessingStatus[] = [
  "DRAFT",
  "PENDING",
  "SUBMITTED",
  "PROCESSING",
  "VERIFIED",
  "ISSUED",
  "REJECTED",
  "EXPIRED",
  "SUPERSEDED",
];

export const VOUCHER_TYPES: readonly VoucherType[] = [
  "SERVICE_VOUCHER",
  "CONFIRMATION",
  "ZIARAT_VOUCHER",
  "VISA_CONFIRMATION",
  "HOTEL_VOUCHER",
  "TRANSPORT_VOUCHER",
];

export const VOUCHER_STATUSES: readonly VoucherStatus[] = [
  "DRAFT",
  "ISSUED",
  "SENT",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
];

export const VISA_APP_STATUSES: readonly VisaAppStatus[] = [
  "DRAFT",
  "SUBMITTED",
  "PROCESSING",
  "APPROVED",
  "ISSUED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED",
];

export const DEPARTURE_STATUSES: readonly DepartureStatus[] = [
  "PLANNED",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

export const DEFAULT_FX_TO_IDR: Record<TravelCurrency, number> = {
  IDR: 1,
  SAR: 4300,
  USD: 16200,
};

export interface TravelServiceCatalogItem {
  id: number;
  code: string;
  name: string;
  category: string;
  city: string | null;
  durationLabel: string | null;
  shirkaId: number | null;
  vendorPartyId: number | null;
  currency: string;
  providerCost: string | number;
  sellPrice: string | number;
  fxRateToIdr: string | number;
  providerCostIdr: string | number;
  sellPriceIdr: string | number;
  validityDays: number | null;
  requiredDocs: string | null;
  description: string | null;
  status: string;
}

export interface ZiaratPackageItem {
  id: number;
  code: string;
  name: string;
  serviceCatalogId: number | null;
  city: string;
  durationDays: number;
  minPax: number;
  maxPax: number;
  shirkaId: number | null;
  vendorPartyId: number | null;
  currency: string;
  providerCost: string | number;
  sellPrice: string | number;
  fxRateToIdr: string | number;
  providerCostIdr: string | number;
  sellPriceIdr: string | number;
  highlights: string | null;
  inclusions: string | null;
  exclusions: string | null;
  status: string;
}

export interface ZiaratDepartureItem {
  id: number;
  departureCode: string;
  packageId: number;
  bookingId: number | null;
  groupId: number | null;
  shirkaId: number | null;
  vendorPartyId: number | null;
  departureDate: string;
  returnDate: string;
  paxQuota: number;
  paxBooked: number;
  guideName: string | null;
  guidePhone: string | null;
  meetingPoint: string | null;
  currency: string;
  providerCostTotal: string | number;
  sellPriceTotal: string | number;
  fxRateToIdr: string | number;
  providerCostIdr: string | number;
  sellPriceIdr: string | number;
  status: string;
  notes: string | null;
}

export interface VisaApplicationItem {
  id: number;
  applicationCode: string;
  bookingId: number;
  serviceCatalogId: number | null;
  passengerId: number | null;
  hhrPassengerId: number | null;
  applicantName: string;
  passportNumber: string | null;
  passportExpiry: string | null;
  nationality: string | null;
  visaType: string;
  shirkaId: number | null;
  vendorPartyId: number | null;
  mofaNumber: string | null;
  visaNumber: string | null;
  submittedDate: string | null;
  approvedDate: string | null;
  issuedDate: string | null;
  expiryDate: string | null;
  currency: string;
  providerCost: string | number;
  sellPrice: string | number;
  fxRateToIdr: string | number;
  providerCostIdr: string | number;
  sellPriceIdr: string | number;
  status: string;
  notes: string | null;
}

export interface TravelDocumentItem {
  id: number;
  docCode: string;
  bookingId: number;
  visaApplicationId: number | null;
  departureId: number | null;
  passengerId: number | null;
  pgDocumentId: number | null;
  docCategory: string;
  title: string;
  documentNumber: string | null;
  version: number;
  parentDocumentId: number | null;
  isLatest: boolean;
  issueDate: string | null;
  expiryDate: string | null;
  processingStatus: string;
  fileName: string | null;
  mimeType: string | null;
  fileSize: number | null;
  fileUrl: string | null;
  notes: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface ServiceVoucherItem {
  id: number;
  voucherNumber: string;
  voucherType: string;
  bookingId: number;
  serviceCatalogId: number | null;
  departureId: number | null;
  visaApplicationId: number | null;
  shirkaId: number | null;
  vendorPartyId: number | null;
  clientPartyId: number | null;
  pgDocumentId: number | null;
  title: string;
  serviceDate: string | null;
  validUntil: string | null;
  issueDate: string;
  paxCount: number;
  confirmationRef: string | null;
  meetingInfo: string | null;
  currency: string;
  providerCost: string | number;
  sellPrice: string | number;
  fxRateToIdr: string | number;
  providerCostIdr: string | number;
  sellPriceIdr: string | number;
  status: string;
  version: number;
  parentVoucherId: number | null;
  isLatest: boolean;
  issuedAt: string | null;
  notes: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface TravelDocAuditLogItem {
  id: number;
  entityType: string;
  entityId: number;
  version: number | null;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  actorUid: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  summary: string;
  metadataJson: string | null;
  createdAt: string;
}

export function isValidIsoDateStr(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").trim());
}

/** Allow only relative paths starting with `/` or http/https URLs (blocks javascript:/data:/vbscript:). */
export function sanitizeSafeDocUrl(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (s.startsWith("/") && !s.startsWith("//")) return s.slice(0, 1000);
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString().slice(0, 1000);
    }
    return null;
  } catch {
    return null;
  }
}

export function computePricingIdr(params: {
  currency: string;
  providerCost: number | string;
  sellPrice: number | string;
  fxRateToIdr?: number | string | null;
}): {
  currency: TravelCurrency;
  providerCost: number;
  sellPrice: number;
  fxRateToIdr: number;
  providerCostIdr: number;
  sellPriceIdr: number;
  marginAmount: number;
  marginIdr: number;
  marginPct: number;
} {
  const rawCcy = String(params.currency || "SAR").toUpperCase();
  const currency: TravelCurrency =
    rawCcy === "USD" ? "USD" : rawCcy === "IDR" ? "IDR" : "SAR";
  const providerCost = Math.max(0, Number(params.providerCost) || 0);
  const sellPrice = Math.max(0, Number(params.sellPrice) || 0);
  const suppliedFx = Number(params.fxRateToIdr);
  const fxRateToIdr =
    currency === "IDR"
      ? 1
      : Number.isFinite(suppliedFx) && suppliedFx > 0
      ? suppliedFx
      : DEFAULT_FX_TO_IDR[currency];
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const providerCostIdr = round2(providerCost * fxRateToIdr);
  const sellPriceIdr = round2(sellPrice * fxRateToIdr);
  const marginAmount = round2(sellPrice - providerCost);
  const marginIdr = round2(sellPriceIdr - providerCostIdr);
  const marginPct = sellPriceIdr > 0 ? round2((marginIdr / sellPriceIdr) * 100) : 0;
  return {
    currency,
    providerCost: round2(providerCost),
    sellPrice: round2(sellPrice),
    fxRateToIdr: round2(fxRateToIdr * 100) / 100,
    providerCostIdr,
    sellPriceIdr,
    marginAmount,
    marginIdr,
    marginPct,
  };
}

export function evaluateDocumentExpiry(
  expiryDate: string | null | undefined,
  referenceDate: string = new Date().toISOString().slice(0, 10),
  warningThresholdDays = 30
): { state: ExpiryState; daysRemaining: number | null; label: string } {
  const exp = String(expiryDate || "").slice(0, 10);
  if (!isValidIsoDateStr(exp)) {
    return { state: "NO_EXPIRY", daysRemaining: null, label: "No expiry" };
  }
  const ref = isValidIsoDateStr(referenceDate) ? referenceDate : new Date().toISOString().slice(0, 10);
  const diffDays = Math.round(
    (new Date(`${exp}T12:00:00Z`).getTime() - new Date(`${ref}T12:00:00Z`).getTime()) / 86400000
  );
  if (diffDays < 0) {
    return { state: "EXPIRED", daysRemaining: diffDays, label: `Expired ${Math.abs(diffDays)}d ago` };
  }
  if (diffDays <= warningThresholdDays) {
    return {
      state: "EXPIRING_SOON",
      daysRemaining: diffDays,
      label: diffDays === 0 ? "Expires today" : `Expires in ${diffDays}d`,
    };
  }
  return { state: "VALID", daysRemaining: diffDays, label: `Valid (${diffDays}d)` };
}

export function validateVisaStatusTransition(
  fromStatus: string,
  toStatus: string
): { ok: true } | { ok: false; error: string } {
  const from = String(fromStatus || "DRAFT").toUpperCase();
  const to = String(toStatus || "").toUpperCase();
  if (!(VISA_APP_STATUSES as readonly string[]).includes(to)) {
    return { ok: false, error: `Invalid visa application status: ${to}.` };
  }
  if (from === to) return { ok: true };
  const allowed: Record<string, string[]> = {
    DRAFT: ["SUBMITTED", "PROCESSING", "CANCELLED"],
    SUBMITTED: ["PROCESSING", "APPROVED", "ISSUED", "REJECTED", "CANCELLED"],
    PROCESSING: ["APPROVED", "ISSUED", "REJECTED", "CANCELLED"],
    APPROVED: ["ISSUED", "EXPIRED", "CANCELLED"],
    ISSUED: ["EXPIRED", "CANCELLED"],
    REJECTED: ["DRAFT", "SUBMITTED", "CANCELLED"],
    EXPIRED: ["DRAFT", "SUBMITTED", "CANCELLED"],
    CANCELLED: ["DRAFT"],
  };
  if ((allowed[from] || []).includes(to)) return { ok: true };
  return { ok: false, error: `Cannot transition visa application from ${from} to ${to}.` };
}

export function validateVoucherStatusTransition(
  fromStatus: string,
  toStatus: string
): { ok: true } | { ok: false; error: string } {
  const from = String(fromStatus || "DRAFT").toUpperCase();
  const to = String(toStatus || "").toUpperCase();
  if (!(VOUCHER_STATUSES as readonly string[]).includes(to)) {
    return { ok: false, error: `Invalid voucher status: ${to}.` };
  }
  if (from === to) return { ok: true };
  const allowed: Record<string, string[]> = {
    DRAFT: ["ISSUED", "SENT", "CONFIRMED", "CANCELLED"],
    ISSUED: ["SENT", "CONFIRMED", "COMPLETED", "CANCELLED"],
    SENT: ["CONFIRMED", "COMPLETED", "CANCELLED"],
    CONFIRMED: ["COMPLETED", "CANCELLED"],
    COMPLETED: [],
    CANCELLED: ["DRAFT"],
  };
  if ((allowed[from] || []).includes(to)) return { ok: true };
  return { ok: false, error: `Cannot transition voucher from ${from} to ${to}.` };
}

export function summarizeTravelDocsOverview(params: {
  todayDate: string;
  departures: ZiaratDepartureItem[];
  visaApplications: VisaApplicationItem[];
  documents: TravelDocumentItem[];
  vouchers: ServiceVoucherItem[];
}): {
  activeDepartures: number;
  visaDraftOrPending: number;
  visaIssued: number;
  visaRejected: number;
  expiringDocsCount: number;
  expiredDocsCount: number;
  activeVouchersCount: number;
  completedVouchersCount: number;
  totalProviderCostIdr: number;
  totalSellPriceIdr: number;
  totalMarginIdr: number;
} {
  const { todayDate, departures, visaApplications, documents, vouchers } = params;
  const activeDepartures = departures.filter(
    (d) => !["COMPLETED", "CANCELLED"].includes(String(d.status).toUpperCase())
  ).length;
  const visaDraftOrPending = visaApplications.filter((v) =>
    ["DRAFT", "SUBMITTED", "PROCESSING", "APPROVED"].includes(String(v.status).toUpperCase())
  ).length;
  const visaIssued = visaApplications.filter(
    (v) => String(v.status).toUpperCase() === "ISSUED"
  ).length;
  const visaRejected = visaApplications.filter(
    (v) => String(v.status).toUpperCase() === "REJECTED"
  ).length;

  let expiringDocsCount = 0;
  let expiredDocsCount = 0;
  for (const d of documents) {
    if (!d.isLatest || String(d.processingStatus).toUpperCase() === "SUPERSEDED") continue;
    const exp = evaluateDocumentExpiry(d.expiryDate, todayDate, 30);
    if (exp.state === "EXPIRED") expiredDocsCount += 1;
    else if (exp.state === "EXPIRING_SOON") expiringDocsCount += 1;
  }
  for (const v of visaApplications) {
    if (String(v.status).toUpperCase() === "CANCELLED") continue;
    const exp = evaluateDocumentExpiry(v.expiryDate, todayDate, 30);
    if (exp.state === "EXPIRED") expiredDocsCount += 1;
    else if (exp.state === "EXPIRING_SOON") expiringDocsCount += 1;
  }

  const latestVouchers = vouchers.filter((v) => v.isLatest);
  const activeVouchersCount = latestVouchers.filter(
    (v) => !["CANCELLED", "COMPLETED"].includes(String(v.status).toUpperCase())
  ).length;
  const completedVouchersCount = latestVouchers.filter(
    (v) => String(v.status).toUpperCase() === "COMPLETED"
  ).length;

  let totalProviderCostIdr = 0;
  let totalSellPriceIdr = 0;
  for (const d of departures) {
    if (String(d.status).toUpperCase() === "CANCELLED") continue;
    totalProviderCostIdr += Number(d.providerCostIdr) || 0;
    totalSellPriceIdr += Number(d.sellPriceIdr) || 0;
  }
  for (const v of visaApplications) {
    if (String(v.status).toUpperCase() === "CANCELLED") continue;
    totalProviderCostIdr += Number(v.providerCostIdr) || 0;
    totalSellPriceIdr += Number(v.sellPriceIdr) || 0;
  }
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return {
    activeDepartures,
    visaDraftOrPending,
    visaIssued,
    visaRejected,
    expiringDocsCount,
    expiredDocsCount,
    activeVouchersCount,
    completedVouchersCount,
    totalProviderCostIdr: round2(totalProviderCostIdr),
    totalSellPriceIdr: round2(totalSellPriceIdr),
    totalMarginIdr: round2(totalSellPriceIdr - totalProviderCostIdr),
  };
}

function pdfSafeText(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E]/g, "?")
    .trim();
}

export interface VoucherPdfPayload {
  voucherNumber: string;
  voucherType: string;
  status: string;
  version: number;
  title: string;
  companyName: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  bookingReference: string;
  clientName?: string | null;
  providerName?: string | null;
  confirmationRef?: string | null;
  issueDate: string;
  serviceDate?: string | null;
  validUntil?: string | null;
  paxCount: number;
  currency: string;
  sellPrice: number;
  meetingInfo?: string | null;
  notes?: string | null;
  includeFinancials?: boolean;
  providerCost?: number;
  issuedAt?: string | null;
}

/**
 * Generates a real, printable A4 Tamima Service Voucher / Confirmation Document PDF using pdf-lib.
 * Never embeds provider cost on customer-facing copies unless includeFinancials === true.
 */
export async function buildServiceVoucherPdf(payload: VoucherPdfPayload): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.067, 0.145, 0.278);
  const orange = rgb(0.922, 0.424, 0.086);
  const ink = rgb(0.11, 0.14, 0.2);
  const muted = rgb(0.42, 0.47, 0.55);
  const border = rgb(0.84, 0.87, 0.91);
  const softBg = rgb(0.96, 0.97, 0.99);
  const white = rgb(1, 1, 1);

  const W = 595.28;
  const H = 841.89;
  const M = 38;
  const CW = W - M * 2;

  // Header band
  page.drawRectangle({ x: 0, y: H - 108, width: W, height: 108, color: navy });
  page.drawRectangle({ x: 0, y: H - 113, width: W, height: 5, color: orange });

  page.drawText(pdfSafeText(payload.companyName || "TAMIMA BUSINESS OPERATIONS").toUpperCase(), {
    x: M,
    y: H - 46,
    size: 16,
    font: fontBold,
    color: white,
  });
  if (payload.companyAddress) {
    page.drawText(pdfSafeText(payload.companyAddress).slice(0, 86), {
      x: M,
      y: H - 64,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.82, 0.86, 0.92),
    });
  }
  if (payload.companyPhone) {
    page.drawText(pdfSafeText(payload.companyPhone).slice(0, 60), {
      x: M,
      y: H - 78,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.82, 0.86, 0.92),
    });
  }

  const badgeLabel = pdfSafeText(payload.voucherType.replace(/_/g, " "));
  page.drawText(badgeLabel, {
    x: W - M - fontBold.widthOfTextAtSize(badgeLabel, 11),
    y: H - 45,
    size: 11,
    font: fontBold,
    color: orange,
  });
  const docNoLine = `${pdfSafeText(payload.voucherNumber)} (v${payload.version})`;
  page.drawText(docNoLine, {
    x: W - M - fontBold.widthOfTextAtSize(docNoLine, 12),
    y: H - 64,
    size: 12,
    font: fontBold,
    color: white,
  });
  const statusLine = `STATUS: ${pdfSafeText(payload.status)}`;
  page.drawText(statusLine, {
    x: W - M - fontBold.widthOfTextAtSize(statusLine, 9),
    y: H - 82,
    size: 9,
    font: fontBold,
    color: rgb(0.75, 0.95, 0.84),
  });

  let y = H - 142;
  page.drawText(pdfSafeText(payload.title).slice(0, 74), {
    x: M,
    y,
    size: 15,
    font: fontBold,
    color: navy,
  });
  y -= 24;

  // Info grid box
  const boxH = 122;
  page.drawRectangle({ x: M, y: y - boxH, width: CW, height: boxH, color: softBg, borderColor: border, borderWidth: 1 });
  const drawField = (label: string, value: string, x: number, fy: number) => {
    page.drawText(pdfSafeText(label).toUpperCase(), { x, y: fy, size: 7.5, font: fontBold, color: muted });
    page.drawText(pdfSafeText(value || "-").slice(0, 40), { x, y: fy - 14, size: 10.5, font: fontBold, color: ink });
  };
  const col2 = M + CW / 2 + 12;
  drawField("Booking Reference", payload.bookingReference, M + 14, y - 18);
  drawField("Confirmation Ref", payload.confirmationRef || "-", col2, y - 18);
  drawField("Client / Agency", payload.clientName || "-", M + 14, y - 54);
  drawField("Provider / Shirka", payload.providerName || "-", col2, y - 54);
  drawField("Issue Date", payload.issueDate, M + 14, y - 90);
  drawField("Service Date / Valid Until", `${payload.serviceDate || "-"} / ${payload.validUntil || "-"}`, col2, y - 90);

  y -= boxH + 22;

  // Service summary table
  page.drawRectangle({ x: M, y: y - 24, width: CW, height: 24, color: navy });
  page.drawText("ITEM / DESCRIPTION", { x: M + 12, y: y - 15, size: 8.5, font: fontBold, color: white });
  page.drawText("PAX", { x: M + CW - 160, y: y - 15, size: 8.5, font: fontBold, color: white });
  page.drawText("AMOUNT", { x: M + CW - 92, y: y - 15, size: 8.5, font: fontBold, color: white });
  y -= 24;

  const rowH = 38;
  page.drawRectangle({ x: M, y: y - rowH, width: CW, height: rowH, color: white, borderColor: border, borderWidth: 1 });
  page.drawText(pdfSafeText(payload.title).slice(0, 56), { x: M + 12, y: y - 22, size: 10, font: fontRegular, color: ink });
  page.drawText(String(payload.paxCount || 1), { x: M + CW - 160, y: y - 22, size: 10, font: fontBold, color: ink });
  const priceText = `${pdfSafeText(payload.currency)} ${Number(payload.sellPrice || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  page.drawText(priceText, {
    x: Math.max(M + CW - 125, M + CW - 12 - fontBold.widthOfTextAtSize(priceText, 10)),
    y: y - 22,
    size: 10,
    font: fontBold,
    color: navy,
  });
  y -= rowH + 14;

  if (payload.includeFinancials && payload.providerCost !== undefined) {
    const costText = `Internal Provider Cost (HPP): ${pdfSafeText(payload.currency)} ${Number(payload.providerCost).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    page.drawText(costText, { x: M, y, size: 9, font: fontRegular, color: muted });
    y -= 18;
  }

  // Meeting point & notes
  if (payload.meetingInfo) {
    page.drawText("MEETING POINT / OPERATIONAL INSTRUCTIONS", { x: M, y, size: 8, font: fontBold, color: orange });
    y -= 14;
    page.drawText(pdfSafeText(payload.meetingInfo).slice(0, 110), { x: M, y, size: 9.5, font: fontRegular, color: ink });
    y -= 24;
  }

  if (payload.notes) {
    page.drawText("TERMS & NOTES", { x: M, y, size: 8, font: fontBold, color: muted });
    y -= 14;
    const chunks = pdfSafeText(payload.notes).match(/.{1,92}(\s|$)/g) || [];
    for (const line of chunks.slice(0, 6)) {
      page.drawText(line.trim(), { x: M, y, size: 9, font: fontRegular, color: ink });
      y -= 13;
    }
    y -= 10;
  }

  // Footer
  page.drawLine({ start: { x: M, y: 74 }, end: { x: W - M, y: 74 }, thickness: 0.75, color: border });
  page.drawText(
    `Issued electronically by ${pdfSafeText(payload.companyName || "TAMIMA")} | Document v${payload.version}${payload.issuedAt ? ` | ${pdfSafeText(payload.issuedAt).slice(0, 19)}` : ""}`,
    { x: M, y: 56, size: 8, font: fontRegular, color: muted }
  );
  page.drawText("Verify reference number before service redemption.", {
    x: M,
    y: 44,
    size: 8,
    font: fontRegular,
    color: muted,
  });

  return await doc.save();
}

export function safeCsvCell(value: unknown): string {
  let s = String(value ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}
