"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckSquare,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Square,
  TrainFront,
  Users,
  X,
} from "lucide-react";
import type { HhrTicketView } from "@/lib/hhr-ticket-model";
import {
  executeReportPrint,
  getPaperDimensionsMm,
  type PaperSize,
  type PrintOrientationMode,
} from "@/lib/print-layout";
import { HhrBoardingPass } from "./hhr-boarding-pass";
import { HhrGroupManifest } from "./hhr-group-manifest";
import { TicketDocument } from "./hhr-ticket-view";

export type GroupDocType =
  | "boarding-pass"
  | "manifest"
  | "official-doc"
  | "bundle";

interface HhrGroupPrintProps {
  bookingCode: string;
  onClose: () => void;
  onToast?: (message: string) => void;
}

export function HhrGroupPrint({
  bookingCode,
  onClose,
  onToast,
}: HhrGroupPrintProps) {
  const [mounted, setMounted] = useState(false);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const [tickets, setTickets] = useState<HhrTicketView[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [error, setError] = useState("");
  const [docType, setDocType] = useState<GroupDocType>("boarding-pass");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [dedup, setDedup] = useState(true);
  const [passLayout, setPassLayout] = useState<"1-per-page" | "2-per-page">("1-per-page");
  const [showFare, setShowFare] = useState(true);
  const [showQrMeta, setShowQrMeta] = useState(true);
  const [agentTitle, setAgentTitle] = useState("");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [orientationMode, setOrientationMode] = useState<PrintOrientationMode>("auto");
  const [outputMode, setOutputMode] = useState<"print" | "pdf">("print");
  const [operator, setOperator] = useState("");

  useEffect(() => {
    setMounted(true);
    setOperator(window.localStorage.getItem("tamima-hhr-operator") || "Petugas Tamima");
    setAgentTitle(window.localStorage.getItem("tamima-hhr-agent-title") || "");
    setShowFare(window.localStorage.getItem("tamima-hhr-show-fare") !== "0");
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const loadGroupTickets = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch(
        `/api/hhr/tickets/group/${encodeURIComponent(bookingCode.trim())}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gagal memuat tiket grup.");
      const list = (data.tickets || []) as HhrTicketView[];
      setTickets(list);

      const ids = new Set<number>();
      const seen = new Set<string>();
      for (const t of list) {
        const num = t.ticketNumber || String(t.id);
        if (!seen.has(num)) {
          seen.add(num);
          ids.add(t.id);
        }
      }
      setSelectedIds(ids);
    } catch (err: any) {
      setError(err?.message || "Gagal mengambil data tiket rombongan.");
    } finally {
      setLoading(false);
    }
  }, [bookingCode]);

  useEffect(() => {
    void loadGroupTickets();
  }, [loadGroupTickets]);

  const displayedTickets = useMemo(() => {
    if (!dedup) return tickets;
    const seen = new Set<string>();
    const res: HhrTicketView[] = [];
    for (const t of tickets) {
      const key = t.ticketNumber || String(t.id);
      if (!seen.has(key)) {
        seen.add(key);
        res.push(t);
      }
    }
    return res;
  }, [tickets, dedup]);

  const activeTickets = useMemo(() => {
    return displayedTickets.filter((t) => selectedIds.has(t.id));
  }, [displayedTickets, selectedIds]);

  const toggleSelectAll = () => {
    if (selectedIds.size === displayedTickets.length && displayedTickets.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(displayedTickets.map((t) => t.id)));
    }
  };

  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePrint = () => {
    if (!activeTickets.length) return;
    const typeLabel =
      docType === "boarding-pass"
        ? "BOARDING-PASSES"
        : docType === "manifest"
        ? "PASSENGER-MANIFEST"
        : docType === "official-doc"
        ? "OFFICIAL-TICKETS"
        : "GROUP-BUNDLE";

    void apiFetch("/api/hhr/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "PRINT",
        actor: operator.trim() || "Operator Tamima",
        bookingCode,
        detail: `Cetak dokumen grup: ${docType} (${activeTickets.length} tiket terpilih, tarif ${showFare ? "tampil" : "disembunyikan"}).`,
        result: "PRINTED",
      }),
    }).catch(() => undefined);

    executeReportPrint({
      targetElement: paperRef.current,
      orientationMode,
      paperSize,
      marginPreset: "compact",
      scaleMode: "auto",
      documentTitle: `TAMIMA-${typeLabel}-${bookingCode}`,
      isPrintDocumentModal: true,
    });
  };

  const handleExportGroupPdf = async () => {
    if (!activeTickets.length || exportingPdf) return;
    setExportingPdf(true);
    onToast?.(`Menyiapkan PDF ${activeTickets.length} tiket rombongan...`);
    try {
      const res = await apiFetch("/api/hhr/tickets/batch-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketIds: activeTickets.map((t) => t.id),
          hideFare: !showFare,
          customTitle: agentTitle.trim() || undefined,
          actor: operator.trim() || "Operator Tamima",
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Gagal membuat PDF rombongan.");
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `TAMIMA-HHR-GROUP-${bookingCode.replace(/[^A-Za-z0-9._-]+/g, "_")}-${activeTickets.length}TIKET.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      onToast?.(`PDF ${activeTickets.length} tiket rombongan berhasil diunduh.`);
    } catch (err: any) {
      onToast?.(err?.message || "Gagal mengunduh PDF rombongan.");
    } finally {
      setExportingPdf(false);
    }
  };

  const paperDims = getPaperDimensionsMm(
    paperSize,
    orientationMode === "landscape" || (orientationMode === "auto" && docType === "manifest")
      ? "landscape"
      : "portrait"
  );

  const modalNode = (
    <div className="print-doc-portal-root print-doc-overlay group-print-modal fixed inset-0 z-[95] flex flex-col bg-slate-900/75 backdrop-blur-xs print:static print:inset-auto print:z-auto print:bg-white print:block print:overflow-visible">
      {/* TOP CONTROLS & TOOLBAR (SCREEN ONLY) */}
      <div className="hhr-no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3 shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            title="Tutup jendela cetak grup"
          >
            <X size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Pusat Cetak &amp; Ekspor Rombongan
              </span>
              <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[9px] font-extrabold text-sky-800">
                Booking: {bookingCode}
              </span>
            </div>
            <h1 className="text-base font-black text-slate-900">
              Cetak Boarding Pass &amp; Dokumen Grup
            </h1>
          </div>
        </div>

        {/* DOCUMENT TYPE SELECTOR */}
        <div className="segmented" role="group" aria-label="Tipe Dokumen Grup">
          <button
            type="button"
            className={docType === "boarding-pass" ? "selected" : ""}
            onClick={() => setDocType("boarding-pass")}
          >
            <TrainFront size={13} className="mr-1 inline text-amber-500" />
            Boarding Pass
          </button>
          <button
            type="button"
            className={docType === "manifest" ? "selected" : ""}
            onClick={() => setDocType("manifest")}
          >
            <FileSpreadsheet size={13} className="mr-1 inline text-emerald-600" />
            Manifest
          </button>
          <button
            type="button"
            className={docType === "official-doc" ? "selected" : ""}
            onClick={() => setDocType("official-doc")}
          >
            <FileText size={13} className="mr-1 inline text-blue-600" />
            Dokumen Resmi
          </button>
          <button
            type="button"
            className={docType === "bundle" ? "selected" : ""}
            onClick={() => setDocType("bundle")}
            title="Cetak Manifest + Semua Boarding Pass dalam 1 dokumen"
          >
            Paket Lengkap
          </button>
        </div>

        {/* MODE TOGGLE (PRINT vs EXPORT PDF) & PRIMARY ACTIONS */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setOutputMode("print")}
              className={`rounded-md px-2.5 py-1 font-bold transition ${
                outputMode === "print" ? "bg-[#002B8F] text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Mode Print
            </button>
            <button
              type="button"
              onClick={() => setOutputMode("pdf")}
              className={`rounded-md px-2.5 py-1 font-bold transition ${
                outputMode === "pdf" ? "bg-[#FF5A00] text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Mode Export PDF
            </button>
          </div>

          <button
            type="button"
            onClick={outputMode === "pdf" ? handleExportGroupPdf : handlePrint}
            disabled={activeTickets.length === 0 || exportingPdf}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-black shadow-md transition disabled:opacity-50 active:scale-95 ${
              outputMode === "pdf"
                ? "bg-[#FF5A00] text-white hover:bg-[#E04E00]"
                : "bg-[#002B8F] text-[#FFE01B] hover:bg-slate-800"
            }`}
          >
            {exportingPdf ? (
              <Loader2 size={14} className="animate-spin" />
            ) : outputMode === "pdf" ? (
              <Download size={14} />
            ) : (
              <Printer size={14} />
            )}
            {outputMode === "pdf"
              ? `Download PDF (${activeTickets.length} Tiket)`
              : `Cetak Sekarang (${activeTickets.length} Dokumen)`}
          </button>

          {outputMode === "print" ? (
            <button
              type="button"
              onClick={handleExportGroupPdf}
              disabled={activeTickets.length === 0 || exportingPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download size={13} className="text-[#16325c]" /> PDF
            </button>
          ) : (
            <button
              type="button"
              onClick={handlePrint}
              disabled={activeTickets.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer size={13} className="text-[#16325c]" /> Print
            </button>
          )}
        </div>
      </div>

      {/* SUB-HEADER: CONTENT TOGGLES, PAPER SETTINGS & SELECTION */}
      <div className="hhr-no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-2.5 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={toggleSelectAll}
            className="inline-flex items-center gap-1.5 font-bold text-[#16325c] hover:underline"
          >
            {selectedIds.size === displayedTickets.length && displayedTickets.length > 0 ? (
              <CheckSquare size={15} className="text-[#16325c]" />
            ) : (
              <Square size={15} className="text-slate-400" />
            )}
            <span>
              {selectedIds.size === displayedTickets.length && displayedTickets.length > 0
                ? "Batalkan Semua"
                : "Pilih Semua"}
            </span>
          </button>

          <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={dedup}
              onChange={(e) => setDedup(e.target.checked)}
              className="accent-[#FF5A00]"
            />
            <span>Saring Duplikat ({displayedTickets.length})</span>
          </label>

          <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showFare}
              onChange={(e) => {
                setShowFare(e.target.checked);
                window.localStorage.setItem("tamima-hhr-show-fare", e.target.checked ? "1" : "0");
              }}
              className="accent-[#FF5A00]"
            />
            <span>Tampilkan Harga &amp; VAT</span>
          </label>

          <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showQrMeta}
              onChange={(e) => setShowQrMeta(e.target.checked)}
              className="accent-[#FF5A00]"
            />
            <span>Tampilkan Info QR Asli</span>
          </label>

          <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-500">
            <span className="font-bold uppercase tracking-wider text-[10px]">Judul Agen</span>
            <input
              type="text"
              value={agentTitle}
              onChange={(e) => {
                setAgentTitle(e.target.value);
                window.localStorage.setItem("tamima-hhr-agent-title", e.target.value);
              }}
              maxLength={120}
              placeholder="Nama produk agent..."
              className="h-6 w-40 bg-transparent text-[11px] font-bold text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400"
            />
            {agentTitle && (
              <button
                type="button"
                onClick={() => {
                  setAgentTitle("");
                  window.localStorage.setItem("tamima-hhr-agent-title", "");
                }}
                className="text-slate-400 hover:text-slate-700"
                title="Reset ke judul default"
              >
                <X size={11} />
              </button>
            )}
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(docType === "boarding-pass" || docType === "bundle") && (
            <select
              value={passLayout}
              onChange={(e) => setPassLayout(e.target.value as "1-per-page" | "2-per-page")}
              className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 outline-none"
              aria-label="Tata letak boarding pass"
            >
              <option value="1-per-page">1 Pass / Halaman</option>
              <option value="2-per-page">2 Pass / Halaman</option>
            </select>
          )}

          <select
            value={paperSize}
            onChange={(e) => setPaperSize(e.target.value as PaperSize)}
            className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 outline-none"
            aria-label="Ukuran Kertas"
          >
            <option value="A4">Kertas: A4</option>
            <option value="LETTER">Kertas: Letter</option>
            <option value="LEGAL">Kertas: Legal</option>
          </select>

          <select
            value={orientationMode}
            onChange={(e) => setOrientationMode(e.target.value as PrintOrientationMode)}
            className="h-7 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 outline-none"
            aria-label="Orientasi Halaman"
          >
            <option value="auto">Orientasi: Auto</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>

          <label className="flex items-center gap-1 text-[11px] text-slate-500">
            <span>Operator:</span>
            <input
              value={operator}
              onChange={(e) => {
                setOperator(e.target.value);
                window.localStorage.setItem("tamima-hhr-operator", e.target.value);
              }}
              className="h-7 w-28 rounded-md border border-slate-300 bg-white px-2 text-[11px] text-slate-800 outline-none"
              placeholder="Nama petugas"
            />
          </label>
        </div>
      </div>

      {/* PASSENGER SELECTION DRAWER / CHIPS */}
      <div className="hhr-no-print max-h-24 overflow-y-auto border-b border-slate-200 bg-white px-6 py-2 shrink-0">
        <div className="flex flex-wrap gap-1.5">
          {displayedTickets.map((t, idx) => {
            const name =
              (t.fields?.passengerName?.value as string) ||
              t.rows?.find((r) => r.key === "passenger")?.display ||
              "Jamaah";
            const isChecked = selectedIds.has(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleSelectOne(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                  isChecked
                    ? "bg-[#16325c] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                <span>{idx + 1}.</span>
                <span>{name}</span>
                <span className="font-mono text-[9.5px] opacity-80">
                  ({(t.ticketNumber || String(t.id)).slice(-4)})
                </span>
                {t.status === "VERIFIED" && <Check size={11} className="text-emerald-300" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* DOCUMENT PREVIEW & PRINT CANVAS */}
      <div className="print-doc-body flex-1 overflow-y-auto bg-slate-200/80 p-6 print:overflow-visible print:bg-white print:p-0">
        {loading && (
          <div className="hhr-no-print flex h-64 flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 size={32} className="animate-spin text-[#16325c]" />
            <span className="text-xs font-bold">Memuat seluruh tiket rombongan {bookingCode}…</span>
          </div>
        )}

        {error && (
          <div className="hhr-no-print mx-auto max-w-xl rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700">
            <AlertCircle size={16} className="mb-1 text-red-600" />
            <p className="font-bold">Gagal memuat dokumen grup:</p>
            <p>{error}</p>
          </div>
        )}

        {!loading && !error && activeTickets.length === 0 && (
          <div className="hhr-no-print mx-auto max-w-md rounded-xl bg-white p-8 text-center shadow-sm">
            <Users size={36} className="mx-auto text-slate-300" />
            <h3 className="mt-2 text-sm font-bold text-slate-700">Tidak ada penumpang terpilih</h3>
            <p className="mt-1 text-xs text-slate-500">
              Pilih minimal satu jamaah di atas untuk mencetak atau mengekspor dokumen rombongan.
            </p>
            <button
              type="button"
              onClick={toggleSelectAll}
              className="mt-3 rounded-lg bg-[#16325c] px-3 py-1.5 text-xs font-bold text-white"
            >
              Pilih Semua Penumpang
            </button>
          </div>
        )}

        <div
          ref={paperRef}
          className="print-paper-target mx-auto"
          style={{
            maxWidth: `${paperDims.widthMm}mm`,
          }}
        >
          {!loading && !error && activeTickets.length > 0 && (
            <>
              {docType === "manifest" && (
                <div className="group-print-page">
                  <HhrGroupManifest
                    bookingCode={bookingCode}
                    tickets={activeTickets}
                    operator={operator}
                    showFare={showFare}
                    customTitle={agentTitle}
                  />
                </div>
              )}

              {docType === "boarding-pass" && (
                <div
                  className={
                    passLayout === "2-per-page"
                      ? "grid grid-cols-1 gap-6 md:grid-cols-2 print:grid-cols-2 print:gap-4"
                      : "flex flex-col items-center gap-8 print:block print:gap-0"
                  }
                >
                  {activeTickets.map((ticket) => (
                    <div
                      key={ticket.id}
                      className={
                        passLayout === "1-per-page"
                          ? "group-print-page w-full flex justify-center mb-6 print:mb-0"
                          : "w-full flex justify-center mb-4 print:break-inside-avoid print:mb-2"
                      }
                    >
                      <HhrBoardingPass
                        view={ticket}
                        hideActions={true}
                        showFare={showFare}
                        showQrMeta={showQrMeta}
                        customTitle={agentTitle}
                        className="w-full my-0 print:my-0 shadow-lg print:shadow-none"
                      />
                    </div>
                  ))}
                </div>
              )}

              {docType === "official-doc" && (
                <div className="flex flex-col items-center gap-8 print:block print:gap-0">
                  {activeTickets.map((ticket) => (
                    <div key={ticket.id} className="group-print-page w-full mb-8 print:mb-0">
                      <TicketDocument
                        view={ticket}
                        showFare={showFare}
                        showQrMeta={showQrMeta}
                        hideEditButtons={true}
                        customTitle={agentTitle}
                      />
                    </div>
                  ))}
                </div>
              )}

              {docType === "bundle" && (
                <div className="space-y-8 print:space-y-0">
                  <div className="group-print-page mb-8 print:mb-0">
                    <HhrGroupManifest
                      bookingCode={bookingCode}
                      tickets={activeTickets}
                      operator={operator}
                      showFare={showFare}
                      customTitle={agentTitle}
                    />
                  </div>

                  <div
                    className={
                      passLayout === "2-per-page"
                        ? "grid grid-cols-1 gap-6 md:grid-cols-2 print:grid-cols-2 print:gap-4"
                        : "flex flex-col items-center gap-8 print:block print:gap-0"
                    }
                  >
                    {activeTickets.map((ticket) => (
                      <div
                        key={ticket.id}
                        className={
                          passLayout === "1-per-page"
                            ? "group-print-page w-full flex justify-center mb-6 print:mb-0"
                            : "w-full flex justify-center mb-4 print:break-inside-avoid print:mb-2"
                        }
                      >
                        <HhrBoardingPass
                          view={ticket}
                          hideActions={true}
                          showFare={showFare}
                          showQrMeta={showQrMeta}
                          customTitle={agentTitle}
                          className="w-full my-0 print:my-0 shadow-lg print:shadow-none"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (!mounted || typeof document === "undefined") {
    return null;
  }

  return createPortal(modalNode, document.body);
}
