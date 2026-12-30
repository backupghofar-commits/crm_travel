import { normalizeBookingStatus } from "./date-range";
import type { BookingDocCategory, BookingDocumentRef } from "./firebase";

export type AlertSeverity = "CRITICAL" | "WARNING" | "OK";

export interface PostgresDocumentSummary {
  id: number;
  bookingId: number;
  documentType: string;
  title?: string | null;
  fileName?: string | null;
}

export interface BookingComplianceBookingLike {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  invoiceDate: string;
  status: string;
  serviceDetails?: string | null;
}

export interface BookingDocAlert {
  bookingId: number;
  bookingReference: string;
  service: string;
  status: string;
  clientId: number | null;
  startDate: string;
  daysUntilStart: number;
  severity: AlertSeverity;
  requiredCategories: BookingDocCategory[];
  presentCategories: BookingDocCategory[];
  missingCategories: BookingDocCategory[];
  missingLabels: string[];
  attachedCount: number;
  headline: string;
  nextActionLabel: string;
  priorityScore: number;
}

export const CATEGORY_DISPLAY_LABELS: Record<BookingDocCategory, string> = {
  PASSPORT: "Passport Copy",
  VISA: "Visa",
  TICKET: "Tiket",
  VOUCHER: "Voucher / SPJ",
  OTHER: "Dokumen Lain",
};

const INACTIVE_TERMINAL_STATUSES = new Set([
  "Archived",
  "Cancelled",
  "Completed",
  "Expired",
]);

function extractStartDate(b: BookingComplianceBookingLike): string {
  if (b.serviceDetails) {
    try {
      const parsed = JSON.parse(b.serviceDetails);
      if (parsed && typeof parsed === "object" && typeof parsed.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.startDate)) {
        return parsed.startDate;
      }
    } catch {
      // ignore
    }
  }
  return b.invoiceDate;
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(toYmd)) {
    return 999;
  }
  const a = new Date(`${fromYmd}T12:00:00`).getTime();
  const b = new Date(`${toYmd}T12:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Returns critical document requirements based on booking service and current status.
 */
export function getRequiredDocCategoriesForBooking(
  service: string,
  status: string
): BookingDocCategory[] {
  const normStatus = normalizeBookingStatus(status);
  if (INACTIVE_TERMINAL_STATUSES.has(normStatus)) {
    return [];
  }

  const s = String(service || "").toLowerCase();
  if (s === "visa") {
    return normStatus === "Pending" ? ["PASSPORT"] : ["PASSPORT", "VISA"];
  }
  if (s === "ticket") {
    return normStatus === "In progress" || normStatus === "Confirmed"
      ? ["PASSPORT", "VISA", "TICKET"]
      : ["PASSPORT"];
  }
  if (s === "la b2b" || s === "la / city tour") {
    return normStatus === "Pending"
      ? ["PASSPORT", "VOUCHER"]
      : ["PASSPORT", "VISA", "VOUCHER"];
  }
  if (s === "haramain") {
    return ["PASSPORT", "TICKET"];
  }
  if (s === "hotel") {
    return normStatus === "In progress" ? ["PASSPORT", "VOUCHER"] : ["VOUCHER"];
  }
  if (s === "vehicle") {
    return ["VOUCHER"];
  }
  return ["PASSPORT"];
}

function inferCategoryFromPgDoc(doc: PostgresDocumentSummary): BookingDocCategory | null {
  const text = `${doc.documentType || ""} ${doc.title || ""} ${doc.fileName || ""}`.toLowerCase();
  if (text.includes("passport") || text.includes("paspor")) return "PASSPORT";
  if (text.includes("visa")) return "VISA";
  if (text.includes("ticket") || text.includes("tiket") || text.includes("hhr")) return "TICKET";
  if (doc.documentType === "VOUCHER" || doc.documentType === "CL" || text.includes("voucher") || text.includes("spj")) {
    return "VOUCHER";
  }
  return "OTHER";
}

export function evaluateBookingDocCompliance(params: {
  booking: BookingComplianceBookingLike;
  firebaseDocs?: BookingDocumentRef[];
  pgDocs?: PostgresDocumentSummary[];
  referenceDate?: string;
}): BookingDocAlert {
  const { booking, firebaseDocs = [], pgDocs = [], referenceDate = new Date().toISOString().slice(0, 10) } = params;
  const normStatus = normalizeBookingStatus(booking.status) || "Confirmed";
  const startDate = extractStartDate(booking);
  const daysUntilStart = diffDaysYmd(referenceDate, startDate);

  const requiredCategories = getRequiredDocCategoriesForBooking(booking.service, normStatus);
  const presentSet = new Set<BookingDocCategory>();

  for (const fd of firebaseDocs) {
    if (Number(fd.bookingId) === Number(booking.id) && fd.status !== "ARCHIVED") {
      presentSet.add(fd.docCategory);
    }
  }
  for (const pg of pgDocs) {
    if (Number(pg.bookingId) === Number(booking.id)) {
      const cat = inferCategoryFromPgDoc(pg);
      if (cat) presentSet.add(cat);
    }
  }

  const missingCategories = requiredCategories.filter((cat) => !presentSet.has(cat));
  const missingLabels = missingCategories.map((c) => CATEGORY_DISPLAY_LABELS[c]);

  if (requiredCategories.length === 0 || missingCategories.length === 0) {
    return {
      bookingId: booking.id,
      bookingReference: booking.reference,
      service: booking.service,
      status: normStatus,
      clientId: booking.clientId,
      startDate,
      daysUntilStart,
      severity: "OK",
      requiredCategories,
      presentCategories: Array.from(presentSet),
      missingCategories: [],
      missingLabels: [],
      attachedCount: presentSet.size,
      headline: requiredCategories.length === 0 ? "Tidak memerlukan dokumen aktif" : "Dokumen kritis lengkap",
      nextActionLabel: "Lihat Dokumen",
      priorityScore: 0,
    };
  }

  const hasPassportOrVisaMissing =
    missingCategories.includes("PASSPORT") || missingCategories.includes("VISA");

  const isCritical =
    normStatus === "In progress" ||
    (normStatus === "Confirmed" && daysUntilStart <= 7 && hasPassportOrVisaMissing) ||
    (daysUntilStart <= 2 && missingCategories.length > 0);

  const severity: AlertSeverity = isCritical ? "CRITICAL" : "WARNING";

  const primaryMissing = missingLabels[0] || "Dokumen";
  const nextActionLabel =
    missingCategories.includes("PASSPORT")
      ? "Upload Passport"
      : missingCategories.includes("VISA")
      ? "Upload Visa"
      : `Upload ${primaryMissing}`;

  const proximityText =
    daysUntilStart < 0
      ? `Lewat ${Math.abs(daysUntilStart)} hari`
      : daysUntilStart === 0
      ? "Berangkat hari ini"
      : daysUntilStart <= 7
      ? `H-${daysUntilStart}`
      : `Tgl ${startDate}`;

  const headline = `Status ${normStatus} (${proximityText}): Kurang ${missingLabels.join(", ")}`;
  const priorityScore =
    (severity === "CRITICAL" ? 1000 : 200) +
    (hasPassportOrVisaMissing ? 100 : 20) +
    Math.max(0, 30 - Math.max(-30, daysUntilStart));

  return {
    bookingId: booking.id,
    bookingReference: booking.reference,
    service: booking.service,
    status: normStatus,
    clientId: booking.clientId,
    startDate,
    daysUntilStart,
    severity,
    requiredCategories,
    presentCategories: Array.from(presentSet),
    missingCategories,
    missingLabels,
    attachedCount: presentSet.size,
    headline,
    nextActionLabel,
    priorityScore,
  };
}

export function summarizeDashboardDocAlerts(params: {
  bookings: BookingComplianceBookingLike[];
  firebaseDocs?: BookingDocumentRef[];
  pgDocs?: PostgresDocumentSummary[];
  referenceDate?: string;
}): {
  alerts: BookingDocAlert[];
  byBookingId: Map<number, BookingDocAlert>;
  criticalCount: number;
  warningCount: number;
  completeCount: number;
  actionRequiredCount: number;
} {
  const { bookings, firebaseDocs = [], pgDocs = [], referenceDate } = params;
  const byBookingId = new Map<number, BookingDocAlert>();
  const alerts: BookingDocAlert[] = [];
  let criticalCount = 0;
  let warningCount = 0;
  let completeCount = 0;

  for (const booking of bookings) {
    const res = evaluateBookingDocCompliance({
      booking,
      firebaseDocs,
      pgDocs,
      referenceDate,
    });
    byBookingId.set(booking.id, res);
    if (res.severity === "CRITICAL") {
      criticalCount += 1;
      alerts.push(res);
    } else if (res.severity === "WARNING") {
      warningCount += 1;
      alerts.push(res);
    } else if (res.requiredCategories.length > 0) {
      completeCount += 1;
    }
  }

  alerts.sort((a, b) => b.priorityScore - a.priorityScore);

  return {
    alerts,
    byBookingId,
    criticalCount,
    warningCount,
    completeCount,
    actionRequiredCount: criticalCount + warningCount,
  };
}
