import type { Grid, Input, Scene } from "../ascii";

/* A child's open hand in a sensor wristband, and the bird it flies: the bird rises as the hand opens and
   falls as it closes. The hand is jointed: each finger folds at three knuckles and is seen from the front. */

const STEP = 1 / 30;
const CYCLE = 8; // seconds to open and close, left alone

/* ─── The hand: 4 pixels to a cell. Units are cells across, and as many of the same length down. ─── */
const PX = 112,
  PY = 44;
const QUADS = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█";
const GAP = 1;
/** knuckle x, knuckle y, length, lean when open; little finger first */
const FINGERS = [
  [4.3, 20.4, 9, -0.24],
  [8.1, 19, 12.8, -0.08],
  [12, 18.6, 14.2, 0.03],
  [15.9, 19.6, 12.6, 0.17],
];
const PHALANX = [0.44, 0.31, 0.25];
const FOLD = [1.45, 1.7, 1]; // radians at each joint, closed
const WRIST = 10.5;

/** where the hand sits in the picture, in cells */
const LEFT = 3,
  DROP = 1;

/* ─── The bird: 2 pixels to a cell. Heights are in half cells. ─── */
const BIRD_X = 37;
const HIGH = 6,
  LOW = 30;

const BIRD_UP = [
  "..##.......",
  "..###......",
  "...###.###.",
  "...###.#.##",
  "#..########",
  "##########.",
  ".########..",
  "...#####...",
];
const BIRD_DOWN = [
  "...........",
  "...........",
  "......####.",
  ".....###.##",
  "#..########",
  "##########.",
  ".########..",
  "..####.....",
  "..###......",
  "..##.......",
];
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export const scene: Scene = {
  alt: "A child's hand in a sensor wristband slowly opens and closes, and a small bird beside it rises and falls with it.",
  still: 8.6,
  create() {
    let clock = 0;
    let started = false;
    let open = 1;
    let rising = false;
    let turn = 1; // the height the bird last turned at, so the wings do not flutter
    /* A press swings the hand the other way for a moment. */
    let swing = 0;
    let swingTo = 1;
    const skin = new Uint8Array(PX * PY);

    const step = (dt: number, pointer: Input["pointer"]) => {
      clock += dt;
      swing = Math.max(0, swing - dt);
      let target = 0.5 + 0.5 * Math.cos((clock / CYCLE) * Math.PI * 2);
      if (swing > 0) target = swingTo;
      else if (pointer) target = clamp((18 - pointer.y) / 14);
      open += (target - open) * Math.min(1, dt * 4);

      if (rising ? open > turn : open < turn) turn = open;
      else if (Math.abs(open - turn) > 0.06) {
        rising = !rising;
        turn = open;
      }
    };

    /** A tapered stroke with round ends; `gap` clears a margin round it, so it lies in front. */
    const limb = (ax: number, ay: number, bx: number, by: number, ra: number, rb: number, gap = 0) => {
      const far = Math.max(ra, rb) + gap,
        dx = bx - ax,
        dy = by - ay,
        len = dx * dx + dy * dy || 1;
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - far) * 2)),
        x1 = Math.min(PX - 1, Math.ceil((Math.max(ax, bx) + far) * 2));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - far)),
        y1 = Math.min(PY - 1, Math.ceil(Math.max(ay, by) + far));
      for (let j = y0; j <= y1; j++)
        for (let i = x0; i <= x1; i++) {
          const x = i / 2 + 0.25 - ax,
            y = j + 0.5 - ay;
          const k = clamp((x * dx + y * dy) / len);
          const d = Math.hypot(x - dx * k, y - dy * k) - mix(ra, rb, k);
          if (d <= 0) skin[j * PX + i] = 1;
          else if (d < gap) skin[j * PX + i] = 0;
        }
    };

    const drawHand = (g: Grid) => {
      skin.fill(0);
      const shut = 1 - open;

      /* Palm and wrist. */
      limb(6.4, 23, 14, 22.6, 3.6, 3.6);
      limb(6.4, 23, 7, 27, 3.6, 3.8);
      limb(7, 27, 13.6, 27, 3.8, 3.8);
      limb(WRIST, 27, WRIST, 34, 4.6, 4);

      /* Each finger a beat behind the last, so the hand unrolls. */
      for (let f = 0; f < 4; f++) {
        const [kx, ky, length, lean] = FINGERS[f];
        const c = clamp(shut * 1.3 - f * 0.1);
        const a = lean * (1 - c);
        let x = kx,
          y = ky + c * 0.6,
          bend = 0;
        const at: number[][] = [[x, y]];
        for (let j = 0; j < 3; j++) {
          bend += FOLD[j] * c;
          const l = PHALANX[j] * length * Math.cos(bend);
          x += Math.sin(a) * l;
          y -= Math.cos(a) * l;
          at.push([x, y]);
        }
        const folded = at[3][1] > at[1][1] + 0.4;
        const r = 1.55 + 0.1 * c;
        if (folded) limb(at[1][0], at[1][1], at[3][0], at[3][1], r, r, GAP);
        for (let j = 0; j < 3; j++) limb(at[j][0], at[j][1], at[j + 1][0], at[j + 1][1], r, r - (j === 2 ? 0.15 : 0));
      }

      /* The crease round the ball of the thumb. */
      if (open > 0.7)
        for (let i = 2; i < 11; i++) {
          const a = -0.15 - (i / 14) * 1.35;
          const cx = Math.floor((16.2 + Math.sin(a) * 6.6) * 2),
            cy = Math.floor(31.5 - Math.cos(a) * 7.6);
          skin[cy * PX + cx] = 0;
        }

      /* Thumb: out to the side, or across the fingers. */
      const e = clamp(shut * 1.35 - 0.2),
        k = e * e * (3 - 2 * e);
      const mx = mix(20, 16.4, k),
        my = mix(24.6, 26.4, k),
        tx = mix(24, 7.6, k),
        ty = mix(17.6, 27.4, k);
      if (k > 0.3) limb(mx, my, tx, ty, 1.8, 1.6, GAP);
      limb(14.4, 29.4, mx, my, 2.6, 1.9);
      limb(mx, my, tx, ty, 1.9, 1.6);

      for (let y = 0; y < 22; y++)
        for (let x = 0; x < 28; x++) {
          const i = y * 2 * PX + x * 2;
          const q = skin[i] | (skin[i + 1] << 1) | (skin[i + PX] << 2) | (skin[i + PX + 1] << 3);
          if (q) g.put(x + LEFT, y + DROP, QUADS[q]);
        }
    };

    /** The band across the wrist, and the sensor on it. */
    const drawBand = (g: Grid) => {
      for (let y = 16; y < 19; y++) g.text(5 + LEFT, y + DROP, "█".repeat(12), "accent");
      g.text(8 + LEFT, 17 + DROP, " ████ ");
    };

    const drawBird = (g: Grid) => {
      const rows = rising ? BIRD_DOWN : BIRD_UP;
      const top = Math.round(LOW - 8 - open * (LOW - 8 - HIGH));
      const at = (i: number, y: number) => rows[y - top]?.[i] === "#";
      for (let r = 0; r < 22; r++)
        for (let i = 0; i < rows[0].length; i++) {
          const a = at(i, r * 2),
            b = at(i, r * 2 + 1);
          if (a || b) g.put(BIRD_X + i, r, a && b ? "█" : a ? "▀" : "▄");
        }
      for (const [i, j] of [
        [11, 3],
        [12, 3],
        [11, 4],
      ]) {
        const y = top + j,
          r = y >> 1,
          both = i === 11 && !((top + 3) & 1);
        g.put(BIRD_X + i, r, both ? "█" : y & 1 ? "▄" : "▀", "dim");
      }
    };

    return {
      press() {
        swing = 1.4;
        swingTo = open > 0.5 ? 0 : 1;
      },
      draw(g, t, dt, input) {
        if (!started) {
          started = true;
          for (let s = 0; s < Math.min(t, 60); s += STEP) step(STEP, null);
        } else step(Math.min(dt, 0.1), input.pointer);
        drawHand(g);
        drawBand(g);
        drawBird(g);
      },
    };
  },
};
