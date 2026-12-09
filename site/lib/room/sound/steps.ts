/**
 * Footsteps (plan/reviews/reference-felix.md S5). Pure: the engine feeds it the camera's floor
 * position each frame while the visitor walks under their own steam (WASD, or a click on the floor),
 * and it says when a foot lands, on what, and whether that board creaks.
 *
 * The engine turns each step into a `step` event on the room bus; sound plays the footstep from
 * it, and the camera may bob in time with it.
 */

export type Surface = 'wood' | 'rug';

export interface StepEvent {
  surface: Surface;
  /** Floor position of the landing foot. */
  x: number;
  z: number;
  /** 0 left, 1 right: alternates. */
  foot: 0 | 1;
  /** This board creaks (one of the room's fixed creaky boards). */
  creak: boolean;
  /** The last, softer step as the visitor comes to a stop. */
  last: boolean;
  /** Walking speed when the foot landed, m/s. */
  speed: number;
}

export interface FloorRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface StepperOptions {
  /** Distance between footfalls, metres. */
  stride?: number;
  /** The rug's footprint on the floor (soft steps); null: all wood. */
  rug?: FloorRect | null;
  /** Fixed creaky boards: floor points and how near (m) a foot must land to make one creak. */
  creaks?: ReadonlyArray<{ x: number; z: number; r?: number }>;
}

export const STRIDE = 0.65;

export function surfaceAt(x: number, z: number, rug: FloorRect | null | undefined): Surface {
  if (rug && x >= rug.minX && x <= rug.maxX && z >= rug.minZ && z <= rug.maxZ) return 'rug';
  return 'wood';
}

export class Stepper {
  stride: number;
  rug: FloorRect | null;
  creaks: Array<{ x: number; z: number; r: number }>;
  private travelled = 0;
  private sinceStep = 0;
  private last: { x: number; z: number } | null = null;
  private foot: 0 | 1 = 0;
  private moving = false;
  /** Index of the board that creaked last: it does not creak again until the visitor has left it. */
  private creaked = -1;

  constructor(o: StepperOptions = {}) {
    this.stride = o.stride ?? STRIDE;
    this.rug = o.rug ?? null;
    this.creaks = (o.creaks ?? []).map((c) => ({ x: c.x, z: c.z, r: c.r ?? 0.35 }));
  }

  /**
   * Feed the camera's floor position. `walking`: the visitor is walking (not flying to a frame).
   * Returns a step when a foot lands this frame, else null.
   */
  update(x: number, z: number, dt: number, walking: boolean): StepEvent | null {
    if (!walking) {
      this.last = null;
      // came to a halt part way through a stride: one softer closing step
      const stop = this.moving && this.travelled > this.stride * 0.35 ? this.make(x, z, 0, true) : null;
      this.moving = false;
      this.travelled = 0;
      this.sinceStep = 0;
      return stop;
    }
    if (!this.last) {
      this.last = { x, z };
      // the first step comes a little sooner than a full stride: you lift a foot to start
      this.travelled = this.stride * 0.55;
      return null;
    }
    const d = Math.hypot(x - this.last.x, z - this.last.z);
    this.last.x = x;
    this.last.z = z;
    // teleports (a cut, a respawn) are not steps
    if (d > 1) return null;
    this.travelled += d;
    this.sinceStep += dt;
    const speed = dt > 0 ? d / dt : 0;
    if (speed > 0.05) this.moving = true;
    else if (this.moving && speed < 0.02 && this.sinceStep > 0.35) {
      // coasting to rest under walking=true (target reached): treat as a stop
      const stop = this.travelled > this.stride * 0.35 ? this.make(x, z, 0, true) : null;
      this.moving = false;
      this.travelled = 0;
      return stop;
    }
    if (this.travelled >= this.stride) {
      this.travelled -= this.stride;
      return this.make(x, z, speed, false);
    }
    return null;
  }

  private make(x: number, z: number, speed: number, last: boolean): StepEvent {
    this.foot = this.foot === 0 ? 1 : 0;
    this.sinceStep = 0;
    let creak = false;
    let on = -1;
    for (let i = 0; i < this.creaks.length; i++) {
      const c = this.creaks[i]!;
      if (Math.hypot(x - c.x, z - c.z) <= c.r) {
        on = i;
        break;
      }
    }
    const surface = surfaceAt(x, z, this.rug);
    if (on >= 0 && on !== this.creaked && surface === 'wood') creak = true;
    this.creaked = on;
    if (last) this.travelled = 0;
    return { surface, x, z, foot: this.foot, creak, last, speed };
  }
}
