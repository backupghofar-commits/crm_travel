"use client";

import React, { useMemo, useState } from "react";
import {
  Printer,
  Download,
  FileDown,
  X,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  ClipboardPaste,
  RotateCcw,
} from "lucide-react";
import {
  terbilangId,
  type DocumentDesignSettings,
  type InvoiceLine,
  type InvoiceSnapshot,
} from "@/lib/invoice";
import { getDocFontCss } from "@/lib/doc-design-presets";
import {
  downloadStandaloneHtml,
  downloadWordDoc,
  printHtmlDocument,
} from "@/lib/visa-doc-export";

export type ModernInvoiceCategory =
  | "HOTEL"
  | "LA"
  | "TICKET"
  | "TRANSPORT"
  | "HANDLING";

export type ModernInvoiceTitleMode =
  | "INVOICE"
  | "COMMERCIAL INVOICE"
  | "OFFICIAL RECEIPT";

export interface ModernPaymentHistoryRow {
  date: string;
  ref: string;
  method: string;
  status: "VERIFIED" | "LUNAS" | "PENDING" | "DP" | string;
  amount: number;
  amountIdr?: number;
}

export const DEFAULT_TAMIMA_ENTITY = {
  legalName: "PT. TAMIMA JAYA WISATA",
  tagline: "Tamima Hajj & Umrah Handling Service",
  address:
    "JogloSemar Building, Jl. Magelang No. KM.7 LOT A3, Sleman, D.I. Yogyakarta 55285",
  phone: "0811-363838-115 / 085-220099-694",
  email: "div.marketingtamima@gmail.com",
  npwp: "50.910.105.1-542.000",
  skKemenag: "SK Kemenag No. 129/2021",
  bankName: "PT BANK MANDIRI (PERSERO) Tbk",
  bankAccountName: "PT. TAMIMA JAYA WISATA",
  bankAccountNumber: "1370088001686",
  directorName: "JITO",
  directorRole: "Direktur Utama",
};

export const DEFAULT_MODERN_TERMS = [
  "Pembayaran DP minimal 30% atau sesuai kesepakatan booking.",
  "Pelunasan paling lambat H-15 sebelum keberangkatan.",
  "Deposit non-refundable apabila pembatalan berasal dari pihak travel.",
  "Pembayaran USD & SAR menggunakan estimasi nilai tukar Rupiah yang berlaku pada tanggal transfer.",
  "Cantumkan nomor invoice pada berita transfer.",
];

export function detectModernInvoiceCategory(service?: string): ModernInvoiceCategory {
  const s = String(service || "").toLowerCase();
  if (/(hotel|akomodasi|room|kamar|resort|inn|pullman|hilton|swissotel|fairmont|movenpick|anwar)/.test(s)) return "HOTEL";
  if (/(la\b|land arrangement|umrah|umroh|paket|group|ziarah|manasik|tour|haji|hajj)/.test(s)) return "LA";
  if (/(hhr|haramain|ticket|tiket|flight|pesawat|garuda|saudia|kereta|train|airlines|pnr)/.test(s)) return "TICKET";
  if (/(bus|transport|armada|car|mobil|hiace|gmc|yukon|coaster|shuttle|transfer|staria|sedan)/.test(s)) return "TRANSPORT";
  return "HANDLING";
}

function fmtMoney(val: number | string | undefined | null, currency = "IDR"): string {
  const n = Number(val || 0);
  const cur = String(currency || "IDR").toUpperCase();
  return `${cur} ${n.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: cur === "IDR" ? 0 : 2,
  })}`;
}

function fmtNum(val: number | string | undefined | null, decimals = 0): string {
  const n = Number(val || 0);
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

function fmtDateShort(d?: string): string {
  if (!d) return "-";
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
    const dt = new Date(`${d.slice(0, 10)}T12:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    }
  }
  return d;
}

function splitDesc(raw?: string): { title: string; sub: string } {
  const txt = String(raw || "").trim();
  const idx = txt.indexOf("\n");
  if (idx >= 0) {
    return {
      title: txt.slice(0, idx).trim(),
      sub: txt.slice(idx + 1).trim(),
    };
  }
  return { title: txt || "-", sub: "" };
}

function escHtml(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function derivePaymentHistory(
  invoice: InvoiceSnapshot,
  provided?: ModernPaymentHistoryRow[]
): ModernPaymentHistoryRow[] {
  if (provided && provided.length > 0) return provided;
  const rows: ModernPaymentHistoryRow[] = [];
  const rate = Number(invoice.fxRate || invoice.manualExchangeRate || 0);
  const cur = (invoice.currency || "IDR").toUpperCase();
  const deposit = Number(invoice.deposit || 0);
  if (deposit > 0) {
    const remaining = Math.max(0, Number(invoice.remaining ?? Number(invoice.total || 0) - deposit));
    rows.push({
      date: invoice.invoiceDate || new Date().toISOString().slice(0, 10),
      ref: invoice.bookingReference ? `PAY-${invoice.bookingReference}` : "Pembayaran Terverifikasi",
      method: "Transfer Bank",
      status: remaining <= 0.01 ? "LUNAS" : "DP",
      amount: deposit,
      amountIdr: cur === "IDR" ? deposit : rate > 0 ? Math.round(deposit * rate) : undefined,
    });
  }
  return rows;
}

const CATEGORY_LABELS: Record<ModernInvoiceCategory, string> = {
  HOTEL: "Hotel & Akomodasi",
  LA: "Land Arrangement (LA) / Paket Group",
  TICKET: "Tiket (Haramain HHR / Pesawat)",
  TRANSPORT: "Armada / Transportasi / Bus",
  HANDLING: "Handling / Visa / Operasional",
};

const STATUS_BADGE_STYLE = (status: string): React.CSSProperties => {
  const s = status.toUpperCase();
  if (s === "LUNAS" || s === "PAID" || s === "VERIFIED") {
    return {
      background: "#DCFCE7",
      color: "#166534",
      border: "1px solid #86EFAC",
    };
  }
  if (s === "DP" || s === "PARTIAL") {
    return {
      background: "#FFF7ED",
      color: "#C2410C",
      border: "1px solid #FDBA74",
    };
  }
  return {
    background: "#F1F5F9",
    color: "#334155",
    border: "1px solid #CBD5E1",
  };
};

/* ==========================================================================
   MAIN REACT COMPONENT — A4 FIT 1-PAGE COMMERCIAL INVOICE / OFFICIAL RECEIPT
   ========================================================================== */

export interface ModernCommercialInvoicePaperProps {
  invoice: InvoiceSnapshot;
  documentNumber: string;
  category?: ModernInvoiceCategory;
  titleMode?: ModernInvoiceTitleMode;
  paymentHistory?: ModernPaymentHistoryRow[];
  serviceRegion?: string;
  showQr?: boolean;
  includePpnInfo?: boolean;
  design?: DocumentDesignSettings;
}

export function ModernCommercialInvoicePaper({
  invoice,
  documentNumber,
  category,
  titleMode,
  paymentHistory,
  serviceRegion = "Indonesia / Saudi Arabia",
  showQr = true,
  includePpnInfo = true,
  design,
}: ModernCommercialInvoicePaperProps) {
  const primary = design?.primaryColor || "#0F172A";
  const accent = design?.accentColor || "#F97316";
  const fontCss = getDocFontCss(design?.fontFamily);
  const density = design?.density || "compact";
  const headerStyle = design?.headerStyle || "modern";
  const showLogo = design ? design.showLogo !== false : true;
  const showCompanyDetails = design ? design.showHeaderCompanyDetails !== false : true;
  const showLegalName = design ? design.showLegalName !== false : true;
  const showLicense = design ? design.showLicenseKemenag !== false : true;
  const showTax = design ? design.showTaxNumber !== false : true;
  const showBank = design ? design.showBankDetails !== false : true;
  const showTerms = design ? design.showTerms !== false : true;
  const showStamp = design ? design.showStamp !== false : true;
  const showSignature = design ? design.showSignature !== false : true;
  const effShowQr = showQr && (design ? design.showQrStamp !== false : true);
  const padX =
    density === "spacious" ? "20px" : density === "standard" ? "18px" : "15px";
  const cellPad =
    density === "spacious" ? "8px 7px" : density === "standard" ? "6.5px 6px" : "5px 5px";
  const cellFontSize =
    density === "spacious" ? "9.8px" : density === "standard" ? "9px" : "8.4px";
  const sectionPadY =
    density === "spacious" ? "14px" : density === "standard" ? "11px" : "9px";
  const showWatermark =
    Boolean(design?.showWatermark) ||
    Boolean(design?.watermarkType && design.watermarkType !== "none");
  const watermarkLabel =
    design?.watermarkType === "lunas" || design?.watermarkType === "paid"
      ? "LUNAS / PAID"
      : design?.watermarkType === "draft"
      ? "DRAFT / TENTATIVE"
      : design?.watermarkType === "official"
      ? "OFFICIAL DOCUMENT"
      : design?.customWatermarkText?.trim() || "DOKUMEN RESMI";

  const cur = (invoice.currency || "IDR").toUpperCase();
  const isIdr = cur === "IDR";
  const fxRate = Number(invoice.fxRate || invoice.manualExchangeRate || 0);
  const effCategory = category || detectModernInvoiceCategory(invoice.service);
  const lines: InvoiceLine[] = invoice.lineItems?.length ? invoice.lineItems : [];

  const subtotal = Number(invoice.subtotal || invoice.grossAmount || invoice.total || 0);
  const discount = Number(invoice.discount || 0);
  const adminFee = Number(invoice.adminFeeAmount || 0);
  const taxRate = Number(invoice.taxRate || 0);
  const taxAmount = Number(invoice.taxAmount || 0);
  const total = Number(invoice.total || Math.max(0, subtotal - discount + adminFee + taxAmount));
  const paid = Number(invoice.deposit || 0);
  const remaining = Math.max(0, Number(invoice.remaining ?? total - paid));
  const isLunas = remaining <= 0.01 && total > 0;

  const headingTitle: ModernInvoiceTitleMode =
    titleMode || (isLunas ? "OFFICIAL RECEIPT" : "COMMERCIAL INVOICE");

  const historyRows = derivePaymentHistory(invoice, paymentHistory);
  const historyTotal = historyRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const historyTotalIdr = historyRows.reduce((s, r) => s + Number(r.amountIdr || 0), 0);

  const terms = (invoice.terms || "")
    .split("\n")
    .map((t) => t.replace(/^\d+[\.\)]\s*/, "").trim())
    .filter(Boolean);
  const displayTerms = terms.length > 0 ? terms : DEFAULT_MODERN_TERMS;

  const terbilangText =
    invoice.terbilang?.trim() || terbilangId(total, cur);

  // Column rendering helpers by product category
  const renderTableHead = () => {
    const thBase: React.CSSProperties = {
      padding: cellPad,
      fontSize: density === "spacious" ? "8.6px" : "8px",
      fontWeight: 700,
      letterSpacing: "0.25px",
      textTransform: "uppercase",
      color: "#FFFFFF",
      border: "none",
      whiteSpace: "nowrap",
    };
    const thR: React.CSSProperties = { ...thBase, textAlign: "right" };
    const thC: React.CSSProperties = { ...thBase, textAlign: "center" };
    const thL: React.CSSProperties = { ...thBase, textAlign: "left" };

    if (effCategory === "HOTEL") {
      return (
        <tr>
          <th style={{ ...thC, width: "26px", borderTopLeftRadius: "8px", borderBottomLeftRadius: "8px" }}>No</th>
          <th style={thL}>Deskripsi Hotel &amp; Tipe Kamar</th>
          <th style={thC}>Check-In</th>
          <th style={thC}>Check-Out</th>
          <th style={thC}>Mlm</th>
          <th style={thC}>Qty</th>
          <th style={thR}>Harga Satuan</th>
          <th style={thR}>Diskon</th>
          <th style={{ ...thR, borderTopRightRadius: "8px", borderBottomRightRadius: "8px" }}>Jumlah</th>
        </tr>
      );
    }
    if (effCategory === "LA") {
      return (
        <tr>
          <th style={{ ...thC, width: "26px", borderTopLeftRadius: "8px", borderBottomLeftRadius: "8px" }}>No</th>
          <th style={thL}>Deskripsi Layanan &amp; Rute</th>
          <th style={thC}>Periode</th>
          <th style={thC}>Pax</th>
          <th style={thC}>Satuan</th>
          <th style={thR}>Harga/Pax</th>
          <th style={thR}>Diskon</th>
          <th style={{ ...thR, borderTopRightRadius: "8px", borderBottomRightRadius: "8px" }}>Jumlah</th>
        </tr>
      );
    }
    if (effCategory === "TICKET") {
      return (
        <tr>
          <th style={{ ...thC, width: "26px", borderTopLeftRadius: "8px", borderBottomLeftRadius: "8px" }}>No</th>
          <th style={thL}>Rute &amp; Kelas Layanan</th>
          <th style={thC}>PNR / Ticket ID</th>
          <th style={thC}>Jadwal</th>
          <th style={thC}>Qty</th>
          <th style={thR}>Harga Satuan</th>
          <th style={thR}>Biaya Admin</th>
          <th style={{ ...thR, borderTopRightRadius: "8px", borderBottomRightRadius: "8px" }}>Jumlah</th>
        </tr>
      );
    }
    if (effCategory === "TRANSPORT") {
      return (
        <tr>
          <th style={{ ...thC, width: "26px", borderTopLeftRadius: "8px", borderBottomLeftRadius: "8px" }}>No</th>
          <th style={thL}>Jenis Armada &amp; Rute</th>
          <th style={thC}>Tanggal</th>
          <th style={thC}>Unit</th>
          <th style={thC}>Durasi</th>
          <th style={thR}>Harga Satuan</th>
          <th style={thR}>Diskon</th>
          <th style={{ ...thR, borderTopRightRadius: "8px", borderBottomRightRadius: "8px" }}>Jumlah</th>
        </tr>
      );
    }
    return (
      <tr>
        <th style={{ ...thC, width: "26px", borderTopLeftRadius: "8px", borderBottomLeftRadius: "8px" }}>No</th>
        <th style={thL}>Jenis Layanan</th>
        <th style={thC}>Ref Group</th>
        <th style={thC}>Qty (Pax)</th>
        <th style={thR}>Harga Satuan</th>
        <th style={thR}>Diskon</th>
        <th style={{ ...thR, borderTopRightRadius: "8px", borderBottomRightRadius: "8px" }}>Jumlah</th>
      </tr>
    );
  };

  const renderTableRows = () => {
    const colCount =
      effCategory === "HOTEL" ? 9 : effCategory === "HANDLING" ? 7 : 8;
    if (lines.length === 0) {
      return (
        <tr>
          <td
            colSpan={colCount}
            style={{
              padding: "14px 8px",
              textAlign: "center",
              color: "#64748B",
              borderBottom: "1px solid #E2E8F0",
              fontSize: "9.5px",
            }}
          >
            Belum ada rincian item layanan.
          </td>
        </tr>
      );
    }

    return lines.map((ln, idx) => {
      const { title, sub } = splitDesc(ln.description);
      const isAlt = idx % 2 === 1;
      const tdBase: React.CSSProperties = {
        padding: cellPad,
        fontSize: cellFontSize,
        color: "#1E293B",
        borderTop: "none",
        borderLeft: "none",
        borderRight: "none",
        borderBottom: "1px solid #E2E8F0",
        verticalAlign: "top",
        background: isAlt ? "#F8FAFC" : "#FFFFFF",
      };
      const tdNum: React.CSSProperties = {
        ...tdBase,
        textAlign: "right",
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap",
      };
      const tdC: React.CSSProperties = {
        ...tdBase,
        textAlign: "center",
        whiteSpace: "nowrap",
      };
      const descCell = (
        <td style={tdBase}>
          <div style={{ fontWeight: 700, color: "#0F172A", lineHeight: 1.3 }}>{title}</div>
          {sub && (
            <div style={{ fontSize: "7.8px", color: "#64748B", marginTop: "1.5px", lineHeight: 1.28 }}>
              {sub}
            </div>
          )}
        </td>
      );
      const discText = ln.discount
        ? ln.discount <= 100 && Math.abs(ln.lineTotal - (ln.quantity * ln.price * (ln.ignoreDayMultiplier ? 1 : Math.max(1, ln.day || 1)))) > 0
          ? `${fmtNum(ln.discount)}%`
          : fmtNum(ln.discount, isIdr ? 0 : 2)
        : "-";

      if (effCategory === "HOTEL") {
        return (
          <tr key={`${ln.itemNo || idx}-${idx}`}>
            <td style={{ ...tdC, color: "#64748B", fontWeight: 600 }}>{idx + 1}</td>
            {descCell}
            <td style={tdC}>{fmtDateShort(ln.checkIn)}</td>
            <td style={tdC}>{fmtDateShort(ln.checkOut)}</td>
            <td style={{ ...tdC, fontVariantNumeric: "tabular-nums" }}>{ln.day || 1}</td>
            <td style={{ ...tdC, fontVariantNumeric: "tabular-nums" }}>{ln.quantity || 1}</td>
            <td style={tdNum}>{fmtNum(ln.price, isIdr ? 0 : 2)}</td>
            <td style={{ ...tdNum, color: "#64748B" }}>{discText}</td>
            <td style={{ ...tdNum, fontWeight: 700, color: "#0F172A" }}>
              {fmtNum(ln.lineTotal, isIdr ? 0 : 2)}
            </td>
          </tr>
        );
      }
      if (effCategory === "LA") {
        const periode = ln.checkIn && ln.checkOut
          ? `${fmtDateShort(ln.checkIn)} - ${fmtDateShort(ln.checkOut)}`
          : fmtDateShort(ln.checkIn || invoice.invoiceDate);
        return (
          <tr key={`${ln.itemNo || idx}-${idx}`}>
            <td style={{ ...tdC, color: "#64748B", fontWeight: 600 }}>{idx + 1}</td>
            {descCell}
            <td style={{ ...tdC, fontSize: "8.2px" }}>{periode}</td>
            <td style={{ ...tdC, fontVariantNumeric: "tabular-nums" }}>{ln.quantity || 1}</td>
            <td style={tdC}>{ln.unit || "Pax"}</td>
            <td style={tdNum}>{fmtNum(ln.price, isIdr ? 0 : 2)}</td>
            <td style={{ ...tdNum, color: "#64748B" }}>{discText}</td>
            <td style={{ ...tdNum, fontWeight: 700, color: "#0F172A" }}>
              {fmtNum(ln.lineTotal, isIdr ? 0 : 2)}
            </td>
          </tr>
        );
      }
      if (effCategory === "TICKET") {
        return (
          <tr key={`${ln.itemNo || idx}-${idx}`}>
            <td style={{ ...tdC, color: "#64748B", fontWeight: 600 }}>{idx + 1}</td>
            {descCell}
            <td style={{ ...tdC, fontFamily: "ui-monospace, monospace", fontWeight: 600 }}>
              {ln.itemNo || invoice.hcnResvNumber || invoice.bookingReference || "-"}
            </td>
            <td style={tdC}>{fmtDateShort(ln.checkIn || invoice.invoiceDate)}</td>
            <td style={{ ...tdC, fontVariantNumeric: "tabular-nums" }}>{ln.quantity || 1}</td>
            <td style={tdNum}>{fmtNum(ln.price, isIdr ? 0 : 2)}</td>
            <td style={{ ...tdNum, color: "#64748B" }}>
              {ln.discount ? fmtNum(ln.discount, isIdr ? 0 : 2) : idx === 0 && adminFee > 0 ? fmtNum(adminFee, isIdr ? 0 : 2) : "-"}
            </td>
            <td style={{ ...tdNum, fontWeight: 700, color: "#0F172A" }}>
              {fmtNum(ln.lineTotal, isIdr ? 0 : 2)}
            </td>
          </tr>
        );
      }
      if (effCategory === "TRANSPORT") {
        return (
          <tr key={`${ln.itemNo || idx}-${idx}`}>
            <td style={{ ...tdC, color: "#64748B", fontWeight: 600 }}>{idx + 1}</td>
            {descCell}
            <td style={tdC}>{fmtDateShort(ln.checkIn || invoice.invoiceDate)}</td>
            <td style={{ ...tdC, fontVariantNumeric: "tabular-nums" }}>{ln.quantity || 1}</td>
            <td style={tdC}>{ln.day ? `${ln.day} Hari` : ln.unit || "Trip"}</td>
            <td style={tdNum}>{fmtNum(ln.price, isIdr ? 0 : 2)}</td>
            <td style={{ ...tdNum, color: "#64748B" }}>{discText}</td>
            <td style={{ ...tdNum, fontWeight: 700, color: "#0F172A" }}>
              {fmtNum(ln.lineTotal, isIdr ? 0 : 2)}
            </td>
          </tr>
        );
      }
      return (
        <tr key={`${ln.itemNo || idx}-${idx}`}>
          <td style={{ ...tdC, color: "#64748B", fontWeight: 600 }}>{idx + 1}</td>
          {descCell}
          <td style={{ ...tdC, fontFamily: "ui-monospace, monospace", fontSize: "8.3px" }}>
            {ln.itemNo || invoice.hcnResvNumber || invoice.bookingReference || "-"}
          </td>
          <td style={{ ...tdC, fontVariantNumeric: "tabular-nums" }}>{ln.quantity || 1}</td>
          <td style={tdNum}>{fmtNum(ln.price, isIdr ? 0 : 2)}</td>
          <td style={{ ...tdNum, color: "#64748B" }}>{discText}</td>
          <td style={{ ...tdNum, fontWeight: 700, color: "#0F172A" }}>
            {fmtNum(ln.lineTotal, isIdr ? 0 : 2)}
          </td>
        </tr>
      );
    });
  };

  return (
    <article
      data-print-target="true"
      className="print-paper-target print-paper-a4 modern-tamima-invoice-root"
      style={{
        position: "relative",
        width: "100%",
        maxWidth: "210mm",
        minHeight: "277mm",
        margin: "0 auto",
        background: "#FFFFFF",
        color: "#1E293B",
        fontFamily: fontCss,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        overflow: "hidden",
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
    >
      {showWatermark && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%) rotate(-32deg)",
            fontSize: "48px",
            fontWeight: 900,
            letterSpacing: "4px",
            color: primary,
            opacity: Math.max(0.04, Math.min(0.3, design?.watermarkOpacity ?? 0.08)),
            border: `4px solid ${primary}`,
            padding: "10px 28px",
            borderRadius: "12px",
            whiteSpace: "nowrap",
            pointerEvents: "none",
            userSelect: "none",
            zIndex: 0,
            textTransform: "uppercase",
          }}
        >
          {watermarkLabel}
        </div>
      )}
      <div style={{ position: "relative", zIndex: 1 }}>
        {/* A. HEADER ATAS (ADAPTIF SESUAI HEADER STYLE) */}
        <header
          style={{
            background:
              headerStyle === "minimal"
                ? "#FFFFFF"
                : headerStyle === "corporate"
                ? "#F1F5F9"
                : "#F8FAFC",
            borderBottom:
              headerStyle === "minimal"
                ? `1.5px solid ${primary}`
                : `2px solid ${primary}`,
            borderTop:
              headerStyle === "minimal" ? "none" : `4px solid ${accent}`,
            borderRadius: headerStyle === "minimal" ? "0" : "8px 8px 0 0",
            padding: `${sectionPadY} ${padX}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "14px",
            breakInside: "avoid",
          }}
        >
          {/* Kiri: Judul Besar + Sub-label */}
          <div style={{ minWidth: "155px", flex: "0 0 auto" }}>
            <div
              style={{
                fontSize: headingTitle.length > 10 ? "19px" : "26px",
                fontWeight: 900,
                color: primary,
                letterSpacing: "-0.4px",
                lineHeight: 1.05,
              }}
            >
              {headingTitle}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "6px", flexWrap: "wrap" }}>
              <span
                style={{
                  fontSize: "8px",
                  fontWeight: 800,
                  padding: "2px 7px",
                  borderRadius: "999px",
                  letterSpacing: "0.4px",
                  textTransform: "uppercase",
                  background: isLunas ? "#DCFCE7" : "#FFF7ED",
                  color: isLunas ? "#166534" : "#C2410C",
                  border: `1px solid ${isLunas ? "#86EFAC" : "#FDBA74"}`,
                }}
              >
                {isLunas ? "LUNAS / PAID" : paid > 0 ? "DP / PARTIAL" : "TAGIHAN AKTIF"}
              </span>
              <span
                style={{
                  fontSize: "8.5px",
                  fontFamily: "ui-monospace, monospace",
                  fontWeight: 700,
                  color: "#475569",
                }}
              >
                {documentNumber || "-"}
              </span>
            </div>
          </div>

          {/* Tengah: Diterbitkan Oleh (Billed By) */}
          {showCompanyDetails && (
            <div style={{ flex: 1, fontSize: "7.8px", lineHeight: 1.4, color: "#475569" }}>
              <div
                style={{
                  fontSize: "7.5px",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  letterSpacing: "0.6px",
                  color: accent,
                  marginBottom: "1.5px",
                }}
              >
                Diterbitkan Oleh (Billed By)
              </div>
              {showLegalName && (
                <div style={{ fontSize: "10.5px", fontWeight: 800, color: primary }}>
                  {invoice.sellerLegalName || DEFAULT_TAMIMA_ENTITY.legalName}
                </div>
              )}
              <div style={{ fontSize: "7.8px", fontWeight: 600, color: "#334155" }}>
                {DEFAULT_TAMIMA_ENTITY.tagline}
              </div>
              <div>{DEFAULT_TAMIMA_ENTITY.address}</div>
              <div>
                Telp: <strong style={{ color: "#1E293B" }}>{DEFAULT_TAMIMA_ENTITY.phone}</strong> | Email: {DEFAULT_TAMIMA_ENTITY.email}
              </div>
              {(showTax || showLicense) && (
                <div>
                  {showTax && (
                    <>
                      NPWP: <strong style={{ color: "#1E293B" }}>{invoice.sellerTaxNumber || DEFAULT_TAMIMA_ENTITY.npwp}</strong>
                    </>
                  )}
                  {showTax && showLicense ? " | " : ""}
                  {showLicense && DEFAULT_TAMIMA_ENTITY.skKemenag}
                </div>
              )}
            </div>
          )}

          {/* Kanan: Slot Logo PT. TAMIMA JAYA WISATA */}
          {showLogo && (
            <div style={{ flex: "0 0 auto", textAlign: "right" }}>
              {invoice.logoData ? (
                <img
                  src={invoice.logoData}
                  alt="PT. TAMIMA JAYA WISATA"
                  style={{
                    maxHeight: "54px",
                    maxWidth: "120px",
                    objectFit: "contain",
                    display: "block",
                    marginLeft: "auto",
                  }}
                />
              ) : (
                <div
                  style={{
                    width: "56px",
                    height: "56px",
                    borderRadius: "10px",
                    background: primary,
                    color: "#FFFFFF",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    border: `2px solid ${accent}`,
                    marginLeft: "auto",
                  }}
                >
                  <span style={{ fontSize: "16px", fontWeight: 900, letterSpacing: "1px", lineHeight: 1 }}>
                    TM
                  </span>
                  <span style={{ fontSize: "6px", fontWeight: 700, color: "#FDBA74", letterSpacing: "0.8px", marginTop: "2px" }}>
                    TAMIMA
                  </span>
                </div>
              )}
            </div>
          )}
        </header>

        {/* B. STRIP METADATA 3 KOLOM */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "1.15fr 1fr 1fr",
            gap: "12px",
            padding: "13px 16px",
            borderBottom: "1px solid #E2E8F0",
            breakInside: "avoid",
          }}
        >
          {/* Kolom 1: Billed To */}
          <div style={{ borderLeft: "3px solid #0F172A", paddingLeft: "9px", fontSize: "8.3px", lineHeight: 1.42 }}>
            <div style={{ fontSize: "7.5px", fontWeight: 800, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "2px" }}>
              Tagihan Kepada (Billed To)
            </div>
            <div style={{ fontSize: "10px", fontWeight: 800, color: "#0F172A" }}>
              {invoice.customerCompany || invoice.billToName || invoice.customerName || "-"}
            </div>
            <div style={{ color: "#475569" }}>
              {invoice.billToAddress || invoice.customerCity || "-"}
            </div>
            {invoice.customerName && (
              <div style={{ color: "#334155" }}>
                PIC: <strong>{invoice.customerName}</strong>
                {invoice.billToEmail ? ` · ${invoice.billToEmail}` : ""}
              </div>
            )}
            {invoice.billToTaxNumber && (
              <div style={{ color: "#64748B" }}>
                NPWP: <span style={{ fontFamily: "ui-monospace, monospace" }}>{invoice.billToTaxNumber}</span>
              </div>
            )}
          </div>

          {/* Kolom 2: Invoice Details */}
          <div style={{ borderLeft: "3px solid #F97316", paddingLeft: "9px", fontSize: "8.2px", lineHeight: 1.48 }}>
            <div style={{ fontSize: "7.5px", fontWeight: 800, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "2px" }}>
              Rincian Faktur (Invoice Details)
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
              <span style={{ color: "#64748B" }}>No. Invoice</span>
              <strong style={{ color: "#0F172A", fontFamily: "ui-monospace, monospace" }}>{documentNumber || "-"}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
              <span style={{ color: "#64748B" }}>Tanggal Terbit</span>
              <strong style={{ color: "#1E293B" }}>{fmtDateShort(invoice.invoiceDate)}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
              <span style={{ color: "#64748B" }}>Jatuh Tempo</span>
              <strong style={{ color: "#C2410C" }}>{fmtDateShort(invoice.dueDate)}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
              <span style={{ color: "#64748B" }}>Ref Booking / PO</span>
              <strong style={{ color: "#1E293B", fontFamily: "ui-monospace, monospace" }}>
                {invoice.bookingReference || invoice.poNumber || invoice.refPo || "-"}
              </strong>
            </div>
            {invoice.hcnResvNumber && (
              <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                <span style={{ color: "#64748B" }}>Kode Tour / HCN</span>
                <strong style={{ color: "#0F172A", fontFamily: "ui-monospace, monospace" }}>
                  {invoice.hcnResvNumber}
                </strong>
              </div>
            )}
          </div>

          {/* Kolom 3: Payment Record */}
          <div
            style={{
              background: isLunas ? "#F0FDF4" : "#FFF7ED",
              border: `1px solid ${isLunas ? "#BBF7D0" : "#FED7AA"}`,
              borderLeft: `3px solid ${isLunas ? "#16A34A" : "#F97316"}`,
              borderRadius: "6px",
              padding: "8px 10px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <div style={{ fontSize: "7.5px", fontWeight: 800, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.5px" }}>
              Ringkasan Pembayaran
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "8.2px", marginTop: "3px", color: "#334155" }}>
              <span>Total Terbayar</span>
              <strong style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(paid, cur)}</strong>
            </div>
            <div style={{ height: "1px", background: isLunas ? "#BBF7D0" : "#FED7AA", margin: "5px 0" }} />
            <div style={{ fontSize: "7.5px", fontWeight: 700, color: isLunas ? "#166534" : "#9A3412", textTransform: "uppercase" }}>
              {isLunas ? "Status Pembayaran" : "Sisa Tagihan (Due Amount)"}
            </div>
            {isLunas ? (
              <div style={{ marginTop: "2px", display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "13px", fontWeight: 900, color: "#15803D" }}>
                <CheckCircle2 size={15} />
                <span>LUNAS</span>
              </div>
            ) : (
              <div
                style={{
                  fontSize: "14px",
                  fontWeight: 900,
                  color: "#F97316",
                  fontVariantNumeric: "tabular-nums",
                  lineHeight: 1.15,
                  marginTop: "1px",
                }}
              >
                {fmtMoney(remaining, cur)}
              </div>
            )}
          </div>
        </section>

        {/* C. TABEL UTAMA LAYANAN (MINIMAL GRIDLINE, HEADER ADAPTIF, BORDER-RADIUS 8px) */}
        <section style={{ padding: `${sectionPadY} ${padX} 6px`, breakInside: "avoid" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
            <div style={{ fontSize: "8px", fontWeight: 800, color: primary, textTransform: "uppercase", letterSpacing: "0.6px" }}>
              Rincian Layanan — <span style={{ color: accent }}>{CATEGORY_LABELS[effCategory]}</span>
            </div>
            <div style={{ fontSize: "8px", color: "#64748B", fontWeight: 600 }}>
              Mata Uang: <strong style={{ color: primary }}>{cur}</strong> · {lines.length} Item
            </div>
          </div>

          <table
            style={{
              width: "100%",
              borderCollapse: "separate",
              borderSpacing: 0,
            }}
          >
            <thead style={{ background: primary }}>{renderTableHead()}</thead>
            <tbody>{renderTableRows()}</tbody>
          </table>
        </section>

        {/* D. BAGIAN TENGAH BAWAH (SPLIT 55% KIRI / 45% KANAN) */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "1.22fr 1fr",
            gap: "16px",
            padding: "10px 16px 12px",
            alignItems: "start",
            breakInside: "avoid",
          }}
        >
          {/* KIRI: Info Kurs, Terbilang & Riwayat Realisasi Kas */}
          <div style={{ display: "flex", flexDirection: "column", gap: "9px" }}>
            {/* Info Layanan & Kurs */}
            <div
              style={{
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
                borderRadius: "6px",
                padding: "7px 10px",
                fontSize: "8px",
                display: "flex",
                flexWrap: "wrap",
                gap: "12px",
                color: "#334155",
              }}
            >
              <div>
                <span style={{ color: "#64748B", display: "block", fontSize: "7px", fontWeight: 700, textTransform: "uppercase" }}>
                  Wilayah Layanan
                </span>
                <strong style={{ color: "#0F172A" }}>{serviceRegion}</strong>
              </div>
              <div>
                <span style={{ color: "#64748B", display: "block", fontSize: "7px", fontWeight: 700, textTransform: "uppercase" }}>
                  Mata Uang
                </span>
                <strong style={{ color: "#0F172A" }}>{cur}</strong>
              </div>
              {!isIdr && fxRate > 0 && (
                <div>
                  <span style={{ color: "#64748B", display: "block", fontSize: "7px", fontWeight: 700, textTransform: "uppercase" }}>
                    Kurs Konversi Acuan
                  </span>
                  <strong style={{ color: "#0F172A", fontVariantNumeric: "tabular-nums" }}>
                    1 {cur} = IDR {fmtNum(fxRate, 0)}
                  </strong>
                </div>
              )}
            </div>

            {/* Terbilang */}
            <div
              style={{
                background: "#FFF7ED",
                borderLeft: "3px solid #F97316",
                borderRadius: "0 6px 6px 0",
                padding: "6px 10px",
              }}
            >
              <div style={{ fontSize: "7px", fontWeight: 800, color: "#9A3412", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                Terbilang (Invoice Total in Words)
              </div>
              <div style={{ fontSize: "8.8px", fontWeight: 700, fontStyle: "italic", color: "#0F172A", marginTop: "1px" }}>
                # {terbilangText} #
              </div>
            </div>

            {/* Tabel Riwayat Realisasi Kas & Pembayaran (Header #334155) */}
            <div>
              <div style={{ fontSize: "7.6px", fontWeight: 800, color: "#334155", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "4px" }}>
                Riwayat Realisasi Kas &amp; Pembayaran
              </div>
              <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: "7.6px" }}>
                <thead style={{ background: "#334155", color: "#FFFFFF" }}>
                  <tr>
                    <th style={{ padding: "4.5px 5px", textAlign: "left", fontWeight: 700, borderTopLeftRadius: "6px", borderBottomLeftRadius: "6px" }}>Tanggal</th>
                    <th style={{ padding: "4.5px 5px", textAlign: "left", fontWeight: 700 }}>Tahap / Ref</th>
                    <th style={{ padding: "4.5px 5px", textAlign: "left", fontWeight: 700 }}>Metode</th>
                    <th style={{ padding: "4.5px 5px", textAlign: "center", fontWeight: 700 }}>Status</th>
                    <th style={{ padding: "4.5px 5px", textAlign: "right", fontWeight: 700 }}>Nominal ({cur})</th>
                    <th style={{ padding: "4.5px 5px", textAlign: "right", fontWeight: 700, borderTopRightRadius: "6px", borderBottomRightRadius: "6px" }}>Setara IDR</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "7px 5px", textAlign: "center", color: "#64748B", borderBottom: "1px solid #E2E8F0" }}>
                        Belum ada realisasi pembayaran tercatat.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {historyRows.map((row, idx) => (
                        <tr key={idx}>
                          <td style={{ padding: "4.5px 5px", borderBottom: "1px solid #E2E8F0", whiteSpace: "nowrap" }}>
                            {fmtDateShort(row.date)}
                          </td>
                          <td style={{ padding: "4.5px 5px", borderBottom: "1px solid #E2E8F0", fontWeight: 600 }}>
                            {row.ref}
                          </td>
                          <td style={{ padding: "4.5px 5px", borderBottom: "1px solid #E2E8F0", color: "#475569" }}>
                            {row.method}
                          </td>
                          <td style={{ padding: "4.5px 5px", borderBottom: "1px solid #E2E8F0", textAlign: "center" }}>
                            <span
                              style={{
                                ...STATUS_BADGE_STYLE(row.status),
                                fontSize: "6.8px",
                                fontWeight: 800,
                                padding: "1px 5px",
                                borderRadius: "999px",
                                display: "inline-block",
                              }}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td style={{ padding: "4.5px 5px", borderBottom: "1px solid #E2E8F0", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                            {fmtNum(row.amount, isIdr ? 0 : 2)}
                          </td>
                          <td style={{ padding: "4.5px 5px", borderBottom: "1px solid #E2E8F0", textAlign: "right", fontVariantNumeric: "tabular-nums", color: "#475569" }}>
                            {row.amountIdr ? fmtNum(row.amountIdr, 0) : isIdr ? fmtNum(row.amount, 0) : "-"}
                          </td>
                        </tr>
                      ))}
                      <tr style={{ background: "#F8FAFC" }}>
                        <td colSpan={4} style={{ padding: "4.5px 5px", fontWeight: 800, color: "#0F172A", borderBottom: "1px solid #CBD5E1" }}>
                          Total Realisasi Pembayaran
                        </td>
                        <td style={{ padding: "4.5px 5px", textAlign: "right", fontWeight: 800, color: "#0F172A", fontVariantNumeric: "tabular-nums", borderBottom: "1px solid #CBD5E1" }}>
                          {fmtNum(historyTotal, isIdr ? 0 : 2)}
                        </td>
                        <td style={{ padding: "4.5px 5px", textAlign: "right", fontWeight: 800, color: "#334155", fontVariantNumeric: "tabular-nums", borderBottom: "1px solid #CBD5E1" }}>
                          {historyTotalIdr > 0 ? fmtNum(historyTotalIdr, 0) : isIdr ? fmtNum(historyTotal, 0) : "-"}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* KANAN: Ringkasan Finansial Rata Kanan */}
          <div
            style={{
              background: "#F8FAFC",
              border: "1px solid #E2E8F0",
              borderRadius: "8px",
              padding: "10px 13px",
              fontSize: "8.8px",
            }}
          >
            <div style={{ fontSize: "7.5px", fontWeight: 800, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "6px" }}>
              Ringkasan Finansial
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#334155" }}>
              <span>Sub Total (Gross Amount)</span>
              <strong style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(subtotal, cur)}</strong>
            </div>
            {discount > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#B91C1C" }}>
                <span>Diskon</span>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>- {fmtMoney(discount, cur)}</strong>
              </div>
            )}
            {adminFee > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#334155" }}>
                <span>Biaya Administrasi / Fee</span>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(adminFee, cur)}</strong>
              </div>
            )}
            {(taxAmount > 0 || (includePpnInfo && taxRate > 0)) && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#334155" }}>
                <span>PPN / Pajak ({taxRate || 1.1}%)</span>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(taxAmount, cur)}</strong>
              </div>
            )}
            <div style={{ height: "1px", background: "#CBD5E1", margin: "7px 0" }} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
              <span style={{ fontSize: "9px", fontWeight: 800, color: "#0F172A", textTransform: "uppercase" }}>
                Total Tagihan
              </span>
              <span style={{ fontSize: "14px", fontWeight: 900, color: "#0F172A", fontVariantNumeric: "tabular-nums" }}>
                {fmtMoney(total, cur)}
              </span>
            </div>
            {!isIdr && fxRate > 0 && (
              <div style={{ textAlign: "right", fontSize: "7.8px", color: "#64748B", fontVariantNumeric: "tabular-nums", marginTop: "1px" }}>
                ≈ IDR {fmtNum(Math.round(total * fxRate), 0)}
              </div>
            )}
            <div
              style={{
                marginTop: "8px",
                paddingTop: "7px",
                borderTop: "1px dashed #CBD5E1",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontSize: "8.2px", fontWeight: 700, color: isLunas ? "#166534" : "#9A3412" }}>
                {isLunas ? "STATUS: LUNAS" : "Sisa Tagihan (Total Due)"}
              </span>
              <span
                style={{
                  fontSize: "13px",
                  fontWeight: 900,
                  color: isLunas ? "#16A34A" : "#F97316",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {fmtMoney(remaining, cur)}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* E. FOOTER DOKUMEN & F. KAKI HALAMAN */}
      <div style={{ position: "relative", zIndex: 1, breakInside: "avoid" }}>
        <footer
          style={{
            background: "#F8FAFC",
            borderTop: "1px solid #E2E8F0",
            borderRadius: "8px",
            padding: `${sectionPadY} ${padX}`,
            margin: `0 ${padX}`,
            display: "grid",
            gridTemplateColumns: showTerms && (showBank || showSignature) ? "1.18fr 1fr" : "1fr",
            gap: "16px",
            alignItems: "start",
            breakInside: "avoid",
          }}
        >
          {/* Kiri: Syarat & Ketentuan + Catatan */}
          {showTerms && (
            <div style={{ fontSize: "7.6px", color: "#475569", lineHeight: 1.45 }}>
              <div style={{ fontSize: "7.8px", fontWeight: 800, color: primary, textTransform: "uppercase", letterSpacing: "0.45px", marginBottom: "3px" }}>
                Syarat &amp; Ketentuan Pembayaran
              </div>
              <ol style={{ margin: 0, paddingLeft: "14px" }}>
                {displayTerms.slice(0, 6).map((t, i) => (
                  <li key={i} style={{ marginBottom: "1.5px" }}>{t}</li>
                ))}
              </ol>
              {invoice.notes && (
                <div style={{ marginTop: "6px", paddingTop: "5px", borderTop: "1px dashed #CBD5E1" }}>
                  <strong style={{ color: primary }}>Catatan Tambahan:</strong> {invoice.notes}
                </div>
              )}
            </div>
          )}

          {/* Kanan: Rekening Resmi + QR + Otorisasi */}
          {(showBank || showSignature || effShowQr) && (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {(showBank || effShowQr) && (
                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #E2E8F0",
                    borderLeft: `3px solid ${primary}`,
                    borderRadius: "6px",
                    padding: "7px 9px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  {showBank && (
                    <div style={{ fontSize: "7.7px", lineHeight: 1.4, color: "#334155" }}>
                      <div style={{ fontSize: "7px", fontWeight: 800, color: accent, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                        Detail Rekening Resmi
                      </div>
                      <div style={{ fontWeight: 800, color: primary }}>
                        {invoice.bankAccountName || DEFAULT_TAMIMA_ENTITY.bankAccountName}
                      </div>
                      <div>{invoice.bankName || DEFAULT_TAMIMA_ENTITY.bankName}</div>
                      <div style={{ fontFamily: "ui-monospace, monospace", fontSize: "10px", fontWeight: 900, color: primary, letterSpacing: "0.4px" }}>
                        {invoice.bankAccountNumber || DEFAULT_TAMIMA_ENTITY.bankAccountNumber}
                      </div>
                    </div>
                  )}
                  {effShowQr && (
                    <div
                      style={{
                        border: "1px solid #CBD5E1",
                        borderRadius: "6px",
                        padding: "4px",
                        background: "#FFFFFF",
                        textAlign: "center",
                        flexShrink: 0,
                      }}
                      title="Verifikasi Dokumen Digital"
                    >
                      <QrCode size={32} color={primary} />
                      <div style={{ fontSize: "5.5px", fontWeight: 700, color: "#64748B", marginTop: "1px" }}>
                        VERIFY
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Blok Otorisasi */}
              {showSignature && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", paddingTop: "2px" }}>
                  <div style={{ fontSize: "7px", color: "#15803D", display: "inline-flex", alignItems: "center", gap: "3px", fontWeight: 700 }}>
                    <ShieldCheck size={12} />
                    <span>Digitally Signed &amp; Verified</span>
                  </div>
                  <div style={{ textAlign: "right", minWidth: "120px" }}>
                    <div style={{ fontSize: "7.2px", color: "#64748B" }}>Disetujui Oleh,</div>
                    <div style={{ height: "28px", display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "6px" }}>
                      {showStamp && invoice.stampData && (
                        <img src={invoice.stampData} alt="Stempel" style={{ height: "26px", opacity: 0.82, objectFit: "contain" }} />
                      )}
                      {invoice.signatureData && (
                        <img src={invoice.signatureData} alt="Tanda tangan" style={{ height: "26px", objectFit: "contain" }} />
                      )}
                    </div>
                    <div style={{ fontSize: "9.2px", fontWeight: 900, color: primary, borderTop: "1px solid #94A3B8", paddingTop: "2px" }}>
                      {invoice.signerName || DEFAULT_TAMIMA_ENTITY.directorName}
                    </div>
                    <div style={{ fontSize: "7.2px", color: "#64748B" }}>
                      {invoice.signerRole || DEFAULT_TAMIMA_ENTITY.directorRole}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </footer>

        {/* F. KAKI HALAMAN (BOTTOM BAR) */}
        <div
          style={{
            marginTop: "8px",
            padding: "6px 16px 8px",
            borderTop: "1px solid #E2E8F0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: "7.4px",
            color: "#64748B",
          }}
        >
          <span>
            Untuk pertanyaan, hubungi{" "}
            <strong style={{ color: "#0F172A" }}>{DEFAULT_TAMIMA_ENTITY.email}</strong> atau{" "}
            <strong style={{ color: "#0F172A" }}>{DEFAULT_TAMIMA_ENTITY.phone.split("/")[0].trim()}</strong>
          </span>
          <span style={{ fontWeight: 600 }}>
            Halaman 1 dari 1 — Ukuran Cetak A4 Standard
          </span>
        </div>
      </div>
    </article>
  );
}

/* ==========================================================================
   STANDALONE HTML / WORD GENERATOR (A4, MARGIN 10mm, FIT 1 PAGE)
   ========================================================================== */

export function buildModernInvoiceStandaloneHtml(
  invoice: InvoiceSnapshot,
  documentNumber: string,
  options?: {
    category?: ModernInvoiceCategory;
    titleMode?: ModernInvoiceTitleMode;
    paymentHistory?: ModernPaymentHistoryRow[];
    serviceRegion?: string;
    forWord?: boolean;
    design?: DocumentDesignSettings;
  }
): string {
  const ds = options?.design;
  const primary = ds?.primaryColor || "#0F172A";
  const accent = ds?.accentColor || "#F97316";
  const fontCss = getDocFontCss(ds?.fontFamily);
  const density = ds?.density || "compact";
  const showWm =
    Boolean(ds?.showWatermark) ||
    Boolean(ds?.watermarkType && ds.watermarkType !== "none");
  const wmLabel =
    ds?.watermarkType === "lunas" || ds?.watermarkType === "paid"
      ? "LUNAS / PAID"
      : ds?.watermarkType === "draft"
      ? "DRAFT / TENTATIVE"
      : ds?.watermarkType === "official"
      ? "OFFICIAL DOCUMENT"
      : ds?.customWatermarkText?.trim() || "DOKUMEN RESMI";
  const cur = (invoice.currency || "IDR").toUpperCase();
  const isIdr = cur === "IDR";
  const fxRate = Number(invoice.fxRate || invoice.manualExchangeRate || 0);
  const effCategory = options?.category || detectModernInvoiceCategory(invoice.service);
  const lines = invoice.lineItems?.length ? invoice.lineItems : [];
  const subtotal = Number(invoice.subtotal || invoice.grossAmount || invoice.total || 0);
  const discount = Number(invoice.discount || 0);
  const adminFee = Number(invoice.adminFeeAmount || 0);
  const taxRate = Number(invoice.taxRate || 0);
  const taxAmount = Number(invoice.taxAmount || 0);
  const total = Number(invoice.total || Math.max(0, subtotal - discount + adminFee + taxAmount));
  const paid = Number(invoice.deposit || 0);
  const remaining = Math.max(0, Number(invoice.remaining ?? total - paid));
  const isLunas = remaining <= 0.01 && total > 0;
  const headingTitle =
    options?.titleMode || (isLunas ? "OFFICIAL RECEIPT" : "COMMERCIAL INVOICE");
  const historyRows = derivePaymentHistory(invoice, options?.paymentHistory);
  const historyTotal = historyRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const historyTotalIdr = historyRows.reduce((s, r) => s + Number(r.amountIdr || 0), 0);
  const terms = (invoice.terms || "")
    .split("\n")
    .map((t) => t.replace(/^\d+[\.\)]\s*/, "").trim())
    .filter(Boolean);
  const displayTerms = terms.length > 0 ? terms : DEFAULT_MODERN_TERMS;
  const terbilangText = invoice.terbilang?.trim() || terbilangId(total, cur);

  let theadHtml = "";
  if (effCategory === "HOTEL") {
    theadHtml = `<tr>
      <th class="tc" style="width:26px;">No</th>
      <th class="tl">Deskripsi Hotel &amp; Tipe Kamar</th>
      <th class="tc">Check-In</th>
      <th class="tc">Check-Out</th>
      <th class="tc">Mlm</th>
      <th class="tc">Qty</th>
      <th class="tr">Harga Satuan</th>
      <th class="tr">Diskon</th>
      <th class="tr">Jumlah</th>
    </tr>`;
  } else if (effCategory === "LA") {
    theadHtml = `<tr>
      <th class="tc" style="width:26px;">No</th>
      <th class="tl">Deskripsi Layanan &amp; Rute</th>
      <th class="tc">Periode</th>
      <th class="tc">Pax</th>
      <th class="tc">Satuan</th>
      <th class="tr">Harga/Pax</th>
      <th class="tr">Diskon</th>
      <th class="tr">Jumlah</th>
    </tr>`;
  } else if (effCategory === "TICKET") {
    theadHtml = `<tr>
      <th class="tc" style="width:26px;">No</th>
      <th class="tl">Rute &amp; Kelas Layanan</th>
      <th class="tc">PNR / Ticket ID</th>
      <th class="tc">Jadwal</th>
      <th class="tc">Qty</th>
      <th class="tr">Harga Satuan</th>
      <th class="tr">Biaya Admin</th>
      <th class="tr">Jumlah</th>
    </tr>`;
  } else if (effCategory === "TRANSPORT") {
    theadHtml = `<tr>
      <th class="tc" style="width:26px;">No</th>
      <th class="tl">Jenis Armada &amp; Rute</th>
      <th class="tc">Tanggal</th>
      <th class="tc">Unit</th>
      <th class="tc">Durasi</th>
      <th class="tr">Harga Satuan</th>
      <th class="tr">Diskon</th>
      <th class="tr">Jumlah</th>
    </tr>`;
  } else {
    theadHtml = `<tr>
      <th class="tc" style="width:26px;">No</th>
      <th class="tl">Jenis Layanan</th>
      <th class="tc">Ref Group</th>
      <th class="tc">Qty (Pax)</th>
      <th class="tr">Harga Satuan</th>
      <th class="tr">Diskon</th>
      <th class="tr">Jumlah</th>
    </tr>`;
  }

  const colCount = effCategory === "HOTEL" ? 9 : effCategory === "HANDLING" ? 7 : 8;
  const rowsHtml = lines.length
    ? lines
        .map((ln, idx) => {
          const { title, sub } = splitDesc(ln.description);
          const desc = `<strong>${escHtml(title)}</strong>${sub ? `<div class="sub">${escHtml(sub)}</div>` : ""}`;
          const disc = ln.discount ? escHtml(fmtNum(ln.discount, isIdr ? 0 : 2)) : "-";
          const alt = idx % 2 === 1 ? ` class="alt"` : "";
          if (effCategory === "HOTEL") {
            return `<tr${alt}>
              <td class="tc">${idx + 1}</td><td>${desc}</td>
              <td class="tc">${escHtml(fmtDateShort(ln.checkIn))}</td>
              <td class="tc">${escHtml(fmtDateShort(ln.checkOut))}</td>
              <td class="tc num">${escHtml(ln.day || 1)}</td>
              <td class="tc num">${escHtml(ln.quantity || 1)}</td>
              <td class="tr num">${escHtml(fmtNum(ln.price, isIdr ? 0 : 2))}</td>
              <td class="tr num">${disc}</td>
              <td class="tr num"><strong>${escHtml(fmtNum(ln.lineTotal, isIdr ? 0 : 2))}</strong></td>
            </tr>`;
          }
          if (effCategory === "LA") {
            const per = ln.checkIn && ln.checkOut ? `${fmtDateShort(ln.checkIn)} - ${fmtDateShort(ln.checkOut)}` : fmtDateShort(ln.checkIn || invoice.invoiceDate);
            return `<tr${alt}>
              <td class="tc">${idx + 1}</td><td>${desc}</td>
              <td class="tc">${escHtml(per)}</td>
              <td class="tc num">${escHtml(ln.quantity || 1)}</td>
              <td class="tc">${escHtml(ln.unit || "Pax")}</td>
              <td class="tr num">${escHtml(fmtNum(ln.price, isIdr ? 0 : 2))}</td>
              <td class="tr num">${disc}</td>
              <td class="tr num"><strong>${escHtml(fmtNum(ln.lineTotal, isIdr ? 0 : 2))}</strong></td>
            </tr>`;
          }
          if (effCategory === "TICKET") {
            return `<tr${alt}>
              <td class="tc">${idx + 1}</td><td>${desc}</td>
              <td class="tc mono">${escHtml(ln.itemNo || invoice.hcnResvNumber || invoice.bookingReference || "-")}</td>
              <td class="tc">${escHtml(fmtDateShort(ln.checkIn || invoice.invoiceDate))}</td>
              <td class="tc num">${escHtml(ln.quantity || 1)}</td>
              <td class="tr num">${escHtml(fmtNum(ln.price, isIdr ? 0 : 2))}</td>
              <td class="tr num">${ln.discount ? escHtml(fmtNum(ln.discount, isIdr ? 0 : 2)) : "-"}</td>
              <td class="tr num"><strong>${escHtml(fmtNum(ln.lineTotal, isIdr ? 0 : 2))}</strong></td>
            </tr>`;
          }
          if (effCategory === "TRANSPORT") {
            return `<tr${alt}>
              <td class="tc">${idx + 1}</td><td>${desc}</td>
              <td class="tc">${escHtml(fmtDateShort(ln.checkIn || invoice.invoiceDate))}</td>
              <td class="tc num">${escHtml(ln.quantity || 1)}</td>
              <td class="tc">${escHtml(ln.day ? `${ln.day} Hari` : ln.unit || "Trip")}</td>
              <td class="tr num">${escHtml(fmtNum(ln.price, isIdr ? 0 : 2))}</td>
              <td class="tr num">${disc}</td>
              <td class="tr num"><strong>${escHtml(fmtNum(ln.lineTotal, isIdr ? 0 : 2))}</strong></td>
            </tr>`;
          }
          return `<tr${alt}>
            <td class="tc">${idx + 1}</td><td>${desc}</td>
            <td class="tc mono">${escHtml(ln.itemNo || invoice.hcnResvNumber || invoice.bookingReference || "-")}</td>
            <td class="tc num">${escHtml(ln.quantity || 1)}</td>
            <td class="tr num">${escHtml(fmtNum(ln.price, isIdr ? 0 : 2))}</td>
            <td class="tr num">${disc}</td>
            <td class="tr num"><strong>${escHtml(fmtNum(ln.lineTotal, isIdr ? 0 : 2))}</strong></td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="${colCount}" class="tc" style="color:#64748B;padding:12px;">Belum ada rincian layanan.</td></tr>`;

  const payHtml = historyRows.length
    ? `${historyRows
        .map(
          (r) => `<tr>
            <td>${escHtml(fmtDateShort(r.date))}</td>
            <td><strong>${escHtml(r.ref)}</strong></td>
            <td>${escHtml(r.method)}</td>
            <td class="tc"><span class="badge ${r.status.toUpperCase() === "LUNAS" || r.status.toUpperCase() === "VERIFIED" ? "b-ok" : "b-dp"}">${escHtml(r.status)}</span></td>
            <td class="tr num">${escHtml(fmtNum(r.amount, isIdr ? 0 : 2))}</td>
            <td class="tr num">${escHtml(r.amountIdr ? fmtNum(r.amountIdr, 0) : isIdr ? fmtNum(r.amount, 0) : "-")}</td>
          </tr>`
        )
        .join("")}
      <tr class="alt"><td colspan="4"><strong>Total Realisasi Pembayaran</strong></td><td class="tr num"><strong>${escHtml(fmtNum(historyTotal, isIdr ? 0 : 2))}</strong></td><td class="tr num"><strong>${escHtml(historyTotalIdr > 0 ? fmtNum(historyTotalIdr, 0) : isIdr ? fmtNum(historyTotal, 0) : "-")}</strong></td></tr>`
    : `<tr><td colspan="6" class="tc" style="color:#64748B;">Belum ada realisasi pembayaran.</td></tr>`;

  const xmlNs = options?.forWord
    ? ` xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"`
    : "";

  return `<!DOCTYPE html>
<html lang="id"${xmlNs}>
<head>
<meta charset="utf-8" />
<title>${escHtml(`${headingTitle} - ${documentNumber}`)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0; background: #fff; color: #1E293B;
    font-family: ${fontCss};
    font-size: ${density === "spacious" ? "9.5pt" : density === "standard" ? "9pt" : "8.4pt"}; line-height: 1.4;
    -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
  }
  .sheet { position: relative; width: 100%; max-width: 190mm; margin: 0 auto; }
  ${showWm ? `.wm { position: fixed; top: 45%; left: 50%; transform: translate(-50%,-50%) rotate(-32deg); font-size: 38pt; font-weight: 900; letter-spacing: 4px; color: ${primary}; opacity: ${Math.max(0.04, Math.min(0.25, ds?.watermarkOpacity ?? 0.08))}; border: 4px solid ${primary}; padding: 8px 24px; border-radius: 10px; white-space: nowrap; z-index: 0; }` : ""}
  .header {
    display: table; width: 100%; background: #F8FAFC;
    border-top: 4px solid ${accent}; border-bottom: 2px solid ${primary};
    border-radius: 8px 8px 0 0; padding: 12px 15px; break-inside: avoid;
  }
  .h-left { display: table-cell; vertical-align: middle; width: 27%; }
  .h-mid { display: table-cell; vertical-align: middle; width: 55%; font-size: 7.4pt; color: #475569; padding-right: 10px; }
  .h-right { display: table-cell; vertical-align: middle; text-align: right; width: 18%; }
  .inv-title { font-size: 16pt; font-weight: 900; color: ${primary}; line-height: 1.05; }
  .logo-box { display: inline-block; width: 52px; height: 52px; background: ${primary}; border: 2px solid ${accent}; border-radius: 8px; color: #fff; text-align: center; line-height: 48px; font-weight: 900; font-size: 14pt; }
  .meta { display: table; width: 100%; border-bottom: 1px solid #E2E8F0; padding: 10px 0; break-inside: avoid; }
  .m-col { display: table-cell; vertical-align: top; padding: 0 8px; font-size: 7.8pt; }
  .m-1 { width: 36%; border-left: 3px solid ${primary}; }
  .m-2 { width: 33%; border-left: 3px solid ${accent}; }
  .m-3 { width: 31%; background: ${isLunas ? "#F0FDF4" : "#FFF7ED"}; border: 1px solid ${isLunas ? "#BBF7D0" : "#FED7AA"}; border-left: 3px solid ${isLunas ? "#16A34A" : accent}; border-radius: 6px; padding: 7px 9px; }
  table.main { width: 100%; border-collapse: separate; border-spacing: 0; margin: 10px 0; break-inside: avoid; }
  table.main thead th { background: ${primary}; color: #fff; font-size: 7.2pt; font-weight: 700; text-transform: uppercase; padding: ${density === "spacious" ? "7px 6px" : "5.5px 5px"}; border: none; }
  table.main thead th:first-child { border-top-left-radius: 8px; border-bottom-left-radius: 8px; }
  table.main thead th:last-child { border-top-right-radius: 8px; border-bottom-right-radius: 8px; }
  table.main tbody td { padding: ${density === "spacious" ? "7px 6px" : "5.5px 5px"}; font-size: 7.8pt; border: none; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
  table.main tbody tr.alt td { background: #F8FAFC; }
  .sub { font-size: 6.9pt; color: #64748B; margin-top: 1px; }
  .tc { text-align: center; } .tr { text-align: right; } .tl { text-align: left; }
  .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mono { font-family: ui-monospace, monospace; }
  .split { display: table; width: 100%; margin: 8px 0 10px; break-inside: avoid; }
  .s-left { display: table-cell; width: 57%; vertical-align: top; padding-right: 12px; }
  .s-right { display: table-cell; width: 43%; vertical-align: top; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 9px 11px; font-size: 8pt; }
  .terbilang { background: #FFF7ED; border-left: 3px solid ${accent}; padding: 5px 8px; font-size: 7.8pt; font-style: italic; font-weight: 700; margin: 6px 0; }
  table.pay { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 7pt; }
  table.pay thead th { background: #334155; color: #fff; padding: 4px 5px; border: none; }
  table.pay thead th:first-child { border-top-left-radius: 6px; border-bottom-left-radius: 6px; }
  table.pay thead th:last-child { border-top-right-radius: 6px; border-bottom-right-radius: 6px; }
  table.pay tbody td { padding: 4px 5px; border-bottom: 1px solid #E2E8F0; }
  .badge { display: inline-block; padding: 1px 5px; border-radius: 999px; font-size: 6.5pt; font-weight: 800; }
  .b-ok { background: #DCFCE7; color: #166534; }
  .b-dp { background: #FFF7ED; color: #C2410C; }
  .footer { display: table; width: 100%; background: #F8FAFC; border-top: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 13px; break-inside: avoid; }
  .f-left { display: table-cell; width: 56%; vertical-align: top; font-size: 7pt; color: #475569; padding-right: 12px; }
  .f-right { display: table-cell; width: 44%; vertical-align: top; font-size: 7.2pt; }
  .bank { background: #fff; border: 1px solid #E2E8F0; border-left: 3px solid ${primary}; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; }
  .bottom { display: table; width: 100%; border-top: 1px solid #E2E8F0; margin-top: 7px; padding-top: 5px; font-size: 6.9pt; color: #64748B; }
  .bottom-r { display: table-cell; text-align: right; }
</style>
</head>
<body>
<div class="sheet">
  ${showWm ? `<div class="wm">${escHtml(wmLabel)}</div>` : ""}
  <div class="header">
    <div class="h-left">
      <div class="inv-title">${escHtml(headingTitle)}</div>
      <div style="margin-top:4px;">
        <span class="badge ${isLunas ? "b-ok" : "b-dp"}">${isLunas ? "LUNAS / PAID" : paid > 0 ? "DP / PARTIAL" : "TAGIHAN AKTIF"}</span>
        <span class="mono" style="font-size:7.6pt;font-weight:700;color:#475569;margin-left:4px;">${escHtml(documentNumber)}</span>
      </div>
    </div>
    <div class="h-mid">
      <div style="font-size:6.8pt;font-weight:800;color:#F97316;text-transform:uppercase;">Diterbitkan Oleh (Billed By)</div>
      <div style="font-size:9.5pt;font-weight:800;color:#0F172A;">${escHtml(invoice.sellerLegalName || DEFAULT_TAMIMA_ENTITY.legalName)}</div>
      <div>${escHtml(DEFAULT_TAMIMA_ENTITY.tagline)}</div>
      <div>${escHtml(DEFAULT_TAMIMA_ENTITY.address)}</div>
      <div>Telp: ${escHtml(DEFAULT_TAMIMA_ENTITY.phone)} | Email: ${escHtml(DEFAULT_TAMIMA_ENTITY.email)}</div>
      <div>NPWP: ${escHtml(invoice.sellerTaxNumber || DEFAULT_TAMIMA_ENTITY.npwp)} | ${escHtml(DEFAULT_TAMIMA_ENTITY.skKemenag)}</div>
    </div>
    <div class="h-right">
      ${invoice.logoData ? `<img src="${escHtml(invoice.logoData)}" style="max-height:48px;max-width:100px;" />` : `<div class="logo-box">TM</div>`}
    </div>
  </div>

  <div class="meta">
    <div class="m-col m-1">
      <div style="font-size:6.8pt;font-weight:800;color:#64748B;text-transform:uppercase;">Tagihan Kepada (Billed To)</div>
      <div style="font-size:9pt;font-weight:800;color:#0F172A;">${escHtml(invoice.customerCompany || invoice.billToName || invoice.customerName || "-")}</div>
      <div>${escHtml(invoice.billToAddress || invoice.customerCity || "-")}</div>
      ${invoice.customerName ? `<div>PIC: <strong>${escHtml(invoice.customerName)}</strong></div>` : ""}
      ${invoice.billToTaxNumber ? `<div>NPWP: ${escHtml(invoice.billToTaxNumber)}</div>` : ""}
    </div>
    <div class="m-col m-2">
      <div style="font-size:6.8pt;font-weight:800;color:#64748B;text-transform:uppercase;">Rincian Faktur</div>
      <div>No. Invoice: <strong class="mono">${escHtml(documentNumber)}</strong></div>
      <div>Tgl Terbit: <strong>${escHtml(fmtDateShort(invoice.invoiceDate))}</strong></div>
      <div>Jatuh Tempo: <strong style="color:#C2410C;">${escHtml(fmtDateShort(invoice.dueDate))}</strong></div>
      <div>Ref Booking / PO: <strong class="mono">${escHtml(invoice.bookingReference || invoice.poNumber || "-")}</strong></div>
      ${invoice.hcnResvNumber ? `<div>Kode Tour / HCN: <strong class="mono">${escHtml(invoice.hcnResvNumber)}</strong></div>` : ""}
    </div>
    <div class="m-col m-3">
      <div style="font-size:6.8pt;font-weight:800;color:#64748B;text-transform:uppercase;">Ringkasan Pembayaran</div>
      <div>Total Terbayar: <strong class="num">${escHtml(fmtMoney(paid, cur))}</strong></div>
      <hr style="border:none;border-top:1px solid ${isLunas ? "#BBF7D0" : "#FED7AA"};margin:4px 0;" />
      <div style="font-size:6.8pt;font-weight:700;color:${isLunas ? "#166534" : "#9A3412"};">${isLunas ? "STATUS" : "SISA TAGIHAN"}</div>
      <div style="font-size:12pt;font-weight:900;color:${isLunas ? "#16A34A" : "#F97316"};" class="num">${isLunas ? "LUNAS" : escHtml(fmtMoney(remaining, cur))}</div>
    </div>
  </div>

  <div style="font-size:7.4pt;font-weight:800;color:#0F172A;text-transform:uppercase;margin-top:8px;">Rincian Layanan — <span style="color:#F97316;">${escHtml(CATEGORY_LABELS[effCategory])}</span></div>
  <table class="main"><thead>${theadHtml}</thead><tbody>${rowsHtml}</tbody></table>

  <div class="split">
    <div class="s-left">
      <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:5px 8px;font-size:7.3pt;">
        <strong>Wilayah:</strong> ${escHtml(options?.serviceRegion || "Indonesia / Saudi Arabia")} &nbsp;|&nbsp;
        <strong>Mata Uang:</strong> ${escHtml(cur)}
        ${!isIdr && fxRate > 0 ? ` &nbsp;|&nbsp; <strong>Kurs:</strong> 1 ${escHtml(cur)} = IDR ${escHtml(fmtNum(fxRate, 0))}` : ""}
      </div>
      <div class="terbilang"># ${escHtml(terbilangText)} #</div>
      <div style="font-size:7pt;font-weight:800;color:#334155;text-transform:uppercase;margin-bottom:3px;">Riwayat Realisasi Kas &amp; Pembayaran</div>
      <table class="pay">
        <thead><tr><th class="tl">Tanggal</th><th class="tl">Tahap / Ref</th><th class="tl">Metode</th><th class="tc">Status</th><th class="tr">Nominal (${escHtml(cur)})</th><th class="tr">Setara IDR</th></tr></thead>
        <tbody>${payHtml}</tbody>
      </table>
    </div>
    <div class="s-right">
      <div style="font-size:7pt;font-weight:800;color:#64748B;text-transform:uppercase;margin-bottom:5px;">Ringkasan Finansial</div>
      <div style="display:flex;justify-content:space-between;margin-bottom:3px;"><span>Sub Total (Gross)</span><strong class="num">${escHtml(fmtMoney(subtotal, cur))}</strong></div>
      ${discount > 0 ? `<div style="display:flex;justify-content:space-between;color:#B91C1C;margin-bottom:3px;"><span>Diskon</span><strong class="num">- ${escHtml(fmtMoney(discount, cur))}</strong></div>` : ""}
      ${adminFee > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:3px;"><span>Biaya Admin / Fee</span><strong class="num">${escHtml(fmtMoney(adminFee, cur))}</strong></div>` : ""}
      ${taxAmount > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:3px;"><span>PPN / Pajak (${escHtml(taxRate || 1.1)}%)</span><strong class="num">${escHtml(fmtMoney(taxAmount, cur))}</strong></div>` : ""}
      <hr style="border:none;border-top:1px solid #CBD5E1;margin:6px 0;" />
      <div style="display:flex;justify-content:space-between;align-items:baseline;"><strong>TOTAL TAGIHAN</strong><strong style="font-size:12pt;color:#0F172A;" class="num">${escHtml(fmtMoney(total, cur))}</strong></div>
      <div style="display:flex;justify-content:space-between;margin-top:6px;padding-top:5px;border-top:1px dashed #CBD5E1;color:${isLunas ? "#166534" : "#9A3412"};"><strong>${isLunas ? "STATUS" : "SISA TAGIHAN"}</strong><strong class="num" style="color:${isLunas ? "#16A34A" : "#F97316"};">${escHtml(fmtMoney(remaining, cur))}</strong></div>
    </div>
  </div>

  <div class="footer">
    <div class="f-left">
      <strong style="color:#0F172A;text-transform:uppercase;">Syarat &amp; Ketentuan Pembayaran</strong>
      <ol style="margin:3px 0 0;padding-left:14px;">${displayTerms.slice(0, 6).map((t) => `<li>${escHtml(t)}</li>`).join("")}</ol>
      ${invoice.notes ? `<div style="margin-top:5px;"><strong>Catatan:</strong> ${escHtml(invoice.notes)}</div>` : ""}
    </div>
    <div class="f-right">
      <div class="bank">
        <div style="font-size:6.5pt;font-weight:800;color:#F97316;text-transform:uppercase;">Detail Rekening Resmi</div>
        <div><strong>${escHtml(invoice.bankAccountName || DEFAULT_TAMIMA_ENTITY.bankAccountName)}</strong></div>
        <div>${escHtml(invoice.bankName || DEFAULT_TAMIMA_ENTITY.bankName)}</div>
        <div class="mono" style="font-size:9.2pt;font-weight:900;color:#0F172A;">${escHtml(invoice.bankAccountNumber || DEFAULT_TAMIMA_ENTITY.bankAccountNumber)}</div>
      </div>
      <div style="text-align:right;margin-top:8px;">
        <div style="font-size:6.8pt;color:#64748B;">Disetujui Oleh,</div>
        <div style="height:24px;"></div>
        <div style="font-weight:900;color:#0F172A;border-top:1px solid #94A3B8;display:inline-block;padding:2px 0 0 18px;">${escHtml(invoice.signerName || DEFAULT_TAMIMA_ENTITY.directorName)}</div>
        <div style="font-size:6.6pt;color:#64748B;">${escHtml(invoice.signerRole || DEFAULT_TAMIMA_ENTITY.directorRole)}</div>
      </div>
    </div>
  </div>

  <div class="bottom">
    <div style="display:table-cell;">Untuk pertanyaan, hubungi <strong>${escHtml(DEFAULT_TAMIMA_ENTITY.email)}</strong> atau <strong>0811-363838-115</strong></div>
    <div class="bottom-r">Halaman 1 dari 1 — Ukuran Cetak A4 Standard</div>
  </div>
</div>
</body>
</html>`;
}

/* ==========================================================================
   STANDALONE BUILDER MODAL (PASTE JSON / PICK CATEGORY / PRINT & DOWNLOAD)
   ========================================================================== */

function makeSampleInvoice(category: ModernInvoiceCategory): {
  docNumber: string;
  invoice: InvoiceSnapshot;
  payments: ModernPaymentHistoryRow[];
} {
  const baseDate = new Date().toISOString().slice(0, 10);
  const due = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const mk = (partial: Partial<InvoiceSnapshot>): InvoiceSnapshot => ({
    invoiceDate: baseDate,
    dueDate: due,
    currency: "SAR",
    poNumber: "",
    refPo: "",
    customerName: "Bpk. Ahmad Fauzi",
    customerCompany: "PT. ALFATH PUTRA UTAMA",
    customerCity: "Surabaya, Jawa Timur",
    customerPoNote: "",
    sellerName: DEFAULT_TAMIMA_ENTITY.legalName,
    sellerLegalName: DEFAULT_TAMIMA_ENTITY.legalName,
    sellerRegistrationNumber: DEFAULT_TAMIMA_ENTITY.skKemenag,
    sellerTaxNumber: DEFAULT_TAMIMA_ENTITY.npwp,
    sellerAddress: "JogloSemar Building, Jl. Magelang No. KM.7 LOT A3",
    sellerCity: "Sleman, D.I. Yogyakarta",
    sellerCountry: "Indonesia",
    sellerPostalCode: "55285",
    sellerEmail: DEFAULT_TAMIMA_ENTITY.email,
    sellerPhone: DEFAULT_TAMIMA_ENTITY.phone,
    sellerFax: "",
    sellerWebsite: "",
    bankName: DEFAULT_TAMIMA_ENTITY.bankName,
    bankAccountName: DEFAULT_TAMIMA_ENTITY.bankAccountName,
    bankAccountNumber: DEFAULT_TAMIMA_ENTITY.bankAccountNumber,
    iban: "",
    billToName: "PT. ALFATH PUTRA UTAMA",
    billToAddress: "Surabaya, Jawa Timur",
    billToEmail: "operasional@alfath.co.id",
    billToTaxNumber: "",
    bookingReference: "BK-TM-2026-0088",
    hcnResvNumber: "HCN-889210",
    service: CATEGORY_LABELS[category],
    lineItems: [],
    subtotal: 0,
    discount: 0,
    taxRate: 0,
    taxAmount: 0,
    total: 0,
    fxPair: "SAR",
    fxRate: 4250,
    deposit: 0,
    remaining: 0,
    amountForeign: 0,
    amountIdr: 0,
    productDetail: "",
    terms: DEFAULT_MODERN_TERMS.join("\n"),
    notes: "Mohon lampirkan bukti transfer kepada tim finance Tamima.",
    importantNotice: "",
    terbilang: "",
    preparedBy: "Finance Tamima",
    approvedBy: DEFAULT_TAMIMA_ENTITY.directorName,
    receivedBy: "",
    invoiceFooter: "",
    signerName: DEFAULT_TAMIMA_ENTITY.directorName,
    signerRole: DEFAULT_TAMIMA_ENTITY.directorRole,
    ...partial,
  });

  if (category === "HOTEL") {
    const subtotal = 25000;
    return {
      docNumber: "INV-HTL-2026-0088",
      invoice: mk({
        lineItems: [
          {
            itemNo: "HTL-1",
            description: "Hotel Pullman Zamzam Makkah — Quad Room\nMakkah · Fullboard (FB) · ETA 14.00 / ETD 12.00",
            quantity: 5,
            unit: "Kamar",
            checkIn: "2026-08-25",
            checkOut: "2026-08-30",
            day: 5,
            price: 1000,
            discount: 0,
            lineTotal: 25000,
          },
        ],
        subtotal,
        total: subtotal,
        deposit: 10000,
        remaining: 15000,
        amountForeign: subtotal,
        amountIdr: subtotal * 4250,
      }),
      payments: [
        {
          date: baseDate,
          ref: "DP 40% Transfer Mandiri",
          method: "Transfer Bank",
          status: "DP",
          amount: 10000,
          amountIdr: 42500000,
        },
      ],
    };
  }
  if (category === "LA") {
    const subtotal = 72500;
    return {
      docNumber: "INV-LA-2026-0041",
      invoice: mk({
        lineItems: [
          {
            itemNo: "LA-1",
            description: "Paket Land Arrangement Umroh 13 Hari\nHotel Madinah & Makkah, Bus AC, Ziarah, Muthawwif & Handling",
            quantity: 25,
            unit: "Pax",
            checkIn: "2026-08-19",
            checkOut: "2026-08-30",
            day: 13,
            price: 2900,
            discount: 0,
            lineTotal: 72500,
            ignoreDayMultiplier: true,
          },
        ],
        subtotal,
        total: subtotal,
        deposit: 72500,
        remaining: 0,
        amountForeign: subtotal,
        amountIdr: subtotal * 4250,
      }),
      payments: [
        {
          date: baseDate,
          ref: "Pelunasan Full Payment",
          method: "Transfer Bank",
          status: "LUNAS",
          amount: 72500,
          amountIdr: 72500 * 4250,
        },
      ],
    };
  }
  if (category === "TICKET") {
    const subtotal = 13500;
    return {
      docNumber: "INV-HHR-2026-0112",
      invoice: mk({
        lineItems: [
          {
            itemNo: "HHR-8X92K",
            description: "Kereta Cepat Haramain: Madinah → Makkah (Economy)\nDirect High Speed Rail · Seat Reservation Included",
            quantity: 45,
            unit: "Pax",
            checkIn: "2026-08-25",
            checkOut: "2026-08-25",
            day: 1,
            price: 300,
            discount: 0,
            lineTotal: 13500,
            ignoreDayMultiplier: true,
          },
        ],
        subtotal,
        total: subtotal,
        deposit: 5000,
        remaining: 8500,
        amountForeign: subtotal,
        amountIdr: subtotal * 4250,
      }),
      payments: [
        {
          date: baseDate,
          ref: "DP Tiket HHR",
          method: "Transfer Bank",
          status: "DP",
          amount: 5000,
          amountIdr: 5000 * 4250,
        },
      ],
    };
  }
  if (category === "TRANSPORT") {
    const subtotal = 6000;
    return {
      docNumber: "INV-BUS-2026-0029",
      invoice: mk({
        lineItems: [
          {
            itemNo: "BUS-VIP",
            description: "Sewa Bus AC Pariwisata 49 Seat (JED–MED–MAK–JED)\nTermasuk driver, BBM, parkir bandara & tol",
            quantity: 1,
            unit: "Unit",
            checkIn: "2026-08-19",
            checkOut: "2026-08-30",
            day: 12,
            price: 6000,
            discount: 0,
            lineTotal: 6000,
            ignoreDayMultiplier: true,
          },
        ],
        subtotal,
        total: subtotal,
        deposit: 0,
        remaining: 6000,
        amountForeign: subtotal,
        amountIdr: subtotal * 4250,
      }),
      payments: [],
    };
  }
  const subtotal = 4250;
  return {
    docNumber: "INV-VSA-2026-0077",
    invoice: mk({
      currency: "USD",
      fxPair: "USD",
      fxRate: 16200,
      lineItems: [
        {
          itemNo: "GRP-SYAWAL",
          description: "Pengurusan Visa Umroh & Asuransi Perjalanan\nInclude Tasreh Raudhah (sesuai kuota Nusuk)",
          quantity: 25,
          unit: "Pax",
          checkIn: "2026-08-19",
          checkOut: "2026-08-30",
          day: 1,
          price: 170,
          discount: 0,
          lineTotal: 4250,
          ignoreDayMultiplier: true,
        },
      ],
      subtotal,
      total: subtotal,
      deposit: 2000,
      remaining: 2250,
      amountForeign: subtotal,
      amountIdr: subtotal * 16200,
    }),
    payments: [
      {
        date: baseDate,
        ref: "DP Visa 25 Pax",
        method: "Transfer Bank",
        status: "DP",
        amount: 2000,
        amountIdr: 2000 * 16200,
      },
    ],
  };
}

export function ModernInvoiceBuilderModal({
  onClose,
  onToast,
}: {
  onClose: () => void;
  onToast?: (msg: string) => void;
}) {
  const [category, setCategory] = useState<ModernInvoiceCategory>("HOTEL");
  const [titleMode, setTitleMode] = useState<ModernInvoiceTitleMode>("COMMERCIAL INVOICE");
  const initial = useMemo(() => makeSampleInvoice("HOTEL"), []);
  const [docNumber, setDocNumber] = useState(initial.docNumber);
  const [invoice, setInvoice] = useState<InvoiceSnapshot>(initial.invoice);
  const [payments, setPayments] = useState<ModernPaymentHistoryRow[]>(initial.payments);
  const [jsonInput, setJsonInput] = useState("");
  const [showJsonPaste, setShowJsonPaste] = useState(false);

  const loadSample = (cat: ModernInvoiceCategory) => {
    const sample = makeSampleInvoice(cat);
    setCategory(cat);
    setDocNumber(sample.docNumber);
    setInvoice(sample.invoice);
    setPayments(sample.payments);
  };

  const applyJsonData = () => {
    try {
      const parsed = JSON.parse(jsonInput) as Partial<InvoiceSnapshot> & {
        documentNumber?: string;
        payments?: ModernPaymentHistoryRow[];
      };
      if (parsed.documentNumber) setDocNumber(String(parsed.documentNumber));
      if (Array.isArray(parsed.payments)) setPayments(parsed.payments);
      setInvoice((prev) => ({
        ...prev,
        ...parsed,
        lineItems: Array.isArray(parsed.lineItems) ? parsed.lineItems : prev.lineItems,
      }));
      setShowJsonPaste(false);
      setJsonInput("");
      onToast?.("Data transaksi JSON berhasil diterapkan ke template A4.");
    } catch {
      onToast?.("Format JSON tidak valid. Pastikan sintaks JSON benar.");
    }
  };

  const handlePrint = () => {
    const html = buildModernInvoiceStandaloneHtml(invoice, docNumber, {
      category,
      titleMode,
      paymentHistory: payments,
    });
    if (!printHtmlDocument(html)) {
      downloadStandaloneHtml(html, `${titleMode}-${docNumber}`);
      onToast?.("Print iframe diblokir — file HTML siap cetak A4 diunduh.");
    }
  };

  const handleDownload = (fmt: "html" | "doc") => {
    const html = buildModernInvoiceStandaloneHtml(invoice, docNumber, {
      category,
      titleMode,
      paymentHistory: payments,
      forWord: fmt === "doc",
    });
    if (fmt === "doc") {
      downloadWordDoc(html, `${titleMode}-${docNumber}`);
      onToast?.(`File Word (.doc) ${docNumber} berhasil diunduh.`);
    } else {
      downloadStandaloneHtml(html, `${titleMode}-${docNumber}`);
      onToast?.(`File HTML siap cetak PDF (.html) ${docNumber} berhasil diunduh.`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-950/60 p-2 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(92vh,900px)] w-[min(1260px,97vw)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#0F172A] px-4 py-2.5 text-white">
          <div className="min-w-0">
            <div className="text-[10px] font-bold tracking-wider text-orange-400 uppercase">
              Template Resmi A4 Fit 1 Halaman · PT. TAMIMA JAYA WISATA
            </div>
            <h3 className="truncate text-sm font-extrabold">
              Commercial Invoice / Bukti Transaksi Pembayaran Sah
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowJsonPaste((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/25 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20"
            >
              <ClipboardPaste size={13} />
              <span>Tempel JSON</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownload("doc")}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/25 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20"
            >
              <FileDown size={13} />
              <span>.DOC</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownload("html")}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/25 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20"
            >
              <Download size={13} />
              <span>.HTML</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#F97316] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-orange-600"
            >
              <Printer size={13} />
              <span>Print / PDF A4</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-white/20 bg-white/10 text-white hover:bg-white/20"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Category & Title Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 font-bold text-slate-600">Kategori:</span>
            {(["HOTEL", "LA", "TICKET", "TRANSPORT", "HANDLING"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => loadSample(cat)}
                className={`cursor-pointer rounded-md border px-2 py-1 text-[10.5px] font-bold transition ${
                  category === cat
                    ? "border-[#0F172A] bg-[#0F172A] text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                {cat === "LA" ? "LA / Group" : cat === "TICKET" ? "Tiket / HHR" : cat === "HANDLING" ? "Handling / Visa" : cat === "TRANSPORT" ? "Armada / Bus" : "Hotel"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={titleMode}
              onChange={(e) => setTitleMode(e.target.value as ModernInvoiceTitleMode)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-[#0F172A]"
            >
              <option value="INVOICE">INVOICE</option>
              <option value="COMMERCIAL INVOICE">COMMERCIAL INVOICE</option>
              <option value="OFFICIAL RECEIPT">OFFICIAL RECEIPT</option>
            </select>
            <button
              type="button"
              onClick={() => loadSample(category)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100"
              title="Muat ulang contoh data"
            >
              <RotateCcw size={11} /> Reset Contoh
            </button>
          </div>
        </div>

        {/* Optional JSON Paste Panel */}
        {showJsonPaste && (
          <div className="border-b border-orange-200 bg-orange-50/70 px-4 py-2.5">
            <div className="mb-1 text-[11px] font-bold text-orange-900">
              Tempel Data Transaksi JSON (mendukung field `documentNumber`, `customerCompany`, `currency`, `fxRate`, `lineItems`, `subtotal`, `discount`, `adminFeeAmount`, `taxAmount`, `total`, `deposit`, `remaining`, `payments`, `notes`)
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <textarea
                rows={3}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='{"documentNumber":"INV-2026-009","customerCompany":"PT. CONTOH TRAVEL","currency":"SAR","total":25000,"deposit":10000,"remaining":15000}'
                className="flex-1 rounded-md border border-orange-300 bg-white p-2 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={applyJsonData}
                className="cursor-pointer rounded-md bg-[#0F172A] px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 sm:self-end"
              >
                Terapkan Data
              </button>
            </div>
          </div>
        )}

        {/* Live A4 Paper Canvas */}
        <div className="flex-1 overflow-auto bg-slate-200/80 p-4 sm:p-6">
          <div className="mx-auto max-w-[210mm] rounded-sm bg-white p-4 shadow-xl sm:p-5">
            <ModernCommercialInvoicePaper
              invoice={invoice}
              documentNumber={docNumber}
              category={category}
              titleMode={titleMode}
              paymentHistory={payments}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
