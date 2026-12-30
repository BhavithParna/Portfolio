/* A cell layer between two electrodes, and its impedance against frequency. Without the
   cells there is only saline and the curve drops. Computed from the usual circuit (see
   builds-research-a.md): Z = Rmedium + electrode C + (Rbarrier || Ccell). */
import type { Scene } from "../ascii";

const F0 = 1, F1 = 5;                       // log10 Hz
const HOLD = 12;                            // seconds before it changes by itself
const SWEEP = 14;                           // seconds for the marker to go up and back

const X0 = 13, W = 29;                      // shared by the electrodes and the plot
const TOP = 2, CELL_Y = 4, MEMBRANE_Y = 7, BOTTOM = 9;
const PY = 12, PH = 7;
const CELLS = 5, PITCH = 6;
// A cell as it settles: gone, small, whole.
const CELL = [
  ["     ", "     ", "     "],
  ["     ", " ▗▄▖ ", " ▝▀▘ "],
  ["▗▄▄▄▖", "██ ██", "▝▀▀▀▘"],
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** |Z| at log-frequency lf; barrier = 0 for plain saline. */
function magnitude(lf: number, barrier: number): number {
  const w = 2 * Math.PI * 10 ** lf;
  const wrc = w * barrier * 0.8e-6;
  const d = 1 + wrc * wrc;
  const re = 110 + barrier / d;
  const im = -(barrier * wrc) / d - 1 / (w * 0.9e-4);
  return Math.hypot(re, im);
}
const LEVEL = ["⎺", "⎻", "─", "⎼", "⎽"];

export const scene: Scene = {
  alt: "A layer of cells between two electrodes, with its impedance curve beneath; without the cells the gap holds only saline and the curve drops.",
  still: 4.2,
  create() {
    let cells = true;
    let level = 1;                          // 1 = full layer, 0 = saline
    let held = 0;
    let at = 0;                             // the marker, 0..1 along the curve
    let started = false;

    const step = (dt: number) => {
      held += dt;
      if (held > HOLD) { cells = !cells; held = 0; }
      const by = dt / 2.2;
      level = cells ? Math.min(1, level + by) : Math.max(0, level - by);
    };

    return {
      draw(g, t, dt, input) {
        const p = input.pointer;
        const sweep = 0.5 - 0.5 * Math.cos((t / SWEEP) * Math.PI * 2);
        const goal = p ? clamp01((p.x - X0) / (W - 1)) : sweep;
        if (!started) {
          started = true;
          at = goal;
          for (let i = Math.min(3600, Math.floor(t * 30)); i > 0; i--) step(1 / 30);
        } else {
          step(Math.min(dt, 0.1));
          at += (goal - at) * (1 - Math.exp(-dt * 5));
        }

        for (let x = X0; x < X0 + W; x++) {
          g.put(x, TOP, "▄");
          g.put(x, BOTTOM, "▀");
          g.put(x, MEMBRANE_Y, "╌", "dim");
        }
        // The layer comes and goes from left to right.
        for (let k = 0; k < CELLS; k++) {
          const s = clamp01(level * 1.8 - (k / (CELLS - 1)) * 0.8);
          CELL[s > 0.75 ? 2 : s > 0.25 ? 1 : 0].forEach((row, r) => g.text(X0 + k * PITCH, CELL_Y + r, row));
        }
        if (level === 0) g.text(X0 + (W - 6) / 2, CELL_Y + 1, "saline", "dim");

        for (let y = PY; y < PY + PH; y++) g.put(X0 - 1, y, "│", "dim");
        g.put(X0 - 1, PY + PH, "╰", "dim");
        for (let x = X0; x < X0 + W; x++) g.put(x, PY + PH, "─", "dim");

        const barrier = level === 0 ? 0 : 1500 ** level;
        const row = (i: number) =>
          PY + (1 - clamp01((Math.log10(magnitude(F0 + (i / (W - 1)) * (F1 - F0), barrier)) - 1.9) / 1.4)) * (PH - 0.01);
        for (let i = 0; i < W; i++) {
          const y = row(i), r = Math.floor(y);
          g.put(X0 + i, r, row(i + 1) - y > 0.42 ? "\\" : LEVEL[Math.min(4, Math.floor((y - r) * 5))]);
        }
        const m = Math.round(at * (W - 1));
        g.put(X0 + m, Math.floor(row(m)), "●", "accent");
      },
      /** Cells or plain saline. */
      press() {
        cells = !cells;
        held = 0;
      },
    };
  },
};
