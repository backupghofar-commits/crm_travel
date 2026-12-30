export type GlobalDatePreset =
  | "ALL"
  | "TODAY"
  | "THIS_WEEK"
  | "NEXT_7_DAYS"
  | "THIS_MONTH"
  | "LAST_30_DAYS"
  | "CUSTOM";

export interface GlobalDateRange {
  preset: GlobalDatePreset;
  from: string | null;
  to: string | null;
  label: string;
  isFiltered: boolean;
}

function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd || "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function formatUtcYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shiftYmd(ymd: string, deltaDays: number): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays));
  return formatUtcYmd(dt);
}

export function getLocalTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function resolveGlobalDateRange(
  preset: GlobalDatePreset,
  customFrom?: string | null,
  customTo?: string | null,
  refToday: string = getLocalTodayYmd()
): GlobalDateRange {
  const base = parseYmd(refToday) ? refToday : getLocalTodayYmd();
  const parsed = parseYmd(base)!;
  const baseUtc = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));

  switch (preset) {
    case "TODAY":
      return {
        preset,
        from: base,
        to: base,
        label: "Hari Ini",
        isFiltered: true,
      };
    case "THIS_WEEK": {
      const isoDow = (baseUtc.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
      const from = shiftYmd(base, -isoDow);
      const to = shiftYmd(from, 6);
      return {
        preset,
        from,
        to,
        label: "Minggu Ini",
        isFiltered: true,
      };
    }
    case "NEXT_7_DAYS": {
      return {
        preset,
        from: base,
        to: shiftYmd(base, 7),
        label: "7 Hari ke Depan",
        isFiltered: true,
      };
    }
    case "THIS_MONTH": {
      const from = formatUtcYmd(new Date(Date.UTC(parsed.year, parsed.month - 1, 1)));
      const to = formatUtcYmd(new Date(Date.UTC(parsed.year, parsed.month, 0)));
      return {
        preset,
        from,
        to,
        label: "Bulan Ini",
        isFiltered: true,
      };
    }
    case "LAST_30_DAYS": {
      return {
        preset,
        from: shiftYmd(base, -30),
        to: base,
        label: "30 Hari Terakhir",
        isFiltered: true,
      };
    }
    case "CUSTOM": {
      const validFrom = customFrom && parseYmd(customFrom) ? customFrom : base;
      const validTo = customTo && parseYmd(customTo) ? customTo : base;
      const from = validFrom <= validTo ? validFrom : validTo;
      const to = validFrom <= validTo ? validTo : validFrom;
      return {
        preset,
        from,
        to,
        label: from === to ? from : `${from} – ${to}`,
        isFiltered: true,
      };
    }
    case "ALL":
    default:
      return {
        preset: "ALL",
        from: null,
        to: null,
        label: "Semua Tanggal",
        isFiltered: false,
      };
  }
}

export function isDateInRange(
  dateStr: string | null | undefined,
  range: Pick<GlobalDateRange, "from" | "to">
): boolean {
  if (!range.from && !range.to) return true;
  if (!dateStr) return false;
  if (range.from && dateStr < range.from) return false;
  if (range.to && dateStr > range.to) return false;
  return true;
}

export function doesBookingOverlapRange(
  startDate: string,
  endDate: string,
  range: Pick<GlobalDateRange, "from" | "to">
): boolean {
  if (!range.from && !range.to) return true;
  if (!startDate) return false;
  const effEnd = endDate && endDate >= startDate ? endDate : startDate;
  if (range.from && effEnd < range.from) return false;
  if (range.to && startDate > range.to) return false;
  return true;
}

export const CANONICAL_BOOKING_STATUSES = [
  "Confirmed",
  "Pending",
  "In progress",
  "Completed",
  "Cancelled",
  "Expired",
  "Archived",
] as const;

export function normalizeBookingStatus(status: string | null | undefined): string {
  const raw = (status || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (lower === "confirmed") return "Confirmed";
  if (lower === "pending") return "Pending";
  if (lower === "in progress" || lower === "in_progress") return "In progress";
  if (lower === "completed" || lower === "selesai") return "Completed";
  if (lower === "cancelled" || lower === "canceled" || lower === "dibatalkan") return "Cancelled";
  if (lower === "expired") return "Expired";
  if (lower === "archived" || lower === "diarsipkan" || lower === "arsip") return "Archived";
  return raw;
}

export function matchesBookingStatus(
  bookingStatus: string | null | undefined,
  selectedStatus: string | null | undefined
): boolean {
  const selected = (selectedStatus || "ALL").trim();
  if (!selected || selected.toUpperCase() === "ALL") return true;
  return normalizeBookingStatus(bookingStatus).toLowerCase() === normalizeBookingStatus(selected).toLowerCase();
}

export interface BookingStatusOption {
  value: string;
  label: string;
  count: number;
}

export function getBookingStatusOptions(
  bookingsInRange: ReadonlyArray<{ status?: string | null }>,
  selectedStatus?: string | null
): BookingStatusOption[] {
  const counts = new Map<string, number>();
  for (const canonical of CANONICAL_BOOKING_STATUSES) {
    counts.set(canonical, 0);
  }
  const extraOrder: string[] = [];

  for (const b of bookingsInRange) {
    const norm = normalizeBookingStatus(b.status);
    if (!norm) continue;
    if (!counts.has(norm)) {
      counts.set(norm, 0);
      extraOrder.push(norm);
    }
    counts.set(norm, (counts.get(norm) || 0) + 1);
  }

  const normalizedSelected = normalizeBookingStatus(selectedStatus);
  if (
    normalizedSelected &&
    normalizedSelected.toUpperCase() !== "ALL" &&
    !counts.has(normalizedSelected)
  ) {
    counts.set(normalizedSelected, 0);
    extraOrder.push(normalizedSelected);
  }

  const options: BookingStatusOption[] = [
    { value: "ALL", label: "All Statuses", count: bookingsInRange.length },
  ];
  for (const canonical of CANONICAL_BOOKING_STATUSES) {
    options.push({
      value: canonical,
      label: canonical,
      count: counts.get(canonical) || 0,
    });
  }
  for (const extra of extraOrder) {
    options.push({
      value: extra,
      label: extra,
      count: counts.get(extra) || 0,
    });
  }
  return options;
}

export function getBookingStatusBadgeTone(
  status: string | null | undefined
): "success" | "warning" | "danger" | "neutral" {
  const norm = normalizeBookingStatus(status);
  if (norm === "Confirmed" || norm === "Completed") return "success";
  if (norm === "Pending" || norm === "In progress") return "warning";
  if (norm === "Cancelled") return "danger";
  return "neutral";
}

