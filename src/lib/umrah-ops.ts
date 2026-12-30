export type UmrahCurrency = "SAR" | "USD" | "IDR";
export type UmrahGroupStatus = "PLANNED" | "CONFIRMED" | "IN_SAUDI" | "COMPLETED" | "CANCELLED";
export type UmrahPassengerStatus =
  | "REGISTERED"
  | "CONFIRMED"
  | "CHECKED_IN"
  | "IN_SAUDI"
  | "RETURNED"
  | "CANCELLED";
export type UmrahStayStatus = "PLANNED" | "CONFIRMED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED";
export type UmrahRoomType =
  | "Single"
  | "Double"
  | "Triple"
  | "Quad"
  | "Quint"
  | "Suite"
  | "Villa"
  | "Sharing";
export type UmrahRoomGenderPolicy = "ANY" | "M" | "F" | "FAMILY";
export type UmrahFlightDirection = "ARRIVAL" | "DEPARTURE";
export type UmrahFlightStatus =
  | "SCHEDULED"
  | "DELAYED"
  | "LANDED"
  | "BOARDING"
  | "DEPARTED"
  | "COMPLETED"
  | "CANCELLED";
export type UmrahAssignmentStatus = "ASSIGNED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED";
export type UmrahBusAssignmentStatus = "ASSIGNED" | "BOARDED" | "COMPLETED" | "CANCELLED";
export type UmrahCostCategory =
  | "HOTEL"
  | "BUS"
  | "AIRPORT_HANDLING"
  | "SHIRKA"
  | "MUTAWWIF"
  | "CATERING"
  | "VISA"
  | "ZIARAT"
  | "HHR"
  | "OTHER";
export type UmrahCostStatus = "PLANNED" | "COMMITTED" | "PAID" | "CANCELLED";

export const ROOM_TYPE_DEFAULT_CAPACITY: Record<UmrahRoomType, number> = {
  Single: 1,
  Double: 2,
  Triple: 3,
  Quad: 4,
  Quint: 5,
  Suite: 2,
  Villa: 6,
  Sharing: 4,
};

export const UMRAH_ROOM_TYPES: readonly UmrahRoomType[] = [
  "Single",
  "Double",
  "Triple",
  "Quad",
  "Quint",
  "Suite",
  "Villa",
  "Sharing",
];

export const UMRAH_COST_CATEGORIES: readonly UmrahCostCategory[] = [
  "HOTEL",
  "BUS",
  "AIRPORT_HANDLING",
  "SHIRKA",
  "MUTAWWIF",
  "CATERING",
  "VISA",
  "ZIARAT",
  "HHR",
  "OTHER",
];

export interface UmrahShirka {
  id: number;
  code: string;
  name: string;
  vendorPartyId: number | null;
  licenseNumber: string | null;
  contactName: string | null;
  contactPhone: string | null;
  city: string | null;
  country: string | null;
  status: string;
  notes: string | null;
}

export interface UmrahGroup {
  id: number;
  groupCode: string;
  name: string;
  bookingId: number | null;
  clientPartyId: number | null;
  shirkaId: number | null;
  hhrBookingId: number | null;
  departureDate: string;
  returnDate: string;
  paxTarget: number;
  leaderName: string | null;
  leaderPhone: string | null;
  status: UmrahGroupStatus | string;
  notes: string | null;
}

export interface UmrahPassenger {
  id: number;
  groupId: number | null;
  bookingId: number | null;
  hhrPassengerId: number | null;
  firestoreManifestId: string | null;
  fullName: string;
  passportNumber: string | null;
  passportExpiry: string | null;
  visaNumber: string | null;
  gender: string | null;
  nationality: string | null;
  phone: string | null;
  roomPreference: string | null;
  specialNeeds: string | null;
  status: UmrahPassengerStatus | string;
}

export interface UmrahHotel {
  id: number;
  name: string;
  city: string;
  vendorPartyId: number | null;
  stars: number | null;
  distance: string | null;
  area: string | null;
  address: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  status: string;
}

export interface UmrahHotelStay {
  id: number;
  groupId: number;
  hotelId: number;
  bookingId: number | null;
  city: string;
  checkInDate: string;
  checkOutDate: string;
  actualCheckInAt: string | null;
  actualCheckOutAt: string | null;
  confirmationNumber: string | null;
  status: UmrahStayStatus | string;
  notes: string | null;
}

export interface UmrahRoom {
  id: number;
  hotelId: number;
  roomNumber: string;
  roomType: UmrahRoomType | string;
  capacity: number;
  floor: string | null;
  genderPolicy: UmrahRoomGenderPolicy | string;
  status: string;
}

export interface UmrahRoomAssignment {
  id: number;
  stayId: number;
  roomId: number;
  groupId: number;
  passengerId: number;
  checkInDate: string;
  checkOutDate: string;
  actualCheckInAt: string | null;
  actualCheckOutAt: string | null;
  status: UmrahAssignmentStatus | string;
}

export interface UmrahFlight {
  id: number;
  groupId: number;
  bookingId: number | null;
  direction: UmrahFlightDirection | string;
  flightNumber: string;
  airline: string | null;
  originAirport: string;
  destinationAirport: string;
  scheduledAt: string;
  actualAt: string | null;
  terminal: string | null;
  gate: string | null;
  paxCount: number;
  meetingPoint: string | null;
  handlerName: string | null;
  handlerPhone: string | null;
  status: UmrahFlightStatus | string;
  notes: string | null;
}

export interface UmrahBus {
  id: number;
  code: string;
  plateNumber: string;
  operatorName: string;
  vendorPartyId: number | null;
  capacity: number;
  driverName: string | null;
  driverPhone: string | null;
  busType: string;
  status: string;
  notes: string | null;
}

export interface UmrahBusAssignment {
  id: number;
  busId: number;
  groupId: number;
  passengerId: number | null;
  routeLabel: string;
  departureAt: string;
  seatNumber: string | null;
  paxCount: number;
  status: UmrahBusAssignmentStatus | string;
  notes: string | null;
}

export interface UmrahOperationalCost {
  id: number;
  groupId: number;
  bookingId: number | null;
  vendorPartyId: number | null;
  category: UmrahCostCategory | string;
  description: string;
  currency: UmrahCurrency | string;
  amount: string | number;
  fxRateToIdr: string | number;
  baseAmountIdr: string | number;
  costDate: string;
  paymentStatus: UmrahCostStatus | string;
  reference: string | null;
  notes: string | null;
}

export interface UmrahHhrPassengerRef {
  id: number;
  hhrBookingId: number;
  bookingCode: string;
  fullName: string;
  passportNumber: string | null;
  nationality: string | null;
  gender: string | null;
  seatNumber: string | null;
  pnr: string | null;
  ticketNumber: string | null;
  route: string | null;
  departureDate: string | null;
}

export function isValidIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").trim());
}

/**
 * Half-open date-range overlap check [startA, endA) vs [startB, endB).
 * A checkout on 2026-04-10 does NOT overlap with a check-in on 2026-04-10.
 */
export function dateRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  return String(startA) < String(endB) && String(startB) < String(endA);
}

/**
 * Computes peak simultaneous occupancy inside [rangeStart, rangeEnd) using a
 * sweep-line algorithm over all active assignments (including the candidate).
 */
export function computePeakRoomOccupancy(
  activeIntervals: Array<{ checkInDate: string; checkOutDate: string }>,
  candidate?: { checkInDate: string; checkOutDate: string }
): number {
  const all = candidate ? [...activeIntervals, candidate] : [...activeIntervals];
  if (all.length === 0) return 0;
  const events: Array<{ date: string; delta: number }> = [];
  for (const iv of all) {
    if (!iv.checkInDate || !iv.checkOutDate || iv.checkOutDate <= iv.checkInDate) continue;
    events.push({ date: iv.checkInDate, delta: 1 });
    events.push({ date: iv.checkOutDate, delta: -1 });
  }
  // Process check-outs (-1) before check-ins (+1) on the same day.
  events.sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    if (cmp !== 0) return cmp;
    return a.delta - b.delta;
  });
  let current = 0;
  let peak = 0;
  for (const ev of events) {
    current += ev.delta;
    if (current > peak) peak = current;
  }
  return peak;
}

export function validateRoomAssignment(params: {
  room: Pick<UmrahRoom, "id" | "roomNumber" | "capacity" | "status">;
  stay: Pick<UmrahHotelStay, "id" | "checkInDate" | "checkOutDate" | "status">;
  passengerId: number;
  checkInDate: string;
  checkOutDate: string;
  existingAssignments: UmrahRoomAssignment[];
  excludeAssignmentId?: number | null;
}): { ok: true; peakAfter: number } | { ok: false; error: string } {
  const { room, stay, passengerId, checkInDate, checkOutDate, existingAssignments, excludeAssignmentId } = params;
  if (!isValidIsoDate(checkInDate) || !isValidIsoDate(checkOutDate)) {
    return { ok: false, error: "Check-in and check-out dates must use YYYY-MM-DD format." };
  }
  if (checkOutDate <= checkInDate) {
    return { ok: false, error: "Check-out date must be after check-in date." };
  }
  if (String(stay.status).toUpperCase() === "CANCELLED") {
    return { ok: false, error: "Cannot assign rooms on a cancelled hotel stay." };
  }
  if (String(room.status).toUpperCase() === "OUT_OF_SERVICE") {
    return { ok: false, error: `Room ${room.roomNumber} is out of service.` };
  }
  if (checkInDate < stay.checkInDate || checkOutDate > stay.checkOutDate) {
    return {
      ok: false,
      error: `Assignment dates (${checkInDate} → ${checkOutDate}) must fall within hotel stay dates (${stay.checkInDate} → ${stay.checkOutDate}).`,
    };
  }
  const capacity = Math.max(1, Number(room.capacity) || 1);

  const activeOthers = existingAssignments.filter(
    (a) =>
      String(a.status).toUpperCase() !== "CANCELLED" &&
      (excludeAssignmentId == null || a.id !== excludeAssignmentId)
  );

  // Rule 5: prevent overlapping room assignments for the same passenger across ALL rooms/hotels
  const passengerConflict = activeOthers.find(
    (a) =>
      a.passengerId === passengerId &&
      dateRangesOverlap(a.checkInDate, a.checkOutDate, checkInDate, checkOutDate)
  );
  if (passengerConflict) {
    return {
      ok: false,
      error: `Passenger already has an overlapping room assignment (${passengerConflict.checkInDate} → ${passengerConflict.checkOutDate}).`,
    };
  }

  // Rule 4: respect room capacity across overlapping dates
  const roomActive = activeOthers.filter((a) => a.roomId === room.id);
  const peakAfter = computePeakRoomOccupancy(roomActive, { checkInDate, checkOutDate });
  if (peakAfter > capacity) {
    return {
      ok: false,
      error: `Room ${room.roomNumber} capacity (${capacity}) would be exceeded (peak occupancy ${peakAfter}) for ${checkInDate} → ${checkOutDate}.`,
    };
  }

  return { ok: true, peakAfter };
}

export function validateBusAssignment(params: {
  bus: Pick<UmrahBus, "id" | "code" | "capacity" | "status">;
  groupId: number;
  passengerId?: number | null;
  routeLabel: string;
  departureAt: string;
  seatNumber?: string | null;
  paxCount: number;
  existingAssignments: UmrahBusAssignment[];
  excludeAssignmentId?: number | null;
}): { ok: true; usedAfter: number; remainingAfter: number } | { ok: false; error: string } {
  const { bus, passengerId, routeLabel, departureAt, seatNumber, paxCount, existingAssignments, excludeAssignmentId } =
    params;
  if (String(bus.status).toUpperCase() === "MAINTENANCE" || String(bus.status).toUpperCase() === "INACTIVE") {
    return { ok: false, error: `Bus ${bus.code} is not active for assignments.` };
  }
  const capacity = Math.max(1, Number(bus.capacity) || 1);
  const pax = Math.floor(Number(paxCount) || 0);
  if (!Number.isFinite(pax) || pax < 1) {
    return { ok: false, error: "Passenger count must be at least 1." };
  }
  if (!String(routeLabel || "").trim()) {
    return { ok: false, error: "Route label is required." };
  }
  const depDay = String(departureAt || "").slice(0, 10);
  if (!isValidIsoDate(depDay)) {
    return { ok: false, error: "Departure date/time must start with YYYY-MM-DD." };
  }

  const sameBusTrip = existingAssignments.filter(
    (a) =>
      a.busId === bus.id &&
      String(a.status).toUpperCase() !== "CANCELLED" &&
      (excludeAssignmentId == null || a.id !== excludeAssignmentId) &&
      String(a.departureAt || "").slice(0, 10) === depDay
  );

  if (passengerId != null) {
    const dupPassenger = sameBusTrip.find((a) => a.passengerId === passengerId);
    if (dupPassenger) {
      return {
        ok: false,
        error: `Passenger is already assigned to bus ${bus.code} on ${depDay}.`,
      };
    }
  }
  const cleanSeat = String(seatNumber || "").trim().toUpperCase();
  if (cleanSeat) {
    const dupSeat = sameBusTrip.find(
      (a) => String(a.seatNumber || "").trim().toUpperCase() === cleanSeat
    );
    if (dupSeat) {
      return {
        ok: false,
        error: `Seat ${cleanSeat} on bus ${bus.code} (${depDay}) is already taken.`,
      };
    }
  }

  const usedBefore = sameBusTrip.reduce((s, a) => s + Math.max(1, Number(a.paxCount) || 1), 0);
  const usedAfter = usedBefore + pax;
  if (usedAfter > capacity) {
    return {
      ok: false,
      error: `Bus ${bus.code} capacity (${capacity}) exceeded: ${usedBefore} booked + ${pax} requested = ${usedAfter} seats on ${depDay}.`,
    };
  }
  return { ok: true, usedAfter, remainingAfter: capacity - usedAfter };
}

export interface ManifestRow {
  passengerId: number;
  fullName: string;
  gender: string;
  nationality: string;
  passportNumber: string;
  passportExpiry: string;
  visaNumber: string;
  phone: string;
  status: string;
  groupCode: string;
  groupName: string;
  roomLabels: string;
  busLabels: string;
  flightLabels: string;
  hhrInfo: string;
  specialNeeds: string;
}

export function buildGroupManifestRows(params: {
  groupId: number | "ALL";
  groups: UmrahGroup[];
  passengers: UmrahPassenger[];
  hotels: UmrahHotel[];
  rooms: UmrahRoom[];
  roomAssignments: UmrahRoomAssignment[];
  buses: UmrahBus[];
  busAssignments: UmrahBusAssignment[];
  flights: UmrahFlight[];
  hhrPassengers?: UmrahHhrPassengerRef[];
}): ManifestRow[] {
  const groupMap = new Map(params.groups.map((g) => [g.id, g]));
  const hotelMap = new Map(params.hotels.map((h) => [h.id, h]));
  const roomMap = new Map(params.rooms.map((r) => [r.id, r]));
  const busMap = new Map(params.buses.map((b) => [b.id, b]));
  const hhrMap = new Map((params.hhrPassengers || []).map((hp) => [hp.id, hp]));

  const targetPassengers = params.passengers
    .filter((p) => (params.groupId === "ALL" ? true : p.groupId === params.groupId))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  return targetPassengers.map((p) => {
    const grp = p.groupId != null ? groupMap.get(p.groupId) : undefined;
    const myRooms = params.roomAssignments
      .filter((ra) => ra.passengerId === p.id && String(ra.status).toUpperCase() !== "CANCELLED")
      .map((ra) => {
        const room = roomMap.get(ra.roomId);
        const hotel = room ? hotelMap.get(room.hotelId) : undefined;
        return `${hotel ? `${hotel.name} ` : ""}#${room?.roomNumber || ra.roomId} (${ra.checkInDate}→${ra.checkOutDate})`;
      });
    const myBuses = params.busAssignments
      .filter((ba) => ba.passengerId === p.id && String(ba.status).toUpperCase() !== "CANCELLED")
      .map((ba) => {
        const bus = busMap.get(ba.busId);
        return `${bus?.code || `BUS-${ba.busId}`}${ba.seatNumber ? ` Seat ${ba.seatNumber}` : ""} (${ba.routeLabel})`;
      });
    const myFlights = grp
      ? params.flights
          .filter((f) => f.groupId === grp.id && String(f.status).toUpperCase() !== "CANCELLED")
          .map((f) => `${f.direction === "ARRIVAL" ? "ARR" : "DEP"} ${f.flightNumber} ${f.originAirport}-${f.destinationAirport}`)
      : [];
    const hhr = p.hhrPassengerId != null ? hhrMap.get(p.hhrPassengerId) : undefined;
    const hhrInfo = hhr
      ? `${hhr.bookingCode}${hhr.ticketNumber ? ` · ${hhr.ticketNumber}` : ""}${hhr.seatNumber ? ` · Seat ${hhr.seatNumber}` : ""}`
      : "";

    return {
      passengerId: p.id,
      fullName: p.fullName,
      gender: p.gender || "—",
      nationality: p.nationality || "—",
      passportNumber: p.passportNumber || "MISSING",
      passportExpiry: p.passportExpiry || "—",
      visaNumber: p.visaNumber || "—",
      phone: p.phone || "—",
      status: p.status,
      groupCode: grp?.groupCode || "UNASSIGNED",
      groupName: grp?.name || "Unassigned",
      roomLabels: myRooms.join("; ") || "Unassigned",
      busLabels: myBuses.join("; ") || "Unassigned",
      flightLabels: myFlights.join("; ") || "—",
      hhrInfo: hhrInfo || "—",
      specialNeeds: p.specialNeeds || "",
    };
  });
}

export interface TodayOpsSummary {
  date: string;
  activeGroups: number;
  totalPassengers: number;
  unassignedPassengers: number;
  missingPassportCount: number;
  arrivalsToday: UmrahFlight[];
  departuresToday: UmrahFlight[];
  checkInsToday: UmrahHotelStay[];
  checkOutsToday: UmrahHotelStay[];
  occupiedBedsToday: number;
  totalRoomCapacity: number;
  busSeatsUsedToday: number;
  totalBusCapacity: number;
  totalCostIdr: number;
  costsByCategory: Array<{ category: string; totalIdr: number; count: number }>;
  costsByCurrency: Array<{ currency: string; total: number }>;
}

export function buildTodayOpsSummary(params: {
  todayDate: string;
  groups: UmrahGroup[];
  passengers: UmrahPassenger[];
  stays: UmrahHotelStay[];
  rooms: UmrahRoom[];
  roomAssignments: UmrahRoomAssignment[];
  flights: UmrahFlight[];
  buses: UmrahBus[];
  busAssignments: UmrahBusAssignment[];
  costs: UmrahOperationalCost[];
}): TodayOpsSummary {
  const { todayDate, groups, passengers, stays, rooms, roomAssignments, flights, buses, busAssignments, costs } = params;
  const activeGroups = groups.filter((g) => !["CANCELLED", "COMPLETED"].includes(String(g.status).toUpperCase())).length;
  const activePax = passengers.filter((p) => String(p.status).toUpperCase() !== "CANCELLED");
  const unassignedPassengers = activePax.filter((p) => p.groupId == null).length;
  const missingPassportCount = activePax.filter((p) => !String(p.passportNumber || "").trim()).length;

  const activeFlights = flights.filter((f) => String(f.status).toUpperCase() !== "CANCELLED");
  const arrivalsToday = activeFlights.filter(
    (f) => String(f.direction).toUpperCase() === "ARRIVAL" && String(f.scheduledAt).slice(0, 10) === todayDate
  );
  const departuresToday = activeFlights.filter(
    (f) => String(f.direction).toUpperCase() === "DEPARTURE" && String(f.scheduledAt).slice(0, 10) === todayDate
  );

  const activeStays = stays.filter((s) => String(s.status).toUpperCase() !== "CANCELLED");
  const checkInsToday = activeStays.filter((s) => s.checkInDate === todayDate);
  const checkOutsToday = activeStays.filter((s) => s.checkOutDate === todayDate);

  const totalRoomCapacity = rooms
    .filter((r) => String(r.status).toUpperCase() !== "OUT_OF_SERVICE")
    .reduce((s, r) => s + Math.max(0, Number(r.capacity) || 0), 0);
  const occupiedBedsToday = roomAssignments.filter(
    (a) =>
      String(a.status).toUpperCase() !== "CANCELLED" &&
      a.checkInDate <= todayDate &&
      a.checkOutDate > todayDate
  ).length;

  const totalBusCapacity = buses
    .filter((b) => String(b.status).toUpperCase() === "ACTIVE")
    .reduce((s, b) => s + Math.max(0, Number(b.capacity) || 0), 0);
  const busSeatsUsedToday = busAssignments
    .filter(
      (ba) =>
        String(ba.status).toUpperCase() !== "CANCELLED" &&
        String(ba.departureAt).slice(0, 10) === todayDate
    )
    .reduce((s, ba) => s + Math.max(1, Number(ba.paxCount) || 1), 0);

  const catMap = new Map<string, { totalIdr: number; count: number }>();
  const ccyMap = new Map<string, number>();
  let totalCostIdr = 0;
  for (const c of costs) {
    if (String(c.paymentStatus).toUpperCase() === "CANCELLED") continue;
    const base = Number(c.baseAmountIdr) || 0;
    const amt = Number(c.amount) || 0;
    const cat = String(c.category || "OTHER").toUpperCase();
    const cur = String(c.currency || "SAR").toUpperCase();
    totalCostIdr += base;
    const prevCat = catMap.get(cat) || { totalIdr: 0, count: 0 };
    prevCat.totalIdr += base;
    prevCat.count += 1;
    catMap.set(cat, prevCat);
    ccyMap.set(cur, (ccyMap.get(cur) || 0) + amt);
  }

  return {
    date: todayDate,
    activeGroups,
    totalPassengers: activePax.length,
    unassignedPassengers,
    missingPassportCount,
    arrivalsToday,
    departuresToday,
    checkInsToday,
    checkOutsToday,
    occupiedBedsToday,
    totalRoomCapacity,
    busSeatsUsedToday,
    totalBusCapacity,
    totalCostIdr: Math.round(totalCostIdr * 100) / 100,
    costsByCategory: Array.from(catMap.entries()).map(([category, v]) => ({
      category,
      totalIdr: Math.round(v.totalIdr * 100) / 100,
      count: v.count,
    })),
    costsByCurrency: Array.from(ccyMap.entries()).map(([currency, total]) => ({
      currency,
      total: Math.round(total * 100) / 100,
    })),
  };
}

/** Neutralizes spreadsheet formula injection before quoting CSV fields. */
export function csvCell(value: unknown): string {
  let s = String(value ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export function manifestRowsToCsv(rows: ManifestRow[]): string {
  const headers = [
    "Group Code",
    "Group Name",
    "Full Name",
    "Gender",
    "Nationality",
    "Passport No",
    "Passport Expiry",
    "Visa No",
    "Phone",
    "Status",
    "Hotel & Room",
    "Bus & Seat",
    "Flights",
    "HHR Rail",
    "Special Needs",
  ];
  const lines = [
    headers.map(csvCell).join(","),
    ...rows.map((r) =>
      [
        r.groupCode,
        r.groupName,
        r.fullName,
        r.gender,
        r.nationality,
        r.passportNumber,
        r.passportExpiry,
        r.visaNumber,
        r.phone,
        r.status,
        r.roomLabels,
        r.busLabels,
        r.flightLabels,
        r.hhrInfo,
        r.specialNeeds,
      ]
        .map(csvCell)
        .join(",")
    ),
  ];
  return lines.join("\n");
}
