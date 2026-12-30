import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser, type AppUserRecord, type AppUserRole } from '../db/users.ts';
import { extractRequestId, logSecurityEvent, sanitizeErrorMessage } from '../lib/security-log.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  appUser?: AppUserRecord;
}

export interface VerifiedActor {
  uid: string;
  email: string | null;
  role: AppUserRole;
}

type TokenVerifier = (token: string) => Promise<DecodedIdToken>;

const defaultTokenVerifier: TokenVerifier = (token) => adminAuth.verifyIdToken(token);
let activeTokenVerifier: TokenVerifier = defaultTokenVerifier;

/**
 * Allows automated in-process test suites to inject a token verifier without
 * exposing any HTTP bypass or weakening the live server. Strictly forbidden in
 * production mode.
 */
export function setTokenVerifierForTesting(fn: TokenVerifier | null): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('setTokenVerifierForTesting cannot be used in production.');
  }
  activeTokenVerifier = fn ?? defaultTokenVerifier;
}

export function getVerifiedActor(req: Request): VerifiedActor {
  const authReq = req as AuthRequest;
  if (authReq.appUser) {
    return {
      uid: authReq.appUser.uid,
      email: authReq.appUser.email || null,
      role: authReq.appUser.role,
    };
  }
  if (authReq.user?.uid) {
    return {
      uid: authReq.user.uid,
      email: authReq.user.email || null,
      role: 'viewer',
    };
  }
  throw new Error('Verified actor missing from authenticated request context.');
}

function getClientIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const requestId = extractRequestId(req.headers);
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    logSecurityEvent({
      level: 'warn',
      event: 'auth_rejected',
      requestId,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 401,
      ip: getClientIp(req),
      reason: 'missing_bearer_token',
    });
    return res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    logSecurityEvent({
      level: 'warn',
      event: 'auth_rejected',
      requestId,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 401,
      ip: getClientIp(req),
      reason: 'empty_bearer_token',
    });
    return res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
  }

  let decodedToken: DecodedIdToken;
  try {
    decodedToken = await activeTokenVerifier(token);
  } catch (error) {
    logSecurityEvent({
      level: 'warn',
      event: 'auth_rejected',
      requestId,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 401,
      ip: getClientIp(req),
      reason: 'invalid_or_expired_token',
      detail: { err: sanitizeErrorMessage(error) },
    });
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }

  const uid = typeof decodedToken.uid === 'string' ? decodedToken.uid.trim() : '';
  const email = typeof decodedToken.email === 'string' ? decodedToken.email.trim().toLowerCase() : '';
  if (!uid || uid.length > 128) {
    logSecurityEvent({
      level: 'warn',
      event: 'auth_rejected',
      requestId,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 401,
      ip: getClientIp(req),
      reason: 'invalid_uid_claim',
    });
    return res.status(401).json({ error: 'Unauthorized: Invalid user identifier' });
  }
  if (!email || decodedToken.email_verified !== true) {
    logSecurityEvent({
      level: 'warn',
      event: 'auth_rejected',
      requestId,
      actorUid: uid,
      actorEmail: email || null,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 403,
      ip: getClientIp(req),
      reason: !email ? 'missing_email_claim' : 'email_not_verified',
    });
    return res.status(403).json({ error: 'Forbidden: Verified email address is required' });
  }

  try {
    const displayName = typeof decodedToken.name === 'string' ? decodedToken.name : null;
    const appUser = await getOrCreateUser(uid, email, displayName);
    if (!appUser.active) {
      logSecurityEvent({
        level: 'warn',
        event: 'auth_rejected',
        requestId,
        actorUid: appUser.uid,
        actorEmail: appUser.email,
        actorRole: appUser.role,
        method: req.method,
        path: req.originalUrl || req.path,
        statusCode: 403,
        ip: getClientIp(req),
        reason: 'account_deactivated',
      });
      return res.status(403).json({ error: 'Forbidden: User account has been deactivated' });
    }
    req.user = decodedToken;
    req.appUser = appUser;
    return next();
  } catch (error) {
    logSecurityEvent({
      level: 'error',
      event: 'auth_profile_error',
      requestId,
      actorUid: uid,
      actorEmail: email,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 500,
      ip: getClientIp(req),
      detail: { err: sanitizeErrorMessage(error) },
    });
    return res.status(500).json({ error: 'Failed to resolve authenticated user profile' });
  }
};

export function requireRole(...allowed: AppUserRole[]) {
  const allowedSet = new Set<AppUserRole>(allowed);
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const requestId = extractRequestId(req.headers);
    if (!req.appUser) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (!allowedSet.has(req.appUser.role)) {
      logSecurityEvent({
        level: 'warn',
        event: 'rbac_denied',
        requestId,
        actorUid: req.appUser.uid,
        actorEmail: req.appUser.email,
        actorRole: req.appUser.role,
        method: req.method,
        path: req.originalUrl || req.path,
        statusCode: 403,
        ip: getClientIp(req),
        detail: { requiredRoles: allowed.join(',') },
      });
      return res.status(403).json({
        error: `Forbidden: Role "${req.appUser.role}" is not permitted for this action.`,
      });
    }
    return next();
  };
}

const VIEWER_ALLOWED_POST_PATHS = new Set<string>([
  '/exports/document.xlsx',
  '/exports/statement.xlsx',
]);

export const blockViewerWrites = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (req.appUser?.role !== 'viewer') {
    return next();
  }
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  if (method === 'POST' && VIEWER_ALLOWED_POST_PATHS.has(req.path)) {
    return next();
  }
  logSecurityEvent({
    level: 'warn',
    event: 'viewer_write_blocked',
    requestId: extractRequestId(req.headers),
    actorUid: req.appUser.uid,
    actorEmail: req.appUser.email,
    actorRole: req.appUser.role,
    method,
    path: req.originalUrl || req.path,
    statusCode: 403,
    ip: getClientIp(req),
  });
  return res.status(403).json({
    error: 'Forbidden: Viewer accounts have read-only access.',
  });
};
