import type { Project } from "@/lib/projects";
import { INK } from "./books";
import { blotches, canvas, css, PAPER, type Faces, type RGB } from "./paint";

/*
  The inside of a project book: the project set as a small printed book, page by page.

  Page 0 is the first right-hand page (the front of the first leaf), page 1 its back (a left-hand
  page once turned), and so on. Everything comes from lib/projects.ts (the /builds log where it
  exists, else the summary and bullets): the title, what it is, the photos, what he built, the
  hardest part, the one number. Nothing is invented and nothing marked TODO is shown.

  Each page is a canvas at PAGE_PX, sized to the book's page (0.158 x 0.239 m), so the type is
  crisp when the open book fills the view. `text` carries the same words for screen readers.
*/

export const PAGE_PX = { w: 1000, h: 1512 };
const INKC: RGB = [46, 40, 34];
const SOFT: RGB = [92, 80, 68];

type Op =
  | { k: "text"; s: string; x: number; y: number; font: string; color: RGB; align?: CanvasTextAlign }
  | { k: "rule"; x: number; y: number; w: number; color: RGB }
  | { k: "img"; img: HTMLImageElement; x: number; y: number; w: number; h: number };

export type Page = { canvas: HTMLCanvasElement; text: string };

function load(src: string) {
  return new Promise<HTMLImageElement | null>((res) => {
    const im = new Image();
    im.decoding = "async";
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = src;
  });
}

export async function paintProjectPages(p: Project, f: Faces, seed: number): Promise<Page[]> {
  const log = p.log;
  const what = log?.what ?? p.summary;
  const built = log?.built;
  const bullets = built ? [] : p.bullets;
  const photos = await Promise.all((log?.photos ?? []).map(async (ph) => ({ ...ph, img: await load(ph.src) })));

  const { w: W, h: H } = PAGE_PX;
  const top = H * 0.1, bottom = H * 0.9;
  const cw = W * 0.75;
  const measure = canvas(8, 8).getContext("2d")!;
  const BODY = 42, LH = BODY * 1.5;
  const bodyFont = `400 ${BODY}px ${f.body}`;

  const pages: { ops: Op[]; text: string[] }[] = [];
  let y = 0;
  const page = () => pages[pages.length - 1];
  const newPage = () => {
    pages.push({ ops: [], text: [] });
    y = top;
  };
  const x0 = () => ((pages.length - 1) % 2 === 0 ? W * 0.14 : W * 0.1); // wider gutter on the inner side
  const ensure = (h: number) => {
    if (y + h > bottom) newPage();
  };

  const para = (s: string, font = bodyFont, lh = LH, color = INKC) => {
    measure.font = font;
    const words = s.split(/\s+/);
    let line = "";
    const flush = () => {
      ensure(lh);
      page().ops.push({ k: "text", s: line, x: x0(), y: y + lh * 0.78, font, color });
      y += lh;
      line = "";
    };
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (measure.measureText(t).width > cw && line) {
        flush();
        line = w;
      } else line = t;
    }
    if (line) flush();
    page().text.push(s);
    y += lh * 0.55;
  };

  const heading = (s: string) => {
    const size = 56;
    ensure(size * 1.4 + LH * 3); // keep a heading with at least a few lines of its text
    y += size * 0.35;
    page().ops.push({ k: "text", s, x: x0(), y: y + size, font: `italic 400 ${size}px ${f.display}`, color: INKC });
    page().text.push(s);
    y += size * 1.55;
  };

  // the title page
  newPage();
  {
    const size = 96;
    measure.font = `400 ${size}px ${f.display}`;
    const words = p.title.split(" ");
    const lines: string[] = [];
    let line = "";
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (measure.measureText(t).width > cw && line) {
        lines.push(line);
        line = w;
      } else line = t;
    }
    lines.push(line);
    y = H * 0.17;
    for (const l of lines) {
      page().ops.push({ k: "text", s: l, x: x0(), y: y + size, font: `400 ${size}px ${f.display}`, color: INKC });
      y += size * 1.12;
    }
    page().text.push(p.title);
    y += size * 0.5;
    page().ops.push({ k: "rule", x: x0(), y, w: W * 0.12, color: INK.ember });
    y += LH * 1.4;
  }
  para(what);

  // photos, as plates
  for (const ph of photos) {
    if (!ph.img) continue;
    const maxH = (bottom - top) * 0.72;
    let w = cw, h = (cw * ph.h) / ph.w;
    if (h > maxH) {
      h = maxH;
      w = (h * ph.w) / ph.h;
    }
    ensure(h + LH);
    y += LH * 0.3;
    page().ops.push({ k: "img", img: ph.img, x: x0() + (cw - w) / 2, y, w, h });
    page().text.push(`Photo: ${ph.alt}`);
    y += h + LH;
  }

  if (built || bullets.length) {
    heading("What I built");
    if (built) para(built);
    for (const b of bullets) para(b);
  }
  if (log?.hardest) {
    heading("The hardest part");
    para(log.hardest);
  }
  if (log?.number) {
    const size = 150;
    ensure(size + LH * 2);
    y += LH * 0.5;
    page().ops.push({ k: "text", s: log.number.value, x: x0(), y: y + size * 0.8, font: `400 ${size}px ${f.display}`, color: INK.ember });
    y += size;
    para(log.number.label, `italic 400 ${BODY}px ${f.body}`, LH, SOFT);
    page().text.push(`${log.number.value} ${log.number.label}`);
  }
  if (p.award) {
    y += LH * 0.4;
    para(p.award, `italic 400 ${BODY}px ${f.body}`, LH, SOFT);
  }
  if (pages.length % 2) pages.push({ ops: [], text: [] }); // the back of the last leaf

  return pages.map((pg, i) => ({ canvas: render(pg.ops, i, seed), text: pg.text.join("\n\n") }));
}

function render(ops: Op[], i: number, seed: number) {
  const { w: W, h: H } = PAGE_PX;
  const c = canvas(W, H);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = css(PAPER);
  ctx.fillRect(0, 0, W, H);
  blotches(ctx, W, H, seed * 31 + i, 5, [176, 146, 104], 0.14);
  const right = i % 2 === 0;
  // the gutter: shade along the spine side
  const gx = right ? 0 : W;
  const g = ctx.createLinearGradient(gx, 0, right ? W * 0.12 : W * 0.88, 0);
  g.addColorStop(0, "rgba(70,48,24,0.32)");
  g.addColorStop(1, "rgba(70,48,24,0)");
  ctx.fillStyle = g;
  ctx.fillRect(right ? 0 : W * 0.88, 0, W * 0.12, H);
  ctx.textBaseline = "alphabetic";
  for (const op of ops) {
    if (op.k === "text") {
      ctx.font = op.font;
      ctx.fillStyle = css(op.color, 0.94);
      ctx.textAlign = op.align ?? "left";
      ctx.fillText(op.s, op.x, op.y);
    } else if (op.k === "rule") {
      ctx.fillStyle = css(op.color);
      ctx.fillRect(op.x, op.y, op.w, 3);
    } else {
      ctx.save();
      ctx.filter = "sepia(0.18) saturate(0.9) contrast(0.96)";
      ctx.drawImage(op.img, op.x, op.y, op.w, op.h);
      ctx.restore();
      ctx.strokeStyle = "rgba(60,44,30,0.35)";
      ctx.lineWidth = 2;
      ctx.strokeRect(op.x, op.y, op.w, op.h);
    }
  }
  return c;
}
