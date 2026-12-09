/**
 * The TV tape's sound (engine/scare.ts). Real recordings (public/room/horror/sfx, sources and
 * licences in plan/LICENSES.md), loaded only when the tape is armed, played through the room's
 * audio context (engine/audio.ts horror()). The room's own ambience is ducked while it runs.
 *
 * The record is the Insidious nod: a 1925 public-domain ukulele crooner side, pushed through a
 * horn-shaped band (a gramophone in another room), a little slow, with a warble on its speed. When
 * the lamp dies it winds down, the way a turntable does when its power goes.
 */
export type SfxName =
  | 'record'
  | 'crackle'
  | 'clock'
  | 'flicker'
  | 'creak'
  | 'creak-room'
  | 'book'
  | 'breath'
  | 'door'
  | 'hit'
  | 'rewind';

export const SFX: readonly SfxName[] = ['record', 'crackle', 'clock', 'flicker', 'creak', 'creak-room', 'book', 'breath', 'door', 'hit', 'rewind'];

export interface HorrorBus {
  ctx: AudioContext;
  out: AudioNode;
  /** The room's ambience to `level` (0..1) over about `seconds`. */
  duck(level: number, seconds: number): void;
}

interface Voice {
  src: AudioScheduledSourceNode;
  gain: GainNode;
}

export class TapeSound {
  private readonly buffers = new Map<SfxName, AudioBuffer>();
  private readonly reversed = new Map<SfxName, AudioBuffer>();
  private readonly voices = new Set<Voice>();
  private bus: HorrorBus | null = null;
  private record: { src: AudioBufferSourceNode; gain: GainNode; lfo: OscillatorNode } | null = null;
  private hum: { nodes: AudioScheduledSourceNode[]; gain: GainNode } | null = null;
  private aborted = false;

  constructor(private readonly base: string) {}

  /** Fetch and decode every sound (once). Missing files are skipped, never thrown. */
  async load(bus: HorrorBus | null, signal: AbortSignal): Promise<void> {
    this.bus = bus;
    if (!bus) return;
    await Promise.all(
      SFX.filter((n) => !this.buffers.has(n)).map(async (name) => {
        try {
          const res = await fetch(`${this.base}${name}.m4a`, { signal });
          if (!res.ok) return;
          const buf = await bus.ctx.decodeAudioData(await res.arrayBuffer());
          if (!signal.aborted) this.buffers.set(name, buf);
        } catch {
          /* aborted, offline or undecodable: that beat is silent */
        }
      }),
    );
  }

  /** Sound is running (the switch is on and the context is up). */
  get ready(): boolean {
    return !!this.bus && this.bus.ctx.state === 'running' && !this.aborted;
  }

  setBus(bus: HorrorBus | null): void {
    this.bus = bus;
  }

  duck(level: number, seconds: number): void {
    this.bus?.duck(level, seconds);
  }

  /** A one-shot. `offset` seconds into the file, `rate` playback speed, `pan` -1..1. */
  play(name: SfxName, o: { gain?: number; offset?: number; rate?: number; pan?: number; reverse?: boolean; duration?: number; lowpass?: number } = {}): Voice | null {
    const bus = this.bus;
    const buf = o.reverse ? this.reverse(name) : this.buffers.get(name);
    if (!bus || !buf || !this.ready) return null;
    const c = bus.ctx;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const gain = c.createGain();
    gain.gain.value = o.gain ?? 1;
    let node: AudioNode = src;
    if (o.lowpass) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      node.connect(f);
      node = f;
    }
    node.connect(gain);
    if (o.pan) {
      const p = c.createStereoPanner();
      p.pan.value = o.pan;
      gain.connect(p);
      p.connect(bus.out);
    } else {
      gain.connect(bus.out);
    }
    const voice = { src, gain };
    this.voices.add(voice);
    src.onended = () => {
      this.voices.delete(voice);
      try {
        gain.disconnect();
      } catch {
        /* gone */
      }
    };
    src.start(c.currentTime + 0.005, o.offset ?? 0, o.duration);
    return voice;
  }

  /** Fade a voice out over `seconds` and stop it. */
  release(v: Voice | null, seconds = 0.05): void {
    if (!v || !this.bus) return;
    const t = this.bus.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
    v.gain.gain.linearRampToValueAtTime(0, t + seconds);
    try {
      v.src.stop(t + seconds + 0.02);
    } catch {
      /* already stopped */
    }
  }

  /** The old record, as if through a gramophone horn in the next room; rises with setRecord(). */
  startRecord(): void {
    const bus = this.bus;
    const buf = this.buffers.get('record');
    if (!bus || !buf || !this.ready || this.record) return;
    const c = bus.ctx;
    const t = c.currentTime + 0.01;
    const src = c.createBufferSource();
    src.buffer = buf;
    // a touch slow, and wavering: a warped disc on a tired motor
    src.playbackRate.value = 0.93;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.55;
    const depth = c.createGain();
    depth.gain.value = 0.014;
    lfo.connect(depth);
    depth.connect(src.playbackRate);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 420;
    const horn = c.createBiquadFilter();
    horn.type = 'peaking';
    horn.frequency.value = 1300;
    horn.Q.value = 1.1;
    horn.gain.value = 7;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(hp);
    hp.connect(horn);
    horn.connect(lp);
    lp.connect(gain);
    gain.connect(bus.out);
    lfo.start(t);
    src.start(t);
    this.record = { src, gain, lfo };
    this.play('crackle', { gain: 0.5, duration: 6 });
  }

  /** Record loudness 0..1 (scaled to a quiet room level). */
  setRecord(k: number): void {
    if (!this.record || !this.bus) return;
    this.record.gain.gain.setTargetAtTime(0.42 * k, this.bus.ctx.currentTime, 0.08);
  }

  /** The power goes: the turntable winds down over `seconds`, then stops. */
  windDown(seconds: number): void {
    const r = this.record;
    if (!r || !this.bus) return;
    const t = this.bus.ctx.currentTime;
    r.src.playbackRate.cancelScheduledValues(t);
    r.src.playbackRate.setValueAtTime(r.src.playbackRate.value, t);
    r.src.playbackRate.exponentialRampToValueAtTime(0.12, t + seconds);
    r.gain.gain.cancelScheduledValues(t);
    r.gain.gain.setValueAtTime(r.gain.gain.value, t);
    r.gain.gain.linearRampToValueAtTime(0, t + seconds);
    try {
      r.src.stop(t + seconds + 0.05);
      r.lfo.stop(t + seconds + 0.05);
    } catch {
      /* already stopped */
    }
    this.record = null;
  }

  /** An old set's mains hum and line whine while the tape plays (synthesized: a 60 Hz buzz). */
  startHum(): void {
    const bus = this.bus;
    if (!bus || !this.ready || this.hum) return;
    const c = bus.ctx;
    const gain = c.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, c.currentTime, 0.4);
    gain.connect(bus.out);
    const nodes: AudioScheduledSourceNode[] = [];
    for (const [f, a] of [[60, 0.02], [120, 0.014], [180, 0.006], [15734, 0.0025]] as const) {
      const o = c.createOscillator();
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = a;
      o.connect(g);
      g.connect(gain);
      o.start();
      nodes.push(o);
    }
    this.hum = { nodes, gain };
  }

  stopHum(seconds = 0.05): void {
    const h = this.hum;
    if (!h || !this.bus) return;
    const t = this.bus.ctx.currentTime;
    h.gain.gain.cancelScheduledValues(t);
    h.gain.gain.setTargetAtTime(0, t, seconds / 3 + 0.001);
    for (const n of h.nodes) {
      try {
        n.stop(t + seconds + 0.1);
      } catch {
        /* stopped */
      }
    }
    this.hum = null;
  }

  /** A low sub drop under the reveal (synthesized), for weight the piano hit does not have alone. */
  sub(gain = 0.5): void {
    const bus = this.bus;
    if (!bus || !this.ready) return;
    const c = bus.ctx;
    const t = c.currentTime + 0.005;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(62, t);
    o.frequency.exponentialRampToValueAtTime(31, t + 1.4);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    o.connect(g);
    g.connect(bus.out);
    o.start(t);
    o.stop(t + 1.7);
  }

  /** Everything off now (the snap, or the end). */
  silence(seconds = 0.04): void {
    for (const v of [...this.voices]) this.release(v, seconds);
    this.voices.clear();
    if (this.record) this.windDown(seconds);
    this.stopHum(seconds);
  }

  dispose(): void {
    this.aborted = true;
    this.silence(0.02);
    this.bus?.duck(1, 0.3);
    this.buffers.clear();
    this.reversed.clear();
  }

  private reverse(name: SfxName): AudioBuffer | undefined {
    const hit = this.reversed.get(name);
    if (hit) return hit;
    const src = this.buffers.get(name);
    if (!src || !this.bus) return undefined;
    const out = this.bus.ctx.createBuffer(src.numberOfChannels, src.length, src.sampleRate);
    for (let ch = 0; ch < src.numberOfChannels; ch++) {
      const a = src.getChannelData(ch);
      const b = out.getChannelData(ch);
      for (let i = 0, n = a.length; i < n; i++) b[i] = a[n - 1 - i]!;
    }
    this.reversed.set(name, out);
    return out;
  }
}
