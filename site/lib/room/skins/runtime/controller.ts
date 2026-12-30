import {
  Box3,
  CanvasTexture,
  Color,
  Euler,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
  ClampToEdgeWrapping,
  type Camera,
  type Material,
  type Mesh,
  type Object3D,
  type Scene,
  type ShaderMaterial,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { fileAtlas, normalizeBakeManifest, type LightMaps } from "../../engine/lightmap";
import { prepareRoom } from "../../engine/loader";
import { fetchBytes, fetchJSON, isAbortError, mimeFromUrl } from "../../engine/net";
import { resolvePropId, type HoverFx } from "../../engine/picking";
import { loadSkinDef, skinBase } from "../index";
import { namesMatch, selectorMatches } from "../select";
import type {
  ColorInput,
  LightPool,
  Painter,
  PostGrade,
  SkinContext,
  SkinDef,
  SkinObject,
  SkinScreen,
  SurfaceRule,
} from "../types";
import {
  DEFAULT_SHAPE,
  easeWave,
  frontAt,
  frontRange,
  maxDistance,
  revealAt,
  waveDistance,
  type FrontRange,
  type Vec3,
  type WaveShape,
} from "../wave";
import {
  GLINTS_PER_SET,
  PARTICLES_PER_SKIN,
  PARTICLES_PER_SYSTEM,
  buildEmitter,
  buildGlints,
  buildParticles,
  flicker,
  sampleSurface,
  type EmitterInst,
  type GlintInst,
  type ParticleInst,
  type Rgb,
} from "./fx";
import {
  createShared,
  neutralSlot,
  newRecord,
  overlayUniforms,
  patchMaterial,
  patchable,
  screenUniforms,
  whiteTexture,
  writeSlot,
  type MatRecord,
  type SkinShared,
  type SlotParams,
} from "./materials";

/**
 * The skin runtime: loads skins, patches the room's materials (once, the first time any skin is
 * asked for), and runs the wave between looks. See ../README.md for the model; in short:
 *
 *   slot 0 = the look the room shows (null = the normal room), slot 1 = the look the wave brings.
 *   A transition moves the front from the deck through the room; when it ends, slot 1 becomes
 *   slot 0. A request during a transition makes the running one finish quickly first.
 */

export interface PostUniforms {
  uSkinPost: { value: number };
  uSkinPostA: {
    value: { x: number; y: number; z: number; w: number; set(x: number, y: number, z: number, w: number): unknown };
  };
  uSkinPostLift: { value: Vector3 };
  uSkinPostGamma: { value: Vector3 };
  uSkinPostGain: { value: Vector3 };
  uSkinCurve: { value: Texture };
  /** The curve's bytes (256 x 1 RGBA), written in place. */
  curveData: Uint8Array;
  curveTex: Texture & { needsUpdate: boolean };
}

export interface SkinDeps {
  scene: Scene;
  root: Object3D;
  camera: Camera;
  lightMaps: LightMaps;
  hover: HoverFx;
  screens: Map<string, Mesh[]>;
  assetBase: string;
  reducedMotion: boolean;
  /** Wave source (the deck). */
  source: Vec3;
  /** The room's extent (for the wave's length), and the window's glass. */
  roomBox: Box3;
  windowBox: Box3 | null;
  /** Compiles what is new in the scene (the loop holds meanwhile). */
  compile(): Promise<void>;
  /** The screen-space grade's uniforms (renderer). */
  post: PostUniforms;
  /** The lamp's position (glints' default light). */
  lamp: Vector3 | null;
  wake(): void;
  /** Canvas height in device pixels and the camera's vertical fov (particle sizes). */
  viewHeight(): number;
  /** Tooling: the travelling wave even under reduced motion (`?skinwave=1`, dev only). */
  forceWave?: boolean;
  /** The lamp-off light maps are wanted (they separate lamp from ambient light). */
  preloadOff(): void;
  isOffLoaded(): boolean;
}

export interface SkinRequestOptions {
  /** No wave: the look is simply there (a room loading with the tape already in the deck). */
  instant?: boolean;
}

export interface SkinController {
  request(id: string | null, opts?: SkinRequestOptions): void;
  /** Hold the current transition at a coverage (tooling); null lets it run again. */
  jump(coverage: number | null): void;
  /** The TV's tape: the skin recedes quickly while true, and comes back after. */
  suspend(on: boolean): void;
  /** Per frame. Returns true while anything moves. */
  update(nowMs: number, dt: number): boolean;
  readonly animating: boolean;
  state(): {
    want: string | null;
    under: string | null;
    over: string | null;
    coverage: number;
    running: boolean;
    frozen: number | null;
    loading: string | null;
  };
  /** Every addressable group (material) with what draws with it. */
  groups(): Array<{
    material: string;
    meshes: string[];
    props: string[];
    atlases: string[];
    interactive: boolean;
    lightMapped: boolean;
  }>;
  dispose(): void;
}

// --- colours and params ------------------------------------------------------------------------

const tmpColor = new Color();
/** rgb() into an existing array (per-frame use). */
export function rgbInto(out: Rgb, c: ColorInput): Rgb {
  if (typeof c === "string") {
    tmpColor.set(c);
    out[0] = tmpColor.r;
    out[1] = tmpColor.g;
    out[2] = tmpColor.b;
  } else {
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
  }
  return out;
}
export function rgb(c: ColorInput | undefined, fallback: Rgb = [1, 1, 1]): Rgb {
  if (c === undefined) return fallback;
  if (typeof c === "string") {
    tmpColor.set(c);
    return [tmpColor.r, tmpColor.g, tmpColor.b];
  }
  return [c[0], c[1], c[2]];
}

interface ResolvedWave extends WaveShape {
  rim: Rgb;
  rimIntensity: number;
  rimWidth: number;
  ringIntensity: number;
  refraction: number;
  bandLookNew: boolean;
  bandDesat: number;
  bandDarken: number;
  bandGloss: number;
  bandTint: Rgb;
  bandTintAmount: number;
}

function resolveWave(w: SkinDef["wave"] | undefined, over?: SkinDef["recede"]): ResolvedWave {
  const s = { ...w, ...over };
  const band = s.band;
  return {
    seconds: s.seconds ?? DEFAULT_SHAPE.seconds,
    ease: s.ease ?? DEFAULT_SHAPE.ease,
    direction: (over as { direction?: "in" | "out" } | undefined)?.direction ?? "out",
    edge: s.edge ?? DEFAULT_SHAPE.edge,
    noiseAmp: s.noiseAmp ?? DEFAULT_SHAPE.noiseAmp,
    noiseScale: s.noiseScale ?? DEFAULT_SHAPE.noiseScale,
    flow: s.flow ?? DEFAULT_SHAPE.flow,
    climb: s.climb ?? DEFAULT_SHAPE.climb,
    drop: s.drop ?? DEFAULT_SHAPE.drop,
    bandSeconds: band?.seconds ?? 0,
    rings: Math.min(4, Math.max(0, Math.round(s.rings ?? DEFAULT_SHAPE.rings))),
    ringSpacing: s.ringSpacing ?? DEFAULT_SHAPE.ringSpacing,
    rim: rgb(s.rimColor, [1, 0.97, 0.9]),
    rimIntensity: s.rimIntensity ?? 1,
    rimWidth: s.rimWidth ?? 0.018,
    ringIntensity: s.ringIntensity ?? 0.5,
    refraction: s.refraction ?? 5,
    bandLookNew: (band?.look ?? "new") === "new",
    bandDesat: band?.desaturate ?? 0,
    bandDarken: band?.darken ?? 0,
    bandGloss: band?.gloss ?? 0,
    bandTint: rgb(band?.tint),
    bandTintAmount: band?.tintAmount ?? 0,
  };
}

/** The wave used to leave a look for the normal room. */
function recedeOf(def: SkinDef): ResolvedWave {
  const base = def.wave ?? {};
  const r = def.recede ?? {};
  return resolveWave({ ...base, seconds: (base.seconds ?? DEFAULT_SHAPE.seconds) / 1.3 }, { direction: "in", ...r });
}

const FAST: ResolvedWave = {
  ...resolveWave({ seconds: 1.1, ease: "linear", rimIntensity: 0.3, rings: 0, noiseAmp: 0.1 }, { direction: "in" }),
};

// --- looks ---------------------------------------------------------------------------------------

interface Item {
  root: Object3D;
  reveal: "wave" | "rise" | "scale" | "fade";
  seconds: number;
  delay: number;
  settle: number;
  dist: number;
  height: number;
  baseY: number;
  baseScale: Vector3;
  records: MatRecord[];
  /** Opacity of each material when fully shown (fade). */
  opacity: number[];
  emitter: EmitterInst | null;
}

interface PaintTarget {
  painter: Painter;
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  tex: CanvasTexture;
  fps: number;
  last: number;
  drawn: boolean;
}

interface ScreenInst extends PaintTarget {
  id: string;
  meshes: Mesh[];
  records: MatRecord[];
  dist: number;
}

interface OverlayInst extends PaintTarget {
  records: MatRecord[];
  refract: boolean;
  strength: number;
}

interface PoolInst {
  def: LightPool;
  dist: number;
}

interface StopInst {
  meshes: Mesh[];
  seconds: number;
  uniform: string | null;
  dist: number;
  factor: number;
}

interface MoveInst {
  mesh: Mesh;
  base: Vector3;
  offset: Vector3;
  seconds: number;
  dist: number;
}

interface Look {
  id: string;
  def: SkinDef;
  base: string;
  wave: ResolvedWave;
  recede: ResolvedWave;
  slots: Map<MatRecord, SlotParams>;
  items: Item[];
  particles: ParticleInst[];
  glints: GlintInst[];
  screens: ScreenInst[];
  overlays: OverlayInst[];
  pools: PoolInst[];
  stops: StopInst[];
  moves: MoveInst[];
  group: Group;
  light: {
    amb: [number, number, number, number];
    lamp: [number, number, number, number];
    gainOn: number;
    gainOff: number;
  };
  env: [number, number, number, number];
  grade: {
    g0: [number, number, number, number];
    sh: [number, number, number, number];
    hi: [number, number, number, number];
  };
  post: PostVals | null;
  ctx: SkinContext & { time: number };
  animated: boolean;
  textures: Map<string, Promise<Texture>>;
  inScene: boolean;
  /** The window view this look shows (refraction through overlays reads it). */
  skyTex: Texture | null;
}

interface PostVals {
  lift: Vec3;
  gamma: Vec3;
  gain: Vec3;
  saturation: number;
  contrast: number;
  vignette: number;
  grain: number;
  curve: Uint8Array;
}

const IDENTITY_CURVE = (() => {
  const a = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) a.set([i, i, i, 255], i * 4);
  return a;
})();

function curveBytes(points: ReadonlyArray<readonly [number, number]> | undefined): Uint8Array {
  if (!points?.length) return IDENTITY_CURVE;
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    let y = pts[0]![1];
    if (x >= pts[pts.length - 1]![0]) y = pts[pts.length - 1]![1];
    else
      for (let k = 0; k + 1 < pts.length; k++) {
        const [x0, y0] = pts[k]!;
        const [x1, y1] = pts[k + 1]!;
        if (x >= x0 && x <= x1) {
          const t = (x - x0) / Math.max(1e-6, x1 - x0);
          const s = t * t * (3 - 2 * t);
          y = y0 + (y1 - y0) * s;
          break;
        }
      }
    const v = Math.round(Math.min(1, Math.max(0, y)) * 255);
    out.set([v, v, v, 255], i * 4);
  }
  return out;
}

function postVals(p: PostGrade | undefined): PostVals | null {
  if (!p) return null;
  return {
    lift: p.lift ?? [0, 0, 0],
    gamma: p.gamma ?? [1, 1, 1],
    gain: p.gain ?? [1, 1, 1],
    saturation: p.saturation ?? 1,
    contrast: p.contrast ?? 0,
    vignette: p.vignette ?? 0,
    grain: p.grain ?? 0,
    curve: curveBytes(p.curve),
  };
}

const NEUTRAL_POST: PostVals = {
  lift: [0, 0, 0],
  gamma: [1, 1, 1],
  gain: [1, 1, 1],
  saturation: 1,
  contrast: 0,
  vignette: 0,
  grain: 0,
  curve: IDENTITY_CURVE,
};

/** Each network fetch of a skin (its code, a texture, a model) gets this long. Compiling is not timed. */
const LOAD_TIMEOUT_MS = 15000;

function timed<T>(p: Promise<T>, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what}: no answer in ${LOAD_TIMEOUT_MS / 1000} s`)), LOAD_TIMEOUT_MS);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
const DEG = Math.PI / 180;

function boxOf(b: readonly [Vec3, Vec3]): [number, number, number, number, number, number] {
  return [b[0][0], b[0][1], b[0][2], b[1][0], b[1][1], b[1][2]];
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, g: canvas.getContext("2d")! };
}

// --- the controller --------------------------------------------------------------------------------

export function createSkinController(deps: SkinDeps): SkinController {
  const shared: SkinShared = createShared();
  const records: MatRecord[] = [];
  const recordOf = new Map<Material, MatRecord>();
  let patched = false;
  const looks = new Map<string, Promise<Look | null>>();
  const loaded = new Map<string, Look>();
  const failed = new Set<string>();
  let disposed = false;

  let under: Look | null = null;
  let over: Look | null = null;
  let want: string | null = null;
  let wantInstant = false;
  let loading: string | null = null;
  let suspended = false;
  let frozen: number | null = null;

  interface Run {
    to: Look | null;
    w: ResolvedWave;
    range: FrontRange;
    dir: "out" | "in";
    start: number;
    fastFrom: number;
    fastStart: number;
    xfade: boolean;
    c: number;
  }
  let run: Run | null = null;
  let maxD = 6;
  const src: Vec3 = deps.source;
  shared.uSkinSrc.value.set(src[0], src[1], src[2], DEFAULT_SHAPE.climb);
  let clock = 0;
  let animatingNow = false;

  // --- records: the room's materials ---------------------------------------------------------
  function collect(): void {
    deps.root.updateMatrixWorld(true);
    deps.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || o.userData.skinOwned) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || !patchable(m)) continue;
        let rec = recordOf.get(m);
        if (!rec) {
          rec = newRecord(m);
          recordOf.set(m, rec);
          records.push(rec);
        }
        rec.meshes.push(mesh);
        const parts = (mesh.userData.mergedFrom as string[] | undefined) ?? [mesh.name];
        for (const n of parts) rec.meshNames.add(n);
        const prop = resolvePropId(mesh);
        if (prop) {
          rec.props.add(prop);
          rec.interactive = true;
        }
        const atlas = (mesh.userData.room as { atlas?: string } | undefined)?.atlas;
        if (atlas) rec.atlases.add(atlas);
      }
    });
    // the sky: its wave position is clamped into the window, so the view changes as the front passes the glass
    const sky = records.find((r) => r.name === "sky_backdrop");
    if (sky && deps.windowBox && !deps.windowBox.isEmpty()) {
      const b = deps.windowBox;
      sky.u.uSkClamp.value[0]!.set(b.min.x, b.min.y, b.min.z, 1);
      sky.u.uSkClamp.value[1]!.set(b.max.x, b.max.y, b.max.z, 0);
    }
    const s = deps.roomBox;
    maxD = maxDistance(
      [s.min.x, s.min.y, s.min.z],
      [s.max.x, s.max.y, s.max.z],
      src,
      DEFAULT_SHAPE.climb,
      DEFAULT_SHAPE.drop,
    );
  }

  /** First skin ever asked for: patch every room material and compile (once per room). */
  let collected = false;
  function ensureCollected(): void {
    if (collected) return;
    collected = true;
    collect();
    // the lamp-off maps separate lamp from ambient light: fetch them now, alongside the skin's files
    deps.preloadOff();
  }

  /** The first skin: patch every room material (compiled with the look's own new programs). */
  function ensurePatched(): void {
    if (patched) return;
    ensureCollected();
    for (const r of records) patchMaterial(r, shared, r.overlay !== null, r.screen !== null);
    patched = true;
  }

  // --- loading a look -------------------------------------------------------------------------
  /** `flip`: images upright for world/uv0 projection (true), or top row at v = 0 like the room's glTF UVs (the sky). */
  function textureLoader(look: { base: string; textures: Map<string, Promise<Texture>> }, data = false, flip = true) {
    return (url: string): Promise<Texture> => {
      const full = /^(https?:)?\//.test(url) ? url : `${look.base}${url}`;
      const key = `${data ? "d" : "c"}${flip ? "" : "n"}:${full}`;
      let p = look.textures.get(key);
      if (!p) {
        p = (async () => {
          const got = await timed(fetchBytes(full, {}), full);
          if (!got) throw new Error(`missing ${full}`);
          const bitmap = await createImageBitmap(new Blob([got.buffer], { type: mimeFromUrl(full) }), {
            imageOrientation: flip ? "flipY" : "from-image",
            colorSpaceConversion: data ? "none" : "default",
          });
          const tex = new Texture(bitmap);
          tex.flipY = false;
          tex.wrapS = tex.wrapT = RepeatWrapping;
          tex.colorSpace = data ? NoColorSpace : SRGBColorSpace;
          tex.anisotropy = 8;
          tex.minFilter = LinearMipmapLinearFilter;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
          tex.userData.bitmap = bitmap;
          return tex;
        })();
        look.textures.set(key, p);
      }
      return p;
    };
  }

  async function resolveSurfaces(look: Look): Promise<void> {
    const def = look.def;
    const rules: SurfaceRule[] = [...(def.surfaces ?? [])];
    const color = textureLoader(look);
    const data = textureLoader(look, true);
    // the window's view is a rule on the sky backdrop
    const sky = records.find((r) => r.name === "sky_backdrop");
    if (def.window?.sky && sky) {
      let tex: Texture | null = null;
      const s = def.window.sky;
      if ("url" in s) tex = await textureLoader(look, false, false)(s.url);
      else {
        const w = "draw" in s ? (s.width ?? 1024) : 4;
        const h = "draw" in s ? (s.height ?? 1024) : 256;
        const { canvas, g } = makeCanvas(w, h);
        if ("gradient" in s) {
          const grad = g.createLinearGradient(0, 0, 0, h);
          for (const [at, c] of s.gradient)
            grad.addColorStop(
              Math.min(1, Math.max(0, at)),
              typeof c === "string"
                ? c
                : `rgb(${c.map((x) => Math.round(Math.pow(Math.min(1, x), 1 / 2.2) * 255)).join(",")})`,
            );
          g.fillStyle = grad;
          g.fillRect(0, 0, w, h);
        } else s.draw(g, w, h, { time: 0, dt: 0, coverage: 0, source: null, reducedMotion: deps.reducedMotion });
        tex = new CanvasTexture(canvas);
        tex.colorSpace = SRGBColorSpace;
        // the sky's UVs follow glTF: the picture's top row at v = 0
        tex.flipY = false;
      }
      tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
      const strength = (sky.material as MeshBasicMaterial).color?.r ?? 1;
      const k = def.window.intensity ?? strength;
      look.skyTex = tex;
      rules.unshift({ match: { material: "sky_backdrop" }, tint: [k, k, k] });
      // texture assigned below (a Texture, not a URL)
      look.slots.set(sky, { ...neutralSlot(), map: tex, tex: [1, 1, 1, 0] });
    }
    for (const rec of records) {
      let p: SlotParams | null = look.slots.get(rec) ?? null;
      for (const r of rules) {
        if (!selectorMatches(r.match, rec)) continue;
        p ??= neutralSlot();
        if (r.box && !p.box) p.box = boxOf(r.box);
        if (r.color !== undefined) p.color = [...rgb(r.color), r.colorAmount ?? 1];
        if (r.tint !== undefined) p.tint = [...rgb(r.tint), r.tintAmount ?? 1];
        if (r.texture) {
          const t = r.texture;
          try {
            p.map = await color(t.url);
            p.normal = t.normal ? await data(t.normal) : null;
          } catch (err) {
            console.warn(`[skin] ${look.id}: texture ${t.url} failed`, err);
            continue;
          }
          const scale = t.scale ?? 1;
          const uv = t.projection === "uv0";
          p.tex = [uv ? scale : 1 / Math.max(1e-3, scale), t.amount ?? 1, uv ? 1 : 0, t.emissive ?? 0];
          p.texOpt = [t.roughnessInAlpha ? 1 : 0, t.normalStrength ?? 1, p.normal ? 1 : 0, 0];
        }
        if (r.roughness !== undefined) p.rm = [r.roughness, 1, p.rm[2], p.rm[3]];
        if (r.metalness !== undefined) p.rm = [p.rm[0], p.rm[1], r.metalness, 1];
        if (r.emissive !== undefined) {
          const k = r.emissiveIntensity ?? 1;
          const c = rgb(r.emissive);
          p.em = [c[0] * k, c[1] * k, c[2] * k];
        }
        if (r.light) p.light = [...rgb(r.light.tint), r.light.gain ?? 1];
        if (r.rim !== undefined) p.rim = r.rim;
      }
      if (p) look.slots.set(rec, p);
    }
    for (const h of def.hide ?? []) {
      for (const rec of records) {
        if (!selectorMatches(h.match, rec)) continue;
        if (rec.interactive && !h.box) {
          console.warn(
            `[skin] ${look.id}: "${rec.name}" is interactive; it cannot be hidden (use a box clear of the object)`,
          );
          continue;
        }
        const p = look.slots.get(rec) ?? neutralSlot();
        p.hide = h.box ? boxOf(h.box) : true;
        look.slots.set(rec, p);
      }
    }
  }

  async function loadObject(look: Look, o: SkinObject): Promise<Item | null> {
    const url = /^(https?:)?\//.test(o.url) ? o.url : `${look.base}${o.url}`;
    const got = await timed(fetchBytes(url, { accept: "model/gltf-binary" }), url);
    if (!got) throw new Error(`missing ${url}`);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const dir = url.slice(0, url.lastIndexOf("/") + 1);
    const gltf = await loader.parseAsync(got.buffer, dir);
    const root = gltf.scene;
    // skin objects are never interactive: no prop or screen tags reach the room
    root.traverse((n) => {
      delete n.userData.prop;
      delete n.userData.screen;
      const g = (n as Mesh).geometry;
      if (g?.userData) {
        delete g.userData.prop;
        delete g.userData.screen;
      }
      n.userData.skinOwned = 1;
    });
    if (o.lightmaps) {
      const murl = /^(https?:)?\//.test(o.lightmaps) ? o.lightmaps : `${look.base}${o.lightmaps}`;
      const manifest = await timed(fetchJSON(murl, new AbortController().signal), murl);
      const mdir = murl.slice(0, murl.lastIndexOf("/") + 1);
      for (const a of normalizeBakeManifest(manifest)) {
        if (deps.lightMaps.has(a.id)) continue;
        deps.lightMaps.add(fileAtlas(a, mdir));
      }
      await timed(deps.lightMaps.loadState("on"), `${murl} light maps`);
      if (deps.isOffLoaded()) await timed(deps.lightMaps.loadState("off"), `${murl} light maps`);
    }
    if (o.position) root.position.set(...o.position);
    if (o.rotation) root.rotation.copy(new Euler(o.rotation[0] * DEG, o.rotation[1] * DEG, o.rotation[2] * DEG));
    if (typeof o.scale === "number") root.scale.setScalar(o.scale);
    else if (o.scale) root.scale.set(...o.scale);
    root.updateMatrixWorld(true);
    prepareRoom(root, { lightMaps: deps.lightMaps, hover: deps.hover, merge: false });
    // the room has no live lights (all light is baked): a lit material without a light map would be black
    root.traverse((n) => {
      const mesh = n as Mesh;
      if (!mesh.isMesh || o.unlit !== undefined) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const lm = m as Material & { lightMap?: Texture | null };
        if ("lightMap" in lm && !lm.lightMap) deps.lightMaps.attachPlain(m);
      }
    });
    const mats: MatRecord[] = [];
    const reveal = o.reveal ?? "wave";
    root.traverse((n) => {
      const mesh = n as Mesh;
      if (!mesh.isMesh) return;
      n.userData.skinOwned = 1;
      if (o.unlit !== undefined) {
        const old = mesh.material as Material & { color?: Color; map?: Texture | null };
        const m = new MeshBasicMaterial({
          color: (old.color ?? new Color(1, 1, 1)).clone().multiplyScalar(o.unlit),
          map: old.map ?? null,
        });
        m.name = old.name;
        mesh.material = m;
      }
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (!patchable(m)) continue;
        if (reveal === "fade") m.transparent = true;
        const rec = newRecord(m, look);
        rec.meshes.push(mesh);
        patchMaterial(rec, shared, false);
        mats.push(rec);
      }
    });
    const box = new Box3().setFromObject(root);
    const c = box.getCenter(new Vector3());
    return {
      root,
      reveal,
      seconds: o.revealSeconds ?? (reveal === "wave" ? 0 : 0.6),
      delay: o.delay ?? 0,
      settle: o.settle ?? 1,
      dist: waveDistance([c.x, box.min.y, c.z], src, look.wave.climb, look.wave.drop),
      height: box.max.y - box.min.y,
      baseY: root.position.y,
      baseScale: root.scale.clone(),
      records: mats,
      opacity: mats.map((r) => (r.material as Material & { opacity: number }).opacity),
      emitter: null,
    };
  }

  function meshesNamed(names: Parameters<typeof namesMatch>[0]): Mesh[] {
    const out: Mesh[] = [];
    deps.root.traverse((o) => {
      if ((o as Mesh).isMesh && namesMatch(names, [o.name])) out.push(o as Mesh);
    });
    return out;
  }

  function distOf(o: Object3D): number {
    const b = new Box3().setFromObject(o);
    const c = b.getCenter(new Vector3());
    return waveDistance([c.x, c.y, c.z], src, DEFAULT_SHAPE.climb, DEFAULT_SHAPE.drop);
  }

  function paintTarget(painter: Painter, w: number, h: number, fps: number, data: boolean): PaintTarget {
    const { canvas, g } = makeCanvas(w, h);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = data ? NoColorSpace : SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    return { painter, canvas, g, tex, fps, last: -1, drawn: false };
  }

  async function buildLook(id: string): Promise<Look | null> {
    const def = await timed(loadSkinDef(id), `skin ${id}`).catch((err: unknown) => {
      console.warn(`[skin] "${id}"`, err);
      return null;
    });
    if (!def) return null;
    // every fetch first, then the patching and one compile: a compile blocks the main thread for a
    // while on slow devices, and nothing should be waiting on the network meanwhile
    ensureCollected();
    const base = skinBase(deps.assetBase, id);
    const group = new Group();
    group.name = `skin:${id}`;
    const look: Look = {
      id,
      def,
      base,
      wave: resolveWave(def.wave),
      recede: recedeOf(def),
      slots: new Map(),
      items: [],
      particles: [],
      glints: [],
      screens: [],
      overlays: [],
      pools: [],
      stops: [],
      moves: [],
      group,
      light: {
        amb: [...rgb(def.light?.ambient?.tint), def.light?.ambient?.gain ?? 1],
        lamp: [...rgb(def.light?.lamp?.tint), def.light?.lamp?.gain ?? 1],
        gainOn: def.light?.gainOn ?? 1,
        gainOff: def.light?.gainOff ?? 1,
      },
      env: [...rgb(def.env?.tint), def.env?.gain ?? 1],
      grade: {
        g0: [def.grade?.exposure ?? 1, def.grade?.saturation ?? 1, def.grade?.contrast ?? 1, def.grade?.keepLamp ?? 0],
        sh: [...rgb(def.grade?.shadows?.color), def.grade?.shadows?.amount ?? 0],
        hi: [...rgb(def.grade?.highlights?.color), def.grade?.highlights?.amount ?? 0],
      },
      post: postVals(def.post),
      textures: new Map(),
      animated: false,
      inScene: false,
      skyTex: null,
      ctx: null as unknown as Look["ctx"],
    };
    const loadTex = textureLoader(look);
    look.ctx = {
      group,
      adopt(object: Object3D) {
        object.traverse((n) => {
          const mesh = n as Mesh;
          n.userData.skinOwned = 1;
          if (!mesh.isMesh) return;
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            if (!patchable(m) || recordOf.has(m)) continue;
            const rec = newRecord(m, look);
            rec.meshes.push(mesh);
            recordOf.set(m, rec);
            patchMaterial(rec, shared, false);
            look.items.push({
              root: mesh,
              reveal: "wave",
              seconds: 0,
              delay: 0,
              settle: 1,
              dist: 0,
              height: 0,
              baseY: mesh.position.y,
              baseScale: mesh.scale.clone(),
              records: [rec],
              opacity: [1],
              emitter: null,
            });
          }
        });
      },
      texture: loadTex,
      pool: (i) => look.pools[i]?.def ?? null,
      camera: deps.camera,
      source: src,
      time: 0,
      reducedMotion: deps.reducedMotion,
      wake: deps.wake,
    };
    await resolveSurfaces(look);

    // added objects
    for (const o of def.objects ?? []) {
      try {
        const item = await loadObject(look, o);
        if (item) {
          look.items.push(item);
          group.add(item.root);
        }
      } catch (err) {
        if (isAbortError(err)) throw err;
        console.warn(`[skin] ${id}: object "${o.id}" failed`, err);
      }
    }
    // emitters
    for (const e of def.emitters ?? []) {
      const inst = buildEmitter(e, rgb(e.color));
      inst.mesh.userData.skinOwned = 1;
      const rec = newRecord(inst.material, look);
      rec.meshes.push(inst.mesh);
      patchMaterial(rec, shared, false);
      group.add(inst.mesh);
      const reveal = e.reveal ?? "fade";
      look.items.push({
        root: inst.mesh,
        reveal,
        seconds: e.revealSeconds ?? 1,
        delay: e.delay ?? 0,
        settle: 1,
        dist: waveDistance(e.at, src, look.wave.climb, look.wave.drop),
        height: 0,
        baseY: inst.mesh.position.y,
        baseScale: inst.mesh.scale.clone(),
        records: [rec],
        opacity: [1],
        emitter: inst,
      });
      if (e.flicker || inst.billboard) look.animated = true;
    }
    // particles
    let budget = PARTICLES_PER_SKIN;
    for (const p of def.particles ?? []) {
      const n = Math.max(0, Math.min(PARTICLES_PER_SYSTEM, budget, Math.round(p.count)));
      if (!n) continue;
      budget -= n;
      const inst = buildParticles(p, rgb(p.color), n, shared);
      inst.points.userData.skinOwned = 1;
      group.add(inst.points);
      look.particles.push(inst);
      look.animated = true;
    }
    // glints
    for (const gdef of def.glints ?? []) {
      const meshes = records.filter((r) => selectorMatches(gdef.match, r)).flatMap((r) => r.meshes);
      const sample = sampleSurface(meshes, Math.min(GLINTS_PER_SET, gdef.count), gdef.box);
      if (!sample.n) continue;
      const light = gdef.light ? new Vector3(...gdef.light) : (deps.lamp ?? new Vector3(1.6, 1.4, -0.5));
      const inst = buildGlints(gdef, rgb(gdef.color, [1, 0.95, 0.85]), sample, light, shared);
      inst.points.userData.skinOwned = 1;
      group.add(inst.points);
      look.glints.push(inst);
      look.animated = true;
    }
    // light pools
    for (const pool of (def.light?.pools ?? []).slice(0, 4)) {
      look.pools.push({ def: { ...pool }, dist: waveDistance(pool.at, src, look.wave.climb, look.wave.drop) });
    }
    let repatched = false;
    // screens (by screen id)
    for (const [sid, sdef] of Object.entries(def.screens ?? {}) as [string, SkinScreen][]) {
      const meshes = deps.screens.get(sid) ?? [];
      if (!meshes.length) {
        console.warn(`[skin] ${id}: no screen "${sid}"`);
        continue;
      }
      const t = paintTarget(sdef.draw, sdef.width ?? 512, sdef.height ?? 384, sdef.fps ?? 15, false);
      const recs: MatRecord[] = [];
      for (const m of meshes) {
        const rec = recordOf.get(m.material as Material);
        if (!rec || recs.includes(rec)) continue;
        if (!rec.screen) {
          rec.screen = screenUniforms();
          if (rec.patched) {
            patchMaterial(rec, shared, rec.overlay !== null, true);
            repatched = true;
          }
        }
        recs.push(rec);
      }
      const inst: ScreenInst = { ...t, id: sid, meshes, records: recs, dist: distOf(meshes[0]!) };
      look.screens.push(inst);
      if ((sdef.fps ?? 15) > 0) look.animated = true;
    }
    // overlays (re-patch the matched materials with the layer)
    for (const odef of def.overlays ?? []) {
      const recs = records.filter((r) => selectorMatches(odef.match, r));
      if (!recs.length) continue;
      const refract = odef.mode === "refract";
      const t = paintTarget(odef.draw, odef.width ?? 512, odef.height ?? 512, odef.fps ?? 20, refract);
      for (const r of recs) {
        if (!r.overlay) {
          r.overlay = overlayUniforms();
          setOverlayBasis(r, recs);
          if (r.patched) {
            patchMaterial(r, shared, true, r.screen !== null);
            repatched = true;
          }
        }
      }
      look.overlays.push({ ...t, records: recs, refract, strength: odef.strength ?? 0.08 });
      if ((odef.fps ?? 20) > 0) look.animated = true;
    }
    // stops and moves
    for (const s of def.stop ?? []) {
      const meshes = meshesNamed(s.mesh);
      if (!meshes.length) continue;
      for (const m of meshes) hookStop(m);
      look.stops.push({
        meshes,
        seconds: s.seconds ?? 1,
        uniform: s.uniform ?? null,
        dist: distOf(meshes[0]!),
        factor: 1,
      });
    }
    for (const mv of def.move ?? []) {
      for (const mesh of meshesNamed(mv.mesh)) {
        if (resolvePropId(mesh)) {
          console.warn(`[skin] ${id}: "${mesh.name}" is interactive; it cannot be moved`);
          continue;
        }
        look.moves.push({
          mesh,
          base: mesh.position.clone(),
          offset: new Vector3(...mv.offset),
          seconds: mv.seconds ?? 1,
          dist: distOf(mesh),
        });
      }
    }
    if (def.update) look.animated = true;
    await def.setup?.(look.ctx);
    // compile the new programs (objects present in the scene, all hidden by the wave)
    for (const it of look.items) for (const r of it.records) writeSlot(r, 0, null, false);
    const first = !patched;
    ensurePatched();
    deps.scene.add(group);
    if (first || look.items.length || look.particles.length || look.glints.length || repatched) await deps.compile();
    deps.scene.remove(group);
    return look;
  }

  function setOverlayBasis(rec: MatRecord, all: MatRecord[]): void {
    const box = new Box3();
    for (const r of all) for (const m of r.meshes) box.expandByObject(m);
    const size = box.getSize(new Vector3());
    const ov = rec.overlay!;
    // thin axis = the pane's normal; u = the wider horizontal axis, v = up
    const horizontal = size.x >= size.z ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
    const w = Math.max(1e-3, size.x >= size.z ? size.x : size.z);
    ov.uSkOvO.value.set(box.min.x, box.min.y, box.min.z, 0);
    ov.uSkOvU.value.set(horizontal.x, horizontal.y, horizontal.z, 1 / w);
    ov.uSkOvV.value.set(0, 1, 0, 1 / Math.max(1e-3, size.y));
    // the sky behind: plane and world -> uv map from three of its vertices
    let sky: Mesh | null = null;
    deps.root.traverse((o) => {
      if (!sky && (o as Mesh).isMesh && o.name === "sky_backdrop") sky = o as Mesh;
    });
    const s = sky as Mesh | null;
    const pos = s?.geometry.getAttribute("position");
    const uv = s?.geometry.getAttribute("uv");
    if (!s || !pos || !uv || pos.count < 3) return;
    const P = [0, 1, 2].map((i) => new Vector3().fromBufferAttribute(pos, i).applyMatrix4(s.matrixWorld));
    let k = 2;
    // a third vertex not on the line of the first two
    for (; k < pos.count; k++) {
      P[2] = new Vector3().fromBufferAttribute(pos, k).applyMatrix4(s.matrixWorld);
      if (new Vector3().subVectors(P[1]!, P[0]!).cross(new Vector3().subVectors(P[2]!, P[0]!)).lengthSq() > 1e-8) break;
    }
    const U = [uv.getX(0), uv.getX(1), uv.getX(k)];
    const V = [uv.getY(0), uv.getY(1), uv.getY(k)];
    const e1 = new Vector3().subVectors(P[1]!, P[0]!);
    const e2 = new Vector3().subVectors(P[2]!, P[0]!);
    const n = new Vector3().crossVectors(e1, e2).normalize();
    // solve for gradient vectors gu, gv in the plane: dot(g, e1) = du1, dot(g, e2) = du2
    const a = e1.dot(e1);
    const b = e1.dot(e2);
    const c = e2.dot(e2);
    const det = a * c - b * b;
    const grad = (d1: number, d2: number) => {
      const x = (d1 * c - d2 * b) / det;
      const y = (d2 * a - d1 * b) / det;
      return e1.clone().multiplyScalar(x).add(e2.clone().multiplyScalar(y));
    };
    const gu = grad(U[1]! - U[0]!, U[2]! - U[0]!);
    const gv = grad(V[1]! - V[0]!, V[2]! - V[0]!);
    ov.uSkSkyN.value.set(n.x, n.y, n.z, n.dot(P[0]!));
    ov.uSkSkyU.value.set(gu.x, gu.y, gu.z, U[0]! - gu.dot(P[0]!));
    ov.uSkSkyV.value.set(gv.x, gv.y, gv.z, V[0]! - gv.dot(P[0]!));
    const sm = s.material as MeshBasicMaterial;
    if (sm.map) ov.uSkSky.value = sm.map;
    ov.uSkSkyStr.value = sm.color?.r ?? 1;
    roomSky ??= sm.map ?? null;
  }

  /** The room's own sky picture (refraction falls back to it). */
  let roomSky: Texture | null = null;

  const stopFactor = new Map<Mesh, number>();
  function hookStop(mesh: Mesh): void {
    if (stopFactor.has(mesh)) return;
    stopFactor.set(mesh, 1);
    const before = mesh.onBeforeRender;
    const after = mesh.onAfterRender;
    // what was scaled for this draw, put back after it (no closures per frame)
    let savedU: { value: number } | null = null;
    let savedOpacity = -1;
    let savedValue = 0;
    mesh.onBeforeRender = function (...args) {
      before.apply(this, args);
      const f = stopFactor.get(mesh) ?? 1;
      if (f >= 1) return;
      const m = mesh.material as ShaderMaterial & { opacity: number };
      const name = stopUniform.get(mesh);
      const u = name ? (m.uniforms?.[name] as { value: number } | undefined) : undefined;
      if (u && typeof u.value === "number") {
        // the prop sets it again every frame: scaling it here does not accumulate
        savedU = u;
        savedValue = u.value;
        u.value = savedValue * f;
      } else {
        savedOpacity = m.opacity;
        m.opacity = savedOpacity * f;
      }
    };
    mesh.onAfterRender = function (...args) {
      after.apply(this, args);
      if (savedU) savedU.value = savedValue;
      if (savedOpacity >= 0) (mesh.material as Material & { opacity: number }).opacity = savedOpacity;
      savedU = null;
      savedOpacity = -1;
    };
  }
  const stopUniform = new Map<Mesh, string | null>();

  function ensureLook(id: string): Promise<Look | null> {
    let p = looks.get(id);
    if (!p) {
      p = buildLook(id)
        .then((l) => {
          if (l) loaded.set(id, l);
          else if (!failed.has(id)) {
            failed.add(id);
            console.warn(`[skin] "${id}" did not load; the room stays as it is`);
          }
          return l;
        })
        .catch((err: unknown) => {
          if (!failed.has(id)) {
            failed.add(id);
            console.warn(`[skin] "${id}" failed`, err);
          }
          return null;
        });
      looks.set(id, p);
      // a failed load may be retried on a later request
      void p.then((l) => {
        if (!l) looks.delete(id);
      });
    }
    return p;
  }

  // --- slots -------------------------------------------------------------------------------------
  function ownerPresent(rec: MatRecord, slotLook: Look | null, it: Item | null): boolean {
    if (!rec.owner) return true;
    if (it && it.reveal !== "wave") return true;
    return rec.owner === slotLook;
  }

  function writeLookSlot(k: 0 | 1, look: Look | null): void {
    for (const rec of records) writeSlot(rec, k, look?.slots.get(rec) ?? null, true);
    for (const l of [under, over]) {
      if (!l) continue;
      for (const it of l.items) {
        for (const r of it.records) {
          writeSlot(r, k, null, ownerPresent(r, look, it));
        }
      }
    }
    const S = shared;
    const L = look;
    S.uSkinAmb.value[k]!.set(...(L?.light.amb ?? [1, 1, 1, 1]));
    S.uSkinLamp.value[k]!.set(...(L?.light.lamp ?? [1, 1, 1, 1]));
    const sg = S.uSkinStGain.value;
    if (k === 0) {
      sg.x = L?.light.gainOn ?? 1;
      sg.y = L?.light.gainOff ?? 1;
    } else {
      sg.z = L?.light.gainOn ?? 1;
      sg.w = L?.light.gainOff ?? 1;
    }
    S.uSkinEnv.value[k]!.set(...(L?.env ?? [1, 1, 1, 1]));
    S.uSkinGr0.value[k]!.set(...(L?.grade.g0 ?? [1, 1, 1, 0]));
    S.uSkinGrSh.value[k]!.set(...(L?.grade.sh ?? [1, 1, 1, 0]));
    S.uSkinGrHi.value[k]!.set(...(L?.grade.hi ?? [1, 1, 1, 0]));
    // overlays: every overlay material's slot k
    for (const r of records) {
      if (!r.overlay) continue;
      const on = r.overlay.uSkOvOn.value;
      const ov = L?.overlays.find((o) => o.records.includes(r)) ?? null;
      // the drops bend the view the arriving look shows (one sky texture for both slots)
      if (k === 1 || !over) r.overlay.uSkSky.value = (k === 1 ? L : under)?.skyTex ?? roomSky ?? r.overlay.uSkSky.value;
      if (k === 0) {
        r.overlay.uSkOv0.value = ov?.tex ?? whiteTexture();
        on.x = ov ? 1 : 0;
        on.z = ov?.refract ? 1 : 0;
        r.overlay.uSkOvK.value.x = ov?.strength ?? 0.08;
      } else {
        r.overlay.uSkOv1.value = ov?.tex ?? whiteTexture();
        on.y = ov ? 1 : 0;
        on.w = ov?.refract ? 1 : 0;
        r.overlay.uSkOvK.value.y = ov?.strength ?? 0.08;
      }
    }
  }

  function setWaveUniforms(w: ResolvedWave, range: FrontRange, dir: "out" | "in", xfade: boolean): void {
    const S = shared;
    S.uSkinSrc.value.w = w.climb;
    S.uSkinWave.value.set(S.uSkinWave.value.x, w.edge, w.noiseAmp, w.noiseScale);
    S.uSkinWave2.value.set(S.uSkinWave2.value.x, w.rimWidth, w.rings, w.ringSpacing);
    S.uSkinWave3.value.set(w.rimIntensity, w.ringIntensity, w.refraction, dir === "out" ? 1 : -1);
    S.uSkinWave4.value.set(w.drop, range.band, w.bandLookNew ? 1 : 0, xfade ? 1 : 0);
    S.uSkinRim.value.setRGB(...w.rim);
    S.uSkinBand.value.set(w.bandDesat, w.bandDarken, w.bandGloss, w.bandTintAmount);
    S.uSkinBandTint.value.setRGB(...w.bandTint);
  }

  function addToScene(l: Look | null): void {
    if (l && !l.inScene) {
      deps.scene.add(l.group);
      l.inScene = true;
    }
  }

  function retire(l: Look | null): void {
    if (!l || l === under || l === over) return;
    if (l.inScene) {
      deps.scene.remove(l.group);
      l.inScene = false;
    }
    for (const s of l.screens)
      for (const r of s.records) if (r.screen && r.screen.uSkScr.value === s.tex) r.screen.uSkScrOn.value = 0;
    for (const s of l.stops)
      for (const m of s.meshes) {
        stopFactor.set(m, 1);
        m.visible = true;
      }
    for (const mv of l.moves) mv.mesh.position.copy(mv.base);
  }

  function startRun(to: Look | null, instant: boolean): void {
    const from = under;
    over = to;
    let w: ResolvedWave;
    if (suspended && !to) w = FAST;
    else if (to) w = to.wave;
    else w = from ? from.recede : FAST;
    const dir: "out" | "in" = !to && w.direction === "in" ? "in" : "out";
    // the wave's length for this wave's climb
    const s = deps.roomBox;
    maxD = maxDistance([s.min.x, s.min.y, s.min.z], [s.max.x, s.max.y, s.max.z], src, w.climb, w.drop);
    const range = frontRange(maxD, w);
    const xfade = deps.reducedMotion && !deps.forceWave;
    run = { to, w, range, dir, start: performance.now(), fastFrom: -1, fastStart: 0, xfade, c: instant ? 1 : 0 };
    if (instant) run.start = -1e9;
    if (xfade) run.w = { ...w, seconds: 1, ease: "inOut" };
    writeLookSlot(1, to);
    setWaveUniforms(run.w, range, dir, xfade);
    shared.uSkinOn.value = 1;
    addToScene(to);
    if (to) {
      to.ctx.time = 0;
      for (const p of to.particles) p.uniforms.uPres.value.set(0, 1);
      for (const g of to.glints) g.uniforms.uPres.value.set(0, 1);
    }
    if (from) {
      for (const p of from.particles) p.uniforms.uPres.value.set(1, 0);
      for (const g of from.glints) g.uniforms.uPres.value.set(1, 0);
    }
    deps.wake();
  }

  function commit(): void {
    const r = run!;
    const old = under;
    under = r.to;
    over = null;
    run = null;
    writeLookSlot(0, under);
    writeLookSlot(1, null);
    // nothing covered by slot 1 from here: front at the start of an outward wave
    shared.uSkinWave.value.x = -1e3;
    shared.uSkinWave3.value.w = 1;
    shared.uSkinWave4.value.w = 0;
    shared.uSkinWave4.value.y = 0;
    if (under) {
      for (const p of under.particles) p.uniforms.uPres.value.set(1, 0);
      for (const g of under.glints) g.uniforms.uPres.value.set(1, 0);
    }
    retire(old);
    writePost(0);
    if (!under) {
      shared.uSkinOn.value = 0;
      shared.uSkinPoolN.value = 0;
      deps.post.uSkinPost.value = 0;
    }
    deps.wake();
  }

  /** Decide what to do next: start the wanted look, or speed the running wave up. */
  function advance(): void {
    if (disposed) return;
    const target = suspended ? null : want;
    const current = run ? (run.to?.id ?? null) : (under?.id ?? null);
    if (run) {
      if ((run.to?.id ?? null) !== target && run.fastFrom < 0 && frozen === null) {
        run.fastFrom = run.c;
        run.fastStart = performance.now();
      }
      return;
    }
    if (target === current) return;
    if (target === null) {
      startRun(null, wantInstant);
      wantInstant = false;
      return;
    }
    const l = loaded.get(target);
    if (l) {
      startRun(l, wantInstant);
      wantInstant = false;
      return;
    }
    if (loading === target) return;
    loading = target;
    deps.wake();
    void ensureLook(target).then((look) => {
      if (loading === target) loading = null;
      if (!look && want === target) want = under?.id ?? null;
      advance();
    });
  }

  // --- per frame -------------------------------------------------------------------------------
  function writePools(): void {
    const S = shared;
    let n = 0;
    for (let slot = 0; slot < 2; slot++) {
      const l = slot === 0 ? under : over;
      if (!l) continue;
      for (let i = 0; i < l.pools.length && n < 8; i++) {
        const d = l.pools[i]!.def;
        const k = d.intensity ?? 1;
        const follow = (d.follow ?? "wave") === "wave" ? 1 : 0;
        let w = 1;
        if (!follow && run) {
          const passed = revealAt(
            waveDistance(d.at, src, run.w.climb, run.w.drop),
            shared.uSkinWave.value.x,
            run.dir,
            run.range.speed,
            d.fadeSeconds ?? 0.8,
          );
          w = slot === 1 ? passed : 1 - passed;
        }
        const r = d.radius;
        rgbInto(poolColor, d.color);
        S.uSkinPoolP.value[n]!.set(d.at[0], d.at[1], d.at[2], (d.mode === "tint" ? 1 : 0) + 2 * follow + 4 * slot);
        S.uSkinPoolR.value[n]!.set(
          typeof r === "number" ? r : r[0],
          typeof r === "number" ? r : r[1],
          typeof r === "number" ? r : r[2],
          d.softness ?? 0.2,
        );
        S.uSkinPoolC.value[n]!.set(poolColor[0] * k, poolColor[1] * k, poolColor[2] * k, w);
        n += 1;
      }
    }
    S.uSkinPoolN.value = n;
  }
  const poolColor: Rgb = [1, 1, 1];

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  function writePost(c: number): void {
    const P = deps.post;
    const a = under?.post ?? NEUTRAL_POST;
    const b = over?.post ?? (run ? NEUTRAL_POST : a);
    if (!under?.post && !over?.post) {
      P.uSkinPost.value = 0;
      return;
    }
    const t = run ? c : 0;
    P.uSkinPost.value = 1;
    P.uSkinPostA.value.set(
      lerp(a.saturation, b.saturation, t),
      lerp(a.contrast, b.contrast, t),
      lerp(a.vignette, b.vignette, t),
      lerp(a.grain, b.grain, t),
    );
    P.uSkinPostLift.value.set(
      lerp(a.lift[0], b.lift[0], t),
      lerp(a.lift[1], b.lift[1], t),
      lerp(a.lift[2], b.lift[2], t),
    );
    P.uSkinPostGamma.value.set(
      lerp(a.gamma[0], b.gamma[0], t),
      lerp(a.gamma[1], b.gamma[1], t),
      lerp(a.gamma[2], b.gamma[2], t),
    );
    P.uSkinPostGain.value.set(
      lerp(a.gain[0], b.gain[0], t),
      lerp(a.gain[1], b.gain[1], t),
      lerp(a.gain[2], b.gain[2], t),
    );
    const d = P.curveData;
    for (let i = 0; i < d.length; i++) d[i] = Math.round(lerp(a.curve[i]!, b.curve[i]!, t));
    P.curveTex.needsUpdate = true;
  }

  /** One info object for every painter call (no allocation per frame). */
  const paintInfo = {
    time: 0,
    dt: 0,
    coverage: 0,
    source: null as CanvasImageSource | null,
    reducedMotion: deps.reducedMotion,
  };
  function paint(t: PaintTarget, look: Look, coverage: number, dt: number, source: CanvasImageSource | null): void {
    const now = look.ctx.time;
    if (t.drawn && (t.fps <= 0 || now - t.last < 1 / t.fps)) return;
    t.last = now;
    t.drawn = true;
    t.g.clearRect(0, 0, t.canvas.width, t.canvas.height);
    paintInfo.time = now;
    paintInfo.dt = dt;
    paintInfo.coverage = coverage;
    paintInfo.source = source;
    try {
      t.painter(t.g, t.canvas.width, t.canvas.height, paintInfo);
    } catch (err) {
      console.warn(`[skin] ${look.id}: painter threw`, err);
      t.fps = -1;
    }
    t.tex.needsUpdate = true;
  }

  /** Reveal progress 0..1 of a thing of this slot's look at travel distance d (1 = fully shown). */
  function revealFor(slot: 0 | 1, d: number, seconds: number, delay: number, front: number): number {
    const r = run;
    if (!r) return slot === 0 ? 1 : 0;
    if (r.xfade) return slot === 1 ? r.c : 1 - r.c;
    const p = revealAt(d, front, r.dir, r.range.speed, seconds, delay);
    return slot === 1 ? p : 1 - p;
  }

  function updateLook(l: Look, slot: 0 | 1, front: number, coverage: number, dt: number): boolean {
    let moving = l.animated;
    l.ctx.time += dt;
    const r = run;
    for (const it of l.items) {
      if (it.emitter?.billboard) it.root.quaternion.copy(deps.camera.quaternion);
      if (it.reveal === "wave") {
        if (it.emitter) {
          const e = it.emitter;
          const f = e.def.flicker ? flicker(l.ctx.time, e.def.flicker.amount, e.def.flicker.speed ?? 1.2, e.seed) : 1;
          e.material.color.copy(e.base).multiplyScalar(f);
        }
        continue;
      }
      const p = revealFor(slot, it.dist, it.seconds, it.delay, front);
      const e = p * p * (3 - 2 * p);
      it.root.visible = p > 0.001;
      if (it.reveal === "rise") it.root.position.y = it.baseY - (1 - e) * it.height;
      else if (it.reveal === "scale") it.root.scale.copy(it.baseScale).multiplyScalar(Math.max(0.001, e));
      if (it.settle !== 1) it.root.scale.copy(it.baseScale).multiplyScalar(it.settle + (1 - it.settle) * e);
      if (it.reveal === "fade") {
        if (it.emitter) {
          const em = it.emitter;
          const f = em.def.flicker
            ? flicker(l.ctx.time, em.def.flicker.amount, em.def.flicker.speed ?? 1.2, em.seed)
            : 1;
          em.material.color.copy(em.base).multiplyScalar(f * e);
          em.material.opacity = e;
        } else
          for (let i = 0; i < it.records.length; i++) {
            (it.records[i]!.material as Material & { opacity: number }).opacity = it.opacity[i]! * e;
          }
      }
      if (r && p > 0 && p < 1) moving = true;
    }
    const px = deps.viewHeight();
    for (const p of l.particles) {
      p.uniforms.uTime.value = l.ctx.time;
      p.uniforms.uPx.value = px;
    }
    for (const g of l.glints) {
      g.uniforms.uTime.value = l.ctx.time;
      g.uniforms.uPx.value = px;
    }
    for (const s of l.screens) {
      const shown = revealFor(slot, s.dist, 0, 0, front) > 0.5;
      if (shown) {
        const src0 = ((s.meshes[0]!.material as MeshBasicMaterial).map?.image ?? null) as CanvasImageSource | null;
        paint(s, l, coverage, dt, src0);
        for (const rec of s.records) {
          rec.screen!.uSkScr.value = s.tex;
          rec.screen!.uSkScrOn.value = 1;
        }
      } else for (const rec of s.records) if (rec.screen!.uSkScr.value === s.tex) rec.screen!.uSkScrOn.value = 0;
    }
    for (const o of l.overlays) paint(o, l, coverage, dt, null);
    for (const s of l.stops) {
      const p = revealFor(slot, s.dist, s.seconds, 0, front);
      for (const m of s.meshes) {
        stopFactor.set(m, 1 - p);
        stopUniform.set(m, s.uniform);
        m.visible = p < 0.999;
      }
      if (r && p > 0 && p < 1) moving = true;
    }
    for (const mv of l.moves) {
      const p = revealFor(slot, mv.dist, mv.seconds, 0, front);
      const e = p * p * (3 - 2 * p);
      mv.mesh.position.copy(mv.base).addScaledVector(mv.offset, e);
    }
    if (l.def.update) {
      try {
        if (l.def.update(dt, coverage, l.ctx)) moving = true;
      } catch (err) {
        console.warn(`[skin] ${l.id}: update threw; it is switched off`, err);
        l.def.update = undefined;
      }
    }
    return moving;
  }

  function update(nowMs: number, dt: number): boolean {
    if (disposed) return false;
    if (!run && !under) {
      animatingNow = loading !== null;
      return animatingNow;
    }
    clock += dt;
    let moving = false;
    const S = shared;
    S.uSkinWave2.value.x = clock * (run?.w.flow ?? under?.wave.flow ?? 0);
    let c = 1;
    if (run) {
      const r = run;
      if (frozen !== null) c = frozen;
      else {
        const t = (nowMs - r.start) / (r.w.seconds * 1000);
        c = easeWave(t, r.w.ease);
        if (r.fastFrom >= 0) c = Math.max(c, r.fastFrom + (1 - r.fastFrom) * Math.min(1, (nowMs - r.fastStart) / 700));
      }
      r.c = c;
      S.uSkinWave.value.x = frontAt(c, r.range, r.dir);
      S.uSkinXfade.value = c;
      moving = true;
    }
    const front = S.uSkinWave.value.x;
    writePools();
    if (run) writePost(c);
    if (under && updateLook(under, 0, front, run ? 1 - c : 1, dt)) moving = true;
    if (over && updateLook(over, 1, front, c, dt)) moving = true;
    // a flowing edge keeps moving while the noise drifts (only while a wave is on screen)
    if (run && frozen === null && c >= 1) {
      commit();
      advance();
    }
    animatingNow = moving;
    return moving;
  }

  return {
    request(id, opts) {
      want = id;
      wantInstant = !!opts?.instant;
      advance();
    },
    jump(coverage) {
      frozen = coverage === null ? null : Math.min(1, Math.max(0, coverage));
      if (frozen === null && run) {
        // resume from where it was held
        const t = run.c;
        run.start = performance.now() - inverseEase(t, run.w.ease) * run.w.seconds * 1000;
      }
      deps.wake();
    },
    suspend(on) {
      if (on === suspended) return;
      suspended = on;
      advance();
    },
    update,
    get animating() {
      return animatingNow;
    },
    state() {
      return {
        want,
        under: under?.id ?? null,
        over: over?.id ?? null,
        coverage: run ? run.c : under ? 1 : 0,
        running: !!run,
        frozen,
        loading,
      };
    },
    groups() {
      if (!records.length) collect();
      return records
        .filter((r) => !r.owner)
        .map((r) => ({
          material: r.name,
          meshes: [...r.meshNames].sort(),
          props: [...r.props].sort(),
          atlases: [...r.atlases].sort(),
          interactive: r.interactive,
          lightMapped: r.lightMapped,
        }))
        .sort((a, b) => a.material.localeCompare(b.material));
    },
    dispose() {
      disposed = true;
      for (const l of loaded.values()) {
        if (l.inScene) deps.scene.remove(l.group);
        try {
          l.def.dispose?.(l.ctx);
        } catch {
          /* gone */
        }
      }
      shared.uSkinOn.value = 0;
      deps.post.uSkinPost.value = 0;
    },
  };
}

function inverseEase(c: number, ease: WaveShape["ease"]): number {
  // numeric inverse (bisection): easeWave is monotonic
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (easeWave(mid, ease) < c) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
