import type { MusicControl } from '../sound/music';

/**
 * The TV tape's sound (engine/scare.ts). Almost none: the brief is silence and the room's own song
 * going wrong. What there is:
 *   - the song, through the music control (muffled, slowed, ducked, stopped, then reset);
 *   - the set's power: a soft click and a faint line whine on, a click off (synthesized);
 *   - one creak from behind the door (public/room/horror/sfx/creak-room.m4a, CC0, plan/LICENSES.md).
 * Everything goes through the room's horror bus (engine/audio.ts horror()), so the sound switch
 * governs it; with sound off, or no song file, the tape plays silent and still works.
 */
export interface HorrorBus {
  ctx: AudioContext;
  out: AudioNode;
  /** The room's ambience to `level` (0..1) over about `seconds`. */
  duck(level: number, seconds: number): void;
  /** The background song (engine/audio.ts), while sound is running. */
  music?: MusicControl;
}

export class TapeSound {
  private bus: HorrorBus | null = null;
  private creak: AudioBuffer | null = null;
  private whine: { o: OscillatorNode; g: GainNode } | null = null;
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private touched = false;
  private aborted = false;

  constructor(private readonly base: string) {}

  /** Fetch and decode the one recording. A missing file is skipped, never thrown. */
  async load(bus: HorrorBus | null, signal: AbortSignal): Promise<void> {
    this.bus = bus;
    if (!bus || this.creak) return;
    try {
      const res = await fetch(`${this.base}creak-room.m4a`, { signal });
      if (!res.ok) return;
      const buf = await bus.ctx.decodeAudioData(await res.arrayBuffer());
      if (!signal.aborted) this.creak = buf;
    } catch {
      /* aborted, offline or undecodable: that beat is silent */
    }
  }

  setBus(bus: HorrorBus | null): void {
    this.bus = bus;
  }

  private get ready(): boolean {
    return !!this.bus && this.bus.ctx.state === 'running' && !this.aborted;
  }

  /** The song (null with sound off: every call is then skipped). */
  get music(): MusicControl | null {
    return this.bus?.music ?? null;
  }

  /** Something was done to the song: reset it at the end. */
  song(fn: (m: MusicControl) => void): void {
    const m = this.music;
    if (!m) return;
    this.touched = true;
    fn(m);
  }

  /** The set's power: a click, and on power-up a very faint 15.7 kHz line whine until it goes off. */
  power(on: boolean): void {
    const bus = this.bus;
    if (!bus || !this.ready) return;
    const c = bus.ctx;
    const t = c.currentTime + 0.005;
    // the click: a short band of noise
    const len = Math.floor(c.sampleRate * 0.03);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = c.createBufferSource();
    src.buffer = buf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = on ? 1800 : 1200;
    bp.Q.value = 0.8;
    const g = c.createGain();
    g.gain.value = 0.12;
    src.connect(bp);
    bp.connect(g);
    g.connect(bus.out);
    this.track(src);
    src.start(t);
    if (on && !this.whine) {
      const o = c.createOscillator();
      o.frequency.value = 15734;
      const wg = c.createGain();
      wg.gain.setValueAtTime(0, t);
      wg.gain.linearRampToValueAtTime(0.0035, t + 0.4);
      o.connect(wg);
      wg.connect(bus.out);
      o.start(t);
      this.whine = { o, g: wg };
    } else if (!on) {
      this.stopWhine(0.05);
    }
  }

  /** The one creak, behind the visitor (panned a little), quiet. */
  playCreak(gain = 0.16): void {
    const bus = this.bus;
    if (!bus || !this.creak || !this.ready) return;
    const c = bus.ctx;
    const src = c.createBufferSource();
    src.buffer = this.creak;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const g = c.createGain();
    g.gain.value = gain;
    const p = c.createStereoPanner();
    p.pan.value = 0.25;
    src.connect(lp);
    lp.connect(g);
    g.connect(p);
    p.connect(bus.out);
    this.track(src);
    src.start(c.currentTime + 0.005, 0, Math.min(this.creak.duration, 4));
  }

  private track(src: AudioScheduledSourceNode): void {
    this.voices.add(src);
    src.onended = () => this.voices.delete(src);
  }

  private stopWhine(seconds: number): void {
    const w = this.whine;
    if (!w || !this.bus) return;
    const t = this.bus.ctx.currentTime;
    w.g.gain.cancelScheduledValues(t);
    w.g.gain.setValueAtTime(w.g.gain.value, t);
    w.g.gain.linearRampToValueAtTime(0, t + seconds);
    try {
      w.o.stop(t + seconds + 0.02);
    } catch {
      /* stopped */
    }
    this.whine = null;
  }

  /** Stop everything; the song comes back over `songBack` seconds if the tape touched it. */
  dispose(songBack = 6): void {
    this.aborted = true;
    this.stopWhine(0.05);
    for (const v of this.voices) {
      try {
        v.stop();
      } catch {
        /* stopped */
      }
    }
    this.voices.clear();
    if (this.touched) this.bus?.music?.reset(songBack);
    this.touched = false;
    this.creak = null;
  }
}
