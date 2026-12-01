import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { defineProp, type PropContext, type PropModule } from '../types';
import { LEVEL_COUNT, LEVEL_NAMES, drawLevel } from './levels';
import { feedAt, hash01, TV_FEED } from './schedule';

/**
 * The TV (direction 2). Idle: a camcorder tape of empty liminal levels (levels.ts), each held a
 * few seconds, then torn to the next (schedule.ts), with scanlines, tracking noise and a
 * timestamp. Clicking it starts the room's red event (engine/scare.ts): the feed drops to red
 * static with a figure in it. Nothing here changes faster than three times a second except
 * fine, low-contrast snow. Under reduced motion one level is drawn once and held.
 */
const W = 480;
const H = 270;
/** Redraws a second (the walk forward, the snow). */
const FPS = 10;
/** Screen brightness (multiplies the canvas). */
const INTENSITY = 0.42;
/** Snow over the picture (0..1). */
const SNOW = 0.07;

function makeNoise(w: number, h: number, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = Math.floor(hash01(i, seed) * 256);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

export default defineProp({
  ids: ['tv'],
  create(ctx: PropContext): PropModule {
    let canvas: HTMLCanvasElement | null = null;
    let g: CanvasRenderingContext2D | null = null;
    let back: HTMLCanvasElement | null = null;
    let bg: CanvasRenderingContext2D | null = null;
    let noise: HTMLCanvasElement | null = null;
    let texture: CanvasTexture | null = null;
    let unregister: (() => void) | null = null;
    let elapsed = 0;
    let lastDraw = -Infinity;
    let scareT = 0;
    let wasScare = false;
    let frameNo = 0;

    const snow = (alpha: number) => {
      if (!g || !noise) return;
      g.globalAlpha = alpha;
      const ox = Math.floor(hash01(frameNo, 3) * 120);
      const oy = Math.floor(hash01(frameNo, 5) * 60);
      g.drawImage(noise, ox, oy, W / 2, H / 2, 0, 0, W, H);
      g.globalAlpha = 1;
    };

    const overlay = (t: number, label: string, still: boolean) => {
      if (!g || !canvas) return;
      // tracking band: a strip a few lines high, pushed sideways, crawling up the picture
      if (!still) {
        const y = H - ((t * 21) % (H + 80)) + 20;
        if (y > 0 && y < H - 14) {
          g.drawImage(canvas, 0, y, W, 12, 9, y, W, 12);
          g.fillStyle = 'rgba(255,255,255,0.07)';
          g.fillRect(0, y, W, 2);
        }
      }
      // head-switching noise along the bottom edge
      g.drawImage(canvas, 0, H - 7, W, 7, -14, H - 7, W, 7);
      snow(SNOW);
      // scanlines
      g.fillStyle = 'rgba(0,0,0,0.16)';
      for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
      // the camcorder's own text
      g.font = '600 13px "JetBrains Mono", ui-monospace, monospace';
      g.textBaseline = 'top';
      g.shadowColor = 'rgba(0,0,0,0.8)';
      g.shadowOffsetX = 1;
      g.shadowOffsetY = 1;
      g.fillStyle = 'rgba(240,240,232,0.92)';
      g.fillText('PLAY ▶', 16, 14);
      g.textAlign = 'right';
      g.fillText('SP', W - 16, 14);
      const s = Math.floor(t) + 14 * 60 + 7;
      const mm = String(Math.floor(s / 60) % 60).padStart(2, '0');
      const ss = String(s % 60).padStart(2, '0');
      g.fillText(`AM 2:${mm}:${ss}`, W - 16, H - 46);
      g.fillText('NOV. 18 1998', W - 16, H - 30);
      g.textAlign = 'left';
      g.fillText(label, 16, H - 30);
      g.shadowColor = 'transparent';
      g.shadowOffsetX = 0;
      g.shadowOffsetY = 0;
    };

    const drawFeed = (t: number, still: boolean) => {
      if (!g || !bg || !back) return;
      const f = still ? { level: 0, next: 1, phase: 'hold' as const, k: 0, index: 0, step: 0 } : feedAt(t);
      drawLevel(g, f.level, t, W, H);
      if (f.phase === 'glitch') {
        // the tear: bands of the next level cut into this one, slid sideways; the pattern holds
        // for TV_FEED.glitchStep, so it changes three times in the tear and no faster
        drawLevel(bg, f.next, t, W, H);
        const key = f.index * 16 + f.step;
        const lead = (f.step + 1) / Math.ceil(TV_FEED.glitch / TV_FEED.glitchStep + 1);
        let y = 0;
        let i = 0;
        while (y < H) {
          const bh = 8 + Math.floor(hash01(key, 40 + i) * 46);
          const fromNext = hash01(key, 80 + i) < lead;
          const dx = Math.round((hash01(key, 120 + i) - 0.5) * 70);
          g.drawImage(fromNext ? back : g.canvas, 0, y, W, bh, dx, y, W, bh);
          if (hash01(key, 160 + i) < 0.18) {
            g.fillStyle = 'rgba(230,230,220,0.16)';
            g.fillRect(0, y, W, 2);
          }
          y += bh;
          i += 1;
        }
      }
      overlay(t, LEVEL_NAMES[(f.phase === 'glitch' && f.step > 0 ? f.next : f.level) % LEVEL_COUNT]!, still);
    };

    const drawScare = (t: number, still: boolean) => {
      if (!g) return;
      const bgGrad = g.createRadialGradient(W / 2, H * 0.45, 10, W / 2, H / 2, W * 0.6);
      bgGrad.addColorStop(0, '#a01410');
      bgGrad.addColorStop(1, '#2a0303');
      g.fillStyle = bgGrad;
      g.fillRect(0, 0, W, H);
      snow(0.5);
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = '#d0201a';
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
      // the figure: head and shoulders, coming slowly closer
      const k = still ? 0.5 : Math.min(1, t / 14);
      const s = 0.8 + 0.75 * k;
      const cx = W / 2;
      const cy = H * (0.5 + 0.06 * k);
      g.fillStyle = '#050101';
      g.beginPath();
      g.ellipse(cx, cy - 46 * s, 21 * s, 27 * s, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(cx - 12 * s, cy - 24 * s);
      g.lineTo(cx + 12 * s, cy - 24 * s);
      g.quadraticCurveTo(cx + 62 * s, cy - 14 * s, cx + 70 * s, cy + 40 * s);
      g.lineTo(cx + 76 * s, H + 10);
      g.lineTo(cx - 76 * s, H + 10);
      g.lineTo(cx - 70 * s, cy + 40 * s);
      g.quadraticCurveTo(cx - 62 * s, cy - 14 * s, cx - 12 * s, cy - 24 * s);
      g.fill();
      g.fillStyle = 'rgba(0,0,0,0.3)';
      for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
      g.font = '600 13px "JetBrains Mono", ui-monospace, monospace';
      g.textBaseline = 'top';
      g.fillStyle = 'rgba(255,170,160,0.9)';
      g.fillText('NO SIGNAL', 16, 14);
    };

    const render = () => {
      if (!g || !texture) return;
      lastDraw = elapsed;
      frameNo += 1;
      g.save();
      if (ctx.scare?.active) drawScare(scareT, ctx.reducedMotion);
      else drawFeed(elapsed, ctx.reducedMotion);
      g.restore();
      texture.needsUpdate = true;
    };

    return {
      mount() {
        if (!ctx.screens.includes('tv')) {
          console.warn('[room] tv: no "tv" screen mesh');
          return;
        }
        canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        g = canvas.getContext('2d');
        back = document.createElement('canvas');
        back.width = W;
        back.height = H;
        bg = back.getContext('2d');
        noise = makeNoise(W / 2 + 120, H / 2 + 60, 11);
        texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.anisotropy = 4;
        render();
        unregister = ctx.registerScreen('tv', texture, { intensity: INTENSITY });
      },
      frame(dt) {
        const scare = ctx.scare?.active === true;
        if (scare !== wasScare) {
          wasScare = scare;
          scareT = 0;
          render();
          return;
        }
        if (ctx.reducedMotion) return;
        elapsed += dt;
        if (scare) scareT += dt;
        if (elapsed - lastDraw >= 1 / FPS) render();
      },
      pointer(e) {
        if (e.type === 'click') ctx.scare?.toggle();
      },
      focus() {},
      blur() {},
      dispose() {
        unregister?.();
        unregister = null;
        texture?.dispose();
        texture = null;
        g = null;
        bg = null;
        canvas = null;
        back = null;
        noise = null;
      },
    };
  },
});
