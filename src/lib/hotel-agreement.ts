export type HotelAgreementStatus = "Approved" | "Declined" | "Unconfirmed";

export interface HotelAgreementInfo {
  status: HotelAgreementStatus;
  agreementNo: string;
  syarikahName: string;
  syarikahLicenseNo?: string;
  syarikahContact?: string;
  hotelName?: string;
  validFrom?: string;
  validUntil?: string;
  notes?: string;
  sourceFileName?: string;
  extractionMethod?: "manual" | "ocr" | "text" | "ai";
  submittedBy?: string;
  updatedAt?: string;
}

export const HOTEL_AGREEMENT_STATUS_OPTIONS: Array<{
  value: HotelAgreementStatus;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "Approved",
    label: "Approved",
    shortLabel: "Approved",
    description: "Agreement hotel telah disetujui dan valid untuk operasional.",
  },
  {
    value: "Unconfirmed",
    label: "Unconfirmed",
    shortLabel: "Unconfirmed",
    description: "Menunggu konfirmasi atau dokumen agreement final dari pihak hotel/syarikah.",
  },
  {
    value: "Declined",
    label: "Declined",
    shortLabel: "Declined",
    description: "Pengajuan agreement hotel ditolak atau dibatalkan.",
  },
];

export function normalizeHotelAgreementStatus(raw: unknown): HotelAgreementStatus {
  const s = String(raw || "").trim().toLowerCase();
  if (
    s === "approved" ||
    s === "approve" ||
    s === "confirmed" ||
    s === "disetujui" ||
    s === "setuju" ||
    s === "ok" ||
    s === "active"
  ) {
    return "Approved";
  }
  if (
    s === "declined" ||
    s === "decline" ||
    s === "rejected" ||
    s === "reject" ||
    s === "ditolak" ||
    s === "tolak" ||
    s === "cancelled" ||
    s === "canceled"
  ) {
    return "Declined";
  }
  return "Unconfirmed";
}

export function extractHotelAgreementFromDetails(
  rawServiceDetails: string | Record<string, unknown> | null | undefined
): HotelAgreementInfo | null {
  if (!rawServiceDetails) return null;
  let obj: Record<string, unknown> | null = null;
  if (typeof rawServiceDetails === "string") {
    try {
      const parsed = JSON.parse(rawServiceDetails);
      if (parsed && typeof parsed === "object") obj = parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (typeof rawServiceDetails === "object") {
    obj = rawServiceDetails;
  }
  if (!obj) return null;

  const raw = obj.hotelAgreement as Partial<HotelAgreementInfo> | undefined;
  if (!raw || typeof raw !== "object") return null;

  return {
    status: normalizeHotelAgreementStatus(raw.status),
    agreementNo: String(raw.agreementNo || "").trim(),
    syarikahName: String(raw.syarikahName || "").trim(),
    syarikahLicenseNo: raw.syarikahLicenseNo ? String(raw.syarikahLicenseNo).trim() : "",
    syarikahContact: raw.syarikahContact ? String(raw.syarikahContact).trim() : "",
    hotelName: raw.hotelName ? String(raw.hotelName).trim() : "",
    validFrom: raw.validFrom ? String(raw.validFrom).trim() : "",
    validUntil: raw.validUntil ? String(raw.validUntil).trim() : "",
    notes: raw.notes ? String(raw.notes).trim() : "",
    sourceFileName: raw.sourceFileName ? String(raw.sourceFileName).trim() : "",
    extractionMethod:
      raw.extractionMethod === "ocr" ||
      raw.extractionMethod === "text" ||
      raw.extractionMethod === "ai"
        ? raw.extractionMethod
        : "manual",
    submittedBy: raw.submittedBy ? String(raw.submittedBy).trim() : "",
    updatedAt: raw.updatedAt ? String(raw.updatedAt).trim() : "",
  };
}

function cleanMatchValue(val: string | undefined): string {
  if (!val) return "";
  return val
    .replace(/^[\s:：#\-–]+/, "")
    .replace(/[\s,;]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 180);
}

/**
 * Robust local/server regex extractor for hotel agreement documents
 * (English, Indonesian, and common Saudi/Umrah terminology).
 */
export function parseHotelAgreementText(
  rawText: string,
  fileName?: string
): Partial<HotelAgreementInfo> {
  const text = String(rawText || "").replace(/\r\n/g, "\n");
  const combined = `${text}\n${fileName || ""}`;
  const out: Partial<HotelAgreementInfo> = {};

  // Status detection
  if (/\b(declined|rejected|ditolak|not\s+approved|disapproved|cancelled|canceled)\b/i.test(combined)) {
    out.status = "Declined";
  } else if (/\b(approved|confirmed|accepted|disetujui|verified|issued|active)\b/i.test(combined)) {
    out.status = "Approved";
  } else if (/\b(unconfirmed|pending|waiting|draft|review|menunggu)\b/i.test(combined)) {
    out.status = "Unconfirmed";
  }

  // Agreement / Contract / Tasreh / Reference number
  const agreementPatterns = [
    /(?:agreement\s*(?:no|number|num|#|\.)|no\.?\s*agreement|contract\s*(?:no|number|#|\.)|no\.?\s*kontrak|tasreh\s*(?:no|#|\.)|hcn\s*(?:no|#|\.)|confirmation\s*(?:no|number|#)|ref(?:erence)?\s*(?:no|number|#))\s*[:：\-–]?\s*([A-Z0-9][A-Z0-9\-\/_]{3,42})/i,
    /\b(AGR|CNT|CON|HTL|HCN|TSR)[-_\/][A-Z0-9][A-Z0-9\-\/_]{2,32}\b/i,
  ];
  for (const re of agreementPatterns) {
    const m = combined.match(re);
    if (m?.[1] || m?.[0]) {
      out.agreementNo = cleanMatchValue(m[1] || m[0]);
      break;
    }
  }

  // Syarikah / Shirka / Muassasah Name
  const syarikahPatterns = [
    /(?:syarikah|syarikat|shirka|shirkah|muassasah|muassasa|umrah\s*operator|partner\s*company)\s*(?:name|nama)?\s*[:：\-–]\s*([^\n\r]{3,110})/i,
    /(?:company\s*name|nama\s*perusahaan|operator)\s*[:：\-–]\s*([^\n\r]{3,110})/i,
  ];
  for (const re of syarikahPatterns) {
    const m = text.match(re);
    if (m?.[1]) {
      out.syarikahName = cleanMatchValue(m[1]);
      break;
    }
  }

  // Syarikah License / Ministry No / CR No
  const licenseMatch = text.match(
    /(?:license\s*(?:no|number|#)?|lisensi|no\.?\s*izin|cr\s*(?:no|number)|mofa\s*(?:no|id)|ministry\s*(?:no|id)|sijil)\s*[:：\-–]?\s*([A-Z0-9][A-Z0-9\-\/]{3,40})/i
  );
  if (licenseMatch?.[1]) {
    out.syarikahLicenseNo = cleanMatchValue(licenseMatch[1]);
  }

  // Contact (Phone / Email)
  const phoneMatch = text.match(/(?:\+?\d[\d\s\-()]{7,18}\d)/);
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const contactParts = [phoneMatch?.[0]?.trim(), emailMatch?.[0]?.trim()].filter(Boolean);
  if (contactParts.length > 0) {
    out.syarikahContact = contactParts.join(" | ").slice(0, 140);
  }

  // Hotel Name
  const hotelMatch = text.match(/(?:hotel\s*name|nama\s*hotel|property\s*name)\s*[:：\-–]\s*([^\n\r]{3,100})/i);
  if (hotelMatch?.[1]) {
    out.hotelName = cleanMatchValue(hotelMatch[1]);
  }

  // Valid From / Until (YYYY-MM-DD)
  const dates = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/g);
  if (dates && dates.length >= 1) {
    out.validFrom = dates[0];
    if (dates.length >= 2) {
      out.validUntil = dates[1];
    }
  }

  // Notes fallback from compact snippet if text present
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed) {
    out.notes = trimmed.slice(0, 220);
  }

  return out;
}

export function getHotelAgreementBadgeClasses(status: HotelAgreementStatus): string {
  if (status === "Approved") {
    return "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300";
  }
  if (status === "Declined") {
    return "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-300";
  }
  return "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/60 dark:text-amber-300";
}
