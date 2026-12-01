/**
 * The TV's liminal levels, drawn in 2D canvas: one-point perspective corridors built from the
 * same few helpers. Original pictures in the "backrooms" manner; nothing is copied from a game.
 * `t` is elapsed seconds (a slow walk forward); every colour is a constant below.
 */

type G = CanvasRenderingContext2D;
type Pt = [number, number];

interface View {
  w: number;
  h: number;
  vx: number;
  vy: number;
}

/** A point on the near frame (u, v in 0..1 of the screen, may overshoot) pushed `z` deep. */
function at(view: View, u: number, v: number, z: number): Pt {
  const s = 1 / (1 + z);
  return [view.vx + (u * view.w - view.vx) * s, view.vy + (v * view.h - view.vy) * s];
}

function quad(g: G, pts: Pt[], fill: string | CanvasGradient): void {
  g.beginPath();
  g.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]![0], pts[i]![1]);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

function line(g: G, a: Pt, b: Pt, stroke: string, width = 1): void {
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.strokeStyle = stroke;
  g.lineWidth = width;
  g.stroke();
}

function lin(g: G, a: Pt, b: Pt, c0: string, c1: string): CanvasGradient {
  const gr = g.createLinearGradient(a[0], a[1], b[0], b[1]);
  gr.addColorStop(0, c0);
  gr.addColorStop(1, c1);
  return gr;
}

const FAR = 9;
/** Near edges sit a little outside the screen so the walls never show their start. */
const L = -0.08;
const R = 1.08;
const T = -0.08;
const B = 1.08;

interface Shell {
  wallNear: string;
  wallFar: string;
  floorNear: string;
  floorFar: string;
  ceilNear: string;
  ceilFar: string;
  end: string;
}

function shell(g: G, v: View, c: Shell): void {
  quad(g, [at(v, L, T, 0), at(v, R, T, 0), at(v, R, T, FAR), at(v, L, T, FAR)], lin(g, [0, 0], [0, v.vy], c.ceilNear, c.ceilFar));
  quad(g, [at(v, L, B, 0), at(v, R, B, 0), at(v, R, B, FAR), at(v, L, B, FAR)], lin(g, [0, v.h], [0, v.vy], c.floorNear, c.floorFar));
  quad(g, [at(v, L, T, 0), at(v, L, T, FAR), at(v, L, B, FAR), at(v, L, B, 0)], lin(g, [0, 0], [v.vx, 0], c.wallNear, c.wallFar));
  quad(g, [at(v, R, T, 0), at(v, R, T, FAR), at(v, R, B, FAR), at(v, R, B, 0)], lin(g, [v.w, 0], [v.vx, 0], c.wallNear, c.wallFar));
  quad(g, [at(v, L, T, FAR), at(v, R, T, FAR), at(v, R, B, FAR), at(v, L, B, FAR)], c.end);
}

/** Depths of repeating things (every `step`), walking forward at `speed`; nearest first. */
function depths(t: number, step: number, speed: number, from = 0.05): number[] {
  const out: number[] = [];
  const shift = (t * speed) % step;
  for (let z = step - shift; z < FAR; z += step) if (z > from) out.push(z);
  return out;
}

function vignette(g: G, v: View, strength: number): void {
  const vg = g.createRadialGradient(v.vx, v.vy, v.h * 0.2, v.w / 2, v.h / 2, v.w * 0.66);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, `rgba(4,4,3,${strength})`);
  g.fillStyle = vg;
  g.fillRect(0, 0, v.w, v.h);
}

// --- 0: the yellow office ---------------------------------------------------------------------
function office(g: G, v: View, t: number): void {
  shell(g, v, {
    wallNear: '#6f6226', wallFar: '#b5a348', floorNear: '#4d431b', floorFar: '#857433',
    ceilNear: '#77704a', ceilFar: '#b9b17c', end: '#a39340',
  });
  // wallpaper seams and ceiling grid
  for (const z of depths(t, 0.5, 0.11)) {
    const a = 0.1 + 0.25 / (1 + z);
    line(g, at(v, L, T, z), at(v, L, B, z), `rgba(70,60,20,${a})`);
    line(g, at(v, R, T, z), at(v, R, B, z), `rgba(70,60,20,${a})`);
    line(g, at(v, L, T, z), at(v, R, T, z), `rgba(60,56,36,${a})`);
  }
  // fluorescent panels down the middle of the ceiling
  for (const z of depths(t, 1.5, 0.11)) {
    quad(g, [at(v, 0.36, T, z), at(v, 0.64, T, z), at(v, 0.64, T, z + 0.42), at(v, 0.36, T, z + 0.42)], '#fbf6cf');
  }
  // skirting, and an opening off to the left at the far end
  line(g, at(v, L, B, 0), at(v, L, B, FAR), 'rgba(40,34,10,0.7)', 2);
  line(g, at(v, R, B, 0), at(v, R, B, FAR), 'rgba(40,34,10,0.7)', 2);
  const a = at(v, 0.12, 0.3, FAR);
  const b = at(v, 0.42, B, FAR);
  g.fillStyle = '#3d3616';
  g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  vignette(g, v, 0.55);
}

// --- 1: the pool rooms --------------------------------------------------------------------------
function pool(g: G, v: View, t: number): void {
  shell(g, v, {
    wallNear: '#7d9194', wallFar: '#c4d2d0', floorNear: '#1f6f86', floorFar: '#7fd0d6',
    ceilNear: '#869596', ceilFar: '#ccd5d1', end: '#d2dbd5',
  });
  const grout = (a: number) => `rgba(70,96,104,${a})`;
  // tiles: rings across, and lines running away on walls and ceiling
  for (const z of depths(t, 0.34, 0.07)) {
    const a = 0.08 + 0.3 / (1 + z);
    line(g, at(v, L, T, z), at(v, L, B, z), grout(a));
    line(g, at(v, R, T, z), at(v, R, B, z), grout(a));
    line(g, at(v, L, T, z), at(v, R, T, z), grout(a));
  }
  for (let i = 1; i < 7; i++) {
    const k = T + ((B - T) * i) / 7;
    line(g, at(v, L, k, 0), at(v, L, k, FAR), grout(0.22));
    line(g, at(v, R, k, 0), at(v, R, k, FAR), grout(0.22));
    const u = L + ((R - L) * i) / 7;
    line(g, at(v, u, T, 0), at(v, u, T, FAR), grout(0.2));
  }
  // water: slow bright ripples lying on the floor plane
  for (const z of depths(t, 0.45, 0.07)) {
    const wob = 0.02 * Math.sin(t * 0.8 + z * 5);
    const p0 = at(v, L, B, z + wob);
    const p1 = at(v, R, B, z - wob);
    line(g, p0, p1, `rgba(215,250,250,${0.12 + 0.3 / (1 + z)})`, 1.5);
  }
  // a round doorway and the light beyond it
  const c = at(v, 0.5, 0.56, FAR);
  const r = (at(v, 0.72, 0.5, FAR)[0] - at(v, 0.28, 0.5, FAR)[0]) / 2;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(c[0], c[1], r, Math.PI, 0);
  g.lineTo(c[0] + r, c[1] + r * 1.1);
  g.lineTo(c[0] - r, c[1] + r * 1.1);
  g.closePath();
  g.fill();
  vignette(g, v, 0.42);
}

// --- 2: the concrete corridor with one light --------------------------------------------------
function concrete(g: G, v: View, t: number): void {
  shell(g, v, {
    wallNear: '#0b0c0d', wallFar: '#1d1f20', floorNear: '#090909', floorFar: '#161718',
    ceilNear: '#070708', ceilFar: '#141516', end: '#030303',
  });
  for (const z of depths(t, 0.8, 0.05)) {
    const a = 0.25 / (1 + z);
    line(g, at(v, L, T, z), at(v, L, B, z), `rgba(60,62,64,${a})`);
    line(g, at(v, R, T, z), at(v, R, B, z), `rgba(60,62,64,${a})`);
  }
  // the one lamp, a fixed way down the corridor, and what it lights
  const zl = 1.5;
  const lamp = at(v, 0.5, T, zl);
  const pool = at(v, 0.5, B, zl);
  const rad = v.h * 0.55;
  const cone = g.createRadialGradient(lamp[0], lamp[1] + 4, 2, lamp[0], (lamp[1] + pool[1]) / 2, rad);
  cone.addColorStop(0, 'rgba(236,224,180,0.85)');
  cone.addColorStop(0.25, 'rgba(180,168,128,0.3)');
  cone.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = cone;
  g.fillRect(0, 0, v.w, v.h);
  g.fillStyle = 'rgba(200,190,150,0.28)';
  g.beginPath();
  g.ellipse(pool[0], pool[1], v.w * 0.16, v.h * 0.035, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff6d2';
  g.fillRect(lamp[0] - 5, lamp[1], 10, 4);
  vignette(g, v, 0.7);
}

// --- 3: the hotel hallway ------------------------------------------------------------------------
function hotel(g: G, v: View, t: number): void {
  shell(g, v, {
    wallNear: '#4a3524', wallFar: '#b08d5e', floorNear: '#4a0d10', floorFar: '#a3262a',
    ceilNear: '#3d3226', ceilFar: '#9c8a6c', end: '#7a5d3c',
  });
  // dark wainscot along both walls
  for (const u of [L, R]) {
    quad(g, [at(v, u, 0.72, 0), at(v, u, 0.72, FAR), at(v, u, B, FAR), at(v, u, B, 0)], 'rgba(40,22,14,0.62)');
  }
  // carpet: a gold border and chevrons
  for (const u of [0.1, 0.9]) line(g, at(v, u, B, 0), at(v, u, B, FAR), 'rgba(214,170,84,0.75)', 1.5);
  for (const z of depths(t, 0.36, 0.1)) {
    const a = 0.2 + 0.5 / (1 + z);
    const mid = at(v, 0.5, B, z + 0.14);
    g.beginPath();
    g.moveTo(...at(v, 0.14, B, z));
    g.lineTo(mid[0], mid[1]);
    g.lineTo(...at(v, 0.86, B, z));
    g.strokeStyle = `rgba(214,170,84,${a})`;
    g.lineWidth = 1.2;
    g.stroke();
  }
  // doors and sconces, alternating sides
  for (const z of depths(t, 1.2, 0.1)) {
    for (const side of [L, R]) {
      const zz = z + (side === L ? 0 : 0.6);
      if (zz > FAR - 0.7) continue;
      quad(g, [at(v, side, 0.26, zz), at(v, side, 0.26, zz + 0.42), at(v, side, B, zz + 0.42), at(v, side, B, zz)], '#2c1a10');
      const s = at(v, side === L ? L + 0.01 : R - 0.01, 0.2, zz + 0.62);
      const glow = g.createRadialGradient(s[0], s[1], 0, s[0], s[1], 26 / (1 + zz));
      glow.addColorStop(0, 'rgba(255,214,140,0.9)');
      glow.addColorStop(1, 'rgba(255,190,110,0)');
      g.fillStyle = glow;
      g.fillRect(s[0] - 30, s[1] - 30, 60, 60);
    }
  }
  vignette(g, v, 0.6);
}

// --- 4: the parking level -----------------------------------------------------------------------
function parking(g: G, v: View, t: number): void {
  const vv = { ...v, vy: v.h * 0.4 };
  shell(g, vv, {
    wallNear: '#1b1d1f', wallFar: '#4b4f52', floorNear: '#232527', floorFar: '#5e6164',
    ceilNear: '#17191a', ceilFar: '#44484a', end: '#2b2e30',
  });
  // strip lights running away, in two rows
  for (const u of [0.28, 0.72]) {
    for (const z of depths(t, 0.9, 0.12)) {
      line(g, at(vv, u, T + 0.04, z), at(vv, u, T + 0.04, z + 0.45), `rgba(226,240,236,${0.5 + 0.4 / (1 + z)})`, Math.max(1, 3 / (1 + z)));
    }
  }
  // bays painted on the floor, and columns
  for (const z of depths(t, 0.6, 0.12)) {
    const a = 0.25 + 0.4 / (1 + z);
    line(g, at(vv, L, B, z), at(vv, 0.22, B, z), `rgba(214,190,70,${a})`, 1.4);
    line(g, at(vv, 0.78, B, z), at(vv, R, B, z), `rgba(214,190,70,${a})`, 1.4);
  }
  for (const z of depths(t, 1.8, 0.12, 0.2)) {
    for (const u of [0.2, 0.8]) {
      const w = 0.07;
      quad(g, [at(vv, u - w, T, z), at(vv, u + w, T, z), at(vv, u + w, B, z), at(vv, u - w, B, z)], lin(g, at(vv, u - w, 0, z), at(vv, u + w, 0, z), '#34373a', '#1a1c1e'));
      quad(g, [at(vv, u - w, 0.74, z), at(vv, u + w, 0.74, z), at(vv, u + w, 0.86, z), at(vv, u - w, 0.86, z)], 'rgba(214,190,70,0.55)');
    }
  }
  // a green exit sign at the far end
  const e = at(vv, 0.56, 0.3, FAR);
  const glow = g.createRadialGradient(e[0], e[1], 0, e[0], e[1], 22);
  glow.addColorStop(0, 'rgba(120,255,170,0.8)');
  glow.addColorStop(1, 'rgba(60,220,120,0)');
  g.fillStyle = glow;
  g.fillRect(e[0] - 24, e[1] - 24, 48, 48);
  g.fillStyle = '#c8ffd8';
  g.fillRect(e[0] - 5, e[1] - 2, 10, 4);
  vignette(g, vv, 0.6);
}

export const LEVEL_NAMES = ['LEVEL 0', 'LEVEL 37', 'LEVEL 3', 'LEVEL 5', 'LEVEL 1'] as const;
const DRAW = [office, pool, concrete, hotel, parking] as const;
export const LEVEL_COUNT = DRAW.length;

/** Draws level `index` at elapsed time `t`. The vanishing point drifts a few pixels, very slowly. */
export function drawLevel(g: G, index: number, t: number, w: number, h: number): void {
  const view: View = {
    w,
    h,
    vx: w * (0.5 + 0.02 * Math.sin((2 * Math.PI * t) / 23)),
    vy: h * (0.47 + 0.012 * Math.cos((2 * Math.PI * t) / 31)),
  };
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  DRAW[((index % DRAW.length) + DRAW.length) % DRAW.length]!(g, view, t);
}
