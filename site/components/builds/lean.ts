import { COLS, ROWS } from "@/lib/builds/ascii";

/* The characters of a held picture lean away from the pointer and spring back. */

const REACH = 10; // cell widths
const MOST = 0.7; // cell widths, the furthest one leans
const PULL = 90,
  DRAG = 18; // the spring: back in about half a second, and no further

export class Lean {
  /** where each cell is, off its place, in cell widths */
  readonly x = new Float32Array(COLS * ROWS);
  readonly y = new Float32Array(COLS * ROWS);
  private readonly vx = new Float32Array(COLS * ROWS);
  private readonly vy = new Float32Array(COLS * ROWS);
  /** some cell is off its place */
  active = false;
  /** some cell is still on its way */
  moving = false;

  /** `at` is the pointer in cells of the picture, or null. */
  step(dt: number, at: { x: number; y: number } | null): void {
    if (!at && !this.active) return;
    const { x, y, vx, vy } = this,
      h = Math.min(dt, 1 / 30);
    let active = false,
      moving = false;
    for (let k = 0; k < x.length; k++) {
      let tx = 0,
        ty = 0;
      if (at) {
        const ox = (k % COLS) - at.x,
          oy = (Math.floor(k / COLS) - at.y) * 2,
          d = Math.hypot(ox, oy),
          u = d / REACH;
        if (u < 1 && d > 0.01) {
          // most a third of the way out, nothing at the pointer itself or at the rim
          const far = (MOST * 6.75 * u * (1 - u) ** 2) / d;
          tx = ox * far;
          ty = oy * far;
        }
      }
      if (!tx && !ty && !x[k] && !y[k]) continue;
      vx[k] += ((tx - x[k]) * PULL - vx[k] * DRAG) * h;
      vy[k] += ((ty - y[k]) * PULL - vy[k] * DRAG) * h;
      x[k] += vx[k] * h;
      y[k] += vy[k] * h;
      if (Math.abs(tx - x[k]) + Math.abs(ty - y[k]) + (Math.abs(vx[k]) + Math.abs(vy[k])) * 0.05 < 0.01) {
        x[k] = tx;
        y[k] = ty;
        vx[k] = vy[k] = 0;
      } else moving = true;
      if (x[k] || y[k]) active = true;
    }
    this.active = active;
    this.moving = moving;
  }

  reset(): void {
    if (!this.active) return;
    for (const a of [this.x, this.y, this.vx, this.vy]) a.fill(0);
    this.active = this.moving = false;
  }
}
