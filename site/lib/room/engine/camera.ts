import { MathUtils, Vector3, type Box3 } from 'three';
/**
 * Camera frames (asset contract: gl/cameras.json) and the helpers around them. The camera itself
 * is driven by WalkRig (walk.ts): free look, walking, and flights between poses.
 */

export type Vec3 = [number, number, number];

export interface OrbitLimits {
  /** Radians, relative to the frame's own azimuth. */
  azimuth?: [number, number];
  /** Radians, relative to the frame's own polar angle. */
  polar?: [number, number];
  /** Metres from the target, absolute. */
  distance?: [number, number];
}

export interface CameraFrame {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees at 16:9. */
  fov: number;
  limits?: OrbitLimits;
}

export interface CamerasFile {
  home: CameraFrame;
  frames: Record<string, CameraFrame>;
}

export const HOME_FRAME = 'home';


type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number');
const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number');

function normalizeFrame(raw: unknown): CameraFrame | null {
  if (!isObj(raw) || !isVec3(raw.position) || !isVec3(raw.target)) return null;
  const frame: CameraFrame = {
    position: raw.position,
    target: raw.target,
    fov: typeof raw.fov === 'number' ? raw.fov : 45,
  };
  if (isObj(raw.limits)) {
    const l = raw.limits;
    frame.limits = {
      azimuth: isPair(l.azimuth) ? l.azimuth : undefined,
      polar: isPair(l.polar) ? l.polar : undefined,
      distance: isPair(l.distance) ? l.distance : undefined,
    };
  }
  return frame;
}

export function normalizeCameras(json: unknown): CamerasFile | null {
  if (!isObj(json)) return null;
  const home = normalizeFrame(json.home);
  if (!home) return null;
  const frames: Record<string, CameraFrame> = {};
  if (isObj(json.frames)) {
    for (const [id, raw] of Object.entries(json.frames)) {
      const f = normalizeFrame(raw);
      if (f) frames[id] = f;
    }
  }
  return { home, frames };
}

/**
 * Portrait landing: a phone cannot show the 16:9 picture, and holding its horizontal view would
 * spread the room over a sliver at the bottom (the vertical view would have to be about 120
 * degrees). From aspect 1 down to PORTRAIT.at the horizontal view narrows toward PORTRAIT.hFov
 * (degrees) and the landing view turns by PORTRAIT.yaw so the window, the desk and the lamp fill
 * the screen; the rest of the room is a swipe away.
 */
export const PORTRAIT = {
  /** Aspect at which the full portrait framing applies (390 x 844 is 0.46). */
  at: 0.56,
  /** Horizontal field of view there, degrees. */
  hFov: 46,
  /** Turn of the landing view toward the window side, degrees (positive = to the left). */
  yaw: 5,
  /** Tilt of the landing view downward, degrees: keeps the lattice above the ceiling line to a strip. */
  pitch: 9,
} as const;

/** Share (0..1) of the portrait framing at this aspect. */
function portraitShare(aspect: number): number {
  return aspect >= 1 ? 0 : Math.min(1, (1 - aspect) / (1 - PORTRAIT.at));
}

/** Frames are authored at 16:9; narrower windows widen the vertical FOV to keep the same horizontal view. */
export function effectiveFov(fov16x9: number, aspect: number): number {
  const ref = 16 / 9;
  if (aspect >= ref) return fov16x9;
  const h = 2 * Math.atan(Math.tan(MathUtils.degToRad(fov16x9) / 2) * ref);
  const held = MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / aspect));
  const k = portraitShare(aspect);
  if (k <= 0) return held;
  // portrait: the horizontal view narrows toward PORTRAIT.hFov
  const hp = MathUtils.degToRad(PORTRAIT.hFov);
  const hNow = Math.atan(Math.tan(MathUtils.degToRad(held) / 2) * aspect) * 2;
  const hMix = hNow + (hp - hNow) * k;
  return MathUtils.radToDeg(2 * Math.atan(Math.tan(hMix / 2) / aspect));
}

/** The landing frame for this aspect: the authored home, turned a little toward the window side in portrait. */
export function homeForAspect(home: CameraFrame, aspect: number): CameraFrame {
  const k = portraitShare(aspect);
  if (k <= 0) return home;
  const [px, , pz] = home.position;
  const dx = home.target[0] - px;
  const dz = home.target[2] - pz;
  const a = MathUtils.degToRad(PORTRAIT.yaw) * k;
  // turn to the left about +y (left of the view direction): rotate (dx, dz) by +a
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const tx = px + dx * c + dz * sn;
  const tz = pz - dx * sn + dz * c;
  // and down: the view's pitch drops by PORTRAIT.pitch (the distance to the target is kept)
  const dy = home.target[1] - home.position[1];
  const len = Math.hypot(dx, dy, dz);
  const pitch = Math.asin(dy / len) - MathUtils.degToRad(PORTRAIT.pitch) * k;
  const flat = Math.hypot(tx - px, tz - pz) || 1;
  const ty = home.position[1] + Math.sin(pitch) * len;
  const f = (Math.cos(pitch) * len) / flat;
  return { ...home, target: [px + (tx - px) * f, ty, pz + (tz - pz) * f] };
}

/** A frame that looks at `box` from the side `from` is on. Used when cameras.json lacks one. */
export function frameAround(box: Box3, from: Vector3, fov = 40): CameraFrame {
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const radius = Math.max(0.05, size.length() / 2);
  const dist = MathUtils.clamp((radius / Math.sin(MathUtils.degToRad(fov) / 2)) * 1.8, 0.55, 2.4);
  const dir = from.clone().sub(center);
  dir.y = Math.max(dir.y, 0.25 * Math.hypot(dir.x, dir.z)); // look slightly down
  dir.normalize();
  const pos = center.clone().addScaledVector(dir, dist);
  return { position: pos.toArray() as Vec3, target: center.toArray() as Vec3, fov };
}

/** A three-quarter view into the room corner for scenes that ship without cameras.json. */
export function defaultHomeFor(box: Box3): CameraFrame {
  const min = box.min;
  const max = box.max;
  const size = box.getSize(new Vector3());
  return {
    position: [max.x - size.x * 0.12, Math.min(max.y, min.y + 1.55), min.z + size.z * 0.12],
    target: [min.x + size.x * 0.3, min.y + Math.min(size.y * 0.4, 1.0), max.z - size.z * 0.3],
    fov: 50,
  };
}

