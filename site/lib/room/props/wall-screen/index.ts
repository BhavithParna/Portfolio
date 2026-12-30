import { CREAM, EMBER, MONO, SERIF, clamp01, mulberry32 } from "../_shared/palette";
import { defineScreenProp } from "../_shared/screen";

interface Tile {
  label: string;
  value: number;
  target: number;
  /** Next retarget time, elapsed seconds. */
  next: number;
  min: number;
  max: number;
}

interface State {
  rand: () => number;
  tiles: Tile[];
  bars: number[];
  barTargets: number[];
  nextBars: number;
}

const BG = "#091827";
const PANEL = "#10263d";

export default defineScreenProp<State>({
  prop: "wall_screen",
  screen: "wall_screen",
  width: 1280,
  height: 720,
  fps: 8,
  init() {
    const rand = mulberry32(11);
    const mk = (label: string, v: number, min: number, max: number, next: number): Tile => ({
      label,
      value: v,
      target: v,
      next,
      min,
      max,
    });
    return {
      rand,
      tiles: [mk("Open", 14, 6, 22, 3), mk("Assigned", 9, 4, 16, 5), mk("Resolved", 41, 30, 60, 4)],
      bars: Array.from({ length: 12 }, () => 0.3 + rand() * 0.6),
      barTargets: Array.from({ length: 12 }, () => 0.3 + rand() * 0.6),
      nextBars: 6,
    };
  },
  draw(g, t, dt, w, h, s) {
    // values drift to a new target every few seconds, easing there; nothing snaps
    const k = 1 - Math.exp(-dt * 1.2);
    for (const tile of s.tiles) {
      if (t >= tile.next) {
        const delta = Math.round((s.rand() - 0.5) * 6);
        tile.target = Math.min(tile.max, Math.max(tile.min, Math.round(tile.target) + (delta || 1)));
        tile.next = t + 4 + s.rand() * 4;
      }
      tile.value += (tile.target - tile.value) * k;
    }
    if (t >= s.nextBars) {
      const i = Math.floor(s.rand() * s.barTargets.length);
      s.barTargets[i] = 0.25 + s.rand() * 0.7;
      s.nextBars = t + 2 + s.rand() * 3;
    }
    for (let i = 0; i < s.bars.length; i++) s.bars[i]! += (s.barTargets[i]! - s.bars[i]!) * k;

    g.fillStyle = BG;
    g.fillRect(0, 0, w, h);

    g.fillStyle = "rgba(244,236,216,0.7)";
    g.font = `500 28px ${SERIF}`;
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillText("Operations", 56, 56);

    // status row
    g.fillStyle = "#6fbf8f";
    g.beginPath();
    g.arc(w - 300, 56, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(244,236,216,0.6)";
    g.font = `400 18px ${MONO}`;
    g.textAlign = "left";
    g.fillText("All queues normal", w - 282, 57);
    g.fillStyle = "rgba(244,236,216,0.12)";
    g.fillRect(56, 92, w - 112, 1);

    // tiles
    const tw = (w - 112 - 2 * 28) / 3;
    const ty = 130;
    const th = 270;
    s.tiles.forEach((tile, i) => {
      const x = 56 + i * (tw + 28);
      const accent = i === 0;
      g.fillStyle = PANEL;
      g.fillRect(x, ty, tw, th);
      if (accent) {
        g.fillStyle = EMBER;
        g.fillRect(x, ty, 6, th);
      }
      g.fillStyle = "rgba(244,236,216,0.55)";
      g.font = `400 22px ${MONO}`;
      g.textAlign = "left";
      g.fillText(tile.label.toUpperCase(), x + 36, ty + 52);
      g.fillStyle = accent ? EMBER : CREAM;
      g.font = `500 150px ${SERIF}`;
      g.textAlign = "left";
      g.fillText(String(Math.round(tile.value)), x + 32, ty + 170);
    });

    // bar chart
    const cy = 440;
    const ch = 220;
    g.fillStyle = PANEL;
    g.fillRect(56, cy, w - 112, ch + 40);
    g.fillStyle = "rgba(244,236,216,0.55)";
    g.font = `400 17px ${MONO}`;
    g.textAlign = "left";
    g.fillText("LAST 12 PERIODS", 88, cy + 34);
    const n = s.bars.length;
    const areaX = 88;
    const areaW = w - 112 - 64;
    const bw = areaW / n;
    for (let i = 0; i < n; i++) {
      const bh = clamp01(s.bars[i]!) * (ch - 70);
      g.fillStyle = i === n - 1 ? "rgba(244,236,216,0.85)" : "rgba(244,236,216,0.32)";
      g.fillRect(areaX + i * bw + 8, cy + ch + 20 - bh, bw - 16, bh);
    }
  },
});
