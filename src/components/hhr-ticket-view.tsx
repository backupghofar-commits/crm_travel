"use client";

import { apiFetch } from "@/lib/api-auth";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, Archive, ArchiveRestore, ArrowLeft, BadgeCheck, Calculator, Check, CheckSquare, ChevronLeft, ChevronRight, CopyCheck, Edit3, Eye, EyeOff, FileSpreadsheet, FileText, Loader2, Plus, Printer, QrCode, RefreshCw, Save, Search, ShieldCheck, Square, TrainFront, Trash2, Users, X } from "lucide-react";
import { HhrBoardingPass } from "@/components/hhr-boarding-pass";
import { HhrGroupPrint } from "@/components/hhr-group-print";
import { HhrGroupManifest } from "@/components/hhr-group-manifest";
import { HhrQrImage } from "@/components/hhr-qr-image";
import { FloatingPrintPreviewModal, type PreviewExportFormat } from "@/components/print-preview-modal";
import { TableExportButton } from "@/components/table-export-button";
import { buildGenericPreviewWhatsAppContext } from "@/lib/whatsapp-draft";
import {
  QR_MATCH_LABEL,
  computeJourneyDuration,
  deduplicateQrAssets,
  formatTimeDisplay,
  resolveStationEndpoint,
  type DisplayRow, type HhrTicketListItem, type HhrTicketListResponse, type HhrTicketView, type QrAssetView, type RowKey, type TicketStatus,
} from "@/lib/hhr-ticket-model";

/* ==========================================================================
   TAMIMA HHR TICKET VIEW  (presentation layer)
   - Data: extracted ORIGINAL ticket fields (Phase 4) + status (Phase 5).
   - QR:   the ORIGINAL QR image stored in Phase 3, shown through its read-only
           image URL. This file contains no QR generator, canvas or SVG drawing
           of a QR, so a QR can only ever appear as that stored image.
   - It reads and prints. It never writes, re-runs extraction, or edits sources.
   ========================================================================== */

const MATCH_TONE: Record<string, string> = {
  BOTH: "bg-emerald-100 text-emerald-700", TICKET_NUMBER: "bg-emerald-100 text-emerald-700", BOOKING_CODE: "bg-emerald-100 text-emerald-700", PAGE: "bg-slate-100 text-slate-500",
};

function StatusBadge({ status }: { status: TicketStatus }) {
  if (status === "VERIFIED") {
    return <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700"><BadgeCheck size={11} /> VERIFIED</span>;
  }
  if (status === "ARCHIVED") {
    return <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-700"><Archive size={11} /> ARCHIVED</span>;
  }
  return <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800"><AlertTriangle size={11} /> REVIEW_REQUIRED</span>;
}

/* ------------------------------ ticket document ----------------------------- */

function Cell({ row, valueClass = "text-[13px] font-bold", className = "" }: { row: DisplayRow | undefined; valueClass?: string; className?: string }) {
  if (!row) return null;
  return (
    <div className={`min-w-0 border-b border-slate-100 pb-2 ${className}`}>
      <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{row.label}</dt>
      <dd data-field={row.key} data-missing={row.missing ? "true" : undefined} className={`mt-0.5 break-words ${row.missing ? "text-slate-300" : "text-slate-900"} ${valueClass}`}>{row.display}</dd>
      {row.asRead && <div className="hhr-screen-only mt-0.5 text-[9px] text-slate-400">teks asli: “{row.asRead}”</div>}
    </div>
  );
}

function QrImage({ asset, size, onStatus }: { asset: QrAssetView; size: number; onStatus?: (id: number, ok: boolean) => void }) {
  const sizeClass = size <= 80 ? "h-[72px] w-[72px]" : "h-[200px] w-[200px]";
  const padClass = size <= 80 ? "p-1" : "p-2";
  return (
    <div className={`hhr-qr-frame mx-auto my-2 inline-block rounded border border-slate-200 bg-white ${padClass}`}>
      <HhrQrImage
        src={asset.imageUrl}
        hd
        dataQrAsset={asset.id}
        alt={`QR asli HHR #${asset.id}`}
        width={size}
        height={size}
        className={sizeClass}
        onLoad={() => onStatus?.(asset.id, true)}
        onError={() => onStatus?.(asset.id, false)}
        fallback={
          <div className={`grid place-items-center bg-red-50 p-2 text-center text-[10px] font-bold text-red-700 ${sizeClass}`}>
            {asset.imageUrl ? "Gambar QR asli gagal dimuat" : "Gambar QR asli belum tersedia"}
          </div>
        }
      />
    </div>
  );
}

function QrCard({ view, onStatus, showMeta = true }: { view: HhrTicketView; onStatus?: (id: number, ok: boolean) => void; showMeta?: boolean }) {
  // Deduplicate QRs: if multiple identical QRs exist on the document, only show 1 QR to save scanning time and limits
  const uniqueAssets = useMemo(() => deduplicateQrAssets(view.qr.assets), [view.qr.assets]);

  const [primary, ...extras] = uniqueAssets;
  const duplicatesConsolidated = view.qr.assets.length > uniqueAssets.length;

  return (
    <aside data-qr-card className="rounded-lg border border-slate-200 p-3 text-center">
      <div className="flex items-center justify-center gap-1.5">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#16325c]">QR Asli HHR</span>
        {duplicatesConsolidated && (
          <span className="rounded bg-emerald-100 px-1 py-0.2 text-[8px] font-bold text-emerald-800" title="QR duplikat dalam file telah digabungkan menjadi 1 untuk menghemat scan">
            1 QR Unik
          </span>
        )}
      </div>
      {primary ? (
        <>
          <QrImage asset={primary} size={200} onStatus={onStatus} />
          {showMeta && (
            <>
              <p className="text-[9px] leading-snug text-slate-500">Gambar asli dari dokumen sumber — tidak dibuat ulang, tidak diubah.</p>
              {duplicatesConsolidated && (
                <p className="mt-0.5 text-[8.5px] font-semibold text-emerald-700 bg-emerald-50/80 rounded py-0.5 px-1">
                  ✓ Duplikat QR dalam file digabungkan (hanya 1 QR ditampilkan untuk hemat limit scan)
                </p>
              )}
              <p className="mt-1 font-mono text-[8px] text-slate-400">sha256 {(primary.imageChecksum ?? "").slice(0, 16)}…</p>
              <p className="mt-0.5 text-[9px] text-slate-500">{view.source.fileName ?? `dokumen #${view.source.documentId}`} · hal. {view.source.page}</p>
              <p className={`mx-auto mt-1 inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${MATCH_TONE[primary.match]}`}>{QR_MATCH_LABEL[primary.match]}</p>
            </>
          )}
          {extras.length > 0 && (
            <div className="mt-2 flex flex-wrap justify-center gap-2 border-t border-slate-100 pt-2">
              {extras.map((asset) => (
                <div key={asset.id} className="text-center">
                  <QrImage asset={asset} size={72} onStatus={onStatus} />
                  {showMeta && <div className="text-[8px] text-slate-400">{asset.match === "PAGE" ? "hanya halaman" : "tertaut"}</div>}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div data-qr-placeholder className="mx-auto my-2 flex flex-col items-center justify-center gap-1 border border-dashed border-slate-300 px-3 text-center text-slate-500" style={{ width: 200, height: 200 }}>
          <span className="text-[11px] font-bold">{view.qr.state === "NOT_EXTRACTED" ? "QR belum diekstrak untuk halaman ini" : "Tidak ada QR pada dokumen sumber"}</span>
          <span className="text-[9px]">Tamima tidak membuat QR pengganti.</span>
        </div>
      )}
    </aside>
  );
}

export function EditTicketModal({
  view,
  onSave,
  onClose,
}: {
  view: HhrTicketView;
  onSave: (fields: Record<string, string | number>) => Promise<void>;
  onClose: () => void;
}) {
  const getInitialVal = (key: string, fallback = "") => {
    // 1. Direct from normalized OCR fields with canonical and alias lookup
    const aliases: Record<string, string[]> = {
      bookingCode: ["bookingCode", "pnr", "booking"],
      ticketNumber: ["ticketNumber", "eTicket"],
      passengerName: ["passengerName", "paxName", "name"],
      passport: ["passport", "passportNo", "idNumber"],
      serviceClass: ["serviceClass", "class", "travelClass"],
      class: ["serviceClass", "class", "travelClass"],
      origin: ["origin", "fromStation", "from"],
      destination: ["destination", "toStation", "to"],
      travelDate: ["travelDate", "date", "departureDate"],
      date: ["travelDate", "date", "departureDate"],
      departure: ["departure", "departureTime", "dep"],
      arrival: ["arrival", "arrivalTime", "arr"],
      train: ["train", "trainNumber"],
      coach: ["coach", "carriage"],
      seat: ["seat", "seatNumber"],
      seatType: ["seatType"],
      price: ["price", "baseFare", "fare"],
      vat: ["vat", "tax"],
      total: ["total", "totalAmount", "grandTotal"],
      currency: ["currency"],
    };

    const keysToCheck = aliases[key] || [key];
    for (const k of keysToCheck) {
      const f = (view.fields as Record<string, any>)[k];
      if (f && f.value !== null && f.value !== undefined && f.value !== "") {
        return String(f.value);
      }
    }

    // 2. Direct from ticket level properties
    if ((key === "bookingCode" || key === "pnr") && view.bookingCode) return view.bookingCode;
    if (key === "ticketNumber" && view.ticketNumber) return view.ticketNumber;

    // 3. Fallback from view.rows
    const rowKeyMap: Record<string, string> = {
      passengerName: "passenger",
      serviceClass: "class",
      class: "class",
      travelDate: "date",
      date: "date",
    };
    const rowKey = rowKeyMap[key] || key;
    const r = view.rows.find((row) => row.key === rowKey);
    if (r && !r.missing && r.display && r.display !== "—") {
      if (["price", "vat", "total"].includes(key)) {
        const num = r.display.replace(/[^0-9.]/g, "");
        if (num) return num;
      }
      return r.display;
    }

    // 4. Split from route if origin/destination missing
    if (key === "origin" || key === "destination") {
      const routeRow = view.rows.find((row) => row.key === "route");
      const routeStr = routeRow && !routeRow.missing ? routeRow.display : "";
      if (routeStr && (routeStr.includes("→") || routeStr.includes("->") || routeStr.includes("/"))) {
        const parts = routeStr.split(/[→\->/]/).map((s) => s.trim().replace(/^—$/, ""));
        if (key === "origin" && parts[0]) return parts[0];
        if (key === "destination" && parts[1]) return parts[1];
      }
    }

    return fallback;
  };

  const [bookingCode, setBookingCode] = useState(getInitialVal("bookingCode"));
  const [ticketNumber, setTicketNumber] = useState(getInitialVal("ticketNumber"));
  const [passengerName, setPassengerName] = useState(getInitialVal("passengerName"));
  const [passport, setPassport] = useState(getInitialVal("passport"));
  const [travelClass, setTravelClass] = useState(getInitialVal("serviceClass", "Economy"));
  const [origin, setOrigin] = useState(getInitialVal("origin"));
  const [destination, setDestination] = useState(getInitialVal("destination"));
  const [date, setDate] = useState(getInitialVal("travelDate"));
  const [departure, setDeparture] = useState(getInitialVal("departure"));
  const [arrival, setArrival] = useState(getInitialVal("arrival"));
  const [train, setTrain] = useState(getInitialVal("train"));
  const [coach, setCoach] = useState(getInitialVal("coach"));
  const [seat, setSeat] = useState(getInitialVal("seat"));
  const [price, setPrice] = useState(getInitialVal("price", "162.00"));
  const [vat, setVat] = useState(getInitialVal("vat", "24.30"));
  const [total, setTotal] = useState(getInitialVal("total", "186.30"));
  const [currency, setCurrency] = useState(getInitialVal("currency", "SAR"));

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleAutoVat = () => {
    const p = parseFloat(price.replace(/[^0-9.]/g, "")) || 0;
    const v = Number((p * 0.15).toFixed(2));
    const tot = Number((p + v).toFixed(2));
    setVat(v.toFixed(2));
    setTotal(tot.toFixed(2));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave({
        bookingCode,
        ticketNumber,
        passengerName,
        passport,
        serviceClass: travelClass,
        class: travelClass,
        origin,
        destination,
        travelDate: date,
        date,
        departure,
        arrival,
        train,
        coach,
        seat,
        price,
        vat,
        total,
        currency,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan perubahan tiket.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="relative max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-extrabold text-[#16325c]">
              Edit Detail Tiket / Field Kosong
            </h3>
            <p className="text-xs text-slate-500">
              Isi field yang kosong atau tidak terdeteksi OCR secara manual. Perubahan harga akan langsung tampil pada voucher.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          {/* Identitas Tiket & Penumpang */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
              1. Identitas Tiket & Penumpang
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Nama Penumpang
                </label>
                <input
                  type="text"
                  value={passengerName}
                  onChange={(e) => setPassengerName(e.target.value)}
                  placeholder="Contoh: SALMAN ALFARISI"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  No. Paspor / ID
                </label>
                <input
                  type="text"
                  value={passport}
                  onChange={(e) => setPassport(e.target.value)}
                  placeholder="Contoh: A12345678"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Kode Booking (PNR)
                </label>
                <input
                  type="text"
                  value={bookingCode}
                  onChange={(e) => setBookingCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: 3052733E8"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Nomor Tiket
                </label>
                <input
                  type="text"
                  value={ticketNumber}
                  onChange={(e) => setTicketNumber(e.target.value)}
                  placeholder="Contoh: 0031349CE4586703"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Kelas
                </label>
                <input
                  type="text"
                  value={travelClass}
                  onChange={(e) => setTravelClass(e.target.value)}
                  placeholder="Economy / Business"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Rute & Jadwal */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
              2. Rute & Jadwal Kereta
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Stasiun Asal
                </label>
                <input
                  type="text"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  placeholder="Makkah / Madinah"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Stasiun Tujuan
                </label>
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="Madinah / Makkah"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Tanggal
                </label>
                <input
                  type="text"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  placeholder="DD/MM/YYYY"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Waktu Keberangkatan
                </label>
                <input
                  type="text"
                  value={departure}
                  onChange={(e) => setDeparture(e.target.value)}
                  placeholder="15:30"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Waktu Kedatangan
                </label>
                <input
                  type="text"
                  value={arrival}
                  onChange={(e) => setArrival(e.target.value)}
                  placeholder="17:50"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Kereta & Kursi */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3">
              3. Kereta & Kursi
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  No. Kereta (Train)
                </label>
                <input
                  type="text"
                  value={train}
                  onChange={(e) => setTrain(e.target.value)}
                  placeholder="Misal: HHR-101 atau -"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Gerbong (Coach)
                </label>
                <input
                  type="text"
                  value={coach}
                  onChange={(e) => setCoach(e.target.value)}
                  placeholder="Misal: 04 atau -"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Kursi (Seat)
                </label>
                <input
                  type="text"
                  value={seat}
                  onChange={(e) => setSeat(e.target.value)}
                  placeholder="Misal: 12A atau -"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Tarif & Voucher (Editable Harga) */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                <Calculator size={14} className="text-amber-600" />
                4. Tarif & Harga Voucher
              </h4>
              <button
                type="button"
                onClick={handleAutoVat}
                className="inline-flex items-center gap-1 rounded bg-[#16325c] px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-[#20447c]"
              >
                Auto Hitung PPN 15%
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Tarif Dasar (Price)
                </label>
                <input
                  type="text"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="162.00"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  PPN 15% (VAT)
                </label>
                <input
                  type="text"
                  value={vat}
                  onChange={(e) => setVat(e.target.value)}
                  placeholder="24.30"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Total Harga
                </label>
                <input
                  type="text"
                  value={total}
                  onChange={(e) => setTotal(e.target.value)}
                  placeholder="186.30"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-extrabold text-[#16325c] focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Mata Uang
                </label>
                <input
                  type="text"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  placeholder="SAR"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
            </div>
            <p className="mt-2 text-[10px] text-slate-500">
              * Nilai ini akan langsung diupdate pada voucher cetak, boarding pass, dan dokumen ekspor PDF.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16325c] px-5 py-2 text-xs font-extrabold text-white transition hover:bg-[#22477f] disabled:opacity-50 shadow-sm"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Simpan Perubahan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function TicketDocument({
  view,
  onQrStatus,
  onUpdatePrice,
  onUpdateFields,
  showFare = true,
  showQrMeta = true,
  hideEditButtons = false,
  customTitle = "",
}: {
  view: HhrTicketView;
  onQrStatus?: (id: number, ok: boolean) => void;
  onUpdatePrice?: (prices: { price?: string | number; vat?: string | number; total?: string | number; currency?: string }) => Promise<void>;
  onUpdateFields?: (fields: Record<string, string | number>) => Promise<void>;
  showFare?: boolean;
  showQrMeta?: boolean;
  hideEditButtons?: boolean;
  customTitle?: string;
}) {
  const agentTitle = customTitle.trim();
  const row = useMemo(() => Object.fromEntries(view.rows.map((r) => [r.key, r])) as Record<RowKey, DisplayRow>, [view.rows]);
  const verified = view.status === "VERIFIED";
  const engine = view.source.ocrEngine === "TEXT_LAYER" ? "teks PDF" : "OCR";
  const originEndpoint = useMemo(
    () => resolveStationEndpoint(view.fields.origin?.value != null ? String(view.fields.origin.value) : null),
    [view.fields.origin]
  );
  const destEndpoint = useMemo(
    () => resolveStationEndpoint(view.fields.destination?.value != null ? String(view.fields.destination.value) : null),
    [view.fields.destination]
  );
  const departureDisplay = formatTimeDisplay(
    view.fields.departure?.value != null ? String(view.fields.departure.value) : row.departure?.display
  );
  const arrivalDisplay = formatTimeDisplay(
    view.fields.arrival?.value != null ? String(view.fields.arrival.value) : row.arrival?.display
  );
  const journeyDuration = computeJourneyDuration(departureDisplay, arrivalDisplay);
  const routeAsReadNotes = [
    row.route?.asRead ? `rute asli: “${row.route.asRead}”` : null,
    row.departure?.asRead ? `berangkat asli: “${row.departure.asRead}”` : null,
    row.arrival?.asRead ? `tiba asli: “${row.arrival.asRead}”` : null,
    row.date?.asRead ? `tanggal asli: “${row.date.asRead}”` : null,
  ].filter(Boolean) as string[];

  // Editable price state on voucher
  const [isEditingPrice, setIsEditingPrice] = useState(false);
  const [priceVal, setPriceVal] = useState(
    row.price?.display ? row.price.display.replace(/[^0-9.]/g, "") : "162.00"
  );
  const [vatVal, setVatVal] = useState(
    row.vat?.display ? row.vat.display.replace(/[^0-9.]/g, "") : "24.30"
  );
  const [totalVal, setTotalVal] = useState(
    row.total?.display ? row.total.display.replace(/[^0-9.]/g, "") : "186.30"
  );
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceError, setPriceError] = useState("");

  useEffect(() => {
    if (row.price?.display) setPriceVal(row.price.display.replace(/[^0-9.]/g, ""));
    if (row.vat?.display) setVatVal(row.vat.display.replace(/[^0-9.]/g, ""));
    if (row.total?.display) setTotalVal(row.total.display.replace(/[^0-9.]/g, ""));
  }, [row.price?.display, row.vat?.display, row.total?.display]);

  const handleAutoVat = () => {
    const p = parseFloat(priceVal) || 0;
    const v = Number((p * 0.15).toFixed(2));
    const t = Number((p + v).toFixed(2));
    setVatVal(v.toFixed(2));
    setTotalVal(t.toFixed(2));
  };

  const handleSavePrice = async () => {
    if (!onUpdatePrice) return;
    setSavingPrice(true);
    setPriceError("");
    try {
      await onUpdatePrice({
        price: parseFloat(priceVal) || 0,
        vat: parseFloat(vatVal) || 0,
        total: parseFloat(totalVal) || 0,
        currency: "SAR",
      });
      setIsEditingPrice(false);
    } catch (err) {
      setPriceError(err instanceof Error ? err.message : "Gagal menyimpan harga.");
    } finally {
      setSavingPrice(false);
    }
  };

  return (
    <article data-ticket-id={view.id} data-status={view.status} className="hhr-ticket-doc mx-auto w-full max-w-[860px] overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-800 shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3 bg-[#16325c] px-6 py-5 text-white">
        <div className="min-w-0">
          <div data-issuer className="text-xl font-extrabold tracking-wide break-words">
            {agentTitle ? agentTitle.toUpperCase() : view.issuer.toUpperCase()}
          </div>
          <div className="mt-1 text-[9px] tracking-wider text-sky-100/80">
            {agentTitle
              ? "HARAMAIN HIGH SPEED RAILWAY · E-TICKET"
              : "HARAMAIN HIGH SPEED RAILWAY · E-TICKET · SALINAN TAMPILAN TAMIMA"}
          </div>
        </div>
        <div className="text-right">
          <div className="text-lg font-extrabold">E-TICKET</div>
          <div className="font-mono text-xs font-bold">{view.ticketNumber ?? "—"}</div>
          <div className="text-[9px] text-sky-100/70">
            {agentTitle ? `REF: ${view.bookingCode ?? view.id}` : `TAMIMA-HHR-${view.id}`}
          </div>
        </div>
      </header>

      <div data-status-strip className={`flex flex-wrap items-start gap-3 px-6 py-3 ${verified ? "bg-emerald-50" : view.status === "ARCHIVED" ? "bg-slate-100" : "bg-amber-50"}`}>
        <span className={`shrink-0 rounded px-2 py-1 text-[10px] font-extrabold text-white ${verified ? "bg-emerald-600" : view.status === "ARCHIVED" ? "bg-slate-600" : "bg-amber-600"}`}>{verified ? "VERIFIED" : view.status === "ARCHIVED" ? "ARCHIVED" : "REVIEW REQUIRED"}</span>
        <div className={`min-w-0 flex-1 text-[10px] leading-snug ${verified ? "text-emerald-800" : view.status === "ARCHIVED" ? "text-slate-700" : "text-amber-900"}`}>
          {verified ? "Booking Code dan Nomor Tiket dikuatkan oleh QR asli atau data booking independen." : (
            <ul className="space-y-0.5">
              {view.issues.blocking.map((issue, i) => <li key={`${issue.code}-${i}`}>• {issue.message}</li>)}
              {!view.issues.blocking.length && <li>{view.status === "ARCHIVED" ? "Tiket berada dalam arsip Tamima." : "Perlu ditinjau sebelum dipakai."}</li>}
            </ul>
          )}
        </div>
      </div>

      {/* ARM'S-LENGTH ROUTE & SCHEDULE HERO BAND */}
      <section
        aria-label="Route and Schedule"
        data-field="route"
        data-missing={row.route?.missing ? "true" : undefined}
        className="border-b border-slate-200 bg-slate-50/80 px-6 py-5"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-6">
          {/* Origin */}
          <div className="min-w-0 text-left">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
              From · Depart
            </div>
            <div
              className={`mt-1 text-[38px] font-black leading-none tracking-tight sm:text-[48px] print:text-[40px] ${
                originEndpoint.missing ? "text-slate-300" : "text-[#16325c]"
              }`}
            >
              {originEndpoint.code}
            </div>
            <div
              data-field="departure"
              data-missing={row.departure?.missing ? "true" : undefined}
              className={`mt-2 text-[26px] font-black leading-none tabular-nums sm:text-[32px] print:text-[26px] ${
                row.departure?.missing ? "text-slate-300" : "text-slate-900"
              }`}
            >
              {departureDisplay}
            </div>
            <div className="mt-1.5 text-[11px] font-bold leading-tight text-slate-700 break-words">
              {originEndpoint.missing ? "—" : originEndpoint.name}
            </div>
            {originEndpoint.subLabel && (
              <div className="text-[9.5px] font-medium text-slate-500">{originEndpoint.subLabel}</div>
            )}
          </div>

          {/* Track connector */}
          <div className="flex min-w-[100px] max-w-[190px] flex-col items-center justify-center px-1 text-center sm:min-w-[150px]">
            <div
              data-field="date"
              data-missing={row.date?.missing ? "true" : undefined}
              className={`mb-2 text-[11px] font-extrabold uppercase tracking-wider whitespace-nowrap ${
                row.date?.missing ? "text-slate-300" : "text-[#16325c]"
              }`}
            >
              {row.date?.display ?? "—"}
            </div>
            <div className="relative flex w-full items-center">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[#16325c] bg-white" />
              <div className="h-[2.5px] flex-1 bg-[#16325c]/25" />
              <span className="mx-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#16325c] text-white shadow-xs">
                <TrainFront size={15} />
              </span>
              <div className="h-[2.5px] flex-1 bg-[#16325c]/25" />
              <ChevronRight size={16} strokeWidth={3} className="-ml-1.5 shrink-0 text-[#16325c]" />
            </div>
            <div className="mt-2 flex flex-col items-center gap-0.5">
              {journeyDuration && (
                <span className="text-[11px] font-black tracking-wide text-slate-800 tabular-nums whitespace-nowrap">
                  {journeyDuration}
                </span>
              )}
              <span className="text-[8.5px] font-bold uppercase tracking-[0.12em] text-slate-400 whitespace-nowrap">
                Haramain High Speed
              </span>
            </div>
          </div>

          {/* Destination */}
          <div className="min-w-0 text-right">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
              To · Arrive
            </div>
            <div
              className={`mt-1 text-[38px] font-black leading-none tracking-tight sm:text-[48px] print:text-[40px] ${
                destEndpoint.missing ? "text-slate-300" : "text-[#16325c]"
              }`}
            >
              {destEndpoint.code}
            </div>
            <div
              data-field="arrival"
              data-missing={row.arrival?.missing ? "true" : undefined}
              className={`mt-2 text-[26px] font-black leading-none tabular-nums sm:text-[32px] print:text-[26px] ${
                row.arrival?.missing ? "text-slate-300" : "text-slate-900"
              }`}
            >
              {arrivalDisplay}
            </div>
            <div className="mt-1.5 text-[11px] font-bold leading-tight text-slate-700 break-words">
              {destEndpoint.missing ? "—" : destEndpoint.name}
            </div>
            {destEndpoint.subLabel && (
              <div className="text-[9.5px] font-medium text-slate-500">{destEndpoint.subLabel}</div>
            )}
          </div>
        </div>
        {routeAsReadNotes.length > 0 && (
          <div className="hhr-screen-only mt-2.5 border-t border-slate-200/70 pt-2 text-[9px] text-slate-400">
            {routeAsReadNotes.join(" · ")}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-[1fr_232px] print:grid-cols-[1fr_232px]">
        <div className="min-w-0 space-y-5">
          <dl className="grid min-w-0 grid-cols-3 gap-x-4 gap-y-2.5 content-start">
            <Cell row={row.bookingCode} className="col-span-3" valueClass="font-mono text-[20px] font-black tracking-wider" />
            <Cell row={row.ticketNumber} className="col-span-3" valueClass="font-mono text-[15px] font-extrabold" />
            <Cell row={row.passenger} className="col-span-3" valueClass="text-[15px] font-extrabold" />
            <Cell row={row.passport} className="col-span-2" valueClass="font-mono text-[13px] font-bold" />
            <Cell row={row.class} />
          </dl>
          <dl className="grid min-w-0 grid-cols-3 gap-x-4 gap-y-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 content-start">
            <Cell row={row.train} className="border-b-0 pb-0" valueClass="font-mono text-[16px] font-black text-[#16325c]" />
            <Cell row={row.coach} className="border-b-0 pb-0" valueClass="font-mono text-[16px] font-black text-[#16325c]" />
            <Cell row={row.seat} className="border-b-0 pb-0" valueClass="font-mono text-[16px] font-black text-[#16325c]" />
          </dl>
        </div>
        <QrCard view={view} onStatus={onQrStatus} showMeta={showQrMeta} />
      </div>

      {/* FARE BREAKDOWN (EDITABLE PADA VOUCHER) */}
      {showFare && (
      <div className="mx-6 mb-4 overflow-hidden rounded-lg border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-2">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
            Rincian Tarif / Fare Voucher
          </span>
          {onUpdatePrice && !hideEditButtons && (
            <button
              type="button"
              onClick={() => setIsEditingPrice(!isEditingPrice)}
              className="hhr-no-print inline-flex items-center gap-1 text-[10px] font-bold text-[#16325c] hover:underline"
            >
              <Edit3 size={11} /> {isEditingPrice ? "Tutup Editor Harga" : "Edit Harga Voucher"}
            </button>
          )}
        </div>

        {isEditingPrice && (
          <div className="bg-amber-50/60 p-4 border-b border-amber-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-900">Ubah Harga Voucher</span>
              <button
                type="button"
                onClick={handleAutoVat}
                className="inline-flex items-center gap-1 rounded bg-[#16325c] px-2 py-1 text-[10px] font-bold text-white transition hover:bg-[#20447c]"
              >
                Auto Hitung PPN 15%
              </button>
            </div>
            {priceError && (
              <div className="text-[11px] font-medium text-red-600">{priceError}</div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Price (SAR)</label>
                <input
                  type="text"
                  value={priceVal}
                  onChange={(e) => setPriceVal(e.target.value)}
                  placeholder="162.00"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">VAT 15% (SAR)</label>
                <input
                  type="text"
                  value={vatVal}
                  onChange={(e) => setVatVal(e.target.value)}
                  placeholder="24.30"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Total (SAR)</label>
                <input
                  type="text"
                  value={totalVal}
                  onChange={(e) => setTotalVal(e.target.value)}
                  placeholder="186.30"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono font-bold text-[#16325c]"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsEditingPrice(false)}
                className="rounded border border-slate-300 px-3 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSavePrice}
                disabled={savingPrice}
                className="inline-flex items-center gap-1 rounded bg-[#16325c] px-3.5 py-1 text-[11px] font-bold text-white hover:bg-[#20447c] disabled:opacity-50"
              >
                {savingPrice ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                Simpan Harga
              </button>
            </div>
          </div>
        )}

        <div data-fare className="grid grid-cols-3">
          {(["price", "vat", "total"] as RowKey[]).map((key) => (
            <div key={key} className={`px-4 py-3 ${key === "total" ? "bg-[#16325c] text-white" : ""}`}>
              <div className={`text-[9px] font-bold uppercase tracking-wider ${key === "total" ? "text-sky-100/80" : "text-slate-400"}`}>{row[key].label}</div>
              <div data-field={key} data-missing={row[key].missing ? "true" : undefined} className={`mt-0.5 text-[15px] font-extrabold ${row[key].missing && key !== "total" ? "text-slate-300" : ""}`}>{row[key].display}</div>
            </div>
          ))}
        </div>
      </div>
      )}

      <div className="px-6 pb-3 text-[9px] text-slate-400">
        Sumber data: {view.source.fileName ?? `dokumen #${view.source.documentId}`} · halaman {view.source.page}/{view.source.pagesTotal} · dibaca dengan {engine}
        {view.source.ocrMeanConfidence !== null ? ` (rata-rata ${view.source.ocrMeanConfidence}%)` : ""}
      </div>
      <footer className="space-y-1 border-t border-slate-200 bg-slate-50 px-6 py-3 text-[9px] leading-snug text-slate-500">
        <p>Dokumen ini adalah salinan tampilan (presentation copy) yang dibuat Tamima dari tiket HHR. Data ditampilkan sebagaimana terbaca dari dokumen sumber; dokumen sumber tidak diubah.</p>
        <p>QR pada dokumen ini adalah gambar QR asli dari dokumen sumber (tidak dibuat ulang, isinya tidak diubah). Validitas perjalanan mengikuti tiket HHR asli.</p>
        {!verified && <p className="font-bold text-amber-700">STATUS: PERLU REVIEW — jangan dianggap terverifikasi sebelum alasan di bagian atas diselesaikan.</p>}
      </footer>
    </article>
  );
}

/* ----------------------------- on-screen details ---------------------------- */

function ExtractionDetails({ view }: { view: HhrTicketView }) {
  return (
    <section className="hhr-no-print mx-auto mt-4 w-full max-w-[860px] space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <div>
        <h3 className="text-[12px] font-extrabold text-slate-700">Detail ekstraksi (data asli)</h3>
        <p className="text-[10px] text-slate-400">Nilai di tiket di atas hanya ditata ulang untuk dibaca; teks asli dari dokumen sumber ditampilkan apa adanya.</p>
        <div className="mt-2 min-w-0 max-w-full overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-[10px]">
            <thead><tr className="text-[9px] uppercase tracking-wide text-slate-400"><th className="whitespace-nowrap py-1 pr-2">Field</th><th className="whitespace-nowrap pr-2">Tampil</th><th className="whitespace-nowrap pr-2">Teks asli</th><th className="whitespace-nowrap pr-2">Keyakinan</th><th className="whitespace-nowrap">Metode</th></tr></thead>
            <tbody>
              {view.rows.map((r) => (
                <tr key={r.key} className="border-t border-slate-100">
                  <td className="py-1 pr-2 font-semibold text-slate-600">{r.label}</td>
                  <td className="pr-2 text-slate-800 break-words">{r.display}</td>
                  <td className="pr-2 font-mono text-slate-600 break-all">{r.raw ?? "—"}</td>
                  <td className="pr-2 text-slate-500">{r.confidence === null ? (r.missing ? "—" : "teks PDF") : `${r.confidence}%`}</td>
                  <td className="text-slate-400">{r.method ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="text-[12px] font-extrabold text-slate-700">QR asli</h3>
        {view.qr.assets.length === 0 && <p className="mt-1 text-[10px] text-slate-500">{view.qr.state === "NOT_EXTRACTED" ? "QR belum diekstrak untuk halaman ini (Import Ticket → ekstraksi QR)." : "Tidak ada QR pada halaman sumber ini."}</p>}
        {view.qr.assets.map((asset) => (
          <div key={asset.id} className="mt-2 rounded-md border border-slate-200 p-2 text-[10px] text-slate-600">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <strong className="text-slate-700">QR #{asset.id} · hal. {asset.page}{(view.qr.assets.length > 1 && asset.index) ? ` · urutan ${asset.index}` : ""}</strong>
              <span className={`rounded px-1.5 py-0.5 font-bold ${MATCH_TONE[asset.match]}`}>{QR_MATCH_LABEL[asset.match]}</span>
              {asset.imageWidth && <span>{asset.imageWidth}×{asset.imageHeight}px</span>}
              {asset.verified !== null && <span className={asset.verified ? "font-bold text-emerald-600" : "font-bold text-amber-600"}>{asset.verified ? "crop terverifikasi" : "crop belum terverifikasi"}</span>}
            </div>
            <div className="mt-1 text-[9px] font-bold uppercase tracking-wide text-slate-400">Raw payload (apa adanya, tidak diubah)</div>
            <pre className="mt-0.5 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded bg-slate-50 p-1.5 font-mono text-[10px] text-slate-700 select-all">{asset.payload ?? "(payload biner — tersimpan sebagai byte)"}</pre>
            <div className="mt-0.5 font-mono text-[9px] text-slate-400">gambar sha256 {asset.imageChecksum} · payload sha256 {asset.payloadChecksum}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 text-[10px] text-slate-600 sm:grid-cols-2">
        <div>
          <h3 className="text-[12px] font-extrabold text-slate-700">Sumber</h3>
          <p className="mt-1">{view.source.fileName ?? `dokumen #${view.source.documentId}`} · halaman {view.source.page}/{view.source.pagesTotal}</p>
          <p>Dibaca dengan {view.source.ocrEngine === "TEXT_LAYER" ? "teks PDF (tanpa OCR)" : "OCR Tesseract"}{view.source.ocrMeanConfidence !== null ? ` · rata-rata ${view.source.ocrMeanConfidence}%` : ""}</p>
          <p>Grup unggahan {view.source.uploadGroupCode ?? "—"} · rekonsiliasi {view.evaluatedAt.replace("T", " ").slice(0, 16)} UTC</p>
        </div>
        <div>
          <h3 className="text-[12px] font-extrabold text-slate-700">Status & isu</h3>
          <div className="mt-1 flex flex-wrap gap-1">
            {[...view.issues.blocking, ...view.issues.others].map((issue, i) => (
              <span key={`${issue.code}-${i}`} title={issue.message} className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${issue.severity === "CONFLICT" ? "border-red-200 bg-red-100 text-red-700" : issue.severity === "UNCONFIRMED" ? "border-amber-200 bg-amber-100 text-amber-800" : "border-slate-200 bg-slate-100 text-slate-500"}`}>{issue.code}</span>
            ))}
            {!view.issues.blocking.length && !view.issues.others.length && <span className="text-slate-400">Tidak ada isu.</span>}
          </div>
          {view.isDuplicate && <p className="mt-2 inline-flex items-center gap-1 font-bold text-slate-600"><CopyCheck size={12} /> Halaman ini adalah duplikat (dari rekonsiliasi #{view.duplicateOfId}).</p>}
          {view.duplicates.length > 0 && <p className="mt-1 text-slate-500">Nomor tiket yang sama juga ada di: {view.duplicates.map((d) => `${d.fileName ?? "dokumen"} hal. ${d.page}`).join(" · ")}</p>}
        </div>
      </div>
    </section>
  );
}

/* --------------------------- Batch & Export Modals --------------------------- */

function BatchEditTicketsModal({
  tickets,
  bookingCode,
  onSave,
  onClose,
}: {
  tickets: Array<{ id: number; ticketNumber?: string | null; passengerName?: string | null; seat?: string | null; route?: string | null; travelDate?: string | null }>;
  bookingCode?: string | null;
  onSave: (fields: Record<string, string | number>) => Promise<void>;
  onClose: () => void;
}) {
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState("");
  const [departure, setDeparture] = useState("");
  const [arrival, setArrival] = useState("");
  const [train, setTrain] = useState("");
  const [serviceClass, setServiceClass] = useState("");
  const [coach, setCoach] = useState("");
  const [price, setPrice] = useState("");
  const [vat, setVat] = useState("");
  const [total, setTotal] = useState("");
  const [currency, setCurrency] = useState("SAR");
  const [prefilling, setPrefilling] = useState(false);
  const [prefilledCount, setPrefilledCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const commonFromList = (getter: (t: typeof tickets[number]) => string) => {
      if (!tickets.length) return "";
      const first = getter(tickets[0]).trim();
      if (!first) return "";
      return tickets.every((t) => getter(t).trim() === first) ? first : "";
    };
    const splitRoute = (r?: string | null): [string, string] => {
      if (!r) return ["", ""];
      const parts = r.split(/→|->|–|—|\s+to\s+/i).map((p) => p.trim()).filter(Boolean);
      return parts.length >= 2 ? [parts[0], parts[parts.length - 1]] : ["", ""];
    };

    const initDate = commonFromList((t) => t.travelDate || "");
    const initOrig = commonFromList((t) => splitRoute(t.route)[0]);
    const initDest = commonFromList((t) => splitRoute(t.route)[1]);
    if (initDate) setDate(initDate);
    if (initOrig) setOrigin(initOrig);
    if (initDest) setDestination(initDest);

    const sample = tickets.slice(0, 12);
    if (!sample.length) return;
    setPrefilling(true);
    Promise.all(
      sample.map((t) =>
        apiFetch(`/api/hhr/tickets/${t.id}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((b) => (b?.ticket ? (b.ticket as HhrTicketView) : null))
          .catch(() => null)
      )
    )
      .then((views) => {
        if (!active) return;
        const valid = views.filter((v): v is HhrTicketView => Boolean(v));
        if (!valid.length) return;

        const fieldVal = (v: HhrTicketView, keys: string[]): string => {
          const f = v.fields as Record<string, { value?: string | number | null } | undefined>;
          for (const k of keys) {
            const raw = f[k]?.value;
            if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
              return String(raw).trim();
            }
          }
          return "";
        };

        const shared = (keys: string[]): string => {
          const first = fieldVal(valid[0], keys);
          if (!first) return "";
          return valid.every((v) => fieldVal(v, keys) === first) ? first : "";
        };

        let filled = 0;
        const apply = (val: string, setter: (s: string) => void) => {
          if (val) {
            setter(val);
            filled += 1;
          }
        };

        apply(shared(["origin", "from", "departureStation"]), setOrigin);
        apply(shared(["destination", "to", "arrivalStation"]), setDestination);
        apply(shared(["travelDate", "date"]), setDate);
        apply(shared(["departure", "departureTime", "time"]), setDeparture);
        apply(shared(["arrival", "arrivalTime"]), setArrival);
        apply(shared(["train", "trainNumber"]), setTrain);
        apply(shared(["serviceClass", "class", "travelClass"]), setServiceClass);
        apply(shared(["coach", "car", "wagon"]), setCoach);
        apply(shared(["price", "basePrice", "fare"]), setPrice);
        apply(shared(["vat", "tax"]), setVat);
        apply(shared(["total", "totalPrice"]), setTotal);
        apply(shared(["currency"]), setCurrency);
        setPrefilledCount(filled);
      })
      .finally(() => {
        if (active) setPrefilling(false);
      });

    return () => {
      active = false;
    };
  }, [tickets]);

  const handleApplyPreset = (orig: string, dest: string) => {
    setOrigin(orig);
    setDestination(dest);
  };

  const handleAutoVat = () => {
    const p = parseFloat(price);
    if (!isNaN(p) && p > 0) {
      const v = Math.round(p * 0.15 * 100) / 100;
      const t = Math.round((p + v) * 100) / 100;
      setVat(v.toFixed(2));
      setTotal(t.toFixed(2));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const fieldsToUpdate: Record<string, string | number> = {};
    if (origin.trim()) fieldsToUpdate.origin = origin.trim();
    if (destination.trim()) fieldsToUpdate.destination = destination.trim();
    if (date.trim()) fieldsToUpdate.travelDate = date.trim();
    if (departure.trim()) fieldsToUpdate.departure = departure.trim();
    if (arrival.trim()) fieldsToUpdate.arrival = arrival.trim();
    if (train.trim()) fieldsToUpdate.train = train.trim();
    if (serviceClass.trim()) fieldsToUpdate.serviceClass = serviceClass.trim();
    if (coach.trim()) fieldsToUpdate.coach = coach.trim();
    if (price.trim()) fieldsToUpdate.price = price.trim();
    if (vat.trim()) fieldsToUpdate.vat = vat.trim();
    if (total.trim()) fieldsToUpdate.total = total.trim();
    if (currency.trim()) fieldsToUpdate.currency = currency.trim();

    if (Object.keys(fieldsToUpdate).length === 0) {
      setError("Silakan isi minimal satu field yang ingin diubah sekaligus.");
      setSaving(false);
      return;
    }

    try {
      await onSave(fieldsToUpdate);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Gagal memperbarui tiket secara massal.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="relative max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Bulk Update / Edit Sekaligus
              </span>
              {bookingCode && (
                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[9px] font-extrabold text-sky-800">
                  Grup: {bookingCode}
                </span>
              )}
            </div>
            <h3 className="text-base font-extrabold text-slate-900">
              Edit Sekaligus {tickets.length} Tiket Terpilih
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={18} />
          </button>
        </div>

        {/* INTEGRITY GUARANTEE BANNER */}
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-emerald-600" />
          <div className="leading-snug">
            <strong className="block font-black text-emerald-950">
              Garansi Integritas QR Ekstraksi (100% Terjaga)
            </strong>
            <span className="text-[11px] text-emerald-800">
              Pengeditan massal hanya memperbarui informasi operasional tiket dan tarif voucher.
              Gambar QR asli, checksum sha256, payload biner, dan koordinat crop dokumen sumber
              tetap tersimpan apa adanya tanpa diubah atau dirusak sedikitpun.
            </span>
          </div>
        </div>

        {/* AFFECTED TICKETS PILLS */}
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Daftar Tiket yang Dipengaruhi ({tickets.length} Pax):
          </span>
          <div className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
            {tickets.map((t) => (
              <span
                key={t.id}
                className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 border border-slate-200 shadow-xs"
              >
                <span className="font-bold text-slate-900">{t.passengerName || "Pax"}</span>
                {t.seat && <span className="text-slate-400">({t.seat})</span>}
              </span>
            ))}
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <p>
              * Isi hanya field yang ingin Anda seragamkan untuk seluruh tiket di atas. Field yang
              dibiarkan kosong tidak akan mengubah data masing-masing tiket.
            </p>
            {prefilling ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#16325c]">
                <Loader2 size={11} className="animate-spin" /> Memuat nilai otomatis…
              </span>
            ) : prefilledCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                ✓ {prefilledCount} kolom terisi otomatis dari tiket terpilih
              </span>
            ) : null}
          </div>

          {/* RUTE & JADWAL */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                1. Rute &amp; Jadwal Perjalanan
              </h4>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-slate-400 font-semibold">Preset:</span>
                <button
                  type="button"
                  onClick={() => handleApplyPreset("MAKKAH", "MADINAH")}
                  className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  Mak → Med
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset("MADINAH", "MAKKAH")}
                  className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  Med → Mak
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset("JEDDAH AIRPORT", "MAKKAH")}
                  className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  JED → Mak
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Stasiun Asal (Origin)
                </label>
                <input
                  type="text"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  placeholder="Kosongkan jika tetap"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Stasiun Tujuan (Destination)
                </label>
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="Kosongkan jika tetap"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Tanggal Perjalanan (Travel Date)
                </label>
                <input
                  type="text"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  placeholder="DD/MM/YYYY atau YYYY-MM-DD"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Jam Berangkat
                  </label>
                  <input
                    type="text"
                    value={departure}
                    onChange={(e) => setDeparture(e.target.value)}
                    placeholder="15:30"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Jam Tiba
                  </label>
                  <input
                    type="text"
                    value={arrival}
                    onChange={(e) => setArrival(e.target.value)}
                    placeholder="17:50"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* KERETA & KELAS */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              2. Kereta &amp; Kelas Layanan
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  No. Kereta (Train)
                </label>
                <input
                  type="text"
                  value={train}
                  onChange={(e) => setTrain(e.target.value)}
                  placeholder="Misal: HHR-101"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Gerbong (Coach)
                </label>
                <input
                  type="text"
                  value={coach}
                  onChange={(e) => setCoach(e.target.value)}
                  placeholder="Kosongkan jika beda"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Kelas Layanan (Type / Class)
                </label>
                <input
                  type="text"
                  list="hhr-batch-service-class-options"
                  value={serviceClass}
                  onChange={(e) => setServiceClass(e.target.value)}
                  placeholder="Economy / Business"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
                <datalist id="hhr-batch-service-class-options">
                  <option value="Economy" />
                  <option value="Business" />
                  <option value="First Class" />
                </datalist>
              </div>
            </div>
          </div>

          {/* TARIF & HARGA VOUCHER */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                <Calculator size={14} className="text-amber-600" />
                3. Tarif &amp; Harga Voucher Per Tiket
              </h4>
              <button
                type="button"
                onClick={handleAutoVat}
                className="inline-flex items-center gap-1 rounded bg-[#16325c] px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-[#20447c]"
              >
                Auto Hitung PPN 15%
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Tarif Dasar (Price)
                </label>
                <input
                  type="text"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="162.00"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  PPN 15% (VAT)
                </label>
                <input
                  type="text"
                  value={vat}
                  onChange={(e) => setVat(e.target.value)}
                  placeholder="24.30"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Total Harga
                </label>
                <input
                  type="text"
                  value={total}
                  onChange={(e) => setTotal(e.target.value)}
                  placeholder="186.30"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-extrabold text-[#16325c] focus:border-[#16325c] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Mata Uang
                </label>
                <input
                  type="text"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  placeholder="SAR"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 focus:border-[#16325c] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16325c] px-5 py-2 text-xs font-extrabold text-white transition hover:bg-[#22477f] disabled:opacity-50 shadow-sm"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Terapkan Perubahan ke {tickets.length} Tiket
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function HhrDocumentExportPreviewModal({
  bookingCode,
  ticketIds,
  initialFormat = "pdf",
  onClose,
  onToast,
}: {
  bookingCode?: string | null;
  ticketIds?: number[];
  initialFormat?: PreviewExportFormat;
  onClose: () => void;
  onToast?: (message: string) => void;
}) {
  const [docFormat, setDocFormat] = useState<"boarding-pass" | "document" | "manifest">("boarding-pass");
  const [tickets, setTickets] = useState<HhrTicketView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [operator, setOperator] = useState("");

  // Working export/print content & layout toggles
  const [printAllSelected, setPrintAllSelected] = useState(true);
  const [showFare, setShowFare] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem("tamima-hhr-show-fare") !== "0";
  });
  const [showQrMeta, setShowQrMeta] = useState(true);
  const [agentTitle, setAgentTitle] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem("tamima-hhr-agent-title") || "";
  });
  const [passLayout, setPassLayout] = useState<"1-per-page" | "2-per-page">("1-per-page");

  useEffect(() => {
    setOperator(window.localStorage.getItem("tamima-hhr-operator") || "Petugas Tamima");
  }, []);

  useEffect(() => {
    window.localStorage.setItem("tamima-hhr-show-fare", showFare ? "1" : "0");
  }, [showFare]);

  useEffect(() => {
    window.localStorage.setItem("tamima-hhr-agent-title", agentTitle);
  }, [agentTitle]);

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      setLoading(true);
      setError("");
      try {
        if (ticketIds && ticketIds.length > 0) {
          const fetched: HhrTicketView[] = [];
          for (const id of ticketIds) {
            const res = await apiFetch(`/api/hhr/tickets/${id}`, { cache: "no-store" });
            const data = await res.json();
            if (res.ok && data.ticket) fetched.push(data.ticket);
          }
          if (isMounted) setTickets(fetched);
        } else if (bookingCode) {
          const res = await apiFetch(`/api/hhr/tickets/group/${encodeURIComponent(bookingCode.trim())}`, { cache: "no-store" });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Gagal memuat tiket rombongan.");
          if (isMounted) setTickets(data.tickets || []);
        }
      } catch (err: any) {
        if (isMounted) setError(err?.message || "Gagal memuat data pratinjau dokumen.");
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    void loadData();
    return () => { isMounted = false; };
  }, [bookingCode, ticketIds]);

  const activeTicket = tickets[activeIdx] || tickets[0];
  const targetTickets = useMemo(() => {
    if (docFormat === "manifest" || printAllSelected) return tickets;
    return activeTicket ? [activeTicket] : [];
  }, [docFormat, printAllSelected, tickets, activeTicket]);

  const defaultFilename = useMemo(() => {
    const code = (bookingCode || activeTicket?.bookingCode || "HHR").replace(/[^A-Za-z0-9._-]+/g, "-");
    return `TAMIMA-HHR-${code}-${targetTickets.length}TIKET`;
  }, [bookingCode, activeTicket?.bookingCode, targetTickets.length]);

  const handleBatchPdfExport = useCallback(
    async (customFilename: string) => {
      const idsToExport = targetTickets.map((t) => t.id);
      if (!idsToExport.length) return;
      onToast?.(`Menyiapkan PDF (${idsToExport.length} tiket)...`);
      try {
        const res = await apiFetch("/api/hhr/tickets/batch-pdf", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ticketIds: idsToExport,
            hideFare: !showFare,
            customTitle: agentTitle.trim() || undefined,
            actor: operator.trim() || "Operator",
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Gagal membuat PDF dokumen.");
        }
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${customFilename || defaultFilename}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
        onToast?.(`PDF (${idsToExport.length} tiket) berhasil diunduh.`);
      } catch (err: any) {
        onToast?.(err?.message || "Gagal mengunduh PDF.");
      }
    },
    [targetTickets, showFare, agentTitle, operator, defaultFilename, onToast]
  );

  const headerExtras = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="segmented" role="group" aria-label="Format Dokumen HHR">
        <button
          type="button"
          className={docFormat === "boarding-pass" ? "selected" : ""}
          onClick={() => setDocFormat("boarding-pass")}
        >
          <TrainFront size={13} className="mr-1 inline text-amber-500" />
          Boarding Pass
        </button>
        <button
          type="button"
          className={docFormat === "document" ? "selected" : ""}
          onClick={() => setDocFormat("document")}
        >
          <FileText size={13} className="mr-1 inline text-blue-600" />
          Dokumen Resmi
        </button>
        <button
          type="button"
          className={docFormat === "manifest" ? "selected" : ""}
          onClick={() => setDocFormat("manifest")}
        >
          <FileSpreadsheet size={13} className="mr-1 inline text-emerald-600" />
          Manifest
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 whitespace-nowrap">
            Judul Agen
          </span>
          <input
            type="text"
            value={agentTitle}
            onChange={(e) => setAgentTitle(e.target.value)}
            maxLength={120}
            placeholder="Default (HHR / Tamima)"
            aria-label="Judul Produk Agen"
            className="h-6 w-44 sm:w-52 bg-transparent text-xs font-bold text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400"
          />
          {agentTitle && (
            <button
              type="button"
              onClick={() => setAgentTitle("")}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="Reset ke judul default"
              aria-label="Reset judul agen"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowFare((v) => !v)}
          className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition ${
            showFare
              ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              : "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100"
          }`}
          title="Tampilkan atau sembunyikan harga/tarif di pratinjau, print, dan PDF"
        >
          {showFare ? <Eye size={13} /> : <EyeOff size={13} />}
          <span>{showFare ? "Hide Harga" : "Harga Disembunyikan"}</span>
        </button>

        {tickets.length > 1 && docFormat === "boarding-pass" && printAllSelected && (
          <select
            value={passLayout}
            onChange={(e) => setPassLayout(e.target.value as "1-per-page" | "2-per-page")}
            className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700 outline-none"
            aria-label="Tata letak halaman boarding pass"
          >
            <option value="1-per-page">1 Pass / Halaman</option>
            <option value="2-per-page">2 Pass / Halaman</option>
          </select>
        )}

        {tickets.length > 1 && docFormat !== "manifest" && !printAllSelected && (
          <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-xs font-bold text-slate-700">
            <button
              type="button"
              disabled={activeIdx === 0}
              onClick={() => setActiveIdx((prev) => Math.max(0, prev - 1))}
              className="p-0.5 hover:text-[#16325c] disabled:opacity-30"
            >
              <ChevronLeft size={14} />
            </button>
            <span>{activeIdx + 1} / {tickets.length}</span>
            <button
              type="button"
              disabled={activeIdx >= tickets.length - 1}
              onClick={() => setActiveIdx((prev) => Math.min(tickets.length - 1, prev + 1))}
              className="p-0.5 hover:text-[#16325c] disabled:opacity-30"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const contentToggles = [
    ...(tickets.length > 1 && docFormat !== "manifest"
      ? [
          {
            id: "printAllSelected",
            label: `Proses Semua Tiket Terpilih (${tickets.length})`,
            description: "Matikan untuk hanya memproses 1 tiket yang sedang aktif.",
            checked: printAllSelected,
            onChange: setPrintAllSelected,
          },
        ]
      : []),
    {
      id: "showFare",
      label: "Tampilkan Tarif & PPN (Fare/VAT)",
      description: "Berlaku untuk pratinjau, hasil print, maupun Export PDF.",
      checked: showFare,
      onChange: setShowFare,
    },
    {
      id: "showQrMeta",
      label: "Tampilkan Info Metadata QR Asli",
      description: "Tampilkan checksum, sumber halaman, dan status kecocokan QR.",
      checked: showQrMeta,
      onChange: setShowQrMeta,
    },
  ];

  return (
    <FloatingPrintPreviewModal
      title="Pratinjau & Pengaturan Ekspor Dokumen HHR"
      subtitle={`${targetTickets.length} dari ${tickets.length} tiket diproses · QR Asli Terverifikasi`}
      badgeText="HHR TICKET VIEW"
      defaultFilename={defaultFilename}
      initialFormat={initialFormat}
      initialOrientation={docFormat === "manifest" ? "landscape" : "portrait"}
      headerExtras={headerExtras}
      contentToggles={contentToggles}
      onExportPdf={handleBatchPdfExport}
      onClose={onClose}
      whatsappDraft={() =>
        buildGenericPreviewWhatsAppContext({
          docType: "HHR_TICKET",
          title:
            agentTitle.trim() ||
            (docFormat === "manifest"
              ? "Manifest Tiket Kereta Cepat Haramain (HHR)"
              : docFormat === "boarding-pass"
                ? "Boarding Pass Kereta Cepat Haramain (HHR)"
                : "Dokumen Resmi Tiket Kereta Cepat Haramain (HHR)"),
          badgeText: "HHR TICKET",
          filename: defaultFilename,
          companyName: agentTitle.trim() || "TAMIMA",
          audience: "CLIENT",
          summaryLines: [
            { label: "Kode Booking (PNR)", value: bookingCode || activeTicket?.bookingCode || "-" },
            { label: "Jumlah Tiket", value: `${targetTickets.length} tiket` },
            {
              label: "Format Dokumen",
              value:
                docFormat === "manifest"
                  ? "Manifest Grup"
                  : docFormat === "boarding-pass"
                    ? "Boarding Pass"
                    : "Dokumen Resmi",
            },
            { label: "Tampilan Tarif", value: showFare ? "Ditampilkan" : "Disembunyikan" },
          ],
          closingHint:
            "Harap simpan dan tunjukkan QR code tiket asli saat keberangkatan di stasiun Haramain. Selamat menunaikan ibadah.",
        })
      }
      renderKey={`${docFormat}-${targetTickets.map((t) => t.id).join(",")}-${showFare}-${showQrMeta}-${passLayout}-${agentTitle}`}
      renderDocument={() => (
        <div className="space-y-6 print:space-y-0">
          {loading && (
            <div className="hhr-no-print flex items-center justify-center py-20 text-sm font-bold text-slate-600 gap-2">
              <Loader2 size={18} className="animate-spin text-[#16325c]" />
              Memuat pratinjau dokumen export...
            </div>
          )}

          {error && (
            <div className="hhr-no-print mx-auto max-w-lg rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {!loading && !error && targetTickets.length === 0 && (
            <div className="text-center py-16 text-slate-500 font-medium">
              Tidak ada data tiket untuk dipratinjau.
            </div>
          )}

          {!loading && !error && targetTickets.length > 0 && (
            <>
              {docFormat === "manifest" ? (
                <HhrGroupManifest
                  bookingCode={bookingCode || activeTicket?.bookingCode || "-"}
                  tickets={tickets}
                  operator={operator}
                  hideActions={true}
                  showFare={showFare}
                  customTitle={agentTitle}
                />
              ) : docFormat === "boarding-pass" ? (
                <div
                  className={
                    passLayout === "2-per-page" && targetTickets.length > 1
                      ? "grid grid-cols-1 gap-5 md:grid-cols-2 print:grid-cols-2 print:gap-4"
                      : "flex flex-col items-center gap-6 print:block print:gap-0"
                  }
                >
                  {targetTickets.map((t) => (
                    <div
                      key={t.id}
                      className={
                        passLayout === "1-per-page" && targetTickets.length > 1
                          ? "group-print-page w-full flex justify-center print:mb-0"
                          : "w-full flex justify-center print:break-inside-avoid print:mb-3"
                      }
                    >
                      <HhrBoardingPass
                        view={t}
                        hideActions={true}
                        showFare={showFare}
                        showQrMeta={showQrMeta}
                        customTitle={agentTitle}
                        className="my-0 print:my-0 shadow-md print:shadow-none"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-6 print:block print:gap-0">
                  {targetTickets.map((t) => (
                    <div key={t.id} className={targetTickets.length > 1 ? "group-print-page w-full print:mb-0" : "w-full"}>
                      <TicketDocument
                        view={t}
                        showFare={showFare}
                        showQrMeta={showQrMeta}
                        hideEditButtons={true}
                        customTitle={agentTitle}
                      />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    />
  );
}

/* ----------------------------------- page ----------------------------------- */

function TicketRow({
  item,
  selected = false,
  onToggleSelect,
  onOpen,
  onOpenBoardingPass,
}: {
  item: HhrTicketListItem;
  selected?: boolean;
  onToggleSelect?: (id: number) => void;
  onOpen: (id: number) => void;
  onOpenBoardingPass: (id: number) => void;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 px-4 py-2.5 text-[11px] transition-colors ${selected ? "bg-amber-50/60" : "hover:bg-slate-50/70"}`}>
      {onToggleSelect && (
        <button
          type="button"
          onClick={() => onToggleSelect(item.id)}
          className="text-slate-400 hover:text-slate-700"
          title={selected ? "Batalkan pilihan tiket" : "Pilih tiket untuk edit / cetak / PDF"}
        >
          {selected ? (
            <CheckSquare size={16} className="text-[#16325c]" />
          ) : (
            <Square size={16} className="text-slate-300 hover:text-slate-500" />
          )}
        </button>
      )}
      <span className="shrink-0 font-mono font-bold text-slate-800">{item.ticketNumber ?? "tanpa nomor"}</span>
      <span className="min-w-0 flex-1 truncate text-slate-700 font-medium">{item.passengerName ?? "—"}</span>
      <span className="min-w-0 basis-full sm:basis-auto text-slate-500">{item.route ?? "—"}{item.travelDate ? ` · ${item.travelDate}` : ""}{item.seat ? ` · ${item.seat}` : ""}</span>
      <StatusBadge status={item.status} />
      <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold ${item.qr.state === "FOUND" ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-500"}`}><QrCode size={10} />{item.qr.state === "FOUND" ? `QR asli${item.qr.count > 1 ? ` ×${item.qr.count}` : ""}` : item.qr.state === "NOT_FOUND" ? "tanpa QR" : "QR belum diekstrak"}</span>
      {item.isDuplicate && <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600"><CopyCheck size={10} /> duplikat</span>}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onOpenBoardingPass(item.id)}
          title="Buka Boarding Pass"
          aria-label={`Buka boarding pass ${item.ticketNumber ?? item.id}`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-amber-300 bg-[#FFE01B]/25 text-[#0F172A] transition hover:bg-[#FFE01B]/55 cursor-pointer"
        >
          <TrainFront size={13} />
        </button>
        <button
          type="button"
          onClick={() => onOpen(item.id)}
          title="Lihat Dokumen Tiket"
          aria-label={`Lihat dokumen tiket ${item.ticketNumber ?? item.id}`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-[#1d4f9c] transition hover:bg-blue-50 cursor-pointer"
        >
          <Eye size={13} />
        </button>
      </div>
    </div>
  );
}

export function HhrTicketsPage({ onToast }: { onToast: (message: string) => void }) {
  const [list, setList] = useState<HhrTicketListResponse | null>(null);
  const [listError, setListError] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [openId, setOpenId] = useState<number | null>(null);
  const [viewFormat, setViewFormat] = useState<"boarding-pass" | "document">("boarding-pass");
  const [view, setView] = useState<HhrTicketView | null>(null);
  const [viewError, setViewError] = useState("");
  const [loadingView, setLoadingView] = useState(false);
  const [qrStatus, setQrStatus] = useState<Record<number, boolean>>({});
  const [operator, setOperator] = useState("");
  const [agentTitle, setAgentTitle] = useState("");
  const [showFare, setShowFare] = useState(true);
  useEffect(() => {
    setOperator(window.localStorage.getItem("tamima-hhr-operator") || "");
    setAgentTitle(window.localStorage.getItem("tamima-hhr-agent-title") || "");
    setShowFare(window.localStorage.getItem("tamima-hhr-show-fare") !== "0");
  }, []);
  const [filter, setFilter] = useState("");
  const [groupPrintBookingCode, setGroupPrintBookingCode] = useState<string | null>(null);

  // Multi-select & Batch features
  const [archiveFilter, setArchiveFilter] = useState<"ACTIVE" | "ARCHIVED" | "ALL">("ACTIVE");
  const [selectedTicketIds, setSelectedTicketIds] = useState<Set<number>>(new Set());
  const [batchModalData, setBatchModalData] = useState<{
    tickets: Array<{ id: number; ticketNumber?: string | null; passengerName?: string | null; seat?: string | null; route?: string | null; travelDate?: string | null }>;
    bookingCode?: string | null;
  } | null>(null);
  const [previewModalData, setPreviewModalData] = useState<{
    bookingCode?: string | null;
    ticketIds?: number[];
    initialFormat?: PreviewExportFormat;
  } | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [deleteConfirmIds, setDeleteConfirmIds] = useState<number[] | null>(null);

  const loadList = useCallback(async () => {
    setLoadingList(true); setListError("");
    try {
      const response = await apiFetch("/api/hhr/tickets", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Gagal memuat daftar tiket.");
      setList(body as HhrTicketListResponse);
    } catch (error) { setListError(error instanceof Error ? error.message : "Gagal memuat daftar tiket."); }
    finally { setLoadingList(false); }
  }, []);

  const loadView = useCallback(async (id: number) => {
    setLoadingView(true); setViewError(""); setView(null); setQrStatus({});
    try {
      const response = await apiFetch(`/api/hhr/tickets/${id}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ticket) throw new Error(body.error || "Gagal memuat tiket.");
      setView(body.ticket as HhrTicketView);
    } catch (error) { setViewError(error instanceof Error ? error.message : "Gagal memuat tiket."); }
    finally { setLoadingView(false); }
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => {
    // Deep link from the import page: /ticket/hhr-tickets?ticket=<id>
    const id = Number(new URLSearchParams(window.location.search).get("ticket"));
    if (Number.isInteger(id) && id > 0) { setOpenId(id); void loadView(id); }
  }, [loadView]);

  const openBoardingPass = (id: number) => {
    setOpenId(id);
    setViewFormat("boarding-pass");
    void loadView(id);
  };

  const openDocument = (id: number) => {
    setOpenId(id);
    setViewFormat("document");
    void loadView(id);
  };

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);

  const handleUpdatePrice = useCallback(
    async (prices: { price?: number | string; vat?: number | string; total?: number | string; currency?: string }) => {
      if (!openId) return;
      const res = await apiFetch(`/api/hhr/tickets/${openId}/price`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...prices, actor: operator.trim() || "Operator" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Gagal mengubah harga voucher.");
      if (data.ticket) setView(data.ticket);
      onToast("Harga voucher berhasil diperbarui.");
      void loadList();
    },
    [openId, operator, onToast, loadList]
  );

  const handleUpdateFields = useCallback(
    async (fields: Record<string, string | number>) => {
      if (!openId) return;
      const res = await apiFetch(`/api/hhr/tickets/${openId}/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields, actor: operator.trim() || "Operator" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Gagal memperbarui detail tiket.");
      if (data.ticket) setView(data.ticket);
      onToast("Detail tiket berhasil diperbarui (QR asli terjaga).");
      void loadList();
    },
    [openId, operator, onToast, loadList]
  );

  const chunkTicketIds = (ids: number[], size = 50): number[][] => {
    const out: number[][] = [];
    for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
    return out;
  };

  const handleBatchUpdateFields = useCallback(
    async (ticketIds: number[], fields: Record<string, string | number>) => {
      let totalCount = 0;
      for (const batch of chunkTicketIds(ticketIds, 50)) {
        const res = await apiFetch("/api/hhr/tickets/batch-edit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ticketIds: batch,
            fields,
            actor: operator.trim() || "Operator",
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Gagal memperbarui tiket secara massal.");
        totalCount += Number(data.count ?? data.updatedCount ?? batch.length);
      }
      onToast(`${totalCount} tiket berhasil diperbarui (QR asli terjaga 100%).`);
      setSelectedTicketIds(new Set());
      void loadList();
    },
    [operator, onToast, loadList]
  );

  const handleBatchArchive = useCallback(
    async (ticketIds: number[], archived: boolean) => {
      if (!ticketIds.length || batchBusy) return;
      setBatchBusy(true);
      try {
        let totalCount = 0;
        for (const batch of chunkTicketIds(ticketIds, 50)) {
          const res = await apiFetch("/api/hhr/tickets/batch-archive", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ticketIds: batch,
              archived,
              actor: operator.trim() || "Operator",
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Gagal memproses arsip tiket.");
          totalCount += Number(data.count ?? batch.length);
        }
        onToast(
          archived
            ? `${totalCount} tiket dipindahkan ke arsip.`
            : `${totalCount} tiket dipulihkan dari arsip.`
        );
        setSelectedTicketIds(new Set());
        void loadList();
      } catch (err: any) {
        onToast(err?.message || "Gagal memproses arsip tiket.");
      } finally {
        setBatchBusy(false);
      }
    },
    [operator, onToast, loadList, batchBusy]
  );

  const handleConfirmBatchDelete = useCallback(async () => {
    if (!deleteConfirmIds?.length || batchBusy) return;
    setBatchBusy(true);
    try {
      let totalCount = 0;
      for (const batch of chunkTicketIds(deleteConfirmIds, 50)) {
        const res = await apiFetch("/api/hhr/tickets/batch-delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ticketIds: batch,
            actor: operator.trim() || "Operator",
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Gagal menghapus tiket.");
        totalCount += Number(data.count ?? batch.length);
      }
      onToast(`${totalCount} tiket dihapus dari daftar.`);
      setDeleteConfirmIds(null);
      setSelectedTicketIds(new Set());
      void loadList();
    } catch (err: any) {
      onToast(err?.message || "Gagal menghapus tiket.");
    } finally {
      setBatchBusy(false);
    }
  }, [deleteConfirmIds, operator, onToast, loadList, batchBusy]);

  const close = () => { setOpenId(null); setView(null); setViewError(""); setIsDetailModalOpen(false); };
  const reportQr = useCallback((id: number, ok: boolean) => setQrStatus((current) => (current[id] === ok ? current : { ...current, [id]: ok })), []);

  const displayedQrAssets = useMemo(() => {
    if (!view) return [];
    const unique = deduplicateQrAssets(view.qr.assets);
    return viewFormat === "boarding-pass" ? unique.slice(0, 1) : unique;
  }, [view, viewFormat]);

  const qrReady = !!view && displayedQrAssets.every((a) => qrStatus[a.id] === true);
  const qrFailed = !!view && displayedQrAssets.some((a) => qrStatus[a.id] === false);

  const print = () => {
    if (!view) return;
    void apiFetch("/api/hhr/audit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      event: "PRINT", actor: operator.trim() || "Operator", ticketId: null, entityId: view.id, entityType: "reconciliation",
      bookingCode: view.bookingCode, ticketNumber: view.ticketNumber, passengerName: view.fields.passengerName ? String(view.fields.passengerName.value) : null,
      result: "PRINTED", detail: `Tiket Tamima dicetak dari Ticket View (${viewFormat}, status ${view.status}).`,
    }) }).catch(() => undefined);
    const previous = document.title;
    document.title = viewFormat === "boarding-pass"
      ? `BOARDING-PASS-${view.bookingCode ?? "HHR"}-${view.ticketNumber ?? view.id}`
      : `TAMIMA-HHR-${view.ticketNumber ?? view.id}`;
    const restore = () => { document.title = previous; window.removeEventListener("afterprint", restore); };
    window.addEventListener("afterprint", restore);
    window.print();
  };

  const archiveCounts = useMemo(() => {
    if (!list) return { active: 0, archived: 0, total: 0 };
    let active = 0;
    let archived = 0;
    for (const g of list.groups) {
      for (const item of g.items) {
        if (item.status === "ARCHIVED") archived += 1;
        else active += 1;
      }
    }
    return { active, archived, total: active + archived };
  }, [list]);

  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!list) return [];
    return list.groups
      .map((g) => ({
        ...g,
        items: g.items.filter((i) => {
          if (archiveFilter === "ACTIVE" && i.status === "ARCHIVED") return false;
          if (archiveFilter === "ARCHIVED" && i.status !== "ARCHIVED") return false;
          if (!q) return true;
          return [i.ticketNumber, i.passengerName, i.bookingCode, i.route].some((v) =>
            (v ?? "").toLowerCase().includes(q)
          );
        }),
      }))
      .filter((g) => g.items.length);
  }, [list, filter, archiveFilter]);

  const allFilteredItems = useMemo(() => {
    return groups.flatMap((g) => g.items);
  }, [groups]);

  const toggleSelectAllFiltered = () => {
    if (!allFilteredItems.length) return;
    const allSelected = allFilteredItems.every((item) => selectedTicketIds.has(item.id));
    if (allSelected) {
      setSelectedTicketIds(new Set());
    } else {
      setSelectedTicketIds(new Set(allFilteredItems.map((i) => i.id)));
    }
  };

  const selectedItemsList = useMemo(() => {
    if (!list) return [];
    const byId = new Map<number, HhrTicketListItem>();
    for (const g of list.groups) {
      for (const item of g.items) byId.set(item.id, item);
    }
    return Array.from(selectedTicketIds)
      .map((id) => byId.get(id))
      .filter((x): x is HhrTicketListItem => Boolean(x));
  }, [list, selectedTicketIds]);

  const hasArchivedSelected = selectedItemsList.some((i) => i.status === "ARCHIVED");
  const hasActiveSelected = selectedItemsList.some((i) => i.status !== "ARCHIVED");

  const toggleSelectTicket = (id: number) => {
    setSelectedTicketIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectGroup = (groupItems: HhrTicketListItem[]) => {
    const allSelected = groupItems.every((item) => selectedTicketIds.has(item.id));
    setSelectedTicketIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        groupItems.forEach((i) => next.delete(i.id));
      } else {
        groupItems.forEach((i) => next.add(i.id));
      }
      return next;
    });
  };

  if (openId !== null) {
    return (
      <div className="space-y-3">
        <div className="hhr-no-print flex flex-wrap items-center gap-2">
          <button type="button" onClick={close} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50"><ArrowLeft size={13} /> Daftar tiket</button>
          {view && <StatusBadge status={view.status} />}

          {/* VIEW FORMAT SWITCHER */}
          <div className="segmented ml-1" role="group" aria-label="Format Tampilan Tiket">
            <button
              type="button"
              className={viewFormat === "boarding-pass" ? "selected" : ""}
              onClick={() => setViewFormat("boarding-pass")}
            >
              <TrainFront size={13} className="mr-1 inline text-amber-500" /> Boarding Pass (Cebu Style)
            </button>
            <button
              type="button"
              className={viewFormat === "document" ? "selected" : ""}
              onClick={() => setViewFormat("document")}
            >
              Dokumen Resmi (Tabel)
            </button>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {view && !qrReady && !qrFailed && view.qr.assets.length > 0 && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600"><Loader2 size={12} className="animate-spin" /> Memuat QR asli…</span>}
            <label className="hhr-no-print flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] text-slate-500">
              <span className="font-bold uppercase tracking-wider whitespace-nowrap">Judul Agen</span>
              <input
                value={agentTitle}
                onChange={(e) => {
                  setAgentTitle(e.target.value);
                  window.localStorage.setItem("tamima-hhr-agent-title", e.target.value);
                }}
                maxLength={120}
                placeholder="Nama produk agent"
                className="w-[150px] bg-transparent text-[11px] font-bold text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400"
                aria-label="Judul Produk Agen"
              />
              {agentTitle && (
                <button
                  type="button"
                  onClick={() => {
                    setAgentTitle("");
                    window.localStorage.setItem("tamima-hhr-agent-title", "");
                  }}
                  className="rounded text-slate-400 hover:text-slate-700"
                  title="Reset ke judul default"
                  aria-label="Reset judul agen"
                >
                  <X size={11} />
                </button>
              )}
            </label>
            <button
              type="button"
              onClick={() => {
                setShowFare((prev) => {
                  const next = !prev;
                  window.localStorage.setItem("tamima-hhr-show-fare", next ? "1" : "0");
                  return next;
                });
              }}
              className={`hhr-no-print inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-bold transition ${
                showFare
                  ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  : "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100"
              }`}
              title="Tampilkan atau sembunyikan harga tiket di layar, print, dan PDF"
            >
              {showFare ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>{showFare ? "Hide Harga" : "Harga Disembunyikan"}</span>
            </button>
            <label className="hhr-no-print flex items-center gap-1.5 text-[10px] text-slate-500">Operator
              <input value={operator} onChange={(e) => { setOperator(e.target.value); window.localStorage.setItem("tamima-hhr-operator", e.target.value); }} placeholder="Nama petugas" className="w-[130px] rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] outline-none focus:border-[#6380a8]" aria-label="Nama operator" />
            </label>
            {view && (
              <button
                type="button"
                onClick={() => setPreviewModalData({ ticketIds: [view.id], bookingCode: view.bookingCode })}
                disabled={view.qr.assets.length > 0 && !qrReady}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1a2c48] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#304665] disabled:cursor-not-allowed disabled:opacity-50"
                title="Pratinjau Boarding Pass / Dokumen Resmi, Print, atau Export PDF"
              >
                <Eye size={13} /> Preview &amp; Print / PDF
              </button>
            )}
            {view?.bookingCode && (
              <button
                type="button"
                onClick={() => setGroupPrintBookingCode(view.bookingCode)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50"
                title={`Cetak semua tiket & dokumen rombongan (${view.bookingCode})`}
              >
                <Users size={13} /> Dokumen Rombongan
              </button>
            )}
            {view && (
              <button
                type="button"
                onClick={() => setIsDetailModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50"
                title="Edit detail tiket atau isi field kosong secara manual"
              >
                <Edit3 size={13} /> Edit Tiket
              </button>
            )}
          </div>
        </div>
        {loadingView && <div className="hhr-no-print flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-bold text-blue-700"><Loader2 size={14} className="animate-spin" /> Memuat tiket…</div>}
        {viewError && <div className="hhr-no-print flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" /> {viewError}</div>}
        {qrFailed && <div className="hhr-no-print flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" /> Gambar QR asli tidak dapat dimuat (mungkin gagal pemeriksaan integritas). Print dinonaktifkan agar tidak mencetak tiket tanpa QR yang benar.</div>}
        {view?.notices.map((notice) => <div key={notice} className="hhr-no-print flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {notice}</div>)}

        {/* TAMPILKAN BOARDING PASS ATAU TICKET DOCUMENT */}
        {view && viewFormat === "boarding-pass" && (
          <HhrBoardingPass view={view} onQrStatus={reportQr} onPrint={print} onUpdatePrice={handleUpdatePrice} showFare={showFare} customTitle={agentTitle} />
        )}
        {view && viewFormat === "document" && (
          <TicketDocument view={view} onQrStatus={reportQr} onUpdatePrice={handleUpdatePrice} onUpdateFields={handleUpdateFields} showFare={showFare} customTitle={agentTitle} />
        )}

        {view && isDetailModalOpen && (
          <EditTicketModal
            view={view}
            onSave={handleUpdateFields}
            onClose={() => setIsDetailModalOpen(false)}
          />
        )}

        {view && <ExtractionDetails view={view} />}

        {previewModalData && (
          <HhrDocumentExportPreviewModal
            bookingCode={previewModalData.bookingCode}
            ticketIds={previewModalData.ticketIds}
            onClose={() => {
              setPreviewModalData(null);
              setAgentTitle(window.localStorage.getItem("tamima-hhr-agent-title") || "");
              setShowFare(window.localStorage.getItem("tamima-hhr-show-fare") !== "0");
            }}
            onToast={onToast}
          />
        )}

        {groupPrintBookingCode && (
          <HhrGroupPrint
            bookingCode={groupPrintBookingCode}
            onClose={() => {
              setGroupPrintBookingCode(null);
              setAgentTitle(window.localStorage.getItem("tamima-hhr-agent-title") || "");
              setShowFare(window.localStorage.getItem("tamima-hhr-show-fare") !== "0");
            }}
            onToast={onToast}
          />
        )}
      </div>
    );
  }

  return (
    <div className={selectedTicketIds.size > 0 ? "space-y-4 pb-28 sm:pb-24" : "space-y-4"}>
      {/* FEATURED BOARDING PASS CARD: SALMAN ALFARISI */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#FFE01B] bg-gradient-to-r from-[#FFE01B]/15 via-amber-50/50 to-white p-4 shadow-sm">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#FFE01B] text-[#0F172A] shadow-xs">
            <TrainFront size={24} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#16325c]">
                Official Digital Boarding Pass
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                <BadgeCheck size={11} /> VERIFIED
              </span>
            </div>
            <h2 className="text-base font-black tracking-tight text-slate-900 uppercase">
              SALMAN ALFARISI
            </h2>
            <p className="text-[11px] text-slate-600 font-medium">
              Booking <strong className="font-mono text-slate-800">3052733E8</strong> · Tiket <strong className="font-mono text-slate-800">0031349CE4586703</strong> · Makkah (15:30) → Madinah (17:50) · Total SAR 186.30
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewModalData({ bookingCode: "3052733E8" })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#16325c] bg-white px-3.5 py-2 text-xs font-bold text-[#16325c] shadow-xs transition hover:bg-[#16325c]/5 active:scale-95"
          >
            <Eye size={14} /> Preview &amp; Cetak (7 Pax)
          </button>
          <button
            type="button"
            onClick={() => openBoardingPass(9)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-black text-[#FFE01B] shadow-md transition hover:bg-slate-800 active:scale-95"
          >
            <TrainFront size={14} /> Buka Boarding Pass
          </button>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <div className="segmented" role="group" aria-label="Filter Status Arsip Tiket">
          <button
            type="button"
            className={archiveFilter === "ACTIVE" ? "selected" : ""}
            onClick={() => { setArchiveFilter("ACTIVE"); setSelectedTicketIds(new Set()); }}
          >
            Aktif ({archiveCounts.active})
          </button>
          <button
            type="button"
            className={archiveFilter === "ARCHIVED" ? "selected" : ""}
            onClick={() => { setArchiveFilter("ARCHIVED"); setSelectedTicketIds(new Set()); }}
          >
            Diarsipkan ({archiveCounts.archived})
          </button>
          <button
            type="button"
            className={archiveFilter === "ALL" ? "selected" : ""}
            onClick={() => { setArchiveFilter("ALL"); setSelectedTicketIds(new Set()); }}
          >
            Semua ({archiveCounts.total})
          </button>
        </div>

        <label className="flex min-w-0 sm:min-w-[220px] w-full sm:w-auto flex-1 items-center gap-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5">
          <Search size={14} className="text-slate-400" />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Cari nomor tiket, penumpang, Booking Code, rute…" className="w-full bg-transparent text-[12px] outline-none" aria-label="Cari tiket" />
        </label>

        {allFilteredItems.length > 0 && (
          <button
            type="button"
            onClick={toggleSelectAllFiltered}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#16325c] transition hover:bg-slate-50"
          >
            {allFilteredItems.every((i) => selectedTicketIds.has(i.id)) ? (
              <CheckSquare size={13} />
            ) : (
              <Square size={13} />
            )}
            {allFilteredItems.every((i) => selectedTicketIds.has(i.id))
              ? "Batalkan Semua"
              : `Pilih Semua (${allFilteredItems.length})`}
          </button>
        )}

        <TableExportButton
          size="xs"
          disabled={!allFilteredItems.length}
          getData={() => ({
            filename: `tamima-hhr-tickets-${new Date().toISOString().slice(0, 10)}`,
            sheetName: "HHR Tickets",
            title: "Daftar Tiket HHR Haramain",
            subtitle: `${allFilteredItems.length} tiket (${archiveFilter})`,
            headers: ["Ticket Number", "Booking Code", "Passenger", "Route", "Travel Date", "Seat", "Status", "QR State", "QR Count", "Duplicate"],
            rows: allFilteredItems.map((i) => [
              i.ticketNumber ?? "-",
              i.bookingCode ?? "-",
              i.passengerName ?? "-",
              i.route ?? "-",
              i.travelDate ?? "-",
              i.seat ?? "-",
              i.status,
              i.qr.state,
              i.qr.count,
              i.isDuplicate ? "Ya" : "Tidak",
            ]),
          })}
        />

        <button type="button" onClick={() => void loadList()} disabled={loadingList} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">{loadingList ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Muat ulang</button>
      </div>
      {listError && <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700"><AlertCircle size={14} className="mt-0.5 shrink-0" /> {listError}</div>}
      {loadingList && !list && <div className="flex items-center gap-2 text-[11px] font-bold text-blue-600"><Loader2 size={13} className="animate-spin" /> Memuat tiket…</div>}
      {list && list.truncated && <p className="text-[10px] text-amber-700">Menampilkan {list.shown} dari {list.total} halaman tiket terbaru.</p>}
      {list && !list.groups.length && (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-[13px] font-bold text-slate-700">Belum ada tiket HHR yang direkonsiliasi</p>
          <p className="mt-1 text-[11px] text-slate-500">Impor tiket di Ticket → HHR. QR, OCR, dan rekonsiliasi berjalan otomatis; tiket yang sudah direkonsiliasi muncul di sini.</p>
          <Link href="/ticket/hhr" className="mt-3 inline-block rounded-md bg-[#1a2c48] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#304665]">Buka Import Ticket</Link>
        </div>
      )}

      {groups.map((group) => {
        const isGroupAllSelected = group.items.length > 0 && group.items.every((i) => selectedTicketIds.has(i.id));
        return (
          <section key={group.bookingCode ?? "none"} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleSelectGroup(group.items)}
                  className="mr-1 text-slate-500 hover:text-slate-800"
                  title={isGroupAllSelected ? "Batalkan pilihan grup ini" : "Pilih seluruh tiket grup ini"}
                >
                  {isGroupAllSelected ? (
                    <CheckSquare size={16} className="text-[#16325c]" />
                  ) : (
                    <Square size={16} className="text-slate-400 hover:text-slate-600" />
                  )}
                </button>
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Booking Code</span>
                <strong className="font-mono text-[13px] text-slate-900">{group.bookingCode ?? "Belum dapat dikelompokkan"}</strong>
                <span className="text-[10px] text-slate-500">{group.items.length} tiket</span>
                <span className="text-[10px] font-semibold text-emerald-700">{group.verified} verified</span>
                {group.reviewRequired > 0 && <span className="text-[10px] font-semibold text-amber-700">{group.reviewRequired} perlu review</span>}
              </div>

              {group.bookingCode && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBatchModalData({ tickets: group.items, bookingCode: group.bookingCode })}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 shadow-xs transition hover:bg-slate-50 active:scale-95"
                    title={`Edit shared fields seluruh tiket ${group.bookingCode} sekaligus (QR asli terlindungi 100%)`}
                  >
                    <Edit3 size={12} className="text-amber-600" /> Edit Sekaligus ({group.items.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewModalData({ bookingCode: group.bookingCode })}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#16325c] bg-[#16325c]/5 px-2.5 py-1.5 text-[11px] font-bold text-[#16325c] shadow-xs transition hover:bg-[#16325c]/10 active:scale-95"
                    title="Pratinjau semua dokumen ekspor, Print, atau Export PDF"
                  >
                    <Eye size={12} /> Preview &amp; Export
                  </button>

                  <button
                    type="button"
                    onClick={() => setGroupPrintBookingCode(group.bookingCode)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#16325c] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-[#254677] active:scale-95"
                  >
                    <Printer size={12} /> Cetak Dokumen Grup
                  </button>
                </div>
              )}
            </div>
            {group.items.map((item) => (
              <TicketRow
                key={item.id}
                item={item}
                selected={selectedTicketIds.has(item.id)}
                onToggleSelect={toggleSelectTicket}
                onOpen={openDocument}
                onOpenBoardingPass={openBoardingPass}
              />
            ))}
          </section>
        );
      })}

      {list && list.groups.length > 0 && !groups.length && <p className="text-[11px] text-slate-400">Tidak ada tiket yang cocok dengan pencarian.</p>}

      {/* FLOATING BULK ACTIONS TOOLBAR (WHEN TICKETS CHECKED) */}
      {selectedTicketIds.size > 0 && (
        <div className="hhr-no-print fixed bottom-[calc(64px+env(safe-area-inset-bottom))] min-[901px]:bottom-6 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-40 flex flex-wrap items-center justify-center gap-2 rounded-2xl border-2 border-[#002B8F] bg-white px-3.5 py-2.5 shadow-2xl sm:max-w-[95vw]">
          <div className="flex items-center gap-2 pr-2 border-r border-slate-200">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#002B8F] text-xs font-black text-white">
              {selectedTicketIds.size}
            </span>
            <span className="text-xs font-bold text-slate-800 whitespace-nowrap">
              Tiket Terpilih
            </span>
            {selectedTicketIds.size < allFilteredItems.length && (
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                className="text-[11px] font-bold text-[#002B8F] underline hover:text-blue-700 whitespace-nowrap cursor-pointer"
              >
                Pilih semua ({allFilteredItems.length})
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={batchBusy}
            onClick={() => {
              setBatchModalData({ tickets: selectedItemsList });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-black text-slate-950 shadow-xs transition hover:bg-amber-400 disabled:opacity-50"
            title="Edit nilai field yang sama untuk semua tiket terpilih tanpa merusak QR"
          >
            <Edit3 size={13} /> Edit
          </button>

          <button
            type="button"
            disabled={batchBusy}
            onClick={() => {
              setPreviewModalData({ ticketIds: Array.from(selectedTicketIds), initialFormat: "pdf" });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#002B8F] px-3 py-1.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
          >
            <Eye size={13} /> Preview &amp; Print / PDF ({selectedTicketIds.size})
          </button>

          {hasActiveSelected && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleBatchArchive(Array.from(selectedTicketIds), true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Archive size={13} /> Arsipkan
            </button>
          )}

          {hasArchivedSelected && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleBatchArchive(Array.from(selectedTicketIds), false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <ArchiveRestore size={13} /> Pulihkan
            </button>
          )}

          <button
            type="button"
            disabled={batchBusy}
            onClick={() => setDeleteConfirmIds(Array.from(selectedTicketIds))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            <Trash2 size={13} /> Hapus
          </button>

          <button
            type="button"
            onClick={() => setSelectedTicketIds(new Set())}
            className="ml-1 text-xs font-bold text-slate-400 hover:text-slate-700"
          >
            Batalkan
          </button>
        </div>
      )}

      {/* INLINE CONFIRMATION MODAL FOR BATCH DELETE */}
      {deleteConfirmIds && deleteConfirmIds.length > 0 && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !batchBusy) setDeleteConfirmIds(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-100 text-red-600">
                <Trash2 size={20} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Hapus {deleteConfirmIds.length} Tiket Terpilih?
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Tiket yang dihapus akan hilang dari daftar tampilan, sementara riwayat audit &amp; aset QR sumber tetap terlindungi. Anda juga dapat memilih <strong>Arsipkan</strong> agar tiket masih bisa dipulihkan nanti.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => setDeleteConfirmIds(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => void handleConfirmBatchDelete()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {batchBusy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                Ya, Hapus {deleteConfirmIds.length} Tiket
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BATCH EDIT MODAL */}
      {batchModalData && (
        <BatchEditTicketsModal
          tickets={batchModalData.tickets}
          bookingCode={batchModalData.bookingCode}
          onSave={(fields) => handleBatchUpdateFields(batchModalData.tickets.map((t) => t.id), fields)}
          onClose={() => setBatchModalData(null)}
        />
      )}

      {/* EXPORT PREVIEW MODAL */}
      {previewModalData && (
        <HhrDocumentExportPreviewModal
          bookingCode={previewModalData.bookingCode}
          ticketIds={previewModalData.ticketIds}
          initialFormat={previewModalData.initialFormat}
          onClose={() => setPreviewModalData(null)}
          onToast={onToast}
        />
      )}

      {/* GROUP PRINT MODAL */}
      {groupPrintBookingCode && (
        <HhrGroupPrint
          bookingCode={groupPrintBookingCode}
          onClose={() => setGroupPrintBookingCode(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
}

