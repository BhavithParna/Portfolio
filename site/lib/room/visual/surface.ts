import {
  Color,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  Texture,
  Vector3,
  Vector4,
  type Material,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { addShaderPatch, injectAfter, injectBefore } from "../engine/shaderPatch";

/**
 * Surface life on top of the diffuse bake (reference review V2, V3). One shader patch per material,
 * so the two parts share their varyings:
 *
 *   V2 specular: live GGX highlights only (no diffuse term: the bake holds all diffuse light) from
 *      the desk lamp (a warm point light with a cone, fading with the lamp's cross-fade) and from
 *      the window (a cool, faint directional moonlight). Only materials named in GLOSS take it, with
 *      the roughness given there: the glTF's own roughness factors are palette-wide guesses (every
 *      "satin" part shares one), and the specular here is a look, not a measurement.
 *   V3 detail: a tiled micro-relief texture (public/room/tex/detail/micro.webp; R plaster, G wood,
 *      B fabric; CC0 Poly Haven sources, docs/LICENSES.md), projected in world space
 *      (triplanar, so no UV work), modulating albedo by a few per cent, full strength within
 *      DETAIL_NEAR metres of the eye and gone by DETAIL_FAR. Walls, wood and cloth hold up close.
 *
 * Both are switched by uniforms, never by defines, so a quality change does not recompile:
 * the Smooth tier sets both strengths to 0 and the branches skip the work.
 *
 * Blender follow-up (review R4): export roughness per material into the glb (and a gloss mask
 * for the desk varnish), then GLOSS can read it instead of naming materials here.
 */

/** ===== TUNE HERE ===== */
export interface Gloss {
  /** GGX roughness for the live highlight (not the glTF's). */
  rough: number;
  /** Highlight strength, 0..1+. */
  k: number;
  /** Specular colour at normal incidence (dielectric 0.04; metals tinted). */
  f0?: number;
}

/** Glossy materials by glTF material name (prefix match for the numbered copies). */
export const GLOSS: ReadonlyArray<readonly [RegExp, Gloss]> = [
  [/^desk_tex$/, { rough: 0.3, k: 0.9 }], // varnished desk top
  [/^pt_gloss$/, { rough: 0.2, k: 1 }], // mug glaze, Lego, helmet shell, lamp shade enamel, button caps
  [/^pt_chrome$/, { rough: 0.2, k: 0.7, f0: 0.45 }], // lamp arm, brackets, solder iron
  [/^pt_metal$/, { rough: 0.36, k: 0.45, f0: 0.2 }],
  [/^pt_satin$/, { rough: 0.46, k: 0.35 }],
  [/^(cabinet|shelf_a|shelf_b)_tex$/, { rough: 0.4, k: 0.5 }],
  [/^floor_tex$/, { rough: 0.42, k: 0.55 }],
  [/^Television_01$/, { rough: 0.28, k: 0.7 }],
  [/^hanging_picture_frame_01_artwork/, { rough: 0.08, k: 0.55 }], // the glass over the prints
  [/^print_tex$/, { rough: 0.1, k: 0.5 }],
  [/^vintage_video_camera_glass$/, { rough: 0.06, k: 1 }],
  [/^luca_photos$/, { rough: 0.22, k: 0.45 }], // photo paper
  [/^lamp_opal$/, { rough: 0.28, k: 0.4 }],
  // live screens: their glass (MeshBasicMaterial, see patchScreen)
  [/^screen/, { rough: 0.07, k: 0.8 }],
];

export interface Detail {
  /** Channel of micro.webp: 0 plaster, 1 wood, 2 fabric (RGB only: an alpha channel came back premultiplied). */
  ch: 0 | 1 | 2;
  /** World metres per tile. */
  scale: number;
  /** Albedo modulation at one standard deviation of the texture (0.06 = +-6 %). */
  amt: number;
}

export const DETAIL: ReadonlyArray<readonly [RegExp, Detail]> = [
  [/^walls_tex$/, { ch: 0, scale: 0.7, amt: 0.09 }],
  [/^ceiling$/, { ch: 0, scale: 0.9, amt: 0.06 }],
  [/^desk_tex$/, { ch: 1, scale: 0.55, amt: 0.045 }],
  [/^floor_tex$/, { ch: 1, scale: 0.9, amt: 0.07 }],
  [/^(cabinet|shelf_a|shelf_b)_tex$/, { ch: 1, scale: 0.5, amt: 0.05 }],
  [/^pt_fabric$/, { ch: 2, scale: 0.16, amt: 0.1 }],
  [/^(throw_pillows_01|vintage_day_bed)$/, { ch: 2, scale: 0.16, amt: 0.07 }],
  [/^blind_tex$/, { ch: 2, scale: 0.22, amt: 0.05 }],
  [/^rug_tex$/, { ch: 2, scale: 0.3, amt: 0.1 }],
];

/** Detail fades in from DETAIL_FAR to DETAIL_NEAR metres from the eye. */
export const DETAIL_NEAR = 1.2;
export const DETAIL_FAR = 3.0;

export const LIGHTS = {
  /** Lamp: warm, in the bake's units (irradiance at 1 m along the cone's axis). */
  lampColor: new Color(1.0, 0.62, 0.3),
  lampIntensity: 2.4,
  /** Cone: cosines of the full-strength and the zero angle from the axis. */
  coneInner: Math.cos((32 * Math.PI) / 180),
  coneOuter: Math.cos((58 * Math.PI) / 180),
  /** Moonlight through the window: cool, faint, from outside (+z) and above. */
  moonColor: new Color(0.55, 0.7, 1.0),
  moonIntensity: 0.22,
  moonDir: new Vector3(0.12, 0.42, 1).normalize(),
  /** Floor on the moon's roughness: the window is a big soft source, not a point. */
  moonRoughMin: 0.32,
} as const;

export function glossFor(name: string): Gloss | null {
  for (const [re, g] of GLOSS) if (re.test(name)) return g;
  return null;
}

export function detailFor(name: string): Detail | null {
  for (const [re, d] of DETAIL) if (re.test(name)) return d;
  return null;
}

// ---------------------------------------------------------------------------

const SPEC_PARS = `
uniform vec4 uRoomLamp; // xyz world position, w intensity (0 with the lamp off)
uniform vec4 uRoomLampDir; // xyz world axis, w unused
uniform vec2 uRoomCone; // cos inner, cos outer
uniform vec3 uRoomLampColor;
uniform vec4 uRoomMoon; // xyz world direction to the light, w intensity
uniform vec3 uRoomMoonColor;
uniform vec4 uRoomGloss; // x roughness, y strength, z f0, w moon roughness floor
uniform float uRoomSpecOn;
float roomD( float a, float nh ) { float a2 = a * a; float d = nh * nh * ( a2 - 1.0 ) + 1.0; return a2 / ( 3.14159265 * d * d ); }
float roomV( float a, float nl, float nv ) { float a2 = a * a; float gv = nl * sqrt( nv * nv * ( 1.0 - a2 ) + a2 ); float gl = nv * sqrt( nl * nl * ( 1.0 - a2 ) + a2 ); return 0.5 / max( gv + gl, 1e-5 ); }
vec3 roomGGX( vec3 L, vec3 V, vec3 N, float r, float f0 ) {
	vec3 H = normalize( L + V );
	float nl = clamp( dot( N, L ), 0.0, 1.0 );
	float nv = clamp( dot( N, V ), 1e-4, 1.0 );
	float nh = clamp( dot( N, H ), 0.0, 1.0 );
	float vh = clamp( dot( V, H ), 0.0, 1.0 );
	float a = r * r;
	float F = f0 + ( 1.0 - f0 ) * pow( 1.0 - vh, 5.0 );
	return vec3( F * roomV( a, nl, nv ) * roomD( a, nh ) * nl );
}
// view-space position and normal in, specular radiance out
vec3 roomSpecular( vec3 P, vec3 N, float detail ) {
	if ( uRoomSpecOn <= 0.0 ) return vec3( 0.0 );
	vec3 V = normalize( -P );
	float r = uRoomGloss.x * ( 1.0 + 0.35 * detail );
	float k = uRoomGloss.y * uRoomSpecOn * ( 1.0 - 0.5 * detail );
	vec3 spec = vec3( 0.0 );
	if ( uRoomLamp.w > 0.0 ) {
		vec3 lp = ( viewMatrix * vec4( uRoomLamp.xyz, 1.0 ) ).xyz;
		vec3 L = lp - P;
		float d2 = max( dot( L, L ), 0.04 ); // a 20 cm floor: parts right by the bulb do not flare
		L *= inversesqrt( d2 );
		vec3 axis = normalize( ( viewMatrix * vec4( uRoomLampDir.xyz, 0.0 ) ).xyz );
		float cone = smoothstep( uRoomCone.y, uRoomCone.x, dot( -L, axis ) );
		if ( cone > 0.0 ) spec += roomGGX( L, V, N, r, uRoomGloss.z ) * uRoomLampColor * ( uRoomLamp.w * cone / d2 );
	}
	if ( uRoomMoon.w > 0.0 ) {
		vec3 L = normalize( ( viewMatrix * vec4( uRoomMoon.xyz, 0.0 ) ).xyz );
		spec += roomGGX( L, V, N, max( r, uRoomGloss.w ), uRoomGloss.z ) * uRoomMoonColor * uRoomMoon.w;
	}
	// a glint may just reach the bloom, never flare across the frame
	return min( spec * k, vec3( 5.0 ) );
}
`;

const DETAIL_PARS = `
uniform sampler2D uRoomDetailMap;
uniform vec4 uRoomDetailCh; // channel mask
uniform vec3 uRoomDetail; // x 1 / scale (per metre), y amount, z on (0 on the low tier)
uniform vec2 uRoomDetailFade; // near, far
varying vec3 vRoomWPos;
varying vec3 vRoomWNrm;
// triplanar, with the weights sharpened so a flat wall takes one sample
float roomDetail( float dist ) {
	if ( uRoomDetail.z <= 0.0 ) return 0.0;
	float fade = 1.0 - smoothstep( uRoomDetailFade.x, uRoomDetailFade.y, dist );
	if ( fade <= 0.0 ) return 0.0;
	vec3 w = pow( abs( normalize( vRoomWNrm ) ), vec3( 4.0 ) );
	w /= ( w.x + w.y + w.z );
	vec3 p = vRoomWPos * uRoomDetail.x;
	float h = 0.0;
	if ( w.x > 0.02 ) h += w.x * dot( texture2D( uRoomDetailMap, p.zy ), uRoomDetailCh );
	if ( w.y > 0.02 ) h += w.y * dot( texture2D( uRoomDetailMap, p.xz ), uRoomDetailCh );
	if ( w.z > 0.02 ) h += w.z * dot( texture2D( uRoomDetailMap, p.xy ), uRoomDetailCh );
	h += 0.5 * ( ( w.x > 0.02 ? 0.0 : w.x ) + ( w.y > 0.02 ? 0.0 : w.y ) + ( w.z > 0.02 ? 0.0 : w.z ) );
	// the generator scales one standard deviation to 34 codes (after clamping and compression the
	// file holds 19 to 28): the amount is per 34 codes, a little more than one deviation
	return ( h - 0.5 ) * ( 255.0 / 34.0 ) * fade;
}
`;

const DETAIL_VERT_PARS = "varying vec3 vRoomWPos;\nvarying vec3 vRoomWNrm;";
const DETAIL_VERT = `
{
	vec4 roomW = modelMatrix * vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		roomW = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
	#endif
	vRoomWPos = roomW.xyz;
	vRoomWNrm = normalize( mat3( modelMatrix ) * objectNormal );
}`;

/** Uniforms every patched material shares (one object each, so updates reach every program). */
export interface SurfaceShared {
  uRoomLamp: { value: Vector4 };
  uRoomLampDir: { value: Vector4 };
  uRoomCone: { value: { x: number; y: number } };
  uRoomLampColor: { value: Color };
  uRoomMoon: { value: Vector4 };
  uRoomMoonColor: { value: Color };
  uRoomSpecOn: { value: number };
  uRoomDetailMap: { value: Texture | null };
  uRoomDetailFade: { value: { x: number; y: number } };
}

export interface Surface {
  /** Per frame: the lamp's share of light (1 on, 0 off) and the red event (0..1). */
  update(lampOn: number, red: number): void;
  /** Quality: 'full' everything, 'low' nothing (the branches skip). */
  setLevel(level: "full" | "low"): void;
  /** The detail texture arrived (loaded after the first frame). */
  setDetailMap(tex: Texture | null): void;
  readonly materials: number;
  dispose(): void;
}

export interface SurfaceOptions {
  root: Object3D;
  /** World position of the bulb and the cone's axis. */
  lamp: { position: Vector3; axis: Vector3 } | null;
}

const CH = [new Vector4(1, 0, 0, 0), new Vector4(0, 1, 0, 0), new Vector4(0, 0, 1, 0)];

export function createSurface(opts: SurfaceOptions): Surface {
  const shared: SurfaceShared = {
    uRoomLamp: { value: new Vector4() },
    uRoomLampDir: { value: new Vector4(0, -1, 0, 0) },
    uRoomCone: { value: { x: LIGHTS.coneInner, y: LIGHTS.coneOuter } },
    uRoomLampColor: { value: LIGHTS.lampColor.clone() },
    uRoomMoon: { value: new Vector4(LIGHTS.moonDir.x, LIGHTS.moonDir.y, LIGHTS.moonDir.z, LIGHTS.moonIntensity) },
    uRoomMoonColor: { value: LIGHTS.moonColor.clone() },
    uRoomSpecOn: { value: 1 },
    uRoomDetailMap: { value: null },
    uRoomDetailFade: { value: { x: DETAIL_NEAR, y: DETAIL_FAR } },
  };
  if (opts.lamp) {
    shared.uRoomLamp.value.set(opts.lamp.position.x, opts.lamp.position.y, opts.lamp.position.z, LIGHTS.lampIntensity);
    shared.uRoomLampDir.value.set(opts.lamp.axis.x, opts.lamp.axis.y, opts.lamp.axis.z, 0);
  }
  const detailOn: Vector3[] = [];
  let level: "full" | "low" = "full";
  let hasMap = false;
  const seen = new Set<Material>();

  const patchStandard = (m: MeshStandardMaterial) => {
    const gloss = m.lightMap ? glossFor(m.name) : null;
    const detail = m.lightMap ? detailFor(m.name) : null;
    if (!gloss && !detail) return;
    const glossU = { value: new Vector4(gloss?.rough ?? 0.5, gloss?.k ?? 0, gloss?.f0 ?? 0.04, LIGHTS.moonRoughMin) };
    const detU = { value: new Vector3(detail ? 1 / detail.scale : 1, detail?.amt ?? 0, 0) };
    if (detail) detailOn.push(detU.value);
    const chU = { value: CH[detail?.ch ?? 0]! };
    const key = `roomsurf:${gloss ? "s" : ""}${detail ? "d" : ""}`;
    addShaderPatch(m, {
      key,
      apply(shader) {
        Object.assign(shader.uniforms, shared, { uRoomGloss: glossU, uRoomDetail: detU, uRoomDetailCh: chU });
        let vs = shader.vertexShader;
        let fs = shader.fragmentShader;
        if (detail) {
          vs = injectAfter(vs, "#include <common>", DETAIL_VERT_PARS, "surface");
          vs = injectAfter(vs, "#include <project_vertex>", DETAIL_VERT, "surface");
        }
        let pars = "";
        if (detail) pars += DETAIL_PARS;
        if (gloss) pars += SPEC_PARS;
        if (!detail) pars += "float roomDetail( float dist ) { return 0.0; }\nuniform vec3 uRoomDetail;\n";
        fs = injectAfter(fs, "#include <lightmap_pars_fragment>", pars, "surface");
        // detail: albedo, before lighting
        fs = injectAfter(
          fs,
          "#include <map_fragment>",
          "float roomH = roomDetail( length( vViewPosition ) );\ndiffuseColor.rgb *= max( 0.0, 1.0 + roomH * uRoomDetail.y );",
          "surface",
        );
        if (gloss) {
          fs = injectAfter(
            fs,
            "#include <lights_fragment_end>",
            "reflectedLight.directSpecular += roomSpecular( -vViewPosition, normal, roomH * uRoomDetail.y * 4.0 );",
            "surface",
          );
        }
        shader.vertexShader = vs;
        shader.fragmentShader = fs;
      },
    });
  };

  /** Screens are unlit MeshBasicMaterials showing a canvas: add the glass highlight to their picture. */
  const patchScreen = (m: MeshBasicMaterial) => {
    const gloss = glossFor(m.name);
    if (!gloss) return;
    const glossU = { value: new Vector4(gloss.rough, gloss.k, gloss.f0 ?? 0.04, LIGHTS.moonRoughMin) };
    addShaderPatch(m, {
      key: "roomsurf:screen",
      apply(shader) {
        Object.assign(shader.uniforms, shared, { uRoomGloss: glossU });
        let vs = shader.vertexShader;
        vs = injectAfter(vs, "#include <common>", "varying vec3 vRoomVPos;\nvarying vec3 vRoomVNrm;", "surface");
        vs = injectAfter(
          vs,
          "#include <project_vertex>",
          "vRoomVPos = mvPosition.xyz;\nvRoomVNrm = normalize( normalMatrix * normal );",
          "surface",
        );
        let fs = shader.fragmentShader;
        fs = injectAfter(
          fs,
          "#include <common>",
          `varying vec3 vRoomVPos;\nvarying vec3 vRoomVNrm;\n${SPEC_PARS}`,
          "surface",
        );
        fs = injectBefore(
          fs,
          "#include <opaque_fragment>",
          "outgoingLight += roomSpecular( vRoomVPos, normalize( vRoomVNrm ) * ( gl_FrontFacing ? 1.0 : -1.0 ), 0.0 );",
          "surface",
        );
        shader.vertexShader = vs;
        shader.fragmentShader = fs;
      },
    });
  };

  let count = 0;
  opts.root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (seen.has(m)) continue;
      seen.add(m);
      const before = count;
      if ((m as MeshStandardMaterial).isMeshStandardMaterial) patchStandard(m as MeshStandardMaterial);
      else if ((m as MeshBasicMaterial).isMeshBasicMaterial && mesh.userData.room?.screen)
        patchScreen(m as MeshBasicMaterial);
      else continue;
      count = before + 1;
    }
  });

  const applyDetail = () => {
    const on = level === "full" && hasMap ? 1 : 0;
    for (const v of detailOn) v.z = on;
  };

  return {
    get materials() {
      return count;
    },
    update(lampOn, red) {
      const calm = 1 - red;
      shared.uRoomLamp.value.w = opts.lamp ? LIGHTS.lampIntensity * lampOn * calm : 0;
      shared.uRoomMoon.value.w = LIGHTS.moonIntensity * calm;
    },
    setLevel(l) {
      level = l;
      shared.uRoomSpecOn.value = l === "full" ? 1 : 0;
      applyDetail();
    },
    setDetailMap(tex) {
      shared.uRoomDetailMap.value = tex;
      hasMap = !!tex;
      applyDetail();
    },
    dispose() {
      shared.uRoomDetailMap.value?.dispose();
      shared.uRoomDetailMap.value = null;
    },
  };
}

/** The detail texture: tiled, mipmapped, data (not colour). */
export async function loadDetailMap(
  url: string,
  renderer: WebGLRenderer,
  signal: AbortSignal,
): Promise<Texture | null> {
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  if (signal.aborted) {
    bitmap.close();
    return null;
  }
  const tex = new Texture(bitmap);
  tex.flipY = false;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  tex.userData.bitmap = bitmap;
  renderer.initTexture(tex);
  return tex;
}
