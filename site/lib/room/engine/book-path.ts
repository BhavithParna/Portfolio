/**
 * Pure timing of a book leaving the shelf (books.ts applies it to the mesh). No three.js here, so
 * node can test it (scripts/room/book-path.test.mjs).
 *
 * ===== TUNE HERE =====
 */
export const BOOK = {
  /** Shelf to desk, seconds: tip and slide, fall, one small bounce, settle. */
  fallSeconds: 0.9,
  /** The cover swinging open, seconds. */
  openSeconds: 0.5,
  /** Cover closing, then the trip back to the slot (quicker than the fall). */
  closeSeconds: 0.22,
  returnSeconds: 0.5,
  /** How far out of the row the book tips before it goes, radians (top toward the room). */
  tip: 0.42,
  /** Height of the bounce, metres. */
  bounce: 0.034,
  /** How far the cover opens, radians (pi would lie it flat). */
  coverAngle: 2.75,
  /** Parts of the fall, as fractions of fallSeconds: slide ends, fall starts, lands, bounce ends. */
  slideEnd: 0.46,
  fallStart: 0.2,
  land: 0.66,
  bounceEnd: 0.9,
} as const;

export interface FallSample {
  /** Horizontal travel from the slot to the landing spot, 0..1. */
  slide: number;
  /** Vertical travel from shelf height to the surface, 0..1. */
  drop: number;
  /** Extra height of the bounce, 0..1 of BOOK.bounce. */
  lift: number;
  /** Turn from standing to lying cover up, 0..1. */
  turn: number;
  /** Forward tip out of the row, 0..1 of BOOK.tip; back to 0 once it is falling. */
  tip: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};
const easeOut = (v: number): number => 1 - (1 - clamp01(v)) ** 3;

/** The book's state `u` of the way through its fall (0 = in the slot, 1 = at rest on the desk). */
export function fallAt(u: number): FallSample {
  const x = clamp01(u);
  const slide = easeOut(x / BOOK.slideEnd);
  // gravity: height falls as the square of time
  const f = clamp01((x - BOOK.fallStart) / (BOOK.land - BOOK.fallStart));
  const drop = f * f;
  const b = (x - BOOK.land) / (BOOK.bounceEnd - BOOK.land);
  const lift = b > 0 && b < 1 ? 4 * b * (1 - b) : 0;
  const turn = smooth((x - BOOK.fallStart * 0.6) / (BOOK.land - BOOK.fallStart * 0.6));
  const tip = smooth(x / BOOK.fallStart) * (1 - smooth((x - BOOK.fallStart) / (BOOK.land - BOOK.fallStart)));
  return { slide, drop, lift, turn, tip };
}

/** Height above the surface, metres, for a book that starts `height` above it. */
export function heightAt(u: number, height: number): number {
  const s = fallAt(u);
  return height * (1 - s.drop) + BOOK.bounce * s.lift;
}

/** Cover angle `t` seconds into opening (or closing, with `closing`), radians. */
export function coverAt(t: number, closing = false): number {
  if (closing) return BOOK.coverAngle * (1 - smooth(t / BOOK.closeSeconds));
  // a quick start and a soft landing
  return BOOK.coverAngle * easeOut(t / BOOK.openSeconds);
}
