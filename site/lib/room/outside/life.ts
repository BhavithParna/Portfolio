/**
 * What happens outside the window, over minutes: windows switching, beacons blinking, cars on the
 * riverside road and the bridge, now and then a siren, a plane crossing, spells of rain with gusts.
 * Pure state (no three.js, no DOM): city.ts turns it into uniforms, and every event the sound can
 * follow goes out through `emit` (core.events 'outside', `kind`).
 *
 * Directions are the room's: az in degrees from straight out of the window toward +x (which is
 * picture-left looking out), el up from horizontal.
 */

import type { OutsideCityEvent } from '../engine/events';

export type OutsideWorldEvent = OutsideCityEvent;

/** One point of a path: az, el (degrees), distance (m), visible from the window (1) or hidden (0). */
export type PathPoint = [number, number, number, number];

export interface CityLook {
  zenith: number[];
  horizon: number[];
  glowEl: number;
  cloudHi: number[];
  cloudLow: number[];
  cloudU0: number;
  moon: { az: number; el: number; r: number; i: number };
  haze: number;
  hazeGain: number;
  cityGain: number;
  dFar: number;
  dNear: number;
}

export interface CityData {
  map: { az0: number; az1: number; el0: number; el1: number; pxdeg: number; w: number; h: number };
  look: CityLook;
  windows: { far: number[][]; near: number[][] };
  aviation: { az: number; el: number; d: number; layer: 'far' | 'near'; blink: boolean; phase: number }[];
  paths: Record<string, PathPoint[]>;
  cloudBand: [number, number];
}

export const LIFE = {
  /** Cloud drift, degrees of azimuth a second (about 0.7 degrees a minute). */
  drift: 0.012,
  /** A window switches every this many seconds (min, max). */
  windowEvery: [10, 40] as const,
  /** Beacon: period and lit share (0.67 Hz, well under 1 Hz). */
  beaconPeriod: 1.5,
  beaconOn: 0.38,
  beaconLevel: 1.5,
  /** Cars: seconds between them on each path, speed m/s, light level. */
  cars: { riverside: [5, 14], bridge: [7, 18] } as Record<string, readonly [number, number]>,
  carSpeed: [11, 17] as const,
  carLevel: 1.7,
  maxCars: 8,
  sirenEvery: [280, 620] as const,
  /** Plane: first one after, then every (s); crossing time (s). */
  planeFirst: [35, 90] as const,
  planeEvery: [150, 300] as const,
  planeSeconds: [70, 95] as const,
  /** Rain: dry spells and wet spells (s), the ramp (per second), gusts while it rains. */
  dryFirst: [100, 220] as const,
  dry: [240, 540] as const,
  wet: [150, 330] as const,
  rainRamp: 1 / 18,
  gustEvery: [14, 40] as const,
  gustSeconds: 2.6,
};

interface Car {
  path: string;
  dir: 1 | -1;
  s: number;
  speed: number;
  kind: 'car' | 'siren';
  heard: boolean;
  rgb: [number, number, number];
}

interface Path {
  pts: PathPoint[];
  xyz: [number, number, number][];
  len: number[];
  total: number;
}

const DEG = Math.PI / 180;

function toXYZ(az: number, el: number, d: number): [number, number, number] {
  return [d * Math.cos(el * DEG) * Math.sin(az * DEG), d * Math.sin(el * DEG), d * Math.cos(el * DEG) * Math.cos(az * DEG)];
}

/** Deterministic start state of switchable window `i` (the hero picture shows the same). */
export function windowStartsOff(i: number): boolean {
  return (i * 7) % 10 < 3;
}

export interface LifeOptions {
  reducedMotion: boolean;
  /** 'rain' starts in the rain; 'busy' sends a plane and cars at once (tooling, screenshots). */
  mode?: 'rain' | 'busy' | 'still' | null;
  random?: () => number;
  emit(e: OutsideWorldEvent): void;
}

export class Life {
  time = 0;
  drift = 0;
  rain = 0;
  gust = 0;
  readonly winFarOff: number[];
  readonly winNearOff: number[];
  /** Per aviation light: its level now. */
  readonly beacon: number[];
  /** Per car slot: tail az, el, head az, el / rgb, level. */
  readonly carA = new Float32Array(LIFE.maxCars * 4);
  readonly carB = new Float32Array(LIFE.maxCars * 4);
  /** az, el, strobe, beacon (all 0 without a plane). */
  readonly plane = [0, 0, 0, 0];

  private winTarget: { far: number[]; near: number[] };
  private nextWindow: number;
  private paths = new Map<string, Path>();
  private nextCar = new Map<string, number>();
  private cars: Car[] = [];
  private nextSiren: number;
  private planeAt: { t0: number; dur: number; a: [number, number]; b: [number, number] } | null = null;
  private nextPlane: number;
  private wet = false;
  private rainTarget = 0;
  private nextWeather: number;
  private gustT = -1;
  private nextGust = 0;
  private readonly rnd: () => number;

  constructor(private readonly data: CityData, private readonly opts: LifeOptions) {
    this.rnd = opts.random ?? Math.random;
    const nf = data.windows.far.length;
    const nn = data.windows.near.length;
    this.winTarget = {
      far: Array.from({ length: nf }, (_, i) => (windowStartsOff(i) ? 1 : 0)),
      near: Array.from({ length: nn }, (_, i) => (windowStartsOff(i + 3) ? 1 : 0)),
    };
    this.winFarOff = [...this.winTarget.far];
    this.winNearOff = [...this.winTarget.near];
    this.beacon = data.aviation.map(() => LIFE.beaconLevel);
    for (const [name, pts] of Object.entries(data.paths)) {
      if (pts.length < 2) continue;
      const xyz = pts.map((p) => toXYZ(p[0], p[1], p[2]));
      const len = [0];
      for (let i = 1; i < xyz.length; i++) len.push(len[i - 1]! + Math.hypot(xyz[i]![0] - xyz[i - 1]![0], xyz[i]![1] - xyz[i - 1]![1], xyz[i]![2] - xyz[i - 1]![2]));
      this.paths.set(name, { pts, xyz, len, total: len[len.length - 1]! });
      const gap = LIFE.cars[name] ?? [8, 16];
      this.nextCar.set(name, this.between(gap[0] * 0.2, gap[1] * 0.5));
    }
    this.nextWindow = this.between(...LIFE.windowEvery);
    this.nextSiren = this.between(...LIFE.sirenEvery);
    this.nextPlane = opts.mode === 'busy' ? 0.5 : this.between(...LIFE.planeFirst);
    this.nextWeather = this.between(...LIFE.dryFirst);
    if (opts.mode === 'rain') {
      this.nextWeather = 0;
    }
    if (opts.mode === 'busy') for (const k of this.nextCar.keys()) this.nextCar.set(k, 0);
  }

  /** Something on screen is moving (the frame loop should run at full rate while the window shows). */
  get animating(): boolean {
    if (this.opts.mode === 'still') return false;
    return this.cars.length > 0 || this.planeAt !== null || this.rain > 0.001 || this.gust > 0;
  }

  private between(a: number, b: number): number {
    return a + (b - a) * this.rnd();
  }

  private panOf(az: number): number {
    // across the window, looking out: az grows to the left
    return Math.max(-1, Math.min(1, -Math.sin(az * DEG) * 1.3));
  }

  private at(path: Path, s: number): { az: number; el: number; d: number; vis: number } {
    const { len, pts } = path;
    let i = 1;
    while (i < len.length - 1 && len[i]! < s) i++;
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const t = Math.min(1, Math.max(0, (s - len[i - 1]!) / Math.max(1e-6, len[i]! - len[i - 1]!)));
    return { az: a[0] + (b[0] - a[0]) * t, el: a[1] + (b[1] - a[1]) * t, d: a[2] + (b[2] - a[2]) * t, vis: a[3] + (b[3] - a[3]) * t };
  }

  /** Advance by `dt` seconds. */
  update(dt: number): void {
    if (this.opts.mode === 'still') return;
    this.time += dt;
    const t = this.time;
    const moving = !this.opts.reducedMotion;
    if (moving) this.drift += LIFE.drift * dt;

    // windows: one switches now and then, at once (a light switch), with a 0.1 s ease
    this.nextWindow -= dt;
    if (this.nextWindow <= 0) {
      this.nextWindow = this.between(...LIFE.windowEvery);
      const nf = this.winTarget.far.length;
      const nn = this.winTarget.near.length;
      if (nf + nn > 0) {
        const k = Math.floor(this.rnd() * (nf + nn));
        const arr = k < nf ? this.winTarget.far : this.winTarget.near;
        const i = k < nf ? k : k - nf;
        arr[i] = arr[i]! > 0.5 ? 0 : 1;
      }
    }
    const ease = Math.min(1, dt / 0.1);
    for (let i = 0; i < this.winFarOff.length; i++) this.winFarOff[i]! += (this.winTarget.far[i]! - this.winFarOff[i]!) * ease;
    for (let i = 0; i < this.winNearOff.length; i++) this.winNearOff[i]! += (this.winTarget.near[i]! - this.winNearOff[i]!) * ease;

    // beacons: a soft-edged flash, each on its own phase; steady ones stay lit
    this.data.aviation.forEach((a, i) => {
      if (!a.blink || !moving) {
        this.beacon[i] = LIFE.beaconLevel * 0.8;
        return;
      }
      const x = ((t + a.phase) % LIFE.beaconPeriod) / LIFE.beaconPeriod;
      const on = x < LIFE.beaconOn ? Math.sin((x / LIFE.beaconOn) * Math.PI) ** 0.35 : 0;
      this.beacon[i] = LIFE.beaconLevel * (0.04 + 0.96 * on);
    });

    if (moving) {
      this.updateCars(dt);
      this.updatePlane(dt);
    }
    this.updateWeather(dt);
  }

  private updateCars(dt: number): void {
    this.nextSiren -= dt;
    for (const [name, path] of this.paths) {
      let n = this.nextCar.get(name)! - dt;
      if (n <= 0 && this.cars.length < LIFE.maxCars) {
        const gap = LIFE.cars[name] ?? [8, 16];
        n = this.between(gap[0], gap[1]);
        const siren = name === 'riverside' && this.nextSiren <= 0;
        if (siren) this.nextSiren = this.between(...LIFE.sirenEvery);
        const dir: 1 | -1 = this.rnd() < 0.5 ? 1 : -1;
        // headlights coming one way, tail lights going the other
        const rgb: [number, number, number] = dir > 0 ? [1.0, 0.92, 0.78] : [1.0, 0.1, 0.04];
        this.cars.push({ path: name, dir, s: dir > 0 ? 0 : path.total, speed: this.between(...LIFE.carSpeed) * (siren ? 1.4 : 1), kind: siren ? 'siren' : 'car', heard: false, rgb });
      }
      this.nextCar.set(name, n);
    }
    this.carB.fill(0);
    let slot = 0;
    this.cars = this.cars.filter((car) => {
      const path = this.paths.get(car.path)!;
      car.s += car.dir * car.speed * dt;
      if (car.s < -20 || car.s > path.total + 20) return false;
      if (slot >= LIFE.maxCars) return true;
      const head = this.at(path, car.s);
      const tail = this.at(path, car.s - car.dir * Math.max(4, car.speed * 0.12));
      if (!car.heard && head.vis > 0.5) {
        car.heard = true;
        // how long it stays in view: run on along the path while it is visible
        let s = car.s;
        let run = 0;
        while (s > 0 && s < path.total && this.at(path, s).vis > 0.5 && run < 120) {
          s += car.dir * car.speed;
          run += 1;
        }
        this.opts.emit({ kind: car.kind, pan: this.panOf(head.az), distance: Math.min(1, head.d / 1500), duration: Math.max(1, run) });
      }
      let rgb = car.rgb;
      if (car.kind === 'siren') rgb = Math.floor(this.time * 2.6) % 2 ? [0.15, 0.3, 1.0] : [1.0, 0.12, 0.08];
      const k = slot * 4;
      this.carA.set([tail.az, tail.el, head.az, head.el], k);
      this.carB.set([rgb[0], rgb[1], rgb[2], LIFE.carLevel * head.vis * (car.kind === 'siren' ? 1.3 : 1)], k);
      slot++;
      return true;
    });
  }

  private updatePlane(dt: number): void {
    this.nextPlane -= dt;
    if (!this.planeAt && this.nextPlane <= 0) {
      this.nextPlane = this.between(...LIFE.planeEvery);
      const dur = this.between(...LIFE.planeSeconds);
      const east = this.rnd() < 0.5;
      const e0 = this.between(9, 18);
      const a: [number, number] = [east ? 75 : -88, e0];
      const b: [number, number] = [east ? -88 : 75, e0 + this.between(-4, 2)];
      this.planeAt = { t0: this.time, dur, a, b };
      this.opts.emit({ kind: 'plane', pan: this.panOf(a[0]), distance: 1, duration: dur });
    }
    if (!this.planeAt) {
      this.plane[2] = this.plane[3] = 0;
      return;
    }
    const p = this.planeAt;
    const u = (this.time - p.t0) / p.dur;
    if (u >= 1) {
      this.planeAt = null;
      this.plane[2] = this.plane[3] = 0;
      return;
    }
    this.plane[0] = p.a[0] + (p.b[0] - p.a[0]) * u;
    this.plane[1] = p.a[1] + (p.b[1] - p.a[1]) * u + Math.sin(u * Math.PI) * 1.2;
    const ts = (this.time - p.t0) % 1.3;
    this.plane[2] = ts < 0.06 || (ts > 0.16 && ts < 0.22) ? 1 : 0;
    this.plane[3] = (this.time - p.t0) % 1.25 < 0.45 ? 1 : 0.05;
  }

  private updateWeather(dt: number): void {
    this.nextWeather -= dt;
    if (this.nextWeather <= 0) {
      this.wet = !this.wet;
      if (this.wet) {
        this.rainTarget = this.opts.mode === 'rain' ? 0.9 : this.between(0.45, 1.0);
        const dur = this.opts.mode === 'rain' ? 1e6 : this.between(...LIFE.wet);
        this.nextWeather = dur;
        if (this.opts.mode === 'rain') this.rain = this.rainTarget;
        this.nextGust = this.between(4, 14);
        // the sound keeps its rain this long; it is not told again when the spell ends
        this.opts.emit({ kind: 'rain', pan: 0, distance: 0, duration: Math.min(dur, 3600) + 1 / LIFE.rainRamp / 2 });
      } else {
        this.rainTarget = 0;
        this.nextWeather = this.between(...LIFE.dry);
      }
    }
    const step = LIFE.rainRamp * dt;
    this.rain += Math.max(-step, Math.min(step, this.rainTarget - this.rain));
    if (this.wet && this.rain > 0.2 && !this.opts.reducedMotion) {
      this.nextGust -= dt;
      if (this.nextGust <= 0 && this.gustT < 0) {
        this.nextGust = this.between(...LIFE.gustEvery);
        this.gustT = 0;
        this.opts.emit({ kind: 'gust', pan: this.between(-0.6, 0.6), distance: 0.1, duration: LIFE.gustSeconds });
      }
    }
    if (this.gustT >= 0) {
      this.gustT += dt;
      const x = this.gustT / LIFE.gustSeconds;
      this.gust = x >= 1 ? 0 : Math.sin(x * Math.PI) ** 2;
      if (x >= 1) this.gustT = -1;
    }
  }
}
