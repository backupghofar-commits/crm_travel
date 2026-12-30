"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FileText } from "lucide-react";
import {
  downloadTableAsCsv,
  downloadTableAsExcel,
  type TableExportPayload,
} from "@/lib/table-export";

export interface TableExportButtonProps {
  getData: () => TableExportPayload;
  disabled?: boolean;
  label?: string;
  size?: "xs" | "sm";
  align?: "left" | "right";
  className?: string;
  onExported?: (format: "csv" | "xls", filename: string) => void;
}

export function TableExportButton({
  getData,
  disabled = false,
  label = "Export",
  size = "sm",
  align = "right",
  className = "",
  onExported,
}: TableExportButtonProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleExport = (fmt: "csv" | "xls") => {
    setOpen(false);
    const payload = getData();
    const outName =
      fmt === "csv" ? downloadTableAsCsv(payload) : downloadTableAsExcel(payload);
    onExported?.(fmt, outName);
  };

  const sizeClasses =
    size === "xs"
      ? "h-7 px-2 text-[10.5px] gap-1 rounded-md"
      : "h-8 px-2.5 text-[11px] gap-1.5 rounded-lg";

  return (
    <div
      ref={wrapRef}
      className={`hhr-no-print relative inline-flex shrink-0 ${className}`}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Ekspor data tabel yang sedang tampil ke CSV atau Excel"
        className={`inline-flex items-center border border-slate-300 bg-white font-bold text-[#002B8F] shadow-xs transition hover:border-[#FF5A00] hover:bg-[#FFF7ED] disabled:cursor-not-allowed disabled:opacity-45 ${sizeClasses}`}
      >
        <Download size={size === "xs" ? 12 : 13} className="text-[#FF5A00]" />
        <span>{label}</span>
        <ChevronDown
          size={size === "xs" ? 11 : 12}
          className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute top-full z-40 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="px-2.5 py-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
            Export Tabel Aktif
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => handleExport("csv")}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[#002B8F] transition hover:bg-slate-100"
          >
            <FileText size={14} className="shrink-0 text-slate-600" />
            <span>Export CSV (.csv)</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => handleExport("xls")}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[#002B8F] transition hover:bg-[#FFF7ED]"
          >
            <FileSpreadsheet size={14} className="shrink-0 text-emerald-700" />
            <span>Export Excel (.xls)</span>
          </button>
        </div>
      )}
    </div>
  );
}
