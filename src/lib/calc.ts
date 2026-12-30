import {
  addDecimals,
  divAndRound,
  mulDecimals,
  roundDecimal,
  subDecimals,
} from "./decimal-money.ts";

export type ServiceKey =
  | "Visa"
  | "Hotel"
  | "Ticket"
  | "Haramain"
  | "Vehicle"
  | "LA / City Tour"
  | "LA B2B";

export const SERVICE_KEYS = [
  "Visa",
  "Hotel",
  "Ticket",
  "Haramain",
  "Vehicle",
  "LA / City Tour",
  "LA B2B",
] as const;

export const SERVICE_DISPLAY_LABELS: Record<ServiceKey, string> = {
  Visa: "Visa",
  Hotel: "Hotel",
  Ticket: "Ticket",
  Haramain: "Haramain",
  Vehicle: "Vehicle",
  "LA / City Tour": "Other",
  "LA B2B": "LA B2B",
};

export interface QuantityField {
  key: string;
  label: string;
  unit: string;
  min: number;
  step: number;
}

export interface ServiceFormula {
  label: string;
  formulaText: string;
  quantityFields: QuantityField[];
  sellLabel: string;
  costLabel: string;
  compute: (
    quantities: Record<string, number>,
    sellRate: number,
    costRate: number
  ) => { sell: number; hpp: number };
}

// ---------------------------------------------------------------------------
// FORMULA HPP VISA ALL-IN ARMADA
// ---------------------------------------------------------------------------
export function visaArmadaPerPax(
  fullGroup: number,
  pax: number,
  chargeSeat: number,
  hppVisaOnly: number
): number {
  if (pax <= 0) return 0;
  const emptySeats = Math.max(0, fullGroup - pax);
  const emptySeatChargeTotal = emptySeats * chargeSeat;
  const chargePerPax = emptySeatChargeTotal / pax;
  return chargePerPax + hppVisaOnly;
}

// ---------------------------------------------------------------------------
// DATE UTILITY HELPER
// ---------------------------------------------------------------------------
export function addDays(dateStr: string, days: number): string {
  try {
    const d = new Date(`${dateStr}T12:00:00`);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  } catch {
    return dateStr;
  }
}

// ---------------------------------------------------------------------------
// MATRIX FORMULA 7 PRODUK TAMIMA
// ---------------------------------------------------------------------------
export const SERVICE_FORMULAS: Record<ServiceKey, ServiceFormula> = {
  Visa: {
    label: "Visa",
    formulaText: "Pax × Rate (Atau All-In Armada Formula)",
    quantityFields: [{ key: "pax", label: "Jumlah Pax", unit: "pax", min: 1, step: 1 }],
    sellLabel: "Harga Jual / Pax",
    costLabel: "HPP Dasar / Pax",
    compute: (q, sellRate, costRate) => ({
      sell: (q.pax || 0) * sellRate,
      hpp: (q.pax || 0) * costRate,
    }),
  },
  Hotel: {
    label: "Hotel",
    formulaText: "Jumlah Kamar × Jumlah Malam × Rate / Kamar / Malam",
    quantityFields: [
      { key: "rooms", label: "Jumlah Kamar", unit: "kamar", min: 1, step: 1 },
      { key: "nights", label: "Jumlah Malam", unit: "malam", min: 1, step: 1 },
    ],
    sellLabel: "Harga Jual / Kamar / Malam",
    costLabel: "HPP / Kamar / Malam",
    compute: (q, sellRate, costRate) => {
      const multiplier = (q.rooms || 0) * (q.nights || 0);
      return { sell: multiplier * sellRate, hpp: multiplier * costRate };
    },
  },
  Ticket: {
    label: "Tiket Pesawat",
    formulaText: "Jumlah Penumpang (Pax) × Rate / Pax",
    quantityFields: [{ key: "pax", label: "Jumlah Pax", unit: "pax", min: 1, step: 1 }],
    sellLabel: "Harga Jual Tiket / Pax",
    costLabel: "HPP Tiket / Pax",
    compute: (q, sellRate, costRate) => ({
      sell: (q.pax || 0) * sellRate,
      hpp: (q.pax || 0) * costRate,
    }),
  },
  Haramain: {
    label: "Haramain (HHR)",
    formulaText: "Jumlah Penumpang (Pax) × Rate Tiket HHR",
    quantityFields: [{ key: "pax", label: "Jumlah Pax", unit: "pax", min: 1, step: 1 }],
    sellLabel: "Harga Jual HHR / Pax",
    costLabel: "HPP Tiket HHR / Pax",
    compute: (q, sellRate, costRate) => ({
      sell: (q.pax || 0) * sellRate,
      hpp: (q.pax || 0) * costRate,
    }),
  },
  Vehicle: {
    label: "Vehicle / Armada",
    formulaText: "Jumlah Unit × Jumlah Hari × Rate / Unit / Hari",
    quantityFields: [
      { key: "units", label: "Jumlah Unit Armada", unit: "unit", min: 1, step: 1 },
      { key: "days", label: "Jumlah Hari Sewa", unit: "hari", min: 1, step: 1 },
    ],
    sellLabel: "Harga Jual / Unit / Hari",
    costLabel: "HPP / Unit / Hari",
    compute: (q, sellRate, costRate) => {
      const units = q.units !== undefined ? q.units : ((q as Record<string, number>).qty || 0);
      const multiplier = (units || 0) * (q.days || 0);
      return { sell: multiplier * sellRate, hpp: multiplier * costRate };
    },
  },
  "LA / City Tour": {
    label: "Other",
    formulaText: "Akumulasi Komponen Kustom (Handling, Catering, City Tour, Al Baik, Lounge, dll.)",
    quantityFields: [
      { key: "pax", label: "Jumlah Pax", unit: "pax", min: 1, step: 1 },
      { key: "days", label: "Jumlah Hari", unit: "hari", min: 1, step: 1 },
    ],
    sellLabel: "Harga Jual / Pax / Hari",
    costLabel: "HPP / Pax / Hari",
    compute: (q, sellRate, costRate) => {
      const days = q.days !== undefined ? q.days : 1;
      const multiplier = (q.pax || 0) * days;
      return { sell: multiplier * sellRate, hpp: multiplier * costRate };
    },
  },
  "LA B2B": {
    label: "LA B2B (Land Arrangement)",
    formulaText: "Akumulasi Komponen Terpadu (Hotel + Armada + Visa + Kereta + Handling)",
    quantityFields: [
      { key: "pax", label: "Jumlah Pax", unit: "pax", min: 1, step: 1 },
      { key: "days", label: "Jumlah Hari Program", unit: "hari", min: 1, step: 1 },
    ],
    sellLabel: "Harga Paket LA / Pax",
    costLabel: "HPP Paket LA / Pax",
    compute: (q, sellRate, costRate) => {
      const pax = q.pax || 0;
      return { sell: pax * sellRate, hpp: pax * costRate };
    },
  },
};

export function isServiceKey(value: string): value is ServiceKey {
  return (SERVICE_KEYS as readonly string[]).includes(value);
}

export function normalizeServiceKey(raw: unknown): ServiceKey | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (isServiceKey(s)) return s;
  const low = s.toLowerCase().replace(/\s+/g, " ");
  if (
    low === "other" ||
    low === "lainnya" ||
    low === "la / city tour" ||
    low === "la/city tour" ||
    low === "city-tour" ||
    low === "city tour"
  ) {
    return "LA / City Tour";
  }
  if (low === "la b2b" || low === "la-b2b") return "LA B2B";
  const matched = SERVICE_KEYS.find((k) => k.toLowerCase() === low);
  return matched ?? null;
}

export function isOtherService(service: unknown): boolean {
  return normalizeServiceKey(service) === "LA / City Tour";
}

export function getServiceDisplayLabel(service: unknown): string {
  const key = normalizeServiceKey(service);
  if (key) return SERVICE_DISPLAY_LABELS[key];
  return String(service ?? "");
}

// ---------------------------------------------------------------------------
// HOTEL ROOM MULTI-ROW MODEL
// ---------------------------------------------------------------------------
export interface HotelRoomItem {
  roomType: string;
  rooms: number;
  sellRate: number;
  costRate: number;
  nights?: number;
}

export function computeHotelRoomItems(
  items: HotelRoomItem[],
  defaultNights = 1
): { sell: number; hpp: number; totalRooms: number } {
  let sell = 0;
  let hpp = 0;
  let totalRooms = 0;
  for (const item of items) {
    const rooms = Number(item.rooms) || 0;
    const nights = Number(item.nights) > 0 ? Number(item.nights) : defaultNights;
    const sRate = Number(item.sellRate) || 0;
    const cRate = Number(item.costRate) || 0;
    sell += rooms * nights * sRate;
    hpp += rooms * nights * cRate;
    totalRooms += rooms;
  }
  return { sell, hpp, totalRooms };
}

// ---------------------------------------------------------------------------
// LA B2B (LAND ARRANGEMENT B2B) INTEGRATED COMPONENT MODEL
// ---------------------------------------------------------------------------
export type OtherComponentType =
  | "handling"
  | "catering"
  | "city_tour"
  | "al_baik"
  | "lounge"
  | "mutawwif"
  | "ziarah"
  | "badal"
  | "zamzam"
  | "other";

export type LaComponentType =
  | "hotel_makkah"
  | "hotel_madinah"
  | "vehicle"
  | "visa"
  | "haramain"
  | "handling_mutawwif"
  | OtherComponentType;

export const LA_COMPONENT_TYPE_LABELS: Record<LaComponentType, string> = {
  hotel_makkah: "Hotel Makkah",
  hotel_madinah: "Hotel Madinah",
  vehicle: "Armada / Transport Bus",
  visa: "Visa Umrah",
  haramain: "Kereta Cepat Haramain (HHR)",
  handling_mutawwif: "Handling & Mutawwif",
  handling: "Handling",
  catering: "Catering / Makanan",
  city_tour: "City Tour",
  al_baik: "Al Baik",
  lounge: "Lounge",
  mutawwif: "Muthawwif / Guide",
  ziarah: "Ziarah",
  badal: "Badal Umrah",
  zamzam: "Air Zamzam",
  other: "Lainnya / Kustom",
};

export interface OtherComponentPreset {
  type: OtherComponentType;
  label: string;
  defaultName: string;
  defaultUnit: string;
  unitOptions: readonly string[];
  usesDuration: boolean;
  durationLabel: string;
  defaultDuration: number;
  specLabel: string;
  specPlaceholder: string;
  subDetailLabel: string;
  subDetailPlaceholder: string;
  refLabel: string;
  refPlaceholder: string;
  hint: string;
}

export const OTHER_COMPONENT_PRESETS: readonly OtherComponentPreset[] = [
  {
    type: "handling",
    label: "Handling",
    defaultName: "Handling Bandara / Hotel",
    defaultUnit: "pax",
    unitOptions: ["pax", "grup", "trip", "layanan"],
    usesDuration: false,
    durationLabel: "Hari / Kali",
    defaultDuration: 1,
    specLabel: "Bandara / Terminal / Lokasi",
    specPlaceholder: "cth: JED Terminal 1 / Hotel Makkah",
    subDetailLabel: "Jenis Handling",
    subDetailPlaceholder: "cth: Arrival / Departure / VIP Fast Track",
    refLabel: "No. Flight / Ref",
    refPlaceholder: "cth: SV-817 / HDL-01",
    hint: "Handling kedatangan, kepulangan, bagasi, atau check-in.",
  },
  {
    type: "catering",
    label: "Catering",
    defaultName: "Catering Masakan Indonesia",
    defaultUnit: "pax",
    unitOptions: ["pax", "box", "porsi", "paket"],
    usesDuration: true,
    durationLabel: "Hari",
    defaultDuration: 1,
    specLabel: "Menu / Sesi Makan",
    specPlaceholder: "cth: Fullboard 3x/hari (Menu Nusantara)",
    subDetailLabel: "Kota / Lokasi Antar",
    subDetailPlaceholder: "cth: Hotel Makkah / Madinah",
    refLabel: "Ref. Dapur / Catering",
    refPlaceholder: "cth: CAT-MAK-04",
    hint: "Tarif per pax/box × jumlah hari atau frekuensi makan.",
  },
  {
    type: "city_tour",
    label: "City Tour",
    defaultName: "City Tour",
    defaultUnit: "pax",
    unitOptions: ["pax", "grup", "bus", "paket"],
    usesDuration: true,
    durationLabel: "Hari",
    defaultDuration: 1,
    specLabel: "Kota / Rute & Destinasi",
    specPlaceholder: "cth: Thaif — Masjid Ibnu Abbas, Teleferic",
    subDetailLabel: "Titik Jemput / Jam",
    subDetailPlaceholder: "cth: Lobi Hotel 07:00",
    refLabel: "Ref. Tour / Voucher",
    refPlaceholder: "cth: CT-THF-02",
    hint: "Program wisata kota (Thaif, Jeddah, Al-Ula, dll.).",
  },
  {
    type: "al_baik",
    label: "Al Baik",
    defaultName: "Paket Makan Al Baik",
    defaultUnit: "box",
    unitOptions: ["box", "porsi", "pax", "paket"],
    usesDuration: false,
    durationLabel: "Kali",
    defaultDuration: 1,
    specLabel: "Varian Menu & Cabang",
    specPlaceholder: "cth: 4pcs Spicy + Garlic + Minum",
    subDetailLabel: "Lokasi Antar / Jam",
    subDetailPlaceholder: "cth: Bus Bandara JED / 13:00",
    refLabel: "No. Order / Antrian",
    refPlaceholder: "cth: AB-104",
    hint: "Pesanan box/porsi Al Baik (default 1× antar).",
  },
  {
    type: "lounge",
    label: "Lounge",
    defaultName: "Airport Lounge Access",
    defaultUnit: "pax",
    unitOptions: ["pax", "tamu", "voucher"],
    usesDuration: false,
    durationLabel: "Sesi",
    defaultDuration: 1,
    specLabel: "Bandara / Nama Lounge",
    specPlaceholder: "cth: CGK T3 Saphire / JED Welcome Lounge",
    subDetailLabel: "Jam Akses / Flight",
    subDetailPlaceholder: "cth: 08:00–11:00 · GA-980",
    refLabel: "Kode Voucher / Ref",
    refPlaceholder: "cth: LNG-CGK-19",
    hint: "Akses lounge keberangkatan, transit, atau kedatangan.",
  },
  {
    type: "mutawwif",
    label: "Muthawwif / Guide",
    defaultName: "Jasa Muthawwif / Guide",
    defaultUnit: "orang",
    unitOptions: ["orang", "grup", "pax", "paket"],
    usesDuration: true,
    durationLabel: "Hari",
    defaultDuration: 1,
    specLabel: "Area / Bahasa",
    specPlaceholder: "cth: Makkah & Madinah (Indonesia)",
    subDetailLabel: "Cakupan Tugas",
    subDetailPlaceholder: "cth: Umrah Pertama + Ziarah",
    refLabel: "Nama / Ref Petugas",
    refPlaceholder: "cth: Ust. Ahmad",
    hint: "Pembimbing ibadah, muthawwif, atau muthawwifah.",
  },
  {
    type: "ziarah",
    label: "Ziarah",
    defaultName: "Program Ziarah",
    defaultUnit: "pax",
    unitOptions: ["pax", "grup", "paket"],
    usesDuration: true,
    durationLabel: "Hari",
    defaultDuration: 1,
    specLabel: "Kota & Titik Ziarah",
    specPlaceholder: "cth: Ziarah Dalam Madinah / Makkah",
    subDetailLabel: "Jam Berangkat",
    subDetailPlaceholder: "cth: 06:30 WAS",
    refLabel: "Ref. Operasional",
    refPlaceholder: "cth: ZRH-05",
    hint: "Program ziarah Makkah, Madinah, Hudaibiyah, atau Badar.",
  },
  {
    type: "badal",
    label: "Badal Umrah",
    defaultName: "Layanan Badal Umrah",
    defaultUnit: "pax",
    unitOptions: ["pax", "orang", "paket"],
    usesDuration: false,
    durationLabel: "Kali",
    defaultDuration: 1,
    specLabel: "Atas Nama / Keterangan",
    specPlaceholder: "cth: Alm. H. Fulan bin Fulan",
    subDetailLabel: "Pelaksana / Output",
    subDetailPlaceholder: "cth: Sertifikat + Dokumentasi",
    refLabel: "No. Sertifikat / Ref",
    refPlaceholder: "cth: BDL-2026-01",
    hint: "Pelaksanaan badal umrah beserta sertifikat/dokumentasi.",
  },
  {
    type: "zamzam",
    label: "Air Zamzam",
    defaultName: "Air Zamzam 5L",
    defaultUnit: "galon",
    unitOptions: ["galon", "dus", "box", "pax"],
    usesDuration: false,
    durationLabel: "Kali",
    defaultDuration: 1,
    specLabel: "Lokasi Ambil / Antar",
    specPlaceholder: "cth: Bandara JED / Hotel Makkah",
    subDetailLabel: "Kemasan / Catatan",
    subDetailPlaceholder: "cth: 5L Resmi Siap Bagasi",
    refLabel: "Ref. Kuota / Order",
    refPlaceholder: "cth: ZMZ-40",
    hint: "Pengadaan galon air zamzam atau air mineral rombongan.",
  },
  {
    type: "other",
    label: "Lainnya / Kustom",
    defaultName: "Layanan Kustom",
    defaultUnit: "unit",
    unitOptions: ["unit", "pax", "paket", "box", "grup", "trip", "hari"],
    usesDuration: false,
    durationLabel: "Hari / Kali",
    defaultDuration: 1,
    specLabel: "Spesifikasi / Lokasi",
    specPlaceholder: "Isi detail layanan, lokasi, atau spesifikasi",
    subDetailLabel: "Sub-detail / Tipe",
    subDetailPlaceholder: "Opsional (cth: Kursi roda, SIM card, laundry)",
    refLabel: "Ref / Voucher (Opsional)",
    refPlaceholder: "cth: OTH-01",
    hint: "Komponen bebas — nama, satuan, dan pengali hari dapat disesuaikan.",
  },
];

export function getOtherComponentPreset(type: string): OtherComponentPreset {
  return (
    OTHER_COMPONENT_PRESETS.find((p) => p.type === type) ||
    OTHER_COMPONENT_PRESETS[OTHER_COMPONENT_PRESETS.length - 1]
  );
}

export function createOtherComponentItem(
  type: OtherComponentType = "handling",
  opts: { defaultPax?: number; defaultDays?: number; startDate?: string; idSuffix?: string } = {}
): LaComponentItem {
  const preset = getOtherComponentPreset(type);
  const qty =
    preset.defaultUnit === "pax" && opts.defaultPax && opts.defaultPax > 0
      ? Math.max(1, Math.floor(opts.defaultPax))
      : 1;
  const dur = preset.usesDuration
    ? Math.max(1, Math.floor(opts.defaultDays || preset.defaultDuration || 1))
    : 1;
  const sDate = opts.startDate || "";
  return {
    id: `oth-${Date.now()}-${opts.idSuffix || Math.random().toString(36).slice(2, 6)}`,
    type: preset.type,
    name: preset.defaultName,
    quantity: qty,
    unit: preset.defaultUnit,
    daysOrNights: dur,
    sellRate: 0,
    costRate: 0,
    subtotalSell: 0,
    subtotalCost: 0,
    startDate: sDate || undefined,
    endDate: sDate && dur > 1 ? addDays(sDate, dur) : undefined,
    confirmationCode: "",
    route: "",
    roomType: "",
    notes: "",
  };
}

export interface LaComponentItem {
  id: string;
  type: LaComponentType;
  name: string;
  description?: string;
  reference?: string;
  vendorId?: number | null;
  vendorName?: string;
  confirmationCode?: string; // Hotel confirmation / Voucher No / PNR / SPJ
  startDate?: string;
  endDate?: string;
  quantity: number;          // e.g. 5 kamar, 1 bus, 35 pax
  unit: string;              // "kamar", "unit", "pax", "paket"
  daysOrNights?: number;     // e.g. 4 malam, 8 hari
  sellRate: number;
  costRate: number;
  subtotalSell: number;
  subtotalCost: number;
  roomType?: string;
  route?: string;
  tripType?: TripType;
  seatClass?: SeatClass;
  notes?: string;
  hasConflict?: boolean;
  conflictReason?: string;
}

export type TripType = "ONE_WAY" | "RETURN" | "MULTI";
export const TRIP_TYPE_OPTIONS: ReadonlyArray<{ value: TripType; label: string }> = [
  { value: "ONE_WAY", label: "One Way" },
  { value: "RETURN", label: "Return" },
  { value: "MULTI", label: "Multi" },
];

export type SeatClass = "ECONOMY" | "BUSINESS";
export const SEAT_CLASS_OPTIONS: ReadonlyArray<{ value: SeatClass; label: string }> = [
  { value: "ECONOMY", label: "Economy" },
  { value: "BUSINESS", label: "Business" },
];

export function normalizeTripType(value: unknown): TripType | undefined {
  const s = String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!s) return undefined;
  if (s === "ONE_WAY" || s === "ONEWAY" || s === "SEKALI_JALAN") return "ONE_WAY";
  if (s === "RETURN" || s === "ROUND_TRIP" || s === "ROUNDTRIP" || s === "PP") return "RETURN";
  if (s === "MULTI" || s === "MULTI_CITY" || s === "MULTICITY" || s === "MULTI_ROUTE" || s === "MULTI_TRIP") return "MULTI";
  return undefined;
}

export function formatTripTypeLabel(value: unknown): string {
  const norm = normalizeTripType(value);
  if (norm === "ONE_WAY") return "One Way";
  if (norm === "RETURN") return "Return";
  if (norm === "MULTI") return "Multi";
  return "";
}

export function normalizeSeatClass(value: unknown): SeatClass | undefined {
  const s = String(value || "").trim().toUpperCase();
  if (!s) return undefined;
  if (s === "ECONOMY" || s === "EKONOMI" || s === "ECO") return "ECONOMY";
  if (s === "BUSINESS" || s === "BISNIS" || s === "BUSSINES" || s === "BUSINES" || s === "VIP") return "BUSINESS";
  return undefined;
}

export function formatSeatClassLabel(value: unknown): string {
  const norm = normalizeSeatClass(value);
  if (norm === "ECONOMY") return "Economy";
  if (norm === "BUSINESS") return "Business";
  return "";
}

export interface LaDoubleBookingConflict {
  componentId: string;
  componentType: LaComponentType;
  componentName: string;
  conflictBookingId: number;
  conflictBookingRef: string;
  conflictService: string;
  conflictDates: string;
  message: string;
}

/**
 * Sums component subtotals using exact fixed-point decimal arithmetic (HALF_UP to 2 decimals).
 */
export function sumLaComponentsDecimal(
  items: LaComponentItem[]
): {
  totalSellStr: string;
  totalHppStr: string;
  itemSubtotals: Array<{ subtotalSellStr: string; subtotalCostStr: string }>;
} {
  let totalSellStr = "0";
  let totalHppStr = "0";
  const itemSubtotals: Array<{ subtotalSellStr: string; subtotalCostStr: string }> = [];
  for (const item of items) {
    const qtyNum = Number(item.quantity);
    const multNum = Number(item.daysOrNights);
    const sRateNum = Number(item.sellRate);
    const cRateNum = Number(item.costRate);
    const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 0;
    const mult = Number.isFinite(multNum) && multNum > 0 ? multNum : 1;
    const sRate = Number.isFinite(sRateNum) && sRateNum > 0 ? sRateNum : 0;
    const cRate = Number.isFinite(cRateNum) && cRateNum > 0 ? cRateNum : 0;
    const factor = mulDecimals(qty, mult);
    const subtotalSellStr = roundDecimal(mulDecimals(factor, sRate), 2, "HALF_UP");
    const subtotalCostStr = roundDecimal(mulDecimals(factor, cRate), 2, "HALF_UP");
    itemSubtotals.push({ subtotalSellStr, subtotalCostStr });
    totalSellStr = addDecimals(totalSellStr, subtotalSellStr);
    totalHppStr = addDecimals(totalHppStr, subtotalCostStr);
  }
  return {
    totalSellStr: roundDecimal(totalSellStr, 2, "HALF_UP"),
    totalHppStr: roundDecimal(totalHppStr, 2, "HALF_UP"),
    itemSubtotals,
  };
}

/**
 * Calculates total sell and HPP from all LA / Other components with exact zero discrepancy.
 */
export function computeLaComponents(
  items: LaComponentItem[],
  totalPax = 1
): {
  totalSell: number;
  totalHpp: number;
  totalProfit: number;
  sellPerPax: number;
  hppPerPax: number;
  discrepancy: number; // strictly 0.00
} {
  const { totalSellStr, totalHppStr, itemSubtotals } = sumLaComponentsDecimal(items);
  items.forEach((item, idx) => {
    item.subtotalSell = Number(itemSubtotals[idx].subtotalSellStr);
    item.subtotalCost = Number(itemSubtotals[idx].subtotalCostStr);
  });
  const totalProfitStr = roundDecimal(subDecimals(totalSellStr, totalHppStr), 2, "HALF_UP");
  const pax = Math.max(1, Number.isFinite(totalPax) ? totalPax : 1);
  const sellPerPax = Number(divAndRound(totalSellStr, pax, 2, "HALF_UP"));
  const hppPerPax = Number(divAndRound(totalHppStr, pax, 2, "HALF_UP"));

  return {
    totalSell: Number(totalSellStr),
    totalHpp: Number(totalHppStr),
    totalProfit: Number(totalProfitStr),
    sellPerPax,
    hppPerPax,
    discrepancy: 0,
  };
}

// ---------------------------------------------------------------------------
// LA B2B SUMMARY MODE (TANPA RINCIAN KOMPONEN)
// Direct line items: Item Produk, Qty, Check in, Check Out, Durasi,
// Harga Satuan, Diskon (%), Total (+ optional HPP costRate for margin/AP).
// ---------------------------------------------------------------------------
export type LaBookingMode = "COMPONENTS" | "SUMMARY";

export interface LaSummaryLineItem {
  id: string;
  productName: string;       // Item Produk
  quantity: number;          // Qty (> 0)
  unit?: string;             // e.g. "pax", "paket", "unit", "grup"
  checkIn: string;           // Check in (YYYY-MM-DD)
  checkOut: string;          // Check Out (YYYY-MM-DD)
  duration: number;          // Durasi (>= 1, synced with checkIn/checkOut)
  unitPrice: number;         // Harga Satuan (Sell, clientCurrency)
  discountPercent: number;   // Diskon % (0..100)
  total: number;             // Exact decimal: Qty × Harga Satuan × (1 - Diskon/100)
  costRate: number;          // HPP Satuan (vendorCurrency, >= 0)
  subtotalCost: number;      // Exact decimal: Qty × costRate
}

export function isLaSummaryMode(
  details?: Pick<ServiceDetails, "laMode" | "hideComponentBreakdown" | "laSummaryItems" | "isLaB2B"> | null,
  service?: string
): boolean {
  if (!details) return false;
  const isLa = service === "LA B2B" || details.isLaB2B === true || !service;
  if (!isLa) return false;
  return details.laMode === "SUMMARY" || details.hideComponentBreakdown === true;
}

export function calcDurationDays(checkIn: string, checkOut: string, fallback = 1): number {
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoRe.test(checkIn) || !isoRe.test(checkOut)) return Math.max(1, Math.floor(fallback || 1));
  const a = new Date(`${checkIn}T12:00:00`).getTime();
  const b = new Date(`${checkOut}T12:00:00`).getTime();
  const days = Math.round((b - a) / 86400000);
  return days >= 1 ? days : 1;
}

export function createDefaultLaSummaryItem(opts: {
  idSuffix?: string;
  productName?: string;
  quantity?: number;
  unit?: string;
  checkIn?: string;
  checkOut?: string;
  duration?: number;
  unitPrice?: number;
  discountPercent?: number;
  costRate?: number;
} = {}): LaSummaryLineItem {
  const dur = Math.max(1, Math.floor(opts.duration || 1));
  const checkIn = opts.checkIn && /^\d{4}-\d{2}-\d{2}$/.test(opts.checkIn) ? opts.checkIn : "";
  const checkOut =
    opts.checkOut && /^\d{4}-\d{2}-\d{2}$/.test(opts.checkOut)
      ? opts.checkOut
      : checkIn
      ? addDays(checkIn, dur)
      : "";
  const resolvedDur = checkIn && checkOut ? calcDurationDays(checkIn, checkOut, dur) : dur;
  const quantity = opts.quantity !== undefined && opts.quantity > 0 ? opts.quantity : 1;
  const unitPrice = opts.unitPrice !== undefined && opts.unitPrice >= 0 ? opts.unitPrice : 0;
  const discountPercent = Math.min(100, Math.max(0, opts.discountPercent ?? 0));
  const costRate = opts.costRate !== undefined && opts.costRate >= 0 ? opts.costRate : 0;
  const item: LaSummaryLineItem = {
    id: `las-${Date.now()}-${opts.idSuffix || Math.random().toString(36).slice(2, 6)}`,
    productName: opts.productName ?? "",
    quantity,
    unit: opts.unit || "paket",
    checkIn,
    checkOut,
    duration: resolvedDur,
    unitPrice,
    discountPercent,
    total: 0,
    costRate,
    subtotalCost: 0,
  };
  const dec = sumLaSummaryItemsDecimal([item]);
  item.total = Number(dec.itemTotals[0].totalStr);
  item.subtotalCost = Number(dec.itemTotals[0].subtotalCostStr);
  return item;
}

export function normalizeLaSummaryItems(
  rawItems: Array<Record<string, unknown>>
): LaSummaryLineItem[] {
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  return rawItems.map((raw, idx) => {
    const rawCheckIn = String(raw.checkIn || raw.startDate || "").trim().slice(0, 10);
    const rawCheckOut = String(raw.checkOut || raw.endDate || "").trim().slice(0, 10);
    const checkIn = isoRe.test(rawCheckIn) ? rawCheckIn : "";
    const checkOut = isoRe.test(rawCheckOut) ? rawCheckOut : "";
    const explicitDur = Number(raw.duration ?? raw.daysOrNights ?? raw.day);
    const duration =
      Number.isFinite(explicitDur) && explicitDur >= 1
        ? Math.floor(explicitDur)
        : checkIn && checkOut
        ? calcDurationDays(checkIn, checkOut, 1)
        : 1;
    const qtyNum = Number(raw.quantity ?? raw.qty);
    const quantity = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 0;
    const priceNum = Number(raw.unitPrice ?? raw.sellRate ?? raw.price);
    const unitPrice = Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0;
    const discNum = Number(raw.discountPercent ?? raw.discount ?? 0);
    const discountPercent = Number.isFinite(discNum) ? Math.min(100, Math.max(0, discNum)) : 0;
    const costNum = Number(raw.costRate ?? raw.hppRate ?? 0);
    const costRate = Number.isFinite(costNum) && costNum >= 0 ? costNum : 0;
    const finalCheckOut = checkOut || (checkIn && duration > 0 ? addDays(checkIn, duration) : "");
    return {
      id: String(raw.id || `las-${Date.now()}-${idx}`).trim().slice(0, 80),
      productName: String(raw.productName ?? raw.name ?? raw.description ?? "").trim().slice(0, 200),
      quantity,
      unit: String(raw.unit || "paket").trim().slice(0, 40) || "paket",
      checkIn,
      checkOut: finalCheckOut,
      duration,
      unitPrice,
      discountPercent,
      total: 0,
      costRate,
      subtotalCost: 0,
    };
  });
}

/**
 * Exact fixed-point decimal calculation for LA B2B Summary items.
 * Formula: Qty × Harga Satuan × (1 - Diskon/100) (Durasi is schedule info only, not multiplied),
 * rounded HALF_UP to 2 decimals with zero intermediate division drift.
 */
export function sumLaSummaryItemsDecimal(
  items: LaSummaryLineItem[]
): {
  grossSellStr: string;
  discountTotalStr: string;
  totalSellStr: string;
  totalHppStr: string;
  itemTotals: Array<{
    grossStr: string;
    discountStr: string;
    totalStr: string;
    subtotalCostStr: string;
  }>;
} {
  let grossSellStr = "0";
  let discountTotalStr = "0";
  let totalSellStr = "0";
  let totalHppStr = "0";
  const itemTotals: Array<{
    grossStr: string;
    discountStr: string;
    totalStr: string;
    subtotalCostStr: string;
  }> = [];

  for (const item of items) {
    const qtyNum = Number(item.quantity);
    const priceNum = Number(item.unitPrice);
    const discNum = Number(item.discountPercent);
    const costNum = Number(item.costRate);

    const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 0;
    const price = Number.isFinite(priceNum) && priceNum > 0 ? priceNum : 0;
    const disc = Number.isFinite(discNum) ? Math.min(100, Math.max(0, discNum)) : 0;
    const cost = Number.isFinite(costNum) && costNum > 0 ? costNum : 0;

    const grossRaw = mulDecimals(qty, price);
    const grossStr = roundDecimal(grossRaw, 2, "HALF_UP");
    const keepPct = subDecimals(100, disc);
    const totalStr = divAndRound(mulDecimals(grossRaw, keepPct), 100, 2, "HALF_UP");
    const discountStr = roundDecimal(subDecimals(grossStr, totalStr), 2, "HALF_UP");
    const subtotalCostStr = roundDecimal(mulDecimals(qty, cost), 2, "HALF_UP");

    itemTotals.push({ grossStr, discountStr, totalStr, subtotalCostStr });
    grossSellStr = addDecimals(grossSellStr, grossStr);
    discountTotalStr = addDecimals(discountTotalStr, discountStr);
    totalSellStr = addDecimals(totalSellStr, totalStr);
    totalHppStr = addDecimals(totalHppStr, subtotalCostStr);
  }

  return {
    grossSellStr: roundDecimal(grossSellStr, 2, "HALF_UP"),
    discountTotalStr: roundDecimal(discountTotalStr, 2, "HALF_UP"),
    totalSellStr: roundDecimal(totalSellStr, 2, "HALF_UP"),
    totalHppStr: roundDecimal(totalHppStr, 2, "HALF_UP"),
    itemTotals,
  };
}

export function computeLaSummaryItems(
  items: LaSummaryLineItem[],
  totalPax = 1
): {
  grossSell: number;
  discountTotal: number;
  totalSell: number;
  totalHpp: number;
  totalProfit: number;
  totalQty: number;
  maxDuration: number;
  minCheckIn: string;
  maxCheckOut: string;
  sellPerPax: number;
  hppPerPax: number;
  discrepancy: number;
} {
  const dec = sumLaSummaryItemsDecimal(items);
  let totalQty = 0;
  let maxDuration = 1;
  const checkIns: string[] = [];
  const checkOuts: string[] = [];

  items.forEach((item, idx) => {
    item.total = Number(dec.itemTotals[idx].totalStr);
    item.subtotalCost = Number(dec.itemTotals[idx].subtotalCostStr);
    totalQty += Number(item.quantity) || 0;
    const d = Math.max(1, Number(item.duration) || 1);
    if (d > maxDuration) maxDuration = d;
    if (item.checkIn && /^\d{4}-\d{2}-\d{2}$/.test(item.checkIn)) checkIns.push(item.checkIn);
    if (item.checkOut && /^\d{4}-\d{2}-\d{2}$/.test(item.checkOut)) checkOuts.push(item.checkOut);
  });

  checkIns.sort();
  checkOuts.sort();

  const totalProfitStr = roundDecimal(subDecimals(dec.totalSellStr, dec.totalHppStr), 2, "HALF_UP");
  const pax = Math.max(1, Number.isFinite(totalPax) ? totalPax : (totalQty > 0 ? totalQty : 1));
  const sellPerPax = Number(divAndRound(dec.totalSellStr, pax, 2, "HALF_UP"));
  const hppPerPax = Number(divAndRound(dec.totalHppStr, pax, 2, "HALF_UP"));

  return {
    grossSell: Number(dec.grossSellStr),
    discountTotal: Number(dec.discountTotalStr),
    totalSell: Number(dec.totalSellStr),
    totalHpp: Number(dec.totalHppStr),
    totalProfit: Number(totalProfitStr),
    totalQty: Math.round(totalQty * 100) / 100,
    maxDuration,
    minCheckIn: checkIns[0] || "",
    maxCheckOut: checkOuts[checkOuts.length - 1] || "",
    sellPerPax,
    hppPerPax,
    discrepancy: 0,
  };
}

/**
 * Detects double-booking conflicts across existing bookings for LA components.
 */
export function detectLaDoubleBookings(
  components: LaComponentItem[],
  existingBookings: Array<{
    id: number;
    reference: string;
    service: string;
    invoiceDate: string;
    serviceDetails?: string | null;
    description?: string;
    status?: string;
  }>,
  currentBookingId?: number
): LaDoubleBookingConflict[] {
  const conflicts: LaDoubleBookingConflict[] = [];

  for (const comp of components) {
    if (!comp.name || comp.name.trim().length < 2) continue;
    const compStart = comp.startDate;
    const compEnd = comp.endDate || compStart;
    if (!compStart) continue;

    for (const b of existingBookings) {
      if (currentBookingId && b.id === currentBookingId) continue;
      if (b.status === "Cancelled" || b.status === "Dibatalkan") continue;

      let bDetails: ServiceDetails | null = null;
      try {
        if (b.serviceDetails) bDetails = JSON.parse(b.serviceDetails);
      } catch {
        bDetails = null;
      }

      // 1. Hotel check (Makkah / Madinah)
      if (comp.type === "hotel_makkah" || comp.type === "hotel_madinah") {
        const compHotelClean = comp.name
          .toLowerCase()
          .replace(/hotel|makkah|madinah/gi, "")
          .trim();

        // Check if existing booking is a Hotel booking or has hotel
        if (b.service === "Hotel" || bDetails?.hotelName) {
          const bHotel = (bDetails?.hotelName || b.description || "")
            .toLowerCase()
            .replace(/hotel|makkah|madinah/gi, "")
            .trim();
          const bStart = b.invoiceDate;
          const bNights = bDetails?.quantities?.nights || 1;
          const bEnd = addDays(bStart, bNights);

          // Overlap check
          const datesOverlap = compStart < bEnd && (compEnd || compStart) > bStart;
          const nameMatches =
            compHotelClean.length > 2 &&
            (bHotel.includes(compHotelClean) || compHotelClean.includes(bHotel));

          if (datesOverlap && nameMatches) {
            conflicts.push({
              componentId: comp.id,
              componentType: comp.type,
              componentName: comp.name,
              conflictBookingId: b.id,
              conflictBookingRef: b.reference,
              conflictService: b.service,
              conflictDates: `${bStart} s/d ${bEnd}`,
              message: `Potensi overlap kamar ${comp.name} pada periode ${compStart} - ${compEnd} dengan booking ${b.reference} (${bStart} s/d ${bEnd}).`,
            });
          }
        }

        // Also check if existing booking is an LA B2B with hotel components
        if (bDetails?.laComponents && Array.isArray(bDetails.laComponents)) {
          for (const otherComp of bDetails.laComponents) {
            if (otherComp.type === "hotel_makkah" || otherComp.type === "hotel_madinah") {
              const otherHotelClean = (otherComp.name || "")
                .toLowerCase()
                .replace(/hotel|makkah|madinah/gi, "")
                .trim();
              const otherStart = otherComp.startDate || b.invoiceDate;
              const otherEnd =
                otherComp.endDate || addDays(otherStart, otherComp.daysOrNights || 1);
              const datesOverlap = compStart < otherEnd && (compEnd || compStart) > otherStart;
              const nameMatches =
                compHotelClean.length > 2 &&
                (otherHotelClean.includes(compHotelClean) ||
                  compHotelClean.includes(otherHotelClean));

              if (datesOverlap && nameMatches) {
                conflicts.push({
                  componentId: comp.id,
                  componentType: comp.type,
                  componentName: comp.name,
                  conflictBookingId: b.id,
                  conflictBookingRef: b.reference,
                  conflictService: "LA B2B",
                  conflictDates: `${otherStart} s/d ${otherEnd}`,
                  message: `Kamar ${comp.name} pada tanggal ${compStart} - ${compEnd} bertabrakan dengan komponen di ${b.reference}.`,
                });
              }
            }
          }
        }
      }

      // 2. Transport / Vehicle check
      if (comp.type === "vehicle") {
        const compRouteClean = (comp.route || comp.name)
          .toLowerCase()
          .replace(/bus|armada|sewa/gi, "")
          .trim();
        if (b.service === "Vehicle" || bDetails?.armadaRoute) {
          const bRoute = (bDetails?.armadaRoute || b.description || "")
            .toLowerCase()
            .replace(/bus|armada|sewa/gi, "")
            .trim();
          const bStart = b.invoiceDate;
          const bDays = bDetails?.quantities?.days || 1;
          const bEnd = addDays(bStart, bDays);

          const datesOverlap = compStart <= bEnd && (compEnd || compStart) >= bStart;
          const routeMatches =
            compRouteClean.length > 3 &&
            (bRoute.includes(compRouteClean) || compRouteClean.includes(bRoute));

          if (datesOverlap && routeMatches && comp.confirmationCode && b.reference.includes(comp.confirmationCode)) {
            conflicts.push({
              componentId: comp.id,
              componentType: comp.type,
              componentName: comp.name,
              conflictBookingId: b.id,
              conflictBookingRef: b.reference,
              conflictService: b.service,
              conflictDates: `${bStart} s/d ${bEnd}`,
              message: `Unit armada rute ${comp.name} bentrok tanggal di booking ${b.reference}.`,
            });
          }
        }
      }

      // 3. Confirmation code / PNR check (across all types)
      if (comp.confirmationCode && comp.confirmationCode.trim().length >= 4) {
        const code = comp.confirmationCode.trim().toLowerCase();
        if (
          b.reference.toLowerCase() === code ||
          (bDetails && JSON.stringify(bDetails).toLowerCase().includes(code))
        ) {
          conflicts.push({
            componentId: comp.id,
            componentType: comp.type,
            componentName: comp.name,
            conflictBookingId: b.id,
            conflictBookingRef: b.reference,
            conflictService: b.service,
            conflictDates: b.invoiceDate,
            message: `Nomor konfirmasi / voucher "${comp.confirmationCode}" sudah terpakai di booking ${b.reference}.`,
          });
        }
      }
    }
  }

  return conflicts;
}

// ---------------------------------------------------------------------------
// PAYMENT TENOR & KURS ACUAN DATA TYPES & HELPERS
// ---------------------------------------------------------------------------
export type PaymentTenorType =
  | "ACTUAL"
  | "FULL"
  | "2_TERMIN"
  | "3_TERMIN"
  | "4_TERMIN"
  | "CUSTOM"
  | "1x"
  | "2x"
  | "3x"
  | "4x"
  | "custom";

export type PaymentTenorMilestone = {
  termin: number;
  name: string;
  dueDate: string;
  percentage: number;
  amountOriginal: number;
  manualRate?: number;
  amountBaseIdr: number;
  paymentCurrency?: string;
  paymentAmount?: number;
  prevailingRate?: number;
  notes?: string;
};

export type PaymentTenor = {
  tenorType: PaymentTenorType;
  tenorCount: number;
  manualExchangeRate: number;
  originalCurrency: string;
  totalSellOriginal: number;
  totalSellIdr: number;
  milestones: PaymentTenorMilestone[];
  notes?: string;
};

export type ActualCashRealizationEntry = {
  termin: number;
  paymentId?: number;
  paymentNumber: string;
  label: string;
  transactionDate: string;
  paymentCurrency: string;
  paymentAmount: number;
  prevailingRate: number;
  baseAmountIdr: number;
  originCurrency: string;
  originRate: number;
  realizedOriginAmount: number;
  realizedPercentage: number;
  cumulativeOriginAmount: number;
  cumulativePercentage: number;
  remainingAfterOrigin: number;
  method?: string;
  approvalStatus?: string;
};

export type ActualCashTenorSummary = {
  mode: "ACTUAL_PAYMENT_REALIZATION";
  direction: "in" | "out";
  totalBillOriginal: number;
  originalCurrency: string;
  referenceRate: number;
  initialTemporaryRate?: number;
  averageTransactionRate?: number;
  isContractRateTemporary?: boolean;
  transactionRatesUsed?: number[];
  totalBillIdrAtReference: number;
  totalPaidOrigin: number;
  totalPaidIdr: number;
  weightedEffectiveRate: number;
  realizedPercentage: number;
  remainingOrigin: number;
  remainingPercentage: number;
  remainingIdrAtReference: number;
  entries: ActualCashRealizationEntry[];
};

export type ComputeTenorOptions = {
  totalOriginal?: number;
  totalSellOriginal?: number;
  manualExchangeRate?: number;
  manualRate?: number;
  currency?: string;
  type?: PaymentTenorType;
  tenorType?: PaymentTenorType;
  startDate?: string;
  invoiceDate?: string;
  customMilestones?: Partial<PaymentTenorMilestone>[];
};

export const DEFAULT_MANUAL_KURS: Record<string, number> = {
  SAR: 4250,
  USD: 16250,
  IDR: 1,
};

export function getDefaultManualRate(currency: string): number {
  const cur = String(currency || "SAR").toUpperCase();
  return DEFAULT_MANUAL_KURS[cur] || (cur === "IDR" ? 1 : 4250);
}

export function computeTenorSchedule(
  arg1: number | ComputeTenorOptions,
  arg2?: number,
  arg3?: string,
  arg4?: PaymentTenorType,
  arg5?: string,
  arg6?: Partial<PaymentTenorMilestone>[]
): PaymentTenor {
  let totalSellOriginal = 0;
  let manualRate = 0;
  let currency = "SAR";
  let tenorType: PaymentTenorType = "ACTUAL";
  let invoiceDate = new Date().toISOString().slice(0, 10);
  let customMilestones: Partial<PaymentTenorMilestone>[] | undefined = undefined;

  if (typeof arg1 === "object" && arg1 !== null) {
    totalSellOriginal = arg1.totalOriginal ?? arg1.totalSellOriginal ?? 0;
    manualRate = arg1.manualExchangeRate ?? arg1.manualRate ?? 0;
    currency = arg1.currency || "SAR";
    tenorType = arg1.type || arg1.tenorType || "ACTUAL";
    invoiceDate = arg1.startDate || arg1.invoiceDate || new Date().toISOString().slice(0, 10);
    customMilestones = arg1.customMilestones;
  } else {
    totalSellOriginal = Number(arg1) || 0;
    manualRate = Number(arg2) || 0;
    currency = String(arg3 || "SAR");
    tenorType = arg4 || "ACTUAL";
    invoiceDate = arg5 || new Date().toISOString().slice(0, 10);
    customMilestones = arg6;
  }

  // Normalize tenorType (defaults to flexible ACTUAL rather than rigid mandatory %)
  let normalizedType: PaymentTenorType = "ACTUAL";
  if (tenorType === "ACTUAL") normalizedType = "ACTUAL";
  else if (tenorType === "FULL" || tenorType === "1x") normalizedType = "FULL";
  else if (tenorType === "2_TERMIN" || tenorType === "2x") normalizedType = "2_TERMIN";
  else if (tenorType === "3_TERMIN" || tenorType === "3x") normalizedType = "3_TERMIN";
  else if (tenorType === "4_TERMIN" || tenorType === "4x") normalizedType = "4_TERMIN";
  else if (tenorType === "CUSTOM" || tenorType === "custom") normalizedType = "CUSTOM";

  const cur = String(currency || "SAR").toUpperCase();
  const rate = Number(manualRate) > 0 ? Number(manualRate) : getDefaultManualRate(cur);
  const totalSell = Math.max(0, Number(totalSellOriginal) || 0);
  const totalIdr = Math.round(totalSell * rate);

  if (normalizedType === "ACTUAL") {
    const milestones: PaymentTenorMilestone[] =
      customMilestones && customMilestones.length > 0
        ? customMilestones.map((m, idx) => {
            const amtOrig = Number(m.amountOriginal) || 0;
            const mRate = Number(m.manualRate) > 0 ? Number(m.manualRate) : rate;
            const amtIdr = Number(m.amountBaseIdr) > 0 ? Math.round(Number(m.amountBaseIdr)) : Math.round(amtOrig * mRate);
            const pct = totalSell > 0 ? Number(((amtOrig / totalSell) * 100).toFixed(1)) : Number(m.percentage) || 0;
            return {
              termin: Number(m.termin) || idx + 1,
              name: m.name ? String(m.name).trim() : `Pembayaran Aktual Tahap ${idx + 1}`,
              dueDate: m.dueDate ? String(m.dueDate).slice(0, 10) : invoiceDate,
              percentage: pct,
              amountOriginal: Number(amtOrig.toFixed(2)),
              manualRate: mRate,
              amountBaseIdr: amtIdr,
              paymentCurrency: m.paymentCurrency,
              paymentAmount: m.paymentAmount,
              prevailingRate: m.prevailingRate,
              notes: m.notes ? String(m.notes) : undefined,
            };
          })
        : [
            {
              termin: 1,
              name: "Sesuai Pembayaran Aktual & Kurs Berlaku (Tanpa Batas % Wajib)",
              dueDate: invoiceDate,
              percentage: 0,
              amountOriginal: Number(totalSell.toFixed(2)),
              manualRate: rate,
              amountBaseIdr: totalIdr,
            },
          ];
    return {
      tenorType: "ACTUAL",
      tenorCount: milestones.length,
      manualExchangeRate: rate,
      originalCurrency: cur,
      totalSellOriginal: totalSell,
      totalSellIdr: totalIdr,
      milestones,
      notes: "Realisasi tenor dihitung sesuai pembayaran aktual dan kurs yang berlaku (tanpa persentase wajib bayar).",
    };
  }

  let pcts: { name: string; pct: number; dayOffset: number }[] = [];
  if (normalizedType === "FULL") {
    pcts = [{ name: "Pelunasan Penuh (100%)", pct: 100, dayOffset: 0 }];
  } else if (normalizedType === "2_TERMIN") {
    pcts = [
      { name: "Termin 1 (Uang Muka / DP 50%)", pct: 50, dayOffset: 0 },
      { name: "Termin 2 (Pelunasan 50%)", pct: 50, dayOffset: 14 },
    ];
  } else if (normalizedType === "4_TERMIN") {
    pcts = [
      { name: "Termin 1 (DP 25%)", pct: 25, dayOffset: 0 },
      { name: "Termin 2 (Cicilan 25%)", pct: 25, dayOffset: 15 },
      { name: "Termin 3 (Cicilan 25%)", pct: 25, dayOffset: 30 },
      { name: "Termin 4 (Pelunasan 25%)", pct: 25, dayOffset: 45 },
    ];
  } else if (normalizedType === "CUSTOM" && customMilestones && customMilestones.length > 0) {
    let runningSum = 0;
    const count = customMilestones.length;
    const milestones: PaymentTenorMilestone[] = customMilestones.map((m, idx) => {
      const isLast = idx === count - 1;
      const pct = Number(m.percentage) || (100 / count);
      let amountOrig = Number((totalSell * (pct / 100)).toFixed(2));
      if (isLast) {
        amountOrig = Number(Math.max(0, totalSell - runningSum).toFixed(2));
      } else {
        runningSum += amountOrig;
      }
      const amountIdr = Math.round(amountOrig * rate);
      return {
        termin: idx + 1,
        name: m.name ? String(m.name).trim() : (idx === 0 ? "Termin 1 (DP)" : isLast ? `Termin ${idx + 1} (Pelunasan)` : `Termin ${idx + 1}`),
        dueDate: m.dueDate ? String(m.dueDate).slice(0, 10) : addDays(invoiceDate, idx * 14),
        percentage: Number(pct.toFixed(1)),
        amountOriginal: amountOrig,
        manualRate: rate,
        amountBaseIdr: amountIdr,
        notes: m.notes ? String(m.notes) : undefined,
      };
    });
    return {
      tenorType: "CUSTOM",
      tenorCount: milestones.length,
      manualExchangeRate: rate,
      originalCurrency: cur,
      totalSellOriginal: totalSell,
      totalSellIdr: totalIdr,
      milestones,
    };
  } else {
    // 3_TERMIN preset when explicitly chosen
    pcts = [
      { name: "Termin 1 (DP 30%)", pct: 30, dayOffset: 0 },
      { name: "Termin 2 (Cicilan Tahap 2 40%)", pct: 40, dayOffset: 15 },
      { name: "Termin 3 (Pelunasan Akhir 30%)", pct: 30, dayOffset: 30 },
    ];
  }

  let runningOrig = 0;
  const milestones: PaymentTenorMilestone[] = pcts.map((p, idx) => {
    const isLast = idx === pcts.length - 1;
    let amountOrig = Number((totalSell * (p.pct / 100)).toFixed(2));
    if (isLast) {
      amountOrig = Number(Math.max(0, totalSell - runningOrig).toFixed(2));
    } else {
      runningOrig += amountOrig;
    }
    const amountIdr = Math.round(amountOrig * rate);
    return {
      termin: idx + 1,
      name: p.name,
      dueDate: addDays(invoiceDate, p.dayOffset),
      percentage: p.pct,
      amountOriginal: amountOrig,
      manualRate: rate,
      amountBaseIdr: amountIdr,
    };
  });

  return {
    tenorType: normalizedType,
    tenorCount: milestones.length,
    manualExchangeRate: rate,
    originalCurrency: cur,
    totalSellOriginal: totalSell,
    totalSellIdr: totalIdr,
    milestones,
  };
}

export function extractPaymentTenorFromBooking(booking: {
  serviceDetails?: string | null;
  sell?: string | number;
  currency?: string;
  clientCurrency?: string;
  invoiceDate?: string;
}): PaymentTenor | null {
  if (!booking) return null;
  let storedManualRate = 0;
  if (booking.serviceDetails) {
    try {
      const parsed = JSON.parse(booking.serviceDetails);
      if (parsed && typeof parsed === "object") {
        if (Number(parsed.manualExchangeRate) > 0) {
          storedManualRate = Number(parsed.manualExchangeRate);
        }
        if (parsed.paymentTenor) {
          return parsed.paymentTenor as PaymentTenor;
        }
      }
    } catch {
      // ignore
    }
  }
  const sellNum = Number(booking.sell) || 0;
  if (sellNum <= 0) return null;
  const cur = String(booking.clientCurrency || booking.currency || "SAR").toUpperCase();
  const rate = cur === "IDR" ? 1 : (storedManualRate > 0 ? storedManualRate : getDefaultManualRate(cur));
  return computeTenorSchedule(sellNum, rate, cur, "ACTUAL", booking.invoiceDate || new Date().toISOString().slice(0, 10));
}

export function extractBookingEditLogs(booking: { serviceDetails?: string | null } | null | undefined): BookingEditLogEntry[] {
  if (!booking?.serviceDetails) return [];
  try {
    const parsed = JSON.parse(booking.serviceDetails);
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.editLogs)) {
      return parsed.editLogs as BookingEditLogEntry[];
    }
  } catch {
    // ignore
  }
  return [];
}

export function computeDurationDays(startDate?: string | null, endDate?: string | null, fallback = 1): number {
  if (!startDate || !endDate) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return fallback;
  const a = new Date(`${startDate}T12:00:00`).getTime();
  const b = new Date(`${endDate}T12:00:00`).getTime();
  const diff = Math.round((b - a) / 86400000);
  return diff >= 0 ? Math.max(1, diff) : fallback;
}

export function normalizeTimeHHmm(raw?: string | null, fallback = ""): string {
  const s = String(raw || "").trim();
  const match = s.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (match) return `${match[1]}:${match[2]}`;
  return fallback;
}

export function extractTimeFromEtaEtd(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const match = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (!match) return "";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

export interface DateTimeDurationResult {
  days: number;
  nights: number;
  totalHours: number;
  calendarDays: number;
  hasExactTime: boolean;
  label: string;
}

export function computeDateTimeDuration({
  startDate,
  endDate,
  startTime,
  endTime,
  fallbackDays = 1,
}: {
  startDate?: string | null;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  fallbackDays?: number;
}): DateTimeDurationResult {
  const safeFallback = Math.max(1, Math.round(fallbackDays || 1));
  if (!startDate || !endDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return {
      days: safeFallback,
      nights: safeFallback,
      totalHours: safeFallback * 24,
      calendarDays: safeFallback,
      hasExactTime: false,
      label: `${safeFallback} Hari`,
    };
  }

  const aNoon = new Date(`${startDate}T12:00:00`).getTime();
  const bNoon = new Date(`${endDate}T12:00:00`).getTime();
  const calendarDiff = Math.round((bNoon - aNoon) / 86400000);
  const days = calendarDiff >= 0 ? Math.max(1, calendarDiff) : safeFallback;
  const nights = calendarDiff >= 1 ? calendarDiff : 1;

  const sTime = normalizeTimeHHmm(startTime);
  const eTime = normalizeTimeHHmm(endTime);
  if (sTime && eTime && calendarDiff >= 0) {
    const startMs = Date.parse(`${startDate}T${sTime}:00`);
    const endMs = Date.parse(`${endDate}T${eTime}:00`);
    if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
      const diffHours = Math.max(0, Math.round(((endMs - startMs) / 3600000) * 10) / 10);
      const label =
        calendarDiff === 0
          ? `1 Hari (${diffHours} jam)`
          : `${days} Hari (${diffHours} jam)`;
      return {
        days,
        nights,
        totalHours: diffHours,
        calendarDays: Math.max(0, calendarDiff),
        hasExactTime: true,
        label,
      };
    }
  }

  return {
    days,
    nights,
    totalHours: days * 24,
    calendarDays: Math.max(0, calendarDiff),
    hasExactTime: false,
    label: `${days} Hari`,
  };
}

// ---------------------------------------------------------------------------
// SERVICE DETAILS COMPREHENSIVE TYPE
// ---------------------------------------------------------------------------
export type ServiceDetails = {
  quantities: Record<string, number>;
  sellRate: number;
  costRate: number;
  sellCurrency?: string;
  costCurrency?: string;
  manualExchangeRate?: number;
  initialContractRate?: number;
  contractRateMode?: "TEMPORARY" | "AVERAGE_ACTUAL_PAYMENTS";
  contractRateTransactionCount?: number;
  contractRateHistory?: number[];
  vendorExchangeRate?: number;
  initialVendorExchangeRate?: number;
  vendorRateMode?: "TEMPORARY" | "AVERAGE_ACTUAL_PAYMENTS";
  vendorRateTransactionCount?: number;
  vendorRateHistory?: number[];
  paymentTenor?: PaymentTenor;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  startEta?: string;
  endEtd?: string;
  visaProduct?: string;
  fullGroup?: number;
  chargeSeat?: number;
  hppVisaOnly?: number;
  hppPerPax?: number;
  hppCurrency?: string;
  hotelName?: string;
  hotelCity?: string;
  hotelPropertyType?: HotelPropertyType;
  villaPax?: number;
  roomTypes?: string[];
  multiRoomType?: string;
  hotelRoomItems?: HotelRoomItem[];
  route?: string;
  airline?: string;
  armadaRoute?: string;
  vehicleType?: string;
  tripType?: TripType;
  seatClass?: SeatClass;
  // LA B2B / Other Composite Package fields:
  isLaB2B?: boolean;
  laMode?: LaBookingMode;
  hideComponentBreakdown?: boolean;
  laSummaryItems?: LaSummaryLineItem[];
  grossSellTotal?: number;
  discountTotal?: number;
  packageType?: "LA_B2B_PACKAGE" | "CITY_TOUR" | "OTHER_CUSTOM_COMPONENTS";
  packageName?: string;
  paxTotal?: number;
  daysTotal?: number;
  laComponents?: LaComponentItem[];
  componentSellTotal?: number;
  componentCostTotal?: number;
  calculationDiscrepancy?: number;
  antiDoubleBookingStatus?: "VERIFIED_SAFE" | "POTENTIAL_CONFLICT";
  conflictNotes?: string[];
  itemSummary?: string;
  notes?: string;
  hcnResvNumber?: string;
  contactPersonName?: string;
  contactPersonPhone?: string;
  editLogs?: BookingEditLogEntry[];
  // Component integration into a parent LA B2B booking (prevents double-entry of revenue/booking)
  isPartOfLaB2b?: boolean;
  laB2bParentBookingId?: number;
  laB2bParentReference?: string;
  laB2bParentPackageName?: string;
  laB2bRevenueMode?: LaB2bRevenueMode;
  // Additional Cost / Deduction Adjustments (penambahan / pengurangan biaya lain)
  adjustments?: BookingAdjustmentItem[];
  baseSellTotal?: number;
  baseHppTotal?: number;
  adjustmentSellTotal?: number;
  adjustmentHppTotal?: number;
};

export type BookingAdjustmentType = "ADD" | "DEDUCT";
export type BookingAdjustmentTarget = "SELL" | "HPP" | "BOTH";

export interface BookingAdjustmentItem {
  id: string;
  type: BookingAdjustmentType;
  appliesTo: BookingAdjustmentTarget;
  description: string;
  quantity: number;
  unit?: string;
  unitPrice: number; // Always non-negative magnitude; sign determined by `type`
  amount: number;    // Signed subtotal (+ for ADD, - for DEDUCT)
  notes?: string;
}

export function createBookingAdjustmentItem(
  type: BookingAdjustmentType = "ADD",
  appliesTo: BookingAdjustmentTarget = "SELL"
): BookingAdjustmentItem {
  return {
    id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    appliesTo,
    description: "",
    quantity: 1,
    unit: "paket",
    unitPrice: 0,
    amount: 0,
    notes: "",
  };
}

export function normalizeBookingAdjustments(raw: unknown): BookingAdjustmentItem[] {
  if (!Array.isArray(raw)) return [];
  const out: BookingAdjustmentItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown> | null | undefined;
    if (!item || typeof item !== "object") continue;
    const rawType = String(item.type || "ADD").trim().toUpperCase();
    const type: BookingAdjustmentType =
      rawType === "DEDUCT" || rawType === "DISCOUNT" || rawType === "MINUS" || rawType === "PENGURANGAN"
        ? "DEDUCT"
        : "ADD";
    const rawTarget = String(item.appliesTo || "SELL").trim().toUpperCase();
    const appliesTo: BookingAdjustmentTarget =
      rawTarget === "HPP" || rawTarget === "VENDOR" || rawTarget === "COST"
        ? "HPP"
        : rawTarget === "BOTH" || rawTarget === "KEDUANYA"
        ? "BOTH"
        : "SELL";
    const description = String(item.description || "").trim().slice(0, 240);
    const qtyRaw = Number(item.quantity);
    const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? Math.round(qtyRaw * 100) / 100 : 1;
    const unitRaw = String(item.unit || "paket").trim().slice(0, 40) || "paket";
    const unitPriceRaw = Number(item.unitPrice ?? item.price ?? 0);
    const absUnitPrice = Number.isFinite(unitPriceRaw)
      ? Math.round(Math.abs(unitPriceRaw) * 100) / 100
      : 0;
    const rawMag = Math.round(quantity * absUnitPrice * 100) / 100;
    const amount = type === "DEDUCT" ? -rawMag : rawMag;
    const id = String(item.id || `adj-${i + 1}`).trim().slice(0, 80) || `adj-${i + 1}`;
    const notes = item.notes ? String(item.notes).trim().slice(0, 240) : undefined;
    if (!description && absUnitPrice === 0) continue;
    out.push({
      id,
      type,
      appliesTo,
      description: description || (type === "DEDUCT" ? "Pengurangan / Diskon" : "Penambahan Biaya Lain"),
      quantity,
      unit: unitRaw,
      unitPrice: absUnitPrice,
      amount,
      ...(notes ? { notes } : {}),
    });
  }
  return out;
}

export function computeBookingAdjustments(items: BookingAdjustmentItem[] | undefined | null): {
  addSell: number;
  deductSell: number;
  netSell: number;
  addHpp: number;
  deductHpp: number;
  netHpp: number;
  count: number;
} {
  let addSell = 0;
  let deductSell = 0;
  let addHpp = 0;
  let deductHpp = 0;
  const list = Array.isArray(items) ? items : [];
  for (const item of list) {
    const qty = Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 1;
    const unitPrice = Number.isFinite(Number(item.unitPrice)) ? Math.abs(Number(item.unitPrice)) : 0;
    const mag = Math.round(qty * unitPrice * 100) / 100;
    const isDeduct = item.type === "DEDUCT";
    const target = item.appliesTo || "SELL";
    if (target === "SELL" || target === "BOTH") {
      if (isDeduct) deductSell += mag;
      else addSell += mag;
    }
    if (target === "HPP" || target === "BOTH") {
      if (isDeduct) deductHpp += mag;
      else addHpp += mag;
    }
  }
  addSell = Math.round(addSell * 100) / 100;
  deductSell = Math.round(deductSell * 100) / 100;
  addHpp = Math.round(addHpp * 100) / 100;
  deductHpp = Math.round(deductHpp * 100) / 100;
  return {
    addSell,
    deductSell,
    netSell: Math.round((addSell - deductSell) * 100) / 100,
    addHpp,
    deductHpp,
    netHpp: Math.round((addHpp - deductHpp) * 100) / 100,
    count: list.length,
  };
}

export function formatBookingAdjustmentsSummary(items: BookingAdjustmentItem[] | undefined | null): string {
  if (!Array.isArray(items) || items.length === 0) return "Tidak ada";
  return items
    .map((a) => {
      const sign = a.type === "DEDUCT" ? "-" : "+";
      const tgt = a.appliesTo === "BOTH" ? "Sell+HPP" : a.appliesTo === "HPP" ? "HPP" : "Sell";
      return `[${tgt}] ${sign}${Math.abs(a.amount || a.quantity * a.unitPrice).toLocaleString("en-US")} (${a.description})`;
    })
    .join("; ");
}

export type LaB2bRevenueMode = "INCLUDED_IN_PARENT" | "SEPARATE_BILLING";

export interface LaB2bLinkInfo {
  isPartOfLaB2b: boolean;
  parentBookingId: number | null;
  parentReference: string;
  parentPackageName: string;
  revenueMode: LaB2bRevenueMode;
  excludesRevenueFromTotals: boolean;
}

export type BookingEditLogChange = {
  field: string;
  label: string;
  before: string;
  after: string;
};

export type BookingEditLogEntry = {
  id: string;
  editedAt: string;
  editedDate: string;
  editNote: string;
  changes: BookingEditLogChange[];
};

export type HotelPropertyType = "Hotel Room" | "Villa";
export const HOTEL_PROPERTY_TYPES: readonly HotelPropertyType[] = ["Hotel Room", "Villa"];
export const VILLA_MAX_PAX_PER_UNIT = 45;

export const HOTEL_CITIES = ["Makkah", "Madinah", "Jeddah", "Riyadh", "Taif"] as const;
export const HOTEL_ROOM_TYPES = [
  "Single Bed (1 pax)",
  "Quad",
  "Triple",
  "Double",
  "Quint (5 pax)",
  "Suites",
] as const;

export const HOTEL_ROOM_TYPE_LABELS: Record<string, string> = {
  "Single Bed (1 pax)": "Single Bed (1 pax)",
  Quad: "Quad",
  Triple: "Triple",
  Double: "Double",
  "Quint (5 pax)": "Quint (5 pax)",
  Suites: "Suites (Manual Fill)",
};

/**
 * Resolves standard pax capacity per room from hotel room type label.
 * Single/Extra Bed = 1, Double/Twin = 2, Triple = 3, Quad = 4, Quint = 5, or explicit "N pax".
 */
export function getHotelRoomPaxCapacity(roomType?: string | null): number | null {
  const raw = String(roomType || "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (/\bsingle\b|extra\s*bed|^bed$/i.test(lower)) return 1;
  if (/\b(?:double|dbl|twin)\b/i.test(lower)) return 2;
  if (/\b(?:triple|tpl)\b/i.test(lower)) return 3;
  if (/\b(?:quad|qd)\b/i.test(lower)) return 4;
  if (/\b(?:quint|qnt)\b/i.test(lower)) return 5;
  const explicit = lower.match(/(\d+)\s*pax\b/i);
  if (explicit) {
    const n = Number(explicit[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

export function formatHotelRoomTypeTitle(rawType: string): string {
  const trimmed = String(rawType || "").trim();
  if (!trimmed) return "Room";
  if (/^single bed\s*\(1\s*pax\)$/i.test(trimmed)) return "Single Bed Room";
  if (/^quint\s*\(5\s*pax\)$/i.test(trimmed)) return "Quint Room";
  if (/^(?:Single|Double|Triple|Quad|Quint)$/i.test(trimmed)) return `${trimmed} Room`;
  return trimmed;
}

export function computeHotelRoomQuantityAndPaxSummary(params: {
  hotelRoomItems?: HotelRoomItem[] | null;
  fallbackRooms?: number;
  roomTypes?: string[];
  multiRoomType?: string | null;
  hotelPropertyType?: HotelPropertyType;
  villaPax?: number;
  fallbackPax?: number;
}): {
  totalRooms: number;
  totalPax: number;
  hasKnownPax: boolean;
  summary: string;
} {
  const isVilla = params.hotelPropertyType === "Villa";
  const rawItems = (params.hotelRoomItems || []).filter((r) => (Number(r.rooms) || 0) > 0);
  const fallbackRooms = Math.max(1, Number(params.fallbackRooms) || 1);
  const fallbackPax = Math.max(0, Number(params.fallbackPax) || 0);

  if (isVilla) {
    const totalRooms = rawItems.length
      ? rawItems.reduce((s, r) => s + (Number(r.rooms) || 0), 0)
      : fallbackRooms;
    const totalPax = params.villaPax && params.villaPax > 0 ? Math.floor(params.villaPax) : fallbackPax;
    return {
      totalRooms,
      totalPax,
      hasKnownPax: totalPax > 0,
      summary:
        totalPax > 0
          ? `${totalRooms} Unit Villa / ${totalPax} pax`
          : `${totalRooms} Unit Villa`,
    };
  }

  let items: Array<{ roomType: string; rooms: number }> = rawItems.map((r) => ({
    roomType: String(r.roomType || "").trim() || "Room",
    rooms: Math.max(0, Number(r.rooms) || 0),
  }));

  if (items.length === 0) {
    const multiStr = String(params.multiRoomType || "").trim();
    if (multiStr) {
      const parsedTokens = multiStr
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((seg) => {
          const m = seg.match(/^(\d+)\s+(?:Kamar\s+)?(.+)$/i);
          return m ? { rooms: Number(m[1]), roomType: m[2].trim() } : null;
        })
        .filter((x): x is { rooms: number; roomType: string } => Boolean(x && x.rooms > 0));
      if (parsedTokens.length > 0) {
        items = parsedTokens;
      } else if (!multiStr.includes(",")) {
        items = [{ roomType: multiStr, rooms: fallbackRooms }];
      }
    } else if (params.roomTypes?.length === 1 && params.roomTypes[0].trim()) {
      items = [{ roomType: params.roomTypes[0].trim(), rooms: fallbackRooms }];
    }
  }

  const totalRooms = items.length > 0 ? items.reduce((s, r) => s + r.rooms, 0) : fallbackRooms;
  let knownPaxSum = 0;

  for (const item of items) {
    const cap = getHotelRoomPaxCapacity(item.roomType);
    if (cap !== null) {
      knownPaxSum += item.rooms * cap;
    }
  }

  const totalPax = knownPaxSum > 0 ? knownPaxSum : fallbackPax;
  const summary = totalPax > 0 ? `${totalRooms} Kamar / ${totalPax} pax` : `${totalRooms} Kamar`;

  return {
    totalRooms,
    totalPax,
    hasKnownPax: totalPax > 0,
    summary,
  };
}

export const COMMON_FLIGHT_ROUTES = [
  "CGK - JED - CGK",
  "CGK - MED // JED - CGK",
  "SUB - JED - SUB",
  "SUB - MED // JED - SUB",
  "KNO - JED - KNO",
  "JED - CGK",
] as const;

export const COMMON_ARMADA_ROUTES = [
  "Bandara JED → Hotel Makkah",
  "Makkah → Madinah",
  "Madinah → Bandara MED",
  "Ziarah Makkah",
  "Ziarah Madinah",
  "Full Route Umrah (JED-MAK-MED)",
] as const;

export const DEFAULT_VISA_PRODUCTS = [
  "Visa Group",
  "Visa + Armada",
  "Visa Only",
  "Visa Multiple",
  "Visa Stay",
];
export const DEFAULT_FULL_GROUP = 35;
export const DEFAULT_CHARGE_SEAT = 25;
export const DEFAULT_HPP_VISA_ONLY = 133;

export function describeServiceDetails(service: string, details: ServiceDetails): string {
  let structured = "";
  if (details.isLaB2B || service === "LA B2B") {
    const pax = details.quantities?.pax || details.paxTotal || 1;
    const days = details.quantities?.days || details.daysTotal || 1;
    const pkg = details.packageName ? `${details.packageName} · ` : "";
    if (isLaSummaryMode(details, service)) {
      const itemCount = details.laSummaryItems?.length || 0;
      const itemTag = itemCount > 0 ? `${itemCount} Item` : `${pax} Pax`;
      structured = `${pkg}${itemTag} · ${days} Hari`;
    } else {
      const compCount = details.laComponents?.length || 0;
      structured = `${pkg}${pax} Pax · ${days} Hari · ${compCount} Komponen Terpadu`;
    }
  } else if (isOtherService(service) && details.laComponents && details.laComponents.length > 0) {
    const names = details.laComponents
      .map((c) => `${c.name}${c.quantity ? ` (${c.quantity} ${c.unit || "unit"})` : ""}`)
      .slice(0, 4)
      .join(", ");
    const more = details.laComponents.length > 4 ? ` +${details.laComponents.length - 4} lainnya` : "";
    const pkg = details.packageName ? `${details.packageName} · ` : "";
    structured = `${pkg}${names}${more}`;
  } else {
    const q = details.quantities || {};
    if (service === "Hotel") {
      const hotelLabel = [details.hotelName, details.hotelCity ? `(${details.hotelCity})` : ""].filter(Boolean).join(" ");
      const nights = q.nights || 1;
      const isVilla = details.hotelPropertyType === "Villa";
      if (isVilla) {
        const unitStr =
          details.hotelRoomItems && details.hotelRoomItems.length > 0
            ? details.hotelRoomItems.map((r) => `${r.rooms} Unit`).join(", ")
            : `${q.rooms || 1} Unit`;
        const maxPaxTotal = Math.max(
          VILLA_MAX_PAX_PER_UNIT,
          (details.hotelRoomItems?.reduce((s, r) => s + (Number(r.rooms) || 0), 0) || q.rooms || 1) * VILLA_MAX_PAX_PER_UNIT
        );
        const paxText =
          details.villaPax && details.villaPax > 0
            ? ` · ${details.villaPax} Pax (Max ${maxPaxTotal} Pax)`
            : ` · Max ${VILLA_MAX_PAX_PER_UNIT} Pax/Unit`;
        structured = `${hotelLabel || "Akomodasi Villa"} · Villa ${unitStr}${paxText} · ${nights} Malam`;
      } else if (details.hotelRoomItems && details.hotelRoomItems.length > 0) {
        const roomsStr = details.hotelRoomItems.map((r) => `${r.rooms} Kamar ${r.roomType}`).join(", ");
        structured = `${hotelLabel || "Akomodasi Hotel"} · ${roomsStr} · ${nights} Malam`;
      } else {
        const roomLabel = details.multiRoomType || details.roomTypes?.join(", ") || `${q.rooms || 1} Kamar`;
        structured = `${hotelLabel || "Akomodasi Hotel"} · ${roomLabel} · ${nights} Malam`;
      }
    } else if (service === "Ticket") {
      const travelMeta = [formatTripTypeLabel(details.tripType), formatSeatClassLabel(details.seatClass)].filter(Boolean).join(" · ");
      structured = `${details.airline ? `[${details.airline}] ` : ""}${details.route || "Rute Penerbangan"}${travelMeta ? ` · ${travelMeta}` : ""} · ${q.pax || 1} Kursi/Pax`;
    } else if (service === "Haramain") {
      const travelMeta = [formatTripTypeLabel(details.tripType), formatSeatClassLabel(details.seatClass)].filter(Boolean).join(" · ");
      structured = `Kereta Cepat Haramain${details.route ? ` (${details.route})` : ""}${travelMeta ? ` · ${travelMeta}` : ""} · ${q.pax || 1} Kursi/Pax`;
    } else if (service === "Vehicle") {
      const travelMeta = [formatTripTypeLabel(details.tripType), formatSeatClassLabel(details.seatClass)].filter(Boolean).join(" · ");
      structured = `${details.vehicleType || "Armada Transport"}${details.armadaRoute ? ` · Rute ${details.armadaRoute}` : ""}${travelMeta ? ` · ${travelMeta}` : ""} · ${q.units || 1} Unit × ${q.days || 1} Hari`;
    } else if (service === "Visa") {
      structured = `${details.visaProduct || "Visa Umroh"} · ${q.pax || 1} Pax`;
    } else if (isServiceKey(service)) {
      const formula = SERVICE_FORMULAS[service];
      const parts = formula.quantityFields.map((f) => `${details.quantities[f.key] ?? 0} ${f.unit}`);
      structured = `${parts.join(" × ")} × rate`;
    }
  }

  const customSummary = details.itemSummary?.trim() || "";
  const isRawEncoded = hasEncodedSpecTokens(customSummary);
  if (customSummary && !isRawEncoded && structured) {
    if (structured.toLowerCase().includes(customSummary.toLowerCase())) return structured;
    if (customSummary.toLowerCase().includes(structured.toLowerCase())) return customSummary;
    return `${structured} · ${customSummary}`;
  }
  return (!isRawEncoded && customSummary) || structured;
}

export function hasEncodedSpecTokens(raw?: string | null): boolean {
  if (!raw) return false;
  return /(?:buy|sell)[a-zA-Z]*(?:Qty|Rate)\s*=|(?:qty|nights|days|pax|units|rooms|sellRate|buyRate|costRate|hotelName|hotelCity|route|airline|vehicleType|visaProduct|fullGroup|chargeSeat)\s*=/i.test(
    raw
  );
}

const ENCODED_ROOM_TYPES: Array<{ keyPrefix: string; label: string }> = [
  { keyPrefix: "single", label: "Single" },
  { keyPrefix: "double", label: "Double" },
  { keyPrefix: "triple", label: "Triple" },
  { keyPrefix: "quad", label: "Quad" },
  { keyPrefix: "quint", label: "Quint" },
  { keyPrefix: "suite", label: "Suite" },
  { keyPrefix: "extrabed", label: "Extra Bed" },
  { keyPrefix: "bed", label: "Bed" },
];

export interface ParsedEncodedServiceSpec {
  isEncoded: boolean;
  cleanOrderDescription?: string;
  hotelName?: string;
  hotelCity?: string;
  roomTypes?: string[];
  multiRoomType?: string;
  hotelRoomItems?: HotelRoomItem[];
  airline?: string;
  route?: string;
  armadaRoute?: string;
  vehicleType?: string;
  visaProduct?: string;
  packageName?: string;
  fullGroup?: number;
  chargeSeat?: number;
  hppVisaOnly?: number;
  quantities: Record<string, number>;
  sellRate?: number;
  costRate?: number;
  cleanItemSummary?: string;
}

/**
 * Decodes legacy / external semi-colon & pipe delimited key=value booking spec strings such as:
 * "Hotel booking; OLAYAN AL HARAM; buyDoubleQty=1; buyDoubleRate=500 | buyTripleQty=3; buyTripleRate=550 | ..."
 * into clean structured ServiceDetails & readable quantities across all TAMIMA product types.
 */
export function parseEncodedServiceSpecString(
  service: string,
  rawText: string,
  explicitSell = 0,
  explicitHpp = 0
): ParsedEncodedServiceSpec {
  const cleanRaw = String(rawText || "").trim();
  const result: ParsedEncodedServiceSpec = {
    isEncoded: false,
    quantities: {},
  };
  if (!cleanRaw) return result;

  const isEncoded = hasEncodedSpecTokens(cleanRaw);
  result.isEncoded = isEncoded;

  // Split by `;` or `|` and separate leading label segments from `key=value` tokens
  const tokens = cleanRaw
    .split(/[;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const labelParts: string[] = [];
  const kvMap = new Map<string, string>();

  for (const tok of tokens) {
    const eqIdx = tok.indexOf("=");
    if (eqIdx > 0) {
      const k = tok.slice(0, eqIdx).trim();
      const v = tok.slice(eqIdx + 1).trim();
      if (/^[a-zA-Z0-9_.\s-]+$/.test(k)) {
        kvMap.set(k.toLowerCase().replace(/[\s_]+/g, ""), v);
      }
    } else if (!/^(?:sell|buy)[a-zA-Z]{1,12}$/i.test(tok)) {
      // Skip truncated trailing key fragments like "sellDo"
      labelParts.push(tok);
    }
  }

  const getKvNum = (...keys: string[]): number => {
    for (const k of keys) {
      const val = kvMap.get(k.toLowerCase().replace(/[\s_]+/g, ""));
      if (val !== undefined && val !== "") {
        const cleaned = Number(String(val).replace(/[^\d.-]/g, ""));
        if (Number.isFinite(cleaned)) return cleaned;
      }
    }
    return 0;
  };
  const getKvStr = (...keys: string[]): string => {
    for (const k of keys) {
      const val = kvMap.get(k.toLowerCase().replace(/[\s_]+/g, ""));
      if (val !== undefined && val.trim() !== "") return val.trim();
    }
    return "";
  };

  // Interpret leading label parts e.g. ["Hotel booking", "OLAYAN AL HARAM"]
  const meaningfulLabels = labelParts.filter(
    (p) => !/^(?:hotel|visa|ticket|haramain|vehicle|city\s*tour|la\s*b2b|la\s*\/\s*city\s*tour)\s*(?:booking|order)?$/i.test(p)
  );
  if (labelParts.length > 0 && isEncoded) {
    result.cleanOrderDescription =
      meaningfulLabels.length > 0
        ? `${service} — ${meaningfulLabels[0]}`
        : labelParts[0];
  }

  // Extract generic explicit keys
  const kvHotelName = getKvStr("hotelName", "hotel", "namaHotel");
  const kvHotelCity = getKvStr("hotelCity", "city", "kotaHotel", "kota");
  const kvAirline = getKvStr("airline", "maskapai");
  const kvRoute = getKvStr("route", "rute", "flightRoute", "hhrRoute");
  const kvArmadaRoute = getKvStr("armadaRoute", "ruteArmada");
  const kvVehicleType = getKvStr("vehicleType", "armada", "bus", "kendaraan", "vehicle");
  const kvVisaProduct = getKvStr("visaProduct", "visaType", "produkVisa", "visa");
  const kvPackageName = getKvStr("packageName", "paket", "tourName");

  const kvNights = getKvNum("nights", "qtyNights", "malam", "jumlahMalam");
  const kvDays = getKvNum("days", "qtyDays", "hari", "jumlahHari");
  const kvPax = getKvNum("pax", "qtyPax", "jamaah", "jumlahPax", "kursi", "seat");
  const kvUnits = getKvNum("units", "qtyUnits", "unit", "jumlahUnit", "busQty");
  const kvRooms = getKvNum("rooms", "qtyRooms", "kamar", "jumlahKamar");
  const kvSellRate = getKvNum("sellRate", "hargaJual", "rateJual", "jualRate");
  const kvBuyRate = getKvNum("buyRate", "costRate", "hppRate", "hppSatuan", "beliRate");
  const kvFullGroup = getKvNum("fullGroup");
  const kvChargeSeat = getKvNum("chargeSeat");
  const kvHppVisaOnly = getKvNum("hppVisaOnly");

  if (kvHotelCity) result.hotelCity = kvHotelCity;
  if (kvAirline) result.airline = kvAirline;
  if (kvRoute) result.route = kvRoute;
  if (kvArmadaRoute) result.armadaRoute = kvArmadaRoute;
  if (kvVehicleType) result.vehicleType = kvVehicleType;
  if (kvVisaProduct) result.visaProduct = kvVisaProduct;
  if (kvPackageName) result.packageName = kvPackageName;
  if (kvFullGroup > 0) result.fullGroup = kvFullGroup;
  if (kvChargeSeat > 0) result.chargeSeat = kvChargeSeat;
  if (kvHppVisaOnly > 0) result.hppVisaOnly = kvHppVisaOnly;

  if (service === "Hotel") {
    result.hotelName = kvHotelName || meaningfulLabels[0] || undefined;

    // Parse buy<Room>Qty / buy<Room>Rate / sell<Room>Qty / sell<Room>Rate
    const rawItems: Array<{ roomType: string; rooms: number; costRate: number; sellRate: number }> = [];
    for (const rt of ENCODED_ROOM_TYPES) {
      const bQty = getKvNum(`buy${rt.keyPrefix}Qty`, `${rt.keyPrefix}Qty`, `qty${rt.keyPrefix}`);
      const sQty = getKvNum(`sell${rt.keyPrefix}Qty`);
      const rooms = Math.max(bQty, sQty);
      if (rooms <= 0) continue;
      const bRate = getKvNum(`buy${rt.keyPrefix}Rate`, `${rt.keyPrefix}CostRate`, `${rt.keyPrefix}BuyRate`);
      const sRate = getKvNum(`sell${rt.keyPrefix}Rate`, `${rt.keyPrefix}SellRate`, `${rt.keyPrefix}Rate`);
      rawItems.push({
        roomType: rt.label,
        rooms,
        costRate: bRate,
        sellRate: sRate,
      });
    }

    if (rawItems.length > 0) {
      const totalRooms = rawItems.reduce((s, r) => s + r.rooms, 0);
      const buyNightly = rawItems.reduce((s, r) => s + r.rooms * r.costRate, 0);
      const sellNightly = rawItems.reduce((s, r) => s + r.rooms * r.sellRate, 0);

      let inferredNights = kvNights > 0 ? Math.round(kvNights) : 0;
      if (inferredNights <= 0 && buyNightly > 0 && explicitHpp > 0) {
        const candidate = Math.round(explicitHpp / buyNightly);
        if (candidate >= 1 && Math.abs(candidate * buyNightly - explicitHpp) <= Math.max(5, explicitHpp * 0.02)) {
          inferredNights = candidate;
        }
      }
      if (inferredNights <= 0 && sellNightly > 0 && explicitSell > 0) {
        const candidate = Math.round(explicitSell / sellNightly);
        if (candidate >= 1 && Math.abs(candidate * sellNightly - explicitSell) <= Math.max(5, explicitSell * 0.02)) {
          inferredNights = candidate;
        }
      }
      if (inferredNights <= 0) inferredNights = 1;

      // Fill missing sellRates proportionally from explicitSell when sell keys were omitted or truncated
      const finalItems: HotelRoomItem[] = rawItems.map((it) => {
        let sRate = it.sellRate;
        if (sRate <= 0 && explicitSell > 0 && totalRooms > 0) {
          if (buyNightly > 0 && it.costRate > 0) {
            const sellRatio = explicitSell / (buyNightly * inferredNights);
            sRate = Number((it.costRate * sellRatio).toFixed(2));
          } else {
            sRate = Number((explicitSell / (totalRooms * inferredNights)).toFixed(2));
          }
        }
        return {
          roomType: it.roomType,
          rooms: it.rooms,
          nights: inferredNights,
          costRate: it.costRate,
          sellRate: sRate,
        };
      });

      const totals = computeHotelRoomItems(finalItems, inferredNights);
      const effectiveSellTotal = explicitSell > 0 ? explicitSell : totals.sell;
      const effectiveHppTotal = explicitHpp > 0 ? explicitHpp : totals.hpp;
      const divisor = Math.max(1, totals.totalRooms * inferredNights);

      result.hotelRoomItems = finalItems;
      result.roomTypes = finalItems.map((i) => i.roomType);
      result.multiRoomType = finalItems.map((i) => `${i.rooms} ${i.roomType}`).join(", ");
      result.quantities = { rooms: totals.totalRooms, nights: inferredNights };
      result.sellRate = kvSellRate > 0 ? kvSellRate : Number((effectiveSellTotal / divisor).toFixed(2));
      result.costRate = kvBuyRate > 0 ? kvBuyRate : Number((effectiveHppTotal / divisor).toFixed(2));
      result.cleanItemSummary = `${result.hotelName ? `${result.hotelName}${result.hotelCity ? ` (${result.hotelCity})` : ""} · ` : ""}${totals.totalRooms} Room × ${inferredNights} Nights (${result.multiRoomType})`;
      return result;
    }

    const fallbackRooms = kvRooms > 0 ? kvRooms : 1;
    const fallbackNights = kvNights > 0 ? kvNights : 1;
    result.quantities = { rooms: fallbackRooms, nights: fallbackNights };
  } else if (service === "Vehicle") {
    if (!result.vehicleType && meaningfulLabels[0]) result.vehicleType = meaningfulLabels[0];
    if (!result.armadaRoute && meaningfulLabels[1]) result.armadaRoute = meaningfulLabels[1];
    const units = kvUnits > 0 ? kvUnits : 1;
    const days = kvDays > 0 ? kvDays : 1;
    result.quantities = { units, days };
  } else if (service === "Ticket") {
    if (!result.airline && meaningfulLabels[0]) {
      if (/[-→\/]{1,2}/.test(meaningfulLabels[0])) result.route = meaningfulLabels[0];
      else result.airline = meaningfulLabels[0];
    }
    if (!result.route && meaningfulLabels[1]) result.route = meaningfulLabels[1];
    result.quantities = { pax: kvPax > 0 ? kvPax : 1 };
  } else if (service === "Haramain") {
    if (!result.route && meaningfulLabels[0]) result.route = meaningfulLabels[0];
    result.quantities = { pax: kvPax > 0 ? kvPax : 1 };
  } else if (service === "Visa") {
    if (!result.visaProduct && meaningfulLabels[0]) result.visaProduct = meaningfulLabels[0];
    result.quantities = { pax: kvPax > 0 ? kvPax : 1 };
  } else if (service === "LA / City Tour" || service === "LA B2B") {
    if (!result.packageName && meaningfulLabels[0]) result.packageName = meaningfulLabels[0];
    result.quantities = {
      pax: kvPax > 0 ? kvPax : 1,
      days: kvDays > 0 ? kvDays : 1,
    };
  }

  const qVals = Object.values(result.quantities).filter((n) => n > 0);
  const genericDiv = qVals.length > 0 ? qVals.reduce((acc, v) => acc * v, 1) : 1;
  if (kvSellRate > 0) result.sellRate = kvSellRate;
  else if (explicitSell > 0) result.sellRate = Number((explicitSell / Math.max(1, genericDiv)).toFixed(2));
  if (kvBuyRate > 0) result.costRate = kvBuyRate;
  else if (explicitHpp > 0) result.costRate = Number((explicitHpp / Math.max(1, genericDiv)).toFixed(2));

  return result;
}

export interface BookingSpecProfile {
  serviceLabel: string;
  cleanOrderDescription: string;
  cleanItemSummary: string;
  sellCurrency: string;
  costCurrency: string;
  quantityPrimary: string;
  quantityBreakdown?: string;
  unitSellRate: number;
  unitSellLabel: string;
  unitCostRate: number;
  unitCostLabel: string;
  totalSell: number;
  totalCost: number;
  quantities: Record<string, number>;
  hotelName?: string;
  hotelCity?: string;
  hotelPropertyType?: HotelPropertyType;
  villaPax?: number;
  hotelRoomItems?: HotelRoomItem[];
  roomBreakdownText?: string;
  hotelTotalRooms?: number;
  hotelTotalPax?: number;
  hotelQuantitySummary?: string;
  airline?: string;
  route?: string;
  armadaRoute?: string;
  vehicleType?: string;
  tripType?: TripType;
  seatClass?: SeatClass;
  visaProduct?: string;
  fullGroup?: number;
  chargeSeat?: number;
  hppVisaOnly?: number;
  packageName?: string;
  laMode?: LaBookingMode;
  hideComponentBreakdown?: boolean;
  laSummaryItems?: LaSummaryLineItem[];
  laComponents?: LaComponentItem[];
  notes?: string;
  hcnResvNumber?: string;
  contactPersonName?: string;
  contactPersonPhone?: string;
}

export function normalizeHcnResvNumber(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function normalizeContactPersonName(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function normalizeContactPersonPhone(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function extractBookingHcnResv(
  booking?: { serviceDetails?: string | null } | null,
  parsedDetails?: ServiceDetails | Record<string, unknown> | null
): string {
  let details: Record<string, unknown> | null =
    parsedDetails && typeof parsedDetails === "object"
      ? (parsedDetails as Record<string, unknown>)
      : null;
  if (!details && booking?.serviceDetails) {
    try {
      const parsed = JSON.parse(booking.serviceDetails);
      if (parsed && typeof parsed === "object") {
        details = parsed as Record<string, unknown>;
      }
    } catch {
      details = null;
    }
  }
  if (!details) return "";
  return normalizeHcnResvNumber(
    details.hcnResvNumber ?? details.hcnNumber ?? details.resvNumber ?? ""
  );
}

export function extractBookingContactPerson(
  booking?: { serviceDetails?: string | null } | null,
  parsedDetails?: ServiceDetails | Record<string, unknown> | null
): { name: string; phone: string } {
  let details: Record<string, unknown> | null =
    parsedDetails && typeof parsedDetails === "object"
      ? (parsedDetails as Record<string, unknown>)
      : null;
  if (!details && booking?.serviceDetails) {
    try {
      const parsed = JSON.parse(booking.serviceDetails);
      if (parsed && typeof parsed === "object") {
        details = parsed as Record<string, unknown>;
      }
    } catch {
      details = null;
    }
  }
  if (!details) return { name: "", phone: "" };
  const name = normalizeContactPersonName(
    details.contactPersonName ?? details.contactName ?? details.picName ?? ""
  );
  const phone = normalizeContactPersonPhone(
    details.contactPersonPhone ?? details.contactPhone ?? details.picPhone ?? ""
  );
  return { name, phone };
}

/**
 * Resolves unified, clean item specifications for EVERY product type (Hotel, Visa, Ticket,
 * Haramain, Vehicle, LA / City Tour, LA B2B), automatically decoding legacy encoded strings
 * and normalizing Kuantitas Item, Harga Jual Satuan, HPP Biaya Satuan, Total Jual, and HPP Total.
 */
export function resolveBookingSpecProfile(
  booking: {
    service: string;
    description?: string | null;
    sell: number | string;
    hpp: number | string;
    currency?: string | null;
    clientCurrency?: string | null;
    vendorCurrency?: string | null;
    serviceDetails?: string | null;
  },
  existingDetails?: ServiceDetails | null
): BookingSpecProfile {
  let details = existingDetails || null;
  if (!details && booking.serviceDetails) {
    try {
      details = JSON.parse(booking.serviceDetails) as ServiceDetails;
    } catch {
      details = null;
    }
  }

  const totalSell = Math.max(0, safeNum(booking.sell));
  const totalCost = Math.max(0, safeNum(booking.hpp));
  const sellCurrency = String(details?.sellCurrency || booking.clientCurrency || booking.currency || "SAR").toUpperCase();
  const costCurrency = String(details?.costCurrency || booking.vendorCurrency || booking.currency || "SAR").toUpperCase();

  // Check if either description or itemSummary holds unparsed encoded key=value specs
  const rawCandidate = [details?.itemSummary, booking.description]
    .filter((x): x is string => Boolean(x && x.trim()))
    .find((txt) => hasEncodedSpecTokens(txt));

  const decoded = rawCandidate
    ? parseEncodedServiceSpecString(booking.service, rawCandidate, totalSell, totalCost)
    : null;

  const hotelRoomItems =
    details?.hotelRoomItems && details.hotelRoomItems.length > 0
      ? details.hotelRoomItems
      : decoded?.hotelRoomItems;

  const hotelName = details?.hotelName || decoded?.hotelName;
  const hotelCity = details?.hotelCity || decoded?.hotelCity;
  const hotelPropertyType: HotelPropertyType | undefined =
    booking.service === "Hotel"
      ? details?.hotelPropertyType === "Villa"
        ? "Villa"
        : "Hotel Room"
      : undefined;
  const villaPax =
    booking.service === "Hotel" &&
    hotelPropertyType === "Villa" &&
    details?.villaPax &&
    Number(details.villaPax) > 0
      ? Math.floor(Number(details.villaPax))
      : undefined;
  const airline = details?.airline || decoded?.airline;
  const route = details?.route || decoded?.route;
  const armadaRoute = details?.armadaRoute || decoded?.armadaRoute;
  const vehicleType = details?.vehicleType || decoded?.vehicleType;
  const tripType = normalizeTripType(details?.tripType);
  const seatClass = normalizeSeatClass(details?.seatClass);
  const visaProduct = details?.visaProduct || decoded?.visaProduct;
  const packageName = details?.packageName || decoded?.packageName;
  const fullGroup = details?.fullGroup ?? decoded?.fullGroup;
  const chargeSeat = details?.chargeSeat ?? decoded?.chargeSeat;
  const hppVisaOnly = details?.hppVisaOnly ?? decoded?.hppVisaOnly;

  // Resolve quantities per service
  const rawQ = { ...(decoded?.quantities || {}), ...(details?.quantities || {}) };
  let quantityPrimary = "1 Unit";
  let quantityBreakdown: string | undefined;
  let roomBreakdownText: string | undefined;
  let hotelTotalRooms: number | undefined;
  let hotelTotalPax: number | undefined;
  let hotelQuantitySummary: string | undefined;
  let unitDivisor = 1;
  let unitSellLabel = "/ Unit";
  let unitCostLabel = "/ Unit";

  if (booking.service === "Hotel") {
    const rooms =
      hotelRoomItems && hotelRoomItems.length > 0
        ? hotelRoomItems.reduce((s, r) => s + (Number(r.rooms) || 0), 0)
        : Math.max(1, Number(rawQ.rooms) || 1);
    const nights =
      Math.max(
        1,
        Number(rawQ.nights) ||
          (hotelRoomItems?.[0]?.nights ? Number(hotelRoomItems[0].nights) : 0) ||
          1
      );
    rawQ.rooms = rooms;
    rawQ.nights = nights;
    unitDivisor = rooms * nights;
    if (hotelPropertyType === "Villa") {
      quantityPrimary = `${rooms} Unit × ${nights} Nights`;
      const maxCap = rooms * VILLA_MAX_PAX_PER_UNIT;
      roomBreakdownText = villaPax
        ? `Villa Unit · ${villaPax} Pax (Max ${maxCap} Pax)`
        : `Villa Unit (Max ${maxCap} Pax)`;
      quantityBreakdown = roomBreakdownText;
      unitSellLabel = "/ Unit / Night";
      unitCostLabel = "/ Unit / Night";
    } else {
      quantityPrimary = `${rooms} Room × ${nights} Nights`;

      if (hotelRoomItems && hotelRoomItems.length > 0) {
        roomBreakdownText = hotelRoomItems.map((r) => `${r.rooms} ${r.roomType}`).join(", ");
        quantityBreakdown = roomBreakdownText;
      } else if (details?.multiRoomType || (details?.roomTypes && details.roomTypes.length > 0)) {
        roomBreakdownText = details.multiRoomType || details.roomTypes?.join(", ");
        quantityBreakdown = roomBreakdownText;
      } else if (decoded?.multiRoomType) {
        roomBreakdownText = decoded.multiRoomType;
        quantityBreakdown = decoded.multiRoomType;
      }
      unitSellLabel = "/ Room / Night";
      unitCostLabel = "/ Room / Night";
    }
    const hotelQtyPax = computeHotelRoomQuantityAndPaxSummary({
      hotelRoomItems,
      fallbackRooms: rooms,
      roomTypes: details?.roomTypes,
      multiRoomType: roomBreakdownText || details?.multiRoomType,
      hotelPropertyType,
      villaPax,
      fallbackPax: Number(rawQ.pax) || 0,
    });
    hotelTotalRooms = hotelQtyPax.totalRooms;
    hotelTotalPax = hotelQtyPax.totalPax > 0 ? hotelQtyPax.totalPax : undefined;
    hotelQuantitySummary = hotelQtyPax.summary;
  } else if (booking.service === "Visa") {
    const pax = Math.max(1, Number(rawQ.pax) || 1);
    rawQ.pax = pax;
    unitDivisor = pax;
    quantityPrimary = `${pax} Pax`;
    if (fullGroup && fullGroup > 0) {
      const emptySeats = Math.max(0, fullGroup - pax);
      quantityBreakdown = `${visaProduct || "Visa All-In"} · Full Group ${fullGroup} Pax (Kosong ${emptySeats} Seat)`;
    } else if (visaProduct) {
      quantityBreakdown = visaProduct;
    }
    unitSellLabel = "/ Pax";
    unitCostLabel = "/ Pax";
  } else if (booking.service === "Ticket") {
    const pax = Math.max(1, Number(rawQ.pax) || 1);
    rawQ.pax = pax;
    unitDivisor = pax;
    quantityPrimary = `${pax} Kursi / Pax`;
    const meta = [airline, route, formatTripTypeLabel(tripType), formatSeatClassLabel(seatClass)].filter(Boolean).join(" · ");
    if (meta) quantityBreakdown = meta;
    unitSellLabel = "/ Pax";
    unitCostLabel = "/ Pax";
  } else if (booking.service === "Haramain") {
    const pax = Math.max(1, Number(rawQ.pax) || 1);
    rawQ.pax = pax;
    unitDivisor = pax;
    quantityPrimary = `${pax} Kursi / Pax`;
    const meta = [route ? `Rute ${route}` : "", formatTripTypeLabel(tripType), formatSeatClassLabel(seatClass)].filter(Boolean).join(" · ");
    if (meta) quantityBreakdown = meta;
    unitSellLabel = "/ Kursi";
    unitCostLabel = "/ Kursi";
  } else if (booking.service === "Vehicle") {
    const units = Math.max(1, Number(rawQ.units ?? rawQ.qty) || 1);
    const days = Math.max(1, Number(rawQ.days) || 1);
    rawQ.units = units;
    rawQ.days = days;
    unitDivisor = units * days;
    quantityPrimary = `${units} Unit × ${days} Hari`;
    const meta = [vehicleType, armadaRoute, formatTripTypeLabel(tripType), formatSeatClassLabel(seatClass)].filter(Boolean).join(" · ");
    if (meta) quantityBreakdown = meta;
    unitSellLabel = "/ Unit / Hari";
    unitCostLabel = "/ Unit / Hari";
  } else if (isOtherService(booking.service)) {
    const pax = Math.max(1, Number(rawQ.pax || details?.paxTotal) || 1);
    const days = Math.max(1, Number(rawQ.days || details?.daysTotal) || 1);
    rawQ.pax = pax;
    rawQ.days = days;
    const compCount = details?.laComponents?.length || 0;
    if (compCount > 0) {
      unitDivisor = pax;
      quantityPrimary = `${compCount} Komponen · ${pax} Pax`;
      const names = (details?.laComponents || [])
        .map((c) => c.name)
        .filter(Boolean)
        .slice(0, 3)
        .join(", ");
      const more = compCount > 3 ? ` +${compCount - 3} lainnya` : "";
      quantityBreakdown = [packageName, names ? `${names}${more}` : ""]
        .filter(Boolean)
        .join(" · ");
      unitSellLabel = "/ Pax (rata-rata)";
      unitCostLabel = "/ Pax (rata-rata)";
    } else {
      unitDivisor = pax * days;
      quantityPrimary = `${pax} Pax × ${days} Hari`;
      if (packageName) quantityBreakdown = packageName;
      unitSellLabel = "/ Pax / Hari";
      unitCostLabel = "/ Pax / Hari";
    }
  } else if (booking.service === "LA B2B" || details?.isLaB2B) {
    const pax = Math.max(1, Number(rawQ.pax || details?.paxTotal) || 1);
    const days = Math.max(1, Number(rawQ.days || details?.daysTotal) || 1);
    rawQ.pax = pax;
    rawQ.days = days;
    if (isLaSummaryMode(details, booking.service)) {
      const summaryItems = details?.laSummaryItems || [];
      const totalItemQty = summaryItems.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      unitDivisor = Math.max(1, totalItemQty > 0 ? totalItemQty : pax);
      const itemLabel = summaryItems.length > 0 ? `${summaryItems.length} Item` : `${pax} Pax`;
      quantityPrimary = totalItemQty > 0 ? `${totalItemQty} Qty (${itemLabel})` : itemLabel;
      quantityBreakdown = [packageName || "Paket LA B2B", `${days} Hari`, "Tanpa Rincian"]
        .filter(Boolean)
        .join(" · ");
      unitSellLabel = "/ Qty";
      unitCostLabel = "/ Qty";
    } else {
      unitDivisor = pax;
      quantityPrimary = `${pax} Pax × ${days} Hari`;
      const compCount = details?.laComponents?.length || 0;
      quantityBreakdown = [packageName || "Paket LA B2B", compCount > 0 ? `${compCount} Komponen` : ""]
        .filter(Boolean)
        .join(" · ");
      unitSellLabel = "/ Pax";
      unitCostLabel = "/ Pax";
    }
  }

  const unitSellRate =
    totalSell > 0
      ? Number((totalSell / Math.max(1, unitDivisor)).toFixed(2))
      : safeNum(details?.sellRate || decoded?.sellRate);
  const unitCostRate =
    totalCost > 0
      ? Number((totalCost / Math.max(1, unitDivisor)).toFixed(2))
      : safeNum(details?.costRate || decoded?.costRate);

  const cleanOrderDescription =
    decoded?.isEncoded && decoded.cleanOrderDescription
      ? decoded.cleanOrderDescription
      : hasEncodedSpecTokens(booking.description)
      ? `${booking.service}${hotelName ? ` — ${hotelName}` : ""}`
      : String(booking.description || "—");

  const cleanItemSummary =
    decoded?.cleanItemSummary ||
    describeServiceDetails(booking.service, {
      ...(details || { quantities: rawQ, sellRate: unitSellRate, costRate: unitCostRate }),
      quantities: rawQ,
      hotelName,
      hotelCity,
      hotelPropertyType,
      villaPax,
      hotelRoomItems,
      multiRoomType: roomBreakdownText || details?.multiRoomType,
      airline,
      route,
      armadaRoute,
      vehicleType,
      tripType,
      seatClass,
      visaProduct,
      packageName,
      itemSummary: details?.itemSummary && !hasEncodedSpecTokens(details.itemSummary) ? details.itemSummary : undefined,
    });

  return {
    serviceLabel: SERVICE_FORMULAS[booking.service as ServiceKey]?.label || getServiceDisplayLabel(booking.service),
    cleanOrderDescription,
    cleanItemSummary: cleanItemSummary || quantityPrimary,
    sellCurrency,
    costCurrency,
    quantityPrimary,
    quantityBreakdown,
    unitSellRate,
    unitSellLabel,
    unitCostRate,
    unitCostLabel,
    totalSell,
    totalCost,
    quantities: rawQ,
    hotelName,
    hotelCity,
    hotelPropertyType,
    villaPax,
    hotelRoomItems,
    roomBreakdownText,
    hotelTotalRooms,
    hotelTotalPax,
    hotelQuantitySummary,
    airline,
    route,
    armadaRoute,
    vehicleType,
    tripType,
    seatClass,
    visaProduct,
    fullGroup,
    chargeSeat,
    hppVisaOnly,
    packageName,
    laMode: details?.laMode,
    hideComponentBreakdown: details?.hideComponentBreakdown,
    laSummaryItems: details?.laSummaryItems,
    laComponents: isLaSummaryMode(details, booking.service) ? undefined : details?.laComponents,
    notes: details?.notes,
    hcnResvNumber: extractBookingHcnResv(booking, details) || undefined,
    ...(() => {
      const cp = extractBookingContactPerson(booking, details);
      return {
        contactPersonName: cp.name || undefined,
        contactPersonPhone: cp.phone || undefined,
      };
    })(),
  };
}

// ---------------------------------------------------------------------------
// SHARED CURRENCY, FORMATTING & PAYOUT GUARD HELPERS
// ---------------------------------------------------------------------------

export function safeNum(v: number | string | null | undefined): number {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

export function formatMoney(v: number | string | null | undefined, currency = "IDR"): string {
  const n = safeNum(v);
  return `${currency} ${n.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export interface PayoutGuardPayment {
  direction: string;
  currency?: string | null;
  amount: number | string;
  baseAmount?: number | string | null;
  actualRate?: number | string | null;
  originCurrency?: string | null;
  originRate?: number | string | null;
  originAmount?: number | string | null;
  approvalStatus?: string | null;
  number?: string | null;
  notes?: string | null;
  isClientRefund?: boolean | null;
}

export interface VendorPayoutGuardResult {
  allowed: boolean;
  mode: "SAME_CURRENCY" | "BASE_IDR";
  unitLabel: string;
  approvedIn: number;
  pendingIn: number;
  existingOut: number;
  projectedOut: number;
  availableBalance: number;
  reason: string | null;
}

/**
 * Validates that outbound vendor payouts never exceed approved inbound client receipts.
 * - Counts only non-pending (`approvalStatus !== "PENDING_APPROVAL"`) client Pay In rows.
 * - Compares in original currency only when sellCurrency === costCurrency === payoutCurrency
 *   AND every existing booking payment matches that same currency; otherwise normalizes to BASE_IDR.
 */
export function evaluateVendorPayoutGuard(params: {
  bookingPayments: PayoutGuardPayment[];
  sellCurrency: string;
  costCurrency: string;
  payoutAmount: number;
  payoutRate: number;
  payoutCurrency?: string;
}): VendorPayoutGuardResult {
  const sellCur = (params.sellCurrency || "SAR").toUpperCase();
  const costCur = (params.costCurrency || "SAR").toUpperCase();
  const payoutCur = (params.payoutCurrency || costCur).toUpperCase();
  const activeBookingPayments = params.bookingPayments.filter(
    (p) =>
      !isRemittanceAdminFeePayment(p as PaymentConversionInput) &&
      !isPaymentVoidedOrReversal(p as PaymentConversionInput)
  );
  const sameCurrency =
    sellCur === costCur &&
    payoutCur === costCur &&
    activeBookingPayments.every((p) => String(p.currency || sellCur).toUpperCase() === costCur);

  const toBaseIdr = (p: PayoutGuardPayment): number => {
    const explicitBase = safeNum(p.baseAmount);
    if (explicitBase !== 0) return explicitBase;
    const rate = safeNum(p.actualRate) || (String(p.currency || "").toUpperCase() === "IDR" ? 1 : getDefaultManualRate(String(p.currency || "SAR")));
    return safeNum(p.amount) * rate;
  };

  const inRows = activeBookingPayments.filter((p) => String(p.direction || "").toLowerCase() === "in");
  const refundRows = activeBookingPayments.filter(
    (p) =>
      String(p.direction || "").toLowerCase() === "out" &&
      isClientRefundPayment(p as PaymentConversionInput) &&
      (p.approvalStatus || "APPROVED") !== "PENDING_APPROVAL"
  );
  const outRows = activeBookingPayments.filter(
    (p) =>
      String(p.direction || "").toLowerCase() === "out" &&
      !isClientRefundPayment(p as PaymentConversionInput)
  );

  const approvedInRows = inRows.filter((p) => (p.approvalStatus || "APPROVED") !== "PENDING_APPROVAL");
  const pendingInRows = inRows.filter((p) => p.approvalStatus === "PENDING_APPROVAL");

  const inSign = (p: PayoutGuardPayment) =>
    isAgentAdminFeeChargePayment(p as PaymentConversionInput) ? -1 : 1;

  const unitLabel = sameCurrency ? costCur : "IDR";
  const approvedRefunds = sameCurrency
    ? refundRows.reduce((s, p) => s + safeNum(p.amount), 0)
    : refundRows.reduce((s, p) => s + toBaseIdr(p), 0);
  const approvedInRaw = sameCurrency
    ? approvedInRows.reduce((s, p) => s + inSign(p) * safeNum(p.amount), 0)
    : approvedInRows.reduce((s, p) => s + inSign(p) * toBaseIdr(p), 0);
  const approvedIn = approvedInRaw - approvedRefunds;
  const pendingIn = sameCurrency
    ? pendingInRows.reduce((s, p) => s + inSign(p) * safeNum(p.amount), 0)
    : pendingInRows.reduce((s, p) => s + inSign(p) * toBaseIdr(p), 0);
  const existingOut = sameCurrency
    ? outRows.reduce((s, p) => s + safeNum(p.amount), 0)
    : outRows.reduce((s, p) => s + toBaseIdr(p), 0);

  const payoutNormalized = sameCurrency
    ? Math.max(0, safeNum(params.payoutAmount))
    : Math.max(0, safeNum(params.payoutAmount) * (safeNum(params.payoutRate) || (payoutCur === "IDR" ? 1 : getDefaultManualRate(payoutCur))));

  const projectedOut = existingOut + payoutNormalized;
  const availableBalance = Math.max(0, approvedIn - existingOut);
  const tolerance = sameCurrency ? 0.001 : 1;

  if (approvedIn <= 0) {
    const reason =
      pendingIn > 0
        ? `Pemasukan dari client (${formatMoney(pendingIn, unitLabel)}) masih berstatus PENDING_APPROVAL dan menunggu persetujuan Finance.`
        : `Belum ada pemasukan tervalidasi dari client untuk booking ini. Pengeluaran vendor (${costCur}) harus menunggu dana masuk (${unitLabel}).`;
    return {
      allowed: false,
      mode: sameCurrency ? "SAME_CURRENCY" : "BASE_IDR",
      unitLabel,
      approvedIn,
      pendingIn,
      existingOut,
      projectedOut,
      availableBalance,
      reason,
    };
  }

  if (projectedOut > approvedIn + tolerance) {
    const scopeNote = sameCurrency
      ? `dalam mata uang asal (${costCur})`
      : `dalam ekuivalen IDR (lintas mata uang ${sellCur}/${payoutCur} → ${costCur})`;
    return {
      allowed: false,
      mode: sameCurrency ? "SAME_CURRENCY" : "BASE_IDR",
      unitLabel,
      approvedIn,
      pendingIn,
      existingOut,
      projectedOut,
      availableBalance,
      reason: `Pengeluaran vendor (${formatMoney(projectedOut, unitLabel)}) tidak boleh melebihi pemasukan client tervalidasi (${formatMoney(approvedIn, unitLabel)}) ${scopeNote}.`,
    };
  }

  return {
    allowed: true,
    mode: sameCurrency ? "SAME_CURRENCY" : "BASE_IDR",
    unitLabel,
    approvedIn,
    pendingIn,
    existingOut,
    projectedOut,
    availableBalance,
    reason: null,
  };
}

// ---------------------------------------------------------------------------
// CROSS-CURRENCY PARTIAL PAYMENT CONVERSION & PERCENTAGE PROGRESS HELPERS
// ---------------------------------------------------------------------------

export interface PaymentConversionInput {
  id?: number;
  number?: string | null;
  bookingId?: number | null;
  direction?: string | null;
  currency?: string | null;
  amount: number | string;
  actualRate?: number | string | null;
  baseAmount?: number | string | null;
  originCurrency?: string | null;
  originRate?: number | string | null;
  originAmount?: number | string | null;
  approvalStatus?: string | null;
  termin?: number | null;
  method?: string | null;
  notes?: string | null;
  isAdminFee?: boolean | null;
  isClientRefund?: boolean | null;
}

export interface BookingConversionInput {
  id?: number;
  currency?: string | null;
  clientCurrency?: string | null;
  vendorCurrency?: string | null;
  sell?: number | string | null;
  hpp?: number | string | null;
  serviceDetails?: string | null;
  invoiceDate?: string | null;
}

export interface ConvertedPaymentResult {
  paymentCurrency: string;
  paymentAmount: number;
  transactionRate: number;
  baseIdr: number;
  originCurrency: string;
  originRate: number;
  convertedAmount: number;
  isCrossCurrency: boolean;
  percentageOfTotal: number;
}

export interface BookingSideProgress<TPayment extends PaymentConversionInput = PaymentConversionInput> {
  direction: "in" | "out";
  originCurrency: string;
  originRateFallback: number;
  totalBill: number;
  paidOriginal: number;
  paidIdr: number;
  grossPaidOriginal?: number;
  grossPaidIdr?: number;
  agentAdminChargeOriginal?: number;
  agentAdminChargeIdr?: number;
  remainingOriginal: number;
  rawPercentage: number;
  percentage: number;
  status: "Paid" | "Partial" | "Unpaid";
  isPaid: boolean;
  isPartial: boolean;
  items: Array<{
    payment: TPayment;
    conversion: ConvertedPaymentResult;
  }>;
}

export function resolveBookingOriginCurrency(
  booking: BookingConversionInput | null | undefined,
  direction: "in" | "out"
): string {
  if (!booking) return "SAR";
  const raw =
    direction === "in"
      ? booking.clientCurrency || booking.currency
      : booking.vendorCurrency || booking.currency;
  return String(raw || "SAR").toUpperCase();
}

export function isRemittanceAdminFeePayment(
  payment:
    | {
        number?: string | null;
        method?: string | null;
        notes?: string | null;
        isAdminFee?: boolean | null;
      }
    | null
    | undefined
): boolean {
  if (!payment) return false;
  if (payment.isAdminFee === true) return true;
  const m = String(payment.method || "").trim().toUpperCase();
  if (m === "REMITTANCE_ADMIN_FEE" || m === "BOOKING_ADMIN_FEE") return true;
  if (String(payment.number || "").trim().toUpperCase().startsWith("POUT-ADM-")) return true;
  const nStr = String(payment.notes || "");
  if (nStr.includes("[REMITTANCE_ADMIN_FEE") || nStr.includes("[BOOKING_ADMIN_FEE")) return true;
  return false;
}

export function isClientRefundPayment(
  payment:
    | {
        number?: string | null;
        notes?: string | null;
        isClientRefund?: boolean | null;
      }
    | null
    | undefined
): boolean {
  if (!payment) return false;
  if (payment.isClientRefund === true) return true;
  if (String(payment.number || "").trim().toUpperCase().startsWith("RFND-")) return true;
  if (String(payment.notes || "").includes("[CLIENT_REFUND")) return true;
  return false;
}

export function extractPaymentAdminFeeNote(notes?: string | null): string {
  const raw = String(notes || "");
  const m = raw.match(/\[ADMIN_FEE_NOTE:([^\]]*)\]/);
  if (m && m[1]) return m[1].trim();
  return "";
}

export function upsertAdminFeeNoteTag(
  notes: string | null | undefined,
  feeNote?: string | null
): string {
  const cleanedBase = String(notes || "")
    .replace(/\s*\[ADMIN_FEE_NOTE:[^\]]*\]/g, "")
    .trim();
  const cleanFeeNote = String(feeNote || "")
    .replace(/[\[\]]/g, "")
    .trim()
    .slice(0, 240);
  if (!cleanFeeNote) return cleanedBase;
  return [cleanedBase, `[ADMIN_FEE_NOTE:${cleanFeeNote}]`]
    .filter(Boolean)
    .join(" ")
    .slice(0, 4000);
}

export function isAgentAdminFeeChargePayment(
  payment:
    | {
        number?: string | null;
        method?: string | null;
        notes?: string | null;
      }
    | null
    | undefined
): boolean {
  if (!payment) return false;
  const numStr = String(payment.number || "").trim().toUpperCase();
  if (numStr.startsWith("CADM-")) return true;
  const m = String(payment.method || "").trim().toUpperCase();
  if (m === "ADMIN FEE CHARGE" || m === "AGENT_ADMIN_CHARGE") return true;
  const nStr = String(payment.notes || "");
  if (nStr.includes("[AGENT_ADMIN_CHARGE")) return true;
  return false;
}

export function isPaymentAdminFeeChargedToAgent(
  payment:
    | {
        notes?: string | null;
      }
    | null
    | undefined
): boolean {
  if (!payment) return false;
  return String(payment.notes || "").includes("[CHARGE_ADMIN_TO_AGENT");
}

export interface AgentAdminChargeMeta {
  parentNumber?: string;
  parentId?: number;
  bookingRef?: string;
  cadmNumber?: string;
  feeClientText?: string;
  feeIdr?: number;
}

export function extractAgentAdminChargeMeta(notes?: string | null): AgentAdminChargeMeta {
  const raw = String(notes || "");
  const meta: AgentAdminChargeMeta = {};
  const chargeMatch = raw.match(/\[AGENT_ADMIN_CHARGE\|([^\]]+)\]/);
  if (chargeMatch && chargeMatch[1]) {
    for (const part of chargeMatch[1].split("|")) {
      if (part.startsWith("PARENT:")) meta.parentNumber = part.slice("PARENT:".length).trim();
      else if (part.startsWith("PARENT_ID:")) {
        const pid = Number(part.slice("PARENT_ID:".length).trim());
        if (Number.isFinite(pid) && pid > 0) meta.parentId = pid;
      } else if (part.startsWith("REF:")) meta.bookingRef = part.slice("REF:".length).trim();
    }
  }
  const parentMatch = raw.match(/\[CHARGE_ADMIN_TO_AGENT\|([^\]]+)\]/);
  if (parentMatch && parentMatch[1]) {
    for (const part of parentMatch[1].split("|")) {
      if (part.startsWith("CADM:")) meta.cadmNumber = part.slice("CADM:".length).trim();
      else if (part.startsWith("FEE_CLIENT:")) meta.feeClientText = part.slice("FEE_CLIENT:".length).trim();
      else if (part.startsWith("FEE_IDR:")) {
        const fIdr = Number(part.slice("FEE_IDR:".length).trim());
        if (Number.isFinite(fIdr)) meta.feeIdr = fIdr;
      }
    }
  }
  return meta;
}

export function buildAgentAdminChargeNoteTag(params: {
  parentNumber: string;
  parentId: number;
  bookingRef: string;
}): string {
  return `[AGENT_ADMIN_CHARGE|PARENT:${params.parentNumber}|PARENT_ID:${params.parentId}|REF:${params.bookingRef}]`;
}

export function buildParentChargedToAgentTag(params: {
  cadmNumber: string;
  feeClientAmount: number;
  clientCurrency: string;
  feeIdr: number;
}): string {
  return `[CHARGE_ADMIN_TO_AGENT|CADM:${params.cadmNumber}|FEE_CLIENT:${params.feeClientAmount.toFixed(2)} ${params.clientCurrency}|FEE_IDR:${Math.round(params.feeIdr)}]`;
}

export function isAdminFeeLinkedToBookingRef(
  payment: { number?: string | null; method?: string | null; notes?: string | null; isAdminFee?: boolean | null },
  bookingReference?: string | null
): boolean {
  if (!bookingReference || !isRemittanceAdminFeePayment(payment)) return false;
  const notesStr = String(payment.notes || "");
  const refEscaped = bookingReference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\|REF:${refEscaped}(?:\\||\\])`).test(notesStr);
}

/**
 * True when an outbound Remittance cash-delivery order has been funded by the company
 * to the Remittance partner (`PENDING_DELIVERY`) and is awaiting physical SAR cash
 * handover to the Saudi vendor. Once Remittance confirms delivery (`SENT_TO_VENDOR`),
 * this returns false and Vendor payable is automatically reduced.
 */
export function isPaymentPendingVendorDelivery(
  payment:
    | {
        direction?: string | null;
        approvalStatus?: string | null;
      }
    | null
    | undefined
): boolean {
  if (!payment) return false;
  return (
    String(payment.direction || "").toLowerCase() === "out" &&
    String(payment.approvalStatus || "").trim().toUpperCase() === "PENDING_DELIVERY"
  );
}

export function computeRemittanceMinAdminFeeBaseIdr(remit?: {
  minAdminFee?: string | number | null;
  adminFeeCurrency?: string | null;
} | null): number {
  if (!remit) return 0;
  const minAmt = Math.max(0, Number(remit.minAdminFee || 0));
  if (!Number.isFinite(minAmt) || minAmt <= 0) return 0;
  const cur = String(remit.adminFeeCurrency || "IDR").toUpperCase();
  const rate = cur === "IDR" ? 1 : getDefaultManualRate(cur);
  return Math.round(minAmt * rate * 100) / 100;
}

export interface BookingContractRateSummary {
  originCurrency: string;
  isTemporary: boolean;
  transactionCount: number;
  rates: number[];
  temporaryRate: number;
  rawAverageRate: number;
  averageRate: number;
  effectiveRate: number;
}

function readStoredTemporaryRate(
  booking: BookingConversionInput | null | undefined,
  direction: "in" | "out"
): number {
  const originCur = resolveBookingOriginCurrency(booking, direction);
  if (originCur === "IDR") return 1;
  if (booking?.serviceDetails) {
    try {
      const details = JSON.parse(booking.serviceDetails) as Record<string, unknown>;
      const sellCur = resolveBookingOriginCurrency(booking, "in");
      const costCur = resolveBookingOriginCurrency(booking, "out");
      if (direction === "in") {
        const initRate = Number(details?.initialContractRate);
        if (Number.isFinite(initRate) && initRate > 0) return initRate;
        const mRate = Number(details?.manualExchangeRate);
        if (Number.isFinite(mRate) && mRate > 0) return mRate;
        const tRate = Number((details?.paymentTenor as Record<string, unknown> | undefined)?.manualExchangeRate);
        if (Number.isFinite(tRate) && tRate > 0) return tRate;
      } else {
        const initVRate = Number(details?.initialVendorExchangeRate);
        if (Number.isFinite(initVRate) && initVRate > 0) return initVRate;
        const vRate = Number(details?.vendorExchangeRate);
        if (Number.isFinite(vRate) && vRate > 0) return vRate;
        if (sellCur === costCur) {
          const initRate = Number(details?.initialContractRate);
          if (Number.isFinite(initRate) && initRate > 0) return initRate;
          const mRate = Number(details?.manualExchangeRate);
          if (Number.isFinite(mRate) && mRate > 0) return mRate;
          const tRate = Number((details?.paymentTenor as Record<string, unknown> | undefined)?.manualExchangeRate);
          if (Number.isFinite(tRate) && tRate > 0) return tRate;
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return getDefaultManualRate(originCur);
}

/**
 * Computes the auto-averaged exchange rate from all active non-admin-fee payments for a booking side.
 * Temporary contract rate acts as initial fallback until >= 1 payment is recorded, then switches
 * dynamically to `Math.ceil((sum of payment origin rates / N))` (e.g. (4850+4830+4775)/3 = 4819).
 */
export function computeBookingAverageTransactionRate<TPayment extends PaymentConversionInput>(
  booking: BookingConversionInput | null | undefined,
  payments: TPayment[] = [],
  direction: "in" | "out" = "in"
): BookingContractRateSummary {
  const originCurrency = resolveBookingOriginCurrency(booking, direction);
  const temporaryRate = readStoredTemporaryRate(booking, direction);
  if (originCurrency === "IDR") {
    return {
      originCurrency,
      isTemporary: false,
      transactionCount: 0,
      rates: [],
      temporaryRate: 1,
      rawAverageRate: 1,
      averageRate: 1,
      effectiveRate: 1,
    };
  }

  const relevant = (payments || []).filter((p) => {
    if (String(p.direction || "").toLowerCase() !== direction) return false;
    if (booking?.id != null && p.bookingId !== undefined) {
      if (p.bookingId === null || Number(p.bookingId) !== Number(booking.id)) {
        return false;
      }
    }
    if (isPaymentVoidedOrReversal(p)) return false;
    if (isRemittanceAdminFeePayment(p)) return false;
    if (isAgentAdminFeeChargePayment(p)) return false;
    if (isPaymentPendingVendorDelivery(p)) return false;
    return true;
  });

  const rates: number[] = [];
  for (const p of relevant) {
    const payCur = String(p.currency || originCurrency).toUpperCase();
    let usedRate = 0;
    if (payCur === originCurrency) {
      usedRate = safeNum(p.actualRate);
    } else if (
      (!p.originCurrency || String(p.originCurrency).toUpperCase() === originCurrency) &&
      safeNum(p.originRate) > 0
    ) {
      usedRate = safeNum(p.originRate);
    } else if (safeNum(p.baseAmount) > 0 && safeNum(p.originAmount) > 0) {
      usedRate = Math.abs(safeNum(p.baseAmount)) / Math.abs(safeNum(p.originAmount));
    }
    if (Number.isFinite(usedRate) && usedRate > 0) {
      rates.push(Number(usedRate.toFixed(4)));
    }
  }

  if (rates.length === 0) {
    return {
      originCurrency,
      isTemporary: true,
      transactionCount: 0,
      rates: [],
      temporaryRate,
      rawAverageRate: temporaryRate,
      averageRate: temporaryRate,
      effectiveRate: temporaryRate,
    };
  }

  const sum = rates.reduce((acc, r) => acc + r, 0);
  const rawAvg = sum / rates.length;
  const averageRate = Math.ceil(Number(rawAvg.toFixed(4)));

  return {
    originCurrency,
    isTemporary: false,
    transactionCount: rates.length,
    rates,
    temporaryRate,
    rawAverageRate: Number(rawAvg.toFixed(2)),
    averageRate,
    effectiveRate: averageRate,
  };
}

/**
 * Updates `booking.serviceDetails` JSON so `initialContractRate` keeps the original temporary patokan
 * while `manualExchangeRate` (and `paymentTenor.manualExchangeRate`) & `vendorExchangeRate` auto-sync
 * to the average of actual recorded transaction rates.
 */
export function syncServiceDetailsWithAverageRates<TPayment extends PaymentConversionInput>(
  serviceDetailsRaw: string | null | undefined,
  booking: BookingConversionInput,
  allBookingPayments: TPayment[]
): {
  updatedDetailsJson: string;
  inRateInfo: BookingContractRateSummary;
  outRateInfo: BookingContractRateSummary;
} {
  let details: Record<string, unknown> = {};
  if (serviceDetailsRaw) {
    try {
      const parsed = JSON.parse(serviceDetailsRaw);
      if (parsed && typeof parsed === "object") details = { ...parsed };
    } catch {
      details = {};
    }
  }

  const inCur = resolveBookingOriginCurrency(booking, "in");
  const outCur = resolveBookingOriginCurrency(booking, "out");

  if (inCur !== "IDR") {
    const existingManual = Number(details.manualExchangeRate);
    const tenorManual = Number((details.paymentTenor as Record<string, unknown> | undefined)?.manualExchangeRate);
    if (!(Number(details.initialContractRate) > 0)) {
      const fallbackInit =
        Number.isFinite(existingManual) && existingManual > 0
          ? existingManual
          : Number.isFinite(tenorManual) && tenorManual > 0
          ? tenorManual
          : getDefaultManualRate(inCur);
      details.initialContractRate = fallbackInit;
    }
  }
  if (outCur !== "IDR") {
    const existingVendor = Number(details.vendorExchangeRate);
    if (!(Number(details.initialVendorExchangeRate) > 0) && Number.isFinite(existingVendor) && existingVendor > 0) {
      details.initialVendorExchangeRate = existingVendor;
    }
  }

  const hydratedBooking: BookingConversionInput = {
    ...booking,
    serviceDetails: JSON.stringify(details),
  };

  const inRateInfo = computeBookingAverageTransactionRate(hydratedBooking, allBookingPayments, "in");
  const outRateInfo = computeBookingAverageTransactionRate(hydratedBooking, allBookingPayments, "out");

  const effectiveInRate =
    inCur === "IDR"
      ? 1
      : inRateInfo.transactionCount > 0
      ? inRateInfo.averageRate
      : Number(details.initialContractRate || getDefaultManualRate(inCur));

  if (inCur !== "IDR") {
    details.manualExchangeRate = effectiveInRate;
    details.contractRateMode = inRateInfo.transactionCount > 0 ? "AVERAGE_ACTUAL_PAYMENTS" : "TEMPORARY";
    details.contractRateTransactionCount = inRateInfo.transactionCount;
    details.contractRateHistory = inRateInfo.rates;
  } else {
    details.manualExchangeRate = 1;
    details.contractRateMode = "AVERAGE_ACTUAL_PAYMENTS";
    details.contractRateTransactionCount = 0;
    details.contractRateHistory = [];
  }

  if (details.paymentTenor && typeof details.paymentTenor === "object") {
    const pt = { ...(details.paymentTenor as Record<string, unknown>) };
    const totalSell = Number(booking.sell ?? pt.totalSellOriginal ?? 0);
    const ptType = (pt.tenorType as PaymentTenorType | undefined) || "ACTUAL";
    if (ptType === "ACTUAL") {
      const actualSnap = buildActualPaymentTenorSnapshot(
        {
          ...booking,
          sell: totalSell,
          serviceDetails: JSON.stringify(details),
        },
        allBookingPayments as ActualPaymentTenorInput[]
      );
      details.paymentTenor = {
        ...actualSnap,
        manualExchangeRate: inCur === "IDR" ? 1 : effectiveInRate,
      };
    } else {
      details.paymentTenor = computeTenorSchedule({
        totalSellOriginal: totalSell,
        manualExchangeRate: effectiveInRate,
        currency: inCur,
        tenorType: ptType,
        invoiceDate: String(booking.invoiceDate || new Date().toISOString().slice(0, 10)),
        customMilestones: Array.isArray(pt.milestones) ? (pt.milestones as Partial<PaymentTenorMilestone>[]) : undefined,
      });
    }
  }

  if (outCur !== "IDR") {
    if (outRateInfo.transactionCount > 0) {
      details.vendorExchangeRate = outRateInfo.averageRate;
      details.vendorRateMode = "AVERAGE_ACTUAL_PAYMENTS";
      details.vendorRateTransactionCount = outRateInfo.transactionCount;
      details.vendorRateHistory = outRateInfo.rates;
    } else if (Number(details.initialVendorExchangeRate) > 0) {
      details.vendorExchangeRate = Number(details.initialVendorExchangeRate);
      details.vendorRateMode = "TEMPORARY";
      details.vendorRateTransactionCount = 0;
      details.vendorRateHistory = [];
    } else {
      details.vendorRateMode = "TEMPORARY";
      details.vendorRateTransactionCount = 0;
      details.vendorRateHistory = [];
    }
  } else {
    details.vendorExchangeRate = 1;
    details.vendorRateMode = "AVERAGE_ACTUAL_PAYMENTS";
    details.vendorRateTransactionCount = 0;
    details.vendorRateHistory = [];
  }

  return {
    updatedDetailsJson: JSON.stringify(details),
    inRateInfo,
    outRateInfo,
  };
}

export function resolveBookingOriginRate(
  booking: BookingConversionInput | null | undefined,
  direction: "in" | "out",
  payments?: PaymentConversionInput[]
): number {
  const originCur = resolveBookingOriginCurrency(booking, direction);
  if (originCur === "IDR") return 1;
  if (payments && payments.length > 0) {
    const avg = computeBookingAverageTransactionRate(booking, payments, direction);
    if (avg.transactionCount > 0 && avg.averageRate > 0) {
      return avg.averageRate;
    }
  }
  if (booking?.serviceDetails) {
    try {
      const details = JSON.parse(booking.serviceDetails) as Record<string, unknown>;
      const sellCur = resolveBookingOriginCurrency(booking, "in");
      const costCur = resolveBookingOriginCurrency(booking, "out");
      if (direction === "in") {
        const mRate = Number(details?.manualExchangeRate);
        if (Number.isFinite(mRate) && mRate > 0) return mRate;
        const tRate = Number((details?.paymentTenor as Record<string, unknown> | undefined)?.manualExchangeRate);
        if (Number.isFinite(tRate) && tRate > 0) return tRate;
      } else {
        const vRate = Number(details?.vendorExchangeRate);
        if (Number.isFinite(vRate) && vRate > 0) return vRate;
        if (sellCur === costCur) {
          const mRate = Number(details?.manualExchangeRate);
          if (Number.isFinite(mRate) && mRate > 0) return mRate;
          const tRate = Number((details?.paymentTenor as Record<string, unknown> | undefined)?.manualExchangeRate);
          if (Number.isFinite(tRate) && tRate > 0) return tRate;
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return getDefaultManualRate(originCur);
}

export function isBookingCancelled(booking: { status?: string | null } | null | undefined): boolean {
  const s = String(booking?.status || "").trim().toLowerCase();
  return s === "cancelled" || s === "canceled" || s === "dibatalkan";
}

export function extractLaB2bLink(
  booking: { service?: string | null; serviceDetails?: string | null } | null | undefined
): LaB2bLinkInfo {
  const empty: LaB2bLinkInfo = {
    isPartOfLaB2b: false,
    parentBookingId: null,
    parentReference: "",
    parentPackageName: "",
    revenueMode: "INCLUDED_IN_PARENT",
    excludesRevenueFromTotals: false,
  };
  if (!booking || !booking.serviceDetails) return empty;
  const svc = String(booking.service || "").trim().toLowerCase();
  if (svc === "la b2b" || svc === "la-b2b") return empty;
  try {
    const parsed = JSON.parse(booking.serviceDetails) as Partial<ServiceDetails>;
    if (!parsed || typeof parsed !== "object") return empty;
    const rawId = Number(parsed.laB2bParentBookingId);
    const parentBookingId = Number.isFinite(rawId) && rawId > 0 ? Math.trunc(rawId) : null;
    const parentReference = String(parsed.laB2bParentReference || "").trim();
    const parentPackageName = String(parsed.laB2bParentPackageName || "").trim();
    const isLinked = Boolean(parsed.isPartOfLaB2b && (parentBookingId !== null || parentReference));
    if (!isLinked) return empty;
    const revenueMode: LaB2bRevenueMode =
      parsed.laB2bRevenueMode === "SEPARATE_BILLING" ? "SEPARATE_BILLING" : "INCLUDED_IN_PARENT";
    return {
      isPartOfLaB2b: true,
      parentBookingId,
      parentReference,
      parentPackageName,
      revenueMode,
      excludesRevenueFromTotals: revenueMode === "INCLUDED_IN_PARENT",
    };
  } catch {
    return empty;
  }
}

export function isBookingRevenueIncludedInLaB2b(
  booking: { service?: string | null; serviceDetails?: string | null } | null | undefined
): boolean {
  return extractLaB2bLink(booking).excludesRevenueFromTotals;
}

export function isPaymentVoided(payment: { approvalStatus?: string | null } | null | undefined): boolean {
  return String(payment?.approvalStatus || "").trim().toUpperCase() === "VOIDED";
}

export function isPaymentReversal(
  payment: { approvalStatus?: string | null; amount?: number | string | null } | null | undefined
): boolean {
  if (!payment) return false;
  return (
    String(payment.approvalStatus || "").trim().toUpperCase() === "REVERSAL" ||
    safeNum(payment.amount) < 0
  );
}

export function isPaymentVoidedOrReversal(
  payment: { approvalStatus?: string | null; amount?: number | string | null } | null | undefined
): boolean {
  return isPaymentVoided(payment) || isPaymentReversal(payment);
}

export interface PaymentCorrectionMeta {
  voidedBy?: { reversalId: number; reversalNumber: string; date?: string };
  reversalOf?: { originalId: number; originalNumber: string; termin?: string };
  reallocatedTo?: { bookingId: number; bookingRef: string; newPaymentNumber?: string };
  reallocatedFrom?: { bookingId: number; bookingRef: string; originalNumber?: string };
}

export function parsePaymentCorrectionMeta(notes?: string | null): PaymentCorrectionMeta {
  const text = String(notes || "");
  const meta: PaymentCorrectionMeta = {};
  const voidMatch = text.match(/\[VOIDED_BY:#(\d+)\|([^|\]]+)(?:\|([^\]]+))?\]/);
  if (voidMatch) {
    meta.voidedBy = {
      reversalId: Number(voidMatch[1]),
      reversalNumber: voidMatch[2],
      date: voidMatch[3],
    };
  }
  const revMatch = text.match(/\[REVERSAL_OF:#(\d+)\|([^|\]]+)(?:\|([^\]]+))?\]/);
  if (revMatch) {
    meta.reversalOf = {
      originalId: Number(revMatch[1]),
      originalNumber: revMatch[2],
      termin: revMatch[3],
    };
  }
  const toMatch = text.match(/\[REALLOCATED_TO:#(\d+)\|([^|\]]+)(?:\|([^\]]+))?\]/);
  if (toMatch) {
    meta.reallocatedTo = {
      bookingId: Number(toMatch[1]),
      bookingRef: toMatch[2],
      newPaymentNumber: toMatch[3],
    };
  }
  const fromMatch = text.match(/\[REALLOCATED_FROM:#(\d+)\|([^|\]]+)(?:\|([^\]]+))?\]/);
  if (fromMatch) {
    meta.reallocatedFrom = {
      bookingId: Number(fromMatch[1]),
      bookingRef: fromMatch[2],
      originalNumber: fromMatch[3],
    };
  }
  return meta;
}

/**
 * Converts a payment record into the booking's original currency (clientCurrency or vendorCurrency)
 * using the transaction-time exchange rate ("Aktual Kurs"):
 * - Same currency -> 1:1 exact amount.
 * - Origin IDR & foreign payment -> exact baseAmount (amount * actualRate).
 * - Origin foreign & IDR/other FX payment -> baseAmount / originRate (locked at transaction time if stored).
 * - Preserves negative signs for immutable REVERSAL entries so original + reversal cancel out cleanly to 0.00.
 */
export function convertPaymentToOriginCurrency(
  payment: PaymentConversionInput,
  originCurrency: string,
  fallbackOriginRate?: number,
  totalBill?: number
): ConvertedPaymentResult {
  const payCur = String(payment.currency || originCurrency || "IDR").toUpperCase();
  const origCur = String(originCurrency || payment.originCurrency || payCur || "SAR").toUpperCase();
  const rawPayAmt = safeNum(payment.amount);
  const rawBaseAmt = safeNum(payment.baseAmount);
  const sign = rawPayAmt < 0 || rawBaseAmt < 0 ? -1 : 1;
  const absPayAmt = Math.abs(rawPayAmt);

  const txRate =
    payCur === "IDR"
      ? 1
      : safeNum(payment.actualRate) > 0
      ? safeNum(payment.actualRate)
      : getDefaultManualRate(payCur);

  const absExplicitBase = Math.abs(rawBaseAmt);
  const absBaseIdr =
    absExplicitBase > 0
      ? Math.round(absExplicitBase * 100) / 100
      : Math.round(absPayAmt * txRate * 100) / 100;

  const isCrossCurrency = payCur !== origCur;
  const storedOrigMatches =
    !payment.originCurrency || String(payment.originCurrency).toUpperCase() === origCur;

  let originRate: number;
  if (origCur === "IDR") {
    originRate = 1;
  } else if (!isCrossCurrency) {
    originRate = txRate;
  } else if (storedOrigMatches && safeNum(payment.originRate) > 0) {
    originRate = safeNum(payment.originRate);
  } else if (safeNum(fallbackOriginRate) > 0) {
    originRate = safeNum(fallbackOriginRate);
  } else {
    originRate = getDefaultManualRate(origCur);
  }

  let absConvertedAmount: number;
  if (!isCrossCurrency) {
    absConvertedAmount = Math.round(absPayAmt * 100) / 100;
  } else if (storedOrigMatches && Math.abs(safeNum(payment.originAmount)) > 0) {
    absConvertedAmount = Math.round(Math.abs(safeNum(payment.originAmount)) * 100) / 100;
  } else if (origCur === "IDR") {
    absConvertedAmount = Math.round(absBaseIdr * 100) / 100;
  } else {
    absConvertedAmount =
      originRate > 0 ? Math.round((absBaseIdr / originRate) * 100) / 100 : Math.round(absPayAmt * 100) / 100;
  }

  const payAmt = sign * absPayAmt;
  const baseIdr = sign * absBaseIdr;
  const convertedAmount = sign * absConvertedAmount;
  const bill = safeNum(totalBill);
  const percentageOfTotal =
    bill > 0 ? Math.round((convertedAmount / bill) * 1000) / 10 : 0;

  return {
    paymentCurrency: payCur,
    paymentAmount: payAmt,
    transactionRate: txRate,
    baseIdr,
    originCurrency: origCur,
    originRate,
    convertedAmount,
    isCrossCurrency,
    percentageOfTotal,
  };
}

/**
 * Computes full partial payment progress for Agent ('in') or Vendor ('out') side of a booking,
 * converting any cross-currency payments using transaction-time Aktual Kurs and returning percentage progress.
 */
export function computeBookingSideProgress<TPayment extends PaymentConversionInput>(
  booking: BookingConversionInput,
  payments: TPayment[],
  direction: "in" | "out"
): BookingSideProgress<TPayment> {
  const originCurrency = resolveBookingOriginCurrency(booking, direction);

  const relevant = (payments || []).filter((p) => {
    const isRefund = isClientRefundPayment(p);
    const dir = String(p.direction || "").toLowerCase();
    const dirMatch =
      direction === "in"
        ? dir === "in" || (dir === "out" && isRefund)
        : dir === "out" && !isRefund;
    if (!dirMatch) return false;
    if (isPaymentVoidedOrReversal(p)) return false;
    if (isRemittanceAdminFeePayment(p)) return false;
    if (isPaymentPendingVendorDelivery(p)) return false;
    if (booking.id != null && p.bookingId !== undefined) {
      return p.bookingId !== null && Number(p.bookingId) === Number(booking.id);
    }
    return true;
  });

  const originRateFallback = resolveBookingOriginRate(booking, direction, relevant);
  const totalBill = isBookingCancelled(booking as { status?: string | null })
    ? 0
    : Math.max(0, safeNum(direction === "in" ? booking.sell : booking.hpp));

  const items = relevant.map((payment) => ({
    payment,
    conversion: convertPaymentToOriginCurrency(payment, originCurrency, originRateFallback, totalBill),
  }));

  const isAgentCharge = (payment: TPayment) =>
    direction === "in" && isAgentAdminFeeChargePayment(payment);
  const sideSign = (payment: TPayment) =>
    direction === "in" && (isAgentAdminFeeChargePayment(payment) || isClientRefundPayment(payment)) ? -1 : 1;

  const grossPaidOriginal =
    Math.round(
      items.reduce((sum, x) => sum + (sideSign(x.payment) > 0 ? x.conversion.convertedAmount : 0), 0) * 100
    ) / 100;
  const grossPaidIdr =
    Math.round(
      items.reduce((sum, x) => sum + (sideSign(x.payment) > 0 ? x.conversion.baseIdr : 0), 0) * 100
    ) / 100;
  const agentAdminChargeOriginal =
    Math.round(
      items.reduce((sum, x) => sum + (isAgentCharge(x.payment) ? x.conversion.convertedAmount : 0), 0) * 100
    ) / 100;
  const agentAdminChargeIdr =
    Math.round(
      items.reduce((sum, x) => sum + (isAgentCharge(x.payment) ? x.conversion.baseIdr : 0), 0) * 100
    ) / 100;

  const paidOriginal =
    Math.round(items.reduce((sum, x) => sum + sideSign(x.payment) * x.conversion.convertedAmount, 0) * 100) / 100;
  const paidIdr = Math.round(items.reduce((sum, x) => sum + sideSign(x.payment) * x.conversion.baseIdr, 0) * 100) / 100;
  const remainingOriginal = Math.max(0, Math.round((totalBill - paidOriginal) * 100) / 100);
  const rawPercentage = totalBill > 0 ? Math.round((paidOriginal / totalBill) * 1000) / 10 : 0;
  const percentage = Math.min(100, Math.max(0, rawPercentage));
  const isPaid = totalBill > 0 && paidOriginal >= totalBill - 0.01;
  const isPartial = !isPaid && paidOriginal > 0;
  const status: "Paid" | "Partial" | "Unpaid" = isPaid ? "Paid" : isPartial ? "Partial" : "Unpaid";

  return {
    direction,
    originCurrency,
    originRateFallback,
    totalBill,
    paidOriginal,
    paidIdr,
    grossPaidOriginal,
    grossPaidIdr,
    agentAdminChargeOriginal,
    agentAdminChargeIdr,
    remainingOriginal,
    rawPercentage,
    percentage,
    status,
    isPaid,
    isPartial,
    items,
  };
}

export function formatPaymentPct(pct: number): string {
  const n = Number.isFinite(pct) ? pct : 0;
  return `${Number.isInteger(n) ? n.toFixed(0) : n.toFixed(1)}%`;
}

export interface ActualPaymentTenorInput extends PaymentConversionInput {
  number?: string | null;
  transactionDate?: string | null;
  description?: string | null;
  method?: string | null;
}

/**
 * Computes Skema Tenor & Realisasi Kas strictly from actual recorded payments
 * with their prevailing exchange rates (actualRate / originRate), rather than mandatory % targets.
 */
export function computeActualCashTenorSummary<TPayment extends ActualPaymentTenorInput>(
  booking: BookingConversionInput,
  payments: TPayment[],
  direction: "in" | "out" = "in"
): ActualCashTenorSummary {
  const originCurrency = resolveBookingOriginCurrency(booking, direction);
  const totalBill = isBookingCancelled(booking as { status?: string | null })
    ? 0
    : Math.max(0, safeNum(direction === "in" ? booking.sell : booking.hpp));

  const activePayments = (payments || [])
    .filter((p) => {
      if (String(p.direction || "").toLowerCase() !== direction) return false;
      if (isRemittanceAdminFeePayment(p)) return false;
      if (isPaymentPendingVendorDelivery(p)) return false;
      if (booking.id != null && p.bookingId !== undefined) {
        if (p.bookingId === null || Number(p.bookingId) !== Number(booking.id)) {
          return false;
        }
      }
      return !isPaymentVoidedOrReversal(p);
    })
    .slice()
    .sort((a, b) => {
      const da = String(a.transactionDate || "");
      const db = String(b.transactionDate || "");
      if (da !== db) return da.localeCompare(db);
      const ta = Number(a.termin) || 0;
      const tb = Number(b.termin) || 0;
      if (ta !== tb) return ta - tb;
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    });

  const avgRateInfo = computeBookingAverageTransactionRate(booking, activePayments, direction);
  const referenceRate = avgRateInfo.effectiveRate;

  let cumulativeOrigin = 0;
  let totalPaidIdr = 0;

  const entries: ActualCashRealizationEntry[] = activePayments.map((p, idx) => {
    const conv = convertPaymentToOriginCurrency(p, originCurrency, referenceRate, totalBill);
    const isAgentCharge = direction === "in" && isAgentAdminFeeChargePayment(p);
    const sign = isAgentCharge ? -1 : 1;
    cumulativeOrigin = Math.round((cumulativeOrigin + sign * conv.convertedAmount) * 100) / 100;
    totalPaidIdr = Math.round((totalPaidIdr + sign * conv.baseIdr) * 100) / 100;
    const remainingAfter = Math.max(0, Math.round((totalBill - cumulativeOrigin) * 100) / 100);
    const cumulativePct =
      totalBill > 0 ? Math.min(100, Math.max(0, Math.round((cumulativeOrigin / totalBill) * 1000) / 10)) : 0;

    return {
      termin: Number(p.termin) > 0 ? Number(p.termin) : idx + 1,
      paymentId: p.id,
      paymentNumber: String(p.number || `PAY-${idx + 1}`),
      label:
        String(p.description || "").trim() ||
        (isAgentCharge ? "Potongan Biaya Admin Vendor / Remittance" : `Pembayaran Aktual Tahap ${idx + 1}`),
      transactionDate: String(p.transactionDate || booking.invoiceDate || "").slice(0, 10),
      paymentCurrency: conv.paymentCurrency,
      paymentAmount: sign * conv.paymentAmount,
      prevailingRate: conv.transactionRate,
      baseAmountIdr: sign * conv.baseIdr,
      originCurrency: conv.originCurrency,
      originRate: conv.originRate,
      realizedOriginAmount: sign * conv.convertedAmount,
      realizedPercentage: sign * conv.percentageOfTotal,
      cumulativeOriginAmount: cumulativeOrigin,
      cumulativePercentage: cumulativePct,
      remainingAfterOrigin: remainingAfter,
      method: p.method || "Bank Transfer",
      approvalStatus: p.approvalStatus || "APPROVED",
    };
  });

  const remainingOrigin = Math.max(0, Math.round((totalBill - cumulativeOrigin) * 100) / 100);
  const realizedPercentage =
    totalBill > 0 ? Math.min(100, Math.round((cumulativeOrigin / totalBill) * 1000) / 10) : 0;
  const remainingPercentage =
    totalBill > 0 ? Math.max(0, Math.round((100 - realizedPercentage) * 10) / 10) : 0;
  const weightedEffectiveRate =
    originCurrency === "IDR"
      ? 1
      : cumulativeOrigin > 0
      ? Math.round((totalPaidIdr / cumulativeOrigin) * 100) / 100
      : referenceRate;
  const remainingIdrAtReference =
    originCurrency === "IDR"
      ? Math.round(remainingOrigin)
      : Math.round(remainingOrigin * referenceRate);

  return {
    mode: "ACTUAL_PAYMENT_REALIZATION",
    direction,
    totalBillOriginal: totalBill,
    originalCurrency: originCurrency,
    referenceRate,
    initialTemporaryRate: avgRateInfo.temporaryRate,
    averageTransactionRate: avgRateInfo.averageRate,
    isContractRateTemporary: avgRateInfo.isTemporary,
    transactionRatesUsed: avgRateInfo.rates,
    totalBillIdrAtReference:
      originCurrency === "IDR" ? Math.round(totalBill) : Math.round(totalBill * referenceRate),
    totalPaidOrigin: cumulativeOrigin,
    totalPaidIdr,
    weightedEffectiveRate,
    realizedPercentage,
    remainingOrigin,
    remainingPercentage,
    remainingIdrAtReference,
    entries,
  };
}

export type DocumentAudience = "AGENT" | "VENDOR" | "INTERNAL";

/**
 * Strips internal system metadata bracket tags from descriptions/notes before external export.
 */
export function stripInternalSystemTags(raw: unknown): string {
  return String(raw ?? "")
    .replace(
      /\[(?:AGENT_ADMIN_CHARGE|CHARGE_ADMIN_TO_AGENT|PARENT_CHARGED_TO_AGENT|BOOKING_ADMIN_FEE|REMITTANCE_ADMIN_FEE|REVERSAL_OF|ADM_NOTE|BookingRef|AUTO_RECONCILED|HCN_RESV|CP_NAME|CP_PHONE|EDIT_LOG|SAUDI_CASH_DELIVERY|SAUDI_DELIVERY)[^\]]*\]/gi,
      ""
    )
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Sanitizes text for external PDF/Excel exports so Agent documents never expose Vendor/Remittance/HPP/COA details,
 * and Vendor documents never expose Agent/Client/Sell/Margin/Invoice details.
 */
export function sanitizeExternalText(
  raw: unknown,
  audience: DocumentAudience = "AGENT"
): string {
  const rawStr = String(raw ?? "").trim();
  if (!rawStr) return "";
  if (audience === "INTERNAL") return rawStr;

  let text = stripInternalSystemTags(rawStr);

  if (audience === "AGENT") {
    text = text
      .replace(
        /(?:Potongan|Beban|Biaya)\s+Biaya\s+Admin\s+(?:Vendor|Supplier|Remittance)(?:\s*\/\s*Remittance)?(?:\s*\([^)]*POUT[^)]*\))?/gi,
        "Penyesuaian Biaya Admin Pembayaran"
      )
      .replace(/\(\s*POUT-[A-Za-z0-9-]+\s*\)/gi, "")
      .replace(/\bPOUT-[A-Za-z0-9-]+\b/gi, "")
      .replace(/\b(?:Remittance|HPP|Margin(?:\s*Kotor)?|Markup|Profit|Laba\s*Kotor)(?:\s*[:=]?\s*\d+(?:[.,]\d+)?\s*%?)?/gi, "")
      .replace(/\b(?:Vendor|Supplier)\b/gi, "Penyedia Layanan");
  } else if (audience === "VENDOR") {
    text = text
      .replace(
        /(?:Potongan|Beban|Biaya)\s+Biaya\s+Admin\s+(?:Agen|Agent|Client)(?:\s*\([^)]*\))?/gi,
        "Penyesuaian Administrasi"
      )
      .replace(/\bINV-([A-Za-z0-9-]+)\b/gi, "REF-$1")
      .replace(/\b(?:CADM|PIN)-[A-Za-z0-9-]+\b/gi, "")
      .replace(/\b(?:Margin(?:\s*Kotor)?|Markup|Profit|Laba\s*Kotor|HPP)(?:\s*[:=]?\s*\d+(?:[.,]\d+)?\s*%?)?/gi, "")
      .replace(/\b(?:Agent|Agen|Client|Harga\s*Jual|Selling\s*Price)\b/gi, "Pihak Pemesan");
  }

  return text
    .replace(/\s+·\s+·\s+/g, " · ")
    .replace(/^[·\-,\s]+|[·\-,\s]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Sanitizes internal payment method strings (like "Remittance" or "Admin Fee Charge") for external PDF/Excel outputs.
 */
export function sanitizeExternalPaymentMethod(
  method: unknown,
  audience: DocumentAudience = "AGENT"
): string {
  const raw = String(method ?? "").trim();
  if (!raw) return "Bank Transfer";
  if (audience === "INTERNAL") return raw;
  const lower = raw.toLowerCase();
  if (lower === "remittance") return "Bank Transfer";
  if (lower === "admin fee charge" || lower.includes("admin fee")) {
    return "Penyesuaian Biaya Admin";
  }
  return raw;
}

/**
 * Sanitizes document reference labels (e.g. prevents leaking Client INV- prefix onto Vendor statements/receipts).
 */
export function sanitizeExternalDocumentNumber(
  docNumber: unknown,
  bookingRef: unknown,
  rowType: string,
  audience: DocumentAudience = "AGENT"
): string {
  const numStr = String(docNumber ?? "").trim();
  const refStr = String(bookingRef ?? "").trim();
  if (audience === "VENDOR") {
    if (rowType === "BOOKING" || /^INV-/i.test(numStr)) {
      return refStr ? `REF-${refStr}` : numStr.replace(/^INV-/i, "REF-");
    }
  }
  if (audience === "AGENT" && /^CADM-/i.test(numStr)) {
    return numStr.replace(/^CADM-/i, "ADJ-");
  }
  return numStr || (refStr ? `REF-${refStr}` : "—");
}

/**
 * Strips price/rate clauses and room/pax/night/unit order composition from a booking description or service name
 * while keeping the pure item title and location (e.g. "Hotel MAKKAH TOWER (Makkah) · 2 Quad rate SAR 1410 (4 malam)" -> "Hotel MAKKAH TOWER (Makkah)").
 */
export function stripServiceCompositionAndPrice(raw: unknown): string {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  s = stripInternalSystemTags(s);
  s = s.replace(/\s*\|\s*(?:Periode|Mulai|Rute\/ETA)[\s\S]*$/i, "");
  s = s.replace(
    /\s*·\s*(?:\d+\s*(?:Single(?:\s+Bed)?|Double|Twin|Triple|Quad|Quint|Suites?|Kamar|Unit|Pax|Kursi|Malam|Nights?|Hari|Days?|Komponen)\b|Villa\s+\d+|Room\b|Full\s+Group\b)[\s\S]*$/i,
    ""
  );
  s = s.replace(/\s+rate\s+(?:[A-Z]{3}\s*)?[\d.,]+[\s\S]*$/i, "");
  s = s.replace(
    /\s*\(\s*(?:\d+\s*(?:malam|nights?|hari|days?|pax|kamar|unit)(?:\s*[\/·×x]\s*\d+\s*(?:hari|days?|malam|nights?|pax))?|(?:Max|Maks)\s+\d+\s*pax(?:\s*·[^)]*)?)\s*\)\s*$/i,
    ""
  );
  return s
    .replace(/\s*[·|]\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function hasServiceCompositionOrPrice(raw: unknown): boolean {
  const s = String(raw ?? "").trim();
  if (!s) return false;
  return (
    /\brate\s+(?:[A-Z]{3}\s*)?[\d.,]+/i.test(s) ||
    /\s*·\s*(?:\d+\s*(?:Single(?:\s+Bed)?|Double|Twin|Triple|Quad|Quint|Suites?|Kamar|Unit|Pax|Kursi|Malam|Nights?|Hari|Days?|Komponen)\b|Villa\s+\d+|Room\b|Full\s+Group\b)/i.test(
      s
    ) ||
    /\(\s*\d+\s*(?:malam|nights?|hari|days?|pax)(?:\s*[\/·×x]\s*\d+\s*(?:hari|days?|malam|nights?|pax))?\s*\)\s*$/i.test(
      s
    ) ||
    /\|\s*(?:Periode|Mulai|Rute\/ETA)/i.test(s)
  );
}

/**
 * Resolves ONLY the clean item/service/package name entered for the booking without prices, rates,
 * or order composition details — used for `Nama Layanan / Grup` on Confirmation Letter & Voucher.
 */
export function resolveCleanServiceItemName(
  booking: {
    service: string;
    reference?: string | null;
    description?: string | null;
    sell?: number | string | null;
    hpp?: number | string | null;
    currency?: string | null;
    clientCurrency?: string | null;
    vendorCurrency?: string | null;
    serviceDetails?: string | null;
  },
  existingDetails?: ServiceDetails | null,
  existingProfile?: BookingSpecProfile | null
): string {
  let details = existingDetails || null;
  if (!details && booking.serviceDetails) {
    try {
      details = JSON.parse(booking.serviceDetails) as ServiceDetails;
    } catch {
      details = null;
    }
  }
  const sp =
    existingProfile ||
    resolveBookingSpecProfile(
      {
        ...booking,
        sell: booking.sell ?? 0,
        hpp: booking.hpp ?? 0,
      },
      details
    );

  const cleanDescFallback = stripServiceCompositionAndPrice(
    sp.cleanOrderDescription || booking.description || ""
  );

  if (booking.service === "Hotel" || (!details?.isLaB2B && Boolean(sp.hotelName))) {
    const isVilla = sp.hotelPropertyType === "Villa";
    const prefix = isVilla ? "Villa" : "Hotel";
    const rawHotel = stripServiceCompositionAndPrice(sp.hotelName || "");
    if (rawHotel) {
      const hasKindWord = /\b(?:hotel|villa)\b/i.test(rawHotel);
      const baseTitle = hasKindWord ? rawHotel : `${prefix} ${rawHotel}`;
      const city = String(sp.hotelCity || "").trim();
      if (city) {
        const escapedCity = city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const hasParenCity = new RegExp(`\\(\\s*${escapedCity}\\s*\\)`, "i").test(baseTitle);
        if (!hasParenCity) {
          return `${baseTitle} (${city})`;
        }
      }
      return baseTitle;
    }
    return cleanDescFallback || (isVilla ? "Villa" : "Hotel");
  }

  if (booking.service === "LA B2B" || isOtherService(booking.service) || details?.isLaB2B) {
    const pkg = stripServiceCompositionAndPrice(details?.packageName || sp.packageName || "");
    const displaySvc = getServiceDisplayLabel(booking.service);
    return pkg || cleanDescFallback || `${displaySvc}${booking.reference ? ` · ${booking.reference}` : ""}`;
  }

  if (booking.service === "Ticket") {
    const airline = stripServiceCompositionAndPrice(details?.airline || sp.airline || "");
    const route = stripServiceCompositionAndPrice(details?.route || sp.route || "");
    if (airline || route) {
      return `${airline ? `[${airline}] ` : ""}${route ? `Tiket Pesawat ${route}` : cleanDescFallback || "Tiket Pesawat"}`.trim();
    }
    return cleanDescFallback || "Tiket Pesawat";
  }

  if (booking.service === "Haramain") {
    const route = stripServiceCompositionAndPrice(details?.route || sp.route || "");
    if (route) return `Kereta Cepat Haramain (${route})`;
    return cleanDescFallback || "Kereta Cepat Haramain";
  }

  if (booking.service === "Vehicle") {
    const vType = stripServiceCompositionAndPrice(details?.vehicleType || sp.vehicleType || "");
    const vRoute = stripServiceCompositionAndPrice(details?.armadaRoute || sp.armadaRoute || "");
    if (vType || vRoute) {
      return [vType, vRoute].filter(Boolean).join(" · ");
    }
    return cleanDescFallback || "Armada / Vehicle";
  }

  if (booking.service === "Visa") {
    const visaProd = stripServiceCompositionAndPrice(details?.visaProduct || sp.visaProduct || "");
    return visaProd || cleanDescFallback || "Visa";
  }

  return cleanDescFallback || `${booking.service}${booking.reference ? ` · ${booking.reference}` : ""}`;
}

/**
 * Builds a PaymentTenor snapshot representing actual paid tranches + prevailing rates
 * (with optional trailing open balance if not yet settled 100%).
 */
export function buildActualPaymentTenorSnapshot<TPayment extends ActualPaymentTenorInput>(
  booking: BookingConversionInput,
  payments: TPayment[]
): PaymentTenor {
  const summary = computeActualCashTenorSummary(booking, payments, "in");
  const milestones: PaymentTenorMilestone[] = summary.entries.map((e) => {
    const isCadm = String(e.paymentNumber || "").toUpperCase().startsWith("CADM-");
    const safeLabel = isCadm
      ? "Penyesuaian Biaya Admin Pembayaran"
      : sanitizeExternalText(e.label, "AGENT") || `Pembayaran Aktual Tahap ${e.termin}`;
    const safePayNum = sanitizeExternalDocumentNumber(
      e.paymentNumber,
      (booking as { reference?: string | null }).reference,
      "PAYMENT",
      "AGENT"
    );
    return {
      termin: e.termin,
      name: `${safeLabel} (${safePayNum})`,
      dueDate: e.transactionDate || String(booking.invoiceDate || new Date().toISOString().slice(0, 10)),
      percentage: e.realizedPercentage,
      amountOriginal: e.realizedOriginAmount,
      manualRate: e.originRate,
      amountBaseIdr: e.baseAmountIdr,
      paymentCurrency: e.paymentCurrency,
      paymentAmount: e.paymentAmount,
      prevailingRate: e.prevailingRate,
    };
  });

  if (summary.remainingOrigin > 0.01) {
    milestones.push({
      termin: milestones.length + 1,
      name:
        milestones.length === 0
          ? "Tagihan Terbuka (Sesuai Pembayaran Aktual & Kurs Berlaku)"
          : "Sisa Tagihan Terbuka (Fleksibel Sesuai Kurs Berlaku)",
      dueDate: String(booking.invoiceDate || new Date().toISOString().slice(0, 10)),
      percentage: summary.remainingPercentage,
      amountOriginal: summary.remainingOrigin,
      manualRate: summary.entries.length > 0 ? summary.weightedEffectiveRate : summary.referenceRate,
      amountBaseIdr: summary.remainingIdrAtReference,
    });
  }

  const effectiveRate =
    summary.entries.length > 0 && summary.originalCurrency !== "IDR"
      ? summary.weightedEffectiveRate
      : summary.referenceRate;

  return {
    tenorType: "ACTUAL",
    tenorCount: Math.max(1, summary.entries.length || milestones.length),
    manualExchangeRate: effectiveRate,
    originalCurrency: summary.originalCurrency,
    totalSellOriginal: summary.totalBillOriginal,
    totalSellIdr:
      summary.totalPaidIdr > 0 && summary.remainingOrigin <= 0.01
        ? Math.round(summary.totalPaidIdr)
        : Math.round(summary.totalPaidIdr + summary.remainingIdrAtReference),
    milestones,
    notes: "Realisasi pembayaran aktual berdasarkan nominal dibayarkan & kurs berlaku (tanpa penetapan % wajib bayar).",
  };
}

export type PaymentAdminRoutingLike = {
  number?: string | null;
  method?: string | null;
  notes?: string | null;
  direction?: string | null;
  currency?: string | null;
  baseAmount?: string | number | null;
  accountId?: number | null;
  partyId?: number | null;
  adminFee?: string | number | null;
  adminFeeCurrency?: string | null;
  adminFeeRate?: string | number | null;
  adminFeeBaseAmount?: string | number | null;
  adminFeeAllocationAccountId?: number | null;
  sourceAccountId?: number | null;
  sourceAccountName?: string | null;
  destinationAccountId?: number | null;
  destinationAccountName?: string | null;
};

export type RoutingAccountLike = {
  id: number;
  code?: string | null;
  name: string;
  type?: string | null;
};

export type RoutingPartyLike = {
  id: number;
  name: string;
  bankName?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
};

export function computePaymentAdminFeeBaseIdr(payment: PaymentAdminRoutingLike | null | undefined): number {
  if (!payment) return 0;
  const storedBase = Number(payment.adminFeeBaseAmount);
  if (Number.isFinite(storedBase) && storedBase !== 0) {
    return Math.round(storedBase * 100) / 100;
  }
  const fee = Number(payment.adminFee || 0);
  if (!Number.isFinite(fee) || fee === 0) return 0;
  const cur = String(payment.adminFeeCurrency || "IDR").toUpperCase();
  const rate = cur === "IDR" ? 1 : (Number(payment.adminFeeRate || 1) || 1);
  return Math.round(fee * rate * 100) / 100;
}

export function computeCompanyExpenseAdminFeeBaseIdr(payment: PaymentAdminRoutingLike | null | undefined): number {
  if (!payment) return 0;
  if (isPaymentAdminFeeChargedToAgent(payment)) return 0;
  return isRemittanceAdminFeePayment(payment)
    ? Math.round(safeNum(payment.baseAmount) * 100) / 100
    : computePaymentAdminFeeBaseIdr(payment);
}

/**
 * Cash/Bank ASSET balance delta for a payment in IDR base currency.
 * Nominal baseAmount affects cash in/out; any transaction-level adminFeeBaseAmount
 * reduces the cash/bank ASSET account (or offsets cleanly when negative on REVERSAL)
 * WITHOUT altering booking Sell/HPP or Invoice/Vendor payment settlement amounts.
 * Agent admin charge ledger adjustments (CADM-...) do not alter physical Bank Cash (already deducted on parent Pay Out).
 */
export function computePaymentCashDeltaIdr(payment: PaymentAdminRoutingLike | null | undefined): number {
  if (!payment) return 0;
  if (isAgentAdminFeeChargePayment(payment)) return 0;
  const base = safeNum(payment.baseAmount);
  const dir = String(payment.direction || "").toLowerCase();
  if (dir === "in") {
    return Math.round(base * 100) / 100;
  }
  return Math.round((-base - computePaymentAdminFeeBaseIdr(payment)) * 100) / 100;
}

export function isAdminFeeExpenseAccountCode(code: string | null | undefined): boolean {
  const normalized = String(code || "").trim();
  return normalized === "5910" || normalized === "5920";
}

export function isRemittancePaymentContext(options?: {
  isRemittance?: boolean;
  method?: string | null;
}): boolean {
  if (!options) return false;
  if (options.isRemittance) return true;
  return /remittance/i.test(String(options.method || "").trim());
}

export function resolveRemittanceAdminAllocationAccount<T extends RoutingAccountLike>(accounts: T[]): T | undefined {
  return (
    accounts.find((a) => String(a.code || "").trim() === "5920") ||
    accounts.find(
      (a) =>
        String(a.type || "").toUpperCase() === "EXPENSE" &&
        /adm.*remit|remit.*adm/i.test(a.name || "")
    )
  );
}

export function resolveDefaultAdminAllocationAccount<T extends RoutingAccountLike>(
  accounts: T[],
  options?: { isRemittance?: boolean; method?: string | null }
): T | undefined {
  if (isRemittancePaymentContext(options)) {
    const remitAcc = resolveRemittanceAdminAllocationAccount(accounts);
    if (remitAcc) return remitAcc;
  }
  return (
    accounts.find((a) => String(a.code || "").trim() === "5910") ||
    accounts.find((a) => String(a.type || "").toUpperCase() === "EXPENSE" && /admin/i.test(a.name || "")) ||
    accounts.find((a) => String(a.code || "").trim() === "5900") ||
    accounts.find((a) => String(a.type || "").toUpperCase() === "EXPENSE")
  );
}

export function sortAdminAllocationAccounts<T extends RoutingAccountLike>(
  accounts: T[],
  options?: { preferRemittance?: boolean }
): T[] {
  const preferRemit = Boolean(options?.preferRemittance);
  const rank = (a: T): number => {
    const code = String(a.code || "").trim();
    if (code === "5920") return preferRemit ? 0 : 1;
    if (code === "5910") return preferRemit ? 1 : 0;
    if (String(a.type || "").toUpperCase() === "EXPENSE") return 2;
    return 3;
  };
  return [...accounts].sort((a, b) => {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return String(a.code || "").localeCompare(String(b.code || ""));
  });
}

function formatAccountWithCode(acc: RoutingAccountLike | undefined): string {
  if (!acc) return "";
  return acc.code ? `${acc.name} (${acc.code})` : acc.name;
}

function formatPartyBankFallback(party: RoutingPartyLike | undefined): string {
  if (!party) return "";
  if (party.bankName) {
    return party.bankAccountNumber
      ? `${party.bankName} · ${party.bankAccountNumber}`
      : `${party.name} (${party.bankName})`;
  }
  return party.name;
}

function normalizeRoutingMaps(
  arg1: Map<number, RoutingAccountLike> | RoutingPartyLike[],
  arg2: Map<number, RoutingPartyLike> | RoutingAccountLike[]
): { accountById: Map<number, RoutingAccountLike>; partyById: Map<number, RoutingPartyLike> } {
  if (arg1 instanceof Map && arg2 instanceof Map) {
    return { accountById: arg1, partyById: arg2 };
  }
  const parties = Array.isArray(arg1) ? arg1 : [];
  const accounts = Array.isArray(arg2) ? arg2 : [];
  return {
    accountById: new Map(accounts.map((a) => [a.id, a])),
    partyById: new Map(parties.map((p) => [p.id, p])),
  };
}

export function resolvePaymentSourceLabel(
  payment: PaymentAdminRoutingLike,
  accountById: Map<number, RoutingAccountLike>,
  partyById: Map<number, RoutingPartyLike>
): string;
export function resolvePaymentSourceLabel(
  payment: PaymentAdminRoutingLike,
  parties: RoutingPartyLike[],
  accounts: RoutingAccountLike[]
): string;
export function resolvePaymentSourceLabel(
  payment: PaymentAdminRoutingLike,
  accountsOrParties: Map<number, RoutingAccountLike> | RoutingPartyLike[],
  partiesOrAccounts: Map<number, RoutingPartyLike> | RoutingAccountLike[]
): string {
  const { accountById, partyById } = normalizeRoutingMaps(accountsOrParties, partiesOrAccounts);
  const manual = String(payment.sourceAccountName || "").trim();
  if (manual) return manual;
  if (payment.sourceAccountId != null) {
    const srcAcc = accountById.get(Number(payment.sourceAccountId));
    if (srcAcc) return formatAccountWithCode(srcAcc);
  }
  const isPayIn = String(payment.direction || "").toLowerCase() === "in";
  if (!isPayIn && payment.accountId != null) {
    const mainAcc = accountById.get(Number(payment.accountId));
    if (mainAcc) return formatAccountWithCode(mainAcc);
  }
  if (isPayIn && payment.partyId != null) {
    const partyLabel = formatPartyBankFallback(partyById.get(Number(payment.partyId)));
    if (partyLabel) return partyLabel;
  }
  return "—";
}

export function resolvePaymentDestinationLabel(
  payment: PaymentAdminRoutingLike,
  accountById: Map<number, RoutingAccountLike>,
  partyById: Map<number, RoutingPartyLike>,
  remittanceName?: string | null
): string;
export function resolvePaymentDestinationLabel(
  payment: PaymentAdminRoutingLike,
  parties: RoutingPartyLike[],
  accounts: RoutingAccountLike[],
  remittanceName?: string | null
): string;
export function resolvePaymentDestinationLabel(
  payment: PaymentAdminRoutingLike,
  accountsOrParties: Map<number, RoutingAccountLike> | RoutingPartyLike[],
  partiesOrAccounts: Map<number, RoutingPartyLike> | RoutingAccountLike[],
  remittanceName?: string | null
): string {
  const { accountById, partyById } = normalizeRoutingMaps(accountsOrParties, partiesOrAccounts);
  const manual = String(payment.destinationAccountName || "").trim();
  if (manual) return manual;
  if (payment.destinationAccountId != null) {
    const dstAcc = accountById.get(Number(payment.destinationAccountId));
    if (dstAcc) return formatAccountWithCode(dstAcc);
  }
  const isPayIn = String(payment.direction || "").toLowerCase() === "in";
  if (isPayIn && payment.accountId != null) {
    const mainAcc = accountById.get(Number(payment.accountId));
    if (mainAcc) return formatAccountWithCode(mainAcc);
  }
  if (!isPayIn && remittanceName) {
    return `Remittance: ${remittanceName}`;
  }
  if (!isPayIn && payment.partyId != null) {
    const partyLabel = formatPartyBankFallback(partyById.get(Number(payment.partyId)));
    if (partyLabel) return partyLabel;
  }
  return "—";
}

