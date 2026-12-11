import type { BookSpec } from "./books";
import { rng, type RGB } from "./paint";

/*
  The library wall: five of the Poly Haven bookcases side by side, every shelf filled the way a
  real library fills (runs of plain old cloth books, a leaning one at the end of a run, a pile
  lying flat, a gap), with the books that do something set into the shelves at eye level.

  Pure layout, no three.js: positions in metres, the case model's own axes (y up, spines to +z).
  Case i stands centred on x = caseX(i). A book's position is the bottom centre of its footprint;
  a leaning book's position is the foot it rests on (it pivots on its bottom-left edge, like the
  room's companion volume); a flat book lies on its side, spine still to +z, `x` at its tail.
*/

export const CASE = {
  count: 5,
  pitch: 1.392,
  inner: 0.598,
  front: 0.29,
  /** shelf tops, bottom to top */
  tops: [0.108, 0.392, 0.672, 0.96, 1.277, 1.663],
  /** clear height above each shelf */
  clear: [0.24, 0.236, 0.244, 0.273, 0.342, 0.353],
  height: 2.063,
};
export const caseX = (i: number) => (i - (CASE.count - 1) / 2) * CASE.pitch;

export type Placed = { x: number; y: number; z: number; t: number; h: number; d: number; lean: number; flat: boolean; yaw: number };
export type Filler = Placed & { color: RGB; variant: number };
export type Shelved = Placed & { spec: BookSpec };
export type Prop = { kind: "lamp" | "bookend"; x: number; y: number; z: number; dir: 1 | -1 };

const CLOTHS: RGB[] = [
  [128, 44, 36], [104, 36, 32], [48, 82, 62], [40, 66, 54], [44, 58, 96], [36, 46, 74], [150, 108, 60],
  [178, 142, 86], [72, 56, 44], [48, 42, 38], [206, 188, 150], [128, 88, 54], [104, 58, 76], [70, 94, 110],
  [150, 70, 42], [92, 98, 58], [184, 162, 120], [86, 58, 40], [140, 30, 34], [30, 70, 72],
];

/** Where the interactive runs go: case, shelf, and the x (case-local) where the run starts. */
const RUNS = [
  { caseIdx: 2, shelf: 4, x0: -0.33, take: "p", from: 0, to: 6 },
  { caseIdx: 2, shelf: 3, x0: -0.12, take: "p", from: 6, to: 11 },
  { caseIdx: 3, shelf: 4, x0: -0.42, take: "l", from: 0, to: 9 },
] as const;

const LAMPS = [
  { caseIdx: 1, shelf: 3, x: 0.38 },
  { caseIdx: 3, shelf: 5, x: -0.3 },
  { caseIdx: 0, shelf: 4, x: -0.1 },
  { caseIdx: 4, shelf: 3, x: 0.25 },
  { caseIdx: 2, shelf: 5, x: 0.36 },
];

export type Wall = { fillers: Filler[]; books: Shelved[]; props: Prop[] };

export function buildWall(projects: BookSpec[], life: BookSpec[]): Wall {
  const fillers: Filler[] = [];
  const books: Shelved[] = [];
  const props: Prop[] = [];
  const r = rng(20261209);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];

  for (let c = 0; c < CASE.count; c++) {
    const cx = caseX(c);
    for (let s = 0; s < CASE.tops.length; s++) {
      const y = CASE.tops[s];
      const clear = CASE.clear[s];
      // reserved spans on this shelf: [x0, x1] case-local
      const spans: [number, number][] = [];
      for (const run of RUNS.filter((q) => q.caseIdx === c && q.shelf === s)) {
        const list = (run.take === "p" ? projects : life).slice(run.from, run.to);
        let x = run.x0;
        props.push({ kind: "bookend", x: cx + x - 0.004, y, z: CASE.front - 0.12, dir: -1 });
        x += 0.002;
        let pileAt = 0;
        for (const b of list) {
          const z = CASE.front - 0.03 - b.d / 2 + (r() - 0.5) * 0.008;
          if (b.flat) {
            // lies on the pile beside the last standing book
            if (!pileAt) {
              x += 0.02;
              pileAt = y;
            }
            books.push({ spec: b, x: cx + x, y: pileAt, z, t: b.t, h: b.h, d: b.d, lean: 0, flat: true, yaw: (r() - 0.5) * 0.08 });
            pileAt += b.t + 0.0006;
            continue;
          }
          if (b.lean) {
            const th = (b.lean * Math.PI) / 180;
            const foot = x - 0.0016 + b.h * Math.sin(th) + 0.001;
            books.push({ spec: b, x: cx + foot, y, z, t: b.t, h: b.h, d: b.d, lean: th, flat: false, yaw: 0 });
            x = foot + b.t * Math.cos(th) + 0.004;
          } else {
            books.push({ spec: b, x: cx + x + b.t / 2, y, z, t: b.t, h: b.h, d: b.d, lean: 0, flat: false, yaw: 0 });
            x += b.t + 0.0018;
          }
        }
        if (pileAt) x += Math.max(...list.filter((b) => b.flat).map((b) => b.h)) + 0.01;
        props.push({ kind: "bookend", x: cx + x + 0.004, y, z: CASE.front - 0.12, dir: 1 });
        spans.push([run.x0 - 0.03, x + 0.03]);
      }
      for (const L of LAMPS.filter((q) => q.caseIdx === c && q.shelf === s)) {
        props.push({ kind: "lamp", x: cx + L.x, y, z: 0.02, dir: 1 });
        spans.push([L.x - 0.11, L.x + 0.11]);
      }
      // fill the rest of the shelf, left to right, around the reserved spans
      spans.sort((a, b) => a[0] - b[0]);
      let x = -CASE.inner;
      const segs: [number, number][] = [];
      for (const [a, b] of spans) {
        if (a > x) segs.push([x, a]);
        x = Math.max(x, b);
      }
      if (x < CASE.inner) segs.push([x, CASE.inner]);
      const sparse = s === 5 ? 0.45 : s === 0 ? 0.05 : 0.18;
      for (const [a, b] of segs) fill(a, b);

      function fill(a: number, b: number) {
        let x = a + 0.004;
        const maxH = Math.min(clear - 0.018, 0.3);
        while (x < b - 0.03) {
          const roll = r();
          if (roll < sparse) {
            x += 0.06 + r() * 0.16; // a gap
            continue;
          }
          if (roll < sparse + 0.1 && b - x > 0.24) {
            // a pile lying flat
            let py = y;
            const n = 2 + Math.floor(r() * 4);
            const len = 0.17 + r() * Math.min(0.08, maxH - 0.17);
            for (let k = 0; k < n; k++) {
              const t = 0.02 + r() * 0.03;
              const h = len - r() * 0.03;
              const d = 0.13 + r() * 0.05;
              fillers.push({ x: cx + x + (r() - 0.5) * 0.01, y: py, z: CASE.front - 0.03 - d / 2, t, h, d, lean: 0, flat: true, yaw: (r() - 0.5) * 0.1, color: tone(pick(CLOTHS)), variant: Math.floor(r() * 6) });
              py += t + 0.0005;
              if (py > y + clear - 0.04) break;
            }
            x += len + 0.02;
            continue;
          }
          // a run of books, roughly one series
          const series = r() < 0.22 ? tone(pick(CLOTHS)) : null;
          const seriesV = Math.floor(r() * 6);
          const n = 3 + Math.floor(r() * (series ? 7 : 12));
          const baseH = 0.17 + r() * (maxH - 0.17);
          for (let k = 0; k < n; k++) {
            const t = series ? 0.028 + r() * 0.008 : 0.018 + r() * 0.035;
            const h = Math.min(maxH, series ? baseH : 0.16 + r() * (maxH - 0.16));
            const d = Math.min(0.22, h * (0.62 + r() * 0.12));
            if (x + t > b - 0.004) break;
            const last = k === n - 1 || x + t + 0.05 > b;
            const color = series ? jitter(series, 0.06) : tone(pick(CLOTHS));
            const variant = series ? seriesV : Math.floor(r() * 6);
            const z = CASE.front - 0.03 - d / 2 + (r() - 0.5) * 0.012;
            if (last && r() < 0.3 && x + h * 0.25 < b) {
              const th = (6 + r() * 10) * (Math.PI / 180);
              const foot = x + h * Math.sin(th);
              if (foot + t < b) {
                fillers.push({ x: cx + foot, y, z, t, h, d, lean: th, flat: false, yaw: 0, color, variant });
                x = foot + t + 0.004;
                break;
              }
            }
            fillers.push({ x: cx + x + t / 2, y, z, t, h, d, lean: 0, flat: false, yaw: 0, color, variant });
            x += t + 0.0012 + r() * 0.002;
          }
          x += 0.01 + r() * 0.05;
        }
      }
    }
  }
  return { fillers, books, props };

  function tone(c: RGB): RGB {
    return jitter(c, 0.12);
  }
  function jitter(c: RGB, k: number): RGB {
    const f = 1 + (r() - 0.5) * 2 * k;
    return [c[0] * f, c[1] * f, c[2] * f];
  }
}

/* ─── Staged versions (/library?v=a, ?v=b): the real books lit, the rest quiet ─────────── */

export type Variant = "a" | "b";
/** A brass plate on a shelf's front edge, naming the run above it. */
export type Plate = { text: string; x: number; y: number; z: number };
/** A pool of warm light thrown down onto a run of books. */
export type Pool = { x: number; y: number; w: number; from?: [number, number, number] };
/** Set dressing from the v2 models: a picture light, sconces, a bust (scale s). */
export type Dressing = { kind: "pictureLight" | "sconce" | "bust"; x: number; y: number; z: number; s: number };
export type Staged = Wall & {
  cases: number[];
  dressing: Dressing[];
  plates: Plate[];
  pools: Pool[];
  /** what the camera may see: the cases' outer edges, and the camera height range */
  bounds: { x0: number; x1: number; y0: number; y1: number; d0: number; d1: number };
};

/** The cases' outer posts reach about this far past the inner width. */
const POST = 0.06;

/** Grey a cloth most of the way and take it down: a filler that stays out of the way. */
function quiet(c: RGB, k = 0.5): RGB {
  const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  return [(c[0] + (l - c[0]) * 0.7) * k, (c[1] + (l - c[1]) * 0.7) * k, (c[2] + (l - c[2]) * 0.7) * k];
}

/** A run of real books, spaced out, between two bookends; centred on `mid` (world x). */
function shelveRun(list: BookSpec[], mid: number, y: number, gap: number, r: () => number, books: Shelved[], props: Prop[]) {
  // first pass at x = 0 to learn the run's width, then shift it to centre on `mid`
  const out: Shelved[] = [];
  let x = 0.012;
  let pileAt = 0;
  for (const b of list) {
    const z = CASE.front - 0.03 - b.d / 2 + (r() - 0.5) * 0.006;
    if (b.flat) {
      if (!pileAt) {
        x += 0.03;
        pileAt = y;
      }
      out.push({ spec: b, x, y: pileAt, z, t: b.t, h: b.h, d: b.d, lean: 0, flat: true, yaw: (r() - 0.5) * 0.08 });
      pileAt += b.t + 0.0006;
      continue;
    }
    if (b.lean) {
      const th = (b.lean * Math.PI) / 180;
      const foot = x - gap - 0.0016 + b.h * Math.sin(th) + 0.001;
      out.push({ spec: b, x: foot, y, z, t: b.t, h: b.h, d: b.d, lean: th, flat: false, yaw: 0 });
      x = foot + b.t * Math.cos(th) + gap;
    } else {
      out.push({ spec: b, x: x + b.t / 2, y, z, t: b.t, h: b.h, d: b.d, lean: 0, flat: false, yaw: 0 });
      x += b.t + gap;
    }
  }
  if (pileAt) x += Math.max(...list.filter((b) => b.flat).map((b) => b.h)) + 0.012;
  const w = x + 0.012;
  const dx = mid - w / 2;
  for (const b of out) books.push({ ...b, x: b.x + dx });
  props.push({ kind: "bookend", x: dx - 0.004, y, z: CASE.front - 0.12, dir: -1 });
  props.push({ kind: "bookend", x: dx + w + 0.004, y, z: CASE.front - 0.12, dir: 1 });
  return { x0: dx, x1: dx + w };
}

/** A few plain books lying flat, greyed and dim. */
function pile(x: number, y: number, n: number, r: () => number, out: Filler[], maxLen = 0.24) {
  let py = y;
  const len = 0.17 + r() * (maxLen - 0.17);
  for (let k = 0; k < n; k++) {
    const t = 0.022 + r() * 0.026;
    const d = 0.13 + r() * 0.05;
    out.push({ x: x + (r() - 0.5) * 0.012, y: py, z: CASE.front - 0.03 - d / 2, t, h: len - r() * 0.03, d, lean: 0, flat: true, yaw: (r() - 0.5) * 0.1, color: quiet(CLOTHS[Math.floor(r() * CLOTHS.length)]), variant: Math.floor(r() * 6) });
    py += t + 0.0005;
  }
  return len;
}

/** A short standing run of plain books, greyed and dim, maybe leaning at the end. */
function plainRun(x: number, y: number, n: number, maxH: number, r: () => number, out: Filler[]) {
  const baseH = 0.17 + r() * (maxH - 0.17);
  for (let k = 0; k < n; k++) {
    const t = 0.022 + r() * 0.03;
    const h = Math.min(maxH, baseH + (r() - 0.5) * 0.04);
    const d = Math.min(0.22, h * (0.62 + r() * 0.12));
    const z = CASE.front - 0.03 - d / 2 + (r() - 0.5) * 0.01;
    const color = quiet(CLOTHS[Math.floor(r() * CLOTHS.length)]);
    const variant = Math.floor(r() * 6);
    if (k === n - 1 && r() < 0.45) {
      const th = (8 + r() * 10) * (Math.PI / 180);
      out.push({ x: x + h * Math.sin(th), y, z, t, h, d, lean: th, flat: false, yaw: 0, color, variant });
      return x + h * Math.sin(th) + t;
    }
    out.push({ x: x + t / 2, y, z, t, h, d, lean: 0, flat: false, yaw: 0, color, variant });
    x += t + 0.0015;
  }
  return x;
}

export function buildStaged(v: Variant, projectsIn: BookSpec[], lifeIn: BookSpec[]): Staged {
  // the real books are bound a little fuller than the room's, so their spine titles read from a step back
  const fuller = (b: BookSpec): BookSpec => (b.flat ? b : { ...b, t: b.t * 1.65 });
  const projects = projectsIn.map(fuller), life = lifeIn.map(fuller);
  const fillers: Filler[] = [];
  const books: Shelved[] = [];
  const props: Prop[] = [];
  const plates: Plate[] = [];
  const pools: Pool[] = [];
  const r = rng(v === "a" ? 20261211 : 20261212);
  const plateY = (s: number) => CASE.tops[s] - 0.024;
  const plateZ = CASE.front + 0.012;

  if (v === "a") {
    // one case; the projects on the upper of the two eye-level shelves, the life books below
    const P = 5, L = 4;
    const pr = shelveRun(projects, 0, CASE.tops[P], 0.011, r, books, props);
    const lr = shelveRun(life, -0.12, CASE.tops[L], 0.014, r, books, props);
    const dressing: Dressing[] = [
      // a long brass picture light on the case's top rail, thrown down over the two shelves
      { kind: "pictureLight", x: 0, y: CASE.height + 0.05, z: 0.345, s: 1.6 },
    ];
    plates.push({ text: "Projects", x: (pr.x0 + pr.x1) / 2, y: plateY(P), z: plateZ });
    plates.push({ text: "Beyond the lab", x: (lr.x0 + lr.x1) / 2, y: plateY(L), z: plateZ });
    // the picture light's own throw: from the brass shade, steeply down across both shelves
    pools.push({ x: 0, y: (CASE.tops[L] + CASE.tops[P] + 0.3) / 2, w: 1.3, from: [0, CASE.height + 0.05 + 0.095 * 1.6, 0.345 + 0.175 * 1.6] });
    // the shelves below hold a handful of plain books lying flat, in the dark
    pile(-0.5, CASE.tops[3], 3, r, fillers);
    pile(0.28, CASE.tops[2], 2, r, fillers);
    pile(-0.2, CASE.tops[0], 4, r, fillers, 0.2);
    const half = CASE.inner + POST;
    return { fillers, books, props, plates, pools, dressing, cases: [2], bounds: { x0: -half, x1: half, y0: 1.1, y1: 2.05, d0: 0.75, d1: 1.7 } };
  }

  // b: the wall of five, mostly bare wood; the two runs side by side at eye level
  const S = 4;
  const pr = shelveRun(projects, caseX(2), CASE.tops[S], 0.012, r, books, props);
  const lr = shelveRun(life, caseX(3) - 0.08, CASE.tops[S], 0.014, r, books, props);
  // sconces on the posts between the cases, above the eye-level shelf
  const dressing: Dressing[] = [0, 1, 2, 3].map((i) => ({ kind: "sconce" as const, x: caseX(i) + CASE.pitch / 2, y: 1.64, z: 0.291, s: 0.8 }));
  plates.push({ text: "Projects", x: (pr.x0 + pr.x1) / 2, y: plateY(S), z: plateZ });
  plates.push({ text: "Beyond the lab", x: (lr.x0 + lr.x1) / 2, y: plateY(S), z: plateZ });
  pools.push({ x: (pr.x0 + pr.x1) / 2, y: CASE.tops[S] + 0.12, w: pr.x1 - pr.x0 + 0.2 });
  pools.push({ x: (lr.x0 + lr.x1) / 2, y: CASE.tops[S] + 0.12, w: lr.x1 - lr.x0 + 0.2 });
  for (let c = 0; c < CASE.count; c++) {
    for (let s = 0; s < CASE.tops.length; s++) {
      if (s === S && (c === 2 || c === 3)) continue;
      const y = CASE.tops[s];
      const maxH = Math.min(CASE.clear[s] - 0.02, 0.3);
      const roll = r();
      if (roll < 0.42) continue; // a bare shelf
      const cx = caseX(c);
      if (roll < 0.62) {
        pile(cx + (r() < 0.5 ? -0.5 : 0.22) + r() * 0.06, y, 2 + Math.floor(r() * 3), r, fillers);
        continue;
      }
      const n = 3 + Math.floor(r() * 5);
      const x = cx - CASE.inner + 0.03 + r() * (CASE.inner * 2 - 0.36);
      plainRun(x, y, n, maxH, r, fillers);
    }
  }
  const x0 = caseX(0) - CASE.inner - POST, x1 = caseX(CASE.count - 1) + CASE.inner + POST;
  return { fillers, books, props, plates, pools, dressing, cases: [0, 1, 2, 3, 4], bounds: { x0, x1, y0: 0.6, y1: 1.85, d0: 0.75, d1: 2.4 } };
}
