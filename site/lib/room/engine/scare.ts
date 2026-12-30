import type { CameraFrame } from "./camera";
import {
  Raycaster,
  Vector3,
  type Mesh,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from "three";
import {
  BEATS,
  cardAlpha,
  doorGlow,
  feetAt,
  figureLag,
  headTurn,
  occupantsAt,
  roomLight,
  screenAt,
  smooth,
} from "../horror/beats";
import { disposeFigure, figureSeenBy, lightFigure, loadFigure, type Figure } from "../horror/figure";
import { DoorGap } from "../horror/linger";
import { TapeUi } from "../horror/ui";
import { TapeScreen } from "../horror/screen";
import { TapeSound, type HorrorBus } from "../horror/sound";

/**
 * The TV event: a tape, "Occupants". The first click on the TV puts a tape in (a VCR prompt on the
 * screen, and the tape's files start loading); a second click within a few seconds plays it. Escape
 * ejects it at the prompt, and while it plays turns the set off within half a second. It cannot
 * start by accident: one stray click only shows the prompt, which goes away by itself.
 *
 * What plays is about 75 seconds of a plain broadcast that speaks to the person in the room, then
 * shows them the room, filmed from the TV. They are not on it. Then someone is, standing exactly
 * where they stand, moving when they move, until it stops. There is no jump scare and no face: the
 * fear is in the holds, in what the visitor finds for themselves, and in the room itself (the light
 * under the door behind them, which stays out). The beat sheet and every number is
 * in lib/room/horror/beats.ts; the research behind it in docs/reviews/horror-research.md.
 *
 * Assets (the figure, one sound) are fetched on the first click and let go when the tape ends.
 * What it leaves changed in the room stays until the page is reloaded (lib/room/horror/linger.ts).
 * Sources and licences: docs/LICENSES.md.
 *
 * Tooling (dev only): `?tape=<seconds>` in the URL makes the second click start the tape that many
 * seconds in (every earlier beat applied), and `window.__roomScare` drives it.
 */
export interface ScareDeps {
  scene: Scene;
  camera: PerspectiveCamera;
  reducedMotion: boolean;
  /** Red level 0..1 (unused by this tape; kept for the engine's contract). */
  setRed(k: number): void;
  /** A synthesized sound at the TV (audio.ts cue names). */
  cue(name: string, volume?: number): void;
  /** The event began or ended (the TV feed and the chrome follow). */
  onChange(active: boolean): void;
  /** The renderer (the TV's camera renders the room through it). */
  gl?: WebGLRenderer;
  /** The element the room's canvas sits in. */
  host?: HTMLElement | null;
  /** Where public/room/ is served. */
  assetBase?: string;
  /** The room's light as a multiple of normal (exposure). */
  setLight?(k: number): void;
  /** The TV's screen meshes. */
  screens?(): Mesh[];
  /** The loaded room. */
  room?(): Object3D | null;
  /** The room's audio context for real recordings, or null while sound is off. */
  audio?(): HorrorBus | null;
  /** Fly the visitor to a seat close to the TV (free to look round from), or back (null). */
  seat?(frame: CameraFrame | null, seconds?: number): void;
}

export type ScarePhase = "idle" | "armed" | "on" | "leaving";

/** How long the second click waits for the tape's files before playing without what is missing. */
const LOAD_WAIT = 6;
/** The feed's frame rate: low, like the tape it is, and cheap. */
const FEED_FPS = 12;
/** Closer to the TV than this (metres) and the picture loses tracking. */
const TOO_CLOSE = 1.0;
/** How long the camera's poses are remembered (for the figure's lag), seconds. */
const HISTORY = 3;
/** The desk lamp, roughly (the figure's warm rim from behind). */
const LAMP = new Vector3(0.55, 1.05, -0.45);
/** The seat in front of the set: horizontal distance from the screen and eye height (the walking eye), metres; how much of the view's width the screen fills; ease in and back, seconds. */
const SEAT = { distance: 1.3, eye: 1.58, fill: 0.43, in: 2.6, back: 2.2, backQuick: 1.2 } as const;
/** Where the one in the corner stands: x, z from the light under the door (metres). */
const CORNER: readonly [number, number] = [0.36, 0.28];

interface Pose {
  t: number;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
}

const _v = new Vector3();
const _w = new Vector3();

export class Scare {
  phase: ScarePhase = "idle";
  /** Red level now: always 0 (the old tape's; the engine still reads it). */
  red = 0;
  private light = 1;
  /** Tape seconds, seconds at the prompt, seconds of the Escape fade. */
  private t = 0;
  private armT = 0;
  private waitT = 0;
  private waiting = false;
  private leaveT = 0;
  private fired = 0;
  private wall = 0;
  private readonly origin = new Vector3();
  private readonly forward = new Vector3(0, 0, 1);
  private ac: AbortController | null = null;
  private loading: Promise<void> | null = null;
  private loaded = false;
  private figure: Figure | null = null;
  private screen: TapeScreen | null = null;
  private sound: TapeSound | null = null;
  private ui: TapeUi | null = null;
  private door: DoorGap | null = null;
  private floorY = 0;
  private readonly poses: Pose[] = [];
  private held: Pose | null = null;
  private bodyYaw = 0;
  private lastStill = -Infinity;
  private still: Pose | null = null;
  private readonly raycaster = new Raycaster();
  private startAt = 0;
  private screenW = 0.3;
  private seated = false;
  /** The light under the door was already out when this run began (an earlier tape). */
  private doorOutBefore = false;
  /** What stays changed after the tape (until reload). */
  private readonly lingering = { doorOut: false };

  constructor(private readonly deps: ScareDeps) {
    // tooling: headless captures drive and inspect the tape; never in production
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
      (window as unknown as { __roomScare?: Scare }).__roomScare = this;
      const q = Number(new URLSearchParams(window.location.search).get("tape"));
      if (Number.isFinite(q) && q > 0) this.startAt = Math.min(q, BEATS.end - 0.5);
    }
  }

  /** The prompt is up or the tape is playing (Escape ends it; the TV follows it). */
  get active(): boolean {
    return this.phase === "armed" || this.phase === "on";
  }

  /** Tape seconds (tooling). */
  get time(): number {
    return this.t;
  }

  /** Tooling: jump the running tape to `t` seconds (beats before it are applied). */
  jump(t: number): void {
    if (this.phase !== "on" || this.waiting) return;
    this.t = Math.max(0, Math.min(t, BEATS.end - 0.05));
    this.fire(this.t);
  }

  /**
   * The TV was clicked. First click: arm (the prompt) and start loading. Second click: play.
   * `origin` is the middle of the screen, `forward` points out of it into the room.
   */
  start(origin: Vector3, forward: Vector3): void {
    if (this.phase === "on" || this.phase === "leaving") return;
    this.origin.copy(origin);
    this.forward.copy(forward).normalize();
    if (this.phase === "idle") this.arm();
    else this.play();
  }

  /** Escape (or a click on the TV while it plays): eject at the prompt, switch off while playing. */
  end(): void {
    if (this.phase === "armed" || (this.phase === "on" && this.waiting)) {
      this.finish();
      return;
    }
    if (this.phase !== "on") return;
    this.phase = "leaving";
    this.leaveT = 0;
    this.sound?.power(false);
    this.sound?.song((m) => m.duck(0, 0.15));
  }

  toggle(origin: Vector3, forward: Vector3): void {
    if (this.phase === "on") this.end();
    else this.start(origin, forward);
  }

  update(dt: number): void {
    if (this.phase === "idle") return;
    const reduced = this.deps.reducedMotion;
    this.wall += dt;
    if (this.phase === "armed") {
      this.armT += dt;
      this.screen?.set({ time: this.armT, gain: 0.55, feed: 0, tear: 0, snow: 0.04, off: 0, roll: reduced ? 0 : 1 });
      this.screen?.drawOsd({ mode: "armed", t: this.armT, reduced }, dt);
      if (this.armT >= BEATS.armTimeout) this.finish();
      return;
    }
    if (this.phase === "leaving") {
      // Escape: the set goes off fast, the room's light comes back with it
      this.leaveT += dt;
      const k = Math.min(1, this.leaveT / BEATS.skipFor);
      this.screen?.set({ off: reduced ? 0.6 + 0.4 * k : k, time: this.wall });
      this.setLight(this.light + (1 - this.light) * k);
      if (k >= 1) this.finish();
      return;
    }
    if (this.waiting) {
      this.waitT += dt;
      this.screen?.drawOsd({ mode: "loading", t: this.waitT, reduced }, dt);
      if (this.loaded || this.waitT >= LOAD_WAIT) this.begin();
      return;
    }
    this.t += dt;
    this.record();
    this.fire(this.t);
    if (this.t >= BEATS.end) {
      this.finish();
      return;
    }
    this.apply(this.t, dt);
  }

  dispose(): void {
    this.finish();
  }

  // --- the prompt --------------------------------------------------------------------------

  private arm(): void {
    this.phase = "armed";
    this.armT = 0;
    this.makeScreen();
    this.screen?.install();
    // the site's own UI (name, nav, hints, footer) fades out for the length of the tape
    this.ui = new TapeUi(this.deps.gl?.domElement ?? null);
    this.ui.hide();
    this.load();
    this.deps.onChange(true);
  }

  private load(): void {
    if (this.loading) return;
    const ac = new AbortController();
    this.ac = ac;
    const base = this.deps.assetBase ?? "/room/";
    this.sound = new TapeSound(`${base}horror/sfx/`);
    const bus = this.deps.audio?.() ?? null;
    const jobs: Array<Promise<unknown>> = [
      this.sound.load(bus, ac.signal),
      loadFigure(`${base}horror/occupant.glb`, ac.signal)
        .then((f) => {
          if (!f || ac.signal.aborted) {
            if (f) disposeFigure(f);
            return;
          }
          this.figure = f;
          this.deps.scene.add(f.root);
          // compile its shaders now, not on the frame it first shows (compile skips hidden objects)
          f.root.visible = true;
          try {
            this.deps.gl?.compile(f.root, this.deps.camera, this.deps.scene);
          } catch {
            /* compiles on first draw instead */
          }
          figureSeenBy(f, "none");
        })
        .catch((err: unknown) => {
          if (!ac.signal.aborted) console.warn("[horror] figure did not load", err);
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
    // the screen's aspect from its own bounds, measured across and up the face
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
    this.screenW = span.r1 - span.r0;
    this.screen = new TapeScreen(
      meshes,
      Number.isFinite(aspect) ? Math.max(1, Math.min(2, aspect)) : 4 / 3,
      this.origin,
      this.forward,
    );
  }

  // --- the tape ------------------------------------------------------------------------------

  private play(): void {
    this.phase = "on";
    this.waitT = 0;
    this.waiting = !this.loaded;
    if (!this.waiting) this.begin();
  }

  private begin(): void {
    this.waiting = false;
    this.t = 0;
    this.fired = 0;
    this.poses.length = 0;
    this.held = null;
    this.still = null;
    this.lastStill = -Infinity;
    this.bodyYaw = this.cameraYaw();
    // the sound may have been switched on since the first click
    this.sound?.setBus(this.deps.audio?.() ?? null);
    this.floorY = this.findFloor();
    this.doorOutBefore = this.lingering.doorOut;
    const room = this.deps.room?.();
    if (room) {
      this.door = new DoorGap(room, this.origin);
    }
    this.sit();
    if (this.startAt > 0) {
      this.t = this.startAt;
      this.fire(this.t);
    }
  }

  /** The beats that happen once, in order. */
  private readonly beats: ReadonlyArray<readonly [number, (s: Scare) => void]> = [
    [
      0,
      (s) => {
        s.sound?.power(true);
        // the song goes into the next room, and a little slow
        s.sound?.song((m) => {
          m.setLowpass(850, 4);
          m.duck(0.6, 4);
          m.setRate(0.97, 6);
        });
      },
    ],
    [BEATS.card3, (s) => s.sound?.song((m) => m.setRate(0.93, 14))],
    [BEATS.feedOn, (s) => s.sound?.song((m) => m.setLowpass(600, 10))],
    [
      BEATS.creak,
      (s) => {
        s.sound?.playCreak();
        s.sound?.song((m) => m.duck(0.32, 3));
      },
    ],
    [BEATS.doorDark, (s) => (s.lingering.doorOut = true)],
    [
      BEATS.figureOn,
      (s) => {
        s.sound?.song((m) => m.duck(0.2, 4));
      },
    ],
    [BEATS.turn[0], (s) => s.sound?.song((m) => m.setRate(0.86, 6))],
    [BEATS.silence, (s) => s.sound?.song((m) => m.duck(0, 0.4))],
    [BEATS.tvOff, (s) => s.sound?.power(false)],
  ];

  private fire(T: number): void {
    while (this.fired < this.beats.length && T >= this.beats[this.fired]![0]) {
      const fn = this.beats[this.fired]![1];
      this.fired += 1;
      try {
        fn(this);
      } catch (err) {
        console.warn("[horror] beat failed", err);
      }
    }
  }

  // --- drawing -------------------------------------------------------------------------------

  private setLight(k: number): void {
    if (k === this.light) return;
    this.light = k;
    this.deps.setLight?.(k);
  }

  private apply(T: number, dt: number): void {
    const reduced = this.deps.reducedMotion;
    this.setLight(roomLight(T));
    // the weight change: over most of a second, not a jump
    this.door?.setFeet(feetAt(T), smooth((T - BEATS.feetShift) / 0.7));
    this.door?.setGlow(this.doorOutBefore ? 0 : doorGlow(T));
    const scr = this.screen;
    if (scr) {
      const st = screenAt(T);
      const camDist = this.deps.camera.position.distanceTo(this.origin);
      const close = st.kind === "feed" && T >= BEATS.figureOn ? smooth((TOO_CLOSE - camDist) / 0.3) : 0;
      if (st.kind === "card")
        scr.drawOsd(
          { mode: "card", t: T, card: st.card, alpha: cardAlpha(T, st.since, st.until, reduced), reduced },
          dt,
        );
      else if (st.kind === "feed") scr.drawOsd({ mode: "feed", t: T, count: occupantsAt(T), reduced }, dt);
      else scr.drawOsd({ mode: "black", t: T, reduced }, dt);
      scr.set({
        feed: st.kind === "feed" ? 1 : 0,
        time: this.wall,
        // the screen holds its brightness as the room sinks (the eye is on it)
        gain: 0.5 / Math.max(0.3, this.light),
        feedGain: 2.8,
        tear: reduced ? 0 : close,
        snow: reduced ? 0.035 : 0.05 + 0.08 * close,
        off: st.kind === "off" ? (reduced ? 0.6 + 0.4 * st.k : st.k) : 0,
        roll: reduced ? 0 : 1,
      });
      if (st.kind === "feed" && this.deps.gl) scr.renderFeed(this.deps.gl, this.deps.scene, dt, FEED_FPS);
    }
    this.poseFigure(T);
  }

  /**
   * The visitor eases in to a seat in front of the set, so the screen fills SEAT.fill of the view's
   * width; they can still turn round from there (the door, the corner). Reduced motion: the rig cuts.
   */
  private sit(): void {
    if (!this.deps.seat) return;
    const f = _v.set(this.forward.x, 0, this.forward.z).normalize();
    const eye = new Vector3(this.origin.x + f.x * SEAT.distance, SEAT.eye, this.origin.z + f.z * SEAT.distance);
    const dist = eye.distanceTo(this.origin);
    // horizontal half-angle that makes the screen SEAT.fill of the width, as a vertical FOV at 16:9
    const tanH = this.screenW / (2 * dist * SEAT.fill);
    const fov = (2 * Math.atan(tanH / (16 / 9)) * 180) / Math.PI;
    const frame: CameraFrame = {
      position: [eye.x, eye.y, eye.z],
      target: [this.origin.x, this.origin.y, this.origin.z],
      fov,
    };
    this.seated = true;
    this.deps.seat(frame, SEAT.in);
  }

  /** Remember where the visitor is and where they look (for the figure's lag). */
  private record(): void {
    const cam = this.deps.camera;
    const d = cam.getWorldDirection(_w);
    this.poses.push({
      t: this.t,
      x: cam.position.x,
      z: cam.position.z,
      yaw: Math.atan2(d.x, d.z),
      pitch: Math.asin(Math.max(-1, Math.min(1, d.y))),
    });
    while (this.poses.length > 2 && this.poses[0]!.t < this.t - HISTORY) this.poses.shift();
  }

  private poseAt(t: number): Pose | null {
    const p = this.poses;
    if (!p.length) return null;
    for (let i = p.length - 1; i >= 0; i--) if (p[i]!.t <= t) return p[i]!;
    return p[0]!;
  }

  private poseFigure(T: number): void {
    const f = this.figure;
    if (!f) return;
    if (screenAt(T).kind !== "feed") {
      figureSeenBy(f, "none");
      return;
    }
    const [c0, c1] = BEATS.corner;
    if (T >= c0 && T < c1) {
      this.poseCorner(f);
      return;
    }
    if (T < BEATS.figureOn) {
      figureSeenBy(f, "none");
      return;
    }
    const reduced = this.deps.reducedMotion;
    const lag = figureLag(T);
    let pose: Pose | null;
    if (!Number.isFinite(lag)) {
      // it has stopped following: it keeps the last pose it had
      this.held ??= this.poseAt(T - BEATS.lagMax);
      pose = this.held;
    } else {
      pose = this.poseAt(T - lag);
    }
    if (!pose) return;
    // reduced motion: a still every couple of seconds, never continuous movement
    if (reduced) {
      if (
        !this.still ||
        T - this.lastStill >= BEATS.stillEvery ||
        (!Number.isFinite(lag) && this.still !== this.held)
      ) {
        this.still = pose;
        this.lastStill = T;
      }
      pose = this.still;
    }
    figureSeenBy(f, "tape");
    const r = f.root;
    r.position.set(pose.x, this.floorY, pose.z);
    // the body turns after the head, slowly; the head turns with the view
    const yaw = pose.yaw;
    const diff = Math.atan2(Math.sin(yaw - this.bodyYaw), Math.cos(yaw - this.bodyYaw));
    if (Number.isFinite(lag) && !reduced) this.bodyYaw += diff * Math.min(1, 0.04);
    else if (reduced) this.bodyYaw = yaw;
    r.rotation.set(0, this.bodyYaw, 0);
    let headYaw = Math.atan2(Math.sin(yaw - this.bodyYaw), Math.cos(yaw - this.bodyYaw));
    const turn = headTurn(T, reduced);
    if (turn > 0) {
      // toward the door (behind and to one side of the visitor, as the TV sees it)
      const toDoor = this.doorYaw(pose);
      const want = Math.max(
        -1.25,
        Math.min(1.25, Math.atan2(Math.sin(toDoor - this.bodyYaw), Math.cos(toDoor - this.bodyYaw))),
      );
      headYaw += (want - headYaw) * turn;
    }
    // the head node's own front is +X (the model's root turns it to +Z): yaw about Y, then a nod about Z
    f.head.rotation.set(
      0,
      Math.max(-1.25, Math.min(1.25, headYaw)),
      Math.max(-0.12, Math.min(0.12, pose.pitch * 0.25)) * (1 - turn),
      "YXZ",
    );
    r.updateMatrixWorld(true);
    // lit by the TV's glow in front of it and the lamp behind it; dim, like the room on the tape
    lightFigure(f, _v.copy(this.origin).addScaledVector(this.forward, 0.2), LAMP, 0.75);
  }

  /**
   * Far back in the room, by the door and half behind the boxes, in the dark, quite still, facing
   * the TV, head a little down. Only on the tape.
   */
  private poseCorner(f: Figure): void {
    const glow = this.deps.room?.()?.getObjectByName("door__gap_glow");
    if (!glow) return void figureSeenBy(f, "none");
    glow.getWorldPosition(_v);
    const r = f.root;
    r.position.set(_v.x + CORNER[0], this.floorY, _v.z + CORNER[1]);
    r.rotation.set(0, Math.atan2(this.origin.x - r.position.x, this.origin.z - r.position.z), 0);
    f.head.rotation.set(0, 0.12, -0.32, "YXZ");
    r.updateMatrixWorld(true);
    figureSeenBy(f, "tape");
    lightFigure(f, _w.copy(this.origin).addScaledVector(this.forward, 0.2), LAMP, 0.55);
  }

  /** Yaw from the figure toward the door (the light under it), or straight back from the TV. */
  private doorYaw(pose: Pose): number {
    const glow = this.deps.room?.()?.getObjectByName("door__gap_glow");
    if (glow) {
      glow.getWorldPosition(_v);
      return Math.atan2(_v.x - pose.x, _v.z - pose.z);
    }
    return Math.atan2(this.forward.x, this.forward.z);
  }

  private cameraYaw(): number {
    const d = this.deps.camera.getWorldDirection(_w);
    return Math.atan2(d.x, d.z);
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

  // --- the end ---------------------------------------------------------------------------------

  /** Back to the room as it was (but for what lingers), and let go of everything the tape loaded. */
  private finish(): void {
    const was = this.phase;
    const played = this.t;
    this.phase = "idle";
    this.waiting = false;
    this.ac?.abort();
    this.ac = null;
    this.loading = null;
    this.loaded = false;
    this.ui?.show();
    this.ui = null;
    if (this.seated) {
      this.seated = false;
      this.deps.seat?.(null, was === "leaving" ? SEAT.backQuick : SEAT.back);
    }
    if (this.figure) disposeFigure(this.figure);
    this.figure = null;
    this.screen?.dispose();
    this.screen = null;
    this.sound?.dispose(was === "leaving" ? 1.5 : 6);
    this.sound = null;
    // the light under the door: out for good once the tape got that far, else as it was
    if (this.door) {
      if (played >= BEATS.doorDark) this.lingering.doorOut = true;
      this.door.setGlow(this.lingering.doorOut ? 0 : 1);
      this.door.dispose();
      this.door = null;
    }
    this.poses.length = 0;
    this.held = null;
    this.still = null;
    this.t = 0;
    this.setLight(1);
    if (this.red !== 0) {
      this.red = 0;
      this.deps.setRed(0);
    }
    if (was !== "idle") this.deps.onChange(false);
  }
}
