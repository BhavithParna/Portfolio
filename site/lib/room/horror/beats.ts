/**
 * The TV tape (engine/scare.ts): the beat sheet as pure numbers. No three.js and no DOM here, so
 * node can test it (scripts/horror-beats.test.mjs): the light never flashes more than three times
 * a second, and every curve is back at rest when the tape ends.
 *
 * The shape (seconds after the second click on the TV):
 *
 *   0.0  the tape starts. The room's own sound ducks away; what is left is the mains hum of an old
 *        set and the clock, suddenly loud. The TV shows the room itself, filmed from the TV.
 *   3.4  Final Destination, the chain begins small: the lamp falters twice.
 *   5.2  a shelf creaks, and a book tips over.
 *   6.8  the clock stops.
 *   7.6  the tape counter rolls past 180 and a tear shows the number, once.
 *   8.4  Insidious: an old record starts somewhere, thin and warbling. The light starts to go.
 *  10.2  on the TV, far back in the room behind where the visitor stands: someone.
 *  12.4  closer, on the TV. Breathing, close by. Turning round shows nothing: it is only on the tape.
 *  14.0  the lamp dies. The record winds down as the power goes. Darkness, the TV only: a red door.
 *  15.4  a door creaks, somewhere behind.
 *  16.8  the one scare: the figure is in the room, between the visitor and the TV, a silhouette
 *        against its red. Seen for 0.7 s: little of her shows, the mind does the rest.
 *  17.5  the premonition rewinds: everything plays backwards, fast, under tape tracking.
 *  19.3  snap: the room as it was, lamp on, sound back.
 *
 * ===== TUNE HERE =====
 */
export const BEATS = {
  /** First click arms the tape (a VCR prompt on the TV); it disarms by itself after this long. */
  armTimeout: 8,
  duckOut: 1.6,
  cctvOn: 0.6,
  flicker: [3.4, 3.9] as readonly number[],
  flickerHalf: 0.12,
  flickerDepth: 0.55,
  creak: 5.2,
  book: 5.5,
  clockStop: 6.8,
  /** The 180 tear: from, to. */
  num180: [7.6, 7.95] as readonly [number, number],
  num180Reduced: [7.6, 8.8] as readonly [number, number],
  record: 8.4,
  /** The light goes from 1 to `dimTo` between these times. */
  dim: [8.4, 13.8] as readonly [number, number],
  dimTo: 0.42,
  figureFar: 10.2,
  figureNear: 12.4,
  breath: 12.6,
  /** The lamp dies: a falter, then out. */
  lampDie: 14.0,
  dark: 0.05,
  /** The room's light added by the TV's flare at the reveal (of normal). */
  revealGlow: 0.13,
  door: 14.3,
  doorCreak: 15.4,
  reveal: 16.8,
  rewind: 17.5,
  snap: 19.3,
  /** After the snap, a few frames of the room as it was before the event is over. */
  end: 19.8,
  /** Escape: the rewind is this long when skipped to. */
  skipRewind: 0.9,
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smooth = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** A soft dip of `depth` centred on `at`, `half` seconds either side. */
function dip(t: number, at: number, half: number, depth: number): number {
  const d = Math.abs(t - at) / half;
  return d < 1 ? 1 - depth * (0.5 + 0.5 * Math.cos(Math.PI * d)) : 1;
}

/**
 * The room's light, 0..1 of normal (a multiplier on exposure), `t` seconds into the tape (before
 * the rewind; the rewind runs this backwards). Reduced motion: no dips, the same levels by fades.
 */
export function lightAt(t: number, reduced = false): number {
  if (t <= 0) return 1;
  let v = 1;
  if (reduced) {
    // the two falters become one slow sag
    v *= 1 - 0.3 * (smooth((t - 3.2) / 0.6) - smooth((t - 4.2) / 0.8));
  } else {
    for (const at of BEATS.flicker) v *= dip(t, at, BEATS.flickerHalf, BEATS.flickerDepth);
  }
  const [d0, d1] = BEATS.dim;
  v *= 1 - (1 - BEATS.dimTo) * smooth((t - d0) / (d1 - d0));
  // the lamp dies: one last falter up (not under reduced motion), then out over a third of a second
  const die = BEATS.lampDie;
  if (t >= die - 0.5) {
    const lift = reduced ? 0 : 0.25 * Math.max(0, 1 - Math.abs(t - (die - 0.25)) / 0.15);
    const out = smooth((t - die) / (reduced ? 0.9 : 0.3));
    v = (v + lift) * (1 - out) + BEATS.dark * out;
  }
  // the reveal: the TV flares and throws a little red across the room, so she stands black
  // against it (one rise, no flicker)
  if (t >= BEATS.reveal) v += BEATS.revealGlow * smooth((t - BEATS.reveal) / 0.12);
  return v;
}

/** The red pull on the room (setRed), 0..1: none until the dark, deep at the reveal. */
export function redAt(t: number): number {
  if (t < BEATS.lampDie) return 0;
  return 0.55 * smooth((t - BEATS.lampDie) / 1.2) + 0.35 * smooth((t - BEATS.reveal) / 0.15);
}

/** The record's loudness, 0..1, until it winds down at lampDie (the power goes). */
export function recordGain(t: number): number {
  if (t < BEATS.record) return 0;
  return 0.25 + 0.75 * smooth((t - BEATS.record) / (BEATS.lampDie - BEATS.record));
}

/**
 * The figure's place, 0..1, along the line from far behind the visitor to just behind them, as the
 * TV shows it; -1 while it is not there.
 */
export function figureOnTape(t: number): number {
  if (t < BEATS.figureFar || t >= BEATS.lampDie) return -1;
  if (t < BEATS.figureNear) return 0;
  return 1;
}

/** Where the event is: the parts of the sequence that change what is drawn. */
export type Stage = 'tape' | 'dark' | 'reveal' | 'rewind' | 'snap';

export function stageAt(t: number): Stage {
  if (t < BEATS.lampDie) return 'tape';
  if (t < BEATS.reveal) return 'dark';
  if (t < BEATS.rewind) return 'reveal';
  if (t < BEATS.snap) return 'rewind';
  return 'snap';
}

/**
 * The rewind maps its own clock back onto the tape: `k` 0..1 through the rewind gives the tape
 * time it shows, from `from` back to 0, quickest in the middle.
 */
export function rewindTape(k: number, from: number): number {
  return from * (1 - smooth(k));
}
