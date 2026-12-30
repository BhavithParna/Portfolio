import {
  CanvasTexture,
  Color,
  LinearMipmapLinearFilter,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Mesh,
  type Object3D,
} from "three";
import { findPart, makeGlow, type Glow } from "../_shared/parts";
import { MONO } from "../_shared/palette";
import { defineProp, type PropModule } from "../types";
import { ReactionTimer } from "./machine";

const COLS = 16;
const ROWS = 2;
const W = 800;
const H = 200;
const DIP = 0.002; // metres, along the button's local up axis
const DIP_DOWN = 0.05; // seconds to go down
const DIP_UP = 0.12; // seconds to come back

/**
 * Draws the 16x2 character LCD: dark characters on a lime backlight, visible cell grid.
 *
 * Engine pass 5 (look-4 review defect 9): the characters were ~14 px tall in the timer's own frame.
 * The bezel and cell padding now take 6 and 12 canvas px instead of 14 and 26-30, so a cell is
 * 48 x 88 px instead of 46 x 74, and a glyph fills it: cap height ~0.62 of the cell (was ~0.51),
 * about 1.45x taller on screen, drawn heavier (bold plus a same-colour stroke) and darker.
 */
const BEZEL = 6;
const PAD_X = 14;
const PAD_Y = 12;
const GLYPH = "#0f1704";
const LCD_FONT_EM = 0.86; // of the cell height; Geist Mono advances 0.6 em, so 16 columns fit
const CAP_HEIGHT = 0.73; // Geist Mono cap height, em

function drawLcd(g: CanvasRenderingContext2D, lines: readonly [string, string]): void {
  g.fillStyle = "#0d120a";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#b6e41c";
  g.fillRect(BEZEL, BEZEL, W - 2 * BEZEL, H - 2 * BEZEL);
  // soft backlight falloff towards the edges
  const glow = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.6);
  glow.addColorStop(0, "rgba(230,255,120,0.28)");
  glow.addColorStop(1, "rgba(60,90,0,0.22)");
  g.fillStyle = glow;
  g.fillRect(BEZEL, BEZEL, W - 2 * BEZEL, H - 2 * BEZEL);

  const cw = (W - 2 * PAD_X) / COLS;
  const ch = (H - 2 * PAD_Y) / ROWS;
  const size = Math.round(ch * LCD_FONT_EM);
  g.font = `700 ${size}px ${MONO}`;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.lineJoin = "round";
  g.lineWidth = Math.max(1.5, size * 0.035);
  for (let r = 0; r < ROWS; r++) {
    const text = lines[r] ?? "";
    const start = Math.max(0, Math.floor((COLS - text.length) / 2));
    for (let c = 0; c < COLS; c++) {
      const x = PAD_X + c * cw;
      const y = PAD_Y + r * ch;
      // the empty cell: a faint darker block, like the unlit pixels of a real module
      g.fillStyle = "rgba(40,70,0,0.12)";
      g.fillRect(x + 2, y + 3, cw - 4, ch - 6);
      const idx = c - start;
      const char = idx >= 0 && idx < text.length ? text[idx]! : " ";
      if (char !== " ") {
        const bx = x + cw / 2;
        const by = y + ch / 2 + (size * CAP_HEIGHT) / 2;
        g.fillStyle = GLYPH;
        g.strokeStyle = GLYPH;
        g.fillText(char, bx, by, cw - 2);
        g.strokeText(char, bx, by, cw - 2);
      }
    }
  }
}

// look pass 4: the cue must read from the timer's frame. At intensity 3 the 5 mm dome stayed
// far under the bloom threshold (4.0 linear luminance) and showed as a dull pink dot. This red
// has luminance 0.27 per unit, so 24 puts it at 6.4: the core burns near-white and the bloom
// throws a red halo round it. G and B stay low so the halo reads red, not salmon.
const LED_ON = new Color(1, 0.075, 0.035);
const LED_INTENSITY = 24;

export default defineProp({
  ids: ["reaction_timer"],
  create(ctx): PropModule {
    const machine = new ReactionTimer();
    let focused = false;
    let canvas: HTMLCanvasElement | null = null;
    let g: CanvasRenderingContext2D | null = null;
    let texture: CanvasTexture | null = null;
    let unregister: (() => void) | null = null;
    let drawn = -1;
    let led: Glow | null = null;
    let ledShown = false;
    let button: Object3D | null = null;
    const buttonBase = new Vector3();
    const up = new Vector3(0, 1, 0);
    let dipAge = Infinity; // seconds since the press
    let lastPressAt = -Infinity;
    let heardPhase = machine.phase;

    // Sounds follow the machine's phase changes (plan T-601): arm tick when a wait begins, a blip when
    // the LED lights, a chime for a result or the summary, a dull thud for too soon.
    const announce = () => {
      const phase = machine.phase;
      if (phase === heardPhase) return;
      const from = heardPhase;
      heardPhase = phase;
      if (phase === "waiting") ctx.audio.play("timer-arm");
      else if (phase === "go") ctx.audio.play("timer-go");
      else if (phase === "result" || phase === "summary") ctx.audio.play("timer-result");
      else if (phase === "toosoon" && from === "waiting") ctx.audio.play("timer-toosoon");
    };

    const redraw = () => {
      if (!g || !texture || !canvas) return;
      drawLcd(g, machine.lines);
      texture.needsUpdate = true;
      drawn = machine.version;
      // read-only state for the capture harness (.work/build/verify.mjs); not used by the page
      canvas.dataset.phase = machine.phase;
      canvas.dataset.lines = machine.lines.join(" / ");
    };
    // The LCD only redraws on a state change, so a web font that arrives after mount would leave
    // the fallback face on screen until the first press: redraw once the fonts are in.
    const onFonts = () => redraw();

    const press = (stamp: number | undefined) => {
      const now = performance.now();
      // Event timestamps share performance.now()'s timebase; fall back if one does not.
      const t = stamp !== undefined && stamp <= now && stamp > now - 1000 ? stamp : now;
      if (now - lastPressAt < 100) return; // Enter reaches both the key list and the window
      lastPressAt = now;
      const before = machine.version;
      machine.press(t);
      dipAge = 0;
      if (machine.version !== before) {
        ctx.audio.play("timer-press");
        announce();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (!focused || e.repeat || e.defaultPrevented) return;
      if (e.key !== " " && e.key !== "Enter") return;
      // Any focused control keeps its keys: the room's own (sound, detail, credit, the top bar),
      // the sheet's links and Back button, and the object list (whose click already presses the
      // button through the engine's keyboard select).
      if (
        e.target instanceof Element &&
        e.target.closest('button, a[href], input, select, textarea, [contenteditable], [role="button"]')
      )
        return;
      e.preventDefault();
      press(e.timeStamp);
    };

    return {
      mount() {
        const lcd = ctx.screens.includes("timer_lcd");
        if (lcd) {
          canvas = document.createElement("canvas");
          canvas.width = W;
          canvas.height = H;
          g = canvas.getContext("2d");
          texture = new CanvasTexture(canvas);
          texture.colorSpace = SRGBColorSpace;
          texture.minFilter = LinearMipmapLinearFilter;
          texture.anisotropy = 4;
          redraw();
          unregister = ctx.registerScreen("timer_lcd", texture, { intensity: 1 });
          const fonts = typeof document !== "undefined" ? document.fonts : undefined;
          if (fonts) {
            fonts.addEventListener("loadingdone", onFonts);
            void fonts.load(`700 64px ${MONO}`, "Trial 0123456789").then(onFonts, () => undefined);
            void fonts.ready.then(onFonts);
          }
        } else console.warn('[room] reaction_timer: no "timer_lcd" screen mesh');
        const ledMesh = findPart(ctx, "reaction_timer__led") as Mesh | null;
        if (ledMesh) {
          led = makeGlow(ledMesh, { onColor: LED_ON, onIntensity: LED_INTENSITY });
          led?.set(0);
        }
        button = findPart(ctx, "reaction_timer__button");
        if (button) buttonBase.copy(button.position);
        window.addEventListener("keydown", onKey);
      },

      frame(dt) {
        // Capture harness only (.work/build/verify.mjs): while the LCD canvas carries
        // data-hold-phase equal to the current phase, the machine's clock is not advanced, so a
        // renderer at one frame per second can photograph a timed state (the 1.4 s result, the
        // random wait) before it moves on. Nothing in the page sets it.
        const hold = canvas?.dataset.holdPhase;
        if (!hold || hold !== machine.phase) machine.tick(performance.now());
        if (machine.version !== drawn) redraw();
        announce();
        const on = machine.ledOn;
        if (on !== ledShown) {
          ledShown = on;
          led?.set(on ? 1 : 0);
          if (canvas) canvas.dataset.led = on ? "1" : "0";
        }
        if (button && dipAge < DIP_DOWN + DIP_UP + 0.05) {
          dipAge += dt;
          let d = 0;
          if (dipAge < DIP_DOWN) d = dipAge / DIP_DOWN;
          else if (dipAge < DIP_DOWN + DIP_UP) d = 1 - (dipAge - DIP_DOWN) / DIP_UP;
          if (ctx.reducedMotion) d = d > 0 ? 1 : 0;
          const axis = up.clone().applyQuaternion(button.quaternion as Quaternion);
          button.position.copy(buttonBase).addScaledVector(axis, -DIP * d);
        }
      },

      pointer(e) {
        // The first click only focuses the prop (the engine's select); presses count once focused.
        if (e.type === "click" && focused) press(e.pressedAt ?? e.originalEvent?.timeStamp);
      },

      focus() {
        focused = true;
      },

      blur() {
        focused = false;
        machine.blur();
        heardPhase = machine.phase; // leaving is silent
        redraw();
        if (ledShown) {
          ledShown = false;
          led?.set(0);
          if (canvas) canvas.dataset.led = "0";
        }
      },

      dispose() {
        window.removeEventListener("keydown", onKey);
        if (typeof document !== "undefined") document.fonts?.removeEventListener("loadingdone", onFonts);
        g = null;
        unregister?.();
        unregister = null;
        texture?.dispose();
        led?.restore();
        if (button) button.position.copy(buttonBase);
      },
    };
  },
});
