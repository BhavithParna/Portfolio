import {
  CanvasTexture,
  LinearFilter,
  SRGBColorSpace,
  Vector3,
  VideoTexture,
  type Material,
  type Mesh,
  type MeshBasicMaterial,
  type Texture,
} from 'three';
import { defineProp, type PropContext, type PropModule } from '../types';
import { MONO } from '../_shared/palette';
import { crtUniforms, fitFor, patchCrt } from './crt';

/**
 * The TV (direction 2). Idle it plays a tape: a 40 s found-footage VHS loop of an empty office
 * corridor on a security camera, made with HyperFrames from public-domain and CC0 footage
 * (room-src/video/tv-horror/, licences in plan/LICENSES.md). The video is muted, loops, and is
 * fetched only once the screen has been drawn and the browser is idle; it pauses while the
 * screen is off camera, the room is not drawing, or the tab is hidden. Until it can play (or if it
 * cannot load, or under reduced motion) the screen shows the tape's poster frame under snow.
 *
 * Clicking the TV starts the room's red event (engine/scare.ts): while it runs the feed drops to
 * red static with a figure in it, as before. The screen material gets a light CRT treatment
 * (crt.ts) that fits the 4:3 picture to whatever shape the screen mesh is.
 */
const VIDEO = {
  sources: [
    { src: '/room/video/tv-horror.mp4', type: 'video/mp4' },
    { src: '/room/video/tv-horror.webm', type: 'video/webm' },
  ],
  poster: '/room/video/tv-horror-poster.jpg',
  aspect: 4 / 3,
  /** The screen counts as seen for this long after it was last drawn (ms). */
  seenFor: 600,
  /** The room stopped calling frame() for this long: pause (ms). */
  staleAfter: 1200,
} as const;

/** Fallback / scare canvas. */
const W = 320;
const H = 240;
/** Fallback redraws a second. */
const FPS = 10;
/** Screen brightness (multiplies the picture). */
const INTENSITY = 0.5;

/** Hash of an integer to 0..1. */
function hash01(n: number, salt = 0): number {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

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

/** Width / height of a screen mesh, measured in its own plane (flat or bowed glass). */
function screenAspect(meshes: readonly Mesh[]): number {
  const mesh = meshes[0];
  if (!mesh) return VIDEO.aspect;
  const pos = mesh.geometry.getAttribute('position');
  const nrm = mesh.geometry.getAttribute('normal');
  if (!pos || !nrm) return VIDEO.aspect;
  mesh.updateWorldMatrix(true, false);
  const n = new Vector3().fromBufferAttribute(nrm, 0).transformDirection(mesh.matrixWorld);
  const up = new Vector3(0, 1, 0).addScaledVector(n, -n.y);
  if (up.lengthSq() < 1e-6) return VIDEO.aspect;
  up.normalize();
  const right = new Vector3().crossVectors(up, n).normalize();
  const p = new Vector3();
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const m of meshes) {
    const a = m.geometry.getAttribute('position');
    if (!a) continue;
    m.updateWorldMatrix(true, false);
    for (let i = 0; i < a.count; i++) {
      p.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld);
      const x = p.dot(right);
      const y = p.dot(up);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  const w = x1 - x0;
  const h = y1 - y0;
  return w > 0 && h > 0 ? w / h : VIDEO.aspect;
}

export default defineProp({
  ids: ['tv'],
  create(ctx: PropContext): PropModule {
    let canvas: HTMLCanvasElement | null = null;
    let g: CanvasRenderingContext2D | null = null;
    let noise: HTMLCanvasElement | null = null;
    let canvasTex: CanvasTexture | null = null;
    let poster: HTMLImageElement | null = null;
    let video: HTMLVideoElement | null = null;
    let videoTex: VideoTexture | null = null;
    let videoReady = false;
    let videoFailed = false;
    let loadQueued = false;
    let unregister: (() => void) | null = null;
    let screenMeshes: Mesh[] = [];
    let material: MeshBasicMaterial | null = null;
    const restoreHooks: Array<() => void> = [];
    let watchdog = 0;
    let idleHandle = 0;
    let lastSeen = -Infinity;
    let lastFrameAt = -Infinity;
    let elapsed = 0;
    let lastDraw = -Infinity;
    let scareT = 0;
    let wasScare = false;
    let frameNo = 0;
    const abort = new AbortController();

    const now = () => performance.now();

    const snow = (alpha: number) => {
      if (!g || !noise) return;
      g.globalAlpha = alpha;
      const ox = Math.floor(hash01(frameNo, 3) * 60);
      const oy = Math.floor(hash01(frameNo, 5) * 30);
      g.drawImage(noise, ox, oy, W / 2, H / 2, 0, 0, W, H);
      g.globalAlpha = 1;
    };

    /** The tape's poster frame under light snow (before the video plays, or instead of it). */
    const drawFallback = () => {
      if (!g) return;
      if (poster?.complete && poster.naturalWidth) g.drawImage(poster, 0, 0, W, H);
      else {
        g.fillStyle = '#0d0e10';
        g.fillRect(0, 0, W, H);
      }
      snow(ctx.reducedMotion ? 0.06 : 0.1);
    };

    const drawScare = (t: number, still: boolean) => {
      if (!g) return;
      const bgGrad = g.createRadialGradient(W / 2, H * 0.45, 6, W / 2, H / 2, W * 0.6);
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
      const s = (0.8 + 0.75 * k) * (H / 270);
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
      g.font = `600 11px ${MONO}`;
      g.textBaseline = 'top';
      g.fillStyle = 'rgba(255,170,160,0.9)';
      g.fillText('NO SIGNAL', 14, 12);
    };

    const renderCanvas = () => {
      if (!g || !canvasTex) return;
      lastDraw = elapsed;
      frameNo += 1;
      g.save();
      if (ctx.scare?.active) drawScare(scareT, ctx.reducedMotion);
      else drawFallback();
      g.restore();
      canvasTex.needsUpdate = true;
    };

    /** Which picture the screen shows now. */
    const showing = (): Texture | null => {
      if (ctx.scare?.active || !videoReady || !videoTex) return canvasTex;
      return videoTex;
    };

    const syncMap = () => {
      if (!material) return;
      const want = showing();
      if (material.map !== want) {
        material.map = want;
        material.needsUpdate = true;
      }
    };

    const wantPlaying = () =>
      videoReady &&
      !ctx.scare?.active &&
      !document.hidden &&
      now() - lastSeen < VIDEO.seenFor &&
      now() - lastFrameAt < VIDEO.staleAfter;

    const syncPlayback = () => {
      if (!video) return;
      if (wantPlaying()) {
        if (video.paused) video.play().catch(() => undefined);
      } else if (!video.paused) video.pause();
    };

    const startLoad = () => {
      if (video || videoFailed || ctx.reducedMotion) return;
      const v = document.createElement('video');
      v.muted = true;
      v.defaultMuted = true;
      v.loop = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('muted', '');
      v.crossOrigin = 'anonymous';
      v.preload = 'auto';
      v.disablePictureInPicture = true;
      for (const s of VIDEO.sources) {
        const el = document.createElement('source');
        el.src = s.src;
        el.type = s.type;
        v.appendChild(el);
      }
      const fail = () => {
        if (videoFailed) return;
        videoFailed = true;
        videoReady = false;
        console.warn('[room] tv: the tape did not load; showing its poster');
        syncMap();
      };
      // a <source> that fails fires on the source; the last one failing means no tape
      v.lastElementChild?.addEventListener('error', fail, { signal: abort.signal });
      v.addEventListener('error', fail, { signal: abort.signal });
      v.addEventListener(
        'canplay',
        () => {
          if (videoFailed || videoReady) return;
          const tex = new VideoTexture(v);
          tex.colorSpace = SRGBColorSpace;
          tex.minFilter = LinearFilter;
          tex.magFilter = LinearFilter;
          tex.generateMipmaps = false;
          videoTex = tex;
          videoReady = true;
          syncMap();
          syncPlayback();
        },
        { signal: abort.signal },
      );
      video = v;
      v.load();
    };

    const queueLoad = () => {
      if (loadQueued || ctx.reducedMotion) return;
      loadQueued = true;
      const w = window as Window & {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      };
      if (w.requestIdleCallback) idleHandle = w.requestIdleCallback(startLoad, { timeout: 2500 });
      else idleHandle = window.setTimeout(startLoad, 1200);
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
        noise = makeNoise(W / 2 + 60, H / 2 + 30, 11);
        canvasTex = new CanvasTexture(canvas);
        canvasTex.colorSpace = SRGBColorSpace;
        canvasTex.minFilter = LinearFilter;
        canvasTex.generateMipmaps = false;
        poster = new Image();
        poster.decoding = 'async';
        poster.addEventListener('load', () => renderCanvas(), { signal: abort.signal });
        poster.src = VIDEO.poster;
        renderCanvas();
        unregister = ctx.registerScreen('tv', canvasTex, { intensity: INTENSITY });

        // the material the engine made for this screen: CRT patch, and swapped maps from here on
        screenMeshes = ctx.meshes.filter((m) => {
          const mat = m.material as Material | Material[];
          return !Array.isArray(mat) && mat.name === 'screen:tv';
        });
        material = (screenMeshes[0]?.material as MeshBasicMaterial | undefined) ?? null;
        if (material) {
          patchCrt(material, crtUniforms(fitFor(screenAspect(screenMeshes), VIDEO.aspect)));
        }
        // drawn this frame = on camera (after frustum culling); that is what "seen" means here
        for (const m of screenMeshes) {
          const prev = m.onBeforeRender;
          m.onBeforeRender = function (...args) {
            lastSeen = now();
            prev.apply(this, args);
          };
          restoreHooks.push(() => (m.onBeforeRender = prev));
        }

        document.addEventListener('visibilitychange', syncPlayback, { signal: abort.signal });
        // the room can stop drawing without telling props (route change, held loop): pause then
        watchdog = window.setInterval(syncPlayback, 1000);
      },
      frame(dt) {
        lastFrameAt = now();
        const scare = ctx.scare?.active === true;
        if (scare !== wasScare) {
          wasScare = scare;
          scareT = 0;
          renderCanvas();
          syncMap();
        }
        if (!video && now() - lastSeen < VIDEO.seenFor) queueLoad();
        syncPlayback();
        if (ctx.reducedMotion) return;
        elapsed += dt;
        if (scare) scareT += dt;
        // the canvas only matters while it is the picture
        if (showing() === canvasTex && elapsed - lastDraw >= 1 / FPS) renderCanvas();
      },
      pointer(e) {
        if (e.type === 'click') ctx.scare?.toggle();
      },
      focus() {},
      blur() {},
      dispose() {
        abort.abort();
        window.clearInterval(watchdog);
        const w = window as Window & { cancelIdleCallback?: (h: number) => void };
        if (w.cancelIdleCallback) w.cancelIdleCallback(idleHandle);
        window.clearTimeout(idleHandle);
        for (const r of restoreHooks.splice(0)) r();
        if (material) material.map = canvasTex;
        unregister?.();
        unregister = null;
        if (video) {
          video.pause();
          video.removeAttribute('src');
          for (const s of [...video.querySelectorAll('source')]) s.remove();
          video.load();
        }
        video = null;
        videoTex?.dispose();
        videoTex = null;
        canvasTex?.dispose();
        canvasTex = null;
        material = null;
        g = null;
        canvas = null;
        noise = null;
        poster = null;
      },
    };
  },
});
