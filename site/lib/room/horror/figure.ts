import { Color, DoubleSide, Group, Matrix4, ShaderMaterial, Vector3, type Material, type Mesh, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * The figure (public/room/horror/figure.glb): a woman in a floor-length black mourning dress and a
 * veil, head bowed, arms hanging. Built from Quaternius' Universal Base Characters (CC0) in
 * Blender: posed, dressed and veiled there, then meshopt-compressed (plan/LICENSES.md). About
 * 200 kB; fetched only when the tape is armed.
 *
 * It has its own small shader: one point light (the TV, wherever it is), a faint fill and a rim.
 * Adding a real three.js light to the room would recompile every material in it.
 */
export const FIGURE_LAYER = 3;

const VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;
uniform mat4 uRootInv;
varying float vY;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4( position, 1.0 );
  vW = w.xyz;
  // height above the feet in metres (the mesh itself is quantized: its own units are not metres)
  vY = ( uRootInv * w ).y;
  vN = normalize( mat3( modelMatrix ) * normal );
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasMap;
uniform vec3 uBase;
uniform vec3 uLightPos;
uniform vec3 uLightCol;
uniform vec3 uFill;
uniform float uGain;
uniform float uOpacity;
uniform float uRim;
uniform float uRimPow;
uniform float uGlint;
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;
varying float vY;
void main() {
  vec3 N = normalize( vN );
  vec3 V = normalize( cameraPosition - vW );
  if ( dot( N, V ) < 0.0 ) N = -N;
  vec3 L = uLightPos - vW;
  float d = length( L );
  L /= max( d, 1e-4 );
  float att = 1.0 / ( 1.0 + 0.6 * d * d );
  float ndl = max( dot( N, L ), 0.0 );
  float rim = pow( 1.0 - max( dot( N, V ), 0.0 ), uRimPow );
  // light from behind the figure wraps round its outline
  float back = max( dot( -V, L ), 0.0 );
  vec3 albedo = uBase;
  if ( uHasMap > 0.5 ) {
    vec3 t = texture2D( uMap, vUv ).rgb;
    // the skin goes grey and cold: no colour left in it
    float l = dot( t, vec3( 0.3, 0.59, 0.11 ) );
    albedo *= ( 0.42 + 0.8 * l ) * vec3( 0.84, 0.88, 0.95 );
    // above the brow the base mesh has no hair (it was a separate piece): dark, like hair under the veil
    albedo *= 1.0 - 0.96 * smoothstep( 1.655, 1.675, vY );
  }
  // the fill comes from the viewer's side and from below (a face lit from under the chin), so a
  // face has its sockets and its nose, and the brow stays in shadow
  float front = max( dot( N, normalize( V - vec3( 0.0, 0.7, 0.0 ) ) ), 0.0 );
  vec3 c = albedo * ( uLightCol * ndl * att + uFill * ( 0.05 + 0.95 * front * front * front ) ) + uLightCol * rim * uRim * ( 0.2 + 1.6 * back ) * att;
  // a catch-light: the one bright point on the eye that faces the viewer (eyes only)
  c += vec3( 1.0, 0.92, 0.86 ) * uGlint * pow( max( dot( N, V ), 0.0 ), 40.0 );
  gl_FragColor = vec4( c * uGain, uOpacity );
}`;

export interface Figure {
  root: Group;
  materials: ShaderMaterial[];
  /** Height of the model, metres. */
  height: number;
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
    const src = mesh.material as Material & { name: string; map?: Texture | null };
    const name = src.name || 'fig_cloth';
    let mat = shared.get(name);
    if (!mat) {
      mat = makeMaterial(name, src.map ?? null);
      shared.set(name, mat);
      materials.push(mat);
    }
    replaced.push(src);
    mesh.material = mat;
  });
  for (const m of replaced) {
    if (!materials.includes(m as ShaderMaterial)) m.dispose();
  }
  const box = { min: Infinity, max: -Infinity };
  const v = new Vector3();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i += 7) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      box.min = Math.min(box.min, v.y);
      box.max = Math.max(box.max, v.y);
    }
  });
  return { root, materials, height: Number.isFinite(box.max) ? box.max - Math.min(0, box.min) : 1.7 };
}

function makeMaterial(name: string, map: Texture | null): ShaderMaterial {
  const veil = name.includes('veil');
  const skin = name.includes('skin');
  const eyes = name.includes('eyes');
  // the eyes are black: nothing looks back out of them
  const base = skin ? new Color(1, 1, 1) : eyes ? new Color(0, 0, 0) : veil ? new Color(0.012, 0.011, 0.013) : new Color(0.02, 0.018, 0.02);
  const mat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: DoubleSide,
    transparent: veil,
    depthWrite: !veil,
    uniforms: {
      uMap: { value: skin ? map : null },
      uHasMap: { value: skin && map ? 1 : 0 },
      uBase: { value: base },
      uLightPos: { value: new Vector3() },
      uLightCol: { value: new Color(1, 0.1, 0.06) },
      uFill: { value: new Color(0.02, 0.022, 0.03) },
      uGain: { value: 1 },
      uOpacity: { value: veil ? 0.84 : 1 },
      uRim: { value: veil ? 0.45 : eyes ? 0 : 0.9 },
      uRootInv: { value: new Matrix4() },
      uRimPow: { value: 3 },
      uGlint: { value: 0 },
    },
  });
  mat.name = `horror:${name}`;
  return mat;
}

/** Light the figure: the TV at `pos` with colour `col`, a fill, an overall gain and opacity. */
/**
 * How she is shown. 'tape': on the TV's camera, lit by the screen in front of her, a soft rim.
 * 'reveal': in the room with the TV behind her: a silhouette, only a thin hard edge of its red, the
 * veil dark and sheer over a face that is nearly black, and a catch-light in the eyes.
 */
export type FigureLook = 'tape' | 'reveal';

const LOOKS = {
  tape: { rim: 1, rimPow: 3, glint: 0, veil: 0.84 },
  reveal: { rim: 0.7, rimPow: 5, glint: 30, veil: 0.72 },
} as const;

export function lightFigure(f: Figure, pos: Vector3, col: Color, fill: number, gain: number, opacity: number, look: FigureLook = 'tape'): void {
  const L = LOOKS[look];
  f.root.updateMatrixWorld(true);
  for (const m of f.materials) {
    const u = m.uniforms;
    (u.uRootInv!.value as Matrix4).copy(f.root.matrixWorld).invert();
    (u.uLightPos!.value as Vector3).copy(pos);
    (u.uLightCol!.value as Color).copy(col);
    (u.uFill!.value as Color).setRGB(0.6 * fill, 0.66 * fill, 0.8 * fill);
    u.uGain!.value = gain;
    const veil = m.name.includes('veil');
    u.uOpacity!.value = (veil ? L.veil : 1) * opacity;
    const eyes = m.name.includes('eyes');
    // in the reveal only her outline (veil, dress) catches the red; the face behind the veil does not
    const skin = m.name.includes('skin');
    u.uRim!.value = (veil ? 0.45 : eyes ? 0 : skin && look === 'reveal' ? 0 : 0.9) * L.rim;
    u.uRimPow!.value = L.rimPow;
    u.uGlint!.value = eyes ? L.glint : 0;
    const fade = opacity < 0.999;
    if (!veil && m.transparent !== fade) {
      m.transparent = fade;
      m.needsUpdate = true;
    }
  }
}

/** Show the figure to the TV's camera only (on the tape), to everyone, or to no one. */
export function figureSeenBy(f: Figure, who: 'tape' | 'all' | 'none'): void {
  f.root.visible = who !== 'none';
  f.root.traverse((o) => {
    if (who === 'tape') o.layers.set(FIGURE_LAYER);
    else o.layers.set(0);
  });
}

export function disposeFigure(f: Figure): void {
  f.root.removeFromParent();
  const textures = new Set<Texture>();
  f.root.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
  for (const m of f.materials) {
    const t = m.uniforms.uMap?.value as Texture | null;
    if (t) textures.add(t);
    m.dispose();
  }
  for (const t of textures) t.dispose();
}
