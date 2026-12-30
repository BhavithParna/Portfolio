import type { Channel } from "./channels";
import { paintDigits, paintTitle } from "./paint";
import { MEAN, PICTURE, SET, VERT } from "./shaders";

/* The television. The set, the wall and the wood are three light passes rendered from the room's own model
   (amb: moonlight, glow: lit by a white picture, mask: the glass), so the room takes the colour of whatever is on. */

const DIR = "/images/index/";
/** design units: the render is 2000 x 1180, and these are where the parts landed in it */
export const GEO = {
  w: 2000,
  h: 1180,
  glass: [
    [299.1, 195.1],
    [868.8, 194.7],
    [866.9, 623.7],
    [301.9, 635.1],
  ] as Pt[],
  plate: [
    [912, 157.3],
    [1088.2, 157.4],
    [1087.9, 200.6],
    [911.8, 200.8],
  ] as Pt[],
  knob: [1005.5, 283.3] as Pt,
  knobHalf: 63.13,
  left: 194,
  right: 1118,
  top: 113.8,
  bottom: 793,
};
type Pt = [number, number];
export type Cam = { s: number; x: number; y: number };

const PW = 1280,
  PH = 960;
const TUNE_MS = 820;
const STEP = 1 / 20;

type Tex = { tex: WebGLTexture; w: number; h: number };
type Slot = {
  ch: Channel;
  index: number;
  type: WebGLTexture;
  pics: (Tex | null)[];
  at: number;
  since: number;
  video?: HTMLVideoElement;
  videoTex?: WebGLTexture;
  ready: boolean;
  shown?: boolean;
};

/** maps the quad to the unit square (returned as a column-major inverse homography) */
function toUnit(q: Pt[]): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2,
    dx2 = x3 - x2,
    sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2,
    dy2 = y3 - y2,
    sy = y0 - y1 + y2 - y3;
  const D = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / D,
    h = (dx1 * sy - sx * dy1) / D;
  const a = x1 - x0 + g * x1,
    b = x3 - x0 + h * x3,
    c = x0;
  const d = y1 - y0 + g * y1,
    e = y3 - y0 + h * y3,
    f = y0;
  const m = [
    e - f * h,
    c * h - b,
    b * f - c * e,
    f * g - d,
    a - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d,
  ];
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

export const ease = (t: number) => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2);

export class Television {
  private gl: WebGL2RenderingContext;
  private prog: Record<"pic" | "mean" | "set", { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }>;
  private tex: Record<string, WebGLTexture> = {};
  private picTex!: WebGLTexture;
  private picFb!: WebGLFramebuffer;
  private meanTex!: WebGLTexture;
  private meanFb!: WebGLFramebuffer;
  private cache = new Map<string, Promise<Tex>>();
  private digitTex: WebGLTexture;
  private digitCanvas = document.createElement("canvas");
  private now!: Slot;
  private was: Slot | null = null;
  private tuneAt = -1e9;
  private dir = 1;
  private dialFrom = 0;
  private dialTo = 0;
  private dialAt = -1e9;
  private raf = 0;
  private dead = false;
  private meanCold = 3;
  private camFrom: Cam = { s: 1, x: 0, y: 0 };
  private camTo: Cam = { s: 1, x: 0, y: 0 };
  private camAt = -1e9;
  private camMs = 1;
  private dimFrom = 0;
  private dimTo = 0;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private fade = 0;
  private big = false;
  private onAt = -1;
  private held = false;
  private restUntil = 0;
  private lastFrame = 0;
  private odd = false;
  /** called every frame with the camera, so the page can keep its own layer locked to the glass */
  onCam: ((cam: Cam, dim: number) => void) | null = null;
  /** the colour the room is lit with, a few times a second, for things drawn outside this canvas */
  onLight: ((rgb: number[]) => void) | null = null;
  private pbo: WebGLBuffer | null = null;
  private sync: WebGLSync | null = null;
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private canvas: HTMLCanvasElement,
    small: boolean,
    private ready: () => void,
  ) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    gl.bindVertexArray(gl.createVertexArray());
    this.prog = { pic: this.program(PICTURE), mean: this.program(MEAN), set: this.program(SET) };
    [this.picTex, this.picFb] = this.target(PW, PH, true);
    [this.meanTex, this.meanFb] = this.target(1, 1, false);
    this.digitCanvas.width = 528;
    this.digitCanvas.height = 130;
    this.digitTex = this.blank();
    const s = small ? "-m" : "";
    const load = async (k: string, src: string) => {
      this.tex[k] = (await this.image(DIR + src)).tex;
    };
    void Promise.all([
      load("amb", `amb${s}.webp`),
      load("glow", `glow${s}.webp`),
      load("mask", `mask${s}.webp`),
      load("dial", "dial.webp"),
    ]).then(() => {
      if (this.dead) return;
      this.onAt = performance.now();
      this.ready();
      this.raf = requestAnimationFrame(this.frame);
    });
  }

  // ── the page's side ──

  size(w: number, h: number, dpr: number, fade: number, big: boolean) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.fade = fade;
    this.restUntil = 0;
    const W = Math.round(w * dpr),
      H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    if (big !== this.big) {
      this.big = big;
      if (this.now) this.title(this.now);
    }
  }

  /** nothing can be seen of the set: draw nothing until it can */
  hold(on: boolean) {
    this.held = on;
  }
  /** the page is moving under a finger: leave the GPU to it */
  scrolled() {
    this.restUntil = performance.now() + 140;
  }

  look(cam: Cam, dim: number, ms: number) {
    const n = performance.now();
    this.camFrom = this.cam(n);
    this.dimFrom = this.dim(n);
    this.camTo = cam;
    this.dimTo = dim;
    this.camAt = n;
    this.camMs = this.still || !ms ? 1 : ms;
  }

  tune(ch: Channel, index: number, dir: number, cut = false) {
    const n = performance.now();
    const gl = this.gl;
    if (this.was && this.was !== this.now) gl.deleteTexture(this.was.type);
    if (this.now?.video) this.stop();
    this.was = this.now ?? null;
    const slot: Slot = { ch, index, type: this.blank(), pics: ch.pics.map(() => null), at: 0, since: n, ready: false };
    this.now = slot;
    this.title(slot);
    ch.pics.forEach((p, i) => {
      const take = () =>
        this.image(p.src).then(
          (t) => {
            slot.pics[i] = t;
          },
          () => undefined,
        );
      if (i === 0)
        void take().then(() => {
          slot.ready = true;
          slot.since = performance.now();
        });
      else
        setTimeout(() => {
          if (this.now === slot) void take();
        }, 900 * i);
    });
    if (!ch.pics.length) slot.ready = true;
    this.dir = dir < 0 ? -1 : 1;
    this.tuneAt = cut || this.still || !this.was ? -1e9 : n;
    this.dialFrom = this.dial(n);
    let to = index * STEP;
    to += Math.round(this.dialFrom - to);
    if (dir > 0 && to < this.dialFrom - 1e-3) to += 1;
    if (dir < 0 && to > this.dialFrom + 1e-3) to -= 1;
    this.dialTo = Math.abs(to - this.dialFrom) > 0.55 ? index * STEP + Math.round(this.dialFrom - index * STEP) : to;
    this.dialAt = this.tuneAt < 0 ? -1e9 : n;
    paintDigits(this.digitCanvas, index + 1);
    this.upload(this.digitTex, this.digitCanvas, true);
  }

  /** what the remote has typed so far, on the set's own display; null puts the channel back */
  typed(n: number | null) {
    paintDigits(this.digitCanvas, n ?? this.now.index + 1);
    this.upload(this.digitTex, this.digitCanvas, true);
  }

  /** fetch the neighbours so a change never waits on the network */
  warm(list: Channel[]) {
    for (const c of list) if (c.pics[0]) void this.image(c.pics[0].src).catch(() => undefined);
  }

  /** run the tape on the glass, with its sound; only ever called from a click */
  async play(v: HTMLVideoElement) {
    const s = this.now;
    s.video = v;
    s.videoTex = this.blank();
    v.currentTime = 0;
    await v.play();
  }
  stop() {
    const s = this.now;
    s.video?.pause();
    if (s.videoTex) this.gl.deleteTexture(s.videoTex);
    s.video = undefined;
    s.videoTex = undefined;
  }
  /** redraw the words on the glass (the song that is playing) */
  retitle(line?: string) {
    this.title(this.now, line);
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  // ── drawing ──

  private p01(n: number, at: number, ms: number) {
    return Math.min(1, Math.max(0, (n - at) / ms));
  }
  private cam(n: number): Cam {
    const k = ease(this.p01(n, this.camAt, this.camMs)),
      a = this.camFrom,
      b = this.camTo;
    // zoom about the fixed point of the move: scale in log space, and the offsets follow it
    const s = a.s * (b.s / a.s) ** k;
    const m = Math.abs(b.s - a.s) < 1e-4 ? k : (s - a.s) / (b.s - a.s);
    return { s, x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m };
  }
  private dim(n: number) {
    const k = this.p01(n, this.camAt, this.camMs);
    const t = this.dimTo > this.dimFrom ? Math.min(1, k * 1.9) : Math.max(0, k * 2 - 0.75) / 1.25;
    return this.dimFrom + (this.dimTo - this.dimFrom) * t * t * (3 - 2 * t);
  }
  private dial(n: number) {
    const k = this.p01(n, this.dialAt, 420);
    return this.dialFrom + (this.dialTo - this.dialFrom) * (1 - (1 - k) ** 3);
  }

  private title(slot: Slot, line?: string) {
    const c = paintTitle(slot.ch, this.big, line);
    this.upload(slot.type, c, true);
  }

  private crop(t: Tex | null, ch: Channel, i: number): [number, number, number, number] {
    if (!t) return [0, 0, 1, 1];
    const { x = 0.5, y = 0.5 } = ch.pics[i] ?? {};
    const a = t.w / t.h,
      b = PW / PH;
    const sx = a > b ? b / a : 1,
      sy = a > b ? 1 : a / b;
    const fit = (c: number, s: number) => Math.min(1 - s, Math.max(0, c - s / 2));
    return [fit(x, sx), fit(y, sy), sx, sy];
  }

  private frame = (n: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    const gap = n - this.lastFrame;
    this.lastFrame = n;
    if (document.hidden || !this.now || this.held) return;
    if (n < this.restUntil && this.rest(n, gap)) return;
    const gl = this.gl;
    const cam = this.cam(n),
      dim = this.dim(n);
    this.onCam?.(cam, dim);
    // the canvas can be scrolled out of sight on a phone
    if (this.canvas.getBoundingClientRect().bottom < 0) return;
    const s = this.now;
    let p = this.p01(n, this.tuneAt, TUNE_MS);
    // hold on snow until the picture has arrived
    if (!s.ready && p >= 0.44) {
      p = 0.44;
      this.tuneAt = n - TUNE_MS * 0.44;
    }
    if (s.pics.length > 1 && !this.still && s.pics[(s.at + 1) % s.pics.length] && n - s.since > 7000) {
      s.at = (s.at + 1) % s.pics.length;
      s.since = n;
    }
    // the picture for this frame: each photo drifts very slowly, and dissolves into the next
    const cur = s.at,
      prev = (s.at - 1 + s.pics.length) % s.pics.length;
    const age = n - s.since;
    const mixing = s.pics.length > 1 && age < 1400 && s.pics[prev] && s.shown;
    const zoom = (ms: number) => (this.still ? 1.02 : 1.02 + 0.055 * (1 - Math.exp(-ms / 9000)));

    if (s.video && s.videoTex && s.video.readyState >= 2) this.upload(s.videoTex, s.video, false);

    const A = this.prog.pic;
    gl.useProgram(A.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.picFb);
    gl.viewport(0, 0, PW, PH);
    const kind = s.ch.kind === "stare" ? 1 : s.ch.kind === "scrambled" ? 2 : s.video ? 3 : 0;
    const wasKind = this.was ? (this.was.ch.kind === "stare" ? 1 : this.was.ch.kind === "scrambled" ? 2 : 0) : 1;
    const pa = mixing ? prev : cur;
    this.bind(A, "uA", 0, s.videoTex ?? s.pics[pa]?.tex);
    this.bind(A, "uB", 1, s.pics[cur]?.tex);
    this.bind(A, "uType", 2, s.video ? this.none() : s.type);
    this.bind(A, "uA0", 3, this.was?.pics[this.was.at]?.tex);
    this.bind(A, "uType0", 4, this.was?.type);
    gl.uniform4fv(A.u.uRA, s.video ? [0, 0, 1, 1] : this.crop(s.pics[pa], s.ch, pa));
    gl.uniform4fv(A.u.uRB, this.crop(s.pics[cur], s.ch, cur));
    gl.uniform4fv(A.u.uRA0, this.was ? this.crop(this.was.pics[this.was.at], this.was.ch, this.was.at) : [0, 0, 1, 1]);
    const x = mixing ? age / 1400 : 0;
    gl.uniform1f(A.u.uX, x * x * (3 - 2 * x));
    gl.uniform1i(A.u.uKind, kind);
    gl.uniform1i(A.u.uKind0, wasKind);
    gl.uniform1f(A.u.uT, this.still ? 12 : (n / 1000) % 1000);
    gl.uniform1f(A.u.uP, p);
    gl.uniform1f(A.u.uDir, this.dir);
    gl.uniform1f(A.u.uSeed, s.index);
    gl.uniform1f(A.u.uZoomA, s.video ? 1.03 : mixing ? zoom(7000 + age) : zoom(age));
    gl.uniform1f(A.u.uZoomB, zoom(age));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (age > 1400) s.shown = true;
    gl.bindTexture(gl.TEXTURE_2D, this.picTex);
    gl.generateMipmap(gl.TEXTURE_2D);

    // the light in the room follows the picture a little late, so nothing in the room ever flashes
    const B = this.prog.mean;
    gl.useProgram(B.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.meanFb);
    gl.viewport(0, 0, 1, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.bind(B, "uPic", 0, this.picTex);
    gl.uniform1f(B.u.uK, this.meanCold > 0 || this.still ? 1 : 0.14);
    if (this.meanCold > 0 && s.ready) this.meanCold--;
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    this.readLight(n);

    const C = this.prog.set;
    gl.useProgram(C.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.bind(C, "uAmb", 0, this.tex.amb);
    this.bind(C, "uGlow", 1, this.tex.glow);
    this.bind(C, "uMask", 2, this.tex.mask);
    this.bind(C, "uKnob", 3, this.tex.dial);
    this.bind(C, "uPic", 4, this.picTex);
    this.bind(C, "uMean", 5, this.meanTex);
    this.bind(C, "uDigits", 6, this.digitTex);
    gl.uniform2f(C.u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform3f(C.u.uCam, cam.s, cam.x, cam.y);
    gl.uniform1f(C.u.uDpr, this.dpr);
    gl.uniform1f(C.u.uDim, dim);
    gl.uniform1f(C.u.uFade, this.fade);
    const on = this.still ? 1 : this.p01(n, this.onAt, 900);
    gl.uniform1f(C.u.uOn, 1 - (1 - on) ** 3);
    // whole device pixels per line, so the lines never beat against the screen
    const glassPx = 429 * cam.s * this.dpr;
    gl.uniform1f(C.u.uLines, glassPx / Math.max(3, Math.round(glassPx / 250)));
    gl.uniform1f(C.u.uGlowMax, 0.75);
    gl.uniform1f(C.u.uAmbMax, 0.42);
    gl.uniformMatrix3fv(C.u.uH, false, H_GLASS);
    gl.uniformMatrix3fv(C.u.uHD, false, H_PLATE);
    gl.uniform3f(C.u.uKn, GEO.knob[0], GEO.knob[1], GEO.knobHalf);
    const d = (((this.dial(n) % 1) + 1) % 1) * 20,
      f = Math.floor(d);
    gl.uniform3f(C.u.uKnF, f % 20, (f + 1) % 20, d - f);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  /** while the page scrolls: a still picture waits where it is, a moving one runs at half the rate */
  private rest(n: number, gap: number): boolean {
    const s = this.now;
    const turning = n - this.tuneAt < TUNE_MS || n - this.dialAt < 420 || n - this.onAt < 900 || !s.ready;
    if (turning || (s.pics.length > 1 && n - s.since < 1400)) return false;
    if (s.video || s.ch.kind === "stare" || s.ch.kind === "scrambled") return (this.odd = !this.odd);
    s.since += gap;
    return true;
  }

  /** copies the one-pixel mean out through a buffer, so the frame never waits for the GPU */
  private lightAt = 0;
  private readLight(n: number) {
    if (!this.onLight) return;
    const gl = this.gl;
    if (this.sync) {
      if (gl.clientWaitSync(this.sync, 0, 0) === gl.TIMEOUT_EXPIRED) return;
      gl.deleteSync(this.sync);
      this.sync = null;
      const px = new Uint8Array(4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.onLight([px[0] / 255, px[1] / 255, px[2] / 255]);
      return;
    }
    if (n - this.lightAt < 90) return;
    this.lightAt = n;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, (this.pbo ??= gl.createBuffer()));
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 4, gl.STREAM_READ);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }

  // ── plumbing ──

  private program(fs: string) {
    const gl = this.gl;
    const mk = (t: number, src: string) => {
      const sh = gl.createShader(t)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
      return sh;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    const u: Record<string, WebGLUniformLocation | null> = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i)!;
      u[a.name] = gl.getUniformLocation(p, a.name);
    }
    return { p, u };
  }
  private bind(
    pr: { u: Record<string, WebGLUniformLocation | null> },
    name: string,
    unit: number,
    t?: WebGLTexture | null,
  ) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t ?? this.none());
    gl.uniform1i(pr.u[name], unit);
  }
  private empty: WebGLTexture | null = null;
  private none() {
    return (this.empty ??= this.blank());
  }
  private blank() {
    const gl = this.gl,
      t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.params(false);
    return t;
  }
  private params(mip: boolean) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  private upload(t: WebGLTexture, src: TexImageSource, mip: boolean) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    this.params(mip);
  }
  private target(w: number, h: number, mip: boolean): [WebGLTexture, WebGLFramebuffer] {
    const gl = this.gl,
      t = this.blank();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    this.params(mip);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return [t, f];
  }
  private image(src: string): Promise<Tex> {
    let p = this.cache.get(src);
    if (!p) {
      p = (async () => {
        const im = new Image();
        im.src = src;
        await im.decode();
        if (this.dead) throw new Error("gone");
        const tex = this.blank();
        this.upload(tex, im, true);
        return { tex, w: im.naturalWidth, h: im.naturalHeight };
      })();
      this.cache.set(src, p);
      p.catch(() => this.cache.delete(src));
    }
    return p;
  }
}

const H_GLASS = toUnit(GEO.glass);
const H_PLATE = toUnit(GEO.plate);
