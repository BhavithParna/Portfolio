"use client";

import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { Book, easeIO, span, useGltf, type BookStore, type LibEvents } from "./book3d";
import type { BookSpec } from "./books";
import { rng, type Faces } from "./paint";
import { CASE, FRONT, layout, type Layout } from "./shelf";

/*
  /library: one bookcase holding the owner's books, standing on a dark floor that runs off into
  haze in every direction. One warm light from above picks out the case and pools on the floor
  round it; past that the floor and the air fall away into the same dark. The view leans a few
  degrees after the pointer (wide screens) or scrolls down the case (phones), so the case moves
  against the floor and the far haze.

  The open book is book3d.tsx's: off the shelf, opened in front of you; everything behind it
  goes dark while you read.
*/

const BOOK_URL = "/models/library/book.glb";
const TEX = "/textures/library/";
const FOV = 22;
const PITCH = 9;
/* the open book sits clear of the masthead and of Previous / Close / Next */
const READ_WIDE = { fit: 1.16, lift: 0.03 };
const READ_NARROW = { fit: 1.12, lift: 0.04 };
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const BG = "#05070b";
const HAZE = new THREE.Color("#15181e");
const TOP = new THREE.Color("#020306");

export type VoidStore = BookStore & {
  view: {
    /** camera height (phones scroll it), target, and its limits */
    y: number;
    ty: number;
    min: number;
    max: number;
    /** metres of case per screen px, for drag-scrolling */
    perPx: number;
    /** lean, -1..1 (pointer), current and target */
    lx: number;
    ly: number;
    tlx: number;
    tly: number;
  };
};

export type VoidSceneProps = {
  projects: BookSpec[];
  life: BookSpec[];
  faces: Faces;
  store: RefObject<VoidStore>;
  events: LibEvents;
  narrow: boolean;
  onReady: () => void;
  onLayout: (l: Layout) => void;
  live: boolean;
};

/** Where the view sits: how far back so the case fills the frame, and the scroll range. */
export function frame(l: Layout, aspect: number) {
  const outerW = l.inner + CASE.side * 2;
  if (!l.narrow) {
    const visH = Math.max(l.height * 1.36, (outerW * 1.2) / aspect);
    const dist = visH / (2 * TAN);
    // the case sits a little high, clear of the masthead, with the floor in front of it in view
    const y = l.height / 2 - visH * 0.025;
    return { dist, min: y, max: y, visH };
  }
  const visW = outerW * 1.05;
  const visH = visW / aspect;
  const dist = visH / (2 * TAN);
  const max = Math.max(visH / 2, l.height + 0.06 - visH * 0.4);
  const min = Math.min(max, visH / 2 - 0.1);
  return { dist, min, max, visH };
}

/* ─── The air: a dome that darkens upward from a faint haze at the horizon ─── */
function Backdrop() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        // fog on: the dome takes the scene's fog colour at the horizon exactly as the floor does
        fog: true,
        uniforms: { ...THREE.UniformsLib.fog, uTop: { value: TOP } },
        vertexShader: /* glsl */ `
          #include <fog_pars_vertex>
          varying vec3 vDir;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vDir = w.xyz - cameraPosition;
            vec4 mvPosition = viewMatrix * w;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <fog_pars_fragment>
          uniform vec3 uTop;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float up = smoothstep(-0.01, 0.75, d.y);
            gl_FragColor = vec4(uTop, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #ifdef USE_FOG
              gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, pow(up, 0.75));
            #endif
          }`,
      }),
    [],
  );
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ camera }) => ref.current?.position.copy(camera.position));
  return (
    <mesh ref={ref} material={mat} renderOrder={-10} raycast={() => null}>
      <sphereGeometry args={[80, 32, 16]} />
    </mesh>
  );
}

/* ─── The floor: dark, faintly polished, gone into the haze a few metres out ─── */
function Floor() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={() => null}>
      <planeGeometry args={[200, 200]} />
      <meshStandardMaterial color="#2e271f" roughness={0.34} metalness={0} />
    </mesh>
  );
}

/* ─── The floor's reflection: the lit case in the polish, blurred, fading off with distance ─── */
const MIRROR = {
  name: "VoidMirror",
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
    uStrength: { value: 0.42 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vW;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vW = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uStrength;
    varying vec4 vUv;
    varying vec3 vW;
    void main() {
      vec2 p = vUv.xy / vUv.w;
      float d = length(vW.xz - vec2(0.0, 0.05));
      // blurrier the further the reflected point lies from where the case meets the floor
      float r = 1.2 + 7.0 * d;
      vec3 acc = vec3(0.0);
      float ws = 0.0;
      for (int i = -2; i <= 2; i++) {
        for (int j = -2; j <= 2; j++) {
          float w = exp(-float(i * i + j * j) / 4.0);
          acc += texture2D(tDiffuse, p + vec2(float(i), float(j)) * uTexel * r).rgb * w;
          ws += w;
        }
      }
      float fade = exp(-d * 1.1) * exp(-length(cameraPosition - vW) * 0.05);
      gl_FragColor = vec4(acc / ws * uStrength * fade, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

function Reflection() {
  const mirror = useMemo(() => {
    const r = new Reflector(new THREE.PlaneGeometry(24, 24), { textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 0, shader: MIRROR });
    const m = r.material as THREE.ShaderMaterial;
    m.transparent = true;
    m.blending = THREE.AdditiveBlending;
    m.depthWrite = false;
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.002;
    r.renderOrder = 1;
    r.raycast = () => {};
    return r;
  }, []);
  useEffect(() => () => {
    mirror.getRenderTarget().dispose();
    mirror.geometry.dispose();
    (mirror.material as THREE.Material).dispose();
  }, [mirror]);
  return <primitive object={mirror} />;
}

/** Additive glows that live in world space and fade with distance from the camera. */
function glowMaterial(frag: string, color: string) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vW;
      varying vec3 vN;
      void main() {
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vW;
      varying vec3 vN;
      void main() {
        float a = 0.0;
        ${frag}
        gl_FragColor = vec4(uColor * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** The light on the floor: brightest at the foot of the case, a long tail out into the dark. */
function FloorPool({ l }: { l: Layout }) {
  const mat = useMemo(() => {
    const foot = beamFrame(l).footR.toFixed(3);
    return glowMaterial(
      `float d = length((vW.xz - vec2(0.0, 0.3)) * vec2(1.0, 0.85));
       // the beam's footprint, soft-edged, then a long faint tail out into the dark
       a = 0.045 * (1.0 - smoothstep(${foot} * 0.75, ${foot} * 1.1, d)) + 0.02 * exp(-d * 0.6);`,
      "#ffc48c",
    );
  }, [l]);
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <mesh material={mat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0.35]} renderOrder={2} raycast={() => null}>
      <planeGeometry args={[14, 14]} />
    </mesh>
  );
}

/* ─── The beam: light falling from somewhere far above onto the case ─── */
function beamFrame(l: Layout) {
  const top = new THREE.Vector3(0.25, 7, 0.75);
  const foot = new THREE.Vector3(0, 0, 0.3);
  const footR = l.narrow ? Math.max(0.5, l.inner * 1.2) : (l.inner + CASE.side * 2) * 0.6;
  return { top, foot, footR };
}

function Beam({ l }: { l: Layout }) {
  const { top, foot, footR } = useMemo(() => beamFrame(l), [l]);
  const mat = useMemo(
    () =>
      glowMaterial(
        `vec3 v = normalize(cameraPosition - vW);
         // a volume seen through: thickest where the surface faces you, nothing at the rim
         float face = pow(abs(dot(normalize(vN), v)), 1.4);
         float down = vUv.y; // 1 at the source, 0 at the floor
         float lit = smoothstep(0.0, 0.12, 1.0 - down) * (0.35 + 0.65 * (1.0 - down));
         a = 0.02 * face * lit * smoothstep(0.0, 0.25, vW.y + 0.05);`,
        "#ffd6a6",
      ),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  const len = top.distanceTo(foot);
  const mid = top.clone().add(foot).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize());
  return (
    <mesh material={mat} position={mid} quaternion={q} renderOrder={3} raycast={() => null}>
      <cylinderGeometry args={[footR * 0.16, footR, len, 64, 1, true]} />
    </mesh>
  );
}

/** A few slow motes of dust, only inside the beam and near the case. */
function Dust({ l, store }: { l: Layout; store: RefObject<VoidStore> }) {
  const { top, foot, footR } = useMemo(() => beamFrame(l), [l]);
  const geo = useMemo(() => {
    const n = l.narrow ? 22 : 30;
    const pos: number[] = [];
    const seed: number[] = [];
    const r = rng(7);
    const y0 = l.narrow ? 0.15 : 0.05, y1 = l.height + 0.12;
    while (pos.length / 3 < n) {
      const y = y0 + r() * (y1 - y0);
      const k = 1 - y / top.y; // 0 at the source, 1 at the floor
      const cx = top.x + (foot.x - top.x) * k, cz = top.z + (foot.z - top.z) * k;
      const rad = footR * (0.16 + 0.84 * k) * 0.92;
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      // only in front of the case, between it and you, within its width
      if (z < FRONT + 0.04 || z > FRONT + 0.45 || Math.abs(x) > l.inner * 0.45) continue;
      pos.push(x, y, z);
      seed.push(r() * 100);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 1));
    return g;
  }, [l, top, foot, footR]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uColor: { value: new THREE.Color("#ffe0b8") } },
        vertexShader: /* glsl */ `
          attribute float seed;
          uniform float uTime;
          uniform float uPx;
          varying float vA;
          void main() {
            vec3 p = position;
            float t = uTime * 0.06 + seed;
            p.x += sin(t * 1.3 + seed) * 0.035;
            p.y += sin(t * 0.9 + seed * 1.7) * 0.05 - 0.02 * sin(t * 0.37);
            p.z += cos(t * 1.1 + seed * 0.5) * 0.03;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = clamp(2.6 * uPx / max(0.6, -mv.z), 1.0 * uPx, 2.4 * uPx);
            vA = (0.35 + 0.65 * (0.5 + 0.5 * sin(t * 2.0 + seed * 3.0))) * 0.42;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vA;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float a = smoothstep(0.5, 0.0, length(c)) * vA;
            gl_FragColor = vec4(uColor * a, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  useEffect(() => () => (geo.dispose(), mat.dispose()), [geo, mat]);
  const ref = useRef<THREE.ShaderMaterial>(null);
  useFrame(({ gl }, dt) => {
    const m = ref.current;
    if (!m) return;
    if (!store.current?.reduced) m.uniforms.uTime.value += dt;
    m.uniforms.uPx.value = gl.getPixelRatio();
  });
  return (
    <points geometry={geo} renderOrder={4} raycast={() => null}>
      <primitive object={mat} ref={ref} attach="material" />
    </points>
  );
}

/* ─── The case ─────────────────────────────────────────────────────── */
/** World-scaled UVs on a box, the grain running along `grain` (0 = x, 1 = y). */
function woodUV(geo: THREE.BufferGeometry, grain: 0 | 1, tile: number, seed: number) {
  const p = geo.getAttribute("position") as THREE.BufferAttribute;
  const n = geo.getAttribute("normal") as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  const v = [0, 0, 0], nn = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    v[0] = p.getX(i); v[1] = p.getY(i); v[2] = p.getZ(i);
    nn[0] = Math.abs(n.getX(i)); nn[1] = Math.abs(n.getY(i)); nn[2] = Math.abs(n.getZ(i));
    const a = nn[0] > nn[1] && nn[0] > nn[2] ? 0 : nn[1] > nn[2] ? 1 : 2;
    const rest = [0, 1, 2].filter((k) => k !== a);
    const u = rest.includes(grain) ? grain : rest[0];
    const w = rest.find((k) => k !== u)!;
    uv[i * 2] = v[u] / tile + seed;
    uv[i * 2 + 1] = v[w] / tile + seed * 0.37;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}

function Case({ l }: { l: Layout }) {
  const maps = useLoader(THREE.TextureLoader, [TEX + "wood-dark_color.webp", TEX + "wood-dark_normal.webp"]);
  const mat = useMemo(() => {
    const [c, nrm] = maps.map((t) => t.clone());
    c.colorSpace = THREE.SRGBColorSpace;
    nrm.colorSpace = THREE.NoColorSpace;
    for (const t of [c, nrm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      t.needsUpdate = true;
    }
    // the dark plank, warmed toward the old walnut of the wall's cases
    return new THREE.MeshStandardMaterial({ map: c, normalMap: nrm, normalScale: new THREE.Vector2(0.6, 0.6), color: new THREE.Color(1.55, 1.28, 1.08), roughness: 0.62, envMapIntensity: 0.4 });
  }, [maps]);
  const parts = useMemo(() => {
    const out: { geo: THREE.BufferGeometry; pos: [number, number, number] }[] = [];
    const W = l.inner + CASE.side * 2;
    const D = CASE.depth;
    const box = (w: number, h: number, d: number, pos: [number, number, number], grain: 0 | 1, seed: number, r = 0.004) => {
      const g = new RoundedBoxGeometry(w, h, d, 2, r);
      g.translate(pos[0], pos[1], pos[2]);
      woodUV(g, grain, 0.9, seed);
      g.translate(-pos[0], -pos[1], -pos[2]);
      out.push({ geo: g, pos });
    };
    const top = l.height;
    const sideH = top - CASE.feet;
    // the sides run from the plinth to the top
    box(CASE.side, sideH, D, [-(l.inner + CASE.side) / 2, CASE.feet + sideH / 2, 0], 1, 0.13);
    box(CASE.side, sideH, D, [(l.inner + CASE.side) / 2, CASE.feet + sideH / 2, 0], 1, 0.61);
    // the shelves; the top one a little proud of the sides
    l.boards.forEach((b, k) => {
      const last = k === l.boards.length - 1;
      if (last) box(W + 0.03, CASE.board, D + 0.024, [0, b + CASE.board / 2, 0.006], 0, 0.2 + k * 0.17, 0.006);
      else box(l.inner + 0.002, CASE.board, D - 0.008, [0, b + CASE.board / 2, -0.004], 0, 0.2 + k * 0.17);
    });
    // a plinth set back under the bottom shelf
    box(W - 0.03, CASE.feet - 0.004, D - 0.03, [0, (CASE.feet - 0.004) / 2, -0.01], 0, 0.9, 0.003);
    // a thin back rail top and bottom of each compartment keeps it from looking like a rack, but
    // leaves the back open to the dark
    l.boards.slice(0, -1).forEach((b, k) => {
      box(l.inner, 0.035, 0.014, [0, b + CASE.board + 0.0175, -D / 2 + 0.007], 0, 0.4 + k * 0.11, 0.002);
    });
    return out;
  }, [l]);
  useEffect(() => () => parts.forEach((p) => p.geo.dispose()), [parts]);
  return (
    <group>
      {parts.map((p, i) => (
        <mesh key={i} geometry={p.geo} material={mat} position={p.pos} castShadow receiveShadow raycast={() => null} />
      ))}
    </group>
  );
}

/* ─── Light ────────────────────────────────────────────────────────── */
function Lights({ l, store }: { l: Layout; store: RefObject<VoidStore> }) {
  const key = useRef<THREE.SpotLight>(null);
  const fill = useRef<THREE.SpotLight>(null);
  const get = useThree((s) => s.get);
  const cy = l.narrow ? l.height * 0.55 : l.height / 2;
  // a phone's case is tall and narrow: the same light, set further back so it reaches every shelf
  const reach = Math.max(l.height, l.inner);
  const keyPos: [number, number, number] = l.narrow ? [0.4, l.height * 0.55 + 1.3, 3.3] : [0.35, l.height + 1.9, 1.7];
  const keyPower = l.narrow ? 52 : 30;
  const keyAngle = l.narrow ? Math.atan((l.height * 0.62) / 3.5) : Math.atan((reach * 0.9) / 2.2);
  useEffect(() => {
    const { scene } = get();
    const K = key.current, F = fill.current;
    for (const L of [K, F]) if (L) scene.add(L.target);
    K?.target.position.set(0, cy * 0.85, 0);
    F?.target.position.set(0, cy, 0);
    return () => {
      for (const L of [K, F]) L?.target.removeFromParent();
    };
  }, [get, cy]);
  // the lights dim a little while a book is open; the reading light takes over
  useFrame((_, dt) => {
    const s = store.current;
    const K = key.current;
    if (!s || !K) return;
    // (on a phone the open book sits much nearer this light than the case does: it dims further)
    K.intensity = THREE.MathUtils.damp(K.intensity, keyPower * (s.open ? (l.narrow ? 0.2 : 0.55) : 1), 5, dt);
  });
  return (
    <>
      <hemisphereLight args={["#262a33", "#0a0705", 0.12]} />
      {/* one warm light from high in front: the case, its books, and a pool on the floor */}
      <spotLight
        ref={key}
        position={keyPos}
        angle={keyAngle}
        penumbra={0.9}
        intensity={keyPower}
        decay={2}
        distance={12}
        color="#ffcf9e"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-radius={5}
        shadow-bias={-0.0003}
        shadow-normalBias={0.01}
      />
      {/* a soft cool fill from the viewer's side so the spines read in the shade of the shelf above */}
      <spotLight ref={fill} position={[-0.6, cy + 0.2, 2.6]} angle={0.55} penumbra={1} intensity={2.2} decay={2} distance={8} color="#a9bcd8" />
    </>
  );
}

/* ─── The view ─────────────────────────────────────────────────────── */
/** Move the view one frame: the scroll (phones), and the lean after the pointer. */
function stepView(s: VoidStore, l: Layout, camera: THREE.Camera, size: { width: number; height: number }, dt: number, look: THREE.Vector3) {
  const f = frame(l, size.width / Math.max(1, size.height));
  const v = s.view;
  v.min = f.min;
  v.max = f.max;
  v.perPx = f.visH / Math.max(1, size.height);
  v.ty = Math.min(v.max, Math.max(v.min, v.ty));
  if (Math.abs(v.y - v.ty) > 3) v.y = v.ty;
  const still = s.reduced || !!s.open;
  v.y = THREE.MathUtils.damp(v.y, v.ty, s.reduced ? 1e3 : 6, dt);
  v.lx = THREE.MathUtils.damp(v.lx, still ? 0 : v.tlx, s.reduced ? 1e3 : 2.4, dt);
  v.ly = THREE.MathUtils.damp(v.ly, still ? 0 : v.tly, s.reduced ? 1e3 : 2.4, dt);
  const yaw = THREE.MathUtils.degToRad(5) * v.lx;
  // a little from above, so the floor shows running away behind the case
  const pitch = THREE.MathUtils.degToRad(PITCH + 2.5 * v.ly);
  // and, left alone, the view drifts a few centimetres, slowly, so the depth shows by itself
  const t = performance.now() / 1000;
  const dx = s.reduced ? 0 : 0.045 * Math.sin(t * 0.11) + 0.015 * Math.sin(t * 0.29 + 1.3);
  const dy = s.reduced ? 0 : 0.018 * Math.sin(t * 0.083 + 0.7);
  look.set(0, v.y, FRONT * 0.2);
  camera.position.set(
    dx + Math.sin(yaw) * Math.cos(pitch) * f.dist,
    dy + v.y + Math.sin(pitch) * f.dist,
    FRONT * 0.2 + Math.cos(yaw) * Math.cos(pitch) * f.dist,
  );
  camera.lookAt(look);
}

function Rig({ l, store }: { l: Layout; store: RefObject<VoidStore> }) {
  const look = useRef(new THREE.Vector3());
  useFrame(({ camera, size }, dt) => {
    if (store.current) stepView(store.current, l, camera, size, dt, look.current);
  });
  return null;
}

/** Everything behind the open book goes dark: a black veil just behind it. */
function Veil({ store }: { store: RefObject<VoidStore> }) {
  const ref = useRef<THREE.Mesh>(null);
  const fwd = useRef(new THREE.Vector3());
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ camera }) => {
    const m = ref.current;
    const s = store.current;
    if (!m || !s || !mat.current) return;
    const o = s.open;
    let k = 0;
    if (o) {
      const t = ((performance.now() - o.t0) / 1000) * (s.reduced ? 1e3 : 1);
      k = o.phase === "opening" ? easeIO(span(t, 0.15, 0.9)) : o.phase === "reading" ? 1 : 1 - easeIO(span(t, 0.3, 1.0));
    }
    mat.current.opacity = 0.74 * k;
    m.visible = k > 0.001;
    camera.getWorldDirection(fwd.current);
    // past the open book (about 1.1 m away at most), well short of the case
    const d = 1.6;
    m.position.copy(camera.position).addScaledVector(fwd.current, d);
    m.quaternion.copy(camera.quaternion);
    m.scale.setScalar(d * 6);
  });
  return (
    <mesh ref={ref} renderOrder={5} raycast={() => null}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial ref={mat} color="#020305" transparent opacity={0} depthWrite={false} fog={false} />
    </mesh>
  );
}

function Shelf({ projects, life, faces, store, events, narrow, onReady, onLayout }: Omit<VoidSceneProps, "live">) {
  const bookGltf = useGltf(BOOK_URL);
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const l = useMemo(() => layout(projects, life, narrow), [projects, life, narrow]);
  const all = useMemo(() => [...projects, ...life], [projects, life]);
  const reading = useRef<THREE.PointLight>(null);
  const fwd = useRef(new THREE.Vector3());
  useFrame(({ camera }) => {
    const L = reading.current;
    const o = store.current?.open;
    if (!L) return;
    if (!o) {
      L.intensity = 0;
      return;
    }
    const t = ((performance.now() - o.t0) / 1000) * (store.current?.reduced ? 1e3 : 1);
    const k = o.phase === "opening" ? easeIO(span(t, 0.22, 0.9)) : o.phase === "reading" ? 1 : 1 - easeIO(span(t, 0.45, 1.05));
    camera.getWorldDirection(fwd.current);
    L.position.copy(camera.position).addScaledVector(fwd.current, 0.45);
    L.position.y += 0.25;
    L.intensity = (narrow ? 0.9 : 1.7) * k;
  });
  useEffect(() => onLayout(l), [l, onLayout]);
  useEffect(() => {
    const { scene, camera } = get();
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.map) gl.initTexture(m.map);
    });
    gl.compile(scene, camera);
    let id = requestAnimationFrame(() => (id = requestAnimationFrame(onReady)));
    return () => cancelAnimationFrame(id);
  }, [onReady, gl, get]);
  // dev only: the on-screen size of every spine title, for the screenshot script
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as { __libVoidTitles?: () => { slug: string; px: number }[]; __libVoidWhere?: (slug: string) => { x: number; y: number } | null };
    w.__libVoidWhere = (slug) => {
      const b = l.books.find((q) => q.spec.slug === slug);
      if (!b) return null;
      const { camera, size } = get();
      const p = b.flat ? new THREE.Vector3(b.x + b.h / 2, b.y + b.t / 2, b.z + b.d / 2) : new THREE.Vector3(b.x, b.y + b.h / 2, b.z + b.d / 2);
      p.project(camera);
      return { x: ((p.x + 1) / 2) * size.width, y: ((1 - p.y) / 2) * size.height };
    };
    w.__libVoidTitles = () => {
      const { camera, size, scene } = get();
      const out: { slug: string; px: number }[] = [];
      for (const b of l.books) {
        let font = 0;
        scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          const c = m?.map?.image as HTMLCanvasElement | undefined;
          if (c?.dataset?.font && c.dataset.slug === b.spec.slug) font = Number(c.dataset.font) / c.width;
        });
        // the map spans the rounded spine, about t / 0.855 across
        const em = (font * b.t) / 0.855;
        const a = new THREE.Vector3(b.x, b.y + b.h / 2, b.z + b.d / 2).project(camera);
        const c = new THREE.Vector3(b.x, b.y + b.h / 2 + em, b.z + b.d / 2).project(camera);
        out.push({ slug: b.spec.slug, px: Math.abs(a.y - c.y) * 0.5 * size.height });
      }
      return out;
    };
  }, [get, l]);
  return (
    <>
      <pointLight ref={reading} color="#ffe2bf" intensity={0} distance={2.2} decay={1.2} />
      <Lights l={l} store={store} />
      <Rig l={l} store={store} />
      <Case l={l} />
      <Reflection />
      <FloorPool l={l} />
      <Beam l={l} />
      <Dust l={l} store={store} />
      {l.books.map((p) => (
        <Book
          key={p.spec.slug}
          placed={p}
          index={all.findIndex((b) => b.slug === p.spec.slug)}
          src={bookGltf.scene}
          faces={faces}
          store={store}
          events={events}
          aniso={aniso}
          front={FRONT}
          spineRes={256}
          sharpSpine
          spineLines={3}
          pullOut={0.075}
          read={narrow ? READ_NARROW : READ_WIDE}
        />
      ))}
    </>
  );
}

export default function VoidScene(props: VoidSceneProps) {
  const { live, store, events } = props;
  return (
    <Canvas
      frameloop={live ? "always" : "never"}
      dpr={[1, 2]}
      shadows={{ type: THREE.PCFShadowMap }}
      camera={{ fov: FOV, near: 0.05, far: 120, position: [0, 0.5, 3] }}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        scene.background = new THREE.Color(BG);
        scene.fog = new THREE.FogExp2(HAZE.getHex(), 0.1);
      }}
      onPointerMissed={() => {
        const s = store.current;
        if (s?.open?.phase === "reading") events.close();
        else events.hover(null);
      }}
    >
      <Suspense fallback={null}>
        <Backdrop />
        <Floor />
        <Veil store={store} />
        <Shelf {...props} />
      </Suspense>
    </Canvas>
  );
}
