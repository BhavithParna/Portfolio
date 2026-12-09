/**
 * The premonition rewind over the whole picture (engine/scare.ts): the room itself turns into
 * tape for a moment. Horizontal tracking bands crawl down, a few lines tear sideways, ◀◀ in the
 * corner. Motion, not flashing: the bands are dim and the picture's brightness stays put. Under
 * reduced motion it is only a short dim and the arrows, no bands.
 *
 * A canvas laid over the room's canvas, made when the rewind starts and removed after.
 */
export class RewindOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private lastDraw = -Infinity;

  constructor(host: HTMLElement, private readonly reduced: boolean) {
    const c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    // the tape's own: TapeUi (ui.ts) never hides it
    c.setAttribute('data-tape-own', '');
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;mix-blend-mode:normal;';
    const r = host.getBoundingClientRect();
    // a coarse canvas: the bands are soft anyway, and it costs nothing
    c.width = Math.max(64, Math.round(r.width / 3));
    c.height = Math.max(36, Math.round(r.height / 3));
    host.appendChild(c);
    this.canvas = c;
    this.g = c.getContext('2d')!;
  }

  /** `k` 0..1 through the rewind, `t` seconds since it began. */
  draw(k: number, t: number): void {
    if (t - this.lastDraw < 1 / 30) return;
    this.lastDraw = t;
    const { g, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    // in and out over a tenth of the rewind
    const env = Math.min(1, k / 0.1, (1 - k) / 0.1);
    if (this.reduced) {
      g.fillStyle = `rgba(4,6,10,${0.35 * env})`;
      g.fillRect(0, 0, W, H);
    } else {
      g.fillStyle = `rgba(10,14,24,${0.22 * env})`;
      g.fillRect(0, 0, W, H);
      // three bands crawling down, each a smear of lighter lines
      for (let b = 0; b < 3; b++) {
        const y = ((t * (0.9 + b * 0.35) + b * 0.37) % 1.2) * H - 0.1 * H;
        const bh = H * (0.05 + 0.03 * b);
        const grd = g.createLinearGradient(0, y, 0, y + bh);
        grd.addColorStop(0, 'rgba(255,255,255,0)');
        grd.addColorStop(0.5, `rgba(220,230,255,${0.14 * env})`);
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        g.fillRect(0, y, W, bh);
        // torn lines in the band
        for (let i = 0; i < 6; i++) {
          const ly = y + (bh * i) / 6;
          const dx = (Math.sin(ly * 12.9898 + t * 40) * 0.5 + 0.5) * W * 0.25;
          g.fillStyle = `rgba(0,0,0,${0.25 * env})`;
          g.fillRect(dx, ly, W * 0.5, 1);
        }
      }
      // the head-switching smear along the bottom
      g.fillStyle = `rgba(200,210,230,${0.08 * env})`;
      g.fillRect(0, H * 0.94, W, H * 0.06);
    }
    const px = Math.max(10, Math.round(H * 0.06));
    g.font = `600 ${px}px "JetBrains Mono", ui-monospace, monospace`;
    g.textBaseline = 'top';
    g.fillStyle = `rgba(0,0,0,${0.6 * env})`;
    g.fillText('◀◀ REW', px * 1.6 + 1, px * 1.4 + 1);
    g.fillStyle = `rgba(240,242,236,${0.92 * env})`;
    g.fillText('◀◀ REW', px * 1.6, px * 1.4);
  }

  dispose(): void {
    this.canvas.remove();
  }
}

const SMEAR_ID = 'room-tape-smear';

/**
 * The reveal's frame (engine/scare.ts): film grain over the picture and a chromatic smear on the
 * room's canvas itself (an SVG filter: red pulled one way and blurred along the line, blue the
 * other), for the 0.7 s the figure is seen. The grain is fine and low in contrast; under reduced
 * motion it is drawn once and holds still.
 */
export class RevealFx {
  private readonly grain: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly img: ImageData;
  private lastDraw = -Infinity;
  private readonly prevFilter: string;

  constructor(host: HTMLElement, private readonly target: HTMLCanvasElement | null, private readonly reduced: boolean) {
    const c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    c.setAttribute('data-tape-own', '');
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;mix-blend-mode:screen;opacity:0.16;image-rendering:pixelated;';
    const r = host.getBoundingClientRect();
    c.width = Math.max(64, Math.round(r.width / 2));
    c.height = Math.max(36, Math.round(r.height / 2));
    host.appendChild(c);
    this.grain = c;
    this.g = c.getContext('2d')!;
    this.img = this.g.createImageData(c.width, c.height);
    if (!document.getElementById(SMEAR_ID)) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('id', SMEAR_ID);
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('data-tape-own', '');
      svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;';
      svg.innerHTML = `<filter id="${SMEAR_ID}-f" color-interpolation-filters="sRGB" x="-2%" y="0" width="104%" height="100%">
        <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="r"/>
        <feGaussianBlur in="r" stdDeviation="4 0" result="rb"/>
        <feOffset in="rb" dx="5" dy="0" result="r2"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="g"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="b"/>
        <feOffset in="b" dx="-3" dy="0" result="b2"/>
        <feBlend in="r2" in2="g" mode="screen" result="rg"/>
        <feBlend in="rg" in2="b2" mode="screen"/>
      </filter>`;
      document.body.appendChild(svg);
    }
    this.prevFilter = target?.style.filter ?? '';
    if (target) target.style.filter = `url(#${SMEAR_ID}-f)`;
    this.draw(0);
  }

  /** `t` seconds since the reveal began. */
  draw(t: number): void {
    if (this.reduced && this.lastDraw > -Infinity) return;
    if (t - this.lastDraw < 1 / 24) return;
    this.lastDraw = t;
    const d = this.img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.random() < 0.5 ? 0 : Math.floor(Math.random() * 70);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    this.g.putImageData(this.img, 0, 0);
  }

  dispose(): void {
    this.grain.remove();
    if (this.target) this.target.style.filter = this.prevFilter;
    document.getElementById(SMEAR_ID)?.remove();
  }
}
