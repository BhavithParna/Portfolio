import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  CylinderGeometry,
  Group,
  Mesh as ThreeMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  Texture,
  type BufferGeometry,
  type Material,
  type Mesh,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { CameraFrame } from "./camera";
import { normalizeBakeManifest, type BakeAtlasDef } from "./lightmap";
import { fetchBytes, fetchJSON, isAbortError } from "./net";

/**
 * The cassette deck in the corner by the TV (room-src/tape_deck.py; the prop module is
 * props/tape-deck). It is not part of room.glb: it ships on its own in public/room/deck/ with
 * its own light-map atlas `deck`, baked inside the room so it takes the room's light in both
 * states, and a contact-shadow decal for the floor and wall under it. The engine adds its atlas
 * to the room's light maps and its nodes to the room before the room is prepared, so from then on
 * it is an ordinary part of the room (picking, hover, light-map cross-fade, the red event).
 */

export const TAPE_DECK_ID = "tape_deck";
export const TAPE_VOLUME_ID = "tape_volume";
export const TAPE_IDS = ["tape_1", "tape_2", "tape_3", "tape_4", "tape_5", "tape_6", "tape_7", "tape_8"] as const;

/** A frame over the deck and its tapes (three.js coordinates), slightly above, from the room. */
export const TAPE_DECK_FRAME: CameraFrame = {
  position: [3.33, 1.02, -0.98],
  target: [3.425, 0.36, -0.2],
  fov: 30,
  limits: { azimuth: [-0.3, 0.3], polar: [-0.15, 0.15], distance: [0.7, 1.4] },
};

export interface TapeDeckAssets {
  atlases: BakeAtlasDef[];
  /** Base URL of the atlas files. */
  base: string;
  scene: Object3D;
  shadow: Texture | null;
}

/** Fetches public/room/deck/ (manifest, model, shadow). Null when it is not there: the room goes on without it. */
export async function loadTapeDeck(assetBase: string, signal: AbortSignal): Promise<TapeDeckAssets | null> {
  const base = `${assetBase}deck/`;
  try {
    const [manifest, glb, png] = await Promise.all([
      fetchJSON(`${base}manifest.json`, signal),
      fetchBytes(`${base}deck.glb`, { signal, accept: "model/gltf-binary" }),
      fetchBytes(`${base}shadow.png`, { signal }),
    ]);
    if (!manifest || !glb) return null;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(glb.buffer, base);
    let shadow: Texture | null = null;
    if (png) {
      const bitmap = await createImageBitmap(new Blob([png.buffer], { type: "image/png" }));
      shadow = new Texture(bitmap);
      shadow.flipY = false;
      shadow.needsUpdate = true;
    }
    return { atlases: normalizeBakeManifest(manifest), base, scene: gltf.scene, shadow };
  } catch (err) {
    if (isAbortError(err)) throw err;
    console.warn("[room] the tape deck could not be loaded", err);
    return null;
  }
}

/**
 * Puts the deck into the room's tree (before prepareRoom). Each tape's parts are gathered under one
 * group carrying its prop id, so the tape moves as one; the shadow patches become multiply decals.
 */
export function addTapeDeck(root: Object3D, deck: TapeDeckAssets): void {
  const scene = deck.scene;
  scene.updateMatrixWorld(true);
  const decals: Mesh[] = [];
  scene.traverse((o) => {
    if ((o as Mesh).isMesh && /^deck_shadow_/.test(o.name)) decals.push(o as Mesh);
  });
  for (const m of decals) {
    const old = m.material as Material;
    const mat = new MeshBasicMaterial({
      color: 0x000000,
      alphaMap: deck.shadow,
      transparent: true,
      opacity: deck.shadow ? 1 : 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    mat.name = "deck_shadow";
    m.material = mat;
    m.renderOrder = 1;
    m.userData.live = 1;
    old.dispose();
  }
  for (const id of TAPE_IDS) {
    const parts: Object3D[] = [];
    scene.traverse((o) => {
      if (o.userData?.prop === id && o.parent?.userData?.prop !== id) parts.push(o);
    });
    if (!parts.length) continue;
    // the group's origin at the tape's centre: it turns about itself when it moves
    const box = new Box3();
    for (const p of parts) box.expandByObject(p);
    const g = new Group();
    g.name = id;
    g.userData.prop = id;
    scene.add(g);
    g.position.copy(scene.worldToLocal(box.getCenter(new Vector3())));
    g.updateMatrixWorld(true);
    for (const p of parts) g.attach(p);
  }
  root.add(scene);
  scene.updateMatrixWorld(true);
  addVolumeKnob(scene);
}

/**
 * The deck's volume knob. The deck's two knobs are baked into its body, so the right-hand one is covered by
 * a runtime knob that can turn: a group (prop `tape_volume`, origin on the knob's axis, which is the deck's
 * depth axis) holding a short cylinder and a dark pointer bar at 12 o'clock. It is lit by the deck's own
 * light map: its UV1 is the baked knob's (one point of it), so it takes the room's light in both states.
 * Positions are the deck's, from room-src/tape_deck.py (knob at x 0.188, 0.300 up, face 0.3308 in front).
 */
export const VOLUME_KNOB = {
  x: 3.237,
  y: 0.3,
  z: -0.3308,
  radius: 0.0116,
  depth: 0.014,
  pointer: { width: 0.0017, from: 0.0018, to: 0.0092 },
} as const;

export function addVolumeKnob(scene: Object3D): void {
  const k = VOLUME_KNOB;
  // the baked knob's light-map UV at its front face: nearest vertex of the deck's metal parts
  const target = new Vector3(k.x, k.y, k.z - 0.0118);
  const v = new Vector3();
  let uv: [number, number] | null = null;
  let best = Infinity;
  scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || o.name.includes("__") || o.userData?.prop === "tape_volume") return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (mat?.name !== "pt_metal") return;
    const pos = m.geometry.getAttribute("position");
    const uv1 = m.geometry.getAttribute("uv1");
    if (!pos || !uv1) return;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const d = v.distanceToSquared(target);
      if (d < best) {
        best = d;
        uv = [uv1.getX(i), uv1.getY(i)];
      }
    }
  });
  // the cap has no centre vertex: the nearest is on its rim, a knob radius away
  if (!uv || best > 0.016 ** 2) return;
  const atWorld = new Vector3(k.x, k.y, k.z);
  const g = new Group();
  g.name = TAPE_VOLUME_ID;
  g.userData.prop = TAPE_VOLUME_ID;
  scene.add(g);
  g.position.copy(scene.worldToLocal(atWorld));
  const withUv = (geo: BufferGeometry): BufferGeometry => {
    const n = geo.getAttribute("position").count;
    const a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      a[i * 2] = uv![0];
      a[i * 2 + 1] = uv![1];
    }
    geo.setAttribute("uv1", new BufferAttribute(a, 2));
    return geo;
  };
  // the cylinder's axis along the deck's depth (z), reaching toward the visitor (-z)
  const body = new ThreeMesh(
    withUv(new CylinderGeometry(k.radius, k.radius, k.depth, 40).rotateX(Math.PI / 2)),
    new MeshStandardMaterial({ color: "#8f8e8a", roughness: 0.4, metalness: 0.55 }),
  );
  body.name = `${TAPE_VOLUME_ID}__knob`;
  body.userData.atlas = "deck";
  body.position.z = -k.depth / 2;
  const len = k.pointer.to - k.pointer.from;
  const pointer = new ThreeMesh(
    withUv(new BoxGeometry(k.pointer.width, len, 0.0008)),
    new MeshStandardMaterial({ color: "#0f0e0d", roughness: 0.8, metalness: 0 }),
  );
  pointer.name = `${TAPE_VOLUME_ID}__pointer`;
  pointer.userData.atlas = "deck";
  pointer.position.set(0, k.pointer.from + len / 2, -k.depth - 0.0003);
  g.add(body, pointer);
  g.updateMatrixWorld(true);
}
