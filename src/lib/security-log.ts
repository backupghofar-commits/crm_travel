export type SecurityLogLevel = 'info' | 'warn' | 'error';

export interface SecurityLogEvent {
  event: string;
  level?: SecurityLogLevel;
  requestId?: string | null;
  actorUid?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  method?: string;
  path?: string;
  statusCode?: number;
  ip?: string | null;
  reason?: string;
  targetType?: string;
  targetId?: string | number | null;
  detail?: Record<string, string | number | boolean | null | undefined>;
}

const REDACTED_KEYS = /(authorization|token|password|secret|apikey|api_key|cookie|credential|private|filedata|attachmentdata|databas64|database64)/i;

function sanitizeDetail(
  detail?: Record<string, string | number | boolean | null | undefined>
): Record<string, string | number | boolean | null> | undefined {
  if (!detail) return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(detail)) {
    if (REDACTED_KEYS.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (value === undefined) continue;
    if (typeof value === 'string') {
      out[key] = value.slice(0, 240);
    } else {
      out[key] = value;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Emits single-line structured JSON security/audit logs without leaking
 * tokens, secrets, passwords, cookies, or raw uploaded file payloads.
 */
export function logSecurityEvent(input: SecurityLogEvent): void {
  const level: SecurityLogLevel = input.level || 'info';
  const entry: Record<string, unknown> = {
    ts: new Date().toISOString(),
    stream: 'tamima_security',
    level,
    event: input.event,
    ...(input.requestId ? { requestId: String(input.requestId).slice(0, 64) } : {}),
    ...(input.actorUid ? { actorUid: String(input.actorUid).slice(0, 128) } : {}),
    ...(input.actorEmail ? { actorEmail: String(input.actorEmail).slice(0, 180) } : {}),
    ...(input.actorRole ? { actorRole: String(input.actorRole).slice(0, 32) } : {}),
    ...(input.method ? { method: String(input.method).toUpperCase().slice(0, 12) } : {}),
    ...(input.path ? { path: String(input.path).slice(0, 240) } : {}),
    ...(typeof input.statusCode === 'number' ? { statusCode: input.statusCode } : {}),
    ...(input.ip ? { ip: String(input.ip).slice(0, 64) } : {}),
    ...(input.reason ? { reason: String(input.reason).slice(0, 240) } : {}),
    ...(input.targetType ? { targetType: String(input.targetType).slice(0, 48) } : {}),
    ...(input.targetId !== undefined && input.targetId !== null ? { targetId: input.targetId } : {}),
  };

  const cleanDetail = sanitizeDetail(input.detail);
  if (cleanDetail) {
    entry.detail = cleanDetail;
  }

  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export function extractRequestId(headers: Record<string, unknown>): string | null {
  const raw = headers['x-request-id'];
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().slice(0, 64);
  }
  return null;
}

export function sanitizeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]').slice(0, 300);
  }
  return String(err).slice(0, 300);
}
