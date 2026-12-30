import type { FieldKey } from "@/lib/hhr-ocr-parse";
import type { Issue } from "@/lib/hhr-reconcile-core";

/* ==========================================================================
   TAMIMA HHR TICKET VIEW — SHARED MODEL  (pure: no database, no I/O)
   --------------------------------------------------------------------------
   The Tamima ticket is a PRESENTATION layer only. Everything shown here is
   read from data that already exists:
     - ticket fields  -> Phase 4 OCR result of the ORIGINAL source page
     - QR image       -> Phase 3 QR asset (the original crop, never regenerated)
     - status         -> Phase 5 reconciliation
   This module only turns those stored values into display rows. It never
   creates, repairs or re-encodes anything, and the same rows feed the screen
   view, the print view and the PDF export.
   ========================================================================== */

export type TicketStatus = "VERIFIED" | "REVIEW_REQUIRED" | "ARCHIVED";
export type QrState = "FOUND" | "NOT_FOUND" | "NOT_EXTRACTED";
export type QrMatchKind = "BOTH" | "TICKET_NUMBER" | "BOOKING_CODE" | "PAGE";

export type FieldValue = { value: string | number; raw: string; confidence: number | null; method?: string };
export type FieldMap = Partial<Record<FieldKey, FieldValue>>;

/** Order requested for the ticket: Booking Code … Total. */
export const ROW_KEYS = [
  "bookingCode", "passenger", "passport", "route", "date", "departure", "arrival", "train", "coach", "seat", "class",
  "ticketNumber", "price", "vat", "total",
] as const;
export type RowKey = (typeof ROW_KEYS)[number];

export type DisplayRow = {
  key: RowKey;
  label: string;
  /** What the ticket shows (human readable; the value itself is unchanged). */
  display: string;
  /** The text exactly as read from the source (null when the field was not read). */
  raw: string | null;
  /** Shown only when the source text is written differently from `display` (e.g. 14/10/2026 vs 14 Oct 2026). */
  asRead: string | null;
  confidence: number | null;
  method: string | null;
  missing: boolean;
  sources: FieldKey[];
};

export type QrAssetView = {
  id: number;
  page: number | null;
  index: number | null;
  match: QrMatchKind;
  /** Read-only URL that serves the stored ORIGINAL QR image. */
  imageUrl: string;
  imageWidth: number | null;
  imageHeight: number | null;
  imageSize: number | null;
  imageChecksum: string | null;
  verified: boolean | null;
  payload: string | null;
  payloadBase64: string | null;
  payloadChecksum: string | null;
};

export type HhrTicketView = {
  /** Reconciliation row id — one per ticket page. */
  id: number;
  status: TicketStatus;
  isDuplicate: boolean;
  duplicateOfId: number | null;
  duplicates: { id: number; fileName: string | null; page: number }[];
  bookingCode: string | null;
  ticketNumber: string | null;
  issuer: string;
  fields: FieldMap;
  rows: DisplayRow[];
  source: {
    documentId: number; fileName: string | null; mimeType: string | null; page: number; pagesTotal: number;
    ocrResultId: number; ocrEngine: string; ocrMeanConfidence: number | null; uploadGroupCode: string | null;
  };
  qr: { state: QrState; assets: QrAssetView[] };
  issues: { blocking: Issue[]; others: Issue[] };
  evaluatedAt: string;
  notices: string[];
  generatedAt: string;
};

export type HhrTicketListItem = {
  id: number;
  ticketNumber: string | null;
  bookingCode: string | null;
  passengerName: string | null;
  route: string | null;
  travelDate: string | null;
  seat: string | null;
  status: TicketStatus;
  isDuplicate: boolean;
  qr: { state: QrState; count: number };
  blocking: number;
  fileName: string | null;
  page: number;
};
export type HhrTicketListGroup = { bookingCode: string | null; items: HhrTicketListItem[]; verified: number; reviewRequired: number; archived: number };
export type HhrTicketListResponse = { groups: HhrTicketListGroup[]; total: number; shown: number; truncated: boolean };

/* ------------------------------- formatting ------------------------------- */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function formatAmount(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const looseKey = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const QR_MATCH_LABEL: Record<QrMatchKind, string> = {
  BOTH: "Payload memuat Booking Code + Nomor Tiket",
  TICKET_NUMBER: "Payload memuat Nomor Tiket",
  BOOKING_CODE: "Payload memuat Booking Code",
  PAGE: "Terkait hanya dari halaman yang sama",
};

const QR_MATCH_RANK: Record<string, number> = {
  BOTH: 3,
  TICKET_NUMBER: 2,
  BOOKING_CODE: 1,
  PAGE: 0,
};

export type DeduplicableQrAsset = {
  id: number;
  payloadChecksum?: string | null;
  payload?: string | null;
  payloadBase64?: string | null;
  imageChecksum?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  verified?: boolean | null;
  match?: QrMatchKind | string | null;
};

function qrAssetQualityScore(asset: DeduplicableQrAsset): number {
  const verifiedScore = asset.verified === true ? 1_000_000_000 : 0;
  const matchScore = (asset.match ? (QR_MATCH_RANK[asset.match] ?? 0) : 0) * 100_000_000;
  const w = asset.imageWidth ?? 0;
  const h = asset.imageHeight ?? 0;
  const aspectPenalty = w > 0 && h > 0 ? Math.abs(w - h) * 1_000 : 0;
  const areaScore = Math.min(10_000_000, w * h);
  return verifiedScore + matchScore + areaScore - aspectPenalty;
}

/**
 * Collapses duplicate QR assets that carry the exact same payload on a page,
 * keeping the strongest verified candidate while preserving first-seen order.
 */
export function deduplicateQrAssets<T extends DeduplicableQrAsset>(assets: readonly T[]): T[] {
  const indexByKey = new Map<string, number>();
  const result: T[] = [];
  for (const asset of assets) {
    const key = (
      asset.payloadChecksum ||
      asset.payload ||
      asset.payloadBase64 ||
      asset.imageChecksum ||
      String(asset.id)
    ).trim();
    const existingIdx = indexByKey.get(key);
    if (existingIdx === undefined) {
      indexByKey.set(key, result.length);
      result.push(asset);
    } else if (qrAssetQualityScore(asset) > qrAssetQualityScore(result[existingIdx])) {
      result[existingIdx] = asset;
    }
  }
  return result;
}

/* ------------------------------ display rows ------------------------------ */

export function buildDisplayRows(fields: FieldMap): DisplayRow[] {
  const get = (key: FieldKey) => fields[key];
  const currencyField = get("currency");
  const currency = currencyField ? String(currencyField.value) : "";
  const empty = (key: RowKey, label: string): DisplayRow => ({ key, label, display: "—", raw: null, asRead: null, confidence: null, method: null, missing: true, sources: [] });

  const text = (key: RowKey, label: string, field: FieldKey, format?: (value: string) => string): DisplayRow => {
    const f = get(field);
    if (!f) return empty(key, label);
    const value = String(f.value);
    const display = format ? format(value) : value;
    return { key, label, display, raw: f.raw, asRead: looseKey(f.raw) !== looseKey(display) ? f.raw : null, confidence: f.confidence, method: f.method ?? null, missing: false, sources: [field] };
  };

  const money = (key: RowKey, label: string, field: FieldKey): DisplayRow => {
    const f = get(field);
    if (!f || !Number.isFinite(Number(f.value))) return empty(key, label);
    const amount = formatAmount(Number(f.value));
    return { key, label, display: currency ? `${currency} ${amount}` : amount, raw: f.raw, asRead: null, confidence: f.confidence, method: f.method ?? null, missing: false, sources: currency ? [field, "currency"] : [field] };
  };

  const route = ((): DisplayRow => {
    const o = get("origin");
    const d = get("destination");
    if (!o && !d) return empty("route", "Route");
    const display = `${o ? String(o.value) : "—"} → ${d ? String(d.value) : "—"}`;
    const raw = `${o ? o.raw : "—"} / ${d ? d.raw : "—"}`;
    const differs = (o && looseKey(o.raw) !== looseKey(String(o.value))) || (d && looseKey(d.raw) !== looseKey(String(d.value)));
    const confs = [o?.confidence, d?.confidence].filter((c): c is number => typeof c === "number");
    return { key: "route", label: "Route", display, raw, asRead: differs ? raw : null, confidence: confs.length ? Math.min(...confs) : null, method: o?.method ?? d?.method ?? null, missing: false, sources: (["origin", "destination"] as FieldKey[]).filter((k) => get(k)) };
  })();

  const seat = ((): DisplayRow => {
    const row = text("seat", "Seat", "seat");
    const type = get("seatType");
    if (row.missing || !type) return row;
    return { ...row, display: `${row.display} · ${String(type.value)}`, sources: [...row.sources, "seatType"] };
  })();

  const byKey: Record<RowKey, DisplayRow> = {
    bookingCode: text("bookingCode", "Booking Code", "bookingCode"),
    passenger: text("passenger", "Passenger", "passengerName"),
    passport: text("passport", "Passport", "passport"),
    route,
    date: text("date", "Date", "travelDate", formatDate),
    departure: text("departure", "Departure", "departure"),
    arrival: text("arrival", "Arrival", "arrival"),
    train: text("train", "Train", "train"),
    coach: text("coach", "Coach", "coach"),
    seat,
    class: text("class", "Class", "serviceClass"),
    ticketNumber: text("ticketNumber", "Ticket Number", "ticketNumber"),
    price: money("price", "Price", "price"),
    vat: money("vat", "VAT", "vat"),
    total: money("total", "Total", "total"),
  };
  return ROW_KEYS.map((key) => byKey[key]);
}

export function routeLabel(fields: FieldMap): string | null {
  const o = fields.origin;
  const d = fields.destination;
  if (!o && !d) return null;
  return `${o ? String(o.value) : "—"} → ${d ? String(d.value) : "—"}`;
}

export type StationEndpoint = {
  /** Short airport, rail station, or zone code (e.g. MAK, MED, JED, KAIA, KAEC, CGK). */
  code: string;
  /** Human-readable city / station name. */
  name: string;
  /** Optional concise qualifier line (e.g. Makkah Station, King Abdulaziz Airport). */
  subLabel: string;
  /** True when no origin/destination value was extracted or entered. */
  missing: boolean;
};

const KNOWN_ENDPOINTS: Array<{ re: RegExp; code: string; name: string; subLabel: string }> = [
  {
    re: /king\s*abdul\s*aziz\s*(?:int\w*\s*)?airport|\bkaia\b|jeddah\s*(?:int\w*\s*)?airport|bandara\s*jeddah/i,
    code: "KAIA",
    name: "Jeddah Airport",
    subLabel: "King Abdulaziz Int'l Airport",
  },
  {
    re: /king\s*abdullah\s*economic\s*city|\bkaec\b|rabigh/i,
    code: "KAEC",
    name: "King Abdullah EC",
    subLabel: "Rabigh Station",
  },
  {
    re: /sul[ae]?i?ma?niyah|sulaymaniyah/i,
    code: "JED",
    name: "Jeddah",
    subLabel: "Al-Sulaymaniyah Station",
  },
  {
    re: /\bmak+ah\b|\bmecca\b|\bmakka\b|\bmak\b|\bmkh\b/i,
    code: "MAK",
    name: "Makkah",
    subLabel: "Makkah Station",
  },
  {
    re: /\bmadin(?:ah|a)\b|\bmedina\b|\bmed\b|\bmdn\b/i,
    code: "MED",
    name: "Madinah",
    subLabel: "Madinah Station",
  },
  {
    re: /\bjed(?:dah|da)?\b|\bjiddah\b/i,
    code: "JED",
    name: "Jeddah",
    subLabel: "Jeddah Station",
  },
  { re: /soekarno|cengkareng|\bjakarta\b|\bcgk\b/i, code: "CGK", name: "Jakarta", subLabel: "Soekarno-Hatta Int'l Airport" },
  { re: /\bjuanda\b|\bsurabaya\b|\bsub\b/i, code: "SUB", name: "Surabaya", subLabel: "Juanda Int'l Airport" },
  { re: /kualanamu|\bmedan\b|\bkno\b/i, code: "KNO", name: "Medan", subLabel: "Kualanamu Int'l Airport" },
  { re: /hasanuddin|\bmakassar\b|\bupg\b/i, code: "UPG", name: "Makassar", subLabel: "Sultan Hasanuddin Airport" },
  { re: /kuala\s*lumpur|\bklia\b|\bkul\b/i, code: "KUL", name: "Kuala Lumpur", subLabel: "KLIA Airport" },
  { re: /\bchangi\b|\bsingapore\b|\bsin\b/i, code: "SIN", name: "Singapore", subLabel: "Changi Airport" },
  { re: /\bdubai\b|\bdxb\b/i, code: "DXB", name: "Dubai", subLabel: "Dubai Int'l Airport" },
  { re: /abu\s*dhabi|\bauh\b/i, code: "AUH", name: "Abu Dhabi", subLabel: "Zayed Int'l Airport" },
  { re: /\bdoha\b|\bdoh\b/i, code: "DOH", name: "Doha", subLabel: "Hamad Int'l Airport" },
  { re: /\bistanbul\b|\bist\b/i, code: "IST", name: "Istanbul", subLabel: "Istanbul Airport" },
  { re: /\bcairo\b|\bcai\b/i, code: "CAI", name: "Cairo", subLabel: "Cairo Int'l Airport" },
  { re: /\briyadh\b|\bruh\b/i, code: "RUH", name: "Riyadh", subLabel: "King Khalid Int'l Airport" },
  { re: /\bdammam\b|\bdmm\b/i, code: "DMM", name: "Dammam", subLabel: "King Fahd Int'l Airport" },
  { re: /\btaif\b|\btif\b/i, code: "TIF", name: "Taif", subLabel: "Taif Int'l Airport" },
  { re: /\byanbu\b|\bynb\b/i, code: "YNB", name: "Yanbu", subLabel: "Yanbu Airport" },
  { re: /\bamman\b|\bamm\b/i, code: "AMM", name: "Amman", subLabel: "Queen Alia Airport" },
];

/**
 * Resolves a free-text station, airport, or zone name into a glanceable
 * uppercase code (3–4 letters) plus clean display name and qualifier line.
 */
export function resolveStationEndpoint(raw?: string | null): StationEndpoint {
  const cleaned = String(raw ?? "").trim();
  if (!cleaned || cleaned === "—" || cleaned === "-") {
    return { code: "—", name: "—", subLabel: "", missing: true };
  }
  for (const entry of KNOWN_ENDPOINTS) {
    if (entry.re.test(cleaned)) {
      return {
        code: entry.code,
        name: entry.name,
        subLabel: entry.subLabel,
        missing: false,
      };
    }
  }
  // If the input already looks like a 3–4 character airport/zone code, show it directly.
  const codeOnly = cleaned.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[A-Z]{3,4}$/.test(cleaned.trim().toUpperCase())) {
    return {
      code: codeOnly,
      name: codeOnly,
      subLabel: "Airport / Station Code",
      missing: false,
    };
  }
  // Otherwise derive a crisp 3-letter uppercase code while keeping the full name underneath.
  const words = cleaned
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const derived =
    words.length >= 3
      ? words
          .slice(0, 3)
          .map((w) => w[0])
          .join("")
      : codeOnly.slice(0, 3) || "—";
  const prettyName = cleaned
    .replace(/\s+/g, " ")
    .replace(/\b([a-z])/g, (c) => c.toUpperCase());
  return {
    code: derived,
    name: prettyName,
    subLabel: "Station / Zone",
    missing: false,
  };
}

function parseClockMinutes(raw?: string | null): number | null {
  const text = String(raw ?? "").trim();
  const m = /(?:^|[\sT\-/])([01]?\d|2[0-3])[:.]([0-5]\d)(?:$|[\sZ+\-:,])/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Extracts a clean HH:MM clock time when present so times read crisply at arm's length. */
export function formatTimeDisplay(raw?: string | null): string {
  const text = String(raw ?? "").trim();
  if (!text || text === "—" || text === "-") return "—";
  const m = /(?:^|[\sT\-/])([01]?\d|2[0-3])[:.]([0-5]\d)(?:$|[\sZ+\-:,])/.exec(text);
  if (m) return `${m[1].padStart(2, "0")}:${m[2]}`;
  return text;
}

/** Computes a compact journey duration label (e.g. "2h 20m") from departure & arrival times. */
export function computeJourneyDuration(dep?: string | null, arr?: string | null): string | null {
  const d = parseClockMinutes(dep);
  const a = parseClockMinutes(arr);
  if (d === null || a === null) return null;
  let diff = a - d;
  if (diff < 0) diff += 24 * 60;
  if (diff === 0 || diff >= 24 * 60) return null;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

/**
 * Splits any route text (e.g. "BLR → BOM", "Makkah - Madinah",
 * "JED - MAK - MED - JED", "Jeddah to Makkah") into ordered StationEndpoints.
 */
export function parseRouteSegments(raw?: string | null): StationEndpoint[] {
  const cleaned = String(raw ?? "").trim();
  if (!cleaned || cleaned === "—" || cleaned === "-") return [];
  const parts = cleaned
    .split(/\s*(?:→|⟶|➜|⇒|->|–|—|\s+-\s+|\s*\/\s*|\s+to\s+|\s*,\s*)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    // Also handle compact hyphenated IATA codes like "CGK-JED" or "BLR-BOM"
    const compact = cleaned
      .split(/\s*-\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (compact.length >= 2) {
      return compact.map((part) => resolveStationEndpoint(part)).filter((e) => !e.missing);
    }
    return [];
  }
  return parts.map((part) => resolveStationEndpoint(part)).filter((e) => !e.missing);
}


