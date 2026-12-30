import type { RemoteGeo } from "./remote-geo";

/* Draws the remote from its light passes, exactly as the set is drawn: moonlight, plus the light of whatever is on.
   Every pass was rendered twice, keys up and keys down, so a pressed key is the real thing lower in its well.
   It only draws when something has changed. */

const DIR = "/images/index/";
const MAX = 14;

const VERT = `#version 300 es
out vec2 v; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); v=vec2(p.x,1.-p.y); gl_Position=vec4(p*2.-1.,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D uLight,uMask,uKeys;
uniform float uDown[${MAX}],uHot[${MAX}],uLive[${MAX}];
uniform vec3 uMean; uniform vec2 uLed,uShift; uniform float uBlink,uAspect;
vec3 at(vec2 q,float m){ return pow(texture(uLight,(v+q)*.5).rgb,vec3(2.2))*m; }
void main(){
  vec3 m=texture(uMask,v).rgb;
  vec3 key=texture(uKeys,v).rgb;  // which key, its cap, its well
  int id=int(key.r*255./16.+.5)-1;
  float d=0.,hot=0.,live=1.;
  if(id>=0){ d=uDown[id]*key.b; hot=uHot[id]; live=mix(1.,uLive[id],key.g); hot*=key.g; }
  // slide each pass to where the key is now, so a key half way down is one key and not two
  vec2 a=-uShift*d, b=uShift*(1.-d);
  vec3 A=mix(at(vec2(0)+a,.6),at(vec2(1,0)+b,.6),d), G=mix(at(vec2(0,1)+a,.9),at(vec2(1)+b,.9),d);
  float leg=mix(texture(uMask,v+a).g,texture(uMask,v+b).b,d);
  vec3 mean=pow(uMean,vec3(2.2)); float ml=dot(mean,vec3(.3,.6,.1))+1e-4;
  vec3 tint=mean/ml*(.12+1.75*pow(ml,.62));
  vec3 c=(A*1.25+G*tint)*(1.+hot*.55*(1.-d*.7))*(1.-d*key.g*.14);
  // a key with nothing to do is dark rubber: no colour, no lit legend
  float grey=dot(c,vec3(.3,.6,.1));
  c=mix(vec3(.75,.95,1.25)*grey*.32/(1.+grey*4.),c,live);
  c+=leg*live*vec3(1.,.86,.66)*(.13+hot*.20);
  c=c/(1.+c*.22);
  c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031,c));
  c+=vec3(.020,.044,.080)*exp(-dot(c,vec3(.3,.6,.1))*13.);
  float r=length((v-uLed)*vec2(uAspect,1.));
  vec3 led=vec3(1.,.20,.10)*uBlink*(exp(-r*r*16000.)*1.6+exp(-r*42.)*.42);
  o=vec4(c*m.r+led*m.r,m.r);
}`;

type Key = { down: number; hot: number; live: number; held: boolean; over: boolean; on: boolean; until: number };

export class RemoteView {
  private gl: WebGL2RenderingContext;
  private p: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private keys: Key[];
  private mean = [0.1, 0.1, 0.12];
  private to = this.mean;
  private blinkAt = -1e9;
  private raf = 0;
  private last = 0;
  private up = false;
  private dead = false;
  private watch: ResizeObserver;
  private still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private canvas: HTMLCanvasElement,
    name: string,
    private geo: RemoteGeo,
    ready: () => void,
  ) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.keys = geo.keys.map(() => ({ down: 0, hot: 0, live: 1, held: false, over: false, on: true, until: 0 }));
    const p = (this.p = gl.createProgram());
    for (const [t, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const s = gl.createShader(t)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    for (const n of [
      "uLight",
      "uMask",
      "uKeys",
      "uDown",
      "uHot",
      "uLive",
      "uMean",
      "uLed",
      "uShift",
      "uBlink",
      "uAspect",
    ])
      this.u[n] = gl.getUniformLocation(p, n);
    gl.bindVertexArray(gl.createVertexArray());
    this.watch = new ResizeObserver(() => this.wake());
    this.watch.observe(canvas);
    void Promise.all([
      this.load(0, `remote-${name}.webp`),
      this.load(1, `remote-${name}-mask.webp`),
      this.load(2, `remote-${name}-keys.webp`, true),
    ]).then(() => {
      if (!this.dead) {
        this.up = true;
        this.wake();
        ready();
      }
    });
  }

  /** the colour of the light coming off the glass, 0 to 1 */
  light(c: number[]) {
    if (c.every((x, i) => Math.abs(x - this.to[i]) < 0.003)) return;
    this.to = c;
    this.wake();
  }
  hold(name: string, on: boolean) {
    const k = this.key(name);
    if (!k || k.held === on) return;
    k.held = on;
    // a quick tap still goes all the way down
    if (on) {
      k.until = performance.now() + 120;
      this.blinkAt = performance.now();
    }
    this.wake();
  }
  /** the click itself; from a keyboard it is also the press */
  fire(name: string) {
    const k = this.key(name),
      n = performance.now();
    if (!k || n < k.until + 400) return;
    k.until = n + 130;
    this.blinkAt = n;
    this.wake();
  }
  hover(name: string, on: boolean) {
    const k = this.key(name);
    if (k) {
      k.over = on;
      this.wake();
    }
  }
  live(name: string, on: boolean) {
    const k = this.key(name);
    if (k) {
      k.on = on;
      this.wake();
    }
  }

  destroy() {
    this.dead = true;
    this.watch.disconnect();
    cancelAnimationFrame(this.raf);
    // the canvas may be handed straight back by a strict-mode remount, so its context is left alone
  }

  private key(name: string) {
    return this.keys[this.geo.keys.findIndex((k) => k[0] === name)];
  }
  private wake() {
    if (!this.raf && this.up && !this.dead) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private frame = (n: number) => {
    this.raf = 0;
    if (this.dead) return;
    const dt = Math.min(50, Math.max(0, n - this.last));
    this.last = n;
    let busy = false;
    const go = (now: number, to: number, ms: number) => {
      if (this.still || Math.abs(to - now) < 0.004) return to;
      busy = true;
      return now + (to - now) * (1 - Math.exp(-dt / ms));
    };
    for (const k of this.keys) {
      const down = k.held || n < k.until;
      if (n < k.until) busy = true;
      k.down = go(k.down, down ? 1 : 0, down ? 22 : 55);
      k.hot = go(k.hot, k.over && k.on ? 1 : 0, 70);
      k.live = go(k.live, k.on ? 1 : 0, 160);
    }
    this.mean = this.mean.map((x, i) => go(x, this.to[i], 110));
    const b = n - this.blinkAt;
    let blink = 0;
    if (b < 420 && !this.still) {
      busy = true;
      blink = b < 130 ? 1 : b < 210 ? 0.1 : b < 320 ? 1 : 1 - (b - 320) / 100;
    }

    const gl = this.gl,
      c = this.canvas,
      dpr = Math.min(devicePixelRatio || 1, 2);
    const W = Math.round(c.clientWidth * dpr),
      H = Math.round(c.clientHeight * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    gl.viewport(0, 0, W, H);
    gl.useProgram(this.p);
    gl.uniform1i(this.u.uLight, 0);
    gl.uniform1i(this.u.uMask, 1);
    gl.uniform1i(this.u.uKeys, 2);
    const all = (f: (k: Key) => number) => Array.from({ length: MAX }, (_, i) => (this.keys[i] ? f(this.keys[i]) : 0));
    gl.uniform1fv(
      this.u.uDown,
      all((k) => k.down),
    );
    gl.uniform1fv(
      this.u.uHot,
      all((k) => k.hot),
    );
    gl.uniform1fv(
      this.u.uLive,
      all((k) => k.live),
    );
    gl.uniform3fv(this.u.uMean, this.mean);
    gl.uniform2fv(this.u.uLed, this.geo.led);
    gl.uniform2fv(this.u.uShift, this.geo.shift);
    gl.uniform1f(this.u.uBlink, blink);
    gl.uniform1f(this.u.uAspect, this.geo.w / this.geo.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (busy) this.raf = requestAnimationFrame(this.frame);
  };

  private async load(unit: number, src: string, sharp = false) {
    const im = new Image();
    im.src = DIR + src;
    await im.decode();
    if (this.dead) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
    if (!sharp) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, sharp ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, sharp ? gl.NEAREST : gl.LINEAR);
  }
}
