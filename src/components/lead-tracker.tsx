"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Lock,
  Mail,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Target,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { TableExportButton } from "@/components/table-export-button";
import { getLocalTodayYmd } from "@/lib/date-range";
import {
  LEAD_COMPACT_HEADERS,
  LEAD_CURRENCIES,
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  LEAD_STAGES,
  computeLeadAgeDays,
  computeLeadAlert,
  formatLeadValue,
  isValidYmd,
  summarizeLeadDashboard,
  type BusinessLead,
  type LeadAlertTone,
  type LeadPriority,
  type LeadSource,
  type LeadStage,
} from "@/lib/lead-tracker";

interface LeadTrackerPageProps {
  leads: BusinessLead[];
  onRefresh: () => Promise<void> | void;
  onToast: (message: string) => void;
  onNavigate?: (path: string) => void;
}

interface LeadFormState {
  id: number | null;
  leadCode: string;
  addedDate: string;
  contact: string;
  company: string;
  email: string;
  phone: string;
  source: LeadSource;
  needOffer: string;
  value: string;
  ccy: string;
  stage: LeadStage;
  priority: LeadPriority;
  lastContact: string;
  nextDate: string;
  nextStep: string;
  owner: string;
  notes: string;
}

function makeEmptyLeadForm(todayYmd: string, defaultCcy = "IDR"): LeadFormState {
  return {
    id: null,
    leadCode: "",
    addedDate: todayYmd,
    contact: "",
    company: "",
    email: "",
    phone: "",
    source: "Website",
    needOffer: "",
    value: "",
    ccy: defaultCcy,
    stage: "New",
    priority: "Medium",
    lastContact: "",
    nextDate: "",
    nextStep: "",
    owner: "",
    notes: "",
  };
}

function leadToFormState(lead: BusinessLead): LeadFormState {
  const sourceVal = (LEAD_SOURCES as readonly string[]).includes(lead.source)
    ? (lead.source as LeadSource)
    : "Other";
  const stageVal = (LEAD_STAGES as readonly string[]).includes(lead.stage)
    ? (lead.stage as LeadStage)
    : "New";
  const priorityVal = (LEAD_PRIORITIES as readonly string[]).includes(lead.priority)
    ? (lead.priority as LeadPriority)
    : "Medium";

  return {
    id: lead.id,
    leadCode: lead.leadCode || "",
    addedDate: lead.addedDate || "",
    contact: lead.contact || "",
    company: lead.company || "",
    email: lead.email || "",
    phone: lead.phone || "",
    source: sourceVal,
    needOffer: lead.needOffer || "",
    value: Number(lead.value || 0) > 0 ? String(Number(lead.value)) : "",
    ccy: (lead.ccy || "IDR").toUpperCase(),
    stage: stageVal,
    priority: priorityVal,
    lastContact: lead.lastContact || "",
    nextDate: lead.nextDate || "",
    nextStep: lead.nextStep || "",
    owner: lead.owner || "",
    notes: lead.notes || "",
  };
}

function alertToneColor(tone: LeadAlertTone): { text: string; dot: string; bg: string; border: string } {
  if (tone === "danger") {
    return { text: "#B91C1C", dot: "#DC2626", bg: "#FEF2F2", border: "#FECACA" };
  }
  if (tone === "warning") {
    return { text: "#9A3412", dot: "#D97706", bg: "#FFF7ED", border: "#FED7AA" };
  }
  if (tone === "success") {
    return { text: "#047857", dot: "#16A34A", bg: "#ECFDF5", border: "#A7F3D0" };
  }
  return { text: "#475569", dot: "#64748B", bg: "#F8FAFC", border: "#E2E8F0" };
}

function stageAccentColor(stage: string): string {
  switch (stage) {
    case "Won":
      return "#047857";
    case "Lost":
      return "#64748B";
    case "Negotiation":
    case "Proposal":
      return "#002B8F";
    case "Qualified":
      return "#2563EB";
    case "Contacted":
      return "#D97706";
    default:
      return "#1E1E1E";
  }
}

function priorityAccentColor(priority: string): string {
  if (priority === "High") return "#B91C1C";
  if (priority === "Low") return "#475569";
  return "#0D47C9";
}

export function LeadTrackerPage({
  leads,
  onRefresh,
  onToast,
  onNavigate,
}: LeadTrackerPageProps) {
  const todayYmd = getLocalTodayYmd();

  const [selectedCcy, setSelectedCcy] = useState<string>("IDR");
  const [searchQuery, setSearchQuery] = useState("");
  const [stageFilter, setStageFilter] = useState<string>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [alertFilter, setAlertFilter] = useState<string>("ALL");
  const [ccyFilter, setCcyFilter] = useState<string>("ALL");

  const [modalForm, setModalForm] = useState<LeadFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [convertingId, setConvertingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [inlineBusyId, setInlineBusyId] = useState<number | null>(null);

  const summary = useMemo(
    () => summarizeLeadDashboard(leads, selectedCcy, todayYmd),
    [leads, selectedCcy, todayYmd]
  );

  // Sync default dashboard CCY when available currencies change and current choice isn't populated
  useEffect(() => {
    if (
      summary.ccyBreakdown.length > 0 &&
      !summary.ccyBreakdown.some((c) => c.ccy === selectedCcy)
    ) {
      setSelectedCcy(summary.ccyBreakdown[0].ccy);
    }
  }, [summary.ccyBreakdown, selectedCcy]);

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>(LEAD_CURRENCIES);
    for (const l of leads) {
      const code = String(l.ccy || "").trim().toUpperCase();
      if (code) set.add(code);
    }
    return Array.from(set);
  }, [leads]);

  const enrichedLeads = useMemo(() => {
    return leads.map((lead) => ({
      lead,
      ageDays: computeLeadAgeDays(lead.addedDate, todayYmd),
      alert: computeLeadAlert(lead, todayYmd),
    }));
  }, [leads, todayYmd]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedLeads.filter(({ lead, alert }) => {
      if (stageFilter !== "ALL" && lead.stage !== stageFilter) return false;
      if (priorityFilter !== "ALL" && lead.priority !== priorityFilter) return false;
      if (sourceFilter !== "ALL" && lead.source !== sourceFilter) return false;
      if (ccyFilter !== "ALL" && String(lead.ccy || "").toUpperCase() !== ccyFilter) return false;

      if (alertFilter === "ACTION" && !alert.requiresAction) return false;
      if (alertFilter === "OVERDUE" && alert.code !== "OVERDUE") return false;
      if (alertFilter === "DUE_TODAY" && alert.code !== "DUE_TODAY") return false;
      if (
        alertFilter === "MISSING_PLAN" &&
        !["NEEDS_PLAN", "NO_NEXT_DATE", "NO_NEXT_STEP"].includes(alert.code)
      ) {
        return false;
      }
      if (alertFilter === "STALE" && alert.code !== "STALE") return false;
      if (alertFilter === "ON_TRACK" && alert.code !== "ON_TRACK") return false;
      if (
        alertFilter === "CLOSED" &&
        alert.code !== "CLOSED_WON" &&
        alert.code !== "CLOSED_LOST"
      ) {
        return false;
      }

      if (q) {
        const haystack = [
          lead.leadCode,
          lead.contact,
          lead.company,
          lead.email,
          lead.phone,
          lead.source,
          lead.needOffer,
          lead.ccy,
          lead.stage,
          lead.priority,
          lead.nextStep,
          lead.owner,
          lead.notes,
          alert.label,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    enrichedLeads,
    searchQuery,
    stageFilter,
    priorityFilter,
    sourceFilter,
    alertFilter,
    ccyFilter,
  ]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    stageFilter !== "ALL" ||
    priorityFilter !== "ALL" ||
    sourceFilter !== "ALL" ||
    alertFilter !== "ALL" ||
    ccyFilter !== "ALL";

  const resetFilters = () => {
    setSearchQuery("");
    setStageFilter("ALL");
    setPriorityFilter("ALL");
    setSourceFilter("ALL");
    setAlertFilter("ALL");
    setCcyFilter("ALL");
  };

  const handleSaveModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!modalForm) return;
    if (!modalForm.contact.trim() && !modalForm.company.trim()) {
      onToast("Isi minimal Contact atau Company untuk mengidentifikasi lead.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        leadCode: modalForm.leadCode.trim() || null,
        addedDate: modalForm.addedDate.trim() || null,
        contact: modalForm.contact.trim() || null,
        company: modalForm.company.trim() || null,
        email: modalForm.email.trim() || null,
        phone: modalForm.phone.trim() || null,
        source: modalForm.source,
        needOffer: modalForm.needOffer.trim(),
        value: modalForm.value.trim() === "" ? 0 : Number(modalForm.value),
        ccy: modalForm.ccy.trim().toUpperCase() || "IDR",
        stage: modalForm.stage,
        priority: modalForm.priority,
        lastContact: modalForm.lastContact.trim() || null,
        nextDate: modalForm.nextDate.trim() || null,
        nextStep: modalForm.nextStep.trim() || null,
        owner: modalForm.owner.trim() || null,
        notes: modalForm.notes.trim() || null,
      };

      const url = modalForm.id ? `/api/leads/${modalForm.id}` : "/api/leads";
      const method = modalForm.id ? "PATCH" : "POST";
      const res = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "Gagal menyimpan data lead.");
      }
      setModalForm(null);
      setConfirmDeleteId(null);
      await onRefresh();
      onToast(modalForm.id ? "Lead diperbarui." : "Lead baru ditambahkan.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menyimpan lead.");
    } finally {
      setSaving(false);
    }
  };

  const handleInlineFieldUpdate = async (
    lead: BusinessLead,
    patch: Partial<{ stage: LeadStage; priority: LeadPriority }>
  ) => {
    setInlineBusyId(lead.id);
    try {
      const res = await apiFetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadCode: lead.leadCode,
          addedDate: lead.addedDate,
          contact: lead.contact,
          company: lead.company,
          email: lead.email,
          phone: lead.phone,
          source: lead.source,
          needOffer: lead.needOffer,
          value: lead.value,
          ccy: lead.ccy,
          stage: patch.stage ?? lead.stage,
          priority: patch.priority ?? lead.priority,
          lastContact: lead.lastContact,
          nextDate: lead.nextDate,
          nextStep: lead.nextStep,
          owner: lead.owner,
          notes: lead.notes,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "Gagal memperbarui status lead.");
      }
      await onRefresh();
      onToast("Status lead diperbarui.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal memperbarui status.");
    } finally {
      setInlineBusyId(null);
    }
  };

  const handleDeleteLead = async (id: number) => {
    setDeletingId(id);
    try {
      const res = await apiFetch(`/api/leads/${id}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "Gagal menghapus lead.");
      }
      if (modalForm?.id === id) setModalForm(null);
      setConfirmDeleteId(null);
      await onRefresh();
      onToast("Lead dihapus.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menghapus lead.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleConvertToParty = async (lead: BusinessLead) => {
    setConvertingId(lead.id);
    try {
      const res = await apiFetch(`/api/leads/${lead.id}/convert-party`, {
        method: "POST",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "Gagal mengonversi lead ke CRM.");
      }
      await onRefresh();
      onToast(
        body.alreadyConverted
          ? "Lead ini sudah terhubung dengan partner CRM."
          : `Lead "${lead.company || lead.contact}" ditambahkan ke CRM sebagai Client.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengonversi lead ke CRM.");
    } finally {
      setConvertingId(null);
    }
  };

  // Live preview of read-only formula fields inside the Add/Edit modal
  const modalPreviewAge = modalForm
    ? computeLeadAgeDays(modalForm.addedDate, todayYmd)
    : null;
  const modalPreviewAlert = modalForm
    ? computeLeadAlert(
        {
          stage: modalForm.stage,
          addedDate: modalForm.addedDate || null,
          lastContact: modalForm.lastContact || null,
          nextDate: modalForm.nextDate || null,
          nextStep: modalForm.nextStep || null,
        },
        todayYmd
      )
    : null;

  return (
    <div>
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE / PIPELINE &amp; FOLLOW-UP</div>
          <h1>Business Lead Tracker</h1>
          <p>
            Identify every prospect, monitor pipeline stage &amp; single-currency estimates, and review manual follow-ups without automated messaging.
          </p>
        </div>
        <div className="action-row">
          {onNavigate && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onNavigate("/crm")}
            >
              <Users size={15} /> CRM Partners
            </button>
          )}
          <TableExportButton
            size="sm"
            disabled={!filteredLeads.length}
            getData={() => ({
              filename: `tamima-lead-tracker-${todayYmd}`,
              sheetName: "Lead Tracker",
              title: "Business Lead Tracker",
              subtitle: `Counted leads (with Added date): ${summary.countedRecords} · ${summary.activeCcy} Open Pipeline: ${formatLeadValue(summary.activeCcyOpenValue, summary.activeCcy)} (No FX conversion)`,
              headers: [...LEAD_COMPACT_HEADERS],
              rows: filteredLeads.map(({ lead, ageDays, alert }) => [
                lead.leadCode || "",
                lead.addedDate || "",
                lead.contact || "",
                lead.company || "",
                lead.email || "",
                lead.phone || "",
                lead.source,
                lead.needOffer || "",
                Number(lead.value || 0),
                String(lead.ccy || "IDR").toUpperCase(),
                lead.stage,
                lead.priority,
                lead.lastContact || "",
                lead.nextDate || "",
                lead.nextStep || "",
                lead.owner || "",
                lead.notes || "",
                ageDays === null ? "" : ageDays,
                alert.label,
              ]),
            })}
            onExported={(_fmt, name) => onToast(`Exported ${name}`)}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setModalForm(makeEmptyLeadForm(todayYmd, selectedCcy))}
          >
            <Plus size={16} /> Add Lead
          </button>
        </div>
      </div>

      {/* Dashboard Metrics Strip */}
      <div className="metrics-grid four">
        <div className="metric">
          <div className="metric-top">
            <span>Counted Leads (Added)</span>
            <span className="metric-icon blue">
              <Target size={17} />
            </span>
          </div>
          <strong>{summary.countedRecords}</strong>
          <small>
            {summary.missingAddedCount > 0
              ? `${summary.missingAddedCount} draft without Added date · ID optional`
              : `${summary.openCount} active · ${summary.wonCount} won · ID optional`}
          </small>
        </div>

        <div className="metric">
          <div className="metric-top">
            <span>Pipeline Estimate ({summary.activeCcy})</span>
            <select
              aria-label="Dashboard Pipeline Currency"
              className="filter-search-select compact"
              value={summary.activeCcy}
              onChange={(e) => setSelectedCcy(e.target.value)}
              style={{ minHeight: "28px", fontSize: "11px", padding: "2px 6px" }}
            >
              {availableCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <strong>{formatLeadValue(summary.activeCcyOpenValue, summary.activeCcy)}</strong>
          <small>
            {summary.activeCcyOpenCount} open in {summary.activeCcy} · No FX conversion
          </small>
        </div>

        <div className="metric">
          <div className="metric-top">
            <span>Follow-Up Alerts</span>
            <span className={`metric-icon ${summary.overdueCount > 0 ? "orange" : "blue"}`}>
              <CalendarClock size={17} />
            </span>
          </div>
          <strong style={{ color: summary.overdueCount > 0 ? "#B91C1C" : undefined }}>
            {summary.actionRequiredCount}
          </strong>
          <small>
            {summary.overdueCount} overdue · {summary.dueTodayCount} due today · {summary.needsPlanCount + summary.staleCount} review
          </small>
        </div>

        <div className="metric">
          <div className="metric-top">
            <span>Qualified &amp; Won</span>
            <span className="metric-icon green">
              <TrendingUp size={17} />
            </span>
          </div>
          <strong>
            {summary.qualifiedCount} <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--muted)" }}>active</span> · {summary.wonCount} <span style={{ fontSize: "13px", fontWeight: 600, color: "#047857" }}>won</span>
          </strong>
          <small>
            {summary.wonCount > 0
              ? `${formatLeadValue(summary.activeCcyWonValue, summary.activeCcy)} won in ${summary.activeCcy}`
              : "Qualified, Proposal, Negotiation & Won"}
          </small>
        </div>
      </div>

      {/* Stage & Priority Breakdown Panel */}
      <section className="panel" style={{ marginBottom: "18px" }}>
        <div
          className="panel-heading"
          style={{ minHeight: "52px", padding: "12px 18px", borderBottom: "1px solid var(--line)" }}
        >
          <div>
            <h2 style={{ fontSize: "13.5px" }}>Pipeline Stage &amp; Priority Breakdown</h2>
            <p>
              Dashboard counts records with an <strong>Added</strong> date. Click a stage or priority below to filter the tracker.
            </p>
          </div>
          {summary.ccyBreakdown.length > 1 && (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", fontSize: "11px", color: "var(--muted)" }}>
              <span style={{ fontWeight: 700, color: "var(--navy)" }}>Single-CCY Totals:</span>
              {summary.ccyBreakdown.map((item) => (
                <button
                  key={item.ccy}
                  type="button"
                  onClick={() => {
                    setSelectedCcy(item.ccy);
                    setCcyFilter(item.ccy);
                  }}
                  style={{
                    border: item.ccy === summary.activeCcy ? "1px solid var(--electric)" : "1px solid var(--line)",
                    background: item.ccy === summary.activeCcy ? "var(--navy-tint)" : "#FFFFFF",
                    color: "var(--navy)",
                    borderRadius: "6px",
                    padding: "4px 9px",
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {formatLeadValue(item.openValue, item.ccy)} ({item.openCount})
                </button>
              ))}
            </div>
          )}
        </div>
        <div
          style={{
            padding: "12px 18px",
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
            <button
              type="button"
              onClick={() => setStageFilter("ALL")}
              className="btn"
              style={{
                minHeight: "34px",
                padding: "0 11px",
                fontSize: "11.5px",
                background: stageFilter === "ALL" ? "var(--navy)" : "#FFFFFF",
                color: stageFilter === "ALL" ? "#FFFFFF" : "var(--text)",
                border: `1px solid ${stageFilter === "ALL" ? "var(--navy)" : "var(--line-strong)"}`,
              }}
            >
              All Stages ({summary.countedRecords})
            </button>
            {LEAD_STAGES.map((st) => {
              const active = stageFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(active ? "ALL" : st)}
                  className="btn"
                  style={{
                    minHeight: "34px",
                    padding: "0 10px",
                    fontSize: "11.5px",
                    fontVariantNumeric: "tabular-nums",
                    background: active ? "var(--navy-tint)" : "#FFFFFF",
                    color: active ? "var(--navy)" : "var(--text)",
                    border: `1px solid ${active ? "var(--electric)" : "var(--line)"}`,
                  }}
                >
                  <span>{st}</span>
                  <strong style={{ color: stageAccentColor(st) }}>{summary.stageCounts[st]}</strong>
                </button>
              );
            })}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
            <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--muted)" }}>Priority:</span>
            {LEAD_PRIORITIES.map((pr) => {
              const active = priorityFilter === pr;
              return (
                <button
                  key={pr}
                  type="button"
                  onClick={() => setPriorityFilter(active ? "ALL" : pr)}
                  className="btn"
                  style={{
                    minHeight: "34px",
                    padding: "0 10px",
                    fontSize: "11.5px",
                    fontVariantNumeric: "tabular-nums",
                    background: active ? "var(--orange-soft)" : "#FFFFFF",
                    color: active ? "#9A3412" : "var(--text)",
                    border: `1px solid ${active ? "var(--orange)" : "var(--line)"}`,
                  }}
                >
                  <span>{pr}</span>
                  <strong style={{ color: priorityAccentColor(pr) }}>{summary.priorityCounts[pr]}</strong>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Search & Multi-Field Filter Bar */}
      <section className="panel" style={{ marginBottom: "18px" }}>
        <div className="filter-search-toolbar" style={{ borderRadius: "8px" }}>
          <div className="filter-search-row">
            <label className="search-box" style={{ flex: "1 1 250px", maxWidth: "380px" }}>
              <Search size={14} />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, contact, company, need, owner, next step..."
                aria-label="Search leads"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  style={{ border: 0, background: "transparent", color: "var(--muted)", display: "grid", placeItems: "center" }}
                >
                  <X size={13} />
                </button>
              )}
            </label>

            <div className="filter-search-group">
              <span className="filter-search-label">Source:</span>
              <select
                aria-label="Filter by Source"
                className={`filter-search-select ${sourceFilter !== "ALL" ? "is-active-filter" : ""}`}
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
              >
                <option value="ALL">All Sources</option>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-search-group">
              <span className="filter-search-label">CCY:</span>
              <select
                aria-label="Filter by Currency"
                className={`filter-search-select ${ccyFilter !== "ALL" ? "is-active-filter" : ""}`}
                value={ccyFilter}
                onChange={(e) => {
                  setCcyFilter(e.target.value);
                  if (e.target.value !== "ALL") setSelectedCcy(e.target.value);
                }}
              >
                <option value="ALL">All CCY</option>
                {availableCurrencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-search-group">
              <span className="filter-search-label">Alert:</span>
              <select
                aria-label="Filter by Formula Alert"
                className={`filter-search-select ${alertFilter !== "ALL" ? "is-active-filter" : ""}`}
                value={alertFilter}
                onChange={(e) => setAlertFilter(e.target.value)}
              >
                <option value="ALL">All Alerts</option>
                <option value="ACTION">Needs Follow-Up Review</option>
                <option value="OVERDUE">Overdue Only</option>
                <option value="DUE_TODAY">Due Today</option>
                <option value="MISSING_PLAN">Missing Next Date / Step</option>
                <option value="STALE">Quiet 14+ Days</option>
                <option value="ON_TRACK">On Track</option>
                <option value="CLOSED">Closed (Won / Lost)</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button type="button" className="btn-reset-filters" onClick={resetFilters}>
                <RotateCcw size={12} /> Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main Lead Tracker Grid + Adaptive Mobile Cards */}
      <section className="panel table-panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <h2>Lead Pipeline Register</h2>
            <p>
              Showing {filteredLeads.length} of {leads.length} lead{leads.length === 1 ? "" : "s"} ·{" "}
              <Lock size={11} style={{ display: "inline", verticalAlign: "-1px" }} />{" "}
              <strong>Age (days)</strong> &amp; <strong>Alert</strong> are formula-calculated and read-only
            </p>
          </div>
          <div style={{ fontSize: "11px", color: "var(--muted)", fontWeight: 600 }}>
            Manual follow-up review only — no auto-messaging
          </div>
        </div>

        {filteredLeads.length === 0 ? (
          <div style={{ padding: "36px 20px", textAlign: "center" }}>
            <div className="empty" style={{ padding: "10px 16px" }}>
              <div className="empty-icon">
                <Target size={21} />
              </div>
              <strong>
                {leads.length === 0
                  ? "No business leads recorded yet"
                  : "No leads match the selected filters"}
              </strong>
              <span>
                {leads.length === 0
                  ? "Log your first inquiry with Contact or Company, an Added date for Dashboard tracking, estimated Value & CCY, and your manual Next Step."
                  : "Adjust your search or reset filters to view all pipeline entries."}
              </span>
            </div>
            <div style={{ marginTop: "14px", display: "flex", justifyContent: "center", gap: "10px", flexWrap: "wrap" }}>
              {hasActiveFilters && (
                <button type="button" className="btn btn-outline" onClick={resetFilters}>
                  <RotateCcw size={14} /> Reset Filters
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setModalForm(makeEmptyLeadForm(todayYmd, selectedCcy))}
              >
                <Plus size={15} /> Log First Lead
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop High-Density Table with Exact Compact Headers */}
            <div className="table-wrap hidden md:block">
              <table style={{ minWidth: "1520px" }}>
                <thead>
                  <tr>
                    <th style={{ minWidth: "74px" }}>ID</th>
                    <th style={{ minWidth: "96px" }}>Added</th>
                    <th style={{ minWidth: "130px" }}>Contact</th>
                    <th style={{ minWidth: "135px" }}>Company</th>
                    <th style={{ minWidth: "140px" }}>Email</th>
                    <th style={{ minWidth: "110px" }}>Phone</th>
                    <th style={{ minWidth: "95px" }}>Source</th>
                    <th style={{ minWidth: "165px" }}>Need / Offer</th>
                    <th className="right" style={{ minWidth: "95px" }}>Value</th>
                    <th style={{ minWidth: "56px" }}>CCY</th>
                    <th style={{ minWidth: "120px" }}>Stage</th>
                    <th style={{ minWidth: "96px" }}>Priority</th>
                    <th style={{ minWidth: "96px" }}>Last Contact</th>
                    <th style={{ minWidth: "96px" }}>Next Date</th>
                    <th style={{ minWidth: "155px" }}>Next Step</th>
                    <th style={{ minWidth: "105px" }}>Owner</th>
                    <th style={{ minWidth: "155px" }}>Notes</th>
                    <th
                      className="right"
                      style={{ minWidth: "82px", background: "#E5ECF9" }}
                      title="Formula-driven from Added date (read-only)"
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <Lock size={10} /> Age (days)
                      </span>
                    </th>
                    <th
                      style={{ minWidth: "128px", background: "#E5ECF9" }}
                      title="Formula-driven from Stage, Next Date, Next Step & Last Contact (read-only)"
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <Lock size={10} /> Alert
                      </span>
                    </th>
                    <th className="right" style={{ minWidth: "108px" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLeads.map(({ lead, ageDays, alert }) => {
                    const alertStyle = alertToneColor(alert.tone);
                    const valNum = Number(lead.value || 0);
                    return (
                      <tr key={lead.id}>
                        <td className="mono" style={{ fontSize: "11px", color: "var(--muted)" }}>
                          {lead.leadCode || "—"}
                        </td>
                        <td className="mono nowrap" style={{ fontSize: "11px" }}>
                          {lead.addedDate || (
                            <span style={{ color: "#D97706", fontWeight: 600 }} title="Not counted on Dashboard until Added date is entered">
                              Not set
                            </span>
                          )}
                        </td>
                        <td>
                          <strong style={{ color: "var(--text)", fontWeight: 700 }}>
                            {lead.contact || "—"}
                          </strong>
                        </td>
                        <td>
                          <span style={{ fontWeight: lead.company ? 600 : 400, color: lead.company ? "var(--navy)" : "var(--muted)" }}>
                            {lead.company || "—"}
                          </span>
                        </td>
                        <td style={{ fontSize: "11px" }}>{lead.email || "—"}</td>
                        <td className="mono nowrap" style={{ fontSize: "11px" }}>{lead.phone || "—"}</td>
                        <td style={{ fontSize: "11.5px" }}>{lead.source}</td>
                        <td style={{ fontSize: "11.5px" }}>{lead.needOffer || "—"}</td>
                        <td className="right mono" style={{ fontWeight: 700 }}>
                          {valNum > 0
                            ? valNum.toLocaleString("en-US", {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 2,
                              })
                            : "0"}
                        </td>
                        <td className="mono" style={{ fontWeight: 700, color: "var(--navy)" }}>
                          {String(lead.ccy || "IDR").toUpperCase()}
                        </td>
                        <td>
                          <select
                            aria-label={`Stage for ${lead.contact || lead.company || lead.id}`}
                            disabled={inlineBusyId === lead.id}
                            value={lead.stage}
                            onChange={(e) =>
                              void handleInlineFieldUpdate(lead, { stage: e.target.value as LeadStage })
                            }
                            className="filter-search-select compact"
                            style={{
                              width: "100%",
                              minHeight: "30px",
                              fontSize: "11px",
                              fontWeight: 700,
                              color: stageAccentColor(lead.stage),
                            }}
                          >
                            {LEAD_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            aria-label={`Priority for ${lead.contact || lead.company || lead.id}`}
                            disabled={inlineBusyId === lead.id}
                            value={lead.priority}
                            onChange={(e) =>
                              void handleInlineFieldUpdate(lead, { priority: e.target.value as LeadPriority })
                            }
                            className="filter-search-select compact"
                            style={{
                              width: "100%",
                              minHeight: "30px",
                              fontSize: "11px",
                              fontWeight: 700,
                              color: priorityAccentColor(lead.priority),
                            }}
                          >
                            {LEAD_PRIORITIES.map((pr) => (
                              <option key={pr} value={pr}>
                                {pr}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="mono nowrap" style={{ fontSize: "11px" }}>
                          {lead.lastContact || "—"}
                        </td>
                        <td className="mono nowrap" style={{ fontSize: "11px", fontWeight: lead.nextDate ? 600 : 400 }}>
                          {lead.nextDate || "—"}
                        </td>
                        <td style={{ fontSize: "11.5px" }}>{lead.nextStep || "—"}</td>
                        <td style={{ fontSize: "11.5px", fontWeight: 600 }}>{lead.owner || "—"}</td>
                        <td style={{ fontSize: "11px", color: "var(--muted)" }}>{lead.notes || "—"}</td>
                        <td
                          className="right mono"
                          style={{ background: "#F8FAFF", fontWeight: 700, color: "var(--navy)" }}
                          title={ageDays === null ? "Requires Added date" : `${ageDays} calendar days since Added date (${lead.addedDate})`}
                        >
                          {ageDays === null ? "—" : ageDays}
                        </td>
                        <td
                          style={{ background: "#F8FAFF" }}
                          title={alert.detail}
                        >
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              fontSize: "11px",
                              fontWeight: 700,
                              color: alertStyle.text,
                            }}
                          >
                            <span
                              style={{
                                width: "7px",
                                height: "7px",
                                borderRadius: "50%",
                                background: alertStyle.dot,
                                flexShrink: 0,
                              }}
                            />
                            <span>{alert.label}</span>
                          </span>
                        </td>
                        <td className="right">
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Edit lead ${lead.contact || lead.company || lead.id}`}
                              title="Edit lead"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setModalForm(leadToFormState(lead));
                              }}
                            >
                              <Settings2 size={15} />
                            </button>
                            {!lead.convertedPartyId ? (
                              <button
                                type="button"
                                className="icon-btn"
                                disabled={convertingId === lead.id}
                                aria-label={`Convert ${lead.contact || lead.company || lead.id} to CRM Client`}
                                title="Convert lead to CRM Client"
                                onClick={() => void handleConvertToParty(lead)}
                              >
                                <UserPlus size={15} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="icon-btn"
                                title="Converted to CRM Client — open CRM"
                                aria-label="Open CRM Partners"
                                onClick={() => onNavigate?.("/crm")}
                                style={{ color: "#047857" }}
                              >
                                <CheckCircle2 size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Adaptive Card View (touch targets >= 44px, zero horizontal table fighting) */}
            <div className="block md:hidden" style={{ padding: "12px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {filteredLeads.map(({ lead, ageDays, alert }) => {
                  const alertStyle = alertToneColor(alert.tone);
                  return (
                    <article
                      key={lead.id}
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: "10px",
                        padding: "14px",
                        background: "#FFFFFF",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "11px", color: "var(--muted)", fontFamily: "monospace", fontVariantNumeric: "tabular-nums" }}>
                            {lead.leadCode ? `${lead.leadCode} · ` : ""}Added: {lead.addedDate || "Not set"} · Age: {ageDays === null ? "—" : `${ageDays}d`}
                          </div>
                          <strong style={{ display: "block", fontSize: "14px", color: "var(--navy)", marginTop: "2px" }}>
                            {lead.contact || lead.company || "Unnamed Lead"}
                          </strong>
                          {lead.contact && lead.company && (
                            <div style={{ fontSize: "12px", color: "var(--text)", fontWeight: 600 }}>
                              {lead.company}
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            fontSize: "11px",
                            fontWeight: 700,
                            color: alertStyle.text,
                            background: alertStyle.bg,
                            border: `1px solid ${alertStyle.border}`,
                            borderRadius: "6px",
                            padding: "4px 8px",
                            flexShrink: 0,
                          }}
                        >
                          <Lock size={10} />
                          {alert.label}
                        </span>
                      </div>

                      {lead.needOffer && (
                        <div style={{ fontSize: "12px", color: "var(--text)", background: "var(--cream)", padding: "8px 10px", borderRadius: "6px" }}>
                          <strong style={{ fontSize: "10.5px", color: "var(--muted)", display: "block", textTransform: "uppercase" }}>
                            Need / Offer ({lead.source})
                          </strong>
                          {lead.needOffer}
                        </div>
                      )}

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontSize: "11.5px" }}>
                        <div>
                          <span style={{ color: "var(--muted)", display: "block", fontSize: "10.5px" }}>Estimate (No FX)</span>
                          <strong className="mono" style={{ color: "var(--navy)" }}>
                            {formatLeadValue(lead.value, lead.ccy)}
                          </strong>
                        </div>
                        <div>
                          <span style={{ color: "var(--muted)", display: "block", fontSize: "10.5px" }}>Owner</span>
                          <strong>{lead.owner || "—"}</strong>
                        </div>
                        <div>
                          <span style={{ color: "var(--muted)", display: "block", fontSize: "10.5px" }}>Last Contact</span>
                          <span className="mono">{lead.lastContact || "—"}</span>
                        </div>
                        <div>
                          <span style={{ color: "var(--muted)", display: "block", fontSize: "10.5px" }}>Next Date</span>
                          <strong className="mono">{lead.nextDate || "—"}</strong>
                        </div>
                      </div>

                      {lead.nextStep && (
                        <div style={{ fontSize: "11.5px", color: "var(--text)", borderTop: "1px solid var(--line)", paddingTop: "8px" }}>
                          <strong style={{ color: "var(--royal)" }}>Next Step:</strong> {lead.nextStep}
                        </div>
                      )}

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <select
                          aria-label={`Stage for ${lead.contact || lead.company || lead.id}`}
                          disabled={inlineBusyId === lead.id}
                          value={lead.stage}
                          onChange={(e) =>
                            void handleInlineFieldUpdate(lead, { stage: e.target.value as LeadStage })
                          }
                          className="filter-search-select"
                          style={{ minHeight: "44px", fontWeight: 700, color: stageAccentColor(lead.stage) }}
                        >
                          {LEAD_STAGES.map((st) => (
                            <option key={st} value={st}>
                              Stage: {st}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Priority for ${lead.contact || lead.company || lead.id}`}
                          disabled={inlineBusyId === lead.id}
                          value={lead.priority}
                          onChange={(e) =>
                            void handleInlineFieldUpdate(lead, { priority: e.target.value as LeadPriority })
                          }
                          className="filter-search-select"
                          style={{ minHeight: "44px", fontWeight: 700, color: priorityAccentColor(lead.priority) }}
                        >
                          {LEAD_PRIORITIES.map((pr) => (
                            <option key={pr} value={pr}>
                              Priority: {pr}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", paddingTop: "2px" }}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ flex: 1, minHeight: "44px" }}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setModalForm(leadToFormState(lead));
                          }}
                        >
                          <Settings2 size={15} /> Edit Lead
                        </button>
                        {!lead.convertedPartyId ? (
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={convertingId === lead.id}
                            style={{ minHeight: "44px" }}
                            onClick={() => void handleConvertToParty(lead)}
                          >
                            <UserPlus size={15} /> To CRM
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ minHeight: "44px", color: "#047857" }}
                            onClick={() => onNavigate?.("/crm")}
                          >
                            <CheckCircle2 size={15} /> In CRM
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </section>

      {/* Add / Edit Lead Modal */}
      {modalForm && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lead-modal-title"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !saving && !deletingId) {
              setModalForm(null);
              setConfirmDeleteId(null);
            }
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) {
              setModalForm(null);
              setConfirmDeleteId(null);
            }
          }}
        >
          <div className="modal modal-wide">
            <div className="modal-heading">
              <div>
                <h2 id="lead-modal-title">
                  {modalForm.id ? "Edit Business Lead" : "Add Business Lead"}
                </h2>
                <p>
                  Record identity, pipeline estimate, and manual next action. Calculated fields update automatically.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close lead modal"
                onClick={() => {
                  setModalForm(null);
                  setConfirmDeleteId(null);
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <form className="payment-form" onSubmit={handleSaveModal}>
                {/* Section 1: Identity & Contact */}
                <div style={{ marginBottom: "14px" }}>
                  <div style={{ fontSize: "11px", fontWeight: 800, color: "var(--navy)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: "10px" }}>
                    1. Lead Identity (Keep Personal Details Minimal)
                  </div>
                  <div className="form-grid triple">
                    <label>
                      <span>ID (Optional Reference)</span>
                      <input
                        value={modalForm.leadCode}
                        maxLength={40}
                        onChange={(e) => setModalForm({ ...modalForm, leadCode: e.target.value })}
                        placeholder="e.g. LD-2026-01 (not required)"
                      />
                    </label>
                    <label>
                      <span>Added (Counted on Dashboard)</span>
                      <input
                        type="date"
                        value={modalForm.addedDate}
                        onChange={(e) => setModalForm({ ...modalForm, addedDate: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>Source</span>
                      <select
                        value={modalForm.source}
                        onChange={(e) =>
                          setModalForm({ ...modalForm, source: e.target.value as LeadSource })
                        }
                      >
                        {LEAD_SOURCES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="form-grid" style={{ marginTop: "10px" }}>
                    <label>
                      <span>Contact Name *</span>
                      <input
                        value={modalForm.contact}
                        maxLength={140}
                        onChange={(e) => setModalForm({ ...modalForm, contact: e.target.value })}
                        placeholder="Use Contact, Company, or both"
                      />
                    </label>
                    <label>
                      <span>Company *</span>
                      <input
                        value={modalForm.company}
                        maxLength={180}
                        onChange={(e) => setModalForm({ ...modalForm, company: e.target.value })}
                        placeholder="Organization or travel agency"
                      />
                    </label>
                    <label>
                      <span>Email</span>
                      <input
                        type="email"
                        value={modalForm.email}
                        maxLength={180}
                        onChange={(e) => setModalForm({ ...modalForm, email: e.target.value })}
                        placeholder="Minimum contact email"
                      />
                    </label>
                    <label>
                      <span>Phone</span>
                      <input
                        value={modalForm.phone}
                        maxLength={40}
                        onChange={(e) => setModalForm({ ...modalForm, phone: e.target.value })}
                        placeholder="+62 / +966 ..."
                      />
                    </label>
                  </div>
                </div>

                {/* Section 2: Need / Offer & Non-Converted Estimate */}
                <div style={{ marginTop: "26px", paddingTop: "18px", borderTop: "1px solid var(--line)" }}>
                  <div style={{ fontSize: "11px", fontWeight: 800, color: "var(--navy)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: "10px" }}>
                    2. Context &amp; Pipeline Estimate (Single Currency, No Conversion)
                  </div>
                  <div className="form-grid triple">
                    <label style={{ gridColumn: "span 1" }}>
                      <span>CCY (Currency Code)</span>
                      <select
                        value={modalForm.ccy}
                        onChange={(e) => setModalForm({ ...modalForm, ccy: e.target.value })}
                      >
                        {availableCurrencies.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Value (Estimated Amount)</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={modalForm.value}
                        onChange={(e) => setModalForm({ ...modalForm, value: e.target.value })}
                        placeholder="0"
                      />
                    </label>
                    <label>
                      <span>Stage</span>
                      <select
                        value={modalForm.stage}
                        onChange={(e) =>
                          setModalForm({ ...modalForm, stage: e.target.value as LeadStage })
                        }
                      >
                        {LEAD_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="form-grid" style={{ marginTop: "10px" }}>
                    <label>
                      <span>Need / Offer</span>
                      <input
                        value={modalForm.needOffer}
                        maxLength={280}
                        onChange={(e) => setModalForm({ ...modalForm, needOffer: e.target.value })}
                        placeholder="Short inquiry summary or proposed offer"
                      />
                    </label>
                    <label>
                      <span>Priority</span>
                      <select
                        value={modalForm.priority}
                        onChange={(e) =>
                          setModalForm({ ...modalForm, priority: e.target.value as LeadPriority })
                        }
                      >
                        {LEAD_PRIORITIES.map((pr) => (
                          <option key={pr} value={pr}>
                            {pr}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* Section 3: Manual Follow-Up Plan & Ownership */}
                <div style={{ marginTop: "26px", paddingTop: "18px", borderTop: "1px solid var(--line)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "10px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 800, color: "var(--navy)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                      3. Manual Follow-Up &amp; Ownership
                    </span>
                    <small style={{ fontSize: "11px", color: "var(--muted)" }}>
                      Supports manual follow-up review only — never auto-sends messages
                    </small>
                  </div>

                  <div className="form-grid triple">
                    <label>
                      <span>Last Contact</span>
                      <input
                        type="date"
                        value={modalForm.lastContact}
                        onChange={(e) => setModalForm({ ...modalForm, lastContact: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>Next Date</span>
                      <input
                        type="date"
                        value={modalForm.nextDate}
                        onChange={(e) => setModalForm({ ...modalForm, nextDate: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>Owner</span>
                      <input
                        value={modalForm.owner}
                        maxLength={120}
                        onChange={(e) => setModalForm({ ...modalForm, owner: e.target.value })}
                        placeholder="Person responsible for next action"
                      />
                    </label>
                  </div>

                  <div className="form-grid" style={{ marginTop: "10px" }}>
                    <label>
                      <span>Next Step</span>
                      <input
                        value={modalForm.nextStep}
                        maxLength={240}
                        onChange={(e) => setModalForm({ ...modalForm, nextStep: e.target.value })}
                        placeholder="Intended action for next follow-up"
                      />
                    </label>
                    <label>
                      <span>Notes (Factual &amp; Relevant)</span>
                      <input
                        value={modalForm.notes}
                        maxLength={2000}
                        onChange={(e) => setModalForm({ ...modalForm, notes: e.target.value })}
                        placeholder="Concise operational note worth retaining"
                      />
                    </label>
                  </div>
                </div>

                {/* Section 4: Read-Only Formula Fields Preview */}
                <div
                  style={{
                    marginTop: "26px",
                    padding: "12px 14px",
                    background: "#F8FAFF",
                    border: "1px solid #C7D9FA",
                    borderRadius: "10px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", fontWeight: 800, color: "var(--navy)", marginBottom: "8px" }}>
                    <Lock size={13} />
                    <span>4. Calculated Fields (Formula-Driven — Read-Only)</span>
                  </div>
                  <div className="form-grid">
                    <div>
                      <span style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "var(--muted)" }}>
                        Age (days) — computed from Added date
                      </span>
                      <div
                        className="mono"
                        style={{
                          marginTop: "4px",
                          padding: "8px 10px",
                          background: "#FFFFFF",
                          border: "1px solid var(--line)",
                          borderRadius: "6px",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          color: "var(--navy)",
                        }}
                      >
                        {modalPreviewAge === null
                          ? "— (Enter an Added date to calculate & count on Dashboard)"
                          : `${modalPreviewAge} day${modalPreviewAge === 1 ? "" : "s"}`}
                      </div>
                    </div>
                    <div>
                      <span style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "var(--muted)" }}>
                        Alert — computed from Stage, Next Date, Next Step &amp; Last Contact
                      </span>
                      <div
                        style={{
                          marginTop: "4px",
                          padding: "8px 10px",
                          background: "#FFFFFF",
                          border: "1px solid var(--line)",
                          borderRadius: "6px",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          color: modalPreviewAlert ? alertToneColor(modalPreviewAlert.tone).text : "var(--text)",
                        }}
                      >
                        {modalPreviewAlert?.label || "—"}
                        {modalPreviewAlert?.detail ? (
                          <small style={{ display: "block", fontWeight: 500, color: "var(--muted)", marginTop: "2px", fontSize: "11px" }}>
                            {modalPreviewAlert.detail}
                          </small>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Modal Footer Actions */}
                <div
                  className="form-submit"
                  style={{
                    marginTop: "26px",
                    paddingTop: "16px",
                    borderTop: "1px solid var(--line)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    {modalForm.id ? (
                      confirmDeleteId === modalForm.id ? (
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontSize: "11.5px", fontWeight: 700, color: "#B91C1C" }}>
                            Delete this lead?
                          </span>
                          <button
                            type="button"
                            data-enter-approve={confirmDeleteId === modalForm.id ? "true" : undefined}
                            className="btn"
                            disabled={deletingId === modalForm.id}
                            style={{ background: "#DC2626", borderColor: "#DC2626", color: "#FFFFFF", minHeight: "34px", padding: "0 12px" }}
                            onClick={() => void handleDeleteLead(modalForm.id!)}
                          >
                            {deletingId === modalForm.id ? "Deleting..." : "Confirm Delete"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ minHeight: "34px", padding: "0 10px" }}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ color: "#B91C1C", borderColor: "#FECACA" }}
                          onClick={() => setConfirmDeleteId(modalForm.id)}
                        >
                          <Trash2 size={14} /> Delete Lead
                        </button>
                      )
                    ) : (
                      <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                        Records with an Added date appear in Dashboard counts.
                      </span>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginLeft: "auto" }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={saving}
                      onClick={() => {
                        setModalForm(null);
                        setConfirmDeleteId(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      data-enter-approve={confirmDeleteId === modalForm.id ? undefined : "true"}
                      className="btn btn-primary"
                      disabled={saving}
                    >
                      {saving ? "Saving..." : modalForm.id ? "Save Changes" : "Save Lead"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
