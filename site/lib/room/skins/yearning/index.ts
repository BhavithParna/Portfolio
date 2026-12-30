import type { Material, Mesh, Object3D } from "three";
import type { Painter, SkinDef } from "../types";
import { makeRain, skyData } from "./rain";

/**
 * Yearning: "three in the morning, November". The same room on a cold wet night after someone has
 * left. Almost nothing is replaced; the light carries it: the window becomes the cold key, the desk
 * lamp the one warm pool left, colour drains toward bone and faded denim, rain runs down the glass.
 * Art direction: docs/reviews/room-skins.md (Part 3). Assets: public/room/skins/yearning/
 * (textures from room-src/skins/yearning/textures.py, objects from room-src/skins/yearning/).
 */

// the TV: a VCR with no tape, flat blue, very slow roll (no text; nothing like the horror static)
const vcrBlue: Painter = (g, w, h, info) => {
  const t = info.reducedMotion ? 0 : info.time;
  g.fillStyle = "#1a2a5e";
  g.fillRect(0, 0, w, h);
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(40, 70, 160, 0.18)");
  grad.addColorStop(1, "rgba(0, 0, 20, 0.22)");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  // the roll: a soft darker band drifting down every 14 s
  const y = ((t / 14) % 1) * (h * 1.4) - h * 0.2;
  const band = g.createLinearGradient(0, y - h * 0.12, 0, y + h * 0.12);
  band.addColorStop(0, "rgba(0, 0, 10, 0)");
  band.addColorStop(0.5, "rgba(0, 0, 10, 0.16)");
  band.addColorStop(1, "rgba(0, 0, 10, 0)");
  g.fillStyle = band;
  g.fillRect(0, y - h * 0.12, w, h * 0.24);
};

// the wall dashboard: same content, nobody watching (slate, half as bright)
const unwatched: Painter = (g, w, h, info) => {
  if (info.source) g.drawImage(info.source, 0, 0, w, h);
  g.globalCompositeOperation = "saturation";
  g.fillStyle = "rgba(128, 128, 128, 0.75)";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "multiply";
  g.fillStyle = "#7d8798";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "rgba(0, 0, 0, 0.42)";
  g.fillRect(0, 0, w, h);
};

const rain = makeRain();
let skyFound = false;

/** The room's sky material brightness (so the painted drops match the backdrop behind them). */
function findSkyStrength(from: Object3D): number | null {
  let root: Object3D = from;
  while (root.parent) root = root.parent;
  let k: number | null = null;
  root.traverse((o) => {
    if (k === null && (o as Mesh).isMesh && o.name === "sky_backdrop") {
      const m = (o as Mesh).material as Material & { color?: { r: number } };
      if (m?.color) k = m.color.r;
    }
  });
  return k;
}

const skin: SkinDef = {
  id: "yearning",
  // cold water soaking through paper: slow, a wide soft edge, no bright rim; the old look drains of
  // colour just ahead of the new one (ink bleeding)
  wave: {
    seconds: 10.5,
    ease: "out",
    edge: 0.45,
    noiseAmp: 0.28,
    noiseScale: 1.3,
    flow: 0.12,
    rimColor: "#9DB4CF",
    rimIntensity: 0.12,
    rimWidth: 0.03,
    rings: 0,
    refraction: 3,
    band: { seconds: 1.6, look: "old", desaturate: 0.8, darken: 0.06, tint: "#9DB4CF", tintAmount: 0.1 },
  },
  // warmth comes back from the deck like a lamp switched on
  recede: {
    direction: "in",
    seconds: 8,
    edge: 0.35,
    rimColor: "#F2B35E",
    rimIntensity: 0.12,
    rimWidth: 0.03,
    rings: 0,
    band: { seconds: 0.8, look: "old", desaturate: 0.3 },
  },
  surfaces: [
    { match: { material: "walls_tex" }, texture: { url: "walls.webp", projection: "uv0", scale: 1 } },
    { match: { material: "rug_tex" }, texture: { url: "rug.webp", projection: "uv0", scale: 1 } },
    { match: { material: "floor_tex" }, texture: { url: "floor.webp", projection: "uv0", scale: 1 } },
    // the meniscus line only on the floor and the rug, like the edge of a shallow spill
    { match: { not: { material: ["floor_tex", "rug_tex"] } }, rim: 0 },
  ],
  light: {
    // tints in linear light: the baked light is warm, so the cold has to be pulled hard toward blue
    ambient: { tint: [0.56, 0.86, 1.06], gain: 1.2 },
    lamp: { tint: [1.1, 0.93, 0.7], gain: 1.2 },
    gainOn: 0.88,
    gainOff: 1.0,
    pools: [
      // the window as the key: a cold wash on the desk under it, the sill and the chair
      {
        at: [1.45, 0.85, -0.35],
        radius: [1.0, 0.75, 0.75],
        softness: 0.1,
        color: [0.55, 0.72, 1.0],
        intensity: 0.38,
        mode: "add",
      },
      // and a long soft patch on the floor and rug
      {
        at: [1.5, 0.0, -1.35],
        radius: [0.85, 0.35, 1.1],
        softness: 0.15,
        color: [0.55, 0.72, 1.0],
        intensity: 0.28,
        mode: "add",
      },
      // the string of bulbs is off: take its glow off the bench wall
      {
        at: [0.0, 2.25, -1.4],
        radius: [0.5, 0.45, 1.6],
        softness: 0.25,
        color: [0.3, 0.34, 0.42],
        mode: "tint",
        intensity: 1,
      },
      // the TV's cold glow on the cabinet and floor in front of it
      {
        at: [2.78, 0.6, -0.65],
        radius: [0.6, 0.6, 0.55],
        softness: 0.1,
        color: [0.25, 0.4, 1.0],
        intensity: 0.12,
        mode: "add",
      },
    ],
  },
  env: { tint: [0.75, 0.88, 1.1], gain: 0.8 },
  grade: {
    saturation: 0.6,
    keepLamp: 1,
    contrast: 0.95,
    shadows: { color: [0.8, 0.92, 1.2], amount: 0.5 },
    highlights: { color: [1.03, 1.0, 0.95], amount: 0.3 },
  },
  post: { lift: [0.006, 0.01, 0.018], saturation: 0.95, vignette: 0.12, grain: 0.012 },
  window: { sky: { url: "sky.jpg" } },
  screens: {
    tv: { draw: vcrBlue, fps: 8 },
    wall_screen: { draw: unwatched, fps: 2, width: 512, height: 320 },
  },
  overlays: [
    {
      match: { material: "window_glass", prop: "window" },
      draw: rain.painter,
      mode: "color",
      width: 896,
      height: 764,
      fps: 12,
    },
  ],
  // baked in the room's light by room-src/skin_object.py (built by room-src/skins/yearning/build_objects.py)
  objects: [
    // a second mug beside the first, full and untouched
    {
      id: "mug2",
      url: "mug2/object.glb",
      lightmaps: "mug2/manifest.json",
      reveal: "fade",
      revealSeconds: 1.2,
      delay: 0.4,
    },
    // a grey-oatmeal cardigan over the chair, in place of the jacket (a knit shell over it)
    {
      id: "cardigan",
      url: "cardigan/object.glb",
      lightmaps: "cardigan/manifest.json",
      reveal: "fade",
      revealSeconds: 1.2,
    },
    // an oatmeal knit blanket on Luca's bed, one thin sky-blue stripe (Luca himself unchanged)
    {
      id: "blanket",
      url: "blanket/object.glb",
      lightmaps: "blanket/manifest.json",
      reveal: "fade",
      revealSeconds: 1.2,
    },
  ],
  hide: [{ match: { mesh: "string_lights__bulbs" } }, { match: { mesh: "door__gap_glow" } }],
  stop: [{ mesh: "mug__steam", seconds: 20, uniform: "uStrength" }],
  async setup(ctx) {
    // the drops show the skin's sky (the loader hands it over upside down)
    try {
      const tex = await ctx.texture("sky.jpg");
      const img = tex.image as (CanvasImageSource & { width: number; height: number }) | undefined;
      const data = img ? skyData(img, 320, true) : null;
      if (data) rain.setSky(data);
    } catch {
      // no sky picture: the drops use a plain gradient
    }
  },
  update(_dt, _coverage, ctx) {
    if (!skyFound) {
      const k = findSkyStrength(ctx.group);
      if (k !== null) {
        rain.setStrength(k);
        skyFound = true;
      }
    }
    return !ctx.reducedMotion;
  },
};

export default skin;
