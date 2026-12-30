import type { Camera, Object3D, Texture } from "three";
import type { Vec3, WaveEase } from "./wave";

/**
 * ===== The skin format =====
 * A skin is data (this interface) plus optional code hooks, in `lib/room/skins/<id>/index.ts`
 * (default export: a SkinDef). Its files (glb, textures) live in `public/room/skins/<id>/` and are
 * addressed relative to that folder. Everything is optional; an empty skin changes nothing.
 * See README.md in this folder for the room's addressable groups, a complete example and what the
 * baked lighting allows.
 *
 * Colours: '#rrggbb' (sRGB, like CSS) or [r, g, b] in linear light (may exceed 1 for emission).
 * Positions: three.js room coordinates in metres (y up; the deck is at about [3.43, 0.45, -0.2]).
 */
export type ColorInput = string | readonly [number, number, number];

/** A name pattern: exact string, '*' globs ('pt_*'), or a RegExp. */
export type NamePattern = string | RegExp;
export type Names = NamePattern | readonly NamePattern[];

/**
 * Which surfaces a rule addresses. All given fields must match (AND). Rules act per MATERIAL: the
 * room merges static meshes that share a material, so everything drawn with a matched material
 * changes (README lists each material with what uses it). Use `box` to limit a rule to a region of
 * a shared material (e.g. the jacket on the chair inside the shared fabric material).
 */
export interface Selector {
  /** glTF material name ('walls_tex', 'pt_satin', 'sky_backdrop', 'screen:tv' ...). */
  material?: Names;
  /** Mesh/node name as exported ('rug', 'chair_hoodie', 'near_bed'); merged meshes match by any part. */
  mesh?: Names;
  /** Interactive object id ('tv', 'lamp', 'tape_deck', 'books' ...). */
  prop?: Names;
  /** Light-map atlas ('shell' walls/floor/ceiling, 'furniture', 'props', 'deck', 'decktapes'). */
  atlas?: Names;
  /** Exclude anything this selector matches. */
  not?: Selector;
}

/** World-space box [min, max]: the part of the matched surfaces a rule (or a hide) applies to. */
export type Box = readonly [Vec3, Vec3];

export interface SurfaceTexture {
  /** Image URL, relative to public/room/skins/<id>/ (or absolute '/room/...'). */
  url: string;
  /** Tangent-space normal map URL (optional; it changes reflections only: diffuse light is baked). */
  normal?: string;
  normalStrength?: number;
  /** 'world' (default): projected in world space from three sides, no UVs needed. 'uv0': the mesh's own UVs. */
  projection?: "world" | "uv0";
  /** Metres per repeat of the image ('world'), or repeats per UV unit ('uv0'). Default 1. */
  scale?: number;
  /** How much the image replaces the albedo, 0..1. Default 1. */
  amount?: number;
  /** The image's alpha channel is roughness (0 smooth .. 1 rough). */
  roughnessInAlpha?: boolean;
  /** Also emit the image's colour times this (a neon pattern, a lit sign). Default 0. */
  emissive?: number;
}

/** What a skin does to one group of surfaces. Later rules override earlier ones field by field. */
export interface SurfaceRule {
  match: Selector;
  /** Limit to this world box (one box per material per skin; the first rule with a box wins). */
  box?: Box;
  /** Replacement colour (albedo), with amount 0..1 (default 1). Applied first. */
  color?: ColorInput;
  colorAmount?: number;
  /** Replacement texture, over the colour. */
  texture?: SurfaceTexture;
  /** Multiply tint, applied last (default amount 1). */
  tint?: ColorInput;
  tintAmount?: number;
  /** Override roughness / metalness (reflections and the live specular only). */
  roughness?: number;
  metalness?: number;
  /** Added emission (linear light; ~1 = a dimly lit sign, >4 blooms). */
  emissive?: ColorInput;
  emissiveIntensity?: number;
  /** Multiply the baked light on these surfaces (on top of `light`): tint and gain. */
  light?: { tint?: ColorInput; gain?: number };
  /** Multiplier of the wave's rim/rings on these surfaces (0 hides the rim here). Default 1. */
  rim?: number;
}

/**
 * Lighting. The light is baked in two states (lamp on / lamp off) and decoded per fragment; a skin
 * can only re-weight what is in those maps (README "What the lighting can do").
 */
export interface SkinLight {
  /** Light that is in both states (window, dusk fills, night light, string bulbs, hall): tint and gain. */
  ambient?: { tint?: ColorInput; gain?: number };
  /** Light that goes away when the lamp switches off (max(on - off, 0), lamp state only): tint and gain. */
  lamp?: { tint?: ColorInput; gain?: number };
  /** Overall gain with the lamp on / off (cross-fades with the lamp). */
  gainOn?: number;
  gainOff?: number;
  /** Up to 4 shaped light pools on the baked light (see LightPool). */
  pools?: LightPool[];
}

/**
 * A pool of added (or tinted) light on baked surfaces: an ellipsoid around `at`, full inside
 * `softness` of its radius and fading to 0 at the radius. Good for a TV glow, a window wash, a cove
 * light's wash, a sodium bounce; animate `at` from update() for a moving light (headlight sweep).
 */
export interface LightPool {
  at: Vec3;
  /** Radius in metres, or per axis. */
  radius: number | Vec3;
  /** 0..1: the fraction of the radius at full strength. Default 0.2. */
  softness?: number;
  color: ColorInput;
  /** 'add': adds light (units of the bake: 0.1 is a soft wash, 1 is strong). 'tint': multiplies. */
  mode?: "add" | "tint";
  intensity?: number;
  /** 'wave' (default): only where the new look has arrived. 'source': fades in once the front reaches `at`. */
  follow?: "wave" | "source";
  /** Seconds to fade in once the front passes `at` (default 0.8). */
  fadeSeconds?: number;
}

/** Material-level grade, in linear light before tone mapping. It follows the wave per surface. */
export interface SurfaceGrade {
  /** Multiplies all light (1 = unchanged). */
  exposure?: number;
  /** 1 = unchanged, 0 = grey. */
  saturation?: number;
  /** Around mid-grey; 1 = unchanged. */
  contrast?: number;
  /**
   * 0..1: how much the desk lamp's own light is spared from saturation (keeps the lamp pool in full
   * colour while the rest drains). Uses the lamp share of the baked light, so lamp on only.
   */
  keepLamp?: number;
  /** Tint the shadows / highlights toward a colour, amount 0..1. */
  shadows?: { color: ColorInput; amount: number };
  highlights?: { color: ColorInput; amount: number };
}

/**
 * Screen-space grade after tone mapping (display-referred), faded in with the skin's coverage.
 * It affects every pixel including in-world note cards; prefer SurfaceGrade for colour work.
 */
export interface PostGrade {
  /** Per-channel lift (added to blacks), gamma (mid-tones), gain (multiplies). Neutral 0 / 1 / 1. */
  lift?: Vec3;
  gamma?: Vec3;
  gain?: Vec3;
  saturation?: number;
  /** S-curve strength around 0.5 (0 none). */
  contrast?: number;
  /** Extra corner darkening, 0..1. */
  vignette?: number;
  /** Tone curve: points [x, y] in 0..1 (monotonic x), applied to each channel. */
  curve?: ReadonlyArray<readonly [number, number]>;
  /** Extra film grain (display units, the room's own is 0.018). */
  grain?: number;
}

export interface WaveSettings {
  /** Seconds to fill the room (default 5.5). The front's speed follows from the room's size. */
  seconds?: number;
  ease?: WaveEase;
  /** Half-width of the soft edge, metres (0.02 crisp meniscus .. 0.5 slow soak). */
  edge?: number;
  noiseAmp?: number;
  noiseScale?: number;
  flow?: number;
  climb?: number;
  drop?: number;
  /** The bright line at the front: colour, intensity (0 = none) and width in metres. */
  rimColor?: ColorInput;
  rimIntensity?: number;
  rimWidth?: number;
  /** Echo rings behind the front: count 0..4, spacing in metres, intensity relative to the rim. */
  rings?: number;
  ringSpacing?: number;
  ringIntensity?: number;
  /** Refraction of the surface texture under the rim, in pixels (0 = none). */
  refraction?: number;
  /**
   * A band behind the front (two-stage fill, a "wet" zone): `seconds` long; `look` 'new' shows the
   * new look under the band (wet lacquer curing), 'old' shows the old look drained (ink bleeding).
   */
  band?: {
    seconds: number;
    look?: "new" | "old";
    /** 0..1 saturation removed in the band. */
    desaturate?: number;
    /** 0..1 albedo darkening in the band. */
    darken?: number;
    /** 0..1 roughness taken away in the band (wet gloss). */
    gloss?: number;
    tint?: ColorInput;
    tintAmount?: number;
  };
}

/** How the skin leaves when the tape goes back to one without a skin. */
export interface RecedeSettings extends WaveSettings {
  /** 'in' (default): the skin draws back into the deck. 'out': the normal room spreads over it. */
  direction?: "in" | "out";
}

export type Reveal = "wave" | "rise" | "scale" | "fade";

/** An added object: a glb placed in the room, never interactive. */
export interface SkinObject {
  id: string;
  /** glb URL relative to the skin folder. */
  url: string;
  /**
   * Light-map manifest (bake/manifest.json format, atlas files next to it), from
   * room-src/skin_object.py. Without one, baked meshes are lit plainly and `unlit` is advised.
   */
  lightmaps?: string;
  position?: Vec3;
  /** Euler degrees, XYZ. */
  rotation?: Vec3;
  scale?: number | Vec3;
  /** Convert every material to unlit (MeshBasic) with this emission gain (1 = its base colour as is). */
  unlit?: number;
  /** How it appears when the front reaches it (default 'wave': cut by the front per pixel). */
  reveal?: Reveal;
  revealSeconds?: number;
  /** Seconds after the front passes before it starts to appear. */
  delay?: number;
  /** Scale it starts from as it appears (e.g. 0.97 for a slight settle); 1 = none. */
  settle?: number;
}

/** A small emissive part: a strip, a bulb, a candle flame, a soft glow. */
export interface SkinEmitter {
  id: string;
  shape: "box" | "sphere" | "cylinder" | "plane" | "glow";
  at: Vec3;
  /** Size in metres: box/plane [w, h, d]; sphere/glow radius; cylinder [radius, height]. */
  size: number | Vec3 | readonly [number, number];
  rotation?: Vec3;
  color: ColorInput;
  /** Linear emission (1 = its colour; bloom starts near 4). */
  intensity?: number;
  /** Flicker: depth 0..1 and speed (Hz, keep under 3). */
  flicker?: { amount: number; speed?: number };
  reveal?: Exclude<Reveal, "rise">;
  revealSeconds?: number;
  delay?: number;
}

/** Small particle systems in a box (capped: 600 per system, 1500 per skin). */
export interface SkinParticles {
  id: string;
  count: number;
  box: Box;
  color: ColorInput;
  /** Point size in metres. */
  size?: number;
  opacity?: number;
  /** Drift, metres a second (particles wrap inside the box). */
  velocity?: Vec3;
  /** Random wander, metres. */
  wander?: number;
  /** 0..1: how much each particle pulses. */
  twinkle?: number;
  blending?: "add" | "normal";
}

/**
 * Glints: a few crisp, brief star highlights on chosen surfaces that catch the desk lamp as the
 * camera moves (count-capped at 64 per set; kept under the bloom threshold).
 */
export interface SkinGlints {
  id: string;
  match: Selector;
  box?: Box;
  count: number;
  color?: ColorInput;
  /** Size in metres. */
  size?: number;
  /** Peak brightness (linear; keep under 3 to stay out of bloom). */
  intensity?: number;
  /** Where the light comes from (default: the desk lamp). */
  light?: Vec3;
}

/** Fade out (and back) an existing effect mesh, e.g. the coffee steam 'mug__steam'. */
export interface SkinStop {
  mesh: Names;
  /** Seconds to fade once the front reaches it (default 1). */
  seconds?: number;
  /** A ShaderMaterial uniform to scale (default: material.opacity, else visibility). */
  uniform?: string;
}

/** Move an existing non-interactive mesh (unmerged ones only, e.g. 'blind'). */
export interface SkinMove {
  mesh: Names;
  offset: Vec3;
  seconds?: number;
}

/** Info handed to painters each time they draw. */
export interface PaintInfo {
  /** Seconds since the skin was applied. */
  time: number;
  dt: number;
  /** This skin's coverage of the room, 0..1. */
  coverage: number;
  /** The picture the surface shows without the skin (the screen's own canvas or video), if any. */
  source: CanvasImageSource | null;
  reducedMotion: boolean;
}

export type Painter = (g: CanvasRenderingContext2D, width: number, height: number, info: PaintInfo) => void;

/** Draw what a screen shows (by screen id: 'tv', 'wall_screen', 'monitor', 'laptop', 'phone', 'tape_readout'). */
export interface SkinScreen {
  draw: Painter;
  width?: number;
  height?: number;
  /** Redraws a second (default 15; 0 = once). */
  fps?: number;
}

/**
 * A layer drawn on surfaces (projected flat across their combined bounding box): rain on the
 * window glass. 'color' composites the canvas (straight alpha). 'refract' reads the canvas as a
 * drop map: R,G = offset of the view ray (0.5 = none), B = brightness (0.5 = none), A = coverage;
 * covered pixels show the sky behind, bent by the offset (window glass only).
 */
export interface SkinOverlay {
  match: Selector;
  draw: Painter;
  mode?: "color" | "refract";
  width?: number;
  height?: number;
  fps?: number;
  /** Refraction strength (view-ray offset at R or G = 0 or 1). Default 0.08. */
  strength?: number;
}

/** The window's outside view: a picture, or a vertical gradient (top first). */
export interface SkinWindow {
  sky?:
    | { url: string }
    | { gradient: ReadonlyArray<readonly [number, ColorInput]> }
    | { draw: Painter; width?: number; height?: number };
  /** Brightness of the sky (default: the room's own). */
  intensity?: number;
}

/** Handed to setup/update: the skin's own corner of the room. */
export interface SkinContext {
  /** Added to the scene while the skin shows; objects added here follow the wave (call adopt()). */
  readonly group: Object3D;
  /** Make an object you built follow the wave: its materials get the skin's presence patch. */
  adopt(object: Object3D): void;
  /** Loads a texture relative to the skin folder (cached). */
  texture(url: string): Promise<Texture>;
  /** The skin's light pools by index (move `at`, change intensity in update()). */
  pool(index: number): LightPool | null;
  readonly camera: Camera;
  readonly source: Vec3;
  /** Seconds since applied. */
  readonly time: number;
  readonly reducedMotion: boolean;
  /** Ask for frames (anything that animates must return true from update or call this). */
  wake(): void;
}

export interface SkinDef {
  /** Must equal the folder name. */
  id: string;
  wave?: WaveSettings;
  recede?: RecedeSettings;
  surfaces?: SurfaceRule[];
  light?: SkinLight;
  /** Reflections (environment map) tint and gain. */
  env?: { tint?: ColorInput; gain?: number };
  grade?: SurfaceGrade;
  post?: PostGrade;
  window?: SkinWindow;
  screens?: Record<string, SkinScreen>;
  overlays?: SkinOverlay[];
  objects?: SkinObject[];
  emitters?: SkinEmitter[];
  particles?: SkinParticles[];
  glints?: SkinGlints[];
  /** Hide non-interactive surfaces (whole materials, or inside a box). Interactive ones refuse. */
  hide?: Array<{ match: Selector; box?: Box }>;
  stop?: SkinStop[];
  move?: SkinMove[];
  /** Runs once after the skin's assets load, before its first wave. */
  setup?(ctx: SkinContext): void | Promise<void>;
  /** Every frame while the skin shows. Return true while it animates (keeps the room drawing). */
  update?(dt: number, coverage: number, ctx: SkinContext): boolean | void;
  dispose?(ctx: SkinContext): void;
}
