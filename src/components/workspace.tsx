"use client";

import { apiFetch } from "@/lib/api-auth";
import { useElementHeightVar, useScreenSync } from "@/lib/use-screen-sync";
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { EmptyState, ErrorState, FeedbackToast, PageLoadingState, ThemeToggleButton, useTamimaTheme } from "@/components/ui-states";
import { FontSettingsPopover } from "@/components/font-settings-control";
import { BatchActionBar, downloadBatchCsv, ROW_ICON_BTN, ROW_ICON_BTN_ACCENT, ROW_ICON_BTN_SUCCESS, ROW_ICON_BTN_WARNING, useTableSelection } from "@/components/table-batch-kit";
import { Activity, Archive, ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, Building2, CalendarDays, CalendarRange, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, Clock, CreditCard, Download, Eye, EyeOff, FileBarChart2, FileSpreadsheet, FileText, Filter, HardDrive, LayoutDashboard, LayoutGrid, Menu, MoreHorizontal, PanelLeftClose, PanelLeftOpen, PenTool, Plus, Printer, RotateCcw, Search, Settings2, Target, Users, Wallet, X, Plane, Hotel, Stamp, TrainFront, BusFront, QrCode, Paperclip, ReceiptText, Bot, Send, ArrowLeftRight, ScanLine, UsersIcon, Upload, TrendingUp, TrendingDown, DollarSign, Layers, ShieldCheck, AlertCircle, AlertTriangle, MessageSquareText, Copy, MessageCircle, Mail, ExternalLink, Sparkles, Smartphone } from "lucide-react";
import {
  SERVICE_FORMULAS,
  SERVICE_KEYS,
  isServiceKey,
  getServiceDisplayLabel,
  isOtherService,
  normalizeServiceKey,
  visaArmadaPerPax,
  HOTEL_CITIES,
  HOTEL_PROPERTY_TYPES,
  HOTEL_ROOM_TYPES,
  HOTEL_ROOM_TYPE_LABELS,
  VILLA_MAX_PAX_PER_UNIT,
  COMMON_FLIGHT_ROUTES,
  COMMON_ARMADA_ROUTES,
  computeHotelRoomItems,
  computeLaComponents,
  computeLaSummaryItems,
  computeBookingAdjustments,
  createDefaultLaSummaryItem,
  createOtherComponentItem,
  detectLaDoubleBookings,
  isLaSummaryMode,
  LA_COMPONENT_TYPE_LABELS,
  addDays,
  computeDateTimeDuration,
  computeDurationDays,
  normalizeTimeHHmm,
  computeTenorSchedule,
  computeActualCashTenorSummary,
  getDefaultManualRate,
  extractPaymentTenorFromBooking,
  evaluateVendorPayoutGuard,
  DEFAULT_MANUAL_KURS,
  computeBookingSideProgress,
  convertPaymentToOriginCurrency,
  resolveBookingOriginCurrency,
  resolveBookingOriginRate,
  computeBookingAverageTransactionRate,
  computePaymentAdminFeeBaseIdr,
  computeCompanyExpenseAdminFeeBaseIdr,
  computePaymentCashDeltaIdr,
  isAdminFeeExpenseAccountCode,
  resolveDefaultAdminAllocationAccount,
  sortAdminAllocationAccounts,
  resolvePaymentDestinationLabel,
  resolvePaymentSourceLabel,
  isRemittanceAdminFeePayment,
  isAgentAdminFeeChargePayment,
  isPaymentAdminFeeChargedToAgent,
  extractAgentAdminChargeMeta,
  extractPaymentAdminFeeNote,
  isAdminFeeLinkedToBookingRef,
  isPaymentPendingVendorDelivery,
  computeRemittanceMinAdminFeeBaseIdr,
  formatPaymentPct,
  isBookingCancelled,
  extractLaB2bLink,
  isBookingRevenueIncludedInLaB2b,
  isPaymentVoidedOrReversal,
  isPaymentVoided,
  isPaymentReversal,
  extractBookingContactPerson,
  extractBookingHcnResv,
  normalizeContactPersonName,
  normalizeContactPersonPhone,
  normalizeHcnResvNumber,
  sanitizeExternalDocumentNumber,
  sanitizeExternalPaymentMethod,
  hasServiceCompositionOrPrice,
  type BookingAdjustmentItem,
  type DocumentAudience,
  type HotelPropertyType,
  type HotelRoomItem,
  type LaBookingMode,
  type LaComponentItem,
  type LaComponentType,
  type LaDoubleBookingConflict,
  type LaSummaryLineItem,
  type ServiceDetails,
  type ServiceKey,
  type PaymentTenor,
  type PaymentTenorType,
  type PaymentTenorMilestone,
  TRIP_TYPE_OPTIONS,
  SEAT_CLASS_OPTIONS,
  formatTripTypeLabel,
  formatSeatClassLabel,
  type TripType,
  type SeatClass,
} from "@/lib/calc";
import {
  buildClFromBooking,
  buildInvoiceFromBooking,
  buildInvoiceLinesFromBooking,
  buildReceiptFromBookingOrPayment,
  buildVoucherFromBooking,
  computeLine,
  nightsBetween,
  normalizeInvoice,
  normalizeInvoiceCurrency,
  normalizeConfirmationLetter,
  normalizeCashReceipt,
  normalizeReservationVoucher,
  type InvoiceCurrency,
  type InvoiceSnapshot,
  type ConfirmationLetterSnapshot,
  type CashReceiptSnapshot,
  type ReservationVoucherSnapshot,
  type DocumentDesignSettings,
} from "@/lib/invoice";
import {
  getBookingTemporalInfo,
  getServiceIcon,
  getServiceBadgeColor,
  getBookingBriefDetail,
  BookingHoverSummaryTooltip,
  formatCurrency,
} from "@/components/booking-helpers";
import { OtherComponentsEditor } from "@/components/other-components-editor";
import { TripRouteFields } from "@/components/trip-route-fields";
import { LaSummaryItemsEditor } from "@/components/la-summary-items-editor";
import type { VerifiedSessionUser } from "@/components/auth-gate";
import type { FeeCategory } from "@/lib/multi-currency-payment-engine";
import {
  computeStatementData,
  formatStatementDescription,
  resolveDefaultLedgerSignatories,
  sanitizeStatementMilestone,
  type FeeLedgerSummaryLike,
  type JournalEntrySummaryLike,
  type LedgerSignatories,
  type StatementFilterState,
  type StatementType,
} from "@/lib/statement-calc";
import {
  LedgerSignatureBlock,
  LedgerSignatoryControls,
} from "@/components/ledger-signatories";
import {
  doesBookingOverlapRange,
  getBookingStatusBadgeTone,
  getBookingStatusOptions,
  getLocalTodayYmd,
  isDateInRange,
  matchesBookingStatus,
  resolveGlobalDateRange,
  type GlobalDatePreset,
  type GlobalDateRange,
} from "@/lib/date-range";
import {
  BOARD_BASIS_OPTIONS,
  buildPackageInfoSummaryText,
  extractPackageInfoFromBooking,
  getServiceFormMeta,
  saveBookingPaketInfoCache,
  upsertVisaPackageFromBooking,
  type InvoicePackageInfoMeta,
} from "@/lib/service-form-config";
import { summarizeLeadDashboard, type BusinessLead } from "@/lib/lead-tracker";
import { isRouteRelevantForBooking } from "@/lib/product-components";
import BookingAdjustmentsEditor from "@/components/booking-adjustments-editor";
import { lazyWithRetry } from "@/lib/lazy-with-retry";

const BookingModule = lazy(() => import("@/components/booking-module").then((m) => ({ default: m.BookingModule })));
const BookingDetailSlideOver = lazy(() => import("@/components/booking-module").then((m) => ({ default: m.BookingDetailSlideOver })));
const DocumentTemplateViewerModal = lazy(() => import("@/components/document-templates").then((m) => ({ default: m.DocumentTemplateViewerModal })));
const ModernInvoiceBuilderModal = lazy(() => import("@/components/modern-commercial-invoice").then((m) => ({ default: m.ModernInvoiceBuilderModal })));
const InvoiceForm = lazy(() => import("@/components/invoice-form").then((m) => ({ default: m.InvoiceForm })));
const StatementPreviewModal = lazy(() => import("@/components/statement-template").then((m) => ({ default: m.StatementPreviewModal })));
const FeeLedgerPanel = lazy(() => import("@/components/fee-ledger-panel").then((m) => ({ default: m.FeeLedgerPanel })));
const AccountingHub = lazy(() => import("@/components/accounting-hub").then((m) => ({ default: m.AccountingHub })));
const HhrImportPage = lazy(() => import("@/components/hhr-import").then((m) => ({ default: m.HhrImportPage })));
const HhrTicketsPage = lazy(() => import("@/components/hhr-ticket-view").then((m) => ({ default: m.HhrTicketsPage })));
const HhrManagePage = lazy(() => import("@/components/hhr-manage").then((m) => ({ default: m.HhrManagePage })));
const HhrScannerPage = lazy(() => import("@/components/hhr-scanner").then((m) => ({ default: m.HhrScannerPage })));
const HhrAuditPage = lazy(() => import("@/components/hhr-audit").then((m) => ({ default: m.HhrAuditPage })));
const MobileBoardingPassPage = lazy(() => import("@/components/mobile-boarding-pass").then((m) => ({ default: m.MobileBoardingPassPage })));
const MobileBoardingPassModal = lazy(() => import("@/components/mobile-boarding-pass").then((m) => ({ default: m.MobileBoardingPassModal })));
const VisaPackageInfoModule = lazy(() => import("@/components/visa-package-info").then((m) => ({ default: m.VisaPackageInfoModule })));
const StorageVaultPage = lazy(() => import("@/components/storage-vault").then((m) => ({ default: m.StorageVaultPage })));
const LeadTrackerPage = lazy(() => import("@/components/lead-tracker").then((m) => ({ default: m.LeadTrackerPage })));
const PaymentCorrectionModal = lazy(() => import("@/components/payment-correction-modal"));
const MasterBookingModal = lazy(() => import("@/components/master-booking-modal"));
const ErpDashboardAnalytics = lazy(() => import("@/components/erp-dashboard-analytics").then((m) => ({ default: m.ErpDashboardAnalytics })));
const ErpGlobalSearchModal = lazy(() => import("@/components/erp-global-search").then((m) => ({ default: m.ErpGlobalSearchModal })));
const CrmHub = lazy(() => import("@/components/crm-hub").then((m) => ({ default: m.CrmHub })));
const UmrahOpsHub = lazyWithRetry(() => import("@/components/umrah-ops-hub").then((m) => ({ default: m.UmrahOpsHub })));
const TravelDocsHub = lazy(() => import("@/components/travel-docs-hub").then((m) => ({ default: m.TravelDocsHub })));
const CashDeskHub = lazy(() => import("@/components/cash-desk-hub").then((m) => ({ default: m.CashDeskHub })));
const RefundSaldoHub = lazy(() => import("@/components/refund-saldo-hub").then((m) => ({ default: m.RefundSaldoHub })));
const ManagementReportsHub = lazy(() => import("@/components/management-reports-hub").then((m) => ({ default: m.ManagementReportsHub })));
const ApprovalsOcrHub = lazy(() => import("@/components/approvals-ocr-hub").then((m) => ({ default: m.ApprovalsOcrHub })));
const SettingsAdminHub = lazy(() => import("@/components/settings-admin-hub").then((m) => ({ default: m.SettingsAdminHub })));
const LiveCalendarHub = lazy(() => import("@/components/live-calendar-hub").then((m) => ({ default: m.LiveCalendarHub })));
const LiveOpsSettingsPanel = lazy(() => import("@/components/live-ops-settings-panel").then((m) => ({ default: m.LiveOpsSettingsPanel })));
const HotelAgreementModal = lazy(() => import("@/components/hotel-agreement-modal").then((m) => ({ default: m.HotelAgreementModal })));
const InvoiceEsignModal = lazy(() => import("@/components/invoice-esign-modal").then((m) => ({ default: m.InvoiceEsignModal })));
import type { InvoiceEsignDraftSeed } from "@/components/invoice-esign-modal";
import { extractHotelAgreementFromDetails, getHotelAgreementBadgeClasses } from "@/lib/hotel-agreement";
import { LiveWorldClockStrip } from "@/components/live-world-clocks";
import {
  getDateKeyInTimeZone,
  loadLiveOpsPrefs,
  saveLiveOpsPrefs,
  subscribeLiveOpsPrefs,
  type LiveCalendarViewMode,
  type LiveOpsPrefs,
} from "@/lib/live-clock-settings";
import { findDuplicateParties, type BookingSeedFromPackage } from "@/lib/crm-consolidation";
import {
  ERP_NAV_GROUPS,
  canRoleAccessPage,
  canRoleAccessSettingsTab,
  filterNavGroupsForRole,
  parseTravelDocsTab,
  resolveActiveNav,
  resolvePermissionsForRole,
  type ErpGroupId,
} from "@/lib/erp-nav";
import { DEFAULT_ACCESS_MATRIX, type AccessMatrix } from "@/lib/admin-settings";
import { ErpUserMenu } from "@/components/erp-user-menu";
import { LaB2bLinkField, type LaB2bLinkFieldValue } from "@/components/la-b2b-link-field";

function LazyModuleFallback() {
  return (
    <div className="panel" style={{ padding: "24px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>
      Memuat modul…
    </div>
  );
}
import {
  type PaperSize,
  type PrintOrientationMode,
} from "@/lib/print-layout";
import {
  FloatingPrintPreviewModal,
  type PreviewExportFormat,
} from "@/components/print-preview-modal";
import { buildGenericPreviewWhatsAppContext } from "@/lib/whatsapp-draft";
import { TableExportButton } from "@/components/table-export-button";
import {
  auth,
  testConnection,
  signInWithGooglePopup,
  signOutFirebase,
  completeGoogleRedirectSignIn,
  onAuthStateChanged,
  subscribeBookingDocumentRefs,
  subscribeJamaahManifests,
  type BookingDocumentRef,
  type JamaahManifestEntry,
  type User as FirebaseUser,
} from "@/lib/firebase";
import {
  clearWorkspaceOfflineSnapshot,
  loadWorkspaceOfflineSnapshot,
  openExternalUrlAndroidSafe,
  saveWorkspaceOfflineSnapshot,
} from "@/lib/android-app";
import {
  AndroidAppSettingsCard,
  OfflineIndicator,
  PWAInstallButton,
} from "@/components/pwa-install";
import {
  summarizeDashboardDocAlerts,
  type PostgresDocumentSummary,
} from "@/lib/doc-alerts";
import {
  MotionProvider,
  useLenisSmoothScroll,
  useGsapStaggerEntrance,
} from "@/components/motion-primitives";
import {
  useAutoSelectOnFocus,
  useEnterApproveShortcut,
} from "@/lib/input-ux";
import {
  DashboardDocAlerts,
  ActionNotificationsPopover,
} from "@/components/dashboard-doc-alerts";
import { HotelAutocomplete } from "@/components/hotel-autocomplete";
import {
  DEFAULT_HOTEL_MASTER,
  parseHotelMasterUploadText,
  type HotelMasterItem,
} from "@/lib/hotel-master";

type Party = {
  id: number; name: string; kind: string; code: string; status: string;
  email: string | null; phone: string | null; address: string | null; city: string | null; country: string | null; website: string | null; taxNumber: string | null;
  picName: string | null; picRole: string | null; picPhone: string | null; picEmail: string | null;
  billingAddress: string | null; paymentTerms: number; preferredCurrency: string;
  bankName: string | null; bankAccountName: string | null; bankAccountNumber: string | null;
};
type Account = { id: number; code: string; name: string; type: string; currency: string; openingBalance: string };
type Booking = { id: number; reference: string; service: string; description: string; clientId: number | null; vendorId: number | null; currency: string; clientCurrency: string; vendorCurrency: string; sell: string; hpp: string; clientContractRate?: string | null; vendorContractRate?: string | null; rateLockedAt?: string | null; serviceDetails: string | null; invoiceDate: string; status: string };
type Remittance = {
  id: number; name: string; code: string; status: string;
  email: string | null; phone: string | null; address: string | null; city: string | null; country: string | null;
  picName: string | null; picRole: string | null; picPhone: string | null; picEmail: string | null;
  bankName: string | null; bankAccountName: string | null; bankAccountNumber: string | null;
  defaultRate: string | null;
  minAdminFee?: string | number | null;
  adminFeeCurrency?: string | null;
  minExchangeAmountSar?: string | number | null;
  feeNote: string | null;
};
type Transfer = {
  id: number; paymentId: number; remittanceId: number; status: string;
  workflowStage?: string | null;
  requestedSarAmount?: string | number | null;
  exchangeRate?: string | number | null;
  adminFeeBaseIdr?: string | number | null;
  vendorId?: number | null;
  vendorName?: string | null;
  vendorBillingAddress?: string | null;
  invoiceReference?: string | null;
  deliveryNote?: string | null;
  recipientName?: string | null;
  sentDate: string; confirmedDate: string | null; notes: string | null;
};
type Payment = { id: number; number: string; direction: string; transactionDate: string; partyId: number; bookingId: number | null; description: string; currency: string; amount: string; actualRate: string; baseAmount: string; originCurrency?: string | null; originRate?: string | null; originAmount?: string | null; method: string; accountId: number; adminFee?: string | number | null; adminFeeCurrency?: string | null; adminFeeRate?: string | number | null; adminFeeBaseAmount?: string | number | null; adminFeeAllocationAccountId?: number | null; grossAmount?: string | number | null; feeAmount?: string | number | null; netAmount?: string | number | null; feeBearer?: string | null; vendorSettlementModel?: string | null; journalEntryId?: number | null; bankOutflowAmount?: string | number | null; bankOutflowBaseIdr?: string | number | null; sourceAccountId?: number | null; sourceAccountName?: string | null; destinationAccountId?: number | null; destinationAccountName?: string | null; termin: number | null; approvalStatus: string; notes: string | null; attachmentName: string | null };
type CompanyProfile = { companyName: string; legalName: string; registrationNumber: string; taxNumber: string; email: string; phone: string; fax: string; website: string; address: string; city: string; country: string; postalCode: string; bankName: string; bankAccountName: string; bankAccountNumber: string; iban: string; invoiceFooter: string; productDetail: string; termsText: string; importantNotice: string; logoData?: string; faviconData?: string; stampData?: string; signatureData?: string; signerName?: string; signerRole?: string; };
type AppSettings = { visaProducts: string[]; fullGroup: number; chargeSeat: number; hppVisaOnly: number; companyProfile: CompanyProfile; documentDesign?: DocumentDesignSettings; hotelMaster?: HotelMasterItem[] };
type Data = { parties: Party[]; leads?: BusinessLead[]; accounts: Account[]; bookings: Booking[]; payments: Payment[]; remittances: Remittance[]; transfers: Transfer[]; settings: AppSettings; documentSummaries?: PostgresDocumentSummary[]; feeLedger?: FeeLedgerSummaryLike[]; journalEntries?: JournalEntrySummaryLike[] };
type DocumentKind = "INVOICE" | "VOUCHER" | "CL" | "RECEIPT" | "LETTER" | "OTHER";
type BookingDocument = { id: number; documentNumber: string; documentType: DocumentKind; bookingId: number; partyId: number | null; title: string; description: string | null; issueDate: string; fileName: string | null; mimeType: string | null; fileSize: number | null; invoiceData: string | null; hasInvoiceData?: boolean; invoiceTotal?: number | null; invoiceCurrency?: string | null; createdAt: string };
type InvoiceLine = { description: string; quantity: string; unit: string; checkIn: string; checkOut: string; day: string; price: string; discount: string };
type PaymentSeed = {
  direction: "in" | "out";
  bookingId?: number;
  partyId?: number;
  defaultMethod?: string;
  adminFeeOnlyMode?: boolean;
  defaultDescription?: string;
};
type DraftCategory = "request" | "payment_confirmation" | "receipt_confirmation";
type DraftFormat = "wa" | "email";
type DraftTarget = {
  type: "payment" | "booking" | "statement_row";
  payment?: Payment;
  booking?: Booking;
  party?: Party | null;
  partyNameText?: string;
  partyKind?: "client" | "vendor";
  defaultCategory?: DraftCategory;
  reference?: string;
  description?: string;
  amount?: number | string;
  currency?: string;
  actualRate?: number | string;
  baseAmount?: number | string;
  date?: string;
  termin?: number | string | null;
  balanceDue?: number | string;
  paymentMethod?: string;
};

function cleanPhoneForWa(phone?: string | null): string {
  if (!phone) return "";
  let digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("08")) digits = "62" + digits.slice(1);
  else if (digits.startsWith("05")) digits = "966" + digits.slice(1);
  return digits;
}

function generateDraftMessage({
  target,
  category,
  format,
  profile,
}: {
  target: DraftTarget;
  category: DraftCategory;
  format: DraftFormat;
  profile?: CompanyProfile;
}): { subject: string; body: string } {
  const compName = profile?.companyName || "TAMIMA TRAVEL & TOURS";
  const legalName = profile?.legalName || compName;
  const signerName = profile?.signerName || "Authorized Signer";
  const signerRole = profile?.signerRole || "Finance & Operations";
  const bankName = profile?.bankName || "Bank Mandiri";
  const bankAccNum = profile?.bankAccountNumber || "123-00-9876543-2";
  const bankAccName = profile?.bankAccountName || compName;
  const iban = profile?.iban ? ` · IBAN: ${profile.iban}` : "";
  const companyPhone = profile?.phone || "0811-363838-115";
  const companyEmail = profile?.email || "finance@tamimatravel.com";

  const partyName = target.party?.name || target.partyNameText || "Bapak/Ibu Pimpinan";
  const picName = target.party?.picName ? `Bpk/Ibu ${target.party.picName}` : partyName;
  const ref = target.reference || (target.booking ? target.booking.reference : "General");
  const service = target.booking?.service || (target.description ? target.description.split(" ")[0] : "Layanan Umrah");
  const desc = target.description || target.booking?.description || `Pemesanan ${service}`;
  const cur = target.currency || "IDR";
  const amtFormatted = money(target.amount || 0, cur);
  const dateStr = dateText(target.date || today());
  const terminStr = target.termin ? `Termin ke-${target.termin}` : "Pelunasan";
  const methodStr = target.paymentMethod || "Bank Transfer";
  const isMultiCur = cur !== "IDR" && target.actualRate && Number(target.actualRate) > 1;
  const rateInfo = isMultiCur ? ` (Kurs: IDR ${Number(target.actualRate).toLocaleString("id-ID")} · Setara IDR ${money(target.baseAmount || 0)})` : "";
  const balanceStr = target.balanceDue !== undefined && Number(target.balanceDue) >= 0 ? money(target.balanceDue, cur) : null;

  if (category === "request") {
    const subject = `[INVOICE DUE] Request Pembayaran Pemesanan ${ref} - ${compName}`;
    if (format === "wa") {
      const waBody =
`*Yth. ${picName}*
*${partyName}*

Assalamu'alaikum Warahmatullahi Wabarakatuh,

Semoga Bapak/Ibu senantiasa dalam keadaan sehat wal'afiat dan penuh berkah.

Melalui pesan ini, kami dari *${compName}* menyampaikan tagihan pembayaran pemesanan layanan dengan rincian sebagai berikut:

📌 *No. Referensi*: ${ref}
📌 *Layanan*: ${service}
📌 *Deskripsi*: ${desc}
📌 *Termin*: ${terminStr}
💰 *Jumlah Tagihan*: *${amtFormatted}*${rateInfo}
${balanceStr ? `📊 *Sisa Kewajiban*: ${balanceStr}\n` : ""}📅 *Tanggal Tagihan*: ${dateStr}

Pembayaran dapat ditransfer melalui rekening resmi perusahaan kami:
🏦 *Bank*: ${bankName}
💳 *No. Rekening*: *${bankAccNum}*
👤 *Atas Nama*: ${bankAccName}${iban}

Mohon dapat mengirimkan bukti transfer setelah pembayaran berhasil dilakukan agar dapat segera kami verifikasi dan terbitkan kwitansi resmi.

Apabila ada hal yang perlu dikonfirmasikan terkait tagihan ini, silakan hubungi tim finance kami di ${companyPhone}.

Terima kasih atas kerja sama dan kepercayaan Bapak/Ibu kepada kami.

Wassalamu'alaikum Warahmatullahi Wabarakatuh.

Hormat kami,
*${compName}*
_${signerName} (${signerRole})_`;
      return { subject, body: waBody };
    } else {
      const emailBody =
`Kepada Yth.
${picName}
${partyName}

Perihal: Request Pembayaran Tagihan Layanan ${service} (Ref: ${ref})

Assalamu'alaikum Warahmatullahi Wabarakatuh,

Dengan hormat,

Terima kasih atas kepercayaan dan kemitraan yang telah terjalin dengan ${compName}.

Bersama surat/memo ini, kami sampaikan rincian tagihan pembayaran untuk pemesanan yang telah terkonfirmasi:

==================================================
DETAIL TAGIHAN PEMBAYARAN
==================================================
- Kode Referensi Booking : ${ref}
- Jenis Layanan          : ${service}
- Keterangan Pemesanan   : ${desc}
- Termin Pembayaran      : ${terminStr}
- Tanggal Dokumen        : ${dateStr}
- TOTAL TAGIHAN          : ${amtFormatted}${rateInfo}
${balanceStr ? `- Sisa Saldo Kontrak   : ${balanceStr}\n` : ""}==================================================

Instruksi Pembayaran:
Pembayaran dapat dilakukan melalui transfer ke rekening resmi ${legalName}:
- Bank Tujuan      : ${bankName}
- Nomor Rekening   : ${bankAccNum}
- Atas Nama        : ${bankAccName}${iban ? `\n- IBAN             : ${profile?.iban}` : ""}

Mohon konfirmasi dan lampirkan bukti pembayaran melalui balasan email ini atau WhatsApp Finance kami di ${companyPhone}.

Demikian kami sampaikan. Atas perhatian dan kerja samanya, kami ucapkan terima kasih.

Wassalamu'alaikum Warahmatullahi Wabarakatuh.

Hormat kami,
Finance & Accounting Department
${compName}
${signerName} | ${signerRole}
Email: ${companyEmail} · Telp/WA: ${companyPhone}`;
      return { subject, body: emailBody };
    }
  } else if (category === "payment_confirmation") {
    const txNum = target.payment?.number || `TX-${ref}`;
    const subject = `[PAYMENT CONFIRMATION] Bukti Pembayaran ${txNum} - Ref: ${ref} - ${compName}`;
    const vendorBank = target.party?.bankName ? `${target.party.bankName} - No. ${target.party.bankAccountNumber || "—"} A.N ${target.party.bankAccountName || partyName}` : "Rekening Terdaftar";
    if (format === "wa") {
      const waBody =
`*Yth. ${picName}*
*${partyName}*

Assalamu'alaikum Warahmatullahi Wabarakatuh,

Kami informasikan bahwa pembayaran telah berhasil kami proses dan transfer dengan rincian sebagai berikut:

🧾 *No. Transaksi*: ${txNum}
📌 *Referensi Booking*: ${ref}
📌 *Layanan*: ${service}
📌 *Keterangan*: ${desc}
💳 *Metode Bayar*: ${methodStr}
💰 *Nominal Dibayarkan*: *${amtFormatted}*${rateInfo}
📅 *Tanggal Transfer*: ${dateStr}
🏦 *Rekening Tujuan*: ${vendorBank}
${balanceStr ? `📊 *Sisa Payable*: ${balanceStr}\n` : ""}
Mohon periksa mutasi rekening Bapak/Ibu dan kirimkan konfirmasi apabila dana telah masuk dengan baik.

Terima kasih atas kerja sama dan kemitraan yang terjalin dengan baik.

Wassalamu'alaikum Warahmatullahi Wabarakatuh.

Finance Department
*${compName}*
_${signerName} (${signerRole})_`;
      return { subject, body: waBody };
    } else {
      const emailBody =
`Kepada Yth.
${picName}
${partyName}

Perihal: Konfirmasi Pengeluaran Pembayaran (Pay Out) - ${txNum}

Assalamu'alaikum Warahmatullahi Wabarakatuh,

Dengan hormat,

Melalui pemberitahuan ini, kami dari ${compName} menginformasikan bahwa pembayaran kewajiban untuk transaksi pemesanan telah berhasil kami proses:

==================================================
DETAIL PEMBAYARAN (PAY OUT)
==================================================
- Nomor Transaksi        : ${txNum}
- Kode Referensi Booking : ${ref}
- Layanan / Komponen     : ${service}
- Keterangan Pembayaran  : ${desc}
- Metode Pembayaran      : ${methodStr}
- Tanggal Transaksi      : ${dateStr}
- Rekening Tujuan        : ${vendorBank}
- JUMLAH PEMBAYARAN      : ${amtFormatted}${rateInfo}
${balanceStr ? `- Sisa Kewajiban         : ${balanceStr}\n` : ""}==================================================

Bukti transfer telah tersimpan dalam sistem keuangan kami. Mohon kesediaannya untuk memverifikasi penerimaan dana tersebut pada rekening Bapak/Ibu.

Apabila terdapat pertanyaan mengenai rincian transaksi ini, mohon untuk menghubungi kami via balasan email ini.

Terima kasih atas kerja sama yang baik.

Wassalamu'alaikum Warahmatullahi Wabarakatuh.

Hormat kami,
Treasury & Finance Department
${compName}
${signerName} | ${signerRole}
Email: ${companyEmail} · Telp: ${companyPhone}`;
      return { subject, body: emailBody };
    }
  } else {
    const txNum = target.payment?.number || `REC-${ref}`;
    const subject = `[OFFICIAL RECEIPT] Konfirmasi Penerimaan Pembayaran ${txNum} - Ref: ${ref} - ${compName}`;
    if (format === "wa") {
      const waBody =
`*TANDA TERIMA PEMBAYARAN (OFFICIAL RECEIPT)*
*Yth. ${picName}*
*${partyName}*

Assalamu'alaikum Warahmatullahi Wabarakatuh,

Alhamdulillah, pembayaran Bapak/Ibu telah kami terima dan verifikasi dengan sukses di sistem keuangan kami:

🧾 *No. Kwitansi / Transaksi*: ${txNum}
📌 *Referensi Booking*: ${ref}
📌 *Layanan*: ${service}
📌 *Keterangan*: ${desc}
💳 *Metode Pembayaran*: ${methodStr}
💰 *Jumlah Diterima*: *${amtFormatted}*${rateInfo}
📅 *Tanggal Diterima*: ${dateStr}
${balanceStr ? `📊 *Sisa Tagihan*: ${balanceStr}\n` : "✅ *Status*: Lunas / Tercatat Sempurna\n"}
Pembayaran ini telah kami bukukan ke dalam reservasi Anda dan status booking telah diperbarui secara otomatis.

Terima kasih atas pembayaran tepat waktu dan kepercayaan kepada *${compName}*. Semoga perjalanan ibadah seluruh jamaah mabrur dan berkah.

Wassalamu'alaikum Warahmatullahi Wabarakatuh.

Finance Department
*${compName}*
_${signerName} (${signerRole})_`;
      return { subject, body: waBody };
    } else {
      const emailBody =
`Kepada Yth.
${picName}
${partyName}

Perihal: Tanda Terima & Konfirmasi Pembayaran Resmi (Official Receipt) - ${txNum}

Assalamu'alaikum Warahmatullahi Wabarakatuh,

Dengan hormat,

Kami dari ${compName} mengonfirmasikan bahwa dana pembayaran Bapak/Ibu telah kami terima dengan baik pada rekening kami dengan rincian sebagai berikut:

==================================================
TANDA TERIMA PEMBAYARAN (RECEIPT)
==================================================
- Nomor Kwitansi/Transaksi: ${txNum}
- Kode Referensi Booking  : ${ref}
- Layanan Terkait         : ${service}
- Keterangan Pembayaran   : ${desc}
- Metode Penerimaan       : ${methodStr}
- Tanggal Masuk           : ${dateStr}
- JUMLAH DITERIMA         : ${amtFormatted}${rateInfo}
${balanceStr ? `- Sisa Kewajiban Tagihan  : ${balanceStr}\n` : "- Status Pembayaran       : Terverifikasi Lengkap\n"}==================================================

Penerimaan dana ini telah kami rekonsiliasi ke dalam sistem reservasi dan invoice pelanggan. Kwitansi dan voucher layanan Anda dapat diunduh melalui sistem kami.

Terima kasih atas kerja sama dan ketepatan pembayarannya.

Wassalamu'alaikum Warahmatullahi Wabarakatuh.

Hormat kami,
Finance & Customer Settlement
${compName}
${signerName} | ${signerRole}
Email: ${companyEmail} · Telp/WA: ${companyPhone}`;
      return { subject, body: emailBody };
    }
  }
}
let workspaceCache: Data | null = null;
const money = (v: number | string, currency = "IDR") => `${currency} ${Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 })}`;
const num = (v: number | string | null | undefined) => Number(v || 0);
const dateText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
const today = () => getLocalTodayYmd();
const labels: Record<string, string> = { invoice: "Invoice", storage: "Ruang Penyimpanan", dashboard: "Dashboard", calendar: "Live Calendar & Today", bookings: "Bookings", crm: "CRM", leads: "Lead Tracker", visa: "Visa", hotel: "Hotel", ticket: "Ticket", haramain: "Haramain", vehicle: "Vehicle", other: "Other", "city-tour": "Other", "la-b2b": "LA B2B", "boarding-pass": "Boarding Pass Mobile", "haramain-boarding-pass": "Boarding Pass Mobile", "vehicle-boarding-pass": "Boarding Pass Mobile", "other-boarding-pass": "Boarding Pass Mobile", "la-b2b-boarding-pass": "Boarding Pass Mobile", "hhr-import": "Import Ticket", "hhr-tickets": "HHR Ticket View", "hhr-booking": "Booking", "hhr-passenger": "Passenger", "hhr-ticket-list": "Ticket List", "hhr-scan": "QR Scanner", "hhr-history": "Scan History", payment: "Dashboard", "pay-in": "Pay In", "pay-out": "Pay Out", "fee-ledger": "Fee Ledger", accounting: "Accounting & Financial Reports", "profit-loss": "Profit & Loss Penjualan", accounts: "Chart of Account", report: "Report", assistant: "AI Assistant", reports: "Reports", remittance: "Remittance", settings: "Settings" };
const services = [{ key: "visa", icon: Stamp }, { key: "hotel", icon: Hotel }, { key: "ticket", icon: Plane }, { key: "haramain", icon: TrainFront }, { key: "vehicle", icon: BusFront }, { key: "other", icon: LayoutGrid }, { key: "la-b2b", icon: Layers }];
const SERVICE_PAGE_TO_KEY: Record<string, ServiceKey> = { visa: "Visa", hotel: "Hotel", ticket: "Ticket", haramain: "Haramain", vehicle: "Vehicle", other: "LA / City Tour", "city-tour": "LA / City Tour", "la-b2b": "LA B2B" };
function bookingPaid(b: Booking, data: Data, direction: string) { return computeBookingSideProgress(b, data.payments, direction === "out" ? "out" : "in").paidOriginal; }
function sellCur(b: Booking) { return b.clientCurrency || b.currency; }
function costCur(b: Booking) { return b.vendorCurrency || b.currency; }
function approvalBadge(p: { approvalStatus: string; amount?: string | number }) {
  const st = String(p.approvalStatus || "").toUpperCase();
  if (st === "VOIDED") return { tone: "danger", label: "Voided" };
  if (st === "REVERSAL" || num(p.amount) < 0) return { tone: "danger", label: "Reversal" };
  if (st === "PENDING_APPROVAL") return { tone: "warning", label: "Pending Approval" };
  if (st === "PENDING_DELIVERY") return { tone: "warning", label: "Pending Antar Cash" };
  if (st === "SENT_TO_VENDOR") return { tone: "success", label: "Cash Diterima Vendor" };
  return { tone: "success", label: "Approved" };
}
function transferOf(data: Data | null, paymentId: number | null) { return (data?.transfers || []).find(t => t.paymentId === paymentId) || null; }
function remitName(data: Data | null, id: number | null) { return data?.remittances.find(r => r.id === id)?.name || "—"; }
function transferBadge(status: string) { if (status === "SUCCESS") return { tone: "success", label: "Diterima Vendor" }; if (status === "FAILED") return { tone: "danger", label: "Gagal" }; return { tone: "warning", label: "Menunggu Antar Cash" }; }
function parseServiceDetails(b: Booking): ServiceDetails | null { if (!b.serviceDetails || !isServiceKey(b.service)) return null; try { const parsed = JSON.parse(b.serviceDetails); return parsed && typeof parsed === "object" ? (parsed as ServiceDetails) : null; } catch { return null; } }
function formulaBreakdown(b: Booking, side: "sell" | "hpp"): string | null {
  if (!isServiceKey(b.service)) return null;
  const details = parseServiceDetails(b);
  if (!details) return null;
  if (b.service === "Hotel" && details.hotelRoomItems && details.hotelRoomItems.length > 0) {
    const cur = side === "sell" ? (details.sellCurrency || sellCur(b)) : (details.costCurrency || costCur(b));
    const nights = details.quantities.nights || 1;
    const parts = details.hotelRoomItems.map(item => {
      const rate = side === "sell" ? item.sellRate : item.costRate;
      return `${item.rooms} ${item.roomType} × ${item.nights || nights} mlm × ${money(rate, cur)}`;
    });
    return parts.join(" + ");
  }
  if (b.service === "LA B2B" || details.isLaB2B || (isOtherService(b.service) && details.laComponents && details.laComponents.length > 0)) {
    const cur = side === "sell" ? (details.sellCurrency || sellCur(b)) : (details.costCurrency || costCur(b));
    if (isLaSummaryMode(details, b.service)) {
      const totalAmount = side === "sell" ? (details.componentSellTotal ?? num(b.sell)) : (details.componentCostTotal ?? num(b.hpp));
      const itemCount = details.laSummaryItems?.length || 0;
      return `${itemCount} Item Produk LA B2B · Total ${money(totalAmount, cur)}`;
    }
    if (details.laComponents && details.laComponents.length > 0) {
      const totalAmount = side === "sell" ? (details.componentSellTotal ?? num(b.sell)) : (details.componentCostTotal ?? num(b.hpp));
      const kindLabel = isOtherService(b.service) && !details.isLaB2B ? "Komponen Other" : `Komponen Terpadu (0 Selisih) · ${details.quantities?.pax || 1} Pax`;
      return `${details.laComponents.length} ${kindLabel} · Total ${money(totalAmount, cur)}`;
    }
  }
  const formula = SERVICE_FORMULAS[b.service];
  const parts = formula.quantityFields.map(f => `${details.quantities[f.key] ?? 0} ${f.unit}`);
  const rate = side === "sell" ? details.sellRate : details.costRate;
  const cur = side === "sell" ? (details.sellCurrency || sellCur(b)) : (details.costCurrency || costCur(b));
  return `${parts.join(" × ")} × ${money(rate, cur)}`;
}
function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) { return <span className={`badge badge-${tone}`}>{children}</span>; }
function Empty({ title, detail }: { title: string; detail?: string }) { return <EmptyState title={title} detail={detail} />; }

function makeReceiptFromPayment(p: Payment, data: Data): CashReceiptSnapshot {
  const b = data.bookings.find((x) => x.id === p.bookingId) || null;
  const party = data.parties.find((x) => x.id === p.partyId) || null;
  const relatedPayments = b ? data.payments.filter((x) => x.bookingId === b.id) : [p];
  return buildReceiptFromBookingOrPayment({
    booking: b,
    payment: p,
    payments: relatedPayments,
    party,
    company: data.settings.companyProfile,
    feeLedger: data.feeLedger,
  });
}

function makeClFromBooking(b: Booking, data: Data): ConfirmationLetterSnapshot {
  const client = data.parties.find((x) => x.id === b.clientId) || null;
  const relatedPayments = data.payments.filter((p) => p.bookingId === b.id);
  return buildClFromBooking({
    booking: b,
    payments: relatedPayments,
    client,
    company: data.settings.companyProfile,
  });
}

function buildBookingDocumentsBundle(b: Booking, data: Data, focusPayment?: Payment) {
  const client = data.parties.find((x) => x.id === b.clientId) || null;
  const vendor = data.parties.find((x) => x.id === b.vendorId) || null;
  const company = data.settings.companyProfile;
  const relatedPayments = data.payments.filter((p) => p.bookingId === b.id);
  const inPayments = relatedPayments.filter((p) => p.direction === "in" && !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p));
  const targetPayment = focusPayment || inPayments[0] || null;
  const receiptParty = targetPayment ? (data.parties.find((x) => x.id === targetPayment.partyId) || client) : client;

  return {
    invoiceData: buildInvoiceFromBooking({
      booking: b,
      payments: relatedPayments,
      client,
      company,
      feeLedger: data.feeLedger,
    }),
    clData: buildClFromBooking({
      booking: b,
      payments: relatedPayments,
      client,
      company,
    }),
    receiptData: buildReceiptFromBookingOrPayment({
      booking: b,
      payment: targetPayment,
      payments: relatedPayments,
      party: receiptParty,
      company,
      feeLedger: data.feeLedger,
    }),
    voucherData: buildVoucherFromBooking({
      booking: b,
      client,
      vendor,
      company,
    }),
    vendorInfo: vendor ? { name: vendor.name, city: vendor.city } : undefined,
  };
}

export default function Workspace({ currentUser }: { currentUser?: VerifiedSessionUser | null } = {}) {
  const router = useRouter(); const pathname = usePathname();
  const parts = pathname.split("/").filter(Boolean);
  const rawSection = parts[0] || "dashboard";
  const section = rawSection === "city-tour" ? "other" : rawSection;
  const subpage = parts[1] || "";
  const subsubpage = parts[2] || "";
  const page =
    section === "payment"
      ? (subpage || "payment")
      : section === "ticket"
        ? ({ "boarding-pass": "boarding-pass", hhr: "hhr-import", "hhr-tickets": "hhr-tickets", "hhr-booking": "hhr-booking", "hhr-passenger": "hhr-passenger", "hhr-ticket-list": "hhr-ticket-list", "hhr-scan": "hhr-scan", "hhr-history": "hhr-history" } as Record<string, string>)[subpage] || section
        : section === "visa" && subpage === "paket-info"
          ? subsubpage === "form-paket"
            ? "visa-form-paket"
            : subsubpage === "form-itinerary"
              ? "visa-form-itinerary"
              : "visa-paket-info"
          : subpage === "boarding-pass" && ["haramain", "vehicle", "other", "la-b2b"].includes(section)
            ? `${section}-boarding-pass`
            : section;
  const [data, setData] = useState<Data | null>(workspaceCache);
  const [loading, setLoading] = useState(!workspaceCache);
  const [loadError, setLoadError] = useState<string>("");
  const { theme, toggleTheme } = useTamimaTheme();
  const screenSync = useScreenSync();
  const topbarRef = useRef<HTMLElement | null>(null);
  useElementHeightVar(topbarRef, "--erp-topbar-h", 60);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 900 : true
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try { return window.localStorage.getItem("tamima_sidebar_collapsed") === "1"; } catch { return false; }
  });
  const desktopCollapsePrefRef = useRef<boolean>(sidebarCollapsed);
  const [dashboardMode, setDashboardMode] = useState<"analytics" | "classic">(() => {
    try { return window.localStorage.getItem("tamima_dashboard_mode") === "classic" ? "classic" : "analytics"; } catch { return "analytics"; }
  });
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [accessMatrix, setAccessMatrix] = useState<AccessMatrix>(DEFAULT_ACCESS_MATRIX);
  const rolePerms = useMemo(
    () => resolvePermissionsForRole(currentUser?.role, accessMatrix),
    [currentUser?.role, accessMatrix]
  );
  const visibleNavGroups = useMemo(
    () => filterNavGroupsForRole(ERP_NAV_GROUPS, currentUser?.role, accessMatrix),
    [currentUser?.role, accessMatrix]
  );
  const canAccessCurrentPage = useMemo(
    () => canRoleAccessPage(page, currentUser?.role, accessMatrix),
    [page, currentUser?.role, accessMatrix]
  );
  const canCreateBooking = Boolean(currentUser && currentUser.role !== "viewer");
  const canRecordPayment = Boolean(
    currentUser && currentUser.role !== "viewer" && (currentUser.role === "admin" || rolePerms.financeWrite)
  );
  const canManageRemittance =
    currentUser?.role === "admin" || (currentUser?.role === "finance" && rolePerms.financeWrite);
  const canManageAccounts =
    currentUser?.role === "admin" || (currentUser?.role === "finance" && rolePerms.financeWrite);
  const canOpenSettings = canRoleAccessPage("settings", currentUser?.role, accessMatrix);
  const activeNavLoc = useMemo(() => resolveActiveNav(page), [page]);
  const [expandedGroups, setExpandedGroups] = useState<Record<ErpGroupId, boolean>>({
    management: true,
    "crm-sales": false,
    "travel-ops": true,
    umrah: false,
    ziarat: false,
    "cash-desk": false,
    accounting: false,
    settings: false,
  });
  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    void apiFetch("/api/admin-settings", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json();
        const next = json?.settings?.accessMatrix as AccessMatrix | undefined;
        if (active && next && next.admin && next.finance && next.staff && next.viewer) {
          setAccessMatrix(next);
        }
      })
      .catch(() => {
        /* fallback safely to DEFAULT_ACCESS_MATRIX */
      });
    return () => {
      active = false;
    };
  }, [currentUser]);
  useEffect(() => {
    setExpandedGroups((prev) => (prev[activeNavLoc.group.id] ? prev : { ...prev, [activeNavLoc.group.id]: true }));
  }, [activeNavLoc.group.id]);
  useEffect(() => {
    if (screenSync.isDesktop) {
      desktopCollapsePrefRef.current = sidebarCollapsed;
      try { window.localStorage.setItem("tamima_sidebar_collapsed", sidebarCollapsed ? "1" : "0"); } catch { /* ignore */ }
    }
  }, [sidebarCollapsed, screenSync.isDesktop]);
  useEffect(() => {
    try { window.localStorage.setItem("tamima_dashboard_mode", dashboardMode); } catch { /* ignore */ }
  }, [dashboardMode]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setGlobalSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const handleErpSignOut = useCallback(async () => {
    workspaceCache = null;
    clearWorkspaceOfflineSnapshot();
    await signOutFirebase();
  }, []);
  const [paymentModal, setPaymentModal] = useState<PaymentSeed | null>(null);
  const [bookingModal, setBookingModal] = useState(false);
  const [bookingPackageSeed, setBookingPackageSeed] = useState<BookingSeedFromPackage | null>(null);
  const [mobilePassBooking, setMobilePassBooking] = useState<Booking | null>(null);
  const [accountModal, setAccountModal] = useState<Account | "new" | null>(null);
  const [partyModal, setPartyModal] = useState<Party | "client" | "vendor" | null>(null);
  const [remitModal, setRemitModal] = useState<Remittance | "new" | null>(null);
  const [paymentCorrectionTarget, setPaymentCorrectionTarget] = useState<Payment | null>(null);
  const [adminFeeEditRow, setAdminFeeEditRow] = useState<{
    id: number;
    checked: boolean;
    fee: string;
    currency: string;
    rate: string;
    note: string;
    evidenceRef: string;
    allocId: string;
    feeBearer: "NONE" | "COMPANY" | "VENDOR";
    vendorSettlementModel: "WITHHELD_NET_WIRE" | "GROSS_WIRE";
    saving: boolean;
  } | null>(null);
  const [selectedBooking, setSelectedBooking] = useState<number | null>(null);
  const [quickDrawer, setQuickDrawer] = useState<{
    bookingId: number;
    listIds: number[];
    tab?: "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs";
  } | null>(null);
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("All");
  const [customFrom, setCustomFrom] = useState(today()); const [customTo, setCustomTo] = useState(today());
  const [globalDatePreset, setGlobalDatePreset] = useState<GlobalDatePreset>("ALL");
  const [globalCustomFrom, setGlobalCustomFrom] = useState(today());
  const [globalCustomTo, setGlobalCustomTo] = useState(today());
  const [dashboardBookingStatus, setDashboardBookingStatus] = useState<string>("ALL");
  const [tablePage, setTablePage] = useState(1);
  const [reportTab, setReportTab] = useState<"Profit & Loss" | "Client" | "Vendor" | "Internal">("Profit & Loss");
  const [reportParty, setReportParty] = useState("all");
  const [mobile, setMobile] = useState(false);

  // Booking filters
  const [bookingSearch, setBookingSearch] = useState("");
  const [bookingService, setBookingService] = useState("ALL");
  const [bookingPaymentStatus, setBookingPaymentStatus] = useState("ALL");
  const [bookingClient, setBookingClient] = useState("ALL");
  const [bookingDatePreset, setBookingDatePreset] = useState("ALL");
  const [bookingDateFrom, setBookingDateFrom] = useState(today());
  const [bookingDateTo, setBookingDateTo] = useState(today());

  // CRM filters
  const [crmSearch, setCrmSearch] = useState("");
  const [crmStatus, setCrmStatus] = useState("ALL");

  // Payment method filter & archive drawer
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("ALL");
  const [showPaymentArchive, setShowPaymentArchive] = useState(false);

  // Draft Text toggle & modal dialog state
  const [draftTextToggle, setDraftTextToggle] = useState(false);
  const [draftModalTarget, setDraftModalTarget] = useState<DraftTarget | null>(null);

  // Standalone Paket Info & Itinerary document builder signals (independent from bookings)
  const [visaCreateSignal, setVisaCreateSignal] = useState(0);
  const [visaTabSignal, setVisaTabSignal] = useState<{
    tab: "paket-info" | "itinerary" | "form-paket" | "form-itinerary" | "whatsapp";
    seq: number;
  }>({ tab: "paket-info", seq: 0 });

  // Document Templates Viewer Modal (Invoice, CL, Cash Receipt, Reservation Voucher)
  const [templateViewer, setTemplateViewer] = useState<{
    type: "INVOICE" | "CL" | "RECEIPT" | "VOUCHER";
    docNumber?: string;
    bookingId?: number;
    paymentId?: number;
    invoiceData?: InvoiceSnapshot;
    clData?: ConfirmationLetterSnapshot;
    receiptData?: CashReceiptSnapshot;
    voucherData?: ReservationVoucherSnapshot;
    vendorInfo?: { name?: string | null; city?: string | null };
  } | null>(null);

  // Live World Clocks & Live Calendar preferences (synced globally via localStorage + pub/sub)
  const [liveOpsPrefs, setLiveOpsPrefs] = useState<LiveOpsPrefs>(() => loadLiveOpsPrefs());
  const [liveTodayKey, setLiveTodayKey] = useState<string>(() =>
    getDateKeyInTimeZone(new Date(), loadLiveOpsPrefs().primaryZone)
  );
  useEffect(() => {
    return subscribeLiveOpsPrefs((incoming) => {
      setLiveOpsPrefs(incoming);
      setLiveTodayKey(getDateKeyInTimeZone(new Date(), incoming.primaryZone));
    });
  }, []);
  useEffect(() => {
    setLiveTodayKey(getDateKeyInTimeZone(new Date(), liveOpsPrefs.primaryZone));
    const id = window.setInterval(() => {
      const next = getDateKeyInTimeZone(new Date(), liveOpsPrefs.primaryZone);
      setLiveTodayKey((prev) => (prev === next ? prev : next));
    }, 30000);
    return () => window.clearInterval(id);
  }, [liveOpsPrefs.primaryZone]);
  const handleUpdateLiveOpsPrefs = useCallback((next: LiveOpsPrefs) => {
    setLiveOpsPrefs(next);
    saveLiveOpsPrefs(next);
  }, []);

  // Settings sub-navigation tab: profile, new-company, visa, hotels, data-master, accounts, clock-calendar
  const [settingsTab, setSettingsTab] = useState<"profile" | "clock-calendar" | "policies" | "access" | "entitlements" | "new-company" | "visa" | "hotels" | "data-master" | "accounts">("profile");
  useEffect(() => {
    if (!canRoleAccessSettingsTab(settingsTab, currentUser?.role, accessMatrix)) {
      setSettingsTab("profile");
    }
  }, [settingsTab, currentUser?.role, accessMatrix]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (page === "settings") {
      const qTab = new URLSearchParams(window.location.search).get("tab");
      if (qTab === "clock-calendar" || qTab === "policies" || qTab === "profile" || qTab === "visa" || qTab === "hotels" || qTab === "data-master" || qTab === "accounts" || qTab === "access" || qTab === "entitlements" || qTab === "new-company") {
        setSettingsTab(qTab);
      }
    }
  }, [page, pathname]);

  // Statement of Account (SOA) filters & document preview modal state
  const [statementFilter, setStatementFilter] = useState<StatementFilterState>({
    tab: "Client",
    partyId: "all",
    serviceKey: "ALL",
    bookingId: "all",
    paymentStatus: "ALL",
    datePreset: "ALL",
    dateFrom: today(),
    dateTo: today(),
    transactionKind: "ALL",
    showRunningBalance: true,
    showTenorInfo: true,
  });
  const [statementPreviewFormat, setStatementPreviewFormat] = useState<PreviewExportFormat | null>(null);
  const [pnlPreviewRequest, setPnlPreviewRequest] = useState<{ format: PreviewExportFormat; nonce: number } | null>(null);

  useEffect(() => {
    if (reportTab === "Client" || reportTab === "Vendor" || reportTab === "Internal") {
      setStatementFilter((prev) => ({ ...prev, tab: reportTab }));
    }
  }, [reportTab]);

  useEffect(() => {
    setStatementFilter((prev) => ({ ...prev, partyId: reportParty }));
  }, [reportParty]);

  useEffect(() => {
    if (page === "profit-loss") {
      setReportTab("Profit & Loss");
    }
  }, [page]);

  useLenisSmoothScroll(true);
  useAutoSelectOnFocus(true);
  useEnterApproveShortcut(true);

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [firebaseDocs, setFirebaseDocs] = useState<BookingDocumentRef[]>([]);
  const [jamaahManifests, setJamaahManifests] = useState<JamaahManifestEntry[]>([]);
  const [storageBookingFocusId, setStorageBookingFocusId] = useState<number | null>(null);
  const [selectedDetailTab, setSelectedDetailTab] = useState<
    "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs" | undefined
  >(undefined);
  const [hiddenSections, setHiddenSections] = useState<Record<string, boolean>>({});
  const toggleSection = useCallback((key: string) => {
    setHiddenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);
  const renderHideBtn = (key: string, label: string, darkHeader = true) => {
    const hidden = Boolean(hiddenSections[key]);
    return (
      <button
        type="button"
        className={darkHeader ? "btn btn-outline" : "btn-reset-filters"}
        style={
          darkHeader
            ? { height: "30px", fontSize: "11px", padding: "0 9px", display: "inline-flex", alignItems: "center", gap: "5px" }
            : { display: "inline-flex", alignItems: "center", gap: "5px" }
        }
        onClick={() => toggleSection(key)}
        aria-expanded={!hidden}
        aria-label={hidden ? `Tampilkan ${label}` : `Sembunyikan ${label}`}
        title={hidden ? `Tampilkan ${label}` : `Hide ${label}`}
      >
        {hidden ? <Eye size={13} /> : <EyeOff size={13} />}
        <span>{hidden ? "Tampilkan" : "Hide"}</span>
      </button>
    );
  };
  const dashboardAnimRef = useRef<HTMLDivElement | null>(null);

  const [offlineSnapshotSavedAt, setOfflineSnapshotSavedAt] = useState<string | null>(() => {
    const snap = loadWorkspaceOfflineSnapshot<Data>();
    return snap?.savedAt || null;
  });

  useEffect(() => {
    void testConnection();
    void completeGoogleRedirectSignIn().then((redirectUser) => {
      if (redirectUser) {
        setToast("Firebase tersinkron dengan akun Google Anda.");
      }
    });
    const unsubscribeAuth = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setFirebaseAuthReady(true);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!firebaseAuthReady || !firebaseUser || !firebaseUser.emailVerified) {
      setFirebaseDocs([]);
      setJamaahManifests([]);
      return;
    }
    const unsubscribeDocs = subscribeBookingDocumentRefs(
      firebaseUser,
      (docs) => setFirebaseDocs(docs),
      (err) => {
        console.warn("Firebase booking document subscription paused:", err.message);
      }
    );
    const unsubscribeManifests = subscribeJamaahManifests(
      firebaseUser,
      (rows) => setJamaahManifests(rows),
      (err) => {
        console.warn("Firebase jamaah manifests subscription paused:", err.message);
      }
    );
    return () => {
      unsubscribeDocs();
      unsubscribeManifests();
    };
  }, [firebaseAuthReady, firebaseUser]);

  const handleFirebaseSignIn = useCallback(async () => {
    try {
      await signInWithGooglePopup();
      setToast("Firebase tersinkron dengan akun Google Anda.");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Gagal login Firebase.");
    }
  }, []);

  useGsapStaggerEntrance(
    dashboardAnimRef,
    ".overview-banner, .metrics-grid .metric, .panel",
    page === "dashboard" && !loading && Boolean(data) ? "dashboard" : "idle"
  );

  const [topbarScrolled, setTopbarScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setTopbarScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    setMobile(screenSync.isMobile);
    if (screenSync.isMobile) {
      setSidebarOpen(false);
    } else if (screenSync.isTablet) {
      setSidebarOpen(true);
      setSidebarCollapsed(true);
    } else {
      setSidebarOpen(true);
      setSidebarCollapsed(desktopCollapsePrefRef.current);
    }
  }, [screenSync.mode, screenSync.isMobile, screenSync.isTablet]);
  const refresh = useCallback(async (force = false) => {
    if (workspaceCache && !force) {
      setData(workspaceCache);
      setLoading(false);
      return;
    }
    try {
      const r = await apiFetch("/api/workspace", { cache: "no-store" });
      if (r.status === 401 || r.status === 403) {
        workspaceCache = null;
        setData(null);
        clearWorkspaceOfflineSnapshot();
        return;
      }
      if (!r.ok) throw new Error();
      const result: Data = await r.json();
      workspaceCache = result;
      setData(result);
      setLoadError("");
      const saved = saveWorkspaceOfflineSnapshot(result);
      if (saved) setOfflineSnapshotSavedAt(saved.savedAt);
    } catch {
      const cached = workspaceCache ? { data: workspaceCache, savedAt: offlineSnapshotSavedAt || new Date().toISOString() } : loadWorkspaceOfflineSnapshot<Data>();
      if (cached?.data) {
        workspaceCache = cached.data;
        setData(cached.data);
        setLoadError("");
        setOfflineSnapshotSavedAt(cached.savedAt);
        setToast("Menampilkan data tersimpan offline. Sambungkan internet untuk sinkronisasi terbaru.");
      } else {
        setLoadError("Could not load workspace data. Check your connection and try again.");
        setToast("Could not load workspace data. Please refresh.");
      }
    } finally {
      setLoading(false);
    }
  }, [offlineSnapshotSavedAt]);
  useEffect(() => {
    return () => {
      workspaceCache = null;
    };
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => {
      void refresh(true);
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [refresh]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { setSearch(""); setTablePage(1); setQuickDrawer(null); }, [pathname]);
  const navigate = useCallback((path: string) => { router.push(path); setSidebarOpen(false); }, [router]);
  const openBookingDrawer = useCallback(
    (
      bookingId: number,
      list?: { id: number }[],
      tab?: "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs"
    ) => {
      setQuickDrawer({
        bookingId,
        listIds: list && list.length > 0 ? list.map((x) => x.id) : [],
        tab,
      });
    },
    []
  );
  const openBookingDocsModal = useCallback(
    (bookingId: number) => {
      openBookingDrawer(bookingId, undefined, "parties-docs");
    },
    [openBookingDrawer]
  );
  const openPayment = (direction: "in" | "out", b?: Booking) => setPaymentModal({ direction, bookingId: b?.id, partyId: direction === "in" ? b?.clientId || undefined : b?.vendorId || undefined });
  const openBookingDocumentViewer = useCallback(
    (
      type: "INVOICE" | "CL" | "RECEIPT" | "VOUCHER",
      bookingObj: Booking,
      payment?: Payment,
      existingDoc?: { documentNumber: string; invoiceData?: string | null }
    ) => {
      if (!data) return;
      const bundle = buildBookingDocumentsBundle(bookingObj, data, payment);
      let invoiceData = bundle.invoiceData;
      let clData = bundle.clData;
      let receiptData = bundle.receiptData;
      let voucherData = bundle.voucherData;
      let docNumber: string | undefined;

      if (existingDoc) {
        docNumber = existingDoc.documentNumber;
        if (existingDoc.invoiceData) {
          try {
            const parsed = JSON.parse(existingDoc.invoiceData);
            const rawQtySummary = String(parsed?.quantitySummary || "").trim();
            const hasLegacyHotelQtySummary =
              /^\d+\s*(?:Kamar|Unit Villa)\s*·\s*\d+\s*Malam$/i.test(rawQtySummary) ||
              /\(\d+x\d+=\d+\s*pax\)/i.test(rawQtySummary);
            const hasLegacyGroupName = hasServiceCompositionOrPrice(parsed?.groupName);
            if (type === "INVOICE") invoiceData = normalizeInvoice(parsed);
            else if (type === "CL") {
              const normCl = normalizeConfirmationLetter(parsed);
              clData = {
                ...normCl,
                ...(hasLegacyHotelQtySummary
                  ? { quantitySummary: clData.quantitySummary, paxCount: clData.paxCount }
                  : {}),
                ...(hasLegacyGroupName ? { groupName: clData.groupName } : {}),
              };
            } else if (type === "RECEIPT") receiptData = normalizeCashReceipt(parsed);
            else if (type === "VOUCHER") {
              const normVch = normalizeReservationVoucher(parsed);
              voucherData = {
                ...normVch,
                ...(hasLegacyHotelQtySummary
                  ? { quantitySummary: voucherData.quantitySummary, paxCount: voucherData.paxCount }
                  : {}),
                ...(hasLegacyGroupName ? { groupName: voucherData.groupName } : {}),
              };
            }
          } catch {
            // fallback to freshly derived bundle
          }
        }
      } else if (type === "RECEIPT") {
        docNumber = receiptData.receiptNumber;
      } else if (type === "VOUCHER") {
        docNumber = voucherData.documentNumber;
      }

      setTemplateViewer({
        type,
        docNumber,
        bookingId: bookingObj.id,
        paymentId: payment?.id,
        invoiceData,
        clData,
        receiptData,
        voucherData,
        vendorInfo: bundle.vendorInfo,
      });
    },
    [data]
  );
  const partyById = useMemo(() => {
    const m = new Map<number, Party>();
    for (const p of data?.parties || []) m.set(p.id, p);
    return m;
  }, [data?.parties]);
  const bookingById = useMemo(() => {
    const m = new Map<number, Booking>();
    for (const b of data?.bookings || []) m.set(b.id, b);
    return m;
  }, [data?.bookings]);
  const accountById = useMemo(() => {
    const m = new Map<number, Account>();
    for (const a of data?.accounts || []) m.set(a.id, a);
    return m;
  }, [data?.accounts]);

  const partyName = useCallback((id: number | null) => (id ? partyById.get(id)?.name || "—" : "—"), [partyById]);
  const bookingRef = useCallback((id: number | null) => (id ? bookingById.get(id)?.reference || "General" : "General"), [bookingById]);
  const accountName = useCallback((id: number | null) => (id ? accountById.get(id)?.name || "—" : "—"), [accountById]);
  const selected = selectedBooking ? bookingById.get(selectedBooking) : undefined;
  const allPayments = useMemo(() => data?.payments || [], [data?.payments]);
  const activePayments = useMemo(
    () => allPayments.filter((p) => !isPaymentVoidedOrReversal(p)),
    [allPayments]
  );
  const archivedVoidPayments = useMemo(
    () => allPayments.filter((p) => isPaymentVoidedOrReversal(p)),
    [allPayments]
  );
  const allBookings = useMemo(() => data?.bookings || [], [data?.bookings]);
  const liveTodayActiveCount = useMemo(() => {
    return allBookings.filter(
      (b) => b.status !== "Archived" && getBookingTemporalInfo(b, liveTodayKey).isToday
    ).length;
  }, [allBookings, liveTodayKey]);

  const allLeads = useMemo(() => data?.leads || [], [data?.leads]);

  const leadSummary = useMemo(
    () => summarizeLeadDashboard(allLeads, "IDR", today()),
    [allLeads]
  );

  const pendingApprovalsCount = useMemo(
    () => allPayments.filter((p) => p.approvalStatus === "PENDING_APPROVAL").length,
    [allPayments]
  );

  const dashboardDocSummary = useMemo(
    () =>
      summarizeDashboardDocAlerts({
        bookings: allBookings,
        firebaseDocs,
        pgDocs: data?.documentSummaries || [],
      }),
    [allBookings, firebaseDocs, data?.documentSummaries]
  );

  const paidByBookingDir = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of allBookings) {
      m.set(`${b.id}:in`, computeBookingSideProgress(b, allPayments, "in").paidOriginal);
      m.set(`${b.id}:out`, computeBookingSideProgress(b, allPayments, "out").paidOriginal);
    }
    return m;
  }, [allBookings, allPayments]);

  const globalDateRange = useMemo(
    () => resolveGlobalDateRange(globalDatePreset, globalCustomFrom, globalCustomTo, today()),
    [globalDatePreset, globalCustomFrom, globalCustomTo]
  );

  const applyGlobalDateRange = useCallback(
    (preset: GlobalDatePreset, nextFrom?: string, nextTo?: string) => {
      const refToday = today();
      const currentResolved = resolveGlobalDateRange(preset, nextFrom ?? globalCustomFrom, nextTo ?? globalCustomTo, refToday);
      setGlobalDatePreset(preset);
      if (preset === "CUSTOM") {
        setGlobalCustomFrom(nextFrom ?? currentResolved.from ?? refToday);
        setGlobalCustomTo(nextTo ?? currentResolved.to ?? refToday);
      } else if (currentResolved.from && currentResolved.to) {
        setGlobalCustomFrom(currentResolved.from);
        setGlobalCustomTo(currentResolved.to);
      }
      setTablePage(1);

      // Sync Payment overview period controls
      if (preset === "ALL") {
        setPeriod("All");
        setBookingDatePreset("ALL");
        setStatementFilter((prev) => ({ ...prev, datePreset: "ALL" }));
      } else if (preset === "TODAY") {
        setPeriod("Today");
        setBookingDatePreset("TODAY");
        setStatementFilter((prev) => ({ ...prev, datePreset: "TODAY", dateFrom: refToday, dateTo: refToday }));
      } else if (preset === "THIS_WEEK") {
        setPeriod("This Week");
        setBookingDatePreset("CUSTOM");
        if (currentResolved.from) setBookingDateFrom(currentResolved.from);
        if (currentResolved.to) setBookingDateTo(currentResolved.to);
        setStatementFilter((prev) => ({
          ...prev,
          datePreset: "CUSTOM",
          dateFrom: currentResolved.from || refToday,
          dateTo: currentResolved.to || refToday,
        }));
      } else if (preset === "THIS_MONTH") {
        setPeriod("This Month");
        setBookingDatePreset("THIS_MONTH");
        setStatementFilter((prev) => ({
          ...prev,
          datePreset: "THIS_MONTH",
          dateFrom: currentResolved.from || refToday,
          dateTo: currentResolved.to || refToday,
        }));
      } else {
        const fromStr = currentResolved.from || refToday;
        const toStr = currentResolved.to || refToday;
        setPeriod("Custom");
        setCustomFrom(fromStr);
        setCustomTo(toStr);
        setBookingDatePreset("CUSTOM");
        setBookingDateFrom(fromStr);
        setBookingDateTo(toStr);
        setStatementFilter((prev) => ({
          ...prev,
          datePreset: "CUSTOM",
          dateFrom: fromStr,
          dateTo: toStr,
        }));
      }
    },
    [globalCustomFrom, globalCustomTo]
  );

  const { inTotal, outTotal, receivable, payable, assetBalance } = useMemo(() => {
    let inSum = 0;
    let outSum = 0;
    for (const p of activePayments) {
      if (isAgentAdminFeeChargePayment(p)) continue;
      const base = num(p.baseAmount);
      if (p.direction === "in") inSum += base;
      else outSum += base;
    }
    const accDelta = new Map<number, number>();
    for (const p of allPayments) {
      accDelta.set(p.accountId, (accDelta.get(p.accountId) || 0) + computePaymentCashDeltaIdr(p));
    }
    const formatOut = (dir: "in" | "out") => {
      const totals: Record<string, number> = {};
      for (const b of allBookings) {
        if (isBookingCancelled(b)) continue;
        if (dir === "in" && isBookingRevenueIncludedInLaB2b(b)) continue;
        const paid = paidByBookingDir.get(`${b.id}:${dir}`) || 0;
        const due = Math.max(0, num(dir === "in" ? b.sell : b.hpp) - paid);
        if (due) {
          const cur = dir === "in" ? sellCur(b) : costCur(b);
          totals[cur] = (totals[cur] || 0) + due;
        }
      }
      return Object.entries(totals).map(([currency, value]) => money(value, currency)).join(" · ") || "—";
    };
    const assets = (data?.accounts || [])
      .filter((a) => a.type === "ASSET")
      .reduce((sum, account) => sum + num(account.openingBalance) + (accDelta.get(account.id) || 0), 0);
    return {
      inTotal: inSum,
      outTotal: outSum,
      receivable: data ? formatOut("in") : "—",
      payable: data ? formatOut("out") : "—",
      assetBalance: assets,
    };
  }, [activePayments, allPayments, allBookings, paidByBookingDir, data]);

  const dashboardPayments = useMemo(
    () => (globalDateRange.isFiltered ? activePayments.filter((p) => isDateInRange(p.transactionDate, globalDateRange)) : activePayments),
    [activePayments, globalDateRange]
  );

  const dashboardBookings = useMemo(() => {
    if (!globalDateRange.isFiltered) return allBookings;
    return allBookings.filter((b) => {
      const temporal = getBookingTemporalInfo(b);
      return doesBookingOverlapRange(temporal.startDate, temporal.endDate, globalDateRange);
    });
  }, [allBookings, globalDateRange]);

  const dashboardStatusOptions = useMemo(
    () => getBookingStatusOptions(dashboardBookings, dashboardBookingStatus),
    [dashboardBookings, dashboardBookingStatus]
  );

  const dashboardStatusBookings = useMemo(
    () =>
      dashboardBookingStatus === "ALL"
        ? dashboardBookings
        : dashboardBookings.filter((b) => matchesBookingStatus(b.status, dashboardBookingStatus)),
    [dashboardBookings, dashboardBookingStatus]
  );

  const { dashboardInTotal, dashboardOutTotal, dashboardReceivable, dashboardPayable } = useMemo(() => {
    if (!globalDateRange.isFiltered) {
      return {
        dashboardInTotal: inTotal,
        dashboardOutTotal: outTotal,
        dashboardReceivable: receivable,
        dashboardPayable: payable,
      };
    }
    let inSum = 0;
    let outSum = 0;
    for (const p of dashboardPayments) {
      if (isAgentAdminFeeChargePayment(p)) continue;
      const base = num(p.baseAmount);
      if (p.direction === "in") inSum += base;
      else outSum += base;
    }
    const formatOut = (dir: "in" | "out") => {
      const totals: Record<string, number> = {};
      for (const b of dashboardBookings) {
        if (isBookingCancelled(b)) continue;
        if (dir === "in" && isBookingRevenueIncludedInLaB2b(b)) continue;
        const paid = paidByBookingDir.get(`${b.id}:${dir}`) || 0;
        const due = Math.max(0, num(dir === "in" ? b.sell : b.hpp) - paid);
        if (due) {
          const cur = dir === "in" ? sellCur(b) : costCur(b);
          totals[cur] = (totals[cur] || 0) + due;
        }
      }
      return Object.entries(totals).map(([currency, value]) => money(value, currency)).join(" · ") || "—";
    };
    return {
      dashboardInTotal: inSum,
      dashboardOutTotal: outSum,
      dashboardReceivable: data ? formatOut("in") : "—",
      dashboardPayable: data ? formatOut("out") : "—",
    };
  }, [globalDateRange.isFiltered, inTotal, outTotal, receivable, payable, dashboardPayments, dashboardBookings, paidByBookingDir, data]);

  const currentStatementData = useMemo(() => {
    if (!data) {
      return {
        entries: [],
        summary: {
          totalDebit: 0,
          totalCredit: 0,
          netBalance: 0,
          totalDebitIdr: 0,
          totalCreditIdr: 0,
          netBalanceIdr: 0,
          bookingCount: 0,
          paymentCount: 0,
          primaryCurrency: "SAR",
        },
      };
    }
    return computeStatementData({
      bookings: data.bookings || [],
      payments: data.payments || [],
      parties: data.parties || [],
      accounts: data.accounts || [],
      feeLedger: data.feeLedger || [],
      journalEntries: data.journalEntries || [],
      filters: {
        ...statementFilter,
        tab: reportTab === "Profit & Loss" ? "Client" : reportTab,
        partyId: reportParty,
      },
    });
  }, [data, statementFilter, reportTab, reportParty]);

  const filteredBookings = useMemo(() => {
    return allBookings.filter((b) => {
      if (bookingSearch.trim()) {
        const q = bookingSearch.trim().toLowerCase();
        const sDetails = parseServiceDetails(b);
        const searchTerms = [
          b.reference,
          b.description,
          partyName(b.clientId),
          partyName(b.vendorId),
          b.service,
          b.invoiceDate,
          sDetails?.hotelName,
          sDetails?.hotelCity,
          sDetails?.multiRoomType,
          ...(sDetails?.roomTypes || []),
          sDetails?.route,
          sDetails?.armadaRoute,
          sDetails?.visaProduct,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!searchTerms.includes(q)) return false;
      }
      if (bookingService !== "ALL") {
        if (b.service.toLowerCase() !== bookingService.toLowerCase()) return false;
      }
      if (bookingPaymentStatus !== "ALL") {
        const paid = data ? bookingPaid(b, data, "in") : 0;
        const sellAmount = num(b.sell);
        if (bookingPaymentStatus === "PAID" && paid < sellAmount) return false;
        if (bookingPaymentStatus === "PARTIAL" && (paid <= 0 || paid >= sellAmount)) return false;
        if (bookingPaymentStatus === "UNPAID" && paid > 0) return false;
      }
      if (bookingClient !== "ALL") {
        if (String(b.clientId) !== String(bookingClient)) return false;
      }
      if (bookingDatePreset === "TODAY") {
        if (b.invoiceDate !== today()) return false;
      } else if (bookingDatePreset === "THIS_MONTH") {
        const currentMonth = today().slice(0, 7);
        if (!b.invoiceDate || !b.invoiceDate.startsWith(currentMonth)) return false;
      } else if (bookingDatePreset === "CUSTOM") {
        if (bookingDateFrom && b.invoiceDate < bookingDateFrom) return false;
        if (bookingDateTo && b.invoiceDate > bookingDateTo) return false;
      }
      return true;
    });
  }, [allBookings, bookingSearch, bookingService, bookingPaymentStatus, bookingClient, bookingDatePreset, bookingDateFrom, bookingDateTo, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const isBookingFilterActive =
    Boolean(bookingSearch.trim()) ||
    bookingService !== "ALL" ||
    bookingPaymentStatus !== "ALL" ||
    bookingClient !== "ALL" ||
    bookingDatePreset !== "ALL";

  const resetBookingFilters = () => {
    setBookingSearch("");
    setBookingService("ALL");
    setBookingPaymentStatus("ALL");
    setBookingClient("ALL");
    setBookingDatePreset("ALL");
    setBookingDateFrom(today());
    setBookingDateTo(today());
  };

  const filteredPayments = useMemo(() => activePayments.filter(p => {
    const q = search.toLowerCase();
    const matchQuery = !q || [p.number, p.description, partyName(p.partyId), bookingRef(p.bookingId), p.method].some(x => x && x.toLowerCase().includes(q));
    const matchMethod = paymentMethodFilter === "ALL" || p.method === paymentMethodFilter;
    return matchQuery && matchMethod;
  }), [activePayments, search, paymentMethodFilter, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const visiblePayments = filteredPayments.filter(p => page === "pay-in" ? p.direction === "in" : page === "pay-out" ? p.direction === "out" : true);
  const pageCount = Math.max(1, Math.ceil(visiblePayments.length / 8));
  const rows = visiblePayments.slice((tablePage - 1) * 8, tablePage * 8);
  const onSaved = (message: string) => { setToast(message); setPaymentModal(null); setBookingModal(false); setBookingPackageSeed(null); setAccountModal(null); setPartyModal(null); setRemitModal(null); refresh(true); };

  function navItem(path: string, label: string, Icon: typeof LayoutDashboard, active = false, nested = false) { return <button type="button" key={path} onClick={() => navigate(path)} className={`nav-item ${nested ? "nav-nested" : ""} ${active ? "active" : ""}`}><Icon size={17} strokeWidth={1.8} /><span>{label}</span></button>; }
  async function saveInlineAdminFeeEdit() {
    if (!adminFeeEditRow) return;
    setAdminFeeEditRow((prev) => (prev ? { ...prev, saving: true } : prev));
    try {
      const targetRow = adminFeeEditRow;
      const feeNum = targetRow.checked ? Math.max(0, num(targetRow.fee)) : 0;
      if (targetRow.checked && feeNum <= 0) {
        setToast("Masukkan nominal biaya admin > 0 sebelum menyimpan.");
        setAdminFeeEditRow((prev) => (prev ? { ...prev, saving: false } : prev));
        return;
      }
      if (targetRow.checked && feeNum > 0 && !targetRow.evidenceRef.trim() && !targetRow.note.trim()) {
        setToast("Referensi bukti transfer biaya admin (Evidence Ref) wajib diisi.");
        setAdminFeeEditRow((prev) => (prev ? { ...prev, saving: false } : prev));
        return;
      }
      const nextBearer = feeNum <= 0 ? "NONE" : targetRow.feeBearer === "VENDOR" ? "VENDOR" : "COMPANY";
      const res = await apiFetch(`/api/payments/${targetRow.id}/admin-fee`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          adminFee: feeNum,
          adminFeeCurrency: targetRow.currency || "IDR",
          adminFeeRate: targetRow.currency === "IDR" ? 1 : num(targetRow.rate) || getDefaultManualRate(targetRow.currency),
          adminFeeNote: targetRow.note.trim(),
          evidenceRef: targetRow.evidenceRef.trim() || targetRow.note.trim(),
          adminFeeAllocationAccountId: targetRow.allocId ? Number(targetRow.allocId) : null,
          feeBearer: nextBearer,
          vendorSettlementModel: nextBearer === "VENDOR" ? targetRow.vendorSettlementModel : null,
          chargeAdminFeeToAgent: false,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan biaya admin.");
      setAdminFeeEditRow(null);
      setToast(
        feeNum > 0
          ? nextBearer === "VENDOR"
            ? "Biaya admin diperbarui sebagai potongan settlement Vendor."
            : "Biaya admin diperbarui sebagai beban perusahaan & jurnal tersinkron."
          : "Biaya admin transaksi dihapus."
      );
      refresh(true);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Gagal memperbarui biaya admin.");
      setAdminFeeEditRow((prev) => (prev ? { ...prev, saving: false } : prev));
    }
  }

  function paymentActions() {
    return (
      <div className="action-row">
        <button
          type="button"
          className={`btn ${draftTextToggle ? "btn-primary" : "btn-outline"}`}
          onClick={() => setDraftTextToggle(v => !v)}
          title="Toggle mode tombol Draft Text"
          style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: draftTextToggle ? "var(--navy)" : "var(--surface)", color: draftTextToggle ? "#FFFFFF" : "var(--navy)", borderColor: draftTextToggle ? "var(--navy)" : "var(--line-strong)", fontWeight: 600 }}
        >
          <MessageSquareText size={15} />
          <span>Draft Text</span>
          <span style={{ fontSize: "9.5px", fontWeight: 700, padding: "1px 6px", borderRadius: "6px", background: draftTextToggle ? "var(--orange)" : "var(--cream-soft)", color: draftTextToggle ? "#FFFFFF" : "var(--muted)" }}>
            {draftTextToggle ? "ON" : "OFF"}
          </span>
        </button>
        {canRecordPayment && (
          <>
            <button className="btn btn-outline" onClick={() => setPaymentModal({ direction: "out", adminFeeOnlyMode: true })} title="Catat Biaya Admin Booking / Pembayaran"><Plus size={16} /> Biaya Admin</button>
            <button className="btn btn-primary" onClick={() => openPayment("in")}><Plus size={16} /> Pay In</button>
            <button className="btn btn-outline" onClick={() => openPayment("out")}><Plus size={16} /> Pay Out</button>
          </>
        )}
      </div>
    );
  }
  function tablePagination() { return <div className="table-footer"><span>Showing {visiblePayments.length ? (tablePage - 1) * 8 + 1 : 0}–{Math.min(tablePage * 8, visiblePayments.length)} of {visiblePayments.length} transactions</span><div className="pagination"><button disabled={tablePage <= 1} onClick={() => setTablePage(x => x - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button><span>{tablePage} / {pageCount}</span><button disabled={tablePage >= pageCount} onClick={() => setTablePage(x => x + 1)} aria-label="Next page"><ChevronRight size={16} /></button></div></div>; }
  function transactionsTable(limit?: number) {
    const shown = limit ? activePayments.slice(0, limit) : rows;
    return (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Transaction</th>
              <th>Date</th>
              <th>Client / Vendor</th>
              <th>Reference</th>
              <th>Sumber → Tujuan</th>
              <th className="right">Amount</th>
              <th className="right">Biaya Admin</th>
              <th>Status</th>
              {draftTextToggle && <th style={{ textAlign: "center", width: "105px" }}>Draft Text</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map(p => {
              const b = p.bookingId != null ? bookingById.get(p.bookingId) : undefined;
              const party = partyById.get(p.partyId);
              const isAdminFee = isRemittanceAdminFeePayment(p);
              const isAgentAdmCharge = isAgentAdminFeeChargePayment(p);
              const bTenor = b ? extractPaymentTenorFromBooking(b) : null;
              const bMilestone = !isAdminFee && !isAgentAdmCharge ? bTenor?.milestones?.find(m => String(m.termin) === String(p.termin)) : undefined;
              const srcLabel = resolvePaymentSourceLabel(p, data?.parties || [], data?.accounts || []);
              const dstLabel = resolvePaymentDestinationLabel(p, data?.parties || [], data?.accounts || []);
              const isPayOut = p.direction === "out";
              const isChargedToAgent = isPayOut && isPaymentAdminFeeChargedToAgent(p);
              const agentMeta = (isAgentAdmCharge || isChargedToAgent) ? extractAgentAdminChargeMeta(p.notes) : null;
              const admNote = extractPaymentAdminFeeNote(p.notes);
              const feeBaseIdr = isAdminFee ? num(p.baseAmount) : isPayOut ? computePaymentAdminFeeBaseIdr(p) : 0;
              const feeOrig = isAdminFee ? num(p.amount) : isPayOut ? num(p.adminFee) : 0;
              const feeCur = isAdminFee ? (p.currency || "IDR") : (p.adminFeeCurrency || "IDR");
              const isRowRemittance = p.method === "Remittance" || Boolean(data && transferOf(data, p.id));
              const allocAcc = isPayOut && !isChargedToAgent && p.adminFeeAllocationAccountId ? accountById.get(p.adminFeeAllocationAccountId) : undefined;
              const allocAccName = allocAcc ? `${allocAcc.code} · ${allocAcc.name}` : null;
              const hasCheckedAdminFee = isPayOut && Math.abs(feeBaseIdr) >= 0.01;
              const linkedAdmRef = isAdminFee ? (String(p.notes || "").match(/\|REF:([^|\]]+)/)?.[1] || "") : "";
              const isBookingAdmSlip = isAdminFee && (String(p.notes || "").includes("[BOOKING_ADMIN_FEE") || p.method !== "Remittance");
              const isEditingThisAdm = adminFeeEditRow?.id === p.id;
              return (
                <tr key={p.id}>
                  <td>
                    <div className="cell-main">
                      <span className={`direction-icon ${isAgentAdmCharge ? "out" : p.direction}`} >{p.direction === "in" && !isAgentAdmCharge ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}</span>
                      <span>
                        <strong className="mono">{p.number}</strong>
                        {isAgentAdmCharge ? (
                          <span style={{ marginLeft: "4px", background: "#fff1f2", color: "#be123c", border: "1px solid #fecdd3", padding: "1px 5px", borderRadius: "4px", fontSize: "9px", fontWeight: 700 }}>
                            Potongan Adm Agen{agentMeta?.parentNumber ? ` · ${agentMeta.parentNumber}` : ""}
                          </span>
                        ) : isAdminFee ? (
                          <span style={{ marginLeft: "4px", background: "#fff7ed", color: "#9a3412", border: "1px solid #fdba74", padding: "1px 5px", borderRadius: "4px", fontSize: "9px", fontWeight: 700 }}>
                            {isBookingAdmSlip ? "Biaya Admin Booking/Pay" : "Biaya Admin Remittance"}
                          </span>
                        ) : bMilestone ? (
                          <span style={{ marginLeft: "4px", background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0", padding: "1px 5px", borderRadius: "4px", fontSize: "9px", fontWeight: 700 }}>
                            Termin {bMilestone.termin} ({bMilestone.name})
                          </span>
                        ) : p.termin ? (
                          <span style={{ marginLeft: "4px", background: "#f1f5f9", color: "#334155", border: "1px solid #cbd5e1", padding: "1px 5px", borderRadius: "4px", fontSize: "9px", fontWeight: 700 }}>
                            T{p.termin}
                          </span>
                        ) : null}
                        <small>{p.description}</small>
                      </span>
                    </div>
                  </td>
                  <td className="muted">{dateText(p.transactionDate)}</td>
                  <td>{partyName(p.partyId)}</td>
                  <td className="mono muted">
                    {isAdminFee ? (
                      <span title="Biaya admin dicatat tanpa menambah tagihan booking/invoice">
                        {linkedAdmRef ? `Ref ${linkedAdmRef} (Non-Tagihan)` : "Non-Booking"}
                      </span>
                    ) : (
                      bookingRef(p.bookingId)
                    )}
                  </td>
                  <td className="muted" style={{ fontSize: "11px", lineHeight: 1.35 }}>
                    <div><span style={{ color: "#94a3b8" }}>Dari:</span> <strong style={{ color: "#1e293b", fontWeight: 600 }}>{srcLabel}</strong></div>
                    <div><span style={{ color: "#94a3b8" }}>Ke:</span> <strong style={{ color: "#1e293b", fontWeight: 600 }}>{dstLabel}</strong></div>
                    <small>{p.method}</small>
                  </td>
                  <td className={`right ${isAgentAdmCharge ? "amount-out" : `amount-${p.direction}`}`} style={{ fontVariantNumeric: "tabular-nums" }}>
                    {(() => {
                      const sideDir: "in" | "out" = p.direction === "out" ? "out" : "in";
                      const bookingPaysForRow = b && !isAdminFee ? allPayments.filter((x) => x.bookingId === b.id) : undefined;
                      const originCur = b && !isAdminFee ? (sideDir === "in" ? sellCur(b) : costCur(b)) : p.currency;
                      const originRateFallback = b && !isAdminFee ? resolveBookingOriginRate(b, sideDir, bookingPaysForRow) : num(p.actualRate || 1);
                      const avgRateInfo = b && !isAdminFee && bookingPaysForRow ? computeBookingAverageTransactionRate(b, bookingPaysForRow, sideDir) : null;
                      const targetBill = b && !isAdminFee ? num(sideDir === "in" ? b.sell : b.hpp) : 0;
                      const conv = b && !isAdminFee ? convertPaymentToOriginCurrency(p, originCur, originRateFallback, targetBill) : null;
                      const sideProgRow = b && !isAdminFee ? computeBookingSideProgress(b, allPayments, sideDir) : null;
                      const rawSignedAmt = num(p.amount);
                      const effectiveSignedAmt = p.direction === "in" && !isAgentAdmCharge ? rawSignedAmt : -rawSignedAmt;
                      const displayPrefix = effectiveSignedAmt >= 0 ? "+" : "−";
                      const isRevOrVoid = isPaymentVoidedOrReversal(p);
                      const inlineFeeOnly = isAdminFee ? 0 : feeBaseIdr;
                      const netOutIdr = isPayOut ? num(p.baseAmount) + inlineFeeOnly : isAgentAdmCharge ? 0 : num(p.baseAmount);
                      return (
                        <>
                          <strong style={isPaymentVoided(p) ? { textDecoration: "line-through", opacity: 0.65 } : isPaymentReversal(p) || isAgentAdmCharge ? { color: "#be123c" } : undefined}>
                            {displayPrefix}{money(Math.abs(rawSignedAmt), p.currency)}
                          </strong>
                          {conv && conv.isCrossCurrency && (
                            <small style={{ display: "block", color: isRevOrVoid ? "#64748b" : isAgentAdmCharge ? "#be123c" : "#1d4ed8", fontWeight: 700 }}>
                              ≈ {isAgentAdmCharge || conv.convertedAmount < 0 ? "−" : ""}{money(Math.abs(conv.convertedAmount), conv.originCurrency)} ({conv.originCurrency} @ Rp {conv.originRate.toLocaleString("id-ID")})
                            </small>
                          )}
                          <small>
                            Rate {num(p.actualRate).toLocaleString("en-US")}
                            {!conv?.isCrossCurrency && avgRateInfo && avgRateInfo.effectiveRate > 0 && avgRateInfo.effectiveRate !== num(p.actualRate) ? (
                              <span
                                title={
                                  !avgRateInfo.isTemporary && avgRateInfo.transactionCount > 0
                                    ? `Kurs Kontrak Rata-rata (${avgRateInfo.transactionCount}x transaksi): (${avgRateInfo.rates.join(" + ")}) / ${avgRateInfo.transactionCount} = Rp ${avgRateInfo.effectiveRate.toLocaleString("id-ID")}`
                                    : "Kurs Kontrak Sementara (patokan awal)"
                                }
                                style={{ color: "#0284c7" }}
                              >
                                {" "}({!avgRateInfo.isTemporary && avgRateInfo.transactionCount > 0 ? `Kurs Avg ${avgRateInfo.transactionCount}x` : "Patokan"}: Rp {avgRateInfo.effectiveRate.toLocaleString("id-ID")})
                              </span>
                            ) : null} · {isAgentAdmCharge || num(p.baseAmount) < 0 ? "−" : ""}{money(Math.abs(num(p.baseAmount)))}
                            {conv && targetBill > 0 && !isRevOrVoid ? ` · ${isAgentAdmCharge ? "−" : ""}${formatPaymentPct(conv.percentageOfTotal)} tagihan` : ""}
                          </small>
                          {b && !isAdminFee && sideProgRow && targetBill > 0 && (
                            <small style={{ display: "block", color: "#334155", fontWeight: 600 }}>
                              Tertagih: {money(targetBill, originCur)} · Sisa Balance: {money(sideProgRow.remainingOriginal, originCur)}
                            </small>
                          )}
                          {isAgentAdmCharge && !isRevOrVoid && (
                            <small style={{ display: "block", color: "#be123c", fontWeight: 700 }}>
                              Net Kas Bank: Rp 0 (Potongan Pay In Agen)
                            </small>
                          )}
                          {!isAdminFee && hasCheckedAdminFee && !isRevOrVoid && (
                            <small style={{ display: "block", color: "#9a3412", fontWeight: 700 }}>
                              Net Kas Pay Out: −{money(Math.abs(netOutIdr))}
                            </small>
                          )}
                        </>
                      );
                    })()}
                  </td>
                  <td className="right mono" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {isPayOut ? (
                      isEditingThisAdm && adminFeeEditRow ? (
                        <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: "4px", minWidth: "170px", background: "#fff7ed", border: "1px solid #fdba74", borderRadius: "6px", padding: "6px" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "10px", fontWeight: 700, color: "#9a3412", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={adminFeeEditRow.checked}
                              onChange={(e) => setAdminFeeEditRow((prev) => (prev ? { ...prev, checked: e.target.checked } : prev))}
                              style={{ accentColor: "#ea580c" }}
                            />
                            <span>Centang Biaya Adm</span>
                          </label>
                          {adminFeeEditRow.checked && (
                            <>
                              <div style={{ display: "flex", gap: "4px", width: "100%" }}>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={adminFeeEditRow.fee}
                                  onChange={(e) => setAdminFeeEditRow((prev) => (prev ? { ...prev, fee: e.target.value } : prev))}
                                  placeholder="Nominal"
                                  style={{ width: "92px", padding: "3px 5px", fontSize: "11px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff" }}
                                />
                                <select
                                  value={adminFeeEditRow.currency}
                                  onChange={(e) => {
                                    const c = e.target.value;
                                    setAdminFeeEditRow((prev) =>
                                      prev ? { ...prev, currency: c, rate: c === "IDR" ? "1" : String(getDefaultManualRate(c)) } : prev
                                    );
                                  }}
                                  style={{ padding: "3px 4px", fontSize: "10.5px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff" }}
                                >
                                  <option value="IDR">IDR</option>
                                  <option value="SAR">SAR</option>
                                  <option value="USD">USD</option>
                                </select>
                              </div>
                              <input
                                type="text"
                                value={adminFeeEditRow.evidenceRef}
                                onChange={(e) => setAdminFeeEditRow((prev) => (prev ? { ...prev, evidenceRef: e.target.value } : prev))}
                                placeholder="Ref bukti transfer (wajib)..."
                                style={{ width: "100%", padding: "3px 6px", fontSize: "10.5px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff", fontFamily: "inherit" }}
                              />
                              <input
                                type="text"
                                value={adminFeeEditRow.note}
                                onChange={(e) => setAdminFeeEditRow((prev) => (prev ? { ...prev, note: e.target.value } : prev))}
                                placeholder="Note biaya admin..."
                                style={{ width: "100%", padding: "3px 6px", fontSize: "10.5px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff", fontFamily: "inherit" }}
                              />
                              <select
                                value={adminFeeEditRow.feeBearer}
                                onChange={(e) => {
                                  const nextB = e.target.value as "COMPANY" | "VENDOR";
                                  setAdminFeeEditRow((prev) => (prev ? { ...prev, feeBearer: nextB } : prev));
                                }}
                                style={{ width: "100%", padding: "3px 4px", fontSize: "10px", fontWeight: 700, borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff" }}
                              >
                                <option value="COMPANY">Ditanggung Perusahaan (COA Beban Admin)</option>
                                <option value="VENDOR">Potongan Settlement Vendor</option>
                              </select>
                              {adminFeeEditRow.feeBearer !== "VENDOR" && (
                                <select
                                  aria-label="Akun pembayaran biaya admin"
                                  value={adminFeeEditRow.allocId}
                                  onChange={(e) => setAdminFeeEditRow((prev) => (prev ? { ...prev, allocId: e.target.value } : prev))}
                                  style={{ width: "100%", padding: "3px 4px", fontSize: "10px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff" }}
                                >
                                  {sortAdminAllocationAccounts(data?.accounts || [], { preferRemittance: isRowRemittance }).map((a) => (
                                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                                  ))}
                                </select>
                              )}
                              {adminFeeEditRow.feeBearer === "VENDOR" && (
                                <select
                                  value={adminFeeEditRow.vendorSettlementModel}
                                  onChange={(e) =>
                                    setAdminFeeEditRow((prev) =>
                                      prev ? { ...prev, vendorSettlementModel: e.target.value as "WITHHELD_NET_WIRE" | "GROSS_WIRE" } : prev
                                    )
                                  }
                                  style={{ width: "100%", padding: "3px 4px", fontSize: "10px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff" }}
                                >
                                  <option value="WITHHELD_NET_WIRE">Net Wire (Gross − Fee)</option>
                                  <option value="GROSS_WIRE">Gross Wire (Bank Charge)</option>
                                </select>
                              )}
                            </>
                          )}
                          <div style={{ display: "flex", gap: "4px" }}>
                            <button
                              type="button"
                              disabled={adminFeeEditRow.saving}
                              onClick={saveInlineAdminFeeEdit}
                              style={{ padding: "2px 8px", fontSize: "10px", fontWeight: 700, borderRadius: "4px", border: "none", background: "#ea580c", color: "#fff", cursor: "pointer" }}
                            >
                              {adminFeeEditRow.saving ? "..." : "Simpan"}
                            </button>
                            <button
                              type="button"
                              disabled={adminFeeEditRow.saving}
                              onClick={() => setAdminFeeEditRow(null)}
                              style={{ padding: "2px 7px", fontSize: "10px", fontWeight: 600, borderRadius: "4px", border: "1px solid #cbd5e1", background: "#fff", color: "#475569", cursor: "pointer" }}
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: "2px" }}>
                          <label
                            style={{ display: "inline-flex", alignItems: "center", gap: "5px", cursor: !isAdminFee && !isPaymentVoidedOrReversal(p) ? "pointer" : "default", fontSize: "10.5px" }}
                            title={!isAdminFee ? "Centang / ubah biaya admin, penanggung biaya & bukti" : "Slip biaya admin mandiri"}
                          >
                            <input
                              type="checkbox"
                              checked={hasCheckedAdminFee}
                              readOnly={isAdminFee || isPaymentVoidedOrReversal(p)}
                              onChange={
                                !isAdminFee && !isPaymentVoidedOrReversal(p)
                                  ? () =>
                                      setAdminFeeEditRow({
                                        id: p.id,
                                        checked: !hasCheckedAdminFee || true,
                                        fee: feeOrig > 0 ? String(feeOrig) : "",
                                        currency: feeCur || "IDR",
                                        rate: String(num(p.adminFeeRate) || (feeCur === "IDR" ? 1 : getDefaultManualRate(feeCur))),
                                        note: admNote,
                                        evidenceRef: p.attachmentName || admNote || p.number,
                                        allocId: String(p.adminFeeAllocationAccountId || resolveDefaultAdminAllocationAccount(data?.accounts || [], { isRemittance: isRowRemittance })?.id || ""),
                                        feeBearer: String(p.feeBearer || "").toUpperCase() === "VENDOR" ? "VENDOR" : "COMPANY",
                                        vendorSettlementModel: String(p.vendorSettlementModel || "").toUpperCase() === "GROSS_WIRE" ? "GROSS_WIRE" : "WITHHELD_NET_WIRE",
                                        saving: false,
                                      })
                                  : undefined
                              }
                              aria-label="Checklist Biaya Admin Pay Out"
                              style={{ accentColor: "#ea580c", cursor: !isAdminFee && !isPaymentVoidedOrReversal(p) ? "pointer" : "default" }}
                            />
                            {hasCheckedAdminFee ? (
                              <strong style={{ color: feeBaseIdr < 0 ? "#be123c" : "#9a3412" }}>
                                {feeBaseIdr < 0 ? "−" : ""}{money(Math.abs(feeBaseIdr))}
                              </strong>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setAdminFeeEditRow({
                                    id: p.id,
                                    checked: true,
                                    fee: "",
                                    currency: "IDR",
                                    rate: "1",
                                    note: "",
                                    evidenceRef: p.number,
                                    allocId: String(resolveDefaultAdminAllocationAccount(data?.accounts || [], { isRemittance: isRowRemittance })?.id || ""),
                                    feeBearer: "COMPANY",
                                    vendorSettlementModel: "WITHHELD_NET_WIRE",
                                    saving: false,
                                  })
                                }
                                style={{ border: "none", background: "none", padding: 0, fontSize: "10px", fontWeight: 700, color: "#0284c7", cursor: "pointer", textDecoration: "underline" }}
                              >
                                + Adm
                              </button>
                            )}
                          </label>
                          {feeCur !== "IDR" && Math.abs(feeOrig) > 0 && (
                            <small style={{ display: "block" }}>{feeOrig < 0 ? "−" : ""}{money(Math.abs(feeOrig), feeCur)}</small>
                          )}
                          {admNote && (
                            <small style={{ display: "block", color: "#9a3412", fontStyle: "italic", fontFamily: "inherit" }}>
                              Note: {admNote}
                            </small>
                          )}
                          {String(p.feeBearer || "").toUpperCase() === "VENDOR" && hasCheckedAdminFee ? (
                            <small style={{ display: "block", color: "#0f766e", fontWeight: 700 }}>
                              Potongan Vendor ({p.vendorSettlementModel === "GROSS_WIRE" ? "Gross Wire" : "Net Wire"})
                            </small>
                          ) : isChargedToAgent && hasCheckedAdminFee ? (
                            <small style={{ display: "block", color: "#be123c", fontWeight: 700 }}>
                              Dibebankan ke Agen{agentMeta?.cadmNumber ? ` (${agentMeta.cadmNumber})` : ""}
                            </small>
                          ) : allocAccName && hasCheckedAdminFee ? (
                            <small style={{ display: "block", color: "#78350f" }}>Akun Admin: {allocAccName}</small>
                          ) : null}
                        </div>
                      )
                    ) : isAgentAdmCharge ? (
                      <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: "2px" }}>
                        <small style={{ display: "block", color: "#be123c", fontSize: "9.5px", fontWeight: 700 }}>Potongan Agen</small>
                        <small style={{ display: "block", color: "#64748b", fontSize: "9px" }}>Non-Kas (CADM)</small>
                      </div>
                    ) : (
                      <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: "2px" }}>
                        <small style={{ display: "block", color: "#059669", fontSize: "9.5px", fontWeight: 700 }}>Masuk utuh</small>
                        {!isPaymentVoidedOrReversal(p) && (
                          <button
                            type="button"
                            onClick={() =>
                              setPaymentModal({
                                direction: "out",
                                bookingId: p.bookingId || undefined,
                                partyId: p.partyId || undefined,
                                adminFeeOnlyMode: true,
                                defaultDescription: `Biaya Admin ${bookingRef(p.bookingId)} (${p.number})`,
                              })
                            }
                            style={{ border: "none", background: "none", padding: 0, fontSize: "10px", fontWeight: 700, color: "#ea580c", cursor: "pointer", textDecoration: "underline" }}
                            title="Tambahkan biaya admin pembayaran terkait tanpa memotong nilai Pay In"
                          >
                            + Adm
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        <Badge tone={approvalBadge(p).tone}>{approvalBadge(p).label}</Badge>
                        {!isPaymentVoidedOrReversal(p) && !isAgentAdmCharge && (
                          <button
                            type="button"
                            onClick={() => setPaymentCorrectionTarget(p)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "3px",
                              padding: "2px 7px",
                              fontSize: "10px",
                              fontWeight: 700,
                              borderRadius: "4px",
                              border: "1px solid #fecdd3",
                              background: "#fff1f2",
                              color: "#be123c",
                              cursor: "pointer",
                            }}
                            title="Void / Reversal atau Pindah Buku ke booking lain tanpa mengubah histori"
                          >
                            <RotateCcw size={11} />
                            <span>Koreksi</span>
                          </button>
                        )}
                        {!isPaymentVoidedOrReversal(p) && isAgentAdmCharge && (
                          <small style={{ color: "#be123c", fontWeight: 600 }}>Void via {agentMeta?.parentNumber || "Pay Out induk"}</small>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const linkedBooking = p.bookingId ? bookingById.get(p.bookingId) : undefined;
                            if (linkedBooking && data) {
                              openBookingDocumentViewer("RECEIPT", linkedBooking, p);
                              return;
                            }
                            const rc = makeReceiptFromPayment(p, data!);
                            setTemplateViewer({
                              type: "RECEIPT",
                              docNumber: rc.receiptNumber,
                              bookingId: p.bookingId || undefined,
                              paymentId: p.id,
                              receiptData: rc,
                            });
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "3px",
                            padding: "2px 7px",
                            fontSize: "10px",
                            fontWeight: 700,
                            borderRadius: "4px",
                            border: "1px solid #fed7aa",
                            background: "#fff7ed",
                            color: "#c2410c",
                            cursor: "pointer",
                          }}
                          title="Cetak Kwitansi Pembayaran Kas Resmi (A4)"
                        >
                          <ReceiptText size={11} />
                          <span>Kwitansi</span>
                        </button>
                      </div>
                      {transferOf(data,p.id) && <span className="leg-badge"><Badge tone={transferBadge(transferOf(data,p.id)!.status).tone}>{transferBadge(transferOf(data,p.id)!.status).label}</Badge><small>Via {remitName(data,transferOf(data,p.id)!.remittanceId)}</small></span>}
                      {p.attachmentName && <a className="attachment-link" href={`/api/payments/${p.id}/attachment`} target="_blank" rel="noreferrer" title={p.attachmentName}><Paperclip size={13} /></a>}
                    </div>
                  </td>
                  {draftTextToggle && (
                    <td style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        onClick={() => setDraftModalTarget({
                          type: "payment",
                          payment: p,
                          booking: b,
                          party,
                          partyKind: p.direction === "in" ? "client" : "vendor",
                          defaultCategory: p.direction === "in" ? "receipt_confirmation" : "payment_confirmation",
                          reference: b?.reference || "General",
                          description: p.description,
                          amount: p.amount,
                          currency: p.currency,
                          actualRate: p.actualRate,
                          baseAmount: p.baseAmount,
                          date: p.transactionDate,
                          termin: p.termin,
                          paymentMethod: p.method,
                        })}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "3px 8px",
                          fontSize: "10.5px",
                          fontWeight: 600,
                          borderRadius: "5px",
                          border: "1px solid var(--line-strong)",
                          background: "var(--surface)",
                          color: "var(--navy)",
                          cursor: "pointer",
                        }}
                        title="Buka dialog draft kalimat pesan"
                      >
                        <MessageSquareText size={12} />
                        <span>Draft Text</span>
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          {shown.length > 0 && (
            <tfoot style={{ borderTop: "2px solid var(--line-strong)", background: "var(--surface)", fontWeight: 700, fontSize: "11px" }}>
              {(() => {
                const activeShown = shown.filter((x) => !isPaymentVoidedOrReversal(x));
                const sumIn = activeShown.filter((x) => x.direction === "in" && !isAgentAdminFeeChargePayment(x)).reduce((s, x) => s + num(x.baseAmount), 0);
                const sumOut = activeShown.filter((x) => x.direction === "out").reduce((s, x) => s + num(x.baseAmount), 0);
                const sumAdmin = activeShown
                  .filter((x) => x.direction === "out")
                  .reduce((s, x) => s + computePaymentAdminFeeBaseIdr(x) + (isRemittanceAdminFeePayment(x) ? num(x.baseAmount) : 0), 0);
                const netAll = sumIn - sumOut - activeShown.filter((x) => x.direction === "out" && !isRemittanceAdminFeePayment(x)).reduce((s, x) => s + computePaymentAdminFeeBaseIdr(x), 0);
                const byPayCur = new Map<string, { inAmt: number; outAmt: number }>();
                activeShown.forEach((x) => {
                  if (isAgentAdminFeeChargePayment(x)) return;
                  const c = (x.currency || "IDR").toUpperCase();
                  const curSlot = byPayCur.get(c) || { inAmt: 0, outAmt: 0 };
                  if (x.direction === "in") curSlot.inAmt += num(x.amount);
                  else curSlot.outAmt += num(x.amount);
                  byPayCur.set(c, curSlot);
                });
                const curEntries = Array.from(byPayCur.entries());
                return (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "right", color: "var(--navy)" }}>
                      <div>Total Halaman ({shown.length} transaksi · Pay In Utuh, Pay Out Dipotong Adm):</div>
                      {curEntries.length > 0 && (
                        <small className="muted" style={{ display: "block", fontWeight: 600 }}>
                          Multi-Kurs Aktual:{" "}
                          {curEntries
                            .map(([c, vals]) => {
                              const parts: string[] = [];
                              if (vals.inAmt > 0) parts.push(`+${money(vals.inAmt, c)}`);
                              if (vals.outAmt > 0) parts.push(`−${money(vals.outAmt, c)}`);
                              return `${c} (${parts.join(" / ")})`;
                            })
                            .join(" · ")}
                        </small>
                      )}
                    </td>
                    <td className="right mono" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {sumIn > 0 && <div style={{ color: "#059669" }}>In: +{money(sumIn)}</div>}
                      {sumOut > 0 && <div style={{ color: "#d97706" }}>Out: −{money(sumOut)}</div>}
                      <div style={{ color: "var(--navy)" }}>Net Kas: {netAll >= 0 ? "+" : "−"}{money(Math.abs(netAll))}</div>
                    </td>
                    <td className="right mono" style={{ color: "#9a3412", fontVariantNumeric: "tabular-nums" }}>
                      {sumAdmin > 0 ? money(sumAdmin) : "—"}
                    </td>
                    <td><small className="muted">Auto-sinkron</small></td>
                    {draftTextToggle && <td />}
                  </tr>
                );
              })()}
            </tfoot>
          )}
        </table>
        {!shown.length && <Empty title="No transactions found" detail="Try another search or record a payment." />}
      </div>
    );
  }
  useEffect(() => {
    const fav = data?.settings?.companyProfile?.faviconData;
    if (fav) {
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      link.type = "image/png";
      link.href = fav;
    }
  }, [data?.settings?.companyProfile?.faviconData]);

  const title = activeNavLoc.subLabel || activeNavLoc.item.label || (page === "payment" ? "Payment overview" : labels[page] || "Dashboard");

  return <MotionProvider><div data-screen-mode={screenSync.mode} className={`app-shell erp-shell screen-${screenSync.mode} ${sidebarOpen ? "sidebar-is-open" : "sidebar-is-closed"}${!mobile && sidebarCollapsed ? " sidebar-is-collapsed" : ""}`}>
    {mobile && sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => setSidebarOpen(false)} />}
    <aside className="sidebar erp-sidebar" aria-label="ERP navigation sidebar">
      <div className="brand erp-brand">
        <button
          type="button"
          className="erp-brand-btn"
          onClick={() => navigate("/dashboard")}
          title="TAMIMA Business Operations"
        >
          {data?.settings?.companyProfile?.logoData && (!sidebarCollapsed || mobile) ? (
            <img
              src={data.settings.companyProfile.logoData}
              alt="Logo"
              decoding="async"
              style={{ maxHeight: "34px", maxWidth: "148px", objectFit: "contain", background: "#FFFFFF", borderRadius: "6px", padding: "3px 6px" }}
            />
          ) : (
            <>
              <div className="brand-mark erp-brand-mark">T<span>.</span></div>
              {(!sidebarCollapsed || mobile) && (
                <div className="brand-copy erp-brand-copy">
                  <strong>TAMIMA</strong>
                  <small>ERP Operations</small>
                </div>
              )}
            </>
          )}
        </button>
        <button className="sidebar-close erp-sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar"><X size={17} /></button>
      </div>

      {(!sidebarCollapsed || mobile) && (
        <div className="erp-workspace-chip" title={data?.settings.companyProfile.companyName || "Tamima Travel"}>
          <span className="workspace-avatar">T</span>
          <span className="erp-workspace-meta">
            <strong>{data?.settings.companyProfile.companyName || "Tamima Travel"}</strong>
            <small>{currentUser?.role ? `${currentUser.role.toUpperCase()} workspace` : "Operations workspace"}</small>
          </span>
        </div>
      )}

      <nav className="nav-scroll erp-nav-scroll" aria-label="Main ERP navigation">
        {visibleNavGroups.map((group) => {
          const GroupIcon = group.icon;
          const isGroupActive = activeNavLoc.group.id === group.id;
          const isExpanded = Boolean(expandedGroups[group.id]);
          const singleItem = group.items.length === 1 && !group.items[0].subItems;

          if (!mobile && sidebarCollapsed) {
            return (
              <button
                key={group.id}
                type="button"
                className={`erp-rail-btn${isGroupActive ? " active" : ""}`}
                aria-current={isGroupActive ? "page" : undefined}
                title={group.label}
                aria-label={group.label}
                onClick={() => {
                  if (singleItem) {
                    navigate(group.defaultPath);
                  } else {
                    setSidebarCollapsed(false);
                    setExpandedGroups((prev) => ({ ...prev, [group.id]: true }));
                    navigate(group.defaultPath);
                  }
                }}
              >
                <GroupIcon size={18} strokeWidth={1.85} />
              </button>
            );
          }

          if (singleItem) {
            const only = group.items[0];
            return (
              <div key={group.id} className="erp-nav-group">
                <button
                  type="button"
                  onClick={() => navigate(only.path)}
                  aria-current={isGroupActive ? "page" : undefined}
                  className={`erp-group-btn${isGroupActive ? " active" : ""}`}
                >
                  <GroupIcon size={16} strokeWidth={1.85} />
                  <span>{group.label}</span>
                </button>
              </div>
            );
          }

          return (
            <div key={group.id} className="erp-nav-group">
              <button
                type="button"
                onClick={() =>
                  setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                }
                aria-expanded={isExpanded}
                className={`erp-group-btn${isGroupActive ? " is-current-group" : ""}`}
              >
                <GroupIcon size={16} strokeWidth={1.85} />
                <span>{group.label}</span>
                <ChevronDown
                  size={14}
                  className={`erp-group-chevron${isExpanded ? " is-open" : ""}`}
                />
              </button>
              {isExpanded && (
                <div className="erp-group-children">
                  {group.items.map((item) => {
                    const ItemIcon = item.icon;
                    const itemActive = item.pages.includes(page) && !item.subItems?.some((s) => s.pages.includes(page));
                    const parentHighlighted = item.pages.includes(page);
                    return (
                      <Fragment key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigate(item.path)}
                          aria-current={itemActive || (parentHighlighted && !item.subItems) ? "page" : undefined}
                          className={`erp-child-btn${itemActive || (parentHighlighted && !item.subItems) ? " active" : parentHighlighted ? " parent-active" : ""}`}
                        >
                          <ItemIcon size={14} strokeWidth={1.8} />
                          <span>{item.label}</span>
                        </button>
                        {item.subItems && parentHighlighted && (
                          <div className="erp-subitems">
                            {item.subItems.map((sub) => {
                              const SubIcon = sub.icon;
                              const subActive = sub.pages.includes(page);
                              return (
                                <button
                                  key={sub.id}
                                  type="button"
                                  onClick={() => navigate(sub.path)}
                                  aria-current={subActive ? "page" : undefined}
                                  className={`erp-sub-btn${subActive ? " active" : ""}`}
                                >
                                  <SubIcon size={13} strokeWidth={1.8} />
                                  <span>{sub.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="sidebar-bottom erp-sidebar-bottom">
        {!mobile && (
          <button
            type="button"
            className="erp-collapse-btn"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            {!sidebarCollapsed && <span>Compact sidebar</span>}
          </button>
        )}
      </div>
    </aside>

    <div className="main-area"><header ref={topbarRef} className={`topbar erp-topbar${topbarScrolled ? " is-scrolled" : ""}`}><div className="topbar-left"><button className="icon-btn menu-trigger" onClick={() => { if (mobile) setSidebarOpen(x => !x); else setSidebarCollapsed(c => !c); }} aria-label="Toggle navigation"><Menu size={19} /></button><span className="topbar-divider" /><nav aria-label="Breadcrumb" className="topbar-breadcrumb"><span className="breadcrumb">{activeNavLoc.group.label}</span><ChevronRight size={14} className="breadcrumb-chevron" aria-hidden="true" /><strong>{title}</strong></nav></div><div className="topbar-right">
      <button
        type="button"
        className="erp-search-trigger"
        onClick={() => setGlobalSearchOpen(true)}
        aria-label="Open global search"
        title="Global search (Ctrl+K)"
      >
        <Search size={14} />
        <span className="erp-search-label">Search...</span>
        <kbd className="erp-search-kbd">⌘K</kbd>
      </button>
      <div className={`global-datebar ${globalDateRange.isFiltered ? "is-filtered" : ""}`} role="region" aria-label="Global date range selector">
        <CalendarDays size={14} className="global-datebar-icon" />
        <select
          aria-label="Global date range"
          className="global-date-select"
          value={globalDatePreset}
          onChange={(e) => applyGlobalDateRange(e.target.value as GlobalDatePreset)}
        >
          <option value="ALL">All Dates</option>
          <option value="TODAY">Today</option>
          <option value="THIS_WEEK">This Week</option>
          <option value="NEXT_7_DAYS">Next 7 Days</option>
          <option value="THIS_MONTH">This Month</option>
          <option value="LAST_30_DAYS">Last 30 Days</option>
          <option value="CUSTOM">Custom Range</option>
        </select>
        {globalDatePreset === "CUSTOM" ? (
          <div className="global-date-inputs">
            <input
              type="date"
              aria-label="Global start date"
              className="global-date-input"
              value={globalCustomFrom}
              onChange={(e) => applyGlobalDateRange("CUSTOM", e.target.value, globalCustomTo)}
            />
            <span className="global-date-sep">–</span>
            <input
              type="date"
              aria-label="Global end date"
              className="global-date-input"
              value={globalCustomTo}
              onChange={(e) => applyGlobalDateRange("CUSTOM", globalCustomFrom, e.target.value)}
            />
          </div>
        ) : globalDateRange.isFiltered ? (
          <span className="global-date-badge">
            {globalDateRange.from === globalDateRange.to
              ? globalDateRange.from
              : `${globalDateRange.from} – ${globalDateRange.to}`}
          </span>
        ) : null}
        {globalDateRange.isFiltered && (
          <button
            type="button"
            className="global-date-reset"
            aria-label="Reset global date range"
            title="Reset date filter to All Dates"
            onClick={() => applyGlobalDateRange("ALL")}
          >
            <X size={13} />
          </button>
        )}
      </div>
      <PWAInstallButton variant="compact" onToast={setToast} />
      <ActionNotificationsPopover
        alerts={dashboardDocSummary.alerts}
        partyName={partyName}
        onSelectBookingDocs={openBookingDocsModal}
        pendingApprovalsCount={pendingApprovalsCount}
        leadFollowUpsCount={leadSummary.actionRequiredCount}
        onOpenApprovals={() => navigate("/payment/assistant")}
        onOpenLeads={() => navigate("/leads")}
      />
      <FontSettingsPopover />
      <ThemeToggleButton theme={theme} onToggle={toggleTheme} />
      <ErpUserMenu
        currentUser={currentUser}
        companyName={data?.settings.companyProfile.companyName || "Tamima Travel"}
        theme={theme}
        onToggleTheme={toggleTheme}
        canOpenSettings={canOpenSettings}
        onOpenSettings={() => navigate("/settings")}
        onSignOut={() => void handleErpSignOut()}
      />
    </div></header>
      {liveOpsPrefs.showClockStrip && liveOpsPrefs.clockStripPlacement === "topbar" && (
        <LiveWorldClockStrip
          prefs={liveOpsPrefs}
          activeTodayCount={liveTodayActiveCount}
          onOpenCalendar={() => navigate("/calendar?view=today")}
          onOpenSettings={() => {
            setSettingsTab("clock-calendar");
            navigate("/settings?tab=clock-calendar");
          }}
        />
      )}
      <main className="content">{loading ? <PageLoadingState /> : !data ? <ErrorState title="Workspace unavailable" detail={loadError || "Could not load workspace data. Please try again."} onRetry={() => { setLoading(true); setLoadError(""); void refresh(true); }} /> : !canAccessCurrentPage ? <ErrorState title="Access restricted" detail={`Your current role (${(currentUser?.role || "viewer").toUpperCase()}) does not have permission to access this module. Contact an administrator if you need access.`} onRetry={() => navigate("/dashboard")} retryLabel="Back to Dashboard" /> : <div key={page} className="page-transition-stage">
        {page === "calendar" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <LiveCalendarHub
              bookings={allBookings}
              data={data}
              prefs={liveOpsPrefs}
              partyName={partyName}
              onSelectBooking={(id, list) => openBookingDrawer(id, list || allBookings)}
              onOpenPayment={(dir, booking) => openPayment(dir, booking)}
              onOpenBookingDocument={(type, b) => openBookingDocumentViewer(type, b)}
              onNewBooking={canCreateBooking ? () => setBookingModal(true) : undefined}
              onNavigate={navigate}
              canCreateBooking={canCreateBooking}
              canRecordPayment={canRecordPayment}
              initialViewMode={
                typeof window !== "undefined"
                  ? (() => {
                      const v = new URLSearchParams(window.location.search).get("view");
                      return v === "today" || v === "week" || v === "month"
                        ? (v as LiveCalendarViewMode)
                        : undefined;
                    })()
                  : undefined
              }
            />
          </Suspense>
        )}
        {page === "dashboard" && <div ref={dashboardAnimRef}>
          {liveOpsPrefs.showClockStrip && liveOpsPrefs.clockStripPlacement === "dashboard" && (
            <div className="mb-3 overflow-hidden rounded-xl border border-slate-200 shadow-xs dark:border-slate-700/80">
              <LiveWorldClockStrip
                prefs={liveOpsPrefs}
                activeTodayCount={liveTodayActiveCount}
                onOpenCalendar={() => navigate("/calendar?view=today")}
                onOpenSettings={() => {
                  setSettingsTab("clock-calendar");
                  navigate("/settings?tab=clock-calendar");
                }}
                compact
              />
            </div>
          )}
          <div className="page-heading erp-dashboard-head">
            <div>
              <div className="eyebrow">MANAGEMENT / OVERVIEW</div>
              <h1>{data.settings.companyProfile.companyName || "TAMIMA ERP"}</h1>
              <p>Live operations, cash flow, bookings, and document compliance across every module.</p>
            </div>
            <div className="erp-dashboard-controls">
              <div className="segmented" role="group" aria-label="Dashboard display mode">
                <button
                  type="button"
                  className={dashboardMode === "analytics" ? "selected" : ""}
                  onClick={() => setDashboardMode("analytics")}
                >
                  Analytics
                </button>
                <button
                  type="button"
                  className={dashboardMode === "classic" ? "selected" : ""}
                  onClick={() => setDashboardMode("classic")}
                >
                  Classic
                </button>
              </div>
              {canCreateBooking && (
                <button className="btn btn-primary" onClick={() => setBookingModal(true)}><Plus size={16}/> New Booking</button>
              )}
            </div>
          </div>

          {dashboardMode === "analytics" ? (
            <Suspense fallback={<LazyModuleFallback />}>
              <ErpDashboardAnalytics
                bookings={dashboardStatusBookings}
                allBookings={allBookings}
                payments={dashboardPayments}
                allPayments={allPayments}
                partiesCount={data.parties.length}
                accountsCount={data.accounts.length}
                documentsCount={data.documentSummaries?.length || 0}
                leadsCount={allLeads.length}
                leadsActionCount={leadSummary.actionRequiredCount}
                remittancesCount={data.remittances.length}
                docAlertsCount={dashboardDocSummary.actionRequiredCount}
                docCriticalCount={dashboardDocSummary.criticalCount}
                globalDateRange={globalDateRange}
                dashboardInTotal={dashboardInTotal}
                dashboardOutTotal={dashboardOutTotal}
                dashboardReceivable={dashboardReceivable}
                dashboardPayable={dashboardPayable}
                assetBalance={assetBalance}
                formatMoney={money}
                partyName={partyName}
                onNavigate={navigate}
                onNewBooking={() => setBookingModal(true)}
                onOpenPayment={(dir) => openPayment(dir)}
                onOpenBooking={(id) => openBookingDrawer(id, dashboardStatusBookings)}
                userRole={currentUser?.role}
                accessMatrix={accessMatrix}
                canCreateBooking={canCreateBooking}
                canRecordPayment={canRecordPayment}
              />
            </Suspense>
          ) : (
            <>
              {hiddenSections["dashboard-banner"] ? (
                <div className="section-line" style={{ marginBottom: "14px", padding: "8px 14px", borderRadius: "10px", background: "var(--surface)", border: "1px solid var(--line)" }}>
                  <span style={{ fontSize: "12px", color: "var(--muted)", fontWeight: 600 }}>Banner Ringkasan Operasional disembunyikan</span>
                  {renderHideBtn("dashboard-banner", "Banner Ringkasan", false)}
                </div>
              ) : (
                <div className="overview-banner"><div><span className="banner-kicker">YOUR BUSINESS AT A GLANCE</span><h2>Everything in motion, all in one place.</h2><p>Stay on top of bookings, payments, and what needs your attention.</p></div><div style={{ display: "flex", alignItems: "center", gap: "10px", position: "relative", zIndex: 2 }}><button onClick={() => navigate("/payment")} className="banner-link">View payment overview <ArrowRight size={16}/></button><button type="button" className="btn btn-outline" style={{ height: "34px", fontSize: "11px", padding: "0 10px", background: "rgba(255,255,255,0.14)", borderColor: "rgba(255,255,255,0.32)", color: "#FFFFFF" }} onClick={() => toggleSection("dashboard-banner")} aria-label="Sembunyikan Banner Ringkasan"><EyeOff size={13} /><span>Hide</span></button></div><div className="banner-art"><div/><div/><div/></div></div>
              )}
              <div className="section-line"><h2>Financial overview</h2><span style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>{globalDateRange.isFiltered ? <>Periode: <strong>{globalDateRange.label}</strong> ({globalDateRange.from === globalDateRange.to ? globalDateRange.from : `${globalDateRange.from} – ${globalDateRange.to}`}) <button type="button" className="text-link" style={{ fontSize: "11px" }} onClick={() => applyGlobalDateRange("ALL")}>Reset</button></> : "Payments in IDR base · balances in original currency"}{renderHideBtn("dashboard-metrics", "Ringkasan Finansial", false)}</span></div>
              {!hiddenSections["dashboard-metrics"] && (
                <div className="metrics-grid four"><Metric label="Total Pay In" value={money(dashboardInTotal)} icon={<ArrowDownLeft size={18}/>} color="green" note={globalDateRange.isFiltered ? `Received in ${globalDateRange.label}` : "Received from clients"}/><Metric label="Total Pay Out" value={money(dashboardOutTotal)} icon={<ArrowUpRight size={18}/>} color="orange" note={globalDateRange.isFiltered ? `Paid in ${globalDateRange.label}` : "Paid to vendors"}/><Metric label="Client Outstanding" value={dashboardReceivable} icon={<Users size={18}/>} color="blue" note={globalDateRange.isFiltered ? `Bookings in ${globalDateRange.label}` : "Original booking currencies"}/><Metric label="Vendor Outstanding" value={dashboardPayable} icon={<CreditCard size={18}/>} color="purple" note={globalDateRange.isFiltered ? `Bookings in ${globalDateRange.label}` : "Original booking currencies"}/></div>
              )}
              <DashboardDocAlerts
                bookings={allBookings}
                firebaseDocs={firebaseDocs}
                pgDocs={data.documentSummaries || []}
                firebaseUser={firebaseUser}
                partyName={partyName}
                onSignInFirebase={handleFirebaseSignIn}
                onOpenBookingDocs={openBookingDocsModal}
              />
              <DashboardTimetable
                bookings={allBookings}
                data={data}
                partyName={partyName}
                onSelectBooking={(id) => openBookingDrawer(id, dashboardStatusBookings)}
                onOpenPayment={openPayment}
                onNavigate={navigate}
                onNewBooking={() => setBookingModal(true)}
                globalDateRange={globalDateRange}
                onGlobalDateChange={applyGlobalDateRange}
                statusFilter={dashboardBookingStatus}
                onStatusFilterChange={setDashboardBookingStatus}
              />
              <div className="dashboard-columns"><section className="panel"><div className="panel-heading"><div><h2>Recent bookings</h2><p>{dashboardBookingStatus !== "ALL" ? `${dashboardBookingStatus} bookings${globalDateRange.isFiltered ? ` in ${globalDateRange.label}` : ""} (${dashboardStatusBookings.length})` : globalDateRange.isFiltered ? `Bookings in ${globalDateRange.label} (${dashboardStatusBookings.length})` : "Latest bookings and their payment progress"}</p></div><div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}><select aria-label="Filter Booking Status" className={`filter-search-select compact ${dashboardBookingStatus !== "ALL" ? "is-active-filter" : ""}`} value={dashboardBookingStatus} onChange={(e) => setDashboardBookingStatus(e.target.value)}>{dashboardStatusOptions.map((opt) => <option key={opt.value} value={opt.value}>{opt.value === "ALL" ? `All Statuses (${opt.count})` : `${opt.label} (${opt.count})`}</option>)}</select><button className="text-link" onClick={() => navigate("/bookings")}>View all <ArrowRight size={15}/></button>{renderHideBtn("dashboard-recent-bookings", "Recent Bookings")}</div></div>{!hiddenSections["dashboard-recent-bookings"] && (<div className="compact-bookings">{dashboardStatusBookings.length ? dashboardStatusBookings.slice(0, 5).map(b => { const inProg = computeBookingSideProgress(b, allPayments, "in"); const outProg = computeBookingSideProgress(b, allPayments, "out"); return <button className="compact-booking" key={b.id} onClick={() => openBookingDrawer(b.id, dashboardStatusBookings)}><span className="service-tile"><ServiceIcon service={b.service}/></span><span className="booking-text"><strong>{b.description}</strong><small>{b.reference} · {partyName(b.clientId)}</small></span><span className="booking-end" style={{ fontVariantNumeric: "tabular-nums" }}><strong>{money(b.sell, sellCur(b))}</strong><span className="booking-badges"><Badge tone={getBookingStatusBadgeTone(b.status)}>{b.status}</Badge><Badge tone={inProg.isPaid ? "success" : inProg.isPartial ? "warning" : "neutral"}>{inProg.isPaid ? "Agent 100%" : `Agent ${formatPaymentPct(inProg.percentage)}`}</Badge><Badge tone={outProg.isPaid ? "success" : outProg.isPartial ? "warning" : "neutral"}>Vendor {formatPaymentPct(outProg.percentage)}</Badge></span></span></button>; }) : <div style={{ paddingBottom: "18px" }}><Empty title={dashboardBookingStatus !== "ALL" ? `No ${dashboardBookingStatus} bookings` : "No bookings in selected range"} detail={dashboardBookingStatus !== "ALL" && globalDateRange.isFiltered ? `No ${dashboardBookingStatus} bookings found within ${globalDateRange.label}.` : dashboardBookingStatus !== "ALL" ? "Try selecting another booking status or resetting the filter." : "Adjust or reset the global date range in the top toolbar."} />{(dashboardBookingStatus !== "ALL" || globalDateRange.isFiltered) && <div style={{ display: "flex", justifyContent: "center", gap: "8px" }}>{dashboardBookingStatus !== "ALL" && <button type="button" className="btn-reset-filters" onClick={() => setDashboardBookingStatus("ALL")}><RotateCcw size={12} /> Show All Statuses</button>}{globalDateRange.isFiltered && <button type="button" className="btn-reset-filters" onClick={() => applyGlobalDateRange("ALL")}><RotateCcw size={12} /> Reset Date Range</button>}</div>}</div>}</div>)}</section><section className="panel quick-panel"><div className="panel-heading"><div><h2>Quick actions</h2><p>Keep your operations moving</p></div>{renderHideBtn("dashboard-quick-actions", "Quick Actions")}</div>{!hiddenSections["dashboard-quick-actions"] && (<>{canCreateBooking && <button className="quick-action" onClick={() => setBookingModal(true)}><span className="quick-icon blue"><Plus size={18}/></span><span><strong>Create a booking</strong><small>Add a new service booking</small></span><ArrowRight size={16}/></button>}{canRecordPayment && <button className="quick-action" onClick={() => openPayment("in")}><span className="quick-icon green"><ArrowDownLeft size={18}/></span><span><strong>Record Pay In</strong><small>Receive a client payment</small></span><ArrowRight size={16}/></button>}{canRecordPayment && <button className="quick-action" onClick={() => openPayment("out")}><span className="quick-icon orange"><ArrowUpRight size={18}/></span><span><strong>Record Pay Out</strong><small>Pay a vendor or supplier</small></span><ArrowRight size={16}/></button>}{rolePerms.crmRead && <button className="quick-action" onClick={() => navigate("/leads")}><span className="quick-icon blue"><Target size={18}/></span><span><strong>Business Lead Tracker</strong><small>{leadSummary.countedRecords} counted leads · {leadSummary.actionRequiredCount} follow-up alert{leadSummary.actionRequiredCount === 1 ? "" : "s"}</small></span><ArrowRight size={16}/></button>}<div className="quick-summary"><div><span>{dashboardBookingStatus !== "ALL" ? `${dashboardBookingStatus} bookings` : globalDateRange.isFiltered ? "Bookings in range" : "Active bookings"}</span><strong>{dashboardStatusBookings.length}</strong></div><div><span>{globalDateRange.isFiltered ? "Transactions in range" : "Transactions"}</span><strong>{dashboardPayments.length}</strong></div></div></>)}</section></div>
            </>
          )}
        </div>}
        {page === "payment" && <><div className="page-heading"><div><div className="eyebrow">FINANCE / PAYMENT</div><h1>Payment overview</h1><p>A clear view of money in, money out, and what’s still due.</p></div>{paymentActions()}</div>
          <div className="filter-row"><div className="segmented">{["All", "Today", "This Week", "This Month", "Custom"].map(x => <button key={x} className={period === x ? "selected" : ""} onClick={() => { setPeriod(x); if (x === "All") applyGlobalDateRange("ALL"); else if (x === "Today") applyGlobalDateRange("TODAY"); else if (x === "This Week") applyGlobalDateRange("THIS_WEEK"); else if (x === "This Month") applyGlobalDateRange("THIS_MONTH"); else applyGlobalDateRange("CUSTOM", customFrom, customTo); }}>{x}</button>)}</div>{period === "Custom" && <div className="custom-range"><input type="date" value={customFrom} onChange={e => { setCustomFrom(e.target.value); applyGlobalDateRange("CUSTOM", e.target.value, customTo); }}/><span>to</span><input type="date" value={customTo} onChange={e => { setCustomTo(e.target.value); applyGlobalDateRange("CUSTOM", customFrom, e.target.value); }}/></div>}<span className="filter-hint"><Filter size={14}/> Movement filtered by transaction date {renderHideBtn("payment-overview-metrics", "Ringkasan KPI Payment", false)}</span></div>
          {(() => { const refToday = today(); const weekRange = resolveGlobalDateRange("THIS_WEEK", undefined, undefined, refToday); const monthRange = resolveGlobalDateRange("THIS_MONTH", undefined, undefined, refToday); const allDates = activePayments.map(p => p.transactionDate).filter(Boolean).sort(); const rawFrom = period === "All" ? (allDates[0] || refToday) : period === "Today" ? refToday : period === "This Week" ? (weekRange.from || refToday) : period === "This Month" ? (monthRange.from || refToday) : (customFrom || refToday); const rawTo = period === "All" ? (allDates[allDates.length - 1] || refToday) : period === "Today" ? refToday : period === "This Week" ? (weekRange.to || refToday) : period === "This Month" ? (monthRange.to || refToday) : (customTo || refToday); const from = rawFrom <= rawTo ? rawFrom : rawTo; const to = rawFrom <= rawTo ? rawTo : rawFrom; const movement = period === "All" ? activePayments : activePayments.filter(p => p.transactionDate >= from && p.transactionDate <= to); const incoming = movement.filter(p => p.direction === "in" && !isAgentAdminFeeChargePayment(p)).reduce((a,p)=>a+num(p.baseAmount),0); const outgoing = movement.filter(p => p.direction === "out").reduce((a,p)=>a+num(p.baseAmount),0); const inlineAdminFeeMovement = movement.filter(p => p.direction === "out" && !isRemittanceAdminFeePayment(p)).reduce((a, p) => a + computePaymentAdminFeeBaseIdr(p), 0); const slipAdminFeeMovement = movement.filter(p => p.direction === "out" && isRemittanceAdminFeePayment(p)).reduce((a, p) => a + num(p.baseAmount), 0); const adminFeeMovement = inlineAdminFeeMovement + slipAdminFeeMovement; const netMovementWithAdmin = incoming - outgoing - inlineAdminFeeMovement; const movementByCur = new Map<string, { inAmt: number; outAmt: number }>(); movement.forEach((p) => { if (isAgentAdminFeeChargePayment(p)) return; const c = (p.currency || "IDR").toUpperCase(); const s = movementByCur.get(c) || { inAmt: 0, outAmt: 0 }; if (p.direction === "in") s.inAmt += num(p.amount); else s.outAmt += num(p.amount); movementByCur.set(c, s); }); const movementCurRows = Array.from(movementByCur.entries()); return <>{!hiddenSections["payment-overview-metrics"] && (<><div className="metrics-grid three"><Metric label="Total Pay In" value={money(incoming)} icon={<ArrowDownLeft size={18}/>} color="green" note="Client payments received (dihitung utuh)"/><Metric label="Total Pay Out" value={money(outgoing)} icon={<ArrowUpRight size={18}/>} color="orange" note="Vendor payments made"/><Metric label="Net Movement" value={money(netMovementWithAdmin)} icon={<Activity size={18}/>} color="blue" note={adminFeeMovement > 0 ? `Sudah dikurangi Biaya Admin ${money(adminFeeMovement)}` : "Pay In minus Pay Out"}/></div><div className="metrics-grid three secondary-metrics"><Metric label="Outstanding Client" value={dashboardReceivable} icon={<Users size={18}/>} color="blue" note="Original booking currencies"/><Metric label="Outstanding Vendor" value={dashboardPayable} icon={<CreditCard size={18}/>} color="purple" note="Original booking currencies"/><Metric label="Cash / Bank Balance" value={money(assetBalance)} icon={<Wallet size={18}/>} color="slate" note="Opening balance + movement (termasuk admin Pay Out)"/></div></>)}<div className="dashboard-columns payment-columns"><section className="panel chart-panel"><div className="panel-heading"><div><h2>Transaction trend</h2><p>Payment activity for selected period · IDR</p></div><div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}><div className="chart-legend"><span><i className="legend-green"/>Pay In</span><span><i className="legend-orange"/>Pay Out</span></div>{renderHideBtn("payment-chart", "Transaction Trend")}</div></div>{!hiddenSections["payment-chart"] && <TrendChart payments={movement} from={from} to={to}/>}</section><section className="panel movement-panel"><div className="panel-heading"><div><h2>Movement summary</h2><p>At a glance · Multi-Kurs &amp; Konsolidasi IDR</p></div>{renderHideBtn("payment-movement", "Movement Summary")}</div>{!hiddenSections["payment-movement"] && (<><div className="movement-line"><span><i className="legend-green"/>Pay In (Utuh)</span><strong>{money(incoming)}</strong></div><div className="movement-line"><span><i className="legend-orange"/>Pay Out</span><strong>{money(outgoing)}</strong></div>{adminFeeMovement > 0 && <div className="movement-line"><span><i className="legend-orange"/>Total Biaya Admin</span><strong>−{money(adminFeeMovement)}</strong></div>}<div className="movement-total"><span>Net movement (IDR)</span><strong>{money(netMovementWithAdmin)}</strong></div>{movementCurRows.length > 0 && (<div style={{ marginTop: "8px", paddingTop: "8px", borderTop: "1px dashed var(--line)", display: "flex", flexDirection: "column", gap: "4px" }}><small style={{ fontSize: "10px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>Arus Kas Per Mata Uang Bayar:</small>{movementCurRows.map(([c, vals]) => (<div key={c} style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", fontFamily: "monospace", fontVariantNumeric: "tabular-nums" }}><span style={{ fontWeight: 700, color: "var(--navy)" }}>{c}</span><span>{vals.inAmt > 0 ? <strong style={{ color: "#059669" }}>+{money(vals.inAmt, c)}</strong> : null}{vals.inAmt > 0 && vals.outAmt > 0 ? " / " : ""}{vals.outAmt > 0 ? <strong style={{ color: "#d97706" }}>−{money(vals.outAmt, c)}</strong> : null}</span></div>))}</div>)}<div className="movement-foot">Based on {movement.length} transaction{movement.length === 1 ? "" : "s"} in this period.</div></>)}</section></div></>; })()}
          <section className="panel table-panel"><div className="panel-heading"><div><h2>Recent transactions</h2><p>Your latest incoming and outgoing payments (Nominal Asal, Konversi &amp; Multi-Kurs)</p></div><div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}><TableExportButton size="xs" disabled={!activePayments.length} getData={() => { const totalAdmIdr = activePayments.filter(p => p.direction === "out").reduce((s, p) => s + (isRemittanceAdminFeePayment(p) ? num(p.baseAmount) : computePaymentAdminFeeBaseIdr(p)), 0); const totalNetKasIdr = activePayments.reduce((s, p) => s + computePaymentCashDeltaIdr(p), 0); const curFlow = new Map<string, { inAmt: number; outAmt: number; inIdr: number; outIdr: number }>(); activePayments.forEach((p) => { if (isAgentAdminFeeChargePayment(p)) return; const c = (p.currency || "IDR").toUpperCase(); const slot = curFlow.get(c) || { inAmt: 0, outAmt: 0, inIdr: 0, outIdr: 0 }; if (p.direction === "in") { slot.inAmt += num(p.amount); slot.inIdr += num(p.baseAmount); } else { slot.outAmt += num(p.amount); slot.outIdr += num(p.baseAmount); } curFlow.set(c, slot); }); return { filename: `tamima-transactions-${today()}`, sheetName: "Transactions", title: "Daftar Transaksi Terbaru (Multi-Kurs)", subtitle: `${activePayments.length} transaksi · Total Biaya Admin: ${money(totalAdmIdr)}`, headers: ["No. Transaksi", "Arah", "Tanggal", "Client / Vendor", "Booking Ref", "Akun Kas", "Sumber Dana", "Akun Tujuan", "Metode", "Mata Uang Bayar", "Nominal Bayar", "Kurs Transaksi", "Base IDR", "Mata Uang Asal Booking", "Nominal Tertagih (Asal)", "Ekuivalen Booking (Asal)", "Kurs Mata Uang Asal", "Sisa Balance (Asal)", "Biaya Admin (IDR)", "Note Biaya Admin", "Net Transaksi (IDR)", "Akun Penerima Biaya Admin", "Status", "Deskripsi"], rows: [...activePayments.map(p => { const isOut = p.direction === "out"; const isAgentCharge = isAgentAdminFeeChargePayment(p); const sideDir: "in" | "out" = isOut ? "out" : "in"; const b = p.bookingId != null ? bookingById.get(p.bookingId) : undefined; const isAdm = isRemittanceAdminFeePayment(p); const isChargedAgent = isOut && isPaymentAdminFeeChargedToAgent(p); const signMul = isAgentCharge ? -1 : 1; const originCur = b && !isAdm ? (sideDir === "in" ? sellCur(b) : costCur(b)) : p.currency; const targetBill = b && !isAdm ? num(sideDir === "in" ? b.sell : b.hpp) : 0; const bookingPays = b && !isAdm ? allPayments.filter(x => x.bookingId === b.id) : undefined; const origRate = b && !isAdm ? resolveBookingOriginRate(b, sideDir, bookingPays) : num(p.actualRate || 1); const conv = b && !isAdm ? convertPaymentToOriginCurrency(p, originCur, origRate, targetBill) : null; const sideProg = b && !isAdm ? computeBookingSideProgress(b, allPayments, sideDir) : null; const feeIdr = isAdm ? num(p.baseAmount) : isOut ? computePaymentAdminFeeBaseIdr(p) : 0; const netIdr = computePaymentCashDeltaIdr(p); return [p.number, isAgentCharge ? "Potongan Adm Agen (Non-Kas)" : isOut ? "Pay Out" : "Pay In", p.transactionDate, partyName(p.partyId), isAdm ? (String(p.notes || "").match(/\|REF:([^|\]]+)/)?.[1] ? `Ref ${String(p.notes || "").match(/\|REF:([^|\]]+)/)?.[1]} (Non-Tagihan)` : "Non-Booking") : bookingRef(p.bookingId), accountName(p.accountId), resolvePaymentSourceLabel(p, data?.parties || [], data?.accounts || []), resolvePaymentDestinationLabel(p, data?.parties || [], data?.accounts || []), p.method, p.currency, signMul * num(p.amount), num(p.actualRate), signMul * num(p.baseAmount), originCur, b && !isAdm ? targetBill : "", conv ? signMul * conv.convertedAmount : signMul * num(p.amount), conv ? conv.originRate : num(p.actualRate), sideProg ? sideProg.remainingOriginal : "", feeIdr, extractPaymentAdminFeeNote(p.notes) || "", netIdr, isAgentCharge ? "Potongan Pay In Agen" : isChargedAgent ? "Dibebankan ke Agen" : isOut && p.adminFeeAllocationAccountId ? accountName(p.adminFeeAllocationAccountId) : "", approvalBadge(p).label, p.description]; }), ...Array.from(curFlow.entries()).map(([cur, v]) => [`RINGKASAN MATA UANG ${cur}`, "MULTI-KURS", "", "", "", "", "", "", "", cur, Math.round((v.inAmt - v.outAmt) * 100) / 100, "", Math.round((v.inIdr - v.outIdr) * 100) / 100, "", "", "", "", "", "", "", "", "", "SUMMARY", `In: ${money(v.inAmt, cur)} · Out: ${money(v.outAmt, cur)}`]), ["TOTAL BIAYA ADMIN (IDR)", "", "", "", "", "", "", "", "", "IDR", "", "", "", "IDR", "", "", "", "", totalAdmIdr, "Centang & Note Tersinkron", totalNetKasIdr, "Akun Beban Admin (Pay Out)", "SUMMARY", "Pay In dihitung utuh; Biaya Admin Pay Out otomatis mengurangi total transaksi"]] }; }} /><button className="text-link" onClick={() => navigate("/payment/report")}>View report <ArrowRight size={15}/></button>{renderHideBtn("payment-recent-tx", "Recent Transactions")}</div></div>{!hiddenSections["payment-recent-tx"] && transactionsTable(5)}</section>
        </>}
        {(page === "pay-in" || page === "pay-out") && (() => {
          const dir = page === "pay-in" ? "in" : "out";
          const dirArchivedPayments = archivedVoidPayments.filter((p) => p.direction === dir);
          return <>
          <div className="page-heading"><div><div className="eyebrow">PAYMENT / {page === "pay-in" ? "PAY IN" : "PAY OUT"}</div><h1>{page === "pay-in" ? "Pay In" : "Pay Out"}</h1><p>{page === "pay-in" ? "Record money received from clients and agents." : "Record payments made to vendors and suppliers."}</p></div><div className="action-row">{canRecordPayment && <button type="button" className="btn btn-outline" onClick={() => setPaymentModal({ direction: "out", adminFeeOnlyMode: true })}><Plus size={15} /> Biaya Admin</button>}<Badge tone={page === "pay-in" ? "success" : "warning"}>{page === "pay-in" ? "Money received" : "Money paid"}</Badge></div></div>{canRecordPayment && <div className="form-layout"><section className="panel form-panel"><div className="panel-heading"><div><h2>New {page === "pay-in" ? "Pay In" : "Pay Out"}</h2><p>Amounts are converted to IDR using the actual rate you enter.</p></div>{renderHideBtn(`payment-form-${dir}`, `Form ${page === "pay-in" ? "Pay In" : "Pay Out"}`)}</div>{!hiddenSections[`payment-form-${dir}`] && <PaymentForm key={page} direction={dir} data={data} onSaved={onSaved}/>}</section><aside className="panel help-panel">{hiddenSections[`payment-help-${dir}`] ? (<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}><strong style={{ fontSize: "12.5px", color: "var(--navy)" }}>How it works</strong>{renderHideBtn(`payment-help-${dir}`, "Panduan Pembayaran", false)}</div>) : (<><div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}><span className="help-icon"><CircleHelp size={20}/></span>{renderHideBtn(`payment-help-${dir}`, "Panduan Pembayaran", false)}</div><h3>How it works</h3><p>Link a payment to a booking to update its balance and status automatically.</p><div className="help-step"><span>01</span><div><strong>Choose a party & booking</strong><small>Only matching bookings are shown.</small></div></div><div className="help-step"><span>02</span><div><strong>Enter the actual rate</strong><small>Saved permanently with this payment.</small></div></div><div className="help-step"><span>03</span><div><strong>Centang &amp; note biaya admin</strong><small>History, account, booking and reports stay in sync.</small></div></div></>)}</aside></div>}<section className="panel table-panel"><div className="panel-heading"><div><h2>{page === "pay-in" ? "Pay In" : "Pay Out"} history</h2><p>All recorded {page === "pay-in" ? "receipts" : "disbursements"} · Mata uang fleksibel &amp; balance asal booking</p></div><div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}><button type="button" className={`btn ${draftTextToggle ? "btn-primary" : "btn-outline"}`} onClick={() => setDraftTextToggle(v => !v)} style={{ height: "32px", fontSize: "11px", padding: "0 10px", display: "inline-flex", alignItems: "center", gap: "5px" }} title="Toggle mode tombol Draft Text"><MessageSquareText size={14} /><span>Draft Text</span><span style={{ fontSize: "8.5px", fontWeight: 800, padding: "1px 4px", borderRadius: "8px", background: draftTextToggle ? "rgba(255,255,255,.22)" : "var(--navy-tint)", color: draftTextToggle ? "#FFFFFF" : "var(--navy)" }}>{draftTextToggle ? "ON" : "OFF"}</span></button><select aria-label="Filter Metode" className="filter-search-select" value={paymentMethodFilter} onChange={e => { setPaymentMethodFilter(e.target.value); setTablePage(1); }}><option value="ALL">Semua Metode</option><option value="Bank Transfer">Bank Transfer</option><option value="Cash">Cash</option><option value="Remittance">Remittance</option><option value="Card">Card</option><option value="Other">Other</option></select><SearchBox value={search} onChange={v => {setSearch(v); setTablePage(1);}} placeholder="Cari transaksi, deskripsi..." /><TableExportButton size="xs" disabled={!visiblePayments.length} getData={() => { const totalAdmDirIdr = dir === "out" ? visiblePayments.reduce((s, p) => s + (isRemittanceAdminFeePayment(p) ? num(p.baseAmount) : computePaymentAdminFeeBaseIdr(p)), 0) : 0; const totalBaseDirIdr = visiblePayments.filter(p => !isAgentAdminFeeChargePayment(p)).reduce((s, p) => s + num(p.baseAmount), 0); const totalNetDirIdr = visiblePayments.reduce((s, p) => s + computePaymentCashDeltaIdr(p), 0); const byCur = new Map<string, { amt: number; idr: number }>(); visiblePayments.forEach((p) => { if (isAgentAdminFeeChargePayment(p)) return; const c = (p.currency || "IDR").toUpperCase(); const slot = byCur.get(c) || { amt: 0, idr: 0 }; slot.amt += num(p.amount); slot.idr += num(p.baseAmount); byCur.set(c, slot); }); return { filename: `tamima-${page}-${today()}`, sheetName: page === "pay-in" ? "Pay In" : "Pay Out", title: page === "pay-in" ? "Riwayat Pay In (Multi-Kurs)" : "Riwayat Pay Out (Multi-Kurs)", subtitle: `${visiblePayments.length} transaksi · Total Biaya Admin: ${money(totalAdmDirIdr)}`, headers: ["No. Transaksi", "Tanggal", "Client / Vendor", "Booking Ref", "Akun Kas", "Sumber Dana", "Akun Tujuan", "Metode", "Mata Uang Bayar", "Nominal Bayar", "Kurs Transaksi", "Base IDR", "Mata Uang Asal Booking", "Nominal Tertagih (Asal)", "Ekuivalen Booking (Asal)", "Kurs Mata Uang Asal", "Sisa Balance (Asal)", "Biaya Admin (IDR)", "Note Biaya Admin", "Net Transaksi (IDR)", "Akun Penerima Biaya Admin", "Status", "Deskripsi"], rows: [...visiblePayments.map(p => { const isOut = p.direction === "out"; const isAgentCharge = isAgentAdminFeeChargePayment(p); const isChargedAgent = isOut && isPaymentAdminFeeChargedToAgent(p); const signMul = isAgentCharge ? -1 : 1; const b = p.bookingId != null ? bookingById.get(p.bookingId) : undefined; const isAdm = isRemittanceAdminFeePayment(p); const originCur = b && !isAdm ? (dir === "in" ? sellCur(b) : costCur(b)) : p.currency; const targetBill = b && !isAdm ? num(dir === "in" ? b.sell : b.hpp) : 0; const bookingPays = b && !isAdm ? allPayments.filter(x => x.bookingId === b.id) : undefined; const origRate = b && !isAdm ? resolveBookingOriginRate(b, dir, bookingPays) : num(p.actualRate || 1); const conv = b && !isAdm ? convertPaymentToOriginCurrency(p, originCur, origRate, targetBill) : null; const sideProg = b && !isAdm ? computeBookingSideProgress(b, allPayments, dir) : null; const feeIdr = isAdm ? num(p.baseAmount) : isOut ? computePaymentAdminFeeBaseIdr(p) : 0; const netIdr = computePaymentCashDeltaIdr(p); return [p.number, p.transactionDate, partyName(p.partyId), isAdm ? (String(p.notes || "").match(/\|REF:([^|\]]+)/)?.[1] ? `Ref ${String(p.notes || "").match(/\|REF:([^|\]]+)/)?.[1]} (Non-Tagihan)` : "Non-Booking") : bookingRef(p.bookingId), accountName(p.accountId), resolvePaymentSourceLabel(p, data?.parties || [], data?.accounts || []), resolvePaymentDestinationLabel(p, data?.parties || [], data?.accounts || []), p.method, p.currency, signMul * num(p.amount), num(p.actualRate), signMul * num(p.baseAmount), originCur, b && !isAdm ? targetBill : "", conv ? signMul * conv.convertedAmount : signMul * num(p.amount), conv ? conv.originRate : num(p.actualRate), sideProg ? sideProg.remainingOriginal : "", feeIdr, extractPaymentAdminFeeNote(p.notes) || "", netIdr, isAgentCharge ? "Potongan Pay In Agen" : isChargedAgent ? "Dibebankan ke Agen" : isOut && p.adminFeeAllocationAccountId ? accountName(p.adminFeeAllocationAccountId) : "", approvalBadge(p).label, p.description]; }), ...Array.from(byCur.entries()).map(([cur, v]) => [`RINGKASAN ${cur}`, "", "", "", "", "", "", "", cur, Math.round((v.amt * 100)) / 100, "", Math.round((v.idr * 100)) / 100, "", "", "", "", "", "", "", "", "", "SUMMARY", `Total ${page === "pay-in" ? "Pay In" : "Pay Out"} mata uang ${cur}`]), ["TOTAL BIAYA ADMIN (IDR)", "", "", "", "", "", "", "", "IDR", "", "", totalBaseDirIdr, "IDR", "", "", "", "", totalAdmDirIdr, "Centang & Note Tersinkron", totalNetDirIdr, dir === "out" ? "Akun Penerima Biaya Admin" : "Pay In Dihitung Utuh", "SUMMARY", dir === "out" ? "Total Biaya Admin Pay Out mengurangi net kas transaksi" : "Total Pay In dihitung penuh tanpa potongan biaya admin"]] }; }} />{renderHideBtn(`payment-history-${dir}`, `Riwayat ${page === "pay-in" ? "Pay In" : "Pay Out"}`)}</div></div>{!hiddenSections[`payment-history-${dir}`] && <>{transactionsTable()}{tablePagination()}</>}</section>
          {dirArchivedPayments.length > 0 && (
            <section className="panel table-panel" style={{ borderColor: "var(--line)", background: "var(--surface)" }}>
              <div className="panel-heading" style={{ cursor: "pointer" }} onClick={() => setShowPaymentArchive((v) => !v)}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <Archive size={16} style={{ color: "var(--orange-line)" }} />
                  <div>
                    <h2>Arsip Void / Reversal ({dirArchivedPayments.length})</h2>
                    <p>Dipindahkan dari daftar aktif · Tidak tampil pada dokumen cetak, print, maupun download.</p>
                  </div>
                </div>
                <button type="button" className="btn btn-outline" style={{ height: "30px", fontSize: "11px", padding: "0 10px" }}>
                  {showPaymentArchive ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  <span>{showPaymentArchive ? "Tutup Arsip" : "Lihat Arsip"}</span>
                </button>
              </div>
              {showPaymentArchive && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Transaction</th>
                        <th>Date</th>
                        <th>Client / Vendor</th>
                        <th>Booking Ref</th>
                        <th>Sumber → Tujuan</th>
                        <th className="right">Amount</th>
                        <th className="right">Biaya Admin</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dirArchivedPayments.map((p) => {
                        const arcFee = computePaymentAdminFeeBaseIdr(p);
                        return (
                          <tr key={p.id} style={{ opacity: isPaymentVoided(p) ? 0.65 : 0.9 }}>
                            <td>
                              <strong className="mono" style={isPaymentVoided(p) ? { textDecoration: "line-through" } : { color: "#be123c" }}>{p.number}</strong>
                              <small style={{ display: "block" }}>{p.description}{p.notes ? ` · ${p.notes}` : ""}</small>
                            </td>
                            <td className="muted">{dateText(p.transactionDate)}</td>
                            <td>{partyName(p.partyId)}</td>
                            <td className="mono muted">{bookingRef(p.bookingId)}</td>
                            <td className="muted" style={{ fontSize: "10.5px" }}>
                              <div>Dari: {resolvePaymentSourceLabel(p, data?.parties || [], data?.accounts || [])}</div>
                              <div>Ke: {resolvePaymentDestinationLabel(p, data?.parties || [], data?.accounts || [])}</div>
                            </td>
                            <td className="right mono">
                              <span style={isPaymentVoided(p) ? { textDecoration: "line-through" } : { color: "#be123c", fontWeight: 700 }}>
                                {num(p.amount) < 0 ? "−" : ""}{money(Math.abs(num(p.amount)), p.currency)}
                              </span>
                              <small style={{ display: "block" }}>{num(p.baseAmount) < 0 ? "−" : ""}{money(Math.abs(num(p.baseAmount)))}</small>
                            </td>
                            <td className="right mono">
                              {Math.abs(arcFee) >= 0.01 ? (
                                <span style={isPaymentVoided(p) ? { textDecoration: "line-through" } : { color: "#be123c", fontWeight: 700 }}>
                                  {arcFee < 0 ? "−" : ""}{money(Math.abs(arcFee))}
                                </span>
                              ) : "—"}
                            </td>
                            <td><Badge tone={approvalBadge(p).tone}>{approvalBadge(p).label}</Badge></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
          {page === "pay-out" && <section className="panel table-panel"><div className="panel-heading"><div><h2>Remittance delivery legs</h2><p>Kantor → remittance → vendor · layered cash tracking</p></div>{renderHideBtn("payout-remittance-legs", "Remittance Delivery Legs")}</div>{!hiddenSections["payout-remittance-legs"] && <TransferLegs data={data} onSaved={onSaved}/>}</section>}
        </>; })()}
        {page === "bookings" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <BookingModule
              bookings={allBookings}
              data={data}
              partyName={partyName}
              accountName={accountName}
              openPayment={openPayment}
              onNavigate={navigate}
              onNewBooking={canCreateBooking ? () => setBookingModal(true) : undefined}
              initialBookingId={selectedBooking}
              initialDetailTab={selectedDetailTab}
              onSelectBooking={(id) => {
                setSelectedBooking(id);
                if (id == null) setSelectedDetailTab(undefined);
              }}
              onOpenReceipt={(payment) => {
                const linkedBooking = payment.bookingId ? bookingById.get(payment.bookingId) : undefined;
                if (linkedBooking && data) {
                  openBookingDocumentViewer("RECEIPT", linkedBooking, payment);
                  return;
                }
                const rc = makeReceiptFromPayment(payment, data!);
                setTemplateViewer({
                  type: "RECEIPT",
                  docNumber: rc.receiptNumber,
                  bookingId: payment.bookingId || undefined,
                  paymentId: payment.id,
                  receiptData: rc,
                });
              }}
              onOpenBookingDocument={openBookingDocumentViewer}
              onOpenMobilePass={(b) => setMobilePassBooking(b)}
              syncedDateRange={globalDateRange}
              onRefresh={() => refresh(true)}
              onToast={setToast}
              firebaseDocs={firebaseDocs}
              jamaahManifests={jamaahManifests}
              pgDocs={data.documentSummaries || []}
              firebaseUser={firebaseUser}
              onSignInFirebase={handleFirebaseSignIn}
              onOpenStorageVault={(bId) => {
                setStorageBookingFocusId(bId);
                navigate("/storage");
              }}
            />
          </Suspense>
        )}
        {page === "storage" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <StorageVaultPage
              bookings={allBookings}
              partyName={partyName}
              companyProfile={data.settings.companyProfile}
              firebaseUser={firebaseUser}
              firebaseDocs={firebaseDocs}
              jamaahManifests={jamaahManifests}
              onSignIn={handleFirebaseSignIn}
              onToast={setToast}
              initialBookingId={storageBookingFocusId}
              onOpenBooking={(bId) => {
                openBookingDrawer(bId, allBookings, "parties-docs");
              }}
            />
          </Suspense>
        )}
        {page === "remittance" && <>
          <div className="page-heading">
            <div>
              <div className="eyebrow">WORKSPACE / INTERMEDIARY SAUDI CASH</div>
              <h1>Remittance &amp; Penukaran Cash Riyal</h1>
              <p>Skema penukaran &amp; antar cash Riyal di Saudi: bayar langsung ke akun Remittance (kurs berlaku + biaya admin minimal), kirim detail billing &amp; invoice vendor, dan tagihan vendor otomatis berkurang tersinkron.</p>
            </div>
            {canManageRemittance && (
              <div className="action-row">
                <button className="btn btn-outline" onClick={()=>setRemitModal("new")}><Plus size={16}/> Add Remittance</button>
                <button className="btn btn-primary" onClick={()=>setPaymentModal({ direction: "out", defaultMethod: "Remittance" })}><Plus size={16}/> Req Penukaran &amp; Antar Cash</button>
              </div>
            )}
          </div>
          <section className="panel">
            <div className="panel-heading"><div><h2>Remittance partners</h2><p>{data.remittances.length} registered cash-delivery intermediaries</p></div>{renderHideBtn("remittance-partners", "Remittance Partners")}</div>
            {!hiddenSections["remittance-partners"] && (
              <div className="contact-list">
                {data.remittances.map(r => {
                  const minAdm = num(r.minAdminFee);
                  const minSar = num(r.minExchangeAmountSar);
                  return (
                    <div className="contact-row" key={r.id}>
                      <div className="contact-avatar">{r.name.split(" ").slice(0,2).map(x=>x[0]).join("")}</div>
                      <div className="contact-detail">
                        <strong>{r.name} <Badge tone={r.status==="Active"?"success":"neutral"}>{r.status}</Badge></strong>
                        <small>{r.code} · {[r.city,r.country].filter(Boolean).join(", ")||"Location not set"}</small>
                        <small>PIC: {r.picName||"—"}{r.picRole?` · ${r.picRole}`:""}{r.picPhone?` · ${r.picPhone}`:""}</small>
                        <small>Rekening: {r.bankName||"—"}{r.bankAccountNumber?` · ${r.bankAccountNumber}`:""}{r.bankAccountName?` (a.n. ${r.bankAccountName})`:""}</small>
                      </div>
                      <div className="contact-meta" style={{ fontVariantNumeric: "tabular-nums" }}>
                        <span>{r.defaultRate?`Kurs Berlaku: Rp ${Number(r.defaultRate).toLocaleString("id-ID")}`:"No default rate"}</span>
                        <span>Min Adm: {minAdm > 0 ? money(minAdm, r.adminFeeCurrency || "IDR") : "Tanpa minimum"} · Min Cash: {minSar > 0 ? `SAR ${minSar.toLocaleString("en-US")}` : "Bebas"}</span>
                        <span>{data.transfers.filter(t=>t.remittanceId===r.id).length} delivery legs (Auto-Sync Vendor)</span>
                      </div>
                      {canManageRemittance && (
                        <button className="icon-btn" aria-label={`Edit ${r.name}`} onClick={()=>setRemitModal(r)}><Settings2 size={15}/></button>
                      )}
                    </div>
                  );
                })}
                {!data.remittances.length && <Empty title="No remittance companies" detail="Add your first cash-delivery partner." />}
              </div>
            )}
          </section>
          <section className="panel table-panel">
            <div className="panel-heading"><div><h2>Cash Riyal Delivery Legs (Saudi)</h2><p>Bayar ke rekening Remittance → Antar cash Riyal ke Vendor dgn note invoice → Tagihan Vendor otomatis berkurang tersinkron</p></div>{renderHideBtn("remittance-legs", "Cash Riyal Delivery Legs")}</div>
            {!hiddenSections["remittance-legs"] && <TransferLegs data={data} onSaved={onSaved}/>}
          </section>
        </>}
        {page === "invoice" && <DocumentsModule data={data} onToast={setToast}/>}
        {page === "umrah" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <UmrahOpsHub
              jamaahManifests={jamaahManifests}
              currentUserRole={currentUser?.role}
              onNavigate={navigate}
              onOpenBooking={(bookingId) => openBookingDrawer(bookingId, allBookings)}
              onToast={setToast}
            />
          </Suspense>
        )}
        {page === "travel-docs" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <TravelDocsHub
              initialTab={typeof window !== "undefined" ? parseTravelDocsTab(new URLSearchParams(window.location.search).get("tab")) : "overview"}
              currentUserRole={currentUser?.role}
              onNavigate={navigate}
              onOpenBooking={(bookingId) => openBookingDrawer(bookingId, allBookings)}
              onOpenLegacyDoc={(docType, bookingId) => {
                const bk = allBookings.find((b) => b.id === bookingId);
                if (bk) openBookingDocumentViewer(docType, bk);
              }}
              onToast={setToast}
            />
          </Suspense>
        )}
        {page === "cash-desk" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <CashDeskHub
              currentUserRole={currentUser?.role}
              onNavigate={navigate}
              onOpenBooking={(bookingId) => openBookingDrawer(bookingId, allBookings)}
              onOpenStatement={(partyId, kind) => {
                setReportTab(kind === "vendor" ? "Vendor" : "Client");
                setReportParty(String(partyId));
                navigate("/reports");
              }}
              onToast={setToast}
            />
          </Suspense>
        )}
        {page === "refund-saldo" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <RefundSaldoHub
              currentUserRole={currentUser?.role}
              allBookings={allBookings}
              allPayments={allPayments}
              allParties={data?.parties || []}
              onOpenBooking={(bookingId) => openBookingDrawer(bookingId, allBookings)}
              onRefreshWorkspace={() => void refresh(true)}
              onToast={setToast}
            />
          </Suspense>
        )}
        {page === "analytics" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <ManagementReportsHub
              currentUserRole={currentUser?.role}
              onNavigate={navigate}
              onOpenBooking={(bookingId) => openBookingDrawer(bookingId, allBookings)}
              onOpenStatement={(partyId, kind) => {
                setReportTab(kind === "vendor" ? "Vendor" : "Client");
                setReportParty(String(partyId));
                navigate("/reports");
              }}
              onToast={setToast}
            />
          </Suspense>
        )}
        {page === "approvals" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <ApprovalsOcrHub
              currentUserRole={currentUser?.role}
              onNavigate={navigate}
              onToast={setToast}
            />
          </Suspense>
        )}
        {(page === "visa-paket-info" || page === "visa-form-paket" || page === "visa-form-itinerary") && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">UMRAH / STANDALONE DOCUMENT SERVICE</div>
                <h1>
                  {page === "visa-form-paket"
                    ? "Form Paket Info (Visa Umroh)"
                    : page === "visa-form-itinerary"
                      ? "Form Itinerary (Agenda Jamaah)"
                      : "Paket Info & Itinerary"}
                </h1>
                <p>Layanan dokumen berdiri sendiri (tanpa terikat booking) — input form berdampingan langsung dengan hasil dokumen aktual siap cetak &amp; unduh.</p>
              </div>
              <div className="action-row" style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span
                  style={{
                    fontSize: "10.5px",
                    fontWeight: 700,
                    padding: "4px 10px",
                    borderRadius: "6px",
                    background: "#FFF7ED",
                    border: "1px solid #FDBA74",
                    color: "#C2410C",
                  }}
                >
                  Standalone · Tidak Terkait Booking
                </span>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setVisaCreateSignal(n => n + 1)}
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px", borderColor: "#FF5A00", color: "#c2410c", background: "#fff7ed" }}
                >
                  <Plus size={15} />
                  <span>Buat Baru</span>
                </button>
                <button type="button" className="btn btn-outline" onClick={() => navigate("/visa")}>
                  <Stamp size={14} /> Visa Processing
                </button>
                <button type="button" className="btn btn-outline" onClick={() => navigate("/umrah")}>
                  <Users size={14} /> Umrah Ops
                </button>
              </div>
            </div>
            <Suspense fallback={<LazyModuleFallback />}>
              <VisaPackageInfoModule
                hotelMaster={data.settings?.hotelMaster}
                initialTab={
                  page === "visa-form-paket"
                    ? "form-paket"
                    : page === "visa-form-itinerary"
                      ? "form-itinerary"
                      : "paket-info"
                }
                openCreateSignal={visaCreateSignal}
                openTabSignal={visaTabSignal}
                onToast={setToast}
                onSaveData={(saved) => setToast(`Dokumen "${saved.general.agencyOrPackageName}" berhasil disimpan!`)}
              />
            </Suspense>
          </>
        )}
        {page === "visa" && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">SERVICES / VISA</div>
                <h1>Visa</h1>
                <p>Service bookings, client payments, dan vendor obligations untuk layanan Visa.</p>
              </div>
              <div className="action-row" style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => navigate("/visa/paket-info/form-paket")}
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px", borderColor: "#FF5A00", color: "#c2410c", background: "#fff7ed" }}
                  title="Buka menu mandiri Form Paket Info (tidak terikat booking)"
                >
                  <FileText size={15} />
                  <span>Form Paket Info</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => navigate("/visa/paket-info/form-itinerary")}
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                  title="Buka menu mandiri Form Itinerary (tidak terikat booking)"
                >
                  <CalendarDays size={15} />
                  <span>Form Itinerary</span>
                </button>
                {canCreateBooking && (
                  <button className="btn btn-primary" onClick={() => setBookingModal(true)}>
                    <Plus size={16}/> New Booking
                  </button>
                )}
              </div>
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700/80 dark:bg-[#0F1E36]">
              <span className="font-semibold text-slate-500 dark:text-slate-400">Related workflows:</span>
              <button
                type="button"
                className="btn btn-outline"
                style={{ height: "28px", fontSize: "11px", padding: "0 10px" }}
                onClick={() => navigate("/visa/paket-info")}
              >
                <Sparkles size={13} /> Paket Info &amp; Itinerary (Standalone)
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ height: "28px", fontSize: "11px", padding: "0 10px" }}
                onClick={() => navigate("/visa/paket-info/form-paket")}
              >
                <FileText size={13} /> Form Paket Info
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ height: "28px", fontSize: "11px", padding: "0 10px" }}
                onClick={() => navigate("/visa/paket-info/form-itinerary")}
              >
                <CalendarDays size={13} /> Form Itinerary
              </button>
              <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/travel-docs?tab=visas")}>
                <Stamp size={13} /> Visa Applications
              </button>
              <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/travel-docs?tab=documents")}>
                <FileText size={13} /> Document Versions &amp; Expiry
              </button>
              <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/umrah")}>
                <Users size={13} /> Umrah Ops
              </button>
              <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/storage")}>
                <HardDrive size={13} /> Document Vault
              </button>
            </div>

            <ServicePage
              bookings={dashboardBookings.filter(b => b.service.toLowerCase() === "visa")}
              data={data}
              partyName={partyName}
              onSelect={(b, list) => openBookingDrawer(b.id, list || dashboardBookings.filter(x => x.service.toLowerCase() === "visa"))}
              openPayment={openPayment}
              onOpenVoucher={(b) => openBookingDocumentViewer("VOUCHER", b)}
              onOpenDocs={(b) => openBookingDrawer(b.id, dashboardBookings.filter(x => x.service.toLowerCase() === "visa"), "parties-docs")}
              onRefresh={() => refresh(true)}
              onToast={setToast}
              canCreateBooking={canCreateBooking}
              canRecordPayment={canRecordPayment}
              onNewBooking={() => setBookingModal(true)}
              onNavigate={navigate}
              emptyMeta={{
                purpose: "Manage visa bookings, client billing, vendor obligations, and Umrah package info in one ledger.",
                prerequisites: "Ensure Client/Agent and Visa Vendor records exist in Partners before creating a visa booking.",
                relatedPath: "/travel-docs?tab=visas",
                relatedLabel: "Open Visa Applications",
              }}
            />
          </>
        )}
        {services.some(s => s.key === page && page !== "visa") && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">SERVICES / {labels[page].toUpperCase()}</div>
                <h1>{labels[page]}</h1>
                <p>{page === "other" ? "Custom component bookings (Handling, Catering, City Tour, Al Baik, Lounge, etc.), client payments, and vendor obligations." : "Service bookings, client payments, and vendor obligations together."}</p>
              </div>
              <div className="action-row" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {["ticket", "haramain", "vehicle", "other", "la-b2b"].includes(page) && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => navigate(`/${page}/boarding-pass`)}
                  >
                    <Smartphone size={15}/> View Boarding Pass Mobile
                  </button>
                )}
                {page === "other" && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => navigate("/travel-docs")}
                  >
                    <FileText size={15} /> Ziarat Packages &amp; Vouchers
                  </button>
                )}
                {canCreateBooking && (
                  <button className="btn btn-primary" onClick={() => setBookingModal(true)}>
                    <Plus size={16}/> New Booking
                  </button>
                )}
              </div>
            </div>
            {page === "other" && (
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700/80 dark:bg-[#0F1E36]">
                <span className="font-semibold text-slate-500 dark:text-slate-400">Related workflows:</span>
                <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/travel-docs?tab=packages")}>
                  <Layers size={13} /> Ziarat Packages
                </button>
                <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/travel-docs?tab=departures")}>
                  <CalendarDays size={13} /> Departures
                </button>
                <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/travel-docs?tab=vouchers")}>
                  <FileText size={13} /> Vouchers &amp; CL
                </button>
                <button type="button" className="btn btn-outline" style={{ height: "28px", fontSize: "11px", padding: "0 10px" }} onClick={() => navigate("/bookings")}>
                  <ArrowRight size={13} /> All Bookings
                </button>
              </div>
            )}
            <ServicePage
              bookings={dashboardBookings.filter(b => normalizeServiceKey(b.service) === SERVICE_PAGE_TO_KEY[page])}
              data={data}
              partyName={partyName}
              onSelect={(b, list) => openBookingDrawer(b.id, list || dashboardBookings.filter(x => normalizeServiceKey(b.service) === SERVICE_PAGE_TO_KEY[page]))}
              openPayment={openPayment}
              onOpenVoucher={(b) => openBookingDocumentViewer("VOUCHER", b)}
              onOpenMobilePass={(b) => setMobilePassBooking(b)}
              onOpenDocs={(b) => openBookingDrawer(b.id, dashboardBookings.filter(x => normalizeServiceKey(x.service) === SERVICE_PAGE_TO_KEY[page]), "parties-docs")}
              onRefresh={() => refresh(true)}
              onToast={setToast}
              canCreateBooking={canCreateBooking}
              canRecordPayment={canRecordPayment}
              onNewBooking={() => setBookingModal(true)}
              onNavigate={navigate}
              emptyMeta={
                page === "other"
                  ? {
                      purpose: "Track handling, catering, city tour, lounge, and custom component bookings alongside client and vendor balances.",
                      prerequisites: "Prepare Client/Agent and Vendor partners, or configure reusable templates in Ziarat Packages.",
                      relatedPath: "/travel-docs?tab=packages",
                      relatedLabel: "Open Ziarat Packages",
                    }
                  : {
                      purpose: `Manage ${labels[page]} bookings, HPP & sell calculations, client receivables, and vendor payouts.`,
                      prerequisites: "Ensure Client/Agent and Vendor records exist in Partners before adding a booking.",
                      relatedPath: "/bookings",
                      relatedLabel: "View All Bookings",
                    }
              }
            />
          </>
        )}
        {page === "crm" && (
          <Suspense fallback={<LazyModuleFallback />}>
            <CrmHub
              parties={data.parties}
              bookings={allBookings}
              payments={allPayments}
              documents={(data.documentSummaries || []).map((doc) => {
                const bk = allBookings.find((b) => b.id === doc.bookingId);
                return {
                  id: doc.id,
                  documentNumber: doc.fileName || `${String(doc.documentType || "DOC").toUpperCase()}-${doc.id}`,
                  documentType: String(doc.documentType || "OTHER"),
                  bookingId: doc.bookingId,
                  partyId: bk?.clientId ?? null,
                  title: doc.title || doc.fileName || `${doc.documentType} Document`,
                  issueDate: bk?.invoiceDate || "",
                };
              })}
              leads={allLeads}
              accounts={data.accounts}
              currentUserRole={currentUser?.role}
              onAddParty={(kind) => setPartyModal(kind)}
              onEditParty={(p) => {
                const full = data.parties.find((x) => x.id === p.id);
                if (full) setPartyModal(full);
              }}
              onOpenBooking={(bookingId) => openBookingDrawer(bookingId, allBookings)}
              onOpenDocument={(type, bk, payment) => {
                const fullBk = allBookings.find((x) => x.id === bk.id);
                const fullPay = payment ? allPayments.find((x) => x.id === payment.id) : undefined;
                if (fullBk) openBookingDocumentViewer(type, fullBk, fullPay);
              }}
              onOpenStatement={(p) => {
                setReportTab(p.kind === "vendor" ? "Vendor" : "Client");
                setReportParty(String(p.id));
                navigate("/reports");
              }}
              onNavigate={navigate}
              onUsePackageForBooking={(seed) => {
                setBookingPackageSeed(seed);
                setBookingModal(true);
              }}
              onRefresh={() => refresh(true)}
              onToast={setToast}
            />
          </Suspense>
        )}
        {page === "leads" && <Suspense fallback={<LazyModuleFallback />}><LeadTrackerPage leads={allLeads} onRefresh={() => refresh(true)} onToast={setToast} onNavigate={navigate} /></Suspense>}
        {page === "settings" && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">WORKSPACE / SETTINGS</div>
                <h1>Settings & Konfigurasi Sistem</h1>
                <p>Identitas perusahaan, template invoice, parameter visa, chart of account, atau mulai dari awal dengan perusahaan baru.</p>
              </div>
              {settingsTab === "accounts" && canManageAccounts && (
                <button className="btn btn-primary" onClick={() => setAccountModal("new")}><Plus size={16}/> Add account</button>
              )}
            </div>
            <div className="segmented settings-tabs" style={{ marginBottom: "20px", display: "flex", flexWrap: "wrap", gap: "6px" }}>
              <button
                type="button"
                className={settingsTab === "profile" ? "selected" : ""}
                onClick={() => setSettingsTab("profile")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <Building2 size={15} />
                <span>Profil & Branding</span>
              </button>
              {canRoleAccessSettingsTab("new-company", currentUser?.role, accessMatrix) && (
                <button
                  type="button"
                  className={settingsTab === "new-company" ? "selected" : ""}
                  onClick={() => setSettingsTab("new-company")}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontWeight: 700,
                    color: settingsTab === "new-company" ? "#ffffff" : "#dc2626",
                  }}
                >
                  <Sparkles size={15} />
                  <span>Set as New Company (Mulai dari Awal)</span>
                  <span
                    style={{
                      fontSize: "9px",
                      padding: "1px 6px",
                      borderRadius: "8px",
                      background: settingsTab === "new-company" ? "rgba(255,255,255,0.25)" : "#fee2e2",
                      color: settingsTab === "new-company" ? "#ffffff" : "#b91c1c",
                      fontWeight: 800,
                    }}
                  >
                    NEW
                  </span>
                </button>
              )}
              <button
                type="button"
                className={settingsTab === "visa" ? "selected" : ""}
                onClick={() => setSettingsTab("visa")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <Plane size={15} />
                <span>Visa & Parameter Grup</span>
              </button>
              <button
                type="button"
                className={settingsTab === "hotels" ? "selected" : ""}
                onClick={() => setSettingsTab("hotels")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <Hotel size={15} />
                <span>Master Data Hotel</span>
              </button>
              <button
                type="button"
                className={settingsTab === "data-master" ? "selected" : ""}
                onClick={() => setSettingsTab("data-master")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: 700 }}
              >
                <FileSpreadsheet size={15} />
                <span>DATA MASTER</span>
              </button>
              <button
                type="button"
                className={settingsTab === "accounts" ? "selected" : ""}
                onClick={() => setSettingsTab("accounts")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <Wallet size={15} />
                <span>Chart of Account</span>
              </button>
              <button
                type="button"
                className={settingsTab === "clock-calendar" ? "selected" : ""}
                onClick={() => setSettingsTab("clock-calendar")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <Clock size={15} />
                <span>Jam Dunia &amp; Kalender</span>
              </button>
              <button
                type="button"
                className={settingsTab === "policies" ? "selected" : ""}
                onClick={() => setSettingsTab("policies")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <Settings2 size={15} />
                <span>System & Policies</span>
              </button>
              {canRoleAccessSettingsTab("access", currentUser?.role, accessMatrix) && (
                <button
                  type="button"
                  className={settingsTab === "access" ? "selected" : ""}
                  onClick={() => setSettingsTab("access")}
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                >
                  <Users size={15} />
                  <span>Users & Access</span>
                </button>
              )}
              <button
                type="button"
                className={settingsTab === "entitlements" ? "selected" : ""}
                onClick={() => setSettingsTab("entitlements")}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <ShieldCheck size={15} />
                <span>Subscription & Audit</span>
              </button>
            </div>
            {settingsTab === "profile" && (
              <>
                <div className="settings-note"><Building2 size={18}/><span>Profil perusahaan ini digunakan otomatis pada invoice, confirmation letter, kwitansi kas, dan seluruh dokumen cetak.</span></div>
                <CompanyProfileSettings data={data} onSaved={onSaved}/>
                <AndroidAppSettingsCard
                  snapshotSavedAt={offlineSnapshotSavedAt}
                  onRefreshSync={() => {
                    void refresh(true);
                    setToast("Sinkronisasi snapshot offline selesai.");
                  }}
                  onClearOfflineCache={() => {
                    clearWorkspaceOfflineSnapshot();
                    setOfflineSnapshotSavedAt(null);
                    setToast("Snapshot offline lokal telah dibersihkan.");
                  }}
                  onToast={setToast}
                />
              </>
            )}
            {settingsTab === "clock-calendar" && (
              <Suspense fallback={<LazyModuleFallback />}>
                <LiveOpsSettingsPanel
                  prefs={liveOpsPrefs}
                  onChange={handleUpdateLiveOpsPrefs}
                  onNavigate={navigate}
                  onToast={setToast}
                />
              </Suspense>
            )}
            {settingsTab === "new-company" && canRoleAccessSettingsTab("new-company", currentUser?.role, accessMatrix) && (
              <SetAsNewCompanyPanel data={data} onSaved={onSaved} />
            )}
            {settingsTab === "visa" && (
              <VisaSettings data={data} onSaved={onSaved}/>
            )}
            {settingsTab === "hotels" && (
              <HotelMasterSettings data={data} onSaved={onSaved} />
            )}
            {settingsTab === "data-master" && (
              <DataMasterSettingsPanel
                data={data}
                bookingsCount={allBookings.length}
                paymentsCount={allPayments.length}
                onToast={setToast}
                onRefresh={() => refresh(true)}
                onNavigate={navigate}
              />
            )}
            {(settingsTab === "policies" || settingsTab === "access" || settingsTab === "entitlements") && (
              <Suspense fallback={<LazyModuleFallback />}>
                <SettingsAdminHub
                  mode={settingsTab}
                  userRole={currentUser?.role || "viewer"}
                  onToast={setToast}
                />
              </Suspense>
            )}
            {settingsTab === "accounts" && (
              <div className="account-grid">
                {["ASSET","INCOME","EXPENSE","LIABILITY"].map(type=>(
                  <section className="panel account-panel" key={type}>
                    <div className="panel-heading">
                      <div>
                        <div className="eyebrow">{type}</div>
                        <h2>{type === "ASSET" ? "Cash & bank" : type === "INCOME" ? "Income" : type === "EXPENSE" ? "Expenses" : "Liabilities"}</h2>
                      </div>
                      <Badge>{data.accounts.filter(a=>a.type===type).length} accounts</Badge>
                    </div>
                    {data.accounts.filter(a=>a.type===type).map(a=>{
                      const assetBal = a.type === "ASSET" ? num(a.openingBalance) + allPayments.filter(p=>p.accountId===a.id).reduce((s,p)=>s+computePaymentCashDeltaIdr(p),0) : 0;
                      const expenseAlloc = a.type === "EXPENSE" ? allPayments.filter(p=>p.adminFeeAllocationAccountId===a.id).reduce((s,p)=>s+computeCompanyExpenseAdminFeeBaseIdr(p),0) : 0;
                      return (
                      <button key={a.id} className="account-row" disabled={!canManageAccounts} onClick={()=>{ if (canManageAccounts) setAccountModal(a); }}>
                        <span className="account-code">{a.code}</span>
                        <span>{a.name}<small>{a.currency}{a.type === "ASSET" ? ` · ${money(assetBal)} base balance` : a.type === "EXPENSE" && (expenseAlloc !== 0 || isAdminFeeExpenseAccountCode(a.code)) ? ` · ${money(expenseAlloc)} admin ter-alokasi` : ""}</small></span>
                        {canManageAccounts && <Settings2 size={15}/>}
                      </button>
                    );})}
                  </section>
                ))}
              </div>
            )}
          </>
        )}
        {page === "accounts" && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">PAYMENT / CHART OF ACCOUNT</div>
                <h1>Chart of Account</h1>
                <p>Simple accounts to organize where money comes from and where it goes.</p>
              </div>
              {canManageAccounts && (
                <button className="btn btn-primary" onClick={() => setAccountModal("new")}><Plus size={16}/> Add account</button>
              )}
            </div>
            <div className="account-grid">
              {["ASSET","INCOME","EXPENSE","LIABILITY"].map(type=>(
                <section className="panel account-panel" key={type}>
                  <div className="panel-heading">
                    <div>
                      <div className="eyebrow">{type}</div>
                      <h2>{type === "ASSET" ? "Cash & bank" : type === "INCOME" ? "Income" : type === "EXPENSE" ? "Expenses" : "Liabilities"}</h2>
                    </div>
                    <Badge>{data.accounts.filter(a=>a.type===type).length} accounts</Badge>
                  </div>
                  {data.accounts.filter(a=>a.type===type).map(a=>{
                    const assetBal = a.type === "ASSET" ? num(a.openingBalance) + allPayments.filter(p=>p.accountId===a.id).reduce((s,p)=>s+computePaymentCashDeltaIdr(p),0) : 0;
                    const expenseAlloc = a.type === "EXPENSE" ? allPayments.filter(p=>p.adminFeeAllocationAccountId===a.id).reduce((s,p)=>s+computeCompanyExpenseAdminFeeBaseIdr(p),0) : 0;
                    return (
                    <button key={a.id} className="account-row" disabled={!canManageAccounts} onClick={()=>{ if (canManageAccounts) setAccountModal(a); }}>
                      <span className="account-code">{a.code}</span>
                      <span>{a.name}<small>{a.currency}{a.type === "ASSET" ? ` · ${money(assetBal)} base balance` : a.type === "EXPENSE" && (expenseAlloc !== 0 || isAdminFeeExpenseAccountCode(a.code)) ? ` · ${money(expenseAlloc)} admin ter-alokasi` : ""}</small></span>
                      {canManageAccounts && <Settings2 size={15}/>}
                    </button>
                  );})}
                </section>
              ))}
            </div>
          </>
        )}
        {(page === "report" || page === "reports" || page === "profit-loss") && (() => {
          const isStatementMode = reportTab !== "Profit & Loss";
          const availableServices = Array.from(
            new Set([
              ...SERVICE_KEYS,
              ...data.bookings.map((b) => normalizeServiceKey(b.service) || b.service).filter(Boolean),
            ])
          );
          const candidateParties =
            reportTab === "Internal"
              ? data.parties
              : data.parties.filter((p) => p.kind === reportTab.toLowerCase());
          const candidateBookings = data.bookings.filter((b) => {
            if (reportParty !== "all") {
              if (reportTab === "Client" && String(b.clientId) !== reportParty) return false;
              if (reportTab === "Vendor" && String(b.vendorId) !== reportParty) return false;
              if (reportTab === "Internal" && String(b.clientId) !== reportParty && String(b.vendorId) !== reportParty) return false;
            }
            if (statementFilter.serviceKey !== "ALL" && (normalizeServiceKey(b.service) || b.service).toLowerCase() !== statementFilter.serviceKey.toLowerCase()) {
              return false;
            }
            return true;
          });
          const openPreviewModal = (format: PreviewExportFormat) => {
            if (isStatementMode) {
              setStatementPreviewFormat(format);
            } else {
              setPnlPreviewRequest({ format, nonce: Date.now() });
            }
          };
          return (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">FINANCE / {reportTab === "Profit & Loss" ? "PROFIT & LOSS" : "STATEMENT & REPORT"}</div>
                  <h1>{reportTab === "Profit & Loss" ? "Profit & Loss Penjualan" : `Statement & Report (${reportTab})`}</h1>
                  <p>
                    {reportTab === "Profit & Loss"
                      ? "Laba rugi penjualan riil berdasarkan data cashflow uang masuk (Pay In) dan uang keluar (Pay Out) per booking."
                      : "Statement Booking & History Payment untuk Agent/Client, Vendor, dan Internal dengan filter lengkap & pratinjau A4 sebelum Print / Export PDF."}
                  </p>
                </div>
              </div>

              <div className="report-toolbar">
                <div className="segmented report-tabs">
                  {(["Profit & Loss", "Client", "Vendor", "Internal"] as const).map((tab) => (
                    <button
                      key={tab}
                      className={reportTab === tab ? "selected" : ""}
                      onClick={() => {
                        setReportTab(tab);
                        setPnlPreviewRequest(null);
                        setStatementPreviewFormat(null);
                        if (tab !== "Profit & Loss") {
                          setReportParty("all");
                          setStatementFilter((prev) => ({
                            ...prev,
                            tab: tab as StatementType,
                            partyId: "all",
                            bookingId: "all",
                          }));
                        }
                      }}
                    >
                      {tab === "Client" ? "Agent / Client" : tab}
                    </button>
                  ))}
                </div>

                <div className="report-actions">
                  <button
                    type="button"
                    className={`btn ${draftTextToggle ? "btn-primary" : "btn-outline"}`}
                    onClick={() => setDraftTextToggle((v) => !v)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      background: draftTextToggle ? "var(--navy)" : "#FFFFFF",
                      color: draftTextToggle ? "#FFFFFF" : "var(--navy)",
                      borderColor: draftTextToggle ? "var(--navy)" : "var(--line-strong)",
                      fontWeight: 600,
                    }}
                    title="Aktifkan mode tombol Draft Text pada setiap baris laporan"
                  >
                    <MessageSquareText size={15} />
                    <span>Draft Text</span>
                    <span
                      style={{
                        fontSize: "9.5px",
                        fontWeight: 700,
                        padding: "1px 6px",
                        borderRadius: "6px",
                        background: draftTextToggle ? "var(--orange)" : "var(--cream-soft)",
                        color: draftTextToggle ? "#FFFFFF" : "var(--muted)",
                      }}
                    >
                      {draftTextToggle ? "ON" : "OFF"}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => openPreviewModal("print")}
                    title="Tampilkan pratinjau dokumen sebelum mencetak"
                  >
                    <Printer size={15} /> Preview &amp; Print
                  </button>

                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => openPreviewModal("pdf")}
                    title="Tampilkan pratinjau dokumen laporan lalu download sebagai file PDF"
                  >
                    <Download size={15} /> Export PDF
                  </button>
                </div>
              </div>

              {isStatementMode && (
                <section
                  className="panel"
                  style={{
                    marginBottom: "16px",
                    padding: "14px 16px",
                    background: "#FFFFFF",
                    borderColor: "#E2E8F0",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                      marginBottom: "12px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Filter size={15} style={{ color: "var(--orange-hover)" }} />
                      <strong style={{ fontSize: "13px", color: "var(--navy)" }}>
                        Filter Statement Booking &amp; History Payment ({reportTab === "Client" ? "Agent / Client" : reportTab})
                      </strong>
                      <span style={{ fontSize: "11px", color: "#64748b" }}>
                        · {currentStatementData.summary.bookingCount} booking · {currentStatementData.summary.paymentCount} payment · {currentStatementData.entries.length} baris mutasi
                      </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", fontWeight: 600, color: "#334155", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={statementFilter.showRunningBalance !== false}
                          onChange={(e) =>
                            setStatementFilter((prev) => ({
                              ...prev,
                              showRunningBalance: e.target.checked,
                            }))
                          }
                        />
                        Saldo Berjalan
                      </label>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", fontWeight: 600, color: "#334155", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={statementFilter.showTenorInfo !== false}
                          onChange={(e) =>
                            setStatementFilter((prev) => ({
                              ...prev,
                              showTenorInfo: e.target.checked,
                            }))
                          }
                        />
                        Info Tenor &amp; Kurs
                      </label>
                      <button
                        type="button"
                        className="btn btn-outline btn-xs"
                        onClick={() => {
                          setReportParty("all");
                          setStatementFilter({
                            tab: reportTab as StatementType,
                            partyId: "all",
                            serviceKey: "ALL",
                            bookingId: "all",
                            paymentStatus: "ALL",
                            datePreset: "ALL",
                            dateFrom: today(),
                            dateTo: today(),
                            transactionKind: "ALL",
                            showRunningBalance: true,
                            showTenorInfo: true,
                          });
                        }}
                      >
                        <RotateCcw size={12} /> Reset Filter
                      </button>
                      {renderHideBtn("statement-filter-box", "Filter Statement", false)}
                    </div>
                  </div>

                  {!hiddenSections["statement-filter-box"] && (<>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
                      gap: "10px",
                    }}
                  >
                    <div>
                      <label style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "#475569", marginBottom: "4px", textTransform: "uppercase" }}>
                        {reportTab === "Client" ? "Agent / Client" : reportTab === "Vendor" ? "Vendor / Supplier" : "Partner (Client / Vendor)"}
                      </label>
                      <select
                        value={reportParty}
                        onChange={(e) => {
                          setReportParty(e.target.value);
                          setStatementFilter((prev) => ({ ...prev, partyId: e.target.value, bookingId: "all" }));
                        }}
                        style={{ width: "100%", padding: "7px 9px", borderRadius: "7px", border: "1px solid #cbd5e1", background: "#fff", fontSize: "12px" }}
                      >
                        <option value="all">
                          {reportTab === "Client" ? "Semua Agent / Client" : reportTab === "Vendor" ? "Semua Vendor / Supplier" : "Semua Booking & Akun"}
                        </option>
                        {candidateParties.map((p) => (
                          <option value={String(p.id)} key={p.id}>
                            {p.name} ({p.kind === "client" ? "Agent/Client" : "Vendor"})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "#475569", marginBottom: "4px", textTransform: "uppercase" }}>
                        Booking Produk / Layanan
                      </label>
                      <select
                        value={statementFilter.serviceKey}
                        onChange={(e) =>
                          setStatementFilter((prev) => ({ ...prev, serviceKey: e.target.value, bookingId: "all" }))
                        }
                        style={{ width: "100%", padding: "7px 9px", borderRadius: "7px", border: "1px solid #cbd5e1", background: "#fff", fontSize: "12px" }}
                      >
                        <option value="ALL">Semua Produk Booking</option>
                        {availableServices.map((svc) => (
                          <option value={svc} key={svc}>
                            {getServiceDisplayLabel(svc)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "#475569", marginBottom: "4px", textTransform: "uppercase" }}>
                        Spesifik Booking Ref
                      </label>
                      <select
                        value={statementFilter.bookingId}
                        onChange={(e) =>
                          setStatementFilter((prev) => ({ ...prev, bookingId: e.target.value }))
                        }
                        style={{ width: "100%", padding: "7px 9px", borderRadius: "7px", border: "1px solid #cbd5e1", background: "#fff", fontSize: "12px" }}
                      >
                        <option value="all">Semua Booking ({candidateBookings.length})</option>
                        {candidateBookings.map((b) => (
                          <option value={String(b.id)} key={b.id}>
                            {b.reference} · {getServiceDisplayLabel(b.service)} · {partyName(reportTab === "Vendor" ? b.vendorId : b.clientId)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "#475569", marginBottom: "4px", textTransform: "uppercase" }}>
                        Status Pembayaran
                      </label>
                      <select
                        value={statementFilter.paymentStatus}
                        onChange={(e) =>
                          setStatementFilter((prev) => ({
                            ...prev,
                            paymentStatus: e.target.value as StatementFilterState["paymentStatus"],
                          }))
                        }
                        style={{ width: "100%", padding: "7px 9px", borderRadius: "7px", border: "1px solid #cbd5e1", background: "#fff", fontSize: "12px" }}
                      >
                        <option value="ALL">Semua Status</option>
                        <option value="PAID">Lunas 100% (Paid)</option>
                        <option value="PARTIAL">Bayar Sebagian (Partial)</option>
                        <option value="UNPAID">Belum Dibayar (Unpaid)</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "#475569", marginBottom: "4px", textTransform: "uppercase" }}>
                        Jenis Mutasi Ditampilkan
                      </label>
                      <select
                        value={statementFilter.transactionKind}
                        onChange={(e) =>
                          setStatementFilter((prev) => ({
                            ...prev,
                            transactionKind: e.target.value as StatementFilterState["transactionKind"],
                          }))
                        }
                        style={{ width: "100%", padding: "7px 9px", borderRadius: "7px", border: "1px solid #cbd5e1", background: "#fff", fontSize: "12px" }}
                      >
                        <option value="ALL">Booking + History Payment</option>
                        <option value="BOOKING_ONLY">Hanya Tagihan Booking</option>
                        <option value="PAYMENT_ONLY">Hanya History Payment</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10.5px", fontWeight: 700, color: "#475569", marginBottom: "4px", textTransform: "uppercase" }}>
                        Periode Tanggal
                      </label>
                      <select
                        value={statementFilter.datePreset}
                        onChange={(e) =>
                          setStatementFilter((prev) => ({
                            ...prev,
                            datePreset: e.target.value as StatementFilterState["datePreset"],
                          }))
                        }
                        style={{ width: "100%", padding: "7px 9px", borderRadius: "7px", border: "1px solid #cbd5e1", background: "#fff", fontSize: "12px" }}
                      >
                        <option value="ALL">Semua Tanggal</option>
                        <option value="TODAY">Hari Ini</option>
                        <option value="THIS_WEEK">Minggu Ini</option>
                        <option value="THIS_MONTH">Bulan Ini</option>
                        <option value="LAST_MONTH">Bulan Lalu</option>
                        <option value="CUSTOM">Rentang Custom</option>
                      </select>
                    </div>
                  </div>

                  {statementFilter.datePreset === "CUSTOM" && (
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginTop: "10px", paddingTop: "10px", borderTop: "1px dashed #cbd5e1" }}>
                      <span style={{ fontSize: "11px", fontWeight: 700, color: "#475569" }}>Dari Tanggal:</span>
                      <input
                        type="date"
                        value={statementFilter.dateFrom}
                        onChange={(e) =>
                          setStatementFilter((prev) => ({ ...prev, dateFrom: e.target.value }))
                        }
                        style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", background: "#fff" }}
                      />
                      <span style={{ fontSize: "11px", fontWeight: 700, color: "#475569" }}>Sampai Tanggal:</span>
                      <input
                        type="date"
                        value={statementFilter.dateTo}
                        onChange={(e) =>
                          setStatementFilter((prev) => ({ ...prev, dateTo: e.target.value }))
                        }
                        style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", background: "#fff" }}
                      />
                    </div>
                  )}
                  </>)}
                </section>
              )}

              <ReportContent
                tab={reportTab}
                partyId={reportParty}
                data={data}
                partyName={partyName}
                currentUser={currentUser}
                draftTextToggle={draftTextToggle}
                onToggleDraft={() => setDraftTextToggle((v) => !v)}
                onOpenDraft={(t) => setDraftModalTarget(t)}
                statementFilter={statementFilter}
                syncedDateRange={globalDateRange}
                pnlPreviewRequest={pnlPreviewRequest}
                onExportPnlXls={(customName, pnlOpts) => exportXls(data, "Profit & Loss", "all", partyName, undefined, customName, pnlOpts)}
              />
            </>
          );
        })()}
        {page === "hhr-booking" && <><div className="page-heading"><div><div className="eyebrow">TICKET / HHR / BOOKING</div><h1>HHR Booking</h1><p>Booking code, jumlah penumpang, rute, tanggal, dan kereta — dengan detail per booking.</p></div><Badge tone="blue">HHR</Badge></div><Suspense fallback={<LazyModuleFallback />}><HhrManagePage tab="bookings" /></Suspense></>}
        {page === "hhr-passenger" && <><div className="page-heading"><div><div className="eyebrow">TICKET / HHR / PASSENGER</div><h1>HHR Passenger</h1><p>Penumpang, paspor, tiket, gerbong, dan kursi dalam satu daftar.</p></div><Badge tone="blue">HHR</Badge></div><Suspense fallback={<LazyModuleFallback />}><HhrManagePage tab="passengers" /></Suspense></>}
        {page === "hhr-ticket-list" && <><div className="page-heading"><div><div className="eyebrow">TICKET / HHR / TICKET LIST</div><h1>HHR Ticket List</h1><p>Asal dokumen, QR asli, hasil decode QR, hasil OCR, dan status rekonsiliasi tiap tiket.</p></div><Badge tone="blue">HHR</Badge></div><Suspense fallback={<LazyModuleFallback />}><HhrManagePage tab="tickets" /></Suspense></>}
        {page === "hhr-history" && <><div className="page-heading"><div><div className="eyebrow">TICKET / HHR / SCAN HISTORY</div><h1>Scan History</h1><p>Riwayat audit HHR: upload, QR, OCR, rekonsiliasi, tinjauan manual, pembuatan data, print, PDF export, scan, dan hasil gate.</p></div><Badge tone="blue">HHR</Badge></div><Suspense fallback={<LazyModuleFallback />}><HhrAuditPage /></Suspense></>}
        {page === "hhr-scan" && <><div className="page-heading"><div><div className="eyebrow">TICKET / HHR / INTERNAL SCANNER</div><h1>Internal QR Scanner</h1><p>Validasi internal Tamima: scan, decode, temukan tiket & penumpang, lalu periksa status.</p></div><Badge tone="warning">INTERNAL</Badge></div><Suspense fallback={<LazyModuleFallback />}><HhrScannerPage /></Suspense></>}
        {page === "hhr-tickets" && <><div className="page-heading"><div><div className="eyebrow">TICKET / HHR / TICKET VIEW</div><h1>HHR Ticket View</h1><p>Tiket Tamima dari data asli hasil ekstraksi. QR asli HHR ditampilkan apa adanya — tidak pernah dibuat ulang.</p></div><Badge tone="blue">HHR</Badge></div><Suspense fallback={<LazyModuleFallback />}><HhrTicketsPage onToast={setToast} /></Suspense></>}
        {page === "boarding-pass" && <><div className="page-heading"><div><div className="eyebrow">TICKET / BOARDING PASS MOBILE</div><h1>Airline Boarding Pass Mobile</h1><p>High-contrast, offline-ready mobile boarding pass for Airline tickets with split-flap gate updates and bright full-screen QR scan.</p></div><button type="button" className="btn btn-outline" onClick={() => navigate("/ticket")}><Plane size={15}/> Back to Tickets</button></div><Suspense fallback={<LazyModuleFallback />}><MobileBoardingPassPage defaultMode="airline" bookings={data?.bookings} parties={data?.parties} /></Suspense></>}
        {page === "haramain-boarding-pass" && <><div className="page-heading"><div><div className="eyebrow">HARAMAIN / BOARDING PASS MOBILE</div><h1>Haramain Train Pass Mobile</h1><p>High-contrast, offline-ready mobile pass for Haramain High Speed Railway with split-flap platform updates and bright QR scan.</p></div><button type="button" className="btn btn-outline" onClick={() => navigate("/haramain")}><TrainFront size={15}/> Back to Haramain</button></div><Suspense fallback={<LazyModuleFallback />}><MobileBoardingPassPage defaultMode="train" bookings={data?.bookings} parties={data?.parties} /></Suspense></>}
        {page === "vehicle-boarding-pass" && <><div className="page-heading"><div><div className="eyebrow">VEHICLE / BOARDING PASS MOBILE</div><h1>Vehicle Transfer Pass Mobile</h1><p>High-contrast, offline-ready mobile transfer pass for airport pickups and fleet routes with split-flap bay updates and bright QR scan.</p></div><button type="button" className="btn btn-outline" onClick={() => navigate("/vehicle")}><BusFront size={15}/> Back to Vehicle</button></div><Suspense fallback={<LazyModuleFallback />}><MobileBoardingPassPage defaultMode="vehicle" bookings={data?.bookings} parties={data?.parties} /></Suspense></>}
        {page === "other-boarding-pass" && <><div className="page-heading"><div><div className="eyebrow">OTHER / BOARDING PASS MOBILE</div><h1>Multi-Stop Route Pass Mobile</h1><p>High-contrast, offline-ready mobile pass for multi-stop city tours, handling, and itinerary routes.</p></div><button type="button" className="btn btn-outline" onClick={() => navigate("/other")}><LayoutGrid size={15}/> Back to Other</button></div><Suspense fallback={<LazyModuleFallback />}><MobileBoardingPassPage defaultMode="route" bookings={data?.bookings} parties={data?.parties} /></Suspense></>}
        {page === "la-b2b-boarding-pass" && <><div className="page-heading"><div><div className="eyebrow">LA B2B / BOARDING PASS MOBILE</div><h1>LA B2B Route Pass Mobile</h1><p>High-contrast, offline-ready mobile pass for LA B2B multi-stop packages and transfers.</p></div><button type="button" className="btn btn-outline" onClick={() => navigate("/la-b2b")}><Layers size={15}/> Back to LA B2B</button></div><Suspense fallback={<LazyModuleFallback />}><MobileBoardingPassPage defaultMode="route" bookings={data?.bookings} parties={data?.parties} /></Suspense></>}
        {page === "hhr-import" && <><div className="page-heading"><div><div className="eyebrow">TICKET / HHR / IMPORT TICKET</div><h1>Import Ticket</h1><p>Unggah file tiket HHR (PDF, JPG, JPEG, PNG) untuk dikelompokkan per booking code.</p></div><Badge tone="blue">HHR</Badge></div><Suspense fallback={<LazyModuleFallback />}><HhrImportPage onToast={setToast} /></Suspense></>}
        {page === "fee-ledger" && data && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">FINANCE / ADMINISTRATIVE FEE LEDGER</div>
                <h1>Administrative Fee Ledger</h1>
                <p>Audit lengkap seluruh biaya admin bank &amp; remittance (Company, Vendor, dan Client Authorized), bukti transfer, COA, dan referensi jurnal GL.</p>
              </div>
            </div>
            <Suspense fallback={<LazyModuleFallback />}>
              <FeeLedgerPanel
                bookings={allBookings}
                userUid={firebaseUser?.uid || "finance-operator"}
                userEmail={firebaseUser?.email || null}
                companyName={data.settings?.companyProfile?.companyName || "TAMIMA"}
                onToast={setToast}
                onRefreshWorkspace={() => refresh(true)}
              />
            </Suspense>
          </>
        )}
        {page === "accounting" && data && (
          <>
            <div className="page-heading">
              <div>
                <div className="eyebrow">FINANCE / ACCOUNTING &amp; FINANCIAL REPORTING</div>
                <h1>Accounting Hub &amp; 10 Financial Reports</h1>
                <p>General Ledger double-entry (IDR), Trial Balance, AR/AP, Realized vs Unrealized FX, Bank Reconciliation, &amp; Kontrol Periode Fiskal.</p>
              </div>
            </div>
            <Suspense fallback={<LazyModuleFallback />}>
              <AccountingHub
                userUid={firebaseUser?.uid || "finance-controller"}
                userEmail={firebaseUser?.email || null}
                companyName={data.settings?.companyProfile?.companyName || "TAMIMA"}
                onToast={setToast}
                onRefreshWorkspace={() => refresh(true)}
                onNavigate={navigate}
              />
            </Suspense>
          </>
        )}
        {page === "assistant" && <><div className="page-heading"><div><div className="eyebrow">PAYMENT / AI ASSISTANT</div><h1>Payment Assistant</h1><p>Cek tagihan, catat pembayaran, approval finance & konfirmasi vendor — lewat chat.</p></div><Badge tone="success">IDR · SAR · Real-time</Badge></div><AssistantPage onUpdated={()=>refresh(true)} /></>}
      </div>}</main><footer className="footer"><span>© {new Date().getFullYear()} {data?.settings.companyProfile.companyName || "TAMIMA"} · Business operations</span><span>Simple operations. Clear decisions.</span></footer></div>
    <nav className="mobile-bottom-nav" aria-label="Mobile quick navigation">
      <button type="button" className={`mobile-nav-btn ${page === "dashboard" ? "active" : ""}`} onClick={() => navigate("/dashboard")}>
        <LayoutDashboard size={18} />
        <span>Home</span>
      </button>
      <button type="button" className={`mobile-nav-btn ${activeNavLoc.group.id === "travel-ops" ? "active" : ""}`} onClick={() => navigate("/bookings")}>
        <CalendarDays size={18} />
        <span>Ops</span>
      </button>
      {rolePerms.financeRead ? (
        <button type="button" className={`mobile-nav-btn ${activeNavLoc.group.id === "cash-desk" ? "active" : ""}`} onClick={() => navigate("/payment")}>
          <Wallet size={18} />
          <span>Cash Desk</span>
        </button>
      ) : (
        <button type="button" className={`mobile-nav-btn ${page === "umrah" ? "active" : ""}`} onClick={() => navigate("/umrah")}>
          <Stamp size={18} />
          <span>Umrah</span>
        </button>
      )}
      <button type="button" className={`mobile-nav-btn ${page === "invoice" ? "active" : ""}`} onClick={() => navigate("/invoice")}>
        <FileText size={18} />
        <span>Invoice</span>
      </button>
      <button type="button" className={`mobile-nav-btn ${sidebarOpen ? "active" : ""}`} onClick={() => setSidebarOpen(x => !x)}>
        <Menu size={18} />
        <span>Menu</span>
      </button>
    </nav>
    <OfflineIndicator />
    <Suspense fallback={null}>
      <ErpGlobalSearchModal
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        bookings={allBookings}
        parties={data?.parties || []}
        payments={activePayments}
        leads={allLeads}
        partyName={partyName}
        formatMoney={money}
        userRole={currentUser?.role}
        accessMatrix={accessMatrix}
        onNavigate={navigate}
        onOpenBooking={(id) => openBookingDrawer(id, allBookings)}
      />
    </Suspense>
    {paymentModal && data && (
      <Modal
        title={paymentModal.adminFeeOnlyMode ? "Catat Biaya Admin Booking / Pembayaran" : `Record Pay ${paymentModal.direction === "in" ? "In" : "Out"}`}
        subtitle={
          paymentModal.adminFeeOnlyMode
            ? "Dicatat sebagai POUT-ADM non-tagihan invoice; sinkron ke kas, COA 5910 / 5920, dan booking."
            : paymentModal.direction === "in"
              ? "Receive a payment from a client or agent."
              : "Pay a vendor or supplier."
        }
        onClose={() => setPaymentModal(null)}
      >
        <PaymentForm direction={paymentModal.direction} seed={paymentModal} data={data} onSaved={onSaved} />
      </Modal>
    )}
    {bookingModal && data && <Modal wide title={bookingPackageSeed ? `New booking · ${bookingPackageSeed.packageName}` : "New booking"} subtitle={bookingPackageSeed ? `Pre-filled from Service Package ${bookingPackageSeed.packageCode} — adjust rates or items as needed.` : "Create an invoice and cost baseline for a service."} onClose={()=>{setBookingModal(false);setBookingPackageSeed(null);}}><BookingForm data={data} defaultService={bookingPackageSeed?.service || SERVICE_PAGE_TO_KEY[page] || "Visa"} packageSeed={bookingPackageSeed} currentUserRole={currentUser?.role} onSaved={onSaved}/></Modal>}
    {mobilePassBooking && data && (
      <Suspense fallback={null}>
        <MobileBoardingPassModal
          booking={mobilePassBooking}
          partyName={partyName(mobilePassBooking.clientId)}
          onClose={() => setMobilePassBooking(null)}
        />
      </Suspense>
    )}
    {quickDrawer && data && (() => {
      const drawerBooking = bookingById.get(quickDrawer.bookingId);
      if (!drawerBooking) return null;
      const drawerList = quickDrawer.listIds.length
        ? quickDrawer.listIds.map((id) => bookingById.get(id)).filter((b): b is Booking => Boolean(b))
        : allBookings;
      return (
        <Suspense fallback={null}>
          <BookingDetailSlideOver
            booking={drawerBooking}
            bookingList={drawerList}
            data={data}
            partyName={partyName}
            accountName={accountName}
            openPayment={openPayment}
            onNavigate={(path) => {
              setQuickDrawer(null);
              navigate(path);
            }}
            onOpenReceipt={(payment) => {
              const linkedBooking = payment.bookingId ? bookingById.get(payment.bookingId) : undefined;
              if (linkedBooking && data) {
                openBookingDocumentViewer("RECEIPT", linkedBooking, payment);
                return;
              }
              const rc = makeReceiptFromPayment(payment, data);
              setTemplateViewer({
                type: "RECEIPT",
                docNumber: rc.receiptNumber,
                bookingId: payment.bookingId || undefined,
                paymentId: payment.id,
                receiptData: rc,
              });
            }}
            onOpenBookingDocument={openBookingDocumentViewer}
            onOpenMobilePass={(b) => setMobilePassBooking(b)}
            initialDetailTab={quickDrawer.tab}
            onClose={() => setQuickDrawer(null)}
            onSelectBookingId={(id) =>
              setQuickDrawer((prev) =>
                prev
                  ? {
                      ...prev,
                      bookingId: id,
                      tab: "actual-payments",
                    }
                  : { bookingId: id, listIds: [], tab: "actual-payments" }
              )
            }
            firebaseDocs={firebaseDocs}
            jamaahManifests={jamaahManifests}
            pgDocs={data.documentSummaries || []}
            firebaseUser={firebaseUser}
            onSignInFirebase={handleFirebaseSignIn}
            onOpenStorageVault={(bId) => {
              setQuickDrawer(null);
              setStorageBookingFocusId(bId);
              navigate("/storage");
            }}
            onRefresh={() => refresh(true)}
            onToast={setToast}
          />
        </Suspense>
      );
    })()}
    {accountModal && data && <Modal title={accountModal === "new" ? "Add account" : "Edit account"} subtitle="Keep your chart of account simple and useful." onClose={()=>setAccountModal(null)}><AccountForm account={accountModal} onSaved={onSaved}/></Modal>}
    {partyModal && <Modal wide title={partyModal === "client" ? "Add Agent / Client" : partyModal === "vendor" ? "Add Vendor" : `Edit ${partyModal.name}`} subtitle="Company profile, PIC info, and billing & payment." onClose={()=>setPartyModal(null)}><PartyForm party={partyModal} existingParties={data?.parties || []} onSaved={onSaved}/></Modal>}
    {remitModal && <Modal wide title={remitModal === "new" ? "Add Remittance" : `Edit ${remitModal.name}`} subtitle="Company profile, PIC info, and payout & settlement." onClose={()=>setRemitModal(null)}><RemittanceForm remittance={remitModal} onSaved={onSaved}/></Modal>}
    {draftModalTarget && (
      <DraftTextModal
        target={draftModalTarget}
        profile={data?.settings?.companyProfile}
        partyName={partyName}
        bookingRef={bookingRef}
        onClose={() => setDraftModalTarget(null)}
      />
    )}
    {templateViewer && (
      <Suspense fallback={null}>
        <DocumentTemplateViewerModal
          defaultType={templateViewer.type}
          documentNumber={templateViewer.docNumber}
          invoiceData={templateViewer.invoiceData}
          clData={templateViewer.clData}
          receiptData={templateViewer.receiptData}
          voucherData={templateViewer.voucherData}
          vendorInfo={templateViewer.vendorInfo}
          initialDesign={data?.settings?.documentDesign}
          onSaveDocument={templateViewer.bookingId ? async (saveType, payload) => {
            const targetBookingId = templateViewer.bookingId;
            if (!targetBookingId) return;
            const bodyPayload: Record<string, unknown> = {
              documentType: saveType,
              bookingId: targetBookingId,
              issueDate: today(),
            };
            if (saveType === "INVOICE") bodyPayload.invoiceData = payload;
            else if (saveType === "CL") bodyPayload.clData = payload;
            else if (saveType === "VOUCHER") bodyPayload.voucherData = payload;
            else if (saveType === "RECEIPT") {
              bodyPayload.receiptData = payload;
              if (templateViewer.paymentId) bodyPayload.paymentId = templateViewer.paymentId;
            }
            const res = await apiFetch("/api/documents", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(bodyPayload),
            });
            const json = await res.json();
            if (!res.ok || !json.document) {
              throw new Error(json.error || "Gagal menyimpan dokumen ke register.");
            }
            setToast(`${json.document.documentNumber} berhasil disimpan ke register dokumen.`);
            return { documentNumber: json.document.documentNumber };
          } : undefined}
          onUpdateBookingVoucherMeta={templateViewer.bookingId ? async (patch) => {
            const targetBookingId = templateViewer.bookingId;
            if (!targetBookingId) return;
            const res = await apiFetch(`/api/bookings/${targetBookingId}/hcn`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                hcnResvNumber: patch.hcnResvNumber,
                contactPersonName: patch.contactPersonName,
                contactPersonPhone: patch.contactPersonPhone,
              }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
              throw new Error(json?.error || "Gagal menyimpan HCN/RESV & Contact Person ke booking.");
            }
            setTemplateViewer((prev) =>
              prev && prev.bookingId === targetBookingId
                ? {
                    ...prev,
                    voucherData: prev.voucherData
                      ? {
                          ...prev.voucherData,
                          hcnResvNumber: json.hcnResvNumber || undefined,
                          contactPersonName: json.contactPersonName || "",
                          contactPersonPhone: json.contactPersonPhone || "",
                        }
                      : prev.voucherData,
                  }
                : prev
            );
            await refresh(true);
            setToast("HCN/RESV & Contact Person berhasil disimpan dan disinkronkan ke booking.");
          } : undefined}
          onSaveDesign={async (newDesign) => {
            try {
              const res = await apiFetch("/api/settings", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ documentDesign: newDesign }),
              });
              if (!res.ok) throw new Error("Gagal menyimpan desain template ke database");
              if (data) {
                setData({
                  ...data,
                  settings: {
                    ...data.settings,
                    documentDesign: newDesign,
                  },
                });
              }
              setToast("Desain template dokumen berhasil disimpan sebagai default!");
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : "Gagal menyimpan desain template";
              setToast(msg);
            }
          }}
          onClose={() => setTemplateViewer(null)}
          onToast={setToast}
        />
      </Suspense>
    )}
    {statementPreviewFormat && data && reportTab !== "Profit & Loss" && (
      <Suspense fallback={null}>
        <StatementPreviewModal
          filters={{
            ...statementFilter,
            tab: reportTab as StatementType,
            partyId: reportParty,
          }}
          entries={currentStatementData.entries}
          summary={currentStatementData.summary}
          party={reportParty === "all" ? null : data.parties.find((p) => String(p.id) === String(reportParty)) || null}
          companyProfile={data.settings?.companyProfile}
          currentUser={currentUser}
          initialFormat={statementPreviewFormat}
          onExportXls={(customName, xlsOpts) => {
            const effFilters: StatementFilterState = {
              ...statementFilter,
              tab: reportTab as StatementType,
              partyId: reportParty,
              showRunningBalance: xlsOpts?.showRunningBalance ?? statementFilter.showRunningBalance,
              showTenorInfo: xlsOpts?.showTenorInfo ?? statementFilter.showTenorInfo,
            };
            const targetPartyObj = reportParty === "all" ? null : data.parties.find((p) => String(p.id) === String(reportParty)) || null;
            const profileObj = data.settings?.companyProfile;
            const includeSigBlock = xlsOpts?.showSignature !== false;
            void apiFetch("/api/exports/statement.xlsx", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                filters: effFilters,
                entries: currentStatementData.entries,
                summary: currentStatementData.summary,
                partyName: targetPartyObj?.name || undefined,
                companyName: profileObj?.companyName || undefined,
                signatories: includeSigBlock ? xlsOpts?.signatories : undefined,
                includeSignatureBlock: includeSigBlock,
                companyProfile: includeSigBlock
                  ? {
                      signatureData: xlsOpts?.signatories?.showSignature !== false ? profileObj?.signatureData : undefined,
                      stampData: xlsOpts?.signatories?.showStamp !== false ? profileObj?.stampData : undefined,
                    }
                  : undefined,
              }),
            })
              .then(async (res) => {
                if (!res.ok) throw new Error("Gagal mengekspor Excel (.xlsx).");
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                const clean = (customName || `TAMIMA-${reportTab}-Statement`).replace(/\.xlsx?$/i, "").replace(/[^\w.-]+/g, "-");
                link.download = `${clean}.xlsx`;
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
              })
              .catch(() => {
                exportXls(data, reportTab, reportParty, partyName, effFilters, customName, xlsOpts);
              });
          }}
          onClose={() => setStatementPreviewFormat(null)}
        />
      </Suspense>
    )}
    {paymentCorrectionTarget && data && (
      <Suspense fallback={null}>
        <PaymentCorrectionModal
          payment={paymentCorrectionTarget}
          bookings={data.bookings}
          partyName={partyName}
          accountName={accountName}
          onClose={() => setPaymentCorrectionTarget(null)}
          onCompleted={(msg) => {
            setPaymentCorrectionTarget(null);
            setToast(msg);
            refresh(true);
          }}
        />
      </Suspense>
    )}
    {toast && <FeedbackToast message={toast} onDismiss={() => setToast("")} />}
  </div></MotionProvider>;
}

function Metric({ label, value, icon, color, note }: { label: string; value: string; icon: ReactNode; color: string; note: string }) { return <div className="metric"><div className="metric-top"><span>{label}</span><span className={`metric-icon ${color}`}>{icon}</span></div><strong>{value}</strong><small>{note}</small></div>; }
function FinancialRow({label,value,tone,strong}: {label:string;value:string;tone?:string;strong?:boolean}) {return <div className={`financial-row ${strong?"strong":""}`}><span>{label}</span><strong className={tone || ""}>{value}</strong></div>;}
function SearchBox({value,onChange,placeholder,style,onClear}:{value:string;onChange:(v:string)=>void;placeholder?:string;style?:React.CSSProperties;onClear?:()=>void}) {
  return <div className="search-box" style={style}><Search size={15}/><input aria-label="Search" placeholder={placeholder || "Search..."} value={value} onChange={e=>onChange(e.target.value)}/>{value ? <button type="button" onClick={onClear ? onClear : () => onChange("")} style={{ background: "none", border: "none", padding: "0 2px", color: "#8a9ba8", cursor: "pointer", display: "grid", placeItems: "center" }} aria-label="Clear search"><X size={13}/></button> : null}</div>;
}
function ServiceIcon({service}:{service:string}) { const norm = normalizeServiceKey(service); const I = services.find(s => (norm && SERVICE_PAGE_TO_KEY[s.key] === norm) || s.key === service.toLowerCase() || labels[s.key].toLowerCase() === service.toLowerCase())?.icon || CalendarDays; return <I size={18}/>; }

interface DashboardTimetableProps {
  bookings: Booking[];
  data: Data;
  partyName: (id: number | null) => string;
  onSelectBooking: (id: number) => void;
  onOpenPayment: (direction: "in" | "out", b?: Booking) => void;
  onNavigate: (path: string) => void;
  onNewBooking: () => void;
  globalDateRange?: GlobalDateRange;
  onGlobalDateChange?: (preset: GlobalDatePreset, from?: string, to?: string) => void;
  statusFilter?: string;
  onStatusFilterChange?: (status: string) => void;
}

function DashboardTimetable({
  bookings,
  data,
  partyName,
  onSelectBooking,
  onOpenPayment,
  onNavigate,
  onNewBooking,
  globalDateRange,
  onGlobalDateChange,
  statusFilter: controlledStatusFilter,
  onStatusFilterChange,
}: DashboardTimetableProps) {
  const [rangePreset, setRangePreset] = useState<"ALL" | "TODAY" | "7DAYS">("7DAYS");
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [localStatusFilter, setLocalStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [viewLayout, setViewLayout] = useState<"timeline" | "compact">("timeline");
  const [isHidden, setIsHidden] = useState(false);

  const activeStatusFilter = controlledStatusFilter ?? localStatusFilter;
  const handleStatusFilterChange = useCallback(
    (nextStatus: string) => {
      if (onStatusFilterChange) onStatusFilterChange(nextStatus);
      else setLocalStatusFilter(nextStatus);
    },
    [onStatusFilterChange]
  );

  // Hover Pop-up state for financial metrics (COGS, Selling Price, Revenue, Expenses, Hold Balance, Payment Status, Profit/Loss)
  const [hoveredBooking, setHoveredBooking] = useState<Booking | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number; placeAbove: boolean } | null>(null);

  const todayStr = useMemo(() => today(), []);
  const isGlobalRangeActive = Boolean(globalDateRange?.isFiltered);

  // Sync local rangePreset when topbar switches to TODAY / NEXT_7_DAYS / ALL
  useEffect(() => {
    if (!globalDateRange) return;
    if (globalDateRange.preset === "TODAY") setRangePreset("TODAY");
    else if (globalDateRange.preset === "NEXT_7_DAYS") setRangePreset("7DAYS");
    else if (globalDateRange.preset === "ALL") setRangePreset((prev) => (prev === "TODAY" || prev === "7DAYS" ? "7DAYS" : prev));
  }, [globalDateRange]);

  // 1. Date-scoped base pool: follows global date range when active; when explicit status filter is active under ALL dates, include all statuses (including Cancelled/Completed/Pending); otherwise only active bookings
  const dateScopedBookings = useMemo(() => {
    if (isGlobalRangeActive && globalDateRange) {
      return bookings.filter((b) => {
        const temporal = getBookingTemporalInfo(b, todayStr);
        return doesBookingOverlapRange(temporal.startDate, temporal.endDate, globalDateRange);
      });
    }
    if (activeStatusFilter !== "ALL") {
      return bookings;
    }
    return bookings.filter((b) => {
      const temporal = getBookingTemporalInfo(b, todayStr);
      return !temporal.isExpired;
    });
  }, [bookings, todayStr, isGlobalRangeActive, globalDateRange, activeStatusFilter]);

  const statusOptions = useMemo(
    () => getBookingStatusOptions(isGlobalRangeActive ? dateScopedBookings : bookings, activeStatusFilter),
    [isGlobalRangeActive, dateScopedBookings, bookings, activeStatusFilter]
  );

  const allActiveBookings = useMemo(() => {
    if (activeStatusFilter === "ALL") return dateScopedBookings;
    return dateScopedBookings.filter((b) => matchesBookingStatus(b.status, activeStatusFilter));
  }, [dateScopedBookings, activeStatusFilter]);

  // 2. APPLY PRESETS AND FILTERS
  const filteredActiveBookings = useMemo(() => {
    return allActiveBookings
      .filter((b) => {
        const temporal = getBookingTemporalInfo(b, todayStr);

        // Local Range Filter (only when global range is ALL and no explicit status filter is narrowing statuses; when global range is active, allActiveBookings is already scoped to globalDateRange)
        if (!isGlobalRangeActive && activeStatusFilter === "ALL") {
          if (rangePreset === "TODAY") {
            if (!temporal.isToday && temporal.startDate !== todayStr) return false;
          } else if (rangePreset === "7DAYS") {
            const limitDate = addDays(todayStr, 7);
            const isIn7Days = temporal.isToday || (temporal.startDate <= limitDate && temporal.endDate >= todayStr);
            if (!isIn7Days) return false;
          }
        }

        // Service Filter
        if (serviceFilter !== "ALL") {
          if (b.service.toLowerCase() !== serviceFilter.toLowerCase()) return false;
        }

        // Search Filter
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const details = parseServiceDetails(b);
          const fields = [
            b.reference,
            b.description,
            b.service,
            getServiceDisplayLabel(b.service),
            b.status,
            partyName(b.clientId),
            partyName(b.vendorId),
            details?.hotelName,
            details?.hotelCity,
            details?.route,
            details?.armadaRoute,
            details?.packageName,
            details?.visaProduct,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!fields.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const tempA = getBookingTemporalInfo(a, todayStr);
        const tempB = getBookingTemporalInfo(b, todayStr);
        if (tempA.startDate !== tempB.startDate) {
          return tempA.startDate.localeCompare(tempB.startDate);
        }
        return a.reference.localeCompare(b.reference);
      });
  }, [allActiveBookings, isGlobalRangeActive, activeStatusFilter, rangePreset, serviceFilter, search, todayStr, partyName]);

  // Operational metrics
  const todayActiveCount = useMemo(() => {
    return allActiveBookings.filter((b) => getBookingTemporalInfo(b, todayStr).isToday).length;
  }, [allActiveBookings, todayStr]);

  const totalPaxInView = useMemo(() => {
    return filteredActiveBookings.reduce((sum, b) => {
      const details = parseServiceDetails(b);
      const pax = details?.quantities?.pax || details?.paxTotal || 1;
      return sum + Number(pax || 1);
    }, 0);
  }, [filteredActiveBookings]);

  // Group by primary operational date for timeline view
  const groupedTimeline = useMemo(() => {
    const map = new Map<string, Booking[]>();
    const tomorrowStr = addDays(todayStr, 1);

    filteredActiveBookings.forEach((b) => {
      const temp = getBookingTemporalInfo(b, todayStr);
      // Group by today if it's running today, otherwise by startDate
      const groupKey = temp.isToday ? todayStr : temp.startDate;
      if (!map.has(groupKey)) {
        map.set(groupKey, []);
      }
      map.get(groupKey)!.push(b);
    });

    const sortedDates = Array.from(map.keys()).sort();
    return sortedDates.map((dateStr) => {
      const isToday = dateStr === todayStr;
      const isTomorrow = dateStr === tomorrowStr;
      const dObj = new Date(`${dateStr}T12:00:00`);
      const dayName = dObj.toLocaleDateString("id-ID", { weekday: "long" });
      const dayDate = dObj.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });

      let headerTitle = `${dayName}, ${dayDate}`;
      if (isToday) headerTitle = `Hari Ini · ${dayName}, ${dayDate}`;
      else if (isTomorrow) headerTitle = `Besok · ${dayName}, ${dayDate}`;

      return {
        dateStr,
        headerTitle,
        isToday,
        isTomorrow,
        bookings: map.get(dateStr) || [],
      };
    });
  }, [filteredActiveBookings, todayStr]);

  const handleCardMouseEnter = (e: React.MouseEvent, b: Booking) => {
    if (window.innerWidth < 768) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const placeAbove = rect.bottom + 260 > window.innerHeight;
    setHoverPos({
      x: Math.max(12, Math.min(rect.left, window.innerWidth - 380)),
      y: placeAbove ? rect.top - 8 : rect.bottom + 8,
      placeAbove,
    });
    setHoveredBooking(b);
  };

  const handleCardMouseLeave = () => {
    setHoveredBooking(null);
    setHoverPos(null);
  };

  return (
    <section className="dashboard-timetable-panel">
      {/* 1. Header */}
      <div className="timetable-header">
        <div className="timetable-title-group">
          <h2>
            <CalendarDays size={20} style={{ color: "var(--orange)" }} />
            <span>{isGlobalRangeActive ? "Timetable Operasional Booking" : "Timetable Operasional Booking Aktif"}</span>
            <span className="text-xs px-2 py-0.5 rounded font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              {allActiveBookings.length} {activeStatusFilter !== "ALL" ? activeStatusFilter : isGlobalRangeActive ? "Dalam Periode" : "Aktif"}
            </span>
            {activeStatusFilter !== "ALL" && (
              <span className="text-xs px-2 py-0.5 rounded font-bold bg-[#EBF1FD] text-[#002B8F] border border-[#C7D9FA]">
                Status: {activeStatusFilter}
              </span>
            )}
            {isGlobalRangeActive && globalDateRange && (
              <span className="text-xs px-2 py-0.5 rounded font-bold bg-[#FFF2EA] text-[#E04E00] border border-[#FFB98A]">
                Global: {globalDateRange.label}
              </span>
            )}
          </h2>
          <p>
            {isGlobalRangeActive && globalDateRange
              ? `Menampilkan jadwal booking${activeStatusFilter !== "ALL" ? ` berstatus ${activeStatusFilter}` : ""} pada rentang global ${globalDateRange.from === globalDateRange.to ? globalDateRange.from : `${globalDateRange.from} s/d ${globalDateRange.to}`}.`
              : activeStatusFilter !== "ALL"
              ? `Menampilkan seluruh booking berstatus ${activeStatusFilter} (termasuk jadwal aktif dan historis).`
              : "Jadwal operasional harian terurut waktu untuk seluruh layanan yang sedang berjalan dan terjadwal."}
          </p>
        </div>

        <div className="timetable-controls-right" style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="text-link text-xs font-semibold flex items-center gap-1"
            onClick={() => onNavigate("/calendar")}
            title="Buka Live Calendar & Booking Aktif Hari Ini"
          >
            <span>Buka Live Calendar</span>
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="btn btn-outline"
            style={{ height: "32px", fontSize: "11px", padding: "0 10px", display: "inline-flex", alignItems: "center", gap: "5px" }}
            onClick={() => setIsHidden((v) => !v)}
            aria-expanded={!isHidden}
            aria-label={isHidden ? "Tampilkan Timetable Operasional" : "Sembunyikan Timetable Operasional"}
          >
            {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{isHidden ? "Tampilkan" : "Hide"}</span>
          </button>
        </div>
      </div>

      {!isHidden && (<>
      {/* 2. Quick operational stats */}
      <div className="timetable-quick-stats">
        <div className="timetable-stat-item">
          <span className="timetable-stat-dot bg-emerald-600" />
          <span>Sedang Berjalan Hari Ini:</span>
          <strong>{todayActiveCount} Layanan</strong>
        </div>
        <span className="text-[#CBD2DF]">·</span>
        <div className="timetable-stat-item">
          <span className="timetable-stat-dot bg-[#FF5A00]" />
          <span>Total Pax / Tamu Terjadwal:</span>
          <strong>{totalPaxInView} Pax</strong>
        </div>
        <span className="text-[#CBD2DF]">·</span>
        <div className="timetable-stat-item">
          <span className="timetable-stat-dot bg-[#002B8F]" />
          <span>Ditampilkan di Timetable:</span>
          <strong>{filteredActiveBookings.length} dari {allActiveBookings.length} Booking</strong>
        </div>
      </div>

      {/* 3. Controls & Filter toolbar */}
      <div className="timetable-controls-bar">
        <div className="timetable-controls-left">
          {/* Preset Buttons */}
          <div className="segmented" style={{ margin: 0 }}>
            <button
              type="button"
              className={(globalDateRange?.preset === "TODAY" || (!isGlobalRangeActive && activeStatusFilter === "ALL" && rangePreset === "TODAY")) ? "selected" : ""}
              onClick={() => {
                setRangePreset("TODAY");
                onGlobalDateChange?.("TODAY");
              }}
            >
              Hari Ini
            </button>
            <button
              type="button"
              className={(globalDateRange?.preset === "NEXT_7_DAYS" || (!isGlobalRangeActive && activeStatusFilter === "ALL" && rangePreset === "7DAYS")) ? "selected" : ""}
              onClick={() => {
                setRangePreset("7DAYS");
                onGlobalDateChange?.("NEXT_7_DAYS");
              }}
            >
              7 Hari ke Depan
            </button>
            <button
              type="button"
              className={(!isGlobalRangeActive && (rangePreset === "ALL" || activeStatusFilter !== "ALL")) ? "selected" : ""}
              onClick={() => {
                setRangePreset("ALL");
                onGlobalDateChange?.("ALL");
              }}
            >
              Semua Aktif
            </button>
          </div>

          {/* Booking Status filter (reactive to global date range) */}
          <select
            aria-label="Filter Status Booking"
            className={`filter-search-select ${activeStatusFilter !== "ALL" ? "is-active-filter" : ""}`}
            value={activeStatusFilter}
            onChange={(e) => handleStatusFilterChange(e.target.value)}
          >
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value === "ALL" ? `All Statuses (${opt.count})` : `${opt.label} (${opt.count})`}
              </option>
            ))}
          </select>

          {/* Service filter */}
          <select
            aria-label="Filter Layanan Timetable"
            className="filter-search-select"
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
          >
            <option value="ALL">Semua Layanan</option>
            <option value="Hotel">Hotel</option>
            <option value="LA B2B">LA B2B</option>
            <option value="Ticket">Ticket / Penerbangan</option>
            <option value="Haramain">Haramain Train</option>
            <option value="Vehicle">Vehicle / Armada</option>
            <option value="Visa">Visa</option>
            <option value="LA / City Tour">Other</option>
          </select>

          {/* Search box */}
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Cari ref, tamu, hotel, rute..."
            onClear={() => setSearch("")}
          />

          {(serviceFilter !== "ALL" || activeStatusFilter !== "ALL" || search.trim() || rangePreset !== "7DAYS" || isGlobalRangeActive) && (
            <button
              type="button"
              className="btn-reset-filters"
              onClick={() => {
                setServiceFilter("ALL");
                handleStatusFilterChange("ALL");
                setSearch("");
                setRangePreset("7DAYS");
                onGlobalDateChange?.("ALL");
              }}
            >
              <RotateCcw size={12} /> Reset
            </button>
          )}
        </div>

        {/* View mode toggle & CSV/Excel Export */}
        <div className="timetable-controls-right" style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <TableExportButton
            size="xs"
            disabled={!filteredActiveBookings.length}
            getData={() => ({
              filename: `tamima-timetable-${todayStr}`,
              sheetName: "Jadwal Operasional",
              title: "Jadwal Operasional Booking",
              subtitle: `${filteredActiveBookings.length} booking aktif`,
              headers: ["Referensi", "Layanan", "Mulai", "Selesai", "Client / Agent", "Rincian", "Mata Uang", "Harga Jual", "Terbayar Agent", "Agent (%)", "Terbayar Vendor", "Vendor (%)", "Status Bayar", "Status Booking"],
              rows: filteredActiveBookings.map((b) => {
                const temporal = getBookingTemporalInfo(b, todayStr);
                const inProg = computeBookingSideProgress(b, data.payments, "in");
                const outProg = computeBookingSideProgress(b, data.payments, "out");
                return [
                  b.reference,
                  b.service,
                  temporal.startDate,
                  temporal.endDate,
                  partyName(b.clientId),
                  getBookingBriefDetail(b),
                  inProg.originCurrency,
                  inProg.totalBill,
                  inProg.paidOriginal,
                  inProg.percentage,
                  outProg.paidOriginal,
                  outProg.percentage,
                  inProg.status,
                  b.status,
                ];
              }),
            })}
          />
          <div className="segmented" style={{ margin: 0 }}>
            <button
              type="button"
              className={viewLayout === "timeline" ? "selected" : ""}
              onClick={() => setViewLayout("timeline")}
              title="Tampilan Linimasa Jadwal Harian"
            >
              Timeline
            </button>
            <button
              type="button"
              className={viewLayout === "compact" ? "selected" : ""}
              onClick={() => setViewLayout("compact")}
              title="Tampilan Tabel Ringkas"
            >
              Tabel
            </button>
          </div>
        </div>
      </div>

      {/* 4. Timetable Content */}
      {filteredActiveBookings.length === 0 ? (
        <div style={{ padding: "40px 20px", textAlign: "center" }}>
          <div style={{ display: "inline-flex", padding: "14px", background: "#f8fafc", borderRadius: "50%", marginBottom: "12px", border: "1px solid #e2e8f0" }}>
            <CalendarRange size={32} className="text-slate-400" />
          </div>
          <h3 style={{ fontSize: "14px", fontWeight: 700, color: "#1e293b", margin: "0 0 6px" }}>
            {isGlobalRangeActive ? "Tidak ada jadwal booking pada rentang tanggal ini" : "Tidak ada jadwal operasional booking aktif"}
          </h3>
          <p style={{ fontSize: "12px", color: "#64748b", maxWidth: "420px", margin: "0 auto 16px" }}>
            {isGlobalRangeActive
              ? "Ubah rentang tanggal global di toolbar atas atau tampilkan semua booking aktif."
              : rangePreset === "TODAY"
              ? "Tidak ada booking aktif yang beroperasi hari ini. Beralih ke '7 Hari ke Depan' atau 'Semua Aktif' untuk melihat jadwal mendatang."
              : "Tidak ada data booking yang sesuai dengan kriteria filter pencarian."}
          </p>
          <div style={{ display: "flex", gap: "8px", justifyContent: "center" }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setRangePreset("ALL");
                setServiceFilter("ALL");
                setSearch("");
                onGlobalDateChange?.("ALL");
              }}
            >
              Tampilkan Semua Booking Aktif
            </button>
            <button type="button" className="btn btn-primary" onClick={onNewBooking}>
              <Plus size={15} /> Buat Booking Baru
            </button>
          </div>
        </div>
      ) : viewLayout === "timeline" ? (
        <div className="timetable-timeline-container">
          {groupedTimeline.map((grp) => (
            <div key={grp.dateStr} className="timetable-day-group">
              {/* Day header banner */}
              <div className={`timetable-day-header ${grp.isToday ? "is-today" : grp.isTomorrow ? "is-tomorrow" : ""}`}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <CalendarDays size={14} />
                  <span>{grp.headerTitle}</span>
                  {grp.isToday && (
                    <span style={{ fontSize: "10px", fontWeight: 800, padding: "1px 6px", borderRadius: "4px", background: "#10b981", color: "#ffffff" }}>
                      HARI INI
                    </span>
                  )}
                  {grp.isTomorrow && (
                    <span style={{ fontSize: "10px", fontWeight: 800, padding: "1px 6px", borderRadius: "4px", background: "#3b82f6", color: "#ffffff" }}>
                      BESOK
                    </span>
                  )}
                </div>
                <span style={{ fontSize: "11px", fontWeight: 600, opacity: 0.85 }}>
                  {grp.bookings.length} Layanan
                </span>
              </div>

              {/* Day booking items */}
              {grp.bookings.map((b) => {
                const SIcon = getServiceIcon(b.service);
                const colorCls = getServiceBadgeColor(b.service);
                const temporal = getBookingTemporalInfo(b, todayStr);
                const details = parseServiceDetails(b);
                const briefText = getBookingBriefDetail(b);

                const inProg = computeBookingSideProgress(b, data.payments, "in");
                const outProg = computeBookingSideProgress(b, data.payments, "out");
                const curSell = inProg.originCurrency;
                const curCost = outProg.originCurrency;
                const sellAmt = inProg.totalBill;
                const isPaid = inProg.isPaid;
                const isPartial = inProg.isPartial;
                const clientDue = inProg.remainingOriginal;
                const vendorDue = outProg.remainingOriginal;
                const sameCurSides = curSell === curCost;
                const danaTertahan = sameCurSides
                  ? Math.max(0, inProg.paidOriginal - outProg.paidOriginal)
                  : Math.max(0, inProg.paidIdr - outProg.paidIdr);
                const danaTertahanCur = sameCurSides ? curCost : "IDR";

                const nights = details?.quantities?.nights || details?.quantities?.days || details?.daysTotal || 1;

                return (
                  <div
                    key={b.id}
                    role="button"
                    tabIndex={0}
                    className="timetable-card"
                    onMouseEnter={(e) => handleCardMouseEnter(e, b)}
                    onMouseLeave={handleCardMouseLeave}
                    onClick={() => onSelectBooking(b.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectBooking(b.id);
                      }
                    }}
                  >
                    {/* Left: Icon */}
                    <div className={`timetable-card-icon ${colorCls}`}>
                      <SIcon size={22} />
                    </div>

                    {/* Center: Details */}
                    <div className="timetable-card-main">
                      <div className="timetable-meta-top">
                        <span className="timetable-ref-code">{b.reference}</span>
                        <span style={{ fontWeight: 600, color: "#334155" }}>{getServiceDisplayLabel(b.service)}</span>
                        <span style={{ color: "#94a3b8" }}>·</span>
                        <span style={{ color: "#475569", fontWeight: 500 }}>
                          Client: <strong>{partyName(b.clientId)}</strong>
                        </span>
                        <span style={{ color: "#94a3b8" }}>·</span>
                        <span style={{ color: "#64748b", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <Clock size={12} />
                          {temporal.startDate === temporal.endDate
                            ? temporal.startDate
                            : `${temporal.startDate} s/d ${temporal.endDate} (${nights} ${b.service === "Hotel" ? "Mlm" : "Hari"})`}
                        </span>
                      </div>

                      <div className="timetable-desc">
                        {b.description || briefText}
                      </div>

                      <div className="timetable-specifics">
                        <span style={{ color: "#475569" }}>{briefText}</span>
                        {temporal.isToday ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Sedang Berjalan Hari Ini
                          </span>
                        ) : temporal.startDate === todayStr ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-bold rounded bg-blue-50 text-blue-700 border border-blue-200">
                            Check-in / Jadwal Hari Ini
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-medium rounded bg-slate-50 text-slate-600 border border-slate-200">
                            Mulai {temporal.startDate}
                          </span>
                        )}
                        {danaTertahan > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-semibold rounded bg-amber-50 text-amber-800 border border-amber-200" title="Dana client di akun perusahaan setelah dikurangi pembayaran vendor">
                            Dana Tertahan: {formatCurrency(danaTertahan, danaTertahanCur)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right: Financial & Actions */}
                    <div className="timetable-card-right">
                      <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                        <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
                          {formatCurrency(sellAmt, curSell)}
                        </div>
                        <div style={{ marginTop: "3px", display: "flex", gap: "4px", justifyContent: "flex-end", flexWrap: "wrap" }}>
                          <Badge tone={isPaid ? "success" : isPartial ? "warning" : "neutral"}>
                            {isPaid ? "Agent 100%" : isPartial ? `Agent ${formatPaymentPct(inProg.percentage)} (Sisa ${formatCurrency(clientDue, curSell)})` : "Agent 0%"}
                          </Badge>
                          <Badge tone={outProg.isPaid ? "success" : outProg.isPartial ? "warning" : "neutral"}>
                            Vendor {formatPaymentPct(outProg.percentage)}
                          </Badge>
                        </div>
                      </div>

                      <div className="timetable-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ height: "28px", padding: "0 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                          onClick={() => onSelectBooking(b.id)}
                          title="Lihat rincian order booking"
                        >
                          <Eye size={13} />
                          <span>Detail</span>
                        </button>
                        {clientDue > 0 && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ height: "28px", padding: "0 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                            onClick={() => onOpenPayment("in", b)}
                            title="Terima pembayaran dari client"
                          >
                            <ArrowDownLeft size={13} />
                            <span>Pay In</span>
                          </button>
                        )}
                        {vendorDue > 0 && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ height: "28px", padding: "0 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px", color: "#d97706", borderColor: "#fde68a" }}
                            onClick={() => onOpenPayment("out", b)}
                            title="Bayar ke vendor"
                          >
                            <ArrowUpRight size={13} />
                            <span>Pay Out</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        /* Compact Table Layout */
        <div className="table-wrap" style={{ margin: 0, border: "none" }}>
          <table>
            <thead>
              <tr>
                <th>Layanan & Referensi</th>
                <th>Tanggal Operasional</th>
                <th>Client / Agent</th>
                <th>Rincian Operasional</th>
                <th>Total Harga</th>
                <th>Status Pembayaran</th>
                <th style={{ textAlign: "right" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredActiveBookings.map((b) => {
                const SIcon = getServiceIcon(b.service);
                const colorCls = getServiceBadgeColor(b.service);
                const temporal = getBookingTemporalInfo(b, todayStr);
                const briefText = getBookingBriefDetail(b);
                const inProg = computeBookingSideProgress(b, data.payments, "in");
                const outProg = computeBookingSideProgress(b, data.payments, "out");
                const curSell = inProg.originCurrency;
                const sellAmt = inProg.totalBill;
                const isPaid = inProg.isPaid;
                const isPartial = inProg.isPartial;

                return (
                  <tr
                    key={b.id}
                    tabIndex={0}
                    onMouseEnter={(e) => handleCardMouseEnter(e, b)}
                    onMouseLeave={handleCardMouseLeave}
                    onClick={() => onSelectBooking(b.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectBooking(b.id);
                      }
                    }}
                    style={{ cursor: "pointer" }}
                  >
                    <td>
                      <div className="cell-main">
                        <span className={`timetable-card-icon ${colorCls}`} style={{ width: "32px", height: "32px", borderRadius: "6px" }}>
                          <SIcon size={16} />
                        </span>
                        <div>
                          <strong className="mono">{b.reference}</strong>
                          <small>{getServiceDisplayLabel(b.service)}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div>
                        <strong>{temporal.startDate}</strong>
                        {temporal.endDate !== temporal.startDate && (
                          <small className="muted block">s/d {temporal.endDate}</small>
                        )}
                        {temporal.isToday && (
                          <span style={{ fontSize: "9.5px", fontWeight: 700, color: "#10b981", display: "block" }}>
                            ● Hari Ini
                          </span>
                        )}
                      </div>
                    </td>
                    <td>{partyName(b.clientId)}</td>
                    <td>
                      <span style={{ fontSize: "11px", color: "#334155", display: "block", wordBreak: "break-word" }}>
                        {briefText}
                      </span>
                    </td>
                    <td>
                      <strong>{formatCurrency(sellAmt, curSell)}</strong>
                    </td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      <Badge tone={isPaid ? "success" : isPartial ? "warning" : "neutral"}>
                        {isPaid ? "Agent 100%" : isPartial ? `Agent ${formatPaymentPct(inProg.percentage)}` : "Agent 0%"}
                      </Badge>
                      <small className="block-muted">Vendor {formatPaymentPct(outProg.percentage)}</small>
                    </td>
                    <td style={{ textAlign: "right" }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ height: "26px", padding: "0 8px", fontSize: "10.5px" }}
                        onClick={() => onSelectBooking(b.id)}
                      >
                        Detail
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Hover pop-up tooltip */}
      {hoveredBooking && hoverPos && (
        <BookingHoverSummaryTooltip
          booking={hoveredBooking}
          data={{
            parties: data.parties,
            bookings: data.bookings,
            payments: data.payments,
          }}
          partyName={partyName}
          x={hoverPos.x}
          y={hoverPos.y}
          placeAbove={hoverPos.placeAbove}
        />
      )}
      </>)}
    </section>
  );
}
function Modal({title,subtitle,children,onClose,wide}:{title:string;subtitle:string;children:ReactNode;onClose:()=>void;wide?:boolean}) { useEffect(()=>{const f=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};document.addEventListener("keydown",f);return()=>document.removeEventListener("keydown",f);},[onClose]);return <div className="modal-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className={`modal ${wide?"modal-wide":""}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={19}/></button></div><div className="modal-body">{children}</div></div></div>;}
function Field({label,children,hint}:{label:string;children:ReactNode;hint?:string}) {return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;}
function PaymentForm({direction,data,seed,onSaved}:{direction:"in"|"out";data:Data;seed?:PaymentSeed;onSaved:(s:string)=>void}) {
  const defaultAssetAcc = data.accounts.find(a=>a.type==="ASSET"&&a.name==="Bank IDR") || data.accounts.find(a=>a.type==="ASSET");
  const initialMethod = direction === "out" && seed?.defaultMethod ? seed.defaultMethod : "Bank Transfer";
  const defaultAdminAllocAcc = resolveDefaultAdminAllocationAccount(data.accounts, { method: initialMethod });
  const [bookingAdminOnly, setBookingAdminOnly] = useState(Boolean(seed?.adminFeeOnlyMode));
  const [partyId,setPartyId]=useState(String(seed?.partyId||"")); const [bookingId,setBookingId]=useState(String(seed?.bookingId||"")); const seedBooking=data.bookings.find(b=>b.id===seed?.bookingId); const seedBookingPays = seedBooking ? data.payments.filter(p => p.bookingId === seedBooking.id) : []; const [currency,setCurrency]=useState(seed?.adminFeeOnlyMode ? "IDR" : ((direction==="in"?seedBooking?.clientCurrency:seedBooking?.vendorCurrency)||seedBooking?.currency)||"SAR"); const [amount,setAmount]=useState(""); const [rate,setRate]=useState(()=>{ if (seed?.adminFeeOnlyMode || !seedBooking) return (seed?.adminFeeOnlyMode || currency === "IDR") ? "1" : String(getDefaultManualRate(currency)); const c = (direction === "in" ? seedBooking.clientCurrency : seedBooking.vendorCurrency) || seedBooking.currency; if (c === "IDR") return "1"; return String(resolveBookingOriginRate(seedBooking, direction, seedBookingPays)); }); const [originRateInput, setOriginRateInput] = useState(() => seedBooking ? String(resolveBookingOriginRate(seedBooking, direction, seedBookingPays)) : "1"); const [date,setDate]=useState(today()); const [description,setDescription]=useState(seed?.defaultDescription || ""); const [method,setMethod]=useState(initialMethod); const [accountId,setAccountId]=useState(String(defaultAssetAcc?.id||"")); const [notes,setNotes]=useState(""); const [remittanceId,setRemittanceId]=useState(""); const [attachment,setAttachment]=useState<File|null>(null); const [saving,setSaving]=useState(false); const [error,setError]=useState("");
  const [remittanceAdminOption, setRemittanceAdminOption] = useState<"NONE" | "ADMIN_FEE_WITH_PAYOUT" | "ADMIN_FEE_ONLY">("NONE");
  const [vendorBillingAddress, setVendorBillingAddress] = useState(() => {
    const p = data.parties.find((x) => x.id === Number(seed?.partyId || 0));
    if (!p) return "";
    const addr = String(p.billingAddress || p.address || "").trim();
    const loc = [p.city, p.country].filter(Boolean).join(", ");
    const pic = p.picName ? `PIC: ${p.picName}${p.picPhone ? ` (${p.picPhone})` : p.phone ? ` (${p.phone})` : ""}` : p.phone ? `Telp: ${p.phone}` : "";
    return [addr, loc, pic].filter(Boolean).join(" · ");
  });
  const [invoiceReference, setInvoiceReference] = useState(() => (seedBooking ? `INV-${seedBooking.reference}` : ""));
  const [deliveryNote, setDeliveryNote] = useState("");
  const [adminFeeAmount, setAdminFeeAmount] = useState("");
  const [adminFeeCurrency, setAdminFeeCurrency] = useState("IDR");
  const [adminFeeRate, setAdminFeeRate] = useState("1");
  const [adminFeeAccountId, setAdminFeeAccountId] = useState("");
  const [adminFeeDescription, setAdminFeeDescription] = useState("");
  const [includeTxAdminFee, setIncludeTxAdminFee] = useState(Boolean(seed?.adminFeeOnlyMode));
  const [txAdminFee, setTxAdminFee] = useState("");
  const [txAdminFeeCurrency, setTxAdminFeeCurrency] = useState("IDR");
  const [txAdminFeeRate, setTxAdminFeeRate] = useState("1");
  const [txAdminFeeNote, setTxAdminFeeNote] = useState("");
  const [adminFeeAllocationAccountId, setAdminFeeAllocationAccountId] = useState(String(defaultAdminAllocAcc?.id || ""));
  const [adminFeeAllocTouched, setAdminFeeAllocTouched] = useState(false);
  const [feeBearer, setFeeBearer] = useState<"NONE" | "COMPANY" | "VENDOR">(seed?.adminFeeOnlyMode ? "COMPANY" : "NONE");
  const [vendorSettlementModel, setVendorSettlementModel] = useState<"WITHHELD_NET_WIRE" | "GROSS_WIRE">("WITHHELD_NET_WIRE");
  const [feeEvidenceRef, setFeeEvidenceRef] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
  const [sourceAccountId, setSourceAccountId] = useState<string>(() => (direction === "out" || seed?.adminFeeOnlyMode) ? String(defaultAssetAcc?.id || "") : "");
  const [sourceAccountName, setSourceAccountName] = useState<string>(() => {
    const p = data.parties.find((x) => x.id === Number(seed?.partyId || 0));
    if (direction === "in" && !seed?.adminFeeOnlyMode) {
      return p ? [p.bankName, p.bankAccountNumber].filter(Boolean).join(" ") || p.name : "";
    }
    return defaultAssetAcc ? `${defaultAssetAcc.name} (${defaultAssetAcc.code})` : "";
  });
  const [destinationAccountId, setDestinationAccountId] = useState<string>(() => (direction === "in" && !seed?.adminFeeOnlyMode) ? String(defaultAssetAcc?.id || "") : "");
  const [destinationAccountName, setDestinationAccountName] = useState<string>(() => {
    const p = data.parties.find((x) => x.id === Number(seed?.partyId || 0));
    if (direction === "in" && !seed?.adminFeeOnlyMode) {
      return defaultAssetAcc ? `${defaultAssetAcc.name} (${defaultAssetAcc.code})` : "";
    }
    return p ? [p.bankName, p.bankAccountNumber].filter(Boolean).join(" ") || p.name : "";
  });
  const [selectedTermin, setSelectedTermin] = useState<number | null>(null);
  const effectiveDirection: "in" | "out" = bookingAdminOnly ? "out" : direction;
  const isRemitAdminFeeOnly = !bookingAdminOnly && effectiveDirection === "out" && method === "Remittance" && remittanceAdminOption === "ADMIN_FEE_ONLY";
  const isAdminFeeOnly = bookingAdminOnly || isRemitAdminFeeOnly;
  const isAdminFeeWithPayout = !bookingAdminOnly && effectiveDirection === "out" && method === "Remittance" && remittanceAdminOption === "ADMIN_FEE_WITH_PAYOUT";
  const isRemittanceContext = effectiveDirection === "out" && (method === "Remittance" || Boolean(remittanceId));
  const activeDefaultAdminAllocAcc = resolveDefaultAdminAllocationAccount(data.accounts, {
    method,
    isRemittance: isRemittanceContext,
  });
  const syncDefaultAdminAlloc = (nextMethod: string, forceRemittance = false) => {
    if (adminFeeAllocTouched) return;
    const nextAcc = resolveDefaultAdminAllocationAccount(data.accounts, {
      method: nextMethod,
      isRemittance: forceRemittance,
    });
    if (nextAcc) setAdminFeeAllocationAccountId(String(nextAcc.id));
  };
  const matching = data.bookings.filter(b => !isBookingCancelled(b) && (isAdminFeeOnly ? (!partyId || b.clientId === Number(partyId) || b.vendorId === Number(partyId)) : (effectiveDirection==="in"?b.clientId:b.vendorId)===Number(partyId)));
  const booking = data.bookings.find(b=>b.id===Number(bookingId));
  const bookingTenor = booking ? extractPaymentTenorFromBooking(booking) : null;
  const bookingPayments = useMemo(
    () => (booking ? data.payments.filter((p) => p.bookingId === booking.id) : []),
    [booking, data.payments]
  );
  const contractAvgInfo = useMemo(
    () => (booking ? computeBookingAverageTransactionRate(booking, bookingPayments, direction) : null),
    [booking, bookingPayments, direction]
  );
  const sideProgress = useMemo(
    () => (booking && !isAdminFeeOnly ? computeBookingSideProgress(booking, data.payments, direction) : null),
    [booking, data.payments, direction, isAdminFeeOnly]
  );
  const inFlightPendingOriginal = useMemo(() => {
    if (!booking || direction !== "out" || isAdminFeeOnly) return 0;
    const origCur = sideProgress?.originCurrency || costCur(booking);
    const fallbackR = sideProgress?.originRateFallback || resolveBookingOriginRate(booking, "out", bookingPayments);
    return Math.round(
      bookingPayments
        .filter((p) => p.direction === "out" && !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p) && isPaymentPendingVendorDelivery(p))
        .reduce((sum, p) => sum + convertPaymentToOriginCurrency(p, origCur, fallbackR, sideProgress?.totalBill || 0).convertedAmount, 0) * 100
    ) / 100;
  }, [booking, direction, isAdminFeeOnly, bookingPayments, sideProgress]);
  const actualCashSummary = useMemo(
    () => (booking && !isAdminFeeOnly ? computeActualCashTenorSummary(booking, data.payments, direction) : null),
    [booking, data.payments, direction, isAdminFeeOnly]
  );
  const bookingOriginCur = sideProgress ? sideProgress.originCurrency : currency;
  const remaining = sideProgress ? Math.max(0, Math.round((sideProgress.remainingOriginal - inFlightPendingOriginal) * 100) / 100) : null;
  const selectedParty = data.parties.find(p=>p.id===Number(partyId));
  const selectedRemit = data.remittances.find(r=>r.id===Number(remittanceId));
  const nextTermin = booking ? data.payments.filter(p=>p.bookingId===booking.id&&p.direction===direction&&!isPaymentVoidedOrReversal(p)&&!isRemittanceAdminFeePayment(p)).reduce((m,p)=>Math.max(m,p.termin||0),0)+1 : 1;

  const partyBankDisplay = (p?: Party | null) => {
    if (!p) return "";
    const parts = [p.bankName, p.bankAccountNumber].filter(Boolean).join(" ");
    return parts ? `${parts} (${p.name})` : p.name;
  };
  const partyBillingDisplay = (p?: Party | null) => {
    if (!p) return "";
    const addr = String(p.billingAddress || p.address || "").trim();
    const loc = [p.city, p.country].filter(Boolean).join(", ");
    const pic = p.picName ? `PIC: ${p.picName}${p.picPhone ? ` (${p.picPhone})` : p.phone ? ` (${p.phone})` : ""}` : p.phone ? `Telp: ${p.phone}` : "";
    return [addr, loc, pic].filter(Boolean).join(" · ");
  };
  const remitBankDisplay = (rem?: Remittance | null) => {
    if (!rem) return "";
    const bankParts = [rem.bankName, rem.bankAccountNumber, rem.bankAccountName ? `a.n. ${rem.bankAccountName}` : null].filter(Boolean).join(" · ");
    return bankParts ? `${rem.name} (${bankParts})` : `${rem.name} (${rem.code})`;
  };
  const accDisplay = (acc?: Account | null) => acc ? `${acc.name} (${acc.code})` : "";
  const partyName = (id?: number | null) => (id ? data.parties.find((p) => p.id === id)?.name || `Party #${id}` : "—");

  const onAccountChange = (nextAccId: string) => {
    setAccountId(nextAccId);
    const acc = data.accounts.find((a) => a.id === Number(nextAccId));
    const label = accDisplay(acc);
    if (effectiveDirection === "in") {
      setDestinationAccountId(nextAccId);
      setDestinationAccountName(label);
    } else {
      setSourceAccountId(nextAccId);
      setSourceAccountName(label);
    }
  };
  const onParty = (v:string) => {
    setPartyId(v);
    setBookingId("");
    setSelectedTermin(null);
    const p = data.parties.find((x) => x.id === Number(v));
    const pLabel = partyBankDisplay(p);
    setVendorBillingAddress(partyBillingDisplay(p));
    setInvoiceReference("");
    if (effectiveDirection === "in") {
      setSourceAccountId("");
      setSourceAccountName(pLabel);
    } else if (method !== "Remittance") {
      setDestinationAccountId("");
      setDestinationAccountName(pLabel);
    }
  };
  const onRemittanceChange = (nextRemitId: string) => {
    setRemittanceId(nextRemitId);
    if (effectiveDirection === "out" && method === "Remittance") {
      const rem = data.remittances.find((r) => r.id === Number(nextRemitId));
      const pLabel = selectedParty ? partyBankDisplay(selectedParty) : "";
      const label = rem ? remitBankDisplay(rem) : pLabel;
      setDestinationAccountId("");
      setDestinationAccountName(label);
      syncDefaultAdminAlloc("Remittance", Boolean(nextRemitId));
      if (rem) {
        if (currency === "SAR" && Number(rem.defaultRate) > 0) {
          setRate(String(Number(rem.defaultRate)));
        }
        const minAdm = num(rem.minAdminFee);
        const minAdmCur = (rem.adminFeeCurrency || "IDR").toUpperCase();
        if (minAdm > 0) {
          if (remittanceAdminOption === "ADMIN_FEE_ONLY" || bookingAdminOnly) {
            if (currency === minAdmCur && num(amount) <= 0) {
              setAmount(String(minAdm));
            }
          } else {
            setIncludeTxAdminFee(true);
            setFeeBearer((prev) => (prev === "VENDOR" ? "VENDOR" : "COMPANY"));
            if (num(txAdminFee) <= 0) {
              setTxAdminFeeCurrency(minAdmCur);
              setTxAdminFeeRate(minAdmCur === "IDR" ? "1" : String(getDefaultManualRate(minAdmCur)));
              setTxAdminFee(String(minAdm));
            }
          }
        }
      }
    }
  };
  const onBooking = (v:string) => {
    setBookingId(v);
    setSelectedTermin(null);
    const b=data.bookings.find(x=>x.id===Number(v));
    if(b){
      if (bookingAdminOnly) {
        setInvoiceReference(`INV-${b.reference}`);
        if (!description.trim()) setDescription(`Biaya Admin Booking ${b.reference}`);
        return;
      }
      const bPays = data.payments.filter(p => p.bookingId === b.id);
      const c = resolveBookingOriginCurrency(b, effectiveDirection);
      const origRate = resolveBookingOriginRate(b, effectiveDirection, bPays);
      setCurrency(c);
      setRate(c === "SAR" && method === "Remittance" && selectedRemit && Number(selectedRemit.defaultRate) > 0 ? String(Number(selectedRemit.defaultRate)) : String(origRate));
      setOriginRateInput(String(origRate));
      setInvoiceReference(`INV-${b.reference}`);
    } else {
      setInvoiceReference("");
    }
  };
  const onCurrencyChange = (nextCur: string) => {
    setCurrency(nextCur);
    if (nextCur === "IDR") {
      setRate("1");
    } else if (nextCur === "SAR" && effectiveDirection === "out" && method === "Remittance" && selectedRemit && Number(selectedRemit.defaultRate) > 0) {
      setRate(String(Number(selectedRemit.defaultRate)));
    } else if (!bookingAdminOnly && booking && nextCur === bookingOriginCur) {
      setRate(String(resolveBookingOriginRate(booking, effectiveDirection, bookingPayments)));
    } else {
      setRate(String(getDefaultManualRate(nextCur)));
    }
  };

  // Aturan Saldo: Dana tertahan dihitung dari pembayaran client yang sudah tervalidasi (non-PENDING_APPROVAL)
  // dengan dukungan konversi IDR / lintas mata uang menggunakan Aktual Kurs pada saat transaksi.
  const numAmt = num(amount);
  const effectivePayRate = currency === "IDR" ? 1 : (num(rate) || getDefaultManualRate(currency));
  const effectiveTxAdminRate = txAdminFeeCurrency === "IDR" ? 1 : (num(txAdminFeeRate) || getDefaultManualRate(txAdminFeeCurrency));
  const numTxAdminFee = (includeTxAdminFee && !isAdminFeeOnly) ? Math.max(0, num(txAdminFee)) : 0;
  const txAdminFeeBaseIdr = Math.round(numTxAdminFee * effectiveTxAdminRate * 100) / 100;
  const principalBaseIdr = Math.round(numAmt * effectivePayRate * 100) / 100;
  const activeFeeBearer: "NONE" | "COMPANY" | "VENDOR" =
    isAdminFeeOnly
      ? "COMPANY"
      : !includeTxAdminFee || numTxAdminFee <= 0
        ? "NONE"
        : effectiveDirection === "in"
          ? "COMPANY"
          : feeBearer === "VENDOR"
            ? "VENDOR"
            : "COMPANY";
  const netVendorReceiptIdrPreview =
    effectiveDirection === "out" && !isAdminFeeOnly
      ? activeFeeBearer === "VENDOR"
        ? Math.max(0, Math.round((principalBaseIdr - txAdminFeeBaseIdr) * 100) / 100)
        : principalBaseIdr
      : principalBaseIdr;
  const cashAccountDeltaIdr =
    effectiveDirection === "in"
      ? principalBaseIdr - (activeFeeBearer === "COMPANY" ? txAdminFeeBaseIdr : 0)
      : activeFeeBearer === "VENDOR"
        ? vendorSettlementModel === "GROSS_WIRE"
          ? -principalBaseIdr
          : -(netVendorReceiptIdrPreview + txAdminFeeBaseIdr)
        : -(principalBaseIdr + (activeFeeBearer === "COMPANY" ? txAdminFeeBaseIdr : 0));
  const selectedCashAccObj = data.accounts.find((a) => a.id === Number(accountId));
  const selectedAllocAccObj = data.accounts.find((a) => a.id === Number(adminFeeAllocationAccountId)) || defaultAdminAllocAcc;

  const effectiveOriginRate = bookingOriginCur === "IDR"
    ? 1
    : (currency === bookingOriginCur ? effectivePayRate : (num(originRateInput) || (sideProgress?.originRateFallback ?? getDefaultManualRate(bookingOriginCur))));
  const liveConversion = booking && !isAdminFeeOnly
    ? convertPaymentToOriginCurrency(
        {
          currency,
          amount: numAmt,
          actualRate: effectivePayRate,
          baseAmount: principalBaseIdr,
          originCurrency: bookingOriginCur,
          originRate: effectiveOriginRate,
        },
        bookingOriginCur,
        effectiveOriginRate,
        sideProgress?.totalBill || 0
      )
    : null;
  const projectedTotalOrigin = sideProgress ? Math.round((sideProgress.paidOriginal + (liveConversion?.convertedAmount || 0)) * 100) / 100 : 0;
  const projectedPct = sideProgress && sideProgress.totalBill > 0
    ? Math.min(100, Math.round((projectedTotalOrigin / sideProgress.totalBill) * 1000) / 10)
    : 0;

  const sellCurrency = booking ? sellCur(booking) : currency;
  const costCurrency = booking ? costCur(booking) : currency;
  const payoutGuard = booking && !isAdminFeeOnly
    ? evaluateVendorPayoutGuard({
        bookingPayments,
        sellCurrency,
        costCurrency,
        payoutAmount: direction === "out" ? numAmt : 0,
        payoutRate: effectivePayRate,
        payoutCurrency: currency,
      })
    : null;

  const sameCurrencyGuard = payoutGuard ? payoutGuard.mode === "SAME_CURRENCY" : true;
  const displayCurrency = payoutGuard ? payoutGuard.unitLabel : currency;
  const bookingInTotal = payoutGuard ? payoutGuard.approvedIn : 0;
  const bookingPendingInTotal = payoutGuard ? payoutGuard.pendingIn : 0;
  const bookingOutTotal = payoutGuard ? payoutGuard.existingOut : 0;
  const danaTertahanClient = payoutGuard ? payoutGuard.availableBalance : null;
  const projectedOut = payoutGuard ? payoutGuard.projectedOut : 0;
  const projectedIn = direction === "in"
    ? (sameCurrencyGuard ? bookingInTotal + numAmt : bookingInTotal + numAmt * effectivePayRate)
    : bookingInTotal;
  const sisaDanaTertahan = booking ? Math.max(0, projectedIn - projectedOut) : null;
  const isOutExceedingIn = direction === "out" && !isAdminFeeOnly && Boolean(payoutGuard && numAmt > 0 && !payoutGuard.allowed);

  const minRemitAdminBaseIdr = selectedRemit ? computeRemittanceMinAdminFeeBaseIdr(selectedRemit) : 0;
  const minRemitSar = selectedRemit ? Math.max(0, num(selectedRemit.minExchangeAmountSar)) : 0;
  const requestedSarPreview =
    direction === "out" && method === "Remittance" && !isAdminFeeOnly
      ? currency === "SAR"
        ? numAmt
        : bookingOriginCur === "SAR" && liveConversion
          ? liveConversion.convertedAmount
          : num(selectedRemit?.defaultRate) > 0
            ? Math.round((principalBaseIdr / num(selectedRemit?.defaultRate)) * 100) / 100
            : 0
      : 0;
  const effectiveRemitAdminIdrPreview = isAdminFeeWithPayout
    ? Math.round(num(adminFeeAmount) * (adminFeeCurrency === "IDR" ? 1 : (num(adminFeeRate) || getDefaultManualRate(adminFeeCurrency))) * 100) / 100
    : isAdminFeeOnly
      ? principalBaseIdr
      : txAdminFeeBaseIdr;
  const isRemitMinAdminViolated =
    direction === "out" &&
    method === "Remittance" &&
    minRemitAdminBaseIdr > 0 &&
    (isAdminFeeOnly || isAdminFeeWithPayout || includeTxAdminFee || effectiveRemitAdminIdrPreview > 0) &&
    effectiveRemitAdminIdrPreview + 0.01 < minRemitAdminBaseIdr;
  const isRemitMinSarViolated =
    direction === "out" &&
    method === "Remittance" &&
    !isAdminFeeOnly &&
    minRemitSar > 0 &&
    numAmt > 0 &&
    requestedSarPreview + 0.001 < minRemitSar;

  const submit=async(e:FormEvent)=>{
    e.preventDefault();setError("");setSaving(true);
    if(effectiveDirection==="out"&&method==="Remittance"&&!remittanceId){setSaving(false);setError("Pilih perusahaan remittance perantara.");return;}
    if(isRemitMinSarViolated){
      setSaving(false);
      setError(`Permintaan cash Riyal minimal untuk ${selectedRemit?.name || "Remittance"} adalah SAR ${minRemitSar.toLocaleString("en-US")}.`);
      return;
    }
    if(isRemitMinAdminViolated){
      setSaving(false);
      setError(`Biaya admin minimal untuk ${selectedRemit?.name || "Remittance"} adalah IDR ${minRemitAdminBaseIdr.toLocaleString("id-ID")}.`);
      return;
    }
    if(effectiveDirection==="out"&&!isAdminFeeOnly&&booking&&payoutGuard&&!payoutGuard.allowed){
      setSaving(false);
      setError(payoutGuard.reason || `Pengeluaran vendor melampaui dana client yang tersedia untuk booking ${booking.reference}.`);
      return;
    }
    if(includeTxAdminFee && !isAdminFeeOnly){
      if(numTxAdminFee<=0){
        setSaving(false);
        setError("Centang biaya admin aktif — masukkan nominal biaya admin > 0 atau hilangkan centang.");
        return;
      }
      if(txAdminFeeCurrency !== "IDR" && num(txAdminFeeRate) <= 0){
        setSaving(false);
        setError("Kurs biaya admin transaksi harus lebih besar dari 0.");
        return;
      }
    }
    const resolvedEvidenceRef = feeEvidenceRef.trim() || attachment?.name || "";
    const requiresEvidence = (isAdminFeeOnly && numAmt > 0) || (includeTxAdminFee && numTxAdminFee > 0);
    if (requiresEvidence && !resolvedEvidenceRef) {
      setSaving(false);
      setError("Referensi bukti transfer biaya admin (Evidence Ref) atau file lampiran wajib diisi.");
      return;
    }
    try {
      let attachmentData:null|string=null;
      if(attachment){
        if(attachment.size>2_000_000)throw new Error("Attachment must be under 2 MB.");
        attachmentData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("Could not read attachment."));reader.readAsDataURL(attachment);});
      }
      const sendSeparateRemitSlip = isAdminFeeWithPayout && numTxAdminFee > 0;
      const sendIncomingBankFee = !bookingAdminOnly && effectiveDirection === "in" && includeTxAdminFee && numTxAdminFee > 0;
      const payload: Record<string, unknown> = {
        direction: effectiveDirection,
        transactionDate: date,
        partyId: partyId || null,
        bookingId: bookingId || null,
        description,
        currency,
        amount,
        actualRate: currency === "IDR" ? "1" : rate,
        originRate: booking && !isAdminFeeOnly && bookingOriginCur !== "IDR" ? effectiveOriginRate : undefined,
        method,
        remittanceId: method === "Remittance" ? remittanceId || null : null,
        accountId,
        notes,
        termin: isAdminFeeOnly ? null : (selectedTermin || nextTermin),
        attachmentName: attachment?.name,
        attachmentData,
        sourceAccountId: sourceAccountId || null,
        sourceAccountName: sourceAccountName.trim() || undefined,
        destinationAccountId: destinationAccountId || null,
        destinationAccountName: destinationAccountName.trim() || undefined,
        adminFeeNote: txAdminFeeNote.trim() || undefined,
        feeBearer: activeFeeBearer,
        vendorSettlementModel: activeFeeBearer === "VENDOR" ? vendorSettlementModel : null,
        evidenceRef: resolvedEvidenceRef || undefined,
        requireFeeEvidence: requiresEvidence,
        idempotencyKey,
        chargeAdminFeeToAgent: false,
      };
      if (bookingAdminOnly) {
        payload.adminFeeMode = "BOOKING_ADMIN_FEE";
        payload.adminFeeAllocationAccountId = adminFeeAllocationAccountId || null;
      } else if (effectiveDirection === "in") {
        payload.incomingFeeAmount = sendIncomingBankFee ? numTxAdminFee : 0;
        payload.incomingFeeCurrency = txAdminFeeCurrency;
        payload.incomingFeeRate = txAdminFeeCurrency === "IDR" ? "1" : txAdminFeeRate;
        payload.adminFeeAllocationAccountId = sendIncomingBankFee ? (adminFeeAllocationAccountId || null) : null;
        payload.adminFeeDescription = sendIncomingBankFee && txAdminFeeNote.trim() ? txAdminFeeNote.trim() : undefined;
      } else {
        payload.adminFeeAllocationAccountId = ((includeTxAdminFee && numTxAdminFee > 0) || isRemitAdminFeeOnly) ? (adminFeeAllocationAccountId || null) : null;
        payload.adminFee = !sendSeparateRemitSlip && includeTxAdminFee && numTxAdminFee > 0 ? numTxAdminFee : 0;
        payload.adminFeeCurrency = txAdminFeeCurrency;
        payload.adminFeeRate = txAdminFeeCurrency === "IDR" ? "1" : txAdminFeeRate;
        if (method === "Remittance") {
          payload.remittanceAdminOption = sendSeparateRemitSlip ? "ADMIN_FEE_WITH_PAYOUT" : remittanceAdminOption;
          payload.remittanceWorkflowMode = "STANDARD";
          if (!isRemitAdminFeeOnly) {
            payload.approvalStatus = "SENT_TO_VENDOR";
            if (requestedSarPreview > 0) payload.requestedSarAmount = requestedSarPreview;
            if (vendorBillingAddress.trim()) payload.vendorBillingAddress = vendorBillingAddress.trim();
            if (invoiceReference.trim()) payload.invoiceReference = invoiceReference.trim();
            if (deliveryNote.trim()) payload.deliveryNote = deliveryNote.trim();
          }
          if (sendSeparateRemitSlip) {
            payload.adminFeeAmount = numTxAdminFee;
            payload.adminFeeAccountId = adminFeeAccountId || accountId;
            payload.adminFeeDescription = txAdminFeeNote.trim() || adminFeeDescription || undefined;
          }
        }
      }

      const response=await apiFetch("/api/payments",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||"Could not save payment.");
      setAmount("");setDescription("");setNotes("");setAttachment(null);setSelectedTermin(null);
      setRemittanceAdminOption("NONE");setAdminFeeAmount("");setAdminFeeDescription("");
      setIncludeTxAdminFee(Boolean(seed?.adminFeeOnlyMode));setTxAdminFee("");setTxAdminFeeNote("");setDeliveryNote("");
      setAdminFeeAllocTouched(false);
      setAdminFeeAllocationAccountId(String(resolveDefaultAdminAllocationAccount(data.accounts, { method })?.id || ""));
      setFeeBearer(seed?.adminFeeOnlyMode ? "COMPANY" : "NONE");
      setVendorSettlementModel("WITHHELD_NET_WIRE");
      setFeeEvidenceRef("");
      setIdempotencyKey(`PAY-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
      onSaved(
        bookingAdminOnly
          ? "Biaya Admin Perusahaan berhasil dicatat ke Fee Ledger & Jurnal GL."
          : isRemitAdminFeeOnly
            ? "Biaya Admin Remittance (Company Expense) berhasil dicatat."
            : sendIncomingBankFee
              ? "Pay In Gross dicatat 100% utuh & biaya bank masuk (Company Expense) terjurnal."
              : sendSeparateRemitSlip
                ? "Pay Out Remittance & Slip Biaya Admin terpisah berhasil dicatat."
                : effectiveDirection === "out" && activeFeeBearer === "VENDOR"
                  ? `Pay Out Vendor tercatat (Gross ${money(numAmt, currency)}, Potongan Vendor ${money(numTxAdminFee, txAdminFeeCurrency)}).`
                  : effectiveDirection === "out" && method === "Remittance"
                    ? "Pembayaran Remittance (cash Riyal Saudi) dicatat & tagihan vendor otomatis berkurang."
                    : `Pay ${effectiveDirection === "in" ? "In" : "Out"} recorded successfully.`
      );
    }catch(err){setError(err instanceof Error?err.message:"Something went wrong.");}
    finally{setSaving(false);}
  };
  const assetAccounts = data.accounts.filter((a) => a.type === "ASSET");
  const expenseAndAllAccounts = sortAdminAllocationAccounts(data.accounts, { preferRemittance: isRemittanceContext });
  return <form onSubmit={submit} className="payment-form">
    {(seed?.adminFeeOnlyMode || direction === "out") && (
      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px", padding: "6px 8px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #e2e8f0" }}>
        <button
          type="button"
          onClick={() => {
            setBookingAdminOnly(false);
            setRemittanceAdminOption("NONE");
            if (booking) setCurrency(resolveBookingOriginCurrency(booking, direction));
          }}
          style={{ padding: "5px 10px", borderRadius: "6px", fontSize: "11px", fontWeight: 700, border: !bookingAdminOnly ? "1.5px solid #002B8F" : "1px solid #cbd5e1", background: !bookingAdminOnly ? "#002B8F" : "#ffffff", color: !bookingAdminOnly ? "#ffffff" : "#334155", cursor: "pointer" }}
        >
          💳 Transaksi Pay {direction === "in" ? "In" : "Out"}
        </button>
        <button
          type="button"
          onClick={() => {
            setBookingAdminOnly(true);
            setRemittanceAdminOption("NONE");
            setCurrency("IDR");
            setRate("1");
            if (!description.trim() && booking) setDescription(`Biaya Admin Booking ${booking.reference}`);
          }}
          style={{ padding: "5px 10px", borderRadius: "6px", fontSize: "11px", fontWeight: 700, border: bookingAdminOnly ? "1.5px solid #ea580c" : "1px solid #cbd5e1", background: bookingAdminOnly ? "#fff7ed" : "#ffffff", color: bookingAdminOnly ? "#9a3412" : "#334155", cursor: "pointer" }}
        >
          🧾 Khusus Biaya Admin Booking / Pembayaran
        </button>
      </div>
    )}
    <div className="form-grid"><Field label="Transaction date"><input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field><Field label={bookingAdminOnly?"Pihak / Partner (Opsional)":effectiveDirection==="in"?"Client / Agent":isRemitAdminFeeOnly?"Vendor / Pihak Terkait (Opsional)":"Vendor / Supplier"}><select required={!isAdminFeeOnly} value={partyId} onChange={e=>onParty(e.target.value)}><option value="">{isAdminFeeOnly?"Opsional / Pilih pihak":"Select "+(effectiveDirection==="in"?"client":"vendor")}</option>{data.parties.filter(p=>bookingAdminOnly ? true : p.kind===(effectiveDirection==="in"?"client":"vendor")).map(p=><option key={p.id} value={p.id}>{p.name} ({p.kind})</option>)}</select></Field><Field label={isAdminFeeOnly?"Ref Booking Terkait (Opsional · Non-Tagihan)":"Reference booking"}><select required={!isAdminFeeOnly} value={bookingId} onChange={e=>onBooking(e.target.value)}><option value="">{isAdminFeeOnly?"Tanpa Booking (Non-Booking)":"Select booking"}</option>{matching.map(b=><option key={b.id} value={b.id}>{b.reference} · {b.service}</option>)}</select></Field><Field label="Payment method"><select value={method} onChange={e=>{const nextMethod=e.target.value;setMethod(nextMethod);syncDefaultAdminAlloc(nextMethod);if(nextMethod!=="Remittance"){setRemittanceAdminOption("NONE");if(effectiveDirection==="out"&&selectedParty)setDestinationAccountName(partyBankDisplay(selectedParty));}else if(effectiveDirection==="out"){if(selectedRemit){setDestinationAccountName(remitBankDisplay(selectedRemit));if(num(selectedRemit.minAdminFee)>0)setIncludeTxAdminFee(true);}}}}><option>Bank Transfer</option><option>Cash</option>{effectiveDirection==="out" && <option>Remittance</option>}<option>Card</option><option>Other</option></select></Field>{effectiveDirection==="out" && method==="Remittance" && <Field label="Remittance / Perantara" hint={selectedRemit ? `Kurs berlaku: Rp ${Number(selectedRemit.defaultRate || 0).toLocaleString("id-ID")} · Min Adm: ${money(minRemitAdminBaseIdr)}${minRemitSar > 0 ? ` · Min SAR ${minRemitSar}` : ""}` : "Pilih mitra Remittance di Saudi"}><select required value={remittanceId} onChange={e=>onRemittanceChange(e.target.value)}><option value="">Select remittance</option>{data.remittances.filter(r=>r.status==="Active").map(r=><option key={r.id} value={r.id}>{r.name} ({r.code}){Number(r.minAdminFee)>0?` · Min Adm ${money(r.minAdminFee ?? 0, r.adminFeeCurrency||"IDR")}`:""}</option>)}</select></Field>}<div className="full"><Field label="Description"><input required placeholder={bookingAdminOnly?"e.g. Biaya admin transfer booking / pembayaran":isRemitAdminFeeOnly?"e.g. Biaya admin transfer remittance":effectiveDirection==="in"?"e.g. Deposit for hotel booking":"e.g. Req antar cash Riyal hotel Makkah via Remittance"} value={description} onChange={e=>setDescription(e.target.value)}/></Field></div></div>
    {effectiveDirection === "out" && method === "Remittance" && (
      <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: "8px", padding: "10px 12px", margin: "8px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: !isAdminFeeOnly ? "8px" : "0" }}>
          <strong style={{ fontSize: "11px", color: "#9a3412" }}>
            🏦 Antar Cash Riyal Saudi (Remittance)
          </strong>
          <span style={{ fontSize: "10px", color: "#c2410c", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
            {selectedRemit
              ? `Min. Cash: SAR ${minRemitSar.toLocaleString("en-US")} · Min. Adm: ${money(minRemitAdminBaseIdr)}`
              : "Pilih mitra Remittance"}
          </span>
        </div>
        {!isAdminFeeOnly && (
          <div style={{ background: "#ffffff", border: "1px solid #fdba74", borderRadius: "6px", padding: "8px 10px", fontSize: "10.5px", color: "#7c2d12" }}>
            {selectedRemit && (
              <div style={{ fontSize: "10px", color: "#475569", marginBottom: "6px" }}>
                Rekening Tujuan Remittance: <strong>{remitBankDisplay(selectedRemit)}</strong>
              </div>
            )}
            <div className="form-grid" style={{ gap: "8px" }}>
              <Field label="Detail Invoice / Booking Terkait">
                <input
                  value={invoiceReference}
                  onChange={(e) => setInvoiceReference(e.target.value)}
                  placeholder={booking ? `INV-${booking.reference}` : "Contoh: INV-BK-2026-0048"}
                />
              </Field>
              <Field label="Alamat Billing / Titik Antar Vendor (Saudi)">
                <input
                  value={vendorBillingAddress}
                  onChange={(e) => setVendorBillingAddress(e.target.value)}
                  placeholder="Alamat billing / hotel / kantor vendor"
                />
              </Field>
              <div className="full">
                <Field label="Note Pengantaran Cash Riyal (Opsional)">
                  <input
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                    placeholder="Otomatis terisi detail invoice & vendor jika dikosongkan"
                  />
                </Field>
              </div>
            </div>
            {(isRemitMinSarViolated || isRemitMinAdminViolated) && (
              <div style={{ marginTop: "6px", padding: "6px 9px", borderRadius: "5px", background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", fontSize: "10.5px", fontWeight: 700 }}>
                {isRemitMinSarViolated && `⚠️ Nominal cash Riyal (SAR ${requestedSarPreview.toLocaleString("en-US")}) di bawah batas minimal ${selectedRemit?.name} (SAR ${minRemitSar.toLocaleString("en-US")}). `}
                {isRemitMinAdminViolated && `⚠️ Biaya admin (${money(effectiveRemitAdminIdrPreview)}) di bawah minimal ${selectedRemit?.name} (${money(minRemitAdminBaseIdr)}).`}
              </div>
            )}
          </div>
        )}
      </div>
    )}
    {booking && !isAdminFeeOnly && actualCashSummary && (!bookingTenor || bookingTenor.tenorType === "ACTUAL") ? (
      <div style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "10px 14px", margin: "10px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
          <div>
            <strong style={{ fontSize: "11px", color: "#0f284e" }}>
              💵 Realisasi Tenor Aktual &amp; Kurs Rata-rata Transaksi (Tanpa Batas % Wajib)
            </strong>
            <span
              style={{ fontSize: "10px", color: "#64748b", marginLeft: "6px" }}
              title={
                contractAvgInfo && !contractAvgInfo.isTemporary && contractAvgInfo.transactionCount > 0
                  ? `(${contractAvgInfo.rates.join(" + ")}) / ${contractAvgInfo.transactionCount} = ${contractAvgInfo.rawAverageRate.toFixed(2)} -> Rp ${contractAvgInfo.effectiveRate.toLocaleString("id-ID")}`
                  : "Kurs kontrak masih berstatus patokan sementara hingga ada transaksi pembayaran"
              }
            >
              {contractAvgInfo && !contractAvgInfo.isTemporary && contractAvgInfo.transactionCount > 0 ? `Kurs Kontrak Rata-rata (${contractAvgInfo.transactionCount}x):` : "Kurs Kontrak Sementara:"}{" "}
              <strong style={{ color: "#0284c7", fontFamily: "monospace" }}>
                {bookingOriginCur === "IDR" ? "IDR (1)" : `Rp ${(contractAvgInfo?.effectiveRate || actualCashSummary.weightedEffectiveRate).toLocaleString("id-ID")} / ${bookingOriginCur}`}
              </strong>
            </span>
          </div>
          {remaining !== null && remaining > 0.01 && (
            <button
              type="button"
              onClick={() => {
                setSelectedTermin(nextTermin);
                if (currency === bookingOriginCur) {
                  setAmount(String(Math.round(remaining * 100) / 100));
                } else {
                  const convertedForInput =
                    currency === "IDR"
                      ? Math.round(remaining * effectiveOriginRate)
                      : Math.round(((remaining * effectiveOriginRate) / effectivePayRate) * 100) / 100;
                  setAmount(String(convertedForInput));
                }
                setDescription(`${direction === "in" ? "Pelunasan" : "Pembayaran Vendor"} Tahap ${nextTermin} (Aktual) · Booking ${booking?.reference}`);
              }}
              style={{
                fontSize: "10px",
                fontWeight: 700,
                padding: "4px 10px",
                borderRadius: "6px",
                border: "1px solid #0284c7",
                background: "#eff6ff",
                color: "#0369a1",
                cursor: "pointer",
              }}
            >
              Isi Penuh Sisa Saldo ({money(remaining, bookingOriginCur)})
            </button>
          )}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px", fontSize: "10.5px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "7px 10px" }}>
            <span style={{ color: "#64748b", fontSize: "9.5px", display: "block" }}>Terealisasi ({actualCashSummary.entries.length} pembayaran)</span>
            <strong style={{ color: "#059669", fontFamily: "monospace" }}>
              {money(actualCashSummary.totalPaidOrigin, bookingOriginCur)} ({formatPaymentPct(actualCashSummary.realizedPercentage)})
            </strong>
            <span style={{ color: "#475569", fontSize: "9.5px", display: "block", fontFamily: "monospace" }}>
              ≈ {money(actualCashSummary.totalPaidIdr)}
            </span>
          </div>
          <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "7px 10px" }}>
            <span style={{ color: "#64748b", fontSize: "9.5px", display: "block" }}>Sisa Saldo Fleksibel</span>
            <strong style={{ color: actualCashSummary.remainingOrigin > 0.01 ? "#d97706" : "#059669", fontFamily: "monospace" }}>
              {money(actualCashSummary.remainingOrigin, bookingOriginCur)} ({formatPaymentPct(actualCashSummary.remainingPercentage)})
            </strong>
            <span style={{ color: "#475569", fontSize: "9.5px", display: "block", fontFamily: "monospace" }}>
              ≈ {money(actualCashSummary.remainingIdrAtReference)}
            </span>
          </div>
        </div>
        {actualCashSummary.entries.length > 0 && (
          <div style={{ marginTop: "8px", display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {actualCashSummary.entries.map((e) => (
              <span
                key={`${e.termin}-${e.paymentNumber}`}
                style={{
                  fontSize: "9.5px",
                  padding: "2px 7px",
                  borderRadius: "4px",
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  color: "#065f46",
                  fontFamily: "monospace",
                }}
              >
                T{e.termin} · {e.transactionDate} · {money(e.paymentAmount, e.paymentCurrency)} @ Rp {e.prevailingRate.toLocaleString("id-ID")} ({formatPaymentPct(e.realizedPercentage)})
              </span>
            ))}
          </div>
        )}
      </div>
    ) : booking && !isAdminFeeOnly && bookingTenor && bookingTenor.milestones && bookingTenor.milestones.length > 0 && (
      <div style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "10px 14px", margin: "10px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
          <div>
            <strong style={{ fontSize: "11px", color: "#0f284e" }}>
              🗓️ Skema Payment Tenor ({bookingTenor.tenorCount} Termin)
            </strong>
            <span
              style={{ fontSize: "10px", color: "#64748b", marginLeft: "6px" }}
              title={
                contractAvgInfo && !contractAvgInfo.isTemporary && contractAvgInfo.transactionCount > 0
                  ? `(${contractAvgInfo.rates.join(" + ")}) / ${contractAvgInfo.transactionCount} = ${contractAvgInfo.rawAverageRate.toFixed(2)} -> Rp ${contractAvgInfo.effectiveRate.toLocaleString("id-ID")}`
                  : "Kurs kontrak sementara (otomatis diperbarui dari rata-rata transaksi)"
              }
            >
              {contractAvgInfo && !contractAvgInfo.isTemporary && contractAvgInfo.transactionCount > 0 ? `Kurs Kontrak Rata-rata (${contractAvgInfo.transactionCount}x):` : "Kurs Kontrak Sementara:"}{" "}
              <strong style={{ color: "#0284c7", fontFamily: "monospace" }}>Rp {(contractAvgInfo?.effectiveRate || bookingTenor.manualExchangeRate).toLocaleString("id-ID")} / {bookingOriginCur}</strong>
            </span>
          </div>
          <span style={{ fontSize: "10px", color: "#475569" }}>
            Pilih termin untuk otomatis mengisi nominal:
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "8px" }}>
          {bookingTenor.milestones.map((m) => {
            const isSelected = selectedTermin === m.termin;
            const pastPaidInOrigin = data.payments
              .filter(p => p.bookingId === booking?.id && p.direction === direction && p.termin === m.termin && !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p))
              .reduce(
                (s, p) =>
                  s +
                  convertPaymentToOriginCurrency(
                    p,
                    bookingOriginCur,
                    sideProgress?.originRateFallback,
                    sideProgress?.totalBill
                  ).convertedAmount,
                0
              );
            const isFullyPaid = pastPaidInOrigin >= m.amountOriginal - 0.01;
            return (
              <button
                key={m.termin}
                type="button"
                onClick={() => {
                  setSelectedTermin(m.termin);
                  const remainingMilestone = Math.max(0, m.amountOriginal - pastPaidInOrigin);
                  const targetOriginAmt = remainingMilestone > 0 ? remainingMilestone : m.amountOriginal;
                  const activeContractRate = contractAvgInfo?.effectiveRate || bookingTenor.manualExchangeRate;
                  if (currency === bookingOriginCur) {
                    setAmount(String(Math.round(targetOriginAmt * 100) / 100));
                    if (activeContractRate && currency !== "IDR") {
                      setRate(String(activeContractRate));
                    }
                  } else {
                    const convertedForInput =
                      currency === "IDR"
                        ? Math.round(targetOriginAmt * effectiveOriginRate)
                        : Math.round(((targetOriginAmt * effectiveOriginRate) / effectivePayRate) * 100) / 100;
                    setAmount(String(convertedForInput));
                  }
                  setDescription(`${direction === "in" ? "Penerimaan" : "Pembayaran"} Termin ${m.termin} (${m.name}) · Booking ${booking?.reference}`);
                }}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  padding: "8px 10px",
                  borderRadius: "6px",
                  border: isSelected ? "2px solid #FF5A00" : isFullyPaid ? "1px solid #86efac" : "1px solid #cbd5e1",
                  background: isSelected ? "#FFF7ED" : isFullyPaid ? "#f0fdf4" : "#ffffff",
                  cursor: "pointer",
                  textAlign: "left",
                  transition: "all 0.15s ease",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", width: "100%", alignItems: "center" }}>
                  <strong style={{ fontSize: "11px", color: isSelected ? "#E04E00" : "#002B8F" }}>
                    Termin {m.termin}: {m.name}
                  </strong>
                  <span style={{ fontSize: "9px", padding: "1px 5px", borderRadius: "4px", fontWeight: 700, background: isFullyPaid ? "#dcfce7" : "#f1f5f9", color: isFullyPaid ? "#15803d" : "#475569" }}>
                    {isFullyPaid ? "✓ Lunas" : `${m.percentage}%`}
                  </span>
                </div>
                <div style={{ fontSize: "12px", fontWeight: 800, fontFamily: "monospace", color: "#002B8F", marginTop: "3px" }}>
                  {money(m.amountOriginal, bookingOriginCur)}
                </div>
                <div style={{ fontSize: "9.5px", color: "#64748b", display: "flex", justifyContent: "space-between", width: "100%", marginTop: "2px" }}>
                  <span>Tempo: {m.dueDate}</span>
                  <span style={{ color: "#002B8F", fontWeight: 600 }}>≈ {money(m.amountBaseIdr || (m.amountOriginal * (bookingTenor.manualExchangeRate || 1)))}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    )}
    <div className="form-divider"><span>AMOUNT &amp; CONVERSION (CROSS-CURRENCY ENABLED)</span></div><div className="form-grid triple"><Field label="Payment currency"><select value={currency} onChange={e=>onCurrencyChange(e.target.value)}><option value="SAR">SAR</option><option value="USD">USD</option><option value="IDR">IDR</option></select></Field><Field label={isAdminFeeOnly ? "Nominal Biaya Admin" : "Amount"}><input required min="0.01" step="0.01" type="number" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)}/></Field><Field label={`Actual rate (${currency} → IDR)`}><input required min="0.0001" step="0.0001" type="number" readOnly={currency==="IDR"} placeholder="Enter actual rate" value={rate} onChange={e=>setRate(e.target.value)}/></Field></div>
    {booking && !isAdminFeeOnly && currency !== bookingOriginCur && bookingOriginCur !== "IDR" && (
      <div className="form-grid" style={{ marginTop: "8px" }}>
        <Field
          label={`Aktual Kurs Mata Uang Asal Booking (${bookingOriginCur} → IDR)`}
          hint={`Digunakan untuk mengonversi ${currency} ke tagihan asal ${bookingOriginCur} pada tanggal transaksi ini.`}
        >
          <input
            required
            min="0.0001"
            step="0.0001"
            type="number"
            value={originRateInput}
            onChange={(e) => setOriginRateInput(e.target.value)}
            placeholder={`Kurs ${bookingOriginCur} (contoh: 4250)`}
          />
        </Field>
      </div>
    )}
    <div className="form-divider"><span>SUMBER DANA, AKUN TUJUAN &amp; BIAYA ADMIN BY CENTANG + NOTE</span></div>
    <div className="form-grid" style={{ marginBottom: "8px" }}>
      <Field
        label={effectiveDirection === "in" ? "Sumber Dana (Pengirim / Bank Agent)" : "Sumber Dana (Akun Kas/Bank Pengeluar)"}
        hint={effectiveDirection === "out" ? "Rekening internal yang digunakan untuk membayarkan dana." : "Rekening asal pengirim (otomatis terisi dari data bank Client/Agent jika tersedia)."}
      >
        {effectiveDirection === "out" ? (
          <select required value={sourceAccountId || accountId} onChange={(e) => onAccountChange(e.target.value)}>
            <option value="">Pilih sumber dana</option>
            {assetAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.code})</option>
            ))}
          </select>
        ) : (
          <>
            <input
              list={`source-acc-list-${effectiveDirection}`}
              placeholder="Contoh: Bank Mandiri / Rek Agent"
              value={sourceAccountName}
              onChange={(e) => {
                setSourceAccountName(e.target.value);
                setSourceAccountId("");
              }}
            />
            <datalist id={`source-acc-list-${effectiveDirection}`}>
              {selectedParty && <option value={partyBankDisplay(selectedParty)} />}
              {assetAccounts.map((a) => <option key={a.id} value={accDisplay(a)} />)}
            </datalist>
          </>
        )}
      </Field>
      <Field
        label={effectiveDirection === "in" ? "Akun Tujuan (Masuk ke Kas/Bank Perusahaan)" : "Akun Tujuan (Penerima / Bank Vendor / Remittance)"}
        hint={effectiveDirection === "in" ? "Rekening tujuan penerima dana di perusahaan." : "Rekening tujuan penerima dana (otomatis mengikuti Vendor / Remittance)."}
      >
        {effectiveDirection === "in" ? (
          <select required value={destinationAccountId || accountId} onChange={(e) => onAccountChange(e.target.value)}>
            <option value="">Pilih akun tujuan</option>
            {assetAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.code})</option>
            ))}
          </select>
        ) : (
          <>
            <input
              list={`dest-acc-list-${effectiveDirection}`}
              placeholder="Contoh: Rekening Vendor / Perantara Remittance"
              value={destinationAccountName}
              onChange={(e) => {
                setDestinationAccountName(e.target.value);
                setDestinationAccountId("");
              }}
            />
            <datalist id={`dest-acc-list-${effectiveDirection}`}>
              {selectedParty && <option value={partyBankDisplay(selectedParty)} />}
              {assetAccounts.map((a) => <option key={a.id} value={accDisplay(a)} />)}
            </datalist>
          </>
        )}
      </Field>
    </div>
    <div style={{ background: bookingAdminOnly ? "#fff7ed" : effectiveDirection === "in" ? "#f0fdf4" : "#fffaf0", border: bookingAdminOnly ? "1px solid #fdba74" : effectiveDirection === "in" ? "1px solid #bbf7d0" : "1px solid #f5d08a", borderRadius: "8px", padding: "10px 12px", margin: "8px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: (includeTxAdminFee || isAdminFeeOnly) ? "8px" : "0" }}>
        {!isAdminFeeOnly ? (
          <label style={{ display: "inline-flex", alignItems: "center", gap: "7px", cursor: "pointer", fontSize: "11px", fontWeight: 700, color: effectiveDirection === "in" ? "#166534" : "#92400e" }}>
            <input
              type="checkbox"
              checked={includeTxAdminFee}
              onChange={(e) => {
                const checked = e.target.checked;
                setIncludeTxAdminFee(checked);
                if (checked) {
                  setFeeBearer("COMPANY");
                  syncDefaultAdminAlloc(method);
                } else {
                  setFeeBearer("NONE");
                }
                if (checked && method === "Remittance" && selectedRemit && num(selectedRemit.minAdminFee) > 0 && num(txAdminFee) <= 0) {
                  const c = (selectedRemit.adminFeeCurrency || "IDR").toUpperCase();
                  setTxAdminFeeCurrency(c);
                  setTxAdminFeeRate(c === "IDR" ? "1" : String(getDefaultManualRate(c)));
                  setTxAdminFee(String(num(selectedRemit.minAdminFee)));
                }
              }}
              style={{ width: "15px", height: "15px", accentColor: "#ea580c", cursor: "pointer" }}
            />
            <span>
              {effectiveDirection === "in"
                ? "Catat Biaya Bank Masuk (Pay In Client tetap 100% Gross; biaya bank menjadi Beban Perusahaan)"
                : "Tambahkan Biaya Admin Transfer / Remittance (pilih Penanggung Biaya + Bukti)"}
            </span>
          </label>
        ) : (
          <strong style={{ fontSize: "11px", color: "#9a3412" }}>
            Biaya Admin Perusahaan Mandiri (COA 5910 / 5920 · Non-Tagihan Client)
          </strong>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          {!bookingAdminOnly && effectiveDirection === "out" && method === "Remittance" && includeTxAdminFee && (
            <button
              type="button"
              onClick={() => setRemittanceAdminOption((prev) => (prev === "ADMIN_FEE_WITH_PAYOUT" ? "NONE" : "ADMIN_FEE_WITH_PAYOUT"))}
              style={{ fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "5px", border: "1px solid #fb923c", background: remittanceAdminOption === "ADMIN_FEE_WITH_PAYOUT" ? "#ea580c" : "#fff", color: remittanceAdminOption === "ADMIN_FEE_WITH_PAYOUT" ? "#fff" : "#9a3412", cursor: "pointer" }}
              title="Pilih apakah biaya admin Remittance digabung atau dibuat slip POUT-ADM terpisah"
            >
              {remittanceAdminOption === "ADMIN_FEE_WITH_PAYOUT" ? "Mode: Slip POUT-ADM Terpisah" : "Mode: Gabung Pay Out"}
            </button>
          )}
          <span style={{ fontSize: "10px", color: effectiveDirection === "in" ? "#166534" : "#b45309", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
            {effectiveDirection === "in" ? `Gross Receipt: ${money(numAmt, currency)}` : `Gross Transfer: ${money(numAmt, currency)}`}
          </span>
        </div>
      </div>

      {isAdminFeeOnly ? (
        <div style={{ display: "grid", gap: "8px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "8px", background: "#fff", border: "1px solid #fed7aa", borderRadius: "6px", padding: "8px 10px" }}>
            <Field label="Ref Bukti Transfer / Bank (Wajib)">
              <input
                type="text"
                placeholder="Contoh: BI-FAST-2026-001 / Bukti slip transfer"
                value={feeEvidenceRef}
                onChange={(e) => setFeeEvidenceRef(e.target.value)}
              />
            </Field>
            <Field label="Note Biaya Admin">
              <input
                type="text"
                placeholder="Contoh: Biaya transfer / admin bank (non-tagihan)"
                value={txAdminFeeNote}
                onChange={(e) => setTxAdminFeeNote(e.target.value)}
              />
            </Field>
            <Field label="Akun Pembayaran Admin (COA)">
              <select
                aria-label="Akun pembayaran biaya admin"
                value={adminFeeAllocationAccountId || String(activeDefaultAdminAllocAcc?.id || "")}
                onChange={(e) => {
                  setAdminFeeAllocTouched(true);
                  setAdminFeeAllocationAccountId(e.target.value);
                }}
              >
                {expenseAndAllAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>
      ) : includeTxAdminFee && (
        <div style={{ display: "grid", gap: "8px" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: "560px", borderCollapse: "collapse", fontSize: "11px", background: "#fff", borderRadius: "6px", overflow: "hidden" }}>
              <thead>
                <tr style={{ background: "#f1f5f9", color: "#475569", textAlign: "left", fontSize: "10px" }}>
                  <th style={{ padding: "5px 8px", width: "175px" }}>Nominal Biaya Admin</th>
                  {txAdminFeeCurrency !== "IDR" && <th style={{ padding: "5px 8px", width: "95px" }}>Kurs</th>}
                  <th style={{ padding: "5px 8px", width: "190px" }}>Ref Bukti Transfer (Wajib)</th>
                  <th style={{ padding: "5px 8px" }}>Note Biaya Admin</th>
                  {activeFeeBearer !== "VENDOR" && <th style={{ padding: "5px 8px", width: "205px" }}>Akun Pembayaran Admin (COA)</th>}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding: "6px 8px" }}>
                    <div style={{ display: "flex", gap: "4px" }}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0"
                        value={txAdminFee}
                        onChange={(e) => setTxAdminFee(e.target.value)}
                        style={{ width: "105px", padding: "5px 7px", borderRadius: "5px", border: "1px solid #cbd5e1", fontSize: "11.5px", fontFamily: "monospace" }}
                      />
                      <select
                        value={txAdminFeeCurrency}
                        onChange={(e) => {
                          const nextCur = e.target.value;
                          setTxAdminFeeCurrency(nextCur);
                          setTxAdminFeeRate(nextCur === "IDR" ? "1" : String(getDefaultManualRate(nextCur)));
                        }}
                        style={{ padding: "5px 6px", borderRadius: "5px", border: "1px solid #cbd5e1", fontSize: "11px" }}
                      >
                        <option value="IDR">IDR</option>
                        <option value="SAR">SAR</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                  </td>
                  {txAdminFeeCurrency !== "IDR" && (
                    <td style={{ padding: "6px 8px" }}>
                      <input
                        type="number"
                        min="0.0001"
                        step="0.0001"
                        value={txAdminFeeRate}
                        onChange={(e) => setTxAdminFeeRate(e.target.value)}
                        style={{ width: "100%", padding: "5px 7px", borderRadius: "5px", border: "1px solid #cbd5e1", fontSize: "11px", fontFamily: "monospace" }}
                      />
                    </td>
                  )}
                  <td style={{ padding: "6px 8px" }}>
                    <input
                      type="text"
                      placeholder="Ref mutasi / MT103 / slip bank"
                      value={feeEvidenceRef}
                      onChange={(e) => setFeeEvidenceRef(e.target.value)}
                      style={{ width: "100%", padding: "5px 8px", borderRadius: "5px", border: "1px solid #cbd5e1", fontSize: "11px" }}
                    />
                  </td>
                  <td style={{ padding: "6px 8px" }}>
                    <input
                      type="text"
                      placeholder="Contoh: Biaya transfer bank / remittance"
                      value={txAdminFeeNote}
                      onChange={(e) => setTxAdminFeeNote(e.target.value)}
                      style={{ width: "100%", padding: "5px 8px", borderRadius: "5px", border: "1px solid #cbd5e1", fontSize: "11px" }}
                    />
                  </td>
                  {activeFeeBearer !== "VENDOR" && (
                    <td style={{ padding: "6px 8px" }}>
                      <select
                        aria-label="Akun pembayaran biaya admin"
                        value={adminFeeAllocationAccountId || String(activeDefaultAdminAllocAcc?.id || "")}
                        onChange={(e) => {
                          setAdminFeeAllocTouched(true);
                          setAdminFeeAllocationAccountId(e.target.value);
                        }}
                        style={{ width: "100%", padding: "5px 8px", borderRadius: "5px", border: "1px solid #cbd5e1", fontSize: "11px" }}
                      >
                        {expenseAndAllAccounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                        ))}
                      </select>
                    </td>
                  )}
                </tr>
              </tbody>
            </table>
          </div>

          {effectiveDirection === "out" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "8px", background: "#fff", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "8px 10px" }}>
              <Field label="Penanggung Biaya Admin (Fee Bearer)">
                <select
                  value={feeBearer === "VENDOR" ? "VENDOR" : "COMPANY"}
                  onChange={(e) => setFeeBearer(e.target.value as "COMPANY" | "VENDOR")}
                >
                  <option value="COMPANY">COMPANY — Ditanggung Perusahaan (COA Beban Admin)</option>
                  <option value="VENDOR">VENDOR — Dipotong dari Settlement Vendor</option>
                </select>
              </Field>
              {feeBearer === "VENDOR" && (
                <Field label="Model Settlement Vendor">
                  <select
                    value={vendorSettlementModel}
                    onChange={(e) => setVendorSettlementModel(e.target.value as "WITHHELD_NET_WIRE" | "GROSS_WIRE")}
                  >
                    <option value="WITHHELD_NET_WIRE">WITHHELD_NET_WIRE (Potong di transfer · Net = Gross − Fee)</option>
                    <option value="GROSS_WIRE">GROSS_WIRE (Gross Wire · Net Receipt = Gross − Fee)</option>
                  </select>
                </Field>
              )}
            </div>
          )}

          {isAdminFeeWithPayout && effectiveDirection === "out" && (
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "10.5px", color: "#475569" }}>
              <span style={{ fontWeight: 700 }}>Akun Kas Pembayar Slip Admin:</span>
              <select
                value={adminFeeAccountId || accountId}
                onChange={(e) => setAdminFeeAccountId(e.target.value)}
                style={{ padding: "4px 8px", borderRadius: "5px", border: "1px solid #cbd5e1", fontSize: "11px", background: "#fff" }}
              >
                {assetAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.code})</option>
                ))}
              </select>
            </div>
          )}

          {numTxAdminFee > 0 && (
            <div style={{ padding: "7px 9px", borderRadius: "6px", background: "#ffffff", border: "1px dashed #cbd5e1", fontSize: "10.5px", color: "#1e293b", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px", fontVariantNumeric: "tabular-nums" }}>
              <div>
                <span style={{ display: "block", fontSize: "9.5px", color: "#64748b", textTransform: "uppercase" }}>Gross Amount</span>
                <strong>{money(numAmt, currency)}</strong>
                <small style={{ display: "block", color: "#64748b" }}>{money(principalBaseIdr)}</small>
              </div>
              <div>
                <span style={{ display: "block", fontSize: "9.5px", color: "#64748b", textTransform: "uppercase" }}>Admin Fee ({activeFeeBearer})</span>
                <strong style={{ color: "#9a3412" }}>{money(numTxAdminFee, txAdminFeeCurrency)}</strong>
                <small style={{ display: "block", color: "#64748b" }}>{money(txAdminFeeBaseIdr)}</small>
              </div>
              <div>
                <span style={{ display: "block", fontSize: "9.5px", color: "#64748b", textTransform: "uppercase" }}>
                  {effectiveDirection === "in" ? "Net Kas Masuk" : "Net Settlement Vendor"}
                </span>
                <strong style={{ color: "#0f766e" }}>
                  {effectiveDirection === "in" ? money(Math.max(0, principalBaseIdr - txAdminFeeBaseIdr)) : money(netVendorReceiptIdrPreview)}
                </strong>
                <small style={{ display: "block", color: "#64748b" }}>
                  {effectiveDirection === "out"
                    ? `Bank Outflow (${selectedCashAccObj?.name || "Akun"}): −${money(Math.abs(cashAccountDeltaIdr))}`
                    : `Client Credit Receipt: 100% ${money(numAmt, currency)}`}
                </small>
              </div>
            </div>
          )}

          {effectiveDirection === "out" && (
            <div style={{ fontSize: "10px", color: "#475569" }}>
              Biaya admin Pay Out tidak pernah otomatis menagih Client. Jika kontrak mengizinkan penagihan ke Client, gunakan modul <strong>Fee Ledger → Otorisasi Biaya Admin Client</strong>.
            </div>
          )}
        </div>
      )}
    </div>
    {selectedParty && <div className="party-note"><Users size={13}/><span>PIC: {selectedParty.picName||"—"}{selectedParty.picPhone?` · ${selectedParty.picPhone}`:""}</span><span>Terms: Net {selectedParty.paymentTerms} days · {selectedParty.bankName||"Bank not set"}{selectedParty.bankAccountNumber?` · ${selectedParty.bankAccountNumber}`:""}</span></div>}{!isAdminFeeOnly && remaining !== null && sideProgress && <div className="remaining-note" style={{ fontVariantNumeric: "tabular-nums" }}>{selectedTermin ? `Termin ${selectedTermin}` : `Termin ${nextTermin}`} · Sisa tagihan {effectiveDirection==="in"?"Agent":"Vendor"}: <strong>{money(remaining, bookingOriginCur)}</strong> · Terbayar: <strong>{formatPaymentPct(sideProgress.percentage)}</strong>{inFlightPendingOriginal > 0 ? ` · Sedang diantar Remittance: ${money(inFlightPendingOriginal, bookingOriginCur)}` : ""}</div>}<div className="conversion-strip" style={{ fontVariantNumeric: "tabular-nums" }}><span>BASE AMOUNT <small>{currency} {num(amount).toLocaleString("en-US")} × {num(rate).toLocaleString("en-US")} actual rate</small></span><strong>{money(principalBaseIdr)}</strong></div>
    {booking && !isAdminFeeOnly && liveConversion && sideProgress && (
      <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "8px", padding: "10px 12px", margin: "8px 0", fontSize: "11px", fontVariantNumeric: "tabular-nums" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px", marginBottom: "8px" }}>
          <span style={{ color: "#1e40af", fontWeight: 700 }}>
            Penyesuaian Mata Uang Asal ({bookingOriginCur}) {liveConversion.isCrossCurrency ? `· Fleksibel Lintas Kurs (${currency} @ Rp ${effectivePayRate.toLocaleString("id-ID")} → ${bookingOriginCur})` : "· Mata Uang Sama"}
          </span>
          <span style={{ color: "#0f766e", fontWeight: 700 }}>
            Proyeksi {direction === "in" ? "Agent" : "Vendor"}: {formatPaymentPct(sideProgress.percentage)} → {formatPaymentPct(projectedPct)}
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: "8px" }}>
          <div style={{ background: "#ffffff", border: "1px solid #dbeafe", borderRadius: "6px", padding: "6px 8px" }}>
            <small style={{ color: "#64748b", fontSize: "9.5px", display: "block" }}>Nominal Tertagih Asal</small>
            <strong style={{ color: "#0f284e", fontFamily: "monospace" }}>{money(sideProgress.totalBill, bookingOriginCur)}</strong>
          </div>
          <div style={{ background: "#ffffff", border: "1px solid #dbeafe", borderRadius: "6px", padding: "6px 8px" }}>
            <small style={{ color: "#64748b", fontSize: "9.5px", display: "block" }}>Terbayar Sebelumnya</small>
            <strong style={{ color: "#059669", fontFamily: "monospace" }}>{money(sideProgress.paidOriginal, bookingOriginCur)}</strong>
          </div>
          <div style={{ background: "#ffffff", border: "1px solid #93c5fd", borderRadius: "6px", padding: "6px 8px" }}>
            <small style={{ color: "#1e40af", fontSize: "9.5px", display: "block" }}>Pembayaran Ini (Ekuivalen)</small>
            <strong style={{ color: "#1d4ed8", fontFamily: "monospace" }}>≈ {money(liveConversion.convertedAmount, bookingOriginCur)}</strong>
            <small style={{ color: "#64748b", fontSize: "9px", display: "block" }}>{formatPaymentPct(liveConversion.percentageOfTotal)} tagihan</small>
          </div>
          <div style={{ background: "#ffffff", border: "1px solid #dbeafe", borderRadius: "6px", padding: "6px 8px" }}>
            <small style={{ color: "#64748b", fontSize: "9.5px", display: "block" }}>Proyeksi Sisa Balance</small>
            <strong style={{ color: Math.max(0, Math.round((sideProgress.totalBill - projectedTotalOrigin) * 100) / 100) > 0.01 ? "#d97706" : "#059669", fontFamily: "monospace" }}>
              {money(Math.max(0, Math.round((sideProgress.totalBill - projectedTotalOrigin) * 100) / 100), bookingOriginCur)}
            </strong>
          </div>
        </div>
      </div>
    )}
    {booking && !isAdminFeeOnly && (
      <div style={{ background: isOutExceedingIn ? "#fff1f2" : "#f8fafc", border: isOutExceedingIn ? "1px solid #fecaca" : "1px solid #cbd5e1", borderRadius: "8px", padding: "10px 14px", margin: "10px 0", fontSize: "11px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
          <strong style={{ color: "#0f284e", display: "flex", alignItems: "center", gap: "6px" }}>
            <span>📦</span> Transaksi Produk Terpilih: {booking.reference} · {booking.service}
          </strong>
          <span style={{ background: isOutExceedingIn ? "#fee2e2" : "#ecfdf5", color: isOutExceedingIn ? "#b91c1c" : "#065f46", fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "4px", border: isOutExceedingIn ? "1px solid #fca5a5" : "1px solid #a7f3d0" }}>
            {isOutExceedingIn ? "⚠️ Pengeluaran > Dana Tervalidasi" : "✓ Pengeluaran ≤ Dana Tervalidasi"} ({displayCurrency}{payoutGuard && !sameCurrencyGuard ? " · Lintas Mata Uang" : ""})
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "10px" }}>
          <div>
            <span style={{ color: "#64748b", fontSize: "10px", display: "block" }}>Pemasukan Client (Approved):</span>
            <strong style={{ color: "#059669", fontSize: "12px" }}>{money(bookingInTotal, displayCurrency)}</strong>
            {bookingPendingInTotal > 0 && (
              <small style={{ color: "#b45309", fontSize: "9px", display: "block" }}>+ {money(bookingPendingInTotal, displayCurrency)} pending approval</small>
            )}
          </div>
          <div>
            <span style={{ color: "#64748b", fontSize: "10px", display: "block" }}>Pengeluaran Vendor:</span>
            <strong style={{ color: bookingOutTotal > bookingInTotal ? "#dc2626" : "#d97706", fontSize: "12px" }}>{money(bookingOutTotal, displayCurrency)}</strong>
          </div>
          <div>
            <span style={{ color: "#64748b", fontSize: "10px", display: "block" }}>Dana Client Tertahan di Akun:</span>
            <strong style={{ color: "#0284c7", fontSize: "12px" }}>{money(danaTertahanClient ?? 0, displayCurrency)}</strong>
            <small style={{ color: "#64748b", fontSize: "9px", display: "block" }}>Pemasukan Approved − Pay Out</small>
          </div>
          {direction === "out" && numAmt > 0 && (
            <div>
              <span style={{ color: "#64748b", fontSize: "10px", display: "block" }}>Sisa Dana Tertahan Nanti:</span>
              <strong style={{ color: isOutExceedingIn ? "#dc2626" : "#2563eb", fontSize: "12px" }}>
                {money(sisaDanaTertahan ?? 0, displayCurrency)}
              </strong>
            </div>
          )}
        </div>
        {direction === "out" && (
          <div style={{ marginTop: "8px", paddingTop: "6px", borderTop: "1px dashed #cbd5e1", fontSize: "10px", color: isOutExceedingIn ? "#dc2626" : "#475569", fontWeight: isOutExceedingIn ? 700 : 500 }}>
            {isOutExceedingIn ? (
              <span>⚠️ Peringatan: {payoutGuard?.reason || `Total pengeluaran (${money(projectedOut, displayCurrency)}) melampaui pemasukan client yang sudah disetujui (${money(bookingInTotal, displayCurrency)})!`}</span>
            ) : (
              <span>✓ Validasi: Pengeluaran ({money(projectedOut, displayCurrency)}) memenuhi batas pemasukan client tervalidasi ({money(bookingInTotal, displayCurrency)}). Sisa dana tertahan: {money(sisaDanaTertahan ?? 0, displayCurrency)}.</span>
            )}
          </div>
        )}
      </div>
    )}
    {effectiveDirection==="out" && method==="Remittance" && (
      <div className="leg-preview">
        <ArrowLeftRight size={14}/>
        <span>
          <strong>
            {isAdminFeeOnly
              ? `Kantor → ${remittanceId ? remitName(data, Number(remittanceId)) : "…"} (Biaya Admin Non-Booking)`
              : `Kantor → ${remittanceId ? remitName(data, Number(remittanceId)) : "…"} → Vendor`}
          </strong>
          <small>
            {isAdminFeeOnly
              ? `IDR ${num(amount) * effectivePayRate ? (num(amount) * effectivePayRate).toLocaleString("id-ID") : "0"} · Dicatat terpisah sebagai biaya admin tanpa menambah tagihan booking/invoice`
              : isAdminFeeWithPayout
                ? `Vendor: IDR ${(num(amount) * effectivePayRate).toLocaleString("id-ID")} + Biaya Admin: IDR ${txAdminFeeBaseIdr.toLocaleString("id-ID")} (Non-Booking)`
                : `IDR ${num(amount)*num(rate)?(num(amount)*num(rate)).toLocaleString("id-ID"):"0"} ⇒ cash ${currency} · auto-sinkron tagihan vendor`}
          </small>
        </span>
      </div>
    )}<div className="form-grid form-bottom"><Field label="Cash / Bank account (Internal COA)"><select required value={accountId} onChange={e=>onAccountChange(e.target.value)}><option value="">Select account</option>{assetAccounts.map(a=><option key={a.id} value={a.id}>{a.name} ({a.code})</option>)}</select></Field><Field label="Attachment (optional)"><input type="file" accept=".pdf,image/png,image/jpeg,image/webp" onChange={e=>setAttachment(e.target.files?.[0]||null)}/></Field><div className="full"><Field label="Notes (optional)"><textarea rows={2} placeholder="Add any additional details..." value={notes} onChange={e=>setNotes(e.target.value)}/></Field></div></div>{error&&<div className="form-error">{error}</div>}<div className="form-submit"><span>{bookingAdminOnly ? "Tercatat sebagai Biaya Admin Booking/Pembayaran (POUT-ADM)." : isRemitAdminFeeOnly ? "Tercatat sebagai Biaya Admin Remittance (Non-Booking)." : "Actual rate is saved & updates booking average contract rate."}</span><button type="submit" data-enter-approve="true" className="btn btn-primary" disabled={saving}>{saving?"Saving...":bookingAdminOnly?"Save Biaya Admin":isRemitAdminFeeOnly?"Save Biaya Admin Remittance":`Save Pay ${effectiveDirection === "in" ? "In" : "Out"}`}<ArrowRight size={16}/></button></div></form>;
}
type HotelRoomRow = {
  id: string;
  roomType: string;
  isCustom: boolean;
  customType: string;
  rooms: string;
  sellRate: string;
  costRate: string;
};

function BookingForm({data,onSaved,defaultService="Visa",packageSeed=null,currentUserRole}:{data:Data;onSaved:(s:string)=>void;defaultService?:ServiceKey;packageSeed?:BookingSeedFromPackage|null;currentUserRole?:VerifiedSessionUser["role"]}) {
  const [service,setService]=useState<ServiceKey>(packageSeed?.service || defaultService);
  const formula = SERVICE_FORMULAS[service];
  const [common,setCommon]=useState({invoiceDate:today(),clientId:"",vendorId:"",description:packageSeed?.description || "",hcnResvNumber:"",contactPersonName:"",contactPersonPhone:"",clientCurrency:packageSeed?.clientCurrency || "SAR",vendorCurrency:packageSeed?.vendorCurrency || "SAR"});
  const [bookingStartDate, setBookingStartDate] = useState<string>(() => today());
  const [bookingEndDate, setBookingEndDate] = useState<string>(() => addDays(today(), packageSeed?.days || 4));
  const [startTime, setStartTime] = useState<string>("14:00");
  const [endTime, setEndTime] = useState<string>("12:00");
  const [startEta, setStartEta] = useState<string>("");
  const [endEtd, setEndEtd] = useState<string>("");
  const [quantities,setQuantities]=useState<Record<string,string>>(() => (packageSeed ? { pax: String(packageSeed.pax), days: String(packageSeed.days), units: "1", rooms: "1", nights: String(packageSeed.days) } : {}) as Record<string, string>);
  const [sellRate,setSellRate]=useState(() => packageSeed && packageSeed.sellRate > 0 ? String(packageSeed.sellRate) : "");
  const [costRate,setCostRate]=useState(() => packageSeed && packageSeed.costRate > 0 ? String(packageSeed.costRate) : "");
  const [visaProduct,setVisaProduct]=useState(""); const [fullGroup,setFullGroup]=useState(""); const [chargeSeat,setChargeSeat]=useState(""); const [hppVisaOnly,setHppVisaOnly]=useState("");
  const serviceFormMeta = useMemo(() => getServiceFormMeta(service), [service]);
  const [paketInfo, setPaketInfo] = useState<InvoicePackageInfoMeta>(() => ({
    boardBasis: "BB",
    packageName: packageSeed?.description || "",
    paxAdult: packageSeed ? String(packageSeed.pax) : "",
    paxChild: "0",
    paxInfant: "0",
  }));
  const [syncToVisaPaketInfo, setSyncToVisaPaketInfo] = useState<boolean>(
    (packageSeed?.service || defaultService) === "Visa"
  );
  const updatePaketInfo = (patch: Partial<InvoicePackageInfoMeta>) =>
    setPaketInfo((prev) => ({ ...prev, ...patch }));

  // Payment Tenor & Manual Kurs Acuan state (all services)
  const [manualExchangeRate, setManualExchangeRate] = useState<string>(() =>
    String(getDefaultManualRate(common.clientCurrency))
  );
  const [tenorType, setTenorType] = useState<PaymentTenorType>("ACTUAL");
  const [customMilestones, setCustomMilestones] = useState<PaymentTenorMilestone[]>([
    { termin: 1, name: "Uang Muka (DP)", percentage: 30, dueDate: common.invoiceDate || today(), amountOriginal: 0, amountBaseIdr: 0 },
    { termin: 2, name: "Termin 2", percentage: 40, dueDate: addDays(common.invoiceDate || today(), 14), amountOriginal: 0, amountBaseIdr: 0 },
    { termin: 3, name: "Pelunasan", percentage: 30, dueDate: addDays(common.invoiceDate || today(), 28), amountOriginal: 0, amountBaseIdr: 0 },
  ]);

  useEffect(() => {
    setManualExchangeRate(String(getDefaultManualRate(common.clientCurrency)));
  }, [common.clientCurrency]);

  // Hotel / Villa fields
  const [hotelPropertyType, setHotelPropertyType] = useState<HotelPropertyType>("Hotel Room");
  const [hotelCity, setHotelCity] = useState<string>("Makkah");
  const [isCustomCity, setIsCustomCity] = useState(false);
  const [customCity, setCustomCity] = useState("");
  const [hotelName, setHotelName] = useState("");
  const [hotelNights, setHotelNights] = useState<string>("4");
  const [hotelRoomRows, setHotelRoomRows] = useState<HotelRoomRow[]>([
    { id: "1", roomType: "Double", isCustom: false, customType: "", rooms: "3", sellRate: "430", costRate: "380" },
    { id: "2", roomType: "Quad", isCustom: false, customType: "", rooms: "4", sellRate: "650", costRate: "580" },
  ]);
  const [villaUnits, setVillaUnits] = useState<string>("1");
  const [villaPax, setVillaPax] = useState<string>("");
  const [villaSellRate, setVillaSellRate] = useState<string>("");
  const [villaCostRate, setVillaCostRate] = useState<string>("");

  // Ticket fields (Airline + Start & End routes + Trip & Seat Class)
  const [ticketAirline, setTicketAirline] = useState("");
  const [ticketRoute, setTicketRoute] = useState("");
  const [ticketStart, setTicketStart] = useState("");
  const [ticketEnd, setTicketEnd] = useState("");
  const [ticketTripType, setTicketTripType] = useState<TripType>("RETURN");
  const [ticketSeatClass, setTicketSeatClass] = useState<SeatClass>("ECONOMY");

  // Haramain (HHR) fields (Route + Trip & Seat Class)
  const [hhrRoute, setHhrRoute] = useState("");
  const [hhrTripType, setHhrTripType] = useState<TripType>("ONE_WAY");
  const [hhrSeatClass, setHhrSeatClass] = useState<SeatClass>("ECONOMY");

  // Vehicle / Armada fields (Start & End routes + Trip & Seat Class)
  const [armadaRoute, setArmadaRoute] = useState("");
  const [armadaStart, setArmadaStart] = useState("");
  const [armadaEnd, setArmadaEnd] = useState("");
  const [armadaTripType, setArmadaTripType] = useState<TripType>("ONE_WAY");
  const [armadaSeatClass, setArmadaSeatClass] = useState<SeatClass>("ECONOMY");

  // LA B2B Composite Package fields
  const [laPackageName, setLaPackageName] = useState("Paket LA B2B Reguler 9 Hari");
  const [laPax, setLaPax] = useState<string>("40");
  const [laDays, setLaDays] = useState<string>("4");
  const [strictAntiDoubleBook, setStrictAntiDoubleBook] = useState(true);
  // Optional integration into a parent LA B2B booking (for non-LA-B2B product components)
  const [laB2bLink, setLaB2bLink] = useState<LaB2bLinkFieldValue>({
    enabled: false,
    parentBookingId: "",
    revenueMode: "INCLUDED_IN_PARENT",
  });

  const createDefaultLaComponents = (paxNum = 40, invDate = today()): LaComponentItem[] => [
    {
      id: "lac-1",
      type: "hotel_makkah",
      name: "Pullman Zamzam Makkah (Quad)",
      quantity: 10,
      unit: "kamar",
      daysOrNights: 4,
      sellRate: 460,
      costRate: 410,
      subtotalSell: 18400,
      subtotalCost: 16400,
      startDate: invDate,
      endDate: addDays(invDate, 4),
      confirmationCode: "PUL-MAK-441",
      roomType: "Quad",
      notes: "10 kamar Quad kapasitas 40 pax",
    },
    {
      id: "lac-2",
      type: "hotel_madinah",
      name: "Frontel Al Harithia Madinah (Quad)",
      quantity: 10,
      unit: "kamar",
      daysOrNights: 4,
      sellRate: 420,
      costRate: 370,
      subtotalSell: 16800,
      subtotalCost: 14800,
      startDate: addDays(invDate, 4),
      endDate: addDays(invDate, 8),
      confirmationCode: "FRO-MED-912",
      roomType: "Quad",
      notes: "10 kamar Quad kapasitas 40 pax",
    },
    {
      id: "lac-3",
      type: "vehicle",
      name: "Bus Armada Eksekutif Mercedes (Full Route)",
      quantity: 1,
      unit: "bus",
      daysOrNights: 8,
      sellRate: 1100,
      costRate: 950,
      subtotalSell: 8800,
      subtotalCost: 7600,
      startDate: invDate,
      endDate: addDays(invDate, 8),
      confirmationCode: "SPJ-BUS-08",
      route: "JED - MAK - MED - JED",
      notes: "Armada 49 seats kapasitas 40 pax",
    },
    {
      id: "lac-4",
      type: "visa",
      name: "Visa Umrah Muassasah Resmi",
      quantity: paxNum,
      unit: "pax",
      daysOrNights: 1,
      sellRate: 185,
      costRate: 165,
      subtotalSell: Number((paxNum * 185).toFixed(2)),
      subtotalCost: Number((paxNum * 165).toFixed(2)),
      startDate: invDate,
      confirmationCode: "VISA-MUAS-26",
    },
    {
      id: "lac-5",
      type: "haramain",
      name: "Kereta Cepat Haramain HHR (Makkah - Madinah)",
      quantity: paxNum,
      unit: "pax",
      daysOrNights: 1,
      sellRate: 140,
      costRate: 125,
      subtotalSell: Number((paxNum * 140).toFixed(2)),
      subtotalCost: Number((paxNum * 125).toFixed(2)),
      startDate: addDays(invDate, 4),
      confirmationCode: "HHR-GRP-40",
      route: "Makkah → Madinah",
    },
    {
      id: "lac-6",
      type: "handling_mutawwif",
      name: "Handling Saudi Airport & Muthawwif Berpengalaman",
      quantity: paxNum,
      unit: "pax",
      daysOrNights: 1,
      sellRate: 45,
      costRate: 35,
      subtotalSell: Number((paxNum * 45).toFixed(2)),
      subtotalCost: Number((paxNum * 35).toFixed(2)),
      startDate: invDate,
      confirmationCode: "HDL-MUT-01",
    },
    {
      id: "lac-7",
      type: "catering",
      name: "Katering Fullboard Masakan Indonesia (3x sehari)",
      quantity: paxNum,
      unit: "pax",
      daysOrNights: 8,
      sellRate: 32,
      costRate: 26,
      subtotalSell: Number((paxNum * 8 * 32).toFixed(2)),
      subtotalCost: Number((paxNum * 8 * 26).toFixed(2)),
      startDate: invDate,
      endDate: addDays(invDate, 8),
      confirmationCode: "CAT-IDN-09",
    },
  ];

  const [laComponents, setLaComponents] = useState<LaComponentItem[]>(() => createDefaultLaComponents(40, today()));
  const [laMode, setLaMode] = useState<LaBookingMode>("COMPONENTS");
  const [laSummaryItems, setLaSummaryItems] = useState<LaSummaryLineItem[]>(() => [
    createDefaultLaSummaryItem({
      productName: "",
      quantity: 1,
      unit: "paket",
      checkIn: today(),
      duration: 9,
    }),
  ]);

  const totalLaPax = Math.max(1, Number(laPax) || 1);
  const totalLaDays = Math.max(1, Number(laDays) || 1);

  // Exact 0-discrepancy math
  const laCalc = useMemo(() => {
    return computeLaComponents(laComponents.map((c) => ({ ...c })), totalLaPax);
  }, [laComponents, totalLaPax]);

  const laSummaryCalc = useMemo(() => {
    return computeLaSummaryItems(laSummaryItems.map((it) => ({ ...it })), totalLaPax);
  }, [laSummaryItems, totalLaPax]);

  // Other custom component fields (canonical DB service key: "LA / City Tour")
  const [otherPackageName, setOtherPackageName] = useState("");
  const [otherPax, setOtherPax] = useState<string>("1");
  const [otherDays, setOtherDays] = useState<string>("4");
  const [otherComponents, setOtherComponents] = useState<LaComponentItem[]>(() => [
    createOtherComponentItem("handling", { defaultPax: 1, defaultDays: 1, startDate: today() }),
  ]);
  const totalOtherPax = Math.max(1, Number(otherPax) || 1);
  const totalOtherDays = Math.max(1, Number(otherDays) || 1);
  const otherCalc = useMemo(() => {
    return computeLaComponents(otherComponents.map((c) => ({ ...c })), totalOtherPax);
  }, [otherComponents, totalOtherPax]);

  // Optional explicit Client-borne Admin Fee toggle (OFF by default; never automatic)
  const canAuthorizeAdminFee = !currentUserRole || ["admin", "finance"].includes(currentUserRole);
  const [adminFeeEnabled, setAdminFeeEnabled] = useState(false);
  const [adjustments, setAdjustments] = useState<BookingAdjustmentItem[]>([]);
  const [adminFeeCurrency, setAdminFeeCurrency] = useState<string>("SAR");
  const [adminFeeCurrencyTouched, setAdminFeeCurrencyTouched] = useState(false);
  const [adminFeeAmount, setAdminFeeAmount] = useState<string>("");
  const [adminFeeRate, setAdminFeeRate] = useState<string>(() => String(getDefaultManualRate("SAR")));
  const [adminFeeCategory, setAdminFeeCategory] = useState<FeeCategory>("ADMIN");
  const [adminFeeAuthRef, setAdminFeeAuthRef] = useState<string>("");
  const [adminFeeEvidenceRef, setAdminFeeEvidenceRef] = useState<string>("");
  const [adminFeeDesc, setAdminFeeDesc] = useState<string>("Biaya Administrasi Terotorisasi Kontrak");

  useEffect(() => {
    if (!adminFeeCurrencyTouched) {
      setAdminFeeCurrency(common.clientCurrency);
      setAdminFeeRate(common.clientCurrency === "IDR" ? "1" : String(getDefaultManualRate(common.clientCurrency)));
    }
  }, [common.clientCurrency, adminFeeCurrencyTouched]);

  // Real-time conflict audit against existing bookings
  const laConflicts = useMemo(() => {
    if (service !== "LA B2B" || laMode === "SUMMARY") return [];
    return detectLaDoubleBookings(laComponents, data.bookings);
  }, [service, laMode, laComponents, data.bookings]);

  const addLaComponent = (type: LaComponentType = "other") => {
    const sDate = common.invoiceDate || today();
    const isHotel = type.startsWith("hotel");
    const isVehicle = type === "vehicle";
    const dOrN = isHotel ? 4 : isVehicle ? 8 : 1;
    const defaultQty = isHotel ? 10 : isVehicle ? 1 : totalLaPax;
    const defaultUnit = isHotel ? "kamar" : isVehicle ? "unit" : "pax";
    const newComp: LaComponentItem = {
      id: `lac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      name: LA_COMPONENT_TYPE_LABELS[type] || "Komponen Baru",
      quantity: defaultQty,
      unit: defaultUnit,
      daysOrNights: dOrN,
      sellRate: 0,
      costRate: 0,
      subtotalSell: 0,
      subtotalCost: 0,
      startDate: sDate,
      endDate: addDays(sDate, dOrN),
      confirmationCode: "",
    };
    setLaComponents(prev => [...prev, newComp]);
  };

  const removeLaComponent = (id: string) => {
    if (laComponents.length <= 1) return;
    setLaComponents(prev => prev.filter(c => c.id !== id));
  };

  const updateLaComponent = (id: string, patch: Partial<LaComponentItem>) => {
    setLaComponents(prev => prev.map(c => {
      if (c.id !== id) return c;
      const updated = { ...c, ...patch };
      const q = Math.max(0, Number(updated.quantity) || 0);
      const d = Number(updated.daysOrNights) > 0 ? Number(updated.daysOrNights) : 1;
      if (patch.daysOrNights !== undefined && updated.startDate) {
        updated.endDate = addDays(updated.startDate, d);
      }
      const s = Math.max(0, Number(updated.sellRate) || 0);
      const cost = Math.max(0, Number(updated.costRate) || 0);
      updated.subtotalSell = Number((q * d * s).toFixed(2));
      updated.subtotalCost = Number((q * d * cost).toFixed(2));
      return updated;
    }));
  };

  const loadStandardLaTemplate = () => {
    const p = Math.max(1, Number(laPax) || 40);
    setLaComponents(createDefaultLaComponents(p, common.invoiceDate || today()));
  };

  const products = data.settings?.visaProducts?.length ? data.settings.visaProducts : ["Visa Group"];
  const isArmada = service === "Visa" && visaProduct === "Visa + Armada";

  useEffect(()=>{ if (service === "Visa") { if (!visaProduct || !products.includes(visaProduct)) setVisaProduct(products[0]); } }, [service]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{ if (isArmada) { if (!fullGroup) setFullGroup(String(data.settings?.fullGroup ?? 35)); if (!chargeSeat) setChargeSeat(String(data.settings?.chargeSeat ?? 25)); if (!hppVisaOnly) setHppVisaOnly(String(data.settings?.hppVisaOnly ?? 133)); } }, [isArmada]); // eslint-disable-line react-hooks/exhaustive-deps
  const [error,setError]=useState(""); const [saving,setSaving]=useState(false);
  useEffect(()=>{
    const syncedDur = String(computeDurationDays(bookingStartDate, bookingEndDate, 1));
    setQuantities(Object.fromEntries(SERVICE_FORMULAS[service].quantityFields.map(f=>[f.key, (f.key === "days" || f.key === "nights") ? syncedDur : ""])));
    setHotelNights(syncedDur);
    setLaDays(syncedDur);
    setOtherDays(syncedDur);
    setSellRate("");
    setCostRate("");
  }, [service]); // eslint-disable-line react-hooks/exhaustive-deps
  const updateCommon=(key:string,value:string)=>setCommon(f=>({...f,[key]:value}));

  const activeCity = isCustomCity ? customCity.trim() || "Kota Lainnya" : hotelCity;
  const isVillaMode = service === "Hotel" && hotelPropertyType === "Villa";

  const addRoomRow = (type: string = "Double") => {
    const isSuites = type === "Suites";
    const isKnown = (HOTEL_ROOM_TYPES as readonly string[]).includes(type) && !isSuites;
    setHotelRoomRows(prev => [
      ...prev,
      {
        id: String(Date.now() + Math.random()),
        roomType: isSuites ? "Suites" : isKnown ? type : "Suites",
        isCustom: !isKnown,
        customType: isSuites || isKnown ? "" : type,
        rooms: "1",
        sellRate: "",
        costRate: "",
      },
    ]);
  };

  const removeRoomRow = (id: string) => {
    if (hotelRoomRows.length <= 1) return;
    setHotelRoomRows(prev => prev.filter(r => r.id !== id));
  };

  const updateRoomRow = (id: string, patch: Partial<HotelRoomRow>) => {
    setHotelRoomRows(prev => prev.map(r => r.id === id ? { ...r, ...patch } : r));
  };

  const nightsNum = Math.max(1, Number(hotelNights) || 1);
  const villaUnitsNum = Math.max(1, Math.floor(Number(villaUnits) || 1));
  const maxVillaPaxAllowed = villaUnitsNum * VILLA_MAX_PAX_PER_UNIT;
  const villaPaxNum = villaPax.trim() ? Math.floor(Number(villaPax) || 0) : 0;
  const villaPaxInvalid =
    isVillaMode &&
    villaPax.trim() !== "" &&
    (!Number.isFinite(Number(villaPax)) || villaPaxNum < 1 || villaPaxNum > maxVillaPaxAllowed);

  const totalHotelRooms = isVillaMode
    ? villaUnitsNum
    : hotelRoomRows.reduce((sum, r) => sum + (Number(r.rooms) || 0), 0);
  const totalHotelSell = isVillaMode
    ? villaUnitsNum * nightsNum * (Number(villaSellRate) || 0)
    : hotelRoomRows.reduce((sum, r) => sum + (Number(r.rooms) || 0) * nightsNum * (Number(r.sellRate) || 0), 0);
  const totalHotelHpp = isVillaMode
    ? villaUnitsNum * nightsNum * (Number(villaCostRate) || 0)
    : hotelRoomRows.reduce((sum, r) => sum + (Number(r.rooms) || 0) * nightsNum * (Number(r.costRate) || 0), 0);

  const roomSummaryText = isVillaMode
    ? `${villaUnitsNum} Unit${villaPaxNum > 0 ? ` (${villaPaxNum} Pax · Max ${maxVillaPaxAllowed} Pax)` : ` (Max ${maxVillaPaxAllowed} Pax)`}${villaSellRate ? ` rate ${common.clientCurrency} ${villaSellRate}` : ""}`
    : hotelRoomRows
        .filter(r => (Number(r.rooms) || 0) > 0)
        .map(r => {
          const type = r.roomType === "Suites" || r.isCustom ? (r.customType.trim() || "Suites") : r.roomType;
          return `${r.rooms} ${type}${r.sellRate ? ` rate ${common.clientCurrency} ${r.sellRate}` : ""}`;
        })
        .join(" / ");

  // Auto-suggest description when service specific attributes change
  useEffect(() => {
    const isAutoDesc =
      !common.description ||
      ["Hotel", "Villa", "Tiket", "Armada", "Paket LA", "Other:"].some((p) => common.description.startsWith(p));
    if (service === "Hotel") {
      const prefix = isVillaMode ? "Villa" : "Hotel";
      const parts = [
        hotelName ? `${prefix} ${hotelName}` : prefix,
        activeCity ? `(${activeCity})` : "",
        roomSummaryText ? `· ${roomSummaryText}` : "",
        hotelNights ? `(${hotelNights} malam)` : "",
      ].filter(Boolean);
      const desc = parts.join(" ");
      if (isAutoDesc) {
        setCommon(c => ({ ...c, description: desc }));
      }
    } else if (service === "Ticket") {
      const meta = [formatTripTypeLabel(ticketTripType), formatSeatClassLabel(ticketSeatClass)].filter(Boolean).join(" · ");
      const desc = `Tiket Pesawat${ticketRoute ? ` ${ticketRoute}` : ""}${meta ? ` (${meta})` : ""}`;
      if (isAutoDesc) {
        setCommon(c => ({ ...c, description: desc }));
      }
    } else if (service === "Haramain") {
      const meta = [formatTripTypeLabel(hhrTripType), formatSeatClassLabel(hhrSeatClass)].filter(Boolean).join(" · ");
      const desc = `Kereta Cepat HHR${hhrRoute ? ` ${hhrRoute}` : ""}${meta ? ` (${meta})` : ""}`;
      if (isAutoDesc) {
        setCommon(c => ({ ...c, description: desc }));
      }
    } else if (service === "Vehicle") {
      const meta = [formatTripTypeLabel(armadaTripType), formatSeatClassLabel(armadaSeatClass)].filter(Boolean).join(" · ");
      const desc = `${armadaRoute ? `Armada / Sewa: ${armadaRoute}` : "Armada / Sewa Kendaraan"}${meta ? ` (${meta})` : ""}`;
      if (isAutoDesc) {
        setCommon(c => ({ ...c, description: desc }));
      }
    } else if (service === "LA B2B") {
      const desc =
        laMode === "SUMMARY"
          ? `${laPackageName.trim() || laSummaryItems[0]?.productName?.trim() || "Paket LA B2B"} (${laSummaryItems.length} Item)`
          : `${laPackageName.trim() || "Paket LA B2B"} (${totalLaPax} Pax / ${totalLaDays} Hari)`;
      if (isAutoDesc) {
        setCommon(c => ({ ...c, description: desc }));
      }
    } else if (service === "LA / City Tour") {
      const names = otherComponents.map((c) => c.name.trim()).filter(Boolean);
      const summary =
        otherPackageName.trim() ||
        (names.length > 0
          ? `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` (+${names.length - 3})` : ""}`
          : "Komponen Kustom");
      const desc = `Other: ${summary}`;
      if (isAutoDesc) {
        setCommon(c => ({ ...c, description: desc }));
      }
    }
  }, [service, isVillaMode, hotelName, activeCity, roomSummaryText, hotelNights, ticketRoute, ticketTripType, ticketSeatClass, hhrRoute, hhrTripType, hhrSeatClass, armadaRoute, armadaTripType, armadaSeatClass, laPackageName, laMode, laSummaryItems, totalLaPax, totalLaDays, otherPackageName, otherComponents]); // eslint-disable-line react-hooks/exhaustive-deps

  const qNumbers = Object.fromEntries(formula.quantityFields.map(f=>[f.key, Number(quantities[f.key])||0]));
  const computed = formula.compute(qNumbers, Number(sellRate)||0, Number(costRate)||0);
  const baseTotalSell = service === "Hotel" ? totalHotelSell : service === "LA B2B" ? (laMode === "SUMMARY" ? laSummaryCalc.totalSell : laCalc.totalSell) : service === "LA / City Tour" ? otherCalc.totalSell : computed.sell;
  const baseTotalHpp = service === "Hotel" ? totalHotelHpp : service === "LA B2B" ? (laMode === "SUMMARY" ? laSummaryCalc.totalHpp : laCalc.totalHpp) : service === "LA / City Tour" ? otherCalc.totalHpp : computed.hpp;
  const adjTotals = useMemo(() => computeBookingAdjustments(adjustments), [adjustments]);
  const activeTotalSell = Math.round((baseTotalSell + adjTotals.netSell) * 100) / 100;
  const activeTotalHpp = Math.round((baseTotalHpp + adjTotals.netHpp) * 100) / 100;

  const durationMeta = useMemo(
    () =>
      computeDateTimeDuration({
        startDate: bookingStartDate,
        endDate: bookingEndDate,
        startTime,
        endTime,
        fallbackDays: 1,
      }),
    [bookingStartDate, bookingEndDate, startTime, endTime]
  );
  const durationDays = durationMeta.days;

  const handleBookingRangeChange = (
    nextStart: string,
    nextEnd: string,
    nextStartTime = startTime,
    nextEndTime = endTime
  ) => {
    const safeStart = nextStart || today();
    const clampedEnd = nextEnd && nextEnd >= safeStart ? nextEnd : safeStart;
    setBookingStartDate(safeStart);
    setBookingEndDate(clampedEnd);
    setStartTime(nextStartTime);
    setEndTime(nextEndTime);
    const dur = computeDateTimeDuration({
      startDate: safeStart,
      endDate: clampedEnd,
      startTime: nextStartTime,
      endTime: nextEndTime,
      fallbackDays: 1,
    });
    const nextDurStr = String(dur.days);
    setHotelNights(nextDurStr);
    setLaDays(nextDurStr);
    setOtherDays(nextDurStr);
    if (SERVICE_FORMULAS[service].quantityFields.some((f) => f.key === "days" || f.key === "nights")) {
      setQuantities((q) => {
        const updated = { ...q };
        if ("days" in updated) updated.days = nextDurStr;
        if ("nights" in updated) updated.nights = nextDurStr;
        return updated;
      });
    }
  };

  const submit=async(e:FormEvent)=>{
    e.preventDefault();setSaving(true);setError("");
    try{
      if (!bookingStartDate || !bookingEndDate) {
        throw new Error("Tanggal mulai dan selesai (Date Range) wajib diisi.");
      }
      if (bookingEndDate < bookingStartDate) {
        throw new Error("Tanggal selesai (End Date) harus sama atau setelah Tanggal mulai (Start Date).");
      }
      const normStartTime = normalizeTimeHHmm(startTime);
      const normEndTime = normalizeTimeHHmm(endTime);
      const resolvedStartEta = serviceFormMeta.showEtaEtdFields
        ? startEta.trim() ||
          (service === "Ticket" ? ticketStart.trim() : service === "Vehicle" ? armadaStart.trim() : "") ||
          normStartTime
        : "";
      const resolvedEndEtd = serviceFormMeta.showEtaEtdFields
        ? endEtd.trim() ||
          (service === "Ticket" ? ticketEnd.trim() : service === "Vehicle" ? armadaEnd.trim() : "") ||
          normEndTime
        : "";

      const payload:Record<string,unknown>={
        ...common,
        service,
        quantities:qNumbers,
        sellRate,
        costRate,
        startDate: bookingStartDate,
        endDate: bookingEndDate,
        startTime: normStartTime,
        endTime: normEndTime,
        startEta: resolvedStartEta,
        endEtd: resolvedEndEtd,
        adjustments: adjustments.filter((a) => a.description.trim() || (Number(a.unitPrice) || 0) > 0),
      };
      if(service==="Visa"){
        payload.visaProduct=visaProduct;
        if(isArmada){
          payload.fullGroup=Number(fullGroup)||0;
          payload.chargeSeat=Number(chargeSeat)||0;
          payload.hppVisaOnly=Number(hppVisaOnly)||0;
        }
      } else if (service === "Hotel") {
        if (isCustomCity && !customCity.trim()) {
          throw new Error("Kota Lainnya (Manual Fill) wajib diisi.");
        }
        payload.hotelPropertyType = hotelPropertyType;
        payload.hotelName = hotelName.trim();
        payload.hotelCity = activeCity;
        if (hotelPropertyType === "Villa") {
          if (villaPaxInvalid) {
            throw new Error(`Kapasitas Villa harus 1–${maxVillaPaxAllowed} pax (maksimal ${VILLA_MAX_PAX_PER_UNIT} pax per unit).`);
          }
          const cleanVillaItems = [{
            roomType: "Unit",
            rooms: villaUnitsNum,
            sellRate: Number(villaSellRate) || 0,
            costRate: Number(villaCostRate) || 0,
            nights: nightsNum,
          }];
          if (villaPaxNum > 0) {
            payload.villaPax = villaPaxNum;
          }
          payload.roomTypes = ["Unit"];
          payload.multiRoomType = `${villaUnitsNum} Unit (Max ${maxVillaPaxAllowed} Pax)`;
          payload.hotelRoomItems = cleanVillaItems;
          payload.quantities = { rooms: villaUnitsNum, nights: nightsNum };
          payload.sellRate = Number(villaSellRate) || 0;
          payload.costRate = Number(villaCostRate) || 0;
        } else {
          const cleanRoomItems = hotelRoomRows
            .filter(r => (Number(r.rooms) || 0) > 0)
            .map(r => ({
              roomType: (r.roomType === "Suites" || r.isCustom) ? (r.customType.trim() || "Suites") : r.roomType,
              rooms: Number(r.rooms) || 0,
              sellRate: Number(r.sellRate) || 0,
              costRate: Number(r.costRate) || 0,
              nights: nightsNum,
            }));

          if (cleanRoomItems.length === 0) {
            throw new Error("Tambahkan minimal 1 tipe kamar dengan jumlah kamar lebih dari 0.");
          }

          payload.roomTypes = Array.from(new Set(cleanRoomItems.map(i => i.roomType)));
          payload.multiRoomType = roomSummaryText;
          payload.hotelRoomItems = cleanRoomItems;
          payload.quantities = { rooms: totalHotelRooms, nights: nightsNum };
          payload.sellRate = totalHotelRooms > 0 && nightsNum > 0 ? (totalHotelSell / (totalHotelRooms * nightsNum)) : 0;
          payload.costRate = totalHotelRooms > 0 && nightsNum > 0 ? (totalHotelHpp / (totalHotelRooms * nightsNum)) : 0;
        }
      } else if (service === "Ticket") {
        payload.route = ticketRoute.trim();
        if (ticketAirline.trim()) payload.airline = ticketAirline.trim();
        payload.tripType = ticketTripType;
        payload.seatClass = ticketSeatClass;
      } else if (service === "Haramain") {
        if (hhrRoute.trim()) payload.route = hhrRoute.trim();
        payload.tripType = hhrTripType;
        payload.seatClass = hhrSeatClass;
      } else if (service === "Vehicle") {
        payload.armadaRoute = armadaRoute.trim();
        payload.tripType = armadaTripType;
        payload.seatClass = armadaSeatClass;
      } else if (service === "LA B2B") {
        if (laMode === "SUMMARY") {
          if (laSummaryItems.length === 0) {
            throw new Error("Tambahkan minimal 1 item produk pada booking LA B2B tanpa rincian.");
          }
          for (const it of laSummaryItems) {
            if (!it.productName.trim()) {
              throw new Error("Setiap item LA B2B wajib memiliki nama Item Produk.");
            }
            if (!Number.isFinite(Number(it.quantity)) || Number(it.quantity) <= 0) {
              throw new Error(`Qty untuk "${it.productName.trim()}" harus lebih besar dari 0.`);
            }
            if (it.checkIn && it.checkOut && it.checkOut < it.checkIn) {
              throw new Error(`Tanggal Check Out untuk "${it.productName.trim()}" tidak boleh lebih awal dari Check in.`);
            }
          }
          payload.laMode = "SUMMARY";
          payload.hideComponentBreakdown = true;
          payload.packageName = laPackageName.trim() || laSummaryItems[0]?.productName?.trim() || "Paket LA B2B";
          payload.quantities = {
            pax: Math.max(1, Number(laPax) || Math.round(laSummaryCalc.totalQty) || 1),
            days: Math.max(1, laSummaryCalc.maxDuration || totalLaDays),
          };
          payload.sellRate = laSummaryCalc.sellPerPax;
          payload.costRate = laSummaryCalc.hppPerPax;
          payload.laSummaryItems = laSummaryItems;
          if (!payload.startDate && laSummaryCalc.minCheckIn) payload.startDate = laSummaryCalc.minCheckIn;
          if (!payload.endDate && laSummaryCalc.maxCheckOut) payload.endDate = laSummaryCalc.maxCheckOut;
        } else {
          if (laComponents.length === 0) {
            throw new Error("Tambahkan minimal 1 komponen pada paket LA B2B.");
          }
          if (strictAntiDoubleBook && laConflicts.length > 0) {
            throw new Error(`Ditemukan ${laConflicts.length} potensi double booking: ${laConflicts[0].message}`);
          }
          payload.laMode = "COMPONENTS";
          payload.hideComponentBreakdown = false;
          payload.packageName = laPackageName.trim() || "Paket LA B2B";
          payload.quantities = { pax: totalLaPax, days: totalLaDays };
          payload.sellRate = laCalc.sellPerPax;
          payload.costRate = laCalc.hppPerPax;
          payload.laComponents = laComponents;
          payload.strictAntiDoubleBook = strictAntiDoubleBook;
        }
      } else if (service === "LA / City Tour") {
        if (otherComponents.length === 0) {
          throw new Error("Tambahkan minimal 1 komponen produk pada layanan Other.");
        }
        for (const comp of otherComponents) {
          if (!comp.name.trim()) {
            throw new Error("Setiap komponen produk Other wajib memiliki nama item.");
          }
          if (!Number.isFinite(Number(comp.quantity)) || Number(comp.quantity) <= 0) {
            throw new Error(`Qty untuk "${comp.name.trim()}" harus lebih besar dari 0.`);
          }
        }
        if (otherPackageName.trim()) {
          payload.packageName = otherPackageName.trim();
        }
        payload.quantities = { pax: totalOtherPax, days: totalOtherDays };
        payload.sellRate = otherCalc.sellPerPax;
        payload.costRate = otherCalc.hppPerPax;
        payload.laComponents = otherComponents.map((c) => ({ ...c, unit: c.unit.trim() || "unit" }));
      }

      if (service !== "LA B2B" && laB2bLink.enabled) {
        if (!laB2bLink.parentBookingId) {
          throw new Error("Pilih booking induk LA B2B terlebih dahulu untuk mengaktifkan integrasi.");
        }
        payload.isPartOfLaB2b = true;
        payload.laB2bParentBookingId = Number(laB2bLink.parentBookingId);
        payload.laB2bRevenueMode = laB2bLink.revenueMode;
      }

      const currentTotalSell = activeTotalSell;
      const rateNum = Math.max(0.0001, Number(manualExchangeRate) || getDefaultManualRate(common.clientCurrency));
      const scheduledTenor = computeTenorSchedule({
        totalOriginal: currentTotalSell,
        currency: common.clientCurrency,
        manualExchangeRate: rateNum,
        type: tenorType,
        startDate: common.invoiceDate || today(),
        customMilestones: tenorType === "custom" ? customMilestones : undefined,
      });

      payload.manualExchangeRate = rateNum;
      payload.paymentTenor = scheduledTenor;

      if (adminFeeEnabled) {
        if (!canAuthorizeAdminFee) {
          throw new Error("Hanya role admin atau finance yang dapat mengotorisasi biaya admin Client saat membuat booking.");
        }
        const parsedFeeAmt = Number(adminFeeAmount);
        const parsedFeeRate = adminFeeCurrency === "IDR" ? 1 : Number(adminFeeRate);
        if (!Number.isFinite(parsedFeeAmt) || parsedFeeAmt <= 0) {
          throw new Error("Nominal biaya admin harus lebih besar dari 0.");
        }
        if (!Number.isFinite(parsedFeeRate) || parsedFeeRate <= 0) {
          throw new Error("Kurs biaya admin ke IDR harus lebih besar dari 0.");
        }
        if (!adminFeeAuthRef.trim()) {
          throw new Error("Nomor Otorisasi Kontraktual Client wajib diisi saat toggle biaya admin aktif.");
        }
        if (!adminFeeEvidenceRef.trim()) {
          throw new Error("Referensi bukti pendukung biaya admin wajib diisi saat toggle biaya admin aktif.");
        }
        payload.adminFee = {
          enabled: true,
          bearer: "CLIENT",
          currency: adminFeeCurrency,
          amount: parsedFeeAmt,
          rateToIdr: parsedFeeRate,
          category: adminFeeCategory,
          description: adminFeeDesc.trim() || "Biaya Administrasi Terotorisasi Kontrak",
          authorizationRef: adminFeeAuthRef.trim(),
          evidenceRef: adminFeeEvidenceRef.trim(),
        };
      }

      const r=await apiFetch("/api/bookings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const j=await r.json();if(!r.ok)throw new Error(j.error);
      const createdBookingRef = String(j.booking?.reference || common.hcnResvNumber || `BK-${Date.now()}`);
      const enrichedMeta: InvoicePackageInfoMeta = {
        ...paketInfo,
        packageName:
          paketInfo.packageName?.trim() ||
          (service === "LA B2B" ? laPackageName.trim() : "") ||
          common.description.trim(),
        tourCode: common.hcnResvNumber.trim() || paketInfo.tourCode,
        pnrCode: (service === "Ticket" || service === "Haramain") ? (common.hcnResvNumber.trim() || paketInfo.pnrCode) : paketInfo.pnrCode,
        airlineOrVehicle:
          service === "Ticket"
            ? ticketAirline.trim()
            : service === "Haramain"
            ? "Haramain HHR"
            : service === "Vehicle"
            ? paketInfo.airlineOrVehicle
            : paketInfo.airlineOrVehicle,
        seatClass:
          service === "Ticket"
            ? ticketSeatClass
            : service === "Haramain"
            ? hhrSeatClass
            : service === "Vehicle"
            ? armadaSeatClass
            : paketInfo.seatClass,
        tripType:
          service === "Ticket"
            ? ticketTripType
            : service === "Haramain"
            ? hhrTripType
            : service === "Vehicle"
            ? armadaTripType
            : paketInfo.tripType,
        route:
          service === "Ticket"
            ? ticketRoute.trim()
            : service === "Haramain"
            ? hhrRoute.trim()
            : service === "Vehicle"
            ? armadaRoute.trim()
            : paketInfo.route,
        hotelCity: service === "Hotel" ? activeCity : paketInfo.hotelCity,
        hotelSummary:
          service === "Hotel"
            ? [hotelName.trim(), hotelPropertyType === "Villa" ? `${villaUnitsNum} Unit` : roomSummaryText].filter(Boolean).join(" · ")
            : paketInfo.hotelSummary,
        visaProduct: service === "Visa" ? visaProduct : paketInfo.visaProduct,
        pickupLocation: service === "Vehicle" ? resolvedStartEta : paketInfo.pickupLocation,
        dropoffLocation: service === "Vehicle" ? resolvedEndEtd : paketInfo.dropoffLocation,
        flightDepart: paketInfo.flightDepart?.trim() || (serviceFormMeta.showEtaEtdFields ? resolvedStartEta : ""),
        flightReturn: paketInfo.flightReturn?.trim() || (serviceFormMeta.showEtaEtdFields ? resolvedEndEtd : ""),
        paxAdult:
          paketInfo.paxAdult?.trim() ||
          String(service === "LA B2B" ? totalLaPax : qNumbers.pax || 0),
        tourLeaderName: paketInfo.tourLeaderName?.trim() || common.contactPersonName.trim(),
      };
      saveBookingPaketInfoCache(createdBookingRef, enrichedMeta);
      if (j.booking?.id) {
        saveBookingPaketInfoCache(j.booking.id, enrichedMeta);
      }

      let visaSyncNote = "";
      if (serviceFormMeta.supportsVisaPaketSync && syncToVisaPaketInfo) {
        const synced = upsertVisaPackageFromBooking({
          bookingRef: createdBookingRef,
          service,
          packageName: enrichedMeta.packageName || common.description.trim(),
          startDate: bookingStartDate,
          endDate: bookingEndDate,
          paxAdult: Math.max(1, Number(enrichedMeta.paxAdult) || Number(qNumbers.pax) || 1),
          paxChild: Number(enrichedMeta.paxChild) || 0,
          paxInfant: Number(enrichedMeta.paxInfant) || 0,
          visaProvider: enrichedMeta.visaProvider || "",
          tourLeaderName: enrichedMeta.tourLeaderName || common.contactPersonName.trim(),
          tourLeaderPhone: common.contactPersonPhone.trim(),
          muthawwifName: enrichedMeta.muthawwifName || "",
          hotelMakkah: enrichedMeta.hotelMakkah || "",
          hotelMadinah: enrichedMeta.hotelMadinah || "",
          flightDepart: enrichedMeta.flightDepart || "",
          flightReturn: enrichedMeta.flightReturn || "",
          departureAirport: enrichedMeta.departureAirport || "",
          notes: `Auto-sync dari Booking ${createdBookingRef} (${service}).`,
        });
        if (synced.ok) {
          visaSyncNote = synced.isNew
            ? " · Paket Info disinkronkan ke Modul Visa"
            : " · Paket Info Modul Visa diperbarui";
        }
      }

      const feeNum = j.adminFee?.feeEntry?.feeNumber;
      onSaved(
        `Booking created successfully${feeNum ? ` (Biaya Admin ${feeNum} terposting ke Fee Ledger)` : ""}${visaSyncNote}.`
      );
    }catch(err){setError(err instanceof Error?err.message:"Could not save booking.");}
    finally{setSaving(false);}
  };

  return <form className="payment-form" onSubmit={submit}>
    <div className="form-grid">
      <Field label="Invoice date"><input required type="date" value={common.invoiceDate} onChange={e=>updateCommon("invoiceDate",e.target.value)}/></Field>
      <Field label="Service"><select value={service} onChange={e=>{const next = e.target.value as ServiceKey; setService(next); if (next === "Visa") setSyncToVisaPaketInfo(true);}}>{SERVICE_KEYS.map(s=><option key={s} value={s}>{getServiceDisplayLabel(s)}</option>)}</select></Field>
      {service === "Visa" && <Field label="Jenis Produk Visa"><select value={visaProduct} onChange={e=>setVisaProduct(e.target.value)}>{products.map(x=><option key={x}>{x}</option>)}</select></Field>}
      <Field label="Client / Agent"><select required value={common.clientId} onChange={e=>updateCommon("clientId",e.target.value)}><option value="">Select client</option>{data.parties.filter(p=>p.kind==="client").map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Vendor / Supplier"><select required value={common.vendorId} onChange={e=>updateCommon("vendorId",e.target.value)}><option value="">Select vendor</option>{data.parties.filter(p=>p.kind==="vendor").map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <div className="full"><Field label={serviceFormMeta.descriptionLabel}><input required placeholder={serviceFormMeta.descriptionPlaceholder} value={common.description} onChange={e=>updateCommon("description",e.target.value)}/></Field></div>
      <Field label={serviceFormMeta.refLabel} hint={serviceFormMeta.refHint}><input type="text" maxLength={120} placeholder={serviceFormMeta.refPlaceholder} value={common.hcnResvNumber} onChange={e=>updateCommon("hcnResvNumber",e.target.value)}/></Field>
      <Field label="Nama Contact Person Voucher (Opsional)" hint="Tampil pada Voucher Reservasi (default mengikuti PIC Client)"><input type="text" maxLength={120} placeholder="cth: Ustadz Ahmad Fauzi / PIC Lapangan" value={common.contactPersonName} onChange={e=>updateCommon("contactPersonName",e.target.value)}/></Field>
      <Field label="No. Telp / WA Contact Person (Opsional)" hint="Nomor HP/WA PIC check-in pada Voucher Reservasi"><input type="text" maxLength={80} placeholder="cth: +62 812-3456-7890" value={common.contactPersonPhone} onChange={e=>updateCommon("contactPersonPhone",e.target.value)}/></Field>
      <Field label="Client currency (Sell)"><select value={common.clientCurrency} onChange={e=>updateCommon("clientCurrency",e.target.value)}><option>SAR</option><option>USD</option><option>IDR</option></select></Field>
      <Field label="Vendor currency (HPP)"><select value={common.vendorCurrency} onChange={e=>updateCommon("vendorCurrency",e.target.value)}><option>SAR</option><option>USD</option><option>IDR</option></select></Field>
    </div>

    {/* WORKFLOW SUMMARY STRIP */}
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "8px",
        margin: "12px 0 4px",
        padding: "9px 12px",
        background: "#0F172A",
        color: "#F8FAFC",
        borderRadius: "8px",
        fontSize: "11px",
      }}
    >
      <div style={{ minWidth: "200px", flex: 1 }}>
        <strong style={{ color: "#F97316", marginRight: "6px" }}>
          {serviceFormMeta.displayBadge.toUpperCase()}
        </strong>
        <span style={{ color: "#CBD5E1" }}>{serviceFormMeta.workflowSummary}</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
        <span style={{ fontSize: "9.5px", fontWeight: 700, padding: "2px 7px", borderRadius: "4px", background: "#F97316", color: "#FFFFFF" }}>
          INVOICE: {serviceFormMeta.invoiceCategory}
        </span>
        {serviceFormMeta.workflowDocs.slice(1).map((docLabel) => (
          <span
            key={docLabel}
            style={{
              fontSize: "9.5px",
              fontWeight: 600,
              padding: "2px 7px",
              borderRadius: "4px",
              background: "rgba(255,255,255,0.12)",
              color: "#E2E8F0",
            }}
          >
            {docLabel}
          </span>
        ))}
      </div>
    </div>

    {service !== "LA B2B" && (
      <div style={{ margin: "12px 0" }}>
        <LaB2bLinkField
          value={laB2bLink}
          currentClientId={common.clientId}
          currentTotalSell={activeTotalSell}
          allBookings={data.bookings}
          partyName={(id) => data.parties.find((p) => p.id === id)?.name || "—"}
          onChange={(next, parent) => {
            setLaB2bLink(next);
            if (next.enabled && parent) {
              if (parent.clientId && !common.clientId) {
                updateCommon("clientId", String(parent.clientId));
              }
              if (parent.clientCurrency && !sellRate) {
                updateCommon("clientCurrency", parent.clientCurrency);
              }
              if (next.revenueMode === "INCLUDED_IN_PARENT" && !sellRate) {
                setSellRate("0");
              }
            }
          }}
          onSetZeroSell={() => {
            setSellRate("0");
            if (service === "Hotel") {
              setVillaSellRate("0");
              setHotelRoomRows((prev) => prev.map((r) => ({ ...r, sellRate: "0" })));
            }
            if (service === "LA / City Tour") {
              setOtherComponents((prev) => prev.map((c) => ({ ...c, sellRate: 0, subtotalSell: 0 })));
            }
          }}
          compact
        />
      </div>
    )}

    <div className="form-divider">
      <span>{serviceFormMeta.scheduleSectionTitle}</span>
    </div>
    <div
      style={{
        background: "#F8FAFC",
        border: "1px solid #CBD5E1",
        borderRadius: "10px",
        padding: "12px 14px",
        marginBottom: "14px",
      }}
    >
      <div className="form-grid" style={{ gap: "10px 12px" }}>
        <Field label={serviceFormMeta.startDateLabel} hint={serviceFormMeta.startDateHint}>
          <input
            required
            type="date"
            aria-label={serviceFormMeta.startDateLabel}
            value={bookingStartDate}
            onChange={(e) => handleBookingRangeChange(e.target.value, bookingEndDate)}
          />
        </Field>
        <Field label={serviceFormMeta.startTimeLabel} hint={serviceFormMeta.startTimeHint}>
          <input
            type="time"
            aria-label={serviceFormMeta.startTimeLabel}
            value={startTime}
            onChange={(e) => handleBookingRangeChange(bookingStartDate, bookingEndDate, e.target.value, endTime)}
          />
        </Field>
        <Field label={serviceFormMeta.endDateLabel} hint={`${serviceFormMeta.endDateHintPrefix}: ${durationMeta.label}`}>
          <input
            required
            type="date"
            aria-label={serviceFormMeta.endDateLabel}
            min={bookingStartDate}
            value={bookingEndDate}
            onChange={(e) => handleBookingRangeChange(bookingStartDate, e.target.value)}
          />
        </Field>
        <Field label={serviceFormMeta.endTimeLabel} hint={serviceFormMeta.endTimeHint}>
          <input
            type="time"
            aria-label={serviceFormMeta.endTimeLabel}
            value={endTime}
            onChange={(e) => handleBookingRangeChange(bookingStartDate, bookingEndDate, startTime, e.target.value)}
          />
        </Field>
      </div>

      {serviceFormMeta.showEtaEtdFields && (
        <div className="form-grid" style={{ gap: "10px 12px", marginTop: "14px", paddingTop: "12px", borderTop: "1px solid #E2E8F0" }}>
          <Field label={serviceFormMeta.startEtaLabel} hint={serviceFormMeta.startEtaHint}>
            <input
              type="text"
              aria-label={serviceFormMeta.startEtaLabel}
              placeholder={serviceFormMeta.startEtaPlaceholder}
              value={startEta}
              onChange={(e) => setStartEta(e.target.value)}
            />
          </Field>
          <Field label={serviceFormMeta.endEtdLabel} hint={serviceFormMeta.endEtdHint}>
            <input
              type="text"
              aria-label={serviceFormMeta.endEtdLabel}
              placeholder={serviceFormMeta.endEtdPlaceholder}
              value={endEtd}
              onChange={(e) => setEndEtd(e.target.value)}
            />
          </Field>
        </div>
      )}

      {/* SERVICE-SPECIFIC PAKET INFO BLOCK */}
      {service === "Hotel" && (
        <div className="form-grid" style={{ gap: "10px 12px", marginTop: "14px", paddingTop: "12px", borderTop: "1px solid #E2E8F0" }}>
          <Field label="Board Basis (Paket Makan)" hint="Otomatis masuk ke Invoice Modern A4 & CL Hotel">
            <select
              value={paketInfo.boardBasis || "BB"}
              onChange={(e) => updatePaketInfo({ boardBasis: e.target.value })}
            >
              {BOARD_BASIS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Catatan Akomodasi / Request Kamar" hint="cth: Non-smoking, Connecting, View Haram">
            <input
              type="text"
              placeholder="Request khusus tamu / rombongan"
              value={paketInfo.packageName || ""}
              onChange={(e) => updatePaketInfo({ packageName: e.target.value })}
            />
          </Field>
        </div>
      )}

      {service === "Vehicle" && (
        <div className="form-grid" style={{ gap: "10px 12px", marginTop: "14px", paddingTop: "12px", borderTop: "1px solid #E2E8F0" }}>
          <Field label="Jenis Armada / Kapasitas" hint="Tampil pada Invoice Modern A4 & Voucher Transport">
            <input
              type="text"
              placeholder="cth: Bus Mercedes Travego 49 Seat / Hiace"
              value={paketInfo.airlineOrVehicle || ""}
              onChange={(e) => updatePaketInfo({ airlineOrVehicle: e.target.value })}
            />
          </Field>
          <Field label="Ref Driver / No. Polisi / SPK" hint="Opsional — diisi jika armada sudah di-assign">
            <input
              type="text"
              placeholder="cth: Driver Abu Ahmad · SPK-08"
              value={paketInfo.driverRef || ""}
              onChange={(e) => updatePaketInfo({ driverRef: e.target.value })}
            />
          </Field>
        </div>
      )}

      {(service === "Visa" || service === "LA B2B") && (
        <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid #E2E8F0" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "10px" }}>
            <strong style={{ fontSize: "11px", color: "#0F172A", letterSpacing: "0.06em" }}>
              {serviceFormMeta.paketSectionTitle}
            </strong>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11px", fontWeight: 700, color: "#C2410C", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={syncToVisaPaketInfo}
                onChange={(e) => setSyncToVisaPaketInfo(e.target.checked)}
                style={{ accentColor: "#F97316" }}
              />
              Auto-sync ke Modul Visa Paket Info
            </label>
          </div>
          <div className="form-grid" style={{ gap: "10px 12px" }}>
            <Field label={service === "Visa" ? "Nama Paket / Grup Visa" : "Nama Program / Grup Umroh"}>
              <input
                type="text"
                placeholder="cth: Grup Umroh Syawal 9 Hari — PT. Mitra Travel"
                value={paketInfo.packageName || ""}
                onChange={(e) => updatePaketInfo({ packageName: e.target.value })}
              />
            </Field>
            {service === "Visa" ? (
              <Field label="Provider Visa / Muasasah">
                <input
                  type="text"
                  placeholder="cth: Muasasah Al-Maqbul / Provider Resmi"
                  value={paketInfo.visaProvider || ""}
                  onChange={(e) => updatePaketInfo({ visaProvider: e.target.value })}
                />
              </Field>
            ) : (
              <Field label="Tour Leader / Muthowif">
                <input
                  type="text"
                  placeholder="Nama TL / Muthowif pendamping"
                  value={paketInfo.tourLeaderName || ""}
                  onChange={(e) => updatePaketInfo({ tourLeaderName: e.target.value })}
                />
              </Field>
            )}
            <Field label="Komposisi Pax (Dewasa / Anak / Bayi)">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px" }}>
                <input type="number" min="0" placeholder="Dws" title="Dewasa" value={paketInfo.paxAdult || ""} onChange={(e) => updatePaketInfo({ paxAdult: e.target.value })} />
                <input type="number" min="0" placeholder="Ank" title="Anak" value={paketInfo.paxChild || ""} onChange={(e) => updatePaketInfo({ paxChild: e.target.value })} />
                <input type="number" min="0" placeholder="Byi" title="Bayi" value={paketInfo.paxInfant || ""} onChange={(e) => updatePaketInfo({ paxInfant: e.target.value })} />
              </div>
            </Field>
            <Field label="Bandara Asal (Keberangkatan)">
              <input
                type="text"
                placeholder="cth: CGK / SUB / KNO"
                value={paketInfo.departureAirport || ""}
                onChange={(e) => updatePaketInfo({ departureAirport: e.target.value })}
              />
            </Field>
            <Field label="Hotel Makkah (Ringkas)">
              <input
                type="text"
                placeholder="cth: Pullman Zamzam Makkah"
                value={paketInfo.hotelMakkah || ""}
                onChange={(e) => updatePaketInfo({ hotelMakkah: e.target.value })}
              />
            </Field>
            <Field label="Hotel Madinah (Ringkas)">
              <input
                type="text"
                placeholder="cth: Frontel Al Harithia Madinah"
                value={paketInfo.hotelMadinah || ""}
                onChange={(e) => updatePaketInfo({ hotelMadinah: e.target.value })}
              />
            </Field>
            <Field label="Penerbangan Berangkat">
              <input
                type="text"
                placeholder="cth: Saudia SV 817 CGK–JED"
                value={paketInfo.flightDepart || ""}
                onChange={(e) => updatePaketInfo({ flightDepart: e.target.value })}
              />
            </Field>
            <Field label="Penerbangan Pulang">
              <input
                type="text"
                placeholder="cth: Saudia SV 820 MED–CGK"
                value={paketInfo.flightReturn || ""}
                onChange={(e) => updatePaketInfo({ flightReturn: e.target.value })}
              />
            </Field>
          </div>
        </div>
      )}

      <div
        style={{
          marginTop: "10px",
          paddingTop: "8px",
          borderTop: "1px dashed #CBD5E1",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
          fontSize: "11.5px",
          color: "#334155",
        }}
      >
        <span>
          {service === "Hotel" ? "Periode Menginap:" : service === "Visa" ? "Periode Pengajuan:" : "Rentang Jadwal:"}{" "}
          <strong className="mono" style={{ color: "#002B8F" }}>
            {bookingStartDate} {startTime} → {bookingEndDate} {endTime}
          </strong>{" "}
          (<strong>{durationMeta.label}</strong>)
        </span>
        {serviceFormMeta.showEtaEtdFields ? (
          <span style={{ color: "#475569" }}>
            Rute / Jarak Tujuan:{" "}
            <strong style={{ color: "#002B8F" }}>
              {startEta.trim() || startTime || "—"} → {endEtd.trim() || endTime || "—"}
            </strong>
          </span>
        ) : (
          <span style={{ color: "#475569" }}>
            {service === "Hotel" ? (
              <>Board Basis: <strong style={{ color: "#0F172A" }}>{paketInfo.boardBasis || "BB"}</strong></>
            ) : (
              <>Paket Info: <strong style={{ color: syncToVisaPaketInfo ? "#C2410C" : "#475569" }}>{syncToVisaPaketInfo ? "Auto-sync Visa Aktif" : "Manual"}</strong></>
            )}
          </span>
        )}
      </div>
    </div>

    {/* HOTEL / VILLA SPECIFIC SECTION */}
    {service === "Hotel" && (
      <>
        <div className="form-divider">
          <span>{isVillaMode ? "DETAIL VILLA · NAMA, KOTA & UNIT (MAX 45 PAX/UNIT)" : "DETAIL HOTEL · NAMA, KOTA & ALOKASI KAMAR"}</span>
        </div>

        {/* HOTEL ROOM VS VILLA TOGGLE */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "14px",
            padding: "10px 14px",
            background: "var(--cream-soft)",
            border: "1px solid var(--line)",
            borderRadius: "9px",
          }}
        >
          <div>
            <strong style={{ fontSize: "11.5px", color: "var(--navy)", display: "block" }}>
              Tipe Akomodasi (Hotel Room vs Villa)
            </strong>
            <small style={{ fontSize: "10.5px", color: "var(--muted)" }}>
              {isVillaMode
                ? "Mode Villa: hanya berbasis Unit (kapasitas maksimal 45 pax per unit)."
                : "Mode Hotel Room: pilih Single Bed (1 pax), Quad, Triple, Double, Quint (5 pax), atau Suites."}
            </small>
          </div>
          <div
            role="group"
            aria-label="Tipe Akomodasi"
            style={{
              display: "inline-flex",
              padding: "3px",
              borderRadius: "8px",
              background: "var(--navy)",
              border: "1px solid var(--navy2)",
              gap: "3px",
            }}
          >
            {HOTEL_PROPERTY_TYPES.map((pt) => {
              const active = hotelPropertyType === pt;
              return (
                <button
                  key={pt}
                  type="button"
                  onClick={() => setHotelPropertyType(pt)}
                  style={{
                    border: 0,
                    borderRadius: "6px",
                    padding: "6px 14px",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    background: active ? "var(--orange)" : "transparent",
                    color: active ? "#FFFFFF" : "#CBD5E1",
                    transition: "background .15s ease, color .15s ease",
                  }}
                >
                  {pt === "Hotel Room" ? "Hotel Room" : "Villa (Unit · Max 45 Pax)"}
                </button>
              );
            })}
          </div>
        </div>

        <div className="form-grid">
          <Field label={isVillaMode ? "Kota Villa" : "Kota Hotel"}>
            <select
              aria-label={isVillaMode ? "Kota Villa" : "Kota Hotel"}
              value={isCustomCity ? "custom" : hotelCity}
              onChange={(e) => {
                if (e.target.value === "custom") {
                  setIsCustomCity(true);
                } else {
                  setIsCustomCity(false);
                  setHotelCity(e.target.value);
                }
              }}
            >
              {HOTEL_CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value="custom">Kota Lainnya (Manual Fill)</option>
            </select>
          </Field>

          {isCustomCity ? (
            <Field label="Kota Lainnya (Manual Fill)">
              <input
                required
                placeholder="Ketik nama kota (e.g. Taif, Al Khobar, Dubai)"
                value={customCity}
                onChange={(e) => setCustomCity(e.target.value)}
              />
            </Field>
          ) : (
            <Field label={isVillaMode ? "Nama Villa" : "Nama Hotel"}>
              <HotelAutocomplete
                required
                value={hotelName}
                cityHint={hotelCity}
                hotels={data.settings?.hotelMaster}
                placeholder={isVillaMode ? "Ketik nama villa (cth: Private Villa Makkah / Villa Taif)..." : "Ketik atau pilih hotel Makkah / Madinah..."}
                onChange={setHotelName}
                onSelectHotel={(h) => {
                  setHotelName(h.name);
                  if (h.city && (HOTEL_CITIES as readonly string[]).includes(h.city)) {
                    setHotelCity(h.city);
                    setIsCustomCity(false);
                  }
                }}
              />
            </Field>
          )}

          {isCustomCity && (
            <div className="full">
              <Field label={isVillaMode ? "Nama Villa" : "Nama Hotel"}>
                <HotelAutocomplete
                  required
                  value={hotelName}
                  cityHint={customCity || hotelCity}
                  hotels={data.settings?.hotelMaster}
                  placeholder={isVillaMode ? "Ketik nama villa..." : "Ketik atau pilih nama hotel..."}
                  onChange={setHotelName}
                />
              </Field>
            </div>
          )}

          {!isVillaMode && (
            <div className="full" style={{ marginTop: "-4px" }}>
              <span style={{ fontSize: "10px", color: "var(--muted)", fontWeight: 700, display: "block", marginBottom: "6px" }}>
                Pilihan Cepat Hotel Populer:
              </span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {[
                  { name: "Pullman Zamzam Makkah", city: "Makkah" },
                  { name: "Hilton Suites Makkah", city: "Makkah" },
                  { name: "Fairmont Clock Tower", city: "Makkah" },
                  { name: "Swissotel Makkah", city: "Makkah" },
                  { name: "Dar Al Tawhid Makkah", city: "Makkah" },
                  { name: "Dar Al Taqwa Madinah", city: "Madinah" },
                  { name: "Anwar Al Madinah Mövenpick", city: "Madinah" },
                  { name: "Pullman Zamzam Madinah", city: "Madinah" },
                  { name: "Oberoi Madinah", city: "Madinah" },
                ].map((h) => (
                  <button
                    key={h.name}
                    type="button"
                    onClick={() => {
                      setHotelName(h.name);
                      setHotelCity(h.city);
                      setIsCustomCity(false);
                    }}
                    style={{
                      fontSize: "10.5px",
                      fontWeight: 600,
                      padding: "4px 9px",
                      borderRadius: "5px",
                      border: hotelName === h.name ? "1px solid var(--navy)" : "1px solid var(--line-strong)",
                      background: hotelName === h.name ? "var(--navy)" : "var(--surface)",
                      color: hotelName === h.name ? "#ffffff" : "var(--navy)",
                      cursor: "pointer",
                      transition: "all .15s ease",
                    }}
                  >
                    {h.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Field label="Jumlah Malam Menginap (Stay Duration)" hint="Berlaku untuk semua kamar/unit · sinkron dengan End Date">
            <input
              required
              type="number"
              min="1"
              step="1"
              value={hotelNights}
              onChange={(e) => {
                const v = e.target.value;
                setHotelNights(v);
                const n = Math.max(1, Number(v) || 1);
                setBookingEndDate(addDays(bookingStartDate, n));
              }}
            />
          </Field>
        </div>

        {/* VILLA UNIT-ONLY MODE vs HOTEL MULTI ROOM ROWS TABLE */}
        {isVillaMode ? (
          <div className="full" style={{ marginTop: "14px" }}>
            <div style={{ border: "1px solid var(--line)", borderRadius: "8px", overflow: "hidden", background: "var(--surface)" }}>
              <div
                style={{
                  background: "var(--navy2)",
                  color: "var(--cream)",
                  padding: "9px 14px",
                  fontSize: "10.5px",
                  fontWeight: 700,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <span>SPESIFIKASI VILLA · UNIT-ONLY (MAKSIMAL 45 PAX PER UNIT)</span>
                <span style={{ color: "var(--orange-line)", fontSize: "10px" }}>
                  Unit × Malam × Rate / Unit / Malam
                </span>
              </div>
              <div className="form-grid" style={{ padding: "14px", gap: "12px" }}>
                <Field label="Jumlah Unit Villa (Unit Only)" hint="Minimal 1 Unit Villa">
                  <input
                    required
                    type="number"
                    min="1"
                    step="1"
                    aria-label="Jumlah Unit Villa"
                    value={villaUnits}
                    onChange={(e) => setVillaUnits(e.target.value)}
                  />
                </Field>
                <Field
                  label={`Kapasitas Pax (Maks. ${maxVillaPaxAllowed} Pax)`}
                  hint={`Maksimal ${VILLA_MAX_PAX_PER_UNIT} pax per unit (Total batas: ${maxVillaPaxAllowed} pax)`}
                >
                  <input
                    type="number"
                    min="1"
                    max={maxVillaPaxAllowed}
                    step="1"
                    aria-label="Kapasitas Pax Villa"
                    placeholder={`1–${maxVillaPaxAllowed} pax (opsional)`}
                    value={villaPax}
                    onChange={(e) => setVillaPax(e.target.value)}
                  />
                </Field>
                <Field label={`Harga Jual / Unit / Malam (${common.clientCurrency})`}>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    aria-label="Harga Jual Unit Villa"
                    value={villaSellRate}
                    onChange={(e) => setVillaSellRate(e.target.value)}
                  />
                </Field>
                <Field label={`HPP / Unit / Malam (${common.vendorCurrency})`}>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    aria-label="HPP Unit Villa"
                    value={villaCostRate}
                    onChange={(e) => setVillaCostRate(e.target.value)}
                  />
                </Field>
              </div>
              {villaPaxInvalid && (
                <div style={{ margin: "0 14px 12px", padding: "8px 12px", borderRadius: "6px", background: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: "11px", fontWeight: 700 }}>
                  Kapasitas pax Villa melebihi batas: maksimal {VILLA_MAX_PAX_PER_UNIT} pax per unit (maksimal {maxVillaPaxAllowed} pax untuk {villaUnitsNum} unit).
                </div>
              )}
            </div>

            <div style={{ marginTop: "10px", background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: "6px", padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#065F46", display: "block" }}>
                  Total Villa: {villaUnitsNum} Unit{villaPaxNum > 0 ? ` (${villaPaxNum} / Max ${maxVillaPaxAllowed} Pax)` : ` (Max ${maxVillaPaxAllowed} Pax)`} × {nightsNum} malam
                </span>
                <small style={{ fontSize: "10px", color: "#047857" }}>
                  Sell: {money(totalHotelSell, common.clientCurrency)} · HPP: {money(totalHotelHpp, common.vendorCurrency)}
                </small>
              </div>
              <div style={{ textAlign: "right" }}>
                <span style={{ fontSize: "9.5px", color: "#047857", fontWeight: 700, display: "block" }}>EXPECTED PROFIT</span>
                <strong style={{ fontSize: "14px", color: "#065F46" }}>
                  {common.clientCurrency === common.vendorCurrency
                    ? money(totalHotelSell - totalHotelHpp, common.clientCurrency)
                    : `${money(totalHotelSell, common.clientCurrency)} / ${money(totalHotelHpp, common.vendorCurrency)}`}
                </strong>
              </div>
            </div>
          </div>
        ) : (
          <div className="full" style={{ marginTop: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <strong style={{ fontSize: "11px", color: "var(--navy)", display: "block" }}>
                  Pilihan Beberapa Jenis Kamar &amp; Rate (Single Bed 1 pax, Quad, Triple, Double, Quint 5 pax, Suites)
                </strong>
                <small style={{ fontSize: "10px", color: "var(--muted)" }}>
                  Setiap jenis kamar memiliki jumlah, rate jual, dan HPP masing-masing dalam 1 booking.
                </small>
              </div>
              <button
                type="button"
                onClick={() => addRoomRow("Double")}
                className="btn btn-outline"
                style={{ height: "29px", padding: "0 10px", fontSize: "10.5px" }}
              >
                <Plus size={13} /> Tambah Baris Kamar
              </button>
            </div>

            <div style={{ border: "1px solid var(--line)", borderRadius: "8px", overflow: "hidden", background: "var(--surface)" }}>
              <div className="hotel-room-grid-head">
                <span>Jenis Kamar</span>
                <span>Jumlah Kamar</span>
                <span>Harga Jual / Mlm ({common.clientCurrency})</span>
                <span>HPP / Mlm ({common.vendorCurrency})</span>
                <span>Subtotal ({common.clientCurrency})</span>
                <span></span>
              </div>

              {hotelRoomRows.map((row, idx) => {
                const rRooms = Number(row.rooms) || 0;
                const rSell = Number(row.sellRate) || 0;
                const rCost = Number(row.costRate) || 0;
                const subSell = rRooms * nightsNum * rSell;
                const subHpp = rRooms * nightsNum * rCost;
                const showSuiteManualInput = row.roomType === "Suites" || row.isCustom;

                return (
                  <div
                    key={row.id}
                    className="hotel-room-grid-row"
                    style={{
                      borderBottom: idx === hotelRoomRows.length - 1 ? "none" : "1px solid var(--line)",
                      background: idx % 2 === 0 ? "var(--surface)" : "var(--cream)",
                    }}
                  >
                    <div>
                      <select
                        value={showSuiteManualInput ? "Suites" : row.roomType}
                        onChange={(e) => {
                          if (e.target.value === "Suites") {
                            updateRoomRow(row.id, { roomType: "Suites", isCustom: true });
                          } else {
                            updateRoomRow(row.id, { isCustom: false, roomType: e.target.value });
                          }
                        }}
                        style={{ height: "32px", fontSize: "11px", width: "100%", borderRadius: "5px", border: "1px solid var(--line-strong)", padding: "0 6px", background: "#FFFFFF", color: "var(--navy)" }}
                      >
                        {HOTEL_ROOM_TYPES.map((t) => (
                          <option key={t} value={t}>{HOTEL_ROOM_TYPE_LABELS[t] || t}</option>
                        ))}
                      </select>
                      {showSuiteManualInput && (
                        <input
                          placeholder="Nama / tipe Suites (Manual Fill)..."
                          value={row.customType}
                          onChange={(e) => updateRoomRow(row.id, { customType: e.target.value })}
                          style={{ height: "26px", fontSize: "10px", width: "100%", borderRadius: "4px", border: "1px solid var(--orange-line)", padding: "0 6px", marginTop: "4px", background: "#FFFFFF", color: "var(--navy)" }}
                        />
                      )}
                    </div>

                    <div>
                      <input
                        required
                        type="number"
                        min="1"
                        step="1"
                        placeholder="0"
                        value={row.rooms}
                        onChange={(e) => updateRoomRow(row.id, { rooms: e.target.value })}
                        style={{ height: "32px", fontSize: "11px", width: "100%", borderRadius: "5px", border: "1px solid var(--line-strong)", padding: "0 6px", fontWeight: 700, background: "#FFFFFF", color: "var(--navy)" }}
                      />
                    </div>

                    <div>
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={row.sellRate}
                        onChange={(e) => updateRoomRow(row.id, { sellRate: e.target.value })}
                        style={{ height: "32px", fontSize: "11px", width: "100%", borderRadius: "5px", border: "1px solid var(--line-strong)", padding: "0 6px", background: "#FFFFFF", color: "var(--navy)" }}
                      />
                    </div>

                    <div>
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={row.costRate}
                        onChange={(e) => updateRoomRow(row.id, { costRate: e.target.value })}
                        style={{ height: "32px", fontSize: "11px", width: "100%", borderRadius: "5px", border: "1px solid var(--line-strong)", padding: "0 6px", background: "#FFFFFF", color: "var(--navy)" }}
                      />
                    </div>

                    <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--navy)", whiteSpace: "nowrap" }}>
                      <div>{money(subSell, common.clientCurrency)}</div>
                      <small style={{ fontSize: "9.5px", color: "var(--muted)", fontWeight: 500, display: "block" }}>
                        HPP {money(subHpp, common.vendorCurrency)}
                      </small>
                    </div>

                    <div style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        disabled={hotelRoomRows.length <= 1}
                        onClick={() => removeRoomRow(row.id)}
                        title="Hapus jenis kamar"
                        style={{
                          width: "26px",
                          height: "26px",
                          border: "none",
                          borderRadius: "4px",
                          background: hotelRoomRows.length > 1 ? "#fee2e2" : "var(--cream-soft)",
                          color: hotelRoomRows.length > 1 ? "#dc2626" : "#cbd5e1",
                          cursor: hotelRoomRows.length > 1 ? "pointer" : "not-allowed",
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}

              <div style={{ background: "var(--cream-soft)", padding: "8px 12px", borderTop: "1px solid var(--line)", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "10px", color: "var(--muted)", fontWeight: 700 }}>Tambah Cepat Jenis Kamar:</span>
                {HOTEL_ROOM_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => addRoomRow(t)}
                    style={{
                      fontSize: "10px",
                      fontWeight: 600,
                      padding: "3px 8px",
                      borderRadius: "4px",
                      border: "1px solid var(--line-strong)",
                      background: "var(--surface)",
                      color: "var(--navy)",
                      cursor: "pointer",
                    }}
                  >
                    + {HOTEL_ROOM_TYPE_LABELS[t] || t}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginTop: "10px", background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: "6px", padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "#065F46", display: "block" }}>
                  Total: {totalHotelRooms} kamar ({hotelRoomRows.filter(r => (Number(r.rooms) || 0) > 0).map(r => `${r.rooms} ${(r.roomType === "Suites" || r.isCustom) ? (r.customType || "Suites") : r.roomType}`).join(", ") || "Belum ada"}) × {nightsNum} malam
                </span>
                <small style={{ fontSize: "10px", color: "#047857" }}>
                  Sell: {money(totalHotelSell, common.clientCurrency)} · HPP: {money(totalHotelHpp, common.vendorCurrency)}
                </small>
              </div>
              <div style={{ textAlign: "right" }}>
                <span style={{ fontSize: "9.5px", color: "#047857", fontWeight: 700, display: "block" }}>EXPECTED PROFIT</span>
                <strong style={{ fontSize: "14px", color: "#065F46" }}>
                  {common.clientCurrency === common.vendorCurrency
                    ? money(totalHotelSell - totalHotelHpp, common.clientCurrency)
                    : `${money(totalHotelSell, common.clientCurrency)} / ${money(totalHotelHpp, common.vendorCurrency)}`}
                </strong>
              </div>
            </div>
          </div>
        )}
      </>
    )}

    {/* TICKET SPECIFIC SECTION (TIPE TRIP OTOMATIS MENYESUAIKAN JUMLAH KOLOM RUTE) */}
    {service === "Ticket" && (
      <>
        <div className="form-divider"><span>DETAIL TIKET PESAWAT · MASKAPAI, TIPE TRIP &amp; RUTE</span></div>
        <div className="form-grid">
          <div className="full">
            <Field label="Maskapai Penerbangan (Airline)" hint="Akan ditampilkan otomatis pada Invoice & Confirmation Letter (CL)">
              <input
                placeholder="Contoh: Saudia Airlines, Garuda Indonesia, Qatar Airways"
                value={ticketAirline}
                onChange={(e) => setTicketAirline(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Tipe Trip" hint="Jumlah kolom rute otomatis mengikuti pilihan ini">
            <div style={{ display: "flex", gap: "6px" }}>
              {TRIP_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTicketTripType(opt.value)}
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: "7px",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: ticketTripType === opt.value ? "1.5px solid #002B8F" : "1px solid #cbd5e1",
                    background: ticketTripType === opt.value ? "#002B8F" : "#ffffff",
                    color: ticketTripType === opt.value ? "#ffffff" : "#334155",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Kelas Kursi (Seat Class)" hint="Pilih Economy atau Business">
            <div style={{ display: "flex", gap: "6px" }}>
              {SEAT_CLASS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTicketSeatClass(opt.value)}
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: "7px",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: ticketSeatClass === opt.value ? "1.5px solid #002B8F" : "1px solid #cbd5e1",
                    background: ticketSeatClass === opt.value ? "#002B8F" : "#ffffff",
                    color: ticketSeatClass === opt.value ? "#ffffff" : "#334155",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Field>
          <div className="full">
            <TripRouteFields
              tripType={ticketTripType}
              routeValue={ticketRoute}
              onRouteChange={(val) => {
                setTicketRoute(val);
                const parts = val.split(/[-→/]+/);
                if (parts.length >= 2) {
                  setTicketStart(parts[0].trim());
                  setTicketEnd(parts[1].trim());
                }
              }}
              pairSeparator=" - "
              originLabel="Bandara Asal (Start)"
              destLabel="Bandara Tujuan (End)"
              originPlaceholder="e.g. SUB / CGK"
              destPlaceholder="e.g. JED / MED"
              summaryLabel="Kode / Ringkasan Rute Lengkap"
              summaryPlaceholder="Otomatis terisi dari kolom rute di atas"
              presets={COMMON_FLIGHT_ROUTES}
              onPresetSelect={(preset, inferred) => {
                setTicketRoute(preset);
                if (inferred) setTicketTripType(inferred);
              }}
              required
            />
          </div>
        </div>
      </>
    )}

    {/* HARAMAIN (HHR) SPECIFIC SECTION */}
    {service === "Haramain" && (
      <>
        <div className="form-divider"><span>DETAIL KERETA CEPAT HARAMAIN (HHR) · TIPE TRIP &amp; RUTE</span></div>
        <div className="form-grid">
          <Field label="Tipe Trip" hint="Jumlah kolom rute otomatis mengikuti pilihan ini">
            <div style={{ display: "flex", gap: "6px" }}>
              {TRIP_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setHhrTripType(opt.value)}
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: "7px",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: hhrTripType === opt.value ? "1.5px solid #002B8F" : "1px solid #cbd5e1",
                    background: hhrTripType === opt.value ? "#002B8F" : "#ffffff",
                    color: hhrTripType === opt.value ? "#ffffff" : "#334155",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Kelas Kursi (Seat Class)" hint="Pilih Economy atau Business">
            <div style={{ display: "flex", gap: "6px" }}>
              {SEAT_CLASS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setHhrSeatClass(opt.value)}
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: "7px",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: hhrSeatClass === opt.value ? "1.5px solid #002B8F" : "1px solid #cbd5e1",
                    background: hhrSeatClass === opt.value ? "#002B8F" : "#ffffff",
                    color: hhrSeatClass === opt.value ? "#ffffff" : "#334155",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Field>
          <div className="full">
            <TripRouteFields
              tripType={hhrTripType}
              routeValue={hhrRoute}
              onRouteChange={setHhrRoute}
              pairSeparator=" → "
              originLabel="Stasiun Asal"
              destLabel="Stasiun Tujuan"
              originPlaceholder="e.g. Makkah"
              destPlaceholder="e.g. Madinah"
              summaryLabel="Rute Kereta Cepat (HHR) Lengkap"
              summaryPlaceholder="Otomatis terisi dari stasiun di atas"
              presets={["Makkah → Madinah", "Madinah → Makkah", "Jeddah → Makkah", "Makkah → Jeddah", "Jeddah → Madinah", "Makkah → Madinah → Makkah"]}
              onPresetSelect={(preset, inferred) => {
                setHhrRoute(preset);
                if (inferred) setHhrTripType(inferred);
              }}
            />
          </div>
        </div>
      </>
    )}

    {/* VEHICLE / ARMADA SPECIFIC SECTION (TIPE TRIP OTOMATIS MENYESUAIKAN JUMLAH KOLOM RUTE) */}
    {service === "Vehicle" && (
      <>
        <div className="form-divider"><span>DETAIL ARMADA · TIPE TRIP &amp; RUTE SEWA</span></div>
        <div className="form-grid">
          <Field label="Tipe Trip" hint="Jumlah kolom rute otomatis mengikuti pilihan ini">
            <div style={{ display: "flex", gap: "6px" }}>
              {TRIP_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setArmadaTripType(opt.value)}
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: "7px",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: armadaTripType === opt.value ? "1.5px solid #002B8F" : "1px solid #cbd5e1",
                    background: armadaTripType === opt.value ? "#002B8F" : "#ffffff",
                    color: armadaTripType === opt.value ? "#ffffff" : "#334155",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Kelas Kursi (Seat Class)" hint="Pilih Economy atau Business">
            <div style={{ display: "flex", gap: "6px" }}>
              {SEAT_CLASS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setArmadaSeatClass(opt.value)}
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: "7px",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: armadaSeatClass === opt.value ? "1.5px solid #002B8F" : "1px solid #cbd5e1",
                    background: armadaSeatClass === opt.value ? "#002B8F" : "#ffffff",
                    color: armadaSeatClass === opt.value ? "#ffffff" : "#334155",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Field>
          <div className="full">
            <TripRouteFields
              tripType={armadaTripType}
              routeValue={armadaRoute}
              onRouteChange={(val) => {
                setArmadaRoute(val);
                const parts = val.split(/[→-]+/);
                if (parts.length >= 2) {
                  setArmadaStart(parts[0].trim());
                  setArmadaEnd(parts[1].trim());
                }
              }}
              pairSeparator=" → "
              originLabel="Titik Jemput (Start)"
              destLabel="Titik Antar (End)"
              originPlaceholder="e.g. Bandara JED"
              destPlaceholder="e.g. Hotel Makkah"
              summaryLabel="Rute Armada Lengkap"
              summaryPlaceholder="Otomatis terisi dari titik jemput & antar"
              presets={COMMON_ARMADA_ROUTES}
              onPresetSelect={(preset, inferred) => {
                setArmadaRoute(preset);
                if (inferred) setArmadaTripType(inferred);
              }}
              required
            />
          </div>
        </div>
      </>
    )}

    {/* LA B2B (LAND ARRANGEMENT B2B) INTEGRATED COMPONENT BUILDER */}
    {service === "LA B2B" && (
      <>
        <div className="form-divider">
          <span>
            {laMode === "SUMMARY"
              ? "DETAIL BOOKING LA B2B · RINGKAS (TANPA RINCIAN KOMPONEN)"
              : "DETAIL PAKET LA B2B · INTEGRASI KOMPONEN & ANTI DOUBLE BOOKING"}
          </span>
        </div>

        {/* MODE TOGGLE: COMPONENTS vs SUMMARY */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            background: "#EEF3FC",
            border: "1px solid #D3E0F7",
            borderRadius: "10px",
            padding: "10px 12px",
            marginBottom: "12px",
          }}
        >
          <div>
            <strong style={{ fontSize: "11.5px", color: "#002B8F", display: "block" }}>
              Mode Input Booking LA B2B
            </strong>
            <small style={{ fontSize: "10.5px", color: "#475569" }}>
              Pilih <strong>Tanpa Rincian Komponen</strong> untuk input langsung Item Produk, Qty, Check in/Out, Durasi, Harga Satuan, Diskon, Total.
            </small>
          </div>
          <div style={{ display: "inline-flex", background: "#ffffff", border: "1px solid #CBD2DF", borderRadius: "8px", padding: "3px", gap: "3px" }}>
            <button
              type="button"
              onClick={() => setLaMode("COMPONENTS")}
              style={{
                padding: "6px 12px",
                fontSize: "11px",
                fontWeight: 700,
                borderRadius: "6px",
                border: "none",
                cursor: "pointer",
                background: laMode === "COMPONENTS" ? "#002B8F" : "transparent",
                color: laMode === "COMPONENTS" ? "#ffffff" : "#475569",
              }}
            >
              Dengan Rincian Komponen
            </button>
            <button
              type="button"
              onClick={() => setLaMode("SUMMARY")}
              style={{
                padding: "6px 12px",
                fontSize: "11px",
                fontWeight: 700,
                borderRadius: "6px",
                border: "none",
                cursor: "pointer",
                background: laMode === "SUMMARY" ? "#002B8F" : "transparent",
                color: laMode === "SUMMARY" ? "#ffffff" : "#475569",
              }}
            >
              Tanpa Rincian (Qty × Harga)
            </button>
          </div>
        </div>

        {/* PACKAGE PROGRAM HEADER */}
        <div className="form-grid">
          <div className="full">
            <Field label="Nama Paket LA B2B" hint="Misal: Paket LA B2B VIP 9 Hari Makkah-Madinah">
              <input
                required={laMode === "COMPONENTS"}
                placeholder="Nama Paket Land Arrangement..."
                value={laPackageName}
                onChange={(e) => setLaPackageName(e.target.value)}
              />
            </Field>
          </div>
          {laMode === "COMPONENTS" && (
            <>
              <Field label="Jumlah Pax Total" hint="Basis pembagian rate per pax">
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  value={laPax}
                  onChange={(e) => setLaPax(e.target.value)}
                />
              </Field>
              <Field label="Jumlah Hari Program" hint="Durasi paket perjalanan · sinkron dengan End Date">
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  value={laDays}
                  onChange={(e) => {
                    const v = e.target.value;
                    setLaDays(v);
                    const d = Math.max(1, Number(v) || 1);
                    setBookingEndDate(addDays(bookingStartDate, d));
                  }}
                />
              </Field>
            </>
          )}
        </div>

        {laMode === "SUMMARY" && (
          <div style={{ marginTop: "12px" }}>
            <LaSummaryItemsEditor
              items={laSummaryItems}
              onChange={setLaSummaryItems}
              clientCurrency={common.clientCurrency}
              vendorCurrency={common.vendorCurrency}
              clientRateToIdr={common.clientCurrency === "IDR" ? 1 : (Number(manualExchangeRate) || getDefaultManualRate(common.clientCurrency))}
              vendorRateToIdr={common.vendorCurrency === "IDR" ? 1 : getDefaultManualRate(common.vendorCurrency)}
              defaultStartDate={bookingStartDate || common.invoiceDate || today()}
              defaultDuration={totalLaDays}
            />
          </div>
        )}

        {/* DOUBLE-BOOKING CONFLICT ALERT OR VERIFIED BADGE */}
        {laMode === "COMPONENTS" && (
        <>
        <div className="full" style={{ marginTop: "10px" }}>
          {laConflicts.length > 0 ? (
            <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "8px", padding: "12px 14px", color: "#991b1b" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 750, fontSize: "12px", marginBottom: "6px" }}>
                <AlertTriangle size={16} style={{ color: "#dc2626" }} />
                <span>Peringatan Double Booking Terdeteksi ({laConflicts.length} Benturan)</span>
              </div>
              <ul style={{ margin: "4px 0 8px 18px", padding: 0, fontSize: "11px", lineHeight: 1.5 }}>
                {laConflicts.map((c, idx) => (
                  <li key={idx}>
                    <strong>[{c.componentName}]</strong> {c.message} (Booking: <code>{c.conflictBookingRef}</code>)
                  </li>
                ))}
              </ul>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "11px", fontWeight: 600, color: "#7f1d1d", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={strictAntiDoubleBook}
                  onChange={(e) => setStrictAntiDoubleBook(e.target.checked)}
                />
                <span>Cegah Double Booking: Tolak simpan jika terjadi bentrok tanggal/unit</span>
              </label>
            </div>
          ) : (
            <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "8px", padding: "10px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#166534" }}>
                <ShieldCheck size={18} style={{ color: "#16a34a" }} />
                <div>
                  <strong style={{ fontSize: "11.5px", display: "block" }}>Anti Double Booking: Terverifikasi Aman</strong>
                  <span style={{ fontSize: "10.5px", color: "#15803d" }}>
                    Tidak ada jadwal kamar hotel atau armada bus yang bertabrakan dengan booking lain.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={loadStandardLaTemplate}
                className="btn btn-outline"
                style={{ height: "28px", padding: "0 10px", fontSize: "10px", background: "#ffffff", borderColor: "#86efac", color: "#166534" }}
                title="Muat ulang susunan paket standar Umrah 9 hari"
              >
                <RotateCcw size={12} /> Muat Template LA Standar
              </button>
            </div>
          )}
        </div>

        {/* LA B2B COMPONENTS TABLE */}
        <div className="full" style={{ marginTop: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
            <div>
              <strong style={{ fontSize: "11px", color: "#1e293b", display: "block" }}>
                Komponen Terpadu Paket LA B2B ({laComponents.length} Komponen)
              </strong>
              <small style={{ fontSize: "10px", color: "#64748b" }}>
                Setiap komponen memiliki vendor, tanggal alokasi, rate jual, dan HPP tersendiri dengan jaminan 0 selisih hitung.
              </small>
            </div>
            <button
              type="button"
              onClick={() => addLaComponent("other")}
              className="btn btn-outline"
              style={{ height: "29px", padding: "0 10px", fontSize: "10.5px" }}
            >
              <Plus size={13} /> Tambah Komponen
            </button>
          </div>

          <div style={{ border: "1px solid #e2e8f0", borderRadius: "8px", overflow: "hidden", background: "#ffffff" }}>
            <div className="la-comp-grid-head">
              <span>Komponen &amp; Tipe</span>
              <span>Kode Konfirmasi / PNR</span>
              <span>Jadwal (Mulai)</span>
              <span>Qty × Durasi</span>
              <span>Jual ({common.clientCurrency})</span>
              <span>HPP ({common.vendorCurrency})</span>
              <span>Subtotal Jual</span>
              <span></span>
            </div>

            {laComponents.map((item, idx) => {
              const hasConflict = laConflicts.some(c => c.componentId === item.id);

              return (
                <div
                  key={item.id}
                  className="la-comp-grid-row"
                  style={{
                    borderBottom: idx === laComponents.length - 1 ? "none" : "1px solid #f1f5f9",
                    background: hasConflict ? "#fff1f2" : idx % 2 === 0 ? "#ffffff" : "#fbfcfe",
                  }}
                >
                  {/* Name and Type */}
                  <div>
                    <select
                      value={item.type}
                      onChange={(e) => updateLaComponent(item.id, { type: e.target.value as LaComponentType })}
                      style={{ height: "26px", fontSize: "10px", width: "100%", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 4px", marginBottom: "3px" }}
                    >
                      {Object.entries(LA_COMPONENT_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                    {item.type === "hotel_makkah" || item.type === "hotel_madinah" ? (
                      <HotelAutocomplete
                        required
                        value={item.name}
                        cityHint={item.type === "hotel_makkah" ? "Makkah" : "Madinah"}
                        hotels={data.settings?.hotelMaster}
                        ariaLabel={`Nama Hotel ${item.type === "hotel_makkah" ? "Makkah" : "Madinah"}`}
                        placeholder="Pilih atau ketik hotel..."
                        onChange={(val) => updateLaComponent(item.id, { name: val })}
                        style={{ height: "26px", fontSize: "10.5px", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 6px", fontWeight: 600 }}
                      />
                    ) : (
                      <input
                        required
                        placeholder="Nama / Spesifikasi..."
                        value={item.name}
                        onChange={(e) => updateLaComponent(item.id, { name: e.target.value })}
                        style={{ height: "26px", fontSize: "10.5px", width: "100%", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 6px", fontWeight: 600 }}
                      />
                    )}
                    {(item.type === "vehicle" || item.type === "haramain") && (
                      <div style={{ display: "flex", gap: "4px", marginTop: "3px" }}>
                        <select
                          aria-label="Tipe Trip"
                          value={item.tripType || ""}
                          onChange={(e) => updateLaComponent(item.id, { tripType: (e.target.value || undefined) as TripType | undefined })}
                          style={{ height: "22px", fontSize: "9.5px", flex: 1, borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 4px", background: "#f8fafc", color: "#0f172a" }}
                        >
                          <option value="">Trip...</option>
                          {TRIP_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                        <select
                          aria-label="Kelas Kursi"
                          value={item.seatClass || ""}
                          onChange={(e) => updateLaComponent(item.id, { seatClass: (e.target.value || undefined) as SeatClass | undefined })}
                          style={{ height: "22px", fontSize: "9.5px", flex: 1, borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 4px", background: "#f8fafc", color: "#0f172a" }}
                        >
                          <option value="">Kelas...</option>
                          {SEAT_CLASS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Confirmation / Voucher / PNR code */}
                  <div>
                    <input
                      placeholder="No Voucher / PNR"
                      value={item.confirmationCode || ""}
                      onChange={(e) => updateLaComponent(item.id, { confirmationCode: e.target.value })}
                      style={{ height: "28px", fontSize: "10px", width: "100%", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 6px", fontFamily: "ui-monospace, monospace" }}
                    />
                    <small style={{ fontSize: "9px", color: "#64748b", display: "block", marginTop: "2px" }}>
                      Anti double book ref
                    </small>
                  </div>

                  {/* Start Date */}
                  <div>
                    <input
                      type="date"
                      value={item.startDate || common.invoiceDate}
                      onChange={(e) => updateLaComponent(item.id, { startDate: e.target.value, endDate: addDays(e.target.value, item.daysOrNights || 1) })}
                      style={{ height: "28px", fontSize: "10px", width: "100%", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 4px" }}
                    />
                  </div>

                  {/* Qty & Duration */}
                  <div style={{ display: "flex", gap: "2px", alignItems: "center" }}>
                    <input
                      required
                      type="number"
                      min="1"
                      step="1"
                      value={item.quantity}
                      title="Jumlah / Qty"
                      placeholder="Qty"
                      onChange={(e) => updateLaComponent(item.id, { quantity: Number(e.target.value) || 0 })}
                      style={{ height: "28px", fontSize: "10.5px", width: "42px", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 4px", textAlign: "center", fontWeight: 700 }}
                    />
                    <span style={{ fontSize: "9px", color: "#94a3b8" }}>×</span>
                    <input
                      required
                      type="number"
                      min="1"
                      step="1"
                      value={item.daysOrNights || 1}
                      title="Durasi (hari / malam)"
                      placeholder="Dur"
                      onChange={(e) => updateLaComponent(item.id, { daysOrNights: Number(e.target.value) || 1 })}
                      style={{ height: "28px", fontSize: "10.5px", width: "36px", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 4px", textAlign: "center" }}
                    />
                  </div>

                  {/* Sell Rate */}
                  <div>
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={item.sellRate}
                      onChange={(e) => updateLaComponent(item.id, { sellRate: Number(e.target.value) || 0 })}
                      style={{ height: "28px", fontSize: "10.5px", width: "100%", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 6px" }}
                    />
                  </div>

                  {/* Cost Rate */}
                  <div>
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={item.costRate}
                      onChange={(e) => updateLaComponent(item.id, { costRate: Number(e.target.value) || 0 })}
                      style={{ height: "28px", fontSize: "10.5px", width: "100%", borderRadius: "4px", border: "1px solid #cbd5e1", padding: "0 6px" }}
                    />
                  </div>

                  {/* Subtotal Jual & HPP */}
                  <div style={{ fontSize: "10.5px", fontWeight: 700, color: "#1e293b", whiteSpace: "nowrap" }}>
                    <div>{money(item.subtotalSell, common.clientCurrency)}</div>
                    <small style={{ fontSize: "9px", color: "#64748b", fontWeight: 500, display: "block" }}>
                      HPP {money(item.subtotalCost, common.vendorCurrency)}
                    </small>
                  </div>

                  {/* Delete button */}
                  <div style={{ textAlign: "center" }}>
                    <button
                      type="button"
                      disabled={laComponents.length <= 1}
                      onClick={() => removeLaComponent(item.id)}
                      title="Hapus komponen"
                      style={{
                        width: "24px",
                        height: "24px",
                        border: "none",
                        borderRadius: "4px",
                        background: laComponents.length > 1 ? "#fee2e2" : "#f1f5f9",
                        color: laComponents.length > 1 ? "#dc2626" : "#cbd5e1",
                        cursor: laComponents.length > 1 ? "pointer" : "not-allowed",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Quick add bar */}
            <div style={{ background: "#f8fafc", padding: "8px 12px", borderTop: "1px solid #e2e8f0", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "10px", color: "#64748b", fontWeight: 700 }}>Tambah Cepat Komponen:</span>
              <button type="button" onClick={() => addLaComponent("hotel_makkah")} style={{ fontSize: "10px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer" }}>+ Hotel Makkah</button>
              <button type="button" onClick={() => addLaComponent("hotel_madinah")} style={{ fontSize: "10px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer" }}>+ Hotel Madinah</button>
              <button type="button" onClick={() => addLaComponent("vehicle")} style={{ fontSize: "10px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer" }}>+ Armada Bus</button>
              <button type="button" onClick={() => addLaComponent("haramain")} style={{ fontSize: "10px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer" }}>+ Kereta HHR</button>
              <button type="button" onClick={() => addLaComponent("visa")} style={{ fontSize: "10px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer" }}>+ Visa Umrah</button>
              <button type="button" onClick={() => addLaComponent("handling_mutawwif")} style={{ fontSize: "10px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer" }}>+ Handling &amp; Muthawwif</button>
              <button type="button" onClick={() => addLaComponent("catering")} style={{ fontSize: "10px", fontWeight: 600, padding: "3px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer" }}>+ Katering</button>
            </div>
          </div>
        </div>

        {/* 0.00 SELISIH AUDIT RECONCILIATION STRIP */}
        <div style={{ marginTop: "10px", background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: "8px", padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <ShieldCheck size={18} style={{ color: "#059669" }} />
            <div>
              <strong style={{ fontSize: "11.5px", color: "#065f46", display: "block" }}>
                Rekonsiliasi Keuangan: 0.00 {common.clientCurrency} Selisih (100% Sinkron)
              </strong>
              <small style={{ fontSize: "10px", color: "#047857" }}>
                Total Jual: {money(laCalc.totalSell, common.clientCurrency)} · Total HPP: {money(laCalc.totalHpp, common.vendorCurrency)} · Margin: {laCalc.totalSell > 0 ? ((laCalc.totalProfit / laCalc.totalSell) * 100).toFixed(1) : 0}%
              </small>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <span style={{ fontSize: "9.5px", color: "#065f46", fontWeight: 700, display: "block" }}>RATE RATA-RATA / PAX</span>
            <strong style={{ fontSize: "13px", color: "#065f46" }}>
              {money(laCalc.sellPerPax, common.clientCurrency)} / Pax
            </strong>
            <small style={{ fontSize: "9.5px", color: "#047857", display: "block" }}>
              HPP: {money(laCalc.hppPerPax, common.vendorCurrency)} / Pax
            </small>
          </div>
        </div>
        </>
        )}
      </>
    )}

    {service === "LA / City Tour" && (
      <>
        <div className="form-divider">
          <span>PRODUK KOMPONEN KUSTOM · OTHER (HANDLING, CATERING, CITY TOUR, AL BAIK, LOUNGE, DLL)</span>
        </div>
        <div className="form-grid" style={{ marginBottom: "10px" }}>
          <div className="full">
            <Field label="Nama Grup / Paket Other (Opsional)" hint="Kosongkan untuk otomatis merangkum dari daftar komponen">
              <input
                type="text"
                maxLength={180}
                placeholder="cth: Handling & Konsumsi Grup Umrah VIP..."
                value={otherPackageName}
                onChange={(e) => setOtherPackageName(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Jumlah Pax Acuan" hint="Default Qty untuk komponen per-pax">
            <input
              type="number"
              min={1}
              step={1}
              value={otherPax}
              onChange={(e) => setOtherPax(e.target.value)}
            />
          </Field>
          <Field label="Durasi Hari Acuan" hint="Sinkron dengan rentang tanggal">
            <input
              type="number"
              min={1}
              step={1}
              value={otherDays}
              onChange={(e) => {
                const val = e.target.value;
                setOtherDays(val);
                const d = Math.max(1, Number(val) || 1);
                setBookingEndDate(addDays(bookingStartDate, d));
              }}
            />
          </Field>
        </div>
        <OtherComponentsEditor
          components={otherComponents}
          onChange={setOtherComponents}
          clientCurrency={common.clientCurrency}
          vendorCurrency={common.vendorCurrency}
          defaultPax={totalOtherPax}
          defaultDays={totalOtherDays}
          defaultStartDate={bookingStartDate || common.invoiceDate || today()}
        />
      </>
    )}

    {service !== "Hotel" && service !== "LA B2B" && service !== "LA / City Tour" && (
      <>
        <div className="form-divider"><span>CALCULATION · {formula.formulaText.toUpperCase()}</span></div>
        <div className="form-grid calc">
          {formula.quantityFields.map(f=><Field key={f.key} label={f.label} hint={f.unit}><input required type="number" min={f.min} step={f.step} placeholder="0" value={quantities[f.key]||""} onChange={e=>{const val = e.target.value; setQuantities(q=>({...q,[f.key]:val})); if (f.key === "days") { const d = Math.max(1, Number(val) || 1); setBookingEndDate(addDays(bookingStartDate, d)); }}}/></Field>)}
          <Field label={`${formula.sellLabel} (${common.clientCurrency})`}><input required type="number" min="0" step="0.01" placeholder="0.00" value={sellRate} onChange={e=>setSellRate(e.target.value)}/></Field>
          <Field label={`${formula.costLabel} (${common.vendorCurrency})`}><input required type="number" min="0" step="0.01" placeholder="0.00" value={costRate} onChange={e=>setCostRate(e.target.value)}/></Field>
        </div>
      </>
    )}

    {isArmada && <><div className="form-divider"><span>HPP ALL-IN · ((FULL − PAX) × CHARGE) ÷ PAX + VISA ONLY</span></div>
    <div className="form-grid calc">
      <Field label="Full Group (Max Pax)" hint="dari Pengaturan"><input required type="number" min="1" max="500" step="1" value={fullGroup} onChange={e=>setFullGroup(e.target.value)}/></Field>
      <Field label="Charge Seat / empty seat (USD)" hint="dari Pengaturan"><input required type="number" min="0" step="0.01" value={chargeSeat} onChange={e=>setChargeSeat(e.target.value)}/></Field>
      <Field label="HPP Visa Only / pax (USD)" hint="dari Pengaturan"><input required type="number" min="0" step="0.01" value={hppVisaOnly} onChange={e=>setHppVisaOnly(e.target.value)}/></Field>
    </div>
    <div className="conversion-strip armada-strip"><span>HPP ALL-IN / PAX (USD) <small>{`(( ${Number(fullGroup)||0} − ${qNumbers.pax||0} ) × ${money(Number(chargeSeat)||0,"USD")}) ÷ ${qNumbers.pax||0} + ${money(Number(hppVisaOnly)||0,"USD")}`}</small></span><strong>{money(visaArmadaPerPax(Number(fullGroup)||0, qNumbers.pax||0, Number(chargeSeat)||0, Number(hppVisaOnly)||0), "USD")}</strong></div></>}

    <BookingAdjustmentsEditor
      items={adjustments}
      onChange={setAdjustments}
      clientCurrency={common.clientCurrency}
      vendorCurrency={common.vendorCurrency}
    />

    <div className="conversion-strip">
      <span>SELL · AUTO-CALCULATED <small>{service !== "LA B2B" && laB2bLink.enabled && laB2bLink.revenueMode === "INCLUDED_IN_PARENT" ? "Masuk Omzet Induk LA B2B · Tidak dihitung ganda di Total Omzet & AR" : service === "Hotel" ? `Total ${totalHotelRooms} kamar × ${nightsNum} malam (berbagai rate)` : service === "LA B2B" ? (laMode === "SUMMARY" ? `Total ${laSummaryItems.length} item produk LA B2B · Qty × Harga Satuan${laSummaryCalc.discountTotal > 0 ? ` (diskon ${money(laSummaryCalc.discountTotal, common.clientCurrency)})` : ""}` : `Total ${laComponents.length} komponen (${totalLaPax} pax / ${totalLaDays} hari)`) : service === "LA / City Tour" ? `Total ${otherComponents.length} komponen kustom (${totalOtherPax} pax)` : formula.formulaText}{adjTotals.netSell !== 0 ? ` · Penyesuaian ${adjTotals.netSell > 0 ? "+" : ""}${money(adjTotals.netSell, common.clientCurrency)}` : ""}</small></span>
      <strong>{service !== "LA B2B" && laB2bLink.enabled && laB2bLink.revenueMode === "INCLUDED_IN_PARENT" ? `${money(activeTotalSell, common.clientCurrency)} (Induk LA)` : money(activeTotalSell, common.clientCurrency)}</strong>
    </div>
    <div className="conversion-strip cost-strip">
      <span>HPP · AUTO-CALCULATED <small>{service === "Hotel" ? `Total HPP ${totalHotelRooms} kamar × ${nightsNum} malam` : service === "LA B2B" ? (laMode === "SUMMARY" ? `Total HPP ${laSummaryItems.length} item produk LA B2B · Qty × HPP Satuan` : `Total HPP ${laComponents.length} komponen`) : service === "LA / City Tour" ? `Total HPP ${otherComponents.length} komponen kustom` : formula.formulaText}{adjTotals.netHpp !== 0 ? ` · Penyesuaian ${adjTotals.netHpp > 0 ? "+" : ""}${money(adjTotals.netHpp, common.vendorCurrency)}` : ""}</small></span>
      <strong>{money(activeTotalHpp, common.vendorCurrency)}</strong>
    </div>
    <div className="conversion-strip profit-strip">
      <span>EXPECTED PROFIT <small>{common.clientCurrency===common.vendorCurrency?"Sell minus HPP":"Multi-currency booking"}</small></span>
      <strong>{common.clientCurrency===common.vendorCurrency?money(activeTotalSell-activeTotalHpp,common.clientCurrency):`${money(activeTotalSell,common.clientCurrency)} / ${money(activeTotalHpp,common.vendorCurrency)}`}</strong>
    </div>

    {/* OPTIONAL EXPLICIT CLIENT-BORNE ADMIN FEE TOGGLE (OFF BY DEFAULT) */}
    <div className="rounded-xl border border-slate-300 bg-slate-50/80 p-3.5 my-3.5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 flex-1 min-w-[220px]">
          <div className="text-[11.5px] font-extrabold uppercase tracking-wide text-[#002B8F]">
            Biaya Admin Client (Opsional · Terotorisasi Kontrak)
          </div>
          <p className="text-[11px] text-slate-600 m-0">
            Default <strong>OFF</strong> — tidak pernah otomatis. Aktifkan hanya jika Client secara eksplisit menyetujui biaya admin kontraktual.
            Biaya admin <strong>COMPANY / VENDOR</strong> (transfer/remittance) tetap dicatat saat <strong>Pay Out / Remittance</strong> agar terhubung ke mutasi kas/bank.
          </p>
          {!canAuthorizeAdminFee && (
            <p className="text-[10.5px] font-semibold text-amber-800 m-0 pt-0.5">
              Hanya role admin atau finance yang dapat mengotorisasi biaya admin Client.
            </p>
          )}
        </div>
        <label className={`inline-flex items-center gap-2 text-xs font-bold select-none ${canAuthorizeAdminFee ? "cursor-pointer text-slate-800" : "cursor-not-allowed text-slate-400"}`}>
          <input
            type="checkbox"
            role="switch"
            aria-label="Aktifkan biaya admin Client"
            checked={adminFeeEnabled}
            disabled={!canAuthorizeAdminFee}
            onChange={(e) => setAdminFeeEnabled(e.target.checked)}
            className="h-4 w-4 accent-[#FF5A00]"
          />
          <span>{adminFeeEnabled ? "AKTIF" : "NONAKTIF"}</span>
        </label>
      </div>

      {adminFeeEnabled && (
        <div className="space-y-2.5 pt-2.5 border-t border-slate-200">
          <div className="form-grid" style={{ gap: "10px" }}>
            <Field label="Mata Uang Biaya Admin">
              <select
                value={adminFeeCurrency}
                onChange={(e) => {
                  const cur = e.target.value;
                  setAdminFeeCurrencyTouched(true);
                  setAdminFeeCurrency(cur);
                  setAdminFeeRate(cur === "IDR" ? "1" : String(getDefaultManualRate(cur)));
                }}
              >
                <option value="IDR">IDR</option>
                <option value="SAR">SAR</option>
                <option value="USD">USD</option>
              </select>
            </Field>
            <Field label={`Nominal Biaya Admin (${adminFeeCurrency})`}>
              <input
                type="number"
                required
                min="0.01"
                step="any"
                placeholder="0.00"
                value={adminFeeAmount}
                onChange={(e) => setAdminFeeAmount(e.target.value)}
              />
            </Field>
            <Field label="Kurs ke IDR" hint={adminFeeCurrency === "IDR" ? "Otomatis 1 untuk IDR" : `Rp / 1 ${adminFeeCurrency}`}>
              <input
                type="number"
                required
                min="0.0001"
                step="0.0001"
                disabled={adminFeeCurrency === "IDR"}
                value={adminFeeCurrency === "IDR" ? "1" : adminFeeRate}
                onChange={(e) => setAdminFeeRate(e.target.value)}
              />
            </Field>
            <Field label="Kategori Biaya">
              <select
                value={adminFeeCategory}
                onChange={(e) => setAdminFeeCategory(e.target.value as FeeCategory)}
              >
                <option value="ADMIN">ADMIN — Administrasi</option>
                <option value="BANK_WIRE">BANK_WIRE — Transfer Bank</option>
                <option value="INTERMEDIARY">INTERMEDIARY — Bank Perantara</option>
                <option value="CORRESPONDENT">CORRESPONDENT — Koresponden</option>
              </select>
            </Field>
            <Field label="No. Otorisasi Kontraktual Client" hint="Wajib — bukti persetujuan Client">
              <input
                type="text"
                required
                maxLength={180}
                placeholder="cth: ADD-2026-014 / WA-ACC-01"
                value={adminFeeAuthRef}
                onChange={(e) => setAdminFeeAuthRef(e.target.value)}
              />
            </Field>
            <Field label="Referensi Bukti Pendukung" hint="Wajib — dokumen / lampiran rujukan">
              <input
                type="text"
                required
                maxLength={180}
                placeholder="cth: CONTRACT-PDF-014 / EMAIL-01"
                value={adminFeeEvidenceRef}
                onChange={(e) => setAdminFeeEvidenceRef(e.target.value)}
              />
            </Field>
            <div className="full">
              <Field label="Keterangan Biaya Admin">
                <input
                  type="text"
                  maxLength={240}
                  value={adminFeeDesc}
                  onChange={(e) => setAdminFeeDesc(e.target.value)}
                />
              </Field>
            </div>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[10.5px] text-blue-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              Jurnal GL otomatis: <strong>Dr 1110 AR / Cr 4310 Admin Fee Recovery</strong> · Tampil terpisah (GROSS / ADMIN FEE / NET) pada Invoice &amp; Kwitansi tanpa mengubah nilai jual booking.
            </span>
            <strong className="font-mono">
              Setara {money(Math.round((Number(adminFeeAmount) || 0) * (adminFeeCurrency === "IDR" ? 1 : Number(adminFeeRate) || 0) * 100) / 100, "IDR")}
            </strong>
          </div>
        </div>
      )}
    </div>

    {/* PAYMENT TENOR & KURS KONTRAK SEMENTARA SECTION */}
    <div className="form-divider">
      <span>SKEMA PAYMENT TENOR &amp; KURS KONTRAK SEMENTARA (AUTO RATA-RATA SAAT PEMBAYARAN)</span>
    </div>

    <div style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: "10px", padding: "14px", marginBottom: "14px" }}>
      {/* KURS KONTRAK SEMENTARA */}
      <div className="tenor-kurs-grid">
        <div>
          <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#1e293b", marginBottom: "4px" }}>
            Kurs Kontrak Sementara (Patokan Awal {common.clientCurrency} ke IDR)
          </label>
          <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "11.5px", fontWeight: 800, color: "#64748b" }}>Rp</span>
            <input
              type="number"
              min="0.0001"
              step="0.0001"
              value={manualExchangeRate}
              onChange={(e) => setManualExchangeRate(e.target.value)}
              style={{
                fontFamily: "monospace",
                fontWeight: 700,
                fontSize: "13px",
                padding: "6px 10px",
                border: "1.5px solid #94a3b8",
                borderRadius: "6px",
                maxWidth: "140px",
                width: "100%",
              }}
              placeholder="e.g. 4250"
            />
            <span style={{ fontSize: "11px", color: "#64748b" }}>/ 1 {common.clientCurrency}</span>
          </div>
          <small style={{ display: "block", fontSize: "9.5px", color: "#475569", marginTop: "4px" }}>
            Berfungsi sebagai patokan awal sebelum pembayaran. Saat transaksi Pay In/Out masuk, kurs kontrak otomatis diperbarui mengikuti rata-rata kurs transaksi aktual.
          </small>
          <div style={{ display: "flex", gap: "5px", flexWrap: "wrap", marginTop: "6px" }}>
            <button
              type="button"
              onClick={() => setManualExchangeRate(String(DEFAULT_MANUAL_KURS.SAR))}
              style={{ padding: "2px 6px", fontSize: "10px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#f8fafc", cursor: "pointer" }}
            >
              SAR 4.250
            </button>
            <button
              type="button"
              onClick={() => setManualExchangeRate(String(DEFAULT_MANUAL_KURS.USD))}
              style={{ padding: "2px 6px", fontSize: "10px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#f8fafc", cursor: "pointer" }}
            >
              USD 16.250
            </button>
            <button
              type="button"
              onClick={() => setManualExchangeRate(String(getDefaultManualRate(common.clientCurrency)))}
              style={{ padding: "2px 6px", fontSize: "10px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#f8fafc", cursor: "pointer" }}
            >
              Reset Default
            </button>
          </div>
        </div>

        <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "10px 12px" }}>
          <span style={{ fontSize: "10px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            ESTIMASI NILAI KONTRAK DALAM RUPIAH:
          </span>
          <div style={{ fontSize: "16px", fontWeight: 800, fontFamily: "monospace", color: "#0f172a", marginTop: "3px" }}>
            {money(Math.round(activeTotalSell * (Number(manualExchangeRate) || getDefaultManualRate(common.clientCurrency))), "IDR")}
          </div>
          <small style={{ fontSize: "10px", color: "#64748b" }}>
            {money(activeTotalSell, common.clientCurrency)} × Rp {(Number(manualExchangeRate) || 1).toLocaleString("id-ID")}
          </small>
        </div>
      </div>

      {/* MODEL PAYMENT TENOR PRESETS */}
      <div style={{ marginBottom: "12px" }}>
        <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#1e293b", marginBottom: "6px" }}>
          Model Skema Pembayaran (Realisasi Kas &amp; Tenor):
        </label>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {[
            { id: "ACTUAL" as PaymentTenorType, label: "Aktual & Kurs Berlaku (Rekomendasi)", desc: "Sesuai kas masuk/keluar aktual tanpa batas % wajib" },
            { id: "1x" as PaymentTenorType, label: "1x Lunas (100%)", desc: "Langsung lunas di awal" },
            { id: "2x" as PaymentTenorType, label: "2x Termin (50% / 50%)", desc: "Jadwal opsional 50% / 50%" },
            { id: "3x" as PaymentTenorType, label: "3x Termin (30% / 40% / 30%)", desc: "Jadwal opsional 3 tahap" },
            { id: "4x" as PaymentTenorType, label: "4x Termin (25% x 4)", desc: "Jadwal opsional 4 tahap" },
            { id: "custom" as PaymentTenorType, label: "Custom Bebas", desc: "Tentukan sendiri termin & bobot" },
          ].map((preset) => {
            const isSel = tenorType === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setTenorType(preset.id)}
                style={{
                  padding: "6px 12px",
                  borderRadius: "6px",
                  border: isSel ? "2px solid #FF5A00" : "1px solid #cbd5e1",
                  background: isSel ? "#FFF7ED" : "#ffffff",
                  color: isSel ? "#E04E00" : "#334155",
                  fontWeight: isSel ? 700 : 500,
                  fontSize: "11px",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                }}
              >
                <span>{preset.label}</span>
                <span style={{ fontSize: "9px", color: isSel ? "#002B8F" : "#64748b" }}>{preset.desc}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SCHEDULE TABLE */}
      {(() => {
        const curSell = activeTotalSell;
        const rateNum = Math.max(0.0001, Number(manualExchangeRate) || getDefaultManualRate(common.clientCurrency));
        const liveTenor = computeTenorSchedule({
          totalOriginal: curSell,
          currency: common.clientCurrency,
          manualExchangeRate: rateNum,
          type: tenorType,
          startDate: common.invoiceDate || today(),
          customMilestones: tenorType === "custom" ? customMilestones : undefined,
        });

        if (tenorType === "ACTUAL") {
          return (
            <div style={{ border: "1px solid #bae6fd", borderRadius: "8px", background: "#f0f9ff", padding: "10px 14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div>
                  <strong style={{ fontSize: "11.5px", color: "#0369a1" }}>
                    Realisasi Mengikuti Pembayaran Aktual &amp; Kurs Berlaku
                  </strong>
                  <p style={{ margin: "3px 0 0", fontSize: "10.5px", color: "#475569" }}>
                    Tidak ada persentase wajib bayar per termin. Setiap kas yang diterima/dibayarkan akan otomatis memperbarui persentase realisasi dan kurs tertimbang secara faktual.
                  </p>
                </div>
                <div style={{ textAlign: "right", fontFamily: "monospace" }}>
                  <div style={{ fontSize: "12px", fontWeight: 800, color: "#0f172a" }}>
                    {money(curSell, common.clientCurrency)}
                  </div>
                  <div style={{ fontSize: "10px", color: "#0284c7", fontWeight: 700 }}>
                    Estimasi Kurs Acuan: {money(liveTenor.totalSellIdr, "IDR")}
                  </div>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div style={{ border: "1px solid #e2e8f0", borderRadius: "8px", overflow: "hidden" }}>
            <div style={{ background: "#f8fafc", padding: "6px 10px", fontSize: "10.5px", fontWeight: 700, color: "#334155", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Tabel Jadwal Termin Pembayaran ({liveTenor.tenorCount} Termin)</span>
              <span style={{ fontSize: "10px", color: "#64748b" }}>Tercetak rapi pada Invoice, Confirmation Letter &amp; Kwitansi</span>
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10.5px" }}>
              <thead>
                <tr style={{ background: "#f1f5f9", color: "#475569", borderBottom: "1px solid #cbd5e1" }}>
                  <th style={{ padding: "6px 10px", textAlign: "left", width: "65px" }}>TERMIN</th>
                  <th style={{ padding: "6px 10px", textAlign: "left" }}>KETERANGAN / TAHAP</th>
                  <th style={{ padding: "6px 10px", textAlign: "center", width: "135px" }}>JATUH TEMPO</th>
                  <th style={{ padding: "6px 10px", textAlign: "center", width: "70px" }}>BOBOT</th>
                  <th style={{ padding: "6px 10px", textAlign: "right" }}>NOMINAL ({common.clientCurrency})</th>
                  <th style={{ padding: "6px 10px", textAlign: "right" }}>SETARA IDR</th>
                </tr>
              </thead>
              <tbody>
                {liveTenor.milestones.map((m, idx) => (
                  <tr key={m.termin} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "6px 10px", fontWeight: 700, color: "#1e3a8a" }}>
                      Termin {m.termin}
                    </td>
                    <td style={{ padding: "6px 10px" }}>
                      {tenorType === "custom" ? (
                        <input
                          value={m.name}
                          onChange={(e) => {
                            const newName = e.target.value;
                            setCustomMilestones(prev => prev.map((cm, i) => i === idx ? { ...cm, name: newName } : cm));
                          }}
                          style={{ width: "100%", padding: "3px 6px", border: "1px solid #cbd5e1", borderRadius: "4px", fontSize: "10.5px" }}
                        />
                      ) : (
                        <span style={{ fontWeight: 600, color: "#0f172a" }}>{m.name}</span>
                      )}
                    </td>
                    <td style={{ padding: "6px 10px", textAlign: "center" }}>
                      <input
                        type="date"
                        value={m.dueDate}
                        onChange={(e) => {
                          const newDate = e.target.value;
                          if (tenorType === "custom") {
                            setCustomMilestones(prev => prev.map((cm, i) => i === idx ? { ...cm, dueDate: newDate } : cm));
                          }
                        }}
                        style={{ padding: "3px 6px", border: "1px solid #cbd5e1", borderRadius: "4px", fontSize: "10px", fontFamily: "monospace" }}
                      />
                    </td>
                    <td style={{ padding: "6px 10px", textAlign: "center", fontWeight: 700 }}>
                      {tenorType === "custom" ? (
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={m.percentage}
                          onChange={(e) => {
                            const newPct = Number(e.target.value) || 0;
                            setCustomMilestones(prev => prev.map((cm, i) => i === idx ? { ...cm, percentage: newPct } : cm));
                          }}
                          style={{ width: "55px", padding: "3px 4px", textAlign: "center", border: "1px solid #cbd5e1", borderRadius: "4px", fontSize: "10.5px" }}
                        />
                      ) : (
                        `${m.percentage}%`
                      )}
                    </td>
                    <td style={{ padding: "6px 10px", textAlign: "right", fontFamily: "monospace", fontWeight: 700 }}>
                      {money(m.amountOriginal, common.clientCurrency)}
                    </td>
                    <td style={{ padding: "6px 10px", textAlign: "right", fontFamily: "monospace", fontWeight: 700, color: "#0284c7" }}>
                      {money(m.amountBaseIdr, "IDR")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {tenorType === "custom" && (
              <div style={{ padding: "8px 10px", background: "#f8fafc", borderTop: "1px solid #e2e8f0", display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => {
                    const nextT = customMilestones.length + 1;
                    setCustomMilestones(prev => [
                      ...prev,
                      {
                        termin: nextT,
                        name: `Termin ${nextT}`,
                        percentage: 20,
                        dueDate: addDays(common.invoiceDate || today(), nextT * 14),
                        amountOriginal: 0,
                        amountBaseIdr: 0,
                      }
                    ]);
                  }}
                  style={{ fontSize: "10.5px", padding: "4px 8px", borderRadius: "4px", border: "1px solid #cbd5e1", background: "#ffffff", cursor: "pointer", fontWeight: 600 }}
                >
                  + Tambah Termin
                </button>
                {customMilestones.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setCustomMilestones(prev => prev.slice(0, prev.length - 1))}
                    style={{ fontSize: "10.5px", padding: "4px 8px", borderRadius: "4px", border: "1px solid #fca5a5", background: "#fef2f2", color: "#b91c1c", cursor: "pointer" }}
                  >
                    Hapus Termin Terakhir
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </div>

    {error&&<div className="form-error">{error}</div>}
    <div className="form-submit"><span>Sell and HPP are calculated automatically — no manual entry.</span><button type="submit" data-enter-approve="true" className="btn btn-primary" disabled={saving}>{saving?"Saving...":"Create booking"}<ArrowRight size={16}/></button></div>
  </form>;
}
function AccountForm({account,onSaved}:{account:Account|"new";onSaved:(s:string)=>void}) {const current=account==="new"?null:account;const [form,setForm]=useState({id:current?.id,code:current?.code||"",name:current?.name||"",type:current?.type||"ASSET",currency:current?.currency||"IDR",openingBalance:current?.openingBalance||"0"});const [error,setError]=useState("");const [saving,setSaving]=useState(false);const update=(key:string,value:string)=>setForm(f=>({...f,[key]:value}));const submit=async(e:FormEvent)=>{e.preventDefault();setSaving(true);setError("");try{const r=await apiFetch("/api/accounts",{method:current?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});const j=await r.json();if(!r.ok)throw new Error(j.error);onSaved(current?"Account updated.":"Account added.");}catch(err){setError(err instanceof Error?err.message:"Could not save account.");}finally{setSaving(false);}};return <form className="payment-form" onSubmit={submit}><div className="form-grid"><Field label="Account code"><input required value={form.code} onChange={e=>update("code",e.target.value)} placeholder="e.g. 1230"/></Field><Field label="Account type"><select value={form.type} onChange={e=>update("type",e.target.value)}>{["ASSET","INCOME","EXPENSE","LIABILITY","EQUITY"].map(x=><option key={x}>{x}</option>)}</select></Field><div className="full"><Field label="Account name"><input required value={form.name} onChange={e=>update("name",e.target.value)} placeholder="e.g. Bank BCA"/></Field></div><Field label="Currency"><select value={form.currency} onChange={e=>update("currency",e.target.value)}><option>IDR</option><option>SAR</option><option>USD</option></select></Field><Field label="Opening balance (IDR base)"><input type="number" step="0.01" value={form.openingBalance} onChange={e=>update("openingBalance",e.target.value)}/></Field></div>{error&&<div className="form-error">{error}</div>}<div className="form-submit"><span>Cash and bank accounts can be used for payments.</span><button type="submit" data-enter-approve="true" className="btn btn-primary" disabled={saving}>{saving?"Saving...":"Save account"}</button></div></form>;}
function PartyForm({party,existingParties=[],onSaved}:{party:Party|"client"|"vendor";existingParties?:Party[];onSaved:(s:string)=>void}) {
  const current = typeof party === "string" ? null : party;
  const kind: string = typeof party === "string" ? party : party.kind;
  const blank = { id: undefined as number | undefined, kind: "client" as string, name: "", code: "", status: "Active", email: "", phone: "", address: "", city: "", country: "Saudi Arabia", website: "", taxNumber: "", picName: "", picRole: "", picPhone: "", picEmail: "", billingAddress: "", paymentTerms: "30", preferredCurrency: "SAR", bankName: "", bankAccountName: "", bankAccountNumber: "" };
  const [form,setForm] = useState(() => current ? { ...blank, id: current.id, kind: current.kind, name: current.name, code: current.code, status: current.status, email: current.email || "", phone: current.phone || "", address: current.address || "", city: current.city || "", country: current.country || "", website: current.website || "", taxNumber: current.taxNumber || "", picName: current.picName || "", picRole: current.picRole || "", picPhone: current.picPhone || "", picEmail: current.picEmail || "", billingAddress: current.billingAddress || "", paymentTerms: String(current.paymentTerms ?? 30), preferredCurrency: current.preferredCurrency || "SAR", bankName: current.bankName || "", bankAccountName: current.bankAccountName || "", bankAccountNumber: current.bankAccountNumber || "" } : { ...blank, kind, code: kind === "client" ? "CL-" : "VN-" });
  const duplicateMatches = useMemo(
    () => findDuplicateParties(existingParties, { name: form.name, code: form.code, email: form.email, phone: form.phone, kind: form.kind }, current?.id ?? null),
    [existingParties, form.name, form.code, form.email, form.phone, form.kind, current?.id]
  );
  const [error,setError] = useState(""); const [saving,setSaving] = useState(false);
  const update = (key:string,value:string) => setForm(f=>({...f,[key]:value}));
  const submit = async (e:FormEvent) => {
    e.preventDefault(); setSaving(true); setError("");
    try {
      const r = await apiFetch("/api/parties", { method: current ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      onSaved(current ? "Company record updated." : "Company record added.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the record."); } finally { setSaving(false); }
  };
  return <form className="payment-form" onSubmit={submit}>
    {duplicateMatches.length > 0 && (
      <div style={{ marginBottom: "14px", padding: "10px 12px", borderRadius: "8px", border: "1px solid #fcd34d", background: "#fffbeb", color: "#92400e", fontSize: "12px" }}>
        <strong>Possible duplicate record in master table:</strong>{" "}
        {duplicateMatches.slice(0, 3).map((m) => `${m.name} (${m.code} · matched ${m.reasons.join("/")})`).join(", ")}. Review before saving to keep one customer/agent master record.
      </div>
    )}
    <div className="form-section-title"><span>COMPANY PROFILE</span></div>
    <div className="form-grid">
      <Field label="Company name"><input required value={form.name} onChange={e=>update("name",e.target.value)} placeholder="e.g. Al Madinah Travel"/></Field>
      <Field label="Code"><input required value={form.code} onChange={e=>update("code",e.target.value)} placeholder="e.g. CL-001"/></Field>
      <Field label="Type"><select value={form.kind} onChange={e=>update("kind",e.target.value)}><option value="client">Client / Agent</option><option value="vendor">Vendor / Supplier</option></select></Field>
      <Field label="Status"><select value={form.status} onChange={e=>update("status",e.target.value)}><option>Active</option><option>Inactive</option></select></Field>
    </div>
    <div className="form-grid" style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--line)" }}>
      <Field label="Email"><input type="email" value={form.email} onChange={e=>update("email",e.target.value)} placeholder="finance@company.com"/></Field>
      <Field label="Phone"><input value={form.phone} onChange={e=>update("phone",e.target.value)} placeholder="+966 12 555 0141"/></Field>
      <div className="full"><Field label="Address"><input value={form.address} onChange={e=>update("address",e.target.value)} placeholder="Street address"/></Field></div>
      <Field label="City"><input value={form.city} onChange={e=>update("city",e.target.value)} placeholder="e.g. Makkah"/></Field>
      <Field label="Country"><input value={form.country} onChange={e=>update("country",e.target.value)} placeholder="e.g. Saudi Arabia"/></Field>
      <Field label="Website"><input value={form.website} onChange={e=>update("website",e.target.value)} placeholder="company.com"/></Field>
      <Field label="Tax number / NPWP / VAT"><input value={form.taxNumber} onChange={e=>update("taxNumber",e.target.value)} placeholder="e.g. 310225884700003"/></Field>
    </div>
    <div className="form-section-title"><span>PIC INFO</span></div>
    <div className="form-grid">
      <Field label="PIC name"><input value={form.picName} onChange={e=>update("picName",e.target.value)} placeholder="Full name"/></Field>
      <Field label="Role / position"><input value={form.picRole} onChange={e=>update("picRole",e.target.value)} placeholder="e.g. Finance Manager"/></Field>
      <Field label="PIC phone"><input value={form.picPhone} onChange={e=>update("picPhone",e.target.value)} placeholder="+966 55 214 8890"/></Field>
      <Field label="PIC email"><input type="email" value={form.picEmail} onChange={e=>update("picEmail",e.target.value)} placeholder="name@company.com"/></Field>
    </div>
    <div className="form-section-title"><span>BILLING &amp; PAYMENT</span></div>
    <div className="form-grid">
      <div className="full"><Field label="Billing address"><input value={form.billingAddress} onChange={e=>update("billingAddress",e.target.value)} placeholder="Address used on statements and invoices"/></Field></div>
      <Field label="Payment terms" hint="Days"><input type="number" min="0" step="1" value={form.paymentTerms} onChange={e=>update("paymentTerms",e.target.value)}/></Field>
      <Field label="Preferred currency"><select value={form.preferredCurrency} onChange={e=>update("preferredCurrency",e.target.value)}><option>SAR</option><option>USD</option><option>IDR</option></select></Field>
    </div>
    <div className="form-grid" style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--line)" }}>
      <Field label="Bank name"><input value={form.bankName} onChange={e=>update("bankName",e.target.value)} placeholder="e.g. Al Rajhi Bank"/></Field>
      <Field label="Account name"><input value={form.bankAccountName} onChange={e=>update("bankAccountName",e.target.value)} placeholder="Name on the account"/></Field>
      <div className="full"><Field label="Account number / IBAN"><input value={form.bankAccountNumber} onChange={e=>update("bankAccountNumber",e.target.value)} placeholder="SA03 8000 0000 6080 1016 7519"/></Field></div>
    </div>
    {error&&<div className="form-error">{error}</div>}
    <div className="form-submit"><span>Billing data is used on statements and payment references.</span><button type="submit" data-enter-approve="true" className="btn btn-primary" disabled={saving}>{saving?"Saving...":"Save record"}<ArrowRight size={16}/></button></div>
  </form>;
}
function RemittanceForm({remittance,onSaved}:{remittance:Remittance|"new";onSaved:(s:string)=>void}) {
  const current = remittance === "new" ? null : remittance;
  const blank = { id: undefined as number | undefined, name: "", code: "RM-", status: "Active", email: "", phone: "", address: "", city: "", country: "Indonesia", picName: "", picRole: "", picPhone: "", picEmail: "", bankName: "", bankAccountName: "", bankAccountNumber: "", defaultRate: "", minAdminFee: "0", adminFeeCurrency: "IDR", minExchangeAmountSar: "0", feeNote: "" };
  const [form,setForm] = useState(() => current ? { ...blank, id: current.id, name: current.name, code: current.code, status: current.status, email: current.email || "", phone: current.phone || "", address: current.address || "", city: current.city || "", country: current.country || "", picName: current.picName || "", picRole: current.picRole || "", picPhone: current.picPhone || "", picEmail: current.picEmail || "", bankName: current.bankName || "", bankAccountName: current.bankAccountName || "", bankAccountNumber: current.bankAccountNumber || "", defaultRate: current.defaultRate || "", minAdminFee: String(current.minAdminFee ?? "0"), adminFeeCurrency: current.adminFeeCurrency || "IDR", minExchangeAmountSar: String(current.minExchangeAmountSar ?? "0"), feeNote: current.feeNote || "" } : blank);
  const [error,setError] = useState(""); const [saving,setSaving] = useState(false);
  const update = (key:string,value:string) => setForm(f=>({...f,[key]:value}));
  const submit = async (e:FormEvent) => {
    e.preventDefault(); setSaving(true); setError("");
    try {
      const r = await apiFetch("/api/remittances", { method: current ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      onSaved(current ? "Remittance updated." : "Remittance added.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); } finally { setSaving(false); }
  };
  return <form className="payment-form" onSubmit={submit}>
    <div className="form-section-title"><span>COMPANY PROFILE</span></div>
    <div className="form-grid">
      <Field label="Company name"><input required value={form.name} onChange={e=>update("name",e.target.value)} placeholder="e.g. ASIA Remittance"/></Field>
      <Field label="Code"><input required value={form.code} onChange={e=>update("code",e.target.value)} placeholder="e.g. RM-001"/></Field>
      <Field label="Status"><select value={form.status} onChange={e=>update("status",e.target.value)}><option>Active</option><option>Inactive</option></select></Field>
    </div>
    <div className="form-grid" style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--line)" }}>
      <Field label="Email"><input type="email" value={form.email} onChange={e=>update("email",e.target.value)} placeholder="ops@company.com"/></Field>
      <Field label="Phone"><input value={form.phone} onChange={e=>update("phone",e.target.value)} placeholder="+62 21 555 9900"/></Field>
      <div className="full"><Field label="Address"><input value={form.address} onChange={e=>update("address",e.target.value)} placeholder="Street address"/></Field></div>
      <Field label="City"><input value={form.city} onChange={e=>update("city",e.target.value)} placeholder="e.g. Jakarta"/></Field>
      <Field label="Country"><input value={form.country} onChange={e=>update("country",e.target.value)} placeholder="e.g. Indonesia"/></Field>
    </div>
    <div className="form-section-title"><span>PIC INFO</span></div>
    <div className="form-grid">
      <Field label="PIC name"><input value={form.picName} onChange={e=>update("picName",e.target.value)} placeholder="Full name"/></Field>
      <Field label="Role / position"><input value={form.picRole} onChange={e=>update("picRole",e.target.value)} placeholder="e.g. Settlement Officer"/></Field>
      <Field label="PIC phone"><input value={form.picPhone} onChange={e=>update("picPhone",e.target.value)} placeholder="+62 812 9900 1122"/></Field>
      <Field label="PIC email"><input type="email" value={form.picEmail} onChange={e=>update("picEmail",e.target.value)} placeholder="name@company.com"/></Field>
    </div>
    <div className="form-section-title"><span>PAYOUT &amp; SETTLEMENT (KURS &amp; MINIMAL BIAYA ADMIN)</span></div>
    <div className="form-grid">
      <Field label="Bank name"><input value={form.bankName} onChange={e=>update("bankName",e.target.value)} placeholder="e.g. Bank Central Asia"/></Field>
      <Field label="Account name"><input value={form.bankAccountName} onChange={e=>update("bankAccountName",e.target.value)} placeholder="Name on the account"/></Field>
      <div className="full"><Field label="Account number"><input value={form.bankAccountNumber} onChange={e=>update("bankAccountNumber",e.target.value)} placeholder="8990 1122 334"/></Field></div>
    </div>
    <div className="form-grid" style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--line)" }}>
      <Field label="Default rate (IDR / SAR)" hint="Kurs berlaku default"><input type="number" min="0" step="0.01" value={form.defaultRate} onChange={e=>update("defaultRate",e.target.value)} placeholder="e.g. 4650"/></Field>
      <Field label="Biaya admin minimal" hint="Wajib terpenuhi saat Req penukaran"><input type="number" min="0" step="0.01" value={form.minAdminFee} onChange={e=>update("minAdminFee",e.target.value)} placeholder="e.g. 100000"/></Field>
      <Field label="Mata uang biaya admin"><select value={form.adminFeeCurrency} onChange={e=>update("adminFeeCurrency",e.target.value)}><option value="IDR">IDR</option><option value="SAR">SAR</option><option value="USD">USD</option></select></Field>
      <Field label="Minimal penukaran cash (SAR)" hint="0 = tanpa minimal SAR"><input type="number" min="0" step="0.01" value={form.minExchangeAmountSar} onChange={e=>update("minExchangeAmountSar",e.target.value)} placeholder="e.g. 500"/></Field>
      <div className="full"><Field label="Fee / service note"><input value={form.feeNote} onChange={e=>update("feeNote",e.target.value)} placeholder="e.g. Jasa antar cash Riyal · min SAR 500"/></Field></div>
    </div>
    {error&&<div className="form-error">{error}</div>}
    <div className="form-submit"><span>Perusahaan mentransfer langsung ke rekening Remittance lalu Remittance mengantarkan cash Riyal ke Vendor.</span><button type="submit" data-enter-approve="true" className="btn btn-primary" disabled={saving}>{saving?"Saving...":"Save remittance"}<ArrowRight size={16}/></button></div>
  </form>;
}
function TransferLegs({data,onSaved}:{data:Data;onSaved:(s:string)=>void}) {
  const legs = [...(data.transfers || [])].sort((a,b) => b.sentDate.localeCompare(a.sentDate) || b.id - a.id);
  const legSel = useTableSelection<number>();
  const legIds = legs.map((l) => l.id);
  const copyDispatchSlip = async (leg: Transfer) => {
    const pay = data.payments.find((x) => x.id === leg.paymentId);
    const rem = data.remittances.find((x) => x.id === leg.remittanceId);
    const booking = data.bookings.find((x) => x.id === pay?.bookingId);
    const vendor = data.parties.find((x) => x.id === (leg.vendorId || pay?.partyId));
    const sarAmt = num(leg.requestedSarAmount) > 0 ? num(leg.requestedSarAmount) : pay ? num(pay.amount) : 0;
    const rateVal = num(leg.exchangeRate) > 0 ? num(leg.exchangeRate) : pay ? num(pay.actualRate) : 0;
    const admIdr = num(leg.adminFeeBaseIdr) > 0 ? num(leg.adminFeeBaseIdr) : pay ? computePaymentAdminFeeBaseIdr(pay) : 0;
    const invRef = leg.invoiceReference || (booking ? `INV-${booking.reference}` : "-");
    const addr = leg.vendorBillingAddress || [vendor?.billingAddress || vendor?.address, vendor?.city, vendor?.country].filter(Boolean).join(", ") || "-";
    const msg = [
      `*INSTRUKSI PENUKARAN & ANTAR CASH RIYAL SAUDI*`,
      `No. Referensi: ${pay?.number || "-"} · Tanggal: ${leg.sentDate}`,
      `Mitra Remittance: ${rem?.name || "-"}${rem?.bankName ? ` (${rem.bankName} · ${rem.bankAccountNumber || ""})` : ""}`,
      `Nominal Cash Riyal: SAR ${sarAmt.toLocaleString("en-US")} (Kurs: Rp ${rateVal.toLocaleString("id-ID")})`,
      `Pembayaran ke Remittance: ${pay ? money(pay.baseAmount) : "-"} · Biaya Admin: ${money(admIdr)}`,
      ``,
      `*DETAIL PENERIMA / VENDOR DI SAUDI*`,
      `Vendor: ${leg.vendorName || vendor?.name || "-"}`,
      `Alamat Billing / Titik Antar: ${addr}`,
      `Invoice / Booking Terkait: ${invRef}${booking ? ` (${booking.service} · ${booking.description})` : ""}`,
      `Note Pembayaran: ${leg.deliveryNote || leg.notes || `Pembayaran ${invRef}`}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(msg);
      onSaved("Instruksi pengantaran cash Riyal & alamat billing vendor disalin.");
    } catch {
      onSaved("Gagal menyalin ke clipboard.");
    }
  };
  if (!legs.length) return <Empty title="No delivery legs yet" detail="Pay Out with method Remittance creates a layered leg automatically." />;
  const activeLegs = legs.filter((l) => l.status !== "FAILED");
  const totalLegSar = activeLegs.reduce((s, l) => {
    const pay = data.payments.find((x) => x.id === l.paymentId);
    if (pay && isRemittanceAdminFeePayment(pay)) return s;
    const sarCash = num(l.requestedSarAmount) > 0 ? num(l.requestedSarAmount) : pay ? num(pay.amount) : 0;
    return s + sarCash;
  }, 0);
  const totalLegBaseIdr = activeLegs.reduce((s, l) => {
    const pay = data.payments.find((x) => x.id === l.paymentId);
    return s + (pay ? num(pay.baseAmount) : 0);
  }, 0);
  const totalLegAdminIdr = activeLegs.reduce((s, l) => {
    const pay = data.payments.find((x) => x.id === l.paymentId);
    const admIdr = num(l.adminFeeBaseIdr) > 0 ? num(l.adminFeeBaseIdr) : pay ? computePaymentAdminFeeBaseIdr(pay) : 0;
    return s + Math.max(0, admIdr);
  }, 0);
  return <>
    <div style={{ display: "flex", justifyContent: "flex-end", padding: "0 16px 10px" }}>
      <TableExportButton
        size="xs"
        disabled={!legs.length}
        getData={() => ({
          filename: `tamima-remittance-legs-${today()}`,
          sheetName: "Delivery Legs",
          title: "Remittance Saudi Cash Riyal Delivery Legs",
          subtitle: `${legs.length} pengiriman · Total Biaya Admin (IDR): ${money(totalLegAdminIdr)}`,
          headers: ["Pay Out", "Termin", "Invoice / Booking Ref", "Vendor", "Alamat Billing Vendor", "Remittance", "Cash Riyal (SAR)", "Kurs", "Bayar ke Remittance (IDR)", "Biaya Admin (IDR)", "Akun Penerima Biaya Admin", "Note Pembayaran", "Penerima", "Tanggal Kirim", "Tanggal Konfirmasi", "Status"],
          rows: [
            ...legs.map(leg => {
              const pay = data.payments.find(x => x.id === leg.paymentId);
              const isAdminFee = pay ? isRemittanceAdminFeePayment(pay) : false;
              const booking = data.bookings.find(x => x.id === pay?.bookingId);
              const vendor = leg.vendorName || data.parties.find(x => x.id === (leg.vendorId || pay?.partyId))?.name || "-";
              const sarCash = num(leg.requestedSarAmount) > 0 ? num(leg.requestedSarAmount) : pay ? num(pay.amount) : 0;
              const rateUsed = num(leg.exchangeRate) > 0 ? num(leg.exchangeRate) : pay ? num(pay.actualRate) : 0;
              const admIdr = num(leg.adminFeeBaseIdr) > 0 ? num(leg.adminFeeBaseIdr) : pay ? computePaymentAdminFeeBaseIdr(pay) : 0;
              const admAcc = pay ? (data.accounts.find(a => a.id === pay.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts, { isRemittance: true })) : null;
              return [
                pay?.number || "-",
                isAdminFee ? "Biaya Admin (Non-Booking)" : pay?.termin ? `Termin ${pay.termin}` : "-",
                isAdminFee ? "Non-Booking" : leg.invoiceReference || booking?.reference || "-",
                vendor,
                leg.vendorBillingAddress || "-",
                remitName(data, leg.remittanceId),
                sarCash,
                rateUsed,
                pay ? num(pay.baseAmount) : 0,
                admIdr,
                admIdr > 0 && admAcc ? `${admAcc.code} · ${admAcc.name}` : "-",
                leg.deliveryNote || leg.notes || "-",
                leg.recipientName || "-",
                leg.sentDate,
                leg.confirmedDate || "-",
                transferBadge(leg.status).label,
              ];
            }),
            [
              "TOTAL BIAYA ADMIN (IDR)",
              "",
              "",
              "",
              "",
              "",
              totalLegSar,
              "",
              totalLegBaseIdr,
              totalLegAdminIdr,
              "Total Biaya Admin Remittance",
              "",
              "",
              "",
              "",
              "",
            ],
          ],
        })}
      />
    </div>
    <BatchActionBar
      count={legSel.count}
      totalFiltered={legs.length}
      label="pengiriman"
      onSelectAll={() => legSel.toggleAll(legIds)}
      onClear={legSel.clear}
      onExportCsv={() => {
        const picked = legs.filter((l) => legSel.selectedSet.has(l.id));
        downloadBatchCsv(
          `tamima-remittance-selected-${today()}`,
          ["Pay Out", "Invoice / Ref", "Vendor", "Remittance", "Cash Riyal (SAR)", "Kurs", "Bayar (IDR)", "Biaya Admin (IDR)", "Tanggal", "Status"],
          picked.map((leg) => {
            const pay = data.payments.find((x) => x.id === leg.paymentId);
            const booking = data.bookings.find((x) => x.id === pay?.bookingId);
            const vendor = leg.vendorName || data.parties.find((x) => x.id === (leg.vendorId || pay?.partyId))?.name || "-";
            const sarCash = num(leg.requestedSarAmount) > 0 ? num(leg.requestedSarAmount) : pay ? num(pay.amount) : 0;
            const rateUsed = num(leg.exchangeRate) > 0 ? num(leg.exchangeRate) : pay ? num(pay.actualRate) : 0;
            const admIdr = num(leg.adminFeeBaseIdr) > 0 ? num(leg.adminFeeBaseIdr) : pay ? computePaymentAdminFeeBaseIdr(pay) : 0;
            return [pay?.number || "-", leg.invoiceReference || booking?.reference || "-", vendor, remitName(data, leg.remittanceId), sarCash, rateUsed, pay ? num(pay.baseAmount) : 0, admIdr, leg.sentDate, transferBadge(leg.status).label];
          })
        );
      }}
    />
    <div className="table-wrap"><table><thead><tr><th style={{ width: "32px", textAlign: "center" }}><input type="checkbox" aria-label="Pilih semua pengiriman" checked={legSel.areAllSelected(legIds)} onChange={() => legSel.toggleAll(legIds)} className="h-3.5 w-3.5 accent-[#FF5A00] cursor-pointer" /></th><th>Pay Out</th><th>Vendor, Billing &amp; Invoice</th><th>Remittance</th><th className="right">Cash Riyal (SAR)</th><th className="right">Kurs &amp; Bayar (IDR)</th><th className="right">Biaya Admin</th><th>Tanggal</th><th>Status</th><th style={{ width: "52px", textAlign: "center" }}>Aksi</th></tr></thead><tbody>{legs.map(leg => {
      const pay = data.payments.find(x => x.id === leg.paymentId);
      const isAdminFee = pay ? isRemittanceAdminFeePayment(pay) : false;
      const booking = data.bookings.find(x => x.id === pay?.bookingId);
      const vendorParty = data.parties.find(x => x.id === (leg.vendorId || pay?.partyId));
      const vendorLabel = leg.vendorName || vendorParty?.name || "—";
      const badge = transferBadge(leg.status);
      const sarAmt = num(leg.requestedSarAmount) > 0 ? num(leg.requestedSarAmount) : pay ? num(pay.amount) : 0;
      const rateUsed = num(leg.exchangeRate) > 0 ? num(leg.exchangeRate) : pay ? num(pay.actualRate) : 0;
      const admIdr = num(leg.adminFeeBaseIdr) > 0 ? num(leg.adminFeeBaseIdr) : pay ? computePaymentAdminFeeBaseIdr(pay) : 0;
      const admAcc = pay ? (data.accounts.find(a => a.id === pay.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts, { isRemittance: true })) : null;
      return <tr key={leg.id} className={legSel.isSelected(leg.id) ? "bg-orange-50/50" : undefined}>
        <td style={{ width: "32px", textAlign: "center" }}>
          <input type="checkbox" aria-label={`Pilih pengiriman ${pay?.number || leg.id}`} checked={legSel.isSelected(leg.id)} onChange={() => legSel.toggle(leg.id)} className="h-3.5 w-3.5 accent-[#002B8F] cursor-pointer" />
        </td>
        <td>
          <strong className="mono">{pay?.number || "—"}</strong>
          <small className="block-muted">{isAdminFee ? "Biaya Admin (Non-Booking)" : `Termin ${pay?.termin || "-"}`}</small>
        </td>
        <td style={{ maxWidth: "280px" }}>
          <strong className="mono">{isAdminFee ? "Non-Booking" : leg.invoiceReference || booking?.reference || "—"}</strong>
          <small className="block-muted">{vendorLabel}</small>
          {leg.vendorBillingAddress && <small className="block-muted" style={{ color: "#334155" }}>📍 {leg.vendorBillingAddress}</small>}
          {leg.deliveryNote && <small className="block-muted" style={{ fontStyle: "italic" }}>📝 {leg.deliveryNote}</small>}
          {leg.recipientName && <small className="block-muted" style={{ color: "#047857", fontWeight: 600 }}>Penerima: {leg.recipientName}</small>}
        </td>
        <td>{remitName(data, leg.remittanceId)}</td>
        <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
          {isAdminFee ? "—" : <strong>{money(sarAmt, "SAR")}</strong>}
        </td>
        <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
          <div>{pay ? money(pay.baseAmount) : "—"}</div>
          <small className="block-muted">@ Rp {rateUsed.toLocaleString("id-ID")}</small>
        </td>
        <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
          {admIdr > 0 ? <><strong style={{ color: "#b45309" }}>{money(admIdr)}</strong><small className="block-muted">{admAcc ? `${admAcc.code} ${admAcc.name}` : "COA 5920"}</small></> : "—"}
        </td>
        <td className="muted">{dateText(leg.sentDate)}{leg.confirmedDate && <small className="block-muted" style={{ color: "#047857", fontWeight: 600 }}>✓ {dateText(leg.confirmedDate)}</small>}</td>
        <td><Badge tone={badge.tone}>{badge.label}</Badge></td>
        <td style={{ width: "52px", textAlign: "center" }}>
          <div className="inline-flex items-center justify-center gap-1">
            {!isAdminFee && (
              <button
                type="button"
                onClick={() => copyDispatchSlip(leg)}
                title="Salin instruksi pengantaran cash Riyal"
                aria-label={`Salin instruksi ${pay?.number || leg.id}`}
                className={ROW_ICON_BTN_ACCENT}
              >
                <Copy size={13} />
              </button>
            )}
          </div>
        </td>
      </tr>;
    })}</tbody>
    <tfoot>
      <tr>
        <td colSpan={4} style={{ textAlign: "right", fontWeight: 800 }}>TOTAL REMITTANCE AKTIF ({activeLegs.length})</td>
        <td className="right" style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{money(totalLegSar, "SAR")}</td>
        <td className="right" style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{money(totalLegBaseIdr)}</td>
        <td className="right" style={{ fontWeight: 800, color: "#b45309", fontVariantNumeric: "tabular-nums" }}>{money(totalLegAdminIdr)}</td>
        <td colSpan={3} style={{ fontSize: "11px", color: "#475569" }}>Total Biaya Admin: {money(totalLegAdminIdr)}</td>
      </tr>
    </tfoot>
    </table></div>
  </>;
}
function DocumentsModule({data,onToast}:{data:Data;onToast:(s:string)=>void}) {
  const [documents,setDocuments]=useState<BookingDocument[]>([]);
  const [total,setTotal]=useState(0);
  const [page,setPage]=useState(1);
  const [type,setType]=useState("ALL");
  const [query,setQuery]=useState("");
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [composeType,setComposeType]=useState<DocumentKind|null>(null);
  const [presetBookingId,setPresetBookingId]=useState("");
  const [preview,setPreview]=useState<BookingDocument|null>(null);
  const [loadingPreviewId,setLoadingPreviewId]=useState<number|null>(null);
  const [showModernInvModal,setShowModernInvModal]=useState(false);
  const [esignSeed,setEsignSeed]=useState<InvoiceEsignDraftSeed|null>(null);
  const docSel = useTableSelection<number>();
  const pageSize=15;
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try {
      const params=new URLSearchParams({page:String(page),pageSize:String(pageSize)});
      if(type!=="ALL")params.set("type",type);
      if(query.trim())params.set("q",query.trim());
      const r=await apiFetch(`/api/documents?${params.toString()}`,{cache:"no-store"});
      const j=await r.json();if(!r.ok)throw new Error(j.error||"Unable to load documents.");
      setDocuments(j.documents||[]);setTotal(Number(j.total||0));
    } catch(err){setError(err instanceof Error?err.message:"Unable to load documents.");}
    finally{setLoading(false);}
  },[page,type,query]);
  useEffect(()=>{const timer=window.setTimeout(()=>{void load();},130);return()=>window.clearTimeout(timer);},[load]);
  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const id=params.get("bookingId");
    const payId=params.get("paymentId");
    const reqNew=params.get("new");
    if(id)setPresetBookingId(id);
    if(payId){
      const matchedPayment=data.payments.find(p=>String(p.id)===payId);
      if(matchedPayment){
        if(matchedPayment.bookingId&&!id)setPresetBookingId(String(matchedPayment.bookingId));
        if(reqNew==="receipt"){
          const rc=makeReceiptFromPayment(matchedPayment,data);
          setPreview({
            id:0,
            documentNumber:rc.receiptNumber,
            documentType:"RECEIPT",
            bookingId:matchedPayment.bookingId||0,
            partyId:matchedPayment.partyId,
            title:`Kwitansi · ${matchedPayment.number}`,
            description:matchedPayment.description,
            issueDate:matchedPayment.transactionDate,
            fileName:null,
            mimeType:null,
            fileSize:null,
            invoiceData:JSON.stringify(rc),
            createdAt:new Date().toISOString(),
          });
          return;
        }
      }
    }
    if(reqNew==="invoice"){setComposeType("INVOICE");}
    else if(reqNew==="receipt"){setComposeType("RECEIPT");}
    else if(reqNew==="cl"){setComposeType("CL");}
    else if(reqNew==="voucher"){setComposeType("VOUCHER");}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const pageCount=Math.max(1,Math.ceil(total/pageSize));
  const booking=(id:number)=>data.bookings.find(b=>b.id===id);
  const party=(id:number|null)=>data.parties.find(p=>p.id===id);
  const compose=(kind:DocumentKind)=>{setPresetBookingId("");setComposeType(kind);};
  const openPreview = async (doc: BookingDocument) => {
    if (doc.invoiceData) {
      setPreview(doc);
      return;
    }
    setLoadingPreviewId(doc.id);
    try {
      const r = await apiFetch(`/api/documents/${doc.id}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j.document) throw new Error(j.error || "Unable to load document snapshot.");
      setPreview(j.document as BookingDocument);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Unable to load document snapshot.");
    } finally {
      setLoadingPreviewId(null);
    }
  };
  const onSaved=(doc:BookingDocument)=>{setComposeType(null);onToast(`${doc.documentNumber} saved to booking documents.`);void load();if(doc.documentType==="INVOICE"||doc.documentType==="CL"||doc.documentType==="RECEIPT"||(doc.documentType==="VOUCHER"&&!doc.fileName))setPreview(doc);};
  const typeLabel=(t:string)=>({INVOICE:"Invoice",VOUCHER:"Voucher Reservasi",CL:"Confirmation Letter (CL)",RECEIPT:"Kwitansi (Receipt)",LETTER:"Letter",OTHER:"Other"}[t]||t);
  const tone=(t:string)=>t==="INVOICE"?"blue":t==="VOUCHER"?"purple":t==="CL"?"green":t==="RECEIPT"?"teal":t==="LETTER"?"warning":"neutral";
  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">OPERATIONS / BOOKING DOCUMENTS</div>
        <h1>Invoice &amp; Documents</h1>
        <p>Template resmi presisi cetak A4: Commercial Invoice, Confirmation Letter (CL), Kwitansi Kas, dan Voucher Reservasi (tanpa harga).</p>
      </div>
      <div className="action-row" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <button type="button" className="btn btn-outline" onClick={()=>setShowModernInvModal(true)} style={{ display: "inline-flex", alignItems: "center", gap: "6px", borderColor: "#F97316", color: "#C2410C", background: "#FFF7ED" }} title="Buka template Commercial Invoice / Official Receipt A4 Modern PT. TAMIMA JAYA WISATA"><Sparkles size={15}/> Template Modern A4</button>
        <button type="button" className="btn btn-outline" onClick={()=>compose("VOUCHER")} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><Printer size={15}/> Buat Voucher</button>
        <button type="button" className="btn btn-outline" onClick={()=>compose("RECEIPT")} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><ReceiptText size={15}/> Buat Kwitansi</button>
        <button type="button" className="btn btn-outline" onClick={()=>compose("CL")} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><FileBarChart2 size={15}/> Buat CL</button>
        <button type="button" className="btn btn-outline" onClick={()=>compose("OTHER")} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><Paperclip size={15}/> Upload Dokumen</button>
        <button type="button" className="btn btn-primary" onClick={()=>compose("INVOICE")} style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}><Plus size={16}/> Create Invoice</button>
      </div>
    </div>
    <div className="doc-summary"><div><span>Documents stored</span><strong>{total.toLocaleString("en-US")}</strong></div><div><span>Bookings</span><strong>{data.bookings.length}</strong></div><div className="doc-storage-note"><Download size={17}/><span>Template cetak presisi default A4 (210×297mm) dengan digital signature &amp; stempel resmi.</span></div></div>
    <section className="panel table-panel doc-list-panel"><div className="panel-heading"><div><h2>Booking document register</h2><p>Document number includes type, year, booking reference, and sequence.</p></div><div className="doc-filters"><select aria-label="Filter document type" value={type} onChange={e=>{setType(e.target.value);setPage(1);}}><option value="ALL">Semua Tipe Dokumen</option><option value="INVOICE">Invoice (Tagihan)</option><option value="CL">Confirmation Letter (CL)</option><option value="RECEIPT">Kwitansi Kas (Receipt)</option><option value="VOUCHER">Voucher Reservasi</option><option value="LETTER">Letter</option><option value="OTHER">Other</option></select><SearchBox value={query} onChange={v=>{setQuery(v);setPage(1);}}/><TableExportButton size="xs" disabled={!documents.length} getData={() => ({ filename: `tamima-documents-${today()}`, sheetName: "Documents", title: "Daftar Dokumen Booking", subtitle: `${documents.length} dokumen ditampilkan`, headers: ["No. Dokumen", "Tipe", "Judul", "Booking Ref", "Layanan", "Client / Agent", "Tanggal Terbit", "Mata Uang", "Nominal Total", "Nama File"], rows: documents.map(doc => { const b = booking(doc.bookingId); const p = party(doc.partyId); return [doc.documentNumber, typeLabel(doc.documentType), doc.title, b?.reference || "-", b?.service || "-", p?.name || "-", doc.issueDate, doc.invoiceCurrency || "-", doc.invoiceTotal ?? "-", doc.fileName || "-"]; }) })} /></div></div>
      {error&&<div className="form-error doc-error">{error}</div>}
      <BatchActionBar
        count={docSel.count}
        totalFiltered={documents.length}
        label="dokumen"
        onSelectAll={() => docSel.toggleAll(documents.map((d) => d.id))}
        onClear={docSel.clear}
        onExportCsv={() => {
          const picked = documents.filter((d) => docSel.selectedSet.has(d.id));
          downloadBatchCsv(
            `tamima-documents-selected-${today()}`,
            ["No. Dokumen", "Tipe", "Judul", "Booking Ref", "Layanan", "Client / Agent", "Tanggal Terbit", "Mata Uang", "Nominal Total", "Nama File"],
            picked.map((doc) => {
              const b = booking(doc.bookingId);
              const p = party(doc.partyId);
              return [doc.documentNumber, typeLabel(doc.documentType), doc.title, b?.reference || "-", b?.service || "-", p?.name || "-", doc.issueDate, doc.invoiceCurrency || "-", doc.invoiceTotal ?? "-", doc.fileName || "-"];
            })
          );
        }}
      />
      {loading?<div className="loading-state doc-loading"><div className="skeleton sk-block"/></div>:documents.length?<div className="table-wrap"><table><thead><tr><th style={{ width: "32px", textAlign: "center" }}><input type="checkbox" aria-label="Pilih semua dokumen" checked={docSel.areAllSelected(documents.map((d) => d.id))} onChange={() => docSel.toggleAll(documents.map((d) => d.id))} className="h-3.5 w-3.5 accent-[#FF5A00] cursor-pointer" /></th><th>Document number / type</th><th>Booking / product</th><th>Client / Agent</th><th>Date</th><th>File / total</th><th style={{ width: "106px", textAlign: "center" }}>Aksi</th></tr></thead><tbody>{documents.map(doc=>{const b=booking(doc.bookingId);const p=party(doc.partyId);let invoice:InvoiceSnapshot|null=null;if(doc.invoiceData&&doc.documentType==="INVOICE"){try{invoice=JSON.parse(doc.invoiceData);}catch{invoice=null;}}const canPreview=doc.documentType==="INVOICE"||doc.documentType==="CL"||doc.documentType==="RECEIPT"||(doc.documentType==="VOUCHER"&&Boolean(doc.hasInvoiceData||doc.invoiceData))||Boolean(doc.hasInvoiceData);const openEsign=()=>{const totalAmt=doc.invoiceTotal!=null?Number(doc.invoiceTotal):invoice?Number(invoice.total||0):Number(b?.sell||0);const invCur=doc.invoiceCurrency||invoice?.currency||b?.clientCurrency||b?.currency||"IDR";const lineItems=invoice&&Array.isArray(invoice.lineItems)?invoice.lineItems.slice(0,12).map(li=>{const c=computeLine(li);return {description:c.description||"-",quantity:c.quantity,unit:c.unit||"pax",price:c.price,discount:c.discount,total:c.lineTotal};}):b?[{description:b.description||b.service,quantity:1,unit:"paket",price:Number(b.sell||0),total:Number(b.sell||0)}]:[];setEsignSeed({documentId:doc.id,documentNumber:doc.documentNumber,bookingId:b?.id??doc.bookingId??null,bookingRef:b?.reference||"",clientName:p?.name||invoice?.customerCompany||invoice?.customerName||"-",serviceName:b?.service||doc.title||"Layanan",currency:invCur,grandTotal:totalAmt,issueDate:doc.issueDate||today(),dueDate:invoice?.dueDate||undefined,notes:invoice?.notes||doc.description||"",lineItems,defaultDirectorName:data.settings.companyProfile.signerName||"JITO",defaultDirectorTitle:"Direktur Utama"});};return <tr key={doc.id} className={docSel.isSelected(doc.id)?"bg-orange-50/50":undefined}><td style={{ width: "32px", textAlign: "center" }}><input type="checkbox" aria-label={`Pilih dokumen ${doc.documentNumber}`} checked={docSel.isSelected(doc.id)} onChange={() => docSel.toggle(doc.id)} className="h-3.5 w-3.5 accent-[#002B8F] cursor-pointer" /></td><td><div className="doc-number-cell"><strong className="mono">{doc.documentNumber}</strong><span><Badge tone={tone(doc.documentType)}>{typeLabel(doc.documentType)}</Badge></span><small>{doc.title}</small></div></td><td><strong className="mono">{b?.reference||"—"}</strong><small className="block-muted">{b?`${b.service} · ${b.description}`:"Booking unavailable"}</small></td><td>{p?.name||"—"}<small className="block-muted">{p?.code||""}</small></td><td className="muted">{dateText(doc.issueDate)}</td><td>{doc.documentType==="VOUCHER"&&!doc.fileName?<span className="muted">Voucher · Tanpa Harga</span>:doc.invoiceTotal!=null?<strong>{money(doc.invoiceTotal,doc.invoiceCurrency||"IDR")}</strong>:invoice?<strong>{money(invoice.total,invoice.currency)}</strong>:doc.fileName?<><span className="file-name-cell"><Paperclip size={13}/>{doc.fileName}</span><small className="block-muted">{formatBytes(doc.fileSize||0)}</small></>:"—"}</td><td style={{ width: "106px", textAlign: "center" }}><div className="inline-flex items-center justify-center gap-1">{canPreview?<><button type="button" disabled={loadingPreviewId===doc.id} onClick={()=>{void openPreview(doc);}} title="Pratinjau & Cetak A4" aria-label={`Pratinjau ${doc.documentNumber}`} className={ROW_ICON_BTN}><Eye size={13}/></button>{doc.documentType==="INVOICE"&&<button type="button" onClick={openEsign} title="E-Sign Approval Direksi" aria-label={`E-Sign Direksi ${doc.documentNumber}`} className={ROW_ICON_BTN_WARNING}><PenTool size={13}/></button>}{doc.documentType==="INVOICE"&&<a className={ROW_ICON_BTN_SUCCESS} href={`/api/documents/${doc.id}/export?format=xls`} title="Export Excel (XLS)" aria-label={`Export XLS ${doc.documentNumber}`}><FileSpreadsheet size={13}/></a>}</>:doc.fileName?<a className={ROW_ICON_BTN_ACCENT} href={`/api/documents/${doc.id}/file`} title="Unduh File" aria-label={`Unduh ${doc.fileName}`}><Download size={13}/></a>:<span className="muted">—</span>}</div></td></tr>;})}</tbody></table></div>:<Empty title="No booking documents yet" detail="Create an invoice, Confirmation Letter (CL), Kwitansi, Voucher Reservasi, or upload a booking file."/>}
      <div className="table-footer"><span>Showing {total?((page-1)*pageSize+1):0}–{Math.min(page*pageSize,total)} of {total} documents</span><div className="pagination"><button disabled={page<=1||loading} onClick={()=>setPage(x=>x-1)} aria-label="Previous page"><ChevronLeft size={16}/></button><span>{page} / {pageCount}</span><button disabled={page>=pageCount||loading} onClick={()=>setPage(x=>x+1)} aria-label="Next page"><ChevronRight size={16}/></button></div></div>
    </section>
    {composeType&&<Modal wide title={composeType==="INVOICE"?"Create booking invoice":composeType==="CL"?"Create Confirmation Letter (CL)":composeType==="RECEIPT"?"Create Cash Receipt (Kwitansi)":composeType==="VOUCHER"?"Buat Voucher Reservasi (Tanpa Harga)":"Upload booking document"} subtitle="Setiap dokumen terhubung nomor unik dan terkelompok sesuai data booking." onClose={()=>setComposeType(null)}><DocumentForm key={`${composeType}-${presetBookingId}`} data={data} initialKind={composeType} initialBookingId={presetBookingId} onSaved={onSaved}/></Modal>}
    {preview&&<InvoicePreview doc={preview} data={data} onClose={()=>setPreview(null)}/>}
    {showModernInvModal&&<Suspense fallback={<LazyModuleFallback />}><ModernInvoiceBuilderModal onClose={()=>setShowModernInvModal(false)} onToast={onToast}/></Suspense>}
    {esignSeed&&<Suspense fallback={null}><InvoiceEsignModal seed={esignSeed} onClose={()=>setEsignSeed(null)} onToast={onToast}/></Suspense>}
  </>;
}
function formatBytes(bytes:number){if(!bytes)return "";return bytes<1024*1024?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1024/1024).toFixed(1)} MB`;}
function plusDays(date:string,days:number){const d=new Date(`${date}T12:00:00`);d.setDate(d.getDate()+days);return d.toISOString().slice(0,10);}
function DocumentForm({data,initialKind,initialBookingId,onSaved}:{data:Data;initialKind:DocumentKind;initialBookingId:string;onSaved:(doc:BookingDocument)=>void}){
  const [documentType,setDocumentType]=useState<DocumentKind>(initialKind);
  const [bookingId,setBookingId]=useState(initialBookingId);
  const [partyId,setPartyId]=useState("");
  const [title,setTitle]=useState("");const [description,setDescription]=useState("");
  const [issueDate,setIssueDate]=useState(today());const [file,setFile]=useState<File|null>(null);
  const [saving,setSaving]=useState(false);const [error,setError]=useState("");
  const blankLine=():InvoiceLine=>({description:"",quantity:"1",unit:"pax",checkIn:"",checkOut:"",day:"1",price:"0",discount:"0"});
  const [lineItems,setLineItems]=useState<InvoiceLine[]>([blankLine()]);
  const [invoiceService, setInvoiceService] = useState<string>("LA B2B");
  const [invoicePackageInfo, setInvoicePackageInfo] = useState<InvoicePackageInfoMeta>({});
  const company=data.settings.companyProfile;
  const [invoice,setInvoice]=useState(()=>({invoiceDate:today(),dueDate:plusDays(today(),14),fxPair:"SAR" as InvoiceCurrency,fxRate:"",deposit:"0",poNumber:"",refPo:"",hcnResvNumber:"",customerName:"",customerCompany:"",customerCity:"",customerPoNote:"",sellerName:company.companyName,sellerLegalName:company.legalName,sellerRegistrationNumber:company.registrationNumber,sellerTaxNumber:company.taxNumber,sellerAddress:company.address,sellerCity:company.city,sellerCountry:company.country,sellerPostalCode:company.postalCode,sellerEmail:company.email,sellerPhone:company.phone,sellerFax:company.fax||"",sellerWebsite:company.website,bankName:company.bankName,bankAccountName:company.bankAccountName,bankAccountNumber:company.bankAccountNumber,iban:company.iban,invoiceFooter:company.invoiceFooter,productDetail:company.productDetail||"",terms:company.termsText||"",importantNotice:company.importantNotice||"",preparedBy:"",approvedBy:company.signerName||"",receivedBy:"",notes:""}));
  const [clDraft, setClDraft] = useState({
    groupName: "",
    departureDate: today(),
    returnDate: "",
    paymentDeadline: plusDays(today(), 14),
    notes: "",
  });
  const [receiptDraft, setReceiptDraft] = useState({
    paymentId: "",
    amount: "",
    currency: "IDR",
    paymentMethod: "Bank Transfer",
    termin: "",
    forPayment: "",
    notes: "",
  });
  const [voucherDraft, setVoucherDraft] = useState({
    hcnResvNumber: "",
    contactPersonName: "",
    contactPersonPhone: "",
    notes: "",
  });

  const selectedBooking=data.bookings.find(b=>b.id===Number(bookingId));
  const selectedBookingInPayments = useMemo(
    () => (selectedBooking ? data.payments.filter((p) => p.bookingId === selectedBooking.id && p.direction === "in" && !isPaymentVoidedOrReversal(p)) : []),
    [data.payments, selectedBooking]
  );

  useEffect(()=>{
    if(!selectedBooking)return;
    const client=data.parties.find(p=>p.id===selectedBooking.clientId) || null;
    const relatedPayments = data.payments.filter((p) => p.bookingId === selectedBooking.id);
    const inPayments = relatedPayments.filter((p) => p.direction === "in" && !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p) && !isAgentAdminFeeChargePayment(p));
    const builtInv = buildInvoiceFromBooking({ booking: selectedBooking, payments: relatedPayments, client, company, issueDate, feeLedger: data.feeLedger });
    const builtCl = buildClFromBooking({ booking: selectedBooking, payments: relatedPayments, client, company, letterDate: issueDate });
    const vendor = data.parties.find((p) => p.id === selectedBooking.vendorId) || null;
    const builtVoucher = buildVoucherFromBooking({ booking: selectedBooking, client, vendor, company, voucherDate: issueDate });
    const firstPay = inPayments[0] || null;
    const builtRc = buildReceiptFromBookingOrPayment({ booking: selectedBooking, payment: firstPay, payments: relatedPayments, party: client, company, feeLedger: data.feeLedger, receiptDate: issueDate });

    setPartyId(String(selectedBooking.clientId||""));
    const extractedPkg = extractPackageInfoFromBooking(selectedBooking);
    const pkgSummary = buildPackageInfoSummaryText(selectedBooking.service, extractedPkg);
    setInvoiceService(selectedBooking.service || "LA B2B");
    setInvoicePackageInfo(extractedPkg);
    const pair = normalizeInvoiceCurrency(sellCur(selectedBooking));
    setInvoice(v=>({
      ...v,
      fxPair: pair,
      fxRate: pair === "IDR" ? "1" : String(builtInv.fxRate || ""),
      deposit: String(builtInv.deposit || 0),
      invoiceDate: issueDate,
      dueDate: builtInv.dueDate || plusDays(issueDate, client?.paymentTerms || 14),
      customerName: builtInv.customerName,
      customerCompany: builtInv.customerCompany,
      customerCity: builtInv.customerCity,
      billToName: builtInv.billToName,
      billToAddress: builtInv.billToAddress,
      billToEmail: builtInv.billToEmail,
      billToTaxNumber: builtInv.billToTaxNumber,
      poNumber: "",
      refPo: selectedBooking.reference,
      hcnResvNumber: builtInv.hcnResvNumber || extractedPkg.tourCode || extractedPkg.pnrCode || "",
      productDetail: builtInv.productDetail || pkgSummary || company.productDetail || "",
      receivedBy: builtInv.receivedBy || client?.picName || client?.name || "",
    }));
    setLineItems(
      builtInv.lineItems.map((ln) => ({
        description: ln.description,
        quantity: String(ln.quantity),
        unit: ln.unit,
        checkIn: ln.checkIn || "",
        checkOut: ln.checkOut || "",
        day: String(ln.day),
        price: String(ln.price),
        discount: String(ln.discount),
      }))
    );
    setClDraft({
      groupName: builtCl.groupName,
      departureDate: builtCl.departureDate || selectedBooking.invoiceDate || issueDate,
      returnDate: builtCl.returnDate || "",
      paymentDeadline: builtCl.paymentDeadline || plusDays(issueDate, client?.paymentTerms || 14),
      notes: builtCl.notes || "",
    });
    setReceiptDraft({
      paymentId: firstPay ? String(firstPay.id) : "",
      amount: String(builtRc.amount || 0),
      currency: builtRc.currency || sellCur(selectedBooking),
      paymentMethod: firstPay?.method || "Bank Transfer",
      termin: firstPay?.termin ? String(firstPay.termin) : "",
      forPayment: builtRc.forPayment,
      notes: builtRc.notes,
    });
    setVoucherDraft({
      hcnResvNumber: builtVoucher.hcnResvNumber || "",
      contactPersonName: builtVoucher.contactPersonName || "",
      contactPersonPhone: builtVoucher.contactPersonPhone || "",
      notes: builtVoucher.notes || "",
    });

    if (documentType === "CL") {
      setTitle(`Confirmation Letter (CL) · ${selectedBooking.reference}`);
      setDescription(`Surat Konfirmasi Fasilitas & Layanan untuk booking ${selectedBooking.reference}`);
    } else if (documentType === "RECEIPT") {
      setTitle(`Kwitansi Kas (Receipt) · ${selectedBooking.reference}`);
      setDescription(`Kwitansi Pembayaran Kas/Bank untuk booking ${selectedBooking.reference}`);
    } else if (documentType === "VOUCHER") {
      setTitle(`Voucher Reservasi · ${selectedBooking.reference}`);
      setDescription(`Voucher Reservasi Check-In & Layanan (tanpa harga) untuk booking ${selectedBooking.reference}`);
    } else {
      setTitle(`Invoice · ${selectedBooking.reference}`);
      setDescription(`Invoice for ${selectedBooking.service} booking ${selectedBooking.reference}`);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[bookingId]);

  const handleSelectReceiptPayment = (payIdStr: string) => {
    if (!selectedBooking) return;
    const client = data.parties.find((p) => p.id === selectedBooking.clientId) || null;
    const relatedPayments = data.payments.filter((p) => p.bookingId === selectedBooking.id);
    const chosenPay = payIdStr ? relatedPayments.find((p) => String(p.id) === payIdStr) || null : null;
    const rc = buildReceiptFromBookingOrPayment({
      booking: selectedBooking,
      payment: chosenPay,
      payments: relatedPayments,
      party: chosenPay ? (data.parties.find((p) => p.id === chosenPay.partyId) || client) : client,
      company,
      feeLedger: data.feeLedger,
      receiptDate: issueDate,
    });
    setReceiptDraft({
      paymentId: payIdStr,
      amount: String(rc.amount || 0),
      currency: rc.currency,
      paymentMethod: chosenPay?.method || "Bank Transfer",
      termin: chosenPay?.termin ? String(chosenPay.termin) : "",
      forPayment: rc.forPayment,
      notes: rc.notes,
    });
  };

  const liveReceiptPreview = useMemo(() => {
    if (!selectedBooking || documentType !== "RECEIPT") return null;
    const client = data.parties.find((p) => p.id === selectedBooking.clientId) || null;
    const relatedPayments = data.payments.filter((p) => p.bookingId === selectedBooking.id);
    const chosenPay = receiptDraft.paymentId ? relatedPayments.find((p) => String(p.id) === receiptDraft.paymentId) || null : null;
    return buildReceiptFromBookingOrPayment({
      booking: selectedBooking,
      payment: chosenPay,
      payments: relatedPayments,
      party: chosenPay ? (data.parties.find((p) => p.id === chosenPay.partyId) || client) : client,
      company,
      feeLedger: data.feeLedger,
      receiptDate: issueDate,
      amount: receiptDraft.amount !== "" ? Number(receiptDraft.amount) : undefined,
      currency: receiptDraft.currency,
      paymentMethod: receiptDraft.paymentMethod,
      termin: receiptDraft.termin || null,
      forPayment: receiptDraft.forPayment || undefined,
      notes: receiptDraft.notes || undefined,
    });
  }, [selectedBooking, documentType, data.parties, data.payments, data.feeLedger, company, issueDate, receiptDraft]);

  const updateInvoice=(key:string,value:string)=>setInvoice(v=>({...v,[key]:value}));
  const parsedLines=lineItems.map((item,i)=>{
    const autoDay=nightsBetween(item.checkIn,item.checkOut);
    return computeLine({itemNo:String(i+1),description:item.description,quantity:Number(item.quantity),unit:item.unit,checkIn:item.checkIn,checkOut:item.checkOut,day:autoDay||Number(item.day)||1,price:Number(item.price),discount:Number(item.discount)});
  });
  const readFile=(selected:File)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("Could not read the selected device file."));reader.readAsDataURL(selected);});
  const submit=async(e:FormEvent)=>{
    e.preventDefault();setSaving(true);setError("");
    try{
      if(!bookingId)throw new Error("Choose a booking so the document number can be grouped correctly.");
      let fileData:string|undefined;
      if(documentType!=="INVOICE" && documentType!=="CL" && documentType!=="RECEIPT" && documentType!=="VOUCHER"){
        if(!file)throw new Error("Choose a file from your device to upload.");
        if(file.size>8*1024*1024)throw new Error("File must be 8 MB or smaller.");
        fileData=await readFile(file);
      }
      let invoiceDataObj: Record<string, unknown> | undefined = undefined;
      const bTenor = selectedBooking ? extractPaymentTenorFromBooking(selectedBooking) : undefined;
      const client = selectedBooking ? (data.parties.find((p) => p.id === selectedBooking.clientId) || null) : null;
      const vendor = selectedBooking ? (data.parties.find((p) => p.id === selectedBooking.vendorId) || null) : null;
      const relatedPayments = selectedBooking ? data.payments.filter((p) => p.bookingId === selectedBooking.id) : [];

      if (documentType === "INVOICE") {
        const pkgSummaryText = buildPackageInfoSummaryText(invoiceService, invoicePackageInfo);
        invoiceDataObj = {
          ...invoice,
          service: invoiceService || selectedBooking?.service || "LA B2B",
          packageInfo: invoicePackageInfo,
          productDetail: invoice.productDetail.trim() || pkgSummaryText || company.productDetail || "",
          paymentTenor: bTenor || undefined,
          manualExchangeRate: invoice.fxPair === "IDR" ? 1 : (Number(invoice.fxRate) || bTenor?.manualExchangeRate),
          invoiceDate:issueDate,
          currency:invoice.fxPair,
          lineItems:parsedLines,
          fxRate:invoice.fxPair === "IDR" ? 1 : (Number(invoice.fxRate) || bTenor?.manualExchangeRate || 0),
          deposit:Number(invoice.deposit)||0,
          logoData: company.logoData,
          stampData: company.stampData,
          signatureData: company.signatureData,
          signerName: company.signerName,
          signerRole: company.signerRole,
          signedAt: company.signatureData ? new Date().toISOString() : undefined,
        };
      } else if (documentType === "CL" && selectedBooking) {
        invoiceDataObj = buildClFromBooking({
          booking: selectedBooking,
          payments: relatedPayments,
          client,
          company,
          letterDate: issueDate,
          overrides: {
            groupName: clDraft.groupName.trim() || undefined,
            departureDate: clDraft.departureDate || undefined,
            returnDate: clDraft.returnDate || undefined,
            paymentDeadline: clDraft.paymentDeadline || undefined,
            notes: clDraft.notes.trim() || undefined,
          },
        }) as unknown as Record<string, unknown>;
      } else if (documentType === "VOUCHER" && selectedBooking) {
        invoiceDataObj = buildVoucherFromBooking({
          booking: selectedBooking,
          client,
          vendor,
          company,
          voucherDate: issueDate,
          overrides: {
            hcnResvNumber: normalizeHcnResvNumber(voucherDraft.hcnResvNumber) || undefined,
            contactPersonName: normalizeContactPersonName(voucherDraft.contactPersonName),
            contactPersonPhone: normalizeContactPersonPhone(voucherDraft.contactPersonPhone),
            notes: voucherDraft.notes.trim() || undefined,
          },
        }) as unknown as Record<string, unknown>;
      } else if (documentType === "RECEIPT" && selectedBooking) {
        const chosenPay = receiptDraft.paymentId ? relatedPayments.find((p) => String(p.id) === receiptDraft.paymentId) || null : null;
        invoiceDataObj = buildReceiptFromBookingOrPayment({
          booking: selectedBooking,
          payment: chosenPay,
          payments: relatedPayments,
          party: chosenPay ? (data.parties.find((p) => p.id === chosenPay.partyId) || client) : client,
          company,
          feeLedger: data.feeLedger,
          receiptDate: issueDate,
          amount: receiptDraft.amount !== "" ? Number(receiptDraft.amount) : undefined,
          currency: receiptDraft.currency,
          paymentMethod: receiptDraft.paymentMethod,
          termin: receiptDraft.termin || null,
          forPayment: receiptDraft.forPayment.trim() || undefined,
          notes: receiptDraft.notes.trim() || undefined,
        }) as unknown as Record<string, unknown>;
      }

      const payload: Record<string, unknown> = {
        documentType,
        bookingId,
        partyId: partyId || null,
        title,
        description,
        issueDate,
        fileName: file?.name,
        fileData,
        invoiceData: invoiceDataObj,
      };
      if (documentType === "VOUCHER" && invoiceDataObj) {
        payload.voucherData = invoiceDataObj;
      }
      if (documentType === "RECEIPT" && receiptDraft.paymentId) {
        payload.paymentId = Number(receiptDraft.paymentId);
      }

      const r=await apiFetch("/api/documents",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const j=await r.json();if(!r.ok)throw new Error(j.error||"Unable to save document.");
      onSaved(j.document as BookingDocument);
    }catch(err){setError(err instanceof Error?err.message:"Unable to save document.");}
    finally{setSaving(false);}
  };
  return <form className="payment-form document-form" onSubmit={submit}>
    <div className="form-grid">
      <Field label="Document type">
        <select value={documentType} onChange={e=>{
          const k = e.target.value as DocumentKind;
          setDocumentType(k);
          setFile(null);
          if (selectedBooking) {
            if (k === "CL") {
              setTitle(`Confirmation Letter (CL) · ${selectedBooking.reference}`);
              setDescription(`Surat Konfirmasi Fasilitas & Layanan untuk booking ${selectedBooking.reference}`);
            } else if (k === "RECEIPT") {
              setTitle(`Kwitansi Kas (Receipt) · ${selectedBooking.reference}`);
              setDescription(`Kwitansi Pembayaran Kas/Bank untuk booking ${selectedBooking.reference}`);
            } else if (k === "VOUCHER") {
              setTitle(`Voucher Reservasi · ${selectedBooking.reference}`);
              setDescription(`Voucher Reservasi Check-In & Layanan (tanpa harga) untuk booking ${selectedBooking.reference}`);
            } else if (k === "INVOICE") {
              setTitle(`Invoice · ${selectedBooking.reference}`);
              setDescription(`Invoice for ${selectedBooking.service} booking ${selectedBooking.reference}`);
            }
          }
        }}>
          <option value="INVOICE">Invoice (Tagihan Komersial A4)</option>
          <option value="CL">Confirmation Letter (CL A4)</option>
          <option value="RECEIPT">Kwitansi Kas (Cash Receipt A4)</option>
          <option value="VOUCHER">Voucher Reservasi (Tanpa Harga A4)</option>
          <option value="LETTER">Letter (Upload File)</option>
          <option value="OTHER">Other (Upload File)</option>
        </select>
      </Field>
      <Field label="Booking / Reference"><select required value={bookingId} onChange={e=>setBookingId(e.target.value)}><option value="">Select booking</option>{data.bookings.map(b=><option key={b.id} value={b.id}>{b.reference} · {getServiceDisplayLabel(b.service)} · {partyNameFor(data,b.clientId)}</option>)}</select></Field>
      <Field label="Related client / vendor"><select value={partyId} onChange={e=>setPartyId(e.target.value)}><option value="">Select from booking</option>{data.parties.map(p=><option key={p.id} value={p.id}>{p.name} · {p.kind}</option>)}</select></Field>
      <Field label={documentType==="INVOICE"?"Invoice date":"Document date"}><input type="date" required value={issueDate} onChange={e=>{setIssueDate(e.target.value);updateInvoice("invoiceDate",e.target.value);}}/></Field>
      <div className="full"><Field label="Document title"><input required value={title} onChange={e=>setTitle(e.target.value)} placeholder={documentType==="INVOICE"?"Invoice title":documentType==="CL"?"Confirmation Letter title":documentType==="RECEIPT"?"Kwitansi title":documentType==="VOUCHER"?"Voucher Reservasi title":"e.g. Hotel voucher / Umrah group CL"}/></Field></div>

      {documentType === "CL" && (
        <>
          <div className="full" style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "10px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
            <div>
              <strong style={{ fontSize: "11.5px", color: "#0f284e", display: "block" }}>
                Template Confirmation Letter (CL) Tersinkronisasi Data Booking
              </strong>
              <span style={{ fontSize: "10.5px", color: "#64748b" }}>
                Spesifikasi hotel/kamar, tiket, armada, paket LA B2B, jadwal termin &amp; kas terbayar ditarik otomatis.
              </span>
            </div>
            <span style={{ fontSize: "10px", fontWeight: 700, padding: "3px 8px", borderRadius: "4px", background: "#e0f2fe", color: "#0369a1", whiteSpace: "nowrap" }}>
              Cetak Standar A4
            </span>
          </div>
          <div className="full"><Field label="Nama Paket / Grup Layanan"><input value={clDraft.groupName} onChange={(e) => setClDraft((prev) => ({ ...prev, groupName: e.target.value }))} placeholder="Otomatis dari deskripsi / nama paket booking"/></Field></div>
          <Field label="Tanggal Mulai / Check-in / Berangkat"><input type="date" value={clDraft.departureDate} onChange={(e) => { const nextDep = e.target.value; setClDraft((prev) => ({ ...prev, departureDate: nextDep, returnDate: prev.returnDate && nextDep && prev.returnDate < nextDep ? nextDep : prev.returnDate })); }}/></Field>
          <Field label="Tanggal Selesai / Check-out / Pulang" hint={clDraft.departureDate && clDraft.returnDate ? `Durasi: ${computeDurationDays(clDraft.departureDate, clDraft.returnDate, 1)} Hari` : undefined}><input type="date" min={clDraft.departureDate || undefined} value={clDraft.returnDate} onChange={(e) => { const nextRet = e.target.value; setClDraft((prev) => ({ ...prev, returnDate: prev.departureDate && nextRet && nextRet < prev.departureDate ? prev.departureDate : nextRet })); }}/></Field>
          <Field label="Batas Waktu Pelunasan"><input type="date" value={clDraft.paymentDeadline} onChange={(e) => setClDraft((prev) => ({ ...prev, paymentDeadline: e.target.value }))}/></Field>
          <div className="full"><Field label="Catatan Konfirmasi"><textarea rows={2} value={clDraft.notes} onChange={(e) => setClDraft((prev) => ({ ...prev, notes: e.target.value }))}/></Field></div>
        </>
      )}

      {documentType === "RECEIPT" && (
        <>
          <div className="full" style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "10px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
            <div>
              <strong style={{ fontSize: "11.5px", color: "#0f284e", display: "block" }}>
                Template Kwitansi Kas (Cash Receipt) Tersinkronisasi Mutasi
              </strong>
              <span style={{ fontSize: "10.5px", color: "#64748b" }}>
                Pilih transaksi pembayaran masuk aktual dari booking ini atau isi nominal penerimaan kas manual.
              </span>
            </div>
            <span style={{ fontSize: "10px", fontWeight: 700, padding: "3px 8px", borderRadius: "4px", background: "#fff7ed", color: "#c2410c", whiteSpace: "nowrap" }}>
              Cetak Standar A4
            </span>
          </div>
          <div className="full">
            <Field label="Pilih Referensi Transaksi Pay In">
              <select value={receiptDraft.paymentId} onChange={(e) => handleSelectReceiptPayment(e.target.value)}>
                <option value="">Input Nominal Manual / Akumulasi Booking</option>
                {selectedBookingInPayments.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.number} · {dateText(p.transactionDate)} · {money(p.amount, p.currency)} {p.termin ? `(Termin ${p.termin})` : ""}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Nominal Kwitansi">
            <input required type="number" step="0.01" min="0" value={receiptDraft.amount} onChange={(e) => setReceiptDraft((prev) => ({ ...prev, amount: e.target.value }))}/>
          </Field>
          <Field label="Mata Uang">
            <select value={receiptDraft.currency} onChange={(e) => setReceiptDraft((prev) => ({ ...prev, currency: e.target.value }))}>
              <option value="SAR">SAR</option>
              <option value="USD">USD</option>
              <option value="IDR">IDR</option>
            </select>
          </Field>
          <Field label="Metode Pembayaran">
            <select value={receiptDraft.paymentMethod} onChange={(e) => setReceiptDraft((prev) => ({ ...prev, paymentMethod: e.target.value }))}>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cash">Cash</option>
              <option value="Remittance">Remittance</option>
              <option value="Card">Card</option>
            </select>
          </Field>
          <Field label="Termin ke- (Opsional)">
            <input type="number" min="1" value={receiptDraft.termin} onChange={(e) => setReceiptDraft((prev) => ({ ...prev, termin: e.target.value }))} placeholder="Misal: 1"/>
          </Field>
          <div className="full">
            <Field label="Untuk Pembayaran (Keterangan Kwitansi)">
              <input value={receiptDraft.forPayment} onChange={(e) => setReceiptDraft((prev) => ({ ...prev, forPayment: e.target.value }))} placeholder="Keterangan resmi tujuan pembayaran"/>
            </Field>
          </div>
          {liveReceiptPreview && (
            <div className="full" style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "8px", padding: "10px 14px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px", fontSize: "11px" }}>
              <div><span style={{ color: "#15803d", display: "block", fontSize: "10px" }}>TOTAL TAGIHAN BOOKING</span><strong>{money(liveReceiptPreview.totalBill, liveReceiptPreview.currency)}</strong></div>
              <div><span style={{ color: "#15803d", display: "block", fontSize: "10px" }}>AKUMULASI TERBAYAR</span><strong>{money(liveReceiptPreview.paidAmount, liveReceiptPreview.currency)}</strong></div>
              <div><span style={{ color: liveReceiptPreview.balanceDue > 0 ? "#c2410c" : "#15803d", display: "block", fontSize: "10px" }}>SISA TAGIHAN (SALDO)</span><strong>{money(liveReceiptPreview.balanceDue, liveReceiptPreview.currency)}</strong></div>
            </div>
          )}
        </>
      )}

      {documentType === "VOUCHER" && (
        <>
          <div className="full" style={{ background: "var(--navy-tint)", border: "1px solid #C7D9FA", borderRadius: "8px", padding: "10px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <div>
              <strong style={{ fontSize: "11.5px", color: "var(--navy)", display: "block" }}>
                Template Voucher Reservasi Resmi (Tanpa Informasi Harga)
              </strong>
              <span style={{ fontSize: "10.5px", color: "var(--muted)" }}>
                Menampilkan HCN / RESV Number, Contact Person (Nama &amp; No.), dan detail reservasi tanpa nominal biaya atau harga apa pun.
              </span>
            </div>
            <span style={{ fontSize: "10px", fontWeight: 700, padding: "3px 8px", borderRadius: "4px", background: "var(--navy)", color: "#FFFFFF", whiteSpace: "nowrap" }}>
              Cetak Standar A4
            </span>
          </div>
          <Field label="HCN / RESV Number"><input type="text" maxLength={120} value={voucherDraft.hcnResvNumber} onChange={(e) => setVoucherDraft((prev) => ({ ...prev, hcnResvNumber: e.target.value }))} placeholder="cth: HCN-882910-MAK"/></Field>
          <Field label="Nama Contact Person"><input type="text" maxLength={120} value={voucherDraft.contactPersonName} onChange={(e) => setVoucherDraft((prev) => ({ ...prev, contactPersonName: e.target.value }))} placeholder="Nama PIC check-in / pimpinan rombongan"/></Field>
          <Field label="No. Telp / WA Contact Person"><input type="text" maxLength={80} value={voucherDraft.contactPersonPhone} onChange={(e) => setVoucherDraft((prev) => ({ ...prev, contactPersonPhone: e.target.value }))} placeholder="cth: +62 812-3456-7890"/></Field>
          <div className="full"><Field label="Catatan Operasional Voucher"><textarea rows={2} value={voucherDraft.notes} onChange={(e) => setVoucherDraft((prev) => ({ ...prev, notes: e.target.value }))} placeholder="Catatan check-in, tipe tempat tidur, atau instruksi layanan (tanpa nominal harga)"/></Field></div>
        </>
      )}

      {documentType!=="INVOICE"&&documentType!=="CL"&&documentType!=="RECEIPT"&&documentType!=="VOUCHER"&&<><div className="full"><Field label="Description / notes"><textarea rows={2} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Optional document description"/></Field></div><div className="full"><Field label="Choose file from device (PDF, image, Word, Excel, text · max 8 MB)"><input required type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,application/pdf,image/png,image/jpeg,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/></Field>{file&&<small className="local-file-hint"><Check size={13}/> {file.name} · {formatBytes(file.size)} — ready to store with this booking.</small>}</div></>}
    </div>
    {documentType==="INVOICE"&&<Suspense fallback={<LazyModuleFallback />}><InvoiceForm header={invoice} onHeaderChange={(patch)=>Object.entries(patch).forEach(([key,value])=>updateInvoice(key,String(value)))} rows={lineItems} onRowsChange={setLineItems} bookingLabel={selectedBooking?`${selectedBooking.reference} · ${selectedBooking.service}`:""} service={invoiceService} onServiceChange={setInvoiceService} packageInfo={invoicePackageInfo} onPackageInfoChange={(patch)=>setInvoicePackageInfo((prev)=>({...prev,...patch}))}/></Suspense>}
    {error&&<div className="form-error">{error}</div>}
    <div className="form-submit"><span>{documentType==="INVOICE"||documentType==="CL"||documentType==="RECEIPT"||documentType==="VOUCHER"?"Template presisi cetak default kertas A4. Cetak PDF atau export langsung setelah disimpan.":"File is stored securely with the linked booking."}</span><button type="submit" data-enter-approve="true" className="btn btn-primary" disabled={saving}>{saving?"Saving...":documentType==="INVOICE"?"Save invoice":documentType==="CL"?"Save Confirmation Letter":documentType==="RECEIPT"?"Save Kwitansi":documentType==="VOUCHER"?"Save Voucher Reservasi":"Upload & save"}<ArrowRight size={16}/></button></div>
  </form>;
}

function partyNameFor(data:Data,id:number|null){return data.parties.find(p=>p.id===id)?.name||"—";}
function InvoicePreview({doc,data,onClose}:{doc:BookingDocument;data:Data;onClose:()=>void}){
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = doc.invoiceData ? JSON.parse(doc.invoiceData) : null;
  } catch {
    parsed = null;
  }

  const linkedBooking = data.bookings.find((b) => b.id === doc.bookingId) || null;
  const siblingBundle = linkedBooking ? buildBookingDocumentsBundle(linkedBooking, data) : null;

  const defaultTab =
    doc.documentType === "CL"
      ? "CL"
      : doc.documentType === "RECEIPT"
        ? "RECEIPT"
        : doc.documentType === "VOUCHER"
          ? "VOUCHER"
          : "INVOICE";
  const inv = (doc.documentType === "INVOICE" && parsed) ? normalizeInvoice(parsed) : siblingBundle?.invoiceData;
  const cl = (doc.documentType === "CL" && parsed) ? normalizeConfirmationLetter(parsed) : siblingBundle?.clData;
  const rc = (doc.documentType === "RECEIPT" && parsed) ? normalizeCashReceipt(parsed) : siblingBundle?.receiptData;
  const vch = (doc.documentType === "VOUCHER" && parsed) ? normalizeReservationVoucher(parsed) : siblingBundle?.voucherData;

  return (
    <Suspense fallback={null}>
      <DocumentTemplateViewerModal
        defaultType={defaultTab}
        documentNumber={doc.documentNumber}
        invoiceData={inv}
        clData={cl}
        receiptData={rc}
        voucherData={vch}
        vendorInfo={siblingBundle?.vendorInfo}
        initialDesign={data?.settings?.documentDesign}
        onClose={onClose}
      />
    </Suspense>
  );
}

function PngUploader({
  label,
  description,
  value,
  onChange,
  aspectRatioHint,
  previewHeight = 60,
}: {
  label: string;
  description: string;
  value?: string;
  onChange: (val: string) => void;
  aspectRatioHint: string;
  previewHeight?: number;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const processFile = (file: File) => {
    setUploadError("");
    if (file.type !== "image/png" && !file.name.toLowerCase().endsWith(".png")) {
      setUploadError("Harap pilih file dengan format PNG (.png)");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setUploadError("Ukuran file maksimal 3 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      if (result) onChange(result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div style={{ background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
        <div>
          <strong style={{ fontSize: "12px", color: "#17263e", display: "block", fontWeight: 700 }}>{label}</strong>
          <small style={{ fontSize: "10px", color: "#748196", lineHeight: 1.4, display: "block", marginTop: "2px" }}>{description}</small>
        </div>
        <span style={{ fontSize: "9px", background: "#f0f4f9", color: "#3a567c", fontWeight: 750, padding: "2px 6px", borderRadius: "4px", whiteSpace: "nowrap" }}>
          PNG Only
        </span>
      </div>

      {Boolean(value) ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div
            style={{
              padding: "12px",
              background: "repeating-conic-gradient(#f1f4f9 0% 25%, #ffffff 0% 50%) 50% / 14px 14px",
              border: "1px solid #e1e7ef",
              borderRadius: "6px",
              display: "grid",
              placeItems: "center",
              minHeight: `${previewHeight + 20}px`,
            }}
          >
            <img src={value} alt={label} loading="lazy" decoding="async" style={{ maxHeight: `${previewHeight}px`, maxWidth: "100%", objectFit: "contain" }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "10px", color: "#16825c", fontWeight: 650 }}>✓ Gambar PNG aktif</span>
            <div style={{ display: "flex", gap: "6px" }}>
              <button
                type="button"
                className="btn btn-outline"
                style={{ height: "26px", padding: "0 8px", fontSize: "10px" }}
                onClick={() => fileInputRef.current?.click()}
              >
                Ganti
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ height: "26px", padding: "0 8px", fontSize: "10px", color: "#b34335" }}
                onClick={() => onChange("")}
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.[0]) processFile(e.dataTransfer.files[0]);
          }}
          onClick={() => fileInputRef.current?.click()}
          style={{
            border: `2px dashed ${dragOver ? "#FF5A00" : "#cbd5e1"}`,
            background: dragOver ? "#FFF7ED" : "#f8fafc",
            borderRadius: "6px",
            padding: "16px 12px",
            textAlign: "center",
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          <Upload size={20} style={{ color: "#64748b", margin: "0 auto 6px", display: "block" }} />
          <strong style={{ fontSize: "11px", display: "block", color: "#1e293b" }}>Upload file PNG</strong>
          <small style={{ fontSize: "10px", color: "#64748b", display: "block", marginTop: "2px" }}>
            {aspectRatioHint} · maks 3 MB
          </small>
        </div>
      )}

      {uploadError && <div style={{ color: "#b34335", fontSize: "10px", fontWeight: 600 }}>{uploadError}</div>}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png"
        style={{ display: "none" }}
        onChange={(e) => {
          if (e.target.files?.[0]) {
            processFile(e.target.files[0]);
            e.target.value = "";
          }
        }}
      />
    </div>
  );
}

function ESignStudio({
  signatureData,
  signerName,
  signerRole,
  stampData,
  onSave,
}: {
  signatureData?: string;
  signerName?: string;
  signerRole?: string;
  stampData?: string;
  onSave: (patch: { signatureData: string; signerName: string; signerRole: string }) => void;
}) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [name, setName] = useState(signerName || "");
  const [role, setRole] = useState(signerRole || "");
  const [typeText, setTypeText] = useState(signerName || "");
  const [selectedFont, setSelectedFont] = useState<"brush" | "script" | "casual">("brush");
  const [penColor, setPenColor] = useState<string>("#0f284e");
  const [isDrawing, setIsDrawing] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [previewSig, setPreviewSig] = useState<string>(signatureData || "");
  const [sigError, setSigError] = useState("");

  useEffect(() => {
    if (signatureData) setPreviewSig(signatureData);
    if (signerName) setName(signerName);
    if (signerRole) setRole(signerRole);
  }, [signatureData, signerName, signerRole]);

  const startDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const applyDrawn = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    setPreviewSig(dataUrl);
    onSave({ signatureData: dataUrl, signerName: name, signerRole: role });
  };

  const generateTypedSignature = () => {
    if (!typeText.trim()) return;
    const offCanvas = document.createElement("canvas");
    offCanvas.width = 420;
    offCanvas.height = 140;
    const ctx = offCanvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, offCanvas.width, offCanvas.height);
    ctx.fillStyle = penColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    let fontStyle = "italic 44px 'Brush Script MT', cursive, sans-serif";
    if (selectedFont === "script") fontStyle = "italic 42px 'Great Vibes', 'Segoe Script', cursive, sans-serif";
    if (selectedFont === "casual") fontStyle = "italic 38px 'Comic Sans MS', 'Caveat', cursive, sans-serif";

    ctx.font = fontStyle;
    ctx.fillText(typeText.trim(), offCanvas.width / 2, offCanvas.height / 2);

    ctx.strokeStyle = penColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(offCanvas.width * 0.22, offCanvas.height * 0.76);
    ctx.quadraticCurveTo(offCanvas.width * 0.5, offCanvas.height * 0.88, offCanvas.width * 0.78, offCanvas.height * 0.74);
    ctx.stroke();

    const dataUrl = offCanvas.toDataURL("image/png");
    setPreviewSig(dataUrl);
    onSave({ signatureData: dataUrl, signerName: name || typeText, signerRole: role });
  };

  const uploadSignatureFile = (file: File) => {
    setSigError("");
    if (file.type !== "image/png" && !file.name.toLowerCase().endsWith(".png")) {
      setSigError("Harap unggah file berformat PNG (.png)");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setSigError("Ukuran file tanda tangan maksimal 3 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (dataUrl) {
        setPreviewSig(dataUrl);
        onSave({ signatureData: dataUrl, signerName: name, signerRole: role });
      }
    };
    reader.readAsDataURL(file);
  };

  const removeSignature = () => {
    setPreviewSig("");
    clearCanvas();
    onSave({ signatureData: "", signerName: name, signerRole: role });
  };

  return (
    <div style={{ border: "1px solid #e2e8f0", borderRadius: "10px", background: "#f8fafc", padding: "18px", marginBottom: "20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <strong style={{ fontSize: "14px", color: "#002B8F", display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "16px" }}>✍️</span> Studio E-Signature &amp; Otorisasi Dokumen
          </strong>
          <small style={{ fontSize: "11px", color: "#64748b", display: "block", marginTop: "2px" }}>
            Tanda tangan digital resmi (gambar tangan, ketik kaligrafi, atau upload PNG) untuk diterapkan otomatis pada invoice &amp; dokumen ekspor.
          </small>
        </div>
        {previewSig ? (
          <span style={{ background: "#e6f4ea", color: "#137333", fontSize: "11px", fontWeight: 700, padding: "3px 10px", borderRadius: "20px", display: "inline-flex", alignItems: "center", gap: "4px" }}>
            ✓ E-Sign Aktif &amp; Terverifikasi
          </span>
        ) : (
          <span style={{ background: "#f1f5f9", color: "#64748b", fontSize: "10.5px", fontWeight: 600, padding: "3px 10px", borderRadius: "20px" }}>
            Belum Dibuat
          </span>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "18px" }}>
        {/* Creator Column */}
        <div style={{ background: "#ffffff", borderRadius: "8px", border: "1px solid #e2e8f0", padding: "14px" }}>
          <div style={{ display: "flex", gap: "4px", background: "#f1f5f9", padding: "3px", borderRadius: "6px", marginBottom: "12px" }}>
            <button
              type="button"
              onClick={() => setTab("draw")}
              style={{ flex: 1, padding: "6px 8px", fontSize: "11px", fontWeight: tab === "draw" ? 700 : 500, background: tab === "draw" ? "#ffffff" : "transparent", color: tab === "draw" ? "#E04E00" : "#64748b", border: "none", borderRadius: "4px", cursor: "pointer", boxShadow: tab === "draw" ? "0 1px 3px rgba(0,0,0,0.08)" : "none" }}
            >
              ✏️ Gambar Tangan
            </button>
            <button
              type="button"
              onClick={() => setTab("type")}
              style={{ flex: 1, padding: "6px 8px", fontSize: "11px", fontWeight: tab === "type" ? 700 : 500, background: tab === "type" ? "#ffffff" : "transparent", color: tab === "type" ? "#E04E00" : "#64748b", border: "none", borderRadius: "4px", cursor: "pointer", boxShadow: tab === "type" ? "0 1px 3px rgba(0,0,0,0.08)" : "none" }}
            >
              ⌨️ Ketik Kaligrafi
            </button>
            <button
              type="button"
              onClick={() => setTab("upload")}
              style={{ flex: 1, padding: "6px 8px", fontSize: "11px", fontWeight: tab === "upload" ? 700 : 500, background: tab === "upload" ? "#ffffff" : "transparent", color: tab === "upload" ? "#E04E00" : "#64748b", border: "none", borderRadius: "4px", cursor: "pointer", boxShadow: tab === "upload" ? "0 1px 3px rgba(0,0,0,0.08)" : "none" }}
            >
              📤 Upload PNG
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "10px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Warna Tinta</span>
            <div style={{ display: "flex", gap: "6px" }}>
              {[
                { label: "Navy Deep", color: "#002B8F" },
                { label: "Black", color: "#111827" },
                { label: "Royal Blue", color: "#1d4f9c" },
              ].map((c) => (
                <button
                  key={c.color}
                  type="button"
                  onClick={() => setPenColor(c.color)}
                  style={{
                    width: "18px",
                    height: "18px",
                    borderRadius: "50%",
                    background: c.color,
                    border: penColor === c.color ? "2px solid #fff" : "1px solid rgba(0,0,0,0.2)",
                    boxShadow: penColor === c.color ? "0 0 0 2px #FF5A00" : "none",
                    cursor: "pointer",
                  }}
                  title={c.label}
                />
              ))}
            </div>
          </div>

          {tab === "draw" && (
            <div>
              <div style={{ border: "1px dashed #cbd5e1", borderRadius: "6px", background: "#ffffff", position: "relative", overflow: "hidden", touchAction: "none" }}>
                <canvas
                  ref={canvasRef}
                  width={340}
                  height={130}
                  onPointerDown={startDrawing}
                  onPointerMove={draw}
                  onPointerUp={stopDrawing}
                  onPointerLeave={stopDrawing}
                  style={{ width: "100%", height: "130px", cursor: "crosshair", display: "block" }}
                />
                {!hasDrawn && (
                  <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", pointerEvents: "none", color: "#94a3b8", fontSize: "11px", textAlign: "center" }}>
                    Tanda tangan di sini dengan mouse atau layar sentuh
                  </div>
                )}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "10px" }}>
                <button type="button" className="btn btn-outline" style={{ height: "30px", fontSize: "11px", padding: "0 10px" }} onClick={clearCanvas}>
                  Bersihkan
                </button>
                <button type="button" className="btn btn-primary" style={{ height: "30px", fontSize: "11px", padding: "0 12px" }} onClick={applyDrawn} disabled={!hasDrawn}>
                  Simpan E-Sign
                </button>
              </div>
            </div>
          )}

          {tab === "type" && (
            <div>
              <input
                type="text"
                value={typeText}
                onChange={(e) => setTypeText(e.target.value)}
                placeholder="Ketik nama untuk tanda tangan…"
                style={{ width: "100%", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "8px 10px", fontSize: "12px", outline: "none", marginBottom: "8px" }}
              />
              <div style={{ display: "flex", gap: "6px", marginBottom: "10px" }}>
                {[
                  { key: "brush", label: "Brush Script" },
                  { key: "script", label: "Classic Cursive" },
                  { key: "casual", label: "Handwriting" },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setSelectedFont(f.key as "brush" | "script" | "casual")}
                    style={{
                      flex: 1,
                      padding: "4px 6px",
                      fontSize: "10px",
                      borderRadius: "4px",
                      border: selectedFont === f.key ? "1px solid #FF5A00" : "1px solid #cbd5e1",
                      background: selectedFont === f.key ? "#FFF7ED" : "#fff",
                      color: selectedFont === f.key ? "#E04E00" : "#64748b",
                      cursor: "pointer",
                      fontWeight: selectedFont === f.key ? 700 : 500,
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {typeText && (
                <div style={{ padding: "12px", border: "1px solid #e2e8f0", borderRadius: "6px", background: "#f8fafc", textAlign: "center", minHeight: "60px", display: "grid", placeItems: "center" }}>
                  <span style={{ fontSize: "28px", color: penColor, fontStyle: "italic", fontFamily: selectedFont === "brush" ? "'Brush Script MT', cursive" : selectedFont === "script" ? "'Great Vibes', 'Segoe Script', cursive" : "'Caveat', cursive, sans-serif" }}>
                    {typeText}
                  </span>
                </div>
              )}
              <button type="button" className="btn btn-primary" style={{ width: "100%", height: "32px", fontSize: "11px", marginTop: "10px" }} onClick={generateTypedSignature} disabled={!typeText.trim()}>
                Buat E-Sign Kaligrafi
              </button>
            </div>
          )}

          {tab === "upload" && (
            <div style={{ textAlign: "center", padding: "16px 12px", border: "2px dashed #cbd5e1", borderRadius: "6px", background: "#fbfcfe", cursor: "pointer" }}>
              <input
                type="file"
                accept="image/png"
                style={{ display: "none" }}
                id="sig-file-upload"
                onChange={(e) => {
                  if (e.target.files?.[0]) {
                    uploadSignatureFile(e.target.files[0]);
                    e.target.value = "";
                  }
                }}
              />
              <label htmlFor="sig-file-upload" style={{ cursor: "pointer", display: "block" }}>
                <Upload size={22} style={{ color: "#64748b", margin: "0 auto 6px", display: "block" }} />
                <strong style={{ fontSize: "11px", color: "#1e293b", display: "block" }}>Upload File Tanda Tangan PNG</strong>
                <small style={{ fontSize: "10px", color: "#94a3b8", display: "block", marginTop: "2px" }}>PNG transparan disarankan · maks 3 MB</small>
              </label>
              {sigError && (
                <div style={{ marginTop: "8px", fontSize: "11px", color: "#dc2626", fontWeight: 600 }}>
                  {sigError}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Live Preview Column & Signer Metadata */}
        <div style={{ background: "#ffffff", borderRadius: "8px", border: "1px solid #e2e8f0", padding: "14px", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <strong style={{ fontSize: "12px", color: "#1e293b" }}>Pratinjau Pengesahan Resmi (E-Sign + Cap)</strong>
              {previewSig && (
                <button type="button" onClick={removeSignature} style={{ color: "#b34335", background: "none", border: "none", fontSize: "10px", cursor: "pointer", textDecoration: "underline" }}>
                  Hapus E-Sign
                </button>
              )}
            </div>

            <div
              style={{
                border: "1px solid #e2e8f0",
                borderRadius: "6px",
                background: "repeating-conic-gradient(#f8fafc 0% 25%, #ffffff 0% 50%) 50% / 14px 14px",
                padding: "16px 12px",
                minHeight: "120px",
                position: "relative",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div style={{ position: "relative", height: "70px", width: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {Boolean(stampData) && (
                  <img
                    src={stampData}
                    alt="Cap Stempel"
                    loading="lazy"
                    decoding="async"
                    style={{ position: "absolute", maxHeight: "70px", maxWidth: "115px", objectFit: "contain", opacity: 0.82, zIndex: 0 }}
                  />
                )}
                {Boolean(previewSig) ? (
                  <img
                    src={previewSig}
                    alt="E-Sign"
                    loading="lazy"
                    decoding="async"
                    style={{ position: "relative", maxHeight: "60px", maxWidth: "160px", objectFit: "contain", zIndex: 1 }}
                  />
                ) : (
                  <span style={{ fontSize: "11px", color: "#94a3b8", fontStyle: "italic", zIndex: 1 }}>[ Belum ada tanda tangan digital ]</span>
                )}
              </div>

              <div style={{ borderTop: "1px solid #0f284e", width: "180px", marginTop: "6px", paddingTop: "4px", textAlign: "center" }}>
                <strong style={{ fontSize: "11px", color: "#0f284e", display: "block" }}>{name || "Nama Penandatangan"}</strong>
                <small style={{ fontSize: "9.5px", color: "#64748b", display: "block" }}>{role || "Jabatan / Wewenang"}</small>
                {previewSig && (
                  <span style={{ display: "inline-block", fontSize: "8px", color: "#16825c", fontWeight: 700, letterSpacing: "0.04em", marginTop: "2px" }}>
                    ✓ DIGITALLY SIGNED &amp; VERIFIED
                  </span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginTop: "12px" }}>
            <label style={{ display: "block" }}>
              <span style={{ fontSize: "10px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: "3px" }}>Nama Penandatangan</span>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  onSave({ signatureData: previewSig, signerName: e.target.value, signerRole: role });
                }}
                placeholder="Contoh: H. Ahmad Fauzi, S.E."
                style={{ width: "100%", border: "1px solid #cbd5e1", borderRadius: "5px", padding: "6px 8px", fontSize: "11px", outline: "none" }}
              />
            </label>
            <label style={{ display: "block" }}>
              <span style={{ fontSize: "10px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: "3px" }}>Jabatan / Wewenang</span>
              <input
                type="text"
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  onSave({ signatureData: previewSig, signerName: name, signerRole: e.target.value });
                }}
                placeholder="Contoh: Direktur Keuangan"
                style={{ width: "100%", border: "1px solid #cbd5e1", borderRadius: "5px", padding: "6px 8px", fontSize: "11px", outline: "none" }}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

function CompanyProfileSettings({data,onSaved}:{data:Data;onSaved:(message:string)=>void}) {
  const initial=data.settings?.companyProfile;
  const [form,setForm]=useState<CompanyProfile>(initial);
  const [error,setError]=useState("");const [saving,setSaving]=useState(false);
  useEffect(()=>{if(initial)setForm(initial);},[initial]);
  const update=(key:keyof CompanyProfile,value:string)=>setForm(prev=>({...prev,[key]:value}));
  const submit=async(e:FormEvent)=>{e.preventDefault();setSaving(true);setError("");try{
    const response=await apiFetch("/api/settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({companyProfile:form})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not save company profile.");
    onSaved("Company profile saved and connected to invoice documents.");
  }catch(err){setError(err instanceof Error?err.message:"Could not save company profile.");}finally{setSaving(false);}};
  return <form className="panel company-profile-panel" onSubmit={submit}>
    <div className="panel-heading"><div><h2>Company Profile & Branding</h2><p>Identitas perusahaan, logo, favicon, dan cap stempel untuk invoice dan sistem.</p></div><button type="submit" className="btn btn-primary" disabled={saving}>{saving?"Saving...":"Save company profile"}</button></div>
    <div className="company-profile-body">
      <div className="form-section-title"><span>BRANDING ASSETS (PNG FILES)</span></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "20px" }}>
        <PngUploader
          label="Logo Perusahaan"
          description="Tampil di sidebar aplikasi, header invoice, dan dokumen resmi."
          value={form.logoData}
          onChange={(val) => update("logoData", val)}
          aspectRatioHint="Format PNG horizontal (mis. 400x120 px)"
          previewHeight={55}
        />
        <PngUploader
          label="Favicon Website"
          description="Ikon tab browser web secara otomatis dan instan."
          value={form.faviconData}
          onChange={(val) => update("faviconData", val)}
          aspectRatioHint="Format PNG persegi (mis. 64x64 atau 128x128 px)"
          previewHeight={40}
        />
        <PngUploader
          label="Cap & Stempel Resmi"
          description="Stempel resmi / tanda tangan invoice (transparan disarankan)."
          value={form.stampData}
          onChange={(val) => update("stampData", val)}
          aspectRatioHint="Format PNG transparan (mis. 300x300 px)"
          previewHeight={65}
        />
      </div>

      <div className="form-section-title"><span>E-SIGNATURE RESMI PERUSAHAAN</span></div>
      <ESignStudio
        signatureData={form.signatureData}
        signerName={form.signerName}
        signerRole={form.signerRole}
        stampData={form.stampData}
        onSave={({ signatureData, signerName, signerRole }) => {
          setForm((prev) => ({
            ...prev,
            signatureData,
            signerName,
            signerRole,
          }));
        }}
      />
      <div className="form-section-title"><span>COMPANY IDENTITY</span></div>
      <div className="form-grid">
        <Field label="Display / company name"><input required maxLength={180} value={form.companyName} onChange={e=>update("companyName",e.target.value)} placeholder="e.g. TAMIMA Travel & Tours"/></Field>
        <Field label="Legal company name"><input maxLength={180} value={form.legalName} onChange={e=>update("legalName",e.target.value)} placeholder="Registered legal entity name"/></Field>
        <Field label="Company registration number"><input maxLength={100} value={form.registrationNumber} onChange={e=>update("registrationNumber",e.target.value)} placeholder="Company / business registration"/></Field>
        <Field label="Tax number / NPWP / VAT"><input maxLength={100} value={form.taxNumber} onChange={e=>update("taxNumber",e.target.value)} placeholder="Tax registration number"/></Field>
      </div>
      <div className="form-section-title"><span>CONTACT &amp; ADDRESS</span></div>
      <div className="form-grid">
        <Field label="Company email"><input type="email" maxLength={180} value={form.email} onChange={e=>update("email",e.target.value)} placeholder="billing@company.com"/></Field>
        <Field label="Company phone"><input maxLength={80} value={form.phone} onChange={e=>update("phone",e.target.value)} placeholder="0811-363838-115 / 085-220099-694"/></Field>
        <Field label="Fax"><input maxLength={40} value={form.fax} onChange={e=>update("fax",e.target.value)} placeholder="-"/></Field>
        <Field label="Website"><input maxLength={180} value={form.website} onChange={e=>update("website",e.target.value)} placeholder="www.company.com"/></Field>
      </div>
      <div className="form-grid" style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--line)" }}>
        <div className="full"><Field label="Business address"><input maxLength={400} value={form.address} onChange={e=>update("address",e.target.value)} placeholder="Street and building address"/></Field></div>
        <Field label="City"><input maxLength={100} value={form.city} onChange={e=>update("city",e.target.value)} placeholder="Jakarta"/></Field>
        <Field label="Postal code"><input maxLength={24} value={form.postalCode} onChange={e=>update("postalCode",e.target.value)} placeholder="Postal code"/></Field>
        <Field label="Country"><input maxLength={100} value={form.country} onChange={e=>update("country",e.target.value)} placeholder="Indonesia"/></Field>
      </div>
      <div className="form-section-title"><span>INVOICE PAYMENT DETAILS</span></div>
      <div className="form-grid">
        <Field label="Bank name"><input maxLength={120} value={form.bankName} onChange={e=>update("bankName",e.target.value)} placeholder="Bank name"/></Field>
        <Field label="Account name"><input maxLength={180} value={form.bankAccountName} onChange={e=>update("bankAccountName",e.target.value)} placeholder="Name on bank account"/></Field>
        <Field label="Account number"><input maxLength={80} value={form.bankAccountNumber} onChange={e=>update("bankAccountNumber",e.target.value)} placeholder="Account number"/></Field>
        <Field label="IBAN / international account"><input maxLength={80} value={form.iban} onChange={e=>update("iban",e.target.value)} placeholder="Optional IBAN"/></Field>
      </div>
      <div className="form-grid" style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--line)" }}>
        <div className="full"><Field label="Invoice footer / remittance instructions"><textarea rows={2} maxLength={500} value={form.invoiceFooter} onChange={e=>update("invoiceFooter",e.target.value)} placeholder="Nota rekening bank pada footer invoice"/></Field></div>
        <div className="full"><Field label="Default detail product"><textarea rows={2} maxLength={800} value={form.productDetail} onChange={e=>update("productDetail",e.target.value)}/></Field></div>
        <div className="full"><Field label="Default syarat & ketentuan"><textarea rows={4} maxLength={2000} value={form.termsText} onChange={e=>update("termsText",e.target.value)}/></Field></div>
        <div className="full"><Field label="Default banner penting"><input maxLength={240} value={form.importantNotice} onChange={e=>update("importantNotice",e.target.value)}/></Field></div>
      </div>
      {error&&<div className="form-error">{error}</div>}
      <div className="form-submit"><span>New invoices use this profile automatically. Existing saved invoices keep their original snapshot.</span><button type="submit" className="btn btn-primary" disabled={saving}>{saving?"Saving...":"Save company profile"}<Check size={15}/></button></div>
    </div>
  </form>;
}

function SetAsNewCompanyPanel({
  data,
  onSaved,
}: {
  data: Data;
  onSaved: (message: string) => void;
}) {
  const currentProfile = data.settings?.companyProfile;

  const [form, setForm] = useState<CompanyProfile>({
    companyName: "",
    legalName: "",
    registrationNumber: "",
    taxNumber: "",
    email: "",
    phone: "",
    fax: "-",
    website: "",
    address: "",
    city: "",
    country: "Indonesia",
    postalCode: "",
    bankName: "",
    bankAccountName: "",
    bankAccountNumber: "",
    iban: "",
    invoiceFooter: "Pembayaran transfer bank ditujukan ke rekening perusahaan di atas.",
    productDetail: "Paket layanan perjalanan Umrah, Haji & Land Arrangement.",
    termsText: "Pembayaran DP minimal sesuai ketentuan 30%.\nPelunasan paling lambat H-15 sebelum tanggal keberangkatan.\nDeposit Non-refundable apabila pembatalan dari pihak jamaah.",
    importantNotice: "",
    logoData: "",
    faviconData: "",
    stampData: "",
    signatureData: "",
    signerName: "Pimpinan Perusahaan",
    signerRole: "Direktur",
  });

  const [clearBookings, setClearBookings] = useState(true);
  const [clearHhr, setClearHhr] = useState(true);
  const [resetAccounts, setResetAccounts] = useState(true);
  const [clearParties, setClearParties] = useState(false);
  const [resetVisa, setResetVisa] = useState(true);
  const [confirmInput, setConfirmInput] = useState("");
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const update = (key: keyof CompanyProfile, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const copyFromCurrent = () => {
    if (!currentProfile) return;
    setForm({
      ...currentProfile,
      companyName: currentProfile.companyName || "",
      legalName: currentProfile.legalName || "",
      registrationNumber: currentProfile.registrationNumber || "",
      taxNumber: currentProfile.taxNumber || "",
      email: currentProfile.email || "",
      phone: currentProfile.phone || "",
      fax: currentProfile.fax || "-",
      website: currentProfile.website || "",
      address: currentProfile.address || "",
      city: currentProfile.city || "",
      country: currentProfile.country || "Indonesia",
      postalCode: currentProfile.postalCode || "",
      bankName: currentProfile.bankName || "",
      bankAccountName: currentProfile.bankAccountName || "",
      bankAccountNumber: currentProfile.bankAccountNumber || "",
      iban: currentProfile.iban || "",
      invoiceFooter: currentProfile.invoiceFooter || "",
      productDetail: currentProfile.productDetail || "",
      termsText: currentProfile.termsText || "",
      importantNotice: currentProfile.importantNotice || "",
      logoData: currentProfile.logoData || "",
      faviconData: currentProfile.faviconData || "",
      stampData: currentProfile.stampData || "",
      signatureData: currentProfile.signatureData || "",
      signerName: currentProfile.signerName || "Pimpinan Perusahaan",
      signerRole: currentProfile.signerRole || "Direktur",
    });
  };

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    setError("");
    try {
      const res = await apiFetch("/api/settings/backup");
      if (!res.ok) throw new Error("Gagal mengunduh backup database.");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tamima-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError("Gagal mengunduh backup: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.companyName.trim()) {
      setError("Nama Perusahaan Baru wajib diisi.");
      return;
    }
    const entered = confirmInput.trim().toUpperCase();
    const targetName = form.companyName.trim().toUpperCase();
    if (entered !== "MULAI BARU" && entered !== targetName) {
      setError(`Ketik "${form.companyName.trim()}" atau "MULAI BARU" pada kolom konfirmasi untuk melanjutkan.`);
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const res = await apiFetch("/api/settings/new-company", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyProfile: form,
          confirmText: confirmInput.trim(),
          clearBookingsAndInvoices: clearBookings,
          clearHhrRecords: clearHhr,
          clearParties,
          resetAccountsToCleanDefault: resetAccounts,
          resetVisaDefaults: resetVisa,
          actor: "Administrator",
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Gagal menginisialisasi perusahaan baru.");
      onSaved(`Perusahaan "${form.companyName}" berhasil disetel! Sistem siap dimulai dari awal.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menginisialisasi perusahaan baru.");
    } finally {
      setSubmitting(false);
    }
  };

  const isConfirmed =
    Boolean(form.companyName.trim()) &&
    (confirmInput.trim().toUpperCase() === "MULAI BARU" ||
      confirmInput.trim().toUpperCase() === form.companyName.trim().toUpperCase());

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Introduction & Safety Banner */}
      <section className="panel" style={{ borderLeft: "4px solid var(--orange)", background: "var(--surface)" }}>
        <div className="panel-heading" style={{ alignItems: "flex-start" }}>
          <div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--orange-line)", fontWeight: 700, fontSize: "11px", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "4px" }}>
              <Sparkles size={14} />
              <span>FRESH START WORKSPACE</span>
            </div>
            <h2>Set as New Company (Mulai Dari Awal)</h2>
            <p style={{ maxWidth: "780px", marginTop: "4px", lineHeight: "1.5" }}>
              Gunakan menu ini untuk memasukkan identitas perusahaan Anda sendiri dan menghapus data simulasi / riwayat demo lama. Sistem akan mengosongkan transaksi operasional sesuai opsi checklist pilihan Anda sehingga sistem siap digunakan dari lembar bersih.
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={handleDownloadBackup}
              disabled={downloadingBackup}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              title="Unduh snapshot seluruh isi database saat ini sebagai JSON"
            >
              <Download size={15} />
              <span>{downloadingBackup ? "Mengunduh..." : "Download Backup JSON"}</span>
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={copyFromCurrent}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              title="Isi formulir dengan data perusahaan saat ini sebagai referensi"
            >
              <Copy size={15} />
              <span>Salin dari Profil Saat Ini</span>
            </button>
          </div>
        </div>
      </section>

      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        {/* Identitas Perusahaan Baru */}
        <section className="panel company-profile-panel">
          <div className="panel-heading">
            <div>
              <h2>1. Identitas & Legalitas Perusahaan Baru</h2>
              <p>Nama, legalitas, kontak, dan alamat perusahaan yang akan dicetak di seluruh dokumen resmi.</p>
            </div>
          </div>
          <div className="company-profile-body">
            <div className="form-section-title"><span>BRANDING ASSETS (PNG FILES)</span></div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "20px" }}>
              <PngUploader
                label="Logo Perusahaan Baru"
                description="Tampil di sidebar aplikasi, header invoice, dan dokumen resmi."
                value={form.logoData}
                onChange={(val) => update("logoData", val)}
                aspectRatioHint="Format PNG horizontal (mis. 400x120 px)"
                previewHeight={55}
              />
              <PngUploader
                label="Favicon Website"
                description="Ikon tab browser web secara otomatis dan instan."
                value={form.faviconData}
                onChange={(val) => update("faviconData", val)}
                aspectRatioHint="Format PNG persegi (mis. 64x64 atau 128x128 px)"
                previewHeight={40}
              />
              <PngUploader
                label="Cap & Stempel Resmi"
                description="Stempel resmi / tanda tangan invoice (transparan disarankan)."
                value={form.stampData}
                onChange={(val) => update("stampData", val)}
                aspectRatioHint="Format PNG transparan (mis. 300x300 px)"
                previewHeight={65}
              />
            </div>

            <div className="form-section-title"><span>E-SIGNATURE RESMI PERUSAHAAN</span></div>
            <ESignStudio
              signatureData={form.signatureData}
              signerName={form.signerName}
              signerRole={form.signerRole}
              stampData={form.stampData}
              onSave={({ signatureData, signerName, signerRole }) => {
                setForm((prev) => ({
                  ...prev,
                  signatureData,
                  signerName,
                  signerRole,
                }));
              }}
            />

            <div className="form-section-title"><span>NAMA & LEGALITAS PERUSAHAAN</span></div>
            <div className="form-grid">
              <Field label="Nama Tampilan Perusahaan *" hint="Contoh: TAMIMA Travel & Tours">
                <input
                  required
                  maxLength={180}
                  value={form.companyName}
                  onChange={(e) => update("companyName", e.target.value)}
                  placeholder="e.g. PT Amanah Berkah Wisata"
                />
              </Field>
              <Field label="Nama Legal Badan Usaha" hint="PT / CV / Yayasan terdaftar resmi">
                <input
                  maxLength={180}
                  value={form.legalName}
                  onChange={(e) => update("legalName", e.target.value)}
                  placeholder="e.g. PT Amanah Berkah Wisata Internasional"
                />
              </Field>
              <Field label="Nomor NIB / Izin PPIU / Kemenag">
                <input
                  maxLength={100}
                  value={form.registrationNumber}
                  onChange={(e) => update("registrationNumber", e.target.value)}
                  placeholder="e.g. NIB 1234567890 / PPIU No. U.444"
                />
              </Field>
              <Field label="NPWP / Tax Identification">
                <input
                  maxLength={100}
                  value={form.taxNumber}
                  onChange={(e) => update("taxNumber", e.target.value)}
                  placeholder="e.g. 01.234.567.8-012.000"
                />
              </Field>
            </div>

            <div className="form-section-title"><span>KONTAK &amp; ALAMAT KANTOR</span></div>
            <div className="form-grid">
              <Field label="Email Operasional / Keuangan">
                <input
                  type="email"
                  maxLength={180}
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                  placeholder="finance@perusahaan.com"
                />
              </Field>
              <Field label="Nomor Telepon / WhatsApp Kantor">
                <input
                  maxLength={80}
                  value={form.phone}
                  onChange={(e) => update("phone", e.target.value)}
                  placeholder="0812-3456-7890 / 021-1234567"
                />
              </Field>
              <div className="full">
                <Field label="Website Perusahaan">
                  <input
                    maxLength={180}
                    value={form.website}
                    onChange={(e) => update("website", e.target.value)}
                    placeholder="www.perusahaan.com"
                  />
                </Field>
              </div>
            </div>
            <div className="form-grid" style={{ marginTop: "18px", paddingTop: "16px", borderTop: "1px solid var(--line)" }}>
              <div className="full">
                <Field label="Alamat Kantor Lengkap">
                  <input
                    maxLength={400}
                    value={form.address}
                    onChange={(e) => update("address", e.target.value)}
                    placeholder="Gedung, Jalan, No, RT/RW, Kelurahan, Kecamatan"
                  />
                </Field>
              </div>
              <Field label="Kota">
                <input
                  maxLength={100}
                  value={form.city}
                  onChange={(e) => update("city", e.target.value)}
                  placeholder="Jakarta Selatan"
                />
              </Field>
              <Field label="Kode Pos">
                <input
                  maxLength={24}
                  value={form.postalCode}
                  onChange={(e) => update("postalCode", e.target.value)}
                  placeholder="12345"
                />
              </Field>
              <Field label="Negara">
                <input
                  maxLength={100}
                  value={form.country}
                  onChange={(e) => update("country", e.target.value)}
                  placeholder="Indonesia"
                />
              </Field>
            </div>

            <div className="form-section-title"><span>REKENING BANK PENERIMAAN INVOICE</span></div>
            <div className="form-grid">
              <Field label="Nama Bank">
                <input
                  maxLength={120}
                  value={form.bankName}
                  onChange={(e) => update("bankName", e.target.value)}
                  placeholder="BCA / Mandiri / BSI / Al Rajhi"
                />
              </Field>
              <Field label="Nama Pemilik Rekening (a.n)">
                <input
                  maxLength={180}
                  value={form.bankAccountName}
                  onChange={(e) => update("bankAccountName", e.target.value)}
                  placeholder="a.n Rekening Perusahaan Anda"
                />
              </Field>
              <Field label="Nomor Rekening">
                <input
                  maxLength={80}
                  value={form.bankAccountNumber}
                  onChange={(e) => update("bankAccountNumber", e.target.value)}
                  placeholder="1234567890"
                />
              </Field>
              <Field label="IBAN / SWIFT Code (Opsional)">
                <input
                  maxLength={80}
                  value={form.iban}
                  onChange={(e) => update("iban", e.target.value)}
                  placeholder="Opsional untuk transfer luar negeri"
                />
              </Field>
              <div className="full">
                <Field label="Catatan Footer Pembayaran Invoice">
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={form.invoiceFooter}
                    onChange={(e) => update("invoiceFooter", e.target.value)}
                    placeholder="Contoh: Mohon cantumkan nomor invoice saat transfer. Bukti transfer dikirim via WA finance."
                  />
                </Field>
              </div>
              <div className="full">
                <Field label="Detail Layanan Standar">
                  <textarea
                    rows={2}
                    maxLength={800}
                    value={form.productDetail}
                    onChange={(e) => update("productDetail", e.target.value)}
                  />
                </Field>
              </div>
              <div className="full">
                <Field label="Syarat & Ketentuan Standar">
                  <textarea
                    rows={4}
                    maxLength={2000}
                    value={form.termsText}
                    onChange={(e) => update("termsText", e.target.value)}
                  />
                </Field>
              </div>
            </div>
          </div>
        </section>

        {/* Checklist Reset Data Operasional */}
        <section className="panel" style={{ borderColor: "#FED7AA" }}>
          <div className="panel-heading">
            <div>
              <h2>2. Opsi Pembersihan & Reset Data ("Mulai Dari Awal")</h2>
              <p>Tentukan bagian data operasional mana saja yang ingin dikosongkan untuk perusahaan baru Anda.</p>
            </div>
          </div>
          <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "16px" }}>
            <label style={{ display: "flex", alignItems: "flex-start", gap: "12px", cursor: "pointer", background: "#f8fafc", padding: "12px 14px", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
              <input
                type="checkbox"
                checked={clearBookings}
                onChange={(e) => setClearBookings(e.target.checked)}
                style={{ marginTop: "4px", width: "16px", height: "16px" }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ display: "block", color: "#1e293b", fontSize: "14px" }}>
                  Bersihkan Bookings, Dokumen & Pembayaran (Rekomendasi)
                </strong>
                <span style={{ fontSize: "12.5px", color: "#64748b", lineHeight: "1.4" }}>
                  Menghapus seluruh invoice, confirmation letter (CL), kwitansi kas, transaksi Pay In / Pay Out, dan riwayat remittance. Sistem akan bersih untuk pencatatan transaksi baru.
                </span>
              </div>
            </label>

            <label style={{ display: "flex", alignItems: "flex-start", gap: "12px", cursor: "pointer", background: "#f8fafc", padding: "12px 14px", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
              <input
                type="checkbox"
                checked={clearHhr}
                onChange={(e) => setClearHhr(e.target.checked)}
                style={{ marginTop: "4px", width: "16px", height: "16px" }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ display: "block", color: "#1e293b", fontSize: "14px" }}>
                  Bersihkan Tiket & Scan History Kereta Cepat HHR (Rekomendasi)
                </strong>
                <span style={{ fontSize: "12.5px", color: "#64748b", lineHeight: "1.4" }}>
                  Menghapus seluruh file tiket impor HHR, hasil ekstraksi QR asli, data OCR, manifest penumpang, dan log scan internal.
                </span>
              </div>
            </label>

            <label style={{ display: "flex", alignItems: "flex-start", gap: "12px", cursor: "pointer", background: "#f8fafc", padding: "12px 14px", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
              <input
                type="checkbox"
                checked={resetAccounts}
                onChange={(e) => setResetAccounts(e.target.checked)}
                style={{ marginTop: "4px", width: "16px", height: "16px" }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ display: "block", color: "#1e293b", fontSize: "14px" }}>
                  Reset Chart of Accounts ke Standar Bersih (Saldo Awal Rp 0) (Rekomendasi)
                </strong>
                <span style={{ fontSize: "12.5px", color: "#64748b", lineHeight: "1.4" }}>
                  Mengatur ulang akun Kas Kantor, Bank Operasional IDR/SAR/USD, Piutang, Hutang, Pendapatan, dan Beban ke saldo awal nol sehingga pembukuan akuntansi baru akurat.
                </span>
              </div>
            </label>

            <label style={{ display: "flex", alignItems: "flex-start", gap: "12px", cursor: "pointer", background: "#f8fafc", padding: "12px 14px", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
              <input
                type="checkbox"
                checked={resetVisa}
                onChange={(e) => setResetVisa(e.target.checked)}
                style={{ marginTop: "4px", width: "16px", height: "16px" }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ display: "block", color: "#1e293b", fontSize: "14px" }}>
                  Reset Parameter Default Visa Umroh (Rekomendasi)
                </strong>
                <span style={{ fontSize: "12.5px", color: "#64748b", lineHeight: "1.4" }}>
                  Menyetel ulang produk visa ke opsi standar (Visa Group, Visa Mandiri, dll.), grup 35 pax, charge seat 25 pax, dan HPP standar 133 SAR.
                </span>
              </div>
            </label>

            <label style={{ display: "flex", alignItems: "flex-start", gap: "12px", cursor: "pointer", background: clearParties ? "#fef2f2" : "#f8fafc", padding: "12px 14px", borderRadius: "8px", border: `1px solid ${clearParties ? "#fecaca" : "#e2e8f0"}` }}>
              <input
                type="checkbox"
                checked={clearParties}
                onChange={(e) => setClearParties(e.target.checked)}
                style={{ marginTop: "4px", width: "16px", height: "16px" }}
              />
              <div style={{ flex: 1 }}>
                <strong style={{ display: "block", color: clearParties ? "#991b1b" : "#1e293b", fontSize: "14px" }}>
                  Bersihkan Kontak Partner CRM Demo (Opsional)
                </strong>
                <span style={{ fontSize: "12.5px", color: "#64748b", lineHeight: "1.4" }}>
                  Centang opsi ini jika Anda ingin menghapus seluruh kontak agen/klien dan vendor contoh dari database, agar Anda dapat menginput relasi bisnis Anda sendiri dari nol.
                </span>
              </div>
            </label>
          </div>
        </section>

        {/* Konfirmasi Keamanan & Tombol Eksekusi */}
        <section className="panel" style={{ borderLeft: "4px solid #ef4444", background: "var(--surface)" }}>
          <div className="panel-heading">
            <div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FCA5A5", fontWeight: 700, fontSize: "11px", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "4px" }}>
                <AlertTriangle size={14} />
                <span>KONFIRMASI KEAMANAN</span>
              </div>
              <h2>3. Konfirmasi & Inisialisasi Perusahaan</h2>
              <p>Pastikan Anda sudah mengunduh backup jika membutuhkan arsip data lama sebelum melanjutkan.</p>
            </div>
          </div>
          <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ background: "#fef2f2", border: "1px solid #fee2e2", borderRadius: "8px", padding: "14px", color: "#991b1b", fontSize: "13px", lineHeight: "1.5" }}>
              <strong>Perhatian:</strong> Setelah tombol ditekan, konfigurasi perusahaan baru <strong>"{form.companyName || "Perusahaan Baru"}"</strong> akan disimpan dan data yang dipilih pada checklist di atas akan dibersihkan. Sistem akan menandai database sebagai perusahaan aktif sehingga data demo lama tidak akan muncul kembali.
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "13px", fontWeight: 600, color: "#1e293b" }}>
                Ketik <span style={{ color: "#dc2626", fontFamily: "monospace" }}>MULAI BARU</span> atau nama perusahaan baru Anda untuk mengaktifkan tombol eksekusi:
              </label>
              <input
                type="text"
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="Ketik MULAI BARU di sini..."
                style={{
                  maxWidth: "400px",
                  padding: "10px 14px",
                  fontSize: "14px",
                  borderRadius: "6px",
                  border: isConfirmed ? "2px solid #22c55e" : "1px solid #cbd5e1",
                  outline: "none",
                }}
              />
            </div>

            {error && <div className="form-error" style={{ color: "#dc2626", background: "#fee2e2", padding: "10px", borderRadius: "6px" }}>{error}</div>}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", paddingTop: "8px" }}>
              <span style={{ fontSize: "12px", color: "#64748b" }}>
                {isConfirmed ? "✅ Konfirmasi valid. Siap memulai inisialisasi perusahaan baru." : "Masukkan nama perusahaan dan konfirmasi di atas untuk mengaktifkan tombol."}
              </span>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || !isConfirmed}
                style={{
                  background: isConfirmed ? "#dc2626" : "#94a3b8",
                  borderColor: isConfirmed ? "#b91c1c" : "#94a3b8",
                  padding: "10px 22px",
                  fontSize: "14px",
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  cursor: isConfirmed ? "pointer" : "not-allowed",
                }}
              >
                <Sparkles size={16} />
                <span>{submitting ? "Menginisialisasi Perusahaan..." : "🚀 Set as New Company & Mulai Dari Awal"}</span>
              </button>
            </div>
          </div>
        </section>
      </form>
    </div>
  );
}

function VisaSettings({data,onSaved}:{data:Data;onSaved:(s:string)=>void}) {
  const current = data.settings || { visaProducts: ["Visa Group"], fullGroup: 35, chargeSeat: 25, hppVisaOnly: 133 };
  const [products,setProducts]=useState<string[]>(current.visaProducts);
  const [fullGroup,setFullGroup]=useState(String(current.fullGroup));
  const [chargeSeat,setChargeSeat]=useState(String(current.chargeSeat));
  const [hppVisaOnly,setHppVisaOnly]=useState(String(current.hppVisaOnly ?? 133));
  const [draft,setDraft]=useState("");
  const [error,setError]=useState(""); const [saving,setSaving]=useState(false);
  const addProduct=()=>{ const v=draft.trim().slice(0,60); if(!v) return; if(products.includes(v)){ setError("Product already exists."); return; } if(products.length>=12){ setError("Maximum 12 products."); return; } setProducts([...products,v]); setDraft(""); setError(""); };
  const removeProduct=(v:string)=>{ if(products.length<=1){ setError("At least one product is required."); return; } setProducts(products.filter(x=>x!==v)); setError(""); };
  const save=async()=>{ setSaving(true); setError(""); try {
    const r=await apiFetch("/api/settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({visaProducts:products,fullGroup:Number(fullGroup),chargeSeat:Number(chargeSeat),hppVisaOnly:Number(hppVisaOnly)})});
    const j=await r.json(); if(!r.ok) throw new Error(j.error);
    onSaved("Visa settings saved.");
  } catch(err){ setError(err instanceof Error?err.message:"Could not save settings."); } finally{ setSaving(false); } };
  return <section className="panel settings-visa">
    <div className="panel-heading"><div><h2>Visa Umroh Products & Group Parameters</h2><p>Dropdown produk booking + rumus HPP All-In · editable</p></div><button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Saving...":"Save settings"}</button></div>
    <div className="visa-settings-body">
      <div>
        <div className="financial-group-title">PRODUK VISA (DROPDOWN BOOKING)</div>
        <div className="product-chips">{products.map(x=><span key={x} className="product-chip">{x}<button type="button" aria-label={`Remove ${x}`} onClick={()=>removeProduct(x)}><X size={13}/></button></span>)}</div>
        <div className="product-add"><input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="New product name…" onKeyDown={e=>{ if(e.key==="Enter"){ e.preventDefault(); addProduct(); } }} /><button type="button" className="btn btn-outline" onClick={addProduct}><Plus size={14}/> Add</button></div>
      </div>
      <div className="form-grid">
        <Field label="Estimasi Full Grup (Max Pax)"><input type="number" min="1" max="500" step="1" value={fullGroup} onChange={e=>setFullGroup(e.target.value)}/></Field>
        <Field label="Biaya Charge Seat (USD)" hint="per empty seat"><input type="number" min="0" step="0.01" value={chargeSeat} onChange={e=>setChargeSeat(e.target.value)}/></Field>
        <Field label="HPP Visa Only (USD)" hint="per pax · default"><input type="number" min="0" step="0.01" value={hppVisaOnly} onChange={e=>setHppVisaOnly(e.target.value)}/></Field>
      </div>
      <div className="formula-box"><span>RUMUS HPP ALL-IN · VISA + ARMADA</span><code>HPP/pax (USD) = ((Full Group − Pax) × Charge Seat) ÷ Pax + HPP Visa Only</code><small>Contoh: ((35 − 25) × 25) ÷ 25 + 133 = USD 143/pax. Nilai tersimpan per booking — perubahan pengaturan tidak mengubah riwayat.</small></div>
      {error&&<div className="form-error">{error}</div>}
    </div>
  </section>;
}

function HotelMasterSettings({ data, onSaved }: { data: Data; onSaved: (s: string) => void }) {
  const initialHotels = useMemo(
    () => (data.settings?.hotelMaster && data.settings.hotelMaster.length > 0 ? data.settings.hotelMaster : DEFAULT_HOTEL_MASTER),
    [data.settings?.hotelMaster]
  );
  const [hotels, setHotels] = useState<HotelMasterItem[]>(initialHotels);
  const [cityFilter, setCityFilter] = useState<"ALL" | "Makkah" | "Madinah" | "OTHER">("ALL");
  const [search, setSearch] = useState("");
  const [uploadMode, setUploadMode] = useState<"merge" | "replace">("merge");
  const [newName, setNewName] = useState("");
  const [newCity, setNewCity] = useState("Makkah");
  const [newStars, setNewStars] = useState("5");
  const [newDistance, setNewDistance] = useState("");
  const [uploadReport, setUploadReport] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setHotels(initialHotels);
  }, [initialHotels]);

  const counts = useMemo(() => {
    let makkah = 0;
    let madinah = 0;
    for (const h of hotels) {
      if (h.city.toLowerCase() === "makkah") makkah++;
      else if (h.city.toLowerCase() === "madinah") madinah++;
    }
    return { total: hotels.length, makkah, madinah, other: hotels.length - makkah - madinah };
  }, [hotels]);

  const filteredHotels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hotels.filter((h) => {
      if (cityFilter === "Makkah" && h.city.toLowerCase() !== "makkah") return false;
      if (cityFilter === "Madinah" && h.city.toLowerCase() !== "madinah") return false;
      if (cityFilter === "OTHER" && ["makkah", "madinah"].includes(h.city.toLowerCase())) return false;
      if (q && !`${h.name} ${h.city} ${h.area || ""} ${h.distance || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [hotels, cityFilter, search]);

  const handleUploadFile = async (file: File | null) => {
    if (!file) return;
    setError("");
    setUploadReport("");
    if (file.size > 2 * 1024 * 1024) {
      setError("Ukuran file maksimal 2 MB.");
      return;
    }
    try {
      const text = await file.text();
      const { items, skipped } = parseHotelMasterUploadText(text);
      if (items.length === 0) {
        setError("Tidak ada baris hotel valid ditemukan. Pastikan format CSV/JSON berisi kolom nama hotel dan kota.");
        return;
      }
      if (uploadMode === "replace") {
        setHotels(items);
        setUploadReport(`${items.length} data hotel dimuat menggantikan daftar sebelumnya${skipped ? ` (${skipped} baris dilewati)` : ""}. Klik "Simpan Master Hotel" untuk menerapkan.`);
      } else {
        const mergedMap = new Map<string, HotelMasterItem>();
        for (const existing of hotels) {
          mergedMap.set(`${existing.name.toLowerCase()}::${existing.city.toLowerCase()}`, existing);
        }
        let added = 0;
        for (const item of items) {
          const key = `${item.name.toLowerCase()}::${item.city.toLowerCase()}`;
          if (!mergedMap.has(key)) added++;
          mergedMap.set(key, item);
        }
        setHotels(Array.from(mergedMap.values()).slice(0, 500));
        setUploadReport(`${items.length} baris diproses (${added} hotel baru ditambahkan). Klik "Simpan Master Hotel" untuk menyimpan ke database.`);
      }
    } catch {
      setError("Gagal membaca file master hotel.");
    }
  };

  const downloadTemplateCsv = () => {
    const csv = [
      "Nama Hotel,Kota,Bintang,Jarak,Area",
      '"Pullman Zamzam Makkah",Makkah,5,"0 m · Pelataran Haram","Clock Tower"',
      '"Anwar Al Madinah Mövenpick",Madinah,5,"50 m · Pelataran Nabawi","Central Area"',
      '"Dar Al Taqwa Hotel Madinah",Madinah,5,"0 m · Gerbang Wanita","Markaziyah"',
    ].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-master-hotel-tamima.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleAddManual = () => {
    const cleanName = newName.trim().slice(0, 140);
    if (!cleanName) return;
    const dup = hotels.some((h) => h.name.toLowerCase() === cleanName.toLowerCase() && h.city.toLowerCase() === newCity.toLowerCase());
    if (dup) {
      setError(`Hotel "${cleanName}" di ${newCity} sudah terdaftar.`);
      return;
    }
    setHotels((prev) => [
      {
        id: `hm-custom-${Date.now().toString(36)}`,
        name: cleanName,
        city: newCity,
        stars: Number(newStars) || undefined,
        distance: newDistance.trim() || undefined,
      },
      ...prev,
    ]);
    setNewName("");
    setNewDistance("");
    setError("");
  };

  const saveAll = async () => {
    if (hotels.length === 0) {
      setError("Minimal 1 hotel harus tersedia di master data.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const r = await apiFetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hotelMaster: hotels }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Gagal menyimpan data master hotel.");
      setUploadReport("");
      onSaved(`Master data hotel (${hotels.length} hotel) berhasil disimpan.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan data master hotel.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel settings-visa">
      <div className="panel-heading" style={{ gap: "12px" }}>
        <div>
          <h2>Master Data Hotel (Makkah, Madinah &amp; Lainnya)</h2>
          <p>
            Upload file CSV/JSON atau kelola daftar hotel agar otomatis tersedia di seluruh field autocomplete booking &amp; paket info.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setHotels(DEFAULT_HOTEL_MASTER);
              setUploadReport("Daftar hotel dikembalikan ke preset default. Klik Simpan untuk menerapkan.");
            }}
          >
            <RotateCcw size={14} /> Reset Default
          </button>
          <button type="button" className="btn btn-primary" onClick={saveAll} disabled={saving}>
            {saving ? "Menyimpan..." : "Simpan Master Hotel"}
          </button>
        </div>
      </div>

      <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "18px" }}>
        {/* Upload Area */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0] || null;
            void handleUploadFile(f);
          }}
          style={{
            border: "1.5px dashed #94A3B8",
            borderRadius: "10px",
            padding: "16px 18px",
            background: "#F8FAFC",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <Upload size={22} style={{ color: "#002B8F", flexShrink: 0 }} />
            <div>
              <strong style={{ display: "block", fontSize: "13px", color: "#002B8F" }}>
                Upload Data Master Hotel (CSV, TXT, atau JSON)
              </strong>
              <small style={{ fontSize: "11.5px", color: "#475569" }}>
                Kolom: Nama Hotel, Kota (Makkah/Madinah), Bintang, Jarak, Area — Drag &amp; drop file ke area ini atau pilih file.
              </small>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <select
              aria-label="Mode import master hotel"
              value={uploadMode}
              onChange={(e) => setUploadMode(e.target.value as "merge" | "replace")}
              style={{ height: "34px", fontSize: "12px", borderRadius: "6px", border: "1px solid #CBD5E1", padding: "0 8px", background: "#FFFFFF" }}
            >
              <option value="merge">Gabungkan dengan Daftar</option>
              <option value="replace">Ganti Seluruh Daftar</option>
            </select>
            <button type="button" className="btn btn-outline" onClick={downloadTemplateCsv} style={{ height: "34px", fontSize: "12px" }}>
              <Download size={14} /> Template CSV
            </button>
            <label className="btn btn-primary" style={{ height: "34px", fontSize: "12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Upload size={14} />
              <span>Pilih File Upload</span>
              <input
                type="file"
                accept=".csv,.txt,.json,text/csv,application/json,text/plain"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  void handleUploadFile(file);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </div>

        {uploadReport && (
          <div style={{ padding: "10px 14px", borderRadius: "8px", background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46", fontSize: "12px", fontWeight: 600 }}>
            {uploadReport}
          </div>
        )}
        {error && <div className="form-error">{error}</div>}

        {/* Manual quick add */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))", gap: "8px", alignItems: "end" }}>
          <Field label="Tambah Manual Nama Hotel">
            <input
              placeholder="e.g. Fairmont Makkah Clock Royal Tower"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddManual();
                }
              }}
            />
          </Field>
          <Field label="Kota">
            <select value={newCity} onChange={(e) => setNewCity(e.target.value)}>
              <option value="Makkah">Makkah</option>
              <option value="Madinah">Madinah</option>
              <option value="Jeddah">Jeddah</option>
              <option value="Riyadh">Riyadh</option>
              <option value="Taif">Taif</option>
            </select>
          </Field>
          <Field label="Bintang">
            <select value={newStars} onChange={(e) => setNewStars(e.target.value)}>
              <option value="5">5★</option>
              <option value="4">4★</option>
              <option value="3">3★</option>
            </select>
          </Field>
          <Field label="Jarak / Keterangan">
            <input
              placeholder="e.g. 50 m Pelataran Haram"
              value={newDistance}
              onChange={(e) => setNewDistance(e.target.value)}
            />
          </Field>
          <button type="button" className="btn btn-outline" onClick={handleAddManual} style={{ height: "38px", justifyContent: "center" }}>
            <Plus size={14} /> Tambah
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div className="segmented" role="group" aria-label="Filter kota master hotel">
            <button type="button" className={cityFilter === "ALL" ? "selected" : ""} onClick={() => setCityFilter("ALL")}>
              Semua ({counts.total})
            </button>
            <button type="button" className={cityFilter === "Makkah" ? "selected" : ""} onClick={() => setCityFilter("Makkah")}>
              Makkah ({counts.makkah})
            </button>
            <button type="button" className={cityFilter === "Madinah" ? "selected" : ""} onClick={() => setCityFilter("Madinah")}>
              Madinah ({counts.madinah})
            </button>
            {counts.other > 0 && (
              <button type="button" className={cityFilter === "OTHER" ? "selected" : ""} onClick={() => setCityFilter("OTHER")}>
                Lainnya ({counts.other})
              </button>
            )}
          </div>
          <SearchBox value={search} onChange={setSearch} placeholder="Cari nama hotel, area..." />
        </div>

        {/* Responsive Table with Smooth Horizontal Scroll on Narrow Viewports */}
        <div className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[680px] border-collapse text-[12.5px]">
            <thead>
              <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0", textAlign: "left", color: "#475569" }}>
                <th style={{ padding: "9px 12px", minWidth: "240px", whiteSpace: "nowrap" }}>Nama Hotel</th>
                <th style={{ padding: "9px 12px", minWidth: "110px", whiteSpace: "nowrap" }}>Kota</th>
                <th style={{ padding: "9px 12px", minWidth: "80px", whiteSpace: "nowrap" }}>Bintang</th>
                <th style={{ padding: "9px 12px", minWidth: "160px", whiteSpace: "nowrap" }}>Jarak / Area</th>
                <th style={{ padding: "9px 12px", minWidth: "76px", textAlign: "right", whiteSpace: "nowrap" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredHotels.map((h, idx) => (
                <tr key={`${h.id}-${idx}`} style={{ borderBottom: idx === filteredHotels.length - 1 ? "none" : "1px solid #F1F5F9" }}>
                  <td style={{ padding: "8px 12px", fontWeight: 700, color: "#002B8F", wordBreak: "break-word" }}>{h.name}</td>
                  <td style={{ padding: "8px 12px", color: "#334155", fontWeight: 600 }}>{h.city}</td>
                  <td style={{ padding: "8px 12px", color: "#475569" }}>{h.stars ? `★ ${h.stars}` : "—"}</td>
                  <td style={{ padding: "8px 12px", color: "#64748B", wordBreak: "break-word" }}>
                    {[h.distance, h.area].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td style={{ padding: "8px 12px", textAlign: "right" }}>
                    <button
                      type="button"
                      aria-label={`Hapus ${h.name}`}
                      onClick={() => setHotels((prev) => prev.filter((item) => item.id !== h.id || item.name !== h.name))}
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "#DC2626",
                        cursor: "pointer",
                        padding: "4px",
                      }}
                    >
                      <X size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredHotels.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ padding: "18px", textAlign: "center", color: "#64748B" }}>
                    Tidak ada hotel pada filter ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function DataMasterSettingsPanel({
  data,
  bookingsCount,
  paymentsCount,
  onToast,
  onRefresh,
  onNavigate,
}: {
  data: Data;
  bookingsCount: number;
  paymentsCount: number;
  onToast: (message: string) => void;
  onRefresh: () => Promise<void> | void;
  onNavigate?: (path: string) => void;
}) {
  const [modalTab, setModalTab] = useState<"download" | "upload" | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  const handleDirectDownload = async (format: "xlsx" | "csv", mode: "data" | "template") => {
    const key = `${format}-${mode}`;
    setDownloadingKey(key);
    setErrorMsg("");
    try {
      const res = await apiFetch(
        `/api/bookings/master-export?format=${format}&mode=${mode}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Gagal mengunduh file data master booking.");
      }
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const match = cd.match(/filename="?([^"]+)"?/i);
      const filename =
        match?.[1] ||
        `TAMIMA-Master-Booking-${mode}-${new Date().toISOString().slice(0, 10)}.${format}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`File ${filename} berhasil diunduh.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengunduh file.");
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <section className="panel" style={{ padding: "22px", display: "grid", gap: "18px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <div className="eyebrow">DATA MASTER / EXPORT &amp; APPEND-ONLY IMPORT</div>
          <h2 style={{ margin: "4px 0 4px" }}>Data Master Booking &amp; History Pembayaran</h2>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: "13px" }}>
            Unduh master data booking maupun template Excel, lalu unggah data baru dengan auto-penyesuaian kurs, termin, dan rekonsiliasi laporan akhir tanpa mengubah data eksisting.
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
          <button
            type="button"
            onClick={() => setModalTab("download")}
            className="btn btn-outline"
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            title="Download Data Master Booking (.xlsx / .csv) atau Template Import"
          >
            <Download size={15} />
            <span>Download Master</span>
          </button>
          <button
            type="button"
            onClick={() => setModalTab("upload")}
            className="btn btn-primary"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
            title="Upload Data Master Booking & Auto-Rekonsiliasi History Pembayaran Baru"
          >
            <Upload size={15} />
            <span>Upload Master</span>
          </button>
        </div>
      </div>

      {/* Live Snapshot Badges */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
        <Badge tone="neutral">{bookingsCount} Booking Eksisting</Badge>
        <Badge tone="neutral">{paymentsCount} History Payment Eksisting</Badge>
        <Badge tone="neutral">{data.parties.length} Client &amp; Vendor CRM</Badge>
        <Badge tone="success">Mode Append-Only (0 Perubahan Data Lama)</Badge>
      </div>

      {errorMsg && <div className="form-error">{errorMsg}</div>}

      {/* Quick Action Cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "12px",
        }}
      >
        <div
          style={{
            border: "1px solid var(--line)",
            borderRadius: "10px",
            padding: "16px",
            background: "var(--cream)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div>
            <strong style={{ display: "block", fontSize: "13px", color: "var(--navy)" }}>
              Excel Master Lengkap (.xlsx)
            </strong>
            <small style={{ color: "var(--muted)", fontSize: "12px", lineHeight: 1.45, display: "block", marginTop: "4px" }}>
              Berisi 3 sheet: Master_Bookings, Payment_History, dan Referensi_Sistem (Client, Vendor, Akun Kas).
            </small>
          </div>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => void handleDirectDownload("xlsx", "data")}
            className="btn btn-outline"
            style={{ width: "100%", justifyContent: "center", fontSize: "12px" }}
          >
            <Download size={14} />
            <span>{downloadingKey === "xlsx-data" ? "Mengunduh..." : "Download Master (.xlsx)"}</span>
          </button>
        </div>

        <div
          style={{
            border: "1px solid var(--line)",
            borderRadius: "10px",
            padding: "16px",
            background: "var(--cream)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div>
            <strong style={{ display: "block", fontSize: "13px", color: "var(--navy)" }}>
              Template Import Baru (.xlsx)
            </strong>
            <small style={{ color: "var(--muted)", fontSize: "12px", lineHeight: 1.45, display: "block", marginTop: "4px" }}>
              Template siap isi untuk booking baru dan transaksi lintas mata uang (IDR / USD / SAR).
            </small>
          </div>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => void handleDirectDownload("xlsx", "template")}
            className="btn btn-outline"
            style={{ width: "100%", justifyContent: "center", fontSize: "12px" }}
          >
            <Download size={14} />
            <span>{downloadingKey === "xlsx-template" ? "Mengunduh..." : "Download Template (.xlsx)"}</span>
          </button>
        </div>

        <div
          style={{
            border: "1px solid var(--line)",
            borderRadius: "10px",
            padding: "16px",
            background: "var(--cream)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div>
            <strong style={{ display: "block", fontSize: "13px", color: "var(--navy)" }}>
              CSV Master Bookings (.csv)
            </strong>
            <small style={{ color: "var(--muted)", fontSize: "12px", lineHeight: 1.45, display: "block", marginTop: "4px" }}>
              Format tabular UTF-8 ringan untuk audit cepat atau diunggah kembali bersama booking baru.
            </small>
          </div>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => void handleDirectDownload("csv", "data")}
            className="btn btn-outline"
            style={{ width: "100%", justifyContent: "center", fontSize: "12px" }}
          >
            <Download size={14} />
            <span>{downloadingKey === "csv-data" ? "Mengunduh..." : "Download Master (.csv)"}</span>
          </button>
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) {
              setPickedFile(f);
              setModalTab("upload");
            }
          }}
          style={{
            border: "1px solid var(--orange-line)",
            borderRadius: "10px",
            padding: "16px",
            background: "var(--orange-soft)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div>
            <strong style={{ display: "block", fontSize: "13px", color: "var(--navy)" }}>
              Upload &amp; Auto-Rekonsiliasi
            </strong>
            <small style={{ color: "var(--navy2)", fontSize: "12px", lineHeight: 1.45, display: "block", marginTop: "4px" }}>
              Pilih atau tarik file untuk langsung di-scan, lalu jalankan perintah lanjutan (Terapkan Semua / Valid Saja / Booking Saja / Download Hasil Scan).
            </small>
          </div>
          <div style={{ display: "grid", gap: "6px" }}>
            <label
              className="btn btn-primary"
              style={{
                width: "100%",
                justifyContent: "center",
                fontSize: "12px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <Upload size={14} />
              <span>Pilih File &amp; Scan</span>
              <input
                type="file"
                accept=".xlsx,.csv,.txt,.json"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) {
                    setPickedFile(f);
                    setModalTab("upload");
                  }
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setPickedFile(null);
                setModalTab("upload");
              }}
              className="btn btn-outline"
              style={{ width: "100%", justifyContent: "center", fontSize: "11.5px", background: "#FFFFFF" }}
            >
              <span>Buka Panel Upload</span>
            </button>
          </div>
        </div>
      </div>

      <div className="settings-note">
        <ShieldCheck size={18} />
        <span>
          Seluruh booking dan history pembayaran yang sudah ada otomatis dilewati saat unggah ulang sehingga data berjalan tidak pernah berubah atau terhapus, dan persamaan kas laporan akhir tetap cocok Rp 0 selisih.
        </span>
      </div>

      <Suspense fallback={null}>
        <MasterBookingModal
          open={modalTab !== null}
          initialTab={modalTab || "upload"}
          initialPickedFile={pickedFile}
          accounts={data.accounts || []}
          bookingsCount={bookingsCount}
          paymentsCount={paymentsCount}
          onClose={() => {
            setModalTab(null);
            setPickedFile(null);
          }}
          onToast={onToast}
          onNavigate={onNavigate}
          onCommitted={async (msg) => {
            onToast(msg);
            await onRefresh();
          }}
        />
      </Suspense>
    </section>
  );
}

function ServiceInlineHcnCell({booking,onSaved,onToast}:{booking:Booking;onSaved?:()=>Promise<void>|void;onToast?:(m:string)=>void}) {
  const savedVal = extractBookingHcnResv(booking);
  const [draft, setDraft] = useState(savedVal);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setDraft(savedVal); }, [savedVal, booking.id]);
  const cancelled = isBookingCancelled(booking);
  const cleanDraft = normalizeHcnResvNumber(draft);
  const dirty = cleanDraft !== savedVal;
  const save = async () => {
    if (!dirty || saving || cancelled) { setDraft(savedVal); return; }
    setSaving(true);
    try {
      const r = await apiFetch(`/api/bookings/${booking.id}/hcn`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hcnResvNumber: cleanDraft }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || "Gagal menyimpan HCN / RESV");
      setDraft(cleanDraft);
      await onSaved?.();
      onToast?.(cleanDraft ? `HCN / RESV ${booking.reference} disimpan: ${cleanDraft}` : `HCN / RESV ${booking.reference} dikosongkan.`);
    } catch (err) {
      setDraft(savedVal);
      onToast?.(err instanceof Error ? err.message : "Gagal menyimpan HCN / RESV");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "4px", minWidth: "128px", maxWidth: "170px" }} onClick={e => e.stopPropagation()}>
      <input
        type="text"
        value={draft}
        disabled={cancelled || saving}
        maxLength={120}
        aria-label={`Nomor HCN atau RESV booking ${booking.reference}`}
        placeholder={cancelled ? "Cancelled" : "Isi HCN / RESV..."}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
          else if (e.key === "Escape") { setDraft(savedVal); e.currentTarget.blur(); }
        }}
        onBlur={() => { if (dirty) void save(); }}
        style={{
          width: "100%",
          padding: "4px 7px",
          borderRadius: "6px",
          border: dirty ? "1px solid #f59e0b" : draft ? "1px solid #cbd5e1" : "1px dashed #cbd5e1",
          background: cancelled ? "#f1f5f9" : dirty ? "#fffbeb" : "#ffffff",
          fontFamily: draft ? "monospace" : "inherit",
          fontSize: "11px",
          fontWeight: draft ? 700 : 400,
          color: "#0f172a",
        }}
      />
      {dirty && !cancelled && (
        <button
          type="button"
          onMouseDown={e => { e.preventDefault(); void save(); }}
          aria-label={`Simpan HCN RESV ${booking.reference}`}
          title="Simpan HCN / RESV"
          style={{ padding: "4px 6px", borderRadius: "6px", border: 0, background: "#002B8F", color: "#fff", cursor: "pointer", display: "grid", placeItems: "center" }}
        >
          <Check size={12} />
        </button>
      )}
    </div>
  );
}

function ServicePage({bookings,data,partyName,onSelect,openPayment,onOpenVoucher,onOpenMobilePass,onOpenDocs,onRefresh,onToast,canCreateBooking=true,canRecordPayment=true,onNewBooking,onNavigate,emptyMeta}:{bookings:Booking[];data:Data;partyName:(id:number|null)=>string;onSelect:(b:Booking,list?:Booking[])=>void;openPayment:(d:"in"|"out",b?:Booking)=>void;onOpenVoucher?:(b:Booking)=>void;onOpenMobilePass?:(b:Booking)=>void;onOpenDocs?:(b:Booking)=>void;onRefresh?:()=>Promise<void>|void;onToast?:(m:string)=>void;canCreateBooking?:boolean;canRecordPayment?:boolean;onNewBooking?:()=>void;onNavigate?:(path:string)=>void;emptyMeta?:{purpose:string;prerequisites:string;relatedPath?:string;relatedLabel?:string}}) {
  const [search, setSearch] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("ALL");
  const [clientFilter, setClientFilter] = useState("ALL");
  const [hideFilterBar, setHideFilterBar] = useState(false);
  const [hotelAgreementBooking, setHotelAgreementBooking] = useState<Booking | null>(null);
  const svcSel = useTableSelection<number>();

  const clientsInService = useMemo(() => {
    const ids = Array.from(new Set(bookings.map((b) => b.clientId).filter(Boolean)));
    return ids.map((id) => data.parties.find((p) => p.id === id)).filter(Boolean) as Party[];
  }, [bookings, data]);

  const filtered = useMemo(() => {
    return bookings.filter((b) => {
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const sDetails = parseServiceDetails(b);
        const searchTerms = [
          b.reference,
          extractBookingHcnResv(b, sDetails),
          b.description,
          partyName(b.clientId),
          partyName(b.vendorId),
          b.invoiceDate,
          sDetails?.hotelName,
          sDetails?.hotelCity,
          sDetails?.multiRoomType,
          ...(sDetails?.roomTypes || []),
          sDetails?.route,
          sDetails?.armadaRoute,
          sDetails?.visaProduct,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!searchTerms.includes(q)) return false;
      }
      if (paymentStatus !== "ALL") {
        const paid = bookingPaid(b, data, "in");
        const sellAmount = num(b.sell);
        if (paymentStatus === "PAID" && paid < sellAmount) return false;
        if (paymentStatus === "PARTIAL" && (paid <= 0 || paid >= sellAmount)) return false;
        if (paymentStatus === "UNPAID" && paid > 0) return false;
      }
      if (clientFilter !== "ALL" && String(b.clientId) !== String(clientFilter)) {
        return false;
      }
      return true;
    });
  }, [bookings, search, paymentStatus, clientFilter, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const isFilterActive = Boolean(search.trim()) || paymentStatus !== "ALL" || clientFilter !== "ALL";
  const resetFilters = () => {
    setSearch("");
    setPaymentStatus("ALL");
    setClientFilter("ALL");
  };

  return (
    <section className="panel table-panel">
      <div className="panel-heading">
        <div>
          <h2>Service bookings</h2>
          <p>{bookings.length} booking{bookings.length === 1 ? "" : "s"} in this service</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <SearchBox placeholder="Cari reference, HCN/RESV, client..." value={search} onChange={setSearch} onClear={() => setSearch("")} />
          <TableExportButton
            size="xs"
            disabled={!filtered.length}
            getData={() => ({
              filename: `tamima-service-bookings-${today()}`,
              sheetName: "Service Bookings",
              title: "Daftar Booking Layanan",
              subtitle: `${filtered.length} booking terfilter`,
              headers: ["Referensi", "HCN / RESV No.", "Layanan", "Tanggal", "Client / Agent", "Vendor", "Mata Uang Jual", "Harga Jual", "Terbayar Agent", "Agent (%)", "Mata Uang HPP", "HPP", "Terbayar Vendor", "Vendor (%)", "Piutang Client", "Status", "Deskripsi"],
              rows: filtered.map((b) => {
                const inProg = computeBookingSideProgress(b, data.payments, "in");
                const outProg = computeBookingSideProgress(b, data.payments, "out");
                return [
                  b.reference,
                  extractBookingHcnResv(b) || "—",
                  b.service,
                  b.invoiceDate,
                  partyName(b.clientId),
                  partyName(b.vendorId),
                  inProg.originCurrency,
                  inProg.totalBill,
                  inProg.paidOriginal,
                  inProg.percentage,
                  outProg.originCurrency,
                  outProg.totalBill,
                  outProg.paidOriginal,
                  outProg.percentage,
                  inProg.remainingOriginal,
                  b.status,
                  b.description,
                ];
              }),
            })}
          />
          <button
            type="button"
            className="btn btn-outline"
            style={{ height: "30px", fontSize: "11px", padding: "0 9px", display: "inline-flex", alignItems: "center", gap: "5px" }}
            onClick={() => setHideFilterBar((v) => !v)}
            aria-expanded={!hideFilterBar}
          >
            {hideFilterBar ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{hideFilterBar ? "Tampilkan Filter" : "Hide Filter"}</span>
          </button>
        </div>
      </div>

      {!hideFilterBar && (
      <div className="filter-search-toolbar">
        <div className="filter-search-row">
          <div className="filter-search-group">
            <span className="filter-search-label">Status Bayar:</span>
            <select aria-label="Filter Status Pembayaran" className="filter-search-select" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
              <option value="ALL">Semua Status</option>
              <option value="PAID">Lunas (Paid)</option>
              <option value="PARTIAL">Sebagian (Partial)</option>
              <option value="UNPAID">Belum Bayar (Unpaid)</option>
            </select>
          </div>

          <div className="filter-search-group">
            <span className="filter-search-label">Client / Agent:</span>
            <select aria-label="Filter Client" className="filter-search-select" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
              <option value="ALL">Semua Client ({clientsInService.length})</option>
              {clientsInService.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          {isFilterActive && (
            <button type="button" onClick={resetFilters} className="btn-reset-filters" title="Reset filter">
              <RotateCcw size={12} /> Reset Filter
            </button>
          )}
        </div>

        <div className="filter-meta-row">
          <div className="filter-count-badge">
            <Filter size={13} style={{ color: "#3b82f6" }} />
            <span>Menampilkan <strong>{filtered.length}</strong> dari {bookings.length} booking</span>
          </div>

          {isFilterActive && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              {search && (
                <span className="filter-pill-tag">
                  Cari: &quot;{search}&quot;
                  <button type="button" aria-label="Hapus filter pencarian" onClick={() => setSearch("")}><X size={11} /></button>
                </span>
              )}
              {paymentStatus !== "ALL" && (
                <span className="filter-pill-tag">
                  Status: {paymentStatus === "PAID" ? "Lunas" : paymentStatus === "PARTIAL" ? "Sebagian" : "Belum Bayar"}
                  <button type="button" aria-label="Hapus filter status pembayaran" onClick={() => setPaymentStatus("ALL")}><X size={11} /></button>
                </span>
              )}
              {clientFilter !== "ALL" && (
                <span className="filter-pill-tag">
                  Client: {partyName(Number(clientFilter))}
                  <button type="button" aria-label="Hapus filter client" onClick={() => setClientFilter("ALL")}><X size={11} /></button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      )}

      <BatchActionBar
        count={svcSel.count}
        totalFiltered={filtered.length}
        label="booking"
        onSelectAll={() => svcSel.toggleAll(filtered.map((b) => b.id))}
        onClear={svcSel.clear}
        onExportCsv={() => {
          const picked = filtered.filter((b) => svcSel.selectedSet.has(b.id));
          downloadBatchCsv(
            `tamima-service-bookings-selected-${today()}`,
            ["Referensi", "HCN / RESV No.", "Layanan", "Tanggal", "Client / Agent", "Vendor", "Sell", "Mata Uang Jual", "HPP", "Mata Uang HPP", "Status", "Deskripsi"],
            picked.map((b) => {
              const sDetails = parseServiceDetails(b);
              return [b.reference, extractBookingHcnResv(b, sDetails) || "-", b.service, b.invoiceDate, partyName(b.clientId), partyName(b.vendorId), b.sell, sellCur(b), b.hpp, costCur(b), b.status, b.description];
            })
          );
        }}
      />
      {filtered.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: "32px", textAlign: "center" }}>
                  <input
                    type="checkbox"
                    aria-label="Pilih semua booking layanan"
                    checked={svcSel.areAllSelected(filtered.map((b) => b.id))}
                    onChange={() => svcSel.toggleAll(filtered.map((b) => b.id))}
                    className="h-3.5 w-3.5 accent-[#FF5A00] cursor-pointer"
                  />
                </th>
                <th>Reference</th>
                <th>HCN / RESV No.</th>
                <th>Client / Vendor</th>
                <th className="right">Sell</th>
                <th className="right">HPP</th>
                <th>Client balance</th>
                <th style={{ width: "160px", textAlign: "center" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((b) => {
                const inProg = computeBookingSideProgress(b, data.payments, "in");
                const outProg = computeBookingSideProgress(b, data.payments, "out");
                const laLink = extractLaB2bLink(b);
                const parentBooking = laLink.parentBookingId
                  ? data.bookings.find((x) => x.id === laLink.parentBookingId)
                  : undefined;
                return (
                <tr key={b.id} className={svcSel.isSelected(b.id) ? "bg-orange-50/50" : undefined}>
                  <td style={{ width: "32px", textAlign: "center" }}>
                    <input
                      type="checkbox"
                      aria-label={`Pilih booking ${b.reference}`}
                      checked={svcSel.isSelected(b.id)}
                      onChange={() => svcSel.toggle(b.id)}
                      className="h-3.5 w-3.5 accent-[#002B8F] cursor-pointer"
                    />
                  </td>
                  <td>
                    <button className="table-link" onClick={() => onSelect(b, filtered)}>{b.reference}</button>
                    <small className="block-muted">{b.description}</small>
                    {laLink.isPartOfLaB2b && (
                      <div style={{ marginTop: "4px" }}>
                        <button
                          type="button"
                          onClick={() => parentBooking && onSelect(parentBooking, filtered)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "1px 6px",
                            borderRadius: "5px",
                            fontSize: "10px",
                            fontWeight: 700,
                            border: "1px solid rgba(29, 78, 216, 0.3)",
                            background: "#EEF3FC",
                            color: "#002B8F",
                            cursor: parentBooking ? "pointer" : "default",
                          }}
                          title={`Bagian dari LA B2B ${laLink.parentReference} (${laLink.parentPackageName})`}
                        >
                          LA B2B: {laLink.parentReference}
                          {laLink.excludesRevenueFromTotals ? " · Omzet Induk" : ""}
                        </button>
                      </div>
                    )}
                  </td>
                  <td>
                    <ServiceInlineHcnCell booking={b} onSaved={onRefresh} onToast={onToast} />
                  </td>
                  <td>
                    {partyName(b.clientId)}
                    <small className="block-muted">{partyName(b.vendorId)}</small>
                  </td>
                  <td className="right">
                    {money(b.sell, sellCur(b))}
                    {laLink.excludesRevenueFromTotals && (
                      <small className="block-muted" style={{ color: "#1d4ed8", fontWeight: 600 }}>Ikut Induk LA</small>
                    )}
                  </td>
                  <td className="right">{money(b.hpp, costCur(b))}</td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>
                    {laLink.excludesRevenueFromTotals ? (
                      <Badge tone="neutral">Termasuk LA B2B</Badge>
                    ) : (
                      <Badge tone={inProg.isPaid ? "success" : "warning"}>
                        {inProg.isPaid ? "Agent 100%" : `Agent ${formatPaymentPct(inProg.percentage)} · ${money(inProg.remainingOriginal, sellCur(b))} due`}
                      </Badge>
                    )}
                    <small className="block-muted">Vendor {formatPaymentPct(outProg.percentage)}</small>
                    {b.service.toLowerCase().includes("hotel") && (() => {
                      const ag = extractHotelAgreementFromDetails(b.serviceDetails);
                      const agStatus = ag?.status || "Unconfirmed";
                      return (
                        <div style={{ marginTop: "4px", display: "flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => setHotelAgreementBooking(b)}
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold transition hover:opacity-85 cursor-pointer ${getHotelAgreementBadgeClasses(agStatus)}`}
                            title={
                              ag?.agreementNo
                                ? `Agreement: ${ag.agreementNo}${ag.syarikahName ? ` · ${ag.syarikahName}` : ""}`
                                : "Klik untuk input status & dokumen Agreement Hotel"
                            }
                          >
                            {agStatus}
                          </button>
                          {(ag?.agreementNo || ag?.syarikahName) && (
                            <span
                              className="max-w-[125px] truncate text-[10px] font-mono text-slate-500"
                              title={[ag.agreementNo, ag.syarikahName].filter(Boolean).join(" · ")}
                            >
                              {ag.agreementNo || ag.syarikahName}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td style={{ textAlign: "center" }}>
                    <div className="inline-flex items-center justify-center gap-1">
                      {b.service.toLowerCase().includes("hotel") && (
                        <button
                          type="button"
                          onClick={() => setHotelAgreementBooking(b)}
                          title="Status Approval Agreement Hotel"
                          aria-label={`Status approval agreement hotel ${b.reference}`}
                          className={ROW_ICON_BTN_WARNING}
                        >
                          <ShieldCheck size={13} />
                        </button>
                      )}
                      {onOpenDocs && (
                        <button
                          type="button"
                          onClick={() => onOpenDocs(b)}
                          title="Dokumen & Link Workflow"
                          aria-label={`Dokumen ${b.reference}`}
                          className={ROW_ICON_BTN}
                        >
                          <FileText size={13} />
                        </button>
                      )}
                      {onOpenMobilePass && isRouteRelevantForBooking(b) && (
                        <button
                          type="button"
                          onClick={() => onOpenMobilePass(b)}
                          title="Boarding Pass Mobile"
                          aria-label={`Boarding pass ${b.reference}`}
                          className={ROW_ICON_BTN_WARNING}
                        >
                          <Smartphone size={13} />
                        </button>
                      )}
                      {onOpenVoucher && (
                        <button
                          type="button"
                          onClick={() => onOpenVoucher(b)}
                          title="Cetak Voucher Reservasi"
                          aria-label={`Voucher ${b.reference}`}
                          className={ROW_ICON_BTN_ACCENT}
                        >
                          <Printer size={13} />
                        </button>
                      )}
                      {canRecordPayment && (
                        <button
                          type="button"
                          onClick={() => openPayment("in", b)}
                          title="Catat Pay In (Penerimaan Client)"
                          aria-label={`Pay In ${b.reference}`}
                          className={ROW_ICON_BTN_SUCCESS}
                        >
                          <ArrowDownLeft size={13} />
                        </button>
                      )}
                      {canRecordPayment && (
                        <button
                          type="button"
                          onClick={() => openPayment("out", b)}
                          title="Catat Pay Out (Pembayaran Vendor)"
                          aria-label={`Pay Out ${b.reference}`}
                          className={ROW_ICON_BTN_WARNING}
                        >
                          <ArrowUpRight size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ padding: "24px 16px" }}>
          <EmptyState
            icon={bookings.length ? <Search size={22} /> : <Layers size={22} />}
            title={bookings.length ? "No matching bookings found" : "No bookings in this service yet"}
            detail={
              bookings.length
                ? "Try adjusting your search keyword, payment status, or client filter."
                : [
                    emptyMeta?.purpose || "Create a booking to start tracking HPP, client payments, and vendor obligations for this service.",
                    emptyMeta?.prerequisites,
                  ]
                    .filter(Boolean)
                    .join(" ")
            }
            action={
              isFilterActive ? (
                <button type="button" onClick={resetFilters} className="btn btn-outline" style={{ fontSize: "12px" }}>
                  <RotateCcw size={13} /> Reset Filter
                </button>
              ) : (
                <>
                  {canCreateBooking && onNewBooking && (
                    <button type="button" onClick={onNewBooking} className="btn btn-primary" style={{ fontSize: "12px" }}>
                      <Plus size={14} /> New Booking
                    </button>
                  )}
                  {emptyMeta?.relatedPath && onNavigate && (
                    <button type="button" onClick={() => onNavigate(emptyMeta.relatedPath!)} className="btn btn-outline" style={{ fontSize: "12px" }}>
                      <ArrowRight size={13} /> {emptyMeta.relatedLabel || "Open related module"}
                    </button>
                  )}
                </>
              )
            }
          />
        </div>
      )}
      {hotelAgreementBooking && (
        <Suspense fallback={null}>
          <HotelAgreementModal
            booking={hotelAgreementBooking}
            onClose={() => setHotelAgreementBooking(null)}
            onSaved={async () => {
              setHotelAgreementBooking(null);
              await onRefresh?.();
            }}
            onToast={(msg) => onToast?.(msg)}
          />
        </Suspense>
      )}
    </section>
  );
}
function TrendChart({payments,from,to}:{payments:Payment[];from:string;to:string}) {const start=new Date(from+"T12:00:00"),end=new Date(to+"T12:00:00");const diff=Math.max(0,Math.round((end.getTime()-start.getTime())/86400000));const count=Math.min(7,diff+1);const buckets=Array.from({length:count},(_,i)=>{const a=new Date(start);a.setDate(start.getDate()+Math.floor(i*(diff+1)/count));const z=new Date(start);z.setDate(start.getDate()+Math.floor((i+1)*(diff+1)/count)-1);const d1=a.toISOString().slice(0,10),d2=z.toISOString().slice(0,10);const group=payments.filter(p=>p.transactionDate>=d1&&p.transactionDate<=d2);return {label:shortDate(d1),in:group.filter(p=>p.direction==="in").reduce((s,p)=>s+num(p.baseAmount),0),out:group.filter(p=>p.direction==="out").reduce((s,p)=>s+num(p.baseAmount),0)};});const max=Math.max(1,...buckets.flatMap(x=>[x.in,x.out]));const points=(key:"in"|"out")=>buckets.map((b,i)=>`${count===1?50:5+i*90/(count-1)},${90-b[key]/max*76}`).join(" ");return <div className="trend-chart"><div className="chart-scale"><span>{max>=1000000?`${Math.round(max/1000000)}M`:Math.round(max/1000)+"K"}</span><span>{max>=1000000?`${Math.round(max/2000000)}M`:Math.round(max/2000)+"K"}</span><span>0</span></div><div className="chart-main"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Pay In and Pay Out trend" role="img"><line x1="0" x2="100" y1="14" y2="14"/><line x1="0" x2="100" y1="52" y2="52"/><line x1="0" x2="100" y1="90" y2="90"/><polyline className="line-in" points={points("in")}/><polyline className="line-out" points={points("out")}/></svg><div className="chart-labels">{buckets.map((b,i)=><span key={i}>{b.label}</span>)}</div></div></div>;}
function ProfitLossReport({
  data,
  partyName,
  authBlock,
  currentUser,
  draftTextToggle,
  onOpenDraft,
  orientationMode = "auto",
  syncedDateRange,
  previewRequest,
  onExportPnlXls,
}: {
  data: Data;
  partyName: (id: number | null) => string;
  authBlock: ReactNode;
  currentUser?: VerifiedSessionUser | null;
  draftTextToggle?: boolean;
  onOpenDraft?: (target: DraftTarget) => void;
  orientationMode?: PrintOrientationMode;
  syncedDateRange?: GlobalDateRange;
  previewRequest?: { format: PreviewExportFormat; nonce: number } | null;
  onExportPnlXls?: (customFilename?: string, options?: ExportXlsOptions) => void;
}) {
  const [periodPreset, setPeriodPreset] = useState(() => {
    if (!syncedDateRange || !syncedDateRange.isFiltered) return "ALL";
    if (syncedDateRange.preset === "TODAY") return "TODAY";
    if (syncedDateRange.preset === "THIS_MONTH") return "THIS_MONTH";
    return "CUSTOM";
  });
  const [customFrom, setCustomFrom] = useState(() => syncedDateRange?.from || today());
  const [customTo, setCustomTo] = useState(() => syncedDateRange?.to || today());
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [clientFilter, setClientFilter] = useState("ALL");
  const [profitStatusFilter, setProfitStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const syncedKey = syncedDateRange
    ? `${syncedDateRange.preset}:${syncedDateRange.from ?? ""}:${syncedDateRange.to ?? ""}`
    : "";
  const prevSyncedKeyRef = useRef(syncedKey);
  useEffect(() => {
    if (prevSyncedKeyRef.current === syncedKey) return;
    prevSyncedKeyRef.current = syncedKey;
    if (!syncedDateRange || !syncedDateRange.isFiltered) {
      setPeriodPreset("ALL");
      setCustomFrom(today());
      setCustomTo(today());
      return;
    }
    if (syncedDateRange.preset === "TODAY") {
      setPeriodPreset("TODAY");
    } else if (syncedDateRange.preset === "THIS_MONTH") {
      setPeriodPreset("THIS_MONTH");
    } else {
      setPeriodPreset("CUSTOM");
    }
    setCustomFrom(syncedDateRange.from || today());
    setCustomTo(syncedDateRange.to || today());
  }, [syncedKey, syncedDateRange]);

  const dateRange = useMemo(() => {
    const t = today();
    if (periodPreset === "TODAY") {
      return { from: t, to: t };
    }
    if (periodPreset === "THIS_MONTH") {
      const m = resolveGlobalDateRange("THIS_MONTH", undefined, undefined, t);
      return { from: m.from || t, to: m.to || t };
    }
    if (periodPreset === "THIS_QUARTER") {
      const [yr, mo] = t.split("-").map(Number);
      const qMonth = Math.floor((mo - 1) / 3) * 3;
      const start = new Date(Date.UTC(yr, qMonth, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(yr, qMonth + 3, 0)).toISOString().slice(0, 10);
      return { from: start, to: end };
    }
    if (periodPreset === "THIS_YEAR") {
      const [yr] = t.split("-");
      return { from: `${yr}-01-01`, to: `${yr}-12-31` };
    }
    if (periodPreset === "CUSTOM") {
      const f = customFrom || t;
      const toVal = customTo || t;
      return f <= toVal ? { from: f, to: toVal } : { from: toVal, to: f };
    }
    return null;
  }, [periodPreset, customFrom, customTo]);

  const bookingPnlRows = useMemo(() => {
    return data.bookings.map(b => {
      const ins = data.payments.filter(p => {
        if (p.bookingId !== b.id || p.direction !== "in" || isPaymentVoidedOrReversal(p) || isAgentAdminFeeChargePayment(p)) return false;
        if (!dateRange) return true;
        return p.transactionDate >= dateRange.from && p.transactionDate <= dateRange.to;
      });
      const outs = data.payments.filter(p => {
        if (p.bookingId !== b.id || p.direction !== "out" || isPaymentVoidedOrReversal(p)) return false;
        if (!dateRange) return true;
        return p.transactionDate >= dateRange.from && p.transactionDate <= dateRange.to;
      });

      const payInIDR = ins.reduce((sum, p) => sum + num(p.baseAmount), 0);
      const payOutIDR = outs.reduce((sum, p) => sum + num(p.baseAmount), 0);
      const netProfitIDR = payInIDR - payOutIDR;
      const marginPct = payInIDR > 0 ? (netProfitIDR / payInIDR) * 100 : (payOutIDR > 0 ? -100 : 0);

      const inCurrencies: Record<string, number> = {};
      ins.forEach(p => { inCurrencies[p.currency] = (inCurrencies[p.currency] || 0) + num(p.amount); });
      const inOrigStr = Object.entries(inCurrencies).map(([c, v]) => money(v, c)).join(" + ");

      const outCurrencies: Record<string, number> = {};
      outs.forEach(p => { outCurrencies[p.currency] = (outCurrencies[p.currency] || 0) + num(p.amount); });
      const outOrigStr = Object.entries(outCurrencies).map(([c, v]) => money(v, c)).join(" + ");

      const inProg = computeBookingSideProgress(b, data.payments, "in");
      const outProg = computeBookingSideProgress(b, data.payments, "out");
      const admOutIDR = outs.reduce((sum, p) => sum + Math.max(0, computePaymentAdminFeeBaseIdr(p)), 0);

      let status: "PROFIT" | "LOSS" | "BREAKEVEN" | "UNPAID" = "UNPAID";
      if (payInIDR === 0 && payOutIDR === 0) {
        status = "UNPAID";
      } else if (netProfitIDR > 0) {
        status = "PROFIT";
      } else if (netProfitIDR < 0) {
        status = "LOSS";
      } else {
        status = "BREAKEVEN";
      }

      const hasActivity = !dateRange || (b.invoiceDate >= dateRange.from && b.invoiceDate <= dateRange.to) || (ins.length + outs.length > 0);

      return {
        booking: b,
        ins,
        outs,
        inProg,
        outProg,
        payInIDR,
        payOutIDR,
        admOutIDR,
        inOrigStr,
        outOrigStr,
        netProfitIDR,
        marginPct,
        status,
        hasActivity,
      };
    });
  }, [data.bookings, data.payments, dateRange]);

  const filteredRows = useMemo(() => {
    return bookingPnlRows.filter(row => {
      if (isBookingCancelled(row.booking) && Math.abs(row.payInIDR) < 1 && Math.abs(row.payOutIDR) < 1) return false;
      if (dateRange && !row.hasActivity) return false;
      if (serviceFilter !== "ALL" && row.booking.service.toLowerCase() !== serviceFilter.toLowerCase()) return false;
      if (clientFilter !== "ALL" && String(row.booking.clientId) !== clientFilter) return false;
      if (profitStatusFilter !== "ALL" && row.status !== profitStatusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const sDetails = parseServiceDetails(row.booking);
        const terms = [
          row.booking.reference,
          row.booking.description,
          row.booking.service,
          partyName(row.booking.clientId),
          partyName(row.booking.vendorId),
          sDetails?.hotelName,
          sDetails?.hotelCity,
          sDetails?.route,
          sDetails?.armadaRoute,
          sDetails?.visaProduct,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!terms.includes(q)) return false;
      }
      return true;
    });
  }, [bookingPnlRows, dateRange, serviceFilter, clientFilter, profitStatusFilter, search, partyName]);

  const totalSalesInIDR = filteredRows.reduce((s, r) => s + r.payInIDR, 0);
  const totalSalesOutIDR = filteredRows.reduce((s, r) => s + r.payOutIDR, 0);
  const totalSalesAdmOutIDR = filteredRows.reduce((s, r) => s + r.admOutIDR, 0);
  const totalSalesProfitIDR = totalSalesInIDR - totalSalesOutIDR;
  const blendedMarginPct = totalSalesInIDR > 0 ? (totalSalesProfitIDR / totalSalesInIDR) * 100 : 0;
  const profitCount = filteredRows.filter(r => r.status === "PROFIT").length;
  const lossCount = filteredRows.filter(r => r.status === "LOSS").length;
  const breakevenCount = filteredRows.filter(r => r.status === "BREAKEVEN").length;
  const unpaidCount = filteredRows.filter(r => r.status === "UNPAID").length;

  const pnlMultiCurrency = useMemo(() => {
    const originMap = new Map<string, {
      currency: string;
      sellBill: number;
      sellPaid: number;
      receivable: number;
      hppBill: number;
      hppPaid: number;
      payable: number;
    }>();
    const cashFlowMap = new Map<string, { currency: string; inAmt: number; outAmt: number; inIdr: number; outIdr: number }>();
    const ensureOrigin = (cur: string) => {
      const c = (cur || "IDR").toUpperCase();
      let row = originMap.get(c);
      if (!row) {
        row = { currency: c, sellBill: 0, sellPaid: 0, receivable: 0, hppBill: 0, hppPaid: 0, payable: 0 };
        originMap.set(c, row);
      }
      return row;
    };
    const ensureFlow = (cur: string) => {
      const c = (cur || "IDR").toUpperCase();
      let row = cashFlowMap.get(c);
      if (!row) {
        row = { currency: c, inAmt: 0, outAmt: 0, inIdr: 0, outIdr: 0 };
        cashFlowMap.set(c, row);
      }
      return row;
    };
    filteredRows.forEach((r) => {
      const oIn = ensureOrigin(r.inProg.originCurrency);
      oIn.sellBill += r.inProg.totalBill;
      oIn.sellPaid += r.inProg.paidOriginal;
      oIn.receivable += r.inProg.remainingOriginal;
      const oOut = ensureOrigin(r.outProg.originCurrency);
      oOut.hppBill += r.outProg.totalBill;
      oOut.hppPaid += r.outProg.paidOriginal;
      oOut.payable += r.outProg.remainingOriginal;
      r.ins.forEach((p) => {
        const f = ensureFlow(p.currency);
        f.inAmt += num(p.amount);
        f.inIdr += num(p.baseAmount);
      });
      r.outs.forEach((p) => {
        const f = ensureFlow(p.currency);
        f.outAmt += num(p.amount);
        f.outIdr += num(p.baseAmount);
      });
    });
    const order = (c: string) => (c === "SAR" ? 0 : c === "USD" ? 1 : c === "IDR" ? 2 : 3);
    return {
      byOrigin: Array.from(originMap.values()).sort((a, b) => order(a.currency) - order(b.currency)),
      byCashFlow: Array.from(cashFlowMap.values()).sort((a, b) => order(a.currency) - order(b.currency)),
    };
  }, [filteredRows]);

  const clientsInBookings = useMemo(() => {
    const set = new Set<number>();
    data.bookings.forEach(b => { if (b.clientId) set.add(b.clientId); });
    return data.parties.filter(p => set.has(p.id));
  }, [data.bookings, data.parties]);

  const serviceBreakdown = useMemo(() => {
    const map = new Map<string, { service: string; count: number; payIn: number; payOut: number; profit: number; margin: number }>();
    SERVICE_KEYS.forEach(k => {
      const title = getServiceDisplayLabel(k);
      map.set(k.toLowerCase(), { service: title, count: 0, payIn: 0, payOut: 0, profit: 0, margin: 0 });
    });

    filteredRows.forEach(r => {
      const key = r.booking.service.toLowerCase();
      let item = map.get(key);
      if (!item) {
        item = { service: getServiceDisplayLabel(r.booking.service), count: 0, payIn: 0, payOut: 0, profit: 0, margin: 0 };
        map.set(key, item);
      }
      item.count += 1;
      item.payIn += r.payInIDR;
      item.payOut += r.payOutIDR;
      item.profit += r.netProfitIDR;
    });

    const result: { service: string; count: number; payIn: number; payOut: number; profit: number; margin: number }[] = [];
    map.forEach(item => {
      if (item.count > 0 || item.payIn > 0 || item.payOut > 0) {
        item.margin = item.payIn > 0 ? (item.profit / item.payIn) * 100 : 0;
        result.push(item);
      }
    });
    return result;
  }, [filteredRows]);

  const generalPayments = useMemo(() => {
    return data.payments.filter(p => {
      if (p.bookingId || isPaymentVoidedOrReversal(p)) return false;
      if (!dateRange) return true;
      return p.transactionDate >= dateRange.from && p.transactionDate <= dateRange.to;
    });
  }, [data.payments, dateRange]);

  const txAdminFeePayments = useMemo(() => {
    return data.payments.filter(p => {
      if (p.direction !== "out") return false;
      if (isPaymentVoidedOrReversal(p) || isRemittanceAdminFeePayment(p)) return false;
      if (computePaymentAdminFeeBaseIdr(p) <= 0) return false;
      if (!dateRange) return true;
      return p.transactionDate >= dateRange.from && p.transactionDate <= dateRange.to;
    });
  }, [data.payments, dateRange]);

  const generalInIDR = generalPayments.filter(p => p.direction === "in").reduce((s, p) => s + num(p.baseAmount), 0);
  const generalOutIDR = generalPayments.filter(p => p.direction === "out").reduce((s, p) => s + num(p.baseAmount), 0);
  const generalNetIDR = generalInIDR - generalOutIDR;
  const totalTxAdminFeeIDR = txAdminFeePayments.reduce((s, p) => s + computePaymentAdminFeeBaseIdr(p), 0);
  const companyNetCashflowIDR = totalSalesProfitIDR + generalNetIDR - totalTxAdminFeeIDR;

  const isFilterActive = periodPreset !== "ALL" || serviceFilter !== "ALL" || clientFilter !== "ALL" || profitStatusFilter !== "ALL" || Boolean(search.trim());
  const resetFilters = () => {
    setPeriodPreset("ALL");
    setServiceFilter("ALL");
    setClientFilter("ALL");
    setProfitStatusFilter("ALL");
    setSearch("");
  };

  const [previewFormat, setPreviewFormat] = useState<PreviewExportFormat | null>(null);
  const [hidePnlFilter, setHidePnlFilter] = useState(false);
  const [pnlSections, setPnlSections] = useState({
    showHeader: true,
    showKpis: true,
    showServiceBreakdown: true,
    showBookingTable: true,
    showGeneralCashflow: true,
    showSignature: true,
  });

  const lastNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!previewRequest) return;
    if (lastNonceRef.current === previewRequest.nonce) return;
    lastNonceRef.current = previewRequest.nonce;
    setPreviewFormat(previewRequest.format);
  }, [previewRequest]);

  const profile = data.settings?.companyProfile;
  const activePnlParty =
    clientFilter !== "ALL"
      ? data.parties.find((p) => String(p.id) === String(clientFilter)) || null
      : null;
  const [pnlSignatories, setPnlSignatories] = useState<LedgerSignatories>(() =>
    resolveDefaultLedgerSignatories({
      tab: "Profit & Loss",
      party: activePnlParty,
      companyProfile: profile,
      currentUser,
    })
  );
  const pnlSigSyncKey = `${activePnlParty?.id ?? "all"}|${activePnlParty?.picName ?? ""}|${activePnlParty?.name ?? ""}|${currentUser?.displayName ?? ""}|${currentUser?.email ?? ""}|${currentUser?.role ?? ""}|${profile?.signerName ?? ""}|${profile?.signerRole ?? ""}`;
  useEffect(() => {
    const defaults = resolveDefaultLedgerSignatories({
      tab: "Profit & Loss",
      party: activePnlParty,
      companyProfile: profile,
      currentUser,
    });
    setPnlSignatories((prev) => ({
      ...defaults,
      showSignature: prev.showSignature,
      showStamp: prev.showStamp,
    }));
  }, [pnlSigSyncKey]);
  const handleResetPnlSignatories = () => {
    setPnlSignatories(
      resolveDefaultLedgerSignatories({
        tab: "Profit & Loss",
        party: activePnlParty,
        companyProfile: profile,
        currentUser,
      })
    );
  };
  const companyAddress = [profile?.address, profile?.city, profile?.postalCode, profile?.country].filter(Boolean).join(", ");
  const companyContact = [profile?.phone && `Tel: ${profile.phone}`, profile?.email && `Email: ${profile.email}`, profile?.taxNumber && `NPWP: ${profile.taxNumber}`].filter(Boolean).join(" · ");

  return (
    <div className="pnl-container">
      {/* FILTER SEARCH TOOLBAR */}
      <div className="filter-search-toolbar" style={{ borderRadius: "8px", border: "1px solid #e2e8f0" }}>
        {!hidePnlFilter && (
        <div className="filter-search-row">
          <div className="filter-search-group">
            <span className="filter-search-label">Periode:</span>
            <select aria-label="Filter Periode Laporan" className="filter-search-select" value={periodPreset} onChange={(e) => setPeriodPreset(e.target.value)}>
              <option value="ALL">Semua Waktu</option>
              <option value="TODAY">Hari Ini</option>
              <option value="THIS_MONTH">Bulan Ini</option>
              <option value="THIS_QUARTER">Kuartal Ini</option>
              <option value="THIS_YEAR">Tahun Ini</option>
              <option value="CUSTOM">Rentang Tanggal</option>
            </select>
          </div>

          {periodPreset === "CUSTOM" && (
            <div className="filter-search-group" style={{ background: "#f0f4f9", padding: "2px 7px", borderRadius: "6px" }}>
              <input type="date" aria-label="Dari tanggal" className="filter-search-date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <span style={{ fontSize: "11px", color: "#64748b" }}>s/d</span>
              <input type="date" aria-label="Sampai tanggal" className="filter-search-date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </div>
          )}

          <div className="filter-search-group">
            <span className="filter-search-label">Layanan:</span>
            <select aria-label="Filter Layanan" className="filter-search-select" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
              <option value="ALL">Semua Layanan</option>
              {SERVICE_KEYS.map((k) => (
                <option key={k} value={k}>{getServiceDisplayLabel(k)}</option>
              ))}
            </select>
          </div>

          <div className="filter-search-group">
            <span className="filter-search-label">Client / Agent:</span>
            <select aria-label="Filter Client" className="filter-search-select" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
              <option value="ALL">Semua Client ({clientsInBookings.length})</option>
              {clientsInBookings.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="filter-search-group">
            <span className="filter-search-label">Status Profit:</span>
            <select aria-label="Filter Status Profit" className="filter-search-select" value={profitStatusFilter} onChange={(e) => setProfitStatusFilter(e.target.value)}>
              <option value="ALL">Semua Status Profit</option>
              <option value="PROFIT">Profit / Surplus (Pay In &gt; Pay Out)</option>
              <option value="LOSS">Defisit / Loss (Pay Out &gt; Pay In)</option>
              <option value="BREAKEVEN">Impas (Break-even)</option>
              <option value="UNPAID">Belum Ada Kas Masuk / Keluar</option>
            </select>
          </div>

          <SearchBox style={{ flex: "1 1 220px", maxWidth: "340px" }} placeholder="Cari ref, deskripsi, client, vendor..." value={search} onChange={setSearch} onClear={() => setSearch("")} />

          {isFilterActive && (
            <button type="button" onClick={resetFilters} className="btn-reset-filters" title="Reset filter">
              <RotateCcw size={12} /> Reset Filter
            </button>
          )}
        </div>
        )}

        <div className="filter-meta-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div className="filter-count-badge">
            <Filter size={13} style={{ color: "#3b82f6" }} />
            <span>Menganalisis <strong>{filteredRows.length}</strong> booking penjualan (dari {data.bookings.length} total)</span>
          </div>
          <button
            type="button"
            className="btn-reset-filters"
            onClick={() => setHidePnlFilter((v) => !v)}
            aria-expanded={!hidePnlFilter}
            style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
          >
            {hidePnlFilter ? <Eye size={12} /> : <EyeOff size={12} />}
            <span>{hidePnlFilter ? "Tampilkan Filter" : "Hide Filter"}</span>
          </button>

          {isFilterActive && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              {search && (
                <span className="filter-pill-tag">
                  Cari: &quot;{search}&quot;
                  <button type="button" onClick={() => setSearch("")}><X size={11} /></button>
                </span>
              )}
              {periodPreset !== "ALL" && (
                <span className="filter-pill-tag">
                  Periode: {periodPreset === "TODAY" ? "Hari Ini" : periodPreset === "THIS_MONTH" ? "Bulan Ini" : periodPreset === "THIS_QUARTER" ? "Kuartal Ini" : periodPreset === "THIS_YEAR" ? "Tahun Ini" : `${customFrom} s/d ${customTo}`}
                  <button type="button" onClick={() => setPeriodPreset("ALL")}><X size={11} /></button>
                </span>
              )}
              {serviceFilter !== "ALL" && (
                <span className="filter-pill-tag">
                  Layanan: {getServiceDisplayLabel(serviceFilter)}
                  <button type="button" onClick={() => setServiceFilter("ALL")}><X size={11} /></button>
                </span>
              )}
              {clientFilter !== "ALL" && (
                <span className="filter-pill-tag">
                  Client: {partyName(Number(clientFilter))}
                  <button type="button" onClick={() => setClientFilter("ALL")}><X size={11} /></button>
                </span>
              )}
              {profitStatusFilter !== "ALL" && (
                <span className="filter-pill-tag">
                  Profit: {profitStatusFilter === "PROFIT" ? "Surplus" : profitStatusFilter === "LOSS" ? "Defisit" : profitStatusFilter === "BREAKEVEN" ? "Impas" : "Belum Ada Kas"}
                  <button type="button" onClick={() => setProfitStatusFilter("ALL")}><X size={11} /></button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {previewFormat && (
        <FloatingPrintPreviewModal
          onClose={() => setPreviewFormat(null)}
          whatsappDraft={() =>
            buildGenericPreviewWhatsAppContext({
              docType: "PNL",
              title: "Laporan Realisasi Profit & Loss Penjualan",
              badgeText: "PROFIT & LOSS",
              filename: `TAMIMA-Profit-Loss-Report-${today()}`,
              companyName: profile?.companyName || "TAMIMA",
              audience: "INTERNAL",
              summaryLines: [
                { label: "Periode", value: dateRange ? `${dateRange.from} s/d ${dateRange.to}` : "Semua periode" },
                { label: "Booking Dianalisis", value: `${filteredRows.length} booking` },
                { label: "Total Kas Masuk (Pay In)", value: `Rp ${Math.round(totalSalesInIDR).toLocaleString("id-ID")}` },
                { label: "Total Kas Keluar (Pay Out)", value: `Rp ${Math.round(totalSalesOutIDR).toLocaleString("id-ID")}` },
                {
                  label: "Net Profit (Cashflow)",
                  value: `Rp ${Math.round(totalSalesProfitIDR).toLocaleString("id-ID")} (${blendedMarginPct.toFixed(1)}%)`,
                },
                { label: "Status Booking", value: `${profitCount} surplus · ${lossCount} defisit · ${breakevenCount} impas · ${unpaidCount} belum ada kas` },
              ],
              closingHint: "Laporan internal perusahaan — mohon direview untuk evaluasi performa keuangan.",
            })
          }
          title="Pratinjau & Pengaturan Ekspor Profit & Loss"
          subtitle={`${filteredRows.length} booking · ${dateRange ? `${dateRange.from} s/d ${dateRange.to}` : "Semua periode"} · Cashflow Realization`}
          badgeText="PROFIT & LOSS"
          defaultFilename={`TAMIMA-Profit-Loss-Report-${today()}`}
          initialOrientation={orientationMode}
          initialFormat={previewFormat}
          onExportXls={(customName) =>
            onExportPnlXls?.(customName, {
              bookingsOverride: filteredRows.map((r) => r.booking),
              generalPaymentsOverride: generalPayments,
              dateRangeOverride: dateRange,
              showHeader: pnlSections.showHeader,
              showSummary: pnlSections.showKpis,
              showServiceBreakdown: pnlSections.showServiceBreakdown,
              showBookingTable: pnlSections.showBookingTable,
              showGeneralCashflow: pnlSections.showGeneralCashflow,
              showSignature: pnlSections.showSignature,
              signatories: pnlSections.showSignature ? pnlSignatories : undefined,
            })
          }
          renderKey={`${filteredRows.length}-${pnlSections.showHeader}-${pnlSections.showKpis}-${pnlSections.showServiceBreakdown}-${pnlSections.showBookingTable}-${pnlSections.showGeneralCashflow}-${pnlSections.showSignature}-${pnlSignatories.showSignature}-${pnlSignatories.showStamp}-${pnlSignatories.receivedByName}-${pnlSignatories.issuedByName}-${pnlSignatories.approvedByName}`}
          contentToggles={[
            {
              id: "showHeader",
              label: "Kop Surat & Logo Perusahaan",
              checked: pnlSections.showHeader,
              onChange: (val) => setPnlSections((s) => ({ ...s, showHeader: val })),
            },
            {
              id: "showKpis",
              label: "Kartu Ringkasan KPI (Pay In / Out / Profit)",
              checked: pnlSections.showKpis,
              onChange: (val) => setPnlSections((s) => ({ ...s, showKpis: val })),
            },
            {
              id: "showServiceBreakdown",
              label: "Tabel Breakdown Per Layanan",
              checked: pnlSections.showServiceBreakdown,
              onChange: (val) => setPnlSections((s) => ({ ...s, showServiceBreakdown: val })),
            },
            {
              id: "showBookingTable",
              label: "Tabel Detail Profit & Loss Booking",
              checked: pnlSections.showBookingTable,
              onChange: (val) => setPnlSections((s) => ({ ...s, showBookingTable: val })),
            },
            {
              id: "showGeneralCashflow",
              label: "Kas Operasional Umum (Non-Booking)",
              checked: pnlSections.showGeneralCashflow,
              onChange: (val) => setPnlSections((s) => ({ ...s, showGeneralCashflow: val })),
            },
            {
              id: "showSignature",
              label: "Blok Pengesahan (3 Kolom)",
              checked: pnlSections.showSignature,
              onChange: (val) => setPnlSections((s) => ({ ...s, showSignature: val })),
            },
          ]}
          sidebarExtras={
            pnlSections.showSignature ? (
              <LedgerSignatoryControls
                value={pnlSignatories}
                onChange={setPnlSignatories}
                onResetAutoSync={handleResetPnlSignatories}
                hasSignatureAsset={Boolean(profile?.signatureData)}
                hasStampAsset={Boolean(profile?.stampData)}
                receivedByHint={activePnlParty ? `Auto: ${activePnlParty.name}` : "Management / Review"}
              />
            ) : undefined
          }
          renderDocument={(printSettings) => (
            <div
              className="pnl-container"
              data-paper-size={printSettings.paperSize}
              data-orientation={printSettings.orientation}
              style={{
                fontSize:
                  printSettings.orientation === "portrait"
                    ? printSettings.paperSize === "A4"
                      ? "10px"
                      : "10.5px"
                    : printSettings.paperSize === "A4"
                      ? "11px"
                      : "11.5px",
                color: "#0f172a",
              }}
            >
              {pnlSections.showHeader && (
                <div style={{ marginBottom: "14px", paddingBottom: "12px", borderBottom: "2px solid #002B8F", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    {Boolean(profile?.logoData) ? (
                      <img
                        src={profile?.logoData}
                        alt={profile?.companyName || "Logo"}
                        style={{ maxHeight: "52px", maxWidth: "150px", objectFit: "contain", flexShrink: 0 }}
                      />
                    ) : (
                      <div className="report-logo">T<span>.</span> <strong>{profile?.companyName || "TAMIMA"}</strong></div>
                    )}
                    <div>
                      <div style={{ fontSize: "15px", fontWeight: 800, color: "#002B8F" }}>{profile?.companyName || "TAMIMA"}</div>
                      {profile?.legalName && profile.legalName !== profile?.companyName && (
                        <div style={{ fontSize: "10.5px", color: "#64748b", fontWeight: 600 }}>{profile.legalName}</div>
                      )}
                      <div style={{ fontSize: "10px", color: "#64748b", marginTop: "2px" }}>
                        {companyAddress || "Business operations"} {companyContact ? ` · ${companyContact}` : ""}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <span style={{ display: "inline-block", borderRadius: "6px", background: "#FFF7ED", border: "1px solid #FED7AA", color: "#E04E00", fontSize: "9.5px", fontWeight: 800, padding: "3px 8px", textTransform: "uppercase" }}>
                      PROFIT &amp; LOSS REPORT
                    </span>
                    <div style={{ fontSize: "10px", color: "#64748b", marginTop: "4px" }}>
                      Generated {dateText(today())}
                    </div>
                  </div>
                </div>
              )}

              <div style={{ marginBottom: "14px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px" }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 900, color: "#002B8F" }}>
                    Laporan Realisasi Profit &amp; Loss Penjualan
                  </h2>
                  <p style={{ margin: "3px 0 0", fontSize: "10.5px", color: "#64748b" }}>
                    {dateRange ? `Periode ${dateRange.from} s/d ${dateRange.to}` : "Semua Periode"} · {filteredRows.length} booking dianalisis · Berbasis realisasi cashflow Pay In vs Pay Out
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-reset-filters"
                    style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                    onClick={() => setPnlSections((s) => ({ ...s, showKpis: !s.showKpis }))}
                  >
                    {pnlSections.showKpis ? <EyeOff size={12} /> : <Eye size={12} />}
                    <span>{pnlSections.showKpis ? "Hide KPI" : "Tampilkan KPI"}</span>
                  </button>
                  {!pnlSections.showServiceBreakdown && serviceBreakdown.length > 0 && (
                    <button type="button" className="btn-reset-filters" onClick={() => setPnlSections((s) => ({ ...s, showServiceBreakdown: true }))}>
                      <Eye size={12} /> Tampilkan Layanan
                    </button>
                  )}
                  {!pnlSections.showBookingTable && (
                    <button type="button" className="btn-reset-filters" onClick={() => setPnlSections((s) => ({ ...s, showBookingTable: true }))}>
                      <Eye size={12} /> Tampilkan Detail Booking
                    </button>
                  )}
                  {!pnlSections.showGeneralCashflow && (generalPayments.length > 0 || totalTxAdminFeeIDR > 0) && (
                    <button type="button" className="btn-reset-filters" onClick={() => setPnlSections((s) => ({ ...s, showGeneralCashflow: true }))}>
                      <Eye size={12} /> Tampilkan Kas Umum
                    </button>
                  )}
                </div>
              </div>
              {pnlSections.showKpis && (
                <>
                <div className="pnl-kpi-grid">
                  <div className="pnl-kpi-card kpi-in">
                    <div className="pnl-kpi-header">
                      <span className="pnl-kpi-label">Realized Pay In</span>
                      <div className="pnl-kpi-icon icon-in"><ArrowDownLeft size={16} /></div>
                    </div>
                    <div className="pnl-kpi-value">{money(totalSalesInIDR)}</div>
                    <div className="pnl-kpi-note">
                      Total uang masuk (IDR Base)
                      {pnlMultiCurrency.byCashFlow.some((c) => c.inAmt > 0) && (
                        <div style={{ marginTop: "3px", fontFamily: "monospace", fontWeight: 700, color: "#065f46" }}>
                          {pnlMultiCurrency.byCashFlow.filter((c) => c.inAmt > 0).map((c) => money(c.inAmt, c.currency)).join(" · ")}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="pnl-kpi-card kpi-out">
                    <div className="pnl-kpi-header">
                      <span className="pnl-kpi-label">Realized Pay Out</span>
                      <div className="pnl-kpi-icon icon-out"><ArrowUpRight size={16} /></div>
                    </div>
                    <div className="pnl-kpi-value">{money(totalSalesOutIDR)}</div>
                    <div className="pnl-kpi-note">
                      Total uang keluar ke vendor (IDR Base){totalSalesAdmOutIDR > 0 ? ` · Adm ${money(totalSalesAdmOutIDR)}` : ""}
                      {pnlMultiCurrency.byCashFlow.some((c) => c.outAmt > 0) && (
                        <div style={{ marginTop: "3px", fontFamily: "monospace", fontWeight: 700, color: "#9a3412" }}>
                          {pnlMultiCurrency.byCashFlow.filter((c) => c.outAmt > 0).map((c) => money(c.outAmt, c.currency)).join(" · ")}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className={`pnl-kpi-card ${totalSalesProfitIDR >= 0 ? "kpi-profit" : "kpi-loss"}`}>
                    <div className="pnl-kpi-header">
                      <span className="pnl-kpi-label">Net Realized Profit</span>
                      <div className={`pnl-kpi-icon ${totalSalesProfitIDR >= 0 ? "icon-profit" : "icon-loss"}`}>
                        {totalSalesProfitIDR >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                      </div>
                    </div>
                    <div className={`pnl-kpi-value ${totalSalesProfitIDR >= 0 ? "val-profit" : "val-loss"}`}>
                      {money(totalSalesProfitIDR)}
                    </div>
                    <div className="pnl-kpi-note">
                      {totalSalesProfitIDR >= 0 ? `Surplus bersih kas (+${blendedMarginPct.toFixed(1)}% margin)` : `Defisit kas (${blendedMarginPct.toFixed(1)}% margin)`}
                    </div>
                  </div>
                  <div className="pnl-kpi-card kpi-margin">
                    <div className="pnl-kpi-header">
                      <span className="pnl-kpi-label">Realized Profit Margin</span>
                      <div className="pnl-kpi-icon icon-margin"><BarChart3 size={16} /></div>
                    </div>
                    <div className="pnl-kpi-value" style={{ color: "#2563eb" }}>
                      {blendedMarginPct.toFixed(1)}%
                    </div>
                    <div className="pnl-kpi-note">
                      {profitCount} surplus · {lossCount} defisit · {breakevenCount} impas · {unpaidCount} belum bayar
                    </div>
                  </div>
                </div>

                {pnlMultiCurrency.byOrigin.length > 0 && (
                  <div className="pnl-breakdown-card" style={{ marginBottom: "14px" }}>
                    <div className="pnl-breakdown-head">
                      <h3>Rekap Multi-Kurs Kontrak Asal &amp; Arus Kas Aktual</h3>
                      <span style={{ fontSize: "11px", color: "#64748b" }}>
                        Nominal Tertagih &amp; Sisa Balance sesuai Mata Uang Asal Booking
                      </span>
                    </div>
                    <div className="table-wrap">
                      <table className="pnl-service-table">
                        <thead>
                          <tr>
                            <th>Mata Uang</th>
                            <th className="right">Tertagih Agent (Sell)</th>
                            <th className="right">Sisa Piutang Agent</th>
                            <th className="right">Tertagih Vendor (HPP)</th>
                            <th className="right">Sisa Hutang Vendor</th>
                            <th className="right">Kas Masuk (Valuta Bayar)</th>
                            <th className="right">Kas Keluar (Valuta Bayar)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from(new Set([
                            ...pnlMultiCurrency.byOrigin.map((x) => x.currency),
                            ...pnlMultiCurrency.byCashFlow.map((x) => x.currency),
                          ])).map((cur) => {
                            const o = pnlMultiCurrency.byOrigin.find((x) => x.currency === cur);
                            const f = pnlMultiCurrency.byCashFlow.find((x) => x.currency === cur);
                            return (
                              <tr key={cur}>
                                <td><strong>{cur}</strong></td>
                                <td className="right font-mono">{o && o.sellBill > 0 ? money(o.sellBill, cur) : "—"}</td>
                                <td className="right font-mono" style={{ color: o && o.receivable > 0.01 ? "#b45309" : "#059669", fontWeight: 600 }}>
                                  {o && o.sellBill > 0 ? money(o.receivable, cur) : "—"}
                                </td>
                                <td className="right font-mono">{o && o.hppBill > 0 ? money(o.hppBill, cur) : "—"}</td>
                                <td className="right font-mono" style={{ color: o && o.payable > 0.01 ? "#b45309" : "#059669", fontWeight: 600 }}>
                                  {o && o.hppBill > 0 ? money(o.payable, cur) : "—"}
                                </td>
                                <td className="right font-mono" style={{ color: "#059669", fontWeight: 600 }}>
                                  {f && f.inAmt > 0 ? money(f.inAmt, cur) : "—"}
                                </td>
                                <td className="right font-mono" style={{ color: "#d97706", fontWeight: 600 }}>
                                  {f && f.outAmt > 0 ? money(f.outAmt, cur) : "—"}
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
              {pnlSections.showServiceBreakdown && serviceBreakdown.length > 0 && (
                <div className="pnl-breakdown-card">
                  <div className="pnl-breakdown-head">
                    <h3>Breakdown Realisasi Laba Rugi Per Layanan</h3>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "11px", color: "#64748b" }}>Semua konversi ke IDR Base Rate Transaksi</span>
                      <button type="button" className="btn-reset-filters" onClick={() => setPnlSections((s) => ({ ...s, showServiceBreakdown: false }))}>
                        <EyeOff size={12} /> Hide
                      </button>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table className="pnl-service-table">
                      <thead>
                        <tr>
                          <th>Layanan</th>
                          <th className="right">Jumlah Booking</th>
                          <th className="right">Realized Pay In (IDR)</th>
                          <th className="right">Realized Pay Out (IDR)</th>
                          <th className="right">Net Realized Profit (IDR)</th>
                          <th className="right">Profit Margin</th>
                        </tr>
                      </thead>
                      <tbody>
                        {serviceBreakdown.map((s) => (
                          <tr key={s.service}>
                            <td>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700 }}>
                                <span className="service-tile small"><ServiceIcon service={s.service} /></span>
                                <span>{s.service}</span>
                              </div>
                            </td>
                            <td className="right font-mono">{s.count}</td>
                            <td className="right font-mono" style={{ color: "#059669", fontWeight: 600 }}>{money(s.payIn)}</td>
                            <td className="right font-mono" style={{ color: "#d97706", fontWeight: 600 }}>{money(s.payOut)}</td>
                            <td className="right font-mono" style={{ color: s.profit >= 0 ? "#047857" : "#dc2626", fontWeight: 750 }}>{money(s.profit)}</td>
                            <td className="right">
                              <span className={s.margin >= 0 ? "pnl-badge-profit" : "pnl-badge-loss"}>
                                {s.margin >= 0 ? `+${s.margin.toFixed(1)}%` : `${s.margin.toFixed(1)}%`}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>Total Penjualan</td>
                          <td className="right font-mono">{filteredRows.length}</td>
                          <td className="right font-mono" style={{ color: "#059669" }}>{money(totalSalesInIDR)}</td>
                          <td className="right font-mono" style={{ color: "#d97706" }}>{money(totalSalesOutIDR)}</td>
                          <td className="right font-mono" style={{ color: totalSalesProfitIDR >= 0 ? "#047857" : "#dc2626" }}>{money(totalSalesProfitIDR)}</td>
                          <td className="right">
                            <span className={blendedMarginPct >= 0 ? "pnl-badge-profit" : "pnl-badge-loss"}>
                              {blendedMarginPct >= 0 ? `+${blendedMarginPct.toFixed(1)}%` : `${blendedMarginPct.toFixed(1)}%`}
                            </span>
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
              {pnlSections.showBookingTable && (
                <div className="pnl-breakdown-card">
                  <div className="pnl-breakdown-head">
                    <div>
                      <h3>Detail Profit &amp; Loss Penjualan Per Booking</h3>
                      <span style={{ fontSize: "11px", color: "#64748b" }}>
                        Uang masuk (Pay In) vs uang keluar (Pay Out) aktual yang tercatat pada sistem
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Badge tone={totalSalesProfitIDR >= 0 ? "success" : "warning"}>
                        {filteredRows.length} Bookings
                      </Badge>
                      <button type="button" className="btn-reset-filters" onClick={() => setPnlSections((s) => ({ ...s, showBookingTable: false }))}>
                        <EyeOff size={12} /> Hide
                      </button>
                    </div>
                  </div>
                  {filteredRows.length > 0 ? (
                    <div className="table-wrap">
                      <table className="report-table">
                        <thead>
                          <tr>
                            <th>Reference &amp; Layanan</th>
                            <th>Client / Vendor</th>
                            <th className="right">Kontrak (Sell / HPP)</th>
                            <th className="right">Realized Pay In (IDR)</th>
                            <th className="right">Realized Pay Out (IDR)</th>
                            <th className="right">Net Profit (IDR)</th>
                            <th className="right">Margin</th>
                            <th>Status Kas</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredRows.map((row) => {
                            const b = row.booking;
                            return (
                              <tr key={b.id}>
                                <td>
                                  <strong className="mono" style={{ color: "#1e293b", fontSize: "12px" }}>{b.reference}</strong>
                                  <div><span className="badge" style={{ fontSize: "9px" }}>{getServiceDisplayLabel(b.service)}</span></div>
                                  <small className="block-muted">{dateText(b.invoiceDate)} · {b.description}</small>
                                </td>
                                <td>
                                  <div style={{ fontWeight: 600, color: "#1e293b" }}>{partyName(b.clientId)}</div>
                                  <small className="block-muted">Vendor: {partyName(b.vendorId)}</small>
                                </td>
                                <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
                                  <div style={{ fontSize: "11px", fontWeight: 600 }}>{money(row.inProg.totalBill, row.inProg.originCurrency)}</div>
                                  <small className="block-muted">Sisa Piutang: {money(row.inProg.remainingOriginal, row.inProg.originCurrency)}</small>
                                  <small className="block-muted">HPP: {money(row.outProg.totalBill, row.outProg.originCurrency)} (Sisa {money(row.outProg.remainingOriginal, row.outProg.originCurrency)})</small>
                                </td>
                                <td className="right">
                                  <strong style={{ color: row.payInIDR > 0 ? "#059669" : "#94a3b8" }}>{money(row.payInIDR)}</strong>
                                  {row.inOrigStr && <small className="block-muted">{row.inOrigStr}</small>}
                                </td>
                                <td className="right">
                                  <strong style={{ color: row.payOutIDR > 0 ? "#d97706" : "#94a3b8" }}>{money(row.payOutIDR)}</strong>
                                  {row.outOrigStr && <small className="block-muted">{row.outOrigStr}</small>}
                                  {row.admOutIDR > 0 && <small className="block-muted" style={{ color: "#9a3412" }}>Adm: {money(row.admOutIDR)}</small>}
                                </td>
                                <td className="right">
                                  <strong style={{ fontSize: "12px", color: row.netProfitIDR > 0 ? "#047857" : row.netProfitIDR < 0 ? "#dc2626" : "#64748b" }}>
                                    {row.netProfitIDR > 0 ? `+${money(row.netProfitIDR)}` : money(row.netProfitIDR)}
                                  </strong>
                                </td>
                                <td className="right">
                                  <span className={row.status === "PROFIT" ? "pnl-badge-profit" : row.status === "LOSS" ? "pnl-badge-loss" : row.status === "BREAKEVEN" ? "pnl-badge-breakeven" : "pnl-badge-unpaid"}>
                                    {row.status === "UNPAID" ? "0.0%" : row.marginPct >= 0 ? `+${row.marginPct.toFixed(1)}%` : `${row.marginPct.toFixed(1)}%`}
                                  </span>
                                </td>
                                <td>
                                  {row.status === "PROFIT" && <span className="pnl-badge-profit">Surplus Laba</span>}
                                  {row.status === "LOSS" && <span className="pnl-badge-loss">Defisit Kas</span>}
                                  {row.status === "BREAKEVEN" && <span className="pnl-badge-breakeven">Impas (0)</span>}
                                  {row.status === "UNPAID" && <span className="pnl-badge-unpaid">Belum Ada Kas</span>}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr style={{ background: "#f8fafc", fontWeight: 700, borderTop: "2px solid #cbd5e1" }}>
                            <td colSpan={3}>Grand Total ({filteredRows.length} Booking)</td>
                            <td className="right font-mono" style={{ color: "#059669" }}>{money(totalSalesInIDR)}</td>
                            <td className="right font-mono" style={{ color: "#d97706" }}>{money(totalSalesOutIDR)}</td>
                            <td className="right font-mono" style={{ color: totalSalesProfitIDR >= 0 ? "#047857" : "#dc2626", fontSize: "13px" }}>
                              {totalSalesProfitIDR >= 0 ? `+${money(totalSalesProfitIDR)}` : money(totalSalesProfitIDR)}
                            </td>
                            <td className="right">
                              <span className={blendedMarginPct >= 0 ? "pnl-badge-profit" : "pnl-badge-loss"}>
                                {blendedMarginPct >= 0 ? `+${blendedMarginPct.toFixed(1)}%` : `${blendedMarginPct.toFixed(1)}%`}
                              </span>
                            </td>
                            <td>
                              <Badge tone={totalSalesProfitIDR >= 0 ? "success" : "warning"}>
                                {totalSalesProfitIDR >= 0 ? "Net Profit" : "Net Loss"}
                              </Badge>
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : (
                    <div style={{ padding: "24px", textAlign: "center", color: "#64748b", fontSize: "12px" }}>
                      Tidak ada data booking penjualan pada filter yang dipilih.
                    </div>
                  )}
                </div>
              )}
              {pnlSections.showGeneralCashflow && (generalPayments.length > 0 || totalTxAdminFeeIDR > 0) && (
                <div className="pnl-breakdown-card" style={{ background: "#fcfdfe" }}>
                  <div className="pnl-breakdown-head">
                    <div>
                      <h3>Kas Operasional Umum &amp; Alokasi Biaya Admin Transaksi</h3>
                      <span style={{ fontSize: "11px", color: "#64748b" }}>
                        Biaya kantor, operasional umum, dan alokasi biaya admin transaksi (tidak menambah tagihan invoice)
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontSize: "11px", fontWeight: 700, color: (generalNetIDR - totalTxAdminFeeIDR) >= 0 ? "#059669" : "#dc2626" }}>
                        Net Umum &amp; Adm: {money(generalNetIDR - totalTxAdminFeeIDR)}
                      </span>
                      <button type="button" className="btn-reset-filters" onClick={() => setPnlSections((s) => ({ ...s, showGeneralCashflow: false }))}>
                        <EyeOff size={12} /> Hide
                      </button>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table className="pnl-service-table">
                      <thead>
                        <tr>
                          <th>Tanggal</th>
                          <th>Nomor Transaksi</th>
                          <th>Pihak / Alokasi</th>
                          <th>Sumber → Tujuan</th>
                          <th>Keterangan</th>
                          <th>Tipe</th>
                          <th className="right">Original</th>
                          <th className="right">Kurs</th>
                          <th className="right">Base IDR</th>
                        </tr>
                      </thead>
                      <tbody>
                        {generalPayments.map((p) => (
                          <tr key={p.id}>
                            <td>{dateText(p.transactionDate)}</td>
                            <td className="mono">{p.number}</td>
                            <td>{partyName(p.partyId)}</td>
                            <td style={{ fontSize: "10px" }}>
                              {resolvePaymentSourceLabel(p, data.parties, data.accounts)} → {resolvePaymentDestinationLabel(p, data.parties, data.accounts)}
                            </td>
                            <td>{p.description}</td>
                            <td>{p.direction === "in" ? "Kas Masuk" : "Kas Keluar"}</td>
                            <td className="right">{money(p.amount, p.currency)}</td>
                            <td className="right">{num(p.actualRate).toLocaleString("en-US")}</td>
                            <td className="right" style={{ fontWeight: 600, color: p.direction === "in" ? "#059669" : "#dc2626" }}>
                              {p.direction === "in" ? "+" : "−"}{money(p.baseAmount)}
                            </td>
                          </tr>
                        ))}
                        {txAdminFeePayments.map((p) => {
                          const admBase = computePaymentAdminFeeBaseIdr(p);
                          const isChargedAgent = isPaymentAdminFeeChargedToAgent(p);
                          const admAcc = !isChargedAgent ? (data.accounts.find((a) => a.id === p.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts)) : null;
                          return (
                            <tr key={`adm-${p.id}`} style={{ background: "#fffbeb" }}>
                              <td>{dateText(p.transactionDate)}</td>
                              <td className="mono">{p.number}</td>
                              <td>{isChargedAgent ? "Dibebankan ke Agen (CADM)" : admAcc ? `${admAcc.code} · ${admAcc.name}` : "5910 · Biaya Admin"}</td>
                              <td style={{ fontSize: "10px" }}>
                                {resolvePaymentSourceLabel(p, data.parties, data.accounts)} → {resolvePaymentDestinationLabel(p, data.parties, data.accounts)}
                              </td>
                              <td>Biaya Admin Pay Out ({partyName(p.partyId)})</td>
                              <td>Alokasi Biaya Admin</td>
                              <td className="right">{money(num(p.adminFee || admBase), p.adminFeeCurrency || "IDR")}</td>
                              <td className="right">{num(p.adminFeeRate || 1).toLocaleString("en-US")}</td>
                              <td className="right" style={{ fontWeight: 600, color: "#dc2626" }}>
                                −{money(admBase)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        {generalPayments.length > 0 && (
                          <tr>
                            <td colSpan={8}>Net Kas Operasional Umum</td>
                            <td className="right font-mono" style={{ color: generalNetIDR >= 0 ? "#059669" : "#dc2626" }}>
                              {generalNetIDR >= 0 ? `+${money(generalNetIDR)}` : money(generalNetIDR)}
                            </td>
                          </tr>
                        )}
                        {totalTxAdminFeeIDR > 0 && (
                          <tr>
                            <td colSpan={8}>Total Alokasi Biaya Admin Transaksi (Non-Tagihan)</td>
                            <td className="right font-mono" style={{ color: "#dc2626" }}>
                              −{money(totalTxAdminFeeIDR)}
                            </td>
                          </tr>
                        )}
                        <tr style={{ background: "#edf2f7", fontSize: "12px", borderTop: "2px solid #0f284e" }}>
                          <td colSpan={8} style={{ fontWeight: 800, color: "#0f284e" }}>
                            TOTAL KAS BERSIH PERUSAHAAN (Penjualan + Operasional Umum − Biaya Admin)
                          </td>
                          <td className="right font-mono" style={{ fontSize: "13px", fontWeight: 800, color: companyNetCashflowIDR >= 0 ? "#047857" : "#dc2626" }}>
                            {companyNetCashflowIDR >= 0 ? `+${money(companyNetCashflowIDR)}` : money(companyNetCashflowIDR)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
              <p className="report-footnote" style={{ margin: "4px 0" }}>
                * Laporan Realisasi Profit &amp; Loss Penjualan dihitung berbasis kas (cashflow realization) menggunakan nilai tukar transaksi (actual rate) tersimpan. Penjualan menghasilkan surplus jika kas masuk (Pay In) melampaui kas keluar (Pay Out) aktual ke vendor.
              </p>
              {pnlSections.showSignature && (
                <LedgerSignatureBlock
                  signatories={pnlSignatories}
                  companyProfile={profile}
                  documentLabel="Laporan Realisasi Profit & Loss Penjualan"
                  generatedDateText={dateText(today())}
                />
              )}
            </div>
          )}
        />
      )}

      {/* KPI METRIC CARDS */}
      <div className="pnl-kpi-grid">
        <div className="pnl-kpi-card kpi-in">
          <div className="pnl-kpi-header">
            <span className="pnl-kpi-label">Realized Pay In</span>
            <div className="pnl-kpi-icon icon-in"><ArrowDownLeft size={16} /></div>
          </div>
          <div className="pnl-kpi-value">{money(totalSalesInIDR)}</div>
          <div className="pnl-kpi-note">Total uang masuk diterima dari client (IDR Base)</div>
        </div>

        <div className="pnl-kpi-card kpi-out">
          <div className="pnl-kpi-header">
            <span className="pnl-kpi-label">Realized Pay Out</span>
            <div className="pnl-kpi-icon icon-out"><ArrowUpRight size={16} /></div>
          </div>
          <div className="pnl-kpi-value">{money(totalSalesOutIDR)}</div>
          <div className="pnl-kpi-note">Total uang keluar dibayarkan ke vendor (IDR Base)</div>
        </div>

        <div className={`pnl-kpi-card ${totalSalesProfitIDR >= 0 ? "kpi-profit" : "kpi-loss"}`}>
          <div className="pnl-kpi-header">
            <span className="pnl-kpi-label">Net Realized Profit</span>
            <div className={`pnl-kpi-icon ${totalSalesProfitIDR >= 0 ? "icon-profit" : "icon-loss"}`}>
              {totalSalesProfitIDR >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
            </div>
          </div>
          <div className={`pnl-kpi-value ${totalSalesProfitIDR >= 0 ? "val-profit" : "val-loss"}`}>
            {money(totalSalesProfitIDR)}
          </div>
          <div className="pnl-kpi-note">
            {totalSalesProfitIDR >= 0 ? `Surplus bersih kas (+${blendedMarginPct.toFixed(1)}% margin)` : `Defisit kas (${blendedMarginPct.toFixed(1)}% margin)`}
          </div>
        </div>

        <div className="pnl-kpi-card kpi-margin">
          <div className="pnl-kpi-header">
            <span className="pnl-kpi-label">Realized Profit Margin</span>
            <div className="pnl-kpi-icon icon-margin"><BarChart3 size={16} /></div>
          </div>
          <div className="pnl-kpi-value" style={{ color: "#2563eb" }}>
            {blendedMarginPct.toFixed(1)}%
          </div>
          <div className="pnl-kpi-note">
            {profitCount} surplus · {lossCount} defisit · {breakevenCount} impas · {unpaidCount} belum bayar
          </div>
        </div>
      </div>

      {/* SERVICE BREAKDOWN SUMMARY */}
      {serviceBreakdown.length > 0 && (
        <div className="pnl-breakdown-card">
          <div className="pnl-breakdown-head">
            <h3>Breakdown Realisasi Laba Rugi Per Layanan</h3>
            <span style={{ fontSize: "11px", color: "#64748b" }}>Semua konversi ke IDR Base Rate Transaksi</span>
          </div>
          <div className="table-wrap">
            <table className="pnl-service-table">
              <thead>
                <tr>
                  <th>Layanan</th>
                  <th className="right">Jumlah Booking</th>
                  <th className="right">Realized Pay In (IDR)</th>
                  <th className="right">Realized Pay Out (IDR)</th>
                  <th className="right">Net Realized Profit (IDR)</th>
                  <th className="right">Profit Margin</th>
                </tr>
              </thead>
              <tbody>
                {serviceBreakdown.map((s) => (
                  <tr key={s.service}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700 }}>
                        <span className="service-tile small"><ServiceIcon service={s.service} /></span>
                        <span>{s.service}</span>
                      </div>
                    </td>
                    <td className="right font-mono">{s.count}</td>
                    <td className="right font-mono" style={{ color: "#059669", fontWeight: 600 }}>{money(s.payIn)}</td>
                    <td className="right font-mono" style={{ color: "#d97706", fontWeight: 600 }}>{money(s.payOut)}</td>
                    <td className="right font-mono" style={{ color: s.profit >= 0 ? "#047857" : "#dc2626", fontWeight: 750 }}>
                      {money(s.profit)}
                    </td>
                    <td className="right">
                      <span className={s.margin >= 0 ? "pnl-badge-profit" : "pnl-badge-loss"}>
                        {s.margin >= 0 ? `+${s.margin.toFixed(1)}%` : `${s.margin.toFixed(1)}%`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total Penjualan</td>
                  <td className="right font-mono">{filteredRows.length}</td>
                  <td className="right font-mono" style={{ color: "#059669" }}>{money(totalSalesInIDR)}</td>
                  <td className="right font-mono" style={{ color: "#d97706" }}>{money(totalSalesOutIDR)}</td>
                  <td className="right font-mono" style={{ color: totalSalesProfitIDR >= 0 ? "#047857" : "#dc2626" }}>{money(totalSalesProfitIDR)}</td>
                  <td className="right">
                    <span className={blendedMarginPct >= 0 ? "pnl-badge-profit" : "pnl-badge-loss"}>
                      {blendedMarginPct >= 0 ? `+${blendedMarginPct.toFixed(1)}%` : `${blendedMarginPct.toFixed(1)}%`}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* DETAILED BOOKING P&L TABLE */}
      <div className="pnl-breakdown-card">
        <div className="pnl-breakdown-head">
          <div>
            <h3>Detail Profit &amp; Loss Penjualan Per Booking</h3>
            <span style={{ fontSize: "11px", color: "#64748b" }}>
              Uang masuk (Pay In) vs uang keluar (Pay Out) aktual yang tercatat pada sistem
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <TableExportButton
              size="xs"
              disabled={!filteredRows.length}
              getData={() => {
                const adminFeePayOutByBookingId = new Map<number, number>();
                for (const p of data.payments) {
                  if (p.direction !== "out" || isPaymentVoidedOrReversal(p)) continue;
                  if (dateRange && (p.transactionDate < dateRange.from || p.transactionDate > dateRange.to)) continue;
                  if (p.bookingId && !isRemittanceAdminFeePayment(p)) {
                    const feeIdr = computePaymentAdminFeeBaseIdr(p);
                    if (feeIdr > 0) {
                      adminFeePayOutByBookingId.set(p.bookingId, (adminFeePayOutByBookingId.get(p.bookingId) || 0) + feeIdr);
                    }
                  } else if (isRemittanceAdminFeePayment(p)) {
                    const feeIdr = num(p.baseAmount);
                    if (feeIdr > 0) {
                      for (const row of filteredRows) {
                        if (isAdminFeeLinkedToBookingRef(p, row.booking.reference)) {
                          adminFeePayOutByBookingId.set(row.booking.id, (adminFeePayOutByBookingId.get(row.booking.id) || 0) + feeIdr);
                        }
                      }
                    }
                  }
                }
                const totalBookingOutAdminIdr = filteredRows.reduce((s, r) => s + (adminFeePayOutByBookingId.get(r.booking.id) || 0), 0);
                const grandTotalAdminIdr = totalBookingOutAdminIdr + totalTxAdminFeeIDR;
                return {
                  filename: `tamima-profit-loss-${today()}`,
                  sheetName: "Profit Loss",
                  title: "Detail Profit & Loss Penjualan Per Booking",
                  subtitle: `${filteredRows.length} booking · Net Profit IDR ${money(totalSalesProfitIDR)} · Total Biaya Admin (IDR): ${money(grandTotalAdminIdr)}`,
                  headers: ["Referensi", "Layanan", "Tanggal", "Client", "Vendor", "Mata Uang Jual", "Sell", "Mata Uang HPP", "HPP", "Pay In (IDR)", "Pay Out (IDR)", "Biaya Admin Pay Out (IDR)", "Net Profit (IDR)", "Margin %", "Status Kas", "Deskripsi"],
                  rows: [
                    ...filteredRows.map((row) => {
                      const b = row.booking;
                      const bAdm = Math.round((adminFeePayOutByBookingId.get(b.id) || 0) * 100) / 100;
                      return [
                        b.reference,
                        b.service,
                        b.invoiceDate,
                        partyName(b.clientId),
                        partyName(b.vendorId),
                        sellCur(b),
                        num(b.sell),
                        costCur(b),
                        num(b.hpp),
                        row.payInIDR,
                        row.payOutIDR,
                        bAdm,
                        row.netProfitIDR,
                        Number(row.marginPct.toFixed(2)),
                        row.status,
                        b.description,
                      ];
                    }),
                    [
                      "TOTAL BIAYA ADMIN (IDR)",
                      "",
                      "",
                      "",
                      "",
                      "",
                      "",
                      "",
                      "",
                      totalSalesInIDR,
                      totalSalesOutIDR,
                      totalBookingOutAdminIdr,
                      totalSalesProfitIDR,
                      Number(blendedMarginPct.toFixed(2)),
                      "",
                      totalTxAdminFeeIDR > 0 ? `Termasuk Adm Transaksi: ${money(totalTxAdminFeeIDR)}` : "Pay Out Admin Fee (Non-Tagihan)",
                    ],
                  ],
                };
              }}
            />
            <Badge tone={totalSalesProfitIDR >= 0 ? "success" : "warning"}>
              {filteredRows.length} Bookings
            </Badge>
          </div>
        </div>

        {filteredRows.length > 0 ? (
          <div className="table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Reference &amp; Layanan</th>
                  <th>Client / Vendor</th>
                  <th className="right">Kontrak (Sell / HPP)</th>
                  <th className="right">Realized Pay In (IDR)</th>
                  <th className="right">Realized Pay Out (IDR)</th>
                  <th className="right">Net Profit (IDR)</th>
                  <th className="right">Margin</th>
                  <th>Status Kas</th>
                  {draftTextToggle && <th style={{ textAlign: "center", width: "110px" }}>Draft Text</th>}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const b = row.booking;
                  const sDetails = parseServiceDetails(b);
                  return (
                    <tr key={b.id}>
                      <td>
                        <strong className="mono" style={{ color: "#1e293b", fontSize: "12px" }}>{b.reference}</strong>
                        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", margin: "2px 0" }}>
                          <span className="badge" style={{ fontSize: "9px" }}>{getServiceDisplayLabel(b.service)}</span>
                          {b.service === "Hotel" && sDetails?.hotelName && (
                            <span className="badge badge-blue" style={{ fontSize: "9px" }}>{sDetails.hotelName}</span>
                          )}
                          {b.service === "Ticket" && sDetails?.route && (
                            <span className="badge badge-blue" style={{ fontSize: "9px" }}>{sDetails.route}</span>
                          )}
                          {b.service === "Haramain" && sDetails?.route && (
                            <span className="badge badge-blue" style={{ fontSize: "9px" }}>{sDetails.route}</span>
                          )}
                          {b.service === "Vehicle" && sDetails?.armadaRoute && (
                            <span className="badge badge-blue" style={{ fontSize: "9px" }}>{sDetails.armadaRoute}</span>
                          )}
                          {(b.service === "Ticket" || b.service === "Haramain" || b.service === "Vehicle") && (sDetails?.tripType || sDetails?.seatClass) && (
                            <span className="badge" style={{ fontSize: "8.5px", background: "#eff6ff", color: "#002B8F", border: "1px solid #bfdbfe" }}>
                              {[formatTripTypeLabel(sDetails?.tripType), formatSeatClassLabel(sDetails?.seatClass)].filter(Boolean).join(" · ")}
                            </span>
                          )}
                          {sDetails?.paymentTenor && (
                            <span className="badge" style={{ fontSize: "8.5px", background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0" }}>
                              🗓️ {sDetails.paymentTenor.tenorType === "ACTUAL" ? "Aktual" : `${sDetails.paymentTenor.tenorCount} Termin`} · Kurs Rp {Number(sDetails.paymentTenor.manualExchangeRate || sDetails.manualExchangeRate || 1).toLocaleString("id-ID")}
                            </span>
                          )}
                        </div>
                        <small className="block-muted">{dateText(b.invoiceDate)} · {b.description}</small>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: "#1e293b" }}>{partyName(b.clientId)}</div>
                        <small className="block-muted">Vendor: {partyName(b.vendorId)}</small>
                      </td>
                      <td className="right">
                        <div style={{ fontSize: "11px", fontWeight: 600 }}>{money(b.sell, sellCur(b))}</div>
                        <small className="block-muted">HPP: {money(b.hpp, costCur(b))}</small>
                      </td>
                      <td className="right">
                        <strong style={{ color: row.payInIDR > 0 ? "#059669" : "#94a3b8" }}>{money(row.payInIDR)}</strong>
                        {row.inOrigStr && <small className="block-muted">{row.inOrigStr}</small>}
                        <small className="block-muted" style={{ fontSize: "9px" }}>{row.ins.length} payment in</small>
                      </td>
                      <td className="right">
                        <strong style={{ color: row.payOutIDR > 0 ? "#d97706" : "#94a3b8" }}>{money(row.payOutIDR)}</strong>
                        {row.outOrigStr && <small className="block-muted">{row.outOrigStr}</small>}
                        <small className="block-muted" style={{ fontSize: "9px" }}>{row.outs.length} payment out</small>
                      </td>
                      <td className="right">
                        <strong style={{ fontSize: "12px", color: row.netProfitIDR > 0 ? "#047857" : row.netProfitIDR < 0 ? "#dc2626" : "#64748b" }}>
                          {row.netProfitIDR > 0 ? `+${money(row.netProfitIDR)}` : money(row.netProfitIDR)}
                        </strong>
                      </td>
                      <td className="right">
                        <span className={row.status === "PROFIT" ? "pnl-badge-profit" : row.status === "LOSS" ? "pnl-badge-loss" : row.status === "BREAKEVEN" ? "pnl-badge-breakeven" : "pnl-badge-unpaid"}>
                          {row.status === "UNPAID" ? "0.0%" : row.marginPct >= 0 ? `+${row.marginPct.toFixed(1)}%` : `${row.marginPct.toFixed(1)}%`}
                        </span>
                      </td>
                      <td>
                        {row.status === "PROFIT" && <span className="pnl-badge-profit">Surplus Laba</span>}
                        {row.status === "LOSS" && <span className="pnl-badge-loss">Defisit Kas</span>}
                        {row.status === "BREAKEVEN" && <span className="pnl-badge-breakeven">Impas (0)</span>}
                        {row.status === "UNPAID" && <span className="pnl-badge-unpaid">Belum Ada Kas</span>}
                      </td>
                      {draftTextToggle && (
                        <td style={{ textAlign: "center" }}>
                          <button
                            type="button"
                            onClick={() => onOpenDraft?.({
                              type: "booking",
                              booking: b,
                              party: data.parties.find(p => p.id === b.clientId),
                              partyKind: "client",
                              defaultCategory: row.status === "UNPAID" || row.payInIDR < num(b.sell) ? "request" : "receipt_confirmation",
                              reference: b.reference,
                              description: b.description,
                              amount: Math.max(0, num(b.sell) - row.payInIDR) || b.sell,
                              currency: sellCur(b),
                              balanceDue: Math.max(0, num(b.sell) - row.payInIDR),
                              date: b.invoiceDate,
                            })}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              padding: "3px 8px",
                              fontSize: "10.5px",
                              fontWeight: 600,
                              borderRadius: "5px",
                              border: "1px solid #CBD5E1",
                              background: "#F8FAFC",
                              color: "#002B8F",
                              cursor: "pointer",
                            }}
                            title="Buka dialog draft kalimat"
                          >
                            <MessageSquareText size={12} />
                            <span>Draft Text</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: "#f8fafc", fontWeight: 700, borderTop: "2px solid #cbd5e1" }}>
                  <td colSpan={3}>Grand Total ({filteredRows.length} Booking)</td>
                  <td className="right font-mono" style={{ color: "#059669" }}>{money(totalSalesInIDR)}</td>
                  <td className="right font-mono" style={{ color: "#d97706" }}>{money(totalSalesOutIDR)}</td>
                  <td className="right font-mono" style={{ color: totalSalesProfitIDR >= 0 ? "#047857" : "#dc2626", fontSize: "13px" }}>
                    {totalSalesProfitIDR >= 0 ? `+${money(totalSalesProfitIDR)}` : money(totalSalesProfitIDR)}
                  </td>
                  <td className="right">
                    <span className={blendedMarginPct >= 0 ? "pnl-badge-profit" : "pnl-badge-loss"}>
                      {blendedMarginPct >= 0 ? `+${blendedMarginPct.toFixed(1)}%` : `${blendedMarginPct.toFixed(1)}%`}
                    </span>
                  </td>
                  <td>
                    <Badge tone={totalSalesProfitIDR >= 0 ? "success" : "warning"}>
                      {totalSalesProfitIDR >= 0 ? "Net Profit" : "Net Loss"}
                    </Badge>
                  </td>
                  {draftTextToggle && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div style={{ padding: "36px 20px", textAlign: "center" }}>
            <Empty
              title="Tidak ada data penjualan yang cocok"
              detail={isFilterActive ? "Coba sesuaikan kata kunci atau reset filter pencarian." : "Belum ada transaksi pembayaran untuk booking."}
            />
            {isFilterActive && (
              <button type="button" onClick={resetFilters} className="btn btn-outline" style={{ margin: "14px auto 0", fontSize: "11px" }}>
                <RotateCcw size={13} /> Reset Filter
              </button>
            )}
          </div>
        )}
      </div>

      {/* GENERAL NON-BOOKING OPERATIONAL CASHFLOW & ADMIN FEE ALLOCATION */}
      {(generalPayments.length > 0 || totalTxAdminFeeIDR > 0) && (
        <div className="pnl-breakdown-card" style={{ background: "#fcfdfe" }}>
          <div className="pnl-breakdown-head">
            <div>
              <h3>Kas Operasional Umum &amp; Alokasi Biaya Admin Transaksi</h3>
              <span style={{ fontSize: "11px", color: "#64748b" }}>
                Biaya kantor, operasional umum, dan alokasi biaya admin transaksi (tidak menambah tagihan invoice)
              </span>
            </div>
            <span style={{ fontSize: "11px", fontWeight: 700, color: (generalNetIDR - totalTxAdminFeeIDR) >= 0 ? "#059669" : "#dc2626" }}>
              Net Umum &amp; Adm: {money(generalNetIDR - totalTxAdminFeeIDR)}
            </span>
          </div>
          <div className="table-wrap">
            <table className="pnl-service-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Nomor Transaksi</th>
                  <th>Pihak / Alokasi</th>
                  <th>Sumber → Tujuan</th>
                  <th>Keterangan</th>
                  <th>Tipe</th>
                  <th className="right">Original</th>
                  <th className="right">Kurs</th>
                  <th className="right">Base IDR</th>
                </tr>
              </thead>
              <tbody>
                {generalPayments.map((p) => {
                  const isAdmSlip = isRemittanceAdminFeePayment(p);
                  const admNote = extractPaymentAdminFeeNote(p.notes);
                  return (
                  <tr key={p.id}>
                    <td>{dateText(p.transactionDate)}</td>
                    <td className="mono">{p.number}</td>
                    <td>
                      {partyName(p.partyId)}
                      <small className="block-muted">{data.accounts.find((a) => a.id === p.accountId)?.name || ""}</small>
                    </td>
                    <td style={{ fontSize: "10.5px" }}>
                      <div>{resolvePaymentSourceLabel(p, data.parties, data.accounts)}</div>
                      <small className="block-muted">→ {resolvePaymentDestinationLabel(p, data.parties, data.accounts)}</small>
                    </td>
                    <td>
                      {p.description}
                      {admNote && <small className="block-muted" style={{ color: "#9a3412", fontStyle: "italic" }}>Note Adm: {admNote}</small>}
                    </td>
                    <td>
                      <Badge tone={p.direction === "in" ? "success" : "warning"}>
                        {isAdmSlip ? "Biaya Admin" : p.direction === "in" ? "Kas Masuk" : "Kas Keluar"}
                      </Badge>
                    </td>
                    <td className="right">{money(p.amount, p.currency)}</td>
                    <td className="right">{num(p.actualRate).toLocaleString("en-US")}</td>
                    <td className="right" style={{ fontWeight: 600, color: p.direction === "in" ? "#059669" : "#dc2626" }}>
                      {p.direction === "in" ? "+" : "−"}{money(p.baseAmount)}
                    </td>
                  </tr>
                  );
                })}
                {txAdminFeePayments.map((p) => {
                  const admBase = computePaymentAdminFeeBaseIdr(p);
                  const isChargedAgent = isPaymentAdminFeeChargedToAgent(p);
                  const admAcc = !isChargedAgent ? (data.accounts.find((a) => a.id === p.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts)) : null;
                  return (
                    <tr key={`adm-${p.id}`} style={{ background: "#fffbeb" }}>
                      <td>{dateText(p.transactionDate)}</td>
                      <td className="mono">{p.number}</td>
                      <td>
                        {isChargedAgent ? "Dibebankan ke Agen (CADM)" : admAcc ? `${admAcc.code} · ${admAcc.name}` : "5910 · Biaya Admin"}
                        <small className="block-muted">{partyName(p.partyId)}</small>
                      </td>
                      <td style={{ fontSize: "10.5px" }}>
                        <div>{resolvePaymentSourceLabel(p, data.parties, data.accounts)}</div>
                        <small className="block-muted">→ {resolvePaymentDestinationLabel(p, data.parties, data.accounts)}</small>
                      </td>
                      <td>Biaya Admin {p.direction === "in" ? "Pay In" : "Pay Out"} · {p.description}</td>
                      <td>
                        <Badge tone="warning">Biaya Admin</Badge>
                      </td>
                      <td className="right">{money(num(p.adminFee || admBase), p.adminFeeCurrency || "IDR")}</td>
                      <td className="right">{num(p.adminFeeRate || 1).toLocaleString("en-US")}</td>
                      <td className="right" style={{ fontWeight: 600, color: "#dc2626" }}>
                        −{money(admBase)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                {generalPayments.length > 0 && (
                  <tr>
                    <td colSpan={8}>Net Kas Operasional Umum</td>
                    <td className="right font-mono" style={{ color: generalNetIDR >= 0 ? "#059669" : "#dc2626" }}>
                      {generalNetIDR >= 0 ? `+${money(generalNetIDR)}` : money(generalNetIDR)}
                    </td>
                  </tr>
                )}
                {totalTxAdminFeeIDR > 0 && (
                  <tr>
                    <td colSpan={8}>Total Alokasi Biaya Admin Transaksi (Non-Tagihan)</td>
                    <td className="right font-mono" style={{ color: "#dc2626" }}>
                      −{money(totalTxAdminFeeIDR)}
                    </td>
                  </tr>
                )}
                <tr style={{ background: "#edf2f7", fontSize: "12px", borderTop: "2px solid #0f284e" }}>
                  <td colSpan={8} style={{ fontWeight: 800, color: "#0f284e" }}>
                    TOTAL KAS BERSIH PERUSAHAAN (Penjualan + Operasional Umum − Biaya Admin)
                  </td>
                  <td className="right font-mono" style={{ fontSize: "13px", fontWeight: 800, color: companyNetCashflowIDR >= 0 ? "#047857" : "#dc2626" }}>
                    {companyNetCashflowIDR >= 0 ? `+${money(companyNetCashflowIDR)}` : money(companyNetCashflowIDR)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* FOOTNOTE */}
      <p className="report-footnote" style={{ margin: "4px 0" }}>
        * Laporan Realisasi Profit &amp; Loss Penjualan dihitung berbasis kas (cashflow realization) menggunakan nilai tukar transaksi (actual rate) tersimpan. Penjualan menghasilkan surplus jika kas masuk (Pay In) melampaui kas keluar (Pay Out) aktual ke vendor.
      </p>

      {/* AUTHENTICATION & STAMP BLOCK */}
      {authBlock}
    </div>
  );
}

function ReportContent({
  tab,
  partyId,
  data,
  partyName,
  currentUser,
  draftTextToggle,
  onToggleDraft,
  onOpenDraft,
  statementFilter,
  orientationMode = "auto",
  syncedDateRange,
  pnlPreviewRequest,
  onExportPnlXls,
}: {
  tab: "Profit & Loss" | "Client" | "Vendor" | "Internal";
  partyId: string;
  data: Data;
  partyName: (id: number | null) => string;
  currentUser?: VerifiedSessionUser | null;
  draftTextToggle?: boolean;
  onToggleDraft?: () => void;
  onOpenDraft?: (target: DraftTarget) => void;
  statementFilter?: StatementFilterState;
  orientationMode?: PrintOrientationMode;
  syncedDateRange?: GlobalDateRange;
  pnlPreviewRequest?: { format: PreviewExportFormat; nonce: number } | null;
  onExportPnlXls?: (customFilename?: string, options?: ExportXlsOptions) => void;
}) {
  // Resolve effective date range from statementFilter
  let effFrom = statementFilter?.dateFrom || "";
  let effTo = statementFilter?.dateTo || "";
  const preset = statementFilter?.datePreset || "ALL";
  if (preset !== "ALL" && preset !== "CUSTOM") {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const todayIso = fmt(now);
    if (preset === "TODAY") {
      effFrom = todayIso;
      effTo = todayIso;
    } else if (preset === "THIS_WEEK") {
      const day = now.getDay();
      const diffToMon = (day === 0 ? -6 : 1) - day;
      const mon = new Date(now);
      mon.setDate(now.getDate() + diffToMon);
      const sun = new Date(mon);
      sun.setDate(mon.getDate() + 6);
      effFrom = fmt(mon);
      effTo = fmt(sun);
    } else if (preset === "THIS_MONTH") {
      effFrom = fmt(new Date(now.getFullYear(), now.getMonth(), 1));
      effTo = fmt(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    } else if (preset === "LAST_MONTH") {
      effFrom = fmt(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      effTo = fmt(new Date(now.getFullYear(), now.getMonth(), 0));
    }
  }

  const bs = data.bookings.filter((b) => {
    const isSingleAudit = statementFilter && statementFilter.bookingId !== "all";
    if (!isSingleAudit && !statementFilter?.includeCancelled && isBookingCancelled(b)) return false;
    if (partyId !== "all") {
      if (tab === "Client" && String(b.clientId) !== partyId) return false;
      if (tab === "Vendor" && String(b.vendorId) !== partyId) return false;
      if (tab === "Internal" && String(b.clientId) !== partyId && String(b.vendorId) !== partyId) return false;
    }
    if (statementFilter) {
      if (statementFilter.bookingId !== "all" && String(b.id) !== String(statementFilter.bookingId)) return false;
      if (statementFilter.serviceKey !== "ALL" && (normalizeServiceKey(b.service) || b.service).toLowerCase() !== statementFilter.serviceKey.toLowerCase()) return false;
      if (preset !== "ALL") {
        if (effFrom && b.invoiceDate < effFrom) return false;
        if (effTo && b.invoiceDate > effTo) return false;
      }
      if (statementFilter.paymentStatus !== "ALL") {
        const targetDir: "in" | "out" = tab === "Vendor" ? "out" : "in";
        const sideProg = computeBookingSideProgress(b, data.payments, targetDir);
        const targetTotal = sideProg.totalBill;
        const paidActual = sideProg.paidOriginal;
        if (statementFilter.paymentStatus === "PAID" && (paidActual < targetTotal - 0.01 || targetTotal === 0)) return false;
        if (statementFilter.paymentStatus === "PARTIAL" && (paidActual <= 0 || paidActual >= targetTotal - 0.01)) return false;
        if (statementFilter.paymentStatus === "UNPAID" && paidActual > 0) return false;
      }
    }
    return true;
  });

  const matchedBookingIds = new Set(bs.map((b) => b.id));
  const filteredInternalPayments = data.payments.filter((p) => {
    if (isPaymentVoidedOrReversal(p)) return false;
    if (statementFilter?.transactionKind === "BOOKING_ONLY") return false;
    const isDirect = p.bookingId !== null && matchedBookingIds.has(p.bookingId);
    const isGeneral =
      statementFilter?.bookingId === "all" &&
      statementFilter?.serviceKey === "ALL" &&
      statementFilter?.paymentStatus === "ALL" &&
      p.bookingId === null;
    if (!isDirect && !isGeneral && statementFilter) return false;
    if (partyId !== "all" && String(p.partyId) !== String(partyId)) return false;
    if (preset !== "ALL") {
      if (effFrom && p.transactionDate < effFrom) return false;
      if (effTo && p.transactionDate > effTo) return false;
    }
    return true;
  });

  const showRunBal = statementFilter?.showRunningBalance !== false;
  const showTenor = statementFilter?.showTenorInfo !== false;
  const txKind = statementFilter?.transactionKind || "ALL";
  const rp = partyId === "all" ? null : data.parties.find((p) => p.id === Number(partyId));
  const kind = tab === "Client" ? "in" : "out";
  const profile = data.settings?.companyProfile;
  const address = [profile?.address, profile?.city, profile?.postalCode, profile?.country].filter(Boolean).join(", ");
  const contact = [profile?.phone && `Tel: ${profile.phone}`, profile?.email && `Email: ${profile.email}`, profile?.taxNumber && `NPWP: ${profile.taxNumber}`].filter(Boolean).join(" · ");

  const stmtComputed = computeStatementData({
    bookings: data.bookings,
    payments: data.payments,
    parties: data.parties,
    accounts: data.accounts,
    feeLedger: data.feeLedger || [],
    journalEntries: data.journalEntries || [],
    filters: statementFilter
      ? {
          ...statementFilter,
          tab: tab === "Profit & Loss" ? "Client" : tab,
          partyId,
          showRunningBalance: showRunBal,
          showTenorInfo: showTenor,
        }
      : {
          tab: tab === "Profit & Loss" ? "Client" : tab,
          partyId,
          serviceKey: "ALL",
          bookingId: "all",
          paymentStatus: "ALL",
          datePreset: "ALL",
          dateFrom: effFrom || today(),
          dateTo: effTo || today(),
          transactionKind: "ALL",
          showRunningBalance: showRunBal,
          showTenorInfo: showTenor,
        },
  });

  const defaultReportSignatories = resolveDefaultLedgerSignatories({
    tab,
    party: rp || null,
    companyProfile: profile,
    currentUser,
  });
  const authBlock = (
    <LedgerSignatureBlock
      signatories={defaultReportSignatories}
      companyProfile={profile}
      documentLabel={
        tab === "Profit & Loss"
          ? "Laporan Realisasi Profit & Loss Penjualan"
          : tab === "Client"
            ? "Agent / Client Statement of Account"
            : tab === "Vendor"
              ? "Vendor Settlement Statement"
              : "General / Internal Financial Ledger"
      }
      generatedDateText={dateText(today())}
    />
  );

  return <div className="report-paper">
    <div className="report-head">
      <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
        {Boolean(profile?.logoData) ? (
          <img
            src={profile.logoData}
            alt={profile.companyName || "Logo"}
            loading="lazy"
            decoding="async"
            style={{ maxHeight: "56px", maxWidth: "160px", objectFit: "contain", flexShrink: 0 }}
          />
        ) : (
          <div className="report-logo">T<span>.</span> <strong>{profile?.companyName || "TAMIMA"}</strong></div>
        )}
        <div>
          <div style={{ fontSize: "15px", fontWeight: 700, color: "#111e35" }}>{profile?.companyName || "TAMIMA"}</div>
          {profile?.legalName && profile.legalName !== profile?.companyName && (
            <div style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>{profile.legalName}</div>
          )}
          <p style={{ margin: "2px 0 0", fontSize: "10.5px", color: "#64748b" }}>
            {address || "Business operations"} {contact ? ` · ${contact}` : ""}
          </p>
        </div>
      </div>
      <div className="report-head-right">
        <Badge tone={tab==="Internal"?"warning":tab==="Profit & Loss"?"success":"neutral"}>{tab==="Internal"?"INTERNAL · CONFIDENTIAL":tab==="Profit & Loss"?"PROFIT & LOSS REPORT":`${tab.toUpperCase()} STATEMENT`}</Badge>
        <span>Generated {dateText(today())}</span>
        {tab !== "Profit & Loss" && (
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end", marginTop: "4px" }}>
            <TableExportButton
              size="xs"
              disabled={tab === "Internal" ? (!bs.length && !filteredInternalPayments.length) : stmtComputed.entries.length === 0}
              getData={() => {
                if (tab === "Internal") {
                  const totalInternalAdmIdr = filteredInternalPayments
                    .filter((p) => p.direction === "out")
                    .reduce((s, p) => s + Math.max(0, isRemittanceAdminFeePayment(p) ? num(p.baseAmount) : computePaymentAdminFeeBaseIdr(p)), 0);
                  const adminByBookingId = new Map<number, number>();
                  for (const p of filteredInternalPayments) {
                    if (p.direction !== "out") continue;
                    if (p.bookingId && !isRemittanceAdminFeePayment(p)) {
                      const feeIdr = computePaymentAdminFeeBaseIdr(p);
                      if (feeIdr > 0) adminByBookingId.set(p.bookingId, (adminByBookingId.get(p.bookingId) || 0) + feeIdr);
                    } else if (isRemittanceAdminFeePayment(p)) {
                      const feeIdr = num(p.baseAmount);
                      if (feeIdr > 0) {
                        for (const b of bs) {
                          if (isAdminFeeLinkedToBookingRef(p, b.reference)) {
                            adminByBookingId.set(b.id, (adminByBookingId.get(b.id) || 0) + feeIdr);
                          }
                        }
                      }
                    }
                  }
                  const intRows: (string | number)[][] = bs.map((b) => {
                    const inProg = computeBookingSideProgress(b, data.payments, "in");
                    const outProg = computeBookingSideProgress(b, data.payments, "out");
                    return [
                      b.reference,
                      b.service,
                      b.invoiceDate,
                      partyName(b.clientId),
                      partyName(b.vendorId),
                      inProg.originCurrency,
                      inProg.totalBill,
                      outProg.originCurrency,
                      outProg.totalBill,
                      inProg.paidOriginal,
                      inProg.percentage,
                      outProg.paidOriginal,
                      outProg.percentage,
                      inProg.remainingOriginal,
                      outProg.remainingOriginal,
                      adminByBookingId.get(b.id) || 0,
                    ];
                  });
                  (stmtComputed.summary.internalTotalsByCurrency || []).forEach((curRow) => {
                    intRows.push([
                      `RINGKASAN ${curRow.currency}`,
                      "",
                      "",
                      "",
                      "",
                      curRow.currency,
                      curRow.sell,
                      curRow.currency,
                      curRow.hpp,
                      curRow.cashIn,
                      curRow.sell > 0 ? Math.round((curRow.cashIn / curRow.sell) * 1000) / 10 : 0,
                      curRow.cashOut,
                      curRow.hpp > 0 ? Math.round((curRow.cashOut / curRow.hpp) * 1000) / 10 : 0,
                      curRow.receivable,
                      curRow.payable,
                      curRow.currency === "IDR" ? totalInternalAdmIdr : "",
                    ]);
                  });
                  intRows.push(["TOTAL BIAYA ADMIN (IDR)", "", "", "", "", "IDR", "", "IDR", "", "", "", "", "", "", "", totalInternalAdmIdr]);
                  return {
                    filename: `tamima-internal-audit-${today()}`,
                    sheetName: "Internal Audit",
                    title: "Internal Booking & Payment Audit Report (Multi-Kurs)",
                    subtitle: `${bs.length} booking · Total Biaya Admin (IDR): ${money(totalInternalAdmIdr)}`,
                    headers: ["Referensi", "Layanan", "Tanggal", "Client", "Vendor", "Mata Uang Jual", "Selling", "Mata Uang HPP", "HPP", "Pay In", "Agent (%)", "Pay Out", "Vendor (%)", "Sisa Piutang", "Sisa Hutang Vendor", "Biaya Admin Pay Out (IDR)"],
                    rows: intRows,
                  };
                }
                const stmtRows: (string | number)[][] = stmtComputed.entries.map((row) => [
                  row.date,
                  row.partyName || partyName(row.partyId),
                  row.bookingRef,
                  row.description,
                  row.documentNumber,
                  row.sourceAccountName || "—",
                  row.destinationAccountName || "—",
                  row.originTotalBill ?? "",
                  row.debitAmount,
                  row.creditAmount,
                  row.originalPaymentCurrency || row.currency,
                  row.originalPaymentAmount ?? (row.creditAmount !== 0 ? row.creditAmount : ""),
                  row.actualRate ?? "",
                  Math.max(0, row.originRemainingAfter ?? row.runningBalance),
                  row.adminFeeBaseIdr || 0,
                  row.adminFeeAllocationAccountName || "—",
                  row.currency,
                  row.percentageOfBill ? `${row.percentageOfBill}%` : row.type === "BOOKING" ? "100%" : "",
                ]);
                (stmtComputed.summary.totalsByCurrency || []).forEach((tRow) => {
                  stmtRows.push([
                    `RINGKASAN TAGIHAN (${tRow.currency})`,
                    `${stmtComputed.summary.bookingCount} Booking`,
                    "",
                    `Total Tagihan & Balance Asal (${tRow.currency})`,
                    "",
                    "",
                    "",
                    tRow.totalDebit,
                    tRow.totalDebit,
                    tRow.totalCredit,
                    tRow.currency,
                    tRow.totalCredit,
                    "",
                    tRow.netBalance,
                    "",
                    "",
                    tRow.currency,
                    tRow.totalDebit > 0 ? `${Math.round((tRow.totalCredit / tRow.totalDebit) * 1000) / 10}%` : "",
                  ]);
                });
                (stmtComputed.summary.cashFlowByCurrency || []).forEach((cfRow) => {
                  stmtRows.push([
                    `ARUS KAS BAYAR (${cfRow.currency})`,
                    `${cfRow.transactionCount} Tx`,
                    "",
                    `Total Pembayaran Aktual Dalam ${cfRow.currency}`,
                    "",
                    "",
                    "",
                    "",
                    "",
                    "",
                    cfRow.currency,
                    tab === "Client" ? cfRow.cashIn : cfRow.cashOut,
                    "",
                    "",
                    "",
                    "",
                    cfRow.currency,
                    "",
                  ]);
                });
                stmtRows.push([
                  "TOTAL BIAYA ADMIN (IDR)",
                  "",
                  "",
                  "",
                  "",
                  "",
                  "",
                  "",
                  "",
                  "",
                  "IDR",
                  "",
                  "",
                  "",
                  stmtComputed.summary.totalAdminFeeIdr || 0,
                  "Non-Tagihan",
                  "IDR",
                  "",
                ]);
                return {
                  filename: `tamima-${tab.toLowerCase()}-statement-${today()}`,
                  sheetName: `${tab} Statement`,
                  title: `${tab} Statement of Account (Multi-Kurs)`,
                  subtitle: `${stmtComputed.summary.bookingCount} booking · ${stmtComputed.summary.paymentCount} payment · Total Biaya Admin (IDR): ${money(stmtComputed.summary.totalAdminFeeIdr || 0)}`,
                  headers: ["Tanggal", tab, "Referensi", "Deskripsi", "Dokumen / Transaksi", "Sumber Dana", "Akun Tujuan", "Nominal Tertagih (Asal)", tab === "Client" ? "Debit" : "Invoice", tab === "Client" ? "Credit / Payment" : "Pay Out", "Mata Uang Bayar", "Nominal Bayar", "Kurs Transaksi", "Saldo Balance (Asal)", "Biaya Admin (IDR)", "Akun Penerima Biaya Admin", "Mata Uang Asal", "Kontribusi (%)"],
                  rows: stmtRows,
                };
              }}
            />
          </div>
        )}
      </div>
    </div>
    <div className="report-title">
      <h2>{tab === "Profit & Loss" ? "Laporan Realisasi Profit & Loss Penjualan" : tab === "Client" ? "Agent / Client Statement of Account" : tab === "Vendor" ? "Vendor Statement of Account" : "Internal Booking & Payment Audit Report"}</h2>
      <p>{tab === "Profit & Loss" ? "Laba rugi penjualan riil berdasarkan data cashflow uang masuk (Pay In) dan uang keluar (Pay Out) per booking" : `${partyId==="all"?`All ${tab.toLowerCase()} ${tab==="Internal"?"operations":"accounts"}`:partyName(Number(partyId))}${statementFilter?.serviceKey && statementFilter.serviceKey !== "ALL" ? ` · Produk: ${statementFilter.serviceKey}` : ""} · Multi-Kurs & Balance Mata Uang Asal`}</p>
    </div>

    {draftTextToggle && (
      <div style={{ background: "var(--orange-soft)", border: "1px solid var(--orange-line)", borderRadius: "8px", padding: "10px 14px", marginBottom: "16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", fontSize: "11px", color: "var(--navy)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <MessageSquareText size={16} style={{ color: "var(--orange)", flexShrink: 0 }} />
          <span><strong>Mode Draft Text Aktif:</strong> Klik tombol <strong>Draft Text</strong> pada baris data transaksi untuk memunculkan kotak dialog draft pesan (Request Pembayaran, Konfirmasi Pembayaran, Konfirmasi Penerimaan).</span>
        </div>
        {onToggleDraft && (
          <button type="button" onClick={onToggleDraft} style={{ border: "none", background: "none", color: "var(--orange-hover)", cursor: "pointer", fontSize: "10.5px", fontWeight: 700, textDecoration: "underline" }}>
            Nonaktifkan
          </button>
        )}
      </div>
    )}

    {tab === "Profit & Loss" ? (
      <ProfitLossReport
        data={data}
        partyName={partyName}
        authBlock={authBlock}
        currentUser={currentUser}
        draftTextToggle={draftTextToggle}
        onOpenDraft={onOpenDraft}
        orientationMode={orientationMode}
        syncedDateRange={syncedDateRange}
        previewRequest={pnlPreviewRequest}
        onExportPnlXls={onExportPnlXls}
      />
    ) : tab === "Internal" ? <>
      <div className="internal-warning">INTERNAL ONLY — Contains HPP, actual rate, FX difference and profitability. Do not share externally.</div>
      {(stmtComputed.summary.internalTotalsByCurrency || []).length > 0 && (
        <div style={{ marginBottom: "12px", padding: "10px 12px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #cbd5e1", fontSize: "11px", fontVariantNumeric: "tabular-nums" }}>
          <strong style={{ display: "block", marginBottom: "6px", color: "#002B8F" }}>
            Rekap Multi-Kurs Operasional ({stmtComputed.summary.bookingCount} Booking · {stmtComputed.summary.paymentCount} Payment)
          </strong>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "8px" }}>
            {(stmtComputed.summary.internalTotalsByCurrency || []).map((row) => (
              <div key={row.currency} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "7px 10px" }}>
                <div style={{ fontWeight: 800, color: "#002B8F", marginBottom: "2px" }}>Mata Uang {row.currency}</div>
                <div style={{ fontFamily: "monospace", fontSize: "10.5px", color: "#334155" }}>
                  Jual: {money(row.sell, row.currency)} · Piutang: <strong style={{ color: "#b45309" }}>{money(row.receivable, row.currency)}</strong>
                </div>
                <div style={{ fontFamily: "monospace", fontSize: "10.5px", color: "#334155" }}>
                  HPP: {money(row.hpp, row.currency)} · Hutang: <strong style={{ color: "#b45309" }}>{money(row.payable, row.currency)}</strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {txKind !== "PAYMENT_ONLY" && (
        <div className="table-wrap">
          <table className="report-table">
            <thead><tr><th>Date / Booking</th><th>Client / Vendor</th><th className="right">Selling</th><th className="right">HPP</th><th className="right">Pay In / Out</th><th className="right">Receivable / Payable</th><th className="right">Profit / FX</th><th>Status</th>{draftTextToggle && <th style={{ textAlign: "center", width: "92px" }}>Draft Text</th>}</tr></thead>
            <tbody>{bs.map(b=>{const bTenor = extractPaymentTenorFromBooking(b);const cancelled = isBookingCancelled(b);const sellAmt = cancelled ? 0 : num(b.sell);const hppAmt = cancelled ? 0 : num(b.hpp);const ins=data.payments.filter(p=>p.bookingId===b.id&&p.direction==="in"&&!isPaymentVoidedOrReversal(p)&&!isAgentAdminFeeChargePayment(p)),outs=data.payments.filter(p=>p.bookingId===b.id&&p.direction==="out"&&!isPaymentVoidedOrReversal(p));const inProg = computeBookingSideProgress(b, data.payments, "in");const outProg = computeBookingSideProgress(b, data.payments, "out");const pi = inProg.paidOriginal, po = outProg.paidOriginal;const avg=inProg.grossPaidOriginal?ins.reduce((s,p)=>s+num(p.baseAmount),0)/inProg.grossPaidOriginal:0;const fx=avg&&sellCur(b)===costCur(b)?outs.reduce((s,p)=>s+num(p.amount)*(avg-num(p.actualRate)),0):0;return <tr key={b.id}><td><strong>{b.reference}</strong><small className="block-muted">{dateText(b.invoiceDate)} · {getServiceDisplayLabel(b.service)}{cancelled ? " · Cancelled" : ""}</small>{showTenor && bTenor ? <small className="block-muted" style={{ color: "#0284c7", fontWeight: 600 }}>{bTenor.tenorType === "ACTUAL" ? "Realisasi Aktual" : `Tenor ${bTenor.tenorCount}x`} · Kurs Rp {bTenor.manualExchangeRate.toLocaleString("id-ID")}</small> : null}</td><td>{partyName(b.clientId)}<small className="block-muted">{partyName(b.vendorId)}</small></td><td className="right">{money(sellAmt,sellCur(b))}</td><td className="right">{money(hppAmt,costCur(b))}</td><td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>{money(pi,sellCur(b))} ({formatPaymentPct(inProg.percentage)})<small className="block-muted">out: {money(po,costCur(b))} ({formatPaymentPct(outProg.percentage)})</small></td><td className="right">{money(inProg.remainingOriginal,sellCur(b))}<small className="block-muted">payable: {money(outProg.remainingOriginal,costCur(b))}</small></td><td className="right">{sellCur(b)===costCur(b)?money(sellAmt-hppAmt,sellCur(b)):"—"}<small className="block-muted">FX: {money(fx)}*</small></td><td style={{ fontVariantNumeric: "tabular-nums" }}><Badge tone={cancelled?"danger":inProg.isPaid?"success":inProg.isPartial?"warning":"neutral"}>{cancelled?"Cancelled":inProg.isPaid?"Agent 100%":`Agent ${formatPaymentPct(inProg.percentage)}`}</Badge><small className="block-muted">Vendor {formatPaymentPct(outProg.percentage)}</small></td>{draftTextToggle && <td style={{ textAlign: "center" }}><button type="button" onClick={() => onOpenDraft?.({ type: "booking", booking: b, party: data.parties.find(p => p.id === b.clientId), partyKind: "client", defaultCategory: "request", reference: b.reference, description: b.description, amount: inProg.remainingOriginal || b.sell, currency: sellCur(b), balanceDue: inProg.remainingOriginal, date: b.invoiceDate })} style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 8px", fontSize: "10.5px", fontWeight: 600, borderRadius: "5px", border: "1px solid var(--line-strong)", background: "var(--surface)", color: "var(--navy)", cursor: "pointer" }} title="Buka dialog draft kalimat"><MessageSquareText size={12} /><span>Draft Text</span></button></td>}</tr>;})}</tbody>
          </table>
          {!bs.length && <Empty title="No booking entries" detail="No bookings match the selected filters." />}
        </div>
      )}
      {txKind !== "BOOKING_ONLY" && (
        <>
          <p className="report-footnote">* FX effect compares Pay Out actual rates with the booking’s weighted Pay In actual rate. A zero value means no comparable Pay In rate is available. Payments retain their own historical rates. Account movement is recorded in IDR base amounts.</p>
          <h3 className="report-subhead">Account movement &amp; actual rates ({filteredInternalPayments.length} records)</h3>
          <div className="table-wrap">
            <table className="report-table">
              <thead><tr><th>Date</th><th>Transaction / Account</th><th>Sumber → Tujuan</th><th>Party</th><th>Type</th><th className="right">Original</th><th className="right">Actual rate</th><th className="right">Base IDR</th><th className="right">Biaya Admin</th>{draftTextToggle && <th style={{ textAlign: "center", width: "92px" }}>Draft Text</th>}</tr></thead>
              <tbody>{filteredInternalPayments.map(p=>{const isAgentCharge=isAgentAdminFeeChargePayment(p);const isChargedAgent=p.direction==="out"&&isPaymentAdminFeeChargedToAgent(p);const signedBase=isAgentCharge?-num(p.baseAmount):p.direction==="in"?num(p.baseAmount):-num(p.baseAmount);const isAdmSlip=isRemittanceAdminFeePayment(p);const admIdr=isAdmSlip?num(p.baseAmount):p.direction==="out"?computePaymentAdminFeeBaseIdr(p):0;const admNote=extractPaymentAdminFeeNote(p.notes);const admAcc=!isChargedAgent?(data.accounts.find(a=>a.id===p.adminFeeAllocationAccountId)||resolveDefaultAdminAllocationAccount(data.accounts)):null;return <tr key={p.id}><td>{dateText(p.transactionDate)}</td><td><strong>{p.number}</strong><small className="block-muted">{data.accounts.find(a=>a.id===p.accountId)?.name}</small>{transferOf(data,p.id) && <small className="block-muted">Via {remitName(data,transferOf(data,p.id)!.remittanceId)} · {transferBadge(transferOf(data,p.id)!.status).label}</small>}</td><td style={{ fontSize: "10.5px" }}><div>{resolvePaymentSourceLabel(p, data.parties, data.accounts)}</div><small className="block-muted">→ {resolvePaymentDestinationLabel(p, data.parties, data.accounts)}</small></td><td>{partyName(p.partyId)}</td><td>{isAgentCharge?"Potongan Adm Agen":p.direction==="in"?"Pay In":"Pay Out"}{isAdmSlip?" · Adm":isPaymentVoidedOrReversal(p)?` · ${p.approvalStatus}`:""}</td><td className="right">{isAgentCharge||num(p.amount)<0?"−":""}{money(Math.abs(num(p.amount)),p.currency)}</td><td className="right">{num(p.actualRate).toLocaleString("en-US")}</td><td className="right">{signedBase>=0?"+":"−"}{money(Math.abs(signedBase))}</td><td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>{isAgentCharge?<small style={{ color: "#be123c", fontWeight: 700 }}>Potongan Agen (Non-Kas)</small>:p.direction==="in"?<small className="muted">Masuk utuh</small>:admIdr !== 0 ? <><span style={{ color: admIdr > 0 ? "#b45309" : "#059669", fontWeight: 600 }}>{admIdr > 0 ? "−" : "+"}{money(Math.abs(admIdr))}</span><small className="block-muted">{isChargedAgent ? "Dibebankan ke Agen" : admAcc?.code || "5910"}</small>{admNote ? <small className="block-muted" style={{ fontStyle: "italic", color: "#9a3412" }}>{admNote}</small> : null}</> : "—"}</td>{draftTextToggle && <td style={{ textAlign: "center" }}><button type="button" onClick={() => { const bk = data.bookings.find(x => x.id === p.bookingId); const party = data.parties.find(x => x.id === p.partyId); onOpenDraft?.({ type: "payment", payment: p, booking: bk, party, partyKind: p.direction === "in" ? "client" : "vendor", defaultCategory: p.direction === "in" ? "receipt_confirmation" : "payment_confirmation", reference: bk?.reference || "General", description: p.description, amount: p.amount, currency: p.currency, actualRate: p.actualRate, baseAmount: p.baseAmount, date: p.transactionDate, termin: p.termin, paymentMethod: p.method }); }} style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 8px", fontSize: "10.5px", fontWeight: 600, borderRadius: "5px", border: "1px solid var(--line-strong)", background: "var(--surface)", color: "var(--navy)", cursor: "pointer" }} title="Buka dialog draft kalimat"><MessageSquareText size={12} /><span>Draft Text</span></button></td>}</tr>;})}</tbody>
              {filteredInternalPayments.length > 0 && (() => {
                const netBaseInternal = filteredInternalPayments.reduce((s, p) => s + computePaymentCashDeltaIdr(p), 0);
                const totalAdmInternal = filteredInternalPayments
                  .filter((p) => p.direction === "out")
                  .reduce((s, p) => s + Math.max(0, isRemittanceAdminFeePayment(p) ? num(p.baseAmount) : computePaymentAdminFeeBaseIdr(p)), 0);
                return (
                  <tfoot>
                    {(stmtComputed.summary.cashFlowByCurrency || []).map((cf) => (
                      <tr key={`cf-${cf.currency}`}>
                        <td colSpan={7} style={{ textAlign: "right", color: "#475569", fontWeight: 600 }}>
                          Arus Kas Aktual {cf.currency} ({cf.transactionCount}x):
                        </td>
                        <td className="right font-mono" colSpan={2} style={{ fontWeight: 700, color: "#002B8F" }}>
                          {cf.cashIn > 0 ? `+${money(cf.cashIn, cf.currency)}` : ""}{cf.cashIn > 0 && cf.cashOut > 0 ? " / " : ""}{cf.cashOut > 0 ? `−${money(cf.cashOut, cf.currency)}` : ""}
                        </td>
                        {draftTextToggle && <td/>}
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={7} style={{ textAlign: "right", fontWeight: 800 }}>TOTAL KONSOLIDASI ({filteredInternalPayments.length} records)</td>
                      <td className="right" style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{netBaseInternal >= 0 ? "+" : "−"}{money(Math.abs(netBaseInternal))}</td>
                      <td className="right" style={{ fontWeight: 800, color: "#b45309", fontVariantNumeric: "tabular-nums" }}>{money(totalAdmInternal)}</td>
                      {draftTextToggle && <td/>}
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
            {!filteredInternalPayments.length && <Empty title="No payment entries" detail="No payment history matches the selected filters." />}
          </div>
        </>
      )}
      {authBlock}
    </> : <>
      <div className="statement-info">
        <div><span>{tab === "Client"?"BILLED TO":"VENDOR"}</span><strong>{rp?rp.name:`All ${tab.toLowerCase()} accounts`}</strong><small>{rp?(rp.billingAddress||rp.address||"Billing address not set"):"Multiple accounts"}</small></div>
        <div><span>CONTACT</span><strong>{rp?(rp.picName||"—"):"—"}</strong><small>{rp?[rp.picPhone,rp.picEmail].filter(Boolean).join(" · ")||"Contact not set":"—"}</small></div>
        <div><span>STATEMENT DATE</span><strong>{dateText(today())}</strong><small>{rp?`Account ${rp.code}`:"All accounts"}</small></div>
        <div><span>PAYMENT TERMS</span><strong>{rp?`Net ${rp.paymentTerms} days`:"Per booking"}</strong><small>{rp?`Currency ${rp.preferredCurrency}`:"As shown per booking"}</small></div>
      </div>
      {(stmtComputed.summary.totalsByCurrency || []).length > 0 && (
        <div style={{ marginBottom: "14px", padding: "10px 12px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #cbd5e1", fontSize: "11px", fontVariantNumeric: "tabular-nums" }}>
          <strong style={{ display: "block", marginBottom: "6px", color: "#002B8F" }}>
            Rekapitulasi Multi-Kurs Statement ({stmtComputed.summary.bookingCount} Booking · {stmtComputed.summary.paymentCount} Payment)
          </strong>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "8px" }}>
            {(stmtComputed.summary.totalsByCurrency || []).map((tRow) => (
              <div key={tRow.currency} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "7px 10px" }}>
                <div style={{ fontWeight: 800, color: "#002B8F" }}>Tagihan Asal {tRow.currency}</div>
                <div style={{ fontFamily: "monospace", fontSize: "10.5px", color: "#334155" }}>
                  Tertagih: {money(tRow.totalDebit, tRow.currency)}
                </div>
                <div style={{ fontFamily: "monospace", fontSize: "10.5px", color: "#059669" }}>
                  Terbayar: {money(tRow.totalCredit, tRow.currency)}
                </div>
                <div style={{ fontFamily: "monospace", fontSize: "10.5px", fontWeight: 700, color: tRow.netBalance > 0.01 ? "#b45309" : "#059669" }}>
                  Sisa Balance: {money(tRow.netBalance, tRow.currency)}
                </div>
              </div>
            ))}
          </div>
          {(stmtComputed.summary.cashFlowByCurrency || []).length > 0 && (
            <div style={{ marginTop: "7px", paddingTop: "7px", borderTop: "1px dashed #cbd5e1", fontSize: "10.5px", color: "#334155", fontFamily: "monospace" }}>
              <strong style={{ fontFamily: "inherit", color: "#002B8F" }}>Arus Kas Aktual (Valuta Bayar): </strong>
              {(stmtComputed.summary.cashFlowByCurrency || [])
                .map((cf) => `${cf.currency}: ${tab === "Client" ? money(cf.cashIn, cf.currency) : money(cf.cashOut, cf.currency)} (${cf.transactionCount}x)`)
                .join(" · ")}
            </div>
          )}
        </div>
      )}
      <div className="table-wrap">
        <table className="report-table">
          <thead><tr><th>Date</th><th>{tab === "Client"?"Client":"Vendor"}</th><th>Booking / Reference</th><th>Description / Service</th><th>Invoice / Transaction</th><th>Sumber → Tujuan</th><th className="right">{tab==="Client"?"Debit":"Invoice"}</th><th className="right">{tab==="Client"?"Credit / Payment":"Pay Out"}</th>{showRunBal && <th className="right">Balance</th>}<th className="right">Biaya Admin</th><th>Currency</th>{draftTextToggle && <th style={{ textAlign: "center", width: "92px" }}>Draft Text</th>}</tr></thead>
          <tbody>{stmtComputed.entries.map((row) => {
            const b = data.bookings.find((x) => x.id === row.bookingId);
            const bTenor = b ? extractPaymentTenorFromBooking(b) : null;
            const p = row.type === "PAYMENT" ? data.payments.find((x) => `pay-${x.id}` === row.id || x.number === row.documentNumber) : undefined;
            const balDisplay = Math.max(0, row.originRemainingAfter ?? row.runningBalance);
            const isCrossCur = Boolean(row.originalPaymentCurrency && row.originalPaymentCurrency !== row.currency);
            return (
              <tr key={row.id}>
                <td>{dateText(row.date)}</td>
                <td>{row.partyName || partyName(row.partyId)}</td>
                <td className="mono">{row.bookingRef}</td>
                <td>
                  <div>
                    {row.type === "PAYMENT" && (p && isAgentAdminFeeChargePayment(p) ? <span className="badge" style={{ fontSize: "8.5px", marginRight: "4px", background: "#fff1f2", color: "#be123c", border: "1px solid #fecdd3" }}>Potongan Adm Agen</span> : row.milestoneName ? <span className="badge" style={{ fontSize: "8.5px", marginRight: "4px", background: "#f0fdf4", color: "#166534" }}>Termin {row.termin} ({row.milestoneName})</span> : row.termin ? <span className="badge" style={{ fontSize: "8.5px", marginRight: "4px" }}>Tahap {row.termin}</span> : null)}
                    {row.description}
                  </div>
                  {row.type === "BOOKING" && showTenor && row.manualExchangeRate ? (
                    <small className="block-muted" style={{ color: "#0284c7", fontWeight: 600 }}>
                      {bTenor?.tenorType === "ACTUAL" ? "Realisasi Aktual & Kurs Berlaku" : `Tenor: ${row.tenorCount || 1} Termin`} · Kurs Acuan: Rp {row.manualExchangeRate.toLocaleString("id-ID")}
                    </small>
                  ) : null}
                  {row.type === "PAYMENT" && isCrossCur && row.originalPaymentCurrency && (
                    <small className="block-muted" style={{ color: (row.originalPaymentAmount || 0) < 0 ? "#be123c" : "#1d4ed8", fontWeight: 600 }}>
                      {(row.originalPaymentAmount || 0) < 0 ? "Potong −" : "Bayar "}{money(Math.abs(row.originalPaymentAmount || 0), row.originalPaymentCurrency)} · Kurs Rp {(row.actualRate || 1).toLocaleString("id-ID")} → {row.currency} Rp {(row.originRate || 1).toLocaleString("id-ID")} {row.percentageOfBill ? `· ${formatPaymentPct(row.percentageOfBill)} tagihan` : ""}
                    </small>
                  )}
                  {row.type === "PAYMENT" && !isCrossCur && (
                    <small className="block-muted">
                      {row.currency !== "IDR" && row.actualRate ? `Bayar @ Kurs Rp ${row.actualRate.toLocaleString("id-ID")} · ` : ""}{row.percentageOfBill ? `${formatPaymentPct(row.percentageOfBill)} dari tagihan ${row.originTotalBill ? money(row.originTotalBill, row.currency) : ""}` : ""}
                    </small>
                  )}
                  {p && transferOf(data, p.id) && (
                    <small className="block-muted">
                      Cash via {remitName(data, transferOf(data, p.id)!.remittanceId)} · {transferBadge(transferOf(data, p.id)!.status).label}
                    </small>
                  )}
                </td>
                <td className="mono">{row.documentNumber}</td>
                <td style={{ fontSize: "10.5px" }}>
                  {row.type === "PAYMENT" ? (
                    <>
                      <div>{row.sourceAccountName || "—"}</div>
                      <small className="block-muted">→ {row.destinationAccountName || "—"}</small>
                    </>
                  ) : (
                    <span style={{ color: "var(--muted)" }}>—</span>
                  )}
                </td>
                <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {row.debitAmount > 0 ? money(row.debitAmount, row.currency) : "—"}
                </td>
                <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {row.creditAmount !== 0 ? (
                    <span style={row.creditAmount < 0 ? { color: "#be123c", fontWeight: 700 } : undefined}>
                      {row.creditAmount < 0 ? "−" : ""}{money(Math.abs(row.creditAmount), row.currency)}
                    </span>
                  ) : "—"}
                </td>
                {showRunBal && (
                  <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
                    <strong>{money(balDisplay, row.currency)}</strong>
                  </td>
                )}
                <td className="right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {row.type === "PAYMENT" ? (
                    tab === "Client" ? (
                      p && isAgentAdminFeeChargePayment(p) ? (
                        <small style={{ color: "#be123c", fontWeight: 700 }}>Potongan Adm</small>
                      ) : (
                        <small className="muted">Utuh</small>
                      )
                    ) : (row.adminFeeBaseIdr || 0) > 0 ? (
                      <>
                        <span style={{ color: "#b45309", fontWeight: 600 }}>{money(row.adminFeeBaseIdr || 0)}</span>
                        <small className="block-muted">{p && isPaymentAdminFeeChargedToAgent(p) ? "Dibebankan ke Agen" : `${row.adminFeeAllocationAccountName || "5910"} · Non-tagihan`}</small>
                        {row.adminFeeNote ? <small className="block-muted" style={{ fontStyle: "italic", color: "#9a3412" }}>{row.adminFeeNote}</small> : null}
                      </>
                    ) : "—"
                  ) : (
                    <span style={{ color: "var(--muted)" }}>—</span>
                  )}
                </td>
                <td>{row.currency}</td>
                {draftTextToggle && (
                  <td style={{ textAlign: "center" }}>
                    {row.type === "BOOKING" && b ? (
                      <button type="button" onClick={() => onOpenDraft?.({ type: "booking", booking: b, party: data.parties.find(pt => pt.id === row.partyId), partyKind: tab === "Client" ? "client" : "vendor", defaultCategory: tab === "Client" ? "request" : "payment_confirmation", reference: b.reference, description: b.description, amount: row.debitAmount, currency: row.currency, balanceDue: balDisplay, date: row.date })} style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 8px", fontSize: "10.5px", fontWeight: 600, borderRadius: "5px", border: "1px solid var(--line-strong)", background: "var(--surface)", color: "var(--navy)", cursor: "pointer" }} title="Buka dialog draft kalimat"><MessageSquareText size={12} /><span>Draft Text</span></button>
                    ) : row.type === "PAYMENT" && p && b ? (
                      <button type="button" onClick={() => onOpenDraft?.({ type: "payment", payment: p, booking: b, party: data.parties.find(pt => pt.id === row.partyId), partyKind: tab === "Client" ? "client" : "vendor", defaultCategory: tab === "Client" ? "receipt_confirmation" : "payment_confirmation", reference: b.reference, description: p.description, amount: p.amount, currency: p.currency, actualRate: p.actualRate, baseAmount: p.baseAmount, date: p.transactionDate, termin: p.termin, paymentMethod: p.method, balanceDue: balDisplay })} style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 8px", fontSize: "10.5px", fontWeight: 600, borderRadius: "5px", border: "1px solid var(--line-strong)", background: "var(--surface)", color: "var(--navy)", cursor: "pointer" }} title="Buka dialog draft kalimat"><MessageSquareText size={12} /><span>Draft Text</span></button>
                    ) : "—"}
                  </td>
                )}
              </tr>
            );
          })}</tbody>
          {stmtComputed.entries.length > 0 && (
            <tfoot>
              {(stmtComputed.summary.totalsByCurrency || []).map((tRow) => (
                <tr key={`sum-${tRow.currency}`}>
                  <td colSpan={6} style={{ textAlign: "right", fontWeight: 700, color: "#002B8F" }}>
                    Subtotal {tRow.currency}:
                  </td>
                  <td className="right font-mono" style={{ fontWeight: 700 }}>{money(tRow.totalDebit, tRow.currency)}</td>
                  <td className="right font-mono" style={{ fontWeight: 700, color: "#059669" }}>{money(tRow.totalCredit, tRow.currency)}</td>
                  {showRunBal && <td className="right font-mono" style={{ fontWeight: 800, color: tRow.netBalance > 0.01 ? "#b45309" : "#059669" }}>{money(tRow.netBalance, tRow.currency)}</td>}
                  <td className="right" style={{ color: "var(--muted)" }}>—</td>
                  <td>{tRow.currency}</td>
                  {draftTextToggle && <td/>}
                </tr>
              ))}
              <tr>
                <td colSpan={showRunBal ? 9 : 8} style={{ textAlign: "right", fontWeight: 800 }}>
                  TOTAL KONSOLIDASI (IDR) &amp; BIAYA ADMIN ({tab.toUpperCase()}):
                </td>
                <td className="right" style={{ fontWeight: 800, color: "#b45309", fontVariantNumeric: "tabular-nums" }}>
                  {(stmtComputed.summary.totalAdminFeeIdr || 0) > 0 ? money(stmtComputed.summary.totalAdminFeeIdr || 0) : "—"}
                </td>
                <td>IDR</td>
                {draftTextToggle && <td/>}
              </tr>
            </tfoot>
          )}
        </table>
        {!stmtComputed.entries.length && <Empty title="No statement entries" detail="No bookings match this selection."/>}
      </div>
      {authBlock}
    </>}
  </div>;
}

function DraftTextModal({
  target,
  profile,
  partyName,
  bookingRef,
  onClose,
}: {
  target: DraftTarget;
  profile?: CompanyProfile;
  partyName: (id: number | null) => string;
  bookingRef: (id: number | null) => string;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<DraftCategory>(target.defaultCategory || "request");
  const [format, setFormat] = useState<DraftFormat>("wa");
  const [customText, setCustomText] = useState("");
  const [customSubject, setCustomSubject] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const draft = generateDraftMessage({ target, category, format, profile });
    setCustomText(draft.body);
    setCustomSubject(draft.subject);
  }, [target, category, format, profile]);

  const resetToDefault = () => {
    const draft = generateDraftMessage({ target, category, format, profile });
    setCustomText(draft.body);
    setCustomSubject(draft.subject);
  };

  const copyToClipboard = async () => {
    try {
      const full = format === "email" ? `Subject: ${customSubject}\n\n${customText}` : customText;
      await navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // fallback
    }
  };

  const pParty = target.party;
  const rawPhone = pParty?.picPhone || pParty?.phone;
  const cleanPhone = cleanPhoneForWa(rawPhone);
  const rawEmail = pParty?.picEmail || pParty?.email;

  const openWhatsApp = () => {
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(customText)}`
      : `https://wa.me/?text=${encodeURIComponent(customText)}`;
    openExternalUrlAndroidSafe(waUrl);
  };

  const openEmail = () => {
    const mailUrl = rawEmail
      ? `mailto:${rawEmail}?subject=${encodeURIComponent(customSubject)}&body=${encodeURIComponent(customText)}`
      : `mailto:?subject=${encodeURIComponent(customSubject)}&body=${encodeURIComponent(customText)}`;
    openExternalUrlAndroidSafe(mailUrl);
  };

  const partyDisplayName = target.party?.name || target.partyNameText || "Semua Pihak";
  const refDisplay = target.reference || (target.booking ? target.booking.reference : "General");
  const amtDisplay = money(target.amount || 0, target.currency || "IDR");

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-wide" role="dialog" aria-modal="true" style={{ maxWidth: "780px" }}>
        <div className="modal-heading" style={{ padding: "16px 20px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={{ width: "36px", height: "36px", borderRadius: "8px", background: "rgba(249,115,22,.16)", color: "var(--orange)", display: "grid", placeItems: "center" }}>
              <MessageSquareText size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: "16px", margin: 0, fontWeight: 750, color: "#FFFFFF" }}>
                Draft Text Transaksi · <span style={{ fontFamily: "monospace", color: "var(--orange-line)" }}>{refDisplay}</span>
              </h2>
              <p style={{ fontSize: "11px", color: "#CBD5E1", margin: "2px 0 0" }}>
                Generator draft pesan WhatsApp / Email resmi tersinkronisasi otomatis dengan detail data transaksi
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: "18px 20px" }}>
          {/* Metadata Snapshot Strip */}
          <div style={{ background: "var(--cream-soft)", borderRadius: "8px", padding: "10px 14px", display: "flex", flexWrap: "wrap", gap: "12px 20px", fontSize: "11px", color: "var(--navy2)", marginBottom: "16px", border: "1px solid var(--line)" }}>
            <div>
              <span style={{ color: "#64748b", fontSize: "10px", display: "block", fontWeight: 700, textTransform: "uppercase" }}>Pihak / Mitra</span>
              <strong>{partyDisplayName}</strong>
            </div>
            {pParty?.picName && (
              <div>
                <span style={{ color: "#64748b", fontSize: "10px", display: "block", fontWeight: 700, textTransform: "uppercase" }}>PIC Kontak</span>
                <span>{pParty.picName} {rawPhone ? `(${rawPhone})` : ""}</span>
              </div>
            )}
            <div>
              <span style={{ color: "#64748b", fontSize: "10px", display: "block", fontWeight: 700, textTransform: "uppercase" }}>Nominal Transaksi</span>
              <strong style={{ color: "#0f766e" }}>{amtDisplay}</strong>
            </div>
            {target.date && (
              <div>
                <span style={{ color: "#64748b", fontSize: "10px", display: "block", fontWeight: 700, textTransform: "uppercase" }}>Tanggal Data</span>
                <span>{dateText(target.date)}</span>
              </div>
            )}
            {target.payment?.number && (
              <div>
                <span style={{ color: "#64748b", fontSize: "10px", display: "block", fontWeight: 700, textTransform: "uppercase" }}>No. Transaksi</span>
                <span style={{ fontFamily: "monospace" }}>{target.payment.number}</span>
              </div>
            )}
          </div>

          {/* 3 Categories Selector */}
          <div style={{ marginBottom: "14px" }}>
            <label style={{ fontSize: "11px", fontWeight: 700, color: "#475569", display: "block", marginBottom: "6px" }}>
              PILIH KATEGORI DRAFT PESAN:
            </label>
            <div className="draft-cat-grid">
              <button
                type="button"
                onClick={() => setCategory("request")}
                style={{
                  padding: "9px 12px",
                  borderRadius: "7px",
                  border: category === "request" ? "2px solid #2563eb" : "1px solid #cbd5e1",
                  background: category === "request" ? "#eff6ff" : "#ffffff",
                  color: category === "request" ? "#1e40af" : "#334155",
                  fontWeight: category === "request" ? 750 : 600,
                  fontSize: "11.5px",
                  cursor: "pointer",
                  textAlign: "center",
                  transition: "all 0.15s ease",
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                  alignItems: "center",
                }}
              >
                <span>📩 Request Pembayaran</span>
                <small style={{ fontSize: "9.5px", color: category === "request" ? "#3b82f6" : "#64748b", fontWeight: 500 }}>
                  Tagihan invoice &amp; nomor rekening
                </small>
              </button>

              <button
                type="button"
                onClick={() => setCategory("payment_confirmation")}
                style={{
                  padding: "9px 12px",
                  borderRadius: "7px",
                  border: category === "payment_confirmation" ? "2px solid #d97706" : "1px solid #cbd5e1",
                  background: category === "payment_confirmation" ? "#fffbeb" : "#ffffff",
                  color: category === "payment_confirmation" ? "#b45309" : "#334155",
                  fontWeight: category === "payment_confirmation" ? 750 : 600,
                  fontSize: "11.5px",
                  cursor: "pointer",
                  textAlign: "center",
                  transition: "all 0.15s ease",
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                  alignItems: "center",
                }}
              >
                <span>💳 Konfirmasi Pembayaran</span>
                <small style={{ fontSize: "9.5px", color: category === "payment_confirmation" ? "#d97706" : "#64748b", fontWeight: 500 }}>
                  Pay out kas ke vendor / supplier
                </small>
              </button>

              <button
                type="button"
                onClick={() => setCategory("receipt_confirmation")}
                style={{
                  padding: "9px 12px",
                  borderRadius: "7px",
                  border: category === "receipt_confirmation" ? "2px solid #059669" : "1px solid #cbd5e1",
                  background: category === "receipt_confirmation" ? "#ecfdf5" : "#ffffff",
                  color: category === "receipt_confirmation" ? "#047857" : "#334155",
                  fontWeight: category === "receipt_confirmation" ? 750 : 600,
                  fontSize: "11.5px",
                  cursor: "pointer",
                  textAlign: "center",
                  transition: "all 0.15s ease",
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                  alignItems: "center",
                }}
              >
                <span>🧾 Konfirmasi Penerimaan</span>
                <small style={{ fontSize: "9.5px", color: category === "receipt_confirmation" ? "#059669" : "#64748b", fontWeight: 500 }}>
                  Tanda terima kas masuk dari client
                </small>
              </button>
            </div>
          </div>

          {/* Format Selector Bar (WhatsApp vs Email) */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", flexWrap: "wrap", gap: "8px" }}>
            <div style={{ display: "flex", background: "#f1f5f9", padding: "3px", borderRadius: "6px", gap: "3px" }}>
              <button
                type="button"
                onClick={() => setFormat("wa")}
                style={{
                  padding: "5px 12px",
                  fontSize: "11px",
                  fontWeight: format === "wa" ? 700 : 500,
                  border: "none",
                  borderRadius: "5px",
                  background: format === "wa" ? "#ffffff" : "transparent",
                  color: format === "wa" ? "#15803d" : "#64748b",
                  cursor: "pointer",
                  boxShadow: format === "wa" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <MessageCircle size={14} />
                <span>Format WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat("email")}
                style={{
                  padding: "5px 12px",
                  fontSize: "11px",
                  fontWeight: format === "email" ? 700 : 500,
                  border: "none",
                  borderRadius: "5px",
                  background: format === "email" ? "#ffffff" : "transparent",
                  color: format === "email" ? "#1e40af" : "#64748b",
                  cursor: "pointer",
                  boxShadow: format === "email" ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <Mail size={14} />
                <span>Format Email Memo</span>
              </button>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                onClick={resetToDefault}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#64748b",
                  fontSize: "10.5px",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
                title="Kembalikan teks ke template standar"
              >
                <RotateCcw size={12} />
                Reset Template
              </button>
            </div>
          </div>

          {/* If Email format, show Subject field */}
          {format === "email" && (
            <div style={{ marginBottom: "10px" }}>
              <label style={{ fontSize: "10.5px", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: "4px" }}>
                Subject / Perihal Email
              </label>
              <input
                type="text"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                style={{
                  width: "100%",
                  border: "1px solid #cbd5e1",
                  borderRadius: "6px",
                  padding: "7px 10px",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#0f172a",
                  outline: "none",
                }}
              />
            </div>
          )}

          {/* Editable Live Textarea */}
          <div style={{ position: "relative" }}>
            <textarea
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              rows={13}
              style={{
                width: "100%",
                padding: "12px 14px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                fontFamily: format === "wa" ? "'Segoe UI', -apple-system, sans-serif" : "'Courier New', Courier, monospace",
                fontSize: "12px",
                lineHeight: "1.6",
                color: "#1e293b",
                background: "#ffffff",
                resize: "vertical",
                outline: "none",
              }}
            />
            <span style={{ position: "absolute", bottom: "10px", right: "12px", fontSize: "10px", color: "#94a3b8", pointerEvents: "none" }}>
              {customText.length} karakter · dapat diedit langsung
            </span>
          </div>

          {/* Action Toolbar Bottom */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "16px", paddingTop: "14px", borderTop: "1px solid #f1f5f9", flexWrap: "wrap", gap: "10px" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={copyToClipboard}
                className="btn btn-primary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  background: copied ? "#059669" : "#FF5A00",
                  borderColor: copied ? "#059669" : "#FF5A00",
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? "✓ Tersalin ke Clipboard!" : "Salin Draft Teks"}</span>
              </button>

              <button
                type="button"
                onClick={openWhatsApp}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "0 14px",
                  height: "36px",
                  borderRadius: "6px",
                  background: "#25d366",
                  color: "#ffffff",
                  border: "none",
                  fontSize: "11px",
                  fontWeight: 700,
                  cursor: "pointer",
                  transition: "opacity 0.15s ease",
                }}
                title={cleanPhone ? `Buka WhatsApp ke ${cleanPhone}` : "Buka WhatsApp Web"}
              >
                <MessageCircle size={15} />
                <span>Buka di WhatsApp {cleanPhone ? `(${cleanPhone})` : ""}</span>
              </button>

              <button
                type="button"
                onClick={openEmail}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "0 14px",
                  height: "36px",
                  borderRadius: "6px",
                  background: "#2563eb",
                  color: "#ffffff",
                  border: "none",
                  fontSize: "11px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
                title={rawEmail ? `Kirim email ke ${rawEmail}` : "Buka email client"}
              >
                <Mail size={15} />
                <span>Buka di Email {rawEmail ? `(${rawEmail})` : ""}</span>
              </button>
            </div>

            <button type="button" className="btn btn-outline" onClick={onClose}>
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

type ChatMsg = { from: "user" | "bot"; text: string };
function renderChat(text: string, keyPrefix: string) {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((seg, j) => {
      if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4) return <strong key={j}>{seg.slice(2, -2)}</strong>;
      if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) return <code key={j} className="chat-code">{seg.slice(1, -1)}</code>;
      return <span key={j}>{seg}</span>;
    });
    return <div key={`${keyPrefix}-${i}`} className="chat-line">{parts.length ? parts : <br />}</div>;
  });
}
function AssistantPage({ onUpdated }: { onUpdated: () => void }) {
  const [messages, setMessages] = useState<ChatMsg[]>([{ from: "bot", text: "👋 **Halo, saya Payment Assistant.**\n\nSaya membantu cek tagihan, mencatat pembayaran client/vendor, approval finance, dan konfirmasi via ASIA.\n\nCoba: `/cek BK-2026-001` atau `/help` untuk panduan." }]);
  const [input, setInput] = useState("");
  const [role, setRole] = useState<"operator" | "finance">("operator");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, sending]);
  const send = async (preset?: string) => {
    const msg = (preset ?? input).trim();
    if (!msg || sending) return;
    setInput(""); setSending(true);
    setMessages(m => [...m, { from: "user", text: msg }]);
    try {
      const r = await apiFetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: msg, role }) });
      const j = await r.json();
      setMessages(m => [...m, { from: "bot", text: j.reply || "❌ Tidak ada respons." }]);
      if (j.updated) onUpdated();
    } catch { setMessages(m => [...m, { from: "bot", text: "❌ Gagal menghubungi assistant. Coba lagi." }]); }
    finally { setSending(false); }
  };
  return <div className="chat-layout">
    <section className="panel chat-panel">
      <div className="chat-topbar">
        <div className="chat-identity"><span className="chat-avatar"><Bot size={18} /></span><div><strong>Payment Assistant</strong><small>Online · IDR & SAR · real-time</small></div></div>
        <div className="segmented role-switch" role="group" aria-label="Chat role"><button type="button" className={role === "operator" ? "selected" : ""} onClick={() => setRole("operator")}>Operator</button><button type="button" className={role === "finance" ? "selected" : ""} onClick={() => setRole("finance")}>Finance</button></div>
      </div>
      <div className="chat-messages" aria-live="polite">
        {messages.map((m, i) => <div key={i} className={`chat-bubble ${m.from}`}>{m.from === "bot" ? renderChat(m.text, `m${i}`) : m.text}</div>)}
        {sending && <div className="chat-bubble bot typing"><span /><span /><span /></div>}
        <div ref={bottomRef} />
      </div>
      <div className="chat-chips">
        {[`/cek BK-2026-001`, `/bayar_client BK-2026-001 `, `/approve BK-2026-001 `, `/bayar_vendor BK-2026-001 `].map(c => <button key={c} onClick={() => { setInput(c); }} type="button">{c.trim()}</button>)}
      </div>
      <form className="chat-input" onSubmit={e => { e.preventDefault(); send(); }}>
        <input value={input} onChange={e => setInput(e.target.value)} placeholder="Ketik perintah… mis. /cek BK-2026-001" aria-label="Chat input" autoComplete="off" />
        <button type="submit" className="btn btn-primary" disabled={sending || !input.trim()}><Send size={15} /> Kirim</button>
      </form>
    </section>
    <aside className="panel chat-help">
      <div className="panel-heading"><div><h2>Command</h2><p>Text chat mode</p></div><span className="panel-icon"><Bot size={18} /></span></div>
      <div className="chat-help-body">
        <div><code>/cek [ID / Nama]</code><small>Cek tagihan & status</small></div>
        <div><code>/bayar_client [ID] [Rp] [T]</code><small>Catat bayar client + picu approval</small></div>
        <div><code>/approve [ID] [T]</code><small>Approval Finance (role Finance)</small></div>
        <div><code>/bayar_vendor [ID] [SAR] [kurs]</code><small>Bayar vendor via ASIA · kurs default 4.650</small></div>
        <div><code>/list</code><small>Daftar booking & status</small></div>
        <div><code>/setting_group</code><small>Full Grup · Charge Seat · HPP Visa Only (USD)</small></div>
      </div>
      <div className="chat-help-foot">Contoh: <button type="button" className="table-link" onClick={() => send("/cek BK-2026-001")}>/cek BK-2026-001</button></div>
    </aside>
  </div>;
}
interface ExportXlsOptions {
  bookingsOverride?: Booking[];
  generalPaymentsOverride?: Payment[];
  dateRangeOverride?: { from: string; to: string } | null;
  showHeader?: boolean;
  showSummary?: boolean;
  showServiceBreakdown?: boolean;
  showBookingTable?: boolean;
  showGeneralCashflow?: boolean;
  showSignature?: boolean;
  showRunningBalance?: boolean;
  showTenorInfo?: boolean;
  signatories?: LedgerSignatories;
}

function exportXls(
  data: Data,
  tab: "Profit & Loss" | "Client" | "Vendor" | "Internal" = "Profit & Loss",
  partyId = "all",
  partyName?: (id: number | null) => string,
  statementFilter?: StatementFilterState,
  customFilename?: string,
  options?: ExportXlsOptions
) {
  const profile = data.settings.companyProfile;
  const address = [profile.address, profile.city, profile.postalCode, profile.country].filter(Boolean).join(", ");
  const contact = [profile.phone && `Tel: ${profile.phone}`, profile.email && `Email: ${profile.email}`, profile.website && `Web: ${profile.website}`].filter(Boolean).join(" · ");
  const bank = [profile.bankName, profile.bankAccountName && `A.N ${profile.bankAccountName}`, profile.bankAccountNumber && `No: ${profile.bankAccountNumber}`].filter(Boolean).join(" - ");
  const signer = `${profile.signerName || "Authorized Signer"}${profile.signerRole ? ` (${profile.signerRole})` : ""}${profile.signatureData ? " - DIGITALLY SIGNED & VERIFIED" : ""}`;

  const includeHeader = options?.showHeader !== false;
  const includeSignature = options?.showSignature !== false;
  const includeSummary = options?.showSummary !== false;
  const includeServiceBreakdown = options?.showServiceBreakdown === true;
  const includeBookingTable = options?.showBookingTable !== false;
  const includeGeneralCashflow = options?.showGeneralCashflow !== false;
  const includeRunningBalance = options?.showRunningBalance ?? statementFilter?.showRunningBalance ?? true;
  const includeTenorInfo = options?.showTenorInfo ?? statementFilter?.showTenorInfo ?? true;

  const metaRows: unknown[][] = [];
  if (includeHeader) {
    metaRows.push(
      ["COMPANY", profile.companyName || "TAMIMA"],
      ["LEGAL ENTITY", profile.legalName || profile.companyName || "TAMIMA"],
      ["ADDRESS", address || "-"],
      ["CONTACT", contact || "-"],
      ["TAX ID / NPWP", profile.taxNumber || "-"],
      ["BANK ACCOUNT", bank || "-"]
    );
  }
  const targetPartyForSig = partyId !== "all" ? data.parties.find((p) => String(p.id) === String(partyId)) || null : null;
  const resolvedExportSignatories: LedgerSignatories =
    options?.signatories ||
    resolveDefaultLedgerSignatories({
      tab,
      party: targetPartyForSig,
      companyProfile: profile,
    });
  if (includeSignature) {
    metaRows.push(
      ["RECEIVED BY", `${resolvedExportSignatories.receivedByName} (${resolvedExportSignatories.receivedByRole})`],
      ["ISSUED BY", `${resolvedExportSignatories.issuedByName} (${resolvedExportSignatories.issuedByRole})`],
      ["APPROVED BY", `${resolvedExportSignatories.approvedByName} (${resolvedExportSignatories.approvedByRole})`],
      ["COMPANY SIGNATURE", resolvedExportSignatories.showSignature ? (profile.signatureData ? "SIGN APPLIED" : "ENABLED (NO ASSET)") : "HIDDEN"],
      ["OFFICIAL STAMP", resolvedExportSignatories.showStamp ? (profile.stampData ? "STAMP APPLIED" : "ENABLED (NO ASSET)") : "HIDDEN"]
    );
  }
  metaRows.push(
    ["STATEMENT / REPORT", tab === "Profit & Loss" ? "Laporan Realisasi Profit & Loss Penjualan (Berdasarkan Data Payment In & Out)" : tab === "Client" ? "Client Statement" : tab === "Vendor" ? "Vendor Statement" : "Internal Financial Report"],
    ["EXPORTED DATE", new Date().toLocaleString("id-ID")],
    []
  );

  const xmlEscape = (value: unknown) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const cellXml = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) {
      return `<Cell><Data ss:Type="Number">${value}</Data></Cell>`;
    }
    const raw = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(raw) && raw !== "-" ? `'${raw}` : raw;
    return `<Cell><Data ss:Type="String">${xmlEscape(safe)}</Data></Cell>`;
  };
  const rowXml = (values: unknown[]) => `<Row>${values.map(cellXml).join("")}</Row>`;

  let headers: string[] = [];
  let rows: unknown[][] = [];
  let sheetName = "Report";

  if (tab === "Profit & Loss") {
    sheetName = "Profit & Loss Penjualan";
    const targetBookings = (options?.bookingsOverride ?? data.bookings).filter(
      (b) => !isBookingCancelled(b) || data.payments.some((p) => p.bookingId === b.id && !isPaymentVoidedOrReversal(p))
    );
    const dr = options?.dateRangeOverride ?? null;

    let totalIn = 0;
    let totalOut = 0;
    const computedBookingRows = targetBookings.map((b) => {
      const ins = data.payments.filter((p) => {
        if (p.bookingId !== b.id || p.direction !== "in" || isPaymentVoidedOrReversal(p) || isAgentAdminFeeChargePayment(p)) return false;
        if (!dr) return true;
        return p.transactionDate >= dr.from && p.transactionDate <= dr.to;
      });
      const outs = data.payments.filter((p) => {
        if (p.bookingId !== b.id || p.direction !== "out" || isPaymentVoidedOrReversal(p)) return false;
        if (!dr) return true;
        return p.transactionDate >= dr.from && p.transactionDate <= dr.to;
      });
      const inProg = computeBookingSideProgress(b, data.payments, "in");
      const outProg = computeBookingSideProgress(b, data.payments, "out");
      const payInIDR = ins.reduce((s, p) => s + num(p.baseAmount), 0);
      const payOutIDR = outs.reduce((s, p) => s + num(p.baseAmount), 0);
      const admOutIDR = outs.reduce((s, p) => s + Math.max(0, computePaymentAdminFeeBaseIdr(p)), 0);
      const netProfitIDR = payInIDR - payOutIDR;
      const marginPct = payInIDR > 0 ? (netProfitIDR / payInIDR) * 100 : (payOutIDR > 0 ? -100 : 0);
      const cName = partyName ? partyName(b.clientId) : String(b.clientId || "—");
      const vName = partyName ? partyName(b.vendorId) : String(b.vendorId || "—");
      const statusLabel = payInIDR === 0 && payOutIDR === 0 ? "Belum Ada Kas" : netProfitIDR > 0 ? "Surplus Profit" : netProfitIDR < 0 ? "Defisit Loss" : "Impas (Break-even)";

      totalIn += payInIDR;
      totalOut += payOutIDR;

      return {
        b,
        inProg,
        outProg,
        cName,
        vName,
        payInIDR,
        payOutIDR,
        admOutIDR,
        netProfitIDR,
        marginPct,
        statusLabel,
        inCount: ins.length,
        outCount: outs.length,
        ins,
        outs,
      };
    });

    const totalProfit = totalIn - totalOut;
    const blendedMargin = totalIn > 0 ? (totalProfit / totalIn) * 100 : 0;
    const totalBookingAdmOut = computedBookingRows.reduce((s, r) => s + r.admOutIDR, 0);

    if (includeBookingTable) {
      headers = [
        "Reference",
        "Tanggal Booking",
        "Layanan",
        "Deskripsi",
        "Client / Agent",
        "Vendor / Supplier",
        "Target Jual Kontrak",
        "Sisa Piutang Agent (Asal)",
        "Cur Jual",
        "Target HPP Kontrak",
        "Sisa Hutang Vendor (Asal)",
        "Cur HPP",
        "Realized Pay In (IDR)",
        "Realized Pay Out (IDR)",
        "Biaya Admin Pay Out (IDR)",
        "Net Realized Profit (IDR)",
        "Margin (%)",
        "Status Kas",
        "Jumlah Pay In",
        "Jumlah Pay Out",
      ];

      rows = computedBookingRows.map((item) => [
        item.b.reference,
        item.b.invoiceDate,
        getServiceDisplayLabel(item.b.service),
        item.b.description,
        item.cName,
        item.vName,
        item.inProg.totalBill,
        item.inProg.remainingOriginal,
        item.inProg.originCurrency,
        item.outProg.totalBill,
        item.outProg.remainingOriginal,
        item.outProg.originCurrency,
        item.payInIDR,
        item.payOutIDR,
        item.admOutIDR,
        item.netProfitIDR,
        item.marginPct.toFixed(2) + "%",
        item.statusLabel,
        item.inCount,
        item.outCount,
      ]);

      if (includeSummary) {
        const pnlOrigByCur = new Map<string, { sell: number; ar: number; hpp: number; ap: number }>();
        computedBookingRows.forEach((item) => {
          const cs = item.inProg.originCurrency;
          const sSlot = pnlOrigByCur.get(cs) || { sell: 0, ar: 0, hpp: 0, ap: 0 };
          sSlot.sell += item.inProg.totalBill;
          sSlot.ar += item.inProg.remainingOriginal;
          pnlOrigByCur.set(cs, sSlot);

          const ch = item.outProg.originCurrency;
          const hSlot = pnlOrigByCur.get(ch) || { sell: 0, ar: 0, hpp: 0, ap: 0 };
          hSlot.hpp += item.outProg.totalBill;
          hSlot.ap += item.outProg.remainingOriginal;
          pnlOrigByCur.set(ch, hSlot);
        });
        rows.push([]);
        Array.from(pnlOrigByCur.entries()).forEach(([cur, agg]) => {
          rows.push([
            `REKAP KONTRAK ASAL (${cur})`,
            "",
            "",
            "",
            "",
            "",
            Math.round(agg.sell * 100) / 100,
            Math.round(agg.ar * 100) / 100,
            cur,
            Math.round(agg.hpp * 100) / 100,
            Math.round(agg.ap * 100) / 100,
            cur,
            "",
            "",
            "",
            "",
            "",
            `Saldo Asal (${cur})`,
            "",
            "",
          ]);
        });
        rows.push([
          "GRAND TOTAL PENJUALAN (IDR)",
          "",
          "",
          "",
          "",
          "",
          "",
          "",
          "",
          "",
          "",
          "",
          totalIn,
          totalOut,
          totalBookingAdmOut,
          totalProfit,
          blendedMargin.toFixed(2) + "%",
          totalProfit >= 0 ? "NET PROFIT SURPLUS" : "NET DEFISIT",
          "",
          "",
        ]);
      }
    } else {
      headers = ["Ringkasan Profit & Loss", "Nilai"];
      if (includeSummary) {
        rows.push(
          ["Jumlah Booking Dianalisis", computedBookingRows.length],
          ["Realized Pay In (IDR)", totalIn],
          ["Realized Pay Out (IDR)", totalOut],
          ["Total Biaya Admin Pay Out (IDR)", totalBookingAdmOut],
          ["Net Realized Profit (IDR)", totalProfit],
          ["Profit Margin (%)", blendedMargin.toFixed(2) + "%"]
        );
      }
    }

    const bookingPaymentHistoryRows: unknown[][] = [];
    for (const item of computedBookingRows) {
      for (const p of [...item.ins, ...item.outs].sort((a, b) => (a.transactionDate || "").localeCompare(b.transactionDate || ""))) {
        bookingPaymentHistoryRows.push([
          p.transactionDate,
          item.b.reference,
          p.number,
          p.direction === "in" ? "Pay In" : "Pay Out",
          partyName ? partyName(p.partyId) : String(p.partyId || "—"),
          p.description || "",
          p.currency,
          num(p.amount),
          num(p.actualRate || 1),
          p.direction === "in" ? num(p.baseAmount) : -num(p.baseAmount),
          p.direction === "out" ? computePaymentAdminFeeBaseIdr(p) : 0,
        ]);
      }
    }
    if (bookingPaymentHistoryRows.length > 0) {
      rows.push([]);
      rows.push(["--- RIWAYAT PAYMENT IN & OUT (BERDASARKAN INVOICE BOOKING) ---"]);
      rows.push(["Tanggal", "Booking Ref", "No. Pembayaran", "Tipe", "Pihak", "Keterangan", "Mata Uang", "Nominal Asli", "Kurs", "Base IDR (+/-)", "Biaya Admin (IDR)"]);
      bookingPaymentHistoryRows.forEach((pr) => rows.push(pr));
    }

    if (includeServiceBreakdown) {
      const svcMap = new Map<string, { count: number; payIn: number; payOut: number; profit: number }>();
      for (const item of computedBookingRows) {
        const key = getServiceDisplayLabel(item.b.service);
        const cur = svcMap.get(key) || { count: 0, payIn: 0, payOut: 0, profit: 0 };
        cur.count += 1;
        cur.payIn += item.payInIDR;
        cur.payOut += item.payOutIDR;
        cur.profit += item.netProfitIDR;
        svcMap.set(key, cur);
      }
      if (svcMap.size > 0) {
        rows.push([]);
        rows.push(["--- BREAKDOWN PER LAYANAN ---"]);
        rows.push(["Layanan", "Jumlah Booking", "Realized Pay In (IDR)", "Realized Pay Out (IDR)", "Net Profit (IDR)", "Margin (%)"]);
        for (const [svc, agg] of svcMap.entries()) {
          const mPct = agg.payIn > 0 ? (agg.profit / agg.payIn) * 100 : 0;
          rows.push([svc, agg.count, agg.payIn, agg.payOut, agg.profit, mPct.toFixed(2) + "%"]);
        }
      }
    }

    const generalPayments = options?.generalPaymentsOverride ?? data.payments.filter((p) => {
      if (p.bookingId || isPaymentVoidedOrReversal(p)) return false;
      if (!dr) return true;
      return p.transactionDate >= dr.from && p.transactionDate <= dr.to;
    });
    const txAdminFeePayments = data.payments.filter((p) => {
      if (p.direction !== "out") return false;
      if (isPaymentVoidedOrReversal(p) || isRemittanceAdminFeePayment(p)) return false;
      if (computePaymentAdminFeeBaseIdr(p) <= 0) return false;
      if (!dr) return true;
      return p.transactionDate >= dr.from && p.transactionDate <= dr.to;
    });
    if (includeGeneralCashflow && (generalPayments.length > 0 || txAdminFeePayments.length > 0)) {
      rows.push([]);
      rows.push(["--- KAS OPERASIONAL UMUM & ALOKASI BIAYA ADMIN PAY OUT ---"]);
      rows.push(["Tanggal", "Nomor Transaksi", "Akun Penerima / Pihak", "Sumber Dana", "Akun Tujuan", "Keterangan", "Tipe", "Mata Uang", "Nominal Asli", "Kurs", "Base IDR"]);
      let genIn = 0;
      let genOut = 0;
      let txAdminOut = 0;
      generalPayments.forEach((p) => {
        const pParty = partyName ? partyName(p.partyId) : String(p.partyId);
        const base = num(p.baseAmount);
        const isAdmSlip = isRemittanceAdminFeePayment(p);
        const admNote = extractPaymentAdminFeeNote(p.notes);
        if (p.direction === "in") genIn += base;
        else genOut += base;
        rows.push([
          p.transactionDate,
          p.number,
          pParty,
          resolvePaymentSourceLabel(p, data.parties, data.accounts),
          resolvePaymentDestinationLabel(p, data.parties, data.accounts),
          admNote ? `${p.description} [Note Adm: ${admNote}]` : p.description,
          isAdmSlip ? "Biaya Admin" : p.direction === "in" ? "Kas Masuk" : "Kas Keluar",
          p.currency,
          p.amount,
          p.actualRate,
          (p.direction === "in" ? "+" : "-") + base,
        ]);
      });
      txAdminFeePayments.forEach((p) => {
        const admBase = computePaymentAdminFeeBaseIdr(p);
        const isChargedAgent = isPaymentAdminFeeChargedToAgent(p);
        const admAcc = !isChargedAgent ? (data.accounts.find((a) => a.id === p.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts)) : null;
        const pParty = partyName ? partyName(p.partyId) : String(p.partyId);
        txAdminOut += admBase;
        rows.push([
          p.transactionDate,
          p.number,
          isChargedAgent ? "Dibebankan ke Agen (CADM)" : admAcc ? `${admAcc.code} · ${admAcc.name}` : "5910 · Biaya Admin",
          resolvePaymentSourceLabel(p, data.parties, data.accounts),
          resolvePaymentDestinationLabel(p, data.parties, data.accounts),
          `Biaya Admin Pay Out (${pParty})`,
          "Biaya Admin Pay Out (Non-Tagihan)",
          p.adminFeeCurrency || "IDR",
          num(p.adminFee || admBase),
          num(p.adminFeeRate || 1),
          "-" + admBase,
        ]);
      });
      if (includeSummary) {
        if (generalPayments.length > 0) {
          rows.push(["TOTAL KAS UMUM", "", "", "", "", "", "", "", "", "Net Operasional", genIn - genOut]);
        }
        rows.push(["TOTAL BIAYA ADMIN (IDR)", "", "", "", "", "", "", "", "", "Total Biaya Admin Pay Out", -txAdminOut]);
        rows.push(["TOTAL KAS BERSIH PERUSAHAAN (Penjualan + Umum - Biaya Admin)", "", "", "", "", "", "", "", "", "Net Total", totalProfit + (genIn - genOut) - txAdminOut]);
      }
    } else if (includeSummary) {
      rows.push([]);
      rows.push(["TOTAL BIAYA ADMIN (IDR)", "", "", "", "", "", "", "", "", "Total Biaya Admin Pay Out", totalBookingAdmOut]);
    }
  } else if (tab === "Client" || tab === "Vendor") {
    const stmtAudience: DocumentAudience = tab === "Client" ? "AGENT" : "VENDOR";
    sheetName = `${tab} Statement`;
    headers = [
      "Date",
      tab === "Client" ? "Client" : "Vendor",
      "Booking / Reference",
      "Description / Service",
      ...(includeTenorInfo ? ["Tenor / Kurs Acuan"] : []),
      "Invoice / Transaction",
      "Metode",
      "Nominal Tertagih (Asal)",
      tab === "Client" ? "Debit" : "Invoice",
      tab === "Client" ? "Credit / Payment" : "Pay Out",
      "Mata Uang Bayar",
      "Nominal Bayar",
      "Kurs Transaksi",
      ...(includeRunningBalance ? ["Balance (Asal)"] : []),
      "Currency Asal",
    ];
    const computed = computeStatementData({
      bookings: data.bookings,
      payments: data.payments,
      parties: data.parties,
      accounts: data.accounts,
      feeLedger: data.feeLedger || [],
      journalEntries: data.journalEntries || [],
      filters: statementFilter
        ? { ...statementFilter, tab, partyId, showRunningBalance: includeRunningBalance, showTenorInfo: includeTenorInfo }
        : {
            tab,
            partyId,
            serviceKey: "ALL",
            bookingId: "all",
            paymentStatus: "ALL",
            datePreset: "ALL",
            dateFrom: today(),
            dateTo: today(),
            transactionKind: "ALL",
            showRunningBalance: includeRunningBalance,
            showTenorInfo: includeTenorInfo,
          },
    });
    rows = computed.entries.map((row) => {
      const safeMilestone = sanitizeStatementMilestone(row.milestoneName, stmtAudience);
      const tenorText = [
        row.tenorCount ? `${row.tenorCount}x Tenor` : row.termin ? `Termin ${row.termin}${safeMilestone ? ` (${safeMilestone})` : ""}` : "",
        row.manualExchangeRate ? `Kurs Rp ${row.manualExchangeRate.toLocaleString("id-ID")}` : "",
      ].filter(Boolean).join(" · ");
      const safeDocNum = sanitizeExternalDocumentNumber(row.documentNumber, row.bookingRef, row.type, stmtAudience);
      const safeDesc = formatStatementDescription(row, stmtAudience);
      const safeMethod = row.type === "PAYMENT" ? sanitizeExternalPaymentMethod(row.method, stmtAudience) : "—";
      return [
        row.date,
        row.partyName || (partyName ? partyName(row.partyId) : "—"),
        row.bookingRef,
        safeDesc || "—",
        ...(includeTenorInfo ? [tenorText || "—"] : []),
        safeDocNum || "—",
        safeMethod,
        row.originTotalBill ?? "",
        row.debitAmount > 0 ? row.debitAmount : "—",
        row.creditAmount !== 0 ? row.creditAmount : "—",
        row.originalPaymentCurrency || row.currency,
        row.originalPaymentAmount ?? (row.creditAmount !== 0 ? row.creditAmount : "—"),
        row.actualRate ?? "—",
        ...(includeRunningBalance ? [Math.max(0, row.originRemainingAfter ?? row.runningBalance)] : []),
        row.currency,
      ];
    });
    if (includeSummary) {
      rows.push([]);
      (computed.summary.totalsByCurrency || []).forEach((tRow) => {
        rows.push([
          `RINGKASAN ${tRow.currency}`,
          `${computed.summary.bookingCount} Booking`,
          `${computed.summary.paymentCount} Payment`,
          `Total Statement Mata Uang Asal (${tRow.currency})`,
          ...(includeTenorInfo ? [""] : []),
          "",
          "",
          tRow.totalDebit,
          tRow.totalDebit,
          tRow.totalCredit,
          tRow.currency,
          tRow.totalCredit,
          "",
          ...(includeRunningBalance ? [tRow.netBalance] : []),
          tRow.currency,
        ]);
      });
      (computed.summary.cashFlowByCurrency || []).forEach((cfRow) => {
        rows.push([
          `ARUS KAS BAYAR ${cfRow.currency}`,
          `${cfRow.transactionCount} Tx`,
          "",
          `Aktual Kas ${tab === "Client" ? "Masuk" : "Keluar"} (${cfRow.currency})`,
          ...(includeTenorInfo ? [""] : []),
          "",
          "",
          "",
          "",
          "",
          cfRow.currency,
          tab === "Client" ? cfRow.cashIn : cfRow.cashOut,
          "",
          ...(includeRunningBalance ? [""] : []),
          cfRow.currency,
        ]);
      });
      rows.push([
        "RINGKASAN KONSOLIDASI (IDR)",
        `${computed.summary.bookingCount} Booking`,
        `${computed.summary.paymentCount} Payment`,
        "",
        ...(includeTenorInfo ? [""] : []),
        "",
        "",
        "",
        computed.summary.totalDebitIdr ?? computed.summary.totalDebit,
        computed.summary.totalCreditIdr ?? computed.summary.totalCredit,
        "IDR",
        "",
        "",
        ...(includeRunningBalance ? [computed.summary.netBalanceIdr ?? computed.summary.netBalance] : []),
        "IDR",
      ]);
    }
  } else {
    sheetName = "Internal Report";
    headers = [
      "Date",
      "Transaction",
      "Type",
      ...(includeTenorInfo ? ["Termin"] : []),
      "Approval",
      "Party",
      "Booking",
      "Service",
      "Description",
      "Sumber Dana",
      "Akun Tujuan",
      "Currency",
      "Amount",
      "Actual Rate",
      "Base IDR",
      "Biaya Admin (IDR)",
      "Akun Penerima Biaya Admin",
      "Account",
      "Selling (Cur Jual)",
      "HPP (Cur HPP)",
      "Profit (Same Cur)",
      "Sisa Piutang Agent",
      "Sisa Hutang Vendor",
      "Payment Status",
    ];
    const computedInternal = computeStatementData({
      bookings: data.bookings,
      payments: data.payments,
      parties: data.parties,
      accounts: data.accounts,
      feeLedger: data.feeLedger || [],
      journalEntries: data.journalEntries || [],
      filters: statementFilter
        ? { ...statementFilter, tab: "Internal", partyId, showRunningBalance: includeRunningBalance, showTenorInfo: includeTenorInfo }
        : {
            tab: "Internal",
            partyId,
            serviceKey: "ALL",
            bookingId: "all",
            paymentStatus: "ALL",
            datePreset: "ALL",
            dateFrom: today(),
            dateTo: today(),
            transactionKind: "ALL",
            showRunningBalance: includeRunningBalance,
            showTenorInfo: includeTenorInfo,
          },
    });
    const effPayments = statementFilter
      ? computedInternal.filteredPayments
      : data.payments.filter((p) => !isPaymentVoidedOrReversal(p));
    let totalInternalExportAdm = 0;
    const bookingRowsForInternal: unknown[][] = computedInternal.filteredBookings.map((b) => {
      const inProg = computeBookingSideProgress(b, data.payments, "in");
      const outProg = computeBookingSideProgress(b, data.payments, "out");
      return [
        b.invoiceDate,
        `INV-${b.reference}`,
        "Invoice Booking",
        ...(includeTenorInfo ? [""] : []),
        b.status || "Confirmed",
        data.parties.find((x) => x.id === b.clientId)?.name || "Client",
        b.reference,
        b.service || "",
        b.description || `Invoice Booking ${b.reference}`,
        "Client / Agent",
        data.parties.find((x) => x.id === b.vendorId)?.name || "Vendor",
        inProg.originCurrency,
        inProg.totalBill,
        "",
        "",
        0,
        "",
        "",
        `${inProg.totalBill} ${sellCur(b)}`,
        `${outProg.totalBill} ${costCur(b)}`,
        sellCur(b) === costCur(b) ? num(b.sell) - num(b.hpp) : "Multi-Cur (lihat IDR)",
        inProg.remainingOriginal,
        outProg.remainingOriginal,
        inProg.status,
      ];
    });
    rows = [
      ...bookingRowsForInternal,
      ...effPayments.map((p) => {
      const b = data.bookings.find((x) => x.id === p.bookingId);
      const inProg = b ? computeBookingSideProgress(b, data.payments, "in") : null;
      const outProg = b ? computeBookingSideProgress(b, data.payments, "out") : null;
      const admIdr = p.direction === "out" ? computePaymentAdminFeeBaseIdr(p) : 0;
      totalInternalExportAdm += Math.max(0, admIdr);
      const admAcc = data.accounts.find((a) => a.id === p.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts);
      return [
        p.transactionDate,
        p.number,
        p.direction === "in" ? "Pay In" : "Pay Out",
        ...(includeTenorInfo ? [p.termin ?? ""] : []),
        p.approvalStatus || "",
        data.parties.find((x) => x.id === p.partyId)?.name || "",
        b?.reference || "",
        b?.service || "",
        p.description,
        resolvePaymentSourceLabel(p, data.parties, data.accounts),
        resolvePaymentDestinationLabel(p, data.parties, data.accounts),
        p.currency,
        p.amount,
        p.actualRate,
        p.baseAmount,
        admIdr,
        admIdr !== 0 && admAcc ? `${admAcc.code} · ${admAcc.name}` : "",
        data.accounts.find((x) => x.id === p.accountId)?.name || "",
        b ? `${inProg?.totalBill ?? b.sell} ${sellCur(b)}` : "",
        b ? `${outProg?.totalBill ?? b.hpp} ${costCur(b)}` : "",
        b ? (sellCur(b) === costCur(b) ? num(b.sell) - num(b.hpp) : "Multi-Cur (lihat IDR)") : "",
        inProg ? inProg.remainingOriginal : "",
        outProg ? outProg.remainingOriginal : "",
        inProg ? inProg.status : "General",
      ];
    }),
    ];
    if (includeSummary) {
      rows.push([]);
      (computedInternal.summary.internalTotalsByCurrency || []).forEach((rowCur) => {
        rows.push([
          `RINGKASAN ${rowCur.currency}`,
          "",
          "Multi-Kurs Booking",
          ...(includeTenorInfo ? [""] : []),
          "",
          "",
          `${computedInternal.summary.bookingCount} Booking`,
          "",
          `Total per Mata Uang Asal (${rowCur.currency})`,
          "",
          "",
          rowCur.currency,
          Math.round((rowCur.cashIn - rowCur.cashOut) * 100) / 100,
          "",
          "",
          rowCur.currency === "IDR" ? totalInternalExportAdm : "",
          "",
          "",
          rowCur.sell,
          rowCur.hpp,
          rowCur.grossProfit,
          rowCur.receivable,
          rowCur.payable,
          "SUMMARY",
        ]);
      });
      rows.push([
        "TOTAL BIAYA ADMIN (IDR)",
        "",
        "Pay Out Only",
        ...(includeTenorInfo ? [""] : []),
        "",
        "",
        "",
        "",
        "Total Biaya Admin Pay Out",
        "",
        "",
        "IDR",
        "",
        "",
        "",
        totalInternalExportAdm,
        "Non-Tagihan Invoice",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
    }
  }

  if (includeSignature) {
    rows.push(
      [],
      ["--- PENGESAHAN & OTORISASI DOKUMEN ---"],
      ["RECEIVED BY", "ISSUED BY", "APPROVED BY"],
      [resolvedExportSignatories.receivedByName, resolvedExportSignatories.issuedByName, resolvedExportSignatories.approvedByName],
      [resolvedExportSignatories.receivedByRole, resolvedExportSignatories.issuedByRole, resolvedExportSignatories.approvedByRole],
      [
        "",
        "",
        [
          resolvedExportSignatories.showSignature ? (profile.signatureData ? "SIGN: APPLIED" : "SIGN: ENABLED") : "SIGN: HIDDEN",
          resolvedExportSignatories.showStamp ? (profile.stampData ? "STAMP: APPLIED" : "STAMP: ENABLED") : "STAMP: HIDDEN",
        ].join(" | "),
      ]
    );
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${sheetName}"><Table>${metaRows.map(rowXml).join("")}${rowXml(headers)}${rows.map(rowXml).join("")}</Table></Worksheet></Workbook>`;
  const url = URL.createObjectURL(new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  const fileNameSlug = tab === "Profit & Loss" ? "profit-loss" : tab.toLowerCase();
  const safeCustom = (customFilename || "").trim().replace(/\.xls$/i, "").replace(/[^\w\-(). ]+/g, "_");
  a.download = safeCustom ? `${safeCustom}.xls` : `TAMIMA-${fileNameSlug}-report.xls`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
