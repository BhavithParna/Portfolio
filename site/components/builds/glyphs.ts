/* Draws one character into one cell of a canvas. Letters are type. Everything that
   has to meet its neighbours or keep to one cell (box drawing, blocks, shades,
   braille, scan lines) and every symbol the page's font lacks is drawn as geometry,
   with strokes as heavy as the font's own stems. */

export type Box = { x0: number; y0: number; x1: number; y1: number };

/* arms of each box-drawing character: up right down left; 1 light, 2 heavy, 3 double */
const ARMS = new Map<string, string>();
const arms = (s: string) => {
  for (const pair of s.trim().split(/\s+/)) ARMS.set(pair[0], pair.slice(1));
};
arms(`
  ─0101 ━0202 │1010 ┃2020 ┌0110 ┍0210 ┎0120 ┏0220 ┐0011 ┑0012 ┒0021 ┓0022
  └1100 ┕1200 ┖2100 ┗2200 ┘1001 ┙1002 ┚2001 ┛2002 ├1110 ┝1210 ┠2120 ┣2220
  ┤1011 ┥1012 ┨2021 ┫2022 ┬0111 ┯0212 ┰0121 ┳0222 ┴1101 ┷1202 ┸2101 ┻2202
  ┼1111 ┿1212 ╂2121 ╋2222 ═0303 ║3030 ╒0310 ╓0130 ╔0330 ╕0013 ╖0031 ╗0033
  ╘1300 ╙3100 ╚3300 ╛1003 ╜3001 ╝3003 ╞1310 ╟3130 ╠3330 ╡1013 ╢3031 ╣3033
  ╤0313 ╥0131 ╦0333 ╧1303 ╨3101 ╩3303 ╪1313 ╫3131 ╬3333
  ╴0001 ╵1000 ╶0100 ╷0010 ╸0002 ╹2000 ╺0200 ╻0020 ╼0201 ╽1020 ╾0102 ╿2010
`);

/* dashed lines: [dashes, heavy, vertical] */
const DASHES: Record<string, [number, boolean, boolean]> = {
  "╌": [2, false, false],
  "╍": [2, true, false],
  "╎": [2, false, true],
  "╏": [2, true, true],
  "┄": [3, false, false],
  "┅": [3, true, false],
  "┆": [3, false, true],
  "┇": [3, true, true],
  "┈": [4, false, false],
  "┉": [4, true, false],
  "┊": [4, false, true],
  "┋": [4, true, true],
};

/* quadrants as bits: 1 upper left, 2 upper right, 4 lower left, 8 lower right */
const QUADS: Record<string, number> = {
  "▖": 4,
  "▗": 8,
  "▘": 1,
  "▙": 13,
  "▚": 9,
  "▛": 7,
  "▜": 11,
  "▝": 2,
  "▞": 6,
  "▟": 14,
};
/* which dots of a shade's screen are inked: column i, row j, repeating every 4 */
const SHADES: Record<string, (i: number, j: number) => boolean> = {
  "░": (i, j) => j % 2 === 0 && i % 2 === (j % 4) / 2,
  "▒": (i, j) => (i + j) % 2 === 0,
  "▓": (i, j) => !(j % 2 === 0 && i % 2 === (j % 4) / 2),
};
/* five heights in a cell, evenly spaced, so the rows above and below carry on the steps */
const LEVELS: Record<string, number> = { "⎺": 0.1, "⎻": 0.3, "─": 0.5, "⎼": 0.7, "⎽": 0.9 };

export type Pen = {
  ctx: CanvasRenderingContext2D;
  /** nominal cell size in device pixels */
  cw: number;
  ch: number;
  fontPx: number;
  widths: Map<string, number>;
};

/** Where a trace crosses the cell's left and right edges, in cell heights from its top. */
export type Joins = { l?: number; r?: number };

/** `joins` is optional: with it, a trace character bends to meet the ones beside it (see paintCells). */
export function drawGlyph(p: Pen, ch: string, b: Box, joins?: Joins): void {
  const code = ch.codePointAt(0) ?? 32;
  if (code === 32) return;
  if (joins && trace(p, ch, b, joins)) return;
  if (code === 0x5f) {
    // underscores run on, and meet the feet of ╲ and ╱
    const t = stroke(p);
    p.ctx.fillRect(b.x0, b.y1 - t, b.x1 - b.x0, t);
    return;
  }
  if (code > 0x7e) {
    if (code >= 0x2500 && code <= 0x257f && box(p, ch, b)) return;
    if (code >= 0x2580 && code <= 0x259f && block(p, ch, code, b)) return;
    if (code >= 0x2800 && code <= 0x28ff) return braille(p, code - 0x2800, b);
    if (symbol(p, ch, b)) return;
  }
  type(p, ch, b);
}

/** The light stroke: Geist Mono 500 has stems of 0.096 em, 0.16 of a cell. */
const stroke = (p: Pen) => Math.max(1, Math.round(p.cw * 0.16));

function type(p: Pen, ch: string, b: Box): void {
  let w = p.widths.get(ch);
  if (w === undefined) p.widths.set(ch, (w = p.ctx.measureText(ch).width));
  const mid = (b.y0 + b.y1) / 2,
    room = b.x1 - b.x0;
  // capitals are 0.71 em high: this centres them, on a whole pixel
  const base = Math.round(mid + p.fontPx * 0.355);
  if (w > room + 1) {
    // from a fallback face, and too wide for its cell
    const k = room / w;
    p.ctx.save();
    p.ctx.translate(b.x0, mid);
    p.ctx.scale(k, k);
    p.ctx.fillText(ch, 0, p.fontPx * 0.355);
    p.ctx.restore();
  } else p.ctx.fillText(ch, b.x0 + (room - w) / 2, base);
}

function box(p: Pen, ch: string, b: Box): boolean {
  const { ctx } = p;
  const light = stroke(p);
  const heavy = Math.max(light + 1, Math.round(p.cw * 0.3));
  // line centres sit on whole pixels, the same for every cell of a row or column
  const mx = Math.round((b.x0 + b.x1) / 2 - light / 2) + light / 2;
  const my = Math.round((b.y0 + b.y1) / 2 - light / 2) + light / 2;

  const a = ARMS.get(ch);
  if (a) {
    const [u, r, d, l] = [+a[0], +a[1], +a[2], +a[3]];
    const gap = Math.max(light, Math.round(p.cw * 0.22));
    // how far past the centre an arm starts, so corners close
    const reach = Math.max(u, r, d, l) === 2 ? heavy / 2 : light / 2;
    const arm = (weight: number, dir: "u" | "r" | "d" | "l") => {
      if (!weight) return;
      const across = dir === "l" || dir === "r";
      const sign = dir === "r" || dir === "d" ? 1 : -1;
      const near = across ? mx : my;
      const mid = across ? my : mx;
      const far = across ? (sign > 0 ? b.x1 : b.x0) : sign > 0 ? b.y1 : b.y0;
      const line = (off: number, from: number, t: number) => {
        const s = Math.min(from, far),
          e = Math.max(from, far);
        if (across) ctx.fillRect(s, mid + off - t / 2, e - s, t);
        else ctx.fillRect(mid + off - t / 2, s, t, e - s);
      };
      if (weight < 3) return line(0, near - sign * reach, weight === 2 ? heavy : light);
      // double: each rail stops at the rail it meets
      const [before, after] = across ? [u, d] : [l, r];
      for (const side of [-1, 1]) {
        const same = side < 0 ? before : after;
        const other = side < 0 ? after : before;
        let start = -light / 2;
        if (same === 3) start = gap - light / 2;
        else if (other === 3) start = -gap - light / 2;
        line(side * gap, near + sign * start, light);
      }
    };
    arm(u, "u");
    arm(r, "r");
    arm(d, "d");
    arm(l, "l");
    return true;
  }

  const dash = DASHES[ch];
  if (dash) {
    const [n, isHeavy, vertical] = dash;
    const t = isHeavy ? heavy : light;
    const len = vertical ? b.y1 - b.y0 : b.x1 - b.x0;
    for (let i = 0; i < n; i++) {
      const s = Math.round(((i + 0.2) * len) / n),
        e = Math.max(1, Math.round((0.6 * len) / n));
      if (vertical) ctx.fillRect(mx - t / 2, b.y0 + s, t, e);
      else ctx.fillRect(b.x0 + s, my - t / 2, e, t);
    }
    return true;
  }

  ctx.lineWidth = light;
  ctx.lineCap = "butt";
  ctx.beginPath();
  const bend = (x: number, y: number) => {
    // a true quarter circle, then straight to the edge
    ctx.moveTo(x, my);
    ctx.arcTo(mx, my, mx, y, Math.min(Math.abs(x - mx), Math.abs(y - my)));
    ctx.lineTo(mx, y);
  };
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0,
    over = 0.5 / Math.hypot(w, h);
  switch (ch) {
    case "╭":
      bend(b.x1, b.y1);
      break;
    case "╮":
      bend(b.x0, b.y1);
      break;
    case "╯":
      bend(b.x0, b.y0);
      break;
    case "╰":
      bend(b.x1, b.y0);
      break;
    case "╱":
    case "╲":
    case "╳": {
      // half a pixel over the corner, so the next cell's stroke leaves no seam
      const ox = w * over,
        oy = h * over;
      if (ch !== "╲") {
        ctx.moveTo(b.x0 - ox, b.y1 + oy);
        ctx.lineTo(b.x1 + ox, b.y0 - oy);
      }
      if (ch !== "╱") {
        ctx.moveTo(b.x0 - ox, b.y0 - oy);
        ctx.lineTo(b.x1 + ox, b.y1 + oy);
      }
      break;
    }
    default:
      return false;
  }
  ctx.stroke();
  return true;
}

function block(p: Pen, ch: string, code: number, b: Box): boolean {
  const { ctx } = p;
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0;
  const rect = (x: number, y: number, x2: number, y2: number) => ctx.fillRect(x, y, x2 - x, y2 - y);
  if (ch === "▀") rect(b.x0, b.y0, b.x1, b.y0 + Math.round(h / 2));
  else if (code >= 0x2581 && code <= 0x2588) rect(b.x0, b.y0 + Math.round(h * (1 - (code - 0x2580) / 8)), b.x1, b.y1);
  else if (code >= 0x2589 && code <= 0x258f)
    rect(b.x0, b.y0, b.x0 + Math.max(1, Math.round((w * (0x2590 - code)) / 8)), b.y1);
  else if (ch === "▐") rect(b.x0 + Math.round(w / 2), b.y0, b.x1, b.y1);
  else if (ch === "▔") rect(b.x0, b.y0, b.x1, b.y0 + Math.max(1, Math.round(h / 8)));
  else if (ch === "▕") rect(b.x1 - Math.max(1, Math.round(w / 8)), b.y0, b.x1, b.y1);
  else if (ch in SHADES) {
    ctx.save();
    ctx.translate(b.x0, b.y0);
    ctx.fillStyle = screen(ctx, ch, String(ctx.fillStyle), w, h);
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  } else if (ch in QUADS) {
    const q = QUADS[ch];
    const mx = b.x0 + Math.round(w / 2),
      my = b.y0 + Math.round(h / 2);
    if (q & 1) rect(b.x0, b.y0, mx, my);
    if (q & 2) rect(mx, b.y0, b.x1, my);
    if (q & 4) rect(b.x0, my, mx, b.y1);
    if (q & 8) rect(mx, my, b.x1, b.y1);
  } else return false;
  return true;
}

function braille(p: Pen, bits: number, b: Box): void {
  const at = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 1],
    [1, 2],
    [0, 3],
    [1, 3],
  ];
  const r = Math.max(0.6, p.cw * 0.14);
  p.ctx.beginPath();
  at.forEach(([i, j], bit) => {
    if (!(bits & (1 << bit))) return;
    const x = b.x0 + ((i + 0.5) * (b.x1 - b.x0)) / 2,
      y = b.y0 + ((j + 0.5) * (b.y1 - b.y0)) / 4;
    p.ctx.moveTo(x + r, y);
    p.ctx.arc(x, y, r, 0, Math.PI * 2);
  });
  p.ctx.fill();
}

/* A shade is a dot screen with a whole, even number of dots to the cell, so no dot is
   ever cut and the screen runs on into the next cell. Kept as a tile: many cells use it. */
const screens = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();
function screen(ctx: CanvasRenderingContext2D, ch: string, colour: string, w: number, h: number): CanvasPattern {
  let mine = screens.get(ctx);
  if (!mine) screens.set(ctx, (mine = new Map()));
  const key = `${ch}${colour} ${w} ${h}`;
  let pattern = mine.get(key);
  if (!pattern) {
    const n = w >= 24 ? 6 : w >= 8 ? 4 : 2;
    const tile = document.createElement("canvas");
    tile.width = w;
    tile.height = h;
    const c = tile.getContext("2d")!;
    c.fillStyle = colour;
    const x = (i: number) => Math.round((i * w) / n),
      y = (j: number) => Math.round((j * h) / (2 * n));
    for (let j = 0; j < 2 * n; j++)
      for (let i = 0; i < n; i++) {
        if (SHADES[ch](i, j)) c.fillRect(x(i), y(j), x(i + 1) - x(i), y(j + 1) - y(j));
      }
    pattern = ctx.createPattern(tile, "repeat")!;
    if (mine.size > 60) mine.clear();
    mine.set(key, pattern);
  }
  return pattern;
}

/** Scan lines, arrows and geometric symbols. Everything is centred where the capitals are. */
function symbol(p: Pen, ch: string, b: Box): boolean {
  const { ctx } = p;
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0,
    t = stroke(p);
  // both centres on a pixel or both between two, or small discs come out oval
  const cx = (b.x0 + b.x1) / 2,
    cy = Math.floor((b.y0 + b.y1) / 2) + (cx % 1);

  const level = LEVELS[ch];
  if (level !== undefined) {
    ctx.fillRect(b.x0, Math.round(b.y0 + level * h - t / 2), w, t);
    return true;
  }

  const disc = (r: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  };
  const poly = (...pts: number[]) => {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) ctx.lineTo(cx + pts[i] * w, cy + pts[i + 1] * w);
    ctx.closePath();
  };
  const square = (side: number) => {
    // same parity as the cell, so both edges are on whole pixels
    let s = Math.max(2, Math.round(side * w));
    if ((s - w) % 2) s--;
    return { s, x: cx - s / 2, y: Math.round(cy - s / 2) };
  };
  ctx.lineWidth = t;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";

  switch (ch) {
    case "●":
      disc(w * 0.44);
      ctx.fill();
      return true;
    case "○":
      disc(w * 0.44 - t / 2);
      ctx.stroke();
      return true;
    case "◉":
    case "◎":
      disc(w * 0.5 - t / 2);
      ctx.stroke();
      disc(ch === "◉" ? w * 0.21 : w * 0.12);
      ctx.fill();
      return true;
    case "•":
      disc(w * 0.2);
      ctx.fill();
      return true;
    case "·":
      disc(w * 0.12);
      ctx.fill();
      return true;
    case "▲":
    case "△":
      poly(0, -0.42, 0.48, 0.42, -0.48, 0.42);
      break;
    case "▼":
    case "▽":
      poly(0, 0.42, 0.48, -0.42, -0.48, -0.42);
      break;
    case "►":
    case "▶":
    case "▷":
      poly(0.46, 0, -0.42, 0.46, -0.42, -0.46);
      break;
    case "◄":
    case "◀":
    case "◁":
      poly(-0.46, 0, 0.42, 0.46, 0.42, -0.46);
      break;
    case "◆":
    case "◇":
      poly(0, -0.48, 0.48, 0, 0, 0.48, -0.48, 0);
      break;
    case "■":
    case "▪": {
      const q = square(ch === "■" ? 0.84 : 0.46);
      ctx.fillRect(q.x, q.y, q.s, q.s);
      return true;
    }
    case "□":
    case "▦": {
      const thin = ch === "□" ? t : Math.max(1, Math.round(w * 0.08)),
        q = square(0.96);
      const lines = ch === "□" ? 1 : 3;
      for (let i = 0; i <= lines; i++) {
        const o = Math.round((i * (q.s - thin)) / lines);
        ctx.fillRect(q.x + o, q.y, thin, q.s);
        ctx.fillRect(q.x, q.y + o, q.s, thin);
      }
      return true;
    }
    case "→":
    case "←":
    case "↑":
    case "↓": {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate({ "→": 0, "↓": Math.PI / 2, "←": Math.PI, "↑": -Math.PI / 2 }[ch]);
      // centre the shaft on whole pixels
      if (ch === "→" || ch === "←") ctx.translate(0, (t % 2) / 2);
      ctx.beginPath();
      ctx.moveTo(-0.46 * w, 0);
      ctx.lineTo(0.42 * w, 0);
      ctx.moveTo(0.1 * w, -0.32 * w);
      ctx.lineTo(0.42 * w, 0);
      ctx.lineTo(0.1 * w, 0.32 * w);
      ctx.stroke();
      ctx.restore();
      return true;
    }
    case "≈":
      // one whole wave to a cell, so a row of them is water
      for (const y of [cy - w * 0.22, cy + w * 0.22]) {
        ctx.beginPath();
        ctx.moveTo(b.x0, y);
        ctx.bezierCurveTo(b.x0 + w * 0.36, y - w * 0.36, b.x0 + w * 0.64, y + w * 0.36, b.x1, y);
        ctx.stroke();
      }
      return true;
    default:
      return false;
  }
  if ("△▽▷◁◇".includes(ch)) {
    ctx.save();
    ctx.clip();
    ctx.lineWidth = t * 2;
    ctx.stroke();
    ctx.restore();
  } else ctx.fill();
  return true;
}

/** A character of a trace whose neighbours are known: it meets them at the cell's edges. */
function trace(p: Pen, ch: string, b: Box, { l, r }: Joins): boolean {
  const { ctx } = p;
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0,
    t = stroke(p);
  // the same whole-pixel heights the flat characters are drawn at
  const at = (v: number) => Math.round(b.y0 + v * h - t / 2) + t / 2;
  const mx = Math.round((b.x0 + b.x1) / 2 - t / 2) + t / 2;
  const level = LEVELS[ch];
  if (level !== undefined && (l ?? level) === level && (r ?? level) === level) {
    ctx.fillRect(b.x0, at(level) - t / 2, w, t);
    return true;
  }
  ctx.lineWidth = t;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  if (level !== undefined) {
    ctx.moveTo(b.x0, at(l ?? level));
    ctx.lineTo(mx, at(level));
    ctx.lineTo(b.x1, at(r ?? level));
  } else if (ch === "/" || ch === "\\") {
    const up = ch === "/";
    ctx.moveTo(b.x0, at(l ?? (up ? 0.9 : 0.1)));
    ctx.lineTo(b.x1, at(r ?? (up ? 0.1 : 0.9)));
  } else {
    const left = ch === "╯" || ch === "╮",
      up = ch === "╯" || ch === "╰";
    if (!left && ch !== "╭" && ch !== "╰") return false;
    const x = left ? b.x0 : b.x1,
      y = at((left ? l : r) ?? 0.5),
      end = up ? b.y0 : b.y1;
    ctx.moveTo(x, y);
    ctx.arcTo(mx, y, mx, end, Math.min(w / 2, Math.abs(end - y)));
    ctx.lineTo(mx, end);
  }
  ctx.stroke();
  return true;
}
