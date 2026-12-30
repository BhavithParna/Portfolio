import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from "three";
import { HOME_FRAME, effectiveFov, homeForAspect, type CameraFrame, type CamerasFile, type Vec3 } from "./camera";
import { FALLBACK_COLLISION, resolve, type CollisionMap } from "./collision";
import {
  bezier,
  bezierLength,
  carry,
  directionFrom,
  easeFlight,
  flightDuration,
  shortestAngle,
  yawPitch,
  type V3,
} from "./flight";

/**
 * The visitor's eyes: look around freely, walk, and fly to the camera frames of cameras.json.
 * Replaces the constrained orbit rig of the Vite build. No pointer lock: the cursor stays free,
 * so props stay hoverable and clickable.
 *
 *   drag (mouse or one finger)   look: yaw free, pitch clamped. A press that moves less than
 *                                WALK.dragPx is a click/tap (opts.onTap).
 *   W A S D / arrow keys         walk on the floor plane at eye height, against collision.ts.
 *   walkTo(x, z)                 walk to a floor point (the engine calls it for a tap on the floor).
 *   flyToFrame(id)               a flight (flight.ts maths) to a frame; arriving at a prop or zone
 *                                frame the rig is in 'frame' mode: drag looks around a little.
 *   flyToPose(pose)              a flight back to a standing pose (where the visitor was).
 *
 * The landing pose is the `home` frame with its own field of view (39.8 degrees at 16:9). The
 * view widens to WALK.fov once the visitor starts walking. While the visitor is untouched at home,
 * the camera leans a little toward the cursor, as the old rig did.
 *
 * Everything runs on elapsed seconds passed to update(dt); nothing allocates per frame.
 */

/** ===== TUNE HERE ===== */
export const WALK = {
  /** Eye height, metres (the home frame's camera height). */
  eyeHeight: 1.58,
  /** Vertical field of view while walking, degrees at 16:9. */
  fov: 55,
  /** Walking speed, m/s, and how fast it is reached (1/s). */
  speed: 1.5,
  accel: 9,
  /** How quickly the field of view and the eye height settle (1/s). */
  fovRate: 2.6,
  heightRate: 4,
  /** Look: radians per CSS pixel of drag is this times the vertical field of view over the height. */
  lookGain: 1.0,
  /** How quickly the view follows the drag (1/s). */
  lookRate: 16,
  pitchLimit: 1.2,
  /** Drag threshold, CSS pixels: less is a click. */
  dragPx: 5,
  /** At a prop or zone frame: how far drag may turn from the frame's own direction (yaw, pitch). */
  frameLook: [0.45, 0.3] as const,
  /** Cursor lean while idle at home, radians at the window edge. */
  lean: { azimuth: 0.045, polar: 0.025 },
} as const;

export interface Pose {
  position: Vec3;
  yaw: number;
  pitch: number;
  /** Field of view, degrees at 16:9. */
  fov: number;
}

/** Where the visitor rests: standing somewhere (`home` = untouched at the landing pose), or at a frame. */
export type Rest = { kind: "walk"; pose: Pose; home: boolean } | { kind: "frame"; frameId: string };

export interface WalkRigOptions {
  reducedMotion?: boolean;
  collision?: CollisionMap;
  onFlight?(phase: "start" | "end", frameId: string, seconds: number, arrived: boolean): void;
  onDragStart?(): void;
  /** A press that did not drag. `pressedAt` is the pointerdown timestamp. */
  onTap?(e: PointerEvent, pressedAt: number): void;
  onPointerMove?(e: PointerEvent): void;
  onPointerLeave?(): void;
  /** The visitor started walking while at a frame or mid-flight: whatever was open should close. */
  onWalk?(): void;
  /** Any input that should wake the frame loop. */
  onInput?(): void;
}

interface Move {
  frameId: string;
  a: V3;
  c: V3;
  b: V3;
  yaw0: number;
  pitch0: number;
  yawBy: number;
  pitchBy: number;
  fov0: number;
  fov1: number;
  duration: number;
  time: number;
  carry: { v: V3; yaw: number; pitch: number; fov: number; tau: number };
  rest: Rest;
  arrive(): void;
  resolve(arrived: boolean): void;
}

interface Cut {
  frameId: string;
  to: { p: V3; yaw: number; pitch: number; fov: number };
  rest: Rest;
  phase: "out" | "in";
  arrive(): void;
  resolve(arrived: boolean): void;
}

interface Drag {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  t0: number;
  moved: boolean;
}

const CUT_OUT_S = 0.16;
const CUT_IN_S = 0.28;
const CARRY_S = 0.5;
const MOVE_KEYS: Record<string, [number, number]> = {
  // [forward, right]
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyA: [0, -1],
  ArrowLeft: [0, -1],
  KeyD: [0, 1],
  ArrowRight: [0, 1],
};

const _dir: V3 = [0, 0, 0];
const _p: V3 = [0, 0, 0];
const _v = new Vector3();
const _t = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _axisY = new Vector3(0, 1, 0);
const _right = new Vector3();
const _pt = { x: 0, z: 0 };

function poseTowards(frame: CameraFrame): { p: V3; yaw: number; pitch: number; fov: number } {
  const [px, py, pz] = frame.position;
  const [tx, ty, tz] = frame.target;
  const yp = yawPitch(tx - px, ty - py, tz - pz);
  return { p: [px, py, pz], yaw: yp.yaw, pitch: yp.pitch, fov: frame.fov };
}

/** Typing in a field, or inside the sheet (it scrolls with the arrows): the keys are not for walking. */
function keysBelongElsewhere(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  const t = e.target;
  if (!(t instanceof Element)) return false;
  return !!t.closest('input, textarea, select, [contenteditable], .sheet, [role="dialog"]');
}

export class WalkRig {
  /** 'home' while untouched at the landing pose, 'walk' while standing elsewhere, else the frame id. */
  frameId: string = HOME_FRAME;
  mode: "walk" | "frame" = "walk";
  /** 0..1 fade of the picture during a reduced-motion cut (the engine applies it). */
  veil = 0;
  /** Turns all input handling off (the room is not on screen). */
  enabled = true;

  private cameras: CamerasFile;
  private resolver: ((id: string) => CameraFrame | null) | null = null;
  private planner: ((a: V3, b: V3) => V3 | null) | null = null;
  private collision: CollisionMap;

  private readonly pos = new Vector3();
  private yaw = 0;
  private pitch = 0;
  private yawGoal = 0;
  private pitchGoal = 0;
  private fov = 50;
  private fovGoal = 50;
  /** Frame mode: the frame's own direction, which drag may turn away from by WALK.frameLook. */
  private baseYaw = 0;
  private basePitch = 0;
  /** Untouched at the landing pose: the cursor lean is on, and the view is the home FOV. */
  private atHome = true;
  private readonly lean = { x: 0, y: 0 };
  private readonly leanGoal = { x: 0, y: 0 };
  private readonly homeTarget = new Vector3();
  private readonly vel = { x: 0, z: 0 };
  private readonly keys = new Map<string, [number, number]>();
  private target: { x: number; z: number } | null = null;
  private stuck = 0;
  private flight: Move | null = null;
  private cut: Cut | null = null;
  private drag: Drag | null = null;
  private readonly velocity = { v: [0, 0, 0] as V3, yaw: 0, pitch: 0, fov: 0 };
  private flownYaw = 0;
  private flownPitch = 0;

  constructor(
    readonly camera: PerspectiveCamera,
    private readonly dom: HTMLElement,
    private readonly opts: WalkRigOptions,
    signal: AbortSignal,
    cameras: CamerasFile,
  ) {
    this.cameras = cameras;
    this.collision = opts.collision ?? FALLBACK_COLLISION;
    this.jumpHome();

    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      extra?: AddEventListenerOptions,
    ) => dom.addEventListener(type, fn, { signal, ...extra });
    on("pointerdown", (e) => this.onDown(e));
    on("pointermove", (e) => this.onMove(e));
    on("pointerup", (e) => this.onUp(e));
    on("pointercancel", () => (this.drag = null));
    on("pointerleave", () => {
      this.leanGoal.x = 0;
      this.leanGoal.y = 0;
      this.opts.onPointerLeave?.();
    });
    window.addEventListener("keydown", (e) => this.onKey(e, true), { signal });
    window.addEventListener("keyup", (e) => this.onKey(e, false), { signal });
    window.addEventListener("blur", () => this.keys.clear(), { signal });
  }

  setCameras(cameras: CamerasFile): void {
    this.cameras = cameras;
  }

  setCollision(map: CollisionMap): void {
    this.collision = map;
  }

  setFrameResolver(fn: (id: string) => CameraFrame | null): void {
    this.resolver = fn;
  }

  setPathPlanner(fn: ((a: V3, b: V3) => V3 | null) | null): void {
    this.planner = fn;
  }

  getFrame(id: string): CameraFrame | null {
    if (id === HOME_FRAME) return homeForAspect(this.cameras.home, this.camera.aspect);
    return this.cameras.frames[id] ?? this.resolver?.(id) ?? null;
  }

  get flying(): boolean {
    return this.flight !== null || this.cut !== null;
  }

  get dragging(): boolean {
    return this.drag?.moved === true;
  }

  /** Walking under the visitor's own steam (keys held, a walk target, or still coasting). */
  get walking(): boolean {
    return this.keys.size > 0 || this.target !== null || Math.abs(this.vel.x) + Math.abs(this.vel.z) > 1e-3;
  }

  /** Anything still moving: the frame loop must keep drawing at full rate. */
  get busy(): boolean {
    if (this.flying || this.dragging || this.walking) return true;
    if (Math.abs(this.yaw - this.yawGoal) > 1e-4 || Math.abs(this.pitch - this.pitchGoal) > 1e-4) return true;
    if (Math.abs(this.fov - this.fovGoal) > 0.01) return true;
    const lx = this.atHome && !this.dragging ? this.leanGoal.x : 0;
    const ly = this.atHome && !this.dragging ? this.leanGoal.y : 0;
    if (Math.abs(this.lean.x - lx) > 1e-4 || Math.abs(this.lean.y - ly) > 1e-4) return true;
    return this.mode === "walk" && !this.atHome && Math.abs(this.pos.y - WALK.eyeHeight) > 1e-3;
  }

  /** Where the visitor rests now, or will once the current move lands. */
  rest(): Rest {
    if (this.flight) return this.flight.rest;
    if (this.cut) return this.cut.rest;
    if (this.mode === "frame") return { kind: "frame", frameId: this.frameId };
    return { kind: "walk", pose: this.pose(), home: this.atHome };
  }

  /** The standing pose now (after any walk in progress settles it is where the visitor is). */
  pose(): Pose {
    return {
      position: [this.pos.x, this.mode === "walk" ? WALK.eyeHeight : this.pos.y, this.pos.z],
      yaw: this.yawGoal,
      pitch: this.pitchGoal,
      fov: this.fovGoal,
    };
  }

  /** The landing pose at once (load, and a page restored from the browser's back cache). */
  jumpHome(): void {
    this.endMove(false);
    const homeFrame = homeForAspect(this.cameras.home, this.camera.aspect);
    const home = poseTowards(homeFrame);
    this.pos.set(...home.p);
    this.yaw = this.yawGoal = home.yaw;
    this.pitch = this.pitchGoal = home.pitch;
    this.fov = this.fovGoal = home.fov;
    this.homeTarget.set(...homeFrame.target);
    this.mode = "walk";
    this.frameId = HOME_FRAME;
    this.atHome = true;
    this.veil = 0;
    this.vel.x = this.vel.z = 0;
    this.target = null;
    this.apply();
  }

  /**
   * The camera at a pose at once, as if standing there (the entrance starts the visit here, in the
   * dark, before it flies home). Not a frame: a drag or a key from here is free walking.
   */
  placeAt(frame: CameraFrame): void {
    this.endMove(false);
    const to = poseTowards(frame);
    this.pos.set(...to.p);
    this.yaw = this.yawGoal = to.yaw;
    this.pitch = this.pitchGoal = to.pitch;
    this.fov = this.fovGoal = to.fov;
    this.mode = "walk";
    this.frameId = "walk";
    this.atHome = false;
    this.lean.x = this.lean.y = 0;
    this.vel.x = this.vel.z = 0;
    this.target = null;
    this.apply();
  }

  /** `seconds` overrides the move's own length (the entrance's slow glide); reduced motion still cuts. */
  flyToFrame(frameId: string, seconds?: number): Promise<boolean> {
    const frame = this.getFrame(frameId);
    if (!frame) return Promise.resolve(false);
    const to = poseTowards(frame);
    if (frameId === HOME_FRAME) {
      return this.move(
        frameId,
        to,
        { kind: "walk", pose: { position: to.p, yaw: to.yaw, pitch: to.pitch, fov: to.fov }, home: true },
        seconds,
        () => {
          this.mode = "walk";
          this.frameId = HOME_FRAME;
          this.atHome = true;
          this.fovGoal = to.fov;
          this.homeTarget.set(...frame.target);
        },
      );
    }
    return this.move(frameId, to, { kind: "frame", frameId }, seconds, () => {
      this.mode = "frame";
      this.frameId = frameId;
      this.atHome = false;
      this.baseYaw = to.yaw;
      this.basePitch = to.pitch;
      this.fovGoal = to.fov;
    });
  }

  /** Back to a standing pose (where the visitor was before a prop opened). */
  flyToPose(pose: Pose): Promise<boolean> {
    const to = { p: [...pose.position] as V3, yaw: pose.yaw, pitch: pose.pitch, fov: pose.fov };
    return this.move("walk", to, { kind: "walk", pose, home: false }, undefined, () => {
      this.mode = "walk";
      this.frameId = "walk";
      this.atHome = false;
      this.fovGoal = pose.fov;
    });
  }

  /** Walk to a point on the floor (glTF x, z). Leaves a frame or a flight first. */
  walkTo(x: number, z: number): void {
    this.startWalking();
    _pt.x = x;
    _pt.z = z;
    resolve(this.collision, _pt);
    this.target = { x: _pt.x, z: _pt.z };
    this.stuck = 0;
  }

  update(dt: number): void {
    if (this.cut) this.updateCut(dt);
    if (this.flight) this.updateFlight(dt);
    if (this.flying) return;

    // look: the view follows the drag goal
    const kl = 1 - Math.exp(-dt * WALK.lookRate);
    this.yaw += (this.yawGoal - this.yaw) * kl;
    this.pitch += (this.pitchGoal - this.pitch) * kl;
    if (Math.abs(this.yawGoal - this.yaw) < 1e-5) this.yaw = this.yawGoal;
    if (Math.abs(this.pitchGoal - this.pitch) < 1e-5) this.pitch = this.pitchGoal;

    if (this.mode === "walk") this.updateWalk(dt);

    const kf = this.opts.reducedMotion ? 1 : 1 - Math.exp(-dt * WALK.fovRate);
    this.fov += (this.fovGoal - this.fov) * kf;
    if (Math.abs(this.fovGoal - this.fov) < 0.005) this.fov = this.fovGoal;

    const idle = this.atHome && !this.dragging;
    const kn = 1 - Math.exp(-dt * 3);
    this.lean.x += ((idle ? this.leanGoal.x : 0) - this.lean.x) * kn;
    this.lean.y += ((idle ? this.leanGoal.y : 0) - this.lean.y) * kn;
    if (Math.abs(this.lean.x) < 1e-5 && !idle) this.lean.x = 0;
    if (Math.abs(this.lean.y) < 1e-5 && !idle) this.lean.y = 0;
    this.apply();
  }

  setAspect(aspect: number): void {
    const before = this.camera.aspect;
    this.camera.aspect = aspect;
    // resting at the landing view: it is framed for the aspect (portrait differs), so re-frame
    if (
      this.atHome &&
      this.mode === "walk" &&
      !this.flying &&
      !this.dragging &&
      Math.abs(aspect - before) > 0.02 &&
      this.frameId === HOME_FRAME
    ) {
      this.jumpHome();
      return;
    }
    this.applyFov(true);
  }

  dispose(): void {
    this.endMove(false);
    this.keys.clear();
  }

  // ---------------------------------------------------------------------------

  private updateWalk(dt: number): void {
    // keys: forward and right relative to the view's heading
    let f = 0;
    let r = 0;
    for (const [kf, kr] of this.keys.values()) {
      f += kf;
      r += kr;
    }
    let wx = 0;
    let wz = 0;
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    if (f !== 0 || r !== 0) {
      this.target = null;
      // forward (-sin yaw, -cos yaw), right (cos yaw, -sin yaw)
      wx = -sy * f + cy * r;
      wz = -cy * f - sy * r;
      const n = Math.hypot(wx, wz) || 1;
      wx = (wx / n) * WALK.speed;
      wz = (wz / n) * WALK.speed;
    } else if (this.target) {
      const dx = this.target.x - this.pos.x;
      const dz = this.target.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.03) this.target = null;
      else {
        const s = Math.min(WALK.speed, d * 2.4 + 0.15);
        wx = (dx / d) * s;
        wz = (dz / d) * s;
      }
    }
    const ka = 1 - Math.exp(-dt * WALK.accel);
    this.vel.x += (wx - this.vel.x) * ka;
    this.vel.z += (wz - this.vel.z) * ka;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 1e-3 && wx === 0 && wz === 0) {
      this.vel.x = this.vel.z = 0;
    } else {
      _pt.x = this.pos.x + this.vel.x * dt;
      _pt.z = this.pos.z + this.vel.z * dt;
      resolve(this.collision, _pt);
      const moved = Math.hypot(_pt.x - this.pos.x, _pt.z - this.pos.z);
      this.pos.x = _pt.x;
      this.pos.z = _pt.z;
      // a walk target behind furniture: stop once the visitor is pressed against it
      if (this.target && moved < sp * dt * 0.25) {
        this.stuck += dt;
        if (this.stuck > 0.25) this.target = null;
      } else this.stuck = 0;
    }
    if (!this.atHome) {
      const kh = 1 - Math.exp(-dt * WALK.heightRate);
      this.pos.y += (WALK.eyeHeight - this.pos.y) * kh;
      if (Math.abs(WALK.eyeHeight - this.pos.y) < 5e-4) this.pos.y = WALK.eyeHeight;
    }
  }

  /** From a frame, a flight or the untouched home pose into free walking, from where the camera is. */
  private startWalking(): void {
    const wasWalking = this.mode === "walk" && !this.flying;
    if (this.flying) {
      this.endMove(false);
      this.syncFromCamera();
    }
    if (!wasWalking || this.frameId !== "walk") {
      if (!wasWalking) this.opts.onWalk?.();
      this.mode = "walk";
      this.frameId = "walk";
    }
    if (this.atHome) {
      // fold the lean into the pose so nothing jumps
      this.syncFromCamera();
      this.lean.x = this.lean.y = 0;
      this.atHome = false;
    }
    this.fovGoal = WALK.fov;
  }

  /** Take the pose the camera has (after a flight was cut short, or the lean). */
  private syncFromCamera(): void {
    this.pos.copy(this.camera.position);
    this.camera.getWorldDirection(_v);
    const yp = yawPitch(_v.x, _v.y, _v.z);
    this.yaw = this.yawGoal = yp.yaw;
    this.pitch = this.pitchGoal = yp.pitch;
    this.fov = MathUtils.clamp(this.fov, 10, 90);
  }

  private move(
    frameId: string,
    to: { p: V3; yaw: number; pitch: number; fov: number },
    rest: Rest,
    seconds: number | undefined,
    arrive: () => void,
  ): Promise<boolean> {
    this.target = null;
    this.vel.x = this.vel.z = 0;
    if (this.opts.reducedMotion) {
      this.endMove(false);
      return new Promise<boolean>((res) => {
        this.cut = { frameId, to, rest, phase: "out", arrive, resolve: res };
        this.opts.onFlight?.("start", frameId, 0, false);
      });
    }
    const interrupted = this.flight !== null;
    const v0 = interrupted
      ? { v: [...this.velocity.v] as V3, yaw: this.velocity.yaw, pitch: this.velocity.pitch, fov: this.velocity.fov }
      : null;
    this.endMove(false);

    const a = this.camera.position.toArray() as V3;
    this.camera.getWorldDirection(_v);
    const start = yawPitch(_v.x, _v.y, _v.z);
    const yawBy = shortestAngle(start.yaw, to.yaw);
    const pitchBy = to.pitch - start.pitch;
    const b = to.p;
    const c = this.planner?.(a, b) ?? ([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as V3);
    const natural = flightDuration(bezierLength(a, c, b), Math.hypot(yawBy, pitchBy), to.fov - this.fov);
    const duration = seconds !== undefined && natural > 0 ? Math.max(0.2, seconds) : natural;
    const land = () => {
      this.pos.set(...to.p);
      this.yaw = this.yawGoal = to.yaw;
      this.pitch = this.pitchGoal = to.pitch;
      this.fov = to.fov;
      this.lean.x = this.lean.y = 0;
      arrive();
      this.apply();
    };
    if (duration === 0) {
      land();
      return Promise.resolve(true);
    }
    this.lean.x = this.lean.y = 0;
    this.flownYaw = start.yaw;
    this.flownPitch = start.pitch;
    return new Promise<boolean>((res) => {
      this.flight = {
        frameId,
        a,
        c,
        b,
        yaw0: start.yaw,
        pitch0: start.pitch,
        yawBy,
        pitchBy,
        fov0: this.fov,
        fov1: to.fov,
        duration,
        time: 0,
        carry: v0 ? { ...v0, tau: Math.min(CARRY_S, duration) } : { v: [0, 0, 0], yaw: 0, pitch: 0, fov: 0, tau: 0 },
        rest,
        arrive: land,
        resolve: res,
      };
      this.opts.onFlight?.("start", frameId, duration, false);
    });
  }

  private updateFlight(dt: number): void {
    const f = this.flight!;
    f.time = Math.min(f.duration, f.time + dt);
    const t = f.time;
    if (t >= f.duration) {
      this.flight = null;
      this.velocity.v[0] = this.velocity.v[1] = this.velocity.v[2] = 0;
      this.velocity.yaw = this.velocity.pitch = this.velocity.fov = 0;
      f.arrive();
      this.opts.onFlight?.("end", f.frameId, f.duration, true);
      f.resolve(true);
      return;
    }
    const k = easeFlight(t / f.duration);
    const cr = f.carry;
    bezier(f.a, f.c, f.b, k, _p);
    const px = _p[0] + carry(cr.v[0], t, cr.tau);
    const py = _p[1] + carry(cr.v[1], t, cr.tau);
    const pz = _p[2] + carry(cr.v[2], t, cr.tau);
    const yaw = f.yaw0 + f.yawBy * k + carry(cr.yaw, t, cr.tau);
    const pitch = MathUtils.clamp(f.pitch0 + f.pitchBy * k + carry(cr.pitch, t, cr.tau), -1.5, 1.5);
    const fov = f.fov0 + (f.fov1 - f.fov0) * k + carry(cr.fov, t, cr.tau);
    if (dt > 1e-5) {
      const cam = this.camera.position;
      this.velocity.v[0] = (px - cam.x) / dt;
      this.velocity.v[1] = (py - cam.y) / dt;
      this.velocity.v[2] = (pz - cam.z) / dt;
      this.velocity.yaw = (yaw - this.flownYaw) / dt;
      this.velocity.pitch = (pitch - this.flownPitch) / dt;
      this.velocity.fov = (fov - this.fov) / dt;
    }
    this.flownYaw = yaw;
    this.flownPitch = pitch;
    this.camera.position.set(px, py, pz);
    directionFrom(yaw, pitch, _dir);
    this.camera.lookAt(px + _dir[0], py + _dir[1], pz + _dir[2]);
    this.fov = fov;
    this.applyFov();
  }

  private updateCut(dt: number): void {
    const cut = this.cut!;
    if (cut.phase === "out") {
      this.veil = Math.min(1, this.veil + dt / CUT_OUT_S);
      if (this.veil >= 1) {
        this.pos.set(...cut.to.p);
        this.yaw = this.yawGoal = cut.to.yaw;
        this.pitch = this.pitchGoal = cut.to.pitch;
        this.fov = cut.to.fov;
        cut.arrive();
        this.apply();
        cut.phase = "in";
      }
    } else {
      this.veil = Math.max(0, this.veil - dt / CUT_IN_S);
      if (this.veil <= 0) {
        this.cut = null;
        this.opts.onFlight?.("end", cut.frameId, 0, true);
        cut.resolve(true);
      }
    }
  }

  private endMove(arrived: boolean): void {
    const f = this.flight;
    if (f) {
      this.flight = null;
      this.opts.onFlight?.("end", f.frameId, f.duration, arrived);
      f.resolve(arrived);
    }
    const c = this.cut;
    if (c) {
      this.cut = null;
      this.veil = 0;
      this.opts.onFlight?.("end", c.frameId, 0, arrived);
      c.resolve(arrived);
    }
  }

  private apply(): void {
    const cam = this.camera;
    directionFrom(this.yaw, this.pitch, _dir);
    cam.position.copy(this.pos);
    _t.set(this.pos.x + _dir[0], this.pos.y + _dir[1], this.pos.z + _dir[2]);
    if (this.lean.x !== 0 || this.lean.y !== 0) {
      // the lean: a small turn of the whole view about the home target (parallax, as before)
      _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      _q.setFromAxisAngle(_axisY, this.lean.x);
      _q2.setFromAxisAngle(_right, this.lean.y);
      _q.multiply(_q2);
      cam.position.sub(this.homeTarget).applyQuaternion(_q).add(this.homeTarget);
      _t.sub(this.homeTarget).applyQuaternion(_q).add(this.homeTarget);
    }
    cam.lookAt(_t);
    this.applyFov();
  }

  private applyFov(force = false): void {
    const fov = effectiveFov(this.fov, this.camera.aspect);
    if (force || Math.abs(fov - this.camera.fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const dir = MOVE_KEYS[e.code];
    if (!dir) return;
    if (!down) {
      this.keys.delete(e.code);
      return;
    }
    if (!this.enabled || keysBelongElsewhere(e)) return;
    e.preventDefault();
    if (e.repeat && this.keys.has(e.code)) return;
    this.startWalking();
    this.keys.set(e.code, dir);
    this.opts.onInput?.();
  }

  private onDown(e: PointerEvent): void {
    if (!this.enabled || e.button !== 0) return;
    this.drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      t0: e.timeStamp,
      moved: false,
    };
    try {
      this.dom.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events have no active pointer */
    }
    this.opts.onInput?.();
  }

  private onMove(e: PointerEvent): void {
    if (!this.enabled) return;
    const rect = this.dom.getBoundingClientRect();
    if (e.pointerType === "mouse") {
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      this.leanGoal.x = -MathUtils.clamp(nx, -1, 1) * WALK.lean.azimuth;
      this.leanGoal.y = -MathUtils.clamp(ny, -1, 1) * WALK.lean.polar;
    }
    const d = this.drag;
    if (d && d.id === e.pointerId) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > WALK.dragPx) {
        d.moved = true;
        if (this.flying) {
          // grabbing the view mid-flight stops the flight where it is
          const rest = this.rest();
          this.endMove(false);
          this.syncFromCamera();
          if (rest.kind === "frame") {
            this.mode = "frame";
            this.frameId = rest.frameId;
            this.baseYaw = this.yaw;
            this.basePitch = this.pitch;
          } else {
            this.mode = "walk";
            this.frameId = "walk";
            this.atHome = false;
          }
        }
        if (this.atHome) {
          this.syncFromCamera();
          this.lean.x = this.lean.y = 0;
          this.atHome = false;
          this.frameId = "walk";
        }
        this.opts.onDragStart?.();
      }
      if (d.moved) {
        const per = (WALK.lookGain * MathUtils.degToRad(this.camera.fov)) / Math.max(1, rect.height);
        this.yawGoal += dx * per;
        this.pitchGoal += dy * per;
        if (this.mode === "frame") {
          this.yawGoal =
            this.baseYaw +
            MathUtils.clamp(shortestAngle(this.baseYaw, this.yawGoal), -WALK.frameLook[0], WALK.frameLook[0]);
          this.pitchGoal = MathUtils.clamp(
            this.pitchGoal,
            this.basePitch - WALK.frameLook[1],
            this.basePitch + WALK.frameLook[1],
          );
        } else {
          this.pitchGoal = MathUtils.clamp(this.pitchGoal, -WALK.pitchLimit, WALK.pitchLimit);
        }
        this.opts.onInput?.();
      }
    }
    this.opts.onPointerMove?.(e);
  }

  private onUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    try {
      this.dom.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    if (this.enabled && !d.moved && e.timeStamp - d.t0 < 700) this.opts.onTap?.(e, d.t0);
    this.opts.onInput?.();
  }
}
