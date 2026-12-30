import type { Painter, SkinDef } from "../types";

/**
 * Proof skin for the engine: every capability, in an obviously visible way. Bound to no tape;
 * development only (`?skin=test`, `__roomSkin.apply('test')`). Ugly on purpose.
 * Assets: public/room/skins/test/ (tiles.png, tiles_n.png, pedestal/ from room-src/skin_object.py).
 */

// rain on the glass, drawn as a drop map for 'refract' mode: R,G bend the view ray, B brightness, A coverage
const drops: { x: number; y: number; r: number; v: number }[] = [];
const rain: Painter = (g, w, h, info) => {
  if (!drops.length)
    for (let i = 0; i < 70; i++)
      drops.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.004 + Math.random() * 0.012,
        v: Math.random() < 0.2 ? 0.02 + Math.random() * 0.05 : 0,
      });
  for (const d of drops) {
    if (!info.reducedMotion) d.y -= d.v * info.dt;
    if (d.y < -0.05) {
      d.y = 1.05;
      d.x = Math.random();
    }
    const cx = d.x * w;
    const cy = (1 - d.y) * h;
    const r = d.r * w;
    // a lens: the offset points away from the centre (R right, G up), brighter at the lower rim
    for (let k = 0; k < 3; k++) {
      const rr = r * (1 - k * 0.3);
      const grad = g.createRadialGradient(cx - rr * 0.3, cy - rr * 0.3, 0, cx, cy, rr);
      grad.addColorStop(0, `rgba(${100 + k * 10}, ${150 - k * 10}, 200, 0.95)`);
      grad.addColorStop(1, "rgba(170, 90, 120, 0.85)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(cx, cy, rr, 0, Math.PI * 2);
      g.fill();
    }
    if (d.v > 0) {
      g.fillStyle = "rgba(128, 150, 150, 0.5)";
      g.fillRect(cx - r * 0.25, cy - r * 6, r * 0.5, r * 6);
    }
  }
};

const tvBars: Painter = (g, w, h, info) => {
  g.fillStyle = "#0b2a8a";
  g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(120, 200, 255, 0.6)";
  const y = ((info.time * 60) % (h + 40)) - 40;
  g.fillRect(0, y, w, 40);
  g.fillStyle = "#ffffff";
  g.font = `bold ${Math.round(h / 5)}px sans-serif`;
  g.textAlign = "center";
  g.fillText("TEST", w / 2, h / 2 + h / 14);
};

// the wall screen's own picture, recoloured (the source is its canvas)
const recolour: Painter = (g, w, h, info) => {
  if (info.source) g.drawImage(info.source, 0, 0, w, h);
  g.globalCompositeOperation = "color";
  g.fillStyle = "#ff3fd0";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "source-over";
};

const skin: SkinDef = {
  id: "test",
  wave: {
    seconds: 6,
    edge: 0.03,
    noiseAmp: 0.18,
    noiseScale: 2.0,
    rimColor: "#9fe8ff",
    rimIntensity: 1.8,
    rimWidth: 0.018,
    rings: 2,
    ringSpacing: 0.3,
    ringIntensity: 0.35,
    refraction: 8,
    band: { seconds: 0.6, look: "new", darken: 0.35, gloss: 0.8 },
  },
  recede: { direction: "in", seconds: 4, rimColor: "#ffb070" },
  surfaces: [
    { match: { material: "walls_tex" }, tint: "#9db6ff", tintAmount: 0.9 },
    {
      match: { material: "floor_tex" },
      texture: { url: "tiles.png", normal: "tiles_n.png", scale: 0.5, normalStrength: 0.8, amount: 0.85 },
      tint: "#c8d8ee",
      roughness: 0.2,
    },
    { match: { material: "rug_tex" }, color: "#4a6aa0", colorAmount: 0.7 },
    { match: { material: "ceiling" }, color: "#5a78b0" },
    { match: { material: ["pt_chrome", "pt_metal"] }, tint: "#ffd28a", metalness: 1, roughness: 0.25 },
    // the jacket on the chair only (the fabric material is shared and merged): a box around it
    {
      match: { material: "pt_fabric" },
      box: [
        [1.7, 0.55, -2.0],
        [2.7, 1.1, -1.1],
      ],
      color: "#2fd05a",
    },
    { match: { material: "print_tex" }, emissive: "#ff00aa", emissiveIntensity: 0.6 },
  ],
  light: {
    ambient: { tint: "#c4d4ff", gain: 1.15 },
    lamp: { tint: "#ffd6a0", gain: 1.0 },
    gainOn: 1,
    gainOff: 1.1,
    pools: [
      { at: [2.78, 0.7, -0.6], radius: 0.9, color: "#a040ff", intensity: 0.5, mode: "add" },
      {
        at: [1.5, 2.6, -1.5],
        radius: [0.6, 0.3, 1.4],
        softness: 0.1,
        color: "#fff2d0",
        intensity: 0.7,
        mode: "add",
        follow: "source",
      },
    ],
  },
  env: { tint: "#8fc8ff", gain: 1.4 },
  grade: { saturation: 0.8, keepLamp: 1, shadows: { color: "#8aa4ff", amount: 0.35 } },
  post: {
    lift: [0.0, 0.01, 0.04],
    gain: [0.95, 1.0, 1.08],
    contrast: 0.25,
    vignette: 0.2,
    curve: [
      [0, 0],
      [0.25, 0.2],
      [0.75, 0.82],
      [1, 1],
    ],
  },
  window: {
    sky: {
      gradient: [
        [0, "#0b4a5a"],
        [0.55, "#2b8a8f"],
        [1, "#ff7aa8"],
      ],
    },
  },
  screens: {
    tv: { draw: tvBars, fps: 12 },
    wall_screen: { draw: recolour, fps: 2, width: 512, height: 320 },
  },
  overlays: [
    {
      match: { material: "window_glass", prop: "window" },
      draw: rain,
      mode: "refract",
      width: 512,
      height: 512,
      fps: 15,
      strength: 0.12,
    },
  ],
  objects: [
    {
      id: "pedestal",
      url: "pedestal/object.glb",
      lightmaps: "pedestal/manifest.json",
      position: [0, 0.012, 0],
      reveal: "rise",
      revealSeconds: 0.8,
    },
    {
      id: "pedestal-unlit",
      url: "pedestal/object.glb",
      position: [1.15, 0.755, 0.34],
      scale: 0.6,
      unlit: 1.3,
      reveal: "fade",
      revealSeconds: 0.5,
      settle: 0.97,
    },
  ],
  emitters: [
    {
      id: "strip",
      shape: "box",
      at: [0.2, 1.405, -1.45],
      size: [0.015, 0.015, 1.2],
      color: "#30e0ff",
      intensity: 6,
      reveal: "wave",
    },
    {
      id: "candle",
      shape: "glow",
      at: [2.42, 0.53, -0.2],
      size: 0.05,
      color: "#ffa040",
      intensity: 3,
      flicker: { amount: 0.3, speed: 1.6 },
      delay: 1,
    },
  ],
  particles: [
    {
      id: "motes",
      count: 300,
      box: [
        [0.9, 0.8, -1.2],
        [2.0, 2.0, -0.1],
      ],
      color: "#cfe8ff",
      size: 0.008,
      opacity: 0.8,
      velocity: [0, -0.02, 0],
      wander: 0.05,
      twinkle: 0.5,
    },
  ],
  glints: [{ id: "metal", match: { material: ["pt_chrome"] }, count: 64, size: 0.025, intensity: 2.8 }],
  hide: [{ match: { mesh: "string_lights__bulbs" } }],
  stop: [{ mesh: "mug__steam", seconds: 1.5, uniform: "uStrength" }],
  move: [{ mesh: "blind", offset: [0, -0.15, 0], seconds: 1.2 }],
  update(_dt, coverage, ctx) {
    // a headlight sweep across the ceiling (pool 1), every 6 s
    const p = ctx.pool(1);
    if (p && !ctx.reducedMotion) {
      const t = (ctx.time % 6) / 6;
      p.at = [-0.2 + t * 3.6, 2.6, -1.5];
      p.intensity = 0.7 * Math.sin(Math.PI * t) * coverage;
    }
    return true;
  },
};

export default skin;

/** A second, plainer test skin, to show one skin spreading over another. */
export const testB: SkinDef = {
  id: "test-b",
  wave: {
    seconds: 6,
    edge: 0.25,
    noiseAmp: 0.1,
    rimIntensity: 0,
    rings: 0,
    band: { seconds: 1.2, look: "old", desaturate: 0.9 },
  },
  surfaces: [
    { match: { material: "walls_tex" }, tint: "#ff6a4a", tintAmount: 0.8 },
    { match: { material: "floor_tex" }, tint: "#5a3a2a" },
  ],
  light: { ambient: { tint: "#ffb08a", gain: 1.1 }, lamp: { tint: "#ff9a50", gain: 1.2 } },
  grade: { saturation: 1.2, highlights: { color: "#ffd0a0", amount: 0.4 } },
};
