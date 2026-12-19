"use client";

import { useFrame, useLoader, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { paintCover, paintPages, paintSpine, type Faces } from "./paint";
import type { Page } from "./pages";
import type { Shelved } from "./wall";

/*
  One of the owner's books in three.js, shared by the library views (Scene.tsx, the old wall;
  VoidScene.tsx, the shelf in the dark). Nothing here sets React state per frame: the view owns a
  mutable store (hover, focus, the open book) that the book reads in useFrame. The open book:
    opening  out of the shelf, carried to the camera, turned to its cover, the cover opened
    reading  the leaves turn (store.open.step); the page you read is crisp canvas print
    closing  the same in reverse, back into its gap on the shelf
  A book is the owner's own hardcover (room-src/scripts/export_library_book.py) scaled per book.
*/

export const BASE = { t: 0.044, h: 0.245, d: 0.168 };
/* the export's page block and hinge (book.glb, glTF axes, unscaled) */
export const PAGE = { x: 0.0188, z0: 0.0773, w: 0.158, y0: 0.003, h: 0.239 };
const X_AXIS = new THREE.Vector3(1, 0, 0);
const COVER_X = 0.022 + 0.0028; // the open front board's inside face

export type OpenBook = {
  slug: string;
  phase: "opening" | "reading" | "closing";
  t0: number;
  /** narrow screens read one page at a time: step = page index; wide: step = spread */
  step: number;
  pages: Page[] | null;
};

/** What a book reads from its view's store. */
export type BookStore = {
  hover: string | null;
  focus: string | null;
  /** a book given a quick tug before its easter egg plays */
  tug: { slug: string; t0: number } | null;
  open: OpenBook | null;
  narrow: boolean;
  reduced: boolean;
};

export type LibStore = BookStore & {
  cam: { x: number; y: number; dist: number; tx: number; ty: number; tdist: number };
  /** staged versions only: the camera is held inside these (x: what may be seen; y, d: the camera) */
  bounds?: { x0: number; x1: number; y0: number; y1: number; d0: number; d1: number };
};

export type LibEvents = {
  hover: (slug: string | null) => void;
  activate: (slug: string) => void;
  /** a click on the open book: +1 next, -1 previous */
  turn: (dir: 1 | -1) => void;
  close: () => void;
  closed: () => void;
};

/** Leaves of an open book, and the step limits (shared with LibraryApp). */
export function stepInfo(pages: number, narrow: boolean) {
  const leaves = Math.ceil(pages / 2);
  return { leaves, max: narrow ? Math.max(0, pages - 1) : leaves };
}
export function spreadOf(step: number, narrow: boolean) {
  return narrow ? { turned: Math.ceil(step / 2), side: step % 2 === 1 ? -1 : 1 } : { turned: step, side: 0 };
}

export function useGltf(url: string) {
  return useLoader(GLTFLoader, url, (l) => {
    (l as GLTFLoader).setMeshoptDecoder(MeshoptDecoder);
  });
}

export const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
export const ease = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeIO = (x: number) => {
  x = clamp01(x);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

export function tex(c: HTMLCanvasElement, aniso: number, flipY = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = flipY;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** Book-local matrix of a standing, leaning or flat book (the root of book.glb inside it). */
export function bookMatrix(p: { x: number; y: number; z: number; t: number; h: number; d: number; lean: number; flat: boolean; yaw: number }, out: THREE.Matrix4) {
  const m = new THREE.Matrix4();
  const S = new THREE.Matrix4().makeScale(p.t / BASE.t, p.h / BASE.h, p.d / BASE.d);
  if (p.flat) {
    // on its side, spine still to the room: x is the tail end, y the shelf (or the book below)
    m.makeTranslation(p.x, p.y + p.t / 2, p.z)
      .multiply(new THREE.Matrix4().makeRotationY(p.yaw))
      .multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
  } else if (p.lean) {
    m.makeTranslation(p.x, p.y, p.z)
      .multiply(new THREE.Matrix4().makeRotationZ(p.lean))
      .multiply(new THREE.Matrix4().makeTranslation(p.t / 2, 0, 0));
  } else {
    m.makeTranslation(p.x, p.y, p.z);
  }
  return out.copy(m.multiply(S));
}

/* ─── One book that does something ────────────────────────────────── */
type Leaf = { pivot: THREE.Group; geo: THREE.BufferGeometry; back: THREE.BufferGeometry; angle: number; mats: THREE.Material[] };
const SEG = 20;

function makeLeafGeometry() {
  const n = (SEG + 1) * 2;
  const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  const uvF = new Float32Array(n * 2), uvB = new Float32Array(n * 2);
  const idx: number[] = [];
  for (let j = 0; j <= SEG; j++) {
    const u = j / SEG;
    for (let k = 0; k < 2; k++) {
      const i = j * 2 + k;
      uvF[i * 2] = u;
      uvF[i * 2 + 1] = k;
      uvB[i * 2] = 1 - u;
      uvB[i * 2 + 1] = k;
    }
    if (j < SEG) {
      const b0 = j * 2, t0 = j * 2 + 1, b1 = j * 2 + 2, t1 = j * 2 + 3;
      idx.push(b0, b1, t0, t0, b1, t1);
    }
  }
  const front = new THREE.BufferGeometry();
  front.setAttribute("position", pos);
  front.setAttribute("uv", new THREE.BufferAttribute(uvF, 2));
  front.setIndex(idx);
  const back = new THREE.BufferGeometry();
  back.setAttribute("position", pos);
  back.setAttribute("uv", new THREE.BufferAttribute(uvB, 2));
  back.setIndex(idx);
  return { front, back };
}

/** Bend a leaf: angle 0 lies on the page block, PI on the open cover; the outer edge lags. */
function bendLeaf(geo: THREE.BufferGeometry, back: THREE.BufferGeometry, angle: number, dir: number) {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const ds = PAGE.w / SEG;
  const bend = -0.55 * Math.sin(angle) * dir;
  let x = 0, z = 0;
  for (let j = 0; j <= SEG; j++) {
    const s = j / SEG;
    pos.setXYZ(j * 2, x, 0, z);
    pos.setXYZ(j * 2 + 1, x, PAGE.h, z);
    const phi = angle + bend * Math.pow(s, 1.5);
    x += Math.sin(phi) * ds;
    z -= Math.cos(phi) * ds;
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  back.setAttribute("normal", geo.getAttribute("normal"));
  geo.computeBoundingSphere();
}

export function Book({
  placed, index, src, faces, store, events, aniso, front, spineRes, spineLines, sharpSpine, pullOut = 0.065, read,
}: {
  placed: Shelved; index: number; src: THREE.Object3D; faces: Faces;
  store: RefObject<BookStore>; events: Pick<LibEvents, "hover" | "activate" | "turn" | "closed">; aniso: number;
  /** z of the shelf's front edge: an opening book is drawn out past it first */
  front: number;
  /** spine map width in px (default 160), and the most lines a spine title may take (default 2) */
  spineRes?: number;
  spineLines?: number;
  /** sample the spine print a little sharper than the mipmaps would (small spines on screen) */
  sharpSpine?: boolean;
  /** how far a hovered book slides out (m, default 0.065) */
  pullOut?: number;
  /** the open book: `fit` > 1 sets it further off (smaller), `lift` raises it (fraction of its height) */
  read?: { fit: number; lift: number };
}) {
  const { spec } = placed;
  const mats = useMemo(() => {
    const spine = new THREE.MeshStandardMaterial({ map: tex(paintSpine(spec, faces, index, spineRes, spineLines), aniso), roughness: 0.74, emissive: "#ffcf9a", emissiveIntensity: 0 });
    spine.emissiveMap = spine.map;
    if (sharpSpine) {
      // a negative LOD bias: the title stays crisp where the spine is drawn smaller than its map
      spine.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          "#include <map_fragment>",
          THREE.ShaderChunk.map_fragment.replace("texture2D( map, vMapUv )", "texture( map, vMapUv, -0.75 )"),
        );
      };
      spine.customProgramCacheKey = () => "sharpSpine";
    }
    const c = spec.cloth;
    const cover = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace), roughness: 0.82 });
    const pages = new THREE.MeshStandardMaterial({ color: "#d4c6a8", roughness: 0.94 });
    // the v2 book's headbands: a dark red and cream stitch at head and tail
    const headband = new THREE.MeshStandardMaterial({ color: "#7a2e24", roughness: 0.7 });
    return { spine, cover, pages, headband };
  }, [spec, faces, index, aniso, spineRes, spineLines, sharpSpine]);
  const book = useMemo(() => {
    const root = src.clone(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const name = (m.material as THREE.Material).name as keyof typeof mats;
      m.material = mats[name] ?? mats.cover;
    });
    return { root, hinge: root.getObjectByName("book_cover") ?? null };
  }, [src, mats]);
  useEffect(() => () => {
    for (const m of Object.values(mats)) {
      m.map?.dispose();
      m.dispose();
    }
  }, [mats]);

  const outer = useRef<THREE.Group>(null);
  const leavesRef = useRef<THREE.Group>(null);
  const st = useRef({
    pull: 0,
    hinge: null as THREE.Object3D | null,
    leaves: [] as Leaf[],
    pagesFor: null as Page[] | null,
    painted: false,
    v: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    q2: new THREE.Quaternion(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    readPos: new THREE.Vector3(),
    readQuat: new THREE.Quaternion(),
    off: 0,
    home: new THREE.Matrix4(),
  });
  useEffect(() => {
    st.current.hinge = book.hinge;
    bookMatrix({ ...placed, x: placed.x, y: placed.y, z: placed.z }, st.current.home);
  }, [book, placed]);

  const sx = spec.t / BASE.t, sy = spec.h / BASE.h, sz = spec.d / BASE.d;

  useFrame(({ camera, size }, dt) => {
    const g = outer.current;
    const S = st.current;
    const s = store.current;
    if (!g || !s) return;
    const open = s.open?.slug === spec.slug ? s.open : null;
    const fast = s.reduced ? 1e3 : 1;

    // the shelf pose: home, slid out by hover / focus / a tug
    const tug = s.tug?.slug === spec.slug ? Math.sin(clamp01((performance.now() - s.tug.t0) / 600) * Math.PI) : 0;
    const want = s.hover === spec.slug || s.focus === spec.slug ? 1 : 0;
    S.pull = THREE.MathUtils.damp(S.pull, want, s.reduced ? 60 : 12, dt);
    const pull = S.pull * pullOut + tug * 0.09;
    const homePos = S.v.setFromMatrixPosition(S.home);
    const homeQuat = S.q.setFromRotationMatrix(new THREE.Matrix4().extractRotation(S.home));
    if (!open) {
      // slid out and tipped forward a little at the head, the way you take a book down
      g.position.set(homePos.x, homePos.y + S.pull * 0.008, homePos.z + pull);
      g.quaternion.copy(S.q2.setFromAxisAngle(X_AXIS, S.pull * 0.11 + tug * 0.12)).multiply(homeQuat);
      mats.spine.emissiveIntensity = S.pull * 0.22;
      if (S.hinge) S.hinge.rotation.y = 0;
      if (leavesRef.current) leavesRef.current.visible = false;
      if (S.painted && !s.open) unpaint();
      return;
    }

    // first frame of opening: print the cover and the last page; leaves when pages arrive
    if (!S.painted) {
      S.painted = true;
      mats.cover.map = tex(paintCover(spec, faces, index), aniso);
      mats.cover.color.set("#ffffff");
      mats.cover.needsUpdate = true;
      mats.pages.map = tex(paintPages(spec, index), aniso);
      mats.pages.color.set("#ffffff");
      mats.pages.needsUpdate = true;
    }
    if (open.pages && S.pagesFor !== open.pages) buildLeaves(open.pages);

    // where the open book is read: in front of the camera, the spread centred
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    const tanH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const pw = PAGE.w * sz, ph = spec.h;
    const narrow = s.narrow;
    const dist =
      (read?.fit ?? 1) *
      (narrow
        ? Math.max((ph * 1.1) / (2 * tanH), (pw * 1.08) / (2 * tanH * aspect))
        : Math.max((ph * 1.16) / (2 * tanH), (pw * 2.2) / (2 * tanH * aspect)));
    const { turned, side } = spreadOf(open.step, narrow);
    S.off = THREE.MathUtils.damp(S.off, narrow ? -side * pw * 0.5 : 0, s.reduced ? 60 : 7, dt);
    cam.getWorldDirection(S.fwd);
    S.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    S.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    S.readQuat.copy(cam.quaternion).multiply(S.q2.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
    S.readPos
      .copy(cam.position)
      .addScaledVector(S.fwd, dist + spec.t * 0.5)
      .addScaledVector(S.up, -ph / 2 + (read?.lift ?? 0) * ph)
      .addScaledVector(S.right, PAGE.z0 * sz + S.off);

    const t = ((performance.now() - open.t0) / 1000) * fast;
    let a: number, b: number, c: number;
    if (open.phase === "opening") {
      a = ease(span(t, 0, 0.36));
      b = easeIO(span(t, 0.22, 0.9));
      c = easeIO(span(t, 0.72, 1.3));
      if (t >= 1.3) open.phase = "reading";
    } else if (open.phase === "reading") {
      a = b = c = 1;
    } else {
      c = 1 - easeIO(span(t, 0.18, 0.62));
      b = 1 - easeIO(span(t, 0.45, 1.05));
      a = 1 - ease(span(t, 0.95, 1.3));
      if (t >= 1.3) {
        events.closed();
        return;
      }
    }
    // out of the shelf (along the spine), then to the reader
    const out = S.v.clone();
    out.z = front + spec.d / 2 + 0.05;
    out.y += 0.01;
    const p = homePos.clone().lerp(out, a).lerp(S.readPos, b);
    g.position.copy(p);
    g.quaternion.copy(homeQuat).slerp(S.readQuat, b);
    if (S.hinge) S.hinge.rotation.y = -Math.PI * c;

    // the leaves
    const L = S.leaves;
    if (leavesRef.current) leavesRef.current.visible = c > 0.02 && L.length > 0;
    L.forEach((leaf, i) => {
      const target = open.phase === "closing" ? 0 : i < turned ? Math.PI : 0;
      const before = leaf.angle;
      leaf.angle = THREE.MathUtils.damp(leaf.angle, target, s.reduced ? 80 : open.phase === "closing" ? 14 : 6.5, dt);
      if (Math.abs(target - leaf.angle) < 0.0005) leaf.angle = target;
      const dir = Math.sign(leaf.angle - before) || 1;
      // lift a turning leaf over the stack onto the open cover
      const k = leaf.angle / Math.PI;
      const stackR = PAGE.x + 0.0007 * (L.length - i);
      const stackL = COVER_X + 0.0006 + 0.0007 * i;
      leaf.pivot.position.set(stackR + (stackL - stackR) * k + Math.sin(leaf.angle) * 0.004, PAGE.y0, PAGE.z0);
      if (Math.abs(leaf.angle - before) > 1e-5 || leaf.geo.userData.bent !== true) {
        bendLeaf(leaf.geo, leaf.back, leaf.angle, dir);
        leaf.geo.userData.bent = true;
      }
    });
  });

  function buildLeaves(pages: Page[]) {
    const S = st.current;
    const host = leavesRef.current;
    if (!host) return;
    clearLeaves();
    S.pagesFor = pages;
    for (let i = 0; i < pages.length; i += 2) {
      const { front, back } = makeLeafGeometry();
      const fm = new THREE.MeshStandardMaterial({ map: tex(pages[i].canvas, aniso, true), roughness: 0.93, side: THREE.FrontSide });
      const bm = new THREE.MeshStandardMaterial({ map: tex(pages[i + 1].canvas, aniso, true), roughness: 0.93, side: THREE.BackSide });
      const pivot = new THREE.Group();
      const mf = new THREE.Mesh(front, fm);
      const mb = new THREE.Mesh(back, bm);
      mf.castShadow = mb.castShadow = false;
      mf.receiveShadow = mb.receiveShadow = true;
      pivot.add(mf, mb);
      host.add(pivot);
      const leaf = { pivot, geo: front, back, angle: 0, mats: [fm, bm] };
      bendLeaf(front, back, 0, 1);
      S.leaves.push(leaf);
    }
  }
  function clearLeaves() {
    const S = st.current;
    for (const l of S.leaves) {
      l.pivot.removeFromParent();
      l.geo.dispose();
      l.back.dispose();
      for (const m of l.mats) {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      }
    }
    S.leaves = [];
    S.pagesFor = null;
  }
  function unpaint() {
    const S = st.current;
    S.painted = false;
    clearLeaves();
    for (const m of [mats.cover, mats.pages]) {
      m.map?.dispose();
      m.map = null;
      m.needsUpdate = true;
    }
    const c = spec.cloth;
    mats.cover.color.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
    mats.pages.color.set("#d4c6a8");
  }

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return;
    const s = store.current;
    if (!s) return;
    if (s.open) {
      if (s.open.slug !== spec.slug || s.open.phase !== "reading") return;
      // which page was clicked: the right one turns on, the left one back
      const local = outer.current!.worldToLocal(e.point.clone());
      events.turn(local.z < PAGE.z0 * sz ? 1 : -1);
      return;
    }
    events.activate(spec.slug);
  };

  return (
    <group
      ref={outer}
      onPointerOver={(e) => {
        e.stopPropagation();
        if (!store.current?.open) events.hover(spec.slug);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        if (store.current?.hover === spec.slug) events.hover(null);
      }}
      onClick={onClick}
    >
      <group scale={[sx, sy, sz]}>
        <primitive object={book.root} />
        <group ref={leavesRef} visible={false} />
      </group>
    </group>
  );
}
