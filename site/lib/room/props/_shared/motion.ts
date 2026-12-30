/**
 * Idle-motion curves (T-603), pure functions of elapsed seconds so they can be tested from node
 * (scripts/room/motion.test.mjs). Nothing here changes brightness faster than 3 Hz (plan 4.5).
 */

/**
 * Slow breathing around 1: `depth` is the fraction of brightness it moves by, `period` seconds.
 * Two periods that never line up, so the swell does not repeat like a metronome.
 */
export function breath(t: number, depth: number, period: number): number {
  return (
    1 + depth * (0.7 * Math.sin((2 * Math.PI * t) / period) + 0.3 * Math.sin((2 * Math.PI * t) / (period * 0.37) + 1.3))
  );
}

export interface ActivityOptions {
  /** Shortest and longest pause between dips, seconds. The shortest bounds the flash rate. */
  minGap?: number;
  maxGap?: number;
  /** Length of a dip, seconds. */
  dip?: number;
  /** Brightness at the bottom of a dip (1 = no dip). */
  floor?: number;
}

/**
 * An activity LED: lit, with a short soft dip at irregular intervals (a board writing to its
 * card). Returns a function of elapsed seconds giving 0..1; call it with non-decreasing times.
 * With the defaults there is at most one dip every 1.1 s, far under 3 Hz.
 */
export function makeActivity(rand: () => number, opts: ActivityOptions = {}): (t: number) => number {
  const minGap = opts.minGap ?? 1.1;
  const maxGap = Math.max(minGap, opts.maxGap ?? 3.6);
  const dip = Math.min(opts.dip ?? 0.22, minGap * 0.5);
  const floor = opts.floor ?? 0.3;
  let start = minGap + rand() * (maxGap - minGap);
  return (t) => {
    while (t >= start + dip) start += dip + minGap + rand() * (maxGap - minGap);
    if (t < start) return 1;
    const s = Math.sin((Math.PI * (t - start)) / dip);
    return 1 - (1 - floor) * s * s;
  };
}

/**
 * How often a signal sampled at `hz` crosses its mid level going down, per second: an upper
 * bound on its flash rate. Used by the tests to hold every idle curve under 3 Hz.
 */
export function flashRate(level: (t: number) => number, seconds: number, hz = 240): number {
  const n = Math.floor(seconds * hz);
  let lo = Infinity;
  let hi = -Infinity;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    v[i] = level(i / hz);
    lo = Math.min(lo, v[i]!);
    hi = Math.max(hi, v[i]!);
  }
  const mid = (lo + hi) / 2;
  let falls = 0;
  for (let i = 1; i < n; i++) if (v[i - 1]! >= mid && v[i]! < mid) falls += 1;
  return falls / seconds;
}
