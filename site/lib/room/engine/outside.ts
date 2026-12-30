import { Matrix4, PerspectiveCamera, Quaternion, Vector3, type BufferAttribute, type Mesh, type Object3D } from "three";
import { effectiveFov, type CameraFrame } from "./camera";
import { fitSkyToHero } from "./skyfit";

/**
 * The window (direction 2): the camera goes to the `window` frame, pushes on through the glass
 * until the sky photo fills the picture, framed as the portfolio's first screen frames the same
 * photo; the page then goes to the portfolio (ui/outside.ts). Coming back runs it in reverse. While this runs it owns the camera (the engine
 * skips the orbit rig) and hands back exactly the pose it took.
 *
 * ===== TUNE HERE =====
 */
export const OUTSIDE = {
  /** The last pose stands at least this far (m) beyond the glass, so no wall or frame is in the picture. */
  clearOutside: 0.4,
  /** Camera move, seconds: to the window, then through it. */
  moveSeconds: 1.6,
  /** Share of the move spent getting to the window frame. */
  toWindow: 0.48,
  /** The hero photo starts fading in this far through the move (0..1): by then the ease has all but settled and the dome already coincides with it (skyfit.ts)... */
  coverAt: 0.95,
  /** ...and takes this long (ui.css .sky-hold transition must match). Move + fade is about 1.6 s. The hero photo (RoomApp) fades in over the dome only once the camera is almost at rest, so the two skies do not drift against each other. */
  fadeSeconds: 0.4,
  /** Coming back: seconds from the sky to where the visitor was. */
  returnSeconds: 1.2,
  /** How much of the photo the final view shows: 1 matches a cover fit exactly. */
  fill: 1,
  /**
   * Vertical crop of the final view, as the portfolio's hero has it (`background-position: center 42%`
   * on a cover-fitted photo, Portfolio components/sections/Hero.tsx + globals.css .hs-bg): 0.5 is centred.
   */
  focusY: 0.42,
  /**
   * Where the portfolio's hero photo (site/public/images/hero-bg.jpg, 2400 x 1600) sits inside the
   * room's sky texture (public/room/tex/sky.jpg, 2560 x 1747), in the texture's uv (v = 0 at the
   * top row). Measured by image registration (RMS error about 4 grey levels): the hero is a centred
   * crop. The camera lands on this crop, so the hand-over to /home lines up (moon on moon).
   * Use [0, 1] for both if room-src ever makes sky.jpg the hero file itself.
   */
  /** Aspect (width / height) of the photo inside the padded sky texture (hero-bg.jpg: 2400 x 1600). */
  photoAspect: 1.5,
  heroInSky: { u: [261 / 2560, 2301 / 2560], v: [194 / 1747, 1554 / 1747] },
} as const;

export type OutsidePhase = "start" | "cover" | "arrived" | "return" | "inside";

interface Pose {
  p: Vector3;
  q: Quaternion;
  fov: number;
  /** The projection's aspect; the canvas's own unless the sky fit asks for an anamorphic squeeze. */
  aspect: number;
}

export interface OutsideDeps {
  camera: PerspectiveCamera;
  reducedMotion: boolean;
  /** The `window` frame of cameras.json, if the asset set has one. */
  frame(): CameraFrame | null;
  /** The sky backdrop mesh and the glass, to work out the poses from. */
  backdrop(): Mesh | null;
  glass(): Object3D | null;
  /** The grade's colour match to the hero photo, 0..1 (grade.ts SKY_MATCH). */
  skyMatch(k: number): void;
  emit(phase: OutsidePhase, seconds: number): void;
}

/** Zero speed and zero acceleration at both ends: the long slow settle the move ends on. */
const smoother = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const _m = new Matrix4();

function lookPose(position: Vector3, target: Vector3, up: Vector3, fov: number, aspect: number): Pose {
  _m.lookAt(position, target, up);
  return { p: position.clone(), q: new Quaternion().setFromRotationMatrix(_m), fov, aspect };
}

/** The photo's rectangle on the backdrop (uv 0..1) in world space, from the quad's own vertices. */
export function photoRect(mesh: Mesh): { centre: Vector3; u: Vector3; v: Vector3 } | null {
  const pos = mesh.geometry.getAttribute("position") as BufferAttribute | undefined;
  const uv = mesh.geometry.getAttribute("uv") as BufferAttribute | undefined;
  if (!pos || !uv || pos.count < 3) return null;
  mesh.updateWorldMatrix(true, false);
  const P = (i: number) => new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
  // The backdrop may be a grid whose outer bands stretch the photo's edges (uv is not one affine
  // map over the whole mesh): use the triangle that holds the middle of the photo.
  const index = mesh.geometry.index;
  const tris = index ? index.count / 3 : Math.floor(pos.count / 3);
  let best: { centre: Vector3; u: Vector3; v: Vector3 } | null = null;
  for (let t = 0; t < tris; t++) {
    const [i0, i1, i2] = index
      ? [index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2)]
      : [t * 3, t * 3 + 1, t * 3 + 2];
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
    const U = e1
      .clone()
      .multiplyScalar(d / det)
      .addScaledVector(e2, -b / det);
    const V = e2
      .clone()
      .multiplyScalar(a / det)
      .addScaledVector(e1, -c / det);
    best = {
      centre: p0
        .clone()
        .addScaledVector(U, 0.5 - u0)
        .addScaledVector(V, 0.5 - v0),
      u: U,
      v: V,
    };
    if (inside) return best;
  }
  return best;
}

/**
 * A stand-in photo rectangle for a backdrop that carries no uv (the sky then has no picture on it
 * and shows as a flat colour): a hero-shaped plane a little outside the glass, facing the room. The
 * push through the window still runs and the hero layer (RoomApp) covers it at the end.
 */
export function fallbackRect(sky: Mesh, glass: Object3D | null): { centre: Vector3; u: Vector3; v: Vector3 } | null {
  sky.updateWorldMatrix(true, false);
  const at = new Vector3();
  const from = glass ? glass.getWorldPosition(at) : at.setFromMatrixPosition(sky.matrixWorld);
  const sky0 = new Vector3().setFromMatrixPosition(sky.matrixWorld);
  const out = sky0.clone().sub(from);
  out.y = 0;
  if (out.lengthSq() < 1e-6) return null;
  out.normalize();
  const width = 3;
  const sideways = new Vector3(-out.z, 0, out.x).multiplyScalar(width);
  return {
    centre: from.clone().addScaledVector(out, 1.6),
    u: sideways,
    v: new Vector3(0, width / OUTSIDE.photoAspect, 0),
  };
}

export class Outside {
  /** 'going' / 'returning' while the camera is on its way; 'out' once the sky covers the room. */
  state: "room" | "going" | "out" | "returning" = "room";
  private t = 0;
  private covered = false;
  private from: Pose | null = null;
  private mid: Pose | null = null;
  private to: Pose | null = null;
  /** A point just outside the glass: the push goes out through the pane before it drifts to the photo's middle. */
  private via = new Vector3();
  /** Worst pixel error of the end pose against the hero (a 900 px tall viewport); NaN without a fit. Tooling. */
  fitError = NaN;

  constructor(private readonly deps: OutsideDeps) {}

  /** True while this owns the camera. */
  get driving(): boolean {
    return this.state !== "room";
  }

  /** Can the move be made at all (there is a sky to fly into)? */
  available(): boolean {
    return !!this.deps.backdrop();
  }

  go(): boolean {
    if (this.state !== "room") return false;
    const cam = this.deps.camera;
    this.from = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov, aspect: cam.aspect };
    if (!this.plan()) return false;
    this.state = "going";
    this.t = 0;
    this.covered = false;
    this.deps.emit("start", OUTSIDE.moveSeconds + OUTSIDE.fadeSeconds * (1 - OUTSIDE.coverAt));
    if (this.deps.reducedMotion) {
      // a plain cross-fade: the camera stays where it is
      this.covered = true;
      this.deps.emit("cover", OUTSIDE.fadeSeconds);
    }
    return true;
  }

  back(): boolean {
    if (this.state !== "out" && this.state !== "going") return false;
    // from part-way out, come back from wherever the camera has got to
    const k = this.state === "out" ? 0 : 1 - this.progress();
    this.state = "returning";
    this.t = k * OUTSIDE.returnSeconds;
    this.deps.emit("return", OUTSIDE.returnSeconds - this.t);
    return true;
  }

  update(dt: number): void {
    if (this.state === "room" || this.state === "out") return;
    this.t += dt;
    const reduced = this.deps.reducedMotion;
    if (this.state === "going") {
      if (reduced) {
        if (this.t >= OUTSIDE.fadeSeconds) this.arrive();
        return;
      }
      const u = this.progress();
      this.apply(u);
      if (!this.covered && u >= OUTSIDE.coverAt) {
        this.covered = true;
        this.deps.emit("cover", OUTSIDE.fadeSeconds);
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
        cam.aspect = f.aspect;
        cam.updateProjectionMatrix();
        this.deps.skyMatch(0);
        this.state = "room";
        this.deps.emit("inside", 0);
      }
    }
  }

  /** Drops the move at once and gives the camera back as it was taken (a page restored from the back cache). */
  reset(): void {
    if (this.state === "room") return;
    const f = this.from;
    if (f) {
      const cam = this.deps.camera;
      cam.position.copy(f.p);
      cam.quaternion.copy(f.q);
      cam.fov = f.fov;
      cam.aspect = f.aspect;
      cam.updateProjectionMatrix();
    }
    this.deps.skyMatch(0);
    this.state = "room";
    this.deps.emit("inside", 0);
  }

  private progress(): number {
    return Math.min(1, this.t / OUTSIDE.moveSeconds);
  }

  private arrive(): void {
    this.state = "out";
    this.deps.emit("arrived", 0);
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
      k = returning ? smooth(s) : smoother(s);
      // the picture's grade eases to the hero photo's colour over the second half of the push
      this.deps.skyMatch(smoother((s - 0.35) / 0.65));
    }
    if (u < w) this.deps.skyMatch(0);
    if (u < w) cam.position.lerpVectors(x.p, y.p, k);
    else {
      // out through the pane first (a curve by way of `via`), not through the wall beside it
      const m = 1 - k;
      cam.position
        .copy(x.p)
        .multiplyScalar(m * m)
        .addScaledVector(this.via, 2 * m * k)
        .addScaledVector(y.p, k * k);
    }
    cam.quaternion.slerpQuaternions(x.q, y.q, k);
    const fov = x.fov + (y.fov - x.fov) * k;
    const aspect = x.aspect + (y.aspect - x.aspect) * k;
    if (Math.abs(fov - cam.fov) > 1e-4 || Math.abs(aspect - cam.aspect) > 1e-5) {
      cam.fov = fov;
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }
  }

  private plan(): boolean {
    const cam = this.deps.camera;
    const sky = this.deps.backdrop();
    const rect = sky ? (photoRect(sky) ?? fallbackRect(sky, this.deps.glass())) : null;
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
      mid = lookPose(
        new Vector3(...frame.position),
        new Vector3(...frame.target),
        new Vector3(0, 1, 0),
        effectiveFov(frame.fov, cam.aspect),
        cam.aspect,
      );
    } else {
      mid = lookPose(
        glassAt.clone().addScaledVector(normal, 1.55),
        glassAt,
        new Vector3(0, 1, 0),
        effectiveFov(36, cam.aspect),
        cam.aspect,
      );
    }

    // the hero's crop of the sky photo (OUTSIDE.heroInSky): its centre and its u / v extents
    const crop = OUTSIDE.heroInSky;
    const photoU = rect.u.clone().multiplyScalar(crop.u[1] - crop.u[0]);
    const photoV = rect.v.clone().multiplyScalar(crop.v[1] - crop.v[0]);
    const photoCentre = rect.centre
      .clone()
      .addScaledVector(rect.u, (crop.u[0] + crop.u[1]) / 2 - 0.5)
      .addScaledVector(rect.v, (crop.v[0] + crop.v[1]) / 2 - 0.5);
    // the last pose: outside the glass, square on to the photo, showing as much of it as fits
    const gap = Math.max(0.2, glassAt.clone().sub(photoCentre).dot(normal));
    const show = Math.min(photoV.length(), photoU.length() / cam.aspect) * OUTSIDE.fill;
    // a cover fit crops the photo's height by (1 - show / height); `focusY` says how that crop is shared
    const vMid = OUTSIDE.focusY + (0.5 - OUTSIDE.focusY) * Math.min(1, show / photoV.length());
    const middle = photoCentre.clone().addScaledVector(photoV, vMid - 0.5);
    const tan = Math.tan((mid.fov * Math.PI) / 360);
    const d = Math.min(show / 2 / tan, gap * 0.8);
    const fov = (2 * Math.atan(show / 2 / d) * 180) / Math.PI;
    this.mid = mid;
    this.via.copy(glassAt).addScaledVector(normal, -Math.min(0.5, gap * 0.45));
    this.via.y = mid.p.y;
    this.to = lookPose(middle.clone().addScaledVector(normal, d), middle, up, fov, cam.aspect);
    // The pose that registers the dome with the hero at this aspect (skyfit.ts: position, roll,
    // field of view and the sky's anamorphic aspect, solved on the mesh's own uv). The plane-based
    // pose above is only the fallback for a backdrop that cannot be fitted.
    try {
      const fit = sky
        ? fitSkyToHero(sky, {
            aspect: cam.aspect,
            crop: OUTSIDE.heroInSky,
            photoAspect: OUTSIDE.photoAspect,
            focusY: OUTSIDE.focusY,
            anchor: 0.05,
            minZ: glassAt.z + OUTSIDE.clearOutside,
          })
        : null;
      if (fit && fit.maxErrorPx < 20) {
        this.to = { p: fit.position, q: fit.quaternion, fov: fit.fov, aspect: fit.aspect };
        this.fitError = fit.maxErrorPx;
      }
    } catch {
      /* keep the plane-based pose */
    }
    return true;
  }
}
