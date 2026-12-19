import { INK, type BookSpec } from "./books";

/*
  Cover, spine and page maps for one book, drawn on a canvas in the room's book style
  (room-src/lib/prints.py: _draw_spine, _draw_cloth, _draw_titlepage): woven cloth, rubbed pale at
  the head, tail and joints, a few stains; the title in a serif running up the spine between
  thin paired rules; the cover stamped with the title and a blind frame; a cream first page.

  UV layout (room-src/scripts/export_library_book.py):
    cover  the whole map is the front board (left edge = hinge); u 0.01..0.05 is plain cloth,
           used by every other cloth face
    spine  the spine wrap, left = back board, right = front board, title reads bottom to top
    pages  u 0..0.74 the first page, 0.76..0.78 the endpaper, 0.80..1 the page edges
*/

export type RGB = [number, number, number];
export const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const PALE: RGB = [196, 184, 160];

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Soft blotches: a tiny random grid drawn large with smoothing on. */
export function blotches(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, cells: number, color: RGB, alpha: number) {
  const r = rng(seed);
  const gw = cells, gh = Math.max(2, Math.round((cells * h) / w));
  const g = canvas(gw, gh);
  const gx = g.getContext("2d")!;
  const img = gx.createImageData(gw, gh);
  for (let i = 0; i < gw * gh; i++) {
    const v = r();
    img.data[i * 4] = color[0];
    img.data[i * 4 + 1] = color[1];
    img.data[i * 4 + 2] = color[2];
    img.data[i * 4 + 3] = Math.max(0, v - 0.55) * 2.2 * 255 * alpha;
  }
  gx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(g, 0, 0, w, h);
}

/** Cloth: weave, grain, warm stains, and the cloth rubbed pale along the given edges. */
function cloth(ctx: CanvasRenderingContext2D, w: number, h: number, base: RGB, seed: number, rubX: boolean) {
  ctx.fillStyle = css(base);
  ctx.fillRect(0, 0, w, h);
  blotches(ctx, w, h, seed, 5, mix(base, [20, 12, 6], 0.55), 0.35);
  blotches(ctx, w, h, seed + 11, 14, mix(base, PALE, 0.5), 0.18);
  // weave and grain
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const r = rng(seed + 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const k = 1 + 0.05 * ((x & 1) - 0.5) + 0.05 * ((y & 1) - 0.5) + 0.06 * (r() - 0.5);
      d[i] *= k;
      d[i + 1] *= k;
      d[i + 2] *= k;
    }
  }
  ctx.putImageData(img, 0, 0);
  // rubbed head and tail, and the joints
  const pale = css(mix(base, PALE, 0.6), 0.55);
  const clear = css(mix(base, PALE, 0.6), 0);
  const e = Math.max(6, h * 0.022);
  let g = ctx.createLinearGradient(0, 0, 0, e);
  g.addColorStop(0, pale);
  g.addColorStop(1, clear);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, e);
  g = ctx.createLinearGradient(0, h, 0, h - e);
  g.addColorStop(0, pale);
  g.addColorStop(1, clear);
  ctx.fillStyle = g;
  ctx.fillRect(0, h - e, w, e);
  if (rubX) {
    const s = Math.max(3, w * 0.06);
    g = ctx.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, css(mix(base, PALE, 0.5), 0.35));
    g.addColorStop(1, clear);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, h);
    g = ctx.createLinearGradient(w, 0, w - s, 0);
    g.addColorStop(0, css(mix(base, PALE, 0.5), 0.35));
    g.addColorStop(1, clear);
    ctx.fillStyle = g;
    ctx.fillRect(w - s, 0, s, h);
  }
}

/** Split a title into at most `max` balanced lines that fit `width`. */
export function lines(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  if (ctx.measureText(text).width <= width) return [text];
  const words = text.split(" ");
  let best: string[] = [text];
  let bestW = Infinity;
  const tryN = (n: number) => {
    // greedy-balanced: every split of words into n parts (titles are short)
    const rec = (start: number, left: number, acc: string[]) => {
      if (left === 1) {
        const parts = [...acc, words.slice(start).join(" ")];
        const m = Math.max(...parts.map((p) => ctx.measureText(p).width));
        if (m < bestW) {
          bestW = m;
          best = parts;
        }
        return;
      }
      for (let i = start + 1; i <= words.length - left + 1; i++) rec(i, left - 1, [...acc, words.slice(start, i).join(" ")]);
    };
    rec(0, n, []);
  };
  for (let n = 2; n <= Math.min(max, words.length); n++) {
    tryN(n);
    if (bestW <= width) break;
  }
  return best;
}

export type Faces = { display: string; body: string };

/** The spine map, `res` px across the wrap. The title's font size in px of the map ends up in
 *  `canvas.dataset.font` (VoidScene measures the lettering on screen from it). */
export function paintSpine(b: BookSpec, f: Faces, i: number, res = 160, maxLines = 2) {
  const W = res, H = Math.round((b.h / b.t) * res * 0.855); // the rounded wrap is about 1.17 x t of cloth
  const px = res / 160;
  const c = canvas(W, H);
  const ctx = c.getContext("2d")!;
  cloth(ctx, W, H, b.cloth, 40 + i * 7, true);
  if (b.band) {
    // a cloth band down the middle of the spine (the old "Something to Stare At")
    ctx.fillStyle = css(b.band, 0.95);
    ctx.fillRect(W * 0.38, 0, W * 0.24, H);
    ctx.fillStyle = css(mix(b.band, [0, 0, 0], 0.4), 0.5);
    ctx.fillRect(W * 0.38, 0, 2 * px, H);
    ctx.fillRect(W * 0.62 - 2 * px, 0, 2 * px, H);
  }
  const ink = INK[b.ink];
  const tink = INK[b.titleInk ?? b.ink];
  const rule = b.emberRule ? INK.ember : ink;
  const soft = mix(b.cloth, ink, 0.72);
  // paired rules across the spine at the head and the tail
  const x0 = W * 0.17, x1 = W * 0.83;
  for (const [y, wpx, col] of [
    [H * 0.045, 2.6 * px, rule],
    [H * 0.058, 1.2 * px, soft],
    [H * 0.955, 2.6 * px, rule],
    [H * 0.942, 1.2 * px, soft],
  ] as [number, number, RGB][]) {
    ctx.fillStyle = css(col, 0.92);
    ctx.fillRect(x0, y - wpx / 2, x1 - x0, wpx);
  }
  if (!b.title) return c;
  // the title, running up the spine
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 2);
  const room = H * 0.76;
  let size = W * 0.3;
  ctx.font = `500 ${size}px ${f.display}`;
  let ls = lines(ctx, b.title, room, 2);
  if (ls.length > 1) {
    size = W * 0.235;
    ctx.font = `500 ${size}px ${f.display}`;
    ls = lines(ctx, b.title, room, 2);
  }
  const fit = () => {
    while (Math.max(...ls.map((l) => ctx.measureText(l).width)) > room && size > 10 * px) {
      size *= 0.94;
      ctx.font = `500 ${size}px ${f.display}`;
    }
  };
  fit();
  if (maxLines >= 3 && ls.length === 2 && size < W * 0.2) {
    // a long title set in three shorter lines comes out larger
    const two = { ls, size };
    size = W * 0.2;
    ctx.font = `500 ${size}px ${f.display}`;
    ls = lines(ctx, b.title, room, 3);
    fit();
    if (size <= two.size) ({ ls, size } = two);
    ctx.font = `500 ${size}px ${f.display}`;
  }
  ctx.fillStyle = css(tink, 0.95);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lh = size * 1.08;
  ls.forEach((l, k) => ctx.fillText(l, 0, (k - (ls.length - 1) / 2) * lh + size * 0.04));
  ctx.restore();
  c.dataset.font = String(size);
  c.dataset.slug = b.slug;
  return c;
}

export function paintCover(b: BookSpec, f: Faces, i: number) {
  const W = 448, H = Math.round((448 * b.h) / (b.d - 0.012));
  const c = canvas(W, H);
  const ctx = c.getContext("2d")!;
  cloth(ctx, W, H, b.cloth, 80 + i * 5, false);
  // the hinge groove a little in from the spine
  const gx = W * 0.075;
  ctx.fillStyle = css(mix(b.cloth, [0, 0, 0], 0.35), 0.7);
  ctx.fillRect(gx, 0, 3, H);
  ctx.fillStyle = css(mix(b.cloth, PALE, 0.35), 0.35);
  ctx.fillRect(gx + 3, 0, 2, H);
  // a blind-stamped frame
  const m = W * 0.14, mt = H * 0.06;
  ctx.strokeStyle = css(mix(b.cloth, [0, 0, 0], 0.3), 0.7);
  ctx.lineWidth = 2;
  ctx.strokeRect(m, mt, W - m - W * 0.07, H - 2 * mt);
  ctx.strokeStyle = css(mix(b.cloth, PALE, 0.3), 0.25);
  ctx.lineWidth = 1;
  ctx.strokeRect(m + 2, mt + 2, W - m - W * 0.07, H - 2 * mt);
  if (!b.title) return c;
  // the title, stamped in the ink, in the upper third
  const ink = INK[b.titleInk ?? b.ink];
  const cx = (m + W - W * 0.07) / 2;
  const width = (W - m - W * 0.07) * 0.8;
  let size = W * 0.1;
  ctx.font = `500 ${size}px ${f.display}`;
  let ls = lines(ctx, b.title, width, 4);
  while (Math.max(...ls.map((l) => ctx.measureText(l).width)) > width && size > 12) {
    size *= 0.92;
    ctx.font = `500 ${size}px ${f.display}`;
    ls = lines(ctx, b.title, width, 4);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let y = H * 0.24;
  for (const l of ls) {
    ctx.fillStyle = css(mix(b.cloth, [0, 0, 0], 0.4), 0.55);
    ctx.fillText(l, cx + 1, y + 1.5);
    ctx.fillStyle = css(ink, 0.95);
    ctx.fillText(l, cx, y);
    y += size * 1.16;
  }
  ctx.fillStyle = css(b.emberRule ? INK.ember : ink, 0.9);
  ctx.fillRect(cx - W * 0.06, y - size * 0.35, W * 0.12, 2.5);
  return c;
}

export const PAPER: RGB = [222, 211, 186];

export function paintPages(b: BookSpec, i: number) {
  // the first page is u 0..0.74 of the map; sized so it keeps the page's aspect
  const pw = b.d - 0.012, ph = b.h - 0.006;
  const TW = 420, TH = Math.round((TW * ph) / pw);
  const W = Math.round(TW / 0.74), H = TH;
  const c = canvas(W, H);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = css(PAPER);
  ctx.fillRect(0, 0, W, H);
  blotches(ctx, TW, H, 120 + i, 6, [170, 140, 100], 0.16);
  // the last page of the book (the leaves turn over onto the cover): a small ember rule, the end
  ctx.fillStyle = css(INK.ember, 0.85);
  ctx.fillRect(TW / 2 - TW * 0.05, H * 0.5, TW * 0.1, 2);
  // the gutter shadow along the hinge side
  const g = ctx.createLinearGradient(0, 0, TW * 0.08, 0);
  g.addColorStop(0, "rgba(60,40,20,0.25)");
  g.addColorStop(1, "rgba(60,40,20,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, TW * 0.08, H);
  // endpaper: a deeper toned paper
  ctx.fillStyle = css(mix(PAPER, [196, 176, 140], 0.5));
  ctx.fillRect(W * 0.755, 0, W * 0.03, H);
  // page edges: fine lines across u
  const x0 = Math.floor(W * 0.795);
  const r = rng(7 + i);
  for (let x = x0; x < W; x++) {
    const k = 0.86 + r() * 0.16;
    ctx.fillStyle = css([PAPER[0] * k, PAPER[1] * k, PAPER[2] * k * 0.97]);
    ctx.fillRect(x, 0, 1, H);
  }
  return c;
}

/*
  The plain books' spines (the instanced fillers, Scene.tsx). Drawn on a neutral grey cloth that
  the instance colour tints; the gilt and the paper labels are coloured, and the shader keeps
  coloured texels as they are (Scene.tsx, tintKeep), so the gold stays gold on every cloth.
  Six designs, the kinds an old library shelf is made of. The "lettering" is abstract: short
  gilt strokes that read as a title from across the room and say nothing up close.
*/
export const FILLER_VARIANTS = 6;
const GILT: RGB = [200, 160, 78];
const GILT_DIM: RGB = [150, 116, 58];
const LABEL: RGB = [226, 210, 170];

export function paintFillerSpine(v: number) {
  const W = 128, H = 768;
  const c = canvas(W, H);
  const ctx = c.getContext("2d")!;
  cloth(ctx, W, H, [196, 196, 196], 300 + v * 13, true);
  const r = rng(900 + v * 7);
  const rule = (y: number, h: number, col: RGB, x0 = W * 0.12, x1 = W * 0.88) => {
    ctx.fillStyle = css(col, 0.95);
    ctx.fillRect(x0, y, x1 - x0, h);
  };
  const letters = (cy: number, rows: number, col: RGB, maxW = W * 0.6) => {
    for (let i = 0; i < rows; i++) {
      const w = maxW * (0.45 + r() * 0.55);
      const y = cy + (i - (rows - 1) / 2) * 13;
      // a word is a run of thin strokes, like letters too small to read
      let x = (W - w) / 2;
      ctx.fillStyle = css(col, 0.9);
      while (x < (W + w) / 2) {
        const word = 10 + r() * 26;
        const end = Math.min(x + word, (W + w) / 2);
        for (let lx = x; lx < end; lx += 3 + r() * 1.5) ctx.fillRect(lx, y - 3 - r() * 1.5, 1.6, 6 + r() * 2);
        ctx.fillRect(x, y + 3.4, end - x, 0.8);
        x = end + 5 + r() * 3;
      }
    }
  };
  const dark: RGB = [40, 40, 40];
  switch (v % FILLER_VARIANTS) {
    case 0: // gilt rules at head and tail
      rule(H * 0.05, 3, GILT);
      rule(H * 0.065, 1.5, GILT_DIM);
      rule(H * 0.95, 3, GILT);
      rule(H * 0.935, 1.5, GILT_DIM);
      letters(H * 0.2, 2, GILT);
      break;
    case 1: // raised bands
      for (let i = 0; i < 5; i++) {
        const y = H * (0.12 + i * 0.18);
        ctx.fillStyle = css([0, 0, 0], 0.35);
        ctx.fillRect(0, y + 6, W, 6);
        ctx.fillStyle = css([255, 255, 255], 0.16);
        ctx.fillRect(0, y, W, 6);
        rule(y - 7, 2, GILT);
        rule(y + 16, 2, GILT);
      }
      letters(H * 0.21, 2, GILT, W * 0.55);
      break;
    case 2: // a dark leather label with gilt lettering
      ctx.fillStyle = css(dark, 0.95);
      ctx.fillRect(W * 0.1, H * 0.14, W * 0.8, H * 0.13);
      ctx.strokeStyle = css(GILT, 0.9);
      ctx.lineWidth = 2;
      ctx.strokeRect(W * 0.14, H * 0.15, W * 0.72, H * 0.11);
      letters(H * 0.205, 3, GILT, W * 0.5);
      rule(H * 0.9, 2, GILT);
      break;
    case 3: // half leather: dark head and tail panels
      ctx.fillStyle = css(dark, 0.85);
      ctx.fillRect(0, 0, W, H * 0.12);
      ctx.fillRect(0, H * 0.88, W, H * 0.12);
      rule(H * 0.12, 3, GILT, 0, W);
      rule(H * 0.88 - 3, 3, GILT, 0, W);
      letters(H * 0.3, 2, GILT_DIM, W * 0.55);
      break;
    case 4: // a paper label, inked
      ctx.fillStyle = css(LABEL, 0.97);
      ctx.fillRect(W * 0.16, H * 0.1, W * 0.68, H * 0.12);
      letters(H * 0.16, 3, [70, 52, 36], W * 0.44);
      break;
    default: // plain, one thin gilt band near the foot
      rule(H * 0.86, 2, GILT_DIM);
      rule(H * 0.875, 2, GILT_DIM);
      break;
  }
  return c;
}
