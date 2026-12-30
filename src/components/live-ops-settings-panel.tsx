"use client";

import React from "react";
import { CalendarDays, Check, Clock, Globe2, RotateCcw } from "lucide-react";
import {
  CLOCK_PRESETS,
  DEFAULT_LIVE_OPS_PREFS,
  WORLD_CLOCK_CATALOG,
  type ClockStripPlacement,
  type LiveCalendarViewMode,
  type LiveOpsPrefs,
} from "@/lib/live-clock-settings";
import { LiveWorldClockGrid } from "@/components/live-world-clocks";

export function LiveOpsSettingsPanel({
  prefs,
  onChange,
  onNavigate,
  onToast,
}: {
  prefs: LiveOpsPrefs;
  onChange: (next: LiveOpsPrefs) => void;
  onNavigate: (path: string) => void;
  onToast: (msg: string) => void;
}) {
  const toggleZone = (tz: string) => {
    const exists = prefs.selectedZones.includes(tz);
    if (exists) {
      if (prefs.selectedZones.length <= 1) {
        onToast("Minimal 1 zona waktu negara harus dipilih.");
        return;
      }
      const nextZones = prefs.selectedZones.filter((z) => z !== tz);
      const nextPrimary = nextZones.includes(prefs.primaryZone)
        ? prefs.primaryZone
        : nextZones[0];
      onChange({ ...prefs, selectedZones: nextZones, primaryZone: nextPrimary });
    } else {
      if (prefs.selectedZones.length >= 8) {
        onToast("Maksimal 8 negara dapat ditampilkan sekaligus.");
        return;
      }
      onChange({ ...prefs, selectedZones: [...prefs.selectedZones, tz] });
    }
  };

  const applyPreset = (zones: string[], label: string) => {
    const nextPrimary = zones.includes(prefs.primaryZone) ? prefs.primaryZone : zones[0];
    onChange({ ...prefs, selectedZones: zones, primaryZone: nextPrimary });
    onToast(`Preset jam dunia "${label}" diterapkan.`);
  };

  const resetDefaults = () => {
    onChange({ ...DEFAULT_LIVE_OPS_PREFS });
    onToast("Pengaturan Jam Multi Negara & Live Calendar dikembalikan ke default.");
  };

  return (
    <div className="space-y-4">
      {/* Live Preview Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-[#0F1E36]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-black text-[#0F172A] dark:text-white">
              <Globe2 size={16} className="text-[#F97316]" />
              <span>Preview Live Multi-Country Clocks</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Semua perubahan langsung tersimpan dan otomatis tersinkron ke seluruh modul &amp; Live Calendar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate("/calendar")}
              className="btn btn-outline text-xs"
            >
              <CalendarDays size={13} /> Buka Live Calendar
            </button>
            <button
              type="button"
              onClick={resetDefaults}
              className="btn btn-outline text-xs"
            >
              <RotateCcw size={13} /> Reset Default
            </button>
          </div>
        </div>
        <LiveWorldClockGrid prefs={prefs} columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
      </section>

      {/* Display & Format Preferences */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-[#0F1E36]">
        <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold tracking-wide text-[#0F172A] uppercase dark:text-white">
          <Clock size={14} className="text-[#002B8F] dark:text-orange-300" />
          <span>Tampilan Jam &amp; Integrasi Live Calendar</span>
        </h3>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <label className="block text-xs">
            <span className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
              Zona Utama Operasional (&quot;Active Today&quot;)
            </span>
            <select
              value={prefs.primaryZone}
              onChange={(e) => {
                const nextPrimary = e.target.value;
                const nextZones = prefs.selectedZones.includes(nextPrimary)
                  ? prefs.selectedZones
                  : [nextPrimary, ...prefs.selectedZones].slice(0, 8);
                onChange({ ...prefs, primaryZone: nextPrimary, selectedZones: nextZones });
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {WORLD_CLOCK_CATALOG.map((z) => (
                <option key={z.timeZone} value={z.timeZone}>
                  {z.flag} {z.label} — {z.countryName}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
              Lokasi Bar Jam Multi Negara
            </span>
            <select
              value={prefs.clockStripPlacement}
              onChange={(e) => {
                const placement = e.target.value as ClockStripPlacement;
                onChange({
                  ...prefs,
                  clockStripPlacement: placement,
                  showClockStrip: placement !== "hidden",
                });
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="topbar">Di bawah Topbar (Semua Halaman)</option>
              <option value="dashboard">Hanya di Dashboard &amp; Live Calendar</option>
              <option value="hidden">Sembunyikan Bar Jam</option>
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
              Format Jam
            </span>
            <select
              value={prefs.clockFormat}
              onChange={(e) =>
                onChange({ ...prefs, clockFormat: e.target.value === "12h" ? "12h" : "24h" })
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="24h">24 Jam (14:35:08)</option>
              <option value="12h">12 Jam (02:35:08 PM)</option>
            </select>
          </label>

          <label className="block text-xs">
            <span className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
              Tampilan Default Live Calendar
            </span>
            <select
              value={prefs.calendarDefaultView}
              onChange={(e) =>
                onChange({
                  ...prefs,
                  calendarDefaultView: e.target.value as LiveCalendarViewMode,
                })
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="month">Kalender Bulanan</option>
              <option value="week">Live 7 Hari Horizontal</option>
              <option value="today">Fokus Aktif Hari Ini</option>
            </select>
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
            <span>Tampilkan Detik</span>
            <input
              type="checkbox"
              checked={prefs.showSeconds}
              onChange={(e) => onChange({ ...prefs, showSeconds: e.target.checked })}
              className="h-4 w-4 accent-[#F97316]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
            <span>Tampilkan Tanggal di Bar Jam</span>
            <input
              type="checkbox"
              checked={prefs.showDateOnClocks}
              onChange={(e) => onChange({ ...prefs, showDateOnClocks: e.target.checked })}
              className="h-4 w-4 accent-[#F97316]"
            />
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={prefs.showCompletedInCalendar}
              onChange={(e) =>
                onChange({ ...prefs, showCompletedInCalendar: e.target.checked })
              }
              className="h-4 w-4 accent-[#F97316]"
            />
            <span>Tampilkan booking Selesai / Dibatalkan secara default di Live Calendar</span>
          </label>
        </div>
      </section>

      {/* Country Picker */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-[#0F1E36]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold tracking-wide text-[#0F172A] uppercase dark:text-white">
              Pilih Negara / Kota ({prefs.selectedZones.length}/8)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Klik untuk menambah atau menghapus negara dari bar jam dunia dan Live Calendar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CLOCK_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.zones, p.label)}
                className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10.5px] font-bold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-[#C2410C] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {WORLD_CLOCK_CATALOG.map((z) => {
            const active = prefs.selectedZones.includes(z.timeZone);
            const isPrimary = prefs.primaryZone === z.timeZone;
            return (
              <button
                key={z.timeZone}
                type="button"
                onClick={() => toggleZone(z.timeZone)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition ${
                  active
                    ? isPrimary
                      ? "border-orange-400 bg-orange-50/80 dark:border-orange-500/60 dark:bg-orange-500/15"
                      : "border-[#002B8F] bg-blue-50/60 dark:border-blue-500/60 dark:bg-blue-950/40"
                    : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:bg-slate-800"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <span>{z.flag}</span>
                    <span className="truncate">{z.label}</span>
                  </div>
                  <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {z.countryName} · {z.tzAbbrHint}
                  </div>
                </div>
                {active && (
                  <Check
                    size={14}
                    className={`shrink-0 ${
                      isPrimary ? "text-[#F97316]" : "text-[#002B8F] dark:text-blue-300"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
