import type { ManagementReportSectionKey } from "./management-reports.ts";

export type ReportDomainKey =
  | "financial"
  | "sales"
  | "operations"
  | "arap"
  | "cashdesk"
  | "tax"
  | "audit";

export type ReportDatePreset = "LAST_30" | "THIS_MONTH" | "YTD" | "ALL";

export interface ReportDomainDefinition {
  key: ReportDomainKey;
  label: string;
  shortLabel: string;
  description: string;
  internalOnly: boolean;
  adminOnly?: boolean;
  sections: ManagementReportSectionKey[];
  placeholderStep?: string;
}

export const REPORT_DOMAINS: readonly ReportDomainDefinition[] = [
  {
    key: "sales",
    label: "Sales & Booking",
    shortLabel: "Sales",
    description: "Executive KPIs, booking profitability, customer, B2B agent, and vendor performance.",
    internalOnly: false,
    sections: ["executive", "bookings", "customers", "agents", "vendors"],
  },
  {
    key: "financial",
    label: "Financial Reports",
    shortLabel: "Financial",
    description: "Posted General Ledger P&L, Trial Balance, Balance Sheet, cashflow statement, FX, and Source vs GL reconciliation.",
    internalOnly: true,
    sections: ["revenue-hpp", "profitability", "trial-balance", "balance-sheet", "cashflow", "fx", "gl-recon"],
  },
  {
    key: "operations",
    label: "Travel Operations",
    shortLabel: "Operations",
    description: "Umrah groups, flights, buses, hotel stays, visa applications, Ziarat, and vouchers.",
    internalOnly: true,
    sections: ["hotel-visa", "operations"],
  },
  {
    key: "arap",
    label: "Receivables & Payables",
    shortLabel: "AR / AP",
    description: "Accounts receivable and accounts payable aging buckets, overdue tracking, and party drill-down.",
    internalOnly: true,
    sections: ["aging"],
  },
  {
    key: "cashdesk",
    label: "Cash Desk",
    shortLabel: "Cash Desk",
    description: "Cash & bank GL vs payment ledger balances, remittance clearing, and transfer fees.",
    internalOnly: true,
    sections: ["cash-bank", "remittance"],
  },
  {
    key: "tax",
    label: "Tax Reports",
    shortLabel: "Tax",
    description: "HHR Saudi ticket VAT summary and NPWP / Tax ID completeness audit (Indonesian PPN/PPh/e-Faktur omitted until COA tax accounts exist).",
    internalOnly: true,
    sections: ["hhr-vat", "tax-id-audit"],
  },
  {
    key: "audit",
    label: "Audit Reports",
    shortLabel: "Audit",
    description: "Unified accounting, HHR, Travel Docs, settings, and backup verification audit trails (Admin only).",
    internalOnly: true,
    adminOnly: true,
    sections: [],
  },
] as const;

export function getVisibleReportDomains(
  canViewInternal: boolean,
  isAdmin: boolean = canViewInternal
): ReportDomainDefinition[] {
  return REPORT_DOMAINS.filter((d) => {
    if (d.adminOnly && !isAdmin) return false;
    if (d.internalOnly && !canViewInternal) return false;
    return true;
  });
}

export function getDomainForSection(section: ManagementReportSectionKey): ReportDomainKey {
  const match = REPORT_DOMAINS.find((d) => d.sections.includes(section));
  return match ? match.key : "sales";
}

export function paginateRows<T>(
  rows: readonly T[],
  requestedPage: number,
  pageSize: number
): {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
} {
  const safeSize = Math.max(1, Math.min(200, Math.floor(pageSize) || 25));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const page = Math.max(1, Math.min(totalPages, Math.floor(requestedPage) || 1));
  const start = (page - 1) * safeSize;
  const items = rows.slice(start, start + safeSize);
  return {
    items,
    page,
    pageSize: safeSize,
    total,
    totalPages,
    startIndex: total === 0 ? 0 : start + 1,
    endIndex: Math.min(total, start + items.length),
  };
}

export function resolveReportDatePreset(
  preset: ReportDatePreset,
  todayIso?: string
): { fromDate: string; toDate: string } {
  const today =
    todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
      ? todayIso
      : new Date().toISOString().slice(0, 10);

  if (preset === "THIS_MONTH") {
    return { fromDate: `${today.slice(0, 7)}-01`, toDate: today };
  }
  if (preset === "LAST_30") {
    const dt = new Date(`${today}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - 29);
    return { fromDate: dt.toISOString().slice(0, 10), toDate: today };
  }
  if (preset === "ALL") {
    return { fromDate: "2020-01-01", toDate: today };
  }
  // YTD
  return { fromDate: `${today.slice(0, 4)}-01-01`, toDate: today };
}

export function matchesSearchTerm(query: string, values: Array<string | number | null | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return values.some((v) => v != null && String(v).toLowerCase().includes(q));
}
