import { Box3, Group, MeshBasicMaterial, Vector3, Texture, type Material, type Mesh, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { CameraFrame } from './camera';
import { normalizeBakeManifest, type BakeAtlasDef } from './lightmap';
import { fetchBytes, fetchJSON, isAbortError } from './net';

/**
 * The cassette deck in the corner by the TV (room-src/tape_deck.py; the prop module is
 * props/tape-deck). It is not part of room.glb: it ships on its own in public/room/deck/ with
 * its own light-map atlas `deck`, baked inside the room so it takes the room's light in both
 * states, and a contact-shadow decal for the floor and wall under it. The engine adds its atlas
 * to the room's light maps and its nodes to the room before the room is prepared, so from then on
 * it is an ordinary part of the room (picking, hover, light-map cross-fade, the red event).
 */

export const TAPE_DECK_ID = 'tape_deck';
export const TAPE_IDS = ['tape_1', 'tape_2', 'tape_3', 'tape_4', 'tape_5', 'tape_6', 'tape_7', 'tape_8'] as const;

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
      fetchBytes(`${base}deck.glb`, { signal, accept: 'model/gltf-binary' }),
      fetchBytes(`${base}shadow.png`, { signal }),
    ]);
    if (!manifest || !glb) return null;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(glb.buffer, base);
    let shadow: Texture | null = null;
    if (png) {
      const bitmap = await createImageBitmap(new Blob([png.buffer], { type: 'image/png' }));
      shadow = new Texture(bitmap);
      shadow.flipY = false;
      shadow.needsUpdate = true;
    }
    return { atlases: normalizeBakeManifest(manifest), base, scene: gltf.scene, shadow };
  } catch (err) {
    if (isAbortError(err)) throw err;
    console.warn('[room] the tape deck could not be loaded', err);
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
    mat.name = 'deck_shadow';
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
}
