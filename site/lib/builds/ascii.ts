/* The ASCII drawing contract for /builds. Pure (no DOM), so scenes run under node --test. */

export const COLS = 56;
export const ROWS = 22;

/** Colour role; the renderer maps these to the page palette. */
export type Tone = "ink" | "dim" | "accent" | "good" | "alert";

export type Cell = { ch: string; tone: Tone };

export class Grid {
  readonly cols = COLS;
  readonly rows = ROWS;
  readonly cells: Cell[] = Array.from({ length: COLS * ROWS }, () => ({ ch: " ", tone: "ink" as Tone }));

  clear(): void {
    for (const c of this.cells) {
      c.ch = " ";
      c.tone = "ink";
    }
  }
  /** One character; coordinates are rounded, out of bounds is ignored. */
  put(x: number, y: number, ch: string, tone: Tone = "ink"): void {
    const cx = Math.round(x),
      cy = Math.round(y);
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return;
    const c = this.cells[cy * COLS + cx];
    c.ch = ch;
    c.tone = tone;
  }
  /** A string from (x, y) rightwards. Spaces overwrite too. */
  text(x: number, y: number, s: string, tone: Tone = "ink"): void {
    for (let i = 0; i < s.length; i++) this.put(x + i, y, s[i], tone);
  }
  toString(): string {
    let out = "";
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) out += this.cells[y * COLS + x].ch;
      out += "\n";
    }
    return out;
  }
}

export type Input = {
  /** Pointer position in cell coordinates while over the art, else null. */
  pointer: { x: number; y: number } | null;
};

export type SceneInstance = {
  /** Draw one frame onto a cleared grid. t = seconds since start, dt = seconds since last frame. */
  draw(g: Grid, t: number, dt: number, input: Input): void;
  /** Optional: click / tap / Enter / Space, in cell coordinates (centre for keyboard). */
  press?(x: number, y: number, t: number): void;
};

export type Scene = {
  /** Plain description of the picture, for screen readers. */
  alt: string;
  /** Time (s) of a representative frame, used when motion is reduced. */
  still: number;
  create(): SceneInstance;
};
