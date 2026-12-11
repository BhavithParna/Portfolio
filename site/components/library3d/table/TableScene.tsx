"use client";

import { Canvas, useFrame, useLoader, useThree, type ThreeEvent } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Faces } from "../paint";
import type { Page } from "../pages";
import { banks, cloudPhoto, makeBank, makeHaze, makeMoon, makeSky, NIGHT, PHOTO } from "./clouds";
import { clothOf, paintBookAtlas } from "./cover";
import { pathSlope, pathX, type Layout, type Placed } from "./layout";
import { FOV, readDist, spreadOf } from "./reading";

/*
  The library above the clouds (version c of /library).

  The books hang in the night over an endless sea of cloud, the sky and clouds of the hero
  photograph (clouds.ts). The visitor glides along a path past them: the next three or four are
  near and large, the rest go on into the distance, smaller, softer, into the haze. The light is
  the moon's, soft and cool from above, with a warm bounce up from the clouds below; the books are
  matte cloth. No bloom, no glints: a gentle tone curve, and the site's film grain over it all
  (TableApp.tsx).

  The open book (the leaves and the open sequence, copied from ../Scene.tsx) is carried to the
  camera; while it is open a veil of the night falls behind it.
*/

const BOOK_URL = "/models/library/v3/book.glb";
const BASE = { t: 0.044, h: 0.245, d: 0.168 };
/* the export's page block and hinge (book.glb, glTF axes, unscaled) */
const PAGE = { x: 0.0188, z0: 0.073, w: 0.158, y0: 0.003, h: 0.239 };
const COVER_X = 0.022 + 0.0028;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const deg = THREE.MathUtils.degToRad;
/** the eye looks a little up, so the horizon sits below the middle of the picture */
const PITCH = deg(3);
/** the most the visitor can turn their head by dragging */
export const LOOK_MAX = deg(14);

export type OpenBook = { slug: string; phase: "opening" | "reading" | "closing"; t0: number; step: number; pages: Page[] | null };
export type TableStore = {
  cam: {
    /** where along the path the eye is (m), and where it is going */
    s: number;
    goal: number;
    /** glide after a drag (m/s), eased out */
    v: number;
    dragging: boolean;
    /** pointer position, -1..1, for the head-turn parallax */
    par: { x: number; y: number };
    /** the head turned by dragging (radians), and as it is now */
    look: number;
    lookNow: number;
    /** set once the eye has been put at the start */
    ready: boolean;
  };
  hover: string | null;
  focus: string | null;
  tug: { slug: string; t0: number } | null;
  open: OpenBook | null;
  narrow: boolean;
  reduced: boolean;
  /** measured each frame for the screenshot checks: cover title size in px per book */
  titlePx?: Record<string, number>;
};
export type TableEvents = {
  hover: (slug: string | null) => void;
  activate: (slug: string) => void;
  turn: (dir: 1 | -1) => void;
  close: () => void;
  closed: () => void;
};

function useGltf(url: string) {
  return useLoader(GLTFLoader, url, (l) => {
    (l as GLTFLoader).setMeshoptDecoder(MeshoptDecoder);
  });
}

const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const ease = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeIO = (x: number) => {
  x = clamp01(x);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function tex(c: HTMLCanvasElement, aniso: number, flipY = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = flipY;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** The frame of a pose: yaw, then lean back, then roll; x right, y up the cover, z out of the cover. */
function frameQuat(yaw: number, lean: number, roll = 0, out = new THREE.Quaternion()) {
  return out
    .setFromAxisAngle(Y_AXIS, yaw)
    .multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, -lean))
    .multiply(new THREE.Quaternion().setFromAxisAngle(Z_AXIS, roll));
}
/** book.glb has its front board toward +x; turn it to face the frame's +z, spine left */
const TO_FRAME = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -Math.PI / 2);

/* the per-frame changes to three objects live out here, where React's rules do not reach */
function setUniform(o: THREE.Object3D, key: string, v: number) {
  ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms[key].value = v;
}
function setFocus(u: { value: number }, v: number) {
  u.value = v;
}
function setOpacity(m: THREE.Material, v: number) {
  m.opacity = v;
}
function prepareTextures(t: THREE.Texture[], aniso: number) {
  for (const x of t) {
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.anisotropy = aniso;
    x.colorSpace = THREE.NoColorSpace;
  }
}
function setColorSpace(t: THREE.Texture, c: THREE.ColorSpace) {
  t.colorSpace = c;
}
function setPhase(o: OpenBook, phase: OpenBook["phase"]) {
  o.phase = phase;
}
function recordTitle(s: TableStore, slug: string, px: number) {
  if (s.titlePx) s.titlePx[slug] = px;
}

/** a book's own weightless drift: a slow rise and fall, a degree or so of lazy turn */
function drift(t: number, seed: number, still: boolean) {
  if (still) return { x: 0, y: 0, yaw: 0, lean: 0, roll: 0 };
  return {
    x: 0.004 * Math.sin(t * 0.13 + seed * 1.7),
    y: 0.01 * Math.sin(t * 0.21 + seed * 2.1),
    yaw: deg(1.2) * Math.sin(t * 0.09 + seed * 0.7),
    lean: deg(0.7) * Math.sin(t * 0.11 + seed * 1.3),
    roll: deg(0.6) * Math.sin(t * 0.1 + seed * 2.9),
  };
}

/* ─── The sky, the moon and the sea of cloud ────────────────────────── */
function World({ store, layout }: { store: RefObject<TableStore>; layout: Layout }) {
  const gl = useThree((s) => s.gl);
  const photo = useLoader(THREE.TextureLoader, PHOTO);
  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const world = useMemo(() => {
    const map = cloudPhoto(photo.image as HTMLImageElement, aniso);
    const centre = new THREE.Vector3(0, 0, -(layout.s0 + layout.s1) / 2);
    // far to near; the haze between the horizon and the rest
    const order = (d: number) => -8 + (1 - d / 2000) + 0.0001 * d;
    const list: THREE.Mesh[] = banks(layout.narrow).map((b) => {
      const m = makeBank(map, b, centre);
      m.renderOrder = order(b.dist);
      return m;
    });
    const haze = makeHaze(1000);
    haze.renderOrder = order(1000);
    list.push(haze);
    const sky = makeSky(4000);
    const moon = makeMoon(map, 190);
    return { list, sky, moon, haze, map };
  }, [photo, aniso, layout]);
  useEffect(
    () => () => {
      for (const m of [...world.list, world.sky, world.moon]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      world.map.dispose();
    },
    [world],
  );
  const dim = useRef(1);
  const dir = useMemo(() => {
    // the moon: high and a little to the left of the way ahead, as in the photograph
    const az = deg(layout.narrow ? -3 : -9), el = deg(layout.narrow ? 13 : 16);
    return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  }, [layout]);
  useFrame(({ camera }, dt) => {
    const s = store.current;
    dim.current = THREE.MathUtils.damp(dim.current, s?.open && s.open.phase !== "closing" ? 0.55 : 1, s?.reduced ? 60 : 3, dt);
    world.sky.position.copy(camera.position);
    world.moon.position.copy(camera.position).addScaledVector(dir, 3000);
    world.moon.quaternion.copy(camera.quaternion);
    world.haze.position.set(camera.position.x, 0, camera.position.z);
    for (const m of [world.sky, world.moon, ...world.list]) setUniform(m, "k", dim.current);
  });
  return (
    <>
      <primitive object={world.sky} />
      <primitive object={world.moon} />
      {world.list.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
}

/* ─── The leaves of an open book (copied from ../Scene.tsx) ─────────── */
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

/* ─── The bookbinding, paper and page-edge textures (textures/library/v3) ── */
type Kit = {
  cloth: { n: THREE.Texture; r: THREE.Texture };
  pages: THREE.Material;
  endpaper: THREE.Material;
};
const V3T = "/textures/library/v3/";
const KIT_URLS = ["book-cloth_normal", "book-cloth_rough", "paper_color", "paper_normal", "paper_rough", "page-edge_color", "page-edge_normal", "page-edge_rough"].map((n) => `${V3T}${n}.webp`);

function useKit(aniso: number): Kit {
  const t = useLoader(THREE.TextureLoader, KIT_URLS);
  const kit = useMemo(() => {
    prepareTextures(t, aniso);
    const [cn, cr, pc, pn, pr, ec, en, er] = t;
    for (const x of [pc, ec]) setColorSpace(x, THREE.SRGBColorSpace);
    const pages = new THREE.MeshStandardMaterial({ map: ec, normalMap: en, roughnessMap: er, roughness: 1, color: "#e6dcc8" });
    const endpaper = new THREE.MeshStandardMaterial({ map: pc, normalMap: pn, roughnessMap: pr, roughness: 1, normalScale: new THREE.Vector2(0.5, 0.5) });
    return { cloth: { n: cn, r: cr }, pages, endpaper };
  }, [t, aniso]);
  useEffect(
    () => () => {
      kit.pages.dispose();
      kit.endpaper.dispose();
    },
    [kit],
  );
  return kit;
}

/** Matte book cloth: the atlas's colour, the weave's relief and roughness tiling over it. */
function clothMaterial(map: THREE.Texture, kit: Kit, group: 0 | 1) {
  const n = kit.cloth.n.clone();
  const r = kit.cloth.r.clone();
  for (const x of [n, r]) {
    x.repeat.set(2.46, 1.64);
    x.needsUpdate = true;
  }
  const c = clothOf(group);
  const sheenColor = new THREE.Color().setRGB(Math.min(1, (c[0] + 60) / 255), Math.min(1, (c[1] + 60) / 255), Math.min(1, (c[2] + 66) / 255), THREE.SRGBColorSpace);
  const m = new THREE.MeshPhysicalMaterial({
    map, normalMap: n, normalScale: new THREE.Vector2(0.75, 0.75), roughnessMap: r, roughness: 1, metalness: 0,
    sheen: group === 0 ? 0.45 : 0.2, sheenColor, sheenRoughness: 0.6,
    emissive: "#ffe9cf", emissiveIntensity: 0, emissiveMap: map,
  });
  // the lens is focused on the near books: a far cover's lettering goes soft (read from a
  // blurrier level of the cover's own mipmaps, more the further it is)
  const focus = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.focusBlur = focus;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float focusBlur;")
      .replace("#include <map_fragment>", "#ifdef USE_MAP\n  diffuseColor *= texture2D( map, vMapUv, focusBlur );\n#endif");
  };
  m.customProgramCacheKey = () => "cloth-focus";
  return { m, extra: [n, r], focus };
}

/* ─── One book: floating, drifting, opened in place (from ../Scene.tsx) ── */
function Book({ placed, src, faces, store, events, aniso, kit, lead }: { placed: Placed; src: THREE.Object3D; faces: Faces; store: RefObject<TableStore>; events: TableEvents; aniso: number; kit: Kit; lead: number }) {
  const { spec } = placed;
  const mats = useMemo(() => {
    const painted = paintBookAtlas(spec, faces, placed.group);
    const atlas = tex(painted.canvas, aniso);
    const cloth = clothMaterial(atlas, kit, placed.group);
    const { m: cover, extra } = cloth;
    const headband = new THREE.MeshStandardMaterial({ color: placed.group === 0 ? "#cdbfa6" : "#2a3550", roughness: 0.8 });
    return { cover, spine: cover, pages: kit.pages, endpaper: kit.endpaper, headband, extra, titleFrac: painted.titleFrac, focus: cloth.focus };
  }, [spec, faces, placed.group, aniso, kit]);
  const book = useMemo(() => {
    const root = src.clone(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (m.material as THREE.Material).name as "spine" | "cover" | "pages" | "headband" | "endpaper";
      m.material = mats[name] ?? mats.cover;
    });
    return { root, hinge: root.getObjectByName("book_cover") ?? null };
  }, [src, mats]);
  useEffect(
    () => () => {
      for (const t of mats.extra) t.dispose();
      for (const m of [mats.cover, mats.headband]) {
        m.map?.dispose();
        m.dispose();
      }
    },
    [mats],
  );

  const outer = useRef<THREE.Group>(null);
  const leavesRef = useRef<THREE.Group>(null);
  const st = useRef({
    pull: 0,
    hinge: null as THREE.Object3D | null,
    cover: null as THREE.MeshPhysicalMaterial | null,
    leaves: [] as Leaf[],
    pagesFor: null as Page[] | null,
    q: new THREE.Quaternion(),
    q2: new THREE.Quaternion(),
    hq: new THREE.Quaternion(),
    fq: new THREE.Quaternion(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    readPos: new THREE.Vector3(),
    readQuat: new THREE.Quaternion(),
    hp: new THREE.Vector3(),
    toEye: new THREE.Vector3(),
    off: 0,
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
  });
  useEffect(() => {
    st.current.hinge = book.hinge;
    st.current.cover = mats.cover;
  }, [book, mats]);
  const k = placed.k;
  const sx = spec.t / BASE.t, sy = spec.h / BASE.h, sz = spec.d / BASE.d;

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
      pivot.add(new THREE.Mesh(front, fm), new THREE.Mesh(back, bm));
      host.add(pivot);
      bendLeaf(front, back, 0, 1);
      S.leaves.push({ pivot, geo: front, back, angle: 0, mats: [fm, bm] });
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

  useFrame(({ camera, size, clock }, dt) => {
    const g = outer.current;
    const S = st.current;
    const s = store.current;
    if (!g || !s) return;
    const open = s.open?.slug === spec.slug ? s.open : null;
    const fast = s.reduced ? 1e3 : 1;
    const hinge = S.hinge;

    // where it floats now: its place, its own drift, and, once the eye is almost level with it,
    // stepping aside and down out of the way, as the next ones come forward
    const d = drift(clock.elapsedTime, placed.seed, s.reduced);
    const ahead = placed.s - s.cam.s;
    const aside = open ? 0 : smooth(lead * 0.8, 0.1, ahead);
    S.hp.set(placed.x + d.x + placed.side * aside * 0.8, placed.y + d.y - aside * 0.45, placed.z);
    frameQuat(placed.yaw + d.yaw - placed.side * aside * 0.5, placed.lean + d.lean, placed.roll + d.roll, S.hq).multiply(TO_FRAME);
    g.visible = open !== null || ahead > 0.12;
    // hover: it drifts toward you and turns to face you squarely
    S.toEye.copy(camera.position).sub(S.hp).normalize();
    frameQuat(Math.atan2(camera.position.x - S.hp.x, camera.position.z - S.hp.z), 0, 0, S.fq).multiply(TO_FRAME);

    const tug = s.tug?.slug === spec.slug ? Math.sin(clamp01((performance.now() - s.tug.t0) / 600) * Math.PI) : 0;
    const want = (s.hover === spec.slug || s.focus === spec.slug) && !s.open ? 1 : 0;
    S.pull = THREE.MathUtils.damp(S.pull, want, s.reduced ? 60 : 6, dt);
    const lift = S.pull + tug * 1.4;

    if (s.titlePx && !open) {
      const top = S.a.set(0, spec.h * k, 0).applyQuaternion(S.hq).add(S.hp).project(camera);
      const bot = S.b.copy(S.hp).project(camera);
      const onScreen = Math.abs(bot.x) < 1 && Math.abs(bot.y) < 1.2 && bot.z < 1;
      recordTitle(s, spec.slug, onScreen ? Math.hypot(((top.x - bot.x) * size.width) / 2, ((top.y - bot.y) * size.height) / 2) * mats.titleFrac : 0);
    }

    if (!open) {
      g.position.copy(S.hp).addScaledVector(S.toEye, lift * 0.12 * k);
      g.quaternion.copy(S.hq).slerp(S.fq, clamp01(lift) * 0.7);
      g.scale.setScalar(k);
      if (S.cover) S.cover.emissiveIntensity = S.pull * 0.05;
      setFocus(mats.focus, s.reduced ? 0 : THREE.MathUtils.clamp((ahead - lead - 1.2) * 0.45, 0, 2.2));
      if (hinge) hinge.rotation.y = 0;
      if (leavesRef.current) leavesRef.current.visible = false;
      if (S.leaves.length && !s.open) clearLeaves();
      return;
    }
    if (S.cover) S.cover.emissiveIntensity = 0;
    setFocus(mats.focus, 0);
    if (open.pages && S.pagesFor !== open.pages) buildLeaves(open.pages);

    // where the open book is read: in front of the camera
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    const narrow = s.narrow;
    const { dist, pw } = readDist(spec.h, spec.d, aspect, narrow);
    const ph = spec.h;
    const { turned, side } = spreadOf(open.step, narrow);
    S.off = THREE.MathUtils.damp(S.off, narrow ? -side * pw * 0.5 : 0, s.reduced ? 60 : 7, dt);
    cam.getWorldDirection(S.fwd);
    S.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    S.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    S.readQuat.copy(cam.quaternion).multiply(S.q2.setFromAxisAngle(Y_AXIS, -Math.PI / 2));
    S.readPos
      .copy(cam.position)
      .addScaledVector(S.fwd, dist + spec.t * 0.5)
      .addScaledVector(S.up, -ph / 2)
      .addScaledVector(S.right, PAGE.z0 * sz + S.off);

    const t = ((performance.now() - open.t0) / 1000) * fast;
    let a: number, b: number, c: number;
    if (open.phase === "opening") {
      a = ease(span(t, 0, 0.36));
      b = easeIO(span(t, 0.22, 0.9));
      c = easeIO(span(t, 0.72, 1.3));
      if (t >= 1.3) setPhase(open, "reading");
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
    const up = S.a.copy(S.hp).addScaledVector(S.toEye, 0.12 * k);
    g.position.copy(S.hp).lerp(up, a).lerp(S.readPos, b);
    g.quaternion.copy(S.q.copy(S.hq).slerp(S.fq, a * 0.7)).slerp(S.readQuat, b);
    g.scale.setScalar(k + (1 - k) * b);
    if (hinge) hinge.rotation.y = -Math.PI * c;

    const L = S.leaves;
    if (leavesRef.current) leavesRef.current.visible = c > 0.02 && L.length > 0;
    L.forEach((leaf, i) => {
      const target = open.phase === "closing" ? 0 : i < turned ? Math.PI : 0;
      const before = leaf.angle;
      leaf.angle = THREE.MathUtils.damp(leaf.angle, target, s.reduced ? 80 : open.phase === "closing" ? 14 : 6.5, dt);
      if (Math.abs(target - leaf.angle) < 0.0005) leaf.angle = target;
      const dir = Math.sign(leaf.angle - before) || 1;
      const kk = leaf.angle / Math.PI;
      const stackR = PAGE.x + 0.0007 * (L.length - i);
      const stackL = COVER_X + 0.0006 + 0.0007 * i;
      leaf.pivot.position.set(stackR + (stackL - stackR) * kk + Math.sin(leaf.angle) * 0.004, PAGE.y0, PAGE.z0);
      if (Math.abs(leaf.angle - before) > 1e-5 || leaf.geo.userData.bent !== true) {
        bendLeaf(leaf.geo, leaf.back, leaf.angle, dir);
        leaf.geo.userData.bent = true;
      }
    });
  });

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return;
    const s = store.current;
    if (!s) return;
    if (s.open) {
      if (s.open.slug !== spec.slug || s.open.phase !== "reading") return;
      const local = outer.current!.worldToLocal(e.point.clone());
      events.turn(local.z < PAGE.z0 * sz ? 1 : -1);
      return;
    }
    events.activate(spec.slug);
  };

  return (
    <group
      ref={outer}
      position={[placed.x, placed.y, placed.z]}
      scale={k}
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

/* ─── The eye: gliding along the path, turning its head a little ────── */
/** advance the glide; returns the eye's place on the path */
function advance(s: TableStore, layout: Layout, dt: number) {
  const c = s.cam;
  if (!c.ready) {
    c.s = c.goal = layout.s0;
    c.ready = true;
  }
  if (!c.dragging && !s.reduced) {
    c.goal += c.v * dt;
    c.v *= Math.exp(-3 * dt);
  } else if (s.reduced) c.v = 0;
  c.goal = THREE.MathUtils.clamp(c.goal, layout.s0, layout.s1);
  c.look = THREE.MathUtils.clamp(c.look, -LOOK_MAX, LOOK_MAX);
  const k = s.reduced ? 1 : 1 - Math.exp(-2.6 * dt);
  c.s += (c.goal - c.s) * k;
  c.lookNow += (c.look - c.lookNow) * k;
  return c;
}

function Rig({ store, layout }: { store: RefObject<TableStore>; layout: Layout }) {
  const par = useRef({ x: 0, y: 0 });
  const e = useRef(new THREE.Euler(0, 0, 0, "YXZ"));
  const v = useRef(new THREE.Vector3());
  useFrame(({ camera, clock }, dt) => {
    const s = store.current;
    if (!s || s.open) return;
    const c = advance(s, layout, Math.min(dt, 0.05));
    // the head-turn parallax: the eye shifts and turns a little toward the pointer
    const P = par.current;
    const live = !s.reduced && !c.dragging;
    P.x = THREE.MathUtils.damp(P.x, live ? c.par.x : 0, 2.2, dt);
    P.y = THREE.MathUtils.damp(P.y, live ? c.par.y : 0, 2.2, dt);
    const t = clock.elapsedTime;
    const sway = s.reduced ? 0 : 1;
    const yaw = -Math.atan(pathSlope(c.s)) - P.x * deg(3.2) + c.lookNow + sway * deg(0.4) * Math.sin(t * 0.05);
    const pitch = PITCH + P.y * deg(1.8) + sway * deg(0.25) * Math.sin(t * 0.04 + 1);
    e.current.set(pitch, yaw, 0);
    camera.quaternion.setFromEuler(e.current);
    camera.position.set(pathX(c.s), 0, -c.s);
    // the head moves a little as well as turning, so near and far slide against each other
    camera.position.add(v.current.set(P.x * 0.07, P.y * 0.04, 0).applyQuaternion(camera.quaternion));
  });
  return null;
}

/* ─── Light: the moon, soft and cool from above; warm light up off the clouds ── */
function Lights({ store }: { store: RefObject<TableStore> }) {
  const key = useRef<THREE.DirectionalLight>(null);
  const bounce = useRef<THREE.DirectionalLight>(null);
  const rim = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const dim = useRef(1);
  useFrame((_, dt) => {
    const s = store.current;
    dim.current = THREE.MathUtils.damp(dim.current, s?.open && s.open.phase !== "closing" ? 0.25 : 1, s?.reduced ? 60 : 3, dt);
    const k = dim.current;
    if (key.current) key.current.intensity = 2.6 * k;
    if (bounce.current) bounce.current.intensity = 1.0 * k;
    if (rim.current) rim.current.intensity = 1.3 * k;
    if (hemi.current) hemi.current.intensity = 1.5 * k;
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={["#6b7fa6", "#b98762", 0.95]} />
      <directionalLight ref={key} position={[-1.4, 2.2, 3]} intensity={2.6} color="#e4e9f5" />
      <directionalLight ref={bounce} position={[0.6, -2.2, 1.6]} intensity={0.75} color="#f0b386" />
      <directionalLight ref={rim} position={[-0.8, 1.6, -3]} intensity={1.1} color="#c9d6f0" />
    </>
  );
}

export type TableSceneProps = {
  layout: Layout;
  faces: Faces;
  store: RefObject<TableStore>;
  events: TableEvents;
  onReady: () => void;
  live: boolean;
};

function Display({ layout, faces, store, events, onReady }: Omit<TableSceneProps, "live">) {
  const bookGltf = useGltf(BOOK_URL);
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const src = bookGltf.scene;
  const kit = useKit(aniso);
  const reading = useRef<THREE.PointLight>(null);
  const veil = useRef<THREE.Mesh>(null);
  const veilMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(6 / 255, 14 / 255, 26 / 255, THREE.SRGBColorSpace), transparent: true, opacity: 0, depthWrite: false, fog: false }), []);
  useEffect(() => () => veilMat.dispose(), [veilMat]);
  const fwd = useRef(new THREE.Vector3());
  useFrame(({ camera, size }) => {
    const L = reading.current;
    const V = veil.current;
    const s = store.current;
    const o = s?.open;
    if (!L || !V) return;
    if (!o) {
      L.intensity = 0;
      V.visible = false;
      return;
    }
    const t = ((performance.now() - o.t0) / 1000) * (s?.reduced ? 1e3 : 1);
    const k = o.phase === "opening" ? easeIO(span(t, 0.22, 0.9)) : o.phase === "reading" ? 1 : 1 - easeIO(span(t, 0.45, 1.05));
    camera.getWorldDirection(fwd.current);
    L.position.copy(camera.position).addScaledVector(fwd.current, 0.3);
    L.position.y += 0.3;
    L.intensity = 1.1 * k;
    // the night falls behind the open book: the spread and its controls are what you see
    const spec = layout.books.find((b) => b.spec.slug === o.slug)?.spec;
    const { dist } = readDist(spec?.h ?? 0.3, spec?.d ?? 0.2, size.width / Math.max(1, size.height), !!s?.narrow);
    V.visible = k > 0.01;
    V.position.copy(camera.position).addScaledVector(fwd.current, dist + 0.15);
    V.quaternion.copy(camera.quaternion);
    setOpacity(veilMat, 0.72 * k);
  });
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
  return (
    <>
      <pointLight ref={reading} color="#fff0dc" intensity={0} distance={2.2} decay={1.1} />
      <mesh ref={veil} material={veilMat} visible={false} renderOrder={5} raycast={() => {}}>
        <planeGeometry args={[40, 40]} />
      </mesh>
      {layout.books.map((p) => (
        <Book key={p.spec.slug} placed={p} src={src} faces={faces} store={store} events={events} aniso={aniso} kit={kit} lead={layout.lead} />
      ))}
    </>
  );
}

export default function TableScene(props: TableSceneProps) {
  const { live, store, events } = props;
  const narrow = props.layout.narrow;
  return (
    <Canvas
      frameloop={live ? "always" : "never"}
      dpr={[1, narrow ? 1.5 : 1.5]}
      camera={{ fov: FOV, near: 0.03, far: 6000, position: [0, 0, 0] }}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.NeutralToneMapping;
        gl.toneMappingExposure = 1.0;
        scene.background = NIGHT.high.clone();
        // the far books sink into the night's haze, as the far clouds do
        scene.fog = new THREE.Fog(new THREE.Color().setRGB(30 / 255, 48 / 255, 72 / 255, THREE.SRGBColorSpace), narrow ? 3 : 2.4, narrow ? 8 : 9.5);
      }}
      onPointerMissed={() => {
        const s = store.current;
        if (s?.open?.phase === "reading") events.close();
        else events.hover(null);
      }}
    >
      <Suspense fallback={null}>
        <World store={store} layout={props.layout} />
        <Lights store={store} />
        <Rig store={store} layout={props.layout} />
        <Display {...props} />
      </Suspense>
    </Canvas>
  );
}
