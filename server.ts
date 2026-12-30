import express from 'express';
import compression from 'compression';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { logSecurityEvent, sanitizeErrorMessage } from './src/lib/security-log.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LARGE_BODY_PATH_RE =
  /^\/api\/(?:hhr\/import|hhr\/scan|storage\/scan|bookings\/master-import|bookings\/master-import\/preview|bookings\/\d+\/hotel-agreement\/scan|documents|payments|settings|settings\/new-company|exports\/)/i;

const HEAVY_RATE_LIMIT_PATH_RE =
  /^\/api\/(?:hhr\/import|storage\/scan|bookings\/master-import|settings\/new-company|settings\/backup)/i;

function createInMemoryRateLimiter(opts: { windowMs: number; maxRequests: number; bucketName: string }) {
  const hits = new Map<string, number[]>();
  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - opts.windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const kept = timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, kept);
      }
    }
  }, opts.windowMs);
  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwarded === 'string' && forwarded.trim()
        ? forwarded.split(',')[0].trim()
        : req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${opts.bucketName}:${clientIp}`;
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const prev = hits.get(key) || [];
    const recent = prev.filter((t) => t > cutoff);
    if (recent.length >= opts.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      logSecurityEvent({
        level: 'warn',
        event: 'rate_limit_exceeded',
        requestId: String(req.headers['x-request-id'] || ''),
        method: req.method,
        path: req.originalUrl || req.path,
        statusCode: 429,
        ip: clientIp,
        detail: { bucket: opts.bucketName, limit: opts.maxRequests },
      });
      return res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan tunggu sebentar dan coba lagi.',
        requestId: String(req.headers['x-request-id'] || ''),
      });
    }
    recent.push(now);
    hits.set(key, recent);
    return next();
  };
}

async function createServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  // Dev server runs on port 3000; production honors PORT when provided by runtime
  const PORT = isProd ? Number(process.env.PORT) || 3000 : 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(compression({ threshold: 1024 }));
  app.use((req, res, next) => {
    const incomingId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
    const requestId = incomingId && /^[a-zA-Z0-9_-]{8,64}$/.test(incomingId) ? incomingId : randomUUID();
    req.headers['x-request-id'] = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });

  // Optional Android Trusted Web Activity (TWA) Digital Asset Links endpoint
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const pkg = String(process.env.ANDROID_PACKAGE_NAME || '').trim();
    const fingerprints = String(process.env.ANDROID_SHA256_CERT_FINGERPRINTS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Type', 'application/json');
    if (!pkg || fingerprints.length === 0) {
      return res.status(200).json([]);
    }
    return res.status(200).json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: pkg,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  const apiGeneralLimiter = createInMemoryRateLimiter({ windowMs: 60_000, maxRequests: 300, bucketName: 'api' });
  const apiHeavyLimiter = createInMemoryRateLimiter({ windowMs: 60_000, maxRequests: 40, bucketName: 'heavy' });

  app.use('/api', (req, res, next) => {
    if (req.path === '/health') return next();
    if (HEAVY_RATE_LIMIT_PATH_RE.test(req.originalUrl || req.path)) {
      return apiHeavyLimiter(req, res, () => apiGeneralLimiter(req, res, next));
    }
    return apiGeneralLimiter(req, res, next);
  });

  const jsonDefault = express.json({ limit: '5mb' });
  const jsonLarge = express.json({ limit: '50mb' });
  const urlencodedDefault = express.urlencoded({ extended: true, limit: '5mb' });
  const urlencodedLarge = express.urlencoded({ extended: true, limit: '50mb' });

  app.use((req, res, next) => {
    const isLarge = LARGE_BODY_PATH_RE.test(req.originalUrl || req.path);
    return (isLarge ? jsonLarge : jsonDefault)(req, res, next);
  });
  app.use((req, res, next) => {
    const isLarge = LARGE_BODY_PATH_RE.test(req.originalUrl || req.path);
    return (isLarge ? urlencodedLarge : urlencodedDefault)(req, res, next);
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    const errObj = err as { status?: number; type?: string; body?: unknown } | null;
    const requestId = String(req.headers['x-request-id'] || '');
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      return res.status(413).json({
        error: 'Ukuran payload melebihi batas maksimum yang diizinkan.',
        requestId,
      });
    }
    if (err instanceof SyntaxError && errObj?.status === 400 && 'body' in (errObj || {})) {
      return res.status(400).json({
        error: 'Format payload JSON tidak valid.',
        requestId,
      });
    }
    return next(err);
  });

  // Never cache financial or user-specific API responses unless an explicit Cache-Control header is set by the route
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  // Public token-verified endpoints for Director Draft Invoice E-Sign (/approve-invoice?token=...)
  const esignPublicLimiter = createInMemoryRateLimiter({ windowMs: 60_000, maxRequests: 60, bucketName: 'esign-public' });
  const hotelEsignPublicRouterPromise = import('./src/server/hotel-esign-routes.ts').then((m) => m.hotelEsignPublicRouter);
  hotelEsignPublicRouterPromise.catch((err) => {
    logSecurityEvent({
      level: 'error',
      event: 'hotel_esign_public_router_load_failed',
      detail: { err: sanitizeErrorMessage(err) },
    });
  });
  app.use('/api/invoice-esign/public', esignPublicLimiter);
  app.use('/api', async (req, res, next) => {
    if (!req.path.startsWith('/invoice-esign/public/')) return next();
    try {
      const router = await hotelEsignPublicRouterPromise;
      return router(req, res, next);
    } catch (err) {
      return next(err);
    }
  });

  // Load API router concurrently so port 3000 binds immediately without waiting on heavy imports
  const apiRouterPromise = import('./src/server/api.ts').then((m) => m.apiRouter);
  apiRouterPromise.catch((err) => {
    logSecurityEvent({
      level: 'error',
      event: 'api_router_load_failed',
      detail: { err: sanitizeErrorMessage(err) },
    });
  });

  // Mount API router via async readiness wrapper
  app.use('/api', async (req, res, next) => {
    try {
      const apiRouter = await apiRouterPromise;
      return apiRouter(req, res, next);
    } catch (err) {
      return next(err);
    }
  });

  // In development, mount Vite middleware concurrently with HMR WebSocket disabled (prevents port 24678 conflicts & slow boot)
  if (!isProd) {
    // Replace any previously installed dev-sw.js / sw.js with a self-unregistering worker so stale ?v= caches cannot split React instances
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).send(`
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {}
    try {
      await self.registration.unregister();
    } catch {}
    try {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        client.navigate(client.url);
      }
    } catch {}
  })());
});
`.trim());
    });

    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.status(200).json({
        id: '/',
        name: 'TAMIMA - Business Operations',
        short_name: 'TAMIMA',
        description:
          'Comprehensive business operations, Umrah bookings, payments, invoices, and ticket management workspace.',
        theme_color: '#002B8F',
        background_color: '#F4F4F4',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        start_url: '/',
        scope: '/',
        lang: 'id',
        categories: ['business', 'finance', 'productivity'],
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        shortcuts: [
          {
            name: 'Bookings',
            short_name: 'Bookings',
            description: 'Kelola booking Hotel, Visa, Ticket & LA',
            url: '/bookings',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Payment & Kas',
            short_name: 'Payment',
            description: 'Catat Pay In, Pay Out & Ledger',
            url: '/payment',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Invoice & Dokumen',
            short_name: 'Invoice',
            description: 'Buat Invoice, CL, Kwitansi & Voucher',
            url: '/invoice',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'HHR QR Scanner',
            short_name: 'Scan HHR',
            description: 'Validasi tiket kereta cepat Haramain',
            url: '/ticket/hhr-scan',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      });
    });

    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    if (!enableHmr) {
      process.env.DISABLE_HMR = 'true';
    }
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: enableHmr ? undefined : false,
          ws: enableHmr ? undefined : false,
          watch: enableHmr ? {} : null,
        },
        appType: 'spa',
      })
    );
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        return vite.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
  } else {
    // In production, serve hashed Vite bundles with immutable caching and keep HTML fresh
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
        fallthrough: false,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('sw.js') ||
            filePath.includes('workbox-') ||
            filePath.endsWith('.webmanifest') ||
            filePath.endsWith('manifest.json')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  // Final safe error handler — never leak internal stack traces or DB details to callers
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const requestId = String(req.headers['x-request-id'] || '');
    logSecurityEvent({
      level: 'error',
      event: 'unhandled_server_error',
      requestId,
      method: req.method,
      path: req.originalUrl || req.path,
      statusCode: 500,
      detail: { err: sanitizeErrorMessage(err) },
    });
    if (res.headersSent) return;
    if ((req.originalUrl || req.path).startsWith('/api')) {
      return res.status(500).json({
        error: 'Terjadi kesalahan internal pada server.',
        requestId,
      });
    }
    return res.status(500).send('Internal Server Error');
  });

  app.listen(PORT, '0.0.0.0', () => {
    logSecurityEvent({
      event: 'server_started',
      detail: { port: PORT, env: isProd ? 'production' : 'development' },
    });
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
