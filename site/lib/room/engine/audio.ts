import type { RoomEvents } from './events';

/**
 * Room sound: everything is synthesized at runtime with Web Audio (no files, no licences), except the
 * TV tape's recordings (lib/room/horror, fetched only when it is armed; licences in plan/LICENSES.md).
 *
 * Rules (plan 3.3, 4.5):
 *  - Nothing is created before the visitor's entry click: no AudioContext, no listeners that make one.
 *  - A visible switch (chrome) and a stored choice (`bp.sound`); first visit is on after the entry click.
 *  - Quiet, warm, physical. No melody, nothing game-like.
 *  - Sounds hang off the room's event bus: `lightstate`, `frame`, `home`, and `cue`
 *    (a prop module says `ctx.audio.play(name)`, the engine turns that into a `cue`).
 *
 * The pure maths and the run/stop rule at the top have no DOM or three.js in them and are unit tested
 * (scripts/room/audio.test.mjs).
 */

// ---------------------------------------------------------------------------------------------
// pure logic

export const SOUND_KEY = 'bp.sound';
/** Master level once running. Modest: the room is a quiet place. */
export const MASTER_LEVEL = 0.5;

export type Vec3 = readonly [number, number, number];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Stored choice: true (on), false (off), null (no choice yet, or unreadable). */
export function parseStored(v: string | null | undefined): boolean | null {
  if (v === '1') return true;
  if (v === '0') return false;
  return null;
}

export function encodeChoice(on: boolean): string {
  return on ? '1' : '0';
}

/** Sound runs only when the visitor has come in, wants it, and the tab is visible. */
export function shouldRun(s: { entered: boolean; enabled: boolean; hidden: boolean }): boolean {
  return s.entered && s.enabled && !s.hidden;
}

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
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export type CueName =
  | 'lamp-on'
  | 'lamp-off'
  | 'focus'
  | 'close'
  | 'timer-arm'
  | 'timer-go'
  | 'timer-press'
  | 'timer-result'
  | 'timer-toosoon'
  | 'bounce'
  | 'drawer'
  | 'book-slide'
  | 'book-thud'
  | 'book-page'
  | 'scare-sting'
  | 'scare-drone'
  | 'scare-static';

type Ctx = AudioContext;
/** One synthesized sound: schedule it at `t` into `out`, return its length in seconds. */
type Recipe = (c: Ctx, out: AudioNode, t: number, noise: AudioBuffer) => number;

// ---------------------------------------------------------------------------------------------
// building blocks

/** Quick attack, exponential decay. */
function env(p: AudioParam, t: number, peak: number, attack: number, decay: number): void {
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function noiseSrc(c: Ctx, buf: AudioBuffer, t: number, len: number): AudioBufferSourceNode {
  const s = c.createBufferSource();
  s.buffer = buf;
  // random start so two clicks in a row are not identical
  s.start(t, Math.random() * Math.max(0.1, buf.duration - len - 0.05), len + 0.02);
  return s;
}

function filt(c: Ctx, type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
  const b = c.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
}

function chain(...nodes: AudioNode[]): void {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i]!.connect(nodes[i + 1]!);
}

/** Short noise burst through a filter: a click, a tap, a scuff. */
function burst(c: Ctx, out: AudioNode, buf: AudioBuffer, t: number, o: { type: BiquadFilterType; f: number; q?: number; len: number; peak: number; f2?: number }): void {
  const s = noiseSrc(c, buf, t, o.len + 0.05);
  const f = filt(c, o.type, o.f, o.q ?? 0.8);
  if (o.f2) {
    f.frequency.setValueAtTime(o.f, t);
    f.frequency.exponentialRampToValueAtTime(o.f2, t + o.len);
  }
  const g = c.createGain();
  env(g.gain, t, o.peak, 0.002, o.len);
  chain(s, f, g, out);
}

/** A short pitched thump: sine gliding down. */
function thump(c: Ctx, out: AudioNode, t: number, o: { f0: number; f1: number; len: number; peak: number; type?: OscillatorType }): void {
  const osc = c.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f0, t);
  osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.len);
  const g = c.createGain();
  env(g.gain, t, o.peak, 0.002, o.len);
  chain(osc, g, out);
  osc.start(t);
  osc.stop(t + o.len + 0.05);
}

// ---------------------------------------------------------------------------------------------
// recipes (all levels are peak amplitude before the master gain)

const RECIPES: Record<CueName, Recipe> = {
  // A small rocker switch: a bright click, then the body of the lamp answers with a low knock.
  // On is a little higher and tighter; off is lower and a touch longer, with a softer second click.
  'lamp-on'(c, out, t, noise) {
    burst(c, out, noise, t, { type: 'bandpass', f: 2800, q: 1.2, len: 0.012, peak: 0.34 });
    burst(c, out, noise, t + 0.034, { type: 'bandpass', f: 2200, q: 1.2, len: 0.01, peak: 0.16 });
    thump(c, out, t, { f0: 190, f1: 120, len: 0.05, peak: 0.28 });
    return 0.15;
  },
  'lamp-off'(c, out, t, noise) {
    burst(c, out, noise, t, { type: 'bandpass', f: 1800, q: 1.1, len: 0.014, peak: 0.34 });
    burst(c, out, noise, t + 0.042, { type: 'bandpass', f: 1400, q: 1.1, len: 0.01, peak: 0.12 });
    thump(c, out, t, { f0: 140, f1: 85, len: 0.07, peak: 0.3 });
    return 0.18;
  },
  // Fingertip on wood: a soft lowpassed tap and a quiet low body. Barely there.
  focus(c, out, t, noise) {
    burst(c, out, noise, t, { type: 'lowpass', f: 1000, q: 0.5, len: 0.035, peak: 0.16 });
    thump(c, out, t, { f0: 210, f1: 150, len: 0.07, peak: 0.1 });
    return 0.14;
  },
  // A page set down: air moving, a slow filtered whisper that closes downward. No pitch.
  close(c, out, t, noise) {
    const s = noiseSrc(c, noise, t, 0.3);
    const f = filt(c, 'bandpass', 2000, 0.6);
    f.frequency.setValueAtTime(2000, t);
    f.frequency.exponentialRampToValueAtTime(650, t + 0.2);
    const g = c.createGain();
    env(g.gain, t, 0.13, 0.05, 0.16);
    chain(s, f, g, out);
    return 0.3;
  },
  // Relay-style tick on a quiet bench: tight bandpass click, no tone.
  'timer-arm'(c, out, t, noise) {
    burst(c, out, noise, t, { type: 'bandpass', f: 3200, q: 6, len: 0.008, peak: 0.3 });
    thump(c, out, t, { f0: 900, f1: 600, len: 0.012, peak: 0.05 });
    return 0.1;
  },
  // The LED lighting: a soft sine blip, 740 Hz with a quiet octave, 90 ms. Rounded, not a game beep.
  'timer-go'(c, out, t) {
    const lp = filt(c, 'lowpass', 2400, 0.5);
    lp.connect(out);
    for (const [f, a] of [[740, 0.2], [1480, 0.035]] as const) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = c.createGain();
      env(g.gain, t, a, 0.006, 0.09);
      chain(o, g, lp);
      o.start(t);
      o.stop(t + 0.15);
    }
    return 0.18;
  },
  // A tactile button: click on top, short body underneath.
  'timer-press'(c, out, t, noise) {
    burst(c, out, noise, t, { type: 'highpass', f: 1800, q: 0.7, len: 0.012, peak: 0.3 });
    thump(c, out, t, { f0: 150, f1: 70, len: 0.05, peak: 0.34 });
    return 0.12;
  },
  // A small bell: fundamental 660 Hz with partials at x2.0 and x2.76 (a struck-metal ratio), 1.1 s decay.
  'timer-result'(c, out, t) {
    const lp = filt(c, 'lowpass', 3500, 0.5);
    lp.connect(out);
    for (const [ratio, a, d] of [[1, 0.16, 1.1], [2, 0.05, 0.6], [2.76, 0.03, 0.35]] as const) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = 660 * ratio;
      const g = c.createGain();
      env(g.gain, t, a, 0.004, d);
      chain(o, g, lp);
      o.start(t);
      o.stop(t + d + 0.1);
    }
    return 1.2;
  },
  // Too early: a dull low thud, no pitch to speak of.
  'timer-toosoon'(c, out, t, noise) {
    thump(c, out, t, { f0: 120, f1: 60, len: 0.14, peak: 0.3, type: 'triangle' });
    burst(c, out, noise, t, { type: 'lowpass', f: 500, q: 0.5, len: 0.06, peak: 0.1 });
    return 0.25;
  },
  // A rubber ball on boards: low body 110 -> 52 Hz plus a muffled slap.
  bounce(c, out, t, noise) {
    thump(c, out, t, { f0: 110, f1: 52, len: 0.16, peak: 0.45 });
    burst(c, out, noise, t, { type: 'lowpass', f: 700, q: 0.6, len: 0.03, peak: 0.12 });
    return 0.3;
  },
  // A locked drawer tugged: three wooden knocks falling away, matching its 8 Hz shudder
  // (knock times and levels follow the drawer's own exp(-8 t) motion).
  drawer(c, out, t, noise) {
    const knocks: ReadonlyArray<[number, number]> = [
      [0.0, 0.3],
      [0.125, 0.18],
      [0.25, 0.1],
    ];
    for (const [dt, a] of knocks) {
      burst(c, out, noise, t + dt, { type: 'lowpass', f: 800, q: 0.7, len: 0.03, peak: a * 0.6 });
      thump(c, out, t + dt, { f0: 150, f1: 95, len: 0.05, peak: a });
    }
    return 0.45;
  },
  // A book drawn out of a tight row: cloth on cloth, a short rising scuff.
  'book-slide'(c, out, t, noise) {
    burst(c, out, noise, t, { type: 'bandpass', f: 900, f2: 2200, q: 0.8, len: 0.16, peak: 0.16 });
    return 0.25;
  },
  // A hardback landing flat on a wooden desk: a low body, a slap on top, and a quieter second
  // contact for the bounce (book-path.ts: lands at 0.66, settles at 0.9 of 0.9 s).
  'book-thud'(c, out, t, noise) {
    thump(c, out, t, { f0: 130, f1: 58, len: 0.12, peak: 0.5 });
    burst(c, out, noise, t, { type: 'lowpass', f: 1400, q: 0.6, len: 0.035, peak: 0.26 });
    thump(c, out, t + 0.2, { f0: 110, f1: 60, len: 0.07, peak: 0.16 });
    burst(c, out, noise, t + 0.2, { type: 'lowpass', f: 900, q: 0.6, len: 0.025, peak: 0.08 });
    return 0.4;
  },
  // A cover and a page turning over: papery air, two soft brushes.
  'book-page'(c, out, t, noise) {
    burst(c, out, noise, t, { type: 'bandpass', f: 2600, f2: 1100, q: 0.7, len: 0.22, peak: 0.12 });
    burst(c, out, noise, t + 0.26, { type: 'highpass', f: 2400, q: 0.5, len: 0.05, peak: 0.07 });
    return 0.45;
  },
  // The TV event's first second: three saws a little out of tune sliding down a minor second,
  // lowpassed so it is a groan and not a shriek.
  'scare-sting'(c, out, t) {
    const lp = filt(c, 'lowpass', 1500, 0.7);
    lp.frequency.setValueAtTime(1500, t);
    lp.frequency.exponentialRampToValueAtTime(320, t + 1.3);
    lp.connect(out);
    for (const [f, detune] of [[196, -19], [207.65, 13], [98, 7]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.92, t + 1.3);
      o.detune.value = detune;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      chain(o, g, lp);
      o.start(t);
      o.stop(t + 1.5);
    }
    return 1.5;
  },
  // The room's low drone while the event runs: two sines a few hertz apart (a slow beat) and a
  // little rumble. One swell of 4.2 s; scare.ts starts the next before this one has gone.
  'scare-drone'(c, out, t, noise) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 1.2);
    g.gain.setValueAtTime(0.2, t + 2.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.2);
    g.connect(out);
    for (const f of [46, 48.5, 92.7]) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const og = c.createGain();
      og.gain.value = f > 60 ? 0.25 : 1;
      chain(o, og, g);
      o.start(t);
      o.stop(t + 4.3);
    }
    const s = noiseSrc(c, noise, t, 4.2);
    const ng = c.createGain();
    ng.gain.value = 0.18;
    chain(s, filt(c, 'lowpass', 120, 0.5), ng, g);
    return 4.3;
  },
  // Dead-channel static: a burst of bright noise that thins out.
  'scare-static'(c, out, t, noise) {
    const s = noiseSrc(c, noise, t, 0.9);
    const f = filt(c, 'highpass', 1800, 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    chain(s, f, g, out);
    return 1;
  },
};

/** Pink-ish noise (Paul Kellet's filter), peak-normalised. One shared loop for every sound. */
function makeNoise(c: Ctx, seconds: number): AudioBuffer {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let peak = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    d[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  const k = peak > 0 ? 0.9 / peak : 1;
  for (let i = 0; i < d.length; i++) d[i]! *= k;
  return buf;
}

// ---------------------------------------------------------------------------------------------
// the engine

const MAX_VOICES = 10;

export class RoomAudio {
  private readonly events: RoomEvents;
  private readonly locate: RoomAudioOptions['locate'];
  private readonly listener: RoomAudioOptions['listener'];
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private readonly ac = new AbortController();

  private entered = false;
  private enabled = true;
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  /** The room's ambience (tone, city, TV murmur) goes through this, so the TV tape can duck it. */
  private amb: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private tv: { gain: GainNode; pan: StereoPannerNode } | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  private voices = 0;
  private timers = new Set<number>();
  private focusedProp: string | null = null;
  private lastUpdate = 0;
  private suspendTimer = 0;
  private gestureArmed = false;
  private disposed = false;
  private offs: Array<() => void> = [];
  private readonly listeners = new Set<(s: SoundState) => void>();

  constructor(o: RoomAudioOptions) {
    this.events = o.events;
    this.locate = o.locate;
    this.listener = o.listener;
    let storage: RoomAudioOptions['storage'] = null;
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
    document.addEventListener('visibilitychange', () => this.sync(), { signal });
    this.offs = [
      this.events.on('lightstate', ({ state, phase }) => {
        if (phase === 'start') this.cue(state === 'on' ? 'lamp-on' : 'lamp-off', 'lamp');
      }),
      this.events.on('frame', ({ propId }) => {
        if (!propId || propId === this.focusedProp) return;
        this.focusedProp = propId;
        this.cue('focus', propId);
      }),
      // 'close' covers stepping back to a zone as well as home ('home' alone missed it)
      this.events.on('close', () => {
        if (this.focusedProp === null) return;
        this.focusedProp = null;
        this.cue('close', null);
      }),
      this.events.on('home', () => {
        if (this.focusedProp === null) return;
        this.focusedProp = null;
        this.cue('close', null);
      }),
      this.events.on('cue', ({ name, propId, volume, delay }) => this.cue(name as CueName, propId, volume, delay)),
    ];
  }

  // --- state ---------------------------------------------------------------------------------
  get state(): SoundState {
    return { entered: this.entered, enabled: this.enabled, running: this.running };
  }

  get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running' && shouldRun({ entered: this.entered, enabled: this.enabled, hidden: document.hidden });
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

  // --- context lifecycle ---------------------------------------------------------------------
  /** Bring the context in line with shouldRun(): create lazily, ramp, suspend. */
  private sync(): void {
    if (this.disposed) return;
    const want = shouldRun({ entered: this.entered, enabled: this.enabled, hidden: document.hidden });
    if (want) {
      window.clearTimeout(this.suspendTimer);
      const c = this.ensure();
      if (!c || !this.master) return;
      void c.resume().then(
        () => {
          if (this.disposed || !this.master || !shouldRun({ entered: this.entered, enabled: this.enabled, hidden: document.hidden })) return;
          this.master.gain.cancelScheduledValues(c.currentTime);
          this.master.gain.setTargetAtTime(MASTER_LEVEL, c.currentTime, 0.12);
          this.emit();
        },
        () => this.armGesture(),
      );
      // Autoplay policy can leave it suspended even after the entry click (e.g. an Enter key from a
      // non-activating source): retry on the next real gesture.
      window.setTimeout(() => {
        if (this.ctx && this.ctx.state !== 'running' && this.enabled && this.entered && !document.hidden) this.armGesture();
      }, 400);
    } else if (this.ctx && this.master) {
      const c = this.ctx;
      this.master.gain.cancelScheduledValues(c.currentTime);
      this.master.gain.setTargetAtTime(0, c.currentTime, 0.04);
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = window.setTimeout(() => {
        if (!this.disposed && this.ctx && !shouldRun({ entered: this.entered, enabled: this.enabled, hidden: document.hidden })) void this.ctx.suspend();
      }, 220);
    }
  }

  private armGesture(): void {
    if (this.gestureArmed || this.disposed) return;
    this.gestureArmed = true;
    const retry = () => {
      this.gestureArmed = false;
      window.removeEventListener('pointerdown', retry, true);
      window.removeEventListener('keydown', retry, true);
      this.sync();
    };
    window.addEventListener('pointerdown', retry, { capture: true, once: true, signal: this.ac.signal });
    window.addEventListener('keydown', retry, { capture: true, once: true, signal: this.ac.signal });
  }

  private ensure(): Ctx | null {
    if (this.ctx) return this.ctx;
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    let c: Ctx;
    try {
      c = new Ctor({ latencyHint: 'playback' });
    } catch {
      return null;
    }
    this.ctx = c;
    const master = c.createGain();
    master.gain.value = 0; // ramped up after resume: no pop
    master.connect(c.destination);
    this.master = master;
    this.noise = makeNoise(c, 5);
    c.addEventListener('statechange', () => this.emit());
    const amb = c.createGain();
    amb.connect(master);
    this.amb = amb;
    this.buildAmbience(c, amb);
    return c;
  }

  // --- ambience ------------------------------------------------------------------------------
  private loop(c: Ctx): AudioBufferSourceNode {
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.start(0, Math.random() * 4);
    this.sources.push(s);
    return s;
  }

  private lfo(c: Ctx, rate: number, depth: number, target: AudioParam): void {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = rate;
    const g = c.createGain();
    g.gain.value = depth;
    chain(o, g);
    g.connect(target);
    o.start();
    this.sources.push(o);
  }

  private buildAmbience(c: Ctx, master: GainNode): void {
    // Room tone: pink noise, lowpass at 320 Hz, level 0.05. The air of a closed room, felt more than heard.
    {
      const g = c.createGain();
      g.gain.value = 0.05;
      chain(this.loop(c), filt(c, 'lowpass', 320, 0.4), g, master);
    }
    // City through the window: the same noise bandpassed at 650 Hz (Q 0.35) then lowpassed at 1.3 kHz,
    // level 0.016 swelling +-35 % on a 0.06 Hz LFO (a slow tide of far traffic); panned slightly left.
    {
      const g = c.createGain();
      g.gain.value = 0.016;
      this.lfo(c, 0.06, 0.0056, g.gain);
      const pan = c.createStereoPanner();
      pan.pan.value = -0.35;
      chain(this.loop(c), filt(c, 'bandpass', 650, 0.35), filt(c, 'lowpass', 1300, 0.5), g, pan, master);
    }
    // TV murmur: noise through three voice-formant bandpasses (500, 1500, 2500 Hz; Q 4-6), a 3 Hz and a
    // 0.37 Hz LFO breathing the level like phrases of speech with no words in them. Level 0.05 at the TV,
    // then distance and pan from the camera (update()).
    {
      const sum = c.createGain();
      sum.gain.value = 0.05;
      const formants: ReadonlyArray<[number, number, number]> = [
        [500, 4, 1],
        [1500, 5, 0.6],
        [2500, 6, 0.3],
      ];
      const src = this.loop(c);
      for (const [f, q, a] of formants) {
        const b = filt(c, 'bandpass', f, q);
        this.lfo(c, 0.21 + f / 9000, f * 0.08, b.frequency); // formants drift, like a moving mouth
        const ga = c.createGain();
        ga.gain.value = a;
        chain(src, b, ga, sum);
      }
      const breath = c.createGain();
      breath.gain.value = 0.7;
      this.lfo(c, 3, 0.18, breath.gain);
      this.lfo(c, 0.37, 0.12, breath.gain);
      const lp = filt(c, 'lowpass', 3200, 0.5);
      const tvGain = c.createGain();
      tvGain.gain.value = 0;
      const pan = c.createStereoPanner();
      chain(sum, breath, lp, tvGain, pan, master);
      this.tv = { gain: tvGain, pan };
    }
  }

  /** Per frame (cheap: self-throttled to ~8 Hz). Keeps the TV murmur placed against the camera. */
  update(): void {
    const c = this.ctx;
    if (!c || !this.tv || !this.running) return;
    const now = performance.now();
    if (now - this.lastUpdate < 120) return;
    this.lastUpdate = now;
    const src = this.locate('tv');
    const L = this.listener();
    const sp = src ? spatialFor(L.position, L.right, src) : { gain: 0.3, pan: 0 };
    this.tv.gain.gain.setTargetAtTime(src ? sp.gain : 0, c.currentTime, 0.15);
    this.tv.pan.pan.setTargetAtTime(sp.pan, c.currentTime, 0.15);
  }

  // --- the TV tape (lib/room/horror) --------------------------------------------------------
  /**
   * The tape plays real recordings (lib/room/horror/sound.ts): it gets the context, an output into
   * the master (so the sound switch still governs it) and a duck on the room's ambience. Null while
   * sound is not running: the tape then plays silent.
   */
  horror(): { ctx: AudioContext; out: AudioNode; duck(level: number, seconds: number): void } | null {
    const c = this.ctx;
    const amb = this.amb;
    if (!c || !this.master || !amb || !this.running) return null;
    return {
      ctx: c,
      out: this.master,
      duck(level, seconds) {
        const t = c.currentTime;
        amb.gain.cancelScheduledValues(t);
        amb.gain.setValueAtTime(amb.gain.value, t);
        amb.gain.setTargetAtTime(clamp(level, 0, 1), t, Math.max(0.005, seconds / 3));
      },
    };
  }

  // --- one-shot cues -------------------------------------------------------------------------
  private cue(name: CueName, propId: string | null, volume = 1, delay = 0): void {
    const recipe = RECIPES[name];
    const c = this.ctx;
    if (!recipe || !c || !this.master || !this.noise || !this.running || this.voices >= MAX_VOICES) return;
    const src = propId ? this.locate(propId) : null;
    const L = this.listener();
    const sp = src ? spatialFor(L.position, L.right, src) : { gain: 1, pan: 0 };
    const gain = c.createGain();
    gain.gain.value = clamp(volume, 0, 1.5) * sp.gain;
    const pan = c.createStereoPanner();
    pan.pan.value = sp.pan;
    chain(gain, pan, this.master);
    const t = c.currentTime + 0.01 + Math.max(0, delay);
    let len = 0.5;
    try {
      len = recipe(c, gain, t, this.noise);
    } catch (err) {
      console.error('[room] audio cue failed', name, err);
    }
    this.voices += 1;
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      this.voices -= 1;
      try {
        pan.disconnect();
        gain.disconnect();
      } catch {
        /* already gone */
      }
    }, (len + Math.max(0, delay) + 0.3) * 1000);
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
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* never started or already stopped */
      }
    }
    this.sources = [];
    this.listeners.clear();
    const c = this.ctx;
    this.ctx = null;
    this.master = null;
    this.tv = null;
    this.amb = null;
    if (c && c.state !== 'closed') void c.close().catch(() => undefined);
  }
}
