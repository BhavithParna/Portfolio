import {
  BufferAttribute,
  Box3,
  ClampToEdgeWrapping,
  Frustum,
  Matrix4,
  Color,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicMaterial,
  NoColorSpace,
  RepeatWrapping,
  Texture,
  Vector3,
  Vector4,
  type Camera,
  type Mesh,
  type Object3D,
} from 'three';
import { addShaderPatch, injectAfter } from '../engine/shaderPatch';
import { fetchBytes, fetchJSON, isAbortError, mimeFromUrl } from '../engine/net';
import { skyUv } from './hero';
import { Life, type CityData, type OutsideWorldEvent } from './life';
import {
  CITY_FRAGMENT_BODY,
  CITY_FRAGMENT_DECL,
  CITY_VERTEX_BODY,
  CITY_VERTEX_DECL,
  MAX_AVI,
  MAX_CARS,
  MAX_WIN_FAR,
  MAX_WIN_NEAR,
} from './shader';

/**
 * The night city behind the window (V1 of plan/reviews/reference-felix.md): the sky dome's
 * material, its textures (public/room/tex/city/, built by scripts/city/) and the life outside.
 *
 * The dome's uv is rewritten to a map of direction from its centre (hero.ts skyUv), so the
 * window's hand-off fit (outside.ts OUTSIDE.heroInSky, skyfit.ts) registers the dome with the
 * portfolio's hero, which is the same night seen over the same directions
 * (public/images/hero-night.jpg, made by scripts/city/hero.py).
 */

export const CITY_DIR = 'tex/city/';

export interface CityAssets {
  data: CityData;
  far: ImageBitmap;
  near: ImageBitmap;
  clouds: ImageBitmap;
}

async function bitmap(url: string, signal?: AbortSignal): Promise<ImageBitmap | null> {
  const got = await fetchBytes(url, { signal });
  if (!got) return null;
  return createImageBitmap(new Blob([got.buffer], { type: mimeFromUrl(url) }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

export async function loadCity(base: string, signal?: AbortSignal): Promise<CityAssets | null> {
  try {
    const dir = `${base}${CITY_DIR}`;
    const [data, far, near, clouds] = await Promise.all([
      fetchJSON<CityData>(`${dir}city.json`, signal),
      bitmap(`${dir}far.webp`, signal),
      bitmap(`${dir}near.webp`, signal),
      bitmap(`${dir}clouds.webp`, signal),
    ]);
    if (!data || !far || !near || !clouds) {
      for (const b of [far, near, clouds]) b?.close();
      return null;
    }
    return { data, far, near, clouds };
  } catch (err) {
    if (!isAbortError(err)) console.warn('[room] the city outside failed to load', err);
    return null;
  }
}

/** Testing hook: `?outside=rain|busy|still`. */
export function outsideModeFromUrl(search: string): 'rain' | 'busy' | 'still' | null {
  const m = /[?&]outside=(rain|busy|still)\b/.exec(search);
  return (m?.[1] as 'rain' | 'busy' | 'still' | undefined) ?? null;
}

function texture(b: ImageBitmap, repeat = false): Texture {
  const t = new Texture(b);
  t.flipY = false;
  t.premultiplyAlpha = false;
  t.colorSpace = NoColorSpace;
  t.wrapS = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  t.userData.bitmap = b;
  return t;
}

/** Centre of the sphere the dome's vertices lie on (least squares). */
export function domeCentre(meshes: readonly Mesh[]): Vector3 {
  const A = [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0]);
  const p = new Vector3();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const r = [2 * p.x, 2 * p.y, 2 * p.z, 1, p.lengthSq()];
      for (let a = 0; a < 4; a++) for (let b = 0; b < 5; b++) A[a]![b]! += r[a]! * r[b]!;
    }
  }
  for (let c = 0; c < 4; c++) {
    let piv = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[piv]![c]!)) piv = r;
    [A[c], A[piv]] = [A[piv]!, A[c]!];
    if (Math.abs(A[c]![c]!) < 1e-12) return new Vector3();
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = A[r]![c]! / A[c]![c]!;
      for (let k = c; k < 5; k++) A[r]![k]! -= f * A[c]![k]!;
    }
  }
  return new Vector3(A[0]![4]! / A[0]![0]!, A[1]![4]! / A[1]![1]!, A[2]![4]! / A[2]![2]!);
}

/** Rewrites each dome mesh's uv to skyUv (hero.ts) of its direction from `centre`. */
function mapDome(meshes: readonly Mesh[], centre: Vector3): void {
  const p = new Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position') as BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).sub(centre).normalize();
      const [u, v] = skyUv(p.x, p.y, p.z);
      uv[i * 2] = u;
      uv[i * 2 + 1] = v;
    }
    mesh.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  }
}

const v3 = (a: readonly number[]) => new Vector3(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0);

export interface CitySkyOptions {
  assets: CityAssets;
  /** The sky_backdrop mesh(es). */
  meshes: Mesh[];
  /** The pane's box (world): rain, dirt and the room's reflection are drawn where rays cross it. */
  glass: Box3 | null;
  /** The desk lamp (its shade), for its reflection in the pane. */
  lamp: Object3D | null;
  reducedMotion: boolean;
  mode?: 'rain' | 'busy' | 'still' | null;
  emit(e: OutsideWorldEvent): void;
}

export class CitySky {
  readonly material: MeshBasicMaterial;
  readonly centre: Vector3;
  private readonly life: Life;
  private readonly textures: Texture[];
  private readonly u: Record<string, { value: unknown }>;
  private readonly frustum = new Frustum();
  private readonly pv = new Matrix4();

  constructor(private readonly o: CitySkyOptions) {
    const { assets } = o;
    const d = assets.data;
    const look = d.look;
    this.centre = domeCentre(o.meshes);
    mapDome(o.meshes, this.centre);
    this.life = new Life(d, { reducedMotion: o.reducedMotion, mode: o.mode ?? null, emit: o.emit });
    const tFar = texture(assets.far);
    const tNear = texture(assets.near);
    const tCloud = texture(assets.clouds, true);
    this.textures = [tFar, tNear, tCloud];
    const rect = (r: number[] | undefined) => (r ? new Vector4(r[0], r[1], r[2], r[3]) : new Vector4(2, 2, 2, 2));
    const glass = o.glass;
    const lampAt = new Vector3(1.0, 1.1, -0.3);
    o.lamp?.getWorldPosition(lampAt);
    this.u = {
      tCityFar: { value: tFar },
      tCityNear: { value: tNear },
      tCityCloud: { value: tCloud },
      uCityMap: { value: new Vector4(d.map.az1, d.map.az0, d.map.el1, d.map.el0) },
      uCityC: { value: this.centre.clone() },
      uCityK: { value: 0 },
      uCityD: { value: [look.dFar, look.dNear] },
      uCityTime: { value: 0 },
      uCityDrift: { value: 0 },
      uZenith: { value: v3(look.zenith) },
      uHorizon: { value: v3(look.horizon) },
      uCloudHi: { value: v3(look.cloudHi) },
      uCloudLow: { value: v3(look.cloudLow) },
      uCloudMap: { value: new Vector4(look.cloudU0, d.cloudBand[0], d.cloudBand[1], 0) },
      uMoon: { value: new Vector4(look.moon.az, look.moon.el, look.moon.r, look.moon.i) },
      uGlowEl: { value: look.glowEl },
      uGlassRect: { value: glass ? new Vector4(glass.min.x, glass.max.x, glass.min.y, glass.max.y) : new Vector4(1, -1, 1, -1) },
      uGlassZ: { value: glass ? (glass.min.z + glass.max.z) / 2 : -1e6 },
      uLampPos: { value: lampAt },
      uLampOn: { value: 1 },
      uRain: { value: 0 },
      uGust: { value: 0 },
      uMotion: { value: o.reducedMotion ? 0 : 1 },
      uWinFar: { value: Array.from({ length: MAX_WIN_FAR }, (_, i) => rect(d.windows.far[i])) },
      uWinFarOff: { value: new Array<number>(MAX_WIN_FAR).fill(0) },
      uWinNear: { value: Array.from({ length: MAX_WIN_NEAR }, (_, i) => rect(d.windows.near[i])) },
      uWinNearOff: { value: new Array<number>(MAX_WIN_NEAR).fill(0) },
      uAvi: { value: Array.from({ length: MAX_AVI }, () => new Vector4()) },
      uCarA: { value: Array.from({ length: MAX_CARS }, () => new Vector4()) },
      uCarB: { value: Array.from({ length: MAX_CARS }, () => new Vector4()) },
      uPlane: { value: new Vector4() },
    };
    const mat = new MeshBasicMaterial({ color: new Color(1, 1, 1) });
    mat.name = 'sky_backdrop';
    const uniforms = this.u;
    addShaderPatch(mat, {
      key: 'city',
      apply(shader) {
        Object.assign(shader.uniforms, uniforms);
        let vs = injectAfter(shader.vertexShader, '#include <common>', CITY_VERTEX_DECL, 'city');
        vs = injectAfter(vs, '#include <project_vertex>', CITY_VERTEX_BODY, 'city');
        shader.vertexShader = vs;
        let fs = injectAfter(shader.fragmentShader, '#include <common>', CITY_FRAGMENT_DECL, 'city');
        if (!fs.includes('#include <map_fragment>')) console.warn('[room] city: map_fragment not found');
        fs = fs.replace('#include <map_fragment>', CITY_FRAGMENT_BODY);
        shader.fragmentShader = fs;
      },
    });
    this.material = mat;
    for (const m of o.meshes) {
      const old = m.material;
      for (const x of Array.isArray(old) ? old : [old]) x.dispose();
      m.material = mat;
    }
    this.sync();
  }

  get textureList(): readonly Texture[] {
    return this.textures;
  }

  /** Is the pane (so the moving part of the night) in the camera's view? */
  inView(camera: Camera): boolean {
    const box = this.o.glass;
    if (!box) return true;
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return this.frustum.setFromProjectionMatrix(this.pv).intersectsBox(box);
  }

  /** Something outside is moving: worth full-rate frames while the window is on screen. */
  get animating(): boolean {
    return this.life.animating;
  }

  /**
   * Per frame. `handoff` is the fly-through's progress onto the dome (outside.ts skyK, 0 in the
   * room), `lampOn` the desk lamp 0..1.
   */
  update(dt: number, handoff: number, lampOn: number): void {
    this.life.update(dt);
    this.u.uCityK!.value = handoff;
    this.u.uLampOn!.value = lampOn;
    this.sync();
  }

  private sync(): void {
    const L = this.life;
    const u = this.u;
    u.uCityTime!.value = L.time;
    u.uCityDrift!.value = L.drift;
    u.uRain!.value = L.rain;
    u.uGust!.value = L.gust;
    const wf = u.uWinFarOff!.value as number[];
    for (let i = 0; i < wf.length; i++) wf[i] = L.winFarOff[i] ?? 0;
    const wn = u.uWinNearOff!.value as number[];
    for (let i = 0; i < wn.length; i++) wn[i] = L.winNearOff[i] ?? 0;
    const avi = u.uAvi!.value as Vector4[];
    const data = this.o.assets.data.aviation;
    for (let i = 0; i < MAX_AVI; i++) {
      const a = data[i];
      if (a) avi[i]!.set(a.az, a.el, a.layer === 'near' ? 1 : 0, L.beacon[i] ?? 0);
      else avi[i]!.set(0, 0, 0, 0);
    }
    const ca = u.uCarA!.value as Vector4[];
    const cb = u.uCarB!.value as Vector4[];
    for (let i = 0; i < MAX_CARS; i++) {
      ca[i]!.fromArray(L.carA, i * 4);
      cb[i]!.fromArray(L.carB, i * 4);
    }
    (u.uPlane!.value as Vector4).fromArray(L.plane);
  }

  dispose(): void {
    for (const t of this.textures) {
      (t.userData.bitmap as ImageBitmap | undefined)?.close();
      t.dispose();
    }
    this.material.dispose();
  }
}
