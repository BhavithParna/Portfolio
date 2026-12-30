/* A drone over a line of land, flown from the EEG below it: a dip in the trace
   (the evoked response, in the accent colour), and the drone moves. */
import type { Grid, Input, Scene, SceneInstance, Tone } from "../ascii";

const MIN_X = 20,
  MAX_X = 35,
  MIN_Y = 6,
  MAX_Y = 8;
const HOLD = 6.5; // seconds between the drone's own moves
const LAND_X = 4,
  LAND_W = 48;

const EEG_X = 16,
  EEG_W = 24,
  EEG_Y = 17,
  EEG_H = 3;
const SAMPLES = EEG_W * 2;
const SAMPLE_DT = 0.13;
const DIP = [0.3, 0.1, -0.5, -1, -0.55, 0.15, 0.4, 0.15];
const DOT = [
  [1, 2, 4, 64],
  [8, 16, 32, 128],
];
const LEVEL = ["⎺", "⎻", "─", "⎼", "⎽"];

// The body in half cells: first and last row of ink, by distance from its middle.
const BODY_TOP = [-1, -1, -1, -1, 0, 0, 1];
const BODY_END = [5, 5, 5, 5, 5, 4, 4];

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const landRow = (x: number) => 14.1 - Math.sin(x * 0.155) - 0.55 * Math.sin(x * 0.31 + 1);

function create(): SceneInstance {
  let started = false;
  let sim = 0;
  let rest = 0; // since the last command
  let x = MIN_X,
    y = MAX_Y,
    vx = 0,
    vy = 0,
    tx = MIN_X,
    ty = MAX_Y;
  let dip = DIP.length; // next sample of the response to write
  let clock = 0;
  let head = 0;
  const eeg = new Float32Array(SAMPLES);
  const evoked = new Uint8Array(SAMPLES);
  const dots = new Uint8Array(EEG_W * EEG_H);
  const lit = new Uint8Array(EEG_W);

  const send = (px: number, py: number) => {
    tx = clamp(px, MIN_X, MAX_X);
    ty = clamp(py, MIN_Y, MAX_Y);
    rest = 0;
    if (dip >= DIP.length) dip = 0;
  };
  const wander = () => send(tx < 27.5 ? MAX_X : MIN_X, ty > 7 ? MIN_Y : MAX_Y);

  const sample = () => {
    let v = Math.sin(sim * 4.1) * 0.16 + Math.sin(sim * 6.7 + 1) * 0.12;
    const on = dip < DIP.length;
    if (on) v = v * 0.4 + DIP[dip++];
    eeg[head] = v;
    evoked[head] = on ? 1 : 0;
    head = (head + 1) % SAMPLES;
  };

  const step = (dt: number, input: Input) => {
    sim += dt;
    rest += dt;
    const p = input.pointer;
    if (p) {
      const gx = clamp(p.x, MIN_X, MAX_X),
        gy = clamp(p.y, MIN_Y, MAX_Y);
      if (Math.abs(gx - tx) > 3 || Math.abs(gy - ty) > 1) send(gx, gy);
    } else if (rest > HOLD) wander();

    vx += ((tx - x) * 2.2 - vx * 3) * dt;
    vy += ((ty - y) * 2.2 - vy * 3) * dt;
    x += vx * dt;
    y += vy * dt;

    for (clock += dt; clock >= SAMPLE_DT; clock -= SAMPLE_DT) sample();
  };

  const prop = (g: Grid, cx: number, cy: number, r: number, tone: Tone) => {
    for (let i = -r; i <= r; i++) g.put(cx + i, cy, i ? "─" : "┴", tone);
  };

  const drone = (g: Grid) => {
    const cx = Math.round(x),
      cy = Math.round(y);
    // One row of roll at each end when it banks.
    const tilt = clamp(vx / 10, -1, 1);
    const lift = (dx: number) => Math.round((tilt * dx) / 13);
    /** From the body out to a motor; banked, it steps a row just outside the body. */
    const arm = (from: number, to: number, dy: number, end: string, bar: string, corners: string, tone: Tone) => {
      const out = Math.sign(to - from),
        left = out < 0;
      const corner = (up: boolean, right: boolean) => corners[(up ? 2 : 0) + (right ? 1 : 0)];
      for (let dx = from; dx !== to + out; dx += out) {
        const was = Math.abs(dx - from) < 2 ? 0 : lift(to),
          is = dx === from ? 0 : lift(to);
        if (was !== is) g.put(cx + dx, cy + dy + was, corner(is < was, left), tone);
        g.put(cx + dx, cy + dy + is, dx === to ? end : was !== is ? corner(is > was, !left) : bar, tone);
      }
    };

    arm(-4, -9, -1, "╰", "─", "╮╭╯╰", "dim");
    arm(4, 9, -1, "╯", "─", "╮╭╯╰", "dim");
    prop(g, cx - 9, cy - 2 + lift(-9), 3, "dim");
    prop(g, cx + 9, cy - 2 + lift(9), 3, "dim");
    for (const side of [-5, 5]) {
      g.put(cx + side, cy + 2, "│", "dim");
      g.text(cx + side - 2, cy + 3, "╶─┴─╴", "dim");
    }
    for (let dx = -6; dx <= 6; dx++) {
      const top = BODY_TOP[Math.abs(dx)],
        end = BODY_END[Math.abs(dx)];
      for (let r = -1; r <= 3; r++) {
        const a = r * 2 >= top && r * 2 < end,
          b = r * 2 + 1 >= top && r * 2 + 1 < end;
        if (a || b) g.put(cx + dx, cy + r, a && b ? "█" : a ? "▀" : "▄");
      }
    }
    // The camera looks where it is going.
    for (let i = -2; i <= 2; i++) g.put(cx + i, cy + 1, " ");
    g.put(cx + clamp(Math.round(vx / 4), -1, 1), cy + 1, "◉");

    arm(-7, -13, 1, "╘", "═", "╗╔╝╚", "ink");
    arm(7, 13, 1, "╛", "═", "╗╔╝╚", "ink");
    prop(g, cx - 13, cy + lift(-13), 4, "ink");
    prop(g, cx + 13, cy + lift(13), 4, "ink");
  };

  return {
    draw(g, t, dt, input) {
      if (!started) {
        started = true;
        sim = -SAMPLES * SAMPLE_DT; // a full trace from the first frame
        for (let i = 0; i < SAMPLES; i++) {
          sim += SAMPLE_DT;
          sample();
        }
        for (let i = Math.min(1800, Math.floor(t * 30)); i > 0; i--) step(1 / 30, input);
      } else if (dt > 0) step(Math.min(dt, 0.1), input);

      for (let i = LAND_X; i < LAND_X + LAND_W; i++) {
        const f = landRow(i),
          p = landRow(i - 1),
          r = Math.floor(f);
        g.put(i, r, Math.abs(f - p) > 0.36 ? (f < p ? "/" : "\\") : LEVEL[Math.min(4, Math.floor((f - r) * 5))], "dim");
      }
      drone(g);

      // The trace is written over in place, with a gap ahead of the pen, so it never scrolls.
      dots.fill(0);
      lit.fill(0);
      let prev = -1;
      for (let i = 0; i < SAMPLES; i++) {
        const ahead = (i - head + SAMPLES) % SAMPLES;
        if (ahead < 4) {
          prev = -1;
          continue;
        }
        const yy = clamp(Math.round(((0.5 - eeg[i]) / 1.6) * (EEG_H * 4 - 1)), 0, EEG_H * 4 - 1);
        const a = prev < 0 ? yy : Math.min(prev, yy),
          b = prev < 0 ? yy : Math.max(prev, yy);
        for (let q = a; q <= b; q++) dots[(q >> 2) * EEG_W + (i >> 1)] |= DOT[i & 1][q & 3];
        if (evoked[i]) lit[i >> 1] = 1;
        prev = yy;
      }
      for (let r = 0; r < EEG_H; r++)
        for (let c = 0; c < EEG_W; c++) {
          const d = dots[r * EEG_W + c];
          if (d) g.put(EEG_X + c, EEG_Y + r, String.fromCharCode(0x2800 + d), lit[c] ? "accent" : "ink");
        }
    },
    press(px, py) {
      // From the keyboard the press lands dead centre: take the next move instead.
      if (Math.abs(px - 27.5) <= 1 && Math.abs(py - 10.5) <= 1) wander();
      else send(px, py);
    },
  };
}

export const scene: Scene = {
  alt: "A quadcopter hovers over a line of land and drifts to a new spot each time the EEG trace below it dips.",
  still: 8.6,
  create,
};
