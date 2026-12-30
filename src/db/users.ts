import { db } from './index.ts';
import { users } from './schema.ts';
import { eq } from 'drizzle-orm';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'div.marketingtamima@gmail.com';
export const APP_USER_ROLES = ['admin', 'finance', 'staff', 'viewer'] as const;
export type AppUserRole = (typeof APP_USER_ROLES)[number];

export interface AppUserRecord {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  role: AppUserRole;
  active: boolean;
  createdAt: Date | null;
}

export function normalizeAppUserRole(raw: unknown): AppUserRole {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'admin' || value === 'finance' || value === 'staff' || value === 'viewer') {
    return value;
  }
  return 'viewer';
}

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return String(email || '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
}

function toRecord(row: typeof users.$inferSelect): AppUserRecord {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName ?? null,
    role: normalizeAppUserRole(row.role),
    active: Boolean(row.active),
    createdAt: row.createdAt ?? null,
  };
}

/**
 * Upserts a verified Firebase user into the local RBAC directory.
 * Never accepts a role from client input: the bootstrapped owner email is
 * always assigned `admin` (and kept active), while new unknown users default to `viewer`.
 */
export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null
): Promise<AppUserRecord> {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const cleanName = displayName ? String(displayName).trim().slice(0, 140) : null;
  const isOwner = isBootstrappedAdminEmail(normalizedEmail);

  const [existing] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (existing) {
    const nextRole: AppUserRole = isOwner ? 'admin' : normalizeAppUserRole(existing.role);
    const nextActive = isOwner ? true : Boolean(existing.active);
    const needsUpdate =
      existing.email !== normalizedEmail ||
      (cleanName !== null && existing.displayName !== cleanName) ||
      existing.role !== nextRole ||
      existing.active !== nextActive;

    if (!needsUpdate) {
      return toRecord(existing);
    }

    const [updated] = await db
      .update(users)
      .set({
        email: normalizedEmail,
        ...(cleanName !== null ? { displayName: cleanName } : {}),
        role: nextRole,
        active: nextActive,
      })
      .where(eq(users.id, existing.id))
      .returning();

    return toRecord(updated ?? existing);
  }

  const [inserted] = await db
    .insert(users)
    .values({
      uid,
      email: normalizedEmail,
      displayName: cleanName,
      role: isOwner ? 'admin' : 'viewer',
      active: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: normalizedEmail,
        ...(cleanName !== null ? { displayName: cleanName } : {}),
        ...(isOwner ? { role: 'admin', active: true } : {}),
      },
    })
    .returning();

  return toRecord(inserted);
}
