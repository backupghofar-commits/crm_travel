import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { isAndroidUserAgent, isAndroidWebView, isStandaloneDisplayMode } from './android-app';
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  query,
  where,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import blueprint from '../../firebase-blueprint.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

// CRITICAL: Always bind Firestore to the named database ID from firebase-applet-config.json
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const storage = getStorage(app);

export const BOOTSTRAPPED_ADMIN_EMAIL = 'div.marketingtamima@gmail.com';

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return String(email || '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (connectionTested || typeof window === 'undefined') return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore client is offline).');
      return false;
    }
    // Permission-denied on /test/connection means the network & server connection succeeded.
    return true;
  }
}

export type BookingDocCategory = 'PASSPORT' | 'VISA' | 'TICKET' | 'VOUCHER' | 'OTHER';
export type BookingDocStatus = 'ACTIVE' | 'VERIFIED' | 'ARCHIVED';
export type BookingDocScanStatus = 'NONE' | 'SCANNED' | 'VERIFIED';
export type ManifestVerificationStatus = 'PENDING' | 'VERIFIED' | 'FLAGGED';

export const BOOKING_DOC_CATEGORIES: ReadonlyArray<{
  value: BookingDocCategory;
  label: string;
  shortLabel: string;
}> = [
  { value: 'PASSPORT', label: 'Passport Copy', shortLabel: 'Passport' },
  { value: 'VISA', label: 'Visa', shortLabel: 'Visa' },
  { value: 'TICKET', label: 'Tiket Penerbangan / HHR', shortLabel: 'Tiket' },
  { value: 'VOUCHER', label: 'Voucher / SPJ', shortLabel: 'Voucher / SPJ' },
  { value: 'OTHER', label: 'Dokumen Pendukung Lainnya', shortLabel: 'Lainnya' },
];

export const ALLOWED_BOOKING_DOC_MIME = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const MAX_BOOKING_DOC_BYTES = 15 * 1024 * 1024; // 15 MiB

// Synchronize volumetric bounds verbatim from firebase-blueprint.json
const docBlueprintProps = blueprint.entities.BookingDocumentRef.properties;
export const DOC_REF_LIMITS = {
  idMax: docBlueprintProps.id.maxLength,
  bookingRefMax: docBlueprintProps.bookingReference.maxLength,
  titleMax: docBlueprintProps.title.maxLength,
  fileNameMax: docBlueprintProps.fileName.maxLength,
  storagePathMax: docBlueprintProps.storagePath.maxLength,
  downloadUrlMax: docBlueprintProps.downloadUrl.maxLength,
  notesMax: docBlueprintProps.notes.maxLength,
  idRegex: new RegExp(docBlueprintProps.id.pattern),
  bookingRefRegex: new RegExp(docBlueprintProps.bookingReference.pattern),
  storagePathRegex: new RegExp(docBlueprintProps.storagePath.pattern),
  downloadUrlRegex: new RegExp(docBlueprintProps.downloadUrl.pattern),
};

const manifestBlueprintProps = blueprint.entities.JamaahManifestEntry.properties;
export const MANIFEST_ENTRY_LIMITS = {
  idMax: manifestBlueprintProps.id.maxLength,
  bookingRefMax: manifestBlueprintProps.bookingReference.maxLength,
  sourceDocIdMax: manifestBlueprintProps.sourceDocId.maxLength,
  sourceFileNameMax: manifestBlueprintProps.sourceFileName.maxLength,
  fullNameMax: manifestBlueprintProps.fullName.maxLength,
  passportNumberMax: manifestBlueprintProps.passportNumber.maxLength,
  visaNumberMax: manifestBlueprintProps.visaNumber.maxLength,
  voucherCodeMax: manifestBlueprintProps.voucherCode.maxLength,
  nationalityMax: manifestBlueprintProps.nationality.maxLength,
  dateOfBirthMax: manifestBlueprintProps.dateOfBirth.maxLength,
  passportExpiryMax: manifestBlueprintProps.passportExpiry.maxLength,
  roomTypeMax: manifestBlueprintProps.roomType.maxLength,
  phoneMax: manifestBlueprintProps.phone.maxLength,
  notesMax: manifestBlueprintProps.notes.maxLength,
  idRegex: new RegExp(manifestBlueprintProps.id.pattern),
  bookingRefRegex: new RegExp(manifestBlueprintProps.bookingReference.pattern),
};

export interface BookingDocumentRef {
  id: string;
  bookingId: number;
  bookingReference: string;
  docCategory: BookingDocCategory;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  storagePath: string;
  downloadUrl: string;
  notes?: string;
  scanStatus?: BookingDocScanStatus;
  scannedCount?: number;
  uploadedBy: string;
  uploadedByEmail: string;
  status: BookingDocStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JamaahManifestEntry {
  id: string;
  bookingId: number;
  bookingReference: string;
  sourceDocId?: string;
  sourceCategory: BookingDocCategory;
  sourceFileName?: string;
  fullName: string;
  passportNumber?: string;
  visaNumber?: string;
  voucherCode?: string;
  nationality?: string;
  gender?: 'M' | 'F' | '';
  dateOfBirth?: string;
  passportExpiry?: string;
  roomType?: string;
  phone?: string;
  notes?: string;
  confidence?: number;
  verificationStatus: ManifestVerificationStatus;
  uploadedBy: string;
  uploadedByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function sanitizeStorageSegment(rawName: string): string {
  const cleaned = String(rawName || 'file')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || 'document').slice(0, 120);
}

export function resolveAllowedMimeType(file: File): string | null {
  const lower = String(file.name || '').toLowerCase();
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';

  const mime = String(file.type || '').toLowerCase();
  if ((ALLOWED_BOOKING_DOC_MIME as readonly string[]).includes(mime)) {
    return mime;
  }
  return null;
}

export function subscribeBookingDocumentRefs(
  user: User,
  onData: (docs: BookingDocumentRef[]) => void,
  onError?: (err: Error) => void,
  bookingIdFilter?: number
): Unsubscribe {
  if (!user.emailVerified) {
    onData([]);
    return () => {};
  }
  const path = 'bookingDocuments';
  const colRef = collection(db, path);

  // Align query constraints 100% with firestore.rules `allow list`
  const constraints = [];
  if (!isBootstrappedAdminEmail(user.email)) {
    constraints.push(where('uploadedBy', '==', user.uid));
  }
  if (typeof bookingIdFilter === 'number' && bookingIdFilter > 0) {
    constraints.push(where('bookingId', '==', bookingIdFilter));
  }

  const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: BookingDocumentRef[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as BookingDocumentRef;
        rows.push({
          ...d,
          id: d.id || docSnap.id,
        });
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeJamaahManifests(
  user: User,
  onData: (entries: JamaahManifestEntry[]) => void,
  onError?: (err: Error) => void,
  bookingIdFilter?: number
): Unsubscribe {
  if (!user.emailVerified) {
    onData([]);
    return () => {};
  }
  const path = 'jamaahManifests';
  const colRef = collection(db, path);

  const constraints = [];
  if (!isBootstrappedAdminEmail(user.email)) {
    constraints.push(where('uploadedBy', '==', user.uid));
  }
  if (typeof bookingIdFilter === 'number' && bookingIdFilter > 0) {
    constraints.push(where('bookingId', '==', bookingIdFilter));
  }

  const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: JamaahManifestEntry[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as JamaahManifestEntry;
        rows.push({
          ...d,
          id: d.id || docSnap.id,
        });
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function uploadBookingDocToFirebase(params: {
  bookingId: number;
  bookingReference: string;
  docCategory: BookingDocCategory;
  title: string;
  notes?: string;
  scanStatus?: BookingDocScanStatus;
  scannedCount?: number;
  file: File;
  user: User;
  onProgress?: (pct: number) => void;
}): Promise<BookingDocumentRef> {
  const {
    bookingId,
    bookingReference,
    docCategory,
    title,
    notes,
    scanStatus,
    scannedCount,
    file,
    user,
    onProgress,
  } = params;

  if (!user.emailVerified || !user.email) {
    throw new Error('Akun Google harus terverifikasi email sebelum mengunggah dokumen.');
  }
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    throw new Error('Booking ID tidak valid.');
  }
  const mimeType = resolveAllowedMimeType(file);
  if (!mimeType) {
    throw new Error('Format file harus PDF, XLSX, XLS, CSV, PNG, JPG, atau WEBP.');
  }
  if (file.size < 1 || file.size > MAX_BOOKING_DOC_BYTES) {
    throw new Error('Ukuran file maksimal 15 MB dan tidak boleh kosong.');
  }

  const safeRef =
    bookingReference.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, DOC_REF_LIMITS.bookingRefMax) ||
    `BK-${bookingId}`;
  const docRefId = `bdoc_${bookingId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`.slice(
    0,
    DOC_REF_LIMITS.idMax
  );
  const safeFile = sanitizeStorageSegment(file.name);
  const storagePath = `booking-docs/${bookingId}/${docCategory}/${Date.now()}-${safeFile}`.slice(
    0,
    DOC_REF_LIMITS.storagePathMax
  );

  if (!DOC_REF_LIMITS.idRegex.test(docRefId)) {
    throw new Error('ID referensi dokumen tidak valid.');
  }
  if (!DOC_REF_LIMITS.bookingRefRegex.test(safeRef)) {
    throw new Error('Referensi booking tidak valid.');
  }
  if (!DOC_REF_LIMITS.storagePathRegex.test(storagePath)) {
    throw new Error('Path penyimpanan tidak valid.');
  }

  const sRef = storageRef(storage, storagePath);
  const uploadTask = uploadBytesResumable(sRef, file, { contentType: mimeType });

  const downloadUrl = await new Promise<string>((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snap) => {
        if (onProgress && snap.totalBytes > 0) {
          onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => {
        reject(new Error(`Gagal mengunggah ke Firebase Storage: ${err.message}`));
      },
      async () => {
        try {
          const url = await getDownloadURL(uploadTask.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Gagal mengambil URL unduhan Firebase Storage.'));
        }
      }
    );
  });

  if (!DOC_REF_LIMITS.downloadUrlRegex.test(downloadUrl) || downloadUrl.length > DOC_REF_LIMITS.downloadUrlMax) {
    throw new Error('URL Firebase Storage di luar batas validasi.');
  }

  const cleanTitle = (title.trim() || safeFile).slice(0, DOC_REF_LIMITS.titleMax);
  const cleanFileName = safeFile.slice(0, DOC_REF_LIMITS.fileNameMax);
  const cleanNotes = notes ? notes.trim().slice(0, DOC_REF_LIMITS.notesMax) : '';
  const safeScannedCount =
    typeof scannedCount === 'number' && Number.isFinite(scannedCount) && scannedCount >= 0
      ? Math.min(10000, Math.floor(scannedCount))
      : undefined;

  const payload: Record<string, unknown> = {
    id: docRefId,
    bookingId,
    bookingReference: safeRef,
    docCategory,
    title: cleanTitle,
    fileName: cleanFileName,
    mimeType,
    fileSize: Math.floor(file.size),
    storagePath,
    downloadUrl,
    uploadedBy: user.uid,
    uploadedByEmail: user.email,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (cleanNotes) {
    payload.notes = cleanNotes;
  }
  if (scanStatus) {
    payload.scanStatus = scanStatus;
  }
  if (safeScannedCount !== undefined) {
    payload.scannedCount = safeScannedCount;
  }

  const docPath = `bookingDocuments/${docRefId}`;
  try {
    await setDoc(doc(db, 'bookingDocuments', docRefId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }

  return {
    id: docRefId,
    bookingId,
    bookingReference: safeRef,
    docCategory,
    title: cleanTitle,
    fileName: cleanFileName,
    mimeType,
    fileSize: Math.floor(file.size),
    storagePath,
    downloadUrl,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    ...(scanStatus ? { scanStatus } : {}),
    ...(safeScannedCount !== undefined ? { scannedCount: safeScannedCount } : {}),
    uploadedBy: user.uid,
    uploadedByEmail: user.email,
    status: 'ACTIVE',
  };
}

export async function updateBookingDocStatusInFirebase(
  docRefId: string,
  status: BookingDocStatus,
  docCategory?: BookingDocCategory,
  extra?: { scanStatus?: BookingDocScanStatus; scannedCount?: number }
): Promise<void> {
  const docPath = `bookingDocuments/${docRefId}`;
  const patch: Record<string, unknown> = {
    status,
    updatedAt: serverTimestamp(),
  };
  if (docCategory) {
    patch.docCategory = docCategory;
  }
  if (extra?.scanStatus) {
    patch.scanStatus = extra.scanStatus;
  }
  if (typeof extra?.scannedCount === 'number' && Number.isFinite(extra.scannedCount)) {
    patch.scannedCount = Math.max(0, Math.min(10000, Math.floor(extra.scannedCount)));
  }
  try {
    await updateDoc(doc(db, 'bookingDocuments', docRefId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function deleteBookingDocFromFirebase(docItem: BookingDocumentRef): Promise<void> {
  const docPath = `bookingDocuments/${docItem.id}`;
  try {
    await deleteDoc(doc(db, 'bookingDocuments', docItem.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
  if (docItem.storagePath) {
    try {
      await deleteObject(storageRef(storage, docItem.storagePath));
    } catch {
      // Non-fatal if Storage object was already cleaned up
    }
  }
}

export async function saveJamaahManifestEntriesToFirebase(params: {
  bookingId: number;
  bookingReference: string;
  sourceDocId?: string;
  sourceCategory: BookingDocCategory;
  sourceFileName?: string;
  entries: Array<{
    fullName: string;
    passportNumber?: string;
    visaNumber?: string;
    voucherCode?: string;
    nationality?: string;
    gender?: 'M' | 'F' | '';
    dateOfBirth?: string;
    passportExpiry?: string;
    roomType?: string;
    phone?: string;
    notes?: string;
    confidence?: number;
    verificationStatus?: ManifestVerificationStatus;
  }>;
  user: User;
}): Promise<JamaahManifestEntry[]> {
  const { bookingId, bookingReference, sourceDocId, sourceCategory, sourceFileName, entries, user } = params;

  if (!user.emailVerified || !user.email) {
    throw new Error('Akun Google harus terverifikasi email sebelum menyimpan Manifestasi Data Jamaah.');
  }
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    throw new Error('Booking ID tidak valid.');
  }

  const safeRef =
    bookingReference.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, MANIFEST_ENTRY_LIMITS.bookingRefMax) ||
    `BK-${bookingId}`;
  const cleanSourceDocId = sourceDocId
    ? sourceDocId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, MANIFEST_ENTRY_LIMITS.sourceDocIdMax)
    : undefined;
  const cleanSourceFileName = sourceFileName
    ? sourceFileName.trim().slice(0, MANIFEST_ENTRY_LIMITS.sourceFileNameMax)
    : undefined;

  const prepared: Array<{ id: string; payload: Record<string, unknown>; entry: JamaahManifestEntry }> = [];
  const validList = entries.filter((e) => String(e.fullName || '').trim().length > 0);

  for (let idx = 0; idx < validList.length; idx += 1) {
    const item = validList[idx];
    const id = `jm_${bookingId}_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`.slice(
      0,
      MANIFEST_ENTRY_LIMITS.idMax
    );
    const fullName = String(item.fullName || '').trim().slice(0, MANIFEST_ENTRY_LIMITS.fullNameMax);
    const passportNumber = item.passportNumber ? String(item.passportNumber).trim().slice(0, MANIFEST_ENTRY_LIMITS.passportNumberMax) : '';
    const visaNumber = item.visaNumber ? String(item.visaNumber).trim().slice(0, MANIFEST_ENTRY_LIMITS.visaNumberMax) : '';
    const voucherCode = item.voucherCode ? String(item.voucherCode).trim().slice(0, MANIFEST_ENTRY_LIMITS.voucherCodeMax) : '';
    const nationality = item.nationality ? String(item.nationality).trim().slice(0, MANIFEST_ENTRY_LIMITS.nationalityMax) : '';
    const gender: 'M' | 'F' | '' = item.gender === 'M' || item.gender === 'F' ? item.gender : '';
    const dateOfBirth = item.dateOfBirth ? String(item.dateOfBirth).trim().slice(0, MANIFEST_ENTRY_LIMITS.dateOfBirthMax) : '';
    const passportExpiry = item.passportExpiry ? String(item.passportExpiry).trim().slice(0, MANIFEST_ENTRY_LIMITS.passportExpiryMax) : '';
    const roomType = item.roomType ? String(item.roomType).trim().slice(0, MANIFEST_ENTRY_LIMITS.roomTypeMax) : '';
    const phone = item.phone ? String(item.phone).trim().slice(0, MANIFEST_ENTRY_LIMITS.phoneMax) : '';
    const notes = item.notes ? String(item.notes).trim().slice(0, MANIFEST_ENTRY_LIMITS.notesMax) : '';
    const confidence =
      typeof item.confidence === 'number' && Number.isFinite(item.confidence)
        ? Math.max(0, Math.min(100, Math.round(item.confidence * 10) / 10))
        : undefined;
    const verificationStatus: ManifestVerificationStatus =
      item.verificationStatus === 'VERIFIED' || item.verificationStatus === 'FLAGGED'
        ? item.verificationStatus
        : 'PENDING';

    const payload: Record<string, unknown> = {
      id,
      bookingId,
      bookingReference: safeRef,
      sourceCategory,
      fullName,
      verificationStatus,
      uploadedBy: user.uid,
      uploadedByEmail: user.email,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanSourceDocId) payload.sourceDocId = cleanSourceDocId;
    if (cleanSourceFileName) payload.sourceFileName = cleanSourceFileName;
    if (passportNumber) payload.passportNumber = passportNumber;
    if (visaNumber) payload.visaNumber = visaNumber;
    if (voucherCode) payload.voucherCode = voucherCode;
    if (nationality) payload.nationality = nationality;
    if (gender) payload.gender = gender;
    if (dateOfBirth) payload.dateOfBirth = dateOfBirth;
    if (passportExpiry) payload.passportExpiry = passportExpiry;
    if (roomType) payload.roomType = roomType;
    if (phone) payload.phone = phone;
    if (notes) payload.notes = notes;
    if (confidence !== undefined) payload.confidence = confidence;

    prepared.push({
      id,
      payload,
      entry: {
        id,
        bookingId,
        bookingReference: safeRef,
        ...(cleanSourceDocId ? { sourceDocId: cleanSourceDocId } : {}),
        sourceCategory,
        ...(cleanSourceFileName ? { sourceFileName: cleanSourceFileName } : {}),
        fullName,
        ...(passportNumber ? { passportNumber } : {}),
        ...(visaNumber ? { visaNumber } : {}),
        ...(voucherCode ? { voucherCode } : {}),
        ...(nationality ? { nationality } : {}),
        ...(gender ? { gender } : {}),
        ...(dateOfBirth ? { dateOfBirth } : {}),
        ...(passportExpiry ? { passportExpiry } : {}),
        ...(roomType ? { roomType } : {}),
        ...(phone ? { phone } : {}),
        ...(notes ? { notes } : {}),
        ...(confidence !== undefined ? { confidence } : {}),
        verificationStatus,
        uploadedBy: user.uid,
        uploadedByEmail: user.email,
      },
    });
  }

  // Write in chunks of 400 to respect Firestore batch limits cleanly
  for (let i = 0; i < prepared.length; i += 400) {
    const chunk = prepared.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const row of chunk) {
      batch.set(doc(db, 'jamaahManifests', row.id), row.payload);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'jamaahManifests');
    }
  }

  return prepared.map((p) => p.entry);
}

export async function updateJamaahManifestEntryInFirebase(
  manifestId: string,
  patch: Partial<{
    fullName: string;
    passportNumber: string;
    visaNumber: string;
    voucherCode: string;
    nationality: string;
    gender: 'M' | 'F' | '';
    dateOfBirth: string;
    passportExpiry: string;
    roomType: string;
    phone: string;
    notes: string;
    verificationStatus: ManifestVerificationStatus;
  }>
): Promise<void> {
  const docPath = `jamaahManifests/${manifestId}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.fullName !== undefined) {
    const v = patch.fullName.trim().slice(0, MANIFEST_ENTRY_LIMITS.fullNameMax);
    if (!v) throw new Error('Nama jamaah tidak boleh kosong.');
    cleanPatch.fullName = v;
  }
  if (patch.passportNumber !== undefined) cleanPatch.passportNumber = patch.passportNumber.trim().slice(0, MANIFEST_ENTRY_LIMITS.passportNumberMax);
  if (patch.visaNumber !== undefined) cleanPatch.visaNumber = patch.visaNumber.trim().slice(0, MANIFEST_ENTRY_LIMITS.visaNumberMax);
  if (patch.voucherCode !== undefined) cleanPatch.voucherCode = patch.voucherCode.trim().slice(0, MANIFEST_ENTRY_LIMITS.voucherCodeMax);
  if (patch.nationality !== undefined) cleanPatch.nationality = patch.nationality.trim().slice(0, MANIFEST_ENTRY_LIMITS.nationalityMax);
  if (patch.gender !== undefined) cleanPatch.gender = patch.gender === 'M' || patch.gender === 'F' ? patch.gender : '';
  if (patch.dateOfBirth !== undefined) cleanPatch.dateOfBirth = patch.dateOfBirth.trim().slice(0, MANIFEST_ENTRY_LIMITS.dateOfBirthMax);
  if (patch.passportExpiry !== undefined) cleanPatch.passportExpiry = patch.passportExpiry.trim().slice(0, MANIFEST_ENTRY_LIMITS.passportExpiryMax);
  if (patch.roomType !== undefined) cleanPatch.roomType = patch.roomType.trim().slice(0, MANIFEST_ENTRY_LIMITS.roomTypeMax);
  if (patch.phone !== undefined) cleanPatch.phone = patch.phone.trim().slice(0, MANIFEST_ENTRY_LIMITS.phoneMax);
  if (patch.notes !== undefined) cleanPatch.notes = patch.notes.trim().slice(0, MANIFEST_ENTRY_LIMITS.notesMax);
  if (patch.verificationStatus !== undefined) cleanPatch.verificationStatus = patch.verificationStatus;

  try {
    await updateDoc(doc(db, 'jamaahManifests', manifestId), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function deleteJamaahManifestEntryFromFirebase(manifestId: string): Promise<void> {
  const docPath = `jamaahManifests/${manifestId}`;
  try {
    await deleteDoc(doc(db, 'jamaahManifests', manifestId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function completeGoogleRedirectSignIn(): Promise<User | null> {
  if (typeof window === 'undefined') return null;
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch {
    return null;
  }
}

export async function signInWithGooglePopup(): Promise<User | null> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const preferRedirect =
    typeof window !== 'undefined' &&
    (isAndroidWebView(ua) || (isAndroidUserAgent(ua) && isStandaloneDisplayMode()));

  if (preferRedirect) {
    await signInWithRedirect(auth, googleAuthProvider);
    return null;
  }

  try {
    const cred = await signInWithPopup(auth, googleAuthProvider);
    return cred.user;
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/cancelled-popup-request'
    ) {
      await signInWithRedirect(auth, googleAuthProvider);
      return null;
    }
    throw err;
  }
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export { onAuthStateChanged, type User };
