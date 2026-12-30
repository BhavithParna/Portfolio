import { Euler, Quaternion, Vector3, type PerspectiveCamera } from "three";

/**
 * Camera life (reference review V5): applied on top of whatever placed the camera this frame.
 *
 *   breathing: standing still for IDLE_S, the view drifts by about a tenth of a degree, slowly
 *              (two sines near 0.07 and 0.11 Hz), like a person holding still. Eases in and out.
 *   head-bob:  while walking, a few millimetres of dip at each footfall and a hint of sway. The
 *              phase comes from distance walked (one step per STEP_M); a `step` event (the sound's
 *              footsteps) pulls the phase so a footfall lands on it, so picture and sound agree.
 *
 * Only in free standing or walking ('walk' mode): never at a prop or zone frame, during a flight,
 * while reading, or while the window move drives the camera (DOM-anchored views stay drift-free).
 * Off under reduced motion.
 *
 * The camera is re-posed by the rig every frame, but not on every path (a reduced-motion cut
 * holds it), so the offset is undone first if the camera is still exactly where it was left;
 * offsets never accumulate.
 */

/** ===== TUNE HERE ===== */
export const LIFE = {
  /** Seconds without movement before breathing starts. */
  idleS: 4,
  /** Breathing: peak yaw and pitch in radians (0.15 degrees = 0.0026). */
  yaw: 0.0022,
  pitch: 0.0016,
  /** Breathing frequencies, Hz (yaw, pitch). */
  fYaw: 0.07,
  fPitch: 0.11,
  /** Ease in/out of the breathing, seconds. */
  ease: 2.2,
  /** Head-bob: metres of dip at a footfall, roll in radians, metres per step. */
  bob: 0.0045,
  roll: 0.0009,
  stepM: 0.72,
  /** Walking speed (m/s) at which the bob is full; slower steps bob less. */
  fullSpeed: 1.3,
} as const;

export interface LifeState {
  /** Breathing and bob are allowed at all (walk mode, nothing open, not flying, not outside). */
  free: boolean;
  /** The visitor is moving (walking, dragging, flying): breathing waits for IDLE_S after. */
  moving: boolean;
  /** Walking on the floor (for the bob). */
  walking: boolean;
}

export class CameraLife {
  private readonly basePos = new Vector3();
  private readonly baseQuat = new Quaternion();
  private readonly leftPos = new Vector3();
  private readonly leftQuat = new Quaternion();
  private applied = false;
  private readonly lastPos = new Vector3();
  private hasLast = false;
  private t = 0;
  private still = 0;
  private breath = 0;
  private phase = 0;
  private bobAmt = 0;
  private pull = 0;
  private speed = 0;
  private readonly q = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, "YXZ");

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly reducedMotion: boolean,
  ) {}

  /** A footstep was heard (the sound's `step` event): land a footfall here. */
  step(): void {
    if (this.reducedMotion) return;
    // nearest whole step: pull the phase there over the next few frames
    const target = Math.round(this.phase);
    this.pull = target - this.phase;
  }

  /** True while the offset is changing (the loop should keep drawing at the idle cadence at least). */
  get active(): boolean {
    return this.breath > 0.001 || this.bobAmt > 0.001;
  }

  update(dt: number, s: LifeState): void {
    const cam = this.camera;
    // undo last frame's offset if nothing re-posed the camera since
    if (this.applied && cam.position.equals(this.leftPos) && cam.quaternion.equals(this.leftQuat)) {
      cam.position.copy(this.basePos);
      cam.quaternion.copy(this.baseQuat);
    }
    this.applied = false;
    if (this.reducedMotion) return;
    this.t += dt;

    // distance walked by the base pose (before any offset)
    if (this.hasLast && dt > 0) {
      const dx = cam.position.x - this.lastPos.x;
      const dz = cam.position.z - this.lastPos.z;
      const d = Math.hypot(dx, dz);
      const v = d / dt;
      this.speed += (v - this.speed) * (1 - Math.exp(-dt * 6));
      if (s.walking && s.free) this.phase += d / LIFE.stepM;
    }
    this.lastPos.copy(cam.position);
    this.hasLast = true;
    if (this.pull !== 0) {
      const k = 1 - Math.exp(-dt * 10);
      const by = this.pull * k;
      this.phase += by;
      this.pull -= by;
      if (Math.abs(this.pull) < 1e-3) this.pull = 0;
    }

    this.still = s.moving || !s.free ? 0 : this.still + dt;
    const wantBreath = s.free && this.still > LIFE.idleS ? 1 : 0;
    const kb = 1 - Math.exp(-dt / (LIFE.ease / 3));
    this.breath += (wantBreath - this.breath) * kb;
    const wantBob = s.free && s.walking ? Math.min(1, this.speed / LIFE.fullSpeed) : 0;
    this.bobAmt += (wantBob - this.bobAmt) * (1 - Math.exp(-dt * 5));
    if (!s.free) {
      // a flight or a frame took over: drop at once, nothing to undo next frame
      this.breath = 0;
      this.bobAmt = 0;
      return;
    }
    if (this.breath < 1e-4 && this.bobAmt < 1e-4) return;

    this.basePos.copy(cam.position);
    this.baseQuat.copy(cam.quaternion);
    const tau = Math.PI * 2;
    const yaw =
      this.breath *
      LIFE.yaw *
      (Math.sin(this.t * tau * LIFE.fYaw) * 0.8 + Math.sin(this.t * tau * LIFE.fYaw * 1.73 + 1.1) * 0.2);
    const pitch =
      this.breath *
      LIFE.pitch *
      (Math.sin(this.t * tau * LIFE.fPitch + 0.6) * 0.85 + Math.sin(this.t * tau * LIFE.fPitch * 0.61) * 0.15);
    // footfall at whole phases: the head is lowest there; sway rolls once per two steps
    const ph = this.phase * tau;
    const dip = -this.bobAmt * LIFE.bob * 0.5 * (1 + Math.cos(ph));
    const roll = this.bobAmt * LIFE.roll * Math.sin(ph * 0.5);
    this.q.setFromEuler(this.euler.set(pitch, yaw, roll, "YXZ"));
    cam.quaternion.multiply(this.q);
    cam.position.y += dip;
    cam.updateMatrixWorld();
    this.leftPos.copy(cam.position);
    this.leftQuat.copy(cam.quaternion);
    this.applied = true;
  }
}
