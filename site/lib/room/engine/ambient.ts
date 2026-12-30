import { BufferAttribute, type BufferGeometry, type Material, type Mesh } from "three";
import { breath } from "../props/_shared/motion";
import { makeGlow, type Glow } from "../props/_shared/parts";
import { addShaderPatch, injectAfter, injectBefore } from "./shaderPatch";

/**
 * Idle life for live meshes that belong to no prop (T-603): set dressing with its own light.
 * Only the emissive surface changes, never the baked light around it, and by so little that it
 * reads as a living filament rather than as a change. Elapsed-time driven; static under reduced
 * motion.
 *
 * Practicals bloom (reference review V6): the string-light bulbs and the lamp's glow skin are
 * pushed over the bloom threshold (renderer.ts DEFAULT_BLOOM: 4.0 linear) by a gain in their own
 * shader, rather than lowering the threshold for everything (the window would bleed). Each string
 * bulb flickers on its own, by about 3 %, with every component under 0.7 Hz (no strobe; the
 * project's flash rule is 3 Hz).
 */

const NIGHT_LIGHT = "dressing_night_light_glow";
const STRING_BULBS = "string_lights__bulbs";
const LAMP_GLOW = "lamp_glow";

/** ===== TUNE HERE ===== */
export const PRACTICALS = {
  /** String bulbs: emissive gain (glTF strength 7 x this) and per-bulb flicker depth. */
  bulbGain: 2.0,
  bulbFlicker: 0.035,
  /** The shade's glow skin: colour gain, so the shade mouth just reaches the bloom. */
  lampGlowGain: 1.5,
} as const;

export interface Ambient {
  update(dt: number): void;
  dispose(): void;
}

/** One random phase per connected piece of the mesh (each bulb is its own island). */
export function islandPhases(geometry: BufferGeometry, seed = 7): Float32Array {
  const pos = geometry.getAttribute("position");
  const n = pos.count;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]!]!;
      a = parent[a]!;
    }
    return a;
  };
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  const index = geometry.index;
  if (index)
    for (let i = 0; i < index.count; i += 3) {
      join(index.getX(i), index.getX(i + 1));
      join(index.getX(i), index.getX(i + 2));
    }
  else
    for (let i = 0; i < n; i += 3) {
      join(i, i + 1);
      join(i, i + 2);
    }
  // vertices split at seams (same place, other normal/uv) belong together
  const at = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    const j = at.get(k);
    if (j === undefined) at.set(k, i);
    else join(i, j);
  }
  const phase = new Float32Array(n);
  const byRoot = new Map<number, number>();
  let s = seed;
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let p = byRoot.get(r);
    if (p === undefined) {
      s = (s * 16807) % 2147483647;
      p = s / 2147483647;
      byRoot.set(r, p);
    }
    phase[i] = p;
  }
  return phase;
}

const FLICKER_GLSL = `
uniform float uBulbT;
uniform float uBulbGain;
uniform float uBulbAmp;
varying float vRoomPhase;
float roomFlicker( float ph ) {
	// two slow sines per bulb (0.1 to 0.67 Hz), and a rarer, softer sag
	float a = sin( 6.2832 * uBulbT * ( 0.1 + 0.22 * ph ) + ph * 40.0 );
	float b = sin( 6.2832 * uBulbT * ( 0.31 + 0.36 * fract( ph * 7.0 ) ) + ph * 17.0 );
	float sag = smoothstep( 0.86, 1.0, sin( 6.2832 * uBulbT * ( 0.05 + 0.04 * ph ) + ph * 9.0 ) );
	return 0.55 * a + 0.35 * b - 0.8 * sag;
}`;

export function createAmbient(live: readonly Mesh[], reducedMotion: boolean): Ambient {
  const nightLight: Glow[] = [];
  const bulbT = { value: 0 };
  for (const mesh of live) {
    if (mesh.name === NIGHT_LIGHT || mesh.parent?.name === NIGHT_LIGHT) {
      const g = makeGlow(mesh);
      if (g) nightLight.push(g);
    }
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[];
    if (mesh.name === STRING_BULBS || mesh.parent?.name === STRING_BULBS) {
      const geo = mesh.geometry;
      if (!geo.getAttribute("roomPhase")) geo.setAttribute("roomPhase", new BufferAttribute(islandPhases(geo), 1));
      for (const m of mats) {
        if (!("emissive" in m)) continue;
        addShaderPatch(m, {
          key: "bulbs",
          apply(shader) {
            shader.uniforms.uBulbT = bulbT;
            shader.uniforms.uBulbGain = { value: PRACTICALS.bulbGain };
            shader.uniforms.uBulbAmp = { value: reducedMotion ? 0 : PRACTICALS.bulbFlicker };
            let vs = shader.vertexShader;
            vs = injectAfter(vs, "#include <common>", "attribute float roomPhase;\nvarying float vRoomPhase;", "bulbs");
            vs = injectAfter(vs, "#include <begin_vertex>", "vRoomPhase = roomPhase;", "bulbs");
            let fs = shader.fragmentShader;
            fs = injectAfter(fs, "#include <common>", FLICKER_GLSL, "bulbs");
            fs = injectAfter(
              fs,
              "#include <emissivemap_fragment>",
              "totalEmissiveRadiance *= uBulbGain * ( 1.0 + uBulbAmp * roomFlicker( vRoomPhase ) );",
              "bulbs",
            );
            shader.vertexShader = vs;
            shader.fragmentShader = fs;
          },
        });
      }
    }
    for (const m of mats) {
      if (m.name !== LAMP_GLOW) continue;
      addShaderPatch(m, {
        key: "glowgain",
        apply(shader) {
          shader.uniforms.uGlowGain = { value: PRACTICALS.lampGlowGain };
          shader.fragmentShader = injectBefore(
            injectAfter(shader.fragmentShader, "#include <common>", "uniform float uGlowGain;", "glowgain"),
            "#include <opaque_fragment>",
            "outgoingLight *= uGlowGain;",
            "glowgain",
          );
        },
      });
    }
  }
  let t = 0;
  return {
    update(dt) {
      if (reducedMotion) return;
      t += dt;
      bulbT.value = t;
      if (!nightLight.length) return;
      const k = breath(t, 0.045, 7.3);
      for (const g of nightLight) g.set(k);
    },
    dispose() {
      for (const g of nightLight) g.restore();
    },
  };
}
