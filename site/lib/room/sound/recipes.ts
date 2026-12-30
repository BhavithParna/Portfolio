/**
 * Synthesized sounds (Web Audio recipes): the room's fallbacks while its recordings load or if they
 * cannot, and the TV event's sting, drone and static (engine/scare.ts). Moved out of engine/audio.ts.
 */

export type CueName =
  | "lamp-on"
  | "lamp-off"
  | "focus"
  | "close"
  | "timer-arm"
  | "timer-go"
  | "timer-press"
  | "timer-result"
  | "timer-toosoon"
  | "bounce"
  | "drawer"
  | "book-slide"
  | "book-thud"
  | "book-page"
  | "scare-sting"
  | "scare-drone"
  | "scare-static";

type Ctx = BaseAudioContext;
/** One synthesized sound: schedule it at `t` into `out`, return its length in seconds. */
export type Recipe = (c: Ctx, out: AudioNode, t: number, noise: AudioBuffer) => number;

// ---------------------------------------------------------------------------------------------
// building blocks

/** Quick attack, exponential decay. */
function env(p: AudioParam, t: number, peak: number, attack: number, decay: number): void {
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

export function noiseSrc(c: Ctx, buf: AudioBuffer, t: number, len: number): AudioBufferSourceNode {
  const s = c.createBufferSource();
  s.buffer = buf;
  // random start so two clicks in a row are not identical
  s.start(t, Math.random() * Math.max(0.1, buf.duration - len - 0.05), len + 0.02);
  return s;
}

export function filt(c: Ctx, type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
  const b = c.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
}

export function chain(...nodes: AudioNode[]): void {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i]!.connect(nodes[i + 1]!);
}

/** Short noise burst through a filter: a click, a tap, a scuff. */
function burst(
  c: Ctx,
  out: AudioNode,
  buf: AudioBuffer,
  t: number,
  o: { type: BiquadFilterType; f: number; q?: number; len: number; peak: number; f2?: number },
): void {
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
function thump(
  c: Ctx,
  out: AudioNode,
  t: number,
  o: { f0: number; f1: number; len: number; peak: number; type?: OscillatorType },
): void {
  const osc = c.createOscillator();
  osc.type = o.type ?? "sine";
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

export const RECIPES: Record<CueName, Recipe> = {
  // A small rocker switch: a bright click, then the body of the lamp answers with a low knock.
  // On is a little higher and tighter; off is lower and a touch longer, with a softer second click.
  "lamp-on"(c, out, t, noise) {
    burst(c, out, noise, t, { type: "bandpass", f: 2800, q: 1.2, len: 0.012, peak: 0.34 });
    burst(c, out, noise, t + 0.034, { type: "bandpass", f: 2200, q: 1.2, len: 0.01, peak: 0.16 });
    thump(c, out, t, { f0: 190, f1: 120, len: 0.05, peak: 0.28 });
    return 0.15;
  },
  "lamp-off"(c, out, t, noise) {
    burst(c, out, noise, t, { type: "bandpass", f: 1800, q: 1.1, len: 0.014, peak: 0.34 });
    burst(c, out, noise, t + 0.042, { type: "bandpass", f: 1400, q: 1.1, len: 0.01, peak: 0.12 });
    thump(c, out, t, { f0: 140, f1: 85, len: 0.07, peak: 0.3 });
    return 0.18;
  },
  // Fingertip on wood: a soft lowpassed tap and a quiet low body. Barely there.
  focus(c, out, t, noise) {
    burst(c, out, noise, t, { type: "lowpass", f: 1000, q: 0.5, len: 0.035, peak: 0.16 });
    thump(c, out, t, { f0: 210, f1: 150, len: 0.07, peak: 0.1 });
    return 0.14;
  },
  // A page set down: air moving, a slow filtered whisper that closes downward. No pitch.
  close(c, out, t, noise) {
    const s = noiseSrc(c, noise, t, 0.3);
    const f = filt(c, "bandpass", 2000, 0.6);
    f.frequency.setValueAtTime(2000, t);
    f.frequency.exponentialRampToValueAtTime(650, t + 0.2);
    const g = c.createGain();
    env(g.gain, t, 0.13, 0.05, 0.16);
    chain(s, f, g, out);
    return 0.3;
  },
  // Relay-style tick on a quiet bench: tight bandpass click, no tone.
  "timer-arm"(c, out, t, noise) {
    burst(c, out, noise, t, { type: "bandpass", f: 3200, q: 6, len: 0.008, peak: 0.3 });
    thump(c, out, t, { f0: 900, f1: 600, len: 0.012, peak: 0.05 });
    return 0.1;
  },
  // The LED lighting: a soft sine blip, 740 Hz with a quiet octave, 90 ms. Rounded, not a game beep.
  "timer-go"(c, out, t) {
    const lp = filt(c, "lowpass", 2400, 0.5);
    lp.connect(out);
    for (const [f, a] of [
      [740, 0.2],
      [1480, 0.035],
    ] as const) {
      const o = c.createOscillator();
      o.type = "sine";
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
  "timer-press"(c, out, t, noise) {
    burst(c, out, noise, t, { type: "highpass", f: 1800, q: 0.7, len: 0.012, peak: 0.3 });
    thump(c, out, t, { f0: 150, f1: 70, len: 0.05, peak: 0.34 });
    return 0.12;
  },
  // A small bell: fundamental 660 Hz with partials at x2.0 and x2.76 (a struck-metal ratio), 1.1 s decay.
  "timer-result"(c, out, t) {
    const lp = filt(c, "lowpass", 3500, 0.5);
    lp.connect(out);
    for (const [ratio, a, d] of [
      [1, 0.16, 1.1],
      [2, 0.05, 0.6],
      [2.76, 0.03, 0.35],
    ] as const) {
      const o = c.createOscillator();
      o.type = "sine";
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
  "timer-toosoon"(c, out, t, noise) {
    thump(c, out, t, { f0: 120, f1: 60, len: 0.14, peak: 0.3, type: "triangle" });
    burst(c, out, noise, t, { type: "lowpass", f: 500, q: 0.5, len: 0.06, peak: 0.1 });
    return 0.25;
  },
  // A rubber ball on boards: low body 110 -> 52 Hz plus a muffled slap.
  bounce(c, out, t, noise) {
    thump(c, out, t, { f0: 110, f1: 52, len: 0.16, peak: 0.45 });
    burst(c, out, noise, t, { type: "lowpass", f: 700, q: 0.6, len: 0.03, peak: 0.12 });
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
      burst(c, out, noise, t + dt, { type: "lowpass", f: 800, q: 0.7, len: 0.03, peak: a * 0.6 });
      thump(c, out, t + dt, { f0: 150, f1: 95, len: 0.05, peak: a });
    }
    return 0.45;
  },
  // A book drawn out of a tight row: cloth on cloth, a short rising scuff.
  "book-slide"(c, out, t, noise) {
    burst(c, out, noise, t, { type: "bandpass", f: 900, f2: 2200, q: 0.8, len: 0.16, peak: 0.16 });
    return 0.25;
  },
  // A hardback landing flat on a wooden desk: a low body, a slap on top, and a quieter second
  // contact for the bounce (book-path.ts: lands at 0.66, settles at 0.9 of 0.9 s).
  "book-thud"(c, out, t, noise) {
    thump(c, out, t, { f0: 130, f1: 58, len: 0.12, peak: 0.5 });
    burst(c, out, noise, t, { type: "lowpass", f: 1400, q: 0.6, len: 0.035, peak: 0.26 });
    thump(c, out, t + 0.2, { f0: 110, f1: 60, len: 0.07, peak: 0.16 });
    burst(c, out, noise, t + 0.2, { type: "lowpass", f: 900, q: 0.6, len: 0.025, peak: 0.08 });
    return 0.4;
  },
  // A cover and a page turning over: papery air, two soft brushes.
  "book-page"(c, out, t, noise) {
    burst(c, out, noise, t, { type: "bandpass", f: 2600, f2: 1100, q: 0.7, len: 0.22, peak: 0.12 });
    burst(c, out, noise, t + 0.26, { type: "highpass", f: 2400, q: 0.5, len: 0.05, peak: 0.07 });
    return 0.45;
  },
  // The TV event's first second: three saws a little out of tune sliding down a minor second,
  // lowpassed so it is a groan and not a shriek.
  "scare-sting"(c, out, t) {
    const lp = filt(c, "lowpass", 1500, 0.7);
    lp.frequency.setValueAtTime(1500, t);
    lp.frequency.exponentialRampToValueAtTime(320, t + 1.3);
    lp.connect(out);
    for (const [f, detune] of [
      [196, -19],
      [207.65, 13],
      [98, 7],
    ] as const) {
      const o = c.createOscillator();
      o.type = "sawtooth";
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
  "scare-drone"(c, out, t, noise) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 1.2);
    g.gain.setValueAtTime(0.2, t + 2.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.2);
    g.connect(out);
    for (const f of [46, 48.5, 92.7]) {
      const o = c.createOscillator();
      o.type = "sine";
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
    chain(s, filt(c, "lowpass", 120, 0.5), ng, g);
    return 4.3;
  },
  // Dead-channel static: a burst of bright noise that thins out.
  "scare-static"(c, out, t, noise) {
    const s = noiseSrc(c, noise, t, 0.9);
    const f = filt(c, "highpass", 1800, 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    chain(s, f, g, out);
    return 1;
  },
};

/** Pink-ish noise (Paul Kellet's filter), peak-normalised. One shared loop for every sound. */
export function makeNoise(c: Ctx, seconds: number): AudioBuffer {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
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
