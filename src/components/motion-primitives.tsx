"use client";

import React, { useEffect, type RefObject } from "react";
import gsap from "gsap";
import Lenis from "lenis";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </MotionConfig>
  );
}

/**
 * Relaxed Lenis smooth vertical scroll ("durasi santai") that automatically bypasses
 * modals, dialogs, autocomplete dropdowns, native selects, textareas, and reduced-motion.
 */
export function useLenisSmoothScroll(enabled = true) {
  useEffect(() => {
    if (
      !enabled ||
      typeof window === "undefined" ||
      prefersReducedMotion() ||
      window.matchMedia("(pointer: coarse)").matches
    ) {
      return;
    }

    const lenis = new Lenis({
      duration: 1.55,
      easing: (t) => 1 - Math.pow(1 - t, 3.5),
      smoothWheel: true,
      wheelMultiplier: 0.85,
      touchMultiplier: 1.2,
      prevent: (node) => {
        if (!(node instanceof Element)) return false;
        return Boolean(
          node.closest(
            '[role="dialog"], [role="listbox"], .modal, .modal-backdrop, .no-lenis, select, textarea, [data-lenis-prevent]'
          )
        );
      },
    });

    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = window.requestAnimationFrame(raf);
    };
    rafId = window.requestAnimationFrame(raf);

    return () => {
      window.cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, [enabled]);
}

/**
 * GPU-composited GSAP staggered entrance for dashboard cards/sections with relaxed cadence.
 * Animates only `y` and `opacity` and clears inline props cleanly.
 */
export function useGsapStaggerEntrance(
  containerRef: RefObject<HTMLElement | null>,
  selector: string,
  depKey: string | number
) {
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined" || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      const targets = el.querySelectorAll(selector);
      if (!targets.length) return;
      gsap.from(targets, {
        y: 16,
        opacity: 0,
        duration: 0.78,
        stagger: 0.085,
        ease: "power2.out",
        clearProps: "transform,opacity",
      });
    }, el);

    return () => {
      ctx.revert();
    };
  }, [containerRef, selector, depKey]);
}

export function AnimatedAlertPanel({
  show,
  children,
  className = "",
}: {
  show: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function AnimatedPopover({
  open,
  children,
  className = "",
}: {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: -8, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.985 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function AnimatedDropdown({
  open,
  children,
  className = "",
}: {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
