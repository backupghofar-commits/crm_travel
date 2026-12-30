import { Router, type Request, type Response, type NextFunction } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { accountingAuditLogs, appSettings, users } from '../db/schema.ts';
import {
  APP_USER_ROLES,
  isBootstrappedAdminEmail,
  normalizeAppUserRole,
  type AppUserRole,
} from '../db/users.ts';
import {
  ACCESS_MATRIX_KEY,
  APP_SETTINGS_KEY_MAP,
  DEFAULT_ACCESS_MATRIX,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_FEATURE_ENTITLEMENTS,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_SYSTEM_SETTINGS,
  DEFAULT_TRANSACTION_SETTINGS,
  ENTITLEMENTS_KEY,
  FEATURE_CATALOG,
  diffSettingsObjects,
  isFeatureEntitled,
  validateAndNormalizeAccessMatrix,
  validateAndNormalizeDisplay,
  validateAndNormalizeEntitlements,
  validateAndNormalizeFinance,
  validateAndNormalizeNotifications,
  validateAndNormalizeSecurity,
  validateAndNormalizeSystem,
  validateAndNormalizeTransactions,
  validateSettingsSection,
  type AccessMatrix,
  type ExtendedAdminSettings,
  type FeatureEntitlements,
  type FeatureKey,
  type SettingsSectionKey,
} from '../lib/admin-settings.ts';
import { getVerifiedActor, requireRole } from '../middleware/auth.ts';
import { extractRequestId, logSecurityEvent } from '../lib/security-log.ts';

export const adminSettingsRouter = Router();

const ENV_LABEL = String(process.env.NODE_ENV || 'development').toLowerCase();

function safeJsonParse<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadExtendedAdminSettings(): Promise<ExtendedAdminSettings> {
  const keys = [
    ...Object.values(APP_SETTINGS_KEY_MAP),
    ACCESS_MATRIX_KEY,
    ENTITLEMENTS_KEY,
  ];
  const rows = await db
    .select({ key: appSettings.key, value: appSettings.value })
    .from(appSettings)
    .where(inArray(appSettings.key, keys));

  const map = new Map(rows.map((r) => [r.key, r.value]));

  const fin = validateAndNormalizeFinance(
    safeJsonParse(map.get(APP_SETTINGS_KEY_MAP.finance), DEFAULT_FINANCE_SETTINGS)
  ).value ?? DEFAULT_FINANCE_SETTINGS;
  const tx = validateAndNormalizeTransactions(
    safeJsonParse(map.get(APP_SETTINGS_KEY_MAP.transactions), DEFAULT_TRANSACTION_SETTINGS)
  ).value ?? DEFAULT_TRANSACTION_SETTINGS;
  const disp = validateAndNormalizeDisplay(
    safeJsonParse(map.get(APP_SETTINGS_KEY_MAP.display), DEFAULT_DISPLAY_SETTINGS)
  ).value ?? DEFAULT_DISPLAY_SETTINGS;
  const notif = validateAndNormalizeNotifications(
    safeJsonParse(map.get(APP_SETTINGS_KEY_MAP.notifications), DEFAULT_NOTIFICATION_SETTINGS)
  ).value ?? DEFAULT_NOTIFICATION_SETTINGS;
  const sec = validateAndNormalizeSecurity(
    safeJsonParse(map.get(APP_SETTINGS_KEY_MAP.security), DEFAULT_SECURITY_SETTINGS)
  ).value ?? DEFAULT_SECURITY_SETTINGS;
  const sys = validateAndNormalizeSystem(
    safeJsonParse(map.get(APP_SETTINGS_KEY_MAP.system), DEFAULT_SYSTEM_SETTINGS),
    ENV_LABEL
  ).value ?? { ...DEFAULT_SYSTEM_SETTINGS, environmentLabel: ENV_LABEL };
  const accessMatrix = validateAndNormalizeAccessMatrix(
    safeJsonParse(map.get(ACCESS_MATRIX_KEY), DEFAULT_ACCESS_MATRIX)
  ).value ?? DEFAULT_ACCESS_MATRIX;
  const entitlements = validateAndNormalizeEntitlements(
    safeJsonParse(map.get(ENTITLEMENTS_KEY), DEFAULT_FEATURE_ENTITLEMENTS)
  ).value ?? DEFAULT_FEATURE_ENTITLEMENTS;

  return {
    finance: fin,
    transactions: tx,
    display: disp,
    notifications: notif,
    security: sec,
    system: sys,
    accessMatrix,
    entitlements,
  };
}

/**
 * Backend authorization guard for subscription/feature-gated mutations.
 * Never disables read access to existing business records.
 */
export function requireFeatureEntitlement(featureKey: FeatureKey) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const bundle = await loadExtendedAdminSettings();
      if (!isFeatureEntitled(bundle.entitlements, featureKey)) {
        const actor = getVerifiedActor(req);
        logSecurityEvent({
          level: 'warn',
          event: 'feature_entitlement_blocked',
          requestId: extractRequestId(req.headers),
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: actor.role,
          method: req.method,
          path: req.originalUrl || req.path,
          statusCode: 403,
          detail: { featureKey, planTier: bundle.entitlements.planTier },
        });
        return res.status(403).json({
          error: `Feature "${featureKey}" is currently locked by workspace entitlements. Existing business records remain readable.`,
          code: 'FEATURE_LOCKED',
          featureKey,
        });
      }
      if (featureKey === 'aiFinanceAssistant' && !bundle.security.allowReadOnlyAiAssistant) {
        return res.status(403).json({
          error: 'Read-only AI Finance Assistant is disabled by Security Settings.',
          code: 'SECURITY_POLICY_DISABLED',
        });
      }
      return next();
    } catch (err) {
      console.error('Feature entitlement check error:', err);
      return res.status(500).json({ error: 'Unable to verify feature entitlement.' });
    }
  };
}

/* ==========================================================================
   1. READ FULL EXTENDED SETTINGS BUNDLE
   ========================================================================== */

adminSettingsRouter.get('/', async (_req, res) => {
  try {
    const bundle = await loadExtendedAdminSettings();
    return res.json({
      settings: bundle,
      featureCatalog: FEATURE_CATALOG,
    });
  } catch (err) {
    console.error('Load admin settings error:', err);
    return res.status(500).json({ error: 'Unable to load extended settings.' });
  }
});

/* ==========================================================================
   2. UPDATE VALIDATED SETTINGS SECTION (WITH AUDIT LOGGING)
   ========================================================================== */

const ALLOWED_SECTIONS = new Set<SettingsSectionKey>([
  'finance',
  'transactions',
  'display',
  'notifications',
  'security',
  'system',
]);

adminSettingsRouter.patch('/:section', async (req, res) => {
  try {
    const section = String(req.params.section || '').trim().toLowerCase() as SettingsSectionKey;
    if (!ALLOWED_SECTIONS.has(section)) {
      return res.status(400).json({ error: `Unknown settings section "${section}".` });
    }

    const actor = getVerifiedActor(req);
    const isAdminOnly = section === 'security' || section === 'system';
    if (isAdminOnly && actor.role !== 'admin') {
      return res.status(403).json({
        error: `Forbidden: Only admin users may update ${section} settings.`,
      });
    }
    if (!isAdminOnly && actor.role !== 'admin' && actor.role !== 'finance') {
      return res.status(403).json({
        error: `Forbidden: Role "${actor.role}" cannot modify workspace settings.`,
      });
    }

    const validated = validateSettingsSection(section, req.body, ENV_LABEL);
    if (validated.error || !validated.value) {
      return res.status(400).json({ error: validated.error || 'Invalid settings payload.' });
    }

    const storageKey = APP_SETTINGS_KEY_MAP[section];
    const [existingRow] = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, storageKey))
      .limit(1);

    const beforeObj = safeJsonParse<Record<string, unknown>>(existingRow?.value, {});
    const afterObj = validated.value as Record<string, unknown>;
    const changes = diffSettingsObjects(beforeObj, afterObj);
    const serialized = JSON.stringify(afterObj);

    await db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: storageKey, value: serialized })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: serialized } });

      await tx.insert(accountingAuditLogs).values({
        entityType: 'SYSTEM_SETTINGS',
        entityId: null,
        action: `SETTINGS_UPDATED_${section.toUpperCase()}`,
        actorUid: actor.uid,
        actorEmail: actor.email,
        beforeJson: JSON.stringify(beforeObj),
        afterJson: serialized,
        reason: `Changed fields: ${changes.map((c) => c.field).join(', ') || 'none'}`,
      });
    });

    logSecurityEvent({
      level: isAdminOnly ? 'warn' : 'info',
      event: 'admin_settings_updated',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      targetType: 'settings_section',
      targetId: section,
      detail: { changedFields: changes.map((c) => c.field).join(',') || 'none' },
    });

    const updated = await loadExtendedAdminSettings();
    return res.json({ settings: updated, changes });
  } catch (err) {
    console.error('Update admin settings section error:', err);
    return res.status(500).json({ error: 'Unable to save settings section.' });
  }
});

/* ==========================================================================
   3. ACCESS MANAGEMENT (ROLE PERMISSION MATRIX)
   ========================================================================== */

adminSettingsRouter.get('/access-matrix', requireRole('admin', 'finance'), async (_req, res) => {
  try {
    const bundle = await loadExtendedAdminSettings();
    return res.json({ accessMatrix: bundle.accessMatrix });
  } catch (err) {
    console.error('Get access matrix error:', err);
    return res.status(500).json({ error: 'Unable to load access matrix.' });
  }
});

adminSettingsRouter.put('/access-matrix', requireRole('admin'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const validated = validateAndNormalizeAccessMatrix(req.body?.accessMatrix ?? req.body);
    if (validated.error || !validated.value) {
      return res.status(400).json({ error: validated.error || 'Invalid access matrix.' });
    }

    const [existingRow] = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, ACCESS_MATRIX_KEY))
      .limit(1);
    const before = safeJsonParse<AccessMatrix>(existingRow?.value, DEFAULT_ACCESS_MATRIX);
    const serialized = JSON.stringify(validated.value);

    await db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: ACCESS_MATRIX_KEY, value: serialized })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: serialized } });

      await tx.insert(accountingAuditLogs).values({
        entityType: 'ACCESS_MATRIX',
        entityId: null,
        action: 'ACCESS_MATRIX_UPDATED',
        actorUid: actor.uid,
        actorEmail: actor.email,
        beforeJson: JSON.stringify(before),
        afterJson: serialized,
        reason: 'Role permission matrix updated by administrator.',
      });
    });

    logSecurityEvent({
      level: 'warn',
      event: 'access_matrix_updated',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
    });

    return res.json({ accessMatrix: validated.value });
  } catch (err) {
    console.error('Update access matrix error:', err);
    return res.status(500).json({ error: 'Unable to update access matrix.' });
  }
});

/* ==========================================================================
   4. SUBSCRIPTION / FEATURE ENTITLEMENTS (INTERNAL, NO EXTERNAL BILLING)
   ========================================================================== */

adminSettingsRouter.get('/entitlements', async (_req, res) => {
  try {
    const bundle = await loadExtendedAdminSettings();
    return res.json({
      entitlements: bundle.entitlements,
      featureCatalog: FEATURE_CATALOG,
    });
  } catch (err) {
    console.error('Get entitlements error:', err);
    return res.status(500).json({ error: 'Unable to load feature entitlements.' });
  }
});

adminSettingsRouter.put('/entitlements', requireRole('admin'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const validated = validateAndNormalizeEntitlements(req.body);
    if (validated.error || !validated.value) {
      return res.status(400).json({ error: validated.error || 'Invalid entitlements payload.' });
    }

    const [existingRow] = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, ENTITLEMENTS_KEY))
      .limit(1);
    const before = safeJsonParse<FeatureEntitlements>(existingRow?.value, DEFAULT_FEATURE_ENTITLEMENTS);
    const serialized = JSON.stringify(validated.value);

    await db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: ENTITLEMENTS_KEY, value: serialized })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: serialized } });

      await tx.insert(accountingAuditLogs).values({
        entityType: 'FEATURE_ENTITLEMENTS',
        entityId: null,
        action: 'ENTITLEMENTS_UPDATED',
        actorUid: actor.uid,
        actorEmail: actor.email,
        beforeJson: JSON.stringify(before),
        afterJson: serialized,
        reason: validated.value!.updatedReason,
      });
    });

    logSecurityEvent({
      level: 'warn',
      event: 'feature_entitlements_updated',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      detail: {
        planTier: validated.value.planTier,
        lockedFeatures: Object.entries(validated.value.features)
          .filter(([, enabled]) => !enabled)
          .map(([k]) => k)
          .join(',') || 'none',
      },
    });

    return res.json({ entitlements: validated.value });
  } catch (err) {
    console.error('Update entitlements error:', err);
    return res.status(500).json({ error: 'Unable to update feature entitlements.' });
  }
});

/* ==========================================================================
   5. USER MANAGEMENT WITH AUDIT TRAIL (REUSES EXISTING users TABLE)
   ========================================================================== */

adminSettingsRouter.get('/users', requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        active: users.active,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.id));
    return res.json({
      users: rows.map((u) => ({
        ...u,
        isProtectedOwner: isBootstrappedAdminEmail(u.email),
      })),
    });
  } catch (err) {
    console.error('List users error:', err);
    return res.status(500).json({ error: 'Unable to load users directory.' });
  }
});

adminSettingsRouter.patch('/users/:id', requireRole('admin'), async (req, res) => {
  try {
    const actor = getVerifiedActor(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const hasRole = b.role !== undefined;
    const hasActive = b.active !== undefined;
    const hasName = b.displayName !== undefined;
    if (!hasRole && !hasActive && !hasName) {
      return res.status(400).json({ error: 'Provide role, active, or displayName to update.' });
    }

    let nextRole: AppUserRole | undefined;
    if (hasRole) {
      const r = String(b.role).trim().toLowerCase();
      if (!(APP_USER_ROLES as readonly string[]).includes(r)) {
        return res.status(400).json({ error: `Role must be one of: ${APP_USER_ROLES.join(', ')}.` });
      }
      nextRole = r as AppUserRole;
    }
    let nextActive: boolean | undefined;
    if (hasActive) {
      if (typeof b.active !== 'boolean') {
        return res.status(400).json({ error: 'active must be a boolean.' });
      }
      nextActive = b.active;
    }
    const nextName = hasName ? String(b.displayName ?? '').trim().slice(0, 140) || null : undefined;

    const result = await db.transaction(async (tx) => {
      const [target] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
      if (!target) return { status: 404 as const, error: 'User not found.' };

      const currentRole = normalizeAppUserRole(target.role);
      const finalRole = nextRole ?? currentRole;
      const finalActive = nextActive ?? Boolean(target.active);
      const finalName = nextName !== undefined ? nextName : target.displayName;

      if (target.uid === actor.uid && (finalRole !== 'admin' || !finalActive)) {
        return { status: 400 as const, error: 'You cannot demote or deactivate your own admin account.' };
      }
      if (isBootstrappedAdminEmail(target.email) && (finalRole !== 'admin' || !finalActive)) {
        return { status: 400 as const, error: 'The primary owner admin account cannot be demoted or deactivated.' };
      }
      if (currentRole === 'admin' && target.active && (finalRole !== 'admin' || !finalActive)) {
        const activeAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.active, true)));
        if (activeAdmins.length <= 1) {
          return { status: 400 as const, error: 'Cannot demote or deactivate the last active admin.' };
        }
      }

      const [updated] = await tx
        .update(users)
        .set({ role: finalRole, active: finalActive, displayName: finalName })
        .where(eq(users.id, target.id))
        .returning({
          id: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          active: users.active,
          createdAt: users.createdAt,
        });

      await tx.insert(accountingAuditLogs).values({
        entityType: 'USER_ROLE',
        entityId: target.id,
        action: 'USER_ACCESS_UPDATED',
        actorUid: actor.uid,
        actorEmail: actor.email,
        beforeJson: JSON.stringify({ role: currentRole, active: Boolean(target.active), displayName: target.displayName }),
        afterJson: JSON.stringify({ role: finalRole, active: finalActive, displayName: finalName }),
        reason: `Updated access for ${target.email}`,
      });

      return { status: 200 as const, updated };
    });

    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }

    logSecurityEvent({
      level: 'warn',
      event: 'admin_user_access_updated',
      requestId: extractRequestId(req.headers),
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 200,
      targetType: 'user',
      targetId: result.updated.id,
      detail: { targetEmail: result.updated.email, role: result.updated.role, active: result.updated.active },
    });

    return res.json({
      user: {
        ...result.updated,
        isProtectedOwner: isBootstrappedAdminEmail(result.updated.email),
      },
    });
  } catch (err) {
    console.error('Update user access error:', err);
    return res.status(500).json({ error: 'Unable to update user access.' });
  }
});

/* ==========================================================================
   6. SENSITIVE CONFIGURATION AUDIT LOG
   ========================================================================== */

adminSettingsRouter.get('/audit-log', requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(accountingAuditLogs)
      .where(
        inArray(accountingAuditLogs.entityType, [
          'SYSTEM_SETTINGS',
          'ACCESS_MATRIX',
          'FEATURE_ENTITLEMENTS',
          'USER_ROLE',
          'APPROVAL_REQUEST',
        ])
      )
      .orderBy(desc(accountingAuditLogs.createdAt), desc(accountingAuditLogs.id))
      .limit(120);
    return res.json({ logs: rows });
  } catch (err) {
    console.error('Load config audit log error:', err);
    return res.status(500).json({ error: 'Unable to load audit log.' });
  }
});
