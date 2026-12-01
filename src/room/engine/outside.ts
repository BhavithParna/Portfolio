import { Matrix4, Quaternion, Vector3, type BufferAttribute, type Mesh, type Object3D, type PerspectiveCamera } from 'three';
import { effectiveFov, type CameraFrame } from './camera';

/**
 * The window (direction 2): the camera goes to the `window` frame, pushes on through the glass
 * until the sky photo fills the picture, framed as the portfolio's first screen frames the same
 * photo; the page then goes to the portfolio (ui/outside.ts). Coming back runs it in reverse. While this runs it owns the camera (the engine
 * skips the orbit rig) and hands back exactly the pose it took.
 *
 * ===== TUNE HERE =====
 */
export const OUTSIDE = {
  /** Camera move, seconds: to the window, then through it. */
  moveSeconds: 1.3,
  /** Share of the move spent getting to the window frame. */
  toWindow: 0.48,
  /** The sky hold (ui/outside.ts) starts fading in this far through the move (0..1)... */
  coverAt: 0.82,
  /** ...and takes this long (ui.css .sky-hold transition must match). Move + fade is about 1.8 s. */
  fadeSeconds: 0.55,
  /** Coming back: seconds from the sky to where the visitor was. */
  returnSeconds: 1.2,
  /** How much of the photo the final view shows: 1 matches a cover fit exactly. */
  fill: 1,
  /**
   * Vertical crop of the final view, as the portfolio's hero has it (`background-position: center 42%`
   * on a cover-fitted photo, Portfolio components/sections/Hero.tsx + globals.css .hs-bg): 0.5 is centred.
   */
  focusY: 0.42,
} as const;

export type OutsidePhase = 'start' | 'cover' | 'arrived' | 'return' | 'inside';

interface Pose {
  p: Vector3;
  q: Quaternion;
  fov: number;
}

export interface OutsideDeps {
  camera: PerspectiveCamera;
  reducedMotion: boolean;
  /** The `window` frame of cameras.json, if the asset set has one. */
  frame(): CameraFrame | null;
  /** The sky backdrop mesh and the glass, to work out the poses from. */
  backdrop(): Mesh | null;
  glass(): Object3D | null;
  emit(phase: OutsidePhase, seconds: number): void;
}

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const _m = new Matrix4();

function lookPose(position: Vector3, target: Vector3, up: Vector3, fov: number): Pose {
  _m.lookAt(position, target, up);
  return { p: position.clone(), q: new Quaternion().setFromRotationMatrix(_m), fov };
}

/** The photo's rectangle on the backdrop (uv 0..1) in world space, from the quad's own vertices. */
export function photoRect(mesh: Mesh): { centre: Vector3; u: Vector3; v: Vector3 } | null {
  const pos = mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
  const uv = mesh.geometry.getAttribute('uv') as BufferAttribute | undefined;
  if (!pos || !uv || pos.count < 3) return null;
  mesh.updateWorldMatrix(true, false);
  const P = (i: number) => new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
  // The backdrop may be a grid whose outer bands stretch the photo's edges (uv is not one affine
  // map over the whole mesh): use the triangle that holds the middle of the photo.
  const index = mesh.geometry.index;
  const tris = index ? index.count / 3 : Math.floor(pos.count / 3);
  let best: { centre: Vector3; u: Vector3; v: Vector3 } | null = null;
  for (let t = 0; t < tris; t++) {
    const [i0, i1, i2] = index ? [index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2)] : [t * 3, t * 3 + 1, t * 3 + 2];
    const u0 = uv.getX(i0);
    const v0 = uv.getY(i0);
    const a = uv.getX(i1) - u0;
    const b = uv.getY(i1) - v0;
    const c = uv.getX(i2) - u0;
    const d = uv.getY(i2) - v0;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-9) continue;
    // barycentric coordinates of uv (0.5, 0.5) in this triangle
    const s1 = ((0.5 - u0) * d - (0.5 - v0) * c) / det;
    const s2 = ((0.5 - v0) * a - (0.5 - u0) * b) / det;
    const inside = s1 >= -1e-6 && s2 >= -1e-6 && s1 + s2 <= 1 + 1e-6;
    if (!inside && best) continue;
    const p0 = P(i0);
    const e1 = P(i1).sub(p0);
    const e2 = P(i2).sub(p0);
    // world change per unit u and per unit v
    const U = e1.clone().multiplyScalar(d / det).addScaledVector(e2, -b / det);
    const V = e2.clone().multiplyScalar(a / det).addScaledVector(e1, -c / det);
    best = { centre: p0.clone().addScaledVector(U, 0.5 - u0).addScaledVector(V, 0.5 - v0), u: U, v: V };
    if (inside) return best;
  }
  return best;
}

export class Outside {
  /** 'going' / 'returning' while the camera is on its way; 'out' once the sky covers the room. */
  state: 'room' | 'going' | 'out' | 'returning' = 'room';
  private t = 0;
  private covered = false;
  private from: Pose | null = null;
  private mid: Pose | null = null;
  private to: Pose | null = null;
  /** A point just outside the glass: the push goes out through the pane before it drifts to the photo's middle. */
  private via = new Vector3();

  constructor(private readonly deps: OutsideDeps) {}

  /** True while this owns the camera. */
  get driving(): boolean {
    return this.state !== 'room';
  }

  /** Can the move be made at all (there is a sky to fly into)? */
  available(): boolean {
    return !!this.deps.backdrop();
  }

  go(): boolean {
    if (this.state !== 'room') return false;
    const cam = this.deps.camera;
    this.from = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
    if (!this.plan()) return false;
    this.state = 'going';
    this.t = 0;
    this.covered = false;
    this.deps.emit('start', OUTSIDE.moveSeconds + OUTSIDE.fadeSeconds * (1 - OUTSIDE.coverAt));
    if (this.deps.reducedMotion) {
      // a plain cross-fade: the camera stays where it is
      this.covered = true;
      this.deps.emit('cover', OUTSIDE.fadeSeconds);
    }
    return true;
  }

  back(): boolean {
    if (this.state !== 'out' && this.state !== 'going') return false;
    // from part-way out, come back from wherever the camera has got to
    const k = this.state === 'out' ? 0 : 1 - this.progress();
    this.state = 'returning';
    this.t = k * OUTSIDE.returnSeconds;
    this.deps.emit('return', OUTSIDE.returnSeconds - this.t);
    return true;
  }

  update(dt: number): void {
    if (this.state === 'room' || this.state === 'out') return;
    this.t += dt;
    const reduced = this.deps.reducedMotion;
    if (this.state === 'going') {
      if (reduced) {
        if (this.t >= OUTSIDE.fadeSeconds) this.arrive();
        return;
      }
      const u = this.progress();
      this.apply(u);
      if (!this.covered && u >= OUTSIDE.coverAt) {
        this.covered = true;
        this.deps.emit('cover', OUTSIDE.fadeSeconds);
      }
      if (this.t >= OUTSIDE.moveSeconds * OUTSIDE.coverAt + OUTSIDE.fadeSeconds && u >= 1) this.arrive();
    } else {
      const total = reduced ? OUTSIDE.fadeSeconds : OUTSIDE.returnSeconds;
      const u = Math.min(1, this.t / total);
      if (!reduced) this.apply(1 - u, true);
      if (u >= 1) {
        const f = this.from!;
        const cam = this.deps.camera;
        cam.position.copy(f.p);
        cam.quaternion.copy(f.q);
        cam.fov = f.fov;
        cam.updateProjectionMatrix();
        this.state = 'room';
        this.deps.emit('inside', 0);
      }
    }
  }

  /** Drops the move at once and gives the camera back as it was taken (a page restored from the back cache). */
  reset(): void {
    if (this.state === 'room') return;
    const f = this.from;
    if (f) {
      const cam = this.deps.camera;
      cam.position.copy(f.p);
      cam.quaternion.copy(f.q);
      cam.fov = f.fov;
      cam.updateProjectionMatrix();
    }
    this.state = 'room';
    this.deps.emit('inside', 0);
  }

  private progress(): number {
    return Math.min(1, this.t / OUTSIDE.moveSeconds);
  }

  private arrive(): void {
    this.state = 'out';
    this.deps.emit('arrived', 0);
  }

  /** The camera `u` of the way out (0 = where the visitor was, 1 = the sky filling the picture). */
  private apply(u: number, returning = false): void {
    const a = this.from!;
    const b = this.mid!;
    const c = this.to!;
    const cam = this.deps.camera;
    const w = OUTSIDE.toWindow;
    let x: Pose;
    let y: Pose;
    let k: number;
    if (u < w) {
      x = a;
      y = b;
      k = smooth(u / w);
    } else {
      x = b;
      y = c;
      const s = (u - w) / (1 - w);
      // the push: slow off the mark, quick through the glass (and the mirror image coming back)
      k = returning ? smooth(s) : s * s * (3 - 2 * s) * (0.35 + 0.65 * s);
    }
    if (u < w) cam.position.lerpVectors(x.p, y.p, k);
    else {
      // out through the pane first (a curve by way of `via`), not through the wall beside it
      const m = 1 - k;
      cam.position.copy(x.p).multiplyScalar(m * m).addScaledVector(this.via, 2 * m * k).addScaledVector(y.p, k * k);
    }
    cam.quaternion.slerpQuaternions(x.q, y.q, k);
    const fov = x.fov + (y.fov - x.fov) * k;
    if (Math.abs(fov - cam.fov) > 1e-4) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private plan(): boolean {
    const cam = this.deps.camera;
    const sky = this.deps.backdrop();
    const rect = sky ? photoRect(sky) : null;
    if (!rect) return false;
    const up = rect.v.clone().normalize();
    if (up.y < 0) up.negate();
    // the backdrop's normal, toward the room (the side the camera is on)
    const normal = new Vector3().crossVectors(rect.u, rect.v).normalize();
    if (normal.dot(new Vector3().copy(cam.position).sub(rect.centre)) < 0) normal.negate();

    // the window frame: from cameras.json, else square on to the glass from inside
    const frame = this.deps.frame();
    const glass = this.deps.glass();
    const glassAt = glass ? glass.getWorldPosition(new Vector3()) : rect.centre.clone().addScaledVector(normal, 1.3);
    let mid: Pose;
    if (frame) {
      mid = lookPose(new Vector3(...frame.position), new Vector3(...frame.target), new Vector3(0, 1, 0), effectiveFov(frame.fov, cam.aspect));
    } else {
      mid = lookPose(glassAt.clone().addScaledVector(normal, 1.55), glassAt, new Vector3(0, 1, 0), effectiveFov(36, cam.aspect));
    }

    // the last pose: outside the glass, square on to the photo, showing as much of it as fits
    const gap = Math.max(0.2, glassAt.clone().sub(rect.centre).dot(normal));
    const show = Math.min(rect.v.length(), rect.u.length() / cam.aspect) * OUTSIDE.fill;
    // a cover fit crops the photo's height by (1 - show / height); `focusY` says how that crop is shared
    const vMid = OUTSIDE.focusY + (0.5 - OUTSIDE.focusY) * Math.min(1, show / rect.v.length());
    const middle = rect.centre.clone().addScaledVector(rect.v, vMid - 0.5);
    const tan = Math.tan((mid.fov * Math.PI) / 360);
    const d = Math.min(show / 2 / tan, gap * 0.8);
    const fov = (2 * Math.atan(show / 2 / d) * 180) / Math.PI;
    this.mid = mid;
    this.via.copy(glassAt).addScaledVector(normal, -Math.min(0.5, gap * 0.45));
    this.via.y = mid.p.y;
    this.to = lookPose(middle.clone().addScaledVector(normal, d), middle, up, fov);
    return true;
  }
}
