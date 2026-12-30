import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  blockViewerWrites,
  getVerifiedActor,
  requireAuth,
  requireRole,
  setTokenVerifierForTesting,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import {
  extractRequestId,
  logSecurityEvent,
  sanitizeErrorMessage,
} from '../src/lib/security-log.ts';
import {
  isAllowedBinaryImageOrPdf,
  matchesMimeMagicBytes,
} from '../src/lib/upload-validation.ts';
import type { AppUserRecord, AppUserRole } from '../src/db/users.ts';

interface MockResponse {
  statusCode: number;
  body: unknown;
  status(code: number): MockResponse;
  json(payload: unknown): MockResponse;
}

function makeMockRes(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

function makeAppUser(role: AppUserRole, overrides: Partial<AppUserRecord> = {}): AppUserRecord {
  return {
    id: 1,
    uid: `uid-${role}`,
    email: `${role}@tamima.test`,
    displayName: `Test ${role}`,
    role,
    active: true,
    createdAt: new Date(),
    ...overrides,
  };
}

function makeReq(overrides: Partial<AuthRequest> = {}): AuthRequest {
  return {
    method: 'GET',
    path: '/bookings',
    originalUrl: '/api/bookings',
    headers: { 'x-request-id': 'req_test_123456' },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    ...overrides,
  } as unknown as AuthRequest;
}

function makeDecodedToken(overrides: Partial<DecodedIdToken> = {}): DecodedIdToken {
  return {
    uid: 'firebase-uid-123',
    email: 'staff@tamima.test',
    email_verified: true,
    aud: 'argon-raceway-2ds98',
    auth_time: 1,
    exp: 9999999999,
    iat: 1,
    iss: 'https://securetoken.google.com/argon-raceway-2ds98',
    sub: 'firebase-uid-123',
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    ...overrides,
  };
}

function withMutedLogs<T>(fn: () => T): { result: T; lines: string[] } {
  const lines: string[] = [];
  const origInfo = console.info;
  const origWarn = console.warn;
  const origError = console.error;
  console.info = (msg?: unknown) => lines.push(String(msg ?? ''));
  console.warn = (msg?: unknown) => lines.push(String(msg ?? ''));
  console.error = (msg?: unknown) => lines.push(String(msg ?? ''));
  try {
    return { result: fn(), lines };
  } finally {
    console.info = origInfo;
    console.warn = origWarn;
    console.error = origError;
  }
}

afterEach(() => {
  setTokenVerifierForTesting(null);
});

describe('Security hardening: authentication middleware', () => {
  it('rejects requests without an Authorization Bearer header with 401', async () => {
    const req = makeReq({ headers: { 'x-request-id': 'req_no_auth_01' } });
    const res = makeMockRes();
    let nextCalled = false;

    const { lines } = withMutedLogs(() => undefined);
    void lines;
    await requireAuth(req, res as any, () => {
      nextCalled = true;
    });

    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
    assert.deepEqual(res.body, { error: 'Unauthorized: Missing bearer token' });
  });

  it('rejects empty Bearer headers with 401', async () => {
    const req = makeReq({ headers: { authorization: 'Bearer    ' } });
    const res = makeMockRes();
    let nextCalled = false;

    await requireAuth(req, res as any, () => {
      nextCalled = true;
    });

    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
    assert.deepEqual(res.body, { error: 'Unauthorized: Empty bearer token' });
  });

  it('rejects invalid or expired tokens with 401 without echoing token details', async () => {
    setTokenVerifierForTesting(async () => {
      throw new Error('Expired token Bearer eyJhbGciOiJIUzI1NiJ9.secret');
    });
    const req = makeReq({ headers: { authorization: 'Bearer invalid.jwt.token' } });
    const res = makeMockRes();
    let nextCalled = false;

    const origWarn = console.warn;
    const logs: string[] = [];
    console.warn = (msg?: unknown) => logs.push(String(msg ?? ''));
    try {
      await requireAuth(req, res as any, () => {
        nextCalled = true;
      });
    } finally {
      console.warn = origWarn;
    }

    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
    assert.deepEqual(res.body, { error: 'Unauthorized: Invalid or expired token' });
    assert.equal(logs.some((l) => l.includes('eyJhbGciOiJIUzI1NiJ9')), false);
    assert.equal(logs.some((l) => l.includes('[REDACTED]')), true);
  });

  it('rejects tokens with missing or oversized uid claim with 401', async () => {
    setTokenVerifierForTesting(async () => makeDecodedToken({ uid: '   ' }));
    const resEmpty = makeMockRes();
    await requireAuth(
      makeReq({ headers: { authorization: 'Bearer valid-shape' } }),
      resEmpty as any,
      () => assert.fail('next should not run')
    );
    assert.equal(resEmpty.statusCode, 401);

    setTokenVerifierForTesting(async () => makeDecodedToken({ uid: 'x'.repeat(129) }));
    const resLong = makeMockRes();
    await requireAuth(
      makeReq({ headers: { authorization: 'Bearer valid-shape' } }),
      resLong as any,
      () => assert.fail('next should not run')
    );
    assert.equal(resLong.statusCode, 401);
  });

  it('rejects tokens missing email with 403', async () => {
    setTokenVerifierForTesting(async () => makeDecodedToken({ email: undefined }));
    const res = makeMockRes();
    await requireAuth(
      makeReq({ headers: { authorization: 'Bearer valid-shape' } }),
      res as any,
      () => assert.fail('next should not run')
    );
    assert.equal(res.statusCode, 403);
  });

  it('rejects tokens where email_verified is false OR undefined with 403', async () => {
    setTokenVerifierForTesting(async () => makeDecodedToken({ email_verified: false }));
    const resFalse = makeMockRes();
    await requireAuth(
      makeReq({ headers: { authorization: 'Bearer valid-shape' } }),
      resFalse as any,
      () => assert.fail('next should not run')
    );
    assert.equal(resFalse.statusCode, 403);

    setTokenVerifierForTesting(async () => makeDecodedToken({ email_verified: undefined }));
    const resUndefined = makeMockRes();
    await requireAuth(
      makeReq({ headers: { authorization: 'Bearer valid-shape' } }),
      resUndefined as any,
      () => assert.fail('next should not run')
    );
    assert.equal(resUndefined.statusCode, 403);
  });

  it('derives verified actor from authenticated context and throws if missing', () => {
    const actor = getVerifiedActor(makeReq({ appUser: makeAppUser('finance') }));
    assert.deepEqual(actor, {
      uid: 'uid-finance',
      email: 'finance@tamima.test',
      role: 'finance',
    });
    assert.throws(() => getVerifiedActor(makeReq()), /Verified actor missing/);
  });
});

describe('Security hardening: RBAC and read-only viewer guards', () => {
  it('blocks unauthenticated calls to requireRole with 401', () => {
    const guard = requireRole('admin');
    const res = makeMockRes();
    guard(makeReq(), res as any, () => assert.fail('next should not run'));
    assert.equal(res.statusCode, 401);
  });

  it('denies staff from admin/finance routes with 403', () => {
    const guard = requireRole('admin', 'finance');
    const res = makeMockRes();
    guard(makeReq({ appUser: makeAppUser('staff') }), res as any, () => assert.fail('next should not run'));
    assert.equal(res.statusCode, 403);
  });

  it('denies finance from admin-only routes with 403', () => {
    const guard = requireRole('admin');
    const res = makeMockRes();
    guard(makeReq({ appUser: makeAppUser('finance') }), res as any, () => assert.fail('next should not run'));
    assert.equal(res.statusCode, 403);
  });

  it('permits admin and finance on admin/finance routes', () => {
    const guard = requireRole('admin', 'finance');
    for (const role of ['admin', 'finance'] as const) {
      const res = makeMockRes();
      let passed = false;
      guard(makeReq({ appUser: makeAppUser(role) }), res as any, () => {
        passed = true;
      });
      assert.equal(passed, true, `${role} should be allowed`);
      assert.equal(res.statusCode, 200);
    }
  });

  it('keeps viewer read-only while allowing safe XLSX export POSTs', () => {
    const viewer = makeAppUser('viewer');

    let getAllowed = false;
    blockViewerWrites(makeReq({ method: 'GET', path: '/bookings', appUser: viewer }), makeMockRes() as any, () => {
      getAllowed = true;
    });
    assert.equal(getAllowed, true);

    const postRes = makeMockRes();
    blockViewerWrites(makeReq({ method: 'POST', path: '/bookings', appUser: viewer }), postRes as any, () =>
      assert.fail('viewer must not POST /bookings')
    );
    assert.equal(postRes.statusCode, 403);

    let exportAllowed = false;
    blockViewerWrites(
      makeReq({ method: 'POST', path: '/exports/document.xlsx', appUser: viewer }),
      makeMockRes() as any,
      () => {
        exportAllowed = true;
      }
    );
    assert.equal(exportAllowed, true);

    let staffAllowed = false;
    blockViewerWrites(
      makeReq({ method: 'POST', path: '/bookings', appUser: makeAppUser('staff') }),
      makeMockRes() as any,
      () => {
        staffAllowed = true;
      }
    );
    assert.equal(staffAllowed, true);
  });
});

describe('Security hardening: upload magic-byte signature validation', () => {
  it('accepts valid binary headers for PDF, PNG, JPEG, WEBP, XLSX, and CSV', () => {
    assert.equal(matchesMimeMagicBytes(Buffer.from('%PDF-1.7\n...'), 'application/pdf'), true);
    assert.equal(
      matchesMimeMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), 'image/png'),
      true
    );
    assert.equal(matchesMimeMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'), true);
    assert.equal(
      matchesMimeMagicBytes(Buffer.from('RIFF\x00\x00\x00\x00WEBP'), 'image/webp'),
      true
    );
    assert.equal(
      matchesMimeMagicBytes(
        Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      ),
      true
    );
    assert.equal(matchesMimeMagicBytes(Buffer.from('Name,Passport\nAli,A123'), 'text/csv'), true);
  });

  it('rejects spoofed HTML, SVG, scripts, and binary payloads disguised as safe files', () => {
    const xssHtml = Buffer.from('<!doctype html><html><script>alert(1)</script></html>');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
    const nullBin = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);

    assert.equal(matchesMimeMagicBytes(xssHtml, 'application/pdf'), false);
    assert.equal(matchesMimeMagicBytes(svg, 'image/png'), false);
    assert.equal(matchesMimeMagicBytes(svg, 'image/jpeg'), false);
    assert.equal(matchesMimeMagicBytes(svg, 'image/webp'), false);
    assert.equal(
      matchesMimeMagicBytes(
        xssHtml,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      ),
      false
    );
    assert.equal(matchesMimeMagicBytes(xssHtml, 'text/csv'), false);
    assert.equal(matchesMimeMagicBytes(svg, 'text/csv'), false);
    assert.equal(matchesMimeMagicBytes(nullBin, 'text/csv'), false);
    assert.equal(isAllowedBinaryImageOrPdf(svg, 'image/svg+xml'), false);
  });
});

describe('Security hardening: structured logs and secret redaction', () => {
  it('redacts sensitive detail keys and strips Bearer tokens from errors', () => {
    const { lines } = withMutedLogs(() => {
      logSecurityEvent({
        level: 'warn',
        event: 'test_redaction',
        requestId: extractRequestId({ 'x-request-id': 'req_999' }),
        detail: {
          authorization: 'Bearer secret-value',
          token: 'abc',
          password: 'pw',
          apiKey: 'key-123',
          fileData: 'base64-secret',
          dataBase64: 'base64-secret-2',
          safeField: 'visible',
        },
      });
    });

    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.stream, 'tamima_security');
    assert.equal(parsed.requestId, 'req_999');
    assert.equal(parsed.detail.authorization, '[REDACTED]');
    assert.equal(parsed.detail.token, '[REDACTED]');
    assert.equal(parsed.detail.password, '[REDACTED]');
    assert.equal(parsed.detail.apiKey, '[REDACTED]');
    assert.equal(parsed.detail.fileData, '[REDACTED]');
    assert.equal(parsed.detail.dataBase64, '[REDACTED]');
    assert.equal(parsed.detail.safeField, 'visible');

    const cleaned = sanitizeErrorMessage(new Error('Upstream failed with Bearer abc.def.ghi'));
    assert.equal(cleaned.includes('abc.def.ghi'), false);
    assert.equal(cleaned.includes('Bearer [REDACTED]'), true);
  });
});

describe('Security hardening: static route guard audit on server/api.ts', () => {
  const apiSource = fs.readFileSync(path.join(process.cwd(), 'src/server/api.ts'), 'utf8');

  it('guards administrative and financial mutation endpoints with requireRole', () => {
    const requiredProtectedRoutes = [
      `apiRouter.get('/users', requireRole('admin')`,
      `apiRouter.patch('/users/:id/role', requireRole('admin')`,
      `apiRouter.get('/settings/backup', requireRole('admin')`,
      `apiRouter.post('/settings/new-company', requireRole('admin')`,
      `apiRouter.post('/bookings/master-import', requireRole('admin', 'finance')`,
      `apiRouter.post('/bookings/batch-edit', requireRole('admin', 'finance')`,
      `apiRouter.post('/bookings/batch-archive', requireRole('admin', 'finance')`,
      `apiRouter.post('/bookings/batch-delete', requireRole('admin', 'finance')`,
      `apiRouter.post('/hhr/tickets/:id/price', requireRole('admin', 'finance')`,
      `apiRouter.post('/hhr/tickets/batch-archive', requireRole('admin', 'finance')`,
      `apiRouter.post('/hhr/tickets/batch-delete', requireRole('admin', 'finance')`,
      `apiRouter.delete('/leads/:id', requireRole('admin', 'finance')`,
      `apiRouter.post('/payments/:id/void', requireRole('admin', 'finance')`,
      `apiRouter.post('/accounting/periods/:code/close', requireRole('admin', 'finance')`,
      `apiRouter.post('/accounting/journals', requireRole('admin', 'finance')`,
    ];

    for (const signature of requiredProtectedRoutes) {
      assert.equal(
        apiSource.includes(signature),
        true,
        `Missing expected RBAC guard: ${signature}`
      );
    }
  });

  it('never trusts client-supplied body.actor in API routes', () => {
    assert.equal(/body\.actor\b/.test(apiSource), false);
    assert.equal(/body\?\.actor\b/.test(apiSource), false);
    assert.equal(/scanner:\s*String\(body\?\.scanner/.test(apiSource), false);
  });
});
