/* Three patches pulsing at different rates, and the EEG spectrum below: it peaks at the
   watched patch's frequency and its harmonics.
   Photosensitive viewers: the patches fade slowly, at a twentieth of their 8, 10 and 12 Hz. */
import type { Scene, SceneInstance, Tone } from "../ascii";

const FREQ = [8, 10, 12];
const SLOW = 0.05;
const SHADE = "░▒▓";
const DWELL = 7;

const PATCH_X = [8, 24, 40],
  PATCH_W = 8,
  PATCH_Y = 3,
  PATCH_H = 3;
const SX = 6,
  SW = 44,
  SBASE = 18,
  SH = 9;
const F0 = 3,
  F1 = 39;
const BARS = " ▁▂▃▄▅▆▇█";

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const bump = (x: number, m: number, s: number) => Math.exp(-((x - m) * (x - m)) / (2 * s * s));
const freqX = (f: number) => Math.round(((f - F0) / (F1 - F0)) * (SW - 1));
const PEAK = [0.86, 0.5, 0.28];

function create(): SceneInstance {
  let watch = 0;
  let dwell = 0;
  let started = false;
  const flow = [1, 0, 0];

  const step = (dt: number) => {
    dwell += dt;
    if (dwell > DWELL) {
      dwell = 0;
      watch = (watch + 1) % 3;
    }
    for (let k = 0; k < 3; k++) flow[k] += ((k === watch ? 1 : 0) - flow[k]) * Math.min(1, dt * 2.2);
  };
  const choose = (k: number) => {
    watch = k;
    dwell = 0;
  };
  const patchAt = (x: number) => (x < 20 ? 0 : x < 36 ? 1 : 2);

  return {
    draw(g, t, dt, input) {
      if (!started) {
        started = true;
        for (let i = Math.min(1800, Math.floor(t * 30)); i > 0; i--) step(1 / 30);
      } else if (dt > 0) step(Math.min(dt, 0.1));

      const p = input.pointer;
      if (p && p.y < 8) choose(patchAt(p.x));

      for (let k = 0; k < 3; k++) {
        const x = PATCH_X[k],
          on = k === watch;
        const s = SHADE[clamp(Math.floor((0.5 - 0.5 * Math.cos(t * FREQ[k] * SLOW * 6.2832)) * 3), 0, 2)];
        const tone: Tone = on ? "accent" : "dim";
        for (let r = 0; r < PATCH_H; r++) g.text(x, PATCH_Y + r, s.repeat(PATCH_W), tone);
        if (on) {
          const l = x - 2,
            e = x + PATCH_W + 1;
          g.text(l, PATCH_Y - 1, "┌─");
          g.text(e - 1, PATCH_Y - 1, "─┐");
          g.text(l, PATCH_Y + PATCH_H, "└─");
          g.text(e - 1, PATCH_Y + PATCH_H, "─┘");
        }
      }

      // Spectrum: a still background that falls with frequency, and the peaks.
      for (let i = 0; i < SW; i++) {
        const f = F0 + (i / (SW - 1)) * (F1 - F0);
        let peak = 0;
        for (let k = 0; k < 3; k++)
          for (let h = 0; h < 3; h++) {
            peak += flow[k] * PEAK[h] * bump(i, freqX(FREQ[k] * (h + 1)), 0.6);
          }
        const v = clamp(0.05 + 0.45 / f + 0.02 * Math.sin(i * 2.3) + peak, 0, 1) * SH * 8;
        for (let r = 0; r < SH; r++) {
          const e = clamp(Math.round(v - r * 8), 0, 8);
          if (e > 0) g.put(SX + i, SBASE - r, BARS[e], peak > 0.08 ? "accent" : "dim");
        }
      }
    },
    press(px, py) {
      // From the keyboard the press lands dead centre: move on to the next patch.
      if (Math.abs(px - 27.5) <= 1 && Math.abs(py - 10.5) <= 1) choose((watch + 1) % 3);
      else choose(patchAt(px));
    },
  };
}

export const scene: Scene = {
  alt: "Three slowly pulsing patches, one of them watched, above an EEG spectrum that peaks at the watched patch's frequency and harmonics.",
  still: 3.1,
  create,
};
