import type { BookSpec } from "./books";
import type { Shelved } from "./wall";

/*
  /library: one bookcase, made to the owner's books and nothing else.

  Wide screens: two shelves, the projects above, the books from beyond the lab below.
  Narrow (phone) screens: the same books in a tall, narrow case of short shelves, a few books
  to a shelf, the projects first; the view scrolls down it.

  Pure layout, no three.js: metres, y up, spines to +z. The case is centred on x = 0, its front
  edge at z = FRONT, standing on the floor (y = 0) on short feet. A book's position is as in
  wall.ts: the bottom centre of a standing book, the foot of a leaning one, the tail of a flat one.
*/

/** The real books are bound a little fuller than the room's, so the spine titles read. */
export const FULLER = 1.65;

export const CASE = {
  side: 0.034,
  board: 0.03,
  clear: 0.272,
  depth: 0.25,
  feet: 0.05,
  /** clearance left and right of the widest row */
  margin: 0.035,
  gap: 0.007,
};
export const FRONT = CASE.depth / 2;

export type Row = { y: number; group: "projects" | "life" };
export type Layout = {
  books: Shelved[];
  /** inner width between the sides */
  inner: number;
  /** total height, floor to top */
  height: number;
  /** board bottoms, bottom to top */
  boards: number[];
  /** shelf surfaces (where the books stand), top to bottom */
  rows: Row[];
  narrow: boolean;
};

// the two thin volumes lying flat get a little more, so their titles match the rest
const fuller = (b: BookSpec): BookSpec => ({ ...b, t: b.t * (b.flat ? FULLER * 1.25 : FULLER) });

/** A run of books laid out from x = 0; `out` gets them with x relative to the run's start. */
function run(list: BookSpec[], y: number, out: Shelved[]) {
  const z = (b: BookSpec) => FRONT - 0.03 - b.d / 2;
  let x = 0;
  let pileAt = 0;
  let pileX = 0;
  for (const b of list) {
    if (b.flat) {
      if (!pileAt) {
        x += 0.02;
        pileAt = y;
        pileX = x;
      }
      out.push({ spec: b, x: pileX, y: pileAt, z: z(b), t: b.t, h: b.h, d: b.d, lean: 0, flat: true, yaw: 0.02 * (out.length % 2 ? 1 : -1) });
      pileAt += b.t + 0.0006;
      continue;
    }
    if (b.lean) {
      const th = (b.lean * Math.PI) / 180;
      const foot = x - CASE.gap - 0.0016 + b.h * Math.sin(th) + 0.001;
      out.push({ spec: b, x: foot, y, z: z(b), t: b.t, h: b.h, d: b.d, lean: th, flat: false, yaw: 0 });
      x = foot + b.t * Math.cos(th) + CASE.gap;
    } else {
      out.push({ spec: b, x: x + b.t / 2, y, z: z(b), t: b.t, h: b.h, d: b.d, lean: 0, flat: false, yaw: 0 });
      x += b.t + CASE.gap;
    }
  }
  if (pileAt) x += Math.max(...list.filter((b) => b.flat).map((b) => b.h));
  else x -= CASE.gap;
  return x;
}

function width(list: BookSpec[]) {
  return run(list, 0, []);
}

/** Split a group into shelves of at most `cap` metres; a leaning book stays with the one it leans on. */
function pack(list: BookSpec[], cap: number) {
  const units: BookSpec[][] = [];
  const flats = list.filter((b) => b.flat);
  for (const b of list) {
    if (b.flat) continue;
    if (b.lean && units.length) units[units.length - 1].push(b);
    else units.push([b]);
  }
  if (flats.length) units.push(flats);
  const rows: BookSpec[][] = [];
  for (const u of units) {
    const last = rows[rows.length - 1];
    if (last && width([...last, ...u]) <= cap) last.push(...u);
    else rows.push([...u]);
  }
  return rows;
}

export function layout(projectsIn: BookSpec[], lifeIn: BookSpec[], narrow: boolean): Layout {
  const projects = projectsIn.map(fuller), life = lifeIn.map(fuller);
  const cap = narrow ? 0.29 : Infinity;
  const groups = [
    ...pack(projects, cap).map((list) => ({ list, group: "projects" as const })),
    ...pack(life, cap).map((list) => ({ list, group: "life" as const })),
  ];
  const n = groups.length;
  const step = CASE.board + CASE.clear;
  const boards = Array.from({ length: n + 1 }, (_, k) => CASE.feet + k * step);
  const inner = Math.max(...groups.map((g) => width(g.list))) + (narrow ? 0.02 : CASE.margin) * 2;
  const books: Shelved[] = [];
  const rows: Row[] = [];
  groups.forEach((g, c) => {
    const y = boards[n - 1 - c] + CASE.board;
    rows.push({ y, group: g.group });
    const out: Shelved[] = [];
    const w = run(g.list, y, out);
    for (const b of out) books.push({ ...b, x: b.x - w / 2 });
  });
  return { books, inner, height: boards[n] + CASE.board, boards, rows, narrow };
}
