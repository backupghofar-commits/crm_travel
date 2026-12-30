"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import type {
  BalanceSheetStatement,
  CashFlowStatement,
  ProfitAndLossStatement,
  SourceGlReconciliationReport,
  StatementLineItem,
  TrialBalanceStatement,
} from "@/lib/accounting-statements";

interface StatementsPayload {
  range: { fromDate: string; toDate: string };
  trialBalance: TrialBalanceStatement;
  profitAndLoss: ProfitAndLossStatement;
  balanceSheet: BalanceSheetStatement;
  cashFlow: CashFlowStatement;
  reconciliation: SourceGlReconciliationReport;
}

function fmtIdr(val: number): string {
  return `IDR ${Math.round(Number(val) || 0).toLocaleString("id-ID")}`;
}

function SectionTable({ title, rows, totalLabel, totalIdr }: { title: string; rows: StatementLineItem[]; totalLabel: string; totalIdr: number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-[#0f2547]">{title}</div>
      <table className="w-full text-left text-xs">
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.accountId}>
              <td className="px-3.5 py-1.5 font-mono text-[11px] text-slate-500 w-24">{r.code}</td>
              <td className="px-3.5 py-1.5">{r.name}</td>
              <td className="px-3.5 py-1.5 text-right font-mono tabular-nums font-medium">{fmtIdr(r.balanceIdr)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={3} className="px-3.5 py-3 text-center text-slate-400">No posted GL entries in period.</td></tr>
          )}
          <tr className="bg-slate-50 font-bold text-[#0f2547]">
            <td colSpan={2} className="px-3.5 py-2">{totalLabel}</td>
            <td className="px-3.5 py-2 text-right font-mono tabular-nums">{fmtIdr(totalIdr)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function AccountingStatementsPanel() {
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const yearStart = useMemo(() => `${today.slice(0, 4)}-01-01`, [today]);
  const [fromDate, setFromDate] = useState(yearStart);
  const [toDate, setToDate] = useState(today);
  const [data, setData] = useState<StatementsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await apiFetch(`/api/accounting/statements?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Unable to load financial statements.");
      setData(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load financial statements.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-bold text-[#0f2547]">Period:</span>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs" />
          <span className="text-slate-400">→</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs" />
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh Statements
        </button>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</div>}
      {loading && !data ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">Computing live GL statements…</div>
      ) : !data ? null : (
        <>
          {/* Integrity Banner */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className={`rounded-xl border p-3.5 ${data.trialBalance.isBalanced ? "border-emerald-200 bg-emerald-50/60" : "border-rose-200 bg-rose-50"}`}>
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                {data.trialBalance.isBalanced ? <CheckCircle2 size={14} className="text-emerald-700" /> : <AlertTriangle size={14} className="text-rose-700" />}
                Trial Balance: {data.trialBalance.isBalanced ? "BALANCED" : "DIFF"}
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-mono">Dr {fmtIdr(data.trialBalance.totalDebitIdr)} · Cr {fmtIdr(data.trialBalance.totalCreditIdr)}</div>
            </div>
            <div className={`rounded-xl border p-3.5 ${data.balanceSheet.isBalanced ? "border-emerald-200 bg-emerald-50/60" : "border-rose-200 bg-rose-50"}`}>
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                {data.balanceSheet.isBalanced ? <CheckCircle2 size={14} className="text-emerald-700" /> : <AlertTriangle size={14} className="text-rose-700" />}
                Balance Sheet: {data.balanceSheet.isBalanced ? "BALANCED" : "DIFF"}
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-mono">Assets {fmtIdr(data.balanceSheet.totalAssetsIdr)} = L+E {fmtIdr(data.balanceSheet.totalLiabilitiesAndEquityIdr)}</div>
            </div>
            <div className={`rounded-xl border p-3.5 ${data.reconciliation.isClean ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50"}`}>
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <ShieldCheck size={14} className={data.reconciliation.isClean ? "text-emerald-700" : "text-amber-700"} />
                Source vs GL: {data.reconciliation.isClean ? "CLEAN" : `${data.reconciliation.errorCount} err / ${data.reconciliation.warningCount} warn`}
              </div>
              <div className="mt-1 text-[11px] text-slate-600">{data.reconciliation.checkedPayments} payments · {data.reconciliation.checkedBookings} bookings · {data.reconciliation.checkedJournals} journals</div>
            </div>
          </div>

          {/* Profit & Loss */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#0f2547]">Profit &amp; Loss Statement ({data.profitAndLoss.fromDate} → {data.profitAndLoss.toDate})</h3>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <SectionTable title="Revenue & FX Gain" rows={data.profitAndLoss.revenue} totalLabel="Total Revenue" totalIdr={data.profitAndLoss.totalRevenueIdr} />
              <SectionTable title="Cost of Goods Sold (COGS)" rows={data.profitAndLoss.cogs} totalLabel="Total COGS" totalIdr={data.profitAndLoss.totalCogsIdr} />
              <SectionTable title="Operating Expenses & Fees" rows={data.profitAndLoss.expenses} totalLabel="Total Expenses" totalIdr={data.profitAndLoss.totalExpensesIdr} />
            </div>
            <div className="flex flex-wrap gap-4 rounded-xl border border-[#0f2547] bg-[#0f2547] px-4 py-3 text-xs text-white">
              <span>Gross Profit: <strong className="font-mono">{fmtIdr(data.profitAndLoss.grossProfitIdr)}</strong></span>
              <span>Net Income: <strong className="font-mono text-[#ffbe8c]">{fmtIdr(data.profitAndLoss.netIncomeIdr)}</strong></span>
            </div>
          </div>

          {/* Balance Sheet */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#0f2547]">Balance Sheet (As of {data.balanceSheet.asOf})</h3>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <SectionTable title="Assets" rows={data.balanceSheet.assets} totalLabel="Total Assets" totalIdr={data.balanceSheet.totalAssetsIdr} />
              <SectionTable title="Liabilities" rows={data.balanceSheet.liabilities} totalLabel="Total Liabilities" totalIdr={data.balanceSheet.totalLiabilitiesIdr} />
              <SectionTable
                title="Equity & Retained Earnings"
                rows={[
                  ...data.balanceSheet.equity,
                  { accountId: -1, code: "3999", name: "Current Period Net Income", bucket: "EQUITY", debitIdr: 0, creditIdr: 0, balanceIdr: data.balanceSheet.currentEarningsIdr },
                ]}
                totalLabel="Total Equity"
                totalIdr={data.balanceSheet.totalEquityIdr + data.balanceSheet.currentEarningsIdr}
              />
            </div>
          </div>

          {/* Cash Flow */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#0f2547]">Cash Flow Statement ({data.cashFlow.fromDate} → {data.cashFlow.toDate})</h3>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase text-slate-500">Opening Cash</div>
                <div className="mt-1 font-mono text-sm font-bold">{fmtIdr(data.cashFlow.openingCashIdr)}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase text-slate-500">Operating</div>
                <div className="mt-1 font-mono text-sm font-bold">{fmtIdr(data.cashFlow.operatingCashFlowIdr)}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase text-slate-500">Investing</div>
                <div className="mt-1 font-mono text-sm font-bold">{fmtIdr(data.cashFlow.investingCashFlowIdr)}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase text-slate-500">Financing</div>
                <div className="mt-1 font-mono text-sm font-bold">{fmtIdr(data.cashFlow.financingCashFlowIdr)}</div>
              </div>
              <div className="rounded-xl border border-[#0f2547] bg-[#0f2547] p-3 text-white">
                <div className="text-[10px] font-bold uppercase text-slate-300">Closing Cash</div>
                <div className="mt-1 font-mono text-sm font-bold">{fmtIdr(data.cashFlow.closingCashIdr)}</div>
              </div>
            </div>
          </div>

          {/* Source-vs-GL Reconciliation */}
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#0f2547]">Source-to-GL Reconciliation Audit</h3>
            {data.reconciliation.issues.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-700">
                All active payments, bookings, and posted journals reconcile cleanly with zero duplicates or imbalances.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Severity</th>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Source</th>
                      <th className="px-3 py-2">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.reconciliation.issues.slice(0, 100).map((issue, i) => (
                      <tr key={`${issue.code}-${issue.entityId}-${i}`}>
                        <td className="px-3 py-2">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${issue.severity === "ERROR" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                            {issue.severity}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">{issue.code}</td>
                        <td className="px-3 py-2 font-semibold">{issue.entityType} {issue.reference}</td>
                        <td className="px-3 py-2 text-slate-600">{issue.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
