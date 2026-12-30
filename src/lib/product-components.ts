/**
 * Single source of truth for which product/service components and labels
 * belong to each booking category across documents (Invoice, CL, Voucher)
 * and booking modules (Service tables, Slide-over Detail, Mobile Pass).
 *
 * Principle: Never render fields/sections unrelated to the product
 * (e.g., Hotel never shows route/flight/train/vehicle; Visa never shows
 * route/hotel; Ticket never shows hotel/train/vehicle).
 */

export type ProductCategory =
  | "hotel"
  | "ticket"
  | "haramain"
  | "vehicle"
  | "visa"
  | "la"
  | "other";

export interface ProductCapabilities {
  category: ProductCategory;
  hasHotels: boolean;
  hasRoute: boolean;
  hasFlight: boolean;
  hasTrain: boolean;
  hasTransport: boolean;
  hasVisa: boolean;
  hasPackageComponents: boolean;
  /** Column / field labels tailored to the product */
  dateStartLabel: string;
  dateEndLabel: string;
  durLabel: string;
  scheduleRangeLabel: string;
  periodLabel: string;
  timeRangeLabel: string;
  routeBannerLabel: string;
  clHeading: string;
  voucherHeading: string;
}

export function normalizeProductCategory(service?: string | null): ProductCategory {
  const s = String(service || "").trim().toLowerCase();
  if (!s) return "other";
  if (s === "hotel" || s === "villa" || s.includes("hotel") || s.includes("akomodasi")) {
    return "hotel";
  }
  if (
    s === "haramain" ||
    s === "hhr" ||
    s.includes("haramain") ||
    s.includes("kereta") ||
    s.includes("train")
  ) {
    return "haramain";
  }
  if (
    s === "ticket" ||
    s === "tiket" ||
    s.includes("ticket") ||
    s.includes("tiket") ||
    s.includes("flight") ||
    s.includes("pesawat") ||
    s.includes("airline")
  ) {
    return "ticket";
  }
  if (
    s === "vehicle" ||
    s === "transport" ||
    s === "armada" ||
    s.includes("vehicle") ||
    s.includes("armada") ||
    s.includes("transport") ||
    s.includes("bus")
  ) {
    return "vehicle";
  }
  if (s === "visa" || s.includes("visa")) {
    return "visa";
  }
  if (
    s === "la b2b" ||
    s === "la / city tour" ||
    s === "la" ||
    s.includes("la b2b") ||
    s.includes("city tour") ||
    s.includes("land arrangement")
  ) {
    return "la";
  }
  return "other";
}

export function getProductCapabilities(service?: string | null): ProductCapabilities {
  const category = normalizeProductCategory(service);
  switch (category) {
    case "hotel":
      return {
        category,
        hasHotels: true,
        hasRoute: false,
        hasFlight: false,
        hasTrain: false,
        hasTransport: false,
        hasVisa: false,
        hasPackageComponents: false,
        dateStartLabel: "CHECK IN",
        dateEndLabel: "CHECK OUT",
        durLabel: "MLM",
        scheduleRangeLabel: "Check-In / Check-Out",
        periodLabel: "Periode Menginap (Check-In – Check-Out):",
        timeRangeLabel: "Jam Check-In – Check-Out:",
        routeBannerLabel: "",
        clHeading: "SURAT KONFIRMASI RESERVASI AKOMODASI & HOTEL",
        voucherHeading: "VOUCHER RESERVASI AKOMODASI & HOTEL",
      };
    case "ticket":
      return {
        category,
        hasHotels: false,
        hasRoute: true,
        hasFlight: true,
        hasTrain: false,
        hasTransport: false,
        hasVisa: false,
        hasPackageComponents: false,
        dateStartLabel: "BERANGKAT",
        dateEndLabel: "KEMBALI",
        durLabel: "HARI",
        scheduleRangeLabel: "Berangkat / Kembali",
        periodLabel: "Tanggal Penerbangan:",
        timeRangeLabel: "Jam Berangkat / ETA – Tiba / ETD:",
        routeBannerLabel: "FLIGHT ROUTE PASS",
        clHeading: "SURAT KONFIRMASI PEMESANAN TIKET PENERBANGAN",
        voucherHeading: "VOUCHER RESERVASI TIKET PENERBANGAN",
      };
    case "haramain":
      return {
        category,
        hasHotels: false,
        hasRoute: true,
        hasFlight: false,
        hasTrain: true,
        hasTransport: false,
        hasVisa: false,
        hasPackageComponents: false,
        dateStartLabel: "BERANGKAT",
        dateEndLabel: "TIBA / PP",
        durLabel: "TRIP",
        scheduleRangeLabel: "Keberangkatan Kereta",
        periodLabel: "Tanggal Perjalanan Kereta:",
        timeRangeLabel: "Jam Berangkat – Tiba Stasiun:",
        routeBannerLabel: "HARAMAIN HIGH SPEED RAIL",
        clHeading: "SURAT KONFIRMASI TIKET KERETA CEPAT HARAMAIN (HHR)",
        voucherHeading: "VOUCHER RESERVASI KERETA CEPAT HARAMAIN (HHR)",
      };
    case "vehicle":
      return {
        category,
        hasHotels: false,
        hasRoute: true,
        hasFlight: false,
        hasTrain: false,
        hasTransport: true,
        hasVisa: false,
        hasPackageComponents: false,
        dateStartLabel: "MULAI",
        dateEndLabel: "SELESAI",
        durLabel: "HARI",
        scheduleRangeLabel: "Pickup / Dropoff",
        periodLabel: "Periode Sewa Armada:",
        timeRangeLabel: "Jam Pickup / ETA – Dropoff / ETD:",
        routeBannerLabel: "VEHICLE & TRANSFER ROUTE",
        clHeading: "SURAT KONFIRMASI ARMADA & TRANSPORTASI",
        voucherHeading: "VOUCHER RESERVASI ARMADA & TRANSPORTASI",
      };
    case "visa":
      return {
        category,
        hasHotels: false,
        hasRoute: false,
        hasFlight: false,
        hasTrain: false,
        hasTransport: false,
        hasVisa: true,
        hasPackageComponents: false,
        dateStartLabel: "PENGAJUAN",
        dateEndLabel: "SELESAI",
        durLabel: "HARI",
        scheduleRangeLabel: "Proses Dokumen Visa",
        periodLabel: "Periode Pengurusan Visa:",
        timeRangeLabel: "Target Proses:",
        routeBannerLabel: "",
        clHeading: "SURAT KONFIRMASI PENGURUSAN VISA & DOKUMEN",
        voucherHeading: "VOUCHER RESERVASI LAYANAN VISA & DOKUMEN",
      };
    case "la":
      return {
        category,
        hasHotels: true,
        hasRoute: true,
        hasFlight: true,
        hasTrain: true,
        hasTransport: true,
        hasVisa: true,
        hasPackageComponents: true,
        dateStartLabel: "MULAI",
        dateEndLabel: "SELESAI",
        durLabel: "HARI",
        scheduleRangeLabel: "Periode Program",
        periodLabel: "Tanggal / Periode Program:",
        timeRangeLabel: "Jadwal Start / ETA – End / ETD:",
        routeBannerLabel: "ITINERARY ROUTE",
        clHeading: "SURAT KONFIRMASI PAKET & LAYANAN",
        voucherHeading: "VOUCHER RESERVASI PAKET & LAYANAN",
      };
    default:
      return {
        category,
        hasHotels: false,
        hasRoute: true,
        hasFlight: false,
        hasTrain: true,
        hasTransport: true,
        hasVisa: false,
        hasPackageComponents: true,
        dateStartLabel: "MULAI",
        dateEndLabel: "SELESAI",
        durLabel: "HARI",
        scheduleRangeLabel: "Periode Layanan",
        periodLabel: "Tanggal / Periode Layanan:",
        timeRangeLabel: "Jadwal Mulai – Selesai:",
        routeBannerLabel: "SERVICE ROUTE PASS",
        clHeading: "SURAT KONFIRMASI LAYANAN & FASILITAS",
        voucherHeading: "VOUCHER RESERVASI LAYANAN & FASILITAS",
      };
  }
}

/**
 * Returns true if a string looks like a real route (e.g. "CGK → JED" or "Makkah - Madinah")
 * rather than bare timestamps (e.g. "14:00 → 12:00") or placeholder dashes.
 */
export function hasRealRouteSegments(raw?: string | null): boolean {
  const s = String(raw || "").trim();
  if (!s) return false;
  const parts = s
    .split(/\s*(?:→|->|➔|›|—|–|\s-\s|\/|\|)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return false;
  // Filter out pure clock times like "14:00", "08:30 WIB", dates like "2026-10-26", and placeholders
  const isTimeOrPlaceholder = (token: string) => {
    const clean = token.trim();
    if (!clean || clean === "-" || clean === "—" || clean.toLowerCase() === "sesuai itinerary paket") return true;
    if (/^\d{1,2}[:.]\d{2}(?:\s*(?:AM|PM|WIB|WITA|WIT|KSA|AST))?$/i.test(clean)) return true;
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return true;
    if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(clean)) return true;
    return false;
  };
  const validStops = parts.filter((p) => !isTimeOrPlaceholder(p));
  return validStops.length >= 2;
}

/**
 * Determines whether a booking should expose Mobile Boarding Pass / route actions.
 * Strictly FALSE for non-route products like Hotel/Villa and Visa.
 */
export function isRouteRelevantForBooking(booking?: {
  service?: string | null;
  serviceDetails?: string | null;
} | null): boolean {
  if (!booking) return false;
  const category = normalizeProductCategory(booking.service);
  if (category === "hotel" || category === "visa") return false;
  if (category === "ticket" || category === "haramain" || category === "vehicle") return true;

  // For LA B2B / LA / City Tour / Other: only true when real route data exists
  const rawDetails = booking.serviceDetails;
  if (!rawDetails || typeof rawDetails !== "string") return false;
  try {
    const parsed = JSON.parse(rawDetails) as Record<string, unknown>;
    if (typeof parsed.route === "string" && hasRealRouteSegments(parsed.route)) return true;
    if (typeof parsed.armadaRoute === "string" && hasRealRouteSegments(parsed.armadaRoute)) return true;
    if (Array.isArray(parsed.laComponents)) {
      return parsed.laComponents.some((c: unknown) => {
        if (!c || typeof c !== "object") return false;
        const comp = c as { type?: string; route?: string };
        const t = String(comp.type || "").toLowerCase();
        if (t === "vehicle" || t === "haramain" || t === "ticket") return true;
        return typeof comp.route === "string" && hasRealRouteSegments(comp.route);
      });
    }
    return false;
  } catch {
    return false;
  }
}
