"use client";

import React, { useEffect, useState } from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import type { TripType } from "@/lib/calc";

export interface RouteLeg {
  id: string;
  from: string;
  to: string;
}

const LEG_JOINER = " // ";

function makeLeg(index: number, from = "", to = ""): RouteLeg {
  return { id: `leg-${index}-${Math.random().toString(36).slice(2, 7)}`, from, to };
}

/**
 * Parses a route string (e.g. "CGK - JED - CGK", "SUB → JED // MED → SUB", "Makkah → Madinah")
 * into structured Origin/Destination legs.
 */
export function parseRouteIntoLegs(raw: string, tripType: TripType): RouteLeg[] {
  const s = String(raw || "").trim();
  const parsed: RouteLeg[] = [];

  if (s) {
    // Explicit multi-leg separators first ("//", "|", or ";")
    const explicitLegs = s
      .split(/\s*(?:\/\/|\||;)\s*/)
      .map((part) => part.trim())
      .filter(Boolean);

    if (explicitLegs.length > 1) {
      explicitLegs.forEach((legText, i) => {
        const stops = legText
          .split(/\s*(?:→|->|➔|\s-\s|-(?=[A-Za-z0-9]{2,}))\s*/)
          .map((t) => t.trim())
          .filter(Boolean);
        parsed.push(makeLeg(i + 1, stops[0] || legText, stops.slice(1).join(" - ") || ""));
      });
    } else {
      const stops = s
        .split(/\s*(?:→|->|➔|\s-\s|-)\s*/)
        .map((t) => t.trim())
        .filter(Boolean);
      if (stops.length === 1) {
        parsed.push(makeLeg(1, stops[0], ""));
      } else if (stops.length === 2) {
        parsed.push(makeLeg(1, stops[0], stops[1]));
      } else if (stops.length === 3 && stops[0].toLowerCase() === stops[2].toLowerCase()) {
        // Classic round-trip format like "CGK - JED - CGK"
        parsed.push(makeLeg(1, stops[0], stops[1]));
        parsed.push(makeLeg(2, stops[1], stops[2]));
      } else if (stops.length >= 3) {
        for (let i = 0; i < stops.length - 1; i++) {
          parsed.push(makeLeg(i + 1, stops[i], stops[i + 1]));
        }
      }
    }
  }

  return normalizeLegsForTripType(parsed, tripType);
}

export function normalizeLegsForTripType(legs: RouteLeg[], tripType: TripType): RouteLeg[] {
  const safe = legs.length > 0 ? legs.map((l) => ({ ...l })) : [makeLeg(1, "", "")];

  if (tripType === "ONE_WAY") {
    return [safe[0]];
  }

  if (tripType === "RETURN") {
    const first = safe[0];
    const second = safe[1]
      ? { ...safe[1] }
      : makeLeg(2, first.to, first.from);
    if (!second.from && first.to) second.from = first.to;
    if (!second.to && first.from) second.to = first.from;
    return [first, second];
  }

  // MULTI: always at least 2 legs
  const multi = [...safe];
  while (multi.length < 2) {
    const prev = multi[multi.length - 1];
    multi.push(makeLeg(multi.length + 1, prev?.to || "", ""));
  }
  return multi;
}

export function formatLegsToRouteString(legs: RouteLeg[], pairSeparator = " → "): string {
  const filled = legs
    .map((l) => {
      const f = l.from.trim();
      const t = l.to.trim();
      if (f && t) return `${f}${pairSeparator}${t}`;
      return f || t;
    })
    .filter(Boolean);
  return filled.join(LEG_JOINER);
}

interface TripRouteFieldsProps {
  tripType: TripType;
  routeValue: string;
  onRouteChange: (nextRoute: string) => void;
  pairSeparator?: string;
  originLabel?: string;
  destLabel?: string;
  originPlaceholder?: string;
  destPlaceholder?: string;
  summaryLabel?: string;
  summaryPlaceholder?: string;
  presets?: ReadonlyArray<string>;
  onPresetSelect?: (preset: string, inferredTripType?: TripType) => void;
  required?: boolean;
  compact?: boolean;
}

export function TripRouteFields({
  tripType,
  routeValue,
  onRouteChange,
  pairSeparator = " → ",
  originLabel = "Asal (Start)",
  destLabel = "Tujuan (End)",
  originPlaceholder = "e.g. CGK",
  destPlaceholder = "e.g. JED",
  summaryLabel = "Ringkasan Rute Lengkap",
  summaryPlaceholder = "Otomatis terisi dari rute di atas",
  presets,
  onPresetSelect,
  required = false,
  compact = false,
}: TripRouteFieldsProps) {
  const [legs, setLegs] = useState<RouteLeg[]>(() =>
    parseRouteIntoLegs(routeValue, tripType)
  );
  const [returnMirrored, setReturnMirrored] = useState<boolean>(true);
  const lastEmittedRef = React.useRef<string>(routeValue);

  // Sync leg count automatically whenever tripType changes
  useEffect(() => {
    setLegs((prev) => {
      const next = normalizeLegsForTripType(prev, tripType);
      if (tripType === "RETURN") {
        setReturnMirrored(true);
      }
      const nextStr = formatLegsToRouteString(next, pairSeparator);
      lastEmittedRef.current = nextStr;
      if (nextStr !== routeValue) {
        onRouteChange(nextStr);
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripType]);

  // Sync back if parent updates routeValue externally (e.g. preset click or manual reset)
  useEffect(() => {
    if (routeValue !== lastEmittedRef.current) {
      lastEmittedRef.current = routeValue;
      setLegs(parseRouteIntoLegs(routeValue, tripType));
    }
  }, [routeValue, tripType]);

  const emitLegs = (nextLegs: RouteLeg[]) => {
    setLegs(nextLegs);
    const nextStr = formatLegsToRouteString(nextLegs, pairSeparator);
    lastEmittedRef.current = nextStr;
    onRouteChange(nextStr);
  };

  const handleLegChange = (idx: number, field: "from" | "to", value: string) => {
    const next = legs.map((l, i) => (i === idx ? { ...l, [field]: value } : { ...l }));
    if (tripType === "RETURN") {
      if (idx === 0 && returnMirrored && next[1]) {
        next[1] = {
          ...next[1],
          from: field === "to" ? value : next[0].to,
          to: field === "from" ? value : next[0].from,
        };
      } else if (idx === 1) {
        setReturnMirrored(false);
      }
    }
    emitLegs(next);
  };

  const handleAddLeg = () => {
    const prev = legs[legs.length - 1];
    emitLegs([...legs, makeLeg(legs.length + 1, prev?.to || "", "")]);
  };

  const handleRemoveLeg = (idx: number) => {
    if (legs.length <= 2) return;
    emitLegs(legs.filter((_, i) => i !== idx));
  };

  const handlePresetClick = (preset: string) => {
    const isRoundTrip = (() => {
      const stops = preset.split(/\s*(?:→|->|➔|\s-\s|-)\s*/).map((t) => t.trim()).filter(Boolean);
      return stops.length === 3 && stops[0].toLowerCase() === stops[2].toLowerCase();
    })();
    const isMulti = preset.includes("//") || preset.includes("|");
    const inferred: TripType | undefined = isMulti ? "MULTI" : isRoundTrip ? "RETURN" : "ONE_WAY";

    const nextTrip = onPresetSelect ? (inferred || tripType) : tripType;
    const nextLegs = parseRouteIntoLegs(preset, nextTrip);
    lastEmittedRef.current = preset;
    setLegs(nextLegs);
    if (onPresetSelect) {
      onPresetSelect(preset, inferred);
    } else {
      onRouteChange(preset);
    }
  };

  const legTitle = (idx: number) => {
    if (tripType === "ONE_WAY") return "Rute Sekali Jalan";
    if (tripType === "RETURN") return idx === 0 ? "Rute Pergi (Outbound)" : "Rute Pulang (Return)";
    return `Rute / Leg ${idx + 1}`;
  };

  const inputClass = compact
    ? "w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-[#002B8F] focus:outline-none"
    : "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#002B8F] focus:outline-none";

  return (
    <div className="space-y-2.5">
      {/* Header badge showing active route count */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
          {tripType === "ONE_WAY"
            ? "1 Kolom Rute · One Way"
            : tripType === "RETURN"
              ? "2 Kolom Rute · Return (Pergi & Pulang)"
              : `${legs.length} Kolom Rute · Multi-Leg`}
        </span>
        {tripType === "MULTI" && (
          <button
            type="button"
            onClick={handleAddLeg}
            className="inline-flex items-center gap-1 rounded-md border border-[#002B8F] bg-[#EEF3FC] px-2.5 py-1 text-[11px] font-bold text-[#002B8F] hover:bg-[#002B8F] hover:text-white transition"
          >
            <Plus size={12} />
            Tambah Rute
          </button>
        )}
      </div>

      {/* Dynamic leg rows */}
      <div className="space-y-2">
        {legs.map((leg, idx) => (
          <div
            key={leg.id}
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5"
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#002B8F]">
                {legTitle(idx)}
              </span>
              {tripType === "MULTI" && legs.length > 2 && (
                <button
                  type="button"
                  onClick={() => handleRemoveLeg(idx)}
                  aria-label={`Hapus rute ${idx + 1}`}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 size={11} />
                  Hapus
                </button>
              )}
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
              <div className="min-w-0">
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  {originLabel}
                </label>
                <input
                  type="text"
                  required={required && idx === 0}
                  placeholder={originPlaceholder}
                  value={leg.from}
                  onChange={(e) => handleLegChange(idx, "from", e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="pb-2 text-slate-400">
                <ArrowRight size={15} />
              </div>
              <div className="min-w-0">
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  {destLabel}
                </label>
                <input
                  type="text"
                  required={required && idx === 0}
                  placeholder={destPlaceholder}
                  value={leg.to}
                  onChange={(e) => handleLegChange(idx, "to", e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Synchronized summary field */}
      <div>
        <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
          {summaryLabel}
        </label>
        <input
          type="text"
          required={required}
          value={routeValue}
          placeholder={summaryPlaceholder}
          onChange={(e) => {
            const val = e.target.value;
            lastEmittedRef.current = val;
            setLegs(parseRouteIntoLegs(val, tripType));
            onRouteChange(val);
          }}
          className={`${inputClass} font-mono text-[#002B8F]`}
        />
      </div>

      {/* Quick preset chips */}
      {presets && presets.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handlePresetClick(preset)}
              className={`rounded-md border px-2 py-1 text-[10.5px] font-bold font-mono transition ${
                routeValue === preset
                  ? "border-[#002B8F] bg-[#002B8F] text-white"
                  : "border-slate-200 bg-slate-50 text-[#002B8F] hover:border-[#002B8F]"
              }`}
            >
              {preset}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
