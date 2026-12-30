import {
  DataTexture,
  LinearFilter,
  NoColorSpace,
  SRGBColorSpace,
  ShaderChunk,
  Texture,
  Vector4,
  type ColorSpace,
  type Material,
} from "three";
import { addShaderPatch, injectAfter } from "./shaderPatch";
import { fetchBytes, isAbortError, mimeFromUrl, type BytesCallback } from "./net";

/**
 * Baked light maps (asset contract: public/room/bake/manifest.json).
 * Each atlas has one texture per light state, sampled on UV channel 1.
 * Every light-mapped material samples two slots and cross-fades between them:
 *   slot A = state 'on' (three's own `lightMap` uniform)
 *   slot B = state 'off' (our `lightMapB` uniform), loaded lazily.
 */

export type LightState = "on" | "off";
export const LIGHT_STATES: readonly LightState[] = ["on", "off"];

export interface LightMapEncoding {
  name: string;
  params: Record<string, number>;
}

export type Vec4 = [number, number, number, number];

export interface LightMapDecoder {
  /** Program cache key; equal keys must mean identical GLSL. */
  key: string;
  /**
   * GLSL defining exactly `vec3 decodeLightMap( vec4 texel, vec4 p )`, where
   * `p` is pack() of that file's numeric params (per atlas AND per light state,
   * so 'on' and 'off' may use different ranges). The result is light in the
   * units three expects for `lightMap`:
   *   outgoing radiance = albedo * decoded * lightMapIntensity / PI.
   */
  glsl: string;
  /** Packs one file's numeric params into the `p` uniform. */
  pack(params: Record<string, number>): Vec4;
  /** How the GPU should read the texels before decodeLightMap sees them. */
  colorSpace: ColorSpace;
  /** Sets material.lightMapIntensity. */
  intensity: number;
}

const KNOWN_ENCODINGS = ["linear", "identity", "srgb", "rgbm", "log2-rgb8", "log2"];

/**
 * ===== THE light-map decode swap point =====
 * Maps an encoding named in bake/manifest.json to GLSL. Everything else in the
 * engine goes through this one function, so supporting a new range-compression
 * encoding means adding a case here and nothing else.
 *
 * Default intensity is PI: a Cycles diffuse-light bake stores L such that
 * outgoing = albedo * L, and three divides light-map light by PI.
 * Override with an `intensity` parameter in the manifest.
 */
export function lightMapDecoder(encoding: LightMapEncoding): LightMapDecoder {
  const intensity = encoding.params.intensity ?? Math.PI;
  if (!KNOWN_ENCODINGS.includes(encoding.name)) {
    console.warn(`[room] unknown light-map encoding "${encoding.name}", decoding as linear`);
  }
  switch (encoding.name) {
    case "srgb":
      // 8-bit sRGB image holding linear light in 0..1; the GPU linearises it.
      return {
        key: "srgb",
        colorSpace: SRGBColorSpace,
        intensity,
        pack: () => [0, 0, 0, 0],
        glsl: "vec3 decodeLightMap( vec4 texel, vec4 p ) { return texel.rgb; }",
      };
    case "rgbm":
      // RGBM: L = rgb * a * range. Texels are data.
      return {
        key: "rgbm",
        colorSpace: NoColorSpace,
        intensity,
        pack: (q) => [q.range ?? 6, 0, 0, 0],
        glsl: "vec3 decodeLightMap( vec4 texel, vec4 p ) { return texel.rgb * texel.a * p.x; }",
      };
    case "log2-rgb8":
    case "log2":
      // Bake pipeline (public/room/bake/*.manifest.json): L = exp2(lo + v * (hi - lo)), v = texel.rgb.
      return {
        key: "log2",
        colorSpace: NoColorSpace,
        intensity,
        pack: (q) => [q.lo ?? -10, q.hi ?? 6, 0, 0],
        glsl: "vec3 decodeLightMap( vec4 texel, vec4 p ) { return exp2( mix( vec3( p.x ), vec3( p.y ), texel.rgb ) ); }",
      };
    default:
      // 'linear' / 'identity': texels are linear light, used as-is.
      return {
        key: "linear",
        colorSpace: NoColorSpace,
        intensity,
        pack: () => [0, 0, 0, 0],
        glsl: "vec3 decodeLightMap( vec4 texel, vec4 p ) { return texel.rgb; }",
      };
  }
}

// ---------------------------------------------------------------------------
// bake/manifest.json

export interface LightMapFile {
  url: string;
  /** Per-file decode params (e.g. log2 lo/hi), merged over the atlas encoding params. */
  params: Record<string, number>;
}

export interface BakeAtlasDef {
  id: string;
  size: [number, number] | null;
  /** Candidate files per state, in preference order (e.g. avif then jpg). */
  files: Partial<Record<LightState, LightMapFile[]>>;
  encoding: LightMapEncoding;
  /** glTF UVs expect flipY=false; a manifest may override. */
  flipY: boolean;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function normalizeEncoding(raw: unknown, fallback: LightMapEncoding): LightMapEncoding {
  if (typeof raw === "string") return { name: raw, params: {} };
  if (!isObj(raw)) return fallback;
  const params: Record<string, number> = {};
  const collect = (src: Json) => {
    for (const [k, v] of Object.entries(src)) if (typeof v === "number") params[k] = v;
  };
  collect(raw);
  if (isObj(raw.params)) collect(raw.params);
  return { name: typeof raw.name === "string" ? raw.name : fallback.name, params };
}

function normalizeSize(raw: unknown): [number, number] | null {
  if (typeof raw === "number") return [raw, raw];
  if (Array.isArray(raw) && typeof raw[0] === "number") return [raw[0], typeof raw[1] === "number" ? raw[1] : raw[0]];
  if (isObj(raw) && typeof raw.width === "number")
    return [raw.width, typeof raw.height === "number" ? raw.height : raw.width];
  return null;
}

function numbers(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (typeof v === "number") out[k] = v;
  return out;
}

/** One state's entry: "a.avif" | ["a.avif", "a.jpg"] | {url, params, urls?} | [{url, params}, ...] */
function normalizeFileEntry(v: unknown): LightMapFile[] {
  if (typeof v === "string") return [{ url: v, params: {} }];
  if (Array.isArray(v)) return v.flatMap(normalizeFileEntry);
  if (!isObj(v)) return [];
  const params = numbers(v.params);
  const urls = [v.url, v.file, v.src, ...(Array.isArray(v.urls) ? v.urls : [])].filter(
    (s): s is string => typeof s === "string",
  );
  return urls.map((url) => ({ url, params }));
}

function normalizeFiles(raw: unknown, id: string): Partial<Record<LightState, LightMapFile[]>> {
  const out: Partial<Record<LightState, LightMapFile[]>> = {};
  if (isObj(raw)) for (const state of LIGHT_STATES) out[state] = normalizeFileEntry(raw[state]);
  for (const state of LIGHT_STATES) {
    if (!out[state]?.length) {
      out[state] = [
        { url: `${id}.${state}.avif`, params: {} },
        { url: `${id}.${state}.jpg`, params: {} },
      ];
    }
  }
  return out;
}

/** Accepts `{atlases: [...]}` or `{atlases: {id: {...}}}`, with an optional top-level `encoding`. */
export function normalizeBakeManifest(json: unknown): BakeAtlasDef[] {
  if (!isObj(json)) return [];
  const globalEncoding = normalizeEncoding(json.encoding, { name: "linear", params: {} });
  const list: Array<[string | undefined, unknown]> = Array.isArray(json.atlases)
    ? json.atlases.map((a) => [undefined, a])
    : isObj(json.atlases)
      ? Object.entries(json.atlases)
      : [];
  const out: BakeAtlasDef[] = [];
  for (const [key, raw] of list) {
    if (!isObj(raw)) continue;
    const id = typeof raw.id === "string" ? raw.id : key;
    if (!id) continue;
    out.push({
      id,
      size: normalizeSize(raw.size),
      files: normalizeFiles(raw.files, id),
      encoding: normalizeEncoding(raw.encoding, globalEncoding),
      flipY: raw.flipY === true,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Atlas sources

export interface AtlasLoadContext {
  signal: AbortSignal;
  onBytes: BytesCallback;
}

export interface LoadedLightMap {
  texture: Texture;
  /** Decode params for this file, merged over the atlas encoding params. */
  params?: Record<string, number>;
}

export interface AtlasDescriptor {
  id: string;
  encoding: LightMapEncoding;
  /** Produces the texture for one state. The engine sets channel/colorSpace afterwards. */
  load(state: LightState, ctx: AtlasLoadContext): Promise<LoadedLightMap | null>;
}

async function textureFromFile(url: string, flipY: boolean, ctx: AtlasLoadContext): Promise<Texture | null> {
  const got = await fetchBytes(url, { signal: ctx.signal, onProgress: ctx.onBytes });
  if (!got) return null;
  const mime = got.contentType.startsWith("image/") ? got.contentType.split(";")[0]! : mimeFromUrl(url);
  const bitmap = await createImageBitmap(new Blob([got.buffer], { type: mime }), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
    imageOrientation: flipY ? "flipY" : "from-image",
  });
  const tex = new Texture(bitmap);
  tex.name = url;
  tex.flipY = false; // ImageBitmaps are flipped at decode time instead
  tex.userData.bitmap = bitmap;
  return tex;
}

/** Atlas backed by files listed in bake/manifest.json. */
export function fileAtlas(def: BakeAtlasDef, baseUrl: string): AtlasDescriptor {
  return {
    id: def.id,
    encoding: def.encoding,
    async load(state, ctx) {
      for (const file of def.files[state] ?? []) {
        const url = /^(https?:)?\//.test(file.url) ? file.url : `${baseUrl}${file.url}`;
        try {
          const texture = await textureFromFile(url, def.flipY, ctx);
          if (texture) return { texture, params: file.params };
        } catch (err) {
          if (isAbortError(err)) throw err;
          // Decode failure (e.g. no AVIF support): try the next candidate.
          console.warn(`[room] light map ${url} failed, trying next`, err);
        }
      }
      return null;
    },
  };
}

// ---------------------------------------------------------------------------
// Runtime

interface AtlasRecord {
  desc: AtlasDescriptor;
  decoder: LightMapDecoder;
  textures: Partial<Record<LightState, Texture>>;
  pending: Partial<Record<LightState, Promise<Texture | null>>>;
  slotB: { value: Texture | null };
  /** Decode params per slot (A = 'on', B = 'off'), packed by the decoder. */
  paramsA: { value: Vector4 };
  paramsB: { value: Vector4 };
  hasB: boolean;
}

type LightMapped = Material & { lightMap: Texture | null; lightMapIntensity: number };

export function supportsLightMap(material: Material): material is LightMapped {
  return "lightMap" in material && "lightMapIntensity" in material;
}

export interface LightMapsHooks {
  onState(state: LightState, phase: "start" | "end"): void;
  /** Uploads a freshly decoded light map to the GPU now (renderer.initTexture), not mid-fade. */
  upload?(texture: Texture): void;
  /** Other per-state work the fade waits for (the engine's reflection environment). */
  prepare?(state: LightState): Promise<unknown>;
}

/**
 * Cross-fade lengths in real seconds (engine pass 5, look-4 review defect 7). The fade used to
 * advance by the engine's per-frame dt, which is clamped to 0.1 s, so at a few frames per second
 * a 0.9 s fade took 6 to 8 s. It now runs on the wall clock: a short warm ramp up, a quicker fall.
 */
export const FADE_SECONDS: Readonly<Record<LightState, number>> = { on: 0.48, off: 0.42 };

/** Lamp on: ease in-out (a filament warming). Lamp off: ease out (the light dies, then a tail). */
function fadeEase(t: number, to: LightState): number {
  if (to === "off") return 1 - (1 - t) * (1 - t) * (1 - t);
  return t * t * (3 - 2 * t);
}

/** The red event: red light as a fraction of the baked light's brightness (GLSL float literal). */
const RED_LEVEL = "0.62";

export class LightMaps {
  /** 0 = state 'on' (slot A), 1 = state 'off' (slot B). Shared by every patched material. */
  readonly mix = { value: 0 };
  /**
   * The red event (scare.ts), 0..1: the baked light of both states is pulled toward a deep, darker
   * red of the same brightness pattern, so the room keeps its shapes and loses its colour.
   */
  readonly red = { value: 0 };
  private atlases = new Map<string, AtlasRecord>();
  private stateValue: LightState = "on";
  private fadeFrom = 0;
  private fadeTo = 0;
  private fadeT = 1;
  private fadeSeconds = FADE_SECONDS.on;
  private fadeState: LightState = "on";
  /** Wall-clock ms (performance.now()) when the fade was armed. */
  private fadeStart = 0;
  /** setState() calls still loading or preparing. */
  private pendingSets = 0;
  private disposed = false;

  constructor(
    private readonly signal: AbortSignal,
    private readonly hooks: LightMapsHooks,
  ) {}

  get state(): LightState {
    return this.stateValue;
  }

  /** True from setState() until its cross-fade has ended (loading, preparing or fading). */
  get busy(): boolean {
    return this.pendingSets > 0 || this.fadeT < 1;
  }

  add(desc: AtlasDescriptor): void {
    this.atlases.set(desc.id, {
      desc,
      decoder: lightMapDecoder(desc.encoding),
      textures: {},
      pending: {},
      slotB: { value: null },
      paramsA: { value: new Vector4() },
      paramsB: { value: new Vector4() },
      hasB: false,
    });
  }

  has(id: string): boolean {
    return this.atlases.has(id);
  }

  isLoaded(id: string, state: LightState): boolean {
    return !!this.atlases.get(id)?.textures[state];
  }

  ids(): string[] {
    return [...this.atlases.keys()];
  }

  /** Loads one state of every atlas (deduplicated). Missing files are skipped with a warning. */
  async loadState(
    state: LightState,
    onBytes?: (atlasId: string, loaded: number, total: number | null) => void,
  ): Promise<void> {
    await Promise.all([...this.atlases.values()].map((rec) => this.loadOne(rec, state, onBytes)));
  }

  private loadOne(
    rec: AtlasRecord,
    state: LightState,
    onBytes?: (atlasId: string, loaded: number, total: number | null) => void,
  ): Promise<Texture | null> {
    const existing = rec.pending[state];
    if (existing) return existing;
    const promise = rec.desc
      .load(state, { signal: this.signal, onBytes: (l, t) => onBytes?.(rec.desc.id, l, t) })
      .then((loaded) => {
        if (!loaded) {
          console.warn(`[room] light map "${rec.desc.id}" has no "${state}" texture`);
          return null;
        }
        const tex = loaded.texture;
        if (this.disposed) {
          disposeTexture(tex);
          return null;
        }
        const packed = rec.decoder.pack({ ...rec.desc.encoding.params, ...loaded.params });
        tex.channel = 1;
        tex.colorSpace = rec.decoder.colorSpace;
        // No mip chain (look pass 3, review defect 9b): light maps are smooth and are magnified
        // almost everywhere (~0.2-0.7 texels per pixel from home), but at grazing angles the GPU
        // picked coarse mips whose texels average neighbouring islands across the bake margin,
        // so the bright inside of the lamp shade and the sky-lit glass sparkled along
        // silhouettes. Mips of log2-encoded texels were also averages in log space.
        tex.generateMipmaps = false;
        tex.minFilter = LinearFilter;
        tex.magFilter = LinearFilter;
        tex.needsUpdate = true;
        // upload now, while the old state still shows, so the fade's first frames do not stall
        try {
          this.hooks.upload?.(tex);
        } catch (err) {
          console.warn(`[room] light map "${rec.desc.id}" ${state}: early upload failed`, err);
        }
        rec.textures[state] = tex;
        if (state === "on") {
          rec.paramsA.value.set(...packed);
          if (!rec.hasB) {
            // Slot B mirrors 'on' until 'off' arrives, so the cross-fade is a no-op.
            rec.slotB.value = tex;
            rec.paramsB.value.set(...packed);
          }
        } else {
          rec.hasB = true;
          rec.slotB.value = tex;
          rec.paramsB.value.set(...packed);
        }
        return tex;
      });
    rec.pending[state] = promise;
    return promise;
  }

  /**
   * Gives `material` the atlas' light map on UV1 and the decode/cross-fade patch.
   * Call after loadState('on'). Returns false if the material or atlas can't take it.
   */
  attach(material: Material, atlasId: string): boolean {
    const rec = this.atlases.get(atlasId);
    if (!rec || !supportsLightMap(material)) return false;
    const base = rec.textures.on ?? rec.textures.off;
    if (!base) return false;
    material.lightMap = base;
    material.lightMapIntensity = rec.decoder.intensity;
    const { decoder, slotB, paramsA, paramsB } = rec;
    const mix = this.mix;
    const red = this.red;
    addShaderPatch(material, {
      key: `lightmap:${decoder.key}:centroid:red`,
      apply(shader) {
        shader.uniforms.lightMapB = slotB;
        shader.uniforms.lightMapParamsA = paramsA;
        shader.uniforms.lightMapParamsB = paramsB;
        shader.uniforms.uLightMix = mix;
        shader.uniforms.uRoomRed = red;
        // Centroid-interpolated copy of the light-map UV (engine pass 6). With MSAA a pixel that a
        // triangle only partly covers is shaded once at the pixel CENTRE, which can lie outside the
        // triangle, so the UV is extrapolated; on a silhouette the surface is edge-on, the UV moves
        // many texels per pixel and the sample can land outside the island's bake margin.
        // `centroid` keeps the shading point inside the covered part of the triangle. Measured on
        // a real GPU (Intel, 4x MSAA) this changes a few dozen edge pixels in a close-up. It is NOT
        // what caused the dotted shade silhouettes of the look-5 captures: those were SwiftShader's
        // MSAA letting single samples of the bright shade lining through; a real GPU shows none.
        let vs = shader.vertexShader;
        vs = injectAfter(
          vs,
          "#include <uv_pars_vertex>",
          "#ifdef USE_LIGHTMAP\ncentroid varying vec2 vRoomLightMapUv;\n#endif",
          "lightmap",
        );
        vs = injectAfter(
          vs,
          "#include <uv_vertex>",
          "#ifdef USE_LIGHTMAP\nvRoomLightMapUv = vLightMapUv;\n#endif",
          "lightmap",
        );
        shader.vertexShader = vs;
        let fs = shader.fragmentShader;
        fs = fs.replace("#include <lights_fragment_maps>", ShaderChunk.lights_fragment_maps);
        // The bake already holds all diffuse light (direct + bounced); the environment map is
        // there for reflections only, so it must not add its diffuse irradiance on top.
        fs = fs.replace(
          "iblIrradiance += getIBLIrradiance( geometryNormal );",
          "/* room: light map replaces env diffuse */",
        );
        fs = injectAfter(
          fs,
          "#include <lightmap_pars_fragment>",
          `#ifdef USE_LIGHTMAP
centroid varying vec2 vRoomLightMapUv;
uniform sampler2D lightMapB;
uniform vec4 lightMapParamsA;
uniform vec4 lightMapParamsB;
uniform float uLightMix;
uniform float uRoomRed;
${decoder.glsl}
#ifdef ROOM_SKIN
// room skins (lib/room/skins/runtime/glsl.ts): re-weights the decoded light; only in skin-patched programs
vec3 roomSkinLight( vec3 a, vec3 b, vec3 lm, float lmix );
#endif
vec4 roomLightMap( const in vec2 lmUv ) {
  // +-0.5 texel code of screen-space dither before decoding: an 8-bit log2 code is ~4 % of light,
  // and a slow gradient (a spot's falloff on a wall) otherwise shows as flat bands with contours
  // (look pass 3, review defect 9g). Interleaved gradient noise: stable per pixel.
  float lmDither = ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) / 255.0;
  vec3 a = decodeLightMap( texture2D( lightMap, lmUv ) + vec4( vec3( lmDither ), 0.0 ), lightMapParamsA );
  vec3 b = decodeLightMap( texture2D( lightMapB, lmUv ) + vec4( vec3( lmDither ), 0.0 ), lightMapParamsB );
  vec3 lm = mix( a, b, uLightMix );
#ifdef ROOM_SKIN
  lm = roomSkinLight( a, b, lm, uLightMix );
#endif
  if ( uRoomRed > 0.0 ) {
    // deep red at ${RED_LEVEL} of the light's own brightness, a little compressed so dark corners stay readable
    float lmL = dot( lm, vec3( 0.2126, 0.7152, 0.0722 ) );
    float lmR = pow( max( lmL, 0.0 ), 0.82 ) * ${RED_LEVEL};
    lm = mix( lm, vec3( lmR, lmR * 0.035, lmR * 0.02 ), uRoomRed );
  }
  return vec4( lm, 1.0 );
}
#endif`,
          "lightmap",
        );
        const before = fs;
        fs = fs.replaceAll("texture2D( lightMap, vLightMapUv )", "roomLightMap( vRoomLightMapUv )");
        if (fs === before) console.warn("[room] light-map sample site not found; decode not applied");
        shader.fragmentShader = fs;
      },
    });
    return true;
  }

  private plainTexture: DataTexture | null = null;

  /**
   * Fallback for a baked material whose atlas has no texture (code review 1, H1): one flat, warm
   * texel as its light map, so it shows plainly lit instead of black. No state, no cross-fade.
   */
  attachPlain(material: Material): boolean {
    if (!supportsLightMap(material)) return false;
    if (!this.plainTexture) {
      // L about 0.3 (outgoing = albedo * L at lightMapIntensity PI), a little warm
      this.plainTexture = new DataTexture(new Uint8Array([88, 74, 60, 255]), 1, 1);
      this.plainTexture.colorSpace = NoColorSpace;
      this.plainTexture.needsUpdate = true;
    }
    material.lightMap = this.plainTexture;
    material.lightMapIntensity = Math.PI;
    return true;
  }

  /**
   * Loads the state if needed (lazy) and waits for hooks.prepare, then cross-fades to it. Every
   * texture is decoded and uploaded before the fade starts, so the fade itself only moves a uniform.
   */
  async setState(state: LightState): Promise<void> {
    this.stateValue = state;
    this.pendingSets += 1;
    try {
      this.hooks.onState(state, "start");
      await Promise.all([state === "off" ? this.loadState("off") : null, this.hooks.prepare?.(state)]);
    } finally {
      this.pendingSets -= 1;
    }
    if (this.disposed || this.stateValue !== state) return;
    this.fadeFrom = this.mix.value;
    this.fadeTo = state === "off" ? 1 : 0;
    this.fadeSeconds = FADE_SECONDS[state];
    this.fadeState = state;
    // the clock starts when everything is ready, not at the next frame: on a slow device the
    // first frame after this one may already be past the end, and the fade must not wait for it
    this.fadeStart = performance.now();
    this.fadeT = this.fadeFrom === this.fadeTo ? 1 : 0;
    if (this.fadeT === 1) this.hooks.onState(state, "end");
  }

  /**
   * Advances the cross-fade on the wall clock (`nowMs`, performance.now() basis), independent of
   * the frame rate: a slow device shows fewer steps of the same ~0.45 s fade, never a longer one.
   */
  update(nowMs: number): void {
    if (this.fadeT >= 1) return;
    const t = Math.min(1, Math.max(0, (nowMs - this.fadeStart) / (this.fadeSeconds * 1000)));
    this.fadeT = t;
    const s = fadeEase(t, this.fadeState);
    this.mix.value = this.fadeFrom + (this.fadeTo - this.fadeFrom) * s;
    if (t >= 1) {
      this.mix.value = this.fadeTo;
      this.hooks.onState(this.fadeState, "end");
    }
  }

  dispose(): void {
    this.release((tex) => disposeTexture(tex));
  }

  /** Drop everything without touching GL (the context is being thrown away); close bitmaps. */
  release(each: (tex: Texture) => void = closeBitmap): void {
    this.disposed = true;
    this.plainTexture?.dispose();
    this.plainTexture = null;
    for (const rec of this.atlases.values()) {
      for (const tex of Object.values(rec.textures)) if (tex) each(tex);
      rec.slotB.value = null;
    }
    this.atlases.clear();
  }
}

export function closeBitmap(tex: Texture): void {
  const bitmap = tex.userData.bitmap as ImageBitmap | undefined;
  bitmap?.close?.();
}

export function disposeTexture(tex: Texture): void {
  tex.dispose();
  closeBitmap(tex);
}
