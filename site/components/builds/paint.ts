import { COLS, ROWS, type Cell, type Tone } from "@/lib/builds/ascii";
import { drawGlyph, type Box, type Joins, type Pen } from "./glyphs";
import { TONES } from "./player";

export function penFor(ctx: CanvasRenderingContext2D, cw: number, family: string): Pen {
  const fontPx = cw / 0.6;
  ctx.font = `500 ${fontPx}px ${family}`;
  ctx.textBaseline = "alphabetic";
  return { ctx, cw, ch: cw * 2, fontPx, widths: new Map() };
}

/** Cell i of a grid whose corner is at (x, y), its edges on whole pixels. */
export function cellBox(i: number, x: number, y: number, cw: number): Box {
  const cx = i % COLS,
    cy = Math.floor(i / COLS);
  return {
    x0: Math.round(x + cx * cw),
    x1: Math.round(x + (cx + 1) * cw),
    y0: Math.round(y + cy * cw * 2),
    y1: Math.round(y + (cy + 1) * cw * 2),
  };
}

/** A whole still picture, its corner at (x, y) in device pixels. Traces are drawn joined up. */
export function paintCells(pen: Pen, cells: readonly Cell[], x = 0, y = 0, tones: Record<Tone, string> = TONES): void {
  const { ctx, cw } = pen;
  const joins = traceJoins(cells);
  let tone: Tone | null = null;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (c.ch === " ") continue;
    if (c.tone !== tone) {
      tone = c.tone;
      ctx.fillStyle = ctx.strokeStyle = tones[tone];
    }
    drawGlyph(pen, c.ch, cellBox(i, x, y, cw), joins?.get(i));
  }
}

/* What a trace character does at its left and right side: how high it is there, in
   cells from its top, and whether it can bend to meet a neighbour (a slash or a
   corner) or has a height of its own (a scan line). */
const FLAT: Record<string, number> = { "⎺": 0.1, "⎻": 0.3, "─": 0.5, "⎼": 0.7, "⎽": 0.9 };
const LEFT = "╯╮/\\",
  RIGHT = "╭╰/\\";

/**
 * A trace made of scan lines moves in fifths of a cell, so side by side its
 * characters miss each other. This finds which ones belong together and the height
 * at which each pair meets. Null when a picture has no scan lines in it.
 */
export function traceJoins(cells: readonly Cell[]): Map<number, Joins> | null {
  const queue: number[] = [];
  for (let i = 0; i < cells.length; i++) if ("⎺⎻⎼⎽".includes(cells[i].ch)) queue.push(i);
  if (!queue.length) return null;

  /** the best partner of cell i in the next column on one side */
  const partner = (i: number, side: -1 | 1): number => {
    const x = (i % COLS) + side,
      y = Math.floor(i / COLS);
    if (x < 0 || x >= COLS || !reaches(cells[i].ch, side)) return -1;
    let best = -1,
      near = Infinity;
    for (let r = Math.max(0, y - 1); r <= Math.min(ROWS - 1, y + 1); r++) {
      const j = r * COLS + x,
        other = cells[j].ch;
      if (!reaches(other, side === 1 ? -1 : 1)) continue;
      const flat = other in FLAT && cells[i].ch in FLAT;
      const gap = Math.abs(r + (FLAT[other] ?? 0.5) - y - (FLAT[cells[i].ch] ?? 0.5));
      if (gap > (flat ? 0.65 : 1.45)) continue;
      // where two traces run close, each keeps to its own colour
      const cost = gap + (cells[j].tone === cells[i].tone ? 0 : 1);
      if (cost < near) {
        near = cost;
        best = j;
      }
    }
    return best;
  };

  const out = new Map<number, Joins>(queue.map((i) => [i, {}]));
  const follow = (j: number) => {
    if (!out.has(j)) {
      out.set(j, {});
      queue.push(j);
    }
  };
  for (let n = 0; n < queue.length; n++) {
    const i = queue[n],
      ch = cells[i].ch;
    // up and down a riser, from one corner to the other
    if ("╯╰│".includes(ch) && i >= COLS && "╭╮│".includes(cells[i - COLS].ch)) follow(i - COLS);
    if ("╭╮│".includes(ch) && i + COLS < cells.length && "╯╰│".includes(cells[i + COLS].ch)) follow(i + COLS);
    for (const side of [-1, 1] as const) {
      const j = partner(i, side);
      if (j < 0 || partner(j, side === 1 ? -1 : 1) !== i) continue;
      const a = FLAT[ch],
        b = FLAT[cells[j].ch],
        dy = Math.floor(j / COLS) - Math.floor(i / COLS);
      // a scan line keeps its height; two of a kind meet half way
      const own = a !== undefined,
        theirs = b !== undefined;
      const meet = own === theirs ? ((a ?? 0.5) + (b ?? 0.5) + dy) / 2 : own ? a : b + dy;
      out.get(i)![side === 1 ? "r" : "l"] = meet;
      follow(j);
    }
  }
  return out;
}

function reaches(ch: string, side: -1 | 1): boolean {
  return ch !== " " && (ch in FLAT || (side === -1 ? LEFT : RIGHT).includes(ch));
}
