import {
  SERVICE_KEYS,
  buildActualPaymentTenorSnapshot,
  computeBookingSideProgress,
  computeDurationDays,
  computePaymentAdminFeeBaseIdr,
  computePaymentCashDeltaIdr,
  convertPaymentToOriginCurrency,
  describeServiceDetails,
  evaluateVendorPayoutGuard,
  getDefaultManualRate,
  hasEncodedSpecTokens,
  isAgentAdminFeeChargePayment,
  isBookingCancelled,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
  isServiceKey,
  parseEncodedServiceSpecString,
  resolveBookingOriginRate,
  resolveBookingSpecProfile,
  syncServiceDetailsWithAverageRates,
  type BookingConversionInput,
  type BookingSpecProfile,
  type HotelRoomItem,
  type LaComponentItem,
  type PaymentConversionInput,
  type ServiceDetails,
} from '@/lib/calc';
import {
  normalizeManifestDate,
  parseCsvBufferToRows,
} from '@/lib/manifest-scanner';

export interface ExistingPartySnap {
  id: number;
  name: string;
  kind: string;
  code: string;
  preferredCurrency?: string | null;
}

export interface ExistingAccountSnap {
  id: number;
  code: string;
  name: string;
  type: string;
  currency: string;
  openingBalance: string;
}

export interface ExistingBookingSnap extends BookingConversionInput {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  vendorId: number | null;
  currency: string;
  clientCurrency: string;
  vendorCurrency: string;
  sell: string;
  hpp: string;
  serviceDetails: string | null;
  invoiceDate: string;
  status: string;
}

export interface ExistingPaymentSnap extends PaymentConversionInput {
  id: number;
  number: string;
  direction: string;
  transactionDate: string;
  partyId: number;
  bookingId: number | null;
  description: string;
  currency: string;
  amount: string;
  actualRate: string;
  baseAmount: string;
  originCurrency?: string | null;
  originRate?: string | null;
  originAmount?: string | null;
  method: string;
  accountId: number;
  adminFee?: string | number | null;
  adminFeeCurrency?: string | null;
  adminFeeRate?: string | number | null;
  adminFeeBaseAmount?: string | number | null;
  adminFeeAllocationAccountId?: number | null;
  sourceAccountId?: number | null;
  sourceAccountName?: string | null;
  destinationAccountId?: number | null;
  destinationAccountName?: string | null;
  termin: number | null;
  approvalStatus: string;
  notes?: string | null;
}

export interface RawMasterBookingRow {
  rowNumber: number;
  reference: string;
  service: string;
  description: string;
  serviceSpecDetail?: string;
  packageName?: string;
  clientName: string;
  vendorName: string;
  invoiceDate: string;
  startDate?: string;
  endDate?: string;
  startEta?: string;
  endEtd?: string;
  clientCurrency: string;
  sell: number;
  vendorCurrency: string;
  hpp: number;
  manualRate: number;
  status?: string;
  hotelCity?: string;
  hotelName?: string;
  roomTypes?: string;
  airline?: string;
  airlineRoute?: string;
  armadaRoute?: string;
  vehicleType?: string;
  visaProduct?: string;
  fullGroup?: number;
  chargeSeat?: number;
  hppVisaOnly?: number;
  qtyPax?: number;
  qtyRooms?: number;
  qtyNights?: number;
  qtyUnits?: number;
  qtyDays?: number;
  sellRate?: number;
  costRate?: number;
  hotelRoomItems?: HotelRoomItem[];
  laComponents?: LaComponentItem[];
  notes?: string;
  // Optional inline initial/partial payment columns for brand-new bookings
  autoPaidInAmount?: number;
  autoPaidInCurrency?: string;
  autoPaidInRate?: number;
  autoPaidInDate?: string;
  autoPaidInAccount?: string;
  autoPaidOutAmount?: number;
  autoPaidOutCurrency?: string;
  autoPaidOutRate?: number;
  autoPaidOutDate?: string;
  autoPaidOutAccount?: string;
}

export interface RawMasterPaymentRow {
  rowNumber: number;
  source: 'SHEET' | 'INLINE_BOOKING';
  paymentNumber: string;
  bookingReference: string;
  direction: 'in' | 'out';
  transactionDate: string;
  partyName?: string;
  currency: string;
  amount: number;
  actualRate?: number;
  baseAmountIdr?: number;
  originCurrency?: string;
  originRate?: number;
  originAmount?: number;
  accountName?: string;
  method?: string;
  termin?: number | null;
  approvalStatus?: string;
  description?: string;
  notes?: string;
}

export interface ParsedMasterUpload {
  sourceFormat: 'XLSX' | 'CSV' | 'JSON';
  bookings: RawMasterBookingRow[];
  payments: RawMasterPaymentRow[];
  warnings: string[];
}

export interface MasterImportOptions {
  autoCreateParties?: boolean;
  autoReconcileRounding?: boolean;
  capToRemaining?: boolean;
  ignoreInvalidRows?: boolean;
  commitBookingsOnly?: boolean;
  defaultAccountId?: number;
  defaultCashDate?: string;
}

export interface PlannedNewParty {
  tempKey: string;
  name: string;
  kind: 'client' | 'vendor';
  preferredCurrency: string;
}

export interface PlannedBookingAction {
  rowNumber: number;
  reference: string;
  action: 'CREATE_NEW' | 'SKIP_EXISTING' | 'ERROR';
  service: string;
  description: string;
  serviceSpecSummary?: string;
  specProfile?: BookingSpecProfile;
  clientName: string;
  vendorName: string;
  clientCurrency: string;
  sell: number;
  vendorCurrency: string;
  hpp: number;
  manualRate: number;
  invoiceDate: string;
  reason?: string;
  // Internal fields used for DB insertion
  payload?: {
    reference: string;
    service: string;
    description: string;
    clientId: number | null;
    clientTempKey?: string;
    vendorId: number | null;
    vendorTempKey?: string;
    currency: string;
    clientCurrency: string;
    vendorCurrency: string;
    sell: string;
    hpp: string;
    serviceDetails: string;
    invoiceDate: string;
    status: string;
  };
}

export interface PlannedPaymentAction {
  rowNumber: number;
  source: 'SHEET' | 'INLINE_BOOKING';
  paymentNumber: string;
  bookingReference: string;
  direction: 'in' | 'out';
  transactionDate: string;
  currency: string;
  originalInputAmount: number;
  adjustedAmount: number;
  actualRate: number;
  baseAmountIdr: number;
  originCurrency: string;
  originRate: number;
  originAmount: number;
  termin: number | null;
  accountId: number;
  accountName: string;
  action: 'INSERT_NEW' | 'SKIP_EXISTING' | 'BLOCKED';
  adjustments: string[];
  reason?: string;
  payload?: {
    number: string;
    direction: 'in' | 'out';
    transactionDate: string;
    partyId: number | null;
    partyTempKey?: string;
    bookingId: number | null;
    bookingReference: string;
    description: string;
    currency: string;
    amount: string;
    actualRate: string;
    baseAmount: string;
    originCurrency: string;
    originRate: string;
    originAmount: string;
    method: string;
    accountId: number;
    termin: number;
    approvalStatus: string;
    notes: string;
  };
}

export interface ReportReconciliationMetrics {
  bookingsCount: number;
  activeBookingsCount: number;
  paymentsCount: number;
  totalCashAssetsIdr: number;
  totalPayInIdr: number;
  totalPayOutIdr: number;
  netCashflowProfitIdr: number;
  totalClientReceivableIdr: number;
  totalVendorPayableIdr: number;
}

export interface MasterImportPlan {
  sourceFormat: 'XLSX' | 'CSV' | 'JSON';
  newParties: PlannedNewParty[];
  bookingActions: PlannedBookingAction[];
  paymentActions: PlannedPaymentAction[];
  summary: {
    newBookingsCount: number;
    skippedExistingBookingsCount: number;
    errorBookingsCount: number;
    newPaymentsCount: number;
    skippedExistingPaymentsCount: number;
    blockedPaymentsCount: number;
    newPartiesCount: number;
    adjustmentsCount: number;
  };
  reportReconciliation: {
    before: ReportReconciliationMetrics;
    delta: {
      newBookings: number;
      newPayments: number;
      payInIdr: number;
      payOutIdr: number;
      netProfitIdr: number;
      cashAssetsDeltaIdr: number;
      receivableDeltaIdr: number;
      payableDeltaIdr: number;
    };
    after: ReportReconciliationMetrics;
    cashEquationDiscrepancyIdr: number;
    isBalanced: boolean;
  };
  warnings: string[];
  errors: string[];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function sanitizeCellStr(v: unknown, maxLen = 240): string {
  return String(v ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Neutralize spreadsheet formula prefixes (CWE-1236) for exported strings.
 */
export function safeSpreadsheetString(value: unknown): string {
  const s = String(value ?? '');
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function parseFlexibleNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  let s = String(raw ?? '').trim();
  if (!s) return 0;
  s = s.replace(/^(rp|idr|sar|usd|\$)\s*/i, '').replace(/\s+/g, '');
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    // 1.250.000,50 vs 1,250,000.50
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      s = s.replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && Number(parts[0]) > 0)) {
      s = s.replace(/\./g, '');
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function normalizeHeaderKey(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeServiceName(raw: unknown): string {
  const s = sanitizeCellStr(raw, 40);
  if (!s) return 'Hotel';
  if (isServiceKey(s)) return s;
  const low = s.toLowerCase();
  if (low.includes('visa')) return 'Visa';
  if (low.includes('hotel')) return 'Hotel';
  if (low.includes('haramain') || low.includes('hhr') || low.includes('kereta')) return 'Haramain';
  if (low.includes('tiket') || low.includes('ticket') || low.includes('flight') || low.includes('pesawat')) return 'Ticket';
  if (low.includes('vehicle') || low.includes('armada') || low.includes('bus') || low.includes('transport')) return 'Vehicle';
  if (low.includes('b2b')) return 'LA B2B';
  if (
    low === 'other' ||
    low === 'lainnya' ||
    low.includes('other') ||
    low.includes('handling') ||
    low.includes('catering') ||
    low.includes('cathering') ||
    low.includes('katering') ||
    low.includes('al baik') ||
    low.includes('albaik') ||
    low.includes('lounge') ||
    low.includes('mutawwif') ||
    low.includes('muthawwif') ||
    low.includes('ziarah') ||
    low.includes('badal') ||
    low.includes('zamzam') ||
    low.includes('city tour') ||
    low.includes('city-tour') ||
    low.includes('land') ||
    low.includes('la')
  ) {
    return 'LA / City Tour';
  }
  return SERVICE_KEYS.includes(s as (typeof SERVICE_KEYS)[number]) ? s : 'Hotel';
}

function normalizeCurrencyCode(raw: unknown, fallback = 'SAR'): string {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'IDR' || s === 'RP' || s === 'RUPIAH') return 'IDR';
  if (s === 'USD' || s === 'US$' || s === '$') return 'USD';
  if (s === 'SAR' || s === 'SR' || s === 'RIYAL') return 'SAR';
  return fallback;
}

function normalizeDirection(raw: unknown): 'in' | 'out' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (
    s === 'out' ||
    s === 'pay out' ||
    s === 'pout' ||
    s === 'vendor' ||
    s === 'keluar' ||
    s === 'uang keluar' ||
    s === 'credit_vendor' ||
    s === 'debit_hpp'
  ) {
    return 'out';
  }
  return 'in';
}

function normalizeBookingStatusInput(raw: unknown): string {
  const s = sanitizeCellStr(raw, 24).toLowerCase();
  if (!s) return 'Confirmed';
  if (s === 'pending') return 'Pending';
  if (s === 'in progress' || s === 'inprogress' || s === 'proses') return 'In progress';
  if (s === 'completed' || s === 'selesai') return 'Completed';
  if (s === 'cancelled' || s === 'canceled' || s === 'batal') return 'Cancelled';
  if (s === 'archived' || s === 'arsip') return 'Archived';
  return 'Confirmed';
}

function normalizeDateOrFallback(raw: unknown, fallback: string): string {
  const norm = normalizeManifestDate(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) return norm;
  return fallback;
}

function rowToRecord(headers: string[], values: unknown[]): Record<string, unknown> {
  const rec: Record<string, unknown> = {};
  for (let i = 0; i < headers.length; i++) {
    const key = headers[i];
    if (!key) continue;
    rec[key] = values[i];
  }
  return rec;
}

function pickField(rec: Record<string, unknown>, aliases: string[]): unknown {
  for (const a of aliases) {
    const v = rec[a];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return '';
}

function parsePositiveJsonArray<T>(raw: unknown): T[] | undefined {
  if (Array.isArray(raw)) return raw as T[];
  const s = String(raw ?? '').trim();
  if (!s || (!s.startsWith('[') && !s.startsWith('{'))) return undefined;
  try {
    const parsed = JSON.parse(s);
    return Array.isArray(parsed) ? (parsed as T[]) : undefined;
  } catch {
    return undefined;
  }
}

function extractSpecInt(text: string, patterns: RegExp[]): number | undefined {
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m && m[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return undefined;
}

function mapBookingRecord(rec: Record<string, unknown>, rowNumber: number, fallbackDate: string): RawMasterBookingRow | null {
  const reference = sanitizeCellStr(
    pickField(rec, ['reference', 'ref', 'booking_reference', 'booking_ref', 'no_booking', 'kode_booking']),
    40
  );
  const serviceRaw = pickField(rec, ['service', 'layanan', 'jenis_layanan', 'produk']);
  // Read full untruncated strings first so encoded key=value specs are never cut off mid-token
  const orderDescriptionRawFull = sanitizeCellStr(
    pickField(rec, ['description', 'deskripsi_order', 'order_description', 'deskripsi', 'keterangan_order', 'keterangan']),
    4000
  );
  const serviceSpecDetailFull = sanitizeCellStr(
    pickField(rec, [
      'rincian_item_layanan',
      'service_spec_detail',
      'spesifikasi_layanan',
      'rincian_layanan',
      'rincian_item',
      'spesifikasi',
      'rincian',
      'detail',
    ]),
    4000
  );
  const packageNameRaw = sanitizeCellStr(pickField(rec, ['package_name', 'nama_paket', 'paket']), 160);
  const clientName = sanitizeCellStr(
    pickField(rec, ['client_name', 'client', 'agen', 'client_agen', 'nama_client', 'agent']),
    180
  );
  const vendorName = sanitizeCellStr(
    pickField(rec, ['vendor_name', 'vendor', 'supplier', 'nama_vendor']),
    180
  );
  const sell = parseFlexibleNumber(
    pickField(rec, ['sell_amount', 'sell', 'nilai_jual', 'harga_jual', 'total_sell', 'tagihan'])
  );
  const hpp = parseFlexibleNumber(
    pickField(rec, ['hpp_amount', 'hpp', 'cost', 'biaya', 'total_hpp'])
  );

  // Skip completely empty or summary rows
  if (!reference && !orderDescriptionRawFull && !serviceSpecDetailFull && !clientName && sell <= 0) return null;
  if (/^(total|ringkasan|grand total|summary)/i.test(reference || orderDescriptionRawFull)) return null;

  const clientCurrency = normalizeCurrencyCode(
    pickField(rec, ['client_currency', 'cur_jual', 'mata_uang_jual', 'currency', 'cur']),
    'SAR'
  );
  const vendorCurrency = normalizeCurrencyCode(
    pickField(rec, ['vendor_currency', 'cur_hpp', 'mata_uang_biaya', 'cur_biaya']),
    clientCurrency
  );
  const manualRateRaw = parseFlexibleNumber(
    pickField(rec, ['manual_rate', 'kurs_acuan', 'exchange_rate', 'kurs'])
  );
  const manualRate =
    clientCurrency === 'IDR'
      ? 1
      : manualRateRaw > 0
      ? manualRateRaw
      : getDefaultManualRate(clientCurrency);

  const invoiceDate = normalizeDateOrFallback(
    pickField(rec, ['invoice_date', 'tgl_invoice', 'tanggal_invoice', 'tanggal', 'date']),
    fallbackDate
  );
  const startDate = normalizeManifestDate(pickField(rec, ['start_date', 'tgl_mulai', 'check_in', 'departure']));
  const endDate = normalizeManifestDate(pickField(rec, ['end_date', 'tgl_selesai', 'check_out', 'return']));

  const normalizedService = normalizeServiceName(serviceRaw);
  const encodedRawSource = [serviceSpecDetailFull, orderDescriptionRawFull].find((t) => hasEncodedSpecTokens(t)) || '';
  const decodedSpec = encodedRawSource
    ? parseEncodedServiceSpecString(normalizedService, encodedRawSource, sell, hpp)
    : null;

  const orderDescriptionRaw = hasEncodedSpecTokens(orderDescriptionRawFull)
    ? (decodedSpec?.cleanOrderDescription || `${normalizedService}${decodedSpec?.hotelName ? ` — ${decodedSpec.hotelName}` : ''}`).slice(0, 240)
    : orderDescriptionRawFull.slice(0, 240);
  const serviceSpecDetail = hasEncodedSpecTokens(serviceSpecDetailFull)
    ? (decodedSpec?.cleanItemSummary || '').slice(0, 360)
    : serviceSpecDetailFull.slice(0, 360);

  const packageName = packageNameRaw || decodedSpec?.packageName || '';
  const hotelCity = sanitizeCellStr(pickField(rec, ['hotel_city', 'kota_hotel', 'kota']), 100) || decodedSpec?.hotelCity || undefined;
  const hotelName = sanitizeCellStr(pickField(rec, ['hotel_name', 'nama_hotel']), 180) || decodedSpec?.hotelName || undefined;
  const roomTypes = sanitizeCellStr(pickField(rec, ['room_types', 'room_type', 'tipe_kamar', 'kamar_type']), 120) || decodedSpec?.multiRoomType || decodedSpec?.roomTypes?.join(', ') || undefined;
  const airline = sanitizeCellStr(pickField(rec, ['airline', 'maskapai']), 120) || decodedSpec?.airline || undefined;
  const airlineRoute = sanitizeCellStr(pickField(rec, ['airline_route', 'route', 'rute', 'flight_route']), 180) || decodedSpec?.route || undefined;
  const armadaRoute = sanitizeCellStr(pickField(rec, ['armada_route', 'rute_armada']), 180) || decodedSpec?.armadaRoute || undefined;
  const vehicleType = sanitizeCellStr(pickField(rec, ['vehicle_type', 'tipe_armada', 'armada', 'jenis_kendaraan']), 120) || decodedSpec?.vehicleType || undefined;
  const visaProduct = sanitizeCellStr(pickField(rec, ['visa_product', 'produk_visa']), 60) || decodedSpec?.visaProduct || undefined;
  const fullGroup = parseFlexibleNumber(pickField(rec, ['full_group', 'fullgroup'])) || decodedSpec?.fullGroup || undefined;
  const chargeSeat = parseFlexibleNumber(pickField(rec, ['charge_seat', 'chargeseat'])) || decodedSpec?.chargeSeat || undefined;
  const hppVisaOnly = parseFlexibleNumber(pickField(rec, ['hpp_visa_only', 'hppvisaonly'])) || decodedSpec?.hppVisaOnly || undefined;

  const qtyPaxExplicit = parseFlexibleNumber(pickField(rec, ['qty_pax', 'pax', 'jumlah_pax', 'jamaah', 'kursi']));
  const qtyRoomsExplicit = parseFlexibleNumber(pickField(rec, ['qty_rooms', 'rooms', 'jumlah_kamar', 'kamar']));
  const qtyNightsExplicit = parseFlexibleNumber(pickField(rec, ['qty_nights', 'nights', 'malam', 'jumlah_malam']));
  const qtyUnitsExplicit = parseFlexibleNumber(pickField(rec, ['qty_units', 'units', 'unit', 'jumlah_unit']));
  const qtyDaysExplicit = parseFlexibleNumber(pickField(rec, ['qty_days', 'days', 'hari', 'jumlah_hari']));
  const sellRateRaw = parseFlexibleNumber(pickField(rec, ['sell_rate', 'harga_jual_satuan', 'rate_jual']));
  const costRateRaw = parseFlexibleNumber(pickField(rec, ['cost_rate', 'hpp_satuan', 'rate_hpp']));
  const sellRate = sellRateRaw > 0 ? sellRateRaw : (decodedSpec?.sellRate || 0);
  const costRate = costRateRaw > 0 ? costRateRaw : (decodedSpec?.costRate || 0);

  const hotelRoomItemsRaw = parsePositiveJsonArray<HotelRoomItem>(
    pickField(rec, ['hotel_room_items_json', 'hotel_room_items', 'rincian_kamar_json'])
  );
  const hotelRoomItems = hotelRoomItemsRaw && hotelRoomItemsRaw.length > 0 ? hotelRoomItemsRaw : decodedSpec?.hotelRoomItems;
  const laComponents = parsePositiveJsonArray<LaComponentItem>(
    pickField(rec, ['la_components_json', 'la_components', 'komponen_la_json'])
  );

  // Extract fallback quantities from Rincian_Item_Layanan or decoded key=value specs
  const specText = serviceSpecDetail || '';
  const qtyRooms =
    qtyRoomsExplicit > 0
      ? Math.round(qtyRoomsExplicit)
      : decodedSpec?.quantities?.rooms || extractSpecInt(specText, [/(\d+)\s*(?:kamar|kmr|rooms?)\b/i]);
  const qtyNights =
    qtyNightsExplicit > 0
      ? Math.round(qtyNightsExplicit)
      : decodedSpec?.quantities?.nights || extractSpecInt(specText, [/(\d+)\s*(?:malam|mlm|nights?)\b/i]);
  const qtyPax =
    qtyPaxExplicit > 0
      ? Math.round(qtyPaxExplicit)
      : decodedSpec?.quantities?.pax || extractSpecInt(specText, [/(\d+)\s*(?:pax|jamaah|orang|kursi|seat)\b/i]);
  const qtyUnits =
    qtyUnitsExplicit > 0
      ? Math.round(qtyUnitsExplicit)
      : decodedSpec?.quantities?.units || extractSpecInt(specText, [/(\d+)\s*(?:unit|bus|kendaraan)\b/i]);
  const qtyDays =
    qtyDaysExplicit > 0
      ? Math.round(qtyDaysExplicit)
      : decodedSpec?.quantities?.days || extractSpecInt(specText, [/(\d+)\s*(?:hari|days?)\b/i]);

  const autoPaidInAmount = parseFlexibleNumber(
    pickField(rec, ['auto_paid_in_amount', 'paid_in', 'bayar_masuk', 'dp_masuk', 'pembayaran_client'])
  );
  const autoPaidOutAmount = parseFlexibleNumber(
    pickField(rec, ['auto_paid_out_amount', 'paid_out', 'bayar_vendor', 'bayar_keluar', 'pembayaran_vendor'])
  );

  return {
    rowNumber,
    reference,
    service: normalizedService,
    description:
      orderDescriptionRaw ||
      `Order ${normalizedService}${clientName ? ` - ${clientName}` : reference ? ` (${reference})` : ''}`.trim().slice(0, 240),
    serviceSpecDetail: serviceSpecDetail || undefined,
    packageName: packageName || undefined,
    clientName,
    vendorName,
    invoiceDate,
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : undefined,
    endDate: /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : undefined,
    startEta: sanitizeCellStr(pickField(rec, ['start_eta', 'eta']), 120) || undefined,
    endEtd: sanitizeCellStr(pickField(rec, ['end_etd', 'etd']), 120) || undefined,
    clientCurrency,
    sell: round2(sell),
    vendorCurrency,
    hpp: round2(hpp),
    manualRate,
    status: normalizeBookingStatusInput(pickField(rec, ['status', 'status_booking'])),
    hotelCity,
    hotelName,
    roomTypes,
    airline,
    airlineRoute,
    armadaRoute,
    vehicleType,
    visaProduct,
    fullGroup,
    chargeSeat,
    hppVisaOnly,
    qtyPax,
    qtyRooms,
    qtyNights,
    qtyUnits,
    qtyDays,
    sellRate: sellRate > 0 ? round2(sellRate) : undefined,
    costRate: costRate > 0 ? round2(costRate) : undefined,
    hotelRoomItems,
    laComponents,
    notes: sanitizeCellStr(pickField(rec, ['notes', 'catatan', 'item_notes']), 400) || undefined,
    autoPaidInAmount: autoPaidInAmount > 0 ? round2(autoPaidInAmount) : undefined,
    autoPaidInCurrency: autoPaidInAmount > 0
      ? normalizeCurrencyCode(pickField(rec, ['auto_paid_in_cur', 'paid_in_currency']), clientCurrency)
      : undefined,
    autoPaidInRate: autoPaidInAmount > 0
      ? parseFlexibleNumber(pickField(rec, ['auto_paid_in_rate', 'paid_in_rate'])) || undefined
      : undefined,
    autoPaidInDate: autoPaidInAmount > 0
      ? normalizeDateOrFallback(pickField(rec, ['auto_paid_in_date', 'paid_in_date']), invoiceDate)
      : undefined,
    autoPaidInAccount: autoPaidInAmount > 0
      ? sanitizeCellStr(pickField(rec, ['auto_paid_in_account', 'paid_in_account']), 120) || undefined
      : undefined,
    autoPaidOutAmount: autoPaidOutAmount > 0 ? round2(autoPaidOutAmount) : undefined,
    autoPaidOutCurrency: autoPaidOutAmount > 0
      ? normalizeCurrencyCode(pickField(rec, ['auto_paid_out_cur', 'paid_out_currency']), vendorCurrency)
      : undefined,
    autoPaidOutRate: autoPaidOutAmount > 0
      ? parseFlexibleNumber(pickField(rec, ['auto_paid_out_rate', 'paid_out_rate'])) || undefined
      : undefined,
    autoPaidOutDate: autoPaidOutAmount > 0
      ? normalizeDateOrFallback(pickField(rec, ['auto_paid_out_date', 'paid_out_date']), invoiceDate)
      : undefined,
    autoPaidOutAccount: autoPaidOutAmount > 0
      ? sanitizeCellStr(pickField(rec, ['auto_paid_out_account', 'paid_out_account']), 120) || undefined
      : undefined,
  };
}

function mapPaymentRecord(rec: Record<string, unknown>, rowNumber: number, fallbackDate: string): RawMasterPaymentRow | null {
  const bookingReference = sanitizeCellStr(
    pickField(rec, ['booking_reference', 'booking_ref', 'ref_booking', 'reference', 'ref']),
    40
  );
  const paymentNumber = sanitizeCellStr(
    pickField(rec, ['payment_number', 'no_payment', 'nomor_transaksi', 'number', 'no_kwitansi']),
    40
  );
  const amount = parseFlexibleNumber(pickField(rec, ['amount', 'nominal', 'jumlah', 'nilai']));
  const baseAmountIdr = parseFlexibleNumber(
    pickField(rec, ['base_amount_idr', 'base_amount', 'nominal_idr', 'nilai_idr', 'idr'])
  );

  if (!bookingReference && !paymentNumber && amount <= 0 && baseAmountIdr <= 0) return null;
  if (/^(total|ringkasan|grand total)/i.test(paymentNumber || bookingReference)) return null;

  const direction = normalizeDirection(pickField(rec, ['direction', 'arah', 'jenis', 'type']));
  const currency = normalizeCurrencyCode(pickField(rec, ['currency', 'cur', 'mata_uang']), 'IDR');
  const actualRate = parseFlexibleNumber(pickField(rec, ['actual_rate', 'kurs_aktual', 'kurs', 'rate']));
  const originCurrencyRaw = pickField(rec, ['origin_currency', 'mata_uang_asal']);
  const originRate = parseFlexibleNumber(pickField(rec, ['origin_rate', 'kurs_asal']));
  const originAmount = parseFlexibleNumber(pickField(rec, ['origin_amount', 'nominal_asal']));
  const terminRaw = Math.floor(parseFlexibleNumber(pickField(rec, ['termin', 'angsuran'])));

  return {
    rowNumber,
    source: 'SHEET',
    paymentNumber,
    bookingReference,
    direction,
    transactionDate: normalizeDateOrFallback(
      pickField(rec, ['transaction_date', 'tanggal_transaksi', 'tgl_bayar', 'date', 'tanggal']),
      fallbackDate
    ),
    partyName: sanitizeCellStr(pickField(rec, ['party_name', 'party', 'client_vendor', 'pihak']), 180) || undefined,
    currency,
    amount: round2(Math.abs(amount)),
    actualRate: actualRate > 0 ? actualRate : undefined,
    baseAmountIdr: baseAmountIdr > 0 ? round2(Math.abs(baseAmountIdr)) : undefined,
    originCurrency: originCurrencyRaw ? normalizeCurrencyCode(originCurrencyRaw, currency) : undefined,
    originRate: originRate > 0 ? originRate : undefined,
    originAmount: originAmount > 0 ? round2(Math.abs(originAmount)) : undefined,
    accountName: sanitizeCellStr(pickField(rec, ['account_name', 'account', 'akun_kas', 'akun', 'bank']), 120) || undefined,
    method: sanitizeCellStr(pickField(rec, ['method', 'metode', 'cara_bayar']), 40) || 'Bank Transfer',
    termin: terminRaw > 0 ? terminRaw : null,
    approvalStatus: sanitizeCellStr(pickField(rec, ['approval_status', 'status']), 20) || 'APPROVED',
    description: sanitizeCellStr(pickField(rec, ['description', 'deskripsi', 'keterangan']), 240) || undefined,
    notes: sanitizeCellStr(pickField(rec, ['notes', 'catatan']), 1000) || undefined,
  };
}

function sheetRowsToParsedTables(
  sheets: Array<{ name: string; rows: unknown[][] }>,
  sourceFormat: 'XLSX' | 'CSV',
  fallbackDate: string
): ParsedMasterUpload {
  const bookings: RawMasterBookingRow[] = [];
  const payments: RawMasterPaymentRow[] = [];
  const warnings: string[] = [];

  for (const sheet of sheets) {
    if (!sheet.rows || sheet.rows.length < 2) continue;
    const sheetNameLow = sheet.name.toLowerCase();
    if (sheetNameLow.includes('referensi') || sheetNameLow.includes('panduan') || sheetNameLow.includes('guide')) {
      continue;
    }

    // Find header row within top 6 rows
    let headerIdx = 0;
    let headers: string[] = [];
    for (let r = 0; r < Math.min(6, sheet.rows.length); r++) {
      const normalized = sheet.rows[r].map((c) => normalizeHeaderKey(c));
      if (
        normalized.some((h) =>
          [
            'reference',
            'ref',
            'service',
            'layanan',
            'sell_amount',
            'sell',
            'nilai_jual',
            'payment_number',
            'booking_reference',
            'direction',
            'amount',
          ].includes(h)
        )
      ) {
        headerIdx = r;
        headers = normalized;
        break;
      }
    }
    if (!headers.length) {
      headers = sheet.rows[0].map((c) => normalizeHeaderKey(c));
    }

    const isPaymentSheet =
      sheetNameLow.includes('payment') ||
      sheetNameLow.includes('pembayaran') ||
      (headers.includes('direction') && (headers.includes('amount') || headers.includes('base_amount_idr')));

    for (let i = headerIdx + 1; i < sheet.rows.length; i++) {
      const rec = rowToRecord(headers, sheet.rows[i]);
      const excelRowNum = i + 1;
      if (isPaymentSheet) {
        const mapped = mapPaymentRecord(rec, excelRowNum, fallbackDate);
        if (mapped) {
          // Ignore historical VOIDED/REVERSAL rows re-uploaded from exported backups (they are immutable)
          const st = String(mapped.approvalStatus || '').toUpperCase();
          if (st === 'VOIDED' || st === 'REVERSAL') continue;
          payments.push(mapped);
        }
      } else {
        const mapped = mapBookingRecord(rec, excelRowNum, fallbackDate);
        if (mapped) bookings.push(mapped);
      }
    }
  }

  if (bookings.length === 0 && payments.length === 0) {
    warnings.push('Tidak ada baris booking maupun history pembayaran yang dikenali pada file.');
  }

  return { sourceFormat, bookings, payments, warnings };
}

/**
 * Parses an uploaded Master Booking & Payment History file (.xlsx, .csv, or .json).
 */
export async function parseMasterUploadBuffer(params: {
  fileName: string;
  buffer: Buffer;
  fallbackDate?: string;
}): Promise<ParsedMasterUpload> {
  const fallbackDate = params.fallbackDate || new Date().toISOString().slice(0, 10);
  const nameLow = (params.fileName || '').toLowerCase();

  if (nameLow.endsWith('.json')) {
    const raw = JSON.parse(params.buffer.toString('utf8'));
    const rawBookings = Array.isArray(raw) ? raw : Array.isArray(raw?.bookings) ? raw.bookings : [];
    const rawPayments = Array.isArray(raw?.payments) ? raw.payments : [];
    const bookings: RawMasterBookingRow[] = [];
    const payments: RawMasterPaymentRow[] = [];

    rawBookings.forEach((item: Record<string, unknown>, idx: number) => {
      const rec: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item || {})) rec[normalizeHeaderKey(k)] = v;
      const mapped = mapBookingRecord(rec, idx + 1, fallbackDate);
      if (mapped) bookings.push(mapped);
    });
    rawPayments.forEach((item: Record<string, unknown>, idx: number) => {
      const rec: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item || {})) rec[normalizeHeaderKey(k)] = v;
      const mapped = mapPaymentRecord(rec, idx + 1, fallbackDate);
      if (mapped) {
        const st = String(mapped.approvalStatus || '').toUpperCase();
        if (st !== 'VOIDED' && st !== 'REVERSAL') payments.push(mapped);
      }
    });

    return { sourceFormat: 'JSON', bookings, payments, warnings: [] };
  }

  if (nameLow.endsWith('.csv') || nameLow.endsWith('.txt')) {
    const rows = parseCsvBufferToRows(params.buffer);
    return sheetRowsToParsedTables([{ name: 'CSV_Import', rows }], 'CSV', fallbackDate);
  }

  // Excel (.xlsx) via ExcelJS
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const arrayBuffer = params.buffer.buffer.slice(
    params.buffer.byteOffset,
    params.buffer.byteOffset + params.buffer.byteLength
  );
  await wb.xlsx.load(arrayBuffer as ArrayBuffer);

  const sheets: Array<{ name: string; rows: unknown[][] }> = [];
  wb.eachSheet((ws) => {
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
      const cleaned = vals.map((cell) => {
        if (cell && typeof cell === 'object') {
          if (cell instanceof Date) return cell;
          if ('result' in cell) return (cell as { result?: unknown }).result ?? '';
          if ('richText' in cell && Array.isArray((cell as { richText?: Array<{ text: string }> }).richText)) {
            return (cell as { richText: Array<{ text: string }> }).richText.map((t) => t.text).join('');
          }
          if ('text' in cell) return (cell as { text?: string }).text ?? '';
        }
        return cell;
      });
      if (cleaned.some((c) => c !== null && c !== undefined && String(c).trim() !== '')) {
        rows.push(cleaned);
      }
    });
    sheets.push({ name: ws.name, rows });
  });

  return sheetRowsToParsedTables(sheets, 'XLSX', fallbackDate);
}

function computeSnapshotMetrics(
  bookings: ExistingBookingSnap[],
  payments: ExistingPaymentSnap[],
  accounts: ExistingAccountSnap[]
): ReportReconciliationMetrics {
  const assetAccounts = accounts.filter((a) => a.type === 'ASSET');
  const openingTotal = assetAccounts.reduce((s, a) => s + Number(a.openingBalance || 0), 0);

  let totalPayInIdr = 0;
  let totalPayOutIdr = 0;
  let assetDelta = 0;
  const assetIds = new Set(assetAccounts.map((a) => a.id));

  for (const p of payments) {
    if (!isAgentAdminFeeChargePayment(p)) {
      const base = Number(p.baseAmount || 0);
      if (p.direction === 'in') totalPayInIdr += base;
      else totalPayOutIdr += base;
    }
    if (assetIds.has(p.accountId)) {
      assetDelta += computePaymentCashDeltaIdr(p);
    }
  }

  let totalClientReceivableIdr = 0;
  let totalVendorPayableIdr = 0;
  let activeBookingsCount = 0;

  for (const b of bookings) {
    if (isBookingCancelled(b)) continue;
    activeBookingsCount++;
    const bPays = payments.filter((p) => p.bookingId === b.id && !isRemittanceAdminFeePayment(p));
    const inProg = computeBookingSideProgress(b, bPays, 'in');
    const outProg = computeBookingSideProgress(b, bPays, 'out');
    const inRate = inProg.originRateFallback;
    const outRate = outProg.originRateFallback;
    totalClientReceivableIdr += inProg.remainingOriginal * (inProg.originCurrency === 'IDR' ? 1 : inRate);
    totalVendorPayableIdr += outProg.remainingOriginal * (outProg.originCurrency === 'IDR' ? 1 : outRate);
  }

  return {
    bookingsCount: bookings.length,
    activeBookingsCount,
    paymentsCount: payments.length,
    totalCashAssetsIdr: round2(openingTotal + assetDelta),
    totalPayInIdr: round2(totalPayInIdr),
    totalPayOutIdr: round2(totalPayOutIdr),
    netCashflowProfitIdr: round2(totalPayInIdr - totalPayOutIdr),
    totalClientReceivableIdr: round2(totalClientReceivableIdr),
    totalVendorPayableIdr: round2(totalVendorPayableIdr),
  };
}

/**
 * Pure append-only planner + auto-reconciliation engine.
 * Guarantees ZERO edits/deletes on existing DB bookings & payments, and verifies 0 accounting discrepancy.
 */
export function planMasterBookingImport(params: {
  parsed: ParsedMasterUpload;
  existingBookings: ExistingBookingSnap[];
  existingPayments: ExistingPaymentSnap[];
  existingParties: ExistingPartySnap[];
  existingAccounts: ExistingAccountSnap[];
  options?: MasterImportOptions;
}): MasterImportPlan {
  const { parsed, existingBookings, existingPayments, existingParties, existingAccounts } = params;
  const options: Required<MasterImportOptions> = {
    autoCreateParties: params.options?.autoCreateParties ?? true,
    autoReconcileRounding: params.options?.autoReconcileRounding ?? true,
    capToRemaining: params.options?.capToRemaining ?? true,
    ignoreInvalidRows: params.options?.ignoreInvalidRows ?? false,
    commitBookingsOnly: params.options?.commitBookingsOnly ?? false,
    defaultAccountId:
      params.options?.defaultAccountId ||
      existingAccounts.find((a) => a.type === 'ASSET' && a.currency === 'IDR')?.id ||
      existingAccounts.find((a) => a.type === 'ASSET')?.id ||
      existingAccounts[0]?.id ||
      1,
    defaultCashDate: params.options?.defaultCashDate || new Date().toISOString().slice(0, 10),
  };

  const warnings: string[] = [...parsed.warnings];
  const errors: string[] = [];

  const beforeMetrics = computeSnapshotMetrics(existingBookings, existingPayments, existingAccounts);

  const assetAccounts = existingAccounts.filter((a) => a.type === 'ASSET');
  const accountById = new Map(existingAccounts.map((a) => [a.id, a]));
  const accountByKey = new Map<string, ExistingAccountSnap>();
  for (const a of assetAccounts) {
    accountByKey.set(a.name.trim().toLowerCase(), a);
    accountByKey.set(a.code.trim().toLowerCase(), a);
  }

  const partyByKey = new Map<string, ExistingPartySnap>();
  for (const p of existingParties) {
    partyByKey.set(`${p.kind}:${p.name.trim().toLowerCase()}`, p);
    partyByKey.set(`${p.kind}:${p.code.trim().toLowerCase()}`, p);
  }

  const newParties: PlannedNewParty[] = [];
  const plannedPartyByKey = new Map<string, PlannedNewParty>();
  let autoPartyCounter = 1;

  const resolveOrCreateParty = (
    name: string,
    kind: 'client' | 'vendor',
    preferredCurrency: string
  ): { id: number | null; tempKey?: string; created?: boolean; error?: string } => {
    const clean = sanitizeCellStr(name, 180);
    if (!clean) {
      return { id: null, error: `Nama ${kind === 'client' ? 'Client/Agen' : 'Vendor'} wajib diisi pada booking baru.` };
    }
    const lookupKey = `${kind}:${clean.toLowerCase()}`;
    const found = partyByKey.get(lookupKey);
    if (found) return { id: found.id };

    const planned = plannedPartyByKey.get(lookupKey);
    if (planned) return { id: null, tempKey: planned.tempKey };

    if (!options.autoCreateParties) {
      return { id: null, error: `${kind === 'client' ? 'Client' : 'Vendor'} "${clean}" belum terdaftar di CRM.` };
    }

    const tempKey = `NEW_PARTY_${autoPartyCounter++}`;
    const np: PlannedNewParty = {
      tempKey,
      name: clean,
      kind,
      preferredCurrency: preferredCurrency || 'SAR',
    };
    plannedPartyByKey.set(lookupKey, np);
    newParties.push(np);
    return { id: null, tempKey, created: true };
  };

  const existingBookingByRef = new Map<string, ExistingBookingSnap>();
  for (const b of existingBookings) {
    existingBookingByRef.set(b.reference.trim().toUpperCase(), b);
  }

  // Track simulated booking state for append-only reconciliation
  const simBookings: ExistingBookingSnap[] = existingBookings.map((b) => ({ ...b }));
  const simBookingByRef = new Map<string, ExistingBookingSnap>(
    simBookings.map((b) => [b.reference.trim().toUpperCase(), b])
  );
  let virtualBookingId = -1;
  let autoRefSeq = 1;

  const bookingActions: PlannedBookingAction[] = [];
  const inlinePayments: RawMasterPaymentRow[] = [];

  for (const row of parsed.bookings) {
    const refUpper = row.reference ? row.reference.trim().toUpperCase() : '';
    if (refUpper && existingBookingByRef.has(refUpper)) {
      const existingB = existingBookingByRef.get(refUpper)!;
      const existingSpecProfile = resolveBookingSpecProfile(existingB);
      bookingActions.push({
        rowNumber: row.rowNumber,
        reference: existingB.reference,
        action: 'SKIP_EXISTING',
        service: existingB.service,
        description: existingSpecProfile.cleanOrderDescription || existingB.description,
        serviceSpecSummary: existingSpecProfile.cleanItemSummary,
        specProfile: existingSpecProfile,
        clientName: row.clientName || '—',
        vendorName: row.vendorName || '—',
        clientCurrency: existingB.clientCurrency || existingB.currency,
        sell: Number(existingB.sell || 0),
        vendorCurrency: existingB.vendorCurrency || existingB.currency,
        hpp: Number(existingB.hpp || 0),
        manualRate: resolveBookingOriginRate(existingB, 'in'),
        invoiceDate: existingB.invoiceDate,
        reason: 'Sudah ada di database — data booking eksisting dipertahankan 100% tanpa perubahan.',
      });
      continue;
    }

    let finalRef = row.reference.trim();
    if (!finalRef) {
      const year = new Date().getFullYear();
      do {
        finalRef = `BK-${year}-IMP${String(autoRefSeq++).padStart(3, '0')}`;
      } while (simBookingByRef.has(finalRef.toUpperCase()));
    }
    const finalRefUpper = finalRef.toUpperCase();

    if (simBookingByRef.has(finalRefUpper)) {
      bookingActions.push({
        rowNumber: row.rowNumber,
        reference: finalRef,
        action: 'SKIP_EXISTING',
        service: row.service,
        description: row.description,
        clientName: row.clientName,
        vendorName: row.vendorName,
        clientCurrency: row.clientCurrency,
        sell: row.sell,
        vendorCurrency: row.vendorCurrency,
        hpp: row.hpp,
        manualRate: row.manualRate,
        invoiceDate: row.invoiceDate,
        reason: 'Referensi duplikat dalam file upload — dilewati agar tidak ganda.',
      });
      continue;
    }

    if (row.sell <= 0) {
      const msg = `Baris ${row.rowNumber} (${finalRef}): Nilai Jual harus lebih besar dari 0.`;
      errors.push(msg);
      bookingActions.push({
        rowNumber: row.rowNumber,
        reference: finalRef,
        action: 'ERROR',
        service: row.service,
        description: row.description,
        clientName: row.clientName,
        vendorName: row.vendorName,
        clientCurrency: row.clientCurrency,
        sell: row.sell,
        vendorCurrency: row.vendorCurrency,
        hpp: row.hpp,
        manualRate: row.manualRate,
        invoiceDate: row.invoiceDate,
        reason: msg,
      });
      continue;
    }

    const clientRes = resolveOrCreateParty(row.clientName, 'client', row.clientCurrency);
    const vendorRes = resolveOrCreateParty(row.vendorName || row.clientName, 'vendor', row.vendorCurrency);
    if (clientRes.error || vendorRes.error) {
      const msg = `Baris ${row.rowNumber} (${finalRef}): ${clientRes.error || vendorRes.error}`;
      errors.push(msg);
      bookingActions.push({
        rowNumber: row.rowNumber,
        reference: finalRef,
        action: 'ERROR',
        service: row.service,
        description: row.description,
        clientName: row.clientName,
        vendorName: row.vendorName,
        clientCurrency: row.clientCurrency,
        sell: row.sell,
        vendorCurrency: row.vendorCurrency,
        hpp: row.hpp,
        manualRate: row.manualRate,
        invoiceDate: row.invoiceDate,
        reason: msg,
      });
      continue;
    }

    // Record structured service item specifications inside bookings.serviceDetails (NOT bookings.description)
    const durationDays = computeDurationDays(row.startDate, row.endDate, 1);
    let quantities: Record<string, number> = { pax: row.qtyPax || 1 };
    let divisor = 1;
    let resolvedHotelRoomItems = row.hotelRoomItems;

    if (row.service === 'Hotel') {
      const roomsCount =
        row.qtyRooms ||
        (resolvedHotelRoomItems?.length
          ? resolvedHotelRoomItems.reduce((s, r) => s + (Number(r.rooms) || 0), 0)
          : 1);
      const nightsCount =
        row.qtyNights ||
        (resolvedHotelRoomItems?.[0]?.nights ? Number(resolvedHotelRoomItems[0].nights) : durationDays);
      quantities = { rooms: Math.max(1, roomsCount), nights: Math.max(1, nightsCount) };
      divisor = quantities.rooms * quantities.nights;
      if ((!resolvedHotelRoomItems || resolvedHotelRoomItems.length === 0) && (row.roomTypes || row.qtyRooms || row.qtyNights)) {
        const roomList = (row.roomTypes || '')
          .split(/[,;/]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const primaryRoomType = roomList[0] || 'Standard';
        resolvedHotelRoomItems = [
          {
            roomType: primaryRoomType,
            rooms: quantities.rooms,
            nights: quantities.nights,
            sellRate: row.sellRate || round2(row.sell / Math.max(1, divisor)),
            costRate: row.costRate || round2(row.hpp / Math.max(1, divisor)),
          },
        ];
      }
    } else if (row.service === 'Vehicle') {
      quantities = { units: Math.max(1, row.qtyUnits || 1), days: Math.max(1, row.qtyDays || durationDays) };
      divisor = quantities.units * quantities.days;
    } else if (row.service === 'LA / City Tour' || row.service === 'LA B2B') {
      quantities = { pax: Math.max(1, row.qtyPax || 1), days: Math.max(1, row.qtyDays || durationDays) };
      divisor = row.service === 'LA B2B' ? quantities.pax : quantities.pax * quantities.days;
    } else {
      quantities = { pax: Math.max(1, row.qtyPax || 1) };
      divisor = quantities.pax;
    }

    const computedSellRate = row.sellRate && row.sellRate > 0 ? row.sellRate : round2(row.sell / Math.max(1, divisor));
    const computedCostRate = row.costRate && row.costRate > 0 ? row.costRate : round2(row.hpp / Math.max(1, divisor));
    const roomTypesArr = row.roomTypes
      ? row.roomTypes.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean)
      : undefined;

    const details: ServiceDetails = {
      quantities,
      sellRate: computedSellRate,
      costRate: computedCostRate,
      sellCurrency: row.clientCurrency,
      costCurrency: row.vendorCurrency,
      manualExchangeRate: row.manualRate,
      ...(row.startDate ? { startDate: row.startDate } : {}),
      ...(row.endDate ? { endDate: row.endDate } : {}),
      ...(row.startEta ? { startEta: row.startEta } : {}),
      ...(row.endEtd ? { endEtd: row.endEtd } : {}),
      ...(row.packageName ? { packageName: row.packageName } : {}),
      ...(row.hotelName ? { hotelName: row.hotelName } : {}),
      ...(row.hotelCity ? { hotelCity: row.hotelCity } : {}),
      ...(row.service === 'Hotel' && (roomTypesArr?.[0]?.toLowerCase() === 'unit' || /\bvilla\s*unit\b/i.test(row.serviceSpecDetail || ''))
        ? { hotelPropertyType: 'Villa' as const }
        : {}),
      ...(roomTypesArr && roomTypesArr.length > 0 ? { roomTypes: roomTypesArr, multiRoomType: row.roomTypes } : {}),
      ...(resolvedHotelRoomItems && resolvedHotelRoomItems.length > 0 ? { hotelRoomItems: resolvedHotelRoomItems } : {}),
      ...(row.airline ? { airline: row.airline } : {}),
      ...(row.airlineRoute
        ? row.service === 'Vehicle'
          ? { armadaRoute: row.armadaRoute || row.airlineRoute }
          : { route: row.airlineRoute }
        : {}),
      ...(row.armadaRoute ? { armadaRoute: row.armadaRoute } : {}),
      ...(row.vehicleType ? { vehicleType: row.vehicleType } : {}),
      ...(row.visaProduct ? { visaProduct: row.visaProduct } : {}),
      ...(row.fullGroup ? { fullGroup: row.fullGroup } : {}),
      ...(row.chargeSeat ? { chargeSeat: row.chargeSeat } : {}),
      ...(row.hppVisaOnly ? { hppVisaOnly: row.hppVisaOnly } : {}),
      ...(row.service === 'LA B2B' || (row.laComponents && row.laComponents.length > 0)
        ? {
            isLaB2B: true,
            paxTotal: quantities.pax,
            daysTotal: quantities.days,
            ...(row.laComponents ? { laComponents: row.laComponents } : {}),
            componentSellTotal: row.sell,
            componentCostTotal: row.hpp,
          }
        : {}),
      ...(row.serviceSpecDetail ? { itemSummary: row.serviceSpecDetail } : {}),
      ...(row.notes ? { notes: row.notes } : {}),
    };
    const specSummary = describeServiceDetails(row.service, details);
    if (!details.itemSummary && specSummary) {
      details.itemSummary = specSummary;
    }

    const simId = virtualBookingId--;
    const simBooking: ExistingBookingSnap = {
      id: simId,
      reference: finalRef,
      service: row.service,
      description: row.description,
      clientId: clientRes.id,
      vendorId: vendorRes.id,
      currency: row.clientCurrency,
      clientCurrency: row.clientCurrency,
      vendorCurrency: row.vendorCurrency,
      sell: row.sell.toFixed(2),
      hpp: row.hpp.toFixed(2),
      serviceDetails: JSON.stringify(details),
      invoiceDate: row.invoiceDate,
      status: row.status || 'Confirmed',
    };
    simBookings.push(simBooking);
    simBookingByRef.set(finalRefUpper, simBooking);

    const specProfile = resolveBookingSpecProfile(simBooking, details);

    bookingActions.push({
      rowNumber: row.rowNumber,
      reference: finalRef,
      action: 'CREATE_NEW',
      service: row.service,
      description: row.description,
      serviceSpecSummary: specProfile.cleanItemSummary || specSummary,
      specProfile,
      clientName: row.clientName,
      vendorName: row.vendorName || row.clientName,
      clientCurrency: row.clientCurrency,
      sell: row.sell,
      vendorCurrency: row.vendorCurrency,
      hpp: row.hpp,
      manualRate: row.manualRate,
      invoiceDate: row.invoiceDate,
      payload: {
        reference: finalRef,
        service: row.service,
        description: row.description,
        clientId: clientRes.id,
        clientTempKey: clientRes.tempKey,
        vendorId: vendorRes.id,
        vendorTempKey: vendorRes.tempKey,
        currency: row.clientCurrency,
        clientCurrency: row.clientCurrency,
        vendorCurrency: row.vendorCurrency,
        sell: row.sell.toFixed(2),
        hpp: row.hpp.toFixed(2),
        serviceDetails: JSON.stringify(details),
        invoiceDate: row.invoiceDate,
        status: row.status || 'Confirmed',
      },
    });

    if (row.autoPaidInAmount && row.autoPaidInAmount > 0) {
      inlinePayments.push({
        rowNumber: row.rowNumber,
        source: 'INLINE_BOOKING',
        paymentNumber: '',
        bookingReference: finalRef,
        direction: 'in',
        transactionDate: row.autoPaidInDate || row.invoiceDate,
        partyName: row.clientName,
        currency: row.autoPaidInCurrency || row.clientCurrency,
        amount: row.autoPaidInAmount,
        actualRate: row.autoPaidInRate,
        accountName: row.autoPaidInAccount,
        method: 'Bank Transfer',
        description: `Pembayaran Masuk Master Import (${finalRef})`,
      });
    }
    if (row.autoPaidOutAmount && row.autoPaidOutAmount > 0) {
      inlinePayments.push({
        rowNumber: row.rowNumber,
        source: 'INLINE_BOOKING',
        paymentNumber: '',
        bookingReference: finalRef,
        direction: 'out',
        transactionDate: row.autoPaidOutDate || row.invoiceDate,
        partyName: row.vendorName || row.clientName,
        currency: row.autoPaidOutCurrency || row.vendorCurrency,
        amount: row.autoPaidOutAmount,
        actualRate: row.autoPaidOutRate,
        accountName: row.autoPaidOutAccount,
        method: 'Bank Transfer',
        description: `Pembayaran Vendor Master Import (${finalRef})`,
      });
    }
  }

  // Deduplicate existing payments by number + fingerprint
  const existingPayNumbers = new Set(existingPayments.map((p) => p.number.trim().toUpperCase()));
  const paymentFingerprint = (
    bRef: string,
    dir: string,
    date: string,
    amt: number,
    baseIdr: number
  ) => `${bRef.trim().toUpperCase()}::${dir}::${date}::${amt.toFixed(2)}::${baseIdr.toFixed(2)}`;

  const existingFingerprints = new Set<string>();
  const bookingIdToRef = new Map(simBookings.map((b) => [b.id, b.reference]));
  for (const p of existingPayments) {
    if (isPaymentVoidedOrReversal(p) || isRemittanceAdminFeePayment(p) || isAgentAdminFeeChargePayment(p)) continue;
    const ref = p.bookingId ? bookingIdToRef.get(p.bookingId) || '' : '';
    if (ref) {
      existingFingerprints.add(
        paymentFingerprint(ref, p.direction, p.transactionDate, Number(p.amount || 0), Number(p.baseAmount || 0))
      );
    }
  }

  // Combine sheet payments + inline booking payments; process IN before OUT so payout guard reconciles cleanly
  const combinedPayments = options.commitBookingsOnly
    ? []
    : [...parsed.payments, ...inlinePayments].sort((a, b) => {
        if (a.direction !== b.direction) return a.direction === 'in' ? -1 : 1;
        if (a.transactionDate !== b.transactionDate) return a.transactionDate.localeCompare(b.transactionDate);
        return a.rowNumber - b.rowNumber;
      });

  if (options.commitBookingsOnly && (parsed.payments.length > 0 || inlinePayments.length > 0)) {
    warnings.push(
      `Mode "Booking Baru Saja" aktif: ${parsed.payments.length + inlinePayments.length} baris history pembayaran ditunda.`
    );
  }

  const simPayments: ExistingPaymentSnap[] = existingPayments.map((p) => ({ ...p }));
  const paymentActions: PlannedPaymentAction[] = [];
  let autoPayNumSeq = 1;
  let totalAdjustments = 0;

  for (const pRow of combinedPayments) {
    const refUpper = pRow.bookingReference.trim().toUpperCase();
    const targetBooking = simBookingByRef.get(refUpper);

    const resolvedAccount =
      (pRow.accountName ? accountByKey.get(pRow.accountName.trim().toLowerCase()) : undefined) ||
      assetAccounts.find((a) => a.currency.toUpperCase() === pRow.currency.toUpperCase()) ||
      accountById.get(options.defaultAccountId) ||
      assetAccounts[0];

    const fallbackAccountId = resolvedAccount?.id || options.defaultAccountId;
    const fallbackAccountName = resolvedAccount?.name || 'Kas Operasional';

    if (!targetBooking) {
      const msg = `Payment baris ${pRow.rowNumber}: Booking "${pRow.bookingReference || '(kosong)'}" tidak ditemukan di database maupun file upload.`;
      errors.push(msg);
      paymentActions.push({
        rowNumber: pRow.rowNumber,
        source: pRow.source,
        paymentNumber: pRow.paymentNumber || '—',
        bookingReference: pRow.bookingReference || '—',
        direction: pRow.direction,
        transactionDate: pRow.transactionDate,
        currency: pRow.currency,
        originalInputAmount: pRow.amount,
        adjustedAmount: pRow.amount,
        actualRate: pRow.actualRate || 1,
        baseAmountIdr: pRow.baseAmountIdr || 0,
        originCurrency: pRow.currency,
        originRate: pRow.actualRate || 1,
        originAmount: pRow.amount,
        termin: pRow.termin ?? null,
        accountId: fallbackAccountId,
        accountName: fallbackAccountName,
        action: 'BLOCKED',
        adjustments: [],
        reason: msg,
      });
      continue;
    }

    if (isBookingCancelled(targetBooking)) {
      const msg = `Payment baris ${pRow.rowNumber}: Booking ${targetBooking.reference} berstatus Cancelled.`;
      errors.push(msg);
      paymentActions.push({
        rowNumber: pRow.rowNumber,
        source: pRow.source,
        paymentNumber: pRow.paymentNumber || '—',
        bookingReference: targetBooking.reference,
        direction: pRow.direction,
        transactionDate: pRow.transactionDate,
        currency: pRow.currency,
        originalInputAmount: pRow.amount,
        adjustedAmount: pRow.amount,
        actualRate: pRow.actualRate || 1,
        baseAmountIdr: pRow.baseAmountIdr || 0,
        originCurrency: pRow.currency,
        originRate: pRow.actualRate || 1,
        originAmount: pRow.amount,
        termin: pRow.termin ?? null,
        accountId: fallbackAccountId,
        accountName: fallbackAccountName,
        action: 'BLOCKED',
        adjustments: [],
        reason: msg,
      });
      continue;
    }

    const numUpper = pRow.paymentNumber ? pRow.paymentNumber.trim().toUpperCase() : '';
    if (numUpper && existingPayNumbers.has(numUpper)) {
      paymentActions.push({
        rowNumber: pRow.rowNumber,
        source: pRow.source,
        paymentNumber: pRow.paymentNumber,
        bookingReference: targetBooking.reference,
        direction: pRow.direction,
        transactionDate: pRow.transactionDate,
        currency: pRow.currency,
        originalInputAmount: pRow.amount,
        adjustedAmount: pRow.amount,
        actualRate: pRow.actualRate || 1,
        baseAmountIdr: pRow.baseAmountIdr || 0,
        originCurrency: pRow.originCurrency || pRow.currency,
        originRate: pRow.originRate || pRow.actualRate || 1,
        originAmount: pRow.originAmount || pRow.amount,
        termin: pRow.termin ?? null,
        accountId: fallbackAccountId,
        accountName: fallbackAccountName,
        action: 'SKIP_EXISTING',
        adjustments: [],
        reason: `Nomor payment ${pRow.paymentNumber} sudah tercatat — dipertahankan tanpa perubahan.`,
      });
      continue;
    }

    const adjustments: string[] = [];
    const payCur = pRow.currency.toUpperCase();
    let amount = pRow.amount;
    let rate = pRow.actualRate || 0;
    let baseIdr = pRow.baseAmountIdr || 0;

    // Auto-reconcile amount, actualRate, baseAmountIdr
    if (payCur === 'IDR') {
      if (rate !== 1 && amount > 0) adjustments.push('Kurs IDR dinormalkan ke 1');
      rate = 1;
      if (amount <= 0 && baseIdr > 0) {
        amount = round2(baseIdr);
        adjustments.push('Nominal diisi dari Base IDR');
      }
      baseIdr = round2(amount);
    } else {
      if (amount > 0 && baseIdr > 0) {
        const impliedRate = round4(baseIdr / amount);
        if (!rate || Math.abs(amount * rate - baseIdr) > 1) {
          rate = impliedRate;
          adjustments.push(`Kurs aktual disesuaikan otomatis ke Rp ${rate.toLocaleString('id-ID')} agar cocok dengan Base IDR`);
        }
      } else if (amount > 0 && rate > 0) {
        baseIdr = round2(amount * rate);
        adjustments.push(`Base IDR dihitung otomatis (${amount} × ${rate})`);
      } else if (amount > 0) {
        const expectedBookCur = (
          pRow.direction === 'in'
            ? targetBooking.clientCurrency || targetBooking.currency
            : targetBooking.vendorCurrency || targetBooking.currency
        ).toUpperCase();
        rate =
          expectedBookCur === payCur
            ? resolveBookingOriginRate(targetBooking, pRow.direction)
            : getDefaultManualRate(payCur);
        baseIdr = round2(amount * rate);
        adjustments.push(`Kurs default Rp ${rate.toLocaleString('id-ID')} diterapkan otomatis`);
      } else if (baseIdr > 0 && rate > 0) {
        amount = round2(baseIdr / rate);
        adjustments.push('Nominal valas dihitung otomatis dari Base IDR ÷ Kurs');
      }
    }

    if (amount <= 0 || rate <= 0) {
      const msg = `Payment baris ${pRow.rowNumber} (${targetBooking.reference}): Nominal atau kurs tidak valid.`;
      errors.push(msg);
      paymentActions.push({
        rowNumber: pRow.rowNumber,
        source: pRow.source,
        paymentNumber: pRow.paymentNumber || '—',
        bookingReference: targetBooking.reference,
        direction: pRow.direction,
        transactionDate: pRow.transactionDate,
        currency: payCur,
        originalInputAmount: pRow.amount,
        adjustedAmount: amount,
        actualRate: rate,
        baseAmountIdr: baseIdr,
        originCurrency: payCur,
        originRate: rate,
        originAmount: amount,
        termin: pRow.termin ?? null,
        accountId: fallbackAccountId,
        accountName: fallbackAccountName,
        action: 'BLOCKED',
        adjustments,
        reason: msg,
      });
      continue;
    }

    // Fingerprint check against existing & already-accepted rows
    const fp = paymentFingerprint(targetBooking.reference, pRow.direction, pRow.transactionDate, amount, baseIdr);
    if (existingFingerprints.has(fp)) {
      paymentActions.push({
        rowNumber: pRow.rowNumber,
        source: pRow.source,
        paymentNumber: pRow.paymentNumber || 'DUP-SKIP',
        bookingReference: targetBooking.reference,
        direction: pRow.direction,
        transactionDate: pRow.transactionDate,
        currency: payCur,
        originalInputAmount: pRow.amount,
        adjustedAmount: amount,
        actualRate: rate,
        baseAmountIdr: baseIdr,
        originCurrency: payCur,
        originRate: rate,
        originAmount: amount,
        termin: pRow.termin ?? null,
        accountId: fallbackAccountId,
        accountName: fallbackAccountName,
        action: 'SKIP_EXISTING',
        adjustments: [],
        reason: 'Transaksi identik sudah ada pada booking — dilewati agar tidak ganda.',
      });
      continue;
    }

    if (!pRow.accountName || !accountByKey.has(pRow.accountName.trim().toLowerCase())) {
      adjustments.push(`Akun kas diarahkan otomatis ke "${fallbackAccountName}"`);
    }

    const expectedOriginCurrency = (
      pRow.direction === 'in'
        ? targetBooking.clientCurrency || targetBooking.currency
        : targetBooking.vendorCurrency || targetBooking.currency
    ).toUpperCase();
    const totalBill = Number((pRow.direction === 'in' ? targetBooking.sell : targetBooking.hpp) || 0);
    const currentBookingPays = simPayments.filter((p) => p.bookingId === targetBooking.id);
    const sideProgress = computeBookingSideProgress(targetBooking, currentBookingPays, pRow.direction);
    const remaining = round2(Math.max(0, totalBill - sideProgress.paidOriginal));

    if (remaining <= 0.009) {
      const msg = `Payment baris ${pRow.rowNumber} (${targetBooking.reference} ${pRow.direction.toUpperCase()}): Tagihan sudah lunas 100%, transaksi dilewati agar tidak overpay.`;
      warnings.push(msg);
      paymentActions.push({
        rowNumber: pRow.rowNumber,
        source: pRow.source,
        paymentNumber: pRow.paymentNumber || '—',
        bookingReference: targetBooking.reference,
        direction: pRow.direction,
        transactionDate: pRow.transactionDate,
        currency: payCur,
        originalInputAmount: pRow.amount,
        adjustedAmount: amount,
        actualRate: rate,
        baseAmountIdr: baseIdr,
        originCurrency: expectedOriginCurrency,
        originRate: rate,
        originAmount: amount,
        termin: pRow.termin ?? null,
        accountId: fallbackAccountId,
        accountName: fallbackAccountName,
        action: 'BLOCKED',
        adjustments,
        reason: msg,
      });
      continue;
    }

    const fallbackOrigRate = resolveBookingOriginRate(targetBooking, pRow.direction, currentBookingPays);
    const effectiveOrigRate =
      expectedOriginCurrency === 'IDR'
        ? 1
        : payCur === expectedOriginCurrency
        ? rate
        : pRow.originRate && pRow.originRate > 0
        ? pRow.originRate
        : fallbackOrigRate;

    let conversion = convertPaymentToOriginCurrency(
      {
        direction: pRow.direction,
        currency: payCur,
        amount,
        actualRate: rate,
        baseAmount: baseIdr,
        originCurrency: expectedOriginCurrency,
        originRate: effectiveOrigRate,
        originAmount: pRow.originAmount,
      },
      expectedOriginCurrency,
      effectiveOrigRate,
      totalBill
    );

    let originAmount = conversion.convertedAmount;

    // Auto-reconcile tiny FX / decimal residuals or overage vs remaining balance
    if (originAmount > remaining) {
      const excess = round2(originAmount - remaining);
      if ((options.autoReconcileRounding && excess <= 1.0) || options.capToRemaining) {
        if (payCur === expectedOriginCurrency) {
          amount = remaining;
          baseIdr = round2(amount * rate);
          originAmount = remaining;
        } else {
          originAmount = remaining;
          // Also adjust baseIdr proportionally if requested excess was <= 1 unit rounding
          if (excess <= 1.0 && payCur !== 'IDR') {
            baseIdr = round2(remaining * effectiveOrigRate);
            rate = amount > 0 ? round4(baseIdr / amount) : rate;
          }
        }
        adjustments.push(
          `Nominal disesuaikan otomatis ke sisa tagihan (${expectedOriginCurrency} ${remaining.toLocaleString('en-US')}) agar saldo akhir 0 selisih`
        );
      } else {
        const msg = `Payment baris ${pRow.rowNumber} (${targetBooking.reference}): Melebihi sisa tagihan ${expectedOriginCurrency} ${remaining.toLocaleString('en-US')}.`;
        errors.push(msg);
        paymentActions.push({
          rowNumber: pRow.rowNumber,
          source: pRow.source,
          paymentNumber: pRow.paymentNumber || '—',
          bookingReference: targetBooking.reference,
          direction: pRow.direction,
          transactionDate: pRow.transactionDate,
          currency: payCur,
          originalInputAmount: pRow.amount,
          adjustedAmount: amount,
          actualRate: rate,
          baseAmountIdr: baseIdr,
          originCurrency: expectedOriginCurrency,
          originRate: effectiveOrigRate,
          originAmount,
          termin: pRow.termin ?? null,
          accountId: fallbackAccountId,
          accountName: fallbackAccountName,
          action: 'BLOCKED',
          adjustments,
          reason: msg,
        });
        continue;
      }
    } else if (options.autoReconcileRounding && remaining - originAmount > 0 && remaining - originAmount <= 0.05) {
      originAmount = remaining;
      if (payCur === expectedOriginCurrency) {
        amount = remaining;
        baseIdr = round2(amount * rate);
      }
      adjustments.push('Pembulatan pelunasan presisi diterapkan (sisa tagihan menjadi 0,00)');
    }

    // Check Vendor Payout Guard against simulated booking payments
    if (pRow.direction === 'out') {
      const guard = evaluateVendorPayoutGuard({
        bookingPayments: currentBookingPays,
        sellCurrency: targetBooking.clientCurrency || targetBooking.currency,
        costCurrency: targetBooking.vendorCurrency || targetBooking.currency,
        payoutAmount: amount,
        payoutRate: rate,
        payoutCurrency: payCur,
      });
      if (!guard.allowed && guard.reason) {
        const msg = `Pay Out baris ${pRow.rowNumber} (${targetBooking.reference}): ${guard.reason}`;
        errors.push(msg);
        paymentActions.push({
          rowNumber: pRow.rowNumber,
          source: pRow.source,
          paymentNumber: pRow.paymentNumber || '—',
          bookingReference: targetBooking.reference,
          direction: pRow.direction,
          transactionDate: pRow.transactionDate,
          currency: payCur,
          originalInputAmount: pRow.amount,
          adjustedAmount: amount,
          actualRate: rate,
          baseAmountIdr: baseIdr,
          originCurrency: expectedOriginCurrency,
          originRate: effectiveOrigRate,
          originAmount,
          termin: pRow.termin ?? null,
          accountId: fallbackAccountId,
          accountName: fallbackAccountName,
          action: 'BLOCKED',
          adjustments,
          reason: msg,
        });
        continue;
      }
    }

    // Sequential Termin Allocation
    const activeSidePays = currentBookingPays.filter(
      (p) => p.direction === pRow.direction && !isPaymentVoidedOrReversal(p)
    );
    const usedTermins = new Set(activeSidePays.map((p) => p.termin).filter((t): t is number => t != null));
    const maxTermin = activeSidePays.reduce((m, p) => Math.max(m, p.termin || 0), 0);
    let assignedTermin = pRow.termin && pRow.termin > 0 ? pRow.termin : maxTermin + 1;
    if (usedTermins.has(assignedTermin)) {
      assignedTermin = maxTermin + 1;
      adjustments.push(`Termin dialihkan otomatis ke Termin ${assignedTermin}`);
    }

    const prefix = pRow.direction === 'in' ? 'PIN' : 'POUT';
    let generatedNum = pRow.paymentNumber.trim();
    if (!generatedNum) {
      const yr = new Date().getFullYear().toString().slice(2);
      do {
        generatedNum = `${prefix}-${yr}-IMP${String(autoPayNumSeq++).padStart(4, '0')}`;
      } while (existingPayNumbers.has(generatedNum.toUpperCase()));
    }

    const targetPartyId = pRow.direction === 'in' ? targetBooking.clientId : targetBooking.vendorId;
    const targetBookingPlan = bookingActions.find(
      (ba) => ba.action === 'CREATE_NEW' && ba.reference.toUpperCase() === targetBooking.reference.toUpperCase()
    );
    const partyTempKey =
      targetPartyId == null && targetBookingPlan?.payload
        ? pRow.direction === 'in'
          ? targetBookingPlan.payload.clientTempKey
          : targetBookingPlan.payload.vendorTempKey
        : undefined;

    if (adjustments.length > 0) totalAdjustments += adjustments.length;

    const autoNoteTag =
      adjustments.length > 0
        ? `[MASTER_IMPORT_AUTO_ADJUSTED] ${adjustments.join(' | ')}`
        : '[MASTER_IMPORT]';
    const fullNotes = [pRow.notes || '', autoNoteTag].filter(Boolean).join('\n').slice(0, 4000);

    const newSimPay: ExistingPaymentSnap = {
      id: -100000 - paymentActions.length,
      number: generatedNum,
      direction: pRow.direction,
      transactionDate: pRow.transactionDate,
      partyId: targetPartyId ?? 0,
      bookingId: targetBooking.id,
      description: pRow.description || `${pRow.direction === 'in' ? 'Pay In' : 'Pay Out'} ${targetBooking.reference}`,
      currency: payCur,
      amount: amount.toFixed(2),
      actualRate: rate.toFixed(4),
      baseAmount: baseIdr.toFixed(2),
      originCurrency: expectedOriginCurrency,
      originRate: effectiveOrigRate.toFixed(4),
      originAmount: originAmount.toFixed(2),
      method: pRow.method || 'Bank Transfer',
      accountId: fallbackAccountId,
      termin: assignedTermin,
      approvalStatus: pRow.approvalStatus || 'APPROVED',
      notes: fullNotes,
    };

    simPayments.push(newSimPay);
    existingPayNumbers.add(generatedNum.toUpperCase());
    existingFingerprints.add(fp);

    paymentActions.push({
      rowNumber: pRow.rowNumber,
      source: pRow.source,
      paymentNumber: generatedNum,
      bookingReference: targetBooking.reference,
      direction: pRow.direction,
      transactionDate: pRow.transactionDate,
      currency: payCur,
      originalInputAmount: pRow.amount,
      adjustedAmount: amount,
      actualRate: rate,
      baseAmountIdr: baseIdr,
      originCurrency: expectedOriginCurrency,
      originRate: effectiveOrigRate,
      originAmount,
      termin: assignedTermin,
      accountId: fallbackAccountId,
      accountName: fallbackAccountName,
      action: 'INSERT_NEW',
      adjustments,
      payload: {
        number: generatedNum,
        direction: pRow.direction,
        transactionDate: pRow.transactionDate,
        partyId: targetPartyId,
        partyTempKey,
        bookingId: targetBooking.id > 0 ? targetBooking.id : null,
        bookingReference: targetBooking.reference,
        description: newSimPay.description,
        currency: payCur,
        amount: amount.toFixed(2),
        actualRate: rate.toFixed(4),
        baseAmount: baseIdr.toFixed(2),
        originCurrency: expectedOriginCurrency,
        originRate: effectiveOrigRate.toFixed(4),
        originAmount: originAmount.toFixed(2),
        method: newSimPay.method,
        accountId: fallbackAccountId,
        termin: assignedTermin,
        approvalStatus: pRow.approvalStatus === 'PENDING_APPROVAL' ? 'PENDING_APPROVAL' : 'APPROVED',
        notes: fullNotes,
      },
    });
  }

  // Sync paymentTenor & auto-averaged contract rates on CREATE_NEW bookings
  for (const ba of bookingActions) {
    if (ba.action !== 'CREATE_NEW' || !ba.payload) continue;
    const simBk = simBookingByRef.get(ba.reference.trim().toUpperCase());
    if (!simBk) continue;
    const bkPayments = simPayments.filter((p) => p.bookingId === simBk.id && !isRemittanceAdminFeePayment(p));
    try {
      const { updatedDetailsJson } = syncServiceDetailsWithAverageRates(ba.payload.serviceDetails, simBk, bkPayments);
      const parsedDetails = JSON.parse(updatedDetailsJson) as ServiceDetails;
      const snap = buildActualPaymentTenorSnapshot(simBk, bkPayments);
      if (parsedDetails.manualExchangeRate && parsedDetails.manualExchangeRate > 0) {
        snap.manualExchangeRate = parsedDetails.manualExchangeRate;
      }
      parsedDetails.paymentTenor = snap;
      ba.payload.serviceDetails = JSON.stringify(parsedDetails);
    } catch {
      // keep existing serviceDetails
    }
  }

  const afterMetrics = computeSnapshotMetrics(simBookings, simPayments, existingAccounts);
  const deltaPayInIdr = round2(afterMetrics.totalPayInIdr - beforeMetrics.totalPayInIdr);
  const deltaPayOutIdr = round2(afterMetrics.totalPayOutIdr - beforeMetrics.totalPayOutIdr);
  const cashDeltaIdr = round2(afterMetrics.totalCashAssetsIdr - beforeMetrics.totalCashAssetsIdr);
  const cashEquationDiscrepancyIdr = round2(cashDeltaIdr - (deltaPayInIdr - deltaPayOutIdr));

  if (options.ignoreInvalidRows && errors.length > 0) {
    for (const errMsg of errors) {
      warnings.push(`[Dilewati Otomatis] ${errMsg}`);
    }
    errors.length = 0;
  }

  return {
    sourceFormat: parsed.sourceFormat,
    newParties,
    bookingActions,
    paymentActions,
    summary: {
      newBookingsCount: bookingActions.filter((b) => b.action === 'CREATE_NEW').length,
      skippedExistingBookingsCount: bookingActions.filter((b) => b.action === 'SKIP_EXISTING').length,
      errorBookingsCount: bookingActions.filter((b) => b.action === 'ERROR').length,
      newPaymentsCount: paymentActions.filter((p) => p.action === 'INSERT_NEW').length,
      skippedExistingPaymentsCount: paymentActions.filter((p) => p.action === 'SKIP_EXISTING').length,
      blockedPaymentsCount: paymentActions.filter((p) => p.action === 'BLOCKED').length,
      newPartiesCount: newParties.length,
      adjustmentsCount: totalAdjustments,
    },
    reportReconciliation: {
      before: beforeMetrics,
      delta: {
        newBookings: afterMetrics.bookingsCount - beforeMetrics.bookingsCount,
        newPayments: afterMetrics.paymentsCount - beforeMetrics.paymentsCount,
        payInIdr: deltaPayInIdr,
        payOutIdr: deltaPayOutIdr,
        netProfitIdr: round2(afterMetrics.netCashflowProfitIdr - beforeMetrics.netCashflowProfitIdr),
        cashAssetsDeltaIdr: cashDeltaIdr,
        receivableDeltaIdr: round2(afterMetrics.totalClientReceivableIdr - beforeMetrics.totalClientReceivableIdr),
        payableDeltaIdr: round2(afterMetrics.totalVendorPayableIdr - beforeMetrics.totalVendorPayableIdr),
      },
      after: afterMetrics,
      cashEquationDiscrepancyIdr,
      isBalanced: Math.abs(cashEquationDiscrepancyIdr) < 0.01,
    },
    warnings,
    errors,
  };
}

/**
 * Generates an ExcelJS multi-sheet Master Booking & Payment History workbook (.xlsx)
 * OR UTF-8 BOM CSV for download/template.
 */
export async function buildMasterBookingExportFile(params: {
  format: 'xlsx' | 'csv';
  mode: 'data' | 'template';
  bookings: ExistingBookingSnap[];
  payments: ExistingPaymentSnap[];
  parties: ExistingPartySnap[];
  accounts: ExistingAccountSnap[];
}): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  const { format, mode, bookings, payments, parties, accounts } = params;
  const partyById = new Map(parties.map((p) => [p.id, p.name]));
  const accountById = new Map(accounts.map((a) => [a.id, a.name]));
  const bookingById = new Map(bookings.map((b) => [b.id, b.reference]));
  const todayStr = new Date().toISOString().slice(0, 10);

  const sampleClient = parties.find((p) => p.kind === 'client')?.name || 'Contoh Agen Travel';
  const sampleVendor = parties.find((p) => p.kind === 'vendor')?.name || 'Contoh Vendor Saudi';
  const sampleAccount = accounts.find((a) => a.type === 'ASSET')?.name || 'Bank Syariah Indonesia';

  const bookingHeaders = [
    'Reference',
    'Service',
    'Description',
    'Rincian_Item_Layanan',
    'Client_Name',
    'Vendor_Name',
    'Invoice_Date',
    'Start_Date',
    'End_Date',
    'Start_ETA',
    'End_ETD',
    'Client_Currency',
    'Sell_Amount',
    'Vendor_Currency',
    'HPP_Amount',
    'Manual_Rate',
    'Status',
    'Package_Name',
    'Hotel_City',
    'Hotel_Name',
    'Room_Types',
    'Airline',
    'Airline_Route',
    'Vehicle_Type',
    'Visa_Product',
    'Qty_Pax',
    'Qty_Rooms',
    'Qty_Nights',
    'Qty_Units',
    'Qty_Days',
    'Sell_Rate',
    'Cost_Rate',
    'Hotel_Room_Items_JSON',
    'LA_Components_JSON',
    'Notes',
    'Terbayar_Agent_Eksisting',
    'Terbayar_Vendor_Eksisting',
    'Auto_Paid_In_Amount',
    'Auto_Paid_In_Cur',
    'Auto_Paid_In_Rate',
    'Auto_Paid_In_Date',
    'Auto_Paid_In_Account',
    'Auto_Paid_Out_Amount',
    'Auto_Paid_Out_Cur',
    'Auto_Paid_Out_Rate',
    'Auto_Paid_Out_Date',
    'Auto_Paid_Out_Account',
  ];

  const bookingRows: Array<(string | number)[]> =
    mode === 'template'
      ? [
          [
            'BK-NEW-001',
            'Hotel',
            'Order Akomodasi Umrah Grup Awal Musim',
            'Pullman Zamzam Makkah (Makkah) · 10 Kamar Quad · 4 Malam · Rate SAR 600/kmr/mlm',
            sampleClient,
            sampleVendor,
            todayStr,
            todayStr,
            todayStr,
            'Check-in 14:00',
            'Check-out 12:00',
            'SAR',
            24000,
            'SAR',
            20000,
            4500,
            'Confirmed',
            '',
            'Makkah',
            'Pullman Zamzam Makkah',
            'Quad',
            '',
            '',
            '',
            '',
            '',
            10,
            4,
            '',
            '',
            600,
            500,
            '',
            '',
            'Spesifikasi kamar dicatat di rincian item booking; Deskripsi hanya nama order.',
            0,
            0,
            12000,
            'SAR',
            4500,
            todayStr,
            sampleAccount,
            8000,
            'SAR',
            4500,
            todayStr,
            sampleAccount,
          ],
        ]
      : bookings.map((b) => {
          let details: Partial<ServiceDetails> & Record<string, unknown> = {};
          if (b.serviceDetails) {
            try {
              details = JSON.parse(b.serviceDetails) as Partial<ServiceDetails> & Record<string, unknown>;
            } catch {
              details = {};
            }
          }
          const q = (details.quantities || {}) as Record<string, number>;
          const specText = details.itemSummary || describeServiceDetails(b.service, details as ServiceDetails);
          const inProg = computeBookingSideProgress(b, payments, 'in');
          const outProg = computeBookingSideProgress(b, payments, 'out');
          const roomTypesText =
            details.multiRoomType ||
            (Array.isArray(details.roomTypes) ? details.roomTypes.join(', ') : '') ||
            (Array.isArray(details.hotelRoomItems) ? details.hotelRoomItems.map((r) => r.roomType).join(', ') : '');
          return [
            safeSpreadsheetString(b.reference),
            safeSpreadsheetString(b.service),
            safeSpreadsheetString(b.description),
            safeSpreadsheetString(specText),
            safeSpreadsheetString(b.clientId ? partyById.get(b.clientId) || '' : ''),
            safeSpreadsheetString(b.vendorId ? partyById.get(b.vendorId) || '' : ''),
            b.invoiceDate,
            details.startDate || '',
            details.endDate || '',
            safeSpreadsheetString(details.startEta || ''),
            safeSpreadsheetString(details.endEtd || ''),
            (b.clientCurrency || b.currency || 'SAR').toUpperCase(),
            Number(b.sell || 0),
            (b.vendorCurrency || b.currency || 'SAR').toUpperCase(),
            Number(b.hpp || 0),
            resolveBookingOriginRate(b, 'in'),
            safeSpreadsheetString(b.status),
            safeSpreadsheetString(details.packageName || ''),
            safeSpreadsheetString(details.hotelCity || ''),
            safeSpreadsheetString(details.hotelName || ''),
            safeSpreadsheetString(roomTypesText),
            safeSpreadsheetString(details.airline || ''),
            safeSpreadsheetString(details.route || details.armadaRoute || ''),
            safeSpreadsheetString(details.vehicleType || ''),
            safeSpreadsheetString(details.visaProduct || ''),
            q.pax || details.paxTotal || '',
            q.rooms || '',
            q.nights || '',
            q.units || '',
            q.days || details.daysTotal || '',
            Number(details.sellRate || 0) || '',
            Number(details.costRate || 0) || '',
            Array.isArray(details.hotelRoomItems) && details.hotelRoomItems.length > 0
              ? safeSpreadsheetString(JSON.stringify(details.hotelRoomItems))
              : '',
            Array.isArray(details.laComponents) && details.laComponents.length > 0
              ? safeSpreadsheetString(JSON.stringify(details.laComponents))
              : '',
            safeSpreadsheetString(details.notes || ''),
            inProg.paidOriginal,
            outProg.paidOriginal,
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
          ];
        });

  if (format === 'csv') {
    const csvEscape = (v: unknown) => {
      const s = safeSpreadsheetString(v);
      if (/[",\r\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [
      bookingHeaders.map(csvEscape).join(','),
      ...bookingRows.map((row) => row.map(csvEscape).join(',')),
    ];
    return {
      buffer: Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8'),
      mimeType: 'text/csv; charset=utf-8',
      filename: `TAMIMA-Master-Booking-${mode}-${todayStr}.csv`,
    };
  }

  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TAMIMA Business Operations';
  wb.created = new Date();

  const styleHeader = (row: import('exceljs').Row) => {
    row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F3A' } };
    row.alignment = { vertical: 'middle', horizontal: 'left' };
    row.height = 24;
  };

  // Sheet 1: Master_Bookings
  const wsBookings = wb.addWorksheet('Master_Bookings', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const bhRow = wsBookings.addRow(bookingHeaders);
  styleHeader(bhRow);
  for (const r of bookingRows) wsBookings.addRow(r);
  wsBookings.columns.forEach((col, i) => {
    col.width = i === 2 ? 30 : i === 3 ? 42 : i === 32 || i === 33 ? 28 : 18;
  });

  // Sheet 2: Payment_History
  const paymentHeaders = [
    'Payment_Number',
    'Booking_Reference',
    'Direction',
    'Transaction_Date',
    'Party_Name',
    'Currency',
    'Amount',
    'Actual_Rate',
    'Base_Amount_IDR',
    'Origin_Currency',
    'Origin_Rate',
    'Origin_Amount',
    'Account_Name',
    'Source_Account',
    'Destination_Account',
    'Admin_Fee',
    'Admin_Fee_Currency',
    'Admin_Fee_Base_IDR',
    'Method',
    'Termin',
    'Approval_Status',
    'Description',
    'Notes',
  ];
  const wsPayments = wb.addWorksheet('Payment_History', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const phRow = wsPayments.addRow(paymentHeaders);
  styleHeader(phRow);

  if (mode === 'template') {
    wsPayments.addRow([
      '',
      'BK-NEW-001',
      'in',
      todayStr,
      sampleClient,
      'IDR',
      54000000,
      1,
      54000000,
      'SAR',
      4500,
      12000,
      sampleAccount,
      `Bank ${sampleClient}`,
      sampleAccount,
      25000,
      'IDR',
      25000,
      'Bank Transfer',
      2,
      'APPROVED',
      'Pelunasan Termin 2 (IDR ke SAR)',
      'Contoh history pembayaran baru lintas mata uang',
    ]);
  } else {
    let totalPayOutAdminFeeIdr = 0;
    for (const p of payments) {
      if (isPaymentVoidedOrReversal(p)) continue;
      const isPayIn = String(p.direction || '').toLowerCase() === 'in';
      const mainAccName = accountById.get(p.accountId) || '';
      const srcName = p.sourceAccountName || (p.direction === 'out' ? mainAccName : partyById.get(p.partyId) || '');
      const dstName = p.destinationAccountName || (p.direction === 'in' ? mainAccName : partyById.get(p.partyId) || '');
      const rowAdminFee = isPayIn ? 0 : Number(p.adminFee || 0);
      const rowAdminBaseIdr = isPayIn ? 0 : computePaymentAdminFeeBaseIdr(p);
      const standaloneAdminBase = !isPayIn && isRemittanceAdminFeePayment(p) ? Number(p.baseAmount || 0) : 0;
      totalPayOutAdminFeeIdr += rowAdminBaseIdr + standaloneAdminBase;
      wsPayments.addRow([
        safeSpreadsheetString(p.number),
        safeSpreadsheetString(p.bookingId ? bookingById.get(p.bookingId) || '' : ''),
        p.direction,
        p.transactionDate,
        safeSpreadsheetString(partyById.get(p.partyId) || ''),
        p.currency,
        Number(p.amount || 0),
        Number(p.actualRate || 1),
        Number(p.baseAmount || 0),
        p.originCurrency || p.currency,
        Number(p.originRate || p.actualRate || 1),
        Number(p.originAmount || p.amount || 0),
        safeSpreadsheetString(mainAccName),
        safeSpreadsheetString(srcName),
        safeSpreadsheetString(dstName),
        rowAdminFee,
        isPayIn ? 'IDR' : p.adminFeeCurrency || 'IDR',
        rowAdminBaseIdr,
        safeSpreadsheetString(p.method),
        p.termin ?? '',
        p.approvalStatus,
        safeSpreadsheetString(p.description),
        safeSpreadsheetString(p.notes || ''),
      ]);
    }
    const adminTotalRow = wsPayments.addRow([
      'TOTAL BIAYA ADMIN (IDR)',
      '',
      'out',
      todayStr,
      'Rekap Biaya Admin Pay Out',
      'IDR',
      totalPayOutAdminFeeIdr,
      1,
      totalPayOutAdminFeeIdr,
      'IDR',
      1,
      totalPayOutAdminFeeIdr,
      '',
      '',
      '',
      totalPayOutAdminFeeIdr,
      'IDR',
      totalPayOutAdminFeeIdr,
      '',
      '',
      'SUMMARY',
      'Total seluruh Biaya Admin transaksi Pay Out (Pay In dihitung penuh tanpa potongan admin)',
      '',
    ]);
    adminTotalRow.font = { bold: true, size: 10 };
  }
  wsPayments.columns.forEach((col, idx) => {
    col.width = idx === 21 || idx === 22 ? 32 : 18;
  });

  // Sheet 3: Referensi_Sistem
  const wsRef = wb.addWorksheet('Referensi_Sistem');
  const refHeader = wsRef.addRow(['Kategori', 'Kode', 'Nama_Lengkap', 'Mata_Uang / Info']);
  styleHeader(refHeader);
  const totalWorkbookAdminFeeIdr =
    mode === 'template'
      ? 0
      : payments.reduce((sum, p) => {
          if (isPaymentVoidedOrReversal(p) || String(p.direction || '').toLowerCase() !== 'out') return sum;
          return sum + computePaymentAdminFeeBaseIdr(p) + (isRemittanceAdminFeePayment(p) ? Number(p.baseAmount || 0) : 0);
        }, 0);
  wsRef.addRow(['ATURAN IMPORT', 'APPEND-ONLY', 'Data booking & payment eksisting TIDAK diubah', 'Hanya baris booking baru & payment baru yang dimasukkan']);
  wsRef.addRow(['ATURAN SPESIFIKASI', 'RINCIAN ITEM', 'Spesifikasi layanan (hotel/kamar/qty/rute/maskapai) dicatat di Rincian_Item_Layanan & kolom spec -> serviceDetails', 'Kolom Description khusus untuk deskripsi order']);
  wsRef.addRow(['ATURAN TENOR', 'REALISASI AKTUAL', 'Skema Tenor & Realisasi Kas mengikuti pembayaran aktual & kurs berlaku', 'Tidak menggunakan persentase wajib bayar']);
  wsRef.addRow(['ATURAN REPORT', 'AUTO-REKONSILIASI', 'Kurs aktual, base IDR, termin, dan pembulatan disesuaikan otomatis', 'Dijamin 0 selisih kas & report akhir cocok']);
  if (mode !== 'template') {
    wsRef.addRow([
      'REKAP BIAYA ADMIN',
      'TOTAL_ADMIN_FEE_IDR',
      'Total Biaya Admin Pay Out (IDR)',
      `IDR ${Math.round(totalWorkbookAdminFeeIdr).toLocaleString('id-ID')}`,
    ]);
  }
  for (const p of parties) {
    wsRef.addRow([
      p.kind === 'client' ? 'CLIENT / AGEN' : 'VENDOR',
      safeSpreadsheetString(p.code),
      safeSpreadsheetString(p.name),
      p.preferredCurrency || 'SAR',
    ]);
  }
  for (const a of accounts.filter((x) => x.type === 'ASSET')) {
    wsRef.addRow(['AKUN KAS/BANK', safeSpreadsheetString(a.code), safeSpreadsheetString(a.name), a.currency]);
  }
  for (const svc of SERVICE_KEYS) {
    wsRef.addRow(['LAYANAN VALID', svc, svc, 'SAR / USD / IDR']);
  }
  wsRef.columns.forEach((col) => {
    col.width = 28;
  });

  const outBuf = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    buffer: outBuf,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `TAMIMA-Master-Booking-${mode}-${todayStr}.xlsx`,
  };
}

/**
 * Generates a formula-safe CSV audit report from a scanned MasterImportPlan.
 */
export function buildMasterScanAuditCsv(plan: MasterImportPlan, sourceFileName = 'master-upload'): string {
  const esc = (v: unknown) => {
    const s = safeSpreadsheetString(v);
    if (/[",\r\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines: string[] = [];
  lines.push(['RINGKASAN HASIL SCAN MASTER BOOKING', sourceFileName, new Date().toISOString().slice(0, 10)].map(esc).join(','));
  lines.push(
    [
      'Booking Baru',
      plan.summary.newBookingsCount,
      'Booking Eksisting Dilewati',
      plan.summary.skippedExistingBookingsCount,
      'Payment Baru',
      plan.summary.newPaymentsCount,
      'Payment Dilewati',
      plan.summary.skippedExistingPaymentsCount,
      'Penyesuaian Otomatis',
      plan.summary.adjustmentsCount,
      'Selisih Kas IDR',
      plan.reportReconciliation.cashEquationDiscrepancyIdr,
    ]
      .map(esc)
      .join(',')
  );
  lines.push('');
  lines.push(
    ['Tipe_Baris', 'Baris_Sumber', 'Referensi', 'Layanan_Atau_NoPay', 'Deskripsi_Order', 'Rincian_Item_Layanan', 'Arah', 'Tanggal', 'Mata_Uang', 'Nominal', 'Base_IDR', 'Status_Scan', 'Auto_Penyesuaian / Keterangan']
      .map(esc)
      .join(',')
  );

  for (const b of plan.bookingActions) {
    lines.push(
      [
        'BOOKING',
        b.rowNumber,
        b.reference,
        b.service,
        b.description,
        b.serviceSpecSummary || '',
        b.clientName,
        b.invoiceDate,
        b.clientCurrency,
        b.sell,
        '',
        b.action,
        b.reason || 'Siap ditambahkan (append-only)',
      ]
        .map(esc)
        .join(',')
    );
  }

  for (const p of plan.paymentActions) {
    lines.push(
      [
        'PAYMENT',
        p.rowNumber,
        p.bookingReference,
        p.paymentNumber,
        '',
        '',
        p.direction.toUpperCase(),
        p.transactionDate,
        p.currency,
        p.adjustedAmount,
        p.baseAmountIdr,
        p.action,
        [...p.adjustments, p.reason || ''].filter(Boolean).join(' | ') || 'Siap ditambahkan (append-only)',
      ]
        .map(esc)
        .join(',')
    );
  }

  return '\uFEFF' + lines.join('\r\n');
}
