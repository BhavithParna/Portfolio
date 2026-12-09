/**
 * Pure timing and shape of a book being read (books.ts applies it to the meshes). No three.js
 * here, so node can test it.
 *
 * A chosen book slides straight out of the row, is carried to a reading pose in front of the
 * shelf (turning to face the reader on the way), and opens; a page turn curls a leaf over the
 * spine. Closing runs the same path back.
 *
 * ===== TUNE HERE =====
 */
export const BOOK = {
  /** Slide out of the row plus the carry to the reading pose, seconds. */
  travelSeconds: 1.15,
  /** Share of the travel spent sliding straight out (the carry overlaps its end). */
  slideShare: 0.34,
  /** How far it slides out before it is carried, as a share of the book's depth. */
  slideOut: 0.75,
  /** Lift of the arc while carried, metres. */
  arc: 0.035,
  /** The cover opening, and closing, seconds. */
  openSeconds: 0.75,
  closeSeconds: 0.4,
  /** The way back to the slot is quicker. */
  returnSeconds: 0.8,
  /** How far the cover opens, radians (pi lies flat). */
  readAngle: Math.PI - 0.2,
  /** One page turn, seconds. */
  turnSeconds: 0.8,
} as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (v: number): number => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};
const easeInOut = (v: number): number => {
  const x = clamp01(v);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};

export interface TravelSample {
  /** Straight out of the row, 0..1 of BOOK.slideOut. */
  slide: number;
  /** From the slid-out spot to the reading pose (position and turn), 0..1. */
  carry: number;
  /** Extra height of the carry's arc, 0..1 of BOOK.arc. */
  lift: number;
}

/** The book `u` of the way from its slot (0) to the reading pose (1). */
export function travelAt(u: number): TravelSample {
  const x = clamp01(u);
  const slide = easeInOut(x / BOOK.slideShare);
  const carry = easeInOut((x - BOOK.slideShare * 0.7) / (1 - BOOK.slideShare * 0.7));
  return { slide, carry, lift: Math.sin(Math.PI * carry) };
}

/** Cover angle `t` seconds into opening (or closing), radians. */
export function coverAt(t: number, closing = false): number {
  if (closing) return BOOK.readAngle * (1 - smooth(t / BOOK.closeSeconds));
  const x = clamp01(t / BOOK.openSeconds);
  // a soft start, a long settle
  return BOOK.readAngle * (1 - (1 - smooth(x)) ** 1.6);
}

/** Leaf angle `t` seconds into a forward turn, 0 (lying on the right) to `end` (on the left). */
export function turnAngle(t: number, end: number): number {
  return end * easeInOut(t / BOOK.turnSeconds);
}

/**
 * The curled leaf. `s` runs from the spine (0) to the outer edge (1), `v` from the foot (0) to the
 * head (1) of the page; `theta` is the leaf's angle at the spine. Returns the point in the leaf's
 * frame, in page widths: x across the book, z up off the page. The outer edge lags the spine, and
 * the foot corner (where a finger lifts the page) leads the head.
 */
export function curlPoint(s: number, v: number, theta: number, steps = 24): { x: number; z: number; slope: number } {
  const bend = Math.sin(theta) * (0.15 * (1 - v) - 0.75 * v * 0.6 - 0.25);
  let x = 0;
  let z = 0;
  let a = theta;
  const n = Math.max(1, Math.round(steps * s));
  const ds = s / n;
  for (let i = 0; i < n; i++) {
    const sm = (i + 0.5) * ds;
    a = theta + bend * sm * sm * 1.6;
    x += Math.cos(a) * ds;
    z += Math.sin(a) * ds;
  }
  return { x, z, slope: a };
}
