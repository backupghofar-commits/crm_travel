"use client";

import React from "react";
import { BadgeCheck, CheckCircle2, FileText, MapPin, TrainFront } from "lucide-react";
import type { HhrTicketView } from "@/lib/hhr-ticket-model";

interface HhrGroupManifestProps {
  bookingCode: string;
  tickets: HhrTicketView[];
  operator?: string;
  hideActions?: boolean;
  showFare?: boolean;
  customTitle?: string;
}

export function HhrGroupManifest({
  bookingCode,
  tickets,
  operator = "Operator Tamima",
  hideActions = false,
  showFare = true,
  customTitle = "",
}: HhrGroupManifestProps) {
  const agentTitle = customTitle.trim();
  // Aggregate metadata from tickets
  const firstTicket = tickets[0];
  const departureTime =
    (firstTicket?.fields?.departure?.value as string) || "15:30";
  const arrivalTime =
    (firstTicket?.fields?.arrival?.value as string) || "17:50";
  const originStation =
    (firstTicket?.fields?.origin?.value as string) || "MAKKAH";
  const destStation =
    (firstTicket?.fields?.destination?.value as string) || "MADINAH";
  const serviceClass =
    (firstTicket?.fields?.serviceClass?.value as string) || "Economy";
  const travelDate =
    (firstTicket?.fields?.travelDate?.value as string) || "2026-10-26";

  const totalFare = tickets.reduce((sum, t) => {
    const val = t.fields?.total?.value ? Number(t.fields.total.value) : 186.30;
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);

  const verifiedCount = tickets.filter((t) => t.status === "VERIFIED").length;

  return (
    <article
      data-hhr-group-manifest
      className="mx-auto w-full max-w-[840px] overflow-hidden rounded-xl border border-slate-200 bg-white p-7 text-slate-800 shadow-sm print:max-w-none print:border-none print:p-0 print:shadow-none"
    >
      {/* HEADER RESMI MANIFEST */}
      <header className="border-b-2 border-[#16325c] pb-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-[#16325c] text-white">
              <TrainFront size={26} className="text-[#FFE01B]" />
            </div>
            <div>
              <span className="text-[10px] font-black tracking-widest text-[#16325c] uppercase">
                {agentTitle ? agentTitle.toUpperCase() : "TAMIMA HAJJ & UMRAH HANDLING SERVICE"}
              </span>
              <h1 className="text-xl font-black uppercase tracking-tight text-slate-900 sm:text-2xl">
                {agentTitle ? `Manifest Penumpang · ${agentTitle}` : "Manifest Penumpang Rombongan HHR"}
              </h1>
              <p className="text-[10px] text-slate-500 font-semibold tracking-wide">
                Haramain High Speed Railway · Group Clearance &amp; Boarding Roster
              </p>
            </div>
          </div>
          <div className="text-right">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
              Booking Reference (PNR)
            </span>
            <div className="font-mono text-xl font-black text-[#16325c]">
              {bookingCode}
            </div>
            <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
              <BadgeCheck size={12} /> {verifiedCount} / {tickets.length} Verified
            </div>
          </div>
        </div>

        {/* TRIP & ROUTE SUMMARY STRIP */}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-4 border border-slate-100">
          <div>
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Rute &amp; Stasiun
            </span>
            <strong className="text-[12px] font-black text-slate-800">
              {originStation} → {destStation}
            </strong>
          </div>
          <div>
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Jadwal Perjalanan
            </span>
            <strong className="text-[12px] font-black text-slate-800">
              {departureTime} - {arrivalTime}
            </strong>
          </div>
          <div>
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Kelas Layanan
            </span>
            <strong className="text-[12px] font-black text-slate-800">
              {serviceClass} Class
            </strong>
          </div>
          <div>
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
              {showFare ? "Total Jamaah / Biaya" : "Total Jamaah"}
            </span>
            <strong className="text-[12px] font-black text-[#16325c]">
              {showFare ? `${tickets.length} Pax · SAR ${totalFare.toFixed(2)}` : `${tickets.length} Pax`}
            </strong>
          </div>
        </div>
      </header>

      {/* MANIFEST TABLE */}
      <section className="my-5 min-w-0 max-w-full overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[680px] print:min-w-0 border-collapse text-left text-[11px]">
          <thead>
            <tr className="border-b-2 border-slate-200 bg-slate-100 text-[9px] font-black uppercase tracking-wider text-slate-600">
              <th className="whitespace-nowrap py-2 px-1.5 text-center w-8">No</th>
              <th className="whitespace-nowrap py-2 px-2">Nama Jamaah (Sesuai Tiket)</th>
              <th className="whitespace-nowrap py-2 px-1.5 font-mono">No. Tiket HHR</th>
              <th className="whitespace-nowrap py-2 px-1.5 font-mono">No. Paspor</th>
              <th className="whitespace-nowrap py-2 px-1.5">Gerbong / Kursi</th>
              {showFare && <th className="whitespace-nowrap py-2 px-1.5 text-right">Tarif (SAR)</th>}
              <th className="whitespace-nowrap py-2 px-1.5 text-center">QR Asli</th>
              <th className="whitespace-nowrap py-2 px-1.5 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tickets.map((t, idx) => {
              const name =
                (t.fields?.passengerName?.value as string) ||
                t.rows?.find((r) => r.key === "passenger")?.display ||
                "—";
              const tNum = t.ticketNumber || (t.fields?.ticketNumber?.value as string) || "—";
              const passport = (t.fields?.passport?.value as string) || "—";
              const coach = (t.fields?.coach?.value as string) || "-";
              const seat = (t.fields?.seat?.value as string) || "-";
              const seatLabel =
                coach === "-" && seat === "-" ? "-" : `G.${coach} / K.${seat}`;
              const fare = t.fields?.total?.value
                ? Number(t.fields.total.value).toFixed(2)
                : "186.30";
              const hasQr = t.qr.assets.length > 0;
              const isVerified = t.status === "VERIFIED";

              return (
                <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2 px-2 text-center font-bold text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="py-2 px-3 font-extrabold text-slate-900 uppercase">
                    {name}
                  </td>
                  <td className="py-2 px-2 font-mono font-bold text-slate-700">
                    {tNum}
                  </td>
                  <td className="py-2 px-2 font-mono text-slate-600">
                    {passport}
                  </td>
                  <td className="py-2 px-2 font-semibold text-slate-600">
                    {seatLabel}
                  </td>
                  {showFare && (
                  <td className="py-2 px-2 text-right font-mono font-bold text-slate-800">
                    {fare}
                  </td>
                  )}
                  <td className="py-2 px-2 text-center">
                    {hasQr ? (
                      <span className="inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold text-sky-700 border border-sky-200">
                        ✓ Ada
                      </span>
                    ) : (
                      <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500">
                        —
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2 text-center">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                        isVerified
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-slate-50 text-[11px] font-black text-slate-900">
              <td colSpan={5} className="py-2.5 px-3 uppercase tracking-wide">
                Total Rombongan ({tickets.length} Orang Jamaah)
              </td>
              {showFare && (
              <td className="py-2.5 px-2 text-right font-mono text-xs text-[#16325c]">
                SAR {totalFare.toFixed(2)}
              </td>
              )}
              <td colSpan={2} className="py-2.5 px-2 text-center text-[10px] text-slate-500">
                {verifiedCount} Tiket Terverifikasi
              </td>
            </tr>
          </tfoot>
        </table>
      </section>

      {/* FOOTER & PENGESAHAN */}
      <footer className="mt-8 border-t border-slate-200 pt-4">
        <p className="text-[9.5px] leading-relaxed text-slate-400">
          * Dokumen manifest rombongan ini diterbitkan oleh {agentTitle || "Tamima Hajj & Umrah Handling Service"} sebagai dokumen clearance boarding resmi keberangkatan kereta cepat Haramain. Data penumpang dicocokkan dengan rekonsiliasi tiket asli HHR dan database manifest perjalanan.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-8 text-center sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
            <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
              {agentTitle ? `Petugas Handling (${agentTitle})` : "Petugas Handling Tamima (Saudi Handling Team)"}
            </span>
            <div className="my-3 h-12 flex items-center justify-center">
              <span className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[10px] font-black text-emerald-800">
                ✓ VERIFIED &amp; CLEARED
              </span>
            </div>
            <strong className="block text-xs font-bold text-slate-800">
              {operator || "Petugas Lapangan Tamima"}
            </strong>
            <span className="block text-[9px] text-slate-500">
              Handling Service Departure Station
            </span>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
            <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
              Pimpinan Rombongan (Tour Leader / Muthawif)
            </span>
            <div className="my-3 h-12 border-b border-dashed border-slate-300"></div>
            <strong className="block text-xs font-bold text-slate-800">
              ( .................................................... )
            </strong>
            <span className="block text-[9px] text-slate-500">
              Tanda Tangan &amp; Nama Terang
            </span>
          </div>
        </div>
      </footer>
    </article>
  );
}
