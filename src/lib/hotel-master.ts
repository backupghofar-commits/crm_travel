export interface HotelMasterItem {
  id: string;
  name: string;
  city: string;
  stars?: number;
  distance?: string;
  area?: string;
}

export const DEFAULT_HOTEL_MASTER: HotelMasterItem[] = [
  // MAKKAH
  { id: "hm-mak-1", name: "Pullman Zamzam Makkah", city: "Makkah", stars: 5, distance: "0 m · Pelataran Haram", area: "Clock Tower / Ajyad" },
  { id: "hm-mak-2", name: "Fairmont Makkah Clock Royal Tower", city: "Makkah", stars: 5, distance: "0 m · Pelataran Haram", area: "Clock Tower" },
  { id: "hm-mak-3", name: "Swissotel Makkah", city: "Makkah", stars: 5, distance: "0 m · Pelataran Haram", area: "Ajyad / Clock Tower" },
  { id: "hm-mak-4", name: "Swissotel Al Maqam Makkah", city: "Makkah", stars: 5, distance: "0 m · Akses Langsung Haram", area: "Ibrahim Al Khalil" },
  { id: "hm-mak-5", name: "Hilton Suites Jabal Omar Makkah", city: "Makkah", stars: 5, distance: "50 m · Pelataran Haram", area: "Jabal Omar" },
  { id: "hm-mak-6", name: "Villa Hilton Makkah", city: "Makkah", stars: 5, distance: "50 m · Pelataran Haram", area: "Jabal Omar" },
  { id: "hm-mak-7", name: "Conrad Jabal Omar Makkah", city: "Makkah", stars: 5, distance: "60 m · Pelataran Haram", area: "Jabal Omar" },
  { id: "hm-mak-8", name: "Hyatt Regency Jabal Omar Makkah", city: "Makkah", stars: 5, distance: "40 m · Pelataran Haram", area: "Jabal Omar" },
  { id: "hm-mak-9", name: "Dar Al Tawhid InterContinental Makkah", city: "Makkah", stars: 5, distance: "0 m · Depan Gerbang Raja Fahd", area: "Pelataran Haram" },
  { id: "hm-mak-10", name: "Anjum Hotel Makkah", city: "Makkah", stars: 5, distance: "120 m · Terowongan Masjidil Haram", area: "Umm Al Qura" },
  { id: "hm-mak-11", name: "Le Meridien Makkah", city: "Makkah", stars: 5, distance: "100 m · Pelataran Haram", area: "Ajyad" },
  { id: "hm-mak-12", name: "Elaf Kinda Hotel Makkah", city: "Makkah", stars: 5, distance: "80 m · Pelataran Haram", area: "Ibrahim Al Khalil" },
  { id: "hm-mak-13", name: "Al Shohada Hotel Makkah", city: "Makkah", stars: 4, distance: "350 m · Ajyad", area: "Ajyad" },
  { id: "hm-mak-14", name: "Grand Makkah Hotel", city: "Makkah", stars: 4, distance: "450 m · Ring Road", area: "Jarwal" },

  // MADINAH
  { id: "hm-med-1", name: "Jowarrad Arrasyaid Madinah", city: "Madinah", stars: 4, distance: "120 m · Pelataran Nabawi", area: "Markaziyah" },
  { id: "hm-med-2", name: "Anwar Al Madinah Mövenpick", city: "Madinah", stars: 5, distance: "50 m · Pelataran Nabawi", area: "Central Area Utara" },
  { id: "hm-med-3", name: "Dar Al Taqwa Hotel Madinah", city: "Madinah", stars: 5, distance: "0 m · Depan Pelataran Wanita", area: "Central Area" },
  { id: "hm-med-4", name: "Pullman Zamzam Madinah", city: "Madinah", stars: 5, distance: "150 m · Bab Al Salam", area: "Central Area Selatan" },
  { id: "hm-med-5", name: "The Oberoi Madinah", city: "Madinah", stars: 5, distance: "0 m · Depan Gerbang Nabawi", area: "Northern Central" },
  { id: "hm-med-6", name: "Crowne Plaza Madinah", city: "Madinah", stars: 5, distance: "100 m · Pintu 7 Nabawi", area: "King Faisal Rd" },
  { id: "hm-med-7", name: "Frontel Al Harithia Hotel Madinah", city: "Madinah", stars: 5, distance: "80 m · Pelataran Utara", area: "Markaziyah" },
  { id: "hm-med-8", name: "Millennium Al Aqeeq Madinah", city: "Madinah", stars: 5, distance: "100 m · Pelataran Nabawi", area: "Musab Bin Umair" },
  { id: "hm-med-9", name: "Sofitel Shahd Al Madinah", city: "Madinah", stars: 5, distance: "60 m · Pintu Utama Nabawi", area: "Markaziyah" },
  { id: "hm-med-10", name: "Dallah Taibah Hotel Madinah", city: "Madinah", stars: 4, distance: "90 m · Gerbang Wanita", area: "Markaziyah" },
  { id: "hm-med-11", name: "Emaar Royal Hotel Al Madinah", city: "Madinah", stars: 4, distance: "150 m · Pelataran Utara", area: "Markaziyah" },
  { id: "hm-med-12", name: "Al Ritz Al Madinah Hotel", city: "Madinah", stars: 3, distance: "250 m · Markaziyah", area: "Markaziyah" },

  // JEDDAH
  { id: "hm-jed-1", name: "Movenpick Hotel Jeddah", city: "Jeddah", stars: 5, distance: "Pusat Kota Jeddah", area: "Al Hamra" },
  { id: "hm-jed-2", name: "Casablanca Grand Hotel Jeddah", city: "Jeddah", stars: 5, distance: "15 mnt Bandara KAIA", area: "Al Zahra" },
];

export function normalizeHotelCity(rawCity?: string | null, hotelNameFallback?: string): string {
  const combined = `${rawCity || ""} ${hotelNameFallback || ""}`.toLowerCase();
  if (/\b(makkah|mecca|mak|haram|ajyad|jabal omar)\b/.test(combined)) return "Makkah";
  if (/\b(madinah|medina|med|nabawi|taibah|markaziyah)\b/.test(combined)) return "Madinah";
  if (/\b(jeddah|jed)\b/.test(combined)) return "Jeddah";
  if (/\b(riyadh|ruh)\b/.test(combined)) return "Riyadh";
  if (/\b(taif|tif)\b/.test(combined)) return "Taif";
  const cleaned = String(rawCity || "").trim();
  return cleaned ? cleaned.slice(0, 40) : "Makkah";
}

export function sanitizeHotelMasterList(input: unknown): HotelMasterItem[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: HotelMasterItem[] = [];
  for (let i = 0; i < input.length && out.length < 500; i++) {
    const raw = input[i];
    if (!raw) continue;
    let name = "";
    let city = "";
    let stars: number | undefined;
    let distance: string | undefined;
    let area: string | undefined;
    let id = "";

    if (typeof raw === "string") {
      name = raw.trim();
      city = normalizeHotelCity("", name);
    } else if (typeof raw === "object") {
      const obj = raw as Record<string, unknown>;
      name = String(obj.name ?? obj.hotelName ?? obj.nama ?? "").trim();
      city = normalizeHotelCity(String(obj.city ?? obj.kota ?? ""), name);
      const starNum = Number(obj.stars ?? obj.bintang);
      if (Number.isFinite(starNum) && starNum >= 1 && starNum <= 7) {
        stars = Math.round(starNum);
      }
      const distStr = String(obj.distance ?? obj.jarak ?? "").trim();
      if (distStr) distance = distStr.slice(0, 80);
      const areaStr = String(obj.area ?? obj.lokasi ?? "").trim();
      if (areaStr) area = areaStr.slice(0, 80);
      id = String(obj.id ?? "").trim();
    }

    name = name.slice(0, 140);
    if (!name) continue;
    const dedupeKey = `${name.toLowerCase()}::${city.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    out.push({
      id: id && /^[a-zA-Z0-9_-]{2,48}$/.test(id) ? id : `hm-${i + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 20)}`,
      name,
      city,
      ...(stars ? { stars } : {}),
      ...(distance ? { distance } : {}),
      ...(area ? { area } : {}),
    });
  }
  return out;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

/**
 * Parses uploaded JSON or CSV/TSV/TXT master hotel files into normalized HotelMasterItem[].
 */
export function parseHotelMasterUploadText(rawText: string): {
  items: HotelMasterItem[];
  skipped: number;
} {
  const trimmed = String(rawText || "").replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { items: [], skipped: 0 };

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { hotels?: unknown[] })?.hotels)
        ? (parsed as { hotels: unknown[] }).hotels
        : [];
      const items = sanitizeHotelMasterList(arr);
      return { items, skipped: Math.max(0, arr.length - items.length) };
    } catch {
      // fall through to line parser
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { items: [], skipped: 0 };

  const first = lines[0];
  const delimiter = first.includes("\t")
    ? "\t"
    : first.includes(";")
    ? ";"
    : ",";

  const firstCols = splitCsvLine(first, delimiter).map((c) => c.toLowerCase());
  const hasHeader = firstCols.some((c) =>
    ["name", "nama", "hotel", "nama hotel", "hotel name", "city", "kota"].includes(c)
  );

  let nameCol = 0;
  let cityCol = 1;
  let starCol = 2;
  let distCol = 3;
  let areaCol = 4;

  const dataLines = hasHeader ? lines.slice(1) : lines;
  if (hasHeader) {
    const findIdx = (patterns: string[]) =>
      firstCols.findIndex((c) => patterns.some((p) => c.includes(p)));
    const nIdx = findIdx(["hotel", "nama", "name"]);
    const cIdx = findIdx(["kota", "city"]);
    const sIdx = findIdx(["bintang", "star"]);
    const dIdx = findIdx(["jarak", "distance"]);
    const aIdx = findIdx(["area", "lokasi", "wilayah"]);
    nameCol = nIdx >= 0 ? nIdx : 0;
    cityCol = cIdx >= 0 ? cIdx : 1;
    starCol = sIdx;
    distCol = dIdx;
    areaCol = aIdx;
  }

  const rawRecords: Array<Record<string, unknown>> = [];
  for (const line of dataLines) {
    const cols = splitCsvLine(line, delimiter);
    const name = cols[nameCol] || "";
    if (!name) continue;
    rawRecords.push({
      name,
      city: cityCol >= 0 ? cols[cityCol] || "" : "",
      stars: starCol >= 0 ? cols[starCol] : undefined,
      distance: distCol >= 0 ? cols[distCol] : undefined,
      area: areaCol >= 0 ? cols[areaCol] : undefined,
    });
  }

  const items = sanitizeHotelMasterList(rawRecords);
  return { items, skipped: Math.max(0, dataLines.length - items.length) };
}
