import type { Painter } from "../types";

/**
 * The Drake skin's pictures: the London night outside the window, the TV's idle picture and the
 * wall screen's re-theme. Procedural (no photos, no landmarks, no text), drawn on canvases.
 */

/** Small seeded generator, so the skyline is the same every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The window's sky dome. From the home camera the panes show about u 0.12..0.65, v 0.12..0.70 of
 * this picture; from the deck corner the view runs off the picture's left edge, which the
 * texture's clamp smears sideways, so the leftmost columns hold only the sky gradient and the
 * glow, no buildings (a smeared tower would be a horizontal streak).
 */
export const londonSky: Painter = (g, w, h) => {
  const R = rng(20261219);
  const H = (v: number) => v * h;
  // sky: blue-black, warming toward the horizon where the city's sodium light hangs in the haze
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#05080F");
  sky.addColorStop(0.3, "#0A1120");
  sky.addColorStop(0.5, "#141A2B");
  sky.addColorStop(0.6, "#2A2330");
  sky.addColorStop(0.68, "#4A2F28");
  sky.addColorStop(0.76, "#6A3D22");
  sky.addColorStop(1, "#2A1A12");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  // a thin high haze: a few long soft bands
  g.save();
  g.globalAlpha = 0.07;
  for (let i = 0; i < 5; i++) {
    const y = H(0.18 + R() * 0.3);
    const grad = g.createLinearGradient(0, y - 40, 0, y + 40);
    grad.addColorStop(0, "rgba(120,130,160,0)");
    grad.addColorStop(0.5, "rgba(120,130,160,1)");
    grad.addColorStop(1, "rgba(120,130,160,0)");
    g.fillStyle = grad;
    g.fillRect(0.05 * w, y - 40, 0.9 * w, 80);
  }
  g.restore();

  // a small cool moon, dim, high in the right pane
  {
    const mx = 0.565 * w;
    const my = H(0.2);
    const mr = h * 0.014;
    const halo = g.createRadialGradient(mx, my, 0, mx, my, mr * 7);
    halo.addColorStop(0, "rgba(170,180,200,0.16)");
    halo.addColorStop(1, "rgba(170,180,200,0)");
    g.fillStyle = halo;
    g.fillRect(mx - mr * 7, my - mr * 7, mr * 14, mr * 14);
    g.fillStyle = "#B9BFCB";
    g.beginPath();
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.fill();
  }

  // the skyline: three depths of towers between u 0.06 and 0.97, feet in the glow
  const base = 0.74;
  const x0 = 0.06 * w;
  const x1 = 0.97 * w;
  const fadeIn = (x: number) => Math.min(1, Math.max(0, (x - x0) / (0.05 * w)), Math.max(0, (x1 - x) / (0.03 * w)));
  type Tower = { x: number; w: number; top: number; cap: number; depth: number; red: boolean };
  const towers: Tower[] = [];
  const layers = [
    { n: 46, hmin: 0.03, hmax: 0.12, wmin: 0.012, wmax: 0.03, depth: 0 },
    { n: 30, hmin: 0.05, hmax: 0.2, wmin: 0.014, wmax: 0.032, depth: 1 },
    { n: 14, hmin: 0.04, hmax: 0.14, wmin: 0.02, wmax: 0.045, depth: 2 },
  ];
  for (const L of layers) {
    for (let i = 0; i < L.n; i++) {
      const tw = (L.wmin + R() * (L.wmax - L.wmin)) * w;
      const x = x0 + R() * (x1 - x0 - tw);
      const tall = R() < (L.depth === 1 ? 0.16 : 0.05);
      const top = base - (L.hmin + R() * (L.hmax - L.hmin)) * (tall ? 1.75 : 1);
      towers.push({ x, w: tw, top, cap: R(), depth: L.depth, red: false });
    }
  }
  // a cluster of the tallest, the ones that carry aviation lights, right of the mullion's shadow
  const cluster = [
    { u: 0.27, hh: 0.27, ww: 0.022 },
    { u: 0.305, hh: 0.33, ww: 0.026 },
    { u: 0.335, hh: 0.24, ww: 0.02 },
    { u: 0.49, hh: 0.3, ww: 0.024 },
    { u: 0.52, hh: 0.22, ww: 0.03 },
    { u: 0.6, hh: 0.26, ww: 0.018 },
  ];
  for (const c of cluster) towers.push({ x: c.u * w, w: c.ww * w, top: base - c.hh, cap: R(), depth: 1, red: true });

  const fill = ["#1B1D29", "#0F1019", "#08080D"];
  const lit = [0.18, 0.32, 0.4];
  for (const depth of [0, 1, 2]) {
    for (const t of towers) {
      if (t.depth !== depth) continue;
      const a = fadeIn(t.x + t.w / 2);
      if (a <= 0) continue;
      g.globalAlpha = a;
      g.fillStyle = fill[depth]!;
      const yTop = H(t.top);
      // the cap: flat, stepped, or tapering to a short mast
      g.beginPath();
      if (t.cap < 0.45) g.rect(t.x, yTop, t.w, H(base) - yTop + 4);
      else if (t.cap < 0.75) {
        g.rect(t.x, yTop + t.w * 0.25, t.w, H(base) - yTop);
        g.rect(t.x + t.w * 0.2, yTop, t.w * 0.6, t.w * 0.3);
      } else {
        g.moveTo(t.x, H(base) + 4);
        g.lineTo(t.x, yTop + t.w * 0.9);
        g.lineTo(t.x + t.w * 0.5, yTop);
        g.lineTo(t.x + t.w, yTop + t.w * 0.9);
        g.lineTo(t.x + t.w, H(base) + 4);
      }
      g.fill();
      // lit windows: a sparse grid of warm and cool points
      const cols = Math.max(2, Math.floor(t.w / 7));
      const rows = Math.floor((H(base) - yTop) / 9);
      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (R() > lit[depth]! * 0.45) continue;
          const warm = R() < 0.72;
          g.fillStyle = warm
            ? `rgba(255,${170 + Math.floor(R() * 40)},${90 + Math.floor(R() * 40)},${0.35 + R() * 0.45})`
            : `rgba(200,214,230,${0.25 + R() * 0.35})`;
          const wx = t.x + (c + 0.5) * (t.w / cols) - 1.5;
          const wy = yTop + t.w * 0.4 + r * 9;
          if (wy > H(base) - 6) continue;
          g.fillRect(wx, wy, 3, 4);
        }
      }
      // a faint warm reflection on the side that faces the glow
      const side = g.createLinearGradient(0, yTop, 0, H(base));
      side.addColorStop(0, "rgba(224,144,58,0)");
      side.addColorStop(1, `rgba(224,144,58,${0.1 + depth * 0.04})`);
      g.fillStyle = side;
      g.fillRect(t.x, yTop, t.w, H(base) - yTop);
      if (t.red) {
        // the aviation light: a small red point with a soft halo
        const cx = t.x + t.w / 2;
        const cy = yTop - 3;
        const halo = g.createRadialGradient(cx, cy, 0, cx, cy, 18);
        halo.addColorStop(0, "rgba(230,40,30,0.55)");
        halo.addColorStop(1, "rgba(230,40,30,0)");
        g.fillStyle = halo;
        g.fillRect(cx - 18, cy - 18, 36, 36);
        g.fillStyle = "#FF4A3A";
        g.fillRect(cx - 2, cy - 2, 4, 4);
      }
    }
  }
  g.globalAlpha = 1;
  // the street glow rising from below, over the towers' feet
  const glow = g.createLinearGradient(0, H(0.62), 0, H(0.86));
  glow.addColorStop(0, "rgba(224,144,58,0)");
  glow.addColorStop(0.6, "rgba(224,144,58,0.28)");
  glow.addColorStop(1, "rgba(150,80,30,0.5)");
  g.fillStyle = glow;
  g.fillRect(0, H(0.62), w, H(0.38));
  // and a fine wet haze (light rain) over everything below the tops
  g.globalAlpha = 0.05;
  for (let i = 0; i < 900; i++) {
    const x = (0.05 + R() * 0.9) * w;
    const y = H(0.35 + R() * 0.5);
    g.fillStyle = "#C8C0B8";
    g.fillRect(x, y, 1, 10 + R() * 18);
  }
  g.globalAlpha = 1;
  // the edges: a distant city as one dark mass under its glow (smeared sideways it stays a horizon)
  const edge = g.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, "#05080F");
  edge.addColorStop(0.3, "#0A1120");
  edge.addColorStop(0.5, "#141A2B");
  edge.addColorStop(0.6, "#3A2A2C");
  edge.addColorStop(0.655, "#6E4428");
  edge.addColorStop(0.67, "#151219");
  edge.addColorStop(0.8, "#0C0B10");
  edge.addColorStop(1, "#09080B");
  for (const [a, b] of [
    [0, 0.035],
    [0.965, 1],
  ] as const) {
    g.fillStyle = edge;
    g.fillRect(a * w, 0, (b - a) * w, h);
  }
  // and the bottom: the towers' feet in the dark under the glow
  const foot = g.createLinearGradient(0, H(0.78), 0, h);
  foot.addColorStop(0, "rgba(9,8,11,0)");
  foot.addColorStop(0.3, "rgba(9,8,11,0.85)");
  foot.addColorStop(1, "rgba(9,8,11,1)");
  g.fillStyle = foot;
  g.fillRect(0, H(0.78), w, h - H(0.78));
};

type Disc = { x: number; y: number; r: number; v: number; warm: boolean; a: number };
const discs: Disc[] = [];

/** The TV: an out-of-focus drive at night, sodium and white discs sliding right to left, dim. */
export const nightDrive: Painter = (g, w, h, info) => {
  if (!discs.length) {
    const R = rng(77);
    for (let i = 0; i < 26; i++)
      discs.push({
        x: R(),
        y: 0.25 + R() * 0.55,
        r: 0.04 + R() * 0.09,
        v: 0.02 + R() * 0.05,
        warm: R() < 0.7,
        a: 0.12 + R() * 0.2,
      });
  }
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "#050407";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "lighter";
  for (const d of discs) {
    if (!info.reducedMotion) d.x -= d.v * info.dt;
    if (d.x < -0.15) d.x = 1.15;
    const cx = d.x * w;
    const cy = d.y * h;
    const r = d.r * h;
    const grad = g.createRadialGradient(cx, cy, r * 0.75, cx, cy, r);
    const c = d.warm ? "224,144,58" : "220,226,235";
    grad.addColorStop(0, `rgba(${c},${d.a})`);
    grad.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-over";
};

/** The wall screen: its own dashboard, recoloured onyx and champagne (data and layout unchanged). */
export const champagneDash: Painter = (g, w, h, info) => {
  if (info.source) g.drawImage(info.source, 0, 0, w, h);
  g.globalCompositeOperation = "color";
  g.fillStyle = "#C9A15A";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "multiply";
  g.fillStyle = "#B8B0A8";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "source-over";
};
