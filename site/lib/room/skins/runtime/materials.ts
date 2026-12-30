import {
  Color,
  DataTexture,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  ShaderChunk,
  Vector4,
  type Material,
  type Mesh,
  type Texture,
} from "three";
import { addShaderPatch, injectAfter, injectBefore } from "../../engine/shaderPatch";
import {
  FRAG_ALBEDO,
  FRAG_END,
  FRAG_ENV,
  FRAG_NORMAL,
  FRAG_PARS,
  FRAG_ROUGH,
  FRAG_START,
  OVERLAY_PARS,
  OVERLAY_START,
  SCREEN_PARS,
  VERT_MAIN,
  VERT_PARS,
} from "./glsl";

/** Uniforms every patched material shares (one object each: one write reaches every program). */
export interface SkinShared {
  uSkinOn: { value: number };
  uSkinSrc: { value: Vector4 };
  uSkinWave: { value: Vector4 };
  uSkinWave2: { value: Vector4 };
  uSkinWave3: { value: Vector4 };
  uSkinWave4: { value: Vector4 };
  uSkinXfade: { value: number };
  uSkinRim: { value: Color };
  uSkinBand: { value: Vector4 };
  uSkinBandTint: { value: Color };
  uSkinAmb: { value: Vector4[] };
  uSkinLamp: { value: Vector4[] };
  uSkinStGain: { value: Vector4 };
  uSkinEnv: { value: Vector4[] };
  uSkinGr0: { value: Vector4[] };
  uSkinGrSh: { value: Vector4[] };
  uSkinGrHi: { value: Vector4[] };
  uSkinPoolP: { value: Vector4[] };
  uSkinPoolR: { value: Vector4[] };
  uSkinPoolC: { value: Vector4[] };
  uSkinPoolN: { value: number };
}

const v4 = (x = 0, y = 0, z = 0, w = 0) => new Vector4(x, y, z, w);
const pair = (x: number, y: number, z: number, w: number) => [v4(x, y, z, w), v4(x, y, z, w)];

export function createShared(): SkinShared {
  return {
    uSkinOn: { value: 0 },
    uSkinSrc: { value: v4(0, 0, 0, 1) },
    uSkinWave: { value: v4(-1, 0.03, 0, 1) },
    uSkinWave2: { value: v4() },
    uSkinWave3: { value: v4(0, 0, 0, 1) },
    uSkinWave4: { value: v4(0.5, 0, 1, 0) },
    uSkinXfade: { value: 0 },
    uSkinRim: { value: new Color(1, 1, 1) },
    uSkinBand: { value: v4() },
    uSkinBandTint: { value: new Color(1, 1, 1) },
    uSkinAmb: { value: pair(1, 1, 1, 1) },
    uSkinLamp: { value: pair(1, 1, 1, 1) },
    uSkinStGain: { value: v4(1, 1, 1, 1) },
    uSkinEnv: { value: pair(1, 1, 1, 1) },
    uSkinGr0: { value: pair(1, 1, 1, 0) },
    uSkinGrSh: { value: pair(1, 1, 1, 0) },
    uSkinGrHi: { value: pair(1, 1, 1, 0) },
    uSkinPoolP: { value: Array.from({ length: 8 }, () => v4()) },
    uSkinPoolR: { value: Array.from({ length: 8 }, () => v4(1, 1, 1, 0.2)) },
    uSkinPoolC: { value: Array.from({ length: 8 }, () => v4()) },
    uSkinPoolN: { value: 0 },
  };
}

/** 1x1 white (no texture) and flat normal, bound to unused sampler slots. */
let white: DataTexture | null = null;
let flat: DataTexture | null = null;
export function whiteTexture(): DataTexture {
  if (!white) {
    white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    white.colorSpace = SRGBColorSpace;
    white.needsUpdate = true;
  }
  return white;
}
export function flatNormal(): DataTexture {
  if (!flat) {
    flat = new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, RGBAFormat);
    flat.colorSpace = NoColorSpace;
    flat.needsUpdate = true;
  }
  return flat;
}

/** Per-material uniforms: slot 0 (under) and slot 1 (over). */
export interface SkinMatUniforms {
  uSkTint: { value: Vector4[] };
  uSkColor: { value: Vector4[] };
  uSkTex: { value: Vector4[] };
  uSkTexOpt: { value: Vector4[] };
  uSkMap0: { value: Texture };
  uSkMap1: { value: Texture };
  uSkNrm0: { value: Texture };
  uSkNrm1: { value: Texture };
  uSkRM: { value: Vector4[] };
  uSkEm: { value: Vector4[] };
  uSkLight: { value: Vector4[] };
  uSkPres: { value: Vector4 };
  uSkRuleBox: { value: Vector4[] };
  uSkHideBox: { value: Vector4[] };
  uSkClamp: { value: Vector4[] };
}

export interface OverlayUniforms {
  uSkOv0: { value: Texture };
  uSkOv1: { value: Texture };
  uSkOvOn: { value: Vector4 };
  uSkOvK: { value: Vector4 };
  uSkOvO: { value: Vector4 };
  uSkOvU: { value: Vector4 };
  uSkOvV: { value: Vector4 };
  uSkSky: { value: Texture };
  uSkSkyN: { value: Vector4 };
  uSkSkyU: { value: Vector4 };
  uSkSkyV: { value: Vector4 };
  uSkSkyStr: { value: number };
}

function matUniforms(): SkinMatUniforms {
  return {
    uSkTint: { value: pair(1, 1, 1, 0) },
    uSkColor: { value: pair(1, 1, 1, 0) },
    uSkTex: { value: pair(1, 0, 0, 0) },
    uSkTexOpt: { value: pair(0, 0, 0, 0) },
    uSkMap0: { value: whiteTexture() },
    uSkMap1: { value: whiteTexture() },
    uSkNrm0: { value: flatNormal() },
    uSkNrm1: { value: flatNormal() },
    uSkRM: { value: pair(0.5, 0, 0, 0) },
    uSkEm: { value: pair(0, 0, 0, 0) },
    uSkLight: { value: pair(1, 1, 1, 1) },
    uSkPres: { value: v4(1, 1, 1, 0) },
    uSkRuleBox: { value: Array.from({ length: 4 }, () => v4()) },
    uSkHideBox: { value: Array.from({ length: 4 }, () => v4()) },
    uSkClamp: { value: [v4(), v4()] },
  };
}

/** A screen's picture from the skin: replaces every read of the screen's own map. */
export interface ScreenUniforms {
  uSkScr: { value: Texture };
  uSkScrOn: { value: number };
}

export function screenUniforms(): ScreenUniforms {
  return { uSkScr: { value: whiteTexture() }, uSkScrOn: { value: 0 } };
}

export function overlayUniforms(): OverlayUniforms {
  return {
    uSkOv0: { value: whiteTexture() },
    uSkOv1: { value: whiteTexture() },
    uSkOvOn: { value: v4() },
    uSkOvK: { value: v4(0.08, 0.08) },
    uSkOvO: { value: v4() },
    uSkOvU: { value: v4(1, 0, 0, 1) },
    uSkOvV: { value: v4(0, 1, 0, 1) },
    uSkSky: { value: whiteTexture() },
    uSkSkyN: { value: v4(0, 0, 1, 0) },
    uSkSkyU: { value: v4() },
    uSkSkyV: { value: v4() },
    uSkSkyStr: { value: 1 },
  };
}

/** What the selector matching knows about a material: every mesh that draws with it. */
export interface MatRecord {
  material: Material;
  /** glTF material name. */
  name: string;
  meshes: Mesh[];
  /** Node names (merged meshes: every part's name). */
  meshNames: Set<string>;
  props: Set<string>;
  atlases: Set<string>;
  /** Interactive (any mesh belongs to a prop). */
  interactive: boolean;
  lightMapped: boolean;
  u: SkinMatUniforms;
  overlay: OverlayUniforms | null;
  screen: ScreenUniforms | null;
  /** Set when the material belongs to an added object (skin-owned). */
  owner: object | null;
  patched: boolean;
}

export function newRecord(material: Material, owner: object | null = null): MatRecord {
  return {
    material,
    name: material.name,
    meshes: [],
    meshNames: new Set(),
    props: new Set(),
    atlases: new Set(),
    interactive: false,
    lightMapped: "lightMap" in material && !!(material as Material & { lightMap: unknown }).lightMap,
    u: matUniforms(),
    overlay: null,
    screen: null,
    owner,
    patched: false,
  };
}

/** Kinds of material the patch can take (three's built-in lit and unlit meshes). */
export function patchable(m: Material): boolean {
  const t = m.type;
  return (
    t === "MeshStandardMaterial" ||
    t === "MeshPhysicalMaterial" ||
    t === "MeshBasicMaterial" ||
    t === "MeshLambertMaterial" ||
    t === "MeshPhongMaterial"
  );
}

const has = (s: string, a: string) => s.includes(a);

/**
 * Adds the skin patch (or re-adds it with the overlay layer). The program changes once; after that
 * everything is uniforms. Anchors missing in a material's shader are skipped silently (an unlit
 * material has no roughness, no lights).
 */
export function patchMaterial(rec: MatRecord, shared: SkinShared, withOverlay: boolean, withScreen = false): void {
  if (withOverlay && !rec.overlay) rec.overlay = overlayUniforms();
  if (withScreen && !rec.screen) rec.screen = screenUniforms();
  const overlay = withOverlay ? rec.overlay : null;
  const screen = withScreen ? rec.screen : null;
  const u = rec.u;
  addShaderPatch(rec.material, {
    key: `skin:${overlay ? "ov" : "b"}${screen ? "s" : ""}`,
    apply(shader) {
      Object.assign(shader.uniforms, shared, u, overlay ?? {}, screen ?? {});
      let vs = shader.vertexShader;
      if (!has(vs, "#include <project_vertex>") || !has(vs, "#include <common>")) {
        console.warn(`[skin] material "${rec.name}": vertex anchors missing; not skinned`);
        return;
      }
      vs = injectAfter(vs, "#include <common>", VERT_PARS, "skin");
      vs = injectAfter(vs, "#include <project_vertex>", VERT_MAIN, "skin");
      let fs = shader.fragmentShader;
      if (
        !has(fs, "#include <common>") ||
        !has(fs, "#include <clipping_planes_fragment>") ||
        !has(fs, "#include <opaque_fragment>")
      ) {
        console.warn(`[skin] material "${rec.name}": fragment anchors missing; not skinned`);
        return;
      }
      if (screen) {
        // every read of the screen's own picture (three's, or the TV's CRT patch) goes through the skin's switch
        fs = fs
          .replace("#include <map_fragment>", ShaderChunk.map_fragment)
          .replaceAll("texture2D( map, ", "skScreenSample( map, ");
      }
      fs = `#define ROOM_SKIN\n${overlay ? "#define SK_OVERLAY\n" : ""}${fs}`;
      fs = injectAfter(
        fs,
        "#include <common>",
        FRAG_PARS + (overlay ? OVERLAY_PARS : "") + (screen ? SCREEN_PARS : ""),
        "skin",
      );
      fs = injectAfter(fs, "#include <clipping_planes_fragment>", FRAG_START + (overlay ? OVERLAY_START : ""), "skin");
      if (has(fs, "#include <color_fragment>")) fs = injectAfter(fs, "#include <color_fragment>", FRAG_ALBEDO, "skin");
      if (has(fs, "#include <metalnessmap_fragment>"))
        fs = injectAfter(fs, "#include <metalnessmap_fragment>", FRAG_ROUGH, "skin");
      if (has(fs, "#include <normal_fragment_maps>") && has(fs, "roughnessFactor"))
        fs = injectAfter(fs, "#include <normal_fragment_maps>", FRAG_NORMAL, "skin");
      if (has(fs, "#include <lights_fragment_end>"))
        fs = injectAfter(fs, "#include <lights_fragment_end>", FRAG_ENV, "skin");
      fs = injectBefore(fs, "#include <opaque_fragment>", FRAG_END, "skin");
      shader.vertexShader = vs;
      shader.fragmentShader = fs;
    },
  });
  rec.patched = true;
}

// --- slot parameters ------------------------------------------------------------------------------

/** One look's resolved settings for one material (from the skin's surface rules). */
export interface SlotParams {
  tint: [number, number, number, number];
  color: [number, number, number, number];
  tex: [number, number, number, number];
  texOpt: [number, number, number, number];
  map: Texture | null;
  normal: Texture | null;
  rm: [number, number, number, number];
  em: [number, number, number];
  light: [number, number, number, number];
  rim: number;
  /** Rule box (min, max) or null for everywhere. */
  box: [number, number, number, number, number, number] | null;
  /** Hide: true = the whole material, a box = inside it. */
  hide: boolean | [number, number, number, number, number, number];
}

export function neutralSlot(): SlotParams {
  return {
    tint: [1, 1, 1, 0],
    color: [1, 1, 1, 0],
    tex: [1, 0, 0, 0],
    texOpt: [0, 0, 0, 0],
    map: null,
    normal: null,
    rm: [0.5, 0, 0, 0],
    em: [0, 0, 0],
    light: [1, 1, 1, 1],
    rim: 1,
    box: null,
    hide: false,
  };
}

const NEUTRAL = neutralSlot();

/** Writes a look's params into slot k (null: the normal room). `present`: skin-owned objects. */
export function writeSlot(rec: MatRecord, k: 0 | 1, p: SlotParams | null, present: boolean): void {
  const s = p ?? NEUTRAL;
  const u = rec.u;
  u.uSkTint.value[k]!.set(...s.tint);
  u.uSkColor.value[k]!.set(...s.color);
  u.uSkTex.value[k]!.set(...s.tex);
  u.uSkTexOpt.value[k]!.set(...s.texOpt);
  if (k === 0) {
    u.uSkMap0.value = s.map ?? whiteTexture();
    u.uSkNrm0.value = s.normal ?? flatNormal();
  } else {
    u.uSkMap1.value = s.map ?? whiteTexture();
    u.uSkNrm1.value = s.normal ?? flatNormal();
  }
  u.uSkRM.value[k]!.set(...s.rm);
  u.uSkEm.value[k]!.set(s.em[0], s.em[1], s.em[2], 0);
  u.uSkLight.value[k]!.set(...s.light);
  const box = u.uSkRuleBox.value;
  if (s.box) {
    box[k * 2]!.set(s.box[0], s.box[1], s.box[2], 1);
    box[k * 2 + 1]!.set(s.box[3], s.box[4], s.box[5], 0);
  } else box[k * 2]!.w = 0;
  const hb = u.uSkHideBox.value;
  if (Array.isArray(s.hide)) {
    hb[k * 2]!.set(s.hide[0], s.hide[1], s.hide[2], 1);
    hb[k * 2 + 1]!.set(s.hide[3], s.hide[4], s.hide[5], 0);
  } else hb[k * 2]!.w = 0;
  const pres = u.uSkPres.value;
  const on = present && s.hide !== true ? 1 : 0;
  if (k === 0) pres.x = on;
  else {
    pres.y = on;
    // the rim belongs to the arriving look's surfaces
    pres.z = s.rim;
  }
}
