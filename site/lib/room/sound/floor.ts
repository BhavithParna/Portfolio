import { Box3, type Object3D } from 'three';
import type { CamerasFile } from '../engine/camera';
import { surfaceAt, type FloorRect } from './steps';

/**
 * The floor as the feet know it: the rug's footprint (soft steps) and two fixed creaky boards on
 * the bare wood, on paths every visitor walks (out from the landing spot toward the room, and
 * toward the window). Fixed, so they feel like this floor rather than chance.
 */
export function floorPlan(root: Object3D, cameras: CamerasFile): { rug: FloorRect | null; creaks: Array<{ x: number; z: number; r: number }> } {
  let rug: FloorRect | null = null;
  const node = root.getObjectByName('rug');
  if (node) {
    const b = new Box3().setFromObject(node);
    if (!b.isEmpty()) rug = { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z };
  }
  const h = cameras.home.position;
  const tgt = cameras.home.target;
  const dx = tgt[0] - h[0];
  const dz = tgt[2] - h[2];
  const n = Math.hypot(dx, dz) || 1;
  const candidates: Array<[number, number]> = [[h[0] + (dx / n) * 0.9, h[2] + (dz / n) * 0.9]];
  for (const id of ['window', 'books', 'tv', 'lamp', 'mug']) {
    const f = cameras.frames[id];
    if (f) candidates.push([(h[0] + f.position[0]) / 2, (h[2] + f.position[2]) / 2]);
  }
  const creaks: Array<{ x: number; z: number; r: number }> = [];
  for (const [x, z] of candidates) {
    if (creaks.length >= 2) break;
    if (surfaceAt(x, z, rug) !== 'wood') continue;
    if (creaks.some((c) => Math.hypot(c.x - x, c.z - z) < 0.8)) continue;
    creaks.push({ x, z, r: 0.35 });
  }
  return { rug, creaks };
}
