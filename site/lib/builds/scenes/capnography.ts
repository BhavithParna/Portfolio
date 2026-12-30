import type { Grid, Scene, Tone } from "../ascii";

/* A pair of lungs breathing, and the capnogram of the same breaths underneath: flat while they fill, a steep
   rise and a plateau while they empty. Now and then a breath is obstructed: its CO2 climbs in a slope
   instead of a plateau, and the lungs empty slowly and not all the way. Illustrative, not recorded data. */

const T = 4.6; // seconds per breath: 13 a minute
const W = 16; // columns per breath
const PER_SWEEP = 3;
const EVERY = 7; // breaths from one obstructed breath to the next
const FIRST = 4;
const COLS = 56; // the width of the picture, as in ascii.ts
const X0 = 4;
const AHEAD = 3; // columns cleared ahead of the pen
const TOP = 16,
  HEIGHT = 4;

/* One breath, 0..1: the lungs fill, then empty. The first gas out is from the airway and holds no CO2. */
const FULL = 0.36;
const RISE = 0.4;

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (v: number) => {
  const k = clamp(v);
  return k * k * (3 - 2 * k);
};

/** CO2 at the mouth, 0..1. The sharp fall is the start of the next breath in. */
function co2(blocked: boolean, u: number): number {
  if (u < RISE) return 0;
  const x = (u - RISE) / (1 - RISE);
  if (blocked) return 0.98 * Math.pow(x, 0.75);
  return 0.86 * (1 - Math.exp(-(u - RISE) / 0.022)) + 0.09 * x;
}

const LEFTOVER = 0.45; // air still in the lungs after an obstructed breath
/** How full the lungs are, 0..1. */
function volume(blocked: boolean, before: boolean, u: number): number {
  const from = before ? LEFTOVER : 0;
  if (u < FULL) return from + (1 - from) * smooth(u / FULL);
  const x = (u - FULL) / (1 - FULL);
  return blocked ? 1 - (1 - LEFTOVER) * smooth(x) : 1 - smooth(Math.pow(x, 0.75) * 1.1);
}

/* ─── The lungs, empty. One unit is a cell across and half a cell down, so units are square. x is from the
   middle of the windpipe, y from the top of the picture. The right lung is on the left, as a doctor sees it. ─── */
type Shape = number[][];
const CX = 27.5;
const RIGHT: Shape = [
  [-6.4, 6],
  [-9.4, 7.8],
  [-12, 12],
  [-13.8, 17.5],
  [-14.9, 22.6],
  [-14.2, 26.8],
  [-11, 26.4],
  [-7, 25],
  [-3, 24.6],
  [-1.9, 21],
  [-2.6, 17],
  [-3.2, 11],
  [-4, 7.4],
];
const LEFT: Shape = [
  [6.4, 6],
  [9.4, 7.8],
  [12, 12],
  [13.8, 17.5],
  [14.9, 22.6],
  [14.2, 26.8],
  [11, 26.4],
  [7.4, 25.2],
  [4.2, 24.6],
  [4.8, 22],
  [3.8, 19.4],
  [2.8, 17],
  [3.2, 11],
  [4, 7.4],
];
/** The airways inside the lungs, as dark lines: x, y, x, y, half width. */
const BRANCHES = [
  [-4, 15, -8, 17, 0.85],
  [-8, 17, -9.4, 12, 0.5],
  [-8, 17, -10.4, 22, 0.5],
  [4, 15, 8, 17, 0.85],
  [8, 17, 9.4, 12, 0.5],
  [8, 17, 10.4, 22, 0.5],
];
/** Outside them: windpipe and the two main airways, which do not move. */
const PIPES = [
  [0, 3, 0, 11.6, 1.5],
  [0, 11.6, -4, 14.6, 1.1],
  [0, 11.6, 4, 14.6, 1.1],
];
const CLEAR = 1; // dark margin round the pipes

/** A closed curve through the points, as a polygon. */
function curve(pts: Shape): Shape {
  const n = pts.length,
    out: Shape = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [pts[(i + n - 1) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]];
    for (let q = 0; q < 6; q++) {
      const u = q / 6;
      out.push(
        [0, 1].map(
          (k) =>
            0.5 *
            (2 * b[k] +
              (c[k] - a[k]) * u +
              (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u +
              (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u),
        ),
      );
    }
  }
  return out;
}
function inside(s: Shape, x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = s.length - 1; i < s.length; j = i++) {
    const [ax, ay] = s[i],
      [bx, by] = s[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}
/** Distance from a stroke's edge; negative inside it. */
function reach([ax, ay, bx, by, r]: number[], x: number, y: number): number {
  const dx = bx - ax,
    dy = by - ay;
  const k = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
  return Math.hypot(x - ax - dx * k, y - ay - dy * k) - r;
}

/** The empty lungs once, at four samples to the unit, so a fuller pair is only a lookup. */
const S = 4,
  LX = -18,
  NX = 36 * S,
  NY = 32 * S;
let bitmap: Uint8Array | null = null;
function lungs(): Uint8Array {
  if (bitmap) return bitmap;
  const m = new Uint8Array(NX * NY),
    right = curve(RIGHT),
    left = curve(LEFT);
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const x = LX + (i + 0.5) / S,
        y = (j + 0.5) / S;
      if (inside(x < 0 ? right : left, x, y) && !BRANCHES.some((b) => reach(b, x, y) < 0)) m[j * NX + i] = 1;
    }
  return (bitmap = m);
}

/** The pipes once, at the picture's own four pixels to a cell: 1 on them, 2 in the margin round them. */
let pipes: Uint8Array | null = null;
function airway(): Uint8Array {
  if (pipes) return pipes;
  const m = new Uint8Array(COLS * TOP * 4);
  for (let n = 0; n < m.length; n++) {
    const cell = n >> 2,
      x = (cell % COLS) + 0.25 + (n & 1) * 0.5 - CX,
      y = Math.floor(cell / COLS) * 2 + 0.5 + ((n >> 1) & 1);
    const edge = Math.min(...PIPES.map((p) => reach(p, x, y)));
    m[n] = edge < 0 && y > 4 ? 1 : edge < CLEAR ? 2 : 0;
  }
  return (pipes = m);
}

const QUADS = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█";
function drawLungs(g: Grid, full: number): void {
  const m = lungs(),
    pipe = airway();
  // they widen, and drop at the base; the tops and the roots stay where they are
  const wide = 1 + 0.12 * full,
    tall = 1 + 0.13 * full;
  for (let r = 0; r < TOP; r++)
    for (let c = 0; c < COLS; c++) {
      let bits = 0;
      for (let q = 0; q < 4; q++) {
        const x = c + 0.25 + (q & 1) * 0.5 - CX,
          y = r * 2 + 0.5 + (q >> 1);
        const at = pipe[(r * COLS + c) * 4 + q];
        let on = at === 1;
        if (!at) {
          const side = x < 0 ? -3 : 3;
          const i = Math.floor((side + (x - side) / wide - LX) * S),
            j = Math.floor((8 + (y - 8) / tall) * S);
          on = i >= 0 && j >= 0 && i < NX && j < NY && m[j * NX + i] === 1;
        }
        if (on) bits |= 1 << q;
      }
      if (bits) g.put(c, r, QUADS[bits]);
    }
  // the CO2 sensor on the windpipe
  g.text(25, 3, "█████", "accent");
}

// Five heights inside one character cell, top to bottom.
const LEVEL = ["⎺", "⎻", "─", "⎼", "⎽"];

/** One column of the trace; joins to the previous column's height with a riser. */
function plot(g: Grid, x: number, y: number, prev: number, tone: Tone): void {
  const f = TOP + (1 - clamp(y)) * (HEIGHT - 0.01),
    p = TOP + (1 - clamp(prev)) * (HEIGHT - 0.01);
  const r = Math.floor(f),
    pr = Math.floor(p);
  if (Math.abs(r - pr) > 1) {
    const up = r < pr;
    for (let k = Math.min(r, pr) + 1; k < Math.max(r, pr); k++) g.put(x, k, "│", tone);
    g.put(x, pr, up ? "╯" : "╮", tone);
    g.put(x, r, up ? "╭" : "╰", tone);
  } else if (Math.abs(f - p) > 0.42) {
    g.put(x, r, f < p ? "/" : "\\", tone);
  } else {
    g.put(x, r, LEVEL[Math.min(4, Math.floor((f - r) * 5))], tone);
  }
}

export const scene: Scene = {
  alt: "A pair of lungs slowly breathing, with a sensor on the windpipe. Underneath, a line traces the carbon dioxide in each breath: flat as the lungs fill, a plateau as they empty. An obstructed breath is drawn in colour.",
  still: 12.2,
  create() {
    const pressed = new Set<number>();
    const blocked = (i: number) => i >= 0 && (i % EVERY === FIRST || pressed.has(i));

    return {
      draw(g, t) {
        const now = Math.floor(t / T),
          u = t / T - now;
        drawLungs(g, volume(blocked(now), blocked(now - 1), u));

        const slot = now % PER_SWEEP;
        const pen = (slot + u) * W;
        for (let x = 0; x < PER_SWEEP * W; x++) {
          if (x > pen && x < pen + AHEAD) continue;
          const c = x % W;
          const i = now - slot + Math.floor(x / W) - (x > pen ? PER_SWEEP : 0);
          // the first column is the fall from the breath before
          const from = c ? i : i - 1;
          plot(
            g,
            X0 + x,
            co2(blocked(i), c / W),
            co2(blocked(from), ((c || W) - 1) / W),
            blocked(from) ? "accent" : "ink",
          );
        }
      },
      /** This breath is obstructed if it has not been let out yet, else the next one. */
      press(_x, _y, t) {
        const now = Math.floor(t / T);
        pressed.forEach((k) => {
          if (k < now - 8) pressed.delete(k);
        });
        pressed.add(t / T - now < FULL ? now : now + 1);
      },
    };
  },
};
