"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  CreditCard,
  Search,
  Target,
  Users,
  X,
} from "lucide-react";
import {
  getSearchableRoutesForRole,
  resolvePermissionsForRole,
} from "@/lib/erp-nav";
import type { AccessMatrix } from "@/lib/admin-settings";
import type { BusinessLead } from "@/lib/lead-tracker";

interface SearchBooking {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  status: string;
  sell: string;
  clientCurrency?: string;
  currency?: string;
}

interface SearchParty {
  id: number;
  name: string;
  code: string;
  kind: string;
  city?: string | null;
  picName?: string | null;
}

interface SearchPayment {
  id: number;
  number: string;
  direction: string;
  description: string;
  amount: string;
  currency: string;
  transactionDate: string;
  partyId: number;
}

interface ErpGlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  bookings: SearchBooking[];
  parties: SearchParty[];
  payments: SearchPayment[];
  leads: BusinessLead[];
  partyName: (id: number | null) => string;
  formatMoney: (value: string | number, currency?: string) => string;
  userRole?: string | null;
  accessMatrix?: AccessMatrix | null;
  onNavigate: (path: string) => void;
  onOpenBooking: (bookingId: number) => void;
}

interface ResultRow {
  key: string;
  section: string;
  title: string;
  subtitle: string;
  meta?: string;
  onSelect: () => void;
}

export function ErpGlobalSearchModal({
  open,
  onClose,
  bookings,
  parties,
  payments,
  leads,
  partyName,
  formatMoney,
  userRole,
  accessMatrix,
  onNavigate,
  onOpenBooking,
}: ErpGlobalSearchModalProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const perms = useMemo(
    () => resolvePermissionsForRole(userRole, accessMatrix),
    [userRole, accessMatrix]
  );
  const routes = useMemo(
    () => getSearchableRoutesForRole(userRole, accessMatrix),
    [userRole, accessMatrix]
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const results = useMemo<ResultRow[]>(() => {
    const q = query.trim().toLowerCase();
    const out: ResultRow[] = [];

    // 1. Navigation routes
    const matchedRoutes = q
      ? routes.filter((r) => r.keywords.includes(q) || r.path.toLowerCase().includes(q))
      : routes.slice(0, 8);
    for (const r of matchedRoutes.slice(0, q ? 6 : 8)) {
      out.push({
        key: r.id,
        section: "Modules",
        title: r.label,
        subtitle: r.groupLabel,
        meta: r.path,
        onSelect: () => {
          onNavigate(r.path);
          onClose();
        },
      });
    }

    if (!q) {
      // Show a small snapshot of real recent bookings when search is empty
      if (perms.operationsRead) {
        for (const b of bookings.slice(0, 4)) {
          out.push({
            key: `bk-${b.id}`,
            section: "Recent Bookings",
            title: `${b.reference} — ${b.description}`,
            subtitle: `${b.service} · ${partyName(b.clientId)}`,
            meta: `${formatMoney(b.sell, b.clientCurrency || b.currency || "IDR")} · ${b.status}`,
            onSelect: () => {
              onOpenBooking(b.id);
              onClose();
            },
          });
        }
      }
      return out;
    }

    // 2. Bookings
    if (perms.operationsRead) {
      for (const b of bookings) {
        const pName = partyName(b.clientId).toLowerCase();
        if (
          b.reference.toLowerCase().includes(q) ||
          b.description.toLowerCase().includes(q) ||
          b.service.toLowerCase().includes(q) ||
          b.status.toLowerCase().includes(q) ||
          pName.includes(q)
        ) {
          out.push({
            key: `bk-${b.id}`,
            section: "Bookings",
            title: `${b.reference} — ${b.description}`,
            subtitle: `${b.service} · ${partyName(b.clientId)}`,
            meta: `${formatMoney(b.sell, b.clientCurrency || b.currency || "IDR")} · ${b.status}`,
            onSelect: () => {
              onOpenBooking(b.id);
              onClose();
            },
          });
          if (out.filter((x) => x.section === "Bookings").length >= 6) break;
        }
      }
    }

    // 3. CRM Parties
    if (perms.crmRead) {
      for (const p of parties) {
        if (
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          (p.city || "").toLowerCase().includes(q) ||
          (p.picName || "").toLowerCase().includes(q)
        ) {
          out.push({
            key: `pt-${p.id}`,
            section: "CRM Partners",
            title: p.name,
            subtitle: `${p.kind === "vendor" ? "Vendor" : "Client"} · ${p.code}${p.city ? ` · ${p.city}` : ""}`,
            meta: p.picName ? `PIC ${p.picName}` : undefined,
            onSelect: () => {
              onNavigate("/crm");
              onClose();
            },
          });
          if (out.filter((x) => x.section === "CRM Partners").length >= 5) break;
        }
      }
    }

    // 4. Leads
    if (perms.crmRead) {
      for (const l of leads) {
        const hay = `${l.leadCode || ""} ${l.contact || ""} ${l.company || ""} ${l.email || ""} ${l.needOffer || ""}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            key: `ld-${l.id}`,
            section: "CRM Leads",
            title: l.contact || l.company || l.leadCode || `Lead #${l.id}`,
            subtitle: `${l.leadCode || "LEAD"} · ${l.stage}${l.company ? ` · ${l.company}` : ""}`,
            meta: l.needOffer || undefined,
            onSelect: () => {
              onNavigate("/leads");
              onClose();
            },
          });
          if (out.filter((x) => x.section === "CRM Leads").length >= 4) break;
        }
      }
    }

    // 5. Payments
    if (perms.financeRead) {
      for (const pay of payments) {
        if (
          pay.number.toLowerCase().includes(q) ||
          pay.description.toLowerCase().includes(q) ||
          partyName(pay.partyId).toLowerCase().includes(q)
        ) {
          out.push({
            key: `pay-${pay.id}`,
            section: "Cash Desk",
            title: `${pay.number} — ${pay.description}`,
            subtitle: `${pay.direction === "in" ? "Pay In" : "Pay Out"} · ${partyName(pay.partyId)} · ${pay.transactionDate}`,
            meta: formatMoney(pay.amount, pay.currency),
            onSelect: () => {
              onNavigate(pay.direction === "in" ? "/payment/pay-in" : "/payment/pay-out");
              onClose();
            },
          });
          if (out.filter((x) => x.section === "Cash Desk").length >= 5) break;
        }
      }
    }

    return out;
  }, [query, routes, perms, bookings, parties, leads, payments, partyName, formatMoney, onNavigate, onOpenBooking, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => Math.min(Math.max(results.length - 1, 0), i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && results[activeIndex]) {
        e.preventDefault();
        results[activeIndex].onSelect();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, results, activeIndex, onClose]);

  if (!open) return null;

  const sectionIcon = (sec: string) => {
    if (sec === "Bookings" || sec === "Recent Bookings") return <CalendarDays size={15} />;
    if (sec === "CRM Partners") return <Users size={15} />;
    if (sec === "CRM Leads") return <Target size={15} />;
    if (sec === "Cash Desk") return <CreditCard size={15} />;
    return <ArrowRight size={15} />;
  };

  let lastSection = "";

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-[#0A1628]/55 px-4 pt-[10vh] backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Global ERP search"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#0F1E36]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700/80">
          <Search size={18} className="shrink-0 text-slate-400 dark:text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bookings, partners, leads, payments, or ERP modules..."
            className="w-full border-0 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close global search"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5A00] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto py-2">
          {results.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No matches for &ldquo;{query}&rdquo;</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try a booking reference, partner name, payment number, or module such as Visa, Hotel, or Ledger.
              </p>
            </div>
          ) : (
            results.map((item, idx) => {
              const showHeader = item.section !== lastSection;
              lastSection = item.section;
              const isActive = idx === activeIndex;
              return (
                <div key={item.key}>
                  {showHeader && (
                    <div className="px-4 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 dark:text-slate-500">
                      {item.section}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.onSelect}
                    className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                      isActive
                        ? "bg-[#FFF2EA] text-[#0A1628] dark:bg-[#FF5A00]/18 dark:text-white"
                        : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70"
                    }`}
                  >
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        isActive
                          ? "bg-[#FF5A00] text-white"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {sectionIcon(item.section)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{item.subtitle}</span>
                    </span>
                    {item.meta && (
                      <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        {item.meta}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-700/80 dark:bg-[#0A1628] dark:text-slate-400">
          <span>Use Up/Down to select · Enter to open · Esc to close</span>
          <span className="font-mono tabular-nums">{results.length} results</span>
        </div>
      </div>
    </div>
  );
}
