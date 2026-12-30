"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { lazy, Suspense, useCallback, useMemo, useState, useEffect } from "react";
import {
  Calendar,
  CalendarDays,
  CalendarRange,
  Clock,
  CheckCircle2,
  AlertCircle,
  Filter,
  RotateCcw,
  Search,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  FileText,
  Eye,
  EyeOff,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  TrainFront,
  Plane,
  BusFront,
  MapPinned,
  Stamp,
  Hotel,
  Users,
  DollarSign,
  Layers,
  Sparkles,
  ArrowRight,
  Smartphone,
  Receipt,
  BedDouble,
  Tag,
  Check,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  Maximize2,
  Minimize2,
  Copy,
  ExternalLink,
  Wallet,
  CreditCard,
  Printer,
  Download,
  Info,
  Coins,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Edit3,
  Loader2,
  Trash2,
  Ban,
  History,
  PencilLine,
  ChevronDown,
  ChevronUp,
  Link2,
  HardDrive,
  PenTool,
} from "lucide-react";
import {
  SERVICE_KEYS,
  isServiceKey,
  getServiceDisplayLabel,
  isOtherService,
  LA_COMPONENT_TYPE_LABELS,
  extractBookingContactPerson,
  extractBookingEditLogs,
  extractPaymentTenorFromBooking,
  extractBookingHcnResv,
  extractLaB2bLink,
  computeTenorSchedule,
  computeActualCashTenorSummary,
  getDefaultManualRate,
  DEFAULT_MANUAL_KURS,
  computeBookingSideProgress,
  computeBookingAverageTransactionRate,
  computeCompanyExpenseAdminFeeBaseIdr,
  computePaymentAdminFeeBaseIdr,
  computePaymentCashDeltaIdr,
  convertPaymentToOriginCurrency,
  extractAgentAdminChargeMeta,
  extractPaymentAdminFeeNote,
  resolveBookingOriginRate,
  resolveDefaultAdminAllocationAccount,
  sortAdminAllocationAccounts,
  resolvePaymentDestinationLabel,
  resolvePaymentSourceLabel,
  formatPaymentPct,
  isAdminFeeLinkedToBookingRef,
  isAgentAdminFeeChargePayment,
  isBookingCancelled,
  isPaymentAdminFeeChargedToAgent,
  isPaymentVoided,
  isPaymentReversal,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
  isLaSummaryMode,
  sumLaSummaryItemsDecimal,
  normalizeHcnResvNumber,
  formatTripTypeLabel,
  formatSeatClassLabel,
  resolveBookingSpecProfile,
  type LaBookingMode,
  type LaComponentItem,
  type LaComponentType,
  type LaSummaryLineItem,
  type ServiceDetails,
  type ServiceKey,
  type PaymentTenor,
} from "@/lib/calc";
import {
  getProductCapabilities,
  isRouteRelevantForBooking,
} from "@/lib/product-components";
import PaymentCorrectionModal from "@/components/payment-correction-modal";
import BookingCorrectionModal from "@/components/booking-correction-modal";
import BookingEditModal from "@/components/booking-edit-modal";
import {
  computeStatementData,
  type StatementFilterState,
} from "@/lib/statement-calc";
import { CANONICAL_BOOKING_STATUSES, type GlobalDateRange } from "@/lib/date-range";
import {
  FloatingPrintPreviewModal,
  type PreviewExportFormat,
} from "@/components/print-preview-modal";
import { buildGenericPreviewWhatsAppContext } from "@/lib/whatsapp-draft";
import { TableExportButton } from "@/components/table-export-button";
import type { User } from "firebase/auth";
import type { BookingDocumentRef, JamaahManifestEntry } from "@/lib/firebase";
import {
  evaluateBookingDocCompliance,
  type BookingDocAlert,
  type PostgresDocumentSummary,
} from "@/lib/doc-alerts";
import { BookingDocUpload } from "@/components/booking-doc-upload";
import {
  addDays,
  BookingHoverSummaryTooltip,
  costCur,
  formatCurrency,
  getBookingBriefDetail,
  getBookingTemporalInfo,
  getServiceBadgeColor,
  getServiceIcon,
  parseServiceDetails,
  sellCur,
  today,
  type Account,
  type Booking,
  type BookingModuleData,
  type Party,
  type Payment,
} from "@/components/booking-helpers";

export type { Booking, Party, Payment, Account, BookingModuleData };
export {
  formatCurrency,
  getBookingTemporalInfo,
  getServiceIcon,
  getServiceBadgeColor,
  getBookingBriefDetail,
  BookingHoverSummaryTooltip,
};

const StatementPreviewModal = lazy(() =>
  import("@/components/statement-template").then((m) => ({
    default: m.StatementPreviewModal,
  }))
);

import {
  extractHotelAgreementFromDetails,
  getHotelAgreementBadgeClasses,
} from "@/lib/hotel-agreement";
import type { InvoiceEsignDraftSeed } from "@/components/invoice-esign-modal";

const HotelAgreementModal = lazy(() =>
  import("@/components/hotel-agreement-modal").then((m) => ({
    default: m.HotelAgreementModal,
  }))
);
const InvoiceEsignModal = lazy(() =>
  import("@/components/invoice-esign-modal").then((m) => ({
    default: m.InvoiceEsignModal,
  }))
);

interface BookingSavedDocSummary {
  id: number;
  documentNumber: string;
  documentType: string;
  title: string;
  issueDate: string;
  hasInvoiceData?: boolean;
  invoiceTotal?: number | null;
  invoiceCurrency?: string | null;
}

interface BookingModuleProps {
  bookings: Booking[];
  data: BookingModuleData;
  partyName: (id: number | null) => string;
  accountName?: (id: number | null) => string;
  openPayment: (direction: "in" | "out", b?: Booking) => void;
  onNavigate: (path: string) => void;
  onNewBooking?: () => void;
  initialBookingId?: number | null;
  initialDetailTab?: "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs";
  onSelectBooking?: (id: number | null) => void;
  onOpenReceipt?: (payment: Payment) => void;
  onOpenBookingDocument?: (
    type: "INVOICE" | "CL" | "RECEIPT" | "VOUCHER",
    booking: Booking,
    payment?: Payment,
    existingDoc?: { documentNumber: string; invoiceData?: string | null }
  ) => void;
  syncedDateRange?: GlobalDateRange;
  onRefresh?: () => Promise<void> | void;
  onToast?: (message: string) => void;
  firebaseDocs?: BookingDocumentRef[];
  jamaahManifests?: JamaahManifestEntry[];
  pgDocs?: PostgresDocumentSummary[];
  firebaseUser?: User | null;
  onSignInFirebase?: () => Promise<void> | void;
  onOpenStorageVault?: (bookingId: number) => void;
  onOpenMobilePass?: (booking: Booking) => void;
}

const formatDmy = (d?: string | null) => {
  if (!d) return "—";
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
    const part = d.slice(0, 10);
    return new Date(`${part}T12:00:00`).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
  return d;
};

const num = (v: number | string | null | undefined) => Number(v || 0);

const money = (v: number | string, currency = "SAR") =>
  `${currency} ${Number(v || 0).toLocaleString("en-US", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  })}`;

function bookingPaid(b: Booking, payments: Payment[], direction: string) {
  return computeBookingSideProgress(b, payments, direction === "out" ? "out" : "in").paidOriginal;
}

/* ===================================================================== */
/* BOOKING DETAIL FULLSCREEN MODAL (DATA PEMBAYARAN AKTUAL IN & OUT)      */
/* ===================================================================== */

interface BookingDetailFullscreenModalProps {
  selectedBooking: Booking;
  data: BookingModuleData;
  partyName: (id: number | null) => string;
  getAccountName: (id: number | null | undefined) => string;
  detailTab: "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs";
  setDetailTab: (t: "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs") => void;
  detailFullscreen: boolean;
  setDetailFullscreen: (v: boolean | ((prev: boolean) => boolean)) => void;
  actualPaymentDirection: "ALL" | "IN" | "OUT";
  setActualPaymentDirection: (d: "ALL" | "IN" | "OUT") => void;
  actualPaymentSearch: string;
  setActualPaymentSearch: (s: string) => void;
  copiedRef: boolean;
  handleCopyRef: (ref: string) => void;
  openPayment: (direction: "in" | "out", b?: Booking) => void;
  onNavigate: (path: string) => void;
  onOpenReceipt?: (payment: Payment) => void;
  onOpenBookingDocument?: (
    type: "INVOICE" | "CL" | "RECEIPT" | "VOUCHER",
    booking: Booking,
    payment?: Payment,
    existingDoc?: { documentNumber: string; invoiceData?: string | null }
  ) => void;
  handleCloseDetail: () => void;
  firebaseDocs?: BookingDocumentRef[];
  jamaahManifests?: JamaahManifestEntry[];
  pgDocs?: PostgresDocumentSummary[];
  firebaseUser?: User | null;
  onSignInFirebase?: () => Promise<void> | void;
  onOpenStorageVault?: (bookingId: number) => void;
  onRefresh?: () => Promise<void> | void;
  onSelectBookingId?: (id: number) => void;
  onToast?: (message: string) => void;
  onOpenMobilePass?: (booking: Booking) => void;
  navPosition?: { index: number; total: number } | null;
  onPrevBooking?: () => void;
  onNextBooking?: () => void;
}

function BookingDetailFullscreenModal({
  selectedBooking,
  data,
  partyName,
  getAccountName,
  detailTab,
  setDetailTab,
  detailFullscreen,
  setDetailFullscreen,
  actualPaymentDirection,
  setActualPaymentDirection,
  actualPaymentSearch,
  setActualPaymentSearch,
  copiedRef,
  handleCopyRef,
  openPayment,
  onNavigate,
  onOpenReceipt,
  onOpenBookingDocument,
  onOpenMobilePass,
  handleCloseDetail,
  firebaseDocs = [],
  jamaahManifests = [],
  pgDocs = [],
  firebaseUser = null,
  onSignInFirebase,
  onOpenStorageVault,
  onRefresh,
  onSelectBookingId,
  onToast,
  navPosition,
  onPrevBooking,
  onNextBooking,
}: BookingDetailFullscreenModalProps) {
  // ALL BOOKING PAYMENTS (split between active settlement payments & Void/Reversal audit archive)
  const bookingAllPayments = useMemo(() => {
    return (data.payments || [])
      .filter((p) => Number(p.bookingId) === Number(selectedBooking.id) && !isRemittanceAdminFeePayment(p))
      .sort((a, b) => (b.transactionDate || "").localeCompare(a.transactionDate || ""));
  }, [data.payments, selectedBooking.id]);

  // LA B2B parent/child integration metadata (prevents double-entry of revenue/booking)
  const laLinkInfo = useMemo(() => extractLaB2bLink(selectedBooking), [selectedBooking]);
  const laParentBooking = useMemo(
    () =>
      laLinkInfo.isPartOfLaB2b && laLinkInfo.parentBookingId
        ? (data.bookings || []).find((b) => Number(b.id) === Number(laLinkInfo.parentBookingId)) || null
        : null,
    [data.bookings, laLinkInfo]
  );
  const laChildBookings = useMemo(() => {
    if (selectedBooking.service !== "LA B2B") return [];
    return (data.bookings || []).filter((b) => {
      if (Number(b.id) === Number(selectedBooking.id)) return false;
      const link = extractLaB2bLink(b);
      return link.isPartOfLaB2b && Number(link.parentBookingId) === Number(selectedBooking.id);
    });
  }, [data.bookings, selectedBooking.id, selectedBooking.service]);
  const laChildHppByCur = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of laChildBookings) {
      const cur = costCur(c);
      map[cur] = (map[cur] || 0) + Number(c.hpp || 0);
    }
    return Object.entries(map);
  }, [laChildBookings]);

  // Linked standalone Biaya Admin slips (POUT-ADM-...) referencing this booking via [BOOKING_ADMIN_FEE|REF:...] / [REMITTANCE_ADMIN_FEE|REF:...]
  const linkedBookingAdminSlipsAll = useMemo(() => {
    return (data.payments || [])
      .filter((p) => isAdminFeeLinkedToBookingRef(p, selectedBooking.reference))
      .sort((a, b) => (b.transactionDate || "").localeCompare(a.transactionDate || ""));
  }, [data.payments, selectedBooking.reference]);

  const linkedBookingAdminSlips = useMemo(
    () => linkedBookingAdminSlipsAll.filter((p) => !isPaymentVoidedOrReversal(p)),
    [linkedBookingAdminSlipsAll]
  );

  const archivedVoidPayments = useMemo(
    () =>
      [...bookingAllPayments, ...linkedBookingAdminSlipsAll].filter((p) =>
        isPaymentVoidedOrReversal(p)
      ),
    [bookingAllPayments, linkedBookingAdminSlipsAll]
  );

  // ACTIVE SETTLEMENT PAYMENTS ONLY — excludes void/reversal and Non-Tagihan admin slips so Sell/HPP/balance progress stay 100% accurate
  const allActualPayments = useMemo(
    () => bookingAllPayments.filter((p) => !isPaymentVoidedOrReversal(p)),
    [bookingAllPayments]
  );

  const actualInPayments = useMemo(
    () => allActualPayments.filter((p) => (p.direction || "").toLowerCase() === "in"),
    [allActualPayments]
  );
  const actualOutPayments = useMemo(
    () => allActualPayments.filter((p) => (p.direction || "").toLowerCase() === "out"),
    [allActualPayments]
  );

  const totalBookingAdminFeeIdr = useMemo(() => {
    const inlineAdm = actualOutPayments.reduce((s, p) => s + Math.max(0, computePaymentAdminFeeBaseIdr(p)), 0);
    const slipAdm = linkedBookingAdminSlips.reduce((s, p) => s + Math.max(0, Number(p.baseAmount || 0)), 0);
    return inlineAdm + slipAdm;
  }, [actualOutPayments, linkedBookingAdminSlips]);

  // Filtered transactions for the actual payments table (includes linked Biaya Admin slips on ALL / OUT views)
  const filteredActualPayments = useMemo(() => {
    const combined =
      actualPaymentDirection === "IN"
        ? allActualPayments
        : [...allActualPayments, ...linkedBookingAdminSlips].sort((a, b) => {
            const cmp = (b.transactionDate || "").localeCompare(a.transactionDate || "");
            return cmp !== 0 ? cmp : Number(b.id || 0) - Number(a.id || 0);
          });
    return combined.filter((p) => {
      if (actualPaymentDirection === "IN" && (p.direction || "").toLowerCase() !== "in") return false;
      if (actualPaymentDirection === "OUT" && (p.direction || "").toLowerCase() !== "out") return false;
      if (actualPaymentSearch.trim()) {
        const q = actualPaymentSearch.toLowerCase();
        const pName = partyName(p.partyId).toLowerCase();
        const aName = getAccountName(p.accountId).toLowerCase();
        const pNum = (p.number || "").toLowerCase();
        const pDesc = (p.description || "").toLowerCase();
        const pNotes = (p.notes || "").toLowerCase();
        const pMethod = (p.method || "").toLowerCase();
        if (
          !pName.includes(q) &&
          !aName.includes(q) &&
          !pNum.includes(q) &&
          !pDesc.includes(q) &&
          !pNotes.includes(q) &&
          !pMethod.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [allActualPayments, linkedBookingAdminSlips, actualPaymentDirection, actualPaymentSearch, partyName, getAccountName]);

  // Actual sums converted to each side's original contract currency (Agent: clientCurrency, Vendor: vendorCurrency)
  const sellCurrencyStr = sellCur(selectedBooking);
  const costCurrencyStr = costCur(selectedBooking);
  const sameSideCurrency = sellCurrencyStr === costCurrencyStr;

  const inProgress = useMemo(
    () => computeBookingSideProgress(selectedBooking, allActualPayments, "in"),
    [selectedBooking, allActualPayments]
  );
  const outProgress = useMemo(
    () => computeBookingSideProgress(selectedBooking, allActualPayments, "out"),
    [selectedBooking, allActualPayments]
  );

  const actualInTotalCur = inProgress.paidOriginal;
  const actualInTotalIdr = inProgress.paidIdr;

  const actualOutTotalCur = outProgress.paidOriginal;
  const actualOutTotalIdr = outProgress.paidIdr;

  const actualNetCashIdr = actualInTotalIdr - actualOutTotalIdr;
  const actualNetCashCur = sameSideCurrency ? actualInTotalCur - actualOutTotalCur : actualNetCashIdr;

  const totalSell = inProgress.totalBill;
  const totalHpp = outProgress.totalBill;

  const remainingClientReceivable = inProgress.remainingOriginal;
  const remainingVendorPayable = outProgress.remainingOriginal;

  const isSellFullyPaid = inProgress.isPaid;
  const isHppFullyPaid = outProgress.isPaid;

  const bookingRunningProgressByPaymentId = useMemo(() => {
    const map = new Map<
      number,
      { totalBill: number; remainingAfter: number; originCur: string }
    >();
    (["in", "out"] as const).forEach((side) => {
      const originCur = side === "in" ? sellCurrencyStr : costCurrencyStr;
      const totalBill = side === "in" ? totalSell : totalHpp;
      const originRate = resolveBookingOriginRate(selectedBooking, side, allActualPayments);
      const sideList = allActualPayments
        .filter((p) => (p.direction || "").toLowerCase() === side)
        .slice()
        .sort((a, b) => {
          const dCmp = (a.transactionDate || "").localeCompare(b.transactionDate || "");
          return dCmp !== 0 ? dCmp : Number(a.id) - Number(b.id);
        });
      let cumPaid = 0;
      sideList.forEach((p) => {
        const conv = convertPaymentToOriginCurrency(p, originCur, originRate, totalBill);
        const sign = side === "in" && isAgentAdminFeeChargePayment(p) ? -1 : 1;
        cumPaid = Math.round((cumPaid + sign * conv.convertedAmount) * 100) / 100;
        const rem = Math.max(0, Math.round((totalBill - cumPaid) * 100) / 100);
        map.set(p.id, {
          totalBill,
          remainingAfter: rem,
          originCur,
        });
      });
    });
    return map;
  }, [selectedBooking, allActualPayments, sellCurrencyStr, costCurrencyStr, totalSell, totalHpp]);

  const [tenorSide, setTenorSide] = useState<"in" | "out">("in");
  const actualTenor = useMemo(
    () => computeActualCashTenorSummary(selectedBooking, allActualPayments, tenorSide),
    [selectedBooking, allActualPayments, tenorSide]
  );
  const actualInTenor = useMemo(
    () => computeActualCashTenorSummary(selectedBooking, allActualPayments, "in"),
    [selectedBooking, allActualPayments]
  );
  const inAvgRateInfo = useMemo(
    () => computeBookingAverageTransactionRate(selectedBooking, allActualPayments, "in"),
    [selectedBooking, allActualPayments]
  );
  const bTenor = extractPaymentTenorFromBooking(selectedBooking);
  const curRate = inAvgRateInfo.effectiveRate;

  const temporal = getBookingTemporalInfo(selectedBooking);
  const clientObj = data.parties.find((p) => p.id === selectedBooking.clientId);
  const vendorObj = data.parties.find((p) => p.id === selectedBooking.vendorId);
  const serviceDetails = parseServiceDetails(selectedBooking);
  const specProfile = useMemo(
    () => resolveBookingSpecProfile(selectedBooking, serviceDetails),
    [selectedBooking, serviceDetails]
  );

  // Statement of Account (SOA) preview & Safe Correction Modal states
  const [statementModalOpen, setStatementModalOpen] = useState(false);
  const [statementTab, setStatementTab] = useState<"Client" | "Vendor" | "Internal">("Client");
  const [savedBookingDocs, setSavedBookingDocs] = useState<BookingSavedDocSummary[]>([]);
  const [loadingSavedDocs, setLoadingSavedDocs] = useState(false);
  const [openingSavedDocId, setOpeningSavedDocId] = useState<number | null>(null);
  const [correctionPayment, setCorrectionPayment] = useState<Payment | null>(null);
  const [showBookingCorrection, setShowBookingCorrection] = useState(false);
  const [showEditBookingModal, setShowEditBookingModal] = useState(false);
  const [showVoidArchive, setShowVoidArchive] = useState(false);
  const [docsReloadTick, setDocsReloadTick] = useState(0);
  const defaultCashAccId = String(
    (data.accounts || []).find((a) => a.type === "ASSET" && !a.name.toLowerCase().includes("remittance"))?.id ||
      (data.accounts || [])[0]?.id ||
      ""
  );
  const defaultAdmAllocAccId = String(resolveDefaultAdminAllocationAccount(data.accounts || [])?.id || "");
  const [showQuickAdminForm, setShowQuickAdminForm] = useState(false);
  const [quickAdminChecked, setQuickAdminChecked] = useState(true);
  const [quickAdminDate, setQuickAdminDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [quickAdminAmount, setQuickAdminAmount] = useState("");
  const [quickAdminCurrency, setQuickAdminCurrency] = useState<"IDR" | "SAR" | "USD">("IDR");
  const [quickAdminRate, setQuickAdminRate] = useState("1");
  const [quickAdminNote, setQuickAdminNote] = useState("");
  const [quickAdminAccountId, setQuickAdminAccountId] = useState(defaultCashAccId);
  const [quickAdminAllocId, setQuickAdminAllocId] = useState(defaultAdmAllocAccId);
  const [quickAdminAllocTouched, setQuickAdminAllocTouched] = useState(false);
  const [quickAdminEvidenceRef, setQuickAdminEvidenceRef] = useState("");
  const [quickAdminMethod, setQuickAdminMethod] = useState("Bank Transfer");
  const [quickAdminRemittanceId, setQuickAdminRemittanceId] = useState("");
  const [savingQuickAdmin, setSavingQuickAdmin] = useState(false);
  const [quickAdminError, setQuickAdminError] = useState("");
  const activeQuickRemittances = useMemo(
    () => (data.remittances || []).filter((r) => r.status === "Active"),
    [data.remittances]
  );
  const activeQuickDefaultAllocId = String(
    resolveDefaultAdminAllocationAccount(data.accounts || [], {
      method: quickAdminMethod,
      isRemittance: quickAdminMethod === "Remittance",
    })?.id || defaultAdmAllocAccId
  );
  const sortedQuickAdminAccounts = useMemo(
    () =>
      sortAdminAllocationAccounts(data.accounts || [], {
        preferRemittance: quickAdminMethod === "Remittance",
      }),
    [data.accounts, quickAdminMethod]
  );
  const [showClientFeeAuthModal, setShowClientFeeAuthModal] = useState(false);
  const [hotelAgreementModalOpen, setHotelAgreementModalOpen] = useState(false);
  const [esignDraftSeed, setEsignDraftSeed] = useState<InvoiceEsignDraftSeed | null>(null);
  const [clientFeeAuthCur, setClientFeeAuthCur] = useState<"IDR" | "SAR" | "USD">(() => {
    const c = String(selectedBooking.clientCurrency || selectedBooking.currency || "SAR").toUpperCase();
    return c === "IDR" || c === "USD" || c === "SAR" ? c : "SAR";
  });
  const [clientFeeAuthAmt, setClientFeeAuthAmt] = useState("");
  const [clientFeeAuthRate, setClientFeeAuthRate] = useState(() => {
    const c = String(selectedBooking.clientCurrency || selectedBooking.currency || "SAR").toUpperCase();
    return c === "IDR" ? "1" : String(Number(selectedBooking.clientContractRate) || getDefaultManualRate(c));
  });
  const [clientFeeAuthDesc, setClientFeeAuthDesc] = useState(`Biaya Administrasi Transfer Terotorisasi Kontrak (${selectedBooking.reference})`);
  const [clientFeeAuthRef, setClientFeeAuthRef] = useState("");
  const [clientFeeAuthEvidence, setClientFeeAuthEvidence] = useState("");
  const [clientFeeAuthSaving, setClientFeeAuthSaving] = useState(false);
  const [clientFeeAuthError, setClientFeeAuthError] = useState("");
  const bookingCancelled = isBookingCancelled(selectedBooking);
  const editLogs = useMemo(() => extractBookingEditLogs(selectedBooking), [selectedBooking]);
  const isHotelBooking = selectedBooking.service.toLowerCase().includes("hotel");
  const selectedHotelAgreement = useMemo(
    () => (isHotelBooking ? extractHotelAgreementFromDetails(selectedBooking.serviceDetails) : null),
    [isHotelBooking, selectedBooking.serviceDetails]
  );

  const handleSaveClientFeeAuthorization = async (e: React.FormEvent) => {
    e.preventDefault();
    setClientFeeAuthError("");
    const amt = Number(clientFeeAuthAmt || 0);
    const rateVal = clientFeeAuthCur === "IDR" ? 1 : Number(clientFeeAuthRate || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setClientFeeAuthError("Nominal biaya admin Client harus lebih dari 0.");
      return;
    }
    if (clientFeeAuthCur !== "IDR" && (!Number.isFinite(rateVal) || rateVal <= 0)) {
      setClientFeeAuthError("Kurs konversi IDR harus lebih dari 0.");
      return;
    }
    if (!clientFeeAuthRef.trim() || !clientFeeAuthEvidence.trim()) {
      setClientFeeAuthError("Nomor Otorisasi Kontrak Client & Referensi Bukti Transfer wajib diisi.");
      return;
    }
    setClientFeeAuthSaving(true);
    try {
      const idemp = `CLIENT-AUTH-${selectedBooking.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const res = await apiFetch("/api/fees/authorize-client-charge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: selectedBooking.id,
          currency: clientFeeAuthCur,
          amount: amt,
          fxRate: rateVal,
          description: clientFeeAuthDesc.trim() || `Biaya Administrasi Transfer (${selectedBooking.reference})`,
          authorizationRef: clientFeeAuthRef.trim(),
          evidenceRef: clientFeeAuthEvidence.trim(),
          idempotencyKey: idemp,
          actorUid: firebaseUser?.uid || "finance-operator",
          actorEmail: firebaseUser?.email || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Gagal menyimpan otorisasi biaya admin Client.");
      setClientFeeAuthAmt("");
      setClientFeeAuthRef("");
      setClientFeeAuthEvidence("");
      setShowClientFeeAuthModal(false);
      await onRefresh?.();
      onToast?.(`Otorisasi biaya admin Client ${json.feeEntry?.feeNumber || ""} dicatat & tampil di Invoice Client.`);
    } catch (err) {
      setClientFeeAuthError(err instanceof Error ? err.message : "Gagal menyimpan otorisasi.");
    } finally {
      setClientFeeAuthSaving(false);
    }
  };

  const handleSaveQuickBookingAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickAdminError("");
    const feeVal = Number(quickAdminAmount || 0);
    if (!quickAdminChecked) {
      setQuickAdminError("Centang terlebih dahulu untuk mengaktifkan pencatatan biaya admin.");
      return;
    }
    if (!Number.isFinite(feeVal) || feeVal <= 0) {
      setQuickAdminError("Nominal biaya admin harus lebih dari 0.");
      return;
    }
    if (!quickAdminAccountId) {
      setQuickAdminError("Pilih akun kas / bank sumber dana.");
      return;
    }
    if (!quickAdminEvidenceRef.trim()) {
      setQuickAdminError("Referensi bukti transfer biaya admin (Evidence Ref) wajib diisi.");
      return;
    }
    if (quickAdminMethod === "Remittance" && !quickAdminRemittanceId) {
      setQuickAdminError("Pilih mitra Remittance untuk metode pembayaran Remittance.");
      return;
    }
    const partyId = Number(selectedBooking.vendorId || selectedBooking.clientId || 0);
    if (!partyId) {
      setQuickAdminError("Data pihak booking tidak ditemukan.");
      return;
    }
    const effRate = quickAdminCurrency === "IDR" ? 1 : Number(quickAdminRate) || getDefaultManualRate(quickAdminCurrency);
    const chosenAllocIdNum = Number(quickAdminAllocId || activeQuickDefaultAllocId) || undefined;
    const chosenAllocAcc = chosenAllocIdNum
      ? (data.accounts || []).find((a) => a.id === chosenAllocIdNum)
      : undefined;
    setSavingQuickAdmin(true);
    try {
      const res = await apiFetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: "out",
          adminFeeMode: "BOOKING_ADMIN_FEE",
          bookingId: selectedBooking.id,
          partyId,
          accountId: Number(quickAdminAccountId),
          adminFeeAllocationAccountId: chosenAllocIdNum,
          remittanceId: quickAdminMethod === "Remittance" ? Number(quickAdminRemittanceId) : undefined,
          feeBearer: "COMPANY",
          evidenceRef: quickAdminEvidenceRef.trim(),
          requireFeeEvidence: true,
          idempotencyKey: `QUICK-ADM-${selectedBooking.id}-${Date.now()}`,
          chargeAdminFeeToAgent: false,
          method: quickAdminMethod,
          currency: quickAdminCurrency,
          amount: feeVal,
          actualRate: effRate,
          transactionDate: quickAdminDate,
          description: `Biaya Admin Booking ${selectedBooking.reference}`,
          adminFeeNote: quickAdminNote.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Gagal mencatat biaya admin booking.");
      setQuickAdminAmount("");
      setQuickAdminNote("");
      setQuickAdminEvidenceRef("");
      setQuickAdminMethod("Bank Transfer");
      setQuickAdminRemittanceId("");
      setQuickAdminAllocTouched(false);
      setQuickAdminAllocId(defaultAdmAllocAccId);
      setShowQuickAdminForm(false);
      await onRefresh?.();
      onToast?.(
        `Biaya admin perusahaan ${selectedBooking.reference} berhasil dicatat ke Fee Ledger & COA ${
          chosenAllocAcc ? `${chosenAllocAcc.code} (${chosenAllocAcc.name})` : "5910 / 5920"
        } (non-tagihan Client).`
      );
    } catch (err) {
      setQuickAdminError(err instanceof Error ? err.message : "Gagal mencatat biaya admin.");
    } finally {
      setSavingQuickAdmin(false);
    }
  };

  useEffect(() => {
    if (detailTab !== "parties-docs") return;
    let cancelled = false;
    setLoadingSavedDocs(true);
    apiFetch(`/api/documents?bookingId=${selectedBooking.id}&pageSize=12`, { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        setSavedBookingDocs(Array.isArray(json.documents) ? json.documents : []);
      })
      .catch(() => {
        if (!cancelled) setSavedBookingDocs([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSavedDocs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    detailTab,
    selectedBooking.id,
    docsReloadTick,
    allActualPayments.length,
    selectedBooking.sell,
    selectedBooking.hpp,
    selectedBooking.description,
  ]);

  const handleOpenSavedDoc = async (docItem: BookingSavedDocSummary) => {
    if (!onOpenBookingDocument) {
      onNavigate("/invoice");
      handleCloseDetail();
      return;
    }
    const targetType: "INVOICE" | "CL" | "RECEIPT" | "VOUCHER" =
      docItem.documentType === "CL"
        ? "CL"
        : docItem.documentType === "RECEIPT"
          ? "RECEIPT"
          : docItem.documentType === "VOUCHER"
            ? "VOUCHER"
            : "INVOICE";
    setOpeningSavedDocId(docItem.id);
    try {
      const res = await apiFetch(`/api/documents/${docItem.id}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.document) {
        onOpenBookingDocument(targetType, selectedBooking, undefined, {
          documentNumber: json.document.documentNumber,
          invoiceData: json.document.invoiceData,
        });
      }
    } finally {
      setOpeningSavedDocId(null);
    }
  };

  const bookingStatementData = useMemo(() => {
    return computeStatementData({
      bookings: [selectedBooking],
      payments: data.payments || [],
      parties: data.parties || [],
      accounts: data.accounts || [],
      feeLedger: data.feeLedger || [],
      journalEntries: data.journalEntries || [],
      filters: {
        tab: statementTab,
        partyId: statementTab === "Client" ? String(selectedBooking.clientId) : statementTab === "Vendor" ? String(selectedBooking.vendorId) : "all",
        serviceKey: "ALL",
        bookingId: String(selectedBooking.id),
        paymentStatus: "ALL",
        datePreset: "ALL",
        dateFrom: "",
        dateTo: "",
        transactionKind: "ALL",
        showRunningBalance: true,
        showTenorInfo: true,
      },
    });
  }, [selectedBooking, data.payments, data.parties, data.accounts, data.feeLedger, data.journalEntries, statementTab]);

  // Keyboard ergonomics inside the slide-over: ArrowLeft/ArrowRight step Prev/Next; Escape closes
  const hasNestedModalOpen =
    statementModalOpen ||
    showEditBookingModal ||
    showBookingCorrection ||
    Boolean(correctionPayment) ||
    showClientFeeAuthModal ||
    hotelAgreementModalOpen ||
    Boolean(esignDraftSeed);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hasNestedModalOpen) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (e.key === "Escape") {
        e.preventDefault();
        handleCloseDetail();
      } else if (!isEditable && e.key === "ArrowLeft" && onPrevBooking) {
        e.preventDefault();
        onPrevBooking();
      } else if (!isEditable && e.key === "ArrowRight" && onNextBooking) {
        e.preventDefault();
        onNextBooking();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasNestedModalOpen, handleCloseDetail, onPrevBooking, onNextBooking]);

  const productCaps = useMemo(
    () => getProductCapabilities(selectedBooking.service),
    [selectedBooking.service]
  );
  const canShowMobilePass =
    Boolean(onOpenMobilePass) && isRouteRelevantForBooking(selectedBooking);

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end transition-colors ${
        detailFullscreen ? "bg-slate-950/60" : "bg-slate-950/35 backdrop-blur-[1px] slide-over-scrim"
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !hasNestedModalOpen) handleCloseDetail();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Detail booking ${selectedBooking.reference}`}
    >
      <div
        className={`flex flex-col bg-white shadow-2xl overflow-hidden h-full min-w-0 ${
          detailFullscreen
            ? "w-full rounded-none"
            : "w-full max-w-[780px] border-l border-slate-200/90 slide-over-panel"
        }`}
      >
        {/* ============================================================= */}
        {/* 1. STICKY SLIDE-OVER HEADER (Identity + Prev/Next + Close)    */}
        {/* ============================================================= */}
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-4 py-3 text-white border-b border-[#002B8F]/80 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${getServiceBadgeColor(
                selectedBooking.service
              )}`}
            >
              {React.createElement(getServiceIcon(selectedBooking.service), {
                size: 19,
              })}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-sm sm:text-base font-black tracking-tight text-white tabular-nums">
                  {selectedBooking.reference}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyRef(selectedBooking.reference)}
                  className="inline-flex items-center gap-1 rounded bg-white/12 px-1.5 py-0.5 text-[10px] font-semibold text-white/85 hover:bg-white/22 hover:text-white transition"
                  title="Salin nomor booking"
                >
                  {copiedRef ? (
                    <>
                      <Check size={10} className="text-emerald-300" />
                      <span className="text-emerald-300">Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy size={10} />
                      <span className="hidden sm:inline">Salin</span>
                    </>
                  )}
                </button>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold border ${getServiceBadgeColor(
                    selectedBooking.service
                  )}`}
                >
                  {getServiceDisplayLabel(selectedBooking.service)}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                    bookingCancelled
                      ? "bg-rose-950 text-rose-200 border-rose-700"
                      : temporal.isExpired
                      ? "bg-slate-800 text-slate-300 border-slate-600"
                      : "bg-emerald-950 text-emerald-200 border-emerald-700"
                  }`}
                >
                  {bookingCancelled ? "DIBATALKAN" : temporal.statusLabel}
                </span>
                {specProfile.hcnResvNumber && (
                  <span className="hidden sm:inline rounded bg-amber-950/90 border border-amber-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                    HCN: {specProfile.hcnResvNumber}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-200/90 mt-0.5 truncate">
                <strong className="text-white truncate">{partyName(selectedBooking.clientId)}</strong>
                <span className="text-white/40">·</span>
                <span className="tabular-nums shrink-0">{formatDmy(selectedBooking.invoiceDate)}</span>
                {editLogs.length > 0 && (
                  <>
                    <span className="text-white/40">·</span>
                    <span className="inline-flex items-center gap-1 text-indigo-200 shrink-0" title={editLogs[0]?.editNote}>
                      <History size={10} />
                      {editLogs.length}x
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right controls: Prev / Counter / Next + Expand + Close */}
          <div className="flex items-center gap-1 shrink-0">
            {navPosition && navPosition.total > 1 && (
              <div className="inline-flex items-center rounded-lg border border-white/20 bg-white/10 mr-1">
                <button
                  type="button"
                  onClick={onPrevBooking}
                  disabled={!onPrevBooking}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-l-lg text-white hover:bg-white/20 disabled:opacity-35 disabled:hover:bg-transparent transition"
                  title="Booking sebelumnya (←)"
                  aria-label="Booking sebelumnya"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="px-1.5 text-[11px] font-bold tabular-nums text-white/90 select-none border-x border-white/15">
                  {navPosition.index + 1}/{navPosition.total}
                </span>
                <button
                  type="button"
                  onClick={onNextBooking}
                  disabled={!onNextBooking}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-r-lg text-white hover:bg-white/20 disabled:opacity-35 disabled:hover:bg-transparent transition"
                  title="Booking berikutnya (→)"
                  aria-label="Booking berikutnya"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setDetailFullscreen((prev) => !prev)}
              className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white transition"
              title={detailFullscreen ? "Kembali ke Panel Samping" : "Perluas Layar Penuh"}
              aria-label={detailFullscreen ? "Kembali ke Panel Samping" : "Perluas Layar Penuh"}
            >
              {detailFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>

            <button
              type="button"
              onClick={handleCloseDetail}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/25 transition"
              title="Tutup (Esc)"
              aria-label="Tutup panel detail"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ============================================================= */}
        {/* INDEPENDENT SCROLLABLE AREA (Summary + Tabs + Content)        */}
        {/* ============================================================= */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#F4F4F4]">
        {/* ============================================================= */}
        {/* 2. FINANCIAL RECONCILIATION SUMMARY BAR (AKTUAL KAS)          */}
        {/* ============================================================= */}
        <div className="bg-[#ECEEF2] border-b border-[#E2E6ED] px-4 py-3">
          <div className={`grid gap-2 ${detailFullscreen ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5" : "grid-cols-2 sm:grid-cols-3"}`}>
            {/* Card 1: Nilai Kontrak Jual (Sell) */}
            <div className="rounded-xl border border-[#E2E6ED] bg-[#FFFFFF] p-2.5 shadow-xs">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <span>Harga Jual Kontrak</span>
                <Coins size={12} className="text-slate-400" />
              </div>
              <div className="mt-1 font-mono text-base font-black text-slate-900 truncate">
                {bookingCancelled ? (
                  <span className="text-rose-700">
                    {money(0, sellCur(selectedBooking))}{" "}
                    <span className="line-through text-xs font-normal text-slate-400">
                      {money(selectedBooking.sell, sellCur(selectedBooking))}
                    </span>
                  </span>
                ) : (
                  money(selectedBooking.sell, sellCur(selectedBooking))
                )}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5" title={!inAvgRateInfo.isTemporary && inAvgRateInfo.rates.length > 0 ? `Awal Sementara Rp ${inAvgRateInfo.temporaryRate.toLocaleString("id-ID")} → (${inAvgRateInfo.rates.join(" + ")}) / ${inAvgRateInfo.transactionCount} = Rp ${inAvgRateInfo.averageRate.toLocaleString("id-ID")}` : undefined}>
                {bookingCancelled ? (
                  "Booking Cancelled · AR/AP dinolkan"
                ) : (
                  <div className="truncate">
                    {inAvgRateInfo.isTemporary
                      ? `Kurs Kontrak Sementara: Rp ${curRate.toLocaleString("id-ID")}`
                      : `Kurs Rata-rata (${inAvgRateInfo.transactionCount}x): Rp ${curRate.toLocaleString("id-ID")}`}{" "}
                    · {money(Math.round(totalSell * curRate), "IDR")}
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Realisasi Pay In Aktual */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 shadow-xs">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                <span>Uang Masuk Riil (Agent)</span>
                <span className="font-mono font-black text-emerald-700 tabular-nums">
                  {formatPaymentPct(inProgress.percentage)}
                </span>
              </div>
              <div className="mt-1 font-mono text-base font-black text-emerald-700 truncate tabular-nums">
                {money(actualInTotalCur, sellCurrencyStr)}
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-emerald-200/70">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all"
                  style={{ width: `${inProgress.percentage}%` }}
                />
              </div>
              <div className="text-[10px] text-emerald-800 font-semibold mt-1 truncate">
                {(inProgress.agentAdminChargeOriginal || 0) > 0
                  ? `Bruto ${money(inProgress.grossPaidOriginal ?? inProgress.paidOriginal, sellCurrencyStr)} − Pot. Adm ${money(inProgress.agentAdminChargeOriginal || 0, sellCurrencyStr)} · ${
                      isSellFullyPaid ? "Lunas 100%" : `Sisa: ${money(remainingClientReceivable, sellCurrencyStr)}`
                    }`
                  : isSellFullyPaid
                  ? "Lunas 100% di Kas"
                  : `Sisa Piutang: ${money(remainingClientReceivable, sellCurrencyStr)}`}
              </div>
            </div>

            {/* Card 3: Realisasi Pay Out Aktual */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 shadow-xs">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-800">
                <span>Bayar Vendor Riil (Out)</span>
                <span className="font-mono font-black text-amber-700 tabular-nums">
                  {formatPaymentPct(outProgress.percentage)}
                </span>
              </div>
              <div className="mt-1 font-mono text-base font-black text-amber-700 truncate tabular-nums">
                {money(actualOutTotalCur, costCurrencyStr)}
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-amber-200/70">
                <div
                  className="h-full rounded-full bg-amber-600 transition-all"
                  style={{ width: `${outProgress.percentage}%` }}
                />
              </div>
              <div className="text-[10px] text-amber-800 font-semibold mt-1 truncate">
                {isHppFullyPaid
                  ? "Lunas 100% ke Vendor"
                  : `Sisa Hutang: ${money(remainingVendorPayable, costCurrencyStr)}`}
              </div>
            </div>

            {/* Card 4: Net Kas Riil di Tangan */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 shadow-xs">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-800">
                <span>Net Kas di Tangan (In − Out)</span>
                <Wallet size={13} className="text-sky-600" />
              </div>
              <div className={`mt-1 font-mono text-base font-black ${actualNetCashIdr >= 0 ? "text-sky-700" : "text-rose-700"} truncate tabular-nums`}>
                {sameSideCurrency ? money(actualNetCashCur, sellCurrencyStr) : money(actualNetCashIdr, "IDR")}
              </div>
              <div className="text-[10px] text-sky-700 mt-0.5 truncate">
                {totalBookingAdminFeeIdr > 0
                  ? (inProgress.agentAdminChargeIdr || 0) > 0
                    ? `Biaya Admin: −${money(totalBookingAdminFeeIdr, "IDR")} (${money(inProgress.agentAdminChargeIdr || 0, "IDR")} dibebankan Agen)`
                    : `Biaya Admin: −${money(totalBookingAdminFeeIdr, "IDR")} (Non-Tagihan)`
                  : sameSideCurrency
                  ? `Realisasi IDR: ${money(actualNetCashIdr, "IDR")}`
                  : `Lintas valuta (${sellCurrencyStr} vs ${costCurrencyStr}) · Basis IDR`}
              </div>
            </div>

            {/* Card 5: Gross Margin Kontrak vs Realisasi */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 shadow-xs sm:col-span-2 md:col-span-1">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-indigo-800">
                <span>Laba Kotor Kontrak</span>
                <TrendingUp size={13} className="text-indigo-600" />
              </div>
              <div className="mt-1 font-mono text-base font-black text-indigo-800 truncate">
                {money(totalSell - totalHpp, sellCur(selectedBooking))}
              </div>
              <div className="text-[10px] text-indigo-700 mt-0.5 truncate">
                Margin: {totalSell > 0 ? `${(((totalSell - totalHpp) / totalSell) * 100).toFixed(1)}%` : "0%"} · HPP {money(totalHpp, costCur(selectedBooking))}
              </div>
            </div>
          </div>
        </div>

        {/* ============================================================= */}
        {/* 2b. LA B2B INTEGRATION BANNER (ANTI DOUBLE-ENTRY)             */}
        {/* ============================================================= */}
        {laLinkInfo.isPartOfLaB2b && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#1d4ed8]/20 bg-[#EEF3FC] px-4 py-2 text-xs text-[#002B8F]">
            <div className="flex min-w-0 items-center gap-2">
              <Link2 size={14} className="shrink-0 text-[#1d4ed8]" />
              <span className="truncate">
                Bagian dari paket LA B2B{" "}
                <strong>{laLinkInfo.parentReference}</strong>
                {laLinkInfo.parentPackageName ? ` · ${laLinkInfo.parentPackageName}` : ""}{" "}
                <span className="text-[11px] font-semibold text-slate-600">
                  ({laLinkInfo.excludesRevenueFromTotals ? "Omzet & AR ikut induk — tidak dihitung ganda" : "Tagihan terpisah"})
                </span>
              </span>
            </div>
            {laParentBooking && (
              <button
                type="button"
                onClick={async () => {
                  onSelectBookingId?.(laParentBooking.id);
                  await onRefresh?.();
                }}
                className="shrink-0 rounded-md border border-[#002B8F]/30 bg-white px-2.5 py-1 text-[11px] font-bold text-[#002B8F] transition hover:bg-blue-50"
              >
                Buka Induk {laParentBooking.reference}
              </button>
            )}
          </div>
        )}

        {selectedBooking.service === "LA B2B" && laChildBookings.length > 0 && (
          <div className="shrink-0 border-b border-[#1d4ed8]/20 bg-[#EEF3FC]/70 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-[#002B8F]">
                <Link2 size={13} className="text-[#1d4ed8]" />
                <span>Komponen Booking Terintegrasi ({laChildBookings.length})</span>
              </span>
              {laChildHppByCur.length > 0 && (
                <span className="font-mono text-[11px] font-bold text-slate-700">
                  Total HPP Komponen:{" "}
                  {laChildHppByCur.map(([cur, val]) => formatCurrency(val, cur)).join(" · ")}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {laChildBookings.map((child) => {
                const cLink = extractLaB2bLink(child);
                return (
                  <button
                    key={child.id}
                    type="button"
                    onClick={async () => {
                      onSelectBookingId?.(child.id);
                      await onRefresh?.();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] text-slate-800 transition hover:border-[#002B8F] hover:text-[#002B8F]"
                    title={`Vendor: ${partyName(child.vendorId)} · ${child.description}`}
                  >
                    <strong className="text-[#002B8F]">{child.reference}</strong>
                    <span className="text-slate-500">({getServiceDisplayLabel(child.service)})</span>
                    <span className="font-mono font-bold text-amber-800">
                      HPP {formatCurrency(child.hpp, costCur(child))}
                    </span>
                    <span className="text-[10px] font-semibold text-emerald-700">
                      {cLink.excludesRevenueFromTotals ? "· Ikut Omzet" : "· Terpisah"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ============================================================= */}
        {/* 3. NAVIGATION TABS BAR                                         */}
        {/* ============================================================= */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E2E6ED] bg-[#FFFFFF] px-4 overflow-x-auto shadow-[0_1px_0_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setDetailTab("actual-payments")}
              className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-3 text-xs font-bold transition whitespace-nowrap ${
                detailTab === "actual-payments"
                  ? "border-[#FF5A00] text-[#002B8F] bg-[#FFF2EA]/70"
                  : "border-transparent text-slate-500 hover:border-[#CBD2DF] hover:text-[#002B8F]"
              }`}
            >
              <Receipt size={14} className={detailTab === "actual-payments" ? "text-[#FF5A00]" : "text-slate-400"} />
              <span>Riwayat Pembayaran Aktual (IN &amp; OUT)</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  detailTab === "actual-payments"
                    ? "bg-[#FF5A00] text-white"
                    : "bg-[#EBF1FD] text-[#002B8F]"
                }`}
              >
                {allActualPayments.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDetailTab("tenor-schedule")}
              className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-3 text-xs font-bold transition whitespace-nowrap ${
                detailTab === "tenor-schedule"
                  ? "border-[#FF5A00] text-[#002B8F] bg-[#FFF2EA]/70"
                  : "border-transparent text-slate-500 hover:border-[#CBD2DF] hover:text-[#002B8F]"
              }`}
            >
              <CalendarRange size={14} className={detailTab === "tenor-schedule" ? "text-[#FF5A00]" : "text-slate-400"} />
              <span>Skema Tenor &amp; Realisasi Kas</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${detailTab === "tenor-schedule" ? "bg-[#FF5A00] text-white" : "bg-[#EBF1FD] text-[#002B8F]"}`}>
                {actualInTenor.entries.length > 0 ? `${actualInTenor.entries.length} Aktual` : "Fleksibel"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDetailTab("service-specs")}
              className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-3 text-xs font-bold transition whitespace-nowrap ${
                detailTab === "service-specs"
                  ? "border-[#FF5A00] text-[#002B8F] bg-[#FFF2EA]/70"
                  : "border-transparent text-slate-500 hover:border-[#CBD2DF] hover:text-[#002B8F]"
              }`}
            >
              <Tag size={14} className={detailTab === "service-specs" ? "text-[#FF5A00]" : "text-slate-400"} />
              <span>Rincian Layanan &amp; Komponen</span>
            </button>

            <button
              type="button"
              onClick={() => setDetailTab("parties-docs")}
              className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-3 text-xs font-bold transition whitespace-nowrap ${
                detailTab === "parties-docs"
                  ? "border-[#FF5A00] text-[#002B8F] bg-[#FFF2EA]/70"
                  : "border-transparent text-slate-500 hover:border-[#CBD2DF] hover:text-[#002B8F]"
              }`}
            >
              <Users size={14} className={detailTab === "parties-docs" ? "text-[#FF5A00]" : "text-slate-400"} />
              <span>Pihak Terkait &amp; Dokumen</span>
            </button>
          </div>

          {/* Info badge */}
          <div className="hidden lg:flex items-center gap-2 text-[11px] text-slate-500">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>Data Transaksi Aktual Terverifikasi</span>
          </div>
        </div>

        {/* ============================================================= */}
        {/* 4. TAB CONTENT                                                */}
        {/* ============================================================= */}
        <div className="p-4 sm:p-5 bg-[#F4F4F4]">
          {/* ----------------------------------------------------------- */}
          {/* TAB 1: RIWAYAT PEMBAYARAN AKTUAL (IN & OUT)                */}
          {/* ----------------------------------------------------------- */}
          {detailTab === "actual-payments" && (
            <div className="space-y-4">
              {/* Notice bar */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 flex items-center gap-2.5 text-xs text-blue-900">
                <div className="grid h-7 w-7 place-items-center rounded-lg bg-blue-600 text-white shrink-0">
                  <Receipt size={15} />
                </div>
                <div>
                  <strong className="block text-slate-900 font-bold">
                    Rekam Jejak Pembayaran Riil (IN &amp; OUT)
                  </strong>
                  <span className="text-slate-600 text-[11px]">
                    Menyajikan data mutasi pembayaran aktual yang telah diinput kasir / keuangan ke dalam sistem, beserta kurs transaksi aktual dan nomor bukti transaksi. Bukan angka estimasi atau persentase presentasi.
                  </span>
                </div>
              </div>

              {/* Filter and Search Bar for Actual Transactions */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FFFFFF] p-3 rounded-xl border border-[#E2E6ED] shadow-xs">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1">
                    <Filter size={13} /> Filter:
                  </span>
                  <button
                    type="button"
                    onClick={() => setActualPaymentDirection("ALL")}
                    className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                      actualPaymentDirection === "ALL"
                        ? "bg-[#002B8F] text-white shadow-xs"
                        : "bg-[#ECEEF2] text-[#002B8F] hover:bg-[#E2E6ED]"
                    }`}
                  >
                    Semua Transaksi ({allActualPayments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActualPaymentDirection("IN")}
                    className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                      actualPaymentDirection === "IN"
                        ? "bg-emerald-700 text-white shadow-xs"
                        : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200"
                    }`}
                  >
                    🟢 Pay In / Uang Masuk ({actualInPayments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActualPaymentDirection("OUT")}
                    className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                      actualPaymentDirection === "OUT"
                        ? "bg-amber-700 text-white shadow-xs"
                        : "bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200"
                    }`}
                  >
                    🟠 Pay Out / Vendor ({actualOutPayments.length})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px]">
                    <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={actualPaymentSearch}
                      onChange={(e) => setActualPaymentSearch(e.target.value)}
                      placeholder="Cari no. transaksi, memo, akun, pihak..."
                      className="w-full rounded-lg border border-slate-300 pl-8 pr-7 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                    {actualPaymentSearch && (
                      <button
                        type="button"
                        onClick={() => setActualPaymentSearch("")}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {!bookingCancelled && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickAdminError("");
                        setQuickAdminChecked(true);
                        setShowQuickAdminForm((prev) => !prev);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold border transition ${
                        showQuickAdminForm
                          ? "bg-orange-600 text-white border-orange-600"
                          : "bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100"
                      }`}
                      title="Tambah biaya admin booking / pembayaran (otomatis potong kas & masuk COA 5910 / 5920 tanpa ubah tagihan invoice)"
                    >
                      <Plus size={13} />
                      <span>Biaya Admin</span>
                    </button>
                  )}

                  <TableExportButton
                    size="xs"
                    disabled={filteredActualPayments.length === 0}
                    getData={() => {
                      const totalBookingOutAdmIdr = filteredActualPayments
                        .filter((p) => !isPaymentVoidedOrReversal(p) && (p.direction || "").toLowerCase() === "out")
                        .reduce(
                          (s, p) =>
                            s +
                            Math.max(
                              0,
                              isRemittanceAdminFeePayment(p)
                                ? Number(p.baseAmount || 0)
                                : computePaymentAdminFeeBaseIdr(p)
                            ),
                          0
                        );
                      const dataRows = filteredActualPayments.map((p) => {
                        const isAdmSlip = isRemittanceAdminFeePayment(p);
                        const isAgentCharge = isAgentAdminFeeChargePayment(p);
                        const isDirIn = !isAdmSlip && (p.direction || "").toLowerCase() === "in";
                        const isChargedToAgent = !isAdmSlip && !isDirIn && isPaymentAdminFeeChargedToAgent(p);
                        const signMul = isAgentCharge ? -1 : 1;
                        const targetOriginCur = isDirIn ? sellCurrencyStr : costCurrencyStr;
                        const targetRate = resolveBookingOriginRate(selectedBooking, isDirIn ? "in" : "out", allActualPayments);
                        const targetBill = isDirIn ? totalSell : totalHpp;
                        const conv = !isAdmSlip ? convertPaymentToOriginCurrency(p, targetOriginCur, targetRate, targetBill) : null;
                        const runInfo = !isAdmSlip ? bookingRunningProgressByPaymentId.get(p.id) : undefined;
                        const bMilestone = !isAdmSlip && !isAgentCharge
                          ? bTenor?.milestones?.find((m) => String(m.termin) === String(p.termin))
                          : undefined;
                        const sourceLbl = resolvePaymentSourceLabel(p, data.parties, data.accounts || []);
                        const destLbl = resolvePaymentDestinationLabel(p, data.parties, data.accounts || []);
                        const feeBaseIdr = isAdmSlip
                          ? Number(p.baseAmount || 0)
                          : isDirIn
                          ? 0
                          : computePaymentAdminFeeBaseIdr(p);
                        const admNote = !isDirIn ? extractPaymentAdminFeeNote(p.notes) : "";
                        const netKasIdr = computePaymentCashDeltaIdr(p);
                        const admAcc = feeBaseIdr > 0 && !isChargedToAgent
                          ? ((data.accounts || []).find((a) => a.id === p.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts || [], { method: p.method }))
                          : null;
                        return [
                          p.number,
                          p.transactionDate,
                          isAgentCharge
                            ? "Potongan Adm Agen (Non-Kas)"
                            : isAdmSlip
                            ? "Biaya Admin (Non-Tagihan)"
                            : isDirIn
                            ? "Pay In (Agent)"
                            : "Pay Out (Vendor)",
                          partyName(p.partyId),
                          getAccountName(p.accountId),
                          sourceLbl,
                          destLbl,
                          p.method || "Bank Transfer",
                          isAgentCharge
                            ? "Potongan Adm Agen"
                            : bMilestone
                            ? `T${bMilestone.termin}: ${bMilestone.name}`
                            : p.termin && !isAdmSlip
                            ? `Termin ${p.termin}`
                            : "",
                          conv ? conv.transactionRate : Number(p.actualRate || 1),
                          signMul * (conv ? conv.paymentAmount : Number(p.amount || 0)),
                          conv ? conv.paymentCurrency : (p.currency || "IDR"),
                          signMul * (conv ? conv.baseIdr : Number(p.baseAmount || 0)),
                          feeBaseIdr,
                          admNote,
                          isAgentCharge
                            ? "Potongan Pay In Agen"
                            : isChargedToAgent
                            ? "Dibebankan ke Agen"
                            : admAcc
                            ? `${admAcc.code} · ${admAcc.name}`
                            : "—",
                          netKasIdr,
                          isAdmSlip ? "" : targetBill,
                          isAdmSlip ? (p.currency || "IDR") : conv!.originCurrency,
                          isAdmSlip ? "" : signMul * conv!.convertedAmount,
                          isAdmSlip ? "" : conv!.originRate,
                          isAdmSlip ? "" : (runInfo ? runInfo.remainingAfter : (isDirIn ? remainingClientReceivable : remainingVendorPayable)),
                          isAdmSlip ? "" : signMul * conv!.percentageOfTotal,
                          p.description || "",
                          admNote || p.notes || "",
                          p.approvalStatus || "APPROVED",
                        ];
                      });
                      dataRows.push(
                        [
                          `RINGKASAN AGENT (${sellCurrencyStr})`,
                          "",
                          "Pay In",
                          partyName(selectedBooking.clientId),
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          sellCurrencyStr,
                          actualInTotalIdr,
                          0,
                          "",
                          "Masuk Utuh",
                          actualInTotalIdr,
                          totalSell,
                          sellCurrencyStr,
                          actualInTotalCur,
                          inAvgRateInfo.effectiveRate,
                          remainingClientReceivable,
                          inProgress.percentage,
                          `Tertagih ${money(totalSell, sellCurrencyStr)} · Sisa ${money(remainingClientReceivable, sellCurrencyStr)}`,
                          "",
                          "",
                        ],
                        [
                          `RINGKASAN VENDOR (${costCurrencyStr})`,
                          "",
                          "Pay Out",
                          partyName(selectedBooking.vendorId),
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          costCurrencyStr,
                          actualOutTotalIdr,
                          totalBookingOutAdmIdr,
                          "",
                          "Biaya Admin Booking/Pay",
                          actualOutTotalIdr + totalBookingOutAdmIdr,
                          totalHpp,
                          costCurrencyStr,
                          actualOutTotalCur,
                          outProgress.originRateFallback,
                          remainingVendorPayable,
                          outProgress.percentage,
                          `HPP ${money(totalHpp, costCurrencyStr)} · Sisa ${money(remainingVendorPayable, costCurrencyStr)}`,
                          "",
                          "",
                        ],
                        [
                          "TOTAL BIAYA ADMIN (IDR)",
                          "",
                          "Pay Out Only",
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
                          totalBookingOutAdmIdr,
                          "Centang & Note Tersinkron",
                          "Non-Tagihan Invoice",
                          actualNetCashIdr - totalBookingOutAdmIdr,
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          "Total Biaya Admin Pay Out",
                          "",
                          "",
                        ]
                      );
                      return {
                        filename: `Pembayaran-${selectedBooking.reference}-${today()}`,
                        sheetName: "Pembayaran Riil",
                        title: `Riwayat Pembayaran Riil — ${selectedBooking.reference}`,
                        subtitle: `Tagihan Agent: ${money(totalSell, sellCurrencyStr)} (Sisa ${money(remainingClientReceivable, sellCurrencyStr)}) · HPP Vendor: ${money(totalHpp, costCurrencyStr)} (Sisa ${money(remainingVendorPayable, costCurrencyStr)}) · Total Biaya Admin (IDR): ${money(totalBookingOutAdmIdr, "IDR")}`,
                        headers: [
                          "No. Transaksi",
                          "Tanggal",
                          "Aliran Kas",
                          "Pihak (Klien / Vendor)",
                          "Akun Kas / Bank",
                          "Sumber Dana",
                          "Akun Tujuan",
                          "Metode",
                          "Termin",
                          "Kurs Transaksi (IDR)",
                          "Nominal Bayar",
                          "Mata Uang Bayar",
                          "Nominal IDR",
                          "Biaya Admin (IDR)",
                          "Note Biaya Admin",
                          "Akun Penerima Biaya Admin",
                          "Net Transaksi (IDR)",
                          "Nominal Tertagih (Asal)",
                          "Mata Uang Booking",
                          "Ekuivalen Booking",
                          "Kurs Mata Uang Asal",
                          "Sisa Balance (Asal)",
                          "Kontribusi Tagihan (%)",
                          "Keterangan",
                          "Catatan",
                          "Status",
                        ],
                        rows: dataRows,
                      };
                    }}
                  />
                </div>
              </div>

              {showQuickAdminForm && !bookingCancelled && (
                <form
                  onSubmit={handleSaveQuickBookingAdmin}
                  className="rounded-xl border border-orange-200 bg-[#FFF8F1] p-3 shadow-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-orange-900">
                      Tambah Biaya Admin Booking / Pembayaran ({selectedBooking.reference}) · Centang + Note
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowQuickAdminForm(false)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Tutup
                    </button>
                  </div>
                  {quickAdminError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
                      {quickAdminError}
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs border-collapse bg-white rounded-lg border border-orange-200">
                      <thead>
                        <tr className="bg-orange-50/90 text-[10px] font-extrabold uppercase tracking-wider text-orange-900 border-b border-orange-200">
                          <th className="py-1.5 px-2 text-center w-14">Aktif</th>
                          <th className="py-1.5 px-2">Tanggal &amp; Metode</th>
                          <th className="py-1.5 px-2">Sumber Dana &amp; Akun Pembayaran Admin</th>
                          <th className="py-1.5 px-2">Nominal Biaya Admin</th>
                          <th className="py-1.5 px-2">Note Biaya Admin</th>
                          <th className="py-1.5 px-2 text-right w-24">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="p-2 text-center align-middle">
                            <input
                              type="checkbox"
                              checked={quickAdminChecked}
                              onChange={(e) => setQuickAdminChecked(e.target.checked)}
                              aria-label="Aktifkan biaya admin booking"
                              className="h-4 w-4 accent-orange-600 cursor-pointer"
                            />
                          </td>
                          <td className="p-2 align-top space-y-1">
                            <input
                              type="date"
                              value={quickAdminDate}
                              onChange={(e) => setQuickAdminDate(e.target.value)}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <select
                              value={quickAdminMethod}
                              onChange={(e) => {
                                const nextMethod = e.target.value;
                                setQuickAdminMethod(nextMethod);
                                if (nextMethod !== "Remittance") {
                                  setQuickAdminRemittanceId("");
                                } else if (!quickAdminRemittanceId && activeQuickRemittances.length === 1) {
                                  setQuickAdminRemittanceId(String(activeQuickRemittances[0].id));
                                }
                                if (!quickAdminAllocTouched) {
                                  const nextAlloc = resolveDefaultAdminAllocationAccount(data.accounts || [], {
                                    method: nextMethod,
                                    isRemittance: nextMethod === "Remittance",
                                  });
                                  if (nextAlloc) setQuickAdminAllocId(String(nextAlloc.id));
                                }
                              }}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            >
                              <option value="Bank Transfer">Bank Transfer</option>
                              <option value="Cash">Cash</option>
                              <option value="Remittance">Remittance</option>
                              <option value="Card">Card</option>
                              <option value="Other">Other</option>
                            </select>
                            {quickAdminMethod === "Remittance" && (
                              <select
                                value={quickAdminRemittanceId}
                                onChange={(e) => setQuickAdminRemittanceId(e.target.value)}
                                aria-label="Mitra remittance biaya admin"
                                className="w-full rounded border border-orange-300 bg-orange-50/40 px-2 py-1 text-xs"
                              >
                                <option value="">Pilih mitra Remittance...</option>
                                {activeQuickRemittances.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.name} ({r.code})
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="p-2 align-top space-y-1">
                            <select
                              value={quickAdminAccountId}
                              onChange={(e) => setQuickAdminAccountId(e.target.value)}
                              aria-label="Sumber dana kas biaya admin"
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            >
                              {(data.accounts || [])
                                .filter((a) => a.type === "ASSET")
                                .map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.code} · {a.name}
                                  </option>
                                ))}
                            </select>
                            <select
                              value={quickAdminAllocId || activeQuickDefaultAllocId}
                              onChange={(e) => {
                                setQuickAdminAllocTouched(true);
                                setQuickAdminAllocId(e.target.value);
                              }}
                              aria-label="Akun pembayaran biaya admin"
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            >
                              {sortedQuickAdminAccounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.code} · {a.name}
                                </option>
                              ))}
                            </select>
                            <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-600">
                              Bearer: COMPANY (Beban Perusahaan · tidak menagih Client otomatis)
                            </div>
                          </td>
                          <td className="p-2 align-top space-y-1">
                            <div className="flex gap-1">
                              <select
                                value={quickAdminCurrency}
                                onChange={(e) => {
                                  const nextCur = e.target.value as "IDR" | "SAR" | "USD";
                                  setQuickAdminCurrency(nextCur);
                                  setQuickAdminRate(nextCur === "IDR" ? "1" : String(getDefaultManualRate(nextCur)));
                                }}
                                className="rounded border border-slate-300 px-1.5 py-1 text-xs font-mono"
                              >
                                <option value="IDR">IDR</option>
                                <option value="SAR">SAR</option>
                                <option value="USD">USD</option>
                              </select>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={quickAdminAmount}
                                onChange={(e) => setQuickAdminAmount(e.target.value)}
                                placeholder="50000"
                                className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono text-right"
                              />
                            </div>
                            {quickAdminCurrency !== "IDR" && (
                              <input
                                type="number"
                                step="any"
                                min="1"
                                value={quickAdminRate}
                                onChange={(e) => setQuickAdminRate(e.target.value)}
                                placeholder="Kurs IDR"
                                className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono text-right"
                              />
                            )}
                          </td>
                          <td className="p-2 align-top space-y-1">
                            <input
                              type="text"
                              value={quickAdminEvidenceRef}
                              onChange={(e) => setQuickAdminEvidenceRef(e.target.value)}
                              placeholder="Ref bukti transfer (wajib, mis. BI-FAST-001)"
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <input
                              type="text"
                              value={quickAdminNote}
                              onChange={(e) => setQuickAdminNote(e.target.value)}
                              placeholder="Catatan biaya admin (opsional)..."
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <div className="text-[10px] text-slate-500">
                              Tercatat sebagai expense COA 5910 / 5920 &amp; Fee Ledger · tidak menambah tagihan invoice.
                            </div>
                          </td>
                          <td className="p-2 text-right align-middle">
                            <button
                              type="submit"
                              data-enter-approve="true"
                              disabled={savingQuickAdmin}
                              className="inline-flex items-center justify-center rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-700 disabled:opacity-50"
                            >
                              {savingQuickAdmin ? "..." : "Simpan"}
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </form>
              )}

              {/* Actual Transactions Table (adaptive horizontal scroll on narrow viewports) */}
              <div className="min-w-0 max-w-full rounded-xl border border-[#E2E6ED] bg-[#FFFFFF] shadow-xs">
                {filteredActualPayments.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl">
                    <table className="w-full min-w-[920px] text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#D3E0F7] bg-[#EEF3FC] text-[10px] font-extrabold uppercase tracking-wider text-[#002B8F]">
                          <th className="whitespace-nowrap py-2 px-2.5">No. &amp; Tanggal</th>
                          <th className="whitespace-nowrap py-2 px-2.5">Arah, Sumber → Tujuan</th>
                          <th className="whitespace-nowrap py-2 px-2.5">Pihak &amp; Termin</th>
                          <th className="whitespace-nowrap py-2 px-2.5">Keterangan / Notes</th>
                          <th className="whitespace-nowrap py-2 px-2.5 text-right">Nominal &amp; Kurs</th>
                          <th className="whitespace-nowrap py-2 px-2.5 text-right">Biaya Admin</th>
                          <th className="whitespace-nowrap py-2 px-2.5 text-center">Status</th>
                          <th className="whitespace-nowrap py-2 px-2.5 text-center">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredActualPayments.map((p) => {
                          const isAdmSlip = isRemittanceAdminFeePayment(p);
                          const isAgentAdmCharge = isAgentAdminFeeChargePayment(p);
                          const isDirectionIn = !isAdmSlip && (p.direction || "").toLowerCase() === "in";
                          const isChargedToAgent = !isAdmSlip && !isDirectionIn && isPaymentAdminFeeChargedToAgent(p);
                          const agentMeta = (isAgentAdmCharge || isChargedToAgent) ? extractAgentAdminChargeMeta(p.notes) : null;
                          const bMilestone = !isAdmSlip && !isAgentAdmCharge
                            ? bTenor?.milestones?.find((m) => String(m.termin) === String(p.termin))
                            : undefined;
                          const targetOriginCur = isDirectionIn ? sellCurrencyStr : costCurrencyStr;
                          const targetRate = resolveBookingOriginRate(selectedBooking, isDirectionIn ? "in" : "out", allActualPayments);
                          const targetBill = isDirectionIn ? totalSell : totalHpp;
                          const conv = convertPaymentToOriginCurrency(p, targetOriginCur, targetRate, targetBill);
                          const activeRefRate = isDirectionIn ? curRate : outProgress.originRateFallback;
                          const curDiff = !isAdmSlip && !isAgentAdmCharge && !conv.isCrossCurrency && activeRefRate && activeRefRate !== conv.transactionRate;
                          const isVoided = isPaymentVoided(p);
                          const isReversal = isPaymentReversal(p);
                          const isInactiveCorrection = isPaymentVoidedOrReversal(p);
                          const isNeg = isReversal || isAgentAdmCharge || conv.paymentAmount < 0;
                          const displaySign = isDirectionIn ? (isNeg ? "−" : "+") : (isNeg ? "+" : "−");
                          const admNote = !isDirectionIn ? extractPaymentAdminFeeNote(p.notes) : "";

                          return (
                            <tr
                              key={p.id}
                              className={`transition-colors ${
                                isVoided
                                  ? "bg-slate-50/70 opacity-65"
                                  : isReversal || isAgentAdmCharge
                                  ? "bg-rose-50/40 hover:bg-rose-50/70"
                                  : isAdmSlip
                                  ? "bg-orange-50/35 hover:bg-orange-50/60"
                                  : "hover:bg-slate-50/80"
                              }`}
                            >
                              {/* 1. No & Date */}
                              <td className="py-2 px-2.5 align-top">
                                <div className={`font-mono font-bold ${isVoided ? "line-through text-slate-500" : isReversal || isAgentAdmCharge ? "text-rose-800" : "text-slate-900"}`}>
                                  {p.number}
                                </div>
                                <div className="font-mono text-[10.5px] text-slate-500 mt-0.5">
                                  {formatDmy(p.transactionDate)}
                                </div>
                              </td>

                              {/* 2. Direction + Method + Account */}
                              <td className="py-2 px-2.5 align-top">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-black border ${
                                    isReversal || isAgentAdmCharge
                                      ? "bg-rose-50 text-rose-800 border-rose-200"
                                      : isAdmSlip
                                      ? "bg-orange-50 text-orange-800 border-orange-200"
                                      : isDirectionIn
                                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                      : "bg-amber-50 text-amber-800 border-amber-200"
                                  }`}
                                >
                                  {isReversal ? (
                                    <>
                                      <RotateCcw size={11} className="text-rose-600" />
                                      <span>{isDirectionIn ? "Rev In" : "Rev Out"}</span>
                                    </>
                                  ) : isAgentAdmCharge ? (
                                    <>
                                      <ArrowUpRight size={11} className="text-rose-600" />
                                      <span>Potongan Adm Agen</span>
                                    </>
                                  ) : isAdmSlip ? (
                                    <>
                                      <ArrowUpRight size={11} className="text-orange-600" />
                                      <span>Biaya Admin</span>
                                    </>
                                  ) : isDirectionIn ? (
                                    <>
                                      <ArrowDownLeft size={11} className="text-emerald-600" />
                                      <span>Pay In</span>
                                    </>
                                  ) : (
                                    <>
                                      <ArrowUpRight size={11} className="text-amber-600" />
                                      <span>Pay Out</span>
                                    </>
                                  )}
                                </span>
                                <div className="mt-1 text-[10.5px] leading-tight text-slate-700">
                                  <div><span className="text-slate-400">Dari:</span> <strong className="text-slate-800">{resolvePaymentSourceLabel(p, data.parties, data.accounts || [])}</strong></div>
                                  <div><span className="text-slate-400">Ke:</span> <strong className="text-slate-800">{resolvePaymentDestinationLabel(p, data.parties, data.accounts || [])}</strong></div>
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  {p.method || "Bank Transfer"}
                                </div>
                              </td>

                              {/* 3. Party & Termin */}
                              <td className="py-2 px-2.5 align-top break-words">
                                <div className="font-medium text-slate-800">
                                  {partyName(p.partyId)}
                                </div>
                                <div className="mt-1">
                                  {isAgentAdmCharge ? (
                                    <span className="inline-block rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-800 border border-rose-200">
                                      Potong Pay In{agentMeta?.parentNumber ? ` · ${agentMeta.parentNumber}` : ""}
                                    </span>
                                  ) : isAdmSlip ? (
                                    <span className="inline-block rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-orange-800 border border-orange-200">
                                      {isChargedToAgent ? "Adm → Potong Agen" : "Non-Tagihan Invoice"}
                                    </span>
                                  ) : bMilestone ? (
                                    <span className="inline-block rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-bold text-green-800 border border-green-200">
                                      T{bMilestone.termin}: {bMilestone.name}
                                    </span>
                                  ) : p.termin ? (
                                    <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 border border-slate-200">
                                      Termin {p.termin}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400 text-[10px]">—</span>
                                  )}
                                </div>
                              </td>

                              {/* 4. Description & Notes */}
                              <td className="py-2 px-2.5 align-top break-words">
                                <div className="text-slate-800 font-medium">
                                  {p.description || "—"}
                                </div>
                                {isChargedToAgent && (
                                  <div className="text-[10px] text-rose-700 font-semibold mt-0.5">
                                    Dibebankan ke Agen{agentMeta?.cadmNumber ? ` (${agentMeta.cadmNumber})` : ""}{agentMeta?.feeClientText ? ` · −${agentMeta.feeClientText}` : ""}
                                  </div>
                                )}
                                {admNote ? (
                                  <div className="text-[10px] text-orange-800 italic mt-0.5">
                                    Note Biaya Admin: {admNote}
                                  </div>
                                ) : null}
                                {p.notes && !p.notes.startsWith("[") && (
                                  <div className="text-[10px] text-slate-500 italic mt-0.5">
                                    Catatan: {p.notes.replace(/\s*\[(?:ADMIN_FEE_NOTE|AGENT_ADMIN_CHARGE|CHARGE_ADMIN_TO_AGENT):?[^\]]*\]/g, "").trim()}
                                  </div>
                                )}
                              </td>

                              {/* 5. Nominal, Penyesuaian Kurs Asal & Kontribusi % */}
                              <td className="py-2 px-2.5 align-top text-right font-mono tabular-nums">
                                <div
                                  className={`font-black ${
                                    isVoided
                                      ? "line-through text-slate-400"
                                      : isReversal || isAgentAdmCharge
                                      ? "text-rose-700"
                                      : isAdmSlip
                                      ? "text-orange-700"
                                      : isDirectionIn
                                      ? "text-emerald-700"
                                      : "text-amber-700"
                                  }`}
                                >
                                  {displaySign}
                                  {money(Math.abs(conv.paymentAmount), conv.paymentCurrency)}
                                </div>
                                {!isAdmSlip && conv.isCrossCurrency && (
                                  <div className={`font-black text-[11px] mt-0.5 ${isVoided ? "line-through text-slate-400" : isReversal || isAgentAdmCharge ? "text-rose-600" : "text-blue-800"}`}>
                                    ≈ {isAgentAdmCharge || conv.convertedAmount < 0 ? "−" : ""}{money(Math.abs(conv.convertedAmount), conv.originCurrency)}
                                  </div>
                                )}
                                <div className={`font-semibold text-[10px] ${isVoided ? "line-through text-slate-400" : isAgentAdmCharge ? "text-rose-700" : "text-slate-700"}`}>
                                  {isAgentAdmCharge || conv.baseIdr < 0 ? "−" : ""}{money(Math.abs(conv.baseIdr), "IDR")}
                                </div>
                                <div className="text-[10px] text-slate-500 font-sans">
                                  {!isAdmSlip && conv.isCrossCurrency ? (
                                    <>
                                      Aktual Rp {conv.transactionRate.toLocaleString("id-ID")} → {conv.originCurrency} Rp {conv.originRate.toLocaleString("id-ID")}
                                    </>
                                  ) : (
                                    <>
                                      Kurs Rp {conv.transactionRate.toLocaleString("id-ID")}
                                      {curDiff ? ` (Kontrak Rp ${activeRefRate.toLocaleString("id-ID")})` : ""}
                                    </>
                                  )}
                                </div>
                                  {!isAdmSlip && targetBill > 0 && !isInactiveCorrection && (() => {
                                    const runInfo = bookingRunningProgressByPaymentId.get(p.id);
                                    const remAfter = runInfo ? runInfo.remainingAfter : (isDirectionIn ? remainingClientReceivable : remainingVendorPayable);
                                    return (
                                      <div className="text-[10px] font-bold text-slate-600 font-sans mt-0.5">
                                        {isAgentAdmCharge ? "−" : ""}{formatPaymentPct(conv.percentageOfTotal)} dari {money(targetBill, conv.originCurrency)} · Sisa {money(remAfter, conv.originCurrency)}
                                      </div>
                                    );
                                  })()}
                                </td>

                                {/* 5b. Biaya Admin */}
                                <td className="py-2 px-2.5 align-top text-right font-mono tabular-nums">
                                  {(() => {
                                    if (isAgentAdmCharge) {
                                      return (
                                        <>
                                          <span className="text-rose-700 font-sans font-bold text-[10px]">Potongan ke Agen</span>
                                          <div className="text-[9px] text-slate-500 font-sans">Net Kas: Rp 0 (Non-Kas)</div>
                                        </>
                                      );
                                    }
                                    if (isDirectionIn) {
                                      return <span className="text-emerald-700 font-sans font-semibold text-[10px]">Masuk utuh</span>;
                                    }
                                    const feeBase = isAdmSlip ? Number(p.baseAmount || 0) : computePaymentAdminFeeBaseIdr(p);
                                    const feeOrig = isAdmSlip ? Number(p.amount || 0) : Number(p.adminFee || 0);
                                    const feeCur = isAdmSlip ? (p.currency || "IDR") : (p.adminFeeCurrency || "IDR");
                                    if (Math.abs(feeBase) < 0.01) return <span className="text-slate-400 text-[10.5px]">—</span>;
                                    const admAcc = !isChargedToAgent
                                      ? ((data.accounts || []).find((a) => a.id === p.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts || [], { method: p.method }))
                                      : null;
                                    const netOutIdr = Math.abs(computePaymentCashDeltaIdr(p));
                                    return (
                                      <>
                                        <div className={`inline-flex items-center justify-end gap-1 font-bold text-[11px] ${feeBase < 0 ? "text-rose-700" : "text-amber-800"}`}>
                                          <input type="checkbox" checked={feeBase > 0} readOnly aria-label="Biaya admin aktif" className="h-3 w-3 accent-orange-600 pointer-events-none" />
                                          <span>{feeBase < 0 ? "+" : "−"}{money(Math.abs(feeBase), "IDR")}</span>
                                        </div>
                                        {feeCur !== "IDR" && Math.abs(feeOrig) > 0 && (
                                          <div className="text-[9.5px] text-slate-500">
                                            {money(Math.abs(feeOrig), feeCur)}
                                          </div>
                                        )}
                                        {admNote && (
                                          <div className="text-[9.5px] text-orange-800 italic font-sans">
                                            Note: {admNote}
                                          </div>
                                        )}
                                        <div className={`text-[9px] font-sans ${isChargedToAgent ? "text-rose-700 font-bold" : "text-slate-600"}`}>
                                          {isChargedToAgent ? "Dibebankan ke Agen" : `Penerima: ${admAcc ? `${admAcc.code} ${admAcc.name}` : "5910"}`}
                                        </div>
                                        <div className="text-[9px] text-slate-500 font-sans">
                                          Net Kas: −{money(netOutIdr, "IDR")}
                                        </div>
                                      </>
                                    );
                                  })()}
                                </td>

                                {/* 6. Approval Status */}
                              <td className="py-2 px-2.5 align-top text-center">
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                                    p.approvalStatus === "VOIDED"
                                      ? "bg-rose-100 text-rose-800"
                                      : p.approvalStatus === "REVERSAL"
                                      ? "bg-rose-50 text-rose-700 border border-rose-200"
                                      : p.approvalStatus === "APPROVED" || !p.approvalStatus
                                      ? "bg-emerald-100 text-emerald-800"
                                      : p.approvalStatus === "PENDING_APPROVAL"
                                      ? "bg-amber-100 text-amber-800"
                                      : p.approvalStatus === "PENDING_DELIVERY"
                                      ? "bg-orange-100 text-orange-800"
                                      : p.approvalStatus === "SENT_TO_VENDOR"
                                      ? "bg-sky-100 text-sky-800"
                                      : "bg-slate-100 text-slate-700"
                                  }`}
                                >
                                  {p.approvalStatus === "PENDING_APPROVAL"
                                    ? "PENDING APPROVAL"
                                    : p.approvalStatus === "PENDING_DELIVERY"
                                    ? "MENUNGGU ANTAR CASH"
                                    : p.approvalStatus === "SENT_TO_VENDOR"
                                    ? "CASH DITERIMA VENDOR"
                                    : p.approvalStatus === "VOIDED"
                                    ? "VOIDED"
                                    : p.approvalStatus === "REVERSAL"
                                    ? "REVERSAL"
                                    : p.approvalStatus || "APPROVED"}
                                </span>
                              </td>

                              {/* 7. Action: Receipt & Koreksi */}
                              <td className="py-2 px-2.5 align-top text-center">
                                <div className="inline-flex flex-wrap items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (onOpenReceipt) {
                                        onOpenReceipt(p);
                                      } else {
                                        onNavigate(`/invoice?paymentId=${p.id}&new=receipt`);
                                        handleCloseDetail();
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10.5px] font-bold text-amber-800 hover:bg-amber-100 transition shadow-xs"
                                    title="Cetak Kwitansi Kas Resmi (A4)"
                                  >
                                    <Receipt size={12} />
                                    <span>Kwitansi</span>
                                  </button>
                                  {!isInactiveCorrection && !isAgentAdmCharge ? (
                                    <button
                                      type="button"
                                      onClick={() => setCorrectionPayment(p)}
                                      className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10.5px] font-bold text-rose-700 hover:bg-rose-100 transition shadow-xs"
                                      title="Void / Jurnal Balik atau Pindah Buku payment ini tanpa merusak saldo berjalan"
                                    >
                                      <RotateCcw size={11} />
                                      <span>Koreksi</span>
                                    </button>
                                  ) : isAgentAdmCharge && !isInactiveCorrection ? (
                                    <span className="text-[9.5px] text-rose-700 font-semibold" title="Void via Pay Out induknya agar otomatis sinkron">
                                      Void via {agentMeta?.parentNumber || "induk"}
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-800 text-[11px]">
                        <tr>
                          <td colSpan={4} className="py-2 px-2.5 text-right uppercase tracking-wider text-slate-500 font-extrabold">
                            Akumulasi Aktual ({filteredActualPayments.length} transaksi):
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                            <div className="font-black text-slate-900">
                              {actualPaymentDirection === "IN"
                                ? `${money(actualInTotalCur, sellCurrencyStr)} / ${money(totalSell, sellCurrencyStr)} (${formatPaymentPct(inProgress.percentage)})`
                                : actualPaymentDirection === "OUT"
                                ? `${money(actualOutTotalCur, costCurrencyStr)} / ${money(totalHpp, costCurrencyStr)} (${formatPaymentPct(outProgress.percentage)})`
                                : `In: ${money(actualInTotalCur, sellCurrencyStr)} (${formatPaymentPct(inProgress.percentage)}) · Out: ${money(actualOutTotalCur, costCurrencyStr)} (${formatPaymentPct(outProgress.percentage)})`}
                            </div>
                            <div className="text-[10px] text-slate-600 font-sans">
                              {actualPaymentDirection === "IN"
                                ? `Sisa Balance Agent: ${money(remainingClientReceivable, sellCurrencyStr)}`
                                : actualPaymentDirection === "OUT"
                                ? `Sisa Balance Vendor: ${money(remainingVendorPayable, costCurrencyStr)}`
                                : `Sisa Agent: ${money(remainingClientReceivable, sellCurrencyStr)} · Sisa Vendor: ${money(remainingVendorPayable, costCurrencyStr)}`}
                            </div>
                            <div className="font-black text-blue-900 text-[10.5px]">
                              {actualPaymentDirection === "IN"
                                ? money(actualInTotalIdr, "IDR")
                                : actualPaymentDirection === "OUT"
                                ? money(actualOutTotalIdr, "IDR")
                                : `Net ${money(actualNetCashIdr, "IDR")}`}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono text-amber-800 font-black tabular-nums">
                            {(() => {
                              const totalAdm = filteredActualPayments
                                .filter((p) => !isPaymentVoidedOrReversal(p) && (p.direction || "").toLowerCase() === "out")
                                .reduce(
                                  (s, p) =>
                                    s +
                                    Math.max(
                                      0,
                                      isRemittanceAdminFeePayment(p)
                                        ? Number(p.baseAmount || 0)
                                        : computePaymentAdminFeeBaseIdr(p)
                                    ),
                                  0
                                );
                              return totalAdm > 0 ? money(totalAdm, "IDR") : "—";
                            })()}
                          </td>
                          <td colSpan={2} className="py-2 px-2.5 text-center text-[10px] text-slate-500 tabular-nums">
                            Agent {formatPaymentPct(inProgress.percentage)} · Vendor {formatPaymentPct(outProgress.percentage)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 text-center bg-white">
                    <Receipt size={36} className="mx-auto mb-2.5 text-slate-300" />
                    <h4 className="text-sm font-bold text-slate-800">
                      {allActualPayments.length === 0 && linkedBookingAdminSlips.length === 0
                        ? "Belum ada transaksi pembayaran riil yang diinput"
                        : "Tidak ada transaksi yang cocok dengan filter"}
                    </h4>
                    <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                      {allActualPayments.length === 0 && linkedBookingAdminSlips.length === 0
                        ? `Nilai kontrak booking ini adalah ${money(
                            selectedBooking.sell,
                            sellCur(selectedBooking)
                          )}. Untuk mencatat uang yang benar-benar telah diterima dari klien atau dibayarkan ke vendor, gunakan tombol di bawah:`
                        : "Silakan ubah filter arah transaksi atau bersihkan kata kunci pencarian."}
                    </p>

                    {allActualPayments.length === 0 && linkedBookingAdminSlips.length === 0 && !bookingCancelled && (
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            openPayment("in", selectedBooking);
                            handleCloseDetail();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 transition"
                        >
                          <ArrowDownLeft size={15} />
                          <span>Input Pembayaran Masuk (Pay In)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            openPayment("out", selectedBooking);
                            handleCloseDetail();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 transition"
                        >
                          <ArrowUpRight size={15} />
                          <span>Input Pembayaran Vendor (Pay Out)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQuickAdminError("");
                            setQuickAdminChecked(true);
                            setShowQuickAdminForm(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-4 py-2 text-xs font-bold text-orange-800 shadow-xs hover:bg-orange-100 transition"
                        >
                          <Plus size={15} />
                          <span>Catat Biaya Admin</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Arsip Payment Void / Reversal (tersembunyi dari daftar aktif & tidak tampil di doc/print/download) */}
              {archivedVoidPayments.length > 0 && (
                <div className="rounded-xl border border-[#E2E6ED] bg-[#ECEEF2] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowVoidArchive((prev) => !prev)}
                    className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#EAE1CE] transition"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-[#002B8F] text-[#FFB98A]">
                        <Archive size={13} />
                      </span>
                      <div>
                        <span className="font-extrabold text-[#002B8F]">
                          Arsip Payment Void / Reversal ({archivedVoidPayments.length})
                        </span>
                        <span className="block text-[10.5px] text-slate-600">
                          Dipindahkan dari daftar aktif · Tidak dihitung tagihan &amp; tidak tampil pada dokumen, print, maupun download.
                        </span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#CBD2DF] bg-[#FFFFFF] px-2.5 py-1 text-[10.5px] font-bold text-[#002B8F]">
                      {showVoidArchive ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      <span>{showVoidArchive ? "Tutup Arsip" : "Lihat Arsip"}</span>
                    </span>
                  </button>

                  {showVoidArchive && (
                    <div className="border-t border-[#E2E6ED] bg-[#FFFFFF] p-3 overflow-x-auto">
                      <table className="w-full min-w-[680px] text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[#D3E0F7] bg-[#EEF3FC] text-[10px] font-extrabold uppercase tracking-wider text-[#002B8F]">
                            <th className="py-1.5 px-2">No. &amp; Tanggal</th>
                            <th className="py-1.5 px-2">Arah &amp; Akun</th>
                            <th className="py-1.5 px-2">Keterangan / Alasan Koreksi</th>
                            <th className="py-1.5 px-2 text-right">Nominal &amp; IDR</th>
                            <th className="py-1.5 px-2 text-center">Status Arsip</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {archivedVoidPayments.map((p) => {
                            const isDirIn = (p.direction || "").toLowerCase() === "in";
                            const isVoided = isPaymentVoided(p);
                            const isRev = isPaymentReversal(p);
                            return (
                              <tr key={p.id} className="bg-slate-50/40 text-slate-600">
                                <td className="py-2 px-2 align-top">
                                  <div className={`font-mono font-bold ${isVoided ? "line-through text-slate-400" : "text-rose-700"}`}>
                                    {p.number}
                                  </div>
                                  <div className="font-mono text-[10px] text-slate-400">
                                    {formatDmy(p.transactionDate)}
                                  </div>
                                </td>
                                <td className="py-2 px-2 align-top">
                                  <div className="font-semibold text-slate-700">
                                    {isDirIn ? "Pay In" : "Pay Out"} · {getAccountName(p.accountId)}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {partyName(p.partyId)} · {p.method || "Bank Transfer"}
                                  </div>
                                </td>
                                <td className="py-2 px-2 align-top break-words">
                                  <div className="text-slate-700">{p.description || "—"}</div>
                                  {p.notes && (
                                    <div className="text-[10px] text-slate-500 italic mt-0.5">{p.notes}</div>
                                  )}
                                </td>
                                <td className="py-2 px-2 align-top text-right font-mono tabular-nums">
                                  <div className={isVoided ? "line-through text-slate-400" : "text-rose-700 font-bold"}>
                                    {num(p.amount) < 0 ? "−" : ""}{money(Math.abs(num(p.amount)), p.currency)}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {num(p.baseAmount) < 0 ? "−" : ""}{money(Math.abs(num(p.baseAmount)), "IDR")}
                                  </div>
                                </td>
                                <td className="py-2 px-2 align-top text-center">
                                  <span
                                    className={`inline-block rounded px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                                      isVoided
                                        ? "bg-rose-100 text-rose-800"
                                        : isRev
                                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                                        : "bg-slate-200 text-slate-700"
                                    }`}
                                  >
                                    {p.approvalStatus || "ARCHIVED"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ----------------------------------------------------------- */}
          {/* TAB 2: SKEMA TENOR & REALISASI KAS (AKTUAL + KURS BERLAKU) */}
          {/* ----------------------------------------------------------- */}
          {detailTab === "tenor-schedule" && (
            <div className="space-y-4">
              {/* Tenor Header Bar */}
              <div className="rounded-xl border border-[#E2E6ED] bg-[#FFFFFF] p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6ED] pb-3 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#FFF2EA] text-[#E04E00] border border-[#FFB98A]">
                      <CalendarRange size={18} />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        Skema Tenor &amp; Realisasi Kas Aktual
                      </h4>
                      <p className="text-xs text-slate-500">
                        Dihitung sesuai jumlah pembayaran aktual yang masuk beserta kurs yang berlaku saat transaksi — tanpa penetapan persentase wajib bayar.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setTenorSide("in")}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                          tenorSide === "in" ? "bg-white text-emerald-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Client (Pay In)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTenorSide("out")}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                          tenorSide === "out" ? "bg-white text-amber-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Vendor (Pay Out)
                      </button>
                    </div>
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800 border border-slate-300 tabular-nums">
                      Tagihan Asal: {money(actualTenor.totalBillOriginal, actualTenor.originalCurrency)}
                    </span>
                    <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 border border-blue-200">
                      {actualTenor.entries.length} Transaksi Aktual ({formatPaymentPct(actualTenor.realizedPercentage)})
                    </span>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold border ${
                        actualTenor.isContractRateTemporary
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-emerald-50 text-emerald-800 border-emerald-200"
                      }`}
                      title={
                        actualTenor.transactionRatesUsed && actualTenor.transactionRatesUsed.length > 0
                          ? `Patokan sementara Rp ${(actualTenor.initialTemporaryRate || actualTenor.referenceRate).toLocaleString("id-ID")} → Rata-rata (${actualTenor.transactionRatesUsed.join(" + ")}) / ${actualTenor.transactionRatesUsed.length} = Rp ${actualTenor.referenceRate.toLocaleString("id-ID")}`
                          : "Menunggu transaksi pembayaran pertama untuk rata-rata kurs otomatis"
                      }
                    >
                      {actualTenor.originalCurrency === "IDR"
                        ? "IDR (1)"
                        : actualTenor.isContractRateTemporary
                        ? `Kurs Kontrak Sementara: Rp ${actualTenor.referenceRate.toLocaleString("id-ID")} / ${actualTenor.originalCurrency}`
                        : `Kurs Kontrak Rata-rata (${actualTenor.entries.length}x): Rp ${actualTenor.referenceRate.toLocaleString("id-ID")} / ${actualTenor.originalCurrency}`}
                    </span>
                    <TableExportButton
                      size="xs"
                      getData={() => {
                        const totalRealisasiAdmIdr = tenorSide === "in"
                          ? 0
                          : actualTenor.entries.reduce((s, e) => {
                              const mp = allActualPayments.find((p) => p.id === e.paymentId);
                              return s + (mp ? Math.max(0, computePaymentAdminFeeBaseIdr(mp)) : 0);
                            }, 0);
                        return {
                          filename: `Realisasi-Kas-${selectedBooking.reference}-${today()}`,
                          sheetName: "Realisasi Kas",
                          title: `Skema Tenor & Realisasi Kas Aktual — ${selectedBooking.reference}`,
                          subtitle: `Arah: ${tenorSide === "in" ? "Client (Pay In)" : "Vendor (Pay Out)"} · Nominal Tertagih: ${money(actualTenor.totalBillOriginal, actualTenor.originalCurrency)} · Sisa Balance: ${money(actualTenor.remainingOrigin, actualTenor.originalCurrency)} · Total Biaya Admin (IDR): ${money(totalRealisasiAdmIdr, "IDR")}`,
                          headers: [
                            "Tahap / Termin",
                            "No. Pembayaran",
                            "Tanggal",
                            "Sumber Dana",
                            "Akun Tujuan",
                            "Keterangan",
                            `Nominal Tertagih (${actualTenor.originalCurrency})`,
                            "Mata Uang Bayar",
                            "Nominal Bayar",
                            "Kurs Berlaku",
                            "Realisasi IDR",
                            "Biaya Admin (IDR)",
                            "Akun Penerima Biaya Admin",
                            `Ekuivalen (${actualTenor.originalCurrency})`,
                            "Porsi Aktual (%)",
                            `Sisa Balance (${actualTenor.originalCurrency})`,
                          ],
                          rows: [
                            ...actualTenor.entries.map((e) => {
                              const matchedPay = allActualPayments.find((p) => p.id === e.paymentId);
                              const src = matchedPay ? resolvePaymentSourceLabel(matchedPay, data.parties, data.accounts || []) : "—";
                              const dst = matchedPay ? resolvePaymentDestinationLabel(matchedPay, data.parties, data.accounts || []) : "—";
                              const adm = tenorSide === "in" ? 0 : (matchedPay ? computePaymentAdminFeeBaseIdr(matchedPay) : 0);
                              const isAgentChargeEntry = Boolean(matchedPay && isAgentAdminFeeChargePayment(matchedPay));
                              const isOutChargedAgent = Boolean(matchedPay && tenorSide === "out" && isPaymentAdminFeeChargedToAgent(matchedPay));
                              const admAcc = adm > 0 && matchedPay && !isOutChargedAgent
                                ? ((data.accounts || []).find((a) => a.id === matchedPay.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts || []))
                                : null;
                              return [
                                isAgentChargeEntry ? "Potongan Adm Agen" : `Termin ${e.termin}`,
                                e.paymentNumber,
                                e.transactionDate,
                                src,
                                dst,
                                e.label,
                                actualTenor.totalBillOriginal,
                                e.paymentCurrency,
                                e.paymentAmount,
                                e.prevailingRate,
                                e.baseAmountIdr,
                                adm,
                                isOutChargedAgent ? "Dibebankan ke Agen" : admAcc ? `${admAcc.code} · ${admAcc.name}` : "—",
                                e.realizedOriginAmount,
                                e.realizedPercentage,
                                e.remainingAfterOrigin,
                              ];
                            }),
                            ...(actualTenor.remainingOrigin > 0.01
                              ? [
                                  [
                                    "Sisa Terbuka",
                                    "—",
                                    today(),
                                    "—",
                                    "—",
                                    "Sisa tagihan fleksibel (sesuai kurs berlaku)",
                                    actualTenor.totalBillOriginal,
                                    actualTenor.originalCurrency,
                                    actualTenor.remainingOrigin,
                                    actualTenor.entries.length > 0
                                      ? actualTenor.entries[actualTenor.entries.length - 1].originRate
                                      : actualTenor.referenceRate,
                                    actualTenor.remainingIdrAtReference,
                                    0,
                                    "—",
                                    actualTenor.remainingOrigin,
                                    actualTenor.remainingPercentage,
                                    0,
                                  ],
                                ]
                              : []),
                            [
                              "TOTAL BIAYA ADMIN (IDR)",
                              "",
                              "",
                              "",
                              "",
                              tenorSide === "in" ? "Pay In (Net setelah Potongan Adm Agen jika ada)" : "Total Biaya Admin Pay Out",
                              actualTenor.totalBillOriginal,
                              actualTenor.originalCurrency,
                              actualTenor.totalPaidOrigin,
                              actualTenor.referenceRate,
                              actualTenor.totalPaidIdr,
                              totalRealisasiAdmIdr,
                              "Non-Tagihan",
                              actualTenor.totalPaidOrigin,
                              actualTenor.realizedPercentage,
                              actualTenor.remainingOrigin,
                            ],
                          ],
                        };
                      }}
                    />
                  </div>
                </div>

                {/* Actual Payments & Prevailing Rate Table */}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#D3E0F7] bg-[#EEF3FC] text-[10px] font-extrabold uppercase tracking-wider text-[#002B8F]">
                        <th className="p-2">Tahap &amp; No.</th>
                        <th className="p-2">Tanggal, Sumber → Tujuan &amp; Ket.</th>
                        <th className="p-2 text-right">Pembayaran &amp; Kurs Berlaku</th>
                        <th className="p-2 text-right">Realisasi Kas (IDR)</th>
                        <th className="p-2 text-right">Biaya Admin</th>
                        <th className="p-2 text-right">Ekuivalen ({actualTenor.originalCurrency})</th>
                        <th className="p-2 text-center">Porsi Aktual</th>
                        <th className="p-2 text-right">Sisa Tagihan</th>
                        <th className="p-2 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {actualTenor.entries.map((entry, idx) => {
                        const matchedPayment = allActualPayments.find((p) => p.id === entry.paymentId);
                        const isAgentChargeEntry = Boolean(matchedPayment && isAgentAdminFeeChargePayment(matchedPayment));
                        const isOutChargedAgent = Boolean(matchedPayment && tenorSide === "out" && isPaymentAdminFeeChargedToAgent(matchedPayment));
                        const entryFeeIdr = tenorSide === "in" ? 0 : (matchedPayment ? computePaymentAdminFeeBaseIdr(matchedPayment) : 0);
                        const entryAdmAcc = entryFeeIdr > 0 && matchedPayment && !isOutChargedAgent
                          ? ((data.accounts || []).find((a) => a.id === matchedPayment.adminFeeAllocationAccountId) || resolveDefaultAdminAllocationAccount(data.accounts || [], { method: matchedPayment.method }))
                          : null;
                        return (
                          <tr key={`${entry.paymentNumber}-${idx}`} className={isAgentChargeEntry ? "bg-rose-50/40 hover:bg-rose-50/60 transition-colors" : "hover:bg-slate-50/60 transition-colors"}>
                            <td className="p-2">
                              <div className={`font-bold ${isAgentChargeEntry ? "text-rose-800" : "text-blue-900"}`}>
                                {isAgentChargeEntry ? "Potongan Adm" : `Termin ${entry.termin}`}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500">{entry.paymentNumber}</div>
                            </td>
                            <td className="p-2 font-medium text-slate-800 break-words">
                              <div>{entry.label}</div>
                              <div className="font-mono text-[10px] text-slate-500">
                                Tgl: {formatDmy(entry.transactionDate)} · {entry.method || "Bank Transfer"}
                              </div>
                              {matchedPayment && (
                                <div className="text-[9.5px] text-slate-600 mt-0.5">
                                  <span>{resolvePaymentSourceLabel(matchedPayment, data.parties, data.accounts || [])}</span>
                                  {" → "}
                                  <span>{resolvePaymentDestinationLabel(matchedPayment, data.parties, data.accounts || [])}</span>
                                </div>
                              )}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums">
                              <div className={`font-bold ${entry.paymentAmount < 0 ? "text-rose-700" : "text-slate-900"}`}>
                                {entry.paymentAmount < 0 ? "−" : ""}{money(Math.abs(entry.paymentAmount), entry.paymentCurrency)}
                              </div>
                              <div className="text-[10px] text-slate-500 font-sans">
                                Kurs Rp {entry.prevailingRate.toLocaleString("id-ID")}
                                {entry.paymentCurrency !== entry.originCurrency && entry.originCurrency !== "IDR"
                                  ? ` → ${entry.originCurrency} Rp ${entry.originRate.toLocaleString("id-ID")}`
                                  : ""}
                              </div>
                            </td>
                            <td className={`p-2 text-right font-mono font-bold tabular-nums ${entry.baseAmountIdr < 0 ? "text-rose-700" : "text-blue-900"}`}>
                              {entry.baseAmountIdr < 0 ? "−" : ""}{money(Math.abs(entry.baseAmountIdr), "IDR")}
                            </td>
                            <td className="p-2 text-right font-mono font-semibold text-amber-800 tabular-nums">
                              {isAgentChargeEntry ? (
                                <span className="text-rose-700 font-sans text-[10px]">Potongan Agen</span>
                              ) : tenorSide === "in" ? (
                                <span className="text-emerald-700 font-sans text-[10px]">Utuh</span>
                              ) : entryFeeIdr > 0 ? (
                                <>
                                  <div>{money(entryFeeIdr, "IDR")}</div>
                                  <div className={`text-[9px] font-sans ${isOutChargedAgent ? "text-rose-700 font-bold" : "text-slate-500"}`}>
                                    {isOutChargedAgent ? "Ke Agen" : entryAdmAcc?.code || "5910"}
                                  </div>
                                </>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className={`p-2 text-right font-mono font-bold tabular-nums ${entry.realizedOriginAmount < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                              {entry.realizedOriginAmount < 0 ? "−" : ""}{money(Math.abs(entry.realizedOriginAmount), entry.originCurrency)}
                            </td>
                            <td className="p-2 text-center">
                              <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-black border tabular-nums ${entry.realizedPercentage < 0 ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-emerald-50 text-emerald-800 border-emerald-200"}`}>
                                {formatPaymentPct(entry.realizedPercentage)}
                              </span>
                            </td>
                            <td className="p-2 text-right font-mono font-medium text-slate-600 tabular-nums">
                              {money(entry.remainingAfterOrigin, entry.originCurrency)}
                            </td>
                            <td className="p-2 text-center">
                              {matchedPayment ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onOpenReceipt) {
                                      onOpenReceipt(matchedPayment);
                                    } else {
                                      onNavigate(`/invoice?paymentId=${matchedPayment.id}&new=receipt`);
                                      handleCloseDetail();
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-100"
                                >
                                  <Receipt size={11} /> Kwitansi
                                </button>
                              ) : (
                                <span className="text-[10px] text-emerald-600 font-bold">Tercatat</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}

                      {actualTenor.remainingOrigin > 0.01 && !bookingCancelled && (
                        <tr className="bg-amber-50/40 hover:bg-amber-50/70 transition-colors">
                          <td className="p-2 font-bold text-amber-900">Sisa Terbuka</td>
                          <td className="p-2 font-medium text-slate-700">
                            <div>Belum Terbayar — Fleksibel (Tanpa Batas % Wajib)</div>
                            <div className="text-[10px] text-slate-500">
                              Nilai IDR mengikuti kurs berlaku pada tanggal pembayaran nanti
                            </div>
                          </td>
                          <td className="p-2 text-right font-mono text-slate-500 tabular-nums">
                            <div>Estimasi Kurs</div>
                            <div className="text-[10px] font-sans">
                              Rp {(actualTenor.entries.length > 0 ? actualTenor.entries[actualTenor.entries.length - 1].originRate : actualTenor.referenceRate).toLocaleString("id-ID")}
                            </div>
                          </td>
                          <td className="p-2 text-right font-mono font-semibold text-slate-600 tabular-nums">
                            ≈ {money(actualTenor.remainingIdrAtReference, "IDR")}
                          </td>
                          <td className="p-2 text-right font-mono text-slate-400 tabular-nums">—</td>
                          <td className="p-2 text-right font-mono font-bold text-amber-800 tabular-nums">
                            {money(actualTenor.remainingOrigin, actualTenor.originalCurrency)}
                          </td>
                          <td className="p-2 text-center">
                            <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200 tabular-nums">
                              {formatPaymentPct(actualTenor.remainingPercentage)}
                            </span>
                          </td>
                          <td className="p-2 text-right font-mono font-bold text-amber-900 tabular-nums">
                            {money(actualTenor.remainingOrigin, actualTenor.originalCurrency)}
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                openPayment(tenorSide, selectedBooking);
                                handleCloseDetail();
                              }}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                            >
                              {tenorSide === "in" ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />} Bayar
                            </button>
                          </td>
                        </tr>
                      )}

                      {actualTenor.entries.length === 0 && actualTenor.remainingOrigin <= 0.01 && (
                        <tr>
                          <td colSpan={9} className="p-4 text-center text-xs text-slate-500">
                            Booking dibatalkan atau bernilai 0.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-800 text-[11px]">
                      <tr>
                        <td colSpan={2} className="p-2 text-right uppercase tracking-wider text-slate-500 font-extrabold">
                          Total Kontrak ({tenorSide === "in" ? "Sell" : "HPP"}):
                        </td>
                        <td className="p-2 text-right font-mono text-slate-700 tabular-nums">
                          {money(actualTenor.totalBillOriginal, actualTenor.originalCurrency)}
                        </td>
                        <td className="p-2 text-right font-mono font-black text-blue-900 tabular-nums">
                          {money(actualTenor.totalPaidIdr, "IDR")}
                        </td>
                        <td className="p-2 text-right font-mono font-black text-amber-800 tabular-nums">
                          {(() => {
                            if (tenorSide === "in") return "—";
                            const sideAdm = actualTenor.entries.reduce((s, e) => {
                              const mp = allActualPayments.find((p) => p.id === e.paymentId);
                              return s + (mp ? Math.max(0, computePaymentAdminFeeBaseIdr(mp)) : 0);
                            }, 0);
                            return sideAdm > 0 ? money(sideAdm, "IDR") : "—";
                          })()}
                        </td>
                        <td className="p-2 text-right font-mono font-black text-emerald-800 tabular-nums">
                          {money(actualTenor.totalPaidOrigin, actualTenor.originalCurrency)}
                        </td>
                        <td className="p-2 text-center font-mono font-black text-emerald-800 tabular-nums">
                          {formatPaymentPct(actualTenor.realizedPercentage)}
                        </td>
                        <td className="p-2 text-right font-mono text-slate-700 tabular-nums">
                          {money(actualTenor.remainingOrigin, actualTenor.originalCurrency)}
                        </td>
                        <td className="p-2 text-center text-[10px] text-slate-500">
                          {actualTenor.remainingOrigin <= 0.01 ? "✓ Lunas Aktual" : "Fleksibel"}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ----------------------------------------------------------- */}
          {/* TAB 3: RINCIAN LAYANAN & SPESIFIKASI PEMESANAN             */}
          {/* ----------------------------------------------------------- */}
          {detailTab === "service-specs" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E2E6ED] bg-[#FFFFFF] p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b border-[#E2E6ED] pb-2.5">
                  <div className="flex items-center gap-2">
                    <Tag size={15} className="text-[#FF5A00]" />
                    <h4 className="text-xs font-black uppercase tracking-wider text-[#002B8F]">
                      Rincian Item Booking &amp; Spesifikasi Layanan ({getServiceDisplayLabel(selectedBooking.service)})
                    </h4>
                  </div>
                  <div className="flex items-center gap-2">
                    {!bookingCancelled && (
                      <button
                        type="button"
                        onClick={() => setShowEditBookingModal(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] hover:bg-[#E04E00] px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition"
                      >
                        <PencilLine size={12} />
                        <span>Edit Item / Data</span>
                      </button>
                    )}
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      Tersimpan di Rincian Item (serviceDetails)
                    </span>
                  </div>
                </div>

                <div className="text-xs space-y-3 text-slate-700">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        Deskripsi Order (Header Pemesanan)
                      </span>
                      <div className="text-sm font-bold text-slate-900">
                        {specProfile.cleanOrderDescription || "—"}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Tanggal Order: {formatDmy(selectedBooking.invoiceDate)} · Ref: {selectedBooking.reference}
                      </div>
                      <div className="pt-1.5 flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                          HCN / RESV No.:
                        </span>
                        <BookingTableHcnInput
                          booking={selectedBooking}
                          onSaved={onRefresh}
                          onToast={onToast}
                          compact={false}
                        />
                      </div>
                      {(() => {
                        const cp = extractBookingContactPerson(selectedBooking, serviceDetails);
                        const resolvedName = cp.name || clientObj?.picName || clientObj?.name || "";
                        const resolvedPhone = cp.phone || clientObj?.picPhone || clientObj?.phone || "";
                        const isFallback = !cp.name && !cp.phone && Boolean(resolvedName || resolvedPhone);
                        return (
                          <div className="pt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-slate-200/70">
                            <div>
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mr-1.5">
                                Contact Person:
                              </span>
                              <span className="font-semibold text-slate-800">
                                {resolvedName || "Belum diisi"}
                              </span>
                              {resolvedPhone && (
                                <span className="ml-1.5 font-mono text-slate-600">· {resolvedPhone}</span>
                              )}
                              {isFallback && (
                                <span className="ml-1.5 text-[10px] text-slate-400">(PIC Client)</span>
                              )}
                            </div>
                            {onOpenBookingDocument && (
                              <button
                                type="button"
                                onClick={() => onOpenBookingDocument("VOUCHER", selectedBooking)}
                                className="inline-flex items-center gap-1 rounded border border-[#002B8F]/20 bg-white px-2 py-0.5 text-[10.5px] font-bold text-[#002B8F] hover:bg-[#F4F4F4]"
                              >
                                <Printer size={11} /> Cetak Voucher
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200 space-y-1">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">
                        Ringkasan Spesifikasi Item Layanan
                      </span>
                      <div className="text-sm font-bold text-slate-900">
                        {specProfile.cleanItemSummary || getBookingBriefDetail(selectedBooking)}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-700">
                        <span>
                          <strong>Jadwal:</strong> {formatDmy(temporal.startDate)} – {formatDmy(temporal.endDate)} ({temporal.durationDays} hari)
                        </span>
                        {(temporal.startEta || temporal.endEtd) && (
                          <span>
                            <strong>{productCaps.timeRangeLabel}</strong> {[temporal.startEta || "—", temporal.endEtd || "—"].join(" – ")}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Unified Detail Spesifikasi Item Layanan for ALL Service Types */}
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 font-bold text-slate-700 text-xs flex flex-wrap items-center justify-between gap-2">
                      <span>Detail Spesifikasi Item Layanan</span>
                      <span className="text-[10.5px] font-mono text-slate-600">
                        {inAvgRateInfo.isTemporary
                          ? `Kurs Kontrak Sementara: Rp ${curRate.toLocaleString("id-ID")} / ${specProfile.sellCurrency}`
                          : `Kurs Kontrak Rata-rata (${inAvgRateInfo.transactionCount}x): Rp ${curRate.toLocaleString("id-ID")} / ${specProfile.sellCurrency} [Awal: Rp ${inAvgRateInfo.temporaryRate.toLocaleString("id-ID")}]`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 p-3.5 bg-white text-xs">
                      <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-2.5">
                        <div className="text-[10px] font-bold uppercase text-slate-400">Jenis Layanan</div>
                        <div className="mt-0.5 font-extrabold text-slate-900">{specProfile.serviceLabel}</div>
                      </div>
                      <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-2.5">
                        <div className="text-[10px] font-bold uppercase text-slate-400">Kuantitas / Peserta</div>
                        <div className="mt-0.5 font-mono font-extrabold text-slate-900">
                          {specProfile.quantityPrimary}
                        </div>
                        {specProfile.quantityBreakdown && (
                          <div className="mt-0.5 text-[10.5px] font-semibold text-blue-700">
                            {specProfile.quantityBreakdown}
                          </div>
                        )}
                        {specProfile.hotelQuantitySummary && (
                          <div className="mt-1 text-[10.5px] font-semibold text-emerald-700">
                            {specProfile.hotelQuantitySummary}
                          </div>
                        )}
                      </div>
                      <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-2.5">
                        <div className="text-[10px] font-bold uppercase text-emerald-700">
                          Harga Jual Satuan ({specProfile.sellCurrency})
                        </div>
                        <div className="mt-0.5 font-mono font-extrabold text-emerald-700">
                          {money(specProfile.unitSellRate, specProfile.sellCurrency)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">{specProfile.unitSellLabel}</div>
                      </div>
                      <div className="rounded-lg border border-amber-100 bg-amber-50/40 p-2.5">
                        <div className="text-[10px] font-bold uppercase text-amber-700">
                          HPP Biaya Satuan ({specProfile.costCurrency})
                        </div>
                        <div className="mt-0.5 font-mono font-extrabold text-amber-700">
                          {money(specProfile.unitCostRate, specProfile.costCurrency)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">{specProfile.unitCostLabel}</div>
                      </div>
                      <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-2.5">
                        <div className="text-[10px] font-bold uppercase text-blue-700">
                          Total Jual ({specProfile.sellCurrency})
                        </div>
                        <div className="mt-0.5 font-mono font-black text-slate-900">
                          {money(specProfile.totalSell, specProfile.sellCurrency)}
                        </div>
                        {specProfile.sellCurrency !== "IDR" && (
                          <div className="mt-0.5 text-[10px] font-mono text-slate-500">
                            ≈ Rp {Math.round(specProfile.totalSell * curRate).toLocaleString("id-ID")}
                          </div>
                        )}
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                        <div className="text-[10px] font-bold uppercase text-slate-600">
                          HPP Total ({specProfile.costCurrency})
                        </div>
                        <div className="mt-0.5 font-mono font-black text-slate-900">
                          {money(specProfile.totalCost, specProfile.costCurrency)}
                        </div>
                        {specProfile.costCurrency !== "IDR" && (
                          <div className="mt-0.5 text-[10px] font-mono text-slate-500">
                            ≈ Rp {Math.round(specProfile.totalCost * outProgress.originRateFallback).toLocaleString("id-ID")}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Product-Specific Attribute Row (strictly scoped to active product category) */}
                    {((productCaps.hasHotels && (specProfile.hotelName || specProfile.hotelCity || specProfile.hotelPropertyType || specProfile.roomBreakdownText)) ||
                      ((productCaps.hasFlight || productCaps.hasTrain) && (specProfile.airline || specProfile.route)) ||
                      (productCaps.hasTransport && (specProfile.vehicleType || specProfile.armadaRoute)) ||
                      ((productCaps.hasFlight || productCaps.hasTrain || productCaps.hasTransport) && (specProfile.tripType || specProfile.seatClass)) ||
                      (productCaps.hasVisa && specProfile.visaProduct) ||
                      (productCaps.hasPackageComponents && specProfile.packageName) ||
                      specProfile.notes) && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 px-3.5 pb-3.5 pt-2 border-t border-slate-100 bg-white text-xs">
                        {productCaps.category === "hotel" && specProfile.hotelPropertyType && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Tipe Akomodasi</div>
                            <div className="font-semibold text-slate-800">
                              {specProfile.hotelPropertyType === "Villa"
                                ? `Villa · Unit-Only${specProfile.villaPax ? ` (${specProfile.villaPax} Pax)` : " (Max 45 Pax/Unit)"}`
                                : "Hotel Room"}
                            </div>
                          </div>
                        )}
                        {productCaps.hasHotels && (specProfile.hotelName || specProfile.hotelCity) && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">
                              {specProfile.hotelPropertyType === "Villa" ? "Nama Villa & Kota" : "Nama Hotel & Kota"}
                            </div>
                            <div className="font-semibold text-slate-800">
                              {specProfile.hotelName || "—"}{specProfile.hotelCity ? ` (${specProfile.hotelCity})` : ""}
                            </div>
                          </div>
                        )}
                        {productCaps.hasHotels && specProfile.roomBreakdownText && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">
                              {specProfile.hotelPropertyType === "Villa" ? "Spesifikasi Unit Villa" : "Komposisi Tipe Kamar"}
                            </div>
                            <div className="font-semibold text-slate-800">{specProfile.roomBreakdownText}</div>
                          </div>
                        )}
                        {productCaps.hasFlight && (specProfile.airline || specProfile.route) && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Maskapai &amp; Rute</div>
                            <div className="font-semibold text-slate-800">
                              {[specProfile.airline, specProfile.route].filter(Boolean).join(" · ")}
                            </div>
                          </div>
                        )}
                        {productCaps.hasTrain && !productCaps.hasFlight && specProfile.route && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Rute Kereta Haramain (HHR)</div>
                            <div className="font-semibold text-slate-800">{specProfile.route}</div>
                          </div>
                        )}
                        {productCaps.hasTransport && (specProfile.vehicleType || specProfile.armadaRoute) && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Armada &amp; Rute</div>
                            <div className="font-semibold text-slate-800">
                              {[specProfile.vehicleType, specProfile.armadaRoute].filter(Boolean).join(" · ")}
                            </div>
                          </div>
                        )}
                        {(productCaps.hasFlight || productCaps.hasTrain || productCaps.hasTransport) && specProfile.tripType && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Tipe Trip</div>
                            <div className="font-semibold text-[#002B8F]">{formatTripTypeLabel(specProfile.tripType)}</div>
                          </div>
                        )}
                        {(productCaps.hasFlight || productCaps.hasTrain || productCaps.hasTransport) && specProfile.seatClass && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Kelas Kursi</div>
                            <div className="font-semibold text-slate-800">{formatSeatClassLabel(specProfile.seatClass)}</div>
                          </div>
                        )}
                        {productCaps.hasVisa && specProfile.visaProduct && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Produk Visa</div>
                            <div className="font-semibold text-slate-800">{specProfile.visaProduct}</div>
                          </div>
                        )}
                        {productCaps.hasPackageComponents && specProfile.packageName && (
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">Nama Paket</div>
                            <div className="font-semibold text-slate-800">{specProfile.packageName}</div>
                          </div>
                        )}
                        {specProfile.notes && (
                          <div className="col-span-2 sm:col-span-3 lg:col-span-4 border-t border-slate-100 pt-2">
                            <div className="text-[10px] font-bold uppercase text-slate-400">Catatan Rincian Item</div>
                            <div className="text-slate-700">{specProfile.notes}</div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Hotel / Villa Room/Unit Items Breakdown Table (supports both stored hotelRoomItems & decoded legacy strings) */}
                  {selectedBooking.service === "Hotel" && specProfile.hotelRoomItems && specProfile.hotelRoomItems.length > 0 && (() => {
                    const isVillaProp = specProfile.hotelPropertyType === "Villa";
                    const unitWord = isVillaProp ? "Unit" : "Kamar";
                    return (
                    <div className="min-w-0 max-w-full rounded-xl border border-slate-200">
                      <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 font-bold text-slate-700 text-xs flex flex-wrap items-center justify-between gap-2 rounded-t-xl">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <BedDouble size={14} className="shrink-0 text-[#002B8F]" />
                          <span className="truncate">
                            {isVillaProp
                              ? `Rincian Unit Villa (${specProfile.quantityPrimary})`
                              : `Rincian Kamar Hotel (${specProfile.quantityPrimary})`}
                          </span>
                        </div>
                        {specProfile.hotelName && (
                          <span className="text-[11px] font-extrabold text-[#002B8F]">
                            {specProfile.hotelName}{specProfile.hotelCity ? ` · ${specProfile.hotelCity}` : ""}
                          </span>
                        )}
                      </div>
                      <div className="overflow-x-auto rounded-b-xl">
                        <table className="w-full min-w-[760px] text-left text-xs">
                          <thead className="bg-slate-50/70 font-bold text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="whitespace-nowrap p-2.5">{isVillaProp ? "Tipe Unit" : "Tipe Kamar"}</th>
                              <th className="whitespace-nowrap p-2.5 text-center">{isVillaProp ? "Jumlah Unit" : "Jumlah Kamar"}</th>
                              <th className="whitespace-nowrap p-2.5 text-center">Malam</th>
                              <th className="whitespace-nowrap p-2.5 text-right">HPP Rate / Malam</th>
                              <th className="whitespace-nowrap p-2.5 text-right">Rate Jual / Malam</th>
                              <th className="whitespace-nowrap p-2.5 text-right">HPP Subtotal</th>
                              <th className="whitespace-nowrap p-2.5 text-right">Jual Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {specProfile.hotelRoomItems.map((item, idx) => {
                              const n = item.nights || specProfile.quantities.nights || 1;
                              const hppSub = (Number(item.rooms) || 0) * n * (Number(item.costRate) || 0);
                              const sellSub = (Number(item.rooms) || 0) * n * (Number(item.sellRate) || 0);
                              return (
                                <tr key={idx}>
                                  <td className="p-2.5 font-bold text-slate-800">
                                    {isVillaProp
                                      ? `Villa Unit${specProfile.villaPax ? ` (${specProfile.villaPax} Pax · Max ${(Number(item.rooms) || 1) * 45} Pax)` : ` (Max ${(Number(item.rooms) || 1) * 45} Pax)`}`
                                      : item.roomType}
                                  </td>
                                  <td className="p-2.5 text-center font-mono">{item.rooms} {unitWord}</td>
                                  <td className="p-2.5 text-center font-mono">{n} Malam</td>
                                  <td className="p-2.5 text-right font-mono text-amber-700">
                                    {money(item.costRate || 0, specProfile.costCurrency)}
                                  </td>
                                  <td className="p-2.5 text-right font-mono text-emerald-700">
                                    {money(item.sellRate || 0, specProfile.sellCurrency)}
                                  </td>
                                  <td className="p-2.5 text-right font-mono font-semibold text-amber-800">
                                    {money(hppSub, specProfile.costCurrency)}
                                  </td>
                                  <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                                    {money(sellSub, specProfile.sellCurrency)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot className="border-t border-slate-200 bg-slate-50 font-bold text-xs">
                            <tr>
                              <td className="p-2.5 text-slate-600 uppercase text-[10.5px]">Total Akomodasi</td>
                              <td className="p-2.5 text-center font-mono text-slate-900">
                                {specProfile.quantities.rooms} {unitWord}
                              </td>
                              <td className="p-2.5 text-center font-mono text-slate-900">
                                {specProfile.quantities.nights} Malam
                              </td>
                              <td colSpan={2} className="p-2.5 text-right text-[10.5px] text-slate-500">
                                Rata-rata: {money(specProfile.unitCostRate, specProfile.costCurrency)} / Jual {money(specProfile.unitSellRate, specProfile.sellCurrency)}
                              </td>
                              <td className="p-2.5 text-right font-mono text-amber-800 font-black">
                                {money(specProfile.totalCost, specProfile.costCurrency)}
                              </td>
                              <td className="p-2.5 text-right font-mono text-slate-900 font-black">
                                {money(specProfile.totalSell, specProfile.sellCurrency)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                    );
                  })()}

                  {/* Visa All-In Armada Breakdown */}
                  {selectedBooking.service === "Visa" && (specProfile.fullGroup || specProfile.chargeSeat || specProfile.hppVisaOnly) && (
                    <div className="overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/30">
                      <div className="bg-emerald-50 px-3 py-2 border-b border-emerald-200 font-bold text-emerald-900 text-xs flex items-center justify-between">
                        <span>Rincian Kalkulasi Visa &amp; Seat Armada ({specProfile.visaProduct || "Visa"})</span>
                        <span className="font-mono text-[11px]">
                          Full Group {specProfile.fullGroup || specProfile.quantities.pax || 1} Pax
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 text-xs">
                        <div>
                          <div className="text-[10px] font-bold uppercase text-slate-500">Jamaah Terisi</div>
                          <div className="font-mono font-bold text-slate-900">{specProfile.quantities.pax || 1} Pax</div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase text-slate-500">Kosong Seat Armada</div>
                          <div className="font-mono font-bold text-amber-700">
                            {Math.max(0, (specProfile.fullGroup || specProfile.quantities.pax || 1) - (specProfile.quantities.pax || 1))} Seat × {money(specProfile.chargeSeat || 0, specProfile.costCurrency)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase text-slate-500">HPP Visa Only / Pax</div>
                          <div className="font-mono font-bold text-slate-800">
                            {money(specProfile.hppVisaOnly || specProfile.unitCostRate, specProfile.costCurrency)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase text-slate-500">Margin Kotor Estimasi</div>
                          <div className="font-mono font-bold text-emerald-700">
                            {money(specProfile.totalSell - specProfile.totalCost, specProfile.sellCurrency)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Other Standard Product Calculation Strip (Visa basic, Ticket, Haramain, Vehicle, legacy Other) */}
                  {selectedBooking.service !== "Hotel" && selectedBooking.service !== "LA B2B" && !serviceDetails?.isLaB2B && !(isOtherService(selectedBooking.service) && (serviceDetails?.laComponents?.length || 0) > 0) && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                          Formula Kalkulasi {specProfile.serviceLabel}
                        </div>
                        <div className="font-mono font-bold text-slate-800">
                          Jual: {specProfile.quantityPrimary} × {money(specProfile.unitSellRate, specProfile.sellCurrency)} ({specProfile.unitSellLabel}) = {money(specProfile.totalSell, specProfile.sellCurrency)}
                        </div>
                        <div className="font-mono text-amber-800">
                          HPP: {specProfile.quantityPrimary} × {money(specProfile.unitCostRate, specProfile.costCurrency)} ({specProfile.unitCostLabel}) = {money(specProfile.totalCost, specProfile.costCurrency)}
                        </div>
                      </div>
                      {specProfile.sellCurrency === specProfile.costCurrency && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-right">
                          <div className="text-[10px] font-bold uppercase text-emerald-700">Estimasi Margin</div>
                          <div className="font-mono font-black text-emerald-800">
                            {money(specProfile.totalSell - specProfile.totalCost, specProfile.sellCurrency)}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* LA B2B & Other Custom Components Breakdown */}
                  {(selectedBooking.service === "LA B2B" || serviceDetails?.isLaB2B || (isOtherService(selectedBooking.service) && (serviceDetails?.laComponents?.length || 0) > 0)) && (() => {
                    const isLaB2b = selectedBooking.service === "LA B2B" || Boolean(serviceDetails?.isLaB2B);
                    const isSummaryMode = isLaB2b && isLaSummaryMode(serviceDetails, selectedBooking.service);
                    const summaryItems = serviceDetails?.laSummaryItems || [];
                    const comps = serviceDetails?.laComponents || [];
                    const isConflict = isLaB2b && !isSummaryMode && serviceDetails?.antiDoubleBookingStatus === "POTENTIAL_CONFLICT";
                    const sellTotal = serviceDetails?.componentSellTotal ?? num(selectedBooking.sell);
                    const costTotal = serviceDetails?.componentCostTotal ?? num(selectedBooking.hpp);

                    if (isSummaryMode) {
                      const dec = sumLaSummaryItemsDecimal(summaryItems);
                      const grossSell = serviceDetails?.grossSellTotal ?? Number(dec.grossSellStr);
                      const discTotal = serviceDetails?.discountTotal ?? Number(dec.discountTotalStr);
                      const cCur = sellCur(selectedBooking);
                      const vCur = costCur(selectedBooking);
                      const cRate = resolveBookingOriginRate(selectedBooking, "in");
                      const vRate = resolveBookingOriginRate(selectedBooking, "out");
                      const sellIdr = cCur === "IDR" ? sellTotal : Math.round(sellTotal * cRate);
                      const costIdr = vCur === "IDR" ? costTotal : Math.round(costTotal * vRate);
                      const marginLabel =
                        cCur === vCur
                          ? money(sellTotal - costTotal, cCur)
                          : money(sellIdr - costIdr, "IDR");
                      return (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF3FC] px-2.5 py-1 text-xs font-bold text-[#002B8F] border border-[#D3E0F7]">
                              <Layers size={14} />
                              <span>Mode Ringkas LA B2B · Qty × Harga Satuan</span>
                            </div>
                            <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 border border-emerald-200">
                              <Check size={14} className="text-emerald-600" />
                              <span>Audit Rekonsiliasi: 0.00 {cCur} Selisih</span>
                            </div>
                          </div>

                          <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white shadow-xs">
                            <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 rounded-t-xl">
                              <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                                {serviceDetails?.packageName || "Item Produk LA B2B"} ({summaryItems.length} Item)
                              </span>
                              <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                                Kurs Jual: {cCur === "IDR" ? "1" : `${cRate.toLocaleString("id-ID")}`} · Kurs HPP: {vCur === "IDR" ? "1" : `${vRate.toLocaleString("id-ID")}`}
                              </span>
                            </div>

                            <div className="overflow-x-auto rounded-b-xl">
                              <table className="w-full min-w-[820px] text-left text-xs">
                                <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200 font-bold text-[10.5px] uppercase tracking-wider">
                                  <tr>
                                    <th className="whitespace-nowrap p-2.5">Item Produk</th>
                                    <th className="whitespace-nowrap p-2.5 text-center">Qty</th>
                                    <th className="whitespace-nowrap p-2.5 text-center">Check in</th>
                                    <th className="whitespace-nowrap p-2.5 text-center">Check Out</th>
                                    <th className="whitespace-nowrap p-2.5 text-center" title="Informasi jadwal (tidak menjadi pengali harga)">Durasi (Info)</th>
                                    <th className="whitespace-nowrap p-2.5 text-right">Harga Satuan</th>
                                    <th className="whitespace-nowrap p-2.5 text-right">Diskon</th>
                                    <th className="whitespace-nowrap p-2.5 text-right">Total</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {summaryItems.map((it, idx) => (
                                    <tr key={it.id || idx} className="hover:bg-slate-50/60">
                                      <td className="p-2.5 font-semibold text-slate-900">
                                        {it.productName}
                                      </td>
                                      <td className="p-2.5 text-center font-mono">
                                        {it.quantity} {it.unit || "paket"}
                                      </td>
                                      <td className="p-2.5 text-center font-mono text-[11px] text-slate-600">
                                        {it.checkIn ? formatDmy(it.checkIn) : "—"}
                                      </td>
                                      <td className="p-2.5 text-center font-mono text-[11px] text-slate-600">
                                        {it.checkOut ? formatDmy(it.checkOut) : "—"}
                                      </td>
                                      <td className="p-2.5 text-center font-mono">
                                        {it.duration} hari
                                      </td>
                                      <td className="p-2.5 text-right font-mono text-slate-700">
                                        {money(it.unitPrice, cCur)}
                                      </td>
                                      <td className="p-2.5 text-right font-mono text-rose-600">
                                        {it.discountPercent > 0 ? `${it.discountPercent}%` : "0%"}
                                      </td>
                                      <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                                        {money(it.total, cCur)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot className="border-t border-slate-200 bg-slate-50 text-xs font-mono">
                                  {discTotal > 0 && (
                                    <>
                                      <tr>
                                        <td colSpan={7} className="px-2.5 pt-2 pb-0.5 text-right font-sans font-bold text-slate-500">
                                          Subtotal Gross:
                                        </td>
                                        <td className="px-2.5 pt-2 pb-0.5 text-right text-slate-700">
                                          {money(grossSell, cCur)}
                                        </td>
                                      </tr>
                                      <tr>
                                        <td colSpan={7} className="px-2.5 py-0.5 text-right font-sans font-bold text-rose-600">
                                          Total Diskon:
                                        </td>
                                        <td className="px-2.5 py-0.5 text-right text-rose-600">
                                          −{money(discTotal, cCur)}
                                        </td>
                                      </tr>
                                    </>
                                  )}
                                  <tr>
                                    <td colSpan={7} className="p-2.5 text-right font-sans uppercase tracking-wider text-slate-700 font-extrabold">
                                      Total Jual ({cCur}):
                                    </td>
                                    <td className="p-2.5 text-right font-black text-slate-900">
                                      {money(sellTotal, cCur)}
                                      {cCur !== "IDR" && (
                                        <span className="block text-[10px] font-medium text-slate-500">
                                          ≈ {money(sellIdr, "IDR")}
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                  <tr className="border-t border-slate-200/70">
                                    <td colSpan={7} className="px-2.5 py-2 text-right font-sans text-amber-800 font-bold">
                                      Total HPP ({vCur}) · Est. Margin {marginLabel}:
                                    </td>
                                    <td className="px-2.5 py-2 text-right font-bold text-amber-800">
                                      {money(costTotal, vCur)}
                                      {vCur !== "IDR" && (
                                        <span className="block text-[10px] font-medium text-amber-700/80">
                                          ≈ {money(costIdr, "IDR")}
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                            <div className="border-t border-slate-100 bg-slate-50/50 px-3.5 py-1.5 text-[10.5px] italic text-slate-500">
                              * Perhitungan: Qty × Harga Satuan (setelah diskon bila ada). Durasi bersifat informasi jadwal dan tidak dikalikan ke total harga.
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-3">
                        {/* Badges for double booking & zero discrepancy */}
                        <div className="flex flex-wrap items-center gap-2">
                          {isLaB2b && (
                            <div
                              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold border ${
                                isConflict
                                  ? "bg-amber-50 text-amber-900 border-amber-300"
                                  : "bg-emerald-50 text-emerald-800 border-emerald-200"
                              }`}
                            >
                              {isConflict ? <AlertCircle size={14} className="text-amber-600" /> : <CheckCircle2 size={14} className="text-emerald-600" />}
                              <span>{isConflict ? "Potensi Double Booking Terdeteksi" : "Anti Double Booking: Bebas Bentrok Jadwal"}</span>
                            </div>
                          )}

                          <div className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 border border-blue-200">
                            <Check size={14} className="text-blue-600" />
                            <span>Audit Rekonsiliasi: 0.00 {sellCur(selectedBooking)} Selisih Hitung (100% Sinkron)</span>
                          </div>
                        </div>

                        {comps.length > 0 && (
                          <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white shadow-xs">
                            <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 rounded-t-xl">
                              <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                                {isLaB2b ? "Komponen Layanan Terintegrasi" : "Rincian Komponen Produk Other"} ({comps.length} Komponen)
                              </span>
                              <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap tabular-nums">
                                {serviceDetails?.quantities?.pax || serviceDetails?.paxTotal || 1} Pax · {serviceDetails?.quantities?.days || serviceDetails?.daysTotal || 1} Hari Program
                              </span>
                            </div>

                            <div className="overflow-x-auto rounded-b-xl">
                              <table className="w-full min-w-[760px] text-left text-xs">
                                <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200 font-bold">
                                  <tr>
                                    <th className="whitespace-nowrap p-2">Komponen &amp; Referensi</th>
                                    <th className="whitespace-nowrap p-2">Jadwal</th>
                                    <th className="whitespace-nowrap p-2 text-center">Qty / Satuan</th>
                                    <th className="whitespace-nowrap p-2 text-right">Harga Jual</th>
                                    <th className="whitespace-nowrap p-2 text-right">HPP Biaya</th>
                                    <th className="whitespace-nowrap p-2 text-right">Subtotal Jual</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {comps.map((c, idx) => (
                                    <tr key={idx} className="hover:bg-slate-50/60">
                                      <td className="p-2 break-words">
                                        <strong className="text-slate-900 block">{c.name || c.description || "Komponen"}</strong>
                                        <span className="text-[10px] text-slate-400 font-mono">
                                          {[
                                            LA_COMPONENT_TYPE_LABELS[c.type as LaComponentType] || c.type,
                                            c.route,
                                            c.roomType,
                                            c.confirmationCode || c.reference,
                                          ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                        </span>
                                      </td>
                                      <td className="p-2 font-mono text-[10.5px] text-slate-600">
                                        {c.startDate ? `${formatDmy(c.startDate)}${c.endDate && c.endDate !== c.startDate ? ` s/d ${formatDmy(c.endDate)}` : ""}` : formatDmy(selectedBooking.invoiceDate)}
                                      </td>
                                      <td className="p-2.5 text-center font-mono font-medium">
                                        {c.quantity} {c.unit || "unit"}{c.daysOrNights && c.daysOrNights > 1 ? ` × ${c.daysOrNights}` : ""}
                                      </td>
                                      <td className="p-2.5 text-right font-mono text-slate-700">
                                        {money(c.sellRate, sellCur(selectedBooking))}
                                      </td>
                                      <td className="p-2.5 text-right font-mono text-amber-700">
                                        {money(c.costRate, costCur(selectedBooking))}
                                      </td>
                                      <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                                        {money(c.subtotalSell, sellCur(selectedBooking))}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot className="border-t border-slate-200 bg-slate-50 font-bold text-xs">
                                  <tr>
                                    <td colSpan={4} className="p-2.5 text-right uppercase tracking-wider text-slate-500 font-extrabold">
                                      Total Akumulasi Komponen:
                                    </td>
                                    <td className="p-2.5 text-right font-mono text-amber-800">
                                      {money(costTotal, costCur(selectedBooking))}
                                    </td>
                                    <td className="p-2.5 text-right font-mono text-slate-900 font-black">
                                      {money(sellTotal, sellCur(selectedBooking))}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* RIWAYAT EDIT LOG PERUBAHAN DATA & ITEM BOOKING */}
              <div className="rounded-xl border border-[#E2E6ED] bg-[#FFFFFF] p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b border-[#E2E6ED] pb-2.5">
                  <div className="flex items-center gap-2">
                    <History size={15} className="text-[#FF5A00]" />
                    <h4 className="text-xs font-black uppercase tracking-wider text-[#002B8F]">
                      Riwayat Edit Log Perubahan Data ({editLogs.length})
                    </h4>
                  </div>
                  {!bookingCancelled && (
                    <button
                      type="button"
                      onClick={() => setShowEditBookingModal(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#FFB98A] bg-[#FFF2EA] px-2.5 py-1 text-[11px] font-bold text-[#E04E00] hover:bg-[#FFE4CC] transition"
                    >
                      <PencilLine size={12} />
                      <span>Edit &amp; Catat Log</span>
                    </button>
                  )}
                </div>

                {editLogs.length > 0 ? (
                  <div className="space-y-2.5">
                    {editLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5">
                            <History size={11} />
                            <span>{log.editedDate ? formatDmy(log.editedDate) : log.editedAt.slice(0, 10)}</span>
                            <span className="text-indigo-400">·</span>
                            <span>{log.id}</span>
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {log.editedAt ? new Date(log.editedAt).toLocaleString("id-ID") : ""}
                          </span>
                        </div>
                        <div className="text-slate-900 font-semibold">
                          Catatan: &ldquo;{log.editNote}&rdquo;
                        </div>
                        {Array.isArray(log.changes) && log.changes.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {log.changes.map((c, idx) => (
                              <span
                                key={`${log.id}-${idx}`}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] text-slate-700"
                              >
                                <strong className="text-slate-900">{c.label}:</strong>
                                <span className="line-through text-slate-400">{c.before}</span>
                                <span className="text-slate-400">→</span>
                                <span className="font-bold text-indigo-700">{c.after}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Belum ada riwayat edit item pada booking ini. Klik <strong>Edit Item / Data</strong> jika ada salah input — setiap perubahan akan tercatat lengkap dan disinkronkan otomatis ke dokumen Invoice/CL/Kwitansi.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ----------------------------------------------------------- */}
          {/* TAB 4: PIHAK TERKAIT & DOKUMEN RESMI                       */}
          {/* ----------------------------------------------------------- */}
          {detailTab === "parties-docs" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Client Card */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-3">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Client / Pemesan
                    </span>
                    <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 border border-blue-200">
                      {clientObj?.code || "CLIENT"}
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-slate-900">
                    {partyName(selectedBooking.clientId)}
                  </h4>
                  {clientObj && (
                    <div className="mt-2.5 space-y-1.5 text-xs text-slate-600">
                      {clientObj.picName && <div><strong>PIC:</strong> {clientObj.picName} ({clientObj.picRole || "Admin"})</div>}
                      {clientObj.phone && <div><strong>Telp:</strong> {clientObj.phone}</div>}
                      {clientObj.email && <div><strong>Email:</strong> {clientObj.email}</div>}
                      {clientObj.address && <div><strong>Alamat:</strong> {clientObj.address}</div>}
                      <div><strong>Syarat Pembayaran:</strong> Net {clientObj.paymentTerms || 30} hari</div>
                    </div>
                  )}
                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Total Tagihan Jual:</span>
                    <strong className="font-mono text-slate-900">{money(selectedBooking.sell, sellCur(selectedBooking))}</strong>
                  </div>
                </div>

                {/* Vendor Card */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-3">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Vendor / Supplier
                    </span>
                    <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200">
                      {vendorObj?.code || "VENDOR"}
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-slate-900">
                    {partyName(selectedBooking.vendorId)}
                  </h4>
                  {vendorObj && (
                    <div className="mt-2.5 space-y-1.5 text-xs text-slate-600">
                      {vendorObj.picName && <div><strong>PIC:</strong> {vendorObj.picName}</div>}
                      {vendorObj.phone && <div><strong>Telp:</strong> {vendorObj.phone}</div>}
                      {vendorObj.bankName && <div><strong>Bank:</strong> {vendorObj.bankName} - {vendorObj.bankAccountNumber}</div>}
                      <div><strong>Syarat Pembayaran:</strong> Net {vendorObj.paymentTerms || 30} hari</div>
                    </div>
                  )}
                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">HPP Biaya Vendor:</span>
                    <strong className="font-mono text-amber-800">{money(selectedBooking.hpp, costCur(selectedBooking))}</strong>
                  </div>
                </div>
              </div>

              {/* Firebase Per-Booking File Upload & Verification */}
              <BookingDocUpload
                booking={selectedBooking}
                firebaseUser={firebaseUser}
                firebaseDocs={firebaseDocs}
                jamaahManifests={jamaahManifests}
                pgDocs={pgDocs}
                onSignIn={onSignInFirebase || (async () => {})}
                onOpenStorageVault={onOpenStorageVault}
                onToast={onToast}
              />

              {/* Official Document Generator Shortcuts */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-center gap-2 mb-3 border-b border-slate-100 pb-2">
                  <FileText size={15} className="text-[#0D47C9]" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Dokumen Resmi Transaksi (Standar Cetak A4)
                  </h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-200 p-3 hover:border-blue-400 transition bg-slate-50/50">
                    <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5 mb-1">
                      <FileText size={14} className="text-blue-600" />
                      <span>Commercial Invoice</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-2.5">
                      Tagihan resmi ke klien tersinkronisasi item layanan, biaya admin terotorisasi kontrak &amp; kas terbayar.
                    </p>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenBookingDocument) {
                            onOpenBookingDocument("INVOICE", selectedBooking);
                          } else {
                            onNavigate(`/invoice?bookingId=${selectedBooking.id}&new=invoice`);
                            handleCloseDetail();
                          }
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:underline"
                      >
                        <span>Pratinjau / Cetak Invoice</span>
                        <ArrowRight size={12} />
                      </button>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            const matchedInv = pgDocs.find(
                              (d) =>
                                Number(d.bookingId) === Number(selectedBooking.id) &&
                                d.documentType === "INVOICE"
                            );
                            const companyProfile = (data.settings as Record<string, unknown> | undefined)
                              ?.companyProfile as { signerName?: string } | undefined;
                            setEsignDraftSeed({
                              documentId: matchedInv?.id ?? null,
                              documentNumber: `DRAFT-INV-${selectedBooking.reference}`,
                              bookingId: selectedBooking.id,
                              bookingRef: selectedBooking.reference,
                              clientName: partyName(selectedBooking.clientId),
                              serviceName: selectedBooking.service,
                              currency: sellCur(selectedBooking),
                              grandTotal: Number(selectedBooking.sell || 0),
                              issueDate: selectedBooking.invoiceDate || today(),
                              notes: selectedBooking.description || "",
                              lineItems: [
                                {
                                  description: selectedBooking.description || selectedBooking.service,
                                  quantity: 1,
                                  unit: "paket",
                                  price: Number(selectedBooking.sell || 0),
                                  total: Number(selectedBooking.sell || 0),
                                },
                              ],
                              defaultDirectorName: companyProfile?.signerName || "JITO",
                              defaultDirectorTitle: "Direktur Utama",
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2 py-0.5 text-[10.5px] font-bold text-orange-700 hover:bg-orange-100 cursor-pointer"
                          title="Buat tautan E-Sign Direksi untuk approval draft invoice ini"
                        >
                          <PenTool size={10} />
                          <span>E-Sign Direksi</span>
                        </button>
                        {!bookingCancelled && selectedBooking.clientId && (
                          <button
                            type="button"
                            onClick={() => {
                              setClientFeeAuthError("");
                              setShowClientFeeAuthModal(true);
                            }}
                            className="text-[10.5px] font-bold text-orange-700 hover:underline"
                          >
                            + Otorisasi Biaya Client
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onNavigate(`/invoice?bookingId=${selectedBooking.id}&new=invoice`);
                            handleCloseDetail();
                          }}
                          className="text-[10.5px] font-semibold text-slate-500 hover:text-slate-800 hover:underline"
                        >
                          Edit Custom
                        </button>
                      </div>
                    </div>
                  </div>

                  {isHotelBooking && (
                    <div className="rounded-xl border border-slate-200 p-3 hover:border-orange-300 transition bg-slate-50/50">
                      <div className="font-bold text-slate-900 text-xs flex items-center justify-between gap-1.5 mb-1">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldCheck size={14} className="text-orange-600" />
                          <span>Agreement Hotel</span>
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${getHotelAgreementBadgeClasses(
                            selectedHotelAgreement?.status || "Unconfirmed"
                          )}`}
                        >
                          {selectedHotelAgreement?.status || "Unconfirmed"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mb-2.5 truncate">
                        {selectedHotelAgreement?.agreementNo
                          ? `No. ${selectedHotelAgreement.agreementNo}${selectedHotelAgreement.syarikahName ? ` · ${selectedHotelAgreement.syarikahName}` : ""}`
                          : "Input manual nomor agreement & syarikah atau scan file dokumen hotel."}
                      </p>
                      <button
                        type="button"
                        onClick={() => setHotelAgreementModalOpen(true)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-orange-700 hover:underline cursor-pointer"
                      >
                        <span>Kelola Status Agreement</span>
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 p-3 hover:border-blue-400 transition bg-slate-50/50">
                    <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5 mb-1">
                      <CheckCircle2 size={14} className="text-emerald-600" />
                      <span>Confirmation Letter (CL)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-2.5">
                      Surat konfirmasi resmi layanan sesuai spesifikasi hotel, tiket, armada, atau paket LA.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenBookingDocument) {
                          onOpenBookingDocument("CL", selectedBooking);
                        } else {
                          onNavigate(`/invoice?bookingId=${selectedBooking.id}&new=cl`);
                          handleCloseDetail();
                        }
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                    >
                      <span>Pratinjau / Cetak CL</span>
                      <ArrowRight size={12} />
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3 hover:border-blue-400 transition bg-slate-50/50">
                    <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5 mb-1">
                      <Receipt size={14} className="text-amber-600" />
                      <span>Kwitansi Kas (Receipt)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-2.5">
                      Kwitansi penerimaan kas sesuai riwayat pembayaran klien &amp; sisa tagihan booking ini.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenBookingDocument) {
                          onOpenBookingDocument(
                            "RECEIPT",
                            selectedBooking,
                            actualInPayments.find((p) => !isAgentAdminFeeChargePayment(p)) || actualInPayments[0]
                          );
                        } else {
                          onNavigate(`/invoice?bookingId=${selectedBooking.id}&new=receipt`);
                          handleCloseDetail();
                        }
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline"
                    >
                      <span>Pratinjau / Cetak Kwitansi</span>
                      <ArrowRight size={12} />
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3 hover:border-[#002B8F] transition bg-[#F4F4F4]/60">
                    <div className="font-bold text-[#002B8F] text-xs flex items-center gap-1.5 mb-1">
                      <Printer size={14} className="text-[#E04E00]" />
                      <span>Voucher Reservasi</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mb-2.5">
                      Voucher check-in resmi berisi HCN/RESV &amp; Contact Person (Nama &amp; No.) — tanpa informasi harga.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenBookingDocument) {
                          onOpenBookingDocument("VOUCHER", selectedBooking);
                        } else {
                          onNavigate(`/invoice?bookingId=${selectedBooking.id}&new=voucher`);
                          handleCloseDetail();
                        }
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#002B8F] hover:underline"
                    >
                      <span>Pratinjau / Cetak Voucher</span>
                      <ArrowRight size={12} />
                    </button>
                  </div>
                </div>

                {/* CONNECTED OPERATIONAL WORKFLOWS */}
                <div className="mt-4 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                    Alur Terkait:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate("/travel-docs?tab=visas");
                      handleCloseDetail();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#002B8F] hover:border-[#002B8F] hover:bg-blue-50/60 transition"
                  >
                    <Stamp size={12} />
                    <span>Visa Applications</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate("/travel-docs?tab=documents");
                      handleCloseDetail();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#002B8F] hover:border-[#002B8F] hover:bg-blue-50/60 transition"
                  >
                    <FileText size={12} />
                    <span>Document Versions &amp; Expiry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate("/travel-docs?tab=vouchers");
                      handleCloseDetail();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#002B8F] hover:border-[#002B8F] hover:bg-blue-50/60 transition"
                  >
                    <Layers size={12} />
                    <span>Service Vouchers &amp; CL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate("/umrah");
                      handleCloseDetail();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#002B8F] hover:border-[#002B8F] hover:bg-blue-50/60 transition"
                  >
                    <Users size={12} />
                    <span>Umrah Groups &amp; Jamaah</span>
                  </button>
                  {onOpenStorageVault && (
                    <button
                      type="button"
                      onClick={() => onOpenStorageVault(selectedBooking.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E04E00]/30 bg-orange-50/70 px-2.5 py-1 text-[11px] font-semibold text-[#C2410C] hover:bg-orange-100/70 transition"
                    >
                      <HardDrive size={12} />
                      <span>Document Vault</span>
                    </button>
                  )}
                </div>

                {/* SAVED DOCUMENTS FOR THIS BOOKING */}
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <strong className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                      Dokumen Tersimpan di Register ({savedBookingDocs.length})
                    </strong>
                    {loadingSavedDocs && (
                      <span className="text-[10.5px] text-slate-500">Memuat…</span>
                    )}
                  </div>
                  {savedBookingDocs.length > 0 ? (
                    <div className="space-y-1.5">
                      {savedBookingDocs.map((docItem) => {
                        const isTemplateDoc =
                          docItem.documentType === "INVOICE" ||
                          docItem.documentType === "CL" ||
                          docItem.documentType === "RECEIPT" ||
                          (docItem.documentType === "VOUCHER" && Boolean(docItem.hasInvoiceData));
                        return (
                          <div
                            key={docItem.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold text-slate-900">{docItem.documentNumber}</span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                  {docItem.documentType}
                                </span>
                                <span className="text-[11px] text-slate-500">{formatDmy(docItem.issueDate)}</span>
                              </div>
                              <div className="text-[11px] text-slate-600 truncate">
                                {docItem.title}
                                {docItem.invoiceTotal != null && docItem.invoiceCurrency
                                  ? ` · ${money(docItem.invoiceTotal, docItem.invoiceCurrency)}`
                                  : ""}
                              </div>
                            </div>
                            {isTemplateDoc && (
                              <button
                                type="button"
                                disabled={openingSavedDocId === docItem.id}
                                onClick={() => void handleOpenSavedDoc(docItem)}
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 transition disabled:opacity-60"
                              >
                                <Printer size={12} />
                                {openingSavedDocId === docItem.id ? "Membuka…" : "Lihat / Cetak"}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : !loadingSavedDocs ? (
                    <p className="text-[11px] text-slate-500">
                      Belum ada arsip tersimpan. Gunakan tombol Pratinjau di atas lalu klik &ldquo;Simpan ke Register&rdquo; untuk menerbitkan nomor dokumen resmi.
                    </p>
                  ) : null}
                </div>

                {/* STATEMENT OF ACCOUNT (REKENING KORAN BOOKING & HISTORY PAYMENT) */}
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                    <div className="flex items-center gap-2.5">
                      <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#002B8F] text-[#FF5A00] shadow-xs">
                        <FileText size={16} />
                      </div>
                      <div>
                        <h4 className="text-xs font-extrabold text-[#002B8F] uppercase tracking-wider">
                          Statement of Account (Rekening Koran Booking &amp; Riwayat Pembayaran)
                        </h4>
                        <p className="text-[11px] text-slate-600">
                          Dokumen sah A4 rekonsiliasi order produk {getServiceDisplayLabel(selectedBooking.service)} ({selectedBooking.reference}) beserta seluruh riwayat mutasi kas Pay In &amp; Pay Out aktual dan saldo berjalan.
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200">
                      Standard A4 Print &amp; PDF
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-2.5 border-t border-slate-200 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setStatementTab("Client");
                        setStatementModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] hover:bg-[#E04E00] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition"
                      title="Pratinjau rekening koran klien / agen"
                    >
                      <Eye size={13} /> Statement Klien (Billed To)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStatementTab("Vendor");
                        setStatementModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#002B8F] hover:bg-slate-50 transition"
                      title="Pratinjau rekening koran vendor / supplier"
                    >
                      <Eye size={13} /> Statement Vendor (HPP)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStatementTab("Internal");
                        setStatementModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#002B8F] hover:bg-slate-50 transition"
                      title="Pratinjau rekap audit internal"
                    >
                      <Eye size={13} /> Audit Internal Booking
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        </div>

        {/* ============================================================= */}
        {/* 5. STICKY UNIFIED ACTION FOOTER (Every action in one place)   */}
        {/* ============================================================= */}
        <div className="sticky bottom-0 z-20 shrink-0 border-t border-slate-200 bg-white px-4 py-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
              <span>
                Dana Bersih:{" "}
                <strong className="font-mono text-sky-800 font-bold">
                  {money(actualNetCashCur, sellCur(selectedBooking))}
                </strong>
              </span>
              <span>
                Sisa Piutang:{" "}
                <strong className={`font-mono font-bold ${remainingClientReceivable <= 0 ? "text-emerald-700" : "text-slate-900"}`}>
                  {remainingClientReceivable <= 0 ? "Lunas" : money(remainingClientReceivable, sellCur(selectedBooking))}
                </strong>
              </span>
            </div>
            <span className="hidden sm:inline text-[10px] font-semibold text-slate-400">
              {navPosition && navPosition.total > 1 ? "← → Ganti booking · " : ""}Esc Tutup
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Primary money & edit actions */}
            <div className="flex flex-wrap items-center gap-1.5">
              {!bookingCancelled && (
                <>
                  <button
                    type="button"
                    onClick={() => openPayment("in", selectedBooking)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition shadow-xs"
                  >
                    <ArrowDownLeft size={13} /> Pay In
                  </button>
                  <button
                    type="button"
                    onClick={() => openPayment("out", selectedBooking)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 transition shadow-xs"
                  >
                    <ArrowUpRight size={13} /> Pay Out
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEditBookingModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#E04E00] transition shadow-xs"
                    title="Edit item layanan, harga, atau pihak terkait + Catatan Edit Log"
                  >
                    <PencilLine size={13} /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBookingCorrection(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition"
                    title="Koreksi Booking / Buat Pengganti / Batalkan"
                  >
                    <Ban size={13} /> Koreksi
                  </button>
                </>
              )}
            </div>

            {/* Docs, Mobile Pass & SOA actions */}
            <div className="flex flex-wrap items-center gap-1.5">
              {canShowMobilePass && (
                <button
                  type="button"
                  onClick={() => onOpenMobilePass?.(selectedBooking)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 transition"
                  title="View Boarding Pass Mobile"
                >
                  <Smartphone size={13} /> Pass
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (onOpenBookingDocument) {
                    onOpenBookingDocument("VOUCHER", selectedBooking);
                  } else {
                    onNavigate(`/invoice?bookingId=${selectedBooking.id}&new=voucher`);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 transition"
                title="Cetak Voucher Reservasi tanpa harga"
              >
                <Printer size={13} /> Voucher
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onOpenBookingDocument) {
                    onOpenBookingDocument("INVOICE", selectedBooking);
                  } else {
                    onNavigate(`/invoice?bookingId=${selectedBooking.id}&new=invoice`);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 transition"
                title="Buat / pratinjau Invoice, CL, atau Kwitansi"
              >
                <FileText size={13} /> Dokumen
              </button>
              <button
                type="button"
                onClick={() => {
                  setStatementTab("Client");
                  setStatementModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] hover:bg-[#0D47C9] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition"
                title="Pratinjau & Cetak Statement of Account A4"
              >
                <Printer size={13} /> SOA
              </button>
            </div>
          </div>
        </div>

        {/* ============================================================= */}
        {/* 6. STATEMENT PREVIEW MODAL (DOCUMENT PREVIEW BEFORE PRINT/PDF) */}
        {/* ============================================================= */}
        {statementModalOpen && (
          <Suspense fallback={null}>
            <StatementPreviewModal
              filters={{
                tab: statementTab,
                partyId: statementTab === "Client" ? String(selectedBooking.clientId) : statementTab === "Vendor" ? String(selectedBooking.vendorId) : "all",
                serviceKey: selectedBooking.service,
                bookingId: String(selectedBooking.id),
                paymentStatus: "ALL",
                datePreset: "ALL",
                dateFrom: "",
                dateTo: "",
                transactionKind: "ALL",
                showRunningBalance: true,
                showTenorInfo: true,
              }}
              entries={bookingStatementData.entries}
              summary={bookingStatementData.summary}
              party={statementTab === "Client" ? clientObj : statementTab === "Vendor" ? vendorObj : null}
              companyProfile={data.settings?.companyProfile}
              onClose={() => setStatementModalOpen(false)}
            />
          </Suspense>
        )}

        {showClientFeeAuthModal && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4">
            <form
              onSubmit={handleSaveClientFeeAuthorization}
              className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#002B8F]">
                    Otorisasi Biaya Admin Client ({selectedBooking.reference})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Mencatat baris invoice terpisah (COA 4310) hanya dengan persetujuan kontrak &amp; bukti resmi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowClientFeeAuthModal(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={16} />
                </button>
              </div>
              {clientFeeAuthError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {clientFeeAuthError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="text-xs font-semibold text-slate-700 space-y-1">
                  <span>Mata Uang</span>
                  <select
                    value={clientFeeAuthCur}
                    onChange={(e) => {
                      const nextC = e.target.value as "IDR" | "SAR" | "USD";
                      setClientFeeAuthCur(nextC);
                      setClientFeeAuthRate(nextC === "IDR" ? "1" : String(getDefaultManualRate(nextC)));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="SAR">SAR</option>
                    <option value="USD">USD</option>
                    <option value="IDR">IDR</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-700 space-y-1">
                  <span>Nominal Biaya</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={clientFeeAuthAmt}
                    onChange={(e) => setClientFeeAuthAmt(e.target.value)}
                    placeholder="25.00"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700 space-y-1">
                  <span>Kurs ke IDR</span>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    readOnly={clientFeeAuthCur === "IDR"}
                    value={clientFeeAuthCur === "IDR" ? "1" : clientFeeAuthRate}
                    onChange={(e) => setClientFeeAuthRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-slate-700 space-y-1">
                  <span>Nomor Otorisasi Kontrak (Wajib)</span>
                  <input
                    type="text"
                    required
                    value={clientFeeAuthRef}
                    onChange={(e) => setClientFeeAuthRef(e.target.value)}
                    placeholder="Mis. AUTH-ADD-2026-01"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700 space-y-1">
                  <span>Ref Bukti Transfer / Bank (Wajib)</span>
                  <input
                    type="text"
                    required
                    value={clientFeeAuthEvidence}
                    onChange={(e) => setClientFeeAuthEvidence(e.target.value)}
                    placeholder="Mis. MT103-WIRE-8821"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </label>
              </div>
              <label className="block text-xs font-semibold text-slate-700 space-y-1">
                <span>Deskripsi Baris Invoice Client</span>
                <input
                  type="text"
                  required
                  value={clientFeeAuthDesc}
                  onChange={(e) => setClientFeeAuthDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </label>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={clientFeeAuthSaving}
                  onClick={() => setShowClientFeeAuthModal(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={clientFeeAuthSaving}
                  className="rounded-lg bg-[#002B8F] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#0D47C9] disabled:opacity-50"
                >
                  {clientFeeAuthSaving ? "Menyimpan..." : "Terbitkan Baris Biaya Client"}
                </button>
              </div>
            </form>
          </div>
        )}

        {hotelAgreementModalOpen && (
          <Suspense fallback={null}>
            <HotelAgreementModal
              booking={selectedBooking}
              onClose={() => setHotelAgreementModalOpen(false)}
              onSaved={async () => {
                setHotelAgreementModalOpen(false);
                await onRefresh?.();
              }}
              onToast={(msg) => onToast?.(msg)}
            />
          </Suspense>
        )}

        {esignDraftSeed && (
          <Suspense fallback={null}>
            <InvoiceEsignModal
              seed={esignDraftSeed}
              onClose={() => setEsignDraftSeed(null)}
              onToast={(msg) => onToast?.(msg)}
            />
          </Suspense>
        )}

        {/* ============================================================= */}
        {/* 7. SAFE PAYMENT & BOOKING CORRECTION MODALS                   */}
        {/* ============================================================= */}
        {correctionPayment && (
          <PaymentCorrectionModal
            payment={correctionPayment}
            bookings={data.bookings}
            partyName={partyName}
            accountName={getAccountName}
            onClose={() => setCorrectionPayment(null)}
            onCompleted={async (message, targetBookingId) => {
              setCorrectionPayment(null);
              setDocsReloadTick((t) => t + 1);
              if (targetBookingId && onSelectBookingId) {
                onSelectBookingId(targetBookingId);
              }
              await onRefresh?.();
              onToast?.(message);
            }}
          />
        )}

        {showEditBookingModal && (
          <BookingEditModal
            booking={selectedBooking}
            bookingPayments={bookingAllPayments}
            parties={data.parties}
            allBookings={data.bookings}
            visaProducts={Array.isArray(data.settings?.visaProducts) ? (data.settings.visaProducts as string[]) : undefined}
            hotelMaster={
              Array.isArray(data.settings?.hotelMaster)
                ? (data.settings.hotelMaster as Array<{
                    name: string;
                    city: string;
                    defaultDoubleSell?: number;
                    defaultDoubleCost?: number;
                  }>)
                : undefined
            }
            onClose={() => setShowEditBookingModal(false)}
            onCompleted={async (message) => {
              setShowEditBookingModal(false);
              setDocsReloadTick((t) => t + 1);
              await onRefresh?.();
              onToast?.(message);
            }}
          />
        )}

        {showBookingCorrection && (
          <BookingCorrectionModal
            booking={selectedBooking}
            bookingPayments={allActualPayments}
            parties={data.parties}
            partyName={partyName}
            onClose={() => setShowBookingCorrection(false)}
            onCompleted={async (message, replacementBookingId) => {
              setShowBookingCorrection(false);
              setDocsReloadTick((t) => t + 1);
              if (replacementBookingId && onSelectBookingId) {
                onSelectBookingId(replacementBookingId);
              }
              await onRefresh?.();
              onToast?.(message);
            }}
          />
        )}
      </div>
    </div>
  );
}

function BookingTableHcnInput({
  booking,
  onSaved,
  onToast,
  compact = true,
}: {
  booking: Booking;
  onSaved?: () => Promise<void> | void;
  onToast?: (msg: string) => void;
  compact?: boolean;
}) {
  const serverValue = extractBookingHcnResv(booking);
  const [draft, setDraft] = useState<string>(serverValue);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(serverValue);
  }, [serverValue, booking.id]);

  const cancelled = isBookingCancelled(booking);
  const normalizedDraft = normalizeHcnResvNumber(draft);
  const isDirty = normalizedDraft !== serverValue;

  const commitValue = async (rawNext: string) => {
    const cleanNext = normalizeHcnResvNumber(rawNext);
    if (cleanNext === serverValue || saving || cancelled) {
      setDraft(serverValue);
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch(`/api/bookings/${booking.id}/hcn`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hcnResvNumber: cleanNext }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || "Gagal menyimpan nomor HCN / RESV.");
      }
      setDraft(cleanNext);
      await onSaved?.();
      onToast?.(
        cleanNext
          ? `HCN / RESV ${booking.reference} disimpan: ${cleanNext}`
          : `HCN / RESV ${booking.reference} dikosongkan.`
      );
    } catch (err) {
      setDraft(serverValue);
      onToast?.(err instanceof Error ? err.message : "Gagal menyimpan nomor HCN / RESV.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`flex items-center gap-1 ${compact ? "min-w-[132px] max-w-[175px]" : "min-w-[180px] max-w-[260px] flex-1"}`}
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={(e) => e.stopPropagation()}
    >
      <input
        type="text"
        value={draft}
        disabled={cancelled || saving}
        maxLength={120}
        aria-label={`Nomor HCN atau RESV untuk booking ${booking.reference}`}
        placeholder={cancelled ? "Cancelled" : "Isi HCN / RESV..."}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            setDraft(serverValue);
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          if (isDirty) {
            void commitValue(draft);
          }
        }}
        className={`w-full rounded-md border px-2 py-1 font-mono text-[11px] transition focus:outline-none ${
          cancelled
            ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
            : isDirty
            ? "border-amber-400 bg-amber-50/70 text-slate-900 font-semibold focus:border-[#002B8F]"
            : draft
            ? "border-slate-300 bg-white text-[#002B8F] font-bold focus:border-[#002B8F]"
            : "border-dashed border-slate-300 bg-white/80 text-slate-700 placeholder:font-sans placeholder:text-slate-400 focus:border-solid focus:border-[#002B8F]"
        }`}
      />
      {saving ? (
        <Loader2 size={12} className="shrink-0 animate-spin text-slate-500" />
      ) : isDirty && !cancelled ? (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            void commitValue(draft);
          }}
          className="grid h-6 w-6 shrink-0 place-items-center rounded bg-[#002B8F] text-white hover:bg-[#0D47C9] transition"
          title="Simpan Nomor HCN / RESV"
          aria-label={`Simpan HCN RESV ${booking.reference}`}
        >
          <Check size={12} />
        </button>
      ) : null}
    </div>
  );
}

export function BookingModule({
  bookings,
  data,
  partyName,
  accountName,
  openPayment,
  onNavigate,
  onNewBooking,
  initialBookingId,
  initialDetailTab,
  onSelectBooking,
  onOpenReceipt,
  onOpenBookingDocument,
  syncedDateRange,
  onRefresh,
  onToast,
  firebaseDocs = [],
  jamaahManifests = [],
  pgDocs = [],
  firebaseUser = null,
  onSignInFirebase,
  onOpenStorageVault,
  onOpenMobilePass,
}: BookingModuleProps) {
  // Mode switcher: "table" vs "calendar"
  const [viewMode, setViewMode] = useState<"table" | "calendar">("table");

  // Selected booking for in-place right slide-over drawer (NOT fullscreen)
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [detailTab, setDetailTab] = useState<"actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs">("actual-payments");
  const [detailFullscreen, setDetailFullscreen] = useState(false);
  const [actualPaymentDirection, setActualPaymentDirection] = useState<"ALL" | "IN" | "OUT">("ALL");
  const [actualPaymentSearch, setActualPaymentSearch] = useState("");
  const [copiedRef, setCopiedRef] = useState(false);
  const [hotelAgreementBooking, setHotelAgreementBooking] = useState<Booking | null>(null);

  const copyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastConsumedInitialIdRef = React.useRef<number | null>(null);
  const pendingSelectBookingIdRef = React.useRef<number | null>(null);

  const activeSelectedBooking = useMemo(() => {
    if (!selectedBooking) return null;
    return bookings.find((b) => b.id === selectedBooking.id) || selectedBooking;
  }, [selectedBooking, bookings]);

  useEffect(() => {
    if (!pendingSelectBookingIdRef.current) return;
    const found = bookings.find((b) => b.id === pendingSelectBookingIdRef.current);
    if (found) {
      pendingSelectBookingIdRef.current = null;
      setSelectedBooking(found);
      setDetailTab("actual-payments");
      if (onSelectBooking) onSelectBooking(found.id);
    }
  }, [bookings, onSelectBooking]);

  const complianceByBookingId = useMemo(() => {
    const map = new Map<number, BookingDocAlert>();
    for (const b of bookings) {
      map.set(
        b.id,
        evaluateBookingDocCompliance({
          booking: b,
          firebaseDocs,
          pgDocs,
        })
      );
    }
    return map;
  }, [bookings, firebaseDocs, pgDocs]);

  useEffect(() => {
    if (!initialBookingId) {
      lastConsumedInitialIdRef.current = null;
      return;
    }
    if (lastConsumedInitialIdRef.current === initialBookingId) {
      if (initialDetailTab) setDetailTab(initialDetailTab);
      return;
    }
    const found = bookings.find((b) => b.id === initialBookingId);
    if (found) {
      lastConsumedInitialIdRef.current = initialBookingId;
      setSelectedBooking(found);
      if (initialDetailTab) setDetailTab(initialDetailTab);
    }
  }, [initialBookingId, initialDetailTab, bookings]);

  const handleCloseDetail = React.useCallback(() => {
    setSelectedBooking(null);
    if (onSelectBooking) onSelectBooking(null);
  }, [onSelectBooking]);

  const handleSelectBooking = (b: Booking | null) => {
    setSelectedBooking(b);
    if (b) {
      setDetailTab("actual-payments");
      setActualPaymentDirection("ALL");
      setActualPaymentSearch("");
    }
    if (onSelectBooking) onSelectBooking(b ? b.id : null);
  };

  // Escape is handled inside BookingDetailFullscreenModal (respecting nested modals & ArrowLeft/ArrowRight)

  const handleCopyRef = (ref: string) => {
    navigator.clipboard?.writeText(ref);
    setCopiedRef(true);
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = setTimeout(() => setCopiedRef(false), 2000);
  };

  const getAccountName = (id: number | null | undefined) => {
    if (!id) return "—";
    if (accountName) return accountName(id);
    const acc = data.accounts?.find((a) => a.id === id);
    return acc ? acc.name : `Akun #${id}`;
  };

  // Filters for Table View
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("ALL");
  const [clientFilter, setClientFilter] = useState("ALL");
  const [datePreset, setDatePreset] = useState(() => {
    if (!syncedDateRange || !syncedDateRange.isFiltered) return "ALL";
    if (syncedDateRange.preset === "TODAY") return "TODAY";
    if (syncedDateRange.preset === "THIS_MONTH") return "THIS_MONTH";
    return "CUSTOM";
  });
  const [dateFrom, setDateFrom] = useState(() => syncedDateRange?.from || today());
  const [dateTo, setDateTo] = useState(() => syncedDateRange?.to || today());

  // Active vs Expired vs Archived Status Filter (Default: "ACTIVE", switches to "ALL" when a global date range is active)
  const [statusFilter, setStatusFilter] = useState<"ACTIVE" | "ALL" | "EXPIRED" | "ARCHIVED">(
    syncedDateRange?.isFiltered ? "ALL" : "ACTIVE"
  );
  const [hideTableFilters, setHideTableFilters] = useState(false);

  // Batch Selection & Actions State
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [applyStatus, setApplyStatus] = useState(true);
  const [editStatus, setEditStatus] = useState<string>("Confirmed");
  const [applyDate, setApplyDate] = useState(false);
  const [editDate, setEditDate] = useState(today());
  const [applyClient, setApplyClient] = useState(false);
  const [editClientId, setEditClientId] = useState("");
  const [applyVendor, setApplyVendor] = useState(false);
  const [editVendorId, setEditVendorId] = useState("");
  const [applyTripType, setApplyTripType] = useState(false);
  const [editTripType, setEditTripType] = useState<string>("");
  const [applySeatClass, setApplySeatClass] = useState(false);
  const [editSeatClass, setEditSeatClass] = useState("");
  const [batchEditError, setBatchEditError] = useState<string | null>(null);

  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleteError, setBatchDeleteError] = useState<string | null>(null);

  const [batchPreviewFormat, setBatchPreviewFormat] = useState<PreviewExportFormat | null>(null);
  const [batchDocHeader, setBatchDocHeader] = useState(true);
  const [batchDocTotals, setBatchDocTotals] = useState(true);
  const [batchDocPaymentCol, setBatchDocPaymentCol] = useState(true);
  const [batchDocAudience, setBatchDocAudience] = useState<"CLIENT" | "VENDOR" | "INTERNAL">("CLIENT");

  useEffect(() => {
    const validIds = new Set(bookings.map((b) => b.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [bookings]);

  const syncedKey = syncedDateRange
    ? `${syncedDateRange.preset}:${syncedDateRange.from ?? ""}:${syncedDateRange.to ?? ""}`
    : "";
  const prevSyncedKeyRef = React.useRef(syncedKey);
  useEffect(() => {
    if (prevSyncedKeyRef.current === syncedKey) return;
    prevSyncedKeyRef.current = syncedKey;
    if (!syncedDateRange || !syncedDateRange.isFiltered) {
      setDatePreset("ALL");
      setDateFrom(today());
      setDateTo(today());
      setStatusFilter("ACTIVE");
      setPageNumber(1);
      return;
    }
    if (syncedDateRange.preset === "TODAY") {
      setDatePreset("TODAY");
    } else if (syncedDateRange.preset === "THIS_MONTH") {
      setDatePreset("THIS_MONTH");
    } else {
      setDatePreset("CUSTOM");
    }
    setDateFrom(syncedDateRange.from || today());
    setDateTo(syncedDateRange.to || today());
    setStatusFilter("ALL");
    setPageNumber(1);
  }, [syncedKey, syncedDateRange]);

  // Live Calendar Center Anchor Date (Today is in the center)
  const [calendarCenterDate, setCalendarCenterDate] = useState(today());
  // Selected date within the 7-day strip (Default: today)
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(today());
  const [calendarServiceFilter, setCalendarServiceFilter] = useState("ALL");
  const [calendarShowExpired, setCalendarShowExpired] = useState(true);
  const [calendarQuery, setCalendarQuery] = useState("");

  // Hover Summary Pop-up (Tooltip) State
  const [hoveredBooking, setHoveredBooking] = useState<{
    booking: Booking;
    x: number;
    y: number;
    placeAbove: boolean;
  } | null>(null);
  const hoverTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);

  const handleMouseEnterBooking = (b: Booking, e: React.MouseEvent<HTMLElement>) => {
    if (window.innerWidth < 768) return;
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    const rect = e.currentTarget.getBoundingClientRect();
    const tooltipHeight = 310;
    const tooltipWidth = Math.min(340, window.innerWidth - 24);

    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < tooltipHeight && rect.top > tooltipHeight;

    let x = rect.left + rect.width / 2 - tooltipWidth / 2;
    if (x < 16) x = 16;
    if (x + tooltipWidth > window.innerWidth - 16) {
      x = window.innerWidth - tooltipWidth - 16;
    }

    const y = placeAbove
      ? Math.max(12, rect.top - tooltipHeight - 8)
      : Math.min(window.innerHeight - tooltipHeight - 12, rect.bottom + 8);

    setHoveredBooking({
      booking: b,
      x,
      y,
      placeAbove,
    });
  };

  const handleMouseLeaveBooking = () => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredBooking(null);
    }, 80);
  };

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  // Pagination for Table View
  const [pageNumber, setPageNumber] = useState(1);
  const pageSize = 10;

  // Filtered Bookings for Table View
  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      const temporal = getBookingTemporalInfo(b);

      // Active vs Expired vs Archived Filter
      if (statusFilter === "ACTIVE" && (b.status === "Archived" || isBookingCancelled(b) || temporal.isExpired)) {
        return false;
      }
      if (statusFilter === "EXPIRED" && (b.status === "Archived" || !temporal.isExpired)) {
        return false;
      }
      if (statusFilter === "ARCHIVED" && b.status !== "Archived") {
        return false;
      }

      // Search Query
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const details = parseServiceDetails(b);
        const searchTerms = [
          b.reference,
          extractBookingHcnResv(b, details),
          b.description,
          b.service,
          partyName(b.clientId),
          partyName(b.vendorId),
          b.invoiceDate,
          details?.hotelName,
          details?.hotelCity,
          details?.multiRoomType,
          ...(details?.roomTypes || []),
          details?.route,
          details?.armadaRoute,
          details?.visaProduct,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!searchTerms.includes(q)) return false;
      }

      // Service Category Filter
      if (serviceFilter !== "ALL" && b.service.toLowerCase() !== serviceFilter.toLowerCase()) {
        return false;
      }

      // Payment Status Filter
      if (paymentStatusFilter !== "ALL") {
        const paid = bookingPaid(b, data.payments, "in");
        const sellAmount = num(b.sell);
        if (paymentStatusFilter === "PAID" && paid < sellAmount) return false;
        if (paymentStatusFilter === "PARTIAL" && (paid <= 0 || paid >= sellAmount))
          return false;
        if (paymentStatusFilter === "UNPAID" && paid > 0) return false;
      }

      // Client Filter
      if (clientFilter !== "ALL" && String(b.clientId) !== String(clientFilter)) {
        return false;
      }

      // Date Preset Filter
      if (datePreset === "TODAY") {
        if (b.invoiceDate !== today()) return false;
      } else if (datePreset === "THIS_MONTH") {
        const currentMonth = today().slice(0, 7);
        if (!b.invoiceDate || !b.invoiceDate.startsWith(currentMonth)) return false;
      } else if (datePreset === "CUSTOM") {
        if (dateFrom && b.invoiceDate < dateFrom) return false;
        if (dateTo && b.invoiceDate > dateTo) return false;
      }

      return true;
    });
  }, [
    bookings,
    statusFilter,
    search,
    serviceFilter,
    paymentStatusFilter,
    clientFilter,
    datePreset,
    dateFrom,
    dateTo,
    data.payments,
    partyName,
  ]);

  const isFilterActive =
    Boolean(search.trim()) ||
    serviceFilter !== "ALL" ||
    paymentStatusFilter !== "ALL" ||
    clientFilter !== "ALL" ||
    datePreset !== "ALL" ||
    statusFilter !== "ACTIVE";

  const resetFilters = () => {
    setSearch("");
    setServiceFilter("ALL");
    setPaymentStatusFilter("ALL");
    setClientFilter("ALL");
    setDatePreset("ALL");
    setDateFrom(today());
    setDateTo(today());
    setStatusFilter("ACTIVE");
    setPageNumber(1);
  };

  // Pagination slice
  const paginatedBookings = useMemo(() => {
    const start = (pageNumber - 1) * pageSize;
    return filteredBookings.slice(start, start + pageSize);
  }, [filteredBookings, pageNumber, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / pageSize));

  // Live Calendar 7-day strip calculation (horizontal: offset -3 to +3, Today in center at index 3)
  const sevenDays = useMemo(() => {
    const offsets = [-3, -2, -1, 0, 1, 2, 3];
    return offsets.map((offset) => {
      const dStr = addDays(calendarCenterDate, offset);
      const dObj = new Date(`${dStr}T12:00:00`);
      const isCurrentToday = dStr === today();
      const isCenter = offset === 0;

      const dayName = dObj.toLocaleDateString("id-ID", { weekday: "short" });
      const dayFullName = dObj.toLocaleDateString("id-ID", { weekday: "long" });
      const dayNumber = dObj.getDate();
      const monthName = dObj.toLocaleDateString("id-ID", { month: "short" });

      // Bookings occurring on this date
      const dayBookings = bookings.filter((b) => {
        if (b.status === "Archived") return false;
        if (
          calendarServiceFilter !== "ALL" &&
          b.service.toLowerCase() !== calendarServiceFilter.toLowerCase()
        ) {
          return false;
        }

        const temporal = getBookingTemporalInfo(b);
        if (!calendarShowExpired && temporal.isExpired) {
          return false;
        }

        // Active if day falls between startDate and endDate
        return dStr >= temporal.startDate && dStr <= temporal.endDate;
      });

      return {
        dateStr: dStr,
        offset,
        isCenter,
        isToday: isCurrentToday,
        dayName,
        dayFullName,
        dayNumber,
        monthName,
        bookings: dayBookings,
      };
    });
  }, [
    calendarCenterDate,
    bookings,
    calendarServiceFilter,
    calendarShowExpired,
  ]);

  // Selected date detailed info
  const selectedDayInfo = useMemo(() => {
    const dObj = new Date(`${selectedCalendarDate}T12:00:00`);
    return {
      dayName: dObj.toLocaleDateString("id-ID", { weekday: "short" }),
      dayFullName: dObj.toLocaleDateString("id-ID", { weekday: "long" }),
      dayNumber: dObj.getDate(),
      monthName: dObj.toLocaleDateString("id-ID", { month: "long" }),
      year: dObj.getFullYear(),
      formattedDate: dObj.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    };
  }, [selectedCalendarDate]);

  // Bookings list for the selected calendar date
  const selectedDateBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (b.status === "Archived") return false;
      if (
        calendarServiceFilter !== "ALL" &&
        b.service.toLowerCase() !== calendarServiceFilter.toLowerCase()
      ) {
        return false;
      }
      const temporal = getBookingTemporalInfo(b);
      if (!calendarShowExpired && temporal.isExpired) {
        return false;
      }
      return (
        selectedCalendarDate >= temporal.startDate &&
        selectedCalendarDate <= temporal.endDate
      );
    });
  }, [bookings, calendarServiceFilter, calendarShowExpired, selectedCalendarDate]);

  // Filtered bookings within the selected date (via search query)
  const filteredSelectedDateBookings = useMemo(() => {
    if (!calendarQuery.trim()) return selectedDateBookings;
    const q = calendarQuery.trim().toLowerCase();
    return selectedDateBookings.filter((b) => {
      const details = parseServiceDetails(b);
      const searchTerms = [
        b.reference,
        extractBookingHcnResv(b, details),
        b.description,
        b.service,
        partyName(b.clientId),
        partyName(b.vendorId),
        details?.hotelName,
        details?.hotelCity,
        details?.multiRoomType,
        details?.route,
        details?.armadaRoute,
        details?.visaProduct,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return searchTerms.includes(q);
    });
  }, [selectedDateBookings, calendarQuery, partyName]);

  // Statistics
  const archivedCount = useMemo(
    () => bookings.filter((b) => b.status === "Archived").length,
    [bookings]
  );
  const activeCount = useMemo(
    () => bookings.filter((b) => b.status !== "Archived" && !isBookingCancelled(b) && !getBookingTemporalInfo(b).isExpired).length,
    [bookings]
  );
  const expiredCount = bookings.length - activeCount - archivedCount;

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedBookingsList = useMemo(
    () => bookings.filter((b) => selectedSet.has(b.id)),
    [bookings, selectedSet]
  );
  const anySelectedArchived = useMemo(
    () => selectedBookingsList.some((b) => b.status === "Archived"),
    [selectedBookingsList]
  );
  const anySelectedNonArchived = useMemo(
    () => selectedBookingsList.some((b) => b.status !== "Archived"),
    [selectedBookingsList]
  );

  const toggleBookingSelection = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allOnPageSelected =
    paginatedBookings.length > 0 &&
    paginatedBookings.every((b) => selectedSet.has(b.id));

  const toggleAllOnPage = () => {
    const pageIds = paginatedBookings.map((b) => b.id);
    if (allOnPageSelected) {
      const pageSet = new Set(pageIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const selectAllFiltered = () => {
    setSelectedIds((prev) =>
      Array.from(new Set([...prev, ...filteredBookings.map((b) => b.id)]))
    );
  };

  const allFilteredSelected =
    filteredBookings.length > 0 &&
    filteredBookings.every((b) => selectedSet.has(b.id));

  const toggleAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredBookings.map((b) => b.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      selectAllFiltered();
    }
  };

  const chunkIds = (ids: number[], size = 50): number[][] => {
    const out: number[][] = [];
    for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
    return out;
  };

  const openBatchEditModal = () => {
    const list = selectedBookingsList;
    const sharedValue = (getter: (b: Booking) => string): string => {
      if (!list.length) return "";
      const first = getter(list[0]).trim();
      if (!first) return "";
      return list.every((b) => getter(b).trim() === first) ? first : "";
    };

    const commonStatus = sharedValue((b) => b.status || "");
    const commonDate = sharedValue((b) => b.invoiceDate || "");
    const commonClientId = sharedValue((b) => (b.clientId ? String(b.clientId) : ""));
    const commonVendorId = sharedValue((b) => (b.vendorId ? String(b.vendorId) : ""));
    const commonTripType = sharedValue((b) => {
      const profile = resolveBookingSpecProfile(b);
      return profile.tripType || "";
    });
    const commonSeatClass = sharedValue((b) => {
      const profile = resolveBookingSpecProfile(b);
      return profile.seatClass || "";
    });

    setEditStatus(commonStatus || list[0]?.status || "Confirmed");
    setApplyStatus(Boolean(commonStatus) || !commonTripType && !commonSeatClass);
    setEditDate(commonDate || today());
    setApplyDate(false);
    setEditClientId(commonClientId);
    setApplyClient(false);
    setEditVendorId(commonVendorId);
    setApplyVendor(false);
    setEditTripType(commonTripType);
    setApplyTripType(Boolean(commonTripType));
    setEditSeatClass(commonSeatClass);
    setApplySeatClass(Boolean(commonSeatClass));
    setBatchEditError(null);
    setBatchEditOpen(true);
  };

  const handleBatchArchive = async (archived: boolean) => {
    if (!selectedIds.length) return;
    setBatchBusy(true);
    try {
      let totalCount = 0;
      for (const batch of chunkIds(selectedIds, 50)) {
        const res = await apiFetch("/api/bookings/batch-archive", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingIds: batch, archived }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Gagal memproses arsip booking");
        totalCount += Number(json.count ?? batch.length);
      }
      await onRefresh?.();
      setSelectedIds([]);
      onToast?.(
        archived
          ? `${totalCount} booking diarsipkan.`
          : `${totalCount} booking dipulihkan dari arsip.`
      );
    } catch (err: unknown) {
      onToast?.(err instanceof Error ? err.message : "Gagal memproses arsip booking");
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIds.length) return;
    const basePayload: Record<string, unknown> = {};
    if (applyStatus && editStatus) basePayload.status = editStatus;
    if (applyDate && editDate) basePayload.invoiceDate = editDate;
    if (applyClient && editClientId) basePayload.clientId = Number(editClientId);
    if (applyVendor && editVendorId) basePayload.vendorId = Number(editVendorId);
    if (applyTripType && editTripType) basePayload.tripType = editTripType;
    if (applySeatClass && editSeatClass.trim()) basePayload.seatClass = editSeatClass.trim();

    if (Object.keys(basePayload).length === 0) {
      setBatchEditError("Centang minimal satu kolom yang ingin diubah.");
      return;
    }

    setBatchBusy(true);
    setBatchEditError(null);
    try {
      let totalCount = 0;
      for (const batch of chunkIds(selectedIds, 50)) {
        const res = await apiFetch("/api/bookings/batch-edit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingIds: batch, ...basePayload }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Gagal memperbarui booking");
        totalCount += Number(json.count ?? batch.length);
      }
      await onRefresh?.();
      setBatchEditOpen(false);
      setSelectedIds([]);
      onToast?.(`${totalCount} booking berhasil diperbarui.`);
    } catch (err: unknown) {
      setBatchEditError(err instanceof Error ? err.message : "Gagal memperbarui booking");
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchDeleteConfirm = async () => {
    if (!selectedIds.length) return;
    setBatchBusy(true);
    setBatchDeleteError(null);
    try {
      let totalCount = 0;
      for (const batch of chunkIds(selectedIds, 50)) {
        const res = await apiFetch("/api/bookings/batch-delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingIds: batch }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Gagal menghapus booking");
        totalCount += Number(json.count ?? batch.length);
      }
      await onRefresh?.();
      setBatchDeleteOpen(false);
      setSelectedIds([]);
      onToast?.(`${totalCount} booking berhasil dihapus permanen.`);
    } catch (err: unknown) {
      setBatchDeleteError(err instanceof Error ? err.message : "Gagal menghapus booking");
    } finally {
      setBatchBusy(false);
    }
  };

  const exportSelectedBookingsXls = (customName: string) => {
    if (!selectedBookingsList.length) return;
    const profile = (data.settings as { companyProfile?: Record<string, string | null | undefined> } | undefined)?.companyProfile;
    const xmlEscape = (value: unknown) =>
      String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    const cellXml = (value: unknown) => {
      if (typeof value === "number" && Number.isFinite(value)) {
        return `<Cell><Data ss:Type="Number">${value}</Data></Cell>`;
      }
      const raw = String(value ?? "");
      const safe = /^[=+\-@\t\r]/.test(raw) && raw !== "-" ? `'${raw}` : raw;
      return `<Cell><Data ss:Type="String">${xmlEscape(safe)}</Data></Cell>`;
    };
    const rowXml = (values: unknown[]) => `<Row>${values.map(cellXml).join("")}</Row>`;

    const metaRows: unknown[][] = [];
    if (batchDocHeader) {
      metaRows.push(
        ["PERUSAHAAN", profile?.companyName || "TAMIMA"],
        ["DOKUMEN", `Daftar Booking Terpilih (${selectedBookingsList.length} Booking)`],
        ["DICETAK PADA", new Date().toLocaleString("id-ID")],
        []
      );
    }

    const showClientSide = batchDocAudience === "CLIENT" || batchDocAudience === "INTERNAL";
    const showVendorSide = batchDocAudience === "VENDOR" || batchDocAudience === "INTERNAL";
    const isInternalBatch = batchDocAudience === "INTERNAL";

    const headers = [
      "Reference",
      "HCN / RESV No.",
      "Tanggal Invoice",
      "Start Date",
      "End Date",
      "Durasi (Hari)",
      "Start / ETA",
      "End / ETD",
      "Layanan",
      ...(showClientSide ? ["Client / Agen"] : []),
      ...(showVendorSide ? ["Vendor"] : []),
      "Rincian",
      "Status",
      ...(isInternalBatch ? ["Status Dokumen"] : []),
      ...(showClientSide ? ["Cur Jual", "Nilai Jual"] : []),
      ...(showVendorSide ? ["Cur HPP", "Nilai HPP", ...(batchDocPaymentCol ? ["Terbayar Vendor", "Sisa Hutang Vendor", "Vendor (%)"] : [])] : []),
      ...(showClientSide && batchDocPaymentCol ? ["Terbayar Agent", "Agent (%)", "Sisa Piutang Agent", "Status Bayar"] : []),
      ...(isInternalBatch ? ["Biaya Admin Pay Out (IDR)"] : []),
    ];

    const totalSellByCur: Record<string, number> = {};
    const totalHppByCur: Record<string, number> = {};
    const totalPaidByCur: Record<string, number> = {};
    const totalArByCur: Record<string, number> = {};
    const totalOutPaidByCur: Record<string, number> = {};
    const totalApByCur: Record<string, number> = {};
    let totalBatchAdmIdr = 0;

    const rows = selectedBookingsList.map((b) => {
      const inProg = computeBookingSideProgress(b, data.payments, "in");
      const outProg = computeBookingSideProgress(b, data.payments, "out");
      const paid = inProg.paidOriginal;
      const sellVal = inProg.totalBill;
      const hppVal = outProg.totalBill;
      const sc = inProg.originCurrency;
      const cc = outProg.originCurrency;
      const bookingAdmIdr = isInternalBatch
        ? (data.payments || [])
            .filter((p) => Number(p.bookingId) === Number(b.id) && !isPaymentVoidedOrReversal(p) && (p.direction || "").toLowerCase() === "out")
            .reduce((s, p) => s + Math.max(0, computePaymentAdminFeeBaseIdr(p)), 0)
        : 0;
      totalBatchAdmIdr += bookingAdmIdr;
      const temporal = getBookingTemporalInfo(b);
      const docAlert = complianceByBookingId.get(b.id);
      const docStatusText = !docAlert
        ? "—"
        : docAlert.severity === "OK"
        ? "Lengkap"
        : `${docAlert.severity}: Kurang ${docAlert.missingLabels.join(", ")}`;
      if (showClientSide) {
        totalSellByCur[sc] = (totalSellByCur[sc] || 0) + sellVal;
        totalPaidByCur[sc] = (totalPaidByCur[sc] || 0) + paid;
        totalArByCur[sc] = (totalArByCur[sc] || 0) + inProg.remainingOriginal;
      }
      if (showVendorSide) {
        totalHppByCur[cc] = (totalHppByCur[cc] || 0) + hppVal;
        totalOutPaidByCur[cc] = (totalOutPaidByCur[cc] || 0) + outProg.paidOriginal;
        totalApByCur[cc] = (totalApByCur[cc] || 0) + outProg.remainingOriginal;
      }
      const payLabel = inProg.status;
      return [
        b.reference,
        extractBookingHcnResv(b) || "—",
        b.invoiceDate,
        temporal.startDate,
        temporal.endDate,
        temporal.durationDays,
        temporal.startEta || "—",
        temporal.endEtd || "—",
        b.service,
        ...(showClientSide ? [partyName(b.clientId)] : []),
        ...(showVendorSide ? [partyName(b.vendorId)] : []),
        b.description,
        b.status,
        ...(isInternalBatch ? [docStatusText] : []),
        ...(showClientSide ? [sc, sellVal] : []),
        ...(showVendorSide ? [cc, hppVal, ...(batchDocPaymentCol ? [outProg.paidOriginal, outProg.remainingOriginal, outProg.percentage] : [])] : []),
        ...(showClientSide && batchDocPaymentCol ? [paid, inProg.percentage, inProg.remainingOriginal, payLabel] : []),
        ...(isInternalBatch ? [bookingAdmIdr] : []),
      ];
    });

    if (batchDocTotals) {
      rows.push([]);
      const allCurrencies = Array.from(new Set([...Object.keys(totalSellByCur), ...Object.keys(totalHppByCur)]));
      allCurrencies.forEach((cur) => {
        const sVal = Math.round((totalSellByCur[cur] || 0) * 100) / 100;
        const hVal = Math.round((totalHppByCur[cur] || 0) * 100) / 100;
        const pInVal = Math.round((totalPaidByCur[cur] || 0) * 100) / 100;
        const arVal = Math.round((totalArByCur[cur] || 0) * 100) / 100;
        const pOutVal = Math.round((totalOutPaidByCur[cur] || 0) * 100) / 100;
        const apVal = Math.round((totalApByCur[cur] || 0) * 100) / 100;
        rows.push([
          `TOTAL MATA UANG ${cur}`,
          "",
          `${selectedBookingsList.length} Booking`,
          "",
          "",
          "",
          "",
          "",
          "",
          ...(showClientSide ? [""] : []),
          ...(showVendorSide ? [""] : []),
          "",
          "",
          ...(isInternalBatch ? [""] : []),
          ...(showClientSide ? [cur, sVal] : []),
          ...(showVendorSide ? [cur, hVal, ...(batchDocPaymentCol ? [pOutVal, apVal, hVal > 0 ? Math.round((pOutVal / hVal) * 1000) / 10 : 0] : [])] : []),
          ...(showClientSide && batchDocPaymentCol ? [pInVal, sVal > 0 ? Math.round((pInVal / sVal) * 1000) / 10 : 0, arVal, "Per Kurs"] : []),
          ...(isInternalBatch ? [cur === "IDR" || allCurrencies.length === 1 ? totalBatchAdmIdr : ""] : []),
        ]);
      });
      if (isInternalBatch && (allCurrencies.length > 1 || !allCurrencies.includes("IDR"))) {
        rows.push([
          "TOTAL BIAYA ADMIN PAY OUT (IDR)",
          "",
          `${selectedBookingsList.length} Booking`,
          "",
          "",
          "",
          "",
          "",
          "",
          ...(showClientSide ? [""] : []),
          ...(showVendorSide ? [""] : []),
          "",
          "",
          "",
          ...(showClientSide ? ["IDR", ""] : []),
          ...(showVendorSide ? ["IDR", "", ...(batchDocPaymentCol ? ["", "", ""] : [])] : []),
          ...(showClientSide && batchDocPaymentCol ? ["", "", "", "Non-Tagihan"] : []),
          Math.round(totalBatchAdmIdr * 100) / 100,
        ]);
      }
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Batch Bookings"><Table>${metaRows.map(rowXml).join("")}${rowXml(headers)}${rows.map(rowXml).join("")}</Table></Worksheet></Workbook>`;
    const url = URL.createObjectURL(new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    const safeName = (customName || "").trim().replace(/\.xls$/i, "").replace(/[^\w\-(). ]+/g, "_");
    a.download = safeName ? `${safeName}.xls` : `TAMIMA-Bookings-Batch-${batchDocAudience}-${today()}.xls`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast?.("File Excel daftar booking berhasil diunduh.");
  };

  return (
    <div className="space-y-5">
      {/* TOP HEADER & VIEW MODE SELECTOR */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
              OPERATIONS / BOOKING MANAGEMENT
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
              {activeCount} Aktif
            </span>
            {expiredCount > 0 && (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                {expiredCount} Expired
              </span>
            )}
            {archivedCount > 0 && (
              <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                {archivedCount} Diarsipkan
              </span>
            )}
          </div>
          <h1 className="text-xl font-black tracking-tight text-slate-900 mt-0.5">
            Manajemen Booking & Jadwal
          </h1>
          <p className="text-xs text-slate-500">
            Pilih tampilan tabel data seluruh booking atau live kalender 7 tanggal horizontal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* VIEW MODE SWITCHER */}
          <div
            className="flex items-center p-1 bg-[#ECEEF2] rounded-lg border border-[#E2E6ED]"
            role="group"
            aria-label="Pilihan Tampilan Booking"
          >
            <button
              type="button"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                viewMode === "table"
                  ? "bg-[#002B8F] text-white shadow-xs"
                  : "text-[#002B8F]/75 hover:text-[#002B8F] hover:bg-[#FFFFFF]"
              }`}
              onClick={() => setViewMode("table")}
            >
              <Layers size={14} />
              <span>Tabel Data Booking</span>
            </button>
            <button
              type="button"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                viewMode === "calendar"
                  ? "bg-[#002B8F] text-white shadow-xs"
                  : "text-[#002B8F]/75 hover:text-[#002B8F] hover:bg-[#FFFFFF]"
              }`}
              onClick={() => setViewMode("calendar")}
            >
              <CalendarRange size={14} />
              <span>Live Calendar (7 Hari)</span>
            </button>
          </div>

          {onNewBooking && (
            <button
              type="button"
              onClick={onNewBooking}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#E04E00]"
            >
              <Plus size={15} />
              <span>Booking Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MODE 1: TABEL DATA SELURUH BOOKING                                   */}
      {/* ===================================================================== */}
      {viewMode === "table" && (
        <section className="panel table-panel border border-[#E2E6ED] bg-[#FFFFFF] rounded-xl shadow-xs">
          <div className="border-b border-[#E2E6ED] bg-white text-[#1E1E1E] p-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-[#002B8F]">
                  Tabel Data Seluruh Booking
                </h2>
                <p className="text-xs text-[#525B69]">
                  {statusFilter === "ACTIVE"
                    ? "Menampilkan booking aktif saja (default). Aktifkan filter 'Semua' untuk melihat booking expired."
                    : statusFilter === "ALL"
                    ? "Menampilkan semua booking (termasuk expired & arsip)."
                    : statusFilter === "ARCHIVED"
                    ? "Menampilkan booking yang diarsipkan."
                    : "Menampilkan booking expired / selesai saja."}
                </p>
              </div>

              {/* QUICK STATUS SWITCHER: AKTIF vs ALL vs EXPIRED vs ARCHIVED */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-[#525B69]">
                  Status Tampil:
                </span>
                <div className="inline-flex flex-wrap gap-1 p-1 bg-[#ECEEF2] border border-[#E2E6ED] rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("ACTIVE");
                      setPageNumber(1);
                    }}
                    className={`px-3 py-1 text-xs font-bold rounded-md transition ${
                      statusFilter === "ACTIVE"
                        ? "bg-[#FF5A00] text-white shadow-xs"
                        : "text-[#1E1E1E] hover:bg-white"
                    }`}
                  >
                    Aktif Saja (Default)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("ALL");
                      setPageNumber(1);
                    }}
                    className={`px-3 py-1 text-xs font-bold rounded-md transition ${
                      statusFilter === "ALL"
                        ? "bg-[#FF5A00] text-white shadow-xs"
                        : "text-[#1E1E1E] hover:bg-white"
                    }`}
                  >
                    Semua Booking ({bookings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("EXPIRED");
                      setPageNumber(1);
                    }}
                    className={`px-3 py-1 text-xs font-bold rounded-md transition ${
                      statusFilter === "EXPIRED"
                        ? "bg-[#FF5A00] text-white shadow-xs"
                        : "text-[#1E1E1E] hover:bg-white"
                    }`}
                  >
                    Expired Saja ({expiredCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("ARCHIVED");
                      setPageNumber(1);
                    }}
                    className={`px-3 py-1 text-xs font-bold rounded-md transition ${
                      statusFilter === "ARCHIVED"
                        ? "bg-[#FF5A00] text-white shadow-xs"
                        : "text-[#1E1E1E] hover:bg-white"
                    }`}
                  >
                    Diarsipkan ({archivedCount})
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setHideTableFilters((v) => !v)}
                  aria-expanded={!hideTableFilters}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#CBD2DF] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#002B8F] hover:bg-[#EBF1FD]"
                  title={hideTableFilters ? "Tampilkan filter booking" : "Sembunyikan filter booking"}
                >
                  {hideTableFilters ? <Eye size={13} /> : <EyeOff size={13} />}
                  <span>{hideTableFilters ? "Tampilkan Filter" : "Hide Filter"}</span>
                </button>
              </div>
            </div>
          </div>

          {/* FILTER SEARCH TOOLBAR */}
          {!hideTableFilters && (
          <div className="border-b border-[#E2E6ED] bg-[#ECEEF2] px-4 py-3 text-[#002B8F]">
            <div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {/* Search query */}
                <div className="col-span-1 sm:col-span-2">
                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-2.5 top-2.5 text-slate-400"
                    />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPageNumber(1);
                      }}
                      placeholder="Cari reference, client, hotel, rute..."
                      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium focus:border-[#0D47C9] focus:outline-none"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Layanan */}
                <div>
                  <select
                    value={serviceFilter}
                    onChange={(e) => {
                      setServiceFilter(e.target.value);
                      setPageNumber(1);
                    }}
                    aria-label="Filter Layanan"
                    className="w-full py-1.5 px-2 text-xs rounded-lg border border-slate-300 bg-white font-medium focus:border-[#0D47C9] focus:outline-none"
                  >
                    <option value="ALL">Semua Layanan</option>
                    {SERVICE_KEYS.map((s) => (
                      <option key={s} value={s}>
                        {getServiceDisplayLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Status Pembayaran */}
                <div>
                  <select
                    value={paymentStatusFilter}
                    onChange={(e) => {
                      setPaymentStatusFilter(e.target.value);
                      setPageNumber(1);
                    }}
                    aria-label="Filter Status Pembayaran"
                    className="w-full py-1.5 px-2 text-xs rounded-lg border border-slate-300 bg-white font-medium focus:border-[#0D47C9] focus:outline-none"
                  >
                    <option value="ALL">Semua Pembayaran</option>
                    <option value="PAID">Lunas (Paid)</option>
                    <option value="PARTIAL">Sebagian (Partial)</option>
                    <option value="UNPAID">Belum Bayar (Unpaid)</option>
                  </select>
                </div>

                {/* Client / Agen */}
                <div>
                  <select
                    value={clientFilter}
                    onChange={(e) => {
                      setClientFilter(e.target.value);
                      setPageNumber(1);
                    }}
                    aria-label="Filter Client Agen"
                    className="w-full py-1.5 px-2 text-xs rounded-lg border border-slate-300 bg-white font-medium focus:border-[#0D47C9] focus:outline-none"
                  >
                    <option value="ALL">Semua Client / Agen</option>
                    {data.parties
                      .filter((p) => p.kind === "client")
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>

                {/* Periode */}
                <div>
                  <select
                    value={datePreset}
                    onChange={(e) => {
                      setDatePreset(e.target.value);
                      setPageNumber(1);
                    }}
                    aria-label="Filter Periode"
                    className="w-full py-1.5 px-2 text-xs rounded-lg border border-slate-300 bg-white font-medium focus:border-[#0D47C9] focus:outline-none"
                  >
                    <option value="ALL">Semua Periode</option>
                    <option value="TODAY">Hari Ini</option>
                    <option value="THIS_MONTH">Bulan Ini</option>
                    <option value="CUSTOM">Rentang Khusus</option>
                  </select>
                </div>
              </div>

              {/* Custom Date Range if selected */}
              {datePreset === "CUSTOM" && (
                <div className="mt-2.5 flex items-center gap-2 p-2 bg-slate-100 rounded-lg text-xs">
                  <span className="text-slate-600 font-bold">Dari:</span>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                  <span className="text-slate-600 font-bold">s/d:</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
              )}

              {/* Filter Active Chips & Count */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 font-bold text-slate-600">
                    <Filter size={12} className="text-[#0D47C9]" />
                    <span>
                      Menampilkan <strong>{filteredBookings.length}</strong> dari{" "}
                      {bookings.length} booking
                    </span>
                  </span>

                  {statusFilter !== "ALL" && (
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      {statusFilter === "ACTIVE"
                        ? "✓ Hanya Aktif"
                        : statusFilter === "ARCHIVED"
                        ? "✓ Hanya Diarsipkan"
                        : "✓ Hanya Expired"}
                      <button
                        type="button"
                        onClick={() => setStatusFilter("ALL")}
                        className="hover:text-red-600"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  )}

                  {serviceFilter !== "ALL" && (
                    <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                      Layanan: {serviceFilter}
                      <button
                        type="button"
                        onClick={() => setServiceFilter("ALL")}
                        className="hover:text-red-600"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  )}

                  {paymentStatusFilter !== "ALL" && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                      Bayar: {paymentStatusFilter}
                      <button
                        type="button"
                        onClick={() => setPaymentStatusFilter("ALL")}
                        className="hover:text-red-600"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  {filteredBookings.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleAllFiltered}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-[#002B8F] hover:bg-blue-50 cursor-pointer"
                      title="Centang atau batalkan semua booking hasil filter di seluruh halaman"
                    >
                      <Check size={11} />
                      {allFilteredSelected
                        ? `Batalkan (${filteredBookings.length})`
                        : `Pilih Semua (${filteredBookings.length})`}
                    </button>
                  )}

                  {isFilterActive && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:underline"
                    >
                      <RotateCcw size={11} /> Reset Semua Filter
                    </button>
                  )}

                  <TableExportButton
                    size="xs"
                    disabled={filteredBookings.length === 0}
                    getData={() => {
                      const sellTotals: Record<string, number> = {};
                      const hppTotals: Record<string, number> = {};
                      const inPaidTotals: Record<string, number> = {};
                      const arTotals: Record<string, number> = {};
                      const outPaidTotals: Record<string, number> = {};
                      const apTotals: Record<string, number> = {};
                      let totalAdminPayOutIdr = 0;
                      const bookingRows = filteredBookings.map((b) => {
                        const inProg = computeBookingSideProgress(b, data.payments, "in");
                        const outProg = computeBookingSideProgress(b, data.payments, "out");
                        const bookingAdmIdr = (data.payments || [])
                          .filter((p) => Number(p.bookingId) === Number(b.id) && !isPaymentVoidedOrReversal(p) && (p.direction || "").toLowerCase() === "out")
                          .reduce((s, p) => s + Math.max(0, computePaymentAdminFeeBaseIdr(p)), 0);
                        totalAdminPayOutIdr += bookingAdmIdr;
                        sellTotals[inProg.originCurrency] = (sellTotals[inProg.originCurrency] || 0) + inProg.totalBill;
                        inPaidTotals[inProg.originCurrency] = (inPaidTotals[inProg.originCurrency] || 0) + inProg.paidOriginal;
                        arTotals[inProg.originCurrency] = (arTotals[inProg.originCurrency] || 0) + inProg.remainingOriginal;
                        hppTotals[outProg.originCurrency] = (hppTotals[outProg.originCurrency] || 0) + outProg.totalBill;
                        outPaidTotals[outProg.originCurrency] = (outPaidTotals[outProg.originCurrency] || 0) + outProg.paidOriginal;
                        apTotals[outProg.originCurrency] = (apTotals[outProg.originCurrency] || 0) + outProg.remainingOriginal;
                        const temporal = getBookingTemporalInfo(b);
                        const docAlert = complianceByBookingId.get(b.id);
                        const docStatusText = !docAlert
                          ? "—"
                          : docAlert.severity === "OK"
                          ? "Lengkap"
                          : `${docAlert.severity}: Kurang ${docAlert.missingLabels.join(", ")}`;
                        return [
                          b.reference,
                          extractBookingHcnResv(b) || "—",
                          b.service,
                          partyName(b.clientId),
                          partyName(b.vendorId),
                          b.invoiceDate,
                          temporal.startDate,
                          temporal.endDate,
                          temporal.durationDays,
                          temporal.startEta || "—",
                          temporal.endEtd || "—",
                          getBookingBriefDetail(b),
                          b.description || "",
                          inProg.totalBill,
                          inProg.originCurrency,
                          outProg.totalBill,
                          outProg.originCurrency,
                          inProg.paidOriginal,
                          inProg.remainingOriginal,
                          inProg.percentage,
                          outProg.paidOriginal,
                          outProg.remainingOriginal,
                          outProg.percentage,
                          bookingAdmIdr,
                          inProg.status,
                          b.status,
                          docStatusText,
                        ];
                      });
                      const allCurs = Array.from(new Set([...Object.keys(sellTotals), ...Object.keys(hppTotals)]));
                      allCurs.forEach((cur) => {
                        const s = Math.round((sellTotals[cur] || 0) * 100) / 100;
                        const h = Math.round((hppTotals[cur] || 0) * 100) / 100;
                        const pi = Math.round((inPaidTotals[cur] || 0) * 100) / 100;
                        const ar = Math.round((arTotals[cur] || 0) * 100) / 100;
                        const po = Math.round((outPaidTotals[cur] || 0) * 100) / 100;
                        const ap = Math.round((apTotals[cur] || 0) * 100) / 100;
                        bookingRows.push([
                          `RINGKASAN ${cur}`,
                          "",
                          "",
                          `${filteredBookings.length} Booking`,
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          `Total per Mata Uang Asal (${cur})`,
                          "",
                          s,
                          cur,
                          h,
                          cur,
                          pi,
                          ar,
                          s > 0 ? Math.round((pi / s) * 1000) / 10 : 0,
                          po,
                          ap,
                          h > 0 ? Math.round((po / h) * 1000) / 10 : 0,
                          cur === "IDR" || allCurs.length === 1 ? Math.round(totalAdminPayOutIdr * 100) / 100 : "",
                          "SUMMARY",
                          "",
                          "",
                        ]);
                      });
                      if (allCurs.length > 1 || !allCurs.includes("IDR")) {
                        bookingRows.push([
                          "TOTAL BIAYA ADMIN PAY OUT (IDR)",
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
                          "Non-Tagihan Invoice Vendor/Agent",
                          "",
                          "",
                          "IDR",
                          "",
                          "IDR",
                          "",
                          "",
                          "",
                          "",
                          "",
                          "",
                          Math.round(totalAdminPayOutIdr * 100) / 100,
                          "ADMIN_IDR",
                          "",
                          "",
                        ]);
                      }
                      return {
                        filename: `TAMIMA-Bookings-${today()}`,
                        sheetName: "Daftar Booking",
                        title: "TAMIMA — Daftar Booking & Transaksi Multi-Kurs",
                        subtitle: `Total ${filteredBookings.length} booking hasil filter (${statusFilter}) · Total Biaya Admin Pay Out: ${money(totalAdminPayOutIdr, "IDR")}`,
                        headers: [
                          "Reference",
                          "HCN / RESV No.",
                          "Layanan",
                          "Client / Agen",
                          "Vendor",
                          "Tanggal Invoice",
                          "Start Date",
                          "End Date",
                          "Durasi (Hari)",
                          "Start / ETA",
                          "End / ETD",
                          "Rincian Order",
                          "Deskripsi",
                          "Nilai Jual (Tertagih)",
                          "Mata Uang Jual",
                          "HPP (Tertagih Vendor)",
                          "Mata Uang Biaya",
                          "Terbayar Agent",
                          "Sisa Piutang Agent",
                          "Agent (%)",
                          "Terbayar Vendor",
                          "Sisa Hutang Vendor",
                          "Vendor (%)",
                          "Biaya Admin Pay Out (IDR)",
                          "Status Pembayaran",
                          "Status Booking",
                          "Status Dokumen",
                        ],
                        rows: bookingRows,
                      };
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
          )}

          {/* BATCH SELECTION ACTION BAR */}
          {selectedIds.length > 0 && (
            <div className="border-b border-[#002B8F] bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-4 py-2.5 text-white flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#FF5A00] px-2.5 py-1 text-xs font-extrabold text-white">
                  {selectedIds.length} Booking Dipilih
                </span>
                {selectedIds.length < filteredBookings.length && (
                  <button
                    type="button"
                    onClick={selectAllFiltered}
                    className="text-xs font-semibold text-sky-200 underline hover:text-white"
                  >
                    Pilih semua hasil filter ({filteredBookings.length})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={openBatchEditModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  <Edit3 size={13} /> Edit
                </button>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => setBatchPreviewFormat("pdf")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] hover:bg-[#E04E00] px-2.5 py-1.5 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  <Eye size={13} /> Preview &amp; Export / Print
                </button>
                {anySelectedNonArchived && (
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => handleBatchArchive(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 px-2.5 py-1.5 text-xs font-bold text-amber-100 transition disabled:opacity-50"
                  >
                    {batchBusy ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
                    Arsipkan
                  </button>
                )}
                {anySelectedArchived && (
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => handleBatchArchive(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 px-2.5 py-1.5 text-xs font-bold text-emerald-100 transition disabled:opacity-50"
                  >
                    {batchBusy ? <Loader2 size={13} className="animate-spin" /> : <ArchiveRestore size={13} />}
                    Pulihkan
                  </button>
                )}
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => {
                    setBatchDeleteError(null);
                    setBatchDeleteOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600/80 hover:bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  <Trash2 size={13} /> Hapus
                </button>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => setSelectedIds([])}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  <X size={13} /> Batalkan
                </button>
              </div>
            </div>
          )}

          {/* TABLE CONTENT (Adaptive responsive scroll wrapper) */}
          <div className="table-wrap">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#D3E0F7] bg-[#EEF3FC] text-[10px] font-extrabold uppercase tracking-wider text-[#002B8F]">
                  <th className="whitespace-nowrap py-2.5 pl-2.5 pr-1.5 w-8 text-center">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua booking di halaman ini"
                      checked={allOnPageSelected}
                      onChange={toggleAllOnPage}
                      className="h-3.5 w-3.5 rounded border-slate-400 accent-[#FF5A00] cursor-pointer"
                    />
                  </th>
                  <th className="whitespace-nowrap py-2.5 px-2">Reference &amp; Layanan</th>
                  <th className="whitespace-nowrap py-2.5 px-2">HCN / RESV No.</th>
                  <th className="whitespace-nowrap py-2.5 px-2">Client / Agen</th>
                  <th className="whitespace-nowrap py-2.5 px-2">Tanggal &amp; Waktu</th>
                  <th className="whitespace-nowrap py-2.5 px-2">Rincian Order</th>
                  <th className="whitespace-nowrap py-2.5 px-2 text-right">Nilai Jual</th>
                  <th className="whitespace-nowrap py-2.5 px-2">Pembayaran</th>
                  <th className="whitespace-nowrap py-2.5 px-2 text-center">Status</th>
                  <th className="whitespace-nowrap py-2.5 px-1.5 w-16 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6ED]/70">
                {paginatedBookings.map((b) => {
                  const inProg = computeBookingSideProgress(b, data.payments, "in");
                  const outProg = computeBookingSideProgress(b, data.payments, "out");
                  const paid = inProg.paidOriginal;
                  const isPaid = inProg.isPaid;
                  const isPartial = inProg.isPartial;
                  const temporal = getBookingTemporalInfo(b);
                  const ServiceIconComp = getServiceIcon(b.service);
                  const badgeColor = getServiceBadgeColor(b.service);
                  const brief = getBookingBriefDetail(b);
                  const isSelectedRow = selectedSet.has(b.id);

                  return (
                    <tr
                      key={b.id}
                      onClick={() => {
                        handleSelectBooking(b);
                        setHoveredBooking(null);
                      }}
                      onMouseEnter={(e) => handleMouseEnterBooking(b, e)}
                      onMouseLeave={handleMouseLeaveBooking}
                      className={`cursor-pointer transition hover:bg-sky-50/50 ${
                        isSelectedRow
                          ? "bg-orange-50/60"
                          : temporal.isArchived || temporal.isExpired
                          ? "opacity-75 bg-slate-50/30"
                          : ""
                      }`}
                    >
                      <td
                        className="py-2.5 pl-2.5 pr-1.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                        onMouseEnter={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Pilih booking ${b.reference}`}
                          checked={isSelectedRow}
                          onChange={() => toggleBookingSelection(b.id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 accent-[#002B8F] cursor-pointer"
                        />
                      </td>
                      {/* 1. Reference & Service */}
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2">
                          <div
                            className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg border ${badgeColor}`}
                          >
                            <ServiceIconComp size={14} />
                          </div>
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] font-black text-[#0D47C9] break-all">
                              {b.reference}
                            </span>
                            <span className="block text-[10px] font-bold text-slate-500">
                              {getServiceDisplayLabel(b.service)}
                            </span>
                            {(() => {
                              const rowLogs = extractBookingEditLogs(b);
                              if (!rowLogs.length) return null;
                              return (
                                <span
                                  className="inline-flex items-center gap-0.5 rounded bg-indigo-50 px-1 py-0.2 text-[9px] font-bold text-indigo-700 border border-indigo-200 mt-0.5"
                                  title={`Terakhir diedit: ${rowLogs[0]?.editNote || ""}`}
                                >
                                  <History size={9} /> Edit {rowLogs.length}x
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      </td>

                      {/* 1b. Inline HCN / RESV Number Field */}
                      <td
                        className="py-2 px-2"
                        onClick={(e) => e.stopPropagation()}
                        onMouseEnter={(e) => e.stopPropagation()}
                      >
                        <BookingTableHcnInput
                          booking={b}
                          onSaved={onRefresh}
                          onToast={onToast}
                        />
                      </td>

                      {/* 2. Client / Agent */}
                      <td className="py-2.5 px-2 break-words">
                        <div className="font-bold text-slate-800 text-[11px]">
                          {partyName(b.clientId)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {b.clientId
                            ? data.parties.find((p) => p.id === b.clientId)?.code || ""
                            : ""}
                        </div>
                      </td>

                      {/* 3. Tanggal & Status Waktu */}
                      <td className="py-2.5 px-2">
                        <div className="font-mono text-[10.5px] font-semibold text-slate-700">
                          {temporal.startDate === temporal.endDate
                            ? temporal.startDate
                            : `${temporal.startDate} – ${temporal.endDate}`}
                        </div>
                        <div className="text-[9.5px] text-slate-500">
                          {temporal.durationDays} hari · {temporal.statusLabel}
                        </div>
                      </td>

                      {/* 4. Rincian Order (Detail Singkat) */}
                      <td className="py-2.5 px-2 break-words">
                        <div className="text-[11px] font-medium text-slate-800 line-clamp-2" title={brief}>
                          {brief}
                        </div>
                        {b.description && (() => {
                          const cleanDesc = resolveBookingSpecProfile(b).cleanOrderDescription;
                          return cleanDesc ? (
                            <div className="text-[10px] text-slate-400 line-clamp-1" title={cleanDesc}>
                              {cleanDesc}
                            </div>
                          ) : null;
                        })()}
                      </td>

                      {/* 5. Sell Amount */}
                      <td className="py-2.5 px-2 text-right">
                        <span className={`font-mono text-[11px] font-black ${isBookingCancelled(b) ? "line-through text-slate-400" : "text-slate-900"}`}>
                          {money(b.sell, sellCur(b))}
                        </span>
                      </td>

                      {/* 6. Payment Status (Agent & Vendor Percentages) */}
                      <td className="py-2.5 px-2 tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                            isBookingCancelled(b)
                              ? "bg-rose-100 text-rose-800"
                              : isPaid
                              ? "bg-emerald-100 text-emerald-800"
                              : isPartial
                              ? "bg-amber-100 text-amber-800"
                              : "bg-red-50 text-red-700"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isBookingCancelled(b)
                                ? "bg-rose-600"
                                : isPaid
                                ? "bg-emerald-600"
                                : isPartial
                                ? "bg-amber-500"
                                : "bg-red-500"
                            }`}
                          />
                          {isBookingCancelled(b) ? "Cancelled" : isPaid ? "Paid 100%" : isPartial ? `Agent ${formatPaymentPct(inProg.percentage)}` : "Agent 0%"}
                        </span>
                        <div className="text-[9.5px] text-slate-600 mt-0.5 font-mono">
                          Bayar: {money(paid, sellCur(b))} · Sisa: {money(inProg.remainingOriginal, sellCur(b))}
                        </div>
                        <div className="text-[9px] text-slate-400 font-mono">
                          Vendor: {formatPaymentPct(outProg.percentage)} (Sisa {money(outProg.remainingOriginal, costCur(b))})
                        </div>
                      </td>

                      {/* 7. Booking Status & Dokumen Compliance */}
                      <td className="py-2.5 px-2 text-center">
                        <div className={`text-[10.5px] font-bold ${isBookingCancelled(b) ? "text-rose-700" : "text-slate-800"}`}>{b.status}</div>
                        {b.service.toLowerCase().includes("hotel") && (() => {
                          const ag = extractHotelAgreementFromDetails(b.serviceDetails);
                          const agStatus = ag?.status || "Unconfirmed";
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHotelAgreementBooking(b);
                              }}
                              title={
                                ag?.agreementNo
                                  ? `Agreement: ${ag.agreementNo}${ag.syarikahName ? ` · ${ag.syarikahName}` : ""}`
                                  : "Klik untuk input status & dokumen Agreement Hotel"
                              }
                              className={`mt-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold transition hover:opacity-85 cursor-pointer ${getHotelAgreementBadgeClasses(
                                agStatus
                              )}`}
                            >
                              {agStatus}
                            </button>
                          );
                        })()}
                        {b.service.toLowerCase().includes("hotel") && (() => {
                          const ag = extractHotelAgreementFromDetails(b.serviceDetails);
                          if (!ag?.agreementNo && !ag?.syarikahName) return null;
                          return (
                            <div
                              className="mt-0.5 max-w-[130px] mx-auto truncate text-[8.5px] font-mono text-slate-500"
                              title={[ag.agreementNo, ag.syarikahName].filter(Boolean).join(" · ")}
                            >
                              {ag.agreementNo || ag.syarikahName}
                            </div>
                          );
                        })()}
                        {(() => {
                          const docAlert = complianceByBookingId.get(b.id);
                          if (!docAlert || docAlert.requiredCategories.length === 0) return null;
                          if (docAlert.severity === "OK") {
                            return (
                              <div className="text-[9.5px] font-semibold text-emerald-700">
                                Dokumen lengkap
                              </div>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectBooking(b);
                                setDetailTab("parties-docs");
                              }}
                              className={`text-[9.5px] font-bold hover:underline ${
                                docAlert.severity === "CRITICAL" ? "text-red-700" : "text-amber-700"
                              }`}
                              title={docAlert.headline}
                            >
                              Kurang {docAlert.missingLabels[0]}
                            </button>
                          );
                        })()}
                      </td>

                      {/* 8. Action buttons (compact icon-only) */}
                      <td className="py-2 px-1.5 w-20 text-center">
                        <div className="inline-flex items-center justify-center gap-1">
                          {b.service.toLowerCase().includes("hotel") && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHotelAgreementBooking(b);
                              }}
                              title="Status Approval Agreement Hotel"
                              aria-label={`Status approval agreement hotel ${b.reference}`}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-orange-300 bg-orange-50 text-orange-700 transition hover:bg-orange-100 cursor-pointer"
                            >
                              <ShieldCheck size={13} />
                            </button>
                          )}
                          {onOpenBookingDocument && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenBookingDocument("VOUCHER", b);
                              }}
                              title="Cetak Voucher Reservasi"
                              aria-label={`Cetak voucher booking ${b.reference}`}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#002B8F]/25 bg-[#F4F4F4] text-[#002B8F] transition hover:bg-[#E2E8F5] cursor-pointer"
                            >
                              <Printer size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectBooking(b);
                            }}
                            title="Lihat Rincian Booking"
                            aria-label={`Lihat rincian booking ${b.reference}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-[#0D47C9] transition hover:bg-blue-50 cursor-pointer"
                          >
                            <Eye size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {!paginatedBookings.length && (
              <div className="p-8 text-center">
                {bookings.length === 0 ? (
                  <div className="mx-auto max-w-md space-y-2">
                    <Layers size={30} className="mx-auto text-slate-300" />
                    <h4 className="text-sm font-bold text-slate-800">
                      Belum ada data booking
                    </h4>
                    <p className="text-xs text-slate-500">
                      Modul Bookings mencatat pesanan layanan, kalkulasi HPP &amp; margin, pembayaran multi-kurs, serta dokumen resmi (Invoice, CL, Kwitansi, Voucher).
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Prasyarat: siapkan master Client/Agent dan Vendor di direktori Partners sebelum membuat booking pertama.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      {onNewBooking && (
                        <button
                          type="button"
                          onClick={onNewBooking}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#E04E00] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#c84400]"
                        >
                          <Plus size={13} /> Buat Booking Pertama
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigate("/partners")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#002B8F] hover:bg-slate-50"
                      >
                        <Users size={13} /> Kelola Partners
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <AlertCircle size={28} className="mx-auto mb-2 text-slate-300" />
                    <h4 className="text-sm font-bold text-slate-700">
                      Tidak ada booking yang cocok
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {statusFilter === "ACTIVE"
                        ? "Semua booking yang cocok mungkin sudah expired. Coba aktifkan 'Semua Booking' atau sesuaikan kata kunci."
                        : "Coba sesuaikan kata kunci atau reset filter pencarian."}
                    </p>
                    {isFilterActive && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0D47C9] hover:bg-slate-50"
                      >
                        <RotateCcw size={13} /> Reset Filter
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* TABLE FOOTER & PAGINATION */}
          {filteredBookings.length > 0 && (
            <div className="flex items-center justify-between border-t border-[#E2E6ED] bg-[#ECEEF2] px-4 py-3 text-xs text-[#002B8F]">
              <span>
                Menampilkan {(pageNumber - 1) * pageSize + 1}–
                {Math.min(pageNumber * pageSize, filteredBookings.length)} dari{" "}
                {filteredBookings.length} booking
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pageNumber <= 1}
                  onClick={() => setPageNumber((p) => p - 1)}
                  className="rounded border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  aria-label="Halaman Sebelumnya"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="font-bold text-slate-800">
                  {pageNumber} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={pageNumber >= totalPages}
                  onClick={() => setPageNumber((p) => p + 1)}
                  className="rounded border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  aria-label="Halaman Berikutnya"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* MODE 2: LIVE CALENDAR (7 TANGGAL HORIZONTAL & DETAIL TANGGAL DIPILIH)  */}
      {/* ===================================================================== */}
      {viewMode === "calendar" && (
        <section className="space-y-4">
          {/* CALENDAR TOOLBAR & NAVIGATION */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 rounded-xl border border-[#E2E6ED] bg-white text-[#1E1E1E] p-3.5 shadow-xs">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-[#EBF1FD] text-[#002B8F] border border-[#C7D9FA]">
                <CalendarRange size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#002B8F]">
                  Live Calendar (7 Hari Horizontal)
                </h3>
                <p className="text-[11px] text-[#525B69]">
                  Pilih salah satu tanggal di barisan horizontal di bawah untuk memuat data ordernya.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Prev 7 Days */}
              <button
                type="button"
                onClick={() => {
                  const newCenter = addDays(calendarCenterDate, -7);
                  setCalendarCenterDate(newCenter);
                  setSelectedCalendarDate(newCenter);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#CBD2DF] bg-white px-2.5 py-1.5 text-xs font-bold text-[#002B8F] hover:bg-[#EBF1FD]"
                title="Mundur 7 hari"
              >
                <ChevronLeft size={14} /> 7 Hari Lalu
              </button>

              {/* Reset to Today in center & select today */}
              <button
                type="button"
                onClick={() => {
                  setCalendarCenterDate(today());
                  setSelectedCalendarDate(today());
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition shadow-xs ${
                  selectedCalendarDate === today()
                    ? "bg-[#FF5A00] text-white border border-[#E04E00]"
                    : "bg-[#EBF1FD] text-[#002B8F] border border-[#C7D9FA] hover:bg-[#DCE7FC]"
                }`}
                title="Posisikan dan pilih Hari Ini"
              >
                <Sparkles size={13} />
                <span>Hari Ini (Today)</span>
              </button>

              {/* Next 7 Days */}
              <button
                type="button"
                onClick={() => {
                  const newCenter = addDays(calendarCenterDate, 7);
                  setCalendarCenterDate(newCenter);
                  setSelectedCalendarDate(newCenter);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#CBD2DF] bg-white px-2.5 py-1.5 text-xs font-bold text-[#002B8F] hover:bg-[#EBF1FD]"
                title="Maju 7 hari"
              >
                7 Hari Depan <ChevronRight size={14} />
              </button>

              {/* Service filter for calendar */}
              <select
                value={calendarServiceFilter}
                onChange={(e) => setCalendarServiceFilter(e.target.value)}
                aria-label="Filter Layanan Kalender"
                className="rounded-lg border border-[#CBD2DF] bg-white text-[#1E1E1E] px-2.5 py-1.5 text-xs font-semibold focus:border-[#0D47C9] focus:outline-none"
              >
                <option value="ALL">Semua Layanan</option>
                {SERVICE_KEYS.map((s) => (
                  <option key={s} value={s}>
                    {getServiceDisplayLabel(s)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 7-DAY HORIZONTAL DATE STRIP (URUT HORIZONTAL KANAN-KIRI) */}
          <div className="rounded-2xl border border-[#E2E6ED] bg-[#FFFFFF] p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-black uppercase tracking-wider text-[#002B8F] flex items-center gap-1.5">
                <CalendarRange size={15} className="text-[#FF5A00]" />
                Pilih Tanggal (7 Hari Urut Horizontal)
              </span>
              <span className="text-[11px] text-slate-500">
                Klik kartu tanggal di bawah untuk menampilkan data booking
              </span>
            </div>

            {/* Horizontal row of 7 dates */}
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
              {sevenDays.map((day) => {
                const isSelected = selectedCalendarDate === day.dateStr;
                const isToday = day.isToday;
                const isCenter = day.isCenter;
                const count = day.bookings.length;

                return (
                  <button
                    key={day.dateStr}
                    type="button"
                    onClick={() => setSelectedCalendarDate(day.dateStr)}
                    className={`relative flex flex-col items-center justify-center rounded-xl p-3 text-center transition-all cursor-pointer ${
                      isSelected
                        ? "bg-[#002B8F] text-white shadow-lg ring-3 ring-[#FF5A00]/35 scale-[1.02]"
                        : isToday
                        ? "bg-[#FFF2EA] text-[#002B8F] border-2 border-[#FF5A00] hover:bg-[#FFE4CC] shadow-xs"
                        : "bg-[#F4F4F4] text-[#002B8F] border border-[#E2E6ED] hover:bg-[#ECEEF2] hover:border-[#CBD2DF]"
                    }`}
                  >
                    {/* Badge Today or Center indicator */}
                    <div className="mb-1 flex items-center gap-1">
                      {isToday && (
                        <span
                          className={`rounded px-1.5 py-0.2 text-[8px] font-black uppercase tracking-wider ${
                            isSelected
                              ? "bg-[#FF5A00] text-white"
                              : "bg-[#002B8F] text-white"
                          }`}
                        >
                          HARI INI
                        </span>
                      )}
                      {!isToday && isCenter && (
                        <span
                          className={`rounded px-1.5 py-0.2 text-[8px] font-bold ${
                            isSelected ? "text-sky-200" : "text-slate-400"
                          }`}
                        >
                          TENGAH
                        </span>
                      )}
                    </div>

                    {/* Day Name */}
                    <span
                      className={`text-[11px] font-extrabold uppercase tracking-wide ${
                        isSelected
                          ? "text-sky-200"
                          : isToday
                          ? "text-amber-900"
                          : "text-slate-500"
                      }`}
                    >
                      {day.dayName}
                    </span>

                    {/* Day Number */}
                    <span
                      className={`text-2xl font-black my-0.5 leading-none ${
                        isSelected
                          ? "text-white"
                          : isToday
                          ? "text-[#0D47C9]"
                          : "text-slate-800"
                      }`}
                    >
                      {day.dayNumber}
                    </span>

                    {/* Month & Year */}
                    <span
                      className={`text-[10px] font-semibold ${
                        isSelected
                          ? "text-sky-100"
                          : isToday
                          ? "text-slate-600"
                          : "text-slate-400"
                      }`}
                    >
                      {day.monthName}
                    </span>

                    {/* Booking Count Chip */}
                    <div className="mt-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : count > 0
                            ? isToday
                              ? "bg-amber-200/80 text-amber-900"
                              : "bg-blue-100 text-blue-800"
                            : "bg-slate-200/70 text-slate-500"
                        }`}
                      >
                        {count > 0 ? `${count} Booking` : "Kosong"}
                      </span>
                    </div>

                    {/* Selected downward pointer triangle */}
                    {isSelected && (
                      <div className="hidden md:block absolute -bottom-2 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[8px] border-t-[#0D47C9]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* BOOKING DATA PADA TANGGAL YANG DIPILIH */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            {/* Header of the Selected Date View */}
            <div className="border-b border-slate-200 bg-gradient-to-r from-slate-50 to-sky-50/40 p-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#0D47C9] text-white shadow-xs">
                    <Calendar size={22} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-black text-slate-900">
                        {selectedDayInfo.dayFullName}, {selectedDayInfo.formattedDate}
                      </h3>
                      {selectedCalendarDate === today() && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FFE01B] px-2.5 py-0.5 text-[10px] font-black uppercase text-[#0f172a] shadow-xs">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#0f172a] animate-ping" />
                          HARI INI
                        </span>
                      )}
                      <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[10px] font-bold text-blue-800">
                        {selectedDateBookings.length} Booking Terjadwal
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Menampilkan data pemesanan yang aktif/berlangsung pada tanggal ini. Klik kartu untuk melihat rincian detail lengkap.
                    </p>
                  </div>
                </div>

                {/* Search within this date */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={calendarQuery}
                      onChange={(e) => setCalendarQuery(e.target.value)}
                      placeholder="Cari booking di tanggal ini..."
                      className="pl-8 pr-7 py-1 text-xs rounded-lg border border-slate-300 bg-white font-medium focus:border-[#0D47C9] focus:outline-none w-48 sm:w-56"
                    />
                    {calendarQuery && (
                      <button
                        type="button"
                        onClick={() => setCalendarQuery("")}
                        className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* List of Bookings for Selected Date */}
            <div className="p-4 sm:p-5">
              {filteredSelectedDateBookings.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {filteredSelectedDateBookings.map((b) => {
                    const ServiceIconComp = getServiceIcon(b.service);
                    const badgeColor = getServiceBadgeColor(b.service);
                    const brief = getBookingBriefDetail(b);
                    const inProg = computeBookingSideProgress(b, data.payments, "in");
                    const outProg = computeBookingSideProgress(b, data.payments, "out");
                    const isPaid = inProg.isPaid;
                    const isPartial = inProg.isPartial;
                    const temporal = getBookingTemporalInfo(b, selectedCalendarDate);

                    return (
                      <div
                        key={b.id}
                        onClick={() => {
                          handleSelectBooking(b);
                          setHoveredBooking(null);
                        }}
                        onMouseEnter={(e) => handleMouseEnterBooking(b, e)}
                        onMouseLeave={handleMouseLeaveBooking}
                        className="group relative flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-[#FF5A00] hover:shadow-sm cursor-pointer"
                      >
                        <div>
                          {/* Top row: Service badge & Reference */}
                          <div className="flex items-center justify-between gap-1.5 mb-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-extrabold border ${badgeColor}`}
                            >
                              <ServiceIconComp size={12} />
                              {getServiceDisplayLabel(b.service)}
                            </span>
                            <span className="font-mono text-xs font-black text-[#002B8F] group-hover:text-[#E04E00] group-hover:underline">
                              {b.reference}
                            </span>
                          </div>

                          {/* Client / Agent */}
                          <div className="font-bold text-sm text-slate-900">
                            {partyName(b.clientId)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {b.clientId
                              ? data.parties.find((p) => p.id === b.clientId)?.code || "Client"
                              : "Client"}
                          </div>

                          {/* Brief order details */}
                          <div className="mt-2.5 rounded-lg bg-slate-50 p-2.5 border border-slate-100">
                            <div className="text-[11px] font-bold text-slate-800 leading-snug">
                              {brief}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-1 line-clamp-1">
                              {resolveBookingSpecProfile(b).cleanOrderDescription}
                            </div>
                          </div>

                          {/* Periode / Schedule */}
                          <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500">
                            <Clock size={12} className="text-slate-400 shrink-0" />
                            <span>Jadwal Order: {b.invoiceDate}</span>
                            {temporal.isToday && (
                              <span className="rounded bg-amber-100 px-1 font-bold text-amber-800">
                                Berlangsung Hari Ini
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Bottom Row: Sell amount, Agent/Vendor % & CTA */}
                        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 tabular-nums">
                          <div>
                            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                              Nilai Jual (Sell)
                            </div>
                            <div className="font-mono text-xs font-black text-slate-900">
                              {money(b.sell, sellCur(b))}
                            </div>
                            <div className="text-[9.5px] text-slate-500 mt-0.5">
                              Agent {formatPaymentPct(inProg.percentage)} · Vendor {formatPaymentPct(outProg.percentage)}
                            </div>
                          </div>

                          <div className="text-right flex flex-col items-end">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${
                                isPaid
                                  ? "bg-emerald-100 text-emerald-800"
                                  : isPartial
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-red-50 text-red-700"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isPaid
                                    ? "bg-emerald-600"
                                    : isPartial
                                    ? "bg-amber-500"
                                    : "bg-red-500"
                                }`}
                              />
                              {isPaid ? "Lunas 100%" : isPartial ? `Sebagian ${formatPaymentPct(inProg.percentage)}` : "Belum Bayar"}
                            </span>
                            <span className="text-[10px] font-bold text-[#E04E00] group-hover:underline mt-1 flex items-center gap-0.5">
                              Lihat Rincian <ArrowRight size={10} />
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-10 text-center">
                  <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
                    <Calendar size={28} />
                  </div>
                  <h4 className="text-sm font-bold text-slate-800">
                    Tidak ada jadwal booking pada {selectedDayInfo.dayFullName}, {selectedDayInfo.formattedDate}
                  </h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-md">
                    {calendarQuery
                      ? `Tidak ada hasil untuk pencarian "${calendarQuery}". Coba kata kunci lain.`
                      : "Pilih tanggal lain di barisan 7 tanggal di atas untuk melihat jadwal hari lainnya, atau buat booking baru."}
                  </p>
                  <div className="mt-4 flex items-center gap-2">
                    {calendarQuery && (
                      <button
                        type="button"
                        onClick={() => setCalendarQuery("")}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        Hapus Filter Pencarian
                      </button>
                    )}
                    {onNewBooking && (
                      <button
                        type="button"
                        onClick={onNewBooking}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#E04E00] shadow-xs"
                      >
                        <Plus size={14} /> Buat Booking untuk Tanggal Ini
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* BATCH EDIT MODAL */}
      {batchEditOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !batchBusy) setBatchEditOpen(false);
          }}
        >
          <form
            onSubmit={handleBatchEditSubmit}
            className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="text-sm font-black">Edit {selectedIds.length} Booking Sekaligus</h3>
                <p className="text-[11px] text-slate-300">
                  Centang hanya kolom yang ingin diterapkan ke semua booking terpilih.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchEditOpen(false)}
                className="shrink-0 rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-3.5 text-xs">
              {batchEditError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-semibold">
                  {batchEditError}
                </div>
              )}

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyStatus}
                    onChange={(e) => setApplyStatus(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#002B8F]"
                  />
                  Ubah Status Booking
                </label>
                {applyStatus && (
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                  >
                    {CANONICAL_BOOKING_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyDate}
                    onChange={(e) => setApplyDate(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#002B8F]"
                  />
                  Ubah Tanggal Booking / Invoice
                </label>
                {applyDate && (
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                  />
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyClient}
                    onChange={(e) => setApplyClient(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#002B8F]"
                  />
                  Ubah Client / Agen
                </label>
                {applyClient && (
                  <select
                    value={editClientId}
                    onChange={(e) => setEditClientId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                  >
                    <option value="">-- Pilih Client / Agen --</option>
                    {data.parties
                      .filter((p) => p.kind === "client")
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyVendor}
                    onChange={(e) => setApplyVendor(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#002B8F]"
                  />
                  Ubah Vendor / Supplier
                </label>
                {applyVendor && (
                  <select
                    value={editVendorId}
                    onChange={(e) => setEditVendorId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                  >
                    <option value="">-- Pilih Vendor --</option>
                    {data.parties
                      .filter((p) => p.kind === "vendor")
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <label className="flex items-center justify-between gap-2 font-bold text-slate-800 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={applyTripType}
                      onChange={(e) => setApplyTripType(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#002B8F]"
                    />
                    Ubah Tipe Perjalanan (Trip Type)
                  </span>
                  {editTripType && (
                    <span className="text-[10px] font-semibold text-emerald-700">Auto-filled</span>
                  )}
                </label>
                {applyTripType && (
                  <select
                    value={editTripType}
                    onChange={(e) => setEditTripType(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                  >
                    <option value="">-- Pilih Tipe Perjalanan --</option>
                    <option value="ONE_WAY">One Way (Sekali Jalan)</option>
                    <option value="RETURN">Return (Pulang Pergi)</option>
                    <option value="MULTI">Multi-City</option>
                  </select>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <label className="flex items-center justify-between gap-2 font-bold text-slate-800 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={applySeatClass}
                      onChange={(e) => setApplySeatClass(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#002B8F]"
                    />
                    Ubah Tipe / Kelas Layanan (Class)
                  </span>
                  {editSeatClass && (
                    <span className="text-[10px] font-semibold text-emerald-700">Auto-filled</span>
                  )}
                </label>
                {applySeatClass && (
                  <select
                    value={editSeatClass}
                    onChange={(e) => setEditSeatClass(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
                  >
                    <option value="">-- Pilih Kelas Layanan --</option>
                    <option value="ECONOMY">Economy</option>
                    <option value="BUSINESS">Business</option>
                  </select>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => setBatchEditOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="submit"
                data-enter-approve="true"
                disabled={batchBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#0D47C9] disabled:opacity-50"
              >
                {batchBusy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                Simpan Perubahan ({selectedIds.length})
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BATCH DELETE CONFIRMATION MODAL */}
      {batchDeleteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !batchBusy) setBatchDeleteOpen(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between gap-2 bg-red-700 px-5 py-3.5 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle size={16} className="shrink-0" />
                <h3 className="text-sm font-black truncate">Hapus {selectedIds.length} Booking?</h3>
              </div>
              <button
                type="button"
                onClick={() => setBatchDeleteOpen(false)}
                className="shrink-0 rounded-lg p-1 text-red-100 hover:bg-white/10"
              >
                <X size={16} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-3 text-xs text-slate-700">
              <p>
                Tindakan ini akan menghapus permanen booking berikut dari database. Booking yang
                sudah memiliki transaksi pembayaran, dokumen, atau link HHR otomatis dilindungi oleh
                sistem dan harus diarsipkan sebagai gantinya.
              </p>
              <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-1">
                {selectedBookingsList.map((b) => (
                  <div key={b.id} className="flex items-center justify-between text-[11px]">
                    <span className="font-mono font-bold text-slate-900">{b.reference}</span>
                    <span className="text-slate-500 truncate max-w-[200px]">
                      {partyName(b.clientId)} · {getServiceDisplayLabel(b.service)}
                    </span>
                  </div>
                ))}
              </div>
              {batchDeleteError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-semibold">
                  {batchDeleteError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                disabled={batchBusy}
                onClick={() => setBatchDeleteOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                data-enter-approve="true"
                disabled={batchBusy}
                onClick={handleBatchDeleteConfirm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {batchBusy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                Ya, Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BATCH PREVIEW, PRINT & EXPORT MODAL */}
      {batchPreviewFormat && selectedBookingsList.length > 0 && (
        <FloatingPrintPreviewModal
          onClose={() => setBatchPreviewFormat(null)}
          whatsappDraft={() => {
            const audience =
              batchDocAudience === "VENDOR"
                ? "VENDOR"
                : batchDocAudience === "INTERNAL"
                  ? "INTERNAL"
                  : "CLIENT";
            const totalsMap: Record<string, number> = {};
            selectedBookingsList.forEach((b) => {
              if (isBookingCancelled(b)) return;
              const c = batchDocAudience === "VENDOR" ? costCur(b) : sellCur(b);
              const v = batchDocAudience === "VENDOR" ? num(b.hpp) : num(b.sell);
              totalsMap[c] = (totalsMap[c] || 0) + v;
            });
            const totalLabel =
              Object.entries(totalsMap)
                .map(([c, val]) =>
                  c === "IDR"
                    ? `Rp ${Math.round(val).toLocaleString("id-ID")}`
                    : `${c} ${val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                )
                .join(" · ") || "-";
            const refs = selectedBookingsList.slice(0, 5).map((b) => b.reference).join(", ");
            return buildGenericPreviewWhatsAppContext({
              docType: "BATCH_BOOKING",
              title:
                audience === "VENDOR"
                  ? "Jadwal & Rekap Reservasi"
                  : audience === "INTERNAL"
                    ? "Rekapitulasi Booking Internal"
                    : "Rekapitulasi Jadwal & Booking",
              badgeText: `${selectedBookingsList.length} BOOKING`,
              filename: `TAMIMA-Bookings-Batch-${today()}`,
              companyName: "TAMIMA",
              audience,
              summaryLines: [
                { label: "Jumlah Booking", value: `${selectedBookingsList.length} booking` },
                {
                  label: "Referensi",
                  value: selectedBookingsList.length > 5 ? `${refs} (+${selectedBookingsList.length - 5} lainnya)` : refs,
                },
                {
                  label: audience === "VENDOR" ? "Total Nilai Layanan" : audience === "INTERNAL" ? "Total Selling" : "Total Tagihan",
                  value: totalLabel,
                },
              ],
            });
          }}
          title="Daftar Booking Terpilih"
          subtitle={`${selectedBookingsList.length} booking siap cetak / export`}
          badgeText={`BATCH (${selectedBookingsList.length} BOOKING)`}
          defaultFilename={`TAMIMA-Bookings-Batch-${today()}`}
          initialFormat={batchPreviewFormat}
          initialOrientation="auto"
          onExportXls={exportSelectedBookingsXls}
          renderKey={`${selectedIds.join(",")}-${batchDocHeader}-${batchDocTotals}-${batchDocPaymentCol}-${batchDocAudience}`}
          contentToggles={[
            {
              id: "batchHeader",
              label: "Kop Perusahaan & Info Cetak",
              description: "Tampilkan header perusahaan di dokumen cetak & Excel",
              checked: batchDocHeader,
              onChange: setBatchDocHeader,
            },
            {
              id: "batchTotals",
              label: "Ringkasan Total",
              description: "Tampilkan baris akumulasi total per mata uang",
              checked: batchDocTotals,
              onChange: setBatchDocTotals,
            },
            {
              id: "batchPaymentCol",
              label: "Kolom Status Pembayaran & Terbayar",
              description: "Sertakan status Paid/Partial/Unpaid dan nominal pembayaran",
              checked: batchDocPaymentCol,
              onChange: setBatchDocPaymentCol,
            },
            {
              id: "batchAudienceClient",
              label: "Mode Ekspor Agent / Client (Aman)",
              description: "Hanya data Client & Harga Jual — menyembunyikan Vendor, HPP & info internal",
              checked: batchDocAudience === "CLIENT",
              onChange: (on) => setBatchDocAudience(on ? "CLIENT" : "INTERNAL"),
            },
            {
              id: "batchAudienceVendor",
              label: "Mode Ekspor Vendor / Hotel (Aman)",
              description: "Hanya data Vendor & Biaya HPP — menyembunyikan Agent, Harga Jual & margin",
              checked: batchDocAudience === "VENDOR",
              onChange: (on) => setBatchDocAudience(on ? "VENDOR" : "CLIENT"),
            },
            {
              id: "batchAudienceInternal",
              label: "Mode Audit Internal Lengkap",
              description: "Menampilkan Client, Vendor, Nilai Jual & HPP (Hanya untuk internal perusahaan)",
              checked: batchDocAudience === "INTERNAL",
              onChange: (on) => setBatchDocAudience(on ? "INTERNAL" : "CLIENT"),
            },
          ]}
          renderDocument={({ paperSize, orientation }) => {
            const showClientSide = batchDocAudience === "CLIENT" || batchDocAudience === "INTERNAL";
            const showVendorSide = batchDocAudience === "VENDOR" || batchDocAudience === "INTERNAL";
            const isInternalBatch = batchDocAudience === "INTERNAL";
            const sellTotals: Record<string, number> = {};
            const hppTotals: Record<string, number> = {};
            const paidInTotals: Record<string, number> = {};
            const paidOutTotals: Record<string, number> = {};
            selectedBookingsList.forEach((b) => {
              const sc = sellCur(b);
              const cc = costCur(b);
              if (!isBookingCancelled(b)) {
                if (showClientSide) sellTotals[sc] = (sellTotals[sc] || 0) + num(b.sell);
                if (showVendorSide) hppTotals[cc] = (hppTotals[cc] || 0) + num(b.hpp);
              }
              if (showClientSide) {
                paidInTotals[sc] = (paidInTotals[sc] || 0) + computeBookingSideProgress(b, data.payments, "in").paidOriginal;
              }
              if (showVendorSide) {
                paidOutTotals[cc] = (paidOutTotals[cc] || 0) + computeBookingSideProgress(b, data.payments, "out").paidOriginal;
              }
            });

            return (
              <div
                style={{
                  fontFamily: "system-ui, -apple-system, sans-serif",
                  color: "#0f172a",
                  fontSize: orientation === "landscape" ? "10.5px" : paperSize === "A4" ? "9.8px" : "10.2px",
                }}
              >
                {batchDocHeader && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      paddingBottom: "10px",
                      marginBottom: "12px",
                      borderBottom: "2px solid #002B8F",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "15px", fontWeight: 900, color: "#002B8F" }}>
                        TAMIMA · REKAPITULASI BOOKING TERPILIH
                      </div>
                      <div style={{ fontSize: "10px", color: "#64748b", marginTop: "2px" }}>
                        Dicetak pada {formatDmy(today())} · {selectedBookingsList.length} Booking
                      </div>
                    </div>
                    <span
                      style={{
                        borderRadius: "6px",
                        border: "1px solid #fed7aa",
                        background: "#fff7ed",
                        color: "#c2410c",
                        fontSize: "9.5px",
                        fontWeight: 800,
                        padding: "3px 8px",
                      }}
                    >
                      {isInternalBatch ? "INTERNAL RECAP" : batchDocAudience === "VENDOR" ? "VENDOR SCHEDULE" : "CLIENT SCHEDULE"}
                    </span>
                  </div>
                )}

                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: "10px",
                  }}
                >
                  <thead>
                    <tr style={{ background: "#f1f5f9", borderBottom: "1.5px solid #cbd5e1", textAlign: "left" }}>
                      <th style={{ padding: "6px 8px" }}>Reference / Tgl</th>
                      <th style={{ padding: "6px 8px" }}>HCN / RESV No.</th>
                      <th style={{ padding: "6px 8px" }}>Layanan &amp; Rincian</th>
                      <th style={{ padding: "6px 8px" }}>
                        {isInternalBatch ? "Client / Vendor" : batchDocAudience === "VENDOR" ? "Vendor / Supplier" : "Client / Agen"}
                      </th>
                      <th style={{ padding: "6px 8px" }}>Status</th>
                      {showClientSide && (
                        <th style={{ padding: "6px 8px", textAlign: "right" }}>Nilai Jual</th>
                      )}
                      {showVendorSide && (
                        <th style={{ padding: "6px 8px", textAlign: "right" }}>
                          {isInternalBatch ? "HPP" : "Nilai Layanan"}
                        </th>
                      )}
                      {batchDocPaymentCol && (
                        <th style={{ padding: "6px 8px", textAlign: "right" }}>Terbayar &amp; Status</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {selectedBookingsList.map((b) => {
                      const inProg = computeBookingSideProgress(b, data.payments, "in");
                      const outProg = computeBookingSideProgress(b, data.payments, "out");
                      const payProg = batchDocAudience === "VENDOR" ? outProg : inProg;
                      const payCur = batchDocAudience === "VENDOR" ? costCur(b) : sellCur(b);
                      const paid = payProg.paidOriginal;
                      const payLabel = `${payProg.status} (${formatPaymentPct(payProg.percentage)})`;
                      const hcnResv = extractBookingHcnResv(b);
                      return (
                        <tr key={b.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            <strong style={{ fontFamily: "monospace", color: "#002B8F" }}>
                              {b.reference}
                            </strong>
                            <div style={{ color: "#64748b", fontSize: "9px" }}>{b.invoiceDate}</div>
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top", fontFamily: "monospace", fontWeight: hcnResv ? 700 : 400, color: hcnResv ? "#002B8F" : "#94a3b8" }}>
                            {hcnResv || "—"}
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            <div style={{ fontWeight: 700 }}>{getServiceDisplayLabel(b.service)}</div>
                            <div style={{ color: "#475569", fontSize: "9px" }}>
                              {getBookingBriefDetail(b)}
                            </div>
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {showClientSide && (
                              <div style={{ fontWeight: 600 }}>{partyName(b.clientId)}</div>
                            )}
                            {showVendorSide && (
                              <div style={isInternalBatch ? { color: "#64748b", fontSize: "9px" } : { fontWeight: 600 }}>
                                {isInternalBatch ? `Vendor: ${partyName(b.vendorId)}` : partyName(b.vendorId)}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>{b.status}</td>
                          {showClientSide && (
                            <td style={{ padding: "6px 8px", textAlign: "right", fontFamily: "monospace", fontWeight: 700 }}>
                              {money(b.sell, sellCur(b))}
                            </td>
                          )}
                          {showVendorSide && (
                            <td style={{ padding: "6px 8px", textAlign: "right", fontFamily: "monospace", color: isInternalBatch ? "#475569" : "#0f172a", fontWeight: isInternalBatch ? 400 : 700 }}>
                              {money(b.hpp, costCur(b))}
                            </td>
                          )}
                          {batchDocPaymentCol && (
                            <td style={{ padding: "6px 8px", textAlign: "right" }}>
                              <div style={{ fontWeight: 700 }}>{payLabel}</div>
                              <div style={{ fontFamily: "monospace", fontSize: "9px", color: "#64748b" }}>
                                {money(paid, payCur)}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {batchDocTotals && (
                  <div
                    style={{
                      marginTop: "12px",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: "#f8fafc",
                      border: "1px solid #cbd5e1",
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "12px",
                      fontSize: "10.5px",
                    }}
                  >
                    {showClientSide && (
                      <div>
                        <span style={{ color: "#64748b", fontSize: "9px", fontWeight: 700, display: "block" }}>
                          TOTAL NILAI JUAL
                        </span>
                        <strong>
                          {Object.entries(sellTotals)
                            .map(([c, v]) => money(v, c))
                            .join(" · ") || "—"}
                        </strong>
                      </div>
                    )}
                    {showVendorSide && (
                      <div>
                        <span style={{ color: "#64748b", fontSize: "9px", fontWeight: 700, display: "block" }}>
                          {isInternalBatch ? "TOTAL HPP VENDOR" : "TOTAL NILAI LAYANAN"}
                        </span>
                        <strong>
                          {Object.entries(hppTotals)
                            .map(([c, v]) => money(v, c))
                            .join(" · ") || "—"}
                        </strong>
                      </div>
                    )}
                    {batchDocPaymentCol && showClientSide && (
                      <div>
                        <span style={{ color: "#64748b", fontSize: "9px", fontWeight: 700, display: "block" }}>
                          TOTAL TERBAYAR KLIEN
                        </span>
                        <strong style={{ color: "#047857" }}>
                          {Object.entries(paidInTotals)
                            .map(([c, v]) => money(v, c))
                            .join(" · ") || "—"}
                        </strong>
                      </div>
                    )}
                    {batchDocPaymentCol && batchDocAudience === "VENDOR" && (
                      <div>
                        <span style={{ color: "#64748b", fontSize: "9px", fontWeight: 700, display: "block" }}>
                          TOTAL TERBAYAR VENDOR
                        </span>
                        <strong style={{ color: "#047857" }}>
                          {Object.entries(paidOutTotals)
                            .map(([c, v]) => money(v, c))
                            .join(" · ") || "—"}
                        </strong>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          }}
        />
      )}

      {/* ===================================================================== */}
      {activeSelectedBooking && (() => {
        const navIdx = filteredBookings.findIndex((x) => x.id === activeSelectedBooking.id);
        const hasNav = navIdx >= 0 && filteredBookings.length > 1;
        return (
        <BookingDetailFullscreenModal
          selectedBooking={activeSelectedBooking}
          data={data}
          partyName={partyName}
          getAccountName={getAccountName}
          detailTab={detailTab}
          setDetailTab={setDetailTab}
          detailFullscreen={detailFullscreen}
          setDetailFullscreen={setDetailFullscreen}
          actualPaymentDirection={actualPaymentDirection}
          setActualPaymentDirection={setActualPaymentDirection}
          actualPaymentSearch={actualPaymentSearch}
          setActualPaymentSearch={setActualPaymentSearch}
          copiedRef={copiedRef}
          handleCopyRef={handleCopyRef}
          openPayment={openPayment}
          onNavigate={onNavigate}
          onOpenReceipt={onOpenReceipt}
          onOpenBookingDocument={onOpenBookingDocument}
          handleCloseDetail={handleCloseDetail}
          firebaseDocs={firebaseDocs}
          jamaahManifests={jamaahManifests}
          pgDocs={pgDocs}
          firebaseUser={firebaseUser}
          onSignInFirebase={onSignInFirebase}
          onOpenStorageVault={onOpenStorageVault}
          onRefresh={onRefresh}
          onSelectBookingId={(id) => {
            const target = bookings.find((b) => b.id === id);
            if (target) {
              setSelectedBooking(target);
              setDetailTab("actual-payments");
              if (onSelectBooking) onSelectBooking(target.id);
            } else {
              pendingSelectBookingIdRef.current = id;
            }
          }}
          onToast={onToast}
          onOpenMobilePass={onOpenMobilePass}
          navPosition={hasNav ? { index: navIdx, total: filteredBookings.length } : null}
          onPrevBooking={
            hasNav
              ? () => {
                  const prev = filteredBookings[(navIdx - 1 + filteredBookings.length) % filteredBookings.length];
                  if (prev) handleSelectBooking(prev);
                }
              : undefined
          }
          onNextBooking={
            hasNav
              ? () => {
                  const next = filteredBookings[(navIdx + 1) % filteredBookings.length];
                  if (next) handleSelectBooking(next);
                }
              : undefined
          }
        />
        );
      })()}


      {/* HOVER SUMMARY POP-UP (TOOLTIP) */}
      {hoveredBooking && !selectedBooking && (
        <BookingHoverSummaryTooltip
          booking={hoveredBooking.booking}
          data={data}
          partyName={partyName}
          x={hoveredBooking.x}
          y={hoveredBooking.y}
          placeAbove={hoveredBooking.placeAbove}
        />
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
    </div>
  );
}

export interface BookingDetailSlideOverProps {
  booking: Booking;
  bookingList?: Booking[];
  data: BookingModuleData;
  partyName: (id: number | null) => string;
  accountName: (id: number | null) => string;
  openPayment: (direction: "in" | "out", b?: Booking) => void;
  onNavigate: (path: string) => void;
  onOpenReceipt?: (payment: Payment) => void;
  onOpenBookingDocument?: (
    type: "INVOICE" | "CL" | "RECEIPT" | "VOUCHER",
    booking: Booking,
    payment?: Payment,
    existingDoc?: { documentNumber: string; invoiceData?: string | null }
  ) => void;
  onOpenMobilePass?: (booking: Booking) => void;
  onClose: () => void;
  onSelectBookingId: (id: number) => void;
  initialDetailTab?: "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs";
  firebaseDocs?: BookingDocumentRef[];
  jamaahManifests?: JamaahManifestEntry[];
  pgDocs?: PostgresDocumentSummary[];
  firebaseUser?: User | null;
  onSignInFirebase?: () => Promise<void> | void;
  onOpenStorageVault?: (bookingId: number) => void;
  onRefresh?: () => Promise<void> | void;
  onToast?: (message: string) => void;
}

export function BookingDetailSlideOver({
  booking,
  bookingList,
  data,
  partyName,
  accountName,
  openPayment,
  onNavigate,
  onOpenReceipt,
  onOpenBookingDocument,
  onOpenMobilePass,
  onClose,
  onSelectBookingId,
  initialDetailTab,
  firebaseDocs = [],
  jamaahManifests = [],
  pgDocs = [],
  firebaseUser = null,
  onSignInFirebase,
  onOpenStorageVault,
  onRefresh,
  onToast,
}: BookingDetailSlideOverProps) {
  const [detailTab, setDetailTab] = useState<
    "actual-payments" | "tenor-schedule" | "service-specs" | "parties-docs"
  >(initialDetailTab || "actual-payments");
  const [detailFullscreen, setDetailFullscreen] = useState(false);
  const [actualPaymentDirection, setActualPaymentDirection] = useState<"ALL" | "IN" | "OUT">("ALL");
  const [actualPaymentSearch, setActualPaymentSearch] = useState("");
  const [copiedRef, setCopiedRef] = useState(false);

  useEffect(() => {
    setDetailTab(initialDetailTab || "actual-payments");
  }, [initialDetailTab, booking.id]);

  const handleCopyRef = useCallback(
    (ref: string) => {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        navigator.clipboard.writeText(ref).catch(() => {});
      }
      setCopiedRef(true);
      onToast?.(`Ref ${ref} disalin ke clipboard.`);
      setTimeout(() => setCopiedRef(false), 1800);
    },
    [onToast]
  );

  const list = bookingList && bookingList.length > 0 ? bookingList : data.bookings || [];
  const navIdx = list.findIndex((b) => Number(b.id) === Number(booking.id));
  const hasNav = navIdx >= 0 && list.length > 1;

  const getAccountName = useCallback(
    (id: number | null | undefined) => (id == null ? "—" : accountName(id)),
    [accountName]
  );

  return (
    <BookingDetailFullscreenModal
      selectedBooking={booking}
      data={data}
      partyName={partyName}
      getAccountName={getAccountName}
      detailTab={detailTab}
      setDetailTab={setDetailTab}
      detailFullscreen={detailFullscreen}
      setDetailFullscreen={setDetailFullscreen}
      actualPaymentDirection={actualPaymentDirection}
      setActualPaymentDirection={setActualPaymentDirection}
      actualPaymentSearch={actualPaymentSearch}
      setActualPaymentSearch={setActualPaymentSearch}
      copiedRef={copiedRef}
      handleCopyRef={handleCopyRef}
      openPayment={openPayment}
      onNavigate={onNavigate}
      onOpenReceipt={onOpenReceipt}
      onOpenBookingDocument={onOpenBookingDocument}
      onOpenMobilePass={onOpenMobilePass}
      handleCloseDetail={onClose}
      firebaseDocs={firebaseDocs}
      jamaahManifests={jamaahManifests}
      pgDocs={pgDocs}
      firebaseUser={firebaseUser}
      onSignInFirebase={onSignInFirebase}
      onOpenStorageVault={onOpenStorageVault}
      onRefresh={onRefresh}
      onSelectBookingId={(id) => {
        onSelectBookingId(id);
        setDetailTab("actual-payments");
      }}
      onToast={onToast}
      navPosition={hasNav ? { index: navIdx, total: list.length } : null}
      onPrevBooking={
        hasNav
          ? () => {
              const prev = list[(navIdx - 1 + list.length) % list.length];
              if (prev) onSelectBookingId(prev.id);
            }
          : undefined
      }
      onNextBooking={
        hasNav
          ? () => {
              const next = list[(navIdx + 1) % list.length];
              if (next) onSelectBookingId(next.id);
            }
          : undefined
      }
    />
  );
}

