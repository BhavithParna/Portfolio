import {
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  Matrix4,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import { REACH, clearOfLens, redLevel, redOut, stepReach } from './reach';

/**
 * The TV event (direction 2). Clicking the TV turns the room's light red and a long dark arm
 * grows out of the screen toward the lens. Backing away does not end it: the arm keeps tracking
 * the camera and stretches across the room, stopping REACH.standoff short of the lens. It ends on
 * Escape, a second click on the TV, or after REACH.timeout seconds.
 *
 * Everything here runs on elapsed seconds passed to update(dt). The numbers are in reach.ts.
 */

/** Arm look. */
const ARM = {
  rings: 44,
  radial: 9,
  /** Radius at the screen and at the wrist, metres. */
  r0: 0.055,
  r1: 0.02,
  /** Joints along the arm (0..1) where it thickens into a knuckle. */
  joints: [0.34, 0.66, 0.975] as readonly number[],
  jointBulge: 0.42,
  /** Hand size against a human hand. */
  handScale: 1.2,
  /** Finger flex, cycles a second (and under reduced motion). */
  flexHz: 0.5,
  flexHzReduced: 0.12,
  /** Near black, and the red rim light (linear radiance before tone mapping). */
  base: new Color(0.004, 0.0012, 0.0012),
  rim: new Color(1.5, 0.04, 0.025),
} as const;

const VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vN = normalize( normalMatrix * normal );
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uRim;
uniform float uGlow;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) );
  float rim = f * f * f * f;
  gl_FragColor = vec4( uBase + uRim * rim * uGlow, 1.0 );
}`;

export interface ScareDeps {
  scene: Scene;
  camera: PerspectiveCamera;
  reducedMotion: boolean;
  /** Red level 0..1 every frame it changes: light maps, grade, environment, bloom. */
  setRed(k: number): void;
  /** A sound at the TV (audio.ts cue names). */
  cue(name: string, volume?: number): void;
  /** The event began or ended (the TV feed and the chrome follow). */
  onChange(active: boolean): void;
}

export type ScarePhase = 'idle' | 'on' | 'leaving';

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _t = new Vector3();
const _n = new Vector3();
const _bn = new Vector3();
const _p = new Vector3();
const _m = new Matrix4();

function bez(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: number, out: Vector3): Vector3 {
  const u = 1 - t;
  return out
    .copy(p0)
    .multiplyScalar(u * u * u)
    .addScaledVector(p1, 3 * u * u * t)
    .addScaledVector(p2, 3 * u * t * t)
    .addScaledVector(p3, t * t * t);
}

interface Finger {
  joints: Group[];
  phase: number;
  curl: number;
}

export class Scare {
  phase: ScarePhase = 'idle';
  /** Red level now, 0..1. */
  red = 0;
  /** Arm length now, metres. */
  length = 0;
  private time = 0;
  private leaveTime = 0;
  private leaveRed = 0;
  private leaveLength = 0;
  private droneAt = 0;
  private readonly origin = new Vector3();
  private readonly forward = new Vector3(0, 0, 1);
  /** Where the hand is heading, eased so it lags the camera a little. */
  private readonly aim = new Vector3();
  private aimSet = false;
  private group: Group | null = null;
  private tube: Mesh | null = null;
  private hand: Group | null = null;
  private fingers: Finger[] = [];
  private material: ShaderMaterial | null = null;
  private geometries: BufferGeometry[] = [];
  private readonly p0 = new Vector3();
  private readonly p1 = new Vector3();
  private readonly p2 = new Vector3();
  private readonly p3 = new Vector3();

  constructor(private readonly deps: ScareDeps) {}

  get active(): boolean {
    return this.phase === 'on';
  }

  /** Begins the event from `origin` (world), `forward` pointing out of the screen into the room. */
  start(origin: Vector3, forward: Vector3): void {
    if (this.phase === 'on') return;
    this.origin.copy(origin);
    this.forward.copy(forward).normalize();
    if (this.phase === 'idle') {
      this.length = 0;
      this.aimSet = false;
      this.build();
    }
    this.phase = 'on';
    this.time = 0;
    this.droneAt = 0.25;
    this.deps.cue('scare-sting');
    this.deps.cue('scare-static', 0.8);
    this.deps.onChange(true);
  }

  /** Ends the event: the arm pulls back in, the red goes over REACH.redOut. */
  end(): void {
    if (this.phase !== 'on') return;
    this.phase = 'leaving';
    this.leaveTime = 0;
    this.leaveRed = this.red;
    this.leaveLength = this.length;
    this.deps.cue('scare-static', 0.35);
    this.deps.onChange(false);
  }

  toggle(origin: Vector3, forward: Vector3): void {
    if (this.phase === 'on') this.end();
    else this.start(origin, forward);
  }

  update(dt: number): void {
    if (this.phase === 'idle') return;
    const reduced = this.deps.reducedMotion;
    let red: number;
    if (this.phase === 'on') {
      this.time += dt;
      red = redLevel(this.time, reduced);
      if (this.time >= this.droneAt) {
        this.deps.cue('scare-drone');
        this.droneAt += 3.2;
      }
      const cam = this.deps.camera;
      // the hand heads for a point on the view's axis, the standoff in front of the lens: from
      // anywhere in the room the arm is seen coming across the picture to the middle of it
      cam.getWorldDirection(_a);
      _b.copy(cam.position).addScaledVector(_a, REACH.standoff).addScaledVector(cam.up, -0.05);
      if (!this.aimSet) {
        this.aim.copy(_b);
        this.aimSet = true;
      } else {
        this.aim.lerp(_b, 1 - Math.exp(-dt * (reduced ? 1.2 : 3.5)));
      }
      const goal = Math.min(REACH.maxReach, Math.max(REACH.minReach, this.aim.distanceTo(this.origin)));
      // the arm waits a beat for the red before it shows
      const speed = this.time < (reduced ? 1.2 : 0.55) ? 0 : reduced ? REACH.growSpeedReduced : REACH.growSpeed;
      // pulling in when the visitor comes closer is quicker than growing
      this.length = stepReach(this.length, goal, dt, goal < this.length ? speed * 2.5 : speed);
      if (this.time >= REACH.timeout) this.end();
    } else {
      this.leaveTime += dt;
      red = redOut(this.leaveRed, this.leaveTime);
      const k = Math.min(1, this.leaveTime / REACH.retractSeconds);
      this.length = this.leaveLength * (1 - k * k * (3 - 2 * k));
      if (this.leaveTime >= Math.max(REACH.redOut, REACH.retractSeconds)) {
        this.phase = 'idle';
        this.length = 0;
        red = 0;
        this.unbuild();
      }
    }
    if (red !== this.red) {
      this.red = red;
      this.deps.setRed(red);
    }
    if (this.group) this.pose(dt);
  }

  dispose(): void {
    this.unbuild();
    if (this.red !== 0) {
      this.red = 0;
      this.deps.setRed(0);
    }
    this.phase = 'idle';
  }

  // ---------------------------------------------------------------------------------------

  private build(): void {
    if (this.group) return;
    const material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uBase: { value: ARM.base.clone() }, uRim: { value: ARM.rim.clone() }, uGlow: { value: 1 } },
    });
    material.name = 'scare_arm';
    this.material = material;
    const group = new Group();
    group.name = 'scare';
    // not furniture: camera paths do not route around it
    group.userData.noClearance = true;

    // the arm: one tube whose rings are placed along a curve every frame
    const { rings, radial } = ARM;
    const geo = new BufferGeometry();
    const count = rings * radial;
    const pos = new BufferAttribute(new Float32Array(count * 3), 3);
    const nor = new BufferAttribute(new Float32Array(count * 3), 3);
    pos.setUsage(DynamicDrawUsage);
    nor.setUsage(DynamicDrawUsage);
    geo.setAttribute('position', pos);
    geo.setAttribute('normal', nor);
    const index: number[] = [];
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * radial + j;
        const b = i * radial + ((j + 1) % radial);
        const c = a + radial;
        const d = b + radial;
        index.push(a, c, b, b, c, d);
      }
    }
    geo.setIndex(index);
    this.geometries.push(geo);
    const tube = new Mesh(geo, material);
    tube.frustumCulled = false;
    tube.name = 'scare_arm';
    group.add(tube);
    this.tube = tube;

    // the hand: a palm and five fingers of three joints each. Local +Y runs along the fingers,
    // +Z out of the palm, X across the knuckles.
    const hand = new Group();
    hand.name = 'scare_hand';
    const palmGeo = new SphereGeometry(1, 14, 10);
    this.geometries.push(palmGeo);
    const palm = new Mesh(palmGeo, material);
    palm.scale.set(0.036, 0.05, 0.011);
    palm.position.set(0, 0.046, 0);
    hand.add(palm);
    const digits: Array<{ x: number; y: number; len: number; splay: number; r: number; thumb?: boolean }> = [
      { x: -0.034, y: 0.03, len: 0.095, splay: 1.0, r: 0.0072, thumb: true },
      { x: -0.026, y: 0.088, len: 0.15, splay: 0.24, r: 0.0064 },
      { x: -0.008, y: 0.095, len: 0.172, splay: 0.06, r: 0.0066 },
      { x: 0.011, y: 0.092, len: 0.158, splay: -0.12, r: 0.0062 },
      { x: 0.028, y: 0.081, len: 0.122, splay: -0.34, r: 0.0056 },
    ];
    const parts = [0.44, 0.32, 0.24];
    digits.forEach((d, di) => {
      let parent: Object3D = hand;
      const joints: Group[] = [];
      parts.forEach((part, pi) => {
        const len = d.len * part;
        const r = d.r * (1 - 0.16 * pi);
        const g = new CapsuleGeometry(r, len, 4, 10);
        g.translate(0, len / 2, 0);
        this.geometries.push(g);
        const joint = new Group();
        if (pi === 0) {
          joint.position.set(d.x, d.y, 0);
          joint.rotation.z = d.splay;
        } else {
          joint.position.set(0, d.len * parts[pi - 1]!, 0);
        }
        joint.add(new Mesh(g, material));
        parent.add(joint);
        parent = joint;
        joints.push(joint);
      });
      this.fingers.push({ joints, phase: di * 1.13 + 0.4, curl: d.thumb ? 0.6 : 1 });
    });
    hand.scale.setScalar(ARM.handScale);
    group.add(hand);
    this.hand = hand;

    this.group = group;
    this.deps.scene.add(group);
  }

  private unbuild(): void {
    if (this.group) this.deps.scene.remove(this.group);
    for (const g of this.geometries) g.dispose();
    this.geometries = [];
    this.material?.dispose();
    this.material = null;
    this.group = null;
    this.tube = null;
    this.hand = null;
    this.fingers = [];
  }

  /** Places the tube's rings and the hand for the current length and aim. */
  private pose(_dt: number): void {
    const tube = this.tube!;
    const hand = this.hand!;
    const len = this.length;
    const show = len > 0.02;
    this.group!.visible = show;
    if (!show) return;
    const reduced = this.deps.reducedMotion;
    const t = this.phase === 'on' ? this.time : this.time + this.leaveTime;
    const O = this.origin;
    const F = this.forward;

    // wrist: `len` along the line to the aim point; the curve leaves the screen along its normal
    _a.copy(this.aim).sub(O);
    const dist = Math.max(1e-3, _a.length());
    _a.multiplyScalar(1 / dist);
    // close to the screen the arm cannot turn sharply: blend the direction with the screen normal
    const turn = Math.min(1, len / 0.9);
    const dir = _b.copy(F).lerp(_a, 0.25 + 0.75 * turn).normalize();
    this.p0.copy(O).addScaledVector(F, -0.03);
    this.p3.copy(O).addScaledVector(dir, len);
    // never through the lens, however the camera moves
    const camP = this.deps.camera.position;
    this.deps.camera.getWorldDirection(_c);
    this.p3.fromArray(clearOfLens(this.p3.toArray(), camP.toArray(), REACH.minClear, _c.toArray()));
    this.p1.copy(O).addScaledVector(F, Math.min(0.55, len * 0.42));
    // a low sag in the middle, and a slow writhe
    const sway = reduced ? 0 : 0.035 * Math.min(1, len) * Math.sin(t * 1.1);
    const sag = -0.06 * Math.min(1.6, len) + (reduced ? 0 : 0.02 * Math.sin(t * 0.7 + 1));
    this.p2.copy(this.p3).addScaledVector(dir, -len * 0.34);
    this.p2.y += sag;
    this.p2.x += sway * dir.z;
    this.p2.z -= sway * dir.x;

    const { rings, radial } = ARM;
    const pos = tube.geometry.getAttribute('position') as BufferAttribute;
    const nor = tube.geometry.getAttribute('normal') as BufferAttribute;
    const thin = 1 / (1 + 0.1 * len);
    // a frame carried along the curve (no twist)
    bez(this.p0, this.p1, this.p2, this.p3, 0.001, _c).sub(this.p0).normalize();
    _n.set(0, 1, 0);
    if (Math.abs(_c.y) > 0.92) _n.set(1, 0, 0);
    _n.addScaledVector(_c, -_n.dot(_c)).normalize();
    const prev = bez(this.p0, this.p1, this.p2, this.p3, 0, _p).clone();
    for (let i = 0; i < rings; i++) {
      const u = i / (rings - 1);
      const p = bez(this.p0, this.p1, this.p2, this.p3, u, _p);
      const p2 = bez(this.p0, this.p1, this.p2, this.p3, Math.min(1, u + 0.01), _t);
      _t.copy(p2).sub(u >= 0.995 ? prev : p);
      if (_t.lengthSq() < 1e-10) _t.copy(dir);
      _t.normalize();
      _n.addScaledVector(_t, -_n.dot(_t)).normalize();
      _bn.crossVectors(_t, _n);
      let r = (ARM.r0 + (ARM.r1 - ARM.r0) * Math.pow(u, 0.7)) * thin;
      for (const j of ARM.joints) {
        const d = (u - j) / 0.028;
        r *= 1 + ARM.jointBulge * Math.exp(-d * d);
      }
      // closes at the wrist end (the palm covers it)
      if (i === rings - 1) r *= 0.6;
      for (let k = 0; k < radial; k++) {
        const a = (k / radial) * Math.PI * 2;
        const cx = Math.cos(a);
        const sx = Math.sin(a);
        const nx = _n.x * cx + _bn.x * sx;
        const ny = _n.y * cx + _bn.y * sx;
        const nz = _n.z * cx + _bn.z * sx;
        const o = i * radial + k;
        pos.setXYZ(o, p.x + nx * r, p.y + ny * r, p.z + nz * r);
        nor.setXYZ(o, nx, ny, nz);
      }
      prev.copy(p);
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;

    // the hand: palm toward the lens, fingers up and tipped forward, like something feeling for it
    const cam = this.deps.camera;
    const toCam = _a.copy(cam.position).sub(this.p3);
    if (toCam.lengthSq() < 1e-6) toCam.copy(dir);
    toCam.normalize();
    const up = _c.copy(cam.up).addScaledVector(toCam, -cam.up.dot(toCam));
    if (up.lengthSq() < 1e-6) up.set(0, 1, 0);
    up.normalize();
    const tip = 0.55;
    const y = _t.copy(up).multiplyScalar(Math.cos(tip)).addScaledVector(toCam, Math.sin(tip)).normalize();
    const x = _n.crossVectors(y, toCam).normalize();
    const z = _bn.crossVectors(x, y).normalize();
    _m.makeBasis(x, y, z);
    hand.quaternion.setFromRotationMatrix(_m);
    // the wrist sits at the palm's heel
    hand.position.copy(this.p3).addScaledVector(y, -0.012 * ARM.handScale);
    hand.scale.setScalar(ARM.handScale * Math.min(1, len / 0.3));

    const hz = reduced ? ARM.flexHzReduced : ARM.flexHz;
    for (const f of this.fingers) {
      const s = 0.5 + 0.5 * Math.sin(2 * Math.PI * hz * t + f.phase);
      const curl = (0.16 + 0.5 * s * s) * f.curl;
      f.joints[0]!.rotation.x = curl * 0.7;
      f.joints[1]!.rotation.x = curl * 1.15;
      f.joints[2]!.rotation.x = curl * 0.9;
    }
  }
}
