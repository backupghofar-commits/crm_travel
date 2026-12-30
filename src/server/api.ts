import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import {
  accountingAuditLogs,
  accounts,
  appSettings,
  bookings,
  businessLeads,
  documents,
  feeLedger,
  fiscalPeriods,
  hhrBookings,
  journalEntries,
  journalLines,
  parties,
  payments,
  remittances,
  remittanceTransfers,
  users,
} from '../db/schema.ts';
import { divAndRound, mulDecimals, roundDecimal, toDbNumeric2, toDbRate6, type SupportedCurrency } from '../lib/decimal-money.ts';
import type { FeeCategory, VendorSettlementModel } from '../lib/multi-currency-payment-engine.ts';
import {
  AccountingServiceError,
  authorizeClientFeeCharge,
  backfillLegacyAccountingJournals,
  listFiscalPeriods,
  closeFiscalPeriod,
  reopenFiscalPeriod,
  upsertFxRate,
  executeUnrealizedFxRevaluation,
  postBookingRecognitionAccounting,
  reverseBookingRecognitionAccounting,
  postRemittanceClearingDeliveryAccounting,
  reclassifyClientAdvanceToArAccounting,
  postVendorAdvanceToApClearingAccounting,
  postClientPayInAccounting,
  postClientRefundAccounting,
  postManualJournalEntry,
  createDraftJournalEntry,
  approveJournalEntryById,
  postApprovedJournalEntryById,
  discardDraftJournalEntryById,
  reverseJournalEntryById,
  recordImmutableJournalAttempt,
  postStandaloneCompanyFeeAccounting,
  postVendorPayoutAccounting,
  reversePaymentAccounting,
  resolveBookingContractRates,
  syncOpeningBalanceEquityAccount,
} from './services/accounting-service.ts';
import {
  listBankStatements,
  createBankStatementWithLines,
  autoMatchBankStatement,
  matchBankStatementLine,
  unmatchBankStatementLine,
  bookBankStatementFee,
  finalizeBankStatement,
} from './services/bank-reconciliation-service.ts';
import {
  PHASE5_REPORT_TYPES,
  generatePhase5Report,
  previewUnrealizedFxRevaluation,
  queryAccountingHubOverview,
  type Phase5ReportType,
} from './services/accounting-reports-service.ts';
import {
  buildClientInvoiceXlsxBuffer,
  buildClientReceiptXlsxBuffer,
  buildFeeLedgerXlsxBuffer,
  buildPhase5ReportXlsxBuffer,
  buildStatementXlsxBuffer,
  type FeeLedgerExportRow,
} from '../lib/accounting-exports.ts';
import { normalizeLeadPayload } from '../lib/lead-tracker.ts';
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  ASIA_SPECIAL_RATE,
  ensureSeed,
  getAttachment,
  getCompanyBrandingAsset,
  getCompanyFullBackup,
  getSettings,
  getWorkspaceData,
  isBrandingAssetRef,
  n,
  sanitizeSafeImageDataUrl,
  saveSettings,
  setAsNewCompany,
  today,
  verifyBackupPayloadIntegrity,
  type BrandingAssetKind,
  type CompanyProfile,
  type NewCompanyOptions,
} from '../lib/finance.ts';
import {
  sanitizeHotelMasterList,
  type HotelMasterItem,
} from '../lib/hotel-master.ts';
import {
  getServiceDisplayLabel,
  isOtherService,
  isServiceKey,
  normalizeServiceKey,
  normalizeTimeHHmm,
  SERVICE_FORMULAS,
  sumLaComponentsDecimal,
  sumLaSummaryItemsDecimal,
  normalizeLaSummaryItems,
  computeLaSummaryItems,
  isLaSummaryMode,
  extractLaB2bLink,
  type LaB2bRevenueMode,
  visaArmadaPerPax,
  computeHotelRoomItems,
  computeLaComponents,
  detectLaDoubleBookings,
  computeTenorSchedule,
  getDefaultManualRate,
  evaluateVendorPayoutGuard,
  convertPaymentToOriginCurrency,
  resolveBookingOriginRate,
  computeBookingSideProgress,
  isBookingCancelled,
  isPaymentPendingVendorDelivery,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
  isClientRefundPayment,
  isAgentAdminFeeChargePayment,
  isPaymentAdminFeeChargedToAgent,
  extractAgentAdminChargeMeta,
  buildAgentAdminChargeNoteTag,
  buildParentChargedToAgentTag,
  upsertAdminFeeNoteTag,
  computeRemittanceMinAdminFeeBaseIdr,
  resolveDefaultAdminAllocationAccount,
  syncServiceDetailsWithAverageRates,
  normalizeContactPersonName,
  normalizeContactPersonPhone,
  normalizeHcnResvNumber,
  normalizeTripType,
  normalizeSeatClass,
  formatTripTypeLabel,
  formatSeatClassLabel,
  normalizeBookingAdjustments,
  computeBookingAdjustments,
  formatBookingAdjustmentsSummary,
  extractBookingContactPerson,
  extractBookingHcnResv,
  VILLA_MAX_PAX_PER_UNIT,
  type BookingAdjustmentItem,
  type BookingEditLogChange,
  type BookingEditLogEntry,
  type HotelPropertyType,
  type HotelRoomItem,
  type LaBookingMode,
  type LaComponentItem,
  type LaComponentType,
  type LaSummaryLineItem,
  type ServiceDetails,
  type PaymentTenor,
} from '../lib/calc.ts';
import { extractRequestId, logSecurityEvent, sanitizeErrorMessage } from '../lib/security-log.ts';
import { matchesMimeMagicBytes } from '../lib/upload-validation.ts';
import {
  computeRefundableByOriginalPayment,
  formatRefundReferenceTag,
  normalizeServicePackagesList,
  validateServicePackageInput,
  type ServicePackage,
} from '../lib/crm-consolidation.ts';
import { umrahRouter } from './umrah-routes.ts';
import { travelDocsRouter } from './travel-docs-routes.ts';
import { cashDeskRouter } from './cash-desk-routes.ts';
import { refundSaldoRouter } from './refund-saldo-routes.ts';
import { accountingStatementsRouter } from './accounting-statements-routes.ts';
import { managementReportsRouter } from './management-reports-routes.ts';
import { approvalsOcrRouter } from './approvals-ocr-routes.ts';
import { hotelEsignProtectedRouter } from './hotel-esign-routes.ts';
import { adminSettingsRouter } from './admin-settings-routes.ts';
import { detectDuplicatePaymentAllocation } from '../lib/cash-desk.ts';
import {
  buildClFromBooking,
  buildInvoiceFromBooking,
  buildInvoiceLinesFromBooking,
  buildReceiptFromBookingOrPayment,
  buildVoucherFromBooking,
  computeInvoiceTotals,
  computeLine,
  DEFAULT_IMPORTANT_NOTICE,
  DEFAULT_INVOICE_TERMS,
  DEFAULT_PRODUCT_DETAIL,
  invoiceToXls,
  normalizeInvoice,
  normalizeInvoiceCurrency,
  normalizeConfirmationLetter,
  normalizeCashReceipt,
  normalizeDocumentDesign,
  syncSavedDocumentWithBooking,
  type DocumentDesignSettings,
  terbilangId,
} from '../lib/invoice.ts';
import {
  addHhrSourceDocument,
  createHhrBooking,
  getHhrBookingTreeByCode,
  normalizeBookingCode,
} from '../lib/hhr.ts';
import { getHhrManageData, HhrManageInputError } from '../lib/hhr-manage.ts';
import {
  extractQrForSourceDocument,
  getHhrQrExtraction,
  readHhrQrHdImage,
  readHhrQrOriginalImage,
  HhrQrInputError,
  HhrQrNotFoundError,
} from '../lib/hhr-qr.ts';
import { deduplicateQrAssets, type QrAssetView } from '../lib/hhr-ticket-model.ts';
import { QrProcessingError } from '../lib/hhr-qr-engine.ts';
import {
  extractOcrForSourceDocument,
  getHhrOcrExtraction,
  updateHhrOcrPageManualFields,
  HhrOcrInputError,
  HhrOcrNotFoundError,
} from '../lib/hhr-ocr.ts';
import { OcrProcessingError, ocrFilePages } from '../lib/hhr-ocr-engine.ts';
import {
  parseCsvBufferToRows,
  parseJamaahManifestFromSpreadsheetRows,
  parseJamaahManifestFromText,
  type ManifestScanResult,
} from '../lib/manifest-scanner.ts';
import {
  buildMasterBookingExportFile,
  parseMasterUploadBuffer,
  planMasterBookingImport,
  type MasterImportOptions,
  type MasterImportPlan,
} from '../lib/master-booking-transfer.ts';
import type { BookingDocCategory } from '../lib/firebase.ts';
import { updateHhrSourceDocumentProcessing } from '../lib/hhr.ts';
import {
  getReconciledBooking,
  getReconciliationForScope,
  HhrReconcileInputError,
  HhrReconcileNotFoundError,
  reconcileScope,
} from '../lib/hhr-reconcile.ts';
import {
  countScans,
  listScanHistory,
  performScan,
  ScanInputError,
} from '../lib/hhr-scan.ts';
import {
  archiveHhrReconciliations,
  deleteHhrReconciliations,
  getHhrTicketView,
  getHhrTicketViewsByBookingCode,
  listHhrTicketViews,
  updateHhrTicketPrice,
  updateHhrTicketFields,
  HhrTicketInputError,
  HhrTicketNotFoundError,
} from '../lib/hhr-ticket-view.ts';
import { buildHhrTicketPdf, type PdfQrImage } from '../lib/hhr-ticket-pdf.ts';
import type { HhrTicketView } from '../lib/hhr-ticket-model.ts';
import {
  listHhrAudit,
  recordHhrAudit,
  HhrAuditInputError,
} from '../lib/hhr-audit.ts';
import { randomUUID } from 'node:crypto';
import {
  requireAuth,
  requireRole,
  blockViewerWrites,
  getVerifiedActor,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  APP_USER_ROLES,
  isBootstrappedAdminEmail,
  normalizeAppUserRole,
  type AppUserRole,
} from '../db/users.ts';

export const apiRouter = Router();

const CURRENCIES = ['SAR', 'USD', 'IDR'];
const TYPES = ['INVOICE', 'VOUCHER', 'CL', 'RECEIPT', 'LETTER', 'OTHER'] as const;
type DocType = (typeof TYPES)[number];
const PREFIX: Record<DocType, string> = {
  INVOICE: 'INV',
  VOUCHER: 'VCH',
  CL: 'CL',
  RECEIPT: 'KWT',
  LETTER: 'LTR',
  OTHER: 'DOC',
};
const day = () => new Date().toISOString().slice(0, 10);
const safeFileName = (name: unknown) =>
  String(name || 'document').replace(/[\\/\r\n\0]/g, '_').slice(0, 255);

const parsePositiveInt = (value: unknown): number | null => {
  const num = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isInteger(num) && num > 0 ? num : null;
};

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_OTHER_DOC_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const ALLOWED_HHR_IMPORT_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

class ApiHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
  }
}

const parseServiceDetails = (raw: string | null | undefined): Partial<ServiceDetails> & Record<string, unknown> => {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Partial<ServiceDetails> & Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

const ALLOWED_BRANDING_KINDS = new Set<BrandingAssetKind>(['logo', 'favicon', 'stamp', 'signature']);

async function sendBrandingAssetResponse(req: Request, res: Response, kind: BrandingAssetKind, isPublic: boolean) {
  try {
    if (!ALLOWED_BRANDING_KINDS.has(kind)) {
      return res.status(404).json({ error: 'Branding asset not found.' });
    }
    const asset = await getCompanyBrandingAsset(kind);
    if (!asset) {
      return res.status(404).json({ error: 'Branding asset is empty.' });
    }
    const quotedEtag = `"${asset.etag}"`;
    res.setHeader('ETag', quotedEtag);
    res.setHeader(
      'Cache-Control',
      isPublic ? 'public, max-age=300, stale-while-revalidate=3600' : 'private, no-store'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const ifNoneMatch = String(req.headers['if-none-match'] || '').replace(/W\//g, '').trim();
    if (ifNoneMatch === quotedEtag || ifNoneMatch === asset.etag) {
      return res.status(304).end();
    }
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Length', String(asset.buffer.length));
    return res.send(asset.buffer);
  } catch (error) {
    console.error('Branding asset error:', error);
    return res.status(500).json({ error: 'Unable to load branding asset.' });
  }
}

// Health check (public)
apiRouter.get('/health', async (_req, res) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false });
  }
});

// Public branding assets required before sign-in (login screen & favicon)
apiRouter.get('/settings/asset/logo', (req, res) => void sendBrandingAssetResponse(req, res, 'logo', true));
apiRouter.get('/settings/asset/favicon', (req, res) => void sendBrandingAssetResponse(req, res, 'favicon', true));

// All remaining /api routes require a verified Firebase ID token and enforce viewer read-only access
apiRouter.use(requireAuth);
apiRouter.use(blockViewerWrites);
apiRouter.use('/umrah', umrahRouter);
apiRouter.use('/travel-docs', travelDocsRouter);
apiRouter.use('/cash-desk', cashDeskRouter);
apiRouter.use('/refund-saldo', refundSaldoRouter);
apiRouter.use('/accounting/statements', accountingStatementsRouter);
apiRouter.use('/management-reports', managementReportsRouter);
apiRouter.use('/approvals', approvalsOcrRouter);
apiRouter.use('/', hotelEsignProtectedRouter);
apiRouter.use('/admin-settings', adminSettingsRouter);

// Authenticated user session & RBAC administration
apiRouter.get('/auth/me', (req, res) => {
  const authReq = req as AuthRequest;
  return res.json({ user: authReq.appUser });
});

apiRouter.get('/users', requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        active: users.active,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.id));
    return res.json({ users: rows });
  } catch (error) {
    console.error('List users error:', error);
    return res.status(500).json({ error: 'Unable to load users.' });
  }
});

apiRouter.patch('/users/:id/role', requireRole('admin'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid user ID.' });
    const body = req.body || {};

    const hasRole = body.role !== undefined;
    const hasActive = body.active !== undefined;
    if (!hasRole && !hasActive) {
      return res.status(400).json({ error: 'Provide role and/or active status to update.' });
    }

    let nextRole: AppUserRole | undefined;
    if (hasRole) {
      const rawRole = String(body.role || '').trim().toLowerCase();
      if (!(APP_USER_ROLES as readonly string[]).includes(rawRole)) {
        return res.status(400).json({ error: `Role must be one of: ${APP_USER_ROLES.join(', ')}.` });
      }
      nextRole = rawRole as AppUserRole;
    }

    let nextActive: boolean | undefined;
    if (hasActive) {
      if (typeof body.active !== 'boolean') {
        return res.status(400).json({ error: 'active must be a boolean.' });
      }
      nextActive = body.active;
    }

    const updated = await db.transaction(async (tx) => {
      const [target] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      if (!target) throw new ApiHttpError(404, 'User not found.');

      const targetCurrentRole = normalizeAppUserRole(target.role);
      const targetFinalRole = nextRole ?? targetCurrentRole;
      const targetFinalActive = nextActive ?? Boolean(target.active);

      if (target.uid === actor.uid && (targetFinalRole !== 'admin' || !targetFinalActive)) {
        throw new ApiHttpError(400, 'You cannot demote or deactivate your own admin account.');
      }
      if (isBootstrappedAdminEmail(target.email) && (targetFinalRole !== 'admin' || !targetFinalActive)) {
        throw new ApiHttpError(400, 'The primary owner admin account cannot be demoted or deactivated.');
      }
      if (targetCurrentRole === 'admin' && Boolean(target.active) && (targetFinalRole !== 'admin' || !targetFinalActive)) {
        const activeAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.active, true)));
        if (activeAdmins.length <= 1) {
          throw new ApiHttpError(400, 'Cannot demote or deactivate the last active admin.');
        }
      }

      const [saved] = await tx
        .update(users)
        .set({ role: targetFinalRole, active: targetFinalActive })
        .where(eq(users.id, target.id))
        .returning({
          id: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          active: users.active,
          createdAt: users.createdAt,
        });
      return saved;
    });

    logSecurityEvent({
      event: 'admin_role_updated',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      targetType: 'user',
      targetId: updated.id,
      detail: {
        targetEmail: updated.email,
        role: updated.role,
        active: updated.active,
      },
    });

    return res.json({ user: updated });
  } catch (error) {
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error('Update user role error:', error);
    return res.status(500).json({ error: 'Unable to update user role.' });
  }
});

// Idempotent historical GL backfill endpoint (admin / finance)
apiRouter.post('/accounting/backfill-legacy', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const dryRun = req.body?.dryRun === true;
    const report = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7305, 1)`);
      return backfillLegacyAccountingJournals(tx, {
        dryRun,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });
    });
    return res.json({ ok: true, report });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Legacy GL backfill error:', error);
    return res.status(500).json({ error: 'Gagal menjalankan backfill jurnal historis.' });
  }
});

// Workspace overview data
apiRouter.get('/workspace', async (_req, res) => {
  try {
    const data = await getWorkspaceData();
    res.json(data);
  } catch (error) {
    console.error('Workspace error:', error);
    res.status(500).json({ error: 'Unable to load workspace' });
  }
});

const ALLOWED_BOOKING_FEE_CATEGORIES = new Set<FeeCategory>([
  'BANK_WIRE',
  'INTERMEDIARY',
  'ADMIN',
  'CORRESPONDENT',
]);

function normalizeBookingComponents(
  rawItems: Array<Record<string, unknown>>,
  fallbackName: string
): LaComponentItem[] {
  return rawItems.map((item, idx) => {
    const qtyNum = Number(item.quantity);
    const durNum = Number(item.daysOrNights);
    const sRateNum = Number(item.sellRate);
    const cRateNum = Number(item.costRate);
    const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 0;
    const daysOrNights = Number.isFinite(durNum) && durNum > 0 ? durNum : 1;
    const sRate = Number.isFinite(sRateNum) && sRateNum > 0 ? sRateNum : 0;
    const cRate = Number.isFinite(cRateNum) && cRateNum > 0 ? cRateNum : 0;
    const factor = mulDecimals(qty, daysOrNights);
    const subSell = Number(roundDecimal(mulDecimals(factor, sRate), 2, 'HALF_UP'));
    const subCost = Number(roundDecimal(mulDecimals(factor, cRate), 2, 'HALF_UP'));
    const unitRaw = String(item.unit || 'unit').trim().slice(0, 30);
    return {
      id: String(item.id || `cmp-${idx + 1}`).slice(0, 80),
      type: (typeof item.type === 'string' && item.type.trim() ? item.type.trim() : 'other') as LaComponentType,
      name: String(item.name || fallbackName).trim().slice(0, 150) || fallbackName,
      vendorId: item.vendorId ? Number(item.vendorId) : null,
      vendorName: item.vendorName ? String(item.vendorName).trim().slice(0, 100) : undefined,
      confirmationCode: item.confirmationCode ? String(item.confirmationCode).trim().slice(0, 80) : undefined,
      startDate: item.startDate ? String(item.startDate).trim().slice(0, 20) : undefined,
      endDate: item.endDate ? String(item.endDate).trim().slice(0, 20) : undefined,
      quantity: qty,
      unit: unitRaw || 'unit',
      daysOrNights,
      sellRate: sRate,
      costRate: cRate,
      subtotalSell: subSell,
      subtotalCost: subCost,
      roomType: item.roomType ? String(item.roomType).trim().slice(0, 100) : undefined,
      route: item.route ? String(item.route).trim().slice(0, 140) : undefined,
      tripType: normalizeTripType(item.tripType),
      seatClass: normalizeSeatClass(item.seatClass),
      notes: item.notes ? String(item.notes).trim().slice(0, 240) : undefined,
    };
  });
}

// Bookings
apiRouter.post('/bookings', async (req, res) => {
  try {
    await ensureSeed();
    const b = req.body;
    const clientId = Number(b.clientId);
    const vendorId = Number(b.vendorId);
    const rawService = String(b.service ?? '').trim();
    const service: string = normalizeServiceKey(rawService) ?? rawService;
    const isLaSummaryRequest =
      service === 'LA B2B' &&
      (String(b.laMode || '').toUpperCase() === 'SUMMARY' || b.hideComponentBreakdown === true);
    const hasLaSummaryItems =
      isLaSummaryRequest &&
      Array.isArray(b.laSummaryItems) &&
      b.laSummaryItems.length > 0;
    const hasCustomComponents =
      !isLaSummaryRequest &&
      (service === 'LA B2B' || service === 'LA / City Tour') &&
      Array.isArray(b.laComponents) &&
      b.laComponents.length > 0;
    const usesLineItems = hasCustomComponents || hasLaSummaryItems;
    let sellRate =
      usesLineItems && (b.sellRate === undefined || b.sellRate === null || b.sellRate === '')
        ? 0
        : Number(b.sellRate);
    let costRate =
      usesLineItems && (b.costRate === undefined || b.costRate === null || b.costRate === '')
        ? 0
        : Number(b.costRate);
    const clientCurrency = CURRENCIES.includes(b.clientCurrency)
      ? b.clientCurrency
      : CURRENCIES.includes(b.currency)
      ? b.currency
      : null;
    const vendorCurrency = CURRENCIES.includes(b.vendorCurrency)
      ? b.vendorCurrency
      : CURRENCIES.includes(b.currency)
      ? b.currency
      : null;

    if (isLaSummaryRequest && !hasLaSummaryItems) {
      return res.status(400).json({ error: 'Tambahkan minimal 1 item produk pada booking LA B2B tanpa rincian.' });
    }

    if (
      !b.description?.trim() ||
      !isServiceKey(service) ||
      !b.invoiceDate ||
      !clientId ||
      !vendorId ||
      !clientCurrency ||
      !vendorCurrency ||
      !Number.isFinite(sellRate) ||
      sellRate < 0 ||
      !Number.isFinite(costRate) ||
      costRate < 0
    ) {
      return res.status(400).json({ error: 'Complete all booking fields with valid values.' });
    }

    const formula = SERVICE_FORMULAS[service];
    const quantities: Record<string, number> = {};
    for (const field of formula.quantityFields) {
      const rawVal = b.quantities?.[field.key];
      const value =
        ((service === 'LA / City Tour' && hasCustomComponents) || hasLaSummaryItems) &&
        (rawVal === undefined || rawVal === null || rawVal === '')
          ? field.min
          : Number(rawVal);
      if (!Number.isFinite(value) || value < field.min) {
        return res.status(400).json({ error: `Enter a valid ${field.label.toLowerCase()}.` });
      }
      quantities[field.key] = value;
    }

    const [[client], [vendor]] = await Promise.all([
      db.select().from(parties).where(eq(parties.id, clientId)),
      db.select().from(parties).where(eq(parties.id, vendorId)),
    ]);

    if (client?.kind !== 'client' || vendor?.kind !== 'vendor') {
      return res.status(400).json({ error: 'Select a valid client and vendor.' });
    }

    let { sell, hpp } = formula.compute(quantities, sellRate, costRate);
    let exactSellStr: string | null = null;
    let exactHppStr: string | null = null;

    const hotelPropertyType: HotelPropertyType =
      service === 'Hotel' && String(b.hotelPropertyType || '').trim().toLowerCase() === 'villa'
        ? 'Villa'
        : 'Hotel Room';

    // Support multi room types with distinct rates for Hotel (or Unit-only for Villa)
    let hotelRoomItems: HotelRoomItem[] | undefined;
    if (service === 'Hotel' && Array.isArray(b.hotelRoomItems) && b.hotelRoomItems.length > 0) {
      hotelRoomItems = (b.hotelRoomItems as Array<Record<string, unknown>>)
        .map((item) => ({
          roomType: hotelPropertyType === 'Villa' ? 'Unit' : String(item.roomType || 'Room').trim().slice(0, 60),
          rooms: Math.max(0, Math.floor(Number(item.rooms) || 0)),
          sellRate: Math.max(0, Number(item.sellRate) || 0),
          costRate: Math.max(0, Number(item.costRate) || 0),
          nights: Number(item.nights) > 0 ? Math.floor(Number(item.nights)) : Math.floor(Number(quantities.nights) || 1),
        }))
        .filter((item) => item.rooms > 0);

      if (hotelRoomItems.length > 0) {
        const computed = computeHotelRoomItems(hotelRoomItems, quantities.nights || 1);
        sell = computed.sell;
        hpp = computed.hpp;
        quantities.rooms = computed.totalRooms;
      }
    }

    // Support composite components for LA B2B and Other (canonical key: LA / City Tour) with exact decimal math
    let laComponents: LaComponentItem[] | undefined;
    let antiDoubleBookingStatus: 'VERIFIED_SAFE' | 'POTENTIAL_CONFLICT' = 'VERIFIED_SAFE';
    let conflictNotes: string[] = [];

    if (hasCustomComponents) {
      const rawItems = b.laComponents as Array<Record<string, unknown>>;
      if (service === 'LA / City Tour') {
        for (const item of rawItems) {
          if (!String(item?.name ?? '').trim()) {
            return res.status(400).json({ error: 'Setiap komponen pada layanan Other wajib memiliki nama produk.' });
          }
          const qVal = Number(item?.quantity);
          if (!Number.isFinite(qVal) || qVal <= 0) {
            return res.status(400).json({ error: 'Qty setiap komponen pada layanan Other harus lebih besar dari 0.' });
          }
        }
      }
      laComponents = normalizeBookingComponents(
        rawItems,
        service === 'LA B2B' ? 'Komponen LA' : 'Komponen Other'
      );

      if (laComponents.length > 0) {
        if (service === 'LA B2B') {
          // Query existing active bookings for double-booking audit
          const allActiveBookings = await db
            .select({
              id: bookings.id,
              reference: bookings.reference,
              service: bookings.service,
              invoiceDate: bookings.invoiceDate,
              serviceDetails: bookings.serviceDetails,
              description: bookings.description,
              status: bookings.status,
            })
            .from(bookings);

          const conflicts = detectLaDoubleBookings(laComponents, allActiveBookings);
          if (conflicts.length > 0) {
            antiDoubleBookingStatus = 'POTENTIAL_CONFLICT';
            conflictNotes = conflicts.map(c => `[${c.componentName}] ${c.message}`);
            if (b.strictAntiDoubleBook === true) {
              return res.status(409).json({
                error: `Terdeteksi potensi double booking pada ${conflicts.length} komponen: ${conflicts[0].message}`,
                conflicts,
              });
            }
          }
        }

        const totalPax = Math.max(1, quantities.pax || 1);
        const dec = sumLaComponentsDecimal(laComponents);
        const calcRes = computeLaComponents(laComponents, totalPax);
        exactSellStr = dec.totalSellStr;
        exactHppStr = dec.totalHppStr;
        sell = calcRes.totalSell;
        hpp = calcRes.totalHpp;
        if (service === 'LA / City Tour') {
          sellRate = calcRes.sellPerPax;
          costRate = calcRes.hppPerPax;
        }
      }
    }

    // Support LA B2B SUMMARY mode (without component breakdown) with exact decimal math
    let laSummaryItems: LaSummaryLineItem[] | undefined;
    let laSummaryMeta: ReturnType<typeof computeLaSummaryItems> | undefined;
    if (hasLaSummaryItems) {
      const rawItems = b.laSummaryItems as Array<Record<string, unknown>>;
      const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
      for (const item of rawItems) {
        const pName = String(item?.productName ?? item?.name ?? item?.description ?? '').trim();
        if (!pName) {
          return res.status(400).json({ error: 'Setiap item LA B2B wajib memiliki nama Item Produk.' });
        }
        const qtyVal = Number(item?.quantity ?? item?.qty);
        if (!Number.isFinite(qtyVal) || qtyVal <= 0) {
          return res.status(400).json({ error: `Qty untuk "${pName}" harus lebih besar dari 0.` });
        }
        const durRaw = item?.duration ?? item?.daysOrNights ?? item?.day;
        if (durRaw !== undefined && durRaw !== null && durRaw !== '') {
          const durVal = Number(durRaw);
          if (!Number.isFinite(durVal) || durVal < 1) {
            return res.status(400).json({ error: `Durasi untuk "${pName}" minimal 1 hari.` });
          }
        }
        const priceVal = Number(item?.unitPrice ?? item?.sellRate ?? item?.price ?? 0);
        if (!Number.isFinite(priceVal) || priceVal < 0) {
          return res.status(400).json({ error: `Harga Satuan untuk "${pName}" tidak valid.` });
        }
        const discVal = Number(item?.discountPercent ?? item?.discount ?? 0);
        if (!Number.isFinite(discVal) || discVal < 0 || discVal > 100) {
          return res.status(400).json({ error: `Diskon (%) untuk "${pName}" harus antara 0 dan 100.` });
        }
        const costVal = Number(item?.costRate ?? item?.hppRate ?? 0);
        if (!Number.isFinite(costVal) || costVal < 0) {
          return res.status(400).json({ error: `HPP Satuan untuk "${pName}" tidak valid.` });
        }
        const cIn = String(item?.checkIn || item?.startDate || '').trim().slice(0, 10);
        const cOut = String(item?.checkOut || item?.endDate || '').trim().slice(0, 10);
        if (cIn && !isoDateRe.test(cIn)) {
          return res.status(400).json({ error: `Format tanggal Check in untuk "${pName}" tidak valid (YYYY-MM-DD).` });
        }
        if (cOut && !isoDateRe.test(cOut)) {
          return res.status(400).json({ error: `Format tanggal Check Out untuk "${pName}" tidak valid (YYYY-MM-DD).` });
        }
        if (cIn && cOut && cOut < cIn) {
          return res.status(400).json({ error: `Tanggal Check Out untuk "${pName}" tidak boleh lebih awal dari Check in.` });
        }
      }

      laSummaryItems = normalizeLaSummaryItems(rawItems);
      const dec = sumLaSummaryItemsDecimal(laSummaryItems);
      const calcRes = computeLaSummaryItems(laSummaryItems, quantities.pax || undefined);
      laSummaryMeta = calcRes;
      exactSellStr = dec.totalSellStr;
      exactHppStr = dec.totalHppStr;
      sell = calcRes.totalSell;
      hpp = calcRes.totalHpp;
      sellRate = calcRes.sellPerPax;
      costRate = calcRes.hppPerPax;
      if (!b.quantities?.pax && calcRes.totalQty > 0) {
        quantities.pax = Math.max(1, Math.round(calcRes.totalQty));
      }
      if (!b.quantities?.days && calcRes.maxDuration > 0) {
        quantities.days = Math.max(1, calcRes.maxDuration);
      }
    }

    // Optional integration into a parent LA B2B booking (prevents double-entry of revenue/booking)
    let linkedLaB2bMeta: {
      isPartOfLaB2b: true;
      laB2bParentBookingId: number;
      laB2bParentReference: string;
      laB2bParentPackageName: string;
      laB2bRevenueMode: LaB2bRevenueMode;
    } | null = null;

    if (service !== 'LA B2B' && b.isPartOfLaB2b === true) {
      const parentId = Number(b.laB2bParentBookingId);
      if (!Number.isFinite(parentId) || parentId <= 0) {
        return res.status(400).json({ error: 'Pilih booking induk LA B2B terlebih dahulu untuk mengaktifkan integrasi.' });
      }
      const [parentRow] = await db
        .select({
          id: bookings.id,
          reference: bookings.reference,
          service: bookings.service,
          description: bookings.description,
          serviceDetails: bookings.serviceDetails,
        })
        .from(bookings)
        .where(eq(bookings.id, Math.trunc(parentId)));
      if (!parentRow || normalizeServiceKey(parentRow.service) !== 'LA B2B') {
        return res.status(400).json({ error: 'Booking induk LA B2B tidak ditemukan atau bukan bertipe LA B2B.' });
      }
      let parentPkg = parentRow.description || 'Paket LA B2B';
      if (parentRow.serviceDetails) {
        try {
          const pParsed = JSON.parse(parentRow.serviceDetails) as { packageName?: string };
          if (pParsed?.packageName && String(pParsed.packageName).trim()) {
            parentPkg = String(pParsed.packageName).trim();
          }
        } catch {
          // ignore malformed JSON
        }
      }
      const revenueMode: LaB2bRevenueMode =
        b.laB2bRevenueMode === 'SEPARATE_BILLING' ? 'SEPARATE_BILLING' : 'INCLUDED_IN_PARENT';
      linkedLaB2bMeta = {
        isPartOfLaB2b: true,
        laB2bParentBookingId: parentRow.id,
        laB2bParentReference: parentRow.reference,
        laB2bParentPackageName: parentPkg.slice(0, 180),
        laB2bRevenueMode: revenueMode,
      };
    }

    // Optional additional cost / deduction rows (penambahan / pengurangan biaya lain)
    const normalizedAdjustments: BookingAdjustmentItem[] = normalizeBookingAdjustments(b.adjustments);
    const adjSummary = computeBookingAdjustments(normalizedAdjustments);
    const baseSellTotal = sell;
    const baseHppTotal = hpp;
    if (normalizedAdjustments.length > 0) {
      sell = Math.round((sell + adjSummary.netSell) * 100) / 100;
      hpp = Math.round((hpp + adjSummary.netHpp) * 100) / 100;
      if (exactSellStr !== null) exactSellStr = toDbNumeric2(sell);
      if (exactHppStr !== null) exactHppStr = toDbNumeric2(hpp);
    }

    const isRevenueIncludedInLaB2b =
      linkedLaB2bMeta !== null && linkedLaB2bMeta.laB2bRevenueMode === 'INCLUDED_IN_PARENT';

    if (sell < 0) {
      return res.status(400).json({ error: 'Calculated sell amount cannot be negative.' });
    }
    if (hpp < 0) {
      return res.status(400).json({ error: 'Calculated HPP amount cannot be negative.' });
    }
    if (!isRevenueIncludedInLaB2b && sell <= 0) {
      return res.status(400).json({ error: 'Calculated sell amount must be greater than zero.' });
    }

    // Optional explicit Client-borne Admin Fee toggle (OFF by default; never automatic)
    const rawAdminFee =
      b.adminFee && typeof b.adminFee === 'object' ? (b.adminFee as Record<string, unknown>) : null;
    let validatedAdminFee: {
      feeCurrency: SupportedCurrency;
      feeAmount: number;
      rateToIdr: number;
      category: FeeCategory;
      description: string;
      authorizationRef: string;
      evidenceRef: string;
      idempotencyKey?: string;
    } | null = null;

    if (rawAdminFee && rawAdminFee.enabled === true) {
      const actorCheck = getVerifiedActor(req);
      if (!['admin', 'finance'].includes(actorCheck.role)) {
        return res.status(403).json({
          error: 'Hanya role admin atau finance yang dapat mengotorisasi biaya admin Client saat membuat booking.',
          code: 'CLIENT_FEE_ROLE_FORBIDDEN',
        });
      }
      if (rawAdminFee.sourceTrigger === 'VENDOR_REMITTANCE_AUTO_DEDUCTION') {
        return res.status(400).json({
          error: 'Admin fee deduction from Vendor remittance MUST NOT automatically generate a Client invoice fee.',
          code: 'AUTO_CLIENT_FEE_FORBIDDEN',
        });
      }
      const bearer = String(rawAdminFee.bearer ?? rawAdminFee.feeBearer ?? 'CLIENT').trim().toUpperCase();
      if (bearer !== 'CLIENT') {
        return res.status(400).json({
          error:
            'Pada New Booking hanya biaya admin kontraktual yang ditanggung CLIENT yang dapat diotorisasi. Biaya admin COMPANY/VENDOR dicatat saat Pay Out / Remittance agar terhubung dengan mutasi kas/bank.',
          code: 'INVALID_FEE_BEARER',
        });
      }
      const feeCurrency = String(rawAdminFee.feeCurrency ?? rawAdminFee.currency ?? '').trim().toUpperCase();
      const feeAmount = Number(rawAdminFee.feeAmount ?? rawAdminFee.amount);
      const rateToIdr = feeCurrency === 'IDR' ? 1 : Number(rawAdminFee.rateToIdr ?? rawAdminFee.fxRate ?? 0);
      const authorizationRef = String(rawAdminFee.authorizationRef ?? rawAdminFee.clientAuthRef ?? '').trim().slice(0, 180);
      const evidenceRef = String(rawAdminFee.evidenceRef ?? '').trim().slice(0, 180);
      const feeDesc =
        String(rawAdminFee.description ?? 'Biaya Administrasi Terotorisasi Kontrak').trim().slice(0, 240) ||
        'Biaya Administrasi Terotorisasi Kontrak';
      const rawCat = String(rawAdminFee.category ?? 'ADMIN').trim().toUpperCase() as FeeCategory;
      const category: FeeCategory = ALLOWED_BOOKING_FEE_CATEGORIES.has(rawCat) ? rawCat : 'ADMIN';
      const idempotencyKey = rawAdminFee.idempotencyKey
        ? String(rawAdminFee.idempotencyKey).trim().slice(0, 120)
        : undefined;

      if (
        !['IDR', 'USD', 'SAR'].includes(feeCurrency) ||
        !Number.isFinite(feeAmount) ||
        feeAmount <= 0 ||
        !Number.isFinite(rateToIdr) ||
        rateToIdr <= 0
      ) {
        return res.status(400).json({
          error: 'Lengkapi mata uang (IDR/USD/SAR), nominal positif, dan kurs biaya admin ke IDR.',
        });
      }
      if (!authorizationRef) {
        return res.status(400).json({
          error: 'Nomor Otorisasi Kontraktual Client (authorizationRef) wajib diisi saat mengaktifkan biaya admin.',
          code: 'CLIENT_FEE_UNAUTHORIZED',
        });
      }
      if (!evidenceRef) {
        return res.status(400).json({
          error: 'Referensi bukti pendukung biaya admin (evidenceRef) wajib diisi.',
          code: 'FEE_EVIDENCE_REQUIRED',
        });
      }
      validatedAdminFee = {
        feeCurrency: feeCurrency as SupportedCurrency,
        feeAmount: Number(roundDecimal(feeAmount, 2, 'HALF_UP')),
        rateToIdr,
        category,
        description: feeDesc,
        authorizationRef,
        evidenceRef,
        idempotencyKey,
      };
    }

    let startDate = typeof b.startDate === 'string' && b.startDate.trim() ? b.startDate.trim().slice(0, 10) : '';
    let endDate = typeof b.endDate === 'string' && b.endDate.trim() ? b.endDate.trim().slice(0, 10) : '';
    if (!startDate && laSummaryMeta?.minCheckIn) startDate = laSummaryMeta.minCheckIn;
    if (!endDate && laSummaryMeta?.maxCheckOut) endDate = laSummaryMeta.maxCheckOut;
    if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return res.status(400).json({ error: 'Format Start Date tidak valid (YYYY-MM-DD).' });
    }
    if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      return res.status(400).json({ error: 'Format End Date tidak valid (YYYY-MM-DD).' });
    }
    if (startDate && endDate && endDate < startDate) {
      return res.status(400).json({ error: 'End Date tidak boleh lebih awal dari Start Date.' });
    }
    const startEta = typeof b.startEta === 'string' ? b.startEta.trim().slice(0, 120) : '';
    const endEtd = typeof b.endEtd === 'string' ? b.endEtd.trim().slice(0, 120) : '';
    const startTime = typeof b.startTime === 'string' ? normalizeTimeHHmm(b.startTime) : '';
    const endTime = typeof b.endTime === 'string' ? normalizeTimeHHmm(b.endTime) : '';
    const hcnResvNumber = normalizeHcnResvNumber(b.hcnResvNumber ?? b.hcnNumber ?? b.resvNumber);
    const contactPersonName = normalizeContactPersonName(b.contactPersonName ?? b.contactName);
    const contactPersonPhone = normalizeContactPersonPhone(b.contactPersonPhone ?? b.contactPhone);

    const details: ServiceDetails = {
      quantities,
      sellRate,
      costRate,
      sellCurrency: clientCurrency,
      costCurrency: vendorCurrency,
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      ...(startTime ? { startTime } : {}),
      ...(endTime ? { endTime } : {}),
      ...(startEta ? { startEta } : {}),
      ...(endEtd ? { endEtd } : {}),
      ...(hcnResvNumber ? { hcnResvNumber } : {}),
      ...(contactPersonName ? { contactPersonName } : {}),
      ...(contactPersonPhone ? { contactPersonPhone } : {}),
      ...(normalizedAdjustments.length > 0
        ? {
            adjustments: normalizedAdjustments,
            baseSellTotal,
            baseHppTotal,
            adjustmentSellTotal: adjSummary.netSell,
            adjustmentHppTotal: adjSummary.netHpp,
          }
        : {}),
    };

    if (service === 'Visa') {
      const settings = await getSettings();
      const visaProduct = String(b.visaProduct || '').trim().slice(0, 60);
      if (!visaProduct || !settings.visaProducts.includes(visaProduct)) {
        return res.status(400).json({ error: 'Choose a valid visa product.' });
      }
      details.visaProduct = visaProduct;
      if (visaProduct === 'Visa + Armada') {
        const fullGroup = Math.floor(Number(b.fullGroup));
        const chargeSeat = Number(b.chargeSeat);
        const hppVisaOnly = Number(b.hppVisaOnly);
        const pax = quantities.pax || 0;
        if (!Number.isFinite(fullGroup) || fullGroup < 1 || fullGroup > 500) {
          return res.status(400).json({ error: 'Full group must be 1–500 pax.' });
        }
        if (!Number.isFinite(chargeSeat) || chargeSeat < 0) {
          return res.status(400).json({ error: 'Enter a valid charge seat amount.' });
        }
        if (!Number.isFinite(hppVisaOnly) || hppVisaOnly < 0) {
          return res.status(400).json({ error: 'Enter a valid HPP Visa Only rate.' });
        }
        if (pax > fullGroup) {
          return res.status(400).json({ error: `Actual pax (${pax}) exceeds full group (${fullGroup}).` });
        }
        details.fullGroup = fullGroup;
        details.chargeSeat = chargeSeat;
        details.hppVisaOnly = hppVisaOnly;
        details.hppPerPax =
          Math.round(visaArmadaPerPax(fullGroup, pax, chargeSeat, hppVisaOnly) * 100) / 100;
        details.hppCurrency = 'USD';
      }
    } else if (service === 'Hotel') {
      const hotelName = String(b.hotelName || '').trim().slice(0, 180);
      const hotelCity = String(b.hotelCity || '').trim().slice(0, 100);
      details.hotelPropertyType = hotelPropertyType;
      if (hotelPropertyType === 'Villa') {
        const totalUnits = Math.max(1, quantities.rooms || 1);
        const maxAllowedPax = totalUnits * VILLA_MAX_PAX_PER_UNIT;
        if (b.villaPax !== undefined && b.villaPax !== '' && b.villaPax !== null) {
          const vp = Math.floor(Number(b.villaPax));
          if (!Number.isFinite(vp) || vp < 1 || vp > maxAllowedPax) {
            return res.status(400).json({
              error: `Kapasitas Villa harus 1–${maxAllowedPax} pax (maksimal ${VILLA_MAX_PAX_PER_UNIT} pax per unit).`,
            });
          }
          details.villaPax = vp;
        }
        details.roomTypes = ['Unit'];
        details.multiRoomType = `${totalUnits} Unit (Max ${maxAllowedPax} Pax)`;
      } else {
        const roomTypes = Array.isArray(b.roomTypes)
          ? b.roomTypes.map((t: unknown) => String(t || '').trim().slice(0, 60)).filter(Boolean)
          : (hotelRoomItems ? hotelRoomItems.map(i => i.roomType) : []);
        const multiRoomType = String(
          b.multiRoomType ||
          (hotelRoomItems && hotelRoomItems.length > 0
            ? hotelRoomItems.map(i => `${i.rooms} ${i.roomType}`).join(', ')
            : roomTypes.join(', '))
        ).trim().slice(0, 180);
        if (roomTypes.length) details.roomTypes = roomTypes;
        if (multiRoomType) details.multiRoomType = multiRoomType;
      }
      if (hotelName) details.hotelName = hotelName;
      if (hotelCity) details.hotelCity = hotelCity;
      if (hotelRoomItems && hotelRoomItems.length > 0) {
        details.hotelRoomItems = hotelRoomItems;
      }
    } else if (service === 'Ticket') {
      const fallbackRoute = [startEta, endEtd].filter(Boolean).join(' - ');
      const route = String(b.route || b.flightRoute || fallbackRoute).trim().slice(0, 180);
      const airline = String(b.airline || '').trim().slice(0, 100);
      const tripType = normalizeTripType(b.tripType);
      const seatClass = normalizeSeatClass(b.seatClass);
      if (route) details.route = route;
      if (airline) details.airline = airline;
      if (tripType) details.tripType = tripType;
      if (seatClass) details.seatClass = seatClass;
    } else if (service === 'Haramain') {
      const route = String(b.route || '').trim().slice(0, 180);
      const tripType = normalizeTripType(b.tripType);
      const seatClass = normalizeSeatClass(b.seatClass);
      if (route) details.route = route;
      if (tripType) details.tripType = tripType;
      if (seatClass) details.seatClass = seatClass;
    } else if (service === 'Vehicle') {
      const fallbackRoute = [startEta, endEtd].filter(Boolean).join(' → ');
      const armadaRoute = String(b.armadaRoute || b.route || fallbackRoute).trim().slice(0, 180);
      const vehicleType = String(b.vehicleType || '').trim().slice(0, 100);
      const tripType = normalizeTripType(b.tripType);
      const seatClass = normalizeSeatClass(b.seatClass);
      if (armadaRoute) details.armadaRoute = armadaRoute;
      if (vehicleType) details.vehicleType = vehicleType;
      if (tripType) details.tripType = tripType;
      if (seatClass) details.seatClass = seatClass;
    } else if (service === 'LA / City Tour') {
      const pkg = String(b.packageName || '').trim().slice(0, 180);
      if (pkg) details.packageName = pkg;
      details.paxTotal = quantities.pax || 1;
      details.daysTotal = quantities.days || 1;
      if (laComponents && laComponents.length > 0) {
        details.packageType = 'OTHER_CUSTOM_COMPONENTS';
        details.laComponents = laComponents;
        details.componentSellTotal = sell;
        details.componentCostTotal = hpp;
        details.calculationDiscrepancy = 0;
      }
    } else if (service === 'LA B2B') {
      details.isLaB2B = true;
      details.packageType = 'LA_B2B_PACKAGE';
      details.packageName = String(b.packageName || b.description || 'Paket LA B2B').trim().slice(0, 180);
      details.paxTotal = quantities.pax || 1;
      details.daysTotal = quantities.days || 1;
      if (isLaSummaryRequest && laSummaryItems && laSummaryItems.length > 0 && laSummaryMeta) {
        details.laMode = 'SUMMARY';
        details.hideComponentBreakdown = true;
        details.laSummaryItems = laSummaryItems;
        details.grossSellTotal = laSummaryMeta.grossSell;
        details.discountTotal = laSummaryMeta.discountTotal;
        details.componentSellTotal = sell;
        details.componentCostTotal = hpp;
        details.calculationDiscrepancy = 0;
        details.antiDoubleBookingStatus = 'VERIFIED_SAFE';
        delete details.laComponents;
      } else if (laComponents && laComponents.length > 0) {
        details.laMode = 'COMPONENTS';
        details.hideComponentBreakdown = false;
        details.laComponents = laComponents;
        details.componentSellTotal = sell;
        details.componentCostTotal = hpp;
        details.calculationDiscrepancy = 0; // Exactly 0 discrepancy guaranteed
        details.antiDoubleBookingStatus = antiDoubleBookingStatus;
        if (conflictNotes.length > 0) {
          details.conflictNotes = conflictNotes;
        }
      }
    }

    if (linkedLaB2bMeta) {
      details.isPartOfLaB2b = true;
      details.laB2bParentBookingId = linkedLaB2bMeta.laB2bParentBookingId;
      details.laB2bParentReference = linkedLaB2bMeta.laB2bParentReference;
      details.laB2bParentPackageName = linkedLaB2bMeta.laB2bParentPackageName;
      details.laB2bRevenueMode = linkedLaB2bMeta.laB2bRevenueMode;
    }

    // Payment Tenor & Manual Exchange Rate for ALL booking services
    const manualRate = Number(b.manualExchangeRate) > 0
      ? Number(b.manualExchangeRate)
      : getDefaultManualRate(clientCurrency);

    let paymentTenor: PaymentTenor;
    if (b.paymentTenor && typeof b.paymentTenor === 'object' && Array.isArray(b.paymentTenor.milestones) && b.paymentTenor.milestones.length > 0) {
      paymentTenor = {
        tenorType: b.paymentTenor.tenorType || 'CUSTOM',
        tenorCount: b.paymentTenor.milestones.length,
        manualExchangeRate: manualRate,
        originalCurrency: clientCurrency,
        totalSellOriginal: sell,
        totalSellIdr: Math.round(sell * manualRate),
        milestones: b.paymentTenor.milestones.map((m: any, idx: number) => ({
          termin: Number(m.termin) || idx + 1,
          name: String(m.name || `Termin ${idx + 1}`).trim().slice(0, 80),
          dueDate: String(m.dueDate || b.invoiceDate).slice(0, 10),
          percentage: Number(m.percentage) || 0,
          amountOriginal: Number(m.amountOriginal) || 0,
          manualRate,
          amountBaseIdr: Math.round((Number(m.amountOriginal) || 0) * manualRate),
          notes: m.notes ? String(m.notes).slice(0, 200) : undefined,
        })),
        notes: b.paymentTenor.notes ? String(b.paymentTenor.notes).slice(0, 300) : undefined,
      };
    } else {
      const tenorType = b.tenorType || 'ACTUAL';
      paymentTenor = computeTenorSchedule(sell, manualRate, clientCurrency, tenorType, b.invoiceDate);
    }

    details.manualExchangeRate = manualRate;
    details.initialContractRate = clientCurrency === 'IDR' ? 1 : manualRate;
    details.contractRateMode = 'TEMPORARY';
    details.contractRateTransactionCount = 0;
    details.contractRateHistory = [];
    details.paymentTenor = paymentTenor;

    const lockedClientRate = clientCurrency === 'IDR' ? 1 : manualRate;
    const rawVendorDetailRate = Number(b.vendorExchangeRate ?? b.vendorContractRate ?? details.vendorExchangeRate);
    const lockedVendorRate =
      vendorCurrency === 'IDR'
        ? 1
        : Number.isFinite(rawVendorDetailRate) && rawVendorDetailRate > 0
          ? rawVendorDetailRate
          : vendorCurrency === clientCurrency
            ? lockedClientRate
            : getDefaultManualRate(vendorCurrency);
    details.vendorExchangeRate = lockedVendorRate;
    details.initialVendorExchangeRate = lockedVendorRate;

    const reference = `BK-${new Date().getFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const { booking, adminFee } = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(bookings)
        .values({
          reference,
          service,
          description: String(b.description).trim().slice(0, 240),
          clientId,
          vendorId,
          currency: clientCurrency,
          clientCurrency,
          vendorCurrency,
          sell: exactSellStr ?? toDbNumeric2(sell),
          hpp: exactHppStr ?? toDbNumeric2(hpp),
          serviceDetails: JSON.stringify(details),
          invoiceDate: b.invoiceDate,
          status: 'Confirmed',
          clientContractRate: toDbRate6(lockedClientRate),
          vendorContractRate: toDbRate6(lockedVendorRate),
          rateLockedAt: new Date(),
        })
        .returning();

      const actor = getVerifiedActor(req);
      await postBookingRecognitionAccounting(tx, {
        booking: inserted,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });

      let adminFeeResult: Awaited<ReturnType<typeof authorizeClientFeeCharge>> | null = null;
      if (validatedAdminFee) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${inserted.id})`);
        adminFeeResult = await authorizeClientFeeCharge(tx, {
          bookingId: inserted.id,
          feeCurrency: validatedAdminFee.feeCurrency,
          feeAmount: validatedAdminFee.feeAmount,
          rateToIdr: validatedAdminFee.rateToIdr,
          category: validatedAdminFee.category,
          description: validatedAdminFee.description,
          evidenceRef: validatedAdminFee.evidenceRef,
          idempotencyKey: validatedAdminFee.idempotencyKey || `BOOKING-ADMIN-${inserted.id}`,
          authorizationRef: validatedAdminFee.authorizationRef,
          authorizedByUid: actor.uid,
          entryDate: String(b.invoiceDate).slice(0, 10),
          sourceTrigger: 'EXPLICIT_CLIENT_CONTRACT_CHARGE',
          actorEmail: actor.email,
        });
      }

      const [refreshed] = await tx.select().from(bookings).where(eq(bookings.id, inserted.id));
      return { booking: refreshed ?? inserted, adminFee: adminFeeResult };
    });

    res.status(201).json(adminFee ? { booking, adminFee } : { booking });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error(error);
    res.status(500).json({ error: 'Unable to create booking.' });
  }
});

// Real-time conflict checking endpoint for LA B2B and other components
apiRouter.post('/bookings/check-conflicts', async (req, res) => {
  try {
    const { components, bookingId } = req.body || {};
    if (!Array.isArray(components) || components.length === 0) {
      return res.json({ conflicts: [] });
    }
    let parsedBookingId: number | undefined;
    if (bookingId !== undefined && bookingId !== null && bookingId !== '') {
      const validId = parsePositiveInt(bookingId);
      if (!validId) return res.status(400).json({ error: 'Invalid booking ID.' });
      parsedBookingId = validId;
    }
    const allBookings = await db
      .select({
        id: bookings.id,
        reference: bookings.reference,
        service: bookings.service,
        invoiceDate: bookings.invoiceDate,
        serviceDetails: bookings.serviceDetails,
        description: bookings.description,
        status: bookings.status,
      })
      .from(bookings);
    const conflicts = detectLaDoubleBookings(components, allBookings, parsedBookingId);
    res.json({ conflicts });
  } catch (err) {
    console.error('Check conflicts error:', err);
    res.status(500).json({ error: 'Conflict check failed.' });
  }
});

// Master Booking & Payment History Export (.xlsx multi-sheet or .csv)
apiRouter.get('/bookings/master-export', async (req, res) => {
  try {
    await ensureSeed();
    const formatRaw = String(req.query.format || 'xlsx').trim().toLowerCase();
    const format: 'xlsx' | 'csv' = formatRaw === 'csv' ? 'csv' : 'xlsx';
    const modeRaw = String(req.query.mode || 'data').trim().toLowerCase();
    const mode: 'data' | 'template' = modeRaw === 'template' ? 'template' : 'data';

    const [allBookings, allPayments, allParties, allAccounts] = await Promise.all([
      db.select().from(bookings).orderBy(desc(bookings.id)),
      db.select().from(payments).orderBy(desc(payments.id)),
      db.select().from(parties).orderBy(parties.name),
      db.select().from(accounts).orderBy(accounts.id),
    ]);

    const file = await buildMasterBookingExportFile({
      format,
      mode,
      bookings: allBookings,
      payments: allPayments,
      parties: allParties,
      accounts: allAccounts,
    });

    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName(file.filename)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.buffer);
  } catch (error) {
    console.error('Master booking export error:', error);
    res.status(500).json({ error: 'Gagal membuat file export master booking.' });
  }
});

const MAX_MASTER_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

class MasterImportValidationError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly plan?: MasterImportPlan
  ) {
    super(message);
  }
}

async function parseMasterImportRequest(body: Record<string, unknown>) {
  const fileName = safeFileName(body?.fileName || '');
  const lower = fileName.toLowerCase();
  if (
    !fileName ||
    (!lower.endsWith('.xlsx') && !lower.endsWith('.csv') && !lower.endsWith('.txt') && !lower.endsWith('.json'))
  ) {
    throw new MasterImportValidationError(
      400,
      'Format file tidak didukung. Gunakan file .xlsx, .csv, atau .json hasil export/template.'
    );
  }

  const rawData = typeof body?.fileDataBase64 === 'string' ? body.fileDataBase64.trim() : '';
  if (!rawData) {
    throw new MasterImportValidationError(400, 'Konten file upload tidak boleh kosong.');
  }

  const commaIdx = rawData.indexOf(',');
  const base64Clean = rawData.startsWith('data:') && commaIdx >= 0 ? rawData.slice(commaIdx + 1) : rawData;
  const buffer = Buffer.from(base64Clean, 'base64');
  if (buffer.length === 0) {
    throw new MasterImportValidationError(400, 'File upload kosong atau tidak valid.');
  }
  if (buffer.length > MAX_MASTER_UPLOAD_BYTES) {
    throw new MasterImportValidationError(400, 'Ukuran file melebihi batas maksimal 10 MB.');
  }

  const optRaw = body?.options && typeof body.options === 'object' ? (body.options as Record<string, unknown>) : {};
  const defaultAccountId = parsePositiveInt(optRaw.defaultAccountId) ?? undefined;
  const defaultCashDate =
    typeof optRaw.defaultCashDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(optRaw.defaultCashDate.trim())
      ? optRaw.defaultCashDate.trim()
      : day();

  const options: MasterImportOptions = {
    autoCreateParties: optRaw.autoCreateParties !== false,
    autoReconcileRounding: optRaw.autoReconcileRounding !== false,
    capToRemaining: optRaw.capToRemaining !== false,
    ignoreInvalidRows: optRaw.ignoreInvalidRows === true,
    commitBookingsOnly: optRaw.commitBookingsOnly === true,
    defaultAccountId,
    defaultCashDate,
  };

  let parsed;
  try {
    parsed = await parseMasterUploadBuffer({
      fileName,
      buffer,
      fallbackDate: defaultCashDate,
    });
  } catch (err) {
    throw new MasterImportValidationError(
      400,
      `File tidak dapat dibaca (${err instanceof Error ? err.message : 'format korup'}).`
    );
  }

  return { fileName, parsed, options };
}

// Dry-run Preview Master Booking & Payment History Import + Report Reconciliation Check
apiRouter.post('/bookings/master-import/preview', async (req, res) => {
  try {
    await ensureSeed();
    const { parsed, options } = await parseMasterImportRequest((req.body || {}) as Record<string, unknown>);

    const [allBookings, allPayments, allParties, allAccounts] = await Promise.all([
      db.select().from(bookings),
      db.select().from(payments),
      db.select().from(parties),
      db.select().from(accounts),
    ]);

    const plan = planMasterBookingImport({
      parsed,
      existingBookings: allBookings,
      existingPayments: allPayments,
      existingParties: allParties,
      existingAccounts: allAccounts,
      options,
    });

    res.json({ ok: true, plan });
  } catch (error) {
    if (error instanceof MasterImportValidationError) {
      return res.status(error.status).json({ error: error.message, plan: error.plan });
    }
    console.error('Master booking import preview error:', error);
    res.status(500).json({ error: 'Gagal memproses pratinjau file master booking.' });
  }
});

// Commit Append-Only Master Booking & Reconciled Payment History Import (NEVER modifies or deletes existing rows)
apiRouter.post('/bookings/master-import', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const { parsed, options } = await parseMasterImportRequest((req.body || {}) as Record<string, unknown>);

    const result = await db.transaction(async (tx) => {
      // Prevent concurrent master imports from racing on booking references / payment numbers
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7309, 1)`);

      const [allBookings, allPayments, allParties, allAccounts] = await Promise.all([
        tx.select().from(bookings),
        tx.select().from(payments),
        tx.select().from(parties),
        tx.select().from(accounts),
      ]);

      const plan = planMasterBookingImport({
        parsed,
        existingBookings: allBookings,
        existingPayments: allPayments,
        existingParties: allParties,
        existingAccounts: allAccounts,
        options,
      });

      if (plan.errors.length > 0) {
        throw new MasterImportValidationError(400, plan.errors[0], plan);
      }

      if (!plan.reportReconciliation.isBalanced) {
        throw new MasterImportValidationError(
          409,
          'Rekonsiliasi persamaan kas akhir tidak seimbang (selisih ≠ 0). Import dibatalkan demi keamanan laporan.',
          plan
        );
      }

      // 1. Insert strictly new parties (CRM) if autoCreateParties is enabled
      const tempPartyIdMap = new Map<string, number>();
      for (const np of plan.newParties) {
        const code = `IMP-${randomUUID().slice(0, 6).toUpperCase()}`;
        const [insertedParty] = await tx
          .insert(parties)
          .values({
            name: np.name,
            kind: np.kind,
            code,
            status: 'Active',
            paymentTerms: 30,
            preferredCurrency: np.preferredCurrency || 'SAR',
          })
          .returning({ id: parties.id });
        tempPartyIdMap.set(np.tempKey, insertedParty.id);
      }

      // 2. Insert strictly new bookings (existing bookings are NEVER modified or deleted)
      const createdBookingIdByRef = new Map<string, number>();
      let createdBookingsCount = 0;
      for (const ba of plan.bookingActions) {
        if (ba.action !== 'CREATE_NEW' || !ba.payload) continue;
        const resolvedClientId =
          ba.payload.clientId ?? (ba.payload.clientTempKey ? tempPartyIdMap.get(ba.payload.clientTempKey) ?? null : null);
        const resolvedVendorId =
          ba.payload.vendorId ?? (ba.payload.vendorTempKey ? tempPartyIdMap.get(ba.payload.vendorTempKey) ?? null : null);

        const [insertedBooking] = await tx
          .insert(bookings)
          .values({
            reference: ba.payload.reference,
            service: ba.payload.service,
            description: ba.payload.description,
            clientId: resolvedClientId,
            vendorId: resolvedVendorId,
            currency: ba.payload.currency,
            clientCurrency: ba.payload.clientCurrency,
            vendorCurrency: ba.payload.vendorCurrency,
            sell: ba.payload.sell,
            hpp: ba.payload.hpp,
            serviceDetails: ba.payload.serviceDetails,
            invoiceDate: ba.payload.invoiceDate,
            status: ba.payload.status,
          })
          .returning({ id: bookings.id, reference: bookings.reference });

        createdBookingIdByRef.set(insertedBooking.reference.toUpperCase(), insertedBooking.id);
        createdBookingsCount++;
      }

      // 3. Insert strictly new payments in dependency-safe order (IN before OUT; existing payments untouched)
      const createdPaymentIds: number[] = [];
      let createdPaymentsCount = 0;
      for (const pa of plan.paymentActions) {
        if (pa.action !== 'INSERT_NEW' || !pa.payload) continue;
        const resolvedBookingId =
          pa.payload.bookingId ?? createdBookingIdByRef.get(pa.payload.bookingReference.toUpperCase()) ?? null;
        const resolvedPartyId =
          pa.payload.partyId ?? (pa.payload.partyTempKey ? tempPartyIdMap.get(pa.payload.partyTempKey) ?? null : null);

        if (!resolvedBookingId || !resolvedPartyId) {
          throw new MasterImportValidationError(
            400,
            `Gagal menautkan payment ${pa.paymentNumber} ke booking ${pa.bookingReference}.`,
            plan
          );
        }

        const [insertedPayment] = await tx
          .insert(payments)
          .values({
            number: pa.payload.number,
            direction: pa.payload.direction,
            transactionDate: pa.payload.transactionDate,
            partyId: resolvedPartyId,
            bookingId: resolvedBookingId,
            description: pa.payload.description,
            currency: pa.payload.currency,
            amount: pa.payload.amount,
            actualRate: pa.payload.actualRate,
            baseAmount: pa.payload.baseAmount,
            originCurrency: pa.payload.originCurrency,
            originRate: pa.payload.originRate,
            originAmount: pa.payload.originAmount,
            method: pa.payload.method,
            accountId: pa.payload.accountId,
            termin: pa.payload.termin,
            approvalStatus: pa.payload.approvalStatus,
            notes: pa.payload.notes,
          })
          .returning({ id: payments.id });
        createdPaymentIds.push(insertedPayment.id);
        createdPaymentsCount++;
      }

      const importActor = getVerifiedActor(req);

      // 4. Sync average contract exchange rates & post GL recognition journals for newly created bookings
      for (const newBookingId of createdBookingIdByRef.values()) {
        const [newBk] = await tx.select().from(bookings).where(eq(bookings.id, newBookingId));
        if (!newBk) continue;
        const bkPays = await tx.select().from(payments).where(eq(payments.bookingId, newBookingId));
        const { updatedDetailsJson } = syncServiceDetailsWithAverageRates(newBk.serviceDetails, newBk, bkPays);
        const [syncedBk] = await tx
          .update(bookings)
          .set({ serviceDetails: updatedDetailsJson })
          .where(eq(bookings.id, newBookingId))
          .returning();
        const bkForGl = syncedBk ?? newBk;
        if (String(bkForGl.status || '').trim().toUpperCase() !== 'CANCELLED') {
          const cCur = String(bkForGl.clientCurrency || bkForGl.currency || 'SAR').toUpperCase();
          const vCur = String(bkForGl.vendorCurrency || bkForGl.currency || 'SAR').toUpperCase();
          const rates = resolveBookingContractRates(
            bkForGl,
            cCur === 'IDR' ? 1 : getDefaultManualRate(cCur),
            vCur === 'IDR' ? 1 : getDefaultManualRate(vCur)
          );
          const [lockedBk] = await tx
            .update(bookings)
            .set({
              clientContractRate: rates.clientContractRate,
              vendorContractRate: rates.vendorContractRate,
              rateLockedAt: bkForGl.rateLockedAt ?? new Date(),
            })
            .where(eq(bookings.id, bkForGl.id))
            .returning();
          await postBookingRecognitionAccounting(tx, {
            booking: lockedBk ?? bkForGl,
            actorUid: importActor.uid,
            actorEmail: importActor.email,
          });
        }
      }

      // 5. Post GL journals for newly imported active payments
      for (const newPayId of createdPaymentIds) {
        const [p] = await tx.select().from(payments).where(eq(payments.id, newPayId)).limit(1);
        if (!p || isPaymentVoidedOrReversal(p) || p.journalEntryId || Number(p.amount || 0) <= 0) continue;
        const [bankAcc] = await tx.select().from(accounts).where(eq(accounts.id, p.accountId)).limit(1);
        if (!bankAcc) continue;
        const [bk] = p.bookingId
          ? await tx.select().from(bookings).where(eq(bookings.id, p.bookingId)).limit(1)
          : [];
        if (isRemittanceAdminFeePayment(p)) {
          await postStandaloneCompanyFeeAccounting(tx, {
            payment: p,
            booking: bk ?? null,
            bankAccount: bankAcc,
            allocationAccountId: p.adminFeeAllocationAccountId ?? null,
            evidenceRef: `IMPORT-${p.number}`,
            idempotencyKey: `FEE-IMPORT-${p.id}`,
            notes: p.notes || `Imported admin fee ${p.number}`,
            actorUid: importActor.uid,
            actorEmail: importActor.email,
          });
          continue;
        }
        if (!bk || String(bk.status || '').trim().toUpperCase() === 'CANCELLED') continue;
        if (isAgentAdminFeeChargePayment(p)) continue;
        if (isClientRefundPayment(p) && String(p.direction).toLowerCase() === 'out') {
          await postClientRefundAccounting(tx, {
            payment: p,
            booking: bk,
            bankAccount: bankAcc,
            actorUid: importActor.uid,
            actorEmail: importActor.email,
          });
        } else if (String(p.direction).toLowerCase() === 'in') {
          await postClientPayInAccounting(tx, {
            payment: p,
            booking: bk,
            bankAccount: bankAcc,
            actorUid: importActor.uid,
            actorEmail: importActor.email,
          });
        } else {
          await postVendorPayoutAccounting(tx, {
            payment: p,
            booking: bk,
            bankAccount: bankAcc,
            actorUid: importActor.uid,
            actorEmail: importActor.email,
          });
        }
      }

      return {
        ok: true,
        createdPartiesCount: plan.newParties.length,
        createdBookingsCount,
        createdPaymentsCount,
        skippedBookingsCount: plan.summary.skippedExistingBookingsCount,
        skippedPaymentsCount: plan.summary.skippedExistingPaymentsCount,
        plan,
      };
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof MasterImportValidationError) {
      return res.status(error.status).json({ error: error.message, plan: error.plan });
    }
    console.error('Master booking import commit error:', error);
    res.status(500).json({ error: 'Gagal menyimpan import master booking.' });
  }
});

// Update or set Payment Tenor & Manual Exchange Rate for an existing booking
apiRouter.post('/bookings/:id/tenor', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid booking ID.' });
    }
    const [booking] = await db.select().from(bookings).where(eq(bookings.id, id));
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    const b = req.body || {};
    let details: ServiceDetails = {
      quantities: {},
      sellRate: 0,
      costRate: 0,
    };
    if (booking.serviceDetails) {
      try {
        details = JSON.parse(booking.serviceDetails);
      } catch {
        // fallback
      }
    }
    const sell = Number(booking.sell) || 0;
    const cur = booking.clientCurrency || booking.currency || 'SAR';
    const manualRate = Number(b.manualExchangeRate) > 0
      ? Number(b.manualExchangeRate)
      : (details.manualExchangeRate || getDefaultManualRate(cur));

    let paymentTenor: PaymentTenor;
    if (b.paymentTenor && typeof b.paymentTenor === 'object' && Array.isArray(b.paymentTenor.milestones) && b.paymentTenor.milestones.length > 0) {
      paymentTenor = {
        tenorType: b.paymentTenor.tenorType || 'CUSTOM',
        tenorCount: b.paymentTenor.milestones.length,
        manualExchangeRate: manualRate,
        originalCurrency: cur,
        totalSellOriginal: sell,
        totalSellIdr: Math.round(sell * manualRate),
        milestones: b.paymentTenor.milestones.map((m: any, idx: number) => ({
          termin: Number(m.termin) || idx + 1,
          name: String(m.name || `Termin ${idx + 1}`).trim().slice(0, 80),
          dueDate: String(m.dueDate || booking.invoiceDate).slice(0, 10),
          percentage: Number(m.percentage) || 0,
          amountOriginal: Number(m.amountOriginal) || 0,
          manualRate,
          amountBaseIdr: Math.round((Number(m.amountOriginal) || 0) * manualRate),
          notes: m.notes ? String(m.notes).slice(0, 200) : undefined,
        })),
        notes: b.paymentTenor.notes ? String(b.paymentTenor.notes).slice(0, 300) : undefined,
      };
    } else {
      const tenorType = b.tenorType || 'ACTUAL';
      paymentTenor = computeTenorSchedule(sell, manualRate, cur, tenorType, booking.invoiceDate);
    }

    details.initialContractRate = cur === 'IDR' ? 1 : manualRate;
    details.manualExchangeRate = manualRate;
    details.contractRateMode = 'TEMPORARY';
    details.paymentTenor = paymentTenor;

    const existingBookingPays = await db.select().from(payments).where(eq(payments.bookingId, id));
    const { updatedDetailsJson } = syncServiceDetailsWithAverageRates(
      JSON.stringify(details),
      { ...booking, serviceDetails: JSON.stringify(details) },
      existingBookingPays
    );

    const [updated] = await db
      .update(bookings)
      .set({ serviceDetails: updatedDetailsJson })
      .where(eq(bookings.id, id))
      .returning();

    await syncLinkedDocumentsForBooking(db, id);

    res.json({ ok: true, booking: updated });
  } catch (error) {
    console.error('Update booking tenor error:', error);
    res.status(500).json({ error: 'Gagal memperbarui payment tenor booking.' });
  }
});

// Direct Booking & Item Edit with Mandatory Audit Log Note & Auto-Sync
async function handleDirectBookingEdit(req: Request, res: Response) {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid booking ID.' });
    const body = (req.body || {}) as Record<string, unknown>;
    const editNote = String(body.editNote || body.note || '').trim().slice(0, 500);
    if (!editNote) {
      return res.status(400).json({
        error: 'Catatan alasan perubahan (Edit Log Note) wajib diisi agar riwayat koreksi tercatat.',
      });
    }

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${id})`);
      const [oldBooking] = await tx.select().from(bookings).where(eq(bookings.id, id));
      if (!oldBooking) throw new ApiHttpError(404, 'Booking tidak ditemukan.');
      if (isBookingCancelled(oldBooking)) {
        throw new ApiHttpError(409, 'Booking berstatus Cancelled tidak dapat diedit langsung.');
      }

      const oldDetails = parseServiceDetails(oldBooking.serviceDetails) as ServiceDetails & Record<string, unknown>;
      const allBookingPays = await tx.select().from(payments).where(eq(payments.bookingId, id));
      const activePays = allBookingPays.filter(
        (p) => !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p)
      );

      const rawNextService =
        body.service !== undefined ? String(body.service).trim() : oldBooking.service;
      const nextService = normalizeServiceKey(rawNextService) ?? rawNextService;
      if (!isServiceKey(nextService)) {
        throw new ApiHttpError(400, 'Jenis layanan (service) tidak valid.');
      }

      const nextDescription =
        body.description !== undefined
          ? String(body.description || '').trim().slice(0, 240)
          : oldBooking.description;
      if (!nextDescription) {
        throw new ApiHttpError(400, 'Deskripsi order booking wajib diisi.');
      }

      const nextInvoiceDate =
        body.invoiceDate !== undefined
          ? String(body.invoiceDate || '').trim().slice(0, 10)
          : oldBooking.invoiceDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextInvoiceDate)) {
        throw new ApiHttpError(400, 'Format tanggal invoice tidak valid (YYYY-MM-DD).');
      }

      const nextStatus =
        body.status !== undefined && String(body.status).trim()
          ? String(body.status).trim()
          : oldBooking.status;
      if (!ALLOWED_BOOKING_STATUSES.has(nextStatus) || nextStatus === 'Cancelled') {
        throw new ApiHttpError(
          400,
          nextStatus === 'Cancelled'
            ? 'Gunakan fitur Koreksi / Batalkan untuk membatalkan booking.'
            : 'Status booking tidak valid.'
        );
      }

      const nextClientId =
        body.clientId !== undefined && body.clientId !== null && body.clientId !== ''
          ? parsePositiveInt(body.clientId)
          : oldBooking.clientId;
      const nextVendorId =
        body.vendorId !== undefined && body.vendorId !== null && body.vendorId !== ''
          ? parsePositiveInt(body.vendorId)
          : oldBooking.vendorId;
      if (!nextClientId || !nextVendorId) {
        throw new ApiHttpError(400, 'Client dan Vendor wajib dipilih.');
      }

      const [[newClient], [newVendor], [oldClient], [oldVendor]] = await Promise.all([
        tx.select().from(parties).where(eq(parties.id, nextClientId)),
        tx.select().from(parties).where(eq(parties.id, nextVendorId)),
        oldBooking.clientId
          ? tx.select().from(parties).where(eq(parties.id, oldBooking.clientId))
          : Promise.resolve([undefined]),
        oldBooking.vendorId
          ? tx.select().from(parties).where(eq(parties.id, oldBooking.vendorId))
          : Promise.resolve([undefined]),
      ]);
      if (newClient?.kind !== 'client' || newVendor?.kind !== 'vendor') {
        throw new ApiHttpError(400, 'Client atau Vendor yang dipilih tidak valid.');
      }

      const rawClientCur = String(
        body.clientCurrency ?? body.currency ?? oldBooking.clientCurrency ?? oldBooking.currency ?? 'SAR'
      ).toUpperCase();
      const rawVendorCur = String(
        body.vendorCurrency ?? oldBooking.vendorCurrency ?? oldBooking.currency ?? 'SAR'
      ).toUpperCase();
      if (!CURRENCIES.includes(rawClientCur) || !CURRENCIES.includes(rawVendorCur)) {
        throw new ApiHttpError(400, 'Mata uang client/vendor harus IDR, SAR, atau USD.');
      }

      const formula = SERVICE_FORMULAS[nextService];
      const inputQuantities =
        body.quantities && typeof body.quantities === 'object'
          ? (body.quantities as Record<string, unknown>)
          : {};
      const oldQuantities = (oldDetails.quantities || {}) as Record<string, number>;
      const quantities: Record<string, number> = {};
      for (const field of formula.quantityFields) {
        const rawVal =
          inputQuantities[field.key] !== undefined
            ? Number(inputQuantities[field.key])
            : oldQuantities[field.key] !== undefined
            ? Number(oldQuantities[field.key])
            : field.min;
        if (!Number.isFinite(rawVal) || rawVal < field.min) {
          throw new ApiHttpError(400, `Nilai ${field.label} harus minimal ${field.min}.`);
        }
        quantities[field.key] = rawVal;
      }

      let sellRate =
        body.sellRate !== undefined
          ? Number(body.sellRate)
          : Number(oldDetails.sellRate ?? 0);
      let costRate =
        body.costRate !== undefined
          ? Number(body.costRate)
          : Number(oldDetails.costRate ?? 0);
      if (!Number.isFinite(sellRate) || sellRate < 0 || !Number.isFinite(costRate) || costRate < 0) {
        throw new ApiHttpError(400, 'Harga jual satuan dan HPP satuan harus bernilai >= 0.');
      }

      let { sell, hpp } = formula.compute(quantities, sellRate, costRate);

      // Dates & ETA/ETD
      const startDate =
        body.startDate !== undefined
          ? String(body.startDate || '').trim().slice(0, 10)
          : String(oldDetails.startDate || '');
      const endDate =
        body.endDate !== undefined
          ? String(body.endDate || '').trim().slice(0, 10)
          : String(oldDetails.endDate || '');
      if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        throw new ApiHttpError(400, 'Format Start Date tidak valid (YYYY-MM-DD).');
      }
      if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        throw new ApiHttpError(400, 'Format End Date tidak valid (YYYY-MM-DD).');
      }
      if (startDate && endDate && endDate < startDate) {
        throw new ApiHttpError(400, 'End Date tidak boleh lebih awal dari Start Date.');
      }
      const startEta =
        body.startEta !== undefined
          ? String(body.startEta || '').trim().slice(0, 120)
          : String(oldDetails.startEta || '');
      const endEtd =
        body.endEtd !== undefined
          ? String(body.endEtd || '').trim().slice(0, 120)
          : String(oldDetails.endEtd || '');
      const startTime =
        body.startTime !== undefined
          ? normalizeTimeHHmm(String(body.startTime || ''))
          : normalizeTimeHHmm(oldDetails.startTime);
      const endTime =
        body.endTime !== undefined
          ? normalizeTimeHHmm(String(body.endTime || ''))
          : normalizeTimeHHmm(oldDetails.endTime);

      const nextDetails: ServiceDetails & Record<string, unknown> = {
        ...oldDetails,
        quantities,
        sellRate,
        costRate,
        sellCurrency: rawClientCur,
        costCurrency: rawVendorCur,
      };

      if (startDate) nextDetails.startDate = startDate;
      else delete nextDetails.startDate;
      if (endDate) nextDetails.endDate = endDate;
      else delete nextDetails.endDate;
      if (startTime) nextDetails.startTime = startTime;
      else delete nextDetails.startTime;
      if (endTime) nextDetails.endTime = endTime;
      else delete nextDetails.endTime;
      if (startEta) nextDetails.startEta = startEta;
      else delete nextDetails.startEta;
      if (endEtd) nextDetails.endEtd = endEtd;
      else delete nextDetails.endEtd;

      if (body.notes !== undefined) {
        const cleanNotes = String(body.notes || '').trim().slice(0, 1000);
        if (cleanNotes) nextDetails.notes = cleanNotes;
        else delete nextDetails.notes;
      }

      if (
        body.hcnResvNumber !== undefined ||
        body.hcnNumber !== undefined ||
        body.resvNumber !== undefined
      ) {
        const cleanHcn = normalizeHcnResvNumber(
          body.hcnResvNumber ?? body.hcnNumber ?? body.resvNumber
        );
        if (cleanHcn) nextDetails.hcnResvNumber = cleanHcn;
        else delete nextDetails.hcnResvNumber;
      }

      if (body.contactPersonName !== undefined || body.contactName !== undefined) {
        const cleanCpName = normalizeContactPersonName(
          body.contactPersonName ?? body.contactName
        );
        if (cleanCpName) nextDetails.contactPersonName = cleanCpName;
        else delete nextDetails.contactPersonName;
      }

      if (body.contactPersonPhone !== undefined || body.contactPhone !== undefined) {
        const cleanCpPhone = normalizeContactPersonPhone(
          body.contactPersonPhone ?? body.contactPhone
        );
        if (cleanCpPhone) nextDetails.contactPersonPhone = cleanCpPhone;
        else delete nextDetails.contactPersonPhone;
      }

      if (body.manualExchangeRate !== undefined && Number(body.manualExchangeRate) > 0) {
        const nextInitRate = rawClientCur === 'IDR' ? 1 : Number(body.manualExchangeRate);
        nextDetails.initialContractRate = nextInitRate;
        nextDetails.manualExchangeRate = nextInitRate;
      }
      if (body.vendorExchangeRate !== undefined && Number(body.vendorExchangeRate) > 0) {
        const nextVendRate = rawVendorCur === 'IDR' ? 1 : Number(body.vendorExchangeRate);
        nextDetails.initialVendorExchangeRate = nextVendRate;
        nextDetails.vendorExchangeRate = nextVendRate;
      }

      // Service-specific handling
      if (nextService === 'Hotel') {
        const hotelName =
          body.hotelName !== undefined
            ? String(body.hotelName || '').trim().slice(0, 180)
            : String(oldDetails.hotelName || '');
        const hotelCity =
          body.hotelCity !== undefined
            ? String(body.hotelCity || '').trim().slice(0, 100)
            : String(oldDetails.hotelCity || '');
        const nextPropertyType: HotelPropertyType =
          body.hotelPropertyType !== undefined
            ? String(body.hotelPropertyType || '').trim().toLowerCase() === 'villa'
              ? 'Villa'
              : 'Hotel Room'
            : oldDetails.hotelPropertyType === 'Villa'
            ? 'Villa'
            : 'Hotel Room';

        if (hotelName) nextDetails.hotelName = hotelName;
        else delete nextDetails.hotelName;
        if (hotelCity) nextDetails.hotelCity = hotelCity;
        else delete nextDetails.hotelCity;
        nextDetails.hotelPropertyType = nextPropertyType;

        const rawRoomItems =
          Array.isArray(body.hotelRoomItems)
            ? (body.hotelRoomItems as Array<Record<string, unknown>>)
            : body.service === undefined && Array.isArray(oldDetails.hotelRoomItems)
            ? (oldDetails.hotelRoomItems as unknown as Array<Record<string, unknown>>)
            : null;

        if (rawRoomItems && rawRoomItems.length > 0) {
          const parsedRoomItems: HotelRoomItem[] = rawRoomItems
            .map((item) => ({
              roomType: nextPropertyType === 'Villa' ? 'Unit' : String(item.roomType || 'Room').trim().slice(0, 60),
              rooms: Math.max(0, Math.floor(Number(item.rooms) || 0)),
              sellRate: Math.max(0, Number(item.sellRate) || 0),
              costRate: Math.max(0, Number(item.costRate) || 0),
              nights:
                Number(item.nights) > 0
                  ? Math.floor(Number(item.nights))
                  : Math.floor(Number(quantities.nights) || 1),
            }))
            .filter((item) => item.rooms > 0);

          if (parsedRoomItems.length > 0) {
            const computed = computeHotelRoomItems(parsedRoomItems, quantities.nights || 1);
            sell = computed.sell;
            hpp = computed.hpp;
            quantities.rooms = computed.totalRooms;
            const totalRoomNights = parsedRoomItems.reduce(
              (s, r) => s + r.rooms * (r.nights || quantities.nights || 1),
              0
            );
            if (totalRoomNights > 0) {
              sellRate = Math.round((sell / totalRoomNights) * 100) / 100;
              costRate = Math.round((hpp / totalRoomNights) * 100) / 100;
              nextDetails.sellRate = sellRate;
              nextDetails.costRate = costRate;
            }
            nextDetails.hotelRoomItems = parsedRoomItems;
            nextDetails.roomTypes = parsedRoomItems.map((r) => r.roomType);
            nextDetails.multiRoomType = parsedRoomItems.map((r) => `${r.rooms} ${r.roomType}`).join(', ');
          } else {
            delete nextDetails.hotelRoomItems;
            delete nextDetails.roomTypes;
            delete nextDetails.multiRoomType;
          }
        } else {
          delete nextDetails.hotelRoomItems;
          const roomTypes = Array.isArray(body.roomTypes)
            ? body.roomTypes.map((t: unknown) => String(t || '').trim().slice(0, 60)).filter(Boolean)
            : [];
          if (roomTypes.length) nextDetails.roomTypes = roomTypes;
          if (body.multiRoomType !== undefined) {
            nextDetails.multiRoomType = String(body.multiRoomType || '').trim().slice(0, 180);
          }
        }

        if (nextPropertyType === 'Villa') {
          const totalUnits = Math.max(1, quantities.rooms || 1);
          const maxAllowedPax = totalUnits * VILLA_MAX_PAX_PER_UNIT;
          const rawVp = body.villaPax !== undefined ? body.villaPax : oldDetails.villaPax;
          if (rawVp !== undefined && rawVp !== '' && rawVp !== null) {
            const vp = Math.floor(Number(rawVp));
            if (!Number.isFinite(vp) || vp < 1 || vp > maxAllowedPax) {
              throw new ApiHttpError(
                400,
                `Kapasitas Villa harus 1–${maxAllowedPax} pax (maksimal ${VILLA_MAX_PAX_PER_UNIT} pax per unit).`
              );
            }
            nextDetails.villaPax = vp;
          } else {
            delete nextDetails.villaPax;
          }
          nextDetails.roomTypes = ['Unit'];
          nextDetails.multiRoomType = `${totalUnits} Unit (Max ${maxAllowedPax} Pax)`;
        } else {
          delete nextDetails.villaPax;
        }
      } else if (nextService === 'Visa') {
        const settings = await getSettings();
        const visaProduct =
          body.visaProduct !== undefined
            ? String(body.visaProduct || '').trim().slice(0, 60)
            : String(oldDetails.visaProduct || settings.visaProducts[0] || 'Visa Group');
        if (!visaProduct) {
          throw new ApiHttpError(400, 'Produk Visa wajib dipilih.');
        }
        nextDetails.visaProduct = visaProduct;
        if (visaProduct === 'Visa + Armada') {
          const fullGroup = Math.floor(
            Number(body.fullGroup !== undefined ? body.fullGroup : oldDetails.fullGroup || quantities.pax || 35)
          );
          const chargeSeat = Number(
            body.chargeSeat !== undefined ? body.chargeSeat : oldDetails.chargeSeat || 0
          );
          const hppVisaOnly = Number(
            body.hppVisaOnly !== undefined ? body.hppVisaOnly : oldDetails.hppVisaOnly || costRate || 0
          );
          const pax = quantities.pax || 1;
          if (!Number.isFinite(fullGroup) || fullGroup < 1 || fullGroup > 500) {
            throw new ApiHttpError(400, 'Full group armada harus antara 1–500 pax.');
          }
          if (!Number.isFinite(chargeSeat) || chargeSeat < 0 || !Number.isFinite(hppVisaOnly) || hppVisaOnly < 0) {
            throw new ApiHttpError(400, 'Charge seat dan HPP Visa Only harus bernilai >= 0.');
          }
          if (pax > fullGroup) {
            throw new ApiHttpError(400, `Jumlah pax (${pax}) melebihi kapasitas full group (${fullGroup}).`);
          }
          const hppPerPax = Math.round(visaArmadaPerPax(fullGroup, pax, chargeSeat, hppVisaOnly) * 100) / 100;
          nextDetails.fullGroup = fullGroup;
          nextDetails.chargeSeat = chargeSeat;
          nextDetails.hppVisaOnly = hppVisaOnly;
          nextDetails.hppPerPax = hppPerPax;
          nextDetails.hppCurrency = rawVendorCur;
          if (body.recalculateVisaArmada === true || body.costRate === undefined) {
            costRate = hppPerPax;
            nextDetails.costRate = costRate;
            ({ sell, hpp } = formula.compute(quantities, sellRate, costRate));
          }
        } else {
          delete nextDetails.fullGroup;
          delete nextDetails.chargeSeat;
          delete nextDetails.hppVisaOnly;
          delete nextDetails.hppPerPax;
        }
      } else if (nextService === 'Ticket') {
        const airline =
          body.airline !== undefined ? String(body.airline || '').trim().slice(0, 100) : String(oldDetails.airline || '');
        const route =
          body.route !== undefined ? String(body.route || '').trim().slice(0, 180) : String(oldDetails.route || '');
        const tripType =
          body.tripType !== undefined ? normalizeTripType(body.tripType) : normalizeTripType(oldDetails.tripType);
        const seatClass =
          body.seatClass !== undefined ? normalizeSeatClass(body.seatClass) : normalizeSeatClass(oldDetails.seatClass);
        if (airline) nextDetails.airline = airline;
        else delete nextDetails.airline;
        if (route) nextDetails.route = route;
        else delete nextDetails.route;
        if (tripType) nextDetails.tripType = tripType;
        else delete nextDetails.tripType;
        if (seatClass) nextDetails.seatClass = seatClass;
        else delete nextDetails.seatClass;
      } else if (nextService === 'Haramain') {
        const route =
          body.route !== undefined ? String(body.route || '').trim().slice(0, 180) : String(oldDetails.route || '');
        const tripType =
          body.tripType !== undefined ? normalizeTripType(body.tripType) : normalizeTripType(oldDetails.tripType);
        const seatClass =
          body.seatClass !== undefined ? normalizeSeatClass(body.seatClass) : normalizeSeatClass(oldDetails.seatClass);
        if (route) nextDetails.route = route;
        else delete nextDetails.route;
        if (tripType) nextDetails.tripType = tripType;
        else delete nextDetails.tripType;
        if (seatClass) nextDetails.seatClass = seatClass;
        else delete nextDetails.seatClass;
      } else if (nextService === 'Vehicle') {
        const vehicleType =
          body.vehicleType !== undefined
            ? String(body.vehicleType || '').trim().slice(0, 100)
            : String(oldDetails.vehicleType || '');
        const armadaRoute =
          body.armadaRoute !== undefined
            ? String(body.armadaRoute || '').trim().slice(0, 180)
            : String(oldDetails.armadaRoute || '');
        const tripType =
          body.tripType !== undefined ? normalizeTripType(body.tripType) : normalizeTripType(oldDetails.tripType);
        const seatClass =
          body.seatClass !== undefined ? normalizeSeatClass(body.seatClass) : normalizeSeatClass(oldDetails.seatClass);
        if (vehicleType) nextDetails.vehicleType = vehicleType;
        else delete nextDetails.vehicleType;
        if (armadaRoute) nextDetails.armadaRoute = armadaRoute;
        else delete nextDetails.armadaRoute;
        if (tripType) nextDetails.tripType = tripType;
        else delete nextDetails.tripType;
        if (seatClass) nextDetails.seatClass = seatClass;
        else delete nextDetails.seatClass;
      } else if (nextService === 'LA B2B') {
        nextDetails.isLaB2B = true;
        nextDetails.packageType = 'LA_B2B_PACKAGE';
        nextDetails.packageName = String(
          body.packageName !== undefined ? body.packageName : oldDetails.packageName || nextDescription
        )
          .trim()
          .slice(0, 180);
        nextDetails.paxTotal = quantities.pax || 1;
        nextDetails.daysTotal = quantities.days || 1;

        const requestedMode: LaBookingMode =
          String(body.laMode || '').toUpperCase() === 'SUMMARY' || body.hideComponentBreakdown === true
            ? 'SUMMARY'
            : String(body.laMode || '').toUpperCase() === 'COMPONENTS' || body.hideComponentBreakdown === false
            ? 'COMPONENTS'
            : isLaSummaryMode(oldDetails, oldBooking.service) && body.service === undefined
            ? 'SUMMARY'
            : 'COMPONENTS';

        if (requestedMode === 'SUMMARY') {
          const rawSummaryItems = Array.isArray(body.laSummaryItems)
            ? (body.laSummaryItems as Array<Record<string, unknown>>)
            : body.service === undefined && Array.isArray(oldDetails.laSummaryItems)
            ? (oldDetails.laSummaryItems as unknown as Array<Record<string, unknown>>)
            : null;
          if (!rawSummaryItems || rawSummaryItems.length === 0) {
            throw new ApiHttpError(400, 'Tambahkan minimal 1 item produk pada booking LA B2B tanpa rincian.');
          }
          const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
          for (const item of rawSummaryItems) {
            const pName = String(item?.productName ?? item?.name ?? item?.description ?? '').trim();
            if (!pName) {
              throw new ApiHttpError(400, 'Setiap item LA B2B wajib memiliki nama Item Produk.');
            }
            const qtyVal = Number(item?.quantity ?? item?.qty);
            if (!Number.isFinite(qtyVal) || qtyVal <= 0) {
              throw new ApiHttpError(400, `Qty untuk "${pName}" harus lebih besar dari 0.`);
            }
            const priceVal = Number(item?.unitPrice ?? item?.sellRate ?? item?.price ?? 0);
            if (!Number.isFinite(priceVal) || priceVal < 0) {
              throw new ApiHttpError(400, `Harga Satuan untuk "${pName}" tidak valid.`);
            }
            const discVal = Number(item?.discountPercent ?? item?.discount ?? 0);
            if (!Number.isFinite(discVal) || discVal < 0 || discVal > 100) {
              throw new ApiHttpError(400, `Diskon (%) untuk "${pName}" harus antara 0 dan 100.`);
            }
            const costVal = Number(item?.costRate ?? item?.hppRate ?? 0);
            if (!Number.isFinite(costVal) || costVal < 0) {
              throw new ApiHttpError(400, `HPP Satuan untuk "${pName}" tidak valid.`);
            }
            const cIn = String(item?.checkIn || item?.startDate || '').trim().slice(0, 10);
            const cOut = String(item?.checkOut || item?.endDate || '').trim().slice(0, 10);
            if ((cIn && !isoDateRe.test(cIn)) || (cOut && !isoDateRe.test(cOut))) {
              throw new ApiHttpError(400, `Format tanggal untuk "${pName}" tidak valid (YYYY-MM-DD).`);
            }
            if (cIn && cOut && cOut < cIn) {
              throw new ApiHttpError(400, `Tanggal Check Out untuk "${pName}" tidak boleh lebih awal dari Check in.`);
            }
          }
          const parsedSummary = normalizeLaSummaryItems(rawSummaryItems);
          const dec = sumLaSummaryItemsDecimal(parsedSummary);
          const calcRes = computeLaSummaryItems(parsedSummary, quantities.pax || undefined);
          sell = calcRes.totalSell;
          hpp = calcRes.totalHpp;
          sellRate = calcRes.sellPerPax;
          costRate = calcRes.hppPerPax;
          nextDetails.sellRate = sellRate;
          nextDetails.costRate = costRate;
          nextDetails.laMode = 'SUMMARY';
          nextDetails.hideComponentBreakdown = true;
          nextDetails.laSummaryItems = parsedSummary;
          nextDetails.grossSellTotal = calcRes.grossSell;
          nextDetails.discountTotal = calcRes.discountTotal;
          nextDetails.componentSellTotal = sell;
          nextDetails.componentCostTotal = hpp;
          nextDetails.calculationDiscrepancy = 0;
          nextDetails.antiDoubleBookingStatus = 'VERIFIED_SAFE';
          if (calcRes.minCheckIn && !nextDetails.startDate) nextDetails.startDate = calcRes.minCheckIn;
          if (calcRes.maxCheckOut && !nextDetails.endDate) nextDetails.endDate = calcRes.maxCheckOut;
          const reqQty =
            body.quantities && typeof body.quantities === 'object'
              ? (body.quantities as Record<string, unknown>)
              : {};
          if (reqQty.days === undefined && calcRes.maxDuration > 0) {
            quantities.days = Math.max(1, calcRes.maxDuration);
            nextDetails.daysTotal = quantities.days;
          }
          if (reqQty.pax === undefined && calcRes.totalQty > 0) {
            quantities.pax = Math.max(1, Math.round(calcRes.totalQty));
            nextDetails.paxTotal = quantities.pax;
          }
          delete nextDetails.laComponents;
          delete nextDetails.conflictNotes;
        } else {
          nextDetails.laMode = 'COMPONENTS';
          nextDetails.hideComponentBreakdown = false;
          delete nextDetails.laSummaryItems;
          delete nextDetails.grossSellTotal;
          delete nextDetails.discountTotal;

          const rawComps = Array.isArray(body.laComponents)
            ? (body.laComponents as Array<Record<string, unknown>>)
            : body.service === undefined && Array.isArray(oldDetails.laComponents)
            ? (oldDetails.laComponents as unknown as Array<Record<string, unknown>>)
            : null;
          if (rawComps && rawComps.length > 0) {
            const parsedComps = normalizeBookingComponents(rawComps, 'Komponen LA');

            const allOtherBookings = (
              await tx
                .select({
                  id: bookings.id,
                  reference: bookings.reference,
                  service: bookings.service,
                  invoiceDate: bookings.invoiceDate,
                  serviceDetails: bookings.serviceDetails,
                  description: bookings.description,
                  status: bookings.status,
                })
                .from(bookings)
            ).filter((row) => row.id !== id);
            const conflicts = detectLaDoubleBookings(parsedComps, allOtherBookings);
            nextDetails.antiDoubleBookingStatus = conflicts.length > 0 ? 'POTENTIAL_CONFLICT' : 'VERIFIED_SAFE';
            if (conflicts.length > 0) {
              nextDetails.conflictNotes = conflicts.map((c) => `[${c.componentName}] ${c.message}`);
            } else {
              delete nextDetails.conflictNotes;
            }

            const dec = sumLaComponentsDecimal(parsedComps);
            const calcRes = computeLaComponents(parsedComps, quantities.pax || 1);
            sell = calcRes.totalSell;
            hpp = calcRes.totalHpp;
            sellRate = Number(divAndRound(dec.totalSellStr, Math.max(1, quantities.pax || 1), 2, 'HALF_UP'));
            costRate = Number(divAndRound(dec.totalHppStr, Math.max(1, quantities.pax || 1), 2, 'HALF_UP'));
            nextDetails.sellRate = sellRate;
            nextDetails.costRate = costRate;
            nextDetails.laComponents = parsedComps;
            nextDetails.componentSellTotal = sell;
            nextDetails.componentCostTotal = hpp;
            nextDetails.calculationDiscrepancy = 0;
          }
        }
      } else if (nextService === 'LA / City Tour') {
        delete nextDetails.isLaB2B;
        if (body.packageName !== undefined) {
          const pkg = String(body.packageName || '').trim().slice(0, 180);
          if (pkg) nextDetails.packageName = pkg;
          else delete nextDetails.packageName;
        }
        const explicitComps = Array.isArray(body.laComponents)
          ? (body.laComponents as Array<Record<string, unknown>>)
          : null;
        const inheritedComps =
          explicitComps === null &&
          body.service === undefined &&
          Array.isArray(oldDetails.laComponents) &&
          oldDetails.laComponents.length > 0 &&
          body.sellRate === undefined &&
          body.costRate === undefined &&
          body.quantities === undefined
            ? (oldDetails.laComponents as unknown as Array<Record<string, unknown>>)
            : null;
        const activeOtherComps = explicitComps ?? inheritedComps;
        if (activeOtherComps && activeOtherComps.length > 0) {
          for (const item of activeOtherComps) {
            if (!String(item?.name ?? '').trim()) {
              throw new ApiHttpError(400, 'Setiap komponen pada layanan Other wajib memiliki nama produk.');
            }
            const qVal = Number(item?.quantity);
            if (!Number.isFinite(qVal) || qVal <= 0) {
              throw new ApiHttpError(400, 'Qty setiap komponen pada layanan Other harus lebih besar dari 0.');
            }
          }
          const parsedComps = normalizeBookingComponents(activeOtherComps, 'Komponen Other');
          const dec = sumLaComponentsDecimal(parsedComps);
          const calcRes = computeLaComponents(parsedComps, quantities.pax || 1);
          sell = calcRes.totalSell;
          hpp = calcRes.totalHpp;
          sellRate = Number(divAndRound(dec.totalSellStr, Math.max(1, quantities.pax || 1), 2, 'HALF_UP'));
          costRate = Number(divAndRound(dec.totalHppStr, Math.max(1, quantities.pax || 1), 2, 'HALF_UP'));
          nextDetails.packageType = 'OTHER_CUSTOM_COMPONENTS';
          nextDetails.paxTotal = quantities.pax || 1;
          nextDetails.daysTotal = quantities.days || 1;
          nextDetails.sellRate = sellRate;
          nextDetails.costRate = costRate;
          nextDetails.laComponents = parsedComps;
          nextDetails.componentSellTotal = sell;
          nextDetails.componentCostTotal = hpp;
          nextDetails.calculationDiscrepancy = 0;
        } else if (explicitComps !== null && explicitComps.length === 0) {
          delete nextDetails.laComponents;
          delete nextDetails.componentSellTotal;
          delete nextDetails.componentCostTotal;
          delete nextDetails.calculationDiscrepancy;
          if (nextDetails.packageType === 'OTHER_CUSTOM_COMPONENTS') {
            delete nextDetails.packageType;
          }
        }
      }

      // Optional integration into a parent LA B2B booking (prevents double-entry of revenue/booking)
      if (nextService === 'LA B2B') {
        delete nextDetails.isPartOfLaB2b;
        delete nextDetails.laB2bParentBookingId;
        delete nextDetails.laB2bParentReference;
        delete nextDetails.laB2bParentPackageName;
        delete nextDetails.laB2bRevenueMode;
      } else if (body.isPartOfLaB2b === false) {
        delete nextDetails.isPartOfLaB2b;
        delete nextDetails.laB2bParentBookingId;
        delete nextDetails.laB2bParentReference;
        delete nextDetails.laB2bParentPackageName;
        delete nextDetails.laB2bRevenueMode;
      } else if (body.isPartOfLaB2b === true || (body.isPartOfLaB2b === undefined && oldDetails.isPartOfLaB2b)) {
        const rawParentId =
          body.laB2bParentBookingId !== undefined
            ? Number(body.laB2bParentBookingId)
            : Number(oldDetails.laB2bParentBookingId);
        if (!Number.isFinite(rawParentId) || rawParentId <= 0) {
          throw new ApiHttpError(400, 'Pilih booking induk LA B2B terlebih dahulu untuk mengaktifkan integrasi.');
        }
        if (Math.trunc(rawParentId) === oldBooking.id) {
          throw new ApiHttpError(400, 'Booking tidak dapat ditautkan ke dirinya sendiri.');
        }
        const [parentRow] = await tx
          .select({
            id: bookings.id,
            reference: bookings.reference,
            service: bookings.service,
            description: bookings.description,
            serviceDetails: bookings.serviceDetails,
          })
          .from(bookings)
          .where(eq(bookings.id, Math.trunc(rawParentId)));
        if (!parentRow || normalizeServiceKey(parentRow.service) !== 'LA B2B') {
          throw new ApiHttpError(400, 'Booking induk LA B2B tidak ditemukan atau bukan bertipe LA B2B.');
        }
        let parentPkg = parentRow.description || 'Paket LA B2B';
        if (parentRow.serviceDetails) {
          try {
            const pParsed = JSON.parse(parentRow.serviceDetails) as { packageName?: string };
            if (pParsed?.packageName && String(pParsed.packageName).trim()) {
              parentPkg = String(pParsed.packageName).trim();
            }
          } catch {
            // ignore malformed JSON
          }
        }
        const revenueMode: LaB2bRevenueMode =
          body.laB2bRevenueMode === 'SEPARATE_BILLING'
            ? 'SEPARATE_BILLING'
            : body.laB2bRevenueMode === 'INCLUDED_IN_PARENT'
            ? 'INCLUDED_IN_PARENT'
            : oldDetails.laB2bRevenueMode === 'SEPARATE_BILLING'
            ? 'SEPARATE_BILLING'
            : 'INCLUDED_IN_PARENT';
        nextDetails.isPartOfLaB2b = true;
        nextDetails.laB2bParentBookingId = parentRow.id;
        nextDetails.laB2bParentReference = parentRow.reference;
        nextDetails.laB2bParentPackageName = parentPkg.slice(0, 180);
        nextDetails.laB2bRevenueMode = revenueMode;
      }

      // Optional additional cost / deduction rows (penambahan / pengurangan biaya lain)
      const nextAdjustments: BookingAdjustmentItem[] =
        body.adjustments !== undefined
          ? normalizeBookingAdjustments(body.adjustments)
          : normalizeBookingAdjustments(oldDetails.adjustments);
      const nextAdjSummary = computeBookingAdjustments(nextAdjustments);
      const baseSellBeforeAdj = sell;
      const baseHppBeforeAdj = hpp;
      if (nextAdjustments.length > 0) {
        sell = Math.round((sell + nextAdjSummary.netSell) * 100) / 100;
        hpp = Math.round((hpp + nextAdjSummary.netHpp) * 100) / 100;
        nextDetails.adjustments = nextAdjustments;
        nextDetails.baseSellTotal = baseSellBeforeAdj;
        nextDetails.baseHppTotal = baseHppBeforeAdj;
        nextDetails.adjustmentSellTotal = nextAdjSummary.netSell;
        nextDetails.adjustmentHppTotal = nextAdjSummary.netHpp;
      } else {
        delete nextDetails.adjustments;
        delete nextDetails.baseSellTotal;
        delete nextDetails.baseHppTotal;
        delete nextDetails.adjustmentSellTotal;
        delete nextDetails.adjustmentHppTotal;
      }

      const patchIsIncludedInLaB2b =
        nextService !== 'LA B2B' &&
        Boolean(nextDetails.isPartOfLaB2b) &&
        nextDetails.laB2bRevenueMode !== 'SEPARATE_BILLING';

      if (sell < 0) {
        throw new ApiHttpError(400, 'Total nilai jual (Sell) tidak boleh negatif.');
      }
      if (hpp < 0) {
        throw new ApiHttpError(400, 'Total nilai HPP tidak boleh negatif.');
      }
      if (!patchIsIncludedInLaB2b && sell <= 0) {
        throw new ApiHttpError(400, 'Total nilai jual (Sell) harus lebih besar dari 0.');
      }

      // Guard against shrinking Sell/HPP below already-paid active payments
      const proposedRowForCheck = {
        ...oldBooking,
        service: nextService,
        description: nextDescription,
        clientId: nextClientId,
        vendorId: nextVendorId,
        currency: rawClientCur,
        clientCurrency: rawClientCur,
        vendorCurrency: rawVendorCur,
        sell: sell.toFixed(2),
        hpp: hpp.toFixed(2),
        invoiceDate: nextInvoiceDate,
        status: nextStatus,
        serviceDetails: JSON.stringify(nextDetails),
      };
      const inCheck = computeBookingSideProgress(proposedRowForCheck, activePays, 'in');
      const outCheck = computeBookingSideProgress(proposedRowForCheck, activePays, 'out');
      if (inCheck.paidOriginal > sell + 0.05) {
        throw new ApiHttpError(
          400,
          `Total Jual baru (${rawClientCur} ${sell.toLocaleString('en-US')}) lebih kecil dari pembayaran masuk aktif (${rawClientCur} ${inCheck.paidOriginal.toLocaleString('en-US')}). Lakukan Void/Re-allocate kelebihan pembayaran terlebih dahulu.`
        );
      }
      if (outCheck.paidOriginal > hpp + 0.05) {
        throw new ApiHttpError(
          400,
          `Total HPP baru (${rawVendorCur} ${hpp.toLocaleString('en-US')}) lebih kecil dari pembayaran vendor aktif (${rawVendorCur} ${outCheck.paidOriginal.toLocaleString('en-US')}). Lakukan Void/Re-allocate kelebihan Pay Out terlebih dahulu.`
        );
      }

      // Clear stale itemSummary when item parameters changed so describeServiceDetails renders fresh specs
      delete nextDetails.itemSummary;

      // Build human-readable audit diff
      const changes: BookingEditLogChange[] = [];
      const pushDiff = (field: string, label: string, before: string, after: string) => {
        if (before !== after) {
          changes.push({ field, label, before: before || '—', after: after || '—' });
        }
      };

      pushDiff('service', 'Jenis Layanan', getServiceDisplayLabel(oldBooking.service), getServiceDisplayLabel(nextService));
      pushDiff('description', 'Deskripsi Order', oldBooking.description, nextDescription);
      pushDiff('clientId', 'Client / Agent', oldClient?.name || String(oldBooking.clientId || ''), newClient.name);
      pushDiff('vendorId', 'Vendor / Supplier', oldVendor?.name || String(oldBooking.vendorId || ''), newVendor.name);
      pushDiff('invoiceDate', 'Tanggal Invoice', oldBooking.invoiceDate, nextInvoiceDate);
      pushDiff('status', 'Status Booking', oldBooking.status, nextStatus);
      pushDiff(
        'period',
        'Jadwal Layanan',
        [oldDetails.startDate || '', oldDetails.endDate || ''].filter(Boolean).join(' s/d '),
        [startDate, endDate].filter(Boolean).join(' s/d ')
      );
      pushDiff(
        'etaEtd',
        'ETA / ETD',
        [oldDetails.startEta || '', oldDetails.endEtd || ''].filter(Boolean).join(' → '),
        [startEta, endEtd].filter(Boolean).join(' → ')
      );
      pushDiff(
        'currencies',
        'Mata Uang (Jual / HPP)',
        `${oldBooking.clientCurrency || oldBooking.currency} / ${oldBooking.vendorCurrency || oldBooking.currency}`,
        `${rawClientCur} / ${rawVendorCur}`
      );
      pushDiff(
        'quantities',
        'Kuantitas Item',
        Object.entries(oldQuantities).map(([k, v]) => `${k}:${v}`).join(', '),
        Object.entries(quantities).map(([k, v]) => `${k}:${v}`).join(', ')
      );
      pushDiff(
        'unitRates',
        'Tarif Satuan (Jual / HPP)',
        `${Number(oldDetails.sellRate || 0)} / ${Number(oldDetails.costRate || 0)}`,
        `${sellRate} / ${costRate}`
      );
      if (oldDetails.hotelName !== nextDetails.hotelName || oldDetails.hotelCity !== nextDetails.hotelCity) {
        pushDiff(
          'hotel',
          'Hotel / Villa & Kota',
          [oldDetails.hotelName, oldDetails.hotelCity].filter(Boolean).join(' · '),
          [nextDetails.hotelName, nextDetails.hotelCity].filter(Boolean).join(' · ')
        );
      }
      if (
        (oldDetails.hotelPropertyType || 'Hotel Room') !== (nextDetails.hotelPropertyType || 'Hotel Room') ||
        (oldDetails.villaPax || '') !== (nextDetails.villaPax || '')
      ) {
        pushDiff(
          'hotelPropertyType',
          'Tipe Properti & Kapasitas',
          [oldDetails.hotelPropertyType || 'Hotel Room', oldDetails.villaPax ? `${oldDetails.villaPax} Pax` : ''].filter(Boolean).join(' · '),
          [nextDetails.hotelPropertyType || 'Hotel Room', nextDetails.villaPax ? `${nextDetails.villaPax} Pax` : ''].filter(Boolean).join(' · ')
        );
      }
      if (JSON.stringify(oldDetails.hotelRoomItems || []) !== JSON.stringify(nextDetails.hotelRoomItems || [])) {
        pushDiff(
          'hotelRoomItems',
          'Rincian Tipe Kamar',
          (oldDetails.hotelRoomItems || []).map((r) => `${r.rooms} ${r.roomType}@${r.sellRate}/${r.costRate}`).join(', '),
          (nextDetails.hotelRoomItems || []).map((r) => `${r.rooms} ${r.roomType}@${r.sellRate}/${r.costRate}`).join(', ')
        );
      }
      if (oldDetails.airline !== nextDetails.airline || oldDetails.route !== nextDetails.route) {
        pushDiff(
          'flightRoute',
          'Maskapai / Rute',
          [oldDetails.airline, oldDetails.route].filter(Boolean).join(' · '),
          [nextDetails.airline, nextDetails.route].filter(Boolean).join(' · ')
        );
      }
      if (oldDetails.vehicleType !== nextDetails.vehicleType || oldDetails.armadaRoute !== nextDetails.armadaRoute) {
        pushDiff(
          'armada',
          'Armada & Rute',
          [oldDetails.vehicleType, oldDetails.armadaRoute].filter(Boolean).join(' · '),
          [nextDetails.vehicleType, nextDetails.armadaRoute].filter(Boolean).join(' · ')
        );
      }
      if (oldDetails.tripType !== nextDetails.tripType) {
        pushDiff('tripType', 'Tipe Trip', formatTripTypeLabel(oldDetails.tripType), formatTripTypeLabel(nextDetails.tripType));
      }
      if (oldDetails.seatClass !== nextDetails.seatClass) {
        pushDiff('seatClass', 'Kelas Kursi', formatSeatClassLabel(oldDetails.seatClass), formatSeatClassLabel(nextDetails.seatClass));
      }
      if (oldDetails.visaProduct !== nextDetails.visaProduct) {
        pushDiff('visaProduct', 'Produk Visa', String(oldDetails.visaProduct || ''), String(nextDetails.visaProduct || ''));
      }
      if (JSON.stringify(oldDetails.laComponents || []) !== JSON.stringify(nextDetails.laComponents || [])) {
        pushDiff(
          'laComponents',
          isOtherService(nextService) ? 'Komponen Other' : 'Komponen LA B2B',
          `${(oldDetails.laComponents || []).length} komponen`,
          `${(nextDetails.laComponents || []).length} komponen`
        );
      }
      if (
        (oldDetails.laMode || 'COMPONENTS') !== (nextDetails.laMode || 'COMPONENTS') &&
        (oldBooking.service === 'LA B2B' || nextService === 'LA B2B')
      ) {
        pushDiff(
          'laMode',
          'Mode Input LA B2B',
          oldDetails.laMode === 'SUMMARY' ? 'Tanpa Rincian Komponen' : 'Dengan Rincian Komponen',
          nextDetails.laMode === 'SUMMARY' ? 'Tanpa Rincian Komponen' : 'Dengan Rincian Komponen'
        );
      }
      if (JSON.stringify(oldDetails.laSummaryItems || []) !== JSON.stringify(nextDetails.laSummaryItems || [])) {
        pushDiff(
          'laSummaryItems',
          'Item Produk LA B2B (Ringkas)',
          (oldDetails.laSummaryItems || [])
            .map((it) => `${it.productName} (${it.quantity}×${it.duration}@${it.unitPrice}${it.discountPercent ? `-${it.discountPercent}%` : ''})`)
            .join(', '),
          (nextDetails.laSummaryItems || [])
            .map((it) => `${it.productName} (${it.quantity}×${it.duration}@${it.unitPrice}${it.discountPercent ? `-${it.discountPercent}%` : ''})`)
            .join(', ')
        );
      }
      const oldLaLink = extractLaB2bLink({ service: oldBooking.service, serviceDetails: JSON.stringify(oldDetails) });
      const nextLaLink = extractLaB2bLink({ service: nextService, serviceDetails: JSON.stringify(nextDetails) });
      if (
        oldLaLink.isPartOfLaB2b !== nextLaLink.isPartOfLaB2b ||
        oldLaLink.parentBookingId !== nextLaLink.parentBookingId ||
        oldLaLink.revenueMode !== nextLaLink.revenueMode
      ) {
        pushDiff(
          'laB2bLink',
          'Integrasi Induk LA B2B',
          oldLaLink.isPartOfLaB2b
            ? `${oldLaLink.parentReference} (${oldLaLink.revenueMode === 'INCLUDED_IN_PARENT' ? 'Ikut Induk' : 'Tagihan Terpisah'})`
            : 'Berdiri sendiri',
          nextLaLink.isPartOfLaB2b
            ? `${nextLaLink.parentReference} (${nextLaLink.revenueMode === 'INCLUDED_IN_PARENT' ? 'Ikut Induk' : 'Tagihan Terpisah'})`
            : 'Berdiri sendiri'
        );
      }
      if (Math.abs(n(oldBooking.sell) - sell) > 0.001) {
        pushDiff(
          'sell',
          `Total Jual (${rawClientCur})`,
          n(oldBooking.sell).toLocaleString('en-US'),
          sell.toLocaleString('en-US')
        );
      }
      if (Math.abs(n(oldBooking.hpp) - hpp) > 0.001) {
        pushDiff(
          'hpp',
          `Total HPP (${rawVendorCur})`,
          n(oldBooking.hpp).toLocaleString('en-US'),
          hpp.toLocaleString('en-US')
        );
      }
      if (String(oldDetails.notes || '') !== String(nextDetails.notes || '')) {
        pushDiff('notes', 'Catatan Item', String(oldDetails.notes || ''), String(nextDetails.notes || ''));
      }
      if (JSON.stringify(oldDetails.adjustments || []) !== JSON.stringify(nextDetails.adjustments || [])) {
        pushDiff(
          'adjustments',
          'Penyesuaian Biaya Lain / Pengurangan',
          formatBookingAdjustmentsSummary(oldDetails.adjustments),
          formatBookingAdjustmentsSummary(nextDetails.adjustments)
        );
      }
      if (String(oldDetails.hcnResvNumber || '') !== String(nextDetails.hcnResvNumber || '')) {
        pushDiff(
          'hcnResvNumber',
          'Nomor HCN / RESV',
          String(oldDetails.hcnResvNumber || 'Kosong'),
          String(nextDetails.hcnResvNumber || 'Kosong')
        );
      }
      if (String(oldDetails.contactPersonName || '') !== String(nextDetails.contactPersonName || '')) {
        pushDiff(
          'contactPersonName',
          'Nama Contact Person',
          String(oldDetails.contactPersonName || 'Kosong'),
          String(nextDetails.contactPersonName || 'Kosong')
        );
      }
      if (String(oldDetails.contactPersonPhone || '') !== String(nextDetails.contactPersonPhone || '')) {
        pushDiff(
          'contactPersonPhone',
          'No. Contact Person',
          String(oldDetails.contactPersonPhone || 'Kosong'),
          String(nextDetails.contactPersonPhone || 'Kosong')
        );
      }

      const prevLogs: BookingEditLogEntry[] = Array.isArray(oldDetails.editLogs)
        ? (oldDetails.editLogs as BookingEditLogEntry[])
        : [];
      const editLogEntry: BookingEditLogEntry = {
        id: `ED-${randomUUID().slice(0, 8).toUpperCase()}`,
        editedAt: new Date().toISOString(),
        editedDate: today(),
        editNote,
        changes,
      };
      nextDetails.editLogs = [...prevLogs, editLogEntry];

      await tx
        .update(bookings)
        .set({
          service: nextService,
          description: nextDescription,
          clientId: nextClientId,
          vendorId: nextVendorId,
          currency: rawClientCur,
          clientCurrency: rawClientCur,
          vendorCurrency: rawVendorCur,
          sell: sell.toFixed(2),
          hpp: hpp.toFixed(2),
          invoiceDate: nextInvoiceDate,
          status: nextStatus,
          serviceDetails: JSON.stringify(nextDetails),
        })
        .where(eq(bookings.id, id));

      const synced = await syncBookingAverageExchangeRates(tx, id);
      const editActor = getVerifiedActor(req);
      const oldManualRate = Number(oldDetails.manualExchangeRate ?? 0);
      const nextManualRate = Number(nextDetails.manualExchangeRate ?? 0);
      const oldVendorRate = Number(oldDetails.vendorExchangeRate ?? 0);
      const nextVendorRate = Number(nextDetails.vendorExchangeRate ?? 0);
      const ratesExplicitlyChanged =
        (nextManualRate > 0 && Math.abs(oldManualRate - nextManualRate) > 0.000001 && body.manualExchangeRate !== undefined) ||
        (nextVendorRate > 0 && Math.abs(oldVendorRate - nextVendorRate) > 0.000001 && body.vendorExchangeRate !== undefined);
      const financiallyChanged =
        Number(oldBooking.sell || 0).toFixed(2) !== sell.toFixed(2) ||
        Number(oldBooking.hpp || 0).toFixed(2) !== hpp.toFixed(2) ||
        String(oldBooking.clientCurrency || oldBooking.currency || '').toUpperCase() !== rawClientCur.toUpperCase() ||
        String(oldBooking.vendorCurrency || oldBooking.currency || '').toUpperCase() !== rawVendorCur.toUpperCase() ||
        String(oldBooking.service || '') !== String(nextService || '') ||
        oldBooking.clientId !== nextClientId ||
        oldBooking.vendorId !== nextVendorId ||
        String(oldBooking.invoiceDate || '') !== String(nextInvoiceDate || '') ||
        ratesExplicitlyChanged;

      let [finalBooking] = await tx.select().from(bookings).where(eq(bookings.id, id));
      if (finalBooking && (oldBooking.arJournalEntryId || oldBooking.apJournalEntryId) && financiallyChanged) {
        await reverseBookingRecognitionAccounting(tx, {
          booking: oldBooking,
          correctionDate: today(),
          reason: `Edit Booking: ${editNote}`,
          actorUid: editActor.uid,
          actorEmail: editActor.email,
        });
        const ratePatch: Partial<typeof bookings.$inferInsert> = {
          arJournalEntryId: null,
          apJournalEntryId: null,
          arRecognizedAt: null,
          apRecognizedAt: null,
        };
        if (rawClientCur.toUpperCase() === 'IDR') {
          ratePatch.clientContractRate = toDbRate6(1);
        } else if (body.manualExchangeRate !== undefined && nextManualRate > 0) {
          ratePatch.clientContractRate = toDbRate6(nextManualRate);
        }
        if (rawVendorCur.toUpperCase() === 'IDR') {
          ratePatch.vendorContractRate = toDbRate6(1);
        } else if (body.vendorExchangeRate !== undefined && nextVendorRate > 0) {
          ratePatch.vendorContractRate = toDbRate6(nextVendorRate);
        }
        const [clearedBooking] = await tx
          .update(bookings)
          .set(ratePatch)
          .where(eq(bookings.id, id))
          .returning();
        if (clearedBooking && String(clearedBooking.status || '').trim().toUpperCase() !== 'CANCELLED') {
          await postBookingRecognitionAccounting(tx, {
            booking: clearedBooking,
            actorUid: editActor.uid,
            actorEmail: editActor.email,
          });
        }
        [finalBooking] = await tx.select().from(bookings).where(eq(bookings.id, id));
      }

      return {
        booking: finalBooking,
        editLog: editLogEntry,
        editLogEntry,
        syncedDocumentsCount: synced.syncedDocumentsCount,
      };
    });

    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof ApiHttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Direct booking edit error:', error);
    res.status(500).json({ error: 'Gagal menyimpan perubahan item booking.' });
  }
}

apiRouter.patch('/bookings/:id', handleDirectBookingEdit);
apiRouter.post('/bookings/:id/edit', handleDirectBookingEdit);

// Lightweight inline update for Booking HCN / RESV Number (auto-syncs linked Invoice/CL/Receipt documents)
apiRouter.patch('/bookings/:id/hcn', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid booking ID.' });
    }

    const hasHcnField =
      req.body?.hcnResvNumber !== undefined ||
      req.body?.hcnNumber !== undefined ||
      req.body?.resvNumber !== undefined;
    const hasCpNameField = req.body?.contactPersonName !== undefined;
    const hasCpPhoneField = req.body?.contactPersonPhone !== undefined;

    const rawValue = req.body?.hcnResvNumber ?? req.body?.hcnNumber ?? req.body?.resvNumber ?? '';
    const nextHcn = normalizeHcnResvNumber(rawValue);
    const nextCpName = normalizeContactPersonName(req.body?.contactPersonName);
    const nextCpPhone = normalizeContactPersonPhone(req.body?.contactPersonPhone);

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${id})`);

      const [oldBooking] = await tx.select().from(bookings).where(eq(bookings.id, id));
      if (!oldBooking) {
        throw new ApiHttpError(404, 'Booking tidak ditemukan.');
      }
      if (isBookingCancelled(oldBooking)) {
        throw new ApiHttpError(400, 'Booking yang sudah dibatalkan (Cancelled) tidak dapat diubah.');
      }

      const oldDetails =
        (parseServiceDetails(oldBooking.serviceDetails) as (ServiceDetails & Record<string, unknown>) | null) || {
          quantities: {},
          sellRate: n(oldBooking.sell),
          costRate: n(oldBooking.hpp),
          sellCurrency: (oldBooking.clientCurrency || oldBooking.currency || 'SAR').toUpperCase(),
          costCurrency: (oldBooking.vendorCurrency || oldBooking.currency || 'SAR').toUpperCase(),
        };

      const nextDetails: ServiceDetails & Record<string, unknown> = { ...oldDetails };
      if (hasHcnField || (!hasCpNameField && !hasCpPhoneField)) {
        if (nextHcn) {
          nextDetails.hcnResvNumber = nextHcn;
        } else {
          delete nextDetails.hcnResvNumber;
        }
      }
      if (hasCpNameField) {
        if (nextCpName) nextDetails.contactPersonName = nextCpName;
        else delete nextDetails.contactPersonName;
      }
      if (hasCpPhoneField) {
        if (nextCpPhone) nextDetails.contactPersonPhone = nextCpPhone;
        else delete nextDetails.contactPersonPhone;
      }

      const [updatedBooking] = await tx
        .update(bookings)
        .set({
          serviceDetails: JSON.stringify(nextDetails),
        })
        .where(eq(bookings.id, id))
        .returning();

      const syncedDocumentsCount = await syncLinkedDocumentsForBooking(tx, id);
      const savedCp = extractBookingContactPerson(updatedBooking);
      return {
        booking: updatedBooking,
        hcnResvNumber: extractBookingHcnResv(updatedBooking),
        contactPersonName: savedCp.name,
        contactPersonPhone: savedCp.phone,
        syncedDocumentsCount,
      };
    });

    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ApiHttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Update booking HCN / RESV error:', error);
    res.status(500).json({ error: 'Gagal menyimpan nomor HCN / RESV.' });
  }
});

const ALLOWED_BOOKING_STATUSES = new Set([
  'Confirmed',
  'Pending',
  'In progress',
  'Completed',
  'Cancelled',
  'Expired',
  'Archived',
]);

// Batch edit bookings (status, invoiceDate, clientId, vendorId, description)
apiRouter.post('/bookings/batch-edit', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const body = req.body || {};
    const bookingIds: number[] = Array.isArray(body.bookingIds)
      ? Array.from(new Set(body.bookingIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
    if (!bookingIds.length) {
      return res.status(400).json({ error: 'Pilih minimal 1 booking untuk diedit.' });
    }
    if (bookingIds.length > 50) {
      return res.status(400).json({ error: 'Maksimal 50 booking per operasi edit massal.' });
    }

    const updates = body.updates && typeof body.updates === 'object' ? body.updates : body;
    const setData: Partial<typeof bookings.$inferInsert> = {};

    if (updates.status !== undefined && updates.status !== '') {
      const nextStatus = String(updates.status).trim();
      if (!ALLOWED_BOOKING_STATUSES.has(nextStatus)) {
        return res.status(400).json({ error: 'Status booking tidak valid.' });
      }
      setData.status = nextStatus;
    }

    if (updates.invoiceDate !== undefined && updates.invoiceDate !== '') {
      const nextDate = String(updates.invoiceDate).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
        return res.status(400).json({ error: 'Format tanggal booking tidak valid (YYYY-MM-DD).' });
      }
      setData.invoiceDate = nextDate;
    }

    if (updates.clientId !== undefined && updates.clientId !== '' && updates.clientId !== null) {
      const cid = parsePositiveInt(updates.clientId);
      if (!cid) return res.status(400).json({ error: 'Client ID tidak valid.' });
      const [client] = await db.select({ id: parties.id, kind: parties.kind }).from(parties).where(eq(parties.id, cid));
      if (client?.kind !== 'client') {
        return res.status(400).json({ error: 'Client yang dipilih tidak valid.' });
      }
      setData.clientId = cid;
    }

    if (updates.vendorId !== undefined && updates.vendorId !== '' && updates.vendorId !== null) {
      const vid = parsePositiveInt(updates.vendorId);
      if (!vid) return res.status(400).json({ error: 'Vendor ID tidak valid.' });
      const [vendor] = await db.select({ id: parties.id, kind: parties.kind }).from(parties).where(eq(parties.id, vid));
      if (vendor?.kind !== 'vendor') {
        return res.status(400).json({ error: 'Vendor yang dipilih tidak valid.' });
      }
      setData.vendorId = vid;
    }

    if (updates.description !== undefined && String(updates.description).trim() !== '') {
      setData.description = String(updates.description).trim().slice(0, 240);
    }

    const rawTripType =
      updates.tripType !== undefined && String(updates.tripType).trim() !== ''
        ? String(updates.tripType).trim()
        : null;
    const nextTripType = rawTripType !== null ? normalizeTripType(rawTripType) : null;
    if (rawTripType !== null && !nextTripType) {
      return res.status(400).json({ error: 'Tipe perjalanan tidak valid (ONE_WAY, RETURN, atau MULTI).' });
    }
    const rawSeatClass =
      updates.seatClass !== undefined && String(updates.seatClass).trim() !== ''
        ? String(updates.seatClass).trim()
        : null;
    const nextSeatClass = rawSeatClass !== null ? normalizeSeatClass(rawSeatClass) : null;
    if (rawSeatClass !== null && !nextSeatClass) {
      return res.status(400).json({ error: 'Kelas layanan tidak valid (ECONOMY atau BUSINESS).' });
    }

    if (Object.keys(setData).length === 0 && !nextTripType && !nextSeatClass) {
      return res.status(400).json({ error: 'Isi minimal satu kolom perubahan untuk diterapkan.' });
    }

    const updatedRows = await db.transaction(async (tx) => {
      const existing = await tx.select().from(bookings).where(inArray(bookings.id, bookingIds));
      const foundIds = new Set(existing.map((r) => r.id));
      const missing = bookingIds.filter((id) => !foundIds.has(id));
      if (missing.length > 0) {
        throw new ApiHttpError(404, `Booking #${missing[0]} tidak ditemukan.`);
      }
      const updated = [];
      for (const row of existing) {
        const patch: Partial<typeof bookings.$inferInsert> = { ...setData };
        if (nextTripType || nextSeatClass) {
          const details = parseServiceDetails(row.serviceDetails);
          if (nextTripType) details.tripType = nextTripType;
          if (nextSeatClass) details.seatClass = nextSeatClass;
          patch.serviceDetails = JSON.stringify(details);
        }
        const [saved] = await tx.update(bookings).set(patch).where(eq(bookings.id, row.id)).returning();
        if (saved) {
          await syncBookingAverageExchangeRates(tx, saved.id);
          updated.push(saved);
        }
      }
      return updated;
    });

    res.json({ ok: true, count: updatedRows.length, bookings: updatedRows });
  } catch (error) {
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error('Batch edit bookings error:', error);
    res.status(500).json({ error: 'Gagal memperbarui booking secara massal.' });
  }
});

// Batch archive / restore bookings
apiRouter.post('/bookings/batch-archive', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const body = req.body || {};
    const bookingIds: number[] = Array.isArray(body.bookingIds)
      ? Array.from(new Set(body.bookingIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
    if (!bookingIds.length) {
      return res.status(400).json({ error: 'Pilih minimal 1 booking untuk diarsipkan/dipulihkan.' });
    }
    if (bookingIds.length > 50) {
      return res.status(400).json({ error: 'Maksimal 50 booking per operasi arsip.' });
    }
    if (typeof body.archived !== 'boolean') {
      return res.status(400).json({ error: 'Parameter archived harus boolean.' });
    }
    const archived = body.archived;

    const updatedRows = await db.transaction(async (tx) => {
      const existing = await tx.select().from(bookings).where(inArray(bookings.id, bookingIds));
      const foundIds = new Set(existing.map((r) => r.id));
      const missing = bookingIds.filter((id) => !foundIds.has(id));
      if (missing.length > 0) {
        throw new ApiHttpError(404, `Booking #${missing[0]} tidak ditemukan.`);
      }

      const results = [];
      for (const row of existing) {
        const details = parseServiceDetails(row.serviceDetails);
        let nextStatus = row.status;
        if (archived) {
          if (row.status !== 'Archived') {
            details.archivedFromStatus = row.status || 'Confirmed';
          }
          nextStatus = 'Archived';
        } else {
          const prev = typeof details.archivedFromStatus === 'string' && ALLOWED_BOOKING_STATUSES.has(details.archivedFromStatus) && details.archivedFromStatus !== 'Archived'
            ? details.archivedFromStatus
            : 'Confirmed';
          delete details.archivedFromStatus;
          nextStatus = prev;
        }
        const [updated] = await tx
          .update(bookings)
          .set({
            status: nextStatus,
            serviceDetails: Object.keys(details).length > 0 ? JSON.stringify(details) : null,
          })
          .where(eq(bookings.id, row.id))
          .returning();
        if (updated) results.push(updated);
      }
      return results;
    });

    res.json({ ok: true, archived, count: updatedRows.length, bookings: updatedRows });
  } catch (error) {
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error('Batch archive bookings error:', error);
    res.status(500).json({ error: 'Gagal memproses arsip booking.' });
  }
});

// Batch delete bookings (blocks deletion with 409 if payments, documents, or HHR bookings depend on them)
apiRouter.post('/bookings/batch-delete', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const body = req.body || {};
    const bookingIds: number[] = Array.isArray(body.bookingIds)
      ? Array.from(new Set(body.bookingIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
    if (!bookingIds.length) {
      return res.status(400).json({ error: 'Pilih minimal 1 booking untuk dihapus.' });
    }
    if (bookingIds.length > 50) {
      return res.status(400).json({ error: 'Maksimal 50 booking per operasi hapus.' });
    }

    const deletedIds = await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(bookings)
        .where(inArray(bookings.id, bookingIds));
      const foundIds = new Set(existing.map((r) => r.id));
      const missing = bookingIds.filter((id) => !foundIds.has(id));
      if (missing.length > 0) {
        throw new ApiHttpError(404, `Booking #${missing[0]} tidak ditemukan.`);
      }

      const [linkedPayments, linkedDocs, linkedHhr] = await Promise.all([
        tx.select({ bookingId: payments.bookingId }).from(payments).where(inArray(payments.bookingId, bookingIds)),
        tx.select({ bookingId: documents.bookingId }).from(documents).where(inArray(documents.bookingId, bookingIds)),
        tx.select({ bookingId: hhrBookings.bookingId }).from(hhrBookings).where(inArray(hhrBookings.bookingId, bookingIds)),
      ]);

      const blockedSet = new Set<number>();
      for (const p of linkedPayments) if (p.bookingId) blockedSet.add(p.bookingId);
      for (const d of linkedDocs) if (d.bookingId) blockedSet.add(d.bookingId);
      for (const h of linkedHhr) if (h.bookingId) blockedSet.add(h.bookingId);

      if (blockedSet.size > 0) {
        const refs = existing
          .filter((b) => blockedSet.has(b.id))
          .map((b) => b.reference)
          .slice(0, 5)
          .join(', ');
        throw new ApiHttpError(
          409,
          `Booking ${refs} memiliki data pembayaran, dokumen, atau tautan HHR terkait sehingga tidak dapat dihapus. Gunakan fitur Arsipkan.`
        );
      }

      // Reverse recognition journals cleanly and detach journal_lines FK while keeping GL balanced & immutable
      const deleteActor = getVerifiedActor(req);
      for (const bk of existing) {
        await reverseBookingRecognitionAccounting(tx, {
          booking: bk,
          correctionDate: today(),
          reason: `Hapus draft booking ${bk.reference}`,
          actorUid: deleteActor.uid,
          actorEmail: deleteActor.email,
        });
      }
      await tx
        .update(journalLines)
        .set({ bookingId: null })
        .where(inArray(journalLines.bookingId, bookingIds));

      await tx.delete(bookings).where(inArray(bookings.id, bookingIds));
      return bookingIds;
    });

    res.json({ ok: true, count: deletedIds.length, deletedIds });
  } catch (error) {
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error('Batch delete bookings error:', error);
    res.status(500).json({ error: 'Gagal menghapus booking terpilih.' });
  }
});

// Payments
const APPROVALS = ['PENDING_APPROVAL', 'APPROVED', 'PENDING_DELIVERY', 'SENT_TO_VENDOR'];
const REMITTANCE_ADMIN_OPTIONS = ['NONE', 'ADMIN_FEE_WITH_PAYOUT', 'ADMIN_FEE_ONLY'] as const;
type RemittanceAdminOption = (typeof REMITTANCE_ADMIN_OPTIONS)[number];
const REMITTANCE_WORKFLOW_MODES = ['STANDARD', 'REQUEST_CASH_DELIVERY'] as const;
type RemittanceWorkflowMode = (typeof REMITTANCE_WORKFLOW_MODES)[number];

function buildVendorBillingSummary(party: {
  name?: string | null;
  billingAddress?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  picName?: string | null;
  picPhone?: string | null;
  phone?: string | null;
} | null | undefined): string {
  if (!party) return '';
  const addr = String(party.billingAddress || party.address || '').trim();
  const loc = [party.city, party.country].filter(Boolean).join(', ');
  const pic = party.picName
    ? `PIC: ${party.picName}${party.picPhone ? ` (${party.picPhone})` : party.phone ? ` (${party.phone})` : ''}`
    : party.phone
      ? `Telp: ${party.phone}`
      : '';
  return [addr, loc, pic].filter(Boolean).join(' · ').slice(0, 1000);
}

function buildRemittanceBankDestinationLabel(remit: {
  name: string;
  code?: string | null;
  bankName?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
} | null | undefined): string {
  if (!remit) return 'Remittance Intermediary';
  const bankDetails = [
    remit.bankName,
    remit.bankAccountNumber,
    remit.bankAccountName ? `a.n. ${remit.bankAccountName}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (bankDetails ? `${remit.name} (${bankDetails})` : `${remit.name}${remit.code ? ` (${remit.code})` : ''}`).slice(0, 180);
}

type DbExecutor = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

async function syncLinkedDocumentsForBooking(
  tx: DbExecutor,
  bookingId: number
): Promise<number> {
  const [bk] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!bk) return 0;

  const linkedDocs = await tx
    .select()
    .from(documents)
    .where(eq(documents.bookingId, bookingId));
  if (linkedDocs.length === 0) return 0;

  const [bkPays, clientRows, vendorRows, company, bookingFeeRows] = await Promise.all([
    tx
      .select()
      .from(payments)
      .where(eq(payments.bookingId, bookingId))
      .orderBy(asc(payments.transactionDate), asc(payments.id)),
    bk.clientId ? tx.select().from(parties).where(eq(parties.id, bk.clientId)) : Promise.resolve([]),
    bk.vendorId ? tx.select().from(parties).where(eq(parties.id, bk.vendorId)) : Promise.resolve([]),
    getSettings().then((s) => s.companyProfile),
    tx.select().from(feeLedger).where(eq(feeLedger.bookingId, bookingId)),
  ]);
  const client = clientRows[0] || null;
  const vendor = vendorRows[0] || null;

  let syncedCount = 0;
  for (const doc of linkedDocs) {
    // Rule 13: Finalized/issued documents are immutable and never silently rewritten
    if (doc.isFinalized) continue;
    const synced = syncSavedDocumentWithBooking({
      documentType: doc.documentType,
      documentNumber: doc.documentNumber,
      existingInvoiceData: doc.invoiceData,
      booking: bk,
      payments: bkPays,
      client,
      vendor,
      company,
      feeLedger: bookingFeeRows,
    });
    if (!synced) continue;
    await tx
      .update(documents)
      .set({
        invoiceData: synced.invoiceDataJson,
        description: synced.description.slice(0, 240),
        partyId: synced.partyId,
      })
      .where(eq(documents.id, doc.id));
    syncedCount++;
  }
  return syncedCount;
}

async function syncBookingAverageExchangeRates(
  tx: DbExecutor,
  bookingId: number | null | undefined
): Promise<{ syncedDocumentsCount: number }> {
  if (!bookingId) return { syncedDocumentsCount: 0 };
  const [bk] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!bk) return { syncedDocumentsCount: 0 };
  // Rule 13: Never modify historical locked contract exchange rates once rateLockedAt is set
  if (!bk.rateLockedAt) {
    const bkPays = await tx
      .select()
      .from(payments)
      .where(eq(payments.bookingId, bookingId))
      .orderBy(asc(payments.transactionDate), asc(payments.id));
    const { updatedDetailsJson } = syncServiceDetailsWithAverageRates(bk.serviceDetails, bk, bkPays);
    await tx.update(bookings).set({ serviceDetails: updatedDetailsJson }).where(eq(bookings.id, bookingId));
  }
  const syncedDocumentsCount = await syncLinkedDocumentsForBooking(tx, bookingId);
  return { syncedDocumentsCount };
}

async function recordAgentAdminFeeChargeForBooking(
  tx: DbExecutor,
  params: {
    booking: typeof bookings.$inferSelect;
    feeAmount: number;
    feeCurrency: string;
    feeRate: number;
    feeBaseIdr: number;
    transactionDate: string;
    parentPayment: typeof payments.$inferSelect;
    sourceAccountName: string;
    adminFeeNote?: string;
    requestedClientOriginRate?: number;
  }
) {
  const { booking, feeAmount, feeCurrency, feeRate, feeBaseIdr, transactionDate, parentPayment, sourceAccountName, adminFeeNote, requestedClientOriginRate } = params;
  if (!booking.clientId) {
    throw new ApiHttpError(
      400,
      `Booking ${booking.reference} belum memiliki Client / Agent untuk dibebankan biaya admin.`
    );
  }
  const [[clientParty], bkPays] = await Promise.all([
    tx.select().from(parties).where(eq(parties.id, booking.clientId)),
    tx.select().from(payments).where(eq(payments.bookingId, booking.id)),
  ]);
  const clientOriginCur = String(booking.clientCurrency || booking.currency || 'SAR').toUpperCase();
  const inPays = bkPays.filter((p) => p.direction === 'in');
  const resolvedOriginRate =
    clientOriginCur === 'IDR'
      ? 1
      : feeCurrency === clientOriginCur
        ? feeRate
        : requestedClientOriginRate && Number.isFinite(requestedClientOriginRate) && requestedClientOriginRate > 0
          ? requestedClientOriginRate
          : resolveBookingOriginRate(booking, 'in', inPays);

  const conv = convertPaymentToOriginCurrency(
    {
      direction: 'in',
      currency: feeCurrency,
      amount: feeAmount,
      actualRate: feeRate,
      baseAmount: feeBaseIdr,
      originCurrency: clientOriginCur,
      originRate: resolvedOriginRate,
    },
    clientOriginCur,
    resolvedOriginRate
  );

  const cadmNumber = `CADM-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const chargeTag = buildAgentAdminChargeNoteTag({
    parentNumber: parentPayment.number,
    parentId: parentPayment.id,
    bookingRef: booking.reference,
  });
  const baseChargeNotes = [
    chargeTag,
    `Biaya admin pembayaran ${parentPayment.number} (${feeCurrency} ${feeAmount.toLocaleString('en-US')}) dibebankan ke pembayaran Agent ${clientParty?.name || ''} (mengurangi nominal bayar ${clientOriginCur} ${conv.convertedAmount.toLocaleString('en-US')}).`,
  ]
    .filter(Boolean)
    .join(' ');
  const combinedChargeNotes = upsertAdminFeeNoteTag(baseChargeNotes, adminFeeNote).slice(0, 4000);

  const [cadmRow] = await tx
    .insert(payments)
    .values({
      number: cadmNumber,
      direction: 'in',
      transactionDate,
      partyId: booking.clientId,
      bookingId: booking.id,
      description: `Potongan Biaya Admin (${parentPayment.number} · ${booking.reference})`.slice(0, 240),
      currency: feeCurrency,
      amount: feeAmount.toFixed(2),
      actualRate: feeRate.toFixed(4),
      baseAmount: feeBaseIdr.toFixed(2),
      originCurrency: clientOriginCur,
      originRate: conv.originRate.toFixed(4),
      originAmount: conv.convertedAmount.toFixed(2),
      method: 'Admin Fee Charge',
      accountId: parentPayment.accountId,
      adminFee: '0.00',
      adminFeeCurrency: 'IDR',
      adminFeeRate: '1.0000',
      adminFeeBaseAmount: '0.00',
      adminFeeAllocationAccountId: null,
      sourceAccountId: parentPayment.accountId,
      sourceAccountName: sourceAccountName.slice(0, 180),
      destinationAccountId: null,
      destinationAccountName: `Potongan Pay In Agent (${clientParty?.name || booking.reference})`.slice(0, 180),
      termin: null,
      approvalStatus: 'APPROVED',
      notes: combinedChargeNotes,
      attachmentName: null,
      attachmentData: null,
    })
    .returning();

  const parentChargeTag = buildParentChargedToAgentTag({
    cadmNumber,
    feeClientAmount: conv.convertedAmount,
    clientCurrency: clientOriginCur,
    feeIdr: feeBaseIdr,
  });
  const nextParentNotes = [String(parentPayment.notes || '').replace(/\s*\[CHARGE_ADMIN_TO_AGENT\|[^\]]*\]/g, '').trim(), parentChargeTag]
    .filter(Boolean)
    .join(' ')
    .slice(0, 4000);

  const [updatedParent] = await tx
    .update(payments)
    .set({
      adminFeeAllocationAccountId: null,
      notes: nextParentNotes,
    })
    .where(eq(payments.id, parentPayment.id))
    .returning();

  await syncBookingAverageExchangeRates(tx, booking.id);
  return { cadmRow, updatedParent: updatedParent || parentPayment };
}

async function reverseLinkedAgentAdminChargesForParent(
  tx: DbExecutor,
  parentPayment: typeof payments.$inferSelect,
  correctionDate: string,
  reason: string
) {
  const candidates = await tx
    .select()
    .from(payments)
    .where(eq(payments.method, 'Admin Fee Charge'));
  const linked = candidates.filter((cand) => {
    if (isPaymentVoidedOrReversal(cand)) return false;
    const meta = extractAgentAdminChargeMeta(cand.notes);
    return meta.parentId === parentPayment.id || (Boolean(meta.parentNumber) && meta.parentNumber === parentPayment.number);
  });

  const reversedRows: Array<{ voided: typeof payments.$inferSelect; reversal: typeof payments.$inferSelect }> = [];
  for (const cadm of linked) {
    const revNum = `REV-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const absAmt = Math.abs(n(cadm.amount));
    const absBase = Math.abs(n(cadm.baseAmount));
    const absOrig = cadm.originAmount !== null ? Math.abs(n(cadm.originAmount)) : null;
    const revNotes = `[REVERSAL_OF:#${cadm.id}|${cadm.number}] Auto-reversal pembebanan biaya admin karena induk ${parentPayment.number} dibatalkan/diubah: ${reason}`.slice(0, 4000);

    const [revRow] = await tx
      .insert(payments)
      .values({
        number: revNum,
        direction: cadm.direction,
        transactionDate: correctionDate,
        partyId: cadm.partyId,
        bookingId: cadm.bookingId,
        description: `[REVERSAL ${cadm.number}] ${reason}`.slice(0, 240),
        currency: cadm.currency,
        amount: (-absAmt).toFixed(2),
        actualRate: cadm.actualRate,
        baseAmount: (-absBase).toFixed(2),
        originCurrency: cadm.originCurrency,
        originRate: cadm.originRate,
        originAmount: absOrig !== null ? (-absOrig).toFixed(2) : null,
        method: cadm.method,
        accountId: cadm.accountId,
        adminFee: '0.00',
        adminFeeCurrency: 'IDR',
        adminFeeRate: '1.0000',
        adminFeeBaseAmount: '0.00',
        adminFeeAllocationAccountId: null,
        sourceAccountId: cadm.sourceAccountId,
        sourceAccountName: cadm.sourceAccountName,
        destinationAccountId: cadm.destinationAccountId,
        destinationAccountName: cadm.destinationAccountName,
        termin: null,
        approvalStatus: 'REVERSAL',
        notes: revNotes,
        attachmentName: null,
        attachmentData: null,
      })
      .returning();

    const voidNotes = [
      cadm.notes || '',
      `[VOIDED_BY:#${revRow.id}|${revNum}|${correctionDate}] Auto-void mengikuti induk ${parentPayment.number}: ${reason}`,
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 4000);

    const [voidRow] = await tx
      .update(payments)
      .set({
        approvalStatus: 'VOIDED',
        notes: voidNotes,
      })
      .where(eq(payments.id, cadm.id))
      .returning();

    if (cadm.bookingId) {
      await syncBookingAverageExchangeRates(tx, cadm.bookingId);
    }
    reversedRows.push({ voided: voidRow, reversal: revRow });
  }
  return reversedRows;
}

apiRouter.post('/payments', async (req, res) => {
  try {
    await ensureSeed();
    const body = req.body || {};
    const direction = body.direction;
    const amount = Number(body.amount);
    const rate = Number(body.actualRate);
    const partyId = parsePositiveInt(body.partyId);
    const bookingId = parsePositiveInt(body.bookingId);
    const accountId = parsePositiveInt(body.accountId);
    const date = String(body.transactionDate || '');
    const currency = String(body.currency || '').toUpperCase();
    const method = String(body.method || 'Bank Transfer').slice(0, 40);

    const rawAdminOption = String(body.remittanceAdminOption || (body.isAdminFee ? 'ADMIN_FEE_ONLY' : 'NONE'))
      .trim()
      .toUpperCase();
    const remittanceAdminOption: RemittanceAdminOption = REMITTANCE_ADMIN_OPTIONS.includes(
      rawAdminOption as RemittanceAdminOption
    )
      ? (rawAdminOption as RemittanceAdminOption)
      : 'NONE';

    const rawAdminFeeMode = String(body.adminFeeMode || '').trim().toUpperCase();
    const isBookingAdminMode = rawAdminFeeMode === 'BOOKING_ADMIN_FEE';
    const recordPairedAdminOnIn = direction === 'in' && body.recordBookingAdminFee === true;

    if (!isBookingAdminMode && remittanceAdminOption !== 'NONE' && (direction !== 'out' || method !== 'Remittance')) {
      return res.status(400).json({
        error: 'Opsi Biaya Admin Remittance hanya berlaku untuk transaksi Pay Out dengan metode Remittance.',
      });
    }

    const isAdminFeeOnly = isBookingAdminMode || remittanceAdminOption === 'ADMIN_FEE_ONLY';
    if (isBookingAdminMode && !['in', 'out'].includes(direction)) {
      return res.status(400).json({ error: 'Arah transaksi biaya admin tidak valid.' });
    }

    if (
      !['in', 'out'].includes(direction) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !Number.isFinite(rate) ||
      rate <= 0 ||
      !['IDR', 'SAR', 'USD'].includes(currency) ||
      !String(body.description || '').trim() ||
      !accountId ||
      (!isAdminFeeOnly && (!partyId || !bookingId))
    ) {
      return res.status(400).json({ error: 'Please complete all required payment fields with valid values.' });
    }
    if (currency === 'IDR' && rate !== 1) {
      return res.status(400).json({ error: 'IDR payments must use an actual rate of 1.' });
    }

    const rawWorkflowMode = String(body.remittanceWorkflowMode || '').trim().toUpperCase();
    const remittanceWorkflowMode: RemittanceWorkflowMode =
      rawWorkflowMode === 'ADMIN_FEE_ONLY' || rawWorkflowMode === 'ADMIN_FEE_WITH_PAYOUT'
        ? (rawWorkflowMode as RemittanceWorkflowMode)
        : 'STANDARD';
    const callerActor = getVerifiedActor(req);
    const isStaffCaller = callerActor.role === 'staff';
    if (isStaffCaller && direction === 'out') {
      return res.status(403).json({
        error: 'Forbidden: Pay Out / Remittance hanya dapat diposting oleh finance atau admin.',
      });
    }
    const isDirectRemittancePayout = direction === 'out' && method === 'Remittance' && !isAdminFeeOnly;
    const approvalStatus = isStaffCaller
      ? 'PENDING_APPROVAL'
      : isDirectRemittancePayout
        ? (body.approvalStatus === 'APPROVED' ||
           body.approvalStatus === 'SENT_TO_VENDOR' ||
           body.approvalStatus === 'PENDING_DELIVERY'
            ? body.approvalStatus
            : 'SENT_TO_VENDOR')
        : APPROVALS.includes(body.approvalStatus) && body.approvalStatus !== 'PENDING_DELIVERY'
          ? body.approvalStatus
          : 'APPROVED';
    const attachmentData = body.attachmentData ? String(body.attachmentData) : null;
    if (
      attachmentData &&
      (attachmentData.length > 3_000_000 ||
        !/^data:(application\/pdf|image\/(png|jpeg|webp));base64,[A-Za-z0-9+/]*={0,2}$/.test(attachmentData))
    ) {
      return res.status(400).json({ error: 'Attachment must be a PDF or image under 2 MB.' });
    }

    let remittanceId: number | null = null;
    if (direction === 'out' && method === 'Remittance') {
      remittanceId = parsePositiveInt(body.remittanceId);
      if (!remittanceId) {
        return res.status(400).json({ error: 'Choose a remittance intermediary for this payout.' });
      }
    }

    let adminFeeAmount = 0;
    let adminFeeCurrency = 'IDR';
    let adminFeeRate = 1;
    let adminFeeAccountId: number = accountId;
    if (remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT') {
      adminFeeAmount = Number(body.adminFeeAmount);
      adminFeeCurrency = String(body.adminFeeCurrency || 'IDR').toUpperCase();
      adminFeeRate = adminFeeCurrency === 'IDR' ? 1 : Number(body.adminFeeRate);
      adminFeeAccountId = parsePositiveInt(body.adminFeeAccountId) || accountId;
      if (
        !Number.isFinite(adminFeeAmount) ||
        adminFeeAmount <= 0 ||
        !['IDR', 'SAR', 'USD'].includes(adminFeeCurrency) ||
        !Number.isFinite(adminFeeRate) ||
        adminFeeRate <= 0
      ) {
        return res.status(400).json({
          error: 'Nominal dan kurs biaya admin Remittance wajib diisi dengan nilai positif yang valid.',
        });
      }
    }

    // Per-transaction Admin Fee (Pay Out checklist deducts cash; Pay In stays 100% full, with optional paired POUT-ADM when recordBookingAdminFee=true)
    const txAdminFeeRaw =
      (direction === 'in' && !recordPairedAdminOnIn) ||
      body.adminFee === undefined ||
      body.adminFee === null ||
      body.adminFee === ''
        ? 0
        : Number(body.adminFee);
    if (!Number.isFinite(txAdminFeeRaw) || txAdminFeeRaw < 0) {
      return res.status(400).json({ error: 'Biaya admin transaksi harus bernilai >= 0.' });
    }
    const pairedInAdminFee = recordPairedAdminOnIn ? Math.round(txAdminFeeRaw * 100) / 100 : 0;
    const txAdminFee = direction === 'in' ? 0 : Math.round(txAdminFeeRaw * 100) / 100;
    const activeAdminFeeCheck = recordPairedAdminOnIn ? pairedInAdminFee : txAdminFee;
    const txAdminFeeCurrency = String(body.adminFeeCurrency || (activeAdminFeeCheck > 0 ? currency : 'IDR')).toUpperCase();
    if (!['IDR', 'SAR', 'USD'].includes(txAdminFeeCurrency)) {
      return res.status(400).json({ error: 'Mata uang biaya admin harus IDR, SAR, atau USD.' });
    }
    const txAdminFeeRateRaw = txAdminFeeCurrency === 'IDR'
      ? 1
      : body.adminFeeRate !== undefined && body.adminFeeRate !== null && body.adminFeeRate !== ''
        ? Number(body.adminFeeRate)
        : (txAdminFeeCurrency === currency ? rate : getDefaultManualRate(txAdminFeeCurrency));
    if (activeAdminFeeCheck > 0 && (!Number.isFinite(txAdminFeeRateRaw) || txAdminFeeRateRaw <= 0)) {
      return res.status(400).json({ error: 'Kurs biaya admin harus lebih besar dari 0.' });
    }
    const txAdminFeeRate = txAdminFeeCurrency === 'IDR' ? 1 : txAdminFeeRateRaw;
    const txAdminFeeBaseAmount = direction === 'out' && txAdminFee > 0 ? Math.round(txAdminFee * txAdminFeeRate * 100) / 100 : 0;
    const pairedInAdminFeeBaseAmount =
      recordPairedAdminOnIn && pairedInAdminFee > 0 ? Math.round(pairedInAdminFee * txAdminFeeRate * 100) / 100 : 0;

    const reqAdminFeeAllocAccountId =
      direction === 'in' && !recordPairedAdminOnIn ? null : parsePositiveInt(body.adminFeeAllocationAccountId);
    const reqPairedAdminCashAccountId = recordPairedAdminOnIn ? parsePositiveInt(body.adminFeeAccountId) : null;
    const rawAdminFeeNote = body.adminFeeNote ? String(body.adminFeeNote).trim().slice(0, 240) : '';
    const reqSourceAccountId = parsePositiveInt(body.sourceAccountId);
    const reqDestinationAccountId = parsePositiveInt(body.destinationAccountId);
    const reqSourceAccountName = body.sourceAccountName ? String(body.sourceAccountName).trim().slice(0, 180) : '';
    const reqDestinationAccountName = body.destinationAccountName ? String(body.destinationAccountName).trim().slice(0, 180) : '';

    // Rule 6 & 7: Strictly forbid automatic Client charging from Vendor payout / remittance fee deductions
    const requestedFeeBearer = String(body.feeBearer || '').trim().toUpperCase();
    if (body.chargeAdminFeeToAgent === true || requestedFeeBearer === 'CLIENT') {
      return res.status(400).json({
        error: 'Biaya admin transfer / remittance tidak boleh otomatis dibebankan ke Client. Gunakan Otorisasi Biaya Admin Client secara eksplisit.',
        code: 'AUTO_CLIENT_FEE_FORBIDDEN',
      });
    }

    const incomingBankFeeAmountRaw =
      direction === 'in' && !recordPairedAdminOnIn && body.incomingFeeAmount !== undefined && body.incomingFeeAmount !== ''
        ? Number(body.incomingFeeAmount)
        : 0;
    if (!Number.isFinite(incomingBankFeeAmountRaw) || incomingBankFeeAmountRaw < 0) {
      return res.status(400).json({ error: 'Biaya admin bank masuk harus bernilai >= 0.' });
    }
    const incomingBankFeeAmount = Math.round(incomingBankFeeAmountRaw * 100) / 100;
    const incomingBankFeeCurrency = String(body.incomingFeeCurrency || body.adminFeeCurrency || currency).toUpperCase();
    if (incomingBankFeeAmount > 0 && !['IDR', 'SAR', 'USD'].includes(incomingBankFeeCurrency)) {
      return res.status(400).json({ error: 'Mata uang biaya admin bank masuk harus IDR, SAR, atau USD.' });
    }
    const incomingBankFeeRate =
      incomingBankFeeCurrency === 'IDR'
        ? 1
        : Number(body.incomingFeeRate ?? body.adminFeeRate ?? (incomingBankFeeCurrency === currency ? rate : getDefaultManualRate(incomingBankFeeCurrency)));
    if (incomingBankFeeAmount > 0 && (!Number.isFinite(incomingBankFeeRate) || incomingBankFeeRate <= 0)) {
      return res.status(400).json({ error: 'Kurs biaya admin bank masuk harus > 0.' });
    }

    const effectiveOutBearer: 'NONE' | 'COMPANY' | 'VENDOR' =
      requestedFeeBearer === 'VENDOR'
        ? 'VENDOR'
        : requestedFeeBearer === 'COMPANY'
          ? 'COMPANY'
          : (txAdminFee > 0 || remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT' || isAdminFeeOnly)
            ? 'COMPANY'
            : 'NONE';

    if (direction === 'in' && requestedFeeBearer === 'VENDOR') {
      return res.status(400).json({ error: 'Pay In tidak dapat menggunakan penanggung biaya VENDOR.' });
    }

    const vendorSettlementModel =
      effectiveOutBearer === 'VENDOR'
        ? (String(body.vendorSettlementModel || '').trim().toUpperCase() === 'GROSS_WIRE' ? 'GROSS_WIRE' : 'WITHHELD_NET_WIRE')
        : null;

    const reqEvidenceRef = String(body.evidenceRef || body.attachmentName || '').trim().slice(0, 180);
    const reqIdempotencyKey = String(body.idempotencyKey || '').trim().slice(0, 120);
    const reqActor = getVerifiedActor(req);
    const reqActorUid = reqActor.uid;
    const reqActorEmail = reqActor.email;

    const hasAnyFee =
      (direction === 'out' && (txAdminFee > 0 || remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT' || isAdminFeeOnly)) ||
      (direction === 'in' && (incomingBankFeeAmount > 0 || (recordPairedAdminOnIn && pairedInAdminFee > 0)));
    if (body.requireFeeEvidence === true && hasAnyFee && !reqEvidenceRef) {
      return res.status(400).json({
        error: 'Bukti / Referensi transfer biaya admin (evidenceRef atau lampiran) wajib diisi.',
        code: 'FEE_EVIDENCE_REQUIRED',
      });
    }

    const chargeAdminFeeToAgent = false;

    const { payment, transfer, adminFeePayment, adminFeeTransfer, agentChargePayment, journalEntry, feeEntry } = await db.transaction(async (tx) => {
      if (isAdminFeeOnly) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7304, ${remittanceId || bookingId || 1})`);

        const [account] = await tx.select().from(accounts).where(eq(accounts.id, accountId));
        if (!account || account.type !== 'ASSET') {
          throw new ApiHttpError(400, 'Choose a cash or bank account.');
        }

        if (remittanceId) {
          const [remit] = await tx.select().from(remittances).where(eq(remittances.id, remittanceId));
          if (!remit || remit.status !== 'Active') {
            throw new ApiHttpError(400, 'Choose an active remittance company.');
          }
        }

        let optionalBookingRef = '';
        let refBkRow: typeof bookings.$inferSelect | undefined;
        let resolvedPartyId = partyId;
        if (bookingId) {
          const [refBk] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
          if (!refBk) {
            throw new ApiHttpError(400, 'Reference booking tidak ditemukan.');
          }
          refBkRow = refBk;
          optionalBookingRef = refBk.reference;
          if (!resolvedPartyId) {
            resolvedPartyId = refBk.vendorId || refBk.clientId || null;
          }
        }

        if (chargeAdminFeeToAgent && !refBkRow?.clientId) {
          throw new ApiHttpError(400, 'Booking terkait belum memiliki Client / Agent untuk dibebankan biaya admin.');
        }

        if (resolvedPartyId) {
          const [matchedParty] = await tx.select().from(parties).where(eq(parties.id, resolvedPartyId));
          if (!matchedParty || (!isBookingAdminMode && matchedParty.kind !== 'vendor')) {
            throw new ApiHttpError(400, isBookingAdminMode ? 'Choose a valid party.' : 'Choose a valid vendor.');
          }
        } else {
          const [fallbackVendor] = await tx.select().from(parties).where(eq(parties.kind, 'vendor')).limit(1);
          const [fallbackAny] = fallbackVendor ? [fallbackVendor] : await tx.select().from(parties).limit(1);
          if (!fallbackAny) {
            throw new ApiHttpError(400, 'Choose a valid party.');
          }
          resolvedPartyId = fallbackAny.id;
        }

        const allCoaAccounts = await tx.select().from(accounts);
        const isRemitAdminContext = Boolean(remittanceId) || !isBookingAdminMode || String(method || '').toLowerCase() === 'remittance';
        const defaultAdminCoa = resolveDefaultAdminAllocationAccount(allCoaAccounts, { isRemittance: isRemitAdminContext });
        const hasExplicitAlloc =
          body.adminFeeAllocationAccountId !== undefined &&
          body.adminFeeAllocationAccountId !== null &&
          body.adminFeeAllocationAccountId !== '';
        const resolvedAdminAllocId = chargeAdminFeeToAgent ? null : (reqAdminFeeAllocAccountId || defaultAdminCoa?.id || null);
        if (!chargeAdminFeeToAgent && hasExplicitAlloc && (!reqAdminFeeAllocAccountId || !allCoaAccounts.some((a) => a.id === reqAdminFeeAllocAccountId))) {
          throw new ApiHttpError(400, 'Akun alokasi biaya admin tidak ditemukan.');
        }

        const matchedRemit = remittanceId
          ? (await tx.select().from(remittances).where(eq(remittances.id, remittanceId)))[0]
          : undefined;

        const baseIdr = Math.round(amount * rate * 100) / 100;
        if (matchedRemit) {
          const minAdminIdr = computeRemittanceMinAdminFeeBaseIdr(matchedRemit);
          if (minAdminIdr > 0 && baseIdr + 0.01 < minAdminIdr) {
            throw new ApiHttpError(
              400,
              `Biaya admin minimal untuk ${matchedRemit.name} adalah IDR ${minAdminIdr.toLocaleString('id-ID')}.`
            );
          }
        }

        const resolvedSourceAccId = reqSourceAccountId || account.id;
        const resolvedSourceAcc = allCoaAccounts.find((a) => a.id === resolvedSourceAccId);
        const resolvedSourceName =
          reqSourceAccountName ||
          (resolvedSourceAcc ? `${resolvedSourceAcc.name} (${resolvedSourceAcc.code})` : `${account.name} (${account.code})`);

        const resolvedDestAcc = reqDestinationAccountId
          ? allCoaAccounts.find((a) => a.id === reqDestinationAccountId)
          : undefined;
        const resolvedAllocAcc = resolvedAdminAllocId
          ? allCoaAccounts.find((a) => a.id === resolvedAdminAllocId)
          : undefined;
        const resolvedDestName =
          reqDestinationAccountName ||
          (resolvedDestAcc
            ? `${resolvedDestAcc.name} (${resolvedDestAcc.code})`
            : matchedRemit
              ? buildRemittanceBankDestinationLabel(matchedRemit)
              : isBookingAdminMode
                ? (resolvedAllocAcc?.code === '5920' ? `Adm Remittance (${method})` : `Bank / Biaya Admin (${method})`)
                : 'Remittance Intermediary');
        const adminNumber = `POUT-ADM-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 5).toUpperCase()}`;
        const adminTagPrefix = isBookingAdminMode ? 'BOOKING_ADMIN_FEE' : 'REMITTANCE_ADMIN_FEE';
        const adminTag = `[${adminTagPrefix}${optionalBookingRef ? `|REF:${optionalBookingRef}` : ''}]`;
        const userNote = body.notes ? String(body.notes).trim() : '';
        const baseNotesText = [
          adminTag,
          chargeAdminFeeToAgent
            ? `Biaya admin dibebankan ke pembayaran Agent pada booking ${optionalBookingRef} (otomatis kurangi nominal bayar Agen).`
            : isBookingAdminMode
              ? `Biaya admin booking/pembayaran${optionalBookingRef ? ` (${optionalBookingRef})` : ''} (non-tagihan invoice).`
              : 'Biaya admin remittance mandiri (non-tagihan invoice/booking).',
          userNote,
        ]
          .filter(Boolean)
          .join(' ');
        const combinedNotes = upsertAdminFeeNoteTag(baseNotesText, rawAdminFeeNote).slice(0, 4000);

        const [savedAdmin] = await tx
          .insert(payments)
          .values({
            number: adminNumber,
            direction: 'out',
            transactionDate: date,
            partyId: resolvedPartyId,
            bookingId: null,
            description: String(body.description).trim().slice(0, 240),
            currency,
            amount: amount.toFixed(2),
            actualRate: rate.toFixed(4),
            baseAmount: baseIdr.toFixed(2),
            originCurrency: null,
            originRate: null,
            originAmount: null,
            method: isBookingAdminMode ? method : 'Remittance',
            accountId,
            adminFee: '0.00',
            adminFeeCurrency: 'IDR',
            adminFeeRate: '1.0000',
            adminFeeBaseAmount: '0.00',
            adminFeeAllocationAccountId: resolvedAdminAllocId,
            sourceAccountId: resolvedSourceAccId,
            sourceAccountName: resolvedSourceName.slice(0, 180),
            destinationAccountId: reqDestinationAccountId || null,
            destinationAccountName: resolvedDestName.slice(0, 180),
            termin: null,
            approvalStatus: 'APPROVED',
            notes: combinedNotes,
            attachmentName: attachmentData ? String(body.attachmentName || 'attachment').slice(0, 255) : null,
            attachmentData,
          })
          .returning();

        let savedAdminLeg = null;
        if (remittanceId) {
          [savedAdminLeg] = await tx
            .insert(remittanceTransfers)
            .values([
              {
                paymentId: savedAdmin.id,
                remittanceId,
                status: 'SUCCESS',
                workflowStage: 'DELIVERED_TO_VENDOR',
                sentDate: date,
                confirmedDate: date,
                notes: `Biaya Admin ${isBookingAdminMode ? 'Booking' : 'Remittance'} (Non-Booking${optionalBookingRef ? ` · Ref ${optionalBookingRef}` : ''}) · ${adminNumber}`,
              },
            ])
            .returning();
        }

        const accountingRes = await postStandaloneCompanyFeeAccounting(tx, {
          payment: savedAdmin,
          booking: refBkRow || null,
          bankAccount: account,
          remittanceId,
          allocationAccountId: resolvedAdminAllocId,
          allocationAccountCode: allCoaAccounts.find((a) => a.id === resolvedAdminAllocId)?.code || null,
          evidenceRef: reqEvidenceRef || rawAdminFeeNote || savedAdmin.number,
          evidenceFileName: savedAdmin.attachmentName,
          evidenceFileData: savedAdmin.attachmentData,
          idempotencyKey: reqIdempotencyKey || `FEE-STANDALONE-${savedAdmin.id}`,
          notes: rawAdminFeeNote || savedAdmin.description,
          actorUid: reqActorUid,
          actorEmail: reqActorEmail,
        });

        return {
          payment: accountingRes.updatedPayment,
          transfer: savedAdminLeg,
          adminFeePayment: accountingRes.updatedPayment,
          adminFeeTransfer: savedAdminLeg,
          agentChargePayment: null,
          journalEntry: accountingRes.journalEntry,
          feeEntry: accountingRes.feeEntry,
        };
      }

      if (!partyId || !bookingId) {
        throw new ApiHttpError(400, 'Please complete all required payment fields with valid values.');
      }

      await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${bookingId})`);

      const [[party], [account], [booking]] = await Promise.all([
        tx.select().from(parties).where(eq(parties.id, partyId)),
        tx.select().from(accounts).where(eq(accounts.id, accountId)),
        tx.select().from(bookings).where(eq(bookings.id, bookingId)),
      ]);

      const isClientRefund = direction === 'out' && party?.kind === 'client';
      if (
        !party ||
        (direction === 'in'
          ? party.kind !== 'client'
          : party.kind !== 'vendor' && party.kind !== 'client')
      ) {
        throw new ApiHttpError(400, 'Choose a valid client or vendor.');
      }
      if (isClientRefund && reqActor.role !== 'admin' && reqActor.role !== 'finance') {
        throw new ApiHttpError(403, 'Forbidden: Hanya role Admin atau Finance yang dapat memproses refund client.');
      }
      if (!account || account.type !== 'ASSET') {
        throw new ApiHttpError(400, 'Choose a cash or bank account.');
      }
      if (!booking || (direction === 'in' || isClientRefund ? booking.clientId : booking.vendorId) !== partyId) {
        throw new ApiHttpError(400, 'Booking does not belong to the selected party.');
      }
      if (isBookingCancelled(booking)) {
        throw new ApiHttpError(400, 'Booking berstatus Cancelled tidak dapat menerima input pembayaran baru.');
      }
      if (isClientRefund && (remittanceId || remittanceAdminOption !== 'NONE' || txAdminFee > 0)) {
        throw new ApiHttpError(400, 'Refund client tidak boleh menggunakan remittance atau biaya admin inline.');
      }

      // Duplicate payment allocation protection (same booking, party, direction, currency, amount, date)
      if (!isClientRefund && body.allowDuplicate !== true) {
        const bookingPayments = await tx.select().from(payments).where(eq(payments.bookingId, bookingId));
        const dupCheck = detectDuplicatePaymentAllocation(
          {
            bookingId,
            direction: direction === 'out' ? 'out' : 'in',
            partyId,
            currency,
            amount,
            transactionDate: date,
          },
          bookingPayments
        );
        if (dupCheck.isDuplicate) {
          throw new ApiHttpError(
            409,
            `${dupCheck.reason} Set allowDuplicate=true only if this is an intentional second identical payment.`,
            'DUPLICATE_PAYMENT_ALLOCATION'
          );
        }
      }

      if (remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT' && adminFeeAccountId !== accountId) {
        const [feeAccount] = await tx.select().from(accounts).where(eq(accounts.id, adminFeeAccountId));
        if (!feeAccount || feeAccount.type !== 'ASSET') {
          throw new ApiHttpError(400, 'Choose a valid cash or bank account for remittance admin fee.');
        }
      }

      const expectedCurrency = (
        direction === 'in' || isClientRefund
          ? booking.clientCurrency || booking.currency
          : booking.vendorCurrency || booking.currency
      ).toUpperCase();

      const requestedOriginRate = Number(body.originRate ?? body.originExchangeRate);
      if (
        body.originRate !== undefined &&
        body.originRate !== null &&
        body.originRate !== '' &&
        (!Number.isFinite(requestedOriginRate) || requestedOriginRate <= 0)
      ) {
        throw new ApiHttpError(400, 'Origin currency exchange rate must be a positive number.');
      }
      if (
        expectedCurrency === 'IDR' &&
        body.originRate !== undefined &&
        body.originRate !== null &&
        body.originRate !== '' &&
        requestedOriginRate !== 1
      ) {
        throw new ApiHttpError(400, 'IDR booking origin rate must be 1.');
      }

      let selectedRemitRow: typeof remittances.$inferSelect | undefined;
      if (remittanceId) {
        const [remit] = await tx.select().from(remittances).where(eq(remittances.id, remittanceId));
        if (!remit || remit.status !== 'Active') {
          throw new ApiHttpError(400, 'Choose an active remittance company.');
        }
        selectedRemitRow = remit;
      }

      const allBookingPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.bookingId, bookingId));

      if (direction === 'out' && !isClientRefund) {
        const guard = evaluateVendorPayoutGuard({
          bookingPayments: allBookingPayments,
          sellCurrency: booking.clientCurrency || booking.currency,
          costCurrency: booking.vendorCurrency || booking.currency,
          payoutAmount: amount,
          payoutRate: rate,
          payoutCurrency: currency,
        });
        if (!guard.allowed && guard.reason) {
          throw new ApiHttpError(400, guard.reason);
        }
      }

      const totalBill = n(direction === 'in' || isClientRefund ? booking.sell : booking.hpp);
      const existing = allBookingPayments.filter((p) => {
        if (isRemittanceAdminFeePayment(p)) return false;
        if (direction === 'in' || isClientRefund) {
          return p.direction === 'in' || isClientRefundPayment(p);
        }
        return p.direction === 'out' && !isClientRefundPayment(p);
      });
      const existingProgress = computeBookingSideProgress(
        booking,
        existing,
        isClientRefund ? 'in' : direction
      );
      const paid = existingProgress.paidOriginal;

      const baseIdr = Math.round(amount * rate * 100) / 100;
      const fallbackOriginRate = resolveBookingOriginRate(booking, isClientRefund ? 'in' : direction, existing);
      const inFlightPendingOriginal =
        direction === 'out' && !isClientRefund
          ? Math.round(
              existing
                .filter((p) => !isPaymentVoidedOrReversal(p) && isPaymentPendingVendorDelivery(p))
                .reduce(
                  (sum, p) =>
                    sum + convertPaymentToOriginCurrency(p, expectedCurrency, fallbackOriginRate, totalBill).convertedAmount,
                  0
                ) * 100
            ) / 100
          : 0;
      const committedPaid = Math.round((paid + inFlightPendingOriginal) * 100) / 100;

      const effectiveOriginRate =
        expectedCurrency === 'IDR'
          ? 1
          : currency === expectedCurrency
            ? rate
            : Number.isFinite(requestedOriginRate) && requestedOriginRate > 0
              ? requestedOriginRate
              : fallbackOriginRate;

      const conversion = convertPaymentToOriginCurrency(
        {
          direction,
          currency,
          amount,
          actualRate: rate,
          baseAmount: baseIdr,
          originCurrency: expectedCurrency,
          originRate: effectiveOriginRate,
        },
        expectedCurrency,
        effectiveOriginRate,
        totalBill
      );

      const tolerance = currency === expectedCurrency ? 0.001 : 0.05;
      let storedOriginAmount: number;
      let referencedOriginalPayment: typeof payments.$inferSelect | null = null;
      if (isClientRefund) {
        const reqOriginalPaymentId =
          body.originalPaymentId !== undefined && body.originalPaymentId !== null && body.originalPaymentId !== ''
            ? parsePositiveInt(body.originalPaymentId)
            : null;
        if (
          body.originalPaymentId !== undefined &&
          body.originalPaymentId !== null &&
          body.originalPaymentId !== '' &&
          !reqOriginalPaymentId
        ) {
          throw new ApiHttpError(400, 'ID transaksi pembayaran asal tidak valid.');
        }
        if (reqOriginalPaymentId) {
          const origRow = allBookingPayments.find((p) => p.id === reqOriginalPaymentId);
          if (!origRow || origRow.partyId !== partyId || origRow.bookingId !== bookingId) {
            throw new ApiHttpError(400, 'Transaksi asal refund tidak ditemukan pada booking dan customer ini.');
          }
          if (
            origRow.direction !== 'in' ||
            isClientRefundPayment(origRow) ||
            isPaymentVoidedOrReversal(origRow) ||
            isRemittanceAdminFeePayment(origRow) ||
            isAgentAdminFeeChargePayment(origRow) ||
            (origRow.approvalStatus || 'APPROVED') === 'PENDING_APPROVAL'
          ) {
            throw new ApiHttpError(400, 'Refund hanya dapat mereferensikan transaksi Pay In aktif yang sudah disetujui.');
          }
          const refundOptions = computeRefundableByOriginalPayment(booking, allBookingPayments);
          const matchedOpt = refundOptions.find((opt) => opt.payment.id === origRow.id);
          if (matchedOpt && conversion.convertedAmount > matchedOpt.remainingRefundable + tolerance) {
            throw new ApiHttpError(
              400,
              `Nominal refund (${currency} ${amount.toLocaleString('en-US')} ≈ ${expectedCurrency} ${conversion.convertedAmount.toLocaleString('en-US')}) melebihi sisa refundable dari transaksi ${origRow.number} (${expectedCurrency} ${matchedOpt.remainingRefundable.toLocaleString('en-US')}).`
            );
          }
          referencedOriginalPayment = origRow;
        }
        const approvedClientPays = existing.filter(
          (p) => !isPaymentVoidedOrReversal(p) && (p.approvalStatus || 'APPROVED') !== 'PENDING_APPROVAL'
        );
        const refundableOriginal = Math.max(
          0,
          computeBookingSideProgress(booking, approvedClientPays, 'in').paidOriginal
        );
        if (conversion.convertedAmount > refundableOriginal + tolerance) {
          throw new ApiHttpError(
            400,
            `Nominal refund (${currency} ${amount.toLocaleString('en-US')} ≈ ${expectedCurrency} ${conversion.convertedAmount.toLocaleString('en-US')}) melebihi saldo pembayaran client yang dapat dikembalikan (${expectedCurrency} ${refundableOriginal.toLocaleString('en-US')}).`
          );
        }
        const cashGuard = evaluateVendorPayoutGuard({
          bookingPayments: allBookingPayments,
          sellCurrency: booking.clientCurrency || booking.currency,
          costCurrency: booking.vendorCurrency || booking.currency,
          payoutAmount: amount,
          payoutRate: rate,
          payoutCurrency: currency,
        });
        if (!cashGuard.allowed) {
          throw new ApiHttpError(
            400,
            `Refund client melebihi saldo kas tersedia setelah memperhitungkan Pay Out vendor aktif (${cashGuard.unitLabel} ${cashGuard.availableBalance.toLocaleString('en-US')}).`
          );
        }
        storedOriginAmount =
          currency === expectedCurrency
            ? conversion.convertedAmount
            : Math.min(conversion.convertedAmount, refundableOriginal);
      } else {
        if (committedPaid + conversion.convertedAmount > totalBill + tolerance) {
          const remainingOrigin = Math.max(0, Math.round((totalBill - committedPaid) * 100) / 100);
          throw new ApiHttpError(
            400,
            `Amount (${currency} ${amount.toLocaleString('en-US')} ≈ ${expectedCurrency} ${conversion.convertedAmount.toLocaleString('en-US')}) exceeds remaining booking balance (${expectedCurrency} ${remainingOrigin.toLocaleString('en-US')}${inFlightPendingOriginal > 0 ? `, termasuk ${expectedCurrency} ${inFlightPendingOriginal.toLocaleString('en-US')} sedang diantar Remittance` : ''}).`
          );
        }
        storedOriginAmount =
          currency === expectedCurrency
            ? conversion.convertedAmount
            : Math.min(conversion.convertedAmount, Math.max(0, Math.round((totalBill - committedPaid) * 100) / 100));
      }

      const activeExisting = existing.filter((p) => !isPaymentVoidedOrReversal(p) && !isClientRefundPayment(p));
      const maxTermin = activeExisting.reduce((m, p) => Math.max(m, p.termin || 0), 0);
      const termin = isClientRefund
        ? null
        : Number.isFinite(Number(body.termin)) && Number(body.termin) > 0
          ? Math.floor(Number(body.termin))
          : maxTermin + 1;
      if (!isClientRefund && activeExisting.some((p) => p.termin === termin)) {
        throw new ApiHttpError(400, `Termin ${termin} already exists for this booking side.`);
      }

      const allCoaAccounts = await tx.select().from(accounts);
      const isRemitOut = direction === 'out' && (Boolean(remittanceId) || String(method || '').toLowerCase() === 'remittance');
      const defaultAdminCoa = resolveDefaultAdminAllocationAccount(allCoaAccounts, { isRemittance: isRemitOut });
      const defaultRemitAdminCoa = resolveDefaultAdminAllocationAccount(allCoaAccounts, { isRemittance: true });
      const hasExplicitOutAlloc =
        (direction !== 'in' || recordPairedAdminOnIn) &&
        body.adminFeeAllocationAccountId !== undefined &&
        body.adminFeeAllocationAccountId !== null &&
        body.adminFeeAllocationAccountId !== '';
      if ((hasExplicitOutAlloc && !reqAdminFeeAllocAccountId) || (reqAdminFeeAllocAccountId && !allCoaAccounts.some((a) => a.id === reqAdminFeeAllocAccountId))) {
        throw new ApiHttpError(400, 'Akun alokasi biaya admin tidak ditemukan.');
      }
      if (reqSourceAccountId && !allCoaAccounts.some((a) => a.id === reqSourceAccountId)) {
        throw new ApiHttpError(400, 'Akun sumber dana tidak ditemukan.');
      }
      if (reqDestinationAccountId && !allCoaAccounts.some((a) => a.id === reqDestinationAccountId)) {
        throw new ApiHttpError(400, 'Akun tujuan tidak ditemukan.');
      }

      const resolvedAdminAllocId =
        txAdminFee > 0
          ? reqAdminFeeAllocAccountId || defaultAdminCoa?.id || null
          : reqAdminFeeAllocAccountId || null;

      const srcAccRow = reqSourceAccountId ? allCoaAccounts.find((a) => a.id === reqSourceAccountId) : undefined;
      const dstAccRow = reqDestinationAccountId ? allCoaAccounts.find((a) => a.id === reqDestinationAccountId) : undefined;
      const partyBankLabel = party.bankName
        ? `${party.bankName}${party.bankAccountNumber ? ` · ${party.bankAccountNumber}` : ''}`
        : party.name;
      const mainAccountLabel = `${account.name} (${account.code})`;

      const resolvedSourceAccountId =
        reqSourceAccountId || (direction === 'out' ? account.id : null);
      const resolvedSourceAccountName = (
        reqSourceAccountName ||
        (srcAccRow ? `${srcAccRow.name} (${srcAccRow.code})` : direction === 'out' ? mainAccountLabel : partyBankLabel)
      ).slice(0, 180);

      const resolvedDestinationAccountId =
        reqDestinationAccountId || (direction === 'in' ? account.id : null);
      const resolvedDestinationAccountName = (
        reqDestinationAccountName ||
        (dstAccRow
          ? `${dstAccRow.name} (${dstAccRow.code})`
          : direction === 'in'
            ? mainAccountLabel
            : selectedRemitRow
              ? buildRemittanceBankDestinationLabel(selectedRemitRow)
              : partyBankLabel)
      ).slice(0, 180);

      const effectiveTxAdminFee = remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT' ? 0 : txAdminFee;
      const effectiveTxAdminFeeBase = remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT' ? 0 : txAdminFeeBaseAmount;

      // Remittance Cash Riyal Exchange & Saudi Delivery metadata + Minimum Threshold Enforcement
      let requestedSarAmount = 0;
      let resolvedVendorBillingAddress = '';
      let resolvedInvoiceReference = `INV-${booking.reference}`;
      let resolvedDeliveryNote = '';
      let effectiveRemitAdminFeeBase = effectiveTxAdminFeeBase;

      if (direction === 'out' && method === 'Remittance' && selectedRemitRow) {
        const explicitSar = body.requestedSarAmount !== undefined && body.requestedSarAmount !== null && body.requestedSarAmount !== ''
          ? Number(body.requestedSarAmount)
          : NaN;
        if (Number.isFinite(explicitSar) && explicitSar > 0) {
          requestedSarAmount = Math.round(explicitSar * 100) / 100;
        } else if (currency === 'SAR') {
          requestedSarAmount = Math.round(amount * 100) / 100;
        } else if (expectedCurrency === 'SAR') {
          requestedSarAmount = Math.round(conversion.convertedAmount * 100) / 100;
        } else {
          const sarFallbackRate = Number(selectedRemitRow.defaultRate) > 0
            ? Number(selectedRemitRow.defaultRate)
            : getDefaultManualRate('SAR');
          requestedSarAmount = sarFallbackRate > 0 ? Math.round((baseIdr / sarFallbackRate) * 100) / 100 : 0;
        }

        const minSar = Math.max(0, Number(selectedRemitRow.minExchangeAmountSar || 0));
        if (minSar > 0 && requestedSarAmount + 0.001 < minSar) {
          throw new ApiHttpError(
            400,
            `Permintaan cash Riyal minimal untuk ${selectedRemitRow.name} adalah SAR ${minSar.toLocaleString('en-US')}.`
          );
        }

        const separateAdminBaseIdr =
          remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT'
            ? Math.round(adminFeeAmount * adminFeeRate * 100) / 100
            : 0;
        effectiveRemitAdminFeeBase =
          remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT' ? separateAdminBaseIdr : effectiveTxAdminFeeBase;

        const minAdminIdr = computeRemittanceMinAdminFeeBaseIdr(selectedRemitRow);
        if (minAdminIdr > 0) {
          if (remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT') {
            if (separateAdminBaseIdr + 0.01 < minAdminIdr) {
              throw new ApiHttpError(
                400,
                `Biaya admin minimal untuk ${selectedRemitRow.name} adalah IDR ${minAdminIdr.toLocaleString('id-ID')}.`
              );
            }
          } else if (effectiveTxAdminFee > 0) {
            if (effectiveTxAdminFeeBase + 0.01 < minAdminIdr) {
              throw new ApiHttpError(
                400,
                `Biaya admin minimal untuk ${selectedRemitRow.name} adalah IDR ${minAdminIdr.toLocaleString('id-ID')}.`
              );
            }
          }
        }

        resolvedVendorBillingAddress = (
          String(body.vendorBillingAddress || '').trim() || buildVendorBillingSummary(party)
        ).slice(0, 1000);
        resolvedInvoiceReference = (
          String(body.invoiceReference || '').trim() || `INV-${booking.reference}`
        ).slice(0, 120);
        resolvedDeliveryNote = (
          String(body.deliveryNote || '').trim() ||
          `Antar cash Riyal SAR ${requestedSarAmount.toLocaleString('en-US')} ke ${party.name} untuk pembayaran ${resolvedInvoiceReference} (Booking ${booking.reference} · ${booking.service} · Termin ${termin})`
        ).slice(0, 2000);
      }

      const prefix = isClientRefund ? 'RFND' : direction === 'in' ? 'PIN' : 'POUT';
      const number = `${prefix}-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const rawMainNotes =
        effectiveTxAdminFee > 0 && rawAdminFeeNote
          ? upsertAdminFeeNoteTag(body.notes ? String(body.notes) : '', rawAdminFeeNote)
          : body.notes
            ? String(body.notes)
            : '';
      const mainPaymentNotes = isClientRefund
        ? `${formatRefundReferenceTag({
            bookingRef: booking.reference,
            originalPaymentId: referencedOriginalPayment?.id ?? null,
            originalPaymentNumber: referencedOriginalPayment?.number ?? null,
          })}${rawMainNotes ? ` ${rawMainNotes}` : ''}`.slice(0, 4000)
        : rawMainNotes
          ? rawMainNotes.slice(0, 4000)
          : null;
      const effectiveApprovalStatus = isClientRefund ? 'APPROVED' : approvalStatus;

      const [savedPayment] = await tx
        .insert(payments)
        .values({
          number,
          direction,
          transactionDate: date,
          partyId,
          bookingId,
          description: String(body.description).trim().slice(0, 240),
          currency,
          amount: amount.toFixed(2),
          actualRate: rate.toFixed(4),
          baseAmount: baseIdr.toFixed(2),
          originCurrency: expectedCurrency,
          originRate: conversion.originRate.toFixed(4),
          originAmount: storedOriginAmount.toFixed(2),
          method,
          accountId,
          adminFee: effectiveTxAdminFee.toFixed(2),
          adminFeeCurrency: effectiveTxAdminFee > 0 ? txAdminFeeCurrency : 'IDR',
          adminFeeRate: (effectiveTxAdminFee > 0 ? txAdminFeeRate : 1).toFixed(4),
          adminFeeBaseAmount: effectiveTxAdminFeeBase.toFixed(2),
          adminFeeAllocationAccountId: direction === 'in' ? null : (effectiveTxAdminFee > 0 ? resolvedAdminAllocId : null),
          sourceAccountId: resolvedSourceAccountId,
          sourceAccountName: resolvedSourceAccountName,
          destinationAccountId: resolvedDestinationAccountId,
          destinationAccountName: resolvedDestinationAccountName,
          termin,
          approvalStatus: effectiveApprovalStatus,
          notes: mainPaymentNotes,
          attachmentName: attachmentData ? String(body.attachmentName || 'attachment').slice(0, 255) : null,
          attachmentData,
        })
        .returning();

      let savedTransfer = null;
      if (remittanceId) {
        const isDeliveredImmediately = approvalStatus === 'SENT_TO_VENDOR';
        [savedTransfer] = await tx
          .insert(remittanceTransfers)
          .values([
            {
              paymentId: savedPayment.id,
              remittanceId,
              status: isDeliveredImmediately ? 'SUCCESS' : 'PENDING',
              workflowStage: isDeliveredImmediately ? 'DELIVERED_TO_VENDOR' : 'PAID_TO_REMITTANCE',
              requestedSarAmount: requestedSarAmount > 0 ? requestedSarAmount.toFixed(2) : null,
              exchangeRate: rate.toFixed(4),
              adminFeeBaseIdr: effectiveRemitAdminFeeBase.toFixed(2),
              vendorId: partyId,
              vendorName: party.name.slice(0, 180),
              vendorBillingAddress: resolvedVendorBillingAddress || null,
              invoiceReference: resolvedInvoiceReference || null,
              deliveryNote: resolvedDeliveryNote || null,
              sentDate: date,
              confirmedDate: isDeliveredImmediately ? date : null,
              notes:
                resolvedDeliveryNote ||
                `Kantor → rekening ${selectedRemitRow?.name || 'Remittance'} → antar cash SAR ke ${party.name} · auto-created from ${number}`,
            },
          ])
          .returning();
      }

      // Auto-update booking contract reference rate from actual recorded transaction rates
      await syncBookingAverageExchangeRates(tx, bookingId);

      let finalSavedPayment: typeof payments.$inferSelect = savedPayment;
      let savedAdminFeePayment: typeof payments.$inferSelect | null = null;
      let savedAdminFeeTransfer: typeof remittanceTransfers.$inferSelect | null = null;
      const savedAgentChargePayment: typeof payments.$inferSelect | null = null;

      // Post Double-Entry GL & Fee Ledger for primary payment
      let mainAccounting: {
        updatedPayment: typeof payments.$inferSelect;
        journalEntry: typeof journalEntries.$inferSelect;
        feeEntry: typeof feeLedger.$inferSelect | null;
      };
      if (direction === 'in') {
        const rawIncomingAlloc = body.adminFeeAllocationAccountId;
        const hasExplicitIncomingAlloc =
          rawIncomingAlloc !== undefined && rawIncomingAlloc !== null && rawIncomingAlloc !== '';
        const parsedIncomingAllocId = hasExplicitIncomingAlloc ? parsePositiveInt(rawIncomingAlloc) : null;
        if (hasExplicitIncomingAlloc && (!parsedIncomingAllocId || !allCoaAccounts.some((a) => a.id === parsedIncomingAllocId))) {
          throw new ApiHttpError(400, 'Akun alokasi biaya admin tidak ditemukan.');
        }
        const incomingAllocId = parsedIncomingAllocId || defaultAdminCoa?.id || null;
        mainAccounting = await postClientPayInAccounting(tx, {
          payment: savedPayment,
          booking,
          bankAccount: account,
          incomingFee:
            incomingBankFeeAmount > 0
              ? {
                  amount: incomingBankFeeAmount,
                  currency: incomingBankFeeCurrency as SupportedCurrency,
                  rateToIdr: incomingBankFeeRate,
                  allocationAccountId: incomingAllocId,
                  allocationAccountCode: allCoaAccounts.find((a) => a.id === incomingAllocId)?.code || null,
                  evidenceRef: reqEvidenceRef || rawAdminFeeNote || savedPayment.number,
                  evidenceFileName: savedPayment.attachmentName,
                  evidenceFileData: savedPayment.attachmentData,
                  idempotencyKey: reqIdempotencyKey || `FEE-PIN-${savedPayment.id}`,
                  notes: rawAdminFeeNote || `Incoming bank fee on ${savedPayment.number}`,
                }
              : null,
          actorUid: reqActorUid,
          actorEmail: reqActorEmail,
        });
      } else if (isClientRefund) {
        const refundRes = await postClientRefundAccounting(tx, {
          payment: savedPayment,
          booking,
          bankAccount: account,
          actorUid: reqActorUid,
          actorEmail: reqActorEmail,
        });
        mainAccounting = { ...refundRes, feeEntry: null };
      } else {
        mainAccounting = await postVendorPayoutAccounting(tx, {
          payment: savedPayment,
          booking,
          bankAccount: account,
          remittanceId,
          adminFee:
            effectiveTxAdminFee > 0 && effectiveOutBearer !== 'NONE'
              ? {
                  amount: effectiveTxAdminFee,
                  currency: txAdminFeeCurrency as SupportedCurrency,
                  rateToIdr: txAdminFeeRate,
                  bearer: effectiveOutBearer,
                  category: remittanceId ? 'INTERMEDIARY' : 'BANK_WIRE',
                  allocationAccountId: resolvedAdminAllocId,
                  allocationAccountCode: allCoaAccounts.find((a) => a.id === resolvedAdminAllocId)?.code || null,
                  evidenceRef: reqEvidenceRef || rawAdminFeeNote || savedPayment.number,
                  evidenceFileName: savedPayment.attachmentName,
                  evidenceFileData: savedPayment.attachmentData,
                  idempotencyKey: reqIdempotencyKey || `FEE-POUT-${savedPayment.id}`,
                  notes: rawAdminFeeNote || `Admin fee on ${savedPayment.number}`,
                }
              : null,
          vendorSettlementModel,
          actorUid: reqActorUid,
          actorEmail: reqActorEmail,
        });
      }
      finalSavedPayment = mainAccounting.updatedPayment;

      if (remittanceAdminOption === 'ADMIN_FEE_WITH_PAYOUT') {
        const adminBaseIdr = Math.round(adminFeeAmount * adminFeeRate * 100) / 100;
        const adminNum = `POUT-ADM-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 5).toUpperCase()}`;
        const adminDesc = String(body.adminFeeDescription || `Biaya Admin Remittance (${booking.reference})`).trim().slice(0, 240);
        const adminNote = upsertAdminFeeNoteTag(
          `[REMITTANCE_ADMIN_FEE|REF:${booking.reference}|PARENT:${number}] Biaya admin pengiriman remittance (tidak menambah tagihan booking/invoice).`,
          rawAdminFeeNote
        );
        const feeAssetAcc = allCoaAccounts.find((a) => a.id === adminFeeAccountId);
        if (!feeAssetAcc || feeAssetAcc.type !== 'ASSET') {
          throw new ApiHttpError(400, 'Akun kas/bank pembayar biaya admin tidak valid.');
        }
        const remitAllocId = reqAdminFeeAllocAccountId || defaultRemitAdminCoa?.id || defaultAdminCoa?.id || null;

        [savedAdminFeePayment] = await tx
          .insert(payments)
          .values({
            number: adminNum,
            direction: 'out',
            transactionDate: date,
            partyId,
            bookingId: null,
            description: adminDesc,
            currency: adminFeeCurrency,
            amount: adminFeeAmount.toFixed(2),
            actualRate: adminFeeRate.toFixed(4),
            baseAmount: adminBaseIdr.toFixed(2),
            originCurrency: null,
            originRate: null,
            originAmount: null,
            method: 'Remittance',
            accountId: adminFeeAccountId,
            adminFee: '0.00',
            adminFeeCurrency: 'IDR',
            adminFeeRate: '1.0000',
            adminFeeBaseAmount: '0.00',
            adminFeeAllocationAccountId: remitAllocId,
            sourceAccountId: feeAssetAcc.id,
            sourceAccountName: `${feeAssetAcc.name} (${feeAssetAcc.code})`.slice(0, 180),
            destinationAccountId: null,
            destinationAccountName: (selectedRemitRow ? `${selectedRemitRow.name} (${selectedRemitRow.code})` : resolvedDestinationAccountName).slice(0, 180),
            termin: null,
            approvalStatus: 'APPROVED',
            notes: adminNote,
            attachmentName: null,
            attachmentData: null,
          })
          .returning();

        const feeAccRes = await postStandaloneCompanyFeeAccounting(tx, {
          payment: savedAdminFeePayment,
          booking,
          bankAccount: feeAssetAcc,
          remittanceId,
          allocationAccountId: remitAllocId,
          allocationAccountCode: allCoaAccounts.find((a) => a.id === remitAllocId)?.code || null,
          evidenceRef: reqEvidenceRef || rawAdminFeeNote || savedAdminFeePayment.number,
          idempotencyKey: `${reqIdempotencyKey || `FEE-REMIT-${savedPayment.id}`}-SLIP`,
          notes: adminDesc,
          actorUid: reqActorUid,
          actorEmail: reqActorEmail,
        });
        savedAdminFeePayment = feeAccRes.updatedPayment;

        if (remittanceId) {
          [savedAdminFeeTransfer] = await tx
            .insert(remittanceTransfers)
            .values([
              {
                paymentId: savedAdminFeePayment.id,
                remittanceId,
                status: 'SUCCESS',
                workflowStage: 'DELIVERED_TO_VENDOR',
                requestedSarAmount: '0.00',
                exchangeRate: adminFeeRate.toFixed(4),
                adminFeeBaseIdr: adminBaseIdr.toFixed(2),
                vendorId: partyId,
                vendorName: party.name.slice(0, 180),
                vendorBillingAddress: resolvedVendorBillingAddress || null,
                invoiceReference: resolvedInvoiceReference || null,
                deliveryNote: `Biaya Admin Remittance terkait ${number} (${booking.reference})`,
                sentDate: date,
                confirmedDate: date,
                notes: `Biaya Admin Remittance terkait ${number} (${booking.reference}) · Non-Booking`,
              },
            ])
            .returning();
        }
      } else if (recordPairedAdminOnIn && pairedInAdminFee > 0) {
        const pairedAssetId = reqPairedAdminCashAccountId || accountId;
        const feeAssetAcc = allCoaAccounts.find((a) => a.id === pairedAssetId);
        if (!feeAssetAcc || feeAssetAcc.type !== 'ASSET') {
          throw new ApiHttpError(400, 'Akun kas/bank pembayar biaya admin tidak valid.');
        }
        const pairedAllocId = reqAdminFeeAllocAccountId || defaultAdminCoa?.id || null;
        if (reqAdminFeeAllocAccountId && !allCoaAccounts.some((a) => a.id === reqAdminFeeAllocAccountId)) {
          throw new ApiHttpError(400, 'Akun alokasi biaya admin tidak ditemukan.');
        }
        const adminNum = `POUT-ADM-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 5).toUpperCase()}`;
        const adminDesc = String(
          body.adminFeeDescription || `Biaya Admin Pembayaran ${booking.reference} (${number})`
        ).trim().slice(0, 240);
        const pairedNote = upsertAdminFeeNoteTag(
          `[BOOKING_ADMIN_FEE|REF:${booking.reference}|PARENT:${number}] Biaya admin terkait ${number} (Pay In masuk utuh, non-tagihan invoice).`,
          rawAdminFeeNote
        );

        [savedAdminFeePayment] = await tx
          .insert(payments)
          .values({
            number: adminNum,
            direction: 'out',
            transactionDate: date,
            partyId,
            bookingId: null,
            description: adminDesc,
            currency: txAdminFeeCurrency,
            amount: pairedInAdminFee.toFixed(2),
            actualRate: txAdminFeeRate.toFixed(4),
            baseAmount: pairedInAdminFeeBaseAmount.toFixed(2),
            originCurrency: null,
            originRate: null,
            originAmount: null,
            method,
            accountId: pairedAssetId,
            adminFee: '0.00',
            adminFeeCurrency: 'IDR',
            adminFeeRate: '1.0000',
            adminFeeBaseAmount: '0.00',
            adminFeeAllocationAccountId: pairedAllocId,
            sourceAccountId: feeAssetAcc.id,
            sourceAccountName: `${feeAssetAcc.name} (${feeAssetAcc.code})`.slice(0, 180),
            destinationAccountId: null,
            destinationAccountName: `Biaya Admin (${method})`.slice(0, 180),
            termin: null,
            approvalStatus: 'APPROVED',
            notes: pairedNote,
            attachmentName: null,
            attachmentData: null,
          })
          .returning();

        const pairedAccRes = await postStandaloneCompanyFeeAccounting(tx, {
          payment: savedAdminFeePayment,
          booking,
          bankAccount: feeAssetAcc,
          remittanceId: null,
          allocationAccountId: pairedAllocId,
          allocationAccountCode: allCoaAccounts.find((a) => a.id === pairedAllocId)?.code || null,
          evidenceRef: reqEvidenceRef || rawAdminFeeNote || savedAdminFeePayment.number,
          idempotencyKey: `${reqIdempotencyKey || `FEE-PIN-PAIRED-${savedPayment.id}`}-SLIP`,
          notes: adminDesc,
          actorUid: reqActorUid,
          actorEmail: reqActorEmail,
        });
        savedAdminFeePayment = pairedAccRes.updatedPayment;
      }

      return {
        payment: finalSavedPayment,
        transfer: savedTransfer,
        adminFeePayment: savedAdminFeePayment,
        adminFeeTransfer: savedAdminFeeTransfer,
        agentChargePayment: savedAgentChargePayment,
        journalEntry: mainAccounting.journalEntry,
        feeEntry: mainAccounting.feeEntry,
      };
    });

    res.status(201).json({ payment, transfer, adminFeePayment, adminFeeTransfer, agentChargePayment, journalEntry, feeEntry });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof ApiHttpError) {
      return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
    }
    console.error(error);
    res.status(500).json({ error: 'Unable to save payment.' });
  }
});

apiRouter.patch('/payments', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const id = parsePositiveInt(body.id);
    const approvalStatus = String(body.approvalStatus || '');
    if (!id || !APPROVALS.includes(approvalStatus)) {
      return res.status(400).json({ error: 'Payment and approval status are required.' });
    }

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7303, ${id})`);
      const [payment] = await tx.select().from(payments).where(eq(payments.id, id));
      if (!payment) throw new ApiHttpError(404, 'Payment not found.');
      if (isPaymentVoidedOrReversal(payment)) {
        throw new ApiHttpError(400, 'Transaksi berstatus VOIDED atau REVERSAL tidak dapat diubah.');
      }
      if (payment.direction === 'out' && approvalStatus === 'PENDING_APPROVAL') {
        throw new ApiHttpError(400, 'Vendor payments cannot return to pending.');
      }
      if (payment.direction === 'in' && approvalStatus === 'SENT_TO_VENDOR') {
        throw new ApiHttpError(400, 'Client receipts cannot be marked as SENT_TO_VENDOR.');
      }
      if (payment.direction === 'out' && payment.approvalStatus === 'SENT_TO_VENDOR' && approvalStatus === 'PENDING_DELIVERY') {
        throw new ApiHttpError(400, 'Pembayaran berstatus SENT_TO_VENDOR tidak dapat dikembalikan ke PENDING_DELIVERY. Gunakan Void/Reversal.');
      }

      const prevStatus = String(payment.approvalStatus || '');
      const [booking] = payment.bookingId
        ? await tx.select().from(bookings).where(eq(bookings.id, payment.bookingId)).limit(1)
        : [];
      const transitionDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.transitionDate || ''))
        ? String(body.transitionDate)
        : today();

      let accountingJournal: typeof journalEntries.$inferSelect | null = null;

      if (payment.direction === 'in' && prevStatus === 'APPROVED' && approvalStatus === 'PENDING_APPROVAL') {
        const [activeClear] = await tx
          .select()
          .from(journalEntries)
          .where(
            and(
              eq(journalEntries.sourceType, 'CLIENT_ADVANCE_CLEAR'),
              eq(journalEntries.sourceId, payment.id),
              eq(journalEntries.status, 'POSTED')
            )
          )
          .orderBy(desc(journalEntries.id))
          .limit(1);
        if (!activeClear) {
          throw new ApiHttpError(
            400,
            'Pembayaran yang langsung dibukukan ke AR tidak dapat dikembalikan ke Pending. Gunakan Void/Reversal.'
          );
        }
        if (booking) {
          const allBkPays = await tx.select().from(payments).where(eq(payments.bookingId, booking.id));
          const simulated = allBkPays.map((p) => (p.id === payment.id ? { ...p, approvalStatus: 'PENDING_APPROVAL' } : p));
          const activeOuts = simulated.filter((p) => p.direction === 'out' && !isPaymentVoidedOrReversal(p));
          if (activeOuts.length > 0) {
            const guardAfter = evaluateVendorPayoutGuard({
              bookingPayments: simulated,
              sellCurrency: booking.clientCurrency || booking.currency,
              costCurrency: booking.vendorCurrency || booking.currency,
              payoutAmount: 0,
              payoutRate: 1,
              payoutCurrency: booking.vendorCurrency || booking.currency,
            });
            if (guardAfter.existingOut > guardAfter.approvedIn + 1 || guardAfter.approvedIn < -1) {
              throw new ApiHttpError(
                400,
                'Tidak dapat mengembalikan Pay In ke Pending karena dana sedang dipakai oleh Pay Out vendor atau refund aktif.'
              );
            }
          }
        }
        const rev = await reverseJournalEntryById(tx, {
          journalEntryId: activeClear.id,
          reversalDate: transitionDate,
          reason: `Kembalikan status ${payment.number} ke PENDING_APPROVAL`,
          actorUid: actor.uid,
          actorEmail: actor.email,
        });
        accountingJournal = rev.reversalJournal;
      }

      const [updated] = await tx
        .update(payments)
        .set({
          approvalStatus,
          ...(approvalStatus === 'APPROVED' || approvalStatus === 'SENT_TO_VENDOR'
            ? { approvedByUid: actor.uid, approvedAt: new Date() }
            : { approvedByUid: null, approvedAt: null }),
        })
        .where(eq(payments.id, id))
        .returning();

      if (payment.direction === 'in' && prevStatus === 'PENDING_APPROVAL' && approvalStatus === 'APPROVED') {
        const resClear = await reclassifyClientAdvanceToArAccounting(tx, {
          payment: updated,
          booking: booking ?? null,
          reclassificationDate: transitionDate,
          actorUid: actor.uid,
          actorEmail: actor.email,
        });
        accountingJournal = resClear.clearingJournal;
      } else if (
        payment.direction === 'out' &&
        prevStatus === 'PENDING_DELIVERY' &&
        (approvalStatus === 'SENT_TO_VENDOR' || approvalStatus === 'APPROVED')
      ) {
        const resClear = await postRemittanceClearingDeliveryAccounting(tx, {
          payment: updated,
          booking: booking ?? null,
          deliveryDate: transitionDate,
          actorUid: actor.uid,
          actorEmail: actor.email,
        });
        accountingJournal = resClear.clearingJournal;
        if (approvalStatus === 'SENT_TO_VENDOR') {
          await tx
            .update(remittanceTransfers)
            .set({ status: 'SUCCESS', workflowStage: 'DELIVERED_TO_VENDOR', confirmedDate: transitionDate })
            .where(and(eq(remittanceTransfers.paymentId, payment.id), eq(remittanceTransfers.status, 'PENDING')));
        }
      } else if (
        payment.direction === 'out' &&
        prevStatus === 'PENDING_APPROVAL' &&
        (approvalStatus === 'APPROVED' || approvalStatus === 'SENT_TO_VENDOR')
      ) {
        const resClear = await postVendorAdvanceToApClearingAccounting(tx, {
          payment: updated,
          booking: booking ?? null,
          clearingDate: transitionDate,
          actorUid: actor.uid,
          actorEmail: actor.email,
        });
        accountingJournal = resClear.clearingJournal;
      }

      if (updated?.bookingId) {
        await syncBookingAverageExchangeRates(tx, updated.bookingId);
      }
      return { payment: updated, accountingJournal };
    });

    res.json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof ApiHttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: 'Unable to update payment.' });
  }
});

// Inline Checklist + Note update for Pay Out transaction Admin Fee
apiRouter.patch('/payments/:id/admin-fee', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid payment ID.' });

    const body = req.body || {};
    const feeValRaw =
      body.adminFee === undefined || body.adminFee === null || body.adminFee === ''
        ? 0
        : Number(body.adminFee);
    if (!Number.isFinite(feeValRaw) || feeValRaw < 0) {
      return res.status(400).json({ error: 'Nominal biaya admin harus bernilai >= 0.' });
    }
    const feeVal = Math.round(feeValRaw * 100) / 100;
    const feeCur = String(body.adminFeeCurrency || 'IDR').toUpperCase();
    if (!['IDR', 'SAR', 'USD'].includes(feeCur)) {
      return res.status(400).json({ error: 'Mata uang biaya admin harus IDR, SAR, atau USD.' });
    }
    const feeRateRaw =
      feeCur === 'IDR'
        ? 1
        : body.adminFeeRate !== undefined && body.adminFeeRate !== null && body.adminFeeRate !== ''
          ? Number(body.adminFeeRate)
          : getDefaultManualRate(feeCur);
    if (feeVal > 0 && (!Number.isFinite(feeRateRaw) || feeRateRaw <= 0)) {
      return res.status(400).json({ error: 'Kurs biaya admin harus lebih besar dari 0.' });
    }
    const feeRate = feeCur === 'IDR' ? 1 : feeRateRaw;
    const feeBaseIdr = feeVal > 0 ? Math.round(feeVal * feeRate * 100) / 100 : 0;
    const requestedBearer = String(body.feeBearer || '').trim().toUpperCase();
    if (body.chargeAdminFeeToAgent === true || requestedBearer === 'CLIENT') {
      return res.status(400).json({
        error: 'Biaya admin transfer / remittance tidak boleh otomatis dibebankan ke Client. Gunakan Otorisasi Biaya Admin Client secara eksplisit.',
        code: 'AUTO_CLIENT_FEE_FORBIDDEN',
      });
    }

    const reqAllocId = parsePositiveInt(body.adminFeeAllocationAccountId);
    const feeNote = body.adminFeeNote ? String(body.adminFeeNote).trim().slice(0, 240) : '';
    const reqEvidenceRef = String(body.evidenceRef || '').trim().slice(0, 180);

    const updatedPayment = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7303, ${id})`);
      const [payment] = await tx.select().from(payments).where(eq(payments.id, id));
      if (!payment) throw new ApiHttpError(404, 'Pembayaran tidak ditemukan.');
      if (isPaymentVoidedOrReversal(payment)) {
        throw new ApiHttpError(409, 'Transaksi VOIDED atau REVERSAL tidak dapat diubah biaya adminnya.');
      }
      if (payment.direction !== 'out') {
        throw new ApiHttpError(400, 'Biaya admin inline hanya dapat diubah pada transaksi Pay Out. Untuk Pay In, gunakan catat slip biaya admin terpisah.');
      }
      if (isRemittanceAdminFeePayment(payment)) {
        throw new ApiHttpError(400, 'Slip biaya admin mandiri sudah mencatat biaya admin sebagai nominal pokoknya.');
      }

      const [existingTransfer] = await tx
        .select()
        .from(remittanceTransfers)
        .where(eq(remittanceTransfers.paymentId, payment.id));

      const allCoa = await tx.select().from(accounts);
      const defaultAdminCoa = resolveDefaultAdminAllocationAccount(allCoa, {
        isRemittance: Boolean(existingTransfer),
        method: payment.method,
      });
      const hasExplicitPatchAlloc =
        body.adminFeeAllocationAccountId !== undefined &&
        body.adminFeeAllocationAccountId !== null &&
        body.adminFeeAllocationAccountId !== '';
      if ((hasExplicitPatchAlloc && !reqAllocId) || (reqAllocId && !allCoa.some((a) => a.id === reqAllocId))) {
        throw new ApiHttpError(400, 'Akun alokasi biaya admin tidak ditemukan.');
      }
      const nextBearer: 'NONE' | 'COMPANY' | 'VENDOR' =
        feeVal <= 0
          ? 'NONE'
          : requestedBearer === 'VENDOR'
            ? 'VENDOR'
            : requestedBearer === 'COMPANY'
              ? 'COMPANY'
              : payment.feeBearer === 'VENDOR'
                ? 'VENDOR'
                : 'COMPANY';

      const nextModel =
        nextBearer === 'VENDOR'
          ? (String(body.vendorSettlementModel || payment.vendorSettlementModel || '').toUpperCase() === 'GROSS_WIRE'
              ? 'GROSS_WIRE'
              : 'WITHHELD_NET_WIRE')
          : null;

      const resolvedAllocId =
        feeVal > 0
          ? reqAllocId || payment.adminFeeAllocationAccountId || defaultAdminCoa?.id || null
          : null;
      if (existingTransfer && feeVal > 0) {
        const [remit] = await tx
          .select()
          .from(remittances)
          .where(eq(remittances.id, existingTransfer.remittanceId));
        if (remit) {
          const minAdminIdr = computeRemittanceMinAdminFeeBaseIdr(remit);
          if (minAdminIdr > 0 && feeBaseIdr + 0.01 < minAdminIdr) {
            throw new ApiHttpError(
              400,
              `Biaya admin minimal untuk ${remit.name} adalah IDR ${minAdminIdr.toLocaleString('id-ID')}.`
            );
          }
        }
      }

      const cleanedNotes = upsertAdminFeeNoteTag(
        String(payment.notes || '').replace(/\s*\[CHARGE_ADMIN_TO_AGENT\|[^\]]*\]/g, '').trim(),
        feeVal > 0 ? feeNote : ''
      );

      // Reverse any legacy CADM entries if present
      await reverseLinkedAgentAdminChargesForParent(
        tx,
        payment,
        today(),
        feeVal <= 0 ? 'Biaya admin dihapus dari Pay Out' : 'Pembaruan nominal biaya admin Pay Out'
      );

      // Reverse existing journal cleanly before posting updated admin fee journal (no silent GL edit)
      if (payment.journalEntryId) {
        const [origJrn] = await tx
          .select()
          .from(journalEntries)
          .where(eq(journalEntries.id, payment.journalEntryId))
          .limit(1);
        if (origJrn && origJrn.status !== 'REVERSED') {
          const patchActor = getVerifiedActor(req);
          await reverseJournalEntryById(tx, {
            journalEntryId: origJrn.id,
            reversalDate: today(),
            reason: feeVal <= 0 ? 'Biaya admin dihapus dari Pay Out' : 'Pembaruan nominal/bearer/akun biaya admin Pay Out',
            actorUid: patchActor.uid,
            actorEmail: patchActor.email,
          });
        }
      }

      // Mark previous feeLedger entries on this payment as REVERSED before recording replacement
      await tx
        .update(feeLedger)
        .set({ status: 'REVERSED' })
        .where(and(eq(feeLedger.sourcePaymentId, payment.id), eq(feeLedger.status, 'POSTED')));

      const grossAmt = Number(payment.grossAmount ?? payment.amount);
      const netAmt = nextBearer === 'VENDOR' ? Math.max(0, Math.round((grossAmt - feeVal) * 100) / 100) : grossAmt;
      const effPayoutRate = String(payment.currency || 'IDR').toUpperCase() === 'IDR' ? 1 : Number(payment.actualRate || 1);
      const netIdr = Math.round(netAmt * effPayoutRate);

      const [saved] = await tx
        .update(payments)
        .set({
          adminFee: feeVal.toFixed(2),
          adminFeeCurrency: feeVal > 0 ? feeCur : 'IDR',
          adminFeeRate: (feeVal > 0 ? feeRate : 1).toFixed(4),
          adminFeeBaseAmount: feeBaseIdr.toFixed(2),
          adminFeeAllocationAccountId: resolvedAllocId,
          feeAmount: feeVal.toFixed(4),
          feeBaseIdr: feeBaseIdr.toFixed(2),
          netAmount: netAmt.toFixed(4),
          netBaseIdr: netIdr.toFixed(2),
          feeBearer: nextBearer,
          vendorSettlementModel: nextModel,
          notes: cleanedNotes || null,
        })
        .where(eq(payments.id, payment.id))
        .returning();

      let finalSavedPayment = saved;
      const [bankAcc] = await tx.select().from(accounts).where(eq(accounts.id, payment.accountId)).limit(1);
      const [bkRow] = payment.bookingId
        ? await tx.select().from(bookings).where(eq(bookings.id, payment.bookingId)).limit(1)
        : [];

      if (bankAcc && bkRow) {
        const feeAllocAcc = allCoa.find((a) => a.id === resolvedAllocId);
        const reposted = await postVendorPayoutAccounting(tx, {
          payment: saved,
          booking: bkRow,
          bankAccount: bankAcc,
          remittanceId: existingTransfer?.remittanceId ?? null,
          adminFee:
            feeVal > 0 && nextBearer !== 'NONE'
              ? {
                  amount: feeVal,
                  currency: feeCur as SupportedCurrency,
                  rateToIdr: feeRate,
                  bearer: nextBearer,
                  category: existingTransfer ? 'INTERMEDIARY' : 'BANK_WIRE',
                  allocationAccountId: resolvedAllocId,
                  allocationAccountCode: feeAllocAcc?.code ?? null,
                  evidenceRef: reqEvidenceRef || feeNote || payment.attachmentName || payment.number,
                  idempotencyKey: `FEE-PATCH-${payment.id}-${randomUUID().slice(0, 8)}`,
                  notes: feeNote || `Updated ${nextBearer} admin fee on ${payment.number}`,
                }
              : null,
          vendorSettlementModel: nextModel,
          actorUid: getVerifiedActor(req).uid,
          actorEmail: getVerifiedActor(req).email,
        });
        finalSavedPayment = reposted.updatedPayment;
      } else if (feeVal > 0 && nextBearer !== 'NONE') {
        const feeAcc = allCoa.find((a) => a.id === resolvedAllocId);
        await tx.insert(feeLedger).values({
          feeNumber: `FEE-${payment.transactionDate.slice(0, 7).replace('-', '')}-${randomUUID().slice(0, 6).toUpperCase()}`,
          sourcePaymentId: payment.id,
          remittanceId: existingTransfer?.remittanceId ?? null,
          bookingId: payment.bookingId,
          feeCategory: existingTransfer ? 'INTERMEDIARY' : 'BANK_WIRE',
          feeBearer: nextBearer,
          currency: feeCur,
          amount: feeVal.toFixed(4),
          fxRate: (feeCur === 'IDR' ? 1 : feeRate).toFixed(6),
          idrAmount: feeBaseIdr.toFixed(2),
          allocationAccountId: feeAcc?.id ?? resolvedAllocId,
          evidenceRef: reqEvidenceRef || feeNote || payment.attachmentName || payment.number,
          journalEntryId: finalSavedPayment.journalEntryId ?? null,
          status: 'POSTED',
          idempotencyKey: `FEE-PATCH-${payment.id}-${randomUUID().slice(0, 8)}`,
          notes: feeNote || `Updated ${nextBearer} admin fee on ${payment.number}`,
        });
      }

      if (existingTransfer) {
        await tx
          .update(remittanceTransfers)
          .set({ adminFeeBaseIdr: feeBaseIdr.toFixed(2) })
          .where(eq(remittanceTransfers.id, existingTransfer.id));
      }

      return finalSavedPayment;
    });

    res.json({ payment: updatedPayment });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof ApiHttpError) {
      return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
    }
    console.error('Update payment admin fee error:', error);
    res.status(500).json({ error: 'Gagal memperbarui biaya admin transaksi.' });
  }
});

// Void / Reversal Payment (Append-only contra entry preserving historical rates & audit trail)
apiRouter.post('/payments/:id/void', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid payment ID.' });
    const body = req.body || {};
    const reason = String(body.reason || '').trim().slice(0, 500) || 'Koreksi salah input payment';
    const requestedDate = String(body.correctionDate || '').trim();
    const correctionDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : today();

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7303, ${id})`);
      const [payment] = await tx.select().from(payments).where(eq(payments.id, id));
      if (!payment) throw new ApiHttpError(404, 'Pembayaran tidak ditemukan.');
      if (payment.bookingId) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${payment.bookingId})`);
      }
      if (isPaymentVoidedOrReversal(payment)) {
        throw new ApiHttpError(409, 'Pembayaran ini sudah berstatus VOIDED atau REVERSAL.');
      }

      const [existingTransfer] = await tx
        .select()
        .from(remittanceTransfers)
        .where(eq(remittanceTransfers.paymentId, payment.id));

      if (payment.bookingId && payment.direction === 'in') {
        const [[booking], bookingPays] = await Promise.all([
          tx.select().from(bookings).where(eq(bookings.id, payment.bookingId)),
          tx.select().from(payments).where(eq(payments.bookingId, payment.bookingId)),
        ]);
        if (booking) {
          const remainingBookingPays = bookingPays.filter((p) => p.id !== payment.id);
          const activeOuts = remainingBookingPays.filter(
            (p) => p.direction === 'out' && !isPaymentVoidedOrReversal(p)
          );
          if (activeOuts.length > 0) {
            const guardAfter = evaluateVendorPayoutGuard({
              bookingPayments: remainingBookingPays,
              sellCurrency: booking.clientCurrency || booking.currency,
              costCurrency: booking.vendorCurrency || booking.currency,
              payoutAmount: 0,
              payoutRate: 1,
              payoutCurrency: booking.vendorCurrency || booking.currency,
            });
            if (guardAfter.existingOut > guardAfter.approvedIn + 1 || guardAfter.approvedIn < -1) {
              throw new ApiHttpError(
                400,
                `Tidak dapat void Pay In ${payment.number} karena dana masih menopang Pay Out vendor atau refund client aktif (${guardAfter.unitLabel} ${guardAfter.existingOut.toLocaleString('id-ID')}). Void atau pindahkan terlebih dahulu.`
              );
            }
          }
        }
      }

      const revNumber = `REV-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const absAmount = Math.abs(n(payment.amount));
      const absBase = Math.abs(n(payment.baseAmount));
      const absOrig = payment.originAmount !== null ? Math.abs(n(payment.originAmount)) : null;
      const absAdminFee = Math.abs(n(payment.adminFee));
      const absAdminFeeBase = Math.abs(n(payment.adminFeeBaseAmount));

      const revNotes = [
        `[REVERSAL_OF:#${payment.id}|${payment.number}${payment.termin ? `|T${payment.termin}` : ''}]`,
        `Alasan: ${reason}`,
      ].join(' ');

      const [reversalPayment] = await tx
        .insert(payments)
        .values({
          number: revNumber,
          direction: payment.direction,
          transactionDate: correctionDate,
          partyId: payment.partyId,
          bookingId: payment.bookingId,
          description: `[REVERSAL ${payment.number}] ${reason}`.slice(0, 240),
          currency: payment.currency,
          amount: (-absAmount).toFixed(2),
          actualRate: payment.actualRate,
          baseAmount: (-absBase).toFixed(2),
          originCurrency: payment.originCurrency,
          originRate: payment.originRate,
          originAmount: absOrig !== null ? (-absOrig).toFixed(2) : null,
          method: payment.method,
          accountId: payment.accountId,
          adminFee: (-absAdminFee).toFixed(2),
          adminFeeCurrency: payment.adminFeeCurrency || 'IDR',
          adminFeeRate: payment.adminFeeRate || '1.0000',
          adminFeeBaseAmount: (-absAdminFeeBase).toFixed(2),
          adminFeeAllocationAccountId: payment.adminFeeAllocationAccountId,
          sourceAccountId: payment.sourceAccountId,
          sourceAccountName: payment.sourceAccountName,
          destinationAccountId: payment.destinationAccountId,
          destinationAccountName: payment.destinationAccountName,
          termin: null,
          approvalStatus: 'REVERSAL',
          notes: revNotes.slice(0, 4000),
          attachmentName: null,
          attachmentData: null,
        })
        .returning();

      const updatedOriginalNotes = [
        payment.notes || '',
        `[VOIDED_BY:#${reversalPayment.id}|${revNumber}|${correctionDate}] Alasan: ${reason}`,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 4000);

      const [voidedPayment] = await tx
        .update(payments)
        .set({
          approvalStatus: 'VOIDED',
          notes: updatedOriginalNotes,
        })
        .where(eq(payments.id, payment.id))
        .returning();

      if (existingTransfer && (existingTransfer.status === 'PENDING' || existingTransfer.status === 'SUCCESS')) {
        await tx
          .update(remittanceTransfers)
          .set({
            status: 'FAILED',
            workflowStage: 'CANCELLED',
            confirmedDate: null,
            notes: `${existingTransfer.notes ? `${existingTransfer.notes} · ` : ''}[VOIDED via ${revNumber}] ${reason}`.slice(0, 4000),
          })
          .where(eq(remittanceTransfers.id, existingTransfer.id));
      }

      if (payment.bookingId) {
        await syncBookingAverageExchangeRates(tx, payment.bookingId);
      }

      const voidActor = getVerifiedActor(req);
      const accountingReversal = await reversePaymentAccounting(tx, {
        originalPayment: payment,
        reversalPayment,
        correctionDate,
        reason,
        actorUid: voidActor.uid,
        actorEmail: voidActor.email,
      });

      const cascadedAgentCharges = await reverseLinkedAgentAdminChargesForParent(
        tx,
        payment,
        correctionDate,
        reason
      );

      return { voidedPayment, reversalPayment, cascadedAgentCharges, accountingReversal };
    });

    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AccountingServiceError) return res.status(error.status).json({ error: error.message, code: error.code });
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error('Void payment error:', error);
    res.status(500).json({ error: 'Gagal memproses void / reversal payment.' });
  }
});

// Re-allocate Payment (Zero-cash-impact transfer from wrong booking to target booking)
apiRouter.post('/payments/:id/reallocate', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    const body = req.body || {};
    const targetBookingId = parsePositiveInt(body.targetBookingId);
    if (!id || !targetBookingId) {
      return res.status(400).json({ error: 'Pilih payment dan booking tujuan yang valid.' });
    }
    const reason = String(body.reason || '').trim().slice(0, 500) || 'Pindah buku salah pilih booking';
    const requestedDate = String(body.correctionDate || '').trim();
    const correctionDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : today();
    const requestedTermin = parsePositiveInt(body.termin);

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7303, ${id})`);
      const [payment] = await tx.select().from(payments).where(eq(payments.id, id));
      if (!payment) throw new ApiHttpError(404, 'Pembayaran tidak ditemukan.');
      if (isPaymentVoidedOrReversal(payment)) {
        throw new ApiHttpError(409, 'Pembayaran berstatus VOIDED atau REVERSAL tidak dapat dipindahkan.');
      }
      if (isAgentAdminFeeChargePayment(payment)) {
        throw new ApiHttpError(400, 'Slip Potongan Biaya Admin Agent terikat pada Pay Out induknya dan tidak dapat dipindahkan terpisah.');
      }
      if (isClientRefundPayment(payment)) {
        throw new ApiHttpError(400, 'Slip refund client tidak dapat dipindahkan antar booking; gunakan Void/Reversal lalu buat refund baru.');
      }
      if (payment.bookingId === targetBookingId) {
        throw new ApiHttpError(400, 'Booking tujuan harus berbeda dari booking saat ini.');
      }

      const lockIds = [payment.bookingId, targetBookingId]
        .filter((x): x is number => typeof x === 'number' && x > 0)
        .sort((a, b) => a - b);
      for (const bLockId of lockIds) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${bLockId})`);
      }

      const [targetBooking] = await tx.select().from(bookings).where(eq(bookings.id, targetBookingId));
      if (!targetBooking) throw new ApiHttpError(404, 'Booking tujuan tidak ditemukan.');
      if (isBookingCancelled(targetBooking)) {
        throw new ApiHttpError(400, 'Booking tujuan berstatus Cancelled.');
      }

      const oldBooking = payment.bookingId
        ? (await tx.select().from(bookings).where(eq(bookings.id, payment.bookingId)))[0]
        : undefined;

      const dir = payment.direction === 'out' ? 'out' : 'in';
      const targetPartyId = dir === 'in' ? targetBooking.clientId : targetBooking.vendorId;
      if (!targetPartyId) {
        throw new ApiHttpError(
          400,
          `Booking tujuan ${targetBooking.reference} belum memiliki ${dir === 'in' ? 'client' : 'vendor'}.`
        );
      }

      if (oldBooking && dir === 'in') {
        const oldPays = await tx.select().from(payments).where(eq(payments.bookingId, oldBooking.id));
        const remainingOld = oldPays.filter((p) => p.id !== payment.id);
        const activeOuts = remainingOld.filter((p) => p.direction === 'out' && !isPaymentVoidedOrReversal(p));
        if (activeOuts.length > 0) {
          const guardAfter = evaluateVendorPayoutGuard({
            bookingPayments: remainingOld,
            sellCurrency: oldBooking.clientCurrency || oldBooking.currency,
            costCurrency: oldBooking.vendorCurrency || oldBooking.currency,
            payoutAmount: 0,
            payoutRate: 1,
            payoutCurrency: oldBooking.vendorCurrency || oldBooking.currency,
          });
          if (guardAfter.existingOut > guardAfter.approvedIn + 1) {
            throw new ApiHttpError(
              400,
              `Tidak dapat memindahkan Pay In ${payment.number} dari ${oldBooking.reference} karena dana sedang dipakai untuk Pay Out vendor aktif.`
            );
          }
        }
      }

      const targetPays = await tx.select().from(payments).where(eq(payments.bookingId, targetBooking.id));
      const absAmount = Math.abs(n(payment.amount));
      const payRate = Math.abs(n(payment.actualRate)) || 1;
      const absBase = Math.abs(n(payment.baseAmount));

      if (dir === 'out') {
        const guard = evaluateVendorPayoutGuard({
          bookingPayments: targetPays,
          sellCurrency: targetBooking.clientCurrency || targetBooking.currency,
          costCurrency: targetBooking.vendorCurrency || targetBooking.currency,
          payoutAmount: absAmount,
          payoutRate: payRate,
          payoutCurrency: payment.currency,
        });
        if (!guard.allowed && guard.reason) {
          throw new ApiHttpError(400, `Booking tujuan ${targetBooking.reference}: ${guard.reason}`);
        }
      }

      const targetExpectedCurrency = (
        dir === 'in'
          ? targetBooking.clientCurrency || targetBooking.currency
          : targetBooking.vendorCurrency || targetBooking.currency
      ).toUpperCase();
      const targetBill = n(dir === 'in' ? targetBooking.sell : targetBooking.hpp);
      const targetSidePays = targetPays.filter((p) => p.direction === dir);
      const targetProgress = computeBookingSideProgress(targetBooking, targetSidePays, dir);
      const fallbackOriginRate = resolveBookingOriginRate(targetBooking, dir);
      const effectiveOriginRate =
        targetExpectedCurrency === 'IDR'
          ? 1
          : payment.currency.toUpperCase() === targetExpectedCurrency
            ? payRate
            : fallbackOriginRate;

      const conversion = convertPaymentToOriginCurrency(
        {
          direction: dir,
          currency: payment.currency,
          amount: absAmount,
          actualRate: payRate,
          baseAmount: absBase,
          originCurrency: targetExpectedCurrency,
          originRate: effectiveOriginRate,
        },
        targetExpectedCurrency,
        effectiveOriginRate,
        targetBill
      );

      const tolerance = payment.currency.toUpperCase() === targetExpectedCurrency ? 0.001 : 0.05;
      if (targetProgress.paidOriginal + conversion.convertedAmount > targetBill + tolerance) {
        const remaining = Math.max(0, Math.round((targetBill - targetProgress.paidOriginal) * 100) / 100);
        throw new ApiHttpError(
          400,
          `Nominal (${payment.currency} ${absAmount.toLocaleString('en-US')} ≈ ${targetExpectedCurrency} ${conversion.convertedAmount.toLocaleString('en-US')}) melebihi sisa tagihan ${targetBooking.reference} (${targetExpectedCurrency} ${remaining.toLocaleString('en-US')}).`
        );
      }

      const storedOriginAmount =
        payment.currency.toUpperCase() === targetExpectedCurrency
          ? conversion.convertedAmount
          : Math.min(conversion.convertedAmount, Math.max(0, Math.round((targetBill - targetProgress.paidOriginal) * 100) / 100));

      const activeTargetPays = targetSidePays.filter((p) => !isPaymentVoidedOrReversal(p));
      const maxTermin = activeTargetPays.reduce((m, p) => Math.max(m, p.termin || 0), 0);
      const termin = requestedTermin || maxTermin + 1;
      if (activeTargetPays.some((p) => p.termin === termin)) {
        throw new ApiHttpError(400, `Termin ${termin} sudah ada pada booking tujuan ${targetBooking.reference}.`);
      }

      const revNumber = `REV-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const absOrigOld = payment.originAmount !== null ? Math.abs(n(payment.originAmount)) : null;
      const absAdminFee = Math.abs(n(payment.adminFee));
      const absAdminFeeBase = Math.abs(n(payment.adminFeeBaseAmount));
      const [reversalPayment] = await tx
        .insert(payments)
        .values({
          number: revNumber,
          direction: payment.direction,
          transactionDate: correctionDate,
          partyId: payment.partyId,
          bookingId: payment.bookingId,
          description: `[PINDAH BUKU → ${targetBooking.reference}] ${payment.number}`.slice(0, 240),
          currency: payment.currency,
          amount: (-absAmount).toFixed(2),
          actualRate: payment.actualRate,
          baseAmount: (-absBase).toFixed(2),
          originCurrency: payment.originCurrency,
          originRate: payment.originRate,
          originAmount: absOrigOld !== null ? (-absOrigOld).toFixed(2) : null,
          method: payment.method,
          accountId: payment.accountId,
          adminFee: (-absAdminFee).toFixed(2),
          adminFeeCurrency: payment.adminFeeCurrency || 'IDR',
          adminFeeRate: payment.adminFeeRate || '1.0000',
          adminFeeBaseAmount: (-absAdminFeeBase).toFixed(2),
          adminFeeAllocationAccountId: payment.adminFeeAllocationAccountId,
          sourceAccountId: payment.sourceAccountId,
          sourceAccountName: payment.sourceAccountName,
          destinationAccountId: payment.destinationAccountId,
          destinationAccountName: payment.destinationAccountName,
          termin: null,
          approvalStatus: 'REVERSAL',
          notes: `[REVERSAL_OF:#${payment.id}|${payment.number}] [REALLOCATED_TO:#${targetBooking.id}|${targetBooking.reference}] Alasan: ${reason}`.slice(0, 4000),
          attachmentName: null,
          attachmentData: null,
        })
        .returning();

      const prefix = dir === 'in' ? 'PIN' : 'POUT';
      const newNumber = `${prefix}-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const [reallocatedPayment] = await tx
        .insert(payments)
        .values({
          number: newNumber,
          direction: payment.direction,
          transactionDate: payment.transactionDate,
          partyId: targetPartyId,
          bookingId: targetBooking.id,
          description: `${payment.description} [Pindah dari ${oldBooking?.reference || 'General'}]`.slice(0, 240),
          currency: payment.currency,
          amount: absAmount.toFixed(2),
          actualRate: payment.actualRate,
          baseAmount: absBase.toFixed(2),
          originCurrency: targetExpectedCurrency,
          originRate: conversion.originRate.toFixed(4),
          originAmount: storedOriginAmount.toFixed(2),
          method: payment.method,
          accountId: payment.accountId,
          adminFee: absAdminFee.toFixed(2),
          adminFeeCurrency: payment.adminFeeCurrency || 'IDR',
          adminFeeRate: payment.adminFeeRate || '1.0000',
          adminFeeBaseAmount: absAdminFeeBase.toFixed(2),
          adminFeeAllocationAccountId: payment.adminFeeAllocationAccountId,
          sourceAccountId: payment.sourceAccountId,
          sourceAccountName: payment.sourceAccountName,
          destinationAccountId: payment.destinationAccountId,
          destinationAccountName: payment.destinationAccountName,
          termin,
          approvalStatus:
            payment.approvalStatus === 'PENDING_APPROVAL'
              ? 'PENDING_APPROVAL'
              : payment.approvalStatus === 'PENDING_DELIVERY'
                ? 'PENDING_DELIVERY'
                : payment.approvalStatus === 'SENT_TO_VENDOR'
                  ? 'SENT_TO_VENDOR'
                  : 'APPROVED',
          notes: `[REALLOCATED_FROM:#${oldBooking?.id || 0}|${oldBooking?.reference || 'General'}|${payment.number}] Alasan: ${reason}`.slice(0, 4000),
          attachmentName: payment.attachmentName,
          attachmentData: payment.attachmentData,
        })
        .returning();

      await tx
        .update(payments)
        .set({
          approvalStatus: 'VOIDED',
          notes: [
            payment.notes || '',
            `[VOIDED_BY:#${reversalPayment.id}|${revNumber}|${correctionDate}] [REALLOCATED_TO:#${targetBooking.id}|${targetBooking.reference}|${newNumber}] Alasan: ${reason}`,
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 4000),
        })
        .where(eq(payments.id, payment.id));

      const [existingTransfer] = await tx
        .select()
        .from(remittanceTransfers)
        .where(eq(remittanceTransfers.paymentId, payment.id));
      if (existingTransfer) {
        const [newTargetParty] = targetPartyId
          ? await tx.select().from(parties).where(eq(parties.id, targetPartyId))
          : [];
        await tx
          .update(remittanceTransfers)
          .set({
            paymentId: reallocatedPayment.id,
            vendorId: targetPartyId || existingTransfer.vendorId,
            vendorName: newTargetParty ? newTargetParty.name.slice(0, 180) : existingTransfer.vendorName,
            vendorBillingAddress: newTargetParty
              ? buildVendorBillingSummary(newTargetParty) || existingTransfer.vendorBillingAddress
              : existingTransfer.vendorBillingAddress,
            invoiceReference: `INV-${targetBooking.reference}`.slice(0, 120),
            notes: `${existingTransfer.notes ? `${existingTransfer.notes} · ` : ''}[Reallocated ${payment.number} → ${newNumber} (${targetBooking.reference})]`.slice(0, 4000),
          })
          .where(eq(remittanceTransfers.id, existingTransfer.id));
      }

      if (payment.bookingId) {
        await syncBookingAverageExchangeRates(tx, payment.bookingId);
      }
      await syncBookingAverageExchangeRates(tx, targetBooking.id);

      const reallocActor = getVerifiedActor(req);
      const priorPostedFees = await tx
        .select()
        .from(feeLedger)
        .where(and(eq(feeLedger.sourcePaymentId, payment.id), eq(feeLedger.status, 'POSTED')));
      const primaryFee = priorPostedFees[0] ?? null;

      const accountingReversal = await reversePaymentAccounting(tx, {
        originalPayment: payment,
        reversalPayment,
        correctionDate,
        reason: `Relokasi ke ${targetBooking.reference}: ${reason}`,
        actorUid: reallocActor.uid,
        actorEmail: reallocActor.email,
      });

      let finalReallocatedPayment = reallocatedPayment;
      let accountingRepost: {
        updatedPayment: typeof payments.$inferSelect;
        journalEntry: typeof journalEntries.$inferSelect;
        feeEntry: typeof feeLedger.$inferSelect | null;
      } | null = null;

      if (payment.journalEntryId) {
        const [payBankAcc] = await tx
          .select()
          .from(accounts)
          .where(eq(accounts.id, reallocatedPayment.accountId))
          .limit(1);
        const [freshTargetBooking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, targetBooking.id))
          .limit(1);
        if (payBankAcc && freshTargetBooking) {
          if (dir === 'in') {
            accountingRepost = await postClientPayInAccounting(tx, {
              payment: reallocatedPayment,
              booking: freshTargetBooking,
              bankAccount: payBankAcc,
              incomingFee:
                primaryFee && primaryFee.feeBearer === 'COMPANY' && Number(primaryFee.amount) > 0
                  ? {
                      amount: Number(primaryFee.amount),
                      currency: String(primaryFee.currency || 'IDR').toUpperCase() as SupportedCurrency,
                      rateToIdr: Number(primaryFee.fxRate || 1),
                      allocationAccountId: primaryFee.allocationAccountId ?? null,
                      evidenceRef: primaryFee.evidenceRef || reallocatedPayment.number,
                      evidenceFileName: primaryFee.evidenceFileName ?? null,
                      evidenceFileData: primaryFee.evidenceFileData ?? null,
                      idempotencyKey: `FEE-REALLOC-IN-${reallocatedPayment.id}`,
                      notes: `Reallocated incoming fee from ${payment.number}`,
                    }
                  : null,
              actorUid: reallocActor.uid,
              actorEmail: reallocActor.email,
            });
          } else {
            const absFee = Math.max(0, Number(primaryFee?.amount ?? payment.adminFee ?? payment.feeAmount ?? 0));
            const rawBearer = String(primaryFee?.feeBearer ?? payment.feeBearer ?? 'NONE').toUpperCase();
            const feeBearer = rawBearer === 'VENDOR' ? 'VENDOR' : rawBearer === 'COMPANY' ? 'COMPANY' : absFee > 0 ? 'COMPANY' : null;
            const feeCur = String(primaryFee?.currency ?? payment.adminFeeCurrency ?? payment.currency ?? 'IDR').toUpperCase() as SupportedCurrency;
            const feeRate =
              feeCur === 'IDR'
                ? 1
                : Number(primaryFee?.fxRate ?? payment.adminFeeRate ?? payment.actualRate ?? getDefaultManualRate(feeCur));
            accountingRepost = await postVendorPayoutAccounting(tx, {
              payment: reallocatedPayment,
              booking: freshTargetBooking,
              bankAccount: payBankAcc,
              remittanceId: existingTransfer?.remittanceId ?? null,
              adminFee:
                absFee > 0 && feeBearer
                  ? {
                      amount: absFee,
                      currency: feeCur,
                      rateToIdr: feeRate,
                      bearer: feeBearer,
                      category: (primaryFee?.feeCategory as FeeCategory | undefined) ?? (existingTransfer ? 'INTERMEDIARY' : 'BANK_WIRE'),
                      allocationAccountId: primaryFee?.allocationAccountId ?? payment.adminFeeAllocationAccountId ?? null,
                      evidenceRef: primaryFee?.evidenceRef || reallocatedPayment.number,
                      evidenceFileName: primaryFee?.evidenceFileName ?? null,
                      evidenceFileData: primaryFee?.evidenceFileData ?? null,
                      idempotencyKey: `FEE-REALLOC-OUT-${reallocatedPayment.id}`,
                      notes: `Reallocated payout admin fee from ${payment.number}`,
                    }
                  : null,
              vendorSettlementModel:
                (payment.vendorSettlementModel as VendorSettlementModel | null) ||
                (feeBearer === 'VENDOR' ? 'WITHHELD_NET_WIRE' : 'GROSS_WIRE'),
              actorUid: reallocActor.uid,
              actorEmail: reallocActor.email,
            });
          }
          finalReallocatedPayment = accountingRepost.updatedPayment;
        }
      }

      return {
        reversalPayment,
        reallocatedPayment: finalReallocatedPayment,
        targetBooking,
        accountingReversal,
        accountingRepost,
      };
    });

    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error('Reallocate payment error:', error);
    res.status(500).json({ error: 'Gagal memindahkan alokasi payment.' });
  }
});

// Safe Booking Correction: Cancel (+ auto-reverse active payments) OR Replace (+ move active payments)
apiRouter.post('/bookings/:id/correction', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const correctionActor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid booking ID.' });
    const body = req.body || {};
    const mode = body.mode === 'replace' ? 'replace' : 'cancel';
    const reason = String(body.reason || '').trim().slice(0, 500) || (mode === 'replace' ? 'Koreksi data booking dengan booking pengganti' : 'Pembatalan booking salah input');
    const requestedDate = String(body.correctionDate || '').trim();
    const correctionDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : today();

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${id})`);
      const [oldBooking] = await tx.select().from(bookings).where(eq(bookings.id, id));
      if (!oldBooking) throw new ApiHttpError(404, 'Booking tidak ditemukan.');
      if (isBookingCancelled(oldBooking)) {
        throw new ApiHttpError(409, 'Booking ini sudah berstatus Cancelled.');
      }

      const oldDetails = parseServiceDetails(oldBooking.serviceDetails);
      const oldPayments = await tx.select().from(payments).where(eq(payments.bookingId, oldBooking.id));
      const activePayments = oldPayments.filter((p) => !isPaymentVoidedOrReversal(p));

      if (mode === 'cancel') {
        const reversePayments = body.reversePayments !== false;
        const reversedList: Array<typeof payments.$inferSelect> = [];

        if (reversePayments && activePayments.length > 0) {
          // Reverse OUT payments first so IN reversal never violates payout guard
          const ordered = [
            ...activePayments.filter((p) => p.direction === 'out'),
            ...activePayments.filter((p) => p.direction !== 'out'),
          ];
          for (const p of ordered) {
            const [existingTransfer] = await tx
              .select()
              .from(remittanceTransfers)
              .where(eq(remittanceTransfers.paymentId, p.id));

            const revNumber = `REV-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
            const absAmount = Math.abs(n(p.amount));
            const absBase = Math.abs(n(p.baseAmount));
            const absOrig = p.originAmount !== null ? Math.abs(n(p.originAmount)) : null;
            const absAdminFee = Math.abs(n(p.adminFee));
            const absAdminFeeBase = Math.abs(n(p.adminFeeBaseAmount));

            const [rev] = await tx
              .insert(payments)
              .values({
                number: revNumber,
                direction: p.direction,
                transactionDate: correctionDate,
                partyId: p.partyId,
                bookingId: p.bookingId,
                description: `[BATAL BOOKING ${oldBooking.reference}] Reversal ${p.number}`.slice(0, 240),
                currency: p.currency,
                amount: (-absAmount).toFixed(2),
                actualRate: p.actualRate,
                baseAmount: (-absBase).toFixed(2),
                originCurrency: p.originCurrency,
                originRate: p.originRate,
                originAmount: absOrig !== null ? (-absOrig).toFixed(2) : null,
                method: p.method,
                accountId: p.accountId,
                adminFee: (-absAdminFee).toFixed(2),
                adminFeeCurrency: p.adminFeeCurrency || 'IDR',
                adminFeeRate: p.adminFeeRate || '1.0000',
                adminFeeBaseAmount: (-absAdminFeeBase).toFixed(2),
                adminFeeAllocationAccountId: p.adminFeeAllocationAccountId,
                sourceAccountId: p.sourceAccountId,
                sourceAccountName: p.sourceAccountName,
                destinationAccountId: p.destinationAccountId,
                destinationAccountName: p.destinationAccountName,
                termin: null,
                approvalStatus: 'REVERSAL',
                notes: `[REVERSAL_OF:#${p.id}|${p.number}${p.termin ? `|T${p.termin}` : ''}] Batal Booking ${oldBooking.reference}: ${reason}`.slice(0, 4000),
                attachmentName: null,
                attachmentData: null,
              })
              .returning();

            await tx
              .update(payments)
              .set({
                approvalStatus: 'VOIDED',
                notes: [p.notes || '', `[VOIDED_BY:#${rev.id}|${revNumber}|${correctionDate}] Batal Booking: ${reason}`]
                  .filter(Boolean)
                  .join('\n')
                  .slice(0, 4000),
              })
              .where(eq(payments.id, p.id));

            if (existingTransfer && (existingTransfer.status === 'PENDING' || existingTransfer.status === 'SUCCESS')) {
              await tx
                .update(remittanceTransfers)
                .set({
                  status: 'FAILED',
                  workflowStage: 'CANCELLED',
                  confirmedDate: null,
                  notes: `${existingTransfer.notes ? `${existingTransfer.notes} · ` : ''}[VOIDED via ${revNumber}] ${reason}`.slice(0, 4000),
                })
                .where(eq(remittanceTransfers.id, existingTransfer.id));
            }
            await reversePaymentAccounting(tx, {
              originalPayment: p,
              reversalPayment: rev,
              correctionDate,
              reason: `Batal Booking ${oldBooking.reference}: ${reason}`,
              actorUid: correctionActor.uid,
              actorEmail: correctionActor.email,
            });

            reversedList.push(rev);
          }
        } else if (!reversePayments && activePayments.length > 0) {
          throw new ApiHttpError(
            400,
            `Booking masih memiliki ${activePayments.length} pembayaran aktif. Aktifkan opsi auto-reversal payment atau pindahkan payment ke booking lain terlebih dahulu.`
          );
        }

        const nextDetails = {
          ...oldDetails,
          cancelledFromStatus: oldBooking.status || 'Confirmed',
          cancellationReason: reason,
          cancelledAt: correctionDate,
        };
        const [cancelledBooking] = await tx
          .update(bookings)
          .set({
            status: 'Cancelled',
            serviceDetails: JSON.stringify(nextDetails),
          })
          .where(eq(bookings.id, oldBooking.id))
          .returning();

        await reverseBookingRecognitionAccounting(tx, {
          booking: oldBooking,
          correctionDate,
          reason,
          actorUid: correctionActor.uid,
          actorEmail: correctionActor.email,
        });

        await syncBookingAverageExchangeRates(tx, oldBooking.id);

        return { mode: 'cancel', cancelledBooking, reversedCount: reversedList.length, replacementBooking: null, reallocatedCount: 0 };
      }

      // mode === 'replace'
      const rep = (body.replacement || {}) as Record<string, unknown>;
      const nextClientId = parsePositiveInt(rep.clientId) || oldBooking.clientId;
      const nextVendorId = parsePositiveInt(rep.vendorId) || oldBooking.vendorId;
      const nextSell = Number.isFinite(Number(rep.sell)) && Number(rep.sell) > 0 ? Number(rep.sell) : n(oldBooking.sell);
      const nextHpp = Number.isFinite(Number(rep.hpp)) && Number(rep.hpp) >= 0 ? Number(rep.hpp) : n(oldBooking.hpp);
      const nextClientCur = String(rep.clientCurrency || oldBooking.clientCurrency || oldBooking.currency || 'SAR').toUpperCase();
      const nextVendorCur = String(rep.vendorCurrency || oldBooking.vendorCurrency || oldBooking.currency || 'SAR').toUpperCase();
      const nextInvoiceDate = /^\d{4}-\d{2}-\d{2}$/.test(String(rep.invoiceDate || ''))
        ? String(rep.invoiceDate)
        : oldBooking.invoiceDate;
      const nextService = String(rep.service || oldBooking.service).trim().slice(0, 40) || oldBooking.service;
      const nextDescription = String(rep.description || oldBooking.description).trim().slice(0, 240) || oldBooking.description;

      if (!nextClientId || !nextVendorId) {
        throw new ApiHttpError(400, 'Client dan Vendor pada booking pengganti wajib dipilih.');
      }
      const [[clientRow], [vendorRow]] = await Promise.all([
        tx.select().from(parties).where(eq(parties.id, nextClientId)),
        tx.select().from(parties).where(eq(parties.id, nextVendorId)),
      ]);
      if (!clientRow || clientRow.kind !== 'client' || !vendorRow || vendorRow.kind !== 'vendor') {
        throw new ApiHttpError(400, 'Client atau Vendor pengganti tidak valid.');
      }

      const rawRef = String(rep.reference || '').trim().toUpperCase().slice(0, 40);
      const newRef = rawRef && rawRef !== oldBooking.reference
        ? rawRef
        : `${oldBooking.reference}-R${randomUUID().slice(0, 3).toUpperCase()}`.slice(0, 40);

      const mergedRepDetails = {
        ...oldDetails,
        ...(typeof rep.serviceDetails === 'object' && rep.serviceDetails !== null ? rep.serviceDetails : {}),
        replacesBookingId: oldBooking.id,
        replacesBookingRef: oldBooking.reference,
        replacementReason: reason,
      };

      const repClientRate = nextClientCur === 'IDR' ? 1 : Number(oldBooking.clientContractRate) || getDefaultManualRate(nextClientCur);
      const repVendorRate = nextVendorCur === 'IDR' ? 1 : Number(oldBooking.vendorContractRate) || getDefaultManualRate(nextVendorCur);

      const [replacementBookingInserted] = await tx
        .insert(bookings)
        .values({
          reference: newRef,
          service: nextService,
          description: nextDescription,
          clientId: nextClientId,
          vendorId: nextVendorId,
          currency: nextClientCur,
          clientCurrency: nextClientCur,
          vendorCurrency: nextVendorCur,
          sell: nextSell.toFixed(2),
          hpp: nextHpp.toFixed(2),
          serviceDetails: JSON.stringify(mergedRepDetails),
          invoiceDate: nextInvoiceDate,
          status: 'Confirmed',
          clientContractRate: toDbRate6(repClientRate),
          vendorContractRate: toDbRate6(repVendorRate),
          rateLockedAt: new Date(),
        })
        .returning();

      await postBookingRecognitionAccounting(tx, {
        booking: replacementBookingInserted,
        actorUid: correctionActor.uid,
        actorEmail: correctionActor.email,
      });
      const [replacementBooking] = await tx.select().from(bookings).where(eq(bookings.id, replacementBookingInserted.id));

      const reallocatePayments = body.reallocatePayments !== false;
      let reallocatedCount = 0;

      if (reallocatePayments && activePayments.length > 0) {
        // Move IN payments first so payout guard on replacement booking sees approved IN
        const ordered = [
          ...activePayments.filter((p) => p.direction === 'in'),
          ...activePayments.filter((p) => p.direction !== 'in'),
        ];

        const targetPaymentsAcc: Array<typeof payments.$inferSelect> = [];
        for (const p of ordered) {
          if (isClientRefundPayment(p)) {
            throw new ApiHttpError(
              400,
              `Booking pengganti: refund client (${p.number}) tidak dapat direlokasi otomatis. Void refund terlebih dahulu sebelum mengganti booking.`
            );
          }
          const dir = p.direction === 'out' ? 'out' : 'in';
          const targetPartyId = dir === 'in' ? nextClientId : nextVendorId;
          const absAmount = Math.abs(n(p.amount));
          const payRate = Math.abs(n(p.actualRate)) || 1;
          const absBase = Math.abs(n(p.baseAmount));
          const targetExpectedCurrency = dir === 'in' ? nextClientCur : nextVendorCur;
          const targetBill = dir === 'in' ? nextSell : nextHpp;

          if (dir === 'out') {
            const guard = evaluateVendorPayoutGuard({
              bookingPayments: targetPaymentsAcc,
              sellCurrency: nextClientCur,
              costCurrency: nextVendorCur,
              payoutAmount: absAmount,
              payoutRate: payRate,
              payoutCurrency: p.currency,
            });
            if (!guard.allowed && guard.reason) {
              throw new ApiHttpError(400, `Booking pengganti: ${guard.reason}`);
            }
          }

          const targetSideExisting = targetPaymentsAcc.filter((x) => x.direction === dir);
          const progress = computeBookingSideProgress(replacementBooking, targetSideExisting, dir);
          const fallbackOriginRate = resolveBookingOriginRate(replacementBooking, dir);
          const effectiveOriginRate =
            targetExpectedCurrency === 'IDR'
              ? 1
              : p.currency.toUpperCase() === targetExpectedCurrency
                ? payRate
                : fallbackOriginRate;

          const conversion = convertPaymentToOriginCurrency(
            {
              direction: dir,
              currency: p.currency,
              amount: absAmount,
              actualRate: payRate,
              baseAmount: absBase,
              originCurrency: targetExpectedCurrency,
              originRate: effectiveOriginRate,
            },
            targetExpectedCurrency,
            effectiveOriginRate,
            targetBill
          );

          const tolerance = p.currency.toUpperCase() === targetExpectedCurrency ? 0.001 : 0.05;
          if (progress.paidOriginal + conversion.convertedAmount > targetBill + tolerance) {
            throw new ApiHttpError(
              400,
              `Total payment ${dir === 'in' ? 'Pay In' : 'Pay Out'} melebihi nilai kontrak booking pengganti (${targetExpectedCurrency} ${targetBill.toLocaleString('en-US')}).`
            );
          }

          const storedOriginAmount =
            p.currency.toUpperCase() === targetExpectedCurrency
              ? conversion.convertedAmount
              : Math.min(conversion.convertedAmount, Math.max(0, Math.round((targetBill - progress.paidOriginal) * 100) / 100));

          const termin = targetSideExisting.reduce((m, x) => Math.max(m, x.termin || 0), 0) + 1;
          const revNumber = `REV-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
          const absOrigOld = p.originAmount !== null ? Math.abs(n(p.originAmount)) : null;

          const [rev] = await tx
            .insert(payments)
            .values({
              number: revNumber,
              direction: p.direction,
              transactionDate: correctionDate,
              partyId: p.partyId,
              bookingId: oldBooking.id,
              description: `[PINDAH → ${replacementBooking.reference}] ${p.number}`.slice(0, 240),
              currency: p.currency,
              amount: (-absAmount).toFixed(2),
              actualRate: p.actualRate,
              baseAmount: (-absBase).toFixed(2),
              originCurrency: p.originCurrency,
              originRate: p.originRate,
              originAmount: absOrigOld !== null ? (-absOrigOld).toFixed(2) : null,
              method: p.method,
              accountId: p.accountId,
              termin: null,
              approvalStatus: 'REVERSAL',
              notes: `[REVERSAL_OF:#${p.id}|${p.number}] [REALLOCATED_TO:#${replacementBooking.id}|${replacementBooking.reference}] ${reason}`.slice(0, 4000),
              attachmentName: null,
              attachmentData: null,
            })
            .returning();

          const prefix = dir === 'in' ? 'PIN' : 'POUT';
          const newPayNum = `${prefix}-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
          const [newPay] = await tx
            .insert(payments)
            .values({
              number: newPayNum,
              direction: p.direction,
              transactionDate: p.transactionDate,
              partyId: targetPartyId,
              bookingId: replacementBooking.id,
              description: `${p.description} [Pindah dari ${oldBooking.reference}]`.slice(0, 240),
              currency: p.currency,
              amount: absAmount.toFixed(2),
              actualRate: p.actualRate,
              baseAmount: absBase.toFixed(2),
              originCurrency: targetExpectedCurrency,
              originRate: conversion.originRate.toFixed(4),
              originAmount: storedOriginAmount.toFixed(2),
              method: p.method,
              accountId: p.accountId,
              termin,
              approvalStatus:
                p.approvalStatus === 'PENDING_APPROVAL'
                  ? 'PENDING_APPROVAL'
                  : p.approvalStatus === 'PENDING_DELIVERY'
                    ? 'PENDING_DELIVERY'
                    : p.approvalStatus === 'SENT_TO_VENDOR'
                      ? 'SENT_TO_VENDOR'
                      : 'APPROVED',
              notes: `[REALLOCATED_FROM:#${oldBooking.id}|${oldBooking.reference}|${p.number}] ${reason}`.slice(0, 4000),
              attachmentName: p.attachmentName,
              attachmentData: p.attachmentData,
            })
            .returning();

          await tx
            .update(payments)
            .set({
              approvalStatus: 'VOIDED',
              notes: [
                p.notes || '',
                `[VOIDED_BY:#${rev.id}|${revNumber}|${correctionDate}] [REALLOCATED_TO:#${replacementBooking.id}|${replacementBooking.reference}|${newPayNum}]`,
              ]
                .filter(Boolean)
                .join('\n')
                .slice(0, 4000),
            })
            .where(eq(payments.id, p.id));

          const [leg] = await tx.select().from(remittanceTransfers).where(eq(remittanceTransfers.paymentId, p.id));
          if (leg) {
            await tx
              .update(remittanceTransfers)
              .set({
                paymentId: newPay.id,
                invoiceReference: `INV-${replacementBooking.reference}`.slice(0, 120),
                notes: `${leg.notes ? `${leg.notes} · ` : ''}[Moved ${p.number} → ${newPayNum} (${replacementBooking.reference})]`.slice(0, 4000),
              })
              .where(eq(remittanceTransfers.id, leg.id));
          }

          await reversePaymentAccounting(tx, {
            originalPayment: p,
            reversalPayment: rev,
            correctionDate,
            reason: `Relokasi ke ${replacementBooking.reference}: ${reason}`,
            actorUid: correctionActor.uid,
            actorEmail: correctionActor.email,
          });

          const [payBankAcc] = await tx.select().from(accounts).where(eq(accounts.id, newPay.accountId)).limit(1);
          let finalNewPay = newPay;
          if (payBankAcc) {
            if (dir === 'in') {
              const postedIn = await postClientPayInAccounting(tx, {
                payment: newPay,
                booking: replacementBooking,
                bankAccount: payBankAcc,
                actorUid: correctionActor.uid,
                actorEmail: correctionActor.email,
              });
              finalNewPay = postedIn.updatedPayment;
            } else {
              const postedOut = await postVendorPayoutAccounting(tx, {
                payment: newPay,
                booking: replacementBooking,
                bankAccount: payBankAcc,
                remittanceId: leg?.remittanceId ?? null,
                actorUid: correctionActor.uid,
                actorEmail: correctionActor.email,
              });
              finalNewPay = postedOut.updatedPayment;
            }
          }

          targetPaymentsAcc.push(finalNewPay);
          reallocatedCount++;
        }
      }

      const [cancelledBooking] = await tx
        .update(bookings)
        .set({
          status: 'Cancelled',
          serviceDetails: JSON.stringify({
            ...oldDetails,
            cancelledFromStatus: oldBooking.status || 'Confirmed',
            cancellationReason: reason,
            replacedByBookingId: replacementBooking.id,
            replacedByBookingRef: replacementBooking.reference,
            cancelledAt: correctionDate,
          }),
        })
        .where(eq(bookings.id, oldBooking.id))
        .returning();

      await reverseBookingRecognitionAccounting(tx, {
        booking: oldBooking,
        correctionDate,
        reason: `Digantikan oleh ${replacementBooking.reference}: ${reason}`,
        actorUid: correctionActor.uid,
        actorEmail: correctionActor.email,
      });

      await syncBookingAverageExchangeRates(tx, oldBooking.id);
      await syncBookingAverageExchangeRates(tx, replacementBooking.id);

      return { mode: 'replace', cancelledBooking, replacementBooking, reallocatedCount, reversedCount: reallocatedCount };
    });

    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AccountingServiceError) return res.status(error.status).json({ error: error.message, code: error.code });
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error('Booking correction error:', error);
    res.status(500).json({ error: 'Gagal memproses koreksi booking.' });
  }
});

apiRouter.get('/payments/:id/attachment', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid payment ID.' });
    const [item] = await getAttachment(id);
    if (!item?.data) return res.status(404).json({ error: 'Attachment not found' });
    const match = item.data.match(/^data:(application\/pdf|image\/(?:png|jpeg|webp));base64,([\s\S]*)$/);
    if (!match) return res.status(400).json({ error: 'Invalid attachment' });
    const buf = Buffer.from(match[2], 'base64');
    res.setHeader('Content-Type', match[1]);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${(item.name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_')}"`
    );
    res.send(buf);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to fetch attachment' });
  }
});

// Parties (CRM)
function partyValuesOf(b: Record<string, unknown>) {
  const text = (v: unknown, max: number) => (String(v ?? '').trim() ? String(v).trim().slice(0, max) : null);
  return {
    name: String(b.name ?? '').trim().slice(0, 180),
    kind: String(b.kind ?? ''),
    code: String(b.code ?? '').trim().slice(0, 30),
    status: b.status === 'Inactive' ? 'Inactive' : 'Active',
    email: text(b.email, 180),
    phone: text(b.phone, 40),
    address: text(b.address, 240),
    city: text(b.city, 100),
    country: text(b.country, 100),
    website: text(b.website, 180),
    taxNumber: text(b.taxNumber, 60),
    picName: text(b.picName, 140),
    picRole: text(b.picRole, 100),
    picPhone: text(b.picPhone, 40),
    picEmail: text(b.picEmail, 180),
    billingAddress: text(b.billingAddress, 240),
    paymentTerms:
      Number.isFinite(Number(b.paymentTerms)) && Number(b.paymentTerms) >= 0
        ? Math.floor(Number(b.paymentTerms))
        : 30,
    preferredCurrency: ['IDR', 'SAR', 'USD'].includes(String(b.preferredCurrency))
      ? String(b.preferredCurrency)
      : 'SAR',
    bankName: text(b.bankName, 120),
    bankAccountName: text(b.bankAccountName, 140),
    bankAccountNumber: text(b.bankAccountNumber, 60),
  };
}

apiRouter.post('/parties', async (req, res) => {
  try {
    await ensureSeed();
    const values = partyValuesOf(req.body);
    if (!values.name || !values.code || !['client', 'vendor'].includes(values.kind)) {
      return res.status(400).json({ error: 'Company name, code, and type are required.' });
    }
    const [item] = await db.insert(parties).values(values).returning();
    res.status(201).json({ party: item });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not save the record. Check that the code is unique.' });
  }
});

apiRouter.patch('/parties', async (req, res) => {
  try {
    await ensureSeed();
    const values = partyValuesOf(req.body || {});
    const id = parsePositiveInt(req.body?.id);
    if (!id || !values.name || !values.code || !['client', 'vendor'].includes(values.kind)) {
      return res.status(400).json({ error: 'Valid ID, company name, code, and type are required.' });
    }
    const [item] = await db.update(parties).set(values).where(eq(parties.id, id)).returning();
    if (!item) return res.status(404).json({ error: 'Record not found.' });
    res.json({ party: item });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not save the record. Check that the code is unique.' });
  }
});

// Accounts
apiRouter.post('/accounts', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const b = req.body || {};
    const openingBalance = b.openingBalance === undefined || b.openingBalance === '' ? 0 : Number(b.openingBalance);
    const hasNativeInput = b.nativeOpeningBalance !== undefined && b.nativeOpeningBalance !== null && b.nativeOpeningBalance !== '';
    const nativeOpening = hasNativeInput ? Number(b.nativeOpeningBalance) : b.currency === 'IDR' ? openingBalance : 0;
    if (
      !String(b.code || '').trim() ||
      !String(b.name || '').trim() ||
      !['ASSET', 'INCOME', 'EXPENSE', 'LIABILITY', 'EQUITY'].includes(b.type) ||
      !['IDR', 'SAR', 'USD'].includes(b.currency) ||
      !Number.isFinite(openingBalance) ||
      !Number.isFinite(nativeOpening)
    ) {
      return res.status(400).json({ error: 'Complete the account details with valid numeric values.' });
    }
    const values = {
      code: String(b.code).trim().slice(0, 20),
      name: String(b.name).trim().slice(0, 120),
      type: b.type,
      currency: b.currency,
      openingBalance: openingBalance.toFixed(2),
      idrOpeningBalance: openingBalance.toFixed(2),
      nativeOpeningBalance: nativeOpening.toFixed(4),
    };
    const item = await db.transaction(async (tx) => {
      const [created] = await tx.insert(accounts).values(values).returning();
      if (values.code !== '3100') {
        await syncOpeningBalanceEquityAccount(tx);
      }
      return created;
    });
    res.status(201).json({ account: item });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not save account. Check that the code is unique.' });
  }
});

apiRouter.patch('/accounts', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const b = req.body || {};
    const id = parsePositiveInt(b.id);
    const openingBalance = b.openingBalance === undefined || b.openingBalance === '' ? 0 : Number(b.openingBalance);
    const hasNativeInput = b.nativeOpeningBalance !== undefined && b.nativeOpeningBalance !== null && b.nativeOpeningBalance !== '';
    const parsedNative = hasNativeInput ? Number(b.nativeOpeningBalance) : NaN;
    if (
      !id ||
      !String(b.code || '').trim() ||
      !String(b.name || '').trim() ||
      !['ASSET', 'INCOME', 'EXPENSE', 'LIABILITY', 'EQUITY'].includes(b.type) ||
      !['IDR', 'SAR', 'USD'].includes(b.currency) ||
      !Number.isFinite(openingBalance) ||
      (hasNativeInput && !Number.isFinite(parsedNative))
    ) {
      return res.status(400).json({ error: 'Complete the account details with valid numeric values.' });
    }
    const nextCode = String(b.code).trim().slice(0, 20);
    const item = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(accounts).where(eq(accounts.id, id)).limit(1);
      if (!existing) return null;
      if (existing.code === '3100' && nextCode !== '3100') {
        throw new ApiHttpError(400, 'System control account 3100 code cannot be changed.');
      }
      const values = {
        code: nextCode,
        name: String(b.name).trim().slice(0, 120),
        type: b.type,
        currency: b.currency,
        openingBalance: openingBalance.toFixed(2),
        idrOpeningBalance: openingBalance.toFixed(2),
        ...(hasNativeInput
          ? { nativeOpeningBalance: parsedNative.toFixed(4) }
          : b.currency === 'IDR'
            ? { nativeOpeningBalance: openingBalance.toFixed(4) }
            : {}),
      };
      const [updated] = await tx.update(accounts).set(values).where(eq(accounts.id, id)).returning();
      if (updated && values.code !== '3100') {
        await syncOpeningBalanceEquityAccount(tx);
      }
      return updated ?? null;
    });
    if (!item) return res.status(404).json({ error: 'Account not found.' });
    res.json({ account: item });
  } catch (error) {
    if (error instanceof ApiHttpError) return res.status(error.status).json({ error: error.message });
    console.error(error);
    res.status(400).json({ error: 'Could not save account. Check that the code is unique.' });
  }
});

// Remittances
function remitValuesOf(b: Record<string, unknown>) {
  const text = (v: unknown, max: number) => (String(v ?? '').trim() ? String(v).trim().slice(0, max) : null);
  const rate = Number(b.defaultRate);
  const minAdmin = b.minAdminFee === undefined || b.minAdminFee === null || b.minAdminFee === '' ? 0 : Number(b.minAdminFee);
  const minSar =
    b.minExchangeAmountSar === undefined || b.minExchangeAmountSar === null || b.minExchangeAmountSar === ''
      ? 0
      : Number(b.minExchangeAmountSar);
  const adminFeeCur = ['IDR', 'SAR', 'USD'].includes(String(b.adminFeeCurrency || 'IDR').toUpperCase())
    ? String(b.adminFeeCurrency || 'IDR').toUpperCase()
    : 'IDR';
  return {
    name: String(b.name ?? '').trim().slice(0, 180),
    code: String(b.code ?? '').trim().slice(0, 30),
    status: b.status === 'Inactive' ? 'Inactive' : 'Active',
    email: text(b.email, 180),
    phone: text(b.phone, 40),
    address: text(b.address, 240),
    city: text(b.city, 100),
    country: text(b.country, 100),
    picName: text(b.picName, 140),
    picRole: text(b.picRole, 100),
    picPhone: text(b.picPhone, 40),
    picEmail: text(b.picEmail, 180),
    bankName: text(b.bankName, 120),
    bankAccountName: text(b.bankAccountName, 140),
    bankAccountNumber: text(b.bankAccountNumber, 60),
    defaultRate: Number.isFinite(rate) && rate > 0 ? rate.toFixed(4) : null,
    minAdminFee: Number.isFinite(minAdmin) && minAdmin >= 0 ? minAdmin.toFixed(2) : '0.00',
    adminFeeCurrency: adminFeeCur,
    minExchangeAmountSar: Number.isFinite(minSar) && minSar >= 0 ? minSar.toFixed(2) : '0.00',
    feeNote: text(b.feeNote, 240),
  };
}

apiRouter.post('/remittances', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const values = remitValuesOf(req.body);
    if (!values.name || !values.code) {
      return res.status(400).json({ error: 'Company name and code are required.' });
    }
    const [item] = await db.insert(remittances).values(values).returning();
    res.status(201).json({ remittance: item });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not save. Check that the code is unique.' });
  }
});

apiRouter.patch('/remittances', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const values = remitValuesOf(req.body || {});
    const id = parsePositiveInt(req.body?.id);
    if (!id || !values.name || !values.code) {
      return res.status(400).json({ error: 'Valid ID, company name, and code are required.' });
    }
    const [item] = await db.update(remittances).set(values).where(eq(remittances.id, id)).returning();
    if (!item) return res.status(404).json({ error: 'Record not found.' });
    res.json({ remittance: item });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not save. Check that the code is unique.' });
  }
});

// Transfers
const TRANSFER_STATUSES = ['PENDING', 'SUCCESS', 'FAILED'];

apiRouter.post('/transfers', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const b = req.body || {};
    const paymentId = parsePositiveInt(b.paymentId);
    const remittanceId = parsePositiveInt(b.remittanceId);
    const status = TRANSFER_STATUSES.includes(b.status) ? b.status : 'PENDING';
    if (!paymentId || !remittanceId) {
      return res.status(400).json({ error: 'Payment and remittance are required.' });
    }
    const leg = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7303, ${paymentId})`);
      const [[payment], [remit], [existing]] = await Promise.all([
        tx.select().from(payments).where(eq(payments.id, paymentId)),
        tx.select().from(remittances).where(eq(remittances.id, remittanceId)),
        tx.select().from(remittanceTransfers).where(eq(remittanceTransfers.paymentId, paymentId)),
      ]);
      if (!payment || payment.direction !== 'out') {
        throw new ApiHttpError(400, 'Only Pay Out transactions can have a delivery leg.');
      }
      if (!remit || remit.status !== 'Active') {
        throw new ApiHttpError(400, 'Choose an active remittance company.');
      }
      if (existing) {
        throw new ApiHttpError(400, 'This payment already has a delivery leg.');
      }
      const [[party], [linkedBooking]] = await Promise.all([
        tx.select().from(parties).where(eq(parties.id, payment.partyId)),
        payment.bookingId ? tx.select().from(bookings).where(eq(bookings.id, payment.bookingId)) : Promise.resolve([]),
      ]);
      const requestedSar =
        Number(b.requestedSarAmount) > 0
          ? Number(b.requestedSarAmount)
          : payment.currency === 'SAR'
            ? Math.abs(n(payment.amount))
            : Math.abs(n(payment.originAmount));
      const [created] = await tx
        .insert(remittanceTransfers)
        .values({
          paymentId,
          remittanceId,
          status,
          workflowStage: status === 'SUCCESS' ? 'DELIVERED_TO_VENDOR' : status === 'FAILED' ? 'FAILED' : 'PAID_TO_REMITTANCE',
          requestedSarAmount: requestedSar > 0 ? requestedSar.toFixed(2) : null,
          exchangeRate: payment.actualRate,
          adminFeeBaseIdr: n(payment.adminFeeBaseAmount).toFixed(2),
          vendorId: payment.partyId,
          vendorName: party?.name?.slice(0, 180) || null,
          vendorBillingAddress:
            (b.vendorBillingAddress ? String(b.vendorBillingAddress).trim() : buildVendorBillingSummary(party)) || null,
          invoiceReference:
            (b.invoiceReference
              ? String(b.invoiceReference).trim()
              : linkedBooking?.reference
                ? `INV-${linkedBooking.reference}`
                : null)?.slice(0, 120) || null,
          deliveryNote: b.deliveryNote ? String(b.deliveryNote).trim().slice(0, 2000) : null,
          recipientName: b.recipientName ? String(b.recipientName).trim().slice(0, 140) : null,
          sentDate: /^\d{4}-\d{2}-\d{2}$/.test(String(b.sentDate || '')) ? b.sentDate : today(),
          confirmedDate: status === 'SUCCESS' ? today() : null,
          notes: b.notes ? String(b.notes).slice(0, 4000) : null,
        })
        .returning();
      if (status === 'SUCCESS' && !isRemittanceAdminFeePayment(payment)) {
        await tx
          .update(payments)
          .set({ approvalStatus: 'SENT_TO_VENDOR' })
          .where(eq(payments.id, paymentId));
        if (payment.bookingId) {
          const transferActor = getVerifiedActor(req);
          await postRemittanceClearingDeliveryAccounting(tx, {
            payment,
            booking: linkedBooking ?? null,
            deliveryDate: today(),
            actorUid: transferActor.uid,
            actorEmail: transferActor.email,
          });
          await syncBookingAverageExchangeRates(tx, payment.bookingId);
        }
      }
      return created;
    });
    res.status(201).json({ transfer: leg });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof ApiHttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: 'Unable to save delivery leg.' });
  }
});

apiRouter.patch('/transfers', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const b = req.body || {};
    const id = parsePositiveInt(b.id);
    const status = String(b.status || '');
    if (!id || !TRANSFER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Delivery leg and status are required.' });
    }
    const confirmedDateInput = /^\d{4}-\d{2}-\d{2}$/.test(String(b.confirmedDate || ''))
      ? String(b.confirmedDate)
      : today();
    const recipientNameInput = b.recipientName ? String(b.recipientName).trim().slice(0, 140) : '';

    const updated = await db.transaction(async (tx) => {
      const [leg] = await tx.select().from(remittanceTransfers).where(eq(remittanceTransfers.id, id));
      if (!leg) throw new ApiHttpError(404, 'Delivery leg not found.');
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7303, ${leg.paymentId})`);
      if (leg.status === 'SUCCESS') {
        throw new ApiHttpError(400, 'A successful delivery is final and cannot change.');
      }
      if (leg.status === 'PENDING' && status === 'PENDING') {
        return leg;
      }

      const [linkedPayment] = await tx.select().from(payments).where(eq(payments.id, leg.paymentId));
      if (linkedPayment?.bookingId) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${linkedPayment.bookingId})`);
      }

      const nextStage =
        status === 'SUCCESS'
          ? 'DELIVERED_TO_VENDOR'
          : status === 'FAILED'
            ? 'FAILED'
            : 'PAID_TO_REMITTANCE';

      const confirmAuditText =
        status === 'SUCCESS'
          ? `Cash Riyal diserahkan ke ${leg.vendorName || 'Vendor'}${recipientNameInput ? ` (Penerima: ${recipientNameInput})` : ''}${leg.invoiceReference ? ` · Note: ${leg.invoiceReference}` : ''}`
          : '';

      const nextNotes =
        b.notes !== undefined
          ? (b.notes ? String(b.notes).slice(0, 4000) : null)
          : status === 'SUCCESS'
            ? [leg.notes, confirmAuditText].filter(Boolean).join(' · ').slice(0, 4000)
            : leg.notes;

      const [saved] = await tx
        .update(remittanceTransfers)
        .set({
          status,
          workflowStage: nextStage,
          confirmedDate: status === 'SUCCESS' ? confirmedDateInput : null,
          recipientName: recipientNameInput || leg.recipientName || null,
          deliveryNote:
            b.deliveryNote !== undefined
              ? (b.deliveryNote ? String(b.deliveryNote).trim().slice(0, 2000) : null)
              : leg.deliveryNote,
          vendorBillingAddress:
            b.vendorBillingAddress !== undefined
              ? (b.vendorBillingAddress ? String(b.vendorBillingAddress).trim().slice(0, 1000) : null)
              : leg.vendorBillingAddress,
          notes: nextNotes,
        })
        .where(eq(remittanceTransfers.id, id))
        .returning();

      if (status === 'SUCCESS' && linkedPayment) {
        const isAdminOnlyRow = isRemittanceAdminFeePayment(linkedPayment);
        if (!isAdminOnlyRow) {
          const deliveryTag = `[REMITTANCE_DELIVERED|REF:${leg.invoiceReference || 'Booking'}|VENDOR:${leg.vendorName || 'Vendor'}${leg.requestedSarAmount ? `|SAR:${leg.requestedSarAmount}` : ''}${recipientNameInput ? `|PENERIMA:${recipientNameInput}` : ''}]`;
          const mergedPayNotes = [linkedPayment.notes, deliveryTag].filter(Boolean).join('\n').slice(0, 4000);
          await tx
            .update(payments)
            .set({
              approvalStatus: 'SENT_TO_VENDOR',
              notes: mergedPayNotes,
            })
            .where(eq(payments.id, leg.paymentId));

          // Sync any companion POUT-ADM-* leg attached to this payout
          const companionAdminPays = await tx
            .select()
            .from(payments)
            .where(
              and(
                eq(payments.direction, 'out'),
                eq(payments.partyId, linkedPayment.partyId),
                sql`${payments.notes} LIKE ${`%PARENT:${linkedPayment.number}%`}`
              )
            );
          for (const admPay of companionAdminPays) {
            await tx
              .update(remittanceTransfers)
              .set({
                status: 'SUCCESS',
                workflowStage: 'DELIVERED_TO_VENDOR',
                confirmedDate: confirmedDateInput,
              })
              .where(
                and(
                  eq(remittanceTransfers.paymentId, admPay.id),
                  eq(remittanceTransfers.status, 'PENDING')
                )
              );
          }

          if (linkedPayment.bookingId) {
            const [linkedBk] = await tx.select().from(bookings).where(eq(bookings.id, linkedPayment.bookingId)).limit(1);
            const transferActor = getVerifiedActor(req);
            await postRemittanceClearingDeliveryAccounting(tx, {
              payment: linkedPayment,
              booking: linkedBk ?? null,
              deliveryDate: confirmedDateInput,
              actorUid: transferActor.uid,
              actorEmail: transferActor.email,
            });
            await syncBookingAverageExchangeRates(tx, linkedPayment.bookingId);
          }
        }
      }
      return saved;
    });
    res.json({ transfer: updated });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof ApiHttpError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: 'Unable to update delivery leg.' });
  }
});

// Settings
apiRouter.get('/settings', async (_req, res) => {
  try {
    res.json({ settings: await getSettings({ assetMode: 'url' }) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to load settings.' });
  }
});

apiRouter.get('/settings/asset/:kind', (req, res) => {
  const kind = String(req.params.kind || '').toLowerCase() as BrandingAssetKind;
  return void sendBrandingAssetResponse(req, res, kind, false);
});

apiRouter.post('/settings', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const b = req.body;
    const patch: {
      visaProducts?: string[];
      fullGroup?: number;
      chargeSeat?: number;
      hppVisaOnly?: number;
      companyProfile?: CompanyProfile;
      documentDesign?: DocumentDesignSettings;
      hotelMaster?: HotelMasterItem[];
    } = {};

    if (b.visaProducts !== undefined) {
      if (!Array.isArray(b.visaProducts) || !b.visaProducts.length || b.visaProducts.length > 12) {
        return res.status(400).json({ error: 'Provide 1–12 visa products.' });
      }
      const cleaned = b.visaProducts.map((x: unknown) => String(x ?? '').trim().slice(0, 60)).filter(Boolean);
      if (!cleaned.length || new Set(cleaned).size !== cleaned.length) {
        return res.status(400).json({ error: 'Product names must be unique and non-empty.' });
      }
      patch.visaProducts = cleaned;
    }
    if (b.fullGroup !== undefined) {
      const v = Math.floor(Number(b.fullGroup));
      if (!Number.isFinite(v) || v < 1 || v > 500) {
        return res.status(400).json({ error: 'Full group must be 1–500 pax.' });
      }
      patch.fullGroup = v;
    }
    if (b.chargeSeat !== undefined) {
      const v = Number(b.chargeSeat);
      if (!Number.isFinite(v) || v < 0 || v > 1000000000) {
        return res.status(400).json({ error: 'Charge seat must be a valid amount.' });
      }
      patch.chargeSeat = v;
    }
    if (b.hppVisaOnly !== undefined) {
      const v = Number(b.hppVisaOnly);
      if (!Number.isFinite(v) || v < 0 || v > 1000000000) {
        return res.status(400).json({ error: 'HPP Visa Only must be a valid amount.' });
      }
      patch.hppVisaOnly = v;
    }
    if (b.companyProfile !== undefined) {
      if (!b.companyProfile || typeof b.companyProfile !== 'object' || Array.isArray(b.companyProfile)) {
        return res.status(400).json({ error: 'Provide a valid company profile.' });
      }
      const limits: Record<keyof CompanyProfile, number> = {
        companyName: 180,
        legalName: 180,
        registrationNumber: 100,
        taxNumber: 100,
        email: 180,
        phone: 80,
        fax: 40,
        website: 180,
        address: 400,
        city: 100,
        country: 100,
        postalCode: 24,
        bankName: 120,
        bankAccountName: 180,
        bankAccountNumber: 80,
        iban: 80,
        invoiceFooter: 500,
        productDetail: 800,
        termsText: 2000,
        importantNotice: 240,
        logoData: 4_000_000,
        faviconData: 2_000_000,
        stampData: 4_000_000,
        signatureData: 4_000_000,
        signerName: 180,
        signerRole: 180,
      };
      const rawProfile = b.companyProfile as Record<string, unknown>;
      const imageFieldKinds: Record<string, BrandingAssetKind> = {
        logoData: 'logo',
        faviconData: 'favicon',
        stampData: 'stamp',
        signatureData: 'signature',
      };
      for (const [imgKey, kind] of Object.entries(imageFieldKinds)) {
        const rawVal = String(rawProfile[imgKey] ?? '').trim();
        if (
          rawVal &&
          !isBrandingAssetRef(rawVal, kind) &&
          !sanitizeSafeImageDataUrl(rawVal, limits[imgKey as keyof CompanyProfile])
        ) {
          return res.status(400).json({
            error: `Format atau ukuran gambar "${imgKey}" tidak valid. Gunakan PNG, JPG, WEBP, atau ICO.`,
          });
        }
      }
      const cleaned = Object.fromEntries(
        Object.entries(limits).map(([key, max]) => {
          const kind = imageFieldKinds[key];
          if (kind) {
            const rawVal = String(rawProfile[key] ?? '').trim();
            return [key, isBrandingAssetRef(rawVal, kind) ? rawVal : sanitizeSafeImageDataUrl(rawVal, max)];
          }
          return [key, String(rawProfile[key] ?? '').trim().slice(0, max)];
        })
      ) as CompanyProfile;
      if (!cleaned.companyName) {
        return res.status(400).json({ error: 'Company display name is required.' });
      }
      patch.companyProfile = cleaned;
    }
    if (b.documentDesign !== undefined) {
      if (!b.documentDesign || typeof b.documentDesign !== 'object' || Array.isArray(b.documentDesign)) {
        return res.status(400).json({ error: 'Provide valid document design settings.' });
      }
      patch.documentDesign = normalizeDocumentDesign(b.documentDesign as Record<string, unknown>);
    }
    if (b.hotelMaster !== undefined) {
      if (!Array.isArray(b.hotelMaster) || b.hotelMaster.length > 500) {
        return res.status(400).json({ error: 'Provide up to 500 valid hotel master entries.' });
      }
      const cleanedHotels = sanitizeHotelMasterList(b.hotelMaster);
      if (!cleanedHotels.length) {
        return res.status(400).json({ error: 'Provide at least 1 valid hotel entry with a non-empty name.' });
      }
      patch.hotelMaster = cleanedHotels;
    }
    const savedSettings = await saveSettings(patch, { assetMode: 'url' });
    const actor = getVerifiedActor(req);
    const modifiedKeys = Object.keys(patch);
    if (modifiedKeys.length > 0) {
      try {
        await db.insert(accountingAuditLogs).values({
          entityType: 'SYSTEM_SETTINGS',
          entityId: null,
          action: 'LEGACY_SETTINGS_UPDATED',
          actorUid: actor.uid,
          actorEmail: actor.email,
          beforeJson: null,
          afterJson: JSON.stringify({ modifiedKeys }),
          reason: `Updated settings: ${modifiedKeys.join(', ')}`,
        });
      } catch {
        // Non-blocking audit log fallback to structured log below
      }
      logSecurityEvent({
        level: 'info',
        event: 'company_settings_updated',
        requestId: extractRequestId(req.headers),
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        method: req.method,
        path: req.originalUrl || req.path,
        statusCode: 200,
        detail: { modifiedKeys: modifiedKeys.join(',') },
      });
    }
    res.json({ settings: savedSettings });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to save settings.' });
  }
});

// Download full database backup JSON before reset
apiRouter.get('/settings/backup', requireRole('admin'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const backup = await getCompanyFullBackup();
    logSecurityEvent({
      event: 'company_backup_downloaded',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      detail: { backupVersion: backup.backupVersion },
    });
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="tamima-backup-${dateStr}.json"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(JSON.stringify(backup, null, 2));
  } catch (error) {
    logSecurityEvent({
      level: 'error',
      event: 'company_backup_failed',
      requestId: extractRequestId(req.headers),
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 500,
      detail: { err: sanitizeErrorMessage(error) },
    });
    res.status(500).json({ error: 'Gagal membuat file backup database.' });
  }
});

// Read-only full backup integrity & GL balance verification (admin only)
apiRouter.get('/settings/backup/verify', requireRole('admin'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const backup = await getCompanyFullBackup();
    const report = verifyBackupPayloadIntegrity(backup as unknown as Record<string, unknown>);
    const totalRows = Object.values(report.tableCounts).reduce(
      (sum, count) => sum + Number(count || 0),
      0
    );
    logSecurityEvent({
      event: 'company_backup_verified',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      detail: {
        backupVersion: backup.backupVersion,
        tableCount: backup.tableCount,
        totalRows,
        ok: report.ok,
        checksumValid: report.checksumValid,
        missingTablesCount: report.missingTables.length,
        unbalancedCount: report.unbalancedPostedJournals.length,
      },
    });
    try {
      await db.insert(accountingAuditLogs).values({
        entityType: 'SYSTEM_SETTINGS',
        entityId: null,
        action: report.ok ? 'BACKUP_VERIFIED' : 'BACKUP_VERIFY_ATTENTION',
        actorUid: actor.uid,
        actorEmail: actor.email,
        beforeJson: null,
        afterJson: JSON.stringify({
          backupVersion: backup.backupVersion,
          tableCount: backup.tableCount,
          totalRows,
          ok: report.ok,
          checksumValid: report.checksumValid,
          missingTablesCount: report.missingTables.length,
          unbalancedCount: report.unbalancedPostedJournals.length,
        }),
        reason: report.ok
          ? `Read-only backup integrity check passed (${backup.tableCount} tables, ${totalRows} rows, GL balanced)`
          : `Read-only backup integrity check flagged issues (${report.missingTables.length} missing tables, ${report.unbalancedPostedJournals.length} unbalanced posted journals)`,
      });
    } catch (auditErr) {
      console.error('Backup verify audit insert warning:', auditErr);
    }
    res.json({
      backupVersion: backup.backupVersion,
      timestamp: backup.timestamp,
      tableCount: backup.tableCount,
      checksumSha256: backup.checksumSha256,
      ...report,
    });
  } catch (error) {
    console.error('Backup verify error:', error);
    res.status(500).json({ error: 'Unable to verify backup integrity.' });
  }
});

// Set As New Company (Mulai Dari Awal)
apiRouter.post('/settings/new-company', requireRole('admin'), async (req, res) => {
  try {
    const b = req.body || {};
    const companyProfile = b.companyProfile;
    if (!companyProfile || typeof companyProfile !== 'object') {
      return res.status(400).json({ error: 'Profil perusahaan baru wajib diisi.' });
    }
    const companyName = String(companyProfile.companyName || '').trim().slice(0, 180);
    if (!companyName) {
      return res.status(400).json({ error: 'Nama Perusahaan Baru wajib diisi.' });
    }
    const confirmText = String(b.confirmText || '').trim().toUpperCase();
    if (confirmText !== 'MULAI BARU' && confirmText !== companyName.toUpperCase()) {
      return res.status(400).json({
        error: 'Konfirmasi wajib diisi. Ketik MULAI BARU atau nama perusahaan baru untuk melanjutkan.',
      });
    }

    const options: NewCompanyOptions = {
      companyProfile: {
        companyName,
        legalName: String(companyProfile.legalName || companyName).trim().slice(0, 180),
        registrationNumber: String(companyProfile.registrationNumber || '').trim().slice(0, 100),
        taxNumber: String(companyProfile.taxNumber || '').trim().slice(0, 100),
        email: String(companyProfile.email || '').trim().slice(0, 180),
        phone: String(companyProfile.phone || '').trim().slice(0, 80),
        fax: String(companyProfile.fax || '-').trim().slice(0, 40),
        website: String(companyProfile.website || '').trim().slice(0, 180),
        address: String(companyProfile.address || '').trim().slice(0, 400),
        city: String(companyProfile.city || '').trim().slice(0, 100),
        country: String(companyProfile.country || 'Indonesia').trim().slice(0, 100),
        postalCode: String(companyProfile.postalCode || '').trim().slice(0, 24),
        bankName: String(companyProfile.bankName || '').trim().slice(0, 120),
        bankAccountName: String(companyProfile.bankAccountName || '').trim().slice(0, 180),
        bankAccountNumber: String(companyProfile.bankAccountNumber || '').trim().slice(0, 80),
        iban: String(companyProfile.iban || '').trim().slice(0, 80),
        invoiceFooter: String(companyProfile.invoiceFooter || '').trim().slice(0, 500),
        productDetail: String(companyProfile.productDetail || '').trim().slice(0, 800),
        termsText: String(companyProfile.termsText || '').trim().slice(0, 2000),
        importantNotice: String(companyProfile.importantNotice || '').trim().slice(0, 240),
        logoData: isBrandingAssetRef(companyProfile.logoData, 'logo')
          ? String(companyProfile.logoData).trim()
          : sanitizeSafeImageDataUrl(companyProfile.logoData, 4_000_000),
        faviconData: isBrandingAssetRef(companyProfile.faviconData, 'favicon')
          ? String(companyProfile.faviconData).trim()
          : sanitizeSafeImageDataUrl(companyProfile.faviconData, 2_000_000),
        stampData: isBrandingAssetRef(companyProfile.stampData, 'stamp')
          ? String(companyProfile.stampData).trim()
          : sanitizeSafeImageDataUrl(companyProfile.stampData, 4_000_000),
        signatureData: isBrandingAssetRef(companyProfile.signatureData, 'signature')
          ? String(companyProfile.signatureData).trim()
          : sanitizeSafeImageDataUrl(companyProfile.signatureData, 4_000_000),
        signerName: String(companyProfile.signerName || 'Pimpinan Perusahaan').trim().slice(0, 180),
        signerRole: String(companyProfile.signerRole || 'Direktur').trim().slice(0, 180),
      },
      clearBookingsAndInvoices: b.clearBookingsAndInvoices !== false,
      clearHhrRecords: b.clearHhrRecords !== false,
      clearParties: Boolean(b.clearParties),
      resetAccountsToCleanDefault: b.resetAccountsToCleanDefault !== false,
      resetVisaDefaults: Boolean(b.resetVisaDefaults),
      actor: (getVerifiedActor(req).email || getVerifiedActor(req).uid).slice(0, 100),
    };

    const result = await setAsNewCompany(options);
    logSecurityEvent({
      level: 'warn',
      event: 'company_reset_executed',
      requestId: extractRequestId(req.headers),
      actorUid: getVerifiedActor(req).uid,
      actorEmail: getVerifiedActor(req).email,
      actorRole: getVerifiedActor(req).role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      detail: {
        clearBookingsAndInvoices: options.clearBookingsAndInvoices,
        clearHhrRecords: options.clearHhrRecords,
        clearParties: options.clearParties,
      },
    });
    res.json({
      message: `Perusahaan "${companyName}" berhasil disetel. Database siap digunakan dari awal.`,
      ...result,
    });
  } catch (error) {
    console.error('Set as new company error:', error);
    res.status(500).json({ error: 'Gagal mengatur perusahaan baru. Silakan coba lagi.' });
  }
});

// Documents
apiRouter.get('/documents', async (req, res) => {
  try {
    await ensureSeed();
    const page = Math.max(1, Math.floor(Number(req.query.page || 1)));
    const pageSize = Math.min(30, Math.max(5, Math.floor(Number(req.query.pageSize || 15))));
    const type = String(req.query.type || '').toUpperCase();
    const q = String(req.query.q || '').trim().slice(0, 120);
    const filterBookingId = req.query.bookingId ? parsePositiveInt(req.query.bookingId) : null;

    const filters = [];
    if (filterBookingId) filters.push(eq(documents.bookingId, filterBookingId));
    if ((TYPES as readonly string[]).includes(type)) filters.push(eq(documents.documentType, type));
    if (q) {
      const pattern = `%${q.replace(/[%_]/g, '\\$&')}%`;
      filters.push(
        or(
          ilike(documents.documentNumber, pattern),
          ilike(documents.title, pattern),
          ilike(documents.description, pattern)
        )!
      );
    }
    const where = filters.length ? and(...filters) : undefined;
    const [rawItems, totals] = await Promise.all([
      db
        .select({
          id: documents.id,
          documentNumber: documents.documentNumber,
          documentType: documents.documentType,
          bookingId: documents.bookingId,
          partyId: documents.partyId,
          title: documents.title,
          description: documents.description,
          issueDate: documents.issueDate,
          fileName: documents.fileName,
          mimeType: documents.mimeType,
          fileSize: documents.fileSize,
          invoiceData: sql<string | null>`CASE WHEN ${documents.invoiceData} IS NOT NULL THEN regexp_replace(${documents.invoiceData}, '"(logoData|stampData|signatureData|faviconData)"\\s*:\\s*"data:[^"]*"', '"\\1":""', 'g') ELSE NULL END`,
          createdAt: documents.createdAt,
        })
        .from(documents)
        .where(where)
        .orderBy(desc(documents.createdAt), desc(documents.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ total: count() }).from(documents).where(where),
    ]);
    const items = rawItems.map(({ invoiceData, ...rest }) => {
      let hasInvoiceData = false;
      let invoiceTotal: number | null = null;
      let invoiceCurrency: string | null = null;
      if (invoiceData) {
        hasInvoiceData = true;
        try {
          const parsed = JSON.parse(invoiceData) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            const rawTotal = parsed.total ?? parsed.totalAmount ?? parsed.amount;
            const numTotal = rawTotal !== undefined && rawTotal !== null ? Number(rawTotal) : NaN;
            if (Number.isFinite(numTotal)) invoiceTotal = numTotal;
            if (typeof parsed.currency === 'string' && parsed.currency.trim()) {
              invoiceCurrency = parsed.currency.trim();
            }
          }
        } catch {
          // ignore malformed legacy snapshot
        }
      }
      return {
        ...rest,
        invoiceData: null,
        hasInvoiceData,
        invoiceTotal,
        invoiceCurrency,
      };
    });
    res.json({ documents: items, total: Number(totals[0]?.total || 0), page, pageSize });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to load booking documents.' });
  }
});

apiRouter.get('/documents/:id', async (req, res) => {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid document ID.' });
    const [doc] = await db
      .select({
        id: documents.id,
        documentNumber: documents.documentNumber,
        documentType: documents.documentType,
        bookingId: documents.bookingId,
        partyId: documents.partyId,
        title: documents.title,
        description: documents.description,
        issueDate: documents.issueDate,
        fileName: documents.fileName,
        mimeType: documents.mimeType,
        fileSize: documents.fileSize,
        invoiceData: documents.invoiceData,
        createdAt: documents.createdAt,
      })
      .from(documents)
      .where(eq(documents.id, id))
      .limit(1);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });
    res.json({ document: doc });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to load document details.' });
  }
});

apiRouter.post('/documents', async (req, res) => {
  try {
    await ensureSeed();
    const company = (await getSettings({ assetMode: 'data' })).companyProfile;
    const resolveDocAsset = (incoming: unknown, fallbackRaw: string | undefined, kind: BrandingAssetKind) => {
      if (incoming === undefined || isBrandingAssetRef(incoming, kind)) {
        return sanitizeSafeImageDataUrl(fallbackRaw, 4_000_000);
      }
      return sanitizeSafeImageDataUrl(incoming, 4_000_000);
    };
    const body = req.body || {};
    const documentType = String(body.documentType || '').toUpperCase() as DocType;
    const bookingId = parsePositiveInt(body.bookingId);
    if (!(TYPES as readonly string[]).includes(documentType)) {
      return res.status(400).json({ error: 'Choose a valid document type.' });
    }
    if (!bookingId) {
      return res.status(400).json({ error: 'Every document must be linked to a valid booking.' });
    }

    const [booking] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
    if (!booking) {
      return res.status(400).json({ error: 'Every document must be linked to a booking.' });
    }

    const issueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.issueDate || ''))
      ? String(body.issueDate)
      : day();
    let title = String(body.title || '').trim().slice(0, 180);
    let description = body.description ? String(body.description).trim().slice(0, 4000) : null;
    let partyId: number | null = null;
    if (body.partyId !== undefined && body.partyId !== null && body.partyId !== '') {
      const parsedPartyId = parsePositiveInt(body.partyId);
      if (!parsedPartyId) {
        return res.status(400).json({ error: 'Selected client/vendor ID is invalid.' });
      }
      partyId = parsedPartyId;
    } else if (documentType === 'INVOICE' || documentType === 'CL' || documentType === 'RECEIPT' || (documentType === 'VOUCHER' && !body.fileData)) {
      partyId = booking.clientId;
    }

    let invoiceData: string | null = null;
    let fileName: string | null = null;
    let mimeType: string | null = null;
    let fileSize: number | null = null;
    let fileData: string | null = null;

    if (partyId) {
      const [party] = await db.select().from(parties).where(eq(parties.id, partyId));
      if (!party) return res.status(400).json({ error: 'Selected client/vendor was not found.' });
    }

    const bookingDetails = parseServiceDetails(booking.serviceDetails);
    const bookingRate = Number(bookingDetails.manualExchangeRate) > 0
      ? Number(bookingDetails.manualExchangeRate)
      : undefined;
    const bookingTenor = bookingDetails.paymentTenor;

    const isVoucherTemplate = documentType === 'VOUCHER' && !body.fileData;
    const [clientRows, vendorRows, bookingPayments, bookingFeeRows] = documentType === 'INVOICE' || documentType === 'CL' || documentType === 'RECEIPT' || isVoucherTemplate
      ? await Promise.all([
          booking.clientId ? db.select().from(parties).where(eq(parties.id, booking.clientId)) : Promise.resolve([]),
          isVoucherTemplate && booking.vendorId ? db.select().from(parties).where(eq(parties.id, booking.vendorId)) : Promise.resolve([]),
          db.select().from(payments).where(eq(payments.bookingId, bookingId)),
          (documentType === 'INVOICE' || documentType === 'RECEIPT') ? db.select().from(feeLedger).where(eq(feeLedger.bookingId, bookingId)) : Promise.resolve([]),
        ])
      : [[], [], [], []];
    const client = clientRows[0] || null;
    const vendor = vendorRows[0] || null;

    if (documentType === 'INVOICE') {
      const input = (body.invoiceData && typeof body.invoiceData === 'object' ? body.invoiceData : {}) as Record<string, unknown>;
      const rawRequestedCur = String(input.currency || input.fxPair || booking.clientCurrency || booking.currency || 'SAR').toUpperCase();
      if (!CURRENCIES.includes(rawRequestedCur)) {
        return res.status(400).json({ error: 'Choose a supported invoice currency.' });
      }
      const fxPair = normalizeInvoiceCurrency(rawRequestedCur);
      const rawItems = Array.isArray(input.lineItems) ? input.lineItems.slice(0, 50) : [];
      const lineItems = rawItems.length
        ? rawItems.map((item: Record<string, unknown>, index: number) =>
            computeLine({
              itemNo: String(item.itemNo || index + 1),
              description: String(item.description || ''),
              quantity: Number(item.quantity ?? item.qty),
              unit: String(item.unit || ''),
              checkIn: String(item.checkIn || ''),
              checkOut: String(item.checkOut || ''),
              day: Number(item.day),
              price: Number(item.price ?? item.unitPrice),
              discount: Number(item.discount),
            })
          )
        : buildInvoiceLinesFromBooking(booking);

      if (!lineItems.length) {
        return res.status(400).json({ error: 'Add at least one invoice line item.' });
      }
      const fxRate = fxPair === 'IDR'
        ? 1
        : (Number(input.fxRate ?? bookingRate ?? 0) || getDefaultManualRate(fxPair));
      const paidInIdr = bookingPayments
        .filter((p) => !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p) && String(p.direction || '').toLowerCase() === 'in')
        .reduce((sum, p) => sum + (Number(p.baseAmount) || 0), 0);
      const deposit = input.deposit !== undefined && input.deposit !== ''
        ? Number(input.deposit) || 0
        : Math.round(paidInIdr);

      const safeLogo = resolveDocAsset(input.logoData, company.logoData, 'logo');
      const safeStamp = resolveDocAsset(input.stampData, company.stampData, 'stamp');
      const safeSignature = resolveDocAsset(input.signatureData, company.signatureData, 'signature');

      const baseSnapshot = buildInvoiceFromBooking({
        booking,
        payments: bookingPayments,
        client,
        company,
        issueDate,
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(input.dueDate || ''))
          ? String(input.dueDate)
          : undefined,
        fxPair,
        fxRate,
        deposit,
        lineItems,
        feeLedger: bookingFeeRows,
        overrides: {
          poNumber: String(input.poNumber || '').trim().slice(0, 60),
          refPo: String(input.refPo || input.poNumber || booking.reference).trim().slice(0, 60),
          hcnResvNumber: normalizeHcnResvNumber(input.hcnResvNumber) || extractBookingHcnResv(booking) || undefined,
          customerName: String(input.customerName || input.billToName || client?.picName || client?.name || '').trim().slice(0, 180),
          customerCompany: String(input.customerCompany || client?.name || '').trim().slice(0, 180),
          customerCity: String(input.customerCity || client?.city || '').trim().slice(0, 100),
          customerPoNote: String(input.customerPoNote || '').trim().slice(0, 240),
          sellerName: String(input.sellerName || company.companyName).trim().slice(0, 180),
          sellerLegalName: String(input.sellerLegalName || company.legalName).trim().slice(0, 180),
          sellerRegistrationNumber: String(input.sellerRegistrationNumber || company.registrationNumber).trim().slice(0, 100),
          sellerTaxNumber: String(input.sellerTaxNumber || company.taxNumber).trim().slice(0, 100),
          sellerAddress: String(input.sellerAddress || company.address).trim().slice(0, 400),
          sellerCity: String(input.sellerCity || company.city).trim().slice(0, 100),
          sellerCountry: String(input.sellerCountry || company.country).trim().slice(0, 100),
          sellerPostalCode: String(input.sellerPostalCode || company.postalCode).trim().slice(0, 24),
          sellerEmail: String(input.sellerEmail || company.email).trim().slice(0, 180),
          sellerPhone: String(input.sellerPhone || company.phone).trim().slice(0, 80),
          sellerFax: String(input.sellerFax || company.fax).trim().slice(0, 40),
          sellerWebsite: String(input.sellerWebsite || company.website).trim().slice(0, 180),
          bankName: String(input.bankName || company.bankName).trim().slice(0, 120),
          bankAccountName: String(input.bankAccountName || company.bankAccountName).trim().slice(0, 180),
          bankAccountNumber: String(input.bankAccountNumber || company.bankAccountNumber).trim().slice(0, 80),
          iban: String(input.iban || company.iban).trim().slice(0, 80),
          invoiceFooter: String(input.invoiceFooter || company.invoiceFooter).trim().slice(0, 500),
          billToName: String(input.billToName || client?.name || '').trim().slice(0, 180),
          billToAddress: String(input.billToAddress || client?.billingAddress || client?.address || '').trim().slice(0, 400),
          billToEmail: String(input.billToEmail || client?.email || '').trim().slice(0, 180),
          billToTaxNumber: String(input.billToTaxNumber || client?.taxNumber || '').trim().slice(0, 100),
          productDetail: String(input.productDetail || company.productDetail || DEFAULT_PRODUCT_DETAIL).trim().slice(0, 800),
          terms: String(input.terms || company.termsText || DEFAULT_INVOICE_TERMS).trim().slice(0, 2000),
          notes: String(input.notes || '').trim().slice(0, 2000),
          importantNotice: String(input.importantNotice || company.importantNotice || DEFAULT_IMPORTANT_NOTICE).trim().slice(0, 240),
          preparedBy: String(input.preparedBy || '').trim().slice(0, 80),
          approvedBy: String(input.approvedBy || company.signerName || '').trim().slice(0, 80),
          receivedBy: String(input.receivedBy || client?.picName || client?.name || '').trim().slice(0, 80),
          logoData: safeLogo || undefined,
          stampData: safeStamp || undefined,
          signatureData: safeSignature || undefined,
          signerName: input.signerName !== undefined ? String(input.signerName) : company.signerName,
          signerRole: input.signerRole !== undefined ? String(input.signerRole) : company.signerRole,
          signedAt: safeSignature ? String(input.signedAt || new Date().toISOString()) : undefined,
          paymentTenor: input.paymentTenor && typeof input.paymentTenor === 'object' ? input.paymentTenor : bookingTenor,
          manualExchangeRate: fxPair === 'IDR' ? 1 : (Number(input.manualExchangeRate) > 0 ? Number(input.manualExchangeRate) : fxRate),
        },
      });
      title = title || `Invoice · ${booking.reference}`;
      description = description || `Invoice for ${booking.service} booking ${booking.reference}`;
      invoiceData = JSON.stringify(baseSnapshot);
      partyId = booking.clientId;
    } else if (documentType === 'CL') {
      const input = (body.clData || body.invoiceData || {}) as Record<string, unknown>;
      const safeLogo = resolveDocAsset(input.logoData, company.logoData, 'logo');
      const safeStamp = resolveDocAsset(input.stampData, company.stampData, 'stamp');
      const safeSignature = resolveDocAsset(input.signatureData, company.signatureData, 'signature');

      const snapshot = buildClFromBooking({
        booking,
        payments: bookingPayments,
        client,
        company,
        letterDate: issueDate,
        overrides: {
          ...input,
          logoData: safeLogo || undefined,
          stampData: safeStamp || undefined,
          signatureData: safeSignature || undefined,
          signerName: input.signerName !== undefined ? String(input.signerName) : company.signerName,
          signerRole: input.signerRole !== undefined ? String(input.signerRole) : company.signerRole,
          signedAt: safeSignature ? String(input.signedAt || new Date().toISOString()) : undefined,
        },
      });
      title = title || `Confirmation Letter (CL) · ${booking.reference}`;
      description = description || `Surat Konfirmasi Layanan untuk booking ${booking.reference}`;
      invoiceData = JSON.stringify(snapshot);
      partyId = booking.clientId;
    } else if (documentType === 'RECEIPT') {
      const input = (body.receiptData || body.invoiceData || {}) as Record<string, unknown>;
      const requestedPaymentId = parsePositiveInt(body.paymentId ?? input.paymentId);
      const matchedPayment = requestedPaymentId
        ? bookingPayments.find((p) => p.id === requestedPaymentId) || null
        : null;
      const receiptPartyId = matchedPayment?.partyId || partyId || booking.clientId;
      const receiptParty = receiptPartyId === booking.clientId
        ? client
        : (receiptPartyId ? (await db.select().from(parties).where(eq(parties.id, receiptPartyId)))[0] || client : client);

      const safeLogo = resolveDocAsset(input.logoData, company.logoData, 'logo');
      const safeStamp = resolveDocAsset(input.stampData, company.stampData, 'stamp');
      const safeSignature = resolveDocAsset(input.signatureData, company.signatureData, 'signature');

      const snapshot = buildReceiptFromBookingOrPayment({
        booking,
        payment: matchedPayment,
        payments: bookingPayments,
        party: receiptParty,
        company,
        feeLedger: bookingFeeRows,
        receiptDate: issueDate,
        amount: input.amount !== undefined && input.amount !== '' ? Number(input.amount) : undefined,
        currency: input.currency ? String(input.currency) : undefined,
        paymentMethod: input.paymentMethod ? String(input.paymentMethod) : undefined,
        termin: input.termin !== undefined ? (input.termin as number | string | null) : matchedPayment?.termin,
        forPayment: input.forPayment ? String(input.forPayment) : undefined,
        notes: input.notes ? String(input.notes) : undefined,
        overrides: {
          ...input,
          logoData: safeLogo || undefined,
          stampData: safeStamp || undefined,
          signatureData: safeSignature || undefined,
          signerName: input.signerName !== undefined ? String(input.signerName) : company.signerName,
          signerRole: input.signerRole !== undefined ? String(input.signerRole) : company.signerRole,
          signedAt: safeSignature ? String(input.signedAt || new Date().toISOString()) : undefined,
        },
      });
      title = title || `Kwitansi Kas (Receipt) · ${booking.reference}`;
      description = description || `Kwitansi resmi tanda terima pembayaran booking ${booking.reference}`;
      invoiceData = JSON.stringify(snapshot);
      partyId = receiptParty?.id || booking.clientId;
    } else if (documentType === 'VOUCHER' && !body.fileData) {
      const input = (body.voucherData || body.invoiceData || {}) as Record<string, unknown>;
      const safeLogo = resolveDocAsset(input.logoData, company.logoData, 'logo');
      const safeStamp = resolveDocAsset(input.stampData, company.stampData, 'stamp');
      const safeSignature = resolveDocAsset(input.signatureData, company.signatureData, 'signature');

      const snapshot = buildVoucherFromBooking({
        booking,
        client,
        vendor,
        company,
        voucherDate: issueDate,
        overrides: {
          ...input,
          ...(input.hcnResvNumber !== undefined
            ? { hcnResvNumber: normalizeHcnResvNumber(input.hcnResvNumber) || undefined }
            : {}),
          logoData: safeLogo || undefined,
          stampData: safeStamp || undefined,
          signatureData: safeSignature || undefined,
          signerName: input.signerName !== undefined ? String(input.signerName) : company.signerName,
          signerRole: input.signerRole !== undefined ? String(input.signerRole) : company.signerRole,
          signedAt: safeSignature ? String(input.signedAt || new Date().toISOString()) : undefined,
        },
      });
      title = title || `Voucher Reservasi · ${booking.reference}`;
      description = description || `Voucher Reservasi resmi (HCN & Contact Person, tanpa harga) untuk booking ${booking.reference}`;
      invoiceData = JSON.stringify(snapshot);
      partyId = booking.clientId;
    } else {
      if (!title) return res.status(400).json({ error: 'Document title is required.' });
      const dataUrl = String(body.fileData || '');
      const match = dataUrl.match(
        /^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/
      );
      if (!match) {
        return res
          .status(400)
          .json({ error: 'Select a PDF, image, Word, Excel, or text file from your device.' });
      }
      mimeType = match[1].toLowerCase();
      if (!ALLOWED_OTHER_DOC_MIME.has(mimeType)) {
        return res.status(400).json({
          error: 'Format file tidak didukung. Gunakan PDF, PNG, JPG, WEBP, CSV, TXT, Word, atau Excel.',
        });
      }
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        return res.status(400).json({ error: 'Ukuran file harus antara 1 byte dan 8 MB.' });
      }
      if (
        (mimeType === 'application/pdf' ||
          mimeType === 'image/png' ||
          mimeType === 'image/jpeg' ||
          mimeType === 'image/webp' ||
          mimeType === 'text/csv' ||
          mimeType === 'text/plain' ||
          mimeType === 'application/vnd.ms-excel' ||
          mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') &&
        !matchesMimeMagicBytes(buffer, mimeType)
      ) {
        return res.status(400).json({ error: 'Isi file tidak cocok dengan format/ekstensi yang dipilih.' });
      }
      fileSize = buffer.length;
      fileName = safeFileName(body.fileName || 'booking-document');
      fileData = dataUrl;
    }

    const year = Number(issueDate.slice(0, 4));
    const reference = booking.reference
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 55);

    const result = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(0, hashtext(${`tamima-doc-${bookingId}-${documentType}-${year}`}))`
      );
      const [seqRow] = await tx
        .select({ value: count() })
        .from(documents)
        .where(
          and(
            eq(documents.bookingId, bookingId),
            eq(documents.documentType, documentType),
            sql`EXTRACT(YEAR FROM ${documents.issueDate}) = ${year}`
          )
        );
      const sequence = Number(seqRow?.value || 0) + 1;
      const documentNumber = `${PREFIX[documentType]}-${year}-${reference}-${String(sequence).padStart(3, '0')}`;
      const [saved] = await tx
        .insert(documents)
        .values({
          documentNumber,
          documentType,
          bookingId,
          partyId,
          title,
          description,
          issueDate,
          fileName,
          mimeType,
          fileSize,
          fileData,
          invoiceData,
        })
        .returning();
      return saved;
    });

    res.status(201).json({ document: result });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to save document. Please retry.' });
  }
});

apiRouter.get('/documents/:id/export', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid document ID.' });
    const [doc] = await db
      .select({
        documentNumber: documents.documentNumber,
        documentType: documents.documentType,
        invoiceData: documents.invoiceData,
      })
      .from(documents)
      .where(eq(documents.id, id))
      .limit(1);

    if (!doc || !doc.invoiceData || !['INVOICE', 'RECEIPT'].includes(doc.documentType)) {
      return res.status(404).json({ error: 'Document export not found.' });
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(doc.invoiceData);
    } catch {
      return res.status(422).json({ error: 'Document data is malformed.' });
    }
    const format = String(req.query.format || '').toLowerCase();
    if (format === 'xlsx') {
      const buf =
        doc.documentType === 'RECEIPT'
          ? await buildClientReceiptXlsxBuffer(normalizeCashReceipt(parsed))
          : await buildClientInvoiceXlsxBuffer(normalizeInvoice(parsed), doc.documentNumber);
      const name = `${doc.documentNumber.replace(/[^\w.-]+/g, '_')}.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(buf);
    }
    if (doc.documentType !== 'INVOICE') {
      return res.status(404).json({ error: 'Invoice not found.' });
    }
    const invoice = normalizeInvoice(parsed);
    const xml = invoiceToXls(invoice, doc.documentNumber);
    const name = `${doc.documentNumber.replace(/[^\w.-]+/g, '_')}.xls`;
    res.setHeader('Content-Type', 'application/vnd.ms-excel;charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(xml);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Document export failed' });
  }
});

apiRouter.get('/documents/:id/export.xlsx', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid document ID.' });
    const [doc] = await db
      .select({
        documentNumber: documents.documentNumber,
        documentType: documents.documentType,
        invoiceData: documents.invoiceData,
      })
      .from(documents)
      .where(eq(documents.id, id))
      .limit(1);

    if (!doc || !doc.invoiceData || !['INVOICE', 'RECEIPT'].includes(doc.documentType)) {
      return res.status(404).json({ error: 'Document not found.' });
    }
    const parsed = JSON.parse(doc.invoiceData) as Record<string, unknown>;
    const buf =
      doc.documentType === 'RECEIPT'
        ? await buildClientReceiptXlsxBuffer(normalizeCashReceipt(parsed))
        : await buildClientInvoiceXlsxBuffer(normalizeInvoice(parsed), doc.documentNumber);
    const name = `${doc.documentNumber.replace(/[^\w.-]+/g, '_')}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'XLSX export failed' });
  }
});

apiRouter.get('/documents/:id/file', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid document ID.' });
    const [doc] = await db
      .select({
        fileName: documents.fileName,
        mimeType: documents.mimeType,
        fileData: documents.fileData,
      })
      .from(documents)
      .where(eq(documents.id, id))
      .limit(1);

    if (!doc?.fileData || !doc.mimeType) {
      return res.status(404).json({ error: 'Stored file not found.' });
    }
    if (!ALLOWED_OTHER_DOC_MIME.has(doc.mimeType.toLowerCase())) {
      return res.status(400).json({ error: 'Unsupported stored file type.' });
    }
    const match = doc.fileData.match(
      /^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/
    );
    if (!match) return res.status(400).json({ error: 'Stored file is invalid.' });
    const name = String(doc.fileName || 'booking-document').replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', doc.mimeType.toLowerCase());
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(match[2], 'base64'));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'File download failed' });
  }
});

// Assistant
apiRouter.post('/assistant', async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const isFinanceUser = actor.role === 'admin' || actor.role === 'finance';
    const body = req.body || {};
    const raw = String(body.message || '').trim().slice(0, 500);
    const role = isFinanceUser && body.role !== 'operator' ? 'finance' : 'operator';
    if (!raw) {
      return res.json({
        reply: 'Ketik perintah, mis. `/cek BK-2026-001`. Ketik `/help` untuk panduan.',
        updated: false,
      });
    }

    const [cmd, ...rest] = raw.split(/\s+/);
    const command = cmd.toLowerCase();

    const HELP = `**PAYMENT ASSISTANT — PANDUAN COMMAND**\n\`/cek [Booking ID / Nama Client]\`\nCek tagihan, riwayat termin, sisa & status.\nContoh: \`/cek BK-2026-001\`\n\`/bayar_client [Booking ID] [Nominal] [Termin ke-N]\`\nCatat pembayaran client. Otomatis hitung sisa & buat record terverifikasi.\n\`/approve [Booking ID] [Termin ke-N]\` _(role Finance)_\nSetujui pembayaran termin oleh Finance.\n\`/bayar_vendor [Booking ID] [Nominal SAR] [Kurs]\`\nBayar vendor via remittance (default kurs ${ASIA_SPECIAL_RATE.toLocaleString('id-ID')}).\n\`/list\` — daftar booking & status pembayaran.\n\`/setting_group [full N] [charge N] [hpp N]\`\nLihat/ubah Full Grup, Charge Seat (USD) & HPP Visa Only (USD).`;

    if (command === '/help' || command === '/start' || command === 'help') {
      return res.json({ reply: HELP, updated: false });
    }

    await ensureSeed();

    if (command === '/setting_group') {
      const settings = await getSettings();
      if (!rest.length) {
        return res.json({
          reply: `**SETTING VISA + ARMADA SAAT INI**\n- Full Grup: **${settings.fullGroup} pax**\n- Charge Seat: **USD ${settings.chargeSeat}**\n- HPP Visa Only: **USD ${settings.hppVisaOnly}**`,
          updated: false,
        });
      }
      if (!isFinanceUser) {
        return res.json({
          reply: 'Aksi ubah `/setting_group` hanya tersedia untuk role **Admin/Finance**.',
          updated: false,
        });
      }
      const argsText = rest.join(' ');
      const fullMatch = argsText.match(/full\s+(\d+)/i);
      const chargeMatch = argsText.match(/charge\s+(\d+(?:\.\d+)?)/i);
      const hppMatch = argsText.match(/hpp\s+(\d+(?:\.\d+)?)/i);
      const patch: { fullGroup?: number; chargeSeat?: number; hppVisaOnly?: number } = {};
      if (fullMatch) {
        const fg = Math.floor(Number(fullMatch[1]));
        if (fg < 1 || fg > 500) {
          return res.json({ reply: 'Full grup harus antara 1 sampai 500 pax.', updated: false });
        }
        patch.fullGroup = fg;
      }
      if (chargeMatch) {
        const cs = Number(chargeMatch[1]);
        if (!Number.isFinite(cs) || cs < 0 || cs > 1_000_000_000) {
          return res.json({ reply: 'Charge seat harus bernilai >= 0.', updated: false });
        }
        patch.chargeSeat = cs;
      }
      if (hppMatch) {
        const hv = Number(hppMatch[1]);
        if (!Number.isFinite(hv) || hv < 0 || hv > 1_000_000_000) {
          return res.json({ reply: 'HPP Visa Only harus bernilai >= 0.', updated: false });
        }
        patch.hppVisaOnly = hv;
      }
      if (!Object.keys(patch).length) {
        return res.json({
          reply: 'Format: `/setting_group full 45 charge 4000 hpp 200`',
          updated: false,
        });
      }
      const next = await saveSettings(patch);
      return res.json({
        reply: `Pengaturan Visa + Armada diperbarui:\n- Full Grup: **${next.fullGroup} pax**\n- Charge Seat: **USD ${next.chargeSeat}**\n- HPP Visa Only: **USD ${next.hppVisaOnly}**`,
        updated: true,
      });
    }

    if (command === '/list') {
      const [allBookings, allParties, allPayments] = await Promise.all([
        db.select().from(bookings).orderBy(desc(bookings.invoiceDate), desc(bookings.id)).limit(20),
        db.select({ id: parties.id, name: parties.name }).from(parties),
        db.select().from(payments),
      ]);
      if (!allBookings.length) {
        return res.json({ reply: 'Belum ada booking tercatat.', updated: false });
      }
      const partyNameById = new Map(allParties.map((p) => [p.id, p.name]));

      const lines = ['**DAFTAR BOOKING & STATUS**', ''];
      for (const b of allBookings.slice(0, 12)) {
        const clientName = (b.clientId ? partyNameById.get(b.clientId) : undefined) || '-';
        const bPays = allPayments.filter((p) => p.bookingId === b.id);
        const inProg = computeBookingSideProgress(b, bPays, 'in');
        const outProg = computeBookingSideProgress(b, bPays, 'out');
        lines.push(`- **${b.reference}** — ${clientName} — ${b.service}`);
        lines.push(
          `  Client: \`${inProg.isPaid ? 'PAID' : inProg.isPartial ? 'PARTIAL' : 'UNPAID'}\` — Vendor: \`${outProg.isPaid ? 'PAID' : outProg.isPartial ? 'PARTIAL' : 'UNPAID'}\``
        );
      }
      lines.push('', 'Ketik `/cek [Booking ID]` untuk rincian.');
      return res.json({ reply: lines.join('\n'), updated: false });
    }

    if (command === '/cek' || command === '/check') {
      const query = rest.join(' ').trim().toLowerCase();
      if (!query) {
        return res.json({
          reply: 'Format: `/cek [Booking ID / Nama Client]`\nContoh: `/cek BK-2026-001`',
          updated: false,
        });
      }
      const [allBookings, allParties] = await Promise.all([
        db.select().from(bookings),
        db.select({ id: parties.id, name: parties.name }).from(parties),
      ]);
      const partyNameById = new Map(allParties.map((p) => [p.id, p.name]));
      const b = allBookings.find(
        (row) =>
          row.reference.toLowerCase().includes(query) ||
          (row.clientId ? partyNameById.get(row.clientId) || '' : '').toLowerCase().includes(query)
      );
      if (!b) {
        return res.json({
          reply: `Booking atau client **"${query}"** tidak ditemukan. Coba \`/list\` untuk melihat daftar.`,
          updated: false,
        });
      }
      const bookingPayments = await db.select().from(payments).where(eq(payments.bookingId, b.id));
      const inProg = computeBookingSideProgress(b, bookingPayments, 'in');
      const outProg = computeBookingSideProgress(b, bookingPayments, 'out');
      const sellCur = inProg.originCurrency;
      const costCur = outProg.originCurrency;

      const reply = [
        `**FINANCIAL SUMMARY & PAYMENT STATUS**`,
        `**Booking ID:** ${b.reference} | **Agent:** ${(b.clientId ? partyNameById.get(b.clientId) : undefined) || '-'}`,
        `---`,
        `**1. SISI CLIENT / AGENT (INBOUND)**`,
        `- Total Tagihan: ${sellCur} ${Number(b.sell).toLocaleString('id-ID')}`,
        `- Sudah Dibayar (Net): ${sellCur} ${inProg.paidOriginal.toLocaleString('id-ID')}`,
        ...(inProg.agentAdminChargeOriginal && inProg.agentAdminChargeOriginal > 0
          ? [`- Potongan Adm Dibebankan ke Agen: −${sellCur} ${inProg.agentAdminChargeOriginal.toLocaleString('id-ID')}`]
          : []),
        `- **Sisa Tagihan Client: ${sellCur} ${inProg.remainingOriginal.toLocaleString('id-ID')}**`,
        ``,
        `**2. SISI VENDOR (OUTBOUND)**`,
        `- Total Tagihan ${(b.vendorId ? partyNameById.get(b.vendorId) : undefined) || 'Vendor'}: ${costCur} ${Number(b.hpp).toLocaleString('id-ID')}`,
        `- Sudah Dibayar: ${costCur} ${outProg.paidOriginal.toLocaleString('id-ID')}`,
        `- **Sisa Tagihan Vendor: ${costCur} ${outProg.remainingOriginal.toLocaleString('id-ID')}**`,
      ].join('\n');

      return res.json({ reply, updated: false });
    }

    if (command === '/bayar_client') {
      const [refArg, amountArg, terminArg] = rest;
      const amount = Number(amountArg);
      if (!refArg || !Number.isFinite(amount) || amount <= 0) {
        return res.json({
          reply: 'Format: `/bayar_client [Booking ID] [Nominal] [Termin ke-N opsional]`',
          updated: false,
        });
      }
      const [b] = await db
        .select()
        .from(bookings)
        .where(ilike(bookings.reference, `%${refArg.trim().replace(/[%_]/g, '\\$&')}%`))
        .limit(1);
      if (!b || !b.clientId) {
        return res.json({ reply: `Booking "${refArg}" atau client terkait tidak ditemukan.`, updated: false });
      }
      if (isBookingCancelled(b)) {
        return res.json({ reply: `Booking ${b.reference} berstatus Cancelled dan tidak dapat menerima pembayaran.`, updated: false });
      }
      const clientPartyId = b.clientId;
      const cur = b.clientCurrency || b.currency;
      const details = parseServiceDetails(b.serviceDetails);
      const rate = cur === 'IDR' ? 1 : (Number(details.manualExchangeRate) > 0 ? Number(details.manualExchangeRate) : getDefaultManualRate(cur));
      const assetAccounts = await db.select().from(accounts).where(eq(accounts.type, 'ASSET'));
      const targetAccount =
        assetAccounts.find((a) => a.isBankAccount && a.currency === cur) ||
        assetAccounts.find((a) => a.isBankAccount) ||
        assetAccounts.find((a) => a.currency === cur) ||
        assetAccounts[0];
      if (!targetAccount) {
        return res.json({ reply: 'Akun kas/bank ASSET belum tersedia.', updated: false });
      }

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${b.id})`);
        const existingAll = await tx.select().from(payments).where(eq(payments.bookingId, b.id));
        const paid = computeBookingSideProgress(b, existingAll, 'in').paidOriginal;
        if (paid + amount > n(b.sell) + 0.001) {
          return { error: `Nominal melebihi sisa tagihan (${cur} ${Math.max(0, n(b.sell) - paid).toLocaleString('id-ID')}).` };
        }
        const activeExistingIn = existingAll.filter((p) => p.direction === 'in' && !isPaymentVoidedOrReversal(p));
        const maxTermin = activeExistingIn.reduce((m, p) => Math.max(m, p.termin || 0), 0);
        const parsedTermin = terminArg ? parsePositiveInt(terminArg) : null;
        const termin = parsedTermin || maxTermin + 1;
        if (activeExistingIn.some((p) => p.termin === termin)) {
          return { error: `Termin ${termin} sudah tercatat untuk sisi client.` };
        }
        const isApproved = role === 'finance';
        const number = `PIN-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
        const [saved] = await tx
          .insert(payments)
          .values({
            number,
            direction: 'in',
            transactionDate: today(),
            partyId: clientPartyId,
            bookingId: b.id,
            description: `Pembayaran client Termin ${termin} · ${b.reference}`,
            currency: cur,
            amount: amount.toFixed(2),
            actualRate: rate.toFixed(4),
            baseAmount: (Math.round(amount * rate * 100) / 100).toFixed(2),
            originCurrency: cur,
            originRate: rate.toFixed(4),
            originAmount: amount.toFixed(2),
            method: 'Bank Transfer',
            accountId: targetAccount.id,
            termin,
            approvalStatus: isApproved ? 'APPROVED' : 'PENDING_APPROVAL',
            createdByUid: actor.uid,
            approvedByUid: isApproved ? actor.uid : null,
            approvedAt: isApproved ? new Date() : null,
          })
          .returning();
        await syncBookingAverageExchangeRates(tx, b.id);
        const [freshBk] = await tx.select().from(bookings).where(eq(bookings.id, b.id)).limit(1);
        const accRes = await postClientPayInAccounting(tx, {
          payment: saved,
          booking: freshBk ?? b,
          bankAccount: targetAccount,
          actorUid: actor.uid,
          actorEmail: actor.email,
        });
        return { saved: accRes.updatedPayment, sisa: Math.max(0, n(b.sell) - (paid + amount)), termin };
      });

      if ('error' in result) {
        return res.json({ reply: result.error, updated: false });
      }
      return res.json({
        reply: `Pembayaran **${result.saved.number}** (Termin ${result.termin}) dicatat sebesar **${cur} ${amount.toLocaleString('id-ID')}** (${result.saved.approvalStatus}). Sisa tagihan: **${cur} ${result.sisa.toLocaleString('id-ID')}**.`,
        updated: true,
      });
    }

    if (command === '/approve') {
      if (role !== 'finance') {
        return res.json({
          reply: 'Aksi `/approve` hanya tersedia untuk role **Finance**. Ubah role ke Finance di kanan atas.',
          updated: false,
        });
      }
      const [refArg, terminArg] = rest;
      const termin = parsePositiveInt(terminArg);
      if (!refArg || !termin) {
        return res.json({ reply: 'Format: `/approve [Booking ID] [Termin ke-N]`', updated: false });
      }
      const [b] = await db
        .select()
        .from(bookings)
        .where(ilike(bookings.reference, `%${refArg.trim().replace(/[%_]/g, '\\$&')}%`))
        .limit(1);
      if (!b) return res.json({ reply: `Booking "${refArg}" tidak ditemukan.`, updated: false });

      const approveRes = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${b.id})`);
        const candidates = await tx
          .select()
          .from(payments)
          .where(and(eq(payments.bookingId, b.id), eq(payments.termin, termin), eq(payments.direction, 'in')));
        const target = candidates.find((p) => !isPaymentVoidedOrReversal(p));
        if (!target) {
          return { error: `Pembayaran client Termin ${termin} pada ${b.reference} tidak ditemukan.` };
        }
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7303, ${target.id})`);
        if (target.approvalStatus === 'APPROVED') {
          return { error: `Pembayaran **${target.number}** (${b.reference} Termin ${termin}) sudah berstatus **APPROVED**.` };
        }
        const [updated] = await tx
          .update(payments)
          .set({ approvalStatus: 'APPROVED', approvedByUid: actor.uid, approvedAt: new Date() })
          .where(eq(payments.id, target.id))
          .returning();
        const [freshBk] = await tx.select().from(bookings).where(eq(bookings.id, b.id)).limit(1);
        await reclassifyClientAdvanceToArAccounting(tx, {
          payment: updated,
          booking: freshBk ?? b,
          reclassificationDate: today(),
          actorUid: actor.uid,
          actorEmail: actor.email,
        });
        await syncBookingAverageExchangeRates(tx, b.id);
        return { updated };
      });
      if ('error' in approveRes) {
        return res.json({ reply: approveRes.error, updated: false });
      }
      return res.json({
        reply: `Pembayaran **${approveRes.updated.number}** (${b.reference} Termin ${termin}) telah **APPROVED** oleh Finance.`,
        updated: true,
      });
    }

    if (command === '/bayar_vendor') {
      if (!isFinanceUser) {
        return res.json({
          reply: 'Aksi `/bayar_vendor` hanya tersedia untuk role **Admin/Finance**.',
          updated: false,
        });
      }
      const [refArg, amountArg, rateArg] = rest;
      const amount = Number(amountArg);
      if (!refArg || !Number.isFinite(amount) || amount <= 0) {
        return res.json({
          reply: 'Format: `/bayar_vendor [Booking ID] [Nominal] [Kurs opsional]`',
          updated: false,
        });
      }
      const [b] = await db
        .select()
        .from(bookings)
        .where(ilike(bookings.reference, `%${refArg.trim().replace(/[%_]/g, '\\$&')}%`))
        .limit(1);
      if (!b || !b.vendorId) return res.json({ reply: `Booking "${refArg}" atau vendor terkait tidak ditemukan.`, updated: false });
      if (isBookingCancelled(b)) {
        return res.json({ reply: `Booking ${b.reference} berstatus Cancelled dan tidak dapat menerima payout vendor.`, updated: false });
      }
      const vendorPartyId = b.vendorId;

      const cur = b.vendorCurrency || b.currency;
      const customRate = rateArg ? Number(rateArg) : NaN;
      const rate = cur === 'IDR' ? 1 : (Number.isFinite(customRate) && customRate > 0 ? customRate : ASIA_SPECIAL_RATE);
      const [assetAccounts, activeRemits] = await Promise.all([
        db.select().from(accounts).where(eq(accounts.type, 'ASSET')),
        db.select().from(remittances).where(eq(remittances.status, 'Active')).limit(1),
      ]);
      const targetAccount =
        assetAccounts.find((a) => a.isBankAccount && a.currency === cur) ||
        assetAccounts.find((a) => a.isBankAccount) ||
        assetAccounts.find((a) => a.currency === cur) ||
        assetAccounts[0];
      if (!targetAccount) {
        return res.json({ reply: 'Akun kas/bank ASSET belum tersedia.', updated: false });
      }
      const remit = activeRemits[0] || null;

      const [vendorParty] = await db.select().from(parties).where(eq(parties.id, vendorPartyId)).limit(1);
      const [allCoaAccounts] = await Promise.all([
        db.select().from(accounts),
      ]);
      const defaultAdminCoa = resolveDefaultAdminAllocationAccount(allCoaAccounts, { isRemittance: Boolean(remit) });
      const minAdmIdr = remit ? computeRemittanceMinAdminFeeBaseIdr(remit) : 0;

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${b.id})`);
        const allPay = await tx.select().from(payments).where(eq(payments.bookingId, b.id));
        const guard = evaluateVendorPayoutGuard({
          bookingPayments: allPay,
          sellCurrency: b.clientCurrency || b.currency,
          costCurrency: cur,
          payoutAmount: amount,
          payoutRate: rate,
        });
        if (!guard.allowed && guard.reason) {
          return { error: guard.reason };
        }
        const existingOut = allPay.filter((p) => p.direction === 'out' && !isRemittanceAdminFeePayment(p));
        const outSettledOrInFlight = existingOut
          .filter((p) => !isPaymentVoidedOrReversal(p))
          .reduce((s, p) => s + convertPaymentToOriginCurrency(p, cur, rate).convertedAmount, 0);
        if (outSettledOrInFlight + amount > n(b.hpp) + 0.001) {
          return { error: `Nominal melebihi sisa HPP vendor (${cur} ${Math.max(0, n(b.hpp) - outSettledOrInFlight).toLocaleString('id-ID')}).` };
        }
        const activeExistingOut = existingOut.filter((p) => !isPaymentVoidedOrReversal(p));
        const maxTermin = activeExistingOut.reduce((m, p) => Math.max(m, p.termin || 0), 0);
        const number = `POUT-${new Date().getFullYear().toString().slice(2)}-${randomUUID().slice(0, 6).toUpperCase()}`;
        const destLabel = remit
          ? buildRemittanceBankDestinationLabel(remit)
          : (vendorParty?.bankName ? `${vendorParty.bankName} · ${vendorParty.bankAccountNumber || ''}` : vendorParty?.name || 'Vendor');
        const [saved] = await tx
          .insert(payments)
          .values({
            number,
            direction: 'out',
            transactionDate: today(),
            partyId: vendorPartyId,
            bookingId: b.id,
            description: `Pembayaran vendor via ${remit ? remit.name : 'Bank Transfer'} · ${b.reference}`,
            currency: cur,
            amount: amount.toFixed(2),
            actualRate: rate.toFixed(4),
            baseAmount: (Math.round(amount * rate * 100) / 100).toFixed(2),
            originCurrency: cur,
            originRate: rate.toFixed(4),
            originAmount: amount.toFixed(2),
            method: remit ? 'Remittance' : 'Bank Transfer',
            accountId: targetAccount.id,
            adminFee: minAdmIdr > 0 ? minAdmIdr.toFixed(2) : '0.00',
            adminFeeCurrency: 'IDR',
            adminFeeRate: '1.0000',
            adminFeeBaseAmount: minAdmIdr > 0 ? minAdmIdr.toFixed(2) : '0.00',
            adminFeeAllocationAccountId: minAdmIdr > 0 ? defaultAdminCoa?.id || null : null,
            sourceAccountId: targetAccount.id,
            sourceAccountName: `${targetAccount.name} (${targetAccount.code})`.slice(0, 180),
            destinationAccountName: destLabel.slice(0, 180),
            termin: maxTermin + 1,
            approvalStatus: remit ? 'SENT_TO_VENDOR' : 'APPROVED',
            createdByUid: actor.uid,
            approvedByUid: actor.uid,
            approvedAt: new Date(),
          })
          .returning();
        if (remit) {
          const sarRequested = cur === 'SAR' ? amount : Math.round(((amount * rate) / (Number(remit.defaultRate) || 4650)) * 100) / 100;
          await tx.insert(remittanceTransfers).values({
            paymentId: saved.id,
            remittanceId: remit.id,
            status: 'SUCCESS',
            workflowStage: 'DELIVERED_TO_VENDOR',
            requestedSarAmount: sarRequested.toFixed(2),
            exchangeRate: rate.toFixed(4),
            adminFeeBaseIdr: minAdmIdr.toFixed(2),
            vendorId: vendorPartyId,
            vendorName: vendorParty?.name?.slice(0, 180) || null,
            vendorBillingAddress: buildVendorBillingSummary(vendorParty) || null,
            invoiceReference: `INV-${b.reference}`.slice(0, 120),
            deliveryNote: `Antar cash Riyal SAR ${sarRequested.toLocaleString('en-US')} ke ${vendorParty?.name || 'Vendor'} untuk pembayaran INV-${b.reference}`,
            sentDate: today(),
            confirmedDate: today(),
            notes: `Auto-created via Assistant (${number})`,
          });
        }
        await syncBookingAverageExchangeRates(tx, b.id);
        const accountingRes = await postVendorPayoutAccounting(tx, {
          payment: saved,
          booking: b,
          bankAccount: targetAccount,
          remittanceId: remit?.id || null,
          adminFee:
            minAdmIdr > 0
              ? {
                  amount: minAdmIdr,
                  currency: 'IDR',
                  rateToIdr: 1,
                  bearer: 'COMPANY',
                  category: remit ? 'INTERMEDIARY' : 'BANK_WIRE',
                  allocationAccountId: defaultAdminCoa?.id || null,
                  allocationAccountCode: defaultAdminCoa?.code || null,
                  evidenceRef: saved.number,
                  idempotencyKey: `FEE-BOT-${saved.id}`,
                  notes: `Assistant payout fee on ${saved.number}`,
                }
              : null,
          vendorSettlementModel: 'GROSS_WIRE',
          actorUid: actor.uid,
          actorEmail: actor.email,
        });
        return { saved: accountingRes.updatedPayment, sisaHpp: Math.max(0, n(b.hpp) - outSettledOrInFlight - amount), viaRemittance: Boolean(remit) };
      });

      if ('error' in result) {
        return res.json({ reply: result.error, updated: false });
      }
      return res.json({
        reply: result.viaRemittance
          ? `Pembayaran Remittance **${result.saved.number}** tercatat sebesar **${cur} ${amount.toLocaleString('id-ID')}** (kurs ${rate.toLocaleString('id-ID')}) dan otomatis disinkronkan ke vendor. Sisa HPP vendor: **${cur} ${result.sisaHpp.toLocaleString('id-ID')}**.`
          : `Pembayaran vendor **${result.saved.number}** dicatat sebesar **${cur} ${amount.toLocaleString('id-ID')}** (kurs ${rate.toLocaleString('id-ID')}). Sisa HPP vendor: **${cur} ${result.sisaHpp.toLocaleString('id-ID')}**.`,
        updated: true,
      });
    }

    return res.json({
      reply: `Perintah **"${cmd}"** tidak dikenali. Ketik \`/help\` untuk melihat daftar command.`,
      updated: false,
    });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ reply: error.message, updated: false, code: error.code });
    }
    console.error(error);
    res.status(500).json({ reply: 'Terjadi kesalahan sistem. Coba lagi.', updated: false });
  }
});

// HHR Routes
apiRouter.get('/hhr/manage', async (_req, res) => {
  try {
    res.json(await getHhrManageData());
  } catch (error) {
    if (error instanceof HhrManageInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Tidak dapat memuat data manajemen HHR.' });
  }
});

apiRouter.post('/hhr/import', async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const auditActor = (actor.email || actor.uid).slice(0, 120);
    const rawFiles = Array.isArray(body.files) ? body.files : [];
    if (!rawFiles.length || rawFiles.length > 10) {
      return res.status(400).json({ error: 'Pilih 1 hingga 10 file tiket (PDF/JPG/JPEG/PNG/WEBP).' });
    }
    const files = [];
    for (const file of rawFiles) {
      const dataUrl = String(file?.fileData ?? '');
      const match = dataUrl.match(/^data:([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/);
      if (!match) return res.status(400).json({ error: `File ${safeFileName(file?.fileName)} tidak valid.` });
      const mimeType = match[1].toLowerCase();
      if (!ALLOWED_HHR_IMPORT_MIME.has(mimeType)) {
        return res.status(400).json({ error: `Format file ${safeFileName(file?.fileName)} harus PDF, PNG, JPG, atau WEBP.` });
      }
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        return res.status(400).json({ error: `Ukuran file ${safeFileName(file?.fileName)} harus antara 1 byte dan 8 MB.` });
      }
      if (!matchesMimeMagicBytes(buffer, mimeType)) {
        return res.status(400).json({ error: `Isi file ${safeFileName(file?.fileName)} tidak cocok dengan format ${mimeType}.` });
      }
      files.push({
        fileName: safeFileName(file?.fileName),
        originalFileName: String(file?.fileName ?? '').slice(0, 1024),
        mimeType,
        fileData: dataUrl,
      });
    }

    let bookingCode: string;
    let created = false;
    if (body.bookingCode) {
      bookingCode = normalizeBookingCode(body.bookingCode);
      if (!bookingCode) {
        return res.status(400).json({ error: 'Booking code tidak valid.' });
      }
    } else {
      bookingCode = `HHR-IMP-${day().replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
      await createHhrBooking({
        bookingCode,
        originalBookingCode: null,
        source: 'IMPORT',
        currency: 'SAR',
        status: 'DRAFT',
        notes: 'Dibuat otomatis dari import tiket HHR',
      });
      created = true;
    }

    const tree = await getHhrBookingTreeByCode(bookingCode);
    const saved = [];
    for (const file of files) {
      const doc = await addHhrSourceDocument(tree.booking.id, {
        documentType: file.mimeType === 'application/pdf' ? 'PDF' : 'IMAGE',
        fileName: file.fileName,
        originalFileName: file.originalFileName,
        uploadedBy: auditActor,
        mimeType: file.mimeType,
        fileData: file.fileData,
        source: 'IMPORT',
        processingStatus: 'UPLOADED',
        notes: 'Import tiket HHR',
      });
      saved.push({
        id: doc.id,
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        fileSize: doc.fileSize,
        documentType: doc.documentType,
        checksum: doc.checksum,
        createdAt: doc.createdAt,
      });
      await recordHhrAudit({
        event: 'UPLOAD',
        actor: auditActor,
        bookingCode,
        sourceDocumentId: doc.id,
        entityId: doc.id,
        entityType: 'source_document',
        result: 'STORED',
        detail: `${doc.fileName} tersimpan sebagai dokumen sumber.`,
      });
    }

    const finalTree = await getHhrBookingTreeByCode(bookingCode);
    res.status(201).json({
      bookingCode,
      created,
      imported: saved.length,
      documents: saved,
      group: {
        passengers: finalTree.passengers.length,
        tickets: finalTree.tickets.length,
        documents: finalTree.documents.length,
      },
    });
  } catch (error: any) {
    if (error?.message === 'Booking code is required.') {
      return res.status(400).json({ error: 'Booking code tidak valid.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Import tiket HHR gagal diproses.' });
  }
});

// QR Extraction
apiRouter.post('/hhr/qr/extract', async (req, res) => {
  try {
    const sourceDocumentId = parsePositiveInt(req.body?.sourceDocumentId);
    if (!sourceDocumentId) return res.status(400).json({ error: 'ID dokumen sumber tidak valid.' });
    const extraction = await extractQrForSourceDocument(sourceDocumentId);
    await updateHhrSourceDocumentProcessing(extraction.sourceDocumentId, {
      pageCount: extraction.pagesTotal,
      processingStatus: extraction.truncated ? 'QR_PARTIAL' : 'QR_PROCESSED',
    });
    res.status(extraction.alreadyExtracted ? 200 : 201).json({ extraction });
  } catch (error: any) {
    if (error instanceof HhrQrNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrQrInputError) return res.status(400).json({ error: error.message });
    if (error instanceof QrProcessingError) return res.status(422).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Ekstraksi QR gagal.' });
  }
});

apiRouter.get('/hhr/qr/extract', async (req, res) => {
  try {
    const id = parsePositiveInt(req.query.sourceDocumentId);
    if (!id) return res.status(400).json({ error: 'ID dokumen sumber tidak valid.' });
    res.json({ extraction: await getHhrQrExtraction(id) });
  } catch (error) {
    if (error instanceof HhrQrNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrQrInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Failed to get QR extraction' });
  }
});

apiRouter.get('/hhr/qr/:id/image', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid QR asset ID.' });
    const wantHd = req.query.hd === '1' || req.query.hd === 'true' || req.query.quality === 'hd';
    if (wantHd) {
      const hd = await readHhrQrHdImage(id);
      if (!hd) return res.status(404).json({ error: 'QR image not found.' });
      res.setHeader('Content-Type', hd.mimeType);
      res.setHeader('Content-Length', String(hd.bytes.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('X-QR-Source', hd.source);
      res.setHeader('X-QR-Scale', String(hd.scaleFactor));
      res.setHeader('X-QR-Dimensions', `${hd.width}x${hd.height}`);
      res.setHeader('X-QR-Original-Sha256', hd.originalChecksum);
      res.setHeader('Vary', 'Authorization');
      res.setHeader('Content-Disposition', `inline; filename="${hd.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(hd.bytes);
      return;
    }
    const image = await readHhrQrOriginalImage(id);
    if (!image) return res.status(404).json({ error: 'QR image not found.' });
    res.setHeader('Content-Type', image.mimeType);
    res.setHeader('Content-Length', String(image.bytes.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Content-Disposition', `inline; filename="${image.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(image.bytes);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to read the QR image.' });
  }
});

// OCR Extraction
apiRouter.post('/hhr/ocr/extract', async (req, res) => {
  try {
    const sourceDocumentId = parsePositiveInt(req.body?.sourceDocumentId);
    if (!sourceDocumentId) return res.status(400).json({ error: 'ID dokumen sumber tidak valid.' });
    const extraction = await extractOcrForSourceDocument(sourceDocumentId);
    await updateHhrSourceDocumentProcessing(extraction.sourceDocumentId, {
      pageCount: extraction.pagesTotal,
      processingStatus: extraction.complete ? 'OCR_PROCESSED' : 'OCR_PARTIAL',
    });
    res.status(extraction.newlyProcessed > 0 ? 201 : 200).json({ extraction });
  } catch (error: any) {
    if (error instanceof HhrOcrNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrOcrInputError) return res.status(400).json({ error: error.message });
    if (error instanceof OcrProcessingError) return res.status(422).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Ekstraksi OCR gagal.' });
  }
});

apiRouter.get('/hhr/ocr/extract', async (req, res) => {
  try {
    const id = parsePositiveInt(req.query.sourceDocumentId);
    if (!id) return res.status(400).json({ error: 'ID dokumen sumber tidak valid.' });
    res.json({ extraction: await getHhrOcrExtraction(id, { includeRaw: req.query.raw === '1' }) });
  } catch (error) {
    if (error instanceof HhrOcrNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrOcrInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Failed to get OCR extraction' });
  }
});

// Manual input for empty or undetected OCR fields
apiRouter.post('/hhr/ocr/page/:id/manual', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID halaman OCR tidak valid.' });
    const actor = getVerifiedActor(req);
    const verifiedActorName = (actor.email || actor.uid).slice(0, 120);
    const body = req.body || {};
    const result = await updateHhrOcrPageManualFields(id, body.fields || {}, verifiedActorName);
    res.json({ ok: true, ...result });
  } catch (error: any) {
    if (error instanceof HhrOcrNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrOcrInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Gagal menyimpan input manual OCR.' });
  }
});

// Reconciliation
apiRouter.post('/hhr/reconcile', async (req, res) => {
  try {
    const body = req.body || {};
    let sourceDocumentId: number | undefined;
    if (body.sourceDocumentId !== undefined && body.sourceDocumentId !== null && body.sourceDocumentId !== '') {
      const parsed = parsePositiveInt(body.sourceDocumentId);
      if (!parsed) return res.status(400).json({ error: 'ID dokumen sumber tidak valid.' });
      sourceDocumentId = parsed;
    }
    const scope = {
      ...(sourceDocumentId ? { sourceDocumentId } : {}),
      ...(body.groupCode ? { groupCode: String(body.groupCode) } : {}),
    };
    res.json({ result: await reconcileScope(scope) });
  } catch (error: any) {
    if (error instanceof HhrReconcileNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrReconcileInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Rekonsiliasi gagal.' });
  }
});

apiRouter.get('/hhr/reconcile', async (req, res) => {
  try {
    const bookingCode = req.query.bookingCode as string;
    if (bookingCode) {
      return res.json({ booking: await getReconciledBooking(bookingCode) });
    }
    let sourceDocumentId: number | undefined;
    if (req.query.sourceDocumentId !== undefined && req.query.sourceDocumentId !== '') {
      const parsed = parsePositiveInt(req.query.sourceDocumentId);
      if (!parsed) return res.status(400).json({ error: 'ID dokumen sumber tidak valid.' });
      sourceDocumentId = parsed;
    }
    const scope = {
      ...(sourceDocumentId ? { sourceDocumentId } : {}),
      ...(req.query.groupCode ? { groupCode: String(req.query.groupCode) } : {}),
    };
    res.json({ result: await getReconciliationForScope(scope) });
  } catch (error: any) {
    if (error instanceof HhrReconcileNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrReconcileInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Failed to get reconciliation' });
  }
});

// Scan
apiRouter.post('/hhr/scan', async (req, res) => {
  try {
    const body = req.body;
    const actor = getVerifiedActor(req);
    const outcome = await performScan({
      payload: body?.payload ? String(body.payload) : undefined,
      fileData: body?.fileData ? String(body.fileData) : undefined,
      fileName: body?.fileName ? String(body.fileName) : undefined,
      scanner: (actor.email || actor.uid).slice(0, 120),
      gate: String(body?.gate ?? ''),
      scanDate: body?.scanDate ? String(body.scanDate) : undefined,
      expectedRoute: body?.expectedRoute ? String(body.expectedRoute) : undefined,
    });
    res.json({ scan: outcome });
  } catch (error: any) {
    if (error instanceof ScanInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Pemindaian gagal.' });
  }
});

apiRouter.get('/hhr/scan', async (req, res) => {
  try {
    const limit = Number(req.query.limit || 50);
    const [history, total] = await Promise.all([listScanHistory(limit), countScans()]);
    res.json({ history, total });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to get scan history' });
  }
});

// Tickets
apiRouter.get('/hhr/tickets', async (_req, res) => {
  try {
    res.json(await listHhrTicketViews());
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Tidak dapat memuat daftar tiket HHR.' });
  }
});

apiRouter.get('/hhr/tickets/group/:bookingCode', async (req, res) => {
  try {
    const bookingCode = String(req.params.bookingCode || '').trim();
    if (!bookingCode) return res.status(400).json({ error: 'Booking code diperlukan.' });
    const tickets = await getHhrTicketViewsByBookingCode(bookingCode);
    res.json({ bookingCode, count: tickets.length, tickets });
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: 'Tidak dapat memuat tiket grup.' });
  }
});

apiRouter.get('/hhr/tickets/:id', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID tiket tidak valid.' });
    res.json({ ticket: await getHhrTicketView(id) });
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Tidak dapat memuat tiket.' });
  }
});

// Update voucher price (price, vat, total, currency)
apiRouter.post('/hhr/tickets/:id/price', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const verifiedActorName = (actor.email || actor.uid).slice(0, 120);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID tiket tidak valid.' });
    const body = req.body || {};
    const updated = await updateHhrTicketPrice(id, body, verifiedActorName);
    res.json({ ok: true, ticket: updated });
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Gagal mengubah harga voucher.' });
  }
});

// Update general ticket fields (train, coach, seat, times, date, passenger, price)
apiRouter.post('/hhr/tickets/:id/edit', async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const verifiedActorName = (actor.email || actor.uid).slice(0, 120);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID tiket tidak valid.' });
    const body = req.body || {};
    const updated = await updateHhrTicketFields(id, body.fields || body, verifiedActorName);
    res.json({ ok: true, ticket: updated });
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Gagal memperbarui detail tiket.' });
  }
});

// Update multiple tickets simultaneously (Batch / Group Edit)
// PENTING: Ekstraksi QR asli tidak diubah atau dirusak sama sekali
apiRouter.post('/hhr/tickets/batch-edit', async (req, res) => {
  try {
    const verifiedActor = getVerifiedActor(req);
    const actor = (verifiedActor.email || verifiedActor.uid).slice(0, 120);
    const body = req.body || {};
    const bookingCode = String(body.bookingCode || '').trim();
    let ticketIds: number[] = Array.isArray(body.ticketIds)
      ? Array.from(new Set(body.ticketIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
    const fields = body.fields || {};

    if (ticketIds.length === 0 && bookingCode) {
      const groupTickets = await getHhrTicketViewsByBookingCode(bookingCode);
      ticketIds = groupTickets.map((t) => t.id);
    }

    if (ticketIds.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal 1 tiket atau tentukan booking code untuk diedit.' });
    }
    if (ticketIds.length > 50) {
      return res.status(400).json({ error: 'Maksimal 50 tiket per operasi batch edit.' });
    }

    const updatedTickets = await db.transaction(async (tx) => {
      const results: HhrTicketView[] = [];
      for (const id of ticketIds) {
        const updated = await updateHhrTicketFields(id, fields, actor, tx);
        results.push(updated);
      }
      return results;
    });

    await recordHhrAudit({
      event: 'MANUAL_REVIEW',
      actor: actor || 'Operator',
      bookingCode: bookingCode || (updatedTickets[0]?.bookingCode ?? null),
      result: 'CONFIRMED',
      detail: `Batch edit berhasil untuk ${updatedTickets.length} tiket rombongan. Field: ${Object.keys(fields).join(', ')}. Ekstraksi QR asli 100% utuh & tidak diubah.`,
    }).catch(() => undefined);

    res.json({
      ok: true,
      count: updatedTickets.length,
      ticketIds,
      tickets: updatedTickets,
      message: `${updatedTickets.length} tiket grup berhasil diperbarui serentak. QR ekstraksi asli tetap 100% utuh & terlindungi.`,
    });
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Gagal memperbarui tiket grup secara massal.' });
  }
});

async function loadTicketPdfQrImages(assets: readonly QrAssetView[]): Promise<PdfQrImage[]> {
  const unique = deduplicateQrAssets(assets).slice(0, 4);
  const images: PdfQrImage[] = [];
  for (const asset of unique) {
    const hd = await readHhrQrHdImage(asset.id);
    if (hd) {
      images.push({ asset, bytes: hd.bytes });
      continue;
    }
    const original = await readHhrQrOriginalImage(asset.id);
    if (original) {
      images.push({ asset, bytes: original.bytes });
    }
  }
  return images;
}

// Export all tickets in a group as a single merged multi-page PDF document
apiRouter.get('/hhr/tickets/group/:bookingCode/pdf', async (req, res) => {
  try {
    const bookingCode = String(req.params.bookingCode || '').trim();
    if (!bookingCode) return res.status(400).json({ error: 'Booking code diperlukan.' });

    const views = await getHhrTicketViewsByBookingCode(bookingCode);
    if (!views.length) return res.status(404).json({ error: 'Tidak ada tiket untuk booking code ini.' });
    if (views.length > 50) {
      return res.status(400).json({ error: 'Maksimal 50 tiket per ekspor PDF rombongan.' });
    }

    const { PDFDocument } = await import('pdf-lib');
    const mergedPdf = await PDFDocument.create();
    mergedPdf.setTitle(`Tamima HHR Group Tickets ${bookingCode}`);
    mergedPdf.setAuthor('TAMIMA Business Operations');
    mergedPdf.setSubject(`Merged HHR group tickets for booking ${bookingCode} (${views.length} tickets)`);
    mergedPdf.setCreator('TAMIMA Business Operations');
    mergedPdf.setProducer('TAMIMA HHR Ticket Export');

    const hideFare = req.query.hideFare === '1' || req.query.hideFare === 'true';
    const customTitle = String(req.query.customTitle || req.query.title || '').trim().slice(0, 120);

    for (const view of views) {
      const images = await loadTicketPdfQrImages(view.qr.assets);
      const { bytes } = await buildHhrTicketPdf(view, images, { hideFare, customTitle: customTitle || undefined });
      const ticketDoc = await PDFDocument.load(bytes);
      const copiedPages = await mergedPdf.copyPages(ticketDoc, ticketDoc.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    }

    const mergedBytes = await mergedPdf.save();
    const name = `TAMIMA-HHR-GROUP-${bookingCode.replace(/[^A-Za-z0-9._-]+/g, '_')}.pdf`;
    const inline = req.query.inline === '1';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(mergedBytes.length));
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(mergedBytes));
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: 'Gagal membuat PDF rombongan.' });
  }
});

// Archive or restore multiple HHR tickets
apiRouter.post('/hhr/tickets/batch-archive', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const verifiedActor = getVerifiedActor(req);
    const actor = (verifiedActor.email || verifiedActor.uid).slice(0, 120);
    const body = req.body || {};
    const ticketIds: number[] = Array.isArray(body.ticketIds)
      ? Array.from(new Set(body.ticketIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
    if (typeof body.archived !== 'boolean') {
      return res.status(400).json({ error: 'Parameter archived harus boolean.' });
    }
    const result = await archiveHhrReconciliations(ticketIds, body.archived, actor);
    logSecurityEvent({
      event: 'hhr_batch_archive',
      requestId: extractRequestId(req.headers),
      actorUid: verifiedActor.uid,
      actorEmail: verifiedActor.email,
      actorRole: verifiedActor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      detail: { count: ticketIds.length, archived: body.archived },
    });
    res.json({ ok: true, ...result });
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error('Batch archive HHR tickets error:', error);
    res.status(500).json({ error: 'Gagal memproses arsip tiket HHR.' });
  }
});

// Delete multiple HHR ticket views (preserves audit trail, keeps immutable QR intact)
apiRouter.post('/hhr/tickets/batch-delete', requireRole('admin', 'finance'), async (req, res) => {
  try {
    const verifiedActor = getVerifiedActor(req);
    const actor = (verifiedActor.email || verifiedActor.uid).slice(0, 120);
    const body = req.body || {};
    const ticketIds: number[] = Array.isArray(body.ticketIds)
      ? Array.from(new Set(body.ticketIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
    const result = await deleteHhrReconciliations(ticketIds, actor);
    logSecurityEvent({
      level: 'warn',
      event: 'hhr_batch_delete',
      requestId: extractRequestId(req.headers),
      actorUid: verifiedActor.uid,
      actorEmail: verifiedActor.email,
      actorRole: verifiedActor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      detail: { count: ticketIds.length },
    });
    res.json({ ok: true, ...result });
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error('Batch delete HHR tickets error:', error);
    res.status(500).json({ error: 'Gagal menghapus tiket HHR.' });
  }
});

// Export selected batch tickets as a single merged multi-page PDF document
apiRouter.post('/hhr/tickets/batch-pdf', async (req, res) => {
  try {
    const body = req.body || {};
    const ticketIds: number[] = Array.isArray(body.ticketIds)
      ? Array.from(new Set(body.ticketIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)))
      : [];
    if (!ticketIds.length) return res.status(400).json({ error: 'Pilih minimal 1 tiket untuk diekspor ke PDF.' });
    if (ticketIds.length > 50) return res.status(400).json({ error: 'Maksimal 50 tiket per ekspor PDF gabungan.' });

    const hideFare = body.hideFare === true || body.showFare === false;
    const customTitle = String(body.customTitle || body.agentTitle || '').trim().slice(0, 120);
    const { PDFDocument } = await import('pdf-lib');
    const mergedPdf = await PDFDocument.create();
    mergedPdf.setTitle(customTitle ? `${customTitle} (${ticketIds.length} tickets)` : `Tamima HHR Batch Tickets (${ticketIds.length} tickets)`);
    mergedPdf.setAuthor('TAMIMA Business Operations');
    mergedPdf.setSubject(`Merged HHR batch tickets (${ticketIds.length} selected tickets)`);
    mergedPdf.setCreator('TAMIMA Business Operations');
    mergedPdf.setProducer('TAMIMA HHR Ticket Export');

    for (const id of ticketIds) {
      const view = await getHhrTicketView(id);
      const images = await loadTicketPdfQrImages(view.qr.assets);
      const { bytes } = await buildHhrTicketPdf(view, images, { hideFare, customTitle: customTitle || undefined });
      const ticketDoc = await PDFDocument.load(bytes);
      const copiedPages = await mergedPdf.copyPages(ticketDoc, ticketDoc.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    }

    const mergedBytes = await mergedPdf.save();
    const name = `TAMIMA-HHR-BATCH-${ticketIds.length}TIKETS.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(mergedBytes.length));
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(mergedBytes));
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Gagal membuat PDF gabungan tiket.' });
  }
});

apiRouter.get('/hhr/tickets/:id/pdf', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID tiket tidak valid.' });
    const view = await getHhrTicketView(id);
    const images = await loadTicketPdfQrImages(view.qr.assets);
    const hideFare = req.query.hideFare === '1' || req.query.hideFare === 'true';
    const customTitle = String(req.query.customTitle || req.query.title || '').trim().slice(0, 120);
    const { bytes, lossy, truncated } = await buildHhrTicketPdf(view, images, { hideFare, customTitle: customTitle || undefined });
    const name = `TAMIMA-HHR-${(view.ticketNumber ?? String(view.id)).replace(/[^A-Za-z0-9._-]+/g, '_')}.pdf`;
    const inline = req.query.inline === '1';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Pdf-Lossy-Text', lossy ? '1' : '0');
    res.setHeader('X-Pdf-Truncated-Text', truncated ? '1' : '0');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(bytes));
  } catch (error: any) {
    if (error instanceof HhrTicketNotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof HhrTicketInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Gagal membuat PDF tiket.' });
  }
});

// Audit
apiRouter.get('/hhr/audit', async (req, res) => {
  try {
    const p = req.query;
    const result = await listHhrAudit({
      from: p.from as string,
      to: p.to as string,
      bookingCode: p.booking as string,
      passengerName: p.passenger as string,
      ticketNumber: p.ticket as string,
      result: p.result as string,
      gate: p.gate as string,
      actor: p.operator as string,
      event: p.event as string,
      limit: Number(p.limit || 200),
    });
    res.json(result);
  } catch (error: any) {
    if (error instanceof HhrAuditInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Riwayat audit HHR tidak dapat diproses.' });
  }
});

apiRouter.post('/hhr/audit', async (req, res) => {
  try {
    const body = req.body;
    const event = String(body?.event ?? '');
    if (event !== 'MANUAL_REVIEW' && event !== 'PRINT') {
      return res
        .status(400)
        .json({ error: 'Hanya peristiwa MANUAL_REVIEW dan PRINT yang dapat dicatat dari layar.' });
    }
    const verifiedActor = getVerifiedActor(req);
    const entry = await recordHhrAudit({
      event,
      actor: (verifiedActor.email || verifiedActor.uid).slice(0, 120),
      gate: body?.gate ?? null,
      result: body?.result ?? null,
      detail: body?.detail ?? null,
      entityType: body?.entityType ?? null,
      entityId: body?.entityId ?? null,
      bookingId: body?.bookingId ?? null,
      passengerId: body?.passengerId ?? null,
      ticketId: body?.ticketId ?? null,
      sourceDocumentId: body?.sourceDocumentId ?? null,
      bookingCode: body?.bookingCode ?? null,
      ticketNumber: body?.ticketNumber ?? null,
      passengerName: body?.passengerName ?? null,
    });
    res.status(201).json({ audit: entry });
  } catch (error: any) {
    if (error instanceof HhrAuditInputError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Riwayat audit HHR tidak dapat diproses.' });
  }
});

// -------------------------------------------------------------------------
// Ruang Penyimpanan: Master Document Scanner (XLSX, CSV, Scanned PDF/Image)
// -------------------------------------------------------------------------
function normalizeExcelCellValue(val: unknown): string | number | Date {
  if (val == null) return '';
  if (val instanceof Date || typeof val === 'string' || typeof val === 'number') return val;
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) {
      return normalizeExcelCellValue(obj.result);
    }
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((rt: any) => String(rt?.text ?? '')).join('');
    }
    if ('text' in obj && obj.text !== undefined) {
      return String(obj.text);
    }
    if ('hyperlink' in obj && obj.text !== undefined) {
      return String(obj.text);
    }
  }
  return String(val);
}

function parseSpreadsheetXmlFallback(xmlText: string): string[][] {
  const rows: string[][] = [];
  const rowMatches = xmlText.match(/<Row\b[^>]*>[\s\S]*?<\/Row>/gi) || [];
  for (const rowXml of rowMatches) {
    const cells: string[] = [];
    const cellMatches = rowXml.match(/<Cell\b[^>]*>[\s\S]*?<\/Cell>/gi) || [];
    for (const cellXml of cellMatches) {
      const dataMatch = cellXml.match(/<Data\b[^>]*>([\s\S]*?)<\/Data>/i);
      const raw = dataMatch
        ? dataMatch[1]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .trim()
        : '';
      cells.push(raw);
    }
    if (cells.some((c) => c.length > 0)) rows.push(cells);
  }
  return rows;
}

apiRouter.post('/storage/scan', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const fileName = safeFileName(body.fileName || 'master-document');
    const rawMime = String(body.mimeType || '').toLowerCase();
    const rawCategory = String(body.docCategory || 'PASSPORT').toUpperCase();
    const docCategory: BookingDocCategory = (
      ['PASSPORT', 'VISA', 'TICKET', 'VOUCHER', 'OTHER'].includes(rawCategory)
        ? rawCategory
        : 'PASSPORT'
    ) as BookingDocCategory;

    const rawBase64 = String(body.dataBase64 || '').trim();
    if (!rawBase64) {
      return res.status(400).json({ error: 'Konten file (dataBase64) diperlukan untuk scanning.' });
    }
    const base64Clean = rawBase64.includes(',') ? rawBase64.split(',').slice(1).join(',') : rawBase64;
    const bytes = Buffer.from(base64Clean, 'base64');
    if (bytes.length < 1 || bytes.length > 15 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran file harus antara 1 byte hingga 15 MB.' });
    }

    const lower = fileName.toLowerCase();
    const isXlsx =
      lower.endsWith('.xlsx') ||
      rawMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const isXls = lower.endsWith('.xls') || rawMime === 'application/vnd.ms-excel';
    const isCsv = lower.endsWith('.csv') || rawMime === 'text/csv';
    const isPdf =
      lower.endsWith('.pdf') ||
      rawMime === 'application/pdf' ||
      (bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-');
    const isWebp = lower.endsWith('.webp') || rawMime === 'image/webp';
    const isImage =
      isWebp ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      rawMime.startsWith('image/');

    if (isCsv) {
      if (!matchesMimeMagicBytes(bytes, 'text/csv')) {
        return res.status(400).json({ error: 'Isi file CSV tidak valid atau mengandung konten berbahaya.' });
      }
      const rows = parseCsvBufferToRows(bytes);
      const parsed = parseJamaahManifestFromSpreadsheetRows(rows, { docCategory, fileName });
      const result: ManifestScanResult = {
        format: 'CSV',
        detectedColumns: parsed.detectedColumns,
        entries: parsed.entries,
        rawPreviewLines: rows.slice(0, 15).map((r) => r.join(' | ')),
      };
      return res.json(result);
    }

    if (isXlsx || isXls) {
      const expectedSheetMime = isXlsx
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/vnd.ms-excel';
      if (!matchesMimeMagicBytes(bytes, expectedSheetMime)) {
        return res.status(400).json({ error: 'Isi file Excel tidak cocok dengan format yang dipilih.' });
      }
      let collectedRows: unknown[][] = [];
      const headText = bytes.subarray(0, 300).toString('utf8').trim();
      if (isXls && (headText.startsWith('<?xml') || headText.includes('<Workbook'))) {
        collectedRows = parseSpreadsheetXmlFallback(bytes.toString('utf8'));
      } else {
        try {
          const { default: ExcelJS } = await import('exceljs');
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(bytes as unknown as ArrayBuffer);
          wb.eachSheet((sheet) => {
            if (collectedRows.length > 0) return;
            const sheetRows: unknown[][] = [];
            sheet.eachRow({ includeEmpty: false }, (row) => {
              const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
              const normalized = vals.map(normalizeExcelCellValue);
              if (normalized.some((v) => String(v ?? '').trim().length > 0)) {
                sheetRows.push(normalized);
              }
            });
            if (sheetRows.length > 0) {
              collectedRows = sheetRows;
            }
          });
        } catch (xlsxErr) {
          // If ExcelJS cannot open a pseudo-XLS CSV or XML export, fall back safely
          if (isXls) {
            collectedRows = parseCsvBufferToRows(bytes);
          } else {
            throw xlsxErr;
          }
        }
      }

      const parsed = parseJamaahManifestFromSpreadsheetRows(collectedRows, { docCategory, fileName });
      const result: ManifestScanResult = {
        format: 'XLSX',
        detectedColumns: parsed.detectedColumns,
        entries: parsed.entries,
        rawPreviewLines: collectedRows
          .slice(0, 15)
          .map((r) => r.map((c) => String(c ?? '').trim()).join(' | ')),
      };
      return res.json(result);
    }

    if (isPdf || isImage) {
      if (isWebp) {
        if (!matchesMimeMagicBytes(bytes, 'image/webp')) {
          return res.status(400).json({ error: 'Isi file WEBP tidak cocok dengan format gambar yang dipilih.' });
        }
        const emptyWebp: ManifestScanResult = {
          format: 'IMAGE',
          detectedColumns: [],
          entries: [],
          ocrSummary: { pagesTotal: 1, engines: ['IMAGE'], meanConfidence: null },
          rawPreviewLines: ['Format WEBP tersimpan di Ruang Penyimpanan. Gunakan PDF, PNG, atau JPG untuk OCR otomatis.'],
        };
        return res.json(emptyWebp);
      }

      const declaredMime = isPdf
        ? 'application/pdf'
        : rawMime === 'image/png' || lower.endsWith('.png')
        ? 'image/png'
        : 'image/jpeg';

      if (!matchesMimeMagicBytes(bytes, declaredMime)) {
        return res.status(400).json({ error: 'Isi file tidak cocok dengan format PDF/gambar yang dipilih.' });
      }

      const ocrResult = await ocrFilePages(bytes, declaredMime, { mode: 'auto', maxPages: 25 });
      const combinedText = ocrResult.pages.map((p) => p.rawText).join('\n');
      const confidences = ocrResult.pages
        .map((p) => p.meanConfidence)
        .filter((c): c is number => typeof c === 'number');
      const avgConfidence = confidences.length
        ? Math.round((confidences.reduce((a, b) => a + b, 0) / confidences.length) * 10) / 10
        : 92;

      const parsed = parseJamaahManifestFromText(combinedText, {
        docCategory,
        fileName,
        meanConfidence: ocrResult.pages.some((p) => p.engine === 'TEXT_LAYER') ? 98 : avgConfidence,
      });

      const result: ManifestScanResult = {
        format: isPdf ? 'PDF' : 'IMAGE',
        detectedColumns: ['Full Name', 'Passport No', 'Visa No', 'Voucher / SPJ', 'DOB', 'Expiry', 'Gender'],
        entries: parsed.entries,
        ocrSummary: {
          pagesTotal: ocrResult.pagesTotal,
          engines: Array.from(new Set(ocrResult.pages.map((p) => p.engine))),
          meanConfidence: ocrResult.pages.some((p) => p.engine === 'TEXT_LAYER') ? 98 : avgConfidence,
        },
        rawPreviewLines: parsed.rawPreviewLines,
      };
      return res.json(result);
    }

    return res.status(400).json({
      error: 'Format file tidak didukung untuk scanning. Gunakan XLSX, CSV, PDF, PNG, atau JPG.',
    });
  } catch (error: any) {
    if (error instanceof OcrProcessingError) {
      return res.status(400).json({ error: error.message });
    }
    console.error('Master document scan error:', error);
    return res.status(500).json({ error: 'Gagal memindai dokumen menjadi Manifestasi Data Jamaah.' });
  }
});

// Business Lead Tracker
apiRouter.get('/leads', async (_req, res) => {
  try {
    await ensureSeed();
    const list = await db.select().from(businessLeads).orderBy(desc(businessLeads.id));
    res.json({ leads: list });
  } catch (error) {
    console.error('List business leads error:', error);
    res.status(500).json({ error: 'Could not load business leads.' });
  }
});

apiRouter.post('/leads', async (req, res) => {
  try {
    await ensureSeed();
    const parsed = normalizeLeadPayload((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    if (parsed.values.leadCode) {
      const [dup] = await db
        .select({ id: businessLeads.id })
        .from(businessLeads)
        .where(eq(businessLeads.leadCode, parsed.values.leadCode))
        .limit(1);
      if (dup) {
        return res.status(409).json({ error: `Lead ID "${parsed.values.leadCode}" already exists.` });
      }
    }
    const [lead] = await db.insert(businessLeads).values(parsed.values).returning();
    res.status(201).json({ lead });
  } catch (error) {
    console.error('Create business lead error:', error);
    res.status(400).json({ error: 'Could not save lead record.' });
  }
});

apiRouter.patch('/leads/:id', async (req, res) => {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid lead ID.' });
    }
    const parsed = normalizeLeadPayload((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    if (parsed.values.leadCode) {
      const [dup] = await db
        .select({ id: businessLeads.id })
        .from(businessLeads)
        .where(and(eq(businessLeads.leadCode, parsed.values.leadCode), sql`${businessLeads.id} <> ${id}`))
        .limit(1);
      if (dup) {
        return res.status(409).json({ error: `Lead ID "${parsed.values.leadCode}" is already used by another lead.` });
      }
    }
    const [lead] = await db
      .update(businessLeads)
      .set({
        ...parsed.values,
        updatedAt: new Date(),
      })
      .where(eq(businessLeads.id, id))
      .returning();
    if (!lead) {
      return res.status(404).json({ error: 'Lead record not found.' });
    }
    res.json({ lead });
  } catch (error) {
    console.error('Update business lead error:', error);
    res.status(400).json({ error: 'Could not update lead record.' });
  }
});

apiRouter.delete('/leads/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid lead ID.' });
    }
    const [deleted] = await db
      .delete(businessLeads)
      .where(eq(businessLeads.id, id))
      .returning({ id: businessLeads.id });
    if (!deleted) {
      return res.status(404).json({ error: 'Lead record not found.' });
    }
    res.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error('Delete business lead error:', error);
    res.status(400).json({ error: 'Could not delete lead record.' });
  }
});

apiRouter.post('/leads/:id/convert-party', async (req, res) => {
  try {
    await ensureSeed();
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid lead ID.' });
    }
    const [lead] = await db.select().from(businessLeads).where(eq(businessLeads.id, id)).limit(1);
    if (!lead) {
      return res.status(404).json({ error: 'Lead record not found.' });
    }
    if (lead.convertedPartyId) {
      const [existingParty] = await db
        .select()
        .from(parties)
        .where(eq(parties.id, lead.convertedPartyId))
        .limit(1);
      if (existingParty) {
        return res.json({ lead, party: existingParty, alreadyConverted: true });
      }
    }

    const partyName = String(lead.company || lead.contact || 'New Client').trim().slice(0, 180);
    const rawCodeBase = String(lead.leadCode || `CL-LD${lead.id}`)
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 22);
    const code = `${rawCodeBase || `LD-${lead.id}`}-${Math.floor(100 + Math.random() * 900)}`.slice(0, 30);
    const allowedPartyCcy = ['SAR', 'USD', 'IDR'].includes(String(lead.ccy || '').toUpperCase())
      ? String(lead.ccy).toUpperCase()
      : 'IDR';

    const result = await db.transaction(async (tx) => {
      const [createdParty] = await tx
        .insert(parties)
        .values({
          name: partyName,
          kind: 'client',
          code,
          email: lead.email || null,
          phone: lead.phone || null,
          picName: lead.contact || null,
          picEmail: lead.email || null,
          picPhone: lead.phone || null,
          preferredCurrency: allowedPartyCcy,
          paymentTerms: 30,
          status: 'Active',
        })
        .returning();

      const [updatedLead] = await tx
        .update(businessLeads)
        .set({
          stage: 'Won',
          convertedPartyId: createdParty.id,
          updatedAt: new Date(),
        })
        .where(eq(businessLeads.id, lead.id))
        .returning();

      return { party: createdParty, lead: updatedLead };
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('Convert lead to CRM party error:', error);
    res.status(400).json({ error: 'Could not convert lead into CRM partner.' });
  }
});

/* ==========================================================================
   PHASE 4 — ADMINISTRATIVE FEE LEDGER, CLIENT AUTHORIZATION & XLSX EXPORTS
   ========================================================================== */

async function queryFeeLedgerExportRows(query: {
  feeBearer?: string;
  currency?: string;
  bookingId?: number | null;
  status?: string;
  from?: string;
  to?: string;
  q?: string;
}): Promise<FeeLedgerExportRow[]> {
  const [rawFees, allBookings, allPayments, allAccounts, allJournals] = await Promise.all([
    db.select({
      id: feeLedger.id,
      feeNumber: feeLedger.feeNumber,
      sourcePaymentId: feeLedger.sourcePaymentId,
      remittanceId: feeLedger.remittanceId,
      bookingId: feeLedger.bookingId,
      feeCategory: feeLedger.feeCategory,
      feeBearer: feeLedger.feeBearer,
      currency: feeLedger.currency,
      amount: feeLedger.amount,
      fxRate: feeLedger.fxRate,
      idrAmount: feeLedger.idrAmount,
      allocationAccountId: feeLedger.allocationAccountId,
      evidenceRef: feeLedger.evidenceRef,
      clientAuthRef: feeLedger.clientAuthRef,
      journalEntryId: feeLedger.journalEntryId,
      status: feeLedger.status,
      notes: feeLedger.notes,
      createdAt: feeLedger.createdAt,
    }).from(feeLedger).orderBy(desc(feeLedger.id)),
    db.select({ id: bookings.id, reference: bookings.reference }).from(bookings),
    db.select({
      id: payments.id,
      number: payments.number,
      transactionDate: payments.transactionDate,
      direction: payments.direction,
      grossAmount: payments.grossAmount,
      amount: payments.amount,
      netAmount: payments.netAmount,
      vendorSettlementModel: payments.vendorSettlementModel,
    }).from(payments),
    db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts),
    db.select({ id: journalEntries.id, journalNumber: journalEntries.journalNumber }).from(journalEntries),
  ]);

  const bkMap = new Map(allBookings.map((b) => [b.id, b]));
  const payMap = new Map(allPayments.map((p) => [p.id, p]));
  const accMap = new Map(allAccounts.map((a) => [a.id, a]));
  const jrnMap = new Map(allJournals.map((j) => [j.id, j]));

  const bearerFilter = String(query.feeBearer || 'ALL').toUpperCase();
  const ccyFilter = String(query.currency || 'ALL').toUpperCase();
  const statusFilter = String(query.status || 'ALL').toUpperCase();
  const qLower = String(query.q || '').trim().toLowerCase();

  return rawFees
    .map((f) => {
      const bk = f.bookingId != null ? bkMap.get(f.bookingId) : undefined;
      const pay = f.sourcePaymentId != null ? payMap.get(f.sourcePaymentId) : undefined;
      const acc = f.allocationAccountId != null ? accMap.get(f.allocationAccountId) : undefined;
      const jrn = f.journalEntryId != null ? jrnMap.get(f.journalEntryId) : undefined;
      const txDate = pay?.transactionDate || (f.createdAt instanceof Date ? f.createdAt.toISOString().slice(0, 10) : String(f.createdAt).slice(0, 10));
      const feeAmt = Number(f.amount || 0);
      const grossAmt = pay ? Number(pay.grossAmount ?? pay.amount ?? feeAmt) : feeAmt;
      const netAmt = pay ? Number(pay.netAmount ?? (f.feeBearer === 'VENDOR' ? Math.max(0, grossAmt - feeAmt) : grossAmt)) : feeAmt;

      return {
        id: f.id,
        feeNumber: f.feeNumber,
        transactionDate: txDate,
        bookingId: f.bookingId ?? null,
        bookingReference: bk?.reference || '-',
        paymentNumber: pay?.number || '-',
        direction: pay ? pay.direction.toUpperCase() : (f.feeBearer === 'CLIENT' ? 'IN' : 'OUT'),
        feeBearer: f.feeBearer,
        feeCategory: f.feeCategory,
        settlementModel: pay?.vendorSettlementModel || '-',
        currency: f.currency,
        grossAmount: grossAmt,
        feeAmount: feeAmt,
        netAmount: netAmt,
        fxRate: Number(f.fxRate || 1),
        idrAmount: Number(f.idrAmount || 0),
        coaCode: acc?.code || (f.feeBearer === 'CLIENT' ? '4310' : (f.remittanceId != null || f.feeCategory === 'INTERMEDIARY') ? '5920' : '5910'),
        coaName: acc?.name || (f.feeBearer === 'CLIENT' ? 'Admin Fee Recovery (Client Authorized)' : (f.remittanceId != null || f.feeCategory === 'INTERMEDIARY') ? 'Adm Remittance' : 'Biaya Admin Bank & Transaksi'),
        journalNumber: jrn?.journalNumber || '-',
        evidenceRef: f.evidenceRef,
        clientAuthRef: f.clientAuthRef || '-',
        status: f.status,
        notes: f.notes || '',
      };
    })
    .filter((row) => {
      if (bearerFilter !== 'ALL' && row.feeBearer.toUpperCase() !== bearerFilter) return false;
      if (ccyFilter !== 'ALL' && row.currency.toUpperCase() !== ccyFilter) return false;
      if (statusFilter !== 'ALL' && row.status.toUpperCase() !== statusFilter) return false;
      if (query.bookingId && row.bookingId !== query.bookingId) return false;
      if (query.from && row.transactionDate < query.from) return false;
      if (query.to && row.transactionDate > query.to) return false;
      if (qLower) {
        const hay = `${row.feeNumber} ${row.bookingReference} ${row.paymentNumber} ${row.coaCode} ${row.coaName} ${row.evidenceRef} ${row.clientAuthRef} ${row.journalNumber} ${row.notes}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
}

apiRouter.post('/fees/authorize-client-charge', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    if (body.sourceTrigger === 'VENDOR_REMITTANCE_AUTO_DEDUCTION') {
      return res.status(400).json({
        error: 'Admin fee deduction from Vendor remittance MUST NOT automatically generate a Client invoice fee.',
        code: 'AUTO_CLIENT_FEE_FORBIDDEN',
      });
    }

    const bookingId = parsePositiveInt(body.bookingId);
    const sourcePaymentId = parsePositiveInt(body.sourcePaymentId);
    const feeCurrency = String(body.feeCurrency || body.currency || '').trim().toUpperCase();
    const feeAmount = Number(body.feeAmount ?? body.amount);
    const rateToIdr = feeCurrency === 'IDR' ? 1 : Number(body.rateToIdr ?? body.fxRate ?? 1);
    const description = String(body.description || 'Biaya Administrasi Transfer Terotorisasi').trim().slice(0, 240);
    const evidenceRef = String(body.evidenceRef || body.evidenceFileName || '').trim().slice(0, 180);
    const authorizationRef = String(body.authorizationRef || body.clientAuthRef || '').trim().slice(0, 180);
    const authorizedByUid = actor.uid;
    const idempotencyKey = String(body.idempotencyKey || '').trim().slice(0, 120);
    const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.entryDate || '')) ? String(body.entryDate) : day();
    const evidenceFileData = body.evidenceFileData ? String(body.evidenceFileData) : null;

    if (
      evidenceFileData &&
      (evidenceFileData.length > 3_000_000 ||
        !/^data:(application\/pdf|image\/(png|jpeg|webp));base64,[A-Za-z0-9+/]*={0,2}$/.test(evidenceFileData))
    ) {
      return res.status(400).json({ error: 'Evidence attachment must be a PDF or image under 2 MB.' });
    }

    if (!bookingId || !['IDR', 'USD', 'SAR'].includes(feeCurrency) || !Number.isFinite(feeAmount) || feeAmount <= 0 || !Number.isFinite(rateToIdr) || rateToIdr <= 0) {
      return res.status(400).json({ error: 'Lengkapi Booking, mata uang (IDR/USD/SAR), nominal positif, dan kurs biaya admin.' });
    }
    if (!authorizationRef) {
      return res.status(400).json({ error: 'Nomor Otorisasi Kontraktual Client (authorizationRef) wajib diisi.', code: 'CLIENT_FEE_UNAUTHORIZED' });
    }
    if (!evidenceRef) {
      return res.status(400).json({ error: 'Bukti / Referensi pendukung biaya admin (evidenceRef) wajib diisi.', code: 'FEE_EVIDENCE_REQUIRED' });
    }
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'idempotencyKey wajib diisi untuk mencegah pembebanan ganda.', code: 'FEE_EVIDENCE_REQUIRED' });
    }

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${bookingId})`);
      return authorizeClientFeeCharge(tx, {
        bookingId,
        sourcePaymentId,
        feeCurrency: feeCurrency as SupportedCurrency,
        feeAmount,
        rateToIdr,
        category: body.category || 'ADMIN',
        description,
        evidenceRef,
        evidenceFileName: body.evidenceFileName ? String(body.evidenceFileName).slice(0, 255) : null,
        evidenceFileData,
        idempotencyKey,
        authorizationRef,
        authorizedByUid,
        entryDate,
        sourceTrigger: body.sourceTrigger || 'EXPLICIT_CLIENT_CONTRACT_CHARGE',
        actorEmail: actor.email,
      });
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Authorize client fee error:', error);
    res.status(500).json({ error: 'Gagal mencatat otorisasi biaya admin Client.' });
  }
});

apiRouter.get('/fees/ledger', async (req, res) => {
  try {
    await ensureSeed();
    const bookingId = parsePositiveInt(req.query.bookingId);
    const rows = await queryFeeLedgerExportRows({
      feeBearer: req.query.feeBearer ? String(req.query.feeBearer) : undefined,
      currency: req.query.currency ? String(req.query.currency) : undefined,
      bookingId,
      status: req.query.status ? String(req.query.status) : undefined,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
    });

    const totals = rows.reduce(
      (acc, r) => {
        if (r.status === 'POSTED') {
          acc.postedIdr += r.idrAmount;
          if (r.feeBearer === 'COMPANY') {
            acc.companyIdr += r.idrAmount;
            if (r.coaCode === '5920') acc.companyRemittanceIdr += r.idrAmount;
            else acc.companyBankIdr += r.idrAmount;
          }
          if (r.feeBearer === 'VENDOR') acc.vendorIdr += r.idrAmount;
          if (r.feeBearer === 'CLIENT') acc.clientIdr += r.idrAmount;
        }
        return acc;
      },
      { count: rows.length, postedIdr: 0, companyIdr: 0, companyBankIdr: 0, companyRemittanceIdr: 0, vendorIdr: 0, clientIdr: 0 }
    );

    res.json({ rows, totals });
  } catch (error) {
    console.error('Fee ledger query error:', error);
    res.status(500).json({ error: 'Gagal memuat Administrative Fee Ledger.' });
  }
});

apiRouter.get('/fees/ledger/export.xlsx', async (req, res) => {
  try {
    await ensureSeed();
    const bookingId = parsePositiveInt(req.query.bookingId);
    const bearer = req.query.feeBearer ? String(req.query.feeBearer).toUpperCase() : 'ALL';
    const ccy = req.query.currency ? String(req.query.currency).toUpperCase() : 'ALL';
    const status = req.query.status ? String(req.query.status).toUpperCase() : 'ALL';
    const rows = await queryFeeLedgerExportRows({
      feeBearer: bearer,
      currency: ccy,
      bookingId,
      status,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
    });
    const summaryLabel = `Bearer=${bearer}, Currency=${ccy}, Status=${status}`;
    const buf = await buildFeeLedgerXlsxBuffer(rows, summaryLabel);
    const filename = `tamima-fee-ledger-${day()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (error) {
    console.error('Fee ledger XLSX export error:', error);
    res.status(500).json({ error: 'Gagal mengekspor Administrative Fee Ledger (.xlsx).' });
  }
});

apiRouter.get('/fees/:id/evidence', async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid fee ID.' });
    const [row] = await db
      .select({
        id: feeLedger.id,
        feeNumber: feeLedger.feeNumber,
        evidenceRef: feeLedger.evidenceRef,
        evidenceFileName: feeLedger.evidenceFileName,
        evidenceFileData: feeLedger.evidenceFileData,
        feeBearer: feeLedger.feeBearer,
        clientAuthRef: feeLedger.clientAuthRef,
      })
      .from(feeLedger)
      .where(eq(feeLedger.id, id))
      .limit(1);

    if (!row) return res.status(404).json({ error: 'Fee record not found.' });
    if (req.query.download === '1' && row.evidenceFileData) {
      const m = row.evidenceFileData.match(/^data:(application\/pdf|image\/(png|jpeg|webp));base64,([A-Za-z0-9+/]*={0,2})$/);
      if (!m) return res.status(422).json({ error: 'Stored evidence file is invalid.' });
      const fileName = safeFileName(row.evidenceFileName || `${row.feeNumber}-evidence`);
      res.setHeader('Content-Type', m[1]);
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(Buffer.from(m[3], 'base64'));
    }
    res.json({
      id: row.id,
      feeNumber: row.feeNumber,
      evidenceRef: row.evidenceRef,
      evidenceFileName: row.evidenceFileName,
      hasFile: Boolean(row.evidenceFileData),
      evidenceFileData: row.evidenceFileData,
      feeBearer: row.feeBearer,
      clientAuthRef: row.clientAuthRef,
    });
  } catch (error) {
    console.error('Get fee evidence error:', error);
    res.status(500).json({ error: 'Gagal memuat bukti biaya admin.' });
  }
});

apiRouter.post('/exports/document.xlsx', async (req, res) => {
  try {
    const body = req.body || {};
    const docType = String(body.documentType || 'INVOICE').toUpperCase();
    const docNum = String(body.documentNumber || 'DOCUMENT').replace(/[^\w.-]+/g, '_').slice(0, 80);
    const snapshot = (body.snapshot && typeof body.snapshot === 'object' ? body.snapshot : {}) as Record<string, unknown>;
    const buf =
      docType === 'RECEIPT'
        ? await buildClientReceiptXlsxBuffer(normalizeCashReceipt(snapshot))
        : await buildClientInvoiceXlsxBuffer(normalizeInvoice(snapshot), String(body.documentNumber || docNum));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${docNum}.xlsx"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (error) {
    console.error('Export document XLSX error:', error);
    res.status(500).json({ error: 'Gagal mengekspor dokumen ke .xlsx.' });
  }
});

apiRouter.post('/exports/statement.xlsx', async (req, res) => {
  try {
    const body = req.body || {};
    const filters = body.filters;
    const entries = Array.isArray(body.entries) ? body.entries : [];
    const summary = body.summary;
    if (!filters || !summary) {
      return res.status(400).json({ error: 'Missing statement payload.' });
    }
    const rawName = String(body.filename || `Statement-${filters.tab || 'Report'}-${day()}`).replace(/[^\w.-]+/g, '_').slice(0, 90);
    const rawSig = body.signatories && typeof body.signatories === 'object' ? body.signatories : undefined;
    const sanitizedSignatories = rawSig
      ? {
          receivedByName: String(rawSig.receivedByName ?? '').slice(0, 140),
          receivedByRole: String(rawSig.receivedByRole ?? '').slice(0, 140),
          issuedByName: String(rawSig.issuedByName ?? '').slice(0, 140),
          issuedByRole: String(rawSig.issuedByRole ?? '').slice(0, 140),
          approvedByName: String(rawSig.approvedByName ?? '').slice(0, 140),
          approvedByRole: String(rawSig.approvedByRole ?? '').slice(0, 140),
          showSignature: rawSig.showSignature !== false,
          showStamp: rawSig.showStamp !== false,
        }
      : undefined;
    const rawProfile = body.companyProfile && typeof body.companyProfile === 'object' ? body.companyProfile : undefined;
    const safeSignatureData =
      typeof rawProfile?.signatureData === 'string' && rawProfile.signatureData.length <= 2_000_000
        ? rawProfile.signatureData
        : undefined;
    const safeStampData =
      typeof rawProfile?.stampData === 'string' && rawProfile.stampData.length <= 2_000_000
        ? rawProfile.stampData
        : undefined;
    const buf = await buildStatementXlsxBuffer({
      filters,
      entries,
      summary,
      partyName: body.partyName ? String(body.partyName) : undefined,
      companyName: body.companyName ? String(body.companyName).slice(0, 120) : undefined,
      signatories: sanitizedSignatories,
      includeSignatureBlock: body.includeSignatureBlock !== false,
      companyProfile:
        safeSignatureData || safeStampData
          ? { signatureData: safeSignatureData, stampData: safeStampData }
          : undefined,
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${rawName.endsWith('.xlsx') ? rawName : `${rawName}.xlsx`}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (error) {
    console.error('Export statement XLSX error:', error);
    res.status(500).json({ error: 'Gagal mengekspor Statement ke .xlsx.' });
  }
});

/* ==========================================================================
   PHASE 5 — ACCOUNTING, JOURNAL IMMUTABILITY, FX REVALUATION, BANK RECON
   AND 10 FINANCIAL REPORTING ENDPOINTS
   ========================================================================== */

apiRouter.get('/accounting/overview', async (_req, res) => {
  try {
    await ensureSeed();
    const overview = await db.transaction(async (tx) => queryAccountingHubOverview(tx));
    res.json(overview);
  } catch (error) {
    console.error('Accounting overview error:', error);
    res.status(500).json({ error: 'Gagal memuat data Accounting & General Ledger.' });
  }
});

apiRouter.get('/accounting/journals', async (req, res) => {
  try {
    await ensureSeed();
    const overview = await db.transaction(async (tx) => queryAccountingHubOverview(tx));
    const from = req.query.from ? String(req.query.from) : '';
    const to = req.query.to ? String(req.query.to) : '';
    const sourceType = req.query.sourceType ? String(req.query.sourceType).toUpperCase() : '';
    const status = req.query.status ? String(req.query.status).toUpperCase() : '';
    const q = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

    const filtered = overview.journals.filter((j) => {
      if (from && j.entryDate < from) return false;
      if (to && j.entryDate > to) return false;
      if (sourceType && j.sourceType.toUpperCase() !== sourceType) return false;
      if (status && j.status.toUpperCase() !== status) return false;
      if (q) {
        const hay = `${j.journalNumber} ${j.description} ${j.sourceType} ${j.lines.map((l) => `${l.accountCode} ${l.accountName} ${l.bookingReference}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    res.json({ journals: filtered, integrity: overview.integrity });
  } catch (error) {
    console.error('List journals error:', error);
    res.status(500).json({ error: 'Gagal memuat daftar jurnal.' });
  }
});

apiRouter.post('/accounting/journals', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.entryDate || '')) ? String(b.entryDate) : day();
    const result = await db.transaction(async (tx) =>
      postManualJournalEntry(tx, {
        entryDate,
        description: String(b.description || ''),
        sourceType: b.sourceType ? String(b.sourceType) : 'MANUAL_ADJUSTMENT',
        bookingId: parsePositiveInt(b.bookingId) ?? null,
        partyId: parsePositiveInt(b.partyId) ?? null,
        lines: Array.isArray(b.lines) ? b.lines : [],
        actorUid: actor.uid,
        actorEmail: actor.email,
      })
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Post manual journal error:', error);
    res.status(500).json({ error: 'Gagal memposting jurnal manual.' });
  }
});

apiRouter.post('/accounting/journals/:id/reverse', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid journal ID.' });
    const b = req.body || {};
    const reversalDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.reversalDate || '')) ? String(b.reversalDate) : day();
    const result = await db.transaction(async (tx) =>
      reverseJournalEntryById(tx, {
        journalEntryId: id,
        reversalDate,
        reason: String(b.reason || ''),
        actorUid: actor.uid,
        actorEmail: actor.email,
      })
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Reverse journal error:', error);
    res.status(500).json({ error: 'Gagal melakukan reversal jurnal.' });
  }
});

apiRouter.post('/accounting/journals/draft', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.entryDate || '')) ? String(b.entryDate) : day();
    const result = await db.transaction(async (tx) =>
      createDraftJournalEntry(tx, {
        entryDate,
        description: String(b.description || ''),
        sourceType: b.sourceType ? String(b.sourceType) : 'MANUAL_ADJUSTMENT',
        bookingId: parsePositiveInt(b.bookingId) ?? null,
        partyId: parsePositiveInt(b.partyId) ?? null,
        lines: Array.isArray(b.lines) ? b.lines : [],
        actorUid: actor.uid,
        actorEmail: actor.email,
      })
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Create draft journal error:', error);
    res.status(500).json({ error: 'Gagal membuat draft jurnal.' });
  }
});

apiRouter.post('/accounting/journals/:id/approve', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid journal ID.' });
    const b = req.body || {};
    const journalEntry = await db.transaction(async (tx) =>
      approveJournalEntryById(tx, {
        journalEntryId: id,
        actorUid: actor.uid,
        actorEmail: actor.email,
        reason: b.reason ? String(b.reason) : undefined,
      })
    );
    res.json({ journalEntry });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Approve journal error:', error);
    res.status(500).json({ error: 'Gagal menyetujui draft jurnal.' });
  }
});

apiRouter.post('/accounting/journals/:id/post', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid journal ID.' });
    const b = req.body || {};
    const journalEntry = await db.transaction(async (tx) =>
      postApprovedJournalEntryById(tx, {
        journalEntryId: id,
        actorUid: actor.uid,
        actorEmail: actor.email,
        reason: b.reason ? String(b.reason) : undefined,
      })
    );
    res.json({ journalEntry });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Post approved journal error:', error);
    res.status(500).json({ error: 'Gagal memposting jurnal yang telah disetujui.' });
  }
});

// Strict Immutability Guard: Posted/Approved/Reversed journals cannot be edited or deleted
for (const method of ['patch', 'put'] as const) {
  apiRouter[method]('/accounting/journals/:id', async (req, res) => {
    const id = parsePositiveInt(req.params.id) || 0;
    try {
      await db.transaction(async (tx) => {
        await recordImmutableJournalAttempt(tx, {
          journalEntryId: id,
          method: req.method,
          actorUid: getVerifiedActor(req).uid,
        });
      });
    } catch {
      // Ignore audit failures if DB unreachable
    }
    res.status(409).json({
      error: 'Jurnal akuntansi bersifat permanen (immutable) dan tidak boleh diubah atau dihapus. Gunakan Reverse Journal untuk koreksi.',
      code: 'JOURNAL_IMMUTABLE',
    });
  });
}

apiRouter.delete('/accounting/journals/:id', requireRole('admin', 'finance'), async (req, res) => {
  const id = parsePositiveInt(req.params.id) || 0;
  if (!id) return res.status(400).json({ error: 'Invalid journal ID.' });
  const actor = getVerifiedActor(req);
  try {
    await db.transaction(async (tx) => {
      await discardDraftJournalEntryById(tx, {
        journalEntryId: id,
        actorUid: actor.uid,
        actorEmail: actor.email,
        reason: req.body?.reason ? String(req.body.reason) : undefined,
      });
    });
    return res.json({ ok: true, discarded: true });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      if (error.code === 'JOURNAL_IMMUTABLE') {
        try {
          await db.transaction(async (tx) => {
            await recordImmutableJournalAttempt(tx, {
              journalEntryId: id,
              method: 'DELETE',
              actorUid: actor.uid,
            });
          });
        } catch {
          // ignore secondary audit failure
        }
      }
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Delete journal error:', error);
    return res.status(500).json({ error: 'Gagal menghapus draft jurnal.' });
  }
});

apiRouter.get('/accounting/periods', async (_req, res) => {
  try {
    await ensureSeed();
    const periods = await db.transaction(async (tx) => listFiscalPeriods(tx));
    res.json({ periods });
  } catch (error) {
    console.error('List fiscal periods error:', error);
    res.status(500).json({ error: 'Gagal memuat periode akuntansi.' });
  }
});

apiRouter.post('/accounting/periods/:code/close', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const period = await db.transaction(async (tx) =>
      closeFiscalPeriod(tx, {
        periodCode: req.params.code,
        actorUid: actor.uid,
        actorEmail: actor.email,
        reason: b.reason ? String(b.reason).slice(0, 300) : undefined,
      })
    );
    res.json({ period });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Close fiscal period error:', error);
    res.status(500).json({ error: 'Gagal menutup periode akuntansi.' });
  }
});

apiRouter.post('/accounting/periods/:code/reopen', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const period = await db.transaction(async (tx) =>
      reopenFiscalPeriod(tx, {
        periodCode: req.params.code,
        actorUid: actor.uid,
        actorEmail: actor.email,
        reason: String(b.reason || ''),
      })
    );
    res.json({ period });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Reopen fiscal period error:', error);
    res.status(500).json({ error: 'Gagal membuka kembali periode akuntansi.' });
  }
});

apiRouter.post('/accounting/fx-rates', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const saved = await db.transaction(async (tx) =>
      upsertFxRate(tx, {
        baseCurrency: String(b.baseCurrency || '').toUpperCase() as 'USD' | 'SAR',
        rateType: b.rateType ? String(b.rateType) : 'CLOSING',
        rate: Number(b.rate),
        effectiveDate: /^\d{4}-\d{2}-\d{2}$/.test(String(b.effectiveDate || '')) ? String(b.effectiveDate) : day(),
        source: b.source ? String(b.source) : 'MANUAL',
        actorUid: actor.uid,
      })
    );
    res.status(201).json({ fxRate: saved });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Save FX rate error:', error);
    res.status(500).json({ error: 'Gagal menyimpan kurs FX.' });
  }
});

apiRouter.get('/accounting/fx-revaluation/preview', async (req, res) => {
  try {
    await ensureSeed();
    const asOfDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.asOfDate || '')) ? String(req.query.asOfDate) : day();
    const usdClosingRate = Number(req.query.usdClosingRate) || getDefaultManualRate('USD');
    const sarClosingRate = Number(req.query.sarClosingRate) || getDefaultManualRate('SAR');
    const preview = await db.transaction(async (tx) =>
      previewUnrealizedFxRevaluation(tx, { asOfDate, usdClosingRate, sarClosingRate })
    );
    res.json(preview);
  } catch (error) {
    console.error('FX revaluation preview error:', error);
    res.status(500).json({ error: 'Gagal menghitung preview revaluasi FX.' });
  }
});

apiRouter.post('/accounting/fx-revaluation', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const revaluationDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.revaluationDate || '')) ? String(b.revaluationDate) : day();
    const usdClosingRate = Number(b.usdClosingRate);
    const sarClosingRate = Number(b.sarClosingRate);
    if (!Number.isFinite(usdClosingRate) || usdClosingRate <= 0 || !Number.isFinite(sarClosingRate) || sarClosingRate <= 0) {
      return res.status(400).json({ error: 'Kurs penutup USD dan SAR wajib > 0.' });
    }
    const result = await db.transaction(async (tx) =>
      executeUnrealizedFxRevaluation(tx, {
        revaluationDate,
        usdClosingRate,
        sarClosingRate,
        autoReverseNextMonth: b.autoReverseNextMonth === true,
        actorUid: actor.uid,
        actorEmail: actor.email,
      })
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Execute FX revaluation error:', error);
    res.status(500).json({ error: 'Gagal memposting revaluasi FX akhir periode.' });
  }
});

// Bank Reconciliation Endpoints
apiRouter.get('/accounting/bank-reconciliations', async (_req, res) => {
  try {
    await ensureSeed();
    const data = await db.transaction(async (tx) => listBankStatements(tx));
    res.json(data);
  } catch (error) {
    console.error('List bank statements error:', error);
    res.status(500).json({ error: 'Gagal memuat data rekonsiliasi bank.' });
  }
});

apiRouter.post('/accounting/bank-reconciliations', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const accountId = parsePositiveInt(b.accountId);
    if (!accountId) return res.status(400).json({ error: 'Pilih akun bank yang valid.' });
    const result = await db.transaction(async (tx) =>
      createBankStatementWithLines(tx, {
        accountId,
        statementMonth: String(b.statementMonth || ''),
        openingBalance: b.openingBalance ?? 0,
        closingBalance: b.closingBalance,
        lines: Array.isArray(b.lines) ? b.lines : undefined,
        csvText: typeof b.csvText === 'string' ? b.csvText : undefined,
        actorUid: actor.uid,
        actorEmail: actor.email,
      })
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Create bank statement error:', error);
    res.status(500).json({ error: 'Gagal menyimpan rekening koran.' });
  }
});

apiRouter.post('/accounting/bank-reconciliations/:id/auto-match', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid statement ID.' });
    const result = await db.transaction(async (tx) =>
      autoMatchBankStatement(tx, {
        statementId: id,
        actorUid: actor.uid,
      })
    );
    res.json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Auto-match bank statement error:', error);
    res.status(500).json({ error: 'Gagal menjalankan auto-match.' });
  }
});

apiRouter.post('/accounting/bank-reconciliations/:id/match', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    const b = req.body || {};
    const lineId = parsePositiveInt(b.lineId);
    if (!id || !lineId) return res.status(400).json({ error: 'Invalid statement or line ID.' });
    const line = await db.transaction(async (tx) =>
      matchBankStatementLine(tx, {
        statementId: id,
        lineId,
        paymentId: parsePositiveInt(b.paymentId) ?? null,
        journalLineId: parsePositiveInt(b.journalLineId) ?? null,
        actorUid: actor.uid,
      })
    );
    res.json({ line });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Match bank line error:', error);
    res.status(500).json({ error: 'Gagal mencocokkan mutasi bank.' });
  }
});

apiRouter.post('/accounting/bank-reconciliations/:id/unmatch', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    const lineId = parsePositiveInt(req.body?.lineId);
    if (!id || !lineId) return res.status(400).json({ error: 'Invalid statement or line ID.' });
    const line = await db.transaction(async (tx) =>
      unmatchBankStatementLine(tx, {
        statementId: id,
        lineId,
        actorUid: actor.uid,
      })
    );
    res.json({ line });
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Unmatch bank line error:', error);
    res.status(500).json({ error: 'Gagal membatalkan pencocokan mutasi bank.' });
  }
});

apiRouter.post('/accounting/bank-reconciliations/:id/book-fee', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    const b = req.body || {};
    const lineId = parsePositiveInt(b.lineId);
    if (!id || !lineId) return res.status(400).json({ error: 'Invalid statement or line ID.' });
    const result = await db.transaction(async (tx) =>
      bookBankStatementFee(tx, {
        statementId: id,
        lineId,
        feeAccountCode: b.feeAccountCode ? String(b.feeAccountCode) : undefined,
        fxRateToIdr: b.fxRateToIdr ? Number(b.fxRateToIdr) : undefined,
        evidenceRef: b.evidenceRef ? String(b.evidenceRef) : undefined,
        actorUid: actor.uid,
      })
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Book bank fee error:', error);
    res.status(500).json({ error: 'Gagal membukukan biaya admin bank.' });
  }
});

apiRouter.post('/accounting/bank-reconciliations/:id/finalize', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid statement ID.' });
    const b = req.body || {};
    const result = await db.transaction(async (tx) =>
      finalizeBankStatement(tx, {
        statementId: id,
        actorUid: actor.uid,
        forceWithVarianceNote: b.forceWithVarianceNote ? String(b.forceWithVarianceNote) : undefined,
      })
    );
    res.json(result);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Finalize bank reconciliation error:', error);
    res.status(500).json({ error: 'Gagal memfinalisasi rekonsiliasi bank.' });
  }
});

// 10 Financial Reports Endpoints (JSON + XLSX Export)
apiRouter.get('/accounting/reports/:reportType/export.xlsx', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const reportType = String(req.params.reportType || '').toLowerCase() as Phase5ReportType;
    if (!PHASE5_REPORT_TYPES.has(reportType)) {
      return res.status(404).json({ error: `Laporan "${reportType}" tidak ditemukan.` });
    }
    const payload = await db.transaction(async (tx) =>
      generatePhase5Report(tx, reportType, {
        from: req.query.from ? String(req.query.from) : undefined,
        to: req.query.to ? String(req.query.to) : undefined,
        currency: req.query.currency ? String(req.query.currency) : undefined,
        partyId: parsePositiveInt(req.query.partyId) ?? undefined,
        accountId: parsePositiveInt(req.query.accountId) ?? undefined,
        status: req.query.status ? String(req.query.status) : undefined,
      })
    );
    const buf = await buildPhase5ReportXlsxBuffer(payload);
    const filename = `tamima-report-${reportType}-${day()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Export report XLSX error:', error);
    res.status(500).json({ error: 'Gagal mengekspor laporan keuangan ke Excel.' });
  }
});

apiRouter.get('/accounting/reports/:reportType', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const reportType = String(req.params.reportType || '').toLowerCase() as Phase5ReportType;
    if (!PHASE5_REPORT_TYPES.has(reportType)) {
      return res.status(404).json({ error: `Laporan "${reportType}" tidak ditemukan.` });
    }
    const payload = await db.transaction(async (tx) =>
      generatePhase5Report(tx, reportType, {
        from: req.query.from ? String(req.query.from) : undefined,
        to: req.query.to ? String(req.query.to) : undefined,
        currency: req.query.currency ? String(req.query.currency) : undefined,
        partyId: parsePositiveInt(req.query.partyId) ?? undefined,
        accountId: parsePositiveInt(req.query.accountId) ?? undefined,
        status: req.query.status ? String(req.query.status) : undefined,
      })
    );
    res.json(payload);
  } catch (error) {
    if (error instanceof AccountingServiceError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Generate report error:', error);
    res.status(500).json({ error: 'Gagal menyusun laporan keuangan.' });
  }
});

// CRM Consolidation: Service Packages & Single-Master Party Segments (stored in app_settings)
const SERVICE_PACKAGES_SETTING_KEY = 'service_packages';
const PARTY_SEGMENTS_SETTING_KEY = 'party_segments';

async function loadJsonSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  if (!row?.value) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

async function saveJsonSetting(key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value);
  await db
    .insert(appSettings)
    .values({ key, value: serialized })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: serialized } });
}

apiRouter.get('/crm/packages', async (_req, res) => {
  try {
    await ensureSeed();
    const raw = await loadJsonSetting<unknown>(SERVICE_PACKAGES_SETTING_KEY, []);
    res.json({ packages: normalizeServicePackagesList(raw) });
  } catch (error) {
    console.error('Load CRM packages error:', error);
    res.status(500).json({ error: 'Unable to load service packages.' });
  }
});

apiRouter.post('/crm/packages', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const check = validateServicePackageInput(req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const existing = normalizeServicePackagesList(
      await loadJsonSetting<unknown>(SERVICE_PACKAGES_SETTING_KEY, [])
    );
    const idx = existing.findIndex((item) => item.id === check.pkg.id);
    const duplicateCode = existing.find(
      (item, i) => i !== idx && item.code.toUpperCase() === check.pkg.code.toUpperCase()
    );
    if (duplicateCode) {
      return res.status(409).json({ error: `Package code "${check.pkg.code}" is already in use.` });
    }
    let next: ServicePackage[];
    if (idx >= 0) {
      next = existing.map((item, i) => (i === idx ? check.pkg : item));
    } else {
      if (existing.length >= 200) {
        return res.status(400).json({ error: 'Maximum of 200 service packages reached.' });
      }
      next = [check.pkg, ...existing];
    }
    await saveJsonSetting(SERVICE_PACKAGES_SETTING_KEY, next);
    logSecurityEvent({
      level: 'info',
      event: 'crm.package.saved',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetType: 'service_package',
      targetId: check.pkg.id,
      detail: { code: check.pkg.code, mode: idx >= 0 ? 'update' : 'create' },
    });
    res.status(idx >= 0 ? 200 : 201).json({ package: check.pkg, packages: next });
  } catch (error) {
    console.error('Save CRM package error:', error);
    res.status(500).json({ error: 'Unable to save service package.' });
  }
});

apiRouter.delete('/crm/packages/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const targetId = String(req.params.id || '').trim();
    if (!targetId || targetId.length > 64) {
      return res.status(400).json({ error: 'Invalid package ID.' });
    }
    const existing = normalizeServicePackagesList(
      await loadJsonSetting<unknown>(SERVICE_PACKAGES_SETTING_KEY, [])
    );
    const next = existing.filter((item) => item.id !== targetId);
    if (next.length === existing.length) {
      return res.status(404).json({ error: 'Service package not found.' });
    }
    await saveJsonSetting(SERVICE_PACKAGES_SETTING_KEY, next);
    logSecurityEvent({
      level: 'info',
      event: 'crm.package.deleted',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetType: 'service_package',
      targetId: targetId,
    });
    res.json({ packages: next });
  } catch (error) {
    console.error('Delete CRM package error:', error);
    res.status(500).json({ error: 'Unable to delete service package.' });
  }
});

apiRouter.get('/crm/party-segments', async (_req, res) => {
  try {
    await ensureSeed();
    const raw = await loadJsonSetting<Record<string, unknown>>(PARTY_SEGMENTS_SETTING_KEY, {});
    const segments: Record<string, 'customer' | 'agent'> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (/^\d+$/.test(k) && (v === 'customer' || v === 'agent')) {
          segments[k] = v;
        }
      }
    }
    res.json({ segments });
  } catch (error) {
    console.error('Load party segments error:', error);
    res.status(500).json({ error: 'Unable to load partner classifications.' });
  }
});

apiRouter.patch('/crm/parties/:id/segment', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureSeed();
    const actor = getVerifiedActor(req);
    const id = parsePositiveInt(req.params.id);
    const segment = String(req.body?.segment || '').trim().toLowerCase();
    if (!id) return res.status(400).json({ error: 'Valid party ID is required.' });
    if (segment !== 'customer' && segment !== 'agent') {
      return res.status(400).json({ error: 'Segment must be "customer" or "agent".' });
    }
    const [party] = await db.select().from(parties).where(eq(parties.id, id));
    if (!party) return res.status(404).json({ error: 'Partner record not found.' });
    if (party.kind !== 'client') {
      return res.status(400).json({ error: 'Only client/agent records can be classified as customer or B2B agent.' });
    }
    const currentRaw = await loadJsonSetting<Record<string, unknown>>(PARTY_SEGMENTS_SETTING_KEY, {});
    const next: Record<string, 'customer' | 'agent'> = {};
    if (currentRaw && typeof currentRaw === 'object' && !Array.isArray(currentRaw)) {
      for (const [k, v] of Object.entries(currentRaw)) {
        if (/^\d+$/.test(k) && (v === 'customer' || v === 'agent')) {
          next[k] = v;
        }
      }
    }
    next[String(id)] = segment;
    await saveJsonSetting(PARTY_SEGMENTS_SETTING_KEY, next);
    logSecurityEvent({
      level: 'info',
      event: 'crm.party_segment.updated',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetType: 'party',
      targetId: id,
      detail: { segment },
    });
    res.json({ partyId: id, segment, segments: next });
  } catch (error) {
    console.error('Update party segment error:', error);
    res.status(500).json({ error: 'Unable to update partner classification.' });
  }
});
