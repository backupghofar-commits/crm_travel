export type InvoiceEsignStatus =
  | "PENDING"
  | "APPROVED_SIGNED"
  | "DECLINED"
  | "EXPIRED"
  | "REVOKED";

export interface InvoiceEsignLineSummary {
  description: string;
  quantity: number | string;
  unit?: string;
  price: number;
  discount?: number;
  total: number;
}

export interface InvoiceEsignAuditItem {
  action: "CREATED" | "REGENERATED" | "REVOKED" | "APPROVED_SIGNED" | "DECLINED";
  actor: string;
  timestamp: string;
  note?: string;
}

export interface InvoiceEsignRequest {
  id: string;
  verificationCode: string;
  documentId?: number | null;
  documentNumber: string;
  bookingId?: number | null;
  bookingRef?: string;
  clientName: string;
  serviceName: string;
  currency: string;
  grandTotal: number;
  issueDate: string;
  dueDate?: string;
  notes?: string;
  lineItems: InvoiceEsignLineSummary[];
  directorName: string;
  directorTitle: string;
  requestedByEmail: string;
  status: InvoiceEsignStatus;
  createdAt: string;
  expiresAt: string;
  expiryHours: number;
  revokedAt?: string | null;
  signedAt?: string | null;
  signedByName?: string | null;
  signedByTitle?: string | null;
  decisionNote?: string | null;
  signatureDataUrl?: string | null;
  /** Only returned by authenticated create/regenerate endpoints or for copying share URL */
  approvalPath?: string;
  auditTrail: InvoiceEsignAuditItem[];
}

export const ESIGN_EXPIRY_PRESETS: Array<{ hours: number; label: string }> = [
  { hours: 1, label: "1 Jam" },
  { hours: 6, label: "6 Jam" },
  { hours: 24, label: "24 Jam (1 Hari)" },
  { hours: 48, label: "48 Jam (2 Hari)" },
  { hours: 72, label: "72 Jam (3 Hari)" },
  { hours: 168, label: "7 Hari" },
];

export function computeEffectiveEsignStatus(
  rec: Pick<InvoiceEsignRequest, "status" | "expiresAt">,
  nowMs: number = Date.now()
): InvoiceEsignStatus {
  if (rec.status === "PENDING") {
    const exp = new Date(rec.expiresAt).getTime();
    if (!Number.isFinite(exp) || exp <= nowMs) {
      return "EXPIRED";
    }
  }
  return rec.status;
}

export function formatRemainingEsignTime(
  expiresAt: string,
  nowMs: number = Date.now()
): { label: string; expired: boolean; urgent: boolean } {
  const target = new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) {
    return { label: "Tidak valid", expired: true, urgent: true };
  }
  const diff = target - nowMs;
  if (diff <= 0) {
    return { label: "Kedaluwarsa", expired: true, urgent: true };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const urgent = diff < 2 * 3600 * 1000;
  if (days > 0) {
    return { label: `${days}h ${hours}j ${mins}m`, expired: false, urgent: false };
  }
  if (hours > 0) {
    return { label: `${hours}j ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}d`, expired: false, urgent };
  }
  return { label: `${mins}m ${String(secs).padStart(2, "0")}d`, expired: false, urgent: true };
}

export function getEsignStatusMeta(status: InvoiceEsignStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "APPROVED_SIGNED":
      return {
        label: "Disetujui & E-Signed",
        className:
          "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300",
      };
    case "DECLINED":
      return {
        label: "Ditolak Direksi",
        className:
          "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-300",
      };
    case "EXPIRED":
      return {
        label: "Kedaluwarsa",
        className:
          "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300",
      };
    case "REVOKED":
      return {
        label: "Dicabut",
        className:
          "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300",
      };
    default:
      return {
        label: "Menunggu E-Sign",
        className:
          "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/60 dark:text-amber-300",
      };
  }
}

export function buildAbsoluteApprovalUrl(approvalPath: string): string {
  if (!approvalPath) return "";
  if (typeof window === "undefined") return approvalPath;
  if (/^https?:\/\//i.test(approvalPath)) return approvalPath;
  return `${window.location.origin}${approvalPath.startsWith("/") ? approvalPath : `/${approvalPath}`}`;
}
