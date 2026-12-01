import { CREAM, EMBER, MONO, NAVY, SERIF, makeNoise } from '../_shared/palette';
import { defineScreenProp } from '../_shared/screen';

const noise = makeNoise(31);
const PLOT_SECONDS = 24; // the trace crosses the plot in this long, then starts over
const SAMPLES = 120;

const LOG: Array<[number, string]> = [
  [0, 'TeerBench started'],
  [1.5, 'Looking for device'],
  [4, 'No device found'],
  [9, 'Idle'],
];

/**
 * Dark TeerBench theme (look pass 3: the light theme at 0.6 made the laptop the brightest flat
 * area on the right of the home view, out-shining the lamp pool). Every colour the window draws.
 */
const THEME = {
  bg: '#12161d',
  titleBar: NAVY,
  title: CREAM,
  titleMeta: 'rgba(244,236,216,0.45)',
  panel: '#19202a',
  panelLine: '#2a3442',
  grid: '#222a36',
  label: '#7d8898',
  axis: '#5f6a7a',
  trace: '#d8ccb0',
  cursor: EMBER,
  readoutIdle: '#4f5a6a',
  status: '#a4adba',
  logStamp: '#566172',
  logText: '#7d8898',
  logLatest: '#c3cad4',
} as const;

/** Screen brightness (multiplies the canvas): dim, the lamp pool is the room's one peak. */
const INTENSITY = 0.35;

/** A small desktop instrument window. Nothing here is a measurement: no device, flat baseline. */
export default defineScreenProp({
  prop: 'laptop',
  screen: 'laptop',
  width: 1024,
  height: 640,
  fps: 10,
  intensity: INTENSITY,
  stillAt: PLOT_SECONDS * 0.72, // reduced motion: a still with most of the trace drawn
  draw(g, t, _dt, w, h) {
    g.fillStyle = THEME.bg;
    g.fillRect(0, 0, w, h);
    // title bar
    g.fillStyle = THEME.titleBar;
    g.fillRect(0, 0, w, 44);
    g.fillStyle = THEME.title;
    g.font = `500 22px ${SERIF}`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillText('TeerBench', 18, 23);
    g.font = `400 13px ${MONO}`;
    g.fillStyle = THEME.titleMeta;
    g.textAlign = 'right';
    g.fillText('session 1', w - 18, 23);

    // plot panel
    const px = 40;
    const py = 84;
    const pw = 560;
    const ph = 300;
    g.fillStyle = THEME.panel;
    g.fillRect(px, py, pw, ph);
    g.strokeStyle = THEME.panelLine;
    g.lineWidth = 1;
    g.strokeRect(px + 0.5, py + 0.5, pw, ph);
    g.fillStyle = THEME.label;
    g.font = `400 13px ${MONO}`;
    g.textAlign = 'left';
    g.fillText('Impedance trace', px, py - 14);
    // axes + ticks
    g.strokeStyle = THEME.grid;
    for (let i = 1; i < 4; i++) {
      const y = py + (ph * i) / 4;
      g.beginPath();
      g.moveTo(px, Math.round(y) + 0.5);
      g.lineTo(px + pw, Math.round(y) + 0.5);
      g.stroke();
    }
    g.fillStyle = THEME.axis;
    g.textAlign = 'center';
    for (let i = 0; i <= 4; i++) {
      const x = px + (pw * i) / 4;
      g.fillText(`${(PLOT_SECONDS * i) / 4}`, x, py + ph + 18);
    }
    g.textAlign = 'left';
    g.fillText('time (s)', px + pw - 56, py + ph + 36);
    g.save();
    g.translate(px - 14, py + ph / 2);
    g.rotate(-Math.PI / 2);
    g.textAlign = 'center';
    g.fillText('Ω', 0, 0);
    g.restore();

    // the idle trace: a flat baseline with a few pixels of noise, drawn left to right
    const head = (t % PLOT_SECONDS) / PLOT_SECONDS;
    const n = Math.max(2, Math.floor(head * SAMPLES));
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const u = i / SAMPLES;
      const x = px + u * pw;
      const y = py + ph * 0.62 + noise(u * 55 + 3) * 2.2 + noise(u * 140) * 0.9;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = THEME.trace;
    g.lineWidth = 1.8;
    g.lineJoin = 'round';
    g.stroke();
    g.fillStyle = THEME.cursor;
    g.fillRect(px + head * pw - 1, py + ph * 0.62 - 4, 3, 8);

    // readout
    const rx = 640;
    g.fillStyle = THEME.label;
    g.font = `500 15px ${MONO}`;
    g.textAlign = 'left';
    g.fillText('Resistance', rx, py + 8);
    g.fillStyle = THEME.panel;
    g.fillRect(rx, py + 28, 344, 118);
    g.strokeStyle = THEME.panelLine;
    g.strokeRect(rx + 0.5, py + 28.5, 344, 118);
    g.fillStyle = THEME.readoutIdle;
    g.font = `500 72px ${MONO}`;
    g.textAlign = 'right';
    g.fillText('— Ω', rx + 326, py + 90);
    // status
    g.textAlign = 'left';
    g.fillStyle = THEME.cursor;
    g.beginPath();
    g.arc(rx + 8, py + 184, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = THEME.status;
    g.font = `500 17px ${MONO}`;
    g.fillText('No device', rx + 24, py + 185);

    // session log
    const ly = 430;
    g.fillStyle = THEME.label;
    g.font = `500 14px ${MONO}`;
    g.fillText('Session log', px, ly);
    g.fillStyle = THEME.panel;
    g.fillRect(px, ly + 14, w - 2 * px, 150);
    g.strokeStyle = THEME.panelLine;
    g.strokeRect(px + 0.5, ly + 14.5, w - 2 * px, 150);
    const entries: Array<[number, string]> = [];
    for (const e of LOG) if (t >= e[0]) entries.push(e);
    // after the opening lines, one quiet "waiting" line every 10 s
    for (let k = 1; 14 + (k - 1) * 10 <= t && k < 400; k++) entries.push([14 + (k - 1) * 10, 'Waiting for device']);
    const shown = entries.slice(-5);
    g.font = `400 15px ${MONO}`;
    shown.forEach(([when, msg], i) => {
      const s = Math.floor(when);
      const stamp = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      const y = ly + 38 + i * 26;
      g.fillStyle = THEME.logStamp;
      g.fillText(stamp, px + 14, y);
      g.fillStyle = i === shown.length - 1 ? THEME.logLatest : THEME.logText;
      g.fillText(msg, px + 84, y);
    });
  },
});
