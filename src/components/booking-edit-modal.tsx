"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  History,
  PencilLine,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import {
  addDays,
  computeBookingSideProgress,
  computeBookingAdjustments,
  computeDateTimeDuration,
  computeDurationDays,
  computeHotelRoomItems,
  computeLaComponents,
  computeLaSummaryItems,
  createDefaultLaSummaryItem,
  createOtherComponentItem,
  DEFAULT_FULL_GROUP,
  DEFAULT_CHARGE_SEAT,
  DEFAULT_HPP_VISA_ONLY,
  DEFAULT_VISA_PRODUCTS,
  extractBookingContactPerson,
  extractBookingEditLogs,
  extractBookingHcnResv,
  extractLaB2bLink,
  extractTimeFromEtaEtd,
  getDefaultManualRate,
  getServiceDisplayLabel,
  HOTEL_CITIES,
  HOTEL_PROPERTY_TYPES,
  HOTEL_ROOM_TYPES,
  HOTEL_ROOM_TYPE_LABELS,
  isLaSummaryMode,
  isPaymentVoidedOrReversal,
  isRemittanceAdminFeePayment,
  isServiceKey,
  LA_COMPONENT_TYPE_LABELS,
  normalizeBookingAdjustments,
  normalizeContactPersonName,
  normalizeContactPersonPhone,
  normalizeHcnResvNumber,
  normalizeTimeHHmm,
  resolveBookingSpecProfile,
  SERVICE_FORMULAS,
  SERVICE_KEYS,
  VILLA_MAX_PAX_PER_UNIT,
  visaArmadaPerPax,
  type BookingAdjustmentItem,
  type HotelPropertyType,
  type HotelRoomItem,
  type LaBookingMode,
  type LaComponentItem,
  type LaComponentType,
  type LaSummaryLineItem,
  TRIP_TYPE_OPTIONS,
  SEAT_CLASS_OPTIONS,
  normalizeTripType,
  normalizeSeatClass,
  type TripType,
  type SeatClass,
  type ServiceDetails,
  type ServiceKey,
} from "@/lib/calc";
import { getProductCapabilities } from "@/lib/product-components";
import { OtherComponentsEditor } from "@/components/other-components-editor";
import { TripRouteFields } from "@/components/trip-route-fields";
import { LaSummaryItemsEditor } from "@/components/la-summary-items-editor";
import { LaB2bLinkField, type LaB2bLinkFieldValue } from "@/components/la-b2b-link-field";
import BookingAdjustmentsEditor from "@/components/booking-adjustments-editor";
import {
  formatCurrency,
  parseServiceDetails,
  type Booking,
  type Party,
  type Payment,
} from "@/components/booking-helpers";

const money = (v: number | string | null | undefined, currency = "SAR") =>
  formatCurrency(v, currency);

const formatDmy = (d?: string | null) => {
  if (!d) return "—";
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
    return new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
  return d;
};

interface BookingEditModalProps {
  booking: Booking;
  bookingPayments: Payment[];
  parties: Party[];
  allBookings?: Booking[];
  visaProducts?: string[];
  hotelMaster?: Array<{ name: string; city: string; defaultDoubleSell?: number; defaultDoubleCost?: number }>;
  onClose: () => void;
  onCompleted: (message: string) => Promise<void> | void;
}

const EDITABLE_STATUSES = [
  "Confirmed",
  "Pending",
  "In progress",
  "Completed",
  "Expired",
  "Archived",
];

const QUICK_EDIT_NOTES = [
  "Koreksi jumlah item / kamar / pax",
  "Revisi harga jual satuan / HPP",
  "Perubahan hotel, rute, atau jadwal",
  "Salah pilih client / vendor / mata uang",
];

const KNOWN_PRESET_ROOM_TYPES: readonly string[] = [
  "Single Bed (1 pax)",
  "Quad",
  "Triple",
  "Double",
  "Quint (5 pax)",
  "Single",
  "Quint",
  "Extra Bed",
  "Bed",
];

export default function BookingEditModal({
  booking,
  bookingPayments,
  parties,
  allBookings = [],
  visaProducts,
  hotelMaster = [],
  onClose,
  onCompleted,
}: BookingEditModalProps) {
  const parsedDetails = useMemo(() => parseServiceDetails(booking), [booking]);
  const initialLaLink = useMemo(() => extractLaB2bLink(booking), [booking]);
  const [laB2bLink, setLaB2bLink] = useState<LaB2bLinkFieldValue>({
    enabled: initialLaLink.isPartOfLaB2b,
    parentBookingId: initialLaLink.parentBookingId ? String(initialLaLink.parentBookingId) : "",
    revenueMode: initialLaLink.revenueMode,
  });
  const specProfile = useMemo(
    () => resolveBookingSpecProfile(booking, parsedDetails),
    [booking, parsedDetails]
  );
  const previousLogs = useMemo(() => extractBookingEditLogs(booking), [booking]);

  const activePayments = useMemo(
    () =>
      (bookingPayments || []).filter(
        (p) => !isPaymentVoidedOrReversal(p) && !isRemittanceAdminFeePayment(p)
      ),
    [bookingPayments]
  );

  const initialService: ServiceKey = isServiceKey(booking.service)
    ? booking.service
    : "Hotel";

  const [service, setService] = useState<ServiceKey>(initialService);
  const [description, setDescription] = useState(
    specProfile.cleanOrderDescription || booking.description || ""
  );
  const [invoiceDate, setInvoiceDate] = useState(booking.invoiceDate || "");
  const [status, setStatus] = useState(
    EDITABLE_STATUSES.includes(booking.status) ? booking.status : "Confirmed"
  );
  const [clientId, setClientId] = useState(String(booking.clientId || ""));
  const [vendorId, setVendorId] = useState(String(booking.vendorId || ""));
  const [clientCurrency, setClientCurrency] = useState(
    (booking.clientCurrency || booking.currency || "SAR").toUpperCase()
  );
  const [vendorCurrency, setVendorCurrency] = useState(
    (booking.vendorCurrency || booking.currency || "SAR").toUpperCase()
  );

  const initialDurationDays = Math.max(
    1,
    Number(
      specProfile.quantities?.nights ??
        specProfile.quantities?.days ??
        parsedDetails?.quantities?.nights ??
        parsedDetails?.quantities?.days ??
        computeDurationDays(parsedDetails?.startDate || booking.invoiceDate, parsedDetails?.endDate, 1)
    ) || 1
  );
  const initialStartDate = parsedDetails?.startDate || booking.invoiceDate || "";
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(
    parsedDetails?.endDate || (initialStartDate ? addDays(initialStartDate, initialDurationDays) : "")
  );
  const [startTime, setStartTime] = useState(
    normalizeTimeHHmm(parsedDetails?.startTime) || extractTimeFromEtaEtd(parsedDetails?.startEta) || "14:00"
  );
  const [endTime, setEndTime] = useState(
    normalizeTimeHHmm(parsedDetails?.endTime) || extractTimeFromEtaEtd(parsedDetails?.endEtd) || "12:00"
  );
  const [startEta, setStartEta] = useState(parsedDetails?.startEta || "");
  const [endEtd, setEndEtd] = useState(parsedDetails?.endEtd || "");
  const [notes, setNotes] = useState(specProfile.notes || parsedDetails?.notes || "");
  const [adjustments, setAdjustments] = useState<BookingAdjustmentItem[]>(() =>
    normalizeBookingAdjustments(parsedDetails?.adjustments)
  );
  const [hcnResvNumber, setHcnResvNumber] = useState(() =>
    extractBookingHcnResv(booking, parsedDetails)
  );
  const initialContactPerson = useMemo(
    () => extractBookingContactPerson(booking, parsedDetails),
    [booking, parsedDetails]
  );
  const [contactPersonName, setContactPersonName] = useState(initialContactPerson.name);
  const [contactPersonPhone, setContactPersonPhone] = useState(initialContactPerson.phone);

  const [manualExchangeRate, setManualExchangeRate] = useState<string>(
    String(
      Number(parsedDetails?.initialContractRate) ||
        Number(parsedDetails?.manualExchangeRate) ||
        getDefaultManualRate(booking.clientCurrency || booking.currency || "SAR")
    )
  );
  const [vendorExchangeRate, setVendorExchangeRate] = useState<string>(
    String(
      Number(parsedDetails?.initialVendorExchangeRate) ||
        Number(parsedDetails?.vendorExchangeRate) ||
        getDefaultManualRate(booking.vendorCurrency || booking.currency || "SAR")
    )
  );

  // Quantities & unit rates
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const q: Record<string, number> = {};
    const fields = SERVICE_FORMULAS[initialService].quantityFields;
    for (const f of fields) {
      q[f.key] =
        specProfile.quantities[f.key] ??
        parsedDetails?.quantities?.[f.key] ??
        f.min;
    }
    return q;
  });
  const [sellRate, setSellRate] = useState<number>(
    specProfile.unitSellRate || parsedDetails?.sellRate || Number(booking.sell) || 0
  );
  const [costRate, setCostRate] = useState<number>(
    specProfile.unitCostRate || parsedDetails?.costRate || Number(booking.hpp) || 0
  );

  // Hotel / Villa specific
  const initialHotelCity = (specProfile.hotelCity || parsedDetails?.hotelCity || "Makkah").trim();
  const initialCityIsPreset = HOTEL_CITIES.includes(
    initialHotelCity as (typeof HOTEL_CITIES)[number]
  );

  const [hotelPropertyType, setHotelPropertyType] = useState<HotelPropertyType>(
    specProfile.hotelPropertyType ||
      parsedDetails?.hotelPropertyType ||
      (specProfile.hotelRoomItems?.some((r) => r.roomType === "Unit") ? "Villa" : "Hotel Room")
  );
  const [hotelName, setHotelName] = useState(specProfile.hotelName || parsedDetails?.hotelName || "");
  const [isCustomCity, setIsCustomCity] = useState<boolean>(
    Boolean(initialHotelCity) && !initialCityIsPreset
  );
  const [hotelCity, setHotelCity] = useState(initialCityIsPreset ? initialHotelCity : "Makkah");
  const [customCity, setCustomCity] = useState(initialCityIsPreset ? "" : initialHotelCity);
  const [hotelRoomItems, setHotelRoomItems] = useState<HotelRoomItem[]>(() => {
    if (specProfile.hotelRoomItems && specProfile.hotelRoomItems.length > 0) {
      return specProfile.hotelRoomItems.map((r) => ({ ...r }));
    }
    return [];
  });
  const [villaUnits, setVillaUnits] = useState<number>(() => {
    const raw =
      specProfile.hotelRoomItems?.find((r) => r.roomType === "Unit")?.rooms ||
      parsedDetails?.hotelRoomItems?.[0]?.rooms ||
      specProfile.quantities?.rooms ||
      parsedDetails?.quantities?.rooms ||
      1;
    return Math.max(1, Number(raw) || 1);
  });
  const [villaPax, setVillaPax] = useState<string>(() => {
    const raw = Number(parsedDetails?.villaPax ?? specProfile.villaPax ?? 0);
    return raw > 0 ? String(raw) : "";
  });
  const [villaSellRate, setVillaSellRate] = useState<number>(() =>
    Number(
      specProfile.hotelRoomItems?.find((r) => r.roomType === "Unit")?.sellRate ??
        specProfile.unitSellRate ??
        parsedDetails?.sellRate ??
        0
    )
  );
  const [villaCostRate, setVillaCostRate] = useState<number>(() =>
    Number(
      specProfile.hotelRoomItems?.find((r) => r.roomType === "Unit")?.costRate ??
        specProfile.unitCostRate ??
        parsedDetails?.costRate ??
        0
    )
  );

  // Visa specific
  const [visaProduct, setVisaProduct] = useState(
    specProfile.visaProduct || parsedDetails?.visaProduct || (visaProducts?.[0] || "Visa Group")
  );
  const [fullGroup, setFullGroup] = useState<number>(
    specProfile.fullGroup || parsedDetails?.fullGroup || DEFAULT_FULL_GROUP
  );
  const [chargeSeat, setChargeSeat] = useState<number>(
    specProfile.chargeSeat ?? parsedDetails?.chargeSeat ?? DEFAULT_CHARGE_SEAT
  );
  const [hppVisaOnly, setHppVisaOnly] = useState<number>(
    specProfile.hppVisaOnly ?? parsedDetails?.hppVisaOnly ?? DEFAULT_HPP_VISA_ONLY
  );

  // Ticket / Haramain / Vehicle / LA
  const [airline, setAirline] = useState(specProfile.airline || parsedDetails?.airline || "");
  const [route, setRoute] = useState(specProfile.route || parsedDetails?.route || "");
  const [vehicleType, setVehicleType] = useState(
    specProfile.vehicleType || parsedDetails?.vehicleType || ""
  );
  const [armadaRoute, setArmadaRoute] = useState(
    specProfile.armadaRoute || parsedDetails?.armadaRoute || ""
  );
  const [tripType, setTripType] = useState<TripType | "">(
    () => normalizeTripType(specProfile.tripType || parsedDetails?.tripType) || ""
  );
  const [seatClass, setSeatClass] = useState<SeatClass | "">(
    () => normalizeSeatClass(specProfile.seatClass || parsedDetails?.seatClass) || ""
  );
  const [packageName, setPackageName] = useState(
    specProfile.packageName || parsedDetails?.packageName || ""
  );
  const [laComponents, setLaComponents] = useState<LaComponentItem[]>(() =>
    Array.isArray(parsedDetails?.laComponents)
      ? parsedDetails.laComponents.map((c) => ({ ...c }))
      : []
  );
  const [laMode, setLaMode] = useState<LaBookingMode>(() =>
    isLaSummaryMode(parsedDetails, booking.service) ? "SUMMARY" : "COMPONENTS"
  );
  const [laSummaryItems, setLaSummaryItems] = useState<LaSummaryLineItem[]>(() =>
    Array.isArray(parsedDetails?.laSummaryItems) && parsedDetails.laSummaryItems.length > 0
      ? parsedDetails.laSummaryItems.map((it) => ({ ...it }))
      : [
          createDefaultLaSummaryItem({
            productName: parsedDetails?.packageName || booking.description || "",
            checkIn: parsedDetails?.startDate || booking.invoiceDate || "",
            checkOut: parsedDetails?.endDate || "",
            duration: Math.max(1, Number(parsedDetails?.quantities?.days || parsedDetails?.daysTotal) || 1),
          }),
        ]
  );

  // Mandatory edit note
  const [editNote, setEditNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [showOldLogs, setShowOldLogs] = useState(false);

  const clients = useMemo(() => parties.filter((p) => p.kind === "client"), [parties]);
  const vendors = useMemo(() => parties.filter((p) => p.kind === "vendor"), [parties]);
  const visaOptions = useMemo(() => {
    const base = visaProducts && visaProducts.length > 0 ? visaProducts : DEFAULT_VISA_PRODUCTS;
    return visaProduct && !base.includes(visaProduct) ? [visaProduct, ...base] : base;
  }, [visaProducts, visaProduct]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const dateTimeDurationMeta = useMemo(
    () =>
      computeDateTimeDuration({
        startDate,
        endDate,
        startTime,
        endTime,
        fallbackDays: Math.max(1, Number(quantities.nights ?? quantities.days) || 1),
      }),
    [startDate, endDate, startTime, endTime, quantities.nights, quantities.days]
  );

  const handleDateTimeRangeChange = (
    nextStart: string,
    nextEnd: string,
    nextStartTime = startTime,
    nextEndTime = endTime
  ) => {
    const safeStart = nextStart;
    const clampedEnd = safeStart && nextEnd && nextEnd < safeStart ? safeStart : nextEnd;
    setStartDate(safeStart);
    setEndDate(clampedEnd);
    setStartTime(nextStartTime);
    setEndTime(nextEndTime);
    if (safeStart && clampedEnd) {
      const dur = computeDateTimeDuration({
        startDate: safeStart,
        endDate: clampedEnd,
        startTime: nextStartTime,
        endTime: nextEndTime,
        fallbackDays: 1,
      });
      if (service === "Hotel") {
        setQuantities((q) => ({ ...q, nights: dur.days }));
        setHotelRoomItems((prev) => prev.map((r) => ({ ...r, nights: dur.days })));
      } else if (SERVICE_FORMULAS[service].quantityFields.some((f) => f.key === "days")) {
        setQuantities((q) => ({ ...q, days: dur.days }));
      }
    }
  };

  const handleServiceChange = (nextSvc: ServiceKey) => {
    setService(nextSvc);
    const nextFields = SERVICE_FORMULAS[nextSvc].quantityFields;
    const syncedDuration = computeDurationDays(startDate, endDate, 1);
    const nextQ: Record<string, number> = {};
    for (const f of nextFields) {
      if (f.key === "days" || f.key === "nights") {
        nextQ[f.key] = quantities[f.key] ?? syncedDuration;
      } else {
        nextQ[f.key] = quantities[f.key] ?? f.min;
      }
    }
    setQuantities(nextQ);
  };

  const maxVillaPaxAllowed = Math.max(1, Number(villaUnits) || 1) * VILLA_MAX_PAX_PER_UNIT;
  const villaPaxNum = villaPax.trim() ? Math.floor(Number(villaPax) || 0) : 0;
  const villaPaxInvalid =
    service === "Hotel" &&
    hotelPropertyType === "Villa" &&
    villaPax.trim() !== "" &&
    (!Number.isFinite(Number(villaPax)) || villaPaxNum < 1 || villaPaxNum > maxVillaPaxAllowed);

  // Live calculations mirroring backend
  const previewCalc = useMemo(() => {
    const formula = SERVICE_FORMULAS[service];
    let { sell, hpp } = formula.compute(quantities, Number(sellRate) || 0, Number(costRate) || 0);
    let effectiveCostRate = Number(costRate) || 0;
    let effectiveSellRate = Number(sellRate) || 0;
    let effectiveRooms = quantities.rooms || 1;

    if (service === "Hotel" && hotelPropertyType === "Villa") {
      const nights = Math.max(1, Number(quantities.nights) || 1);
      const units = Math.max(1, Number(villaUnits) || 1);
      effectiveRooms = units;
      effectiveSellRate = Math.max(0, Number(villaSellRate) || 0);
      effectiveCostRate = Math.max(0, Number(villaCostRate) || 0);
      sell = Math.round(units * nights * effectiveSellRate * 100) / 100;
      hpp = Math.round(units * nights * effectiveCostRate * 100) / 100;
    } else if (service === "Hotel" && hotelRoomItems.length > 0) {
      const nights = Math.max(1, Number(quantities.nights) || 1);
      const res = computeHotelRoomItems(hotelRoomItems, nights);
      sell = res.sell;
      hpp = res.hpp;
      effectiveRooms = res.totalRooms || 1;
      const roomNights = hotelRoomItems.reduce(
        (s, r) => s + (Number(r.rooms) || 0) * (Number(r.nights) || nights),
        0
      );
      if (roomNights > 0) {
        effectiveSellRate = Math.round((sell / roomNights) * 100) / 100;
        effectiveCostRate = Math.round((hpp / roomNights) * 100) / 100;
      }
    } else if (service === "Visa" && visaProduct === "Visa + Armada") {
      const pax = Math.max(1, Number(quantities.pax) || 1);
      const fg = Math.max(pax, Number(fullGroup) || pax);
      effectiveCostRate = Math.round(visaArmadaPerPax(fg, pax, Number(chargeSeat) || 0, Number(hppVisaOnly) || 0) * 100) / 100;
      hpp = Math.round(pax * effectiveCostRate * 100) / 100;
    } else if (service === "LA B2B" && laMode === "SUMMARY" && laSummaryItems.length > 0) {
      const pax = Math.max(1, Number(quantities.pax) || 1);
      const res = computeLaSummaryItems(laSummaryItems.map((it) => ({ ...it })), pax);
      sell = res.totalSell;
      hpp = res.totalHpp;
      effectiveSellRate = res.sellPerPax;
      effectiveCostRate = res.hppPerPax;
    } else if ((service === "LA B2B" || service === "LA / City Tour") && laComponents.length > 0) {
      const pax = Math.max(1, Number(quantities.pax) || 1);
      const res = computeLaComponents(laComponents, pax);
      sell = res.totalSell;
      hpp = res.totalHpp;
      effectiveSellRate = res.sellPerPax;
      effectiveCostRate = res.hppPerPax;
    }

    const adj = computeBookingAdjustments(adjustments);
    const finalSell = Math.round((sell + adj.netSell) * 100) / 100;
    const finalHpp = Math.round((hpp + adj.netHpp) * 100) / 100;
    return {
      sell: finalSell,
      hpp: finalHpp,
      baseSell: sell,
      baseHpp: hpp,
      adjNetSell: adj.netSell,
      adjNetHpp: adj.netHpp,
      effectiveSellRate,
      effectiveCostRate,
      effectiveRooms,
    };
  }, [service, quantities, sellRate, costRate, hotelPropertyType, hotelRoomItems, villaUnits, villaSellRate, villaCostRate, visaProduct, fullGroup, chargeSeat, hppVisaOnly, laMode, laSummaryItems, laComponents, adjustments]);

  const paidInProgress = useMemo(
    () =>
      computeBookingSideProgress(
        {
          ...booking,
          clientCurrency,
          vendorCurrency,
          sell: previewCalc.sell,
          hpp: previewCalc.hpp,
        },
        activePayments,
        "in"
      ),
    [booking, clientCurrency, vendorCurrency, previewCalc.sell, previewCalc.hpp, activePayments]
  );

  const paidOutProgress = useMemo(
    () =>
      computeBookingSideProgress(
        {
          ...booking,
          clientCurrency,
          vendorCurrency,
          sell: previewCalc.sell,
          hpp: previewCalc.hpp,
        },
        activePayments,
        "out"
      ),
    [booking, clientCurrency, vendorCurrency, previewCalc.sell, previewCalc.hpp, activePayments]
  );

  const hasOverPaidIn = paidInProgress.paidOriginal > previewCalc.sell + 0.05;
  const hasOverPaidOut = paidOutProgress.paidOriginal > previewCalc.hpp + 0.05;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!description.trim()) {
      setError("Deskripsi order booking wajib diisi.");
      return;
    }
    if (!editNote.trim()) {
      setError("Catatan alasan perubahan (Edit Log Note) wajib diisi.");
      return;
    }
    const isRevenueIncludedInLaB2b =
      service !== "LA B2B" && laB2bLink.enabled && laB2bLink.revenueMode === "INCLUDED_IN_PARENT";
    if (service !== "LA B2B" && laB2bLink.enabled && !laB2bLink.parentBookingId) {
      setError("Pilih booking induk LA B2B terlebih dahulu untuk mengaktifkan integrasi.");
      return;
    }
    if (previewCalc.sell < 0) {
      setError("Total nilai jual (Sell) tidak boleh negatif.");
      return;
    }
    if (!isRevenueIncludedInLaB2b && previewCalc.sell <= 0) {
      setError("Total nilai jual (Sell) harus lebih besar dari 0.");
      return;
    }
    if (hasOverPaidIn) {
      setError(
        `Total jual baru (${clientCurrency} ${previewCalc.sell.toLocaleString("en-US")}) lebih kecil dari pembayaran masuk aktif (${clientCurrency} ${paidInProgress.paidOriginal.toLocaleString("en-US")}).`
      );
      return;
    }
    if (hasOverPaidOut) {
      setError(
        `Total HPP baru (${vendorCurrency} ${previewCalc.hpp.toLocaleString("en-US")}) lebih kecil dari pembayaran vendor aktif (${vendorCurrency} ${paidOutProgress.paidOriginal.toLocaleString("en-US")}).`
      );
      return;
    }

    const cleanQuantities = { ...quantities };
    if (service === "Hotel") {
      const effectiveCity = isCustomCity ? customCity.trim() : hotelCity;
      if (!effectiveCity) {
        setError("Kota Hotel / Villa wajib diisi jika memilih Kota Lainnya.");
        return;
      }
      if (hotelPropertyType === "Villa") {
        if (villaPaxInvalid) {
          setError(
            `Kapasitas pax Villa melebihi batas: maksimal ${VILLA_MAX_PAX_PER_UNIT} pax per unit (${maxVillaPaxAllowed} pax untuk ${villaUnits} unit).`
          );
          return;
        }
        cleanQuantities.rooms = Math.max(1, Number(villaUnits) || 1);
      } else if (hotelRoomItems.length > 0) {
        cleanQuantities.rooms = previewCalc.effectiveRooms;
      }
    }

    const payload: Record<string, unknown> = {
      service,
      description: description.trim(),
      invoiceDate,
      status,
      clientId: Number(clientId),
      vendorId: Number(vendorId),
      clientCurrency,
      vendorCurrency,
      startDate,
      endDate,
      startTime: normalizeTimeHHmm(startTime),
      endTime: normalizeTimeHHmm(endTime),
      startEta: startEta.trim() || normalizeTimeHHmm(startTime),
      endEtd: endEtd.trim() || normalizeTimeHHmm(endTime),
      notes: notes.trim(),
      hcnResvNumber: normalizeHcnResvNumber(hcnResvNumber),
      contactPersonName: normalizeContactPersonName(contactPersonName),
      contactPersonPhone: normalizeContactPersonPhone(contactPersonPhone),
      manualExchangeRate:
        clientCurrency === "IDR" ? 1 : Number(manualExchangeRate) || getDefaultManualRate(clientCurrency),
      vendorExchangeRate:
        vendorCurrency === "IDR" ? 1 : Number(vendorExchangeRate) || getDefaultManualRate(vendorCurrency),
      quantities: cleanQuantities,
      sellRate: previewCalc.effectiveSellRate,
      costRate: previewCalc.effectiveCostRate,
      adjustments: adjustments.filter((a) => a.description.trim() || (Number(a.unitPrice) || 0) > 0),
      editNote: editNote.trim(),
      ...(service !== "LA B2B"
        ? {
            isPartOfLaB2b: laB2bLink.enabled,
            laB2bParentBookingId: laB2bLink.enabled ? Number(laB2bLink.parentBookingId) : undefined,
            laB2bRevenueMode: laB2bLink.revenueMode,
          }
        : { isPartOfLaB2b: false }),
    };

    if (service === "Hotel") {
      const effectiveCity = isCustomCity ? customCity.trim() : hotelCity;
      const nights = Math.max(1, Number(quantities.nights) || 1);
      payload.hotelPropertyType = hotelPropertyType;
      payload.hotelName = hotelName.trim();
      payload.hotelCity = effectiveCity;
      if (hotelPropertyType === "Villa") {
        const units = Math.max(1, Number(villaUnits) || 1);
        if (villaPaxNum > 0) payload.villaPax = villaPaxNum;
        payload.hotelRoomItems = [
          {
            roomType: "Unit",
            rooms: units,
            nights,
            sellRate: Math.max(0, Number(villaSellRate) || 0),
            costRate: Math.max(0, Number(villaCostRate) || 0),
          },
        ];
      } else if (hotelRoomItems.length > 0) {
        payload.hotelRoomItems = hotelRoomItems.map((r) => ({
          ...r,
          roomType: (r.roomType || "").trim() || "Suites",
          nights: r.nights || nights,
        }));
      } else {
        payload.hotelRoomItems = [];
      }
    } else if (service === "Visa") {
      payload.visaProduct = visaProduct;
      if (visaProduct === "Visa + Armada") {
        payload.fullGroup = Number(fullGroup);
        payload.chargeSeat = Number(chargeSeat);
        payload.hppVisaOnly = Number(hppVisaOnly);
        payload.recalculateVisaArmada = true;
      }
    } else if (service === "Ticket") {
      payload.airline = airline.trim();
      payload.route = route.trim();
      payload.tripType = tripType || null;
      payload.seatClass = seatClass || null;
    } else if (service === "Haramain") {
      payload.route = route.trim();
      payload.tripType = tripType || null;
      payload.seatClass = seatClass || null;
    } else if (service === "Vehicle") {
      payload.vehicleType = vehicleType.trim();
      payload.armadaRoute = armadaRoute.trim();
      payload.tripType = tripType || null;
      payload.seatClass = seatClass || null;
    } else if (service === "LA / City Tour") {
      payload.packageName = packageName.trim();
      payload.laComponents = laComponents;
    } else if (service === "LA B2B") {
      payload.packageName = packageName.trim();
      if (laMode === "SUMMARY") {
        if (laSummaryItems.length === 0) {
          setError("Tambahkan minimal 1 item produk pada booking LA B2B tanpa rincian.");
          return;
        }
        for (const it of laSummaryItems) {
          if (!it.productName.trim()) {
            setError("Setiap item LA B2B wajib memiliki nama Item Produk.");
            return;
          }
          if (!Number.isFinite(Number(it.quantity)) || Number(it.quantity) <= 0) {
            setError(`Qty untuk "${it.productName.trim()}" harus lebih besar dari 0.`);
            return;
          }
          if (it.checkIn && it.checkOut && it.checkOut < it.checkIn) {
            setError(`Tanggal Check Out untuk "${it.productName.trim()}" tidak boleh lebih awal dari Check in.`);
            return;
          }
        }
        payload.laMode = "SUMMARY";
        payload.hideComponentBreakdown = true;
        payload.laSummaryItems = laSummaryItems;
      } else {
        payload.laMode = "COMPONENTS";
        payload.hideComponentBreakdown = false;
        if (laComponents.length > 0) {
          payload.laComponents = laComponents;
        }
      }
    }

    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/bookings/${booking.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Gagal memperbarui data booking.");
        return;
      }
      const syncedCount = Number(json.syncedDocumentsCount || 0);
      const syncMsg =
        syncedCount > 0
          ? ` & ${syncedCount} dokumen resmi (Invoice/CL/Kwitansi) otomatis tersinkronisasi.`
          : ".";
      await onCompleted(
        `Perubahan item booking ${booking.reference} tersimpan beserta Edit Log${syncMsg}`
      );
    } catch {
      setError("Koneksi ke server terputus saat menyimpan perubahan.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-2 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-4xl max-h-[90dvh] flex flex-col rounded-2xl border border-[#CBD2DF] bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-5 py-3.5 text-white shrink-0 border-b border-[#002B8F]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#FF5A00]/20 text-[#FFB98A] border border-[#FFB98A]/40">
              <PencilLine size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold tracking-tight truncate">
                Edit Item &amp; Data Booking — {booking.reference}
              </h3>
              <p className="text-[11px] text-white/80 truncate">
                Perubahan otomatis tercatat di Edit Log dan menyinkronkan kurs, tenor, laporan &amp; dokumen terkait.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white transition"
            aria-label="Tutup"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-6 bg-[#F4F4F4]">
          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 flex items-start gap-2">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Core Order Header */}
          <div className="rounded-xl border border-[#E2E6ED] bg-[#FFFFFF] p-4 sm:p-5 space-y-5 shadow-xs">
            <div className="text-[11px] font-black uppercase tracking-wider text-[#002B8F] border-b border-[#E2E6ED] pb-2">
              1. Informasi Umum Order &amp; Pihak Terkait
            </div>

            {/* Sub-group A: Identitas & Status Order */}
            <div className="space-y-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Identitas &amp; Status Order
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Jenis Layanan
                  </label>
                  <select
                    value={service}
                    onChange={(e) => handleServiceChange(e.target.value as ServiceKey)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                  >
                    {SERVICE_KEYS.map((sKey) => {
                      const disp = getServiceDisplayLabel(sKey);
                      const lbl = SERVICE_FORMULAS[sKey].label;
                      return (
                        <option key={sKey} value={sKey}>
                          {lbl === disp ? disp : `${lbl} (${disp})`}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Tanggal Invoice / Order
                  </label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Status Booking
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                  >
                    {EDITABLE_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Deskripsi Order (Judul Pemesanan)
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Contoh: Order Hotel Makkah Grup Awal Musim"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    HCN / RESV Number <span className="font-normal text-slate-400">(Opsional)</span>
                  </label>
                  <input
                    type="text"
                    value={hcnResvNumber}
                    onChange={(e) => setHcnResvNumber(e.target.value)}
                    placeholder="Kosong — isi HCN / RESV"
                    maxLength={120}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-semibold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-[#002B8F] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Sub-group B: Pihak Terkait & Kontak Voucher */}
            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Pihak Terkait &amp; Kontak Voucher
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Client / Agent Pemesan
                  </label>
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    required
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Vendor / Supplier
                  </label>
                  <select
                    value={vendorId}
                    onChange={(e) => setVendorId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    required
                  >
                    {vendors.map((v) => (
                      <option key={v.id} value={String(v.id)}>
                        {v.name} ({v.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Nama Contact Person Voucher <span className="font-normal text-slate-400">(Opsional)</span>
                  </label>
                  <input
                    type="text"
                    value={contactPersonName}
                    onChange={(e) => setContactPersonName(e.target.value)}
                    placeholder="cth: Ustadz Ahmad Fauzi / PIC Lapangan"
                    maxLength={120}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[#002B8F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    No. Telp / WA Contact Person <span className="font-normal text-slate-400">(Opsional)</span>
                  </label>
                  <input
                    type="text"
                    value={contactPersonPhone}
                    onChange={(e) => setContactPersonPhone(e.target.value)}
                    placeholder="cth: +62 812-3456-7890"
                    maxLength={80}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-semibold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-[#002B8F] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Sub-group C: Jadwal & Durasi */}
            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Jadwal &amp; Durasi Layanan
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {(() => {
                  const editCaps = getProductCapabilities(service);
                  const etaLabel =
                    editCaps.category === "hotel"
                      ? "Info Check-In"
                      : editCaps.category === "visa"
                        ? "Target Mulai"
                        : editCaps.category === "vehicle"
                          ? "Jam / Lokasi Pickup"
                          : editCaps.category === "haramain"
                            ? "Jam Berangkat"
                            : "ETA / Berangkat";
                  const etdLabel =
                    editCaps.category === "hotel"
                      ? "Info Check-Out"
                      : editCaps.category === "visa"
                        ? "Target Selesai"
                        : editCaps.category === "vehicle"
                          ? "Jam / Lokasi Dropoff"
                          : editCaps.category === "haramain"
                            ? "Jam Tiba"
                            : "ETD / Kembali";
                  const etaPlaceholder =
                    editCaps.category === "hotel"
                      ? "cth: 14:00"
                      : editCaps.category === "visa"
                        ? "cth: Estimasi 3-5 hari"
                        : editCaps.category === "vehicle"
                          ? "cth: 08:00 Bandara JED"
                          : editCaps.category === "haramain"
                            ? "cth: 10:30"
                            : "cth: 14:00 / CGK-JED";
                  const etdPlaceholder =
                    editCaps.category === "hotel"
                      ? "cth: 12:00"
                      : editCaps.category === "visa"
                        ? "cth: Selesai terbit"
                        : editCaps.category === "vehicle"
                          ? "cth: 18:00 Hotel Makkah"
                          : editCaps.category === "haramain"
                            ? "cth: 12:50"
                            : "cth: 12:00 / MED-CGK";
                  return (
                    <>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          {editCaps.dateStartLabel}
                        </label>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => handleDateTimeRangeChange(e.target.value, endDate)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Start Time</label>
                        <input
                          type="time"
                          value={startTime}
                          onChange={(e) => handleDateTimeRangeChange(startDate, endDate, e.target.value, endTime)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          {editCaps.dateEndLabel}
                        </label>
                        <input
                          type="date"
                          min={startDate || undefined}
                          value={endDate}
                          onChange={(e) => handleDateTimeRangeChange(startDate, e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">End Time</label>
                        <input
                          type="time"
                          value={endTime}
                          onChange={(e) => handleDateTimeRangeChange(startDate, endDate, startTime, e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">{etaLabel}</label>
                        <input
                          type="text"
                          value={startEta}
                          onChange={(e) => setStartEta(e.target.value)}
                          placeholder={etaPlaceholder}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">{etdLabel}</label>
                        <input
                          type="text"
                          value={endEtd}
                          onChange={(e) => setEndEtd(e.target.value)}
                          placeholder={etdPlaceholder}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </>
                  );
                })()}
              </div>
              <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-[11px] text-[#002B8F]">
                <span className="font-semibold">
                  Durasi Otomatis Date &amp; Time Picker:
                </span>
                <strong className="font-mono font-extrabold">
                  {dateTimeDurationMeta.label}
                </strong>
              </div>
            </div>
          </div>

          {/* Currency & Temporary Contract Rate */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 shadow-xs">
            <div className="text-[11px] font-black uppercase tracking-wider text-slate-600 border-b border-slate-100 pb-2">
              2. Mata Uang &amp; Kurs Kontrak Patokan Sementara
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="grid grid-cols-2 gap-2.5 rounded-lg bg-slate-50/70 p-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Mata Uang Jual (Client)</label>
                  <select
                    value={clientCurrency}
                    onChange={(e) => {
                      const nextCur = e.target.value;
                      setClientCurrency(nextCur);
                      setManualExchangeRate(String(getDefaultManualRate(nextCur)));
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="SAR">SAR</option>
                    <option value="USD">USD</option>
                    <option value="IDR">IDR</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Kurs Patokan Jual (IDR)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={1}
                    disabled={clientCurrency === "IDR"}
                    value={clientCurrency === "IDR" ? "1" : manualExchangeRate}
                    onChange={(e) => setManualExchangeRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 rounded-lg bg-slate-50/70 p-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Mata Uang HPP (Vendor)</label>
                  <select
                    value={vendorCurrency}
                    onChange={(e) => {
                      const nextCur = e.target.value;
                      setVendorCurrency(nextCur);
                      setVendorExchangeRate(String(getDefaultManualRate(nextCur)));
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="SAR">SAR</option>
                    <option value="USD">USD</option>
                    <option value="IDR">IDR</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Kurs Patokan Vendor (IDR)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={1}
                    disabled={vendorCurrency === "IDR"}
                    value={vendorCurrency === "IDR" ? "1" : vendorExchangeRate}
                    onChange={(e) => setVendorExchangeRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Item Specification & Pricing */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                3. Rincian Item Layanan &amp; Harga ({service})
              </span>
              {service === "Hotel" && hotelPropertyType === "Hotel Room" && (
                <button
                  type="button"
                  onClick={() => {
                    const nights = Math.max(1, Number(quantities.nights) || 1);
                    setHotelRoomItems((prev) => [
                      ...prev,
                      {
                        roomType: prev.length === 0 ? "Quad" : "Double",
                        rooms: prev.length === 0 ? Math.max(1, Number(quantities.rooms) || 1) : 1,
                        nights,
                        sellRate: Number(sellRate) || 0,
                        costRate: Number(costRate) || 0,
                      },
                    ]);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#FFB98A] bg-[#FFF2EA] px-2.5 py-1 text-[11px] font-bold text-[#E04E00] hover:bg-[#FFE4CC]"
                >
                  <Plus size={12} /> Tambah Tipe Kamar
                </button>
              )}
              {service === "LA / City Tour" && laComponents.length === 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setLaComponents([
                      createOtherComponentItem("handling", {
                        defaultPax: Math.max(1, Number(quantities.pax) || 1),
                        defaultDays: Math.max(1, Number(quantities.days) || 1),
                        startDate: startDate || invoiceDate,
                      }),
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[#FFB98A] bg-[#FFF2EA] px-2.5 py-1 text-[11px] font-bold text-[#E04E00] hover:bg-[#FFE4CC]"
                >
                  <Plus size={12} /> Gunakan Komponen Kustom
                </button>
              )}
              {service === "LA B2B" && (
                <button
                  type="button"
                  onClick={() =>
                    setLaComponents((prev) => [
                      ...prev,
                      {
                        id: `lac-${Date.now()}`,
                        type: "hotel_makkah",
                        name: "Komponen Baru",
                        quantity: quantities.pax || 1,
                        unit: "pax",
                        daysOrNights: 1,
                        sellRate: 0,
                        costRate: 0,
                        subtotalSell: 0,
                        subtotalCost: 0,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[#FFB98A] bg-[#FFF2EA] px-2.5 py-1 text-[11px] font-bold text-[#E04E00] hover:bg-[#FFE4CC]"
                >
                  <Plus size={12} /> Tambah Komponen LA
                </button>
              )}
            </div>

            {/* Hotel / Villa Header Fields & Toggle */}
            {service === "Hotel" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E6ED] bg-[#F4F4F4] px-3 py-2">
                  <div>
                    <div className="text-[11px] font-extrabold text-[#002B8F]">
                      Tipe Akomodasi (Hotel Room / Villa)
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {hotelPropertyType === "Villa"
                        ? `Villa mode Unit-only (maksimal ${VILLA_MAX_PAX_PER_UNIT} pax per unit)`
                        : "Hotel Room mendukung Single Bed (1 pax), Quad, Triple, Double, Quint (5 pax), Suites (Manual Fill)"}
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg bg-[#ECEEF2] p-0.5 border border-[#E2E6ED]">
                    {HOTEL_PROPERTY_TYPES.map((pt) => {
                      const active = hotelPropertyType === pt;
                      return (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => setHotelPropertyType(pt)}
                          className={`rounded-md px-3 py-1 text-[11px] font-bold transition ${
                            active
                              ? "bg-[#FF5A00] text-white"
                              : "text-[#1E1E1E] hover:bg-white"
                          }`}
                        >
                          {pt === "Hotel Room" ? "Hotel Room" : "Villa (Unit · Max 45 Pax)"}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={`grid grid-cols-1 gap-3 ${isCustomCity ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {hotelPropertyType === "Villa" ? "Nama Villa" : "Nama Hotel"}
                    </label>
                    <input
                      type="text"
                      list="edit-hotel-master-list"
                      value={hotelName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setHotelName(val);
                        const found = hotelMaster.find((h) => h.name.toLowerCase() === val.trim().toLowerCase());
                        if (found?.city && HOTEL_CITIES.includes(found.city as (typeof HOTEL_CITIES)[number])) {
                          setHotelCity(found.city);
                          setIsCustomCity(false);
                        }
                      }}
                      placeholder={
                        hotelPropertyType === "Villa"
                          ? "cth: Private Villa Makkah / Villa Taif"
                          : "cth: OLAYAN AL HARAM / Pullman Zamzam"
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                    />
                    {hotelMaster.length > 0 && (
                      <datalist id="edit-hotel-master-list">
                        {hotelMaster.map((h, i) => (
                          <option key={`${h.name}-${i}`} value={h.name} />
                        ))}
                      </datalist>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {hotelPropertyType === "Villa" ? "Kota Villa" : "Kota Hotel"}
                    </label>
                    <select
                      value={isCustomCity ? "custom" : hotelCity}
                      onChange={(e) => {
                        if (e.target.value === "custom") {
                          setIsCustomCity(true);
                        } else {
                          setIsCustomCity(false);
                          setHotelCity(e.target.value);
                        }
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                    >
                      {HOTEL_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="custom">Kota Lainnya (Manual Fill)</option>
                    </select>
                  </div>
                  {isCustomCity && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Kota Lainnya (Manual Fill)
                      </label>
                      <input
                        type="text"
                        required
                        value={customCity}
                        onChange={(e) => setCustomCity(e.target.value)}
                        placeholder="Ketik nama kota (e.g. Taif, Al Khobar, Dubai)"
                        className="w-full rounded-lg border border-[#FFB98A] bg-white px-2.5 py-1.5 text-xs font-semibold"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Visa Specific */}
            {service === "Visa" && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Produk Visa</label>
                  <select
                    value={visaProduct}
                    onChange={(e) => setVisaProduct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    {visaOptions.map((vp) => (
                      <option key={vp} value={vp}>
                        {vp}
                      </option>
                    ))}
                  </select>
                </div>
                {visaProduct === "Visa + Armada" && (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Full Group (Pax)</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={fullGroup}
                        onChange={(e) => setFullGroup(Number(e.target.value) || 1)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Charge Seat Kosong</label>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={chargeSeat}
                        onChange={(e) => setChargeSeat(Number(e.target.value) || 0)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">HPP Visa Only / Pax</label>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={hppVisaOnly}
                        onChange={(e) => setHppVisaOnly(Number(e.target.value) || 0)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Ticket / Haramain / Vehicle / LA */}
            {(service === "Ticket" || service === "Haramain" || service === "Vehicle") && (
              <div className="space-y-3">
                {service === "Ticket" && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Maskapai</label>
                    <input
                      type="text"
                      value={airline}
                      onChange={(e) => setAirline(e.target.value)}
                      placeholder="cth: Saudia / Garuda Indonesia"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}

                {service === "Vehicle" && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Jenis Armada</label>
                    <input
                      type="text"
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                      placeholder="cth: Bus VIP 48 Seat / GMC Yukon"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Tipe Trip <span className="font-normal text-slate-400">(otomatis atur jumlah rute)</span>
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {TRIP_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setTripType(opt.value)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                            tripType === opt.value
                              ? "border-[#002B8F] bg-[#002B8F] text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Kelas Kursi (Seat Class)</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SEAT_CLASS_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setSeatClass(opt.value)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                            seatClass === opt.value
                              ? "border-[#002B8F] bg-[#002B8F] text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {service === "Ticket" && (
                  <TripRouteFields
                    tripType={tripType || "ONE_WAY"}
                    routeValue={route}
                    onRouteChange={setRoute}
                    pairSeparator=" - "
                    originLabel="Bandara Asal"
                    destLabel="Bandara Tujuan"
                    originPlaceholder="cth: CGK"
                    destPlaceholder="cth: JED"
                    summaryLabel="Rute Penerbangan Lengkap"
                    compact
                  />
                )}

                {service === "Haramain" && (
                  <TripRouteFields
                    tripType={tripType || "ONE_WAY"}
                    routeValue={route}
                    onRouteChange={setRoute}
                    pairSeparator=" → "
                    originLabel="Stasiun Asal"
                    destLabel="Stasiun Tujuan"
                    originPlaceholder="cth: Makkah"
                    destPlaceholder="cth: Madinah"
                    summaryLabel="Rute Kereta Cepat (HHR) Lengkap"
                    compact
                  />
                )}

                {service === "Vehicle" && (
                  <TripRouteFields
                    tripType={tripType || "ONE_WAY"}
                    routeValue={armadaRoute}
                    onRouteChange={setArmadaRoute}
                    pairSeparator=" → "
                    originLabel="Titik Jemput (Start)"
                    destLabel="Titik Antar (End)"
                    originPlaceholder="cth: JED Airport"
                    destPlaceholder="cth: Hotel Makkah"
                    summaryLabel="Rute Transportasi Lengkap"
                    compact
                  />
                )}
              </div>
            )}

            {(service === "LA / City Tour" || service === "LA B2B") && (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {service === "LA / City Tour" ? "Nama Paket / Judul Order Other (Opsional)" : "Nama Paket LA"}
                </label>
                <input
                  type="text"
                  value={packageName}
                  onChange={(e) => setPackageName(e.target.value)}
                  placeholder={
                    service === "LA / City Tour"
                      ? "cth: Handling + Catering + Al Baik Grup 40 Pax"
                      : "cth: Paket LA VIP 9 Hari Makkah Madinah"
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            )}

            {/* Villa Unit-only OR Hotel Multi-Room Items Table OR Standard Formula Inputs */}
            {service === "Hotel" && hotelPropertyType === "Villa" ? (
              <div className="space-y-3 rounded-lg border border-[#E2E6ED] bg-[#F4F4F4] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#002B8F]">
                  <span>Spesifikasi Villa · Unit-Only (Maksimal {VILLA_MAX_PAX_PER_UNIT} Pax / Unit)</span>
                  <span className="text-[10.5px] font-mono text-[#E04E00]">
                    {villaUnits} Unit{villaPaxNum > 0 ? ` (${villaPaxNum} / Max ${maxVillaPaxAllowed} Pax)` : ` (Max ${maxVillaPaxAllowed} Pax)`} × {quantities.nights || 1} Malam
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Jumlah Unit Villa</label>
                    <input
                      type="number"
                      min={1}
                      value={villaUnits}
                      onChange={(e) => setVillaUnits(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Malam (Nights)</label>
                    <input
                      type="number"
                      min={1}
                      value={quantities.nights || 1}
                      onChange={(e) => {
                        const nVal = Math.max(1, Number(e.target.value) || 1);
                        setQuantities((q) => ({ ...q, nights: nVal }));
                        if (startDate) setEndDate(addDays(startDate, nVal));
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Pax (Maks. {maxVillaPaxAllowed})
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={maxVillaPaxAllowed}
                      placeholder={`1-${maxVillaPaxAllowed}`}
                      value={villaPax}
                      onChange={(e) => setVillaPax(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-emerald-700 mb-1">
                      Harga Jual / Unit ({clientCurrency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={villaSellRate}
                      onChange={(e) => setVillaSellRate(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-emerald-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-700 mb-1">
                      HPP / Unit ({vendorCurrency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={villaCostRate}
                      onChange={(e) => setVillaCostRate(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-amber-800"
                    />
                  </div>
                </div>
                {villaPaxInvalid && (
                  <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700">
                    Kapasitas pax Villa melebihi batas: maksimal {VILLA_MAX_PAX_PER_UNIT} pax per unit ({maxVillaPaxAllowed} pax untuk {villaUnits} unit).
                  </div>
                )}
              </div>
            ) : service === "Hotel" && hotelRoomItems.length > 0 ? (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Default Malam (Nights)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={quantities.nights || 1}
                      onChange={(e) => {
                        const nVal = Math.max(1, Number(e.target.value) || 1);
                        setQuantities((q) => ({ ...q, nights: nVal }));
                        setHotelRoomItems((prev) => prev.map((r) => ({ ...r, nights: nVal })));
                        if (startDate) setEndDate(addDays(startDate, nVal));
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end justify-end">
                    <span className="text-[11px] text-slate-500">
                      Total Kamar Otomatis: <strong>{previewCalc.effectiveRooms} Kamar</strong> ×{" "}
                      <strong>{quantities.nights || 1} Malam</strong>
                    </span>
                  </div>
                </div>

                <div className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-[#E2E6ED]">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="bg-[#EEF3FC] border-b border-[#D3E0F7] text-[10.5px] font-bold text-[#002B8F]">
                      <tr>
                        <th className="whitespace-nowrap p-2 min-w-[180px]">Tipe Kamar</th>
                        <th className="whitespace-nowrap p-2 text-center min-w-[84px]">Jml Kamar</th>
                        <th className="whitespace-nowrap p-2 text-center min-w-[72px]">Malam</th>
                        <th className="whitespace-nowrap p-2 text-right min-w-[120px]">Jual / Mlm ({clientCurrency})</th>
                        <th className="whitespace-nowrap p-2 text-right min-w-[120px]">HPP / Mlm ({vendorCurrency})</th>
                        <th className="whitespace-nowrap p-2 text-right min-w-[120px]">Subtotal Jual</th>
                        <th className="whitespace-nowrap p-2 text-center min-w-[56px]">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {hotelRoomItems.map((room, idx) => {
                        const nights = room.nights || quantities.nights || 1;
                        const subSell = (Number(room.rooms) || 0) * nights * (Number(room.sellRate) || 0);
                        const isSuiteManual = !KNOWN_PRESET_ROOM_TYPES.includes(room.roomType);
                        const isLegacyOnlyPreset =
                          room.roomType === "Single" ||
                          room.roomType === "Quint" ||
                          room.roomType === "Extra Bed" ||
                          room.roomType === "Bed";
                        return (
                          <tr key={idx}>
                            <td className="p-1.5 space-y-1">
                              <select
                                value={isSuiteManual ? "Suites" : room.roomType}
                                onChange={(e) => {
                                  const nextType = e.target.value;
                                  setHotelRoomItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            roomType:
                                              nextType === "Suites"
                                                ? !KNOWN_PRESET_ROOM_TYPES.includes(x.roomType)
                                                  ? x.roomType
                                                  : ""
                                                : nextType,
                                          }
                                        : x
                                    )
                                  );
                                }}
                                className="h-9 w-full min-w-[140px] rounded border border-slate-300 bg-white px-2 text-xs font-semibold"
                              >
                                {isLegacyOnlyPreset && (
                                  <option value={room.roomType}>{room.roomType}</option>
                                )}
                                {HOTEL_ROOM_TYPES.map((rt) => (
                                  <option key={rt} value={rt}>
                                    {HOTEL_ROOM_TYPE_LABELS[rt] || rt}
                                  </option>
                                ))}
                                <option value="Extra Bed">Extra Bed</option>
                                <option value="Bed">Bed</option>
                              </select>
                              {isSuiteManual && (
                                <input
                                  type="text"
                                  value={room.roomType}
                                  placeholder="Nama / tipe Suites (Manual Fill)..."
                                  onChange={(e) =>
                                    setHotelRoomItems((prev) =>
                                      prev.map((x, i) =>
                                        i === idx ? { ...x, roomType: e.target.value } : x
                                      )
                                    )
                                  }
                                  className="h-8 w-full min-w-[140px] rounded border border-[#FFB98A] bg-white px-2 text-[11px]"
                                />
                              )}
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min={1}
                                value={room.rooms}
                                onChange={(e) =>
                                  setHotelRoomItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, rooms: Math.max(1, Number(e.target.value) || 1) } : x
                                    )
                                  )
                                }
                                className="h-9 w-20 mx-auto block rounded border border-slate-300 px-2 text-center text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min={1}
                                value={nights}
                                onChange={(e) =>
                                  setHotelRoomItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, nights: Math.max(1, Number(e.target.value) || 1) } : x
                                    )
                                  )
                                }
                                className="h-9 w-20 mx-auto block rounded border border-slate-300 px-2 text-center text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                step="any"
                                min={0}
                                value={room.sellRate}
                                onChange={(e) =>
                                  setHotelRoomItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, sellRate: Math.max(0, Number(e.target.value) || 0) } : x
                                    )
                                  )
                                }
                                className="h-9 w-28 ml-auto block rounded border border-slate-300 px-2 text-right text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                step="any"
                                min={0}
                                value={room.costRate}
                                onChange={(e) =>
                                  setHotelRoomItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, costRate: Math.max(0, Number(e.target.value) || 0) } : x
                                    )
                                  )
                                }
                                className="h-9 w-28 ml-auto block rounded border border-slate-300 px-2 text-right text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5 text-right font-mono tabular-nums whitespace-nowrap font-bold text-slate-900">
                              {money(subSell, clientCurrency)}
                            </td>
                            <td className="p-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => setHotelRoomItems((prev) => prev.filter((_, i) => i !== idx))}
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                                title="Hapus baris kamar"
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : service === "LA / City Tour" && laComponents.length > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  {SERVICE_FORMULAS["LA / City Tour"].quantityFields.map((field) => (
                    <div key={field.key}>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min={field.min}
                        value={quantities[field.key] ?? field.min}
                        onChange={(e) => {
                          const nextVal = Math.max(field.min, Number(e.target.value) || field.min);
                          setQuantities((prev) => ({
                            ...prev,
                            [field.key]: nextVal,
                          }));
                          if (field.key === "days" && startDate) {
                            setEndDate(addDays(startDate, nextVal));
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  ))}
                </div>
                <OtherComponentsEditor
                  components={laComponents}
                  onChange={setLaComponents}
                  clientCurrency={clientCurrency}
                  vendorCurrency={vendorCurrency}
                  defaultPax={Math.max(1, Number(quantities.pax) || 1)}
                  defaultDays={Math.max(1, Number(quantities.days) || 1)}
                  defaultStartDate={startDate || invoiceDate}
                  allowEmpty
                  compact
                />
              </div>
            ) : service === "LA B2B" && laMode === "SUMMARY" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D3E0F7] bg-[#EEF3FC] p-2.5">
                  <span className="text-[11px] font-bold text-[#002B8F]">
                    Mode Input LA B2B
                  </span>
                  <div className="inline-flex rounded-lg border border-[#CBD2DF] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setLaMode("COMPONENTS")}
                      className="rounded-md px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Dengan Rincian Komponen
                    </button>
                    <button
                      type="button"
                      onClick={() => setLaMode("SUMMARY")}
                      className="rounded-md bg-[#002B8F] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Tanpa Rincian (Qty × Harga)
                    </button>
                  </div>
                </div>
                <LaSummaryItemsEditor
                  items={laSummaryItems}
                  onChange={setLaSummaryItems}
                  clientCurrency={clientCurrency}
                  vendorCurrency={vendorCurrency}
                  clientRateToIdr={clientCurrency === "IDR" ? 1 : Number(parsedDetails?.manualExchangeRate) || getDefaultManualRate(clientCurrency)}
                  vendorRateToIdr={vendorCurrency === "IDR" ? 1 : Number(parsedDetails?.vendorExchangeRate) || getDefaultManualRate(vendorCurrency)}
                  defaultStartDate={startDate || invoiceDate}
                  defaultDuration={Math.max(1, Number(quantities.days) || 1)}
                  compact
                />
              </div>
            ) : service === "LA B2B" && laComponents.length > 0 ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D3E0F7] bg-[#EEF3FC] p-2.5">
                  <span className="text-[11px] font-bold text-[#002B8F]">
                    Mode Input LA B2B
                  </span>
                  <div className="inline-flex rounded-lg border border-[#CBD2DF] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setLaMode("COMPONENTS")}
                      className="rounded-md bg-[#002B8F] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Dengan Rincian Komponen
                    </button>
                    <button
                      type="button"
                      onClick={() => setLaMode("SUMMARY")}
                      className="rounded-md px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Tanpa Rincian (Qty × Harga)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {SERVICE_FORMULAS["LA B2B"].quantityFields.map((field) => (
                    <div key={field.key}>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min={field.min}
                        value={quantities[field.key] ?? field.min}
                        onChange={(e) => {
                          const nextVal = Math.max(field.min, Number(e.target.value) || field.min);
                          setQuantities((prev) => ({
                            ...prev,
                            [field.key]: nextVal,
                          }));
                          if (field.key === "days" && startDate) {
                            setEndDate(addDays(startDate, nextVal));
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  ))}
                </div>
                <div className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-[#E2E6ED]">
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead className="bg-[#EEF3FC] border-b border-[#D3E0F7] text-[10.5px] font-bold text-[#002B8F]">
                      <tr>
                        <th className="whitespace-nowrap p-2 min-w-[120px]">Tipe</th>
                        <th className="whitespace-nowrap p-2 min-w-[180px]">Nama Komponen</th>
                        <th className="whitespace-nowrap p-2 text-center min-w-[70px]">Qty</th>
                        <th className="whitespace-nowrap p-2 text-center min-w-[80px]">Hari/Mlm</th>
                        <th className="whitespace-nowrap p-2 text-right min-w-[110px]">Jual Satuan</th>
                        <th className="whitespace-nowrap p-2 text-right min-w-[110px]">HPP Satuan</th>
                        <th className="whitespace-nowrap p-2 text-right min-w-[120px]">Subtotal Jual</th>
                        <th className="whitespace-nowrap p-2 text-center min-w-[56px]">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {laComponents.map((comp, idx) => {
                        const subS = (Number(comp.quantity) || 0) * (Number(comp.daysOrNights) || 1) * (Number(comp.sellRate) || 0);
                        return (
                          <tr key={comp.id || idx}>
                            <td className="p-1.5">
                              <select
                                value={comp.type}
                                onChange={(e) =>
                                  setLaComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, type: e.target.value as LaComponentType } : x
                                    )
                                  )
                                }
                                className="h-9 w-full min-w-[110px] rounded border border-slate-300 bg-white px-2 text-xs"
                              >
                                {Object.entries(LA_COMPONENT_TYPE_LABELS).map(([k, lbl]) => (
                                  <option key={k} value={k}>
                                    {lbl}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="p-1.5">
                              <input
                                type="text"
                                value={comp.name}
                                onChange={(e) =>
                                  setLaComponents((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                  )
                                }
                                className="h-9 w-full min-w-[160px] rounded border border-slate-300 px-2 text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min={1}
                                value={comp.quantity}
                                onChange={(e) =>
                                  setLaComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            quantity: Math.max(0, Number(e.target.value) || 0),
                                            subtotalSell:
                                              Math.max(0, Number(e.target.value) || 0) *
                                              (x.daysOrNights || 1) *
                                              x.sellRate,
                                            subtotalCost:
                                              Math.max(0, Number(e.target.value) || 0) *
                                              (x.daysOrNights || 1) *
                                              x.costRate,
                                          }
                                        : x
                                    )
                                  )
                                }
                                className="h-9 w-16 mx-auto block rounded border border-slate-300 px-1.5 text-center text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min={1}
                                value={comp.daysOrNights || 1}
                                onChange={(e) =>
                                  setLaComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? { ...x, daysOrNights: Math.max(1, Number(e.target.value) || 1) }
                                        : x
                                    )
                                  )
                                }
                                className="h-9 w-16 mx-auto block rounded border border-slate-300 px-1.5 text-center text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                step="any"
                                min={0}
                                value={comp.sellRate}
                                onChange={(e) =>
                                  setLaComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, sellRate: Math.max(0, Number(e.target.value) || 0) } : x
                                    )
                                  )
                                }
                                className="h-9 w-24 ml-auto block rounded border border-slate-300 px-2 text-right text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                step="any"
                                min={0}
                                value={comp.costRate}
                                onChange={(e) =>
                                  setLaComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, costRate: Math.max(0, Number(e.target.value) || 0) } : x
                                    )
                                  )
                                }
                                className="h-9 w-24 ml-auto block rounded border border-slate-300 px-2 text-right text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-1.5 text-right font-mono tabular-nums whitespace-nowrap font-bold text-slate-900">
                              {money(subS, clientCurrency)}
                            </td>
                            <td className="p-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => setLaComponents((prev) => prev.filter((_, i) => i !== idx))}
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                                title="Hapus komponen"
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {SERVICE_FORMULAS[service].quantityFields.map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {field.label}
                    </label>
                    <input
                      type="number"
                      min={field.min}
                      value={quantities[field.key] ?? field.min}
                      onChange={(e) => {
                        const nextVal = Math.max(field.min, Number(e.target.value) || field.min);
                        setQuantities((prev) => ({
                          ...prev,
                          [field.key]: nextVal,
                        }));
                        if ((field.key === "days" || field.key === "nights") && startDate) {
                          setEndDate(addDays(startDate, nextVal));
                        }
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                    />
                  </div>
                ))}
                <div>
                  <label className="block text-[11px] font-bold text-emerald-700 mb-1">
                    Harga Jual Satuan ({clientCurrency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    value={sellRate}
                    onChange={(e) => setSellRate(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-emerald-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-700 mb-1">
                    HPP Satuan ({vendorCurrency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    disabled={service === "Visa" && visaProduct === "Visa + Armada"}
                    value={
                      service === "Visa" && visaProduct === "Visa + Armada"
                        ? previewCalc.effectiveCostRate
                        : costRate
                    }
                    onChange={(e) => setCostRate(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold text-amber-800 disabled:bg-slate-100"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Catatan Rincian Item (Opsional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan internal item layanan (tidak mengganggu deskripsi order)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>

            {service !== "LA B2B" && (
              <LaB2bLinkField
                value={laB2bLink}
                currentBookingId={booking.id}
                currentClientId={clientId}
                currentTotalSell={previewCalc.sell}
                allBookings={allBookings}
                partyName={(id) => parties.find((p) => p.id === id)?.name || "—"}
                onChange={(next, parent) => {
                  setLaB2bLink(next);
                  if (next.enabled && parent?.clientId && !clientId) {
                    setClientId(String(parent.clientId));
                  }
                }}
                onSetZeroSell={() => {
                  setSellRate(0);
                  if (service === "Hotel") {
                    setVillaSellRate(0);
                    setHotelRoomItems((prev) => prev.map((r) => ({ ...r, sellRate: 0 })));
                  }
                  if (service === "LA / City Tour") {
                    setLaComponents((prev) => prev.map((c) => ({ ...c, sellRate: 0, subtotalSell: 0 })));
                  }
                }}
                compact
              />
            )}

            <BookingAdjustmentsEditor
              items={adjustments}
              onChange={setAdjustments}
              clientCurrency={clientCurrency}
              vendorCurrency={vendorCurrency}
              compact
            />

            {/* Live Calculation Summary Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-[#E2E6ED] bg-[#ECEEF2] p-3 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Total Jual Hasil Edit</div>
                <div className={`font-mono text-sm font-black ${hasOverPaidIn ? "text-rose-700" : "text-slate-900"}`}>
                  {money(previewCalc.sell, clientCurrency)}
                </div>
                <div className="text-[10px] text-slate-500">
                  Sebelumnya: {money(booking.sell, booking.clientCurrency || booking.currency)} · Terbayar In:{" "}
                  {money(paidInProgress.paidOriginal, clientCurrency)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Total HPP Hasil Edit</div>
                <div className={`font-mono text-sm font-black ${hasOverPaidOut ? "text-rose-700" : "text-amber-800"}`}>
                  {money(previewCalc.hpp, vendorCurrency)}
                </div>
                <div className="text-[10px] text-slate-500">
                  Sebelumnya: {money(booking.hpp, booking.vendorCurrency || booking.currency)} · Terbayar Out:{" "}
                  {money(paidOutProgress.paidOriginal, vendorCurrency)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Status Sinkronisasi</div>
                <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                  <CheckCircle2 size={13} />
                  <span>Auto-Sync Tenor, Kurs &amp; Dokumen</span>
                </div>
                <div className="text-[10px] text-slate-500">
                  {activePayments.length} payment aktif tetap tertaut utuh
                </div>
              </div>
            </div>
          </div>

          {/* 4. Mandatory Edit Log Note */}
          <div className="rounded-xl border border-amber-300 bg-amber-50/50 p-4 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-black uppercase tracking-wider text-amber-900">
                4. Catatan Edit Log (Wajib Diisi) *
              </label>
              {previousLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOldLogs((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#E04E00] hover:underline"
                >
                  <History size={12} />
                  {showOldLogs ? "Sembunyikan" : `Lihat ${previousLogs.length} Edit Log Sebelumnya`}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_EDIT_NOTES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setEditNote(preset)}
                  className="rounded-md border border-amber-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-amber-900 hover:bg-amber-100 transition"
                >
                  + {preset}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Tuliskan alasan perubahan item data booking ini (mis. Revisi jumlah kamar Quad dari 4 menjadi 5 sesuai konfirmasi hotel)..."
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-amber-500 focus:outline-none"
              required
            />

            {showOldLogs && previousLogs.length > 0 && (
              <div className="mt-2 space-y-1.5 border-t border-amber-200 pt-2 max-h-40 overflow-y-auto">
                {[...previousLogs].reverse().map((log) => (
                  <div key={log.id} className="rounded-lg border border-slate-200 bg-white p-2 text-[11px]">
                    <div className="flex items-center justify-between text-slate-500 font-mono text-[10px]">
                      <span>{log.id}</span>
                      <span>{formatDmy(log.editedDate)}</span>
                    </div>
                    <div className="font-bold text-slate-800 mt-0.5">{log.editNote}</div>
                    {log.changes.length > 0 && (
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        {log.changes.map((c) => `${c.label}: ${c.before} → ${c.after}`).join(" · ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E6ED]">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-[#CBD2DF] bg-[#FFFFFF] px-4 py-2 text-xs font-bold text-[#002B8F] hover:bg-[#ECEEF2] transition"
            >
              Batal
            </button>
            <button
              type="submit"
              data-enter-approve="true"
              disabled={submitting || hasOverPaidIn || hasOverPaidOut}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] hover:bg-[#E04E00] px-4 py-2 text-xs font-bold text-white shadow-xs transition disabled:opacity-50"
            >
              <Save size={14} />
              <span>{submitting ? "Menyimpan & Sinkronisasi..." : "Simpan Perubahan & Catat Log"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
