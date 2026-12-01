import { Box3, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { Occupancy, type V3 } from './flight';

/** Voxel edge, metres: fine enough to tell the gap between the desk and the shelf above it. */
export const CELL = 0.07;
/** Triangles voxelised per slice (about 3 ms on a laptop). */
const SLICE_TRIANGLES = 12000;

function solid(mesh: Mesh): boolean {
  if (!mesh.visible || !mesh.geometry?.getAttribute('position')) return false;
  if (mesh.userData.noClearance) return false;
  if (mesh.name === 'sky_backdrop' || mesh.parent?.name === 'sky_backdrop') return false;
  const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[];
  // glass, glow and steam are not things a camera can bump into
  return !mats.some((m) => m.transparent);
}

/**
 * Fills a voxel picture of everything solid under `root`, in idle-time slices so no frame
 * waits on it. Resolves with the grid (or null if aborted). Until then flights go straight.
 */
export function buildOccupancy(root: Object3D, signal: AbortSignal): Promise<Occupancy | null> {
  const meshes: Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if ((o as Mesh).isMesh && solid(o as Mesh)) meshes.push(o as Mesh);
  });
  const bounds = new Box3();
  for (const m of meshes) bounds.expandByObject(m);
  if (bounds.isEmpty()) return Promise.resolve(null);
  const grid = new Occupancy(bounds.min.toArray() as V3, bounds.max.toArray() as V3, CELL);

  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let meshIndex = 0;
  let tri = 0;

  const slice = (): boolean => {
    let budget = SLICE_TRIANGLES;
    while (meshIndex < meshes.length && budget > 0) {
      const mesh = meshes[meshIndex]!;
      const pos = mesh.geometry.getAttribute('position');
      const index = mesh.geometry.index;
      const count = Math.floor((index ? index.count : pos.count) / 3);
      const end = Math.min(count, tri + budget);
      for (; tri < end; tri++) {
        const i0 = index ? index.getX(tri * 3) : tri * 3;
        const i1 = index ? index.getX(tri * 3 + 1) : tri * 3 + 1;
        const i2 = index ? index.getX(tri * 3 + 2) : tri * 3 + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
        grid.markTriangle(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        budget -= 1;
      }
      if (tri >= count) {
        meshIndex += 1;
        tri = 0;
      }
    }
    return meshIndex >= meshes.length;
  };

  return new Promise((resolve) => {
    const idle = typeof window.requestIdleCallback === 'function';
    const next = () => {
      if (signal.aborted) return resolve(null);
      if (slice()) return resolve(grid);
      if (idle) window.requestIdleCallback(next, { timeout: 400 });
      else window.setTimeout(next, 30);
    };
    next();
  });
}
