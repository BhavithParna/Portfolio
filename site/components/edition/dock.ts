"use client";

import { useSyncExternalStore } from "react";

/*
  Has the hero name docked into the masthead? The Hero (on /home) writes it;
  the masthead (root layout) reads it to show its own small name only once
  the big one has landed there. Off /home the masthead name always shows.
*/

let docked = false;
const listeners = new Set<() => void>();

export function setDocked(v: boolean): void {
  if (v === docked) return;
  docked = v;
  listeners.forEach((fn) => fn());
}

export function useDocked(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => docked,
    () => false,
  );
}

/** The sections of /home, in page order, with the masthead/rail labels. */
export const HOME_SECTIONS = [
  { id: "hero", label: "Cover" },
  { id: "about", label: "About" },
  { id: "contact", label: "Contact" },
] as const;

export type HomeSection = (typeof HOME_SECTIONS)[number]["id"];

/** Which home section the reading line (40% down the screen) is in. */
export function sectionAtReadingLine(): HomeSection {
  const line = window.innerHeight * 0.4;
  let cur: HomeSection = "hero";
  for (const s of HOME_SECTIONS) {
    const el = document.getElementById(s.id);
    if (el && el.getBoundingClientRect().top <= line) cur = s.id;
  }
  return cur;
}
