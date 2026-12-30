export const LEAD_SOURCES = [
  "Website",
  "Referral",
  "Email",
  "Phone",
  "LinkedIn",
  "Social Media",
  "Event",
  "Partner",
  "Other",
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STAGES = [
  "New",
  "Contacted",
  "Qualified",
  "Proposal",
  "Negotiation",
  "Won",
  "Lost",
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_PRIORITIES = ["High", "Medium", "Low"] as const;

export type LeadPriority = (typeof LEAD_PRIORITIES)[number];

export const LEAD_CURRENCIES = ["IDR", "SAR", "USD", "SGD", "MYR", "EUR", "AED"] as const;

export type LeadCurrency = (typeof LEAD_CURRENCIES)[number] | string;

export interface BusinessLead {
  id: number;
  leadCode: string | null;
  addedDate: string | null;
  contact: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: string;
  needOffer: string;
  value: string | number;
  ccy: string;
  stage: string;
  priority: string;
  lastContact: string | null;
  nextDate: string | null;
  nextStep: string | null;
  owner: string | null;
  notes: string | null;
  convertedPartyId: number | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export type LeadAlertCode =
  | "OVERDUE"
  | "DUE_TODAY"
  | "NEEDS_PLAN"
  | "NO_NEXT_DATE"
  | "NO_NEXT_STEP"
  | "STALE"
  | "ON_TRACK"
  | "CLOSED_WON"
  | "CLOSED_LOST";

export type LeadAlertTone = "danger" | "warning" | "success" | "neutral";

export interface LeadAlertResult {
  code: LeadAlertCode;
  label: string;
  shortLabel: string;
  tone: LeadAlertTone;
  detail: string;
  requiresAction: boolean;
}

export const LEAD_COMPACT_HEADERS = [
  "ID",
  "Added",
  "Contact",
  "Company",
  "Email",
  "Phone",
  "Source",
  "Need / Offer",
  "Value",
  "CCY",
  "Stage",
  "Priority",
  "Last Contact",
  "Next Date",
  "Next Step",
  "Owner",
  "Notes",
  "Age (days)",
  "Alert",
] as const;

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidYmd(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (!YMD_RE.test(v)) return false;
  const parsed = Date.parse(`${v}T12:00:00Z`);
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === v;
}

export function diffCalendarDays(fromYmd: string, toYmd: string): number | null {
  if (!isValidYmd(fromYmd) || !isValidYmd(toYmd)) return null;
  const fromMs = Date.parse(`${fromYmd}T12:00:00Z`);
  const toMs = Date.parse(`${toYmd}T12:00:00Z`);
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Formula-driven Age (days):
 * Calculated strictly from Added date relative to today's date (clamped >= 0).
 * Returns null if Added date is blank.
 */
export function computeLeadAgeDays(
  addedDate: string | null | undefined,
  referenceDateYmd: string
): number | null {
  if (!isValidYmd(addedDate) || !isValidYmd(referenceDateYmd)) {
    return null;
  }
  const diff = diffCalendarDays(addedDate, referenceDateYmd);
  if (diff === null) return null;
  return Math.max(0, diff);
}

export function isClosedLeadStage(stage: string | null | undefined): boolean {
  const s = String(stage || "").trim().toLowerCase();
  return s === "won" || s === "lost";
}

/**
 * Formula-driven Alert column:
 * Derived strictly from Stage, Next Date, Next Step, Last Contact, and Added date.
 * Never manually edited or typed over.
 */
export function computeLeadAlert(
  lead: Pick<BusinessLead, "stage" | "addedDate" | "lastContact" | "nextDate" | "nextStep">,
  referenceDateYmd: string
): LeadAlertResult {
  const stageNorm = String(lead.stage || "New").trim();
  if (stageNorm === "Won") {
    return {
      code: "CLOSED_WON",
      label: "Closed — Won",
      shortLabel: "Won",
      tone: "success",
      detail: "Opportunity closed and won.",
      requiresAction: false,
    };
  }
  if (stageNorm === "Lost") {
    return {
      code: "CLOSED_LOST",
      label: "Closed — Lost",
      shortLabel: "Lost",
      tone: "neutral",
      detail: "Opportunity closed as lost.",
      requiresAction: false,
    };
  }

  const nextDate = isValidYmd(lead.nextDate) ? lead.nextDate : null;
  const nextStep = String(lead.nextStep || "").trim();
  const lastContact = isValidYmd(lead.lastContact) ? lead.lastContact : null;
  const addedDate = isValidYmd(lead.addedDate) ? lead.addedDate : null;

  if (nextDate && isValidYmd(referenceDateYmd)) {
    const delta = diffCalendarDays(nextDate, referenceDateYmd);
    if (delta !== null && delta > 0) {
      return {
        code: "OVERDUE",
        label: `Overdue (${delta}d)`,
        shortLabel: `Overdue ${delta}d`,
        tone: "danger",
        detail: `Follow-up date (${nextDate}) passed ${delta} day${delta === 1 ? "" : "s"} ago.`,
        requiresAction: true,
      };
    }
    if (delta === 0) {
      return {
        code: "DUE_TODAY",
        label: "Due Today",
        shortLabel: "Due Today",
        tone: "warning",
        detail: nextStep ? `Follow up today: ${nextStep}` : "Follow-up scheduled for today.",
        requiresAction: true,
      };
    }
  }

  if (!nextDate && !nextStep) {
    return {
      code: "NEEDS_PLAN",
      label: "Set Date & Step",
      shortLabel: "Needs Plan",
      tone: "warning",
      detail: "Add a Next Date and Next Step for manual follow-up review.",
      requiresAction: true,
    };
  }

  if (!nextDate) {
    return {
      code: "NO_NEXT_DATE",
      label: "Set Next Date",
      shortLabel: "No Date",
      tone: "warning",
      detail: "Assign a target Next Date for follow-up.",
      requiresAction: true,
    };
  }

  if (!nextStep) {
    return {
      code: "NO_NEXT_STEP",
      label: "Set Next Step",
      shortLabel: "No Step",
      tone: "warning",
      detail: "Record the intended action in Next Step.",
      requiresAction: true,
    };
  }

  const anchorDate = lastContact || addedDate;
  if (anchorDate && isValidYmd(referenceDateYmd)) {
    const daysSinceTouch = diffCalendarDays(anchorDate, referenceDateYmd);
    if (daysSinceTouch !== null && daysSinceTouch >= 14) {
      return {
        code: "STALE",
        label: `Quiet ${daysSinceTouch}d`,
        shortLabel: `Quiet ${daysSinceTouch}d`,
        tone: "warning",
        detail: `No logged contact for ${daysSinceTouch} days (since ${anchorDate}).`,
        requiresAction: true,
      };
    }
  }

  return {
    code: "ON_TRACK",
    label: "On Track",
    shortLabel: "On Track",
    tone: "success",
    detail: `Scheduled for ${nextDate}: ${nextStep}`,
    requiresAction: false,
  };
}

export interface LeadCcySummary {
  ccy: string;
  openCount: number;
  openValue: number;
  totalCount: number;
  totalValue: number;
}

export interface LeadDashboardSummary {
  totalRecords: number;
  countedRecords: number; // Strictly records that have an Added date
  missingAddedCount: number;
  openCount: number;
  wonCount: number;
  lostCount: number;
  qualifiedCount: number;
  overdueCount: number;
  dueTodayCount: number;
  needsPlanCount: number;
  staleCount: number;
  actionRequiredCount: number;
  stageCounts: Record<LeadStage, number>;
  priorityCounts: Record<LeadPriority, number>;
  ccyBreakdown: LeadCcySummary[];
  activeCcy: string;
  activeCcyOpenValue: number;
  activeCcyOpenCount: number;
  activeCcyTotalValue: number;
  activeCcyWonValue: number;
}

/**
 * Dashboard metrics strictly follow the specification rules:
 * - Dashboard counts records that have an Added date (`ID` is optional and not required).
 * - Value estimates never convert across currencies; totals are grouped per single CCY.
 */
export function summarizeLeadDashboard(
  leads: BusinessLead[],
  preferredCcy: string,
  referenceDateYmd: string
): LeadDashboardSummary {
  const stageCounts: Record<LeadStage, number> = {
    New: 0,
    Contacted: 0,
    Qualified: 0,
    Proposal: 0,
    Negotiation: 0,
    Won: 0,
    Lost: 0,
  };
  const priorityCounts: Record<LeadPriority, number> = {
    High: 0,
    Medium: 0,
    Low: 0,
  };

  const ccyMap = new Map<string, LeadCcySummary>();

  let countedRecords = 0;
  let missingAddedCount = 0;
  let openCount = 0;
  let wonCount = 0;
  let lostCount = 0;
  let qualifiedCount = 0;
  let overdueCount = 0;
  let dueTodayCount = 0;
  let needsPlanCount = 0;
  let staleCount = 0;
  let actionRequiredCount = 0;

  for (const lead of leads) {
    const hasAdded = isValidYmd(lead.addedDate);
    if (!hasAdded) {
      missingAddedCount += 1;
      continue;
    }
    countedRecords += 1;

    const stage = (LEAD_STAGES as readonly string[]).includes(lead.stage)
      ? (lead.stage as LeadStage)
      : "New";
    stageCounts[stage] += 1;

    const priority = (LEAD_PRIORITIES as readonly string[]).includes(lead.priority)
      ? (lead.priority as LeadPriority)
      : "Medium";
    priorityCounts[priority] += 1;

    const closed = stage === "Won" || stage === "Lost";
    if (stage === "Won") wonCount += 1;
    else if (stage === "Lost") lostCount += 1;
    else openCount += 1;

    if (stage === "Qualified" || stage === "Proposal" || stage === "Negotiation") {
      qualifiedCount += 1;
    }

    const alert = computeLeadAlert(lead, referenceDateYmd);
    if (alert.code === "OVERDUE") overdueCount += 1;
    else if (alert.code === "DUE_TODAY") dueTodayCount += 1;
    else if (
      alert.code === "NEEDS_PLAN" ||
      alert.code === "NO_NEXT_DATE" ||
      alert.code === "NO_NEXT_STEP"
    ) {
      needsPlanCount += 1;
    } else if (alert.code === "STALE") staleCount += 1;

    if (alert.requiresAction) actionRequiredCount += 1;

    const ccy = String(lead.ccy || "IDR").trim().toUpperCase() || "IDR";
    const valNum = Number(lead.value || 0);
    const safeVal = Number.isFinite(valNum) && valNum > 0 ? valNum : 0;
    const slot = ccyMap.get(ccy) || {
      ccy,
      openCount: 0,
      openValue: 0,
      totalCount: 0,
      totalValue: 0,
    };
    slot.totalCount += 1;
    slot.totalValue += safeVal;
    if (!closed) {
      slot.openCount += 1;
      slot.openValue += safeVal;
    }
    ccyMap.set(ccy, slot);
  }

  const ccyBreakdown = Array.from(ccyMap.values()).sort((a, b) => {
    if (b.openCount !== a.openCount) return b.openCount - a.openCount;
    return b.totalCount - a.totalCount;
  });

  const normalizedPref = String(preferredCcy || "").trim().toUpperCase();
  const activeCcy =
    (normalizedPref && ccyMap.has(normalizedPref) ? normalizedPref : ccyBreakdown[0]?.ccy) ||
    normalizedPref ||
    "IDR";

  const activeSlot = ccyMap.get(activeCcy);
  const activeCcyWonValue = leads.reduce((sum, lead) => {
    if (!isValidYmd(lead.addedDate)) return sum;
    if (lead.stage !== "Won") return sum;
    if (String(lead.ccy || "IDR").trim().toUpperCase() !== activeCcy) return sum;
    const v = Number(lead.value || 0);
    return sum + (Number.isFinite(v) && v > 0 ? v : 0);
  }, 0);

  return {
    totalRecords: leads.length,
    countedRecords,
    missingAddedCount,
    openCount,
    wonCount,
    lostCount,
    qualifiedCount,
    overdueCount,
    dueTodayCount,
    needsPlanCount,
    staleCount,
    actionRequiredCount,
    stageCounts,
    priorityCounts,
    ccyBreakdown,
    activeCcy,
    activeCcyOpenValue: activeSlot?.openValue || 0,
    activeCcyOpenCount: activeSlot?.openCount || 0,
    activeCcyTotalValue: activeSlot?.totalValue || 0,
    activeCcyWonValue,
  };
}

export function formatLeadValue(value: number | string | null | undefined, ccy: string): string {
  const num = Number(value || 0);
  const safe = Number.isFinite(num) ? num : 0;
  const code = String(ccy || "IDR").trim().toUpperCase() || "IDR";
  return `${code} ${safe.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizeLeadPayload(raw: Record<string, unknown>): {
  ok: true;
  values: {
    leadCode: string | null;
    addedDate: string | null;
    contact: string | null;
    company: string | null;
    email: string | null;
    phone: string | null;
    source: LeadSource;
    needOffer: string;
    value: string;
    ccy: string;
    stage: LeadStage;
    priority: LeadPriority;
    lastContact: string | null;
    nextDate: string | null;
    nextStep: string | null;
    owner: string | null;
    notes: string | null;
  };
} | {
  ok: false;
  error: string;
} {
  const str = (v: unknown, max: number): string | null => {
    const cleaned = String(v ?? "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
      .trim()
      .slice(0, max);
    return cleaned || null;
  };

  const leadCode = str(raw.leadCode, 40);
  const contact = str(raw.contact, 140);
  const company = str(raw.company, 180);
  const email = str(raw.email, 180);
  const phone = str(raw.phone, 40);

  if (!contact && !company) {
    return {
      ok: false,
      error: "Record at least a Contact name or Company name to identify the lead.",
    };
  }

  const rawAdded = String(raw.addedDate ?? "").trim();
  let addedDate: string | null = null;
  if (rawAdded) {
    if (!isValidYmd(rawAdded)) {
      return { ok: false, error: "Added date must use YYYY-MM-DD format." };
    }
    addedDate = rawAdded;
  }

  const rawLastContact = String(raw.lastContact ?? "").trim();
  let lastContact: string | null = null;
  if (rawLastContact) {
    if (!isValidYmd(rawLastContact)) {
      return { ok: false, error: "Last Contact date must use YYYY-MM-DD format." };
    }
    lastContact = rawLastContact;
  }

  const rawNextDate = String(raw.nextDate ?? "").trim();
  let nextDate: string | null = null;
  if (rawNextDate) {
    if (!isValidYmd(rawNextDate)) {
      return { ok: false, error: "Next Date must use YYYY-MM-DD format." };
    }
    nextDate = rawNextDate;
  }

  const sourceCandidate = String(raw.source || "Website").trim();
  const source: LeadSource = (LEAD_SOURCES as readonly string[]).includes(sourceCandidate)
    ? (sourceCandidate as LeadSource)
    : "Other";

  const stageCandidate = String(raw.stage || "New").trim();
  if (!(LEAD_STAGES as readonly string[]).includes(stageCandidate)) {
    return { ok: false, error: "Invalid pipeline Stage value." };
  }
  const stage = stageCandidate as LeadStage;

  const priorityCandidate = String(raw.priority || "Medium").trim();
  if (!(LEAD_PRIORITIES as readonly string[]).includes(priorityCandidate)) {
    return { ok: false, error: "Invalid Priority value." };
  }
  const priority = priorityCandidate as LeadPriority;

  const ccyRaw = String(raw.ccy || "IDR")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
  const ccy = ccyRaw.length >= 2 ? ccyRaw : "IDR";

  const rawValue = raw.value === undefined || raw.value === null || raw.value === "" ? 0 : Number(raw.value);
  if (!Number.isFinite(rawValue) || rawValue < 0 || rawValue > 999_999_999_999) {
    return { ok: false, error: "Value must be a non-negative number." };
  }

  const needOffer = String(raw.needOffer ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, 280);

  return {
    ok: true,
    values: {
      leadCode,
      addedDate,
      contact,
      company,
      email,
      phone,
      source,
      needOffer,
      value: rawValue.toFixed(2),
      ccy,
      stage,
      priority,
      lastContact,
      nextDate,
      nextStep: str(raw.nextStep, 240),
      owner: str(raw.owner, 120),
      notes: str(raw.notes, 2000),
    },
  };
}
