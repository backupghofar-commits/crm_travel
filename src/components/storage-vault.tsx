"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  LogIn,
  Plus,
  Printer,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import {
  BOOKING_DOC_CATEGORIES,
  MAX_BOOKING_DOC_BYTES,
  deleteBookingDocFromFirebase,
  deleteJamaahManifestEntryFromFirebase,
  resolveAllowedMimeType,
  saveJamaahManifestEntriesToFirebase,
  updateBookingDocStatusInFirebase,
  updateJamaahManifestEntryInFirebase,
  uploadBookingDocToFirebase,
  type BookingDocCategory,
  type BookingDocumentRef,
  type JamaahManifestEntry,
  type ManifestVerificationStatus,
} from "@/lib/firebase";
import { CATEGORY_DISPLAY_LABELS } from "@/lib/doc-alerts";
import {
  scanMasterFileForManifest,
  type ManifestScanResult,
  type ScannedJamaahCandidate,
} from "@/lib/manifest-scanner";
import {
  downloadTableAsCsv,
  downloadTableAsExcel,
} from "@/lib/table-export";
import {
  FloatingPrintPreviewModal,
  type PreviewExportFormat,
} from "@/components/print-preview-modal";
import { buildGenericPreviewWhatsAppContext } from "@/lib/whatsapp-draft";

export interface StorageBookingLike {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  invoiceDate: string;
  status: string;
}

interface StorageVaultPageProps {
  bookings: StorageBookingLike[];
  partyName: (id: number | null) => string;
  companyProfile?: {
    companyName?: string;
    legalName?: string;
    address?: string;
    city?: string;
    country?: string;
    phone?: string;
    email?: string;
    logoData?: string;
    stampData?: string;
    signatureData?: string;
    signerName?: string;
    signerRole?: string;
  };
  firebaseUser: User | null;
  firebaseDocs: BookingDocumentRef[];
  jamaahManifests: JamaahManifestEntry[];
  onSignIn: () => Promise<void> | void;
  onToast?: (msg: string) => void;
  onOpenBooking?: (bookingId: number) => void;
  initialBookingId?: number | null;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileFormatBadge(mimeType: string, fileName: string): {
  label: string;
  kind: "SPREADSHEET" | "PDF" | "IMAGE";
} {
  const lower = String(fileName || "").toLowerCase();
  const mime = String(mimeType || "").toLowerCase();
  if (
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    mime === "text/csv" ||
    lower.endsWith(".xlsx") ||
    lower.endsWith(".xls") ||
    lower.endsWith(".csv")
  ) {
    return {
      label: lower.endsWith(".csv") ? "CSV" : lower.endsWith(".xls") ? "XLS" : "XLSX",
      kind: "SPREADSHEET",
    };
  }
  if (mime === "application/pdf" || lower.endsWith(".pdf")) {
    return { label: "PDF", kind: "PDF" };
  }
  return { label: "IMAGE", kind: "IMAGE" };
}

export function StorageVaultPage({
  bookings,
  partyName,
  companyProfile,
  firebaseUser,
  firebaseDocs,
  jamaahManifests,
  onSignIn,
  onToast,
  onOpenBooking,
  initialBookingId,
}: StorageVaultPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedBookings = useMemo(() => {
    return [...bookings].sort((a, b) => {
      if (a.invoiceDate !== b.invoiceDate) return a.invoiceDate < b.invoiceDate ? 1 : -1;
      return b.id - a.id;
    });
  }, [bookings]);

  const [activeTab, setActiveTab] = useState<"files" | "manifest">("files");
  const [selectedBookingId, setSelectedBookingId] = useState<number>(() => {
    if (initialBookingId && sortedBookings.some((b) => b.id === initialBookingId)) {
      return initialBookingId;
    }
    return sortedBookings[0]?.id ?? 0;
  });

  useEffect(() => {
    if (initialBookingId && sortedBookings.some((b) => b.id === initialBookingId)) {
      setSelectedBookingId(initialBookingId);
    } else if (!selectedBookingId && sortedBookings.length > 0) {
      setSelectedBookingId(sortedBookings[0].id);
    }
  }, [initialBookingId, sortedBookings, selectedBookingId]);

  // Master Upload & Scan state
  const [docCategory, setDocCategory] = useState<BookingDocCategory>("PASSPORT");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [autoScanEnabled, setAutoScanEnabled] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ManifestScanResult | null>(null);
  const [stagedEntries, setStagedEntries] = useState<ScannedJamaahCandidate[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Explorer & Manifest filters
  const [filterBookingId, setFilterBookingId] = useState<string>("ALL");
  const [filterCategory, setFilterCategory] = useState<string>("ALL");
  const [filterFormat, setFilterFormat] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [manifestStatusFilter, setManifestStatusFilter] = useState<string>("ALL");

  // Busy states & inline edit / manual modal
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [busyManifestId, setBusyManifestId] = useState<string | null>(null);
  const [editingManifest, setEditingManifest] = useState<JamaahManifestEntry | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    fullName: "",
    passportNumber: "",
    visaNumber: "",
    voucherCode: "",
    nationality: "IDN",
    gender: "" as "M" | "F" | "",
    dateOfBirth: "",
    passportExpiry: "",
    roomType: "",
    phone: "",
    notes: "",
    sourceCategory: "PASSPORT" as BookingDocCategory,
  });

  // PDF Preview state for Manifestasi Data Jamaah
  const [manifestPreviewFormat, setManifestPreviewFormat] =
    useState<PreviewExportFormat | null>(null);

  const isVerifiedUser = Boolean(firebaseUser && firebaseUser.emailVerified);

  const selectedBookingObj = useMemo(
    () => sortedBookings.find((b) => b.id === Number(selectedBookingId)) || null,
    [sortedBookings, selectedBookingId]
  );

  // Storage KPI Metrics
  const vaultStats = useMemo(() => {
    const activeDocs = firebaseDocs.filter((d) => d.status !== "ARCHIVED");
    const totalBytes = activeDocs.reduce((sum, d) => sum + Number(d.fileSize || 0), 0);
    const passportDocs = activeDocs.filter((d) => d.docCategory === "PASSPORT").length;
    const visaDocs = activeDocs.filter((d) => d.docCategory === "VISA").length;
    const voucherDocs = activeDocs.filter((d) => d.docCategory === "VOUCHER").length;
    const spreadsheetDocs = activeDocs.filter(
      (d) => getFileFormatBadge(d.mimeType, d.fileName).kind === "SPREADSHEET"
    ).length;
    const folderIds = new Set(activeDocs.map((d) => d.bookingId));
    const verifiedManifests = jamaahManifests.filter(
      (m) => m.verificationStatus === "VERIFIED"
    ).length;

    return {
      totalFiles: activeDocs.length,
      totalBytes,
      passportDocs,
      visaDocs,
      voucherDocs,
      spreadsheetDocs,
      folderCount: folderIds.size,
      totalManifests: jamaahManifests.length,
      verifiedManifests,
    };
  }, [firebaseDocs, jamaahManifests]);

  const bookingFolders = useMemo(() => {
    const map = new Map<
      number,
      {
        bookingId: number;
        bookingReference: string;
        service: string;
        clientName: string;
        fileCount: number;
        manifestCount: number;
        bytes: number;
      }
    >();

    for (const d of firebaseDocs) {
      if (d.status === "ARCHIVED") continue;
      const b = sortedBookings.find((x) => x.id === Number(d.bookingId));
      const existing = map.get(d.bookingId);
      if (existing) {
        existing.fileCount += 1;
        existing.bytes += Number(d.fileSize || 0);
      } else {
        map.set(d.bookingId, {
          bookingId: d.bookingId,
          bookingReference: d.bookingReference || b?.reference || `BK-${d.bookingId}`,
          service: b?.service || "Booking",
          clientName: b ? partyName(b.clientId) : "—",
          fileCount: 1,
          manifestCount: 0,
          bytes: Number(d.fileSize || 0),
        });
      }
    }

    for (const m of jamaahManifests) {
      const b = sortedBookings.find((x) => x.id === Number(m.bookingId));
      const existing = map.get(m.bookingId);
      if (existing) {
        existing.manifestCount += 1;
      } else {
        map.set(m.bookingId, {
          bookingId: m.bookingId,
          bookingReference: m.bookingReference || b?.reference || `BK-${m.bookingId}`,
          service: b?.service || "Booking",
          clientName: b ? partyName(b.clientId) : "—",
          fileCount: 0,
          manifestCount: 1,
          bytes: 0,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      b.bookingReference.localeCompare(a.bookingReference)
    );
  }, [firebaseDocs, jamaahManifests, sortedBookings, partyName]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return firebaseDocs
      .filter((d) => {
        if (filterBookingId !== "ALL" && String(d.bookingId) !== filterBookingId) {
          return false;
        }
        if (filterCategory !== "ALL" && d.docCategory !== filterCategory) {
          return false;
        }
        if (filterFormat !== "ALL") {
          const badge = getFileFormatBadge(d.mimeType, d.fileName);
          if (badge.kind !== filterFormat) return false;
        }
        if (q) {
          const hay = [
            d.title,
            d.fileName,
            d.bookingReference,
            d.notes,
            CATEGORY_DISPLAY_LABELS[d.docCategory],
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.id.localeCompare(a.id));
  }, [firebaseDocs, filterBookingId, filterCategory, filterFormat, searchQuery]);

  const filteredManifests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jamaahManifests
      .filter((m) => {
        if (filterBookingId !== "ALL" && String(m.bookingId) !== filterBookingId) {
          return false;
        }
        if (filterCategory !== "ALL" && m.sourceCategory !== filterCategory) {
          return false;
        }
        if (
          manifestStatusFilter !== "ALL" &&
          m.verificationStatus !== manifestStatusFilter
        ) {
          return false;
        }
        if (q) {
          const hay = [
            m.fullName,
            m.passportNumber,
            m.visaNumber,
            m.voucherCode,
            m.bookingReference,
            m.sourceFileName,
            m.nationality,
            m.roomType,
            m.phone,
            m.notes,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [
    jamaahManifests,
    filterBookingId,
    filterCategory,
    manifestStatusFilter,
    searchQuery,
  ]);

  const runScanOnFile = async (file: File, cat: BookingDocCategory) => {
    setScanning(true);
    setErrorMsg(null);
    try {
      const result = await scanMasterFileForManifest(file, cat);
      setScanResult(result);
      setStagedEntries(result.entries);
      if (result.entries.length > 0) {
        onToast?.(
          `Berhasil memindai ${result.entries.length} data jamaah dari ${file.name}.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal memindai dokumen menjadi manifestasi jamaah."
      );
      setScanResult(null);
      setStagedEntries([]);
    } finally {
      setScanning(false);
    }
  };

  const handleStageFile = (file: File | null | undefined) => {
    setErrorMsg(null);
    if (!file) return;
    const mime = resolveAllowedMimeType(file);
    if (!mime) {
      setErrorMsg(
        "Format file harus XLSX, XLS, CSV, PDF (scan dokumen), PNG, JPG, atau WEBP."
      );
      return;
    }
    if (file.size < 1 || file.size > MAX_BOOKING_DOC_BYTES) {
      setErrorMsg("Ukuran file maksimal 15 MB dan tidak boleh kosong.");
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^/.]+$/, "").slice(0, 120));
    }
    setScanResult(null);
    setStagedEntries([]);
    if (autoScanEnabled) {
      void runScanOnFile(file, docCategory);
    }
  };

  const handleUploadAndSaveManifest = async () => {
    if (!isVerifiedUser || !firebaseUser) {
      setErrorMsg("Masuk dengan akun Google terverifikasi untuk menyimpan ke Ruang Penyimpanan.");
      return;
    }
    if (!selectedBookingObj) {
      setErrorMsg("Pilih booking terkait terlebih dahulu.");
      return;
    }
    if (!selectedFile) {
      setErrorMsg("Pilih file master (.xlsx, .csv, .pdf, atau gambar) terlebih dahulu.");
      return;
    }
    setUploading(true);
    setUploadProgress(0);
    setErrorMsg(null);

    try {
      const cleanEntries = stagedEntries.filter(
        (e) => String(e.fullName || "").trim().length > 0
      );
      const uploadedDoc = await uploadBookingDocToFirebase({
        bookingId: selectedBookingObj.id,
        bookingReference: selectedBookingObj.reference,
        docCategory,
        title: title.trim() || selectedFile.name,
        notes: notes.trim() || undefined,
        scanStatus: cleanEntries.length > 0 ? "SCANNED" : "NONE",
        scannedCount: cleanEntries.length,
        file: selectedFile,
        user: firebaseUser,
        onProgress: setUploadProgress,
      });

      if (cleanEntries.length > 0) {
        await saveJamaahManifestEntriesToFirebase({
          bookingId: selectedBookingObj.id,
          bookingReference: selectedBookingObj.reference,
          sourceDocId: uploadedDoc.id,
          sourceCategory: docCategory,
          sourceFileName: uploadedDoc.fileName,
          entries: cleanEntries.map((row) => ({
            ...row,
            verificationStatus: "PENDING",
          })),
          user: firebaseUser,
        });
      }

      onToast?.(
        cleanEntries.length > 0
          ? `${uploadedDoc.fileName} tersimpan & ${cleanEntries.length} Manifestasi Data Jamaah dicatat untuk ${selectedBookingObj.reference}.`
          : `${uploadedDoc.fileName} tersimpan di Ruang Penyimpanan ${selectedBookingObj.reference}.`
      );

      setSelectedFile(null);
      setTitle("");
      setNotes("");
      setScanResult(null);
      setStagedEntries([]);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cleanEntries.length > 0) {
        setFilterBookingId(String(selectedBookingObj.id));
        setActiveTab("manifest");
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengunggah ke Ruang Penyimpanan."
      );
    } finally {
      setUploading(false);
    }
  };

  const handleToggleDocStatus = async (docItem: BookingDocumentRef) => {
    setBusyDocId(docItem.id);
    setErrorMsg(null);
    try {
      const next = docItem.status === "VERIFIED" ? "ACTIVE" : "VERIFIED";
      await updateBookingDocStatusInFirebase(docItem.id, next);
      onToast?.(
        next === "VERIFIED"
          ? `${docItem.fileName} ditandai Terverifikasi.`
          : `${docItem.fileName} dikembalikan ke Aktif.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memperbarui status file."
      );
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDeleteDoc = async (docItem: BookingDocumentRef) => {
    setBusyDocId(docItem.id);
    setErrorMsg(null);
    try {
      await deleteBookingDocFromFirebase(docItem);
      onToast?.(`File ${docItem.fileName} dihapus dari Ruang Penyimpanan.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menghapus file.");
    } finally {
      setBusyDocId(null);
    }
  };

  const handleToggleManifestStatus = async (
    entry: JamaahManifestEntry,
    nextStatus: ManifestVerificationStatus
  ) => {
    setBusyManifestId(entry.id);
    setErrorMsg(null);
    try {
      await updateJamaahManifestEntryInFirebase(entry.id, {
        verificationStatus: nextStatus,
      });
      onToast?.(
        `Data jamaah ${entry.fullName} diperbarui menjadi ${nextStatus}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memperbarui status jamaah."
      );
    } finally {
      setBusyManifestId(null);
    }
  };

  const handleSaveEditedManifest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingManifest) return;
    setBusyManifestId(editingManifest.id);
    setErrorMsg(null);
    try {
      await updateJamaahManifestEntryInFirebase(editingManifest.id, {
        fullName: editingManifest.fullName,
        passportNumber: editingManifest.passportNumber || "",
        visaNumber: editingManifest.visaNumber || "",
        voucherCode: editingManifest.voucherCode || "",
        nationality: editingManifest.nationality || "",
        gender: editingManifest.gender || "",
        dateOfBirth: editingManifest.dateOfBirth || "",
        passportExpiry: editingManifest.passportExpiry || "",
        roomType: editingManifest.roomType || "",
        phone: editingManifest.phone || "",
        notes: editingManifest.notes || "",
        verificationStatus: editingManifest.verificationStatus,
      });
      onToast?.(`Data jamaah ${editingManifest.fullName} tersimpan.`);
      setEditingManifest(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menyimpan perubahan data jamaah."
      );
    } finally {
      setBusyManifestId(null);
    }
  };

  const handleDeleteManifest = async (entry: JamaahManifestEntry) => {
    setBusyManifestId(entry.id);
    setErrorMsg(null);
    try {
      await deleteJamaahManifestEntryFromFirebase(entry.id);
      onToast?.(`Data jamaah ${entry.fullName} dihapus.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menghapus data jamaah."
      );
    } finally {
      setBusyManifestId(null);
    }
  };

  const handleAddManualManifest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isVerifiedUser || !firebaseUser) {
      setErrorMsg("Masuk Google terverifikasi untuk menambah data jamaah.");
      return;
    }
    if (!selectedBookingObj) {
      setErrorMsg("Pilih booking terkait terlebih dahulu.");
      return;
    }
    if (!manualForm.fullName.trim()) {
      setErrorMsg("Nama lengkap jamaah wajib diisi.");
      return;
    }
    setBusyManifestId("new");
    setErrorMsg(null);
    try {
      await saveJamaahManifestEntriesToFirebase({
        bookingId: selectedBookingObj.id,
        bookingReference: selectedBookingObj.reference,
        sourceCategory: manualForm.sourceCategory,
        sourceFileName: "Input Manual",
        entries: [
          {
            fullName: manualForm.fullName.trim(),
            passportNumber: manualForm.passportNumber.trim(),
            visaNumber: manualForm.visaNumber.trim(),
            voucherCode: manualForm.voucherCode.trim(),
            nationality: manualForm.nationality.trim(),
            gender: manualForm.gender,
            dateOfBirth: manualForm.dateOfBirth.trim(),
            passportExpiry: manualForm.passportExpiry.trim(),
            roomType: manualForm.roomType.trim(),
            phone: manualForm.phone.trim(),
            notes: manualForm.notes.trim(),
            confidence: 100,
            verificationStatus: "VERIFIED",
          },
        ],
        user: firebaseUser,
      });
      onToast?.(`Jamaah ${manualForm.fullName.trim()} ditambahkan ke manifest.`);
      setManualModalOpen(false);
      setManualForm({
        fullName: "",
        passportNumber: "",
        visaNumber: "",
        voucherCode: "",
        nationality: "IDN",
        gender: "",
        dateOfBirth: "",
        passportExpiry: "",
        roomType: "",
        phone: "",
        notes: "",
        sourceCategory: "PASSPORT",
      });
      setActiveTab("manifest");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menyimpan data jamaah baru."
      );
    } finally {
      setBusyManifestId(null);
    }
  };

  const exportManifestPayload = (customName?: string) => {
    const scopeLabel =
      filterBookingId === "ALL"
        ? "Semua Booking"
        : bookingFolders.find((f) => String(f.bookingId) === filterBookingId)
            ?.bookingReference || `BK-${filterBookingId}`;
    return {
      filename:
        customName ||
        `TAMIMA-Manifest-Jamaah-${scopeLabel}-${new Date().toISOString().slice(0, 10)}`,
      sheetName: "Manifest Jamaah",
      title: `Manifestasi Data Jamaah — ${scopeLabel}`,
      subtitle: `${filteredManifests.length} jamaah · TAMIMA Business Operations`,
      headers: [
        "No",
        "Booking Ref",
        "Nama Jamaah",
        "No. Paspor",
        "No. Visa",
        "Voucher / SPJ",
        "L/P",
        "Tgl Lahir",
        "Exp Paspor",
        "Warga Negara",
        "Kamar",
        "No. HP",
        "Sumber Kategori",
        "File Sumber",
        "Status",
        "Catatan",
      ],
      rows: filteredManifests.map((m, idx) => [
        idx + 1,
        m.bookingReference,
        m.fullName,
        m.passportNumber || "-",
        m.visaNumber || "-",
        m.voucherCode || "-",
        m.gender || "-",
        m.dateOfBirth || "-",
        m.passportExpiry || "-",
        m.nationality || "-",
        m.roomType || "-",
        m.phone || "-",
        CATEGORY_DISPLAY_LABELS[m.sourceCategory],
        m.sourceFileName || "-",
        m.verificationStatus,
        m.notes || "-",
      ]),
    };
  };

  return (
    <div className="space-y-5">
      {/* PAGE HEADER */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE / DOKUMEN &amp; MANIFEST</div>
          <h1>Ruang Penyimpanan &amp; Manifestasi Data Jamaah</h1>
          <p>
            Pusat unggah file master Passport Copy, Visa, dan Voucher / SPJ (XLSX, CSV, atau PDF scan dokumen asli) dengan ekstraksi otomatis Manifestasi Data Jamaah per booking.
          </p>
        </div>
        <div className="action-row" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-outline"
            disabled={!filteredManifests.length}
            onClick={() => downloadTableAsExcel(exportManifestPayload())}
          >
            <FileSpreadsheet size={15} /> Export Manifest (.xls)
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={!filteredManifests.length}
            onClick={() => setManifestPreviewFormat("print")}
          >
            <Printer size={15} /> Preview &amp; Print
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!filteredManifests.length}
            onClick={() => setManifestPreviewFormat("pdf")}
          >
            <Download size={15} /> Export PDF
          </button>
        </div>
      </div>

      {/* KPI STRIP */}
      <div className="metrics-grid">
        <div className="metric">
          <span>TOTAL FILE TERSIMPAN</span>
          <strong>{vaultStats.totalFiles}</strong>
          <small>
            {formatBytes(vaultStats.totalBytes)} terpakai · {vaultStats.folderCount} folder booking
          </small>
        </div>
        <div className="metric">
          <span>MASTER PASSPORT / VISA / SPJ</span>
          <strong>
            {vaultStats.passportDocs} / {vaultStats.visaDocs} / {vaultStats.voucherDocs}
          </strong>
          <small>{vaultStats.spreadsheetDocs} file master XLSX/CSV</small>
        </div>
        <div className="metric">
          <span>MANIFESTASI DATA JAMAAH</span>
          <strong>{vaultStats.totalManifests} Pax</strong>
          <small>{vaultStats.verifiedManifests} terverifikasi</small>
        </div>
        <div className="metric">
          <span>BOOKING TERHUBUNG</span>
          <strong>{bookingFolders.length} Booking</strong>
          <small>Sinkron Firebase Storage &amp; Firestore</small>
        </div>
      </div>

      {/* AUTH GATE OR MASTER UPLOAD & AUTO-SCAN PANEL */}
      {!isVerifiedUser ? (
        <section className="panel" style={{ padding: "20px" }}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#002B8F] text-white shrink-0">
                <HardDrive size={19} />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#002B8F]">
                  Hubungkan Akun Google untuk Membuka Ruang Penyimpanan Firebase
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {firebaseUser && !firebaseUser.emailVerified
                    ? "Akun Google Anda belum terverifikasi email."
                    : "Seluruh file master (Passport Copy, Visa, Voucher / SPJ) dan Manifestasi Data Jamaah disimpan aman di Firebase Storage & Firestore."}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={async () => {
                setSigningIn(true);
                try {
                  await onSignIn();
                } finally {
                  setSigningIn(false);
                }
              }}
              className="btn btn-primary"
            >
              {signingIn ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <LogIn size={15} />
              )}
              <span>Masuk dengan Google</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Upload Master &amp; Scan Manifestasi Data Jamaah</h2>
              <p>
                Dukung file <strong>.xlsx</strong>, <strong>.xls</strong>, <strong>.csv</strong>, maupun <strong>.pdf (scan dokumen asli)</strong> atau foto PNG/JPG. Sistem otomatis memindai data jamaah sesuai booking terkait.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#C7D9FA] bg-[#EBF1FD] px-3 py-1.5 text-xs font-bold text-[#002B8F] cursor-pointer">
              <input
                type="checkbox"
                checked={autoScanEnabled}
                onChange={(e) => setAutoScanEnabled(e.target.checked)}
                className="accent-[#FF5A00]"
              />
              <ScanLine size={14} className="text-[#FF5A00]" />
              <span>Auto-Scan Manifest Jamaah</span>
            </label>
          </div>
          <div style={{ padding: "18px 20px" }}>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3 text-xs">
            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Booking Terkait
              </label>
              <select
                value={selectedBookingId}
                onChange={(e) => setSelectedBookingId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-[#002B8F] focus:border-[#FF5A00] focus:outline-none"
              >
                {sortedBookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.reference} · {b.service} · {partyName(b.clientId)} ({b.invoiceDate})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Kategori File Master
              </label>
              <select
                value={docCategory}
                onChange={(e) => {
                  const nextCat = e.target.value as BookingDocCategory;
                  setDocCategory(nextCat);
                  if (selectedFile && autoScanEnabled) {
                    void runScanOnFile(selectedFile, nextCat);
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-[#002B8F] focus:border-[#FF5A00] focus:outline-none"
              >
                {BOOKING_DOC_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Label / Batch Dokumen
              </label>
              <input
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Manifest Paspor Batch 1"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-[#FF5A00] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Catatan Operasional
              </label>
              <input
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="No. SPJ / Keterangan"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-[#FF5A00] focus:outline-none"
              />
            </div>
          </div>

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleStageFile(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed px-4 py-4 transition ${
              dragging
                ? "border-[#FF5A00] bg-[#FFF2EA]"
                : "border-[#CBD2DF] bg-[#F4F4F4] hover:border-[#FF5A00]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleStageFile(e.target.files?.[0])}
            />
            <div className="min-w-0 flex-1 text-xs">
              {selectedFile ? (
                <div className="flex flex-wrap items-center gap-2 font-bold text-[#002B8F]">
                  <FileCheck2 size={16} className="text-emerald-600 shrink-0" />
                  <span className="truncate">{selectedFile.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    ({formatBytes(selectedFile.size)})
                  </span>
                  {scanning && (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                      <Loader2 size={13} className="animate-spin" />
                      Memindai isi dokumen...
                    </span>
                  )}
                  {!scanning && scanResult && (
                    <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                      {scanResult.format} · {stagedEntries.length} Jamaah Terdeteksi
                      {scanResult.ocrSummary?.meanConfidence
                        ? ` (${scanResult.ocrSummary.meanConfidence}% OCR)`
                        : ""}
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-slate-600">
                  Seret &amp; lepas file master{" "}
                  <strong>.XLSX / .CSV / .PDF (scan dokumen asli) / JPG / PNG</strong> ke sini, atau{" "}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-extrabold text-[#E04E00] underline"
                  >
                    pilih file dari komputer
                  </button>
                  <span className="text-slate-400"> · Maksimal 15 MB</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedFile && !scanning && (
                <button
                  type="button"
                  onClick={() => void runScanOnFile(selectedFile, docCategory)}
                  className="btn btn-outline btn-xs"
                >
                  <ScanLine size={13} /> Scan Ulang
                </button>
              )}
              {selectedFile && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn btn-outline btn-xs"
                >
                  Ganti File
                </button>
              )}
              <button
                type="button"
                disabled={uploading || scanning || !selectedFile || !selectedBookingObj}
                onClick={() => void handleUploadAndSaveManifest()}
                className="btn btn-primary"
              >
                {uploading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Mengunggah {uploadProgress}%...</span>
                  </>
                ) : (
                  <>
                    <Upload size={14} />
                    <span>
                      Simpan ke Ruang Penyimpanan
                      {stagedEntries.length > 0
                        ? ` (+${stagedEntries.length} Jamaah)`
                        : ""}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {uploading && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full bg-[#FF5A00] transition-all duration-150"
                style={{ width: `${Math.max(8, uploadProgress)}%` }}
              />
            </div>
          )}

          {/* Scanned Preview Editor before saving */}
          {selectedFile && !scanning && scanResult && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="text-xs font-extrabold text-[#002B8F] flex items-center gap-1.5">
                    <Users size={14} className="text-[#FF5A00]" />
                    <span>
                      Hasil Scanning Manifestasi Data Jamaah ({stagedEntries.length} Baris) → Booking {selectedBookingObj?.reference}
                    </span>
                  </strong>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Periksa atau perbaiki hasil scan sebelum disimpan permanen ke Ruang Penyimpanan Firebase.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStagedEntries((prev) => [
                      ...prev,
                      {
                        fullName: "",
                        passportNumber: "",
                        visaNumber: "",
                        voucherCode: "",
                        nationality: "IDN",
                        gender: "",
                        dateOfBirth: "",
                        passportExpiry: "",
                        roomType: "",
                        phone: "",
                        notes: "Tambah manual",
                        confidence: 100,
                      },
                    ])
                  }
                  className="btn btn-outline btn-xs"
                >
                  <Plus size={12} /> Tambah Baris
                </button>
              </div>

              {stagedEntries.length > 0 ? (
                <div className="table-wrap max-h-[300px] overflow-auto rounded-lg border border-slate-200 bg-white">
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Nama Lengkap</th>
                        <th>No. Paspor</th>
                        <th>No. Visa</th>
                        <th>Voucher / SPJ</th>
                        <th>L/P</th>
                        <th>Tgl Lahir</th>
                        <th>Exp Paspor</th>
                        <th>Kamar</th>
                        <th>Conf</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {stagedEntries.map((row, idx) => (
                        <tr key={`stage-${idx}`}>
                          <td className="mono text-[11px] text-slate-400">{idx + 1}</td>
                          <td>
                            <input
                              type="text"
                              value={row.fullName}
                              onChange={(e) => {
                                const val = e.target.value;
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, fullName: val } : item
                                  )
                                );
                              }}
                              placeholder="Nama Jamaah"
                              className="w-44 rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900"
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.passportNumber}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, passportNumber: val } : item
                                  )
                                );
                              }}
                              placeholder="No. Paspor"
                              className="w-28 rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.visaNumber}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, visaNumber: val } : item
                                  )
                                );
                              }}
                              placeholder="No. Visa"
                              className="w-28 rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.voucherCode}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, voucherCode: val } : item
                                  )
                                );
                              }}
                              placeholder="Voucher / SPJ"
                              className="w-28 rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                            />
                          </td>
                          <td>
                            <select
                              value={row.gender}
                              onChange={(e) => {
                                const val = e.target.value as "M" | "F" | "";
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, gender: val } : item
                                  )
                                );
                              }}
                              className="rounded border border-slate-200 px-1.5 py-1 text-xs"
                            >
                              <option value="">-</option>
                              <option value="M">L</option>
                              <option value="F">P</option>
                            </select>
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.dateOfBirth}
                              onChange={(e) => {
                                const val = e.target.value;
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, dateOfBirth: val } : item
                                  )
                                );
                              }}
                              placeholder="YYYY-MM-DD"
                              className="w-24 rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.passportExpiry}
                              onChange={(e) => {
                                const val = e.target.value;
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, passportExpiry: val } : item
                                  )
                                );
                              }}
                              placeholder="YYYY-MM-DD"
                              className="w-24 rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.roomType}
                              onChange={(e) => {
                                const val = e.target.value.toUpperCase();
                                setStagedEntries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, roomType: val } : item
                                  )
                                );
                              }}
                              placeholder="QUAD"
                              className="w-20 rounded border border-slate-200 px-2 py-1 text-xs"
                            />
                          </td>
                          <td className="mono text-[11px] font-bold text-slate-600">
                            {row.confidence}%
                          </td>
                          <td>
                            <button
                              type="button"
                              onClick={() =>
                                setStagedEntries((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                )
                              }
                              className="text-red-500 hover:text-red-700 p-1"
                              title="Hapus baris"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Tidak ditemukan baris nama/paspor otomatis dari file ini. File tetap dapat disimpan sebagai arsip di Ruang Penyimpanan atau klik &ldquo;Tambah Baris&rdquo; di atas.
                </div>
              )}
            </div>
          )}
          </div>
        </section>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* BOOKING FOLDERS QUICK STRIP */}
      {bookingFolders.length > 0 && (
        <section className="panel" style={{ padding: "14px 18px" }}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <FolderOpen size={15} className="text-[#002B8F]" />
              <strong className="text-xs font-extrabold uppercase tracking-wider text-[#002B8F]">
                Folder Penyimpanan per Booking ({bookingFolders.length})
              </strong>
            </div>
            {filterBookingId !== "ALL" && (
              <button
                type="button"
                onClick={() => setFilterBookingId("ALL")}
                className="text-xs font-bold text-[#E04E00] hover:underline"
              >
                Tampilkan Semua Folder
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {bookingFolders.map((folder) => {
              const active = filterBookingId === String(folder.bookingId);
              return (
                <button
                  key={folder.bookingId}
                  type="button"
                  onClick={() =>
                    setFilterBookingId(active ? "ALL" : String(folder.bookingId))
                  }
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                    active
                      ? "border-[#002B8F] bg-[#002B8F] text-white"
                      : "border-[#E2E6ED] bg-[#F4F4F4] text-[#002B8F] hover:border-[#FF5A00]"
                  }`}
                >
                  <FolderOpen
                    size={14}
                    className={active ? "text-[#FF5A00]" : "text-[#FF5A00]"}
                  />
                  <div>
                    <div className="font-bold font-mono leading-tight">
                      {folder.bookingReference}
                    </div>
                    <div
                      className={`text-[10.5px] ${
                        active ? "text-slate-200" : "text-slate-500"
                      }`}
                    >
                      {folder.fileCount} file · {folder.manifestCount} jamaah ·{" "}
                      {formatBytes(folder.bytes)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* TABS & FILTER TOOLBAR */}
      <section className="panel table-panel">
        <div className="panel-heading" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div className="segmented" style={{ margin: 0 }}>
            <button
              type="button"
              className={activeTab === "files" ? "selected" : ""}
              onClick={() => setActiveTab("files")}
            >
              Arsip File Vault ({filteredDocs.length})
            </button>
            <button
              type="button"
              className={activeTab === "manifest" ? "selected" : ""}
              onClick={() => setActiveTab("manifest")}
            >
              Manifestasi Data Jamaah ({filteredManifests.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama jamaah, paspor, visa, file, ref..."
                className="w-56 rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:border-[#002B8F] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter Booking"
              value={filterBookingId}
              onChange={(e) => setFilterBookingId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Booking</option>
              {sortedBookings.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.reference} ({b.service})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Kategori"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">Semua Kategori</option>
              {BOOKING_DOC_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>

            {activeTab === "files" ? (
              <select
                aria-label="Filter Format"
                value={filterFormat}
                onChange={(e) => setFilterFormat(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Semua Format</option>
                <option value="SPREADSHEET">Excel / CSV</option>
                <option value="PDF">Dokumen PDF</option>
                <option value="IMAGE">Gambar Scan</option>
              </select>
            ) : (
              <>
                <select
                  aria-label="Filter Status Manifest"
                  value={manifestStatusFilter}
                  onChange={(e) => setManifestStatusFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="PENDING">Pending Review</option>
                  <option value="VERIFIED">Verified</option>
                  <option value="FLAGGED">Flagged</option>
                </select>
                {isVerifiedUser && (
                  <button
                    type="button"
                    onClick={() => setManualModalOpen(true)}
                    className="btn btn-primary btn-xs"
                  >
                    <Plus size={13} /> Tambah Jamaah
                  </button>
                )}
                <button
                  type="button"
                  disabled={!filteredManifests.length}
                  onClick={() => downloadTableAsCsv(exportManifestPayload())}
                  className="btn btn-outline btn-xs"
                >
                  <Download size={12} /> CSV
                </button>
              </>
            )}

            {(filterBookingId !== "ALL" ||
              filterCategory !== "ALL" ||
              filterFormat !== "ALL" ||
              manifestStatusFilter !== "ALL" ||
              searchQuery.trim() !== "") && (
              <button
                type="button"
                onClick={() => {
                  setFilterBookingId("ALL");
                  setFilterCategory("ALL");
                  setFilterFormat("ALL");
                  setManifestStatusFilter("ALL");
                  setSearchQuery("");
                }}
                className="btn btn-outline btn-xs"
              >
                <RotateCcw size={12} /> Reset
              </button>
            )}
          </div>
        </div>

        {/* TAB 1: FILE VAULT */}
        {activeTab === "files" ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Dokumen &amp; Nama File</th>
                  <th>Booking</th>
                  <th>Kategori</th>
                  <th>Format &amp; Ukuran</th>
                  <th>Hasil Scan Jamaah</th>
                  <th>Status</th>
                  <th className="right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredDocs.map((docItem) => {
                  const fmt = getFileFormatBadge(docItem.mimeType, docItem.fileName);
                  const isVerified = docItem.status === "VERIFIED";
                  const busy = busyDocId === docItem.id;
                  const linkedCount = jamaahManifests.filter(
                    (m) => m.sourceDocId === docItem.id
                  ).length;

                  return (
                    <tr key={docItem.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          {fmt.kind === "SPREADSHEET" ? (
                            <FileSpreadsheet
                              size={16}
                              className="text-emerald-600 shrink-0"
                            />
                          ) : fmt.kind === "PDF" ? (
                            <FileText size={16} className="text-rose-600 shrink-0" />
                          ) : (
                            <FileImage size={16} className="text-sky-600 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <strong className="block text-slate-900 truncate max-w-[280px]">
                              {docItem.title}
                            </strong>
                            <small className="block text-[11px] text-slate-500 truncate max-w-[280px]">
                              {docItem.fileName}
                              {docItem.notes ? ` · ${docItem.notes}` : ""}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => onOpenBooking?.(docItem.bookingId)}
                          className="mono font-bold text-[#002B8F] hover:underline"
                        >
                          {docItem.bookingReference}
                        </button>
                      </td>
                      <td>
                        <span className="rounded bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10.5px] font-bold text-slate-700">
                          {CATEGORY_DISPLAY_LABELS[docItem.docCategory]}
                        </span>
                      </td>
                      <td className="mono text-xs text-slate-600">
                        <span className="font-bold text-slate-800">{fmt.label}</span> ·{" "}
                        {formatBytes(docItem.fileSize)}
                      </td>
                      <td>
                        {linkedCount > 0 || (docItem.scannedCount ?? 0) > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setFilterBookingId(String(docItem.bookingId));
                              setActiveTab("manifest");
                            }}
                            className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Users size={11} />
                            <span>
                              {linkedCount || docItem.scannedCount} Jamaah
                            </span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Belum dipindai
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10.5px] font-bold ${
                            isVerified
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border-slate-200 bg-slate-100 text-slate-700"
                          }`}
                        >
                          {isVerified ? (
                            <CheckCircle2 size={11} />
                          ) : (
                            <FileCheck2 size={11} />
                          )}
                          {isVerified ? "Verified" : "Aktif"}
                        </span>
                      </td>
                      <td className="right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleDocStatus(docItem)}
                                className={`rounded-md border px-2 py-1 text-[10.5px] font-bold transition ${
                              isVerified
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                : "border-[#E2E6ED] bg-[#FFFFFF] text-[#002B8F] hover:border-[#FF5A00] hover:bg-[#FFF2EA]"
                            }`}
                          >
                            {isVerified ? (
                              <ShieldCheck size={12} className="inline mr-1" />
                            ) : (
                              <Check size={12} className="inline mr-1" />
                            )}
                            {isVerified ? "Verified" : "Verifikasi"}
                          </button>
                          <a
                            href={docItem.downloadUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E6ED] bg-[#FFFFFF] px-2 py-1 text-[10.5px] font-bold text-[#002B8F] hover:border-[#FF5A00] hover:bg-[#FFF2EA]"
                          >
                            <ExternalLink size={12} /> Buka
                          </a>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteDoc(docItem)}
                            className="rounded-md border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                            aria-label={`Hapus ${docItem.fileName}`}
                          >
                            {busy ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Trash2 size={12} />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filteredDocs.length && (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada file di Ruang Penyimpanan yang cocok dengan filter aktif.
              </div>
            )}
          </div>
        ) : (
          /* TAB 2: MANIFESTASI DATA JAMAAH */
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Booking Ref</th>
                  <th>Nama Jamaah</th>
                  <th>No. Paspor</th>
                  <th>No. Visa</th>
                  <th>Voucher / SPJ</th>
                  <th>L/P &amp; Tgl Lahir</th>
                  <th>Exp Paspor</th>
                  <th>Kamar / HP</th>
                  <th>Sumber File</th>
                  <th>Status</th>
                  <th className="right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredManifests.map((m, idx) => {
                  const busy = busyManifestId === m.id;
                  return (
                    <tr key={m.id}>
                      <td className="mono text-[11px] text-slate-400">{idx + 1}</td>
                      <td>
                        <button
                          type="button"
                          onClick={() => onOpenBooking?.(m.bookingId)}
                          className="mono font-bold text-[#002B8F] hover:underline"
                        >
                          {m.bookingReference}
                        </button>
                      </td>
                      <td>
                        <strong className="block text-slate-900">
                          {m.fullName}
                        </strong>
                        {m.notes && (
                          <small className="block text-[10.5px] text-slate-500">
                            {m.notes}
                          </small>
                        )}
                      </td>
                      <td className="mono text-xs font-semibold text-slate-800">
                        {m.passportNumber || "—"}
                      </td>
                      <td className="mono text-xs text-slate-700">
                        {m.visaNumber || "—"}
                      </td>
                      <td className="mono text-xs text-slate-700">
                        {m.voucherCode || "—"}
                      </td>
                      <td className="text-xs text-slate-700">
                        {m.gender || "—"} · {m.dateOfBirth || "—"}
                      </td>
                      <td className="mono text-xs text-slate-700">
                        {m.passportExpiry || "—"}
                      </td>
                      <td className="text-xs text-slate-700">
                        {[m.roomType, m.phone].filter(Boolean).join(" · ") || "—"}
                      </td>
                      <td className="text-[11px] text-slate-500">
                        <span className="font-bold text-slate-700 block">
                          {CATEGORY_DISPLAY_LABELS[m.sourceCategory]}
                        </span>
                        <span className="truncate block max-w-[140px]">
                          {m.sourceFileName || "Manual"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleToggleManifestStatus(
                              m,
                              m.verificationStatus === "VERIFIED"
                                ? "PENDING"
                                : "VERIFIED"
                            )
                          }
                          className={`rounded border px-2 py-0.5 text-[10.5px] font-bold transition ${
                            m.verificationStatus === "VERIFIED"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : m.verificationStatus === "FLAGGED"
                              ? "border-red-200 bg-red-50 text-red-700"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                        >
                          {m.verificationStatus}
                        </button>
                      </td>
                      <td className="right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setEditingManifest({ ...m })}
                            className="rounded-md border border-[#E2E6ED] bg-[#FFFFFF] px-2 py-1 text-[10.5px] font-bold text-[#002B8F] hover:border-[#FF5A00] hover:bg-[#FFF2EA]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteManifest(m)}
                            className="rounded-md border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                            aria-label={`Hapus ${m.fullName}`}
                          >
                            {busy ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Trash2 size={12} />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filteredManifests.length && (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada Manifestasi Data Jamaah. Unggah file master Passport Copy / Visa / Voucher / SPJ di atas untuk memindai otomatis.
              </div>
            )}
          </div>
        )}
      </section>

      {/* INLINE EDIT MANIFEST MODAL */}
      {editingManifest && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingManifest(null);
          }}
        >
          <form
            onSubmit={handleSaveEditedManifest}
            className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#002B8F]">
                  Edit Data Jamaah — {editingManifest.bookingReference}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Sumber: {CATEGORY_DISPLAY_LABELS[editingManifest.sourceCategory]} ({editingManifest.sourceFileName || "Manual"})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingManifest(null)}
                className="text-xs font-bold text-slate-500 hover:text-slate-800"
              >
                Tutup
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">
                  Nama Lengkap Jamaah *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={editingManifest.fullName}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev ? { ...prev, fullName: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  No. Paspor
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={editingManifest.passportNumber || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev
                        ? { ...prev, passportNumber: e.target.value.toUpperCase() }
                        : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  No. Visa / MOFA
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={editingManifest.visaNumber || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev
                        ? { ...prev, visaNumber: e.target.value.toUpperCase() }
                        : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Kode Voucher / SPJ
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={editingManifest.voucherCode || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev
                        ? { ...prev, voucherCode: e.target.value.toUpperCase() }
                        : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Jenis Kelamin
                </label>
                <select
                  value={editingManifest.gender || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev
                        ? { ...prev, gender: e.target.value as "M" | "F" | "" }
                        : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                >
                  <option value="">Tidak ditentukan</option>
                  <option value="M">Laki-Laki (M)</option>
                  <option value="F">Perempuan (F)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Tanggal Lahir
                </label>
                <input
                  type="text"
                  maxLength={30}
                  placeholder="YYYY-MM-DD"
                  value={editingManifest.dateOfBirth || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev ? { ...prev, dateOfBirth: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Exp Paspor
                </label>
                <input
                  type="text"
                  maxLength={30}
                  placeholder="YYYY-MM-DD"
                  value={editingManifest.passportExpiry || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev ? { ...prev, passportExpiry: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Tipe Kamar / Rooming
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={editingManifest.roomType || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev
                        ? { ...prev, roomType: e.target.value.toUpperCase() }
                        : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  No. HP / WhatsApp
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={editingManifest.phone || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev ? { ...prev, phone: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Status Verifikasi
                </label>
                <select
                  value={editingManifest.verificationStatus}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev
                        ? {
                            ...prev,
                            verificationStatus: e.target
                              .value as ManifestVerificationStatus,
                          }
                        : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                >
                  <option value="PENDING">PENDING</option>
                  <option value="VERIFIED">VERIFIED</option>
                  <option value="FLAGGED">FLAGGED</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">
                  Catatan
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={editingManifest.notes || ""}
                  onChange={(e) =>
                    setEditingManifest((prev) =>
                      prev ? { ...prev, notes: e.target.value } : prev
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingManifest(null)}
                className="btn btn-outline btn-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyManifestId === editingManifest.id}
                className="btn btn-primary btn-xs"
              >
                {busyManifestId === editingManifest.id
                  ? "Menyimpan..."
                  : "Simpan Perubahan"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MANUAL ADD MANIFEST ENTRY MODAL */}
      {manualModalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setManualModalOpen(false);
          }}
        >
          <form
            onSubmit={handleAddManualManifest}
            className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#002B8F]">
                  Tambah Manifestasi Data Jamaah — {selectedBookingObj?.reference}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Input manual data jamaah terhubung ke booking terpilih.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-800"
              >
                Tutup
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-600 mb-1">
                  Nama Lengkap Jamaah *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={manualForm.fullName}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, fullName: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  No. Paspor
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={manualForm.passportNumber}
                  onChange={(e) =>
                    setManualForm((f) => ({
                      ...f,
                      passportNumber: e.target.value.toUpperCase(),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  No. Visa
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={manualForm.visaNumber}
                  onChange={(e) =>
                    setManualForm((f) => ({
                      ...f,
                      visaNumber: e.target.value.toUpperCase(),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Kode Voucher / SPJ
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={manualForm.voucherCode}
                  onChange={(e) =>
                    setManualForm((f) => ({
                      ...f,
                      voucherCode: e.target.value.toUpperCase(),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Jenis Kelamin
                </label>
                <select
                  value={manualForm.gender}
                  onChange={(e) =>
                    setManualForm((f) => ({
                      ...f,
                      gender: e.target.value as "M" | "F" | "",
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                >
                  <option value="">-</option>
                  <option value="M">Laki-Laki (M)</option>
                  <option value="F">Perempuan (F)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Tgl Lahir
                </label>
                <input
                  type="text"
                  maxLength={30}
                  placeholder="YYYY-MM-DD"
                  value={manualForm.dateOfBirth}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, dateOfBirth: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Exp Paspor
                </label>
                <input
                  type="text"
                  maxLength={30}
                  placeholder="YYYY-MM-DD"
                  value={manualForm.passportExpiry}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, passportExpiry: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Kamar
                </label>
                <input
                  type="text"
                  maxLength={40}
                  placeholder="QUAD / TRIPLE / DOUBLE"
                  value={manualForm.roomType}
                  onChange={(e) =>
                    setManualForm((f) => ({
                      ...f,
                      roomType: e.target.value.toUpperCase(),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">
                  Kategori Sumber
                </label>
                <select
                  value={manualForm.sourceCategory}
                  onChange={(e) =>
                    setManualForm((f) => ({
                      ...f,
                      sourceCategory: e.target.value as BookingDocCategory,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                >
                  {BOOKING_DOC_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="btn btn-outline btn-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyManifestId === "new"}
                className="btn btn-primary btn-xs"
              >
                {busyManifestId === "new" ? "Menyimpan..." : "Simpan Jamaah"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MANIFEST PDF PREVIEW MODAL WITH METADATA */}
      {manifestPreviewFormat && (
        <FloatingPrintPreviewModal
          title="Manifestasi Data Jamaah"
          subtitle={`${filteredManifests.length} Jamaah · ${
            filterBookingId === "ALL"
              ? "Seluruh Booking"
              : bookingFolders.find((f) => String(f.bookingId) === filterBookingId)
                  ?.bookingReference || `BK-${filterBookingId}`
          }`}
          badgeText="RUANG PENYIMPANAN · MANIFEST JAMAAH"
          documentSubject={`Manifestasi Data Jamaah (${filteredManifests.length} pax) — TAMIMA Business Operations`}
          defaultFilename={exportManifestPayload().filename}
          initialFormat={manifestPreviewFormat}
          initialOrientation="landscape"
          onExportXls={(name) => downloadTableAsExcel(exportManifestPayload(name))}
          onClose={() => setManifestPreviewFormat(null)}
          whatsappDraft={() => {
            const refLabel =
              filterBookingId === "ALL"
                ? "Seluruh Booking"
                : bookingFolders.find((f) => String(f.bookingId) === filterBookingId)
                    ?.bookingReference || `BK-${filterBookingId}`;
            return buildGenericPreviewWhatsAppContext({
              docType: "MANIFEST",
              title: "Manifestasi Data Jamaah",
              badgeText: "MANIFEST JAMAAH",
              filename: exportManifestPayload().filename,
              companyName: companyProfile?.companyName || "TAMIMA",
              audience: "INTERNAL",
              summaryLines: [
                { label: "Total Jamaah", value: `${filteredManifests.length} pax` },
                { label: "Cakupan Booking", value: refLabel },
                { label: "Filter Kategori", value: filterCategory },
              ],
              closingHint: "Mohon dicek kembali kelengkapan data paspor, visa, dan kamar jamaah.",
            });
          }}
          renderKey={`${filteredManifests.length}-${filterBookingId}-${filterCategory}`}
          renderDocument={() => (
            <div className="p-6 text-slate-900 bg-white space-y-4">
              <div className="flex items-start justify-between border-b-2 border-[#002B8F] pb-3">
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#E04E00]">
                    TAMIMA BUSINESS OPERATIONS · RUANG PENYIMPANAN
                  </div>
                  <h2 className="text-lg font-black text-[#002B8F]">
                    MANIFESTASI DATA JAMAAH
                  </h2>
                  <p className="text-xs text-slate-600">
                    {companyProfile?.companyName || "TAMIMA TRAVEL & TOURS"} · Total{" "}
                    {filteredManifests.length} Jamaah
                  </p>
                </div>
                <div className="text-right text-[11px] text-slate-600">
                  <div>Dicetak: {new Date().toISOString().slice(0, 10)}</div>
                  <div>
                    Filter Booking:{" "}
                    <strong>
                      {filterBookingId === "ALL"
                        ? "Semua Booking"
                        : bookingFolders.find(
                            (f) => String(f.bookingId) === filterBookingId
                          )?.bookingReference || `BK-${filterBookingId}`}
                    </strong>
                  </div>
                </div>
              </div>

              <table className="w-full border-collapse text-[10.5px]">
                <thead>
                  <tr className="bg-[#002B8F] text-white text-left">
                    <th className="px-2 py-1.5 border border-[#002B8F]">No</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">Booking</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">Nama Jamaah</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">No. Paspor</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">No. Visa</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">Voucher / SPJ</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">L/P</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">Tgl Lahir</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">Exp Paspor</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">Kamar</th>
                    <th className="px-2 py-1.5 border border-[#002B8F]">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredManifests.map((m, i) => (
                    <tr
                      key={`pdf-${m.id}`}
                      className={i % 2 === 1 ? "bg-slate-50" : "bg-white"}
                    >
                      <td className="px-2 py-1 border border-slate-200">{i + 1}</td>
                      <td className="px-2 py-1 border border-slate-200 font-mono">
                        {m.bookingReference}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 font-bold">
                        {m.fullName}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 font-mono">
                        {m.passportNumber || "-"}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 font-mono">
                        {m.visaNumber || "-"}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 font-mono">
                        {m.voucherCode || "-"}
                      </td>
                      <td className="px-2 py-1 border border-slate-200">
                        {m.gender || "-"}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 font-mono">
                        {m.dateOfBirth || "-"}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 font-mono">
                        {m.passportExpiry || "-"}
                      </td>
                      <td className="px-2 py-1 border border-slate-200">
                        {m.roomType || "-"}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 font-bold">
                        {m.verificationStatus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="pt-4 flex justify-between items-end text-[11px] text-slate-600">
                <div>
                  Author: <strong>TAMIMA Business Operations</strong>
                </div>
                <div className="text-right">
                  <div>{companyProfile?.signerName || "Authorized Signer"}</div>
                  <div className="text-[10px] text-slate-400">
                    {companyProfile?.signerRole || "Finance & Operations"}
                  </div>
                </div>
              </div>
            </div>
          )}
        />
      )}
    </div>
  );
}
