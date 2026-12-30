import { MONO_FAMILY, READ_FAMILY, UI_FAMILY } from "@/lib/fonts";
import type { Block, ReadDoc } from "./content";

/**
 * Typesetting for in-world reading. A document is set into pages (columns) in layout units: every
 * page is 1000 units tall, its width follows the surface it lies on. The result is a list of
 * positioned lines and boxes, drawn twice from the same numbers: into a canvas (the page's
 * texture, seen while it moves) and as positioned DOM text laid over the page at rest
 * (components/room/Sheet.tsx), so the two line up and the resting text is as sharp as the page.
 */

export type Theme = "paper" | "screen";
export type FontKey = "serif" | "serifItalic" | "serifMedium" | "sans" | "mono";
export type Ink = "ink" | "soft" | "accent" | "faint";

export const PAGE_H = 1000;

export interface Run {
  text: string;
  x: number;
  /** Top of the line box and its height (DOM), and the alphabetic baseline (canvas). */
  top: number;
  lh: number;
  base: number;
  font: FontKey;
  size: number;
  ink: Ink;
  /** Width as measured, for links and underlines. */
  w: number;
  href?: string;
}

export interface PageBox {
  kind: "image" | "redact";
  x: number;
  y: number;
  w: number;
  h: number;
  src?: string;
  alt?: string;
  /** Natural size of the image (cover fit). */
  nw?: number;
  nh?: number;
}

export interface Page {
  w: number;
  h: number;
  runs: Run[];
  boxes: PageBox[];
  /** 1-based number of this page in the document. */
  number: number;
}

export interface LayoutOptions {
  /** Page width in units (height is PAGE_H). */
  w: number;
  /** Type size multiplier. */
  scale?: number;
  /** Honour soft breaks (the page is one of two side by side). */
  twoUp?: boolean;
  /** Leave room for a page number at the foot. */
  folio?: boolean;
}

export const INK: Record<Theme, Record<Ink | "paper", string>> = {
  paper: { paper: "#f1e9d8", ink: "#221b15", soft: "#5f5246", accent: "#9b3f24", faint: "#968a7b" },
  screen: { paper: "#0c1411", ink: "#e4eee8", soft: "#9cb2a8", accent: "#86d8b6", faint: "#5d7068" },
};

export function fontFamily(f: FontKey): string {
  if (f === "sans") return UI_FAMILY;
  if (f === "mono") return MONO_FAMILY;
  return READ_FAMILY;
}

export function fontCss(f: FontKey, size: number): string {
  const style = f === "serifItalic" ? "italic" : "normal";
  const weight = f === "serifMedium" ? 500 : f === "sans" ? 500 : 400;
  return `${style} ${weight} ${size}px ${fontFamily(f)}`;
}

// --- measuring --------------------------------------------------------------------------------

const REF = 100;
let ctx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number>();
const metricCache = new Map<FontKey, { a: number; d: number }>();

function measureCtx(): CanvasRenderingContext2D {
  if (!ctx) ctx = document.createElement("canvas").getContext("2d")!;
  return ctx;
}

/** Forget measurements (the faces arrived after a first layout). */
export function resetMeasure(): void {
  widthCache.clear();
  metricCache.clear();
}

function measure(text: string, f: FontKey, size: number): number {
  const key = `${f}|${text}`;
  let w = widthCache.get(key);
  if (w === undefined) {
    const c = measureCtx();
    c.font = fontCss(f, REF);
    w = c.measureText(text).width;
    widthCache.set(key, w);
  }
  return (w * size) / REF;
}

/** Font ascent and descent (fractions of the size), as CSS lays a line box out. */
export function fontMetrics(f: FontKey): { a: number; d: number } {
  let m = metricCache.get(f);
  if (!m) {
    const c = measureCtx();
    c.font = fontCss(f, REF);
    const tm = c.measureText("Hg");
    const a = (tm.fontBoundingBoxAscent ?? REF * 0.9) / REF;
    const d = (tm.fontBoundingBoxDescent ?? REF * 0.25) / REF;
    m = { a, d };
    metricCache.set(f, m);
  }
  return m;
}

function baseline(top: number, lh: number, f: FontKey, size: number): number {
  const { a, d } = fontMetrics(f);
  return top + (lh - (a + d) * size) / 2 + a * size;
}

function wrap(text: string, f: FontKey, size: number, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (!line || measure(next, f, size) <= width) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// --- setting ----------------------------------------------------------------------------------

interface Style {
  font: FontKey;
  size: number;
  lh: number;
  ink: Ink;
  /** Space after the block, in lines of this style. */
  after: number;
}

function styles(
  k: number,
): Record<"title" | "line" | "lead" | "body" | "bullet" | "label" | "value" | "link" | "folio", Style> {
  return {
    title: { font: "serifMedium", size: 50 * k, lh: 54 * k, ink: "ink", after: 0.28 },
    line: { font: "serifItalic", size: 23 * k, lh: 32 * k, ink: "soft", after: 1.15 },
    lead: { font: "serif", size: 26 * k, lh: 37 * k, ink: "ink", after: 0.55 },
    body: { font: "serif", size: 23.5 * k, lh: 34 * k, ink: "ink", after: 0.6 },
    bullet: { font: "serif", size: 23.5 * k, lh: 33 * k, ink: "ink", after: 0.32 },
    label: { font: "sans", size: 17 * k, lh: 34 * k, ink: "soft", after: 0 },
    value: { font: "serif", size: 25 * k, lh: 36 * k, ink: "ink", after: 0.55 },
    link: { font: "sans", size: 18 * k, lh: 30 * k, ink: "accent", after: 0 },
    folio: { font: "serif", size: 17 * k, lh: 24 * k, ink: "faint", after: 0 },
  };
}

export function layoutDoc(doc: ReadDoc, o: LayoutOptions): Page[] {
  const k = o.scale ?? 1;
  const S = styles(k);
  const W = o.w;
  const padX = Math.max(46 * k, W * 0.095);
  const padTop = 78 * k;
  const footer = (o.folio ? 58 : 34) * k + (doc.link ? 44 * k : 0) * 0;
  const x0 = padX;
  const x1 = W - padX;
  const width = x1 - x0;
  const y1 = PAGE_H - padTop * 0.85 - footer;

  const pages: Page[] = [];
  let page: Page = { w: W, h: PAGE_H, runs: [], boxes: [], number: 1 };
  let y = padTop;
  const newPage = () => {
    pages.push(page);
    page = { w: W, h: PAGE_H, runs: [], boxes: [], number: pages.length + 1 };
    y = padTop;
  };
  const pushLine = (text: string, s: Style, x = x0, href?: string) => {
    if (y + s.lh > y1 && (page.runs.length || page.boxes.length)) newPage();
    page.runs.push({
      text,
      x,
      top: y,
      lh: s.lh,
      base: baseline(y, s.lh, s.font, s.size),
      font: s.font,
      size: s.size,
      ink: s.ink,
      w: measure(text, s.font, s.size),
      href,
    });
    y += s.lh;
  };
  const gap = (s: Style) => {
    if (y > padTop + 1) y += s.after * s.lh;
  };

  const setBlock = (b: Block) => {
    switch (b.t) {
      case "title": {
        for (const l of wrap(b.text, S.title.font, S.title.size, width)) pushLine(l, S.title);
        gap(S.title);
        break;
      }
      case "line": {
        if (!b.text) break;
        for (const l of wrap(b.text, S.line.font, S.line.size, width)) pushLine(l, S.line);
        gap(S.line);
        break;
      }
      case "para": {
        const s = b.lead ? S.lead : S.body;
        const lines = wrap(b.text, s.font, s.size, width);
        // no lone first line at a page's foot
        if (lines.length > 1 && y + 2 * s.lh > y1) newPage();
        for (const l of lines) pushLine(l, s);
        gap(s);
        break;
      }
      case "bullets": {
        const s = S.bullet;
        const indent = s.size * 1.15;
        for (const item of b.items) {
          const lines = wrap(item, s.font, s.size, width - indent);
          // an item stays on one page
          if (y + s.lh * lines.length > y1) newPage();
          page.runs.push({
            text: "–",
            x: x0,
            top: y,
            lh: s.lh,
            base: baseline(y, s.lh, s.font, s.size),
            font: s.font,
            size: s.size,
            ink: "faint",
            w: measure("–", s.font, s.size),
          });
          lines.forEach((l) => pushLine(l, s, x0 + indent));
          y += s.after * s.lh;
        }
        y += 0.35 * s.lh;
        break;
      }
      case "links": {
        for (const item of b.items) {
          if (y + S.value.lh > y1) newPage();
          // one line each, the name folded in: no labels stacked over the links
          pushLine(`${item.label} \u2014 ${item.value}`, { ...S.value, ink: "accent" }, x0, item.href);
          y += S.value.after * S.value.lh;
        }
        break;
      }
      case "image": {
        const room = y1 - y;
        let h = Math.min((width * b.h) / b.w, PAGE_H * 0.5);
        if (room < Math.min(h, 170 * k)) {
          newPage();
          h = Math.min(h, y1 - y);
        } else h = Math.min(h, room);
        y += 8 * k;
        page.boxes.push({ kind: "image", x: x0, y, w: width, h, src: b.src, alt: b.alt, nw: b.w, nh: b.h });
        y += h + 24 * k;
        break;
      }
      case "redact": {
        const s = S.body;
        for (const w of b.widths) {
          if (y + s.lh > y1) newPage();
          if (w) page.boxes.push({ kind: "redact", x: x0, y: y + s.lh * 0.2, w: (width * w) / 100, h: s.lh * 0.6 });
          y += s.lh;
        }
        break;
      }
      case "break": {
        if (b.soft && !o.twoUp) {
          y += S.body.lh * 0.6;
          break;
        }
        if (page.runs.length || page.boxes.length) newPage();
        break;
      }
    }
  };

  for (const b of doc.blocks) setBlock(b);

  if (doc.link) {
    const s = S.link;
    const text = `${doc.link.label} →`;
    if (y + s.lh * 1.6 > y1) newPage();
    // at the foot of the last page, above the folio
    const top = y1 - s.lh + 8 * k;
    page.runs.push({
      text,
      x: x0,
      top,
      lh: s.lh,
      base: baseline(top, s.lh, s.font, s.size),
      font: s.font,
      size: s.size,
      ink: s.ink,
      w: measure(text, s.font, s.size),
      href: doc.link.href,
    });
  }
  pages.push(page);

  if (o.folio) {
    const s = S.folio;
    for (const p of pages) {
      const text = String(p.number);
      const w = measure(text, s.font, s.size);
      const top = PAGE_H - padTop * 0.62 - s.lh;
      // the outer corner: left pages (odd numbers sit on the left in a spread) on the left
      const x = o.twoUp && p.number % 2 === 1 ? x0 : x1 - w;
      p.runs.push({
        text,
        x,
        top,
        lh: s.lh,
        base: baseline(top, s.lh, s.font, s.size),
        font: s.font,
        size: s.size,
        ink: s.ink,
        w,
      });
    }
  }
  return pages;
}

/** Ask for the reading faces and wait (briefly) until they can be measured. */
export async function fontsReady(timeoutMs = 2500): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const loads = (["serif", "serifItalic", "serifMedium", "sans"] as FontKey[]).map((f) =>
    document.fonts.load(fontCss(f, 24), "Aa").catch(() => []),
  );
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, timeoutMs))]);
}
