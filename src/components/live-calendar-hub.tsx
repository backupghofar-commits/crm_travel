"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  FileText,
  Globe2,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Users,
} from "lucide-react";
import { addDays, computeBookingSideProgress, getServiceDisplayLabel } from "@/lib/calc";
import {
  getBookingTemporalInfo,
  getServiceIcon,
  parseServiceDetails,
  type Booking,
  type BookingModuleData,
} from "@/components/booking-helpers";
import {
  findWorldClockZone,
  formatLongDateInTimeZone,
  formatShortDateInTimeZone,
  getDateKeyInTimeZone,
  type LiveCalendarViewMode,
  type LiveOpsPrefs,
} from "@/lib/live-clock-settings";
import { LiveWorldClockGrid, useLiveNow } from "@/components/live-world-clocks";

const SERVICE_COLOR_MAP: Record<string, { dot: string; badge: string; soft: string }> = {
  hotel: {
    dot: "bg-blue-600",
    badge: "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800/60",
    soft: "border-l-blue-600",
  },
  visa: {
    dot: "bg-emerald-600",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/60",
    soft: "border-l-emerald-600",
  },
  ticket: {
    dot: "bg-orange-500",
    badge: "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-800/60",
    soft: "border-l-orange-500",
  },
  vehicle: {
    dot: "bg-violet-600",
    badge: "bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-200 dark:border-violet-800/60",
    soft: "border-l-violet-600",
  },
  haramain: {
    dot: "bg-cyan-600",
    badge: "bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-200 dark:border-cyan-800/60",
    soft: "border-l-cyan-600",
  },
  "la b2b": {
    dot: "bg-amber-500",
    badge: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800/60",
    soft: "border-l-amber-500",
  },
};

function getServiceColors(service: string) {
  const key = service.toLowerCase();
  for (const [k, v] of Object.entries(SERVICE_COLOR_MAP)) {
    if (key.includes(k)) return v;
  }
  return {
    dot: "bg-slate-500",
    badge: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
    soft: "border-l-slate-500",
  };
}

function getServiceRoute(service: string): string {
  const s = service.toLowerCase();
  if (s.includes("hotel")) return "/hotel";
  if (s.includes("visa")) return "/visa";
  if (s.includes("haramain")) return "/haramain";
  if (s.includes("ticket") || s.includes("flight")) return "/ticket";
  if (s.includes("vehicle") || s.includes("bus")) return "/vehicle";
  if (s.includes("la b2b")) return "/la-b2b";
  if (s.includes("ziarat") || s.includes("city") || s.includes("other")) return "/other";
  return "/bookings";
}

function buildMonthCells(year: number, monthIndex: number): Array<{ dateStr: string; inMonth: boolean; dayNum: number }> {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1, 12, 0, 0));
  // Monday-first grid (0 = Mon ... 6 = Sun)
  const jsDay = firstOfMonth.getUTCDay();
  const startOffset = jsDay === 0 ? 6 : jsDay - 1;
  const cells: Array<{ dateStr: string; inMonth: boolean; dayNum: number }> = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(Date.UTC(year, monthIndex, 1 - startOffset + i, 12, 0, 0));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    cells.push({
      dateStr: `${y}-${m}-${day}`,
      inMonth: d.getUTCMonth() === monthIndex,
      dayNum: d.getUTCDate(),
    });
  }
  return cells;
}

const WEEKDAY_LABELS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

const MONTH_NAMES = [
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

export function LiveCalendarHub({
  bookings,
  data,
  prefs,
  partyName,
  onSelectBooking,
  onOpenPayment,
  onOpenBookingDocument,
  onNewBooking,
  onNavigate,
  canCreateBooking = true,
  canRecordPayment = true,
  initialViewMode,
}: {
  bookings: Booking[];
  data: BookingModuleData;
  prefs: LiveOpsPrefs;
  partyName: (id: number | null) => string;
  onSelectBooking: (bookingId: number, scopeList?: Booking[]) => void;
  onOpenPayment: (direction: "in" | "out", booking?: Booking) => void;
  onOpenBookingDocument?: (type: "INVOICE" | "CL" | "VOUCHER", booking: Booking) => void;
  onNewBooking?: () => void;
  onNavigate: (path: string) => void;
  canCreateBooking?: boolean;
  canRecordPayment?: boolean;
  initialViewMode?: LiveCalendarViewMode;
}) {
  const now = useLiveNow(30000);
  const liveTodayStr = getDateKeyInTimeZone(now, prefs.primaryZone);
  const primaryZoneMeta = findWorldClockZone(prefs.primaryZone);

  const [viewMode, setViewMode] = useState<LiveCalendarViewMode>(
    initialViewMode || prefs.calendarDefaultView || "month"
  );
  const [selectedDate, setSelectedDate] = useState<string>(liveTodayStr);
  const [monthCursor, setMonthCursor] = useState<{ year: number; month: number }>(() => {
    const [y, m] = liveTodayStr.split("-").map(Number);
    return { year: y, month: m - 1 };
  });
  const [serviceFilter, setServiceFilter] = useState<string>(prefs.defaultCalendarService || "ALL");
  const [showCompleted, setShowCompleted] = useState<boolean>(prefs.showCompletedInCalendar);
  const [search, setSearch] = useState("");
  const [showClockGrid, setShowClockGrid] = useState(true);

  useEffect(() => {
    if (initialViewMode) setViewMode(initialViewMode);
  }, [initialViewMode]);

  useEffect(() => {
    setShowCompleted(prefs.showCompletedInCalendar);
  }, [prefs.showCompletedInCalendar]);

  useEffect(() => {
    setServiceFilter(prefs.defaultCalendarService || "ALL");
  }, [prefs.defaultCalendarService]);

  const serviceOptions = useMemo(() => {
    const set = new Set<string>();
    bookings.forEach((b) => {
      if (b.service) set.add(b.service);
    });
    return Array.from(set).sort();
  }, [bookings]);

  // Normalized & filtered bookings pool with live temporal metadata evaluated against primaryZone's today
  const enrichedBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings
      .filter((b) => b.status !== "Archived")
      .map((b) => ({
        booking: b,
        temporal: getBookingTemporalInfo(b, liveTodayStr),
        details: parseServiceDetails(b),
      }))
      .filter(({ booking, temporal, details }) => {
        if (!showCompleted && temporal.isExplicitlyExpired) return false;
        if (serviceFilter !== "ALL" && booking.service.toLowerCase() !== serviceFilter.toLowerCase()) {
          return false;
        }
        if (q) {
          const hay = [
            booking.reference,
            booking.description,
            booking.service,
            getServiceDisplayLabel(booking.service),
            partyName(booking.clientId),
            partyName(booking.vendorId),
            details?.hotelName,
            details?.hotelCity,
            details?.route,
            details?.armadaRoute,
            details?.packageName,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [bookings, liveTodayStr, showCompleted, serviceFilter, search, partyName]);

  // Active today metrics (based on liveTodayStr in primaryZone)
  const todayStats = useMemo(() => {
    const activeToday = enrichedBookings.filter(({ temporal }) => temporal.isToday);
    const startingToday = activeToday.filter(({ temporal }) => temporal.startDate === liveTodayStr);
    const endingToday = activeToday.filter(({ temporal }) => temporal.endDate === liveTodayStr);
    const totalPax = activeToday.reduce((sum, { details }) => {
      const pax = Number(details?.quantities?.pax || details?.paxTotal || 1);
      return sum + (Number.isFinite(pax) && pax > 0 ? pax : 1);
    }, 0);
    return {
      activeToday,
      startingTodayCount: startingToday.length,
      endingTodayCount: endingToday.length,
      totalPax,
    };
  }, [enrichedBookings, liveTodayStr]);

  // Helper to list bookings covering a specific date YYYY-MM-DD
  const getBookingsOnDate = (dateStr: string) =>
    enrichedBookings
      .filter(({ temporal }) => temporal.startDate <= dateStr && temporal.endDate >= dateStr)
      .sort((a, b) => {
        if (a.temporal.startDate === dateStr && b.temporal.startDate !== dateStr) return -1;
        if (b.temporal.startDate === dateStr && a.temporal.startDate !== dateStr) return 1;
        return a.booking.reference.localeCompare(b.booking.reference);
      });

  const monthCells = useMemo(
    () => buildMonthCells(monthCursor.year, monthCursor.month),
    [monthCursor.year, monthCursor.month]
  );

  // Fast map of dateStr -> entries for the visible month grid
  const monthBookingsMap = useMemo(() => {
    const map = new Map<string, typeof enrichedBookings>();
    for (const cell of monthCells) {
      const list = enrichedBookings.filter(
        ({ temporal }) => temporal.startDate <= cell.dateStr && temporal.endDate >= cell.dateStr
      );
      if (list.length > 0) map.set(cell.dateStr, list);
    }
    return map;
  }, [monthCells, enrichedBookings]);

  // 7-day horizontal strip centered on selectedDate
  const weekDays = useMemo(() => {
    return [-3, -2, -1, 0, 1, 2, 3].map((offset) => {
      const dStr = addDays(selectedDate, offset);
      const dObj = new Date(`${dStr}T12:00:00`);
      const items = enrichedBookings.filter(
        ({ temporal }) => temporal.startDate <= dStr && temporal.endDate >= dStr
      );
      return {
        dateStr: dStr,
        dayName: dObj.toLocaleDateString("id-ID", { weekday: "short" }),
        dayNum: dObj.getDate(),
        monthShort: dObj.toLocaleDateString("id-ID", { month: "short" }),
        isToday: dStr === liveTodayStr,
        items,
      };
    });
  }, [selectedDate, enrichedBookings, liveTodayStr]);

  const agendaDate = viewMode === "today" ? liveTodayStr : selectedDate;
  const agendaEntries = useMemo(
    () => getBookingsOnDate(agendaDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enrichedBookings, agendaDate]
  );

  const jumpToToday = () => {
    setSelectedDate(liveTodayStr);
    const [y, m] = liveTodayStr.split("-").map(Number);
    setMonthCursor({ year: y, month: m - 1 });
  };

  const shiftMonth = (delta: number) => {
    setMonthCursor((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month + delta, 1, 12, 0, 0));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  };

  const agendaBookingList = useMemo(() => agendaEntries.map((e) => e.booking), [agendaEntries]);

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">MANAGEMENT / LIVE OPERATIONS</div>
          <h1>Live Calendar &amp; Active Today</h1>
          <p>
            Pantau jadwal booking aktif hari ini berdasarkan zona utama{" "}
            <strong>
              {primaryZoneMeta.flag} {primaryZoneMeta.label}
            </strong>{" "}
            ({formatLongDateInTimeZone(now, prefs.primaryZone)}).
          </p>
        </div>
        <div className="action-row flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setShowClockGrid((v) => !v)}
          >
            <Globe2 size={14} />
            <span>{showClockGrid ? "Sembunyikan Jam" : "Tampilkan Jam"}</span>
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => onNavigate("/settings?tab=clock-calendar")}
          >
            <Settings2 size={14} />
            <span>Setting Jam &amp; Kalender</span>
          </button>
          {canCreateBooking && onNewBooking && (
            <button type="button" className="btn btn-primary" onClick={onNewBooking}>
              <Plus size={15} />
              <span>New Booking</span>
            </button>
          )}
        </div>
      </div>

      {/* Multi-Country Live World Clocks Grid */}
      {showClockGrid && (
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-[#0B1628]/70">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-slate-700 uppercase dark:text-slate-200">
              <Clock size={13} className="text-[#F97316]" />
              <span>Jam Dunia Real-Time Multi Negara</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("/settings?tab=clock-calendar")}
              className="cursor-pointer text-[11px] font-bold text-[#002B8F] hover:underline dark:text-orange-300"
            >
              Atur negara &amp; format →
            </button>
          </div>
          <LiveWorldClockGrid prefs={prefs} />
        </section>
      )}

      {/* Active Today KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            jumpToToday();
            setViewMode("today");
          }}
          className="cursor-pointer rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50 dark:border-emerald-800/60 dark:bg-emerald-950/35"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-800 uppercase dark:text-emerald-300">
              Aktif Hari Ini
            </span>
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <div className="mt-1 text-2xl font-black text-emerald-950 tabular-nums dark:text-emerald-100">
            {todayStats.activeToday.length}
          </div>
          <div className="text-[11px] text-emerald-700 dark:text-emerald-300/80">
            {formatShortDateInTimeZone(now, prefs.primaryZone)}
          </div>
        </button>

        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 dark:border-blue-800/60 dark:bg-blue-950/35">
          <div className="text-[11px] font-bold text-blue-800 uppercase dark:text-blue-300">
            Mulai / Check-in Hari Ini
          </div>
          <div className="mt-1 text-2xl font-black text-blue-950 tabular-nums dark:text-blue-100">
            {todayStats.startingTodayCount}
          </div>
          <div className="text-[11px] text-blue-700 dark:text-blue-300/80">
            Keberangkatan &amp; kedatangan
          </div>
        </div>

        <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-3.5 dark:border-orange-800/60 dark:bg-orange-950/35">
          <div className="text-[11px] font-bold text-orange-800 uppercase dark:text-orange-300">
            Selesai / Check-out Hari Ini
          </div>
          <div className="mt-1 text-2xl font-black text-orange-950 tabular-nums dark:text-orange-100">
            {todayStats.endingTodayCount}
          </div>
          <div className="text-[11px] text-orange-700 dark:text-orange-300/80">
            Akhir masa layanan
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700/80 dark:bg-[#0F1E36]">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 uppercase dark:text-slate-300">
            <span>Total Pax Aktif</span>
            <Users size={13} className="text-slate-400" />
          </div>
          <div className="mt-1 text-2xl font-black text-[#0F172A] tabular-nums dark:text-white">
            {todayStats.totalPax}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Estimasi jamaah / tamu hari ini
          </div>
        </div>
      </div>

      {/* Toolbar: View Switcher + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700/80 dark:bg-[#0F1E36]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800">
            {(
              [
                { id: "month" as const, label: "Bulan", icon: CalendarDays },
                { id: "week" as const, label: "7 Hari", icon: CalendarRange },
                { id: "today" as const, label: `Aktif Hari Ini (${todayStats.activeToday.length})`, icon: Sparkles },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setViewMode(id);
                  if (id === "today") jumpToToday();
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                  viewMode === id
                    ? "bg-[#0F172A] text-white shadow-xs dark:bg-[#F97316]"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={jumpToToday}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1.5 text-xs font-bold text-[#C2410C] transition hover:bg-orange-100 dark:border-orange-500/50 dark:bg-orange-500/15 dark:text-orange-200"
          >
            <span>Hari Ini</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari ref, client, hotel, rute..."
              className="w-48 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-8 text-xs text-slate-800 focus:border-[#002B8F] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <select
            aria-label="Filter layanan kalender"
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="ALL">Semua Layanan</option>
            {serviceOptions.map((s) => (
              <option key={s} value={s}>
                {getServiceDisplayLabel(s)}
              </option>
            ))}
          </select>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={showCompleted}
              onChange={(e) => setShowCompleted(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#F97316]"
            />
            <span>Selesai/Batal</span>
          </label>
        </div>
      </div>

      {/* Main Split: Calendar View + Selected Date / Active Today Agenda */}
      <div
        className={`grid gap-4 ${
          viewMode === "today" ? "grid-cols-1" : "grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)]"
        }`}
      >
        {/* LEFT: MONTH GRID OR 7-DAY STRIP */}
        {viewMode === "month" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700/80 dark:bg-[#0F1E36]">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-700/80 dark:bg-slate-800/50">
              <h2 className="text-sm font-black text-[#0F172A] dark:text-white">
                {MONTH_NAMES[monthCursor.month]} {monthCursor.year}
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  aria-label="Bulan sebelumnya"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/50 text-center text-[10.5px] font-bold tracking-wide text-slate-500 uppercase dark:border-slate-700/80 dark:bg-slate-800/30 dark:text-slate-400">
              {WEEKDAY_LABELS.map((w) => (
                <div key={w} className="py-2">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {monthCells.map((cell) => {
                const items = monthBookingsMap.get(cell.dateStr) || [];
                const isToday = cell.dateStr === liveTodayStr;
                const isSelected = cell.dateStr === selectedDate;
                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setSelectedDate(cell.dateStr)}
                    className={`group flex min-h-[78px] cursor-pointer flex-col items-start border-r border-b border-slate-100 p-1.5 text-left transition last:border-r-0 sm:min-h-[90px] sm:p-2 dark:border-slate-800 ${
                      isSelected
                        ? "bg-blue-50/80 ring-2 ring-inset ring-[#002B8F] dark:bg-blue-950/40 dark:ring-orange-400"
                        : isToday
                        ? "bg-orange-50/70 dark:bg-orange-950/25"
                        : cell.inMonth
                        ? "bg-white hover:bg-slate-50 dark:bg-[#0F1E36] dark:hover:bg-slate-800/50"
                        : "bg-slate-50/60 text-slate-400 dark:bg-slate-900/40 dark:text-slate-600"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-[11px] font-extrabold tabular-nums ${
                          isToday
                            ? "bg-[#F97316] text-white"
                            : cell.inMonth
                            ? "text-slate-800 dark:text-slate-200"
                            : "text-slate-400 dark:text-slate-600"
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {items.length > 0 && (
                        <span className="rounded bg-[#0F172A] px-1.5 py-0.5 text-[9px] font-bold text-white tabular-nums dark:bg-slate-700">
                          {items.length}
                        </span>
                      )}
                    </div>

                    {items.length > 0 && (
                      <div className="mt-1 w-full space-y-0.5 overflow-hidden">
                        {items.slice(0, 2).map(({ booking }) => {
                          const col = getServiceColors(booking.service);
                          return (
                            <div
                              key={booking.id}
                              className="flex items-center gap-1 truncate rounded bg-slate-100/80 px-1 py-0.5 text-[9.5px] font-semibold text-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
                            >
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${col.dot}`} />
                              <span className="truncate">{booking.reference}</span>
                            </div>
                          );
                        })}
                        {items.length > 2 && (
                          <div className="px-1 text-[9px] font-bold text-[#002B8F] dark:text-orange-300">
                            +{items.length - 2} lainnya
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {viewMode === "week" && (
          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-[#0F1E36]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-[#0F172A] dark:text-white">
                  Live Calendar 7 Hari Horizontal
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Klik tanggal untuk melihat detail seluruh booking aktif pada hari tersebut.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedDate(addDays(selectedDate, -7))}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  aria-label="7 hari sebelumnya"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(addDays(selectedDate, 7))}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  aria-label="7 hari berikutnya"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {weekDays.map((d) => {
                const isSelected = d.dateStr === selectedDate;
                return (
                  <button
                    key={d.dateStr}
                    type="button"
                    onClick={() => setSelectedDate(d.dateStr)}
                    className={`flex cursor-pointer flex-col items-center rounded-xl border p-3 text-center transition ${
                      isSelected
                        ? "border-[#002B8F] bg-[#0F172A] text-white shadow-sm dark:border-orange-400 dark:bg-[#F97316]"
                        : d.isToday
                        ? "border-orange-300 bg-orange-50 text-[#0F172A] dark:border-orange-500/60 dark:bg-orange-950/30 dark:text-orange-100"
                        : "border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200"
                    }`}
                  >
                    <span
                      className={`text-[10px] font-bold uppercase ${
                        isSelected ? "text-orange-300 dark:text-orange-100" : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {d.isToday ? "Hari Ini" : d.dayName}
                    </span>
                    <span className="mt-1 text-xl font-black tabular-nums">{d.dayNum}</span>
                    <span className={`text-[10px] ${isSelected ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
                      {d.monthShort}
                    </span>
                    <span
                      className={`mt-2 rounded px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                        isSelected
                          ? "bg-white/20 text-white"
                          : d.items.length > 0
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                          : "bg-slate-200/70 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
                      }`}
                    >
                      {d.items.length} order
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* RIGHT (OR FULL ON TODAY MODE): ACTIVE BOOKINGS AGENDA */}
        <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700/80 dark:bg-[#0F1E36]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#0F172A] px-4 py-3 text-white">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    agendaDate === liveTodayStr ? "bg-emerald-400 animate-pulse" : "bg-[#F97316]"
                  }`}
                />
                <h2 className="text-sm font-black">
                  {agendaDate === liveTodayStr
                    ? "Booking Aktif Hari Ini"
                    : `Agenda · ${formatShortDateInTimeZone(new Date(`${agendaDate}T12:00:00`), prefs.primaryZone)}`}
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-300">
                {agendaDate} · {agendaEntries.length} booking terdata
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("/bookings")}
              className="cursor-pointer rounded-md border border-white/25 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-white/20"
            >
              Semua Booking →
            </button>
          </div>

          <div className="max-h-[620px] flex-1 space-y-2.5 overflow-y-auto p-3.5">
            {agendaEntries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center dark:border-slate-700 dark:bg-slate-800/30">
                <CalendarDays size={28} className="mx-auto text-slate-400" />
                <div className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                  Tidak ada booking aktif pada tanggal ini
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Pilih tanggal lain di kalender atau buat booking baru untuk mulai menjadwalkan layanan.
                </p>
                {canCreateBooking && onNewBooking && (
                  <button type="button" onClick={onNewBooking} className="btn btn-primary mt-3 text-xs">
                    <Plus size={14} /> New Booking
                  </button>
                )}
              </div>
            ) : (
              agendaEntries.map(({ booking, temporal, details }) => {
                const Icon = getServiceIcon(booking.service);
                const col = getServiceColors(booking.service);
                const inProg = computeBookingSideProgress(booking, data.payments, "in");
                const isStart = temporal.startDate === agendaDate;
                const isEnd = temporal.endDate === agendaDate;
                const pax = Number(details?.quantities?.pax || details?.paxTotal || 1);

                return (
                  <div
                    key={booking.id}
                    className={`rounded-lg border border-slate-200 border-l-4 bg-white p-3 transition hover:border-slate-300 hover:shadow-xs dark:border-slate-700/80 dark:bg-slate-900/40 ${col.soft}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${col.badge}`}
                          >
                            <Icon size={11} />
                            <span>{getServiceDisplayLabel(booking.service)}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => onSelectBooking(booking.id, agendaBookingList)}
                            className="cursor-pointer text-xs font-black text-[#002B8F] hover:underline dark:text-orange-300"
                          >
                            {booking.reference}
                          </button>
                          {isStart && (
                            <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white uppercase">
                              Mulai
                            </span>
                          )}
                          {isEnd && temporal.startDate !== temporal.endDate && (
                            <span className="rounded bg-[#F97316] px-1.5 py-0.5 text-[9px] font-extrabold text-white uppercase">
                              Selesai
                            </span>
                          )}
                        </div>
                        <div className="mt-1 truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                          {partyName(booking.clientId)}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {details?.hotelName ||
                            details?.route ||
                            details?.armadaRoute ||
                            details?.packageName ||
                            booking.description ||
                            "—"}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-[10.5px] font-bold text-slate-600 tabular-nums dark:text-slate-300">
                          {pax} Pax
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                          {temporal.startDate} → {temporal.endDate}
                        </div>
                      </div>
                    </div>

                    {/* Payment progress bar */}
                    <div className="mt-2.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full transition-all ${
                            inProg.percentage >= 100
                              ? "bg-emerald-500"
                              : inProg.percentage > 0
                              ? "bg-[#F97316]"
                              : "bg-slate-300 dark:bg-slate-600"
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, inProg.percentage))}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-bold text-slate-600 tabular-nums dark:text-slate-300">
                        Pay In {Math.round(inProg.percentage)}%
                      </span>
                    </div>

                    {/* Minimal workflow action icons */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => onNavigate(getServiceRoute(booking.service))}
                        className="cursor-pointer text-[10.5px] font-bold text-slate-500 hover:text-[#002B8F] dark:text-slate-400 dark:hover:text-orange-300"
                      >
                        Modul {getServiceDisplayLabel(booking.service)} →
                      </button>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectBooking(booking.id, agendaBookingList)}
                          title="Buka detail booking"
                          aria-label="Buka detail booking"
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-blue-50 hover:text-[#002B8F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          <Eye size={13} />
                        </button>
                        {onOpenBookingDocument && (
                          <button
                            type="button"
                            onClick={() => onOpenBookingDocument("VOUCHER", booking)}
                            title="Buka Voucher / Dokumen"
                            aria-label="Buka Voucher"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            <FileText size={13} />
                          </button>
                        )}
                        {canRecordPayment && (
                          <button
                            type="button"
                            onClick={() => onOpenPayment("in", booking)}
                            title="Catat Pay In"
                            aria-label="Catat Pay In"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300"
                          >
                            <CreditCard size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
