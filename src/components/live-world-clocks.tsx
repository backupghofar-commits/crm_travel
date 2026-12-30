"use client";

import React, { useEffect, useState } from "react";
import { CalendarDays, Clock, Moon, Settings2, Sun, Sunrise } from "lucide-react";
import {
  findWorldClockZone,
  formatShortDateInTimeZone,
  formatTimeInTimeZone,
  getDateKeyInTimeZone,
  getHourInTimeZone,
  getUtcOffsetLabel,
  type LiveOpsPrefs,
} from "@/lib/live-clock-settings";

/** Lightweight ticking clock hook (1s interval, cleans up cleanly). */
export function useLiveNow(tickMs = 1000): Date {
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), tickMs);
    return () => window.clearInterval(id);
  }, [tickMs]);
  return now;
}

function DayPhaseIcon({ hour, size = 11 }: { hour: number; size?: number }) {
  if (hour >= 5 && hour < 10) {
    return <Sunrise size={size} className="shrink-0 text-amber-500" />;
  }
  if (hour >= 10 && hour < 18) {
    return <Sun size={size} className="shrink-0 text-orange-500" />;
  }
  return <Moon size={size} className="shrink-0 text-indigo-400" />;
}

/**
 * Slim utility bar rendered right below the topbar (or inside dashboard)
 * displaying real-time ticking clocks across configured countries plus
 * a live "Active Today" operational shortcut synced with Live Calendar & Settings.
 */
export function LiveWorldClockStrip({
  prefs,
  activeTodayCount = 0,
  onOpenCalendar,
  onOpenSettings,
  compact = false,
}: {
  prefs: LiveOpsPrefs;
  activeTodayCount?: number;
  onOpenCalendar: () => void;
  onOpenSettings: () => void;
  compact?: boolean;
}) {
  const now = useLiveNow(prefs.showSeconds ? 1000 : 15000);
  const zones = prefs.selectedZones.includes(prefs.primaryZone)
    ? prefs.selectedZones
    : [prefs.primaryZone, ...prefs.selectedZones];
  const primaryDateShort = formatShortDateInTimeZone(now, prefs.primaryZone);
  const primaryDateKey = getDateKeyInTimeZone(now, prefs.primaryZone);

  return (
    <div
      role="region"
      aria-label="Live world clocks and active bookings today"
      className={`flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/95 px-3 text-[11px] text-slate-700 backdrop-blur-xs dark:border-slate-700/80 dark:bg-[#0B1628]/95 dark:text-slate-200 ${
        compact ? "py-1.5" : "py-1.5 sm:px-5"
      }`}
    >
      {/* Left: scrollable live clocks */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span className="inline-flex shrink-0 items-center gap-1 pr-1.5 text-[10px] font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          <Clock size={11} className="text-[#F97316]" />
          <span className="hidden sm:inline">Live</span>
        </span>
        {zones.map((tz) => {
          const meta = findWorldClockZone(tz);
          const isPrimary = tz === prefs.primaryZone;
          const timeStr = formatTimeInTimeZone(now, tz, {
            format: prefs.clockFormat,
            showSeconds: prefs.showSeconds,
          });
          const hour = getHourInTimeZone(now, tz);
          const dateShort = formatShortDateInTimeZone(now, tz);
          const dateKey = getDateKeyInTimeZone(now, tz);
          const dayDiff = dateKey !== primaryDateKey;
          return (
            <div
              key={tz}
              title={`${meta.flag} ${meta.label} (${meta.countryName}) · ${dateShort} · ${getUtcOffsetLabel(now, tz)}${isPrimary ? " · Zona Utama Operasional" : ""}`}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 tabular-nums transition ${
                isPrimary
                  ? "border-orange-300 bg-orange-50/90 text-[#0F172A] dark:border-orange-500/50 dark:bg-orange-500/15 dark:text-orange-100"
                  : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              }`}
            >
              <span className="text-[12px] leading-none" aria-hidden="true">
                {meta.flag}
              </span>
              <span
                className={`text-[10px] font-bold tracking-tight ${
                  isPrimary
                    ? "text-[#C2410C] dark:text-orange-300"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {meta.shortLabel}
              </span>
              <span className="text-[11px] font-extrabold tracking-tight">
                {timeStr}
              </span>
              <DayPhaseIcon hour={hour} size={10} />
              {(prefs.showDateOnClocks || dayDiff) && (
                <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
                  {dateShort}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Right: live today calendar shortcut & settings */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenCalendar}
          title={`Buka Live Calendar & Booking Aktif Hari Ini (${primaryDateShort})`}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <CalendarDays size={11} />
          <span className="hidden md:inline">{primaryDateShort}</span>
          <span className="tabular-nums">{activeTodayCount} Aktif</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          title="Pengaturan Jam Multi Negara & Live Calendar"
          aria-label="Pengaturan Jam Multi Negara & Live Calendar"
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          <Settings2 size={12} />
        </button>
      </div>
    </div>
  );
}

/**
 * Rich card grid used inside the Live Calendar page and Settings live preview.
 */
export function LiveWorldClockGrid({
  prefs,
  columnsClass = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5",
}: {
  prefs: LiveOpsPrefs;
  columnsClass?: string;
}) {
  const now = useLiveNow(prefs.showSeconds ? 1000 : 15000);
  const zones = prefs.selectedZones.includes(prefs.primaryZone)
    ? prefs.selectedZones
    : [prefs.primaryZone, ...prefs.selectedZones];

  return (
    <div className={`grid gap-2.5 ${columnsClass}`}>
      {zones.map((tz) => {
        const meta = findWorldClockZone(tz);
        const isPrimary = tz === prefs.primaryZone;
        const timeStr = formatTimeInTimeZone(now, tz, {
          format: prefs.clockFormat,
          showSeconds: prefs.showSeconds,
        });
        const dateShort = formatShortDateInTimeZone(now, tz);
        const offset = getUtcOffsetLabel(now, tz);
        const hour = getHourInTimeZone(now, tz);
        const phaseLabel =
          hour >= 5 && hour < 11
            ? "Pagi"
            : hour >= 11 && hour < 15
            ? "Siang"
            : hour >= 15 && hour < 18
            ? "Sore"
            : "Malam";

        return (
          <div
            key={tz}
            className={`relative overflow-hidden rounded-lg border p-3 transition ${
              isPrimary
                ? "border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:border-orange-500/50 dark:from-orange-500/15 dark:to-[#0F1E36]"
                : "border-slate-200 bg-white dark:border-slate-700/80 dark:bg-[#0F1E36]"
            }`}
          >
            {isPrimary && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-[3px] bg-[#F97316]"
              />
            )}
            <div className="flex items-start justify-between gap-1.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-base leading-none" aria-hidden="true">
                    {meta.flag}
                  </span>
                  <span className="truncate text-[11px] font-extrabold text-slate-900 dark:text-slate-100">
                    {meta.label}
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                  {meta.countryName} · {offset}
                </div>
              </div>
              {isPrimary && (
                <span className="shrink-0 rounded bg-[#F97316] px-1.5 py-0.5 text-[8.5px] font-extrabold tracking-wider text-white uppercase">
                  Primary
                </span>
              )}
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div className="text-lg font-black tracking-tight text-[#0F172A] tabular-nums dark:text-white">
                {timeStr}
              </div>
              <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                <DayPhaseIcon hour={hour} size={11} />
                <span>{phaseLabel}</span>
              </div>
            </div>
            <div className="mt-1 text-[10.5px] font-medium text-slate-600 dark:text-slate-300">
              {dateShort}
            </div>
          </div>
        );
      })}
    </div>
  );
}
