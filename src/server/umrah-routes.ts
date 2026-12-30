import { Router } from 'express';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db } from '../db/index.ts';
import {
  bookings,
  hhrBookings,
  hhrPassengers,
  hhrTickets,
  parties,
  umrahBusAssignments,
  umrahBuses,
  umrahFlights,
  umrahGroups,
  umrahHotelStays,
  umrahHotels,
  umrahOperationalCosts,
  umrahPassengers,
  umrahRoomAssignments,
  umrahRooms,
  umrahShirkas,
} from '../db/schema.ts';
import { getSettings } from '../lib/finance.ts';
import { DEFAULT_HOTEL_MASTER } from '../lib/hotel-master.ts';
import {
  ROOM_TYPE_DEFAULT_CAPACITY,
  UMRAH_COST_CATEGORIES,
  UMRAH_ROOM_TYPES,
  isValidIsoDate,
  validateBusAssignment,
  validateRoomAssignment,
  type UmrahRoomType,
} from '../lib/umrah-ops.ts';
import { getVerifiedActor, requireRole } from '../middleware/auth.ts';
import { extractRequestId, logSecurityEvent } from '../lib/security-log.ts';

export const umrahRouter = Router();

let umrahInitPromise: Promise<void> | null = null;

function parseId(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function cleanText(raw: unknown, max: number): string | null {
  const s = String(raw ?? '').trim();
  return s ? s.slice(0, max) : null;
}

function isoDateOrNull(raw: unknown): string | null {
  const s = String(raw ?? '').trim().slice(0, 10);
  return isValidIsoDate(s) ? s : null;
}

function parseTimestamp(raw: unknown): Date | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '';
  if (d instanceof Date) return d.toISOString();
  return String(d);
}

const REQUIRED_UMRAH_TABLES = [
  'umrah_shirkas',
  'umrah_groups',
  'umrah_passengers',
  'umrah_hotels',
  'umrah_hotel_stays',
  'umrah_rooms',
  'umrah_room_assignments',
  'umrah_flights',
  'umrah_buses',
  'umrah_bus_assignments',
  'umrah_operational_costs',
] as const;

async function checkMissingUmrahTables(): Promise<string[]> {
  const result = await db.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name LIKE 'umrah_%'
  `);
  const existing = new Set<string>(
    ((result as any)?.rows || []).map((r: any) => String(r.table_name || ''))
  );
  return REQUIRED_UMRAH_TABLES.filter((t) => !existing.has(t));
}

/**
 * Idempotently ensures Umrah Operations tables exist (skipping DDL when already
 * provisioned) and seeds umrah_hotels from existing app_settings.hotel_master
 * or DEFAULT_HOTEL_MASTER if empty.
 */
export async function ensureUmrahSchema(): Promise<void> {
  if (!umrahInitPromise) {
    umrahInitPromise = (async () => {
      const missing = await checkMissingUmrahTables();
      if (missing.length > 0) {
        const migrationCandidates = [
          resolve(process.cwd(), 'migrations/0002_umrah_operations.sql'),
          resolve(process.cwd(), '../migrations/0002_umrah_operations.sql'),
        ];
        let ddl = '';
        for (const candidate of migrationCandidates) {
          try {
            ddl = readFileSync(candidate, 'utf8');
            if (ddl.trim()) break;
          } catch {
            // Try next candidate path
          }
        }
        if (!ddl.trim()) {
          throw new Error(
            `Umrah Operations schema is incomplete (missing: ${missing.join(', ')}) and migration 0002_umrah_operations.sql was not found.`
          );
        }
        await db.execute(sql.raw(ddl));
      }

      // Seed hotels once from existing master catalog if empty (non-destructive)
      try {
        const existingHotels = await db.select({ id: umrahHotels.id }).from(umrahHotels).limit(1);
        if (existingHotels.length === 0) {
          let masterList = DEFAULT_HOTEL_MASTER;
          try {
            const settings = await getSettings();
            if (Array.isArray(settings.hotelMaster) && settings.hotelMaster.length > 0) {
              masterList = settings.hotelMaster;
            }
          } catch {
            masterList = DEFAULT_HOTEL_MASTER;
          }
          for (const h of masterList.slice(0, 200)) {
            await db
              .insert(umrahHotels)
              .values({
                name: String(h.name).slice(0, 180),
                city: String(h.city || 'Makkah').slice(0, 60),
                stars: typeof h.stars === 'number' ? h.stars : null,
                distance: h.distance ? String(h.distance).slice(0, 100) : null,
                area: h.area ? String(h.area).slice(0, 100) : null,
                status: 'ACTIVE',
              })
              .onConflictDoNothing();
          }
        }
      } catch (seedErr) {
        console.warn('Umrah hotel catalog seed skipped:', seedErr);
      }
    })().catch((err) => {
      umrahInitPromise = null;
      throw err;
    });
  }
  return umrahInitPromise;
}

class UmrahHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendError(res: any, err: unknown, fallback: string) {
  if (err instanceof UmrahHttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  const pgCode = (err as any)?.code || (err as any)?.cause?.code;
  if (pgCode === '23505') {
    return res.status(409).json({ error: 'Duplicate code or record already exists.' });
  }
  if (pgCode === '23503') {
    return res.status(400).json({ error: 'Referenced record not found or still in use.' });
  }
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
}

// ---------------------------------------------------------------------------
// OVERVIEW (reuses existing bookings, parties, and HHR tables read-only)
// ---------------------------------------------------------------------------
umrahRouter.get('/overview', async (_req, res) => {
  try {
    await ensureUmrahSchema();
    const [
      shirkas,
      groups,
      passengers,
      hotels,
      stays,
      rooms,
      roomAssignments,
      flights,
      buses,
      busAssignments,
      costs,
      bookingRows,
      partyRows,
      hhrBookingRows,
      hhrPaxRows,
      hhrTicketRows,
    ] = await Promise.all([
      db.select().from(umrahShirkas).orderBy(asc(umrahShirkas.name)),
      db.select().from(umrahGroups).orderBy(desc(umrahGroups.departureDate), desc(umrahGroups.id)),
      db.select().from(umrahPassengers).orderBy(asc(umrahPassengers.fullName)),
      db.select().from(umrahHotels).orderBy(asc(umrahHotels.city), asc(umrahHotels.name)),
      db.select().from(umrahHotelStays).orderBy(asc(umrahHotelStays.checkInDate)),
      db.select().from(umrahRooms).orderBy(asc(umrahRooms.hotelId), asc(umrahRooms.roomNumber)),
      db.select().from(umrahRoomAssignments).orderBy(asc(umrahRoomAssignments.checkInDate)),
      db.select().from(umrahFlights).orderBy(asc(umrahFlights.scheduledAt)),
      db.select().from(umrahBuses).orderBy(asc(umrahBuses.code)),
      db.select().from(umrahBusAssignments).orderBy(asc(umrahBusAssignments.departureAt)),
      db.select().from(umrahOperationalCosts).orderBy(desc(umrahOperationalCosts.costDate), desc(umrahOperationalCosts.id)),
      db
        .select({
          id: bookings.id,
          reference: bookings.reference,
          service: bookings.service,
          description: bookings.description,
          clientId: bookings.clientId,
          vendorId: bookings.vendorId,
          clientCurrency: bookings.clientCurrency,
          vendorCurrency: bookings.vendorCurrency,
          sell: bookings.sell,
          hpp: bookings.hpp,
          status: bookings.status,
          invoiceDate: bookings.invoiceDate,
        })
        .from(bookings)
        .orderBy(desc(bookings.id)),
      db
        .select({ id: parties.id, name: parties.name, code: parties.code, kind: parties.kind })
        .from(parties)
        .orderBy(asc(parties.name)),
      db
        .select({
          id: hhrBookings.id,
          bookingCode: hhrBookings.bookingCode,
          route: hhrBookings.route,
          departureDate: hhrBookings.departureDate,
          totalSeats: hhrBookings.totalSeats,
          status: hhrBookings.status,
        })
        .from(hhrBookings)
        .orderBy(desc(hhrBookings.id)),
      db.select().from(hhrPassengers).orderBy(asc(hhrPassengers.fullName)),
      db
        .select({
          hhrPassengerId: hhrTickets.hhrPassengerId,
          ticketNumber: hhrTickets.ticketNumber,
          route: hhrTickets.route,
          departureDate: hhrTickets.departureDate,
        })
        .from(hhrTickets),
    ]);

    const hhrBkMap = new Map(hhrBookingRows.map((b) => [b.id, b]));
    const hhrTkMap = new Map<number, { ticketNumber: string; route: string | null; departureDate: string | null }>();
    for (const tk of hhrTicketRows) {
      if (tk.hhrPassengerId != null && !hhrTkMap.has(tk.hhrPassengerId)) {
        hhrTkMap.set(tk.hhrPassengerId, {
          ticketNumber: tk.ticketNumber,
          route: tk.route,
          departureDate: tk.departureDate,
        });
      }
    }

    const hhrPassengersRef = hhrPaxRows.map((hp) => {
      const bk = hhrBkMap.get(hp.hhrBookingId);
      const tk = hhrTkMap.get(hp.id);
      return {
        id: hp.id,
        hhrBookingId: hp.hhrBookingId,
        bookingCode: bk?.bookingCode || `HHR-${hp.hhrBookingId}`,
        fullName: hp.fullName,
        passportNumber: hp.passportNumber,
        nationality: hp.nationality,
        gender: hp.gender,
        seatNumber: hp.seatNumber,
        pnr: hp.pnr,
        ticketNumber: tk?.ticketNumber || null,
        route: tk?.route || bk?.route || null,
        departureDate: tk?.departureDate || bk?.departureDate || null,
      };
    });

    res.json({
      shirkas,
      groups,
      passengers,
      hotels,
      stays: stays.map((s) => ({
        ...s,
        actualCheckInAt: s.actualCheckInAt ? fmtDate(s.actualCheckInAt) : null,
        actualCheckOutAt: s.actualCheckOutAt ? fmtDate(s.actualCheckOutAt) : null,
      })),
      rooms,
      roomAssignments: roomAssignments.map((a) => ({
        ...a,
        actualCheckInAt: a.actualCheckInAt ? fmtDate(a.actualCheckInAt) : null,
        actualCheckOutAt: a.actualCheckOutAt ? fmtDate(a.actualCheckOutAt) : null,
      })),
      flights: flights.map((f) => ({
        ...f,
        scheduledAt: fmtDate(f.scheduledAt),
        actualAt: f.actualAt ? fmtDate(f.actualAt) : null,
      })),
      buses,
      busAssignments: busAssignments.map((ba) => ({
        ...ba,
        departureAt: fmtDate(ba.departureAt),
      })),
      costs,
      bookingsRef: bookingRows,
      partiesRef: partyRows,
      hhrBookingsRef: hhrBookingRows,
      hhrPassengersRef,
    });
  } catch (err) {
    sendError(res, err, 'Unable to load Umrah Operations data.');
  }
});

// ---------------------------------------------------------------------------
// SHIRKAS
// ---------------------------------------------------------------------------
umrahRouter.post('/shirkas', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const code = cleanText(b.code, 40)?.toUpperCase();
    const name = cleanText(b.name, 180);
    if (!code || !name) throw new UmrahHttpError(400, 'Shirka code and name are required.');
    const [row] = await db
      .insert(umrahShirkas)
      .values({
        code,
        name,
        vendorPartyId: parseId(b.vendorPartyId),
        licenseNumber: cleanText(b.licenseNumber, 80),
        contactName: cleanText(b.contactName, 140),
        contactPhone: cleanText(b.contactPhone, 40),
        city: cleanText(b.city, 80),
        country: cleanText(b.country, 80) || 'Saudi Arabia',
        status: b.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        notes: cleanText(b.notes, 2000),
      })
      .returning();
    res.status(201).json({ shirka: row });
  } catch (err) {
    sendError(res, err, 'Unable to create shirka.');
  }
});

umrahRouter.patch('/shirkas/:id', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid shirka ID.');
    const b = req.body || {};
    const [row] = await db
      .update(umrahShirkas)
      .set({
        ...(b.name !== undefined ? { name: cleanText(b.name, 180) || '' } : {}),
        ...(b.vendorPartyId !== undefined ? { vendorPartyId: parseId(b.vendorPartyId) } : {}),
        ...(b.licenseNumber !== undefined ? { licenseNumber: cleanText(b.licenseNumber, 80) } : {}),
        ...(b.contactName !== undefined ? { contactName: cleanText(b.contactName, 140) } : {}),
        ...(b.contactPhone !== undefined ? { contactPhone: cleanText(b.contactPhone, 40) } : {}),
        ...(b.city !== undefined ? { city: cleanText(b.city, 80) } : {}),
        ...(b.country !== undefined ? { country: cleanText(b.country, 80) } : {}),
        ...(b.status !== undefined ? { status: b.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' } : {}),
        ...(b.notes !== undefined ? { notes: cleanText(b.notes, 2000) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(umrahShirkas.id, id))
      .returning();
    if (!row) throw new UmrahHttpError(404, 'Shirka not found.');
    res.json({ shirka: row });
  } catch (err) {
    sendError(res, err, 'Unable to update shirka.');
  }
});

// ---------------------------------------------------------------------------
// GROUPS
// ---------------------------------------------------------------------------
umrahRouter.post('/groups', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const actor = getVerifiedActor(req);
    const b = req.body || {};
    const groupCode = cleanText(b.groupCode, 40)?.toUpperCase();
    const name = cleanText(b.name, 180);
    const departureDate = isoDateOrNull(b.departureDate);
    const returnDate = isoDateOrNull(b.returnDate);
    const paxTarget = Math.max(1, Math.min(2000, Math.floor(Number(b.paxTarget) || 1)));
    if (!groupCode || !name || !departureDate || !returnDate) {
      throw new UmrahHttpError(400, 'Group code, name, departure date, and return date are required.');
    }
    if (returnDate < departureDate) {
      throw new UmrahHttpError(400, 'Return date must be on or after departure date.');
    }
    const [row] = await db
      .insert(umrahGroups)
      .values({
        groupCode,
        name,
        bookingId: parseId(b.bookingId),
        clientPartyId: parseId(b.clientPartyId),
        shirkaId: parseId(b.shirkaId),
        hhrBookingId: parseId(b.hhrBookingId),
        departureDate,
        returnDate,
        paxTarget,
        leaderName: cleanText(b.leaderName, 140),
        leaderPhone: cleanText(b.leaderPhone, 40),
        status: ['PLANNED', 'CONFIRMED', 'IN_SAUDI', 'COMPLETED', 'CANCELLED'].includes(String(b.status))
          ? String(b.status)
          : 'PLANNED',
        notes: cleanText(b.notes, 2000),
      })
      .returning();
    logSecurityEvent({
      level: 'info',
      event: 'umrah.group.created',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetType: 'umrah_group',
      targetId: row.id,
      detail: { groupCode: row.groupCode },
    });
    res.status(201).json({ group: row });
  } catch (err) {
    sendError(res, err, 'Unable to create group.');
  }
});

umrahRouter.patch('/groups/:id', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid group ID.');
    const b = req.body || {};
    const dep = b.departureDate !== undefined ? isoDateOrNull(b.departureDate) : undefined;
    const ret = b.returnDate !== undefined ? isoDateOrNull(b.returnDate) : undefined;
    if (dep !== undefined && !dep) throw new UmrahHttpError(400, 'Invalid departure date.');
    if (ret !== undefined && !ret) throw new UmrahHttpError(400, 'Invalid return date.');
    const [existing] = await db.select().from(umrahGroups).where(eq(umrahGroups.id, id));
    if (!existing) throw new UmrahHttpError(404, 'Group not found.');
    const finalDep = dep || existing.departureDate;
    const finalRet = ret || existing.returnDate;
    if (finalRet < finalDep) {
      throw new UmrahHttpError(400, 'Return date must be on or after departure date.');
    }
    const [row] = await db
      .update(umrahGroups)
      .set({
        ...(b.name !== undefined ? { name: cleanText(b.name, 180) || existing.name } : {}),
        ...(b.bookingId !== undefined ? { bookingId: parseId(b.bookingId) } : {}),
        ...(b.clientPartyId !== undefined ? { clientPartyId: parseId(b.clientPartyId) } : {}),
        ...(b.shirkaId !== undefined ? { shirkaId: parseId(b.shirkaId) } : {}),
        ...(b.hhrBookingId !== undefined ? { hhrBookingId: parseId(b.hhrBookingId) } : {}),
        departureDate: finalDep,
        returnDate: finalRet,
        ...(b.paxTarget !== undefined
          ? { paxTarget: Math.max(1, Math.min(2000, Math.floor(Number(b.paxTarget) || 1))) }
          : {}),
        ...(b.leaderName !== undefined ? { leaderName: cleanText(b.leaderName, 140) } : {}),
        ...(b.leaderPhone !== undefined ? { leaderPhone: cleanText(b.leaderPhone, 40) } : {}),
        ...(b.status !== undefined &&
        ['PLANNED', 'CONFIRMED', 'IN_SAUDI', 'COMPLETED', 'CANCELLED'].includes(String(b.status))
          ? { status: String(b.status) }
          : {}),
        ...(b.notes !== undefined ? { notes: cleanText(b.notes, 2000) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(umrahGroups.id, id))
      .returning();
    res.json({ group: row });
  } catch (err) {
    sendError(res, err, 'Unable to update group.');
  }
});

umrahRouter.delete('/groups/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid group ID.');
    const [deleted] = await db.delete(umrahGroups).where(eq(umrahGroups.id, id)).returning();
    if (!deleted) throw new UmrahHttpError(404, 'Group not found.');
    res.json({ deletedId: id });
  } catch (err) {
    sendError(res, err, 'Unable to delete group.');
  }
});

// ---------------------------------------------------------------------------
// PASSENGERS / JAMAAH (supports importing from HHR & Firestore manifests)
// ---------------------------------------------------------------------------
umrahRouter.post('/passengers', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const fullName = cleanText(b.fullName, 180);
    if (!fullName) throw new UmrahHttpError(400, 'Passenger full name is required.');
    const [row] = await db
      .insert(umrahPassengers)
      .values({
        groupId: parseId(b.groupId),
        bookingId: parseId(b.bookingId),
        hhrPassengerId: parseId(b.hhrPassengerId),
        firestoreManifestId: cleanText(b.firestoreManifestId, 120),
        fullName,
        passportNumber: cleanText(b.passportNumber, 60)?.toUpperCase() || null,
        passportExpiry: isoDateOrNull(b.passportExpiry),
        visaNumber: cleanText(b.visaNumber, 60),
        gender: b.gender === 'M' || b.gender === 'F' ? b.gender : null,
        nationality: cleanText(b.nationality, 80) || 'Indonesia',
        phone: cleanText(b.phone, 40),
        roomPreference: cleanText(b.roomPreference, 40),
        specialNeeds: cleanText(b.specialNeeds, 1000),
        status: ['REGISTERED', 'CONFIRMED', 'CHECKED_IN', 'IN_SAUDI', 'RETURNED', 'CANCELLED'].includes(String(b.status))
          ? String(b.status)
          : 'REGISTERED',
      })
      .returning();
    res.status(201).json({ passenger: row });
  } catch (err) {
    sendError(res, err, 'Unable to add passenger.');
  }
});

umrahRouter.patch('/passengers/:id', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid passenger ID.');
    const b = req.body || {};
    const [existing] = await db.select().from(umrahPassengers).where(eq(umrahPassengers.id, id));
    if (!existing) throw new UmrahHttpError(404, 'Passenger not found.');
    const [row] = await db
      .update(umrahPassengers)
      .set({
        ...(b.groupId !== undefined ? { groupId: parseId(b.groupId) } : {}),
        ...(b.bookingId !== undefined ? { bookingId: parseId(b.bookingId) } : {}),
        ...(b.fullName !== undefined ? { fullName: cleanText(b.fullName, 180) || existing.fullName } : {}),
        ...(b.passportNumber !== undefined
          ? { passportNumber: cleanText(b.passportNumber, 60)?.toUpperCase() || null }
          : {}),
        ...(b.passportExpiry !== undefined ? { passportExpiry: isoDateOrNull(b.passportExpiry) } : {}),
        ...(b.visaNumber !== undefined ? { visaNumber: cleanText(b.visaNumber, 60) } : {}),
        ...(b.gender !== undefined ? { gender: b.gender === 'M' || b.gender === 'F' ? b.gender : null } : {}),
        ...(b.nationality !== undefined ? { nationality: cleanText(b.nationality, 80) } : {}),
        ...(b.phone !== undefined ? { phone: cleanText(b.phone, 40) } : {}),
        ...(b.roomPreference !== undefined ? { roomPreference: cleanText(b.roomPreference, 40) } : {}),
        ...(b.specialNeeds !== undefined ? { specialNeeds: cleanText(b.specialNeeds, 1000) } : {}),
        ...(b.status !== undefined &&
        ['REGISTERED', 'CONFIRMED', 'CHECKED_IN', 'IN_SAUDI', 'RETURNED', 'CANCELLED'].includes(String(b.status))
          ? { status: String(b.status) }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(umrahPassengers.id, id))
      .returning();
    res.json({ passenger: row });
  } catch (err) {
    sendError(res, err, 'Unable to update passenger.');
  }
});

umrahRouter.delete('/passengers/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid passenger ID.');
    const [deleted] = await db.delete(umrahPassengers).where(eq(umrahPassengers.id, id)).returning();
    if (!deleted) throw new UmrahHttpError(404, 'Passenger not found.');
    res.json({ deletedId: id });
  } catch (err) {
    sendError(res, err, 'Unable to delete passenger.');
  }
});

umrahRouter.post('/passengers/import-sources', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const groupId = parseId(b.groupId);
    const source = String(b.source || 'hhr').toLowerCase();
    const existing = await db.select().from(umrahPassengers);
    const existingHhrIds = new Set(existing.map((p) => p.hhrPassengerId).filter(Boolean));
    const existingFsIds = new Set(existing.map((p) => p.firestoreManifestId).filter(Boolean));
    const existingPassports = new Set(
      existing.map((p) => (p.passportNumber ? p.passportNumber.toUpperCase() : '')).filter(Boolean)
    );
    let imported = 0;
    let skipped = 0;

    if (source === 'hhr') {
      const hhrBookingId = parseId(b.hhrBookingId);
      const rows = hhrBookingId
        ? await db.select().from(hhrPassengers).where(eq(hhrPassengers.hhrBookingId, hhrBookingId))
        : await db.select().from(hhrPassengers);
      for (const hp of rows) {
        const pp = hp.passportNumber ? hp.passportNumber.trim().toUpperCase() : '';
        if (existingHhrIds.has(hp.id) || (pp && existingPassports.has(pp))) {
          skipped += 1;
          continue;
        }
        await db.insert(umrahPassengers).values({
          groupId,
          hhrPassengerId: hp.id,
          fullName: String(hp.fullName).slice(0, 180),
          passportNumber: pp || null,
          nationality: cleanText(hp.nationality, 80),
          gender: hp.gender === 'M' || hp.gender === 'F' ? hp.gender : null,
          status: 'CONFIRMED',
        });
        existingHhrIds.add(hp.id);
        if (pp) existingPassports.add(pp);
        imported += 1;
      }
    } else if (source === 'manifest' && Array.isArray(b.entries)) {
      for (const entry of b.entries.slice(0, 500)) {
        const fsId = cleanText(entry?.id, 120);
        const fullName = cleanText(entry?.fullName, 180);
        const pp = cleanText(entry?.passportNumber, 60)?.toUpperCase() || '';
        if (!fullName || (fsId && existingFsIds.has(fsId)) || (pp && existingPassports.has(pp))) {
          skipped += 1;
          continue;
        }
        await db.insert(umrahPassengers).values({
          groupId,
          firestoreManifestId: fsId,
          fullName,
          passportNumber: pp || null,
          passportExpiry: isoDateOrNull(entry?.passportExpiry),
          visaNumber: cleanText(entry?.visaNumber, 60),
          nationality: cleanText(entry?.nationality, 80) || 'Indonesia',
          phone: cleanText(entry?.phone, 40),
          roomPreference: cleanText(entry?.roomType, 40),
          specialNeeds: cleanText(entry?.notes, 1000),
          status: 'REGISTERED',
        });
        if (fsId) existingFsIds.add(fsId);
        if (pp) existingPassports.add(pp);
        imported += 1;
      }
    } else {
      throw new UmrahHttpError(400, 'Specify source "hhr" or "manifest" with entries.');
    }

    res.json({ imported, skipped });
  } catch (err) {
    sendError(res, err, 'Unable to import passengers.');
  }
});

// ---------------------------------------------------------------------------
// HOTELS, STAYS, ROOMS & ROOM ASSIGNMENTS (Rules 4, 5, 7, 8)
// ---------------------------------------------------------------------------
umrahRouter.post('/hotels', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const name = cleanText(b.name, 180);
    const city = cleanText(b.city, 60);
    if (!name || !city) throw new UmrahHttpError(400, 'Hotel name and city are required.');
    const stars = Number(b.stars);
    const [row] = await db
      .insert(umrahHotels)
      .values({
        name,
        city,
        vendorPartyId: parseId(b.vendorPartyId),
        stars: Number.isFinite(stars) && stars >= 1 && stars <= 7 ? Math.round(stars) : null,
        distance: cleanText(b.distance, 100),
        area: cleanText(b.area, 100),
        address: cleanText(b.address, 240),
        checkInTime: cleanText(b.checkInTime, 10) || '16:00',
        checkOutTime: cleanText(b.checkOutTime, 10) || '12:00',
        status: b.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      })
      .returning();
    res.status(201).json({ hotel: row });
  } catch (err) {
    sendError(res, err, 'Unable to create hotel.');
  }
});

umrahRouter.post('/stays', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const groupId = parseId(b.groupId);
    const hotelId = parseId(b.hotelId);
    const checkInDate = isoDateOrNull(b.checkInDate);
    const checkOutDate = isoDateOrNull(b.checkOutDate);
    if (!groupId || !hotelId || !checkInDate || !checkOutDate) {
      throw new UmrahHttpError(400, 'Group, hotel, check-in date, and check-out date are required.');
    }
    if (checkOutDate <= checkInDate) {
      throw new UmrahHttpError(400, 'Check-out date must be after check-in date.');
    }
    const [hotel] = await db.select().from(umrahHotels).where(eq(umrahHotels.id, hotelId));
    if (!hotel) throw new UmrahHttpError(404, 'Hotel not found.');
    const [row] = await db
      .insert(umrahHotelStays)
      .values({
        groupId,
        hotelId,
        bookingId: parseId(b.bookingId),
        city: cleanText(b.city, 60) || hotel.city,
        checkInDate,
        checkOutDate,
        confirmationNumber: cleanText(b.confirmationNumber, 100),
        status: ['PLANNED', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED'].includes(String(b.status))
          ? String(b.status)
          : 'CONFIRMED',
        notes: cleanText(b.notes, 2000),
      })
      .returning();
    res.status(201).json({ stay: row });
  } catch (err) {
    sendError(res, err, 'Unable to create hotel stay.');
  }
});

umrahRouter.post('/stays/:id/check-in', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid stay ID.');
    const [row] = await db
      .update(umrahHotelStays)
      .set({ status: 'CHECKED_IN', actualCheckInAt: new Date(), updatedAt: new Date() })
      .where(eq(umrahHotelStays.id, id))
      .returning();
    if (!row) throw new UmrahHttpError(404, 'Hotel stay not found.');
    res.json({ stay: { ...row, actualCheckInAt: fmtDate(row.actualCheckInAt) } });
  } catch (err) {
    sendError(res, err, 'Unable to check in hotel stay.');
  }
});

umrahRouter.post('/stays/:id/check-out', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid stay ID.');
    const [row] = await db
      .update(umrahHotelStays)
      .set({ status: 'CHECKED_OUT', actualCheckOutAt: new Date(), updatedAt: new Date() })
      .where(eq(umrahHotelStays.id, id))
      .returning();
    if (!row) throw new UmrahHttpError(404, 'Hotel stay not found.');
    res.json({ stay: { ...row, actualCheckOutAt: fmtDate(row.actualCheckOutAt) } });
  } catch (err) {
    sendError(res, err, 'Unable to check out hotel stay.');
  }
});

umrahRouter.post('/rooms', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const hotelId = parseId(b.hotelId);
    const roomNumber = cleanText(b.roomNumber, 40);
    const roomTypeRaw = String(b.roomType || 'Quad').trim() as UmrahRoomType;
    if (!hotelId || !roomNumber) throw new UmrahHttpError(400, 'Hotel and room number are required.');
    const roomType = (UMRAH_ROOM_TYPES as readonly string[]).includes(roomTypeRaw) ? roomTypeRaw : 'Quad';
    const defaultCap = ROOM_TYPE_DEFAULT_CAPACITY[roomType as UmrahRoomType] || 4;
    const cap = Math.max(1, Math.min(20, Math.floor(Number(b.capacity) || defaultCap)));
    const [row] = await db
      .insert(umrahRooms)
      .values({
        hotelId,
        roomNumber,
        roomType,
        capacity: cap,
        floor: cleanText(b.floor, 20),
        genderPolicy: ['ANY', 'M', 'F', 'FAMILY'].includes(String(b.genderPolicy)) ? String(b.genderPolicy) : 'ANY',
        status: b.status === 'OUT_OF_SERVICE' ? 'OUT_OF_SERVICE' : 'AVAILABLE',
      })
      .returning();
    res.status(201).json({ room: row });
  } catch (err) {
    sendError(res, err, 'Unable to create room.');
  }
});

umrahRouter.post('/room-assignments', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const stayId = parseId(b.stayId);
    const roomId = parseId(b.roomId);
    const passengerId = parseId(b.passengerId);
    if (!stayId || !roomId || !passengerId) {
      throw new UmrahHttpError(400, 'Hotel stay, room, and passenger are required.');
    }

    const result = await db.transaction(async (tx) => {
      // Serialize concurrent room allocations across overlapping dates
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7401, ${roomId})`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7402, ${passengerId})`);

      const [[stay], [room], [pax]] = await Promise.all([
        tx.select().from(umrahHotelStays).where(eq(umrahHotelStays.id, stayId)),
        tx.select().from(umrahRooms).where(eq(umrahRooms.id, roomId)),
        tx.select().from(umrahPassengers).where(eq(umrahPassengers.id, passengerId)),
      ]);
      if (!stay) throw new UmrahHttpError(404, 'Hotel stay not found.');
      if (!room) throw new UmrahHttpError(404, 'Room not found.');
      if (!pax) throw new UmrahHttpError(404, 'Passenger not found.');
      if (room.hotelId !== stay.hotelId) {
        throw new UmrahHttpError(400, 'Selected room does not belong to the hotel for this stay.');
      }

      const checkInDate = isoDateOrNull(b.checkInDate) || stay.checkInDate;
      const checkOutDate = isoDateOrNull(b.checkOutDate) || stay.checkOutDate;
      const allAssignments = await tx.select().from(umrahRoomAssignments);

      const check = validateRoomAssignment({
        room,
        stay,
        passengerId,
        checkInDate,
        checkOutDate,
        existingAssignments: allAssignments.map((a) => ({
          ...a,
          actualCheckInAt: a.actualCheckInAt ? fmtDate(a.actualCheckInAt) : null,
          actualCheckOutAt: a.actualCheckOutAt ? fmtDate(a.actualCheckOutAt) : null,
        })),
      });
      if (!check.ok) throw new UmrahHttpError(409, check.error);

      const [created] = await tx
        .insert(umrahRoomAssignments)
        .values({
          stayId,
          roomId,
          groupId: stay.groupId,
          passengerId,
          checkInDate,
          checkOutDate,
          status: 'ASSIGNED',
        })
        .returning();
      return { assignment: created, peakOccupancy: check.peakAfter };
    });

    res.status(201).json(result);
  } catch (err) {
    sendError(res, err, 'Unable to assign room.');
  }
});

umrahRouter.post('/room-assignments/:id/check-in', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid assignment ID.');
    const [row] = await db
      .update(umrahRoomAssignments)
      .set({ status: 'CHECKED_IN', actualCheckInAt: new Date(), updatedAt: new Date() })
      .where(eq(umrahRoomAssignments.id, id))
      .returning();
    if (!row) throw new UmrahHttpError(404, 'Room assignment not found.');
    await db
      .update(umrahPassengers)
      .set({ status: 'CHECKED_IN', updatedAt: new Date() })
      .where(eq(umrahPassengers.id, row.passengerId));
    res.json({ assignment: { ...row, actualCheckInAt: fmtDate(row.actualCheckInAt) } });
  } catch (err) {
    sendError(res, err, 'Unable to check in passenger.');
  }
});

umrahRouter.post('/room-assignments/:id/check-out', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid assignment ID.');
    const [row] = await db
      .update(umrahRoomAssignments)
      .set({ status: 'CHECKED_OUT', actualCheckOutAt: new Date(), updatedAt: new Date() })
      .where(eq(umrahRoomAssignments.id, id))
      .returning();
    if (!row) throw new UmrahHttpError(404, 'Room assignment not found.');
    res.json({ assignment: { ...row, actualCheckOutAt: fmtDate(row.actualCheckOutAt) } });
  } catch (err) {
    sendError(res, err, 'Unable to check out passenger.');
  }
});

umrahRouter.delete('/room-assignments/:id', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid assignment ID.');
    const [deleted] = await db.delete(umrahRoomAssignments).where(eq(umrahRoomAssignments.id, id)).returning();
    if (!deleted) throw new UmrahHttpError(404, 'Room assignment not found.');
    res.json({ deletedId: id });
  } catch (err) {
    sendError(res, err, 'Unable to remove room assignment.');
  }
});

// ---------------------------------------------------------------------------
// AIRPORT HANDLING / FLIGHTS (Rule 9)
// ---------------------------------------------------------------------------
umrahRouter.post('/flights', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const groupId = parseId(b.groupId);
    const direction = String(b.direction || 'ARRIVAL').toUpperCase();
    const flightNumber = cleanText(b.flightNumber, 30)?.toUpperCase();
    const originAirport = cleanText(b.originAirport, 12)?.toUpperCase();
    const destinationAirport = cleanText(b.destinationAirport, 12)?.toUpperCase();
    const scheduledAt = parseTimestamp(b.scheduledAt);
    if (!groupId || !flightNumber || !originAirport || !destinationAirport || !scheduledAt) {
      throw new UmrahHttpError(400, 'Group, flight number, airports, and scheduled date/time are required.');
    }
    if (direction !== 'ARRIVAL' && direction !== 'DEPARTURE') {
      throw new UmrahHttpError(400, 'Direction must be ARRIVAL or DEPARTURE.');
    }
    const [row] = await db
      .insert(umrahFlights)
      .values({
        groupId,
        bookingId: parseId(b.bookingId),
        direction,
        flightNumber,
        airline: cleanText(b.airline, 100),
        originAirport,
        destinationAirport,
        scheduledAt,
        actualAt: parseTimestamp(b.actualAt),
        terminal: cleanText(b.terminal, 24),
        gate: cleanText(b.gate, 24),
        paxCount: Math.max(1, Math.min(2000, Math.floor(Number(b.paxCount) || 1))),
        meetingPoint: cleanText(b.meetingPoint, 160),
        handlerName: cleanText(b.handlerName, 140),
        handlerPhone: cleanText(b.handlerPhone, 40),
        status: ['SCHEDULED', 'DELAYED', 'LANDED', 'BOARDING', 'DEPARTED', 'COMPLETED', 'CANCELLED'].includes(
          String(b.status)
        )
          ? String(b.status)
          : 'SCHEDULED',
        notes: cleanText(b.notes, 2000),
      })
      .returning();
    res.status(201).json({ flight: { ...row, scheduledAt: fmtDate(row.scheduledAt) } });
  } catch (err) {
    sendError(res, err, 'Unable to create flight handling record.');
  }
});

umrahRouter.patch('/flights/:id', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid flight ID.');
    const b = req.body || {};
    const [row] = await db
      .update(umrahFlights)
      .set({
        ...(b.status !== undefined &&
        ['SCHEDULED', 'DELAYED', 'LANDED', 'BOARDING', 'DEPARTED', 'COMPLETED', 'CANCELLED'].includes(
          String(b.status)
        )
          ? { status: String(b.status) }
          : {}),
        ...(b.actualAt !== undefined ? { actualAt: parseTimestamp(b.actualAt) } : {}),
        ...(b.terminal !== undefined ? { terminal: cleanText(b.terminal, 24) } : {}),
        ...(b.gate !== undefined ? { gate: cleanText(b.gate, 24) } : {}),
        ...(b.handlerName !== undefined ? { handlerName: cleanText(b.handlerName, 140) } : {}),
        ...(b.handlerPhone !== undefined ? { handlerPhone: cleanText(b.handlerPhone, 40) } : {}),
        ...(b.meetingPoint !== undefined ? { meetingPoint: cleanText(b.meetingPoint, 160) } : {}),
        ...(b.notes !== undefined ? { notes: cleanText(b.notes, 2000) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(umrahFlights.id, id))
      .returning();
    if (!row) throw new UmrahHttpError(404, 'Flight not found.');
    res.json({ flight: { ...row, scheduledAt: fmtDate(row.scheduledAt), actualAt: row.actualAt ? fmtDate(row.actualAt) : null } });
  } catch (err) {
    sendError(res, err, 'Unable to update flight.');
  }
});

umrahRouter.delete('/flights/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid flight ID.');
    const [deleted] = await db.delete(umrahFlights).where(eq(umrahFlights.id, id)).returning();
    if (!deleted) throw new UmrahHttpError(404, 'Flight not found.');
    res.json({ deletedId: id });
  } catch (err) {
    sendError(res, err, 'Unable to delete flight.');
  }
});

// ---------------------------------------------------------------------------
// BUSES & BUS ASSIGNMENTS (Rule 6 — Hard Capacity Cap)
// ---------------------------------------------------------------------------
umrahRouter.post('/buses', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const code = cleanText(b.code, 40)?.toUpperCase();
    const plateNumber = cleanText(b.plateNumber, 40)?.toUpperCase();
    const operatorName = cleanText(b.operatorName, 140);
    const capacity = Math.floor(Number(b.capacity) || 0);
    if (!code || !plateNumber || !operatorName || capacity < 1 || capacity > 120) {
      throw new UmrahHttpError(400, 'Bus code, plate number, operator, and valid capacity (1–120) are required.');
    }
    const [row] = await db
      .insert(umrahBuses)
      .values({
        code,
        plateNumber,
        operatorName,
        vendorPartyId: parseId(b.vendorPartyId),
        capacity,
        driverName: cleanText(b.driverName, 140),
        driverPhone: cleanText(b.driverPhone, 40),
        busType: cleanText(b.busType, 40) || 'Coach',
        status: ['ACTIVE', 'MAINTENANCE', 'INACTIVE'].includes(String(b.status)) ? String(b.status) : 'ACTIVE',
        notes: cleanText(b.notes, 2000),
      })
      .returning();
    res.status(201).json({ bus: row });
  } catch (err) {
    sendError(res, err, 'Unable to create bus.');
  }
});

umrahRouter.post('/bus-assignments', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const busId = parseId(b.busId);
    const groupId = parseId(b.groupId);
    const passengerId = parseId(b.passengerId);
    const routeLabel = cleanText(b.routeLabel, 160) || '';
    const departureAt = parseTimestamp(b.departureAt);
    const paxCount = passengerId ? 1 : Math.floor(Number(b.paxCount) || 1);
    if (!busId || !groupId || !routeLabel || !departureAt) {
      throw new UmrahHttpError(400, 'Bus, group, route label, and departure date/time are required.');
    }

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7403, ${busId})`);
      const [bus] = await tx.select().from(umrahBuses).where(eq(umrahBuses.id, busId));
      if (!bus) throw new UmrahHttpError(404, 'Bus not found.');
      const allBusAssigns = await tx.select().from(umrahBusAssignments).where(eq(umrahBusAssignments.busId, busId));

      const check = validateBusAssignment({
        bus,
        groupId,
        passengerId,
        routeLabel,
        departureAt: fmtDate(departureAt),
        seatNumber: cleanText(b.seatNumber, 20),
        paxCount,
        existingAssignments: allBusAssigns.map((a) => ({ ...a, departureAt: fmtDate(a.departureAt) })),
      });
      if (!check.ok) throw new UmrahHttpError(409, check.error);

      const [created] = await tx
        .insert(umrahBusAssignments)
        .values({
          busId,
          groupId,
          passengerId,
          routeLabel,
          departureAt,
          seatNumber: cleanText(b.seatNumber, 20),
          paxCount,
          status: 'ASSIGNED',
          notes: cleanText(b.notes, 1000),
        })
        .returning();
      return {
        assignment: { ...created, departureAt: fmtDate(created.departureAt) },
        usedAfter: check.usedAfter,
        remainingAfter: check.remainingAfter,
      };
    });

    res.status(201).json(result);
  } catch (err) {
    sendError(res, err, 'Unable to assign bus.');
  }
});

umrahRouter.delete('/bus-assignments/:id', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid assignment ID.');
    const [deleted] = await db.delete(umrahBusAssignments).where(eq(umrahBusAssignments.id, id)).returning();
    if (!deleted) throw new UmrahHttpError(404, 'Bus assignment not found.');
    res.json({ deletedId: id });
  } catch (err) {
    sendError(res, err, 'Unable to remove bus assignment.');
  }
});

// ---------------------------------------------------------------------------
// OPERATIONAL & VENDOR COSTS (Rule 10)
// ---------------------------------------------------------------------------
umrahRouter.post('/costs', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const b = req.body || {};
    const groupId = parseId(b.groupId);
    const description = cleanText(b.description, 240);
    const category = String(b.category || 'OTHER').toUpperCase();
    const currency = ['SAR', 'USD', 'IDR'].includes(String(b.currency).toUpperCase())
      ? String(b.currency).toUpperCase()
      : 'SAR';
    const amount = Number(b.amount);
    const fxRate = currency === 'IDR' ? 1 : Number(b.fxRateToIdr || 1);
    const costDate = isoDateOrNull(b.costDate);
    if (!groupId || !description || !costDate) {
      throw new UmrahHttpError(400, 'Group, description, and cost date are required.');
    }
    if (!(UMRAH_COST_CATEGORIES as readonly string[]).includes(category)) {
      throw new UmrahHttpError(400, 'Invalid operational cost category.');
    }
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000_000) {
      throw new UmrahHttpError(400, 'Amount must be a non-negative number.');
    }
    if (!Number.isFinite(fxRate) || fxRate <= 0) {
      throw new UmrahHttpError(400, 'FX rate to IDR must be positive.');
    }
    const baseAmountIdr = Math.round(amount * fxRate * 100) / 100;
    const [row] = await db
      .insert(umrahOperationalCosts)
      .values({
        groupId,
        bookingId: parseId(b.bookingId),
        vendorPartyId: parseId(b.vendorPartyId),
        category,
        description,
        currency,
        amount: amount.toFixed(2),
        fxRateToIdr: fxRate.toFixed(4),
        baseAmountIdr: baseAmountIdr.toFixed(2),
        costDate,
        paymentStatus: ['PLANNED', 'COMMITTED', 'PAID', 'CANCELLED'].includes(String(b.paymentStatus))
          ? String(b.paymentStatus)
          : 'PLANNED',
        reference: cleanText(b.reference, 80),
        notes: cleanText(b.notes, 2000),
      })
      .returning();
    res.status(201).json({ cost: row });
  } catch (err) {
    sendError(res, err, 'Unable to record operational cost.');
  }
});

umrahRouter.delete('/costs/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureUmrahSchema();
    const id = parseId(req.params.id);
    if (!id) throw new UmrahHttpError(400, 'Invalid cost ID.');
    const [deleted] = await db.delete(umrahOperationalCosts).where(eq(umrahOperationalCosts.id, id)).returning();
    if (!deleted) throw new UmrahHttpError(404, 'Operational cost not found.');
    res.json({ deletedId: id });
  } catch (err) {
    sendError(res, err, 'Unable to delete operational cost.');
  }
});
