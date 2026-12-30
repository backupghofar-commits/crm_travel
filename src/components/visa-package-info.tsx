"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Plane,
  Hotel,
  BusFront,
  Users,
  Copy,
  Check,
  Share2,
  Printer,
  Download,
  Sparkles,
  MessageSquareText,
  Plus,
  Trash2,
  RotateCcw,
  FileText,
  Compass,
  Landmark,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Edit3,
  FileDown,
  X,
  FolderOpen,
  Wand2,
  CheckCircle2,
  Stamp,
  ListChecks,
} from "lucide-react";
import { TableExportButton } from "@/components/table-export-button";
import { HotelAutocomplete } from "@/components/hotel-autocomplete";
import type { HotelMasterItem } from "@/lib/hotel-master";
import { openExternalUrlAndroidSafe } from "@/lib/android-app";
import {
  BatchActionBar,
  ROW_ICON_BTN,
  ROW_ICON_BTN_ACCENT,
  ROW_ICON_BTN_DANGER,
  ROW_ICON_BTN_SUCCESS,
  downloadBatchCsv,
  useTableSelection,
} from "@/components/table-batch-kit";
import {
  buildItineraryPrintHtml,
  buildPaketInfoPrintHtml,
  downloadStandaloneHtml,
  downloadWordDoc,
  makeVisaDocFilename,
  printHtmlDocument,
  type VisaDocStatus,
  type VisaPackageRecord,
} from "@/lib/visa-doc-export";
import {
  getDocFontCss,
  getDocTemplate,
  loadDocTemplatePrefs,
  subscribeDocTemplatePrefs,
  type DocTemplatePrefs,
} from "@/lib/doc-design-presets";

export type FlightLeg = {
  id: string;
  type: "departure" | "return" | "transit";
  title: string;
  carrier: string;
  flightNumber: string;
  route: string;
  from?: string;
  to?: string;
  date: string;
  etd: string;
  eta: string;
  notes?: string;
};

export type HotelItem = {
  id: string;
  city: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  durationNights: number;
  roomInfo?: string;
};

export type TransportRouteItem = {
  id: string;
  date: string;
  time: string;
  from: string;
  to: string;
  routeTitle: string;
  vehicleType?: string;
  notes?: string;
};

export type WorshipMilestone = {
  id: string;
  title: string;
  date: string;
  time: string;
  location?: string;
  notes: string;
};

export type GroupGeneralInfo = {
  agencyOrPackageName: string;
  programDuration: string;
  startDate: string;
  endDate: string;
  adultPax: number;
  childPax: number;
  infantPax: number;
  totalPax: number;
  tourLeaderName?: string;
  tourLeaderPhone?: string;
  muthawwifName?: string;
  emergencyContact?: string;
  notes?: string;
  // Metadata persyaratan pengajuan Visa Umroh
  ppiuName?: string;
  ppiuLicenseNo?: string;
  docRefNumber?: string;
  submissionDate?: string;
  visaProvider?: string;
  destinationCountry?: string;
  embassyCity?: string;
  signerName?: string;
  signerTitle?: string;
};

export type UmrahPackageData = {
  general: GroupGeneralInfo;
  flights: FlightLeg[];
  hotels: HotelItem[];
  transports: TransportRouteItem[];
  worships: WorshipMilestone[];
};

export type DayItineraryItem = {
  day: number;
  dateStr: string;
  dayName: string;
  city: string;
  title: string;
  activities: string[];
  meals: string;
  highlights?: string;
};

export type VisaModuleTab =
  | "paket-info"
  | "itinerary"
  | "form-paket"
  | "form-itinerary"
  | "whatsapp";

const STORAGE_KEY = "tamima_visa_packages_v1";

const ID_DAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const ID_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function addDaysIso(baseIso: string, offsetDays: number): string {
  const d = new Date(`${baseIso || new Date().toISOString().slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDateLongId(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso || "-";
  return `${d.getDate()} ${ID_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function getDayNameId(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "-";
  return ID_DAYS[d.getDay()];
}

function cloneJson<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

export const DEFAULT_ALFATH_PACKAGE_DATA: UmrahPackageData = {
  general: {
    agencyOrPackageName: "PAKET INFO ALFATH PUTRA UTAMA",
    programDuration: "UMROH 13 DAY",
    startDate: "2026-08-19",
    endDate: "2026-08-30",
    adultPax: 25,
    childPax: 0,
    infantPax: 0,
    totalPax: 25,
    tourLeaderName: "Ustadz Pembimbing",
    tourLeaderPhone: "+62 812-3456-7890",
    muthawwifName: "Syeikh Muthawwif Tamima",
    emergencyContact: "Emergency Call +966 55 123 4567",
    notes: "Program Umroh Reguler 13 Hari - Maskapai Saudia Airlines Direct. Lampiran itinerary terlampir pada Dokumen 02.",
    ppiuName: "PT TAMIMA TRAVEL & UMROH OPERATIONS",
    ppiuLicenseNo: "SK Kemenag RI No. U.123 Tahun 2024",
    docRefNumber: "VISA/TM/2026/08-001",
    submissionDate: "2026-08-01",
    visaProvider: "Muasasah / Kedutaan Besar Arab Saudi",
    destinationCountry: "Arab Saudi (Jeddah - Madinah - Makkah)",
    embassyCity: "Surabaya",
    signerName: "Direktur Operasional",
    signerTitle: "Penanggung Jawab Pengajuan Visa",
  },
  flights: [
    {
      id: "fl-1",
      type: "departure",
      title: "Rute Berangkat (SUB - JED)",
      carrier: "Saudia",
      flightNumber: "SV 381",
      route: "SUB - JED",
      from: "SUB (Surabaya)",
      to: "JED (Jeddah)",
      date: "2026-08-19",
      etd: "11.35",
      eta: "19.00",
      notes: "Sesuai kode bandara SUB - JED (Surabaya - Jeddah International)",
    },
    {
      id: "fl-2",
      type: "return",
      title: "Rute Pulang (JED - SUB)",
      carrier: "Saudia",
      flightNumber: "SV 382",
      route: "JED - SUB",
      from: "JED (Jeddah)",
      to: "SUB (Surabaya)",
      date: "2026-08-30",
      etd: "21.30",
      eta: "12.30",
      notes: "Tiba di Bandara Juanda SUB pada 31 Agustus 2026 pukul 12.30 WIB (+1 hari)",
    },
  ],
  hotels: [
    {
      id: "ht-1",
      city: "Madinah (MED)",
      hotelName: "JOWARRAD ARRASYAID",
      checkIn: "2026-08-19",
      checkOut: "2026-08-25",
      durationNights: 6,
      roomInfo: "Fullboard Hotel Madinah · Jarak dekat ke pelataran Masjid Nabawi",
    },
    {
      id: "ht-2",
      city: "Makkah (MAK)",
      hotelName: "VILLA HILTON",
      checkIn: "2026-08-25",
      checkOut: "2026-08-30",
      durationNights: 5,
      roomInfo: "Fullboard Hotel Makkah · Pelataran Masjidil Haram",
    },
  ],
  transports: [
    {
      id: "tr-1",
      date: "2026-08-19",
      time: "19.00",
      from: "JED AIRPORT",
      to: "MADINAH HOTEL",
      routeTitle: "JED AIRPORT ke MADINAH HOTEL",
      vehicleType: "Bus AC Pariwisata",
      notes: "Penjemputan bandara dan transfer langsung ke hotel Madinah",
    },
    {
      id: "tr-2",
      date: "2026-08-22",
      time: "15.00",
      from: "MADINAH HOTEL",
      to: "ZIARAH MADINAH",
      routeTitle: "MADINAH HOTEL ke ZIARAH MADINAH",
      vehicleType: "Bus AC Pariwisata",
      notes: "Ziarah Masjid Quba, Jabal Uhud, dan Kebun Kurma",
    },
    {
      id: "tr-3",
      date: "2026-08-25",
      time: "14.00",
      from: "MADINAH HOTEL",
      to: "MAKKAH HOTEL",
      routeTitle: "MADINAH HOTEL ke MAKKAH HOTEL",
      vehicleType: "Bus AC Pariwisata",
      notes: "Singgah di Masjid Bir Ali untuk Miqat dan Niat Ihram Umroh Pertama",
    },
    {
      id: "tr-4",
      date: "2026-08-27",
      time: "07.00",
      from: "MAKKAH HOTEL",
      to: "ZIARAH MEKKAH",
      routeTitle: "MAKKAH HOTEL ke ZIARAH MEKKAH",
      vehicleType: "Bus AC Pariwisata",
      notes: "Ziarah Jabal Tsur, Arafah, Muzdalifah, Mina, dan Miqat Ji'ranah",
    },
    {
      id: "tr-5",
      date: "2026-08-30",
      time: "14.00",
      from: "MAKKAH HOTEL",
      to: "JEDDAH AIRPORT",
      routeTitle: "MAKKAH HOTEL ke JEDDAH AIRPORT",
      vehicleType: "Bus AC Pariwisata",
      notes: "Setelah Tawaf Wada', transfer menuju Terminal Haji Bandara Jeddah",
    },
  ],
  worships: [
    {
      id: "ws-1",
      title: "Umroh Pertama",
      date: "2026-08-25",
      time: "22.00",
      location: "Masjidil Haram (Miqat Bir Ali)",
      notes: "Pelaksanaan rukun Umroh: Thawaf 7 putaran, Sa'i Shafa-Marwah, dan Tahallul",
    },
    {
      id: "ws-2",
      title: "Umroh Kedua",
      date: "2026-08-27",
      time: "16.00",
      location: "Masjidil Haram (Miqat Ji'ranah)",
      notes: "Umroh sunnah ba'da Ashar setelah ziarah Kota Makkah",
    },
    {
      id: "ws-3",
      title: "Tawaf Wada'",
      date: "2026-08-30",
      time: "13.00",
      location: "Masjidil Haram",
      notes: "Tawaf perpisahan sebelum meninggalkan Kota Suci Makkah",
    },
    {
      id: "ws-4",
      title: "Ziarah Raudhah",
      date: "Menyesuaikan",
      time: "Menyesuaikan",
      location: "Masjid Nabawi",
      notes: "Menyesuaikan dengan jadwal Tasreh resmi dari Muasasah / Aplikasi Nusuk",
    },
  ],
};

export function generate13DaysItinerary(): DayItineraryItem[] {
  return [
    {
      day: 1,
      dateStr: "19 Agustus 2026",
      dayName: "Rabu",
      city: "Surabaya ➔ Jeddah ➔ Madinah",
      title: "Keberangkatan Menuju Tanah Suci & Tiba di Madinah",
      activities: [
        "Pukul 07.30: Berkumpul di Bandara Internasional Juanda Surabaya (SUB) Terminal 2",
        "Proses briefing, pembagian paspor, visa umroh, boarding pass, dan bagasi",
        "Pukul 11.35: Penerbangan Saudia Airlines (SUB - JED) menuju Jeddah",
        "Pukul 19.00: Mendarat di Bandara King Abdulaziz Jeddah (JED). Melalui proses imigrasi dan pengambilan bagasi",
        "Bertemu dengan Muthawwif Tamima di bandara, kemudian menaiki Bus AC menuju Kota Madinah Al-Munawwarah (estimasi 5-6 jam)",
        "Tiba di Madinah, proses check-in Hotel Jowarrad Arrasyaid, istirahat malam",
      ],
      meals: "Meals on Board & Snack Malam",
      highlights: "Penerbangan Saudia 11.35 WIB ➔ 19.00 KSA · Transfer Bus ke Madinah",
    },
    {
      day: 2,
      dateStr: "20 Agustus 2026",
      dayName: "Kamis",
      city: "Madinah",
      title: "Ibadah di Masjid Nabawi & Ziarah Raudhah",
      activities: [
        "Shalat Subuh berjamaah di Masjid Nabawi",
        "Sarapan pagi di hotel Jowarrad Arrasyaid",
        "Ziarah ke Makam Rasulullah SAW, Sayyidina Abu Bakar Ash-Siddiq, Sayyidina Umar bin Khattab, dan Pemakaman Baqi",
        "Pelaksanaan Ziarah Raudhah (Jadwal menyesuaikan izin Tasreh resmi Muasasah/Aplikasi Nusuk)",
        "Memperbanyak ibadah sunnah, dzikir, dan membaca Al-Quran di Masjid Nabawi",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Hotel Madinah",
      highlights: "Ziarah Raudhah & Makam Rasulullah SAW di Masjid Nabawi",
    },
    {
      day: 3,
      dateStr: "21 Agustus 2026",
      dayName: "Jumat",
      city: "Madinah",
      title: "Shalat Jumat Berjamaah di Masjid Nabawi",
      activities: [
        "Qiyamul Lail dan Shalat Subuh di Masjid Nabawi",
        "Persiapan Shalat Jumat lebih awal di Masjid Nabawi (mandi sunnah Jumat, wewangian)",
        "Mendengarkan Khutbah Jumat dan Shalat Jumat berjamaah di Masjid Nabawi",
        "Sore hari: Ta'lim pemantapan fiqih umroh dan tata cara ihram oleh Pembimbing Ibadah",
        "Ibadah mandiri dan shalawat berjamaah ba'da Maghrib",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Hotel Madinah",
      highlights: "Fadhilah Shalat Jumat di Masjid Nabawi (1.000 kali lipat pahala)",
    },
    {
      day: 4,
      dateStr: "22 Agustus 2026",
      dayName: "Sabtu",
      city: "Madinah",
      title: "Ziarah Kota Madinah (Masjid Quba, Uhud, Kebun Kurma)",
      activities: [
        "Pagi hari: Shalat dan dzikir di Masjid Nabawi",
        "Pukul 15.00: Jamaah berkumpul di lobi hotel untuk City Tour Ziarah Kota Madinah",
        "Mengunjungi Masjid Quba: Shalat sunnah 2 rakaat (pahalanya senilai satu kali ibadah Umroh)",
        "Mengunjungi Jabal Uhud dan Makam Syuhada Uhud (mendoakan Sayyidina Hamzah r.a. dan 70 sahabat)",
        "Singgah di Kebun Kurma Madinah untuk mencicipi dan membeli oleh-oleh kurma ajwa asli",
        "Kembali ke Hotel Jowarrad Arrasyaid menjelang Maghrib, shalat berjamaah di Nabawi",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Hotel Madinah",
      highlights: "Bus AC Tour 15.00: Masjid Quba, Jabal Uhud, Kebun Kurma",
    },
    {
      day: 5,
      dateStr: "23 Agustus 2026",
      dayName: "Minggu",
      city: "Madinah",
      title: "Memperbanyak Ibadah di Masjid Nabawi & Tausiyah",
      activities: [
        "Ibadah shalat fardhu lima waktu berjamaah di Masjid Nabawi",
        "Kajian sirah nabawiyah dan hikmah perjalanan umroh di hotel",
        "Waktu luang untuk tadarus Al-Quran, iktikaf, dan ziarah mandiri",
        "Pemeriksaan kesehatan jamaah oleh tim pendamping",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Hotel Madinah",
      highlights: "Iktikaf & Tadarus Al-Quran di pelataran Masjid Nabawi",
    },
    {
      day: 6,
      dateStr: "24 Agustus 2026",
      dayName: "Senin",
      city: "Madinah",
      title: "Ibadah Terakhir di Madinah & Persiapan Ihram",
      activities: [
        "Qiyamul Lail dan Shalat Subuh di Masjid Nabawi",
        "Pengarahan teknis manasik keberangkatan ke Makkah esok hari",
        "Persiapan koper besar untuk dimuat ke bagasi bus",
        "Melakukan Ziarah Wada' di makam Rasulullah SAW sebelum meninggalkan Madinah",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Hotel Madinah",
      highlights: "Ziarah Wada' Rasulullah SAW & Persiapan Ihram",
    },
    {
      day: 7,
      dateStr: "25 Agustus 2026",
      dayName: "Selasa",
      city: "Madinah ➔ Makkah",
      title: "Check-out Madinah, Miqat Bir Ali & Pelaksanaan Umroh Pertama",
      activities: [
        "Pukul 11.00: Mandi sunnah ihram, mengenakan pakaian ihram dari hotel Madinah",
        "Pukul 14.00: Check-out Hotel Jowarrad Arrasyaid Madinah, naik bus menuju Masjid Bir Ali (Zulhulaifah)",
        "Shalat sunnah ihram di Masjid Bir Ali dan mengucapkan niat Ihram Umroh bersama pembimbing",
        "Perjalanan darat menuju Kota Suci Makkah Mukarramah sambil memperbanyak Talbiyah",
        "Tiba di Makkah, check-in Hotel Villa Hilton Makkah, istirahat sejenak dan makan malam",
        "Pukul 22.00: Berkumpul di lobi hotel, bersama-sama menuju Masjidil Haram untuk melaksanakan Umroh Pertama",
        "Tahallul selesai, jamaah kembali ke Hotel Villa Hilton untuk istirahat",
      ],
      meals: "Sarapan, Makan Siang di Madinah / Box, Makan Malam di Villa Hilton Makkah",
      highlights: "Check-out 14.00 ➔ Miqat Bir Ali ➔ Hotel Villa Hilton ➔ Umroh Pertama Pkl 22.00",
    },
    {
      day: 8,
      dateStr: "26 Agustus 2026",
      dayName: "Rabu",
      city: "Makkah",
      title: "Istirahat Pemulihan & Shalat di Masjidil Haram",
      activities: [
        "Istirahat pagi setelah pelaksanaan Umroh Pertama semalam",
        "Shalat Dzuhur, Ashar, Maghrib, dan Isya berjamaah di Masjidil Haram",
        "Memperbanyak doa di tempat mustajab (Multazam, Hijr Ismail, Rukun Yamani, Maqam Ibrahim)",
        "Minum air zam-zam sepuasnya dengan doa yang diajarkan Rasulullah SAW",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Villa Hilton Makkah",
      highlights: "Memperbanyak doa & ibadah di depan Ka'bah Baitullah",
    },
    {
      day: 9,
      dateStr: "27 Agustus 2026",
      dayName: "Kamis",
      city: "Makkah",
      title: "Ziarah Kota Makkah & Pelaksanaan Umroh Kedua (Ji'ranah)",
      activities: [
        "Pukul 07.00: Berkumpul di lobi hotel untuk Ziarah Kota Makkah",
        "Mengunjungi Jabal Tsur, Padang Arafah, Jabal Rahmah, Muzdalifah, dan Jamarat Mina",
        "Melihat Jabal Nur (Gua Hira tempat turunnya wahyu pertama)",
        "Menuju Masjid Ji'ranah untuk mengambil Miqat Umroh Kedua",
        "Kembali ke Hotel Villa Hilton, makan siang dan istirahat",
        "Pukul 16.00: Bersama-sama menuju Masjidil Haram untuk pelaksanaan Umroh Kedua",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Villa Hilton Makkah",
      highlights: "Ziarah Makkah Pkl 07.00 ➔ Miqat Ji'ranah ➔ Umroh Kedua Pkl 16.00",
    },
    {
      day: 10,
      dateStr: "28 Agustus 2026",
      dayName: "Jumat",
      city: "Makkah",
      title: "Shalat Jumat Berjamaah di Masjidil Haram",
      activities: [
        "Qiyamul lail dan shalat Subuh di Masjidil Haram",
        "Masuk ke Masjidil Haram lebih pagi (sekitar pukul 09.30) untuk mendapatkan saf shalat Jumat terbaik",
        "Mendengarkan Khutbah Jumat dan Shalat Jumat berjamaah di pelataran Ka'bah",
        "Ba'da Ashar: Thawaf sunnah dan iktikaf hingga waktu Isya",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Villa Hilton Makkah",
      highlights: "Fadhilah Shalat Jumat di Masjidil Haram Makkah",
    },
    {
      day: 11,
      dateStr: "29 Agustus 2026",
      dayName: "Sabtu",
      city: "Makkah",
      title: "Thawaf Sunnah & Persiapan Kepulangan",
      activities: [
        "Ibadah mandiri, thawaf sunnah, dan memperbanyak sedekah di Masjidil Haram",
        "Pengumpulan koper besar di lorong kamar hotel untuk ditimbang dan diangkut ke bus",
        "Pemberian informasi teknis kepulangan dan air zam-zam oleh Tour Leader",
        "Malam hari: Ta'lim perpisahan dan muhasabah diri",
      ],
      meals: "Sarapan, Makan Siang, Makan Malam di Villa Hilton Makkah",
      highlights: "Thawaf Sunnah & Penimbangan Bagasi Kepulangan",
    },
    {
      day: 12,
      dateStr: "30 Agustus 2026",
      dayName: "Minggu",
      city: "Makkah ➔ Jeddah ➔ Penerbangan",
      title: "Tawaf Wada', Check-out Makkah & Penerbangan JED - SUB",
      activities: [
        "Pukul 13.00: Bersama-sama melaksanakan Tawaf Wada' tanpa Sa'i dan Tahallul",
        "Pukul 14.00: Check-out Hotel Villa Hilton Makkah, menaiki bus menuju Bandara King Abdulaziz Jeddah",
        "Pukul 16.30: Tiba di Bandara Jeddah (JED) Terminal Haji / Internasional",
        "Proses check-in tiket, bagasi, dan imigrasi kepulangan",
        "Pukul 21.30: Penerbangan Saudia Airlines (JED - SUB) bertolak menuju Surabaya",
      ],
      meals: "Sarapan, Makan Siang di Makkah, Meals on Board",
      highlights: "Tawaf Wada' Pkl 13.00 ➔ Transfer Bandara 14.00 ➔ Take-off Saudia 21.30 KSA",
    },
    {
      day: 13,
      dateStr: "31 Agustus 2026",
      dayName: "Senin",
      city: "Surabaya",
      title: "Tiba di Tanah Air (Surabaya Juanda) dengan Mabrur",
      activities: [
        "Pukul 12.30 WIB: Pesawat mendarat di Bandara Internasional Juanda Surabaya (SUB)",
        "Proses imigrasi kepulangan, pengambilan bagasi, dan pembagian air Zam-zam",
        "Doa penutup safar bersama Tour Leader dan Pembimbing Ibadah",
        "Rangkaian Program Umroh 13 Hari telah selesai dengan lancar dan mabrur",
      ],
      meals: "Meals on Board & Sarapan di Pesawat",
      highlights: "Mendarat di Juanda Surabaya Pkl 12.30 WIB · Program Selesai",
    },
  ];
}

function generateAutoItineraryDays(
  startDate: string,
  totalDays: number,
  originCity = "Surabaya",
  madinahHotel = "Hotel Madinah",
  makkahHotel = "Hotel Makkah"
): DayItineraryItem[] {
  const daysCount = Math.max(1, Math.min(30, totalDays));
  const madinahEnd = Math.max(2, Math.floor(daysCount / 2));
  const rows: DayItineraryItem[] = [];

  for (let i = 0; i < daysCount; i++) {
    const day = i + 1;
    const iso = addDaysIso(startDate, i);
    const dateStr = formatDateLongId(iso);
    const dayName = getDayNameId(iso);

    if (day === 1) {
      rows.push({
        day,
        dateStr,
        dayName,
        city: `${originCity} ➔ Jeddah ➔ Madinah`,
        title: "Keberangkatan Menuju Tanah Suci & Tiba di Madinah",
        activities: [
          `Berkumpul di bandara ${originCity} untuk briefing, pembagian paspor & visa umroh`,
          "Penerbangan menuju Bandara Internasional King Abdulaziz Jeddah (JED)",
          `Transfer menggunakan Bus AC menuju Kota Madinah & check-in ${madinahHotel}`,
        ],
        meals: "Meals on Board & Snack Malam",
        highlights: "Keberangkatan & Check-in Madinah",
      });
    } else if (day === madinahEnd) {
      rows.push({
        day,
        dateStr,
        dayName,
        city: "Madinah ➔ Makkah",
        title: "Check-out Madinah, Miqat Bir Ali & Umroh Pertama",
        activities: [
          "Persiapan ihram dan check-out hotel Madinah",
          "Singgah di Masjid Bir Ali untuk mengambil Miqat & niat Umroh",
          `Tiba di Makkah, check-in ${makkahHotel}, kemudian pelaksanaan Umroh Pertama`,
        ],
        meals: "Sarapan, Makan Siang, Makan Malam",
        highlights: "Miqat Bir Ali & Umroh Pertama",
      });
    } else if (day === daysCount && daysCount > 2) {
      rows.push({
        day,
        dateStr,
        dayName,
        city: originCity,
        title: `Tiba di Tanah Air (${originCity})`,
        activities: [
          `Tiba di bandara ${originCity}, proses imigrasi & pengambilan bagasi`,
          "Pembagian air Zam-zam dan doa penutup bersama rombongan",
        ],
        meals: "Meals on Board",
        highlights: "Program Selesai · Semoga Mabrur",
      });
    } else if (day === daysCount - 1 && daysCount > 3) {
      rows.push({
        day,
        dateStr,
        dayName,
        city: "Makkah ➔ Jeddah ➔ Penerbangan",
        title: "Tawaf Wada', Check-out Makkah & Penerbangan Pulang",
        activities: [
          "Pelaksanaan Tawaf Wada' di Masjidil Haram",
          "Check-out hotel Makkah & transfer menuju Bandara Jeddah (JED)",
          `Proses check-in, imigrasi, dan penerbangan kembali menuju ${originCity}`,
        ],
        meals: "Sarapan, Makan Siang, Meals on Board",
        highlights: "Tawaf Wada' & Penerbangan Pulang",
      });
    } else if (day < madinahEnd) {
      rows.push({
        day,
        dateStr,
        dayName,
        city: "Madinah",
        title:
          day === 2
            ? "Ibadah di Masjid Nabawi & Ziarah Raudhah"
            : day === 3
            ? "Ziarah Kota Madinah (Quba, Uhud, Kebun Kurma)"
            : "Memperbanyak Ibadah di Masjid Nabawi",
        activities: [
          "Shalat fardhu berjamaah di Masjid Nabawi",
          day === 2
            ? "Ziarah Makam Rasulullah SAW & Raudhah (sesuai jadwal Tasreh Nusuk)"
            : day === 3
            ? "City tour Masjid Quba, Jabal Uhud, dan Kebun Kurma"
            : "Iktikaf, tadarus Al-Quran, dan kajian bersama pembimbing",
        ],
        meals: "Sarapan, Makan Siang, Makan Malam",
        highlights: day === 2 ? "Ziarah Raudhah" : day === 3 ? "City Tour Madinah" : "Ibadah Nabawi",
      });
    } else {
      rows.push({
        day,
        dateStr,
        dayName,
        city: "Makkah",
        title:
          day === madinahEnd + 2
            ? "Ziarah Kota Makkah & Umroh Kedua (Ji'ranah)"
            : "Ibadah & Thawaf Sunnah di Masjidil Haram",
        activities: [
          "Shalat lima waktu berjamaah di Masjidil Haram",
          day === madinahEnd + 2
            ? "Ziarah Jabal Tsur, Arafah, Muzdalifah, Mina & Miqat Ji'ranah"
            : "Memperbanyak thawaf sunnah, doa, dan minum air Zam-zam",
        ],
        meals: "Sarapan, Makan Siang, Makan Malam",
        highlights: day === madinahEnd + 2 ? "Ziarah Makkah & Umroh Kedua" : "Ibadah Masjidil Haram",
      });
    }
  }

  return rows;
}

export function generatePaketInfoWhatsAppMessage(pkg: UmrahPackageData): string {
  const g = pkg.general;
  let text = `*BISMILLAHIRRAHMANIRRAHIM*\n`;
  text += `*PAKET INFO UMROH (SYARAT PENGAJUAN VISA)*\n`;
  text += `*${g.agencyOrPackageName.toUpperCase()}*\n`;
  text += `════════════════════════════════════\n\n`;

  text += `📋 *INFORMASI UMUM GRUP:*\n`;
  if (g.ppiuName) text += `• Biro / PPIU    : *${g.ppiuName}*\n`;
  if (g.ppiuLicenseNo) text += `• No. Izin PPIU  : ${g.ppiuLicenseNo}\n`;
  if (g.docRefNumber) text += `• No. Referensi  : ${g.docRefNumber}\n`;
  text += `• Durasi Program : *${g.programDuration}*\n`;
  text += `• Periode Tour   : *${g.startDate} s/d ${g.endDate}*\n`;
  text += `• Total Peserta  : *${g.totalPax} Pax* (Dewasa: ${g.adultPax}, Anak: ${g.childPax}, Bayi: ${g.infantPax})\n`;
  if (g.visaProvider) text += `• Provider Visa  : ${g.visaProvider}\n`;
  if (g.tourLeaderName) text += `• Tour Leader    : ${g.tourLeaderName} (${g.tourLeaderPhone || "TBA"})\n`;
  if (g.muthawwifName) text += `• Muthawwif      : ${g.muthawwifName}\n`;
  text += `\n`;

  text += `✈️ *JADWAL PENERBANGAN:*\n`;
  pkg.flights.forEach((fl, i) => {
    const start = fl.from || (fl.route.includes("-") ? fl.route.split("-")[0].trim() : "-");
    const end = fl.to || (fl.route.includes("-") ? fl.route.split("-")[1].trim() : "-");
    text += `${i + 1}. *${fl.type === "departure" ? "Berangkat" : fl.type === "return" ? "Pulang" : "Transit"}:* ${fl.carrier} ${fl.flightNumber}\n`;
    text += `   • Rute: *${start}* ➔ *${end}*\n`;
    text += `   • Tanggal: ${fl.date} · ETD *${fl.etd}* / ETA *${fl.eta}*\n`;
    if (fl.notes) text += `   • Catatan: ${fl.notes}\n`;
  });
  text += `\n`;

  text += `🏨 *AKOMODASI & HOTEL:*\n`;
  pkg.hotels.forEach((h, i) => {
    text += `${i + 1}. *${h.city} (${h.durationNights} Malam):* *${h.hotelName}*\n`;
    text += `   • Check In: ${h.checkIn} · Check Out: ${h.checkOut}\n`;
    if (h.roomInfo) text += `   • Fasilitas: ${h.roomInfo}\n`;
  });
  text += `\n`;

  text += `🚌 *RUTE TRANSPORTASI:*\n`;
  pkg.transports.forEach((t, i) => {
    text += `${i + 1}. ${t.date} (${t.time}): *${t.from}* ➔ *${t.to}*\n`;
    if (t.vehicleType || t.notes) text += `   • ${[t.vehicleType, t.notes].filter(Boolean).join(" · ")}\n`;
  });
  text += `\n`;

  text += `🕋 *JADWAL IBADAH UTAMA:*\n`;
  pkg.worships.forEach((w) => {
    text += `• *${w.title}:* ${w.date} (${w.time}) ${w.location ? `- ${w.location}` : ""}\n`;
  });
  if (g.emergencyContact) text += `\nKontak Darurat: ${g.emergencyContact}\n`;
  return text;
}

export function generateItineraryWhatsAppMessage(
  pkg: UmrahPackageData,
  itinerary: DayItineraryItem[]
): string {
  const g = pkg.general;
  let text = `*ITINERARY / JADWAL AGENDA HARIAN JAMAAH*\n`;
  text += `*${g.agencyOrPackageName.toUpperCase()}*\n`;
  text += `${g.programDuration} · ${g.startDate} s/d ${g.endDate} · ${g.totalPax} Pax\n`;
  text += `════════════════════════════════════\n\n`;

  itinerary.forEach((it) => {
    text += `*Hari ke-${it.day} (${it.dayName}, ${it.dateStr})* — ${it.city}\n`;
    text += `📌 _${it.title}_\n`;
    it.activities
      .filter((a) => a.trim().length > 0)
      .forEach((act) => {
        text += `  - ${act}\n`;
      });
    if (it.meals) text += `  🍽️ _Konsumsi: ${it.meals}_\n`;
    text += `\n`;
  });

  text += `_Jadwal dapat menyesuaikan regulasi otoritas & Tasreh Nusuk._\n`;
  if (g.emergencyContact) text += `Kontak Darurat: ${g.emergencyContact}\n`;
  return text;
}

export function generateWhatsAppMessage(
  pkg: UmrahPackageData,
  itinerary: DayItineraryItem[]
): string {
  return `${generatePaketInfoWhatsAppMessage(pkg)}\n${generateItineraryWhatsAppMessage(pkg, itinerary)}`;
}

function buildRecordFromTemplate(
  template: "blank" | "umroh9" | "alfath13",
  customName: string,
  startDate: string,
  durationDays: number,
  totalPax: number,
  originCity: string,
  visaProvider: string
): VisaPackageRecord {
  const nowId = `vpkg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const todayIso = new Date().toISOString().slice(0, 10);

  if (template === "alfath13") {
    const clonedData = cloneJson(DEFAULT_ALFATH_PACKAGE_DATA);
    const days = durationDays || 13;
    const endDate = addDaysIso(startDate || clonedData.general.startDate, days - 1);
    clonedData.general.agencyOrPackageName = customName.trim() || clonedData.general.agencyOrPackageName;
    clonedData.general.programDuration = `UMROH ${days} DAY`;
    clonedData.general.startDate = startDate || clonedData.general.startDate;
    clonedData.general.endDate = endDate;
    clonedData.general.adultPax = totalPax || clonedData.general.adultPax;
    clonedData.general.totalPax = totalPax || clonedData.general.totalPax;
    clonedData.general.submissionDate = todayIso;
    clonedData.general.docRefNumber = `VISA/TM/${new Date().getFullYear()}/${String(Date.now()).slice(-4)}`;
    if (visaProvider.trim()) clonedData.general.visaProvider = visaProvider.trim();
    return {
      id: nowId,
      updatedAt: new Date().toISOString(),
      status: "DRAFT",
      data: clonedData,
      itinerary: cloneJson(generate13DaysItinerary()),
    };
  }

  const days = template === "umroh9" ? durationDays || 9 : durationDays || 9;
  const effStart = startDate || todayIso;
  const endDate = addDaysIso(effStart, days - 1);
  const madinahNights = Math.max(1, Math.floor((days - 2) / 2));
  const makkahNights = Math.max(1, days - 2 - madinahNights);
  const madinahOut = addDaysIso(effStart, madinahNights);
  const origin = originCity.trim() || "SUB (Surabaya)";
  const pkgName = customName.trim() || `PAKET UMROH ${days} HARI`;
  const isPreset9 = template === "umroh9";

  return {
    id: nowId,
    updatedAt: new Date().toISOString(),
    status: "DRAFT",
    data: {
      general: {
        agencyOrPackageName: pkgName,
        programDuration: `UMROH ${days} DAY`,
        startDate: effStart,
        endDate,
        adultPax: totalPax || 25,
        childPax: 0,
        infantPax: 0,
        totalPax: totalPax || 25,
        tourLeaderName: "",
        tourLeaderPhone: "",
        muthawwifName: "",
        emergencyContact: "",
        notes: isPreset9
          ? "Dokumen persyaratan pengajuan Visa Umroh program 9 hari."
          : "",
        ppiuName: "PT TAMIMA TRAVEL & UMROH OPERATIONS",
        ppiuLicenseNo: "SK Kemenag RI No. U.123 Tahun 2024",
        docRefNumber: `VISA/TM/${new Date().getFullYear()}/${String(Date.now()).slice(-4)}`,
        submissionDate: todayIso,
        visaProvider: visaProvider.trim() || "Muasasah / Kedutaan Arab Saudi",
        destinationCountry: "Arab Saudi (Jeddah - Madinah - Makkah)",
        embassyCity: "Surabaya",
        signerName: "",
        signerTitle: "Penanggung Jawab Pengajuan Visa",
      },
      flights: [
        {
          id: `fl-dep-${Date.now()}`,
          type: "departure",
          title: "Rute Berangkat",
          carrier: isPreset9 ? "Saudia" : "",
          flightNumber: "",
          route: `${origin} - JED`,
          from: origin,
          to: "JED (Jeddah)",
          date: effStart,
          etd: isPreset9 ? "11.35" : "00.00",
          eta: isPreset9 ? "19.00" : "00.00",
          notes: "",
        },
        {
          id: `fl-ret-${Date.now() + 1}`,
          type: "return",
          title: "Rute Pulang",
          carrier: isPreset9 ? "Saudia" : "",
          flightNumber: "",
          route: `JED - ${origin}`,
          from: "JED (Jeddah)",
          to: origin,
          date: endDate,
          etd: isPreset9 ? "21.30" : "00.00",
          eta: isPreset9 ? "12.30" : "00.00",
          notes: "",
        },
      ],
      hotels: [
        {
          id: `ht-med-${Date.now()}`,
          city: "Madinah (MED)",
          hotelName: isPreset9 ? "Hotel Bintang 4/5 Madinah" : "",
          checkIn: effStart,
          checkOut: madinahOut,
          durationNights: madinahNights,
          roomInfo: "Fullboard Hotel Madinah",
        },
        {
          id: `ht-mak-${Date.now() + 1}`,
          city: "Makkah (MAK)",
          hotelName: isPreset9 ? "Hotel Bintang 4/5 Makkah" : "",
          checkIn: madinahOut,
          checkOut: endDate,
          durationNights: makkahNights,
          roomInfo: "Fullboard Hotel Makkah",
        },
      ],
      transports: isPreset9
        ? [
            {
              id: `tr-1-${Date.now()}`,
              date: effStart,
              time: "19.00",
              from: "JED AIRPORT",
              to: "MADINAH HOTEL",
              routeTitle: "JED AIRPORT ke MADINAH HOTEL",
              vehicleType: "Bus AC Pariwisata",
              notes: "Transfer bandara ke hotel Madinah",
            },
            {
              id: `tr-2-${Date.now() + 1}`,
              date: madinahOut,
              time: "14.00",
              from: "MADINAH HOTEL",
              to: "MAKKAH HOTEL",
              routeTitle: "MADINAH HOTEL ke MAKKAH HOTEL",
              vehicleType: "Bus AC Pariwisata",
              notes: "Via Miqat Bir Ali",
            },
            {
              id: `tr-3-${Date.now() + 2}`,
              date: endDate,
              time: "14.00",
              from: "MAKKAH HOTEL",
              to: "JEDDAH AIRPORT",
              routeTitle: "MAKKAH HOTEL ke JEDDAH AIRPORT",
              vehicleType: "Bus AC Pariwisata",
              notes: "Transfer pulang ke bandara Jeddah",
            },
          ]
        : [
            {
              id: `tr-1-${Date.now()}`,
              date: effStart,
              time: "10.00",
              from: "JED AIRPORT",
              to: "MADINAH HOTEL",
              routeTitle: "JED AIRPORT ke MADINAH HOTEL",
              vehicleType: "Bus AC Pariwisata",
              notes: "",
            },
          ],
      worships: isPreset9
        ? [
            {
              id: `ws-1-${Date.now()}`,
              title: "Ziarah Raudhah",
              date: "Menyesuaikan",
              time: "Menyesuaikan",
              location: "Masjid Nabawi",
              notes: "Sesuai jadwal Tasreh Nusuk",
            },
            {
              id: `ws-2-${Date.now() + 1}`,
              title: "Umroh Pertama",
              date: madinahOut,
              time: "22.00",
              location: "Masjidil Haram (Miqat Bir Ali)",
              notes: "Thawaf, Sa'i, dan Tahallul",
            },
            {
              id: `ws-3-${Date.now() + 2}`,
              title: "Tawaf Wada'",
              date: endDate,
              time: "13.00",
              location: "Masjidil Haram",
              notes: "Tawaf perpisahan",
            },
          ]
        : [
            {
              id: `ws-1-${Date.now()}`,
              title: "Umroh Pertama",
              date: madinahOut,
              time: "21.00",
              location: "Masjidil Haram",
              notes: "",
            },
          ],
    },
    itinerary: generateAutoItineraryDays(
      effStart,
      days,
      origin.split("(")[0].trim() || origin,
      isPreset9 ? "Hotel Madinah" : "Hotel Madinah",
      isPreset9 ? "Hotel Makkah" : "Hotel Makkah"
    ),
  };
}

function loadSavedRecords(fallbackData?: UmrahPackageData): VisaPackageRecord[] {
  const seed: VisaPackageRecord = {
    id: "vpkg-alfath-default",
    updatedAt: new Date().toISOString(),
    status: "SIAP_PENGAJUAN",
    data: cloneJson(fallbackData || DEFAULT_ALFATH_PACKAGE_DATA),
    itinerary: cloneJson(generate13DaysItinerary()),
  };
  if (typeof window === "undefined") return [seed];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [seed];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((rec: VisaPackageRecord) => ({
        ...rec,
        status: rec.status || "DRAFT",
        itinerary: Array.isArray(rec.itinerary) ? rec.itinerary : [],
      }));
    }
    return [seed];
  } catch {
    return [seed];
  }
}

function persistRecords(records: VisaPackageRecord[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore quota errors cleanly
  }
}

const STATUS_BADGE: Record<VisaDocStatus, { label: string; cls: string }> = {
  DRAFT: {
    label: "Draft",
    cls: "bg-slate-100 text-slate-700 border-slate-300",
  },
  SIAP_PENGAJUAN: {
    label: "Siap Pengajuan",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-300",
  },
  DIAJUKAN: {
    label: "Diajukan",
    cls: "bg-blue-50 text-blue-700 border-blue-300",
  },
};

interface VisaPackageInfoModuleProps {
  initialData?: UmrahPackageData;
  hotelMaster?: HotelMasterItem[];
  onSaveData?: (data: UmrahPackageData) => void;
  onToast?: (msg: string) => void;
  onClose?: () => void;
  /** Optional initial tab when mounted via dedicated standalone routes. */
  initialTab?: VisaModuleTab;
  /** Incrementing counter to trigger opening the "Buat Paket Info / Itinerary Baru" form from parent header. */
  openCreateSignal?: number;
  /** Optional preferred tab signal from parent header. */
  openTabSignal?: { tab: VisaModuleTab; seq: number };
}

export function VisaPackageInfoModule({
  initialData,
  hotelMaster,
  onSaveData,
  onToast,
  initialTab = "paket-info",
  openCreateSignal,
  openTabSignal,
}: VisaPackageInfoModuleProps) {
  const [records, setRecords] = useState<VisaPackageRecord[]>(() =>
    loadSavedRecords(initialData)
  );
  const [activeId, setActiveId] = useState<string>(() => {
    const init = loadSavedRecords(initialData);
    return init[0]?.id || "vpkg-alfath-default";
  });
  const [activeTab, setActiveTab] = useState<VisaModuleTab>(initialTab);
  const [splitViewMode, setSplitViewMode] = useState<"split" | "form" | "preview">("split");
  const [waMode, setWaMode] = useState<"paket-info" | "itinerary" | "combined">(
    "paket-info"
  );
  const [showLibrary, setShowLibrary] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [docPrefs, setDocPrefs] = useState<DocTemplatePrefs>(() =>
    loadDocTemplatePrefs()
  );
  const activeTpl = useMemo(
    () => getDocTemplate(docPrefs.templateId),
    [docPrefs.templateId]
  );

  useEffect(() => {
    return subscribeDocTemplatePrefs((incoming) => {
      setDocPrefs((prev) =>
        JSON.stringify(prev) === JSON.stringify(incoming) ? prev : incoming
      );
    });
  }, []);

  // Create New Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createTemplate, setCreateTemplate] = useState<"blank" | "umroh9" | "alfath13">("umroh9");
  const [createName, setCreateName] = useState("");
  const [createStartDate, setCreateStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [createDays, setCreateDays] = useState(9);
  const [createPax, setCreatePax] = useState(25);
  const [createOrigin, setCreateOrigin] = useState("SUB (Surabaya)");
  const [createVisaProvider, setCreateVisaProvider] = useState("Muasasah / Kedutaan Arab Saudi");
  const [createTargetTab, setCreateTargetTab] = useState<"form-paket" | "form-itinerary">("form-paket");

  // Batch selection for saved package library table
  const librarySel = useTableSelection<string>();

  // Sync signals from parent Visa page header
  useEffect(() => {
    if (openCreateSignal && openCreateSignal > 0) {
      setCreateOpen(true);
    }
  }, [openCreateSignal]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (openTabSignal && openTabSignal.seq > 0) {
      setActiveTab(openTabSignal.tab);
    }
  }, [openTabSignal]);

  // Persist records whenever updated
  useEffect(() => {
    persistRecords(records);
  }, [records]);

  const activeRecord = useMemo(
    () => records.find((r) => r.id === activeId) || records[0],
    [records, activeId]
  );

  const data = activeRecord.data;
  const itinerary = activeRecord.itinerary;

  const notify = (msg: string) => {
    if (onToast) onToast(msg);
  };

  const patchActiveRecord = (updater: (rec: VisaPackageRecord) => VisaPackageRecord) => {
    setRecords((prev) =>
      prev.map((rec) =>
        rec.id === activeRecord.id
          ? { ...updater(rec), updatedAt: new Date().toISOString() }
          : rec
      )
    );
  };

  const patchData = (updater: (prev: UmrahPackageData) => UmrahPackageData) => {
    patchActiveRecord((rec) => ({ ...rec, data: updater(rec.data) }));
  };

  const patchItinerary = (updater: (prev: DayItineraryItem[]) => DayItineraryItem[]) => {
    patchActiveRecord((rec) => ({ ...rec, itinerary: updater(rec.itinerary) }));
  };

  // --- General / Flight / Hotel / Transport / Worship updaters ---
  const updateGeneral = <K extends keyof GroupGeneralInfo>(
    field: K,
    val: GroupGeneralInfo[K]
  ) => {
    patchData((prev) => {
      const nextGen = { ...prev.general, [field]: val };
      if (field === "adultPax" || field === "childPax" || field === "infantPax") {
        nextGen.totalPax =
          Number(nextGen.adultPax || 0) +
          Number(nextGen.childPax || 0) +
          Number(nextGen.infantPax || 0);
      }
      return { ...prev, general: nextGen };
    });
  };

  const updateFlight = (index: number, patch: Partial<FlightLeg>) => {
    patchData((prev) => {
      const next = [...prev.flights];
      const cur = next[index];
      const updated = { ...cur, ...patch };
      if ((patch.from !== undefined || patch.to !== undefined) && patch.route === undefined) {
        const f = updated.from || "";
        const t = updated.to || "";
        updated.route = f && t ? `${f} - ${t}` : f || t || updated.route;
      }
      next[index] = updated;
      return { ...prev, flights: next };
    });
  };

  const addFlight = () => {
    patchData((prev) => ({
      ...prev,
      flights: [
        ...prev.flights,
        {
          id: `fl-${Date.now()}`,
          type: "transit",
          title: "Penerbangan Tambahan / Transit",
          carrier: "",
          flightNumber: "",
          route: "",
          from: "",
          to: "",
          date: prev.general.startDate,
          etd: "00.00",
          eta: "00.00",
        },
      ],
    }));
  };

  const removeFlight = (index: number) => {
    patchData((prev) => ({
      ...prev,
      flights: prev.flights.filter((_, i) => i !== index),
    }));
  };

  const updateHotel = (index: number, patch: Partial<HotelItem>) => {
    patchData((prev) => {
      const next = [...prev.hotels];
      next[index] = { ...next[index], ...patch };
      return { ...prev, hotels: next };
    });
  };

  const addHotel = () => {
    patchData((prev) => ({
      ...prev,
      hotels: [
        ...prev.hotels,
        {
          id: `ht-${Date.now()}`,
          city: "Makkah / Madinah",
          hotelName: "",
          checkIn: prev.general.startDate,
          checkOut: prev.general.endDate,
          durationNights: 3,
          roomInfo: "Fullboard",
        },
      ],
    }));
  };

  const removeHotel = (index: number) => {
    patchData((prev) => ({
      ...prev,
      hotels: prev.hotels.filter((_, i) => i !== index),
    }));
  };

  const updateTransport = (index: number, patch: Partial<TransportRouteItem>) => {
    patchData((prev) => {
      const next = [...prev.transports];
      const cur = next[index];
      const updated = { ...cur, ...patch };
      if ((patch.from !== undefined || patch.to !== undefined) && patch.routeTitle === undefined) {
        const f = updated.from || "";
        const t = updated.to || "";
        updated.routeTitle = f && t ? `${f} ke ${t}` : f || t || updated.routeTitle;
      }
      next[index] = updated;
      return { ...prev, transports: next };
    });
  };

  const addTransport = () => {
    patchData((prev) => ({
      ...prev,
      transports: [
        ...prev.transports,
        {
          id: `tr-${Date.now()}`,
          date: prev.general.startDate,
          time: "10.00",
          from: "",
          to: "",
          routeTitle: "",
          vehicleType: "Bus AC Pariwisata",
        },
      ],
    }));
  };

  const removeTransport = (index: number) => {
    patchData((prev) => ({
      ...prev,
      transports: prev.transports.filter((_, i) => i !== index),
    }));
  };

  const updateWorship = (index: number, patch: Partial<WorshipMilestone>) => {
    patchData((prev) => {
      const next = [...prev.worships];
      next[index] = { ...next[index], ...patch };
      return { ...prev, worships: next };
    });
  };

  const addWorship = () => {
    patchData((prev) => ({
      ...prev,
      worships: [
        ...prev.worships,
        {
          id: `ws-${Date.now()}`,
          title: "Agenda Ibadah",
          date: prev.general.startDate,
          time: "09.00",
          location: "Masjidil Haram",
          notes: "",
        },
      ],
    }));
  };

  const removeWorship = (index: number) => {
    patchData((prev) => ({
      ...prev,
      worships: prev.worships.filter((_, i) => i !== index),
    }));
  };

  // --- Itinerary updaters ---
  const renumberDays = (items: DayItineraryItem[]) =>
    items.map((item, idx) => ({ ...item, day: idx + 1 }));

  const updateDay = (index: number, patch: Partial<DayItineraryItem>) => {
    patchItinerary((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const addDay = () => {
    patchItinerary((prev) => {
      const dayNum = prev.length + 1;
      const iso = addDaysIso(data.general.startDate, dayNum - 1);
      return [
        ...prev,
        {
          day: dayNum,
          dateStr: formatDateLongId(iso),
          dayName: getDayNameId(iso),
          city: "Makkah / Madinah",
          title: "Agenda Harian Baru",
          activities: ["Shalat berjamaah & kegiatan jamaah"],
          meals: "Sarapan, Makan Siang, Makan Malam",
          highlights: "",
        },
      ];
    });
  };

  const duplicateDay = (index: number) => {
    patchItinerary((prev) => {
      const copy = cloneJson(prev[index]);
      const next = [...prev];
      next.splice(index + 1, 0, copy);
      return renumberDays(next);
    });
  };

  const moveDay = (index: number, dir: -1 | 1) => {
    patchItinerary((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return renumberDays(next);
    });
  };

  const removeDay = (index: number) => {
    patchItinerary((prev) => renumberDays(prev.filter((_, i) => i !== index)));
  };

  const updateActivity = (dayIdx: number, actIdx: number, value: string) => {
    patchItinerary((prev) => {
      const next = [...prev];
      const acts = [...next[dayIdx].activities];
      acts[actIdx] = value;
      next[dayIdx] = { ...next[dayIdx], activities: acts };
      return next;
    });
  };

  const addActivity = (dayIdx: number) => {
    patchItinerary((prev) => {
      const next = [...prev];
      next[dayIdx] = {
        ...next[dayIdx],
        activities: [...next[dayIdx].activities, ""],
      };
      return next;
    });
  };

  const removeActivity = (dayIdx: number, actIdx: number) => {
    patchItinerary((prev) => {
      const next = [...prev];
      next[dayIdx] = {
        ...next[dayIdx],
        activities: next[dayIdx].activities.filter((_, i) => i !== actIdx),
      };
      return next;
    });
  };

  const handleRegenerateItinerary = () => {
    const start = data.general.startDate || new Date().toISOString().slice(0, 10);
    const matchDays = data.general.programDuration.match(/\d+/);
    const parsedDays = matchDays ? Number(matchDays[0]) : itinerary.length || 9;
    const medHotel =
      data.hotels.find((h) => h.city.toLowerCase().includes("madinah"))?.hotelName ||
      "Hotel Madinah";
    const makHotel =
      data.hotels.find((h) => h.city.toLowerCase().includes("makkah"))?.hotelName ||
      "Hotel Makkah";
    const depFrom =
      data.flights[0]?.from?.split("(")[0].trim() || "Surabaya";
    const generated = generateAutoItineraryDays(
      start,
      parsedDays,
      depFrom,
      medHotel,
      makHotel
    );
    patchItinerary(() => generated);
    notify(`Itinerary ${generated.length} hari otomatis dibuat dari tanggal berangkat.`);
  };

  // --- Record CRUD ---
  const handleCreateRecord = (e: React.FormEvent) => {
    e.preventDefault();
    const rec = buildRecordFromTemplate(
      createTemplate,
      createName,
      createStartDate,
      createDays,
      createPax,
      createOrigin,
      createVisaProvider
    );
    setRecords((prev) => [rec, ...prev]);
    setActiveId(rec.id);
    setActiveTab(createTargetTab);
    setCreateOpen(false);
    setCreateName("");
    notify(`Dokumen baru "${rec.data.general.agencyOrPackageName}" berhasil dibuat.`);
  };

  const handleDuplicateRecord = (rec: VisaPackageRecord) => {
    const dup: VisaPackageRecord = {
      ...cloneJson(rec),
      id: `vpkg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: new Date().toISOString(),
      status: "DRAFT",
    };
    dup.data.general.agencyOrPackageName = `${rec.data.general.agencyOrPackageName} (Copy)`;
    setRecords((prev) => [dup, ...prev]);
    setActiveId(dup.id);
    notify("Dokumen berhasil diduplikasi.");
  };

  const handleDeleteRecord = (id: string) => {
    if (records.length <= 1) {
      notify("Minimal harus ada satu dokumen paket info tersimpan.");
      return;
    }
    const next = records.filter((r) => r.id !== id);
    setRecords(next);
    if (activeId === id) {
      setActiveId(next[0].id);
    }
    librarySel.setSelectedIds((prev) => prev.filter((x) => x !== id));
    notify("Dokumen berhasil dihapus.");
  };

  const handleBatchDelete = () => {
    const ids = new Set(librarySel.selectedIds);
    const remaining = records.filter((r) => !ids.has(r.id));
    if (remaining.length === 0) {
      notify("Sisakan minimal satu dokumen tersimpan.");
      return;
    }
    setRecords(remaining);
    if (ids.has(activeId)) setActiveId(remaining[0].id);
    librarySel.clear();
    notify(`${ids.size} dokumen berhasil dihapus.`);
  };

  const handleBatchExportCsv = () => {
    const chosen = records.filter((r) => librarySel.selectedSet.has(r.id));
    downloadBatchCsv(
      `daftar-paket-visa-umroh-${new Date().toISOString().slice(0, 10)}`,
      [
        "No. Referensi",
        "Nama Paket / Grup",
        "Durasi",
        "Tanggal Mulai",
        "Tanggal Selesai",
        "Total Pax",
        "Hari Itinerary",
        "Provider Visa",
        "Status",
      ],
      chosen.map((r) => [
        r.data.general.docRefNumber || "-",
        r.data.general.agencyOrPackageName,
        r.data.general.programDuration,
        r.data.general.startDate,
        r.data.general.endDate,
        r.data.general.totalPax,
        r.itinerary.length,
        r.data.general.visaProvider || "-",
        r.status,
      ])
    );
    notify(`${chosen.length} data paket diexport ke CSV.`);
  };

  const resetToAlfathDefault = () => {
    patchActiveRecord((rec) => ({
      ...rec,
      data: cloneJson(DEFAULT_ALFATH_PACKAGE_DATA),
      itinerary: cloneJson(generate13DaysItinerary()),
      status: "SIAP_PENGAJUAN",
    }));
    notify("Preset Alfath Putra Utama (13 hari) berhasil dimuat ulang.");
  };

  // --- Separate WhatsApp messages ---
  const waPaketText = useMemo(() => generatePaketInfoWhatsAppMessage(data), [data]);
  const waItineraryText = useMemo(
    () => generateItineraryWhatsAppMessage(data, itinerary),
    [data, itinerary]
  );
  const waCombinedText = useMemo(
    () => generateWhatsAppMessage(data, itinerary),
    [data, itinerary]
  );
  const activeWaText =
    waMode === "paket-info"
      ? waPaketText
      : waMode === "itinerary"
      ? waItineraryText
      : waCombinedText;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2200);
    notify("Teks berhasil disalin ke clipboard.");
  };

  // --- Separate Print & Download actions (respecting selected design template & layout) ---
  const renderOpts = useMemo(
    () => ({
      templateId: docPrefs.templateId,
      itineraryLayout: docPrefs.itineraryLayout,
      showWatermark: docPrefs.showWatermark,
      watermarkText: docPrefs.watermarkText,
      showSignature: docPrefs.showSignature,
      fontOverride: docPrefs.fontOverride,
      densityOverride: docPrefs.densityOverride,
    }),
    [
      docPrefs.templateId,
      docPrefs.itineraryLayout,
      docPrefs.showWatermark,
      docPrefs.watermarkText,
      docPrefs.showSignature,
      docPrefs.fontOverride,
      docPrefs.densityOverride,
    ]
  );

  // Live actual HTML documents for real-time split-screen preview
  const livePaketInfoHtml = useMemo(
    () => buildPaketInfoPrintHtml(activeRecord, false, renderOpts),
    [activeRecord, renderOpts]
  );
  const liveItineraryHtml = useMemo(
    () => buildItineraryPrintHtml(activeRecord, false, renderOpts),
    [activeRecord, renderOpts]
  );

  const handlePrintDoc = (kind: "paket-info" | "itinerary") => {
    const html =
      kind === "paket-info"
        ? buildPaketInfoPrintHtml(activeRecord, false, renderOpts)
        : buildItineraryPrintHtml(activeRecord, false, renderOpts);
    const ok = printHtmlDocument(html);
    if (!ok) {
      downloadStandaloneHtml(html, makeVisaDocFilename(activeRecord, kind));
      notify("Print iframe diblokir browser — file HTML siap cetak berhasil diunduh.");
    }
  };

  const handleDownloadDoc = (kind: "paket-info" | "itinerary", format: "doc" | "html") => {
    const html =
      kind === "paket-info"
        ? buildPaketInfoPrintHtml(activeRecord, format === "doc", renderOpts)
        : buildItineraryPrintHtml(activeRecord, format === "doc", renderOpts);
    const base = makeVisaDocFilename(activeRecord, kind);
    if (format === "doc") {
      downloadWordDoc(html, base);
      notify(
        `Dokumen Word (${kind === "paket-info" ? "Paket Info" : "Itinerary"}) berhasil diunduh (.doc).`
      );
    } else {
      downloadStandaloneHtml(html, base);
      notify(
        `Dokumen siap cetak (${kind === "paket-info" ? "Paket Info" : "Itinerary"}) berhasil diunduh (.html).`
      );
    }
  };

  const handleSave = () => {
    persistRecords(records);
    if (onSaveData) onSaveData(data);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2600);
    notify(`"${data.general.agencyOrPackageName}" berhasil disimpan.`);
  };

  const allLibraryIds = records.map((r) => r.id);
  const inputCls =
    "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#002B8F] focus:outline-none";
  const labelCls = "mb-1 block text-[10.5px] font-bold text-slate-600";

  return (
    <div className="panel mb-6 overflow-hidden border border-blue-200 bg-white">
      {/* HEADER BAR */}
      <div
        className="px-4 py-4 text-white sm:px-5"
        style={{
          background: "linear-gradient(135deg, #0f284e 0%, #1e3a8a 100%)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1.5 rounded bg-white/15 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase">
                <Sparkles size={12} className="text-amber-300" />
                <span>Persyaratan Pengajuan Visa Umroh · Dokumen Terpisah</span>
              </div>
              <div className="inline-flex items-center rounded bg-[#F97316]/90 px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-white uppercase">
                Standalone · Tanpa Booking
              </div>
            </div>
            <h2 className="mt-1.5 truncate text-lg font-extrabold text-white">
              {data.general.agencyOrPackageName}
            </h2>
            <p className="mt-0.5 text-xs text-slate-200">
              {data.general.programDuration} · {data.general.startDate} s/d{" "}
              {data.general.endDate} · {data.general.totalPax} Pax ·{" "}
              {itinerary.length} Hari Agenda
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#FF5A00] px-3 py-1.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#e55000]"
            >
              <Plus size={14} />
              <span>Buat Paket Info / Itinerary Baru</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLibrary((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
              title="Tampilkan atau sembunyikan daftar dokumen tersimpan"
            >
              <FolderOpen size={13} />
              <span>Daftar ({records.length})</span>
            </button>

            <button
              type="button"
              onClick={resetToAlfathDefault}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
              title="Muat ulang spesifikasi preset Alfath Putra Utama"
            >
              <RotateCcw size={13} />
              <span>Preset Alfath</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                saveSuccess
                  ? "bg-emerald-500 text-white"
                  : "bg-white text-[#0f284e] hover:bg-slate-100"
              }`}
            >
              {saveSuccess ? <CheckCircle2 size={14} /> : <Check size={14} />}
              <span>{saveSuccess ? "Tersimpan" : "Simpan"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* SAVED DOCUMENTS LIBRARY (with batch checkboxes + minimal icon-only row actions) */}
      {showLibrary && (
        <div className="border-b border-slate-200 bg-slate-50/70">
          <BatchActionBar
            count={librarySel.count}
            totalFiltered={records.length}
            label="dokumen"
            onSelectAll={() => librarySel.toggleAll(allLibraryIds)}
            onExportCsv={handleBatchExportCsv}
            onClear={librarySel.clear}
            extraActions={
              <button
                type="button"
                onClick={handleBatchDelete}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-rose-600"
              >
                <Trash2 size={12} />
                <span>Hapus Terpilih</span>
              </button>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-[10.5px] font-bold tracking-wide text-slate-600 uppercase">
                  <th className="w-9 px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua dokumen paket info"
                      checked={librarySel.areAllSelected(allLibraryIds)}
                      onChange={() => librarySel.toggleAll(allLibraryIds)}
                      className="h-3.5 w-3.5 cursor-pointer accent-[#002B8F]"
                    />
                  </th>
                  <th className="px-2.5 py-2">Nama Paket / Grup</th>
                  <th className="px-2.5 py-2">No. Ref &amp; Periode</th>
                  <th className="px-2.5 py-2 text-center">Pax</th>
                  <th className="px-2.5 py-2 text-center">Agenda</th>
                  <th className="px-2.5 py-2">Status Visa</th>
                  <th className="w-[172px] px-3 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {records.map((rec) => {
                  const isActive = rec.id === activeRecord.id;
                  const st = STATUS_BADGE[rec.status] || STATUS_BADGE.DRAFT;
                  return (
                    <tr
                      key={rec.id}
                      onClick={() => setActiveId(rec.id)}
                      className={`cursor-pointer border-b border-slate-200/80 transition ${
                        isActive ? "bg-blue-50/70" : "bg-white hover:bg-slate-50"
                      }`}
                    >
                      <td
                        className="px-3 py-2 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${rec.data.general.agencyOrPackageName}`}
                          checked={librarySel.isSelected(rec.id)}
                          onChange={() => librarySel.toggle(rec.id)}
                          className="h-3.5 w-3.5 cursor-pointer accent-[#002B8F]"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <div className="flex items-center gap-1.5">
                          {isActive && (
                            <span
                              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#002B8F]"
                              title="Dokumen aktif"
                            />
                          )}
                          <span className="font-bold text-slate-900">
                            {rec.data.general.agencyOrPackageName}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-500">
                          {rec.data.general.programDuration} ·{" "}
                          {rec.data.general.visaProvider || "Provider Visa TBA"}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-[11px] text-slate-700">
                        <div className="font-semibold">
                          {rec.data.general.docRefNumber || "-"}
                        </div>
                        <div className="text-[10.5px] text-slate-500">
                          {rec.data.general.startDate} s/d {rec.data.general.endDate}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-center font-bold text-slate-800">
                        {rec.data.general.totalPax}
                      </td>
                      <td className="px-2.5 py-2 text-center text-[11px] font-semibold text-blue-800">
                        {rec.itinerary.length} hr
                      </td>
                      <td
                        className="px-2.5 py-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={rec.status}
                          aria-label={`Status ${rec.data.general.agencyOrPackageName}`}
                          onChange={(e) => {
                            const nextStatus = e.target.value as VisaDocStatus;
                            setRecords((prev) =>
                              prev.map((item) =>
                                item.id === rec.id
                                  ? { ...item, status: nextStatus, updatedAt: new Date().toISOString() }
                                  : item
                              )
                            );
                          }}
                          className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px] font-bold ${st.cls}`}
                        >
                          <option value="DRAFT">Draft</option>
                          <option value="SIAP_PENGAJUAN">Siap Pengajuan</option>
                          <option value="DIAJUKAN">Diajukan</option>
                        </select>
                      </td>
                      <td
                        className="px-3 py-2 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            className={ROW_ICON_BTN_ACCENT}
                            title="Buka Dokumen Paket Info (Visa)"
                            aria-label="Buka Paket Info"
                            onClick={() => {
                              setActiveId(rec.id);
                              setActiveTab("paket-info");
                            }}
                          >
                            <FileText size={13} />
                          </button>
                          <button
                            type="button"
                            className={ROW_ICON_BTN_SUCCESS}
                            title="Buka Dokumen Itinerary / Agenda"
                            aria-label="Buka Itinerary"
                            onClick={() => {
                              setActiveId(rec.id);
                              setActiveTab("itinerary");
                            }}
                          >
                            <CalendarDays size={13} />
                          </button>
                          <button
                            type="button"
                            className={ROW_ICON_BTN}
                            title="Edit Form Paket & Itinerary"
                            aria-label="Edit Dokumen"
                            onClick={() => {
                              setActiveId(rec.id);
                              setActiveTab("form-paket");
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className={ROW_ICON_BTN}
                            title="Duplikasi Dokumen"
                            aria-label="Duplikasi Dokumen"
                            onClick={() => handleDuplicateRecord(rec)}
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            className={ROW_ICON_BTN_DANGER}
                            title="Hapus Dokumen"
                            aria-label="Hapus Dokumen"
                            onClick={() => handleDeleteRecord(rec.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SEPARATED DOCUMENT NAVIGATION TABS */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-3 pt-2.5 sm:px-5">
        {(
          [
            {
              id: "paket-info" as const,
              label: "01. Paket Info (Doc Visa)",
              icon: Stamp,
            },
            {
              id: "itinerary" as const,
              label: `02. Itinerary Jamaah (${itinerary.length} Hr)`,
              icon: CalendarDays,
            },
            {
              id: "form-paket" as const,
              label: "Form Paket Info",
              icon: FileText,
            },
            {
              id: "form-itinerary" as const,
              label: "Form Itinerary",
              icon: ListChecks,
            },
            {
              id: "whatsapp" as const,
              label: "Format WA",
              icon: MessageSquareText,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-t-md border border-b-0 px-3 py-2 text-xs font-bold transition ${
                active
                  ? "border-slate-300 bg-white text-[#0f284e] shadow-[0_1px_0_0_#fff]"
                  : "border-transparent bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: PAKET INFO (DOKUMEN 01 — TERPISAH DARI ITINERARY) ================= */}
      {activeTab === "paket-info" && (
        <div className="p-4 sm:p-6">
          {/* Action Toolbar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5">
            <div className="text-xs text-blue-950">
              <strong>Dokumen 01 · Paket Info Umroh</strong>{" "}
              <span className="text-slate-600">
                (Terpisah dari jadwal itinerary harian — khusus ringkasan pengajuan Visa)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handlePrintDoc("paket-info")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#0f284e] px-3 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-[#1e3a8a]"
              >
                <Printer size={13} />
                <span>Cetak / PDF Paket Info</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDoc("paket-info", "doc")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-blue-300 bg-white px-3 py-1.5 text-[11.5px] font-bold text-[#0f284e] transition hover:bg-blue-50"
              >
                <FileDown size={13} />
                <span>Unduh .DOC (Word)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDoc("paket-info", "html")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Download size={13} />
                <span>Unduh .HTML</span>
              </button>
              <button
                type="button"
                onClick={() => copyText(waPaketText, "wa-paket")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11.5px] font-bold text-emerald-800 transition hover:bg-emerald-100"
              >
                {copiedKey === "wa-paket" ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedKey === "wa-paket" ? "Disalin" : "Salin WA"}</span>
              </button>
            </div>
          </div>

          {/* Formal Preview Sheet — Paket Info Only */}
          <div className="rounded-lg border border-slate-200 bg-slate-100/75 p-3 sm:p-5">
          <div
            className="relative mx-auto max-w-[960px] overflow-hidden rounded-lg bg-white p-5 shadow-sm sm:p-7"
            style={{
              fontFamily: docPrefs.fontOverride
                ? getDocFontCss(docPrefs.fontOverride, activeTpl.fontCss)
                : activeTpl.fontCss,
              border:
                activeTpl.headerLayout === "framed"
                  ? `3px double ${activeTpl.primary}`
                  : `1px solid ${activeTpl.border}`,
              borderTop:
                activeTpl.id === "modern_a4" ? `4px solid ${activeTpl.accent}` : undefined,
            }}
          >
            {docPrefs.showWatermark && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-[28deg] rounded-xl border-4 px-7 py-2 text-4xl font-black tracking-widest uppercase select-none"
                style={{
                  color: activeTpl.primary,
                  borderColor: activeTpl.primary,
                  opacity: 0.07,
                }}
              >
                {docPrefs.watermarkText || "DOKUMEN RESMI"}
              </div>
            )}
            {/* Letterhead */}
            <div
              className="relative z-10 flex flex-wrap items-start justify-between gap-3 rounded px-3 py-3"
              style={{
                background:
                  activeTpl.headerLayout === "banner"
                    ? activeTpl.primary
                    : activeTpl.headerLayout === "ribbon" ||
                      activeTpl.headerLayout === "framed" ||
                      activeTpl.headerLayout === "compact_strip"
                    ? activeTpl.softBg
                    : "transparent",
                color: activeTpl.headerLayout === "banner" ? "#ffffff" : "#0f172a",
                borderTop:
                  activeTpl.headerLayout === "ribbon"
                    ? `4px solid ${activeTpl.accent}`
                    : "none",
                borderLeft:
                  activeTpl.headerLayout === "compact_strip"
                    ? `5px solid ${activeTpl.primary}`
                    : "none",
                borderBottom:
                  activeTpl.headerLayout === "banner"
                    ? `4px solid ${activeTpl.accent}`
                    : activeTpl.headerLayout === "framed"
                    ? `3px double ${activeTpl.primary}`
                    : activeTpl.headerLayout === "minimal_rule"
                    ? `1.5px solid ${activeTpl.primary}`
                    : `2.5px solid ${activeTpl.primary}`,
              }}
            >
              <div>
                <div
                  className="text-[10px] font-extrabold tracking-widest uppercase"
                  style={{
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#e2e8f0"
                        : activeTpl.accent,
                  }}
                >
                  Dokumen Persyaratan Pengajuan Visa Umroh
                </div>
                <h3
                  className="mt-0.5 text-xl font-extrabold"
                  style={{
                    fontFamily: activeTpl.headingFontCss,
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#ffffff"
                        : activeTpl.primary,
                  }}
                >
                  {data.general.ppiuName || "PT TAMIMA TRAVEL & UMROH OPERATIONS"}
                </h3>
                <div
                  className="text-xs"
                  style={{
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#e2e8f0"
                        : activeTpl.textMuted,
                  }}
                >
                  No. Izin PPIU / SK Kemenag:{" "}
                  <strong>{data.general.ppiuLicenseNo || "-"}</strong>
                </div>
              </div>
              <div
                className="text-left text-xs sm:text-right"
                style={{
                  color:
                    activeTpl.headerLayout === "banner"
                      ? "#f1f5f9"
                      : activeTpl.textMuted,
                }}
              >
                <div
                  className="font-extrabold"
                  style={{
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#ffffff"
                        : activeTpl.primary,
                  }}
                >
                  DOKUMEN 01 · PAKET INFO
                </div>
                <div>
                  No. Ref: <strong>{data.general.docRefNumber || "-"}</strong>
                </div>
                <div>Tgl. Dokumen: {data.general.submissionDate || "-"}</div>
                <div>
                  Provider Visa: <strong>{data.general.visaProvider || "-"}</strong>
                </div>
              </div>
            </div>

            {/* Summary KPI Band */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[10px] font-bold text-slate-500 uppercase">
                  Paket / Grup
                </div>
                <div className="mt-0.5 text-xs font-extrabold text-slate-900">
                  {data.general.agencyOrPackageName}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[10px] font-bold text-slate-500 uppercase">
                  Durasi &amp; Periode
                </div>
                <div className="mt-0.5 text-xs font-extrabold text-slate-900">
                  {data.general.programDuration}
                </div>
                <div className="text-[10.5px] text-slate-600">
                  {data.general.startDate} s/d {data.general.endDate}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 uppercase">
                  <Users size={11} />
                  <span>Jumlah Jamaah</span>
                </div>
                <div className="mt-0.5 text-xs font-extrabold text-[#0f284e]">
                  {data.general.totalPax} Pax
                </div>
                <div className="text-[10.5px] text-slate-600">
                  D:{data.general.adultPax} · A:{data.general.childPax} · B:
                  {data.general.infantPax}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[10px] font-bold text-slate-500 uppercase">
                  Pembimbing / TL
                </div>
                <div className="mt-0.5 text-xs font-extrabold text-slate-900">
                  {data.general.tourLeaderName || "-"}
                </div>
                <div className="text-[10.5px] text-slate-600">
                  {data.general.muthawwifName || "-"}
                </div>
              </div>
            </div>

            {/* Flights */}
            <div className="mt-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                  <Plane size={15} className="text-blue-700" />
                  <span>1. Jadwal Penerbangan (Flight Schedule)</span>
                </h4>
                <TableExportButton
                  size="xs"
                  disabled={!data.flights.length}
                  getData={() => ({
                    filename: makeVisaDocFilename(activeRecord, "paket-info") + "-flights",
                    sheetName: "Penerbangan",
                    title: `Jadwal Penerbangan - ${data.general.agencyOrPackageName}`,
                    headers: ["Arah", "Maskapai", "No. Flight", "Start", "End", "Tanggal", "ETD", "ETA", "Catatan"],
                    rows: data.flights.map((f) => [
                      f.type,
                      f.carrier,
                      f.flightNumber,
                      f.from || f.route,
                      f.to || "",
                      f.date,
                      f.etd,
                      f.eta,
                      f.notes || "",
                    ]),
                  })}
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-[#0f284e] text-white">
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Arah</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Maskapai / No.</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Start (Asal)</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">End (Tujuan)</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Tanggal</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">ETD / ETA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.flights.map((fl, i) => (
                      <tr key={fl.id} className={i % 2 === 0 ? "bg-white" : "bg-slate-50"}>
                        <td className="border border-slate-200 px-2.5 py-1.5 font-bold capitalize">
                          {fl.type === "departure" ? "Berangkat" : fl.type === "return" ? "Pulang" : "Transit"}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5">
                          <div className="font-bold text-slate-900">{fl.carrier || "-"}</div>
                          <div className="text-[10.5px] text-slate-500">{fl.flightNumber || "-"}</div>
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 font-bold text-blue-900">
                          {fl.from || fl.route}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 font-bold text-emerald-800">
                          {fl.to || "-"}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5">{fl.date}</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-[11px]">
                          ETD <strong>{fl.etd}</strong> · ETA <strong>{fl.eta}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Hotels */}
            <div className="mt-5">
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                <Hotel size={15} className="text-amber-600" />
                <span>2. Akomodasi &amp; Hotel</span>
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-[#0f284e] text-white">
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Kota</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Nama Hotel</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Check In</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Check Out</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5 text-center">Malam</th>
                      <th className="border border-[#0f284e] px-2.5 py-1.5">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.hotels.map((ht, i) => (
                      <tr key={ht.id} className={i % 2 === 0 ? "bg-white" : "bg-slate-50"}>
                        <td className="border border-slate-200 px-2.5 py-1.5 font-bold">{ht.city}</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 font-extrabold text-[#0f284e]">
                          {ht.hotelName || "-"}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5">{ht.checkIn}</td>
                        <td className="border border-slate-200 px-2.5 py-1.5">{ht.checkOut}</td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-center font-bold">
                          {ht.durationNights}
                        </td>
                        <td className="border border-slate-200 px-2.5 py-1.5 text-[11px] text-slate-600">
                          {ht.roomInfo || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Transports & Worships */}
            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                    <BusFront size={15} className="text-purple-700" />
                    <span>3. Rute Transportasi</span>
                  </h4>
                  <TableExportButton
                    size="xs"
                    disabled={!data.transports.length}
                    getData={() => ({
                      filename: makeVisaDocFilename(activeRecord, "paket-info") + "-transport",
                      sheetName: "Transportasi",
                      title: `Rute Transportasi - ${data.general.agencyOrPackageName}`,
                      headers: ["Tanggal", "Jam", "Start", "End", "Armada", "Catatan"],
                      rows: data.transports.map((t) => [
                        t.date,
                        t.time,
                        t.from,
                        t.to,
                        t.vehicleType || "-",
                        t.notes || "-",
                      ]),
                    })}
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[11.5px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700">
                        <th className="border border-slate-200 px-2 py-1.5">Tgl / Jam</th>
                        <th className="border border-slate-200 px-2 py-1.5">Start</th>
                        <th className="border border-slate-200 px-1 py-1.5 text-center" />
                        <th className="border border-slate-200 px-2 py-1.5">End</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.transports.map((t) => (
                        <tr key={t.id}>
                          <td className="border border-slate-200 px-2 py-1.5">
                            <div className="font-bold">{t.date}</div>
                            <div className="text-[10px] text-slate-500">Pkl {t.time}</div>
                          </td>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-blue-900">
                            {t.from}
                          </td>
                          <td className="border border-slate-200 px-1 py-1.5 text-center text-slate-400">
                            <ArrowRight size={12} className="inline" />
                          </td>
                          <td className="border border-slate-200 px-2 py-1.5 font-bold text-emerald-800">
                            {t.to}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                  <Landmark size={15} className="text-emerald-700" />
                  <span>4. Jadwal Ibadah Utama</span>
                </h4>
                <div className="flex flex-col gap-2">
                  {data.worships.map((w) => (
                    <div
                      key={w.id}
                      className="rounded-md border border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/70 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <strong className="text-emerald-950">{w.title}</strong>
                        <span className="text-[10.5px] font-semibold text-emerald-800">
                          {w.date} · {w.time}
                        </span>
                      </div>
                      <div className="text-[11px] text-emerald-900/90">
                        {w.location ? `${w.location} — ` : ""}
                        {w.notes}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {data.general.notes && (
              <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <strong>Catatan Pengajuan Visa:</strong> {data.general.notes}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-slate-300 pt-3 text-[11px] text-slate-600">
              <span>
                Lampiran terpisah: <strong>Dokumen 02 — Itinerary Harian ({itinerary.length} Hari)</strong>
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("itinerary")}
                className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#0f284e] hover:underline"
              >
                <span>Buka Dokumen Itinerary</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: ITINERARY / JADWAL AGENDA JAMAAH (DOKUMEN 02 — TERPISAH) ================= */}
      {activeTab === "itinerary" && (
        <div className="p-4 sm:p-6">
          {/* Action Toolbar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
            <div className="text-xs text-emerald-950">
              <strong>Dokumen 02 · Itinerary / Jadwal Agenda Jamaah</strong>{" "}
              <span className="text-slate-600">
                ({itinerary.length} hari terpisah dari tabel ringkasan Paket Info)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handlePrintDoc("itinerary")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-emerald-800 px-3 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-emerald-900"
              >
                <Printer size={13} />
                <span>Cetak / PDF Itinerary</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDoc("itinerary", "doc")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-[11.5px] font-bold text-emerald-900 transition hover:bg-emerald-50"
              >
                <FileDown size={13} />
                <span>Unduh .DOC (Word)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDoc("itinerary", "html")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Download size={13} />
                <span>Unduh .HTML</span>
              </button>
              <TableExportButton
                size="xs"
                disabled={!itinerary.length}
                getData={() => ({
                  filename: makeVisaDocFilename(activeRecord, "itinerary"),
                  sheetName: "Itinerary Jamaah",
                  title: `Itinerary Harian - ${data.general.agencyOrPackageName}`,
                  headers: ["Hari", "Nama Hari", "Tanggal", "Kota / Rute", "Judul Agenda", "Kegiatan", "Konsumsi", "Highlight"],
                  rows: itinerary.map((it) => [
                    `Hari ${it.day}`,
                    it.dayName,
                    it.dateStr,
                    it.city,
                    it.title,
                    it.activities.join(" | "),
                    it.meals,
                    it.highlights || "",
                  ]),
                })}
              />
              <button
                type="button"
                onClick={() => copyText(waItineraryText, "wa-itinerary")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11.5px] font-bold text-emerald-800 transition hover:bg-emerald-100"
              >
                {copiedKey === "wa-itinerary" ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedKey === "wa-itinerary" ? "Disalin" : "Salin WA"}</span>
              </button>
            </div>
          </div>

          {/* Formal Preview Sheet — Itinerary Only */}
          <div className="rounded-lg border border-slate-200 bg-slate-100/75 p-3 sm:p-5">
          <div
            className="relative mx-auto max-w-[960px] overflow-hidden rounded-lg bg-white p-5 shadow-sm sm:p-7"
            style={{
              fontFamily: docPrefs.fontOverride
                ? getDocFontCss(docPrefs.fontOverride, activeTpl.fontCss)
                : activeTpl.fontCss,
              border:
                activeTpl.headerLayout === "framed"
                  ? `3px double ${activeTpl.primary}`
                  : `1px solid ${activeTpl.border}`,
              borderTop:
                activeTpl.id === "modern_a4" ? `4px solid ${activeTpl.accent}` : undefined,
            }}
          >
            {docPrefs.showWatermark && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-[28deg] rounded-xl border-4 px-7 py-2 text-4xl font-black tracking-widest uppercase select-none"
                style={{
                  color: activeTpl.primary,
                  borderColor: activeTpl.primary,
                  opacity: 0.07,
                }}
              >
                {docPrefs.watermarkText || "DOKUMEN RESMI"}
              </div>
            )}
            <div
              className="relative z-10 flex flex-wrap items-start justify-between gap-3 rounded px-3 py-3"
              style={{
                background:
                  activeTpl.headerLayout === "banner"
                    ? activeTpl.primary
                    : activeTpl.headerLayout === "ribbon" ||
                      activeTpl.headerLayout === "framed" ||
                      activeTpl.headerLayout === "compact_strip"
                    ? activeTpl.softBg
                    : "transparent",
                color: activeTpl.headerLayout === "banner" ? "#ffffff" : "#0f172a",
                borderTop:
                  activeTpl.headerLayout === "ribbon"
                    ? `4px solid ${activeTpl.accent}`
                    : "none",
                borderLeft:
                  activeTpl.headerLayout === "compact_strip"
                    ? `5px solid ${activeTpl.primary}`
                    : "none",
                borderBottom:
                  activeTpl.headerLayout === "banner"
                    ? `4px solid ${activeTpl.accent}`
                    : activeTpl.headerLayout === "framed"
                    ? `3px double ${activeTpl.primary}`
                    : activeTpl.headerLayout === "minimal_rule"
                    ? `1.5px solid ${activeTpl.primary}`
                    : `2.5px solid ${activeTpl.primary}`,
              }}
            >
              <div>
                <div
                  className="text-[10px] font-extrabold tracking-widest uppercase"
                  style={{
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#e2e8f0"
                        : activeTpl.accent,
                  }}
                >
                  Lampiran Pengajuan Visa Umroh ·{" "}
                  {docPrefs.itineraryLayout === "table"
                    ? "Format Tabel"
                    : docPrefs.itineraryLayout === "timeline"
                    ? "Format Timeline"
                    : "Format Kartu"}
                </div>
                <h3
                  className="mt-0.5 text-xl font-extrabold"
                  style={{
                    fontFamily: activeTpl.headingFontCss,
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#ffffff"
                        : activeTpl.primary,
                  }}
                >
                  ITINERARY — {data.general.agencyOrPackageName}
                </h3>
                <div
                  className="text-xs"
                  style={{
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#e2e8f0"
                        : activeTpl.textMuted,
                  }}
                >
                  {data.general.programDuration} · {data.general.startDate} s/d{" "}
                  {data.general.endDate} · {data.general.totalPax} Pax
                </div>
              </div>
              <div
                className="text-left text-xs sm:text-right"
                style={{
                  color:
                    activeTpl.headerLayout === "banner"
                      ? "#f1f5f9"
                      : activeTpl.textMuted,
                }}
              >
                <div
                  className="font-extrabold"
                  style={{
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#ffffff"
                        : activeTpl.primary,
                  }}
                >
                  DOKUMEN 02 · ITINERARY
                </div>
                <div>No. Ref: {data.general.docRefNumber || "-"}</div>
                <button
                  type="button"
                  onClick={() => setActiveTab("form-itinerary")}
                  className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold hover:underline"
                  style={{
                    color:
                      activeTpl.headerLayout === "banner"
                        ? "#fde68a"
                        : activeTpl.primary,
                  }}
                >
                  <Edit3 size={12} />
                  <span>Edit Jadwal Harian</span>
                </button>
              </div>
            </div>

            <div className="relative z-10 mt-4">
              {itinerary.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  Belum ada jadwal agenda harian. Buka tab{" "}
                  <button
                    type="button"
                    onClick={() => setActiveTab("form-itinerary")}
                    className="cursor-pointer font-bold text-[#0f284e] underline"
                  >
                    Form Itinerary
                  </button>{" "}
                  untuk menambah atau membuat otomatis.
                </div>
              ) : docPrefs.itineraryLayout === "table" ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                    <thead>
                      <tr
                        style={{
                          background:
                            activeTpl.tableStyle === "minimal_lines"
                              ? "#ffffff"
                              : activeTpl.primary,
                          color:
                            activeTpl.tableStyle === "minimal_lines"
                              ? activeTpl.primary
                              : "#ffffff",
                        }}
                      >
                        <th className="border px-2 py-1.5 text-center" style={{ borderColor: activeTpl.primary }}>Hari</th>
                        <th className="border px-2 py-1.5" style={{ borderColor: activeTpl.primary }}>Tanggal</th>
                        <th className="border px-2 py-1.5" style={{ borderColor: activeTpl.primary }}>Kota / Rute</th>
                        <th className="border px-2 py-1.5" style={{ borderColor: activeTpl.primary }}>Agenda &amp; Kegiatan</th>
                        <th className="border px-2 py-1.5" style={{ borderColor: activeTpl.primary }}>Konsumsi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itinerary.map((item, i) => (
                        <tr
                          key={item.day}
                          style={{
                            background: i % 2 === 0 ? "#ffffff" : activeTpl.softBg,
                          }}
                        >
                          <td className="border px-2 py-1.5 text-center font-extrabold" style={{ borderColor: activeTpl.border, color: activeTpl.primary }}>
                            H{item.day}
                          </td>
                          <td className="border px-2 py-1.5 whitespace-nowrap" style={{ borderColor: activeTpl.border }}>
                            <strong>{item.dayName}</strong>
                            <div className="text-[10.5px] text-slate-600">{item.dateStr}</div>
                          </td>
                          <td className="border px-2 py-1.5 font-semibold" style={{ borderColor: activeTpl.border }}>
                            {item.city}
                          </td>
                          <td className="border px-2 py-1.5" style={{ borderColor: activeTpl.border }}>
                            <div className="font-bold text-slate-900">{item.title}</div>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-700">
                              {item.activities
                                .filter((a) => a.trim().length > 0)
                                .map((act, idx) => (
                                  <li key={idx}>{act}</li>
                                ))}
                            </ul>
                          </td>
                          <td className="border px-2 py-1.5 text-[11px] text-slate-600" style={{ borderColor: activeTpl.border }}>
                            {item.meals || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : docPrefs.itineraryLayout === "timeline" ? (
                <div className="space-y-3 pl-1">
                  {itinerary.map((item) => (
                    <div
                      key={item.day}
                      className="border-l-2 pl-4"
                      style={{ borderColor: activeTpl.accent }}
                    >
                      <span
                        className="inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold text-white"
                        style={{ background: activeTpl.primary }}
                      >
                        HARI {item.day} · {item.dayName}, {item.dateStr}
                      </span>
                      <div
                        className="mt-1 text-sm font-extrabold"
                        style={{
                          fontFamily: activeTpl.headingFontCss,
                          color: activeTpl.primary,
                        }}
                      >
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Lokasi: <strong>{item.city}</strong> · Konsumsi:{" "}
                        {item.meals || "-"}
                        {item.highlights ? ` · ★ ${item.highlights}` : ""}
                      </div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-700">
                        {item.activities
                          .filter((a) => a.trim().length > 0)
                          .map((act, idx) => (
                            <li key={idx}>{act}</li>
                          ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {itinerary.map((item) => (
                    <div
                      key={item.day}
                      className="rounded-lg bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                      style={{
                        border: `1px solid ${activeTpl.border}`,
                        borderLeft: `4px solid ${activeTpl.primary}`,
                      }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5">
                          <span
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-extrabold text-white"
                            style={{ background: activeTpl.primary }}
                          >
                            H{item.day}
                          </span>
                          <div>
                            <div
                              className="text-sm font-bold text-slate-900"
                              style={{ fontFamily: activeTpl.headingFontCss }}
                            >
                              {item.dayName}, {item.dateStr} · {item.title}
                            </div>
                            <div className="text-[11px] text-slate-600">
                              Lokasi: <strong>{item.city}</strong> · Konsumsi:{" "}
                              {item.meals || "-"}
                            </div>
                          </div>
                        </div>
                        {item.highlights && (
                          <span
                            className="rounded px-2 py-0.5 text-[10.5px] font-bold"
                            style={{
                              background: activeTpl.softBg,
                              color: activeTpl.primary,
                              border: `1px solid ${activeTpl.border}`,
                            }}
                          >
                            {item.highlights}
                          </span>
                        )}
                      </div>
                      <ul className="mt-2 ml-10 list-disc space-y-1 text-xs text-slate-700">
                        {item.activities
                          .filter((a) => a.trim().length > 0)
                          .map((act, idx) => (
                            <li key={idx}>{act}</li>
                          ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              className="relative z-10 mt-4 rounded-md px-3 py-2 text-[11px]"
              style={{
                background: activeTpl.softBg,
                border: `1px solid ${activeTpl.border}`,
                borderLeft: `4px solid ${activeTpl.accent}`,
                color: "#334155",
              }}
            >
              Jadwal di atas dapat menyesuaikan kondisi lapangan, maskapai penerbangan, serta persetujuan Tasreh resmi Muasasah / Aplikasi Nusuk untuk Ziarah Raudhah.
            </div>
          </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: FORM PAKET INFO (LIVE SPLIT VIEW) ================= */}
      {activeTab === "form-paket" && (
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/50 px-3.5 py-2.5">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Form Paket Info &amp; Data Persyaratan Visa
              </h3>
              <p className="text-[11px] text-slate-600">
                Standalone (tanpa terikat booking) — setiap perubahan langsung tampil pada hasil dokumen aktual di sisi kanan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "split", label: "Split Live" },
                    { id: "form", label: "Fokus Form" },
                    { id: "preview", label: "Fokus Hasil" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSplitViewMode(m.id)}
                    className={`cursor-pointer rounded px-2.5 py-1 transition ${
                      splitViewMode === m.id
                        ? "bg-[#0F172A] text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={handleSave} className="btn btn-primary text-xs">
                <Check size={14} /> Simpan
              </button>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 gap-4 ${
              splitViewMode === "split" ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""
            }`}
          >
            {/* LEFT: INPUT FORM */}
            <div className={`min-w-0 space-y-4 ${splitViewMode === "preview" ? "hidden" : ""}`}>

          {/* Visa Submission Metadata */}
          <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-4">
            <h4 className="mb-3 flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
              <Stamp size={14} />
              <span>[1] Identitas Dokumen Pengajuan Visa Umroh</span>
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className={labelCls}>Nama Biro Travel / PPIU</label>
                <input
                  type="text"
                  value={data.general.ppiuName || ""}
                  onChange={(e) => updateGeneral("ppiuName", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>No. Izin PPIU / SK Kemenag</label>
                <input
                  type="text"
                  value={data.general.ppiuLicenseNo || ""}
                  onChange={(e) => updateGeneral("ppiuLicenseNo", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Nomor Referensi / Surat</label>
                <input
                  type="text"
                  value={data.general.docRefNumber || ""}
                  onChange={(e) => updateGeneral("docRefNumber", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Tanggal Dokumen</label>
                <input
                  type="date"
                  value={data.general.submissionDate || ""}
                  onChange={(e) => updateGeneral("submissionDate", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Provider Visa / Muasasah</label>
                <input
                  type="text"
                  value={data.general.visaProvider || ""}
                  onChange={(e) => updateGeneral("visaProvider", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Negara Tujuan</label>
                <input
                  type="text"
                  value={data.general.destinationCountry || ""}
                  onChange={(e) => updateGeneral("destinationCountry", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Kota Penerbitan</label>
                <input
                  type="text"
                  value={data.general.embassyCity || ""}
                  onChange={(e) => updateGeneral("embassyCity", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Penandatangan</label>
                <input
                  type="text"
                  value={data.general.signerName || ""}
                  onChange={(e) => updateGeneral("signerName", e.target.value)}
                  placeholder="Nama Direktur / PIC"
                  className={inputCls}
                />
              </div>
            </div>
          </div>

          {/* General Info */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
            <h4 className="mb-3 text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
              [2] Informasi Umum Grup &amp; Jamaah
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className={labelCls}>Nama Agen / Nama Paket</label>
                <input
                  type="text"
                  value={data.general.agencyOrPackageName}
                  onChange={(e) => updateGeneral("agencyOrPackageName", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Durasi Program</label>
                <input
                  type="text"
                  value={data.general.programDuration}
                  onChange={(e) => updateGeneral("programDuration", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Total Pax (Otomatis)</label>
                <input
                  type="text"
                  readOnly
                  value={`${data.general.totalPax} Pax`}
                  className={`${inputCls} bg-slate-200 font-bold`}
                />
              </div>
              <div>
                <label className={labelCls}>Tanggal Berangkat</label>
                <input
                  type="date"
                  value={data.general.startDate}
                  onChange={(e) => updateGeneral("startDate", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Tanggal Pulang</label>
                <input
                  type="date"
                  value={data.general.endDate}
                  onChange={(e) => updateGeneral("endDate", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Dewasa / Anak / Bayi</label>
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="number"
                    min={0}
                    title="Dewasa"
                    value={data.general.adultPax}
                    onChange={(e) => updateGeneral("adultPax", Number(e.target.value) || 0)}
                    className={inputCls}
                  />
                  <input
                    type="number"
                    min={0}
                    title="Anak"
                    value={data.general.childPax}
                    onChange={(e) => updateGeneral("childPax", Number(e.target.value) || 0)}
                    className={inputCls}
                  />
                  <input
                    type="number"
                    min={0}
                    title="Bayi"
                    value={data.general.infantPax}
                    onChange={(e) => updateGeneral("infantPax", Number(e.target.value) || 0)}
                    className={inputCls}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Tour Leader</label>
                <input
                  type="text"
                  value={data.general.tourLeaderName || ""}
                  onChange={(e) => updateGeneral("tourLeaderName", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Telepon Tour Leader</label>
                <input
                  type="text"
                  value={data.general.tourLeaderPhone || ""}
                  onChange={(e) => updateGeneral("tourLeaderPhone", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Muthawwif</label>
                <input
                  type="text"
                  value={data.general.muthawwifName || ""}
                  onChange={(e) => updateGeneral("muthawwifName", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Kontak Darurat</label>
                <input
                  type="text"
                  value={data.general.emergencyContact || ""}
                  onChange={(e) => updateGeneral("emergencyContact", e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className={labelCls}>Catatan Pengajuan Visa</label>
                <textarea
                  rows={2}
                  value={data.general.notes || ""}
                  onChange={(e) => updateGeneral("notes", e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
          </div>

          {/* Flights */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                [3] Jadwal Penerbangan
              </h4>
              <button
                type="button"
                onClick={addFlight}
                className="btn btn-outline h-7 px-2.5 text-[11px]"
              >
                <Plus size={13} /> Tambah Flight
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {data.flights.map((fl, idx) => (
                <div key={fl.id} className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <select
                      value={fl.type}
                      onChange={(e) =>
                        updateFlight(idx, { type: e.target.value as FlightLeg["type"] })
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold"
                    >
                      <option value="departure">Berangkat</option>
                      <option value="transit">Transit</option>
                      <option value="return">Pulang</option>
                    </select>
                    <button
                      type="button"
                      className={ROW_ICON_BTN_DANGER}
                      disabled={data.flights.length <= 1}
                      onClick={() => removeFlight(idx)}
                      title="Hapus penerbangan"
                      aria-label="Hapus penerbangan"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls}>Maskapai</label>
                      <input
                        type="text"
                        value={fl.carrier}
                        onChange={(e) => updateFlight(idx, { carrier: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>No. Flight</label>
                      <input
                        type="text"
                        value={fl.flightNumber}
                        onChange={(e) => updateFlight(idx, { flightNumber: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Start (Origin)</label>
                      <input
                        type="text"
                        value={fl.from || ""}
                        onChange={(e) => updateFlight(idx, { from: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>End (Destination)</label>
                      <input
                        type="text"
                        value={fl.to || ""}
                        onChange={(e) => updateFlight(idx, { to: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Tanggal</label>
                      <input
                        type="date"
                        value={fl.date}
                        onChange={(e) => updateFlight(idx, { date: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className={labelCls}>ETD</label>
                        <input
                          type="text"
                          value={fl.etd}
                          onChange={(e) => updateFlight(idx, { etd: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>ETA</label>
                        <input
                          type="text"
                          value={fl.eta}
                          onChange={(e) => updateFlight(idx, { eta: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Hotels */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                [4] Akomodasi &amp; Hotel
              </h4>
              <button
                type="button"
                onClick={addHotel}
                className="btn btn-outline h-7 px-2.5 text-[11px]"
              >
                <Plus size={13} /> Tambah Hotel
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {data.hotels.map((ht, idx) => (
                <div key={ht.id} className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={ht.city}
                      onChange={(e) => updateHotel(idx, { city: e.target.value })}
                      className="w-44 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-bold"
                    />
                    <button
                      type="button"
                      className={ROW_ICON_BTN_DANGER}
                      disabled={data.hotels.length <= 1}
                      onClick={() => removeHotel(idx)}
                      title="Hapus hotel"
                      aria-label="Hapus hotel"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <label className={labelCls}>Nama Hotel</label>
                      <HotelAutocomplete
                        value={ht.hotelName}
                        cityHint={ht.city}
                        hotels={hotelMaster}
                        ariaLabel={`Nama Hotel ${ht.city}`}
                        placeholder={`Ketik atau pilih hotel ${ht.city}...`}
                        onChange={(val) => updateHotel(idx, { hotelName: val })}
                        style={{
                          padding: "5px 8px",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          fontSize: "12px",
                          fontWeight: 700,
                        }}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Check In</label>
                      <input
                        type="date"
                        value={ht.checkIn}
                        onChange={(e) => updateHotel(idx, { checkIn: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Check Out</label>
                      <input
                        type="date"
                        value={ht.checkOut}
                        onChange={(e) => updateHotel(idx, { checkOut: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Durasi Malam</label>
                      <input
                        type="number"
                        min={1}
                        value={ht.durationNights}
                        onChange={(e) =>
                          updateHotel(idx, { durationNights: Number(e.target.value) || 1 })
                        }
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Keterangan</label>
                      <input
                        type="text"
                        value={ht.roomInfo || ""}
                        onChange={(e) => updateHotel(idx, { roomInfo: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Transports */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                [5] Rute Transportasi &amp; City Tour
              </h4>
              <button
                type="button"
                onClick={addTransport}
                className="btn btn-outline h-7 px-2.5 text-[11px]"
              >
                <Plus size={13} /> Tambah Rute
              </button>
            </div>
            <div className="space-y-2">
              {data.transports.map((tr, idx) => (
                <div
                  key={tr.id}
                  className="grid grid-cols-1 items-center gap-2 rounded-md border border-slate-200 bg-white p-2 sm:grid-cols-[120px_70px_1fr_1fr_1fr_auto]"
                >
                  <input
                    type="date"
                    value={tr.date}
                    onChange={(e) => updateTransport(idx, { date: e.target.value })}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={tr.time}
                    placeholder="19.00"
                    onChange={(e) => updateTransport(idx, { time: e.target.value })}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={tr.from}
                    placeholder="Start"
                    onChange={(e) => updateTransport(idx, { from: e.target.value })}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={tr.to}
                    placeholder="End"
                    onChange={(e) => updateTransport(idx, { to: e.target.value })}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={tr.notes || ""}
                    placeholder="Keterangan / Armada"
                    onChange={(e) => updateTransport(idx, { notes: e.target.value })}
                    className={inputCls}
                  />
                  <button
                    type="button"
                    className={ROW_ICON_BTN_DANGER}
                    disabled={data.transports.length <= 1}
                    onClick={() => removeTransport(idx)}
                    title="Hapus rute"
                    aria-label="Hapus rute"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Worships */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold tracking-wide text-[#0f284e] uppercase">
                [6] Jadwal Ibadah Utama
              </h4>
              <button
                type="button"
                onClick={addWorship}
                className="btn btn-outline h-7 px-2.5 text-[11px]"
              >
                <Plus size={13} /> Tambah Jadwal
              </button>
            </div>
            <div className="space-y-2">
              {data.worships.map((ws, idx) => (
                <div
                  key={ws.id}
                  className="grid grid-cols-1 items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/40 p-2 sm:grid-cols-[1.2fr_120px_90px_1.4fr_auto]"
                >
                  <input
                    type="text"
                    value={ws.title}
                    onChange={(e) => updateWorship(idx, { title: e.target.value })}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={ws.date}
                    onChange={(e) => updateWorship(idx, { date: e.target.value })}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={ws.time}
                    onChange={(e) => updateWorship(idx, { time: e.target.value })}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={ws.notes}
                    placeholder="Lokasi / Catatan"
                    onChange={(e) => updateWorship(idx, { notes: e.target.value })}
                    className={inputCls}
                  />
                  <button
                    type="button"
                    className={ROW_ICON_BTN_DANGER}
                    disabled={data.worships.length <= 1}
                    onClick={() => removeWorship(idx)}
                    title="Hapus ibadah"
                    aria-label="Hapus ibadah"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
          </div>

          {/* RIGHT: ACTUAL LIVE DOCUMENT RESULT (PAKET INFO) */}
            <div className={`min-w-0 ${splitViewMode === "form" ? "hidden" : ""}`}>
              <div className="overflow-hidden rounded-lg border border-slate-300 bg-slate-100 shadow-sm xl:sticky xl:top-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 bg-[#0F172A] px-3 py-2 text-white">
                  <div className="flex items-center gap-2 text-[11px] font-bold">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#F97316]" />
                    <span>Hasil Aktual · Paket Info</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handlePrintDoc("paket-info")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#F97316] px-2 py-1 text-[10.5px] font-bold text-white hover:bg-[#ea580c]"
                    >
                      <Printer size={11} /> Cetak / PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadDoc("paket-info", "doc")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/25 bg-white/10 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-white/20"
                    >
                      <FileDown size={11} /> .DOC
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadDoc("paket-info", "html")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/25 bg-white/10 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-white/20"
                    >
                      <Download size={11} /> .HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("paket-info")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/25 bg-white/10 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-white/20"
                    >
                      Penuh
                    </button>
                  </div>
                </div>
                <div className="p-2 sm:p-2.5">
                  <iframe
                    title="Live Preview Paket Info Visa Umroh"
                    sandbox=""
                    srcDoc={livePaketInfoHtml}
                    className="h-[calc(100vh-190px)] min-h-[600px] w-full rounded border border-slate-300 bg-white shadow-inner"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: FORM ITINERARY (LIVE SPLIT VIEW) ================= */}
      {activeTab === "form-itinerary" && (
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Form Itinerary / Jadwal Agenda Harian Jamaah
              </h3>
              <p className="text-[11px] text-slate-600">
                Standalone (tanpa terikat booking) — tambah, edit, atau generate ulang agenda dan lihat hasil cetaknya langsung di kanan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "split", label: "Split Live" },
                    { id: "form", label: "Fokus Form" },
                    { id: "preview", label: "Fokus Hasil" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSplitViewMode(m.id)}
                    className={`cursor-pointer rounded px-2.5 py-1 transition ${
                      splitViewMode === m.id
                        ? "bg-[#0F172A] text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleRegenerateItinerary}
                className="btn btn-outline text-xs"
                title="Buat ulang jadwal harian otomatis dari tanggal berangkat & durasi"
              >
                <Wand2 size={13} /> Generate
              </button>
              <button
                type="button"
                onClick={addDay}
                className="btn btn-outline text-xs"
              >
                <Plus size={13} /> Tambah Hari
              </button>
              <button type="button" onClick={handleSave} className="btn btn-primary text-xs">
                <Check size={13} /> Simpan
              </button>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 gap-4 ${
              splitViewMode === "split" ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""
            }`}
          >
            {/* LEFT: DAY-BY-DAY FORM */}
            <div className={`min-w-0 space-y-3 ${splitViewMode === "preview" ? "hidden" : ""}`}>
            {itinerary.map((item, dayIdx) => (
              <div
                key={`day-edit-${dayIdx}`}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 items-center rounded-md bg-[#0f284e] px-2.5 text-[11px] font-extrabold text-white">
                      Hari ke-{item.day}
                    </span>
                    <span className="text-xs font-semibold text-slate-600">
                      {item.dayName}, {item.dateStr}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      className={ROW_ICON_BTN}
                      disabled={dayIdx === 0}
                      onClick={() => moveDay(dayIdx, -1)}
                      title="Pindah ke atas"
                      aria-label="Pindah hari ke atas"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className={ROW_ICON_BTN}
                      disabled={dayIdx === itinerary.length - 1}
                      onClick={() => moveDay(dayIdx, 1)}
                      title="Pindah ke bawah"
                      aria-label="Pindah hari ke bawah"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className={ROW_ICON_BTN}
                      onClick={() => duplicateDay(dayIdx)}
                      title="Duplikasi hari ini"
                      aria-label="Duplikasi hari"
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className={ROW_ICON_BTN_DANGER}
                      disabled={itinerary.length <= 1}
                      onClick={() => removeDay(dayIdx)}
                      title="Hapus hari ini"
                      aria-label="Hapus hari"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={labelCls}>Hari</label>
                    <input
                      type="text"
                      value={item.dayName}
                      onChange={(e) => updateDay(dayIdx, { dayName: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Tanggal (Teks)</label>
                    <input
                      type="text"
                      value={item.dateStr}
                      onChange={(e) => updateDay(dayIdx, { dateStr: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Kota / Rute</label>
                    <input
                      type="text"
                      value={item.city}
                      onChange={(e) => updateDay(dayIdx, { city: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Judul Agenda Harian</label>
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) => updateDay(dayIdx, { title: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Konsumsi / Meals</label>
                    <input
                      type="text"
                      value={item.meals}
                      onChange={(e) => updateDay(dayIdx, { meals: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Highlight Singkat</label>
                    <input
                      type="text"
                      value={item.highlights || ""}
                      onChange={(e) => updateDay(dayIdx, { highlights: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="mt-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-[10.5px] font-bold text-slate-600">
                      Daftar Kegiatan ({item.activities.length})
                    </label>
                    <button
                      type="button"
                      onClick={() => addActivity(dayIdx)}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-[#0f284e] hover:underline"
                    >
                      <Plus size={12} /> Tambah Poin Kegiatan
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {item.activities.map((act, actIdx) => (
                      <div key={actIdx} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={act}
                          placeholder={`Kegiatan ${actIdx + 1}...`}
                          onChange={(e) => updateActivity(dayIdx, actIdx, e.target.value)}
                          className={inputCls}
                        />
                        <button
                          type="button"
                          className={ROW_ICON_BTN_DANGER}
                          onClick={() => removeActivity(dayIdx, actIdx)}
                          title="Hapus poin kegiatan"
                          aria-label="Hapus poin kegiatan"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
            </div>

            {/* RIGHT: ACTUAL LIVE DOCUMENT RESULT (ITINERARY) */}
            <div className={`min-w-0 ${splitViewMode === "form" ? "hidden" : ""}`}>
              <div className="overflow-hidden rounded-lg border border-slate-300 bg-slate-100 shadow-sm xl:sticky xl:top-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 bg-[#0F172A] px-3 py-2 text-white">
                  <div className="flex items-center gap-2 text-[11px] font-bold">
                    <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
                    <span>Hasil Aktual · Itinerary ({itinerary.length} Hari)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handlePrintDoc("itinerary")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#F97316] px-2 py-1 text-[10.5px] font-bold text-white hover:bg-[#ea580c]"
                    >
                      <Printer size={11} /> Cetak / PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadDoc("itinerary", "doc")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/25 bg-white/10 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-white/20"
                    >
                      <FileDown size={11} /> .DOC
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadDoc("itinerary", "html")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/25 bg-white/10 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-white/20"
                    >
                      <Download size={11} /> .HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("itinerary")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/25 bg-white/10 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-white/20"
                    >
                      Penuh
                    </button>
                  </div>
                </div>
                <div className="p-2 sm:p-2.5">
                  <iframe
                    title="Live Preview Itinerary Jamaah Umroh"
                    sandbox=""
                    srcDoc={liveItineraryHtml}
                    className="h-[calc(100vh-190px)] min-h-[600px] w-full rounded border border-slate-300 bg-white shadow-inner"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 5: FORMAT WA ================= */}
      {activeTab === "whatsapp" && (
        <div className="p-4 sm:p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5 text-xs font-bold">
              {(
                [
                  { id: "paket-info", label: "WA Paket Info" },
                  { id: "itinerary", label: "WA Itinerary" },
                  { id: "combined", label: "WA Gabungan" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setWaMode(opt.id)}
                  className={`cursor-pointer rounded px-2.5 py-1 transition ${
                    waMode === opt.id
                      ? "bg-white text-[#0f284e] shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyText(activeWaText, `wa-${waMode}`)}
                className="btn btn-primary text-xs"
              >
                {copiedKey === `wa-${waMode}` ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedKey === `wa-${waMode}` ? "Disalin" : "Salin Teks WA"}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  openExternalUrlAndroidSafe(
                    `https://api.whatsapp.com/send?text=${encodeURIComponent(activeWaText)}`
                  )
                }
                className="btn btn-outline text-xs"
              >
                <Share2 size={14} />
                <span>Kirim via WhatsApp</span>
              </button>
            </div>
          </div>

          <pre className="max-h-[520px] overflow-auto rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-800">
            {activeWaText}
          </pre>
        </div>
      )}

      {/* ================= MODAL: BUAT PAKET INFO / ITINERARY BARU ================= */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreateRecord}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-extrabold text-[#0f284e]">
                  Buat Paket Info / Itinerary Baru
                </h3>
                <p className="text-[11px] text-slate-500">
                  Isi form ringkas untuk membuat dokumen persyaratan Visa Umroh terpisah.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className={ROW_ICON_BTN}
                aria-label="Tutup form"
                title="Tutup"
              >
                <X size={14} />
              </button>
            </div>

            <div className="space-y-3 px-5 py-4">
              <div>
                <label className={labelCls}>Pilih Template Awal</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "blank", title: "Kosong", sub: "Isi manual" },
                      { id: "umroh9", title: "Umroh 9 Hr", sub: "Auto jadwal" },
                      { id: "alfath13", title: "Alfath 13 Hr", sub: "Preset lengkap" },
                    ] as const
                  ).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setCreateTemplate(tpl.id);
                        if (tpl.id === "umroh9") setCreateDays(9);
                        if (tpl.id === "alfath13") setCreateDays(13);
                      }}
                      className={`cursor-pointer rounded-lg border p-2 text-left transition ${
                        createTemplate === tpl.id
                          ? "border-[#0f284e] bg-blue-50 text-[#0f284e]"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="text-xs font-extrabold">{tpl.title}</div>
                      <div className="text-[10px] text-slate-500">{tpl.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>Nama Paket / Grup Jamaah *</label>
                <input
                  type="text"
                  required
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="Contoh: GRUP UMROH SYAWAL PT MAJU JAYA"
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelCls}>Tanggal Berangkat</label>
                  <input
                    type="date"
                    value={createStartDate}
                    onChange={(e) => setCreateStartDate(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Durasi (Hari)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={createDays}
                    onChange={(e) => setCreateDays(Number(e.target.value) || 9)}
                    className={inputCls}
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className={labelCls}>Jumlah Pax</label>
                  <input
                    type="number"
                    min={1}
                    value={createPax}
                    onChange={(e) => setCreatePax(Number(e.target.value) || 1)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Kota / Bandara Asal</label>
                  <input
                    type="text"
                    value={createOrigin}
                    onChange={(e) => setCreateOrigin(e.target.value)}
                    placeholder="SUB (Surabaya)"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Provider Visa / Muasasah</label>
                  <input
                    type="text"
                    value={createVisaProvider}
                    onChange={(e) => setCreateVisaProvider(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Langsung Buka Form Setelah Dibuat</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateTargetTab("form-paket")}
                    className={`flex-1 cursor-pointer rounded-md border px-3 py-1.5 text-xs font-bold ${
                      createTargetTab === "form-paket"
                        ? "border-[#0f284e] bg-blue-50 text-[#0f284e]"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    <Compass size={12} className="mr-1 inline" />
                    Form Paket Info
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateTargetTab("form-itinerary")}
                    className={`flex-1 cursor-pointer rounded-md border px-3 py-1.5 text-xs font-bold ${
                      createTargetTab === "form-itinerary"
                        ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    <CalendarDays size={12} className="mr-1 inline" />
                    Form Itinerary
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="btn btn-outline text-xs"
              >
                Batal
              </button>
              <button type="submit" className="btn btn-primary text-xs">
                <Plus size={14} />
                <span>Buat Dokumen</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
