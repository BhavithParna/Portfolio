import { Matrix4, Quaternion, Vector3, type BufferAttribute, type Mesh } from "three";

/**
 * Where the camera has to stand and look for the sky dome to register with the portfolio's hero
 * photo (object-fit: cover; object-position: center 42%) at a given aspect. Pure maths on the
 * mesh's own triangles (no raycasts, no DOM), so it is exact for whatever the dome is, and tested
 * offline (scripts/skyfit.test.mjs).
 *
 * Method: the hero's displayed rectangle is a grid of screen points (5 x 5). Each point's uv in
 * the sky texture is known (the cover crop + where the hero sits in sky.jpg); the dome's world
 * position for that uv is found by interpolating the mesh's own uv0 -> position inside its
 * triangles (what the GPU does, so chords included). The camera (position, orientation with roll,
 * field of view: 7 numbers) is then solved so those world points project to their screen points,
 * Levenberg-Marquardt on the pixel error, with a faint pull to the dome's centre of curvature.
 */

export interface SkyCrop {
  /** Where the hero photo sits in the sky texture, uv, v = 0 at the top row. */
  u: readonly [number, number];
  v: readonly [number, number];
}

export interface SkyFit {
  position: Vector3;
  quaternion: Quaternion;
  /** Vertical field of view, degrees. */
  fov: number;
  /**
   * The projection's own aspect (width / height of the view volume). It differs from the canvas's:
   * the sky photo is painted on the dome with more pixels per degree across than up, so a plain
   * pinhole can never show it at the hero's proportions. Set `camera.aspect` to this while the
   * move settles (an anamorphic squeeze, eased in) and the dome registers with the hero.
   */
  aspect: number;
  /** Worst error over the 5 x 5 grid, in pixels of a viewport `refHeight` tall. */
  maxErrorPx: number;
  rmsErrorPx: number;
  /** The dome's centre of curvature (world), where the fit started. */
  centre: Vector3;
}

interface Tri {
  a: Vector3;
  b: Vector3;
  c: Vector3;
  ua: number;
  va: number;
  ub: number;
  vb: number;
  uc: number;
  vc: number;
}

/** The hero's cover crop: where screen point (x, y) in -1..1 lands on the photo, 0..1, v down. */
export function heroUv(x: number, y: number, aspect: number, photoAspect: number, focusY: number): [number, number] {
  const fx = Math.min(1, aspect / photoAspect);
  const fy = Math.min(1, photoAspect / aspect);
  return [(1 - fx) / 2 + ((x + 1) / 2) * fx, (1 - fy) * focusY + ((1 - y) / 2) * fy];
}

function triangles(mesh: Mesh): Tri[] {
  const pos = mesh.geometry.getAttribute("position") as BufferAttribute;
  const uv = mesh.geometry.getAttribute("uv") as BufferAttribute;
  mesh.updateWorldMatrix(true, false);
  const P = (i: number) => new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
  const index = mesh.geometry.index;
  const n = index ? index.count / 3 : Math.floor(pos.count / 3);
  const out: Tri[] = [];
  for (let t = 0; t < n; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    out.push({
      a: P(i0),
      b: P(i1),
      c: P(i2),
      ua: uv.getX(i0),
      va: uv.getY(i0),
      ub: uv.getX(i1),
      vb: uv.getY(i1),
      uc: uv.getX(i2),
      vc: uv.getY(i2),
    });
  }
  return out;
}

/** World point of the surface at texture uv (u, v), interpolated inside the mesh's triangles. */
function surfaceAt(tris: readonly Tri[], u: number, v: number): Vector3 | null {
  let best: { p: Vector3; miss: number } | null = null;
  for (const t of tris) {
    const du1 = t.ub - t.ua;
    const dv1 = t.vb - t.va;
    const du2 = t.uc - t.ua;
    const dv2 = t.vc - t.va;
    const det = du1 * dv2 - dv1 * du2;
    if (Math.abs(det) < 1e-12) continue;
    const s1 = ((u - t.ua) * dv2 - (v - t.va) * du2) / det;
    const s2 = ((v - t.va) * du1 - (u - t.ua) * dv1) / det;
    const miss = Math.max(0, -s1, -s2, s1 + s2 - 1);
    if (miss < 1e-7)
      return new Vector3()
        .copy(t.a)
        .addScaledVector(t.b.clone().sub(t.a), s1)
        .addScaledVector(t.c.clone().sub(t.a), s2);
    if (!best || miss < best.miss)
      best = {
        p: new Vector3().copy(t.a).addScaledVector(t.b.clone().sub(t.a), s1).addScaledVector(t.c.clone().sub(t.a), s2),
        miss,
      };
  }
  return best && best.miss < 2e-3 ? best.p : null;
}

/** Centre of the sphere the vertices lie on (linear least squares on |p|^2 = 2 c.p + k). */
function sphereCentre(tris: readonly Tri[]): Vector3 {
  const rows: number[][] = [];
  for (const t of tris) for (const p of [t.a, t.b, t.c]) rows.push([2 * p.x, 2 * p.y, 2 * p.z, 1, p.lengthSq()]);
  const A = [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0]);
  for (const r of rows)
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) A[i]![j]! += r[i]! * (j < 4 ? r[j]! : r[4]!);
  const x = gauss(A, 4);
  return new Vector3(x[0]!, x[1]!, x[2]!);
}

/** Solves the n x n system held in the first n columns / column n of `m` (in place). */
function gauss(m: number[][], n: number): number[] {
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    if (Math.abs(m[piv]![c]!) < 1e-18) return new Array<number>(n).fill(0);
    [m[c], m[piv]] = [m[piv]!, m[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / m[c]![c]!;
      for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  return m.slice(0, n).map((row, i) => row[n]! / row[i]!);
}

const _m = new Matrix4();
const _inv = new Quaternion();
const _v = new Vector3();

export interface FitOptions {
  aspect: number;
  crop: SkyCrop;
  photoAspect: number;
  focusY: number;
  /** Metres of camera offset from the dome's centre that cost as much as one pixel. Default 0.05. */
  anchor?: number;
  /** Pixel scale of the reported error (viewport height). */
  refHeight?: number;
  /** The camera must stay at or beyond this world z (outside the glass and the wall reveal). */
  minZ?: number;
  /** Fix the camera at the dome's centre of curvature (position not solved). */
  centred?: boolean;
}

export function fitSkyToHero(mesh: Mesh, opts: FitOptions): SkyFit | null {
  const { aspect, crop, photoAspect, focusY } = opts;
  const H = opts.refHeight ?? 900;
  const tris = triangles(mesh);
  if (!tris.length) return null;
  const centre = sphereCentre(tris);
  // where the camera starts, and is pulled back to: the centre of curvature, kept outside the glass
  const base = centre.clone();
  if (opts.minZ !== undefined) base.z = Math.max(base.z, opts.minZ);

  // the 5 x 5 grid: screen points and the dome points that must land on them
  const scr: [number, number][] = [];
  const world: Vector3[] = [];
  const e = 0.9995; // the very edge sits on the uv of the photo's own edge: stay a hair inside
  for (const y of [-1, -0.5, 0, 0.5, 1]) {
    for (const x of [-1, -0.5, 0, 0.5, 1]) {
      const [pu, pv] = heroUv(x * e, y * e, aspect, photoAspect, focusY);
      const w = surfaceAt(tris, crop.u[0] + pu * (crop.u[1] - crop.u[0]), crop.v[0] + pv * (crop.v[1] - crop.v[0]));
      if (!w) return null;
      scr.push([x, y]);
      world.push(w);
    }
  }
  const mid = world[12]!;

  // start: at the centre, looking at the hero's middle, field of view from its top / bottom middles
  const up0 = new Vector3(0, 1, 0);
  _m.lookAt(base, mid, up0);
  const q0 = new Quaternion().setFromRotationMatrix(_m);
  const dTop = world[22]!.clone().sub(base).normalize();
  const dBot = world[2]!.clone().sub(base).normalize();
  const fov0 = Math.min(150, Math.max(5, (dTop.angleTo(dBot) * 180) / Math.PI));

  const dL = world[12 - 2]!.clone().sub(base).normalize();
  const dR = world[12 + 2]!.clone().sub(base).normalize();
  const A0 = Math.tan(dL.angleTo(dR) / 2) / Math.tan(dTop.angleTo(dBot) / 2);
  const anchor = opts.anchor ?? 0.05;
  // parameters: [rx ry rz (rotation vector)], [dlogfov], [px py pz], [dlog virtual aspect]
  const pose = (x: number[]) => {
    const p = base.clone();
    if (!opts.centred) p.add(new Vector3(x[4]!, x[5]!, x[6]!));
    if (opts.minZ !== undefined) p.z = Math.max(p.z, opts.minZ);
    const q = q0
      .clone()
      .multiply(
        new Quaternion().setFromAxisAngle(
          _v.set(x[0]!, x[1]!, x[2]!).normalize().multiplyScalar(1),
          Math.hypot(x[0]!, x[1]!, x[2]!),
        ),
      );
    return { p, q, fov: Math.min(150, Math.max(3, fov0 * Math.exp(x[3]!))), A: A0 * Math.exp(x[7]!) };
  };
  const residual = (x: number[]): number[] => {
    const { p, q, fov, A } = pose(x);
    _inv.copy(q).invert();
    const th = Math.tan((fov * Math.PI) / 360);
    const out: number[] = [];
    for (let i = 0; i < world.length; i++) {
      _v.copy(world[i]!).sub(p).applyQuaternion(_inv);
      const z = -_v.z;
      // a point behind the camera: a big, smooth penalty instead of a flipped projection
      const zz = Math.max(z, 1e-3);
      const nx = _v.x / zz / (th * A);
      const ny = _v.y / zz / th;
      out.push((nx - scr[i]![0]) * (H / 2) * aspect, (ny - scr[i]![1]) * (H / 2));
    }
    if (!opts.centred) out.push(x[4]! / anchor, x[5]! / anchor, x[6]! / anchor);
    return out;
  };
  const cost = (r: number[]) => r.reduce((a, b) => a + b * b, 0);

  // Levenberg-Marquardt on 7 (or 4) numbers, numeric Jacobian
  const n = opts.centred ? 5 : 8;
  const idx = opts.centred ? [0, 1, 2, 3, 7] : [0, 1, 2, 3, 4, 5, 6, 7];
  let x = new Array<number>(8).fill(0);
  let r = residual(x);
  let lambda = 1e-2;
  for (let it = 0; it < 60; it++) {
    const J: number[][] = [];
    for (const k of idx) {
      const x2 = x.slice();
      x2[k] = x2[k]! + 1e-5;
      const r2 = residual(x2);
      J.push(r2.map((v, i) => (v - r[i]!) / 1e-5));
    }
    const A = idx.map((_, a) => [
      ...idx.map(
        (__, b) =>
          J[a]!.reduce((s, v, i) => s + v * J[b]![i]!, 0) +
          (a === b ? lambda * (J[a]!.reduce((s, v) => s + v * v, 0) + 1e-9) : 0),
      ),
      -J[a]!.reduce((s, v, i) => s + v * r[i]!, 0),
    ]);
    const d = gauss(A, n);
    const x3 = x.slice();
    idx.forEach((k, j) => (x3[k] = x3[k]! + d[j]!));
    const r3 = residual(x3);
    if (cost(r3) < cost(r)) {
      const step = Math.hypot(...d);
      x = x3;
      r = r3;
      lambda = Math.max(1e-9, lambda * 0.3);
      if (step < 1e-9) break;
    } else lambda *= 10;
    if (lambda > 1e12) break;
  }
  const { p, q, fov, A } = pose(x);
  let maxPx = 0;
  let sum = 0;
  for (let i = 0; i < world.length; i++) {
    const m = Math.hypot(r[i * 2]!, r[i * 2 + 1]!);
    maxPx = Math.max(maxPx, m);
    sum += m * m;
  }
  return {
    position: p,
    quaternion: q,
    fov,
    aspect: A,
    maxErrorPx: maxPx,
    rmsErrorPx: Math.sqrt(sum / world.length),
    centre,
  };
}
