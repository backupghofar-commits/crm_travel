"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileClock,
  FileText,
  History,
  Layers,
  MapPin,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Stamp,
  Trash2,
  GitBranch,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import {
  DEPARTURE_STATUSES,
  TRAVEL_DOC_CATEGORIES,
  TRAVEL_DOC_STATUSES,
  TRAVEL_SERVICE_CATEGORIES,
  VISA_APP_STATUSES,
  VISA_TYPES,
  VOUCHER_STATUSES,
  VOUCHER_TYPES,
  computePricingIdr,
  evaluateDocumentExpiry,
  safeCsvCell,
  summarizeTravelDocsOverview,
  type ServiceVoucherItem,
  type TravelDocAuditLogItem,
  type TravelDocumentItem,
  type TravelServiceCatalogItem,
  type VisaApplicationItem,
  type ZiaratDepartureItem,
  type ZiaratPackageItem,
} from "@/lib/travel-docs";
import { parseTravelDocsTab } from "@/lib/erp-nav";
import { EmptyState, ErrorState, PageLoadingState } from "@/components/ui-states";

type HubTab =
  | "overview"
  | "packages"
  | "catalog"
  | "departures"
  | "visas"
  | "documents"
  | "providers"
  | "vouchers"
  | "audit";

interface RefBooking {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  vendorId: number | null;
  clientCurrency: string;
  vendorCurrency: string;
  sell: string;
  hpp: string;
  status: string;
  invoiceDate: string;
}

interface RefParty {
  id: number;
  name: string;
  code: string;
  kind: string;
}

interface RefShirka {
  id: number;
  code: string;
  name: string;
  vendorPartyId: number | null;
  licenseNumber: string | null;
  contactName: string | null;
  contactPhone: string | null;
  city: string | null;
  country: string | null;
  status: string;
}

interface RefGroup {
  id: number;
  groupCode: string;
  name: string;
  departureDate: string;
  returnDate: string;
}

interface RefPassenger {
  id: number;
  groupId: number | null;
  fullName: string;
  passportNumber: string | null;
  passportExpiry: string | null;
  nationality: string | null;
  status: string;
}

interface RefPgDoc {
  id: number;
  documentNumber: string;
  documentType: string;
  bookingId: number;
  title: string;
  fileName: string | null;
  issueDate: string;
}

interface OverviewPayload {
  catalog: TravelServiceCatalogItem[];
  packages: ZiaratPackageItem[];
  departures: ZiaratDepartureItem[];
  visaApplications: VisaApplicationItem[];
  documents: TravelDocumentItem[];
  vouchers: ServiceVoucherItem[];
  auditLogs: TravelDocAuditLogItem[];
  bookingsRef: RefBooking[];
  partiesRef: RefParty[];
  shirkasRef: RefShirka[];
  groupsRef: RefGroup[];
  passengersRef: RefPassenger[];
  hhrPassengersRef: Array<{ id: number; fullName: string; passportNumber: string | null; nationality: string | null }>;
  pgDocsRef: RefPgDoc[];
  crmPackagesRef: Array<{ id?: string; code?: string; name?: string; category?: string; currency?: string; sellPrice?: number; hppCost?: number }>;
}

export interface TravelDocsHubProps {
  initialTab?: HubTab;
  currentUserRole?: string;
  onNavigate: (path: string) => void;
  onOpenBooking?: (bookingId: number) => void;
  onOpenLegacyDoc?: (docType: "VOUCHER" | "CL", bookingId: number) => void;
  onToast: (message: string) => void;
}

const TAB_ITEMS: Array<{ id: HubTab; label: string; icon: React.FC<{ size?: number }> }> = [
  { id: "overview", label: "Overview", icon: ClipboardCheck },
  { id: "packages", label: "Ziarat Packages", icon: MapPin },
  { id: "catalog", label: "Service Catalog", icon: Layers },
  { id: "departures", label: "Departures", icon: CalendarDays },
  { id: "visas", label: "Visa Applications", icon: Stamp },
  { id: "documents", label: "Visa Documents", icon: FileClock },
  { id: "providers", label: "Providers / Shirkas", icon: Building2 },
  { id: "vouchers", label: "Vouchers & CL", icon: FileText },
  { id: "audit", label: "Audit & Versions", icon: History },
];

function fmtIdr(val: number | string): string {
  return `IDR ${Math.round(Number(val) || 0).toLocaleString("id-ID")}`;
}

function fmtMoney(val: number | string, ccy = "SAR"): string {
  return `${ccy} ${Number(val || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function badgeClass(status: string): string {
  const s = String(status || "").toUpperCase();
  if (["ISSUED", "APPROVED", "VERIFIED", "CONFIRMED", "COMPLETED", "ACTIVE", "VALID"].includes(s)) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (["EXPIRED", "REJECTED", "CANCELLED"].includes(s)) {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (["EXPIRING_SOON", "PROCESSING", "SUBMITTED", "IN_PROGRESS", "SENT", "PENDING"].includes(s)) {
    return "bg-amber-50 text-amber-800 border-amber-200";
  }
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function TravelDocsHub({
  initialTab = "overview",
  currentUserRole,
  onNavigate,
  onOpenBooking,
  onOpenLegacyDoc,
  onToast,
}: TravelDocsHubProps) {
  const [tab, setTab] = useState<HubTab>(() => {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search).get("tab");
      if (qs) return parseTravelDocsTab(qs);
    }
    return initialTab;
  });
  const selectTab = useCallback((next: HubTab) => {
    setTab(next);
    if (typeof window !== "undefined" && window.location.pathname === "/travel-docs") {
      const url = next === "overview" ? "/travel-docs" : `/travel-docs?tab=${encodeURIComponent(next)}`;
      window.history.replaceState({}, "", url);
    }
  }, []);
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  const canWrite = currentUserRole !== "viewer";
  const canDelete = currentUserRole === "admin" || currentUserRole === "finance";
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await apiFetch("/api/travel-docs/overview", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Unable to load travel docs overview.");
      setData(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load travel docs overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search).get("tab");
      if (qs) {
        setTab(parseTravelDocsTab(qs));
        return;
      }
    }
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromUrl = () => {
      if (window.location.pathname !== "/travel-docs") return;
      const qs = new URLSearchParams(window.location.search).get("tab");
      setTab(parseTravelDocsTab(qs));
    };
    window.addEventListener("popstate", syncFromUrl);
    window.addEventListener("ais:navigate", syncFromUrl);
    return () => {
      window.removeEventListener("popstate", syncFromUrl);
      window.removeEventListener("ais:navigate", syncFromUrl);
    };
  }, []);

  // Forms state
  const [pkgForm, setPkgForm] = useState({
    code: "", name: "", city: "Makkah & Madinah", durationDays: "1", minPax: "1", maxPax: "45",
    shirkaId: "", vendorPartyId: "", currency: "SAR", providerCost: "", sellPrice: "", fxRateToIdr: "4300",
    highlights: "", inclusions: "",
  });
  const [catForm, setCatForm] = useState({
    code: "", name: "", category: "ZIARAT", city: "Makkah", durationLabel: "Full Day",
    shirkaId: "", vendorPartyId: "", currency: "SAR", providerCost: "", sellPrice: "", fxRateToIdr: "4300",
    validityDays: "90", requiredDocs: "Passport, Visa", description: "",
  });
  const [depForm, setDepForm] = useState({
    packageId: "", bookingId: "", groupId: "", shirkaId: "", vendorPartyId: "",
    departureDate: today, returnDate: today, paxQuota: "20", paxBooked: "0",
    guideName: "", guidePhone: "", meetingPoint: "",
    currency: "SAR", providerCostTotal: "", sellPriceTotal: "", fxRateToIdr: "4300", notes: "",
  });
  const [visaForm, setVisaForm] = useState({
    bookingId: "", passengerId: "", applicantName: "", passportNumber: "", passportExpiry: "",
    nationality: "IDN", visaType: "UMRAH_VISA", shirkaId: "", vendorPartyId: "",
    mofaNumber: "", visaNumber: "", submittedDate: "", issuedDate: "", expiryDate: "",
    currency: "SAR", providerCost: "", sellPrice: "", fxRateToIdr: "4300", status: "DRAFT", notes: "",
  });
  const [docForm, setDocForm] = useState({
    bookingId: "", visaApplicationId: "", departureId: "", passengerId: "", pgDocumentId: "",
    docCategory: "VISA", title: "", documentNumber: "", issueDate: today, expiryDate: "",
    processingStatus: "PENDING", fileUrl: "", fileName: "", notes: "",
  });
  const [voucherForm, setVoucherForm] = useState({
    voucherType: "SERVICE_VOUCHER", bookingId: "", serviceCatalogId: "", departureId: "",
    visaApplicationId: "", shirkaId: "", vendorPartyId: "", title: "",
    serviceDate: today, validUntil: "", issueDate: today, paxCount: "1",
    confirmationRef: "", meetingInfo: "", currency: "SAR", providerCost: "", sellPrice: "",
    fxRateToIdr: "4300", status: "ISSUED", notes: "",
  });

  const bookingMap = useMemo(() => new Map((data?.bookingsRef || []).map((b) => [b.id, b])), [data]);
  const partyMap = useMemo(() => new Map((data?.partiesRef || []).map((p) => [p.id, p])), [data]);
  const shirkaMap = useMemo(() => new Map((data?.shirkasRef || []).map((s) => [s.id, s])), [data]);
  const pkgMap = useMemo(() => new Map((data?.packages || []).map((p) => [p.id, p])), [data]);

  const summary = useMemo(() => {
    if (!data) return null;
    return summarizeTravelDocsOverview({
      todayDate: today,
      departures: data.departures,
      visaApplications: data.visaApplications,
      documents: data.documents,
      vouchers: data.vouchers,
    });
  }, [data, today]);

  const q = search.trim().toLowerCase();

  async function submitJson(url: string, method: "POST" | "PATCH" | "DELETE", body: unknown, successMsg: string, onDone?: () => void) {
    setSaving(true);
    try {
      const r = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "DELETE" ? undefined : JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Request failed.");
      onToast(successMsg);
      onDone?.();
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Operation failed.");
    } finally {
      setSaving(false);
    }
  }

  async function openVoucherPdf(voucher: ServiceVoucherItem, internal = false) {
    try {
      const url = `/api/travel-docs/vouchers/${voucher.id}/pdf${internal ? "?internal=1" : ""}`;
      const r = await apiFetch(url);
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || "Unable to export PDF.");
      }
      const blob = await r.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `${voucher.voucherNumber.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      onToast(`PDF exported: ${voucher.voucherNumber}`);
      void load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "PDF export failed.");
    }
  }

  function exportAuditCsv() {
    if (!data) return;
    const headers = ["Timestamp", "Entity", "Entity ID", "Version", "Action", "Previous Status", "New Status", "Actor", "Summary"];
    const rows = data.auditLogs.map((l) => [
      l.createdAt, l.entityType, l.entityId, l.version ?? "", l.action,
      l.previousStatus ?? "", l.newStatus ?? "", l.actorEmail ?? "", l.summary,
    ]);
    const csv = [headers.map(safeCsvCell).join(","), ...rows.map((r) => r.map(safeCsvCell).join(","))].join("\n");
    downloadCsv(`travel-docs-audit-${today}.csv`, csv);
  }

  const expiryAlerts = useMemo(() => {
    if (!data) return [];
    const list: Array<{ kind: string; code: string; title: string; expiryDate: string; state: string; label: string }> = [];
    for (const d of data.documents) {
      if (!d.isLatest || d.processingStatus === "SUPERSEDED") continue;
      const ev = evaluateDocumentExpiry(d.expiryDate, today, 30);
      if (ev.state === "EXPIRED" || ev.state === "EXPIRING_SOON") {
        list.push({ kind: d.docCategory, code: `${d.docCode} v${d.version}`, title: d.title, expiryDate: d.expiryDate || "", state: ev.state, label: ev.label });
      }
    }
    for (const v of data.visaApplications) {
      if (v.status === "CANCELLED") continue;
      const ev = evaluateDocumentExpiry(v.expiryDate, today, 30);
      if (ev.state === "EXPIRED" || ev.state === "EXPIRING_SOON") {
        list.push({ kind: "VISA APP", code: v.applicationCode, title: v.applicantName, expiryDate: v.expiryDate || "", state: ev.state, label: ev.label });
      }
    }
    return list.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  }, [data, today]);

  const inputCls = "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0f2547] focus:outline-none";
  const btnPrimary = "inline-flex items-center gap-1.5 rounded-lg bg-[#0f2547] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1a3a6b] disabled:opacity-50";
  const btnAccent = "inline-flex items-center gap-1.5 rounded-lg bg-[#eb6c16] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#d65e0e] disabled:opacity-50";
  const btnOutline = "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50";

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">ZIARAT, VISA &amp; DOCUMENTS</div>
          <h1>Ziarat, Visa &amp; Travel Documents</h1>
          <p>
            Consolidated packages, service catalog, departures, visa processing, versioned documents, provider/shirka costs, and printable vouchers linked to existing bookings.
          </p>
        </div>
        <div className="action-row flex flex-wrap items-center gap-2">
          <button type="button" className={btnOutline} onClick={() => onNavigate("/visa")}>
            <Stamp size={14} /> Visa Bookings
          </button>
          <button type="button" className={btnOutline} onClick={() => onNavigate("/other")}>
            <MapPin size={14} /> Ziarat &amp; City Tour
          </button>
          <button type="button" className={btnOutline} onClick={() => onNavigate("/umrah")}>
            <PackageCheck size={14} /> Umrah Ops
          </button>
          <button type="button" className={btnOutline} onClick={() => onNavigate("/storage")}>
            <FileText size={14} /> Document Vault
          </button>
          <button type="button" className={btnOutline} onClick={() => onNavigate("/bookings")}>
            <CalendarDays size={14} /> All Bookings
          </button>
          <button type="button" className={btnOutline} onClick={() => onNavigate("/invoice")}>
            <FileText size={14} /> Invoices &amp; Legacy Docs
          </button>
          <button type="button" className={btnOutline} onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {TAB_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active ? "bg-[#0f2547] text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon size={13} />
              <span>{item.label}</span>
              {item.id === "documents" && expiryAlerts.length > 0 && (
                <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? "bg-[#eb6c16] text-white" : "bg-rose-100 text-rose-700"}`}>
                  {expiryAlerts.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Global Search */}
      {tab !== "overview" && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
          <Search size={14} className="text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by code, name, passport, booking reference, or provider..."
            className="w-full bg-transparent text-xs text-slate-800 focus:outline-none"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} className="text-[11px] font-semibold text-slate-500 hover:text-slate-800">
              Clear
            </button>
          )}
        </div>
      )}

      {error && data && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="font-semibold underline">Retry</button>
        </div>
      )}

      {loading && !data ? (
        <PageLoadingState label="Loading Ziarat, Visa & Travel Documents…" />
      ) : error && !data ? (
        <ErrorState
          title="Travel Docs unavailable"
          detail={error}
          onRetry={() => void load()}
          retryLabel="Retry"
        />
      ) : !data || !summary ? null : (
        <>
          {/* ================= OVERVIEW TAB ================= */}
          {tab === "overview" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Active Departures</div>
                  <div className="mt-1 text-2xl font-bold text-[#0f2547]">{summary.activeDepartures}</div>
                  <div className="mt-1 text-[11px] text-slate-500">{data.packages.length} Ziarat packages</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Visa Pipeline</div>
                  <div className="mt-1 text-2xl font-bold text-[#eb6c16]">{summary.visaDraftOrPending}</div>
                  <div className="mt-1 text-[11px] text-slate-500">{summary.visaIssued} issued · {summary.visaRejected} rejected</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Expiry Alerts (&le;30d)</div>
                  <div className="mt-1 text-2xl font-bold text-rose-600">{summary.expiredDocsCount + summary.expiringDocsCount}</div>
                  <div className="mt-1 text-[11px] text-slate-500">{summary.expiredDocsCount} expired · {summary.expiringDocsCount} expiring soon</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Vouchers &amp; CL</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-700">{summary.activeVouchersCount}</div>
                  <div className="mt-1 text-[11px] text-slate-500">{summary.completedVouchersCount} completed</div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-semibold uppercase text-slate-500">Total Provider Cost (HPP)</div>
                  <div className="mt-1 text-lg font-bold text-slate-900">{fmtIdr(summary.totalProviderCostIdr)}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-semibold uppercase text-slate-500">Total Customer Sell Price</div>
                  <div className="mt-1 text-lg font-bold text-[#0f2547]">{fmtIdr(summary.totalSellPriceIdr)}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-semibold uppercase text-slate-500">Estimated Margin</div>
                  <div className={`mt-1 text-lg font-bold ${summary.totalMarginIdr >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                    {fmtIdr(summary.totalMarginIdr)}
                  </div>
                </div>
              </div>

              {/* Expiry alerts table */}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-[#0f2547]">
                    <AlertTriangle size={15} className="text-amber-600" /> Document &amp; Visa Expiry Tracker
                  </h2>
                  <button type="button" className={btnOutline} onClick={() => setTab("documents")}>
                    Open Documents
                  </button>
                </div>
                {expiryAlerts.length === 0 ? (
                  <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                    All tracked documents and visas are currently valid beyond 30 days.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Category</th>
                          <th className="py-2 pr-3">Code</th>
                          <th className="py-2 pr-3">Document / Applicant</th>
                          <th className="py-2 pr-3">Expiry Date</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {expiryAlerts.slice(0, 12).map((a, idx) => (
                          <tr key={`${a.code}-${idx}`}>
                            <td className="py-2 pr-3 font-medium">{a.kind}</td>
                            <td className="py-2 pr-3 font-mono text-[11px]">{a.code}</td>
                            <td className="py-2 pr-3">{a.title}</td>
                            <td className="py-2 pr-3">{a.expiryDate}</td>
                            <td className="py-2">
                              <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(a.state)}`}>
                                {a.label}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= ZIARAT PACKAGES ================= */}
          {tab === "packages" && (
            <div className="space-y-4">
              {canWrite && (
                <form
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitJson(
                      "/api/travel-docs/packages",
                      "POST",
                      pkgForm,
                      "Ziarat package saved.",
                      () => setPkgForm({ ...pkgForm, code: "", name: "", providerCost: "", sellPrice: "", highlights: "", inclusions: "" })
                    );
                  }}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0f2547]">Add Ziarat Package</h2>
                    <span className="text-[11px] text-slate-500">Maintains provider cost (HPP) and customer sell price separately</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <input className={inputCls} placeholder="Code (auto if blank)" value={pkgForm.code} onChange={(e) => setPkgForm({ ...pkgForm, code: e.target.value })} />
                    <input className={inputCls} required placeholder="Package Name *" value={pkgForm.name} onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })} />
                    <input className={inputCls} placeholder="City" value={pkgForm.city} onChange={(e) => setPkgForm({ ...pkgForm, city: e.target.value })} />
                    <input className={inputCls} type="number" min={1} placeholder="Days" value={pkgForm.durationDays} onChange={(e) => setPkgForm({ ...pkgForm, durationDays: e.target.value })} />
                    <select className={inputCls} value={pkgForm.shirkaId} onChange={(e) => setPkgForm({ ...pkgForm, shirkaId: e.target.value })}>
                      <option value="">Provider / Shirka (optional)</option>
                      {data.shirkasRef.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                    </select>
                    <select className={inputCls} value={pkgForm.currency} onChange={(e) => setPkgForm({ ...pkgForm, currency: e.target.value, fxRateToIdr: e.target.value === "IDR" ? "1" : e.target.value === "USD" ? "16200" : "4300" })}>
                      <option value="SAR">SAR</option>
                      <option value="USD">USD</option>
                      <option value="IDR">IDR</option>
                    </select>
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Provider Cost (HPP)" value={pkgForm.providerCost} onChange={(e) => setPkgForm({ ...pkgForm, providerCost: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Customer Sell Price" value={pkgForm.sellPrice} onChange={(e) => setPkgForm({ ...pkgForm, sellPrice: e.target.value })} />
                    <input className={inputCls} placeholder="Highlights" value={pkgForm.highlights} onChange={(e) => setPkgForm({ ...pkgForm, highlights: e.target.value })} />
                    <input className={inputCls} placeholder="Inclusions" value={pkgForm.inclusions} onChange={(e) => setPkgForm({ ...pkgForm, inclusions: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={1} placeholder="FX to IDR" value={pkgForm.fxRateToIdr} onChange={(e) => setPkgForm({ ...pkgForm, fxRateToIdr: e.target.value })} />
                    <button type="submit" disabled={saving} className={btnPrimary}>
                      <Plus size={14} /> Save Package
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Package</th>
                      <th className="px-3 py-2">City / Duration</th>
                      <th className="px-3 py-2">Provider / Shirka</th>
                      <th className="px-3 py-2 text-right">HPP Cost</th>
                      <th className="px-3 py-2 text-right">Sell Price</th>
                      <th className="px-3 py-2 text-right">Margin</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.packages
                      .filter((p) => !q || `${p.code} ${p.name} ${p.city}`.toLowerCase().includes(q))
                      .map((p) => {
                        const calc = computePricingIdr({ currency: p.currency, providerCost: p.providerCost, sellPrice: p.sellPrice, fxRateToIdr: p.fxRateToIdr });
                        return (
                          <tr key={p.id}>
                            <td className="px-3 py-2 font-mono text-[11px] font-semibold">{p.code}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-900">{p.name}</div>
                              {p.inclusions && <div className="text-[11px] text-slate-500">{p.inclusions}</div>}
                            </td>
                            <td className="px-3 py-2">{p.city} · {p.durationDays}d ({p.minPax}–{p.maxPax} pax)</td>
                            <td className="px-3 py-2">{p.shirkaId ? shirkaMap.get(p.shirkaId)?.name : p.vendorPartyId ? partyMap.get(p.vendorPartyId)?.name : "—"}</td>
                            <td className="px-3 py-2 text-right">{fmtMoney(p.providerCost, p.currency)}</td>
                            <td className="px-3 py-2 text-right font-semibold text-[#0f2547]">{fmtMoney(p.sellPrice, p.currency)}</td>
                            <td className="px-3 py-2 text-right text-emerald-700 font-semibold">{fmtMoney(calc.marginAmount, calc.currency)} ({calc.marginPct}%)</td>
                            <td className="px-3 py-2 text-right">
                              {canDelete && (
                                <button type="button" onClick={() => void submitJson(`/api/travel-docs/packages/${p.id}`, "DELETE", undefined, "Package deleted.")} className="text-rose-600 hover:text-rose-800" title="Delete package">
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    {data.packages.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-6">
                          <EmptyState
                            title="No Ziarat packages created yet"
                            detail="Packages define city itineraries, provider costs (HPP), and customer sell prices separately before scheduling departures."
                            action={
                              <button type="button" className={btnOutline} onClick={() => onNavigate("/umrah")}>
                                Manage Shirkas &amp; Providers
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
          )}

          {/* ================= SERVICE CATALOG ================= */}
          {tab === "catalog" && (
            <div className="space-y-4">
              {canWrite && (
                <form
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitJson(
                      "/api/travel-docs/catalog",
                      "POST",
                      catForm,
                      "Service catalog item saved.",
                      () => setCatForm({ ...catForm, code: "", name: "", providerCost: "", sellPrice: "", description: "" })
                    );
                  }}
                >
                  <h2 className="text-sm font-bold text-[#0f2547]">Add Service Catalog Entry</h2>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <input className={inputCls} placeholder="Code (auto)" value={catForm.code} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} />
                    <input className={inputCls} required placeholder="Service Name *" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} />
                    <select className={inputCls} value={catForm.category} onChange={(e) => setCatForm({ ...catForm, category: e.target.value })}>
                      {TRAVEL_SERVICE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input className={inputCls} placeholder="City" value={catForm.city} onChange={(e) => setCatForm({ ...catForm, city: e.target.value })} />
                    <select className={inputCls} value={catForm.currency} onChange={(e) => setCatForm({ ...catForm, currency: e.target.value, fxRateToIdr: e.target.value === "IDR" ? "1" : e.target.value === "USD" ? "16200" : "4300" })}>
                      <option value="SAR">SAR</option>
                      <option value="USD">USD</option>
                      <option value="IDR">IDR</option>
                    </select>
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Provider Cost (HPP)" value={catForm.providerCost} onChange={(e) => setCatForm({ ...catForm, providerCost: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Customer Sell Price" value={catForm.sellPrice} onChange={(e) => setCatForm({ ...catForm, sellPrice: e.target.value })} />
                    <input className={inputCls} placeholder="Required Docs (e.g. Passport, Photo)" value={catForm.requiredDocs} onChange={(e) => setCatForm({ ...catForm, requiredDocs: e.target.value })} />
                    <select className={inputCls} value={catForm.shirkaId} onChange={(e) => setCatForm({ ...catForm, shirkaId: e.target.value })}>
                      <option value="">Provider / Shirka</option>
                      {data.shirkasRef.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <input className={inputCls} type="number" min={1} placeholder="Validity (days)" value={catForm.validityDays} onChange={(e) => setCatForm({ ...catForm, validityDays: e.target.value })} />
                    <input className={inputCls} placeholder="Description" value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} />
                    <button type="submit" disabled={saving} className={btnPrimary}><Plus size={14} /> Add to Catalog</button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Service</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Required Docs</th>
                      <th className="px-3 py-2 text-right">HPP</th>
                      <th className="px-3 py-2 text-right">Sell</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.catalog
                      .filter((c) => !q || `${c.code} ${c.name} ${c.category} ${c.city || ""}`.toLowerCase().includes(q))
                      .map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-2 font-mono text-[11px] font-semibold">{c.code}</td>
                          <td className="px-3 py-2 font-semibold">{c.name}</td>
                          <td className="px-3 py-2">{c.category}</td>
                          <td className="px-3 py-2 text-slate-600">{c.requiredDocs || "—"}</td>
                          <td className="px-3 py-2 text-right">{fmtMoney(c.providerCost, c.currency)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-[#0f2547]">{fmtMoney(c.sellPrice, c.currency)}</td>
                          <td className="px-3 py-2 text-right">
                            {canDelete && (
                              <button type="button" onClick={() => void submitJson(`/api/travel-docs/catalog/${c.id}`, "DELETE", undefined, "Catalog entry deleted.")} className="text-rose-600 hover:text-rose-800">
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    {data.catalog.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-6">
                          <EmptyState
                            title="No service catalog items yet"
                            detail="Catalog entries standardize required documents, validity days, HPP, and sell rates for Ziarat, visas, and add-on services."
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================= DEPARTURES ================= */}
          {tab === "departures" && (
            <div className="space-y-4">
              {canWrite && (
                <form
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (depForm.returnDate < depForm.departureDate) {
                      onToast("Return date cannot be earlier than departure date.");
                      return;
                    }
                    void submitJson(
                      "/api/travel-docs/departures",
                      "POST",
                      depForm,
                      "Departure scheduled.",
                      () => setDepForm({ ...depForm, guideName: "", meetingPoint: "", providerCostTotal: "", sellPriceTotal: "", notes: "" })
                    );
                  }}
                >
                  <h2 className="text-sm font-bold text-[#0f2547]">Schedule Ziarat Departure</h2>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <select className={inputCls} required value={depForm.packageId} onChange={(e) => setDepForm({ ...depForm, packageId: e.target.value })}>
                      <option value="">Select Ziarat Package *</option>
                      {data.packages.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
                    </select>
                    <select className={inputCls} value={depForm.bookingId} onChange={(e) => setDepForm({ ...depForm, bookingId: e.target.value })}>
                      <option value="">Link Booking (optional)</option>
                      {data.bookingsRef.map((b) => <option key={b.id} value={b.id}>{b.reference} ({b.service})</option>)}
                    </select>
                    <input className={inputCls} type="date" required value={depForm.departureDate} onChange={(e) => setDepForm({ ...depForm, departureDate: e.target.value })} />
                    <input className={inputCls} type="date" required value={depForm.returnDate} onChange={(e) => setDepForm({ ...depForm, returnDate: e.target.value })} />
                    <input className={inputCls} type="number" min={1} placeholder="Pax Quota" value={depForm.paxQuota} onChange={(e) => setDepForm({ ...depForm, paxQuota: e.target.value })} />
                    <input className={inputCls} type="number" min={0} placeholder="Pax Booked" value={depForm.paxBooked} onChange={(e) => setDepForm({ ...depForm, paxBooked: e.target.value })} />
                    <input className={inputCls} placeholder="Guide / Mutawwif Name" value={depForm.guideName} onChange={(e) => setDepForm({ ...depForm, guideName: e.target.value })} />
                    <input className={inputCls} placeholder="Meeting Point" value={depForm.meetingPoint} onChange={(e) => setDepForm({ ...depForm, meetingPoint: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Total Provider Cost (HPP)" value={depForm.providerCostTotal} onChange={(e) => setDepForm({ ...depForm, providerCostTotal: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Total Sell Price" value={depForm.sellPriceTotal} onChange={(e) => setDepForm({ ...depForm, sellPriceTotal: e.target.value })} />
                    <select className={inputCls} value={depForm.shirkaId} onChange={(e) => setDepForm({ ...depForm, shirkaId: e.target.value })}>
                      <option value="">Provider / Shirka</option>
                      {data.shirkasRef.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <button type="submit" disabled={saving} className={btnPrimary}><Plus size={14} /> Add Departure</button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Package &amp; Booking</th>
                      <th className="px-3 py-2">Dates</th>
                      <th className="px-3 py-2">Pax</th>
                      <th className="px-3 py-2 text-right">HPP / Sell</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.departures
                      .filter((d) => !q || `${d.departureCode} ${pkgMap.get(d.packageId)?.name || ""} ${d.guideName || ""}`.toLowerCase().includes(q))
                      .map((d) => {
                        const bk = d.bookingId ? bookingMap.get(d.bookingId) : undefined;
                        return (
                          <tr key={d.id}>
                            <td className="px-3 py-2 font-mono text-[11px] font-semibold">{d.departureCode}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold">{pkgMap.get(d.packageId)?.name || `Pkg #${d.packageId}`}</div>
                              {bk && (
                                <button type="button" onClick={() => onOpenBooking?.(bk.id)} className="text-[11px] font-semibold text-[#eb6c16] hover:underline">
                                  {bk.reference}
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-2">{d.departureDate} → {d.returnDate}</td>
                            <td className="px-3 py-2">{d.paxBooked} / {d.paxQuota}</td>
                            <td className="px-3 py-2 text-right">
                              <div className="text-slate-500">HPP: {fmtMoney(d.providerCostTotal, d.currency)}</div>
                              <div className="font-semibold text-[#0f2547]">Sell: {fmtMoney(d.sellPriceTotal, d.currency)}</div>
                            </td>
                            <td className="px-3 py-2">
                              <select
                                disabled={!canWrite}
                                value={d.status}
                                onChange={(e) => void submitJson(`/api/travel-docs/departures/${d.id}/status`, "PATCH", { status: e.target.value }, `Departure updated to ${e.target.value}`)}
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(d.status)}`}
                              >
                                {DEPARTURE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    {data.departures.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6">
                          <EmptyState
                            title="No departures scheduled yet"
                            detail="Schedule a Ziarat departure by selecting an existing package, date range, pax quota, and optional booking link."
                            action={
                              data.packages.length === 0 ? (
                                <button type="button" className={btnPrimary} onClick={() => selectTab("packages")}>
                                  Create Ziarat Package First
                                </button>
                              ) : undefined
                            }
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================= VISA APPLICATIONS ================= */}
          {tab === "visas" && (
            <div className="space-y-4">
              {canWrite && (
                <form
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitJson(
                      "/api/travel-docs/visa-applications",
                      "POST",
                      visaForm,
                      "Visa application saved.",
                      () => setVisaForm({ ...visaForm, passengerId: "", applicantName: "", passportNumber: "", mofaNumber: "", visaNumber: "", notes: "" })
                    );
                  }}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0f2547]">New Visa Application</h2>
                    <span className="text-[11px] text-slate-500">Reuses existing bookings, passengers &amp; shirkas</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <select className={inputCls} required value={visaForm.bookingId} onChange={(e) => setVisaForm({ ...visaForm, bookingId: e.target.value })}>
                      <option value="">Linked Booking *</option>
                      {data.bookingsRef.map((b) => <option key={b.id} value={b.id}>{b.reference} — {b.description.slice(0, 32)}</option>)}
                    </select>
                    <select
                      className={inputCls}
                      value={visaForm.passengerId}
                      onChange={(e) => {
                        const pax = data.passengersRef.find((p) => String(p.id) === e.target.value);
                        setVisaForm({
                          ...visaForm,
                          passengerId: e.target.value,
                          applicantName: pax ? pax.fullName : visaForm.applicantName,
                          passportNumber: pax?.passportNumber || visaForm.passportNumber,
                          passportExpiry: pax?.passportExpiry || visaForm.passportExpiry,
                          nationality: pax?.nationality || visaForm.nationality,
                        });
                      }}
                    >
                      <option value="">Reuse Existing Passenger (optional)</option>
                      {data.passengersRef.map((p) => <option key={p.id} value={p.id}>{p.fullName} {p.passportNumber ? `(${p.passportNumber})` : ""}</option>)}
                    </select>
                    <input className={inputCls} required placeholder="Applicant Full Name *" value={visaForm.applicantName} onChange={(e) => setVisaForm({ ...visaForm, applicantName: e.target.value })} />
                    <input className={inputCls} placeholder="Passport No" value={visaForm.passportNumber} onChange={(e) => setVisaForm({ ...visaForm, passportNumber: e.target.value })} />
                    <select className={inputCls} value={visaForm.visaType} onChange={(e) => setVisaForm({ ...visaForm, visaType: e.target.value })}>
                      {VISA_TYPES.map((vt) => <option key={vt} value={vt}>{vt}</option>)}
                    </select>
                    <select className={inputCls} value={visaForm.shirkaId} onChange={(e) => setVisaForm({ ...visaForm, shirkaId: e.target.value })}>
                      <option value="">Provider / Shirka</option>
                      {data.shirkasRef.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <input className={inputCls} placeholder="MOFA Number" value={visaForm.mofaNumber} onChange={(e) => setVisaForm({ ...visaForm, mofaNumber: e.target.value })} />
                    <input className={inputCls} placeholder="Visa Number (if issued)" value={visaForm.visaNumber} onChange={(e) => setVisaForm({ ...visaForm, visaNumber: e.target.value })} />
                    <input className={inputCls} type="date" title="Visa Expiry Date" value={visaForm.expiryDate} onChange={(e) => setVisaForm({ ...visaForm, expiryDate: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Provider Cost (HPP)" value={visaForm.providerCost} onChange={(e) => setVisaForm({ ...visaForm, providerCost: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Customer Sell Price" value={visaForm.sellPrice} onChange={(e) => setVisaForm({ ...visaForm, sellPrice: e.target.value })} />
                    <button type="submit" disabled={saving} className={btnPrimary}><Plus size={14} /> Submit Application</button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Code / Booking</th>
                      <th className="px-3 py-2">Applicant</th>
                      <th className="px-3 py-2">Type / MOFA / Visa #</th>
                      <th className="px-3 py-2">Expiry</th>
                      <th className="px-3 py-2 text-right">HPP / Sell</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.visaApplications
                      .filter((v) => !q || `${v.applicationCode} ${v.applicantName} ${v.passportNumber || ""} ${v.mofaNumber || ""} ${v.visaNumber || ""}`.toLowerCase().includes(q))
                      .map((v) => {
                        const bk = bookingMap.get(v.bookingId);
                        const exp = evaluateDocumentExpiry(v.expiryDate, today, 30);
                        return (
                          <tr key={v.id}>
                            <td className="px-3 py-2">
                              <div className="font-mono text-[11px] font-semibold">{v.applicationCode}</div>
                              {bk && (
                                <button
                                  type="button"
                                  onClick={() => onOpenBooking?.(bk.id)}
                                  className="text-[11px] font-semibold text-[#eb6c16] hover:underline"
                                >
                                  {bk.reference}
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold">{v.applicantName}</div>
                              <div className="text-[11px] text-slate-500">
                                {v.passportNumber || "No passport"} · {v.nationality || "—"}
                                {v.passengerId ? (
                                  <>
                                    {" · "}
                                    <button type="button" onClick={() => onNavigate("/umrah")} className="font-semibold text-[#0f2547] hover:underline">
                                      Jamaah
                                    </button>
                                  </>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div>{v.visaType}</div>
                              <div className="text-[11px] text-slate-500">MOFA: {v.mofaNumber || "—"} | Visa: {v.visaNumber || "—"}</div>
                            </td>
                            <td className="px-3 py-2">
                              <div>{v.expiryDate || "—"}</div>
                              {v.expiryDate && (
                                <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass(exp.state)}`}>
                                  {exp.label}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <div className="text-slate-500">HPP: {fmtMoney(v.providerCost, v.currency)}</div>
                              <div className="font-semibold text-[#0f2547]">Sell: {fmtMoney(v.sellPrice, v.currency)}</div>
                            </td>
                            <td className="px-3 py-2">
                              <select
                                disabled={!canWrite}
                                value={v.status}
                                onChange={(e) => void submitJson(`/api/travel-docs/visa-applications/${v.id}/status`, "PATCH", { status: e.target.value }, `Visa status updated to ${e.target.value}`)}
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(v.status)}`}
                              >
                                {VISA_APP_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    {data.visaApplications.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6">
                          <EmptyState
                            title="No visa applications yet"
                            detail="Link an existing booking and optionally reuse a registered Jamaah passenger to track MOFA, issuance, expiry, and HPP vs sell price."
                            action={
                              <div className="flex flex-wrap justify-center gap-2">
                                <button type="button" className={btnOutline} onClick={() => onNavigate("/visa")}>Visa Bookings</button>
                                <button type="button" className={btnOutline} onClick={() => onNavigate("/umrah")}>Umrah Passengers</button>
                              </div>
                            }
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================= VISA & TRAVEL DOCUMENTS ================= */}
          {tab === "documents" && (
            <div className="space-y-4">
              {canWrite && (
                <form
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitJson(
                      "/api/travel-docs/documents",
                      "POST",
                      docForm,
                      "Travel document recorded (v1).",
                      () => setDocForm({ ...docForm, title: "", documentNumber: "", fileUrl: "", fileName: "", notes: "" })
                    );
                  }}
                >
                  <h2 className="text-sm font-bold text-[#0f2547]">Register / Track Travel or Visa Document</h2>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <select className={inputCls} required value={docForm.bookingId} onChange={(e) => setDocForm({ ...docForm, bookingId: e.target.value })}>
                      <option value="">Linked Booking *</option>
                      {data.bookingsRef.map((b) => <option key={b.id} value={b.id}>{b.reference}</option>)}
                    </select>
                    <select className={inputCls} value={docForm.docCategory} onChange={(e) => setDocForm({ ...docForm, docCategory: e.target.value })}>
                      {TRAVEL_DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input className={inputCls} required placeholder="Document Title *" value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} />
                    <input className={inputCls} placeholder="Document No (Passport/Visa #)" value={docForm.documentNumber} onChange={(e) => setDocForm({ ...docForm, documentNumber: e.target.value })} />
                    <select className={inputCls} value={docForm.visaApplicationId} onChange={(e) => setDocForm({ ...docForm, visaApplicationId: e.target.value })}>
                      <option value="">Visa Application (optional)</option>
                      {data.visaApplications.map((v) => <option key={v.id} value={v.id}>{v.applicationCode} — {v.applicantName}</option>)}
                    </select>
                    <select className={inputCls} value={docForm.pgDocumentId} onChange={(e) => setDocForm({ ...docForm, pgDocumentId: e.target.value })}>
                      <option value="">Link Existing Uploaded Doc</option>
                      {data.pgDocsRef.map((d) => <option key={d.id} value={d.id}>{d.documentNumber} ({d.documentType})</option>)}
                    </select>
                    <input className={inputCls} type="date" title="Issue Date" value={docForm.issueDate} onChange={(e) => setDocForm({ ...docForm, issueDate: e.target.value })} />
                    <input className={inputCls} type="date" title="Expiry Date" value={docForm.expiryDate} onChange={(e) => setDocForm({ ...docForm, expiryDate: e.target.value })} />
                    <select className={inputCls} value={docForm.processingStatus} onChange={(e) => setDocForm({ ...docForm, processingStatus: e.target.value })}>
                      {TRAVEL_DOC_STATUSES.filter((s) => s !== "SUPERSEDED").map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <input className={inputCls} placeholder="File URL (https:// or /api/...)" value={docForm.fileUrl} onChange={(e) => setDocForm({ ...docForm, fileUrl: e.target.value })} />
                    <input className={inputCls} placeholder="Notes" value={docForm.notes} onChange={(e) => setDocForm({ ...docForm, notes: e.target.value })} />
                    <button type="submit" disabled={saving} className={btnPrimary}><Plus size={14} /> Save Document</button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Doc Code / Ver</th>
                      <th className="px-3 py-2">Title &amp; Booking</th>
                      <th className="px-3 py-2">Expiry Tracker</th>
                      <th className="px-3 py-2">Processing Status</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.documents
                      .filter((d) => !q || `${d.docCode} ${d.title} ${d.documentNumber || ""} ${d.docCategory}`.toLowerCase().includes(q))
                      .map((d) => {
                        const exp = evaluateDocumentExpiry(d.expiryDate, today, 30);
                        return (
                          <tr key={d.id} className={!d.isLatest ? "bg-slate-50/70 opacity-75" : ""}>
                            <td className="px-3 py-2">
                              <div className="font-mono text-[11px] font-semibold">{d.docCode} <span className="text-[#eb6c16]">v{d.version}</span></div>
                              <div className="text-[10px] text-slate-500">{d.docCategory}{!d.isLatest ? " · Superseded" : ""}</div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold">{d.title}</div>
                              <div className="text-[11px] text-slate-500">
                                {bookingMap.get(d.bookingId) ? (
                                  <button type="button" onClick={() => onOpenBooking?.(d.bookingId)} className="font-semibold text-[#eb6c16] hover:underline">
                                    {bookingMap.get(d.bookingId)?.reference}
                                  </button>
                                ) : (
                                  `BK-${d.bookingId}`
                                )}
                                {d.documentNumber ? ` · #${d.documentNumber}` : ""}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div>{d.expiryDate || "—"}</div>
                              {d.isLatest && d.expiryDate && (
                                <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass(exp.state)}`}>
                                  {exp.label}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <select
                                disabled={!canWrite || !d.isLatest}
                                value={d.processingStatus}
                                onChange={(e) => void submitJson(`/api/travel-docs/documents/${d.id}/status`, "PATCH", { processingStatus: e.target.value }, `Document status updated to ${e.target.value}`)}
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(d.processingStatus)}`}
                              >
                                {TRAVEL_DOC_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                              </select>
                            </td>
                            <td className="px-3 py-2 text-right space-x-2 whitespace-nowrap">
                              {d.fileUrl && (
                                <a href={d.fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f2547] hover:underline">
                                  <ExternalLink size={12} /> Open
                                </a>
                              )}
                              {canWrite && d.isLatest && (
                                <button
                                  type="button"
                                  onClick={() => void submitJson(`/api/travel-docs/documents/${d.id}/version`, "POST", { processingStatus: "VERIFIED", notes: `Revision created on ${today}` }, `New version created for ${d.docCode}`)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  <GitBranch size={11} /> New Ver
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    {data.documents.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6">
                          <EmptyState
                            title="No tracked travel or visa documents yet"
                            detail="Link an existing booking and optional uploaded file from Document Vault to track verification status, version history, and expiry alerts."
                            action={
                              <button type="button" className={btnOutline} onClick={() => onNavigate("/storage")}>
                                Open Document Vault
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
          )}

          {/* ================= PROVIDERS / SHIRKAS (Reuses umrah_shirkas + parties) ================= */}
          {tab === "providers" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <h2 className="text-sm font-bold text-[#0f2547]">Unified Providers &amp; Shirkas</h2>
                  <p className="text-xs text-slate-500">Directly reuses your existing Umrah Shirkas and CRM Vendor master records — zero duplicate suppliers.</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={btnOutline} onClick={() => onNavigate("/umrah")}>Manage Shirkas</button>
                  <button type="button" className={btnOutline} onClick={() => onNavigate("/crm")}>Manage Vendors</button>
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Shirka / Provider</th>
                      <th className="px-3 py-2">License / City</th>
                      <th className="px-3 py-2 text-right">Packages</th>
                      <th className="px-3 py-2 text-right">Visa Apps</th>
                      <th className="px-3 py-2 text-right">Total HPP (IDR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.shirkasRef.map((s) => {
                      const pkgCount = data.packages.filter((p) => p.shirkaId === s.id).length;
                      const visaApps = data.visaApplications.filter((v) => v.shirkaId === s.id && v.status !== "CANCELLED");
                      const deps = data.departures.filter((d) => d.shirkaId === s.id && d.status !== "CANCELLED");
                      const totalHppIdr =
                        visaApps.reduce((acc, v) => acc + (Number(v.providerCostIdr) || 0), 0) +
                        deps.reduce((acc, d) => acc + (Number(d.providerCostIdr) || 0), 0);
                      return (
                        <tr key={s.id}>
                          <td className="px-3 py-2 font-mono text-[11px] font-semibold">{s.code}</td>
                          <td className="px-3 py-2 font-semibold">{s.name}</td>
                          <td className="px-3 py-2 text-slate-600">{s.licenseNumber || "—"} · {s.city || "Saudi Arabia"}</td>
                          <td className="px-3 py-2 text-right">{pkgCount}</td>
                          <td className="px-3 py-2 text-right">{visaApps.length}</td>
                          <td className="px-3 py-2 text-right font-semibold">{fmtIdr(totalHppIdr)}</td>
                        </tr>
                      );
                    })}
                    {data.shirkasRef.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6">
                          <EmptyState
                            title="No Shirkas linked yet"
                            detail="Shirkas are managed inside Umrah Operations and reused here to track Ziarat packages, visa applications, and provider HPP totals."
                            action={
                              <button type="button" className={btnPrimary} onClick={() => onNavigate("/umrah")}>
                                Open Umrah Operations → Shirkas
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
          )}

          {/* ================= SERVICE VOUCHERS & CONFIRMATION DOCUMENTS ================= */}
          {tab === "vouchers" && (
            <div className="space-y-4">
              {canWrite && (
                <form
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitJson(
                      "/api/travel-docs/vouchers",
                      "POST",
                      voucherForm,
                      "Voucher / confirmation document issued.",
                      () => setVoucherForm({ ...voucherForm, title: "", confirmationRef: "", meetingInfo: "", notes: "" })
                    );
                  }}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0f2547]">Issue Service Voucher / Confirmation Document</h2>
                    <span className="text-[11px] text-slate-500">Generates printable PDF &amp; tracks version history</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <select className={inputCls} value={voucherForm.voucherType} onChange={(e) => setVoucherForm({ ...voucherForm, voucherType: e.target.value })}>
                      {VOUCHER_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
                    </select>
                    <select className={inputCls} required value={voucherForm.bookingId} onChange={(e) => setVoucherForm({ ...voucherForm, bookingId: e.target.value })}>
                      <option value="">Linked Booking *</option>
                      {data.bookingsRef.map((b) => <option key={b.id} value={b.id}>{b.reference} ({b.service})</option>)}
                    </select>
                    <input className={inputCls} required placeholder="Voucher Title *" value={voucherForm.title} onChange={(e) => setVoucherForm({ ...voucherForm, title: e.target.value })} />
                    <input className={inputCls} placeholder="Confirmation Ref" value={voucherForm.confirmationRef} onChange={(e) => setVoucherForm({ ...voucherForm, confirmationRef: e.target.value })} />
                    <input className={inputCls} type="date" title="Service Date" value={voucherForm.serviceDate} onChange={(e) => setVoucherForm({ ...voucherForm, serviceDate: e.target.value })} />
                    <input className={inputCls} type="date" title="Valid Until" value={voucherForm.validUntil} onChange={(e) => setVoucherForm({ ...voucherForm, validUntil: e.target.value })} />
                    <input className={inputCls} type="number" min={1} placeholder="Pax" value={voucherForm.paxCount} onChange={(e) => setVoucherForm({ ...voucherForm, paxCount: e.target.value })} />
                    <select className={inputCls} value={voucherForm.shirkaId} onChange={(e) => setVoucherForm({ ...voucherForm, shirkaId: e.target.value })}>
                      <option value="">Provider / Shirka</option>
                      {data.shirkasRef.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Provider Cost (HPP)" value={voucherForm.providerCost} onChange={(e) => setVoucherForm({ ...voucherForm, providerCost: e.target.value })} />
                    <input className={inputCls} type="number" step="0.01" min={0} placeholder="Customer Sell Price" value={voucherForm.sellPrice} onChange={(e) => setVoucherForm({ ...voucherForm, sellPrice: e.target.value })} />
                    <input className={inputCls} placeholder="Meeting Point / Instructions" value={voucherForm.meetingInfo} onChange={(e) => setVoucherForm({ ...voucherForm, meetingInfo: e.target.value })} />
                    <button type="submit" disabled={saving} className={btnAccent}><Plus size={14} /> Issue Voucher</button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Voucher #</th>
                      <th className="px-3 py-2">Title &amp; Booking</th>
                      <th className="px-3 py-2">Service / Valid Until</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">PDF &amp; Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.vouchers
                      .filter((v) => !q || `${v.voucherNumber} ${v.title} ${v.confirmationRef || ""}`.toLowerCase().includes(q))
                      .map((v) => (
                        <tr key={v.id} className={!v.isLatest ? "bg-slate-50/70 opacity-75" : ""}>
                          <td className="px-3 py-2">
                            <div className="font-mono text-[11px] font-semibold">{v.voucherNumber} <span className="text-[#eb6c16]">v{v.version}</span></div>
                            <div className="text-[10px] text-slate-500">{v.voucherType.replace(/_/g, " ")}</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-semibold">{v.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {bookingMap.get(v.bookingId) ? (
                                <button type="button" onClick={() => onOpenBooking?.(v.bookingId)} className="font-semibold text-[#eb6c16] hover:underline">
                                  {bookingMap.get(v.bookingId)?.reference}
                                </button>
                              ) : (
                                `BK-${v.bookingId}`
                              )}{" "}
                              · {v.paxCount} pax
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div>{v.serviceDate || "—"}</div>
                            <div className="text-[11px] text-slate-500">Valid: {v.validUntil || "—"}</div>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              disabled={!canWrite || v.status === "COMPLETED"}
                              value={v.status}
                              onChange={(e) => void submitJson(`/api/travel-docs/vouchers/${v.id}/status`, "PATCH", { status: e.target.value }, `Voucher updated to ${e.target.value}`)}
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(v.status)}`}
                            >
                              {VOUCHER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap space-x-1.5">
                            <button type="button" onClick={() => void openVoucherPdf(v, false)} className="inline-flex items-center gap-1 rounded bg-[#0f2547] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#1a3a6b]">
                              <Printer size={11} /> PDF
                            </button>
                            {onOpenLegacyDoc && (
                              <button
                                type="button"
                                onClick={() => onOpenLegacyDoc(v.voucherType.includes("CONFIRMATION") ? "CL" : "VOUCHER", v.bookingId)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <CheckCircle2 size={11} /> Template
                              </button>
                            )}
                            {canWrite && v.isLatest && (
                              <button
                                type="button"
                                onClick={() => void submitJson(`/api/travel-docs/vouchers/${v.id}/version`, "POST", { notes: `Revised on ${today}` }, `Revision created for ${v.voucherNumber}`)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <GitBranch size={11} /> Revise
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    {data.vouchers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6">
                          <EmptyState
                            title="No service vouchers or confirmation documents issued yet"
                            detail="Issue a customer-safe printable voucher or confirmation letter linked to an existing booking. HPP stays hidden on customer PDFs."
                            action={
                              <button type="button" className={btnOutline} onClick={() => onNavigate("/invoice")}>
                                Open Invoices &amp; Legacy Docs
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
          )}

          {/* ================= AUDIT & VERSIONS ================= */}
          {tab === "audit" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="text-xs text-slate-600">
                  Append-only version &amp; audit trail across packages, departures, visa applications, documents, and vouchers.
                </div>
                <button type="button" className={btnOutline} onClick={exportAuditCsv}>
                  <Download size={13} /> Export CSV
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">When</th>
                      <th className="px-3 py-2">Entity</th>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Summary</th>
                      <th className="px-3 py-2">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.auditLogs
                      .filter((l) => !q || `${l.entityType} ${l.action} ${l.summary} ${l.actorEmail || ""}`.toLowerCase().includes(q))
                      .map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2 whitespace-nowrap text-[11px] text-slate-500">
                            <Clock size={11} className="mr-1 inline" />{String(l.createdAt).slice(0, 19).replace("T", " ")}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px]">{l.entityType} #{l.entityId}{l.version ? ` v${l.version}` : ""}</td>
                          <td className="px-3 py-2"><span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass(l.newStatus || l.action)}`}>{l.action}</span></td>
                          <td className="px-3 py-2">{l.summary}</td>
                          <td className="px-3 py-2 text-[11px] text-slate-500">{l.actorEmail || "system"}</td>
                        </tr>
                      ))}
                    {data.auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6">
                          <EmptyState
                            title="No audit history recorded yet"
                            detail="Every creation, revision, and status change across packages, departures, visa applications, documents, and vouchers is logged automatically here."
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
