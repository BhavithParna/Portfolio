/* A camera unit rolls along a cable over three trees, and stops above each. A tree takes its colour while
   the unit reads it. A press fells one: the unit comes over and turns red, and later a new tree grows from
   the stump. Notes: docs/reviews/builds-research-b.md. */
import type { Grid, Scene, SceneInstance, Tone } from "../ascii";

/** age 0..1; felled = seconds since the cut, 0 while standing; read 0..1, how much of it has its colour. */
type Tree = { x: number; age: number; felled: number; read: number; dir: number };

/* Units are one cell wide and half a cell high, so they are square. */
const GROUND = 38;
const CABLE = 3; // row
const FROM = 3,
  TO = 52;
const MIN = 9,
  MAX = 46;
const ROUTE = [0, 1, 2, 1];
const STAY = 2.4; // seconds above each tree
const ALERT_FOR = 1.6;
const GONE = 5; // seconds from the cut to a new tree

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (v: number) => {
  const k = clamp(v);
  return k * k * (3 - 2 * k);
};

const QUAD = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█";
/** Solid shapes: `at` gives the density at a point, or 0 outside. Four samples to a cell. */
function mass(
  g: Grid,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  tone: Tone,
  at: (x: number, y: number) => number,
): void {
  for (let r = Math.max(0, y0); r <= Math.min(21, y1); r++)
    for (let c = Math.max(0, x0); c <= Math.min(55, x1); c++) {
      let bits = 0,
        k = 0;
      for (let q = 0; q < 4; q++) {
        const v = at(c + 0.25 + (q & 1) * 0.5, r * 2 + 0.5 + (q >> 1));
        if (v > 0) {
          bits |= 1 << q;
          k = Math.max(k, v);
        }
      }
      if (!bits) continue;
      // only the lit side has a solid edge; on the shaded side single corners are left off
      if (k > 0.8 || (k > 0.55 && bits < 15 && tone !== "dim")) g.put(c, r, QUAD[bits], tone);
      else if (bits & (bits - 1)) g.put(c, r, k > 0.55 ? "▓" : k > 0.3 ? "▒" : "░", tone);
    }
}

/* A grown crown: circles [x, height, radius] around the trunk. */
const CROWN = [
  [-2.6, 8.6, 3.1],
  [2.7, 8.9, 3],
  [0, 12.6, 3.6],
  [0.2, 9, 3.2],
];

function treeAt(x: number, h: number, age: number): number {
  const s = 0.34 + 0.66 * age;
  if (h >= 0 && h < 7 * s && Math.abs(x) < 0.5) return 1;
  for (const [cx, cy, r] of CROWN) {
    if (Math.hypot(x - cx * s, h - cy * s) < r * s) return clamp(0.62 + (h / s - 10) * 0.075 - (x / s) * 0.09, 0.1, 1);
  }
  return 0;
}

function create(): SceneInstance {
  let started = false;
  let ux = 12,
    uv = 0;
  let stop = 0,
    stay = 0;
  let call = -1,
    over = 0;
  const trees: Tree[] = [
    { x: 11, age: 1, felled: 0, read: 0, dir: 1 },
    { x: 27, age: 0.7, felled: 0, read: 0, dir: 1 },
    { x: 43, age: 1, felled: 0, read: 0, dir: -1 },
  ];

  const step = (dt: number, px: number | null) => {
    let target = trees[ROUTE[stop]].x;
    if (call >= 0) target = trees[call].x;
    else if (px !== null) target = clamp(px, MIN, MAX);
    else if (Math.abs(ux - target) < 0.6) {
      stay += dt;
      if (stay > STAY) {
        stay = 0;
        stop = (stop + 1) % ROUTE.length;
      }
    }
    const top = call >= 0 ? 14 : 7;
    uv += (clamp((target - ux) * 2, -top, top) - uv) * Math.min(1, dt * 4);
    ux = clamp(ux + uv * dt, MIN, MAX);

    if (call >= 0 && Math.abs(ux - trees[call].x) < 1.5) {
      over += dt;
      if (over > ALERT_FOR) call = -1;
    }
    for (const p of trees) {
      if (p.felled > 0) {
        p.felled += dt;
        if (p.felled > GONE) {
          p.felled = 0;
          p.age = 0.02;
        }
        continue;
      }
      p.age = Math.min(1, p.age + dt * 0.08);
      p.read = clamp(p.read + (Math.abs(p.x - ux) < 4 ? dt : -dt) / 0.9);
    }
  };

  const drawTree = (g: Grid, p: Tree) => {
    if (p.felled > 0) {
      const f = p.felled;
      const a = (Math.PI / 2) * 0.97 * Math.pow(clamp(f / 0.9), 2.4) * p.dir;
      const cos = Math.cos(a),
        sin = Math.sin(a);
      // the crown goes first, then the log
      const crown = 1 - smooth((f - 2) / 1.4),
        log = f < GONE - 0.6;
      mass(g, p.x - 18, p.x + 18, 8, 18, "dim", (x, y) => {
        const dx = x - p.x - 0.5,
          h = GROUND - y;
        if (h < 2 && Math.abs(dx) < 1) return log ? 1 : 0;
        const qx = dx - p.dir * 1.6 * Math.abs(sin),
          qh = h - 2 + Math.abs(sin);
        const v = treeAt(qx * cos - qh * sin, qh * cos + qx * sin, p.age);
        if (Math.abs(qx * cos - qh * sin) < 0.5 && v > 0 && qh * cos + qx * sin < 7.5) return log ? 1 : 0;
        return v * crown > 0.12 ? v * crown : 0;
      });
      return;
    }
    const at = (x: number, y: number) => treeAt(x - p.x - 0.5, GROUND - y, p.age);
    mass(g, p.x - 7, p.x + 7, 9, 18, "dim", (x, y) => at(x, y) * 0.55);
    // the colour opens out from the trunk
    const half = Math.round(smooth(p.read) * 7);
    if (half) mass(g, p.x - half, p.x + half, 9, 18, "good", at);
  };

  return {
    draw(g, t, dt, input) {
      if (!started) {
        started = true;
        const n = Math.min(1800, Math.floor(t * 30));
        for (let i = 0; i < n; i++) step(1 / 30, null);
      } else if (dt > 0) step(Math.min(dt, 0.1), input.pointer ? input.pointer.x : null);

      const alarm = call >= 0 && over > 0;
      const ox = Math.round(ux); // whole cells, so the wheels never leave a gap in the cable
      for (let x = FROM; x <= TO; x++) g.put(x, CABLE, "─", "dim");

      // a fallen tree lies behind the ones still standing
      trees.forEach((p) => {
        if (p.felled) drawTree(g, p);
      });
      trees.forEach((p) => {
        if (!p.felled) drawTree(g, p);
      });

      // The unit: two wheels on the cable, a box, a lens under it.
      const from = ox - 7,
        to = ox + 7,
        top = CABLE * 2 + 3,
        lens = CABLE + 5;
      mass(g, from, to, 1, lens - 1, alarm ? "alert" : "ink", (x, y) => {
        const dx = Math.abs(x - ox - 0.5),
          dy = y - top;
        if (dy > 0 && dy < 5) return dx < (dy < 1 ? 5 : 5.5) ? 1 : 0;
        if (dy > 5) return dx < 2.5 ? 1 : 0;
        return Math.abs(dx - 3) < (dy > -2 ? 0.5 : dy > -4 ? 1.5 : 0) ? 1 : 0;
      });
      mass(g, from, to, lens, lens, alarm ? "alert" : "accent", (x) => (Math.abs(x - ox - 0.5) < 1.5 ? 1 : 0));
    },
    press(x) {
      if (call >= 0) return;
      let best = -1;
      trees.forEach((p, i) => {
        if (p.felled || p.age < 0.3) return;
        if (best < 0 || Math.abs(p.x - x) < Math.abs(trees[best].x - x)) best = i;
      });
      if (best < 0) return;
      trees[best].felled = 0.001;
      trees[best].read = 0;
      call = best;
      over = 0;
    },
  };
}

export const scene: Scene = {
  alt: "A camera unit rolls along a cable over three trees. Each tree takes its colour while the unit is above it; when one is felled the unit comes over and turns red.",
  still: 5.5,
  create,
};
