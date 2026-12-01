/**
 * Pure numbers of the TV event (scare.ts): how far the arm reaches, how the red comes up.
 * No three.js here, so node can test it (scripts/room/reach.test.mjs).
 *
 * ===== TUNE HERE =====
 */
export const REACH = {
  /** The hand heads for a point this far in front of the lens, on the view's axis (metres). It looms. */
  standoff: 0.85,
  /** Whatever the camera does, the wrist is pushed back to at least this far from the lens (metres; the near plane is 0.03). */
  minClear: 0.5,
  /** Longest arm, metres (the room is about four across). */
  maxReach: 7.5,
  /** Shortest arm once out, metres: the hand never sits back inside the screen. */
  minReach: 0.22,
  /** How fast the arm grows toward the visitor, metres a second. */
  growSpeed: 1.25,
  /** The same under reduced motion. */
  growSpeedReduced: 0.3,
  /** Seconds the arm takes to pull back in when the event ends. */
  retractSeconds: 1.3,
  /** The event ends by itself after this many seconds. */
  timeout: 25,
  /** Red comes up over this long (seconds); under reduced motion REACH.redInReduced. */
  redIn: 0.6,
  redInReduced: 2.6,
  /** And goes over this long when the event ends. */
  redOut: 1.5,
  /** Depth of the two dips in the red as it arrives (0..1 of the light). */
  flickerDepth: 0.4,
  /** Centres of the dips, seconds after the click: 0.5 s apart, so 2 Hz at most. */
  flickerAt: [0.78, 1.28] as readonly number[],
  /** Half-width of a dip in seconds. */
  flickerHalf: 0.17,
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const smooth = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/**
 * How long the arm wants to be when the lens is `distance` metres from where the arm starts:
 * up to the standoff in front of the lens, never shorter than minReach, never longer than maxReach.
 */
export function reachGoal(
  distance: number,
  standoff: number = REACH.standoff,
  maxReach: number = REACH.maxReach,
  minReach: number = REACH.minReach,
): number {
  if (!Number.isFinite(distance)) return minReach;
  return clamp(distance - standoff, Math.min(minReach, maxReach), maxReach);
}

/**
 * The wrist kept clear of the lens: a point nearer than `min` is pushed straight away from the
 * lens to `min`. (The aim point lags the camera, so a quick move toward the TV could otherwise
 * carry the lens through the hand.)
 */
export function clearOfLens(
  wrist: readonly [number, number, number],
  lens: readonly [number, number, number],
  min: number = REACH.minClear,
  fallback: readonly [number, number, number] = [0, 0, -1],
): [number, number, number] {
  const dx = wrist[0] - lens[0];
  const dy = wrist[1] - lens[1];
  const dz = wrist[2] - lens[2];
  const d = Math.hypot(dx, dy, dz);
  if (d >= min) return [wrist[0], wrist[1], wrist[2]];
  if (d < 1e-6) return [lens[0] + fallback[0] * min, lens[1] + fallback[1] * min, lens[2] + fallback[2] * min];
  const k = min / d;
  return [lens[0] + dx * k, lens[1] + dy * k, lens[2] + dz * k];
}

/** Moves `current` toward `goal` by at most `speed * dt`. */
export function stepReach(current: number, goal: number, dt: number, speed: number): number {
  const step = Math.max(0, speed) * Math.max(0, dt);
  if (Math.abs(goal - current) <= step) return goal;
  return current + Math.sign(goal - current) * step;
}

/**
 * The clearance left between the hand and the lens for an arm of `length` reaching straight at a
 * lens `distance` away. With reachGoal() this is never under the standoff (unless the lens is
 * already closer than standoff + minReach to the screen, where the arm stays at minReach).
 */
export function clearance(distance: number, length: number): number {
  return distance - length;
}

/**
 * Red level 0..1, `t` seconds after the event began. Eases in over REACH.redIn with two soft dips
 * (a failing tube), then holds with a slow swell. Reduced motion: a slow plain fade, no dips.
 */
export function redLevel(t: number, reduced = false): number {
  if (t <= 0) return 0;
  if (reduced) return smooth(t / REACH.redInReduced);
  let v = smooth(t / REACH.redIn);
  for (const at of REACH.flickerAt) {
    const d = Math.abs(t - at) / REACH.flickerHalf;
    if (d < 1) v *= 1 - REACH.flickerDepth * (0.5 + 0.5 * Math.cos(Math.PI * d));
  }
  // a slow swell once it is up: 0.2 Hz, 4 %
  const up = smooth((t - 1.6) / 1.5);
  return v * (1 - 0.04 * up * (0.5 - 0.5 * Math.cos(2 * Math.PI * 0.2 * (t - 1.6))));
}

/** Red level while the event leaves: from `from` to 0 over REACH.redOut, eased. */
export function redOut(from: number, t: number): number {
  return from * (1 - smooth(t / REACH.redOut));
}

/**
 * Counts the changes of direction of a sampled curve that are larger than `threshold`; a flash
 * is a pair of opposing changes, so flashes = reversals / 2. Used by the tests to hold every
 * animated light under three flashes a second.
 */
export function reversals(samples: readonly number[], threshold = 0.02): number {
  let count = 0;
  let dir = 0;
  let extreme = samples[0] ?? 0;
  for (const v of samples) {
    if (dir >= 0 && v < extreme - threshold) {
      if (dir > 0) count += 1;
      dir = -1;
      extreme = v;
    } else if (dir <= 0 && v > extreme + threshold) {
      if (dir < 0) count += 1;
      dir = 1;
      extreme = v;
    } else if ((dir > 0 && v > extreme) || (dir < 0 && v < extreme) || dir === 0) {
      extreme = dir === 0 ? extreme : v;
    }
  }
  return count;
}
