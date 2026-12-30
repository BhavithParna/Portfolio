import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import type { SkinEmitter, SkinGlints, SkinParticles } from "../types";
import { WAVE_GLSL } from "./glsl";
import type { SkinShared } from "./materials";

export const PARTICLES_PER_SYSTEM = 600;
export const PARTICLES_PER_SKIN = 1500;
export const GLINTS_PER_SET = 64;

export type Rgb = [number, number, number];

const DEG = Math.PI / 180;

let glowTex: CanvasTexture | null = null;
function glowTexture(): CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new CanvasTexture(c);
  return glowTex;
}

export interface EmitterInst {
  def: SkinEmitter;
  mesh: Mesh;
  material: MeshBasicMaterial;
  /** Linear colour times intensity (the unflickered, fully revealed colour). */
  base: Color;
  seed: number;
  billboard: boolean;
}

export function buildEmitter(def: SkinEmitter, color: Rgb): EmitterInst {
  const s = def.size;
  const v = (i: number, d: number) => (typeof s === "number" ? s : ((s as readonly number[])[i] ?? d));
  let geometry: BufferGeometry;
  let billboard = false;
  switch (def.shape) {
    case "box":
      geometry = new BoxGeometry(v(0, 0.1), v(1, 0.01), v(2, 0.01));
      break;
    case "sphere":
      geometry = new SphereGeometry(v(0, 0.02), 16, 12);
      break;
    case "cylinder":
      geometry = new CylinderGeometry(v(0, 0.01), v(0, 0.01), v(1, 0.05), 16);
      break;
    case "plane":
      geometry = new PlaneGeometry(v(0, 0.1), v(1, 0.1));
      break;
    case "glow":
    default:
      geometry = new PlaneGeometry(v(0, 0.05) * 2, v(0, 0.05) * 2);
      billboard = true;
  }
  const k = def.intensity ?? 1;
  const base = new Color(color[0] * k, color[1] * k, color[2] * k);
  const material = new MeshBasicMaterial({
    color: base.clone(),
    transparent: true,
    ...(def.shape === "plane" ? { side: DoubleSide } : {}),
    ...(billboard ? { map: glowTexture(), blending: AdditiveBlending, depthWrite: false } : {}),
  });
  material.name = `skin:${def.id}`;
  const mesh = new Mesh(geometry, material);
  mesh.name = `skin_emitter_${def.id}`;
  mesh.position.set(...def.at);
  if (def.rotation) mesh.rotation.copy(new Euler(def.rotation[0] * DEG, def.rotation[1] * DEG, def.rotation[2] * DEG));
  if (billboard) mesh.renderOrder = 3;
  return { def, mesh, material, base, seed: Math.random() * 100, billboard };
}

/** Flicker 0..1 multiplier: two slow sines and a faster one, all under the speed given. */
export function flicker(t: number, amount: number, speed: number, seed: number): number {
  const s = speed;
  const n =
    0.5 * Math.sin(t * s * 6.283 + seed) +
    0.3 * Math.sin(t * s * 3.97 + seed * 1.7) +
    0.2 * Math.sin(t * s * 9.1 + seed * 2.3);
  return 1 - amount * (0.5 + 0.5 * n);
}

// --- particles ---------------------------------------------------------------------------------

const PARTICLE_VERT = /* glsl */ `
${WAVE_GLSL}
attribute float aSeed;
uniform float uTime;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
uniform vec3 uVel;
uniform float uWander;
uniform float uSize;
uniform float uPx;
uniform float uTwinkle;
uniform vec2 uPres;
uniform float uFade;
varying float vA;
void main() {
  vec3 p = position + uVel * uTime + uWander * vec3( sin( uTime * 0.7 + aSeed * 6.28 ), sin( uTime * 0.53 + aSeed * 12.1 ), cos( uTime * 0.61 + aSeed * 9.7 ) );
  p = uBoxMin + mod( p - uBoxMin, uBoxSize );
  float m = uSkinOn > 0.5 ? skWaveMask( p ) : 0.0;
  vA = mix( uPres.x, uPres.y, m ) * uFade * ( 1.0 - uTwinkle * ( 0.5 + 0.5 * sin( uTime * ( 1.3 + aSeed * 2.0 ) + aSeed * 40.0 ) ) );
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.001 ? uSize * uPx / max( -mv.z, 0.05 ) : 0.0;
}
`;

const PARTICLE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vA;
void main() {
  float d = length( gl_PointCoord - 0.5 );
  float a = smoothstep( 0.5, 0.15, d ) * vA * uOpacity;
  if ( a < 0.002 ) discard;
  gl_FragColor = vec4( uColor, a );
}
`;

export interface ParticleInst {
  points: Points;
  material: ShaderMaterial;
  uniforms: {
    uTime: { value: number };
    uPres: { value: Vector2 };
    uFade: { value: number };
    uPx: { value: number };
  };
}

export function buildParticles(def: SkinParticles, color: Rgb, count: number, shared: SkinShared): ParticleInst {
  const [mn, mx] = def.box;
  const size = new Vector3(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = mn[0] + Math.random() * size.x;
    pos[i * 3 + 1] = mn[1] + Math.random() * size.y;
    pos[i * 3 + 2] = mn[2] + Math.random() * size.z;
    seed[i] = Math.random();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 1));
  geometry.computeBoundingSphere();
  // the drift wraps inside the box: cull by the box, not by the start positions
  geometry.boundingSphere!.center.set(mn[0] + size.x / 2, mn[1] + size.y / 2, mn[2] + size.z / 2);
  geometry.boundingSphere!.radius = size.length() / 2 + (def.wander ?? 0);
  const uniforms = {
    uTime: { value: 0 },
    uPres: { value: new Vector2(0, 1) },
    uFade: { value: 1 },
    uPx: { value: 800 },
  };
  const material = new ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    uniforms: {
      ...shared,
      ...uniforms,
      uBoxMin: { value: new Vector3(...mn) },
      uBoxSize: { value: size },
      uVel: { value: new Vector3(...(def.velocity ?? [0, 0, 0])) },
      uWander: { value: def.wander ?? 0.02 },
      uSize: { value: def.size ?? 0.006 },
      uTwinkle: { value: def.twinkle ?? 0.3 },
      uColor: { value: new Color(...color) },
      uOpacity: { value: def.opacity ?? 0.8 },
    },
    transparent: true,
    depthWrite: false,
    blending: def.blending === "normal" ? NormalBlending : AdditiveBlending,
  });
  material.name = `skin:particles:${def.id}`;
  const points = new Points(geometry, material);
  points.name = `skin_particles_${def.id}`;
  points.renderOrder = 4;
  return { points, material, uniforms };
}

// --- glints ---------------------------------------------------------------------------------------

const GLINT_VERT = /* glsl */ `
${WAVE_GLSL}
attribute float aSeed;
uniform float uTime;
uniform vec3 uLight;
uniform float uSize;
uniform float uPx;
uniform vec2 uPres;
uniform float uFade;
varying float vA;
void main() {
  vec3 p = position;
  vec3 N = normalize( normal );
  vec3 L = normalize( uLight - p );
  vec3 V = normalize( cameraPosition - p );
  vec3 H = normalize( L + V );
  // a facet catches the light only near the mirror angle: moving the camera walks it on and off
  float spec = pow( max( dot( N, H ), 0.0 ), 180.0 );
  // and each facet flashes only now and then, briefly
  float beat = smoothstep( 0.82, 1.0, 0.5 + 0.5 * sin( uTime * ( 0.9 + aSeed * 1.7 ) + aSeed * 31.0 ) );
  float m = uSkinOn > 0.5 ? skWaveMask( p ) : 0.0;
  vA = mix( uPres.x, uPres.y, m ) * uFade * clamp( spec * 1.6 + beat * 0.35 * step( 0.2, spec * 6.0 ), 0.0, 1.0 );
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.01 ? uSize * uPx / max( -mv.z, 0.05 ) : 0.0;
}
`;

const GLINT_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float core = pow( max( 1.0 - length( c ) * 4.0, 0.0 ), 2.0 );
  float star = exp( -abs( c.x ) * 40.0 ) * exp( -abs( c.y ) * 5.0 ) + exp( -abs( c.y ) * 40.0 ) * exp( -abs( c.x ) * 5.0 );
  float a = ( core + star * 0.7 ) * vA;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( uColor * a, a );
}
`;

export interface GlintInst {
  points: Points;
  uniforms: ParticleInst["uniforms"];
}

/** Picks up to `count` points on the meshes (area-weighted, inside the box), facing out. */
export function sampleSurface(
  meshes: readonly Object3D[],
  count: number,
  box: readonly [readonly number[], readonly number[]] | undefined,
): { pos: Float32Array; nrm: Float32Array; n: number } {
  const tris: { a: Vector3; b: Vector3; c: Vector3; area: number }[] = [];
  let total = 0;
  const va = new Vector3();
  const vb = new Vector3();
  const vc = new Vector3();
  const inBox = (v: Vector3) =>
    !box ||
    (v.x > box[0][0]! &&
      v.y > box[0][1]! &&
      v.z > box[0][2]! &&
      v.x < box[1][0]! &&
      v.y < box[1][1]! &&
      v.z < box[1][2]!);
  for (const o of meshes) {
    const mesh = o as Mesh;
    const g = mesh.geometry as BufferGeometry | undefined;
    const p = g?.getAttribute("position");
    if (!g || !p) continue;
    const idx = g.index;
    const n = idx ? idx.count : p.count;
    for (let i = 0; i + 2 < n && tris.length < 40000; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      va.fromBufferAttribute(p, i0).applyMatrix4(mesh.matrixWorld);
      vb.fromBufferAttribute(p, i1).applyMatrix4(mesh.matrixWorld);
      vc.fromBufferAttribute(p, i2).applyMatrix4(mesh.matrixWorld);
      if (!inBox(va) || !inBox(vb) || !inBox(vc)) continue;
      const area = new Vector3().subVectors(vb, va).cross(new Vector3().subVectors(vc, va)).length() / 2;
      if (area <= 0) continue;
      tris.push({ a: va.clone(), b: vb.clone(), c: vc.clone(), area });
      total += area;
    }
  }
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  let n = 0;
  if (!tris.length) return { pos, nrm, n };
  for (let k = 0; k < count; k++) {
    let r = Math.random() * total;
    let t = tris[tris.length - 1]!;
    for (const x of tris) {
      r -= x.area;
      if (r <= 0) {
        t = x;
        break;
      }
    }
    let u = Math.random();
    let v = Math.random();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const e1 = new Vector3().subVectors(t.b, t.a);
    const e2 = new Vector3().subVectors(t.c, t.a);
    const normal = new Vector3().crossVectors(e1, e2).normalize();
    const p = t.a.clone().addScaledVector(e1, u).addScaledVector(e2, v).addScaledVector(normal, 0.002);
    pos.set([p.x, p.y, p.z], n * 3);
    nrm.set([normal.x, normal.y, normal.z], n * 3);
    n += 1;
  }
  return { pos, nrm, n };
}

export function buildGlints(
  def: SkinGlints,
  color: Rgb,
  sample: { pos: Float32Array; nrm: Float32Array; n: number },
  light: Vector3,
  shared: SkinShared,
): GlintInst {
  const n = sample.n;
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) seed[i] = Math.random();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(sample.pos.slice(0, n * 3), 3));
  geometry.setAttribute("normal", new BufferAttribute(sample.nrm.slice(0, n * 3), 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 1));
  geometry.computeBoundingSphere();
  const k = Math.min(3, def.intensity ?? 2);
  const uniforms = {
    uTime: { value: 0 },
    uPres: { value: new Vector2(0, 1) },
    uFade: { value: 1 },
    uPx: { value: 800 },
  };
  const material = new ShaderMaterial({
    vertexShader: GLINT_VERT,
    fragmentShader: GLINT_FRAG,
    uniforms: {
      ...shared,
      ...uniforms,
      uLight: { value: light.clone() },
      uSize: { value: def.size ?? 0.018 },
      uColor: { value: new Color(color[0] * k, color[1] * k, color[2] * k) },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  material.name = `skin:glints:${def.id}`;
  const points = new Points(geometry, material);
  points.name = `skin_glints_${def.id}`;
  points.renderOrder = 4;
  return { points, uniforms };
}

export function disposeObject(o: Object3D): void {
  o.traverse((c) => {
    const m = c as Mesh;
    m.geometry?.dispose();
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const x of mats as Material[]) x.dispose();
  });
}
