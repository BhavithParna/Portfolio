import { MathUtils, Spherical, Vector3, type Box3, type PerspectiveCamera } from 'three';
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
} from './flight';

/**
 * Constrained orbit camera with named frames (asset contract: gl/cameras.json).
 * No pan. Damping, flights and lean are all driven by elapsed seconds passed to
 * update(dt); nothing depends on the frame count.
 *
 * Flights (T-606, maths in flight.ts): one eased curve per move, 0.7 to 1.4 s by distance, bent
 * around furniture by the path planner the engine supplies. A flight can be replaced mid-move:
 * the next one starts from the pose and velocity the camera has. Under reduced motion a move is
 * a short fade out, a cut, and a fade in (`veil`).
 *
 * Transition API of CameraRig (what the engine and any new camera move should use):
 *   flyTo(frameId, position?)  Move to a named frame (cameras.json, or the frame resolver).
 *                              `position` lands on that point of the frame's orbit instead of its
 *                              own pose. Safe to call mid-move: the new move starts from the
 *                              current pose and velocity. Promise<true> on arrival, false if
 *                              replaced or the frame is unknown.
 *   home()                     flyTo('home').
 *   jumpTo(frameId)            Place the camera there at once (load, tests).
 *   restPose()                 { frameId, position } where the camera rests without the cursor
 *                              lean, or null while moving. Keep it to come back with flyTo.
 *   flying / dragging          A move (or reduced-motion cut) is under way / the visitor is orbiting.
 *   frameId                    The frame the camera is at or heading to.
 *   veil                       0..1 fade of the picture during a reduced-motion cut (engine applies it).
 *   setPathPlanner(fn)         (a, b) => control point of the path, or null for a straight line.
 *   setFrameResolver(fn)       Frames that cameras.json lacks (add new named frames here or in the file).
 *   update(dt)                 Advance by elapsed seconds; call once a frame.
 *   options.onFlight           ('start' | 'end', frameId, seconds, arrived): the engine re-emits it as the
 *                              `flight` event; options.onDragStart is re-emitted as `drag`.
 * Engine side (engine.ts): handle.flyTo / flyToZone / home / back wrap these; back() returns to the
 * place (home or zone, with its orbit position) the visitor was in before a prop opened.
 * Duration, easing and path maths live in flight.ts (flightDuration, easeFlight, planPath).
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

const HOME_LIMITS: Required<Omit<OrbitLimits, 'distance'>> = { azimuth: [-0.55, 0.55], polar: [-0.3, 0.2] };
const PROP_LIMITS: Required<Omit<OrbitLimits, 'distance'>> = { azimuth: [-0.4, 0.4], polar: [-0.25, 0.25] };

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

/** Frames are authored at 16:9; narrower windows widen the vertical FOV to keep the same horizontal view. */
export function effectiveFov(fov16x9: number, aspect: number): number {
  const ref = 16 / 9;
  if (aspect >= ref) return fov16x9;
  const h = 2 * Math.atan(Math.tan(MathUtils.degToRad(fov16x9) / 2) * ref);
  return MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / aspect));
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

interface Orbit {
  theta: number;
  phi: number;
  radius: number;
}

interface ResolvedLimits {
  theta: [number, number];
  phi: [number, number];
  radius: [number, number];
}

interface Flight {
  frameId: string;
  frame: CameraFrame;
  /** Orbit state and limits the rig takes on arrival (the frame's pose, or a remembered one). */
  orbit: Orbit;
  limits: ResolvedLimits;
  /** Position path: start, control, end. */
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
  /** Velocity of the move this one interrupted, carried out over `tau` seconds. */
  carry: { v: V3; yaw: number; pitch: number; fov: number; tau: number };
  resolve: (arrived: boolean) => void;
}

/** Reduced motion: fade out, cut to the pose, fade in. */
interface Cut {
  frameId: string;
  frame: CameraFrame;
  orbit: Orbit;
  limits: ResolvedLimits;
  phase: 'out' | 'in';
  resolve: (arrived: boolean) => void;
}

const CUT_OUT_S = 0.16;
const CUT_IN_S = 0.28;
/** An interrupted move's velocity is absorbed within this many seconds. */
const CARRY_S = 0.5;

/** A pose to come back to: a frame, and where on its orbit the visitor had the camera. */
export interface RestPose {
  frameId: string;
  position: Vec3;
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

export interface CameraRigOptions {
  /** Exponential damping rate per second (higher = snappier). */
  damping?: number;
  /** Lean amplitude in radians at the window edge. */
  lean?: { azimuth: number; polar: number };
  reducedMotion?: boolean;
  /** A move to `frameId` started (seconds it will take; 0 for a cut) or ended (arrived or not). */
  onFlight?(phase: 'start' | 'end', frameId: string, seconds: number, arrived: boolean): void;
  /** A drag that turns the camera began. */
  onDragStart?(): void;
  /** `pressedAt` is the timestamp of the press (pointerdown), not of the release. */
  onTap?(e: PointerEvent, pressedAt: number): void;
  onPointerMove?(e: PointerEvent): void;
  onPointerLeave?(): void;
}

const _v = new Vector3();
const _v2 = new Vector3();
const _s = new Spherical();
const _p: V3 = [0, 0, 0];

function clampOrbit(o: Orbit, limits: ResolvedLimits): Orbit {
  return {
    theta: MathUtils.clamp(o.theta, limits.theta[0], limits.theta[1]),
    phi: MathUtils.clamp(o.phi, limits.phi[0], limits.phi[1]),
    radius: MathUtils.clamp(o.radius, limits.radius[0], limits.radius[1]),
  };
}

export class CameraRig {
  frameId = HOME_FRAME;
  /** 0..1: how far the picture is faded out (reduced-motion cuts). The engine applies it. */
  veil = 0;
  private cameras: CamerasFile;
  private resolver: ((id: string) => CameraFrame | null) | null = null;
  private planner: ((a: V3, b: V3) => V3 | null) | null = null;
  private target = new Vector3();
  private cur: Orbit = { theta: 0, phi: Math.PI / 2, radius: 3 };
  private goal: Orbit = { theta: 0, phi: Math.PI / 2, radius: 3 };
  private limits: ResolvedLimits = { theta: [-Math.PI, Math.PI], phi: [0.1, Math.PI - 0.1], radius: [0.2, 10] };
  private fov = 50;
  private lean = { x: 0, y: 0 };
  private leanGoal = { x: 0, y: 0 };
  private flight: Flight | null = null;
  private cut: Cut | null = null;
  private drag: Drag | null = null;
  /** Measured velocity of the last flown frame: metres, radians and degrees per second. */
  private velocity = { v: [0, 0, 0] as V3, yaw: 0, pitch: 0, fov: 0 };
  private readonly damping: number;
  private readonly leanAmp: { azimuth: number; polar: number };

  constructor(
    readonly camera: PerspectiveCamera,
    private readonly dom: HTMLElement,
    private readonly opts: CameraRigOptions,
    signal: AbortSignal,
    cameras: CamerasFile,
  ) {
    this.damping = opts.damping ?? 4;
    this.leanAmp = opts.lean ?? { azimuth: 0.045, polar: 0.025 };
    this.cameras = cameras;
    this.jumpTo(HOME_FRAME);

    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      extra?: AddEventListenerOptions,
    ) => dom.addEventListener(type, fn, { signal, ...extra });

    on('pointerdown', (e) => this.onDown(e));
    on('pointermove', (e) => this.onMove(e));
    on('pointerup', (e) => this.onUp(e));
    on('pointercancel', () => (this.drag = null));
    on('pointerleave', () => {
      this.leanGoal.x = 0;
      this.leanGoal.y = 0;
      this.opts.onPointerLeave?.();
    });
    on('wheel', (e) => this.onWheel(e), { passive: false });
  }

  setCameras(cameras: CamerasFile): void {
    this.cameras = cameras;
  }

  /** Fallback for frame ids missing from cameras.json (e.g. computed from a prop's bounds). */
  setFrameResolver(fn: (id: string) => CameraFrame | null): void {
    this.resolver = fn;
  }

  /**
   * Bends flights around furniture: given the start and end positions, returns the control point
   * of the path (null for a straight line). See flight.ts planPath.
   */
  setPathPlanner(fn: ((a: V3, b: V3) => V3 | null) | null): void {
    this.planner = fn;
  }

  getFrame(id: string): CameraFrame | null {
    if (id === HOME_FRAME) return this.cameras.home;
    return this.cameras.frames[id] ?? this.resolver?.(id) ?? null;
  }

  /** A move is under way (a flight, or a reduced-motion cut). */
  get flying(): boolean {
    return this.flight !== null || this.cut !== null;
  }

  get dragging(): boolean {
    return this.drag?.moved === true;
  }

  /** Where the camera rests (without the cursor lean); null while it is moving. */
  restPose(): RestPose | null {
    if (this.flying) return null;
    _s.set(this.cur.radius, this.cur.phi, this.cur.theta);
    return { frameId: this.frameId, position: _v.setFromSpherical(_s).add(this.target).toArray() as Vec3 };
  }

  /** Place the camera at a frame immediately. */
  jumpTo(frameId: string): boolean {
    const frame = this.getFrame(frameId);
    if (!frame) return false;
    this.endMove(false);
    this.frameId = frameId;
    this.veil = 0;
    this.setOrbitFrom(frame, frameId === HOME_FRAME);
    this.apply();
    return true;
  }

  /**
   * Move to a named frame; `position` puts the camera at that point of the frame's orbit instead
   * of the frame's own pose (coming back to where the visitor was). Resolves true on arrival,
   * false if interrupted or unknown.
   */
  flyTo(frameId: string, position?: Vec3): Promise<boolean> {
    const frame = this.getFrame(frameId);
    if (!frame) return Promise.resolve(false);
    const isHome = frameId === HOME_FRAME;
    const { orbit, limits } = this.resolveOrbit(position ? _v.set(...position) : _v.set(...frame.position), frame, isHome);
    const target = new Vector3(...frame.target);
    _s.set(orbit.radius, orbit.phi, orbit.theta);
    const to = new Vector3().setFromSpherical(_s).add(target);

    if (this.opts.reducedMotion) {
      this.endMove(false);
      this.frameId = frameId;
      return new Promise<boolean>((resolve) => {
        // fades out from wherever the veil is (an interrupted cut is already part-way)
        this.cut = { frameId, frame, orbit, limits, phase: 'out', resolve };
        this.opts.onFlight?.('start', frameId, 0, false);
      });
    }

    // the pose and velocity the camera has now, whether resting, orbiting or mid-flight
    const interrupted = this.flight !== null;
    const v0 = interrupted ? { v: [...this.velocity.v] as V3, yaw: this.velocity.yaw, pitch: this.velocity.pitch, fov: this.velocity.fov } : null;
    this.endMove(false);
    this.frameId = frameId;

    const from = this.camera.position.clone();
    this.camera.getWorldDirection(_v);
    const start = yawPitch(_v.x, _v.y, _v.z);
    _v.copy(target).sub(to);
    const end = yawPitch(_v.x, _v.y, _v.z);
    const yawBy = shortestAngle(start.yaw, end.yaw);
    const pitchBy = end.pitch - start.pitch;

    const a = from.toArray() as V3;
    const b = to.toArray() as V3;
    const c = this.planner?.(a, b) ?? ([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as V3);
    const duration = flightDuration(bezierLength(a, c, b), Math.hypot(yawBy, pitchBy), frame.fov - this.fov);

    if (duration === 0) {
      this.adopt(frame, orbit, limits);
      this.apply();
      return Promise.resolve(true);
    }
    // the cursor lean is part of the start pose; it eases back in after arrival
    this.lean.x = 0;
    this.lean.y = 0;
    this.flownYaw = start.yaw;
    this.flownPitch = start.pitch;
    return new Promise<boolean>((resolve) => {
      this.flight = {
        frameId,
        frame,
        orbit,
        limits,
        a,
        c,
        b,
        yaw0: start.yaw,
        pitch0: start.pitch,
        yawBy,
        pitchBy,
        fov0: this.fov,
        fov1: frame.fov,
        duration,
        time: 0,
        carry: v0 ? { ...v0, tau: Math.min(CARRY_S, duration) } : { v: [0, 0, 0], yaw: 0, pitch: 0, fov: 0, tau: 0 },
        resolve,
      };
      this.opts.onFlight?.('start', frameId, duration, false);
    });
  }

  home(): Promise<boolean> {
    return this.flyTo(HOME_FRAME);
  }

  update(dt: number): void {
    if (this.cut) this.updateCut(dt);
    const flight = this.flight;
    if (flight) {
      flight.time = Math.min(flight.duration, flight.time + dt);
      const t = flight.time;
      if (t >= flight.duration) {
        this.flight = null;
        this.adopt(flight.frame, flight.orbit, flight.limits);
        this.velocity = { v: [0, 0, 0], yaw: 0, pitch: 0, fov: 0 };
        this.opts.onFlight?.('end', flight.frameId, flight.duration, true);
        flight.resolve(true);
      } else {
        const k = easeFlight(t / flight.duration);
        const cr = flight.carry;
        bezier(flight.a, flight.c, flight.b, k, _p);
        const px = _p[0] + carry(cr.v[0], t, cr.tau);
        const py = _p[1] + carry(cr.v[1], t, cr.tau);
        const pz = _p[2] + carry(cr.v[2], t, cr.tau);
        const yaw = flight.yaw0 + flight.yawBy * k + carry(cr.yaw, t, cr.tau);
        const pitch = MathUtils.clamp(flight.pitch0 + flight.pitchBy * k + carry(cr.pitch, t, cr.tau), -1.5, 1.5);
        const fov = flight.fov0 + (flight.fov1 - flight.fov0) * k + carry(cr.fov, t, cr.tau);
        if (dt > 1e-5) {
          const cam = this.camera.position;
          this.velocity = {
            v: [(px - cam.x) / dt, (py - cam.y) / dt, (pz - cam.z) / dt],
            yaw: (yaw - this.flownYaw) / dt,
            pitch: (pitch - this.flownPitch) / dt,
            fov: (fov - this.fov) / dt,
          };
        }
        this.flownYaw = yaw;
        this.flownPitch = pitch;
        this.camera.position.set(px, py, pz);
        directionFrom(yaw, pitch, _p);
        this.camera.lookAt(px + _p[0], py + _p[1], pz + _p[2]);
        this.fov = fov;
        this.applyFov();
      }
    }

    const idle = !this.flying && !this.dragging;
    const kl = 1 - Math.exp(-dt * 3);
    this.lean.x += ((idle ? this.leanGoal.x : 0) - this.lean.x) * kl;
    this.lean.y += ((idle ? this.leanGoal.y : 0) - this.lean.y) * kl;

    if (!this.flight) {
      const k = 1 - Math.exp(-dt * this.damping);
      this.cur.theta += (this.goal.theta - this.cur.theta) * k;
      this.cur.phi += (this.goal.phi - this.cur.phi) * k;
      this.cur.radius += (this.goal.radius - this.cur.radius) * k;
      this.apply();
    }
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.applyFov(true);
  }

  dispose(): void {
    this.endMove(false);
  }

  // -------------------------------------------------------------------------

  private flownYaw = 0;
  private flownPitch = 0;

  private updateCut(dt: number): void {
    const cut = this.cut!;
    if (cut.phase === 'out') {
      this.veil = Math.min(1, this.veil + dt / CUT_OUT_S);
      if (this.veil >= 1) {
        this.adopt(cut.frame, cut.orbit, cut.limits);
        this.lean.x = 0;
        this.lean.y = 0;
        cut.phase = 'in';
      }
    } else {
      this.veil = Math.max(0, this.veil - dt / CUT_IN_S);
      if (this.veil <= 0) {
        this.cut = null;
        this.opts.onFlight?.('end', cut.frameId, 0, true);
        cut.resolve(true);
      }
    }
  }

  /** Stops the move in progress where it is (its promise resolves `arrived`). */
  private endMove(arrived: boolean): void {
    const f = this.flight;
    if (f) {
      this.flight = null;
      this.flownYaw = 0;
      this.flownPitch = 0;
      this.opts.onFlight?.('end', f.frameId, f.duration, arrived);
      f.resolve(arrived);
    }
    const c = this.cut;
    if (c) {
      this.cut = null;
      // a cut interrupted after the switch is where it was going; before it, where it started
      this.opts.onFlight?.('end', c.frameId, 0, arrived);
      c.resolve(arrived);
    }
  }

  /** Take on a frame's target, field of view and an orbit state inside its limits. */
  private adopt(frame: CameraFrame, orbit: Orbit, limits: ResolvedLimits): void {
    this.target.set(...frame.target);
    this.limits = limits;
    this.cur = { ...orbit };
    this.goal = { ...orbit };
    this.fov = frame.fov;
  }

  private setOrbitFrom(frame: CameraFrame, isHome: boolean): void {
    const { orbit, limits } = this.resolveOrbit(_v.set(...frame.position), frame, isHome);
    this.adopt(frame, orbit, limits);
  }

  /** The orbit state for `position` about the frame's target, clamped to the frame's limits. */
  private resolveOrbit(position: Vector3, frame: CameraFrame, isHome: boolean): { orbit: Orbit; limits: ResolvedLimits } {
    const target = new Vector3(...frame.target);
    _s.setFromVector3(_v2.copy(position).sub(target));
    const orbit: Orbit = { theta: _s.theta, phi: _s.phi, radius: Math.max(_s.radius, 0.05) };
    // Limits are centred on the frame's own pose.
    _s.setFromVector3(_v2.set(...frame.position).sub(target));
    const base: Orbit = { theta: _s.theta, phi: _s.phi, radius: Math.max(_s.radius, 0.05) };
    // Keep theta continuous with the frame's base so clamping never wraps.
    orbit.theta = base.theta + MathUtils.euclideanModulo(orbit.theta - base.theta + Math.PI, Math.PI * 2) - Math.PI;

    const defaults = isHome ? HOME_LIMITS : PROP_LIMITS;
    const az = frame.limits?.azimuth ?? defaults.azimuth;
    const po = frame.limits?.polar ?? defaults.polar;
    const di = frame.limits?.distance ?? (isHome ? [base.radius * 0.7, base.radius * 1.15] : [base.radius * 0.6, base.radius * 1.3]);
    const limits: ResolvedLimits = {
      theta: [base.theta + az[0], base.theta + az[1]],
      phi: [MathUtils.clamp(base.phi + po[0], 0.05, Math.PI - 0.05), MathUtils.clamp(base.phi + po[1], 0.05, Math.PI - 0.05)],
      radius: [Math.min(di[0], di[1]), Math.max(di[0], di[1])],
    };
    return { orbit: clampOrbit(orbit, limits), limits };
  }

  private clamp(o: Orbit): Orbit {
    return clampOrbit(o, this.limits);
  }

  private apply(): void {
    _s.set(this.cur.radius, this.cur.phi + this.lean.y, this.cur.theta + this.lean.x);
    this.camera.position.copy(this.target).add(_v.setFromSpherical(_s));
    this.camera.lookAt(this.target);
    this.applyFov();
  }

  private applyFov(force = false): void {
    const fov = effectiveFov(this.fov, this.camera.aspect);
    if (force || Math.abs(fov - this.camera.fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, t0: e.timeStamp, moved: false };
    try {
      this.dom.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events have no active pointer */
    }
  }

  private onMove(e: PointerEvent): void {
    const rect = this.dom.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    this.leanGoal.x = -MathUtils.clamp(nx, -1, 1) * this.leanAmp.azimuth;
    this.leanGoal.y = MathUtils.clamp(ny, -1, 1) * this.leanAmp.polar;

    const d = this.drag;
    if (d && d.id === e.pointerId) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) {
        d.moved = true;
        this.opts.onDragStart?.();
      }
      if (d.moved && !this.flying) {
        const speed = 1.6 / Math.max(1, rect.height);
        this.goal.theta -= dx * speed;
        this.goal.phi -= dy * speed;
        this.goal = this.clamp(this.goal);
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
    if (!d.moved && e.timeStamp - d.t0 < 600) this.opts.onTap?.(e, d.t0);
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.flying) return;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    this.goal.radius *= Math.exp(MathUtils.clamp(delta, -200, 200) * 0.0012);
    this.goal = this.clamp(this.goal);
  }
}
