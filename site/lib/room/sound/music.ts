import { roomUrl } from "../engine/net";

/**
 * Background music for the room at `/`: the tape in the cassette deck (props/tape-deck), streamed
 * (HTMLAudioElement -> MediaElementAudioSourceNode, never decoded whole) into the room's graph on its
 * own `music` bus.
 *
 *   element -> lowpass -> loopGain -> switchGain -> duckGain -> volumeGain -> fadeGain -> graph.music (MUSIC_LEVEL) -> master
 *
 * Tapes: one per folder in <repo>/public/room/music/ (the owner adds them; scripts/music-index.mjs lists
 * them in music/index.json on every dev start and build). A loose music/track.mp3 is one more tape with
 * no name. The index is fetched after the visitor's entry click (enter()); the first tape plays softly by
 * default, a tape chosen in the room is remembered for the session. Songs play in order, the list loops;
 * a song that cannot play is skipped; a tape with nothing playable stays silent. No index at all (the
 * script never ran): track.mp3 alone, as before.
 * Nothing here runs before the entry click: RoomAudio calls enter() and attach() only after it.
 */

export const MUSIC_BASE = "/room/music/";
export const MUSIC_FILE = "track.mp3";
export const MUSIC_INDEX = "index.json";
/** The deck has room for this many tapes (scripts/music-index.mjs leaves the rest out). */
export const MAX_TAPES = 8;
/**
 * Level of the music bus (linear, before the master's 0.6): the loudest the deck's volume knob goes, which
 * is where the music sat before the knob existed. What plays by default is VOLUME_DB[VOLUME_DEFAULT] below it.
 */
export const MUSIC_LEVEL = 0.3;
/** The deck's volume knob: 0..VOLUME_STEPS notches (the display shows `VOL n`), a click moves one. */
export const VOLUME_STEPS = 10;
/** Where the knob rests until the visitor turns it (notch 4 of 10: lower-middle of the travel). */
export const VOLUME_DEFAULT = 0.4;
/**
 * dB below MUSIC_LEVEL at each notch (0 is silence). Real masters are mastered hot, so the room's old level
 * was far over a murmur; notch 4 is -10 dB (about a third of the old amplitude)
 * and the top is the old level. Steps are wide where the music is faint and narrow near the top, which is
 * where loudness differences are hardest to hear.
 */
export const VOLUME_DB: readonly number[] = [-Infinity, -34, -26, -18, -10, -7.4, -5.2, -3.4, -1.9, -0.8, 0];
export const VOLUME_KEY = "room-volume";

const dbToGain = (db: number) => Math.pow(10, db / 20);

export function clampVolume(p: number): number {
  return clamp(Number.isFinite(p) ? p : VOLUME_DEFAULT, 0, 1);
}

/** Knob position 0..1 -> multiplier 0..1 on MUSIC_LEVEL (perceptual: linear in dB between notches, a fade to silence below notch 1). */
export function volumeGain(position: number): number {
  const x = clampVolume(position) * VOLUME_STEPS;
  const lo = Math.floor(x);
  const hi = Math.min(VOLUME_STEPS, lo + 1);
  if (lo <= 0) return x * dbToGain(VOLUME_DB[1]!);
  const k = x - lo;
  return dbToGain(VOLUME_DB[lo]! * (1 - k) + VOLUME_DB[hi]! * k);
}

/** The notch a click moves to: one up, and from the top back to silence. */
export function nextVolume(position: number): number {
  const n = Math.round(clampVolume(position) * VOLUME_STEPS);
  return (n >= VOLUME_STEPS ? 0 : n + 1) / VOLUME_STEPS;
}

/** What the deck's display says while the knob turns. */
export function volumeLabel(position: number): string {
  return `VOL ${Math.round(clampVolume(position) * VOLUME_STEPS)}`;
}

/** A stored value back into a position (anything unusable is the default). */
export function parseVolume(raw: unknown): number {
  if (typeof raw !== "string" || raw.trim() === "") return VOLUME_DEFAULT;
  const v = Number(raw);
  return Number.isFinite(v) ? clampVolume(v) : VOLUME_DEFAULT;
}
/** Seconds the music takes to fade in after the entry click. */
export const MUSIC_FADE_IN = 4;
/** Seconds of fade out at the end of the track / fade in at its start (the loop seam, and song to song). */
export const MUSIC_LOOP_FADE = 1.2;
/** Seconds to come back after the switch is turned on again. */
export const MUSIC_RESUME_FADE = 1.5;
/** Changing tape or skipping a song: out, then in (seconds). */
export const SWITCH_OUT = 0.35;
export const SWITCH_IN = 0.8;
const TAPE_KEY = "room-tape";
export type MusicVolumeListener = (position: number) => void;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Gain 0..1 for the loop seam: rises over the first `fade` seconds, falls over the last `fade`. */
export function loopGain(time: number, duration: number, fade = MUSIC_LOOP_FADE): number {
  if (!Number.isFinite(duration) || duration <= fade * 2.5 || !(time >= 0)) return 1;
  return clamp(Math.min(time / fade, (duration - time) / fade), 0, 1);
}

export function clampRate(r: number): number {
  return clamp(Number.isFinite(r) ? r : 1, 0.25, 2);
}

export interface Track {
  /** Song title from the file name ('' for the loose track.mp3). */
  title: string;
  /** Path under MUSIC_BASE, URL-encoded. */
  src: string;
}

export interface Tape {
  /** The label ('' for the loose files at the top of music/). */
  name: string;
  tracks: Track[];
}

/** music/index.json -> at most MAX_TAPES tapes with at least one track each. Anything malformed is left out. */
export function parseIndex(json: unknown): Tape[] {
  const list = (json as { tapes?: unknown } | null)?.tapes;
  if (!Array.isArray(list)) return [];
  const out: Tape[] = [];
  for (const t of list) {
    const name = typeof t?.name === "string" ? t.name : "";
    const tracks = (Array.isArray(t?.tracks) ? t.tracks : [])
      .filter((k: unknown): k is Track => typeof (k as Track)?.src === "string" && (k as Track).src.length > 0)
      .map((k: Track) => ({ title: typeof k.title === "string" ? k.title : "", src: k.src }));
    if (tracks.length) out.push({ name, tracks });
    if (out.length >= MAX_TAPES) break;
  }
  return out;
}

/** What the deck shows. */
export interface MusicState {
  /** The index has been read (or given up on). */
  ready: boolean;
  tapes: readonly Tape[];
  /** Tape in the deck, -1 with none. */
  tape: number;
  track: number;
  title: string;
}

/** What the horror event may do to the music. Every call is safe before the file loads, when it is missing, and with sound off. */
export interface MusicControl {
  /** Level 0..1 of normal, reached smoothly over `seconds`. */
  duck(level: number, seconds: number): void;
  /** Playback rate (pitch follows) glided over `seconds`, e.g. 0.6. */
  setRate(rate: number, seconds: number): void;
  /** Muffle: lowpass at `hz`, or null to open it again. */
  setLowpass(hz: number | null, seconds: number): void;
  /** Everything back to normal over `seconds`. */
  reset(seconds: number): void;
}

const OPEN_HZ = 22000;

function ramp(p: AudioParam, v: number, now: number, secs: number): void {
  p.cancelScheduledValues(now);
  p.setValueAtTime(p.value, now);
  p.linearRampToValueAtTime(v, now + Math.max(0.005, secs));
}

function local(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function session(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export class MusicPlayer implements MusicControl {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private el: HTMLAudioElement | null = null;
  private nodes: {
    src: MediaElementAudioSourceNode;
    lp: BiquadFilterNode;
    loop: GainNode;
    sw: GainNode;
    duck: GainNode;
    vol: GainNode;
    fade: GainNode;
  } | null = null;
  /** Nothing to play at all (no tapes, or the only file is missing). */
  private dead = false;
  private active = false;
  private started = false;
  private pauseTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private loopTimer: ReturnType<typeof setInterval> | 0 = 0;
  private rateTimer: ReturnType<typeof setInterval> | 0 = 0;
  private switchTimer: ReturnType<typeof setTimeout> | 0 = 0;
  // desired control state (kept so calls made before the nodes exist still apply)
  private duckLevel = 1;
  private rate = 1;
  private lowpassHz: number | null = null;
  /** The volume knob (its own multiplier, after the duck: the horror event and the knob do not fight). */
  private volume = VOLUME_DEFAULT;
  private volumeListeners = new Set<MusicVolumeListener>();
  // tapes
  private indexAsked = false;
  private ready = false;
  private tapes: Tape[] = [];
  private tapeIdx = -1;
  private trackIdx = 0;
  /** `${tape}:${track}` of songs that would not play. */
  private bad = new Set<string>();
  private listeners = new Set<(s: MusicState) => void>();
  private disposed = false;

  constructor(private readonly base = MUSIC_BASE) {
    try {
      this.volume = parseVolume(local()?.getItem(VOLUME_KEY));
    } catch {
      /* no storage */
    }
  }

  /** The deck's volume knob, 0..1 (see volumeGain). */
  get volumePosition(): number {
    return this.volume;
  }

  /** Turn the knob: the level glides there (`seconds`) and is remembered across visits. */
  setVolume(position: number, seconds = 0.08): void {
    this.volume = clampVolume(position);
    try {
      local()?.setItem(VOLUME_KEY, String(Math.round(this.volume * 1000) / 1000));
    } catch {
      /* no storage */
    }
    const c = this.ctx;
    if (c && this.nodes) ramp(this.nodes.vol.gain, volumeGain(this.volume), c.currentTime, seconds);
    for (const fn of [...this.volumeListeners]) fn(this.volume);
  }

  onVolume(fn: MusicVolumeListener): () => void {
    this.volumeListeners.add(fn);
    return () => this.volumeListeners.delete(fn);
  }

  /** The visitor's entry click: read the index (once). The tapes appear and the first is chosen. */
  enter(): void {
    if (this.indexAsked || this.disposed) return;
    this.indexAsked = true;
    const fallback: Tape[] = [{ name: "", tracks: [{ title: "", src: MUSIC_FILE }] }];
    const done = (tapes: Tape[]) => {
      if (this.disposed) return;
      this.tapes = tapes;
      this.ready = true;
      if (!tapes.length) this.dead = true;
      else {
        let pick = 0;
        try {
          const want = session()?.getItem(TAPE_KEY);
          const at = want === null || want === undefined ? -1 : tapes.findIndex((t) => t.name === want);
          if (at >= 0) pick = at;
        } catch {
          /* no storage */
        }
        this.tapeIdx = pick;
        this.trackIdx = 0;
      }
      this.emit();
      // the switch may already be on: start now
      if (this.active && !this.dead) {
        this.active = false;
        this.setActive(true, this.started ? MUSIC_RESUME_FADE : MUSIC_FADE_IN);
      }
    };
    if (typeof fetch === "undefined") {
      done(fallback);
      return;
    }
    fetch(roomUrl(this.base + MUSIC_INDEX), { cache: "no-cache" })
      .then(async (r) => {
        if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return done(fallback);
        done(parseIndex(await r.json()));
      })
      .catch(() => done(fallback));
  }

  /** Give it the context and the bus to play into. Creates nothing yet. */
  attach(ctx: AudioContext, out: AudioNode): void {
    if (this.ctx) return;
    this.ctx = ctx;
    this.out = out;
  }

  get state(): MusicState {
    const tape = this.tapes[this.tapeIdx];
    return {
      ready: this.ready,
      tapes: this.tapes,
      tape: this.tapeIdx,
      track: this.trackIdx,
      title: tape?.tracks[this.trackIdx]?.title ?? "",
    };
  }

  /** The deck's reels follow this: the element itself (paused, rate), nothing else. */
  get transport(): { playing: boolean; rate: number } {
    const e = this.el;
    return { playing: !!e && !e.paused && !e.ended && this.active, rate: e ? e.playbackRate : 1 };
  }

  onChange(fn: (s: MusicState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const s = this.state;
    for (const fn of [...this.listeners]) fn(s);
  }

  /** Tooling: what the page can read back. */
  get debug() {
    const e = this.el;
    return {
      requested: !!e,
      dead: this.dead,
      active: this.active,
      paused: e ? e.paused : null,
      time: e ? e.currentTime : null,
      rate: e ? e.playbackRate : null,
      preservesPitch: e ? e.preservesPitch : null,
      fade: this.nodes?.fade.gain.value ?? null,
      duck: this.nodes?.duck.gain.value ?? null,
      lowpass: this.nodes?.lp.frequency.value ?? null,
      busLevel: MUSIC_LEVEL,
      volume: this.volume,
      volumeGain: this.nodes?.vol.gain.value ?? null,
      src: e ? e.currentSrc || e.src : null,
      tape: this.tapeIdx,
      track: this.trackIdx,
    };
  }

  private url(): string | null {
    const t = this.tapes[this.tapeIdx]?.tracks[this.trackIdx];
    return t ? roomUrl(this.base + t.src) : null;
  }

  /** Switch on (fade in over `fade` s, first time MUSIC_FADE_IN) or off (fade out, then pause). Idempotent. */
  setActive(on: boolean, fade = this.started ? MUSIC_RESUME_FADE : MUSIC_FADE_IN): void {
    if (this.dead || !this.ctx || on === this.active) return;
    this.active = on;
    clearTimeout(this.pauseTimer);
    const c = this.ctx;
    if (on) {
      // the index is still on its way: enter() starts the music when it arrives
      if (!this.ready || this.tapeIdx < 0) return;
      if (!this.build()) return;
      const n = this.nodes!;
      ramp(n.fade.gain, 1, c.currentTime, fade);
      this.started = true;
      this.play();
      if (!this.loopTimer) this.loopTimer = setInterval(() => this.tickLoop(), 100);
    } else if (this.el && this.nodes) {
      ramp(this.nodes.fade.gain, 0, c.currentTime, fade);
      this.pauseTimer = setTimeout(
        () => {
          if (!this.active) this.el?.pause();
          clearInterval(this.loopTimer);
          this.loopTimer = 0;
        },
        fade * 1000 + 60,
      );
    }
  }

  private play(): void {
    const el = this.el;
    if (!el || !this.active) return;
    el.play().catch((err: unknown) => {
      // autoplay refused: the next sync (a real gesture) tries again; a failed file is handled by 'error';
      // a play() cut short by the next song's load is nothing
      if (!this.dead && (err as { name?: string })?.name === "NotAllowedError") this.active = false;
    });
  }

  private build(): boolean {
    if (this.el) return true;
    const c = this.ctx;
    const out = this.out;
    const url = this.url();
    if (!c || !out || this.dead || !url) return false;
    const el = new Audio();
    el.preload = "auto";
    el.loop = (this.tapes[this.tapeIdx]?.tracks.length ?? 0) < 2;
    el.preservesPitch = false;
    (el as unknown as { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
    (el as unknown as { mozPreservesPitch?: boolean }).mozPreservesPitch = false;
    el.addEventListener("error", () => this.fail());
    el.addEventListener("ended", () => this.advance(1, false));
    el.src = url;
    const src = c.createMediaElementSource(el);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = this.lowpassHz ?? OPEN_HZ;
    lp.Q.value = 0.5;
    const loop = c.createGain();
    const sw = c.createGain();
    const duck = c.createGain();
    duck.gain.value = this.duckLevel;
    const vol = c.createGain();
    vol.gain.value = volumeGain(this.volume);
    const fade = c.createGain();
    fade.gain.value = 0;
    src.connect(lp);
    lp.connect(loop);
    loop.connect(sw);
    sw.connect(duck);
    duck.connect(vol);
    vol.connect(fade);
    fade.connect(out);
    this.el = el;
    this.nodes = { src, lp, loop, sw, duck, vol, fade };
    el.playbackRate = clampRate(this.rate);
    return true;
  }

  /** Point the element at the current song; `quick`: fade out first, then in (a tape change, a skip). */
  private load(quick: boolean): void {
    const el = this.el;
    const n = this.nodes;
    const c = this.ctx;
    clearTimeout(this.switchTimer);
    this.emit();
    if (!el || !n || !c) return;
    const go = () => {
      const url = this.url();
      if (!url) {
        el.pause();
        return;
      }
      el.loop = (this.tapes[this.tapeIdx]?.tracks.length ?? 0) < 2;
      el.src = url;
      el.playbackRate = clampRate(this.rate);
      n.loop.gain.value = 0;
      if (quick) ramp(n.sw.gain, 1, c.currentTime, SWITCH_IN);
      this.play();
    };
    if (quick && !el.paused) {
      ramp(n.sw.gain, 0, c.currentTime, SWITCH_OUT);
      this.switchTimer = setTimeout(go, SWITCH_OUT * 1000 + 30);
    } else {
      if (quick) n.sw.gain.value = 0;
      go();
    }
  }

  /** Next (or previous) playable song on this tape, round the list. False when it has none. */
  private advance(step: number, quick: boolean): boolean {
    const tape = this.tapes[this.tapeIdx];
    if (!tape) return false;
    const len = tape.tracks.length;
    for (let k = 1; k <= len; k++) {
      const i = (((this.trackIdx + step * k) % len) + len) % len;
      if (this.bad.has(`${this.tapeIdx}:${i}`)) continue;
      this.trackIdx = i;
      this.load(quick);
      return true;
    }
    return false;
  }

  /** Put tape `i` in the deck: its first song, a quick fade. Remembered for the session. */
  selectTape(i: number): void {
    if (this.disposed || !this.tapes[i] || i === this.tapeIdx) return;
    this.tapeIdx = i;
    this.trackIdx = 0;
    try {
      session()?.setItem(TAPE_KEY, this.tapes[i]!.name);
    } catch {
      /* no storage */
    }
    if (this.bad.has(`${i}:0`) && this.advance(1, true)) return;
    this.load(true);
  }

  /** The next song on the tape in the deck. */
  next(): void {
    if (this.disposed || this.tapeIdx < 0) return;
    this.advance(1, true);
  }

  /** The song is missing or unplayable: skip it; the tape stays silent if nothing on it plays. */
  private fail(): void {
    const el = this.el;
    if (!el || !el.getAttribute("src")) return;
    this.bad.add(`${this.tapeIdx}:${this.trackIdx}`);
    if (this.advance(1, false)) return;
    el.pause();
    if (this.tapes.every((t, ti) => t.tracks.every((_, k) => this.bad.has(`${ti}:${k}`)))) {
      // nothing anywhere plays: quiet for good (no retries)
      this.dead = true;
      clearInterval(this.loopTimer);
      clearInterval(this.rateTimer);
      clearTimeout(this.pauseTimer);
      this.loopTimer = this.rateTimer = 0;
      try {
        this.nodes?.fade.disconnect();
      } catch {
        /* gone */
      }
    }
    this.emit();
  }

  private tickLoop(): void {
    const el = this.el;
    const n = this.nodes;
    const c = this.ctx;
    if (!el || !n || !c || el.paused) return;
    n.loop.gain.setTargetAtTime(loopGain(el.currentTime, el.duration), c.currentTime, 0.04);
  }

  // --- control surface -----------------------------------------------------------------------
  duck(level: number, seconds: number): void {
    this.duckLevel = clamp(Number.isFinite(level) ? level : 1, 0, 1);
    const c = this.ctx;
    if (c && this.nodes) ramp(this.nodes.duck.gain, this.duckLevel, c.currentTime, seconds);
  }

  setRate(rate: number, seconds: number): void {
    this.rate = clampRate(rate);
    clearInterval(this.rateTimer);
    this.rateTimer = 0;
    const el = this.el;
    if (!el) return;
    const from = el.playbackRate;
    const to = this.rate;
    if (seconds <= 0.02 || from === to) {
      el.playbackRate = to;
      return;
    }
    const t0 = performance.now();
    this.rateTimer = setInterval(() => {
      const k = clamp((performance.now() - t0) / (seconds * 1000), 0, 1);
      el.playbackRate = from + (to - from) * k;
      if (k >= 1) {
        clearInterval(this.rateTimer);
        this.rateTimer = 0;
      }
    }, 40);
  }

  setLowpass(hz: number | null, seconds: number): void {
    this.lowpassHz = hz === null ? null : clamp(hz, 80, OPEN_HZ);
    const c = this.ctx;
    if (c && this.nodes) ramp(this.nodes.lp.frequency, this.lowpassHz ?? OPEN_HZ, c.currentTime, seconds);
  }

  reset(seconds: number): void {
    this.duck(1, seconds);
    this.setRate(1, seconds);
    this.setLowpass(null, seconds);
  }

  dispose(): void {
    clearTimeout(this.pauseTimer);
    clearTimeout(this.switchTimer);
    clearInterval(this.loopTimer);
    clearInterval(this.rateTimer);
    this.dead = true;
    this.disposed = true;
    this.listeners.clear();
    this.volumeListeners.clear();
    try {
      this.el?.pause();
      this.el?.removeAttribute("src");
      this.el?.load();
      this.nodes?.src.disconnect();
    } catch {
      /* gone */
    }
    this.el = null;
    this.nodes = null;
  }
}
