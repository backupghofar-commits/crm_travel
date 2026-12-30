import { lazy, type ComponentType, type LazyExoticComponent } from "react";

const DYNAMIC_IMPORT_ERR_RE =
  /failed to fetch|dynamically imported module|loading chunk|loading css chunk|networkerror/i;

/**
 * Wraps React.lazy with automatic retry + short backoff for transient dynamic
 * module fetch failures (e.g., dev-server restarts or brief network drops).
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2,
  delayMs = 350
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err ?? "");
        if (!DYNAMIC_IMPORT_ERR_RE.test(msg) || attempt === retries) {
          throw err;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, delayMs * (attempt + 1))
        );
      }
    }
    throw lastError;
  });
}
