"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Download, X } from "lucide-react";

/**
 * Shared minimalist icon-only row action button classes so every data table
 * across the app stays compact without eating column width.
 */
export const ROW_ICON_BTN =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-[#002B8F] transition hover:bg-blue-50 cursor-pointer disabled:opacity-50";

export const ROW_ICON_BTN_ACCENT =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#002B8F]/25 bg-[#F4F6F9] text-[#002B8F] transition hover:bg-[#E2E8F5] cursor-pointer disabled:opacity-50";

export const ROW_ICON_BTN_SUCCESS =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-300 bg-emerald-50 text-emerald-800 transition hover:bg-emerald-100 cursor-pointer disabled:opacity-50";

export const ROW_ICON_BTN_WARNING =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-amber-300 bg-amber-50 text-amber-800 transition hover:bg-amber-100 cursor-pointer disabled:opacity-50";

export const ROW_ICON_BTN_DANGER =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-300 bg-rose-50 text-rose-800 transition hover:bg-rose-100 cursor-pointer disabled:opacity-50";

/**
 * Lightweight reusable batch-selection state hook for any data table.
 */
export function useTableSelection<T extends string | number>() {
  const [selectedIds, setSelectedIds] = useState<T[]>([]);

  const selectedSet = useMemo(() => new Set<T>(selectedIds), [selectedIds]);

  const toggle = useCallback((id: T) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const toggleAll = useCallback((visibleIds: T[]) => {
    setSelectedIds((prev) => {
      const prevSet = new Set(prev);
      const allChecked = visibleIds.length > 0 && visibleIds.every((id) => prevSet.has(id));
      if (allChecked) {
        const visibleSet = new Set(visibleIds);
        return prev.filter((id) => !visibleSet.has(id));
      }
      const next = new Set(prev);
      for (const id of visibleIds) next.add(id);
      return Array.from(next);
    });
  }, []);

  const clear = useCallback(() => setSelectedIds([]), []);

  const isSelected = useCallback((id: T) => selectedSet.has(id), [selectedSet]);

  const areAllSelected = useCallback(
    (visibleIds: T[]) => visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id)),
    [selectedSet]
  );

  return {
    selectedIds,
    selectedSet,
    count: selectedIds.length,
    toggle,
    toggleAll,
    clear,
    isSelected,
    areAllSelected,
    setSelectedIds,
  };
}

/**
 * Downloads selected table rows as a UTF-8 CSV file.
 */
export function downloadBatchCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
) {
  const escape = (val: string | number | boolean | null | undefined) => {
    const s = val === null || val === undefined ? "" : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Compact inline batch action bar shown above any data table when >=1 row is checked.
 */
export function BatchActionBar({
  count,
  totalFiltered,
  label = "baris",
  onSelectAll,
  onExportCsv,
  onClear,
  extraActions,
}: {
  count: number;
  totalFiltered?: number;
  label?: string;
  onSelectAll?: () => void;
  onExportCsv?: () => void;
  onClear: () => void;
  extraActions?: ReactNode;
}) {
  if (count <= 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#002B8F] bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-3.5 py-2 text-white">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-md bg-[#FF5A00] px-2 py-0.5 text-[11px] font-extrabold text-white">
          {count} {label} dipilih
        </span>
        {onSelectAll && typeof totalFiltered === "number" && count < totalFiltered && (
          <button
            type="button"
            onClick={onSelectAll}
            className="text-[11px] font-semibold text-sky-200 underline hover:text-white cursor-pointer"
          >
            Pilih semua ({totalFiltered})
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {extraActions}
        {onExportCsv && (
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-white/25 cursor-pointer"
          >
            <Download size={12} />
            <span>Export CSV</span>
          </button>
        )}
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X size={12} />
          <span>Batal</span>
        </button>
      </div>
    </div>
  );
}
