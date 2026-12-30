import { Box3, type Object3D } from "three";
import type { CamerasFile } from "../engine/camera";
import { surfaceAt, type FloorRect } from "./steps";

/**
 * The floor as the feet know it: the rug's footprint (soft steps) and one fixed creaky board on
 * the bare wood, halfway from the landing spot to the window (or the next prop that lands on wood).
 * Fixed, so it feels like this floor rather than chance; quiet, so it never startles.
 */
export function floorPlan(
  root: Object3D,
  cameras: CamerasFile,
): { rug: FloorRect | null; creaks: Array<{ x: number; z: number; r: number }> } {
  let rug: FloorRect | null = null;
  const node = root.getObjectByName("rug");
  if (node) {
    const b = new Box3().setFromObject(node);
    if (!b.isEmpty()) rug = { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z };
  }
  const h = cameras.home.position;
  const candidates: Array<[number, number]> = [];
  for (const id of ["window", "books", "tv", "lamp", "mug"]) {
    const f = cameras.frames[id];
    if (f) candidates.push([(h[0] + f.position[0]) / 2, (h[2] + f.position[2]) / 2]);
  }
  const creaks: Array<{ x: number; z: number; r: number }> = [];
  for (const [x, z] of candidates) {
    if (creaks.length >= 1) break;
    if (surfaceAt(x, z, rug) !== "wood") continue;
    if (creaks.some((c) => Math.hypot(c.x - x, c.z - z) < 0.8)) continue;
    creaks.push({ x, z, r: 0.35 });
  }
  return { rug, creaks };
}
