import { Color, DoubleSide, Group, ShaderMaterial, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * The occupant (public/room/horror/occupant.glb): a man in a hooded top, standing, arms hanging,
 * the hood up. Inside the hood there is no face: black. Built in Blender from the CC0 "3D Male
 * Base Mesh" (orange-juice-games, via github.com/BoQsc/Godot-Male-Base-Mesh) by
 * .work/horror/occ/occupant.py, meshopt-compressed by .work/horror/occ/pack.mjs (plan/LICENSES.md).
 * About 130 kB, fetched only when the tape is armed.
 *
 * Nodes: `occupant` (the root, feet at the origin, +Z is the front) and `occ_head` (the head and
 * hood, pivoting at the neck). Materials are told apart by name: occ_hoodie, occ_trousers,
 * occ_skin, occ_void (inside the hood), occ_shoe.
 *
 * It has its own small shader: one point light (the TV's glow, in front of it), a faint fill and a
 * rim from behind (the lamp). Adding a real three.js light to the room would recompile every
 * material in it. Only the TV's camera ever sees it (FIGURE_LAYER).
 */
export const FIGURE_LAYER = 3;

const VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4( position, 1.0 );
  vW = w.xyz;
  vN = normalize( mat3( modelMatrix ) * normal );
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uLightPos;
uniform vec3 uLightCol;
uniform vec3 uRimPos;
uniform vec3 uRimCol;
uniform vec3 uFill;
uniform float uGain;
uniform float uFloor;
uniform vec3 uEdge;
varying vec3 vN;
varying vec3 vW;
void main() {
  vec3 N = normalize( vN );
  vec3 V = normalize( cameraPosition - vW );
  if ( dot( N, V ) < 0.0 ) N = -N;
  vec3 L = uLightPos - vW;
  float d = length( L );
  L /= max( d, 1e-4 );
  float att = 1.0 / ( 1.0 + 0.8 * d * d );
  // cloth: soft wrap, no shine
  float ndl = max( ( dot( N, L ) + 0.25 ) / 1.25, 0.0 );
  vec3 R = uRimPos - vW;
  float rd = length( R );
  R /= max( rd, 1e-4 );
  float rim = pow( 1.0 - max( dot( N, V ), 0.0 ), 2.5 ) * max( dot( N, R ), 0.0 );
  vec3 c = uBase * ( uLightCol * ndl * att + uFill ) + uBase * uRimCol * rim / ( 1.0 + 0.3 * rd * rd );
  // darker toward the floor, and a shadow under the hood across the chest
  float h = vW.y - uFloor;
  c *= mix( 0.45, 1.0, smoothstep( 0.15, 1.35, h ) );
  c *= 1.0 - 0.35 * smoothstep( 1.2, 1.42, h ) * ( 1.0 - smoothstep( 1.46, 1.52, h ) );
  // the set's own glow catching the outline: the body stays dark, its edge separates it from the room
  c += uEdge * pow( 1.0 - max( dot( N, V ), 0.0 ), 2.2 );
  gl_FragColor = vec4( c * uGain, 1.0 );
}`;

export interface Figure {
  root: Group;
  /** The head node (turns at the neck), or the root if the model has none. */
  head: Object3D;
  materials: ShaderMaterial[];
}

export async function loadFigure(url: string, signal: AbortSignal): Promise<Figure | null> {
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const bytes = await res.arrayBuffer();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(bytes, '');
  if (signal.aborted) return null;
  const root = new Group();
  root.name = 'horror_figure';
  // not furniture: camera paths do not route around it
  root.userData.noClearance = true;
  root.add(gltf.scene);
  const shared = new Map<string, ShaderMaterial>();
  const materials: ShaderMaterial[] = [];
  const replaced: Material[] = [];
  gltf.scene.traverse((o: Object3D) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    mesh.raycast = () => undefined; // never picked, never in the way of a click
    const src = mesh.material as Material & { name: string };
    const name = src.name || 'occ_hoodie';
    let mat = shared.get(name);
    if (!mat) {
      mat = makeMaterial(name);
      shared.set(name, mat);
      materials.push(mat);
    }
    replaced.push(src);
    mesh.material = mat;
  });
  for (const m of replaced) if (!materials.includes(m as ShaderMaterial)) m.dispose();
  const head = gltf.scene.getObjectByName('occ_head') ?? gltf.scene;
  return { root, head, materials };
}

/** Albedo per material (linear). The hoodie is the rust-red one from the chair. */
const BASE: Record<string, [number, number, number]> = {
  occ_hoodie: [0.3, 0.075, 0.05],
  occ_trousers: [0.035, 0.035, 0.04],
  occ_skin: [0.16, 0.11, 0.085],
  occ_void: [0, 0, 0],
  occ_shoe: [0.02, 0.02, 0.02],
};

function makeMaterial(name: string): ShaderMaterial {
  const b = BASE[name] ?? BASE.occ_hoodie!;
  const mat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: DoubleSide,
    uniforms: {
      uBase: { value: new Color(b[0], b[1], b[2]) },
      uLightPos: { value: new Vector3() },
      uLightCol: { value: new Color(0.42, 0.45, 0.52) },
      uEdge: { value: new Color(0.12, 0.135, 0.165) },
      uRimPos: { value: new Vector3() },
      uRimCol: { value: new Color(1.4, 0.95, 0.6) },
      uFill: { value: new Color(0.035, 0.035, 0.045) },
      uFloor: { value: 0 },
      uGain: { value: 1 },
    },
  });
  mat.name = `horror:${name}`;
  return mat;
}

/** Light the figure: the TV's glow at `front`, a warm rim from `rim` (the lamp), an overall gain. */
export function lightFigure(f: Figure, front: Vector3, rim: Vector3, gain: number): void {
  for (const m of f.materials) {
    const u = m.uniforms;
    u.uFloor!.value = f.root.position.y;
    (u.uLightPos!.value as Vector3).copy(front);
    (u.uRimPos!.value as Vector3).copy(rim);
    u.uGain!.value = gain;
  }
}

/** Show the figure to the TV's camera only (on the tape), or to no one. */
export function figureSeenBy(f: Figure, who: 'tape' | 'none'): void {
  f.root.visible = who !== 'none';
  f.root.traverse((o) => o.layers.set(FIGURE_LAYER));
}

export function disposeFigure(f: Figure): void {
  f.root.removeFromParent();
  f.root.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
  for (const m of f.materials) m.dispose();
}
