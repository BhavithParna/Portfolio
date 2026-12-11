import type { BookSpec } from "../books";

/*
  Where the books float. Pure layout, metres.

  The visitor travels along a path a little above an endless sea of cloud: it runs away from the
  start (down -z) in one slow S-curve. The books hang beside it, one after another, each at its
  own height, its own side and its own angle, the projects first and then, after a longer pause,
  "Beyond the Lab". From any point on the path the next three or four books are near and large
  and the rest carry on into the distance, smaller and softer, toward the horizon.

  On a phone the screen is tall and narrow, so the books keep close to the path and take turns
  above and below it instead of left and right.
*/

export type Placed = {
  spec: BookSpec;
  /** the book's foot (bottom centre of its thickness) */
  x: number;
  y: number;
  z: number;
  yaw: number;
  lean: number;
  roll: number;
  /** the book's display scale */
  k: number;
  /** where along the path it hangs (metres) */
  s: number;
  /** which side of the path it hangs (-1 left, 1 right), for stepping aside as the eye passes */
  side: number;
  /** a seed for its own slow drift */
  seed: number;
  group: 0 | 1;
};
export type Layout = {
  books: Placed[];
  /** the path's extent: where the eye starts, and how far it may go */
  s0: number;
  s1: number;
  /** where along the path the second group begins */
  sGroup: number;
  /** how far ahead of the eye the nearest book of a screenful is */
  lead: number;
  narrow: boolean;
};

/** the display books are bound a little larger than the shelf copies, so their covers carry */
export const BOOK_SCALE = 1.4;
/** the series' format: every book the same height and width, only the thickness its own */
export const FORMAT = { h: 0.245, d: 0.168 };
/** how far ahead of the eye a book is when it is the nearest of the screenful */
export const VIEW_D = 1.45;
const GAP = 0.98;
const GROUP_GAP = 1.8;
const FIRST = 1.4;

/** the path: x of the S-curve at a point s along it */
export const pathX = (s: number) => 0.5 * Math.sin(s * 0.16);
/** the path's direction at s (the slope of x against travel) */
export const pathSlope = (s: number) => 0.5 * 0.16 * Math.cos(s * 0.16);

/* each book's offsets from the path, irregular on purpose: [side reach, height, turn, lean, roll] */
const WIDE: [number, number, number, number, number][] = [
  [-0.42, -0.04, 0.1, 0.02, -0.03],
  [0.5, 0.12, -0.08, -0.03, 0.04],
  [-0.05, -0.22, 0.04, 0.05, 0.02],
  [-0.55, 0.12, 0.16, 0.01, -0.05],
  [0.55, -0.16, -0.2, -0.04, 0.03],
  [0.05, 0.08, -0.02, 0.03, -0.02],
  [-0.45, -0.2, 0.12, -0.02, 0.05],
  [0.5, 0.12, -0.14, 0.04, 0.01],
  [-0.12, -0.06, 0.06, 0.02, -0.04],
  [0.35, -0.18, -0.1, -0.03, 0.03],
];
const NARROW: [number, number, number, number, number][] = [
  [-0.02, 0.2, 0.08, 0.02, -0.03],
  [0.1, -0.34, -0.08, -0.03, 0.04],
  [-0.14, 0.34, 0.06, 0.05, 0.02],
  [0.14, -0.08, -0.1, 0.01, -0.05],
  [-0.1, -0.4, 0.1, -0.04, 0.03],
  [0.12, 0.3, -0.04, 0.03, -0.02],
  [-0.15, 0.0, 0.08, -0.02, 0.05],
  [0.06, -0.3, -0.08, 0.04, 0.01],
];

export function layoutFor(projects: BookSpec[], life: BookSpec[], narrow: boolean): Layout {
  const pattern = narrow ? NARROW : WIDE;
  const books: Placed[] = [];
  let s = FIRST;
  const all = [...projects.map((b) => [b, 0] as const), ...life.map((b) => [b, 1] as const)];
  const lead = narrow ? 2.15 : VIEW_D;
  let sGroup = s;
  all.forEach(([spec, group], i) => {
    if (group === 1 && all[i - 1]?.[1] === 0) {
      s += GROUP_GAP;
      sGroup = s - lead - 0.35;
    }
    const [reach, height, turn, lean, roll] = pattern[i % pattern.length];
    const k = BOOK_SCALE;
    const h = spec.h * k;
    const x = pathX(s) + reach;
    // turned toward where the eye will be as it comes up to it, plus a little of its own
    const yaw = Math.atan2(-reach, lead) * 0.8 + turn - Math.atan(pathSlope(s));
    books.push({
      spec,
      x,
      y: height - h / 2,
      z: -s,
      yaw,
      lean,
      roll,
      k,
      s,
      side: Math.sign(reach) || 1,
      seed: i * 1.618 + 0.3,
      group,
    });
    s += GAP;
  });
  const last = books[books.length - 1]?.s ?? FIRST;
  return { books, s0: FIRST - lead, s1: last - lead + 0.25, sGroup, lead, narrow };
}
