import { Router } from 'express';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db } from '../db/index.ts';
import {
  appSettings,
  bookings,
  documents,
  hhrPassengers,
  parties,
  serviceVouchers,
  travelDocAuditLogs,
  travelDocuments,
  travelServiceCatalog,
  umrahGroups,
  umrahPassengers,
  umrahShirkas,
  visaApplications,
  ziaratDepartures,
  ziaratPackages,
} from '../db/schema.ts';
import { getSettings } from '../lib/finance.ts';
import {
  TRAVEL_DOC_CATEGORIES,
  TRAVEL_DOC_STATUSES,
  TRAVEL_SERVICE_CATEGORIES,
  VOUCHER_TYPES,
  buildServiceVoucherPdf,
  computePricingIdr,
  isValidIsoDateStr,
  sanitizeSafeDocUrl,
  validateVisaStatusTransition,
  validateVoucherStatusTransition,
} from '../lib/travel-docs.ts';
import { ensureUmrahSchema } from './umrah-routes.ts';
import { getVerifiedActor, requireRole } from '../middleware/auth.ts';
import { extractRequestId, logSecurityEvent } from '../lib/security-log.ts';

export const travelDocsRouter = Router();

let initPromise: Promise<void> | null = null;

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
  return isValidIsoDateStr(s) ? s : null;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function generateCode(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 6);
  return `${prefix}-${ts}${rand}`;
}

export async function ensureTravelDocsSchema(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      // Depends on umrah_shirkas, umrah_groups, umrah_passengers FKs
      await ensureUmrahSchema();
      const migrationPath = resolve(process.cwd(), 'migrations/0003_ziarat_visa_docs.sql');
      const ddl = readFileSync(migrationPath, 'utf8');
      await db.execute(sql.raw(ddl));
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

async function writeAudit(params: {
  entityType: string;
  entityId: number;
  version?: number | null;
  action: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  actor: { uid: string; email: string | null; role: string };
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  await db.insert(travelDocAuditLogs).values({
    entityType: params.entityType,
    entityId: params.entityId,
    version: params.version ?? null,
    action: params.action,
    previousStatus: params.previousStatus ?? null,
    newStatus: params.newStatus ?? null,
    actorUid: params.actor.uid,
    actorEmail: params.actor.email ?? null,
    actorRole: params.actor.role,
    summary: params.summary.slice(0, 500),
    metadataJson: params.metadata ? JSON.stringify(params.metadata).slice(0, 4000) : null,
  });
}

function getPgErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object') {
    const e = err as { code?: string; cause?: { code?: string } };
    return e.code || e.cause?.code;
  }
  return undefined;
}

function handleRouteError(res: { status: (code: number) => { json: (body: unknown) => void } }, err: unknown, fallback: string) {
  const code = getPgErrorCode(err);
  if (code === '23505') return res.status(409).json({ error: 'A record with that code or number already exists.' });
  if (code === '23503') return res.status(400).json({ error: 'Referenced booking, supplier, passenger, or package does not exist.' });
  if (code === '23514') return res.status(400).json({ error: 'Value violates data integrity constraints.' });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
}

/* ==========================================================================
   GET /overview — Single consolidated payload reusing existing master records
   ========================================================================== */
travelDocsRouter.get('/overview', async (_req, res) => {
  try {
    await ensureTravelDocsSchema();
    const [
      catalog,
      packages,
      departures,
      visaApps,
      travelDocs,
      vouchers,
      auditLogs,
      bookingsRef,
      partiesRef,
      shirkasRef,
      groupsRef,
      passengersRef,
      hhrPassengersRef,
      pgDocsRef,
      crmPkgRows,
    ] = await Promise.all([
      db.select().from(travelServiceCatalog).orderBy(asc(travelServiceCatalog.name)),
      db.select().from(ziaratPackages).orderBy(asc(ziaratPackages.name)),
      db.select().from(ziaratDepartures).orderBy(desc(ziaratDepartures.departureDate), desc(ziaratDepartures.id)),
      db.select().from(visaApplications).orderBy(desc(visaApplications.id)),
      db.select().from(travelDocuments).orderBy(desc(travelDocuments.id)),
      db.select().from(serviceVouchers).orderBy(desc(serviceVouchers.id)),
      db.select().from(travelDocAuditLogs).orderBy(desc(travelDocAuditLogs.id)).limit(250),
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
        .orderBy(desc(bookings.id))
        .limit(500),
      db.select({ id: parties.id, name: parties.name, code: parties.code, kind: parties.kind }).from(parties).orderBy(asc(parties.name)),
      db.select().from(umrahShirkas).orderBy(asc(umrahShirkas.name)),
      db.select({ id: umrahGroups.id, groupCode: umrahGroups.groupCode, name: umrahGroups.name, departureDate: umrahGroups.departureDate, returnDate: umrahGroups.returnDate }).from(umrahGroups).orderBy(desc(umrahGroups.departureDate)),
      db.select({ id: umrahPassengers.id, groupId: umrahPassengers.groupId, fullName: umrahPassengers.fullName, passportNumber: umrahPassengers.passportNumber, passportExpiry: umrahPassengers.passportExpiry, nationality: umrahPassengers.nationality, status: umrahPassengers.status }).from(umrahPassengers).orderBy(asc(umrahPassengers.fullName)),
      db.select({ id: hhrPassengers.id, fullName: hhrPassengers.fullName, passportNumber: hhrPassengers.passportNumber, nationality: hhrPassengers.nationality }).from(hhrPassengers).orderBy(asc(hhrPassengers.fullName)).limit(500),
      db.select({ id: documents.id, documentNumber: documents.documentNumber, documentType: documents.documentType, bookingId: documents.bookingId, title: documents.title, fileName: documents.fileName, issueDate: documents.issueDate }).from(documents).orderBy(desc(documents.id)).limit(300),
      db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, 'service_packages')).limit(1),
    ]);

    let crmPackagesRef: Array<{ id?: string; code?: string; name?: string; category?: string; currency?: string; sellPrice?: number; hppCost?: number }> = [];
    if (crmPkgRows[0]?.value) {
      try {
        const parsed = JSON.parse(crmPkgRows[0].value);
        if (Array.isArray(parsed)) crmPackagesRef = parsed;
      } catch {
        // ignore malformed setting
      }
    }

    res.json({
      catalog,
      packages,
      departures,
      visaApplications: visaApps,
      documents: travelDocs,
      vouchers,
      auditLogs,
      bookingsRef,
      partiesRef,
      shirkasRef,
      groupsRef,
      passengersRef,
      hhrPassengersRef,
      pgDocsRef,
      crmPackagesRef,
    });
  } catch (err) {
    handleRouteError(res, err, 'Unable to load Ziarat, Visa & Travel Documents overview.');
  }
});

/* ==========================================================================
   SERVICE CATALOG
   ========================================================================== */
travelDocsRouter.post('/catalog', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const name = cleanText(body.name, 180);
    const code = (cleanText(body.code, 48) || generateCode('SVC')).toUpperCase();
    const rawCat = String(body.category || 'ZIARAT').toUpperCase();
    const category = (TRAVEL_SERVICE_CATEGORIES as readonly string[]).includes(rawCat) ? rawCat : 'OTHER';
    if (!name) return res.status(400).json({ error: 'Service name is required.' });
    const pricing = computePricingIdr({
      currency: body.currency || 'SAR',
      providerCost: body.providerCost,
      sellPrice: body.sellPrice,
      fxRateToIdr: body.fxRateToIdr,
    });
    const existingId = parseId(body.id);
    const payload = {
      code,
      name,
      category,
      city: cleanText(body.city, 80),
      durationLabel: cleanText(body.durationLabel, 60),
      shirkaId: parseId(body.shirkaId),
      vendorPartyId: parseId(body.vendorPartyId),
      currency: pricing.currency,
      providerCost: String(pricing.providerCost),
      sellPrice: String(pricing.sellPrice),
      fxRateToIdr: String(pricing.fxRateToIdr),
      providerCostIdr: String(pricing.providerCostIdr),
      sellPriceIdr: String(pricing.sellPriceIdr),
      validityDays: parseId(body.validityDays),
      requiredDocs: cleanText(body.requiredDocs, 1000),
      description: cleanText(body.description, 2000),
      status: cleanText(body.status, 24)?.toUpperCase() || 'ACTIVE',
      updatedAt: new Date(),
    };

    let row;
    if (existingId) {
      [row] = await db.update(travelServiceCatalog).set(payload).where(eq(travelServiceCatalog.id, existingId)).returning();
      if (!row) return res.status(404).json({ error: 'Catalog item not found.' });
    } else {
      [row] = await db.insert(travelServiceCatalog).values(payload).returning();
    }
    await writeAudit({
      entityType: 'CATALOG',
      entityId: row.id,
      action: existingId ? 'UPDATE' : 'CREATE',
      newStatus: row.status,
      actor,
      summary: `${existingId ? 'Updated' : 'Created'} catalog service ${row.code} — ${row.name}`,
    });
    res.status(existingId ? 200 : 201).json({ item: row });
  } catch (err) {
    handleRouteError(res, err, 'Unable to save catalog service.');
  }
});

travelDocsRouter.delete('/catalog/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid catalog ID.' });
    const [deleted] = await db.delete(travelServiceCatalog).where(eq(travelServiceCatalog.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Catalog item not found.' });
    await writeAudit({
      entityType: 'CATALOG',
      entityId: id,
      action: 'DELETE',
      previousStatus: deleted.status,
      actor: getVerifiedActor(req),
      summary: `Deleted catalog service ${deleted.code} — ${deleted.name}`,
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Unable to delete catalog service.');
  }
});

/* ==========================================================================
   ZIARAT PACKAGES
   ========================================================================== */
travelDocsRouter.post('/packages', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const name = cleanText(body.name, 180);
    const code = (cleanText(body.code, 48) || generateCode('ZRP')).toUpperCase();
    if (!name) return res.status(400).json({ error: 'Package name is required.' });
    const minPax = Math.max(1, Math.floor(Number(body.minPax) || 1));
    const maxPax = Math.max(minPax, Math.floor(Number(body.maxPax) || 45));
    const durationDays = Math.max(1, Math.floor(Number(body.durationDays) || 1));
    const pricing = computePricingIdr({
      currency: body.currency || 'SAR',
      providerCost: body.providerCost,
      sellPrice: body.sellPrice,
      fxRateToIdr: body.fxRateToIdr,
    });
    const existingId = parseId(body.id);
    const payload = {
      code,
      name,
      serviceCatalogId: parseId(body.serviceCatalogId),
      city: cleanText(body.city, 80) || 'Makkah & Madinah',
      durationDays,
      minPax,
      maxPax,
      shirkaId: parseId(body.shirkaId),
      vendorPartyId: parseId(body.vendorPartyId),
      currency: pricing.currency,
      providerCost: String(pricing.providerCost),
      sellPrice: String(pricing.sellPrice),
      fxRateToIdr: String(pricing.fxRateToIdr),
      providerCostIdr: String(pricing.providerCostIdr),
      sellPriceIdr: String(pricing.sellPriceIdr),
      highlights: cleanText(body.highlights, 2000),
      inclusions: cleanText(body.inclusions, 2000),
      exclusions: cleanText(body.exclusions, 2000),
      status: cleanText(body.status, 24)?.toUpperCase() || 'ACTIVE',
      updatedAt: new Date(),
    };

    let row;
    if (existingId) {
      [row] = await db.update(ziaratPackages).set(payload).where(eq(ziaratPackages.id, existingId)).returning();
      if (!row) return res.status(404).json({ error: 'Ziarat package not found.' });
    } else {
      [row] = await db.insert(ziaratPackages).values(payload).returning();
    }
    await writeAudit({
      entityType: 'ZIARAT_PACKAGE',
      entityId: row.id,
      action: existingId ? 'UPDATE' : 'CREATE',
      newStatus: row.status,
      actor,
      summary: `${existingId ? 'Updated' : 'Created'} Ziarat package ${row.code} — ${row.name}`,
    });
    res.status(existingId ? 200 : 201).json({ package: row });
  } catch (err) {
    handleRouteError(res, err, 'Unable to save Ziarat package.');
  }
});

travelDocsRouter.delete('/packages/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid package ID.' });
    const [deleted] = await db.delete(ziaratPackages).where(eq(ziaratPackages.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Ziarat package not found.' });
    await writeAudit({
      entityType: 'ZIARAT_PACKAGE',
      entityId: id,
      action: 'DELETE',
      previousStatus: deleted.status,
      actor: getVerifiedActor(req),
      summary: `Deleted Ziarat package ${deleted.code}`,
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Unable to delete Ziarat package (may have linked departures).');
  }
});

/* ==========================================================================
   DEPARTURES
   ========================================================================== */
travelDocsRouter.post('/departures', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const packageId = parseId(body.packageId);
    const departureDate = isoDateOrNull(body.departureDate);
    const returnDate = isoDateOrNull(body.returnDate) || departureDate;
    if (!packageId) return res.status(400).json({ error: 'Select a valid Ziarat package.' });
    if (!departureDate || !returnDate) return res.status(400).json({ error: 'Departure and return dates must be YYYY-MM-DD.' });
    if (returnDate < departureDate) return res.status(400).json({ error: 'Return date must be on or after departure date.' });

    const paxQuota = Math.max(1, Math.floor(Number(body.paxQuota) || 20));
    const paxBooked = Math.max(0, Math.min(paxQuota, Math.floor(Number(body.paxBooked) || 0)));
    const pricing = computePricingIdr({
      currency: body.currency || 'SAR',
      providerCost: body.providerCostTotal,
      sellPrice: body.sellPriceTotal,
      fxRateToIdr: body.fxRateToIdr,
    });
    const existingId = parseId(body.id);
    const payload = {
      departureCode: (cleanText(body.departureCode, 48) || generateCode('DEP')).toUpperCase(),
      packageId,
      bookingId: parseId(body.bookingId),
      groupId: parseId(body.groupId),
      shirkaId: parseId(body.shirkaId),
      vendorPartyId: parseId(body.vendorPartyId),
      departureDate,
      returnDate,
      paxQuota,
      paxBooked,
      guideName: cleanText(body.guideName, 140),
      guidePhone: cleanText(body.guidePhone, 40),
      meetingPoint: cleanText(body.meetingPoint, 180),
      currency: pricing.currency,
      providerCostTotal: String(pricing.providerCost),
      sellPriceTotal: String(pricing.sellPrice),
      fxRateToIdr: String(pricing.fxRateToIdr),
      providerCostIdr: String(pricing.providerCostIdr),
      sellPriceIdr: String(pricing.sellPriceIdr),
      status: cleanText(body.status, 24)?.toUpperCase() || 'PLANNED',
      notes: cleanText(body.notes, 2000),
      updatedAt: new Date(),
    };

    let row;
    if (existingId) {
      [row] = await db.update(ziaratDepartures).set(payload).where(eq(ziaratDepartures.id, existingId)).returning();
      if (!row) return res.status(404).json({ error: 'Departure not found.' });
    } else {
      [row] = await db.insert(ziaratDepartures).values(payload).returning();
    }
    await writeAudit({
      entityType: 'DEPARTURE',
      entityId: row.id,
      action: existingId ? 'UPDATE' : 'CREATE',
      newStatus: row.status,
      actor,
      summary: `${existingId ? 'Updated' : 'Created'} departure ${row.departureCode} (${row.departureDate})`,
    });
    res.status(existingId ? 200 : 201).json({ departure: row });
  } catch (err) {
    handleRouteError(res, err, 'Unable to save departure.');
  }
});

travelDocsRouter.patch('/departures/:id/status', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    const nextStatus = String(req.body?.status || '').toUpperCase();
    if (!id || !['PLANNED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid departure ID or status.' });
    }
    const [existing] = await db.select().from(ziaratDepartures).where(eq(ziaratDepartures.id, id));
    if (!existing) return res.status(404).json({ error: 'Departure not found.' });
    const [updated] = await db
      .update(ziaratDepartures)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(ziaratDepartures.id, id))
      .returning();
    await writeAudit({
      entityType: 'DEPARTURE',
      entityId: id,
      action: 'STATUS_CHANGE',
      previousStatus: existing.status,
      newStatus: nextStatus,
      actor: getVerifiedActor(req),
      summary: `Departure ${existing.departureCode}: ${existing.status} -> ${nextStatus}`,
    });
    res.json({ departure: updated });
  } catch (err) {
    handleRouteError(res, err, 'Unable to update departure status.');
  }
});

travelDocsRouter.delete('/departures/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid departure ID.' });
    const [deleted] = await db.delete(ziaratDepartures).where(eq(ziaratDepartures.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Departure not found.' });
    await writeAudit({
      entityType: 'DEPARTURE',
      entityId: id,
      action: 'DELETE',
      previousStatus: deleted.status,
      actor: getVerifiedActor(req),
      summary: `Deleted departure ${deleted.departureCode}`,
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Unable to delete departure.');
  }
});

/* ==========================================================================
   VISA APPLICATIONS (Reuses bookings, umrah_passengers, hhr_passengers, shirkas)
   ========================================================================== */
travelDocsRouter.post('/visa-applications', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const bookingId = parseId(body.bookingId);
    if (!bookingId) return res.status(400).json({ error: 'Every visa application must be linked to a valid booking.' });

    const passengerId = parseId(body.passengerId);
    let applicantName = cleanText(body.applicantName, 180);
    let passportNumber = cleanText(body.passportNumber, 60)?.toUpperCase() || null;
    let passportExpiry = isoDateOrNull(body.passportExpiry);
    let nationality = cleanText(body.nationality, 80);

    // Reuse existing passenger record automatically when linked
    if (passengerId) {
      const [pax] = await db.select().from(umrahPassengers).where(eq(umrahPassengers.id, passengerId));
      if (pax) {
        if (!applicantName) applicantName = pax.fullName;
        if (!passportNumber) passportNumber = pax.passportNumber;
        if (!passportExpiry) passportExpiry = pax.passportExpiry;
        if (!nationality) nationality = pax.nationality;
      }
    }
    if (!applicantName) return res.status(400).json({ error: 'Applicant name (or linked passenger) is required.' });

    const pricing = computePricingIdr({
      currency: body.currency || 'SAR',
      providerCost: body.providerCost,
      sellPrice: body.sellPrice,
      fxRateToIdr: body.fxRateToIdr,
    });
    const existingId = parseId(body.id);
    const status = cleanText(body.status, 24)?.toUpperCase() || 'DRAFT';
    const payload = {
      applicationCode: (cleanText(body.applicationCode, 48) || generateCode('VISA')).toUpperCase(),
      bookingId,
      serviceCatalogId: parseId(body.serviceCatalogId),
      passengerId,
      hhrPassengerId: parseId(body.hhrPassengerId),
      applicantName,
      passportNumber,
      passportExpiry,
      nationality,
      visaType: cleanText(body.visaType, 48)?.toUpperCase() || 'UMRAH_VISA',
      shirkaId: parseId(body.shirkaId),
      vendorPartyId: parseId(body.vendorPartyId),
      mofaNumber: cleanText(body.mofaNumber, 80),
      visaNumber: cleanText(body.visaNumber, 80),
      submittedDate: isoDateOrNull(body.submittedDate),
      approvedDate: isoDateOrNull(body.approvedDate),
      issuedDate: isoDateOrNull(body.issuedDate),
      expiryDate: isoDateOrNull(body.expiryDate),
      currency: pricing.currency,
      providerCost: String(pricing.providerCost),
      sellPrice: String(pricing.sellPrice),
      fxRateToIdr: String(pricing.fxRateToIdr),
      providerCostIdr: String(pricing.providerCostIdr),
      sellPriceIdr: String(pricing.sellPriceIdr),
      status,
      notes: cleanText(body.notes, 2000),
      updatedAt: new Date(),
    };

    let row;
    if (existingId) {
      const [prev] = await db.select().from(visaApplications).where(eq(visaApplications.id, existingId));
      if (!prev) return res.status(404).json({ error: 'Visa application not found.' });
      const check = validateVisaStatusTransition(prev.status, status);
      if (!check.ok) return res.status(400).json({ error: check.error });
      [row] = await db.update(visaApplications).set(payload).where(eq(visaApplications.id, existingId)).returning();
      await writeAudit({
        entityType: 'VISA_APPLICATION',
        entityId: row.id,
        action: prev.status !== row.status ? 'STATUS_CHANGE' : 'UPDATE',
        previousStatus: prev.status,
        newStatus: row.status,
        actor,
        summary: `Updated visa application ${row.applicationCode} (${row.applicantName})`,
      });
    } else {
      [row] = await db.insert(visaApplications).values(payload).returning();
      await writeAudit({
        entityType: 'VISA_APPLICATION',
        entityId: row.id,
        action: 'CREATE',
        newStatus: row.status,
        actor,
        summary: `Created visa application ${row.applicationCode} for ${row.applicantName}`,
      });
    }

    res.status(existingId ? 200 : 201).json({ application: row });
  } catch (err) {
    handleRouteError(res, err, 'Unable to save visa application.');
  }
});

travelDocsRouter.patch('/visa-applications/:id/status', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    const body = req.body || {};
    const nextStatus = String(body.status || '').toUpperCase();
    if (!id) return res.status(400).json({ error: 'Invalid visa application ID.' });
    const [existing] = await db.select().from(visaApplications).where(eq(visaApplications.id, id));
    if (!existing) return res.status(404).json({ error: 'Visa application not found.' });
    const check = validateVisaStatusTransition(existing.status, nextStatus);
    if (!check.ok) return res.status(400).json({ error: check.error });

    const today = todayIso();
    const patch: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: new Date(),
    };
    if (nextStatus === 'SUBMITTED' && !existing.submittedDate) patch.submittedDate = today;
    if (nextStatus === 'APPROVED' && !existing.approvedDate) patch.approvedDate = today;
    if (nextStatus === 'ISSUED') {
      if (!existing.issuedDate) patch.issuedDate = today;
      if (body.visaNumber) patch.visaNumber = cleanText(body.visaNumber, 80);
      if (body.expiryDate && isoDateOrNull(body.expiryDate)) patch.expiryDate = isoDateOrNull(body.expiryDate);
    }
    if (body.mofaNumber) patch.mofaNumber = cleanText(body.mofaNumber, 80);

    const [updated] = await db.update(visaApplications).set(patch).where(eq(visaApplications.id, id)).returning();
    await writeAudit({
      entityType: 'VISA_APPLICATION',
      entityId: id,
      action: 'STATUS_CHANGE',
      previousStatus: existing.status,
      newStatus: nextStatus,
      actor: getVerifiedActor(req),
      summary: `Visa ${existing.applicationCode} (${existing.applicantName}): ${existing.status} -> ${nextStatus}`,
    });
    res.json({ application: updated });
  } catch (err) {
    handleRouteError(res, err, 'Unable to update visa application status.');
  }
});

travelDocsRouter.delete('/visa-applications/:id', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid visa application ID.' });
    const [deleted] = await db.delete(visaApplications).where(eq(visaApplications.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Visa application not found.' });
    await writeAudit({
      entityType: 'VISA_APPLICATION',
      entityId: id,
      action: 'DELETE',
      previousStatus: deleted.status,
      actor: getVerifiedActor(req),
      summary: `Deleted visa application ${deleted.applicationCode}`,
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Unable to delete visa application.');
  }
});

/* ==========================================================================
   TRAVEL & VISA DOCUMENTS (Versioned + Expiry Tracking + Audit History)
   ========================================================================== */
travelDocsRouter.post('/documents', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const bookingId = parseId(body.bookingId);
    const title = cleanText(body.title, 180);
    if (!bookingId) return res.status(400).json({ error: 'Every travel document must be linked to a valid booking.' });
    if (!title) return res.status(400).json({ error: 'Document title is required.' });

    const rawCat = String(body.docCategory || 'VISA').toUpperCase();
    const docCategory = (TRAVEL_DOC_CATEGORIES as readonly string[]).includes(rawCat) ? rawCat : 'OTHER';
    const rawStatus = String(body.processingStatus || 'PENDING').toUpperCase();
    const processingStatus = (TRAVEL_DOC_STATUSES as readonly string[]).includes(rawStatus) ? rawStatus : 'PENDING';
    const safeUrl = sanitizeSafeDocUrl(body.fileUrl);
    if (body.fileUrl && !safeUrl) {
      return res.status(400).json({ error: 'Document URL must be a valid http(s) URL or relative path.' });
    }

    const docCode = (cleanText(body.docCode, 60) || generateCode('DOC')).toUpperCase();
    const [row] = await db
      .insert(travelDocuments)
      .values({
        docCode,
        bookingId,
        visaApplicationId: parseId(body.visaApplicationId),
        departureId: parseId(body.departureId),
        passengerId: parseId(body.passengerId),
        pgDocumentId: parseId(body.pgDocumentId),
        docCategory,
        title,
        documentNumber: cleanText(body.documentNumber, 100),
        version: 1,
        parentDocumentId: null,
        isLatest: true,
        issueDate: isoDateOrNull(body.issueDate),
        expiryDate: isoDateOrNull(body.expiryDate),
        processingStatus,
        fileName: cleanText(body.fileName, 255),
        mimeType: cleanText(body.mimeType, 120),
        fileSize: parseId(body.fileSize),
        fileUrl: safeUrl,
        notes: cleanText(body.notes, 2000),
        createdByEmail: actor.email,
      })
      .returning();

    await writeAudit({
      entityType: 'TRAVEL_DOCUMENT',
      entityId: row.id,
      version: row.version,
      action: 'CREATE',
      newStatus: row.processingStatus,
      actor,
      summary: `Uploaded/registered ${row.docCategory} ${row.docCode} v1 — ${row.title}`,
    });
    res.status(201).json({ document: row });
  } catch (err) {
    handleRouteError(res, err, 'Unable to save travel document.');
  }
});

travelDocsRouter.post('/documents/:id/version', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const parentId = parseId(req.params.id);
    if (!parentId) return res.status(400).json({ error: 'Invalid document ID.' });
    const body = req.body || {};
    const safeUrl = body.fileUrl !== undefined ? sanitizeSafeDocUrl(body.fileUrl) : undefined;
    if (body.fileUrl && !safeUrl) {
      return res.status(400).json({ error: 'Document URL must be a valid http(s) URL or relative path.' });
    }

    const created = await db.transaction(async (tx) => {
      const [prev] = await tx.select().from(travelDocuments).where(eq(travelDocuments.id, parentId));
      if (!prev) return null;
      const nextVersion = prev.version + 1;
      await tx
        .update(travelDocuments)
        .set({ isLatest: false, processingStatus: 'SUPERSEDED', updatedAt: new Date() })
        .where(eq(travelDocuments.docCode, prev.docCode));

      const rawStatus = String(body.processingStatus || 'VERIFIED').toUpperCase();
      const processingStatus = (TRAVEL_DOC_STATUSES as readonly string[]).includes(rawStatus) ? rawStatus : 'VERIFIED';

      const [nextRow] = await tx
        .insert(travelDocuments)
        .values({
          docCode: prev.docCode,
          bookingId: prev.bookingId,
          visaApplicationId: prev.visaApplicationId,
          departureId: prev.departureId,
          passengerId: prev.passengerId,
          pgDocumentId: parseId(body.pgDocumentId) ?? prev.pgDocumentId,
          docCategory: prev.docCategory,
          title: cleanText(body.title, 180) || prev.title,
          documentNumber: cleanText(body.documentNumber, 100) ?? prev.documentNumber,
          version: nextVersion,
          parentDocumentId: prev.id,
          isLatest: true,
          issueDate: isoDateOrNull(body.issueDate) ?? prev.issueDate,
          expiryDate: isoDateOrNull(body.expiryDate) ?? prev.expiryDate,
          processingStatus,
          fileName: cleanText(body.fileName, 255) ?? prev.fileName,
          mimeType: cleanText(body.mimeType, 120) ?? prev.mimeType,
          fileSize: parseId(body.fileSize) ?? prev.fileSize,
          fileUrl: safeUrl !== undefined ? safeUrl : prev.fileUrl,
          notes: cleanText(body.notes, 2000) ?? prev.notes,
          createdByEmail: actor.email,
        })
        .returning();
      return { prev, nextRow };
    });

    if (!created) return res.status(404).json({ error: 'Parent document not found.' });
    await writeAudit({
      entityType: 'TRAVEL_DOCUMENT',
      entityId: created.nextRow.id,
      version: created.nextRow.version,
      action: 'NEW_VERSION',
      previousStatus: created.prev.processingStatus,
      newStatus: created.nextRow.processingStatus,
      actor,
      summary: `Created version v${created.nextRow.version} of ${created.nextRow.docCode} (superseding v${created.prev.version})`,
    });
    res.status(201).json({ document: created.nextRow });
  } catch (err) {
    handleRouteError(res, err, 'Unable to create new document version.');
  }
});

travelDocsRouter.patch('/documents/:id/status', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    const nextStatus = String(req.body?.processingStatus || req.body?.status || '').toUpperCase();
    if (!id || !(TRAVEL_DOC_STATUSES as readonly string[]).includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid document ID or processing status.' });
    }
    const [prev] = await db.select().from(travelDocuments).where(eq(travelDocuments.id, id));
    if (!prev) return res.status(404).json({ error: 'Document not found.' });
    const [updated] = await db
      .update(travelDocuments)
      .set({ processingStatus: nextStatus, updatedAt: new Date() })
      .where(eq(travelDocuments.id, id))
      .returning();
    await writeAudit({
      entityType: 'TRAVEL_DOCUMENT',
      entityId: id,
      version: prev.version,
      action: 'STATUS_CHANGE',
      previousStatus: prev.processingStatus,
      newStatus: nextStatus,
      actor: getVerifiedActor(req),
      summary: `Document ${prev.docCode} v${prev.version}: ${prev.processingStatus} -> ${nextStatus}`,
    });
    res.json({ document: updated });
  } catch (err) {
    handleRouteError(res, err, 'Unable to update document status.');
  }
});

/* ==========================================================================
   SERVICE VOUCHERS & CONFIRMATION DOCUMENTS (Versioned + Printable PDF)
   ========================================================================== */
travelDocsRouter.post('/vouchers', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const body = req.body || {};
    const bookingId = parseId(body.bookingId);
    const title = cleanText(body.title, 200);
    if (!bookingId) return res.status(400).json({ error: 'Every voucher must be linked to a valid booking.' });
    if (!title) return res.status(400).json({ error: 'Voucher title is required.' });

    const rawType = String(body.voucherType || 'SERVICE_VOUCHER').toUpperCase();
    const voucherType = (VOUCHER_TYPES as readonly string[]).includes(rawType) ? rawType : 'SERVICE_VOUCHER';
    const pricing = computePricingIdr({
      currency: body.currency || 'SAR',
      providerCost: body.providerCost,
      sellPrice: body.sellPrice,
      fxRateToIdr: body.fxRateToIdr,
    });
    const issueDate = isoDateOrNull(body.issueDate) || todayIso();
    const status = String(body.status || 'ISSUED').toUpperCase();
    const validStatus = ['DRAFT', 'ISSUED', 'SENT', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(status)
      ? status
      : 'ISSUED';
    const prefix = voucherType === 'CONFIRMATION' || voucherType === 'VISA_CONFIRMATION' ? 'CNF' : 'VCH';

    const [row] = await db
      .insert(serviceVouchers)
      .values({
        voucherNumber: (cleanText(body.voucherNumber, 64) || generateCode(prefix)).toUpperCase(),
        voucherType,
        bookingId,
        serviceCatalogId: parseId(body.serviceCatalogId),
        departureId: parseId(body.departureId),
        visaApplicationId: parseId(body.visaApplicationId),
        shirkaId: parseId(body.shirkaId),
        vendorPartyId: parseId(body.vendorPartyId),
        clientPartyId: parseId(body.clientPartyId),
        pgDocumentId: parseId(body.pgDocumentId),
        title,
        serviceDate: isoDateOrNull(body.serviceDate),
        validUntil: isoDateOrNull(body.validUntil),
        issueDate,
        paxCount: Math.max(1, Math.floor(Number(body.paxCount) || 1)),
        confirmationRef: cleanText(body.confirmationRef, 100),
        meetingInfo: cleanText(body.meetingInfo, 1000),
        currency: pricing.currency,
        providerCost: String(pricing.providerCost),
        sellPrice: String(pricing.sellPrice),
        fxRateToIdr: String(pricing.fxRateToIdr),
        providerCostIdr: String(pricing.providerCostIdr),
        sellPriceIdr: String(pricing.sellPriceIdr),
        status: validStatus,
        version: 1,
        isLatest: true,
        issuedAt: validStatus === 'DRAFT' ? null : new Date(),
        notes: cleanText(body.notes, 2000),
        createdByEmail: actor.email,
      })
      .returning();

    await writeAudit({
      entityType: 'SERVICE_VOUCHER',
      entityId: row.id,
      version: row.version,
      action: validStatus === 'DRAFT' ? 'CREATE' : 'ISSUE',
      newStatus: row.status,
      actor,
      summary: `${validStatus === 'DRAFT' ? 'Created draft' : 'Issued'} ${row.voucherType} ${row.voucherNumber} v1`,
    });
    logSecurityEvent({
      level: 'info',
      event: 'travel_docs.voucher.created',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      targetType: 'service_voucher',
      targetId: String(row.id),
      detail: { voucherNumber: row.voucherNumber, bookingId: row.bookingId, voucherType: row.voucherType },
    });
    res.status(201).json({ voucher: row });
  } catch (err) {
    handleRouteError(res, err, 'Unable to create service voucher.');
  }
});

travelDocsRouter.post('/vouchers/:id/version', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const actor = getVerifiedActor(req);
    const parentId = parseId(req.params.id);
    if (!parentId) return res.status(400).json({ error: 'Invalid voucher ID.' });
    const body = req.body || {};

    const result = await db.transaction(async (tx) => {
      const [prev] = await tx.select().from(serviceVouchers).where(eq(serviceVouchers.id, parentId));
      if (!prev) return null;
      const nextVersion = prev.version + 1;
      await tx.update(serviceVouchers).set({ isLatest: false, updatedAt: new Date() }).where(eq(serviceVouchers.id, prev.id));
      const pricing = computePricingIdr({
        currency: body.currency || prev.currency,
        providerCost: body.providerCost ?? prev.providerCost,
        sellPrice: body.sellPrice ?? prev.sellPrice,
        fxRateToIdr: body.fxRateToIdr ?? prev.fxRateToIdr,
      });
      const baseNo = prev.voucherNumber.replace(/-V\d+$/i, '');
      const [nextRow] = await tx
        .insert(serviceVouchers)
        .values({
          voucherNumber: `${baseNo}-V${nextVersion}`.slice(0, 64),
          voucherType: prev.voucherType,
          bookingId: prev.bookingId,
          serviceCatalogId: prev.serviceCatalogId,
          departureId: prev.departureId,
          visaApplicationId: prev.visaApplicationId,
          shirkaId: prev.shirkaId,
          vendorPartyId: prev.vendorPartyId,
          clientPartyId: prev.clientPartyId,
          pgDocumentId: prev.pgDocumentId,
          title: cleanText(body.title, 200) || prev.title,
          serviceDate: isoDateOrNull(body.serviceDate) ?? prev.serviceDate,
          validUntil: isoDateOrNull(body.validUntil) ?? prev.validUntil,
          issueDate: todayIso(),
          paxCount: Math.max(1, Math.floor(Number(body.paxCount) || prev.paxCount)),
          confirmationRef: cleanText(body.confirmationRef, 100) ?? prev.confirmationRef,
          meetingInfo: cleanText(body.meetingInfo, 1000) ?? prev.meetingInfo,
          currency: pricing.currency,
          providerCost: String(pricing.providerCost),
          sellPrice: String(pricing.sellPrice),
          fxRateToIdr: String(pricing.fxRateToIdr),
          providerCostIdr: String(pricing.providerCostIdr),
          sellPriceIdr: String(pricing.sellPriceIdr),
          status: 'ISSUED',
          version: nextVersion,
          parentVoucherId: prev.id,
          isLatest: true,
          issuedAt: new Date(),
          notes: cleanText(body.notes, 2000) ?? prev.notes,
          createdByEmail: actor.email,
        })
        .returning();
      return { prev, nextRow };
    });

    if (!result) return res.status(404).json({ error: 'Parent voucher not found.' });
    await writeAudit({
      entityType: 'SERVICE_VOUCHER',
      entityId: result.nextRow.id,
      version: result.nextRow.version,
      action: 'NEW_VERSION',
      previousStatus: result.prev.status,
      newStatus: result.nextRow.status,
      actor,
      summary: `Revised voucher ${result.nextRow.voucherNumber} (v${result.nextRow.version}, supersedes #${result.prev.id})`,
    });
    res.status(201).json({ voucher: result.nextRow });
  } catch (err) {
    handleRouteError(res, err, 'Unable to create voucher revision.');
  }
});

travelDocsRouter.patch('/vouchers/:id/status', requireRole('admin', 'finance', 'staff'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    const nextStatus = String(req.body?.status || '').toUpperCase();
    if (!id) return res.status(400).json({ error: 'Invalid voucher ID.' });
    const [existing] = await db.select().from(serviceVouchers).where(eq(serviceVouchers.id, id));
    if (!existing) return res.status(404).json({ error: 'Voucher not found.' });
    const check = validateVoucherStatusTransition(existing.status, nextStatus);
    if (!check.ok) return res.status(400).json({ error: check.error });
    const patch: Record<string, unknown> = { status: nextStatus, updatedAt: new Date() };
    if (nextStatus === 'ISSUED' && !existing.issuedAt) patch.issuedAt = new Date();
    const [updated] = await db.update(serviceVouchers).set(patch).where(eq(serviceVouchers.id, id)).returning();
    await writeAudit({
      entityType: 'SERVICE_VOUCHER',
      entityId: id,
      version: existing.version,
      action: 'STATUS_CHANGE',
      previousStatus: existing.status,
      newStatus: nextStatus,
      actor: getVerifiedActor(req),
      summary: `Voucher ${existing.voucherNumber}: ${existing.status} -> ${nextStatus}`,
    });
    res.json({ voucher: updated });
  } catch (err) {
    handleRouteError(res, err, 'Unable to update voucher status.');
  }
});

travelDocsRouter.get('/vouchers/:id/pdf', async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid voucher ID.' });
    const [voucher] = await db.select().from(serviceVouchers).where(eq(serviceVouchers.id, id));
    if (!voucher) return res.status(404).json({ error: 'Voucher not found.' });

    const actor = getVerifiedActor(req);
    const includeFinancials =
      req.query.internal === '1' && ['admin', 'finance'].includes(actor.role);

    const [booking] = await db.select().from(bookings).where(eq(bookings.id, voucher.bookingId));
    const clientPartyId = voucher.clientPartyId ?? booking?.clientId ?? null;
    const vendorPartyId = voucher.vendorPartyId ?? booking?.vendorId ?? null;
    const [[client], [vendor], [shirka], settings] = await Promise.all([
      clientPartyId ? db.select({ name: parties.name }).from(parties).where(eq(parties.id, clientPartyId)) : Promise.resolve([]),
      vendorPartyId ? db.select({ name: parties.name }).from(parties).where(eq(parties.id, vendorPartyId)) : Promise.resolve([]),
      voucher.shirkaId ? db.select({ name: umrahShirkas.name }).from(umrahShirkas).where(eq(umrahShirkas.id, voucher.shirkaId)) : Promise.resolve([]),
      getSettings().catch(() => null),
    ]);

    const pdfBytes = await buildServiceVoucherPdf({
      voucherNumber: voucher.voucherNumber,
      voucherType: voucher.voucherType,
      status: voucher.status,
      version: voucher.version,
      title: voucher.title,
      companyName: settings?.companyProfile?.companyName || 'TAMIMA BUSINESS OPERATIONS',
      companyAddress: settings?.companyProfile?.address || null,
      companyPhone: settings?.companyProfile?.phone || null,
      bookingReference: booking?.reference || `BK-${voucher.bookingId}`,
      clientName: client?.name || null,
      providerName: shirka?.name || vendor?.name || null,
      confirmationRef: voucher.confirmationRef,
      issueDate: voucher.issueDate,
      serviceDate: voucher.serviceDate,
      validUntil: voucher.validUntil,
      paxCount: voucher.paxCount,
      currency: voucher.currency,
      sellPrice: Number(voucher.sellPrice) || 0,
      meetingInfo: voucher.meetingInfo,
      notes: voucher.notes,
      includeFinancials,
      providerCost: Number(voucher.providerCost) || 0,
      issuedAt: voucher.issuedAt ? voucher.issuedAt.toISOString() : null,
    });

    await writeAudit({
      entityType: 'SERVICE_VOUCHER',
      entityId: voucher.id,
      version: voucher.version,
      action: 'PDF_EXPORT',
      newStatus: voucher.status,
      actor,
      summary: `Exported printable PDF for ${voucher.voucherNumber}${includeFinancials ? ' (internal copy)' : ''}`,
    });

    const safeFileName = `${voucher.voucherNumber.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
    res.send(Buffer.from(pdfBytes));
  } catch (err) {
    handleRouteError(res, err, 'Unable to generate printable voucher PDF.');
  }
});

travelDocsRouter.get('/audit-logs', requireRole('admin', 'finance'), async (req, res) => {
  try {
    await ensureTravelDocsSchema();
    const limit = Math.min(500, Math.max(20, Number(req.query.limit) || 200));
    const logs = await db
      .select()
      .from(travelDocAuditLogs)
      .orderBy(desc(travelDocAuditLogs.id))
      .limit(limit);
    res.json({ logs });
  } catch (err) {
    handleRouteError(res, err, 'Unable to load audit logs.');
  }
});
