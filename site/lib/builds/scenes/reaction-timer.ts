import type { Grid, Scene, Tone } from "../ascii";

/* The timer: a display, a light and a button.
   Playable: press to start, press again when the light fires. Left alone, it plays itself. */

type Phase = "attract" | "wait" | "lit" | "result" | "early" | "missed";

const IDLE_AFTER = 12;
const MISS_AFTER = 999; // the display has three figures
const ANTICIPATION = 100;
const ALERT_FOR = 1.2;

/* Left alone: a trial every few seconds. */
const DEMO_REACT = [312, 268, 341, 255, 284, 231];
const DEMO_TRIAL = 6;
const DEMO_LIGHT = 3;

/* ─── Where things are, in cells; heights marked "v" are in half cells, so the light is round ─── */
const LCD = { l: 4, r: 35, t: 5, b: 16 };
const LIGHT = { x: 45, v: 15, r: 5 };
const BUTTON = { l: 41, r: 48, y: 15 };

const QUADS = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█";

/* 4 by 6 figures, a row to a digit of hex; drawn at twice the size. */
const FIGURES = ["699996", "262227", "69124f", "e1611e", "99f111", "f8e11e", "68e996", "f12244", "696996", "699716"];

export const scene: Scene = {
  alt: "A reaction timer with a round light, a button and a large display. The light comes on after a random wait, the button goes down, and the display shows the time in milliseconds.",
  still: 4.6,
  create() {
    let phase: Phase = "attract";
    let since = 0;
    let attractFrom = 0;
    let lightAt = 0;
    let litClock = 0;
    let last = 0;
    let pressed = -9;
    let seed = 71;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    const go = (p: Phase, t: number) => {
      phase = p;
      since = t;
    };
    const arm = (t: number) => {
      go("wait", t);
      /* The moment of the press goes into the wait, so no two games run alike. */
      seed = 1 + ((seed + Math.floor(t * 1000)) % 2147483646);
      rnd();
      lightAt = t + 1.4 + rnd() * 2.5;
    };

    const drawFigures = (g: Grid, right: number, y: number, n: number, tone: Tone) => {
      const s = String(n);
      for (let k = 0; k < s.length; k++) {
        const f = FIGURES[+s[k]],
          x = right - (s.length - k) * 10 + 3;
        for (let r = 0; r < 6; r++)
          for (let c = 0; c < 4; c++) {
            if ((parseInt(f[r], 16) >> (3 - c)) & 1) g.text(x + c * 2, y + r, "██", tone);
          }
      }
    };

    const drawLight = (g: Grid, lit: boolean) => {
      const { x: cx, v: cv, r } = LIGHT;
      for (let y = 0; y < BUTTON.y; y++)
        for (let x = cx - r - 1; x <= cx + r; x++) {
          let q = 0;
          for (let k = 0; k < 4; k++) {
            const d = Math.hypot(x + 0.25 + (k & 1) / 2 - cx, y * 2 + 0.5 + (k >> 1) - cv);
            if (d < r && (lit || d > r - 1)) q |= 1 << k;
          }
          if (q) g.put(x, y, QUADS[q], lit ? "good" : "accent");
        }
    };

    return {
      press(_x, _y, t) {
        const clock = performance.now();
        pressed = t;
        if (phase === "wait") {
          go("early", t);
          return;
        }
        if (phase === "lit") {
          const ms = clock - litClock;
          if (ms < ANTICIPATION) {
            go("early", t);
            return;
          }
          if (ms > MISS_AFTER) {
            go("missed", t);
            return;
          }
          last = Math.round(ms);
          go("result", t);
          return;
        }
        // A short guard so a double tap cannot skip the reading.
        if (phase !== "attract" && t - since < 0.35) return;
        arm(t);
      },

      draw(g: Grid, t: number) {
        if (phase === "wait" && t >= lightAt) {
          go("lit", t);
          litClock = performance.now();
        } else if (phase === "lit" && performance.now() - litClock > MISS_AFTER) go("missed", t);
        else if (phase !== "attract" && phase !== "wait" && phase !== "lit" && t - since > IDLE_AFTER) {
          go("attract", t);
          attractFrom = t;
        }

        /* ─── What the device shows this frame: the last time stays up, dim, until there is a new one ─── */
        let lit = phase === "lit",
          down = t - pressed < 0.16;
        let value = last,
          settled = phase === "result";
        let status = "";
        if (phase === "attract") {
          const u = t - attractFrom,
            n = DEMO_REACT.length;
          const k = Math.floor(u / DEMO_TRIAL),
            ms = (u - k * DEMO_TRIAL - DEMO_LIGHT) * 1000;
          const react = DEMO_REACT[k % n];
          lit = ms >= 0 && ms < react;
          settled = ms >= react;
          down = down || (settled && ms < react + 260);
          value = settled ? react : DEMO_REACT[(k + n - 1) % n];
          status = "Press";
        } else if (phase === "wait") status = "Wait";
        else if (phase === "lit") status = "Now";
        else if (phase === "result") status = "Again";
        else status = phase === "early" ? "Too soon" : "Missed";
        const wrong = phase === "early" || phase === "missed";

        /* Display. */
        const wide = LCD.r - LCD.l - 1;
        g.text(LCD.l, LCD.t, "▛" + "▀".repeat(wide) + "▜", "dim");
        g.text(LCD.l, LCD.b, "▙" + "▄".repeat(wide) + "▟", "dim");
        for (let y = LCD.t + 1; y < LCD.b; y++) {
          g.put(LCD.l, y, "▌", "dim");
          g.put(LCD.r, y, "▐", "dim");
        }
        drawFigures(g, LCD.r - 2, LCD.t + 2, value, settled ? "ink" : "dim");
        g.text(LCD.l + 2, LCD.b - 2, status, wrong && t - since < ALERT_FOR ? "alert" : "dim");
        if (!wrong) g.text(LCD.r - 3, LCD.b - 2, "ms", "dim");

        drawLight(g, lit);

        /* Button. */
        const width = BUTTON.r - BUTTON.l + 1;
        if (!down) g.text(BUTTON.l, BUTTON.y - 1, "█".repeat(width));
        g.text(BUTTON.l, BUTTON.y, (down ? "▄" : "█").repeat(width));
        g.text(BUTTON.l - 1, BUTTON.y + 1, "▀".repeat(width + 2), "dim");
      },
    };
  },
};
