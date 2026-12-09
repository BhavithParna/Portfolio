/**
 * Variation for recorded one-shots (pure, unit tested in scripts/room/sound.test.mjs).
 *
 * A sound that plays the same file the same way twice in a row reads as a machine. Each named
 * sound has a few recorded takes; we pick one at random but never the one just played, and nudge
 * its speed (pitch) and level a little.
 */

export type Rng = () => number;

/** Picks among `n` takes at random, never the same take twice in a row (when n > 1). */
export class RoundRobin {
  private last = -1;

  constructor(
    readonly size: number,
    private readonly rng: Rng = Math.random,
  ) {}

  next(): number {
    const n = this.size;
    if (n <= 1) return (this.last = 0);
    // choose among the n-1 takes that are not the last one, uniformly
    let i = Math.floor(this.rng() * (this.last < 0 ? n : n - 1));
    if (i >= n) i = n - 1;
    if (this.last >= 0 && i >= this.last) i += 1;
    this.last = i;
    return i;
  }

  get previous(): number {
    return this.last;
  }
}

export interface Jitter {
  /** playbackRate, e.g. 0.97..1.03 */
  rate: number;
  /** linear gain multiplier, e.g. 0.93..1.07 */
  gain: number;
}

/** ±`rate` relative speed and ±`gain` relative level, uniform. Defaults: ±3 % speed, ±7 % level. */
export function jitter(rng: Rng = Math.random, rate = 0.03, gain = 0.07): Jitter {
  return { rate: 1 + (rng() * 2 - 1) * rate, gain: 1 + (rng() * 2 - 1) * gain };
}

/** Deterministic PRNG for tests and for anything that must be the same every visit (mulberry32). */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * How far the window "opens" acoustically, 0..1, from the listener's distance to the glass:
 * closed beyond `far` metres, fully open at `near`.
 */
export function windowOpenness(distance: number, near = 0.5, far = 1.6): number {
  return smooth(far, near, distance);
}

/** The outside's window filter for an openness: lowpass cutoff (Hz) and level. */
export function windowFilter(open: number): { cutoff: number; gain: number } {
  const k = clamp(open, 0, 1);
  // exponential in frequency: a dark 600 Hz wash shut, ~4.5 kHz with your face at the glass
  return { cutoff: 600 * Math.pow(4500 / 600, k), gain: 0.35 + 0.45 * k };
}

/** Air: far sources are duller as well as quieter. Lowpass cutoff (Hz) for a distance (m). */
export function airCutoff(distance: number): number {
  const d = clamp(distance, 0, 6);
  return 18000 * Math.pow(6000 / 18000, d / 6);
}

/** Reverb send for a source at linear distance gain `g` (1 near, ~0.2 far): more room when far. */
export function reverbSend(g: number, base = 0.08, extra = 0.12): number {
  return base + extra * (1 - clamp(g, 0, 1));
}
