import { useEffect, useState, type RefObject } from "react";

export type ScreenMode = "mobile" | "tablet" | "desktop" | "widescreen";

export interface ScreenSyncState {
  width: number;
  height: number;
  mode: ScreenMode;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isWidescreen: boolean;
}

export function resolveScreenMode(width: number): ScreenMode {
  if (width <= 900) return "mobile";
  if (width <= 1279) return "tablet";
  if (width >= 1680) return "widescreen";
  return "desktop";
}

function readViewport(): ScreenSyncState {
  if (typeof window === "undefined") {
    return {
      width: 1440,
      height: 900,
      mode: "desktop",
      isMobile: false,
      isTablet: false,
      isDesktop: true,
      isWidescreen: false,
    };
  }
  const width = Math.round(window.visualViewport?.width ?? window.innerWidth);
  const height = Math.round(window.visualViewport?.height ?? window.innerHeight);
  const mode = resolveScreenMode(width);
  return {
    width,
    height,
    mode,
    isMobile: mode === "mobile",
    isTablet: mode === "tablet",
    isDesktop: mode === "desktop" || mode === "widescreen",
    isWidescreen: mode === "widescreen",
  };
}

function applyRootVars(state: ScreenSyncState) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.style.setProperty("--viewport-w", `${state.width}px`);
  root.style.setProperty("--viewport-h", `${state.height}px`);
  root.dataset.screenMode = state.mode;
}

/**
 * Automatically synchronizes viewport dimensions, breakpoint mode,
 * device orientation, and visualViewport changes to both React state
 * and CSS custom properties on `<html>`.
 */
export function useScreenSync(): ScreenSyncState {
  const [state, setState] = useState<ScreenSyncState>(() => {
    const initial = readViewport();
    applyRootVars(initial);
    return initial;
  });

  useEffect(() => {
    let raf = 0;

    const syncNow = () => {
      raf = 0;
      const next = readViewport();
      applyRootVars(next);
      setState((prev) =>
        prev.width === next.width && prev.height === next.height && prev.mode === next.mode
          ? prev
          : next
      );
    };

    const scheduleSync = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(syncNow);
    };

    syncNow();
    window.addEventListener("resize", scheduleSync, { passive: true });
    window.addEventListener("orientationchange", scheduleSync, { passive: true });
    const vv = window.visualViewport;
    vv?.addEventListener("resize", scheduleSync, { passive: true });

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", scheduleSync);
      window.removeEventListener("orientationchange", scheduleSync);
      vv?.removeEventListener("resize", scheduleSync);
    };
  }, []);

  return state;
}

/**
 * Keeps a CSS custom property synchronized with an element's live height.
 */
export function useElementHeightVar(
  ref: RefObject<HTMLElement | null>,
  cssVarName: string,
  fallbackPx: number
) {
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) {
      root.style.setProperty(cssVarName, `${fallbackPx}px`);
      return;
    }

    const update = () => {
      const h = Math.round(el.getBoundingClientRect().height) || fallbackPx;
      root.style.setProperty(cssVarName, `${h}px`);
    };

    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update, { passive: true });
      return () => window.removeEventListener("resize", update);
    }

    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, cssVarName, fallbackPx]);
}
