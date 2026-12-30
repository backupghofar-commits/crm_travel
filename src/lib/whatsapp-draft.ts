import {
  sanitizeExternalText,
  stripInternalSystemTags,
  stripServiceCompositionAndPrice,
} from "@/lib/calc";
import type {
  CashReceiptSnapshot,
  ConfirmationLetterSnapshot,
  InvoiceSnapshot,
  ReservationVoucherSnapshot,
} from "@/lib/invoice";
import type {
  StatementFilterState,
  StatementSummary,
} from "@/lib/statement-calc";

export type WhatsAppDraftTone = "formal" | "ringkas" | "ramah";
export type WhatsAppDraftAudience = "CLIENT" | "VENDOR" | "INTERNAL";

export type WhatsAppDraftDocType =
  | "INVOICE"
  | "CL"
  | "RECEIPT"
  | "VOUCHER"
  | "STATEMENT"
  | "PNL"
  | "BATCH_BOOKING"
  | "FEE_LEDGER"
  | "ACCOUNTING_REPORT"
  | "HHR_TICKET"
  | "MANIFEST"
  | "GENERIC";

export interface WhatsAppSummaryLine {
  label: string;
  value: string;
}

export interface WhatsAppDraftContext {
  docType: WhatsAppDraftDocType;
  docTitle: string;
  docNumber?: string;
  docDate?: string;
  bookingRef?: string;
  recipientName?: string;
  recipientPhone?: string;
  companyName?: string;
  audience: WhatsAppDraftAudience;
  summaryLines: WhatsAppSummaryLine[];
  notes?: string;
  closingHint?: string;
  forbiddenNames?: string[];
}

const NON_INTERNAL_CONFIDENTIAL_RE =
  /\b(?:hpp|harga\s*(?:pokok|beli|modal|dasar|netto)|modal|cost(?:\s*(?:price|rate|base|sheet|breakdown))?|buying\s*rate|profit(?:\s*[\/&]\s*loss)?|loss|margin(?:\s*(?:kotor|bersih))?|markup|mark-up|laba(?:\s*(?:\/|\s|&)?\s*(?:rugi|kotor|bersih))?|rugi|p\s*&\s*l|pnl|gross\s*(?:profit|margin)|net\s*(?:profit|margin)|coa\b|jurnal|journal|jrn-[a-z0-9-]+|pout-[a-z0-9-]+|cadm-[a-z0-9-]+|5910|5920|4310)\b/i;

const CLIENT_FORBIDDEN_RE = /\b(?:vendor|supplier|mitra\s*vendor|remittance|adm\s*remittance)\b/i;
const VENDOR_FORBIDDEN_RE = /\b(?:harga\s*jual|selling(?:\s*price)?)\b/i;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fmtMoney(amount: number | null | undefined, currency = "IDR"): string {
  const numVal = Number(amount ?? 0);
  if (!Number.isFinite(numVal)) return `${currency} 0`;
  const cur = String(currency || "IDR").toUpperCase();
  if (cur === "IDR") {
    return `Rp ${Math.round(numVal).toLocaleString("id-ID")}`;
  }
  return `${cur} ${numVal.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtDateShort(raw?: string | null): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function sanitizeWaText(
  raw: string | null | undefined,
  audience: WhatsAppDraftAudience,
  forbiddenNames?: string[],
  maxLen = 140
): string {
  const src = String(raw ?? "").replace(/\r?\n+/g, " ").trim();
  if (!src) return "";
  if (audience === "INTERNAL") {
    return src.length > maxLen ? `${src.slice(0, maxLen - 1).trim()}…` : src;
  }

  let s = stripInternalSystemTags(src);
  for (const name of forbiddenNames || []) {
    const t = String(name || "").trim();
    if (t.length >= 3) {
      s = s.replace(new RegExp(escapeRegExp(t), "gi"), " ");
    }
  }

  // Filter out confidential segments if separated by | ; ·
  const segs = s
    .split(/\s*(?:\||;|·)\s*/)
    .map((x) => x.trim())
    .filter((x) => {
      if (!x) return false;
      if (NON_INTERNAL_CONFIDENTIAL_RE.test(x)) return false;
      if (audience === "CLIENT" && CLIENT_FORBIDDEN_RE.test(x)) return false;
      if (audience === "VENDOR" && VENDOR_FORBIDDEN_RE.test(x)) return false;
      return true;
    });

  const targetAudience = audience === "CLIENT" ? "AGENT" : "VENDOR";
  let out = segs.length > 0 ? sanitizeExternalText(segs.join(" · "), targetAudience) : "";
  out = out.replace(/\s{2,}/g, " ").trim();

  if (
    !out ||
    NON_INTERNAL_CONFIDENTIAL_RE.test(out) ||
    (audience === "CLIENT" && CLIENT_FORBIDDEN_RE.test(out)) ||
    (audience === "VENDOR" && VENDOR_FORBIDDEN_RE.test(out))
  ) {
    return "";
  }
  return out.length > maxLen ? `${out.slice(0, maxLen - 1).trim()}…` : out;
}

/**
 * Normalizes a phone number into digits suitable for https://wa.me/{digits}.
 * Indonesian local numbers starting with "0" are normalized to "62...".
 */
export function normalizeWhatsAppPhone(raw?: string | null): string {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

/**
 * Builds a WhatsApp-friendly URL using either wa.me/{phone} or api.whatsapp.com/send.
 */
export function buildWhatsAppShareUrl(message: string, rawPhone?: string | null): string {
  const encoded = encodeURIComponent(message || "");
  const phone = normalizeWhatsAppPhone(rawPhone);
  if (phone && phone.length >= 8) {
    return `https://wa.me/${phone}?text=${encoded}`;
  }
  return `https://api.whatsapp.com/send?text=${encoded}`;
}

export function getWhatsAppAudienceLabel(audience: WhatsAppDraftAudience): string {
  if (audience === "CLIENT") return "Eksternal · Client / Agent (Aman)";
  if (audience === "VENDOR") return "Eksternal · Vendor / Mitra (Aman)";
  return "Internal Perusahaan";
}

/**
 * Generates a ready-to-paste WhatsApp cover message with document info and concise summary.
 * Respects audience confidentiality rules for non-internal documents.
 */
export function buildWhatsAppDraftMessage(
  ctx: WhatsAppDraftContext,
  tone: WhatsAppDraftTone = "formal"
): string {
  const company = sanitizeWaText(ctx.companyName, "INTERNAL", undefined, 80) || "TAMIMA";
  const recipient = sanitizeWaText(ctx.recipientName, ctx.audience, ctx.forbiddenNames, 60);
  const title = sanitizeWaText(ctx.docTitle, ctx.audience, ctx.forbiddenNames, 90) || "Dokumen";
  const docNum = sanitizeWaText(ctx.docNumber, ctx.audience, ctx.forbiddenNames, 50);
  const docDate = fmtDateShort(ctx.docDate);
  const bookingRef = sanitizeWaText(ctx.bookingRef, ctx.audience, ctx.forbiddenNames, 40);

  const safeSummaryLines: WhatsAppSummaryLine[] = [];
  for (const line of ctx.summaryLines || []) {
    const cleanLabel = sanitizeWaText(line.label, ctx.audience, ctx.forbiddenNames, 45);
    const cleanValue = sanitizeWaText(line.value, ctx.audience, ctx.forbiddenNames, 100);
    if (!cleanLabel || !cleanValue) continue;
    safeSummaryLines.push({ label: cleanLabel, value: cleanValue });
  }

  const safeNote = sanitizeWaText(ctx.notes, ctx.audience, ctx.forbiddenNames, 180);
  const safeClosingHint = sanitizeWaText(ctx.closingHint, ctx.audience, ctx.forbiddenNames, 140);

  const recipientAddr = recipient ? `Bapak/Ibu *${recipient}*` : ctx.audience === "INTERNAL" ? "Tim" : "Bapak/Ibu";
  const targetShort = recipient ? `*${recipient}*` : ctx.audience === "INTERNAL" ? "Tim" : "Bapak/Ibu";

  let greeting = "";
  let intro = "";
  let closing = "";

  if (tone === "ringkas") {
    greeting = recipient ? `Halo ${targetShort},` : `Halo,`;
    intro = `Berikut kami kirimkan dokumen *${title}*${docNum ? ` (${docNum})` : ""}.`;
    closing = safeClosingHint || "Mohon dicek kembali. Terima kasih.";
  } else if (tone === "ramah") {
    greeting = `Assalamu'alaikum / Halo ${recipientAddr}, semoga selalu dalam keadaan sehat.`;
    intro = `Izin menyampaikan dokumen *${title}* dari *${company}* untuk memudahkan koordinasi kita.`;
    closing =
      safeClosingHint ||
      "Silakan dicek terlebih dahulu, jika ada hal yang perlu dikonfirmasi atau disesuaikan bisa langsung balas pesan ini ya. Terima kasih 🙏";
  } else {
    greeting = `Assalamu'alaikum Wr. Wb. / Salam hormat ${recipientAddr},`;
    intro = `Bersama pesan ini kami lampirkan dokumen *${title}* dari *${company}* sebagai informasi resmi.`;
    closing =
      safeClosingHint ||
      "Mohon berkenan memeriksa dokumen terlampir. Apabila terdapat pertanyaan atau membutuhkan konfirmasi lebih lanjut, silakan menghubungi kami.";
  }

  const docInfoLines: string[] = [];
  if (docNum) docInfoLines.push(`• No. Dokumen: *${docNum}*`);
  if (bookingRef) docInfoLines.push(`• Referensi: *${bookingRef}*`);
  if (docDate) docInfoLines.push(`• Tanggal: ${docDate}`);

  const blocks: string[] = [greeting, intro];

  if (docInfoLines.length > 0) {
    blocks.push(`*Informasi Dokumen:*\n${docInfoLines.join("\n")}`);
  }

  if (safeSummaryLines.length > 0) {
    const bulletBlock = safeSummaryLines.map((l) => `• ${l.label}: ${l.value}`).join("\n");
    blocks.push(`*Ringkasan Singkat:*\n${bulletBlock}`);
  }

  if (safeNote) {
    blocks.push(`_Catatan: ${safeNote}_`);
  }

  if (tone === "ringkas") {
    blocks.push(`${closing}\n— *${company}*`);
  } else {
    blocks.push(`${closing}\n\nSalam hormat,\n*${company}*`);
  }

  return blocks.join("\n\n").trim();
}

/* ==========================================================================
   DOCUMENT-SPECIFIC CONTEXT BUILDERS
   ========================================================================== */

export function buildInvoiceWhatsAppContext(
  invoice: InvoiceSnapshot,
  documentNumber?: string
): WhatsAppDraftContext {
  const cur = (invoice.fxPair || invoice.currency || "IDR").toUpperCase();
  const isIdr = cur === "IDR";
  const rate = Number(invoice.fxRate || invoice.manualExchangeRate || 1);
  const totalOrig = isIdr
    ? Number(invoice.total || invoice.amountIdr || 0)
    : Number(invoice.amountForeign || invoice.subtotal || 0) || (rate > 0 ? Number(invoice.total || 0) / rate : 0);
  const paidIdr = Number(invoice.deposit || 0);
  const paidOrig = isIdr ? paidIdr : rate > 0 ? Math.round((paidIdr / rate) * 100) / 100 : 0;
  const remOrig = Math.max(0, Math.round((totalOrig - paidOrig) * 100) / 100);

  const summaryLines: WhatsAppSummaryLine[] = [];
  if (invoice.service) {
    summaryLines.push({ label: "Layanan", value: stripServiceCompositionAndPrice(invoice.service) || invoice.service });
  }
  summaryLines.push({ label: "Total Tagihan", value: fmtMoney(totalOrig, cur) });
  if (paidOrig > 0) {
    summaryLines.push({ label: "Sudah Dibayar", value: fmtMoney(paidOrig, cur) });
  }
  summaryLines.push({
    label: remOrig <= 0 ? "Status" : "Sisa Tagihan",
    value: remOrig <= 0 ? "Lunas" : fmtMoney(remOrig, cur),
  });
  if (invoice.dueDate) {
    summaryLines.push({ label: "Jatuh Tempo", value: fmtDateShort(invoice.dueDate) });
  }
  if (invoice.bankName && invoice.bankAccountNumber) {
    summaryLines.push({
      label: "Rekening",
      value: `${invoice.bankName} ${invoice.bankAccountNumber}${invoice.bankAccountName ? ` a.n. ${invoice.bankAccountName}` : ""}`,
    });
  }

  return {
    docType: "INVOICE",
    docTitle: "Invoice / Faktur Tagihan",
    docNumber: documentNumber || `INV-${invoice.bookingReference || "DRAFT"}`,
    docDate: invoice.invoiceDate,
    bookingRef: invoice.bookingReference,
    recipientName: invoice.customerCompany || invoice.customerName || invoice.billToName,
    companyName: invoice.sellerName || invoice.sellerLegalName || "TAMIMA",
    audience: "CLIENT",
    summaryLines,
    closingHint:
      remOrig > 0
        ? "Mohon konfirmasi dan kirimkan bukti transfer setelah pembayaran dilakukan."
        : "Terima kasih atas pembayaran dan kerja samanya.",
  };
}

export function buildClWhatsAppContext(
  cl: ConfirmationLetterSnapshot,
  documentNumber?: string
): WhatsAppDraftContext {
  const cur = (cl.currency || "SAR").toUpperCase();
  const summaryLines: WhatsAppSummaryLine[] = [];
  if (cl.serviceType) summaryLines.push({ label: "Layanan", value: cl.serviceType });
  if (cl.groupName) {
    summaryLines.push({ label: "Grup / Program", value: stripServiceCompositionAndPrice(cl.groupName) || cl.groupName });
  }
  if (cl.departureDate) {
    const period = cl.returnDate
      ? `${fmtDateShort(cl.departureDate)} s/d ${fmtDateShort(cl.returnDate)}`
      : fmtDateShort(cl.departureDate);
    summaryLines.push({ label: "Periode", value: period });
  }
  if (cl.paxCount) summaryLines.push({ label: "Jumlah Pax", value: `${cl.paxCount} Pax` });
  if (cl.hcnResvNumber) summaryLines.push({ label: "HCN / RESV", value: cl.hcnResvNumber });
  if (Number(cl.totalAmount || 0) > 0) {
    summaryLines.push({ label: "Total Nilai", value: fmtMoney(cl.totalAmount, cur) });
  }
  if (Number(cl.balanceDue || 0) > 0) {
    summaryLines.push({ label: "Sisa Saldo", value: fmtMoney(cl.balanceDue, cur) });
  }
  if (cl.paymentDeadline) {
    summaryLines.push({ label: "Batas Pembayaran", value: fmtDateShort(cl.paymentDeadline) });
  }

  return {
    docType: "CL",
    docTitle: "Confirmation Letter (Surat Konfirmasi)",
    docNumber: documentNumber || cl.documentNumber || `CL-${cl.bookingReference || "DRAFT"}`,
    docDate: cl.letterDate,
    bookingRef: cl.bookingReference,
    recipientName: cl.clientCompany || cl.clientName || cl.clientPic,
    recipientPhone: cl.clientPhone,
    companyName: cl.sellerName || cl.sellerLegalName || "TAMIMA",
    audience: "CLIENT",
    summaryLines,
    closingHint: "Mohon dicek kesesuaian data reservasi pada Confirmation Letter terlampir.",
  };
}

export function buildReceiptWhatsAppContext(
  receipt: CashReceiptSnapshot,
  documentNumber?: string
): WhatsAppDraftContext {
  const cur = (receipt.currency || "IDR").toUpperCase();
  const isPayOut = receipt.receiptDirection === "out";
  const audience: WhatsAppDraftAudience = isPayOut ? "VENDOR" : "CLIENT";
  const isPaid = Number(receipt.balanceDue ?? 0) <= 0;

  const summaryLines: WhatsAppSummaryLine[] = [];
  if (Number(receipt.amount || 0) > 0) {
    summaryLines.push({
      label: isPayOut ? "Nominal Pembayaran" : "Nominal Diterima",
      value: fmtMoney(receipt.amount, cur),
    });
  }
  if (receipt.paymentMethod) {
    summaryLines.push({ label: "Metode", value: receipt.paymentMethod });
  }
  if (receipt.forPayment) {
    summaryLines.push({ label: "Keperluan", value: receipt.forPayment });
  }
  if (Number(receipt.totalBill || 0) > 0) {
    summaryLines.push({
      label: isPaid ? "Status Tagihan" : "Sisa Saldo",
      value: isPaid ? "Lunas" : fmtMoney(receipt.balanceDue, cur),
    });
  }

  return {
    docType: "RECEIPT",
    docTitle: isPayOut
      ? "Bukti Pembayaran Settlement"
      : "Kwitansi Pembayaran (Official Cash Receipt)",
    docNumber: documentNumber || receipt.receiptNumber || `KWT-${receipt.bookingReference || "DRAFT"}`,
    docDate: receipt.receiptDate,
    bookingRef: receipt.bookingReference,
    recipientName: receipt.receivedFromCompany || receipt.receivedFrom,
    companyName: receipt.sellerName || receipt.sellerLegalName || "TAMIMA",
    audience,
    summaryLines,
    closingHint: isPayOut
      ? "Mohon konfirmasi penerimaan dana sesuai bukti pembayaran terlampir. Terima kasih."
      : "Simpan kwitansi ini sebagai bukti pembayaran resmi. Terima kasih.",
  };
}

export function buildVoucherWhatsAppContext(
  voucher: ReservationVoucherSnapshot,
  documentNumber?: string
): WhatsAppDraftContext {
  const isVendorAudience = voucher.recipientAudience === "VENDOR";
  const summaryLines: WhatsAppSummaryLine[] = [];
  if (voucher.hcnResvNumber) {
    summaryLines.push({ label: "HCN / RESV", value: voucher.hcnResvNumber });
  }
  if (voucher.serviceType) {
    summaryLines.push({ label: "Layanan", value: voucher.serviceType });
  }
  if (voucher.groupName) {
    summaryLines.push({
      label: "Grup / Tamu",
      value: stripServiceCompositionAndPrice(voucher.groupName) || voucher.groupName,
    });
  }
  if (voucher.checkInDate) {
    const stay = voucher.checkOutDate
      ? `${fmtDateShort(voucher.checkInDate)} s/d ${fmtDateShort(voucher.checkOutDate)}`
      : fmtDateShort(voucher.checkInDate);
    summaryLines.push({ label: "Check-in / Periode", value: stay });
  }
  if (voucher.paxCount) {
    summaryLines.push({ label: "Jumlah Pax", value: `${voucher.paxCount} Pax` });
  }
  if (voucher.contactPersonName) {
    const cp = voucher.contactPersonPhone
      ? `${voucher.contactPersonName} (${voucher.contactPersonPhone})`
      : voucher.contactPersonName;
    summaryLines.push({ label: "Contact Person", value: cp });
  }

  return {
    docType: "VOUCHER",
    docTitle: isVendorAudience
      ? "Voucher Reservasi (Partner / Hotel)"
      : "Voucher Reservasi Resmi",
    docNumber: documentNumber || voucher.documentNumber || `VCH-${voucher.bookingReference || "DRAFT"}`,
    docDate: voucher.voucherDate,
    bookingRef: voucher.bookingReference,
    recipientName: isVendorAudience
      ? voucher.supplierName || voucher.guestOrAgencyCompany || "Partner / Reservasi"
      : voucher.guestOrAgencyCompany || voucher.guestOrAgencyName || voucher.contactPersonName,
    recipientPhone: voucher.contactPersonPhone,
    companyName: voucher.sellerName || voucher.sellerLegalName || "TAMIMA",
    audience: isVendorAudience ? "VENDOR" : "CLIENT",
    summaryLines,
    closingHint: isVendorAudience
      ? "Mohon konfirmasi penerimaan voucher dan kesiapan layanan reservasi sesuai rincian."
      : "Silakan tunjukkan voucher ini saat check-in / menggunakan layanan. Terima kasih.",
  };
}

export function buildStatementWhatsAppContext(params: {
  filters: StatementFilterState;
  summary: StatementSummary;
  party?: { name?: string | null; phone?: string | null; picPhone?: string | null } | null;
  companyName?: string | null;
  entriesCount: number;
}): WhatsAppDraftContext {
  const { filters, summary, party, companyName, entriesCount } = params;
  const audience: WhatsAppDraftAudience =
    filters.tab === "Client"
      ? "CLIENT"
      : filters.tab === "Vendor"
        ? "VENDOR"
        : "INTERNAL";
  const isInternal = audience === "INTERNAL";
  const primary = summary.primaryCurrency || "IDR";
  const summaryLines: WhatsAppSummaryLine[] = [];

  summaryLines.push({
    label: "Cakupan",
    value: `${summary.bookingCount} booking · ${entriesCount} transaksi`,
  });

  if (audience === "CLIENT") {
    summaryLines.push({ label: "Total Tagihan", value: fmtMoney(summary.totalDebit, primary) });
    summaryLines.push({ label: "Pembayaran Diterima", value: fmtMoney(summary.totalCredit, primary) });
    summaryLines.push({
      label: summary.netBalance <= 0 ? "Status" : "Sisa Tagihan",
      value: summary.netBalance <= 0 ? "Lunas" : fmtMoney(summary.netBalance, primary),
    });
  } else if (audience === "VENDOR") {
    summaryLines.push({ label: "Total Tagihan Layanan", value: fmtMoney(summary.totalDebit, primary) });
    summaryLines.push({ label: "Total Settlement", value: fmtMoney(summary.totalCredit, primary) });
    summaryLines.push({
      label: summary.netBalance <= 0 ? "Status" : "Sisa Saldo",
      value: summary.netBalance <= 0 ? "Lunas" : fmtMoney(summary.netBalance, primary),
    });
  } else {
    summaryLines.push({ label: "Total Debit", value: fmtMoney(summary.totalDebit, primary) });
    summaryLines.push({ label: "Total Kredit", value: fmtMoney(summary.totalCredit, primary) });
    summaryLines.push({ label: "Net Saldo", value: fmtMoney(summary.netBalance, primary) });
    if (isInternal && summary.internalGrossProfit !== undefined) {
      summaryLines.push({
        label: "Proyeksi Gross Profit",
        value: fmtMoney(summary.internalGrossProfit, primary),
      });
    }
    if (isInternal && (summary.totalAdminFeeIdr || 0) > 0) {
      summaryLines.push({
        label: "Total Biaya Admin",
        value: fmtMoney(summary.totalAdminFeeIdr, "IDR"),
      });
    }
  }

  if (filters.dateFrom && filters.dateTo && filters.datePreset !== "ALL") {
    summaryLines.push({
      label: "Periode",
      value: `${fmtDateShort(filters.dateFrom)} s/d ${fmtDateShort(filters.dateTo)}`,
    });
  }

  return {
    docType: "STATEMENT",
    docTitle:
      audience === "CLIENT"
        ? "Statement of Account (Rekening Koran)"
        : audience === "VENDOR"
          ? "Settlement Statement (Rekap Pembayaran)"
          : "Laporan Rekening Koran Internal",
    docDate: new Date().toISOString().slice(0, 10),
    recipientName: party?.name || (isInternal ? "Tim Manajemen" : undefined),
    recipientPhone: party?.picPhone || party?.phone || undefined,
    companyName: companyName || "TAMIMA",
    audience,
    summaryLines,
    closingHint:
      audience === "INTERNAL"
        ? "Mohon direview untuk keperluan rekonsiliasi internal."
        : "Mohon dicek kesesuaian rincian transaksi dan saldo terlampir. Terima kasih.",
  };
}

export function buildGenericPreviewWhatsAppContext(params: {
  title: string;
  subtitle?: string;
  badgeText?: string;
  filename?: string;
  companyName?: string;
  audience?: WhatsAppDraftAudience;
  docType?: WhatsAppDraftDocType;
  summaryLines?: WhatsAppSummaryLine[];
  closingHint?: string;
}): WhatsAppDraftContext {
  const audience = params.audience ?? "INTERNAL";
  const summaryLines: WhatsAppSummaryLine[] = [...(params.summaryLines || [])];
  if (summaryLines.length === 0 && params.subtitle) {
    summaryLines.push({ label: "Ringkasan", value: params.subtitle });
  }
  return {
    docType: params.docType ?? "GENERIC",
    docTitle: params.badgeText ? `${params.title} (${params.badgeText})` : params.title,
    docNumber: params.filename,
    docDate: new Date().toISOString().slice(0, 10),
    companyName: params.companyName || "TAMIMA",
    audience,
    summaryLines,
    closingHint: params.closingHint,
  };
}
