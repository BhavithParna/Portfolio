"use client";

import gsap from "gsap";

/*
  Window scroll velocity in px per 60fps-frame, read once per GSAP tick and
  shared by every echo on the page. With Lenis running this is the eased
  velocity (scrollY itself is eased); without it, the raw wheel.
*/

type Listener = (v: number) => void;
const listeners = new Set<Listener>();
let lastY = 0;
let v = 0;

function tick() {
  const y = window.scrollY;
  const ratio = Math.max(0.25, gsap.ticker.deltaRatio(60));
  const raw = (y - lastY) / ratio;
  lastY = y;
  // a touch of smoothing so a single jumpy frame doesn't kick the echoes
  v += (raw - v) * 0.5;
  if (Math.abs(v) < 0.01) v = 0;
  listeners.forEach((fn) => fn(v));
}

export function onVelocity(fn: Listener): () => void {
  if (listeners.size === 0) {
    lastY = window.scrollY;
    v = 0;
    gsap.ticker.add(tick);
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) gsap.ticker.remove(tick);
  };
}
