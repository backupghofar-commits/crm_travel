"use client";

import { apiFetch } from "@/lib/api-auth";
import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Unlock,
  X,
} from "lucide-react";
import { FloatingPrintPreviewModal } from "@/components/print-preview-modal";
import { AccountingStatementsPanel } from "@/components/accounting-statements-panel";
import { buildGenericPreviewWhatsAppContext } from "@/lib/whatsapp-draft";

type HubTab = "reports" | "statements" | "journals" | "bank-recon" | "fx-periods";

type ReportTypeKey =
  | "client-payment"
  | "vendor-settlement"
  | "admin-fee"
  | "general-ledger"
  | "trial-balance"
  | "accounts-receivable"
  | "accounts-payable"
  | "fx-gain-loss"
  | "bank-reconciliation"
  | "booking-profitability";

const REPORT_MENU: Array<{ key: ReportTypeKey; num: string; label: string }> = [
  { key: "client-payment", num: "01", label: "Client Payment" },
  { key: "vendor-settlement", num: "02", label: "Vendor Settlement" },
  { key: "admin-fee", num: "03", label: "Admin Fee" },
  { key: "general-ledger", num: "04", label: "General Ledger" },
  { key: "trial-balance", num: "05", label: "Trial Balance" },
  { key: "accounts-receivable", num: "06", label: "Accounts Receivable" },
  { key: "accounts-payable", num: "07", label: "Accounts Payable" },
  { key: "fx-gain-loss", num: "08", label: "FX Gain / Loss" },
  { key: "bank-reconciliation", num: "09", label: "Bank Reconciliation" },
  { key: "booking-profitability", num: "10", label: "Booking Profitability" },
];

interface ReportColumn {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  format?: "text" | "date" | "currency" | "idr" | "rate" | "percent" | "number";
  currencyKey?: string;
}

interface ReportPayload {
  reportType: ReportTypeKey;
  title: string;
  subtitle: string;
  generatedAt: string;
  functionalCurrency: "IDR";
  kpis: Array<{ label: string; value: string; sublabel?: string }>;
  columns: ReportColumn[];
  rows: Array<Record<string, unknown>>;
  totals: Record<string, unknown>;
  integrityCheck: {
    balanced: boolean;
    totalDebitIdr?: string;
    totalCreditIdr?: string;
    note: string;
  };
}

interface JournalLineView {
  id: number;
  lineNo: number;
  accountId: number;
  accountCode: string;
  accountName: string;
  accountType: string;
  bookingReference: string;
  partyName: string;
  txCurrency: string;
  txDebit: string;
  txCredit: string;
  fxRate: string;
  idrDebit: string;
  idrCredit: string;
}

interface JournalEntryView {
  id: number;
  journalNumber: string;
  entryDate: string;
  sourceType: string;
  sourceId: number | null;
  description: string;
  status: string;
  reversesJournalId: number | null;
  totalIdrDebit: string;
  totalIdrCredit: string;
  balanced: boolean;
  lines: JournalLineView[];
}

interface OverviewPayload {
  coa: Array<{
    id: number;
    code: string;
    name: string;
    type: string;
    currency: string;
    glDebitIdr: string;
    glCreditIdr: string;
    closingBalanceIdr: string;
  }>;
  journals: JournalEntryView[];
  fiscalPeriods: Array<{
    id: number;
    periodCode: string;
    startDate: string;
    endDate: string;
    status: string;
    closedByUid: string | null;
  }>;
  fxRates: Array<{
    id: number;
    baseCurrency: string;
    quoteCurrency: string;
    rateType: string;
    rate: string;
    effectiveDate: string;
    source: string;
  }>;
  fxRevaluations: Array<{
    id: number;
    revaluationDate: string;
    usdClosingRate: string;
    sarClosingRate: string;
    totalGainLossIdr: string;
    journalEntryId: number;
    autoReversalJournalId: number | null;
  }>;
  auditLogs: Array<{
    id: number;
    entityType: string;
    entityId: number | null;
    action: string;
    actorUid: string | null;
    reason: string | null;
    createdAt: string;
  }>;
  integrity: {
    totalJournals: number;
    draftJournals?: number;
    approvedJournals?: number;
    balancedJournals: number;
    unbalancedCount: number;
    allBalanced: boolean;
    globalDebitIdr: string;
    globalCreditIdr: string;
    realizedFxNetIdr: string;
    unrealizedFxNetIdr: string;
  };
}

interface BankReconData {
  bankAccounts: Array<{ id: number; code: string; name: string; currency: string }>;
  statements: Array<{
    id: number;
    accountId: number;
    accountCode: string;
    accountName: string;
    currency: string;
    statementMonth: string;
    openingBalance: string;
    closingBalance: string;
    status: string;
    lines: Array<{
      id: number;
      lineNo: number;
      txDate: string;
      reference: string | null;
      description: string;
      debit: string;
      credit: string;
      matchStatus: string;
      matchedPaymentId: number | null;
      matchedJournalLineId: number | null;
      feeLedgerId: number | null;
    }>;
    summary: {
      lineCount: number;
      matchedCount: number;
      unmatchedCount: number;
      computedEndingBalance: string;
      declaredClosingBalance: string;
      bookBalanceNative: string;
      bookBalanceIdr: string;
      bookVsStmtVariance: string;
    };
  }>;
  candidateBookLines: Array<{
    journalLineId: number;
    accountId: number;
    txCurrency: string;
    txDebit: string;
    txCredit: string;
    idrDebit: string;
    idrCredit: string;
    reconciliationLineId: number | null;
    entryDate: string;
    journalNumber: string;
    description: string;
    status: string;
  }>;
}

interface FxRevalPreview {
  revaluationDate: string;
  ratesUsed: { USD: string; SAR: string };
  positions: Array<{
    positionId: string;
    positionType: string;
    accountCode: string;
    currency: string;
    nativeBalance: string;
    bookValuationIdr: string;
    closingRateToIdr: string;
    revaluedIdr: string;
    unrealizedGainLossIdr: string;
    effectType: "GAIN" | "LOSS" | "NONE";
  }>;
  netUnrealizedGainLossIdr: string;
}

function fmtIdr(val: unknown): string {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return "IDR 0";
  return `IDR ${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtNum(val: unknown, currency = "USD"): string {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return "0";
  const dec = currency === "IDR" ? 0 : 2;
  return `${currency} ${num.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: 2 })}`;
}

function fmtCell(val: unknown, col: ReportColumn, row: Record<string, unknown>): string {
  if (col.format === "idr") return fmtIdr(val);
  if (col.format === "currency") {
    const ccy = String((col.currencyKey ? row[col.currencyKey] : "IDR") || "IDR");
    return fmtNum(val, ccy);
  }
  if (col.format === "rate") {
    const num = Number(val ?? 1);
    return Number.isFinite(num) ? num.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 }) : "1.0000";
  }
  if (col.format === "percent") {
    return `${Number(val ?? 0).toFixed(2)}%`;
  }
  if (col.format === "number") {
    return Number(val ?? 0).toLocaleString("en-US");
  }
  return String(val ?? "-");
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function AccountingHub({
  userUid,
  userEmail,
  companyName,
  onToast,
  onRefreshWorkspace,
  onNavigate,
}: {
  userUid?: string | null;
  userEmail?: string | null;
  companyName?: string;
  onToast?: (msg: string) => void;
  onRefreshWorkspace?: () => Promise<void> | void;
  onNavigate?: (path: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<HubTab>("reports");
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // 10 Reports state
  const [selectedReport, setSelectedReport] = useState<ReportTypeKey>("trial-balance");
  const [reportData, setReportData] = useState<ReportPayload | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportCurrency, setReportCurrency] = useState("");
  const [showPrintModal, setShowPrintModal] = useState(false);

  // Journals filter + modals
  const [jrnSearch, setJrnSearch] = useState("");
  const [jrnSourceFilter, setJrnSourceFilter] = useState("");
  const [jrnStatusFilter, setJrnStatusFilter] = useState("");
  const [expandedJournals, setExpandedJournals] = useState<Record<number, boolean>>({});
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualDate, setManualDate] = useState(todayIso());
  const [manualDesc, setManualDesc] = useState("");
  const [manualLines, setManualLines] = useState<
    Array<{ accountCode: string; txCurrency: "IDR" | "USD" | "SAR"; fxRate: string; txDebit: string; txCredit: string }>
  >([
    { accountCode: "1200", txCurrency: "IDR", fxRate: "1", txDebit: "1000000", txCredit: "0" },
    { accountCode: "4100", txCurrency: "IDR", fxRate: "1", txDebit: "0", txCredit: "1000000" },
  ]);
  const [savingManual, setSavingManual] = useState(false);

  const [reverseTarget, setReverseTarget] = useState<JournalEntryView | null>(null);
  const [reverseDate, setReverseDate] = useState(todayIso());
  const [reverseReason, setReverseReason] = useState("");
  const [savingReverse, setSavingReverse] = useState(false);

  // Bank Reconciliation state
  const [bankData, setBankData] = useState<BankReconData | null>(null);
  const [selectedStatementId, setSelectedStatementId] = useState<number | null>(null);
  const [showUploadStmtModal, setShowUploadStmtModal] = useState(false);
  const [stmtAccountId, setStmtAccountId] = useState<number>(0);
  const [stmtMonth, setStmtMonth] = useState(todayIso().slice(0, 7));
  const [stmtOpenBal, setStmtOpenBal] = useState("0");
  const [stmtCloseBal, setStmtCloseBal] = useState("");
  const [stmtCsvText, setStmtCsvText] = useState("");
  const [savingStmt, setSavingStmt] = useState(false);
  const [matchPickerByLine, setMatchPickerByLine] = useState<Record<number, string>>({});

  // FX Revaluation & Fiscal Periods state
  const [fxRateCcy, setFxRateCcy] = useState<"USD" | "SAR">("USD");
  const [fxRateVal, setFxRateVal] = useState("16200");
  const [fxRateDate, setFxRateDate] = useState(todayIso());
  const [revalDate, setRevalDate] = useState(todayIso());
  const [revalUsdRate, setRevalUsdRate] = useState("16250");
  const [revalSarRate, setRevalSarRate] = useState("4330");
  const [revalAutoReverse, setRevalAutoReverse] = useState(true);
  const [revalPreview, setRevalPreview] = useState<FxRevalPreview | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await apiFetch("/api/accounting/overview");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat overview GL");
      setOverview(json);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal memuat data akuntansi");
    } finally {
      setLoadingOverview(false);
    }
  }, [onToast]);

  const loadReport = useCallback(async () => {
    setLoadingReport(true);
    try {
      const qs = new URLSearchParams();
      if (reportFrom) qs.set("from", reportFrom);
      if (reportTo) qs.set("to", reportTo);
      if (reportCurrency) qs.set("currency", reportCurrency);
      const qStr = qs.toString();
      const res = await apiFetch(`/api/accounting/reports/${selectedReport}${qStr ? `?${qStr}` : ""}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat laporan keuangan");
      setReportData(json);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal menyusun laporan");
    } finally {
      setLoadingReport(false);
    }
  }, [selectedReport, reportFrom, reportTo, reportCurrency, onToast]);

  const loadBankRecon = useCallback(async () => {
    try {
      const res = await apiFetch("/api/accounting/bank-reconciliations");
      const json = (await res.json()) as BankReconData;
      if (!res.ok) throw new Error((json as unknown as { error?: string }).error || "Gagal memuat rekonsiliasi bank");
      setBankData(json);
      if (!stmtAccountId && json.bankAccounts?.length) {
        setStmtAccountId(json.bankAccounts[0].id);
      }
      if (json.statements?.length && (!selectedStatementId || !json.statements.some((s) => s.id === selectedStatementId))) {
        setSelectedStatementId(json.statements[0].id);
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal memuat data bank");
    }
  }, [stmtAccountId, selectedStatementId, onToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab === "reports") {
      loadReport();
    } else if (activeTab === "bank-recon") {
      loadBankRecon();
    }
  }, [activeTab, loadReport, loadBankRecon]);

  const filteredJournals = useMemo(() => {
    if (!overview) return [];
    const q = jrnSearch.trim().toLowerCase();
    return overview.journals.filter((j) => {
      if (jrnSourceFilter && j.sourceType !== jrnSourceFilter) return false;
      if (jrnStatusFilter && j.status !== jrnStatusFilter) return false;
      if (!q) return true;
      return (
        j.journalNumber.toLowerCase().includes(q) ||
        j.description.toLowerCase().includes(q) ||
        j.lines.some((l) => `${l.accountCode} ${l.accountName} ${l.bookingReference}`.toLowerCase().includes(q))
      );
    });
  }, [overview, jrnSearch, jrnSourceFilter, jrnStatusFilter]);

  const manualTotals = useMemo(() => {
    let d = 0;
    let c = 0;
    for (const ln of manualLines) {
      const rate = ln.txCurrency === "IDR" ? 1 : Number(ln.fxRate) || 0;
      d += Math.round((Number(ln.txDebit) || 0) * rate * 100) / 100;
      c += Math.round((Number(ln.txCredit) || 0) * rate * 100) / 100;
    }
    return { debitIdr: d, creditIdr: c, balanced: d > 0 && Math.abs(d - c) < 0.01 };
  }, [manualLines]);

  const refreshAll = async () => {
    await Promise.all([loadOverview(), loadReport(), loadBankRecon(), onRefreshWorkspace?.()]);
  };

  async function handlePostManualJournal(e: FormEvent) {
    e.preventDefault();
    setSavingManual(true);
    try {
      const res = await apiFetch("/api/accounting/journals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryDate: manualDate,
          description: manualDesc,
          lines: manualLines,
          actorUid: userUid,
          actorEmail: userEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memposting jurnal manual");
      onToast?.(`Jurnal ${json.journalEntry?.journalNumber || ""} berhasil diposting (Debit = Credit).`);
      setShowManualModal(false);
      setManualDesc("");
      await refreshAll();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal memposting jurnal");
    } finally {
      setSavingManual(false);
    }
  }

  async function handleSaveDraftJournal() {
    if (!manualDesc.trim() || !manualTotals.balanced) return;
    setSavingManual(true);
    try {
      const res = await apiFetch("/api/accounting/journals/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryDate: manualDate,
          description: manualDesc,
          lines: manualLines,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan draft jurnal");
      onToast?.(`Draft jurnal ${json.journalEntry?.journalNumber || ""} disimpan.`);
      setShowManualModal(false);
      setManualDesc("");
      await refreshAll();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal menyimpan draft jurnal");
    } finally {
      setSavingManual(false);
    }
  }

  async function handleJournalTransition(journalId: number, action: "approve" | "post" | "discard", journalNumber: string) {
    setBusyAction(true);
    try {
      const url = action === "discard" ? `/api/accounting/journals/${journalId}` : `/api/accounting/journals/${journalId}/${action}`;
      const res = await apiFetch(url, { method: action === "discard" ? "DELETE" : "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Gagal ${action} jurnal`);
      const label = action === "approve" ? "disetujui" : action === "post" ? "diposting ke GL" : "dihapus (draft)";
      onToast?.(`Jurnal ${journalNumber} berhasil ${label}.`);
      await refreshAll();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : `Gagal memproses jurnal`);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleReverseJournal(e: FormEvent) {
    e.preventDefault();
    if (!reverseTarget) return;
    setSavingReverse(true);
    try {
      const res = await apiFetch(`/api/accounting/journals/${reverseTarget.id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reversalDate: reverseDate,
          reason: reverseReason,
          actorUid: userUid,
          actorEmail: userEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal reversal jurnal");
      onToast?.(`Jurnal ${reverseTarget.journalNumber} di-reverse melalui ${json.reversalJournal?.journalNumber}.`);
      setReverseTarget(null);
      setReverseReason("");
      await refreshAll();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal reversal jurnal");
    } finally {
      setSavingReverse(false);
    }
  }

  async function handleUploadStatement(e: FormEvent) {
    e.preventDefault();
    setSavingStmt(true);
    try {
      const res = await apiFetch("/api/accounting/bank-reconciliations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: stmtAccountId,
          statementMonth: stmtMonth,
          openingBalance: stmtOpenBal,
          closingBalance: stmtCloseBal || undefined,
          csvText: stmtCsvText,
          actorUid: userUid,
          actorEmail: userEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal upload statement");
      onToast?.(`Rekening koran ${stmtMonth} berhasil diunggah (${json.lines?.length || 0} baris).`);
      setShowUploadStmtModal(false);
      setStmtCsvText("");
      await loadBankRecon();
      if (json.statement?.id) setSelectedStatementId(json.statement.id);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal upload statement");
    } finally {
      setSavingStmt(false);
    }
  }

  async function handleAutoMatch(stmtId: number) {
    setBusyAction(true);
    try {
      const res = await apiFetch(`/api/accounting/bank-reconciliations/${stmtId}/auto-match`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actorUid: userUid }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Auto-match gagal");
      onToast?.(`Auto-match selesai: ${json.matchedCount} baris cocok.`);
      await loadBankRecon();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Auto-match gagal");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleManualMatch(stmtId: number, lineId: number) {
    const journalLineId = Number(matchPickerByLine[lineId] || 0);
    if (!journalLineId) {
      onToast?.("Pilih baris mutasi GL yang akan dipasangkan.");
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiFetch(`/api/accounting/bank-reconciliations/${stmtId}/match`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineId, journalLineId, actorUid: userUid }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal match baris");
      onToast?.("Baris mutasi bank berhasil dicocokkan.");
      await loadBankRecon();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal match");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBookBankFee(stmtId: number, lineId: number) {
    setBusyAction(true);
    try {
      const res = await apiFetch(`/api/accounting/bank-reconciliations/${stmtId}/book-fee`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineId,
          feeAccountCode: "5910",
          fxRateToIdr: Number(revalUsdRate) || 16250,
          actorUid: userUid,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal membukukan biaya bank");
      onToast?.(`Biaya bank dicatat ke Jurnal ${json.journalEntry?.journalNumber} & Fee Ledger ${json.feeEntry?.feeNumber}.`);
      await refreshAll();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal membukukan biaya bank");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleFinalizeStmt(stmtId: number) {
    setBusyAction(true);
    try {
      const res = await apiFetch(`/api/accounting/bank-reconciliations/${stmtId}/finalize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actorUid: userUid }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Finalisasi ditolak");
      onToast?.("Rekonsiliasi bank selesai & status RECONCILED.");
      await refreshAll();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Finalisasi gagal");
    } finally {
      setBusyAction(false);
    }
  }

  async function handlePreviewFxReval() {
    setBusyAction(true);
    try {
      const qs = new URLSearchParams({
        asOfDate: revalDate,
        usdClosingRate: revalUsdRate,
        sarClosingRate: revalSarRate,
      });
      const res = await apiFetch(`/api/accounting/fx-revaluation/preview?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Preview gagal");
      setRevalPreview(json);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal menghitung preview");
    } finally {
      setBusyAction(false);
    }
  }

  async function handlePostFxReval() {
    setBusyAction(true);
    try {
      const res = await apiFetch("/api/accounting/fx-revaluation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revaluationDate: revalDate,
          usdClosingRate: Number(revalUsdRate),
          sarClosingRate: Number(revalSarRate),
          autoReverseNextMonth: revalAutoReverse,
          actorUid: userUid,
          actorEmail: userEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Revaluasi gagal");
      onToast?.(
        json.journalEntry
          ? `Revaluasi FX belum terealisasi diposting: ${json.journalEntry.journalNumber}.`
          : json.message || "Tidak ada selisih revaluasi."
      );
      setRevalPreview(null);
      await refreshAll();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal memposting revaluasi FX");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveFxRate(e: FormEvent) {
    e.preventDefault();
    setBusyAction(true);
    try {
      const res = await apiFetch("/api/accounting/fx-rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseCurrency: fxRateCcy,
          rateType: "CLOSING",
          rate: Number(fxRateVal),
          effectiveDate: fxRateDate,
          actorUid: userUid,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan kurs");
      onToast?.(`Kurs penutup ${fxRateCcy}/IDR = ${fxRateVal} tersimpan.`);
      await loadOverview();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal menyimpan kurs");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleTogglePeriod(periodCode: string, currentStatus: string) {
    setBusyAction(true);
    try {
      const isClosed = currentStatus === "CLOSED" || currentStatus === "LOCKED";
      const res = await apiFetch(`/api/accounting/periods/${periodCode}/${isClosed ? "reopen" : "close"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actorUid: userUid,
          actorEmail: userEmail,
          reason: isClosed ? "Reopen period from Accounting Control" : "Period close verified",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal mengubah status periode");
      onToast?.(`Periode ${periodCode} sekarang ${json.period?.status}.`);
      await loadOverview();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : "Gagal mengubah status periode");
    } finally {
      setBusyAction(false);
    }
  }

  const activeStmt = bankData?.statements.find((s) => s.id === selectedStatementId) || bankData?.statements[0] || null;
  const exportUrl = useMemo(() => {
    const qs = new URLSearchParams();
    if (reportFrom) qs.set("from", reportFrom);
    if (reportTo) qs.set("to", reportTo);
    if (reportCurrency) qs.set("currency", reportCurrency);
    const s = qs.toString();
    return `/api/accounting/reports/${selectedReport}/export.xlsx${s ? `?${s}` : ""}`;
  }, [selectedReport, reportFrom, reportTo, reportCurrency]);

  return (
    <div className="space-y-4">
      {/* Top GL Integrity Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="panel" style={{ padding: "14px 16px" }}>
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            Integritas Double-Entry GL
          </div>
          <div style={{ fontSize: "18px", fontWeight: 800, color: overview?.integrity.allBalanced ? "#047857" : "#b91c1c", marginTop: "4px", fontVariantNumeric: "tabular-nums" }}>
            {overview ? `${overview.integrity.balancedJournals} / ${overview.integrity.totalJournals} Jurnal` : "Memuat…"}
          </div>
          <div style={{ fontSize: "11px", color: "#475569", marginTop: "2px" }}>
            {overview?.integrity.allBalanced ? "100% Debit = Credit (IDR)" : "Perlu pemeriksaan saldo"}
            {overview && ((overview.integrity.draftJournals || 0) > 0 || (overview.integrity.approvedJournals || 0) > 0)
              ? ` · ${overview.integrity.draftJournals || 0} draft, ${overview.integrity.approvedJournals || 0} approved`
              : ""}
          </div>
        </div>

        <div className="panel" style={{ padding: "14px 16px" }}>
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            Total Mutasi GL (IDR)
          </div>
          <div style={{ fontSize: "18px", fontWeight: 800, color: "#0f172a", marginTop: "4px", fontVariantNumeric: "tabular-nums" }}>
            {overview ? fmtIdr(overview.integrity.globalDebitIdr) : "IDR 0"}
          </div>
          <div style={{ fontSize: "11px", color: "#475569", marginTop: "2px", fontVariantNumeric: "tabular-nums" }}>
            Credit: {overview ? fmtIdr(overview.integrity.globalCreditIdr) : "IDR 0"}
          </div>
        </div>

        <div className="panel" style={{ padding: "14px 16px" }}>
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            Realized FX Net (7110/7120)
          </div>
          <div style={{ fontSize: "18px", fontWeight: 800, color: "#002B8F", marginTop: "4px", fontVariantNumeric: "tabular-nums" }}>
            {overview ? fmtIdr(overview.integrity.realizedFxNetIdr) : "IDR 0"}
          </div>
          <div style={{ fontSize: "11px", color: "#475569", marginTop: "2px" }}>
            Terealisasi saat settlement pembayaran
          </div>
        </div>

        <div className="panel" style={{ padding: "14px 16px" }}>
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            Unrealized FX Net (7210/7220)
          </div>
          <div style={{ fontSize: "18px", fontWeight: 800, color: "#0f172a", marginTop: "4px", fontVariantNumeric: "tabular-nums" }}>
            {overview ? fmtIdr(overview.integrity.unrealizedFxNetIdr) : "IDR 0"}
          </div>
          <div style={{ fontSize: "11px", color: "#475569", marginTop: "2px" }}>
            Terpisah untuk revaluasi akhir periode
          </div>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="panel" style={{ padding: "10px 14px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
        <div className="segmented" style={{ margin: 0 }}>
          <button type="button" className={activeTab === "reports" ? "selected" : ""} onClick={() => setActiveTab("reports")}>
            10 Laporan Keuangan
          </button>
          <button type="button" className={activeTab === "statements" ? "selected" : ""} onClick={() => setActiveTab("statements")}>
            Statements &amp; Recon
          </button>
          <button type="button" className={activeTab === "journals" ? "selected" : ""} onClick={() => setActiveTab("journals")}>
            Jurnal &amp; General Ledger
          </button>
          <button type="button" className={activeTab === "bank-recon" ? "selected" : ""} onClick={() => setActiveTab("bank-recon")}>
            Bank Reconciliation
          </button>
          <button type="button" className={activeTab === "fx-periods" ? "selected" : ""} onClick={() => setActiveTab("fx-periods")}>
            FX Revaluasi &amp; Periode
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button type="button" className="btn btn-outline" onClick={refreshAll} disabled={loadingOverview || loadingReport}>
            <RefreshCw size={14} /> Refresh Data
          </button>
        </div>
      </div>

      {/* ====================================================================
          TAB 1: 10 FINANCIAL REPORTS
          ==================================================================== */}
      {activeTab === "statements" && (
        <AccountingStatementsPanel />
      )}

      {activeTab === "reports" && (
        <div className="panel" style={{ padding: "16px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))", gap: "8px", marginBottom: "16px" }}>
            {REPORT_MENU.map((item) => {
              const active = selectedReport === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSelectedReport(item.key)}
                  style={{
                    textAlign: "left",
                    padding: "9px 11px",
                    borderRadius: "6px",
                    border: active ? "1px solid #002B8F" : "1px solid #e2e8f0",
                    background: active ? "#002B8F" : "#ffffff",
                    color: active ? "#ffffff" : "#1e293b",
                    fontSize: "12px",
                    fontWeight: active ? 700 : 600,
                    cursor: "pointer",
                  }}
                >
                  <span style={{ opacity: active ? 0.85 : 0.55, marginRight: "6px", fontFamily: "monospace" }}>{item.num}</span>
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Filter & Export Controls */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: "10px", paddingBottom: "14px", borderBottom: "1px solid #e2e8f0" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#64748b", marginBottom: "3px" }}>DARI TANGGAL</label>
                <input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} style={{ height: "32px", fontSize: "12px" }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#64748b", marginBottom: "3px" }}>SAMPAI TANGGAL</label>
                <input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} style={{ height: "32px", fontSize: "12px" }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#64748b", marginBottom: "3px" }}>MATA UANG ASLI</label>
                <select value={reportCurrency} onChange={(e) => setReportCurrency(e.target.value)} style={{ height: "32px", fontSize: "12px" }}>
                  <option value="">Semua (Konsolidasi IDR)</option>
                  <option value="IDR">IDR</option>
                  <option value="SAR">SAR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              {(reportFrom || reportTo || reportCurrency) && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ height: "32px" }}
                  onClick={() => {
                    setReportFrom("");
                    setReportTo("");
                    setReportCurrency("");
                  }}
                >
                  Reset
                </button>
              )}
            </div>

            <div style={{ display: "flex", gap: "8px" }}>
              <a href={exportUrl} className="btn btn-outline" style={{ height: "32px", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <FileSpreadsheet size={14} /> Export XLSX
              </a>
              <button
                type="button"
                className="btn btn-primary"
                style={{ height: "32px", display: "inline-flex", alignItems: "center", gap: "6px" }}
                onClick={() => setShowPrintModal(true)}
                disabled={!reportData}
              >
                <Printer size={14} /> Print / PDF
              </button>
            </div>
          </div>

          {loadingReport || !reportData ? (
            <div style={{ padding: "28px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
              Menyusun laporan {selectedReport}…
            </div>
          ) : (
            <div className="space-y-4 mt-4">
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 800, color: "#0f172a" }}>{reportData.title}</h2>
                  <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>{reportData.subtitle}</p>
                </div>
                <div style={{ fontSize: "11px", fontWeight: 700, padding: "4px 10px", borderRadius: "4px", border: reportData.integrityCheck.balanced ? "1px solid #a7f3d0" : "1px solid #fecaca", background: reportData.integrityCheck.balanced ? "#ecfdf5" : "#fef2f2", color: reportData.integrityCheck.balanced ? "#065f46" : "#991b1b" }}>
                  {reportData.integrityCheck.note}
                </div>
              </div>

              {/* Report KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {reportData.kpis.map((k) => (
                  <div key={k.label} className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5">
                    <div className="text-[10.5px] font-bold text-slate-500">{k.label}</div>
                    <div className="mt-1 text-[15px] font-extrabold text-slate-900 font-mono tabular-nums whitespace-nowrap overflow-hidden text-ellipsis">
                      {/^-?\d+(\.\d+)?$/.test(k.value) && k.label.includes("IDR") ? fmtIdr(k.value) : k.value}
                    </div>
                    {k.sublabel && <div className="mt-0.5 text-[10.5px] text-slate-500">{k.sublabel}</div>}
                  </div>
                ))}
              </div>

              {/* Report Table */}
              <div className="table-wrap" style={{ margin: 0 }}>
                <table>
                  <thead>
                    <tr>
                      {reportData.columns.map((c) => (
                        <th key={c.key} style={{ textAlign: c.align || "left", whiteSpace: "nowrap" }}>
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={reportData.columns.length} style={{ textAlign: "center", padding: "24px", color: "#64748b" }}>
                          Belum ada data transaksi untuk filter laporan ini.
                        </td>
                      </tr>
                    ) : (
                      reportData.rows.map((row, idx) => (
                        <tr key={idx}>
                          {reportData.columns.map((col) => (
                            <td
                              key={col.key}
                              style={{
                                textAlign: col.align || "left",
                                fontVariantNumeric: "tabular-nums",
                                whiteSpace: col.format === "text" ? "normal" : "nowrap",
                                fontWeight: col.key === "journalNumber" || col.key === "code" ? 600 : 400,
                              }}
                            >
                              {col.key === "journalNumber" && row[col.key] ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const num = String(row[col.key]);
                                    setJrnSearch(num);
                                    setJrnSourceFilter("");
                                    setJrnStatusFilter("");
                                    setActiveTab("journals");
                                    const matched = (overview?.journals || []).find((j) => j.journalNumber === num);
                                    if (matched) setExpandedJournals((prev) => ({ ...prev, [matched.id]: true }));
                                  }}
                                  className="font-mono font-bold text-[#002B8F] hover:text-[#eb6c16] hover:underline"
                                  title="Open journal entry details"
                                >
                                  {fmtCell(row[col.key], col, row)}
                                </button>
                              ) : (
                                fmtCell(row[col.key], col, row)
                              )}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {reportData.rows.length > 0 && Object.keys(reportData.totals || {}).length > 0 && (
                    <tfoot>
                      <tr style={{ background: "#f8fafc", fontWeight: 800 }}>
                        {reportData.columns.map((col, i) => (
                          <td key={col.key} style={{ textAlign: col.align || "left", fontVariantNumeric: "tabular-nums" }}>
                            {i === 0
                              ? "TOTAL (IDR CONSOLIDATED)"
                              : col.key in reportData.totals
                                ? fmtIdr(reportData.totals[col.key])
                                : ""}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 2: JOURNAL ENTRIES & GENERAL LEDGER
          ==================================================================== */}
      {activeTab === "journals" && (
        <div className="panel" style={{ padding: "16px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "14px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
              <div className="relative min-w-[200px] flex-1 max-w-[300px]">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari no. jurnal, akun, booking…"
                  value={jrnSearch}
                  onChange={(e) => setJrnSearch(e.target.value)}
                  className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white pl-8 pr-3 text-xs"
                />
              </div>
              <select value={jrnSourceFilter} onChange={(e) => setJrnSourceFilter(e.target.value)} style={{ height: "32px", fontSize: "12px" }}>
                <option value="">Semua Sumber Jurnal</option>
                <option value="BOOKING_AR">BOOKING_AR</option>
                <option value="BOOKING_AP">BOOKING_AP</option>
                <option value="PAYMENT_IN">PAYMENT_IN</option>
                <option value="PAYMENT_OUT">PAYMENT_OUT</option>
                <option value="REMITTANCE_CLEAR">REMITTANCE_CLEAR</option>
                <option value="FEE_CLIENT_AUTH">FEE_CLIENT_AUTH</option>
                <option value="BANK_RECON_FEE">BANK_RECON_FEE</option>
                <option value="FX_REVALUATION">FX_REVALUATION</option>
                <option value="MANUAL_ADJUSTMENT">MANUAL_ADJUSTMENT</option>
                <option value="JOURNAL_REVERSAL">JOURNAL_REVERSAL</option>
                <option value="PAYMENT_REVERSAL">PAYMENT_REVERSAL</option>
              </select>
              <select value={jrnStatusFilter} onChange={(e) => setJrnStatusFilter(e.target.value)} style={{ height: "32px", fontSize: "12px" }}>
                <option value="">Semua Status</option>
                <option value="DRAFT">DRAFT</option>
                <option value="APPROVED">APPROVED</option>
                <option value="POSTED">POSTED</option>
                <option value="REVERSED">REVERSED</option>
              </select>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "11px", color: "#475569" }}>
                Jurnal bersifat permanen (koreksi hanya via Reversal)
              </span>
              <button type="button" className="btn btn-primary" onClick={() => setShowManualModal(true)}>
                <Plus size={14} /> Posting Jurnal Manual
              </button>
            </div>
          </div>

          <div className="table-wrap" style={{ margin: 0 }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: "32px" }}></th>
                  <th>Tanggal</th>
                  <th>No. Jurnal</th>
                  <th>Sumber</th>
                  <th>Deskripsi</th>
                  <th style={{ textAlign: "right" }}>Debit (IDR)</th>
                  <th style={{ textAlign: "right" }}>Credit (IDR)</th>
                  <th style={{ textAlign: "center" }}>Status &amp; Balance</th>
                  <th style={{ textAlign: "right" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredJournals.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: "center", padding: "24px", color: "#64748b" }}>
                      Belum ada jurnal tercatat.
                    </td>
                  </tr>
                ) : (
                  filteredJournals.map((j) => {
                    const isOpen = Boolean(expandedJournals[j.id]);
                    return (
                      <Fragment key={j.id}>
                        <tr>
                          <td>
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => setExpandedJournals((prev) => ({ ...prev, [j.id]: !prev[j.id] }))}
                              aria-label="Toggle lines"
                            >
                              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>{j.entryDate}</td>
                          <td style={{ fontFamily: "monospace", fontWeight: 700, color: "#002B8F", whiteSpace: "nowrap" }}>
                            {j.journalNumber}
                          </td>
                          <td style={{ fontSize: "11px", fontWeight: 600 }}>
                            {onNavigate ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const st = String(j.sourceType || "").toUpperCase();
                                  if (st.includes("PAY_IN") || st.includes("RECEIPT")) onNavigate("/payment/pay-in");
                                  else if (st.includes("PAY_OUT") || st.includes("VENDOR")) onNavigate("/payment/pay-out");
                                  else if (st.includes("REMIT")) onNavigate("/remittance");
                                  else if (st.includes("BOOKING") || st.includes("AR_") || st.includes("AP_")) onNavigate("/bookings");
                                  else if (st.includes("APPROV")) onNavigate("/approvals");
                                  else onNavigate("/payment");
                                }}
                                className="text-left font-semibold text-[#002B8F] hover:text-[#eb6c16] hover:underline"
                                title="Open source module"
                              >
                                {j.sourceType}
                              </button>
                            ) : (
                              j.sourceType
                            )}
                          </td>
                          <td>{j.description}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtIdr(j.totalIdrDebit)}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtIdr(j.totalIdrCredit)}</td>
                          <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 700,
                                color:
                                  !j.balanced
                                    ? "#b91c1c"
                                    : j.status === "REVERSED"
                                      ? "#b45309"
                                      : j.status === "DRAFT"
                                        ? "#475569"
                                        : j.status === "APPROVED"
                                          ? "#002B8F"
                                          : "#047857",
                              }}
                            >
                              {j.status} · {j.balanced ? "D=C OK" : "UNBALANCED"}
                            </span>
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {j.status === "DRAFT" && (
                              <div style={{ display: "inline-flex", gap: "4px" }}>
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
                                  disabled={busyAction}
                                  onClick={() => handleJournalTransition(j.id, "approve", j.journalNumber)}
                                >
                                  <Check size={12} /> Approve
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  style={{ height: "26px", padding: "0 8px", fontSize: "11px", color: "#b91c1c" }}
                                  disabled={busyAction}
                                  onClick={() => handleJournalTransition(j.id, "discard", j.journalNumber)}
                                >
                                  Hapus
                                </button>
                              </div>
                            )}
                            {j.status === "APPROVED" && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
                                disabled={busyAction}
                                onClick={() => handleJournalTransition(j.id, "post", j.journalNumber)}
                              >
                                <Check size={12} /> Post GL
                              </button>
                            )}
                            {j.status === "POSTED" && !j.reversesJournalId && (
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
                                onClick={() => {
                                  setReverseTarget(j);
                                  setReverseDate(todayIso());
                                  setReverseReason("");
                                }}
                              >
                                <RotateCcw size={12} /> Reverse
                              </button>
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr style={{ background: "#f8fafc" }}>
                            <td colSpan={9} style={{ padding: "10px 16px" }}>
                              <table style={{ width: "100%", fontSize: "11.5px", border: "1px solid #e2e8f0", background: "#ffffff" }}>
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>Akun COA</th>
                                    <th>Booking / Party</th>
                                    <th>CCY</th>
                                    <th style={{ textAlign: "right" }}>Debit (Orig)</th>
                                    <th style={{ textAlign: "right" }}>Credit (Orig)</th>
                                    <th style={{ textAlign: "right" }}>Kurs</th>
                                    <th style={{ textAlign: "right" }}>Debit (IDR)</th>
                                    <th style={{ textAlign: "right" }}>Credit (IDR)</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {j.lines.map((ln) => (
                                    <tr key={ln.id}>
                                      <td>{ln.lineNo}</td>
                                      <td><strong>{ln.accountCode}</strong> · {ln.accountName}</td>
                                      <td>
                                        {ln.bookingReference && onNavigate ? (
                                          <button
                                            type="button"
                                            onClick={() => onNavigate("/bookings")}
                                            className="font-mono text-[#002B8F] hover:text-[#eb6c16] hover:underline"
                                            title="Open Bookings module"
                                          >
                                            {ln.bookingReference}
                                          </button>
                                        ) : (
                                          ln.bookingReference || ln.partyName || "-"
                                        )}
                                        {ln.bookingReference && ln.partyName ? (
                                          <span className="ml-1 text-[10.5px] text-slate-500">· {ln.partyName}</span>
                                        ) : null}
                                      </td>
                                      <td>{ln.txCurrency}</td>
                                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtNum(ln.txDebit, ln.txCurrency)}</td>
                                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtNum(ln.txCredit, ln.txCurrency)}</td>
                                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{Number(ln.fxRate).toFixed(4)}</td>
                                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtIdr(ln.idrDebit)}</td>
                                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtIdr(ln.idrCredit)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ====================================================================
          TAB 3: BANK RECONCILIATION WORKBENCH
          ==================================================================== */}
      {activeTab === "bank-recon" && (
        <div className="panel" style={{ padding: "16px" }} >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "14px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
              <select
                value={activeStmt?.id || ""}
                onChange={(e) => setSelectedStatementId(Number(e.target.value) || null)}
                style={{ height: "32px", fontSize: "12px", minWidth: "260px" }}
              >
                {!bankData?.statements.length && <option value="">Belum ada rekening koran diunggah</option>}
                {bankData?.statements.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.accountCode} · {st.accountName} ({st.statementMonth}) [{st.status}]
                  </option>
                ))}
              </select>
              {activeStmt && (
                <>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busyAction || activeStmt.status === "RECONCILED"}
                    onClick={() => handleAutoMatch(activeStmt.id)}
                  >
                    Auto-Match Mutasi
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyAction || activeStmt.status === "RECONCILED"}
                    onClick={() => handleFinalizeStmt(activeStmt.id)}
                  >
                    <Check size={14} /> Finalisasi Rekonsiliasi
                  </button>
                </>
              )}
            </div>

            <button type="button" className="btn btn-primary" onClick={() => setShowUploadStmtModal(true)}>
              <Plus size={14} /> Upload Rekening Koran
            </button>
          </div>

          {activeStmt ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="min-w-0 rounded-md border border-slate-200 px-3 py-2.5">
                  <div className="text-[10.5px] font-bold text-slate-500">SALDO BUKU GL</div>
                  <div className="mt-1 text-[15px] font-extrabold font-mono tabular-nums whitespace-nowrap">
                    {fmtNum(activeStmt.summary.bookBalanceNative, activeStmt.currency)}
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">{fmtIdr(activeStmt.summary.bookBalanceIdr)}</div>
                </div>
                <div className="min-w-0 rounded-md border border-slate-200 px-3 py-2.5">
                  <div className="text-[10.5px] font-bold text-slate-500">SALDO REKENING KORAN</div>
                  <div className="mt-1 text-[15px] font-extrabold font-mono tabular-nums whitespace-nowrap">
                    {fmtNum(activeStmt.summary.declaredClosingBalance, activeStmt.currency)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">Status: {activeStmt.status}</div>
                </div>
                <div className="min-w-0 rounded-md border border-slate-200 px-3 py-2.5">
                  <div className="text-[10.5px] font-bold text-slate-500">ITEM MATCHED / UNMATCHED</div>
                  <div className="mt-1 text-[15px] font-extrabold font-mono tabular-nums whitespace-nowrap">
                    {activeStmt.summary.matchedCount} / {activeStmt.summary.unmatchedCount}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">Total {activeStmt.summary.lineCount} baris</div>
                </div>
                <div className="min-w-0 rounded-md border border-slate-200 px-3 py-2.5">
                  <div className="text-[10.5px] font-bold text-slate-500">SELISIH (VARIANCE)</div>
                  <div className={`mt-1 text-[15px] font-extrabold font-mono tabular-nums whitespace-nowrap ${Number(activeStmt.summary.bookVsStmtVariance) === 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {fmtNum(activeStmt.summary.bookVsStmtVariance, activeStmt.currency)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">Harus 0 saat finalisasi</div>
                </div>
              </div>

              {(Number(activeStmt.summary.bookVsStmtVariance) !== 0 || activeStmt.summary.unmatchedCount > 0) && activeStmt.status !== "RECONCILED" && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Discrepancy requires review:</strong> Variance{" "}
                    <span className="font-mono font-bold text-rose-700">{fmtNum(activeStmt.summary.bookVsStmtVariance, activeStmt.currency)}</span>
                    {" · "}
                    <strong>{activeStmt.summary.unmatchedCount}</strong> unmatched statement line{activeStmt.summary.unmatchedCount === 1 ? "" : "s"}. Match lines against GL entries or record bank charges to COA 5910 — no automatic adjustments are applied.
                  </span>
                </div>
              )}

              <div className="table-wrap" style={{ margin: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Tanggal</th>
                      <th>Referensi</th>
                      <th>Deskripsi Mutasi</th>
                      <th style={{ textAlign: "right" }}>Debit (Keluar)</th>
                      <th style={{ textAlign: "right" }}>Credit (Masuk)</th>
                      <th style={{ textAlign: "center" }}>Status</th>
                      <th>Tindakan Pencocokan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeStmt.lines.map((ln) => {
                      const acctGlChoices = (bankData?.candidateBookLines || []).filter(
                        (gl) => gl.accountId === activeStmt.accountId && (!gl.reconciliationLineId || gl.reconciliationLineId === ln.id)
                      );
                      return (
                        <tr key={ln.id}>
                          <td>{ln.lineNo}</td>
                          <td style={{ whiteSpace: "nowrap" }}>{ln.txDate}</td>
                          <td style={{ fontFamily: "monospace" }}>{ln.reference || "-"}</td>
                          <td>{ln.description}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtNum(ln.debit, activeStmt.currency)}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtNum(ln.credit, activeStmt.currency)}</td>
                          <td style={{ textAlign: "center" }}>
                            <span style={{ fontSize: "11px", fontWeight: 700, color: ln.matchStatus === "MATCHED" ? "#047857" : "#b45309" }}>
                              {ln.matchStatus}{ln.feeLedgerId ? " (FEE)" : ""}
                            </span>
                          </td>
                          <td>
                            {activeStmt.status === "RECONCILED" ? (
                              <span style={{ fontSize: "11px", color: "#64748b" }}>Terkunci ({ln.matchedJournalLineId ? `GL #${ln.matchedJournalLineId}` : "Matched"})</span>
                            ) : ln.matchStatus === "MATCHED" ? (
                              <span style={{ fontSize: "11px", color: "#047857", fontWeight: 600 }}>
                                Cocok dengan GL Line #{ln.matchedJournalLineId || "-"}
                              </span>
                            ) : (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                                <select
                                  value={matchPickerByLine[ln.id] || ""}
                                  onChange={(e) => setMatchPickerByLine((p) => ({ ...p, [ln.id]: e.target.value }))}
                                  style={{ height: "26px", fontSize: "11px", maxWidth: "200px" }}
                                >
                                  <option value="">Pilih Jurnal GL…</option>
                                  {acctGlChoices.map((g) => (
                                    <option key={g.journalLineId} value={g.journalLineId}>
                                      {g.journalNumber} ({Number(g.txDebit) > 0 ? `+${g.txDebit}` : `-${g.txCredit}`})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
                                  onClick={() => handleManualMatch(activeStmt.id, ln.id)}
                                  disabled={busyAction}
                                >
                                  Match
                                </button>
                                {Number(ln.debit) > 0 && (
                                  <button
                                    type="button"
                                    className="btn btn-outline"
                                    style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
                                    onClick={() => handleBookBankFee(activeStmt.id, ln.id)}
                                    disabled={busyAction}
                                  >
                                    Catat Fee 5910
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div style={{ padding: "28px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
              Klik &ldquo;Upload Rekening Koran&rdquo; untuk memulai rekonsiliasi bank bulanan.
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 4: FX REVALUATION & FISCAL PERIOD CONTROLS
          ==================================================================== */}
      {activeTab === "fx-periods" && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Period-End Unrealized FX Revaluation */}
          <div className="panel" style={{ padding: "16px" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "15px", fontWeight: 800 }}>
              Revaluasi FX Akhir Periode (Unrealized 7210 / 7220)
            </h3>
            <p style={{ margin: "0 0 12px", fontSize: "12px", color: "#64748b" }}>
              Menilai ulang saldo Bank USD/SAR, Piutang AR, dan Utang AP terbuka ke kurs penutup akhir bulan tanpa mencampuri Realized FX.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
              <div>
                <label style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#64748b", marginBottom: "3px" }}>TANGGAL REVALUASI</label>
                <input type="date" value={revalDate} onChange={(e) => setRevalDate(e.target.value)} style={{ width: "100%", height: "32px", fontSize: "12px" }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#64748b", marginBottom: "3px" }}>CLOSING RATE USD/IDR</label>
                <input type="number" step="0.01" value={revalUsdRate} onChange={(e) => setRevalUsdRate(e.target.value)} style={{ width: "100%", height: "32px", fontSize: "12px" }} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "10px", fontWeight: 700, color: "#64748b", marginBottom: "3px" }}>CLOSING RATE SAR/IDR</label>
                <input type="number" step="0.01" value={revalSarRate} onChange={(e) => setRevalSarRate(e.target.value)} style={{ width: "100%", height: "32px", fontSize: "12px" }} />
              </div>
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", marginBottom: "12px" }}>
              <input type="checkbox" checked={revalAutoReverse} onChange={(e) => setRevalAutoReverse(e.target.checked)} />
              Auto-reverse pada tanggal 1 bulan berikutnya (PSAK 10 / IAS 21)
            </label>

            <div style={{ display: "flex", gap: "8px", marginBottom: "14px" }}>
              <button type="button" className="btn btn-outline" onClick={handlePreviewFxReval} disabled={busyAction}>
                Hitung Preview Posisi Terbuka
              </button>
              <button type="button" className="btn btn-primary" onClick={handlePostFxReval} disabled={busyAction}>
                Post Jurnal Revaluasi Unrealized FX
              </button>
            </div>

            {revalPreview && (
              <div className="table-wrap" style={{ margin: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Posisi</th>
                      <th>CCY</th>
                      <th style={{ textAlign: "right" }}>Saldo Asli</th>
                      <th style={{ textAlign: "right" }}>Book IDR</th>
                      <th style={{ textAlign: "right" }}>Reval IDR</th>
                      <th style={{ textAlign: "right" }}>Unrealized G/L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revalPreview.positions.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: "center", color: "#64748b", padding: "14px" }}>
                          Tidak ada posisi moneter valas terbuka pada tanggal ini.
                        </td>
                      </tr>
                    ) : (
                      revalPreview.positions.map((pos) => (
                        <tr key={pos.positionId}>
                          <td><strong>{pos.positionId}</strong> ({pos.positionType})</td>
                          <td>{pos.currency}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{pos.nativeBalance}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtIdr(pos.bookValuationIdr)}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtIdr(pos.revaluedIdr)}</td>
                          <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, color: Number(pos.unrealizedGainLossIdr) >= 0 ? "#047857" : "#b91c1c" }}>
                            {fmtIdr(pos.unrealizedGainLossIdr)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            <h4 style={{ margin: "16px 0 8px", fontSize: "13px", fontWeight: 700 }}>Riwayat Revaluasi &amp; Kurs Penutup</h4>
            <form onSubmit={handleSaveFxRate} style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}>
              <select value={fxRateCcy} onChange={(e) => setFxRateCcy(e.target.value as "USD" | "SAR")} style={{ height: "30px", fontSize: "12px" }}>
                <option value="USD">USD/IDR</option>
                <option value="SAR">SAR/IDR</option>
              </select>
              <input type="number" step="0.01" value={fxRateVal} onChange={(e) => setFxRateVal(e.target.value)} style={{ height: "30px", fontSize: "12px", width: "120px" }} />
              <input type="date" value={fxRateDate} onChange={(e) => setFxRateDate(e.target.value)} style={{ height: "30px", fontSize: "12px" }} />
              <button type="submit" className="btn btn-outline" style={{ height: "30px" }} disabled={busyAction}>Simpan Kurs</button>
            </form>

            <div className="table-wrap" style={{ margin: 0 }}>
              <table>
                <thead>
                  <tr>
                    <th>Tgl Efektif</th>
                    <th>Pair</th>
                    <th>Tipe</th>
                    <th style={{ textAlign: "right" }}>Rate IDR</th>
                    <th>Sumber</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.fxRates.slice(0, 8).map((r) => (
                    <tr key={r.id}>
                      <td>{r.effectiveDate}</td>
                      <td>{r.baseCurrency}/{r.quoteCurrency}</td>
                      <td>{r.rateType}</td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{Number(r.rate).toFixed(2)}</td>
                      <td>{r.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Fiscal Periods & Audit Log */}
          <div className="panel" style={{ padding: "16px" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "15px", fontWeight: 800 }}>
              Kontrol Periode Fiskal &amp; Immutability Audit Log
            </h3>
            <p style={{ margin: "0 0 12px", fontSize: "12px", color: "#64748b" }}>
              Periode CLOSED memblokir posting atau reversal jurnal baru pada bulan tersebut hingga dibuka kembali secara resmi.
            </p>

            <div className="table-wrap" style={{ margin: "0 0 16px" }}>
              <table>
                <thead>
                  <tr>
                    <th>Periode</th>
                    <th>Rentang</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.fiscalPeriods.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: "center", color: "#64748b", padding: "14px" }}>
                        Periode fiskal dibuat otomatis saat jurnal pertama diposting.
                      </td>
                    </tr>
                  ) : (
                    overview.fiscalPeriods.map((fp) => {
                      const isClosed = fp.status === "CLOSED" || fp.status === "LOCKED";
                      return (
                        <tr key={fp.id}>
                          <td style={{ fontWeight: 700, fontFamily: "monospace" }}>{fp.periodCode}</td>
                          <td style={{ fontSize: "11.5px" }}>{fp.startDate} s/d {fp.endDate}</td>
                          <td style={{ fontWeight: 700, color: isClosed ? "#b91c1c" : "#047857" }}>{fp.status}</td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
                              disabled={busyAction}
                              onClick={() => handleTogglePeriod(fp.periodCode, fp.status)}
                            >
                              {isClosed ? <><Unlock size={12} /> Buka Kembali</> : <><Lock size={12} /> Tutup Periode</>}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <h4 style={{ margin: "0 0 8px", fontSize: "13px", fontWeight: 700 }}>Audit Trail Akuntansi Terbaru</h4>
            <div className="table-wrap" style={{ margin: 0, maxHeight: "280px", overflowY: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>Entitas</th>
                    <th>Aksi</th>
                    <th>Catatan / Alasan</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.auditLogs.slice(0, 15).map((log) => (
                    <tr key={log.id}>
                      <td style={{ fontSize: "11px", fontWeight: 600 }}>{log.entityType} #{log.entityId || "-"}</td>
                      <td style={{ fontSize: "11px", fontWeight: 700, color: log.action.startsWith("BLOCKED") ? "#b91c1c" : "#0f172a" }}>{log.action}</td>
                      <td style={{ fontSize: "11px", color: "#475569" }}>{log.reason || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODALS
          ==================================================================== */}
      {showManualModal && (
        <div className="modal-backdrop fixed inset-0 z-[900] flex items-center justify-center bg-slate-950/60 p-3" onClick={() => setShowManualModal(false)}>
          <div className="modal-card flex max-h-[90dvh] w-[min(96vw,840px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <h3 className="m-0 text-sm font-extrabold text-[#002B8F]">Posting Jurnal Manual (Double-Entry)</h3>
              <button type="button" className="icon-btn shrink-0" onClick={() => setShowManualModal(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handlePostManualJournal} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="modal-body min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal Jurnal</label>
                    <input className="h-9 w-full min-w-[132px] rounded-md border border-slate-300 px-2.5 text-xs tabular-nums" type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} required />
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Deskripsi Jurnal</label>
                    <input className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-2.5 text-xs" type="text" placeholder="Contoh: Penyesuaian beban administrasi bank bulanan" value={manualDesc} onChange={(e) => setManualDesc(e.target.value)} required />
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-5">
                  {manualLines.map((ln, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[minmax(190px,2fr)_84px_96px_112px_112px_36px] gap-2 items-center rounded-lg border border-slate-200 bg-slate-50/60 p-2 md:border-0 md:bg-transparent md:p-0">
                      <select
                        className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-xs sm:col-span-2 md:col-span-1"
                        value={ln.accountCode}
                        onChange={(e) => setManualLines((rows) => rows.map((r, i) => (i === idx ? { ...r, accountCode: e.target.value } : r)))}
                      >
                        {(overview?.coa || []).map((c) => (
                          <option key={c.code} value={c.code}>{c.code} · {c.name}</option>
                        ))}
                      </select>
                      <select
                        className="h-9 w-full min-w-[74px] rounded-md border border-slate-300 bg-white px-2 text-xs"
                        value={ln.txCurrency}
                        onChange={(e) => {
                          const ccy = e.target.value as "IDR" | "USD" | "SAR";
                          setManualLines((rows) => rows.map((r, i) => (i === idx ? { ...r, txCurrency: ccy, fxRate: ccy === "IDR" ? "1" : ccy === "USD" ? "16200" : "4320" } : r)));
                        }}
                      >
                        <option value="IDR">IDR</option>
                        <option value="USD">USD</option>
                        <option value="SAR">SAR</option>
                      </select>
                      <input
                        className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-xs tabular-nums disabled:bg-slate-100"
                        type="number"
                        step="0.01"
                        placeholder="Kurs"
                        disabled={ln.txCurrency === "IDR"}
                        value={ln.fxRate}
                        onChange={(e) => setManualLines((rows) => rows.map((r, i) => (i === idx ? { ...r, fxRate: e.target.value } : r)))}
                      />
                      <input
                        className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-xs tabular-nums"
                        type="number"
                        step="0.01"
                        placeholder="Debit"
                        value={ln.txDebit}
                        onChange={(e) => setManualLines((rows) => rows.map((r, i) => (i === idx ? { ...r, txDebit: e.target.value } : r)))}
                      />
                      <input
                        className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-xs tabular-nums"
                        type="number"
                        step="0.01"
                        placeholder="Credit"
                        value={ln.txCredit}
                        onChange={(e) => setManualLines((rows) => rows.map((r, i) => (i === idx ? { ...r, txCredit: e.target.value } : r)))}
                      />
                      <button
                        type="button"
                        className="icon-btn inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                        disabled={manualLines.length <= 2}
                        onClick={() => setManualLines((rows) => rows.filter((_, i) => i !== idx))}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setManualLines((rows) => [...rows, { accountCode: "5910", txCurrency: "IDR", fxRate: "1", txDebit: "0", txCredit: "0" }])}
                  >
                    + Tambah Baris
                  </button>
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs font-bold tabular-nums ${manualTotals.balanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
                  <span className="whitespace-nowrap">Total Debit: {fmtIdr(manualTotals.debitIdr)}</span>
                  <span className="whitespace-nowrap">Total Credit: {fmtIdr(manualTotals.creditIdr)}</span>
                  <span className="whitespace-nowrap">{manualTotals.balanced ? "SEIMBANG (READY)" : "TIDAK SEIMBANG"}</span>
                </div>
              </div>

              <div className="modal-foot flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <button type="button" className="btn btn-outline" onClick={() => setShowManualModal(false)}>Batal</button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={savingManual || !manualTotals.balanced || !manualDesc.trim()}
                  onClick={handleSaveDraftJournal}
                >
                  Simpan Draft
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingManual || !manualTotals.balanced}>
                  {savingManual ? "Memposting…" : "Posting ke General Ledger"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reverseTarget && (
        <div className="modal-backdrop fixed inset-0 z-[900] flex items-center justify-center bg-slate-950/60 p-3" onClick={() => setReverseTarget(null)}>
          <div className="modal-card flex max-h-[90dvh] w-[min(95vw,480px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <h3 className="m-0 text-sm font-extrabold text-[#002B8F]">Reverse Jurnal {reverseTarget.journalNumber}</h3>
              <button type="button" className="icon-btn shrink-0" onClick={() => setReverseTarget(null)}><X size={16} /></button>
            </div>
            <form onSubmit={handleReverseJournal} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="modal-body min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
                <p className="m-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  Sistem akan membuat jurnal lawan (contra entry) senilai {fmtIdr(reverseTarget.totalIdrDebit)} dan menandai jurnal asal sebagai <strong>REVERSED</strong> tanpa menghapus histori audit.
                </p>
                <div className="space-y-2.5">
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal Reversal</label>
                    <input className="h-9 w-full min-w-[132px] rounded-md border border-slate-300 px-2.5 text-xs tabular-nums" type="date" value={reverseDate} onChange={(e) => setReverseDate(e.target.value)} required />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Alasan Reversal (Wajib)</label>
                    <textarea className="w-full min-w-0 rounded-md border border-slate-300 px-2.5 py-2 text-xs" rows={2} value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} required placeholder="Jelaskan koreksi yang diperlukan…" />
                  </div>
                </div>
              </div>
              <div className="modal-foot flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <button type="button" className="btn btn-outline" onClick={() => setReverseTarget(null)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={savingReverse}>
                  {savingReverse ? "Memproses…" : "Konfirmasi Reversal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showUploadStmtModal && (
        <div className="modal-backdrop fixed inset-0 z-[900] flex items-center justify-center bg-slate-950/60 p-3" onClick={() => setShowUploadStmtModal(false)}>
          <div className="modal-card flex max-h-[90dvh] w-[min(95vw,620px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <h3 className="m-0 text-sm font-extrabold text-[#002B8F]">Upload Mutasi Rekening Koran</h3>
              <button type="button" className="icon-btn shrink-0" onClick={() => setShowUploadStmtModal(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleUploadStatement} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="modal-body min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Akun Bank / Kas</label>
                      <select className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 text-xs" value={stmtAccountId} onChange={(e) => setStmtAccountId(Number(e.target.value))} required>
                        {(bankData?.bankAccounts || []).map((a) => (
                          <option key={a.id} value={a.id}>{a.code} · {a.name} ({a.currency})</option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Bulan Rekening Koran (YYYY-MM)</label>
                      <input className="h-9 w-full min-w-[132px] rounded-md border border-slate-300 px-2.5 text-xs tabular-nums" type="month" value={stmtMonth} onChange={(e) => setStmtMonth(e.target.value)} required />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-t border-slate-100 pt-4">
                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Saldo Awal</label>
                      <input className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-2.5 text-right font-mono text-xs tabular-nums" type="number" step="0.01" value={stmtOpenBal} onChange={(e) => setStmtOpenBal(e.target.value)} required />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Saldo Akhir (Opsional, otomatis jika kosong)</label>
                      <input className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-2.5 text-right font-mono text-xs tabular-nums" type="number" step="0.01" value={stmtCloseBal} onChange={(e) => setStmtCloseBal(e.target.value)} placeholder="Otomatis dari mutasi" />
                    </div>
                  </div>
                </div>
                <div className="min-w-0 border-t border-slate-100 pt-5">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Baris Mutasi CSV (format: date,reference,description,debit,credit)</label>
                  <textarea
                    className="w-full min-w-0 rounded-md border border-slate-300 px-2.5 py-2 font-mono text-xs"
                    rows={5}
                    value={stmtCsvText}
                    onChange={(e) => setStmtCsvText(e.target.value)}
                    required
                    placeholder={"date,reference,description,debit,credit\n2026-04-05,TRX001,Pelunasan Client A,0,50000000\n2026-04-06,FEE001,Biaya Admin Transfer Bank,50000,0"}
                  />
                </div>
              </div>
              <div className="modal-foot flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <button type="button" className="btn btn-outline" onClick={() => setShowUploadStmtModal(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={savingStmt}>
                  {savingStmt ? "Menyimpan…" : "Simpan Rekening Koran"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPrintModal && reportData && (
        <FloatingPrintPreviewModal
          title={`${reportData.title} — ${companyName || "TAMIMA"}`}
          subtitle={reportData.subtitle}
          badgeText="ACCOUNTING REPORT"
          defaultFilename={`tamima-${reportData.reportType}-${reportData.generatedAt.slice(0, 10)}`}
          initialOrientation="landscape"
          onExportXls={async (filename) => {
            try {
              const res = await apiFetch(exportUrl);
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err?.error || "Gagal mengekspor laporan akuntansi (.xlsx).");
              }
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `${(filename || `tamima-${reportData.reportType}`).replace(/[^\w.-]+/g, "-")}.xlsx`;
              document.body.appendChild(link);
              link.click();
              link.remove();
              URL.revokeObjectURL(url);
              onToast?.("File Excel laporan akuntansi berhasil diunduh.");
            } catch (err) {
              onToast?.(
                err instanceof Error ? err.message : "Gagal mengekspor laporan akuntansi (.xlsx)."
              );
            }
          }}
          onClose={() => setShowPrintModal(false)}
          whatsappDraft={() =>
            buildGenericPreviewWhatsAppContext({
              docType: "ACCOUNTING_REPORT",
              title: reportData.title,
              badgeText: "ACCOUNTING REPORT",
              filename: `tamima-${reportData.reportType}-${reportData.generatedAt.slice(0, 10)}`,
              companyName: companyName || "TAMIMA",
              audience: "INTERNAL",
              summaryLines: [
                { label: "Keterangan", value: reportData.subtitle },
                { label: "Jumlah Baris", value: `${reportData.rows.length} baris` },
                { label: "Mata Uang Fungsional", value: "IDR" },
                { label: "Status Integritas", value: reportData.integrityCheck.note },
              ],
              closingHint: "Mohon direview untuk keperluan pelaporan dan rekonsiliasi akuntansi internal.",
            })
          }
          renderDocument={() => (
            <div style={{ padding: "24px", fontFamily: "system-ui, sans-serif", color: "#0f172a" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #002B8F", paddingBottom: "12px", marginBottom: "14px" }}>
                <div>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: "#002B8F", letterSpacing: "0.06em" }}>{companyName || "TAMIMA"} · ACCOUNTING REPORT</div>
                  <h1 style={{ margin: "2px 0", fontSize: "20px", fontWeight: 800 }}>{reportData.title}</h1>
                  <div style={{ fontSize: "12px", color: "#475569" }}>{reportData.subtitle}</div>
                </div>
                <div style={{ textAlign: "right", fontSize: "11px", color: "#475569" }}>
                  <div><strong>Functional Currency:</strong> IDR</div>
                  <div><strong>Generated:</strong> {reportData.generatedAt.slice(0, 16).replace("T", " ")}</div>
                </div>
              </div>

              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11px" }}>
                <thead>
                  <tr style={{ background: "#002B8F", color: "#ffffff" }}>
                    {reportData.columns.map((c) => (
                      <th key={c.key} style={{ padding: "6px 8px", textAlign: c.align || "left", border: "1px solid #cbd5e1" }}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {reportData.rows.map((row, idx) => (
                    <tr key={idx}>
                      {reportData.columns.map((col) => (
                        <td key={col.key} style={{ padding: "5px 8px", textAlign: col.align || "left", border: "1px solid #e2e8f0", fontVariantNumeric: "tabular-nums" }}>
                          {fmtCell(row[col.key], col, row)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div style={{ marginTop: "12px", fontSize: "11px", color: "#475569", display: "flex", justifyContent: "space-between" }}>
                <span>{reportData.integrityCheck.note}</span>
                <span>
                  <ShieldCheck size={12} style={{ display: "inline", verticalAlign: "middle", marginRight: "4px" }} />
                  TAMIMA Double-Entry General Ledger
                </span>
              </div>
            </div>
          )}
        />
      )}
    </div>
  );
}

export default AccountingHub;
