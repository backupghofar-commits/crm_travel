"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Type, X } from "lucide-react";

export type FontFamilyKey = "jakarta" | "inter" | "dm-sans" | "ibm-plex" | "outfit";
export type FontSizeKey = "xs" | "sm" | "md" | "lg";
export type FontStyleKey = "crisp" | "balanced" | "bold";

export interface FontPrefs {
  family: FontFamilyKey;
  size: FontSizeKey;
  style: FontStyleKey;
}

const STORAGE_KEY = "tamima_font_prefs";

export const DEFAULT_FONT_PREFS: FontPrefs = {
  family: "jakarta",
  size: "sm",
  style: "balanced",
};

const FONT_FAMILIES: Array<{
  key: FontFamilyKey;
  label: string;
  desc: string;
  body: string;
  heading: string;
}> = [
  {
    key: "jakarta",
    label: "Plus Jakarta Sans",
    desc: "Default ERP Modern",
    body: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    heading: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    key: "inter",
    label: "Inter",
    desc: "Bersih & Netral",
    body: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    heading: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    key: "dm-sans",
    label: "DM Sans",
    desc: "Geometris Rapi",
    body: "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    heading: "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    key: "ibm-plex",
    label: "IBM Plex Sans",
    desc: "Korporat & Finansial",
    body: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    heading: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  {
    key: "outfit",
    label: "Outfit + Inter",
    desc: "Heading Eksekutif",
    body: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    heading: "'Outfit', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
];

const FONT_SIZES: Array<{ key: FontSizeKey; label: string; pct: string; scale: number }> = [
  { key: "xs", label: "Ringkas", pct: "92%", scale: 0.92 },
  { key: "sm", label: "Standar", pct: "100%", scale: 1 },
  { key: "md", label: "Nyaman", pct: "107%", scale: 1.07 },
  { key: "lg", label: "Besar", pct: "114%", scale: 1.14 },
];

const FONT_STYLES: Array<{
  key: FontStyleKey;
  label: string;
  bodyWeight: string;
  headingWeight: string;
  tracking: string;
}> = [
  { key: "crisp", label: "Crisp", bodyWeight: "400", headingWeight: "600", tracking: "-0.015em" },
  { key: "balanced", label: "Seimbang", bodyWeight: "450", headingWeight: "800", tracking: "-0.01em" },
  { key: "bold", label: "Tegas", bodyWeight: "550", headingWeight: "800", tracking: "0em" },
];

export function loadFontPrefs(): FontPrefs {
  if (typeof window === "undefined") return DEFAULT_FONT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_FONT_PREFS;
    const parsed = JSON.parse(raw) as Partial<FontPrefs>;
    const family = FONT_FAMILIES.some((f) => f.key === parsed.family)
      ? (parsed.family as FontFamilyKey)
      : DEFAULT_FONT_PREFS.family;
    const size = FONT_SIZES.some((s) => s.key === parsed.size)
      ? (parsed.size as FontSizeKey)
      : DEFAULT_FONT_PREFS.size;
    const style = FONT_STYLES.some((st) => st.key === parsed.style)
      ? (parsed.style as FontStyleKey)
      : DEFAULT_FONT_PREFS.style;
    return { family, size, style };
  } catch {
    return DEFAULT_FONT_PREFS;
  }
}

export function applyFontPrefs(prefs: FontPrefs) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const fam = FONT_FAMILIES.find((f) => f.key === prefs.family) || FONT_FAMILIES[0];
  const sz = FONT_SIZES.find((s) => s.key === prefs.size) || FONT_SIZES[1];
  const st = FONT_STYLES.find((x) => x.key === prefs.style) || FONT_STYLES[1];

  root.style.setProperty("--app-font-body", fam.body);
  root.style.setProperty("--app-font-heading", fam.heading);
  root.style.setProperty("--app-font-scale", String(sz.scale));
  root.style.setProperty("--app-body-weight", st.bodyWeight);
  root.style.setProperty("--app-heading-weight", st.headingWeight);
  root.style.setProperty("--app-letter-spacing", st.tracking);
  root.dataset.fontFamily = prefs.family;
  root.dataset.fontSize = prefs.size;
  root.dataset.fontStyle = prefs.style;
}

export function FontSettingsPopover() {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<FontPrefs>(DEFAULT_FONT_PREFS);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const saved = loadFontPrefs();
    setPrefs(saved);
    applyFontPrefs(saved);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  const updatePrefs = (patch: Partial<FontPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      applyFontPrefs(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const resetPrefs = () => {
    setPrefs(DEFAULT_FONT_PREFS);
    applyFontPrefs(DEFAULT_FONT_PREFS);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`icon-btn ${open ? "bg-[#EBF1FD] text-[#002B8F]" : ""}`}
        aria-label="Pengaturan font & tipografi"
        title="Pengaturan Font (Jenis, Ukuran, Gaya)"
        aria-expanded={open}
      >
        <Type size={16} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pengaturan Font & Tipografi"
          className="fixed right-3 top-[calc(var(--erp-topbar-h,60px)+6px)] z-50 w-[min(320px,calc(100vw-24px))] rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:absolute sm:right-0 sm:top-full sm:mt-2"
        >
          <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <div>
              <div className="text-xs font-extrabold text-[#002B8F] dark:text-sky-300">
                Tipografi &amp; Font Layar
              </div>
              <div className="text-[10px] text-slate-500">
                Menyesuaikan otomatis pada desktop, tablet &amp; mobile
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label="Tutup pengaturan font"
            >
              <X size={14} />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Jenis Font
              </div>
              <div className="grid grid-cols-1 gap-1">
                {FONT_FAMILIES.map((f) => {
                  const active = prefs.family === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => updatePrefs({ family: f.key })}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition cursor-pointer ${
                        active
                          ? "border-[#002B8F] bg-[#EBF1FD] text-[#002B8F] dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-200"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      }`}
                    >
                      <span className="font-bold">{f.label}</span>
                      <span className="text-[10px] opacity-75">{f.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Ukuran Font
              </div>
              <div className="grid grid-cols-4 gap-1">
                {FONT_SIZES.map((sz) => {
                  const active = prefs.size === sz.key;
                  return (
                    <button
                      key={sz.key}
                      type="button"
                      onClick={() => updatePrefs({ size: sz.key })}
                      className={`rounded-lg border px-1.5 py-1.5 text-center transition cursor-pointer ${
                        active
                          ? "border-[#002B8F] bg-[#002B8F] text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      }`}
                    >
                      <div className="text-[10.5px] font-bold">{sz.label}</div>
                      <div className="text-[9px] opacity-80">{sz.pct}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Gaya Font
              </div>
              <div className="grid grid-cols-3 gap-1">
                {FONT_STYLES.map((st) => {
                  const active = prefs.style === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => updatePrefs({ style: st.key })}
                      className={`rounded-lg border px-2 py-1.5 text-center text-[11px] font-bold transition cursor-pointer ${
                        active
                          ? "border-[#FF5A00] bg-[#FFF2EA] text-[#C2410C] dark:bg-orange-950/60 dark:text-orange-200"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/70">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Pratinjau
              </div>
              <div className="mt-0.5 text-sm font-bold text-[#002B8F] dark:text-sky-300">
                TAMIMA Operations
              </div>
              <div className="text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                INV-2026-0042 · IDR 12,500,000 · Confirmed
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-2 dark:border-slate-800">
              <button
                type="button"
                onClick={resetPrefs}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[10.5px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <RotateCcw size={11} />
                <span>Reset Default</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
