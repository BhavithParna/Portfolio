import type { Grid, Input, Scene, Tone } from "../ascii";

/* A helmet, seen from the side, and the line of its accelerometer underneath. A crash is one spike in the
   line; the sensor on the shell turns red. Shapes: docs/reviews/builds-research-c.md. */

const RIDE = 9;
const DOWN = 6; // crash to riding again
const ALERT_FOR = 2.4;
const HALT = 8; // the trace stops this many columns after the crash
const STEP = 1 / 30;
const COL = 0.13; // seconds per column of trace

/* Units are one cell wide and half a cell high, so they are square. The helmet looks right. */
const CX = 27,
  CY = 17,
  SCALE = 0.82;
const NECK_END = 17; // first row under the neck
const TOP = 15,
  HEIGHT = 5,
  REST = 0.14;
const FROM = 4,
  TO = 51; // columns of the trace

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

type Shape = number[][];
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

/* AIR is outside the helmet; GAP is a groove and VISOR the dark glass, which nothing behind may fill. */
const AIR = 0,
  NECK = 1,
  SHELL = 2,
  SHADE = 3,
  GLASS = 4,
  CHIP = 5,
  GAP = 6,
  VISOR = 7;

const SHELL_SHAPE = curve([
  [14.4, -7],
  [10.8, -12],
  [5.2, -15.3],
  [-1.4, -16.2],
  [-8.4, -14.4],
  [-13.8, -9.4],
  [-16.4, -2],
  [-15.9, 5],
  [-13.4, 10.6],
  [-9.4, 13.8],
  [-2, 14.8],
  [6, 15.6],
  [13, 15.8],
  [17.4, 13.4],
  [18.6, 9],
  [17.9, 4],
  [16.7, -1.6],
]);
const VISOR_SHAPE: Shape = [
  [22, -6.4],
  [6, -6.4],
  [3, -5.4],
  [1.2, -3.2],
  [1, -0.6],
  [2.2, 1.8],
  [5, 3.6],
  [12, 5],
  [22, 5.6],
];

/* The sensor turns with the helmet but stays square to the grid: centre, half width, half height, and
   the clear margin around it. */
const FITTED = { x: -8, y: 4, w: 2.5, h: 2, m: 1 };

/** The helmet once, at four samples to the unit, so a tilted copy is only a lookup. */
const S = 4,
  LX = -20,
  LY = -18,
  NX = 48 * S,
  NY = 38 * S;
let bitmap: Uint8Array | null = null;
function head(): Uint8Array {
  if (bitmap) return bitmap;
  const m = new Uint8Array(NX * NY);
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const x = LX + (i + 0.5) / S,
        y = LY + (j + 0.5) / S;
      let p = AIR;
      if (inside(SHELL_SHAPE, x, y)) {
        // one band of shade round the back and under, for the roundness
        p = Math.hypot(x - 3.4, y + 4.4) > 18.6 && x < -4 ? SHADE : SHELL;
        // the glass is dark, held by a thin front edge
        if (inside(VISOR_SHAPE, x, y)) p = inside(SHELL_SHAPE, x + 1.2, y) ? VISOR : GLASS;
      }
      m[j * NX + i] = p;
    }
  return (bitmap = m);
}

const QUAD = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█";
const LEVEL = ["⎺", "⎻", "─", "⎼", "⎽"];

/** One column of the trace, joined to the height before it. */
function plot(g: Grid, x: number, v: number, prev: number, tone: Tone): void {
  const f = TOP + (1 - clamp(v)) * (HEIGHT - 0.01),
    p = TOP + (1 - clamp(prev)) * (HEIGHT - 0.01);
  const r = Math.floor(f),
    pr = Math.floor(p);
  if (Math.abs(r - pr) > 1) {
    const up = r < pr;
    for (let k = Math.min(r, pr) + 1; k < Math.max(r, pr); k++) g.put(x, k, "│", tone);
    g.put(x, pr, up ? "╯" : "╮", tone);
    g.put(x, r, up ? "╭" : "╰", tone);
  } else if (Math.abs(f - p) > 0.42) g.put(x, r, f < p ? "/" : "\\", tone);
  else g.put(x, r, LEVEL[Math.min(4, Math.floor((f - r) * 5))], tone);
}

export const scene: Scene = {
  alt: "A full-face motorcycle helmet, side on, with a sensor on the shell and the line of its accelerometer underneath. A crash is one tall spike in the line, and the sensor turns red.",
  still: 11,
  create() {
    let started = false;
    let clock = 0;
    let crashed = false;
    let since = 0;
    let hit = 0; // columns drawn since the crash: counted, so a slow frame cannot skip the spike
    let speed = 1;
    let tick = 0;
    let nod = 0;
    let fall = 0;
    const COLS = TO - FROM + 1;
    const trace = new Float32Array(COLS);
    const event = new Uint8Array(COLS);

    const go = (c: boolean) => {
      crashed = c;
      since = 0;
      hit = 0;
    };

    const step = (dt: number, p: Input["pointer"]) => {
      clock += dt;
      since += dt;
      if (since > (crashed ? DOWN : RIDE)) go(!crashed);

      speed += ((crashed ? 0 : 1) - speed) * Math.min(1, dt * (crashed ? 20 : 1));
      const look = p && !crashed ? clamp((p.y * 2 - CY) * 0.6 * (p.x > CX ? 1 : -1), -8, 8) : 0;
      nod += (look - nod) * Math.min(1, dt * 4);
      const down = crashed && since < DOWN - 1;
      fall += ((down ? 1 : 0) - fall) * Math.min(1, dt * (down ? 7 : 3));

      tick -= dt;
      if (tick > 0) return;
      tick += COL;
      if (crashed && hit >= HALT) return;
      let v = speed * Math.sin(clock * 2.4) * 0.08;
      let e = 0;
      if (crashed) {
        v = [0, 0.8, 0][hit] ?? 0;
        e = hit < 3 ? 1 : 0;
        hit++;
      }
      trace.copyWithin(0, 1);
      event.copyWithin(0, 1);
      trace[COLS - 1] = v;
      event[COLS - 1] = e;
    };

    const drawHelmet = (g: Grid) => {
      const m = head();
      // whole steps only, so the edge does not crawl while the head is held still
      const angle = (Math.round((nod + fall * 13) / 1.5) * 1.5 * Math.PI) / 180;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      const ox = CX,
        oy = CY;
      const rx = FITTED.x * SCALE,
        ry = FITTED.y * SCALE - 7,
        { w, h, m: margin } = FITTED;
      const chipX = Math.round(ox + rx * cos - ry * sin - w) + w,
        chipY = Math.round(oy + 7 + rx * sin + ry * cos);
      const count = new Uint8Array(8);
      const part = new Uint8Array(4);

      for (let r = 0; r < NECK_END; r++)
        for (let c = 0; c < 56; c++) {
          count.fill(0);
          for (let q = 0; q < 4; q++) {
            const wx = c + 0.25 + (q & 1) * 0.5,
              wy = r * 2 + 0.5 + (q >> 1);
            const dx = wx - ox,
              dy = wy - oy - 7;
            const x = (dx * cos + dy * sin) / SCALE,
              y = (dy * cos - dx * sin + 7) / SCALE;
            const i = Math.floor((x - LX) * S),
              j = Math.floor((y - LY) * S);
            let p = i >= 0 && j >= 0 && i < NX && j < NY ? m[j * NX + i] : AIR;
            if (p === VISOR && y > -4.6 && y < 1.6 && Math.abs(x + y * 0.7 - 10) < 1.2) p = GLASS;
            // neck and shoulders stay put under the helmet
            if (p === AIR && wy > CY + 11) {
              const k = Math.max(0, wy - CY - 14);
              if (wx > CX - 5 - k * k * 0.35 && wx < CX + 6.5 + k * k * 0.22) p = NECK;
            }
            const ax = Math.abs(wx - chipX),
              ay = Math.abs(wy - chipY);
            if (ax < w && ay < h) p = CHIP;
            else if (ax < w + margin && ay < h + margin) p = GAP;
            part[q] = p;
            count[p]++;
          }
          // thin parts win a shared cell, or they would break up
          count[GLASS] *= 2;
          let best = AIR;
          for (let p = 1; p < GAP; p++) if (count[p] > (best ? count[best] : 0)) best = p;
          if (!best) continue;
          let bits = 0;
          // parts that touch close up; only air, grooves and dark glass cut into a cell
          if (count[AIR] + count[GAP] + count[VISOR] === 0) bits = 15;
          else
            for (let q = 0; q < 4; q++) {
              if (part[q] === best || (best === SHELL && part[q] === SHADE) || (best === SHADE && part[q] === SHELL))
                bits |= 1 << q;
            }

          if (best === SHELL && !(bits & (bits - 1))) continue; // no stray specks on the curve

          let tone: Tone = "ink";
          if (best === NECK || best === SHADE || best === GLASS) tone = "dim";
          else if (best === CHIP) tone = crashed && since < ALERT_FOR ? "alert" : "accent";
          g.put(c, r, QUAD[bits], tone);
        }
    };

    return {
      press() {
        if (!crashed || since > ALERT_FOR) go(true);
      },
      draw(g, t, dt, input) {
        if (!started) {
          started = true;
          for (let s = 0; s < Math.min(t, 60); s += STEP) step(STEP, null);
        } else step(Math.min(dt, 0.1), input.pointer);

        for (let i = 0; i < COLS; i++) {
          plot(
            g,
            FROM + i,
            REST + trace[i],
            REST + trace[Math.max(0, i - 1)],
            event[i] && crashed && since < ALERT_FOR ? "alert" : "ink",
          );
        }
        // an old spike shows only beside the neck, never through the gaps around it
        for (let r = TOP; r < NECK_END; r++) for (let x = 0; x < CX + 10; x++) g.put(x, r, " ");
        drawHelmet(g);
      },
    };
  },
};
