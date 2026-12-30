"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Info,
  Moon,
  ReceiptText,
  RefreshCw,
  Sun,
  X,
} from "lucide-react";

export type TamimaTheme = "light" | "dark";
export type FeedbackTone = "success" | "error" | "warning" | "info";

const THEME_STORAGE_KEY = "tamima_theme";

function readInitialTheme(): TamimaTheme {
  if (typeof window === "undefined") return "light";
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
    if (document.documentElement.classList.contains("dark")) return "dark";
  } catch {
    // ignore storage failures
  }
  return "light";
}

function applyThemeToDocument(theme: TamimaTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.dataset.theme = theme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", theme === "dark" ? "#0A1628" : "#002B8F");
  }
}

export function useTamimaTheme() {
  const [theme, setThemeState] = useState<TamimaTheme>(() => readInitialTheme());

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage failures
    }
  }, [theme]);

  const setTheme = useCallback((next: TamimaTheme) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  return { theme, setTheme, toggleTheme };
}

export function ThemeToggleButton({
  theme,
  onToggle,
}: {
  theme: TamimaTheme;
  onToggle: () => void;
}) {
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      className="icon-btn erp-theme-toggle"
      onClick={onToggle}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      aria-pressed={isDark}
      title={isDark ? "Light mode" : "Dark mode"}
    >
      {isDark ? <Sun size={17} strokeWidth={1.9} /> : <Moon size={17} strokeWidth={1.9} />}
    </button>
  );
}

export function PageLoadingState({ label = "Loading workspace..." }: { label?: string }) {
  return (
    <div className="loading-state ui-loading-state" role="status" aria-live="polite" aria-label={label}>
      <div className="ui-skeleton-header">
        <div className="skeleton sk-eyebrow" />
        <div className="skeleton sk-title" />
      </div>
      <div className="ui-skeleton-metrics">
        <div className="skeleton sk-card" />
        <div className="skeleton sk-card" />
        <div className="skeleton sk-card" />
        <div className="skeleton sk-card" />
      </div>
      <div className="skeleton sk-block" />
    </div>
  );
}

export function TableLoadingSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="ui-table-skeleton" role="status" aria-live="polite" aria-label="Loading rows">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton sk-row" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  icon,
  action,
}: {
  title: string;
  detail?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty ui-empty-state">
      <div className="empty-icon" aria-hidden="true">
        {icon ?? <ReceiptText size={20} strokeWidth={1.85} />}
      </div>
      <strong>{title}</strong>
      <span>{detail || "There is nothing to show here yet."}</span>
      {action ? <div className="ui-state-actions">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  detail = "Check your connection and try again.",
  onRetry,
  retryLabel = "Try again",
}: {
  title?: string;
  detail?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="ui-error-state" role="alert">
      <div className="ui-error-icon" aria-hidden="true">
        <AlertCircle size={20} strokeWidth={1.9} />
      </div>
      <strong>{title}</strong>
      <span>{detail}</span>
      {onRetry ? (
        <div className="ui-state-actions">
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            <RefreshCw size={14} />
            <span>{retryLabel}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function SuccessBanner({
  title,
  detail,
  onDismiss,
}: {
  title: string;
  detail?: string;
  onDismiss?: () => void;
}) {
  return (
    <div className="ui-success-banner" role="status" aria-live="polite">
      <CheckCircle2 size={18} className="ui-success-icon" aria-hidden="true" />
      <div className="ui-banner-copy">
        <strong>{title}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
      {onDismiss ? (
        <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss notice">
          <X size={15} />
        </button>
      ) : null}
    </div>
  );
}

export function inferToastTone(message: string): FeedbackTone {
  const m = message.toLowerCase();
  if (
    m.includes("gagal") ||
    m.includes("error") ||
    m.includes("could not") ||
    m.includes("failed") ||
    m.includes("tidak valid") ||
    m.includes("forbidden")
  ) {
    return "error";
  }
  if (
    m.includes("offline") ||
    m.includes("wajib") ||
    m.includes("masukkan") ||
    m.includes("warning") ||
    m.includes("perhatian")
  ) {
    return "warning";
  }
  if (m.includes("berhasil") || m.includes("saved") || m.includes("selesai") || m.includes("tersinkron")) {
    return "success";
  }
  return "info";
}

export function FeedbackToast({
  message,
  tone,
  onDismiss,
}: {
  message: string;
  tone?: FeedbackTone;
  onDismiss: () => void;
}) {
  const resolved = tone ?? inferToastTone(message);
  const role = resolved === "error" ? "alert" : "status";
  const Icon =
    resolved === "error"
      ? AlertCircle
      : resolved === "warning"
        ? AlertTriangle
        : resolved === "info"
          ? Info
          : Check;

  return (
    <div role={role} className={`toast toast-${resolved}`}>
      <Icon size={17} aria-hidden="true" />
      <span>{message}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss">
        <X size={15} />
      </button>
    </div>
  );
}
