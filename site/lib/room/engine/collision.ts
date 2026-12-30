/**
 * Walking collision: 2D, in the floor plane (glTF x and z, metres). The visitor is a circle that
 * stays inside the room rectangle and out of every furniture footprint. Nothing here knows about
 * three.js, so it can be unit-tested from node.
 *
 * The footprints come from `/room/gl/collision.json` when the asset set has one (room-src writes
 * it; schema below). Otherwise the built-in table, measured against the room.glb of 2026-11-18.
 *
 *   { "room": { "x": [0, 3.9], "z": [-3.6, 0] },
 *     "boxes": [ { "id": "desk_long", "x": [min, max], "z": [min, max], "top": 0.75 } ] }
 */
import fallback from "../collision.fallback.json";

export type Range = [number, number];

export interface CollisionBox {
  id: string;
  x: Range;
  z: Range;
  /** Height of the top surface, metres; informational (a box blocks at any height). */
  top?: number;
}

export interface CollisionMap {
  room: { x: Range; z: Range };
  boxes: CollisionBox[];
}

/** Player radius, metres. */
export const PLAYER_RADIUS = 0.25;

const isRange = (v: unknown): v is Range =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n)) && v[0] <= v[1];

/** Validates a collision.json; null when it is missing or malformed (the caller falls back). */
export function normalizeCollision(json: unknown): CollisionMap | null {
  if (typeof json !== "object" || json === null) return null;
  const j = json as { room?: { x?: unknown; z?: unknown }; boxes?: unknown };
  if (!j.room || !isRange(j.room.x) || !isRange(j.room.z) || !Array.isArray(j.boxes)) return null;
  const boxes: CollisionBox[] = [];
  for (const b of j.boxes as Array<Record<string, unknown>>) {
    if (!b || !isRange(b.x) || !isRange(b.z)) continue;
    boxes.push({
      id: typeof b.id === "string" ? b.id : `box${boxes.length}`,
      x: b.x,
      z: b.z,
      top: typeof b.top === "number" ? b.top : undefined,
    });
  }
  return { room: { x: j.room.x, z: j.room.z }, boxes };
}

/** Is the circle at (x, z) inside the room and clear of every box? (No pushing.) */
function free(map: CollisionMap, x: number, z: number, r: number): boolean {
  if (x < map.room.x[0] + r - 1e-9 || x > map.room.x[1] - r + 1e-9) return false;
  if (z < map.room.z[0] + r - 1e-9 || z > map.room.z[1] - r + 1e-9) return false;
  for (const b of map.boxes) {
    const dx = x - Math.min(Math.max(x, b.x[0]), b.x[1]);
    const dz = z - Math.min(Math.max(z, b.z[0]), b.z[1]);
    if (dx * dx + dz * dz < r * r - 1e-9) return false;
  }
  return true;
}

/**
 * Pushes the point (x, z) out of everything it overlaps, in place. Returns true when it moved.
 * A few passes settle corners where a box meets a wall.
 */
export function resolve(map: CollisionMap, p: { x: number; z: number }, r = PLAYER_RADIUS): boolean {
  const x0 = p.x;
  const z0 = p.z;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    const rx = map.room.x;
    const rz = map.room.z;
    const cx = Math.min(Math.max(p.x, rx[0] + r), rx[1] - r);
    const cz = Math.min(Math.max(p.z, rz[0] + r), rz[1] - r);
    if (cx !== p.x || cz !== p.z) {
      p.x = cx;
      p.z = cz;
      moved = true;
    }
    for (const b of map.boxes) {
      const nx = Math.min(Math.max(p.x, b.x[0]), b.x[1]);
      const nz = Math.min(Math.max(p.z, b.z[0]), b.z[1]);
      const dx = p.x - nx;
      const dz = p.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      moved = true;
      if (d2 > 1e-12) {
        const d = Math.sqrt(d2);
        p.x = nx + (dx / d) * r;
        p.z = nz + (dz / d) * r;
      } else {
        // the centre is inside the box: out through the nearest face that leaves the circle on free
        // floor. (The nearest face can lead into a wall or another box: the footprints touch the
        // room walls and each other, so a blind choice could resolve to a point outside the room.)
        const outs = [
          [p.x - b.x[0], -1, 0],
          [b.x[1] - p.x, 1, 0],
          [p.z - b.z[0], 0, -1],
          [b.z[1] - p.z, 0, 1],
        ].sort((a, c) => a[0]! - c[0]!);
        const px = p.x;
        const pz = p.z;
        let pick = outs[0]!;
        for (const o of outs) {
          if (free(map, px + o[1]! * (o[0]! + r), pz + o[2]! * (o[0]! + r), r)) {
            pick = o;
            break;
          }
        }
        p.x = px + pick[1]! * (pick[0]! + r);
        p.z = pz + pick[2]! * (pick[0]! + r);
      }
    }
    if (!moved) break;
  }
  if (!free(map, p.x, p.z, r)) nearestFree(map, x0, z0, r, p);
  return p.x !== x0 || p.z !== z0;
}

/**
 * Last resort for a point the local pushes could not settle (a spot inside a footprint that touches
 * a wall or another footprint, where every single push leads into something else): the nearest
 * free point on the lattice of the inflated faces. Rare, so the cost does not matter.
 */
function nearestFree(map: CollisionMap, x0: number, z0: number, r: number, out: { x: number; z: number }): void {
  const xs = [x0, map.room.x[0] + r, map.room.x[1] - r];
  const zs = [z0, map.room.z[0] + r, map.room.z[1] - r];
  for (const b of map.boxes) {
    xs.push(b.x[0] - r, b.x[1] + r);
    zs.push(b.z[0] - r, b.z[1] + r);
  }
  let best = Infinity;
  for (const x of xs) {
    for (const z of zs) {
      const d = (x - x0) ** 2 + (z - z0) ** 2;
      if (d < best && free(map, x, z, r)) {
        best = d;
        out.x = x;
        out.z = z;
      }
    }
  }
}

/** Is (x, z) a place the visitor can stand? */
export function standable(map: CollisionMap, x: number, z: number, r = PLAYER_RADIUS): boolean {
  const p = { x, z };
  return !resolve(map, p, r);
}

/** Built-in footprints (lib/room/collision.fallback.json, also served by sync:room when room-src has none). */
export const FALLBACK_COLLISION: CollisionMap = normalizeCollision(fallback)!;
