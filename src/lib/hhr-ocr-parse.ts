/* ==========================================================================
   HHR OCR FIELD PARSER  (pure — no database, no I/O)
   --------------------------------------------------------------------------
   Turns recognised text lines (from a PDF text layer or from OCR) into the
   normalized ticket fields. Rules:
   - Label driven: a value is only taken when it sits next to / under a label.
   - Nothing is guessed, defaulted or computed. A missing field stays missing.
   - The raw text of every accepted value is kept next to its normalized value.
   - Layouts handled: "Label: value", "Label  value", label-above-value, and
     header-row / value-row tables (value assigned by column position).
   ========================================================================== */

export type OcrWord = { text: string; conf: number | null; x0: number; y0: number; x1: number; y1: number };
export type OcrLine = { text: string; conf: number | null; words: OcrWord[]; x0: number; y0: number; x1: number; y1: number };

export const FIELD_KEYS = [
  "bookingCode", "ticketNumber", "passengerName", "passport", "origin", "destination", "travelDate",
  "departure", "arrival", "train", "coach", "seat", "seatType", "serviceClass", "currency", "price", "vat", "total",
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export const FIELD_LABELS: Record<FieldKey, string> = {
  bookingCode: "Booking Code", ticketNumber: "Ticket Number", passengerName: "Passenger Name", passport: "Passport",
  origin: "Origin", destination: "Destination", travelDate: "Travel Date", departure: "Departure", arrival: "Arrival",
  train: "Train", coach: "Coach", seat: "Seat", seatType: "Seat Type", serviceClass: "Class", currency: "Currency",
  price: "Price", vat: "VAT", total: "Total",
};

export type FieldMethod = "LABEL_INLINE" | "COLUMN" | "LABEL_BELOW" | "CURRENCY_TOKEN" | "FROM_DEPARTURE_FIELD" | "STANDALONE_LINE" | "STATION_LINE" | "LONG_NUMBER" | "MANUAL";
export type BBox = { x0: number; y0: number; x1: number; y1: number };

export type FieldResult = {
  /** Normalized value (ISO date, HH:MM, upper-case code, number for money, canonical station/class names). */
  value: string | number;
  /** The text exactly as recognised (digits only converted from Arabic-Indic when parsing, raw is kept as seen). */
  raw: string;
  /** Mean word confidence 0-100 when the engine provides it (OCR); null for PDF text layers. */
  confidence: number | null;
  method: FieldMethod;
  line: number;
  bbox: BBox | null;
};

export type ParsedPage = { fields: Partial<Record<FieldKey, FieldResult>>; warnings: string[]; fieldsFound: number };

/* --------------------------------- labels --------------------------------- */

type LabelDef = { key: FieldKey; re: string; weak?: boolean };
const PCT = "(?:\\s*\\(?\\d+(?:[.,]\\d+)?\\s*%\\)?)?";

const LABELS: LabelDef[] = [
  { key: "bookingCode", re: "booking\\s*(?:code|ref(?:erence)?\\.?|no\\.?|number|id)|reservation\\s*(?:code|no\\.?|number)|pnr(?:\\s*(?:no\\.?|code))?|kode\\s*(?:booking|pemesanan)" },
  // HHR tickets often print a bare "Booking <CODE>" line. Longer labels win at the same offset (see findHits).
  { key: "bookingCode", re: "booking", weak: true },
  { key: "ticketNumber", re: "e-?\\s*ticket\\s*(?:no\\.?|number|#)?|ticket\\s*(?:no\\.?|number|#|id)|nomor\\s*tiket|no\\.?\\s*tiket" },
  { key: "passengerName", re: "passenger\\s*name|name\\s*of\\s*passenger|pax\\s*name|travell?er\\s*name|nama\\s*penumpang" },
  { key: "passengerName", re: "passenger|nama", weak: true },
  { key: "passport", re: "passport\\s*(?:no\\.?|number|#)?|(?:nomor|no\\.?)\\s*paspor|paspor" },
  { key: "origin", re: "origin|departure\\s*station|from\\s*station|asal" },
  { key: "origin", re: "from|dari", weak: true },
  { key: "destination", re: "destination|arrival\\s*station|to\\s*station|tujuan" },
  { key: "destination", re: "to|ke", weak: true },
  { key: "travelDate", re: "travel\\s*date|journey\\s*date|date\\s*of\\s*travel|departure\\s*date|tanggal\\s*(?:perjalanan|keberangkatan)" },
  { key: "travelDate", re: "date|tanggal", weak: true },
  { key: "departure", re: "departure(?:\\s*time)?|departs?|dep\\.?|berangkat|keberangkatan" },
  { key: "arrival", re: "arrival(?:\\s*time)?|arrives?|arr\\.?|tiba|kedatangan" },
  { key: "train", re: "train(?:\\s*(?:no\\.?|number|#))?|kereta" },
  { key: "coach", re: "coach(?:\\s*(?:no\\.?|number))?|carriage|gerbong" },
  { key: "seat", re: "seat(?:\\s*(?:no\\.?|number))?|kursi" },
  { key: "seatType", re: "seat\\s*type|type\\s*of\\s*seat|tipe\\s*kursi" },
  { key: "serviceClass", re: "class(?:\\s*of\\s*service)?|service\\s*class|kelas" },
  { key: "currency", re: "currency|mata\\s*uang" },
  { key: "price", re: "base\\s*fare|ticket\\s*(?:price|fare)|fare|price|harga" },
  { key: "price", re: "subtotal|net\\s*amount", weak: true },
  { key: "vat", re: `vat${PCT}|tax${PCT}|ppn${PCT}|gst${PCT}` },
  { key: "total", re: "grand\\s*total|total\\s*(?:amount|price|fare|paid|due|harga|tagihan)|jumlah(?:\\s*total)?|total" },
];
const LABEL_REGEXES = LABELS.map((def) => ({ ...def, regex: new RegExp(def.re, "gi") }));

type Hit = { key: FieldKey; start: number; end: number; weak: boolean };

const isLetter = (ch: string | undefined) => !!ch && /[A-Za-z]/.test(ch);

function asciiDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

function findHits(text: string): Hit[] {
  const found: (Hit & { len: number })[] = [];
  for (const def of LABEL_REGEXES) {
    def.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = def.regex.exec(text))) {
      if (!match[0]) { def.regex.lastIndex += 1; continue; }
      const start = match.index;
      const end = start + match[0].length;
      if (isLetter(text[start - 1]) || isLetter(text[end])) continue; // whole words only
      found.push({ key: def.key, start, end, weak: !!def.weak, len: match[0].length });
    }
  }
  found.sort((a, b) => a.start - b.start || b.len - a.len);
  const chosen: Hit[] = [];
  let lastEnd = -1;
  for (const hit of found) {
    if (hit.start < lastEnd) continue; // overlapped by a longer label that starts earlier / same place
    chosen.push({ key: hit.key, start: hit.start, end: hit.end, weak: hit.weak });
    lastEnd = hit.end;
  }
  return chosen;
}

/* ------------------------------ line helpers ------------------------------ */

type PreparedLine = { words: OcrWord[]; text: string; spans: { start: number; end: number }[] };

function prepare(line: OcrLine): PreparedLine {
  const lineWords = line.words && Array.isArray(line.words) && line.words.length ? line.words : null;
  const words = lineWords ?? [{ text: (line.text || "").trim(), conf: line.conf ?? null, x0: line.x0 ?? 0, y0: line.y0 ?? 0, x1: line.x1 ?? 0, y1: line.y1 ?? 0 }];
  const spans: { start: number; end: number }[] = [];
  let cursor = 0;
  const parts: string[] = [];
  for (const word of words) {
    spans.push({ start: cursor, end: cursor + word.text.length });
    parts.push(word.text);
    cursor += word.text.length + 1;
  }
  return { words, text: asciiDigits(parts.join(" ")), spans };
}

function wordsInRange(line: PreparedLine, start: number, end: number): OcrWord[] {
  return line.words.filter((_, i) => line.spans[i].end > start && line.spans[i].start < end);
}

function wordIndexAt(line: PreparedLine, offset: number): number {
  const index = line.spans.findIndex((span) => offset >= span.start && offset < span.end + 1);
  return index < 0 ? 0 : index;
}

function cleanValue(text: string): { text: string; lead: number } {
  // OCR noise characters (~ * % backticks/quotes) are stripped at the edges only; inner text is kept verbatim.
  const lead = text.length - text.replace(/^[\s:：\-–—|#.~*%`'"“”]+/, "").length;
  return { text: text.slice(lead).replace(/[\s|~*%`'"“”]+$/, ""), lead };
}

function confidenceOf(words: OcrWord[]): number | null {
  const scored = words.filter((w) => w.conf !== null && w.text.trim());
  if (!scored.length) return null;
  return Math.round((scored.reduce((sum, w) => sum + (w.conf as number), 0) / scored.length) * 10) / 10;
}

function boxOf(words: OcrWord[]): BBox | null {
  if (!words.length) return null;
  return { x0: Math.min(...words.map((w) => w.x0)), y0: Math.min(...words.map((w) => w.y0)), x1: Math.max(...words.map((w) => w.x1)), y1: Math.max(...words.map((w) => w.y1)) };
}

/* ------------------------------- normalizers ------------------------------ */

type Normalized = { value: string | number; known?: boolean; warnings?: string[]; date?: string; currencyRaw?: string; currency?: string };

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januari: 1, feb: 2, february: 2, februari: 2, mar: 3, march: 3, maret: 3, apr: 4, april: 4,
  may: 5, mei: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7, aug: 8, august: 8, agu: 8, agt: 8, agustus: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, okt: 10, oktober: 10, nov: 11, november: 11, nop: 11,
  dec: 12, december: 12, des: 12, desember: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDate(text: string): { iso: string; ambiguous: boolean; yearAssumed: boolean } | null {
  let m = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) { const iso = isoDate(Number(m[1]), Number(m[2]), Number(m[3])); if (iso) return { iso, ambiguous: false, yearAssumed: false }; }
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const iso = isoDate(year, Number(m[2]), Number(m[1]));
    if (iso) return { iso, ambiguous: Number(m[1]) <= 12 && Number(m[2]) <= 12 && m[1] !== m[2], yearAssumed: false };
  }
  m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})\b/);
  if (m && MONTHS[m[2].toLowerCase()]) { const iso = isoDate(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1])); if (iso) return { iso, ambiguous: false, yearAssumed: false }; }
  m = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m && MONTHS[m[1].toLowerCase()]) { const iso = isoDate(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2])); if (iso) return { iso, ambiguous: false, yearAssumed: false }; }
  // HHR tickets print day + month without a year ("03.NOV"). Assume the current
  // year but ALWAYS flag it — the operator confirms or corrects it manually.
  m = text.match(/\b(\d{1,2})[./-]([A-Za-z]{3,9})\.?(?:\s*,?\s*(\d{4}))?\b/);
  if (m && MONTHS[m[2].toLowerCase()]) {
    const year = m[3] ? Number(m[3]) : new Date().getUTCFullYear();
    const iso = isoDate(year, MONTHS[m[2].toLowerCase()], Number(m[1]));
    if (iso) return { iso, ambiguous: false, yearAssumed: !m[3] };
  }
  return null;
}

function parseTime(text: string): string | null {
  const m = text.match(/\b(\d{1,2})\s*[:.]\s*(\d{2})\s*(AM|PM|A\.M\.|P\.M\.)?/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = m[3]?.replace(/\./g, "").toUpperCase();
  if (minute > 59) return null;
  if (meridiem) { if (hour < 1 || hour > 12) return null; if (meridiem === "PM" && hour < 12) hour += 12; if (meridiem === "AM" && hour === 12) hour = 0; }
  if (hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseAmount(text: string): { value: number; warning?: string } | null {
  const cleaned = text.replace(/\d+(?:[.,]\d+)?\s*%/g, " ");
  const m = cleaned.match(/\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/);
  if (!m) return null;
  const token = m[0];
  const lastDot = token.lastIndexOf(".");
  const lastComma = token.lastIndexOf(",");
  let warning: string | undefined;
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    normalized = lastDot > lastComma ? token.replace(/,/g, "") : token.replace(/\./g, "").replace(",", ".");
  } else if (lastComma >= 0) {
    const tail = token.length - lastComma - 1;
    normalized = tail === 3 ? token.replace(/,/g, "") : token.replace(",", ".");
  } else if (lastDot >= 0) {
    const tail = token.length - lastDot - 1;
    if (tail === 3) { normalized = token.replace(/\./g, ""); warning = "AMOUNT_SEPARATOR_AMBIGUOUS"; } else normalized = token;
  } else normalized = token;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  return { value: Math.round(value * 100) / 100, warning };
}

function currencyIn(text: string): { code: string; raw: string } | null {
  const m = text.match(/\b(SAR|SR|USD|IDR)\b|US\$|\bRp\b\.?|\$|﷼|ر\.س/i);
  if (!m) return null;
  const raw = m[0];
  const key = raw.toUpperCase();
  if (key === "SAR" || key === "SR" || raw === "﷼" || raw === "ر.س") return { code: "SAR", raw };
  if (key === "USD" || key === "US$" || raw === "$") return { code: "USD", raw };
  return { code: "IDR", raw };
}

const STATIONS: { re: RegExp; name: string }[] = [
  { re: /king\s*abdul\s*aziz\s*(?:int\w*\s*)?airport|\bkaia\b|jeddah\s*(?:int\w*\s*)?airport|bandara\s*jeddah/i, name: "King Abdulaziz Airport" },
  { re: /king\s*abdullah\s*economic\s*city|\bkaec\b|rabigh/i, name: "King Abdullah Economic City" },
  { re: /mak+ah|mecca|\bmakka\b/i, name: "Makkah" },
  { re: /madin(?:ah|a)\b|medina/i, name: "Madinah" },
  { re: /sul[ae]?i?ma?niyah|sulaymaniyah|jeddah|jiddah|jedda\b/i, name: "Jeddah" },
];

/** Canonical station name for a free-text station, or null when it is not a known station. */
export function canonicalStation(raw: string): string | null {
  for (const station of STATIONS) if (station.re.test(raw)) return station.name;
  return null;
}

const titleCase = (text: string) => text.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
const firstToken = (text: string) => text.trim().split(/\s+/)[0] ?? "";
/** First token that carries real code characters, skipping OCR noise tokens such as "~~", "@" or "&". */
function codeToken(raw: string, opts: { minLen?: number; needDigit?: boolean } = {}): string {
  const minLen = opts.minLen ?? 2;
  for (const token of raw.trim().split(/\s+/)) {
    const code = token.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < minLen) continue;
    if (opts.needDigit && !/\d/.test(code)) continue;
    return code;
  }
  return "";
}
const stripLeadingZeros = (code: string): string => (code ? code.replace(/^0+(?=\d)/, "") || "0" : "");
const NAME_STOPWORDS = new Set(["DETAILS", "DETAIL", "INFORMATION", "INFO", "NAME", "TICKET", "TRAVEL", "JOURNEY", "SUMMARY", "DATA", "TYPE", "COUNT", "NUMBER", "NO"]);

function normalizeField(key: FieldKey, rawIn: string): Normalized | null {
  const raw = rawIn.trim();
  if (!raw || raw.length > 90) return null;
  switch (key) {
    case "bookingCode": {
      const tokens = raw.split(/\s+/);
      let code = tokens[0];
      if (code.length < 5 && tokens[1]) code += tokens[1];
      code = code.toUpperCase().replace(/[^A-Z0-9-]/g, "");
      if (!/^[A-Z0-9][A-Z0-9-]{4,24}$/.test(code)) return null;
      if (!/\d/.test(code) && !(raw === raw.toUpperCase() && code.length >= 6)) return null;
      return { value: code };
    }
    case "ticketNumber": {
      const tokens = raw.split(/\s+/);
      let code = tokens[0];
      if (/^\d+$/.test(code)) { for (let i = 1; i < tokens.length && /^\d+$/.test(tokens[i]); i += 1) code += tokens[i]; }
      code = code.toUpperCase().replace(/[^A-Z0-9-]/g, "");
      if (!/^[A-Z0-9-]{6,24}$/.test(code) || (code.match(/\d/g) ?? []).length < 4) return null;
      return { value: code };
    }
    case "passengerName": {
      if (/\d/.test(raw)) return null;
      const name = raw.replace(/[^A-Za-z .'-]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
      const tokens = name.split(" ").filter((t) => t.replace(/[^A-Z]/g, "").length >= 1);
      if (name.replace(/[^A-Z]/g, "").length < 3 || tokens.length > 8) return null;
      if (tokens.every((t) => NAME_STOPWORDS.has(t))) return null;
      return { value: name };
    }
    case "passport": {
      const code = codeToken(raw, { needDigit: true });
      if (!/^[A-Z0-9]{6,12}$/.test(code) || !/\d/.test(code)) return null;
      return { value: code };
    }
    case "origin":
    case "destination": {
      for (const station of STATIONS) if (station.re.test(raw)) return { value: station.name, known: true };
      if (/\d/.test(raw) || !/^[A-Za-z][A-Za-z .'-]{1,39}$/.test(raw) || raw.split(/\s+/).length > 5) return null;
      return { value: titleCase(raw.replace(/\s+/g, " ")), known: false };
    }
    case "travelDate": {
      const parsed = parseDate(raw);
      if (!parsed) return null;
      const warnings: string[] = [];
      if (parsed.ambiguous) warnings.push("DATE_AMBIGUOUS_DDMM");
      if (parsed.yearAssumed) warnings.push("DATE_YEAR_ASSUMED");
      return { value: parsed.iso, warnings };
    }
    case "departure":
    case "arrival": {
      const time = parseTime(raw);
      if (!time) return null;
      const date = parseDate(raw);
      const warnings: string[] = [];
      if (date?.ambiguous) warnings.push("DATE_AMBIGUOUS_DDMM");
      if (date?.yearAssumed) warnings.push("DATE_YEAR_ASSUMED");
      return { value: time, date: date?.iso, warnings };
    }
    case "train": {
      // HHR prints train numbers with leading zeros (e.g. "01151"); keep the significant digits.
      const code = stripLeadingZeros(codeToken(raw, { needDigit: true }));
      if (!/^[A-Z]{0,3}\d{1,5}[A-Z]?$/.test(code)) return null;
      return { value: code };
    }
    case "coach": {
      const code = stripLeadingZeros(codeToken(raw, { needDigit: true }));
      if (!/^(?:[A-Z]?\d{1,3}[A-Z]?|[A-Z])$/.test(code)) return null;
      return { value: code };
    }
    case "seat": {
      const code = codeToken(raw, { minLen: 1 });
      if (!/^(?:\d{1,3}[A-Z]|[A-Z]\d{1,3}|\d{1,3})$/.test(code)) return null;
      return { value: code };
    }
    case "seatType": {
      if (/window|jendela/i.test(raw)) return { value: "Window" };
      if (/aisle|lorong/i.test(raw)) return { value: "Aisle" };
      if (/middle|tengah/i.test(raw)) return { value: "Middle" };
      if (/standard|regular/i.test(raw)) return { value: "Standard" };
      if (!/^[A-Za-z][A-Za-z -]{1,23}$/.test(raw)) return null;
      return { value: titleCase(raw) };
    }
    case "serviceClass": {
      if (/econom|ekonomi/i.test(raw)) return { value: "Economy" };
      if (/business|bisnis/i.test(raw)) return { value: "Business" };
      if (/first|premium/i.test(raw)) return { value: /premium/i.test(raw) ? "Premium" : "First" };
      if (!/^[A-Za-z][A-Za-z -]{1,23}$/.test(raw)) return null;
      return { value: titleCase(raw) };
    }
    case "currency": {
      const found = currencyIn(raw);
      return found ? { value: found.code } : null;
    }
    case "price":
    case "vat":
    case "total": {
      const amount = parseAmount(raw);
      if (!amount) return null;
      const found = currencyIn(raw);
      return { value: amount.value, warnings: amount.warning ? [amount.warning] : [], currency: found?.code, currencyRaw: found?.raw };
    }
    default:
      return null;
  }
}

/* --------------------------------- parsing -------------------------------- */

type Candidate = { key: FieldKey; raw: string; method: FieldMethod; line: number; order: number; weak: boolean; words: OcrWord[] };

const METHOD_RANK: Record<string, number> = { LABEL_INLINE: 0, COLUMN: 1, LABEL_BELOW: 2 };

export function parseTicketPage(lines: OcrLine[]): ParsedPage {
  const prepared = lines.map(prepare);
  const candidates: Candidate[] = [];
  let order = 0;

  for (let i = 0; i < prepared.length; i += 1) {
    const line = prepared[i];
    const hits = findHits(line.text);
    if (!hits.length) continue;
    const slices = hits.map((hit, idx) => {
      const next = hits[idx + 1];
      const end = next ? next.start : line.text.length;
      const cleaned = cleanValue(line.text.slice(hit.end, end));
      return { hit, valueStart: hit.end + cleaned.lead, valueEnd: end, text: cleaned.text };
    });
    const emptyCount = slices.filter((s) => !s.text).length;
    const below = prepared[i + 1];
    const belowHasHits = below ? findHits(below.text).length > 0 : true;

    const columnWords = (idx: number): OcrWord[] => {
      if (!below || belowHasHits) return [];
      const colX = (n: number) => line.words[wordIndexAt(line, slices[n].hit.start)].x0;
      const heights = below.words.map((w) => w.y1 - w.y0).filter((h) => h > 0);
      const tol = Math.max(6, 0.6 * (heights.length ? heights.reduce((a, b) => a + b, 0) / heights.length : 12));
      const left = colX(idx) - tol;
      const right = idx + 1 < slices.length ? colX(idx + 1) - tol : Number.POSITIVE_INFINITY;
      return below.words.filter((w) => w.x0 >= left && w.x0 < right);
    };
    // Train/coach/seat headers with a noisy value row ("amn 01151 @ 009 & 247"):
    // noise tokens shift x-position columns, so when the value row holds exactly
    // one numeric token per train/coach/seat header, assign them positionally.
    // Anything else falls back to the x-position logic below.
    let positional: Map<number, OcrWord[]> | null = null;
    const tcsIdx = slices.map((s, idx) => ({ s, idx })).filter(({ s }) => s.hit.key === "train" || s.hit.key === "coach" || s.hit.key === "seat");
    if (tcsIdx.length >= 2 && below && !belowHasHits) {
      const numerics = [...below.words]
        .sort((a, b) => a.x0 - b.x0)
        .filter((w) => /\d/.test(w.text.replace(/[^A-Z0-9]/gi, "")));
      if (numerics.length === tcsIdx.length) {
        positional = new Map(tcsIdx.map(({ idx }, k) => [idx, [numerics[k]]]));
      }
    }
    const columnCandidate = (idx: number): OcrWord[] => positional?.get(idx) ?? columnWords(idx);
    slices.forEach((slice, idx) => {
      if (slice.text) {
        candidates.push({ key: slice.hit.key, raw: slice.text, method: "LABEL_INLINE", line: i, order: order++, weak: slice.hit.weak, words: wordsInRange(line, slice.valueStart, slice.valueEnd) });
        // Header rows sometimes carry a stray word after the label ("TRAIN COACH SEAT Window"):
        // the inline text then fails validation, so ALSO offer the column below as a backup.
        // LABEL_INLINE ranks first, so a valid inline value still wins.
        if (emptyCount >= 2) {
          const words = columnCandidate(idx);
          if (words.length) candidates.push({ key: slice.hit.key, raw: words.map((w) => w.text).join(" "), method: "COLUMN", line: i, order: order++, weak: slice.hit.weak, words });
        }
        return;
      }
      if (!below || belowHasHits) return;
      if (emptyCount >= 2) {
        // header row: assign the value-row words by column position
        const words = columnCandidate(idx);
        if (words.length) candidates.push({ key: slice.hit.key, raw: words.map((w) => w.text).join(" "), method: "COLUMN", line: i, order: order++, weak: slice.hit.weak, words });
      } else if (idx === slices.length - 1) {
        candidates.push({ key: slice.hit.key, raw: below.text, method: "LABEL_BELOW", line: i, order: order++, weak: slice.hit.weak, words: below.words });
      }
    });
  }

  const fields: Partial<Record<FieldKey, FieldResult>> = {};
  const warnings: string[] = [];
  const currencyHints: { code: string; raw: string; line: number; words: OcrWord[] }[] = [];
  let departureDate: { iso: string; field: FieldResult } | null = null;
  const ticketValues = new Set<string>();

  for (const key of FIELD_KEYS) {
    const list = candidates.filter((c) => c.key === key).sort((a, b) => Number(a.weak) - Number(b.weak) || METHOD_RANK[a.method] - METHOD_RANK[b.method] || a.order - b.order);
    const accepted: { cand: Candidate; norm: Normalized }[] = [];
    for (const cand of list) {
      const norm = normalizeField(key, cand.raw);
      if (!norm) continue;
      // Weak labels ("from", "to", "passenger", "nama", bare "booking") also occur in ordinary sentences,
      // so for free-text fields they must be backed by the value itself.
      if (cand.weak && (key === "origin" || key === "destination") && !norm.known) continue;
      if (cand.weak && key === "passengerName" && cand.raw !== cand.raw.toUpperCase()) continue;
      accepted.push({ cand, norm });
    }
    if (!accepted.length) continue;
    if (key === "ticketNumber") accepted.forEach((a) => ticketValues.add(String(a.norm.value)));
    // stations: prefer a known station over an arbitrary word sequence
    const pick = (key === "origin" || key === "destination") ? (accepted.find((a) => a.norm.known) ?? accepted[0]) : accepted[0];
    const field: FieldResult = { value: pick.norm.value, raw: pick.cand.raw, confidence: confidenceOf(pick.cand.words), method: pick.cand.method, line: pick.cand.line, bbox: boxOf(pick.cand.words) };
    fields[key] = field;
    pick.norm.warnings?.forEach((w) => { if (!warnings.includes(w)) warnings.push(w); });
    if (pick.norm.currency) currencyHints.push({ code: pick.norm.currency, raw: pick.norm.currencyRaw ?? pick.norm.currency, line: pick.cand.line, words: pick.cand.words });
    if ((key === "departure" || key === "arrival") && pick.norm.date && !departureDate) departureDate = { iso: pick.norm.date, field };
  }

  // ---- HHR layout fallbacks: real tickets print several values WITHOUT labels ----
  // Each fallback only fills a field that is still missing; it never overrides
  // a label-driven result. Anything uncertain stays missing for manual entry.
  type StationHit = { line: number; station: string; stationRaw: string; dateText: string; timeText: string; words: OcrWord[] };
  const stationHits: StationHit[] = [];
  prepared.forEach((line, i) => {
    // "MADINAH 03.NOV 15:30" — station + day.month + time on one line.
    const m = line.text.match(/(.+?)\s+(\d{1,2})[./-]([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*[:.]\s*(\d{2})/);
    if (!m) return;
    const stationWords = m[1].trim().split(/\s+/);
    let station: string | null = null;
    for (let n = Math.min(3, stationWords.length); n >= 1 && !station; n -= 1) {
      station = canonicalStation(stationWords.slice(-n).join(" "));
    }
    if (!station) return;
    const words = wordsInRange(line, m.index ?? 0, (m.index ?? 0) + m[0].length);
    stationHits.push({ line: i, station, stationRaw: m[1].trim(), dateText: `${m[2]}.${m[3]}`, timeText: `${m[4]}:${m[5]}`, words });
  });
  const firstStation = stationHits[0];
  const lastStation = stationHits.length > 1 ? stationHits[stationHits.length - 1] : null;
  const stationDate = (hit: StationHit): { iso: string; yearAssumed: boolean } | null => {
    const parsed = parseDate(hit.dateText);
    return parsed ? { iso: parsed.iso, yearAssumed: !!parsed.yearAssumed } : null;
  };
  const stationTime = (hit: StationHit): string | null => parseTime(hit.timeText);
  if (!fields.origin && firstStation) {
    fields.origin = { value: firstStation.station, raw: firstStation.stationRaw, confidence: confidenceOf(firstStation.words), method: "STATION_LINE", line: firstStation.line, bbox: boxOf(firstStation.words) };
  }
  if (!fields.destination && lastStation) {
    fields.destination = { value: lastStation.station, raw: lastStation.stationRaw, confidence: confidenceOf(lastStation.words), method: "STATION_LINE", line: lastStation.line, bbox: boxOf(lastStation.words) };
  }
  if (!fields.travelDate && firstStation) {
    const parsed = stationDate(firstStation);
    if (parsed) {
      fields.travelDate = { value: parsed.iso, raw: firstStation.dateText, confidence: confidenceOf(firstStation.words), method: "STATION_LINE", line: firstStation.line, bbox: boxOf(firstStation.words) };
      if (parsed.yearAssumed && !warnings.includes("DATE_YEAR_ASSUMED")) warnings.push("DATE_YEAR_ASSUMED");
    }
  }
  if (!fields.departure && firstStation) {
    const time = stationTime(firstStation);
    if (time) fields.departure = { value: time, raw: firstStation.timeText, confidence: confidenceOf(firstStation.words), method: "STATION_LINE", line: firstStation.line, bbox: boxOf(firstStation.words) };
  }
  if (!fields.arrival && lastStation) {
    const time = stationTime(lastStation);
    if (time) fields.arrival = { value: time, raw: lastStation.timeText, confidence: confidenceOf(lastStation.words), method: "STATION_LINE", line: lastStation.line, bbox: boxOf(lastStation.words) };
  }

  // Standalone passenger name: an ALL-CAPS name line near the top with no label and no digits.
  if (!fields.passengerName) {
    for (let i = 0; i < Math.min(prepared.length, 8); i += 1) {
      const text = prepared[i].text.trim();
      if (text.length < 6 || text.length > 60) continue;
      if (findHits(prepared[i].text).length) continue;
      if (text !== text.toUpperCase() || /\d/.test(text) || !/^[A-Z .'-]+$/.test(text)) continue;
      const words = text.split(/\s+/);
      if (words.length < 2 || words.length > 4 || !words.every((w) => w.replace(/[^A-Z]/g, "").length >= 2)) continue;
      if (STATIONS.some((s) => s.re.test(text))) continue;
      const norm = normalizeField("passengerName", text);
      if (!norm) continue;
      fields.passengerName = { value: norm.value, raw: text, confidence: confidenceOf(prepared[i].words), method: "STANDALONE_LINE", line: i, bbox: boxOf(prepared[i].words) };
      break;
    }
  }

  // Standalone class / seat-type words ("One way Economy", "... SEAT Window").
  const standaloneWord = (key: "serviceClass" | "seatType", re: RegExp): void => {
    if (fields[key]) return;
    for (let i = 0; i < prepared.length; i += 1) {
      const m = prepared[i].text.match(re);
      if (!m) continue;
      const norm = normalizeField(key, m[0]);
      if (!norm) continue;
      fields[key] = { value: norm.value, raw: m[0], confidence: confidenceOf(prepared[i].words), method: "STANDALONE_LINE", line: i, bbox: boxOf(prepared[i].words) };
      return;
    }
  };
  standaloneWord("serviceClass", /\b(economy|business|bisnis|first|premium)\b/i);
  standaloneWord("seatType", /\b(window|aisle|middle|standard|jendela|lorong|tengah|regular)\b/i);

  // Long ticket numbers printed without a label: CONTIGUOUS pure-digit runs of
  // 10+ digits. Spaces are NOT joined: "009100000353 2610080137" is two
  // numbers, not one. VAT registration lines are excluded; mixed alphanumeric
  // serials are left for manual entry.
  if (!fields.ticketNumber) {
    const found: { digits: string; line: number; words: OcrWord[] }[] = [];
    prepared.forEach((line, i) => {
      if (/vat\s*no/i.test(line.text)) return;
      for (const m of line.text.matchAll(/\d{10,24}/g) ) {
        found.push({ digits: m[0], line: i, words: wordsInRange(line, m.index ?? 0, (m.index ?? 0) + m[0].length) });
      }
    });
    const distinct = [...new Map(found.map((f) => [f.digits, f])).values()].sort((a, b) => b.digits.length - a.digits.length || a.line - b.line);
    if (distinct.length) {
      const best = distinct[0];
      const norm = normalizeField("ticketNumber", best.digits);
      if (norm) fields.ticketNumber = { value: norm.value, raw: best.digits, confidence: confidenceOf(best.words), method: "LONG_NUMBER", line: best.line, bbox: boxOf(best.words) };
      if (distinct.length > 1 && !warnings.includes("MULTIPLE_TICKET_NUMBERS")) warnings.push("MULTIPLE_TICKET_NUMBERS");
    }
  }

  // Passport fallback: HHR tickets frequently format passport as "<PASSPORT_NO> Passport"
  if (!fields.passport) {
    for (let i = 0; i < prepared.length; i += 1) {
      const line = prepared[i];
      if (/vat\s*no/i.test(line.text)) continue;
      const m = line.text.match(/\b([A-Z0-9]{6,12})\s+(?:passport|paspor)\b/i) || line.text.match(/(?:passport|paspor)[:\s]+([A-Z0-9]{6,12})\b/i);
      if (m) {
        const norm = normalizeField("passport", m[1]);
        if (norm) {
          fields.passport = {
            value: norm.value,
            raw: m[1],
            confidence: confidenceOf(line.words),
            method: "STANDALONE_LINE",
            line: i,
            bbox: boxOf(line.words),
          };
          break;
        }
      }
    }
  }

  // Train, Coach, Seat from HHR multi-column blocks (e.g. "ONE WAY ECONOMY 318 011 01151"):
  if (!fields.train || !fields.coach || !fields.seat) {
    for (let i = 0; i < prepared.length; i += 1) {
      if (/SEAT\s+COACH\s+TRAIN/i.test(prepared[i].text) || /TRAIN\s+NUMBER/i.test(prepared[i].text)) {
        for (let j = i + 1; j <= i + 3 && j < prepared.length; j += 1) {
          const candLine = prepared[j];
          const m = candLine.text.match(/\b(\d{1,4}[A-Za-z]?)\s+(\d{1,3})\s+(\d{4,6})\b/);
          if (m) {
            if (!fields.seat) {
              fields.seat = { value: m[1], raw: m[1], confidence: confidenceOf(candLine.words), method: "COLUMN", line: j, bbox: boxOf(candLine.words) };
            }
            if (!fields.coach) {
              fields.coach = { value: m[2], raw: m[2], confidence: confidenceOf(candLine.words), method: "COLUMN", line: j, bbox: boxOf(candLine.words) };
            }
            if (!fields.train) {
              fields.train = { value: m[3], raw: m[3], confidence: confidenceOf(candLine.words), method: "COLUMN", line: j, bbox: boxOf(candLine.words) };
            }
            break;
          }
        }
      }
    }
  }

  // Travel date fallback: scan for standard format "03 NOV 2026"
  if (!fields.travelDate) {
    for (let i = 0; i < prepared.length; i += 1) {
      const line = prepared[i];
      const m = line.text.match(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(\d{4})\b/i);
      if (m) {
        const parsed = parseDate(`${m[1]} ${m[2]} ${m[3]}`);
        if (parsed) {
          fields.travelDate = {
            value: parsed.iso,
            raw: m[0],
            confidence: confidenceOf(line.words),
            method: "STANDALONE_LINE",
            line: i,
            bbox: boxOf(line.words),
          };
          break;
        }
      }
    }
  }

  // Stations from HHR Arrival/Departure table
  if (!fields.origin || !fields.destination) {
    for (let i = 0; i < prepared.length; i += 1) {
      if (/ARRIVAL\s+DEPARTURE\s+TO\s+FROM/i.test(prepared[i].text)) {
        for (let j = i + 1; j <= i + 3 && j < prepared.length; j += 1) {
          const candLine = prepared[j];
          const stMatch = candLine.text.match(/\b(MAKKAH|MADINAH|JEDDAH|KAEC|AIRPORT)\b.*\b(MAKKAH|MADINAH|JEDDAH|KAEC|AIRPORT)\b/i);
          if (stMatch) {
            const destStation = canonicalStation(stMatch[1]);
            const origStation = canonicalStation(stMatch[2]);
            if (origStation && !fields.origin) {
              fields.origin = { value: origStation, raw: stMatch[2], confidence: confidenceOf(candLine.words), method: "STATION_LINE", line: j, bbox: boxOf(candLine.words) };
            }
            if (destStation && !fields.destination) {
              fields.destination = { value: destStation, raw: stMatch[1], confidence: confidenceOf(candLine.words), method: "STATION_LINE", line: j, bbox: boxOf(candLine.words) };
            }
            break;
          }
        }
      }
    }
  }

  if (!fields.travelDate && departureDate) {
    fields.travelDate = { value: departureDate.iso, raw: departureDate.field.raw, confidence: departureDate.field.confidence, method: "FROM_DEPARTURE_FIELD", line: departureDate.field.line, bbox: departureDate.field.bbox };
  }
  if (!fields.currency && currencyHints.length) {
    const hint = currencyHints[0];
    fields.currency = { value: hint.code, raw: hint.raw, confidence: confidenceOf(hint.words), method: "CURRENCY_TOKEN", line: hint.line, bbox: boxOf(hint.words) };
  }

  if (ticketValues.size > 1 && !warnings.includes("MULTIPLE_TICKET_NUMBERS")) warnings.push("MULTIPLE_TICKET_NUMBERS");
  const { price, vat, total } = fields;
  if (price && vat && total && Math.abs(Number(price.value) + Number(vat.value) - Number(total.value)) > 0.02) warnings.push("AMOUNT_MISMATCH");
  for (const key of FIELD_KEYS) {
    const confidence = fields[key]?.confidence;
    if (confidence !== null && confidence !== undefined && confidence < 60) warnings.push(`LOW_CONFIDENCE:${key}`);
  }

  return { fields, warnings, fieldsFound: Object.keys(fields).length };
}

/* ------------------------- manual correction ---------------------------- */

const MANUAL_HINTS: Record<FieldKey, string> = {
  bookingCode: "mis. 12B50EEFOQ (min. 5 karakter huruf/angka)",
  ticketNumber: "mis. 009100000353 (min. 6 karakter, min. 4 angka)",
  passengerName: "nama lengkap tanpa angka, mis. MOCHAMAD NANANG EFENDI",
  passport: "mis. Y1611042 (6–12 karakter huruf/angka)",
  origin: "nama stasiun keberangkatan, mis. Madinah",
  destination: "nama stasiun tujuan, mis. Makkah",
  travelDate: "format YYYY-MM-DD, mis. 2026-11-03",
  departure: "format HH:MM 24 jam, mis. 15:30",
  arrival: "format HH:MM 24 jam, mis. 17:50",
  train: "nomor kereta, mis. 1151",
  coach: "nomor gerbong, mis. 9",
  seat: "nomor kursi, mis. 247 atau 12A",
  seatType: "Window, Aisle, Middle, atau Standard",
  serviceClass: "Economy, Business, First, atau Premium",
  currency: "SAR, USD, atau IDR",
  price: "angka, mis. 162.00",
  vat: "angka, mis. 24.30",
  total: "angka, mis. 186.30",
};

export type ManualFieldResult = { value: string | number; warnings: string[] };

/**
 * Validates + normalizes one operator-typed value with the SAME rules as the
 * automatic parser, so manual corrections stay consistent with OCR output.
 * Throws an Error with a human-readable message when the value is invalid.
 */
export function normalizeManualField(key: FieldKey, input: string): ManualFieldResult {
  const raw = input.trim();
  if (!raw) throw new Error("Nilai tidak boleh kosong.");
  const norm = normalizeField(key, raw);
  if (!norm) throw new Error(`Nilai tidak valid — ${MANUAL_HINTS[key]}`);
  return { value: norm.value, warnings: norm.warnings ?? [] };
}
