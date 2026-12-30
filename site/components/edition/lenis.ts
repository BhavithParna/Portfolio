"use client";

import type Lenis from "lenis";
import { useSyncExternalStore } from "react";

/*
  The one Lenis instance of the page, kept at module level so anything can
  reach it: the masthead lives in the root layout, outside the page that
  owns <SmoothScroll>, and still needs it to glide to a section.
  null when there is none (reduced motion, or a page without SmoothScroll).
*/

let instance: Lenis | null = null;
const listeners = new Set<() => void>();

export function setLenis(l: Lenis | null): void {
  instance = l;
  listeners.forEach((fn) => fn());
}

export function getLenis(): Lenis | null {
  return instance;
}

export function useLenisInstance(): Lenis | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => instance,
    () => null,
  );
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A quartic ease-out, the page's one "travel" curve. */
export const travelEase = (t: number) => 1 - Math.pow(1 - t, 4);

/**
  Scroll the window to a section (or a y). Lenis glides when it is running;
  otherwise the browser scrolls, instantly under reduced motion.
*/
export function scrollToTarget(target: string | HTMLElement | number, opts: { offset?: number } = {}): void {
  const lenis = instance;
  if (lenis) {
    lenis.scrollTo(target, { offset: opts.offset ?? 0, duration: 1.4, easing: travelEase });
    return;
  }
  const el =
    typeof target === "string"
      ? document.querySelector<HTMLElement>(target)
      : typeof target === "number"
        ? null
        : target;
  const y = el ? el.getBoundingClientRect().top + window.scrollY + (opts.offset ?? 0) : (target as number);
  window.scrollTo({ top: y, behavior: prefersReducedMotion() ? "auto" : "smooth" });
}
