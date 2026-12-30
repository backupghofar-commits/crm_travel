"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Eye,
  RefreshCw,
  RotateCcw,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { apiFetch, getAuthBearerToken } from "@/lib/api-auth";
import { ClientRefundModal } from "@/components/client-refund-modal";
import { BatchActionBar, useTableSelection } from "@/components/table-batch-kit";
import type { CrmBookingLike, CrmPartyLike, CrmPaymentLike } from "@/lib/crm-consolidation";
import { getDefaultManualRate } from "@/lib/calc";

interface RefundSaldoOverview {
  generatedAt: string;
  filters: {
    from: string | null;
    to: string | null;
    partyId: number | null;
    accountCode: string | null;
  };
  coaCodes: {
    arClient: string;
    customerAdvance: string;
    vendorAdvance: string;
    apVendor: string;
  };
  summary: {
    arClientBalanceIdr: number;
    customerAdvanceBalanceIdr: number;
    vendorAdvanceBalanceIdr: number;
    apVendorBalanceIdr: number;
    cashBankBalanceIdr: number;
    totalRefundedIdr: number;
    totalRefundedCount: number;
    postedJournalCount: number;
    unbalancedJournalCount: number;
    unbalancedJournalNumbers: string[];
  };
  cashBankAccounts: Array<{
    accountId: number;
    code: string;
    name: string;
    currency: string;
    idrDebit: number;
    idrCredit: number;
    idrBalance: number;
    txDebit: number;
    txCredit: number;
    txBalance: number;
    lineCount: number;
  }>;
  partyBalances: Array<{
    partyId: number;
    name: string;
    code: string;
    kind: string;
    arDebitIdr: number;
    arCreditIdr: number;
    arBalanceIdr: number;
    customerAdvanceCreditIdr: number;
    customerAdvanceDebitIdr: number;
    customerAdvanceBalanceIdr: number;
    vendorAdvanceDebitIdr: number;
    vendorAdvanceCreditIdr: number;
    vendorAdvanceBalanceIdr: number;
    apCreditIdr: number;
    apDebitIdr: number;
    apBalanceIdr: number;
    netClientSaldoIdr: number;
    netVendorSaldoIdr: number;
    refundedTotalIdr: number;
    refundCount: number;
    lineCount: number;
    lastEntryDate: string;
  }>;
  refundJournals: Array<{
    journalEntryId: number;
    journalNumber: string;
    entryDate: string;
    sourceType: string;
    sourceId: number | null;
    status: string;
    description: string;
    partyId: number | null;
    partyName: string;
    bookingId: number | null;
    bookingRef: string;
    refundTargetAccountCode: string;
    refundTargetAccountName: string;
    bankAccountCode: string;
    bankAccountName: string;
    txCurrency: string;
    txAmount: number;
    idrAmount: number;
    fxGainIdr: number;
    fxLossIdr: number;
  }>;
  refundPayments: Array<{
    id: number;
    number: string;
    transactionDate: string;
    partyId: number;
    partyName: string;
    bookingId: number | null;
    bookingRef: string;
    currency: string;
    amount: number;
    actualRate: number;
    baseAmountIdr: number;
    method: string;
    notes: string;
    originalPaymentId: number | null;
    journalEntryId: number | null;
    journalNumber: string | null;
    isVoided: boolean;
  }>;
  refundablePayments: Array<{
    paymentId: number;
    number: string;
    transactionDate: string;
    bookingId: number;
    bookingRef: string;
    bookingService: string;
    partyId: number;
    partyName: string;
    sellCurrency: string;
    currency: string;
    originalAmount: number;
    alreadyRefunded: number;
    refundableAmount: number;
    actualRate: number;
    accountId: number;
  }>;
  ledgerLines: Array<{
    lineId: number;
    journalEntryId: number;
    journalNumber: string;
    entryDate: string;
    sourceType: string;
    journalStatus: string;
    description: string;
    accountCode: string;
    accountName: string;
    partyId: number | null;
    partyName: string;
    bookingId: number | null;
    bookingRef: string;
    txCurrency: string;
    txDebit: number;
    txCredit: number;
    fxRate: number;
    idrDebit: number;
    idrCredit: number;
  }>;
  availableAccounts: Array<{
    id: number;
    code: string;
    name: string;
    type: string;
    currency: string;
    isBankAccount: boolean;
  }>;
}

type HubTab = "overview" | "clients" | "vendors" | "refunds" | "ledger";

interface RefundSaldoHubProps {
  currentUserRole?: string;
  allBookings?: CrmBookingLike[];
  allPayments?: CrmPaymentLike[];
  allParties?: CrmPartyLike[];
  onOpenBooking?: (bookingId: number) => void;
  onRefreshWorkspace?: () => void;
  onToast?: (msg: string) => void;
}

function fmtIdr(v: number): string {
  const n = Number(v) || 0;
  return `${n < 0 ? "-" : ""}Rp ${Math.abs(n).toLocaleString("id-ID", {
    maximumFractionDigits: 0,
  })}`;
}

function fmtCur(v: number, currency: string): string {
  const n = Number(v) || 0;
  const c = String(currency || "IDR").toUpperCase();
  const str = Math.abs(n).toLocaleString(c === "IDR" ? "id-ID" : "en-US", {
    minimumFractionDigits: c === "IDR" ? 0 : 2,
    maximumFractionDigits: c === "IDR" ? 0 : 2,
  });
  return `${n < 0 ? "-" : ""}${c} ${str}`;
}

function csvCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function RefundSaldoHub({
  currentUserRole,
  allBookings = [],
  allPayments = [],
  allParties = [],
  onOpenBooking,
  onRefreshWorkspace,
  onToast,
}: RefundSaldoHubProps) {
  const [tab, setTab] = useState<HubTab>("overview");
  const [data, setData] = useState<RefundSaldoOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [ledgerPartyId, setLedgerPartyId] = useState<string>("");
  const [ledgerAccountCode, setLedgerAccountCode] = useState<string>("");
  const clientSel = useTableSelection<number>();
  const vendorSel = useTableSelection<number>();
  const refundSel = useTableSelection<number>();

  // Booking-linked refund modal state
  const [bookingRefundCtx, setBookingRefundCtx] = useState<{
    booking: CrmBookingLike;
    party: CrmPartyLike;
    bookingPayments: CrmPaymentLike[];
    initialOriginalPaymentId: number;
  } | null>(null);

  // Customer Advance (2200) refund modal state
  const [advModalOpen, setAdvModalOpen] = useState(false);
  const [advPartyId, setAdvPartyId] = useState<string>("");
  const [advBankAccountId, setAdvBankAccountId] = useState<string>("");
  const [advCurrency, setAdvCurrency] = useState<"IDR" | "SAR" | "USD">("IDR");
  const [advAmount, setAdvAmount] = useState<string>("");
  const [advRate, setAdvRate] = useState<string>("1");
  const [advDate, setAdvDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [advMethod, setAdvMethod] = useState<string>("Bank Transfer");
  const [advNotes, setAdvNotes] = useState<string>("");
  const [advSaving, setAdvSaving] = useState(false);
  const [advError, setAdvError] = useState("");

  const canWrite = !currentUserRole || ["admin", "finance"].includes(currentUserRole);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      if (ledgerPartyId) qs.set("partyId", ledgerPartyId);
      if (ledgerAccountCode) qs.set("accountCode", ledgerAccountCode);
      const url = `/api/refund-saldo/overview${qs.toString() ? `?${qs.toString()}` : ""}`;

      let res = await apiFetch(url);
      if (res.status === 401) {
        await getAuthBearerToken(true);
        res = await apiFetch(url);
      }
      const rawText = await res.text();
      let parsed: any = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = null;
      }
      if (!res.ok) {
        throw new Error(
          parsed?.error ||
            (res.status === 403
              ? "Akses terbatas: hanya role Admin / Finance yang dapat membuka modul Refund & Saldo."
              : `Gagal memuat data Refund & Saldo (HTTP ${res.status}).`)
        );
      }
      if (!parsed || !parsed.summary) {
        throw new Error("Respons server tidak valid untuk modul Refund & Saldo.");
      }
      setData(parsed as RefundSaldoOverview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data Refund & Saldo.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, ledgerPartyId, ledgerAccountCode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const bankOptions = useMemo(
    () => (data?.availableAccounts || []).filter((a) => a.isBankAccount),
    [data]
  );

  const clientBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.partyBalances || []).filter((p) => {
      const isClient =
        p.arDebitIdr > 0 ||
        p.arCreditIdr > 0 ||
        p.customerAdvanceCreditIdr > 0 ||
        p.customerAdvanceDebitIdr > 0 ||
        p.refundedTotalIdr > 0 ||
        String(p.kind || "").toLowerCase().includes("client") ||
        String(p.kind || "").toLowerCase().includes("agent");
      if (!isClient) return false;
      if (!q) return true;
      return `${p.name} ${p.code}`.toLowerCase().includes(q);
    });
  }, [data, search]);

  const vendorBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.partyBalances || []).filter((p) => {
      const isVendor =
        p.apCreditIdr > 0 ||
        p.apDebitIdr > 0 ||
        p.vendorAdvanceDebitIdr > 0 ||
        p.vendorAdvanceCreditIdr > 0 ||
        String(p.kind || "").toLowerCase().includes("vendor") ||
        String(p.kind || "").toLowerCase().includes("supplier");
      if (!isVendor) return false;
      if (!q) return true;
      return `${p.name} ${p.code}`.toLowerCase().includes(q);
    });
  }, [data, search]);

  const filteredRefunds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.refundJournals || []).filter((r) => {
      if (!q) return true;
      return `${r.journalNumber} ${r.partyName} ${r.bookingRef} ${r.description}`.toLowerCase().includes(q);
    });
  }, [data, search]);

  const selectedAdvParty = useMemo(
    () => (data?.partyBalances || []).find((p) => String(p.partyId) === advPartyId) || null,
    [data, advPartyId]
  );

  const openAdvanceRefundModal = (partyId?: number) => {
    setAdvError("");
    setAdvPartyId(partyId ? String(partyId) : "");
    setAdvBankAccountId(bankOptions[0] ? String(bankOptions[0].id) : "");
    setAdvCurrency("IDR");
    setAdvRate("1");
    setAdvAmount("");
    setAdvNotes("");
    setAdvDate(new Date().toISOString().slice(0, 10));
    setAdvModalOpen(true);
  };

  const openBookingRefund = (row: RefundSaldoOverview["refundablePayments"][number]) => {
    const bk = allBookings.find((b) => b.id === row.bookingId);
    const pt = allParties.find((p) => p.id === row.partyId);
    if (!bk || !pt) {
      onToast?.("Buka data booking terkait dari halaman Bookings untuk memproses refund pembayaran ini.");
      onOpenBooking?.(row.bookingId);
      return;
    }
    const bPays = allPayments.filter((p) => p.bookingId === row.bookingId);
    setBookingRefundCtx({
      booking: bk,
      party: pt,
      bookingPayments: bPays,
      initialOriginalPaymentId: row.paymentId,
    });
  };

  const handleSubmitAdvanceRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdvSaving(true);
    setAdvError("");
    try {
      const amountNum = Number(advAmount);
      const rateNum = advCurrency === "IDR" ? 1 : Number(advRate);
      if (!advPartyId) throw new Error("Pilih klien / agen.");
      if (!advBankAccountId) throw new Error("Pilih akun Kas / Bank sumber.");
      if (!Number.isFinite(amountNum) || amountNum <= 0) throw new Error("Nominal harus lebih dari 0.");
      if (!Number.isFinite(rateNum) || rateNum <= 0) throw new Error("Kurs aktual tidak valid.");
      if (!advNotes.trim()) throw new Error("Alasan / referensi refund wajib diisi.");

      const res = await apiFetch("/api/refund-saldo/issue-advance-refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyId: Number(advPartyId),
          bankAccountId: Number(advBankAccountId),
          currency: advCurrency,
          amount: amountNum,
          actualRate: rateNum,
          transactionDate: advDate,
          method: advMethod,
          notes: advNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Gagal memproses refund saldo deposit.");
      setAdvModalOpen(false);
      onToast?.(
        `Refund saldo berhasil diposting: ${json.payment?.number || ""} (${json.journalEntry?.journalNumber || ""}).`
      );
      await loadData();
      onRefreshWorkspace?.();
    } catch (err) {
      setAdvError(err instanceof Error ? err.message : "Gagal memproses refund.");
    } finally {
      setAdvSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (!data) return;
    if (tab === "clients") {
      downloadCsv(
        "saldo-klien-ledger.csv",
        ["Party", "Code", "AR (1110) IDR", "Customer Advance (2200) IDR", "Net Saldo IDR", "Total Refund IDR", "Refund Count", "Last Activity"],
        clientBalances.map((p) => [
          p.name,
          p.code,
          p.arBalanceIdr,
          p.customerAdvanceBalanceIdr,
          p.netClientSaldoIdr,
          p.refundedTotalIdr,
          p.refundCount,
          p.lastEntryDate,
        ])
      );
    } else if (tab === "vendors") {
      downloadCsv(
        "saldo-vendor-ledger.csv",
        ["Vendor", "Code", "Vendor Advance (1120) IDR", "AP (2110) IDR", "Net Saldo IDR", "Last Activity"],
        vendorBalances.map((p) => [
          p.name,
          p.code,
          p.vendorAdvanceBalanceIdr,
          p.apBalanceIdr,
          p.netVendorSaldoIdr,
          p.lastEntryDate,
        ])
      );
    } else if (tab === "refunds") {
      downloadCsv(
        "riwayat-refund-ledger.csv",
        ["Date", "Journal #", "Source", "Party", "Booking", "Target COA", "Bank COA", "Currency", "Tx Amount", "IDR Amount", "FX Gain", "FX Loss", "Description"],
        filteredRefunds.map((r) => [
          r.entryDate,
          r.journalNumber,
          r.sourceType,
          r.partyName,
          r.bookingRef,
          r.refundTargetAccountCode,
          r.bankAccountCode,
          r.txCurrency,
          r.txAmount,
          r.idrAmount,
          r.fxGainIdr,
          r.fxLossIdr,
          r.description,
        ])
      );
    } else {
      downloadCsv(
        "mutasi-ledger-refund-saldo.csv",
        ["Date", "Journal #", "Source", "Account Code", "Account Name", "Party", "Booking", "Currency", "Tx Debit", "Tx Credit", "FX Rate", "IDR Debit", "IDR Credit", "Description"],
        data.ledgerLines.map((l) => [
          l.entryDate,
          l.journalNumber,
          l.sourceType,
          l.accountCode,
          l.accountName,
          l.partyName,
          l.bookingRef,
          l.txCurrency,
          l.txDebit,
          l.txCredit,
          l.fxRate,
          l.idrDebit,
          l.idrCredit,
          l.description,
        ])
      );
    }
  };

  const drillToParty = (partyId: number, accountCode = "") => {
    setLedgerPartyId(String(partyId));
    setLedgerAccountCode(accountCode);
    setTab("ledger");
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5 text-[#FF5A00]" />
            <h1 className="m-0 text-lg font-extrabold text-[#0A1628]">Refund &amp; Saldo (Ledger)</h1>
          </div>
          <p className="m-0 text-xs text-slate-600">
            Seluruh saldo piutang (1110), deposit klien (2200), deposit vendor (1120), utang vendor (2110), kas/bank, dan refund ditarik langsung dari General Ledger (<code>journal_entries</code> &amp; <code>journal_lines</code>).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Download size={13} />
            <span>Export CSV</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => openAdvanceRefundModal()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#001F6B] cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Refund Saldo Deposit (2200)</span>
            </button>
          )}
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <div>
            <strong>Gagal memuat modul Refund &amp; Saldo:</strong> {error}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      {data && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Piutang Klien (AR · {data.coaCodes.arClient})
            </div>
            <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-[#0A1628]">
              {fmtIdr(data.summary.arClientBalanceIdr)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">Saldo Debit − Kredit</div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
              Saldo Deposit Klien ({data.coaCodes.customerAdvance})
            </div>
            <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-emerald-900">
              {fmtIdr(data.summary.customerAdvanceBalanceIdr)}
            </div>
            <div className="mt-0.5 text-[10px] text-emerald-700">Hak saldo kredit klien</div>
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-blue-800">
              Deposit di Vendor ({data.coaCodes.vendorAdvance})
            </div>
            <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-blue-900">
              {fmtIdr(data.summary.vendorAdvanceBalanceIdr)}
            </div>
            <div className="mt-0.5 text-[10px] text-blue-700">Uang muka supplier</div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">
              Utang Vendor (AP · {data.coaCodes.apVendor})
            </div>
            <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-amber-900">
              {fmtIdr(data.summary.apVendorBalanceIdr)}
            </div>
            <div className="mt-0.5 text-[10px] text-amber-700">Saldo Kredit − Debit</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Total Kas &amp; Bank (GL)
            </div>
            <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-[#002B8F]">
              {fmtIdr(data.summary.cashBankBalanceIdr)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {data.cashBankAccounts.length} akun kas/bank
            </div>
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-rose-800">
              Total Refund Diposting
            </div>
            <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-rose-900">
              {fmtIdr(data.summary.totalRefundedIdr)}
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[10px]">
              <span className="text-rose-700">{data.summary.totalRefundedCount} jurnal</span>
              <span>·</span>
              {data.summary.unbalancedJournalCount === 0 ? (
                <span className="inline-flex items-center gap-0.5 font-bold text-emerald-700">
                  <CheckCircle2 size={10} /> Seimbang
                </span>
              ) : (
                <span className="font-bold text-rose-700">
                  {data.summary.unbalancedJournalCount} selisih
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: "overview" as HubTab, label: "Overview & Kas/Bank" },
            { id: "clients" as HubTab, label: `Saldo Klien & Agen (${clientBalances.length})` },
            { id: "vendors" as HubTab, label: `Saldo Vendor (${vendorBalances.length})` },
            { id: "refunds" as HubTab, label: `Riwayat Refund (${data?.refundJournals.length || 0})` },
            { id: "ledger" as HubTab, label: "Buku Mutasi GL" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                tab === t.id
                  ? "bg-[#002B8F] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== "ledger" && (
          <div className="relative min-w-[210px]">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, kode, booking..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs"
            />
          </div>
        )}
      </div>

      {/* Loading */}
      {loading && !data && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Memuat saldo &amp; riwayat refund dari General Ledger...
        </div>
      )}

      {/* TAB: OVERVIEW */}
      {data && tab === "overview" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Cash & Bank GL Balances */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-[#0A1628]">
                <Wallet size={14} className="text-[#002B8F]" />
                <span>Saldo Kas &amp; Bank Berdasarkan GL</span>
              </div>
              <span className="text-[10px] font-semibold text-slate-500">
                {data.summary.postedJournalCount} jurnal terposting
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/50 text-left text-[10px] uppercase text-slate-500">
                    <th className="px-3 py-2">Akun</th>
                    <th className="px-3 py-2 text-center">Curr</th>
                    <th className="px-3 py-2 text-right">Saldo Native</th>
                    <th className="px-3 py-2 text-right">Saldo (IDR)</th>
                    <th className="w-12 px-2 py-2 text-center">Mutasi</th>
                  </tr>
                </thead>
                <tbody>
                  {data.cashBankAccounts.map((acc) => (
                    <tr key={acc.accountId} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <div className="font-bold text-slate-900">{acc.name}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {acc.code} · {acc.lineCount} baris
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center font-mono font-bold text-slate-600">{acc.currency}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {fmtCur(acc.txBalance, acc.currency)}
                      </td>
                      <td className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${acc.idrBalance < 0 ? "text-rose-700" : "text-slate-900"}`}>
                        {fmtIdr(acc.idrBalance)}
                      </td>
                      <td className="w-12 px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setLedgerPartyId("");
                            setLedgerAccountCode(acc.code);
                            setTab("ledger");
                          }}
                          title={`Lihat ${acc.lineCount} baris mutasi GL ${acc.code}`}
                          aria-label={`Lihat mutasi GL ${acc.name}`}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-[#002B8F] transition hover:bg-blue-50 cursor-pointer"
                        >
                          <Eye size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {data.cashBankAccounts.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        Belum ada akun kas/bank di Chart of Accounts.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Refundable Pay In Receipts */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-[#0A1628]">
                <ArrowDownLeft size={14} className="text-[#FF5A00]" />
                <span>Penerimaan Booking Siap Refund</span>
              </div>
              <span className="text-[10px] font-semibold text-slate-500">
                {data.refundablePayments.length} kwitansi aktif
              </span>
            </div>
            <div className="overflow-x-auto max-h-[360px]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/50 text-left text-[10px] uppercase text-slate-500">
                    <th className="px-3 py-2">Kwitansi / Booking</th>
                    <th className="px-3 py-2">Klien</th>
                    <th className="px-3 py-2 text-right">Sisa Refundable</th>
                    <th className="w-12 px-2 py-2 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {data.refundablePayments.slice(0, 30).map((row) => (
                    <tr key={row.paymentId} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <div className="font-mono font-bold text-slate-900">{row.number}</div>
                        <div className="text-[10px] text-slate-500">
                          {row.bookingRef} · {row.transactionDate}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">{row.partyName}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-emerald-700">
                        {fmtCur(row.refundableAmount, row.sellCurrency)}
                      </td>
                      <td className="w-12 px-2 py-2 text-center">
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() => openBookingRefund(row)}
                            title={`Refund kwitansi ${row.number}`}
                            aria-label={`Refund kwitansi ${row.number}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-300 bg-rose-50 text-rose-800 transition hover:bg-rose-100 cursor-pointer"
                          >
                            <RotateCcw size={13} />
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.refundablePayments.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        Tidak ada pembayaran masuk aktif yang tersisa untuk direfund.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: CLIENTS */}
      {data && tab === "clients" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <BatchActionBar
            count={clientSel.count}
            totalFiltered={clientBalances.length}
            label="klien"
            onSelectAll={() => clientSel.toggleAll(clientBalances.map((p) => p.partyId))}
            onClear={clientSel.clear}
            onExportCsv={() => {
              const picked = clientBalances.filter((p) => clientSel.selectedSet.has(p.partyId));
              downloadCsv(
                `tamima-saldo-klien-selected-${new Date().toISOString().slice(0, 10)}.csv`,
                ["Kode", "Nama Klien", "Piutang AR (IDR)", "Deposit Klien (IDR)", "Saldo Bersih Klien (IDR)", "Total Refund (IDR)", "Aktivitas Terakhir"],
                picked.map((p) => [p.code, p.name, p.arBalanceIdr, p.customerAdvanceBalanceIdr, p.netClientSaldoIdr, p.refundedTotalIdr, p.lastEntryDate || "-"])
              );
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase text-slate-600">
                  <th className="w-9 px-2 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua klien"
                      checked={clientSel.areAllSelected(clientBalances.map((p) => p.partyId))}
                      onChange={() => clientSel.toggleAll(clientBalances.map((p) => p.partyId))}
                      className="h-3.5 w-3.5 accent-[#FF5A00] cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-2.5">Klien / Agen</th>
                  <th className="px-3 py-2.5 text-right">Piutang AR ({data.coaCodes.arClient})</th>
                  <th className="px-3 py-2.5 text-right">Deposit Klien ({data.coaCodes.customerAdvance})</th>
                  <th className="px-3 py-2.5 text-right">Saldo Bersih Klien</th>
                  <th className="px-3 py-2.5 text-right">Total Refund</th>
                  <th className="px-3 py-2.5 text-center">Aktivitas</th>
                  <th className="w-16 px-2 py-2.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {clientBalances.map((p) => (
                  <tr key={p.partyId} className={`border-b border-slate-100 hover:bg-slate-50 ${clientSel.isSelected(p.partyId) ? "bg-orange-50/50" : ""}`}>
                    <td className="w-9 px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Pilih klien ${p.name}`}
                        checked={clientSel.isSelected(p.partyId)}
                        onChange={() => clientSel.toggle(p.partyId)}
                        className="h-3.5 w-3.5 accent-[#002B8F] cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-bold text-slate-900">{p.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">{p.code} · {p.kind}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800">
                      {fmtIdr(p.arBalanceIdr)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-emerald-700">
                      {fmtIdr(p.customerAdvanceBalanceIdr)}
                    </td>
                    <td className={`px-3 py-2 text-right font-mono font-extrabold tabular-nums ${p.netClientSaldoIdr > 0 ? "text-emerald-700" : p.netClientSaldoIdr < 0 ? "text-amber-700" : "text-slate-500"}`}>
                      {fmtIdr(p.netClientSaldoIdr)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700">
                      {p.refundedTotalIdr > 0 ? fmtIdr(p.refundedTotalIdr) : "—"}
                    </td>
                    <td className="px-3 py-2 text-center text-[11px] text-slate-500">
                      {p.lastEntryDate || "—"}
                    </td>
                    <td className="w-16 px-2 py-2 text-center">
                      <div className="inline-flex items-center justify-center gap-1">
                        {canWrite && p.customerAdvanceBalanceIdr > 0.05 && (
                          <button
                            type="button"
                            onClick={() => openAdvanceRefundModal(p.partyId)}
                            title={`Refund Deposit Klien ${p.name}`}
                            aria-label={`Refund deposit ${p.name}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-300 bg-rose-50 text-rose-800 transition hover:bg-rose-100 cursor-pointer"
                          >
                            <RotateCcw size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => drillToParty(p.partyId)}
                          title={`Lihat Mutasi GL ${p.name}`}
                          aria-label={`Lihat mutasi GL ${p.name}`}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-[#002B8F] transition hover:bg-blue-50 cursor-pointer"
                        >
                          <Eye size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {clientBalances.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      Belum ada mutasi buku besar untuk Klien / Agen.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: VENDORS */}
      {data && tab === "vendors" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <BatchActionBar
            count={vendorSel.count}
            totalFiltered={vendorBalances.length}
            label="vendor"
            onSelectAll={() => vendorSel.toggleAll(vendorBalances.map((p) => p.partyId))}
            onClear={vendorSel.clear}
            onExportCsv={() => {
              const picked = vendorBalances.filter((p) => vendorSel.selectedSet.has(p.partyId));
              downloadCsv(
                `tamima-saldo-vendor-selected-${new Date().toISOString().slice(0, 10)}.csv`,
                ["Kode", "Nama Vendor", "Deposit di Vendor (IDR)", "Utang Vendor AP (IDR)", "Saldo Bersih Vendor (IDR)", "Aktivitas Terakhir"],
                picked.map((p) => [p.code, p.name, p.vendorAdvanceBalanceIdr, p.apBalanceIdr, p.netVendorSaldoIdr, p.lastEntryDate || "-"])
              );
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase text-slate-600">
                  <th className="w-9 px-2 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua vendor"
                      checked={vendorSel.areAllSelected(vendorBalances.map((p) => p.partyId))}
                      onChange={() => vendorSel.toggleAll(vendorBalances.map((p) => p.partyId))}
                      className="h-3.5 w-3.5 accent-[#FF5A00] cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-2.5">Vendor / Supplier</th>
                  <th className="px-3 py-2.5 text-right">Deposit di Vendor ({data.coaCodes.vendorAdvance})</th>
                  <th className="px-3 py-2.5 text-right">Utang Vendor AP ({data.coaCodes.apVendor})</th>
                  <th className="px-3 py-2.5 text-right">Saldo Bersih Vendor</th>
                  <th className="px-3 py-2.5 text-center">Aktivitas</th>
                  <th className="w-12 px-2 py-2.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {vendorBalances.map((p) => (
                  <tr key={p.partyId} className={`border-b border-slate-100 hover:bg-slate-50 ${vendorSel.isSelected(p.partyId) ? "bg-orange-50/50" : ""}`}>
                    <td className="w-9 px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Pilih vendor ${p.name}`}
                        checked={vendorSel.isSelected(p.partyId)}
                        onChange={() => vendorSel.toggle(p.partyId)}
                        className="h-3.5 w-3.5 accent-[#002B8F] cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-bold text-slate-900">{p.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">{p.code} · {p.kind}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-blue-700">
                      {fmtIdr(p.vendorAdvanceBalanceIdr)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-800">
                      {fmtIdr(p.apBalanceIdr)}
                    </td>
                    <td className={`px-3 py-2 text-right font-mono font-extrabold tabular-nums ${p.netVendorSaldoIdr > 0 ? "text-blue-700" : p.netVendorSaldoIdr < 0 ? "text-amber-800" : "text-slate-500"}`}>
                      {fmtIdr(p.netVendorSaldoIdr)}
                    </td>
                    <td className="px-3 py-2 text-center text-[11px] text-slate-500">
                      {p.lastEntryDate || "—"}
                    </td>
                    <td className="w-12 px-2 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => drillToParty(p.partyId)}
                        title={`Lihat Mutasi GL ${p.name}`}
                        aria-label={`Lihat mutasi GL ${p.name}`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-[#002B8F] transition hover:bg-blue-50 cursor-pointer"
                      >
                        <Eye size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
                {vendorBalances.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Belum ada mutasi buku besar untuk Vendor / Supplier.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: REFUNDS */}
      {data && tab === "refunds" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <BatchActionBar
            count={refundSel.count}
            totalFiltered={filteredRefunds.length}
            label="jurnal refund"
            onSelectAll={() => refundSel.toggleAll(filteredRefunds.map((r) => r.journalEntryId))}
            onClear={refundSel.clear}
            onExportCsv={() => {
              const picked = filteredRefunds.filter((r) => refundSel.selectedSet.has(r.journalEntryId));
              downloadCsv(
                `tamima-riwayat-refund-selected-${new Date().toISOString().slice(0, 10)}.csv`,
                ["No. Jurnal", "Tanggal", "Jenis", "Klien", "Booking Ref", "Dr Akun", "Cr Akun", "Curr", "Nominal Tx", "Nilai IDR"],
                picked.map((r) => [r.journalNumber, r.entryDate, r.sourceType, r.partyName, r.bookingRef, r.refundTargetAccountCode, r.bankAccountCode, r.txCurrency, r.txAmount, r.idrAmount])
              );
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase text-slate-600">
                  <th className="w-9 px-2 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua riwayat refund"
                      checked={refundSel.areAllSelected(filteredRefunds.map((r) => r.journalEntryId))}
                      onChange={() => refundSel.toggleAll(filteredRefunds.map((r) => r.journalEntryId))}
                      className="h-3.5 w-3.5 accent-[#FF5A00] cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-2.5">Tanggal / Jurnal</th>
                  <th className="px-3 py-2.5">Jenis</th>
                  <th className="px-3 py-2.5">Klien / Booking</th>
                  <th className="px-3 py-2.5">Akun Dr → Cr</th>
                  <th className="px-3 py-2.5 text-right">Nominal Tx</th>
                  <th className="px-3 py-2.5 text-right">Nilai IDR</th>
                  <th className="px-3 py-2.5 text-right">Selisih Kurs</th>
                </tr>
              </thead>
              <tbody>
                {filteredRefunds.map((r) => (
                  <tr key={r.journalEntryId} className={`border-b border-slate-100 hover:bg-slate-50 ${refundSel.isSelected(r.journalEntryId) ? "bg-orange-50/50" : ""}`}>
                    <td className="w-9 px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Pilih jurnal ${r.journalNumber}`}
                        checked={refundSel.isSelected(r.journalEntryId)}
                        onChange={() => refundSel.toggle(r.journalEntryId)}
                        className="h-3.5 w-3.5 accent-[#002B8F] cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-mono font-bold text-slate-900">{r.journalNumber}</div>
                      <div className="text-[10px] text-slate-500">{r.entryDate} · {r.status}</div>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${r.sourceType === "ADVANCE_REFUND" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                        {r.sourceType === "ADVANCE_REFUND" ? "Refund Deposit" : "Refund Booking"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{r.partyName}</div>
                      <div className="text-[10px] text-slate-500">
                        {r.bookingId && onOpenBooking ? (
                          <button
                            type="button"
                            onClick={() => onOpenBooking(r.bookingId!)}
                            className="font-mono text-[#002B8F] underline cursor-pointer"
                          >
                            {r.bookingRef}
                          </button>
                        ) : (
                          r.bookingRef
                        )}{" "}
                        · {r.description}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-[10.5px] text-slate-700">
                      Dr {r.refundTargetAccountCode} → Cr {r.bankAccountCode}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800">
                      {fmtCur(r.txAmount, r.txCurrency)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-rose-700">
                      {fmtIdr(r.idrAmount)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[10.5px]">
                      {r.fxGainIdr > 0 ? (
                        <span className="text-emerald-700">+{fmtIdr(r.fxGainIdr)}</span>
                      ) : r.fxLossIdr > 0 ? (
                        <span className="text-rose-700">-{fmtIdr(r.fxLossIdr)}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredRefunds.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      Belum ada transaksi refund yang tercatat di General Ledger.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: LEDGER DRILL-DOWN */}
      {data && tab === "ledger" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase text-slate-500">Dari Tanggal</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase text-slate-500">Sampai Tanggal</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
            </label>
            <label className="space-y-1 min-w-[200px]">
              <span className="block text-[10px] font-bold uppercase text-slate-500">Klien / Vendor</span>
              <select
                value={ledgerPartyId}
                onChange={(e) => setLedgerPartyId(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value="">Semua Party</option>
                {data.partyBalances.map((p) => (
                  <option key={p.partyId} value={String(p.partyId)}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 min-w-[200px]">
              <span className="block text-[10px] font-bold uppercase text-slate-500">Akun COA</span>
              <select
                value={ledgerAccountCode}
                onChange={(e) => setLedgerAccountCode(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value="">Semua Akun</option>
                {data.availableAccounts.map((a) => (
                  <option key={a.id} value={a.code}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setFromDate("");
                setToDate("");
                setLedgerPartyId("");
                setLedgerAccountCode("");
              }}
              className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Reset Filter
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase text-slate-600">
                    <th className="px-2.5 py-2">Tanggal / Jurnal</th>
                    <th className="px-2.5 py-2">Akun</th>
                    <th className="px-2.5 py-2">Party / Booking</th>
                    <th className="px-2.5 py-2">Keterangan</th>
                    <th className="px-2.5 py-2 text-right">Debit (IDR)</th>
                    <th className="px-2.5 py-2 text-right">Kredit (IDR)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.ledgerLines.map((ln) => (
                    <tr key={ln.lineId} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{ln.journalNumber}</div>
                        <div className="text-[10px] text-slate-500">{ln.entryDate} · {ln.sourceType}</div>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-mono font-bold text-[#002B8F]">{ln.accountCode}</div>
                        <div className="text-[10px] text-slate-500">{ln.accountName}</div>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-medium text-slate-800">{ln.partyName}</div>
                        <div className="font-mono text-[10px] text-slate-500">{ln.bookingRef}</div>
                      </td>
                      <td className="px-2.5 py-1.5 max-w-[260px] text-slate-600">
                        {ln.description}
                        {ln.txCurrency !== "IDR" && (
                          <div className="font-mono text-[9.5px] text-slate-400">
                            Tx: {ln.txCurrency} {ln.txDebit > 0 ? `Dr ${ln.txDebit}` : `Cr ${ln.txCredit}`} @ {ln.fxRate}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-900">
                        {ln.idrDebit > 0 ? fmtIdr(ln.idrDebit) : "—"}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-900">
                        {ln.idrCredit > 0 ? fmtIdr(ln.idrCredit) : "—"}
                      </td>
                    </tr>
                  ))}
                  {data.ledgerLines.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Tidak ada baris jurnal yang sesuai filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Existing Booking-linked Client Refund Modal */}
      {bookingRefundCtx && (
        <ClientRefundModal
          party={bookingRefundCtx.party}
          booking={bookingRefundCtx.booking}
          bookingPayments={bookingRefundCtx.bookingPayments}
          accounts={bankOptions.map((a) => ({
            id: a.id,
            code: a.code,
            name: a.name,
            type: a.type,
            currency: a.currency,
          }))}
          initialOriginalPaymentId={bookingRefundCtx.initialOriginalPaymentId}
          onClose={() => setBookingRefundCtx(null)}
          onSaved={async (msg) => {
            setBookingRefundCtx(null);
            onToast?.(msg);
            await loadData();
            onRefreshWorkspace?.();
          }}
        />
      )}

      {/* Advance Deposit (2200) Refund Modal */}
      {advModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmitAdvanceRefund}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0A1628] px-4 py-3 text-white">
              <div className="flex items-center gap-2 text-sm font-bold">
                <ArrowUpRight size={16} className="text-[#FF5A00]" />
                <span>Refund Saldo Deposit Klien (COA 2200)</span>
              </div>
              <button
                type="button"
                onClick={() => setAdvModalOpen(false)}
                className="rounded p-1 hover:bg-white/10 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 p-4 text-xs">
              {advError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-semibold">
                  {advError}
                </div>
              )}
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">Klien / Agen</span>
                <select
                  required
                  value={advPartyId}
                  onChange={(e) => setAdvPartyId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="">-- Pilih Klien dengan Saldo Deposit --</option>
                  {(data?.partyBalances || [])
                    .filter((p) => p.customerAdvanceBalanceIdr > 0.05)
                    .map((p) => (
                      <option key={p.partyId} value={String(p.partyId)}>
                        {p.name} — Tersedia {fmtIdr(p.customerAdvanceBalanceIdr)}
                      </option>
                    ))}
                </select>
                {selectedAdvParty && (
                  <div className="text-[11px] font-semibold text-emerald-700">
                    Saldo Ledger 2200 Tersedia: {fmtIdr(selectedAdvParty.customerAdvanceBalanceIdr)}
                  </div>
                )}
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Akun Kas / Bank Sumber</span>
                  <select
                    required
                    value={advBankAccountId}
                    onChange={(e) => setAdvBankAccountId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    {bankOptions.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.code} — {b.name} ({b.currency})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Tanggal Refund</span>
                  <input
                    required
                    type="date"
                    value={advDate}
                    onChange={(e) => setAdvDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Mata Uang</span>
                  <select
                    value={advCurrency}
                    onChange={(e) => {
                      const c = e.target.value as "IDR" | "SAR" | "USD";
                      setAdvCurrency(c);
                      setAdvRate(c === "IDR" ? "1" : String(getDefaultManualRate(c)));
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="IDR">IDR</option>
                    <option value="SAR">SAR</option>
                    <option value="USD">USD</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Nominal ({advCurrency})</span>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={advAmount}
                    onChange={(e) => setAdvAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono font-bold"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Kurs ke IDR</span>
                  <input
                    required
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    disabled={advCurrency === "IDR"}
                    value={advCurrency === "IDR" ? "1" : advRate}
                    onChange={(e) => setAdvRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono disabled:bg-slate-100"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-bold text-slate-700">Metode Pembayaran</span>
                <input
                  type="text"
                  value={advMethod}
                  onChange={(e) => setAdvMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-bold text-slate-700">Alasan / Referensi Audit (Wajib)</span>
                <textarea
                  required
                  rows={2}
                  value={advNotes}
                  onChange={(e) => setAdvNotes(e.target.value)}
                  placeholder="cth: Pengembalian sisa deposit grup Ramadhan sesuai konfirmasi surat/WA..."
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </label>

              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] text-blue-900">
                Jurnal GL otomatis: <strong>Dr 2200 Customer Advance / Cr Kas-Bank</strong> · Setara{" "}
                <strong className="font-mono">
                  {fmtIdr((Number(advAmount) || 0) * (advCurrency === "IDR" ? 1 : Number(advRate) || 0))}
                </strong>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={() => setAdvModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={advSaving}
                className="rounded-lg bg-[#002B8F] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#001F6B] disabled:opacity-50 cursor-pointer"
              >
                {advSaving ? "Memposting..." : "Posting Refund ke Ledger"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
