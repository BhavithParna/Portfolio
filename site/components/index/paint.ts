import type { Channel } from "./channels";

/* The words on the glass, in the site's Playfair with its outline echo, and the set's own channel number. */

const W = 1280,
  H = 960;
const CREAM = "#f6eee1";
const face = (v: string, fallback: string) =>
  `${getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fallback}, ${fallback}`;

export const fontsReady = () =>
  Promise.all([
    document.fonts.load(`600 100px ${face("--font-playfair", "Georgia")}`, "Aa"),
    document.fonts.load(`500 50px ${face("--font-newsreader", "Georgia")}`, "Aa"),
  ]).catch(() => undefined);

/** break into the fewest lines that fit, keeping them as even as possible */
function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(" ");
  const fit = (lim: number) => {
    const out: string[] = [];
    let line = "";
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (line && g.measureText(t).width > lim) {
        out.push(line);
        line = w;
      } else line = t;
    }
    out.push(line);
    return out;
  };
  const n = fit(max).length;
  let best = fit(max);
  for (let lim = max; lim > max * 0.45; lim -= 12) {
    const f = fit(lim);
    if (f.length > n || f.some((l) => g.measureText(l).width > lim)) break;
    best = f;
  }
  return best;
}

export function paintTitle(ch: Channel, big: boolean, line?: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const playfair = face("--font-playfair", "Georgia"),
    news = face("--font-newsreader", "Georgia");
  const sub = line ?? ch.dates;
  const x = 92,
    max = W - x * 2,
    bottom = H - 92;
  const subSize = big ? 74 : 50;
  const lead = 1.06;
  let size = big ? 180 : 168;
  let lines: string[] = [];
  for (; size > 60; size -= 2) {
    g.font = `600 ${size}px ${playfair}`;
    lines = wrap(g, ch.title, max);
    const wide = lines.some((l) => g.measureText(l).width > max);
    if (!wide && lines.length * size * lead <= (big ? 300 : 246)) break;
  }
  g.textBaseline = "alphabetic";
  g.lineJoin = "round";
  g.letterSpacing = "-0.01em";
  let y = bottom - (sub ? subSize * 1.45 : 0) - (lines.length - 1) * size * lead - size * 0.06;
  const step = Math.max(8, size * 0.085);
  for (const l of lines) {
    g.globalAlpha = 0.42;
    g.lineWidth = 3;
    g.strokeStyle = CREAM;
    g.strokeText(l, x + step, y + step);
    g.globalAlpha = 1;
    g.fillStyle = CREAM;
    g.fillText(l, x, y);
    y += size * lead;
  }
  if (sub) {
    g.letterSpacing = "0px";
    g.font = `500 ${subSize}px ${news}`;
    g.fillStyle = CREAM;
    let t = sub;
    while (g.measureText(t).width > max && t.length > 4) t = `${t.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
    g.fillText(t, x + 3, bottom);
  }
  return c;
}

/* seven segments, with the dark ones just visible behind the glass */
const SEG: Record<string, string> = {
  0: "abcdef",
  1: "bc",
  2: "abged",
  3: "abgcd",
  4: "fgbc",
  5: "afgcd",
  6: "afgedc",
  7: "abc",
  8: "abcdefg",
  9: "abcdfg",
};
export function paintDigits(c: HTMLCanvasElement, n: number) {
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  const h = 74,
    w = 42,
    t = 9,
    top = (c.height - h) / 2;
  const text = String(n).padStart(2, " ");
  const poly = (p: number[][], on: boolean) => {
    g.beginPath();
    p.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
    g.closePath();
    g.fillStyle = on ? "#ff8a45" : "#1f120c";
    g.fill();
  };
  [...text].forEach((d, i) => {
    const ox = c.width - 36 - (2 - i) * (w + 20) + 14;
    const sk = (x: number, y: number) => [ox + x + (h - y) * 0.09, top + y];
    const on = SEG[d] ?? "";
    const hz = (y: number) => [
      sk(3, y),
      sk(3 + t / 2, y - t / 2),
      sk(w - 3 - t / 2, y - t / 2),
      sk(w - 3, y),
      sk(w - 3 - t / 2, y + t / 2),
      sk(3 + t / 2, y + t / 2),
    ];
    const vt = (x: number, a: number, b: number) => [
      sk(x, a + 2),
      sk(x + t / 2, a + 2 + t / 2),
      sk(x + t / 2, b - 2 - t / 2),
      sk(x, b - 2),
      sk(x - t / 2, b - 2 - t / 2),
      sk(x - t / 2, a + 2 + t / 2),
    ];
    const m = h / 2,
      e = t / 2;
    poly(hz(e), on.includes("a"));
    poly(vt(w, e, m), on.includes("b"));
    poly(vt(w, m, h - e), on.includes("c"));
    poly(hz(h - e), on.includes("d"));
    poly(vt(0, m, h - e), on.includes("e"));
    poly(vt(0, e, m), on.includes("f"));
    poly(hz(m), on.includes("g"));
  });
}
