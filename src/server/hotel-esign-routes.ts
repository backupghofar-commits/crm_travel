import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { eq, sql } from "drizzle-orm";
import { GoogleGenAI } from "@google/genai";
import { db } from "../db/index.ts";
import { appSettings, bookings } from "../db/schema.ts";
import { getVerifiedActor, requireRole } from "../middleware/auth.ts";
import { matchesMimeMagicBytes } from "../lib/upload-validation.ts";
import { ocrFilePages } from "../lib/hhr-ocr-engine.ts";
import {
  normalizeHotelAgreementStatus,
  parseHotelAgreementText,
  type HotelAgreementInfo,
} from "../lib/hotel-agreement.ts";
import {
  computeEffectiveEsignStatus,
  type InvoiceEsignLineSummary,
  type InvoiceEsignRequest,
} from "../lib/invoice-esign.ts";

export const hotelEsignPublicRouter = Router();
export const hotelEsignProtectedRouter = Router();

const ESIGN_SETTINGS_KEY = "invoice_esign_approvals_v1";
const MAX_SCAN_BYTES = 6 * 1024 * 1024;
const MAX_SIGNATURE_DATA_URL_LEN = 450_000;

interface StoredEsignRecord extends InvoiceEsignRequest {
  tokenHash: string;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function safeTokenEquals(hashA: string, hashB: string): boolean {
  try {
    const a = Buffer.from(hashA, "hex");
    const b = Buffer.from(hashB, "hex");
    if (a.length !== b.length || a.length === 0) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, maxLen);
}

function toPublicView(rec: StoredEsignRecord): InvoiceEsignRequest {
  const effectiveStatus = computeEffectiveEsignStatus(rec);
  const { tokenHash: _hiddenHash, approvalPath: _hiddenPath, ...safe } = rec;
  void _hiddenHash;
  void _hiddenPath;
  return {
    ...safe,
    status: effectiveStatus,
  };
}

function toStaffView(rec: StoredEsignRecord): InvoiceEsignRequest {
  const effectiveStatus = computeEffectiveEsignStatus(rec);
  const { tokenHash: _hiddenHash, ...safe } = rec;
  void _hiddenHash;
  return {
    ...safe,
    status: effectiveStatus,
  };
}

async function readStoredEsigns(): Promise<StoredEsignRecord[]> {
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, ESIGN_SETTINGS_KEY));
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? (parsed as StoredEsignRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeStoredEsigns(records: StoredEsignRecord[]): Promise<void> {
  const serialized = JSON.stringify(records);
  await db
    .insert(appSettings)
    .values({ key: ESIGN_SETTINGS_KEY, value: serialized })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: serialized },
    });
}

function buildPublicOrigin(req: Request): string {
  const envUrl = String(process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  const protoHeader = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
    .split(",")[0]
    .trim();
  const safeProto = protoHeader === "http" ? "http" : "https";
  const hostHeader = String(req.headers["x-forwarded-host"] || req.get("host") || "")
    .split(",")[0]
    .trim();
  if (!hostHeader || !/^[a-zA-Z0-9.\-:]+$/.test(hostHeader)) return "";
  return `${safeProto}://${hostHeader}`;
}

function generateApprovalToken(): string {
  return randomBytes(24).toString("base64url");
}

function parsePositiveInt(raw: unknown): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function safeParseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// ============================================================================
// PUBLIC TOKEN-VERIFIED ROUTES (for Direksi opening /approve-invoice?token=...)
// Mounted in server.ts BEFORE requireAuth middleware.
// ============================================================================

hotelEsignPublicRouter.get("/invoice-esign/public/:token", async (req, res) => {
  try {
    const token = String(req.params.token || "").trim();
    if (!/^[A-Za-z0-9_-]{24,80}$/.test(token)) {
      return res.status(404).json({ error: "Tautan approval e-sign tidak valid." });
    }
    const candidateHash = hashToken(token);
    const records = await readStoredEsigns();
    const matched = records.find((r) => safeTokenEquals(r.tokenHash, candidateHash));
    if (!matched) {
      return res.status(404).json({ error: "Tautan approval e-sign tidak ditemukan atau sudah diganti." });
    }
    return res.json({ request: toPublicView(matched) });
  } catch (err) {
    console.error("Error loading public e-sign request:", err);
    return res.status(500).json({ error: "Gagal memuat dokumen approval draft invoice." });
  }
});

hotelEsignPublicRouter.post("/invoice-esign/public/:token/sign", async (req, res) => {
  try {
    const token = String(req.params.token || "").trim();
    if (!/^[A-Za-z0-9_-]{24,80}$/.test(token)) {
      return res.status(404).json({ error: "Tautan approval e-sign tidak valid." });
    }
    const decision = String(req.body?.decision || "").trim().toUpperCase();
    if (decision !== "APPROVE" && decision !== "DECLINE") {
      return res.status(400).json({ error: "Keputusan harus APPROVE atau DECLINE." });
    }
    const signedByName = sanitizeText(req.body?.signedByName, 120);
    const signedByTitle = sanitizeText(req.body?.signedByTitle || "Direktur Utama", 120);
    const decisionNote = sanitizeText(req.body?.decisionNote, 500);
    const signatureDataUrl = String(req.body?.signatureDataUrl || "").trim();

    if (!signedByName || signedByName.length < 2) {
      return res.status(400).json({ error: "Nama lengkap Direksi wajib diisi." });
    }

    if (decision === "APPROVE") {
      if (
        !signatureDataUrl.startsWith("data:image/png;base64,") ||
        signatureDataUrl.length < 120 ||
        signatureDataUrl.length > MAX_SIGNATURE_DATA_URL_LEN
      ) {
        return res.status(400).json({
          error: "Tanda tangan digital (PNG) wajib dibuat sebelum menyetujui draft invoice.",
        });
      }
    } else if (signatureDataUrl) {
      if (
        !signatureDataUrl.startsWith("data:image/png;base64,") ||
        signatureDataUrl.length > MAX_SIGNATURE_DATA_URL_LEN
      ) {
        return res.status(400).json({ error: "Format gambar tanda tangan tidak valid." });
      }
    }

    const candidateHash = hashToken(token);
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    const updated = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7901)`);
      const [row] = await tx
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, ESIGN_SETTINGS_KEY));
      const records: StoredEsignRecord[] = row?.value ? JSON.parse(row.value) : [];
      const idx = records.findIndex((r) => safeTokenEquals(r.tokenHash, candidateHash));
      if (idx === -1) {
        return { errorStatus: 404, error: "Tautan approval tidak ditemukan atau telah diganti." };
      }
      const target = records[idx];
      const effectiveStatus = computeEffectiveEsignStatus(target, nowMs);
      if (effectiveStatus === "REVOKED") {
        return { errorStatus: 410, error: "Tautan approval ini telah dicabut oleh tim keuangan." };
      }
      if (effectiveStatus === "EXPIRED") {
        return { errorStatus: 410, error: "Tautan approval telah kedaluwarsa. Minta tautan baru." };
      }
      if (effectiveStatus !== "PENDING") {
        return { errorStatus: 409, error: "Dokumen ini sudah pernah diputuskan sebelumnya." };
      }

      const nextStatus = decision === "APPROVE" ? "APPROVED_SIGNED" : "DECLINED";
      const nextRec: StoredEsignRecord = {
        ...target,
        status: nextStatus,
        signedAt: nowIso,
        signedByName,
        signedByTitle,
        decisionNote: decisionNote || null,
        signatureDataUrl: signatureDataUrl || null,
        auditTrail: [
          ...(Array.isArray(target.auditTrail) ? target.auditTrail : []),
          {
            action: nextStatus,
            actor: `${signedByName} (${signedByTitle})`,
            timestamp: nowIso,
            note: decisionNote || (decision === "APPROVE" ? "Draft invoice disetujui & ditandatangani digital." : "Draft invoice ditolak."),
          },
        ],
      };
      records[idx] = nextRec;
      const serialized = JSON.stringify(records);
      await tx
        .insert(appSettings)
        .values({ key: ESIGN_SETTINGS_KEY, value: serialized })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: serialized },
        });
      return { record: nextRec };
    });

    if ("error" in updated) {
      return res.status(updated.errorStatus || 400).json({ error: updated.error });
    }

    return res.json({ request: toPublicView(updated.record) });
  } catch (err) {
    console.error("Error signing draft invoice:", err);
    return res.status(500).json({ error: "Gagal memproses tanda tangan digital." });
  }
});

// ============================================================================
// PROTECTED ROUTES (mounted inside apiRouter after requireAuth)
// ============================================================================

// 1. Update Hotel Agreement Approval Status (manual or after scan auto-fill)
hotelEsignProtectedRouter.patch("/bookings/:id/hotel-agreement", async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid booking ID." });
    }
    const actor = getVerifiedActor(req);
    if (actor.role === "viewer") {
      return res.status(403).json({ error: "Akun viewer tidak dapat mengubah status agreement." });
    }

    const agreement: HotelAgreementInfo = {
      status: normalizeHotelAgreementStatus(req.body?.status),
      agreementNo: sanitizeText(req.body?.agreementNo, 80),
      syarikahName: sanitizeText(req.body?.syarikahName, 140),
      syarikahLicenseNo: sanitizeText(req.body?.syarikahLicenseNo, 80),
      syarikahContact: sanitizeText(req.body?.syarikahContact, 140),
      hotelName: sanitizeText(req.body?.hotelName, 140),
      validFrom: sanitizeText(req.body?.validFrom, 20),
      validUntil: sanitizeText(req.body?.validUntil, 20),
      notes: sanitizeText(req.body?.notes, 500),
      sourceFileName: sanitizeText(req.body?.sourceFileName, 160),
      extractionMethod:
        req.body?.extractionMethod === "ocr" ||
        req.body?.extractionMethod === "text" ||
        req.body?.extractionMethod === "ai"
          ? req.body.extractionMethod
          : "manual",
      submittedBy: actor.email || actor.uid || "staff",
      updatedAt: new Date().toISOString(),
    };

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7302, ${id})`);
      const [existing] = await tx.select().from(bookings).where(eq(bookings.id, id));
      if (!existing) return null;

      const currentDetails = safeParseJsonObject(existing.serviceDetails);
      const nextDetails = {
        ...currentDetails,
        hotelAgreement: agreement,
      };
      const [updated] = await tx
        .update(bookings)
        .set({ serviceDetails: JSON.stringify(nextDetails) })
        .where(eq(bookings.id, id))
        .returning();
      return updated;
    });

    if (!result) {
      return res.status(404).json({ error: "Booking tidak ditemukan." });
    }

    return res.json({ booking: result, hotelAgreement: agreement });
  } catch (err) {
    console.error("Hotel agreement update error:", err);
    return res.status(500).json({ error: "Gagal menyimpan status agreement hotel." });
  }
});

// 2. Scan / Import Agreement File -> Auto-Fill Extraction (OCR + AI optional + regex)
hotelEsignProtectedRouter.post("/bookings/:id/hotel-agreement/scan", async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: "Invalid booking ID." });
    }
    const actor = getVerifiedActor(req);
    if (actor.role === "viewer") {
      return res.status(403).json({ error: "Akun viewer tidak dapat memindai dokumen." });
    }

    const fileName = sanitizeText(req.body?.fileName || "agreement", 160);
    const mimeType = sanitizeText(req.body?.mimeType || "", 80).toLowerCase();
    const rawTextInput = sanitizeText(req.body?.rawText || "", 20000);
    const dataUrl = String(req.body?.dataUrl || "").trim();

    let extractedText = rawTextInput;
    let extractionMethod: "ocr" | "text" | "ai" = "text";

    let fileBuf: Buffer | null = null;
    if (dataUrl) {
      const m = dataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
      if (!m) {
        return res.status(400).json({ error: "Format data file base64 tidak valid." });
      }
      const detectedMime = m[1].toLowerCase();
      fileBuf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
      if (fileBuf.length > MAX_SCAN_BYTES) {
        return res.status(413).json({ error: "Ukuran file melebihi batas maksimum 6 MB." });
      }

      if (detectedMime.startsWith("text/") || detectedMime === "application/json" || detectedMime === "text/csv") {
        extractedText = fileBuf.toString("utf8").slice(0, 20000);
        extractionMethod = "text";
      } else if (
        detectedMime === "application/pdf" ||
        detectedMime === "image/png" ||
        detectedMime === "image/jpeg"
      ) {
        if (!matchesMimeMagicBytes(fileBuf, detectedMime)) {
          return res.status(400).json({ error: "Isi file tidak sesuai dengan tipe MIME yang dikirim." });
        }
        try {
          const ocrResult = await ocrFilePages(fileBuf, detectedMime, { maxPages: 4 });
          const ocrCombinedText = (ocrResult?.pages || [])
            .map((p) => p.rawText)
            .filter(Boolean)
            .join("\n")
            .trim();
          if (ocrCombinedText) {
            extractedText = `${extractedText}\n${ocrCombinedText}`.trim().slice(0, 20000);
            extractionMethod = "ocr";
          }
        } catch (ocrErr) {
          console.warn("OCR extraction fallback:", ocrErr);
        }
      } else if (!extractedText) {
        return res.status(400).json({ error: `Tipe file "${mimeType || detectedMime}" belum didukung.` });
      }
    }

    // Start with deterministic regex extraction
    let fields: Partial<HotelAgreementInfo> = parseHotelAgreementText(extractedText, fileName);

    // Optional server-side Gemini enrichment when GEMINI_API_KEY is configured and we have text
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && extractedText.length >= 12) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { "User-Agent": "aistudio-build" } },
        });
        const interaction = await ai.interactions.create({
          model: "gemini-helium",
          store: false,
          system_instruction:
            "Extract hotel agreement fields from the provided OCR text as strict JSON only (no markdown fences). Keys: status ('Approved' | 'Declined' | 'Unconfirmed'), agreementNo, syarikahName, syarikahLicenseNo, syarikahContact, hotelName, validFrom (YYYY-MM-DD or ''), validUntil (YYYY-MM-DD or ''), notes. Leave unknown strings empty.",
          input: `File: ${fileName}\n\nText:\n${extractedText.slice(0, 12000)}`,
        });
        const outText = String(interaction.output_text || "")
          .replace(/^```json\s*/i, "")
          .replace(/```$/i, "")
          .trim();
        const aiParsed = JSON.parse(outText) as Partial<HotelAgreementInfo>;
        if (aiParsed && typeof aiParsed === "object") {
          fields = {
            status: aiParsed.status
              ? normalizeHotelAgreementStatus(aiParsed.status)
              : fields.status,
            agreementNo: sanitizeText(aiParsed.agreementNo || fields.agreementNo, 80),
            syarikahName: sanitizeText(aiParsed.syarikahName || fields.syarikahName, 140),
            syarikahLicenseNo: sanitizeText(aiParsed.syarikahLicenseNo || fields.syarikahLicenseNo, 80),
            syarikahContact: sanitizeText(aiParsed.syarikahContact || fields.syarikahContact, 140),
            hotelName: sanitizeText(aiParsed.hotelName || fields.hotelName, 140),
            validFrom: sanitizeText(aiParsed.validFrom || fields.validFrom, 20),
            validUntil: sanitizeText(aiParsed.validUntil || fields.validUntil, 20),
            notes: sanitizeText(aiParsed.notes || fields.notes, 400),
          };
          extractionMethod = "ai";
        }
      } catch (aiErr) {
        console.warn("Gemini hotel agreement extraction fallback to regex:", aiErr);
      }
    }

    return res.json({
      fields: {
        ...fields,
        sourceFileName: fileName,
        extractionMethod,
      },
      rawTextPreview: extractedText.slice(0, 1200),
      extractionMethod,
    });
  } catch (err) {
    console.error("Hotel agreement scan error:", err);
    return res.status(500).json({ error: "Gagal memindai dokumen agreement hotel." });
  }
});

// 3. List all Draft Invoice E-Sign Approval Requests
hotelEsignProtectedRouter.get("/invoice-esign", async (_req, res) => {
  try {
    const records = await readStoredEsigns();
    const sorted = [...records]
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map(toStaffView);
    return res.json({ requests: sorted });
  } catch (err) {
    console.error("Error listing invoice e-signs:", err);
    return res.status(500).json({ error: "Gagal memuat daftar approval e-sign invoice." });
  }
});

// 4. Create new E-Sign Approval Request with Auto-Generated Link & Expiry Time
hotelEsignProtectedRouter.post("/invoice-esign", async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    if (actor.role === "viewer") {
      return res.status(403).json({ error: "Akun viewer tidak dapat membuat link approval e-sign." });
    }

    const documentNumber = sanitizeText(req.body?.documentNumber, 120);
    const clientName = sanitizeText(req.body?.clientName, 160);
    const serviceName = sanitizeText(req.body?.serviceName || "Umrah / Travel Service", 120);
    const currency = sanitizeText(req.body?.currency || "IDR", 10).toUpperCase();
    const grandTotal = Number(req.body?.grandTotal ?? 0);
    if (!documentNumber || !clientName || !Number.isFinite(grandTotal) || grandTotal < 0) {
      return res.status(400).json({ error: "Nomor invoice, nama klien, dan total tagihan wajib valid." });
    }

    const requestedHours = Number(req.body?.expiryHours ?? 24);
    const customExpiresRaw = req.body?.customExpiresAt ? new Date(String(req.body.customExpiresAt)) : null;
    const now = new Date();
    let expiresDate: Date;
    let expiryHours = 24;
    if (customExpiresRaw && Number.isFinite(customExpiresRaw.getTime()) && customExpiresRaw.getTime() > now.getTime() + 60_000) {
      expiresDate = customExpiresRaw;
      expiryHours = Math.max(1, Math.round((expiresDate.getTime() - now.getTime()) / 3600_000));
    } else {
      expiryHours = Math.min(720, Math.max(1, Number.isFinite(requestedHours) ? Math.round(requestedHours) : 24));
      expiresDate = new Date(now.getTime() + expiryHours * 3600_000);
    }

    const rawLines = Array.isArray(req.body?.lineItems) ? req.body.lineItems : [];
    const lineItems: InvoiceEsignLineSummary[] = rawLines.slice(0, 40).map((li: Record<string, unknown>) => ({
      description: sanitizeText(li?.description || "Layanan", 180),
      quantity: Number.isFinite(Number(li?.quantity)) ? Number(li.quantity) : sanitizeText(li?.quantity || "1", 20),
      unit: sanitizeText(li?.unit || "", 24),
      price: Number.isFinite(Number(li?.price)) ? Number(li.price) : 0,
      discount: Number.isFinite(Number(li?.discount)) ? Number(li.discount) : 0,
      total: Number.isFinite(Number(li?.total)) ? Number(li.total) : 0,
    }));

    const token = generateApprovalToken();
    const tokenHash = hashToken(token);
    const id = `esign-${Date.now()}-${randomBytes(4).toString("hex")}`;
    const verificationCode = `ESN-${now.getUTCFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const approvalPath = `/approve-invoice?token=${encodeURIComponent(token)}`;
    const nowIso = now.toISOString();

    const record: StoredEsignRecord = {
      id,
      tokenHash,
      verificationCode,
      documentId: parsePositiveInt(req.body?.documentId),
      documentNumber,
      bookingId: parsePositiveInt(req.body?.bookingId),
      bookingRef: sanitizeText(req.body?.bookingRef, 80),
      clientName,
      serviceName,
      currency,
      grandTotal,
      issueDate: sanitizeText(req.body?.issueDate || nowIso.slice(0, 10), 20),
      dueDate: sanitizeText(req.body?.dueDate, 20),
      notes: sanitizeText(req.body?.notes, 600),
      lineItems,
      directorName: sanitizeText(req.body?.directorName || "JITO", 120),
      directorTitle: sanitizeText(req.body?.directorTitle || "Direktur Utama", 120),
      requestedByEmail: actor.email || actor.uid || "finance",
      status: "PENDING",
      createdAt: nowIso,
      expiresAt: expiresDate.toISOString(),
      expiryHours,
      approvalPath,
      auditTrail: [
        {
          action: "CREATED",
          actor: actor.email || actor.uid || "finance",
          timestamp: nowIso,
          note: `Tautan E-Sign dibuat (berlaku ${expiryHours} jam).`,
        },
      ],
    };

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7901)`);
      const [row] = await tx
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, ESIGN_SETTINGS_KEY));
      const existing: StoredEsignRecord[] = row?.value ? JSON.parse(row.value) : [];
      existing.unshift(record);
      const serialized = JSON.stringify(existing.slice(0, 200));
      await tx
        .insert(appSettings)
        .values({ key: ESIGN_SETTINGS_KEY, value: serialized })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: serialized },
        });
    });

    const origin = buildPublicOrigin(req);
    return res.status(201).json({
      request: toStaffView(record),
      approvalUrl: origin ? `${origin}${approvalPath}` : approvalPath,
    });
  } catch (err) {
    console.error("Error creating invoice e-sign:", err);
    return res.status(500).json({ error: "Gagal membuat tautan approval e-sign." });
  }
});

// 5. Regenerate token & expiry time for an existing request
hotelEsignProtectedRouter.post("/invoice-esign/:id/regenerate", async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    if (actor.role === "viewer") {
      return res.status(403).json({ error: "Akun viewer tidak dapat memperbarui link e-sign." });
    }
    const id = sanitizeText(req.params.id, 80);
    const requestedHours = Number(req.body?.expiryHours ?? 24);
    const expiryHours = Math.min(720, Math.max(1, Number.isFinite(requestedHours) ? Math.round(requestedHours) : 24));
    const now = new Date();
    const nowIso = now.toISOString();
    const newExpiresIso = new Date(now.getTime() + expiryHours * 3600_000).toISOString();
    const newToken = generateApprovalToken();
    const newTokenHash = hashToken(newToken);
    const newApprovalPath = `/approve-invoice?token=${encodeURIComponent(newToken)}`;

    const updated = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7901)`);
      const [row] = await tx
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, ESIGN_SETTINGS_KEY));
      const records: StoredEsignRecord[] = row?.value ? JSON.parse(row.value) : [];
      const idx = records.findIndex((r) => r.id === id);
      if (idx === -1) return null;
      const cur = records[idx];
      if (cur.status === "APPROVED_SIGNED") return "ALREADY_SIGNED" as const;

      const next: StoredEsignRecord = {
        ...cur,
        tokenHash: newTokenHash,
        approvalPath: newApprovalPath,
        status: "PENDING",
        revokedAt: null,
        expiresAt: newExpiresIso,
        expiryHours,
        auditTrail: [
          ...(Array.isArray(cur.auditTrail) ? cur.auditTrail : []),
          {
            action: "REGENERATED",
            actor: actor.email || actor.uid || "finance",
            timestamp: nowIso,
            note: `Tautan baru dibuat (berlaku ${expiryHours} jam).`,
          },
        ],
      };
      records[idx] = next;
      const serialized = JSON.stringify(records);
      await tx
        .insert(appSettings)
        .values({ key: ESIGN_SETTINGS_KEY, value: serialized })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: serialized },
        });
      return next;
    });

    if (!updated) return res.status(404).json({ error: "Permintaan e-sign tidak ditemukan." });
    if (updated === "ALREADY_SIGNED") {
      return res.status(409).json({ error: "Dokumen yang sudah ditandatangani tidak dapat diganti tautannya." });
    }
    const origin = buildPublicOrigin(req);
    return res.json({
      request: toStaffView(updated),
      approvalUrl: origin ? `${origin}${newApprovalPath}` : newApprovalPath,
    });
  } catch (err) {
    console.error("Error regenerating e-sign link:", err);
    return res.status(500).json({ error: "Gagal memperbarui tautan e-sign." });
  }
});

// 6. Revoke active e-sign link
hotelEsignProtectedRouter.post("/invoice-esign/:id/revoke", async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    if (actor.role === "viewer") {
      return res.status(403).json({ error: "Akun viewer tidak dapat mencabut link e-sign." });
    }
    const id = sanitizeText(req.params.id, 80);
    const nowIso = new Date().toISOString();
    const updated = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(7901)`);
      const [row] = await tx
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, ESIGN_SETTINGS_KEY));
      const records: StoredEsignRecord[] = row?.value ? JSON.parse(row.value) : [];
      const idx = records.findIndex((r) => r.id === id);
      if (idx === -1) return null;
      const cur = records[idx];
      if (cur.status === "APPROVED_SIGNED") return "ALREADY_SIGNED" as const;

      const next: StoredEsignRecord = {
        ...cur,
        status: "REVOKED",
        revokedAt: nowIso,
        auditTrail: [
          ...(Array.isArray(cur.auditTrail) ? cur.auditTrail : []),
          {
            action: "REVOKED",
            actor: actor.email || actor.uid || "finance",
            timestamp: nowIso,
            note: "Tautan dicabut secara manual.",
          },
        ],
      };
      records[idx] = next;
      const serialized = JSON.stringify(records);
      await tx
        .insert(appSettings)
        .values({ key: ESIGN_SETTINGS_KEY, value: serialized })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: { value: serialized },
        });
      return next;
    });

    if (!updated) return res.status(404).json({ error: "Permintaan e-sign tidak ditemukan." });
    if (updated === "ALREADY_SIGNED") {
      return res.status(409).json({ error: "Dokumen yang sudah ditandatangani tidak dapat dicabut." });
    }
    return res.json({ request: toStaffView(updated) });
  } catch (err) {
    console.error("Error revoking e-sign link:", err);
    return res.status(500).json({ error: "Gagal mencabut tautan e-sign." });
  }
});

// 7. Delete e-sign entry (Admin / Finance)
hotelEsignProtectedRouter.delete(
  "/invoice-esign/:id",
  requireRole("admin", "finance"),
  async (req, res) => {
    try {
      const id = sanitizeText(req.params.id, 80);
      const deleted = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(7901)`);
        const [row] = await tx
          .select()
          .from(appSettings)
          .where(eq(appSettings.key, ESIGN_SETTINGS_KEY));
        const records: StoredEsignRecord[] = row?.value ? JSON.parse(row.value) : [];
        const next = records.filter((r) => r.id !== id);
        if (next.length === records.length) return false;
        const serialized = JSON.stringify(next);
        await tx
          .insert(appSettings)
          .values({ key: ESIGN_SETTINGS_KEY, value: serialized })
          .onConflictDoUpdate({
            target: appSettings.key,
            set: { value: serialized },
          });
        return true;
      });
      if (!deleted) {
        return res.status(404).json({ error: "Permintaan e-sign tidak ditemukan." });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error("Error deleting e-sign record:", err);
      return res.status(500).json({ error: "Gagal menghapus data e-sign." });
    }
  }
);
