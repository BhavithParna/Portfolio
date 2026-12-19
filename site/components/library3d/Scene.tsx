"use client";

import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import type { BookSpec } from "./books";
import { Book, bookMatrix, easeIO, span, tex, useGltf, type LibEvents, type LibStore } from "./book3d";
import { FILLER_VARIANTS, paintFillerSpine, type Faces } from "./paint";
import { buildStaged, buildWall, CASE, caseX, type Filler, type Dressing, type Plate, type Pool, type Prop, type Shelved, type Staged, type Variant } from "./wall";

/*
  The library wall in three.js (R3F): five Poly Haven bookcases (wooden_bookshelf_worn, CC0) in a
  row against a dark wall, every shelf filled (wall.ts), oil lamps on a few shelves, warm light
  from above, and the books that do something set in at eye level.

  Nothing here sets React state per frame. LibraryApp owns a mutable `LibStore` (camera targets,
  hover, the open book) and the scene reads it in useFrame; the scene reports back through
  `events`. The open book:
    opening  out of the shelf, carried to the camera, turned to its cover, the cover opened
    reading  the leaves turn (store.open.step); the page you read is crisp canvas print
    closing  the same in reverse, back into its gap on the shelf
  A book is the owner's own hardcover (room-src/scripts/export_library_book.py) scaled per book.
*/

const SHELF_URL = "/models/library/shelf.glb";
const BOOK_URL = "/models/library/book.glb";
const LAMP_URL = "/models/library/lamp.glb";
/* the staged versions (?v=a, ?v=b) use the second set of assets (plan/reviews/library-assets-v2.md) */
const V2 = "/models/library/v2/";
const TEX = "/textures/library/";
export { stepInfo, type LibEvents, type LibStore, type OpenBook } from "./book3d";

export type SceneProps = {
  projects: BookSpec[];
  life: BookSpec[];
  faces: Faces;
  store: RefObject<LibStore>;
  events: LibEvents;
  onReady: () => void;
  onLayout: (books: { slug: string; x: number; y: number }[]) => void;
  live: boolean;
  /** /library?v=a or ?v=b: a staged version of the wall (absent: the full wall) */
  variant?: Variant;
  /** staged versions: the one-line title shown beside the book under the pointer or focus */
  titleRef?: RefObject<HTMLDivElement | null>;
};



/* ─── The room: the wall, the floor, the cases ─────────────────────── */
function plankTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 8; i++) {
    const k = 0.8 + ((i * 37) % 11) / 30;
    g.fillStyle = `rgb(${58 * k},${38 * k},${26 * k})`;
    g.fillRect(0, i * 64, 512, 64);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(0, i * 64, 512, 2);
    for (let j = 0; j < 40; j++) {
      g.fillStyle = `rgba(${j % 2 ? 90 : 20},${j % 2 ? 60 : 12},${j % 2 ? 40 : 8},0.08)`;
      g.fillRect(0, i * 64 + Math.random() * 64, 512, 1 + Math.random() * 2);
    }
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(((i * 211) % 512), i * 64, 2, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 4);
  t.rotation = Math.PI / 2;
  return t;
}

function useTiled(name: string, tile: number, w: number, h: number) {
  const maps = useLoader(THREE.TextureLoader, ["_color", "_normal", "_rough"].map((k) => TEX + name + k + ".webp"));
  return useMemo(() => {
    return maps.map((t, i) => {
      const c = t.clone();
      c.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(w / tile, h / tile);
      c.anisotropy = 4;
      c.needsUpdate = true;
      return c;
    });
  }, [maps, tile, w, h]);
}

/* staged: the cases alone against a dark wall (panelled for one case, plaster for the five), a parquet floor */
function StagedRoom({ cases, show, variant }: { cases: THREE.Object3D[]; show: number[]; variant: Variant }) {
  const wallW = CASE.count * CASE.pitch + 6;
  const wallT = useTiled(variant === "a" ? "wall-panel" : "wall-plaster", variant === "a" ? 1.4 : 2.0, wallW, 4);
  const floorT = useTiled("floor-parquet", 3.4, wallW, 4.6);
  const x0 = caseX(show[0]), x1 = caseX(show[show.length - 1]);
  const w = x1 - x0 + CASE.pitch;
  return (
    <group>
      {cases.map((c, i) => (
        <primitive key={i} object={c} />
      ))}
      {show.map((i) => (
        <mesh key={`b${i}`} position={[caseX(i), 1.03, -0.262]} receiveShadow>
          <planeGeometry args={[CASE.inner * 2 + 0.01, 1.98]} />
          <meshStandardMaterial color="#1a1d1a" roughness={0.95} />
        </mesh>
      ))}
      <mesh position={[(x0 + x1) / 2, CASE.height + 0.04, 0.02]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.08, 0.08, 0.64]} />
        <meshStandardMaterial color="#3a2a1e" roughness={0.7} />
      </mesh>
      <mesh position={[(x0 + x1) / 2, CASE.height + 0.1, 0.04]}>
        <boxGeometry args={[w + 0.14, 0.04, 0.68]} />
        <meshStandardMaterial color="#2c2018" roughness={0.7} />
      </mesh>
      <mesh position={[0, 2, -0.31]} receiveShadow>
        <planeGeometry args={[wallW, 4]} />
        <meshStandardMaterial map={wallT[0]} normalMap={wallT[1]} roughnessMap={wallT[2]} color={variant === "a" ? "#4a3a30" : "#3a3a44"} roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 2]} receiveShadow>
        <planeGeometry args={[wallW, 4.6]} />
        <meshStandardMaterial map={floorT[0]} normalMap={floorT[1]} roughnessMap={floorT[2]} roughness={1} color="#4a3c32" />
      </mesh>
    </group>
  );
}

const CASE_ALL = Array.from({ length: CASE.count }, (_, i) => i);

function Room({ cases: show, variant }: { cases: number[]; variant?: Variant }) {
  const shelf = useGltf(SHELF_URL);
  // one clone of the model per case (the geometry is shared; the clones keep the node transform
  // that undoes the mesh quantisation)
  const cases = useMemo(() => {
    let mat: THREE.MeshStandardMaterial | null = null;
    return show.map((i) => {
      const c = shelf.scene.clone(true);
      c.position.x = caseX(i);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (!mat) {
          mat = (m.material as THREE.MeshStandardMaterial).clone();
          // the worn grey timber, warmed toward an old walnut so it sits with the lamps
          mat.color = new THREE.Color(0.66, 0.5, 0.38);
          mat.envMapIntensity = 0.5;
        }
        m.material = mat;
        m.castShadow = true;
        m.receiveShadow = true;
      });
      return c;
    });
  }, [shelf, show]);
  const floor = useMemo(() => plankTexture(), []);
  const wallW = CASE.count * CASE.pitch + 6;
  if (variant) return <StagedRoom cases={cases} show={show} variant={variant} />;
  return (
    <group>
      {cases.map((c, i) => (
        <primitive key={i} object={c} />
      ))}
      {/* backboards: deep green-black, so the books stand out against them */}
      {Array.from({ length: CASE.count }, (_, i) => (
        <mesh key={`b${i}`} position={[caseX(i), 1.03, -0.262]} receiveShadow>
          <planeGeometry args={[CASE.inner * 2 + 0.01, 1.98]} />
          <meshStandardMaterial color="#1d211d" roughness={0.95} />
        </mesh>
      ))}
      {/* a cornice across the tops, and the wall above and around */}
      <mesh position={[0, CASE.height + 0.04, 0.02]} castShadow receiveShadow>
        <boxGeometry args={[CASE.count * CASE.pitch + 0.08, 0.08, 0.64]} />
        <meshStandardMaterial color="#3a2a1e" roughness={0.7} />
      </mesh>
      <mesh position={[0, CASE.height + 0.1, 0.04]}>
        <boxGeometry args={[CASE.count * CASE.pitch + 0.14, 0.04, 0.68]} />
        <meshStandardMaterial color="#2c2018" roughness={0.7} />
      </mesh>
      <mesh position={[0, 2, -0.31]} receiveShadow>
        <planeGeometry args={[wallW, 4]} />
        <meshStandardMaterial color="#16222f" roughness={0.96} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 2]} receiveShadow>
        <planeGeometry args={[wallW, 4.6]} />
        <meshStandardMaterial map={floor} roughness={0.62} color="#c8b6a4" />
      </mesh>
      {/* a long runner on the floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 1.05]} receiveShadow>
        <planeGeometry args={[CASE.count * CASE.pitch - 0.6, 0.9]} />
        <meshStandardMaterial color="#4a1f1c" roughness={0.98} />
      </mesh>
    </group>
  );
}

/* ─── The plain books: every one an instance ───────────────────────── */
/** Tint by the instance colour, except coloured texels (gilt, paper labels): those stay as painted. */
function tintKeep(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <color_fragment>",
      `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
        #ifdef USE_MAP
          float cMax = max(max(sampledDiffuseColor.r, sampledDiffuseColor.g), sampledDiffuseColor.b);
          float cMin = min(min(sampledDiffuseColor.r, sampledDiffuseColor.g), sampledDiffuseColor.b);
          float keep = smoothstep(0.05, 0.14, cMax - cMin);
          diffuseColor.rgb *= mix(vColor.rgb, vec3(1.0), keep);
        #else
          diffuseColor.rgb *= vColor.rgb;
        #endif
      #endif`,
    );
  };
  m.customProgramCacheKey = () => "tintKeep";
  return m;
}

function Fillers({ fillers, src }: { fillers: Filler[]; src: THREE.Object3D }) {
  const parts = useMemo(() => {
    // each primitive of book.glb with its place inside the book
    src.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
    const out: { geo: THREE.BufferGeometry; local: THREE.Matrix4; mat: string }[] = [];
    src.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      out.push({ geo: m.geometry, local: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), mat: (m.material as THREE.Material).name });
    });
    return out;
  }, [src]);
  const groups = useMemo(() => {
    const cover = tintKeep(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.84 }));
    const mapped = parts.every((p) => p.geo.getAttribute("uv"));
    const pages = new THREE.MeshStandardMaterial({ color: "#cdbf9f", roughness: 0.95 });
    return Array.from({ length: FILLER_VARIANTS }, (_, v) => ({
      list: fillers.filter((f) => f.variant === v),
      mats: { cover, pages, spine: mapped ? tintKeep(new THREE.MeshStandardMaterial({ map: tex(paintFillerSpine(v), 4), roughness: 0.8 })) : cover },
    }));
  }, [fillers, parts]);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  useEffect(() => {
    const M = new THREE.Matrix4();
    const W = new THREE.Matrix4();
    const col = new THREE.Color();
    groups.forEach((g, gi) => {
      parts.forEach((p, k) => {
        const im = refs.current[gi * parts.length + k];
        if (!im) return;
        g.list.forEach((f, i) => {
          bookMatrix(f, M);
          im.setMatrixAt(i, W.multiplyMatrices(M, p.local));
          if (p.mat !== "pages") {
            col.setRGB(f.color[0] / 255, f.color[1] / 255, f.color[2] / 255, THREE.SRGBColorSpace);
            im.setColorAt(i, col);
          }
        });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
      });
    });
  }, [parts, groups]);
  return (
    <>
      {groups.map((g, gi) =>
        parts.map((p, k) => (
          <instancedMesh
            key={`${gi}-${k}`}
            ref={(el) => {
              refs.current[gi * parts.length + k] = el;
            }}
            args={[p.geo, g.mats[p.mat as keyof typeof g.mats] ?? g.mats.cover, Math.max(1, g.list.length)]}
            count={g.list.length}
            castShadow
            receiveShadow
          />
        )),
      )}
    </>
  );
}

/* ─── Lamps and bookends ───────────────────────────────────────────── */
function Lamps({ props }: { props: Prop[] }) {
  const gltf = useGltf(LAMP_URL);
  const lamps = props.filter((p) => p.kind === "lamp");
  const proto = useMemo(() => {
    const s = gltf.scene.clone(true);
    s.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      if (m.name.includes("flame")) {
        mat.emissive = new THREE.Color("#ffb060");
        mat.emissiveIntensity = 6;
        mat.toneMapped = false;
      } else if (m.name.includes("glass")) {
        mat.transparent = true;
        mat.opacity = 0.3;
        mat.depthWrite = false;
        mat.roughness = 0.08;
        mat.emissive = new THREE.Color("#ff9a48");
        mat.emissiveIntensity = 0.08;
      } else m.castShadow = true;
      m.material = mat;
    });
    return s;
  }, [gltf]);
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    lights.current.forEach((L, i) => {
      if (L) L.intensity = 0.95 + 0.06 * Math.sin(t * 7.3 + i) + 0.035 * Math.sin(t * 13.1 + i * 2);
    });
  });
  return (
    <>
      {lamps.map((p, i) => (
        <group key={i} position={[p.x, p.y, p.z]} scale={0.4}>
          <primitive object={i === 0 ? proto : proto.clone(true)} />
          {i < 4 && (
            <pointLight
              ref={(el) => {
                lights.current[i] = el;
              }}
              position={[0, 0.5, 0.05]}
              color="#ffa055"
              intensity={0.95}
              distance={1.7}
              decay={1.4}
            />
          )}
        </group>
      ))}
    </>
  );
}

function Bookends({ props }: { props: Prop[] }) {
  const ends = props.filter((p) => p.kind === "bookend");
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#2b2d30", metalness: 0.75, roughness: 0.38 }), []);
  return (
    <>
      {ends.map((p, i) => (
        <group key={i} position={[p.x, p.y, p.z]}>
          <mesh material={mat} position={[0, 0.08, 0]} castShadow>
            <boxGeometry args={[0.0018, 0.16, 0.12]} />
          </mesh>
          <mesh material={mat} position={[p.dir * 0.045, 0.001, 0]} castShadow>
            <boxGeometry args={[0.09, 0.002, 0.12]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/* ─── Staged: the v2 bronze bookends, picture light, sconces, bust ───── */
function BronzeBookends({ props }: { props: Prop[] }) {
  const gltf = useGltf(V2 + "bookend.glb");
  const ends = props.filter((p) => p.kind === "bookend");
  const items = useMemo(
    () =>
      ends.map((p) => {
        const o = gltf.scene.clone(true);
        o.traverse((m) => {
          if ((m as THREE.Mesh).isMesh) m.castShadow = m.receiveShadow = true;
        });
        // the books lean on its +X face; the one at the right-hand end is the mirror
        o.position.set(p.x, p.y, p.z + 0.06);
        if (p.dir === 1) o.scale.x = -1;
        return o;
      }),
    [gltf, ends],
  );
  return (
    <>
      {items.map((o, i) => (
        <primitive key={i} object={o} />
      ))}
    </>
  );
}

function SetDressing({ items }: { items: Dressing[] }) {
  const light = useGltf(V2 + "picture_light.glb");
  const sconce = useGltf(V2 + "wall_sconce.glb");
  const bust = useGltf(V2 + "marble_bust.glb");
  const objs = useMemo(
    () =>
      items.map((d) => {
        const src = d.kind === "pictureLight" ? light : d.kind === "sconce" ? sconce : bust;
        const o = src.scene.clone(true);
        o.traverse((m) => {
          const mesh = m as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = d.kind !== "pictureLight";
          mesh.receiveShadow = true;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (/bulb|shade_inner/.test(mat.name)) {
            const lit = mat.clone();
            lit.emissive = new THREE.Color("#ffd29a");
            lit.emissiveIntensity = mat.name.includes("bulb") ? 3 : 0.35;
            lit.toneMapped = mat.name.includes("bulb") ? false : true;
            mesh.material = lit;
          }
        });
        o.position.set(d.x, d.y, d.z);
        o.scale.setScalar(d.s);
        if (d.kind === "bust") o.rotation.y = -0.45;
        return { d, o };
      }),
    [items, light, sconce, bust],
  );
  return (
    <>
      {objs.map(({ d, o }, i) => (
        <group key={i}>
          <primitive object={o} />
          {d.kind === "sconce" && <pointLight position={[d.x, d.y + 0.1, d.z + 0.2]} color="#ffb870" intensity={0.18} distance={0.9} decay={1.8} />}
        </group>
      ))}
    </>
  );
}


/* ─── Camera ───────────────────────────────────────────────────────── */
function advanceCam(s: LibStore, dt: number) {
  const c = s.cam;
  const k = s.reduced ? 60 : 5;
  c.x = THREE.MathUtils.damp(c.x, c.tx, k, dt);
  c.y = THREE.MathUtils.damp(c.y, c.ty, k, dt);
  c.dist = THREE.MathUtils.damp(c.dist, c.tdist, k, dt);
  return c;
}

/** Staged: keep the view on the cases (nothing past their outer posts). */
function holdCam(s: LibStore, aspect: number) {
  const B = s.bounds;
  if (!B) return;
  const cam = s.cam;
  cam.tdist = Math.min(B.d1, Math.max(B.d0, cam.tdist));
  const half = (cam.tdist + 0.03) * Math.tan((20 * Math.PI) / 180) * aspect;
  cam.tx = B.x1 - B.x0 < half * 2 ? (B.x0 + B.x1) / 2 : Math.min(B.x1 - half, Math.max(B.x0 + half, cam.tx));
  cam.ty = Math.min(B.y1, Math.max(B.y0, cam.ty));
}

function Rig({ store }: { store: RefObject<LibStore> }) {
  const look = useRef(new THREE.Vector3());
  useFrame(({ camera, size }, dt) => {
    const s = store.current;
    if (!s) return;
    holdCam(s, size.width / Math.max(1, size.height));
    const c = advanceCam(s, dt);
    camera.position.set(c.x, c.y, CASE.front + c.dist);
    look.current.set(c.x, c.y - 0.1 - c.dist * 0.04, 0);
    camera.lookAt(look.current);
  });
  return null;
}

/* the key light rides along with the view, so the shelves in front of you always get the shadows */
function Lights({ store }: { store: RefObject<LibStore> }) {
  const key = useRef<THREE.SpotLight>(null);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const L = key.current;
    if (L) get().scene.add(L.target);
    return () => {
      if (L) L.target.removeFromParent();
    };
  }, [get]);
  useFrame(() => {
    const L = key.current;
    const s = store.current;
    if (!L || !s) return;
    L.position.set(s.cam.x - 0.45, 2.7, 2.0);
    L.target.position.set(s.cam.x + 0.08, 1.0, 0);
  });
  return (
    <>
      <hemisphereLight args={["#3a4a68", "#2a1a10", 0.42]} />
      <spotLight
        ref={key}
        angle={0.7}
        penumbra={1}
        intensity={4.2}
        decay={1.1}
        distance={7}
        color="#ffc38a"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-radius={4}
        shadow-bias={-0.0004}
        shadow-normalBias={0.012}
      />
      {/* picture lights over every case */}
      {Array.from({ length: CASE.count }, (_, i) => (
        <PictureLight key={i} x={caseX(i)} />
      ))}
      <directionalLight position={[2, 2, 3]} intensity={0.12} color="#6f8fc0" />
    </>
  );
}

function PictureLight({ x }: { x: number }) {
  const ref = useRef<THREE.SpotLight>(null);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const L = ref.current;
    if (!L) return;
    L.target.position.set(x, 0.9, 0);
    get().scene.add(L.target);
    return () => {
      L.target.removeFromParent();
    };
  }, [get, x]);
  return <spotLight ref={ref} position={[x, 2.5, 0.9]} angle={0.8} penumbra={1} intensity={2.6} decay={1.2} distance={3.4} color="#ffbe80" />;
}

/* staged: one warm pool per run of real books, everything else left to fall off into the night */
function StagedLights({ pools, variant, store }: { pools: Pool[]; variant: Variant; store: RefObject<LibStore> }) {
  const key = useRef<THREE.SpotLight>(null);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const L = key.current;
    if (L) get().scene.add(L.target);
    return () => {
      if (L) L.target.removeFromParent();
    };
  }, [get]);
  useFrame(() => {
    const L = key.current;
    const s = store.current;
    if (!L || !s) return;
    L.position.set(s.cam.x - 0.3, 2.9, 2.2);
    L.target.position.set(s.cam.x, 0.9, 0);
  });
  return (
    <>
      <hemisphereLight args={["#2c3a56", "#1a1008", variant === "a" ? 0.1 : 0.16]} />
      {/* a low general light so the bare wood is there, just */}
      <spotLight ref={key} angle={0.9} penumbra={1} intensity={variant === "a" ? 0.25 : 0.7} decay={1.1} distance={7} color="#ffc38a" />
      {pools.map((p, i) => (
        <PoolLight key={i} pool={p} wide={variant === "a"} />
      ))}
      <directionalLight position={[2, 2, 3]} intensity={0.05} color="#6f8fc0" />
    </>
  );
}

function PoolLight({ pool, wide }: { pool: Pool; wide: boolean }) {
  const ref = useRef<THREE.SpotLight>(null);
  const get = useThree((s) => s.get);
  // from above and in front, like a picture light on a long arm; the cone just covers the run
  const pos: [number, number, number] = [pool.x, pool.y + 1.3, 1.5];
  const dist = Math.hypot(1.3, 1.5);
  const angle = Math.atan((pool.w / 2) / dist) * (wide ? 1.12 : 1.2);
  useEffect(() => {
    const L = ref.current;
    if (!L) return;
    L.target.position.set(pool.x, pool.y, 0);
    get().scene.add(L.target);
    return () => {
      L.target.removeFromParent();
    };
  }, [get, pool]);
  return (
    <>
      {pool.from && <FixtureLight from={pool.from} to={[pool.x, pool.y - 0.1, 0.1]} />}
      <spotLight
        ref={ref}
        position={pos}
        angle={angle}
        penumbra={0.6}
        intensity={wide ? 8 : 6}
        decay={1.1}
        distance={5}
        color="#ffc68e"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-radius={3}
        shadow-bias={-0.0004}
        shadow-normalBias={0.012}
      />
    </>
  );
}

/** The fixture's own throw (the brass picture light): a soft wash down over the shelf tops. */
function FixtureLight({ from, to }: { from: [number, number, number]; to: [number, number, number] }) {
  const ref = useRef<THREE.SpotLight>(null);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const L = ref.current;
    if (!L) return;
    L.target.position.set(...to);
    get().scene.add(L.target);
    return () => {
      L.target.removeFromParent();
    };
  }, [get, to]);
  return <spotLight ref={ref} position={from} angle={0.75} penumbra={1} intensity={3} decay={1.2} distance={3} color="#ffd6a0" />;
}

/** Brass plates on the shelf edges, the run's name engraved in the display face. */
function paintPlate(text: string, f: Faces) {
  const H = 112;
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `500 ${H * 0.56}px ${f.display}`;
  const W = Math.ceil(probe.measureText(text).width + H * 1.1);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#c9a468");
  grad.addColorStop(0.5, "#a88350");
  grad.addColorStop(1, "#7d5e36");
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "rgba(60,40,18,0.7)";
  g.lineWidth = 3;
  g.strokeRect(5, 5, W - 10, H - 10);
  g.font = probe.font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  // engraved: a pale lip under a dark cut
  g.fillStyle = "rgba(255,236,196,0.45)";
  g.fillText(text, W / 2, H / 2 + 3);
  g.fillStyle = "#2e1f0e";
  g.fillText(text, W / 2, H / 2 + 1);
  return c;
}

function Plates({ plates, faces }: { plates: Plate[]; faces: Faces }) {
  const items = useMemo(
    () =>
      plates.map((p) => {
        const c = paintPlate(p.text, faces);
        const h = 0.036;
        const map = tex(c, 8, true);
        return { p, w: (h * c.width) / c.height, h, mat: new THREE.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.35 }) };
      }),
    [plates, faces],
  );
  useEffect(() => () => items.forEach((i) => (i.mat.map?.dispose(), i.mat.dispose())), [items]);
  return (
    <>
      {items.map(({ p, w, h, mat }, i) => (
        <mesh key={i} position={[p.x, p.y, p.z]} material={mat}>
          <planeGeometry args={[w, h]} />
        </mesh>
      ))}
    </>
  );
}

/** Staged: the title of the book under the pointer (or keyboard focus), one line beside its head. */
function HoverTitle({ books, store, titleRef }: { books: Shelved[]; store: RefObject<LibStore>; titleRef: RefObject<HTMLDivElement | null> }) {
  const st = useRef({ slug: null as string | null, w: 0, v: new THREE.Vector3() });
  useFrame(({ camera, size }) => {
    const el = titleRef.current;
    const s = store.current;
    if (!el || !s) return;
    const slug = s.open || s.tug ? null : s.hover ?? s.focus;
    const S = st.current;
    if (slug !== S.slug) {
      S.slug = slug;
      const b = slug ? books.find((q) => q.spec.slug === slug) : null;
      if (b) {
        el.textContent = b.spec.title;
        S.w = el.offsetWidth;
        el.dataset.on = "";
      } else delete el.dataset.on;
    }
    const b = S.slug ? books.find((q) => q.spec.slug === S.slug) : null;
    if (!b) return;
    // the head of the book, slid out
    let x = b.x, top = b.y + b.h;
    if (b.flat) {
      x = b.x + b.h / 2;
      top = b.y + b.t;
    } else if (b.lean) x = b.x - b.h * Math.sin(b.lean) + b.t / 2;
    S.v.set(x, top + 0.006, b.z + b.d / 2 + 0.06).project(camera);
    const px = ((S.v.x + 1) / 2) * size.width;
    const py = ((1 - S.v.y) / 2) * size.height;
    const half = S.w / 2;
    const cx = Math.min(size.width - 12 - half, Math.max(12 + half, px));
    el.style.transform = `translate(${cx - half}px, ${py - el.offsetHeight - 6}px)`;
  });
  return null;
}

/** Staged: the interior HDRI, very low, so the brass and bronze have something to catch. */
function EnvHdr({ variant }: { variant: Variant }) {
  const hdr = useLoader(HDRLoader, TEX + "wooden_lounge_1k.hdr");
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, scene } = get();
    const pm = new THREE.PMREMGenerator(gl);
    const rt = pm.fromEquirectangular(hdr);
    scene.environment = rt.texture;
    scene.environmentIntensity = variant === "a" ? 0.06 : 0.09;
    scene.fog = variant === "a" ? new THREE.Fog("#0b1a2e", 2.4, 6) : new THREE.Fog("#0b1a2e", 4.2, 9.5);
    return () => {
      scene.environment = null;
      scene.fog = null;
      rt.dispose();
      pm.dispose();
    };
  }, [get, hdr, variant]);
  return null;
}

function Env({ variant }: { variant?: Variant }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, scene } = get();
    const pm = new THREE.PMREMGenerator(gl);
    const rt = pm.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = variant ? 0.04 : 0.08;
    scene.fog = variant === "a" ? new THREE.Fog("#0b1a2e", 2.4, 6) : new THREE.Fog("#0b1a2e", 4.2, 9.5);
    return () => {
      scene.environment = null;
      scene.fog = null;
      rt.dispose();
      pm.dispose();
    };
  }, [get, variant]);
  return null;
}

function Wall({ projects, life, faces, store, events, onReady, onLayout, variant, titleRef }: Omit<SceneProps, "live">) {
  const bookGltf = useGltf(BOOK_URL);
  // the v2 book ships without UVs, so it cannot carry a printed spine or cover: the real books stay
  // on book.glb, and the v2 book stands in for the plain ones (staged versions only)
  const plainGltf = useGltf(variant ? V2 + "book.glb" : BOOK_URL);
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const wall = useMemo(() => (variant ? buildStaged(variant, projects, life) : buildWall(projects, life)), [variant, projects, life]);
  const staged = variant ? (wall as Staged) : null;
  const src = bookGltf.scene;
  const reading = useRef<THREE.PointLight>(null);
  const fwd = useRef(new THREE.Vector3());
  // a warm reading light comes up over the open book (timed with Book's open sequence)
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
    L.position.copy(camera.position).addScaledVector(fwd.current, 0.25);
    L.position.y += 0.25;
    L.intensity = 1.1 * k;
  });
  useEffect(() => {
    onLayout(wall.books.map((b) => ({ slug: b.spec.slug, x: b.x, y: b.y + b.h / 2 })));
  }, [wall, onLayout]);
  useEffect(() => {
    // upload every map and compile every program before the canvas shows
    const { scene, camera } = get();
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.map) gl.initTexture(m.map);
    });
    gl.compile(scene, camera);
    let id = requestAnimationFrame(() => (id = requestAnimationFrame(onReady)));
    return () => cancelAnimationFrame(id);
  }, [onReady, gl, get]);
  return (
    <>
      <pointLight ref={reading} color="#ffe2bf" intensity={0} distance={1.6} decay={1.2} />
      <Room cases={staged ? staged.cases : CASE_ALL} variant={variant} />
      {staged && <Plates plates={staged.plates} faces={faces} />}
      {staged && titleRef && <HoverTitle books={wall.books} store={store} titleRef={titleRef} />}
      <Fillers fillers={wall.fillers} src={plainGltf.scene} />
      {staged ? (
        <>
          <BronzeBookends props={wall.props} />
          <SetDressing items={staged.dressing} />
        </>
      ) : (
        <>
          <Lamps props={wall.props} />
          <Bookends props={wall.props} />
        </>
      )}
      {wall.books.map((p, i) => (
        <Book key={p.spec.slug} placed={p} index={i} src={src} faces={faces} store={store} events={events} aniso={aniso} front={CASE.front} />
      ))}
    </>
  );
}

export default function LibraryScene(props: SceneProps) {
  const { live, store, events, variant } = props;
  const staged = useMemo(() => (variant ? buildStaged(variant, props.projects, props.life) : null), [variant, props.projects, props.life]);
  return (
    <Canvas
      frameloop={live ? "always" : "never"}
      dpr={[1, 1.6]}
      shadows={{ type: THREE.PCFShadowMap }}
      camera={{ fov: 40, near: 0.03, far: 30, position: [0, 1.3, 2.4] }}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.12;
        scene.background = new THREE.Color("#0b1a2e");
      }}
      onPointerMissed={() => {
        const s = store.current;
        if (s?.open?.phase === "reading") events.close();
        else events.hover(null);
      }}
    >
      <Suspense fallback={null}>
        {variant ? <EnvHdr variant={variant} /> : <Env />}
        {staged && variant ? <StagedLights pools={staged.pools} variant={variant} store={store} /> : <Lights store={store} />}
        <Rig store={store} />
        <Wall {...props} />
      </Suspense>
    </Canvas>
  );
}
