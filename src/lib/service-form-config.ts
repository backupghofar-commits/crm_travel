import { getProductCapabilities, normalizeProductCategory, type ProductCategory } from "@/lib/product-components";
import { addDays, computeDurationDays } from "@/lib/calc";
import type { VisaPackageRecord } from "@/lib/visa-doc-export";

export type ModernInvoiceCategoryKey = "HOTEL" | "LA" | "TICKET" | "TRANSPORT" | "HANDLING";

export type BoardBasisOption = "RO" | "BB" | "HB" | "FB" | "AI";

export const BOARD_BASIS_OPTIONS: Array<{ value: BoardBasisOption; label: string }> = [
  { value: "RO", label: "RO — Room Only" },
  { value: "BB", label: "BB — Bed & Breakfast" },
  { value: "HB", label: "HB — Half Board" },
  { value: "FB", label: "FB — Full Board" },
  { value: "AI", label: "AI — All Inclusive" },
];

/**
 * Structured Paket Info & operational metadata shared across
 * New Booking form, Create Invoice form, and downstream document previews.
 */
export interface InvoicePackageInfoMeta {
  packageName?: string;
  tourCode?: string;
  pnrCode?: string;
  airlineOrVehicle?: string;
  seatClass?: string;
  tripType?: string;
  boardBasis?: string;
  hotelCity?: string;
  route?: string;
  hotelMakkah?: string;
  hotelMadinah?: string;
  hotelSummary?: string;
  flightDepart?: string;
  flightReturn?: string;
  departureAirport?: string;
  visaProvider?: string;
  visaProduct?: string;
  tourLeaderName?: string;
  muthawwifName?: string;
  paxAdult?: string;
  paxChild?: string;
  paxInfant?: string;
  driverRef?: string;
  pickupLocation?: string;
  dropoffLocation?: string;
}

export interface ServiceFormMeta {
  category: ProductCategory;
  invoiceCategory: ModernInvoiceCategoryKey;
  displayBadge: string;
  scheduleSectionTitle: string;
  paketSectionTitle: string;
  startDateLabel: string;
  startDateHint: string;
  startTimeLabel: string;
  startTimeHint: string;
  endDateLabel: string;
  endDateHintPrefix: string;
  endTimeLabel: string;
  endTimeHint: string;
  showEtaEtdFields: boolean;
  startEtaLabel: string;
  startEtaPlaceholder: string;
  startEtaHint: string;
  endEtdLabel: string;
  endEtdPlaceholder: string;
  endEtdHint: string;
  descriptionLabel: string;
  descriptionPlaceholder: string;
  refLabel: string;
  refPlaceholder: string;
  refHint: string;
  // Invoice table columns & labels
  itemDescLabel: string;
  itemDescPlaceholder: string;
  qtyLabel: string;
  unitDefault: string;
  unitPlaceholder: string;
  colStartLabel: string;
  colEndLabel: string;
  colDurLabel: string;
  priceLabel: string;
  discLabel: string;
  addRowLabel: string;
  supportsVisaPaketSync: boolean;
  workflowDocs: string[];
  workflowSummary: string;
}

export function getServiceFormMeta(service?: string | null): ServiceFormMeta {
  const caps = getProductCapabilities(service);
  const cat = caps.category;

  switch (cat) {
    case "hotel":
      return {
        category: cat,
        invoiceCategory: "HOTEL",
        displayBadge: "Hotel & Akomodasi",
        scheduleSectionTitle: "JADWAL MENGINAP · CHECK-IN & CHECK-OUT",
        paketSectionTitle: "PAKET INFO AKOMODASI & BOARD BASIS",
        startDateLabel: "Tanggal Check-In",
        startDateHint: "Tanggal masuk tamu/jamaah",
        startTimeLabel: "Jam Check-In",
        startTimeHint: "Standar 14:00 / 15:00",
        endDateLabel: "Tanggal Check-Out",
        endDateHintPrefix: "Total malam otomatis",
        endTimeLabel: "Jam Check-Out",
        endTimeHint: "Standar 12:00",
        showEtaEtdFields: false,
        startEtaLabel: "",
        startEtaPlaceholder: "",
        startEtaHint: "",
        endEtdLabel: "",
        endEtdPlaceholder: "",
        endEtdHint: "",
        descriptionLabel: "Deskripsi Reservasi Hotel / Villa",
        descriptionPlaceholder: "cth: Reservasi Grup Umroh Okt — Pullman Zamzam Makkah",
        refLabel: "HCN / No. Konfirmasi Hotel",
        refPlaceholder: "cth: HCN-882910-MAK",
        refHint: "Hotel Confirmation Number (tampil di Invoice, CL & Voucher)",
        itemDescLabel: "Hotel & Tipe Kamar",
        itemDescPlaceholder: "cth: Pullman Zamzam Makkah — Quad (BB)",
        qtyLabel: "Kamar",
        unitDefault: "room",
        unitPlaceholder: "room",
        colStartLabel: "Check-In",
        colEndLabel: "Check-Out",
        colDurLabel: "Mlm",
        priceLabel: "Harga/Mlm",
        discLabel: "Disc %",
        addRowLabel: "Kamar Hotel",
        supportsVisaPaketSync: false,
        workflowDocs: ["Modern A4 Invoice", "CL Hotel", "Voucher Tanpa Harga"],
        workflowSummary: "Form disesuaikan untuk akomodasi (Check-In/Out, Board Basis, HCN). Kolom rute/ETA-ETD disembunyikan.",
      };

    case "ticket":
      return {
        category: cat,
        invoiceCategory: "TICKET",
        displayBadge: "Tiket Pesawat",
        scheduleSectionTitle: "JADWAL PENERBANGAN · KEBERANGKATAN & KEPULANGAN",
        paketSectionTitle: "PAKET INFO PENERBANGAN & PNR",
        startDateLabel: "Tanggal Berangkat",
        startDateHint: "Flight departure date",
        startTimeLabel: "Jam Berangkat (ETD)",
        startTimeHint: "Waktu lokal bandara asal",
        endDateLabel: "Tanggal Kembali",
        endDateHintPrefix: "Rentang perjalanan",
        endTimeLabel: "Jam Tiba (ETA)",
        endTimeHint: "Waktu tiba di tujuan",
        showEtaEtdFields: true,
        startEtaLabel: "Bandara Asal (DEP)",
        startEtaPlaceholder: "cth: CGK Terminal 3 (ETD 11:30)",
        startEtaHint: "Bandara / kode IATA keberangkatan",
        endEtdLabel: "Bandara Tujuan (ARR)",
        endEtdPlaceholder: "cth: JED Terminal Haji / Umroh (ETA 17:45)",
        endEtdHint: "Bandara / kode IATA tujuan",
        descriptionLabel: "Deskripsi Tiket Penerbangan",
        descriptionPlaceholder: "cth: Grup Tiket Saudia SV 817 CGK–JED PP (40 Pax)",
        refLabel: "Kode PNR / Booking Code",
        refPlaceholder: "cth: PNR-X7K9M2",
        refHint: "Kode PNR maskapai (tampil di Invoice, CL & Voucher)",
        itemDescLabel: "Rute & Kelas Layanan",
        itemDescPlaceholder: "cth: Saudia CGK–JED PP · Economy",
        qtyLabel: "Pax",
        unitDefault: "tiket",
        unitPlaceholder: "tiket",
        colStartLabel: "Berangkat",
        colEndLabel: "Kembali",
        colDurLabel: "Trip",
        priceLabel: "Harga/Pax",
        discLabel: "Disc %",
        addRowLabel: "Tiket / PNR",
        supportsVisaPaketSync: false,
        workflowDocs: ["Modern A4 Invoice", "CL Tiket", "Voucher Penerbangan"],
        workflowSummary: "Form disesuaikan untuk tiket pesawat (Maskapai, Bandara DEP/ARR, PNR, Kelas Kabin).",
      };

    case "haramain":
      return {
        category: cat,
        invoiceCategory: "TICKET",
        displayBadge: "Kereta Cepat HHR",
        scheduleSectionTitle: "JADWAL KERETA CEPAT HARAMAIN (HHR)",
        paketSectionTitle: "PAKET INFO STASIUN & TIKET HHR",
        startDateLabel: "Tanggal Perjalanan",
        startDateHint: "Tanggal keberangkatan kereta",
        startTimeLabel: "Jam Berangkat Kereta",
        startTimeHint: "Waktu keberangkatan stasiun asal",
        endDateLabel: "Tanggal Tiba / PP",
        endDateHintPrefix: "Durasi trip",
        endTimeLabel: "Jam Tiba Kereta",
        endTimeHint: "Estimasi tiba stasiun tujuan",
        showEtaEtdFields: true,
        startEtaLabel: "Stasiun Asal",
        startEtaPlaceholder: "cth: Makkah Station (Al-Rusaifah)",
        startEtaHint: "Makkah / Madinah / Jeddah / KAIA",
        endEtdLabel: "Stasiun Tujuan",
        endEtdPlaceholder: "cth: Madinah Station",
        endEtdHint: "Stasiun tujuan akhir",
        descriptionLabel: "Deskripsi Tiket Haramain (HHR)",
        descriptionPlaceholder: "cth: HHR Makkah → Madinah · Economy (40 Kursi)",
        refLabel: "Kode PNR / Ticket ID HHR",
        refPlaceholder: "cth: HHR-44901288",
        refHint: "Nomor reservasi resmi Haramain High Speed Rail",
        itemDescLabel: "Rute Kereta & Kelas",
        itemDescPlaceholder: "cth: HHR Makkah–Madinah · Business",
        qtyLabel: "Pax",
        unitDefault: "tiket",
        unitPlaceholder: "tiket",
        colStartLabel: "Berangkat",
        colEndLabel: "Tiba / PP",
        colDurLabel: "Trip",
        priceLabel: "Harga/Pax",
        discLabel: "Disc %",
        addRowLabel: "Tiket HHR",
        supportsVisaPaketSync: false,
        workflowDocs: ["Modern A4 Invoice", "CL HHR", "Voucher Kereta"],
        workflowSummary: "Form disesuaikan untuk Kereta Cepat Haramain (Stasiun asal/tujuan, PNR HHR, kelas kursi).",
      };

    case "vehicle":
      return {
        category: cat,
        invoiceCategory: "TRANSPORT",
        displayBadge: "Armada & Transport",
        scheduleSectionTitle: "JADWAL SEWA ARMADA · PICKUP & DROPOFF",
        paketSectionTitle: "PAKET INFO ARMADA & OPERASIONAL",
        startDateLabel: "Tanggal Mulai Sewa",
        startDateHint: "Tanggal penjemputan awal",
        startTimeLabel: "Jam Pickup",
        startTimeHint: "Jam standby armada",
        endDateLabel: "Tanggal Selesai Sewa",
        endDateHintPrefix: "Durasi sewa",
        endTimeLabel: "Jam Dropoff",
        endTimeHint: "Estimasi selesai layanan",
        showEtaEtdFields: true,
        startEtaLabel: "Lokasi Jemput (Pickup)",
        startEtaPlaceholder: "cth: Bandara JED Terminal 1",
        startEtaHint: "Titik awal penjemputan rombongan",
        endEtdLabel: "Lokasi Tujuan (Dropoff)",
        endEtdPlaceholder: "cth: Hotel Makkah / Madinah",
        endEtdHint: "Titik pengantaran akhir",
        descriptionLabel: "Deskripsi Layanan Armada / Transport",
        descriptionPlaceholder: "cth: Bus Mercedes Travego 49 Seat — JED–MAK–MED–JED",
        refLabel: "Ref Armada / SPK / Order ID",
        refPlaceholder: "cth: SPK-BUS-2026-08",
        refHint: "Nomor surat perintah jalan / vendor transport",
        itemDescLabel: "Jenis Armada & Rute",
        itemDescPlaceholder: "cth: Bus VIP 49 Seat · JED–MAK–MED",
        qtyLabel: "Unit",
        unitDefault: "unit",
        unitPlaceholder: "unit",
        colStartLabel: "Mulai",
        colEndLabel: "Selesai",
        colDurLabel: "Hari",
        priceLabel: "Harga/Unit",
        discLabel: "Disc %",
        addRowLabel: "Armada / Rute",
        supportsVisaPaketSync: false,
        workflowDocs: ["Modern A4 Invoice", "CL Armada", "Voucher Transport"],
        workflowSummary: "Form disesuaikan untuk transportasi (Lokasi Pickup/Dropoff, jenis armada, SPK/Driver).",
      };

    case "visa":
      return {
        category: cat,
        invoiceCategory: "HANDLING",
        displayBadge: "Visa Umroh / Dokumen",
        scheduleSectionTitle: "JADWAL PENGAJUAN & TARGET PROSES VISA",
        paketSectionTitle: "PAKET INFO PENGAJUAN VISA UMROH",
        startDateLabel: "Tanggal Pengajuan",
        startDateHint: "Mulai submit dokumen ke provider",
        startTimeLabel: "Jam Submit",
        startTimeHint: "Estimasi jam input sistem",
        endDateLabel: "Target Selesai / Issued",
        endDateHintPrefix: "Estimasi proses",
        endTimeLabel: "Target Jam Rilis",
        endTimeHint: "Opsional",
        showEtaEtdFields: false,
        startEtaLabel: "",
        startEtaPlaceholder: "",
        startEtaHint: "",
        endEtdLabel: "",
        endEtdPlaceholder: "",
        endEtdHint: "",
        descriptionLabel: "Deskripsi Layanan / Grup Visa",
        descriptionPlaceholder: "cth: Pengurusan Visa Umroh Muassasah Grup Oktober (40 Pax)",
        refLabel: "Ref Pengajuan / No. Grup Visa",
        refPlaceholder: "cth: VISA-MUAS-2026-10",
        refHint: "Nomor grup Muasasah / referensi berkas pengajuan",
        itemDescLabel: "Jenis Layanan Visa",
        itemDescPlaceholder: "cth: Visa Umroh Muassasah + Asuransi",
        qtyLabel: "Pax",
        unitDefault: "pax",
        unitPlaceholder: "pax",
        colStartLabel: "Pengajuan",
        colEndLabel: "Target",
        colDurLabel: "Hari",
        priceLabel: "Harga/Pax",
        discLabel: "Disc %",
        addRowLabel: "Item Visa / Handling",
        supportsVisaPaketSync: true,
        workflowDocs: ["Modern A4 Invoice", "CL Visa", "Paket Info Visa", "Voucher"],
        workflowSummary: "Form menampilkan Paket Info Pengajuan Visa & opsi Auto-sync ke Modul Visa Paket Info. Kolom rute disembunyikan.",
      };

    case "la":
      return {
        category: cat,
        invoiceCategory: "LA",
        displayBadge: "Land Arrangement / Paket",
        scheduleSectionTitle: "PERIODE PROGRAM & JADWAL GRUP LA",
        paketSectionTitle: "PAKET INFO GRUP, HOTEL & PENERBANGAN",
        startDateLabel: "Tanggal Mulai Program",
        startDateHint: "Kedatangan / hari ke-1 program",
        startTimeLabel: "Jam Kedatangan (ETA)",
        startTimeHint: "Estimasi landing / mulai handling",
        endDateLabel: "Tanggal Selesai Program",
        endDateHintPrefix: "Durasi program",
        endTimeLabel: "Jam Kepulangan (ETD)",
        endTimeHint: "Estimasi departure / check-out akhir",
        showEtaEtdFields: true,
        startEtaLabel: "Start / ETA Kedatangan",
        startEtaPlaceholder: "cth: Bandara JED (SV 817 · ETA 14:30)",
        startEtaHint: "Bandara / jadwal kedatangan grup",
        endEtdLabel: "End / ETD Kepulangan",
        endEtdPlaceholder: "cth: Bandara MED (SV 820 · ETD 21:00)",
        endEtdHint: "Bandara / jadwal kepulangan grup",
        descriptionLabel: "Deskripsi Paket / Program Group",
        descriptionPlaceholder: "cth: Paket LA B2B Umroh Reguler 9 Hari — Grup Syawal",
        refLabel: "Kode Tour / Group Ref / HCN",
        refPlaceholder: "cth: GRP-UMR-2026-09",
        refHint: "Kode grup operasional / tour code untuk dokumen & manifest",
        itemDescLabel: "Deskripsi Layanan & Rute",
        itemDescPlaceholder: "cth: LA Umroh 9H (MAK 4M + MED 4M + Bus + Handling)",
        qtyLabel: "Pax",
        unitDefault: "pax",
        unitPlaceholder: "pax",
        colStartLabel: "Tgl Mulai",
        colEndLabel: "Tgl Selesai",
        colDurLabel: "Hari",
        priceLabel: "Harga/Pax",
        discLabel: "Disc %",
        addRowLabel: "Item Paket LA",
        supportsVisaPaketSync: true,
        workflowDocs: ["Modern A4 Invoice", "CL Paket", "Voucher", "Paket Info Visa"],
        workflowSummary: "Form terintegrasi penuh untuk paket group (Hotel, Armada, Visa, TL, Komposisi Pax & sinkronisasi Visa).",
      };

    default:
      return {
        category: cat,
        invoiceCategory: "HANDLING",
        displayBadge: "Layanan / Handling",
        scheduleSectionTitle: "PERIODE LAYANAN & JADWAL",
        paketSectionTitle: "PAKET INFO & DETAIL LAYANAN",
        startDateLabel: "Tanggal Mulai",
        startDateHint: "Awal periode layanan",
        startTimeLabel: "Jam Mulai",
        startTimeHint: "Opsional",
        endDateLabel: "Tanggal Selesai",
        endDateHintPrefix: "Durasi layanan",
        endTimeLabel: "Jam Selesai",
        endTimeHint: "Opsional",
        showEtaEtdFields: true,
        startEtaLabel: "Lokasi / Titik Mulai",
        startEtaPlaceholder: "cth: Bandara / Hotel",
        startEtaHint: "Lokasi mulai layanan",
        endEtdLabel: "Lokasi / Titik Selesai",
        endEtdPlaceholder: "cth: Lokasi akhir",
        endEtdHint: "Lokasi akhir layanan",
        descriptionLabel: "Deskripsi Layanan",
        descriptionPlaceholder: "Jelaskan layanan atau paket yang dipesan",
        refLabel: "Nomor Referensi / HCN",
        refPlaceholder: "Opsional — isi nomor konfirmasi",
        refHint: "Kode referensi layanan",
        itemDescLabel: "Jenis Layanan",
        itemDescPlaceholder: "Deskripsi item / layanan",
        qtyLabel: "Qty",
        unitDefault: "pax",
        unitPlaceholder: "pax",
        colStartLabel: "Mulai",
        colEndLabel: "Selesai",
        colDurLabel: "Hari",
        priceLabel: "Harga Satuan",
        discLabel: "Disc %",
        addRowLabel: "Item Layanan",
        supportsVisaPaketSync: false,
        workflowDocs: ["Modern A4 Invoice", "CL", "Voucher"],
        workflowSummary: "Form umum layanan dengan penyesuaian baris fleksibel.",
      };
  }
}

export function buildPackageInfoSummaryText(
  service: string | null | undefined,
  meta: InvoicePackageInfoMeta
): string {
  const cat = normalizeProductCategory(service);
  const parts: string[] = [];

  const paxA = Number(meta.paxAdult) || 0;
  const paxC = Number(meta.paxChild) || 0;
  const paxI = Number(meta.paxInfant) || 0;
  const totalPax = paxA + paxC + paxI;
  const paxText =
    totalPax > 0
      ? `${totalPax} Pax (D:${paxA}${paxC ? `/A:${paxC}` : ""}${paxI ? `/B:${paxI}` : ""})`
      : "";

  if (cat === "hotel") {
    if (meta.hotelSummary) parts.push(`Hotel: ${meta.hotelSummary}`);
    if (meta.hotelCity) parts.push(`Kota: ${meta.hotelCity}`);
    if (meta.boardBasis) parts.push(`Board Basis: ${meta.boardBasis}`);
  } else if (cat === "ticket" || cat === "haramain") {
    if (meta.airlineOrVehicle) parts.push(`${cat === "ticket" ? "Maskapai" : "Layanan"}: ${meta.airlineOrVehicle}`);
    if (meta.route) parts.push(`Rute: ${meta.route}`);
    if (meta.tripType) parts.push(`Trip: ${meta.tripType}`);
    if (meta.seatClass) parts.push(`Kelas: ${meta.seatClass}`);
    if (meta.pnrCode) parts.push(`PNR: ${meta.pnrCode}`);
  } else if (cat === "vehicle") {
    if (meta.airlineOrVehicle) parts.push(`Armada: ${meta.airlineOrVehicle}`);
    if (meta.route) parts.push(`Rute: ${meta.route}`);
    if (meta.pickupLocation || meta.dropoffLocation) {
      parts.push(`Transfer: ${meta.pickupLocation || "—"} → ${meta.dropoffLocation || "—"}`);
    }
    if (meta.driverRef) parts.push(`Driver/SPK: ${meta.driverRef}`);
  } else if (cat === "visa") {
    if (meta.packageName) parts.push(`Paket: ${meta.packageName}`);
    if (meta.visaProduct) parts.push(`Jenis Visa: ${meta.visaProduct}`);
    if (meta.visaProvider) parts.push(`Provider/Muasasah: ${meta.visaProvider}`);
    if (paxText) parts.push(`Jumlah: ${paxText}`);
    if (meta.departureAirport) parts.push(`Bandara Asal: ${meta.departureAirport}`);
    if (meta.hotelMakkah) parts.push(`Hotel Makkah: ${meta.hotelMakkah}`);
    if (meta.hotelMadinah) parts.push(`Hotel Madinah: ${meta.hotelMadinah}`);
    if (meta.flightDepart) parts.push(`Berangkat: ${meta.flightDepart}`);
    if (meta.flightReturn) parts.push(`Pulang: ${meta.flightReturn}`);
  } else if (cat === "la") {
    if (meta.packageName) parts.push(`Paket: ${meta.packageName}`);
    if (meta.tourCode) parts.push(`Kode Tour: ${meta.tourCode}`);
    if (paxText) parts.push(`Komposisi: ${paxText}`);
    if (meta.tourLeaderName) parts.push(`TL: ${meta.tourLeaderName}`);
    if (meta.muthawwifName) parts.push(`Muthowif: ${meta.muthawwifName}`);
    if (meta.hotelMakkah) parts.push(`Hotel Makkah: ${meta.hotelMakkah}`);
    if (meta.hotelMadinah) parts.push(`Hotel Madinah: ${meta.hotelMadinah}`);
    if (meta.flightDepart) parts.push(`Flight Dep: ${meta.flightDepart}`);
    if (meta.flightReturn) parts.push(`Flight Ret: ${meta.flightReturn}`);
  } else {
    if (meta.packageName) parts.push(`Paket: ${meta.packageName}`);
    if (meta.route) parts.push(`Rute: ${meta.route}`);
    if (paxText) parts.push(`Jumlah: ${paxText}`);
  }

  return parts.join(" · ");
}

const BOOKING_PAKET_INFO_KEY = "tamima_booking_paket_info_v1";
const VISA_PACKAGES_STORAGE_KEY = "tamima_visa_packages_v1";

export function saveBookingPaketInfoCache(
  bookingKey: string | number,
  meta: InvoicePackageInfoMeta
): void {
  if (typeof window === "undefined") return;
  const key = String(bookingKey || "").trim();
  if (!key) return;
  try {
    const raw = window.localStorage.getItem(BOOKING_PAKET_INFO_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, InvoicePackageInfoMeta>) : {};
    map[key] = meta;
    window.localStorage.setItem(BOOKING_PAKET_INFO_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadBookingPaketInfoCache(
  bookingRef?: string | null,
  bookingId?: number | string | null
): InvoicePackageInfoMeta | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BOOKING_PAKET_INFO_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, InvoicePackageInfoMeta>;
    if (bookingRef && map[bookingRef]) return map[bookingRef];
    if (bookingId !== undefined && bookingId !== null && map[String(bookingId)]) {
      return map[String(bookingId)];
    }
    return null;
  } catch {
    return null;
  }
}

export function extractPackageInfoFromBooking(
  booking: {
    id?: number;
    reference?: string;
    service?: string;
    description?: string;
    serviceDetails?: string | null;
  } | null | undefined
): InvoicePackageInfoMeta {
  if (!booking) return {};
  let parsed: Record<string, unknown> = {};
  if (booking.serviceDetails) {
    try {
      parsed = JSON.parse(booking.serviceDetails) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }
  const cached = loadBookingPaketInfoCache(booking.reference, booking.id) || {};
  const q = (parsed.quantities as Record<string, unknown> | undefined) || {};
  const paxFromQ = Number(q.pax) || 0;

  return {
    packageName: cached.packageName || (typeof parsed.packageName === "string" ? parsed.packageName : "") || booking.description || "",
    tourCode: cached.tourCode || (typeof parsed.hcnResvNumber === "string" ? parsed.hcnResvNumber : ""),
    pnrCode: cached.pnrCode || (typeof parsed.hcnResvNumber === "string" ? parsed.hcnResvNumber : ""),
    airlineOrVehicle:
      cached.airlineOrVehicle ||
      (typeof parsed.airline === "string" ? parsed.airline : "") ||
      (typeof parsed.vehicleType === "string" ? parsed.vehicleType : ""),
    seatClass: cached.seatClass || (typeof parsed.seatClass === "string" ? parsed.seatClass : ""),
    tripType: cached.tripType || (typeof parsed.tripType === "string" ? parsed.tripType : ""),
    boardBasis: cached.boardBasis || (typeof parsed.boardBasis === "string" ? parsed.boardBasis : "BB"),
    hotelCity: cached.hotelCity || (typeof parsed.hotelCity === "string" ? parsed.hotelCity : ""),
    route:
      cached.route ||
      (typeof parsed.route === "string" ? parsed.route : "") ||
      (typeof parsed.armadaRoute === "string" ? parsed.armadaRoute : ""),
    hotelSummary:
      cached.hotelSummary ||
      [
        typeof parsed.hotelName === "string" ? parsed.hotelName : "",
        typeof parsed.multiRoomType === "string" ? parsed.multiRoomType : "",
      ]
        .filter(Boolean)
        .join(" · "),
    hotelMakkah: cached.hotelMakkah || "",
    hotelMadinah: cached.hotelMadinah || "",
    flightDepart: cached.flightDepart || (typeof parsed.startEta === "string" ? parsed.startEta : ""),
    flightReturn: cached.flightReturn || (typeof parsed.endEtd === "string" ? parsed.endEtd : ""),
    departureAirport: cached.departureAirport || "",
    visaProvider: cached.visaProvider || "",
    visaProduct: cached.visaProduct || (typeof parsed.visaProduct === "string" ? parsed.visaProduct : ""),
    tourLeaderName:
      cached.tourLeaderName || (typeof parsed.contactPersonName === "string" ? parsed.contactPersonName : ""),
    muthawwifName: cached.muthawwifName || "",
    paxAdult: cached.paxAdult || (paxFromQ > 0 ? String(paxFromQ) : ""),
    paxChild: cached.paxChild || "0",
    paxInfant: cached.paxInfant || "0",
    driverRef: cached.driverRef || "",
    pickupLocation: cached.pickupLocation || (typeof parsed.startEta === "string" ? parsed.startEta : ""),
    dropoffLocation: cached.dropoffLocation || (typeof parsed.endEtd === "string" ? parsed.endEtd : ""),
  };
}

/**
 * Syncs a Visa or LA B2B booking's Paket Info directly into the
 * Visa Paket Info & Itinerary module localStorage store (`tamima_visa_packages_v1`).
 */
export function upsertVisaPackageFromBooking(params: {
  bookingRef: string;
  service: string;
  packageName: string;
  startDate: string;
  endDate: string;
  paxAdult: number;
  paxChild?: number;
  paxInfant?: number;
  visaProvider?: string;
  tourLeaderName?: string;
  tourLeaderPhone?: string;
  muthawwifName?: string;
  hotelMakkah?: string;
  hotelMadinah?: string;
  flightDepart?: string;
  flightReturn?: string;
  departureAirport?: string;
  notes?: string;
}): { ok: boolean; recordId: string; isNew: boolean } {
  if (typeof window === "undefined") {
    return { ok: false, recordId: "", isNew: false };
  }
  try {
    const raw = window.localStorage.getItem(VISA_PACKAGES_STORAGE_KEY);
    const list: VisaPackageRecord[] = raw ? (JSON.parse(raw) as VisaPackageRecord[]) : [];
    const safeStart = params.startDate || new Date().toISOString().slice(0, 10);
    const safeEnd = params.endDate && params.endDate >= safeStart ? params.endDate : addDays(safeStart, 8);
    const days = computeDurationDays(safeStart, safeEnd, 9);
    const adultPax = Math.max(1, Math.round(params.paxAdult || 1));
    const childPax = Math.max(0, Math.round(params.paxChild || 0));
    const infantPax = Math.max(0, Math.round(params.paxInfant || 0));
    const totalPax = adultPax + childPax + infantPax;
    const midDate = addDays(safeStart, Math.max(1, Math.floor(days / 2)));

    const recId = `bk-sync-${params.bookingRef.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
    const existingIdx = list.findIndex(
      (r) =>
        r.id === recId ||
        (r.data?.general?.docRefNumber && r.data.general.docRefNumber === params.bookingRef)
    );

    const record: VisaPackageRecord = {
      id: recId,
      updatedAt: new Date().toISOString(),
      status: "DRAFT",
      data: {
        general: {
          agencyOrPackageName: params.packageName || `Paket ${params.service} (${params.bookingRef})`,
          programDuration: `${days} Hari`,
          startDate: safeStart,
          endDate: safeEnd,
          adultPax,
          childPax,
          infantPax,
          totalPax,
          tourLeaderName: params.tourLeaderName || "",
          tourLeaderPhone: params.tourLeaderPhone || "",
          muthawwifName: params.muthawwifName || "",
          notes: params.notes || `Disinkronkan otomatis dari Booking ${params.bookingRef} (${params.service}).`,
          ppiuName: "PT. TAMIMA JAYA WISATA",
          ppiuLicenseNo: "SK Kemenag No. 129/2021",
          docRefNumber: params.bookingRef,
          submissionDate: new Date().toISOString().slice(0, 10),
          visaProvider: params.visaProvider || "",
          destinationCountry: "Arab Saudi",
        },
        flights: [
          ...(params.flightDepart
            ? [
                {
                  id: `fl-dep-${recId}`,
                  type: "departure" as const,
                  title: "Penerbangan Keberangkatan",
                  carrier: params.flightDepart,
                  flightNumber: "",
                  route: params.departureAirport ? `${params.departureAirport} → JED` : "CGK → JED",
                  from: params.departureAirport || "CGK",
                  to: "JED",
                  date: safeStart,
                  etd: "",
                  eta: "",
                },
              ]
            : []),
          ...(params.flightReturn
            ? [
                {
                  id: `fl-ret-${recId}`,
                  type: "return" as const,
                  title: "Penerbangan Kepulangan",
                  carrier: params.flightReturn,
                  flightNumber: "",
                  route: params.departureAirport ? `MED → ${params.departureAirport}` : "MED → CGK",
                  from: "MED",
                  to: params.departureAirport || "CGK",
                  date: safeEnd,
                  etd: "",
                  eta: "",
                },
              ]
            : []),
        ],
        hotels: [
          ...(params.hotelMakkah
            ? [
                {
                  id: `ht-mak-${recId}`,
                  city: "Makkah",
                  hotelName: params.hotelMakkah,
                  checkIn: safeStart,
                  checkOut: midDate,
                  durationNights: Math.max(1, computeDurationDays(safeStart, midDate, 4)),
                },
              ]
            : []),
          ...(params.hotelMadinah
            ? [
                {
                  id: `ht-med-${recId}`,
                  city: "Madinah",
                  hotelName: params.hotelMadinah,
                  checkIn: midDate,
                  checkOut: safeEnd,
                  durationNights: Math.max(1, computeDurationDays(midDate, safeEnd, 4)),
                },
              ]
            : []),
        ],
        transports: [],
        worships: [],
      },
      itinerary: [],
    };

    const nextList = [...list];
    let isNew = true;
    if (existingIdx >= 0) {
      // Preserve any existing itinerary user already composed
      record.itinerary = list[existingIdx].itinerary || [];
      record.status = list[existingIdx].status || "DRAFT";
      nextList[existingIdx] = record;
      isNew = false;
    } else {
      nextList.unshift(record);
    }
    window.localStorage.setItem(VISA_PACKAGES_STORAGE_KEY, JSON.stringify(nextList));
    return { ok: true, recordId: recId, isNew };
  } catch {
    return { ok: false, recordId: "", isNew: false };
  }
}
