import { Box3, Vector3, type Mesh, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from "three";
import { CameraLife, type LifeState } from "./breath";
import { createDust, type Dust } from "./dust";
import { LIGHTS, createSurface, loadDetailMap, type Surface } from "./surface";

/**
 * Runtime visual immersion (reference review V2, V3, V4, V5), wired into the engine at one place:
 * created once the room has loaded, updated once per frame after the camera has been placed,
 * told the quality level, disposed with the room.
 *
 *   full    everything (Full, and Auto at pixel ratio 1 or more)
 *   reduced fewer dust motes (Auto below pixel ratio 1)
 *   low     no dust, no detail, no live specular (Smooth); camera life stays (it costs nothing)
 */

export type VisualLevel = "full" | "reduced" | "low";

export interface VisualFrame {
  /** Lamp share of light: 1 on, 0 off (1 - the light-map mix). */
  lampOn: number;
  /** The red event, 0..1. */
  red: number;
  /** Canvas height in device pixels (dust point size). */
  heightPx: number;
  life: LifeState;
}

export interface Visuals {
  update(dt: number, f: VisualFrame): void;
  setLevel(level: VisualLevel): void;
  /** A footstep was heard (the sound's `step` event). */
  step(): void;
  /** The camera offset is easing (breathing or bob): keep drawing at least at the idle cadence. */
  readonly active: boolean;
  dispose(): void;
}

export interface VisualOptions {
  scene: Scene;
  root: Object3D;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  reducedMotion: boolean;
  /** Where the detail texture lives (`${base}tex/detail/micro.webp`). */
  detailUrl: string;
  signal: AbortSignal;
}

const _v = new Vector3();

/** The bulb's centre and the cone's axis: from the bulb to the middle of the shade's mouth. */
export function lampGeometry(root: Object3D): { position: Vector3; axis: Vector3 } | null {
  const bulb = root.getObjectByName("lamp__bulb") as Mesh | undefined;
  if (!bulb?.isMesh) return null;
  const position = new Box3().setFromObject(bulb).getCenter(new Vector3());
  const glow = root.getObjectByName("lamp__glow") as Mesh | undefined;
  const axis = new Vector3(0, -1, 0);
  const pos = glow?.isMesh ? glow.geometry.getAttribute("position") : null;
  if (glow && pos) {
    glow.updateWorldMatrix(true, false);
    const pts: { d: number; x: number; y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(glow.matrixWorld);
      pts.push({ d: _v.distanceTo(position), x: _v.x, y: _v.y, z: _v.z });
    }
    pts.sort((a, b) => b.d - a.d);
    const rim = pts.slice(0, Math.max(1, Math.floor(pts.length / 4)));
    const c = new Vector3();
    for (const p of rim) c.add(_v.set(p.x, p.y, p.z));
    c.multiplyScalar(1 / rim.length);
    if (c.distanceTo(position) > 0.02) axis.copy(c).sub(position).normalize();
  }
  return { position, axis };
}

/** The window glass: centre, size, and the direction into the room. */
export function windowGeometry(
  root: Object3D,
): { center: Vector3; width: number; height: number; inward: Vector3 } | null {
  const glass = root.getObjectByName("window__glass") ?? root.getObjectByName("window_glass");
  if (!glass) return null;
  const box = new Box3().setFromObject(glass);
  const room = new Box3().setFromObject(root);
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  const roomC = room.getCenter(new Vector3());
  // the glass is thinnest across its normal
  const inward = new Vector3();
  if (size.x <= size.y && size.x <= size.z) inward.set(Math.sign(roomC.x - center.x) || 1, 0, 0);
  else inward.set(0, 0, Math.sign(roomC.z - center.z) || -1);
  const width = inward.x !== 0 ? size.z : size.x;
  return { center, width, height: size.y, inward };
}

export function createVisuals(opts: VisualOptions): Visuals {
  const lamp = lampGeometry(opts.root);
  const win = windowGeometry(opts.root);
  const surface: Surface = createSurface({ root: opts.root, lamp });
  const dust: Dust = createDust({
    scene: opts.scene,
    lamp,
    window: win,
    reducedMotion: opts.reducedMotion,
    coneInner: LIGHTS.coneInner,
    coneOuter: LIGHTS.coneOuter,
  });
  const life = new CameraLife(opts.camera, opts.reducedMotion);
  let level: VisualLevel = "full";
  let disposed = false;
  let detailAsked = false;
  /** Frames drawn: the detail texture is fetched once the room is on screen, not during the load. */
  let frames = 0;

  const askDetail = () => {
    if (detailAsked || level === "low") return;
    detailAsked = true;
    loadDetailMap(opts.detailUrl, opts.renderer, opts.signal)
      .then((tex) => {
        if (disposed) tex?.dispose();
        else surface.setDetailMap(tex);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name !== "AbortError") console.warn("[room] detail texture failed", err);
      });
  };

  return {
    get active() {
      return life.active;
    },
    update(dt, f) {
      if (!detailAsked && ++frames > 45) askDetail();
      life.update(dt, f.life);
      surface.update(f.lampOn, f.red);
      dust.update(dt, f.lampOn, f.red, f.heightPx, opts.camera.fov);
    },
    setLevel(l) {
      level = l;
      surface.setLevel(l === "low" ? "low" : "full");
      dust.setLevel(l === "low" ? "off" : l === "reduced" ? "reduced" : "full");
      if (frames > 45) askDetail();
    },
    step() {
      life.step();
    },
    dispose() {
      disposed = true;
      surface.dispose();
      dust.dispose();
    },
  };
}
