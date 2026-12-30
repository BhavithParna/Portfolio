import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { closeBitmap, disposeTexture, type LightMaps } from "./lightmap";
import { fetchBytes, type BytesCallback } from "./net";
import { resolvePropId, type HoverFx } from "./picking";

/** Node/mesh extras from the asset contract, resolved nearest-ancestor-first. */
export interface RoomExtras {
  prop?: string;
  atlas?: string;
  live?: boolean;
  screen?: string;
  /** Runtime material name for live meshes; falls back to the glTF material name. */
  mat?: string;
  /** Light states this part exists in (extras `states`: "on", "off" or "on,off"); absent = both. */
  states?: ("on" | "off")[];
}

const str = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : undefined);

export function readExtras(object: Object3D): RoomExtras {
  const out: RoomExtras = {};
  const sources: Record<string, unknown>[] = [];
  const geo = (object as Mesh).geometry as BufferGeometry | undefined;
  if (geo?.userData) sources.push(geo.userData);
  for (let o: Object3D | null = object; o; o = o.parent) sources.push(o.userData ?? {});
  // geometry first, then the mesh, then ancestors; first definition wins
  for (const ud of sources) {
    out.prop ??= str(ud.prop);
    out.atlas ??= str(ud.atlas);
    out.screen ??= str(ud.screen);
    out.mat ??= str(ud.mat);
    if (out.states === undefined && typeof ud.states === "string") {
      const list = ud.states.split(/[\s,|]+/).filter((x): x is "on" | "off" => x === "on" || x === "off");
      if (list.length) out.states = list;
    }
    if (out.live === undefined && ud.live !== undefined)
      out.live = ud.live === 1 || ud.live === true || ud.live === "1";
  }
  return out;
}

export async function loadGLB(
  url: string,
  opts: { signal: AbortSignal; onProgress?: BytesCallback },
): Promise<Object3D | null> {
  // `room.glb.gz` (written next to the glb by scripts/sync-room.mjs) is a fifth smaller on hosts that do
  // not compress model files themselves; the plain file is the fallback
  let got: Awaited<ReturnType<typeof fetchBytes>> = null;
  if (typeof DecompressionStream !== "undefined") {
    got = await fetchBytes(`${url}.gz`, { signal: opts.signal, onProgress: opts.onProgress }).catch((err: unknown) => {
      if (opts.signal.aborted) throw err;
      return null;
    });
  }
  if (got) {
    const head = new Uint8Array(got.buffer, 0, Math.min(2, got.buffer.byteLength));
    // (a host that already undid the encoding hands over the glb itself)
    if (head[0] === 0x1f && head[1] === 0x8b) {
      try {
        got = {
          ...got,
          buffer: await new Response(
            new Blob([got.buffer]).stream().pipeThrough(new DecompressionStream("gzip")),
          ).arrayBuffer(),
        };
      } catch {
        got = null;
      }
    }
  }
  got ??= await fetchBytes(url, { signal: opts.signal, accept: "model/gltf-binary", onProgress: opts.onProgress });
  if (!got) return null;
  if (got.buffer.byteLength < 12 || new DataView(got.buffer).getUint32(0, true) !== 0x46546c67) {
    console.warn(`[room] ${url} is not a binary glTF`);
    return null;
  }
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const base = url.slice(0, url.lastIndexOf("/") + 1);
  const gltf = await loader.parseAsync(got.buffer, base);
  return gltf.scene;
}

export interface PropNodes {
  /** Top-most objects carrying this prop id. */
  nodes: Object3D[];
  meshes: Mesh[];
}

export interface PreparedRoom {
  root: Object3D;
  props: Map<string, PropNodes>;
  pickables: Mesh[];
  occluders: Mesh[];
  screens: Map<string, Mesh[]>;
  live: Mesh[];
  bounds: Box3;
  stats: {
    meshesBefore: number;
    meshesAfter: number;
    merged: number;
    lightMapped: number;
    /** Baked meshes whose light map could not be attached; they carry the plain fallback light. */
    plainLit: number;
    atlasMissing: string[];
  };
}

export interface PrepareOptions {
  lightMaps: LightMaps;
  hover: HoverFx;
  merge?: boolean;
  /**
   * Runtime material for a live mesh, looked up by name (extra `mat`, else the
   * glTF material name). Return undefined to keep a private clone of the original.
   */
  liveMaterial?(name: string, original: Material, mesh: Mesh): Material | undefined;
}

function materialsOf(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

/**
 * Applies the asset contract to a loaded scene: light maps by atlas on UV1,
 * own materials for live meshes and props (so hover is per prop), a list of
 * screens, and merging of static meshes that share a material and atlas.
 */
export function prepareRoom(root: Object3D, opts: PrepareOptions): PreparedRoom {
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });

  const cache = new Map<string, Material>();
  const atlasMissing = new Set<string>();
  const live: Mesh[] = [];
  const screens = new Map<string, Mesh[]>();
  let lightMapped = 0;
  let plainLit = 0;
  const attached = new Set<Material>();
  const plain = new Set<Material>();

  for (const mesh of meshes) {
    const ex = readExtras(mesh);
    mesh.userData.room = ex;

    if ((ex.screen || mesh.name === "sky_backdrop") && !mesh.geometry.getAttribute("uv")) {
      // a picture is drawn onto this at runtime: with no TEXCOORD_0 it shows as one flat colour
      console.warn(
        `[room] mesh "${mesh.name}" has no TEXCOORD_0: its picture cannot be shown (asset export dropped the uv)`,
      );
    }

    if (ex.screen) {
      const list = screens.get(ex.screen) ?? [];
      list.push(mesh);
      screens.set(ex.screen, list);
    }

    if (ex.live) {
      // Contract: live meshes get their own material, lit at runtime, never light-mapped.
      const own = (m: Material) => opts.liveMaterial?.(ex.mat ?? m.name, m, mesh) ?? m.clone();
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
      if (ex.prop) for (const m of materialsOf(mesh)) opts.hover.patch(m, ex.prop);
      live.push(mesh);
      continue;
    }

    // names an atlas: baked, so it has no other light (code review 1, H1)
    const baked = !!ex.atlas;
    let atlas = ex.atlas;
    if (atlas && !opts.lightMaps.has(atlas)) {
      atlasMissing.add(atlas);
      atlas = undefined;
    }
    if (atlas && !mesh.geometry.getAttribute("uv1")) {
      console.warn(`[room] mesh "${mesh.name}" names atlas "${atlas}" but has no TEXCOORD_1`);
      atlas = undefined;
    }

    const swap = (base: Material): Material => {
      if (!baked && !ex.prop) return base;
      const key = `${base.uuid}|${atlas ?? (baked ? "?" : "")}|${ex.prop ?? ""}`;
      let m = cache.get(key);
      if (!m) {
        m = base.clone();
        if (atlas && opts.lightMaps.attach(m, atlas)) attached.add(m);
        else if (baked) {
          // the atlas is unknown, has no texture (a failed download or decode) or the mesh has
          // no second UV set: light this material plainly instead of leaving it black
          if (atlas) atlasMissing.add(atlas);
          if (opts.lightMaps.attachPlain(m)) plain.add(m);
        }
        if (ex.prop) opts.hover.patch(m, ex.prop);
        cache.set(key, m);
      }
      return m;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    const mats = materialsOf(mesh);
    if (mats.some((m) => attached.has(m))) lightMapped += 1;
    else if (mats.some((m) => plain.has(m))) plainLit += 1;
  }

  const meshesBefore = meshes.length;
  const merged = opts.merge === false ? 0 : mergeStatic(root, meshes);

  // Gather props, pickables and occluders from the final tree.
  const props = new Map<string, PropNodes>();
  const pickables: Mesh[] = [];
  const occluders: Mesh[] = [];
  root.traverse((o) => {
    const own = typeof o.userData?.prop === "string" ? (o.userData.prop as string) : null;
    if (own && resolvePropId(o.parent) !== own) {
      const entry = props.get(own) ?? { nodes: [], meshes: [] };
      entry.nodes.push(o);
      props.set(own, entry);
    }
    if (!(o as Mesh).isMesh) return;
    const mesh = o as Mesh;
    const prop = resolvePropId(mesh);
    if (prop) {
      pickables.push(mesh);
      const entry = props.get(prop) ?? { nodes: [], meshes: [] };
      entry.meshes.push(mesh);
      props.set(prop, entry);
    } else {
      occluders.push(mesh);
    }
  });

  let meshesAfter = 0;
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshesAfter += 1;
  });

  return {
    root,
    props,
    pickables,
    occluders,
    screens,
    live,
    bounds: new Box3().setFromObject(root),
    stats: { meshesBefore, meshesAfter, merged, lightMapped, plainLit, atlasMissing: [...atlasMissing] },
  };
}

// ---------------------------------------------------------------------------
// Static merge

function mergeable(mesh: Mesh): boolean {
  const ex = (mesh.userData.room ?? {}) as RoomExtras;
  const m = mesh as Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean };
  return (
    !ex.prop &&
    !ex.live &&
    !ex.screen &&
    !m.isSkinnedMesh &&
    !m.isInstancedMesh &&
    !Array.isArray(mesh.material) &&
    mesh.visible &&
    Object.keys(mesh.geometry.morphAttributes).length === 0 &&
    !!mesh.geometry.getAttribute("position")
  );
}

/** Copy of a geometry with plain Float32 attributes (meshopt quantisation removed). */
function toFloat32(src: BufferGeometry): BufferGeometry {
  const out = new BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const a = src.getAttribute(name);
    const n = a.count;
    const size = a.itemSize;
    const arr = new Float32Array(n * size);
    for (let i = 0; i < n; i++) {
      arr[i * size] = a.getX(i);
      if (size > 1) arr[i * size + 1] = a.getY(i);
      if (size > 2) arr[i * size + 2] = a.getZ(i);
      if (size > 3) arr[i * size + 3] = a.getW(i);
    }
    out.setAttribute(name, new BufferAttribute(arr, size));
  }
  if (src.index) out.setIndex(new BufferAttribute(new Uint32Array(src.index.array), 1));
  return out;
}

function signature(geo: BufferGeometry): string {
  const attrs = Object.keys(geo.attributes)
    .sort()
    .map((k) => `${k}${geo.getAttribute(k).itemSize}`)
    .join(",");
  return `${attrs}|${geo.index ? "i" : "n"}`;
}

function mergeStatic(root: Object3D, meshes: Mesh[]): number {
  const groups = new Map<string, Mesh[]>();
  for (const mesh of meshes) {
    if (!mergeable(mesh)) continue;
    const mat = mesh.material as Material;
    const key = `${mat.uuid}|${signature(mesh.geometry)}`;
    const list = groups.get(key) ?? [];
    list.push(mesh);
    groups.set(key, list);
  }

  const geometryUsers = new Map<BufferGeometry, number>();
  for (const m of meshes) geometryUsers.set(m.geometry, (geometryUsers.get(m.geometry) ?? 0) + 1);

  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const local = new Matrix4();
  let mergedCount = 0;

  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const parts: BufferGeometry[] = [];
    for (const mesh of list) {
      const g = toFloat32(mesh.geometry);
      local.multiplyMatrices(toRoot, mesh.matrixWorld);
      g.applyMatrix4(local);
      if (local.determinant() < 0 && g.index) {
        const idx = g.index.array as Uint32Array;
        for (let i = 0; i < idx.length; i += 3) {
          const t = idx[i + 1]!;
          idx[i + 1] = idx[i + 2]!;
          idx[i + 2] = t;
        }
      }
      parts.push(g);
    }
    const geometry = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!geometry) continue;
    const material = list[0]!.material as Material;
    const merged = new Mesh(geometry, material);
    merged.name = `merged:${material.name || material.uuid.slice(0, 8)}`;
    merged.userData.room = { atlas: ((list[0]!.userData.room ?? {}) as RoomExtras).atlas } satisfies RoomExtras;
    merged.userData.mergedFrom = list.map((m) => m.name);
    root.add(merged);
    for (const mesh of list) {
      mesh.removeFromParent();
      const left = (geometryUsers.get(mesh.geometry) ?? 1) - 1;
      geometryUsers.set(mesh.geometry, left);
      if (left === 0) mesh.geometry.dispose();
    }
    mergedCount += list.length;
  }
  return mergedCount;
}

// ---------------------------------------------------------------------------
// Disposal

export function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value && typeof value === "object" && (value as Texture).isTexture) disposeTexture(value as Texture);
  }
  material.dispose();
}

/** Close decoded ImageBitmaps held by textures under `root`, without any GL calls. */
export function releaseBitmaps(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.material) return;
    for (const m of materialsOf(mesh)) {
      for (const value of Object.values(m)) {
        if (value && typeof value === "object" && (value as Texture).isTexture) closeBitmap(value as Texture);
      }
    }
  });
}

export function disposeObject3D(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) for (const m of materialsOf(mesh)) materials.add(m);
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) disposeMaterial(m);
}
