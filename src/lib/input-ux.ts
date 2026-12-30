"use client";

import { useEffect } from "react";

const AUTO_SELECT_TYPES = new Set([
  "",
  "text",
  "number",
  "search",
  "tel",
  "email",
  "url",
  "password",
]);

export function isAutoSelectableInput(
  el: EventTarget | null
): el is HTMLInputElement {
  if (!el || typeof HTMLInputElement === "undefined") return false;
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.disabled || el.readOnly) return false;
  if (el.dataset.noAutoselect === "true") return false;
  const t = (el.type || "text").toLowerCase();
  return AUTO_SELECT_TYPES.has(t);
}

function safeSelectAll(input: HTMLInputElement) {
  if (!input.value) return;
  try {
    input.select();
  } catch {
    // Ignore selection failures on specialized inputs
  }
}

/**
 * Automatically selects all existing/default text whenever an input receives focus
 * (via Tab or initial mouse click), and prevents the immediate mouseup from collapsing
 * selection so the first keystroke replaces the field content right away.
 * Clicking again inside an already-focused field lets the user position the caret normally.
 */
export function useAutoSelectOnFocus(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;

    let pendingMouseSelectEl: HTMLInputElement | null = null;

    const handlePointerDown = (e: Event) => {
      const target = e.target;
      if (!isAutoSelectableInput(target)) {
        pendingMouseSelectEl = null;
        return;
      }
      if (document.activeElement !== target) {
        pendingMouseSelectEl = target;
      } else {
        pendingMouseSelectEl = null;
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!isAutoSelectableInput(target)) return;
      safeSelectAll(target);
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          if (document.activeElement === target) {
            safeSelectAll(target);
          }
        });
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!pendingMouseSelectEl) return;
      const target = pendingMouseSelectEl;
      pendingMouseSelectEl = null;
      if (e.target === target && document.activeElement === target) {
        e.preventDefault();
        safeSelectAll(target);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("mousedown", handlePointerDown, true);
    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("mouseup", handleMouseUp, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("mousedown", handlePointerDown, true);
      document.removeEventListener("focusin", handleFocusIn, true);
      document.removeEventListener("mouseup", handleMouseUp, true);
    };
  }, [enabled]);
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute("hidden")) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return el.getClientRects().length > 0;
}

function isInteractiveElement(target: HTMLElement): boolean {
  if (target.closest("[data-no-enter-approve='true']")) return true;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" && target.dataset.enterApproveTextarea !== "true") return true;
  if (tag === "BUTTON" || tag === "A") return true;
  if (
    target.closest(
      'button, a[href], [role="button"], [role="menuitem"], [role="option"], [role="tab"]'
    )
  ) {
    return true;
  }
  const combobox = target.closest<HTMLElement>('[role="combobox"][aria-expanded="true"]');
  if (combobox) return true;
  return false;
}

function triggerPrimaryInScope(
  scope: HTMLElement,
  target: HTMLElement | null
): boolean {
  const explicit = Array.from(
    scope.querySelectorAll<HTMLButtonElement>(
      'button[data-enter-approve="true"]:not(:disabled)'
    )
  ).filter(isElementVisible);

  if (explicit.length > 0) {
    const activeForm = target?.closest("form");
    const targetApprove = explicit[0];
    if (
      activeForm &&
      scope.contains(activeForm) &&
      targetApprove.type === "submit" &&
      activeForm.contains(targetApprove)
    ) {
      activeForm.requestSubmit(targetApprove);
      return true;
    }
    targetApprove.click();
    return true;
  }

  const form =
    (target?.closest("form") as HTMLFormElement | null) ||
    scope.querySelector<HTMLFormElement>("form");
  if (form && scope.contains(form)) {
    const submitBtn = Array.from(
      form.querySelectorAll<HTMLButtonElement>(
        'button[type="submit"]:not(:disabled)'
      )
    ).find(isElementVisible);
    if (submitBtn) {
      form.requestSubmit(submitBtn);
      return true;
    }
  }

  const fallbackPrimary = Array.from(
    scope.querySelectorAll<HTMLButtonElement>(
      'button.btn-primary:not(:disabled), button[data-primary-action="true"]:not(:disabled)'
    )
  ).find(isElementVisible);
  if (fallbackPrimary) {
    fallbackPrimary.click();
    return true;
  }

  return false;
}

/**
 * Global keyboard Enter = Okay / Approved for next step:
 * - Inside modals/dialogs: triggers [data-enter-approve="true"] or submits the modal form / primary confirm button.
 * - Inside standard forms (on any input, select, checkbox, date/time): triggers submit/next-step validation & action.
 * - Preserves newlines in <textarea>, preserves IME composition, and yields to open autocomplete popups or focused buttons.
 */
export function useEnterApproveShortcut(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      if (e.defaultPrevented || e.isComposing) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target && isInteractiveElement(target)) return;

      const openDialogs = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[role="dialog"], .modal-overlay .modal'
        )
      ).filter(isElementVisible);

      if (openDialogs.length > 0) {
        const topDialog = openDialogs[openDialogs.length - 1];
        if (triggerPrimaryInScope(topDialog, target)) {
          e.preventDefault();
          return;
        }
      }

      const inlineForm = target?.closest<HTMLFormElement>("form");
      if (inlineForm && isElementVisible(inlineForm)) {
        if (triggerPrimaryInScope(inlineForm, target)) {
          e.preventDefault();
          return;
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown, false);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, false);
    };
  }, [enabled]);
}
