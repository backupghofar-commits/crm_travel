"use client";

import React from "react";
import { Check, LayoutTemplate, AlignJustify, List, GitCommitVertical } from "lucide-react";
import {
  DOC_DESIGN_TEMPLATES,
  type DocDesignTemplate,
  type DocLayoutStyle,
  type DocTemplateId,
} from "@/lib/doc-design-presets";
import type { DocumentDensity, DocumentFontFamily } from "@/lib/invoice";

function MiniSheetThumb({ tpl }: { tpl: DocDesignTemplate }) {
  return (
    <div
      className="relative mb-1.5 h-10 w-full overflow-hidden rounded border bg-white p-1"
      style={{
        borderColor: tpl.border,
        borderWidth: tpl.headerLayout === "framed" ? "2px" : "1px",
        borderStyle: tpl.headerLayout === "framed" ? "double" : "solid",
      }}
    >
      {/* Header strip */}
      {tpl.headerLayout === "banner" ? (
        <div
          className="mb-1 h-3 w-full rounded-[2px]"
          style={{ background: tpl.primary }}
        />
      ) : tpl.headerLayout === "ribbon" ? (
        <>
          <div className="mb-0.5 h-1 w-full" style={{ background: tpl.accent }} />
          <div
            className="mb-1 h-2 w-2/3 rounded-[1px]"
            style={{ background: tpl.primary }}
          />
        </>
      ) : tpl.headerLayout === "minimal_rule" ? (
        <div
          className="mb-1 flex items-center justify-between border-b pb-0.5"
          style={{ borderColor: tpl.primary }}
        >
          <span className="h-1.5 w-8 rounded-[1px]" style={{ background: tpl.primary }} />
          <span className="h-1 w-4 rounded-[1px]" style={{ background: tpl.accent }} />
        </div>
      ) : tpl.headerLayout === "compact_strip" ? (
        <div
          className="mb-1 flex items-center justify-between px-0.5 py-0.5"
          style={{ background: tpl.softBg, borderLeft: `2px solid ${tpl.primary}` }}
        >
          <span className="h-1 w-9 rounded-[1px]" style={{ background: tpl.primary }} />
          <span className="h-1 w-3 rounded-[1px]" style={{ background: tpl.accent }} />
        </div>
      ) : (
        <div
          className="mb-1 flex items-center justify-between border-b-2 pb-0.5"
          style={{ borderColor: tpl.primary }}
        >
          <span className="h-2 w-9 rounded-[1px]" style={{ background: tpl.primary }} />
          <span className="h-1.5 w-5 rounded-[1px]" style={{ background: tpl.accent }} />
        </div>
      )}

      {/* Body lines & mini table */}
      <div className="space-y-0.5">
        <div className="flex gap-0.5">
          <span
            className="h-1.5 flex-1 rounded-[1px]"
            style={{
              background:
                tpl.tableStyle === "minimal_lines" ? tpl.softBg : tpl.primary,
              opacity: tpl.tableStyle === "minimal_lines" ? 1 : 0.85,
            }}
          />
          <span
            className="h-1.5 w-4 rounded-[1px]"
            style={{ background: tpl.accent, opacity: 0.7 }}
          />
        </div>
        <div className="h-1 w-full rounded-[1px]" style={{ background: tpl.softBg }} />
        <div className="h-1 w-4/5 rounded-[1px]" style={{ background: tpl.border, opacity: 0.6 }} />
      </div>
    </div>
  );
}

export function DocTemplatePicker({
  value,
  onChange,
  includeOriginalOption = false,
  compact = false,
  itineraryLayout,
  onItineraryLayoutChange,
  showWatermark,
  onShowWatermarkChange,
  watermarkText,
  onWatermarkTextChange,
  showSignature,
  onShowSignatureChange,
  fontOverride,
  onFontOverrideChange,
  densityOverride,
  onDensityOverrideChange,
  label = "Template Desain & Layout (Opsional)",
}: {
  value: DocTemplateId | "default";
  onChange: (next: DocTemplateId | "default") => void;
  includeOriginalOption?: boolean;
  compact?: boolean;
  itineraryLayout?: DocLayoutStyle;
  onItineraryLayoutChange?: (next: DocLayoutStyle) => void;
  showWatermark?: boolean;
  onShowWatermarkChange?: (next: boolean) => void;
  watermarkText?: string;
  onWatermarkTextChange?: (next: string) => void;
  showSignature?: boolean;
  onShowSignatureChange?: (next: boolean) => void;
  fontOverride?: DocumentFontFamily | "";
  onFontOverrideChange?: (next: DocumentFontFamily | undefined) => void;
  densityOverride?: DocumentDensity | "";
  onDensityOverrideChange?: (next: DocumentDensity | undefined) => void;
  label?: string;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 text-[10.5px] font-extrabold tracking-wider text-slate-700 uppercase">
          <LayoutTemplate size={12} className="text-[#0f284e]" />
          <span>{label}</span>
        </label>
        <span className="text-[10px] font-semibold text-slate-500">
          Opsional
        </span>
      </div>

      <div
        className={
          compact
            ? "grid grid-cols-2 gap-1.5"
            : "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
        }
      >
        {includeOriginalOption && (
          <button
            type="button"
            onClick={() => onChange("default")}
            className={`cursor-pointer rounded-lg border p-2 text-left transition ${
              value === "default"
                ? "border-[#002B8F] bg-blue-50/70 ring-1 ring-[#002B8F]"
                : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <div className="mb-1.5 flex h-10 w-full items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-[10px] font-bold text-slate-500">
              Bawaan Asli
            </div>
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-[10.5px] font-extrabold text-slate-900">
                Original
              </span>
              {value === "default" && (
                <Check size={12} className="shrink-0 text-[#002B8F]" />
              )}
            </div>
            <div className="truncate text-[9.5px] text-slate-500">
              Format default modul
            </div>
          </button>
        )}

        {DOC_DESIGN_TEMPLATES.map((tpl) => {
          const selected = value === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onChange(tpl.id)}
              title={tpl.description}
              className={`cursor-pointer rounded-lg border p-2 text-left transition ${
                selected
                  ? "border-[#002B8F] bg-blue-50/60 ring-1 ring-[#002B8F]"
                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <MiniSheetThumb tpl={tpl} />
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[10.5px] font-extrabold text-slate-900">
                  {tpl.shortName}
                </span>
                {selected ? (
                  <Check size={12} className="shrink-0 text-[#002B8F]" />
                ) : (
                  <span
                    className="rounded px-1 text-[8.5px] font-bold"
                    style={{
                      background: tpl.softBg,
                      color: tpl.primary,
                      border: `1px solid ${tpl.border}`,
                    }}
                  >
                    {tpl.badge}
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full border border-white shadow-xs"
                  style={{ background: tpl.primary }}
                />
                <span
                  className="h-2 w-2 rounded-full border border-white shadow-xs"
                  style={{ background: tpl.accent }}
                />
                <span className="truncate text-[9px] text-slate-500 capitalize">
                  {tpl.fontFamily} · {tpl.density}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {(onItineraryLayoutChange ||
        onShowWatermarkChange ||
        onShowSignatureChange ||
        onFontOverrideChange ||
        onDensityOverrideChange) && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-2 text-[10.5px]">
          {onFontOverrideChange && (
            <div className="flex items-center gap-1">
              <span className="font-bold text-slate-600">Font:</span>
              <select
                value={fontOverride || ""}
                onChange={(e) => {
                  const v = e.target.value;
                  onFontOverrideChange(
                    v === "sans" || v === "serif" || v === "mono" ? v : undefined
                  );
                }}
                className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-800"
              >
                <option value="">Auto</option>
                <option value="sans">Sans</option>
                <option value="serif">Serif</option>
                <option value="mono">Mono</option>
              </select>
            </div>
          )}

          {onDensityOverrideChange && (
            <div className="flex items-center gap-1">
              <span className="font-bold text-slate-600">Spasi:</span>
              <select
                value={densityOverride || ""}
                onChange={(e) => {
                  const v = e.target.value;
                  onDensityOverrideChange(
                    v === "compact" || v === "standard" || v === "spacious"
                      ? v
                      : undefined
                  );
                }}
                className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-800"
              >
                <option value="">Auto</option>
                <option value="compact">Padat</option>
                <option value="standard">Standar</option>
                <option value="spacious">Lega</option>
              </select>
            </div>
          )}

          {onItineraryLayoutChange && itineraryLayout && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-slate-600">Layout Itinerary:</span>
              <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
                {(
                  [
                    { id: "cards" as const, label: "Kartu", Icon: AlignJustify },
                    { id: "table" as const, label: "Tabel", Icon: List },
                    { id: "timeline" as const, label: "Timeline", Icon: GitCommitVertical },
                  ] as const
                ).map(({ id, label: lbl, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onItineraryLayoutChange(id)}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-bold transition ${
                      itineraryLayout === id
                        ? "bg-[#0f284e] text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Icon size={11} />
                    <span>{lbl}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {onShowSignatureChange && typeof showSignature === "boolean" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={showSignature}
                onChange={(e) => onShowSignatureChange(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#0f284e]"
              />
              <span>Tanda Tangan</span>
            </label>
          )}

          {onShowWatermarkChange && typeof showWatermark === "boolean" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={showWatermark}
                  onChange={(e) => onShowWatermarkChange(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0f284e]"
                />
                <span>Watermark</span>
              </label>
              {showWatermark && onWatermarkTextChange && (
                <input
                  type="text"
                  value={watermarkText || ""}
                  onChange={(e) => onWatermarkTextChange(e.target.value)}
                  placeholder="DOKUMEN RESMI"
                  className="w-28 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-800"
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
