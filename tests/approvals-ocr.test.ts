import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  APPROVAL_TYPES,
  appendApprovalAuditEntry,
  assertHumanAuthorizedForFinancialPosting,
  canRoleDecideApproval,
  canTransitionApprovalStatus,
  classifyDocumentText,
  detectIntakeDuplicates,
  extractFieldsFromOcr,
  validateExtractedDocument,
} from "../src/lib/approvals-ocr.ts";

test("all 6 centralized approval workflows are configured with explicit role rules", () => {
  const keys = APPROVAL_TYPES.map((t) => t.key);
  assert.deepEqual(keys, [
    "INVOICE_APPROVAL",
    "PAYMENT_APPROVAL",
    "REFUND_APPROVAL",
    "VENDOR_SETTLEMENT_APPROVAL",
    "JOURNAL_APPROVAL",
    "MASTER_DATA_CHANGE_APPROVAL",
  ]);
  const masterData = APPROVAL_TYPES.find((t) => t.key === "MASTER_DATA_CHANGE_APPROVAL");
  assert.equal(masterData?.requiredRole, "admin");
});

test("role-based approval permissions enforce admin/finance segregation", () => {
  assert.equal(canRoleDecideApproval("admin", "admin"), true);
  assert.equal(canRoleDecideApproval("admin", "finance"), true);
  assert.equal(canRoleDecideApproval("finance", "finance"), true);
  assert.equal(canRoleDecideApproval("finance", "admin"), false);
  assert.equal(canRoleDecideApproval("staff", "finance"), false);
  assert.equal(canRoleDecideApproval("viewer", "finance"), false);
  assert.equal(canRoleDecideApproval("user", "admin"), false);
});

test("human-in-the-loop controls forbid AI auto-posting and unreviewed OCR submission", () => {
  assert.throws(
    () => assertHumanAuthorizedForFinancialPosting({ sourceOrigin: "AI_AUTO" }),
    /AI_AUTOPOST_FORBIDDEN/
  );
  assert.throws(
    () => assertHumanAuthorizedForFinancialPosting({ sourceOrigin: "OCR_UNREVIEWED" }),
    /AI_AUTOPOST_FORBIDDEN/
  );
  assert.throws(
    () =>
      assertHumanAuthorizedForFinancialPosting({
        sourceOrigin: "OCR_REVIEWED",
        ocrReviewStatus: "NEEDS_REVIEW",
      }),
    /OCR_REVIEW_REQUIRED/
  );
  assert.doesNotThrow(() =>
    assertHumanAuthorizedForFinancialPosting({
      sourceOrigin: "OCR_REVIEWED",
      ocrReviewStatus: "HUMAN_VERIFIED",
    })
  );
  assert.doesNotThrow(() =>
    assertHumanAuthorizedForFinancialPosting({
      sourceOrigin: "OCR_REVIEWED",
      ocrReviewStatus: "SUBMITTED_FOR_APPROVAL",
    })
  );
  assert.doesNotThrow(() =>
    assertHumanAuthorizedForFinancialPosting({ sourceOrigin: "MANUAL" })
  );
});

test("approval status transitions prevent re-deciding finalized requests and preserve audit trail", () => {
  assert.equal(canTransitionApprovalStatus("PENDING", "APPROVE"), "APPROVED");
  assert.equal(canTransitionApprovalStatus("PENDING", "REJECT"), "REJECTED");
  assert.equal(canTransitionApprovalStatus("PENDING", "CANCEL"), "CANCELLED");
  assert.equal(canTransitionApprovalStatus("APPROVED", "REJECT"), null);
  assert.equal(canTransitionApprovalStatus("REJECTED", "APPROVE"), null);
  assert.equal(canTransitionApprovalStatus("CANCELLED", "APPROVE"), null);

  const trail1 = appendApprovalAuditEntry("[]", {
    actorUid: "u1",
    actorEmail: "ops@tamima.test",
    actorRole: "staff",
    action: "CREATED",
    note: "Submitted invoice",
    at: "2026-12-01T08:00:00.000Z",
  });
  const trail2 = appendApprovalAuditEntry(trail1, {
    actorUid: "u2",
    actorEmail: "finance@tamima.test",
    actorRole: "finance",
    action: "APPROVED",
    note: "Verified against contract",
    at: "2026-12-01T09:00:00.000Z",
  });
  const parsed = JSON.parse(trail2);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].action, "CREATED");
  assert.equal(parsed[1].action, "APPROVED");
  assert.equal(parsed[1].actorRole, "finance");
});

test("document classifier distinguishes invoice, receipt, passport, HHR ticket, and unknown", () => {
  assert.equal(
    classifyDocumentText("TAX INVOICE\nInvoice No: INV-2026-001\nDue Date: 2026-12-30\nTotal Due: IDR 12.500.000").documentClass,
    "INVOICE"
  );
  assert.equal(
    classifyDocumentText("BUKTI TRANSFER BERHASIL\nPayment Confirmation\nTransaction ID: TRX-8821\nAmount: RP 5.000.000").documentClass,
    "RECEIPT"
  );
  assert.equal(
    classifyDocumentText("PASSPORT REPUBLIC OF INDONESIA\nP<IDNSANTOSO<<BUDI<<<<<<<<<<<<<<<<<<<\nA123456780IDN9001015M3201015<<<<<<04").documentClass,
    "PASSPORT"
  );
  assert.equal(
    classifyDocumentText("Haramain High Speed Railway\nMAKKAH to MADINAH\nTrain No: 1204\nTicket No: HHR-998877").documentClass,
    "HHR_TICKET"
  );
  assert.equal(classifyDocumentText("Random memo with no financial signals").documentClass, "UNKNOWN");
});

test("OCR field extractors parse invoice, receipt, TD3 passport MRZ, and HHR ticket accurately", () => {
  const inv = extractFieldsFromOcr(
    "INVOICE",
    "INVOICE\nInvoice No: INV-2026-771\nInvoice Date: 15/12/2026\nDue Date: 30/12/2026\nVendor: Al Hidayah Hotel\nGrand Total: IDR 12.500.000\nPPN: IDR 1.250.000"
  );
  assert.equal(inv.referenceNumber, "INV-2026-771");
  assert.equal(inv.documentDate, "2026-12-15");
  assert.equal(inv.dueDate, "2026-12-30");
  assert.equal(inv.currency, "IDR");
  assert.equal(inv.amount, 12500000);
  assert.equal(inv.taxAmount, 1250000);
  assert.match(inv.counterpartyName || "", /Al Hidayah/i);

  const rcpt = extractFieldsFromOcr(
    "RECEIPT",
    "RECEIPT\nReceipt No: RCP-2026-09\nPayment Date: 2026-12-20\nPaid To: PT Tamima Travel\nBank Transfer\nAmount: SAR 4,500.50"
  );
  assert.equal(rcpt.referenceNumber, "RCP-2026-09");
  assert.equal(rcpt.documentDate, "2026-12-20");
  assert.equal(rcpt.currency, "SAR");
  assert.equal(rcpt.amount, 4500.5);
  assert.equal(rcpt.paymentMethod, "Bank Transfer");

  const pp = extractFieldsFromOcr(
    "PASSPORT",
    "PASSPORT\nP<IDNSANTOSO<<BUDI<<<<<<<<<<<<<<<<<<<<<<<<<<\nC1234567<4IDN9005128M3008156<<<<<<<<<<<<<<02"
  );
  assert.equal(pp.fullName, "BUDI SANTOSO");
  assert.equal(pp.passportNumber, "C1234567");
  assert.equal(pp.nationality, "IDN");
  assert.equal(pp.dateOfBirth, "1990-05-12");
  assert.equal(pp.gender, "M");
  assert.equal(pp.expiryDate, "2030-08-15");
  assert.equal(pp.mrzValid, true);

  const hhr = extractFieldsFromOcr(
    "HHR_TICKET",
    "Haramain High Speed Railway\nMAKKAH to MADINAH\nTrain No: 1204\nDeparture: 2026-12-28\nTotal: SAR 150.00",
    ["TICKET NO: HHR-778899\nPNR: AB12CD"]
  );
  assert.equal(hhr.ticketNumber, "HHR-778899");
  assert.equal(hhr.bookingReference, "AB12CD");
  assert.equal(hhr.trainNumber, "1204");
  assert.equal(hhr.route, "MAKKAH -> MADINAH");
  assert.equal(hhr.currency, "SAR");
  assert.equal(hhr.amount, 150);
});

test("data validator catches invalid amounts, reversed dates, unsupported currency, and expiring passports", () => {
  const invIssues = validateExtractedDocument("INVOICE", {
    amount: 0,
    currency: "EUR",
    documentDate: "2026-12-20",
    dueDate: "2026-12-10",
  });
  const codes = invIssues.map((i) => i.code);
  assert.ok(codes.includes("INVALID_AMOUNT"));
  assert.ok(codes.includes("UNSUPPORTED_CURRENCY"));
  assert.ok(codes.includes("DUE_BEFORE_INVOICE"));
  assert.ok(codes.includes("MISSING_REFERENCE"));

  const expiredIssues = validateExtractedDocument(
    "PASSPORT",
    { passportNumber: "C1234567", fullName: "Budi", expiryDate: "2025-01-01" },
    "2026-12-26"
  );
  assert.ok(expiredIssues.some((i) => i.code === "PASSPORT_EXPIRED" && i.severity === "ERROR"));

  const expiringSoonIssues = validateExtractedDocument(
    "PASSPORT",
    { passportNumber: "C1234567", fullName: "Budi", expiryDate: "2027-03-01" },
    "2026-12-26"
  );
  assert.ok(expiringSoonIssues.some((i) => i.code === "PASSPORT_EXPIRING_6M" && i.severity === "WARNING"));
});

test("duplicate detector flags exact SHA-256 hash, reference, passport, and HHR ticket collisions", () => {
  const dupes = detectIntakeDuplicates({
    fileSha256: "abc123",
    fields: {
      referenceNumber: "INV-2026-001",
      passportNumber: "C1234567",
      ticketNumber: "HHR-778899",
    },
    existingIntakes: [{ id: 1, intakeCode: "OCR-2026-001", fileSha256: "abc123" }],
    existingBookings: [{ id: 10, reference: "INV-2026-001" }],
    existingPayments: [{ id: 20, number: "INV-2026-001" }],
    existingPassengers: [{ id: 30, fullName: "Budi Santoso", passportNumber: "C1234567" }],
    existingHhrTickets: [{ id: 40, ticketNumber: "HHR-778899" }],
  });
  const types = new Set(dupes.map((d) => d.matchType));
  assert.ok(types.has("EXACT_FILE_HASH"));
  assert.ok(types.has("REFERENCE_NUMBER"));
  assert.ok(types.has("PASSPORT_NUMBER"));
  assert.ok(types.has("TICKET_NUMBER"));
  assert.equal(dupes.length, 5);
});

test("migration, rollback, OCR reuse, and server security guardrails remain intact", () => {
  const migSql = readFileSync("migrations/0004_approvals_ocr.sql", "utf8");
  const rbSql = readFileSync("migrations/0004_approvals_ocr_rollback.sql", "utf8");
  assert.match(migSql, /chk_approval_no_ai_auto CHECK \(source_origin <> 'AI_AUTO'\)/);
  assert.match(rbSql, /DROP TABLE IF EXISTS public\.approval_requests;/);
  assert.match(rbSql, /DROP TABLE IF EXISTS public\.ocr_document_intakes;/);

  const routes = readFileSync("src/server/approvals-ocr-routes.ts", "utf8");
  assert.match(routes, /import \{ ocrFilePages \} from '\.\.\/lib\/hhr-ocr-engine\.ts'/);
  assert.match(routes, /import \{ scanFileForQr, sha256 \} from '\.\.\/lib\/hhr-qr-engine\.ts'/);
  assert.match(routes, /X-Document-SHA256/);
  assert.match(routes, /X-Content-Type-Options', 'nosniff'/);
  assert.match(routes, /ai\.interactions\.create/);
  assert.match(routes, /model: 'gemini-helium'/);
  assert.match(routes, /store: false/);
  assert.match(routes, /approvalsOcrRouter\.post\('\/:id\/decision', requireRole\('admin', 'finance'\)/);
  assert.match(routes, /approvalsOcrRouter\.post\('\/ai\/analyze', requireRole\('admin', 'finance'\)/);
  assert.doesNotMatch(routes, /createWorker\(/); // Must not duplicate Tesseract pipeline
  assert.doesNotMatch(routes, /decodedText/); // Must read QrFinding.payload

  const api = readFileSync("src/server/api.ts", "utf8");
  const authIdx = api.indexOf("apiRouter.use(requireAuth)");
  const viewerIdx = api.indexOf("apiRouter.use(blockViewerWrites)");
  const approvalsIdx = api.indexOf("apiRouter.use('/approvals', approvalsOcrRouter)");
  assert.ok(authIdx > 0 && viewerIdx > 0 && approvalsIdx > authIdx && approvalsIdx > viewerIdx);

  const nav = readFileSync("src/lib/erp-nav.ts", "utf8");
  assert.match(nav, /\/approvals/);
});
