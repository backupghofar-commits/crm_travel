"use client";

import {
  CalendarDays,
  CheckCircle2,
  Eye,
  Hotel,
  Layers,
  LayoutGrid,
  MapPinned,
  Plane,
  Stamp,
  TrainFront,
  BusFront,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  computeBookingSideProgress,
  extractPaymentTenorFromBooking,
  formatPaymentPct,
  getServiceDisplayLabel,
  isOtherService,
  isServiceKey,
  resolveBookingSpecProfile,
  type ServiceDetails,
} from "@/lib/calc";
import type { FeeLedgerSummaryLike, JournalEntrySummaryLike } from "@/lib/statement-calc";

export type Booking = {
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
  clientContractRate?: string | null;
  vendorContractRate?: string | null;
  rateLockedAt?: string | null;
  serviceDetails: string | null;
  invoiceDate: string;
  status: string;
};

export type Party = {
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

export type Payment = {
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
  grossAmount?: string | number | null;
  feeAmount?: string | number | null;
  netAmount?: string | number | null;
  feeBearer?: string | null;
  vendorSettlementModel?: string | null;
  journalEntryId?: number | null;
  bankOutflowAmount?: string | number | null;
  bankOutflowBaseIdr?: string | number | null;
  sourceAccountId?: number | null;
  sourceAccountName?: string | null;
  destinationAccountId?: number | null;
  destinationAccountName?: string | null;
  termin: number | null;
  approvalStatus: string;
  notes: string | null;
  attachmentName: string | null;
};

export type Account = {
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

export type BookingModuleData = {
  parties: Party[];
  bookings: Booking[];
  payments: Payment[];
  accounts?: Account[];
  remittances?: Array<{
    id: number;
    name: string;
    code: string;
    status: string;
    minAdminFee?: string | number | null;
    adminFeeCurrency?: string | null;
  }>;
  feeLedger?: FeeLedgerSummaryLike[];
  journalEntries?: JournalEntrySummaryLike[];
  settings?: {
    companyProfile?: {
      companyName?: string;
      legalName?: string;
      address?: string;
      city?: string;
      postalCode?: string;
      country?: string;
      phone?: string;
      email?: string;
      taxNumber?: string;
      bankName?: string;
      bankAccountName?: string;
      bankAccountNumber?: string;
      logoData?: string;
      stampData?: string;
      signatureData?: string;
      signerName?: string;
      signerRole?: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
};

const num = (v: number | string | null | undefined) => Number(v || 0);
export const today = () => new Date().toISOString().slice(0, 10);

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function parseServiceDetails(b: Booking): ServiceDetails | null {
  if (!b.serviceDetails || !isServiceKey(b.service)) return null;
  try {
    const parsed = JSON.parse(b.serviceDetails);
    return parsed && typeof parsed === "object" ? (parsed as ServiceDetails) : null;
  } catch {
    return null;
  }
}

export function sellCur(b: Booking) {
  return b.clientCurrency || b.currency;
}

export function costCur(b: Booking) {
  return b.vendorCurrency || b.currency;
}

export function formatCurrency(v: number | string | null | undefined, currency = "SAR"): string {
  const val = Number(v || 0);
  const cur = (currency || "SAR").toUpperCase();
  if (cur === "IDR") {
    return `Rp ${Math.round(val).toLocaleString("id-ID")}`;
  }
  if (cur === "USD") {
    return `$${val.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }
  return `${cur} ${val.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function getBookingTemporalInfo(b: Booking, refDate: string = today()) {
  const details = parseServiceDetails(b);
  const nights = details?.quantities?.nights || details?.quantities?.days || details?.daysTotal || 1;
  const hasExplicitStart = Boolean(details?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(details.startDate));
  const hasExplicitEnd = Boolean(details?.endDate && /^\d{4}-\d{2}-\d{2}$/.test(details.endDate));
  const startDate = hasExplicitStart ? (details!.startDate as string) : b.invoiceDate;
  const endDate = hasExplicitEnd
    ? ((details!.endDate as string) >= startDate ? (details!.endDate as string) : startDate)
    : b.service === "Hotel" || b.service === "Vehicle" || b.service === "LA B2B" || b.service === "LA / City Tour"
      ? addDays(startDate, Math.max(1, nights))
      : startDate;

  const isArchived = b.status === "Archived";
  const isExplicitlyExpired =
    !isArchived &&
    (b.status === "Expired" ||
      b.status === "Cancelled" ||
      b.status === "Completed" ||
      b.status === "Dibatalkan" ||
      b.status === "Selesai");

  const isPast = endDate < refDate;
  const isExpired = !isArchived && (isExplicitlyExpired || isPast);
  const isToday = !isArchived && startDate <= refDate && endDate >= refDate;
  const isUpcoming = !isArchived && startDate > refDate;

  return {
    startDate,
    endDate,
    startEta: details?.startEta || "",
    endEtd: details?.endEtd || "",
    durationDays: Math.max(1, Math.round((new Date(`${endDate}T12:00:00`).getTime() - new Date(`${startDate}T12:00:00`).getTime()) / 86400000) || (b.service === "Hotel" || b.service === "Vehicle" || b.service === "LA B2B" ? Math.max(1, nights) : 1)),
    isArchived,
    isExpired,
    isToday,
    isUpcoming,
    isExplicitlyExpired,
    statusLabel: isArchived
      ? "Archived"
      : isExplicitlyExpired
      ? b.status
      : isExpired
      ? "Expired / Selesai"
      : isToday
      ? "Aktif (Hari Ini)"
      : "Aktif",
    badgeTone: isArchived || isExpired ? "neutral" : isToday ? "warning" : "success",
  };
}

export function getServiceIcon(service: string) {
  const s = service.toLowerCase();
  if (s.includes("la b2b") || s === "la b2b") return Layers;
  if (s.includes("hotel")) return Hotel;
  if (s.includes("visa")) return Stamp;
  if (s.includes("ticket") || s.includes("flight") || s.includes("pesawat"))
    return Plane;
  if (s.includes("haramain") || s.includes("train") || s.includes("kereta"))
    return TrainFront;
  if (s.includes("vehicle") || s.includes("armada") || s.includes("bus"))
    return BusFront;
  if (
    s.includes("other") ||
    s.includes("handling") ||
    s.includes("catering") ||
    s.includes("al baik") ||
    s.includes("lounge") ||
    s.includes("tour") ||
    s.includes("city")
  )
    return LayoutGrid;
  return CalendarDays;
}

export function getServiceBadgeColor(service: string) {
  const s = service.toLowerCase();
  if (s.includes("la b2b") || s === "la b2b")
    return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (s.includes("hotel"))
    return "bg-blue-50 text-blue-700 border-blue-200";
  if (s.includes("visa"))
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s.includes("ticket") || s.includes("flight"))
    return "bg-sky-50 text-sky-700 border-sky-200";
  if (s.includes("haramain") || s.includes("train"))
    return "bg-amber-50 text-amber-700 border-amber-200";
  if (s.includes("vehicle") || s.includes("armada"))
    return "bg-purple-50 text-purple-700 border-purple-200";
  return "bg-slate-50 text-slate-700 border-slate-200";
}

export function getBookingBriefDetail(b: Booking): string {
  const details = parseServiceDetails(b);
  const profile = resolveBookingSpecProfile(b, details);
  const etaEtdSuffix =
    details?.startEta || details?.endEtd
      ? ` · ${[details?.startEta, details?.endEtd].filter(Boolean).join(" → ")}`
      : "";
  if (b.service === "LA B2B" || details?.isLaB2B) {
    const pkgName = profile.packageName || "Paket LA B2B";
    if (details?.laMode === "SUMMARY" || details?.hideComponentBreakdown === true) {
      const itemCount = details?.laSummaryItems?.length || 0;
      const itemLabel = itemCount > 0 ? `${itemCount} Item Produk` : profile.quantityPrimary;
      return `${pkgName} · ${itemLabel}${etaEtdSuffix}`;
    }
    const compCount = profile.laComponents?.length ? `${profile.laComponents.length} Komponen Terpadu` : "Komponen Terpadu";
    return `${pkgName} · ${compCount} · ${profile.quantityPrimary}${etaEtdSuffix}`;
  }
  if (b.service === "Hotel") {
    const isVilla = profile.hotelPropertyType === "Villa";
    const hotel = profile.hotelName || (isVilla ? "Villa" : "Hotel");
    const city = profile.hotelCity ? ` (${profile.hotelCity})` : "";
    const breakdown = profile.roomBreakdownText ? ` (${profile.roomBreakdownText})` : "";
    return `${hotel}${city} · ${profile.quantityPrimary}${breakdown}${etaEtdSuffix}`;
  }
  if (b.service === "Visa") {
    const prod = profile.visaProduct || "Visa Umroh";
    return `${prod} · ${profile.quantityBreakdown || profile.quantityPrimary}${etaEtdSuffix}`;
  }
  if (b.service === "Vehicle") {
    const route = profile.armadaRoute || "Sewa Armada";
    const type = profile.vehicleType ? ` (${profile.vehicleType})` : "";
    return `${route}${type} · ${profile.quantityPrimary}${etaEtdSuffix}`;
  }
  if (b.service === "Ticket" || b.service === "Haramain") {
    const label = [profile.airline, profile.route].filter(Boolean).join(" · ") || "Rute Perjalanan";
    return `${label} · ${profile.quantityPrimary}${etaEtdSuffix}`;
  }
  if (isOtherService(b.service)) {
    if (profile.laComponents?.length) {
      const names = profile.laComponents.map((c) => c.name).filter(Boolean).slice(0, 2).join(", ");
      const more = profile.laComponents.length > 2 ? ` +${profile.laComponents.length - 2}` : "";
      const head = profile.packageName || `${profile.laComponents.length} Komponen Other`;
      return `${head}${names && head !== names ? ` · ${names}${more}` : ""}${etaEtdSuffix}`;
    }
    return `${profile.packageName || profile.cleanOrderDescription || "Other"} · ${profile.quantityPrimary}${etaEtdSuffix}`;
  }
  return `${profile.cleanOrderDescription || b.service}${etaEtdSuffix}`;
}

export function BookingHoverSummaryTooltip({
  booking,
  data,
  partyName,
  x,
  y,
  placeAbove,
}: {
  booking: Booking;
  data: BookingModuleData;
  partyName: (id: number | null) => string;
  x: number;
  y: number;
  placeAbove: boolean;
}) {
  const bPayments = data.payments.filter((p) => p.bookingId === booking.id);
  const inPayments = bPayments.filter((p) => p.direction === "in");
  const outPayments = bPayments.filter((p) => p.direction === "out");

  const curSell = sellCur(booking);
  const curCost = costCur(booking);
  const inProgress = computeBookingSideProgress(booking, bPayments, "in");
  const outProgress = computeBookingSideProgress(booking, bPayments, "out");

  const cogs = num(booking.hpp);
  const sellingPrice = num(booking.sell);
  const revenue = inProgress.paidOriginal;
  const expenses = outProgress.paidOriginal;
  const holdBalance =
    curSell.toUpperCase() === curCost.toUpperCase()
      ? Math.max(0, revenue - expenses)
      : Math.max(0, inProgress.paidIdr - outProgress.paidIdr);
  const isExpenseValid =
    curSell.toUpperCase() === curCost.toUpperCase()
      ? expenses <= revenue + 0.01
      : outProgress.paidIdr <= inProgress.paidIdr + 1;

  const paymentStatus = inProgress.status;

  const hasProof = inPayments.some(
    (p) =>
      Boolean(p.attachmentName) ||
      p.approvalStatus === "APPROVED" ||
      Boolean(p.notes && p.notes.toLowerCase().includes("bukti")) ||
      p.method === "Bank Transfer"
  );

  const isTransactionComplete = paymentStatus === "Paid" && hasProof;
  const netProfitLoss = revenue - (cogs + expenses);
  const isProfit = netProfitLoss > 0;
  const isLoss = netProfitLoss < 0;

  const ServiceIconComp = getServiceIcon(booking.service);
  const badgeColor = getServiceBadgeColor(booking.service);
  const brief = getBookingBriefDetail(booking);
  const temporal = getBookingTemporalInfo(booking);

  return (
    <div
      style={{
        position: "fixed",
        top: `${y}px`,
        left: `${x}px`,
        width: "340px",
        zIndex: 9999,
        pointerEvents: "none",
      }}
      className="transition-all duration-150 ease-out"
    >
      <div className="relative rounded-xl border border-slate-700/80 bg-slate-900/95 text-white p-3.5 shadow-2xl backdrop-blur-md ring-1 ring-white/10">
        <div
          style={{
            position: "absolute",
            left: "50%",
            transform: "translateX(-50%)",
            width: 0,
            height: 0,
            ...(placeAbove
              ? {
                  bottom: "-6px",
                  borderTop: "6px solid #0f172a",
                  borderLeft: "6px solid transparent",
                  borderRight: "6px solid transparent",
                }
              : {
                  top: "-6px",
                  borderBottom: "6px solid #0f172a",
                  borderLeft: "6px solid transparent",
                  borderRight: "6px solid transparent",
                }),
          }}
        />

        <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`grid h-7 w-7 shrink-0 place-items-center rounded-md border text-[11px] ${badgeColor}`}>
              <ServiceIconComp size={14} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-xs font-black text-amber-400">
                  {booking.reference}
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.2 text-[9px] font-bold text-slate-300">
                  {getServiceDisplayLabel(booking.service)}
                </span>
              </div>
              <div
                className="text-[11px] font-bold text-slate-200 truncate mt-0.5"
                title={partyName(booking.clientId)}
              >
                {partyName(booking.clientId)}
              </div>
            </div>
          </div>

          <span
            className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-extrabold ${
              paymentStatus === "Paid"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : paymentStatus === "Partial"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                paymentStatus === "Paid"
                  ? "bg-emerald-400"
                  : paymentStatus === "Partial"
                  ? "bg-amber-400"
                  : "bg-rose-400"
              }`}
            />
            {paymentStatus}
          </span>
        </div>

        <div className="mb-2.5 rounded-lg bg-slate-800/90 px-2.5 py-2 text-[10.5px] text-slate-300 border border-slate-700/60">
          <div className="font-semibold text-slate-100 truncate">{brief}</div>
          <div className="text-[9.5px] text-slate-400 flex items-center justify-between mt-1">
            <span>Tgl: {booking.invoiceDate}</span>
            <span
              className={`rounded px-1.5 py-0.2 text-[8.5px] font-bold ${
                temporal.isExpired
                  ? "bg-slate-700 text-slate-300"
                  : temporal.isToday
                  ? "bg-amber-900/60 text-amber-200"
                  : "bg-emerald-900/60 text-emerald-200"
              }`}
            >
              {temporal.statusLabel}
            </span>
          </div>
        </div>

        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between py-0.5 border-b border-slate-800/60">
            <span className="text-slate-400 font-medium">COGS (HPP Produk):</span>
            <span className="font-mono font-bold text-slate-200">
              {formatCurrency(cogs, curCost)}
            </span>
          </div>

          <div className="flex items-center justify-between py-0.5 border-b border-slate-800/60">
            <span className="text-slate-400 font-medium">Selling Price (Harga Jual):</span>
            <span className="font-mono font-bold text-slate-100">
              {formatCurrency(sellingPrice, curSell)}
            </span>
          </div>

          <div className="flex items-center justify-between py-0.5 border-b border-slate-800/60">
            <span className="text-slate-400 font-medium">
              Agent Paid ({formatPaymentPct(inProgress.percentage)}):
            </span>
            <span className="font-mono tabular-nums font-bold text-emerald-400">
              {formatCurrency(revenue, curSell)}
            </span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
            <div className="flex flex-col">
              <span className="text-slate-400 font-medium">
                Vendor Paid ({formatPaymentPct(outProgress.percentage)}):
              </span>
              <small className="text-[8.5px] text-slate-500">
                {isExpenseValid ? "✓ Pengeluaran ≤ Pemasukan" : "⚠️ Melebihi pemasukan client!"}
              </small>
            </div>
            <span className={`font-mono tabular-nums font-bold ${isExpenseValid ? "text-amber-300" : "text-rose-400"}`}>
              {formatCurrency(expenses, curCost)}
            </span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
            <div className="flex flex-col">
              <span className="text-slate-400 font-medium">Hold Balance (Dana Tertahan):</span>
              <small className="text-[8.5px] text-sky-400 font-medium">
                Dana client di akun (Pemasukan − Pengeluaran Vendor)
              </small>
            </div>
            <span className="font-mono tabular-nums font-bold text-sky-300">
              {formatCurrency(
                holdBalance,
                curSell.toUpperCase() === curCost.toUpperCase() ? curSell : "IDR"
              )}
            </span>
          </div>

          {(() => {
            const bTenor = extractPaymentTenorFromBooking(booking);
            if (!bTenor) return null;
            return (
              <div className="flex items-center justify-between py-1 border-b border-slate-800/60 text-[10.5px]">
                <span className="text-slate-400 font-medium">Realisasi Tenor:</span>
                <span className="font-mono text-sky-300 font-bold">
                  {bTenor.tenorType === "ACTUAL"
                    ? `${inPayments.length > 0 ? `${inPayments.length}x Aktual` : "Fleksibel"} · Rp ${bTenor.manualExchangeRate.toLocaleString("id-ID")}`
                    : `${bTenor.tenorCount} Termin · Rp ${bTenor.manualExchangeRate.toLocaleString("id-ID")}`}
                </span>
              </div>
            );
          })()}

          <div className="flex items-center justify-between py-0.5">
            <span className="text-slate-400 font-medium">Payment Status:</span>
            <span
              className={`font-bold flex items-center gap-1 ${
                paymentStatus === "Paid"
                  ? "text-emerald-400"
                  : paymentStatus === "Partial"
                  ? "text-amber-400"
                  : "text-rose-400"
              }`}
            >
              {paymentStatus}
              {hasProof && (
                <span className="text-[9px] text-emerald-300 font-normal">
                  (Bukti Valid ✓)
                </span>
              )}
            </span>
          </div>
        </div>

        {isTransactionComplete && (
          <div
            className={`mt-2.5 rounded-lg p-2.5 border transition-all ${
              isProfit
                ? "bg-emerald-950/70 border-emerald-500/50 text-emerald-200"
                : isLoss
                ? "bg-rose-950/70 border-rose-500/50 text-rose-200"
                : "bg-slate-800 border-slate-600 text-slate-200"
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                {isProfit ? (
                  <TrendingUp size={15} className="text-emerald-400 shrink-0" />
                ) : isLoss ? (
                  <TrendingDown size={15} className="text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 size={15} className="text-slate-400 shrink-0" />
                )}
                <span className="text-[11px] font-extrabold uppercase tracking-wide">
                  Sales Status:{" "}
                  <span
                    className={
                      isProfit
                        ? "text-emerald-400"
                        : isLoss
                        ? "text-rose-400"
                        : "text-slate-200"
                    }
                  >
                    {isProfit ? "Profit" : isLoss ? "Loss" : "Break Even"}
                  </span>
                </span>
              </div>
              <span className="font-mono text-xs font-black">
                {isProfit
                  ? `+${formatCurrency(netProfitLoss, curSell)}`
                  : isLoss
                  ? `-${formatCurrency(Math.abs(netProfitLoss), curSell)}`
                  : formatCurrency(0, curSell)}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[9.5px] opacity-80">
              <span>Rumus: Revenue − (COGS + Expenses)</span>
              <span>
                Margin:{" "}
                {revenue > 0
                  ? `${((netProfitLoss / revenue) * 100).toFixed(1)}%`
                  : "0%"}
              </span>
            </div>
          </div>
        )}

        <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[9px] text-slate-400">
          <span className="flex items-center gap-1">
            <Eye size={10} className="text-amber-400" /> Klik kartu untuk rincian detail
          </span>
          <span className="text-slate-400">Real-time</span>
        </div>
      </div>
    </div>
  );
}
