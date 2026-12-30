import type { RoomEvents } from "./events";
import { FILES, SFX_BASE, SOUNDS, type SoundName } from "../sound/catalog";
import { SampleBank, type Picked } from "../sound/bank";
import { buildGraph, glide, type BusName, type RoomGraph } from "../sound/graph";
import { CityClock, nextSecond, type CityEvent } from "../sound/city";
import { RECIPES, makeNoise, type CueName } from "../sound/recipes";
import type { StepEvent } from "../sound/steps";
import { MusicPlayer, type MusicControl } from "../sound/music";
import { airCutoff, reverbSend, windowFilter, windowOpenness } from "../sound/variation";

/**
 * The room's everyday sound (ambience beds, wind, city gusts, footsteps, prop foley, synthesized cues) is OFF:
 * the owner replaced it with one background song (sound/music.ts). Set true to bring all of it back; nothing
 * else needs to change. The TV tape's own path (scare cues, horror bus, reverb) works either way.
 */
export const AMBIENCE_ENABLED = false;

/** The small-bedroom impulse response for the reverb (synthesised; .work/audio/tools/ir.py). */
const IR_FILE = "ir-bedroom.wav";

/**
 * Room sound (docs/reviews/reference-felix.md S1-S10). Recorded CC0 foley and beds (public/room/sfx,
 * sources and licences in docs/LICENSES.md) through a small mixing graph (sound/graph.ts): buses for
 * the ambience, the night wind outside (behind a "window" filter that opens as you near the glass), props,
 * UI and the TV tape; a convolution reverb from a synthesised small-bedroom impulse response; a gentle
 * master compressor. Synthesized recipes (sound/recipes.ts) stand in while recordings load.
 *
 * Rules (plan 3.3, 4.5):
 *  - Nothing is created before the visitor's entry click: no AudioContext, no fetches.
 *  - A visible switch (chrome) and a stored choice (`bp.sound`); first visit is on after the entry click.
 *  - Quiet, warm, physical. No melody, nothing game-like, no UI blips.
 *  - Sounds hang off the room's event bus: `lightstate`, `frame`, `close`, `home`, `cue`
 *    (a prop module says `ctx.audio.play(name)`), `step` (footsteps), `outside` (the window's
 *    city events and its flight), `scare`.
 *
 * The pure maths at the top has no DOM or three.js in it and is unit tested (scripts/sound.test.mjs).
 */

// ---------------------------------------------------------------------------------------------
// pure logic

export const SOUND_KEY = "bp.sound";
/** Master level once running. Low: a quiet room at night you barely notice (idle about -29 LUFS). */
export const MASTER_LEVEL = 0.6;

export type Vec3 = readonly [number, number, number];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Stored choice: true (on), false (off), null (no choice yet, or unreadable). */
export function parseStored(v: string | null | undefined): boolean | null {
  if (v === "1") return true;
  if (v === "0") return false;
  return null;
}

export function encodeChoice(on: boolean): string {
  return on ? "1" : "0";
}

/** Sound runs only when the visitor has come in, wants it, and the tab is visible. */
export function shouldRun(s: { entered: boolean; enabled: boolean; hidden: boolean; away?: boolean }): boolean {
  return s.entered && s.enabled && !s.hidden && !s.away;
}

/**
 * Falloff for small sources (a bulb's hum, a fan, the clock): full within 0.4 m, a fifth at 1.4 m,
 * nearly gone across the room.
 */
export function nearGain(distance: number): number {
  return distanceGain(distance, 0.4, 3, 0);
}

/** Seconds the room's sound takes to fade out when the visitor leaves the room. */
export const LEAVE_FADE = 1.0;

/**
 * Inverse-distance gain: 1 within `ref` metres, then falling off, never below `floor` (a prop on the
 * far side of the room is still faintly there). Cheaper and steadier than a PannerNode, and it cannot
 * flip when the camera passes through a prop.
 */
export function distanceGain(distance: number, ref = 1.5, rolloff = 0.9, floor = 0.18): number {
  const g = ref / (ref + rolloff * Math.max(0, distance - ref));
  return clamp(g, floor, 1);
}

/**
 * Stereo pan, -1 (left) to 1 (right), from the listener's right vector and the direction to the
 * source. Eased to 0 when the source is closer than ~0.6 m so it cannot swing hard as the camera
 * moves through it, and capped at `spread` so a source never sits fully in one ear.
 */
export function panFor(listener: Vec3, right: Vec3, src: Vec3, spread = 0.75): number {
  const dx = src[0] - listener[0];
  const dy = src[1] - listener[1];
  const dz = src[2] - listener[2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-4) return 0;
  const side = (dx * right[0] + dy * right[1] + dz * right[2]) / d;
  return clamp(side * spread * Math.min(1, d / 0.6), -1, 1);
}

export function spatialFor(listener: Vec3, right: Vec3, src: Vec3): { gain: number; pan: number } {
  const d = Math.hypot(src[0] - listener[0], src[1] - listener[1], src[2] - listener[2]);
  return { gain: distanceGain(d), pan: panFor(listener, right, src) };
}

// ---------------------------------------------------------------------------------------------
// public surface

export interface SoundState {
  /** The visitor has come in (entry click). */
  entered: boolean;
  /** The switch: the stored or chosen preference. */
  enabled: boolean;
  /** Audio is actually running right now (context running, tab visible). */
  running: boolean;
}

export interface Listener {
  position: Vec3;
  right: Vec3;
}

export interface RoomAudioOptions {
  events: RoomEvents;
  /** World position of a prop, or null when unknown. */
  locate(propId: string): Vec3 | null;
  listener(): Listener;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  /** The desk lamp is on (its hum follows it). Default: on. */
  lightOn?: () => boolean;
  /** Reduced motion: the clock's second hand rests, so it does not tick. */
  reducedMotion?: boolean;
  /** Where the recordings are served. Default /room/sfx/. */
  base?: string;
}

export type { CueName } from "../sound/recipes";

/** A one-shot cue played from a recording: which sound, how loud, and anything extra. */
interface CueSample {
  sound: SoundName;
  gain?: number;
  rate?: number;
  /** Play it again this many seconds later (two beeps). */
  again?: number;
  /** A small sound: heard only close to (falls off fast, to nothing across the room). */
  near?: boolean;
}

/** Cue names (props, books, the timer, the lamp) to recordings. Missing or not loaded: the recipe. */
const CUE_SAMPLES: Partial<Record<CueName, CueSample>> = {
  "lamp-on": { sound: "switch-on" },
  "lamp-off": { sound: "switch-off" },
  drawer: { sound: "drawer" },
  "book-slide": { sound: "book-slide" },
  "book-thud": { sound: "book-thud" },
  "book-page": { sound: "book-page" },
  bounce: { sound: "bounce" },
  "timer-arm": { sound: "button", gain: 0.55, rate: 1.08 },
  "timer-press": { sound: "button" },
  "timer-go": { sound: "beep" },
  "timer-result": { sound: "beep", rate: 0.94, again: 0.16 },
  "timer-toosoon": { sound: "button", rate: 0.82, gain: 0.8 },
  focus: { sound: "cloth" },
  close: { sound: "cloth", gain: 0.8, rate: 0.94 },
};

/** Opening a prop: what your hand does to it (otherwise only the soft body movement of 'focus'). */
const PROP_TOUCH: Partial<Record<string, CueSample>> = {
  mug: { sound: "mug" },
  phone: { sound: "phone" },
  laptop: { sound: "keys" },
  cv_clipboard: { sound: "clipboard" },
  envelope: { sound: "envelope" },
};

/** Persistent sources placed at props (S7). */
interface Emitter {
  propId: string;
  sound: SoundName | "crt";
  /** 0..1 on/off level, multiplied with distance. */
  level: number;
  rate?: number;
  nodes: { gain: GainNode; lp: BiquadFilterNode; pan: StereoPannerNode; send: GainNode } | null;
  src: AudioScheduledSourceNode[];
}

const MAX_VOICES = 28;
/** Seconds the clock scheduler looks ahead; it wakes every CLOCK_EVERY ms. */
const CLOCK_AHEAD = 0.6;
const CLOCK_EVERY = 200;
/** Reading (S9): ambience and outside drop by this much, quickly, and come back slowly. */
const READ_DUCK = 0.5;
const ROOM_TONE_FADE = 1.5;

type Voice = { src: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; end: number };

// ---------------------------------------------------------------------------------------------
// the engine

export class RoomAudio {
  private readonly events: RoomEvents;
  private readonly locate: RoomAudioOptions["locate"];
  private readonly listener: RoomAudioOptions["listener"];
  private readonly storage: Pick<Storage, "getItem" | "setItem"> | null;
  private readonly lightOn: () => boolean;
  private readonly reducedMotion: boolean;
  private readonly ac = new AbortController();
  readonly bank: SampleBank<SoundName>;
  /** Background music and the horror event's control surface over it (safe to call any time). */
  readonly music = new MusicPlayer();
  private irRequested = false;

  private entered = false;
  private enabled = true;
  private ctx: AudioContext | null = null;
  private graph: RoomGraph | null = null;
  private noise: AudioBuffer | null = null;
  private beds: {
    tone: AudioScheduledSourceNode[];
    wind: AudioScheduledSourceNode[];
    rain: { src: AudioBufferSourceNode; gain: GainNode } | null;
  } = { tone: [], wind: [], rain: null };
  private emitters: Emitter[] = [];
  private sources: AudioScheduledSourceNode[] = [];
  private voices = new Set<Voice>();
  private recipeVoices = 0;
  /** Tooling: what has played (recorded take names, recipe cue names). */
  readonly played: { samples: string[]; recipes: string[] } = { samples: [], recipes: [] };
  private timers = new Set<number>();
  private intervals: number[] = [];
  private focusedProp: string | null = null;
  private lastUpdate = 0;
  private suspendTimer = 0;
  private gestureArmed = false;
  private disposed = false;
  private offs: Array<() => void> = [];
  private readonly listeners = new Set<(s: SoundState) => void>();

  // state shared with the picture
  private lamp = true;
  private scare = false;
  private reading = false;
  private windowOverride: number | null = null;
  private windowOpen = 0;
  private weather: { rain: boolean; until: number } = { rain: false, until: 0 };
  /** Off '/' (a route away). */
  private away = false;
  /** Going out through the window: from its cover (the hand-off) until it comes back in. */
  private leaving = false;
  private city = new CityClock();
  private clockScheduled = 0;

  constructor(o: RoomAudioOptions) {
    this.events = o.events;
    this.locate = o.locate;
    this.listener = o.listener;
    this.lightOn = o.lightOn ?? (() => true);
    this.reducedMotion = !!o.reducedMotion;
    this.bank = new SampleBank<SoundName>(o.base ?? SFX_BASE, FILES, SOUNDS);
    let storage: RoomAudioOptions["storage"] = null;
    try {
      storage = o.storage === undefined ? window.localStorage : o.storage;
    } catch {
      storage = null;
    }
    this.storage = storage;
    let stored: boolean | null = null;
    try {
      stored = parseStored(this.storage?.getItem(SOUND_KEY));
    } catch {
      stored = null;
    }
    this.enabled = stored ?? true; // first visit: on, once the visitor has come in

    const { signal } = this.ac;
    document.addEventListener("visibilitychange", () => this.sync(), { signal });
    this.offs = [
      this.events.on("lightstate", ({ state, phase }) => {
        if (phase !== "start") return;
        this.cue(state === "on" ? "lamp-on" : "lamp-off", "lamp");
        this.setLamp(state === "on");
      }),
      this.events.on("frame", ({ frameId, propId }) => {
        this.setReading(frameId.startsWith("read:"));
        if (!propId || propId === this.focusedProp) return;
        this.focusedProp = propId;
        const touch = PROP_TOUCH[propId];
        if (touch && this.bank.has(touch.sound)) this.sample(touch, "props", this.locate(propId));
        else this.cue("focus", null);
      }),
      // 'close' covers stepping back to a zone as well as home ('home' alone missed it)
      this.events.on("close", () => {
        this.setReading(false);
        if (this.focusedProp === null) return;
        this.focusedProp = null;
        this.cue("close", null);
      }),
      this.events.on("home", () => {
        this.setReading(false);
        if (this.focusedProp === null) return;
        this.focusedProp = null;
        this.cue("close", null);
      }),
      this.events.on("cue", ({ name, propId, volume, delay }) => this.cue(name as CueName, propId, volume, delay)),
      this.events.on("scare", ({ active }) => {
        this.scare = active;
      }),
      this.events.on("step", (s) => this.step(s)),
      this.events.on("outside", (e) => {
        if ("kind" in e) this.cityEvent(e, true);
        else this.windowFlight(e.phase, e.seconds);
      }),
    ];
  }

  // --- state ---------------------------------------------------------------------------------
  get state(): SoundState {
    return { entered: this.entered, enabled: this.enabled, running: this.running };
  }

  get running(): boolean {
    return !!this.ctx && this.ctx.state === "running" && this.wanted();
  }

  /** Subscribe to state changes (the chrome's switch). Returns an unsubscribe function. */
  onChange(fn: (s: SoundState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn(this.state);
  }

  /** The visitor's entry click. The first moment an AudioContext may be created. */
  enter(): void {
    if (this.disposed || this.entered) return;
    this.entered = true;
    // the tapes by the deck (sound/music.ts): their list is read now, sound on or off
    this.music.enter();
    this.sync();
    this.emit();
  }

  /** The switch. Called from a click, so it is also a user gesture. */
  setEnabled(on: boolean): void {
    if (this.disposed) return;
    this.enabled = on;
    try {
      this.storage?.setItem(SOUND_KEY, encodeChoice(on));
    } catch {
      /* private mode or blocked storage: the choice just does not persist */
    }
    this.sync();
    this.emit();
  }

  /**
   * How open the window is acoustically, 0 (shut, the wind a muffled wash) .. 1 (face at the
   * glass). null: follow the camera's distance to the window (the default).
   */
  setWindowOpenness(k: number | null): void {
    this.windowOverride = k === null ? null : clamp(k, 0, 1);
    this.lastUpdate = 0;
    this.update();
  }

  /** Weather for the outside bed: rain for `seconds` (default: until set clear). */
  setWeather(w: "clear" | "rain", seconds = Infinity): void {
    const now = this.ctx?.currentTime ?? 0;
    this.weather = { rain: w === "rain", until: w === "rain" ? now + seconds : 0 };
    this.applyWeather();
  }

  /**
   * The room is (not) on screen: false on a route away from '/' (nav links, the back button), true
   * on coming back. Away, every bus fades out over LEAVE_FADE, then the context suspends and every
   * timer and scheduled voice stops; back, the same beds carry on (they are never started twice).
   */
  setInRoom(on: boolean): void {
    if (this.away === !on) return;
    this.away = !on;
    this.sync();
  }

  /** Timers still scheduled (tooling and tests: 0 once the visitor has left the room). */
  get scheduled(): number {
    return this.intervals.length + this.timers.size + this.voices.size;
  }

  private wanted(): boolean {
    return shouldRun({
      entered: this.entered,
      enabled: this.enabled,
      hidden: document.hidden,
      away: this.away || this.leaving,
    });
  }

  private startTimers(): void {
    if (!AMBIENCE_ENABLED || this.intervals.length) return;
    this.clockScheduled = Math.floor(Date.now() / 1000);
    this.intervals.push(
      window.setInterval(() => this.clockTick(), CLOCK_EVERY),
      window.setInterval(() => this.cityTick(), 500),
    );
  }

  private stopTimers(): void {
    for (const id of this.intervals) window.clearInterval(id);
    this.intervals = [];
  }

  /** Stop every one-shot and tick already scheduled (they would play on resume). */
  private stopVoices(): void {
    for (const v of [...this.voices]) {
      try {
        v.src.stop();
      } catch {
        /* not started or stopped */
      }
    }
    this.voices.clear();
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    this.recipeVoices = 0;
  }

  // --- context lifecycle ---------------------------------------------------------------------
  /** Bring the context in line with shouldRun(): create lazily, ramp, suspend. */
  private sync(): void {
    if (this.disposed) return;
    const want = this.wanted();
    if (want) {
      window.clearTimeout(this.suspendTimer);
      const c = this.ensure();
      if (!c || !this.graph) return;
      this.startTimers();
      this.music.setActive(true);
      void c.resume().then(
        () => {
          if (this.disposed || !this.graph || !this.wanted()) return;
          glide(this.graph.master.gain, MASTER_LEVEL, c.currentTime, 0.12);
          this.emit();
        },
        () => this.armGesture(),
      );
      // Autoplay policy can leave it suspended even after the entry click (e.g. an Enter key from a
      // non-activating source): retry on the next real gesture.
      window.setTimeout(() => {
        if (this.ctx && this.ctx.state !== "running" && this.enabled && this.entered && !document.hidden)
          this.armGesture();
      }, 400);
    } else if (this.ctx && this.graph) {
      const c = this.ctx;
      // leaving the room: a slow fade (the window's hand-off, a link); the switch or a hidden tab: quick
      const leave = this.away || this.leaving;
      const fade = leave ? LEAVE_FADE : 0.12;
      this.stopTimers();
      this.music.setActive(false, fade);
      glide(this.graph.master.gain, 0, c.currentTime, fade / 4);
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = window.setTimeout(
        () => {
          if (this.disposed || !this.ctx || this.wanted()) return;
          this.stopVoices();
          void this.ctx.suspend();
        },
        fade * 1000 + 100,
      );
    }
  }

  private armGesture(): void {
    if (this.gestureArmed || this.disposed) return;
    this.gestureArmed = true;
    const retry = () => {
      this.gestureArmed = false;
      window.removeEventListener("pointerdown", retry, true);
      window.removeEventListener("keydown", retry, true);
      this.sync();
    };
    window.addEventListener("pointerdown", retry, { capture: true, once: true, signal: this.ac.signal });
    window.addEventListener("keydown", retry, { capture: true, once: true, signal: this.ac.signal });
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    // iOS: play through the silent switch, like a media app (Safari 16.4+), before the context exists
    try {
      const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "playback";
    } catch {
      /* not supported */
    }
    let c: AudioContext;
    try {
      c = new Ctor({ latencyHint: "playback" });
    } catch {
      return null;
    }
    this.ctx = c;
    this.graph = buildGraph(c, c.destination, null);
    this.noise = makeNoise(c, 5);
    this.lamp = this.lightOn();
    c.addEventListener("statechange", () => {
      // iOS 'interrupted' (a call, Siri) or any other stop while we want sound: resume on the next tap
      if (c.state !== "running" && c.state !== "closed" && this.wanted()) this.armGesture();
      this.emit();
    });
    this.music.attach(c, this.graph.music);
    if (AMBIENCE_ENABLED) {
      this.startEmitters(c);
      void this.loadAll(c);
    }
    return c;
  }

  /** Small and needed-first files first; the outside events after; rain only when it rains. */
  private async loadAll(c: AudioContext): Promise<void> {
    const signal = this.ac.signal;
    const ir = this.loadReverb(c);
    await this.bank.load(c, "first", signal);
    if (this.disposed) return;
    this.startBeds(c);
    await Promise.all([ir, this.bank.load(c, "second", signal)]);
    if (this.disposed) return;
    this.startBeds(c);
    this.startEmitters(c);
    await this.bank.load(c, "outside", signal);
    if (this.weather.rain) this.applyWeather();
  }

  /** The reverb's impulse response (once). With the ambience off it is fetched only when the TV tape asks for the bus. */
  private loadReverb(c: AudioContext): Promise<void> {
    if (this.irRequested) return Promise.resolve();
    this.irRequested = true;
    return fetch(this.bank.base + IR_FILE, { signal: this.ac.signal })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((d) => c.decodeAudioData(d))
      .then((b) => {
        if (this.graph && !this.disposed) this.graph.convolver.buffer = b;
      })
      .catch(() => undefined);
  }

  // --- beds ----------------------------------------------------------------------------------
  /** A looping recording into `out`, from a random point, faded in. */
  private loopFrom(
    c: AudioContext,
    name: SoundName,
    out: AudioNode,
    fade: number,
    rate = 1,
    offsetFrac = Math.random(),
  ): AudioBufferSourceNode | null {
    const def = SOUNDS[name];
    const buf = this.bank.buffer(def.file);
    if (!buf) return null;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const lp = def.loop ?? { start: 0, end: buf.duration };
    s.loopStart = lp.start;
    s.loopEnd = lp.end;
    s.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(def.gain, c.currentTime, fade / 3);
    s.connect(g);
    g.connect(out);
    s.start(c.currentTime + 0.02, lp.start + offsetFrac * (lp.end - lp.start));
    this.sources.push(s);
    return s;
  }

  private startBeds(c: AudioContext): void {
    const g = this.graph;
    if (!g) return;
    if (!this.beds.tone.length) {
      const s = this.loopFrom(c, "room-tone", g.bus.ambience, ROOM_TONE_FADE);
      if (s) this.beds.tone.push(s);
    }
    if (!this.beds.wind.length && this.bank.has("wind")) {
      // one mono recording twice, half a loop apart and spread left/right: a wide, decorrelated wash
      const f = Math.random();
      for (const [pan, off] of [
        [-0.55, 0],
        [0.55, 0.5],
      ] as const) {
        const p = c.createStereoPanner();
        p.pan.value = pan;
        p.connect(g.bus.outside);
        const s = this.loopFrom(c, "wind", p, 3, 1, (f + off) % 1);
        if (s) this.beds.wind.push(s);
      }
    }
  }

  private applyWeather(): void {
    const c = this.ctx;
    const g = this.graph;
    if (!AMBIENCE_ENABLED || !c || !g) return;
    const want = this.weather.rain && c.currentTime < this.weather.until;
    if (want && !this.beds.rain) {
      if (!this.bank.has("rain")) {
        void this.bank.load(c, "rain", this.ac.signal).then(() => this.applyWeather());
        return;
      }
      const gain = c.createGain();
      gain.gain.value = 0;
      gain.connect(g.bus.outside);
      const src = this.loopFrom(c, "rain", gain, 0.01);
      if (!src) return;
      gain.gain.setTargetAtTime(1, c.currentTime, 4 / 3);
      this.beds.rain = { src, gain };
    } else if (!want && this.beds.rain) {
      const r = this.beds.rain;
      this.beds.rain = null;
      r.gain.gain.setTargetAtTime(0, c.currentTime, 5 / 3);
      try {
        r.src.stop(c.currentTime + 8);
      } catch {
        /* stopped */
      }
    }
  }

  // --- emitters (lamp hum, fans, the CRT) ------------------------------------------------------
  private startEmitters(c: AudioContext): void {
    const g = this.graph;
    if (!g) return;
    if (!this.emitters.length) {
      this.emitters = [
        { propId: "lamp", sound: "hum", level: this.lamp ? 1 : 0, nodes: null, src: [] },
        { propId: "laptop", sound: "fan", level: 1, nodes: null, src: [] },
        { propId: "monitor", sound: "fan", level: 0.6, rate: 1.12, nodes: null, src: [] },
        { propId: "tv", sound: "crt", level: 1, nodes: null, src: [] },
      ];
    }
    for (const e of this.emitters) {
      if (e.src.length) continue;
      if (e.sound !== "crt" && !this.bank.has(e.sound)) continue;
      const gain = c.createGain();
      gain.gain.value = 0;
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 12000;
      const pan = c.createStereoPanner();
      const send = c.createGain();
      send.gain.value = 0.1;
      gain.connect(lp);
      lp.connect(pan);
      pan.connect(g.bus.ambience);
      pan.connect(send);
      send.connect(g.reverb);
      e.nodes = { gain, lp, pan, send };
      if (e.sound === "crt") {
        // an old set on: its 15.7 kHz line whine (few adults hear it, but the air changes) and mains buzz
        for (const [f, a] of [
          [15734, 0.0015],
          [60, 0.002],
          [120, 0.0013],
          [180, 0.0007],
        ] as const) {
          const o = c.createOscillator();
          o.frequency.value = f;
          const og = c.createGain();
          og.gain.value = a;
          o.connect(og);
          og.connect(gain);
          o.start();
          e.src.push(o);
          this.sources.push(o);
        }
      } else {
        const s = this.loopFrom(c, e.sound, gain, 0.01, e.rate ?? 1);
        if (s) e.src.push(s);
      }
    }
    this.lastUpdate = 0;
    this.update();
  }

  private setLamp(on: boolean): void {
    this.lamp = on;
    const c = this.ctx;
    const e = this.emitters.find((x) => x.propId === "lamp");
    if (!e) return;
    e.level = on ? 1 : 0;
    // the filament warms up slowly and dies at once
    if (c && e.nodes)
      glide(e.nodes.gain.gain, on ? this.emitterGain(e) : 0, c.currentTime + (on ? 0.08 : 0.02), on ? 0.25 : 0.03);
  }

  private emitterGain(e: Emitter): number {
    const at = this.locate(e.propId);
    if (!at) return 0;
    const L = this.listener();
    const d = Math.hypot(at[0] - L.position[0], at[1] - L.position[1], at[2] - L.position[2]);
    return e.level * nearGain(d);
  }

  /** Per frame (cheap: self-throttled to ~8 Hz). Places emitters and opens the window. */
  update(): void {
    const c = this.ctx;
    const g = this.graph;
    if (!AMBIENCE_ENABLED || !c || !g || !this.running) return;
    const now = performance.now();
    if (now - this.lastUpdate < 120) return;
    this.lastUpdate = now;
    const L = this.listener();
    const t = c.currentTime;
    for (const e of this.emitters) {
      if (!e.nodes) continue;
      const at = this.locate(e.propId);
      if (!at) {
        glide(e.nodes.gain.gain, 0, t, 0.1);
        continue;
      }
      const d = Math.hypot(at[0] - L.position[0], at[1] - L.position[1], at[2] - L.position[2]);
      // hum and whine are tiny: they fall off faster than one-shots and vanish across the room
      const k = e.level * nearGain(d);
      glide(e.nodes.gain.gain, k, t, 0.12);
      glide(e.nodes.pan.pan, panFor(L.position, L.right, at), t, 0.12);
      glide(e.nodes.lp.frequency, airCutoff(d), t, 0.12);
      glide(e.nodes.send.gain, reverbSend(k), t, 0.2);
    }
    // the window: from the distance to the glass, unless something holds it
    let open = this.windowOverride;
    if (open === null) {
      const w = this.locate("window");
      open = w ? windowOpenness(Math.hypot(w[0] - L.position[0], w[2] - L.position[2])) : 0;
    }
    if (Math.abs(open - this.windowOpen) > 0.005 || now - this.lastWindowAt > 2000) {
      this.windowOpen = open;
      this.lastWindowAt = now;
      const f = windowFilter(open);
      glide(g.window.lowpass.frequency, f.cutoff * (this.reading ? 0.75 : 1), t, 0.25);
      glide(g.window.gain.gain, f.gain, t, 0.25);
    }
  }
  private lastWindowAt = 0;

  private windowFlight(phase: "start" | "cover" | "arrived" | "return" | "inside", seconds: number): void {
    if (!AMBIENCE_ENABLED && phase === "start") return;
    if (phase === "start") {
      this.sample({ sound: "latch" }, "props", this.locate("window"), seconds * 0.35);
      this.setWindowOpenness(1);
    } else if (phase === "cover") {
      // the portfolio takes over: the room goes quiet with the hand-off
      this.leaving = true;
      this.sync();
    } else if (phase === "return" || phase === "inside") {
      if (phase === "inside") this.setWindowOpenness(null);
      if (this.leaving) {
        this.leaving = false;
        this.sync();
      }
    }
  }

  private setReading(on: boolean): void {
    if (on === this.reading) return;
    this.reading = on;
    const c = this.ctx;
    const g = this.graph;
    if (!c || !g) return;
    // attention narrows: the room and the city step back quickly, and return slowly
    for (const d of g.readDuck) glide(d.gain, on ? READ_DUCK : 1, c.currentTime, on ? 0.08 / 3 : 0.6 / 3);
    this.lastWindowAt = 0;
    this.lastUpdate = 0;
    this.update();
  }

  // --- the clock (S6) ------------------------------------------------------------------------
  /**
   * Ticks are scheduled ahead on the audio clock, each on the wall-clock second the second hand
   * steps (props/clock: Date.now() seconds). One that would already be late is skipped, not played late.
   */
  private clockTick(): void {
    const c = this.ctx;
    if (!c || !this.running || this.scare || this.reducedMotion || !this.bank.has("tick")) return;
    const at = this.locate("clock");
    if (!at) return;
    const ts = typeof c.getOutputTimestamp === "function" ? c.getOutputTimestamp() : null;
    const perfNow = performance.now();
    const ctxAtPerf =
      ts?.contextTime !== undefined && ts.performanceTime
        ? ts.contextTime + (perfNow - ts.performanceTime) / 1000
        : c.currentTime;
    const wall = Date.now();
    for (let k = 0; k < 2; k++) {
      const n = nextSecond(wall + k * 1000);
      if (n.second <= this.clockScheduled) continue;
      const when = ctxAtPerf + (n.at + k * 1000) / 1000;
      if (when - c.currentTime > CLOCK_AHEAD) break;
      this.clockScheduled = n.second;
      if (when < c.currentTime + 0.005) continue; // late: skip
      this.sample({ sound: "tick", near: true }, "props", at, 0, when);
    }
  }

  // --- outside (S3): rare soft gusts ---------------------------------------------------------
  private cityTick(): void {
    const c = this.ctx;
    if (!c || !this.running) return;
    if (this.weather.rain && c.currentTime >= this.weather.until) {
      this.weather.rain = false;
      this.applyWeather();
    }
    const e = this.city.tick(c.currentTime);
    if (e) this.cityEvent(e, false);
  }

  private cityEvent(e: CityEvent, fromWindow: boolean): void {
    const c = this.ctx;
    const g = this.graph;
    if (!AMBIENCE_ENABLED) return;
    if (fromWindow && c && !this.city.heard(c.currentTime, e.kind)) return;
    if (e.kind === "rain") {
      this.setWeather("rain", e.duration ?? 180);
      return;
    }
    // only the wind's own gusts are heard out there now (the window shows sky, not a city)
    if (e.kind !== "gust" || !c || !g || !this.running) return;
    const p = this.bank.pick("gust");
    if (!p) return;
    if (this.played.samples.length < 400) this.played.samples.push("gust");
    // far and soft: nothing out there should startle
    const far = clamp(Math.max(e.distance, 0.6), 0, 1);
    this.play(p, "outside", {
      gain: (1 - 0.55 * far) * p.jitter.gain,
      pan: clamp(e.pan, -1, 1) * 0.8,
      lowpass: 9000 * Math.pow(0.35, far),
      send: 0.04,
    });
  }

  // --- footsteps (S5) ------------------------------------------------------------------------
  private step(s: StepEvent): void {
    const c = this.ctx;
    if (!AMBIENCE_ENABLED || !c || !this.running) return;
    const name: SoundName = s.surface === "rug" ? "step-rug" : "step-wood";
    if (!this.bank.has(name)) return;
    // slower walking lands softer; the stopping step softer still
    const k = (s.last ? 0.6 : 1) * clamp(0.65 + 0.35 * (s.speed / 1.5), 0.6, 1.05);
    this.sample({ sound: name, gain: k }, "props", null, 0, undefined, s.foot ? 0.07 : -0.07, 0.05);
    if (s.creak) this.sample({ sound: "creak", gain: 0.7 }, "props", null, 0.04, undefined, s.foot ? 0.1 : -0.1, 0.08);
  }

  // --- the TV tape (lib/room/horror) --------------------------------------------------------
  /**
   * The tape plays real recordings (lib/room/horror/sound.ts): it gets the context, its own bus
   * into the master (so the sound switch still governs it) and a duck on the room's ambience and
   * the city. Null while sound is not running: the tape then plays silent.
   */
  horror(): {
    ctx: AudioContext;
    out: AudioNode;
    duck(level: number, seconds: number): void;
    music: MusicControl;
  } | null {
    const c = this.ctx;
    const g = this.graph;
    if (!c || !g || !this.running) return null;
    void this.loadReverb(c);
    return {
      ctx: c,
      out: g.bus.horror,
      /** The background music's control surface (duck, setRate, setLowpass, reset). */
      music: this.music,
      duck(level, seconds) {
        for (const d of g.tapeDuck) glide(d.gain, clamp(level, 0, 1), c.currentTime, Math.max(0.005, seconds / 3));
      },
    };
  }

  // --- one-shots -----------------------------------------------------------------------------
  private cue(name: CueName, propId: string | null, volume = 1, delay = 0): void {
    const c = this.ctx;
    if (!c || !this.graph || !this.running) return;
    // everyday cues are off; only the TV tape's own synthesized cues (scare-*) still sound
    if (!AMBIENCE_ENABLED && !name.startsWith("scare-")) return;
    const at = propId ? this.locate(propId) : null;
    // the TV's power button as the tape starts (engine/scare.ts asks for 'focus' at the TV)
    const mapped: CueSample | undefined = name === "focus" && propId === "tv" ? { sound: "tv-on" } : CUE_SAMPLES[name];
    if (mapped && this.bank.has(mapped.sound)) {
      const v = clamp(volume, 0, 1.5) * (mapped.gain ?? 1);
      // the body's own movement is not out in the room
      const bus: BusName = "props";
      this.sample({ ...mapped, gain: v }, bus, mapped.sound === "cloth" ? null : at, delay);
      if (mapped.again) this.sample({ ...mapped, gain: v }, bus, at, delay + mapped.again);
      return;
    }
    this.recipe(name, at, volume, delay);
  }

  /** Play a recorded sound: at a place in the room (`at`), or in the head (`at` null, with `pan`). */
  private sample(
    s: CueSample,
    bus: BusName,
    at: Vec3 | null,
    delay = 0,
    when?: number,
    pan = 0,
    send?: number,
  ): Voice | null {
    if (!AMBIENCE_ENABLED) return null;
    const p = this.bank.pick(s.sound);
    if (!p) return null;
    if (this.played.samples.length < 400) this.played.samples.push(s.sound);
    let gain = (s.gain ?? 1) * p.jitter.gain;
    let lowpass: number | undefined;
    let wet = send ?? 0.1;
    if (at) {
      const L = this.listener();
      const d = Math.hypot(at[0] - L.position[0], at[1] - L.position[1], at[2] - L.position[2]);
      const g = s.near ? nearGain(d) : distanceGain(d);
      gain *= g;
      pan = panFor(L.position, L.right, at);
      lowpass = airCutoff(d);
      wet = send ?? reverbSend(g);
    }
    return this.play(p, bus, { gain, pan, lowpass, send: wet, delay, when, rate: s.rate });
  }

  private play(
    p: Picked,
    bus: BusName,
    o: {
      gain: number;
      pan: number;
      lowpass?: number;
      send: number;
      delay?: number;
      when?: number;
      rate?: number;
      offset?: number;
    },
  ): Voice | null {
    const c = this.ctx;
    const g = this.graph;
    if (!c || !g || this.voices.size >= MAX_VOICES) return null;
    const src = c.createBufferSource();
    src.buffer = p.buffer;
    const rate = p.jitter.rate * (o.rate ?? 1);
    src.playbackRate.value = rate;
    const gain = c.createGain();
    gain.gain.value = p.def.gain * o.gain;
    const pan = c.createStereoPanner();
    pan.pan.value = clamp(o.pan, -1, 1);
    let head: AudioNode = gain;
    src.connect(gain);
    if (o.lowpass && o.lowpass < 17000) {
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = o.lowpass;
      lp.Q.value = 0.5;
      gain.connect(lp);
      head = lp;
    }
    head.connect(pan);
    pan.connect(g.bus[bus]);
    let send: GainNode | null = null;
    if (o.send > 0) {
      send = c.createGain();
      send.gain.value = o.send;
      pan.connect(send);
      send.connect(g.reverb);
    }
    const t = o.when ?? c.currentTime + 0.01 + Math.max(0, o.delay ?? 0);
    const offset = Math.max(0, o.offset ?? 0);
    const dur = Math.max(0.01, p.dur - offset);
    src.start(t, p.start + offset, dur);
    const voice: Voice = { src, gain, pan, end: t + dur / rate };
    this.voices.add(voice);
    src.onended = () => {
      this.voices.delete(voice);
      try {
        pan.disconnect();
        send?.disconnect();
      } catch {
        /* gone */
      }
    };
    return voice;
  }

  /** The synthesized stand-in (S1: while loading, if a file failed, and the TV event's own). */
  private recipe(name: CueName, at: Vec3 | null, volume: number, delay: number): void {
    const recipe = RECIPES[name];
    const c = this.ctx;
    const g = this.graph;
    if (!recipe || !c || !g || !this.noise || this.recipeVoices >= 10) return;
    if (this.played.recipes.length < 400) this.played.recipes.push(name);
    const L = this.listener();
    const sp = at ? spatialFor(L.position, L.right, at) : { gain: 1, pan: 0 };
    const gain = c.createGain();
    gain.gain.value = clamp(volume, 0, 1.5) * sp.gain;
    const pan = c.createStereoPanner();
    pan.pan.value = sp.pan;
    gain.connect(pan);
    pan.connect(name.startsWith("scare-") ? g.bus.horror : g.bus.props);
    const send = c.createGain();
    send.gain.value = 0.08;
    pan.connect(send);
    send.connect(g.reverb);
    const t = c.currentTime + 0.01 + Math.max(0, delay);
    let len = 0.5;
    try {
      len = recipe(c, gain, t, this.noise);
    } catch (err) {
      console.error("[room] audio cue failed", name, err);
    }
    this.recipeVoices += 1;
    const id = window.setTimeout(
      () => {
        this.timers.delete(id);
        this.recipeVoices -= 1;
        try {
          pan.disconnect();
          send.disconnect();
        } catch {
          /* already gone */
        }
      },
      (len + Math.max(0, delay) + 0.6) * 1000,
    );
    this.timers.add(id);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ac.abort();
    for (const off of this.offs) off();
    this.offs = [];
    window.clearTimeout(this.suspendTimer);
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    for (const id of this.intervals) window.clearInterval(id);
    this.intervals = [];
    for (const s of [...this.sources, ...[...this.voices].map((v) => v.src)]) {
      try {
        s.stop();
      } catch {
        /* never started or already stopped */
      }
    }
    this.sources = [];
    this.voices.clear();
    this.emitters = [];
    this.music.dispose();
    this.listeners.clear();
    const c = this.ctx;
    this.ctx = null;
    this.graph = null;
    if (c && c.state !== "closed") void c.close().catch(() => undefined);
  }
}
