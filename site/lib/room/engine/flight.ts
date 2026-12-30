/**
 * Camera flight maths (T-606), free of three.js so it can be unit-tested from node
 * (scripts/room/flight.test.mjs). Everything is a function of elapsed seconds.
 *
 * A flight is a quadratic Bezier for the camera position (the control point bends the path
 * around furniture), a yaw/pitch turn along the shorter arc with a level horizon, and a field of
 * view change, all on one easing curve: a soft start and a longer settle, like a hand on a
 * camera. Interrupting a flight starts the next one from the pose the camera is in and carries
 * the old velocity out over a fraction of a second, so there is neither a jump nor a dead stop.
 */

export type V3 = [number, number, number];

export const FLIGHT_MIN_S = 0.7;
export const FLIGHT_MAX_S = 1.4;

/** Where the easing turns from speeding up (quadratic) to settling (cubic). */
const EASE_KNEE = 0.42;
const EASE_B = 1 / ((1 - EASE_KNEE) ** 2 * (1 + 0.5 * EASE_KNEE));
const EASE_A = (3 * EASE_B * (1 - EASE_KNEE) ** 2) / (2 * EASE_KNEE);

/** 0..1 -> 0..1, velocity zero at both ends and continuous at the knee. */
export function easeFlight(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < EASE_KNEE ? EASE_A * t * t : 1 - EASE_B * (1 - t) ** 3;
}

/**
 * Seconds for a move: `distance` in metres along the path, `turn` in radians of view rotation,
 * `fovDelta` in degrees. A nudge between neighbours takes 0.7 s, across the room 1.4 s.
 * A move that changes nothing takes no time.
 */
export function flightDuration(distance: number, turn = 0, fovDelta = 0): number {
  const travel = Math.abs(distance) + 0.55 * Math.abs(turn) + 0.02 * Math.abs(fovDelta);
  if (travel < 0.004) return 0;
  return Math.min(FLIGHT_MAX_S, Math.max(FLIGHT_MIN_S, 0.62 + 0.3 * travel));
}

export function bezier(a: V3, c: V3, b: V3, t: number, out: V3 = [0, 0, 0]): V3 {
  const u = 1 - t;
  const wa = u * u;
  const wc = 2 * u * t;
  const wb = t * t;
  out[0] = wa * a[0] + wc * c[0] + wb * b[0];
  out[1] = wa * a[1] + wc * c[1] + wb * b[1];
  out[2] = wa * a[2] + wc * c[2] + wb * b[2];
  return out;
}

export const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function bezierLength(a: V3, c: V3, b: V3, steps = 16): number {
  let len = 0;
  let prev: V3 = [a[0], a[1], a[2]];
  for (let i = 1; i <= steps; i++) {
    const p = bezier(a, c, b, i / steps);
    len += dist(prev, p);
    prev = p;
  }
  return len;
}

/** Signed difference b - a wrapped to (-pi, pi]: the shorter way round. */
export function shortestAngle(from: number, to: number): number {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Yaw about +Y (0 looks along -Z, like a three.js camera) and pitch (up positive) of a direction. */
export function yawPitch(dx: number, dy: number, dz: number): { yaw: number; pitch: number } {
  const h = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, h) };
}

export function directionFrom(yaw: number, pitch: number, out: V3 = [0, 0, 0]): V3 {
  const c = Math.cos(pitch);
  out[0] = -Math.sin(yaw) * c;
  out[1] = Math.sin(pitch);
  out[2] = -Math.cos(yaw) * c;
  return out;
}

/**
 * What is left of an interrupted move: an offset that starts at 0 with slope `v0` (so the
 * velocity is continuous at the hand-over) and is back at 0, with slope 0, after `tau` seconds.
 */
export function carry(v0: number, t: number, tau: number): number {
  if (tau <= 0 || t >= tau || t <= 0) return 0;
  const u = t / tau;
  return v0 * tau * u * (1 - u) * (1 - u);
}

// ---------------------------------------------------------------------------
// Occupancy: a coarse voxel picture of the room, for keeping flights out of furniture

export class Occupancy {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly data: Uint8Array;
  readonly min: V3;
  readonly cell: number;
  filled = 0;

  constructor(min: V3, max: V3, cell: number) {
    this.min = [min[0], min[1], min[2]];
    this.cell = cell;
    this.nx = Math.max(1, Math.ceil((max[0] - min[0]) / cell));
    this.ny = Math.max(1, Math.ceil((max[1] - min[1]) / cell));
    this.nz = Math.max(1, Math.ceil((max[2] - min[2]) / cell));
    this.data = new Uint8Array(this.nx * this.ny * this.nz);
  }

  mark(x: number, y: number, z: number): void {
    const i = Math.floor((x - this.min[0]) / this.cell);
    const j = Math.floor((y - this.min[1]) / this.cell);
    const k = Math.floor((z - this.min[2]) / this.cell);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return;
    const n = (k * this.ny + j) * this.nx + i;
    if (!this.data[n]) {
      this.data[n] = 1;
      this.filled += 1;
    }
  }

  /** Marks every cell a triangle passes through (sampled at half a cell). */
  markTriangle(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
  ): void {
    const longest = Math.max(
      Math.hypot(bx - ax, by - ay, bz - az),
      Math.hypot(cx - ax, cy - ay, cz - az),
      Math.hypot(cx - bx, cy - by, cz - bz),
    );
    const n = Math.max(1, Math.ceil(longest / (this.cell * 0.5)));
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      for (let j = 0; j <= n - i; j++) {
        const v = j / n;
        const w = 1 - u - v;
        this.mark(w * ax + u * bx + v * cx, w * ay + u * by + v * cy, w * az + u * bz + v * cz);
      }
    }
  }

  /** True when the straight line from o to t, stopping `stopShort` metres before t, crosses no filled cell. */
  segmentFree(ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, stopShort = 0): boolean {
    const len = Math.hypot(tx - ox, ty - oy, tz - oz);
    const reach = len - stopShort;
    if (reach <= 0) return true;
    const n = Math.ceil(reach / (this.cell * 0.5));
    for (let i = 0; i <= n; i++) {
      const k = ((i / n) * reach) / len;
      if (!this.isFree(ox + (tx - ox) * k, oy + (ty - oy) * k, oz + (tz - oz) * k)) return false;
    }
    return true;
  }

  /** True when no filled cell lies within `radius` of the point. Outside the grid counts as free. */
  isFree(x: number, y: number, z: number, radius = 0): boolean {
    const c = this.cell;
    const fx = (x - this.min[0]) / c;
    const fy = (y - this.min[1]) / c;
    const fz = (z - this.min[2]) / c;
    const r = radius / c;
    const i0 = Math.max(0, Math.floor(fx - r));
    const i1 = Math.min(this.nx - 1, Math.floor(fx + r));
    const j0 = Math.max(0, Math.floor(fy - r));
    const j1 = Math.min(this.ny - 1, Math.floor(fy + r));
    const k0 = Math.max(0, Math.floor(fz - r));
    const k1 = Math.min(this.nz - 1, Math.floor(fz + r));
    const r2 = r * r;
    for (let k = k0; k <= k1; k++) {
      // distance from the point to the nearest part of the cell, per axis
      const dz = fz < k ? k - fz : fz > k + 1 ? fz - (k + 1) : 0;
      for (let j = j0; j <= j1; j++) {
        const dy = fy < j ? j - fy : fy > j + 1 ? fy - (j + 1) : 0;
        const row = (k * this.ny + j) * this.nx;
        for (let i = i0; i <= i1; i++) {
          if (!this.data[row + i]) continue;
          const dx = fx < i ? i - fx : fx > i + 1 ? fx - (i + 1) : 0;
          if (dx * dx + dy * dy + dz * dz <= r2) return false;
        }
      }
    }
    return true;
  }
}

// ---------------------------------------------------------------------------
// Path planning

export type FreeTest = (x: number, y: number, z: number, radius: number) => boolean;

export interface PathOptions {
  /** Clearance kept from geometry in the middle of the move, metres. */
  clearance?: number;
  /**
   * Samples closer than this to either end are not tested: the ends are poses the asset pipeline
   * validated (or a point on a path already being flown), often centimetres from a prop.
   */
  endMargin?: number;
  /** Sample spacing along the path, metres. */
  step?: number;
}

export interface PathPlan {
  control: V3;
  /** Samples that failed the clearance test (0 = a clear path). */
  blocked: number;
  /** 0 = the straight line; otherwise which detour was taken. */
  candidate: number;
}

/** Samples of the path a..b (control c) that are not free. */
export function blockedSamples(a: V3, c: V3, b: V3, isFree: FreeTest, opts: PathOptions = {}): number {
  const clearance = opts.clearance ?? 0.14;
  const endMargin = opts.endMargin ?? 0.16;
  const step = opts.step ?? 0.04;
  const n = Math.max(4, Math.ceil(bezierLength(a, c, b, 8) / step));
  const p: V3 = [0, 0, 0];
  let blocked = 0;
  for (let i = 1; i < n; i++) {
    bezier(a, c, b, i / n, p);
    const d = Math.min(dist(p, a), dist(p, b));
    if (d < endMargin) continue;
    // the clearance grows from nothing at the ends to its full value
    if (!isFree(p[0], p[1], p[2], Math.min(clearance, (d - endMargin) * 0.6))) blocked += 1;
  }
  return blocked;
}

const DETOURS = [0.35, 0.7, 1.1, 1.6];
const BENDS = [0.3, 0.55, 0.85];
const APPROACH = [0.45, 0.8];
const R2 = Math.SQRT1_2;
/** Directions to leave or reach an end along: up first, then level, then the diagonals, down last. */
const AROUND: readonly V3[] = [
  [0, 1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [R2, R2, 0],
  [-R2, R2, 0],
  [0, R2, R2],
  [0, R2, -R2],
  [R2, 0, R2],
  [R2, 0, -R2],
  [-R2, 0, R2],
  [-R2, 0, -R2],
  [0, -1, 0],
];

/** Control points to try for a -> b, gentlest first. The first is the straight line. */
export function pathCandidates(a: V3, b: V3, safe: readonly V3[]): V3[] {
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const out: V3[] = [mid];
  // toward open air in the middle of the room
  for (const k of DETOURS)
    for (const s of safe)
      out.push([mid[0] + k * (s[0] - mid[0]), mid[1] + k * (s[1] - mid[1]), mid[2] + k * (s[2] - mid[2])]);
  // over, or round either side
  const len = dist(a, b);
  const hx = b[0] - a[0];
  const hz = b[2] - a[2];
  const h = Math.hypot(hx, hz) || 1;
  const side: V3 = [-hz / h, 0, hx / h];
  for (const k of BENDS) {
    const d = k * len;
    out.push([mid[0], mid[1] + d, mid[2]]);
    for (const sgn of [1, -1]) {
      out.push([mid[0] + sgn * side[0] * d, mid[1], mid[2] + sgn * side[2] * d]);
      out.push([mid[0] + sgn * side[0] * d * R2, mid[1] + d * R2, mid[2] + sgn * side[2] * d * R2]);
    }
  }
  // arrive at (or leave) an end along one direction: for a pose tucked in beside furniture
  const reach = Math.min(1.2, Math.max(0.3, len));
  for (const k of APPROACH) {
    for (const end of [b, a])
      for (const d of AROUND)
        out.push([end[0] + d[0] * reach * k, end[1] + d[1] * reach * k, end[2] + d[2] * reach * k]);
  }
  return out;
}

/**
 * Chooses the control point of the move a -> b: the straight line when it is clear, otherwise
 * the first clear candidate of pathCandidates (a bend toward one of the `safe` points, open air
 * in the middle of the room; then over or round; then in along a free direction at one end).
 * Failing all of them, the least blocked.
 */
export function planPath(a: V3, b: V3, safe: readonly V3[], isFree: FreeTest | null, opts: PathOptions = {}): PathPlan {
  const candidates = pathCandidates(a, b, safe);
  if (!isFree) return { control: candidates[0]!, blocked: 0, candidate: 0 };
  let best: PathPlan | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const blocked = blockedSamples(a, candidates[i]!, b, isFree, opts);
    if (blocked === 0) return { control: candidates[i]!, blocked, candidate: i };
    if (!best || blocked < best.blocked) best = { control: candidates[i]!, blocked, candidate: i };
  }
  return best!;
}
