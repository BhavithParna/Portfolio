import type { Painter } from "../types";

/**
 * Rain on the window glass, painted as a colour layer over the panes (overlay mode 'color').
 * Original code, written for this room.
 *
 * What is on the glass:
 * - a film of fine spray (micro-droplets) that greys the view a little, thin at the top and heavier
 *   low down and in the corners, uneven, with a fine speckle;
 * - beads: drops of many sizes, scattered unevenly (loose clusters, more low on the pane); new ones
 *   land every so often and merge when they land on each other; the smallest dry away;
 * - runners: now and then a heavy bead lets go and runs down stick-slip (it stalls, lurches, wanders
 *   sideways in short straight-ish runs), swallowing the beads and the spray in its path. It leaves a
 *   clear channel through the spray that slowly fogs over again, and sheds small beads behind it,
 *   until it is too small to move.
 *
 * Each drop is drawn as a small lens of the night outside: the sky behind it seen upside down and
 * squeezed (sampled from the skin's own sky picture, mapped onto the panes roughly as the home view
 * sees them), a dark rim where the water's edge turns the light away, a light crescent low inside it
 * (the brighter horizon, upside down) and a small soft highlight near the top. The engine's 'refract'
 * mode would bend the real backdrop, but once a wave has settled it bends the room's own (warm) sky
 * instead of the skin's, so the drops paint their own view. With reduced motion the pane is still.
 */

interface Bead {
  x: number;
  y: number;
  r: number;
  /** 0..1, fades in when it lands */
  a: number;
}

interface Runner {
  x: number;
  y: number;
  r: number;
  vy: number;
  /** sideways slope of the current run (dx per dy) */
  slope: number;
  /** pixels left in the current run */
  run: number;
  /** seconds of stall left */
  stall: number;
  /** pixels until the next shed bead */
  shed: number;
}

/** The sky picture as linear RGB floats (rows top first). */
export interface SkyData {
  w: number;
  h: number;
  px: Float32Array;
}

export interface Rain {
  painter: Painter;
  /** The sky the drops show (call once its picture has loaded). */
  setSky(sky: SkyData): void;
  /** The backdrop's brightness (the room's sky material colour), so drops match the view behind. */
  setStrength(k: number): void;
}

/** Seconds for a cleared channel to fog over again. */
const REFOG = 45;
// pane (u right, v up, 0..1 over both panes) -> sky picture (s right, t down): fitted to the home view
const S0 = 0.5;
const U0 = 0.73;
const SU = 0.468;
const T0 = 0.245;
const V0 = 0.8;
const TV = 0.586;

function mulberry(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// linear 0..1 -> sRGB byte
const LUT = new Uint8Array(4097);
for (let i = 0; i <= 4096; i++) {
  const x = i / 4096;
  LUT[i] = Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
}
const enc = (x: number) => LUT[x <= 0 ? 0 : x >= 1 ? 4096 : Math.round(x * 4096)]!;

/** Smooth value noise on a coarse lattice (for the spray's unevenness). */
function valueNoise(rnd: () => number, gw: number, gh: number) {
  const g = Float32Array.from({ length: (gw + 1) * (gh + 1) }, () => rnd());
  return (u: number, v: number) => {
    const x = u * gw;
    const y = v * gh;
    const x0 = Math.min(gw - 1, Math.floor(x));
    const y0 = Math.min(gh - 1, Math.floor(y));
    let fx = x - x0;
    let fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const i = y0 * (gw + 1) + x0;
    const a = g[i]! + (g[i + 1]! - g[i]!) * fx;
    const b = g[i + gw + 1]! + (g[i + gw + 2]! - g[i + gw + 1]!) * fx;
    return a + (b - a) * fy;
  };
}

export function makeRain(seed = 7): Rain {
  const rnd = mulberry(seed);
  let W = 0;
  let H = 0;
  let beads: Bead[] = [];
  let runners: Runner[] = [];
  /** spray density (static) and how much of it is there now (1 = all, 0 = wiped) */
  let spray: Float32Array | null = null;
  let wipe: Float32Array | null = null;
  /** spray colour, linear rgb per pixel (rebuilt when the sky changes) */
  let sprayCol: Float32Array | null = null;
  let buf: ImageData | null = null;
  // composited picture: linear r, g, b and alpha (straight), "over"
  let acc: Float32Array | null = null;
  let sky: SkyData | null = null;
  let strength = 1;
  let last = -1;
  let clock = 0;
  let nextLand = 0;
  let nextRun = 0;
  let refogDue = 0;
  const col = new Float32Array(3);

  /** The sky (linear, times the backdrop's strength) seen at pane point (u, v). */
  function skyAt(u: number, v: number, out: Float32Array) {
    if (!sky) {
      const k = Math.max(0, Math.min(1, v));
      out[0] = (0.012 + (1 - k) * 0.05) * strength;
      out[1] = (0.02 + (1 - k) * 0.06) * strength;
      out[2] = (0.05 + (1 - k) * 0.08) * strength;
      return;
    }
    const s = S0 + (u - U0) * SU;
    const t = T0 + (V0 - v) * TV;
    const fx = Math.max(0, Math.min(sky.w - 1.001, s * sky.w - 0.5));
    const fy = Math.max(0, Math.min(sky.h - 1.001, t * sky.h - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const ax = fx - x0;
    const ay = fy - y0;
    const p = sky.px;
    const i00 = (y0 * sky.w + x0) * 3;
    const i10 = i00 + 3;
    const i01 = i00 + sky.w * 3;
    const i11 = i01 + 3;
    for (let c = 0; c < 3; c++) {
      const top = p[i00 + c]! + (p[i10 + c]! - p[i00 + c]!) * ax;
      const bot = p[i01 + c]! + (p[i11 + c]! - p[i01 + c]!) * ax;
      out[c] = (top + (bot - top) * ay) * strength;
    }
  }

  /** clustered positions: a few loose clumps plus a bias toward the bottom of the pane */
  const clumps = Array.from({ length: 8 }, () => [rnd(), 0.2 + rnd() * 0.8, 0.06 + rnd() * 0.16]);
  const place = (): [number, number] => {
    if (rnd() < 0.5) {
      const c = clumps[Math.floor(rnd() * clumps.length)]!;
      const ang = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * c[2]!;
      return [(c[0]! + Math.cos(ang) * d) * W, (c[1]! + Math.sin(ang) * d * 0.8) * H];
    }
    return [rnd() * W, Math.pow(rnd(), 0.75) * H];
  };
  const beadSize = () => {
    const u = rnd();
    if (u < 0.6) return 0.8 + rnd() * 1.4;
    if (u < 0.9) return 2.2 + rnd() * 2.2;
    return 4.4 + rnd() * 2.6;
  };

  function land(fresh: boolean) {
    const [x, y] = place();
    const r = beadSize();
    for (const b of beads) {
      const dx = b.x - x;
      const dy = b.y - y;
      if (dx * dx + dy * dy < (b.r + r) * (b.r + r)) {
        b.r = Math.min(7.5, Math.cbrt(b.r * b.r * b.r + r * r * r));
        return;
      }
    }
    beads.push({ x, y, r, a: fresh ? 0 : 1 });
  }

  function startRunner() {
    // the heaviest of a few random beads lets go
    let best: Bead | null = null;
    for (let k = 0; k < 16 && beads.length; k++) {
      const b = beads[Math.floor(rnd() * beads.length)]!;
      if (b.y < H * 0.8 && (!best || b.r > best.r)) best = b;
    }
    if (!best || best.r < 3.4) {
      // nothing heavy enough: one swells (water gathering) and goes
      best = beads.length ? beads[Math.floor(rnd() * beads.length)]! : null;
      if (!best || best.y > H * 0.75) return;
      best.r = Math.max(best.r, 4.2 + rnd() * 2);
    }
    beads.splice(beads.indexOf(best), 1);
    runners.push({
      x: best.x,
      y: best.y,
      r: best.r,
      vy: 0,
      slope: (rnd() - 0.5) * 0.5,
      run: 8 + rnd() * 30,
      stall: 0.3 + rnd() * 0.8,
      shed: 4 + rnd() * 8,
    });
  }

  function init(w: number, h: number) {
    W = w;
    H = h;
    beads = [];
    runners = [];
    const area = (w * h) / (896 * 764);
    for (let i = 0; i < 420 * area; i++) land(false);
    spray = new Float32Array(w * h);
    wipe = new Float32Array(w * h).fill(1);
    const coarse = valueNoise(rnd, 7, 6);
    const fine = valueNoise(rnd, 40, 34);
    const blobs = Array.from({ length: 22 }, () => {
      const left = rnd() < 0.5;
      return [left ? rnd() * 0.3 : 1 - rnd() * 0.3, 0.78 + rnd() * 0.26, 0.06 + rnd() * 0.1];
    });
    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        let m = 0;
        for (const b of blobs) {
          const dx = (u - b[0]!) / b[2]!;
          const dy = (v - b[1]!) / (b[2]! * 0.7);
          const e = dx * dx + dy * dy;
          if (e < 9) m += Math.exp(-e);
        }
        const corner = Math.max(0, 1 - Math.min(u, 1 - u) / 0.34) * Math.max(0, (v - 0.62) / 0.38);
        // thin everywhere, heavier low down, heaviest in the bottom corners; uneven, speckled
        let d = 0.15 + 0.24 * Math.pow(v, 1.5) + Math.min(1, m * 0.4) * corner * 0.38;
        d *= 0.7 + 0.6 * coarse(u, v);
        d *= 0.8 + 0.4 * fine(u, v);
        d *= 0.72 + 0.56 * rnd();
        spray[y * w + x] = Math.min(0.75, d);
      }
    }
    sprayCol = null;
  }

  /** The spray's colour: the view behind softened and lifted (it scatters the light that reaches it). */
  function buildSprayCol() {
    sprayCol = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) {
      const v = 1 - (y + 0.5) / H;
      for (let x = 0; x < W; x += 4) {
        skyAt((x + 2) / W, v + 0.02, col);
        const r = col[0]! * 1.45 + 0.004 * strength;
        const g = col[1]! * 1.45 + 0.005 * strength;
        const b = col[2]! * 1.45 + 0.007 * strength;
        for (let k = x; k < Math.min(W, x + 4); k++) {
          const p = (y * W + k) * 3;
          sprayCol[p] = r;
          sprayCol[p + 1] = g;
          sprayCol[p + 2] = b;
        }
      }
    }
  }

  /** Clear the spray in a disc (a runner sweeping it up). */
  function clear(cx: number, cy: number, r: number) {
    const Wp = wipe!;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - cx) / r;
        const dy = (y + 0.5 - cy) / r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        const i = y * W + x;
        // cleared in the middle; at the channel's walls the swept water piles up a little
        const k = d2 < 0.45 ? 0 : d2 < 0.75 ? (d2 - 0.45) / 0.3 : 1 + 0.9 * (1 - (d2 - 0.75) / 0.25);
        if (d2 < 0.75 ? k < Wp[i]! : Wp[i]! >= 1 && k > Wp[i]!) Wp[i] = k;
      }
    }
  }

  function step(dt: number) {
    clock += dt;
    if (clock >= nextLand) {
      land(true);
      nextLand = clock + 0.1 + rnd() * 0.4;
    }
    for (const b of beads) if (b.a < 1) b.a = Math.min(1, b.a + dt * 3);
    if (beads.length > 460 * ((W * H) / (896 * 764))) beads.splice(Math.floor(rnd() * Math.min(60, beads.length)), 1);
    if (clock >= nextRun && runners.length < 4) {
      startRunner();
      nextRun = clock + 1.6 + rnd() * 3.4;
    }
    // channels fog over again, a step every half second
    if (clock >= refogDue) {
      const k = (clock - refogDue + 0.5) / REFOG;
      const Wp = wipe!;
      for (let i = 0; i < Wp.length; i++) {
        const w0 = Wp[i]!;
        if (w0 < 1) Wp[i] = Math.min(1, w0 + k);
        else if (w0 > 1) Wp[i] = Math.max(1, w0 - k * 1.5);
      }
      refogDue = clock + 0.5;
    }
    for (let i = runners.length - 1; i >= 0; i--) {
      const d = runners[i]!;
      if (d.stall > 0) {
        d.stall -= dt;
        d.vy *= 0.5;
      } else {
        // heavier runs faster; a little noise in the pull
        const target = (6 + d.r * d.r * 1.6) * (0.7 + rnd() * 0.6);
        d.vy += (target - d.vy) * Math.min(1, dt * 3);
        if (rnd() < dt * 0.35) d.stall = 0.2 + rnd() * 1.4; // catches on the glass
      }
      const dy = d.vy * dt;
      const ox = d.x;
      const oy = d.y;
      d.y += dy;
      d.x += dy * d.slope;
      d.run -= dy;
      if (d.run <= 0) {
        // mostly straight down, with jogs where it meets a dry patch
        d.slope = Math.max(-0.4, Math.min(0.4, d.slope * 0.35 + (rnd() - 0.5) * 0.7));
        d.run = 10 + rnd() * 50;
      }
      if (dy > 0) {
        const n = Math.ceil(dy / 1.2);
        for (let k = 1; k <= n; k++) clear(ox + ((d.x - ox) * k) / n, oy + ((d.y - oy) * k) / n, d.r * 0.95);
        d.shed -= dy;
        if (d.shed <= 0) {
          const r = 0.7 + rnd() * Math.min(1.8, d.r * 0.3);
          beads.push({ x: d.x + (rnd() - 0.5) * d.r * 0.5, y: d.y - d.r * (1.4 + rnd()), r, a: 1 });
          d.r = Math.cbrt(Math.max(0, d.r * d.r * d.r - r * r * r * 1.4));
          d.shed = 5 + rnd() * 14;
        }
      }
      for (let k = beads.length - 1; k >= 0; k--) {
        const b = beads[k]!;
        const ex = b.x - d.x;
        const ey = b.y - d.y;
        if (ey > -d.r && ex * ex + ey * ey < (d.r + b.r * 0.8) * (d.r + b.r * 0.8)) {
          d.r = Math.min(8, Math.cbrt(d.r * d.r * d.r + b.r * b.r * b.r));
          beads.splice(k, 1);
          if (b.r > 1.5) d.stall = 0;
        }
      }
      if (d.r < 2.6) {
        beads.push({ x: d.x, y: d.y, r: d.r, a: 1 });
        runners.splice(i, 1);
      } else if (d.y - d.r * 3 > H) runners.splice(i, 1);
    }
  }

  function over(i: number, r: number, g: number, b: number, a: number) {
    const A = acc!;
    const ea = A[i + 3]!;
    const na = a + ea * (1 - a);
    if (na <= 0) return;
    const k = a / na;
    A[i] = A[i]! + (r - A[i]!) * k;
    A[i + 1] = A[i + 1]! + (g - A[i + 1]!) * k;
    A[i + 2] = A[i + 2]! + (b - A[i + 2]!) * k;
    A[i + 3] = na;
  }

  /** A drop as a lens. `tail` stretches it upward (a running drop's tapered back). */
  function drop(cx: number, cy: number, r: number, alpha: number, tail: number) {
    const up = r * (1 + tail);
    const x0 = Math.max(0, Math.floor(cx - r - 1));
    const x1 = Math.min(W - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - up - 1));
    const y1 = Math.min(H - 1, Math.ceil(cy + r + 1));
    const u0 = cx / W;
    const v0 = 1 - cy / H;
    // the field a drop sees: wide, so even a small drop holds a slice of sky and horizon
    const spread = 0.16 + r * 0.008;
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5 - cy;
      const ny = py < 0 ? py / up : py / r;
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - cx) / r;
        const nxs = py < 0 ? nx / Math.max(0.25, 1 + ny * 0.55) : nx;
        const d2 = nxs * nxs + ny * ny;
        if (d2 >= 1) continue;
        const d = Math.sqrt(d2);
        const edgeA = Math.min(1, (1 - d) * r * 1.2);
        // upside down and squeezed: the bottom of the drop shows the sky above it, the top the horizon
        skyAt(u0 - nxs * spread, v0 + ny * spread, col);
        // water greys what it shows a little
        const l = col[0]! * 0.2126 + col[1]! * 0.7152 + col[2]! * 0.0722;
        const cr = l + (col[0]! - l) * 0.6;
        const cg = l + (col[1]! - l) * 0.6;
        const cb = l + (col[2]! - l) * 0.6;
        const rim = d2 > 0.3 ? (d2 - 0.3) / 0.7 : 0;
        let gain = 0.8 - 0.62 * rim * Math.sqrt(rim);
        // the light crescent low inside the drop
        const cx2 = nxs * 0.9;
        const cy2 = ny - 0.58;
        gain += 0.75 * Math.exp(-(cx2 * cx2 + cy2 * cy2) / 0.04);
        const hx = nxs + 0.32;
        const hy = ny + 0.45;
        const hl = Math.exp(-(hx * hx + hy * hy) / 0.008) * 0.06 * strength;
        over((y * W + x) * 4, cr * gain + hl * 0.9, cg * gain + hl * 0.95, cb * gain + hl, edgeA * alpha);
      }
    }
  }

  const painter: Painter = (g, w, h, info) => {
    if (w !== W || h !== H || !buf) {
      init(w, h);
      buf = g.createImageData(w, h);
      acc = new Float32Array(w * h * 4);
      // settle into a lived-in pane before the first picture
      for (let i = 0; i < 400; i++) step(0.1);
      last = info.time;
    }
    if (!sprayCol) buildSprayCol();
    const dt = Math.min(0.25, Math.max(0, info.time - last));
    last = info.time;
    if (!info.reducedMotion && dt > 0) step(dt);
    const A = acc!;
    const Sp = spray!;
    const Wp = wipe!;
    const C = sprayCol!;
    for (let i = 0, p = 0, q = 0; i < Sp.length; i++, p += 4, q += 3) {
      A[p] = C[q]!;
      A[p + 1] = C[q + 1]!;
      A[p + 2] = C[q + 2]!;
      const a = Sp[i]! * Wp[i]!;
      A[p + 3] = a > 0.85 ? 0.85 : a;
    }
    for (const b of beads) drop(b.x, b.y, b.r, b.a, 0);
    for (const d of runners) drop(d.x, d.y, d.r, 1, Math.min(1.2, 0.3 + d.vy / 50));
    const D = buf.data;
    for (let p = 0; p < A.length; p += 4) {
      const a = A[p + 3]!;
      if (a <= 0.002) {
        D[p + 3] = 0;
        continue;
      }
      D[p] = enc(A[p]!);
      D[p + 1] = enc(A[p + 1]!);
      D[p + 2] = enc(A[p + 2]!);
      D[p + 3] = Math.round(a * 255);
    }
    g.putImageData(buf, 0, 0);
  };

  return {
    painter,
    setSky(s) {
      sky = s;
      sprayCol = null;
    },
    setStrength(k) {
      if (Math.abs(k - strength) > 1e-4) {
        strength = k;
        sprayCol = null;
      }
    },
  };
}

/** Linear RGB floats from an image (rows top first), shrunk to `width` px wide. */
export function skyData(
  image: CanvasImageSource & { width: number; height: number },
  width: number,
  flipped: boolean,
): SkyData | null {
  if (typeof document === "undefined") return null;
  const w = width;
  const h = Math.max(1, Math.round((image.height / image.width) * width));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  if (flipped) {
    g.translate(0, h);
    g.scale(1, -1);
  }
  g.drawImage(image, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const px = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    for (let c2 = 0; c2 < 3; c2++) {
      const x = d[i + c2]! / 255;
      px[j + c2] = x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    }
  }
  return { w, h, px };
}
