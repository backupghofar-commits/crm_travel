import type { AppUserRole } from "../db/users.ts";

/* ==========================================================================
   TAMIMA COMPANY SETTINGS, ACCESS MATRIX & FEATURE ENTITLEMENTS
   --------------------------------------------------------------------------
   Pure domain types, backward-compatible defaults, strict validators,
   and diff helpers. No database or HTTP imports.
   ========================================================================== */

export type SettingsSectionKey =
  | "finance"
  | "transactions"
  | "display"
  | "notifications"
  | "security"
  | "system";

export type SupportedLocale = "id" | "en";
export type SupportedDateFormat = "DD/MM/YYYY" | "YYYY-MM-DD" | "DD MMM YYYY";
export type SupportedNumberLocale = "id-ID" | "en-US";
export type SupportedTimezone =
  | "Asia/Jakarta"
  | "Asia/Makassar"
  | "Asia/Jayapura"
  | "Asia/Riyadh"
  | "UTC";
export type SupportedDashboardMode = "analytics" | "classic";
export type SupportedCurrency = "IDR" | "SAR" | "USD";
export type VendorFeeBearerPolicy = "COMPANY" | "VENDOR" | "CLIENT_AUTHORIZED";
export type SubscriptionTier = "STANDARD" | "PROFESSIONAL" | "ENTERPRISE";

export interface FinanceSettings {
  baseCurrency: "IDR";
  enabledCurrencies: SupportedCurrency[];
  fiscalYearStartMonth: number; // 1-12
  defaultTaxRatePct: number; // 0-100
  defaultClientPaymentTermsDays: number; // 0-365
  defaultVendorPaymentTermsDays: number; // 0-365
  fxVarianceWarningPct: number; // 0-50
  enforceDoubleEntryLock: boolean;
  autoRequireApprovalAboveIdr: number; // >= 0 (0 disables threshold)
  defaultBankName: string;
}

export interface TransactionSettings {
  bookingPrefix: string;
  invoicePrefix: string;
  receiptPrefix: string;
  voucherPrefix: string;
  journalPrefix: string;
  defaultBookingStatus: string;
  allowPartialPayments: boolean;
  requireRefundOriginalRef: boolean;
  preventDuplicatePaymentAllocation: boolean;
  requireApprovalForRefunds: boolean;
  requireApprovalForVendorSettlements: boolean;
  requireApprovalForManualJournals: boolean;
  defaultVendorFeeBearer: VendorFeeBearerPolicy;
}

export interface DisplaySettings {
  language: SupportedLocale;
  dateFormat: SupportedDateFormat;
  numberLocale: SupportedNumberLocale;
  timezone: SupportedTimezone;
  defaultDashboardMode: SupportedDashboardMode;
  compactTables: boolean;
  sidebarCollapsedByDefault: boolean;
  showCurrencyDecimals: boolean;
}

export interface NotificationSettings {
  emailDigestEnabled: boolean;
  notifyPendingApprovals: boolean;
  notifyOverdueReceivables: boolean;
  notifyDocumentExpiryDays: number; // 7-180
  notifyLowOcrConfidencePct: number; // 40-95
  whatsappDefaultTone: "formal" | "friendly" | "urgent";
  quietHoursEnabled: boolean;
  quietHoursStart: string; // HH:mm
  quietHoursEnd: string; // HH:mm
}

export interface SecuritySettings {
  sessionIdleTimeoutMinutes: number; // 15-1440
  requireVerifiedEmail: true; // non-disableable invariant
  enforceViewerReadOnly: true; // non-disableable invariant
  enforceMagicByteUploadCheck: true; // non-disableable invariant
  maxUploadSizeMb: number; // 1-20
  requireRejectionNote: boolean;
  auditRetentionDays: number; // 90-3650
  allowReadOnlyAiAssistant: boolean;
}

export interface SystemSettings {
  environmentLabel: string;
  maintenanceNotice: string;
  autoOfflineSnapshot: boolean;
  csvDelimiter: "," | ";";
  backupReminderDays: number; // 1-90
  preserveDocumentTemplates: true; // invariant
}

export interface RoleModulePermission {
  dashboard: boolean;
  crmRead: boolean;
  crmWrite: boolean;
  operationsRead: boolean;
  operationsWrite: boolean;
  financeRead: boolean;
  financeWrite: boolean;
  approvalsDecide: boolean;
  reportsExport: boolean;
  settingsManage: boolean;
  usersManage: boolean;
}

export type AccessMatrix = Record<AppUserRole, RoleModulePermission>;

export type FeatureKey =
  | "managementAnalytics"
  | "approvalsWorkflow"
  | "aiOcrIntake"
  | "aiFinanceAssistant"
  | "umrahOperations"
  | "ziaratTravelDocs"
  | "multiCurrencyFx"
  | "bankReconciliation";

export const FEATURE_CATALOG: Array<{
  key: FeatureKey;
  label: string;
  description: string;
  category: "Governance" | "AI & OCR" | "Operations" | "Finance";
}> = [
  {
    key: "managementAnalytics",
    label: "Management Reports & Analytics",
    description: "Executive profitability, aging, FX, and remittance analytics dashboards and exports.",
    category: "Finance",
  },
  {
    key: "approvalsWorkflow",
    label: "Centralized Approval Workflows",
    description: "Six role-based approval queues with immutable audit trail for financial and master changes.",
    category: "Governance",
  },
  {
    key: "aiOcrIntake",
    label: "OCR & QR Intake Desk",
    description: "Tesseract/PDF text-layer OCR, QR decoding, classification, duplicate checks, and human review.",
    category: "AI & OCR",
  },
  {
    key: "aiFinanceAssistant",
    label: "Finance Analysis Assistant (Read-Only)",
    description: "Server-side Gemini read-only Q&A grounded on live PostgreSQL & GL snapshots.",
    category: "AI & OCR",
  },
  {
    key: "umrahOperations",
    label: "Umrah Operations Suite",
    description: "Groups, jamaah manifest, room planner, bus capacity, airport/hotel desk, and shirkas.",
    category: "Operations",
  },
  {
    key: "ziaratTravelDocs",
    label: "Ziarat, Visa & Travel Documents",
    description: "Ziarat catalog, visa applications, versioned documents, expiry alerts, and PDF vouchers.",
    category: "Operations",
  },
  {
    key: "multiCurrencyFx",
    label: "Multi-Currency & FX Revaluation",
    description: "Independent IDR, SAR, and USD contract/actual FX rates with realized/unrealized revaluation.",
    category: "Finance",
  },
  {
    key: "bankReconciliation",
    label: "Bank Reconciliation & Statements",
    description: "Bank statement import, auto-matching, fee booking, and finalization workflows.",
    category: "Finance",
  },
];

export interface FeatureEntitlements {
  planTier: SubscriptionTier;
  billingMode: "INTERNAL_MANAGED";
  externalBillingConnected: false;
  updatedReason: string;
  features: Record<FeatureKey, boolean>;
}

export interface ExtendedAdminSettings {
  finance: FinanceSettings;
  transactions: TransactionSettings;
  display: DisplaySettings;
  notifications: NotificationSettings;
  security: SecuritySettings;
  system: SystemSettings;
  accessMatrix: AccessMatrix;
  entitlements: FeatureEntitlements;
}

/* ----------------------- Backward-Compatible Defaults --------------------- */

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  baseCurrency: "IDR",
  enabledCurrencies: ["IDR", "SAR", "USD"],
  fiscalYearStartMonth: 1,
  defaultTaxRatePct: 0,
  defaultClientPaymentTermsDays: 14,
  defaultVendorPaymentTermsDays: 14,
  fxVarianceWarningPct: 5,
  enforceDoubleEntryLock: true,
  autoRequireApprovalAboveIdr: 25_000_000,
  defaultBankName: "Bank Mandiri",
};

export const DEFAULT_TRANSACTION_SETTINGS: TransactionSettings = {
  bookingPrefix: "BK",
  invoicePrefix: "INV",
  receiptPrefix: "RCP",
  voucherPrefix: "VCH",
  journalPrefix: "JRN",
  defaultBookingStatus: "Confirmed",
  allowPartialPayments: true,
  requireRefundOriginalRef: true,
  preventDuplicatePaymentAllocation: true,
  requireApprovalForRefunds: true,
  requireApprovalForVendorSettlements: true,
  requireApprovalForManualJournals: true,
  defaultVendorFeeBearer: "COMPANY",
};

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  language: "id",
  dateFormat: "DD/MM/YYYY",
  numberLocale: "id-ID",
  timezone: "Asia/Jakarta",
  defaultDashboardMode: "analytics",
  compactTables: false,
  sidebarCollapsedByDefault: false,
  showCurrencyDecimals: false,
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  emailDigestEnabled: false,
  notifyPendingApprovals: true,
  notifyOverdueReceivables: true,
  notifyDocumentExpiryDays: 30,
  notifyLowOcrConfidencePct: 75,
  whatsappDefaultTone: "formal",
  quietHoursEnabled: false,
  quietHoursStart: "21:00",
  quietHoursEnd: "07:00",
};

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  sessionIdleTimeoutMinutes: 120,
  requireVerifiedEmail: true,
  enforceViewerReadOnly: true,
  enforceMagicByteUploadCheck: true,
  maxUploadSizeMb: 8,
  requireRejectionNote: true,
  auditRetentionDays: 365,
  allowReadOnlyAiAssistant: true,
};

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  environmentLabel: "production",
  maintenanceNotice: "",
  autoOfflineSnapshot: true,
  csvDelimiter: ",",
  backupReminderDays: 14,
  preserveDocumentTemplates: true,
};

export const DEFAULT_ACCESS_MATRIX: AccessMatrix = {
  admin: {
    dashboard: true,
    crmRead: true,
    crmWrite: true,
    operationsRead: true,
    operationsWrite: true,
    financeRead: true,
    financeWrite: true,
    approvalsDecide: true,
    reportsExport: true,
    settingsManage: true,
    usersManage: true,
  },
  finance: {
    dashboard: true,
    crmRead: true,
    crmWrite: true,
    operationsRead: true,
    operationsWrite: false,
    financeRead: true,
    financeWrite: true,
    approvalsDecide: true,
    reportsExport: true,
    settingsManage: false,
    usersManage: false,
  },
  staff: {
    dashboard: true,
    crmRead: true,
    crmWrite: true,
    operationsRead: true,
    operationsWrite: true,
    financeRead: false,
    financeWrite: false,
    approvalsDecide: false,
    reportsExport: false,
    settingsManage: false,
    usersManage: false,
  },
  viewer: {
    dashboard: true,
    crmRead: true,
    crmWrite: false,
    operationsRead: true,
    operationsWrite: false,
    financeRead: false,
    financeWrite: false,
    approvalsDecide: false,
    reportsExport: true,
    settingsManage: false,
    usersManage: false,
  },
};

export const DEFAULT_FEATURE_ENTITLEMENTS: FeatureEntitlements = {
  planTier: "ENTERPRISE",
  billingMode: "INTERNAL_MANAGED",
  externalBillingConnected: false,
  updatedReason: "Default internal configuration (all existing modules enabled).",
  features: {
    managementAnalytics: true,
    approvalsWorkflow: true,
    aiOcrIntake: true,
    aiFinanceAssistant: true,
    umrahOperations: true,
    ziaratTravelDocs: true,
    multiCurrencyFx: true,
    bankReconciliation: true,
  },
};

export const APP_SETTINGS_KEY_MAP: Record<SettingsSectionKey, string> = {
  finance: "settings.finance",
  transactions: "settings.transactions",
  display: "settings.display",
  notifications: "settings.notifications",
  security: "settings.security",
  system: "settings.system",
};

export const ACCESS_MATRIX_KEY = "settings.accessMatrix";
export const ENTITLEMENTS_KEY = "settings.entitlements";

/* ----------------------- Strict Validators & Normalizers ------------------ */

function clampNum(raw: unknown, min: number, max: number, fallback: number, roundInt = false): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const bounded = Math.min(max, Math.max(min, n));
  return roundInt ? Math.round(bounded) : Math.round(bounded * 100) / 100;
}

function cleanPrefix(raw: unknown, fallback: string): string {
  const s = String(raw ?? fallback).trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);
  return s || fallback;
}

function isValidTimeHHmm(raw: unknown): boolean {
  return typeof raw === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim());
}

export function validateAndNormalizeFinance(raw: unknown): { value?: FinanceSettings; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Finance settings must be a valid object." };
  }
  const b = raw as Record<string, unknown>;
  const allowedCurrencies: SupportedCurrency[] = ["IDR", "SAR", "USD"];
  const rawCurrencies = Array.isArray(b.enabledCurrencies) ? b.enabledCurrencies : DEFAULT_FINANCE_SETTINGS.enabledCurrencies;
  const currencies = Array.from(
    new Set(
      rawCurrencies
        .map((c) => String(c).trim().toUpperCase() as SupportedCurrency)
        .filter((c): c is SupportedCurrency => allowedCurrencies.includes(c))
    )
  );
  if (!currencies.includes("IDR")) currencies.unshift("IDR");

  const month = Number(b.fiscalYearStartMonth ?? DEFAULT_FINANCE_SETTINGS.fiscalYearStartMonth);
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { error: "Fiscal year start month must be an integer between 1 and 12." };
  }
  const tax = Number(b.defaultTaxRatePct ?? DEFAULT_FINANCE_SETTINGS.defaultTaxRatePct);
  if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
    return { error: "Default tax rate must be between 0% and 100%." };
  }
  const approvalThreshold = Number(b.autoRequireApprovalAboveIdr ?? DEFAULT_FINANCE_SETTINGS.autoRequireApprovalAboveIdr);
  if (!Number.isFinite(approvalThreshold) || approvalThreshold < 0) {
    return { error: "Approval threshold (IDR) must be a non-negative number." };
  }

  return {
    value: {
      baseCurrency: "IDR",
      enabledCurrencies: currencies,
      fiscalYearStartMonth: month,
      defaultTaxRatePct: Math.round(tax * 100) / 100,
      defaultClientPaymentTermsDays: clampNum(b.defaultClientPaymentTermsDays, 0, 365, 14, true),
      defaultVendorPaymentTermsDays: clampNum(b.defaultVendorPaymentTermsDays, 0, 365, 14, true),
      fxVarianceWarningPct: clampNum(b.fxVarianceWarningPct, 0, 50, 5, false),
      enforceDoubleEntryLock: b.enforceDoubleEntryLock !== false,
      autoRequireApprovalAboveIdr: Math.round(approvalThreshold),
      defaultBankName: String(b.defaultBankName ?? DEFAULT_FINANCE_SETTINGS.defaultBankName).trim().slice(0, 120) || "Bank Mandiri",
    },
  };
}

export function validateAndNormalizeTransactions(raw: unknown): { value?: TransactionSettings; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Transaction settings must be a valid object." };
  }
  const b = raw as Record<string, unknown>;
  const feePolicy = String(b.defaultVendorFeeBearer ?? DEFAULT_TRANSACTION_SETTINGS.defaultVendorFeeBearer).toUpperCase();
  if (!["COMPANY", "VENDOR", "CLIENT_AUTHORIZED"].includes(feePolicy)) {
    return { error: "Invalid defaultVendorFeeBearer policy." };
  }
  const status = String(b.defaultBookingStatus ?? DEFAULT_TRANSACTION_SETTINGS.defaultBookingStatus).trim().slice(0, 32);
  if (!["Draft", "Confirmed", "Pending"].includes(status)) {
    return { error: "defaultBookingStatus must be Draft, Pending, or Confirmed." };
  }
  return {
    value: {
      bookingPrefix: cleanPrefix(b.bookingPrefix, "BK"),
      invoicePrefix: cleanPrefix(b.invoicePrefix, "INV"),
      receiptPrefix: cleanPrefix(b.receiptPrefix, "RCP"),
      voucherPrefix: cleanPrefix(b.voucherPrefix, "VCH"),
      journalPrefix: cleanPrefix(b.journalPrefix, "JRN"),
      defaultBookingStatus: status,
      allowPartialPayments: b.allowPartialPayments !== false,
      requireRefundOriginalRef: b.requireRefundOriginalRef !== false,
      preventDuplicatePaymentAllocation: b.preventDuplicatePaymentAllocation !== false,
      requireApprovalForRefunds: b.requireApprovalForRefunds !== false,
      requireApprovalForVendorSettlements: b.requireApprovalForVendorSettlements !== false,
      requireApprovalForManualJournals: b.requireApprovalForManualJournals !== false,
      defaultVendorFeeBearer: feePolicy as VendorFeeBearerPolicy,
    },
  };
}

export function validateAndNormalizeDisplay(raw: unknown): { value?: DisplaySettings; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Display settings must be a valid object." };
  }
  const b = raw as Record<string, unknown>;
  const language = String(b.language ?? DEFAULT_DISPLAY_SETTINGS.language).toLowerCase();
  if (language !== "id" && language !== "en") return { error: "Language must be 'id' or 'en'." };

  const dateFormat = String(b.dateFormat ?? DEFAULT_DISPLAY_SETTINGS.dateFormat);
  if (!["DD/MM/YYYY", "YYYY-MM-DD", "DD MMM YYYY"].includes(dateFormat)) {
    return { error: "Unsupported date format." };
  }
  const numberLocale = String(b.numberLocale ?? DEFAULT_DISPLAY_SETTINGS.numberLocale);
  if (numberLocale !== "id-ID" && numberLocale !== "en-US") {
    return { error: "Unsupported number locale." };
  }
  const timezone = String(b.timezone ?? DEFAULT_DISPLAY_SETTINGS.timezone);
  if (!["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura", "Asia/Riyadh", "UTC"].includes(timezone)) {
    return { error: "Unsupported timezone." };
  }
  const dashboardMode = String(b.defaultDashboardMode ?? DEFAULT_DISPLAY_SETTINGS.defaultDashboardMode).toLowerCase();
  if (dashboardMode !== "analytics" && dashboardMode !== "classic") {
    return { error: "defaultDashboardMode must be 'analytics' or 'classic'." };
  }

  return {
    value: {
      language,
      dateFormat: dateFormat as SupportedDateFormat,
      numberLocale: numberLocale as SupportedNumberLocale,
      timezone: timezone as SupportedTimezone,
      defaultDashboardMode: dashboardMode,
      compactTables: Boolean(b.compactTables),
      sidebarCollapsedByDefault: Boolean(b.sidebarCollapsedByDefault),
      showCurrencyDecimals: Boolean(b.showCurrencyDecimals),
    },
  };
}

export function validateAndNormalizeNotifications(raw: unknown): { value?: NotificationSettings; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Notification settings must be a valid object." };
  }
  const b = raw as Record<string, unknown>;
  const tone = String(b.whatsappDefaultTone ?? DEFAULT_NOTIFICATION_SETTINGS.whatsappDefaultTone).toLowerCase();
  if (!["formal", "friendly", "urgent"].includes(tone)) {
    return { error: "WhatsApp default tone must be formal, friendly, or urgent." };
  }
  const qStart = String(b.quietHoursStart ?? DEFAULT_NOTIFICATION_SETTINGS.quietHoursStart).trim();
  const qEnd = String(b.quietHoursEnd ?? DEFAULT_NOTIFICATION_SETTINGS.quietHoursEnd).trim();
  if (!isValidTimeHHmm(qStart) || !isValidTimeHHmm(qEnd)) {
    return { error: "Quiet hours must follow HH:mm (24-hour) format." };
  }
  return {
    value: {
      emailDigestEnabled: Boolean(b.emailDigestEnabled),
      notifyPendingApprovals: b.notifyPendingApprovals !== false,
      notifyOverdueReceivables: b.notifyOverdueReceivables !== false,
      notifyDocumentExpiryDays: clampNum(b.notifyDocumentExpiryDays, 7, 180, 30, true),
      notifyLowOcrConfidencePct: clampNum(b.notifyLowOcrConfidencePct, 40, 95, 75, true),
      whatsappDefaultTone: tone as "formal" | "friendly" | "urgent",
      quietHoursEnabled: Boolean(b.quietHoursEnabled),
      quietHoursStart: qStart,
      quietHoursEnd: qEnd,
    },
  };
}

export function validateAndNormalizeSecurity(raw: unknown): { value?: SecuritySettings; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Security settings must be a valid object." };
  }
  const b = raw as Record<string, unknown>;
  const idle = Number(b.sessionIdleTimeoutMinutes ?? DEFAULT_SECURITY_SETTINGS.sessionIdleTimeoutMinutes);
  if (!Number.isFinite(idle) || idle < 15 || idle > 1440) {
    return { error: "Session idle timeout must be between 15 and 1440 minutes." };
  }
  const maxMb = Number(b.maxUploadSizeMb ?? DEFAULT_SECURITY_SETTINGS.maxUploadSizeMb);
  if (!Number.isFinite(maxMb) || maxMb < 1 || maxMb > 20) {
    return { error: "Max upload size must be between 1 and 20 MB." };
  }
  const retention = Number(b.auditRetentionDays ?? DEFAULT_SECURITY_SETTINGS.auditRetentionDays);
  if (!Number.isFinite(retention) || retention < 90 || retention > 3650) {
    return { error: "Audit retention must be between 90 and 3650 days." };
  }

  return {
    value: {
      sessionIdleTimeoutMinutes: Math.round(idle),
      // Non-disableable security invariants
      requireVerifiedEmail: true,
      enforceViewerReadOnly: true,
      enforceMagicByteUploadCheck: true,
      maxUploadSizeMb: Math.round(maxMb),
      requireRejectionNote: b.requireRejectionNote !== false,
      auditRetentionDays: Math.round(retention),
      allowReadOnlyAiAssistant: b.allowReadOnlyAiAssistant !== false,
    },
  };
}

export function validateAndNormalizeSystem(raw: unknown, envLabel = "production"): { value?: SystemSettings; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "System settings must be a valid object." };
  }
  const b = raw as Record<string, unknown>;
  const delimiter = String(b.csvDelimiter ?? DEFAULT_SYSTEM_SETTINGS.csvDelimiter);
  if (delimiter !== "," && delimiter !== ";") {
    return { error: "CSV delimiter must be ',' or ';'." };
  }
  return {
    value: {
      environmentLabel: envLabel,
      maintenanceNotice: String(b.maintenanceNotice ?? "").trim().slice(0, 280),
      autoOfflineSnapshot: b.autoOfflineSnapshot !== false,
      csvDelimiter: delimiter,
      backupReminderDays: clampNum(b.backupReminderDays, 1, 90, 14, true),
      preserveDocumentTemplates: true,
    },
  };
}

export function validateAndNormalizeAccessMatrix(raw: unknown): { value?: AccessMatrix; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Access matrix must be a valid object." };
  }
  const input = raw as Record<string, Record<string, unknown>>;
  const permKeys: Array<keyof RoleModulePermission> = [
    "dashboard",
    "crmRead",
    "crmWrite",
    "operationsRead",
    "operationsWrite",
    "financeRead",
    "financeWrite",
    "approvalsDecide",
    "reportsExport",
    "settingsManage",
    "usersManage",
  ];

  const sanitizeRole = (role: AppUserRole): RoleModulePermission => {
    const base = { ...DEFAULT_ACCESS_MATRIX[role] };
    const provided = input[role];
    if (provided && typeof provided === "object") {
      for (const k of permKeys) {
        if (typeof provided[k] === "boolean") {
          base[k] = provided[k];
        }
      }
    }
    // Enforce hard RBAC invariants:
    if (role === "admin") {
      for (const k of permKeys) base[k] = true;
    }
    if (role === "viewer") {
      base.crmWrite = false;
      base.operationsWrite = false;
      base.financeWrite = false;
      base.approvalsDecide = false;
      base.settingsManage = false;
      base.usersManage = false;
    }
    if (role === "staff") {
      base.settingsManage = false;
      base.usersManage = false;
      base.approvalsDecide = false;
    }
    return base;
  };

  return {
    value: {
      admin: sanitizeRole("admin"),
      finance: sanitizeRole("finance"),
      staff: sanitizeRole("staff"),
      viewer: sanitizeRole("viewer"),
    },
  };
}

export function validateAndNormalizeEntitlements(raw: unknown): { value?: FeatureEntitlements; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Entitlements payload must be a valid object." };
  }
  const b = raw as Record<string, unknown>;
  const tier = String(b.planTier ?? DEFAULT_FEATURE_ENTITLEMENTS.planTier).trim().toUpperCase();
  if (!["STANDARD", "PROFESSIONAL", "ENTERPRISE"].includes(tier)) {
    return { error: "planTier must be STANDARD, PROFESSIONAL, or ENTERPRISE." };
  }
  const rawFeatures = (b.features && typeof b.features === "object" ? b.features : {}) as Record<string, unknown>;
  const features: Record<FeatureKey, boolean> = { ...DEFAULT_FEATURE_ENTITLEMENTS.features };
  for (const item of FEATURE_CATALOG) {
    const val = rawFeatures[item.key];
    if (typeof val === "boolean") {
      features[item.key] = val;
    }
  }
  return {
    value: {
      planTier: tier as SubscriptionTier,
      billingMode: "INTERNAL_MANAGED",
      externalBillingConnected: false,
      updatedReason: String(b.updatedReason ?? "").trim().slice(0, 240) || "Updated by administrator.",
      features,
    },
  };
}

export function validateSettingsSection(
  section: SettingsSectionKey,
  raw: unknown,
  envLabel = "production"
): { value?: unknown; error?: string } {
  switch (section) {
    case "finance":
      return validateAndNormalizeFinance(raw);
    case "transactions":
      return validateAndNormalizeTransactions(raw);
    case "display":
      return validateAndNormalizeDisplay(raw);
    case "notifications":
      return validateAndNormalizeNotifications(raw);
    case "security":
      return validateAndNormalizeSecurity(raw);
    case "system":
      return validateAndNormalizeSystem(raw, envLabel);
  }
}

export function isFeatureEntitled(
  entitlements: FeatureEntitlements | null | undefined,
  key: FeatureKey
): boolean {
  // Backward-compatible default: missing entitlement config NEVER locks existing features.
  if (!entitlements || !entitlements.features) return true;
  if (entitlements.features[key] === undefined) return true;
  return entitlements.features[key] === true;
}

export function diffSettingsObjects(
  before: Record<string, unknown>,
  after: Record<string, unknown>
): Array<{ field: string; before: unknown; after: unknown }> {
  const keys = Array.from(new Set([...Object.keys(before || {}), ...Object.keys(after || {})]));
  const changes: Array<{ field: string; before: unknown; after: unknown }> = [];
  for (const k of keys) {
    const bVal = before?.[k];
    const aVal = after?.[k];
    if (JSON.stringify(bVal) !== JSON.stringify(aVal)) {
      const redactIfHuge = (v: unknown) =>
        typeof v === "string" && v.length > 200 ? `[string:${v.length}chars]` : v;
      changes.push({ field: k, before: redactIfHuge(bVal), after: redactIfHuge(aVal) });
    }
  }
  return changes;
}
