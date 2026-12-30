"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Landmark,
  Layers,
  Lock,
  Plane,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  ScrollText,
  Search,
  ShieldCheck,
  Stamp,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import type {
  CurrencyFilter,
  ManagementReportSectionKey,
  ManagementReportsBundle,
  PartyProfitRow,
  ReportAudience,
} from "@/lib/management-reports";
import {
  getDomainForSection,
  getVisibleReportDomains,
  matchesSearchTerm,
  paginateRows,
  resolveReportDatePreset,
  type ReportDatePreset,
  type ReportDomainKey,
} from "@/lib/reports-domains";
import type { AuditSourceFilter, UnifiedAuditResult } from "@/lib/unified-audit";

interface ManagementReportsHubProps {
  currentUserRole?: string | null;
  onNavigate: (path: string) => void;
  onOpenBooking: (bookingId: number) => void;
  onOpenStatement: (partyId: number, kind: "client" | "vendor") => void;
  onToast: (msg: string) => void;
}

interface SectionMeta {
  key: ManagementReportSectionKey;
  label: string;
  internalOnly: boolean;
}

const SECTION_ICONS: Record<ManagementReportSectionKey, React.FC<{ size?: number; className?: string }>> = {
  executive: BarChart3,
  "revenue-hpp": TrendingUp,
  profitability: Layers,
  "trial-balance": Scale,
  "balance-sheet": FileText,
  cashflow: Wallet,
  "cash-bank": Landmark,
  aging: Clock,
  customers: Users,
  agents: Building2,
  vendors: Building2,
  bookings: CalendarDays,
  "hotel-visa": Stamp,
  operations: Plane,
  fx: TrendingUp,
  remittance: ArrowRight,
  "gl-recon": ShieldCheck,
  "hhr-vat": Receipt,
  "tax-id-audit": ShieldCheck,
};

const DOMAIN_ICONS: Record<ReportDomainKey, React.FC<{ size?: number; className?: string }>> = {
  sales: BarChart3,
  financial: Layers,
  operations: Plane,
  arap: Clock,
  cashdesk: Landmark,
  tax: Receipt,
  audit: ScrollText,
};

const DATE_PRESETS: Array<{ key: ReportDatePreset; label: string }> = [
  { key: "LAST_30", label: "30d" },
  { key: "THIS_MONTH", label: "Month" },
  { key: "YTD", label: "YTD" },
  { key: "ALL", label: "All" },
];

function ReportPagination({
  page,
  totalPages,
  total,
  startIndex,
  endIndex,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  startIndex: number;
  endIndex: number;
  pageSize: number;
  onPageChange: (next: number) => void;
  onPageSizeChange: (next: number) => void;
}) {
  if (total === 0) return null;
  return (
    <div className="print:hidden flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-3.5 py-2 text-[11px] text-slate-600">
      <div className="flex items-center gap-2">
        <span>
          Showing <b>{startIndex}</b>–<b>{endIndex}</b> of <b>{total}</b>
        </span>
        <select
          aria-label="Rows per page"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          className="h-6 rounded border border-slate-200 bg-white px-1.5 text-[11px] font-semibold text-slate-700"
        >
          <option value={10}>10 / page</option>
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
        </select>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex h-6 items-center gap-0.5 rounded border border-slate-200 bg-white px-2 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
        >
          <ChevronLeft size={12} /> Prev
        </button>
        <span className="px-1.5 font-mono font-semibold text-[#0f2547]">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex h-6 items-center gap-0.5 rounded border border-slate-200 bg-white px-2 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
        >
          Next <ChevronRight size={12} />
        </button>
      </div>
    </div>
  );
}

function fmtIdr(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  const rounded = Math.round(Number(v));
  const sign = rounded < 0 ? "-" : "";
  return `${sign}IDR ${Math.abs(rounded).toLocaleString("id-ID")}`;
}

function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  return `${Number(v).toFixed(1)}%`;
}

function KpiCard({
  label,
  value,
  sub,
  tone = "navy",
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "navy" | "orange" | "emerald" | "rose";
  onClick?: () => void;
}) {
  const accent =
    tone === "orange"
      ? "border-l-[#eb6c16]"
      : tone === "emerald"
        ? "border-l-emerald-600"
        : tone === "rose"
          ? "border-l-rose-600"
          : "border-l-[#0f2547]";
  const cls = `rounded-xl border border-slate-200 border-l-4 ${accent} bg-white p-3.5 text-left shadow-sm ${
    onClick ? "w-full cursor-pointer transition hover:border-[#eb6c16] hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#eb6c16]/40" : ""
  }`;
  const inner = (
    <>
      <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        <span>{label}</span>
        {onClick && <ArrowRight size={11} className="text-slate-400" />}
      </div>
      <div className="mt-1 font-mono text-base font-extrabold tabular-nums text-[#0f2547]">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {inner}
      </button>
    );
  }
  return <div className={cls}>{inner}</div>;
}

export function ManagementReportsHub({
  currentUserRole,
  onNavigate,
  onOpenBooking,
  onOpenStatement,
  onToast,
}: ManagementReportsHubProps) {
  const isAdmin = currentUserRole === "admin";
  const canViewInternal =
    currentUserRole === "admin" || currentUserRole === "finance";

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const yearStart = useMemo(() => `${today.slice(0, 4)}-01-01`, [today]);

  const [fromDate, setFromDate] = useState(yearStart);
  const [toDate, setToDate] = useState(today);
  const [currency, setCurrency] = useState<CurrencyFilter>("ALL");
  const [audience, setAudience] = useState<ReportAudience>(
    canViewInternal ? "INTERNAL" : "CUSTOMER_FACING"
  );
  const [activeDomain, setActiveDomain] = useState<ReportDomainKey>("sales");
  const [activeSection, setActiveSection] = useState<ManagementReportSectionKey>("executive");
  const [searchQuery, setSearchQuery] = useState("");
  const [bookingServiceFilter, setBookingServiceFilter] = useState("ALL");
  const [bookingStatusFilter, setBookingStatusFilter] = useState("ALL");
  const [reconSeverityFilter, setReconSeverityFilter] = useState<"ALL" | "ERROR" | "WARNING">("ALL");
  const [hhrStatusFilter, setHhrStatusFilter] = useState("ALL");
  const [taxIdPresenceFilter, setTaxIdPresenceFilter] = useState<"ALL" | "MISSING" | "PRESENT">("ALL");
  const [taxPartyKindFilter, setTaxPartyKindFilter] = useState("ALL");
  const [auditSource, setAuditSource] = useState<AuditSourceFilter>("ALL");
  const [auditAction, setAuditAction] = useState("ALL");
  const [auditEntityType, setAuditEntityType] = useState("ALL");
  const [auditActor, setAuditActor] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const [auditData, setAuditData] = useState<(UnifiedAuditResult & { truncatedSources?: Record<string, boolean> }) | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sections, setSections] = useState<SectionMeta[]>([]);
  const [report, setReport] = useState<ManagementReportsBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visibleDomains = useMemo(
    () => getVisibleReportDomains(canViewInternal && audience === "INTERNAL", isAdmin && audience === "INTERNAL"),
    [canViewInternal, isAdmin, audience]
  );

  useEffect(() => {
    if (!canViewInternal && audience === "INTERNAL") {
      setAudience("CUSTOMER_FACING");
    }
  }, [canViewInternal, audience]);

  useEffect(() => {
    setPage(1);
  }, [activeDomain, activeSection, searchQuery, bookingServiceFilter, bookingStatusFilter, reconSeverityFilter, hhrStatusFilter, taxIdPresenceFilter, taxPartyKindFilter, fromDate, toDate, currency, audience, pageSize]);

  useEffect(() => {
    setAuditPage(1);
  }, [auditSource, auditAction, auditEntityType, auditActor, searchQuery, fromDate, toDate, pageSize]);

  useEffect(() => {
    if (!visibleDomains.some((d) => d.key === activeDomain)) {
      setActiveDomain("sales");
      setActiveSection("executive");
    }
  }, [visibleDomains, activeDomain]);

  const selectDomain = (domainKey: ReportDomainKey) => {
    setActiveDomain(domainKey);
    const domain = visibleDomains.find((d) => d.key === domainKey);
    if (!domain || domain.sections.length === 0) return;
    const allowedKeys = new Set(sections.map((s) => s.key));
    const firstAllowed = domain.sections.find((k) => allowedKeys.size === 0 || allowedKeys.has(k));
    if (firstAllowed) setActiveSection(firstAllowed);
  };

  const navigateToSection = (section: ManagementReportSectionKey) => {
    setActiveDomain(getDomainForSection(section));
    setActiveSection(section);
  };

  const applyDatePreset = (preset: ReportDatePreset) => {
    const next = resolveReportDatePreset(preset, today);
    setFromDate(next.fromDate);
    setToDate(next.toDate);
  };

  const resetFilters = () => {
    setFromDate(yearStart);
    setToDate(today);
    setCurrency("ALL");
    setSearchQuery("");
    setBookingServiceFilter("ALL");
    setBookingStatusFilter("ALL");
    setReconSeverityFilter("ALL");
    setHhrStatusFilter("ALL");
    setTaxIdPresenceFilter("ALL");
    setTaxPartyKindFilter("ALL");
    setAuditSource("ALL");
    setAuditAction("ALL");
    setAuditEntityType("ALL");
    setAuditActor("");
    setAuditPage(1);
    setPage(1);
  };

  const activeDomainMeta = useMemo(
    () => visibleDomains.find((d) => d.key === activeDomain) || visibleDomains[0],
    [visibleDomains, activeDomain]
  );

  const domainSections = useMemo(() => {
    if (!activeDomainMeta || activeDomainMeta.sections.length === 0) return [];
    const list = sections.length
      ? sections
      : [{ key: "executive" as ManagementReportSectionKey, label: "Executive Dashboard", internalOnly: false }];
    const allowed = new Set(activeDomainMeta.sections);
    return list.filter((s) => allowed.has(s.key));
  }, [activeDomainMeta, sections]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: fromDate,
        to: toDate,
        currency,
        audience,
      });
      const res = await apiFetch(`/api/management-reports/overview?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Unable to load management reports.");
      }
      setReport(json.report as ManagementReportsBundle);
      const list = (json.sections || []) as SectionMeta[];
      setSections(list);
      if (list.length > 0 && !list.some((s) => s.key === activeSection)) {
        setActiveSection(list[0].key);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, currency, audience, activeSection]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadAuditLogs = useCallback(async () => {
    if (!isAdmin || activeDomain !== "audit") return;
    setAuditLoading(true);
    setAuditError(null);
    try {
      const params = new URLSearchParams({
        source: auditSource,
        from: fromDate,
        to: toDate,
        page: String(auditPage),
        pageSize: String(pageSize),
      });
      if (auditAction !== "ALL") params.set("action", auditAction);
      if (auditEntityType !== "ALL") params.set("entityType", auditEntityType);
      if (auditActor.trim()) params.set("actor", auditActor.trim());
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      const res = await apiFetch(`/api/management-reports/audit-logs?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Unable to load unified audit logs.");
      }
      setAuditData(json as UnifiedAuditResult & { truncatedSources?: Record<string, boolean> });
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "Failed to load audit logs.");
    } finally {
      setAuditLoading(false);
    }
  }, [isAdmin, activeDomain, auditSource, auditAction, auditEntityType, auditActor, fromDate, toDate, searchQuery, auditPage, pageSize]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  const handleExport = async (format: "csv" | "xlsx" | "pdf") => {
    setExporting(format);
    try {
      const isAuditExport = activeDomain === "audit" && isAdmin;
      const params = isAuditExport
        ? new URLSearchParams({
            format,
            source: auditSource,
            from: fromDate,
            to: toDate,
            ...(auditAction !== "ALL" ? { action: auditAction } : {}),
            ...(auditEntityType !== "ALL" ? { entityType: auditEntityType } : {}),
            ...(auditActor.trim() ? { actor: auditActor.trim() } : {}),
            ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
          })
        : new URLSearchParams({
            section: activeSection,
            format,
            from: fromDate,
            to: toDate,
            currency,
            audience,
          });
      const urlPath = isAuditExport
        ? `/api/management-reports/audit-logs/export?${params.toString()}`
        : `/api/management-reports/export?${params.toString()}`;
      const res = await apiFetch(urlPath);
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || `Export ${format.toUpperCase()} failed.`);
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || `tamima-${isAuditExport ? "audit" : activeSection}.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`Exported ${filename}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(null);
    }
  };

  const renderPartyTable = (rows: PartyProfitRow[], kind: "client" | "vendor", title: string) => {
    const filtered = rows.filter((p) => matchesSearchTerm(searchQuery, [p.name, p.code]));
    const pg = paginateRows(filtered, page, pageSize);
    return (
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">{title}</h3>
          <span className="text-[11px] font-semibold text-slate-500">
            {filtered.length}{filtered.length !== rows.length ? ` of ${rows.length}` : ""} partners
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3.5 py-2">Partner</th>
                <th className="px-3 py-2 text-right">Bookings</th>
                <th className="px-3 py-2 text-right">Revenue</th>
                <th className="px-3 py-2 text-right">HPP / Cost</th>
                <th className="px-3 py-2 text-right">Gross Profit</th>
                <th className="px-3 py-2 text-right">Margin</th>
                <th className="px-3 py-2 text-right">Settled</th>
                <th className="px-3 py-2 text-right">Outstanding</th>
                <th className="print:hidden px-3 py-2 text-right">Drill-down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pg.items.map((p) => (
                <tr key={p.partyId} className="hover:bg-slate-50">
                  <td className="px-3.5 py-2">
                    <div className="font-bold text-[#0f2547]">{p.name}</div>
                    <div className="font-mono text-[10px] text-slate-500">{p.code}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.bookingsCount}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(p.revenueIdr)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">{fmtIdr(p.hppIdr)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-emerald-700">{fmtIdr(p.grossProfitIdr)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmtPct(p.marginPct)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(p.settledIdr)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">{fmtIdr(p.outstandingIdr)}</td>
                  <td className="print:hidden px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenStatement(p.partyId, kind)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#0f2547] hover:bg-slate-100"
                    >
                      Statement <ExternalLink size={11} />
                    </button>
                  </td>
                </tr>
              ))}
              {pg.items.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    No records match the selected date, currency, and search filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <ReportPagination
          page={pg.page}
          totalPages={pg.totalPages}
          total={pg.total}
          startIndex={pg.startIndex}
          endIndex={pg.endIndex}
          pageSize={pg.pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    );
  };

  const isInternal = Boolean(report && !report.redactedForCustomer);
  const maxTrend = useMemo(() => {
    if (!report?.monthlyTrend?.length) return 1;
    return Math.max(
      1,
      ...report.monthlyTrend.map((m) => Math.max(m.revenueIdr, m.hppIdr || 0, m.inflowIdr))
    );
  }, [report]);

  return (
    <div className="space-y-4">
      {/* Header & Unified Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-widest text-[#eb6c16]">
              <span>MANAGEMENT</span>
              <span>/</span>
              <span>REPORTS &amp; ANALYTICS</span>
              {report?.redactedForCustomer ? (
                <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-sky-700 border border-sky-200">
                  <ShieldCheck size={10} /> Customer-Facing View
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 border border-amber-200">
                  <Lock size={10} /> Internal Confidential
                </span>
              )}
            </div>
            <h1 className="mt-1 text-xl font-extrabold text-[#0f2547]">
              Unified Management Reports &amp; Analytics
            </h1>
            <p className="text-xs text-slate-500">
              Live database &amp; posted General Ledger analytics with consistent date/currency filtering, transaction drill-down, and PDF/XLSX/CSV export.
            </p>
          </div>

          <div className="print:hidden flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!report}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer size={13} /> Print
            </button>
            <button
              type="button"
              onClick={() => void handleExport("pdf")}
              disabled={exporting !== null || (activeDomain === "audit" ? !isAdmin || !auditData : !report || activeDomainMeta.sections.length === 0)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f2547] bg-[#0f2547] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#193561] disabled:opacity-50"
            >
              <FileText size={13} /> {exporting === "pdf" ? "PDF..." : "Export PDF"}
            </button>
            <button
              type="button"
              onClick={() => void handleExport("xlsx")}
              disabled={exporting !== null || (activeDomain === "audit" ? !isAdmin || !auditData : !report || activeDomainMeta.sections.length === 0)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <FileSpreadsheet size={13} /> {exporting === "xlsx" ? "XLSX..." : "Export XLSX"}
            </button>
            <button
              type="button"
              onClick={() => void handleExport("csv")}
              disabled={exporting !== null || (activeDomain === "audit" ? !isAdmin || !auditData : !report || activeDomainMeta.sections.length === 0)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50 disabled:opacity-50"
            >
              <Download size={13} /> {exporting === "csv" ? "CSV..." : "CSV"}
            </button>
          </div>
        </div>

        <div className="print:hidden mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Quick Range</label>
            <div className="flex items-center gap-1">
              {DATE_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => applyDatePreset(p.key)}
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 hover:border-[#0f2547] hover:text-[#0f2547]"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyFilter)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
            >
              <option value="ALL">All (IDR Base)</option>
              <option value="IDR">IDR Only</option>
              <option value="SAR">SAR Only</option>
              <option value="USD">USD Only</option>
            </select>
          </div>
          {canViewInternal && (
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Audience Mode</label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as ReportAudience)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
              >
                <option value="INTERNAL">Internal (Full Financial)</option>
                <option value="CUSTOMER_FACING">Customer-Facing (Redacted)</option>
              </select>
            </div>
          )}
          <div className="min-w-[180px] flex-1">
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Search</label>
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ref, partner, account, memo..."
                className="h-8 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs outline-none focus:border-[#eb6c16]"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw size={12} /> Reset
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-[#0f2547] hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* 7-Domain Navigation Strip */}
      <div className="print:hidden space-y-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {visibleDomains.map((dom) => {
            const DomIcon = DOMAIN_ICONS[dom.key];
            const isActiveDom = activeDomain === dom.key;
            return (
              <button
                key={dom.key}
                type="button"
                onClick={() => selectDomain(dom.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  isActiveDom
                    ? "bg-[#eb6c16] text-white shadow-sm"
                    : "bg-slate-100/80 text-[#0f2547] hover:bg-slate-200/70"
                }`}
              >
                <DomIcon size={13} />
                <span>{dom.label}</span>
              </button>
            );
          })}
        </div>
        {domainSections.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
            {domainSections.map((sec) => {
              const Icon = SECTION_ICONS[sec.key] || BarChart3;
              const active = activeSection === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setActiveSection(sec.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                    active
                      ? "bg-[#0f2547] text-white shadow-sm"
                      : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon size={12} /> {sec.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {/* GL Reconciliation Strip (Internal only) */}
      {isInternal && report?.glCrossCheck && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
            report.glCrossCheck.reconciliation.errorCount === 0
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {report.glCrossCheck.reconciliation.errorCount === 0 ? (
              <CheckCircle2 size={15} className="text-emerald-700" />
            ) : (
              <AlertTriangle size={15} className="text-amber-700" />
            )}
            <span>
              GL Verification: Revenue {fmtIdr(report.glCrossCheck.glRevenueIdr)} vs Bookings {fmtIdr(report.glCrossCheck.bookingRevenueIdr)} (Δ {fmtIdr(report.glCrossCheck.revenueVarianceIdr)}) · Reconciliation Errors: {report.glCrossCheck.reconciliation.errorCount}, Warnings: {report.glCrossCheck.reconciliation.warningCount}
            </span>
            {Math.abs(Number(report.glCrossCheck.revenueVarianceIdr || 0)) > 1 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                Variance detected
              </span>
            )}
          </div>
          <div className="print:hidden flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigateToSection("gl-recon")}
              className="inline-flex items-center gap-1 font-bold underline hover:opacity-80"
            >
              View Recon Details
            </button>
            <button
              type="button"
              onClick={() => onNavigate("/payment/accounting")}
              className="inline-flex items-center gap-1 font-bold underline hover:opacity-80"
            >
              Open Accounting &amp; GL <ExternalLink size={12} />
            </button>
          </div>
        </div>
      )}

      {!report && loading && (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
          Loading live management analytics from PostgreSQL and General Ledger...
        </div>
      )}

      {/* EXECUTIVE DASHBOARD */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "executive" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Revenue (Bookings)"
              value={fmtIdr(report.kpis.revenueIdr)}
              sub={`${report.kpis.activeBookings} active bookings`}
              tone="navy"
              onClick={() => navigateToSection("revenue-hpp")}
            />
            {isInternal && (
              <KpiCard
                label="HPP / Direct Cost"
                value={fmtIdr(report.kpis.hppIdr)}
                sub={`GL COGS: ${fmtIdr(report.kpis.glCogsIdr)}`}
                tone="orange"
                onClick={() => navigateToSection("revenue-hpp")}
              />
            )}
            {isInternal && (
              <KpiCard
                label="Gross Profit"
                value={fmtIdr(report.kpis.grossProfitIdr)}
                sub={`Margin: ${fmtPct(report.kpis.grossMarginPct)}`}
                tone="emerald"
                onClick={() => navigateToSection("profitability")}
              />
            )}
            {isInternal && (
              <KpiCard
                label="Net Profit (Posted GL)"
                value={fmtIdr(report.kpis.glNetProfitIdr)}
                sub={`Expenses: ${fmtIdr(report.kpis.glExpensesIdr)}`}
                tone={(report.kpis.glNetProfitIdr || 0) >= 0 ? "emerald" : "rose"}
                onClick={() => onNavigate("/payment/accounting")}
              />
            )}
            {isInternal && (
              <KpiCard
                label="Cash & Bank Balance"
                value={fmtIdr(report.kpis.cashAndBankIdr)}
                sub={`${report.cashBank.length} accounts`}
                tone="navy"
                onClick={() => navigateToSection("cash-bank")}
              />
            )}
            <KpiCard
              label="Open Receivables (AR)"
              value={fmtIdr(report.kpis.openReceivablesIdr)}
              sub={`${report.arAging.rows.length} unpaid invoices`}
              tone="orange"
              onClick={() => navigateToSection("aging")}
            />
            {isInternal && (
              <KpiCard
                label="Open Payables (AP)"
                value={fmtIdr(report.kpis.openPayablesIdr)}
                sub={`${report.apAging?.rows.length || 0} open bills`}
                tone="rose"
                onClick={() => navigateToSection("aging")}
              />
            )}
            <KpiCard
              label={isInternal ? "FX Net (Realized / Unreal.)" : "Total Passengers"}
              value={
                isInternal
                  ? fmtIdr((report.kpis.realizedFxNetIdr || 0) + (report.kpis.unrealizedFxNetIdr || 0))
                  : String(report.kpis.totalPax)
              }
              sub={
                isInternal
                  ? `R: ${fmtIdr(report.kpis.realizedFxNetIdr)} · U: ${fmtIdr(report.kpis.unrealizedFxNetIdr)}`
                  : "Linked Umrah manifest pax"
              }
              tone="navy"
              onClick={() => navigateToSection(isInternal ? "fx" : "operations")}
            />
          </div>

          {/* Monthly Trend Visual Bars (Real API Data) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                Monthly Revenue, {isInternal ? "HPP & " : ""}Cash Inflow Trend
              </h3>
              <span className="text-[11px] text-slate-500">{report.monthlyTrend.length} active months</span>
            </div>
            {report.monthlyTrend.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No transactions recorded in selected period.</div>
            ) : (
              <div className="space-y-2.5">
                {report.monthlyTrend.map((m) => (
                  <div key={m.month} className="grid grid-cols-12 items-center gap-2 text-xs">
                    <div className="col-span-2 font-mono font-bold text-[#0f2547]">{m.month}</div>
                    <div className="col-span-7 space-y-1">
                      <div className="flex items-center gap-2">
                        <div className="h-2.5 rounded bg-[#0f2547]" style={{ width: `${Math.max(2, (m.revenueIdr / maxTrend) * 100)}%` }} />
                        <span className="text-[10px] font-mono text-slate-600">{fmtIdr(m.revenueIdr)}</span>
                      </div>
                      {isInternal && m.hppIdr != null && (
                        <div className="flex items-center gap-2">
                          <div className="h-2 rounded bg-[#eb6c16]" style={{ width: `${Math.max(2, (m.hppIdr / maxTrend) * 100)}%` }} />
                          <span className="text-[10px] font-mono text-slate-500">{fmtIdr(m.hppIdr)}</span>
                        </div>
                      )}
                    </div>
                    <div className="col-span-3 text-right font-mono text-[11px] text-emerald-700">
                      In: {fmtIdr(m.inflowIdr)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* REVENUE & HPP */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "revenue-hpp" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
            Revenue &amp; HPP by Service Category
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Service</th>
                  <th className="px-3 py-2 text-right">Bookings</th>
                  <th className="px-3 py-2 text-right">Revenue (IDR)</th>
                  <th className="px-3 py-2 text-right">HPP (IDR)</th>
                  <th className="px-3 py-2 text-right">Gross Profit (IDR)</th>
                  <th className="px-4 py-2 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.serviceBreakdown.map((s) => (
                  <tr key={s.serviceKey} className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-bold text-[#0f2547]">{s.label}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.bookingsCount}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(s.revenueIdr)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">{fmtIdr(s.hppIdr)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-emerald-700">{fmtIdr(s.grossProfitIdr)}</td>
                    <td className="px-4 py-2 text-right tabular-nums font-semibold">{fmtPct(s.marginPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* GROSS & NET PROFIT (POSTED GL) */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "profitability" && report.profitAndLoss && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <KpiCard label="GL Revenue" value={fmtIdr(report.profitAndLoss.totalRevenueIdr)} tone="navy" />
            <KpiCard label="GL COGS" value={fmtIdr(report.profitAndLoss.totalCogsIdr)} tone="orange" />
            <KpiCard label="GL Gross Profit" value={fmtIdr(report.profitAndLoss.grossProfitIdr)} tone="emerald" />
            <KpiCard
              label="GL Net Income"
              value={fmtIdr(report.profitAndLoss.netIncomeIdr)}
              sub={`OpEx: ${fmtIdr(report.profitAndLoss.totalExpensesIdr)}`}
              tone={report.profitAndLoss.netIncomeIdr >= 0 ? "emerald" : "rose"}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {[
              { title: "Revenue Accounts", rows: report.profitAndLoss.revenue, total: report.profitAndLoss.totalRevenueIdr },
              { title: "COGS / HPP Accounts", rows: report.profitAndLoss.cogs, total: report.profitAndLoss.totalCogsIdr },
              { title: "Operating & FX Expenses", rows: report.profitAndLoss.expenses, total: report.profitAndLoss.totalExpensesIdr },
            ].map((grp) => (
              <div key={grp.title} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-[#0f2547]">{grp.title}</div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {grp.rows.map((ln) => (
                      <tr key={ln.accountId}>
                        <td className="px-3 py-1.5 font-mono text-[10px] text-slate-500">{ln.code}</td>
                        <td className="px-2 py-1.5">{ln.name}</td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">{fmtIdr(ln.balanceIdr)}</td>
                      </tr>
                    ))}
                    {grp.rows.length === 0 && (
                      <tr><td colSpan={3} className="px-3 py-4 text-center text-slate-400">No posted GL entries.</td></tr>
                    )}
                    <tr className="bg-slate-50 font-bold text-[#0f2547]">
                      <td colSpan={2} className="px-3 py-2">Total</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtIdr(grp.total)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TRIAL BALANCE (POSTED GL) */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "trial-balance" && report.trialBalance && (() => {
        const filtered = report.trialBalance.lines.filter((ln) =>
          matchesSearchTerm(searchQuery, [ln.code, ln.name, ln.bucket])
        );
        const pg = paginateRows(filtered, page, pageSize);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <KpiCard label="Total Debit (GL)" value={fmtIdr(report.trialBalance.totalDebitIdr)} sub={`As of ${report.trialBalance.asOf}`} tone="navy" />
              <KpiCard label="Total Credit (GL)" value={fmtIdr(report.trialBalance.totalCreditIdr)} sub={`${report.trialBalance.lines.length} active accounts`} tone="navy" />
              <KpiCard
                label="Difference (Dr - Cr)"
                value={fmtIdr(report.trialBalance.differenceIdr)}
                tone={report.trialBalance.isBalanced ? "emerald" : "rose"}
              />
              <KpiCard
                label="Balance Check"
                value={report.trialBalance.isBalanced ? "Balanced" : "Attention"}
                sub={report.trialBalance.isBalanced ? "Double-entry integrity OK" : "Review imbalanced journals"}
                tone={report.trialBalance.isBalanced ? "emerald" : "rose"}
                onClick={() => onNavigate("/payment/accounting")}
              />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                  Trial Balance — Posted General Ledger (as of {report.trialBalance.asOf})
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate("/payment/accounting")}
                  className="print:hidden inline-flex items-center gap-1 text-[11px] font-bold text-[#eb6c16] hover:underline"
                >
                  Open Accounting &amp; GL <ExternalLink size={11} />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3.5 py-2">Code</th>
                      <th className="px-3 py-2">Account</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2 text-right">Debit (IDR)</th>
                      <th className="px-3 py-2 text-right">Credit (IDR)</th>
                      <th className="px-3.5 py-2 text-right">Ending Balance (IDR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pg.items.map((ln) => (
                      <tr key={ln.accountId} className="hover:bg-slate-50">
                        <td className="px-3.5 py-2 font-mono text-[11px] font-bold text-[#0f2547]">{ln.code}</td>
                        <td className="px-3 py-2">{ln.name}</td>
                        <td className="px-3 py-2 text-[10px] font-bold uppercase text-slate-500">{ln.bucket}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(ln.debitIdr)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(ln.creditIdr)}</td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums font-bold text-[#0f2547]">{fmtIdr(ln.balanceIdr)}</td>
                      </tr>
                    ))}
                    {pg.items.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No posted GL accounts match the search filter.</td></tr>
                    )}
                    <tr className="bg-slate-50 font-extrabold text-[#0f2547]">
                      <td colSpan={3} className="px-3.5 py-2">Total Posted GL</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(report.trialBalance.totalDebitIdr)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(report.trialBalance.totalCreditIdr)}</td>
                      <td className="px-3.5 py-2 text-right font-mono tabular-nums">{fmtIdr(report.trialBalance.differenceIdr)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <ReportPagination
                page={pg.page}
                totalPages={pg.totalPages}
                total={pg.total}
                startIndex={pg.startIndex}
                endIndex={pg.endIndex}
                pageSize={pg.pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          </div>
        );
      })()}

      {/* BALANCE SHEET (POSTED GL) */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "balance-sheet" && report.balanceSheet && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <KpiCard label="Total Assets" value={fmtIdr(report.balanceSheet.totalAssetsIdr)} sub={`As of ${report.balanceSheet.asOf}`} tone="navy" />
            <KpiCard label="Total Liabilities" value={fmtIdr(report.balanceSheet.totalLiabilitiesIdr)} tone="orange" />
            <KpiCard
              label="Total Equity"
              value={fmtIdr(report.balanceSheet.totalEquityIdr + report.balanceSheet.currentEarningsIdr)}
              sub={`Current Earnings: ${fmtIdr(report.balanceSheet.currentEarningsIdr)}`}
              tone="emerald"
            />
            <KpiCard
              label="Equation (A = L + E)"
              value={report.balanceSheet.isBalanced ? "Balanced" : "Variance"}
              sub={`Diff: ${fmtIdr(report.balanceSheet.differenceIdr)}`}
              tone={report.balanceSheet.isBalanced ? "emerald" : "rose"}
              onClick={() => navigateToSection("trial-balance")}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {[
              {
                title: "Assets",
                rows: report.balanceSheet.assets,
                total: report.balanceSheet.totalAssetsIdr,
                extraRow: null as null | { label: string; value: number },
              },
              {
                title: "Liabilities",
                rows: report.balanceSheet.liabilities,
                total: report.balanceSheet.totalLiabilitiesIdr,
                extraRow: null as null | { label: string; value: number },
              },
              {
                title: "Equity & Current Earnings",
                rows: report.balanceSheet.equity,
                total: report.balanceSheet.totalEquityIdr + report.balanceSheet.currentEarningsIdr,
                extraRow: { label: "Current Period Earnings (GL P&L)", value: report.balanceSheet.currentEarningsIdr },
              },
            ].map((grp) => {
              const rows = grp.rows.filter((ln) => matchesSearchTerm(searchQuery, [ln.code, ln.name]));
              return (
                <div key={grp.title} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                    {grp.title}
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((ln) => (
                        <tr key={ln.accountId} className="hover:bg-slate-50">
                          <td className="px-3 py-1.5 font-mono text-[10px] text-slate-500">{ln.code}</td>
                          <td className="px-2 py-1.5">{ln.name}</td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">{fmtIdr(ln.balanceIdr)}</td>
                        </tr>
                      ))}
                      {grp.extraRow && (
                        <tr className="bg-emerald-50/50 text-emerald-900">
                          <td className="px-3 py-1.5 font-mono text-[10px]">P&amp;L</td>
                          <td className="px-2 py-1.5 font-semibold">{grp.extraRow.label}</td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums font-semibold">{fmtIdr(grp.extraRow.value)}</td>
                        </tr>
                      )}
                      {rows.length === 0 && !grp.extraRow && (
                        <tr><td colSpan={3} className="px-3 py-4 text-center text-slate-400">No posted GL entries.</td></tr>
                      )}
                      <tr className="bg-slate-50 font-extrabold text-[#0f2547]">
                        <td colSpan={2} className="px-3 py-2">Total {grp.title.split(" ")[0]}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(grp.total)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0f2547]">
            <span>Total Liabilities + Equity (incl. Current Earnings)</span>
            <span className="font-mono tabular-nums">{fmtIdr(report.balanceSheet.totalLiabilitiesAndEquityIdr)}</span>
          </div>
        </div>
      )}

      {/* CASHFLOW */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "cashflow" && report.cashFlow && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <KpiCard label="Opening Cash" value={fmtIdr(report.cashFlow.openingCashIdr)} tone="navy" />
            <KpiCard label="Operating CF" value={fmtIdr(report.cashFlow.operatingCashFlowIdr)} tone="emerald" />
            <KpiCard label="Investing CF" value={fmtIdr(report.cashFlow.investingCashFlowIdr)} tone="orange" />
            <KpiCard label="Financing CF" value={fmtIdr(report.cashFlow.financingCashFlowIdr)} tone="navy" />
            <KpiCard
              label="Closing Cash"
              value={fmtIdr(report.cashFlow.closingCashIdr)}
              sub={report.cashFlow.equationBalanced ? "Equation Balanced ✓" : "Check Discrepancy"}
              tone="emerald"
            />
          </div>
          <button
            type="button"
            onClick={() => onNavigate("/cash-desk")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50"
          >
            Open Cash Desk (Cashbook / Bankbook) <ExternalLink size={12} />
          </button>
        </div>
      )}

      {/* CASH & BANK */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "cash-bank" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
            Cash &amp; Bank Balances (GL vs Payment Ledger Check)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3.5 py-2">Account</th>
                  <th className="px-3 py-2">Currency</th>
                  <th className="px-3 py-2 text-right">Opening</th>
                  <th className="px-3 py-2 text-right">Inflow</th>
                  <th className="px-3 py-2 text-right">Outflow</th>
                  <th className="px-3 py-2 text-right">GL Closing</th>
                  <th className="px-3 py-2 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.cashBank.map((a) => (
                  <tr key={a.accountId} className="hover:bg-slate-50">
                    <td className="px-3.5 py-2">
                      <span className="font-mono text-[10px] text-slate-500 mr-2">{a.code}</span>
                      <span className="font-bold text-[#0f2547]">{a.name}</span>
                    </td>
                    <td className="px-3 py-2 font-mono">{a.currency}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtIdr(a.openingIdr)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">{fmtIdr(a.inflowIdr)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700">{fmtIdr(a.outflowIdr)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">{fmtIdr(a.glClosingIdr)}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${Math.abs(a.varianceIdr) > 1 ? "text-amber-700 font-bold" : "text-slate-400"}`}>
                      {fmtIdr(a.varianceIdr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AR / AP AGING */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "aging" && (
        <div className="space-y-4">
          {[
            { label: "Accounts Receivable (AR) Aging", data: report.arAging },
            ...(report.apAging ? [{ label: "Accounts Payable (AP) Aging", data: report.apAging }] : []),
          ].map((block) => {
            const filtered = block.data.rows.filter((r) =>
              matchesSearchTerm(searchQuery, [r.reference, r.partyName, r.bucket, r.invoiceDate, r.dueDate])
            );
            const pg = paginateRows(filtered, page, pageSize);
            return (
              <div key={block.label} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">{block.label}</h3>
                  <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                    <span>Cur: <b>{fmtIdr(block.data.buckets.current)}</b></span>
                    <span>1–30d: <b>{fmtIdr(block.data.buckets.d1_30)}</b></span>
                    <span>31–60d: <b>{fmtIdr(block.data.buckets.d31_60)}</b></span>
                    <span>61–90d: <b>{fmtIdr(block.data.buckets.d61_90)}</b></span>
                    <span className="text-rose-700">&gt;90d: <b>{fmtIdr(block.data.buckets.over90)}</b></span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                      <tr>
                        <th className="px-3.5 py-2">Booking Ref</th>
                        <th className="px-3 py-2">Party</th>
                        <th className="px-3 py-2">Invoice</th>
                        <th className="px-3 py-2">Due</th>
                        <th className="px-3 py-2">Bucket</th>
                        <th className="px-3 py-2 text-right">Outstanding</th>
                        <th className="print:hidden px-3 py-2 text-right">Open</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pg.items.map((r) => (
                        <tr key={`${block.label}-${r.bookingId}`} className="hover:bg-slate-50">
                          <td className="px-3.5 py-2 font-mono font-bold text-[#0f2547]">{r.reference}</td>
                          <td className="px-3 py-2">{r.partyName}</td>
                          <td className="px-3 py-2 font-mono text-[11px]">{r.invoiceDate}</td>
                          <td className="px-3 py-2 font-mono text-[11px]">{r.dueDate}</td>
                          <td className="px-3 py-2 font-semibold">{r.bucket} ({r.daysOverdue}d)</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">{fmtIdr(r.outstandingIdr)}</td>
                          <td className="print:hidden px-3 py-2 text-right">
                            <button type="button" onClick={() => onOpenBooking(r.bookingId)} className="text-[11px] font-bold text-[#eb6c16] hover:underline">
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                      {pg.items.length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No open balances match the current filters.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <ReportPagination
                  page={pg.page}
                  totalPages={pg.totalPages}
                  total={pg.total}
                  startIndex={pg.startIndex}
                  endIndex={pg.endIndex}
                  pageSize={pg.pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* CUSTOMER / AGENT / VENDOR PROFITABILITY */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "customers" && renderPartyTable(report.customerProfitability, "client", "Customer Profitability (Direct Clients)")}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "agents" && renderPartyTable(report.agentProfitability, "client", "B2B Travel Agent Profitability")}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "vendors" && renderPartyTable(report.vendorProfitability, "vendor", "Vendor / Supplier Profitability & Spend")}

      {/* BOOKING PROFITABILITY (Redacts HPP/Vendor/Margin when CUSTOMER_FACING) */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "bookings" && (() => {
        const serviceOptions = Array.from(new Set(report.bookingProfitability.map((b) => b.service))).sort();
        const statusOptions = Array.from(new Set(report.bookingProfitability.map((b) => String(b.status || "Unknown")))).sort();
        const filtered = report.bookingProfitability.filter((b) => {
          if (bookingServiceFilter !== "ALL" && b.service !== bookingServiceFilter) return false;
          if (bookingStatusFilter !== "ALL" && String(b.status || "Unknown") !== bookingStatusFilter) return false;
          return matchesSearchTerm(searchQuery, [b.reference, b.service, b.status, b.clientName, b.vendorName, b.invoiceDate, b.clientCurrency]);
        });
        const pg = paginateRows(filtered, page, pageSize);
        return (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                  {isInternal ? "Booking Profitability & GL Status" : "Customer Booking Statement"}
                </h3>
                <span className="text-[11px] text-slate-500">
                  {filtered.length}{filtered.length !== report.bookingProfitability.length ? ` of ${report.bookingProfitability.length}` : ""} bookings
                </span>
              </div>
              <div className="print:hidden flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter bookings by service"
                  value={bookingServiceFilter}
                  onChange={(e) => setBookingServiceFilter(e.target.value)}
                  className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="ALL">All Services</option>
                  {serviceOptions.map((svc) => (
                    <option key={svc} value={svc}>{svc}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter bookings by status"
                  value={bookingStatusFilter}
                  onChange={(e) => setBookingStatusFilter(e.target.value)}
                  className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="ALL">All Statuses</option>
                  {statusOptions.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2">Ref</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Service</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Client</th>
                    {isInternal && <th className="px-3 py-2">Vendor</th>}
                    <th className="px-3 py-2 text-right">Sell (IDR)</th>
                    {isInternal && <th className="px-3 py-2 text-right">HPP (IDR)</th>}
                    {isInternal && <th className="px-3 py-2 text-right">Gross Profit</th>}
                    <th className="px-3 py-2 text-right">AR Bal</th>
                    <th className="print:hidden px-3 py-2 text-right">Drill-down</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pg.items.map((b) => (
                    <tr key={b.bookingId} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2 font-mono font-bold text-[#0f2547]">{b.reference}</td>
                      <td className="px-3 py-2 font-mono text-[11px]">{b.invoiceDate}</td>
                      <td className="px-3 py-2">{b.service}</td>
                      <td className="px-3 py-2">
                        <span className="inline-flex rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                          {b.status || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2">{b.clientName}</td>
                      {isInternal && <td className="px-3 py-2 text-slate-600">{b.vendorName}</td>}
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        <div>{fmtIdr(b.sellIdr)}</div>
                        <div className="text-[10px] text-slate-400">{b.clientCurrency}</div>
                      </td>
                      {isInternal && <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">{fmtIdr(b.hppIdr)}</td>}
                      {isInternal && <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-emerald-700">{fmtIdr(b.grossProfitIdr)}</td>}
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">{fmtIdr(b.arBalanceIdr)}</td>
                      <td className="print:hidden px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenBooking(b.bookingId)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-[#0f2547] hover:bg-slate-100"
                        >
                          Open <ExternalLink size={10} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {pg.items.length === 0 && (
                    <tr>
                      <td colSpan={isInternal ? 11 : 8} className="px-4 py-8 text-center text-slate-400">
                        No bookings match the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <ReportPagination
              page={pg.page}
              totalPages={pg.totalPages}
              total={pg.total}
              startIndex={pg.startIndex}
              endIndex={pg.endIndex}
              pageSize={pg.pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        );
      })()}

      {/* HOTEL & VISA */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "hotel-visa" && report.hotelReport && report.visaReport && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <h3 className="text-xs font-extrabold uppercase text-[#0f2547]">Hotel Performance</h3>
              <button type="button" onClick={() => onNavigate("/umrah")} className="text-[11px] font-bold text-[#eb6c16] hover:underline">
                Umrah Desk →
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 p-3 border-b border-slate-100 text-xs">
              <div><span className="text-slate-500">Stays:</span> <b>{report.hotelReport.staysTotal}</b></div>
              <div><span className="text-slate-500">Nights:</span> <b>{report.hotelReport.totalNights}</b></div>
              <div><span className="text-slate-500">Margin:</span> <b className="text-emerald-700">{fmtIdr(report.hotelReport.bookingMarginIdr)}</b></div>
            </div>
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                {report.hotelReport.hotels.map((h) => (
                  <tr key={h.hotelId}>
                    <td className="px-3.5 py-2">
                      <div className="font-bold text-[#0f2547]">{h.name}</div>
                      <div className="text-[10px] text-slate-500">{h.city} · {h.staysCount} stays / {h.totalNights} nights</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{fmtIdr(h.revenueIdr)}</td>
                    <td className="px-3.5 py-2 text-right font-mono font-bold text-emerald-700">{fmtIdr(h.grossProfitIdr)}</td>
                  </tr>
                ))}
                {report.hotelReport.hotels.length === 0 && (
                  <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">No hotel stays or bookings in range.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <h3 className="text-xs font-extrabold uppercase text-[#0f2547]">Visa Performance</h3>
              <button type="button" onClick={() => onNavigate("/travel-docs")} className="text-[11px] font-bold text-[#eb6c16] hover:underline">
                Visa &amp; Docs →
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 p-3 border-b border-slate-100 text-xs">
              <div><span className="text-slate-500">Apps:</span> <b>{report.visaReport.applicationsTotal}</b></div>
              <div><span className="text-slate-500">Exp &lt;30d:</span> <b className="text-amber-700">{report.visaReport.expiringWithin30Days}</b></div>
              <div><span className="text-slate-500">Margin:</span> <b className="text-emerald-700">{fmtIdr(report.visaReport.marginTotalIdr)}</b></div>
            </div>
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                {report.visaReport.byStatus.map((v) => (
                  <tr key={v.status}>
                    <td className="px-3.5 py-2 font-bold text-[#0f2547]">{v.status}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{v.count} apps</td>
                    <td className="px-3.5 py-2 text-right font-mono font-bold text-emerald-700">{fmtIdr(v.marginIdr)}</td>
                  </tr>
                ))}
                {report.visaReport.byStatus.length === 0 && (
                  <tr><td colSpan={3} className="px-4 py-6 text-center text-slate-400">No visa applications in range.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* OPERATIONAL PERFORMANCE */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "operations" && report.operations && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="Umrah Groups" value={`${report.operations.totalGroups}`} sub={`${report.operations.completedGroups} completed`} tone="navy" />
            <KpiCard label="Total Passengers" value={`${report.operations.totalPassengers}`} sub="Manifest linked" tone="emerald" />
            <KpiCard label="Flights Handled" value={`${report.operations.flightsTotal}`} sub={`Arr: ${report.operations.arrivalsCount} · Dep: ${report.operations.departuresCount}`} tone="orange" />
            <KpiCard label="Bus Utilization" value={fmtPct(report.operations.busUtilizationPct)} sub={`${report.operations.busPaxAssigned} / ${report.operations.totalBusCapacity} seats`} tone="navy" />
            <KpiCard label="Ziarat Departures" value={`${report.operations.ziaratDeparturesTotal}`} sub={`${report.operations.ziaratPaxBooked} pax booked`} tone="orange" />
            <KpiCard label="Vouchers Issued" value={`${report.operations.vouchersIssued} / ${report.operations.vouchersTotal}`} tone="emerald" />
            <KpiCard label="Operational Cost" value={fmtIdr(report.operations.operationalCostIdr)} tone="rose" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onNavigate("/umrah")} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50">
              Open Umrah Operations →
            </button>
            <button type="button" onClick={() => onNavigate("/travel-docs")} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50">
              Open Ziarat &amp; Visa Docs →
            </button>
          </div>
        </div>
      )}

      {/* FX GAIN / LOSS */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "fx" && report.fxReport && (() => {
        const filtered = report.fxReport.rows.filter((r) =>
          matchesSearchTerm(searchQuery, [r.journalNumber, r.accountCode, r.kind, r.currency, r.description])
        );
        const pg = paginateRows(filtered, page, pageSize);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <KpiCard label="Realized FX Gain (7110)" value={fmtIdr(report.fxReport.realizedGainIdr)} tone="emerald" />
              <KpiCard label="Realized FX Loss (7120)" value={fmtIdr(report.fxReport.realizedLossIdr)} tone="rose" />
              <KpiCard label="Unrealized FX Gain (7210)" value={fmtIdr(report.fxReport.unrealizedGainIdr)} tone="emerald" />
              <KpiCard label="Unrealized FX Loss (7220)" value={fmtIdr(report.fxReport.unrealizedLossIdr)} tone="rose" />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3.5 py-2">Date</th>
                      <th className="px-3 py-2">Journal</th>
                      <th className="px-3 py-2">Account</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">CCY</th>
                      <th className="px-3 py-2 text-right">Impact (IDR)</th>
                      <th className="px-3.5 py-2">Memo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pg.items.map((r, i) => (
                      <tr key={`${r.journalEntryId}-${r.accountCode}-${i}`}>
                        <td className="px-3.5 py-2 font-mono">{r.entryDate}</td>
                        <td className="px-3 py-2 font-mono font-bold text-[#0f2547]">{r.journalNumber}</td>
                        <td className="px-3 py-2 font-mono">{r.accountCode}</td>
                        <td className="px-3 py-2 font-semibold">{r.kind}</td>
                        <td className="px-3 py-2 font-mono">{r.currency}</td>
                        <td className={`px-3 py-2 text-right font-mono font-bold ${r.signedImpactIdr >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {fmtIdr(r.signedImpactIdr)}
                        </td>
                        <td className="px-3.5 py-2 text-slate-600">{r.description}</td>
                      </tr>
                    ))}
                    {pg.items.length === 0 && (
                      <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No posted FX gain/loss entries match the current filters.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <ReportPagination
                page={pg.page}
                totalPages={pg.totalPages}
                total={pg.total}
                startIndex={pg.startIndex}
                endIndex={pg.endIndex}
                pageSize={pg.pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          </div>
        );
      })()}

      {/* REMITTANCE REPORT */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "remittance" && report.remittanceReport && (() => {
        const filtered = report.remittanceReport.rows.filter((r) =>
          matchesSearchTerm(searchQuery, [r.paymentNumber, r.providerName, r.vendorName, r.status, r.sentDate])
        );
        const pg = paginateRows(filtered, page, pageSize);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <KpiCard label="Transfers" value={`${report.remittanceReport.transfersCount}`} sub={`Pending: ${report.remittanceReport.pendingCount} · Done: ${report.remittanceReport.completedCount}`} tone="navy" />
              <KpiCard label="Gross Sent (IDR)" value={fmtIdr(report.remittanceReport.grossSentIdr)} tone="orange" />
              <KpiCard label="Requested SAR" value={`SAR ${report.remittanceReport.totalRequestedSar.toLocaleString("en-US")}`} tone="navy" />
              <KpiCard label="Total Admin Fees" value={fmtIdr(report.remittanceReport.totalAdminFeeIdr)} tone="rose" />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3.5 py-2">Date</th>
                      <th className="px-3 py-2">Payment</th>
                      <th className="px-3 py-2">Provider</th>
                      <th className="px-3 py-2">Vendor</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Gross IDR</th>
                      <th className="px-3 py-2 text-right">SAR</th>
                      <th className="px-3 py-2 text-right">Admin Fee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pg.items.map((r) => (
                      <tr key={r.transferId}>
                        <td className="px-3.5 py-2 font-mono">{r.sentDate}</td>
                        <td className="px-3 py-2 font-mono font-bold text-[#0f2547]">{r.paymentNumber}</td>
                        <td className="px-3 py-2">{r.providerName}</td>
                        <td className="px-3 py-2">{r.vendorName}</td>
                        <td className="px-3 py-2 font-semibold">{r.status}</td>
                        <td className="px-3 py-2 text-right font-mono">{fmtIdr(r.grossSentIdr)}</td>
                        <td className="px-3 py-2 text-right font-mono">{r.requestedSar.toLocaleString("en-US")}</td>
                        <td className="px-3 py-2 text-right font-mono text-rose-700">{fmtIdr(r.adminFeeIdr)}</td>
                      </tr>
                    ))}
                    {pg.items.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-400">No remittance transfers match the current filters.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <ReportPagination
                page={pg.page}
                totalPages={pg.totalPages}
                total={pg.total}
                startIndex={pg.startIndex}
                endIndex={pg.endIndex}
                pageSize={pg.pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          </div>
        );
      })()}

      {/* SOURCE VS GL RECONCILIATION */}
      {report && activeDomain !== "tax" && activeDomain !== "audit" && activeSection === "gl-recon" && report.glCrossCheck && (() => {
        const recon = report.glCrossCheck.reconciliation;
        const filtered = recon.issues.filter((iss) => {
          if (reconSeverityFilter !== "ALL" && iss.severity !== reconSeverityFilter) return false;
          return matchesSearchTerm(searchQuery, [iss.code, iss.entityType, iss.reference, iss.detail]);
        });
        const pg = paginateRows(filtered, page, pageSize);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <KpiCard
                label="Revenue Variance"
                value={fmtIdr(report.glCrossCheck.revenueVarianceIdr)}
                sub={`GL: ${fmtIdr(report.glCrossCheck.glRevenueIdr)}`}
                tone={Math.abs(report.glCrossCheck.revenueVarianceIdr) < 1 ? "emerald" : "rose"}
              />
              <KpiCard
                label="HPP / COGS Variance"
                value={fmtIdr(report.glCrossCheck.hppVarianceIdr)}
                sub={`GL COGS: ${fmtIdr(report.glCrossCheck.glCogsIdr)}`}
                tone={Math.abs(report.glCrossCheck.hppVarianceIdr) < 1 ? "emerald" : "orange"}
              />
              <KpiCard
                label="Reconciliation Errors"
                value={String(recon.errorCount)}
                sub={`Checked ${recon.checkedJournals} journals`}
                tone={recon.errorCount === 0 ? "emerald" : "rose"}
              />
              <KpiCard
                label="Warnings"
                value={String(recon.warningCount)}
                sub={`${recon.checkedBookings} bookings · ${recon.checkedPayments} payments`}
                tone={recon.warningCount === 0 ? "emerald" : "orange"}
              />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                  Source Documents vs General Ledger Findings ({filtered.length})
                </h3>
                <div className="print:hidden flex items-center gap-2">
                  <select
                    aria-label="Filter reconciliation severity"
                    value={reconSeverityFilter}
                    onChange={(e) => setReconSeverityFilter(e.target.value as "ALL" | "ERROR" | "WARNING")}
                    className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                  >
                    <option value="ALL">All Severities</option>
                    <option value="ERROR">Errors Only</option>
                    <option value="WARNING">Warnings Only</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => onNavigate("/payment/accounting")}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#eb6c16] hover:underline"
                  >
                    Open Accounting &amp; GL <ExternalLink size={11} />
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3.5 py-2">Severity</th>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Entity</th>
                      <th className="px-3 py-2">Reference</th>
                      <th className="px-3 py-2">Detail</th>
                      <th className="print:hidden px-3.5 py-2 text-right">Drill-down</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pg.items.map((iss, idx) => (
                      <tr key={`${iss.entityType}-${iss.entityId}-${iss.code}-${idx}`} className="hover:bg-slate-50">
                        <td className="px-3.5 py-2">
                          <span
                            className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              iss.severity === "ERROR"
                                ? "bg-rose-100 text-rose-800 border border-rose-200"
                                : "bg-amber-100 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {iss.severity}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] font-semibold text-[#0f2547]">{iss.code}</td>
                        <td className="px-3 py-2 text-[11px] font-semibold text-slate-600">{iss.entityType}</td>
                        <td className="px-3 py-2 font-mono font-bold text-[#0f2547]">{iss.reference}</td>
                        <td className="px-3 py-2 text-slate-600">{iss.detail}</td>
                        <td className="print:hidden px-3.5 py-2 text-right">
                          {iss.entityType === "BOOKING" ? (
                            <button
                              type="button"
                              onClick={() => onOpenBooking(iss.entityId)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-[#0f2547] hover:bg-slate-100"
                            >
                              Booking <ExternalLink size={10} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onNavigate("/payment/accounting")}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-[#0f2547] hover:bg-slate-100"
                            >
                              GL <ExternalLink size={10} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {pg.items.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-emerald-700 font-semibold">
                          {recon.isClean
                            ? "All checked bookings, payments, and posted journals reconcile cleanly."
                            : "No reconciliation findings match the current filter."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <ReportPagination
                page={pg.page}
                totalPages={pg.totalPages}
                total={pg.total}
                startIndex={pg.startIndex}
                endIndex={pg.endIndex}
                pageSize={pg.pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          </div>
        );
      })()}

      {/* TAX REPORTS DOMAIN (Honest live scope only — no fabricated PPN/PPh/e-Faktur) */}
      {activeDomain === "tax" && isInternal && report?.taxReport && (() => {
        const tax = report.taxReport;
        const fmtMoney = (amt: number, ccy: string) =>
          `${ccy} ${Number(amt || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <Receipt size={15} className="shrink-0 text-amber-700" />
                <span>
                  <b>Verified Tax Scope:</b> Live Saudi HHR Ticket VAT and Party NPWP / Tax ID completeness from PostgreSQL. Indonesian PPN/PPh/e-Faktur schedules are intentionally omitted because no tax accounts or tax-rate columns exist in the current COA/schema.
                </span>
              </div>
              <div className="print:hidden flex items-center gap-3">
                <button type="button" onClick={() => onNavigate("/ticket/hhr")} className="font-bold underline hover:opacity-80">
                  HHR Tickets →
                </button>
                <button type="button" onClick={() => onNavigate("/settings")} className="font-bold underline hover:opacity-80">
                  Company Tax Settings →
                </button>
              </div>
            </div>

            {activeSection === "hhr-vat" && (() => {
              const statusOpts = Array.from(new Set(tax.hhrVat.rows.map((r) => r.status))).sort();
              const filtered = tax.hhrVat.rows.filter((r) => {
                if (hhrStatusFilter !== "ALL" && r.status !== hhrStatusFilter) return false;
                return matchesSearchTerm(searchQuery, [r.ticketNumber, r.pnr, r.route, r.status, r.currency, r.effectiveDate]);
              });
              const pg = paginateRows(filtered, page, pageSize);
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <KpiCard
                      label="HHR Tickets (Filtered)"
                      value={`${tax.hhrVat.ticketsCount}`}
                      sub={`${tax.hhrVat.ticketsWithVatCount} with VAT · ${tax.hhrVat.ticketsWithoutVatCount} without`}
                      tone="navy"
                    />
                    {tax.hhrVat.byCurrency.length > 0 ? (
                      tax.hhrVat.byCurrency.slice(0, 3).map((c) => (
                        <KpiCard
                          key={c.currency}
                          label={`VAT Total (${c.currency})`}
                          value={fmtMoney(c.vatTotal, c.currency)}
                          sub={`Fare: ${fmtMoney(c.fareTotal, c.currency)} · Gross: ${fmtMoney(c.grossTotal, c.currency)}`}
                          tone="orange"
                        />
                      ))
                    ) : (
                      <KpiCard label="VAT Total" value="—" sub="No HHR tickets in selected period/currency" tone="orange" />
                    )}
                  </div>

                  {tax.hhrVat.byRoute.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                        VAT Summary by Route &amp; Currency
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                            <tr>
                              <th className="px-3.5 py-2">Route</th>
                              <th className="px-3 py-2">CCY</th>
                              <th className="px-3 py-2 text-right">Tickets</th>
                              <th className="px-3 py-2 text-right">Fare Total</th>
                              <th className="px-3 py-2 text-right">VAT Total</th>
                              <th className="px-3.5 py-2 text-right">Gross Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tax.hhrVat.byRoute.map((rt) => (
                              <tr key={`${rt.route}-${rt.currency}`} className="hover:bg-slate-50">
                                <td className="px-3.5 py-2 font-bold text-[#0f2547]">{rt.route}</td>
                                <td className="px-3 py-2 font-mono">{rt.currency}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{rt.count}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(rt.fareTotal, rt.currency)}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-[#eb6c16]">{fmtMoney(rt.vatTotal, rt.currency)}</td>
                                <td className="px-3.5 py-2 text-right font-mono tabular-nums font-semibold">{fmtMoney(rt.grossTotal, rt.currency)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                        HHR Ticket VAT Detail ({filtered.length})
                      </h3>
                      <div className="print:hidden flex items-center gap-2">
                        <select
                          aria-label="Filter HHR tickets by status"
                          value={hhrStatusFilter}
                          onChange={(e) => setHhrStatusFilter(e.target.value)}
                          className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                        >
                          <option value="ALL">All Statuses</option>
                          {statusOpts.map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                          <tr>
                            <th className="px-3.5 py-2">Ticket No</th>
                            <th className="px-3 py-2">PNR</th>
                            <th className="px-3 py-2">Route</th>
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2 text-right">Fare</th>
                            <th className="px-3 py-2 text-right">VAT</th>
                            <th className="px-3.5 py-2 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pg.items.map((r) => (
                            <tr key={r.id} className="hover:bg-slate-50">
                              <td className="px-3.5 py-2 font-mono font-bold text-[#0f2547]">{r.ticketNumber}</td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{r.pnr || "—"}</td>
                              <td className="px-3 py-2">{r.route}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">{r.effectiveDate || "—"}</td>
                              <td className="px-3 py-2">
                                <span className="inline-flex rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                  {r.status}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(r.fareAmount, r.currency)}</td>
                              <td className={`px-3 py-2 text-right font-mono tabular-nums font-bold ${r.hasVat ? "text-[#eb6c16]" : "text-slate-400"}`}>
                                {fmtMoney(r.vatAmount, r.currency)}
                              </td>
                              <td className="px-3.5 py-2 text-right font-mono tabular-nums font-semibold">{fmtMoney(r.totalAmount, r.currency)}</td>
                            </tr>
                          ))}
                          {pg.items.length === 0 && (
                            <tr>
                              <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                                No HHR tickets match the selected date, currency, status, and search filters.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <ReportPagination
                      page={pg.page}
                      totalPages={pg.totalPages}
                      total={pg.total}
                      startIndex={pg.startIndex}
                      endIndex={pg.endIndex}
                      pageSize={pg.pageSize}
                      onPageChange={setPage}
                      onPageSizeChange={setPageSize}
                    />
                  </div>
                </div>
              );
            })()}

            {activeSection === "tax-id-audit" && (() => {
              const kindOpts = Array.from(new Set(tax.taxIdAudit.rows.map((r) => r.kind))).sort();
              const filtered = tax.taxIdAudit.rows.filter((r) => {
                if (taxIdPresenceFilter === "MISSING" && r.hasTaxId) return false;
                if (taxIdPresenceFilter === "PRESENT" && !r.hasTaxId) return false;
                if (taxPartyKindFilter !== "ALL" && r.kind !== taxPartyKindFilter) return false;
                return matchesSearchTerm(searchQuery, [r.code, r.name, r.kind, r.segment, r.country, r.taxNumber]);
              });
              const pg = paginateRows(filtered, page, pageSize);
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <KpiCard
                      label="Company NPWP / Tax ID"
                      value={tax.companyTaxNumber ? "Configured" : "Not Set"}
                      sub={tax.companyTaxNumber || "Update in Company Settings"}
                      tone={tax.companyTaxNumber ? "emerald" : "rose"}
                      onClick={() => onNavigate("/settings")}
                    />
                    <KpiCard
                      label="Total Parties"
                      value={`${tax.taxIdAudit.totalParties}`}
                      sub={tax.taxIdAudit.byKind.map((k) => `${k.kind}: ${k.total}`).join(" · ")}
                      tone="navy"
                    />
                    <KpiCard
                      label="With Tax ID / NPWP"
                      value={`${tax.taxIdAudit.withTaxIdCount}`}
                      sub={`Completeness: ${fmtPct(tax.taxIdAudit.completenessPct)}`}
                      tone="emerald"
                    />
                    <KpiCard
                      label="Missing Tax ID"
                      value={`${tax.taxIdAudit.missingTaxIdCount}`}
                      sub="Requires master-data follow-up"
                      tone={tax.taxIdAudit.missingTaxIdCount > 0 ? "orange" : "emerald"}
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                        Party Tax ID / NPWP Completeness ({filtered.length})
                      </h3>
                      <div className="print:hidden flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Filter by Tax ID completeness"
                          value={taxIdPresenceFilter}
                          onChange={(e) => setTaxIdPresenceFilter(e.target.value as "ALL" | "MISSING" | "PRESENT")}
                          className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                        >
                          <option value="ALL">All Parties</option>
                          <option value="MISSING">Missing Tax ID Only</option>
                          <option value="PRESENT">With Tax ID Only</option>
                        </select>
                        <select
                          aria-label="Filter by party kind"
                          value={taxPartyKindFilter}
                          onChange={(e) => setTaxPartyKindFilter(e.target.value)}
                          className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                        >
                          <option value="ALL">All Kinds</option>
                          {kindOpts.map((k) => (
                            <option key={k} value={k}>{k.toUpperCase()}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                          <tr>
                            <th className="px-3.5 py-2">Code</th>
                            <th className="px-3 py-2">Party</th>
                            <th className="px-3 py-2">Kind / Segment</th>
                            <th className="px-3 py-2">Country</th>
                            <th className="px-3 py-2">Tax ID / NPWP</th>
                            <th className="px-3 py-2">State</th>
                            <th className="print:hidden px-3.5 py-2 text-right">Drill-down</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pg.items.map((r) => (
                            <tr key={r.partyId} className="hover:bg-slate-50">
                              <td className="px-3.5 py-2 font-mono text-[11px] text-slate-600">{r.code}</td>
                              <td className="px-3 py-2 font-bold text-[#0f2547]">{r.name}</td>
                              <td className="px-3 py-2 text-[11px] uppercase text-slate-600">
                                {r.kind} <span className="text-slate-400">/ {r.segment}</span>
                              </td>
                              <td className="px-3 py-2 text-slate-600">{r.country}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">
                                {r.taxNumber || <span className="text-slate-400">Not recorded</span>}
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    r.hasTaxId
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : "bg-amber-50 text-amber-800 border border-amber-200"
                                  }`}
                                >
                                  {r.hasTaxId ? "COMPLETE" : "MISSING"}
                                </span>
                              </td>
                              <td className="print:hidden px-3.5 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => onOpenStatement(r.partyId, r.kind === "vendor" ? "vendor" : "client")}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-[#0f2547] hover:bg-slate-100"
                                >
                                  Statement <ExternalLink size={10} />
                                </button>
                              </td>
                            </tr>
                          ))}
                          {pg.items.length === 0 && (
                            <tr>
                              <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                                No parties match the current filters.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <ReportPagination
                      page={pg.page}
                      totalPages={pg.totalPages}
                      total={pg.total}
                      startIndex={pg.startIndex}
                      endIndex={pg.endIndex}
                      pageSize={pg.pageSize}
                      onPageChange={setPage}
                      onPageSizeChange={setPageSize}
                    />
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })()}

      {/* AUDIT REPORTS DOMAIN (Admin-only, server-paginated, unified across 3 audit tables) */}
      {activeDomain === "audit" && isAdmin && (
        <div className="space-y-4">
          {auditError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              {auditError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Audit Events"
              value={auditData ? auditData.summary.total.toLocaleString("en-US") : "—"}
              sub={auditData ? `${auditData.summary.uniqueActors} unique actors` : "Loading..."}
              tone="navy"
            />
            <KpiCard
              label="Accounting & Settings"
              value={auditData ? auditData.summary.bySource.ACCOUNTING.toLocaleString("en-US") : "—"}
              sub="Journals, fees, periods, backup"
              tone="emerald"
              onClick={() => setAuditSource("ACCOUNTING")}
            />
            <KpiCard
              label="HHR Rail Events"
              value={auditData ? auditData.summary.bySource.HHR.toLocaleString("en-US") : "—"}
              sub="Tickets, scans, reconciliations"
              tone="orange"
              onClick={() => setAuditSource("HHR")}
            />
            <KpiCard
              label="Travel Docs Events"
              value={auditData ? auditData.summary.bySource.TRAVEL_DOCS.toLocaleString("en-US") : "—"}
              sub="Visa, vouchers, status history"
              tone="navy"
              onClick={() => setAuditSource("TRAVEL_DOCS")}
            />
          </div>

          {auditData?.truncatedSources &&
            Object.values(auditData.truncatedSources).some(Boolean) && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
                Showing latest 5,000 events per source in this date range. Narrow the From/To dates to inspect older records.
              </div>
            )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <ScrollText size={14} className="text-[#eb6c16]" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">
                  Unified Audit Trail ({auditData?.allFilteredCount ?? 0})
                </h3>
              </div>
              <div className="print:hidden flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter audit source"
                  value={auditSource}
                  onChange={(e) => setAuditSource(e.target.value as AuditSourceFilter)}
                  className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="ALL">All Sources</option>
                  <option value="ACCOUNTING">Accounting &amp; Settings</option>
                  <option value="HHR">HHR Rail</option>
                  <option value="TRAVEL_DOCS">Travel Docs</option>
                </select>
                <select
                  aria-label="Filter audit action"
                  value={auditAction}
                  onChange={(e) => setAuditAction(e.target.value)}
                  className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="ALL">All Actions</option>
                  {(auditData?.facetOptions.actions || []).map((act) => (
                    <option key={act} value={act}>{act}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter audit entity type"
                  value={auditEntityType}
                  onChange={(e) => setAuditEntityType(e.target.value)}
                  className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="ALL">All Entities</option>
                  {(auditData?.facetOptions.entityTypes || []).map((et) => (
                    <option key={et} value={et}>{et}</option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="Filter audit actor"
                  value={auditActor}
                  onChange={(e) => setAuditActor(e.target.value)}
                  placeholder="Actor email..."
                  className="h-7 w-36 rounded-md border border-slate-300 bg-white px-2 text-[11px] outline-none focus:border-[#eb6c16]"
                />
                <button
                  type="button"
                  onClick={() => void loadAuditLogs()}
                  disabled={auditLoading}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-bold text-[#0f2547] hover:bg-slate-100 disabled:opacity-50"
                >
                  <RefreshCw size={11} className={auditLoading ? "animate-spin" : ""} /> Reload
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/70 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2">Timestamp (UTC)</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2">Event / Action</th>
                    <th className="px-3 py-2">Entity</th>
                    <th className="px-3 py-2">Reference</th>
                    <th className="px-3 py-2">Actor</th>
                    <th className="px-3 py-2">Outcome</th>
                    <th className="px-3.5 py-2">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(auditData?.items || []).map((r) => (
                    <tr key={r.key} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2 font-mono text-[11px] whitespace-nowrap text-slate-600">
                        {r.createdAt ? r.createdAt.replace("T", " ").slice(0, 19) : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                            r.source === "ACCOUNTING"
                              ? "bg-slate-50 text-[#0f2547] border-slate-200"
                              : r.source === "HHR"
                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                : "bg-sky-50 text-sky-800 border-sky-200"
                          }`}
                        >
                          {r.source}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] font-bold text-[#0f2547]">{r.event}</td>
                      <td className="px-3 py-2 text-[11px] font-semibold text-slate-600">{r.entityType}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{r.reference || "—"}</td>
                      <td className="px-3 py-2 text-[11px] text-slate-700">{r.actor}</td>
                      <td className="px-3 py-2 text-[11px] font-semibold text-slate-600">{r.result || "—"}</td>
                      <td className="px-3.5 py-2 text-slate-600 max-w-[320px] truncate" title={r.detail}>
                        {r.detail}
                      </td>
                    </tr>
                  ))}
                  {!auditLoading && (auditData?.items?.length || 0) === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No audit events match the selected source, date range, and filters.
                      </td>
                    </tr>
                  )}
                  {auditLoading && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Loading unified audit trail from PostgreSQL...
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {auditData && (
              <ReportPagination
                page={auditData.page}
                totalPages={auditData.totalPages}
                total={auditData.allFilteredCount}
                startIndex={auditData.startIndex}
                endIndex={auditData.endIndex}
                pageSize={auditData.pageSize}
                onPageChange={setAuditPage}
                onPageSizeChange={setPageSize}
              />
            )}
          </div>

          <div className="print:hidden flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate("/settings/access")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50"
            >
              Settings Audit Log →
            </button>
            <button
              type="button"
              onClick={() => onNavigate("/payment")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50"
            >
              Cash Desk Audit View →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
