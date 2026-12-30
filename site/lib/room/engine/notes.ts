import { Box3, PerspectiveCamera, Raycaster, Vector3, type Mesh, type Object3D } from "three";
import { effectiveFov, type CameraFrame, type Vec3 } from "./camera";

/**
 * Where a prop's note goes, and where the camera may stand to read it.
 *
 * A note is real-world small (about 10 to 15 cm) and sits on a real surface beside its object:
 * pinned flat to the wall when the object hangs on or stands against a wall, standing on the desk
 * (or floor) beside it otherwise. Every spot is tested against the room: flush on the wall, on a
 * level surface, clear of the object and of anything else, and in sight of the reader.
 *
 * Camera poses (for notes, and for the book, CV and screen frames too) are tested the same way:
 * the camera in free space (the occupancy grid), clear of walls and frames, and nothing in the room
 * between it and what it is there to show. A pose that fails is turned and pulled back until one
 * passes; the caller falls back to the prop's authored frame (cameras.json) when none does.
 */

export interface Probe {
  /** Everything solid in the room (static geometry and props). */
  solids: Mesh[];
  /** Occupancy: is a sphere of `r` metres at this point clear? (true when unknown) */
  isFree(x: number, y: number, z: number, r: number): boolean;
}

export interface Placement {
  centre: Vector3;
  /** Facing the reader. */
  normal: Vector3;
  up: Vector3;
  right: Vector3;
  mount: "wall" | "desk" | "air";
  /** +1: the note is on the object's right as the reader sees it; -1 on its left. */
  side: 1 | -1;
}

export interface Sight {
  /** Points that must be on screen and unobstructed. */
  points: Vector3[];
  /** Hits on these do not obstruct (the object itself). */
  own: Set<Object3D>;
  /** Share of `points` that must pass (the object can be partly hidden by its own parts). */
  need: number;
  /** Points that must all pass (the note: none of it hidden). */
  all?: Vector3[];
}

const UP = new Vector3(0, 1, 0);
const ray = new Raycaster();
ray.firstHitOnly = true;
const probeCam = new PerspectiveCamera();
const _v = new Vector3();

/** Tooling: why the last placeNote turned spots down (counts by reason). */
export const placeLog: Record<string, number> = {};
const why = (k: string) => {
  placeLog[k] = (placeLog[k] ?? 0) + 1;
  return false;
};

/** Tooling: why the last solveFrame turned poses down (counts by reason). */
export const solveLog: Record<string, number> = {};

/** Metres the camera keeps from any surface. */
export const CAMERA_CLEARANCE = 0.12;

function firstHit(probe: Probe, from: Vector3, dir: Vector3, far: number, skip?: Set<Object3D>) {
  ray.set(from, dir);
  ray.near = 0;
  ray.far = far;
  if (!skip) return ray.intersectObjects(probe.solids, false)[0] ?? null;
  ray.firstHitOnly = false;
  const hits = ray.intersectObjects(probe.solids, false);
  ray.firstHitOnly = true;
  return hits.find((h) => !skip.has(h.object)) ?? null;
}

/** Can `p` be seen from `eye` (nothing but `own` in the way)? */
export function clearSight(probe: Probe, eye: Vector3, p: Vector3, own: Set<Object3D>, tol = 0.02): boolean {
  const d = _v.copy(p).sub(eye);
  const len = d.length();
  if (len < 1e-4) return true;
  d.divideScalar(len);
  ray.set(eye, d);
  ray.near = 0;
  ray.far = Math.max(0, len - tol);
  for (const h of ray.intersectObjects(probe.solids, false)) {
    if (!own.has(h.object)) return false;
  }
  return true;
}

/** Why a camera frame fails, or null when it is good. */
export function frameFault(frame: CameraFrame, aspect: number, sight: Sight, probe: Probe): string | null {
  const C = new Vector3(...frame.position);
  if (!probe.isFree(C.x, C.y, C.z, CAMERA_CLEARANCE)) return "camera inside or against geometry";
  // nothing right in front of the lens
  const look = new Vector3(...frame.target).sub(C).normalize();
  const near = firstHit(probe, C, look, 0.18);
  if (near && !sight.own.has(near.object)) return "geometry right in front of the camera";
  probeCam.position.copy(C);
  probeCam.fov = effectiveFov(frame.fov, aspect);
  probeCam.aspect = aspect;
  probeCam.near = 0.03;
  probeCam.far = 60;
  probeCam.lookAt(...frame.target);
  probeCam.updateProjectionMatrix();
  probeCam.updateMatrixWorld(true);
  // nothing looming across the picture right at the lens (a curtain, a shelf edge)
  for (const nx of [-0.85, 0, 0.85]) {
    for (const ny of [-0.75, 0, 0.75]) {
      ray.setFromCamera({ x: nx, y: ny } as never, probeCam);
      ray.near = 0;
      // the floor or desk may come close along the bottom edge; nothing else may
      ray.far = ny < 0 ? 0.22 : 0.42;
      const hit = ray.intersectObjects(probe.solids, false)[0];
      if (hit && !sight.own.has(hit.object)) return "geometry looming in the picture";
    }
  }
  let ok = 0;
  for (const p of sight.points) {
    const s = _v.copy(p).project(probeCam);
    if (s.z > 1 || Math.abs(s.x) > 0.97 || Math.abs(s.y) > 0.97) continue;
    if (clearSight(probe, C, p, sight.own)) ok++;
  }
  if (ok < Math.ceil(sight.points.length * sight.need))
    return `target hidden or off screen (${ok}/${sight.points.length} points seen)`;
  for (const p of sight.all ?? []) {
    const s = _v.copy(p).project(probeCam);
    if (s.z > 1 || Math.abs(s.x) > 0.95 || Math.abs(s.y) > 0.9) return "note off screen";
    if (!clearSight(probe, C, p, sight.own, 0.006)) return "note hidden";
  }
  return null;
}

/** A frame `d` from `centre` along `dir` (unit, toward the camera); `shift` moves the centre up the picture. */
export function frameAt(
  centre: Vector3,
  dir: Vector3,
  d: number,
  aspect: number,
  fov: number,
  shift: number,
): CameraFrame {
  const vfov = (effectiveFov(fov, aspect) * Math.PI) / 180;
  const tv = Math.tan(vfov / 2);
  const right = new Vector3().crossVectors(UP, dir);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const upV = new Vector3().crossVectors(dir, right).normalize();
  const C = centre.clone().addScaledVector(dir, d);
  const T = centre.clone().addScaledVector(upV, shift * d * tv);
  return { position: C.toArray() as Vec3, target: T.toArray() as Vec3, fov };
}

/** Distance at which a `w` by `h` region fills `fillW`, `fillH` of the picture. */
export function fitDistance(w: number, h: number, aspect: number, fov: number, fillW: number, fillH: number): number {
  const tv = Math.tan((effectiveFov(fov, aspect) * Math.PI) / 360);
  return Math.max(w / (2 * tv * aspect * fillW), h / (2 * tv * fillH));
}

export function rotateDir(dir: Vector3, yaw: number, pitch: number): Vector3 {
  const out = dir.clone().applyAxisAngle(UP, yaw);
  const right = new Vector3().crossVectors(UP, out).normalize();
  if (pitch) out.applyAxisAngle(right, -pitch);
  // never from below the floor's side, never straight down
  out.y = Math.max(-0.35, Math.min(0.85, out.y));
  return out.normalize();
}

/**
 * The first frame, among turns and pull-backs of the ideal one, that passes frameFault. `make`
 * builds the frame for a direction and a distance scale.
 */
export function solveFrame(
  dir0: Vector3,
  make: (dir: Vector3, scale: number) => CameraFrame,
  aspect: number,
  sight: (frame: CameraFrame) => Sight,
  probe: Probe,
  turns: { yaw: number[]; pitch: number[]; scale: number[] },
): CameraFrame | null {
  for (const k of Object.keys(solveLog)) delete solveLog[k];
  for (const scale of turns.scale) {
    for (const yaw of turns.yaw) {
      for (const pitch of turns.pitch) {
        const f = make(rotateDir(dir0, yaw, pitch), scale);
        const fault = frameFault(f, aspect, sight(f), probe);
        if (!fault) return f;
        const k = fault.replace(/ \(.*/, "");
        solveLog[k] = (solveLog[k] ?? 0) + 1;
      }
    }
  }
  return null;
}

/** Points spread through a box (its middle and its corners drawn halfway in). */
export function boxPoints(box: Box3): Vector3[] {
  const c = box.getCenter(new Vector3());
  const pts = [c.clone()];
  for (let i = 0; i < 8; i++) {
    const p = new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    pts.push(p.lerp(c, 0.5));
  }
  return pts;
}

/** The four corners and the middle of a rectangle, drawn a little in. */
export function rectPoints(p: Placement, w: number, h: number): Vector3[] {
  const out = [p.centre.clone()];
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    out.push(
      p.centre
        .clone()
        .addScaledVector(p.right, a * w * 0.42)
        .addScaledVector(p.up, b * h * 0.42),
    );
  }
  return out;
}

/** A 3 x 3 grid over a rectangle, a little in from its edges. */
export function rectGrid(p: Placement, w: number, h: number, n = 3): Vector3[] {
  const out: Vector3[] = [];
  const steps = Array.from({ length: n }, (_, i) => (n === 1 ? 0 : -0.45 + (0.9 * i) / (n - 1)));
  for (const a of steps)
    for (const b of steps)
      out.push(
        p.centre
          .clone()
          .addScaledVector(p.right, a * w)
          .addScaledVector(p.up, b * h),
      );
  return out;
}

function rectBox(p: Placement, w: number, h: number, depth = 0.01): Box3 {
  const b = new Box3();
  for (const q of rectPoints(p, w / 0.84, h / 0.84)) b.expandByPoint(q);
  return b.expandByScalar(depth);
}

/**
 * A spot for a `w` by `h` note beside `object`, read from `eye`. Tries the wall beside it, then
 * the surface it stands on, then the wall above it; null when nothing in the room has room.
 */
export function placeNote(
  object: { box: Box3; meshes: Mesh[] },
  eye: Vector3,
  w: number,
  h: number,
  probe: Probe,
  /** Last say on a spot that passed (the caller's camera can see it): false tries the next. */
  accept: (p: Placement) => boolean = () => true,
): Placement | null {
  const { box } = object;
  const own = new Set<Object3D>(object.meshes);
  const centre = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const look = centre.clone().sub(eye).setY(0);
  if (look.lengthSq() < 1e-6) look.set(0, 0, -1);
  look.normalize();
  const right = new Vector3().crossVectors(look, UP).normalize();
  const halfAcross = (Math.abs(size.x * right.x) + Math.abs(size.z * right.z)) / 2;
  const halfDeep = (Math.abs(size.x * look.x) + Math.abs(size.z * look.z)) / 2;
  const objectZone = box.clone().expandByScalar(0.012);

  for (const k of Object.keys(placeLog)) delete placeLog[k];
  const good = (p: Placement): boolean => {
    if (rectBox(p, w, h).intersectsBox(objectZone)) return why(`${p.mount}: over the object`);
    // in sight of the reader
    for (const q of rectGrid(p, w, h))
      if (!clearSight(probe, eye, q.clone().addScaledVector(p.normal, 0.004), new Set()))
        return why(`${p.mount}: hidden from the reader`);
    return true;
  };

  // --- the wall behind it (the object hangs there or stands against it) ---
  const from = centre.clone().addScaledVector(look, -halfDeep * 0.2);
  let flatOnWall = false;
  let wallHit = firstHit(probe, from, look, halfDeep * 1.3 + 0.5, own);
  if (!wallHit) {
    // a board or frame flat on the wall (the wall is often cut away behind it): its back is the wall
    ray.set(from, look);
    ray.near = 0;
    ray.far = halfDeep * 1.3 + 0.5;
    ray.firstHitOnly = false;
    const back = ray
      .intersectObjects(object.meshes, false)
      .filter((h) => h.face && Math.abs(h.face.normal.clone().transformDirection(h.object.matrixWorld).y) < 0.25);
    ray.firstHitOnly = true;
    if (back.length && size.y > 0.05 && Math.min(size.x, size.z) < 0.06) {
      wallHit = back[back.length - 1]!;
      flatOnWall = true;
    }
  }
  const wallN = wallHit?.face ? wallHit.face.normal.clone().transformDirection(wallHit.object.matrixWorld) : null;
  if (!wallHit) why("wall: none behind");
  else if (!wallN || Math.abs(wallN.y) >= 0.25) why("wall: not upright");
  if (wallHit && wallN && Math.abs(wallN.y) < 0.25) {
    if (wallN.dot(look) > 0) wallN.negate();
    const n = wallN.setY(0).normalize();
    const wr = new Vector3().crossVectors(UP, n).normalize();
    const plane = wallHit.point.clone();
    if (flatOnWall) {
      // the wall is the back of the object's box
      let behind = 0;
      for (let i = 0; i < 8; i++) {
        const c = new Vector3(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z,
        );
        behind = Math.max(behind, -c.sub(plane).dot(n));
      }
      plane.addScaledVector(n, -behind);
    }
    const onWall = (p: Vector3) => p.clone().sub(n.clone().multiplyScalar(p.clone().sub(plane).dot(n)));
    const flush = (pl: Placement): boolean => {
      for (const q of rectGrid(pl, w, h, 6)) {
        const hit = firstHit(probe, q.clone().addScaledVector(n, 0.05), n.clone().negate(), 0.09);
        if (!hit) return why("wall: no wall under a corner");
        const hn = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : n;
        if (Math.abs(hit.distance - 0.05) > 0.012 || Math.abs(hn.dot(n)) < 0.85) return why("wall: not flush");
      }
      return true;
    };
    const ys = [centre.y, centre.y + 0.04, centre.y - 0.04, box.max.y + 0.03 + h / 2, box.max.y + 0.09 + h / 2];
    for (const y of ys) {
      for (const side of [1, -1] as const) {
        for (const extra of [0.03, 0.07, 0.12]) {
          const across = halfAcross + w / 2 + extra;
          const c = onWall(centre.clone().addScaledVector(wr, side * across))
            .setY(y)
            .addScaledVector(n, 0.003);
          // above the object: centred over it, nudged to the side only if it must
          if (y > box.max.y)
            c.copy(onWall(centre.clone().addScaledVector(wr, side * (extra - 0.03))))
              .setY(y)
              .addScaledVector(n, 0.003);
          const pl: Placement = {
            centre: c,
            normal: n.clone(),
            up: UP.clone(),
            right: wr.clone(),
            mount: "wall",
            side,
          };
          if (flush(pl) && good(pl)) {
            if (accept(pl)) return pl;
            why("wall: no camera sees it");
          }
        }
      }
    }
  }

  // --- standing on the surface the object stands on ---
  const lean = 0.2;
  for (const side of [1, -1] as const) {
    for (const extra of [0.03, 0.07, 0.12]) {
      for (const fwd of [0, 0.04, -0.03]) {
        const base = centre
          .clone()
          .addScaledVector(right, side * (halfAcross + w / 2 + extra))
          .addScaledVector(look, -fwd);
        base.y = box.min.y + 0.25;
        const down = firstHit(probe, base, new Vector3(0, -1, 0), 0.6);
        if (!down?.face) {
          why("desk: nothing below");
          continue;
        }
        const dn = down.face.normal.clone().transformDirection(down.object.matrixWorld);
        if (dn.y < 0.9 || Math.abs(down.point.y - box.min.y) > 0.05) {
          why(
            dn.y < 0.9
              ? "desk: not level"
              : `desk: surface at ${down.point.y.toFixed(2)}, object foot ${box.min.y.toFixed(2)}`,
          );
          continue;
        }
        // level under all of its foot
        let level = true;
        for (const a of [-1, 1]) {
          const q = down.point
            .clone()
            .addScaledVector(right, a * w * 0.45)
            .setY(down.point.y + 0.1);
          const d2 = firstHit(probe, q, new Vector3(0, -1, 0), 0.2);
          if (!d2 || Math.abs(d2.point.y - down.point.y) > 0.008) level = false;
        }
        if (!level) {
          why("desk: uneven");
          continue;
        }
        const toEye = eye.clone().sub(down.point).setY(0).normalize();
        const n = toEye.clone().multiplyScalar(Math.cos(lean)).addScaledVector(UP, Math.sin(lean)).normalize();
        const r = new Vector3().crossVectors(UP, n).normalize();
        const u = new Vector3().crossVectors(n, r).normalize();
        const c = down.point
          .clone()
          .addScaledVector(u, h / 2 + 0.002)
          .addScaledVector(n, 0.002);
        const pl: Placement = { centre: c, normal: n, up: u, right: r, mount: "desk", side };
        // nothing where it stands: across its face and just behind it
        let clear = true;
        for (const q of rectGrid(pl, w, h, 5)) {
          if (firstHit(probe, q.clone().addScaledVector(n, 0.02), n.clone().negate(), 0.05)) clear = false;
        }
        // and nothing standing just in front of its foot
        for (const a of [-0.45, 0, 0.45]) {
          const f = down.point
            .clone()
            .addScaledVector(r, a * w)
            .setY(down.point.y + 0.015);
          if (firstHit(probe, f, toEye, 0.12)) clear = false;
        }
        if (!clear) why("desk: something there");
        else if (good(pl)) {
          if (accept(pl)) return pl;
          why("desk: no camera sees it");
        }
      }
    }
  }
  // --- a wall just beside it (the object stands out from the wall, next to it) ---
  for (const side of [1, -1] as const) {
    for (const extra of [0.04, 0.1, 0.18]) {
      for (const y of [centre.y, box.max.y - h / 2, box.max.y + 0.03 + h / 2]) {
        const from2 = centre
          .clone()
          .addScaledVector(right, side * (halfAcross + w / 2 + extra))
          .setY(y);
        const hit = firstHit(probe, from2, look, 0.9, own);
        const hn = hit?.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
        if (!hit || !hn || Math.abs(hn.y) > 0.2) {
          why("side wall: none");
          continue;
        }
        if (hn.dot(look) > 0) hn.negate();
        const n = hn.setY(0).normalize();
        if (n.dot(look) > -0.5) {
          why("side wall: turned away");
          continue;
        }
        const wr = new Vector3().crossVectors(UP, n).normalize();
        const pl: Placement = {
          centre: hit.point.clone().addScaledVector(n, 0.003),
          normal: n,
          up: UP.clone(),
          right: wr,
          mount: "wall",
          side,
        };
        let flush = true;
        for (const q of rectGrid(pl, w, h, 6)) {
          const f = firstHit(probe, q.clone().addScaledVector(n, 0.05), n.clone().negate(), 0.09);
          if (!f || Math.abs(f.distance - 0.053) > 0.006) flush = false;
        }
        if (!flush) {
          why("side wall: not flush");
          continue;
        }
        if (good(pl)) {
          if (accept(pl)) return pl;
          why("side wall: no camera sees it");
        }
      }
    }
  }

  // --- on the object's own front (a cabinet, a drawer): stuck flat to it, clear of its middle ---
  const toObj = centre.clone().sub(eye).normalize();
  ray.set(eye, toObj);
  ray.near = 0;
  ray.far = eye.distanceTo(centre) + 0.5;
  ray.firstHitOnly = false;
  const front = ray.intersectObjects(object.meshes, false)[0];
  ray.firstHitOnly = true;
  const fn = front?.face ? front.face.normal.clone().transformDirection(front.object.matrixWorld) : null;
  if (front && fn && Math.abs(fn.y) < 0.25) {
    if (fn.dot(toObj) > 0) fn.negate();
    const n = fn.setY(0).normalize();
    const fr = new Vector3().crossVectors(UP, n).normalize();
    const halfW = (Math.abs(size.x * fr.x) + Math.abs(size.z * fr.z)) / 2;
    for (const fy of [0.3, -0.3, 0]) {
      for (const fx of [0.32, -0.32]) {
        const c = front.point.clone().setY(centre.y + fy * size.y);
        c.addScaledVector(fr, fx * 2 * halfW).addScaledVector(n, 0.002);
        const pl: Placement = {
          centre: c,
          normal: n.clone(),
          up: UP.clone(),
          right: fr.clone(),
          mount: "wall",
          side: fx > 0 ? 1 : -1,
        };
        // flat under all of it: no handle, plate or lock through the paper
        let flush = true;
        for (const q of rectGrid(pl, w * 1.08, h * 1.08, 8)) {
          const hit = firstHit(probe, q.clone().addScaledVector(n, 0.04), n.clone().negate(), 0.07);
          if (!hit || !own.has(hit.object) || Math.abs(hit.distance - 0.042) > 0.004) flush = false;
        }
        if (!flush) {
          why("front: not flush");
          continue;
        }
        let seen = true;
        for (const q of rectGrid(pl, w, h))
          if (!clearSight(probe, eye, q.clone().addScaledVector(n, 0.004), new Set())) seen = false;
        if (seen && accept(pl)) return pl;
        why("front: hidden from the reader");
      }
    }
  }
  return null;
}
