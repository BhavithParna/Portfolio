/**
 * The portfolio's hero (public/images/hero-night.jpg, 2400 x 1600) is a plain perspective picture of
 * the night outside the window, taken from the dome's centre toward `az`, `el` (degrees; az from
 * straight out toward +x, which is picture-left, el up) with no roll, `tan` the tangent of half its
 * width (scripts/city/: build_city.py --hero, hero.py). The window's fly-through lands on it.
 *
 * The dome's uv (city.ts) is the same projection: a direction's point on the picture plane one
 * unit out along the hero's centre, u = 0.5 + x / 4, v = 0.5 - y / 4. A pinhole camera near the
 * dome's centre then registers the dome with the hero exactly (skyfit.ts).
 */
export const CITY_HERO = { az: -32, el: 5, tan: Math.tan((21 * Math.PI) / 180), aspect: 1.5 } as const;

const UV_SCALE = 0.25;

/** The hero's rectangle in the dome's uv. */
export const HERO_IN_SKY = {
  u: [0.5 - UV_SCALE * CITY_HERO.tan, 0.5 + UV_SCALE * CITY_HERO.tan] as const,
  v: [0.5 - (UV_SCALE * CITY_HERO.tan) / CITY_HERO.aspect, 0.5 + (UV_SCALE * CITY_HERO.tan) / CITY_HERO.aspect] as const,
};

const D = Math.PI / 180;
const F = [Math.cos(CITY_HERO.el * D) * Math.sin(CITY_HERO.az * D), Math.sin(CITY_HERO.el * D), Math.cos(CITY_HERO.el * D) * Math.cos(CITY_HERO.az * D)] as const;
// right = F x up(0,1,0), normalised; up = right x F
const rl = Math.hypot(F[2], F[0]);
const R = [-F[2] / rl, 0, F[0] / rl] as const;
const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]] as const;

/** The dome's uv for a unit direction (x, y, z) from its centre (world axes). */
export function skyUv(x: number, y: number, z: number): [number, number] {
  const f = Math.max(0.1, x * F[0] + y * F[1] + z * F[2]);
  const px = (x * R[0] + y * R[1] + z * R[2]) / f;
  const py = (x * U[0] + y * U[1] + z * U[2]) / f;
  return [0.5 + UV_SCALE * px, 0.5 - UV_SCALE * py];
}
