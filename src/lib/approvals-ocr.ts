export type ApprovalRequestType =
  | "INVOICE_APPROVAL"
  | "PAYMENT_APPROVAL"
  | "REFUND_APPROVAL"
  | "VENDOR_SETTLEMENT_APPROVAL"
  | "JOURNAL_APPROVAL"
  | "MASTER_DATA_CHANGE_APPROVAL";

export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type ApprovalSourceOrigin = "MANUAL" | "OCR_REVIEWED" | "SYSTEM";
export type DocumentClass = "INVOICE" | "RECEIPT" | "PASSPORT" | "HHR_TICKET" | "UNKNOWN";
export type OcrReviewStatus =
  | "NEEDS_REVIEW"
  | "HUMAN_VERIFIED"
  | "SUBMITTED_FOR_APPROVAL"
  | "REJECTED";

export const APPROVAL_TYPES: Array<{
  key: ApprovalRequestType;
  label: string;
  requiredRole: "admin" | "finance";
  defaultEntityType: string;
}> = [
  { key: "INVOICE_APPROVAL", label: "Invoice Approval", requiredRole: "finance", defaultEntityType: "BOOKING" },
  { key: "PAYMENT_APPROVAL", label: "Payment Approval", requiredRole: "finance", defaultEntityType: "PAYMENT" },
  { key: "REFUND_APPROVAL", label: "Refund Approval", requiredRole: "finance", defaultEntityType: "PAYMENT" },
  { key: "VENDOR_SETTLEMENT_APPROVAL", label: "Vendor Settlement Approval", requiredRole: "finance", defaultEntityType: "REMITTANCE" },
  { key: "JOURNAL_APPROVAL", label: "Journal Approval", requiredRole: "finance", defaultEntityType: "JOURNAL" },
  { key: "MASTER_DATA_CHANGE_APPROVAL", label: "Master Data Change", requiredRole: "admin", defaultEntityType: "PARTY" },
];

export interface ApprovalAuditEntry {
  at: string;
  actorUid: string;
  actorEmail: string | null;
  actorRole: string;
  action: "CREATED" | "APPROVED" | "REJECTED" | "CANCELLED" | "POSTED_EFFECT";
  note: string;
}

export interface ValidationIssue {
  severity: "ERROR" | "WARNING";
  field: string;
  code: string;
  message: string;
}

export interface DuplicateMatch {
  matchType: "EXACT_FILE_HASH" | "REFERENCE_NUMBER" | "PASSPORT_NUMBER" | "TICKET_NUMBER";
  sourceTable: string;
  recordId: number;
  reference: string;
  detail: string;
}

export interface ExtractedOcrFields {
  referenceNumber?: string;
  documentDate?: string;
  dueDate?: string;
  counterpartyName?: string;
  currency?: string;
  amount?: number | null;
  taxAmount?: number | null;
  paymentMethod?: string;
  // Passport fields
  fullName?: string;
  passportNumber?: string;
  nationality?: string;
  dateOfBirth?: string;
  gender?: string;
  expiryDate?: string;
  mrzValid?: boolean | null;
  // HHR Ticket fields
  ticketNumber?: string;
  bookingReference?: string;
  trainNumber?: string;
  passengerName?: string;
  route?: string;
  departureDate?: string;
  notes?: string;
}

/* ==========================================================================
   1. GOVERNANCE & HUMAN-IN-THE-LOOP GUARDS
   ========================================================================== */

export function canRoleDecideApproval(
  role: string,
  requiredRole: string
): boolean {
  const r = String(role || "").toLowerCase();
  const req = String(requiredRole || "finance").toLowerCase();
  if (r === "admin") return true;
  if (req === "finance" && r === "finance") return true;
  return false;
}

export function assertHumanAuthorizedForFinancialPosting(params: {
  sourceOrigin: string;
  ocrReviewStatus?: string | null;
}): void {
  const origin = String(params.sourceOrigin || "").toUpperCase();
  if (origin === "AI_AUTO" || origin === "AI" || origin === "OCR_UNREVIEWED") {
    throw new Error(
      "AI_AUTOPOST_FORBIDDEN: AI or unreviewed OCR output cannot independently authorize or post financial transactions."
    );
  }
  if (
    origin === "OCR_REVIEWED" &&
    params.ocrReviewStatus !== undefined &&
    params.ocrReviewStatus !== "HUMAN_VERIFIED" &&
    params.ocrReviewStatus !== "SUBMITTED_FOR_APPROVAL"
  ) {
    throw new Error(
      "OCR_REVIEW_REQUIRED: OCR extraction must be explicitly reviewed and verified by a human before approval submission or posting."
    );
  }
}

export function canTransitionApprovalStatus(
  from: ApprovalStatus,
  action: "APPROVE" | "REJECT" | "CANCEL"
): ApprovalStatus | null {
  if (from !== "PENDING") return null;
  if (action === "APPROVE") return "APPROVED";
  if (action === "REJECT") return "REJECTED";
  if (action === "CANCEL") return "CANCELLED";
  return null;
}

export function appendApprovalAuditEntry(
  existingJson: string | null | undefined,
  entry: Omit<ApprovalAuditEntry, "at"> & { at?: string }
): string {
  let list: ApprovalAuditEntry[] = [];
  if (existingJson) {
    try {
      const parsed = JSON.parse(existingJson);
      if (Array.isArray(parsed)) list = parsed as ApprovalAuditEntry[];
    } catch {
      list = [];
    }
  }
  list.push({
    ...entry,
    at: entry.at || new Date().toISOString(),
  });
  return JSON.stringify(list);
}

/* ==========================================================================
   2. DOCUMENT CLASSIFICATION
   ========================================================================== */

export function classifyDocumentText(
  rawText: string,
  fileName = "",
  qrPayloads: string[] = []
): { documentClass: DocumentClass; confidence: number } {
  const text = `${rawText}\n${fileName}\n${qrPayloads.join("\n")}`.toUpperCase();

  const scores: Record<Exclude<DocumentClass, "UNKNOWN">, number> = {
    HHR_TICKET: 0,
    PASSPORT: 0,
    INVOICE: 0,
    RECEIPT: 0,
  };

  // HHR / Haramain High-Speed Railway signals
  if (/HARAMAIN|HHR|SAR\.COM\.SA|HIGH\s*SPEED\s*RAIL/.test(text)) scores.HHR_TICKET += 50;
  if (/MAKKAH|MADINAH|JEDDAH|KAEC|SULAIMANIYAH/.test(text) && /COACH|SEAT|TRAIN|TICKET|BOOKING/.test(text)) scores.HHR_TICKET += 35;
  if (/QR|BOARDING\s*PASS|PNR/.test(text) && /RAIL|TRAIN|HHR/.test(text)) scores.HHR_TICKET += 25;

  // Passport signals (including TD3 MRZ P<...)
  if (/P<[A-Z]{3}[A-Z<]{10,}/.test(text.replace(/\s+/g, ""))) scores.PASSPORT += 70;
  if (/PASSPORT|PASPOR|REPUBLIC\s+OF|NATIONALITY|DATE\s+OF\s+EXPIRY|TANGGAL\s+BERLAKU|IMMIGRATION/.test(text)) scores.PASSPORT += 40;
  if (/PLACE\s+OF\s+BIRTH|SEX\s+[MF]|AUTHORITY/.test(text)) scores.PASSPORT += 20;

  // Invoice signals
  if (/INVOICE|TAX\s+INVOICE|FAKTUR|TAGIHAN/.test(text)) scores.INVOICE += 50;
  if (/DUE\s+DATE|JATUH\s+TEMPO|SUBTOTAL|BILL\s+TO|INVOICE\s+NO|INV[\s\-#:]/i.test(text)) scores.INVOICE += 30;
  if (/TOTAL\s+DUE|BALANCE\s+DUE|VAT|PPN/.test(text)) scores.INVOICE += 20;

  // Receipt signals
  if (/RECEIPT|KWITANSI|BUKTI\s+TRANSFER|PAYMENT\s+CONFIRMATION|BERHASIL|PAID\s+TO|TRANSFER\s+SUCCESSFUL/.test(text)) scores.RECEIPT += 55;
  if (/TRANSACTION\s+ID|REFERENCE\s+NO|REF[\s\-#:]/i.test(text) && /TRANSFER|BANK|AMOUNT|NOMINAL|RP|IDR|SAR|USD/.test(text)) scores.RECEIPT += 25;
  if (/RECIPIENT|PENERIMA|BENEFICIARY|ADMIN\s+FEE/.test(text)) scores.RECEIPT += 20;

  let best: DocumentClass = "UNKNOWN";
  let bestScore = 0;
  for (const [k, v] of Object.entries(scores) as Array<[Exclude<DocumentClass, "UNKNOWN">, number]>) {
    if (v > bestScore) {
      bestScore = v;
      best = k;
    }
  }
  if (bestScore < 25) return { documentClass: "UNKNOWN", confidence: 0 };
  return { documentClass: best, confidence: Math.min(99, bestScore) };
}

/* ==========================================================================
   3. STRUCTURED FIELD EXTRACTORS (REUSES RAW TESSERACT / TEXT-LAYER / QR)
   ========================================================================== */

function parseNumericAmount(raw: string | undefined): number | null {
  if (!raw) return null;
  let s = raw.replace(/[^\d.,]/g, "").trim();
  if (!s) return null;
  // Detect European/ID dot-thousands format like 12.500.000 or 12.500.000,00
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) {
    s = s.replace(/,/g, "");
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function detectCurrency(text: string): string {
  const upper = text.toUpperCase();
  if (/\bSAR\b|RIYAL|ر\.س/.test(upper)) return "SAR";
  if (/\bUSD\b|\$\s*\d/.test(upper)) return "USD";
  if (/\bIDR\b|\bRP\.?\s*\d/.test(upper)) return "IDR";
  return "IDR";
}

function normalizeIsoDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  const iso = s.match(/(\d{4})[\/\-](\d{2})[\/\-](\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy) {
    const d = dmy[1].padStart(2, "0");
    const m = dmy[2].padStart(2, "0");
    return `${dmy[3]}-${m}-${d}`;
  }
  return undefined;
}

function parseMrzDate(yymmdd: string, pivotFuture = false): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const fullYear = pivotFuture ? 2000 + yy : yy > 35 ? 1900 + yy : 2000 + yy;
  return `${fullYear}-${mm}-${dd}`;
}

export function extractFieldsFromOcr(
  documentClass: DocumentClass,
  rawText: string,
  qrPayloads: string[] = []
): ExtractedOcrFields {
  const text = String(rawText || "");
  const fields: ExtractedOcrFields = {};

  if (documentClass === "PASSPORT") {
    const compactLines = text
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, "").toUpperCase())
      .filter((l) => l.length >= 28);

    const mrz1 = compactLines.find((l) => /^P<[A-Z]{3}/.test(l));
    const mrz2 = compactLines.find((l) => /^[A-Z0-9<]{9}\d[A-Z]{3}\d{6}\d[MF<]\d{6}/.test(l));

    if (mrz1) {
      const namePart = mrz1.slice(5).replace(/<+$/, "").replace(/<<+/g, " / ").replace(/</g, " ").trim();
      const parts = namePart.split(" / ").map((p) => p.trim()).filter(Boolean);
      fields.fullName = parts.length === 2 ? `${parts[1]} ${parts[0]}`.trim() : parts.join(" ");
    }
    if (mrz2) {
      fields.passportNumber = mrz2.slice(0, 9).replace(/</g, "").trim();
      fields.nationality = mrz2.slice(10, 13).replace(/</g, "").trim();
      fields.dateOfBirth = parseMrzDate(mrz2.slice(13, 19), false);
      const sx = mrz2[20];
      fields.gender = sx === "M" || sx === "F" ? sx : "";
      fields.expiryDate = parseMrzDate(mrz2.slice(21, 27), true);
      fields.mrzValid = Boolean(fields.passportNumber && fields.expiryDate);
    }
    if (!fields.passportNumber) {
      const m = text.match(/(?:PASSPORT\s*(?:NO|NUMBER)|NO\.?\s*PASPOR)[:\s#]*([A-Z0-9]{6,12})/i);
      if (m) fields.passportNumber = m[1].toUpperCase();
    }
    if (!fields.fullName) {
      const m = text.match(/(?:FULL\s*NAME|NAMA\s*LENGKAP|NAME)[:\s]*([A-Z][A-Z\s'.]{2,60})/i);
      if (m) fields.fullName = m[1].trim();
    }
    if (!fields.expiryDate) {
      const m = text.match(/(?:DATE\s*OF\s*EXPIRY|EXPIRY\s*DATE|BERLAKU\s*SAMPAI)[:\s]*([0-9\/\-]{8,12})/i);
      if (m) fields.expiryDate = normalizeIsoDate(m[1]);
    }
    if (fields.passportNumber) fields.referenceNumber = fields.passportNumber;
    return fields;
  }

  if (documentClass === "HHR_TICKET") {
    const joined = `${text}\n${qrPayloads.join("\n")}`;
    const tkt = joined.match(/(?:TICKET\s*(?:NO|NUMBER|#))[:\s]*([A-Z0-9\-]{6,24})/i);
    if (tkt) fields.ticketNumber = tkt[1].toUpperCase();
    const ref = joined.match(/(?:BOOKING\s*(?:REF|REFERENCE|CODE)|PNR)[:\s]*([A-Z0-9]{5,16})/i);
    if (ref) fields.bookingReference = ref[1].toUpperCase();
    const trn = joined.match(/(?:TRAIN\s*(?:NO|NUMBER|#))[:\s]*([0-9A-Z]{2,10})/i);
    if (trn) fields.trainNumber = trn[1].toUpperCase();
    const pax = text.match(/(?:PASSENGER|NAME)[:\s]*([A-Z][A-Z\s'.]{2,50})/i);
    if (pax) fields.passengerName = pax[1].trim();
    const route = text.match(/\b(MAKKAH|MADINAH|JEDDAH|KAEC)\b[\s\-to→>]+\b(MAKKAH|MADINAH|JEDDAH|KAEC)\b/i);
    if (route) fields.route = `${route[1].toUpperCase()} -> ${route[2].toUpperCase()}`;
    const dt = text.match(/(?:DATE|DEPARTURE)[:\s]*([0-9]{4}[\/\-][0-9]{2}[\/\-][0-9]{2}|[0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{4})/i);
    if (dt) fields.departureDate = normalizeIsoDate(dt[1]);
    const amt = text.match(/(?:TOTAL|PRICE|FARE|AMOUNT)[:\s]*(?:SAR|IDR|USD)?\s*([0-9.,]+)/i);
    if (amt) fields.amount = parseNumericAmount(amt[1]);
    fields.currency = detectCurrency(text);
    fields.referenceNumber = fields.ticketNumber || fields.bookingReference || "";
    return fields;
  }

  // INVOICE / RECEIPT / UNKNOWN
  fields.currency = detectCurrency(text);
  const invRef = text.match(/(?:INVOICE\s*(?:NO|NUMBER|#)|INV\s*(?:NO|#)|FAKTUR\s*(?:NO|#)|RECEIPT\s*(?:NO|#)|REF(?:ERENCE)?\s*(?:NO|#)|TRANSACTION\s*ID)[:\s]*([A-Z0-9\-\/]{4,32})/i);
  if (invRef) fields.referenceNumber = invRef[1].toUpperCase();
  const dtMatch = text.match(/(?:INVOICE\s*DATE|TRANSACTION\s*DATE|PAYMENT\s*DATE|TANGGAL|DATE)[:\s]*([0-9]{4}[\/\-][0-9]{2}[\/\-][0-9]{2}|[0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{4})/i);
  if (dtMatch) fields.documentDate = normalizeIsoDate(dtMatch[1]);
  const dueMatch = text.match(/(?:DUE\s*DATE|JATUH\s*TEMPO)[:\s]*([0-9]{4}[\/\-][0-9]{2}[\/\-][0-9]{2}|[0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{4})/i);
  if (dueMatch) fields.dueDate = normalizeIsoDate(dueMatch[1]);
  const amtMatch = text.match(/(?:GRAND\s*TOTAL|TOTAL\s*DUE|TOTAL\s*AMOUNT|NOMINAL|AMOUNT|TOTAL|JUMLAH)[:\s]*(?:IDR|RP\.?|SAR|USD|\$)?\s*([0-9][0-9.,]{2,})/i);
  if (amtMatch) fields.amount = parseNumericAmount(amtMatch[1]);
  const taxMatch = text.match(/(?:VAT|PPN|TAX)[:\s]*(?:IDR|RP\.?|SAR|USD|\$)?\s*([0-9][0-9.,]+)/i);
  if (taxMatch) fields.taxAmount = parseNumericAmount(taxMatch[1]);
  const partyMatch = text.match(/(?:VENDOR|SUPPLIER|BILL\s*TO|FROM|PAID\s*TO|PENERIMA|BENEFICIARY)[:\s]*([A-Za-z0-9][A-Za-z0-9 .,&\-]{2,70})/i);
  if (partyMatch) fields.counterpartyName = partyMatch[1].trim();
  if (/BANK\s*TRANSFER|TRANSFER|SWIFT|WIRE/i.test(text)) fields.paymentMethod = "Bank Transfer";
  else if (/REMITTANCE/i.test(text)) fields.paymentMethod = "Remittance";
  else if (/CASH|TUNAI/i.test(text)) fields.paymentMethod = "Cash";
  return fields;
}

/* ==========================================================================
   4. DATA VALIDATION & DUPLICATE DETECTION
   ========================================================================== */

export function validateExtractedDocument(
  documentClass: DocumentClass,
  fields: ExtractedOcrFields,
  todayIso = new Date().toISOString().slice(0, 10)
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (documentClass === "INVOICE" || documentClass === "RECEIPT") {
    if (!fields.referenceNumber || fields.referenceNumber.trim().length < 3) {
      issues.push({
        severity: "WARNING",
        field: "referenceNumber",
        code: "MISSING_REFERENCE",
        message: `${documentClass} reference/number was not clearly detected — please verify manually.`,
      });
    }
    if (fields.amount == null || !Number.isFinite(fields.amount) || fields.amount <= 0) {
      issues.push({
        severity: "ERROR",
        field: "amount",
        code: "INVALID_AMOUNT",
        message: "A positive amount is required before submitting for financial approval.",
      });
    }
    if (fields.documentDate && !/^\d{4}-\d{2}-\d{2}$/.test(fields.documentDate)) {
      issues.push({
        severity: "ERROR",
        field: "documentDate",
        code: "INVALID_DATE",
        message: "Document date must follow YYYY-MM-DD format.",
      });
    }
    const ccy = String(fields.currency || "").toUpperCase();
    if (!["IDR", "SAR", "USD"].includes(ccy)) {
      issues.push({
        severity: "ERROR",
        field: "currency",
        code: "UNSUPPORTED_CURRENCY",
        message: `Currency "${ccy || "EMPTY"}" must be IDR, SAR, or USD.`,
      });
    }
    if (fields.documentDate && fields.dueDate && fields.dueDate < fields.documentDate) {
      issues.push({
        severity: "ERROR",
        field: "dueDate",
        code: "DUE_BEFORE_INVOICE",
        message: "Due date cannot be earlier than the invoice date.",
      });
    }
  } else if (documentClass === "PASSPORT") {
    if (!fields.passportNumber || fields.passportNumber.length < 6) {
      issues.push({
        severity: "ERROR",
        field: "passportNumber",
        code: "MISSING_PASSPORT_NUMBER",
        message: "Valid passport number is required.",
      });
    }
    if (!fields.fullName || fields.fullName.trim().length < 2) {
      issues.push({
        severity: "WARNING",
        field: "fullName",
        code: "MISSING_NAME",
        message: "Passport holder name should be verified.",
      });
    }
    if (fields.expiryDate) {
      if (fields.expiryDate <= todayIso) {
        issues.push({
          severity: "ERROR",
          field: "expiryDate",
          code: "PASSPORT_EXPIRED",
          message: `Passport expired on ${fields.expiryDate}.`,
        });
      } else {
        const diffDays = Math.round(
          (Date.parse(`${fields.expiryDate}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86400000
        );
        if (diffDays < 180) {
          issues.push({
            severity: "WARNING",
            field: "expiryDate",
            code: "PASSPORT_EXPIRING_6M",
            message: `Passport expires in ${diffDays} days (under 6-month travel validity rule).`,
          });
        }
      }
    }
  } else if (documentClass === "HHR_TICKET") {
    if (!fields.ticketNumber && !fields.bookingReference) {
      issues.push({
        severity: "WARNING",
        field: "ticketNumber",
        code: "MISSING_TICKET_REF",
        message: "Neither HHR ticket number nor booking reference was detected.",
      });
    }
  } else {
    issues.push({
      severity: "WARNING",
      field: "documentClass",
      code: "UNCLASSIFIED_DOCUMENT",
      message: "Document class could not be determined automatically. Please select manually during review.",
    });
  }

  return issues;
}

export function detectIntakeDuplicates(params: {
  fileSha256: string;
  fields: ExtractedOcrFields;
  existingIntakes: Array<{ id: number; intakeCode: string; fileSha256: string; referenceNumber?: string | null; passportNumber?: string | null; ticketNumber?: string | null }>;
  existingBookings?: Array<{ id: number; reference: string }>;
  existingPayments?: Array<{ id: number; number: string }>;
  existingPassengers?: Array<{ id: number; fullName: string; passportNumber?: string | null }>;
  existingHhrTickets?: Array<{ id: number; ticketNumber?: string | null }>;
}): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  const norm = (s: string | null | undefined) => String(s || "").trim().toUpperCase().replace(/\s+/g, "");

  for (const prev of params.existingIntakes) {
    if (prev.fileSha256 === params.fileSha256) {
      matches.push({
        matchType: "EXACT_FILE_HASH",
        sourceTable: "ocr_document_intakes",
        recordId: prev.id,
        reference: prev.intakeCode,
        detail: `Exact identical file was already uploaded (${prev.intakeCode}).`,
      });
    }
  }

  const ref = norm(params.fields.referenceNumber);
  if (ref.length >= 4) {
    for (const bk of params.existingBookings || []) {
      if (norm(bk.reference) === ref) {
        matches.push({
          matchType: "REFERENCE_NUMBER",
          sourceTable: "bookings",
          recordId: bk.id,
          reference: bk.reference,
          detail: `Matches existing booking reference ${bk.reference}.`,
        });
      }
    }
    for (const pay of params.existingPayments || []) {
      if (norm(pay.number) === ref) {
        matches.push({
          matchType: "REFERENCE_NUMBER",
          sourceTable: "payments",
          recordId: pay.id,
          reference: pay.number,
          detail: `Matches existing payment number ${pay.number}.`,
        });
      }
    }
  }

  const pp = norm(params.fields.passportNumber);
  if (pp.length >= 6) {
    for (const pax of params.existingPassengers || []) {
      if (norm(pax.passportNumber) === pp) {
        matches.push({
          matchType: "PASSPORT_NUMBER",
          sourceTable: "umrah_passengers",
          recordId: pax.id,
          reference: pax.passportNumber || pp,
          detail: `Passport matches existing jamaah record: ${pax.fullName}.`,
        });
      }
    }
  }

  const tkt = norm(params.fields.ticketNumber);
  if (tkt.length >= 6) {
    for (const t of params.existingHhrTickets || []) {
      if (norm(t.ticketNumber) === tkt) {
        matches.push({
          matchType: "TICKET_NUMBER",
          sourceTable: "hhr_tickets",
          recordId: t.id,
          reference: t.ticketNumber || tkt,
          detail: `HHR ticket number already exists in database.`,
        });
      }
    }
  }

  return matches;
}
