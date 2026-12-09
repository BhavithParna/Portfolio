/**
 * The city outside the window (plan/reviews/reference-felix.md S3, I2). Pure scheduling: what
 * happens out there and when. The window (engine/outside.ts) may show an event and announce it on
 * the room bus as `outside` { kind, pan, distance, duration }; sound plays it in step. When the
 * window has said nothing for a while, the city keeps itself going with sparse events of its own.
 */

export type CityKind = 'car' | 'siren' | 'train' | 'plane' | 'gust' | 'rain' | 'dog' | 'horn';

export interface CityEvent {
  kind: CityKind;
  /** Where it is across the window, -1 (left) .. 1 (right). */
  pan: number;
  /** 0 near .. 1 far. */
  distance: number;
  /** Seconds; for rain, how long the shower lasts. */
  duration?: number;
}

/** Sparse own events: weights and the quiet gap between them. Never two within MIN_GAP seconds. */
export const OWN: ReadonlyArray<readonly [CityKind, number]> = [
  ['car', 5],
  ['horn', 1],
  ['dog', 1.4],
  ['siren', 0.8],
  ['gust', 1.6],
  ['train', 0.7],
  ['plane', 0.8],
];
export const MIN_GAP = 15;
export const GAP: readonly [number, number] = [28, 75];
/**
 * The window's own events can come thick (a car on each road every 8-16 s). The same recording on
 * every one would wear thin: after one plays, more of its kind within this many seconds are left to
 * the traffic wash of the bed.
 */
export const COOLDOWN: Partial<Record<CityKind, number>> = { car: 9, siren: 40, plane: 30, horn: 12, dog: 12, gust: 6 };
/** The window counts as driving the city for this long after its last event. */
export const WINDOW_QUIET = 90;

export class CityClock {
  private nextAt: number;
  private lastAny = -Infinity;
  private lastWindow = -Infinity;
  private lastKind: CityKind | null = null;
  private readonly lastOf = new Map<CityKind, number>();

  constructor(
    private readonly rng: () => number = Math.random,
    now = 0,
  ) {
    // the first one comes fairly soon, so a visitor hears the city is alive
    this.nextAt = now + 12 + rng() * 14;
  }

  /** The window announced an event at `now`. Returns false when it is too soon after the last to play. */
  heard(now: number, kind: CityKind): boolean {
    this.lastWindow = now;
    if (kind === 'rain') return true;
    // the window's own cadence is its business; only stop pile-ups and the same take again and again
    const ok = now - this.lastAny >= 2.5 && now - (this.lastOf.get(kind) ?? -Infinity) >= (COOLDOWN[kind] ?? 0);
    if (ok) {
      this.lastAny = now;
      this.lastOf.set(kind, now);
    }
    this.nextAt = Math.max(this.nextAt, now + MIN_GAP);
    return ok;
  }

  /** Called a few times a second. Returns an own event when one is due, else null. */
  tick(now: number): CityEvent | null {
    if (now < this.nextAt) return null;
    this.nextAt = now + GAP[0] + this.rng() * (GAP[1] - GAP[0]);
    if (now - this.lastWindow < WINDOW_QUIET) return null; // the window is driving
    if (now - this.lastAny < MIN_GAP) return null;
    const kind = this.pick();
    this.lastAny = now;
    this.lastKind = kind;
    this.lastOf.set(kind, now);
    return { kind, pan: (this.rng() * 2 - 1) * 0.8, distance: 0.35 + this.rng() * 0.6 };
  }

  private pick(): CityKind {
    const pool = OWN.filter(([k]) => k !== this.lastKind);
    const total = pool.reduce((s, [, w]) => s + w, 0);
    let r = this.rng() * total;
    for (const [k, w] of pool) {
      r -= w;
      if (r <= 0) return k;
    }
    return pool[pool.length - 1]![0];
  }
}

/** Is this `outside` payload a city event (rather than the window flight's phase)? */
export function isCityEvent(e: unknown): e is CityEvent {
  return !!e && typeof e === 'object' && typeof (e as { kind?: unknown }).kind === 'string';
}

/** Seconds from `nowMs` (wall clock) to the next whole second, and that second. */
export function nextSecond(nowMs: number): { at: number; second: number } {
  const second = Math.floor(nowMs / 1000) + 1;
  return { at: second * 1000 - nowMs, second };
}
