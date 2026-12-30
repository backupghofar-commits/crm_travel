import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { GoogleGenAI } from '@google/genai';
import { db } from '../db/index.ts';
import {
  accountingAuditLogs,
  accounts,
  approvalRequests,
  bookings,
  hhrTickets,
  journalEntries,
  journalLines,
  ocrDocumentIntakes,
  parties,
  payments,
  remittanceTransfers,
  umrahPassengers,
} from '../db/schema.ts';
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
  type ApprovalRequestType,
  type ApprovalStatus,
  type DocumentClass,
  type ExtractedOcrFields,
} from '../lib/approvals-ocr.ts';
import { ocrFilePages } from '../lib/hhr-ocr-engine.ts';
import { scanFileForQr, sha256 } from '../lib/hhr-qr-engine.ts';
import { matchesMimeMagicBytes } from '../lib/upload-validation.ts';
import { buildManagementReportsBundle } from '../lib/management-reports.ts';
import { getVerifiedActor, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { extractRequestId, logSecurityEvent } from '../lib/security-log.ts';
import { requireFeatureEntitlement } from './admin-settings-routes.ts';

export const approvalsOcrRouter = Router();

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED_UPLOAD_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

const APPROVAL_TYPE_MAP = new Map(APPROVAL_TYPES.map((t) => [t.key, t]));

function makeCode(prefix: string): string {
  const year = new Date().getUTCFullYear();
  return `${prefix}-${year}-${randomUUID().slice(0, 6).toUpperCase()}`;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapIntakeSummary(row: typeof ocrDocumentIntakes.$inferSelect) {
  return {
    id: row.id,
    intakeCode: row.intakeCode,
    fileSha256: row.fileSha256,
    originalFileName: row.originalFileName,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    pgDocumentId: row.pgDocumentId,
    linkedBookingId: row.linkedBookingId,
    documentClass: row.documentClass as DocumentClass,
    classificationConfidence: Number(row.classificationConfidence || 0),
    ocrEngine: row.ocrEngine,
    meanConfidence: row.meanConfidence != null ? Number(row.meanConfidence) : null,
    rawText: row.rawText,
    qrPayloads: safeParseJson<string[]>(row.qrPayloadsJson, []),
    extractedFields: safeParseJson<ExtractedOcrFields>(row.extractedFieldsJson, {}),
    correctedFields: row.correctedFieldsJson
      ? safeParseJson<ExtractedOcrFields>(row.correctedFieldsJson, {})
      : null,
    validationIssues: safeParseJson<unknown[]>(row.validationIssuesJson, []),
    duplicateMatches: safeParseJson<unknown[]>(row.duplicateMatchJson, []),
    reviewStatus: row.reviewStatus,
    reviewedByEmail: row.reviewedByEmail,
    reviewedAt: row.reviewedAt,
    approvalRequestId: row.approvalRequestId,
    uploadedByEmail: row.uploadedByEmail,
    createdAt: row.createdAt,
  };
}

function mapApprovalRow(row: typeof approvalRequests.$inferSelect) {
  return {
    id: row.id,
    requestCode: row.requestCode,
    requestType: row.requestType as ApprovalRequestType,
    entityType: row.entityType,
    entityId: row.entityId,
    referenceLabel: row.referenceLabel,
    amountIdr: Number(row.amountIdr || 0),
    currency: row.currency,
    title: row.title,
    summary: row.summary,
    payload: safeParseJson<Record<string, unknown>>(row.payloadJson, {}),
    sourceOrigin: row.sourceOrigin,
    ocrIntakeId: row.ocrIntakeId,
    requiredRole: row.requiredRole,
    status: row.status as ApprovalStatus,
    requestedByUid: row.requestedByUid,
    requestedByEmail: row.requestedByEmail,
    requestedAt: row.requestedAt,
    reviewedByUid: row.reviewedByUid,
    reviewedByEmail: row.reviewedByEmail,
    reviewedAt: row.reviewedAt,
    decisionNote: row.decisionNote,
    auditTrail: safeParseJson<unknown[]>(row.auditTrailJson, []),
    createdAt: row.createdAt,
  };
}

/* ==========================================================================
   1. CENTRALIZED APPROVAL WORKFLOWS
   ========================================================================== */

approvalsOcrRouter.get('/', async (req, res) => {
  try {
    const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase();
    const typeFilter = String(req.query.type || 'ALL').trim().toUpperCase();

    const rows = await db
      .select()
      .from(approvalRequests)
      .orderBy(desc(approvalRequests.createdAt), desc(approvalRequests.id))
      .limit(300);

    const filtered = rows.filter((r) => {
      if (statusFilter !== 'ALL' && r.status.toUpperCase() !== statusFilter) return false;
      if (typeFilter !== 'ALL' && r.requestType.toUpperCase() !== typeFilter) return false;
      return true;
    });

    return res.json({
      approvalTypes: APPROVAL_TYPES,
      summary: {
        total: rows.length,
        pending: rows.filter((r) => r.status === 'PENDING').length,
        approved: rows.filter((r) => r.status === 'APPROVED').length,
        rejected: rows.filter((r) => r.status === 'REJECTED').length,
      },
      requests: filtered.map(mapApprovalRow),
    });
  } catch (err) {
    console.error('List approval requests error:', err);
    return res.status(500).json({ error: 'Unable to load approval queue.' });
  }
});

approvalsOcrRouter.post('/', requireFeatureEntitlement('approvalsWorkflow'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const requestType = String(body.requestType || '').trim().toUpperCase() as ApprovalRequestType;
    const meta = APPROVAL_TYPE_MAP.get(requestType);
    if (!meta) {
      return res.status(400).json({ error: 'Invalid approval requestType.' });
    }

    const sourceOrigin = String(body.sourceOrigin || 'MANUAL').trim().toUpperCase();
    try {
      assertHumanAuthorizedForFinancialPosting({ sourceOrigin });
    } catch (e) {
      return res.status(403).json({
        error: e instanceof Error ? e.message : 'AI cannot independently authorize requests.',
        code: 'AI_AUTOPOST_FORBIDDEN',
      });
    }

    const title = String(body.title || '').trim().slice(0, 220);
    if (!title) {
      return res.status(400).json({ error: 'Approval title is required.' });
    }

    const amountIdr = Number(body.amountIdr ?? 0);
    if (!Number.isFinite(amountIdr) || amountIdr < 0) {
      return res.status(400).json({ error: 'amountIdr must be a non-negative number.' });
    }

    const entityId =
      body.entityId != null && Number.isInteger(Number(body.entityId)) && Number(body.entityId) > 0
        ? Number(body.entityId)
        : null;

    const currency = String(body.currency || 'IDR').trim().toUpperCase().slice(0, 10);
    const safeCurrency = ['IDR', 'SAR', 'USD'].includes(currency) ? currency : 'IDR';
    const requestCode = makeCode('APR');
    const auditTrailJson = appendApprovalAuditEntry('[]', {
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'CREATED',
      note: String(body.summary || title).slice(0, 240),
    });

    const [created] = await db
      .insert(approvalRequests)
      .values({
        requestCode,
        requestType,
        entityType: String(body.entityType || meta.defaultEntityType).toUpperCase().slice(0, 32),
        entityId,
        referenceLabel: body.referenceLabel ? String(body.referenceLabel).slice(0, 120) : null,
        amountIdr: amountIdr.toFixed(2),
        currency: safeCurrency,
        title,
        summary: String(body.summary || '').slice(0, 1000),
        payloadJson: JSON.stringify(body.payload && typeof body.payload === 'object' ? body.payload : {}),
        sourceOrigin: sourceOrigin === 'SYSTEM' ? 'SYSTEM' : sourceOrigin === 'OCR_REVIEWED' ? 'OCR_REVIEWED' : 'MANUAL',
        ocrIntakeId:
          body.ocrIntakeId != null && Number.isInteger(Number(body.ocrIntakeId))
            ? Number(body.ocrIntakeId)
            : null,
        requiredRole: meta.requiredRole,
        status: 'PENDING',
        requestedByUid: actor.uid,
        requestedByEmail: actor.email,
        auditTrailJson,
      })
      .returning();

    return res.status(201).json({ request: mapApprovalRow(created) });
  } catch (err) {
    console.error('Create approval request error:', err);
    return res.status(500).json({ error: 'Unable to create approval request.' });
  }
});

approvalsOcrRouter.post('/:id/decision', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid approval request ID.' });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const action = String(body.action || '').trim().toUpperCase();
    if (action !== 'APPROVE' && action !== 'REJECT' && action !== 'CANCEL') {
      return res.status(400).json({ error: 'Action must be APPROVE, REJECT, or CANCEL.' });
    }
    const decisionNote = String(body.decisionNote || '').trim().slice(0, 800);
    if (action === 'REJECT' && !decisionNote) {
      return res.status(400).json({
        error: 'A rejection reason (decisionNote) is required.',
        code: 'DECISION_NOTE_REQUIRED',
      });
    }

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(approvalRequests)
        .where(eq(approvalRequests.id, id))
        .limit(1);

      if (!existing) {
        return { status: 404 as const, error: 'Approval request not found.' };
      }

      if (!canRoleDecideApproval(actor.role, existing.requiredRole)) {
        return {
          status: 403 as const,
          code: 'FORBIDDEN_APPROVAL_ROLE',
          error: `Role "${actor.role}" cannot decide this request (requires "${existing.requiredRole}" or admin).`,
        };
      }

      const nextStatus = canTransitionApprovalStatus(existing.status as ApprovalStatus, action);
      if (!nextStatus) {
        return {
          status: 409 as const,
          code: 'INVALID_APPROVAL_TRANSITION',
          error: `Cannot ${action} request in status ${existing.status}.`,
        };
      }

      let trail = appendApprovalAuditEntry(existing.auditTrailJson, {
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: action === 'APPROVE' ? 'APPROVED' : action === 'REJECT' ? 'REJECTED' : 'CANCELLED',
        note: decisionNote || `${action} by ${actor.email || actor.uid}`,
      });

      // Apply real linked side-effects ONLY on explicit human APPROVE
      let effectApplied: string | null = null;
      if (action === 'APPROVE' && existing.entityId != null) {
        if (
          (existing.requestType === 'PAYMENT_APPROVAL' || existing.requestType === 'REFUND_APPROVAL') &&
          existing.entityType === 'PAYMENT'
        ) {
          const [pay] = await tx.select().from(payments).where(eq(payments.id, existing.entityId)).limit(1);
          if (pay && pay.approvalStatus !== 'APPROVED') {
            await tx
              .update(payments)
              .set({
                approvalStatus: 'APPROVED',
                approvedByUid: actor.uid,
                approvedAt: new Date(),
              })
              .where(eq(payments.id, pay.id));
            effectApplied = `Payment ${pay.number} marked APPROVED.`;
          }
        } else if (existing.requestType === 'JOURNAL_APPROVAL' && existing.entityType === 'JOURNAL') {
          const [j] = await tx
            .select()
            .from(journalEntries)
            .where(eq(journalEntries.id, existing.entityId))
            .limit(1);
          if (j && j.status === 'DRAFT') {
            const lines = await tx
              .select()
              .from(journalLines)
              .where(eq(journalLines.journalEntryId, j.id));
            const dr = lines.reduce((s, l) => s + Number(l.idrDebit || 0), 0);
            const cr = lines.reduce((s, l) => s + Number(l.idrCredit || 0), 0);
            if (lines.length < 2 || Math.abs(dr - cr) >= 0.01) {
              return {
                status: 400 as const,
                code: 'UNBALANCED_JOURNAL',
                error: `Journal ${j.journalNumber} is not balanced (Debit ${dr} != Credit ${cr}).`,
              };
            }
            await tx
              .update(journalEntries)
              .set({ status: 'APPROVED', approvedByUid: actor.uid, approvedAt: new Date() })
              .where(eq(journalEntries.id, j.id));
            effectApplied = `Journal ${j.journalNumber} approved (ready for GL posting).`;
          }
        } else if (existing.requestType === 'VENDOR_SETTLEMENT_APPROVAL' && existing.entityType === 'REMITTANCE') {
          const [rem] = await tx
            .select()
            .from(remittanceTransfers)
            .where(eq(remittanceTransfers.id, existing.entityId))
            .limit(1);
          if (rem) {
            effectApplied = `Vendor remittance transfer #${rem.id} authorized for settlement.`;
          }
        } else if (existing.requestType === 'MASTER_DATA_CHANGE_APPROVAL' && existing.entityType === 'PARTY') {
          const payload = safeParseJson<Record<string, unknown>>(existing.payloadJson, {});
          const allowedUpdates: Record<string, string | number> = {};
          if (typeof payload.paymentTerms === 'number' && payload.paymentTerms >= 0 && payload.paymentTerms <= 365) {
            allowedUpdates.paymentTerms = Math.round(payload.paymentTerms);
          }
          if (typeof payload.status === 'string' && ['Active', 'Inactive', 'Blocked'].includes(payload.status)) {
            allowedUpdates.status = payload.status;
          }
          if (typeof payload.preferredCurrency === 'string' && ['IDR', 'SAR', 'USD'].includes(payload.preferredCurrency)) {
            allowedUpdates.preferredCurrency = payload.preferredCurrency;
          }
          if (Object.keys(allowedUpdates).length > 0) {
            await tx.update(parties).set(allowedUpdates).where(eq(parties.id, existing.entityId));
            effectApplied = `Party #${existing.entityId} master data updated (${Object.keys(allowedUpdates).join(', ')}).`;
          }
        }

        if (effectApplied) {
          trail = appendApprovalAuditEntry(trail, {
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: actor.role,
            action: 'POSTED_EFFECT',
            note: effectApplied,
          });
        }
      } else if (
        action === 'REJECT' &&
        existing.entityId != null &&
        existing.requestType === 'PAYMENT_APPROVAL' &&
        existing.entityType === 'PAYMENT'
      ) {
        await tx
          .update(payments)
          .set({ approvalStatus: 'REJECTED' })
          .where(eq(payments.id, existing.entityId));
      }

      const [updated] = await tx
        .update(approvalRequests)
        .set({
          status: nextStatus,
          reviewedByUid: actor.uid,
          reviewedByEmail: actor.email,
          reviewedAt: new Date(),
          decisionNote: decisionNote || null,
          auditTrailJson: trail,
          updatedAt: new Date(),
        })
        .where(eq(approvalRequests.id, id))
        .returning();

      await tx.insert(accountingAuditLogs).values({
        entityType: 'APPROVAL_REQUEST',
        entityId: id,
        action: `APPROVAL_${nextStatus}`,
        actorUid: actor.uid,
        actorEmail: actor.email,
        beforeJson: JSON.stringify({ status: existing.status }),
        afterJson: JSON.stringify({ status: nextStatus, effectApplied }),
        reason: decisionNote || `${existing.requestCode} ${nextStatus}`,
      });

      return { status: 200 as const, updated, effectApplied };
    });

    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error, code: (result as { code?: string }).code });
    }

    logSecurityEvent({
      level: 'info',
      event: 'approval_decision_recorded',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      detail: {
        approvalId: id,
        requestCode: result.updated.requestCode,
        decision: result.updated.status,
      },
    });

    return res.json({
      request: mapApprovalRow(result.updated),
      effectApplied: result.effectApplied,
    });
  } catch (err) {
    console.error('Approval decision error:', err);
    return res.status(500).json({ error: 'Unable to record approval decision.' });
  }
});

/* ==========================================================================
   2. AI / OCR & QR INTAKE DESK (REUSES ocrFilePages + scanFileForQr)
   ========================================================================== */

approvalsOcrRouter.get('/ocr/intakes', async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(ocrDocumentIntakes)
      .orderBy(desc(ocrDocumentIntakes.createdAt), desc(ocrDocumentIntakes.id))
      .limit(100);
    return res.json({ intakes: rows.map(mapIntakeSummary) });
  } catch (err) {
    console.error('List OCR intakes error:', err);
    return res.status(500).json({ error: 'Unable to load OCR document queue.' });
  }
});

approvalsOcrRouter.get('/ocr/intakes/:id/original', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid intake ID.' });
    }
    const [row] = await db
      .select()
      .from(ocrDocumentIntakes)
      .where(eq(ocrDocumentIntakes.id, id))
      .limit(1);
    if (!row) return res.status(404).json({ error: 'OCR intake not found.' });

    const bytes = Buffer.from(row.originalDataBase64, 'base64');
    const safeName = row.originalFileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Document-SHA256', row.fileSha256);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(bytes);
  } catch (err) {
    console.error('Download original OCR doc error:', err);
    return res.status(500).json({ error: 'Unable to retrieve original uploaded document.' });
  }
});

approvalsOcrRouter.post('/ocr/scan', requireFeatureEntitlement('aiOcrIntake'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const fileName = String(body.fileName || 'document').trim().slice(0, 255);
    const mimeType = String(body.mimeType || '').trim().toLowerCase();
    const rawBase64 = String(body.fileDataBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    const hintClass = String(body.documentClassHint || '').trim().toUpperCase();
    const linkedBookingId =
      body.linkedBookingId != null && Number.isInteger(Number(body.linkedBookingId))
        ? Number(body.linkedBookingId)
        : null;

    if (!ALLOWED_UPLOAD_MIMES.has(mimeType)) {
      return res.status(400).json({ error: 'Unsupported file type. Upload PDF, PNG, or JPEG.' });
    }
    if (!rawBase64) {
      return res.status(400).json({ error: 'Uploaded file payload is empty.' });
    }
    const bytes = Buffer.from(rawBase64, 'base64');
    if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) {
      return res.status(400).json({ error: 'File must be between 1 byte and 8 MB.' });
    }
    if (!matchesMimeMagicBytes(bytes, mimeType)) {
      return res.status(400).json({ error: 'File content does not match declared MIME type.' });
    }

    const fileSha256 = sha256(bytes);

    // 1. Reuse existing Tesseract + PDF.js text-layer engine
    let rawText = '';
    let meanConfidence: number | null = null;
    let ocrEngineLabel = 'TESSERACT';
    try {
      const ocrRes = await ocrFilePages(bytes, mimeType, { mode: 'auto', maxPages: 6 });
      rawText = ocrRes.pages.map((p) => p.rawText).join('\n').slice(0, 40000);
      const engines = Array.from(new Set(ocrRes.pages.map((p) => p.engine)));
      ocrEngineLabel = engines.length ? engines.join('+') : 'TESSERACT';
      const confs = ocrRes.pages
        .map((p) => p.meanConfidence)
        .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
      if (confs.length) {
        meanConfidence = Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 100) / 100;
      } else if (engines.includes('TEXT_LAYER')) {
        meanConfidence = 98;
      }
    } catch (ocrErr) {
      console.warn('OCR extraction warning (continuing with QR scan):', ocrErr);
      rawText = '';
    }

    // 2. Reuse existing jsQR + PDF XObject QR scanner
    let qrPayloads: string[] = [];
    try {
      const qrRes = await scanFileForQr(bytes, mimeType, { maxPages: 6, maxQrPerPage: 6 });
      qrPayloads = qrRes.findings
        .filter((f): f is Extract<typeof f, { status: 'DECODED' }> => f.status === 'DECODED')
        .map((f) => f.payload)
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
      if (qrPayloads.length > 0) {
        ocrEngineLabel = rawText ? `${ocrEngineLabel}+QR` : 'QR_ONLY';
      }
    } catch {
      // Non-fatal: continue with OCR text alone
    }

    // 3. Classify, extract fields, validate
    const classified =
      ['INVOICE', 'RECEIPT', 'PASSPORT', 'HHR_TICKET'].includes(hintClass)
        ? { documentClass: hintClass as DocumentClass, confidence: 100 }
        : classifyDocumentText(rawText, fileName, qrPayloads);

    const extractedFields = extractFieldsFromOcr(classified.documentClass, rawText, qrPayloads);
    const validationIssues = validateExtractedDocument(classified.documentClass, extractedFields);

    // 4. Duplicate detection across existing DB tables
    const [existingIntakes, existingBookings, existingPayments, existingPassengers, existingTickets] =
      await Promise.all([
        db
          .select({
            id: ocrDocumentIntakes.id,
            intakeCode: ocrDocumentIntakes.intakeCode,
            fileSha256: ocrDocumentIntakes.fileSha256,
            extractedFieldsJson: ocrDocumentIntakes.extractedFieldsJson,
          })
          .from(ocrDocumentIntakes)
          .limit(300),
        db.select({ id: bookings.id, reference: bookings.reference }).from(bookings).limit(500),
        db.select({ id: payments.id, number: payments.number }).from(payments).limit(500),
        db
          .select({
            id: umrahPassengers.id,
            fullName: umrahPassengers.fullName,
            passportNumber: umrahPassengers.passportNumber,
          })
          .from(umrahPassengers)
          .limit(500),
        db.select({ id: hhrTickets.id, ticketNumber: hhrTickets.ticketNumber }).from(hhrTickets).limit(500),
      ]);

    const duplicateMatches = detectIntakeDuplicates({
      fileSha256,
      fields: extractedFields,
      existingIntakes: existingIntakes.map((r) => {
        const f = safeParseJson<ExtractedOcrFields>(r.extractedFieldsJson, {});
        return {
          id: r.id,
          intakeCode: r.intakeCode,
          fileSha256: r.fileSha256,
          referenceNumber: f.referenceNumber,
          passportNumber: f.passportNumber,
          ticketNumber: f.ticketNumber,
        };
      }),
      existingBookings,
      existingPayments,
      existingPassengers,
      existingHhrTickets: existingTickets,
    });

    const intakeCode = makeCode('OCR');
    const [created] = await db
      .insert(ocrDocumentIntakes)
      .values({
        intakeCode,
        fileSha256,
        originalFileName: fileName,
        mimeType,
        fileSizeBytes: bytes.length,
        originalDataBase64: bytes.toString('base64'),
        linkedBookingId,
        documentClass: classified.documentClass,
        classificationConfidence: classified.confidence.toFixed(2),
        ocrEngine: ocrEngineLabel.slice(0, 48),
        meanConfidence: meanConfidence != null ? meanConfidence.toFixed(2) : null,
        rawText,
        qrPayloadsJson: JSON.stringify(qrPayloads),
        extractedFieldsJson: JSON.stringify(extractedFields),
        validationIssuesJson: JSON.stringify(validationIssues),
        duplicateMatchJson: JSON.stringify(duplicateMatches),
        // CRITICAL: Always enters NEEDS_REVIEW — never auto-posts!
        reviewStatus: 'NEEDS_REVIEW',
        uploadedByUid: actor.uid,
        uploadedByEmail: actor.email,
      })
      .returning();

    return res.status(201).json({ intake: mapIntakeSummary(created) });
  } catch (err) {
    console.error('OCR scan error:', err);
    return res.status(500).json({ error: 'Unable to scan and process document.' });
  }
});

approvalsOcrRouter.patch('/ocr/intakes/:id/review', async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid intake ID.' });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const [existing] = await db
      .select()
      .from(ocrDocumentIntakes)
      .where(eq(ocrDocumentIntakes.id, id))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'OCR intake not found.' });

    const nextClass = ['INVOICE', 'RECEIPT', 'PASSPORT', 'HHR_TICKET', 'UNKNOWN'].includes(
      String(body.documentClass || '').toUpperCase()
    )
      ? (String(body.documentClass).toUpperCase() as DocumentClass)
      : (existing.documentClass as DocumentClass);

    const correctedFields =
      body.correctedFields && typeof body.correctedFields === 'object'
        ? (body.correctedFields as ExtractedOcrFields)
        : safeParseJson<ExtractedOcrFields>(existing.extractedFieldsJson, {});

    const validationIssues = validateExtractedDocument(nextClass, correctedFields);
    const markVerified = body.markVerified !== false;
    const hasErrors = validationIssues.some((i) => i.severity === 'ERROR');
    if (markVerified && hasErrors) {
      return res.status(400).json({
        error: 'Resolve all validation errors before marking this document as human-verified.',
        code: 'VALIDATION_ERRORS_PRESENT',
        validationIssues,
      });
    }

    const [updated] = await db
      .update(ocrDocumentIntakes)
      .set({
        documentClass: nextClass,
        correctedFieldsJson: JSON.stringify(correctedFields),
        validationIssuesJson: JSON.stringify(validationIssues),
        reviewStatus: markVerified ? 'HUMAN_VERIFIED' : 'NEEDS_REVIEW',
        reviewedByUid: actor.uid,
        reviewedByEmail: actor.email,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(ocrDocumentIntakes.id, id))
      .returning();

    return res.json({ intake: mapIntakeSummary(updated) });
  } catch (err) {
    console.error('OCR review update error:', err);
    return res.status(500).json({ error: 'Unable to save human review corrections.' });
  }
});

approvalsOcrRouter.post('/ocr/intakes/:id/submit-approval', async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid intake ID.' });
    }
    const body = (req.body || {}) as Record<string, unknown>;

    const result = await db.transaction(async (tx) => {
      const [intake] = await tx
        .select()
        .from(ocrDocumentIntakes)
        .where(eq(ocrDocumentIntakes.id, id))
        .limit(1);
      if (!intake) return { status: 404 as const, error: 'OCR intake not found.' };

      try {
        assertHumanAuthorizedForFinancialPosting({
          sourceOrigin: 'OCR_REVIEWED',
          ocrReviewStatus: intake.reviewStatus,
        });
      } catch (e) {
        return {
          status: 409 as const,
          code: 'OCR_REVIEW_REQUIRED',
          error: e instanceof Error ? e.message : 'Human verification required before approval submission.',
        };
      }

      if (intake.approvalRequestId != null) {
        return {
          status: 409 as const,
          code: 'ALREADY_SUBMITTED',
          error: 'This OCR document has already been submitted for approval.',
        };
      }

      const fields = safeParseJson<ExtractedOcrFields>(
        intake.correctedFieldsJson || intake.extractedFieldsJson,
        {}
      );
      const reqType: ApprovalRequestType =
        intake.documentClass === 'RECEIPT'
          ? 'PAYMENT_APPROVAL'
          : intake.documentClass === 'INVOICE'
            ? 'INVOICE_APPROVAL'
            : ((String(body.requestType || 'INVOICE_APPROVAL').toUpperCase() as ApprovalRequestType));

      const meta = APPROVAL_TYPE_MAP.get(reqType) || APPROVAL_TYPES[0];
      const requestCode = makeCode('APR');
      const amountIdr = Number(fields.amount ?? 0) || 0;
      const currency = ['IDR', 'SAR', 'USD'].includes(String(fields.currency || '').toUpperCase())
        ? String(fields.currency).toUpperCase()
        : 'IDR';

      const [approval] = await tx
        .insert(approvalRequests)
        .values({
          requestCode,
          requestType: meta.key,
          entityType: 'OCR_DOCUMENT',
          entityId: intake.id,
          referenceLabel: fields.referenceNumber || intake.intakeCode,
          amountIdr: amountIdr.toFixed(2),
          currency,
          title: `${meta.label}: ${fields.referenceNumber || intake.originalFileName}`.slice(0, 220),
          summary: `Human-verified ${intake.documentClass} (${intake.intakeCode}) from ${intake.originalFileName}. SHA-256: ${intake.fileSha256.slice(0, 12)}...`,
          payloadJson: JSON.stringify({ intakeCode: intake.intakeCode, fields, fileSha256: intake.fileSha256 }),
          sourceOrigin: 'OCR_REVIEWED',
          ocrIntakeId: intake.id,
          requiredRole: meta.requiredRole,
          status: 'PENDING',
          requestedByUid: actor.uid,
          requestedByEmail: actor.email,
          auditTrailJson: appendApprovalAuditEntry('[]', {
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: actor.role,
            action: 'CREATED',
            note: `Submitted after human review of ${intake.intakeCode}`,
          }),
        })
        .returning();

      const [updatedIntake] = await tx
        .update(ocrDocumentIntakes)
        .set({
          reviewStatus: 'SUBMITTED_FOR_APPROVAL',
          approvalRequestId: approval.id,
          updatedAt: new Date(),
        })
        .where(eq(ocrDocumentIntakes.id, intake.id))
        .returning();

      return { status: 201 as const, approval, updatedIntake };
    });

    if (result.status !== 201) {
      return res.status(result.status).json({ error: result.error, code: (result as { code?: string }).code });
    }

    return res.status(201).json({
      approval: mapApprovalRow(result.approval),
      intake: mapIntakeSummary(result.updatedIntake),
    });
  } catch (err) {
    console.error('Submit OCR for approval error:', err);
    return res.status(500).json({ error: 'Unable to submit verified OCR document for approval.' });
  }
});

/* ==========================================================================
   3. READ-ONLY FINANCE ANALYSIS ASSISTANT (SERVER-SIDE GEMINI INTERACTIONS)
   ========================================================================== */

approvalsOcrRouter.post('/ai/analyze', requireRole('admin', 'finance'), requireFeatureEntitlement('aiFinanceAssistant'), async (req, res) => {
  try {
    const prompt = String((req.body as Record<string, unknown>)?.question || '').trim().slice(0, 1200);
    if (!prompt) {
      return res.status(400).json({ error: 'Please enter a finance analysis question.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable the Finance Analysis Assistant.',
        code: 'AI_KEY_MISSING',
      });
    }

    const today = new Date().toISOString().slice(0, 10);
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const [allParties, allAccounts, allBookings, allPayments, allJournals, allLines, pendingApprovals] =
      await Promise.all([
        db.select({ id: parties.id, name: parties.name, code: parties.code, kind: parties.kind, paymentTerms: parties.paymentTerms }).from(parties),
        db.select().from(accounts),
        db.select().from(bookings),
        db.select().from(payments),
        db.select().from(journalEntries),
        db.select().from(journalLines),
        db.select({ id: approvalRequests.id, status: approvalRequests.status }).from(approvalRequests),
      ]);

    const bundle = buildManagementReportsBundle(
      {
        parties: allParties,
        accounts: allAccounts,
        bookings: allBookings,
        payments: allPayments,
        journals: allJournals,
        journalLines: allLines,
      },
      { fromDate: yearStart, toDate: today, currency: 'ALL', audience: 'INTERNAL' }
    );

    const contextSnapshot = {
      period: { from: yearStart, to: today },
      kpis: bundle.kpis,
      topServices: bundle.serviceBreakdown.slice(0, 8),
      arAgingBuckets: bundle.arAging.buckets,
      apAgingBuckets: bundle.apAging?.buckets ?? null,
      glReconciliationErrors: bundle.glCrossCheck?.reconciliation.errorCount ?? 0,
      glReconciliationWarnings: bundle.glCrossCheck?.reconciliation.warningCount ?? 0,
      pendingApprovalsCount: pendingApprovals.filter((a) => a.status === 'PENDING').length,
    };

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are the read-only TAMIMA Finance Analysis Assistant. Answer strictly using the provided verified PostgreSQL/GL snapshot. You MUST respond concisely in plain business language (Indonesian or English matching the user question). Never fabricate numbers. Never claim to have approved, rejected, or posted any payment or journal — remind the user that human finance/admin approval is required for any financial action.',
      input: `Live Financial Snapshot (IDR Base):\n${JSON.stringify(contextSnapshot)}\n\nUser Question: ${prompt}`,
    });

    return res.json({
      answer: interaction.output_text || 'No analysis text was returned.',
      snapshotPeriod: contextSnapshot.period,
      readOnlyAdvisory: true,
    });
  } catch (err) {
    console.error('Finance Analysis Assistant error:', err);
    return res.status(502).json({
      error: 'Unable to complete finance analysis request from Gemini API.',
    });
  }
});
