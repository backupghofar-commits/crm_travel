import {
  LayoutDashboard,
  Users,
  Plane,
  Stamp,
  MapPin,
  Wallet,
  Layers,
  Settings2,
  FileBarChart2,
  HardDrive,
  Target,
  FileText,
  CalendarDays,
  Hotel,
  BusFront,
  TrainFront,
  QrCode,
  ScanLine,
  Smartphone,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Bot,
  BarChart3,
  TrendingUp,
  ShieldCheck,
  Building2,
  Compass,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import {
  DEFAULT_ACCESS_MATRIX,
  type AccessMatrix,
  type RoleModulePermission,
} from "./admin-settings.ts";

export type ErpGroupId =
  | "management"
  | "crm-sales"
  | "travel-ops"
  | "umrah"
  | "ziarat"
  | "cash-desk"
  | "accounting"
  | "settings";

export interface ErpNavChild {
  id: string;
  path: string;
  label: string;
  icon: LucideIcon;
  pages: string[];
  keywords?: string[];
  /** Optional nested sub-items rendered beneath active/parent module (e.g. HHR tools) */
  subItems?: Array<{
    id: string;
    path: string;
    label: string;
    icon: LucideIcon;
    pages: string[];
    keywords?: string[];
  }>;
}

export interface ErpNavGroup {
  id: ErpGroupId;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  defaultPath: string;
  description: string;
  items: ErpNavChild[];
}

/**
 * Unified 8-domain ERP navigation mapping every existing TAMIMA route exactly once
 * (zero duplicate pages, all original URLs preserved verbatim).
 */
export const ERP_NAV_GROUPS: ErpNavGroup[] = [
  {
    id: "management",
    label: "Management",
    shortLabel: "Manage",
    icon: LayoutDashboard,
    defaultPath: "/dashboard",
    description: "Executive KPIs, analytics, reports, and document vault.",
    items: [
      {
        id: "dashboard",
        path: "/dashboard",
        label: "Overview Dashboard",
        icon: LayoutDashboard,
        pages: ["dashboard"],
        keywords: ["home", "kpi", "analytics", "classic", "summary", "ringkasan"],
      },
      {
        id: "calendar",
        path: "/calendar",
        label: "Live Calendar & Today",
        icon: CalendarDays,
        pages: ["calendar"],
        keywords: ["kalender", "active today", "booking hari ini", "jadwal", "jam dunia", "world clock", "timezone"],
      },
      {
        id: "analytics",
        path: "/analytics",
        label: "Management Analytics",
        icon: BarChart3,
        pages: ["analytics"],
        keywords: ["executive", "profitability", "aging", "fx", "remittance", "hotel", "visa", "operations", "kpi", "laporan manajemen"],
      },
      {
        id: "approvals",
        path: "/approvals",
        label: "Approvals & AI/OCR",
        icon: ShieldCheck,
        pages: ["approvals"],
        keywords: ["approval", "ocr", "qr", "passport", "invoice scan", "receipt scan", "assistant", "audit"],
      },
      {
        id: "reports",
        path: "/reports",
        label: "Reports & Statements",
        icon: FileBarChart2,
        pages: ["reports"],
        keywords: ["statement", "soa", "pnl", "laporan", "export"],
      },
      {
        id: "storage",
        path: "/storage",
        label: "Document Vault",
        icon: HardDrive,
        pages: ["storage"],
        keywords: ["ruang penyimpanan", "storage", "passport", "manifest", "upload", "vault"],
      },
    ],
  },
  {
    id: "crm-sales",
    label: "CRM & Sales",
    shortLabel: "CRM",
    icon: Users,
    defaultPath: "/crm",
    description: "Partners, agents, vendors, leads, and sales invoicing.",
    items: [
      {
        id: "crm",
        path: "/crm",
        label: "Clients & Vendors",
        icon: Users,
        pages: ["crm"],
        keywords: ["agent", "partner", "supplier", "vendor", "client", "kontak"],
      },
      {
        id: "leads",
        path: "/leads",
        label: "Lead Tracker",
        icon: Target,
        pages: ["leads"],
        keywords: ["sales", "pipeline", "prospek", "follow up", "inquiry"],
      },
      {
        id: "invoice",
        path: "/invoice",
        label: "Invoices & Docs",
        icon: FileText,
        pages: ["invoice"],
        keywords: ["tagihan", "cl", "confirmation letter", "voucher", "kwitansi", "receipt"],
      },
    ],
  },
  {
    id: "travel-ops",
    label: "Travel Operations",
    shortLabel: "Ops",
    icon: Plane,
    defaultPath: "/bookings",
    description: "Bookings, flights, hotels, vehicles, and Haramain rail.",
    items: [
      {
        id: "bookings",
        path: "/bookings",
        label: "All Bookings",
        icon: CalendarDays,
        pages: ["bookings"],
        keywords: ["reservasi", "order", "master import", "manifest"],
      },
      {
        id: "ticket",
        path: "/ticket",
        label: "Flights & Tickets",
        icon: Plane,
        pages: [
          "ticket",
          "boarding-pass",
          "hhr-import",
          "hhr-tickets",
          "hhr-booking",
          "hhr-passenger",
          "hhr-ticket-list",
          "hhr-scan",
          "hhr-history",
        ],
        keywords: ["airline", "pesawat", "pnr", "flight", "hhr", "qr", "boarding pass"],
        subItems: [
          {
            id: "boarding-pass",
            path: "/ticket/boarding-pass",
            label: "Boarding Pass Mobile",
            icon: Smartphone,
            pages: ["boarding-pass"],
            keywords: ["mobile pass", "airline pass"],
          },
          {
            id: "hhr-import",
            path: "/ticket/hhr",
            label: "HHR Import",
            icon: TrainFront,
            pages: ["hhr-import"],
            keywords: ["kereta cepat", "upload hhr", "pdf hhr"],
          },
          {
            id: "hhr-tickets",
            path: "/ticket/hhr-tickets",
            label: "HHR Ticket View",
            icon: QrCode,
            pages: ["hhr-tickets"],
            keywords: ["qr", "tiket hhr"],
          },
          {
            id: "hhr-booking",
            path: "/ticket/hhr-booking",
            label: "HHR Booking",
            icon: CalendarDays,
            pages: ["hhr-booking"],
          },
          {
            id: "hhr-passenger",
            path: "/ticket/hhr-passenger",
            label: "HHR Passenger",
            icon: Users,
            pages: ["hhr-passenger"],
          },
          {
            id: "hhr-ticket-list",
            path: "/ticket/hhr-ticket-list",
            label: "HHR Ticket List",
            icon: FileText,
            pages: ["hhr-ticket-list"],
          },
          {
            id: "hhr-scan",
            path: "/ticket/hhr-scan",
            label: "QR Scanner",
            icon: ScanLine,
            pages: ["hhr-scan"],
            keywords: ["scan", "gate", "validasi"],
          },
          {
            id: "hhr-history",
            path: "/ticket/hhr-history",
            label: "Scan History",
            icon: FileBarChart2,
            pages: ["hhr-history"],
            keywords: ["audit hhr", "riwayat scan"],
          },
        ],
      },
      {
        id: "hotel",
        path: "/hotel",
        label: "Hotels",
        icon: Hotel,
        pages: ["hotel"],
        keywords: ["makkah", "madinah", "room", "kamar", "villa", "accommodation"],
      },
      {
        id: "vehicle",
        path: "/vehicle",
        label: "Vehicles & Fleet",
        icon: BusFront,
        pages: ["vehicle", "vehicle-boarding-pass"],
        keywords: ["bus", "transport", "transfer", "pickup", "armada"],
        subItems: [
          {
            id: "vehicle-boarding-pass",
            path: "/vehicle/boarding-pass",
            label: "Vehicle Pass Mobile",
            icon: Smartphone,
            pages: ["vehicle-boarding-pass"],
          },
        ],
      },
      {
        id: "haramain",
        path: "/haramain",
        label: "Haramain Rail",
        icon: TrainFront,
        pages: ["haramain", "haramain-boarding-pass"],
        keywords: ["train", "kereta", "hhr booking", "station"],
        subItems: [
          {
            id: "haramain-boarding-pass",
            path: "/haramain/boarding-pass",
            label: "Train Pass Mobile",
            icon: Smartphone,
            pages: ["haramain-boarding-pass"],
          },
        ],
      },
    ],
  },
  {
    id: "umrah",
    label: "Umrah",
    shortLabel: "Umrah",
    icon: Stamp,
    defaultPath: "/umrah",
    description: "Umrah groups, jamaah manifest, airport/hotel desk, rooms, buses, shirkas, and visa processing.",
    items: [
      {
        id: "umrah-ops",
        path: "/umrah",
        label: "Umrah Operations",
        icon: Compass,
        pages: ["umrah"],
        keywords: [
          "umrah",
          "group",
          "jamaah",
          "manifest",
          "airport",
          "hotel desk",
          "room planner",
          "bus",
          "shirka",
          "check in",
          "check out",
        ],
      },
      {
        id: "visa",
        path: "/visa",
        label: "Visa Processing",
        icon: Stamp,
        pages: ["visa"],
        keywords: ["umrah visa", "paspor", "tasreh", "visa booking"],
      },
      {
        id: "visa-paket-info",
        path: "/visa/paket-info",
        label: "Paket Info & Itinerary",
        icon: FileText,
        pages: ["visa-paket-info", "visa-form-paket", "visa-form-itinerary"],
        keywords: [
          "paket info",
          "itinerary",
          "visa umroh",
          "agenda jamaah",
          "standalone",
          "dokumen visa",
          "form paket info",
          "form itinerary",
        ],
        subItems: [
          {
            id: "visa-form-paket",
            path: "/visa/paket-info/form-paket",
            label: "Form Paket Info",
            icon: FileText,
            pages: ["visa-form-paket"],
            keywords: ["form paket info", "syarat visa", "standalone"],
          },
          {
            id: "visa-form-itinerary",
            path: "/visa/paket-info/form-itinerary",
            label: "Form Itinerary",
            icon: CalendarDays,
            pages: ["visa-form-itinerary"],
            keywords: ["form itinerary", "jadwal agenda", "jamaah"],
          },
        ],
      },
      {
        id: "la-b2b",
        path: "/la-b2b",
        label: "LA B2B Packages",
        icon: Layers,
        pages: ["la-b2b", "la-b2b-boarding-pass"],
        keywords: ["land arrangement", "b2b", "umrah package", "handling"],
        subItems: [
          {
            id: "la-b2b-boarding-pass",
            path: "/la-b2b/boarding-pass",
            label: "Route Pass Mobile",
            icon: Smartphone,
            pages: ["la-b2b-boarding-pass"],
          },
        ],
      },
    ],
  },
  {
    id: "ziarat",
    label: "Ziarat",
    shortLabel: "Ziarat",
    icon: MapPin,
    defaultPath: "/travel-docs",
    description: "Ziarat packages, service catalog, departures, visa processing, versioned documents, and vouchers.",
    items: [
      {
        id: "travel-docs",
        path: "/travel-docs",
        label: "Ziarat, Visa & Docs",
        icon: FileText,
        pages: ["travel-docs"],
        keywords: [
          "ziarat",
          "packages",
          "service catalog",
          "departures",
          "visa application",
          "visa documents",
          "voucher",
          "confirmation",
          "expiry",
          "audit",
          "shirka",
        ],
      },
      {
        id: "other",
        path: "/other",
        label: "Ziarat & City Tour",
        icon: MapPin,
        pages: ["other", "city-tour", "other-boarding-pass"],
        keywords: ["ziarah", "city tour", "other", "thaif", "handling", "custom"],
        subItems: [
          {
            id: "other-boarding-pass",
            path: "/other/boarding-pass",
            label: "Route Pass Mobile",
            icon: Smartphone,
            pages: ["other-boarding-pass"],
          },
        ],
      },
    ],
  },
  {
    id: "cash-desk",
    label: "Cash Desk",
    shortLabel: "Cash",
    icon: Wallet,
    defaultPath: "/cash-desk",
    description: "Receipts, payments, daybook, cashbook, bankbook, AR recovery, payables, and remittance clearing.",
    items: [
      {
        id: "cash-desk",
        path: "/cash-desk",
        label: "Cash Desk Hub",
        icon: Wallet,
        pages: ["cash-desk"],
        keywords: ["cashbook", "bankbook", "daybook", "receivables", "ar recovery", "payables", "remittance clearing", "aging"],
      },
      {
        id: "refund-saldo",
        path: "/refund-saldo",
        label: "Refund & Saldo",
        icon: RotateCcw,
        pages: ["refund-saldo"],
        keywords: ["refund", "saldo", "deposit", "customer advance", "2200", "1110", "1120", "2110", "ledger", "rfnd", "pengembalian dana"],
      },
      {
        id: "payment",
        path: "/payment",
        label: "Payment Overview",
        icon: BarChart3,
        pages: ["payment"],
        keywords: ["cashflow", "kas", "bank", "saldo", "transaksi"],
      },
      {
        id: "pay-in",
        path: "/payment/pay-in",
        label: "Pay In (Receipts)",
        icon: ArrowDownLeft,
        pages: ["pay-in"],
        keywords: ["terima pembayaran", "client payment", "deposit", "masuk"],
      },
      {
        id: "pay-out",
        path: "/payment/pay-out",
        label: "Pay Out (Payouts)",
        icon: ArrowUpRight,
        pages: ["pay-out"],
        keywords: ["bayar vendor", "disbursement", "keluar", "biaya admin"],
      },
      {
        id: "remittance",
        path: "/remittance",
        label: "Remittance",
        icon: ArrowLeftRight,
        pages: ["remittance"],
        keywords: ["riyal", "sar", "cash delivery", "penukaran", "saudi"],
      },
      {
        id: "assistant",
        path: "/payment/assistant",
        label: "Payment Assistant",
        icon: Bot,
        pages: ["assistant"],
        keywords: ["chat", "bayar_client", "bayar_vendor", "approval"],
      },
    ],
  },
  {
    id: "accounting",
    label: "Accounting",
    shortLabel: "Ledger",
    icon: Layers,
    defaultPath: "/payment/accounting",
    description: "General ledger, P&L, fee ledger, COA, and financial reports.",
    items: [
      {
        id: "accounting",
        path: "/payment/accounting",
        label: "Accounting & GL",
        icon: Layers,
        pages: ["accounting"],
        keywords: ["jurnal", "neraca", "trial balance", "bank recon", "fx"],
      },
      {
        id: "profit-loss",
        path: "/payment/profit-loss",
        label: "Profit & Loss",
        icon: TrendingUp,
        pages: ["profit-loss"],
        keywords: ["laba rugi", "margin", "revenue", "hpp"],
      },
      {
        id: "fee-ledger",
        path: "/payment/fee-ledger",
        label: "Fee Ledger",
        icon: ShieldCheck,
        pages: ["fee-ledger"],
        keywords: ["biaya admin", "bank fee", "cadm", "charge"],
      },
      {
        id: "accounts",
        path: "/payment/accounts",
        label: "Chart of Account",
        icon: Building2,
        pages: ["accounts"],
        keywords: ["coa", "akun", "asset", "expense", "liability"],
      },
      {
        id: "report",
        path: "/payment/report",
        label: "Financial Report",
        icon: FileBarChart2,
        pages: ["report"],
        keywords: ["statement", "client", "vendor", "internal", "audit"],
      },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    shortLabel: "Settings",
    icon: Settings2,
    defaultPath: "/settings",
    description: "Company profile, policies, security, users, access matrix, entitlements, and backup.",
    items: [
      {
        id: "settings",
        path: "/settings",
        label: "Workspace Settings",
        icon: Settings2,
        pages: ["settings"],
        keywords: [
          "profil",
          "logo",
          "backup",
          "hotel master",
          "visa",
          "android",
          "pwa",
          "finance settings",
          "transaction settings",
          "display",
          "notifications",
          "security",
          "system",
          "users",
          "roles",
          "permissions",
          "access management",
          "subscription",
          "entitlements",
          "audit log",
          "live clock",
          "jam dunia",
          "world clock",
          "multi negara",
          "timezone",
          "live calendar",
          "kalender",
        ],
      },
    ],
  },
];

export interface ActiveNavLocation {
  group: ErpNavGroup;
  item: ErpNavChild;
  subLabel?: string;
}

export function resolveActiveNav(page: string): ActiveNavLocation {
  for (const group of ERP_NAV_GROUPS) {
    for (const item of group.items) {
      if (item.subItems) {
        const sub = item.subItems.find((s) => s.pages.includes(page));
        if (sub) {
          return { group, item, subLabel: sub.label };
        }
      }
      if (item.pages.includes(page)) {
        return { group, item };
      }
    }
  }
  return {
    group: ERP_NAV_GROUPS[0],
    item: ERP_NAV_GROUPS[0].items[0],
  };
}

export interface SearchableRouteEntry {
  id: string;
  groupLabel: string;
  label: string;
  path: string;
  keywords: string;
  icon: LucideIcon;
}

export function getAllSearchableRoutes(): SearchableRouteEntry[] {
  const entries: SearchableRouteEntry[] = [];
  for (const group of ERP_NAV_GROUPS) {
    for (const item of group.items) {
      entries.push({
        id: `route-${item.id}`,
        groupLabel: group.label,
        label: item.label,
        path: item.path,
        keywords: `${group.label} ${item.label} ${(item.keywords || []).join(" ")}`.toLowerCase(),
        icon: item.icon,
      });
      if (item.subItems) {
        for (const sub of item.subItems) {
          entries.push({
            id: `route-${sub.id}`,
            groupLabel: `${group.label} / ${item.label}`,
            label: sub.label,
            path: sub.path,
            keywords: `${group.label} ${item.label} ${sub.label} ${(sub.keywords || []).join(" ")}`.toLowerCase(),
            icon: sub.icon,
          });
        }
      }
    }
  }
  return entries;
}

export type AccessRoleKey = keyof AccessMatrix;

/** Normalize arbitrary role string into a least-privilege AccessMatrix role key. */
export function normalizeNavRole(role?: string | null): AccessRoleKey {
  const r = String(role || "").trim().toLowerCase();
  if (r === "admin" || r === "finance" || r === "staff" || r === "viewer") {
    return r;
  }
  return "viewer";
}

/** Resolve effective module permissions for a role using live matrix or safe defaults. */
export function resolvePermissionsForRole(
  role?: string | null,
  matrix?: AccessMatrix | null
): RoleModulePermission {
  const key = normalizeNavRole(role);
  const candidate = matrix?.[key];
  if (candidate) return candidate;
  return DEFAULT_ACCESS_MATRIX[key];
}

/**
 * Determine whether a role may see and navigate to a sidebar item.
 * Mirrors DEFAULT_ACCESS_MATRIX and authoritative backend guards without
 * weakening backend enforcement.
 */
export function canRoleAccessNavItem(
  groupId: ErpGroupId,
  itemId: string,
  role?: string | null,
  matrix?: AccessMatrix | null
): boolean {
  const r = normalizeNavRole(role);
  const perms = resolvePermissionsForRole(r, matrix);

  if (groupId === "management") {
    if (itemId === "dashboard" || itemId === "calendar") return perms.dashboard || perms.operationsRead;
    if (itemId === "analytics") return perms.financeRead;
    if (itemId === "reports") return perms.financeRead;
    if (itemId === "storage") return perms.operationsRead;
    if (itemId === "approvals") {
      return perms.dashboard || perms.operationsRead || perms.financeRead || perms.approvalsDecide;
    }
    return perms.dashboard;
  }

  if (groupId === "crm-sales") {
    if (itemId === "invoice") return perms.crmRead || perms.operationsRead;
    return perms.crmRead;
  }

  if (groupId === "travel-ops" || groupId === "umrah" || groupId === "ziarat") {
    return perms.operationsRead;
  }

  if (groupId === "cash-desk" || groupId === "accounting") {
    return perms.financeRead;
  }

  if (groupId === "settings") {
    // Admin always manages settings; finance may update standard workspace/finance sections.
    return r === "admin" || perms.settingsManage || perms.financeWrite;
  }

  return false;
}

/** Filter the 8-domain sidebar structure to items the role may access. */
export function filterNavGroupsForRole(
  groups: ErpNavGroup[],
  role?: string | null,
  matrix?: AccessMatrix | null
): ErpNavGroup[] {
  const out: ErpNavGroup[] = [];
  for (const group of groups) {
    const items = group.items.filter((item) =>
      canRoleAccessNavItem(group.id, item.id, role, matrix)
    );
    if (!items.length) continue;
    const defaultAllowed = items.some((i) => i.path === group.defaultPath);
    out.push({
      ...group,
      defaultPath: defaultAllowed ? group.defaultPath : items[0].path,
      items,
    });
  }
  return out;
}

/** Check direct-URL page access against the effective Access Matrix. */
export function canRoleAccessPage(
  page: string,
  role?: string | null,
  matrix?: AccessMatrix | null
): boolean {
  const normalized = page === "city-tour" ? "other" : page;
  // Known aliases outside primary group paths
  if (normalized === "reports") {
    return canRoleAccessNavItem("management", "reports", role, matrix);
  }
  if (normalized === "accounts") {
    return canRoleAccessNavItem("accounting", "accounts", role, matrix);
  }
  const loc = resolveActiveNav(normalized);
  // If page didn't match any nav entry, fall back to dashboard visibility
  const matched = loc.group.items.some(
    (item) =>
      item.pages.includes(normalized) ||
      Boolean(item.subItems?.some((s) => s.pages.includes(normalized)))
  );
  if (!matched) {
    return resolvePermissionsForRole(role, matrix).dashboard;
  }
  return canRoleAccessNavItem(loc.group.id, loc.item.id, role, matrix);
}

/** Role-filtered command search entries aligned with sidebar visibility. */
export function getSearchableRoutesForRole(
  role?: string | null,
  matrix?: AccessMatrix | null
): SearchableRouteEntry[] {
  const groups = filterNavGroupsForRole(ERP_NAV_GROUPS, role, matrix);
  const entries: SearchableRouteEntry[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      entries.push({
        id: `route-${item.id}`,
        groupLabel: group.label,
        label: item.label,
        path: item.path,
        keywords: `${group.label} ${item.label} ${(item.keywords || []).join(" ")}`.toLowerCase(),
        icon: item.icon,
      });
      if (item.subItems) {
        for (const sub of item.subItems) {
          entries.push({
            id: `route-${sub.id}`,
            groupLabel: `${group.label} / ${item.label}`,
            label: sub.label,
            path: sub.path,
            keywords: `${group.label} ${item.label} ${sub.label} ${(sub.keywords || []).join(" ")}`.toLowerCase(),
            icon: sub.icon,
          });
        }
      }
    }
  }
  return entries;
}

/** Align individual /settings tabs with authoritative backend guards. */
export function canRoleAccessSettingsTab(
  tab: string,
  role?: string | null,
  matrix?: AccessMatrix | null
): boolean {
  const r = normalizeNavRole(role);
  const perms = resolvePermissionsForRole(r, matrix);
  if (tab === "new-company") return r === "admin";
  if (tab === "access") return r === "admin" || perms.usersManage;
  if (tab === "accounts") return perms.financeRead;
  return r === "admin" || perms.settingsManage || perms.financeWrite;
}

export const VALID_TRAVEL_DOCS_TABS = [
  "overview",
  "packages",
  "catalog",
  "departures",
  "visas",
  "documents",
  "providers",
  "vouchers",
  "audit",
] as const;

export type TravelDocsTabKey = (typeof VALID_TRAVEL_DOCS_TABS)[number];

/** Safely validate ?tab= deep-link parameter for /travel-docs. */
export function parseTravelDocsTab(raw?: string | null): TravelDocsTabKey {
  const val = String(raw || "").trim().toLowerCase();
  if ((VALID_TRAVEL_DOCS_TABS as readonly string[]).includes(val)) {
    return val as TravelDocsTabKey;
  }
  return "overview";
}

