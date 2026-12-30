"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Printer,
  Download,
  X,
  FileText,
  Building2,
  Calendar,
  CheckCircle2,
  Receipt,
  ArrowDownLeft,
  ArrowUpRight,
  Filter,
  DollarSign,
  Wallet,
  Clock,
  Tag,
  Check,
  ChevronDown,
  Layers,
  Sparkles,
  Info,
} from "lucide-react";
import {
  sanitizeExternalDocumentNumber,
  sanitizeExternalPaymentMethod,
  type DocumentAudience,
} from "@/lib/calc";
import {
  computeStatementData,
  formatStatementDescription,
  resolveDefaultLedgerSignatories,
  sanitizeStatementMilestone,
  type CurrencyBreakdownItem,
  type CashFlowCurrencyBreakdownItem,
  type InternalCurrencyBreakdownItem,
  type LedgerSignatories,
  type SignatoryUserLike,
  type StatementFilterState,
  type StatementLedgerRow,
  type StatementSummary,
  type StatementType,
} from "@/lib/statement-calc";
import {
  type PaperSize,
  type ResolvedPrintOrientation,
} from "@/lib/print-layout";
import {
  FloatingPrintPreviewModal,
  type PreviewExportFormat,
} from "@/components/print-preview-modal";
import {
  LedgerSignatureBlock,
  LedgerSignatoryControls,
} from "@/components/ledger-signatories";
import { buildStatementWhatsAppContext } from "@/lib/whatsapp-draft";
import type { Booking, Party, Payment, Account } from "@/components/booking-helpers";

export { computeStatementData };
export type {
  StatementType,
  StatementFilterState,
  StatementLedgerRow,
  StatementSummary,
  CurrencyBreakdownItem,
  CashFlowCurrencyBreakdownItem,
  InternalCurrencyBreakdownItem,
};

/* ==========================================================================
   HELPER UTILITIES
   ========================================================================== */

const num = (v: number | string | null | undefined) => Number(v || 0);

const money = (v: number | string | null | undefined, currency = "IDR") => {
  const n = Number(v || 0);
  return `${currency} ${n.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
};

const formatDmy = (d?: string | null) => {
  if (!d) return "—";
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
    const part = d.slice(0, 10);
    return new Date(`${part}T12:00:00`).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
  return d;
};

/* ==========================================================================
   STATEMENT PAPER (A4 PRINT STANDARD · REKENING KORAN RESMI)
   ========================================================================== */

export function StatementPaper({
  filters,
  entries,
  summary,
  party,
  companyProfile,
  showRunningBalance = true,
  showTenorInfo = true,
  showHeader = true,
  showSummary = true,
  showSignature = true,
  showStamp = true,
  signatories,
  embeddedInPreview = false,
  paperSize = "A4",
  orientation = "portrait",
  paperRef,
}: {
  filters: StatementFilterState;
  entries: StatementLedgerRow[];
  summary: StatementSummary;
  party?: Party | null;
  companyProfile?: any;
  showRunningBalance?: boolean;
  showTenorInfo?: boolean;
  showHeader?: boolean;
  showSummary?: boolean;
  showSignature?: boolean;
  showStamp?: boolean;
  signatories?: LedgerSignatories;
  embeddedInPreview?: boolean;
  paperSize?: PaperSize;
  orientation?: ResolvedPrintOrientation;
  paperRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const isClient = filters.tab === "Client";
  const isVendor = filters.tab === "Vendor";
  const isInternal = filters.tab === "Internal";
  const statementAudience: DocumentAudience = isInternal ? "INTERNAL" : isVendor ? "VENDOR" : "AGENT";
  const isLandscape = orientation === "landscape";

  const address = [
    companyProfile?.address,
    companyProfile?.city,
    companyProfile?.postalCode,
    companyProfile?.country,
  ]
    .filter(Boolean)
    .join(", ");

  const contact = [
    companyProfile?.phone && `Telp: ${companyProfile.phone}`,
    companyProfile?.email && `Email: ${companyProfile.email}`,
    companyProfile?.taxNumber && `NPWP: ${companyProfile.taxNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const todayStr = new Date().toISOString().slice(0, 10);
  const docRefNumber = `SOA-${filters.tab.toUpperCase().slice(0, 3)}-${todayStr.replace(/-/g, "")}`;
  const currencyBreakdowns = summary.totalsByCurrency || [];
  const cashFlowBreakdowns = summary.cashFlowByCurrency || [];
  const internalBreakdowns = summary.internalTotalsByCurrency || [];
  const showMultiCurrencyPanel =
    currencyBreakdowns.length > 1 || cashFlowBreakdowns.length > 1;

  return (
    <div
      ref={paperRef}
      className={
        embeddedInPreview
          ? "bg-white text-slate-800"
          : `print-paper-target print-paper-a4 ${
              isLandscape ? "print-paper-a4-landscape" : ""
            } bg-white text-slate-800 shadow-xl border border-slate-200`
      }
      style={{
        width: "100%",
        maxWidth: embeddedInPreview ? "none" : isLandscape ? "297mm" : "210mm",
        minHeight: "auto",
        margin: "0 auto",
        padding: embeddedInPreview ? 0 : "8mm 10mm",
        boxSizing: "border-box",
        fontFamily: "'Segoe UI', -apple-system, BlinkMacSystemFont, Arial, sans-serif",
        fontSize: isLandscape ? "10.5px" : paperSize === "LEGAL" ? "10.2px" : "10px",
        lineHeight: 1.38,
        color: "#1e293b",
        backgroundColor: "#ffffff",
      }}
      data-paper-size={paperSize}
      data-orientation={orientation}
    >
      {/* 1. KOP SURAT RESMI (COMPANY LETTERHEAD) */}
      {showHeader && (
      <div className="print-avoid-break flex flex-wrap items-start justify-between gap-3 border-b-2 border-[#002B8F] pb-2 mb-2.5">
        <div className="flex items-center gap-3.5 min-w-0">
          {companyProfile?.logoData ? (
            <img
              src={companyProfile.logoData}
              alt={companyProfile.companyName || "Logo"}
              style={{
                maxHeight: "52px",
                maxWidth: "150px",
                objectFit: "contain",
              }}
            />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#002B8F] text-white font-black text-xl shrink-0">
              T<span className="text-[#FF5A00]">.</span>
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-base font-black tracking-tight text-[#002B8F] m-0 break-words">
              {companyProfile?.companyName || "TAMIMA TOURS & TRAVEL"}
            </h1>
            {companyProfile?.legalName && companyProfile.legalName !== companyProfile?.companyName && (
              <div className="text-[11px] font-semibold text-slate-600 break-words">
                {companyProfile.legalName}
              </div>
            )}
            <p className="text-[10px] text-slate-500 m-0 mt-0.5 max-w-md break-words">
              {address || "Gedung Pusat Operasional Umrah & Haji Khusus"} {contact ? ` · ${contact}` : ""}
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right shrink-0">
          <span
            className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
              isInternal
                ? "bg-orange-50 text-orange-800 border border-orange-200"
                : isClient
                ? "bg-[#EFF3F8] text-[#002B8F] border border-slate-300"
                : "bg-emerald-50 text-emerald-800 border border-emerald-200"
            }`}
          >
            {isInternal ? "INTERNAL AUDIT STATEMENT" : isClient ? "CLIENT / AGENT STATEMENT" : "VENDOR DISBURSEMENT STATEMENT"}
          </span>
          <div className="font-mono text-[11px] font-extrabold text-[#002B8F] mt-1">
            {docRefNumber}
          </div>
          <div className="text-[9.5px] text-slate-500">
            Tanggal Cetak: {formatDmy(todayStr)}
          </div>
        </div>
      </div>
      )}

      {/* 2. STATEMENT TITLE & RECIPIENT INFORMATION */}
      <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-2.5 rounded-lg border border-slate-200 mb-2.5 text-xs">
        <div>
          <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400 mb-0.5">
            {isClient ? "DITUJUKAN KEPADA (BILLED TO):" : isVendor ? "VENDOR / SUPPLIER (PAYEE):" : "AUDIT INTERNAL PERUSAHAAN:"}
          </span>
          <strong className="text-sm font-black text-slate-900 block">
            {party ? party.name : isInternal ? "Seluruh Operasional Pemesanan (Internal)" : `Seluruh Akun ${filters.tab}`}
          </strong>
          {party ? (
            <div className="text-[10.5px] text-slate-600 space-y-0.5 mt-1">
              {party.picName && <div><strong>PIC:</strong> {party.picName} {party.picRole ? `(${party.picRole})` : ""}</div>}
              {party.phone && <div><strong>Telepon:</strong> {party.phone}</div>}
              {party.email && <div><strong>Email:</strong> {party.email}</div>}
              {party.billingAddress || party.address ? (
                <div><strong>Alamat:</strong> {party.billingAddress || party.address}</div>
              ) : null}
              <div><strong>Syarat Pembayaran:</strong> Net {party.paymentTerms || 30} Hari</div>
            </div>
          ) : (
            <div className="text-[10.5px] text-slate-500 mt-1">
              Menampilkan mutasi konsolidasi multi-akun yang disaring sesuai kriteria filter.
            </div>
          )}
        </div>

        <div className="text-left sm:text-right flex flex-col justify-between">
          <div>
            <span className="block text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400 mb-0.5">
              PERIODE &amp; KRITERIA STATEMENT:
            </span>
            <div className="font-semibold text-slate-800 text-[11px]">
              {filters.datePreset === "ALL"
                ? "Semua Riwayat Transaksi"
                : `${formatDmy(filters.dateFrom)} s/d ${formatDmy(filters.dateTo)}`}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Layanan: <strong>{filters.serviceKey === "ALL" ? "Semua Produk / Layanan" : filters.serviceKey}</strong>
            </div>
            {filters.bookingId !== "all" && (
              <div className="text-[10px] text-blue-700 font-mono font-bold">
                Booking ID: #{filters.bookingId}
              </div>
            )}
          </div>

          <div className="mt-2 text-left sm:text-right">
            <span className="text-[10px] text-slate-500 block">Status Pelunasan:</span>
            <span
              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                summary.netBalance <= 0
                  ? "bg-emerald-100 text-emerald-800"
                  : summary.totalCredit > 0
                  ? "bg-amber-100 text-amber-800"
                  : "bg-rose-100 text-rose-800"
              }`}
            >
              {summary.netBalance <= 0
                ? "✓ LUNAS 100%"
                : summary.totalCredit > 0
                ? "⚡ TERBAYAR SEBAGIAN"
                : "⏳ BELUM DIBAYAR"}
            </span>
          </div>
        </div>
      </div>

      {/* 3. FINANCIAL SUMMARY STATS CARDS */}
      {showSummary && (
        <>
      {summary.hasMixedCurrencies && (
        <div className="print-avoid-break mb-2 px-2.5 py-1.5 rounded-md border border-amber-200 bg-amber-50 text-[10px] text-amber-900 flex items-center justify-between gap-2">
          <span>
            <strong>Multi-Kurs Terdeteksi ({summary.currenciesPresent?.join(", ")}):</strong> Setiap mata uang asal ditampilkan terpisah per valuta agar akurat, disertai konsolidasi <strong>IDR</strong> sesuai kurs transaksi berlaku.
          </span>
        </div>
      )}
      <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-3 gap-2 mb-2.5">
        <div className="p-2 rounded-lg border border-slate-200 bg-white">
          <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block">
            {isClient ? "Total Tagihan Jual (Selling)" : isVendor ? "Total Tagihan Layanan" : "Total Penjualan (Revenue)"}
          </span>
          <div className="font-mono text-sm font-black text-slate-900 mt-0.5 tabular-nums">
            {money(summary.totalDebit, summary.primaryCurrency)}
          </div>
          {currencyBreakdowns.length > 0 && (
            <div className="font-mono text-[9px] text-slate-600 mt-0.5 leading-snug tabular-nums">
              {currencyBreakdowns.map((c) => money(c.totalDebit, c.currency)).join(" · ")}
            </div>
          )}
          <small className="text-[9px] text-slate-500 block mt-0.5">
            {summary.bookingCount} Dokumen / Reservasi
          </small>
        </div>

        <div className="p-2 rounded-lg border border-emerald-200 bg-emerald-50/60">
          <span className="text-[9px] font-extrabold uppercase tracking-wider text-emerald-800 block">
            {isClient ? "Total Pembayaran Masuk (In)" : isVendor ? "Total Pembayaran Vendor (Out)" : "Total Kas Masuk (In)"}
          </span>
          <div className="font-mono text-sm font-black text-emerald-700 mt-0.5 tabular-nums">
            {money(summary.totalCredit, summary.primaryCurrency)}
          </div>
          {cashFlowBreakdowns.length > 0 && (
            <div className="font-mono text-[9px] text-emerald-800 mt-0.5 leading-snug tabular-nums">
              Kas Aktual: {cashFlowBreakdowns.map((cf) => money(isVendor ? cf.cashOut : cf.cashIn || cf.cashOut, cf.currency)).join(" · ")}
            </div>
          )}
          <small className="text-[9px] text-emerald-700 block mt-0.5">
            {summary.paymentCount} Transaksi Pembayaran Riil
          </small>
        </div>

        <div
          className={`p-2 rounded-lg border ${
            summary.netBalance <= 0
              ? "border-emerald-200 bg-emerald-50/60"
              : "border-blue-200 bg-blue-50/60"
          }`}
        >
          <span
            className={`text-[9px] font-extrabold uppercase tracking-wider block ${
              summary.netBalance <= 0 ? "text-emerald-800" : "text-blue-800"
            }`}
          >
            {isClient ? "Sisa Piutang Berjalan (Outstanding)" : isVendor ? "Sisa Hutang ke Vendor" : "Net Saldo Berjalan"}
          </span>
          <div
            className={`font-mono text-sm font-black mt-0.5 tabular-nums ${
              summary.netBalance <= 0 ? "text-emerald-700" : "text-blue-900"
            }`}
          >
            {money(Math.max(0, summary.netBalance), summary.primaryCurrency)}
          </div>
          {currencyBreakdowns.length > 1 && (
            <div className="font-mono text-[9px] text-slate-700 mt-0.5 leading-snug tabular-nums">
              {currencyBreakdowns.map((c) => money(Math.max(0, c.netBalance), c.currency)).join(" · ")}
            </div>
          )}
          <small className="text-[9px] text-slate-500 block mt-0.5">
            {summary.netBalanceIdr > 0 ? `Setara: ${money(summary.netBalanceIdr, "IDR")}` : "Saldo Kliring Lunas"}
          </small>
        </div>
      </div>

      {/* Multi-Currency Breakdown Strip when multiple origin or payment currencies are present */}
      {showMultiCurrencyPanel && (
        <div className="print-avoid-break mb-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2">
          <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
            Rekapitulasi Multi-Kurs Per Mata Uang Asal &amp; Arus Kas Aktual
          </div>
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[520px] print:min-w-0 text-[9.5px] border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[8.5px]">
                  <th className="py-1 px-1.5 text-left">Mata Uang</th>
                  <th className="py-1 px-1.5 text-right">Tagihan (Asal)</th>
                  <th className="py-1 px-1.5 text-right">Terbayar (Ekuivalen)</th>
                  <th className="py-1 px-1.5 text-right">Balance (Asal)</th>
                  <th className="py-1 px-1.5 text-right">Kas Aktual (Valuta Bayar)</th>
                  <th className="py-1 px-1.5 text-right">Balance (IDR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {Array.from(
                  new Set([
                    ...currencyBreakdowns.map((c) => c.currency),
                    ...cashFlowBreakdowns.map((cf) => cf.currency),
                  ])
                ).map((cur) => {
                  const orig = currencyBreakdowns.find((c) => c.currency === cur);
                  const cf = cashFlowBreakdowns.find((x) => x.currency === cur);
                  return (
                    <tr key={cur}>
                      <td className="py-1 px-1.5 font-sans font-bold text-slate-800">{cur}</td>
                      <td className="py-1 px-1.5 text-right text-slate-800">
                        {orig ? money(orig.totalDebit, cur) : "—"}
                      </td>
                      <td className="py-1 px-1.5 text-right text-emerald-700 font-semibold">
                        {orig ? money(orig.totalCredit, cur) : "—"}
                      </td>
                      <td className="py-1 px-1.5 text-right font-bold text-blue-900">
                        {orig ? money(Math.max(0, orig.netBalance), cur) : "—"}
                      </td>
                      <td className="py-1 px-1.5 text-right text-slate-700">
                        {cf
                          ? `In ${money(cf.cashIn, cur)} · Out ${money(cf.cashOut, cur)}`
                          : "—"}
                      </td>
                      <td className="py-1 px-1.5 text-right text-slate-600">
                        {orig ? money(Math.max(0, orig.netBalanceIdr), "IDR") : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* Internal Management Highlight (if Internal statement) */}
      {isInternal && summary.internalGrossProfit !== undefined && (
        <div className="print-avoid-break p-2 rounded-lg border border-indigo-200 bg-indigo-50/70 mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <strong className="text-indigo-950 font-bold block">
              Ringkasan Rekonsiliasi Internal Manajemen:
            </strong>
            <span className="text-indigo-800 text-[10.5px]">
              Revenue {money(summary.internalTotalSell, summary.primaryCurrency)} − HPP {money(summary.internalTotalHpp, summary.primaryCurrency)}
            </span>
            {internalBreakdowns.length > 1 && (
              <div className="text-[9.5px] font-mono text-indigo-900 mt-0.5">
                {internalBreakdowns
                  .map(
                    (ib) =>
                      `${ib.currency}: Jual ${ib.sell.toLocaleString("en-US", { maximumFractionDigits: 2 })} | HPP ${ib.hpp.toLocaleString("en-US", { maximumFractionDigits: 2 })} | Piutang ${ib.receivable.toLocaleString("en-US", { maximumFractionDigits: 2 })} | Hutang ${ib.payable.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
                  )
                  .join(" · ")}
              </div>
            )}
          </div>
          <div className="text-left sm:text-right font-mono">
            <span className="text-[10px] text-indigo-700 block uppercase font-bold">Proyeksi Gross Profit</span>
            <strong className="text-indigo-900 text-sm font-black tabular-nums">
              {money(summary.internalGrossProfit, summary.primaryCurrency)} (
              {summary.internalTotalSell && summary.internalTotalSell > 0
                ? `${((summary.internalGrossProfit / summary.internalTotalSell) * 100).toFixed(1)}%`
                : "0%"}
              )
            </strong>
          </div>
        </div>
      )}

      {/* Admin Fee Allocation Summary (Strictly Internal Only) */}
      {isInternal && showSummary && (summary.totalAdminFeeIdr || 0) > 0 && (
        <div className="print-avoid-break mb-2.5 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50/70 flex flex-wrap items-center justify-between gap-2 text-[10px] text-amber-900">
          <span>
            <strong>Alokasi Biaya Admin Terintegrasi ({summary.adminFeeCount || 0} transaksi):</strong> Dicatat otomatis ke beban admin perusahaan tanpa menambah nominal tagihan Vendor maupun Agent.
          </span>
          <strong className="font-mono tabular-nums font-black text-amber-950 shrink-0">
            Total Adm: {money(summary.totalAdminFeeIdr || 0, "IDR")}
          </strong>
        </div>
      )}

      {/* 4. CHRONOLOGICAL LEDGER TABLE */}
      <div className="mb-2.5 overflow-x-auto print:overflow-visible rounded-lg border border-slate-200">
        <table className="w-full min-w-[780px] print:min-w-0 text-left text-[10px] border-collapse">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100 text-[9px] font-black uppercase tracking-wider text-slate-700">
              <th className="py-1.5 px-2">Tanggal</th>
              <th className="py-1.5 px-2">{isVendor ? "Transfer / Ref Bukti" : "No. Bukti / Ref"}</th>
              <th className="py-1.5 px-2">Layanan &amp; Deskripsi Transaksi</th>
              <th className="py-1.5 px-2">{isInternal ? "Sumber → Tujuan / Audit" : "Metode"}</th>
              <th className="py-1.5 px-2 text-right">
                {isClient ? "Tagihan (Debit)" : isVendor ? "Tagihan Layanan" : "Debit"}
              </th>
              <th className="py-1.5 px-2 text-right">
                {isClient ? "Pembayaran (Kredit)" : isVendor ? "Gross Settlement" : "Kredit"}
              </th>
              {isVendor && <th className="py-1.5 px-2 text-right">Potongan Admin (Fee)</th>}
              {isVendor && <th className="py-1.5 px-2 text-right">Net Receipt</th>}
              {isInternal && <th className="py-1.5 px-2 text-right">Biaya Admin (All)</th>}
              {showRunningBalance && (
                <th className="py-1.5 px-2 text-right">Saldo Berjalan</th>
              )}
              <th className="py-1.5 px-1.5 text-center">Mata Uang / Kurs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.length > 0 ? (
              entries.map((row) => {
                const isBooking = row.type === "BOOKING";
                const rowAdminBase = Number(row.adminFeeBaseIdr || 0);
                const rowAdminOrig = Number(row.adminFee || 0);
                const vendorDeductedFee =
                  !isBooking && row.feeBearer === "VENDOR" ? rowAdminOrig : 0;
                const displayDocNumber = isInternal
                  ? row.documentNumber
                  : sanitizeExternalDocumentNumber(row.documentNumber, row.bookingRef, row.type, statementAudience);
                const vendorTransferRef =
                  row.transferRef || row.evidenceRef || displayDocNumber;
                const displayDescription = isInternal
                  ? row.description
                  : formatStatementDescription(row, statementAudience);
                const safeMilestoneName = isInternal
                  ? row.milestoneName
                  : sanitizeStatementMilestone(row.milestoneName, statementAudience);
                const displayMethod = sanitizeExternalPaymentMethod(row.method, statementAudience);
                const grossSettlementVal =
                  !isBooking && row.grossAmount !== undefined
                    ? Number(row.grossAmount)
                    : Math.abs(Number(row.creditAmount || 0));
                const netReceiptVal =
                  !isBooking && row.netAmount !== undefined
                    ? Number(row.netAmount)
                    : Math.max(0, grossSettlementVal - vendorDeductedFee);
                const paymentCcy = row.originalPaymentCurrency || row.currency;
                return (
                  <tr
                    key={row.id}
                    className={`hover:bg-slate-50/80 ${
                      isBooking ? "bg-white" : "bg-emerald-50/20"
                    }`}
                  >
                    {/* 1. Date */}
                    <td className="py-2 px-2 font-mono text-[10px] text-slate-600">
                      {formatDmy(row.date)}
                    </td>

                    {/* 2. Ref / Doc / Transfer Number */}
                    <td className="py-2 px-2 break-words">
                      <strong className="font-mono text-slate-900 block text-[10px]">
                        {isVendor && !isBooking ? vendorTransferRef : displayDocNumber}
                      </strong>
                      <span className="font-mono text-[9px] text-slate-400 block">
                        Ref: {row.bookingRef}
                      </span>
                      {row.hcnResvNumber && (
                        <span className="block font-mono text-[8.5px] font-bold text-[#002B8F]">
                          HCN/RESV: {row.hcnResvNumber}
                        </span>
                      )}
                      {isInternal && row.journalNumber && (
                        <span className="block font-mono text-[8.5px] font-bold text-indigo-700">
                          JRN: {row.journalNumber}
                        </span>
                      )}
                    </td>

                    {/* 3. Description & Tenor */}
                    <td className="py-2 px-2 break-words">
                      <div className="font-semibold text-slate-900">
                        <span
                          className={`inline-block mr-1.5 px-1.5 py-0.2 rounded text-[8.5px] font-extrabold ${
                            isBooking
                              ? "bg-slate-100 text-slate-700 border border-slate-200"
                              : "bg-emerald-100 text-emerald-800 border border-emerald-200"
                          }`}
                        >
                          {isBooking ? row.service : "PAYMENT"}
                        </span>
                        {displayDescription}
                      </div>

                      {showTenorInfo && isBooking && row.tenorCount && row.tenorCount > 1 ? (
                        <div className="text-[9px] text-blue-700 mt-0.5">
                          Skema Tenor: {row.tenorCount} Termin · Kurs Acuan: Rp {row.manualExchangeRate?.toLocaleString("id-ID")}
                        </div>
                      ) : null}

                      {showTenorInfo && !isBooking && row.termin ? (
                        <div className="text-[9px] text-emerald-700 mt-0.5">
                          Termin {row.termin} {safeMilestoneName ? `(${safeMilestoneName})` : ""}
                          {isInternal && row.accountName ? ` · Rek: ${row.accountName}` : ""}
                        </div>
                      ) : null}
                      {!isBooking && row.originalPaymentCurrency && row.originalPaymentCurrency !== row.currency ? (
                        <div className="text-[9px] text-blue-700 mt-0.5 font-mono">
                          Bayar: {money(row.originalPaymentAmount || 0, row.originalPaymentCurrency)} · Aktual Kurs Rp {Number(row.actualRate || 1).toLocaleString("id-ID")} → Kurs Asal Rp {Number(row.originRate || 1).toLocaleString("id-ID")}
                          {row.percentageOfBill ? ` · ${row.percentageOfBill.toFixed(1)}% tagihan` : ""}
                        </div>
                      ) : !isBooking && row.originalPaymentCurrency && row.originalPaymentCurrency !== "IDR" ? (
                        <div className="text-[9px] text-slate-600 mt-0.5 font-mono">
                          Bayar: {money(row.originalPaymentAmount || 0, row.originalPaymentCurrency)} @ Rp {Number(row.actualRate || 1).toLocaleString("id-ID")} (Setara {money(row.baseAmountIdr || 0, "IDR")})
                          {row.percentageOfBill ? ` · ${row.percentageOfBill.toFixed(1)}%` : ""}
                        </div>
                      ) : !isBooking && row.percentageOfBill ? (
                        <div className="text-[9px] text-slate-500 mt-0.5 font-mono">
                          Kontribusi: {row.percentageOfBill.toFixed(1)}% tagihan
                        </div>
                      ) : null}
                      {row.bookingId !== null && row.originTotalBill !== undefined && (
                        <div className="text-[8.5px] text-slate-500 mt-0.5 font-mono tabular-nums">
                          Tagihan Asal: {money(row.originTotalBill, row.currency)} · Sisa Balance: {money(row.originRemainingAfter ?? Math.max(0, row.runningBalance), row.currency)}
                        </div>
                      )}
                    </td>

                    {/* 4. Sumber Dana & Akun Tujuan (Internal) OR Safe Method (External) */}
                    <td className="py-2 px-2 break-words text-[9.5px] text-slate-700">
                      {!isBooking ? (
                        isInternal ? (
                          <>
                            <div><span className="text-slate-400">Dari:</span> <strong>{row.sourceAccountName || "—"}</strong></div>
                            <div><span className="text-slate-400">Ke:</span> <strong>{row.destinationAccountName || row.accountName || "—"}</strong></div>
                            {row.method && <div className="text-[8.5px] text-slate-400">{row.method}</div>}
                            {row.evidenceRef && (
                              <div className="text-[8.5px] font-mono text-slate-600">
                                Bukti: {row.evidenceRef}
                              </div>
                            )}
                            {row.coaClassification && (
                              <div className="text-[8.5px] text-indigo-700 font-semibold">
                                {row.coaClassification}
                              </div>
                            )}
                          </>
                        ) : (
                          <strong className="text-slate-700">{displayMethod}</strong>
                        )
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* 5. Debit (Charge) */}
                    <td className="py-2 px-2 text-right font-mono font-bold text-slate-900 tabular-nums">
                      {row.debitAmount > 0 ? money(row.debitAmount, row.currency) : "—"}
                    </td>

                    {/* 6. Credit / Gross Settlement */}
                    <td className="py-2 px-2 text-right font-mono font-black text-emerald-700 tabular-nums">
                      {isVendor
                        ? !isBooking
                          ? money(grossSettlementVal, paymentCcy)
                          : "—"
                        : row.creditAmount !== 0
                        ? `${row.creditAmount < 0 ? "+" : "−"}${money(Math.abs(row.creditAmount), row.currency)}`
                        : "—"}
                    </td>

                    {/* 6b. Vendor Admin Deduction (Strictly feeBearer === 'VENDOR') */}
                    {isVendor && (
                      <td className="py-2 px-2 text-right font-mono text-[9.5px] tabular-nums text-amber-800">
                        {!isBooking
                          ? vendorDeductedFee > 0
                            ? `−${money(vendorDeductedFee, row.adminFeeCurrency || paymentCcy)}`
                            : money(0, paymentCcy)
                          : "—"}
                      </td>
                    )}

                    {/* 6c. Vendor Net Receipt */}
                    {isVendor && (
                      <td className="py-2 px-2 text-right font-mono font-black text-slate-900 tabular-nums">
                        {!isBooking ? money(netReceiptVal, paymentCcy) : "—"}
                      </td>
                    )}

                    {/* 7. Biaya Admin (Strictly Internal Only - All Bearers + COA + Bearer Label) */}
                    {isInternal && (
                      <td className="py-2 px-2 text-right font-mono text-[9.5px] tabular-nums text-amber-800">
                        {!isBooking && rowAdminBase > 0 ? (
                          <>
                            <strong className="block">{money(rowAdminBase, "IDR")}</strong>
                            {row.feeBearer && (
                              <span className="text-[8px] font-sans font-bold text-slate-600 block">
                                Beban: {row.feeBearer}
                              </span>
                            )}
                            {row.adminFeeCurrency && row.adminFeeCurrency !== "IDR" && (
                              <span className="text-[8.5px] text-slate-500 block">
                                ({money(rowAdminOrig, row.adminFeeCurrency)})
                              </span>
                            )}
                            {row.adminFeeAllocationAccountName && (
                              <span className="text-[8px] text-slate-500 block font-sans">
                                → {row.adminFeeAllocationAccountName}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    )}

                    {/* 8. Running Balance */}
                    {showRunningBalance && (
                      <td className="py-2 px-2 text-right font-mono font-black text-blue-900 tabular-nums">
                        {money(Math.max(0, row.runningBalance), row.currency)}
                      </td>
                    )}

                    {/* 9. Currency & FX Rate */}
                    <td className="py-2 px-1.5 text-center font-mono text-[9.5px] text-slate-600 tabular-nums">
                      <span className="font-bold text-slate-800 block">{row.currency}</span>
                      {!isBooking && row.actualRate && (paymentCcy !== "IDR" || row.currency !== "IDR") && (
                        <span className="text-[8px] text-slate-500 block">
                          @{Number(row.actualRate).toLocaleString("id-ID")}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={(isInternal ? 8 : isVendor ? 9 : 7) + (showRunningBalance ? 1 : 0)} className="py-8 text-center text-slate-400">
                  Tidak ada data transaksi yang cocok dengan filter yang dipilih.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold text-[10.5px]">
            {currencyBreakdowns.length > 1 &&
              currencyBreakdowns.map((cb) => (
                <tr key={`sub-${cb.currency}`} className="border-b border-slate-200 bg-white/80 text-[9.5px]">
                  <td colSpan={4} className="py-1.5 px-2.5 text-right uppercase tracking-wider text-slate-500 font-bold">
                    Subtotal Mata Uang {cb.currency}:
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-800 tabular-nums">
                    {money(cb.totalDebit, cb.currency)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-700 tabular-nums">
                    {money(cb.totalCredit, cb.currency)}
                  </td>
                  {isVendor && <td className="py-1.5 px-2 text-right font-mono text-slate-400 tabular-nums">—</td>}
                  {isVendor && <td className="py-1.5 px-2 text-right font-mono text-slate-400 tabular-nums">—</td>}
                  {isInternal && <td className="py-1.5 px-2 text-right font-mono text-slate-400 tabular-nums">—</td>}
                  {showRunningBalance && (
                    <td className="py-1.5 px-2 text-right font-mono font-bold text-blue-900 tabular-nums">
                      {money(Math.max(0, cb.netBalance), cb.currency)}
                    </td>
                  )}
                  <td className="py-1.5 px-1.5 text-center font-mono text-[9px] text-slate-600">
                    {cb.currency}
                  </td>
                </tr>
              ))}
            <tr>
              <td colSpan={4} className="py-2.5 px-2.5 text-right uppercase tracking-wider text-slate-600 font-extrabold">
                {summary.hasMixedCurrencies ? "Total Konsolidasi (IDR):" : "Total Akumulasi:"}
              </td>
              <td className="py-2.5 px-2 text-right font-mono font-black text-slate-900 tabular-nums">
                {money(summary.totalDebit, summary.primaryCurrency)}
              </td>
              <td className="py-2.5 px-2 text-right font-mono font-black text-emerald-700 tabular-nums">
                {money(summary.totalCredit, summary.primaryCurrency)}
              </td>
              {isVendor && (
                <td className="py-2.5 px-2 text-right font-mono font-bold text-amber-800 tabular-nums">
                  {money(
                    entries.reduce(
                      (s, r) => s + (r.type === "PAYMENT" && r.feeBearer === "VENDOR" ? Number(r.adminFee || 0) : 0),
                      0
                    ),
                    summary.primaryCurrency
                  )}
                </td>
              )}
              {isVendor && (
                <td className="py-2.5 px-2 text-right font-mono font-black text-slate-900 tabular-nums">
                  {money(
                    entries.reduce(
                      (s, r) =>
                        s +
                        (r.type === "PAYMENT"
                          ? Number(
                              r.netAmount ??
                                Math.max(
                                  0,
                                  Number(r.grossAmount ?? Math.abs(r.creditAmount || 0)) -
                                    (r.feeBearer === "VENDOR" ? Number(r.adminFee || 0) : 0)
                                )
                            )
                          : 0),
                      0
                    ),
                    summary.primaryCurrency
                  )}
                </td>
              )}
              {isInternal && (
                <td className="py-2.5 px-2 text-right font-mono font-black text-amber-800 tabular-nums">
                  {(summary.totalAdminFeeIdr || 0) > 0 ? money(summary.totalAdminFeeIdr || 0, "IDR") : "—"}
                </td>
              )}
              {showRunningBalance && (
                <td className="py-2.5 px-2 text-right font-mono font-black text-blue-900 tabular-nums">
                  {money(Math.max(0, summary.netBalance), summary.primaryCurrency)}
                </td>
              )}
              <td className="py-2.5 px-1.5 text-center text-[9px] text-slate-500">
                {summary.hasMixedCurrencies ? `${summary.primaryCurrency} (Konsolidasi)` : summary.primaryCurrency}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* 5. PAYMENT INSTRUCTIONS & BANK DETAILS */}
      <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200 pt-2.5 mb-2.5 text-[10px] text-slate-600">
        <div>
          {isVendor ? (
            <>
              <strong className="block text-slate-900 text-[10.5px] mb-1">
                Informasi Disbursement / Pembayaran ke Vendor:
              </strong>
              <div className="p-2 bg-slate-50 rounded border border-slate-200 space-y-0.5">
                {party?.bankName ? (
                  <>
                    <div>Bank Penerima: <strong>{party.bankName}</strong></div>
                    {party.bankAccountNumber && (
                      <div>Nomor Rekening: <strong className="font-mono">{party.bankAccountNumber}</strong></div>
                    )}
                    {party.bankAccountName && (
                      <div>Atas Nama: <strong>{party.bankAccountName}</strong></div>
                    )}
                  </>
                ) : (
                  <div>Pembayaran diselesaikan ke rekening resmi Vendor/Partner sesuai jadwal konfirmasi reservasi.</div>
                )}
              </div>
              <p className="mt-1 text-[9px] text-slate-400">
                * Cantumkan nomor booking reference pada korespondensi rekonsiliasi disbursement.
              </p>
            </>
          ) : (
            <>
              <strong className="block text-slate-900 text-[10.5px] mb-1">
                Instruksi &amp; Rekening Pembayaran Resmi:
              </strong>
              {companyProfile?.bankName ? (
                <div className="p-2 bg-slate-50 rounded border border-slate-200 space-y-0.5">
                  <div>Bank: <strong>{companyProfile.bankName}</strong></div>
                  <div>Nomor Rekening: <strong className="font-mono">{companyProfile.bankAccountNumber}</strong></div>
                  <div>Atas Nama: <strong>{companyProfile.bankAccountName || companyProfile.companyName}</strong></div>
                </div>
              ) : (
                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                  Silakan hubungi bagian keuangan untuk konfirmasi nomor rekening transfer resmi.
                </div>
              )}
              <p className="mt-1 text-[9px] text-slate-400">
                * Harap cantumkan nomor booking reference pada berita transfer untuk memudahkan rekonsiliasi kas.
              </p>
            </>
          )}
        </div>

        <div className="text-left sm:text-right">
          <strong className="block text-slate-900 text-[10.5px] mb-1">
            Klausul Konfirmasi &amp; Rekonsiliasi:
          </strong>
          <p className="text-[9.5px] text-slate-500">
            Statement ini merupakan dokumen rekonsiliasi keuangan sah yang diterbitkan oleh sistem manajemen keuangan Tamima. Apabila terdapat selisih pencatatan, mohon konfirmasi dalam waktu 3 hari kerja sejak statement diterbitkan.
          </p>
        </div>
      </div>

      {/* 6. 3-COLUMN SIGNATURE, APPROVAL & STAMP BLOCK */}
      {showSignature && (() => {
        const resolvedSignatories: LedgerSignatories = signatories
          ? signatories
          : {
              ...resolveDefaultLedgerSignatories({
                tab: filters.tab,
                party,
                companyProfile,
              }),
              showSignature,
              showStamp,
            };
        return (
          <LedgerSignatureBlock
            signatories={resolvedSignatories}
            companyProfile={companyProfile}
            documentLabel={
              isVendor
                ? "Vendor Settlement Statement"
                : isClient
                  ? "Client / Agent Statement"
                  : "Internal General Financial Ledger"
            }
            generatedDateText={new Date().toISOString().slice(0, 10)}
            compact
          />
        );
      })()}
    </div>
  );
}

/* ==========================================================================
   STATEMENT PREVIEW MODAL (FLOATING WINDOW WITH PREVIEW & PRINT SETTINGS)
   ========================================================================== */

export interface StatementXlsOptions {
  showHeader?: boolean;
  showSummary?: boolean;
  showRunningBalance?: boolean;
  showTenorInfo?: boolean;
  showSignature?: boolean;
  signatories?: LedgerSignatories;
}

export function StatementPreviewModal({
  filters,
  entries,
  summary,
  party,
  companyProfile,
  currentUser,
  initialFormat = "pdf",
  onExportXls,
  onClose,
}: {
  filters: StatementFilterState;
  entries: StatementLedgerRow[];
  summary: StatementSummary;
  party?: Party | null;
  companyProfile?: any;
  currentUser?: SignatoryUserLike | null;
  initialFormat?: PreviewExportFormat;
  onExportXls?: (filename: string, opts?: StatementXlsOptions) => void;
  onClose: () => void;
}) {
  const [showHeader, setShowHeader] = useState(true);
  const [showSummary, setShowSummary] = useState(true);
  const [showRunningBalance, setShowRunningBalance] = useState(
    filters.showRunningBalance !== false
  );
  const [showTenorInfo, setShowTenorInfo] = useState(
    filters.showTenorInfo !== false
  );
  const [showSignatureBlock, setShowSignatureBlock] = useState(true);

  const [signatories, setSignatories] = useState<LedgerSignatories>(() =>
    resolveDefaultLedgerSignatories({
      tab: filters.tab,
      party,
      companyProfile,
      currentUser,
    })
  );

  // Auto-sync signatory defaults whenever report tab, active party, or user changes
  const syncKey = `${filters.tab}|${party?.id ?? "all"}|${party?.picName ?? ""}|${party?.name ?? ""}|${currentUser?.displayName ?? ""}|${currentUser?.email ?? ""}|${currentUser?.role ?? ""}|${companyProfile?.signerName ?? ""}|${companyProfile?.signerRole ?? ""}`;
  useEffect(() => {
    const defaults = resolveDefaultLedgerSignatories({
      tab: filters.tab,
      party,
      companyProfile,
      currentUser,
    });
    setSignatories((prev) => ({
      ...defaults,
      showSignature: prev.showSignature,
      showStamp: prev.showStamp,
    }));
  }, [syncKey]);

  const handleResetSignatories = () => {
    setSignatories(
      resolveDefaultLedgerSignatories({
        tab: filters.tab,
        party,
        companyProfile,
        currentUser,
      })
    );
  };

  const partySlug = party ? party.name.replace(/\s+/g, "-") : "Konsolidasi";
  const defaultFilename = `Statement-${filters.tab}-${partySlug}-${new Date().toISOString().slice(0, 10)}`;

  const handleDefaultXlsxExport = async (name: string) => {
    try {
      const res = await apiFetch("/api/exports/statement.xlsx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filters,
          entries,
          summary,
          partyName: party?.name || undefined,
          companyName: companyProfile?.companyName || undefined,
          signatories: showSignatureBlock ? signatories : undefined,
          includeSignatureBlock: showSignatureBlock,
          companyProfile: showSignatureBlock
            ? {
                signatureData: signatories.showSignature ? companyProfile?.signatureData : undefined,
                stampData: signatories.showStamp ? companyProfile?.stampData : undefined,
              }
            : undefined,
        }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${name.replace(/[^\w.-]+/g, "-")}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      // swallow browser download error cleanly
    }
  };

  return (
    <FloatingPrintPreviewModal
      title={party ? party.name : `Seluruh Rekening ${filters.tab}`}
      subtitle={`${entries.length} baris transaksi · ${summary.bookingCount} booking`}
      badgeText={`${filters.tab} Statement of Account`}
      defaultFilename={defaultFilename}
      initialFormat={initialFormat}
      initialOrientation="auto"
      onExportXls={(name) => {
        if (onExportXls) {
          onExportXls(name, {
            showHeader,
            showSummary,
            showRunningBalance,
            showTenorInfo,
            showSignature: showSignatureBlock,
            signatories: showSignatureBlock ? signatories : undefined,
          });
        } else {
          void handleDefaultXlsxExport(name);
        }
      }}
      onClose={onClose}
      whatsappDraft={() =>
        buildStatementWhatsAppContext({
          filters,
          summary,
          party,
          companyName: companyProfile?.companyName || companyProfile?.legalName || "TAMIMA",
          entriesCount: entries.length,
        })
      }
      renderKey={`${entries.length}-${filters.tab}-${filters.partyId}-${showHeader}-${showSummary}-${showRunningBalance}-${showTenorInfo}-${showSignatureBlock}-${signatories.showSignature}-${signatories.showStamp}-${signatories.receivedByName}-${signatories.issuedByName}-${signatories.approvedByName}`}
      contentToggles={[
        {
          id: "header",
          label: "Kop Surat & Logo Perusahaan",
          description: "Tampilkan logo, alamat, dan nomor dokumen",
          checked: showHeader,
          onChange: setShowHeader,
        },
        {
          id: "summary",
          label: "Ringkasan KPI & Saldo",
          description: "Kartu total tagihan, pembayaran, dan sisa saldo",
          checked: showSummary,
          onChange: setShowSummary,
        },
        {
          id: "running-balance",
          label: "Kolom Saldo Berjalan",
          description: "Tampilkan kolom akumulasi saldo per baris",
          checked: showRunningBalance,
          onChange: setShowRunningBalance,
        },
        {
          id: "tenor-info",
          label: "Info Tenor & Kurs Acuan",
          description: "Tampilkan detail skema termin dan kurs",
          checked: showTenorInfo,
          onChange: setShowTenorInfo,
        },
        {
          id: "signature",
          label: "Blok Pengesahan (3 Kolom)",
          description: "Tampilkan Received by, Issued by, dan Approved by",
          checked: showSignatureBlock,
          onChange: setShowSignatureBlock,
        },
      ]}
      sidebarExtras={
        showSignatureBlock ? (
          <LedgerSignatoryControls
            value={signatories}
            onChange={setSignatories}
            onResetAutoSync={handleResetSignatories}
            hasSignatureAsset={Boolean(companyProfile?.signatureData)}
            hasStampAsset={Boolean(companyProfile?.stampData)}
            receivedByHint={party ? `Auto: ${party.name}` : "Konsolidasi"}
          />
        ) : undefined
      }
      renderDocument={({ paperSize, orientation }) => (
        <StatementPaper
          filters={filters}
          entries={entries}
          summary={summary}
          party={party}
          companyProfile={companyProfile}
          showRunningBalance={showRunningBalance}
          showTenorInfo={showTenorInfo}
          showHeader={showHeader}
          showSummary={showSummary}
          showSignature={showSignatureBlock}
          showStamp={signatories.showStamp}
          signatories={signatories}
          embeddedInPreview
          paperSize={paperSize}
          orientation={orientation}
        />
      )}
    />
  );
}

