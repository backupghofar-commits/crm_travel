"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  Package,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Settings2,
  Target,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import { SERVICE_KEYS, getServiceDisplayLabel, type ServiceKey } from "@/lib/calc";
import {
  buildBookingSeedFromPackage,
  buildParty360Summary,
  classifyPartySegment,
  computeRefundableByOriginalPayment,
  findDuplicateParties,
  type BookingSeedFromPackage,
  type CrmBookingLike,
  type CrmCurrency,
  type CrmDocumentLike,
  type CrmLeadLike,
  type CrmPartyLike,
  type CrmPaymentLike,
  type PartySegment,
  type ServicePackage,
  type ServicePackageItem,
} from "@/lib/crm-consolidation";
import { ClientRefundModal, type RefundAccountOption } from "@/components/client-refund-modal";

export interface CrmHubProps {
  parties: CrmPartyLike[];
  bookings: CrmBookingLike[];
  payments: CrmPaymentLike[];
  documents: CrmDocumentLike[];
  leads: CrmLeadLike[];
  accounts: RefundAccountOption[];
  currentUserRole?: string;
  onAddParty: (kind: "client" | "vendor") => void;
  onEditParty: (party: CrmPartyLike) => void;
  onOpenBooking: (bookingId: number) => void;
  onOpenDocument: (type: "INVOICE" | "CL" | "RECEIPT" | "VOUCHER", booking: CrmBookingLike, payment?: CrmPaymentLike) => void;
  onOpenStatement: (party: CrmPartyLike) => void;
  onNavigate: (path: string) => void;
  onUsePackageForBooking: (seed: BookingSeedFromPackage) => void;
  onRefresh: () => void;
  onToast: (message: string) => void;
}

type HubTab = "all" | "customer" | "agent" | "vendor" | "packages";
type DrawerTab = "overview" | "bookings" | "documents" | "transactions";

function fmtMoney(amount: number, currency: string): string {
  const cur = String(currency || "SAR").toUpperCase();
  return `${cur} ${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function segmentBadgeStyle(segment: PartySegment): string {
  if (segment === "agent") return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (segment === "vendor") return "bg-slate-100 text-slate-700 border-slate-200";
  return "bg-emerald-50 text-emerald-700 border-emerald-200";
}

function segmentLabel(segment: PartySegment): string {
  if (segment === "agent") return "B2B Agent";
  if (segment === "vendor") return "Vendor";
  return "Customer";
}

function txKindBadge(kind: string): { label: string; cls: string } {
  switch (kind) {
    case "pay_in":
      return { label: "Pay In", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "pay_out":
      return { label: "Pay Out", cls: "bg-blue-50 text-blue-700 border-blue-200" };
    case "refund":
      return { label: "Refund", cls: "bg-amber-50 text-amber-800 border-amber-200" };
    case "reversal":
      return { label: "Void/Reversal", cls: "bg-rose-50 text-rose-700 border-rose-200" };
    default:
      return { label: "Admin Fee", cls: "bg-slate-100 text-slate-600 border-slate-200" };
  }
}

export function CrmHub({
  parties,
  bookings,
  payments,
  documents,
  leads,
  accounts,
  currentUserRole,
  onAddParty,
  onEditParty,
  onOpenBooking,
  onOpenDocument,
  onOpenStatement,
  onNavigate,
  onUsePackageForBooking,
  onRefresh,
  onToast,
}: CrmHubProps) {
  const canRefund = currentUserRole === "admin" || currentUserRole === "finance";
  const canDeletePackage = currentUserRole === "admin" || currentUserRole === "finance";

  const [tab, setTab] = useState<HubTab>("all");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "Active" | "Inactive">("ALL");
  const [segmentMap, setSegmentMap] = useState<Record<string, "customer" | "agent">>({});
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [loadingExtras, setLoadingExtras] = useState(false);

  const [selectedPartyId, setSelectedPartyId] = useState<number | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("overview");
  const [refundTarget, setRefundTarget] = useState<{
    party: CrmPartyLike;
    booking: CrmBookingLike;
    originalPaymentId?: number | null;
  } | null>(null);

  const [packageModal, setPackageModal] = useState<ServicePackage | "new" | null>(null);
  const [confirmDeletePkgId, setConfirmDeletePkgId] = useState<string | null>(null);
  const [segmentSavingId, setSegmentSavingId] = useState<number | null>(null);

  const loadExtras = useCallback(async () => {
    setLoadingExtras(true);
    try {
      const [pkgRes, segRes] = await Promise.all([
        apiFetch("/api/crm/packages", { cache: "no-store" }),
        apiFetch("/api/crm/party-segments", { cache: "no-store" }),
      ]);
      if (pkgRes.ok) {
        const pkgJson = await pkgRes.json();
        setPackages(Array.isArray(pkgJson.packages) ? pkgJson.packages : []);
      }
      if (segRes.ok) {
        const segJson = await segRes.json();
        setSegmentMap(segJson.segments && typeof segJson.segments === "object" ? segJson.segments : {});
      }
    } catch {
      // Keep UI functional with existing master records
    } finally {
      setLoadingExtras(false);
    }
  }, []);

  useEffect(() => {
    void loadExtras();
  }, [loadExtras]);

  const enrichedParties = useMemo(() => {
    return parties.map((p) => {
      const segment = classifyPartySegment(p, segmentMap);
      const isVendor = segment === "vendor";
      const bookingCount = bookings.filter((b) =>
        isVendor ? b.vendorId === p.id : b.clientId === p.id
      ).length;
      const duplicates = findDuplicateParties(
        parties,
        {
          name: p.name,
          email: p.email || undefined,
          phone: p.phone || undefined,
        },
        p.id
      );
      return { party: p, segment, bookingCount, hasDuplicate: duplicates.length > 0 };
    });
  }, [parties, bookings, segmentMap]);

  const counts = useMemo(() => {
    let customer = 0;
    let agent = 0;
    let vendor = 0;
    for (const row of enrichedParties) {
      if (row.segment === "customer") customer += 1;
      else if (row.segment === "agent") agent += 1;
      else vendor += 1;
    }
    const convertedLeads = leads.filter((l) => l.convertedPartyId != null).length;
    return { all: enrichedParties.length, customer, agent, vendor, packages: packages.length, convertedLeads };
  }, [enrichedParties, packages.length, leads]);

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedParties.filter(({ party, segment }) => {
      if (tab === "customer" && segment !== "customer") return false;
      if (tab === "agent" && segment !== "agent") return false;
      if (tab === "vendor" && segment !== "vendor") return false;
      if (statusFilter !== "ALL" && party.status !== statusFilter) return false;
      if (q) {
        const hay = [
          party.name,
          party.code,
          party.city,
          party.country,
          party.picName,
          party.picRole,
          party.picPhone,
          party.picEmail,
          party.phone,
          party.email,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedParties, tab, statusFilter, search]);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter((pkg) => {
      if (statusFilter !== "ALL" && pkg.status !== statusFilter) return false;
      if (q) {
        const hay = [pkg.code, pkg.name, pkg.service, pkg.description].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [packages, statusFilter, search]);

  const selectedPartySummary = useMemo(() => {
    if (!selectedPartyId) return null;
    const found = parties.find((p) => p.id === selectedPartyId);
    if (!found) return null;
    return buildParty360Summary(found, bookings, payments, documents, leads, segmentMap);
  }, [selectedPartyId, parties, bookings, payments, documents, leads, segmentMap]);

  const handleToggleSegment = async (partyId: number, nextSegment: "customer" | "agent") => {
    setSegmentSavingId(partyId);
    try {
      const res = await apiFetch(`/api/crm/parties/${partyId}/segment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segment: nextSegment }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Could not update classification.");
      setSegmentMap(json.segments || {});
      onToast(`Partner classified as ${nextSegment === "agent" ? "B2B Agent" : "Direct Customer"}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not update classification.");
    } finally {
      setSegmentSavingId(null);
    }
  };

  const handleDeletePackage = async (pkgId: string) => {
    try {
      const res = await apiFetch(`/api/crm/packages/${encodeURIComponent(pkgId)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Could not delete package.");
      setPackages(Array.isArray(json.packages) ? json.packages : []);
      setConfirmDeletePkgId(null);
      onToast("Service package deleted.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not delete package.");
    }
  };

  const openRefundForBooking = (party: CrmPartyLike, booking: CrmBookingLike, originalPaymentId?: number | null) => {
    setRefundTarget({ party, booking, originalPaymentId: originalPaymentId ?? null });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[11px] font-bold tracking-[0.14em] text-[#FF5A00] uppercase">
            CRM &amp; Sales / Unified Master
          </div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#0A1628]">
            Customers, B2B Agents &amp; Service Packages
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Single master record connected to leads, multi-item bookings, invoices, receipts, refunds, and statements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate("/leads")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Target size={15} /> Lead Tracker
          </button>
          <button
            type="button"
            onClick={() => setPackageModal("new")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Package size={15} /> New Package
          </button>
          <button
            type="button"
            onClick={() => onAddParty("vendor")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus size={15} /> Vendor
          </button>
          <button
            type="button"
            onClick={() => onAddParty("client")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#e05000]"
          >
            <Plus size={15} /> Customer / Agent
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Direct Customers</span>
            <UserCheck size={15} className="text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums text-[#0A1628]">{counts.customer}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Single master table</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>B2B Travel Agents</span>
            <Building2 size={15} className="text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums text-[#0A1628]">{counts.agent}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Unified billing profile</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Vendors &amp; Suppliers</span>
            <Users size={15} className="text-slate-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums text-[#0A1628]">{counts.vendor}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Linked to HPP payouts</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Service Packages</span>
            <Package size={15} className="text-[#FF5A00]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums text-[#0A1628]">{counts.packages}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Separate Sell &amp; HPP</div>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Converted Leads</span>
            <Target size={15} className="text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums text-[#0A1628]">{counts.convertedLeads}</div>
          <button
            type="button"
            onClick={() => onNavigate("/leads")}
            className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#FF5A00] hover:underline"
          >
            View pipeline <ArrowRight size={11} />
          </button>
        </div>
      </div>

      {/* Main Panel */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        {/* Tabs + Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "all", label: `All Partners (${counts.all})` },
                { id: "customer", label: `Customers (${counts.customer})` },
                { id: "agent", label: `B2B Agents (${counts.agent})` },
                { id: "vendor", label: `Vendors (${counts.vendor})` },
                { id: "packages", label: `Service Packages (${counts.packages})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === item.id
                    ? "bg-[#0A1628] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tab === "packages" ? "Search packages..." : "Search name, code, PIC, email..."}
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-[#FF5A00] focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter CRM Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "ALL" | "Active" | "Inactive")}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#FF5A00] focus:outline-none"
            >
              <option value="ALL">All Status</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        {/* Partners Table */}
        {tab !== "packages" ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Partner / Code</th>
                  <th className="px-4 py-3">Classification</th>
                  <th className="px-4 py-3">PIC &amp; Contact</th>
                  <th className="px-4 py-3">Terms &amp; Currency</th>
                  <th className="px-4 py-3 text-right">Bookings</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredParties.map(({ party, segment, bookingCount, hasDuplicate }) => (
                  <tr key={party.id} className="hover:bg-slate-50/80 transition">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPartyId(party.id);
                          setDrawerTab("overview");
                        }}
                        className="text-left group"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#0A1628] group-hover:text-[#FF5A00]">
                            {party.name}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              party.status === "Active"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-slate-100 text-slate-500"
                            }`}
                          >
                            {party.status}
                          </span>
                          {hasDuplicate && (
                            <span
                              title="Possible duplicate contact details found in master records"
                              className="inline-flex items-center gap-0.5 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                            >
                              <AlertTriangle size={10} /> Check dup
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {party.code} · {[party.city, party.country].filter(Boolean).join(", ") || "Location not set"}
                        </div>
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      {party.kind === "client" ? (
                        <select
                          aria-label={`Classification for ${party.name}`}
                          disabled={segmentSavingId === party.id}
                          value={segment}
                          onChange={(e) =>
                            void handleToggleSegment(party.id, e.target.value as "customer" | "agent")
                          }
                          className={`rounded border px-2 py-1 text-[11px] font-semibold ${segmentBadgeStyle(segment)} focus:outline-none`}
                        >
                          <option value="customer">Customer (Direct)</option>
                          <option value="agent">B2B Agent</option>
                        </select>
                      ) : (
                        <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${segmentBadgeStyle(segment)}`}>
                          {segmentLabel(segment)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div className="font-medium text-slate-800">
                        {party.picName || "—"}
                        {party.picRole ? <span className="text-slate-400"> · {party.picRole}</span> : null}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {party.phone || "No phone"} · {party.email || "No email"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700 tabular-nums">
                      <div className="font-semibold">{party.preferredCurrency || "SAR"}</div>
                      <div className="text-[11px] text-slate-500">Net {party.paymentTerms ?? 30} days</div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className="font-bold text-[#0A1628]">{bookingCount}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPartyId(party.id);
                            setDrawerTab("overview");
                          }}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0A1628] hover:border-[#FF5A00] hover:text-[#FF5A00]"
                        >
                          360° View
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenStatement(party)}
                          title="Open statement report"
                          className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#0A1628]"
                        >
                          <FileSpreadsheet size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditParty(party)}
                          title={`Edit ${party.name}`}
                          className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#0A1628]"
                        >
                          <Settings2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredParties.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                      <p className="font-semibold text-slate-700">No matching partner records</p>
                      <p className="mt-1 text-xs">Try adjusting filters or create a new partner.</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* Service Packages Catalog */
          <div className="p-4">
            {loadingExtras && packages.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">Loading service packages...</div>
            ) : filteredPackages.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-12 text-center">
                <Package size={28} className="text-slate-400" />
                <p className="mt-2 text-sm font-bold text-[#0A1628]">No service packages yet</p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Create reusable Umrah, Visa, Hotel, or LA B2B packages with separate selling price and HPP cost baselines.
                </p>
                <button
                  type="button"
                  onClick={() => setPackageModal("new")}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#e05000]"
                >
                  <Plus size={14} /> Create First Package
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredPackages.map((pkg) => {
                  const sameCcy = pkg.clientCurrency === pkg.vendorCurrency;
                  const margin = sameCcy ? pkg.sellPrice - pkg.hppPrice : null;
                  return (
                    <div
                      key={pkg.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                {pkg.code}
                              </span>
                              <span className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#FF5A00]">
                                {getServiceDisplayLabel(pkg.service)}
                              </span>
                            </div>
                            <h3 className="mt-1.5 text-sm font-bold text-[#0A1628]">{pkg.name}</h3>
                          </div>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              pkg.status === "Active"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-slate-100 text-slate-500"
                            }`}
                          >
                            {pkg.status}
                          </span>
                        </div>
                        {pkg.description && (
                          <p className="mt-1.5 line-clamp-2 text-xs text-slate-500">{pkg.description}</p>
                        )}
                        <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs">
                          <div>
                            <div className="text-[10px] font-semibold uppercase text-slate-400">Sell Price</div>
                            <div className="mt-0.5 font-bold tabular-nums text-[#0A1628]">
                              {fmtMoney(pkg.sellPrice, pkg.clientCurrency)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-semibold uppercase text-slate-400">HPP Cost</div>
                            <div className="mt-0.5 font-bold tabular-nums text-slate-700">
                              {fmtMoney(pkg.hppPrice, pkg.vendorCurrency)}
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Layers size={12} /> {pkg.items.length} item{pkg.items.length === 1 ? "" : "s"}
                          </span>
                          <span>
                            {pkg.defaultPax} pax · {pkg.defaultDays} day{pkg.defaultDays === 1 ? "" : "s"}
                          </span>
                          {margin !== null && (
                            <span className={`font-semibold ${margin >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                              Est. Margin: {fmtMoney(margin, pkg.clientCurrency)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => onUsePackageForBooking(buildBookingSeedFromPackage(pkg))}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A1628] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#13294b]"
                        >
                          Use in Booking <ArrowRight size={12} />
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPackageModal(pkg)}
                            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Edit package"
                          >
                            <Settings2 size={14} />
                          </button>
                          {canDeletePackage && (
                            confirmDeletePkgId === pkg.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePackage(pkg.id)}
                                  className="rounded bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePkgId(null)}
                                  className="rounded border border-slate-300 px-1.5 py-1 text-[10px]"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePkgId(pkg.id)}
                                className="rounded-md border border-slate-200 p-1.5 text-rose-600 hover:bg-rose-50"
                                title="Delete package"
                              >
                                <Trash2 size={14} />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Party 360 Detail Drawer */}
      {selectedPartySummary && (
        <div
          className="fixed inset-0 z-[1100] flex justify-end bg-[#0A1628]/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedPartySummary.party.name} 360 Profile`}
        >
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 bg-[#0A1628] px-5 py-4 text-white">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                    {selectedPartySummary.party.code}
                  </span>
                  <span className="rounded bg-[#FF5A00] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                    {segmentLabel(selectedPartySummary.segment)}
                  </span>
                  {selectedPartySummary.originLead && (
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                      Lead {selectedPartySummary.originLead.leadCode}
                    </span>
                  )}
                </div>
                <h2 className="mt-1.5 text-lg font-extrabold">{selectedPartySummary.party.name}</h2>
                <p className="text-xs text-slate-300">
                  PIC: {selectedPartySummary.party.picName || "—"} ·{" "}
                  {selectedPartySummary.party.email || "No email"} ·{" "}
                  {selectedPartySummary.party.phone || "No phone"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPartyId(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Close drawer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5">
              <button
                type="button"
                onClick={() => onEditParty(selectedPartySummary.party)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Settings2 size={13} /> Edit Profile
              </button>
              <button
                type="button"
                onClick={() => onOpenStatement(selectedPartySummary.party)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <FileSpreadsheet size={13} /> Customer Statement
              </button>
              <button
                type="button"
                onClick={() => onNavigate("/bookings")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <CreditCard size={13} /> Bookings ({selectedPartySummary.totalBookings})
              </button>
            </div>

            {/* Drawer Sub-tabs */}
            <div className="flex gap-1 border-b border-slate-200 px-5 pt-2">
              {(
                [
                  { id: "overview", label: "Overview", icon: Users },
                  { id: "bookings", label: `Bookings (${selectedPartySummary.totalBookings})`, icon: Layers },
                  {
                    id: "documents",
                    label: `Invoices & Receipts (${selectedPartySummary.documents.length})`,
                    icon: FileText,
                  },
                  {
                    id: "transactions",
                    label: `History & Refunds (${selectedPartySummary.transactions.length})`,
                    icon: History,
                  },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDrawerTab(id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition ${
                    drawerTab === id
                      ? "border-[#FF5A00] text-[#0A1628]"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {drawerTab === "overview" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">Active Bookings</div>
                      <div className="mt-1 text-xl font-extrabold text-[#0A1628]">
                        {selectedPartySummary.activeBookings}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">Invoices</div>
                      <div className="mt-1 text-xl font-extrabold text-[#0A1628]">
                        {selectedPartySummary.invoiceCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">Receipts</div>
                      <div className="mt-1 text-xl font-extrabold text-[#0A1628]">
                        {selectedPartySummary.receiptCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">Refunds</div>
                      <div className="mt-1 text-xl font-extrabold text-amber-700">
                        {selectedPartySummary.refundCount}
                      </div>
                    </div>
                  </div>

                  {/* Balances by original currency */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Balances by Original Currency
                    </h3>
                    {selectedPartySummary.totalsByCurrency.length === 0 ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                        No financial activity recorded yet.
                      </div>
                    ) : (
                      selectedPartySummary.totalsByCurrency.map((row) => (
                        <div
                          key={row.currency}
                          className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4"
                        >
                          <div>
                            <div className="text-[10px] uppercase text-slate-400">Billed ({row.currency})</div>
                            <div className="text-xs font-bold tabular-nums text-[#0A1628]">
                              {fmtMoney(row.billed, row.currency)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase text-slate-400">Paid</div>
                            <div className="text-xs font-bold tabular-nums text-emerald-700">
                              {fmtMoney(row.paid, row.currency)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase text-slate-400">Refunded</div>
                            <div className="text-xs font-bold tabular-nums text-amber-700">
                              {fmtMoney(row.refunded, row.currency)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase text-slate-400">Outstanding</div>
                            <div className="text-xs font-bold tabular-nums text-rose-700">
                              {fmtMoney(row.outstanding, row.currency)}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Lead Origin Info */}
                  {selectedPartySummary.originLead && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                      <div className="font-bold">Converted from Business Lead</div>
                      <p className="mt-0.5">
                        {selectedPartySummary.originLead.leadCode} · {selectedPartySummary.originLead.company} (
                        {selectedPartySummary.originLead.contact}) · Stage: {selectedPartySummary.originLead.stage}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {drawerTab === "bookings" && (
                <div className="space-y-2.5">
                  {selectedPartySummary.bookings.map((bk) => {
                    const bkPays = payments.filter((p) => p.bookingId === bk.id);
                    const refundOpts =
                      selectedPartySummary.segment !== "vendor"
                        ? computeRefundableByOriginalPayment(bk, bkPays).filter((o) => o.remainingRefundable > 0.009)
                        : [];
                    return (
                      <div key={bk.id} className="rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onOpenBooking(bk.id)}
                                className="font-bold text-[#0A1628] hover:text-[#FF5A00]"
                              >
                                {bk.reference}
                              </button>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                {getServiceDisplayLabel(bk.service)}
                              </span>
                              <span className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                {bk.status}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600">{bk.description}</p>
                            <div className="mt-1 flex flex-wrap gap-3 text-[11px] tabular-nums text-slate-500">
                              <span>
                                Sell:{" "}
                                <strong className="text-[#0A1628]">
                                  {fmtMoney(Number(bk.sell), bk.clientCurrency || bk.currency)}
                                </strong>
                              </span>
                              <span>
                                HPP:{" "}
                                <strong className="text-slate-700">
                                  {fmtMoney(Number(bk.hpp), bk.vendorCurrency || bk.currency)}
                                </strong>
                              </span>
                              <span>Date: {bk.invoiceDate}</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenDocument("INVOICE", bk)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <FileText size={11} /> Invoice
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenDocument("RECEIPT", bk)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <ReceiptText size={11} /> Receipt
                            </button>
                            {canRefund && refundOpts.length > 0 && (
                              <button
                                type="button"
                                onClick={() => openRefundForBooking(selectedPartySummary.party, bk, refundOpts[0].payment.id)}
                                className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10.5px] font-semibold text-amber-800 hover:bg-amber-100"
                              >
                                <RotateCcw size={11} /> Refund
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {selectedPartySummary.bookings.length === 0 && (
                    <div className="py-10 text-center text-xs text-slate-500">No linked bookings yet.</div>
                  )}
                </div>
              )}

              {drawerTab === "documents" && (
                <div className="space-y-2">
                  {selectedPartySummary.documents.map((doc) => {
                    const bk = bookings.find((b) => b.id === doc.bookingId);
                    const docType = String(doc.documentType || "").toUpperCase();
                    const canOpenTpl =
                      bk && (docType === "INVOICE" || docType === "RECEIPT" || docType === "CL" || docType === "VOUCHER");
                    return (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-[#0A1628]">{doc.documentNumber}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              {docType}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {doc.title} · {doc.issueDate}
                          </div>
                        </div>
                        {canOpenTpl && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenDocument(docType as "INVOICE" | "CL" | "RECEIPT" | "VOUCHER", bk)
                            }
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0A1628] hover:border-[#FF5A00] hover:text-[#FF5A00]"
                          >
                            Open / Export PDF
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {selectedPartySummary.documents.length === 0 && (
                    <div className="py-10 text-center text-xs text-slate-500">
                      No saved documents yet. Open any booking above to generate an invoice or receipt.
                    </div>
                  )}
                </div>
              )}

              {drawerTab === "transactions" && (
                <div className="space-y-2">
                  {selectedPartySummary.transactions.map((tx) => {
                    const badge = txKindBadge(tx.kind);
                    const bk = tx.bookingId != null ? bookings.find((b) => b.id === tx.bookingId) : undefined;
                    const canRefundThisTx =
                      canRefund &&
                      selectedPartySummary.segment !== "vendor" &&
                      tx.kind === "pay_in" &&
                      tx.approvalStatus !== "PENDING_APPROVAL" &&
                      Boolean(bk);
                    return (
                      <div key={tx.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[#0A1628]">{tx.number}</span>
                              <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                                {badge.label}
                              </span>
                              {tx.bookingRef && (
                                <span className="text-[11px] font-medium text-slate-500">{tx.bookingRef}</span>
                              )}
                              {tx.originalPaymentRef?.originalPaymentNumber && (
                                <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Ref Orig: {tx.originalPaymentRef.originalPaymentNumber}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-slate-600">{tx.description}</p>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {tx.transactionDate} · {tx.method} · {tx.approvalStatus}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-bold tabular-nums text-[#0A1628]">
                              {fmtMoney(tx.amount, tx.currency)}
                            </div>
                            {canRefundThisTx && bk && (
                              <button
                                type="button"
                                onClick={() => openRefundForBooking(selectedPartySummary.party, bk, tx.id)}
                                className="mt-1 inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100"
                              >
                                <RotateCcw size={10} /> Issue Refund
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {selectedPartySummary.transactions.length === 0 && (
                    <div className="py-10 text-center text-xs text-slate-500">
                      No payment or refund transactions recorded yet.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Client Refund Modal */}
      {refundTarget && (
        <ClientRefundModal
          party={refundTarget.party}
          booking={refundTarget.booking}
          bookingPayments={payments.filter((p) => p.bookingId === refundTarget.booking.id)}
          accounts={accounts}
          initialOriginalPaymentId={refundTarget.originalPaymentId}
          onClose={() => setRefundTarget(null)}
          onSaved={(msg) => {
            setRefundTarget(null);
            onToast(msg);
            onRefresh();
          }}
        />
      )}

      {/* Service Package Editor Modal */}
      {packageModal && (
        <ServicePackageModal
          pkg={packageModal === "new" ? null : packageModal}
          onClose={() => setPackageModal(null)}
          onSaved={(nextPackages, msg) => {
            setPackages(nextPackages);
            setPackageModal(null);
            onToast(msg);
          }}
        />
      )}
    </div>
  );
}

function ServicePackageModal({
  pkg,
  onClose,
  onSaved,
}: {
  pkg: ServicePackage | null;
  onClose: () => void;
  onSaved: (packages: ServicePackage[], message: string) => void;
}) {
  const [code, setCode] = useState(pkg?.code || "PKG-");
  const [name, setName] = useState(pkg?.name || "");
  const [service, setService] = useState<ServiceKey>(pkg?.service || "LA B2B");
  const [description, setDescription] = useState(pkg?.description || "");
  const [clientCurrency, setClientCurrency] = useState<CrmCurrency>(pkg?.clientCurrency || "SAR");
  const [vendorCurrency, setVendorCurrency] = useState<CrmCurrency>(pkg?.vendorCurrency || "SAR");
  const [defaultPax, setDefaultPax] = useState(String(pkg?.defaultPax || 35));
  const [defaultDays, setDefaultDays] = useState(String(pkg?.defaultDays || 9));
  const [status, setStatus] = useState<"Active" | "Inactive">(pkg?.status || "Active");
  const [items, setItems] = useState<ServicePackageItem[]>(
    pkg?.items?.length
      ? pkg.items
      : [
          {
            id: "item-1",
            label: "Hotel Makkah & Madinah",
            service: "Hotel",
            qty: 1,
            unit: "pkg",
            sellUnitPrice: 0,
            hppUnitPrice: 0,
          },
        ]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const totals = useMemo(() => {
    const sellPrice = items.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.sellUnitPrice) || 0), 0);
    const hppPrice = items.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.hppUnitPrice) || 0), 0);
    return { sellPrice, hppPrice };
  }, [items]);

  const updateItem = (idx: number, patch: Partial<ServicePackageItem>) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        label: "",
        service,
        qty: 1,
        unit: "unit",
        sellUnitPrice: 0,
        hppUnitPrice: 0,
      },
    ]);
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const payload = {
        id: pkg?.id,
        code,
        name,
        service,
        description,
        clientCurrency,
        vendorCurrency,
        defaultPax: Number(defaultPax) || 1,
        defaultDays: Number(defaultDays) || 1,
        status,
        items,
        sellPrice: totals.sellPrice,
        hppPrice: totals.hppPrice,
      };
      const res = await apiFetch("/api/crm/packages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Could not save package.");
      onSaved(json.packages || [], pkg ? "Service package updated." : "Service package created.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save package.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#0A1628]/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Service Package Editor"
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-[#0A1628]">
              {pkg ? `Edit Package: ${pkg.name}` : "New Service Package"}
            </h2>
            <p className="text-xs text-slate-500">
              Define reusable multi-item services with separate selling price and HPP cost.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Package Code</label>
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="PKG-UMR-9D"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#FF5A00] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Package Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Umrah Reguler 9 Hari Full Service"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#FF5A00] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Category</label>
              <select
                value={service}
                onChange={(e) => setService(e.target.value as ServiceKey)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
              >
                {SERVICE_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {getServiceDisplayLabel(k)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Sell Currency</label>
              <select
                value={clientCurrency}
                onChange={(e) => setClientCurrency(e.target.value as CrmCurrency)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
              >
                <option value="SAR">SAR</option>
                <option value="USD">USD</option>
                <option value="IDR">IDR</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">HPP Currency</label>
              <select
                value={vendorCurrency}
                onChange={(e) => setVendorCurrency(e.target.value as CrmCurrency)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
              >
                <option value="SAR">SAR</option>
                <option value="USD">USD</option>
                <option value="IDR">IDR</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default Pax</label>
              <input
                type="number"
                min="1"
                value={defaultPax}
                onChange={(e) => setDefaultPax(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Default Days</label>
              <input
                type="number"
                min="1"
                value={defaultDays}
                onChange={(e) => setDefaultDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Description</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Scope, hotel tier, transport & inclusions"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "Active" | "Inactive")}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          {/* Line Items */}
          <div className="rounded-lg border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs font-bold text-[#0A1628]">Package Service Items (Sell vs HPP)</span>
              <button
                type="button"
                onClick={addItem}
                className="inline-flex items-center gap-1 rounded bg-[#0A1628] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#13294b]"
              >
                <Plus size={12} /> Add Item
              </button>
            </div>
            <div className="divide-y divide-slate-100 p-2">
              {items.map((row, idx) => (
                <div key={row.id} className="grid grid-cols-12 items-center gap-2 py-1.5">
                  <input
                    required
                    value={row.label}
                    onChange={(e) => updateItem(idx, { label: e.target.value })}
                    placeholder="Item description"
                    className="col-span-12 rounded border border-slate-300 px-2 py-1.5 text-xs sm:col-span-4"
                  />
                  <select
                    value={row.service}
                    onChange={(e) => updateItem(idx, { service: e.target.value as ServiceKey })}
                    className="col-span-4 rounded border border-slate-300 bg-white px-1.5 py-1.5 text-xs sm:col-span-2"
                  >
                    {SERVICE_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {getServiceDisplayLabel(k)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={row.qty}
                    onChange={(e) => updateItem(idx, { qty: Number(e.target.value) })}
                    placeholder="Qty"
                    className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs tabular-nums sm:col-span-1"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.sellUnitPrice}
                    onChange={(e) => updateItem(idx, { sellUnitPrice: Number(e.target.value) })}
                    placeholder={`Sell (${clientCurrency})`}
                    title={`Selling price per unit (${clientCurrency})`}
                    className="col-span-3 rounded border border-slate-300 px-2 py-1.5 text-xs tabular-nums sm:col-span-2"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.hppUnitPrice}
                    onChange={(e) => updateItem(idx, { hppUnitPrice: Number(e.target.value) })}
                    placeholder={`HPP (${vendorCurrency})`}
                    title={`HPP cost per unit (${vendorCurrency})`}
                    className="col-span-3 rounded border border-slate-300 px-2 py-1.5 text-xs tabular-nums sm:col-span-2"
                  />
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    disabled={items.length <= 1}
                    className="col-span-12 flex justify-end text-rose-500 disabled:opacity-30 sm:col-span-1 sm:justify-center"
                    aria-label="Remove line item"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-5 border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs">
              <span>
                Total Sell:{" "}
                <strong className="tabular-nums text-[#0A1628]">
                  {fmtMoney(totals.sellPrice, clientCurrency)}
                </strong>
              </span>
              <span>
                Total HPP:{" "}
                <strong className="tabular-nums text-slate-700">
                  {fmtMoney(totals.hppPrice, vendorCurrency)}
                </strong>
              </span>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#e05000] disabled:opacity-60"
            >
              {saving ? "Saving..." : pkg ? "Save Changes" : "Create Package"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
