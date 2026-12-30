/**
 * The wave that carries a skin through the room: pure maths, no three.js (unit-tested in
 * scripts/skins.test.mjs). The shader (runtime/glsl.ts) evaluates the same distance and mask per
 * fragment, plus a noise displacement of the front that the CPU side leaves out.
 *
 * Distance: not straight-line. A point's distance from the source is its horizontal distance plus
 * its height above the source times `climb` (or its drop below the source times `drop`). On the
 * floor the front is a circle; on a wall it is an arch that rises as the water arrives, so the
 * wave reads as flowing across the floor and climbing the walls rather than as a growing sphere.
 *
 * Front: a distance in metres. Outward ('out'): the new look covers every point whose distance is
 * below the front, which runs from `start` to `end` over the transition. Inward ('in', a recede
 * that draws back into the deck): the new look covers every point whose distance is ABOVE the
 * front, which runs from `end` down to `start`.
 */

export type Vec3 = readonly [number, number, number];

export type WaveEase = "out" | "inOut" | "linear";

export interface WaveShape {
  /** Seconds the front takes from the source to past the furthest point of the room. */
  seconds: number;
  ease: WaveEase;
  /** 'out' spreads from the source; 'in' contracts toward it (only used for a recede). */
  direction: "out" | "in";
  /** Half-width of the soft edge between looks, metres. */
  edge: number;
  /** How far the noise pushes the front back and forth, metres. */
  noiseAmp: number;
  /** Noise frequency, per metre (bigger = smaller lobes). */
  noiseScale: number;
  /** Noise drift, metres a second (the edge keeps moving like liquid). */
  flow: number;
  /** Height above the source costs this many metres of travel per metre. */
  climb: number;
  /** Height below the source costs this many metres per metre. */
  drop: number;
  /** Width of the trailing band (a stage between old and new), in seconds of travel. 0 = none. */
  bandSeconds: number;
  /** Echo rings behind the front: count (0..4) and spacing in metres. */
  rings: number;
  ringSpacing: number;
}

export const DEFAULT_SHAPE: WaveShape = {
  seconds: 5.5,
  ease: "out",
  direction: "out",
  edge: 0.025,
  noiseAmp: 0.16,
  noiseScale: 2.2,
  flow: 0.12,
  climb: 1.15,
  drop: 0.5,
  bandSeconds: 0,
  rings: 2,
  ringSpacing: 0.28,
};

/** The room's travel distance of a point. */
export function waveDistance(p: Vec3, src: Vec3, climb: number, drop: number): number {
  const dx = p[0] - src[0];
  const dy = p[1] - src[1];
  const dz = p[2] - src[2];
  return Math.hypot(dx, dz) + (dy > 0 ? dy * climb : -dy * drop);
}

/** Largest travel distance over the corners of a box (the room). */
export function maxDistance(min: Vec3, max: Vec3, src: Vec3, climb: number, drop: number): number {
  let m = 0;
  for (let i = 0; i < 8; i++) {
    const p: Vec3 = [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]];
    m = Math.max(m, waveDistance(p, src, climb, drop));
  }
  return m;
}

export interface FrontRange {
  /** Front at coverage 0: nothing anywhere is covered, noise and edge included. */
  start: number;
  /** Front at coverage 1: everything is covered, including the trailing band and rings. */
  end: number;
  /** Width of the trailing band, metres. */
  band: number;
  /** Mean speed, metres a second. */
  speed: number;
}

/**
 * Start and end of the front for a room whose furthest point is `maxD` metres of travel away.
 * The margins make coverage 0 and 1 exact: no fragment is touched at 0, every fragment is fully
 * in the new look (band passed too) at 1.
 */
export function frontRange(
  maxD: number,
  s: Pick<WaveShape, "edge" | "noiseAmp" | "seconds" | "bandSeconds" | "rings" | "ringSpacing">,
): FrontRange {
  const margin = s.edge + s.noiseAmp + 0.01;
  const start = -margin;
  const travel = maxD + 2 * margin;
  const speed0 = travel / Math.max(0.1, s.seconds);
  const band = Math.max(0, s.bandSeconds) * speed0;
  const end = maxD + margin + band;
  return { start, end, band, speed: (end - start) / Math.max(0.1, s.seconds) };
}

export function easeWave(t: number, ease: WaveEase): number {
  const x = Math.min(1, Math.max(0, t));
  if (ease === "linear") return x;
  if (ease === "inOut") return x * x * (3 - 2 * x);
  // out: fast from the source, slowing as it reaches the far walls (water losing head)
  return 1 - Math.pow(1 - x, 1.7);
}

/** Front for a coverage 0..1 (coverage = share of the transition done, after easing). */
export function frontAt(coverage: number, r: FrontRange, direction: "out" | "in"): number {
  const c = Math.min(1, Math.max(0, coverage));
  return direction === "out" ? r.start + (r.end - r.start) * c : r.end - (r.end - r.start) * c;
}

/** Inverse of frontAt. */
export function coverageAt(front: number, r: FrontRange, direction: "out" | "in"): number {
  const k = (front - r.start) / Math.max(1e-6, r.end - r.start);
  return Math.min(1, Math.max(0, direction === "out" ? k : 1 - k));
}

/**
 * How far past a point the front is, metres (>0: the point is covered by the new look; no noise).
 * Used for reveals: an object starts appearing when this crosses 0.
 */
export function passedBy(distance: number, front: number, direction: "out" | "in"): number {
  return direction === "out" ? front - distance : distance - front;
}

/** The new look's weight at a point with no noise: 1 well inside, 0 well outside, smooth over +-edge. */
export function maskAt(distance: number, front: number, edge: number, direction: "out" | "in"): number {
  const x = -passedBy(distance, front, direction);
  const e = Math.max(1e-4, edge);
  const t = Math.min(1, Math.max(0, (x + e) / (2 * e)));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Reveal progress 0..1 of something at `distance` that takes `seconds` to appear once the front
 * passes it (after `delay` seconds), at the wave's mean `speed`.
 */
export function revealAt(
  distance: number,
  front: number,
  direction: "out" | "in",
  speed: number,
  seconds: number,
  delay = 0,
): number {
  const passed = passedBy(distance, front, direction) - delay * speed;
  if (seconds <= 0) return passed > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, passed / (speed * seconds)));
}
