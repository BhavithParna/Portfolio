import { CREAM, EMBER, MONO, SERIF, TEXT } from '../_shared/palette';
import { defineScreenProp } from '../_shared/screen';

const ROWS: Array<[string, string]> = [
  ['Daily check-in', 'Done'],
  ['Trusted contacts', '3 saved'],
];

/** Static app home with one slow breathing highlight (6 s period). */
export default defineScreenProp({
  prop: 'phone',
  screen: 'phone',
  width: 540,
  height: 1140,
  fps: 6,
  draw(g, t, _dt, w, h) {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#102842');
    bg.addColorStop(1, '#0a1a2c');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    g.fillStyle = CREAM;
    g.font = `600 64px ${SERIF}`;
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.fillText('ZeroRisk', 44, 170);
    g.fillStyle = EMBER;
    g.beginPath();
    g.arc(w - 60, 138, 9, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = 'rgba(244,236,216,0.5)';
    g.font = `400 20px ${MONO}`;
    g.fillText('STATUS', 44, 330);
    g.fillStyle = CREAM;
    g.font = `500 76px ${TEXT}`;
    g.fillText('All clear', 44, 420);
    g.fillStyle = 'rgba(244,236,216,0.6)';
    g.font = `400 28px ${TEXT}`;
    g.fillText('Nothing needs you today.', 44, 468);

    const breath = 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / 6);
    ROWS.forEach(([label, value], i) => {
      const y = 560 + i * 130;
      g.fillStyle = i === 0 ? `rgba(232,118,63,${(0.08 + 0.1 * breath).toFixed(3)})` : 'rgba(244,236,216,0.06)';
      g.fillRect(36, y, w - 72, 108);
      if (i === 0) {
        g.fillStyle = `rgba(232,118,63,${(0.45 + 0.4 * breath).toFixed(3)})`;
        g.fillRect(36, y, 5, 108);
      }
      g.fillStyle = CREAM;
      g.font = `500 32px ${TEXT}`;
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.fillText(label, 68, y + 54);
      g.fillStyle = 'rgba(244,236,216,0.55)';
      g.font = `400 22px ${MONO}`;
      g.textAlign = 'right';
      g.fillText(value, w - 68, y + 54);
    });
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
  },
});
