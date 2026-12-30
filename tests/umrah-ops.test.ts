import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ROOM_TYPE_DEFAULT_CAPACITY,
  buildGroupManifestRows,
  buildTodayOpsSummary,
  computePeakRoomOccupancy,
  csvCell,
  dateRangesOverlap,
  manifestRowsToCsv,
  validateBusAssignment,
  validateRoomAssignment,
  type UmrahBus,
  type UmrahBusAssignment,
  type UmrahFlight,
  type UmrahGroup,
  type UmrahHotel,
  type UmrahHotelStay,
  type UmrahOperationalCost,
  type UmrahPassenger,
  type UmrahRoom,
  type UmrahRoomAssignment,
} from "../src/lib/umrah-ops";
import { ERP_NAV_GROUPS, resolveActiveNav } from "../src/lib/erp-nav";

describe("Umrah Operations — Date Overlap & Room Capacity Engine", () => {
  it("treats date ranges as half-open [checkIn, checkOut)", () => {
    assert.equal(dateRangesOverlap("2026-05-01", "2026-05-05", "2026-05-04", "2026-05-08"), true);
    assert.equal(dateRangesOverlap("2026-05-01", "2026-05-05", "2026-05-05", "2026-05-09"), false);
    assert.equal(dateRangesOverlap("2026-05-05", "2026-05-09", "2026-05-01", "2026-05-05"), false);
  });

  it("computes peak occupancy with check-out processed before check-in on the same day", () => {
    const peak = computePeakRoomOccupancy([
      { checkInDate: "2026-05-01", checkOutDate: "2026-05-05" },
      { checkInDate: "2026-05-01", checkOutDate: "2026-05-05" },
      { checkInDate: "2026-05-05", checkOutDate: "2026-05-09" },
      { checkInDate: "2026-05-05", checkOutDate: "2026-05-09" },
    ]);
    assert.equal(peak, 2);

    const peakWithOverlap = computePeakRoomOccupancy(
      [
        { checkInDate: "2026-05-01", checkOutDate: "2026-05-06" },
        { checkInDate: "2026-05-01", checkOutDate: "2026-05-06" },
      ],
      { checkInDate: "2026-05-05", checkOutDate: "2026-05-08" }
    );
    assert.equal(peakWithOverlap, 3);
  });

  it("allows filling a Quad room up to 4 pax and rejects the 5th overlapping pax", () => {
    const room = { id: 10, roomNumber: "401", capacity: ROOM_TYPE_DEFAULT_CAPACITY.Quad, status: "AVAILABLE" };
    const stay = { id: 1, checkInDate: "2026-05-01", checkOutDate: "2026-05-06", status: "CONFIRMED" };
    const existing: UmrahRoomAssignment[] = [1, 2, 3].map((paxId, idx) => ({
      id: idx + 1,
      stayId: 1,
      roomId: 10,
      groupId: 1,
      passengerId: paxId,
      checkInDate: "2026-05-01",
      checkOutDate: "2026-05-06",
      actualCheckInAt: null,
      actualCheckOutAt: null,
      status: "ASSIGNED",
    }));

    const fourth = validateRoomAssignment({
      room,
      stay,
      passengerId: 4,
      checkInDate: "2026-05-01",
      checkOutDate: "2026-05-06",
      existingAssignments: existing,
    });
    assert.equal(fourth.ok, true);
    if (fourth.ok) assert.equal(fourth.peakAfter, 4);

    const withFour: UmrahRoomAssignment[] = [
      ...existing,
      {
        id: 4,
        stayId: 1,
        roomId: 10,
        groupId: 1,
        passengerId: 4,
        checkInDate: "2026-05-01",
        checkOutDate: "2026-05-06",
        actualCheckInAt: null,
        actualCheckOutAt: null,
        status: "ASSIGNED",
      },
    ];
    const fifth = validateRoomAssignment({
      room,
      stay,
      passengerId: 5,
      checkInDate: "2026-05-02",
      checkOutDate: "2026-05-05",
      existingAssignments: withFour,
    });
    assert.equal(fifth.ok, false);
    if (!fifth.ok) assert.match(fifth.error, /capacity \(4\)/i);
  });

  it("rejects overlapping room assignments for the same passenger across different rooms/hotels", () => {
    const stay = { id: 2, checkInDate: "2026-05-01", checkOutDate: "2026-05-10", status: "CONFIRMED" };
    const existing: UmrahRoomAssignment[] = [
      {
        id: 100,
        stayId: 1,
        roomId: 1, // Makkah room
        groupId: 1,
        passengerId: 42,
        checkInDate: "2026-05-01",
        checkOutDate: "2026-05-06",
        actualCheckInAt: null,
        actualCheckOutAt: null,
        status: "ASSIGNED",
      },
    ];
    const overlap = validateRoomAssignment({
      room: { id: 2, roomNumber: "202", capacity: 2, status: "AVAILABLE" },
      stay,
      passengerId: 42,
      checkInDate: "2026-05-05",
      checkOutDate: "2026-05-09",
      existingAssignments: existing,
    });
    assert.equal(overlap.ok, false);
    if (!overlap.ok) assert.match(overlap.error, /overlapping room assignment/i);

    // Back-to-back check-out Makkah -> check-in Madinah on 2026-05-06 is allowed
    const backToBack = validateRoomAssignment({
      room: { id: 2, roomNumber: "202", capacity: 2, status: "AVAILABLE" },
      stay,
      passengerId: 42,
      checkInDate: "2026-05-06",
      checkOutDate: "2026-05-10",
      existingAssignments: existing,
    });
    assert.equal(backToBack.ok, true);
  });

  it("rejects assignments outside hotel stay dates or on out-of-service rooms", () => {
    const stay = { id: 3, checkInDate: "2026-05-05", checkOutDate: "2026-05-09", status: "CONFIRMED" };
    const outside = validateRoomAssignment({
      room: { id: 5, roomNumber: "505", capacity: 2, status: "AVAILABLE" },
      stay,
      passengerId: 9,
      checkInDate: "2026-05-04",
      checkOutDate: "2026-05-09",
      existingAssignments: [],
    });
    assert.equal(outside.ok, false);
    if (!outside.ok) assert.match(outside.error, /stay dates/i);

    const oos = validateRoomAssignment({
      room: { id: 5, roomNumber: "505", capacity: 2, status: "OUT_OF_SERVICE" },
      stay,
      passengerId: 9,
      checkInDate: "2026-05-05",
      checkOutDate: "2026-05-08",
      existingAssignments: [],
    });
    assert.equal(oos.ok, false);
    if (!oos.ok) assert.match(oos.error, /out of service/i);
  });
});

describe("Umrah Operations — Bus Capacity & Manifest Engine", () => {
  const bus: UmrahBus = {
    id: 1,
    code: "BUS-01",
    plateNumber: "KSA-1234",
    operatorName: "Al Haram Transport",
    vendorPartyId: null,
    capacity: 45,
    driverName: "Tariq",
    driverPhone: "+966500000001",
    busType: "Coach",
    status: "ACTIVE",
    notes: null,
  };

  it("enforces bus capacity cap and blocks duplicate passenger/seat on the same day", () => {
    const existing: UmrahBusAssignment[] = [
      {
        id: 1,
        busId: 1,
        groupId: 1,
        passengerId: 10,
        routeLabel: "JED → Makkah",
        departureAt: "2026-05-01T14:00",
        seatNumber: "1A",
        paxCount: 40,
        status: "ASSIGNED",
        notes: null,
      },
    ];

    const valid = validateBusAssignment({
      bus,
      groupId: 1,
      passengerId: 11,
      routeLabel: "JED → Makkah",
      departureAt: "2026-05-01T14:00",
      seatNumber: "2A",
      paxCount: 5,
      existingAssignments: existing,
    });
    assert.equal(valid.ok, true);
    if (valid.ok) assert.equal(valid.remainingAfter, 0);

    const overflow = validateBusAssignment({
      bus,
      groupId: 1,
      passengerId: 12,
      routeLabel: "JED → Makkah",
      departureAt: "2026-05-01T14:00",
      seatNumber: "3A",
      paxCount: 6,
      existingAssignments: existing,
    });
    assert.equal(overflow.ok, false);
    if (!overflow.ok) assert.match(overflow.error, /capacity \(45\) exceeded/i);

    const dupPax = validateBusAssignment({
      bus,
      groupId: 1,
      passengerId: 10,
      routeLabel: "JED → Makkah",
      departureAt: "2026-05-01T18:00",
      paxCount: 1,
      existingAssignments: existing,
    });
    assert.equal(dupPax.ok, false);
    if (!dupPax.ok) assert.match(dupPax.error, /already assigned/i);

    const dupSeat = validateBusAssignment({
      bus,
      groupId: 1,
      passengerId: 13,
      routeLabel: "JED → Makkah",
      departureAt: "2026-05-01T14:00",
      seatNumber: "1a",
      paxCount: 1,
      existingAssignments: existing,
    });
    assert.equal(dupSeat.ok, false);
    if (!dupSeat.ok) assert.match(dupSeat.error, /already taken/i);
  });

  it("builds traceable manifest rows with HHR links and neutralizes CSV formula injection", () => {
    const groups: UmrahGroup[] = [
      {
        id: 1,
        groupCode: "UMR-2026-01",
        name: "Syawal Group A",
        bookingId: 101,
        clientPartyId: null,
        shirkaId: null,
        hhrBookingId: 5,
        departureDate: "2026-05-01",
        returnDate: "2026-05-12",
        paxTarget: 2,
        leaderName: "Ust. Hasan",
        leaderPhone: null,
        status: "CONFIRMED",
        notes: null,
      },
    ];
    const passengers: UmrahPassenger[] = [
      {
        id: 7,
        groupId: 1,
        bookingId: 101,
        hhrPassengerId: 99,
        firestoreManifestId: null,
        fullName: "=CMD|' /C calc'!A0",
        passportNumber: "C1234567",
        passportExpiry: "2030-01-01",
        visaNumber: "V-999",
        gender: "M",
        nationality: "IDN",
        phone: "+628111111",
        roomPreference: "Quad",
        specialNeeds: "Wheelchair",
        status: "CONFIRMED",
      },
    ];
    const hotels: UmrahHotel[] = [
      {
        id: 3,
        name: "Pullman Zamzam",
        city: "Makkah",
        vendorPartyId: null,
        stars: 5,
        distance: "50m",
        area: "Clock Tower",
        address: null,
        checkInTime: "16:00",
        checkOutTime: "12:00",
        status: "ACTIVE",
      },
    ];
    const rooms: UmrahRoom[] = [
      { id: 10, hotelId: 3, roomNumber: "1204", roomType: "Quad", capacity: 4, floor: "12", genderPolicy: "M", status: "AVAILABLE" },
    ];
    const roomAssignments: UmrahRoomAssignment[] = [
      {
        id: 1,
        stayId: 1,
        roomId: 10,
        groupId: 1,
        passengerId: 7,
        checkInDate: "2026-05-01",
        checkOutDate: "2026-05-06",
        actualCheckInAt: null,
        actualCheckOutAt: null,
        status: "CHECKED_IN",
      },
    ];
    const flights: UmrahFlight[] = [
      {
        id: 1,
        groupId: 1,
        bookingId: 101,
        direction: "ARRIVAL",
        flightNumber: "SV819",
        airline: "Saudia",
        originAirport: "CGK",
        destinationAirport: "JED",
        scheduledAt: "2026-05-01T12:30",
        actualAt: null,
        terminal: "1",
        gate: "A2",
        paxCount: 2,
        meetingPoint: "Gate 3",
        handlerName: "Budi",
        handlerPhone: null,
        status: "SCHEDULED",
        notes: null,
      },
    ];
    const rows = buildGroupManifestRows({
      groupId: 1,
      groups,
      passengers,
      hotels,
      rooms,
      roomAssignments,
      buses: [bus],
      busAssignments: [
        {
          id: 1,
          busId: 1,
          groupId: 1,
          passengerId: 7,
          routeLabel: "JED → Makkah",
          departureAt: "2026-05-01T14:00",
          seatNumber: "4B",
          paxCount: 1,
          status: "ASSIGNED",
          notes: null,
        },
      ],
      flights,
      hhrPassengers: [
        {
          id: 99,
          hhrBookingId: 5,
          bookingCode: "HHR-8899",
          fullName: "Ahmad",
          passportNumber: "C1234567",
          nationality: "IDN",
          gender: "M",
          seatNumber: "14C",
          pnr: "PNR77",
          ticketNumber: "TKT-0099",
          route: "Makkah → Madinah",
          departureDate: "2026-05-06",
        },
      ],
    });
    assert.equal(rows.length, 1);
    assert.match(rows[0].roomLabels, /Pullman Zamzam #1204/);
    assert.match(rows[0].busLabels, /BUS-01 Seat 4B/);
    assert.match(rows[0].flightLabels, /ARR SV819 CGK-JED/);
    assert.match(rows[0].hhrInfo, /HHR-8899 · TKT-0099 · Seat 14C/);

    assert.equal(csvCell("=1+1"), `"'=1+1"`);
    assert.equal(csvCell("+SUM(A1)"), `"'+SUM(A1)"`);
    const csv = manifestRowsToCsv(rows);
    assert.ok(csv.includes(`"'=CMD|' /C calc'!A0"`));
  });

  it("summarizes Today operations KPIs and multi-currency operational costs accurately", () => {
    const groups: UmrahGroup[] = [
      {
        id: 1,
        groupCode: "G1",
        name: "Group 1",
        bookingId: null,
        clientPartyId: null,
        shirkaId: null,
        hhrBookingId: null,
        departureDate: "2026-05-01",
        returnDate: "2026-05-10",
        paxTarget: 10,
        leaderName: null,
        leaderPhone: null,
        status: "IN_SAUDI",
        notes: null,
      },
    ];
    const passengers: UmrahPassenger[] = [
      {
        id: 1,
        groupId: 1,
        bookingId: null,
        hhrPassengerId: null,
        firestoreManifestId: null,
        fullName: "A",
        passportNumber: "P1",
        passportExpiry: null,
        visaNumber: null,
        gender: "M",
        nationality: "IDN",
        phone: null,
        roomPreference: null,
        specialNeeds: null,
        status: "CONFIRMED",
      },
      {
        id: 2,
        groupId: null,
        bookingId: null,
        hhrPassengerId: null,
        firestoreManifestId: null,
        fullName: "B",
        passportNumber: null,
        passportExpiry: null,
        visaNumber: null,
        gender: "F",
        nationality: "IDN",
        phone: null,
        roomPreference: null,
        specialNeeds: null,
        status: "REGISTERED",
      },
    ];
    const stays: UmrahHotelStay[] = [
      {
        id: 1,
        groupId: 1,
        hotelId: 1,
        bookingId: null,
        city: "Makkah",
        checkInDate: "2026-05-01",
        checkOutDate: "2026-05-05",
        actualCheckInAt: null,
        actualCheckOutAt: null,
        confirmationNumber: null,
        status: "CONFIRMED",
        notes: null,
      },
    ];
    const rooms: UmrahRoom[] = [
      { id: 1, hotelId: 1, roomNumber: "101", roomType: "Quad", capacity: 4, floor: null, genderPolicy: "ANY", status: "AVAILABLE" },
    ];
    const costs: UmrahOperationalCost[] = [
      {
        id: 1,
        groupId: 1,
        bookingId: null,
        vendorPartyId: null,
        category: "HOTEL",
        description: "Makkah hotel",
        currency: "SAR",
        amount: 1000,
        fxRateToIdr: 4200,
        baseAmountIdr: 4200000,
        costDate: "2026-05-01",
        paymentStatus: "COMMITTED",
        reference: null,
        notes: null,
      },
      {
        id: 2,
        groupId: 1,
        bookingId: null,
        vendorPartyId: null,
        category: "BUS",
        description: "Cancelled bus",
        currency: "SAR",
        amount: 500,
        fxRateToIdr: 4200,
        baseAmountIdr: 2100000,
        costDate: "2026-05-01",
        paymentStatus: "CANCELLED",
        reference: null,
        notes: null,
      },
    ];
    const summary = buildTodayOpsSummary({
      todayDate: "2026-05-01",
      groups,
      passengers,
      stays,
      rooms,
      roomAssignments: [
        {
          id: 1,
          stayId: 1,
          roomId: 1,
          groupId: 1,
          passengerId: 1,
          checkInDate: "2026-05-01",
          checkOutDate: "2026-05-05",
          actualCheckInAt: null,
          actualCheckOutAt: null,
          status: "CHECKED_IN",
        },
      ],
      flights: [],
      buses: [bus],
      busAssignments: [
        {
          id: 1,
          busId: 1,
          groupId: 1,
          passengerId: null,
          routeLabel: "JED → Makkah",
          departureAt: "2026-05-01T10:00",
          seatNumber: null,
          paxCount: 12,
          status: "ASSIGNED",
          notes: null,
        },
      ],
      costs,
    });

    assert.equal(summary.activeGroups, 1);
    assert.equal(summary.totalPassengers, 2);
    assert.equal(summary.unassignedPassengers, 1);
    assert.equal(summary.missingPassportCount, 1);
    assert.equal(summary.checkInsToday.length, 1);
    assert.equal(summary.occupiedBedsToday, 1);
    assert.equal(summary.totalRoomCapacity, 4);
    assert.equal(summary.busSeatsUsedToday, 12);
    assert.equal(summary.totalBusCapacity, 45);
    assert.equal(summary.totalCostIdr, 4200000);
  });
});

describe("Umrah Operations — Reversible Migration, Navigation & Security Checks", () => {
  it("provides a complete reversible rollback script for every created umrah_* table", () => {
    const up = readFileSync(resolve(process.cwd(), "migrations/0002_umrah_operations.sql"), "utf8");
    const down = readFileSync(resolve(process.cwd(), "migrations/0002_umrah_operations_rollback.sql"), "utf8");
    const createdTables = [...up.matchAll(/CREATE TABLE IF NOT EXISTS public\.(umrah_[a-z_]+)/g)].map((m) => m[1]);
    assert.ok(createdTables.length >= 11, `Expected >= 11 umrah_* tables, got ${createdTables.length}`);
    for (const table of createdTables) {
      assert.match(down, new RegExp(`DROP TABLE IF EXISTS public\\.${table}\\b`), `Missing rollback for ${table}`);
    }
    assert.doesNotMatch(down, /DROP TABLE IF EXISTS public\.(bookings|parties|payments|hhr_)/i);
  });

  it("mounts /umrah after requireAuth & blockViewerWrites and preserves HHR OCR/QR/reconciliation routes", () => {
    const apiSource = readFileSync(resolve(process.cwd(), "src/server/api.ts"), "utf8");
    const authIdx = apiSource.indexOf("apiRouter.use(requireAuth)");
    const viewerIdx = apiSource.indexOf("apiRouter.use(blockViewerWrites)");
    const umrahIdx = apiSource.indexOf("apiRouter.use('/umrah', umrahRouter)");
    assert.ok(authIdx > 0 && viewerIdx > authIdx && umrahIdx > viewerIdx);
    assert.match(apiSource, /\/hhr\/import/);
    assert.match(apiSource, /\/hhr\/qr\/extract/);
    assert.match(apiSource, /\/hhr\/ocr\/extract/);
    assert.match(apiSource, /\/hhr\/reconcile/);
  });

  it("maps /umrah cleanly inside the Umrah nav group without removing legacy routes", () => {
    const umrahGroup = ERP_NAV_GROUPS.find((g) => g.id === "umrah");
    assert.ok(umrahGroup);
    assert.equal(umrahGroup.defaultPath, "/umrah");
    assert.equal(resolveActiveNav("umrah").group.id, "umrah");
    assert.equal(resolveActiveNav("visa").group.id, "umrah");
    assert.equal(resolveActiveNav("la-b2b").group.id, "umrah");
    assert.equal(resolveActiveNav("la-b2b-boarding-pass").group.id, "umrah");
  });
});
