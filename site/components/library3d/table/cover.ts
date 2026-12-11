import type { BookSpec } from "../books";
import { canvas, css, lines, type Faces, type RGB } from "../paint";

/*
  The bindings: one series, two colours.

  Every book is bound the same way, as a publisher's series is: plain matte cloth, the title in
  Playfair set high on the front board with wide margins, a short ember rule under it, and nothing
  else. The projects are deep navy cloth lettered in cream; "Beyond the Lab" is warm cream cloth
  lettered in navy. The spine carries the title alone. The weave of the cloth comes from the
  bookbinding textures (TableScene.tsx); the atlas is only colour.
*/

export const NAVY: RGB = [33, 49, 80];
export const NAVY_INK: RGB = [22, 34, 58];
export const CREAM: RGB = [222, 210, 186];
export const CREAM_INK: RGB = [241, 233, 220];
export const EMBER: RGB = [217, 119, 63];

export const clothOf = (group: 0 | 1): RGB => (group === 0 ? NAVY : CREAM);
const inkOf = (group: 0 | 1): RGB => (group === 0 ? CREAM_INK : NAVY_INK);

function setSpacing(ctx: CanvasRenderingContext2D, v: string) {
  (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = v;
}

/**
  The binding's atlas for book.glb v3 (plan/reviews/library-assets-v3.md): left to right the back
  board (u 0 to 0.425), the spine (0.425 to 0.575) and the front board (0.575 to 1), the head at
  the top (flipY false). Returns the colour and the title's type size as a fraction of the cover's
  height.
*/
export const ATLAS = { back: 0.425, front: 0.575 };
export function paintBookAtlas(b: BookSpec, f: Faces, group: 0 | 1) {
  const H = 1360, W = 2048;
  const cloth = clothOf(group);
  const ink = inkOf(group);
  const c = canvas(W, H);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = css(cloth);
  ctx.fillRect(0, 0, W, H);
  const F0 = W * ATLAS.front, B1 = W * ATLAS.back;
  // the spine is round: a touch darker toward its edges
  const sg = ctx.createLinearGradient(B1, 0, F0, 0);
  sg.addColorStop(0, "rgba(0,0,0,0.16)");
  sg.addColorStop(0.5, "rgba(0,0,0,0)");
  sg.addColorStop(1, "rgba(0,0,0,0.16)");
  ctx.fillStyle = sg;
  ctx.fillRect(B1, 0, F0 - B1, H);
  // the hinge: a faint groove a little in from the spine on the front board
  const gx = F0 + (W - F0) * 0.06;
  const hg = ctx.createLinearGradient(gx - 10, 0, gx + 14, 0);
  hg.addColorStop(0, "rgba(0,0,0,0)");
  hg.addColorStop(0.5, "rgba(0,0,0,0.14)");
  hg.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = hg;
  ctx.fillRect(gx - 10, 0, 24, H);

  // the title: high on the board, set flush left inside wide margins
  const fw = W - F0;
  const ml = F0 + fw * 0.16, mr = W - fw * 0.12;
  const width = mr - ml;
  // a hyphenated word is only broken at its hyphen when that buys a clearly larger size
  const whole = b.title;
  const split = b.title.replace(/-(?=\w)/g, "- ");
  const max = fw * 0.14;
  const fitAt = (n: number, words: string) => {
    let sz = max;
    ctx.font = `500 ${sz}px ${f.display}`;
    let l = lines(ctx, words, width, n);
    while (Math.max(...l.map((x) => ctx.measureText(x).width)) > width && sz > 12) {
      sz *= 0.97;
      ctx.font = `500 ${sz}px ${f.display}`;
      l = lines(ctx, words, width, n);
    }
    return { sz, l };
  };
  setSpacing(ctx, "-0.01em");
  const choose = (words: string) => {
    const fits = [1, 2, 3, 4, 5].map((n) => fitAt(n, words));
    const best = Math.max(...fits.map((x) => x.sz));
    return fits.find((x) => x.sz >= best * 0.9)!;
  };
  const a = choose(whole);
  const h = split === whole ? a : choose(split);
  const pick = h.sz > a.sz * 1.3 ? h : a;
  const size = pick.sz;
  const ls = pick.l.map((l) => l.replace(/- /g, "-"));
  const lh = size * 1.12;
  const y0 = H * 0.14 + size;
  ctx.font = `500 ${size}px ${f.display}`;
  ctx.fillStyle = css(ink);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ls.forEach((l, k) => ctx.fillText(l, ml, y0 + k * lh));
  // the one mark: a short ember rule under the title
  ctx.fillStyle = css(EMBER);
  ctx.fillRect(ml + size * 0.04, y0 + (ls.length - 1) * lh + size * 0.62, fw * 0.085, Math.max(4, H * 0.0045));

  // the spine: the title alone, reading head to tail
  const sw = F0 - B1;
  let ss = sw * 0.26;
  const room = H * 0.7;
  ctx.font = `500 ${ss}px ${f.display}`;
  while (ctx.measureText(b.title).width > room && ss > 10) {
    ss *= 0.95;
    ctx.font = `500 ${ss}px ${f.display}`;
  }
  ctx.save();
  ctx.translate(B1 + sw / 2, H * 0.09);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = css(ink);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(b.title, 0, 0);
  ctx.restore();
  return { canvas: c, titleFrac: size / H };
}
