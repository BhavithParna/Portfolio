import {
  CanvasTexture,
  HalfFloatType,
  LinearFilter,
  PerspectiveCamera,
  SRGBColorSpace,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  type Material,
  type Mesh,
  type Scene,
  type WebGLRenderer,
} from "three";
import { MONO } from "../props/_shared/palette";
import { CARDS, type CardId } from "./beats";
import { FIGURE_LAYER } from "./figure";

/**
 * The TV while the tape runs (engine/scare.ts). The screen meshes get this material for the length
 * of the event and their own back afterwards (the TV prop's feed is untouched underneath).
 *
 * Two layers, mixed in one shader:
 *   - the room itself, filmed from the TV: a camera at the screen renders the scene into a small
 *     target at a low rate, graded like a cheap camcorder in low light (washed colour, crushed
 *     blacks, grain). Only this camera sees the figure (FIGURE_LAYER): it is on the tape, not in
 *     the room.
 *   - a canvas on top: the cards, the corner text, the VCR prompt.
 *
 * Nothing here changes brightness more than three times a second; the snow is fine and dim.
 */
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform sampler2D uFeed;
uniform sampler2D uOsd;
uniform float uFeedAmt;
uniform float uFeedGain;
uniform float uGain;
uniform float uTime;
uniform float uTear;
uniform float uSnow;
uniform float uOff;
uniform float uRoll;
varying vec2 vUv;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() {
  vec2 uv = vUv;
  // the set going off: the picture squeezes to a line across the middle and fades
  float squeeze = max( 0.004, 1.0 - uOff * 1.15 );
  uv.y = ( uv.y - 0.5 ) / squeeze + 0.5;
  float inside = step( 0.0, uv.y ) * step( uv.y, 1.0 );
  // a slow tracking band (uRoll 0..1 how much), pushed lines when uTear is up
  float band = smoothstep( 0.0, 0.05, 0.05 - abs( fract( uv.y * 0.6 - uTime * 0.045 ) - 0.5 ) ) * uRoll;
  uv.x += ( 0.003 + 0.04 * uTear ) * band * ( hash( vec2( floor( uv.y * 90.0 ), floor( uTime * 8.0 ) ) ) - 0.5 );
  uv.x += uTear * 0.008 * ( hash( vec2( floor( uv.y * 120.0 ), floor( uTime * 10.0 ) ) ) - 0.5 );
  vec3 col = vec3( 0.0 );
  if ( uFeedAmt > 0.0 ) {
    vec3 f = texture2D( uFeed, uv ).rgb * uFeedGain;
    f = f / ( 1.0 + f );
    float l = dot( f, vec3( 0.3, 0.59, 0.11 ) );
    // a cheap tape in a dark room: most of the colour gone, the blacks crushed, a cold cast
    vec3 c = mix( vec3( l ), f, 0.36 );
    c = max( c - 0.035, 0.0 ) * 1.08;
    c = pow( c, vec3( 1.12 ) ) * vec3( 0.93, 1.0, 1.02 );
    // the middle of the picture (the far wall and the door, behind whoever stands there) a touch lighter
    vec2 m = uv - vec2( 0.5, 0.45 );
    c *= 1.0 + 0.22 * exp( -dot( m, m ) * 9.0 );
    col += uFeedAmt * c;
  }
  vec4 osd = texture2D( uOsd, uv );
  col = mix( col, osd.rgb, osd.a );
  float n = hash( floor( vUv * vec2( 320.0, 240.0 ) ) + floor( uTime * 12.0 ) * 1.7 );
  col += ( n - 0.5 ) * uSnow;
  col *= 0.88 + 0.12 * sin( vUv.y * 720.0 );
  vec2 q = vUv - 0.5;
  col *= 1.0 - 0.9 * dot( q, q );
  col += band * 0.025;
  float fade = 1.0 - smoothstep( 0.55, 1.0, uOff );
  col = mix( col, vec3( 0.7 ), smoothstep( 0.2, 0.8, uOff ) * 0.35 ) * inside * fade;
  gl_FragColor = vec4( max( col, 0.0 ) * uGain, 1.0 );
}`;

export type OsdMode = "armed" | "loading" | "black" | "card" | "feed" | "blank";

export interface OsdState {
  mode: OsdMode;
  /** Seconds in the mode (prompt pulse) or tape seconds. */
  t: number;
  card?: CardId;
  /** Card opacity (reduced motion fades them). */
  alpha?: number;
  /** The count in the feed's corner. */
  count?: number;
  reduced: boolean;
}

/** The visitor's own date and time, as a VCR prints it. */
function stamp(d: Date, seconds: boolean): { date: string; time: string } {
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const h = d.getHours();
  const hh = h % 12 === 0 ? 12 : h % 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return {
    date: `${months[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`,
    time: `${h < 12 ? "AM" : "PM"} ${hh}:${mm}${seconds ? `:${ss}` : ""}`,
  };
}

export class TapeScreen {
  readonly canvas: HTMLCanvasElement;
  readonly w: number;
  readonly h: number;
  readonly material: ShaderMaterial;
  readonly camera: PerspectiveCamera;
  private readonly g: CanvasRenderingContext2D;
  private readonly osd: CanvasTexture;
  private readonly target: WebGLRenderTarget;
  private originals: Array<[Mesh, Material | Material[]]> = [];
  private sinceFeed = Infinity;
  private sinceOsd = Infinity;
  private lastKey = "";
  /** When the tape started (wall clock): the first card's "recorded" line. */
  private readonly recorded = new Date();

  constructor(
    private readonly meshes: Mesh[],
    /** Screen width over height. */
    readonly aspect: number,
    origin: Vector3,
    forward: Vector3,
  ) {
    // the text layer is sharp at the seat's size (the screen is ~600 px wide there); the feed stays coarse
    this.w = 1024;
    this.h = Math.round(1024 / Math.max(0.5, Math.min(2.5, aspect)));
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.g = this.canvas.getContext("2d")!;
    this.osd = new CanvasTexture(this.canvas);
    this.osd.colorSpace = SRGBColorSpace;
    this.osd.minFilter = LinearFilter;
    this.osd.generateMipmaps = false;
    // small on purpose: the figure must never be sharp enough to inspect
    const fw = 256;
    this.target = new WebGLRenderTarget(fw, Math.round(fw / aspect), { type: HalfFloatType, depthBuffer: true });
    this.target.texture.name = "horror.tape";
    this.camera = new PerspectiveCamera(70, aspect, 0.05, 30);
    this.camera.layers.enable(FIGURE_LAYER);
    this.camera.position.copy(origin).addScaledVector(forward, 0.04);
    this.camera.lookAt(
      origin
        .clone()
        .addScaledVector(forward, 2)
        .setY(origin.y + 0.32),
    );
    this.camera.updateMatrixWorld(true);
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uFeed: { value: this.target.texture },
        uOsd: { value: this.osd },
        uFeedAmt: { value: 0 },
        uFeedGain: { value: 3 },
        uGain: { value: 0.5 },
        uTime: { value: 0 },
        uTear: { value: 0 },
        uSnow: { value: 0.06 },
        uOff: { value: 0 },
        uRoll: { value: 1 },
      },
    });
    this.material.name = "horror:screen";
  }

  /** The screen meshes show the tape. */
  install(): void {
    if (this.originals.length) return;
    this.originals = this.meshes.map((m) => [m, m.material]);
    for (const m of this.meshes) m.material = this.material;
  }

  /** Their own material back. */
  uninstall(): void {
    for (const [m, mat] of this.originals) if (m.material === this.material) m.material = mat;
    this.originals = [];
  }

  /** Renders the room from the TV into the feed, at most `fps` times a second. */
  renderFeed(gl: WebGLRenderer, scene: Scene, dt: number, fps: number): void {
    this.sinceFeed += dt;
    if (this.sinceFeed < 1 / fps) return;
    this.sinceFeed = 0;
    const prev = gl.getRenderTarget();
    const own = this.meshes.map((m) => m.visible);
    // the screen is behind this camera anyway; hidden so it never films itself
    for (const m of this.meshes) m.visible = false;
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(scene, this.camera);
    gl.setRenderTarget(prev);
    this.meshes.forEach((m, i) => (m.visible = own[i]!));
  }

  set(u: {
    feed?: number;
    feedGain?: number;
    gain?: number;
    time?: number;
    tear?: number;
    snow?: number;
    off?: number;
    roll?: number;
  }): void {
    const U = this.material.uniforms;
    if (u.feed !== undefined) U.uFeedAmt!.value = u.feed;
    if (u.feedGain !== undefined) U.uFeedGain!.value = u.feedGain;
    if (u.gain !== undefined) U.uGain!.value = u.gain;
    if (u.time !== undefined) U.uTime!.value = u.time;
    if (u.tear !== undefined) U.uTear!.value = u.tear;
    if (u.snow !== undefined) U.uSnow!.value = u.snow;
    if (u.off !== undefined) U.uOff!.value = u.off;
    if (u.roll !== undefined) U.uRoll!.value = u.roll;
  }

  /** The canvas layer, redrawn at most 8 times a second and only when what it shows changes. */
  drawOsd(s: OsdState, dt: number): void {
    this.sinceOsd += dt;
    const now = new Date();
    const alpha = Math.round((s.alpha ?? 1) * 20) / 20;
    const key = `${s.mode}|${s.card ?? ""}|${alpha}|${s.count ?? ""}|${s.mode === "feed" ? now.getSeconds() : ""}|${s.mode === "armed" ? Math.floor(s.t * 2) % 2 : ""}`;
    if (key === this.lastKey || this.sinceOsd < 1 / 8) return;
    this.sinceOsd = 0;
    this.lastKey = key;
    const { g, w: W, h: H } = this;
    g.clearRect(0, 0, W, H);
    const u = H / 384;
    const font = (px: number, weight = 600) => `${weight} ${Math.round(px * u)}px ${MONO}`;
    const text = (
      str: string,
      x: number,
      y: number,
      align: CanvasTextAlign,
      px: number,
      color = "rgba(232,234,228,0.94)",
    ) => {
      g.font = font(px);
      g.textAlign = align;
      g.textBaseline = "top";
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.fillText(str, x + 2 * u, y + 2 * u);
      g.fillStyle = color;
      g.fillText(str, x, y);
    };
    const m = 30 * u;
    switch (s.mode) {
      case "armed":
      case "loading": {
        // a VCR's blue screen: the tape is in, waiting
        g.fillStyle = "#1b2f9e";
        g.fillRect(0, 0, W, H);
        text("VIDEO 1", m, m, "left", 24);
        text(
          s.mode === "loading" ? "LOADING TAPE" : "\u25B6 PLAY",
          W / 2,
          H * 0.4,
          "center",
          40,
          "rgba(240,242,236,0.96)",
        );
        // the hint pulses at 1 Hz (well under the 3 Hz rule), steady under reduced motion
        const on = s.reduced || Math.floor(s.t * 2) % 2 === 0;
        if (s.mode === "armed" && on)
          text("click to play \u00B7 esc to eject", W / 2, H * 0.6, "center", 22, "rgba(220,226,255,0.85)");
        break;
      }
      case "black":
      case "blank":
        break;
      case "card": {
        // a plain broadcast card: black, a few lines of white, centred
        g.fillStyle = "#000";
        g.fillRect(0, 0, W, H);
        g.globalAlpha = s.alpha ?? 1;
        const lines = s.card ? CARDS[s.card] : [];
        const px = 40;
        const lh = 54 * u;
        const extra = s.card === "c1" ? 1 : 0;
        const top = H / 2 - ((lines.length + extra) * lh) / 2;
        lines.forEach((l, i) => text(l, W / 2, top + i * lh, "center", px));
        if (s.card === "c1") {
          const r = stamp(this.recorded, false);
          text(
            `RECORDED ${r.date}  ${r.time}`,
            W / 2,
            top + lines.length * lh + 22 * u,
            "center",
            26,
            "rgba(214,216,210,0.9)",
          );
        }
        g.globalAlpha = 1;
        break;
      }
      case "feed": {
        const r = stamp(now, true);
        text("CAM 1", m, H - m - 26 * u, "left", 26);
        text(r.time, W - m, H - m - 26 * u, "right", 26);
        text(`OCCUPANTS ${s.count ?? 1}`, W - m, m, "right", 26);
        text("\u25B6 PLAY", m, m, "left", 26);
        break;
      }
    }
    this.osd.needsUpdate = true;
  }

  dispose(): void {
    this.uninstall();
    this.material.dispose();
    this.osd.dispose();
    this.target.dispose();
  }
}
