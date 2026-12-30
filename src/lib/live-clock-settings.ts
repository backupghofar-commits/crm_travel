"use client";

export interface WorldClockZone {
  timeZone: string;
  label: string;
  shortLabel: string;
  countryCode: string;
  countryName: string;
  flag: string;
  region: "ID" | "KSA" | "MENA" | "ASIA" | "EU";
  tzAbbrHint: string;
}

export const WORLD_CLOCK_CATALOG: WorldClockZone[] = [
  {
    timeZone: "Asia/Jakarta",
    label: "Jakarta (WIB)",
    shortLabel: "JKT",
    countryCode: "ID",
    countryName: "Indonesia",
    flag: "🇮🇩",
    region: "ID",
    tzAbbrHint: "WIB",
  },
  {
    timeZone: "Asia/Riyadh",
    label: "Makkah / Madinah",
    shortLabel: "KSA",
    countryCode: "SA",
    countryName: "Saudi Arabia",
    flag: "🇸🇦",
    region: "KSA",
    tzAbbrHint: "AST",
  },
  {
    timeZone: "Asia/Makassar",
    label: "Makassar (WITA)",
    shortLabel: "MKS",
    countryCode: "ID",
    countryName: "Indonesia",
    flag: "🇮🇩",
    region: "ID",
    tzAbbrHint: "WITA",
  },
  {
    timeZone: "Asia/Jayapura",
    label: "Jayapura (WIT)",
    shortLabel: "JYP",
    countryCode: "ID",
    countryName: "Indonesia",
    flag: "🇮🇩",
    region: "ID",
    tzAbbrHint: "WIT",
  },
  {
    timeZone: "Asia/Dubai",
    label: "Dubai (UAE)",
    shortLabel: "DXB",
    countryCode: "AE",
    countryName: "United Arab Emirates",
    flag: "🇦🇪",
    region: "MENA",
    tzAbbrHint: "GST",
  },
  {
    timeZone: "Asia/Qatar",
    label: "Doha (Qatar)",
    shortLabel: "DOH",
    countryCode: "QA",
    countryName: "Qatar",
    flag: "🇶🇦",
    region: "MENA",
    tzAbbrHint: "AST",
  },
  {
    timeZone: "Europe/Istanbul",
    label: "Istanbul (Turki)",
    shortLabel: "IST",
    countryCode: "TR",
    countryName: "Turkey",
    flag: "🇹🇷",
    region: "MENA",
    tzAbbrHint: "TRT",
  },
  {
    timeZone: "Africa/Cairo",
    label: "Cairo (Mesir)",
    shortLabel: "CAI",
    countryCode: "EG",
    countryName: "Egypt",
    flag: "🇪🇬",
    region: "MENA",
    tzAbbrHint: "EET",
  },
  {
    timeZone: "Asia/Kuala_Lumpur",
    label: "Kuala Lumpur",
    shortLabel: "KUL",
    countryCode: "MY",
    countryName: "Malaysia",
    flag: "🇲🇾",
    region: "ASIA",
    tzAbbrHint: "MYT",
  },
  {
    timeZone: "Asia/Singapore",
    label: "Singapore",
    shortLabel: "SIN",
    countryCode: "SG",
    countryName: "Singapore",
    flag: "🇸🇬",
    region: "ASIA",
    tzAbbrHint: "SGT",
  },
  {
    timeZone: "Europe/London",
    label: "London (UK)",
    shortLabel: "LDN",
    countryCode: "GB",
    countryName: "United Kingdom",
    flag: "🇬🇧",
    region: "EU",
    tzAbbrHint: "GMT/BST",
  },
  {
    timeZone: "Asia/Tokyo",
    label: "Tokyo (Jepang)",
    shortLabel: "TYO",
    countryCode: "JP",
    countryName: "Japan",
    flag: "🇯🇵",
    region: "ASIA",
    tzAbbrHint: "JST",
  },
];

export const CLOCK_PRESETS: Array<{
  id: string;
  label: string;
  zones: string[];
}> = [
  {
    id: "umrah-core",
    label: "Umrah Core (ID + KSA)",
    zones: ["Asia/Jakarta", "Asia/Riyadh", "Asia/Makassar"],
  },
  {
    id: "id-full",
    label: "Indonesia + Saudi",
    zones: ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura", "Asia/Riyadh"],
  },
  {
    id: "umrah-plus",
    label: "Umrah Plus (MENA)",
    zones: ["Asia/Jakarta", "Asia/Riyadh", "Asia/Dubai", "Europe/Istanbul", "Africa/Cairo"],
  },
  {
    id: "global-ops",
    label: "Global Operations",
    zones: [
      "Asia/Jakarta",
      "Asia/Riyadh",
      "Asia/Dubai",
      "Europe/Istanbul",
      "Asia/Kuala_Lumpur",
      "Europe/London",
    ],
  },
];

export type LiveCalendarViewMode = "month" | "week" | "today";
export type ClockStripPlacement = "topbar" | "dashboard" | "hidden";

export interface LiveOpsPrefs {
  showClockStrip: boolean;
  clockStripPlacement: ClockStripPlacement;
  selectedZones: string[];
  primaryZone: string;
  clockFormat: "24h" | "12h";
  showSeconds: boolean;
  showDateOnClocks: boolean;
  calendarDefaultView: LiveCalendarViewMode;
  showCompletedInCalendar: boolean;
  defaultCalendarService: string;
}

export const DEFAULT_LIVE_OPS_PREFS: LiveOpsPrefs = {
  showClockStrip: true,
  clockStripPlacement: "topbar",
  selectedZones: [
    "Asia/Jakarta",
    "Asia/Riyadh",
    "Asia/Dubai",
    "Europe/Istanbul",
    "Asia/Kuala_Lumpur",
  ],
  primaryZone: "Asia/Jakarta",
  clockFormat: "24h",
  showSeconds: true,
  showDateOnClocks: false,
  calendarDefaultView: "month",
  showCompletedInCalendar: false,
  defaultCalendarService: "ALL",
};

const STORAGE_KEY = "tamima_live_ops_prefs_v1";
const SYNC_EVENT = "tamima:live-ops-prefs-changed";

export function findWorldClockZone(timeZone: string): WorldClockZone {
  const exact = WORLD_CLOCK_CATALOG.find((z) => z.timeZone === timeZone);
  if (exact) return exact;
  return {
    timeZone,
    label: timeZone.split("/").pop()?.replace(/_/g, " ") || timeZone,
    shortLabel: (timeZone.split("/").pop() || "UTC").slice(0, 3).toUpperCase(),
    countryCode: "UN",
    countryName: timeZone,
    flag: "🌐",
    region: "EU",
    tzAbbrHint: "TZ",
  };
}

function normalizePrefs(raw: Partial<LiveOpsPrefs> | null | undefined): LiveOpsPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_LIVE_OPS_PREFS };
  const catalogSet = new Set(WORLD_CLOCK_CATALOG.map((z) => z.timeZone));
  const rawZones = Array.isArray(raw.selectedZones)
    ? raw.selectedZones.filter((z): z is string => typeof z === "string" && z.trim().length > 0)
    : DEFAULT_LIVE_OPS_PREFS.selectedZones;
  const dedupedZones = Array.from(new Set(rawZones)).slice(0, 8);
  const selectedZones = dedupedZones.length > 0 ? dedupedZones : DEFAULT_LIVE_OPS_PREFS.selectedZones;
  const primaryCandidate =
    typeof raw.primaryZone === "string" && raw.primaryZone.trim()
      ? raw.primaryZone.trim()
      : DEFAULT_LIVE_OPS_PREFS.primaryZone;
  const primaryZone =
    catalogSet.has(primaryCandidate) || primaryCandidate === "UTC"
      ? primaryCandidate
      : selectedZones[0] || "Asia/Jakarta";
  const placement: ClockStripPlacement =
    raw.clockStripPlacement === "topbar" ||
    raw.clockStripPlacement === "dashboard" ||
    raw.clockStripPlacement === "hidden"
      ? raw.clockStripPlacement
      : DEFAULT_LIVE_OPS_PREFS.clockStripPlacement;
  const calendarDefaultView: LiveCalendarViewMode =
    raw.calendarDefaultView === "month" ||
    raw.calendarDefaultView === "week" ||
    raw.calendarDefaultView === "today"
      ? raw.calendarDefaultView
      : DEFAULT_LIVE_OPS_PREFS.calendarDefaultView;

  return {
    showClockStrip:
      typeof raw.showClockStrip === "boolean"
        ? raw.showClockStrip
        : DEFAULT_LIVE_OPS_PREFS.showClockStrip,
    clockStripPlacement: placement,
    selectedZones,
    primaryZone,
    clockFormat: raw.clockFormat === "12h" ? "12h" : "24h",
    showSeconds:
      typeof raw.showSeconds === "boolean"
        ? raw.showSeconds
        : DEFAULT_LIVE_OPS_PREFS.showSeconds,
    showDateOnClocks:
      typeof raw.showDateOnClocks === "boolean"
        ? raw.showDateOnClocks
        : DEFAULT_LIVE_OPS_PREFS.showDateOnClocks,
    calendarDefaultView,
    showCompletedInCalendar:
      typeof raw.showCompletedInCalendar === "boolean"
        ? raw.showCompletedInCalendar
        : DEFAULT_LIVE_OPS_PREFS.showCompletedInCalendar,
    defaultCalendarService:
      typeof raw.defaultCalendarService === "string" && raw.defaultCalendarService.trim()
        ? raw.defaultCalendarService
        : "ALL",
  };
}

export function loadLiveOpsPrefs(): LiveOpsPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_LIVE_OPS_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LIVE_OPS_PREFS };
    return normalizePrefs(JSON.parse(raw) as Partial<LiveOpsPrefs>);
  } catch {
    return { ...DEFAULT_LIVE_OPS_PREFS };
  }
}

export function saveLiveOpsPrefs(next: LiveOpsPrefs): void {
  if (typeof window === "undefined") return;
  const normalized = normalizePrefs(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new CustomEvent<LiveOpsPrefs>(SYNC_EVENT, { detail: normalized }));
  } catch {
    // Ignore storage quota errors
  }
}

export function updateLiveOpsPrefs(patch: Partial<LiveOpsPrefs>): LiveOpsPrefs {
  const current = loadLiveOpsPrefs();
  const next = normalizePrefs({ ...current, ...patch });
  saveLiveOpsPrefs(next);
  return next;
}

export function subscribeLiveOpsPrefs(listener: (prefs: LiveOpsPrefs) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = (e: Event) => {
    const ce = e as CustomEvent<LiveOpsPrefs>;
    if (ce.detail) listener(normalizePrefs(ce.detail));
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      listener(loadLiveOpsPrefs());
    }
  };
  window.addEventListener(SYNC_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SYNC_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

/** Return YYYY-MM-DD in the specified IANA timezone */
export function getDateKeyInTimeZone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value || "1970";
    const m = parts.find((p) => p.type === "month")?.value || "01";
    const d = parts.find((p) => p.type === "day")?.value || "01";
    return `${y}-${m}-${d}`;
  } catch {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
}

/** Return formatted live time string in the specified IANA timezone */
export function formatTimeInTimeZone(
  date: Date,
  timeZone: string,
  opts: { format: "24h" | "12h"; showSeconds: boolean }
): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: opts.showSeconds ? "2-digit" : undefined,
      hour12: opts.format === "12h",
    }).format(date);
  } catch {
    return date.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: opts.showSeconds ? "2-digit" : undefined,
      hour12: opts.format === "12h",
    });
  }
}

/** Return compact day/date label like "Sel, 29 Des" */
export function formatShortDateInTimeZone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone,
      weekday: "short",
      day: "2-digit",
      month: "short",
    }).format(date);
  } catch {
    return date.toLocaleDateString("id-ID", {
      weekday: "short",
      day: "2-digit",
      month: "short",
    });
  }
}

/** Return full Indonesian date label like "Selasa, 29 Desember 2026" */
export function formatLongDateInTimeZone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
  } catch {
    return date.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }
}

/** Return numeric hour (0-23) in timezone to detect daytime vs nighttime */
export function getHourInTimeZone(date: Date, timeZone: string): number {
  try {
    const raw = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      hour12: false,
    }).format(date);
    const n = Number(raw);
    return Number.isFinite(n) ? n % 24 : date.getHours();
  } catch {
    return date.getHours();
  }
}

/** Return GMT/UTC offset label like "UTC+7" or "UTC+3" */
export function getUtcOffsetLabel(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value || "UTC";
    return tzPart.replace("GMT", "UTC");
  } catch {
    return "UTC";
  }
}
