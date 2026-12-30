"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Download,
  History,
  KeyRound,
  Lock,
  Monitor,
  RefreshCw,
  Save,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wallet,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import { updateLiveOpsPrefs } from "@/lib/live-clock-settings";
import type {
  AccessMatrix,
  DisplaySettings,
  ExtendedAdminSettings,
  FeatureEntitlements,
  FeatureKey,
  FinanceSettings,
  NotificationSettings,
  RoleModulePermission,
  SecuritySettings,
  SettingsSectionKey,
  SubscriptionTier,
  SystemSettings,
  TransactionSettings,
} from "@/lib/admin-settings";

type Mode = "policies" | "access" | "entitlements";

interface ManagedUser {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  role: "admin" | "finance" | "staff" | "viewer";
  active: boolean;
  isProtectedOwner: boolean;
  createdAt: string | null;
}

interface ConfigAuditRow {
  id: number;
  entityType: string;
  action: string;
  actorEmail: string | null;
  reason: string | null;
  afterJson: string | null;
  createdAt: string;
}

interface FeatureCatalogItem {
  key: FeatureKey;
  label: string;
  description: string;
  category: string;
}

interface BackupVerifyResult {
  backupVersion: number;
  timestamp: string;
  tableCount: number;
  checksumSha256: string;
  ok: boolean;
  missingTables: string[];
  checksumValid: boolean | null;
  unbalancedPostedJournals: number[];
  tableCounts: Record<string, number>;
}

const KEY_BACKUP_TABLES: Array<{ key: string; label: string }> = [
  { key: "bookings", label: "Bookings" },
  { key: "payments", label: "Payments" },
  { key: "journalEntries", label: "Journal Entries" },
  { key: "journalLines", label: "Journal Lines" },
  { key: "parties", label: "Parties" },
  { key: "accounts", label: "COA Accounts" },
  { key: "umrahGroups", label: "Umrah Groups" },
  { key: "visaApplications", label: "Visa Applications" },
];

const PERM_LABELS: Array<{ key: keyof RoleModulePermission; label: string }> = [
  { key: "dashboard", label: "Dashboard" },
  { key: "crmRead", label: "CRM Read" },
  { key: "crmWrite", label: "CRM Write" },
  { key: "operationsRead", label: "Ops Read" },
  { key: "operationsWrite", label: "Ops Write" },
  { key: "financeRead", label: "Finance Read" },
  { key: "financeWrite", label: "Finance Write" },
  { key: "approvalsDecide", label: "Approve Queue" },
  { key: "reportsExport", label: "Export Reports" },
  { key: "settingsManage", label: "Manage Settings" },
  { key: "usersManage", label: "Manage Users" },
];

const ROLES: Array<"admin" | "finance" | "staff" | "viewer"> = ["admin", "finance", "staff", "viewer"];

export function SettingsAdminHub({
  mode,
  userRole,
  onToast,
}: {
  mode: Mode;
  userRole: string;
  onToast: (msg: string) => void;
}) {
  const isAdmin = userRole === "admin";
  const canEditStandard = userRole === "admin" || userRole === "finance";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [bundle, setBundle] = useState<ExtendedAdminSettings | null>(null);
  const [catalog, setCatalog] = useState<FeatureCatalogItem[]>([]);
  const [usersList, setUsersList] = useState<ManagedUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<ConfigAuditRow[]>([]);
  const [activePolicy, setActivePolicy] = useState<SettingsSectionKey>("finance");
  const [saving, setSaving] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState("");

  // Editable local states
  const [finance, setFinance] = useState<FinanceSettings | null>(null);
  const [tx, setTx] = useState<TransactionSettings | null>(null);
  const [display, setDisplay] = useState<DisplaySettings | null>(null);
  const [notif, setNotif] = useState<NotificationSettings | null>(null);
  const [security, setSecurity] = useState<SecuritySettings | null>(null);
  const [system, setSystem] = useState<SystemSettings | null>(null);
  const [matrix, setMatrix] = useState<AccessMatrix | null>(null);
  const [entitlements, setEntitlements] = useState<FeatureEntitlements | null>(null);
  const [verifyingBackup, setVerifyingBackup] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [backupResult, setBackupResult] = useState<BackupVerifyResult | null>(null);
  const [backupError, setBackupError] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch("/api/admin-settings", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load system settings.");
      const s = data.settings as ExtendedAdminSettings;
      setBundle(s);
      setCatalog((data.featureCatalog || []) as FeatureCatalogItem[]);
      setFinance(s.finance);
      setTx(s.transactions);
      setDisplay(s.display);
      setNotif(s.notifications);
      setSecurity(s.security);
      setSystem(s.system);
      setMatrix(s.accessMatrix);
      setEntitlements(s.entitlements);

      if (isAdmin) {
        const [uRes, aRes] = await Promise.all([
          apiFetch("/api/admin-settings/users", { cache: "no-store" }),
          apiFetch("/api/admin-settings/audit-log", { cache: "no-store" }),
        ]);
        if (uRes.ok) {
          const uJson = await uRes.json();
          setUsersList(uJson.users || []);
        }
        if (aRes.ok) {
          const aJson = await aRes.json();
          setAuditLogs(aJson.logs || []);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load administration settings.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const saveSection = async (section: SettingsSectionKey, payload: unknown) => {
    setSaving(section);
    setError("");
    try {
      const res = await apiFetch(`/api/admin-settings/${section}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Could not save ${section} settings.`);
      const s = data.settings as ExtendedAdminSettings;
      setBundle(s);
      setFinance(s.finance);
      setTx(s.transactions);
      setDisplay(s.display);
      setNotif(s.notifications);
      setSecurity(s.security);
      setSystem(s.system);
      if (section === "display" && s.display?.timezone) {
        updateLiveOpsPrefs({ primaryZone: s.display.timezone });
      }
      onToast(`${section[0].toUpperCase() + section.slice(1)} settings saved and logged.`);
      if (isAdmin) {
        const aRes = await apiFetch("/api/admin-settings/audit-log", { cache: "no-store" });
        if (aRes.ok) setAuditLogs((await aRes.json()).logs || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(null);
    }
  };

  const runBackupVerify = async () => {
    if (!isAdmin) return;
    setVerifyingBackup(true);
    setBackupError("");
    try {
      const res = await apiFetch("/api/settings/backup/verify", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to verify backup integrity.");
      const result = data as BackupVerifyResult;
      setBackupResult(result);
      onToast(
        result.ok
          ? `Backup verified: ${result.tableCount} tables, GL balanced.`
          : "Backup verification completed with issues requiring review."
      );
      const aRes = await apiFetch("/api/admin-settings/audit-log", { cache: "no-store" });
      if (aRes.ok) setAuditLogs((await aRes.json()).logs || []);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Backup verification failed.");
    } finally {
      setVerifyingBackup(false);
    }
  };

  const downloadBackupJson = async () => {
    if (!isAdmin) return;
    setDownloadingBackup(true);
    setBackupError("");
    try {
      const res = await apiFetch("/api/settings/backup", { cache: "no-store" });
      if (!res.ok) {
        let msg = "Unable to generate backup download.";
        try {
          const data = await res.json();
          if (data?.error) msg = String(data.error);
        } catch {
          // ignore json parse error
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const dateStr = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tamima-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`Backup snapshot tamima-backup-${dateStr}.json downloaded.`);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Backup download failed.");
    } finally {
      setDownloadingBackup(false);
    }
  };

  const backupAuditEntries = useMemo(
    () => auditLogs.filter((l) => l.action.toUpperCase().includes("BACKUP")).slice(0, 5),
    [auditLogs]
  );

  const saveMatrix = async () => {
    if (!matrix) return;
    setSaving("matrix");
    setError("");
    try {
      const res = await apiFetch("/api/admin-settings/access-matrix", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessMatrix: matrix }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update access matrix.");
      setMatrix(data.accessMatrix);
      onToast("Role access matrix saved.");
      const aRes = await apiFetch("/api/admin-settings/audit-log", { cache: "no-store" });
      if (aRes.ok) setAuditLogs((await aRes.json()).logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Access matrix update failed.");
    } finally {
      setSaving(null);
    }
  };

  const saveEntitlements = async () => {
    if (!entitlements) return;
    setSaving("entitlements");
    setError("");
    try {
      const res = await apiFetch("/api/admin-settings/entitlements", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entitlements),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update entitlements.");
      setEntitlements(data.entitlements);
      onToast("Feature entitlements saved. Existing business records remain intact.");
      const aRes = await apiFetch("/api/admin-settings/audit-log", { cache: "no-store" });
      if (aRes.ok) setAuditLogs((await aRes.json()).logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Entitlements update failed.");
    } finally {
      setSaving(null);
    }
  };

  const updateUser = async (id: number, patch: Partial<Pick<ManagedUser, "role" | "active" | "displayName">>) => {
    setSaving(`user-${id}`);
    setError("");
    try {
      const res = await apiFetch(`/api/admin-settings/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update user.");
      setUsersList((prev) => prev.map((u) => (u.id === id ? data.user : u)));
      onToast(`Access updated for ${data.user.email}.`);
      const aRes = await apiFetch("/api/admin-settings/audit-log", { cache: "no-store" });
      if (aRes.ok) setAuditLogs((await aRes.json()).logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "User update failed.");
    } finally {
      setSaving(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return usersList;
    return usersList.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        (u.displayName || "").toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [usersList, userSearch]);

  if (loading || !bundle) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading configuration...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ---------------- MODE 1: SYSTEM & POLICIES ---------------- */}
      {mode === "policies" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(
                [
                  { id: "finance", label: "Finance", icon: Wallet },
                  { id: "transactions", label: "Transactions", icon: SlidersHorizontal },
                  { id: "display", label: "Display", icon: Monitor },
                  { id: "notifications", label: "Notifications", icon: Bell },
                  { id: "security", label: "Security", icon: Shield },
                  { id: "system", label: "System", icon: Server },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActivePolicy(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activePolicy === id
                      ? "bg-[#0A1628] text-white shadow-sm"
                      : "text-slate-600 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                  {(id === "security" || id === "system") && !isAdmin && <Lock size={11} className="opacity-70" />}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw size={13} />
              <span>Reload</span>
            </button>
          </div>

          {activePolicy === "finance" && finance && (
            <SectionCard
              title="Finance Settings"
              subtitle="Base currency (IDR), enabled currencies, fiscal year, payment terms, and GL guardrails."
              saving={saving === "finance"}
              canEdit={canEditStandard}
              onSave={() => void saveSection("finance", finance)}
            >
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Base Currency (Locked)">
                  <input value="IDR" disabled className={inputCls} />
                </Field>
                <Field label="Fiscal Year Start Month">
                  <select
                    disabled={!canEditStandard}
                    value={finance.fiscalYearStartMonth}
                    onChange={(e) => setFinance({ ...finance, fiscalYearStartMonth: Number(e.target.value) })}
                    className={inputCls}
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>Month {m}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Default Bank Name">
                  <input
                    disabled={!canEditStandard}
                    value={finance.defaultBankName}
                    onChange={(e) => setFinance({ ...finance, defaultBankName: e.target.value })}
                    className={inputCls}
                  />
                </Field>
                <Field label="Default Tax / VAT (%)">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    disabled={!canEditStandard}
                    value={finance.defaultTaxRatePct}
                    onChange={(e) => setFinance({ ...finance, defaultTaxRatePct: Number(e.target.value) })}
                    className={inputCls}
                  />
                </Field>
                <Field label="Client Payment Terms (Days)">
                  <input
                    type="number"
                    min={0}
                    max={365}
                    disabled={!canEditStandard}
                    value={finance.defaultClientPaymentTermsDays}
                    onChange={(e) => setFinance({ ...finance, defaultClientPaymentTermsDays: Number(e.target.value) })}
                    className={inputCls}
                  />
                </Field>
                <Field label="Vendor Payment Terms (Days)">
                  <input
                    type="number"
                    min={0}
                    max={365}
                    disabled={!canEditStandard}
                    value={finance.defaultVendorPaymentTermsDays}
                    onChange={(e) => setFinance({ ...finance, defaultVendorPaymentTermsDays: Number(e.target.value) })}
                    className={inputCls}
                  />
                </Field>
                <Field label="FX Variance Warning (%)">
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step="0.5"
                    disabled={!canEditStandard}
                    value={finance.fxVarianceWarningPct}
                    onChange={(e) => setFinance({ ...finance, fxVarianceWarningPct: Number(e.target.value) })}
                    className={inputCls}
                  />
                </Field>
                <Field label="Auto-Approval Threshold (IDR)">
                  <input
                    type="number"
                    min={0}
                    step="500000"
                    disabled={!canEditStandard}
                    value={finance.autoRequireApprovalAboveIdr}
                    onChange={(e) => setFinance({ ...finance, autoRequireApprovalAboveIdr: Number(e.target.value) })}
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="mt-4 flex flex-wrap gap-6 border-t border-slate-100 pt-4">
                <ToggleRow
                  label="Enforce Double-Entry GL Balance Lock"
                  checked={finance.enforceDoubleEntryLock}
                  disabled={!canEditStandard}
                  onChange={(v) => setFinance({ ...finance, enforceDoubleEntryLock: v })}
                />
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-semibold text-slate-700">Enabled Currencies:</span>
                  {(["IDR", "SAR", "USD"] as const).map((ccy) => {
                    const active = finance.enabledCurrencies.includes(ccy);
                    return (
                      <label key={ccy} className="inline-flex items-center gap-1.5 text-slate-700">
                        <input
                          type="checkbox"
                          checked={active}
                          disabled={ccy === "IDR" || !canEditStandard}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? Array.from(new Set([...finance.enabledCurrencies, ccy]))
                              : finance.enabledCurrencies.filter((x) => x !== ccy);
                            setFinance({ ...finance, enabledCurrencies: next });
                          }}
                        />
                        <span>{ccy}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </SectionCard>
          )}

          {activePolicy === "transactions" && tx && (
            <SectionCard
              title="Transaction Settings"
              subtitle="Document numbering prefixes, partial payment rules, duplicate prevention, and approval triggers."
              saving={saving === "transactions"}
              canEdit={canEditStandard}
              onSave={() => void saveSection("transactions", tx)}
            >
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Booking Prefix">
                  <input disabled={!canEditStandard} value={tx.bookingPrefix} onChange={(e) => setTx({ ...tx, bookingPrefix: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Invoice Prefix">
                  <input disabled={!canEditStandard} value={tx.invoicePrefix} onChange={(e) => setTx({ ...tx, invoicePrefix: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Receipt Prefix">
                  <input disabled={!canEditStandard} value={tx.receiptPrefix} onChange={(e) => setTx({ ...tx, receiptPrefix: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Voucher Prefix">
                  <input disabled={!canEditStandard} value={tx.voucherPrefix} onChange={(e) => setTx({ ...tx, voucherPrefix: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Journal Prefix">
                  <input disabled={!canEditStandard} value={tx.journalPrefix} onChange={(e) => setTx({ ...tx, journalPrefix: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Default Vendor Fee Bearer">
                  <select
                    disabled={!canEditStandard}
                    value={tx.defaultVendorFeeBearer}
                    onChange={(e) => setTx({ ...tx, defaultVendorFeeBearer: e.target.value as TransactionSettings["defaultVendorFeeBearer"] })}
                    className={inputCls}
                  >
                    <option value="COMPANY">Company (Absorbed)</option>
                    <option value="VENDOR">Vendor</option>
                    <option value="CLIENT_AUTHORIZED">Client (Explicitly Authorized Only)</option>
                  </select>
                </Field>
              </div>
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
                <ToggleRow label="Allow Partial Payments" checked={tx.allowPartialPayments} disabled={!canEditStandard} onChange={(v) => setTx({ ...tx, allowPartialPayments: v })} />
                <ToggleRow label="Require Original Reference on Refunds" checked={tx.requireRefundOriginalRef} disabled={!canEditStandard} onChange={(v) => setTx({ ...tx, requireRefundOriginalRef: v })} />
                <ToggleRow label="Prevent Duplicate Payment Allocation" checked={tx.preventDuplicatePaymentAllocation} disabled={!canEditStandard} onChange={(v) => setTx({ ...tx, preventDuplicatePaymentAllocation: v })} />
                <ToggleRow label="Require Approval for Refunds" checked={tx.requireApprovalForRefunds} disabled={!canEditStandard} onChange={(v) => setTx({ ...tx, requireApprovalForRefunds: v })} />
                <ToggleRow label="Require Approval for Vendor Settlements" checked={tx.requireApprovalForVendorSettlements} disabled={!canEditStandard} onChange={(v) => setTx({ ...tx, requireApprovalForVendorSettlements: v })} />
                <ToggleRow label="Require Approval for Manual Journals" checked={tx.requireApprovalForManualJournals} disabled={!canEditStandard} onChange={(v) => setTx({ ...tx, requireApprovalForManualJournals: v })} />
              </div>
            </SectionCard>
          )}

          {activePolicy === "display" && display && (
            <SectionCard
              title="Display Settings"
              subtitle="Workspace language, date & number format, timezone, and default ERP dashboard mode."
              saving={saving === "display"}
              canEdit={canEditStandard}
              onSave={() => void saveSection("display", display)}
            >
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Language">
                  <select disabled={!canEditStandard} value={display.language} onChange={(e) => setDisplay({ ...display, language: e.target.value as DisplaySettings["language"] })} className={inputCls}>
                    <option value="id">Bahasa Indonesia</option>
                    <option value="en">English</option>
                  </select>
                </Field>
                <Field label="Date Format">
                  <select disabled={!canEditStandard} value={display.dateFormat} onChange={(e) => setDisplay({ ...display, dateFormat: e.target.value as DisplaySettings["dateFormat"] })} className={inputCls}>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    <option value="DD MMM YYYY">DD MMM YYYY</option>
                  </select>
                </Field>
                <Field label="Number Locale">
                  <select disabled={!canEditStandard} value={display.numberLocale} onChange={(e) => setDisplay({ ...display, numberLocale: e.target.value as DisplaySettings["numberLocale"] })} className={inputCls}>
                    <option value="id-ID">12.500.000 (id-ID)</option>
                    <option value="en-US">12,500,000 (en-US)</option>
                  </select>
                </Field>
                <Field label="Timezone">
                  <select disabled={!canEditStandard} value={display.timezone} onChange={(e) => setDisplay({ ...display, timezone: e.target.value as DisplaySettings["timezone"] })} className={inputCls}>
                    <option value="Asia/Jakarta">WIB — Asia/Jakarta</option>
                    <option value="Asia/Makassar">WITA — Asia/Makassar</option>
                    <option value="Asia/Jayapura">WIT — Asia/Jayapura</option>
                    <option value="Asia/Riyadh">AST — Asia/Riyadh</option>
                    <option value="UTC">UTC</option>
                  </select>
                </Field>
                <Field label="Default Dashboard Mode">
                  <select disabled={!canEditStandard} value={display.defaultDashboardMode} onChange={(e) => setDisplay({ ...display, defaultDashboardMode: e.target.value as DisplaySettings["defaultDashboardMode"] })} className={inputCls}>
                    <option value="analytics">Analytics</option>
                    <option value="classic">Classic</option>
                  </select>
                </Field>
              </div>
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-3">
                <ToggleRow label="Compact Table Rows" checked={display.compactTables} disabled={!canEditStandard} onChange={(v) => setDisplay({ ...display, compactTables: v })} />
                <ToggleRow label="Collapse Sidebar by Default" checked={display.sidebarCollapsedByDefault} disabled={!canEditStandard} onChange={(v) => setDisplay({ ...display, sidebarCollapsedByDefault: v })} />
                <ToggleRow label="Show Currency Decimals" checked={display.showCurrencyDecimals} disabled={!canEditStandard} onChange={(v) => setDisplay({ ...display, showCurrencyDecimals: v })} />
              </div>
            </SectionCard>
          )}

          {activePolicy === "notifications" && notif && (
            <SectionCard
              title="Notification Settings"
              subtitle="Operational reminders, document expiry alerts, OCR confidence warnings, and quiet hours."
              saving={saving === "notifications"}
              canEdit={canEditStandard}
              onSave={() => void saveSection("notifications", notif)}
            >
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Document Expiry Alert (Days Ahead)">
                  <input type="number" min={7} max={180} disabled={!canEditStandard} value={notif.notifyDocumentExpiryDays} onChange={(e) => setNotif({ ...notif, notifyDocumentExpiryDays: Number(e.target.value) })} className={inputCls} />
                </Field>
                <Field label="Low OCR Confidence Alert (%)">
                  <input type="number" min={40} max={95} disabled={!canEditStandard} value={notif.notifyLowOcrConfidencePct} onChange={(e) => setNotif({ ...notif, notifyLowOcrConfidencePct: Number(e.target.value) })} className={inputCls} />
                </Field>
                <Field label="WhatsApp Reminder Default Tone">
                  <select disabled={!canEditStandard} value={notif.whatsappDefaultTone} onChange={(e) => setNotif({ ...notif, whatsappDefaultTone: e.target.value as NotificationSettings["whatsappDefaultTone"] })} className={inputCls}>
                    <option value="formal">Formal</option>
                    <option value="friendly">Friendly</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </Field>
                <Field label="Quiet Hours Start (24h)">
                  <input disabled={!canEditStandard} value={notif.quietHoursStart} onChange={(e) => setNotif({ ...notif, quietHoursStart: e.target.value })} placeholder="21:00" className={inputCls} />
                </Field>
                <Field label="Quiet Hours End (24h)">
                  <input disabled={!canEditStandard} value={notif.quietHoursEnd} onChange={(e) => setNotif({ ...notif, quietHoursEnd: e.target.value })} placeholder="07:00" className={inputCls} />
                </Field>
              </div>
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
                <ToggleRow label="Notify on Pending Approvals" checked={notif.notifyPendingApprovals} disabled={!canEditStandard} onChange={(v) => setNotif({ ...notif, notifyPendingApprovals: v })} />
                <ToggleRow label="Notify on Overdue Receivables" checked={notif.notifyOverdueReceivables} disabled={!canEditStandard} onChange={(v) => setNotif({ ...notif, notifyOverdueReceivables: v })} />
                <ToggleRow label="Enable Daily Digest Preferences" checked={notif.emailDigestEnabled} disabled={!canEditStandard} onChange={(v) => setNotif({ ...notif, emailDigestEnabled: v })} />
                <ToggleRow label="Enable Quiet Hours" checked={notif.quietHoursEnabled} disabled={!canEditStandard} onChange={(v) => setNotif({ ...notif, quietHoursEnabled: v })} />
              </div>
            </SectionCard>
          )}

          {activePolicy === "security" && security && (
            <SectionCard
              title="Security Settings"
              subtitle="Admin-only governance policies. Core identity, read-only viewer, and upload checks remain permanently enforced."
              saving={saving === "security"}
              canEdit={isAdmin}
              adminOnlyNotice={!isAdmin}
              onSave={() => void saveSection("security", security)}
            >
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Session Idle Timeout (Minutes)">
                  <input type="number" min={15} max={1440} disabled={!isAdmin} value={security.sessionIdleTimeoutMinutes} onChange={(e) => setSecurity({ ...security, sessionIdleTimeoutMinutes: Number(e.target.value) })} className={inputCls} />
                </Field>
                <Field label="Max Document Upload Size (MB)">
                  <input type="number" min={1} max={20} disabled={!isAdmin} value={security.maxUploadSizeMb} onChange={(e) => setSecurity({ ...security, maxUploadSizeMb: Number(e.target.value) })} className={inputCls} />
                </Field>
                <Field label="Audit Log Retention (Days)">
                  <input type="number" min={90} max={3650} disabled={!isAdmin} value={security.auditRetentionDays} onChange={(e) => setSecurity({ ...security, auditRetentionDays: Number(e.target.value) })} className={inputCls} />
                </Field>
              </div>
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
                <ToggleRow label="Require Verified Email (Locked On)" checked={true} disabled onChange={() => undefined} />
                <ToggleRow label="Enforce Viewer Read-Only Mode (Locked On)" checked={true} disabled onChange={() => undefined} />
                <ToggleRow label="Enforce Binary Magic-Byte Upload Check (Locked On)" checked={true} disabled onChange={() => undefined} />
                <ToggleRow label="Require Reason on Approval Rejections" checked={security.requireRejectionNote} disabled={!isAdmin} onChange={(v) => setSecurity({ ...security, requireRejectionNote: v })} />
                <ToggleRow label="Allow Read-Only AI Finance Assistant" checked={security.allowReadOnlyAiAssistant} disabled={!isAdmin} onChange={(v) => setSecurity({ ...security, allowReadOnlyAiAssistant: v })} />
              </div>
            </SectionCard>
          )}

          {activePolicy === "system" && system && (
            <div className="space-y-4">
              <SectionCard
                title="System Settings"
                subtitle="Runtime environment metadata, maintenance banner, CSV export delimiter, and backup reminders."
                saving={saving === "system"}
                canEdit={isAdmin}
                adminOnlyNotice={!isAdmin}
                onSave={() => void saveSection("system", system)}
              >
                <div className="grid gap-4 md:grid-cols-3">
                  <Field label="Environment (Read-Only)">
                    <input value={system.environmentLabel.toUpperCase()} disabled className={inputCls} />
                  </Field>
                  <Field label="CSV Export Delimiter">
                    <select disabled={!isAdmin} value={system.csvDelimiter} onChange={(e) => setSystem({ ...system, csvDelimiter: e.target.value as "," | ";" })} className={inputCls}>
                      <option value=",">Comma (,)</option>
                      <option value=";">Semicolon (;)</option>
                    </select>
                  </Field>
                  <Field label="Backup Reminder Interval (Days)">
                    <input type="number" min={1} max={90} disabled={!isAdmin} value={system.backupReminderDays} onChange={(e) => setSystem({ ...system, backupReminderDays: Number(e.target.value) })} className={inputCls} />
                  </Field>
                  <div className="md:col-span-3">
                    <Field label="Workspace Maintenance Notice (Optional)">
                      <input
                        disabled={!isAdmin}
                        maxLength={280}
                        value={system.maintenanceNotice}
                        onChange={(e) => setSystem({ ...system, maintenanceNotice: e.target.value })}
                        placeholder="Leave empty for normal operations."
                        className={inputCls}
                      />
                    </Field>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
                  <ToggleRow label="Automatic Offline Snapshot" checked={system.autoOfflineSnapshot} disabled={!isAdmin} onChange={(v) => setSystem({ ...system, autoOfflineSnapshot: v })} />
                  <ToggleRow label="Preserve Existing Document Templates (Locked On)" checked={true} disabled onChange={() => undefined} />
                </div>
              </SectionCard>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-bold text-[#0A1628]">
                      <ShieldCheck size={16} className="text-[#FF5A00]" />
                      <span>Backup Integrity Verification (Non-Destructive)</span>
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Read-only check across all backup tables, SHA-256 checksum, and double-entry posted journal balance. Never overwrites backups, never triggers a restore, and preserves credentials and production configuration.
                    </p>
                  </div>
                  {isAdmin ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={verifyingBackup}
                        onClick={() => void runBackupVerify()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A1628] px-4 py-2 text-xs font-bold text-white hover:bg-[#132542] disabled:opacity-60"
                      >
                        {verifyingBackup ? <RefreshCw size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                        <span>{verifyingBackup ? "Verifying..." : "Verify Backup Integrity"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingBackup}
                        onClick={() => void downloadBackupJson()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {downloadingBackup ? <RefreshCw size={13} className="animate-spin" /> : <Download size={13} />}
                        <span>{downloadingBackup ? "Preparing..." : "Download Backup JSON"}</span>
                      </button>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                      <Lock size={13} /> Admin only
                    </span>
                  )}
                </div>

                {!isAdmin && (
                  <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    Administrator access is required to run backup verification or download database snapshots.
                  </div>
                )}

                {isAdmin && backupError && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <AlertTriangle size={14} className="shrink-0" />
                      {backupError}
                    </span>
                    <button
                      type="button"
                      onClick={() => void runBackupVerify()}
                      className="font-bold text-rose-900 underline underline-offset-2"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {isAdmin && backupResult && (
                  <div className="mt-4 space-y-4">
                    <div
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${
                        backupResult.ok
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                          : "border-rose-200 bg-rose-50 text-rose-900"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {backupResult.ok ? (
                          <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
                        ) : (
                          <AlertTriangle size={16} className="shrink-0 text-rose-600" />
                        )}
                        <span className="text-xs font-bold uppercase tracking-wide">
                          {backupResult.ok ? "VERIFIED — INTEGRITY OK" : "ATTENTION REQUIRED"}
                        </span>
                      </div>
                      <span className="text-xs font-medium">
                        Checked {new Date(backupResult.timestamp).toLocaleString()} · Format v{backupResult.backupVersion}
                      </span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Scope</p>
                        <p className="mt-1 text-base font-bold text-[#0A1628]">{backupResult.tableCount} tables</p>
                        <p className="text-[11px] text-slate-500">
                          {Object.values(backupResult.tableCounts || {})
                            .reduce((sum, count) => sum + Number(count || 0), 0)
                            .toLocaleString()}{" "}
                          total rows
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">SHA-256 Checksum</p>
                        <p
                          className={`mt-1 text-base font-bold ${
                            backupResult.checksumValid === true
                              ? "text-emerald-700"
                              : backupResult.checksumValid === false
                                ? "text-rose-700"
                                : "text-amber-700"
                          }`}
                        >
                          {backupResult.checksumValid === true
                            ? "Valid"
                            : backupResult.checksumValid === false
                              ? "Mismatch"
                              : "Unavailable"}
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500" title={backupResult.checksumSha256}>
                          {backupResult.checksumSha256 ? `${backupResult.checksumSha256.slice(0, 16)}…` : "—"}
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">GL Balance Check</p>
                        <p
                          className={`mt-1 text-base font-bold ${
                            backupResult.unbalancedPostedJournals.length === 0 ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {backupResult.unbalancedPostedJournals.length === 0
                            ? "Balanced"
                            : `${backupResult.unbalancedPostedJournals.length} unbalanced`}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {backupResult.unbalancedPostedJournals.length === 0
                            ? "0 unbalanced posted journals"
                            : `IDs: ${backupResult.unbalancedPostedJournals.slice(0, 6).join(", ")}`}
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Missing Tables</p>
                        <p
                          className={`mt-1 text-base font-bold ${
                            backupResult.missingTables.length === 0 ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {backupResult.missingTables.length}
                        </p>
                        <p className="truncate text-[11px] text-slate-500" title={backupResult.missingTables.join(", ")}>
                          {backupResult.missingTables.length === 0
                            ? "All required tables present"
                            : backupResult.missingTables.join(", ")}
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {KEY_BACKUP_TABLES.map((t) => (
                        <div
                          key={t.key}
                          className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2 text-xs"
                        >
                          <span className="text-slate-600">{t.label}</span>
                          <span className="font-mono font-semibold text-[#0A1628]">
                            {Number(backupResult.tableCounts?.[t.key] ?? 0).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isAdmin && backupAuditEntries.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      <History size={12} />
                      Recent Backup Verification Activity
                    </p>
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {backupAuditEntries.map((entry) => (
                        <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] font-semibold text-[#0A1628]">{entry.action}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-600">{entry.reason || "—"}</span>
                          </div>
                          <span className="whitespace-nowrap text-[11px] text-slate-500">
                            {new Date(entry.createdAt).toLocaleString()} · {entry.actorEmail || "system"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------------- MODE 2: USERS & ACCESS MANAGEMENT ---------------- */}
      {mode === "access" && (
        <div className="space-y-5">
          {!isAdmin && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              Admin access is required to manage user accounts or modify the role access matrix.
            </div>
          )}

          {isAdmin && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#0A1628]">
                    <Users size={16} className="text-[#FF5A00]" />
                    <span>User Management</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Manage verified accounts, role assignments, and active status. Changes are audited automatically.
                  </p>
                </div>
                <div className="relative">
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search email or role..."
                    className="h-9 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-[#FF5A00] focus:bg-white"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">User</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Protection</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-semibold text-slate-900">
                          {u.displayName || u.email.split("@")[0]}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{u.email}</td>
                        <td className="px-4 py-3">
                          <select
                            disabled={u.isProtectedOwner || saving === `user-${u.id}`}
                            value={u.role}
                            onChange={(e) => void updateUser(u.id, { role: e.target.value as ManagedUser["role"] })}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>{r.toUpperCase()}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                            <input
                              type="checkbox"
                              disabled={u.isProtectedOwner || saving === `user-${u.id}`}
                              checked={u.active}
                              onChange={(e) => void updateUser(u.id, { active: e.target.checked })}
                            />
                            <span>{u.active ? "Active" : "Deactivated"}</span>
                          </label>
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {u.isProtectedOwner ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#FF5A00]">
                              <KeyRound size={12} /> Primary Owner
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredUsers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-5 py-6 text-center text-slate-400">
                          No users match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {matrix && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#0A1628]">
                    <Shield size={16} className="text-[#FF5A00]" />
                    <span>Access Management Matrix</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Admin retains full governance control. Viewer accounts remain strictly read-only across all write endpoints.
                  </p>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={saving === "matrix"}
                    onClick={() => void saveMatrix()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-bold text-white hover:bg-[#e55100] disabled:opacity-60"
                  >
                    <Save size={13} />
                    <span>{saving === "matrix" ? "Saving..." : "Save Access Matrix"}</span>
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Permission</th>
                      {ROLES.map((r) => (
                        <th key={r} className="px-4 py-3 text-center">{r.toUpperCase()}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {PERM_LABELS.map(({ key, label }) => (
                      <tr key={key} className="hover:bg-slate-50/70">
                        <td className="px-5 py-2.5 font-medium text-slate-800">{label}</td>
                        {ROLES.map((role) => {
                          const locked =
                            !isAdmin ||
                            role === "admin" ||
                            (role === "viewer" &&
                              ["crmWrite", "operationsWrite", "financeWrite", "approvalsDecide", "settingsManage", "usersManage"].includes(key)) ||
                            (role === "staff" && ["approvalsDecide", "settingsManage", "usersManage"].includes(key));
                          return (
                            <td key={role} className="px-4 py-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(matrix[role][key])}
                                disabled={locked}
                                onChange={(e) =>
                                  setMatrix({
                                    ...matrix,
                                    [role]: { ...matrix[role], [key]: e.target.checked },
                                  })
                                }
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------------- MODE 3: SUBSCRIPTION / ENTITLEMENTS & AUDIT LOG ---------------- */}
      {mode === "entitlements" && entitlements && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-[#0A1628]">Subscription &amp; Feature Entitlements</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Internal workspace management — no external billing provider is connected. Disabling a module gates new actions on the backend while preserving read access to all existing business records.
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={saving === "entitlements"}
                  onClick={() => void saveEntitlements()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-bold text-white hover:bg-[#e55100] disabled:opacity-60"
                >
                  <Save size={13} />
                  <span>{saving === "entitlements" ? "Saving..." : "Save Entitlements"}</span>
                </button>
              )}
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <Field label="Internal Plan Tier">
                <select
                  disabled={!isAdmin}
                  value={entitlements.planTier}
                  onChange={(e) => setEntitlements({ ...entitlements, planTier: e.target.value as SubscriptionTier })}
                  className={inputCls}
                >
                  <option value="STANDARD">STANDARD</option>
                  <option value="PROFESSIONAL">PROFESSIONAL</option>
                  <option value="ENTERPRISE">ENTERPRISE</option>
                </select>
              </Field>
              <Field label="Billing Mode">
                <input value="INTERNAL MANAGED (No External Billing)" disabled className={inputCls} />
              </Field>
              <Field label="Change Reason (Audit Note)">
                <input
                  disabled={!isAdmin}
                  maxLength={240}
                  value={entitlements.updatedReason}
                  onChange={(e) => setEntitlements({ ...entitlements, updatedReason: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {catalog.map((feat) => {
                const enabled = Boolean(entitlements.features[feat.key]);
                return (
                  <label
                    key={feat.key}
                    className={`flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                      enabled ? "border-slate-200 bg-slate-50/50" : "border-amber-200 bg-amber-50/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">
                        {feat.label}
                        <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          {feat.category}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{feat.description}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setEntitlements({
                          ...entitlements,
                          features: { ...entitlements.features, [feat.key]: e.target.checked },
                        })
                      }
                      className="mt-1 h-4 w-4 shrink-0 accent-[#FF5A00]"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {isAdmin && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-5 py-4">
                <h2 className="flex items-center gap-2 text-base font-bold text-[#0A1628]">
                  <History size={16} className="text-[#FF5A00]" />
                  <span>Configuration &amp; Access Audit Log</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Recent sensitive changes to settings, roles, permissions, feature entitlements, and approvals.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Timestamp</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Entity</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-5 py-2.5 text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{log.actorEmail || "system"}</td>
                        <td className="px-4 py-2.5 text-slate-600">{log.entityType}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[#0A1628]">{log.action}</td>
                        <td className="max-w-xs truncate px-4 py-2.5 text-slate-600" title={log.reason || ""}>
                          {log.reason || "—"}
                        </td>
                      </tr>
                    ))}
                    {auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-5 py-6 text-center text-slate-400">
                          No configuration changes logged yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const inputCls =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#FF5A00] disabled:bg-slate-100 disabled:text-slate-500";

function SectionCard({
  title,
  subtitle,
  saving,
  canEdit,
  adminOnlyNotice,
  onSave,
  children,
}: {
  title: string;
  subtitle: string;
  saving: boolean;
  canEdit: boolean;
  adminOnlyNotice?: boolean;
  onSave: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base font-bold text-[#0A1628]">{title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        {canEdit ? (
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-bold text-white hover:bg-[#e55100] disabled:opacity-60"
          >
            {saving ? <RefreshCw size={13} className="animate-spin" /> : <Check size={13} />}
            <span>{saving ? "Saving..." : "Save Changes"}</span>
          </button>
        ) : adminOnlyNotice ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
            <Lock size={13} /> Admin only
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function ToggleRow({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-800">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#FF5A00]"
      />
      <span>{label}</span>
    </label>
  );
}
