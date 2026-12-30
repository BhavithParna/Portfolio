// The About stage's 3D layer: six objects from the room that rain, land one per field, gather into
// a cluster and fall away. Plain three.js, no React. Objects.tsx owns the clock, visibility and the
// fallbacks; this module only answers "given the time and the scroll state, draw this frame".
//
// What is on screen at rest is a pure function of (phase, step) (see keyAt). A change of one state
// plays on time (drops, glides, falls); a jump of more than one state, or the first update,
// snaps straight to the rest of the new state.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FIELDS, phaseAt, rangeStep } from "./aboutPhases";

export const OBJECTS_URL = "/models/about/objects.glb";

/** Below this width the text sits in the lower part of the stage and the objects use the upper part. */
export const STACK_BELOW = 900;

type Slot = "single" | "cluster";

/** Scroll state: idx orders the states so a jump (|Δidx| > 1) can be told from one step. */
type Key = { idx: number; rain: boolean; slots: (Slot | null)[]; still: boolean };

export function keyAt(p: number): Key {
  const none = FIELDS.map(() => null);
  const ph = phaseAt(p);
  if (ph === "arrival" || ph === "who") return { idx: 0, rain: false, slots: none, still: false };
  if (ph === "range") {
    const s = rangeStep(p);
    if (s < 0) return { idx: 1, rain: true, slots: none, still: false };
    return { idx: 2 + s, rain: false, slots: FIELDS.map((_, i) => (i === s ? "single" : null)), still: false };
  }
  if (ph === "atOnce" || ph === "fact")
    return { idx: 2 + FIELDS.length, rain: false, slots: FIELDS.map(() => "cluster"), still: ph === "fact" };
  return { idx: 3 + FIELDS.length, rain: false, slots: none, still: false };
}

// ---------------------------------------------------------------------------
// Per-object art direction

type Art = {
  /** presentation rotation (radians, XYZ): front to camera, a little from above */
  rot: [number, number, number];
  /** visual weight when landed alone (1 = fills the landing box by bounding sphere) */
  single: number;
  /** cluster slot: centre in units of the cluster radius (x right, y up), depth, and size */
  cluster: [number, number, number, number];
  /** idle turn: amplitude (rad) and rate */
  turn: [number, number];
};

// order matches FIELDS: devices, wearables, BCIs, software, research, dashboards
const ART: Art[] = [
  { rot: [0.55, -0.5, 0], single: 1.15, cluster: [-0.6, 0.72, 0.15, 0.62], turn: [0.5, 0.42] },
  // helmet: the electronics side to camera. The shell has no faces on its wall side (the room
  // never shows it), so the turn stays well clear of showing that side.
  { rot: [0.18, 2.75, 0], single: 0.95, cluster: [0.54, 0.56, -0.1, 0.74], turn: [0.32, 0.33] },
  // BCI headset: the Cyton board to camera, the dome seen a little from above
  { rot: [0.45, 3.3, 0], single: 1.0, cluster: [0.0, -0.6, 0.75, 0.84], turn: [0.4, 0.27] },
  { rot: [0.32, -1.58, 0], single: 0.95, cluster: [-0.56, -0.3, 0.35, 0.8], turn: [0.4, 0.37] },
  { rot: [0.5, 0.4, 0], single: 1.0, cluster: [0.56, -0.26, 0.4, 0.68], turn: [0.45, 0.31] },
  { rot: [0.08, Math.PI - 0.35, 0], single: 0.95, cluster: [0.0, 0.14, -0.7, 1.02], turn: [0.35, 0.25] },
];

// ---------------------------------------------------------------------------
// Layout (pixels of the stage). On a live page Objects.tsx measures the real text column, the
// stage's padding and gap and the masthead, and picks the mode with the CSS's own breakpoint;
// without them (the still, a bare test page) the numbers below mirror about.css. Objects keep to
// the open box: right of the text on desktop, above it on a phone.

export type Box = { x0: number; x1: number; y0: number; y1: number };
export type Layout = {
  w: number;
  h: number;
  mode: "wide" | "stack" | "still";
  open: Box;
  /** desktop: the text column's right edge (x); phone: where the fade above the text ends (y) */
  textEdge: number;
  /** masthead bottom, in the layer's pixels */
  mh: number;
};
/** What the component measures on the page, in the layer's own pixels. */
export type Measured = {
  /** matchMedia("(min-width: 900px)"), the CSS's breakpoint */
  wide: boolean;
  /** the `.ab-text` box */
  text: Box | null;
  /** the masthead's bottom edge */
  mh: number;
  /** the stage's column gap and padding */
  gap: number;
  pad: { t: number; r: number; b: number; l: number };
};

const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function layoutFor(w: number, h: number, still = false, m?: Measured | null): Layout {
  if (still)
    return { w, h, mode: "still", open: { x0: 0.08 * w, x1: 0.92 * w, y0: 0.08 * h, y1: 0.9 * h }, textEdge: 0, mh: 0 };
  const wide = m ? m.wide : w >= STACK_BELOW;
  const mh = m ? m.mh : wide ? 74 : 56;
  if (m?.text) {
    const t = m.text;
    if (wide) {
      return {
        w,
        h,
        mode: "wide",
        textEdge: t.x1,
        mh,
        open: { x0: t.x1 + m.gap, x1: w - m.pad.r, y0: Math.max(mh + 12, m.pad.t), y1: h - m.pad.b },
      };
    }
    // the box stops about 55px above the text's top; the fade ends 25px above it
    const y1 = Math.max(mh + 0.3 * h, t.y0 - 55);
    return {
      w,
      h,
      mode: "stack",
      textEdge: t.y0 - 25,
      mh,
      open: { x0: m.pad.l * 0.6, x1: w - m.pad.r * 0.6, y0: mh + 12, y1 },
    };
  }
  const pad = clampN(0.05 * w, 20, 64);
  if (wide) {
    const left = Math.max(pad, (w - 1344) / 2);
    const gap = clampN(0.042 * w, 32, 76);
    const col = Math.min(576, w - 2 * left - gap);
    const vpad = clampN(0.04 * h, 20, 40);
    return {
      w,
      h,
      mode: "wide",
      textEdge: left + col,
      mh,
      open: { x0: left + col + gap, x1: w - left, y0: mh + vpad, y1: h - vpad },
    };
  }
  const y1 = Math.max(0.5 * h, h - clampN(0.07 * h, 32, 64) - 185);
  return { w, h, mode: "stack", textEdge: y1 + 30, mh, open: { x0: pad * 0.6, x1: w - pad * 0.6, y0: mh + 12, y1 } };
}

/**
 * CSS mask for the layer's element: a fade under the masthead (ending 12px below it), and a fade
 * that keeps anything that drifts off the text column. Two gradients are intersected.
 */
export function maskFor(l: Layout): { image: string; composite: string } {
  const r = Math.round;
  const top = `linear-gradient(to bottom, transparent ${r(Math.max(0, l.mh - 10))}px, #000 ${r(l.mh + 12)}px)`;
  if (l.mode === "wide")
    return {
      image: `${top}, linear-gradient(to right, transparent ${r(l.textEdge + 6)}px, #000 ${r(l.open.x0 - 4)}px)`,
      composite: "intersect",
    };
  if (l.mode === "stack")
    return {
      image: `${top}, linear-gradient(to bottom, #000 ${r(l.open.y1 - 10)}px, transparent ${r(l.textEdge)}px)`,
      composite: "intersect",
    };
  return { image: "none", composite: "add" };
}

// ---------------------------------------------------------------------------
// Easing and small helpers

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
function hash(a: number, b: number) {
  let x = (a * 374761393 + b * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** landing settle: a dip below rest, one small rebound, quiet by ~0.75s */
const SETTLE = 0.75;
function settle(s: number) {
  return Math.exp(-s / 0.15) * Math.sin((s * 2 * Math.PI) / 0.52);
}

// ---------------------------------------------------------------------------
// Screens: drawn once on canvases (the room animates its own; here a still picture glows)

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function drawLaptop(g: CanvasRenderingContext2D) {
  const W = 640,
    H = 400;
  g.fillStyle = "#0c1626";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#13223a";
  g.fillRect(0, 0, W, 26);
  ["#d9773f", "#e8c06a", "#5fb8a8"].forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath();
    g.arc(18 + i * 18, 13, 5, 0, Math.PI * 2);
    g.fill();
  });
  const cols = ["#f1e9dc", "#d9773f", "#5fb8a8", "#9fb7e0", "#e8c06a"];
  let y = 46;
  for (let i = 0; i < 17; i++) {
    g.fillStyle = "rgba(241,233,220,0.22)";
    g.fillRect(14, y + 3, 16, 6);
    let x = 46 + (hash(i, 1) < 0.5 ? 0 : hash(i, 2) < 0.6 ? 26 : 52);
    const n = 1 + Math.floor(hash(i, 3) * 4);
    for (let k = 0; k < n && x < W - 40; k++) {
      const len = 30 + hash(i, k + 9) * 120;
      g.fillStyle = cols[Math.floor(hash(i, k + 20) * cols.length)];
      g.globalAlpha = 0.85;
      g.fillRect(x, y, len, 11);
      x += len + 10;
    }
    g.globalAlpha = 1;
    y += 20;
  }
}

function drawMonitor(g: CanvasRenderingContext2D) {
  // a generic live dashboard: stat tiles, an area chart, a bar chart and a status list
  const W = 640,
    H = 480;
  const TEAL = "#5fb8a8",
    EMBER = "#d9773f",
    GOLD = "#e8c06a",
    CREAM = "#f1e9dc",
    BLUE = "#9fb7e0";
  g.fillStyle = "#0b1624";
  g.fillRect(0, 0, W, H);
  // top bar
  g.fillStyle = "#13223a";
  g.fillRect(0, 0, W, 36);
  g.fillStyle = CREAM;
  g.globalAlpha = 0.85;
  g.fillRect(18, 14, 110, 9);
  g.globalAlpha = 0.35;
  for (let k = 0; k < 3; k++) g.fillRect(W - 210 + k * 64, 15, 46, 7);
  g.globalAlpha = 1;
  const tile = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = "#13233a";
    g.beginPath();
    g.roundRect(x, y, w, h, 8);
    g.fill();
  };
  // three stat tiles
  const stats: [string, string, number][] = [
    ["1,284", TEAL, 0.72],
    ["98.6%", GOLD, 0.9],
    ["42 ms", EMBER, 0.38],
  ];
  stats.forEach(([n, c, f], k) => {
    const x = 18 + k * 204;
    tile(x, 52, 192, 96);
    g.fillStyle = CREAM;
    g.globalAlpha = 0.4;
    g.fillRect(x + 16, 68, 70, 7);
    g.globalAlpha = 1;
    g.font = "600 36px ui-sans-serif, system-ui, sans-serif";
    g.textBaseline = "alphabetic";
    g.fillText(n, x + 16, 120);
    g.fillStyle = "rgba(241,233,220,0.12)";
    g.fillRect(x + 16, 132, 160, 5);
    g.fillStyle = c;
    g.fillRect(x + 16, 132, 160 * f, 5);
  });
  // area chart
  tile(18, 162, 396, 300);
  g.strokeStyle = "rgba(241,233,220,0.08)";
  g.lineWidth = 1;
  for (let y = 210; y <= 430; y += 44) {
    g.beginPath();
    g.moveTo(34, y);
    g.lineTo(398, y);
    g.stroke();
  }
  g.fillStyle = CREAM;
  g.globalAlpha = 0.4;
  g.fillRect(34, 178, 90, 7);
  g.globalAlpha = 1;
  const series = (seed: number, lift: number, col: string, alpha: number) => {
    const pts: [number, number][] = [];
    let v = 0.5;
    for (let i = 0; i <= 24; i++) {
      v += (hash(seed, i) - 0.45) * 0.16;
      v = Math.min(0.92, Math.max(0.12, v));
      pts.push([34 + i * (364 / 24), 440 - (v * 0.7 + lift) * 220]);
    }
    g.beginPath();
    g.moveTo(34, 440);
    pts.forEach(([x, y]) => g.lineTo(x, y));
    g.lineTo(398, 440);
    g.closePath();
    const gr = g.createLinearGradient(0, 220, 0, 440);
    gr.addColorStop(0, col);
    gr.addColorStop(1, "rgba(11,22,36,0)");
    g.globalAlpha = alpha;
    g.fillStyle = gr;
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = col;
    g.lineWidth = 2.5;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  series(3, 0.18, TEAL, 0.45);
  series(8, 0.02, EMBER, 0.35);
  // bar chart
  tile(428, 162, 194, 150);
  g.fillStyle = CREAM;
  g.globalAlpha = 0.4;
  g.fillRect(444, 178, 60, 7);
  g.globalAlpha = 1;
  for (let i = 0; i < 7; i++) {
    const h = 30 + hash(i, 77) * 70;
    g.fillStyle = i === 5 ? GOLD : BLUE;
    g.globalAlpha = i === 5 ? 1 : 0.75;
    g.fillRect(446 + i * 24, 296 - h, 14, h);
  }
  g.globalAlpha = 1;
  // status list
  tile(428, 324, 194, 138);
  const dots = [TEAL, TEAL, GOLD, TEAL, EMBER];
  dots.forEach((c, i) => {
    const y = 346 + i * 24;
    g.fillStyle = c;
    g.beginPath();
    g.arc(450, y, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = CREAM;
    g.globalAlpha = 0.55;
    g.fillRect(464, y - 4, 60 + hash(i, 91) * 50, 8);
    g.globalAlpha = 0.3;
    g.fillRect(586, y - 4, 22, 8);
    g.globalAlpha = 1;
  });
}

function drawLcd(g: CanvasRenderingContext2D) {
  const W = 256,
    H = 128;
  g.fillStyle = "#7fae2a";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#1f3008";
  g.font = "700 70px ui-monospace, Menlo, monospace";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("0.214", W / 2, H / 2 + 4);
}

// ---------------------------------------------------------------------------

type Pose = { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number };

type Anim =
  | { kind: "drop"; t: number; delay: number; fall: number; dx: number; axis: THREE.Vector3; angle: number }
  | { kind: "glide"; t: number; dur: number; from: Pose }
  | { kind: "fall"; t: number; dur: number; from: Pose; endY: number; dx: number; axis: THREE.Vector3; angle: number };

type Hero = {
  i: number;
  holder: THREE.Group;
  radius: number;
  /** on-screen width and height per unit scale in the rest pose, widest over the idle turn */
  extent: { w: number; h: number };
  slot: Slot | null;
  shown: boolean;
  anim: Anim | null;
  pose: Pose;
  seed: number;
};

type Rain = { i: number; holder: THREE.Group; radius: number };

export type ObjectsScene = {
  /** apply a scroll progress (0..1) */
  setProgress(p: number): void;
  pointer(pos: { x: number; y: number } | null): void;
  velocity(v: number): void;
  resize(w: number, h: number, dpr: number, measured?: Measured | null): void;
  /** advance by dt seconds and draw; returns true while anything is moving or showing */
  frame(dt: number): boolean;
  ready: Promise<void>;
  dispose(): void;
};

export type SceneOptions = { still?: boolean; url?: string };

export function createObjectsScene(canvas: HTMLCanvasElement, opts: SceneOptions = {}): ObjectsScene {
  const dpr0 = Math.min(2, window.devicePixelRatio || 1);
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: dpr0 < 1.5 || !!opts.still,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: !!opts.still,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const FOV = 24;
  const DIST = 10;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  camera.position.set(0, 0, DIST);

  // light: a warm key from upper left, a cool rim from behind right, a navy-blue sky fill, and a
  // soft studio environment so chrome and gloss have something to reflect
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  roomEnv.dispose();
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight(0xffd3a3, 2.6);
  key.position.set(-4, 5, 6);
  const rim = new THREE.DirectionalLight(0x8fb8ff, 3.2);
  rim.position.set(5, 3, -6);
  const rim2 = new THREE.DirectionalLight(0x6f93d8, 1.2);
  rim2.position.set(-6, -1, -4);
  const fill = new THREE.HemisphereLight(0xb5c8ea, 0x1a2436, 1.1);
  const front = new THREE.DirectionalLight(0xfff1e0, 0.6);
  front.position.set(0, 0, 10);
  scene.add(key, rim, rim2, fill, front);

  const world = new THREE.Group();
  scene.add(world);

  let layout = layoutFor(800, 600, !!opts.still);
  let heroes: Hero[] = [];
  let rains: Rain[] = [];
  let loaded = false;
  let disposed = false;
  const owned: { dispose(): void }[] = [];

  // state
  let pending: number | null = null;
  let cur: Key | null = null;
  let time = 0;
  let rainOn = false;
  let rainT = 0;
  let rainStop = -1; // -1: no rain at all; Infinity: raining; else the rain time it stopped at
  let still = 0; // 0 moving, 1 "fact": nearly still
  let stillTarget = 0;
  const lean = new THREE.Vector2();
  const leanTarget = new THREE.Vector2();
  let vel = 0;
  let tumble = 0;
  let drewEmpty = false;

  // ---- geometry of the view
  const worldPerPx = () => (2 * DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / layout.h;
  const toWorldX = (px: number) => (px - layout.w / 2) * worldPerPx();
  const toWorldY = (py: number) => -(py - layout.h / 2) * worldPerPx();
  const topY = () => toWorldY(0);
  const bottomY = () => toWorldY(layout.h);

  function openBox() {
    const o = layout.open;
    return {
      cx: toWorldX((o.x0 + o.x1) / 2),
      cy: toWorldY((o.y0 + o.y1) / 2),
      w: (o.x1 - o.x0) * worldPerPx(),
      h: (o.y1 - o.y0) * worldPerPx(),
    };
  }

  const tmpQ = new THREE.Quaternion();
  const tmpQ2 = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const Y = new THREE.Vector3(0, 1, 0);
  const X = new THREE.Vector3(1, 0, 0);
  const Z = new THREE.Vector3(0, 0, 1);

  function restPose(h: Hero, slot: Slot, out: Pose) {
    const a = ART[h.i];
    const b = openBox();
    let diameter: number;
    if (slot === "single") {
      diameter = Math.min(b.w * 0.98, b.h * 0.84) * a.single;
      // desktop: a fifth larger, but never wider or taller than the open box allows
      const fit = Math.min((b.w * 0.95) / h.extent.w, (b.h * 0.9) / h.extent.h);
      const grow = layout.mode === "wide" ? 1.2 : 1;
      diameter = Math.min(diameter * grow, fit * 2 * h.radius);
      out.pos.set(b.cx, b.cy, 0);
    } else {
      // the cluster: a constellation inside the open box
      // on a phone the box is narrow: let the cluster use a little more of it
      const u = (Math.min(b.w, b.h * 1.05) / 2) * (layout.mode === "stack" ? 1.1 : 1);
      const [cx, cy, cz, size] = a.cluster;
      diameter = size * u;
      const float = Math.sin(time * 0.7 + h.seed * 6.28) * 0.025 * u * (1 - 0.8 * still);
      // on a phone the box is taller than the cluster: sit it at the bottom, close to the text
      const ccy = layout.mode === "stack" ? Math.min(b.cy, b.cy - b.h / 2 + 0.94 * u) : b.cy; // world y is up
      // desktop: the cluster leans 5% of the box toward the text, so the two halves relate
      const ccx = layout.mode === "wide" ? b.cx - 0.05 * b.w : b.cx;
      out.pos.set(ccx + cx * u, ccy + cy * u + float, cz * u * 0.6);
    }
    out.scale = diameter / (2 * h.radius);
    tmpE.set(a.rot[0], a.rot[1], a.rot[2]);
    out.quat.setFromEuler(tmpE);
    const amp = a.turn[0] * (1 - 0.85 * still);
    const turn = Math.sin(time * a.turn[1] + h.seed * 6.28) * amp;
    tmpQ.setFromAxisAngle(Y, turn);
    out.quat.premultiply(tmpQ);
    return out;
  }

  const restTmp: Pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 };

  function startDrop(h: Hero, delay: number) {
    const axis = new THREE.Vector3(hash(h.i, 7) - 0.5, hash(h.i, 8) - 0.5, hash(h.i, 9) - 0.5).normalize();
    h.anim = {
      kind: "drop",
      t: 0,
      delay,
      fall: 0.58 + hash(h.i, 11) * 0.1,
      dx: (hash(h.i, 12) - 0.5) * 0.4,
      axis,
      angle: 1.1 + hash(h.i, 13) * 0.8,
    };
  }

  function clonePose(p: Pose): Pose {
    return { pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale };
  }

  function startFall(h: Hero, delay = 0) {
    const axis = new THREE.Vector3(1, (hash(h.i, 21) - 0.5) * 0.8, (hash(h.i, 22) - 0.5) * 1.2).normalize();
    h.anim = {
      kind: "fall",
      t: -delay,
      dur: 0.78 + hash(h.i, 23) * 0.12,
      from: clonePose(h.pose),
      endY: bottomY() - h.pose.scale * h.radius * 1.2,
      dx: (hash(h.i, 24) - 0.5) * 0.6,
      axis,
      angle: (hash(h.i, 25) < 0.5 ? -1 : 1) * (1.4 + hash(h.i, 26)),
    };
  }

  /** is the hero's current pose on screen (roughly)? */
  function onScreen(h: Hero) {
    return (
      h.shown &&
      h.pose.pos.y + h.pose.scale * h.radius > bottomY() &&
      !(h.anim?.kind === "drop" && h.anim.t < h.anim.delay)
    );
  }

  function apply(k: Key, snap: boolean) {
    stillTarget = k.still ? 1 : 0;
    if (snap) {
      rainOn = k.rain;
      rainT = 0;
      rainStop = k.rain ? Infinity : -1;
      for (const h of heroes) {
        h.slot = k.slots[h.i];
        h.anim = null;
        h.shown = !!h.slot;
        if (h.slot) restPose(h, h.slot, h.pose);
      }
      still = stillTarget;
      return;
    }
    if (k.rain && !rainOn) {
      rainOn = true;
      rainT = 0;
      rainStop = Infinity;
    } else if (!k.rain && rainOn) {
      rainOn = false;
      rainStop = rainT;
    }
    const entering = heroes.filter((h) => k.slots[h.i] && !h.slot);
    const order = entering.map((h) => h.i).sort((a, b) => hash(a, 31) - hash(b, 31));
    for (const h of heroes) {
      const next = k.slots[h.i];
      if (next === h.slot) continue;
      const was = h.slot;
      h.slot = next;
      if (next) {
        if (was && onScreen(h)) {
          h.anim = { kind: "glide", t: 0, dur: 0.95, from: clonePose(h.pose) };
        } else if (h.anim?.kind === "fall" && onScreen(h)) {
          h.anim = { kind: "glide", t: 0, dur: 0.9, from: clonePose(h.pose) };
        } else {
          // a single lands a beat after the last one starts to fall; the cluster lands in turn
          const delay = next === "single" ? 0.14 : 0.06 + order.indexOf(h.i) * 0.11;
          startDrop(h, delay);
          h.shown = true;
        }
      } else if (h.shown) {
        if (h.anim?.kind === "drop" && h.anim.t < h.anim.delay) {
          h.anim = null;
          h.shown = false;
        } else if (h.anim?.kind !== "fall") startFall(h, k.idx === 3 + FIELDS.length ? hash(h.i, 41) * 0.18 : 0);
      }
    }
  }

  function setProgress(p: number) {
    if (!loaded) {
      pending = p;
      return;
    }
    const k = keyAt(p);
    if (!cur) {
      cur = k;
      apply(k, true);
      return;
    }
    if (k.idx === cur.idx && k.still === cur.still) return;
    // a jump of several states snaps, except inside the range phase (rain and the word steps):
    // a wheel flick there plays one fall-away and one drop to the final word
    const inRange = (x: Key) => x.idx >= 1 && x.idx <= 1 + FIELDS.length;
    const jump = Math.abs(k.idx - cur.idx) > 1 && !(inRange(k) && inRange(cur));
    cur = k;
    apply(k, jump);
  }

  // ---- per-frame
  function stepHero(h: Hero, dt: number) {
    const a = h.anim;
    if (!h.shown) {
      h.holder.visible = false;
      return false;
    }
    if (!a) {
      if (h.slot) restPose(h, h.slot, h.pose);
    } else if (a.kind === "drop") {
      a.t += dt;
      const rest = restPose(h, h.slot!, restTmp);
      const local = a.t - a.delay;
      h.pose.scale = rest.scale;
      if (local < 0) {
        h.holder.visible = false;
        return true;
      }
      if (local < a.fall) {
        const u = local / a.fall;
        const startY = topY() + rest.scale * h.radius * 1.15;
        h.pose.pos.set(rest.pos.x + a.dx * (1 - easeOutCubic(u)), startY + (rest.pos.y - startY) * u * u, rest.pos.z);
      } else {
        const s = local - a.fall;
        const amp = rest.scale * h.radius * 0.16;
        h.pose.pos.copy(rest.pos);
        h.pose.pos.y -= amp * settle(s);
        if (s > SETTLE) h.anim = null;
      }
      // tumble out of the fall into the presentation pose
      const r = 1 - easeOutCubic(clamp01(local / (a.fall + 0.4)));
      tmpQ.setFromAxisAngle(a.axis, a.angle * r);
      h.pose.quat.copy(rest.quat).premultiply(tmpQ);
      if (local >= a.fall) {
        const s = local - a.fall;
        tmpQ.setFromAxisAngle(X, 0.1 * settle(s));
        h.pose.quat.premultiply(tmpQ);
      }
    } else if (a.kind === "glide") {
      a.t += dt;
      const rest = restPose(h, h.slot!, restTmp);
      const u = easeOutQuart(clamp01(a.t / a.dur));
      h.pose.pos.lerpVectors(a.from.pos, rest.pos, u);
      h.pose.quat.slerpQuaternions(a.from.quat, rest.quat, u);
      h.pose.scale = a.from.scale + (rest.scale - a.from.scale) * u;
      if (a.t >= a.dur) h.anim = null;
    } else {
      a.t += dt;
      const u = clamp01(a.t / a.dur);
      const g = u * u;
      h.pose.pos.set(a.from.pos.x + a.dx * g, a.from.pos.y + (a.endY - a.from.pos.y) * g, a.from.pos.z);
      tmpQ.setFromAxisAngle(a.axis, a.angle * g);
      h.pose.quat.copy(a.from.quat).premultiply(tmpQ);
      h.pose.scale = a.from.scale;
      if (u >= 1) {
        h.anim = null;
        h.shown = false;
        h.holder.visible = false;
        return false;
      }
    }
    // continuous: scroll-speed tumble and the pointer's lean
    h.holder.visible = true;
    h.holder.position.copy(h.pose.pos);
    h.holder.scale.setScalar(h.pose.scale);
    const k = 0.6 + hash(h.i, 51) * 0.8;
    tmpQ.setFromAxisAngle(X, tumble * k);
    tmpQ2.setFromAxisAngle(Z, tumble * 0.35 * (hash(h.i, 52) - 0.5));
    tmpQ.multiply(tmpQ2);
    h.holder.quaternion.copy(h.pose.quat).premultiply(tmpQ);
    tmpE.set(-lean.y * 0.06, lean.x * 0.08, 0);
    tmpQ.setFromEuler(tmpE);
    h.holder.quaternion.premultiply(tmpQ);
    return true;
  }

  // rain: two copies of each object, each falling on its own cycle while the "one field" line shows
  function stepRain(r: Rain): boolean {
    if (!rainOn && rainStop === -1) {
      r.holder.visible = false;
      return false;
    }
    const off = r.i * 0.19 + hash(r.i, 61) * 0.2;
    const dur = 1.55 + hash(r.i, 62) * 0.7;
    const cycle = dur + 0.35 + hash(r.i, 63) * 0.6;
    const local = rainT - off;
    if (local < 0) {
      r.holder.visible = false;
      return rainOn;
    }
    const n = Math.floor(local / cycle);
    const tau = local - n * cycle;
    const start = off + n * cycle;
    if (start > rainStop || tau >= dur) {
      r.holder.visible = false;
      return rainOn;
    }
    const b = openBox();
    const depth = hash(r.i * 13 + n, 64); // 0 far .. 1 near
    const z = -3 + depth * 4;
    const spreadW = layout.mode === "stack" ? b.w : b.w * 1.05;
    const x = b.cx + (hash(r.i * 7 + n, 65) - 0.5) * spreadW * 0.85;
    const diameter = Math.min(b.w, b.h) * (0.26 + 0.18 * hash(r.i, 66));
    const scale = diameter / (2 * r.radius);
    const persp = (DIST - z) / DIST;
    const y0 = topY() * persp + r.radius * scale * 1.3;
    const y1 = bottomY() * persp - r.radius * scale * 1.3;
    const u = tau / dur;
    r.holder.visible = true;
    r.holder.position.set(x, y0 + (y1 - y0) * (0.25 * u + 0.75 * u * u), z);
    r.holder.scale.setScalar(scale);
    const a = ART[r.i % ART.length];
    tmpE.set(a.rot[0], a.rot[1], a.rot[2]);
    r.holder.quaternion.setFromEuler(tmpE);
    tmpQ.setFromAxisAngle(
      new THREE.Vector3(hash(r.i, 67) - 0.5, hash(r.i, 68) - 0.5, hash(r.i, 69) - 0.5).normalize(),
      tau * (1.6 + hash(r.i, 70) * 1.6) + hash(r.i * 3 + n, 71) * 6 + tumble * 2,
    );
    r.holder.quaternion.premultiply(tmpQ);
    return true;
  }

  function frame(dt: number): boolean {
    if (!loaded || disposed) return false;
    dt = Math.min(dt, 0.1);
    time += dt;
    if (rainOn || rainStop !== -1) rainT += dt;
    still += (stillTarget - still) * (1 - Math.exp(-dt * 2.5));
    const lk = 1 - Math.exp(-dt * 4);
    lean.lerp(leanTarget, lk);
    // tumble from scroll speed: px/frame -> radians, clamped so the objects stay readable
    const tt = clampN(vel * 0.0045, -0.45, 0.45);
    tumble += (tt - tumble) * (1 - Math.exp(-dt * 5));

    let any = false;
    for (const h of heroes) any = stepHero(h, dt) || any;
    let anyRain = false;
    for (const r of rains) anyRain = stepRain(r) || anyRain;
    if (!rainOn && !anyRain && rainStop !== -1 && rainT > rainStop + 4) rainStop = -1;
    any = any || anyRain;
    if (any || !drewEmpty) {
      renderer.render(scene, camera);
      drewEmpty = !any;
    }
    return any;
  }

  function resize(w: number, h: number, dpr: number, measured?: Measured | null) {
    if (w < 2 || h < 2) return;
    layout = layoutFor(w, h, !!opts.still, measured);
    renderer.setPixelRatio(Math.min(2, dpr));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    drewEmpty = false;
  }

  // ---- materials: the room bakes its light; standalone these need real ones
  function prepare(root: THREE.Object3D) {
    const laptopTex = canvasTex(640, 400, drawLaptop);
    const monitorTex = canvasTex(640, 480, drawMonitor);
    const lcdTex = canvasTex(256, 128, drawLcd);
    owned.push(laptopTex, monitorTex, lcdTex);
    const screen = (map: THREE.Texture, intensity: number) =>
      new THREE.MeshStandardMaterial({
        color: 0x050608,
        emissive: 0xffffff,
        emissiveMap: map,
        emissiveIntensity: intensity,
        roughness: 0.5,
        metalness: 0,
        envMapIntensity: 0.12,
      });
    const swaps = new Map<string, THREE.Material>();
    const swap = (name: string, make: () => THREE.Material) => {
      let m = swaps.get(name);
      if (!m) {
        m = make();
        swaps.set(name, m);
      }
      return m;
    };
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const name = mat.name;
      if (name === "screen_laptop") mesh.material = swap(name, () => screen(laptopTex, 1.15));
      else if (name === "screen_monitor") mesh.material = swap(name, () => screen(monitorTex, 1.2));
      else if (name === "screen_timer_lcd") mesh.material = swap(name, () => screen(lcdTex, 1.1));
      else if (name === "led_teer_lcd")
        mesh.material = swap(
          name,
          () =>
            new THREE.MeshStandardMaterial({
              color: 0x0a1406,
              emissive: 0x6fd05a,
              emissiveIntensity: 1.4,
              roughness: 0.3,
            }),
        );
      else if (name === "ledoff_timer_led")
        mesh.material = swap(
          name,
          () =>
            new THREE.MeshStandardMaterial({
              color: 0x300404,
              emissive: 0xff3a24,
              emissiveIntensity: 2.2,
              roughness: 0.25,
            }),
        );
      else if (name === "acrylic")
        mesh.material = swap(
          name,
          () =>
            new THREE.MeshPhysicalMaterial({
              color: 0xdfe8ee,
              roughness: 0.06,
              metalness: 0,
              clearcoat: 1,
              transparent: true,
              opacity: 0.22,
              depthWrite: false,
            }),
        );
      else if (mat.isMeshStandardMaterial) {
        // the room's palette materials: vertex colour, no texture
        mat.envMapIntensity = name === "pt_chrome" || name === "pt_metal" ? 1.4 : 0.9;
      }
    });
    for (const m of swaps.values()) owned.push(m);
  }

  const ready = (async () => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(opts.url ?? OBJECTS_URL);
    if (disposed) {
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
        }
      });
      return;
    }
    prepare(gltf.scene);
    const models = FIELDS.map((f) => {
      // node names in objects.glb are the field words in lower case ("BCIs" -> "bcis")
      const n = gltf.scene.getObjectByName(f.toLowerCase());
      if (!n) throw new Error(`objects.glb: no "${f}"`);
      return n;
    });
    // remember everything the file brought, for disposal
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        owned.push(m.geometry);
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => owned.push(x));
      }
    });
    heroes = models.map((m, i) => {
      const size = (m.userData.size as number[] | undefined) ?? [1, 1, 1];
      const radius = (m.userData.radius as number | undefined) ?? Math.hypot(size[0], size[1], size[2]) / 2;
      m.position.set(0, 0, 0);
      // projected extent of the bounding box in the rest pose, over the idle turn's range
      const a = ART[i];
      const ext = { w: 0, h: 0 };
      const q = new THREE.Quaternion();
      const qt = new THREE.Quaternion();
      const v = new THREE.Vector3();
      for (const t of [-1, -0.5, 0, 0.5, 1]) {
        q.setFromEuler(new THREE.Euler(a.rot[0], a.rot[1], a.rot[2]));
        q.premultiply(qt.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t * a.turn[0]));
        let x0 = Infinity,
          x1 = -Infinity,
          y0 = Infinity,
          y1 = -Infinity;
        for (let c = 0; c < 8; c++) {
          v.set(
            ((c & 1) - 0.5) * size[0],
            (((c >> 1) & 1) - 0.5) * size[1],
            (((c >> 2) & 1) - 0.5) * size[2],
          ).applyQuaternion(q);
          x0 = Math.min(x0, v.x);
          x1 = Math.max(x1, v.x);
          y0 = Math.min(y0, v.y);
          y1 = Math.max(y1, v.y);
        }
        ext.w = Math.max(ext.w, x1 - x0);
        ext.h = Math.max(ext.h, y1 - y0);
      }
      const holder = new THREE.Group();
      holder.add(m);
      holder.visible = false;
      world.add(holder);
      return {
        i,
        holder,
        radius,
        extent: ext,
        slot: null,
        shown: false,
        anim: null,
        pose: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 },
        seed: hash(i, 99),
      };
    });
    // the rain: every object twice, at different depths
    rains = [...models, ...models].map((m, i) => {
      const holder = new THREE.Group();
      holder.add(m.clone());
      holder.visible = false;
      world.add(holder);
      return { i, holder, radius: heroes[i % models.length].radius };
    });
    loaded = true;
    // compile shaders before the first visible frame, so the first drop does not stutter
    for (const h of heroes) h.holder.visible = true;
    renderer.compile(scene, camera);
    for (const h of heroes) h.holder.visible = false;
    if (pending !== null) setProgress(pending);
  })();
  ready.catch(() => {});

  return {
    setProgress,
    pointer(pos) {
      if (!pos) leanTarget.set(0, 0);
      else leanTarget.set(clampN(pos.x, 0, 1) * 2 - 1, clampN(pos.y, 0, 1) * 2 - 1);
    },
    velocity(v) {
      vel = v;
    },
    resize,
    frame,
    ready,
    dispose() {
      disposed = true;
      for (const o of owned) o.dispose();
      owned.length = 0;
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
