"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Calculator,
  Download,
  Edit3,
  Loader2,
  Maximize2,
  Printer,
  QrCode,
  Save,
  TrainFront,
} from "lucide-react";
import { HhrQrImage } from "@/components/hhr-qr-image";
import {
  FullScreenQrModal,
  SplitFlapText,
  usePrefersReducedMotion,
  type RoutePassMetaCell,
} from "@/components/mobile-boarding-pass";
import {
  QR_MATCH_LABEL,
  computeJourneyDuration,
  deduplicateQrAssets,
  formatTimeDisplay,
  resolveStationEndpoint,
  type HhrTicketView,
  type QrAssetView,
} from "@/lib/hhr-ticket-model";

interface HhrBoardingPassProps {
  view?: HhrTicketView | null;
  onQrStatus?: (id: number, ok: boolean) => void;
  onPrint?: () => void;
  onUpdatePrice?: (prices: { price?: number | string; vat?: number | string; total?: number | string; currency?: string }) => Promise<void>;
  hideActions?: boolean;
  showFare?: boolean;
  showQrMeta?: boolean;
  customTitle?: string;
  className?: string;
}

export function HhrBoardingPass({
  view,
  onQrStatus,
  onPrint,
  onUpdatePrice,
  hideActions = false,
  showFare = true,
  showQrMeta = true,
  customTitle = "",
  className = "",
}: HhrBoardingPassProps) {
  const agentTitle = customTitle.trim();
  const reducedMotion = usePrefersReducedMotion();
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [isEditingPrice, setIsEditingPrice] = useState(false);
  const [priceInput, setPriceInput] = useState("");
  const [vatInput, setVatInput] = useState("");
  const [totalInput, setTotalInput] = useState("");
  const [currencyInput, setCurrencyInput] = useState("SAR");
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceError, setPriceError] = useState("");

  // Field values with tailored per-passenger resolution
  const bookingCode =
    view?.bookingCode ||
    (view?.fields?.bookingCode?.value as string) ||
    "3052733E8";
  const ticketNumber =
    view?.ticketNumber ||
    (view?.fields?.ticketNumber?.value as string) ||
    "0031349CE4586703";
  const passengerName =
    (view?.fields?.passengerName?.value as string) ||
    view?.rows?.find((r) => r.key === "passenger")?.display ||
    "SALMAN ALFARISI";
  const serviceClass =
    (view?.fields?.serviceClass?.value as string) ||
    view?.rows?.find((r) => r.key === "class")?.display ||
    "Economy";
  const departureTime = formatTimeDisplay(
    (view?.fields?.departure?.value as string) ||
      view?.rows?.find((r) => r.key === "departure")?.display ||
      "15:30"
  );
  const arrivalTime = formatTimeDisplay(
    (view?.fields?.arrival?.value as string) ||
      view?.rows?.find((r) => r.key === "arrival")?.display ||
      "17:50"
  );
  const travelDate =
    view?.rows?.find((r) => r.key === "date")?.display &&
    !view?.rows?.find((r) => r.key === "date")?.missing
      ? view.rows.find((r) => r.key === "date")!.display
      : (view?.fields?.travelDate?.value as string) || "";

  const originEndpoint = resolveStationEndpoint(
    (view?.fields?.origin?.value as string) || "MAKKAH"
  );
  const destEndpoint = resolveStationEndpoint(
    (view?.fields?.destination?.value as string) || "MADINAH"
  );
  const journeyDuration = computeJourneyDuration(departureTime, arrivalTime);

  const rawTrain =
    (view?.fields?.train?.value as string) ||
    view?.rows?.find((r) => r.key === "train")?.display ||
    "-";
  const rawCoach =
    (view?.fields?.coach?.value as string) ||
    view?.rows?.find((r) => r.key === "coach")?.display ||
    "-";
  const rawSeat =
    (view?.fields?.seat?.value as string) ||
    view?.rows?.find((r) => r.key === "seat")?.display ||
    "-";

  const cleanVal = (v: string) => (!v || v === "—" ? "-" : v);
  const trainVal = cleanVal(rawTrain);
  const coachVal = cleanVal(rawCoach);
  const seatVal = cleanVal(rawSeat);

  const metaCells: [RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell, RoutePassMetaCell] = [
    { label: "Train", value: trainVal, flap: trainVal !== "-" },
    { label: "Depart", value: departureTime },
    { label: "Coach", value: coachVal },
    { label: "Seat", value: seatVal },
  ];

  const priceVal = view?.fields?.price?.value
    ? Number(view.fields.price.value).toFixed(2)
    : "162.00";
  const vatVal = view?.fields?.vat?.value
    ? Number(view.fields.vat.value).toFixed(2)
    : "24.30";
  const totalVal = view?.fields?.total?.value
    ? Number(view.fields.total.value).toFixed(2)
    : "186.30";
  const currencyCode = (view?.fields?.currency?.value as string) || "SAR";

  // Original QR asset (deduplicated; NEVER fabricated or regenerated)
  const primaryQr: QrAssetView | undefined = deduplicateQrAssets(view?.qr?.assets ?? [])[0];
  const qrImageUrl = primaryQr?.imageUrl || "";

  const statusText =
    view?.status === "REVIEW_REQUIRED"
      ? "Review Required"
      : view?.status === "ARCHIVED"
      ? "Archived"
      : "Verified";

  const statusNote = primaryQr
    ? `${QR_MATCH_LABEL[primaryQr.match]} · Original HHR QR`
    : view?.qr?.state === "NOT_EXTRACTED"
    ? "QR not yet extracted from source document"
    : "No QR found in source document";

  const handlePrint = () => {
    if (onPrint) {
      onPrint();
      return;
    }
    const prevTitle = document.title;
    document.title = `BOARDING-PASS-${bookingCode}-${ticketNumber}`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 1000);
  };

  return (
    <div className={`mx-auto w-full max-w-[408px] my-4 ${className}`}>
      {/* ACTION BAR (SCREEN ONLY) */}
      {!hideActions && (
        <div className="hhr-no-print mb-3 flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-600">
            <TrainFront size={15} className="text-neutral-900" />
            <span>Haramain Boarding Pass</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-neutral-800 shadow-2xs transition hover:bg-neutral-50 active:scale-95"
            >
              <Printer size={13} /> Cetak
            </button>
            {view?.id && (
              <a
                href={`/api/hhr/tickets/${view.id}/pdf${(() => {
                  const params = new URLSearchParams();
                  if (!showFare) params.set("hideFare", "1");
                  if (agentTitle) params.set("title", agentTitle);
                  const qs = params.toString();
                  return qs ? `?${qs}` : "";
                })()}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-950 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-neutral-800 active:scale-95"
              >
                <Download size={13} /> PDF
              </a>
            )}
          </div>
        </div>
      )}

      {/* UNIFIED HIGH-CONTRAST ROUTE PASS CARD */}
      <article
        data-ticket-boarding-pass
        className="hhr-ticket-doc relative overflow-hidden rounded-3xl border border-neutral-200 bg-white text-neutral-950 shadow-[0_20px_50px_-24px_rgba(15,23,42,0.22)] print:shadow-none print:border-neutral-300 print:rounded-none"
      >
        {/* 1. ROUTE-FIRST HEADER — oversized codes readable at arm's length */}
        <header className="px-6 pt-6 pb-5">
          {agentTitle && (
            <div className="mb-3 border-b border-neutral-200 pb-2.5 text-center">
              <div className="text-[13px] font-black uppercase tracking-[0.06em] text-neutral-950 leading-snug break-words">
                {agentTitle}
              </div>
              <div className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-400">
                Haramain High Speed Rail · Boarding Pass
              </div>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-neutral-500">
            <span className="inline-flex min-w-0 items-center gap-1.5 uppercase tabular-nums">
              <TrainFront size={13} className="shrink-0 text-neutral-500" />
              <strong className="font-bold text-neutral-900">HHR</strong>
              <span>·</span>
              <span className="truncate font-mono">{bookingCode}</span>
            </span>
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-500">
              {travelDate || "Haramain Rail"}
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <div className="min-w-0 text-left">
              <div className="text-[44px] font-black leading-[0.95] tracking-[-0.04em] text-neutral-950 tabular-nums sm:text-[50px]">
                {originEndpoint.code}
              </div>
              <div className="mt-2 truncate text-[12px] font-semibold text-neutral-600">
                {originEndpoint.name}
              </div>
              <div className="mt-0.5 text-[14px] font-bold text-neutral-900 tabular-nums">
                {departureTime}
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-center px-1 text-center">
              <ArrowRight size={25} strokeWidth={2.4} className="text-neutral-400" aria-hidden="true" />
              <span className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-400 tabular-nums whitespace-nowrap">
                {journeyDuration ?? "Express"}
              </span>
            </div>

            <div className="min-w-0 text-right">
              <div className="text-[44px] font-black leading-[0.95] tracking-[-0.04em] text-neutral-950 tabular-nums sm:text-[50px]">
                {destEndpoint.code}
              </div>
              <div className="mt-2 truncate text-[12px] font-semibold text-neutral-600">
                {destEndpoint.name}
              </div>
              <div className="mt-0.5 text-[14px] font-bold text-neutral-900 tabular-nums">
                {arrivalTime}
              </div>
            </div>
          </div>

          {/* LIVE STATUS BAR — single brand accent reserved strictly for active status dot & primary CTA */}
          {showQrMeta && (
            <div
              role="status"
              aria-live="polite"
              className="mt-5 flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="mbp-status-dot h-2.5 w-2.5 shrink-0 rounded-full bg-[#1d4ed8]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-neutral-950">
                    {statusText}
                  </div>
                  <div className="truncate text-[11px] text-neutral-600">{statusNote}</div>
                </div>
              </div>
              <span className="shrink-0 rounded-md border border-neutral-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-neutral-700">
                {serviceClass}
              </span>
            </div>
          )}
        </header>

        {/* 2. SINGLE-ROW RAIL METADATA — Train · Depart · Coach · Seat */}
        <section
          aria-label="Train, departure time, coach, and seat"
          className="border-y border-neutral-200 bg-white px-3 py-4"
        >
          <div className="grid grid-cols-4 divide-x divide-neutral-200">
            {metaCells.map((cell) => (
              <div key={cell.label} className="flex min-w-0 flex-col items-center px-1 text-center">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500 whitespace-nowrap">
                  {cell.label}
                </span>
                {cell.flap ? (
                  <div className="mt-1.5 flex min-h-[34px] items-center justify-center sm:min-h-[36px]">
                    <SplitFlapText value={cell.value} size="md" reducedMotion={reducedMotion} />
                  </div>
                ) : (
                  <div className="mt-1.5 flex min-h-[34px] max-w-full items-center justify-center truncate text-[18px] font-black leading-none text-neutral-950 tabular-nums sm:min-h-[36px] sm:text-[20px]">
                    {cell.value}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Perforated ticket divider */}
        <div className="relative flex items-center justify-between bg-neutral-50/60" aria-hidden="true">
          <span className="-ml-2.5 h-5 w-5 rounded-full border border-neutral-200 bg-neutral-100 print:bg-white" />
          <span className="mx-2 flex-1 border-b border-dashed border-neutral-300" />
          <span className="-mr-2.5 h-5 w-5 rounded-full border border-neutral-200 bg-neutral-100 print:bg-white" />
        </div>

        {/* 3. ORIGINAL HHR QR PASS CARD (never regenerated!) */}
        <section className="bg-neutral-50/60 px-6 pt-3 pb-5">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                Passenger
              </span>
              <strong className="mt-0.5 block truncate text-[15px] font-black tracking-tight text-neutral-950 uppercase">
                {passengerName}
              </strong>
            </div>
            <div className="shrink-0 text-right">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                Ticket No.
              </span>
              <span className="mt-0.5 block font-mono text-[12px] font-bold text-neutral-900 tabular-nums">
                {ticketNumber}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => primaryQr && qrImageUrl && setQrModalOpen(true)}
            disabled={!primaryQr || !qrImageUrl}
            aria-label="Tap to expand original HHR QR code for full-screen scanning"
            className="hhr-qr-frame group flex w-full flex-col items-center rounded-2xl border border-neutral-200 bg-white p-4 text-center transition hover:border-neutral-400 disabled:cursor-default disabled:hover:border-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]"
          >
            <HhrQrImage
              src={qrImageUrl}
              hd
              dataQrAsset={primaryQr?.id}
              alt={`QR Asli HHR ${bookingCode}`}
              width={216}
              height={216}
              className="mx-auto h-52 w-52 sm:h-[216px] sm:w-[216px]"
              onLoad={() => primaryQr && onQrStatus?.(primaryQr.id, true)}
              onError={() => primaryQr && onQrStatus?.(primaryQr.id, false)}
              fallback={
                <div className="grid h-52 w-52 place-items-center rounded-xl bg-neutral-50 text-xs font-semibold text-neutral-500">
                  <div className="p-3 text-center">
                    <QrCode size={44} className="mx-auto mb-2 text-neutral-300" />
                    <span className="block text-[11px] font-bold text-neutral-700">
                      {qrImageUrl ? "QR ASLI GAGAL DIMUAT" : "QR ASLI BELUM TERSEDIA"}
                    </span>
                    <span className="mt-1 block text-[9px] text-neutral-500">
                      Tamima tidak membuat QR pengganti.
                    </span>
                  </div>
                </div>
              }
            />
            {primaryQr && qrImageUrl && (
              <span className="hhr-no-print mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-600 transition group-hover:text-neutral-950">
                <Maximize2 size={12} />
                <span>Tap QR for full-screen bright scan</span>
              </span>
            )}
          </button>

          {primaryQr && qrImageUrl && (
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="hhr-no-print mt-3.5 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#1d4ed8] px-4 py-2.5 text-[13px] font-bold tracking-wide text-white transition hover:bg-[#1e40af] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]"
            >
              <Maximize2 size={15} />
              <span>Expand Pass for Scan</span>
            </button>
          )}

          {showQrMeta && (
            <p className="mt-2.5 text-center text-[9.5px] text-neutral-500">
              {primaryQr
                ? "QR asli HHR ditampilkan HD dari dokumen sumber — tidak dibuat ulang."
                : "Tidak ada QR pada dokumen sumber. Tamima tidak membuat QR pengganti."}
            </p>
          )}

          {/* FARE BREAKDOWN (EDITABLE — PRESERVED) */}
          {showFare && (
            <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-3.5">
              <div className="mb-2 flex items-center justify-between border-b border-neutral-100 pb-1.5">
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-neutral-500">
                  Fare Breakdown (Tarif)
                </span>
                {onUpdatePrice && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingPrice(!isEditingPrice);
                      if (!isEditingPrice) {
                        setPriceInput(priceVal);
                        setVatInput(vatVal);
                        setTotalInput(totalVal);
                        setCurrencyInput(currencyCode);
                      }
                    }}
                    className="hhr-no-print inline-flex items-center gap-1 rounded border border-neutral-300 bg-white px-2 py-0.5 text-[9px] font-bold text-neutral-800 hover:bg-neutral-50 transition"
                  >
                    <Edit3 size={10} />
                    {isEditingPrice ? "Batal" : "Edit Harga"}
                  </button>
                )}
              </div>

              {isEditingPrice ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!onUpdatePrice) return;
                    setSavingPrice(true);
                    setPriceError("");
                    try {
                      await onUpdatePrice({
                        price: priceInput,
                        vat: vatInput,
                        total: totalInput,
                        currency: currencyInput,
                      });
                      setIsEditingPrice(false);
                    } catch (err: any) {
                      setPriceError(err?.message || "Gagal menyimpan harga.");
                    } finally {
                      setSavingPrice(false);
                    }
                  }}
                  className="hhr-no-print space-y-2 pt-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-bold text-neutral-800">Ubah Nilai Tarif Tiket</span>
                    <button
                      type="button"
                      onClick={() => {
                        const num = parseFloat(priceInput.replace(/[^0-9.]/g, "") || "0");
                        if (!isNaN(num) && num > 0) {
                          const vat = (num * 0.15).toFixed(2);
                          const total = (num + parseFloat(vat)).toFixed(2);
                          setVatInput(vat);
                          setTotalInput(total);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded bg-neutral-900 px-2 py-0.5 text-[8.5px] font-bold text-white hover:bg-neutral-800"
                    >
                      <Calculator size={10} /> Auto 15% VAT
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[8.5px] font-bold uppercase text-neutral-500">Price</label>
                      <input
                        type="text"
                        value={priceInput}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPriceInput(val);
                          const num = parseFloat(val.replace(/[^0-9.]/g, ""));
                          if (!isNaN(num) && num > 0) {
                            const vat = (num * 0.15).toFixed(2);
                            const total = (num + parseFloat(vat)).toFixed(2);
                            setVatInput((prev) => (prev && prev !== "0" && prev !== "" ? prev : vat));
                            setTotalInput((prev) => (prev && prev !== "0" && prev !== "" ? prev : total));
                          }
                        }}
                        placeholder="162.00"
                        className="mt-0.5 w-full rounded border border-neutral-300 bg-white px-2 py-1 font-mono text-[11px] font-bold outline-none focus:border-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[8.5px] font-bold uppercase text-neutral-500">VAT</label>
                      <input
                        type="text"
                        value={vatInput}
                        onChange={(e) => setVatInput(e.target.value)}
                        placeholder="24.30"
                        className="mt-0.5 w-full rounded border border-neutral-300 bg-white px-2 py-1 font-mono text-[11px] font-bold outline-none focus:border-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[8.5px] font-bold uppercase text-neutral-900">Total</label>
                      <input
                        type="text"
                        value={totalInput}
                        onChange={(e) => setTotalInput(e.target.value)}
                        placeholder="186.30"
                        className="mt-0.5 w-full rounded border-2 border-neutral-900 bg-white px-2 py-1 font-mono text-[11px] font-black text-neutral-950 outline-none"
                      />
                    </div>
                  </div>
                  {priceError && <div className="text-[9.5px] font-bold text-red-600">{priceError}</div>}
                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsEditingPrice(false)}
                      className="rounded border border-neutral-300 bg-white px-2.5 py-1 text-[9.5px] font-bold text-neutral-600 hover:bg-neutral-50"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={savingPrice}
                      className="inline-flex items-center gap-1 rounded bg-neutral-950 px-3 py-1 text-[9.5px] font-extrabold text-white hover:bg-neutral-800 disabled:opacity-50"
                    >
                      {savingPrice ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                      Simpan Harga
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-3 divide-x divide-neutral-200 text-center">
                  <div className="px-1">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                      Fare
                    </span>
                    <span className="font-mono text-xs font-extrabold text-neutral-800 tabular-nums">
                      {currencyCode} {priceVal}
                    </span>
                  </div>
                  <div className="px-1">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-500">
                      VAT
                    </span>
                    <span className="font-mono text-xs font-extrabold text-neutral-800 tabular-nums">
                      {currencyCode} {vatVal}
                    </span>
                  </div>
                  <div className="px-1">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-neutral-900">
                      Total
                    </span>
                    <strong className="font-mono text-xs font-black text-neutral-950 tabular-nums">
                      {currencyCode} {totalVal}
                    </strong>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Minimal neutral footer */}
        <footer className="border-t border-neutral-200 bg-white px-6 py-3 text-center">
          <p className="text-[9px] font-bold uppercase tracking-[0.1em] text-neutral-500">
            {agentTitle ? `${agentTitle.toUpperCase()} · OFFICIAL HHR COPY` : "TAMIMA HAJJ & UMRAH HANDLING · OFFICIAL HHR COPY"}
          </p>
        </footer>
      </article>

      {/* Full-screen brightness-boosted modal displaying the EXACT original HHR QR */}
      {qrModalOpen && primaryQr && qrImageUrl && (
        <FullScreenQrModal
          title={`${originEndpoint.code} → ${destEndpoint.code}`}
          subtitle={`HHR · ${passengerName} · ${bookingCode}`}
          qrUrl={qrImageUrl}
          qrAlt={`Full-screen original HHR QR ${bookingCode}`}
          metaCells={metaCells}
          onClose={() => setQrModalOpen(false)}
        />
      )}
    </div>
  );
}
