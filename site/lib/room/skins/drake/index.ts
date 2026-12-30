import { Color, type Material, type Mesh, type MeshStandardMaterial } from "three";
import type { SkinDef } from "../types";
import { stoneGlints, type StoneGlints } from "./glints";
import { champagneDash, londonSky, nightDrive } from "./paint";

/**
 * Drake: "after midnight, upstairs" (docs/reviews/room-skins.md, Part 2), with more gold than the
 * spec at the owner's request: the same room re-finished in dark suede, lacquer and ebony, its
 * metal turned to yellow gold, a few heavy gold things catching the lamp, warm hidden LED light
 * under the desk and behind the TV cabinet, and London at night in the window.
 *
 * Objects (room-src/skins/drake/models.py, baked by room-src/skins/drake/bake.sh with
 * room-src/skin_object.py): two framed gold discs over the posters, a valet tray on the desk with an
 * iced watch and a heavy gold chain, a gold owl on the cabinet, a gold ice bucket with a black
 * bottle. No logos, marks or text anywhere.
 */

const GOLD = "#F2D46A";
const GOLD_DIM = "#DDBE62";

// the watch's stones, in room coordinates (models.py: tray at (0.665, 0.625), yaw -8; the watch
// 2.8 cm left on it, turned 24; 30 stones on a 18 mm circle, tops at z 0.7643)
const STONES: [number, number, number][] = (() => {
  const yaw = (-8 * Math.PI) / 180;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lx = -0.028;
  const ly = 0.004;
  const cx = 0.665 + lx * c - ly * s;
  const cy = 0.625 + lx * s + ly * c;
  const out: [number, number, number][] = [];
  for (let i = 0; i < 30; i++) {
    const a = (2 * Math.PI * i) / 30 + ((24 - 8) * Math.PI) / 180;
    const bx = cx + 0.018 * Math.cos(a);
    const by = cy + 0.018 * Math.sin(a);
    out.push([bx, 0.7643, -by]); // Blender (x, y, z) -> three (x, z, -y)
  }
  return out;
})();

const LAMP: [number, number, number] = [0.63, 1.2, -0.6];

// finishes of the added objects' materials (the bake strips metal; set here by material name)
const FINISH: Record<string, { color?: string; metalness?: number; roughness?: number }> = {
  drk_gold: { color: GOLD, metalness: 0.92, roughness: 0.13 },
  drk_gold_brushed: { color: GOLD_DIM, metalness: 0.88, roughness: 0.34 },
  drk_diamond: { color: "#C8CCD4", metalness: 0.85, roughness: 0.04 },
  drk_bottle: { metalness: 0, roughness: 0.06 },
  drk_ice: { metalness: 0, roughness: 0.08 },
  drk_lacquer: { metalness: 0, roughness: 0.1 },
  drk_onyx: { metalness: 0, roughness: 0.06 },
  drk_marble: { metalness: 0, roughness: 0.12 },
  drk_leather: { metalness: 0, roughness: 0.45 },
  drk_dial: { metalness: 0, roughness: 0.18 },
};

let stones: StoneGlints | null = null;

const skin: SkinDef = {
  id: "drake",
  // dark liquid with a thin champagne-gold meniscus, two rings, a wet band curing into lacquer
  wave: {
    seconds: 6.5,
    edge: 0.022,
    rimColor: "#F0CF86",
    rimIntensity: 1.1,
    rimWidth: 0.012,
    rings: 2,
    ringSpacing: 0.32,
    ringIntensity: 0.32,
    refraction: 6,
    band: { seconds: 0.7, look: "new", darken: 0.45, gloss: 0.6 },
  },
  recede: { direction: "in", seconds: 5, rimColor: "#F0CF86", rimIntensity: 0.8 },
  surfaces: [
    // walls: an espresso wall-covering with a fine champagne art-deco fan line (deco.png, from
    // room-src/skins/drake/wallpaper.py; the lines a little shinier), the old stripe a ghost under it
    {
      match: { material: "walls_tex" },
      color: "#64554A",
      colorAmount: 0.85,
      texture: { url: "deco.png", scale: 0.7, amount: 0.88, roughnessInAlpha: true },
      roughness: 0.7,
    },
    // floor: smoked walnut, lacquered
    { match: { material: "floor_tex" }, color: "#3F2C20", colorAmount: 0.8, roughness: 0.13 },
    // rug: onyx field, the pattern a ghost
    { match: { material: "rug_tex" }, color: "#1C1815", colorAmount: 0.93 },
    // desk: macassar ebony, piano gloss
    { match: { material: "desk_tex" }, color: "#1C120C", colorAmount: 0.82, roughness: 0.1 },
    // TV cabinet: black lacquer
    { match: { material: "cabinet_tex" }, color: "#120D0B", colorAmount: 0.88, roughness: 0.12 },
    // wall shelves: black stone
    { match: { material: ["shelf_a_tex", "shelf_b_tex"] }, color: "#161312", colorAmount: 0.9, roughness: 0.12 },
    // blind: bronze silk
    { match: { material: "blind_tex" }, color: "#5E4229", colorAmount: 0.8, roughness: 0.45 },
    // the cardboard boxes: black rigid board
    { match: { material: "cardboard_box_01" }, color: "#141210", colorAmount: 0.92, roughness: 0.65 },
    // static satin parts (desk frame, door, trims): dark bronze-black
    { match: { material: "pt_satin", not: { prop: "*" } }, color: "#191310", colorAmount: 0.72, roughness: 0.32 },
    // the skirting (and the loose sheets on the floor): black lacquer
    {
      match: { material: "pt_matte", not: { prop: "*" } },
      box: [
        [-1, -0.01, -4],
        [5, 0.13, 1],
      ],
      color: "#0E0B09",
      roughness: 0.7,
    },
    // metal: yellow gold (static parts, the lamp, clock, drawer and monitor stand)
    {
      match: { material: ["pt_chrome", "pt_metal"], not: { prop: "*" } },
      color: GOLD,
      metalness: 0.9,
      roughness: 0.24,
    },
    {
      match: { material: ["pt_chrome", "pt_metal"], prop: ["lamp", "clock", "drawer", "monitor"] },
      color: GOLD,
      metalness: 0.9,
      roughness: 0.24,
    },
    // the lamp's shade: black lacquer
    { match: { material: "pt_gloss", prop: "lamp" }, color: "#141110", roughness: 0.14 },
    // picture frames on the near side: gold
    {
      match: { material: ["hanging_picture_frame_01", "hanging_picture_frame_01.*"] },
      color: GOLD,
      metalness: 0.9,
      roughness: 0.28,
    },
    // the jacket on the chair: a black puffer (box: the jacket inside the shared fabric)
    {
      match: { material: "pt_fabric", not: { prop: "*" } },
      box: [
        [1.74, 0.32, -1.92],
        [2.25, 1.03, -1.23],
      ],
      color: "#101012",
      roughness: 0.55,
    },
    // Luca's bed: black velvet
    { match: { material: "pt_fabric", prop: "luca_bed" }, color: "#2E2629", roughness: 0.55 },
    { match: { material: "vintage_day_bed" }, color: "#1A1517", colorAmount: 0.9 },
    { match: { material: "throw_pillows_01" }, color: GOLD_DIM, colorAmount: 0.7 },
  ],
  light: {
    ambient: { tint: "#B4BED6", gain: 1.55 },
    lamp: { tint: "#F8F0E6", gain: 0.8 },
    gainOn: 1.8,
    gainOff: 2.3,
    pools: [
      // the LED strip under the bench's front edge: a warm wash on the floor and the wall below it
      {
        at: [0.36, 0.05, -1.45],
        radius: [0.5, 0.62, 0.85],
        softness: 0.2,
        color: "#FFA24A",
        intensity: 1.0,
        mode: "add",
      },
      // the LED under the upper shelf's front lip: a warm wash down the wall onto the books
      {
        at: [0.04, 1.66, -1.45],
        radius: [0.32, 0.32, 0.62],
        softness: 0.2,
        color: "#FFB060",
        intensity: 0.8,
        mode: "add",
      },
      // a concealed picture light on the two gold discs
      {
        at: [2.68, 2.05, -0.05],
        radius: [0.6, 0.55, 0.35],
        softness: 0.2,
        color: "#FFDDA8",
        intensity: 0.6,
        mode: "add",
      },
      // the string of bulbs is gone: take its glow off the wall
      { at: [0.03, 2.32, -1.3], radius: [0.4, 0.36, 1.9], softness: 0.5, color: "#4A4440", mode: "tint", intensity: 1 },
    ],
  },
  env: { tint: "#B4D2FF", gain: 2.0 },
  grade: {
    saturation: 0.92,
    contrast: 1.18,
    keepLamp: 1,
    shadows: { color: "#10131E", amount: 0.22 },
    highlights: { color: "#FFE6B8", amount: 0.08 },
  },
  post: { contrast: 0.14, vignette: 0.1 },
  window: { sky: { draw: londonSky, width: 2048, height: 1400 } },
  screens: {
    tv: { draw: nightDrive, fps: 12 },
    wall_screen: { draw: champagneDash, fps: 2, width: 512, height: 320 },
  },
  objects: [
    {
      id: "owl",
      url: "owl/object.glb",
      lightmaps: "owl/manifest.json",
      reveal: "fade",
      revealSeconds: 0.45,
      settle: 0.97,
    },
    { id: "desk", url: "desk/object.glb", lightmaps: "desk/manifest.json", reveal: "wave" },
    {
      id: "chain",
      url: "chain/object.glb",
      lightmaps: "chain/manifest.json",
      reveal: "fade",
      revealSeconds: 0.45,
      settle: 0.97,
    },
    {
      id: "bucket",
      url: "bucket/object.glb",
      lightmaps: "bucket/manifest.json",
      reveal: "fade",
      revealSeconds: 0.45,
      settle: 0.97,
    },
    {
      id: "plaques",
      url: "plaques/object.glb",
      lightmaps: "plaques/manifest.json",
      reveal: "fade",
      revealSeconds: 0.5,
      settle: 0.98,
    },
  ],
  emitters: [
    // the strips themselves, tucked under the bench's front lip and the upper shelf's front edge
    {
      id: "desk-led",
      shape: "box",
      at: [0.625, 0.703, -1.45],
      size: [0.006, 0.006, 1.36],
      color: "#FFA048",
      intensity: 2.4,
      reveal: "wave",
    },
    {
      id: "shelf-led",
      shape: "box",
      at: [0.205, 1.853, -1.45],
      size: [0.006, 0.005, 0.88],
      color: "#FFB060",
      intensity: 3,
      reveal: "wave",
    },
  ],
  glints: [
    {
      id: "lamp-gold",
      match: { material: ["pt_chrome", "pt_metal"], prop: "lamp" },
      count: 6,
      size: 0.014,
      intensity: 2,
    },
  ],
  hide: [{ match: { material: "led_string_warm" } }],
  setup(ctx) {
    ctx.group.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]) {
        const f = FINISH[m.name];
        if (!f) continue;
        const sm = m as MeshStandardMaterial;
        if (f.color && sm.color) sm.color.copy(new Color(f.color));
        if (f.metalness !== undefined) sm.metalness = f.metalness;
        if (f.roughness !== undefined) sm.roughness = f.roughness;
      }
    });
    stones = stoneGlints(STONES, LAMP);
    ctx.group.add(stones.points);
  },
  update(_dt, coverage, ctx) {
    if (!stones) return false;
    // the watch is far from the deck: its stones wake as the front reaches the desk
    const k = Math.min(1, Math.max(0, (coverage - 0.7) / 0.25));
    stones.update(ctx.time, k * k * (3 - 2 * k), ctx.camera);
    return k > 0;
  },
  dispose() {
    if (stones) {
      stones.points.geometry.dispose();
      (stones.points.material as Material).dispose();
    }
    stones = null;
  },
};

export default skin;
