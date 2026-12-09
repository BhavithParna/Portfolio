import { Color, Quaternion, Raycaster, Vector3, type Mesh, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { BEATS, figureOnTape, lightAt, recordGain, redAt, rewindTape, smooth, stageAt } from '../horror/beats';
import { disposeFigure, figureSeenBy, lightFigure, loadFigure, type Figure } from '../horror/figure';
import { RevealFx, RewindOverlay } from '../horror/overlay';
import { TapeUi } from '../horror/ui';
import { TapeScreen, type OsdMode } from '../horror/screen';
import { TapeSound, type HorrorBus } from '../horror/sound';

/**
 * The TV event: a tape (direction 2, rebuilt). The first click on the TV puts a tape in (a VCR
 * prompt on the screen, and the tape's files start loading); a second click within a few seconds
 * plays it. Escape ejects it at the prompt, and while it plays skips straight to the ending. It
 * cannot start by accident: one stray click only shows the prompt, which goes away by itself.
 *
 * What plays is about twenty seconds of building dread, one scare, and a clean return: the beat
 * sheet and every number is in lib/room/horror/beats.ts. The homages:
 *   - Final Destination: a chain of small mishaps (the lamp falters, a shelf creaks and a book
 *     tips, the clock stops), the 180 on the tape counter, and the ending as a premonition that
 *     rewinds and snaps the room back to how it was.
 *   - Insidious: a thin old record from nowhere (a 1925 public-domain side, not the film's song),
 *     a red door in the dark, and a figure that is only on the tape, behind you, until it is not.
 *
 * Assets (the figure, the sounds) are fetched on the first click and let go when
 * the tape ends. Sources and licences: plan/LICENSES.md.
 */
export interface ScareDeps {
  scene: Scene;
  camera: PerspectiveCamera;
  reducedMotion: boolean;
  /** Red level 0..1 every frame it changes: light maps, grade, environment, bloom. */
  setRed(k: number): void;
  /** A synthesized sound at the TV (audio.ts cue names). */
  cue(name: string, volume?: number): void;
  /** The event began or ended (the TV feed and the chrome follow). */
  onChange(active: boolean): void;
  /** The renderer (the TV's camera renders the room through it). */
  gl?: WebGLRenderer;
  /** The element the room's canvas sits in (the rewind's overlay goes there). */
  host?: HTMLElement | null;
  /** Where public/room/ is served. */
  assetBase?: string;
  /** The room's light as a multiple of normal (exposure). */
  setLight?(k: number): void;
  /** The TV's screen meshes. */
  screens?(): Mesh[];
  /** The loaded room (floor and walls for placing the figure, the books). */
  room?(): Object3D | null;
  /** The room's audio context for real recordings, or null while sound is off. */
  audio?(): HorrorBus | null;
}

export type ScarePhase = 'idle' | 'armed' | 'on' | 'leaving';

/** How long the second click waits for the tape's files before playing without what is missing. */
const LOAD_WAIT = 6;
/** The figure: how far behind the visitor on the tape (far, near), and in front of them at the reveal. */
const BEHIND: readonly [number, number] = [1.7, 0.6];
const IN_FRONT = 1.1;
/** Height of the figure's face above its feet (figure.glb), metres. */
const FACE = 1.56;
const LUNGE = 0.28;

const _v = new Vector3();
const _w = new Vector3();
const _q = new Quaternion();
const RED = new Color(0.9, 0.06, 0.035);
const TAPE_LIGHT = new Color(0.55, 0.62, 0.58);

export class Scare {
  phase: ScarePhase = 'idle';
  /** Red level now, 0..1. */
  red = 0;
  private light = 1;
  /** Tape seconds (forward), seconds at the prompt, and the rewind's progress. */
  private t = 0;
  private armT = 0;
  private waitT = 0;
  private waiting = false;
  private rewinding = false;
  private rk = 0;
  private rFrom = 0;
  private rDur = 1.8;
  private rT = 0;
  private fired = 0;
  private readonly origin = new Vector3();
  private readonly forward = new Vector3(0, 0, 1);
  private ac: AbortController | null = null;
  private loading: Promise<void> | null = null;
  private loaded = false;
  private figure: Figure | null = null;
  private screen: TapeScreen | null = null;
  private sound: TapeSound | null = null;
  private overlay: RewindOverlay | null = null;
  private revealFx: RevealFx | null = null;
  private ui: TapeUi | null = null;
  private clockVoice: ReturnType<TapeSound['play']> = null;
  private breathVoice: ReturnType<TapeSound['play']> = null;
  private book: { node: Object3D; base: Quaternion; axis: Vector3; set: Quaternion } | null = null;
  private floorY = 0;
  private readonly tapeFar = new Vector3();
  private readonly tapeNear = new Vector3();
  private readonly front = new Vector3();
  private readonly frontDir = new Vector3();
  private placedTape = false;
  private placedFront = false;
  private readonly raycaster = new Raycaster();

  constructor(private readonly deps: ScareDeps) {
    // tooling: headless captures drive and inspect the tape (scripts in .work); never in production
    if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') (window as unknown as { __roomScare?: Scare }).__roomScare = this;
  }

  /** The prompt is up or the tape is playing (Escape ends it; the TV follows it). */
  get active(): boolean {
    return this.phase === 'armed' || this.phase === 'on';
  }

  /**
   * The TV was clicked. First click: arm (the prompt) and start loading. Second click: play.
   * `origin` is the middle of the screen, `forward` points out of it into the room.
   */
  start(origin: Vector3, forward: Vector3): void {
    if (this.phase === 'on' || this.phase === 'leaving') return;
    this.origin.copy(origin);
    this.forward.copy(forward).normalize();
    if (this.phase === 'idle') this.arm();
    else this.play();
  }

  /** Escape (or a click on the TV while it plays): eject at the prompt, skip to the end while playing. */
  end(): void {
    if (this.phase === 'armed') {
      this.finish();
      return;
    }
    if (this.phase !== 'on') return;
    if (this.waiting) {
      this.finish();
      return;
    }
    if (!this.rewinding) this.beginRewind(this.t, BEATS.skipRewind);
  }

  toggle(origin: Vector3, forward: Vector3): void {
    if (this.phase === 'on') this.end();
    else this.start(origin, forward);
  }

  update(dt: number): void {
    if (this.phase === 'idle') return;
    const reduced = this.deps.reducedMotion;
    if (this.phase === 'armed') {
      this.armT += dt;
      this.screen?.set({ time: this.armT, gain: 0.55, feed: 0, tear: 0, snow: 0.04 });
      this.screen?.drawOsd('armed', this.armT, 0, dt, reduced);
      if (this.armT >= BEATS.armTimeout) this.finish();
      return;
    }
    if (this.phase !== 'on') return;
    if (this.waiting) {
      this.waitT += dt;
      this.screen?.drawOsd('loading', this.waitT, 0, dt, reduced);
      if (this.loaded || this.waitT >= LOAD_WAIT) this.begin();
      return;
    }
    let T: number;
    if (!this.rewinding) {
      this.t += dt;
      T = this.t;
      this.fire(T);
      if (T >= BEATS.rewind) {
        this.beginRewind(BEATS.rewind, BEATS.snap - BEATS.rewind);
        T = this.t;
      }
    } else {
      this.rT += dt;
      this.rk = Math.min(1, this.rT / this.rDur);
      T = rewindTape(this.rk, this.rFrom);
      this.overlay?.draw(this.rk, this.rT);
      if (this.rk >= 1) {
        this.snap();
        return;
      }
    }
    this.apply(T, dt);
  }

  dispose(): void {
    this.finish();
  }

  // --- the prompt --------------------------------------------------------------------------

  private arm(): void {
    this.phase = 'armed';
    this.armT = 0;
    this.makeScreen();
    this.screen?.install();
    // the site's own UI (name, nav, hints, footer) fades out for the length of the tape
    this.ui = new TapeUi(this.deps.gl?.domElement ?? null);
    this.ui.hide();
    this.load();
    this.deps.cue('focus', 0.6);
    this.deps.onChange(true);
  }

  private load(): void {
    if (this.loading) return;
    const ac = new AbortController();
    this.ac = ac;
    const base = this.deps.assetBase ?? '/room/';
    this.sound = new TapeSound(`${base}horror/sfx/`);
    const bus = this.deps.audio?.() ?? null;
    const jobs: Array<Promise<unknown>> = [
      this.sound.load(bus, ac.signal),
      loadFigure(`${base}horror/figure.glb`, ac.signal)
        .then((f) => {
          if (!f || ac.signal.aborted) {
            if (f) disposeFigure(f);
            return;
          }
          this.figure = f;
          figureSeenBy(f, 'none');
          this.deps.scene.add(f.root);
          // compile its shaders now, not on the frame it first shows
          try {
            this.deps.gl?.compile(f.root, this.deps.camera, this.deps.scene);
          } catch {
            /* compiles on first draw instead */
          }
        })
        .catch((err: unknown) => {
          if (!ac.signal.aborted) console.warn('[horror] figure did not load', err);
        }),
    ];
    this.loading = Promise.all(jobs).then(() => {
      if (!ac.signal.aborted) this.loaded = true;
    });
  }

  private makeScreen(): void {
    if (this.screen) return;
    const meshes = this.deps.screens?.() ?? [];
    if (!meshes.length) return;
    // the screen's aspect from its own bounds, measured across and up the face (16:9 flat panel or 4:3 tube)
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), this.forward).normalize();
    const up = new Vector3().crossVectors(this.forward, right).normalize();
    const span = { r0: Infinity, r1: -Infinity, u0: Infinity, u1: -Infinity };
    for (const m of meshes) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const { min, max } = m.geometry.boundingBox!;
      for (let i = 0; i < 8; i++) {
        _v.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(m.matrixWorld);
        const r = _v.dot(right);
        const u = _v.dot(up);
        span.r0 = Math.min(span.r0, r);
        span.r1 = Math.max(span.r1, r);
        span.u0 = Math.min(span.u0, u);
        span.u1 = Math.max(span.u1, u);
      }
    }
    const aspect = (span.r1 - span.r0) / Math.max(1e-3, span.u1 - span.u0);
    this.screen = new TapeScreen(meshes, Number.isFinite(aspect) ? Math.max(1, Math.min(2, aspect)) : 4 / 3, this.origin, this.forward);
  }

  // --- the tape ------------------------------------------------------------------------------

  private play(): void {
    this.phase = 'on';
    this.waitT = 0;
    this.waiting = !this.loaded;
    if (!this.waiting) this.begin();
  }

  private begin(): void {
    this.waiting = false;
    this.t = 0;
    this.fired = 0;
    this.rewinding = false;
    this.placedTape = false;
    this.placedFront = false;
    // the sound may have been switched on since the first click
    const bus = this.deps.audio?.() ?? null;
    this.sound?.setBus(bus);
    this.floorY = this.findFloor();
    this.findBook();
  }

  /** The beats that happen once, in order (forward play only). */
  private readonly beats: ReadonlyArray<readonly [number, (s: Scare) => void]> = [
    [0, (s) => {
      s.sound?.duck(0, BEATS.duckOut);
      s.sound?.startHum();
      s.clockVoice = s.sound?.play('clock', { gain: 0.9, duration: BEATS.clockStop + 0.05 }) ?? null;
    }],
    [BEATS.flicker[0]!, (s) => void s.sound?.play('flicker', { gain: 0.75, duration: 1.4 })],
    [BEATS.creak, (s) => void s.sound?.play('creak', { gain: 0.9, pan: 0.2 })],
    [BEATS.book + 0.14, (s) => void s.sound?.play('book', { gain: 0.8, pan: 0.2 })],
    [BEATS.clockStop, (s) => {
      s.sound?.release(s.clockVoice, 0.01);
      s.clockVoice = null;
    }],
    [BEATS.num180[0], (s) => s.deps.cue('scare-static', 0.18)],
    [BEATS.record, (s) => s.sound?.startRecord()],
    [BEATS.breath, (s) => {
      s.breathVoice = s.sound?.play('breath', { gain: 0.38, lowpass: 3800 }) ?? null;
    }],
    [BEATS.lampDie, (s) => {
      s.sound?.windDown(s.deps.reducedMotion ? 1.4 : 0.95);
      s.sound?.release(s.breathVoice, 0.5);
      s.breathVoice = null;
      s.sound?.stopHum(0.2);
      s.sound?.play('flicker', { gain: 0.5, offset: 2.4, duration: 0.5 });
    }],
    [BEATS.doorCreak, (s) => void s.sound?.play('door', { gain: 0.6, lowpass: 2400 })],
    [BEATS.reveal, (s) => {
      const host = s.deps.host ?? s.deps.gl?.domElement.parentElement ?? null;
      if (host) s.revealFx = new RevealFx(host, s.deps.gl?.domElement ?? null, s.deps.reducedMotion);
      s.sound?.play('hit', { gain: 1 });
      s.sound?.sub(0.55);
      s.sound?.play('breath', { gain: 0.75, offset: 1.6, duration: 1.6 });
    }],
  ];

  private fire(T: number): void {
    while (this.fired < this.beats.length && T >= this.beats[this.fired]![0]) {
      const fn = this.beats[this.fired]![1];
      this.fired += 1;
      try {
        fn(this);
      } catch (err) {
        console.warn('[horror] beat failed', err);
      }
    }
  }

  private beginRewind(from: number, seconds: number): void {
    this.rewinding = true;
    this.rFrom = from;
    this.rDur = seconds;
    this.rk = 0;
    this.rT = 0;
    const s = this.sound;
    if (s) {
      s.silence(0.06);
      s.play('rewind', { gain: 0.8, duration: seconds + 0.1 });
      // the record and the creaks, backwards and fast: the last twenty seconds unwinding
      s.play('record', { reverse: true, rate: 2.6, gain: 0.22, offset: 4, duration: seconds, lowpass: 2600 });
      s.play('creak-room', { reverse: true, rate: 1.6, gain: 0.4 });
    }
    this.revealFx?.dispose();
    this.revealFx = null;
    const host = this.deps.host ?? this.deps.gl?.domElement.parentElement ?? null;
    if (host) this.overlay = new RewindOverlay(host, this.deps.reducedMotion);
  }

  /** The end of the premonition: everything as it was, at once. */
  private snap(): void {
    this.sound?.silence(0.02);
    this.sound?.duck(1, 0.05);
    this.finish();
  }

  // --- drawing -------------------------------------------------------------------------------

  private apply(T: number, dt: number): void {
    const reduced = this.deps.reducedMotion;
    const rw = this.rewinding;
    // the rewind runs the light without its dips: a fast falter backwards would be a strobe
    const light = lightAt(T, reduced || rw);
    if (light !== this.light) {
      this.light = light;
      this.deps.setLight?.(light);
    }
    const red = redAt(T);
    if (red !== this.red) {
      this.red = red;
      this.deps.setRed(red);
    }
    const stage = stageAt(T);
    const scr = this.screen;
    if (scr) {
      let mode: OsdMode;
      let feed = 0;
      let k = 0;
      if (rw) {
        mode = 'rewind';
        feed = 1;
      } else if (T < BEATS.cctvOn) {
        mode = 'leader';
      } else if (stage === 'tape') {
        mode = 'tape';
        feed = 1;
      } else if (stage === 'dark') {
        mode = 'door';
        k = smooth((T - BEATS.door) / (BEATS.reveal - BEATS.door));
      } else {
        mode = 'open';
        k = 1;
      }
      const [a, b] = reduced ? BEATS.num180Reduced : BEATS.num180;
      if (!rw && T >= a && T < b) scr.draw180();
      else scr.drawOsd(mode, rw ? T : T, k, dt, reduced);
      // the screen holds its brightness as the room goes dark (the eye adapts to it), and flares red at the reveal
      const flare = stage === 'reveal' && !rw ? 3 : 1;
      const tear = rw ? (reduced ? 0.15 : 1) : T >= a && T < b && !reduced ? 0.6 : 0;
      scr.set({
        feed,
        time: rw ? this.rFrom + this.rT * 3 : T,
        gain: (0.5 * flare) / Math.max(0.04, light),
        // night vision: the tape camera opens up as the room darkens
        feedGain: 2.6 / Math.max(0.12, light),
        tear,
        snow: reduced ? 0.03 : 0.05 + 0.04 * (1 - light),
      });
      if (feed > 0 && this.deps.gl) scr.renderFeed(this.deps.gl, this.deps.scene, dt, rw ? 24 : 15);
    }
    if (!rw) this.sound?.setRecord(recordGain(T));
    this.poseBook(T);
    this.poseFigure(T, light);
  }

  private poseFigure(T: number, light: number): void {
    const f = this.figure;
    if (!f) return;
    const cam = this.deps.camera;
    const rw = this.rewinding;
    const reduced = this.deps.reducedMotion;
    const onTape = figureOnTape(T);
    // the figure carries its own light: undo the room's exposure on it
    const gain = 1 / Math.max(0.04, light);
    if (T >= BEATS.reveal && !(rw && this.rk > 0.4)) {
      if (!this.placedFront) this.placeFront();
      // the reveal: in front of the visitor, backlit by the TV; a short lunge (not under reduced motion)
      const since = rw ? 0 : T - BEATS.reveal;
      const lunge = reduced ? 0 : LUNGE * smooth(since / 0.45);
      const back = rw ? smooth(this.rk / 0.4) : 0;
      _v.copy(this.front).addScaledVector(this.frontDir, -lunge + back * 1.2);
      this.faceTo(_v, cam.position);
      const opacity = rw ? 1 - back : reduced ? smooth(since / 0.4) : 1;
      figureSeenBy(f, opacity > 0.01 ? 'all' : 'none');
      lightFigure(f, this.origin, RED, 0.06, gain * 0.55, opacity, 'reveal');
      this.revealFx?.draw(since);
      return;
    }
    if (onTape >= 0) {
      if (!this.placedTape) this.placeTape();
      this.placeAt(onTape === 0 ? this.tapeFar : this.tapeNear, this.origin);
      figureSeenBy(f, 'tape');
      lightFigure(f, this.origin, TAPE_LIGHT, 0.12, gain * 0.6, 1);
      return;
    }
    figureSeenBy(f, 'none');
  }

  /** Stands the figure at `at` (feet on the floor) facing `look`. */
  private placeAt(at: Vector3, look: Vector3, y = this.floorY): void {
    const r = this.figure!.root;
    r.position.set(at.x, y, at.z);
    // +Z of the model is its front (figure.glb)
    r.rotation.set(0, Math.atan2(look.x - at.x, look.z - at.z), 0);
    r.updateMatrixWorld(true);
  }

  /**
   * The face at `face`, the whole figure turned so the face looks straight at `lens` (tipped back
   * with the view: the visitor looks down at the TV, and she looks up at them). Only the rim light
   * shows her body, so the tilt does not read.
   */
  private faceTo(face: Vector3, lens: Vector3): void {
    const r = this.figure!.root;
    const dir = _w.copy(lens).sub(face).normalize();
    // +Z of the model is its front (figure.glb); no roll
    const yaw = Math.atan2(dir.x, dir.z);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, dir.y)));
    r.rotation.set(pitch, yaw, 0, 'YXZ');
    const neck = new Vector3(0, FACE, 0).applyEuler(r.rotation);
    r.position.copy(face).sub(neck);
    r.updateMatrixWorld(true);
  }

  /** Behind the visitor as the TV sees them: on the far side of them from the screen, short of the wall. */
  private placeTape(): void {
    this.placedTape = true;
    const C = this.deps.camera.position;
    const dir = _w.copy(C).sub(this.origin).setY(0);
    if (dir.lengthSq() < 1e-6) dir.set(this.forward.x, 0, this.forward.z);
    dir.normalize();
    const room = this.clearance(C, dir);
    const far = Math.max(0.35, Math.min(BEHIND[0], room - 0.4));
    const near = Math.max(0.3, Math.min(BEHIND[1], far * 0.5));
    this.tapeFar.copy(C).addScaledVector(dir, far);
    this.tapeNear.copy(C).addScaledVector(dir, near);
  }

  /**
   * In front of the visitor, along where they are looking now, short of anything in the way. The
   * face goes where the eye already is (on the view axis, a little to one side, so the TV still
   * glows past it); the floor is black by then, so where the feet land does not show.
   */
  private placeFront(): void {
    this.placedFront = true;
    const cam = this.deps.camera;
    const C = cam.position;
    const look = cam.getWorldDirection(new Vector3());
    this.frontDir.copy(look).setY(0);
    if (this.frontDir.lengthSq() < 1e-6) this.frontDir.set(0, 0, -1);
    this.frontDir.normalize();
    const toTv = _w.copy(this.origin).sub(C);
    const tvDist = toTv.length();
    let d: number;
    if (toTv.normalize().dot(look) > 0.8) {
      // looking at the TV: she stands just this side of it (the cabinet is black by now)
      d = Math.max(0.85, Math.min(1.6, tvDist - 0.15));
    } else {
      d = Math.max(0.85, Math.min(IN_FRONT, this.clearance(C, this.frontDir) - 0.25));
    }
    const right = new Vector3().crossVectors(this.frontDir, new Vector3(0, 1, 0)).normalize();
    // the face a little above the middle of the view and to one side
    this.front.copy(C).addScaledVector(look, d).addScaledVector(right, -0.24).addScaledVector(cam.up, 0.05);
  }

  /** Free distance from `from` along the level direction `dir`, at waist height. */
  private clearance(from: Vector3, dir: Vector3): number {
    const room = this.deps.room?.();
    if (!room) return 3;
    _v.set(from.x, this.floorY + 0.9, from.z);
    this.raycaster.set(_v, dir);
    this.raycaster.far = 6;
    const hits = this.raycaster.intersectObject(room, true);
    return hits[0]?.distance ?? 6;
  }

  private findFloor(): number {
    const cam = this.deps.camera;
    const room = this.deps.room?.();
    const fallback = cam.position.y - 1.55;
    if (!room) return fallback;
    this.raycaster.set(cam.position, _v.set(0, -1, 0));
    this.raycaster.far = 4;
    for (const h of this.raycaster.intersectObject(room, true)) {
      const n = h.face?.normal;
      if (!n) continue;
      _w.copy(n).transformDirection(h.object.matrixWorld);
      if (_w.y > 0.7 && h.distance > 0.6) return h.point.y;
    }
    return fallback;
  }

  // --- the book --------------------------------------------------------------------------------

  /** A book near the TV that will tip over (the room keeps the rest of the books for itself). */
  private findBook(): void {
    const room = this.deps.room?.();
    if (!room || this.book) return;
    let best: Object3D | null = null;
    let bestD = Infinity;
    room.traverse((o) => {
      if (!o.name.startsWith('book__')) return;
      const d = o.getWorldPosition(_v).distanceTo(this.deps.camera.position);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    });
    const node = best as Object3D | null;
    if (!node || bestD > 4) return;
    // tip it about its own horizontal axis that runs along the shelf's depth
    const parentQ = node.parent ? node.parent.getWorldQuaternion(new Quaternion()) : new Quaternion();
    const box = { x: 0, z: 0 };
    node.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const s = mesh.geometry.boundingBox!.getSize(_v).multiply(mesh.getWorldScale(_w));
      box.x = Math.max(box.x, Math.abs(s.x));
      box.z = Math.max(box.z, Math.abs(s.z));
    });
    const worldAxis = box.x > box.z ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
    const axis = worldAxis.applyQuaternion(parentQ.invert());
    this.book = { node, base: node.quaternion.clone(), axis, set: node.quaternion.clone() };
  }

  private poseBook(T: number): void {
    const b = this.book;
    if (!b) return;
    // it slips: a little sag, then over onto its neighbour (eased, 14 degrees)
    const k = this.deps.reducedMotion ? smooth((T - BEATS.book) / 0.6) : Math.pow(Math.min(1, Math.max(0, (T - BEATS.book) / 0.22)), 2);
    _q.setFromAxisAngle(b.axis, (-14 * Math.PI) / 180 * k);
    b.node.quaternion.copy(b.base).premultiply(_q);
    b.set.copy(b.node.quaternion);
  }

  private restoreBook(): void {
    const b = this.book;
    this.book = null;
    // only if nothing else has moved it since (the bookshelf owns the books otherwise)
    if (b && b.node.quaternion.equals(b.set)) b.node.quaternion.copy(b.base);
  }

  // --- the end ---------------------------------------------------------------------------------

  /** Back to the room as it was, and let go of everything the tape loaded. */
  private finish(): void {
    const was = this.phase;
    this.phase = 'idle';
    this.waiting = false;
    this.rewinding = false;
    this.ac?.abort();
    this.ac = null;
    this.loading = null;
    this.loaded = false;
    this.overlay?.dispose();
    this.overlay = null;
    this.revealFx?.dispose();
    this.revealFx = null;
    this.ui?.show();
    this.ui = null;
    this.restoreBook();
    if (this.figure) disposeFigure(this.figure);
    this.figure = null;
    this.screen?.dispose();
    this.screen = null;
    this.sound?.dispose();
    this.sound = null;
    this.clockVoice = null;
    this.breathVoice = null;
    if (this.light !== 1) {
      this.light = 1;
      this.deps.setLight?.(1);
    }
    if (this.red !== 0) {
      this.red = 0;
      this.deps.setRed(0);
    }
    if (was !== 'idle') this.deps.onChange(false);
  }
}
