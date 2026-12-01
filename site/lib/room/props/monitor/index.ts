import { CREAM, MONO, gauss, mulberry32 } from '../_shared/palette';
import { defineScreenProp } from '../_shared/screen';

const LABELS = ['Fp1', 'Fp2', 'C3', 'C4', 'P3', 'P4', 'O1', 'O2'];
/** Alpha strength per channel: strongest over the back of the head. */
const ALPHA_GAIN = [0.25, 0.25, 0.5, 0.5, 0.9, 0.9, 1.15, 1.15];
const SAMPLE_RATE = 64; // simulated samples per simulated second
const WINDOW = 384; // samples on screen (6 simulated seconds)
const TIME_SCALE = 0.4; // simulated seconds per real second: the sweep is slow

const BG = '#06151a';
const TEAL = '#5fb8a8';
const GRID = 'rgba(95,184,168,0.10)';

interface Channel {
  slow: number;
  mid: number;
  fast: number;
  phase: number;
  freq: number;
  samples: number[];
}

interface State {
  rand: () => number;
  channels: Channel[];
  /** Simulated sample clock, fractional. */
  clock: number;
  produced: number;
  /** Shared alpha envelope: bursts come and go over a few seconds. */
  burstLeft: number;
  gapLeft: number;
  env: number;
}

/** One sample of band-limited EEG-like signal: 1/f-ish drift, mid band noise, small beta, plus alpha bursts. */
function step(s: State, c: Channel, ch: number, simT: number): number {
  const w = gauss(s.rand);
  c.slow += 0.04 * (w - c.slow * 0.8); // delta/theta wander
  c.mid = c.mid * 0.86 + w * 0.5 * (1 - 0.86);
  c.fast = c.fast * 0.5 + gauss(s.rand) * 0.5 * 0.5;
  c.freq += (9.8 + 0.6 * Math.sin(simT * 0.21 + ch) - c.freq) * 0.002;
  c.phase += (2 * Math.PI * c.freq) / SAMPLE_RATE;
  const alpha = Math.sin(c.phase) * s.env * ALPHA_GAIN[ch]!;
  return c.slow * 1.6 + c.mid * 1.9 + c.fast * 0.55 + alpha * 1.5;
}

function advance(s: State, count: number): void {
  for (let i = 0; i < count; i++) {
    const simT = s.produced / SAMPLE_RATE;
    // envelope: occasional bursts of 1.5-3.5 s, otherwise a low resting level
    if (s.burstLeft > 0) {
      s.burstLeft -= 1 / SAMPLE_RATE;
      s.env += (1 - s.env) * 0.02;
      if (s.burstLeft <= 0) s.gapLeft = 3 + s.rand() * 7;
    } else {
      s.gapLeft -= 1 / SAMPLE_RATE;
      s.env += (0.12 - s.env) * 0.015;
      if (s.gapLeft <= 0) s.burstLeft = 1.5 + s.rand() * 2;
    }
    s.channels.forEach((c, ch) => {
      c.samples.push(step(s, c, ch, simT));
      if (c.samples.length > WINDOW + 2) c.samples.shift();
    });
    s.produced += 1;
  }
}

export default defineScreenProp<State>({
  prop: 'monitor',
  screen: 'monitor',
  width: 1280,
  height: 720,
  fps: 10,
  intensity: 1.05,
  init() {
    const rand = mulberry32(7);
    const s: State = {
      rand,
      channels: LABELS.map(() => ({ slow: 0, mid: 0, fast: 0, phase: rand() * 6.28, freq: 9.8, samples: [] })),
      clock: 0,
      produced: 0,
      burstLeft: 0,
      gapLeft: 1.2,
      env: 0.12,
    };
    advance(s, WINDOW + 2); // start with a full screen
    return s;
  },
  draw(g, t, dt, w, h, s) {
    // simulated time moves with elapsed seconds, never with frames
    s.clock += dt * TIME_SCALE * SAMPLE_RATE;
    const whole = Math.floor(s.clock);
    if (whole > 0) {
      advance(s, whole);
      s.clock -= whole;
    }
    const frac = s.clock;

    g.fillStyle = BG;
    g.fillRect(0, 0, w, h);

    const top = 44;
    const left = 78;
    const right = w - 28;
    const bottom = h - 28;
    const bandH = (bottom - top) / LABELS.length;
    const dx = (right - left) / (WINDOW - 1);

    // status line
    g.fillStyle = 'rgba(244,236,216,0.55)';
    g.font = `400 15px ${MONO}`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillText('EEG   8 ch   10-20 montage   250 Hz', 28, 22);
    g.textAlign = 'right';
    const secs = Math.floor(t);
    const mm = String(Math.floor(secs / 60) % 60).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    g.fillText(`00:${mm}:${ss}`, w - 28, 22);
    g.fillStyle = 'rgba(95,184,168,0.3)';
    g.fillRect(28, 38, w - 56, 1);

    // vertical time grid, drifting with the trace
    g.fillStyle = GRID;
    const gridStep = SAMPLE_RATE * dx; // one simulated second
    const gridPhase = ((s.produced % SAMPLE_RATE) + frac) * dx;
    for (let x = right - gridPhase; x > left; x -= gridStep) g.fillRect(Math.round(x), top, 1, bottom - top);

    for (let ch = 0; ch < LABELS.length; ch++) {
      const mid = top + bandH * (ch + 0.5);
      g.fillStyle = 'rgba(95,184,168,0.07)';
      g.fillRect(left, Math.round(mid), right - left, 1);
      g.fillStyle = 'rgba(244,236,216,0.62)';
      g.font = `400 14px ${MONO}`;
      g.textAlign = 'left';
      g.fillText(LABELS[ch]!, 28, mid);

      const samples = s.channels[ch]!.samples;
      const n = samples.length;
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const x = right - (n - 1 - i + frac) * dx;
        if (x < left) continue;
        const y = mid - Math.max(-1.6, Math.min(1.6, samples[i]! * 0.18)) * bandH * 0.42;
        if (i === 0 || x <= left + dx) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.lineWidth = 1.4;
      g.lineJoin = 'round';
      g.strokeStyle = ch % 2 === 0 ? CREAM : TEAL;
      g.globalAlpha = 0.85;
      g.stroke();
      g.globalAlpha = 1;
    }
    // leading edge
    g.fillStyle = 'rgba(244,236,216,0.18)';
    g.fillRect(right, top, 1, bottom - top);
  },
});
