"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CreditCard,
  FileText,
  Wallet,
} from "lucide-react";
import {
  computeBookingSideProgress,
  isAgentAdminFeeChargePayment,
  isBookingCancelled,
  isBookingRevenueIncludedInLaB2b,
  normalizeServiceKey,
  getServiceDisplayLabel,
} from "@/lib/calc";
import {
  ERP_NAV_GROUPS,
  filterNavGroupsForRole,
  resolvePermissionsForRole,
} from "@/lib/erp-nav";
import type { AccessMatrix } from "@/lib/admin-settings";
import type { GlobalDateRange } from "@/lib/date-range";

export interface AnalyticsBookingLike {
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
  invoiceDate: string;
  status: string;
}

export interface AnalyticsPaymentLike {
  id: number;
  direction: string;
  transactionDate: string;
  bookingId: number | null;
  amount: string;
  baseAmount: string;
  currency: string;
  approvalStatus: string;
  notes?: string | null;
  description?: string;
}

interface ErpDashboardAnalyticsProps {
  bookings: AnalyticsBookingLike[];
  allBookings: AnalyticsBookingLike[];
  payments: AnalyticsPaymentLike[];
  allPayments: AnalyticsPaymentLike[];
  partiesCount: number;
  accountsCount: number;
  documentsCount: number;
  leadsCount: number;
  leadsActionCount: number;
  remittancesCount: number;
  docAlertsCount: number;
  docCriticalCount: number;
  globalDateRange: GlobalDateRange;
  dashboardInTotal: number;
  dashboardOutTotal: number;
  dashboardReceivable: string;
  dashboardPayable: string;
  assetBalance: number;
  formatMoney: (value: string | number, currency?: string) => string;
  partyName: (id: number | null) => string;
  userRole?: string | null;
  accessMatrix?: AccessMatrix | null;
  canCreateBooking?: boolean;
  canRecordPayment?: boolean;
  onNavigate: (path: string) => void;
  onNewBooking: () => void;
  onOpenPayment: (direction: "in" | "out") => void;
  onOpenBooking: (bookingId: number) => void;
}

function n(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function shortIdr(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}K`;
  return `${sign}${abs.toFixed(0)}`;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const idx = Number(m) - 1;
  if (!y || idx < 0 || idx > 11) return ym;
  return `${months[idx]} '${y.slice(2)}`;
}

const SERVICE_ROUTE_MAP: Record<string, string> = {
  Visa: "/visa",
  Hotel: "/hotel",
  Ticket: "/ticket",
  Haramain: "/haramain",
  Vehicle: "/vehicle",
  "LA B2B": "/la-b2b",
  "LA / City Tour": "/other",
};

export function ErpDashboardAnalytics({
  bookings,
  allBookings,
  payments,
  allPayments,
  partiesCount,
  accountsCount,
  documentsCount,
  leadsCount,
  leadsActionCount,
  remittancesCount,
  docAlertsCount,
  docCriticalCount,
  globalDateRange,
  dashboardInTotal,
  dashboardOutTotal,
  dashboardReceivable,
  dashboardPayable,
  assetBalance,
  formatMoney,
  partyName,
  userRole,
  accessMatrix,
  canCreateBooking = true,
  canRecordPayment = true,
  onNavigate,
  onNewBooking,
  onOpenPayment,
  onOpenBooking,
}: ErpDashboardAnalyticsProps) {
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);
  const perms = useMemo(
    () => resolvePermissionsForRole(userRole, accessMatrix),
    [userRole, accessMatrix]
  );
  const visibleGroups = useMemo(
    () => filterNavGroupsForRole(ERP_NAV_GROUPS, userRole, accessMatrix),
    [userRole, accessMatrix]
  );

  const netCashFlow = dashboardInTotal - dashboardOutTotal;

  // Real time-series aggregation from actual payment records (monthly or daily depending on span)
  const cashFlowSeries = useMemo(() => {
    const valid = payments.filter(
      (p) => p.transactionDate && !isAgentAdminFeeChargePayment(p as any)
    );
    if (valid.length === 0) return { mode: "month" as const, points: [] as Array<{ key: string; label: string; payIn: number; payOut: number }> };

    const uniqueDays = new Set(valid.map((p) => p.transactionDate.slice(0, 10)));
    const useDaily = uniqueDays.size <= 14;
    const buckets = new Map<string, { payIn: number; payOut: number }>();

    for (const p of valid) {
      const key = useDaily ? p.transactionDate.slice(0, 10) : p.transactionDate.slice(0, 7);
      const slot = buckets.get(key) || { payIn: 0, payOut: 0 };
      const base = Math.max(0, n(p.baseAmount));
      if (p.direction === "in") slot.payIn += base;
      else slot.payOut += base;
      buckets.set(key, slot);
    }

    const sortedKeys = Array.from(buckets.keys()).sort();
    const sliced = sortedKeys.slice(useDaily ? -14 : -12);
    return {
      mode: useDaily ? ("day" as const) : ("month" as const),
      points: sliced.map((k) => ({
        key: k,
        label: useDaily ? k.slice(5) : formatMonthLabel(k),
        payIn: buckets.get(k)?.payIn || 0,
        payOut: buckets.get(k)?.payOut || 0,
      })),
    };
  }, [payments]);

  const maxFlowVal = useMemo(() => {
    let m = 0;
    for (const pt of cashFlowSeries.points) {
      if (pt.payIn > m) m = pt.payIn;
      if (pt.payOut > m) m = pt.payOut;
    }
    return m || 1;
  }, [cashFlowSeries.points]);

  // Real service breakdown from bookings (booking count & IDR-comparable contract value)
  const serviceStats = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number; sellIdr: number; route: string }>();
    for (const b of bookings) {
      if (isBookingCancelled(b as any)) continue;
      const key = normalizeServiceKey(b.service) || b.service.toLowerCase();
      const label = getServiceDisplayLabel(b.service);
      const slot = map.get(key) || {
        key,
        label,
        count: 0,
        sellIdr: 0,
        route: SERVICE_ROUTE_MAP[key] || "/bookings",
      };
      slot.count += 1;
      const cur = (b.clientCurrency || b.currency || "IDR").toUpperCase();
      const rate = cur === "IDR" ? 1 : n(b.clientContractRate) || (cur === "SAR" ? 4300 : cur === "USD" ? 16000 : 1);
      if (!isBookingRevenueIncludedInLaB2b(b as any)) {
        slot.sellIdr += n(b.sell) * rate;
      }
      map.set(key, slot);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || b.sellIdr - a.sellIdr);
  }, [bookings]);

  const maxServiceValue = useMemo(() => {
    return serviceStats.reduce((m, s) => Math.max(m, s.sellIdr), 0) || 1;
  }, [serviceStats]);

  // Real collection progress across active non-cancelled bookings
  const collectionStats = useMemo(() => {
    let arPaid = 0;
    let arPartial = 0;
    let arUnpaid = 0;
    let apPaid = 0;
    let apPartial = 0;
    let apUnpaid = 0;

    for (const b of bookings) {
      if (isBookingCancelled(b as any)) continue;
      const inProg = computeBookingSideProgress(b as any, allPayments as any, "in");
      if (!isBookingRevenueIncludedInLaB2b(b as any)) {
        if (inProg.isPaid) arPaid += 1;
        else if (inProg.isPartial) arPartial += 1;
        else arUnpaid += 1;
      }
      const outProg = computeBookingSideProgress(b as any, allPayments as any, "out");
      if (outProg.isPaid) apPaid += 1;
      else if (outProg.isPartial) apPartial += 1;
      else apUnpaid += 1;
    }
    return {
      arTotal: arPaid + arPartial + arUnpaid,
      arPaid,
      arPartial,
      arUnpaid,
      apTotal: apPaid + apPartial + apUnpaid,
      apPaid,
      apPartial,
      apUnpaid,
    };
  }, [bookings, allPayments]);

  const pendingApprovals = useMemo(
    () => allPayments.filter((p) => p.approvalStatus === "PENDING_APPROVAL").length,
    [allPayments]
  );

  const moduleMeta = useMemo(() => {
    const umrahCount = allBookings.filter((b) => {
      const k = normalizeServiceKey(b.service);
      return k === "Visa" || k === "LA B2B";
    }).length;
    const ziaratCount = allBookings.filter((b) => normalizeServiceKey(b.service) === "LA / City Tour").length;
    const opsCount = allBookings.filter((b) => {
      const k = normalizeServiceKey(b.service);
      return k === "Ticket" || k === "Hotel" || k === "Haramain" || k === "Vehicle";
    }).length;

    return {
      management: `${documentsCount} docs · ${docAlertsCount} alerts`,
      "crm-sales": `${partiesCount} partners · ${leadsCount} leads`,
      "travel-ops": `${opsCount} ops bookings`,
      umrah: `${umrahCount} visa & LA bookings`,
      ziarat: `${ziaratCount} tour bookings`,
      "cash-desk": `${pendingApprovals} pending · ${remittancesCount} remit`,
      accounting: `${accountsCount} COA accounts`,
      settings: "Profile, rates & backup",
    } as Record<string, string>;
  }, [allBookings, documentsCount, docAlertsCount, partiesCount, leadsCount, pendingApprovals, remittancesCount, accountsCount]);

  const activePoint = hoveredBucket
    ? cashFlowSeries.points.find((p) => p.key === hoveredBucket)
    : cashFlowSeries.points[cashFlowSeries.points.length - 1];

  const arPaidPct = collectionStats.arTotal > 0 ? Math.round((collectionStats.arPaid / collectionStats.arTotal) * 100) : 0;
  const apPaidPct = collectionStats.apTotal > 0 ? Math.round((collectionStats.apPaid / collectionStats.apTotal) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Primary KPI row (clickable drill-downs aligned to role permissions) */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate(perms.financeRead ? "/payment/pay-in" : "/bookings")}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-emerald-400 dark:border-slate-700/80 dark:bg-[#0F1E36] dark:hover:border-emerald-500"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Pay In</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <ArrowDownLeft size={16} />
            </span>
          </div>
          <p className="mt-2 truncate font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatMoney(dashboardInTotal)}
          </p>
          <p className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{globalDateRange.isFiltered ? `In ${globalDateRange.label}` : "All recorded receipts (IDR base)"}</span>
            <ArrowRight size={13} className="shrink-0 opacity-60" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(perms.financeRead ? "/payment/pay-out" : "/bookings")}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#FF5A00] dark:border-slate-700/80 dark:bg-[#0F1E36] dark:hover:border-[#FF7A1A]"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Pay Out</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 text-[#E04E00] dark:bg-orange-950/60 dark:text-orange-300">
              <ArrowUpRight size={16} />
            </span>
          </div>
          <p className="mt-2 truncate font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatMoney(dashboardOutTotal)}
          </p>
          <p className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{globalDateRange.isFiltered ? `In ${globalDateRange.label}` : "All recorded disbursements (IDR base)"}</span>
            <ArrowRight size={13} className="shrink-0 opacity-60" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(perms.financeRead ? "/cash-desk" : "/bookings")}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#002B8F] dark:border-slate-700/80 dark:bg-[#0F1E36] dark:hover:border-blue-400"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Cash &amp; Bank Balance</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#EBF1FD] text-[#002B8F] dark:bg-blue-950/60 dark:text-blue-300">
              <Wallet size={16} />
            </span>
          </div>
          <p className="mt-2 truncate font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatMoney(assetBalance)}
          </p>
          <p className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              Net flow: <span className={`font-mono font-semibold ${netCashFlow >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}`}>{netCashFlow >= 0 ? "+" : ""}{shortIdr(netCashFlow)}</span>
            </span>
            <ArrowRight size={13} className="shrink-0 opacity-60" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(pendingApprovals > 0 ? "/approvals" : docAlertsCount > 0 ? "/storage" : "/leads")}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-400 dark:border-slate-700/80 dark:bg-[#0F1E36] dark:hover:border-slate-500"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Action Queue</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <FileText size={16} />
            </span>
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {docAlertsCount + pendingApprovals + leadsActionCount}
          </p>
          <p className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{docCriticalCount} critical docs · {pendingApprovals} approvals · {leadsActionCount} leads</span>
            <ArrowRight size={13} className="shrink-0 opacity-60" />
          </p>
        </button>
      </div>

      {/* Outstanding balances strip */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <button
          type="button"
          onClick={() => onNavigate(perms.financeRead ? "/payment/pay-in" : "/bookings")}
          className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-left transition-colors hover:border-[#002B8F] dark:border-slate-700/80 dark:bg-[#0F1E36] dark:hover:border-blue-400"
        >
          <div className="min-w-0">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Client Outstanding (AR)</span>
            <p className="mt-1 truncate font-mono text-base font-bold text-[#002B8F] tabular-nums dark:text-blue-300">
              {dashboardReceivable}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#002B8F] dark:text-blue-300">
            <span>{perms.financeRead ? "Collect" : "Bookings"}</span>
            <ArrowRight size={14} />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(perms.financeRead ? "/payment/pay-out" : "/bookings")}
          className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-left transition-colors hover:border-[#FF5A00] dark:border-slate-700/80 dark:bg-[#0F1E36] dark:hover:border-[#FF7A1A]"
        >
          <div className="min-w-0">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Vendor Outstanding (AP)</span>
            <p className="mt-1 truncate font-mono text-base font-bold text-[#E04E00] tabular-nums dark:text-orange-300">
              {dashboardPayable}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#E04E00] dark:text-orange-300">
            <span>{perms.financeRead ? "Settle" : "Bookings"}</span>
            <ArrowRight size={14} />
          </span>
        </button>
      </div>

      {/* Charts row: real cash flow bar comparison + collection status */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-8 dark:border-slate-700/80 dark:bg-[#0F1E36]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0A1628] dark:text-slate-100">Cash Flow Movement</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Real Pay In vs Pay Out aggregated by {cashFlowSeries.mode === "day" ? "day" : "month"} (IDR base)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#002B8F]" />
                Pay In
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#FF5A00]" />
                Pay Out
              </span>
            </div>
          </div>

          {cashFlowSeries.points.length === 0 ? (
            <div className="mt-6 flex h-52 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 text-center dark:border-slate-700 dark:bg-[#0A1628]">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No payments in selected period</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {canRecordPayment ? "Record a Pay In or Pay Out to populate cash flow analytics." : "Adjust the global date filter to inspect recorded payment activity."}
              </p>
              {canRecordPayment && (
                <button
                  type="button"
                  onClick={() => onOpenPayment("in")}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#E04E00]"
                >
                  <ArrowDownLeft size={14} />
                  <span>Record Pay In</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="mt-5 flex h-52 items-end gap-2 border-b border-slate-200 pb-2">
                {cashFlowSeries.points.map((pt) => {
                  const inHeight = Math.max(pt.payIn > 0 ? 4 : 0, Math.round((pt.payIn / maxFlowVal) * 168));
                  const outHeight = Math.max(pt.payOut > 0 ? 4 : 0, Math.round((pt.payOut / maxFlowVal) * 168));
                  const active = activePoint?.key === pt.key;
                  return (
                    <button
                      key={pt.key}
                      type="button"
                      onMouseEnter={() => setHoveredBucket(pt.key)}
                      onFocus={() => setHoveredBucket(pt.key)}
                      className={`group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-t-md px-0.5 pt-2 transition-colors ${
                        active ? "bg-slate-50" : "hover:bg-slate-50/70"
                      }`}
                      aria-label={`${pt.label}: Pay In ${formatMoney(pt.payIn)}, Pay Out ${formatMoney(pt.payOut)}`}
                    >
                      <span className="flex w-full max-w-[38px] items-end justify-center gap-1">
                        <span
                          className="w-1/2 rounded-t-[3px] bg-[#002B8F] transition-all"
                          style={{ height: `${inHeight}px` }}
                        />
                        <span
                          className="w-1/2 rounded-t-[3px] bg-[#FF5A00] transition-all"
                          style={{ height: `${outHeight}px` }}
                        />
                      </span>
                      <span className="w-full truncate text-center text-[10px] font-medium text-slate-500">
                        {pt.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activePoint && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Selected period: {activePoint.label}</span>
                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                    <span>
                      In: <strong className="text-[#002B8F]">{formatMoney(activePoint.payIn)}</strong>
                    </span>
                    <span>
                      Out: <strong className="text-[#E04E00]">{formatMoney(activePoint.payOut)}</strong>
                    </span>
                    <span>
                      Net:{" "}
                      <strong className={activePoint.payIn - activePoint.payOut >= 0 ? "text-emerald-700" : "text-rose-700"}>
                        {formatMoney(activePoint.payIn - activePoint.payOut)}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Real Settlement Progress */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0A1628]">Settlement Progress</h2>
              <p className="mt-0.5 text-xs text-slate-500">Live booking payment coverage</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("/bookings")}
              className="text-xs font-semibold text-[#002B8F] hover:underline"
            >
              Bookings
            </button>
          </div>

          <div className="mt-5 space-y-5">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">Client Collection (AR)</span>
                <span className="font-mono font-bold text-[#002B8F] tabular-nums">{arPaidPct}% Paid</span>
              </div>
              <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="bg-emerald-600 transition-all"
                  style={{ width: `${collectionStats.arTotal ? (collectionStats.arPaid / collectionStats.arTotal) * 100 : 0}%` }}
                />
                <div
                  className="bg-[#FF5A00] transition-all"
                  style={{ width: `${collectionStats.arTotal ? (collectionStats.arPartial / collectionStats.arTotal) * 100 : 0}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {collectionStats.arPaid} paid · {collectionStats.arPartial} partial · {collectionStats.arUnpaid} unpaid
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">Vendor Settlement (AP)</span>
                <span className="font-mono font-bold text-[#E04E00] tabular-nums">{apPaidPct}% Paid</span>
              </div>
              <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="bg-[#002B8F] transition-all"
                  style={{ width: `${collectionStats.apTotal ? (collectionStats.apPaid / collectionStats.apTotal) * 100 : 0}%` }}
                />
                <div
                  className="bg-amber-500 transition-all"
                  style={{ width: `${collectionStats.apTotal ? (collectionStats.apPartial / collectionStats.apTotal) * 100 : 0}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {collectionStats.apPaid} paid · {collectionStats.apPartial} partial · {collectionStats.apUnpaid} unpaid
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-700/80">
              {canCreateBooking && (
                <button
                  type="button"
                  onClick={onNewBooking}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FF5A00] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#E04E00]"
                >
                  <CalendarDays size={14} />
                  <span>New Booking</span>
                </button>
              )}
              {canRecordPayment && (
                <button
                  type="button"
                  onClick={() => onOpenPayment("out")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  <CreditCard size={14} />
                  <span>Pay Out</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Service Line Breakdown + Recent Bookings */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-5 dark:border-slate-700/80 dark:bg-[#0F1E36]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0A1628] dark:text-slate-100">Bookings by Service</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Contract value estimate (IDR base)</p>
            </div>
            {perms.financeRead && (
              <button
                type="button"
                onClick={() => onNavigate("/payment/profit-loss")}
                className="text-xs font-semibold text-[#002B8F] hover:underline dark:text-blue-300"
              >
                P&amp;L Report
              </button>
            )}
          </div>

          {serviceStats.length === 0 ? (
            <div className="mt-5 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              No active bookings in this period.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {serviceStats.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => onNavigate(s.route)}
                  className="block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-slate-800">
                      {s.label} <span className="font-normal text-slate-400">· {s.count} bookings</span>
                    </span>
                    <span className="shrink-0 font-mono font-semibold text-slate-700 tabular-nums">
                      {shortIdr(s.sellIdr)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[#002B8F]"
                      style={{ width: `${Math.max(4, Math.round((s.sellIdr / maxServiceValue) * 100))}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-7">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0A1628]">Recent Activity</h2>
              <p className="mt-0.5 text-xs text-slate-500">Latest bookings from live operations</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("/bookings")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#002B8F] hover:underline"
            >
              <span>View all</span>
              <ArrowRight size={13} />
            </button>
          </div>

          {bookings.length === 0 ? (
            <div className="mt-5 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-[#0A1628] dark:text-slate-400">
              <p className="font-semibold text-slate-700 dark:text-slate-200">No bookings recorded in the selected date filter.</p>
              <p className="mt-1">Create a new booking or widen the global date range to see operational activity.</p>
              {canCreateBooking && (
                <button
                  type="button"
                  onClick={onNewBooking}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#E04E00]"
                >
                  <CalendarDays size={13} /> New Booking
                </button>
              )}
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="py-2 pr-3">Reference</th>
                    <th className="py-2 pr-3">Service</th>
                    <th className="py-2 pr-3">Client</th>
                    <th className="py-2 pr-3 text-right">Sell Value</th>
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {bookings.slice(0, 6).map((b) => (
                    <tr
                      key={b.id}
                      onClick={() => onOpenBooking(b.id)}
                      className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#002B8F] whitespace-nowrap dark:text-blue-300">
                        {b.reference}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700 whitespace-nowrap dark:text-slate-200">
                        {getServiceDisplayLabel(b.service)}
                      </td>
                      <td className="max-w-[180px] truncate py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                        {partyName(b.clientId)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums dark:text-slate-100">
                        {formatMoney(b.sell, b.clientCurrency || b.currency || "IDR")}
                      </td>
                      <td className="py-2.5 text-right text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {b.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Reusable ERP Module Cards (filtered by role permissions) */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#0A1628] dark:text-slate-100">ERP Modules</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Jump directly into any authorized operational or financial workspace</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {visibleGroups.map((group) => {
            const Icon = group.icon;
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => onNavigate(group.defaultPath)}
                className="group flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#FF5A00] hover:bg-[#FFFBF8] dark:border-slate-700/80 dark:bg-[#0F1E36] dark:hover:border-[#FF7A1A] dark:hover:bg-[#162947]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#0A1628] text-white transition-colors group-hover:bg-[#FF5A00]">
                      <Icon size={17} />
                    </span>
                    <ArrowRight size={14} className="text-slate-300 transition-colors group-hover:text-[#FF5A00]" />
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">{group.label}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{group.description}</p>
                </div>
                <p className="mt-3 border-t border-slate-100 pt-2.5 font-mono text-[11px] font-medium text-slate-600 tabular-nums dark:border-slate-700/80 dark:text-slate-300">
                  {moduleMeta[group.id] || `${group.items.length} views`}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
