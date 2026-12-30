export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export type BearerTokenProvider = (forceRefresh?: boolean) => Promise<string | null>;

let authenticatedFetchImpl: FetchLike | null = null;
let bearerTokenProviderImpl: BearerTokenProvider | null = null;

/**
 * Registers the browser-side Firebase-authenticated fetch implementation.
 * Kept in a zero-dependency module so shared client/server helpers can call
 * `apiFetch` without pulling the browser Firebase SDK into server bundles.
 */
export function registerApiAuthHandlers(handlers: {
  fetch: FetchLike;
  getToken: BearerTokenProvider;
}): void {
  authenticatedFetchImpl = handlers.fetch;
  bearerTokenProviderImpl = handlers.getToken;
}

/**
 * Performs a fetch request, delegating to the registered authenticated fetch
 * wrapper when running in the browser without mutating `window.fetch`.
 */
export function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (authenticatedFetchImpl) {
    return authenticatedFetchImpl(input, init);
  }
  return globalThis.fetch(input, init);
}

/**
 * Resolves the active Firebase ID token when available (used by uploads that
 * rely on `XMLHttpRequest` for progress tracking).
 */
export async function getApiBearerToken(forceRefresh = false): Promise<string | null> {
  if (!bearerTokenProviderImpl) return null;
  return bearerTokenProviderImpl(forceRefresh);
}

const PROTECTED_ASSET_EXACT_PATHS = new Set<string>([
  '/api/settings/asset/stamp',
  '/api/settings/asset/signature',
]);

const HHR_QR_IMAGE_PATH_RE = /^\/api\/hhr\/qr\/\d+\/image$/;

/**
 * Returns true when an API pathname points to an auth-gated binary asset
 * that must be fetched with a Firebase Bearer token and converted to a blob URL.
 */
export function isProtectedApiPathname(pathname: string): boolean {
  if (!pathname) return false;
  return PROTECTED_ASSET_EXACT_PATHS.has(pathname) || HHR_QR_IMAGE_PATH_RE.test(pathname);
}

/**
 * Appends `hd=1` to a same-origin HHR QR image URL unless a quality variant
 * (`hd`, `quality`, `raw`, or `original`) is already specified.
 */
export function withHhrQrHdParam(src: string): string {
  if (!src || src.startsWith('blob:') || src.startsWith('data:')) return src;
  const qIndex = src.indexOf('?');
  const pathPart = qIndex >= 0 ? src.slice(0, qIndex) : src;
  if (!HHR_QR_IMAGE_PATH_RE.test(pathPart)) return src;
  const params = new URLSearchParams(qIndex >= 0 ? src.slice(qIndex + 1) : '');
  if (params.has('hd') || params.has('quality') || params.has('raw') || params.has('original')) {
    return src;
  }
  params.set('hd', '1');
  return `${pathPart}?${params.toString()}`;
}

