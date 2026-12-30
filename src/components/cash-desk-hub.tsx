"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Landmark,
  PhoneCall,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import { EmptyState, ErrorState, PageLoadingState } from "@/components/ui-states";
import {
  safeCashDeskCsvCell,
  type AgingSummaryBuckets,
  type ArRecoveryItem,
  type BookLedgerSummary,
  type OutstandingBookingRow,
  type RemittanceClearingRow,
} from "@/lib/cash-desk";

type CashDeskTab =
  | "receipts"
  | "payments"
  | "daybook"
  | "cashbook"
  | "bankbook"
  | "receivables"
  | "ar-recovery"
  | "payables"
  | "remittance-clearing";

interface DaybookEntry {
  id: number;
  number: string;
  transactionDate: string;
  direction: string;
  partyName: string;
  partyKind: string;
  bookingId: number | null;
  bookingRef: string | null;
  accountName: string;
  isBankAccount: boolean;
  currency: string;
  amount: number;
  actualRate: number;
  baseAmountIdr: number;
  originCurrency: string;
  originRate: number;
  originAmount: number | null;
  feeBaseIdr: number;
  feeBearer: string;
  method: string;
  approvalStatus: string;
  description: string;
  journalEntryId: number | null;
  journalNumber: string | null;
  voidedByPaymentId: number | null;
  reversesPaymentId: number | null;
}

interface CashDeskAccount {
  id: number;
  code: string;
  name: string;
  currency: string;
  isBankAccount: boolean;
}

interface AuditLogRow {
  id: number;
  action: string;
  entityType: string;
  entityId: string | null;
  actorEmail: string | null;
  reason: string | null;
  createdAt: string;
}

interface CashDeskOverviewPayload {
  range: { fromDate: string; toDate: string; today: string };
  accounts: CashDeskAccount[];
  cashbook: BookLedgerSummary;
  bankbook: BookLedgerSummary;
  daybook: DaybookEntry[];
  receivables: OutstandingBookingRow[];
  arRecovery: ArRecoveryItem[];
  payables: OutstandingBookingRow[];
  arAgingIdr: AgingSummaryBuckets;
  apAgingIdr: AgingSummaryBuckets;
  remittanceClearing: RemittanceClearingRow[];
  feeSummary: { count: number; companyBorneIdr: number; vendorBorneIdr: number };
  auditLogs: AuditLogRow[];
}

export interface CashDeskHubProps {
  currentUserRole?: string;
  onNavigate: (path: string) => void;
  onOpenBooking?: (bookingId: number) => void;
  onOpenStatement?: (partyId: number, kind: "client" | "vendor") => void;
  onToast: (message: string) => void;
}

const TABS: Array<{ id: CashDeskTab; label: string; icon: React.FC<{ size?: number }> }> = [
  { id: "cashbook", label: "Cashbook", icon: Wallet },
  { id: "bankbook", label: "Bankbook", icon: Landmark },
  { id: "daybook", label: "Daybook", icon: BookOpen },
  { id: "receipts", label: "Receipts", icon: ArrowDownLeft },
  { id: "payments", label: "Payments", icon: ArrowUpRight },
  { id: "receivables", label: "Receivables (AR)", icon: TrendingUp },
  { id: "ar-recovery", label: "AR Recovery", icon: PhoneCall },
  { id: "payables", label: "Vendor Payables (AP)", icon: TrendingDown },
  { id: "remittance-clearing", label: "Remittance Clearing", icon: ArrowLeftRight },
];

function fmtIdr(v: number): string {
  return `IDR ${Math.round(Number(v) || 0).toLocaleString("id-ID")}`;
}

function fmtMoney(v: number, cur: string): string {
  return `${cur} ${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pillClass(status: string): string {
  const s = String(status || "").toUpperCase();
  if (["SETTLED", "DELIVERED_TO_VENDOR", "SUCCESS", "APPROVED", "RECONCILED"].includes(s)) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (["CRITICAL", "90_PLUS", "FAILED", "CANCELLED", "VOIDED", "REJECTED"].includes(s)) {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (["HIGH", "PARTIAL", "PAID_TO_REMITTANCE", "PENDING", "31_60", "61_90", "MEDIUM"].includes(s)) {
    return "bg-amber-50 text-amber-800 border-amber-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function exportCsv(filename: string, headers: string[], rows: unknown[][]) {
  const csv = [
    headers.map(safeCashDeskCsvCell).join(","),
    ...rows.map((r) => r.map(safeCashDeskCsvCell).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function BookEquationCard({ ledger }: { ledger: BookLedgerSummary }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Opening Balance</div>
          <div className="mt-1 text-base font-bold text-slate-900">{fmtIdr(ledger.openingBalanceIdr)}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">+ Inflow</div>
          <div className="mt-1 text-base font-bold text-emerald-700">{fmtIdr(ledger.totalInflowIdr)}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-rose-700">- Outflow</div>
          <div className="mt-1 text-base font-bold text-rose-700">{fmtIdr(ledger.totalOutflowIdr)}</div>
        </div>
        <div className="rounded-xl border border-[#0f2547] bg-[#0f2547] p-3.5 text-white">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-300">= Closing Balance</div>
          <div className="mt-1 text-base font-bold">{fmtIdr(ledger.closingBalanceIdr)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Equation Check</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-emerald-700">
            {ledger.equationBalanced ? (
              <><CheckCircle2 size={14} /> Balanced</>
            ) : (
              <span className="text-rose-600">Check Ledger</span>
            )}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">Opening + Inflow - Outflow = Closing</div>
        </div>
      </div>
    </div>
  );
}

function AgingBar({ title, buckets }: { title: string; buckets: AgingSummaryBuckets }) {
  const items = [
    { label: "Current", value: buckets.CURRENT, cls: "text-emerald-700" },
    { label: "1–30d", value: buckets["1_30"], cls: "text-slate-800" },
    { label: "31–60d", value: buckets["31_60"], cls: "text-amber-700" },
    { label: "61–90d", value: buckets["61_90"], cls: "text-orange-700" },
    { label: "90+d", value: buckets["90_PLUS"], cls: "text-rose-700" },
  ];
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold text-[#0f2547]">{title}</span>
        <span className="text-xs font-bold text-slate-700">Total: {fmtIdr(buckets.totalIdr)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {items.map((it) => (
          <div key={it.label} className="rounded-lg bg-slate-50 px-2.5 py-2">
            <div className="text-[10px] font-semibold uppercase text-slate-500">{it.label}</div>
            <div className={`mt-0.5 text-xs font-bold ${it.cls}`}>{fmtIdr(it.value)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CashDeskHub({
  currentUserRole,
  onNavigate,
  onOpenBooking,
  onOpenStatement,
  onToast,
}: CashDeskHubProps) {
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const monthStart = useMemo(() => {
    const d = new Date();
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
  }, []);

  const [tab, setTab] = useState<CashDeskTab>("cashbook");
  const [fromDate, setFromDate] = useState(monthStart);
  const [toDate, setToDate] = useState(today);
  const [currencyFilter, setCurrencyFilter] = useState("ALL");
  const [accountFilter, setAccountFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<CashDeskOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  const canConfirmRemittance = currentUserRole === "admin" || currentUserRole === "finance";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ from: fromDate, to: toDate });
      if (accountFilter !== "ALL") qs.set("accountId", accountFilter);
      const r = await apiFetch(`/api/cash-desk/overview?${qs.toString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Unable to load Cash Desk data.");
      setData(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Cash Desk data.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, accountFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmRemittance(transferId: number) {
    setConfirmingId(transferId);
    try {
      const r = await apiFetch(`/api/cash-desk/remittance/${transferId}/confirm-delivery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryDate: today }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Unable to confirm remittance delivery.");
      onToast(
        j.alreadyDelivered
          ? "Remittance was already delivered & cleared."
          : "Remittance delivery confirmed and cleared to AP Vendor."
      );
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Confirmation failed.");
    } finally {
      setConfirmingId(null);
    }
  }

  const q = search.trim().toLowerCase();
  const matchCur = (cur: string) => currencyFilter === "ALL" || String(cur || "").toUpperCase() === currencyFilter;

  const btnPrimary = "inline-flex items-center gap-1.5 rounded-lg bg-[#0f2547] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1a3a6b]";
  const btnAccent = "inline-flex items-center gap-1.5 rounded-lg bg-[#eb6c16] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#d65e0e]";
  const btnOutline = "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50";

  const renderLedgerTable = (ledger: BookLedgerSummary) => {
    const filtered = ledger.rows.filter(
      (r) =>
        matchCur(r.currency) &&
        (!q || `${r.number} ${r.partyName} ${r.bookingRef || ""} ${r.description} ${r.accountName}`.toLowerCase().includes(q))
    );
    return (
      <div className="space-y-3">
        <BookEquationCard ledger={ledger} />
        <div className="flex items-center justify-between">
          <div className="text-xs text-slate-500">
            Showing {filtered.length} entries ({ledger.fromDate} → {ledger.toDate})
          </div>
          <div className="flex gap-2">
            {ledger.bookType === "BANKBOOK" && (
              <button type="button" className={btnOutline} onClick={() => onNavigate("/payment/accounting")}>
                <Landmark size={13} /> Bank Reconciliation
              </button>
            )}
            <button
              type="button"
              className={btnOutline}
              onClick={() =>
                exportCsv(
                  `tamima-${ledger.bookType.toLowerCase()}-${ledger.fromDate}.csv`,
                  ["Date", "Ref", "Account", "Party", "Booking", "Currency", "Amount", "Rate", "Inflow (IDR)", "Outflow (IDR)", "Fee (IDR)", "Fee Bearer", "Running Balance (IDR)"],
                  filtered.map((r) => [
                    r.date, r.number, r.accountName, r.partyName, r.bookingRef || "",
                    r.currency, r.amount, r.rate, r.inflowIdr, r.outflowIdr, r.feeIdr, r.feeBearer, r.runningBalanceIdr,
                  ])
                )
              }
            >
              <Download size={13} /> Export CSV
            </button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Date / Ref</th>
                <th className="px-3 py-2">Account</th>
                <th className="px-3 py-2">Party / Booking</th>
                <th className="px-3 py-2">Orig Currency &amp; Rate</th>
                <th className="px-3 py-2 text-right">Inflow (IDR)</th>
                <th className="px-3 py-2 text-right">Outflow (IDR)</th>
                <th className="px-3 py-2 text-right">Fee / Bearer</th>
                <th className="px-3 py-2 text-right">Running Bal (IDR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r) => (
                <tr key={r.paymentId} className={r.isVoidedOrReversal ? "bg-rose-50/30 opacity-75" : ""}>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <div className="font-mono text-[11px] font-semibold">{r.number}</div>
                    <div className="text-[11px] text-slate-500">{r.date}</div>
                  </td>
                  <td className="px-3 py-2">{r.accountName}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-slate-900">{r.partyName}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.bookingRef || "Non-booking"} · {r.method}
                      {r.journalEntryId ? (
                        <>
                          {" · "}
                          <button
                            type="button"
                            onClick={() => onNavigate("/payment/accounting")}
                            className="font-mono font-semibold text-[#0f2547] hover:text-[#eb6c16] hover:underline"
                            title="Inspect journal entry in Accounting & GL"
                          >
                            JE #{r.journalEntryId}
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <div>{fmtMoney(r.amount, r.currency)}</div>
                    <div className="text-[10px] text-slate-500">@ {r.rate.toLocaleString("en-US")}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-emerald-700">{r.inflowIdr > 0 ? fmtIdr(r.inflowIdr) : "—"}</td>
                  <td className="px-3 py-2 text-right font-semibold text-rose-700">{r.outflowIdr > 0 ? fmtIdr(r.outflowIdr) : "—"}</td>
                  <td className="px-3 py-2 text-right">
                    <div>{r.feeIdr > 0 ? fmtIdr(r.feeIdr) : "—"}</div>
                    {r.feeBearer !== "NONE" && (
                      <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {r.feeBearer}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-bold text-[#0f2547]">{fmtIdr(r.runningBalanceIdr)}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-400">No entries in selected period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="page-heading">
        <div>
          <div className="eyebrow">CASH DESK / TREASURY &amp; SETTLEMENTS</div>
          <h1>Cash Desk</h1>
          <p>
            Unified Receipts, Payments, Daybook, Cashbook, Bankbook, AR/AP Aging, AR Recovery, and Remittance Clearing powered directly by your existing payment &amp; general ledger engine.
          </p>
        </div>
        <div className="action-row flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={() => onNavigate("/payment/pay-in")}>
            <ArrowDownLeft size={14} /> New Pay In
          </button>
          <button type="button" className={btnAccent} onClick={() => onNavigate("/payment/pay-out")}>
            <ArrowUpRight size={14} /> New Pay Out
          </button>
          <button type="button" className={btnOutline} onClick={() => onNavigate("/remittance")}>
            <ArrowLeftRight size={14} /> Remittance Legs
          </button>
          <button type="button" className={btnOutline} onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active ? "bg-[#0f2547] text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon size={13} />
              <span>{t.label}</span>
              {t.id === "ar-recovery" && data && data.arRecovery.filter((r) => r.priority === "CRITICAL" || r.priority === "HIGH").length > 0 && (
                <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? "bg-[#eb6c16] text-white" : "bg-rose-100 text-rose-700"}`}>
                  {data.arRecovery.filter((r) => r.priority === "CRITICAL" || r.priority === "HIGH").length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-3 md:grid-cols-5">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 md:col-span-2">
          <Search size={13} className="text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ref, party, booking, description..."
            className="w-full bg-transparent text-xs text-slate-800 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
          <span className="text-[11px] text-slate-400">–</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
        </div>
        <select value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs">
          <option value="ALL">All Currencies (IDR/SAR/USD)</option>
          <option value="IDR">IDR</option>
          <option value="SAR">SAR</option>
          <option value="USD">USD</option>
        </select>
        <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs">
          <option value="ALL">All Cash &amp; Bank Accounts</option>
          {(data?.accounts || []).map((a) => (
            <option key={a.id} value={a.id}>{a.code} — {a.name} ({a.currency})</option>
          ))}
        </select>
      </div>

      {error && (
        <ErrorState
          title="Unable to load Cash Desk data"
          detail={error}
          onRetry={() => void load()}
        />
      )}

      {loading && !data ? (
        <PageLoadingState label="Loading Cash Desk ledger..." />
      ) : !data ? null : (
        <>
          {tab === "cashbook" && renderLedgerTable(data.cashbook)}
          {tab === "bankbook" && renderLedgerTable(data.bankbook)}

          {(tab === "daybook" || tab === "receipts" || tab === "payments") && (() => {
            const rows = data.daybook.filter((r) => {
              if (tab === "receipts" && r.direction !== "in") return false;
              if (tab === "payments" && r.direction !== "out") return false;
              if (!matchCur(r.currency)) return false;
              return !q || `${r.number} ${r.partyName} ${r.bookingRef || ""} ${r.description} ${r.journalNumber || ""}`.toLowerCase().includes(q);
            });
            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">{rows.length} transactions</span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px]">
                      <ShieldCheck size={12} className="text-emerald-600" />
                      Company Fees: {fmtIdr(data.feeSummary.companyBorneIdr)} · Vendor Fees: {fmtIdr(data.feeSummary.vendorBorneIdr)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={btnOutline}
                    onClick={() =>
                      exportCsv(
                        `tamima-${tab}-${fromDate}.csv`,
                        ["Date", "No", "Direction", "Party", "Booking", "Account", "Currency", "Amount", "Rate", "Base IDR", "Fee IDR", "Fee Bearer", "Journal", "Status"],
                        rows.map((r) => [
                          r.transactionDate, r.number, r.direction.toUpperCase(), r.partyName, r.bookingRef || "",
                          r.accountName, r.currency, r.amount, r.actualRate, r.baseAmountIdr, r.feeBaseIdr, r.feeBearer, r.journalNumber || "", r.approvalStatus,
                        ])
                      )
                    }
                  >
                    <Download size={13} /> Export CSV
                  </button>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Date / Ref</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Party / Booking</th>
                        <th className="px-3 py-2">Native Amount &amp; FX</th>
                        <th className="px-3 py-2 text-right">Base IDR</th>
                        <th className="px-3 py-2">Fee Bearer</th>
                        <th className="px-3 py-2">Journal / Audit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((r) => (
                        <tr key={r.id} className={r.voidedByPaymentId || r.reversesPaymentId ? "bg-rose-50/30 opacity-75" : ""}>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div className="font-mono text-[11px] font-semibold">{r.number}</div>
                            <div className="text-[11px] text-slate-500">{r.transactionDate}</div>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${r.direction === "in" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                              {r.direction === "in" ? "PAY IN" : "PAY OUT"}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-semibold">{r.partyName}</div>
                            <div className="text-[11px] text-slate-500">
                              {r.bookingId && onOpenBooking ? (
                                <button type="button" onClick={() => onOpenBooking(r.bookingId!)} className="font-semibold text-[#eb6c16] hover:underline">
                                  {r.bookingRef}
                                </button>
                              ) : (r.bookingRef || "Non-booking")} · {r.accountName}
                            </div>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div className="font-semibold">{fmtMoney(r.amount, r.currency)}</div>
                            <div className="text-[10px] text-slate-500">@ {r.actualRate.toLocaleString("en-US")}</div>
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">{fmtIdr(r.baseAmountIdr)}</td>
                          <td className="px-3 py-2">
                            <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold">
                              {r.feeBearer}
                            </span>
                            {r.feeBaseIdr > 0 && <div className="mt-0.5 text-[10px] text-slate-500">{fmtIdr(r.feeBaseIdr)}</div>}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-600">
                            {r.journalNumber || r.journalEntryId ? (
                              <button
                                type="button"
                                onClick={() => onNavigate("/payment/accounting")}
                                className="font-mono font-semibold text-[#0f2547] hover:text-[#eb6c16] hover:underline"
                                title="Inspect journal entry in Accounting & GL"
                              >
                                {r.journalNumber || `JE #${r.journalEntryId}`}
                              </button>
                            ) : (
                              "—"
                            )}
                            {(r.voidedByPaymentId || r.reversesPaymentId) && <div className="text-[10px] font-semibold text-rose-600">Void/Reversal</div>}
                          </td>
                        </tr>
                      ))}
                      {rows.length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No transactions match your filters.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {(tab === "receivables" || tab === "payables") && (() => {
            const isAr = tab === "receivables";
            const list = (isAr ? data.receivables : data.payables).filter(
              (r) => matchCur(r.nativeCurrency) && (!q || `${r.bookingRef} ${r.partyName} ${r.service}`.toLowerCase().includes(q))
            );
            return (
              <div className="space-y-3">
                <AgingBar
                  title={isAr ? "Receivables (AR) Aging — Independent Client Contract Rates" : "Vendor Payables (AP) Aging — Independent Vendor Contract Rates"}
                  buckets={isAr ? data.arAgingIdr : data.apAgingIdr}
                />
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Booking / Date</th>
                        <th className="px-3 py-2">{isAr ? "Client" : "Vendor"}</th>
                        <th className="px-3 py-2">Contract Rate</th>
                        <th className="px-3 py-2 text-right">Billed (Native)</th>
                        <th className="px-3 py-2 text-right">Settled ({isAr ? "Pay In" : "Pay Out"})</th>
                        <th className="px-3 py-2 text-right">Outstanding</th>
                        <th className="px-3 py-2">Aging / Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.map((r) => (
                        <tr key={`${r.side}-${r.bookingId}`}>
                          <td className="px-3 py-2">
                            <button type="button" onClick={() => onOpenBooking?.(r.bookingId)} className="font-mono text-[11px] font-semibold text-[#eb6c16] hover:underline">
                              {r.bookingRef}
                            </button>
                            <div className="text-[11px] text-slate-500">{r.invoiceDate} · {r.service}</div>
                          </td>
                          <td className="px-3 py-2 font-semibold">{r.partyName}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-[11px]">
                            {r.nativeCurrency} @ {r.contractRate.toLocaleString("en-US")}
                          </td>
                          <td className="px-3 py-2 text-right">{fmtMoney(r.billedNative, r.nativeCurrency)}</td>
                          <td className="px-3 py-2 text-right text-emerald-700">
                            {fmtMoney(r.settledNative, r.nativeCurrency)}
                            <div className="text-[10px] text-slate-500">{r.settlementCount} tx</div>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="font-bold text-[#0f2547]">{fmtMoney(r.outstandingNative, r.nativeCurrency)}</div>
                            <div className="text-[10px] text-slate-500">{fmtIdr(r.outstandingIdr)}</div>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${pillClass(r.status === "SETTLED" ? "SETTLED" : r.agingBucket)}`}>
                              {r.status === "SETTLED" ? "SETTLED" : `${r.agingLabel} (${r.status})`}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {list.length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No bookings match your filters.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {tab === "ar-recovery" && (
            <div className="space-y-3">
              <AgingBar title="Overdue AR Recovery Exposure" buckets={data.arAgingIdr} />
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Priority</th>
                      <th className="px-3 py-2">Client / Booking</th>
                      <th className="px-3 py-2">Days / Last Pay</th>
                      <th className="px-3 py-2 text-right">Outstanding</th>
                      <th className="px-3 py-2">Recommended Action</th>
                      <th className="px-3 py-2 text-right">Quick Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.arRecovery
                      .filter((r) => matchCur(r.nativeCurrency) && (!q || `${r.bookingRef} ${r.partyName}`.toLowerCase().includes(q)))
                      .map((r) => (
                        <tr key={r.bookingId}>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${pillClass(r.priority)}`}>{r.priority}</span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-semibold">{r.partyName}</div>
                            <div className="text-[11px] text-slate-500">
                              {onOpenBooking ? (
                                <button type="button" onClick={() => onOpenBooking(r.bookingId)} className="font-mono font-semibold text-[#eb6c16] hover:underline">
                                  {r.bookingRef}
                                </button>
                              ) : r.bookingRef} · {r.service}
                            </div>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div className="font-semibold">{r.daysOutstanding} days</div>
                            <div className="text-[10px] text-slate-500"><Clock size={10} className="mr-0.5 inline" />{r.lastPaymentDate || "No payments"}</div>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="font-bold text-rose-700">{fmtMoney(r.outstandingNative, r.nativeCurrency)}</div>
                            <div className="text-[10px] text-slate-500">{fmtIdr(r.outstandingIdr)}</div>
                          </td>
                          <td className="px-3 py-2 text-slate-700">{r.recommendedAction}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap space-x-1.5">
                            {currentUserRole !== "viewer" && (
                              <button type="button" onClick={() => onNavigate("/payment/pay-in")} className="rounded bg-[#0f2547] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#1a3a6b]">
                                Record Pay In
                              </button>
                            )}
                            {r.partyId && onOpenStatement && (
                              <button type="button" onClick={() => onOpenStatement(r.partyId!, "client")} className="rounded border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">
                                Statement
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    {data.arRecovery.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-6 text-center text-emerald-700">Zero overdue receivables — all client balances are settled!</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "remittance-clearing" && (() => {
            const discrepancies = data.remittanceClearing.filter((r) => !r.reconciled);
            return (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    <ShieldCheck size={14} className="mr-1 inline text-emerald-600" />
                    Reconciles <strong>Gross</strong>, <strong>Admin Fee</strong>, and <strong>Net Remittance</strong> with explicit fee bearer. Vendor remittance fees are never automatically charged to clients.
                  </span>
                  {discrepancies.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                      <AlertTriangle size={11} /> {discrepancies.length} discrepancy item{discrepancies.length === 1 ? "" : "s"}
                    </span>
                  ) : data.remittanceClearing.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                      <CheckCircle2 size={11} /> All {data.remittanceClearing.length} legs reconciled
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={btnOutline}
                    disabled={data.remittanceClearing.length === 0}
                    onClick={() =>
                      exportCsv(
                        `tamima-remittance-clearing-${toDate}.csv`,
                        ["Payment No", "Sent Date", "Remittance", "Vendor", "Invoice Ref", "Gross IDR", "Admin Fee IDR", "Net Remit IDR", "Fee Bearer", "Reconciled", "Discrepancy Note", "Stage"],
                        data.remittanceClearing.map((r) => [
                          r.paymentNumber, r.sentDate, r.remittanceName, r.vendorName, r.invoiceReference || "",
                          r.grossAmountIdr, r.adminFeeIdr, r.netRemittanceIdr, r.feeBearer, r.reconciled ? "YES" : "NO",
                          r.discrepancyNote || "", r.workflowStage,
                        ])
                      )
                    }
                  >
                    <Download size={13} /> Export CSV
                  </button>
                  <button type="button" className={btnOutline} onClick={() => onNavigate("/remittance")}>Open Remittance Center</button>
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Payment / Date</th>
                      <th className="px-3 py-2">Remittance → Vendor</th>
                      <th className="px-3 py-2 text-right">Gross (IDR)</th>
                      <th className="px-3 py-2 text-right">Admin Fee (IDR)</th>
                      <th className="px-3 py-2 text-right">Net Remit (IDR)</th>
                      <th className="px-3 py-2">Bearer / Check</th>
                      <th className="px-3 py-2 text-right">Stage / Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.remittanceClearing
                      .filter((r) => !q || `${r.paymentNumber} ${r.remittanceName} ${r.vendorName} ${r.invoiceReference || ""}`.toLowerCase().includes(q))
                      .map((r) => (
                        <tr key={r.transferId}>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div className="font-mono text-[11px] font-semibold">{r.paymentNumber}</div>
                            <div className="text-[11px] text-slate-500">{r.sentDate}</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-semibold">{r.remittanceName} → {r.vendorName}</div>
                            <div className="text-[11px] text-slate-500">{r.invoiceReference || "No ref"}{r.requestedSarAmount ? ` · SAR ${r.requestedSarAmount}` : ""}</div>
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">{fmtIdr(r.grossAmountIdr)}</td>
                          <td className="px-3 py-2 text-right text-amber-800">{fmtIdr(r.adminFeeIdr)}</td>
                          <td className="px-3 py-2 text-right font-bold text-[#0f2547]">{fmtIdr(r.netRemittanceIdr)}</td>
                          <td className="px-3 py-2">
                            <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{r.feeBearer}</span>
                            {r.reconciled ? (
                              <div className="mt-0.5 text-[10px] font-semibold text-emerald-700"><CheckCircle2 size={10} className="mr-0.5 inline" />Reconciled</div>
                            ) : (
                              <div className="mt-0.5 text-[10px] font-semibold text-rose-700"><AlertTriangle size={10} className="mr-0.5 inline" />{r.discrepancyNote}</div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <span className={`mr-2 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${pillClass(r.workflowStage)}`}>
                              {r.workflowStage}
                            </span>
                            {canConfirmRemittance && r.workflowStage !== "DELIVERED_TO_VENDOR" && r.status !== "CANCELLED" && (
                              <button
                                type="button"
                                disabled={confirmingId === r.transferId}
                                onClick={() => void confirmRemittance(r.transferId)}
                                className="rounded bg-[#0f2547] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#1a3a6b] disabled:opacity-50"
                              >
                                {confirmingId === r.transferId ? "Posting..." : "Confirm Delivery"}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    {data.remittanceClearing.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-6">
                          <EmptyState
                            title="No remittance transfer legs recorded yet"
                            detail="Record a Pay Out using the Remittance method to track gross transfer, admin fee bearer, cash Riyal delivery to Saudi vendors, and clearing status."
                            action={
                              <button type="button" className={btnOutline} onClick={() => onNavigate("/remittance")}>
                                Open Remittance Center
                              </button>
                            }
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })()}
        </>
      )}
    </div>
  );
}
