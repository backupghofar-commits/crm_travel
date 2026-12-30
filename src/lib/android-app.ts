export const WORKSPACE_OFFLINE_SNAPSHOT_KEY = "tamima_workspace_offline_snapshot_v1";

export interface OfflineWorkspaceSnapshot<T = unknown> {
  version: 1;
  savedAt: string;
  data: T;
}

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function isAndroidUserAgent(ua: string): boolean {
  return /android/i.test(String(ua || ""));
}

export function isIOSUserAgent(ua: string): boolean {
  return /iphone|ipad|ipod/i.test(String(ua || ""));
}

export function isAndroidWebView(ua?: string): boolean {
  const agent =
    typeof ua === "string"
      ? ua
      : typeof navigator !== "undefined"
        ? navigator.userAgent || ""
        : "";
  if (typeof document !== "undefined" && document.referrer.startsWith("android-app://")) {
    return true;
  }
  if (typeof window !== "undefined") {
    const win = window as unknown as Record<string, unknown>;
    if (win.ReactNativeWebView || win.Android || win.AndroidBridge || win.TamimaAndroid) {
      return true;
    }
  }
  if (!isAndroidUserAgent(agent)) return false;
  return /;\s*wv\)/i.test(agent) || /Version\/\d+\.\d+.*Chrome\/\d+/i.test(agent);
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
    if (window.matchMedia("(display-mode: minimal-ui)").matches) return true;
    if (window.matchMedia("(display-mode: fullscreen)").matches) return true;
  } catch {
    // ignore matchMedia errors on legacy webviews
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof document !== "undefined" && document.referrer.startsWith("android-app://")) {
    return true;
  }
  if (isAndroidWebView()) return true;
  return false;
}

export function isAllowedExternalUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed, "https://tamima.local");
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:" ||
      parsed.protocol === "tel:" ||
      parsed.protocol === "whatsapp:"
    );
  } catch {
    return false;
  }
}

/**
 * Opens external WhatsApp / Email / Telephone / HTTPS links safely inside
 * Android Chrome PWA, Trusted Web Activity (TWA), Android WebView, and desktop browsers
 * without relying on `window.open` popups that are blocked inside standalone containers.
 */
export function openExternalUrlAndroidSafe(rawUrl: string): boolean {
  const url = String(rawUrl || "").trim();
  if (!isAllowedExternalUrl(url)) return false;
  if (typeof window === "undefined" || typeof document === "undefined") return false;

  const isIntentScheme =
    url.startsWith("mailto:") ||
    url.startsWith("tel:") ||
    url.startsWith("whatsapp:");

  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const inAndroidApp = isAndroidUserAgent(ua) && isStandaloneDisplayMode();

  if (isIntentScheme || inAndroidApp) {
    try {
      window.location.assign(url);
      return true;
    } catch {
      // fall through to anchor click
    }
  }

  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}

function resolveStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveWorkspaceOfflineSnapshot<T>(
  data: T,
  customStorage?: StorageLike | null
): OfflineWorkspaceSnapshot<T> | null {
  const store = resolveStorage(customStorage);
  if (!store || data == null) return null;
  const snapshot: OfflineWorkspaceSnapshot<T> = {
    version: 1,
    savedAt: new Date().toISOString(),
    data,
  };
  try {
    store.setItem(WORKSPACE_OFFLINE_SNAPSHOT_KEY, JSON.stringify(snapshot));
    return snapshot;
  } catch {
    return null;
  }
}

export function loadWorkspaceOfflineSnapshot<T>(
  customStorage?: StorageLike | null
): OfflineWorkspaceSnapshot<T> | null {
  const store = resolveStorage(customStorage);
  if (!store) return null;
  try {
    const raw = store.getItem(WORKSPACE_OFFLINE_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineWorkspaceSnapshot<T>> | null;
    if (!parsed || parsed.version !== 1 || !parsed.data || typeof parsed.savedAt !== "string") {
      return null;
    }
    return {
      version: 1,
      savedAt: parsed.savedAt,
      data: parsed.data,
    };
  } catch {
    return null;
  }
}

export function clearWorkspaceOfflineSnapshot(customStorage?: StorageLike | null): boolean {
  const store = resolveStorage(customStorage);
  if (!store) return false;
  try {
    store.removeItem(WORKSPACE_OFFLINE_SNAPSHOT_KEY);
    return true;
  } catch {
    return false;
  }
}
