import "dotenv/config";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import { like } from "drizzle-orm";
import { db } from "../src/db/index.ts";
import { users } from "../src/db/schema.ts";
import { BOOTSTRAPPED_ADMIN_EMAIL, type AppUserRole } from "../src/db/users.ts";
import { setTokenVerifierForTesting } from "../src/middleware/auth.ts";
import { apiRouter } from "../src/server/api.ts";

interface SyntheticUser {
  token: string;
  uid: string;
  email: string;
  name: string;
  role: AppUserRole;
}

export const TEST_USERS: Record<"admin" | "finance" | "staff" | "viewer", SyntheticUser> = {
  admin: {
    token: "test-admin",
    uid: "test-uid-admin",
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "Test Admin",
    role: "admin",
  },
  finance: {
    token: "test-finance",
    uid: "test-uid-finance",
    email: "finance.test@tamima.local",
    name: "Test Finance",
    role: "finance",
  },
  staff: {
    token: "test-staff",
    uid: "test-uid-staff",
    email: "staff.test@tamima.local",
    name: "Test Staff",
    role: "staff",
  },
  viewer: {
    token: "test-viewer",
    uid: "test-uid-viewer",
    email: "viewer.test@tamima.local",
    name: "Test Viewer",
    role: "viewer",
  },
};

const tokenMap = new Map<string, SyntheticUser>(Object.values(TEST_USERS).map((u) => [u.token, u]));

const HARNESS_KEY = "__tamimaTestAuthHarnessInstalled__";
const globalState = globalThis as Record<string, unknown>;

let ephemeralServer: http.Server | null = null;
let readyPromise: Promise<number> | null = null;
let cleanedUp = false;

async function startHarness(): Promise<number> {
  setTokenVerifierForTesting(async (token: string) => {
    const match = tokenMap.get(token);
    if (!match) {
      throw new Error("Invalid test token");
    }
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      aud: "test-project",
      auth_time: nowSec,
      email: match.email,
      email_verified: true,
      exp: nowSec + 3600,
      firebase: { identities: { email: [match.email] }, sign_in_provider: "google.com" },
      iat: nowSec,
      iss: "https://securetoken.google.com/test-project",
      name: match.name,
      sub: match.uid,
      uid: match.uid,
    } as DecodedIdToken;
  });

  for (const u of Object.values(TEST_USERS)) {
    await db
      .insert(users)
      .values({
        uid: u.uid,
        email: u.email,
        displayName: u.name,
        role: u.role,
        active: true,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: u.email,
          displayName: u.name,
          role: u.role,
          active: true,
        },
      });
  }

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && "status" in err && (err as { status?: number }).status === 400 && "body" in err) {
      return res.status(400).json({ error: "Format payload JSON tidak valid." });
    }
    return next(err);
  });
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    next();
  });
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    next();
  });
  app.use("/api", apiRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  server.unref();
  ephemeralServer = server;
  const addr = server.address() as AddressInfo;
  return addr.port;
}

export function ensureHarnessReady(): Promise<number> {
  if (!readyPromise) {
    readyPromise = startHarness();
  }
  return readyPromise;
}

export async function cleanupTestAuthHarness(): Promise<void> {
  if (cleanedUp) return;
  cleanedUp = true;
  setTokenVerifierForTesting(null);
  if (ephemeralServer) {
    await new Promise<void>((resolve) => {
      ephemeralServer?.close(() => resolve());
    }).catch(() => {});
    ephemeralServer = null;
  }
  try {
    await db.delete(users).where(like(users.uid, "test-uid-%"));
  } catch {
    // Pool may already be closed by caller
  }
}

const LOCAL_API_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost):3000(\/api(?:[/?#].*)?)$/;

if (!globalState[HARNESS_KEY]) {
  globalState[HARNESS_KEY] = true;
  const originalFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const match = LOCAL_API_RE.exec(rawUrl);
    if (!match) {
      return originalFetch(input, init);
    }

    const port = await ensureHarnessReady();
    const rewrittenUrl = `http://127.0.0.1:${port}${match[1]}`;

    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    if (init?.headers) {
      const override = new Headers(init.headers);
      override.forEach((value, key) => headers.set(key, value));
    }

    const skipAuth = headers.has("x-test-no-auth");
    headers.delete("x-test-no-auth");
    if (!skipAuth && !headers.has("authorization")) {
      headers.set("authorization", `Bearer ${TEST_USERS.admin.token}`);
    }

    if (input instanceof Request) {
      const cloned = new Request(rewrittenUrl, {
        method: init?.method ?? input.method,
        headers,
        body: init?.body !== undefined ? init.body : input.method !== "GET" && input.method !== "HEAD" ? await input.clone().arrayBuffer() : undefined,
        signal: init?.signal ?? input.signal,
      });
      return originalFetch(cloned);
    }

    return originalFetch(rewrittenUrl, {
      ...init,
      headers,
    });
  };

  test.after(async () => {
    await cleanupTestAuthHarness();
  });

  process.on("beforeExit", () => {
    if (!cleanedUp) {
      void cleanupTestAuthHarness();
    }
  });
}
