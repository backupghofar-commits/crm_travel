import { auth, onAuthStateChanged, type User } from './firebase';
import {
  apiFetch,
  getApiBearerToken,
  isProtectedApiPathname,
  registerApiAuthHandlers,
} from './api-fetch';

export { apiFetch, getApiBearerToken, isProtectedApiPathname };

const PUBLIC_API_PATHS = new Set<string>([
  '/api/health',
  '/api/settings/asset/logo',
  '/api/settings/asset/favicon',
]);

let installed = false;
let initialAuthPromise: Promise<User | null> | null = null;
let initialAuthResolved = false;

const protectedAssetUrlCache = new Map<string, string>();
const protectedAssetInFlight = new Map<string, Promise<string | null>>();

export function waitForInitialAuth(timeoutMs = 4000): Promise<User | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (initialAuthResolved || auth.currentUser) {
    initialAuthResolved = true;
    return Promise.resolve(auth.currentUser);
  }
  if (!initialAuthPromise) {
    initialAuthPromise = new Promise<User | null>((resolve) => {
      let settled = false;
      const finish = (user: User | null) => {
        if (settled) return;
        settled = true;
        initialAuthResolved = true;
        resolve(user);
      };
      const timer = window.setTimeout(() => finish(auth.currentUser), timeoutMs);
      const unsub = onAuthStateChanged(
        auth,
        (user) => {
          window.clearTimeout(timer);
          unsub();
          finish(user);
        },
        () => {
          window.clearTimeout(timer);
          unsub();
          finish(null);
        }
      );
    });
  }
  return initialAuthPromise;
}

export function clearProtectedAssetCache(): void {
  for (const blobUrl of protectedAssetUrlCache.values()) {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore revoke errors
    }
  }
  protectedAssetUrlCache.clear();
  protectedAssetInFlight.clear();
}

function parseSameOriginApiUrl(rawUrl: string): URL | null {
  if (typeof window === 'undefined' || !rawUrl) return null;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    if (!parsed.pathname.startsWith('/api/')) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeProtectedAssetKey(src: string): string {
  const parsed = parseSameOriginApiUrl(src);
  return parsed ? `${parsed.pathname}${parsed.search}` : src;
}

export function isProtectedAssetUrl(src: string | null): boolean {
  if (!src) return false;
  const parsed = parseSameOriginApiUrl(src);
  if (!parsed) return false;
  return isProtectedApiPathname(parsed.pathname);
}

export function getCachedProtectedAssetBlobUrl(src: string | null): string | null {
  if (!src) return null;
  return protectedAssetUrlCache.get(normalizeProtectedAssetKey(src)) ?? null;
}

export async function resolveProtectedAssetBlobUrl(src: string): Promise<string | null> {
  const key = normalizeProtectedAssetKey(src);
  const cached = protectedAssetUrlCache.get(key);
  if (cached) return cached;
  const existing = protectedAssetInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const user = await waitForInitialAuth();
      if (!user) return null;
      let response = await authenticatedFetch(key, { cache: 'no-store' });
      if (response.status === 401) {
        const refreshed = await getAuthBearerToken(true);
        if (refreshed) {
          response = await authenticatedFetch(key, {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${refreshed}` },
          });
        }
      }
      if (!response.ok) return null;
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      protectedAssetUrlCache.set(key, blobUrl);
      return blobUrl;
    } catch {
      return null;
    } finally {
      protectedAssetInFlight.delete(key);
    }
  })();

  protectedAssetInFlight.set(key, task);
  return task;
}

function hydrateProtectedImage(img: HTMLImageElement): void {
  const rawSrc = img.getAttribute('src');
  if (!rawSrc || rawSrc.startsWith('blob:') || rawSrc.startsWith('data:')) return;
  if (!isProtectedAssetUrl(rawSrc)) return;
  if (img.dataset.tamimaAssetLoading === rawSrc) return;
  img.dataset.tamimaAssetSrc = rawSrc;
  img.dataset.tamimaAssetLoading = rawSrc;
  void resolveProtectedAssetBlobUrl(rawSrc).then((blobUrl) => {
    delete img.dataset.tamimaAssetLoading;
    if (blobUrl && img.dataset.tamimaAssetSrc === rawSrc) {
      img.src = blobUrl;
    }
  });
}

function scanProtectedImages(root: ParentNode): void {
  const imgs = root.querySelectorAll('img[src]');
  imgs.forEach((node) => {
    if (node instanceof HTMLImageElement) {
      hydrateProtectedImage(node);
    }
  });
}

function extractFilename(contentDisposition: string | null, fallbackName: string): string {
  if (contentDisposition) {
    const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;\n]+)/i);
    if (utf8Match?.[1]) {
      try {
        return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
      } catch {
        // Fallback below
      }
    }
    const plainMatch = contentDisposition.match(/filename=([^;\n]+)/i);
    if (plainMatch?.[1]) {
      return plainMatch[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  return fallbackName;
}

async function downloadAuthenticatedApiLink(href: string, anchor: HTMLAnchorElement): Promise<void> {
  const parsed = parseSameOriginApiUrl(href);
  if (!parsed) return;
  const response = await authenticatedFetch(parsed.toString(), { cache: 'no-store' });
  if (!response.ok) {
    console.error(`Authenticated download failed (${response.status}): ${parsed.pathname}`);
    return;
  }
  const blob = await response.blob();
  const pathFallback = decodeURIComponent(parsed.pathname.split('/').pop() || 'download');
  const filename = extractFilename(
    response.headers.get('content-disposition'),
    anchor.getAttribute('download') || pathFallback
  );
  const blobUrl = URL.createObjectURL(blob);
  const tempLink = document.createElement('a');
  tempLink.href = blobUrl;
  tempLink.download = filename;
  tempLink.rel = 'noopener noreferrer';
  tempLink.style.display = 'none';
  document.body.appendChild(tempLink);
  tempLink.click();
  document.body.removeChild(tempLink);
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore revoke errors
    }
  }, 15000);
}

export async function getAuthBearerToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const user = await waitForInitialAuth();
  if (!user) return null;
  try {
    const token = await user.getIdToken(forceRefresh);
    return token || null;
  } catch (err) {
    console.error('Unable to obtain Firebase ID token:', err);
    return null;
  }
}

/**
 * Same-origin `/api/*` fetch helper that attaches the active Firebase ID token
 * as `Authorization: Bearer <token>`. Invokes `window.fetch` read-only so it
 * remains compatible with environments where `window.fetch` is a getter-only
 * or non-configurable property.
 */
export async function authenticatedFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  if (typeof window === 'undefined') {
    return globalThis.fetch(input, init);
  }

  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const parsed = parseSameOriginApiUrl(rawUrl);
  if (!parsed || PUBLIC_API_PATHS.has(parsed.pathname)) {
    return window.fetch(input, init);
  }

  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  if (init?.headers) {
    const initHeaders = new Headers(init.headers);
    initHeaders.forEach((value, key) => headers.set(key, value));
  }

  if (!headers.has('Authorization')) {
    const token = await getAuthBearerToken(false);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  if (input instanceof Request) {
    return window.fetch(new Request(input, { ...init, headers }));
  }
  return window.fetch(input, { ...init, headers });
}

if (typeof window !== 'undefined') {
  registerApiAuthHandlers({
    fetch: authenticatedFetch,
    getToken: getAuthBearerToken,
  });
}

/**
 * Registers the authenticated `/api/*` fetch handler, intercepts protected
 * `<a href="/api/...">` downloads, and converts protected `stamp`/`signature`
 * `<img>` tags to cached authenticated `blob:` URLs.
 */
export function installAuthenticatedApiFetch(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  registerApiAuthHandlers({
    fetch: authenticatedFetch,
    getToken: getAuthBearerToken,
  });

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(target instanceof HTMLAnchorElement)) return;
    const href = target.getAttribute('href');
    if (!href) return;
    const parsed = parseSameOriginApiUrl(href);
    if (!parsed || PUBLIC_API_PATHS.has(parsed.pathname)) return;
    event.preventDefault();
    void downloadAuthenticatedApiLink(parsed.toString(), target);
  });

  const startObserver = () => {
    scanProtectedImages(document);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && mutation.target instanceof HTMLImageElement) {
          hydrateProtectedImage(mutation.target);
        } else if (mutation.type === 'childList') {
          mutation.addedNodes.forEach((node) => {
            if (node instanceof HTMLImageElement) {
              hydrateProtectedImage(node);
            } else if (node instanceof Element) {
              scanProtectedImages(node);
            }
          });
        }
      }
    });
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src'],
      });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
}
