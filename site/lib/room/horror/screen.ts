import {
  CanvasTexture,
  Color,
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
} from 'three';
import { FIGURE_LAYER } from './figure';

/**
 * The TV while the tape runs (engine/scare.ts). The screen meshes get this material for the length
 * of the event and their own back afterwards (the TV prop's feed is untouched underneath).
 *
 * Two layers, mixed in one shader:
 *   - the room itself, filmed from the TV: a camera at the screen renders the scene into a small
 *     target at camcorder rate, graded like night-vision tape. Only this camera sees the figure
 *     while it stands behind the visitor (FIGURE_LAYER): it is on the tape, not in the room. It
 *     follows on from the TV's own security-camera feed (public/room/video/tv-horror.mp4, "CAM 4"):
 *     the tape cuts to CAM 1, which is this room.
 *   - a canvas on top: the VCR's own text, the 180, the red door, the rewind arrows.
 *
 * The canvas keeps the screen's aspect (4:3 for a box CRT, measured from the mesh, not assumed).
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
uniform vec3 uTint;
varying vec2 vUv;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() {
  vec2 uv = vUv;
  // tracking: a band that pushes lines sideways (uTear 0..1, stronger in the rewind)
  float band = smoothstep( 0.0, 0.04, 0.04 - abs( fract( uv.y * 0.7 + uTime * ( 0.3 + 2.2 * uTear ) ) - 0.5 ) );
  uv.x += ( 0.004 + 0.05 * uTear ) * band * ( hash( vec2( floor( uv.y * 90.0 ), floor( uTime * 12.0 ) ) ) - 0.5 );
  uv.x += uTear * 0.006 * ( hash( vec2( floor( uv.y * 140.0 ), floor( uTime * 20.0 ) ) ) - 0.5 );
  vec3 col = vec3( 0.0 );
  if ( uFeedAmt > 0.0 ) {
    vec3 f = texture2D( uFeed, uv ).rgb * uFeedGain;
    f = f / ( 1.0 + f );
    float l = dot( f, vec3( 0.3, 0.59, 0.11 ) );
    l = pow( l, 0.85 );
    col += uFeedAmt * vec3( l * 0.82, l * 0.98, l * 0.86 );
  }
  vec4 osd = texture2D( uOsd, uv );
  col = mix( col, osd.rgb, osd.a );
  float n = hash( floor( vUv * vec2( 320.0, 240.0 ) ) + floor( uTime * 15.0 ) * 1.7 );
  col += ( n - 0.5 ) * uSnow;
  col *= 0.86 + 0.14 * sin( vUv.y * 720.0 );
  vec2 q = vUv - 0.5;
  col *= 1.0 - 0.9 * dot( q, q );
  col += band * 0.04 * ( 0.4 + uTear );
  gl_FragColor = vec4( max( col, 0.0 ) * uTint * uGain, 1.0 );
}`;

export type OsdMode = 'armed' | 'loading' | 'leader' | 'tape' | 'door' | 'open' | 'rewind' | 'blank';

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
  private lastKey = '';

  constructor(
    private readonly meshes: Mesh[],
    /** Screen width over height. */
    readonly aspect: number,
    origin: Vector3,
    forward: Vector3,
  ) {
    this.w = 512;
    this.h = Math.round(512 / Math.max(0.5, Math.min(2.5, aspect)));
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.g = this.canvas.getContext('2d')!;
    this.osd = new CanvasTexture(this.canvas);
    this.osd.colorSpace = SRGBColorSpace;
    this.osd.minFilter = LinearFilter;
    this.osd.generateMipmaps = false;
    const fw = 320;
    this.target = new WebGLRenderTarget(fw, Math.round(fw / aspect), { type: HalfFloatType, depthBuffer: true });
    this.target.texture.name = 'horror.tape';
    this.camera = new PerspectiveCamera(72, aspect, 0.05, 30);
    this.camera.layers.enable(FIGURE_LAYER);
    this.camera.position.copy(origin).addScaledVector(forward, 0.04);
    this.camera.lookAt(origin.clone().addScaledVector(forward, 2).setY(origin.y + 0.12));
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
        uTint: { value: new Color(1, 1, 1) },
      },
    });
    this.material.name = 'horror:screen';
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

  set(u: { feed?: number; feedGain?: number; gain?: number; time?: number; tear?: number; snow?: number; tint?: Color }): void {
    const U = this.material.uniforms;
    if (u.feed !== undefined) U.uFeedAmt!.value = u.feed;
    if (u.feedGain !== undefined) U.uFeedGain!.value = u.feedGain;
    if (u.gain !== undefined) U.uGain!.value = u.gain;
    if (u.time !== undefined) U.uTime!.value = u.time;
    if (u.tear !== undefined) U.uTear!.value = u.tear;
    if (u.snow !== undefined) U.uSnow!.value = u.snow;
    if (u.tint) (U.uTint!.value as Color).copy(u.tint);
  }

  /**
   * The canvas layer. `t` is tape time, `k` 0..1 progress through the mode (door dolly, rewind).
   * Redrawn at most 12 times a second, and only when what it shows changes.
   */
  drawOsd(mode: OsdMode, t: number, k: number, dt: number, reduced: boolean): void {
    this.sinceOsd += dt;
    const counter = Math.min(180, Math.floor(161 + Math.max(0, t) * 2.5));
    const key = `${mode}|${counter}|${Math.floor(Math.min(t, 6.8))}|${mode === 'door' || mode === 'open' || mode === 'rewind' || mode === 'armed' ? Math.floor(t * 12) : 0}`;
    if (key === this.lastKey || this.sinceOsd < 1 / 12) return;
    this.sinceOsd = 0;
    this.lastKey = key;
    const { g, w: W, h: H } = this;
    g.clearRect(0, 0, W, H);
    const u = H / 384;
    const font = (px: number, weight = 600) => `${weight} ${Math.round(px * u)}px "JetBrains Mono", ui-monospace, monospace`;
    const text = (s: string, x: number, y: number, align: CanvasTextAlign = 'left', color = 'rgba(236,240,228,0.92)', px = 22) => {
      g.font = font(px);
      g.textAlign = align;
      g.textBaseline = 'top';
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillText(s, x + 2 * u, y + 2 * u);
      g.fillStyle = color;
      g.fillText(s, x, y);
    };
    const m = 26 * u;
    switch (mode) {
      case 'armed':
      case 'loading': {
        // a VCR's blue screen: the tape is in, waiting
        g.fillStyle = '#1b2f9e';
        g.fillRect(0, 0, W, H);
        text('VIDEO 1', m, m);
        text('TAPE  0161', W - m, m, 'right');
        text(mode === 'loading' ? 'LOADING TAPE...' : '▶ PLAY', W / 2, H * 0.42, 'center', 'rgba(240,242,236,0.95)', 34);
        // the hint pulses at 1 Hz (well under the 3 Hz rule), still under reduced motion
        const on = reduced || Math.floor(t * 2) % 2 === 0;
        if (mode === 'armed' && on) text('click to play · esc to eject', W / 2, H * 0.58, 'center', 'rgba(220,226,255,0.8)', 18);
        break;
      }
      case 'leader':
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, H);
        text('▶ PLAY', m, m);
        break;
      case 'tape': {
        text('\u25B6 PLAY', m, m);
        text(`TAPE  ${String(counter).padStart(4, '0')}`, W - m, m, 'right');
        text('CAM 1', m, H - m - 22 * u);
        // the security feed's clock runs on (it read 2:25:50 on CAM 4); it stops with the room's clock
        const sec = 60 + Math.floor(Math.min(t, 6.8));
        text(`AM 2:${25 + Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, W - m, H - m - 50 * u, 'right');
        text('NOV.18 1998', W - m, H - m - 22 * u, 'right');
        break;
      }
      case 'door':
      case 'open': {
        // the Further: black, and a red door at the end of it, coming closer
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, H);
        const s = 0.55 + 0.45 * k;
        const dw = W * 0.24 * s;
        const dh = H * 0.7 * s;
        const x = W / 2 - dw / 2;
        const y = H * 0.56 - dh / 2;
        const glow = g.createRadialGradient(W / 2, H * 0.56, 4, W / 2, H * 0.56, dh * 0.9);
        glow.addColorStop(0, mode === 'open' ? 'rgba(150,10,6,0.55)' : 'rgba(90,6,4,0.4)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = glow;
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#1a0201';
        g.fillRect(x - dw * 0.08, y - dw * 0.08, dw * 1.16, dh + dw * 0.08);
        if (mode === 'open') {
          // open: nothing behind it but black; whatever was there is out
          g.fillStyle = '#000';
          g.fillRect(x, y, dw, dh);
          g.fillStyle = 'rgba(200,24,14,0.9)';
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x - dw * 0.42, y - dh * 0.05);
          g.lineTo(x - dw * 0.42, y + dh * 1.04);
          g.lineTo(x, y + dh);
          g.fill();
        } else {
          const door = g.createLinearGradient(x, y, x + dw, y + dh);
          door.addColorStop(0, '#7a0c08');
          door.addColorStop(1, '#3d0403');
          g.fillStyle = door;
          g.fillRect(x, y, dw, dh);
          g.strokeStyle = 'rgba(0,0,0,0.45)';
          g.lineWidth = 2 * u;
          g.strokeRect(x + dw * 0.14, y + dh * 0.08, dw * 0.72, dh * 0.36);
          g.strokeRect(x + dw * 0.14, y + dh * 0.52, dw * 0.72, dh * 0.4);
          g.fillStyle = '#c9a25a';
          g.beginPath();
          g.arc(x + dw * 0.84, y + dh * 0.52, 3 * u * s, 0, Math.PI * 2);
          g.fill();
          // light under it: something on the other side
          g.fillStyle = 'rgba(255,190,140,0.55)';
          g.fillRect(x + 2, y + dh - 2 * u, dw - 4, 2 * u);
        }
        break;
      }
      case 'rewind':
        text('◀◀ REW', m, m, 'left', 'rgba(236,240,228,0.95)', 26);
        text(`TAPE  ${String(Math.max(0, counter)).padStart(4, '0')}`, W - m, H - m - 22 * u, 'right');
        break;
      case 'blank':
        break;
    }
    this.osd.needsUpdate = true;
  }

  /** The 180: one big number across the picture, inside a tear (drawn over the tape OSD). */
  draw180(): void {
    const { g, w: W, h: H } = this;
    const u = H / 384;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(0, H * 0.3, W, H * 0.4);
    g.font = `700 ${Math.round(150 * u)}px "JetBrains Mono", ui-monospace, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(245,240,230,0.92)';
    g.fillText('180', W / 2 + 6 * u, H / 2);
    g.fillStyle = 'rgba(0,0,0,0.5)';
    for (let y = H * 0.3; y < H * 0.7; y += 6 * u) g.fillRect(0, y, W, 2 * u);
    this.osd.needsUpdate = true;
    this.lastKey = '180';
  }

  dispose(): void {
    this.uninstall();
    this.material.dispose();
    this.osd.dispose();
    this.target.dispose();
  }
}
