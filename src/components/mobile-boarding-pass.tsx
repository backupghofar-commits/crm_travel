"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  ArrowRight,
  BusFront,
  Check,
  Download,
  FileDown,
  Maximize2,
  Plane,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  Sun,
  TrainFront,
  WifiOff,
  X,
} from "lucide-react";
import {
  computeJourneyDuration,
  formatTimeDisplay,
  parseRouteSegments,
  resolveStationEndpoint,
} from "@/lib/hhr-ticket-model";
import {
  downloadBoardingPassPdf,
  downloadBoardingPassPng,
} from "@/lib/mobile-pass-download";
import {
  formatSeatClassLabel,
  formatTripTypeLabel,
} from "@/lib/calc";

/* ==========================================================================
   UNIFIED ROUTE & BOARDING PASS — Airline · Haramain Train · Vehicle · Route
   --------------------------------------------------------------------------
   - Route-first header readable from arm's length (2-stop oversized or multi-stop)
   - Single-row aligned 4-column metadata with micro-labels & tabular numerals
   - Tactile 3D split-flap transition for Gate/Platform/Pickup Bay changes
     (strictly respects prefers-reduced-motion)
   - Genuine scannable ISO QR code generated client-side (offline-ready) OR
     an exact original QR image URL (for extracted HHR tickets — never regenerated)
   - Full-screen brightness-boosted scan modal with Wake Lock & quick dismiss
   - Neutral surface palette with ONE brand accent (#1D4ED8) reserved strictly
     for the active status indicator and single primary CTA.
   ========================================================================== */

export type RoutePassMode = "airline" | "train" | "vehicle" | "route";
export type BoardingPassStatus = "ON_TIME" | "BOARDING" | "GATE_CHANGED" | "CONFIRMED" | "REVIEW";

export interface RoutePassMetaCell {
  label: string;
  value: string;
  /** When true, value renders inside tactile split-flap tiles and animates on change. */
  flap?: boolean;
}

export interface BoardingPassData {
  id: string;
  mode?: RoutePassMode;
  originCode: string;
  originCity?: string;
  originAirport: string;
  destinationCode: string;
  destinationCity?: string;
  destinationAirport: string;
  /** Optional intermediate stops for multi-stop routes (e.g. ["JED", "MAK", "MED", "JED"]). */
  routeStops?: string[];
  /** Service / flight / train / vehicle code shown subtly above the route. */
  flightCode: string;
  /** Airline, rail operator, or fleet name. */
  airline: string;
  cabin: string;
  dateLabel: string;
  departureTime: string;
  arrivalTime: string;
  durationLabel?: string;
  terminal?: string;
  gate: string;
  previousGate?: string;
  boardingTime: string;
  seat: string;
  group: string;
  /** Optional custom 4-cell metadata overriding the default mode labels. */
  metaCells?: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell];
  /** Optional label used for the live change banner (e.g. "Gate", "Platform", "Bay"). */
  flapLabel?: string;
  passengerName: string;
  pnr: string;
  sequence: string;
  status: BoardingPassStatus;
  statusNote: string;
  updatedAt: string;
  /** Client-generated QR string payload (used when qrImageUrl is not supplied). */
  qrPayload: string;
  /** Optional exact pre-existing QR image URL (never regenerated — e.g. original HHR QR). */
  qrImageUrl?: string;
  /** Optional alternate assignment sequence for interactive split-flap demo. */
  gateRotation?: string[];
  /** Optional footer note. */
  footerNote?: string;
}

export const SAMPLE_BOARDING_PASSES: BoardingPassData[] = [
  {
    id: "ai-640-blr-bom",
    mode: "airline",
    originCode: "BLR",
    originCity: "Bengaluru",
    originAirport: "Kempegowda Int'l",
    destinationCode: "BOM",
    destinationCity: "Mumbai",
    destinationAirport: "Chhatrapati Shivaji",
    flightCode: "AI 640",
    airline: "Air India",
    cabin: "Economy",
    dateLabel: "Wed, 23 Dec 2026",
    departureTime: "09:20",
    arrivalTime: "11:10",
    durationLabel: "1h 50m",
    terminal: "T2",
    gate: "A12",
    flapLabel: "Gate",
    boardingTime: "08:35",
    seat: "14A",
    group: "2",
    passengerName: "ARJUN NAIR",
    pnr: "K7M9QX",
    sequence: "042",
    status: "ON_TIME",
    statusNote: "On time · Doors close 09:05",
    updatedAt: "08:12",
    qrPayload: "M1NAIR/ARJUN          EK7M9QX BLRBOMAI 0640 357Y014A0042 100",
    gateRotation: ["A12", "B07", "C14"],
  },
  {
    id: "hhr-101-mak-med",
    mode: "train",
    originCode: "MAK",
    originCity: "Makkah",
    originAirport: "Makkah Station",
    destinationCode: "MED",
    destinationCity: "Madinah",
    destinationAirport: "Madinah Station",
    flightCode: "HHR 101",
    airline: "Haramain High Speed",
    cabin: "Economy",
    dateLabel: "Fri, 25 Dec 2026",
    departureTime: "15:30",
    arrivalTime: "17:50",
    durationLabel: "2h 20m",
    gate: "P03",
    flapLabel: "Platform",
    boardingTime: "15:00",
    seat: "12A",
    group: "C04",
    metaCells: [
      { label: "Platform", value: "P03", flap: true },
      { label: "Depart", value: "15:30" },
      { label: "Coach", value: "04" },
      { label: "Seat", value: "12A" },
    ],
    passengerName: "SALMAN ALFARISI",
    pnr: "3052733E8",
    sequence: "012",
    status: "BOARDING",
    statusNote: "Boarding open · Arrive 15 min prior",
    updatedAt: "15:02",
    qrPayload: "HHR|3052733E8|0031349CE4586703|MAK-MED|2026-12-25|15:30|C04|12A",
    gateRotation: ["P03", "P05", "P02"],
    footerNote: "Economy · Haramain High Speed Railway · Offline copy ready",
  },
  {
    id: "gmc-12-jed-mak",
    mode: "vehicle",
    originCode: "JED",
    originCity: "Jeddah",
    originAirport: "King Abdulaziz Int'l",
    destinationCode: "MAK",
    destinationCity: "Makkah",
    destinationAirport: "Clock Tower District",
    flightCode: "GMC-12",
    airline: "GMC Yukon XL Transfer",
    cabin: "Private Fleet",
    dateLabel: "Sat, 26 Dec 2026",
    departureTime: "14:00",
    arrivalTime: "15:15",
    durationLabel: "1h 15m",
    terminal: "Arrival Hall",
    gate: "B04",
    flapLabel: "Bay",
    boardingTime: "13:45",
    seat: "06",
    group: "01",
    metaCells: [
      { label: "Bay", value: "B04", flap: true },
      { label: "Pickup", value: "14:00" },
      { label: "Units", value: "01" },
      { label: "Pax", value: "06" },
    ],
    passengerName: "TAMIMA GROUP 04",
    pnr: "BK-2026-0049",
    sequence: "V04",
    status: "CONFIRMED",
    statusNote: "Driver assigned · Meet at Arrival Bay B04",
    updatedAt: "13:20",
    qrPayload: "VEH|BK-2026-0049|JED-MAK|2026-12-26|14:00|GMC-YUKON|PAX:6|BAY:B04",
    gateRotation: ["B04", "B09", "A02"],
    footerNote: "Private Fleet · Airport to Hotel Transfer · Offline copy ready",
  },
  {
    id: "bus-08-jed-mak-med-jed",
    mode: "route",
    originCode: "JED",
    originCity: "Jeddah",
    originAirport: "Arrival Zone",
    destinationCode: "JED",
    destinationCity: "Jeddah",
    destinationAirport: "Departure Zone",
    routeStops: ["JED", "MAK", "MED", "JED"],
    flightCode: "BUS-08",
    airline: "Mercedes Coach · Full Loop",
    cabin: "Group Charter",
    dateLabel: "Sun, 27 Dec 2026",
    departureTime: "08:00",
    arrivalTime: "—",
    durationLabel: "Multi-stop",
    gate: "Z02",
    flapLabel: "Zone",
    boardingTime: "07:40",
    seat: "38",
    group: "02",
    metaCells: [
      { label: "Zone", value: "Z02", flap: true },
      { label: "Start", value: "08:00" },
      { label: "Fleet", value: "02" },
      { label: "Pax", value: "38" },
    ],
    passengerName: "ROMBONGAN AL-MADINAH",
    pnr: "BK-2026-0052",
    sequence: "R08",
    status: "ON_TIME",
    statusNote: "On schedule · 4-stop itinerary confirmed",
    updatedAt: "07:15",
    qrPayload: "ROUTE|BK-2026-0052|JED-MAK-MED-JED|2026-12-27|08:00|COACH:2|PAX:38",
    gateRotation: ["Z02", "Z05", "Z01"],
    footerNote: "Group Charter · Multi-stop route voucher · Offline copy ready",
  },
];

/* ---------------------- Helper: Mode metadata & icon --------------------- */

function modeIcon(mode: RoutePassMode, size = 12, className = "") {
  if (mode === "train") return <TrainFront size={size} className={className} />;
  if (mode === "vehicle") return <BusFront size={size} className={className} />;
  if (mode === "route") return <RouteIcon size={size} className={className} />;
  return <Plane size={size} className={className} />;
}

export function inferRoutePassMode(service?: string | null): RoutePassMode {
  const s = String(service ?? "").toLowerCase();
  if (s.includes("haramain") || s.includes("hhr") || s.includes("train") || s.includes("kereta")) return "train";
  if (s.includes("vehicle") || s.includes("armada") || s.includes("bus") || s.includes("transport") || s.includes("car")) return "vehicle";
  if (s.includes("ticket") || s.includes("flight") || s.includes("airline") || s.includes("penerbangan")) return "airline";
  return "route";
}

function defaultMetaCells(pass: BoardingPassData): [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell] {
  if (pass.metaCells) return pass.metaCells;
  const mode = pass.mode ?? "airline";
  if (mode === "train") {
    return [
      { label: "Platform", value: pass.gate, flap: true },
      { label: "Depart", value: pass.boardingTime },
      { label: "Coach", value: pass.group },
      { label: "Seat", value: pass.seat },
    ];
  }
  if (mode === "vehicle") {
    return [
      { label: "Bay", value: pass.gate, flap: true },
      { label: "Pickup", value: pass.boardingTime },
      { label: "Units", value: pass.group },
      { label: "Pax", value: pass.seat },
    ];
  }
  if (mode === "route") {
    return [
      { label: "Zone", value: pass.gate, flap: true },
      { label: "Start", value: pass.boardingTime },
      { label: "Ref", value: pass.group },
      { label: "Pax", value: pass.seat },
    ];
  }
  return [
    { label: "Gate", value: pass.gate, flap: true },
    { label: "Boarding", value: pass.boardingTime },
    { label: "Seat", value: pass.seat },
    { label: "Group", value: pass.group },
  ];
}

function formatShortDate(raw?: string | null): string {
  const s = String(raw ?? "").trim();
  if (!s) return "—";
  const parsed = new Date(s.length === 10 ? `${s}T12:00:00` : s);
  if (Number.isNaN(parsed.getTime())) return s;
  return parsed.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}

/** Converts a live workspace booking with route data into a BoardingPassData item. */
export interface BookingLikeForPass {
  id: number | string;
  reference: string;
  service: string;
  description?: string;
  status?: string;
  invoiceDate?: string;
  clientId?: number | string | null;
  serviceDetails?: Record<string, any> | string | null;
}

function parseServiceDetailsObject(raw: BookingLikeForPass["serviceDetails"]): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === "object" ? raw : {};
}

export function boardingPassFromBooking(
  booking: BookingLikeForPass,
  partyName = "GUEST GROUP"
): BoardingPassData | null {
  const details = parseServiceDetailsObject(booking.serviceDetails);
  const routeRaw = String(details.route || "").trim();
  const segments = parseRouteSegments(routeRaw);
  const mode = inferRoutePassMode(booking.service);
  if (!segments.length && mode !== "airline" && mode !== "train" && mode !== "vehicle") {
    return null;
  }

  const origin = segments[0] ?? resolveStationEndpoint(details.origin || (mode === "train" ? "Makkah" : "Jeddah"));
  const dest =
    segments.length >= 2
      ? segments[segments.length - 1]
      : resolveStationEndpoint(details.destination || (mode === "train" ? "Madinah" : "Makkah"));
  const routeStops = segments.length > 2 ? segments.map((s) => s.code) : undefined;

  const startRaw = String(details.startEta || details.departureDate || booking.invoiceDate || "");
  const endRaw = String(details.endEtd || details.returnDate || "");
  const depTime = formatTimeDisplay(details.departureTime || startRaw);
  const arrTime = formatTimeDisplay(details.arrivalTime || endRaw);
  const duration = computeJourneyDuration(depTime, arrTime) || (routeStops ? `${routeStops.length} stops` : "Direct");

  const qtyPax = String(details.pax || details.quantity || "—");
  const units = String(details.units || details.coach || details.fleetCount || "1");
  const carrier = String(
    details.airline ||
      details.vehicleType ||
      details.trainNumber ||
      booking.service
  ).trim();
  const code = String(
    details.flightNumber ||
      details.trainNumber ||
      details.plateNumber ||
      booking.reference
  ).trim();

  const gateVal = mode === "train" ? "P01" : mode === "vehicle" ? "B01" : mode === "airline" ? "G01" : "Z01";
  const depDisplay = depTime === "—" ? "TBD" : depTime;
  const arrDisplay = arrTime === "—" ? "—" : arrTime;

  const metaCells: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell] =
    mode === "train"
      ? [
          { label: "Platform", value: String(details.platform || gateVal), flap: true },
          { label: "Depart", value: depDisplay },
          { label: "Coach", value: String(details.coach || "—") },
          { label: "Seat/Pax", value: String(details.seat || qtyPax) },
        ]
      : mode === "vehicle"
      ? [
          { label: "Bay", value: String(details.pickupBay || gateVal), flap: true },
          { label: "Pickup", value: depDisplay },
          { label: "Units", value: units },
          { label: "Pax", value: qtyPax },
        ]
      : mode === "airline"
      ? [
          { label: "Gate", value: String(details.gate || gateVal), flap: true },
          { label: "Boarding", value: depDisplay },
          { label: "Seat/Pax", value: String(details.seat || qtyPax) },
          { label: "Group", value: String(details.group || "1") },
        ]
      : [
          { label: "Zone", value: String(details.zone || gateVal), flap: true },
          { label: "Start", value: depDisplay },
          { label: "Units", value: units },
          { label: "Pax", value: qtyPax },
        ];

  const payload = [
    mode.toUpperCase(),
    booking.reference,
    routeStops ? routeStops.join("-") : `${origin.code}-${dest.code}`,
    startRaw.slice(0, 10) || "SCHEDULED",
    depDisplay,
    `PAX:${qtyPax}`,
  ].join("|");

  return {
    id: `bk-${booking.id}`,
    mode,
    originCode: origin.code,
    originCity: origin.name,
    originAirport: origin.subLabel || origin.name,
    destinationCode: dest.code,
    destinationCity: dest.name,
    destinationAirport: dest.subLabel || dest.name,
    routeStops,
    flightCode: code,
    airline: carrier,
    cabin:
      [
        formatSeatClassLabel(details.seatClass) || String(details.class || booking.service),
        formatTripTypeLabel(details.tripType),
      ]
        .filter(Boolean)
        .join(" · "),
    dateLabel: formatShortDate(startRaw || booking.invoiceDate),
    departureTime: depDisplay,
    arrivalTime: arrDisplay,
    durationLabel: duration,
    gate: metaCells[0].value,
    flapLabel: metaCells[0].label,
    boardingTime: metaCells[1].value,
    seat: metaCells[3].value,
    group: metaCells[2].value,
    metaCells,
    passengerName: partyName.toUpperCase(),
    pnr: booking.reference,
    sequence: String(booking.id).padStart(3, "0"),
    status: booking.status === "Confirmed" ? "CONFIRMED" : "ON_TIME",
    statusNote: booking.description || `${booking.service} · Ready for offline verification`,
    updatedAt: "Live",
    qrPayload: payload,
    gateRotation:
      mode === "train"
        ? [metaCells[0].value, "P04", "P02"]
        : mode === "vehicle"
        ? [metaCells[0].value, "B06", "A03"]
        : [metaCells[0].value, "B07", "C14"],
    footerNote: `${booking.service} · ${booking.reference} · Offline copy ready`,
  };
}

/* -------------------------- Reduced-motion hook -------------------------- */

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return reduced;
}

/* -------------------------- Scannable QR Hook ---------------------------- */

function useQrDataUrl(payload: string, enabled: boolean, width = 440): { url: string; failed: boolean } {
  const [state, setState] = useState<{ url: string; failed: boolean }>({ url: "", failed: false });

  useEffect(() => {
    if (!enabled || !payload) {
      setState({ url: "", failed: false });
      return;
    }
    let active = true;
    QRCode.toDataURL(payload, {
      errorCorrectionLevel: "M",
      margin: 4,
      width,
      color: { dark: "#000000", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setState({ url, failed: false });
      })
      .catch(() => {
        if (active) setState({ url: "", failed: true });
      });

    return () => {
      active = false;
    };
  }, [payload, enabled, width]);

  return state;
}

/* ---------------------- Tactile Split-Flap Characters -------------------- */

function SplitFlapChar({
  char,
  prevChar,
  flipKey,
  delayMs,
  sizeClass,
  reducedMotion,
}: {
  char: string;
  prevChar: string;
  flipKey: number;
  delayMs: number;
  sizeClass: string;
  reducedMotion: boolean;
}) {
  const changed = char !== prevChar && flipKey > 0 && !reducedMotion;

  return (
    <span
      className={`mbp-flap-tile rounded-[5px] bg-[#111827] font-mono font-black tracking-normal text-white shadow-[inset_0_-1px_0_rgba(255,255,255,0.08)] ${sizeClass}`}
      aria-hidden="true"
    >
      <span className="mbp-flap-half mbp-flap-half-top">
        <span className="mbp-flap-glyph">{char}</span>
      </span>
      <span className="mbp-flap-half mbp-flap-half-bottom">
        <span className="mbp-flap-glyph">{changed ? prevChar : char}</span>
      </span>
      {changed && (
        <span
          key={`top-${flipKey}`}
          className="mbp-flap-half mbp-flap-half-top mbp-flap-top"
          style={{ animationDelay: `${delayMs}ms` }}
        >
          <span className="mbp-flap-glyph">{prevChar}</span>
        </span>
      )}
      {changed && (
        <span
          key={`bot-${flipKey}`}
          className="mbp-flap-half mbp-flap-half-bottom mbp-flap-bottom"
          style={{ animationDelay: `${delayMs + 190}ms` }}
        >
          <span className="mbp-flap-glyph">{char}</span>
        </span>
      )}
      <span className="pointer-events-none absolute inset-x-0 top-1/2 z-10 h-[1px] -translate-y-1/2 bg-black/70" />
    </span>
  );
}

export function SplitFlapText({
  value,
  size = "md",
  reducedMotion = false,
  className = "",
}: {
  value: string;
  size?: "sm" | "md";
  reducedMotion?: boolean;
  className?: string;
}) {
  const normalized = String(value || "—").toUpperCase();
  const prevRef = useRef(normalized);
  const [anim, setAnim] = useState({ prev: normalized, current: normalized, key: 0 });

  useEffect(() => {
    if (normalized !== prevRef.current) {
      const oldVal = prevRef.current;
      prevRef.current = normalized;
      setAnim((s) => ({ prev: oldVal, current: normalized, key: s.key + 1 }));
    }
  }, [normalized]);

  const maxLen = Math.max(anim.current.length, anim.prev.length);
  const currentChars = anim.current.padEnd(maxLen, " ").split("");
  const prevChars = anim.prev.padEnd(maxLen, " ").split("");
  const compactWidth = maxLen >= 4;
  const sizeClass =
    size === "sm"
      ? "h-[24px] w-[16px] text-[12px]"
      : compactWidth
      ? "h-[34px] w-[18px] text-[16px] sm:h-[36px] sm:w-[19px] sm:text-[17px]"
      : "h-[34px] w-[22px] text-[20px] sm:h-[36px] sm:w-[24px] sm:text-[21px]";

  return (
    <span
      className={`inline-flex items-center gap-[2px] ${className}`}
      aria-label={normalized}
      role="text"
    >
      {currentChars.map((ch, idx) => (
        <SplitFlapChar
          key={idx}
          char={ch}
          prevChar={prevChars[idx] ?? " "}
          flipKey={anim.key}
          delayMs={idx * 65}
          sizeClass={sizeClass}
          reducedMotion={reducedMotion}
        />
      ))}
    </span>
  );
}

/* --------------------- Full-Screen Brightness-Boosted QR ----------------- */

export function FullScreenQrModal({
  title,
  subtitle,
  qrUrl,
  qrAlt,
  metaCells,
  onClose,
}: {
  title: string;
  subtitle: string;
  qrUrl: string;
  qrAlt: string;
  metaCells: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell];
  onClose: () => void;
}) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [wakeLocked, setWakeLocked] = useState(false);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    let sentinel: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock?.request) {
      nav.wakeLock
        .request("screen")
        .then((s) => {
          sentinel = s;
          setWakeLocked(true);
        })
        .catch(() => {
          setWakeLocked(false);
        });
    }

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      if (sentinel) {
        sentinel.release().catch(() => undefined);
      }
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Full-screen scan pass for ${title}`}
      className="fixed inset-0 z-[1200] flex flex-col items-center justify-between bg-white px-5 py-6 text-neutral-950 mbp-brightness-boost"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex w-full max-w-[420px] items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-600">
          <Sun size={15} className="shrink-0 text-neutral-900" />
          <span>{wakeLocked ? "Screen Awake · Max Contrast" : "Max Contrast Scan Mode"}</span>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Close full-screen pass"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-neutral-300 bg-white text-neutral-950 transition hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]"
        >
          <X size={20} strokeWidth={2.5} />
        </button>
      </div>

      <div className="mbp-qr-modal-panel flex w-full max-w-[420px] flex-col items-center text-center">
        <div className="text-[32px] font-black leading-tight tracking-[-0.03em] text-neutral-950 tabular-nums sm:text-[38px]">
          {title}
        </div>
        <div className="mt-1.5 text-xs font-semibold tracking-wide text-neutral-600 tabular-nums">
          {subtitle}
        </div>

        <div className="mt-6 rounded-2xl border-2 border-neutral-950 bg-white p-3">
          {qrUrl ? (
            <img
              src={qrUrl}
              alt={qrAlt}
              className="mbp-qr-canvas h-[min(76vw,310px)] w-[min(76vw,310px)] object-contain bg-white"
            />
          ) : (
            <div className="grid h-[min(76vw,310px)] w-[min(76vw,310px)] place-items-center bg-neutral-50 text-xs font-bold text-neutral-500">
              QR image unavailable
            </div>
          )}
        </div>

        <div className="mt-6 grid w-full grid-cols-4 divide-x divide-neutral-200 border-y border-neutral-200 py-3">
          {metaCells.map((cell) => (
            <div key={cell.label} className="px-1">
              <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                {cell.label}
              </div>
              <div className="mt-0.5 text-lg font-black text-neutral-950 tabular-nums sm:text-xl">
                {cell.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="w-full max-w-[420px] min-h-[48px] rounded-xl bg-[#1d4ed8] px-5 py-3 text-sm font-bold tracking-wide text-white transition hover:bg-[#1e40af] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]"
      >
        Done
      </button>
    </div>
  );
}

/* ------------------------ Main MobileBoardingPass ------------------------ */

export interface MobileBoardingPassProps {
  pass: BoardingPassData;
  isOffline?: boolean;
  reducedMotionOverride?: boolean;
  qrModalOpen?: boolean;
  onQrModalOpenChange?: (open: boolean) => void;
  className?: string;
}

export function MobileBoardingPass({
  pass,
  isOffline = false,
  reducedMotionOverride,
  qrModalOpen: controlledOpen,
  onQrModalOpenChange,
  className = "",
}: MobileBoardingPassProps) {
  const osReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionOverride ?? osReduced;
  const mode = pass.mode ?? "airline";
  const metaCells = defaultMetaCells(pass);
  const flapLabel = pass.flapLabel ?? metaCells[0].label;

  const [internalOpen, setInternalOpen] = useState(false);
  const qrModalOpen = controlledOpen ?? internalOpen;
  const setQrModalOpen = useCallback(
    (open: boolean) => {
      if (controlledOpen === undefined) setInternalOpen(open);
      onQrModalOpenChange?.(open);
    },
    [controlledOpen, onQrModalOpenChange]
  );

  // Use original QR image verbatim when supplied (e.g. extracted HHR QR); otherwise generate locally offline.
  const generatedQr = useQrDataUrl(pass.qrPayload, !pass.qrImageUrl, 520);
  const activeQrUrl = pass.qrImageUrl || generatedQr.url;
  const qrFailed = !pass.qrImageUrl && generatedQr.failed;

  const [downloading, setDownloading] = useState<"png" | "pdf" | null>(null);
  const [downloadNote, setDownloadNote] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const handleDownload = useCallback(
    async (format: "png" | "pdf") => {
      if (!activeQrUrl || downloading) return;
      setDownloading(format);
      setDownloadNote(null);
      try {
        if (format === "png") {
          await downloadBoardingPassPng(pass, activeQrUrl, metaCells);
          setDownloadNote({ kind: "ok", text: "PNG saved" });
        } else {
          await downloadBoardingPassPdf(pass, activeQrUrl, metaCells);
          setDownloadNote({ kind: "ok", text: "PDF saved" });
        }
        window.setTimeout(() => setDownloadNote(null), 2600);
      } catch (err) {
        setDownloadNote({
          kind: "err",
          text: err instanceof Error ? err.message : "Download failed",
        });
      } finally {
        setDownloading(null);
      }
    },
    [activeQrUrl, downloading, pass, metaCells]
  );

  const statusLabel =
    pass.status === "GATE_CHANGED"
      ? `${flapLabel} Changed`
      : pass.status === "BOARDING"
      ? "Boarding Now"
      : pass.status === "CONFIRMED"
      ? "Confirmed"
      : pass.status === "REVIEW"
      ? "Review Required"
      : "On Time";

  const isMultiStop = Boolean(pass.routeStops && pass.routeStops.length > 2);
  const routeTitle = isMultiStop
    ? pass.routeStops!.join(" → ")
    : `${pass.originCode} → ${pass.destinationCode}`;

  return (
    <>
      <article
        aria-label={`Route pass ${pass.flightCode}, ${routeTitle}`}
        className={`w-full max-w-[396px] overflow-hidden rounded-3xl border border-neutral-200 bg-white text-neutral-950 shadow-[0_20px_50px_-24px_rgba(15,23,42,0.22)] ${className}`}
      >
        {/* 1. ROUTE-FIRST HEADER — oversized typography readable from arm's length */}
        <header className="px-6 pt-6 pb-5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-neutral-500">
            <span className="inline-flex min-w-0 items-center gap-1.5 uppercase tabular-nums">
              {modeIcon(mode, 13, "shrink-0 text-neutral-500")}
              <strong className="shrink-0 font-bold text-neutral-900">{pass.flightCode}</strong>
              <span>·</span>
              <span className="truncate">{pass.airline}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-500">
              {isOffline ? (
                <>
                  <WifiOff size={11} className="text-neutral-700" />
                  <span>Offline</span>
                </>
              ) : (
                <span>{pass.dateLabel}</span>
              )}
            </span>
          </div>

          {isMultiStop ? (
            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[28px] font-black leading-[1.08] tracking-[-0.03em] text-neutral-950 tabular-nums sm:text-[31px]">
                {pass.routeStops!.map((stop, idx) => (
                  <React.Fragment key={`${stop}-${idx}`}>
                    <span>{stop}</span>
                    {idx < pass.routeStops!.length - 1 && (
                      <ArrowRight size={20} strokeWidth={2.5} className="text-neutral-400" aria-hidden="true" />
                    )}
                  </React.Fragment>
                ))}
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[12px] font-semibold text-neutral-600">
                <span>Start {pass.departureTime}</span>
                <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-400">
                  {pass.durationLabel ?? `${pass.routeStops!.length} stops`}
                </span>
                <span>{pass.arrivalTime !== "—" ? `End ${pass.arrivalTime}` : "Round Trip"}</span>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex items-center justify-between gap-2">
              <div className="min-w-0 text-left">
                <div className="text-[44px] font-black leading-[0.95] tracking-[-0.04em] text-neutral-950 tabular-nums sm:text-[50px]">
                  {pass.originCode}
                </div>
                <div className="mt-2 truncate text-[12px] font-semibold text-neutral-600">
                  {pass.originAirport}
                </div>
                <div className="mt-0.5 text-[14px] font-bold text-neutral-900 tabular-nums">
                  {pass.departureTime}
                </div>
              </div>

              <div className="flex shrink-0 flex-col items-center px-1 text-center">
                <ArrowRight size={25} strokeWidth={2.4} className="text-neutral-400" aria-hidden="true" />
                {pass.durationLabel && (
                  <span className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-400 tabular-nums whitespace-nowrap">
                    {pass.durationLabel}
                  </span>
                )}
              </div>

              <div className="min-w-0 text-right">
                <div className="text-[44px] font-black leading-[0.95] tracking-[-0.04em] text-neutral-950 tabular-nums sm:text-[50px]">
                  {pass.destinationCode}
                </div>
                <div className="mt-2 truncate text-[12px] font-semibold text-neutral-600">
                  {pass.destinationAirport}
                </div>
                <div className="mt-0.5 text-[14px] font-bold text-neutral-900 tabular-nums">
                  {pass.arrivalTime}
                </div>
              </div>
            </div>
          )}

          {/* 3. LIVE STATUS BAR WITH SPLIT-FLAP TRANSITION */}
          <div
            role="status"
            aria-live="polite"
            className="mt-5 flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="mbp-status-dot h-2.5 w-2.5 shrink-0 rounded-full bg-[#1d4ed8]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.1em] text-neutral-950">
                  <span>{statusLabel}</span>
                  {pass.status === "GATE_CHANGED" && pass.previousGate && (
                    <span className="font-mono text-[10px] font-semibold text-neutral-400 line-through">
                      {pass.previousGate}
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] text-neutral-600">{pass.statusNote}</div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {pass.status === "GATE_CHANGED" ? (
                <SplitFlapText value={metaCells[0].value} size="sm" reducedMotion={reducedMotion} />
              ) : (
                <span className="text-[10px] font-semibold text-neutral-500 tabular-nums">
                  {pass.updatedAt}
                </span>
              )}
            </div>
          </div>
        </header>

        {/* 2. SINGLE-ROW METADATA — aligned horizontal row with micro-labels & tabular numerals */}
        <section
          aria-label={metaCells.map((c) => c.label).join(", ")}
          className="border-y border-neutral-200 bg-white px-3 py-4"
        >
          <div className="grid grid-cols-4 divide-x divide-neutral-200">
            {metaCells.map((cell) => (
              <div key={cell.label} className="flex min-w-0 flex-col items-center px-1 text-center">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500 whitespace-nowrap">
                  {cell.label}
                </span>
                {cell.flap ? (
                  <div className="mt-1.5 flex min-h-[34px] items-center justify-center sm:min-h-[36px]">
                    <SplitFlapText value={cell.value} size="md" reducedMotion={reducedMotion} />
                  </div>
                ) : (
                  <div className="mt-1.5 flex min-h-[34px] max-w-full items-center justify-center truncate text-[18px] font-black leading-none text-neutral-950 tabular-nums sm:min-h-[36px] sm:text-[20px]">
                    {cell.value}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Perforated ticket divider */}
        <div className="relative flex items-center justify-between bg-neutral-50/60" aria-hidden="true">
          <span className="-ml-2.5 h-5 w-5 rounded-full border border-neutral-200 bg-neutral-100" />
          <span className="mx-2 flex-1 border-b border-dashed border-neutral-300" />
          <span className="-mr-2.5 h-5 w-5 rounded-full border border-neutral-200 bg-neutral-100" />
        </div>

        {/* 4. SCANNABLE QR PASS CARD */}
        <section className="bg-neutral-50/60 px-6 pt-3 pb-6">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                {mode === "vehicle" || mode === "route" ? "Lead / Group" : "Passenger"}
              </span>
              <strong className="mt-0.5 block truncate text-[15px] font-black tracking-tight text-neutral-950 uppercase">
                {pass.passengerName}
              </strong>
            </div>
            <div className="shrink-0 text-right">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                Ref · Seq
              </span>
              <span className="mt-0.5 block font-mono text-[13px] font-bold text-neutral-900 tabular-nums">
                {pass.pnr} · {pass.sequence}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            aria-label="Tap to expand QR code for full-screen scanning"
            className="group flex w-full flex-col items-center rounded-2xl border border-neutral-200 bg-white p-4 text-center transition hover:border-neutral-400 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]"
          >
            {qrFailed ? (
              <div className="grid h-[188px] w-[188px] place-items-center rounded-lg bg-neutral-100 p-4 text-xs font-semibold text-neutral-600">
                Unable to render QR offline
              </div>
            ) : activeQrUrl ? (
              <img
                src={activeQrUrl}
                alt={`Pass QR code for ${pass.passengerName}, ${pass.flightCode}`}
                className="mbp-qr-canvas h-[188px] w-[188px] object-contain bg-white"
              />
            ) : (
              <div className="grid h-[188px] w-[188px] place-items-center bg-neutral-50 text-xs font-medium text-neutral-400">
                Preparing QR…
              </div>
            )}
            <span className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-600 transition group-hover:text-neutral-950">
              <Maximize2 size={12} />
              <span>Tap QR for full-screen bright scan</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1d4ed8] px-4 py-3 text-[13px] font-bold tracking-wide text-white transition hover:bg-[#1e40af] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]"
          >
            <Maximize2 size={15} />
            <span>Expand Pass for Scan</span>
          </button>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!activeQrUrl || downloading !== null}
              onClick={() => handleDownload("png")}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-[12px] font-bold text-neutral-900 transition hover:border-neutral-900 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={13} />
              <span>{downloading === "png" ? "Saving…" : "Download PNG"}</span>
            </button>
            <button
              type="button"
              disabled={!activeQrUrl || downloading !== null}
              onClick={() => handleDownload("pdf")}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-[12px] font-bold text-neutral-900 transition hover:border-neutral-900 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileDown size={13} />
              <span>{downloading === "pdf" ? "Saving…" : "Download PDF"}</span>
            </button>
          </div>
          {downloadNote && (
            <p
              className={`mt-2 text-center text-[11px] font-semibold ${
                downloadNote.kind === "err" ? "text-red-600" : "text-neutral-700"
              }`}
            >
              {downloadNote.text}
            </p>
          )}

          <p className="mt-3 text-center text-[10px] font-medium text-neutral-500">
            {pass.footerNote ??
              `${pass.cabin} · ${pass.terminal ? `Terminal ${pass.terminal} · ` : ""}Saved on device for offline use`}
          </p>
        </section>
      </article>

      {qrModalOpen && (
        <FullScreenQrModal
          title={routeTitle}
          subtitle={`${pass.flightCode} · ${pass.passengerName} · ${pass.pnr}`}
          qrUrl={activeQrUrl}
          qrAlt={`Full-screen pass QR code for ${pass.flightCode}, ${pass.pnr}`}
          metaCells={metaCells}
          onClose={() => setQrModalOpen(false)}
        />
      )}
    </>
  );
}

/* --------------------- Reusable Single-Booking Modal --------------------- */

export function MobileBoardingPassModal({
  booking,
  partyName = "GUEST GROUP",
  onClose,
}: {
  booking: BookingLikeForPass;
  partyName?: string;
  onClose: () => void;
}) {
  const [gateStep, setGateStep] = useState(0);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !qrModalOpen) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, qrModalOpen]);

  const basePass = useMemo<BoardingPassData>(() => {
    const built = boardingPassFromBooking(booking, partyName);
    if (built) return built;
    const mode = inferRoutePassMode(booking.service);
    return (
      SAMPLE_BOARDING_PASSES.find((p) => p.mode === mode) ??
      SAMPLE_BOARDING_PASSES[0]
    );
  }, [booking, partyName]);

  const activePass = useMemo<BoardingPassData>(() => {
    const rotation = basePass.gateRotation ?? [basePass.gate];
    const idx = gateStep % rotation.length;
    if (gateStep === 0 || idx === 0) return basePass;
    const prevVal = rotation[(idx - 1 + rotation.length) % rotation.length];
    const nextVal = rotation[idx];
    const baseMeta = defaultMetaCells(basePass);
    const updatedMeta: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell] = [
      { ...baseMeta[0], value: nextVal, flap: true },
      baseMeta[1],
      baseMeta[2],
      baseMeta[3],
    ];
    return {
      ...basePass,
      gate: nextVal,
      previousGate: prevVal,
      metaCells: updatedMeta,
      status: "GATE_CHANGED",
      statusNote: `${basePass.flapLabel ?? baseMeta[0].label} updated from ${prevVal} to ${nextVal}`,
    };
  }, [basePass, gateStep]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Mobile boarding pass for ${booking.reference}`}
      className="fixed inset-0 z-[1050] flex items-center justify-center overflow-y-auto bg-neutral-950/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative my-auto flex w-full max-w-[420px] flex-col items-center gap-3">
        <div className="flex w-full items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <span>{booking.reference}</span>
            <span className="text-neutral-400">·</span>
            <span className="text-neutral-300">{booking.service}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setGateStep((s) => s + 1)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-2.5 text-[11px] font-bold text-white transition hover:bg-white/20"
              title={`Simulate ${activePass.flapLabel ?? "Gate"} change`}
            >
              <RefreshCw size={12} />
              <span>Test Flip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close mobile boarding pass"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white transition hover:bg-white/25"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <MobileBoardingPass
          pass={activePass}
          qrModalOpen={qrModalOpen}
          onQrModalOpenChange={setQrModalOpen}
        />
      </div>
    </div>
  );
}

/* --------------------- Interactive Preview / Live Picker ----------------- */

export interface MobileBoardingPassPageProps {
  bookings?: BookingLikeForPass[];
  parties?: Array<{ id: number | string; name: string }>;
  /** When opened from inside a specific module (Ticket, Haramain, Vehicle, Other/LA), pre-focus that mode. */
  defaultMode?: RoutePassMode;
}

export function MobileBoardingPassPage({
  bookings = [],
  parties = [],
  defaultMode,
}: MobileBoardingPassPageProps) {
  const partyMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of parties) m.set(String(p.id), p.name);
    return m;
  }, [parties]);

  const allPasses = useMemo(() => {
    const liveAll = bookings
      .filter((b) => {
        const svc = String(b.service || "").toLowerCase();
        const details = parseServiceDetailsObject(b.serviceDetails);
        const hasRoute = Boolean(details.route && String(details.route).trim());
        return hasRoute || svc === "ticket" || svc === "haramain" || svc === "vehicle";
      })
      .map((b) => boardingPassFromBooking(b, partyMap.get(String(b.clientId ?? "")) || "GUEST GROUP"))
      .filter((p): p is BoardingPassData => Boolean(p));

    const liveFiltered = defaultMode
      ? liveAll.filter((p) =>
          defaultMode === "route"
            ? p.mode === "route" || Boolean(p.routeStops && p.routeStops.length > 2)
            : p.mode === defaultMode
        )
      : liveAll;

    const samplesFiltered = defaultMode
      ? SAMPLE_BOARDING_PASSES.filter((p) => p.mode === defaultMode)
      : SAMPLE_BOARDING_PASSES;

    return {
      samples: samplesFiltered.length ? samplesFiltered : SAMPLE_BOARDING_PASSES,
      allSamples: SAMPLE_BOARDING_PASSES,
      live: (liveFiltered.length ? liveFiltered : []).slice(0, 12),
      liveAll: liveAll.slice(0, 12),
    };
  }, [bookings, partyMap, defaultMode]);

  const [sourceTab, setSourceTab] = useState<"samples" | "live">(() =>
    defaultMode && allPasses.live.length > 0 ? "live" : "samples"
  );
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [gateStep, setGateStep] = useState(0);
  const [isOffline, setIsOffline] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  // Sync selection when switching between module routes (/ticket -> /haramain -> /vehicle -> /other)
  useEffect(() => {
    setSourceTab(defaultMode && allPasses.live.length > 0 ? "live" : "samples");
    setSelectedIdx(0);
    setGateStep(0);
  }, [defaultMode, allPasses.live.length]);

  useEffect(() => {
    const sync = () => setIsOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const livePool = allPasses.live.length > 0 ? allPasses.live : allPasses.liveAll;
  const list = sourceTab === "live" && livePool.length > 0 ? livePool : allPasses.samples;
  const activePass: BoardingPassData = useMemo(() => {
    const base = list[selectedIdx] ?? list[0];
    const rotation = base.gateRotation ?? [base.gate];
    const idx = gateStep % rotation.length;
    if (gateStep === 0 || idx === 0) return base;
    const prevVal = rotation[(idx - 1 + rotation.length) % rotation.length];
    const nextVal = rotation[idx];
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const baseMeta = defaultMetaCells(base);
    const updatedMeta: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell] = [
      { ...baseMeta[0], value: nextVal, flap: true },
      baseMeta[1],
      baseMeta[2],
      baseMeta[3],
    ];
    return {
      ...base,
      gate: nextVal,
      previousGate: prevVal,
      metaCells: updatedMeta,
      status: "GATE_CHANGED",
      statusNote: `${base.flapLabel ?? baseMeta[0].label} updated from ${prevVal} to ${nextVal}`,
      updatedAt: `${hh}:${mm}`,
    };
  }, [list, selectedIdx, gateStep]);

  const handleSelect = (idx: number) => {
    setSelectedIdx(idx);
    setGateStep(0);
  };

  const handleTabChange = (nextTab: "samples" | "live") => {
    setSourceTab(nextTab);
    setSelectedIdx(0);
    setGateStep(0);
  };

  const changeLabel = activePass.flapLabel ?? "Gate";

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col items-center gap-8 rounded-2xl border border-neutral-200 bg-neutral-100 px-4 py-8 lg:flex-row lg:items-start lg:justify-center lg:gap-12 lg:px-8 lg:py-10">
      <div className="flex w-full justify-center lg:w-auto">
        <MobileBoardingPass
          pass={activePass}
          isOffline={isOffline}
          qrModalOpen={modalOpen}
          onQrModalOpenChange={setModalOpen}
        />
      </div>

      <aside className="w-full max-w-[396px] space-y-5 lg:max-w-[340px]">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500">
              {defaultMode === "airline"
                ? "Airline Passes"
                : defaultMode === "train"
                ? "Haramain Passes"
                : defaultMode === "vehicle"
                ? "Vehicle Passes"
                : defaultMode === "route"
                ? "Multi-Stop Route Passes"
                : "Route Passes"}
            </h2>
            {livePool.length > 0 && (
              <div className="inline-flex rounded-lg border border-neutral-300 bg-white p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => handleTabChange("samples")}
                  className={`rounded-md px-2 py-1 transition ${
                    sourceTab === "samples" ? "bg-neutral-950 text-white" : "text-neutral-600 hover:text-neutral-950"
                  }`}
                >
                  Templates
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange("live")}
                  className={`rounded-md px-2 py-1 transition ${
                    sourceTab === "live" ? "bg-neutral-950 text-white" : "text-neutral-600 hover:text-neutral-950"
                  }`}
                >
                  Bookings ({livePool.length})
                </button>
              </div>
            )}
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {list.map((item, idx) => {
              const labelRoute =
                item.routeStops && item.routeStops.length > 2
                  ? `${item.routeStops[0]} → … → ${item.routeStops[item.routeStops.length - 1]}`
                  : `${item.originCode} → ${item.destinationCode}`;
              const modeName =
                item.mode === "train"
                  ? "Haramain"
                  : item.mode === "vehicle"
                  ? "Vehicle"
                  : item.mode === "route"
                  ? "Route"
                  : "Airline";
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(idx)}
                  className={`min-w-0 rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                    idx === selectedIdx
                      ? "border-neutral-950 bg-neutral-950 text-white"
                      : "border-neutral-300 bg-white text-neutral-800 hover:border-neutral-400"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-black tracking-tight tabular-nums">
                    {modeIcon(item.mode ?? "airline", 12, idx === selectedIdx ? "text-neutral-300 shrink-0" : "text-neutral-500 shrink-0")}
                    <span className="truncate">{labelRoute}</span>
                  </div>
                  <div
                    className={`mt-0.5 truncate text-[10px] font-medium ${
                      idx === selectedIdx ? "text-neutral-300" : "text-neutral-500"
                    }`}
                  >
                    {modeName} · {item.flightCode}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-neutral-200 pt-5">
          <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-500">
            Interactive States
          </h2>
          <div className="mt-2.5 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setGateStep((s) => s + 1)}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-900 transition hover:border-neutral-900 hover:bg-neutral-50"
            >
              <RefreshCw size={13} />
              <span>Simulate {changeLabel} Change (Split-Flap)</span>
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-900 transition hover:border-neutral-900 hover:bg-neutral-50"
            >
              <Maximize2 size={13} />
              <span>Open Full-Screen QR View</span>
            </button>
            <button
              type="button"
              onClick={() => setIsOffline((v) => !v)}
              className="inline-flex min-h-[42px] items-center justify-between rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-900 transition hover:border-neutral-900 hover:bg-neutral-50"
            >
              <span className="inline-flex items-center gap-2">
                <WifiOff size={13} />
                <span>Offline Copy Mode</span>
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                {isOffline ? "On" : "Off"}
              </span>
            </button>
            {gateStep > 0 && (
              <button
                type="button"
                onClick={() => {
                  setGateStep(0);
                  setModalOpen(false);
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-neutral-600 transition hover:bg-neutral-200/70 hover:text-neutral-950"
              >
                <RotateCcw size={12} />
                <span>Reset to Original {changeLabel}</span>
              </button>
            )}
          </div>
        </div>

        <div className="border-t border-neutral-200 pt-5 text-[11px] leading-relaxed text-neutral-600">
          <div className="flex items-start gap-2">
            <Check size={13} className="mt-0.5 shrink-0 text-neutral-900" />
            <span>
              <strong>Unified across all docs:</strong> Airline tickets, Haramain train passes, vehicle transfers, and multi-stop routes share the same glanceable pass format.
            </span>
          </div>
          <div className="mt-2.5 flex items-start gap-2">
            <Check size={13} className="mt-0.5 shrink-0 text-neutral-900" />
            <span>
              <strong>Offline-ready QR:</strong> Client-rendered ISO QR for bookings, while extracted HHR tickets always preserve their original stored QR unchanged.
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}
