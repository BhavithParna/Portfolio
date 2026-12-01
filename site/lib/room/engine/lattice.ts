import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type Material,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { addShaderPatch, injectAfter, injectBefore } from './shaderPatch';

/**
 * The lattice: an endless, slowly shifting structure of streaked blocks around and above the room
 * (owner, 2026-12: "behind these walls and above I want an infinite labyrinth ... that's shifting").
 * The room is an open-topped box standing inside it: the ceiling is taken away at runtime and the
 * walls break up, above the furniture, into vertical slats that carry on upward as the lattice's
 * own lines. Nothing in the model changes; nothing here lights the room.
 *
 * How it is drawn (two draw calls, all motion on the GPU):
 *   - BLOCKS: one instanced box mesh, opaque, drawn after the room so the walls reject it early.
 *     Thousands of axis-aligned bars, planks and pillars, placed once (seeded) on a grid that
 *     coarsens with distance, so the structure looks the same at every scale and has no end before
 *     the fog takes it. Each block slides along its own axis and breathes in length (vertex
 *     shader); its faces carry long parallel lines along that axis, box-filtered per pixel so they
 *     average to a flat tone instead of shimmering once they are finer than a pixel. Thin blocks
 *     are held at a minimum width on screen (and dimmed to match), which keeps far ones from
 *     sparkling.
 *   - THREADS: one instanced additive mesh of thin glowing quads: the walls' slats continued up
 *     into the dark, and loose bundles of light hanging in the lattice. Light pulses travel along
 *     a few of them.
 * Brightness is authored for the HDR chain: bodies and most lines far below the bloom threshold
 * (renderer.ts, 4.0), a few lines and the pulses above it.
 *
 * Frame pacing: the blocks are drawn inside an occlusion query, so the engine knows whether any
 * lattice pixel reached the screen last frame. Only then does the frame loop run at full rate.
 *
 * ===== TUNE HERE =====
 */
export const LATTICE = {
  /** The whole thing on or off (off: the room as modelled, ceiling and all). `?lattice=0` too. */
  enabled: true,
  /** Take the ceiling away (and the ceiling lamp hanging from it). */
  ceilingOpen: true,
  /** Walls stay whole up to this height (metres above the floor); they break up above it. */
  dissolveStart: 2.25,
  /**
   * How far each wall opens, 0 (solid to the top) .. 1 (only a few slats reach the top).
   * Window wall (z = 0), door wall (z = -3.6), left (x = 0), right (x = 3.9).
   */
  walls: { window: 1, door: 1, left: 1, right: 1 },
  /** Blocks: 1 = the full count (QUALITY scales it further down on lower tiers). */
  density: 1,
  /** Motion: 1 = the authored drift; 0 = still. */
  speed: 1,
  /**
   * Frames per second while only the lattice moves and the visitor rests at the landing view (where
   * it is a strip along the top edge). Anywhere else it draws at the display's full rate while any of
   * it is on screen; with none on screen, the room's idle cadence (14).
   */
  homeFps: 30,
  /** Overall brightness of the lattice (lines and bodies). */
  brightness: 1,
  /** Distance (metres) over which the lattice fades to black: lower is a closer, thicker dark. */
  fog: 11,
  /** The seed of the layout: another number is another lattice. */
  seed: 7,
} as const;

/** Per quality level (0 = lowest): share of blocks drawn, pulses, fine-line octave. */
const LEVELS = [
  { keep: 0.5, threads: 0.5, pulses: 0, fine: 0 },
  { keep: 0.75, threads: 0.8, pulses: 1, fine: 1 },
  { keep: 1, threads: 1, pulses: 1, fine: 1 },
] as const;
export type LatticeLevel = 0 | 1 | 2;

const BLOCK_COUNT = 5200;
const THREAD_COUNT = 900;
const FAR = 56;

// ---------------------------------------------------------------------------------------------
// Shared GLSL

const HASH_GLSL = /* glsl */ `
float latHash( float p ) {
	p = fract( p * 0.1031 );
	p *= p + 33.33;
	p *= p + p;
	return fract( p );
}
float latNoise( float x ) {
	float i = floor( x );
	float f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( latHash( i ), latHash( i + 1.0 ), f );
}
// box-filtered pulse train: period 1, lit for the first 'duty' of each period, filter width fw
float latStripe( float x, float duty, float fw ) {
	float h = max( fw * 0.5, 1e-4 );
	float a = x - h;
	float b = x + h;
	float fa = floor( a ) * duty + min( fract( a ), duty );
	float fb = floor( b ) * duty + min( fract( b ), duty );
	return ( fb - fa ) / ( 2.0 * h );
}
`;

// the window: nothing of the lattice may show through the glass or stand in front of the sky photo
const WINDOW_GLSL = /* glsl */ `
uniform vec4 uWin; // window rectangle (x0, x1, y0, y1) on the plane z = uWinZ
uniform float uWinZ;
uniform vec3 uSkyMin; // the box holding the sky backdrop (empty: min > max)
uniform vec3 uSkyMax;
bool latBehindWindow( vec3 w ) {
	if ( any( lessThan( w, uSkyMin ) ) || any( greaterThan( w, uSkyMax ) ) ) return false;
	if ( cameraPosition.z > uWinZ ) return true;
	vec3 d = w - cameraPosition;
	vec2 h = cameraPosition.xy + d.xy * ( ( uWinZ - cameraPosition.z ) / d.z );
	return h.x > uWin.x && h.x < uWin.y && h.y > uWin.z && h.y < uWin.w;
}
`;

const PALETTE_GLSL = /* glsl */ `
// the room's colours: amber lamp light, cream paper, olive, walnut; now and then dusk blue
vec3 latLineColour( float h ) {
	if ( h < 0.40 ) return vec3( 1.0, 0.56, 0.22 );
	if ( h < 0.68 ) return vec3( 1.0, 0.86, 0.62 );
	if ( h < 0.84 ) return vec3( 0.62, 0.58, 0.26 );
	if ( h < 0.94 ) return vec3( 0.75, 0.38, 0.16 );
	return vec3( 0.55, 0.72, 1.0 );
}
`;

// ---------------------------------------------------------------------------------------------
// Blocks

const BLOCK_VS = /* glsl */ `
in vec3 aCenter;
in vec3 aSize;
in vec4 aAnim; // axis (0 x, 1 y, 2 z), phase 0..1, slide amplitude (m), rank 0..1
in vec4 aLook; // seed, tone 0..1, line scale, hot 0..1
uniform float uTime;
uniform float uKeep;
uniform float uPx;
out vec3 vWorld;
out vec3 vN;
out vec2 vUV;
out vec4 vLook;
out float vThin;
out float vCap;

void main() {
	if ( aAnim.w > uKeep ) {
		gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
		return;
	}
	int ax = int( aAnim.x + 0.5 );
	vec3 A = ax == 0 ? vec3( 1.0, 0.0, 0.0 ) : ( ax == 1 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 ) );
	float ph = aAnim.y * 6.2831853;
	float w = 0.045 + 0.035 * fract( aAnim.y * 7.31 );
	float slide = aAnim.z * sin( uTime * w + ph );
	float grow = 0.8 + 0.2 * sin( uTime * w * 1.63 + ph * 2.7 );
	vec3 size = mix( aSize, aSize * grow, A );
	vec3 c = aCenter + A * slide;
	vec3 p = position;
	vec3 wp = c + p * size;
	// hold thin parts at a minimum width on screen (and dim them to match)
	float minW = uPx * distance( wp, cameraPosition ) * 1.4;
	vec3 wide = max( size, vec3( minW ) );
	wide = mix( wide, size, A );
	vec3 k = size / wide;
	vThin = min( min( mix( k.x, 1.0, A.x ), mix( k.y, 1.0, A.y ) ), mix( k.z, 1.0, A.z ) );
	wp = c + p * wide;
	vec3 n = normal;
	vCap = abs( dot( n, A ) );
	vec3 B = ( abs( n.x ) + A.x ) < 0.5 ? vec3( 1.0, 0.0, 0.0 ) : ( ( abs( n.y ) + A.y ) < 0.5 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 ) );
	// u: along the block, riding with it; v: across the face, in true (unwidened) metres
	vUV = vec2( dot( wp - A * slide, A ) + aLook.x * 31.0, dot( aCenter + p * aSize, B ) + aLook.x * 17.0 );
	vN = n;
	vWorld = wp;
	vLook = aLook;
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}
`;

const BLOCK_FS = /* glsl */ `
precision highp float;
in vec3 vWorld;
in vec3 vN;
in vec2 vUV;
in vec4 vLook;
in float vThin;
in float vCap;
uniform float uTime;
uniform float uBright;
uniform float uWarm;
uniform float uFogK;
uniform float uPulse;
uniform float uFine;
uniform vec3 uRoomC;
out vec4 outColour;
${WINDOW_GLSL}
${HASH_GLSL}
${PALETTE_GLSL}

// one octave of streaks: lines along u, spaced across v
vec3 latLines( vec2 uv, float freq, float duty, float seed, float gain, float hotK ) {
	float x = uv.y * freq;
	float fw = fwidth( x );
	float id = floor( x );
	float h = latHash( id * 1.731 + seed );
	float b = h * h * h;
	// each line is a smear: it comes and goes along its length
	float s = latNoise( uv.x * ( 0.18 + 0.5 * latHash( id + seed * 3.1 ) ) + id * 7.13 );
	float seg = smoothstep( 0.3, 0.8, s );
	float cov = latStripe( x, duty, fw );
	vec3 col = latLineColour( latHash( id * 0.37 + seed * 1.9 ) );
	float hot = step( 0.985, h ) * hotK;
	vec3 sharp = col * b * seg * cov * ( 1.0 + hot * 7.0 );
	// once a line is finer than a pixel the octave is its average: a calm tone, no moire
	vec3 avg = vec3( 1.0, 0.74, 0.45 ) * 0.25 * 0.5 * duty;
	return mix( sharp, avg, smoothstep( 0.3, 0.9, fw ) ) * gain;
}

void main() {
	if ( latBehindWindow( vWorld ) ) discard;
	float d = distance( vWorld, cameraPosition );
	float fog = exp( -d * uFogK ) * ( 1.0 - smoothstep( ${(FAR * 0.72).toFixed(1)}, ${(FAR - 1).toFixed(1)}, d ) );
	if ( fog < 0.002 ) {
		outColour = vec4( 0.0, 0.0, 0.0, 1.0 );
		return;
	}
	vec3 toRoom = uRoomC - vWorld;
	float dRoom = length( toRoom );
	float facing = 0.3 + 0.7 * max( dot( vN, toRoom / dRoom ), 0.0 );
	// the room's light spilling out of the open box: warm near it, gone a few rooms away
	float spill = 1.0 / ( 1.0 + dRoom * dRoom * 0.06 );
	vec3 walnut = mix( vec3( 0.10, 0.052, 0.026 ), vec3( 0.16, 0.12, 0.07 ), vLook.y );
	vec3 light = vec3( 1.0, 0.6, 0.28 ) * ( 0.008 + 0.22 * spill * uWarm ) * facing + vec3( 0.16, 0.2, 0.32 ) * 0.025 * ( 0.6 + 0.4 * vN.y );
	vec3 col = walnut * light;

	vec2 uv = vUV;
	float lineGain = ( 0.035 + 0.4 * spill * ( 0.4 + 0.6 * uWarm ) ) * vThin;
	vec3 lines = vec3( 0.0 );
	if ( vCap < 0.5 ) {
		float ls = vLook.z;
		lines += latLines( uv, 3.1 * ls, 0.06, vLook.x * 13.0, 2.4, vLook.w );
		lines += latLines( uv, 13.0 * ls, 0.12, vLook.x * 29.0 + 4.0, 0.9, 0.0 );
		if ( uFine > 0.5 ) lines += latLines( uv, 47.0 * ls, 0.2, vLook.x * 53.0 + 9.0, 0.3, 0.0 );
		// pulses: a bright bead running along a few of the coarse lines
		if ( uPulse > 0.5 && vLook.w > 0.55 ) {
			float x = uv.y * 3.1 * ls;
			float id = floor( x );
			if ( latHash( id * 3.17 + vLook.x * 5.0 ) > 0.8 ) {
				float period = 24.0 + 20.0 * latHash( id + 1.3 );
				float run = uv.x - uTime * ( 0.6 + 0.9 * latHash( id + 7.7 ) ) + latHash( id ) * period;
				float q = ( fract( run / period ) - 0.5 ) * period;
				float bead = exp( -q * q * 2.5 );
				float cov = latStripe( x, 0.06, fwidth( x ) );
				lines += vec3( 1.0, 0.7, 0.4 ) * bead * cov * 9.0;
			}
		}
	} else {
		// the end of a bar: the cut through its lines, a few dim points
		col *= 0.45;
	}
	col += lines * lineGain * 6.0;
	outColour = vec4( col * fog * uBright, 1.0 );
}
`;

// ---------------------------------------------------------------------------------------------
// Threads (additive)

const THREAD_VS = /* glsl */ `
in vec3 aStart; // bottom / start of the thread
in vec4 aDir; // axis (0 x, 1 y, 2 z), length, width, phase
in vec4 aLook; // seed, speed (m/s along the axis), fade in, rank
uniform float uTime;
uniform float uKeep;
uniform float uPx;
out vec2 vUV; // along (0..len m), across (-1..1)
out vec4 vLook;
out float vLen;
out float vThin;
out vec3 vWorld;

void main() {
	if ( aLook.w > uKeep ) {
		gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
		return;
	}
	int ax = int( aDir.x + 0.5 );
	vec3 A = ax == 0 ? vec3( 1.0, 0.0, 0.0 ) : ( ax == 1 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 ) );
	float along = ( position.y + 0.5 ) * aDir.y;
	vec3 base = aStart + A * along;
	// a camera-facing ribbon around the axis
	vec3 toCam = cameraPosition - base;
	vec3 side = normalize( cross( A, toCam ) );
	float d = length( toCam );
	float minW = uPx * d * 1.5;
	float w = max( aDir.z, minW );
	vThin = aDir.z / w;
	vec3 wp = base + side * position.x * w;
	vUV = vec2( along, position.x * 2.0 );
	vLook = aLook;
	vLen = aDir.y;
	vWorld = wp;
	gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}
`;

const THREAD_FS = /* glsl */ `
precision highp float;
in vec2 vUV;
in vec4 vLook;
in float vLen;
in float vThin;
in vec3 vWorld;
uniform float uTime;
uniform float uBright;
uniform float uWarm;
uniform float uFogK;
uniform float uPulse;
out vec4 outColour;
${WINDOW_GLSL}
${HASH_GLSL}
${PALETTE_GLSL}

void main() {
	if ( latBehindWindow( vWorld ) ) discard;
	float d = distance( vWorld, cameraPosition );
	float fog = exp( -d * uFogK ) * ( 1.0 - smoothstep( ${(FAR * 0.72).toFixed(1)}, ${(FAR - 1).toFixed(1)}, d ) );
	float across = 1.0 - smoothstep( 0.2, 1.0, abs( vUV.y ) );
	// fades in from its start (vLook.z metres), out toward its far end
	float ends = smoothstep( 0.0, max( vLook.z, 0.01 ), vUV.x ) * ( 1.0 - smoothstep( vLen * 0.45, vLen, vUV.x ) );
	// the streak flows along the thread
	float run = vUV.x - uTime * vLook.y;
	float s = latNoise( run * 0.6 + vLook.x * 41.0 );
	float seg = 0.35 + 0.65 * smoothstep( 0.25, 0.85, s );
	vec3 col = latLineColour( fract( vLook.x * 3.7 ) );
	float k = across * ends * seg * vThin;
	vec3 c = col * k * ( 0.08 + 0.14 * uWarm );
	if ( uPulse > 0.5 && fract( vLook.x * 11.3 ) > 0.72 ) {
		float period = 14.0 + 12.0 * fract( vLook.x * 5.1 );
		float q = ( fract( ( vUV.x - uTime * ( 0.5 + 0.8 * fract( vLook.x * 2.3 ) ) ) / period ) - 0.5 ) * period;
		c += vec3( 1.0, 0.72, 0.42 ) * exp( -q * q * 3.0 ) * across * ends * vThin * 6.0;
	}
	outColour = vec4( c * fog * uBright, 1.0 );
}
`;

// ---------------------------------------------------------------------------------------------
// Placement

/** mulberry32 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The room's shell in world space. */
export interface RoomShell {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Floor and wall top. */
  y0: number;
  top: number;
}

export const DEFAULT_SHELL: RoomShell = { x0: 0, x1: 3.9, z0: -3.6, z1: 0, y0: 0, top: 2.7 };

export interface Aabb {
  min: [number, number, number];
  max: [number, number, number];
}
const hits = (a: Aabb, b: Aabb) =>
  a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] && a.max[1] > b.min[1] && a.min[2] < b.max[2] && a.max[2] > b.min[2];

/** Where nothing may stand: the room with a margin, and the way out through the window. */
export function keepOut(s: RoomShell): Aabb[] {
  return [
    { min: [s.x0 - 1.1, s.y0 - 1.6, s.z0 - 1.1], max: [s.x1 + 1.1, s.top + 1.3, s.z1 + 1.1] },
    // the camera's first steps out through the window (outside.ts); beyond, latBehindWindow()
    { min: [s.x0 - 0.5, s.y0 - 0.5, s.z1], max: [s.x1 + 0.5, s.top + 1.0, s.z1 + 2.5] },
  ];
}

export interface BlockData {
  center: Float32Array;
  size: Float32Array;
  anim: Float32Array;
  look: Float32Array;
  count: number;
}

export function placeBlocks(shell: RoomShell, seed: number, count: number): BlockData {
  const r = rng(seed * 7919 + 17);
  const cx = (shell.x0 + shell.x1) / 2;
  const cz = (shell.z0 + shell.z1) / 2;
  const cy = shell.top * 0.5;
  const forbidden = keepOut(shell);
  type B = { c: [number, number, number]; s: [number, number, number]; axis: number; phase: number; amp: number; look: [number, number, number, number]; d: number };
  const out: B[] = [];
  const box: Aabb = { min: [0, 0, 0], max: [0, 0, 0] };
  let guard = 0;
  while (out.length < count && guard++ < count * 40) {
    // direction: half of everything over the room (the view up), the rest all round
    let dx: number;
    let dy: number;
    let dz: number;
    if (r() < 0.5) {
      dy = 0.3 + 0.7 * r();
      const a = r() * Math.PI * 2;
      const h = Math.sqrt(1 - dy * dy);
      dx = Math.cos(a) * h;
      dz = Math.sin(a) * h;
    } else {
      dy = r() * 2 - 1;
      const a = r() * Math.PI * 2;
      const h = Math.sqrt(1 - dy * dy);
      dx = Math.cos(a) * h;
      dz = Math.sin(a) * h;
    }
    // log-uniform distance: as much structure per octave of distance, so no scale looks emptier
    const dist = 3.5 * Math.pow(48 / 3.5, r());
    const scale = Math.min(6, Math.max(0.4, dist / 8));
    const grid = 0.45 * scale;
    const snap = (v: number) => Math.round(v / grid) * grid;
    const px = snap(cx + dx * dist);
    const py = snap(cy + dy * dist);
    const pz = snap(cz + dz * dist);
    const overRoom = py > shell.top + 1 && Math.abs(px - cx) < 7 && Math.abs(pz - cz) < 7;
    const ra = r();
    const axis = overRoom ? (ra < 0.2 ? 1 : ra < 0.6 ? 0 : 2) : ra < 0.42 ? 1 : ra < 0.71 ? 0 : 2;
    // a stack: parallel copies, like shelves (horizontal bars stacked up) or slats (pillars in a row)
    const copies = 1 + Math.floor(Math.pow(r(), 1.6) * 6);
    const len = scale * 1.2 * Math.pow(14, r());
    const thin = (u: number) => scale * (0.025 + 0.42 * Math.pow(u, 2.6));
    const wa = thin(r());
    const wb = thin(r());
    const stackAxis = axis === 1 ? (r() < 0.5 ? 0 : 2) : 1;
    const gap = (axis === 1 ? wa : wb) + scale * (0.06 + 0.3 * r());
    const amp = scale * (0.15 + 1.1 * r());
    const phase = r();
    const tone = r();
    const lineScale = (0.7 + 0.6 * r()) / Math.sqrt(scale);
    const hot = r();
    for (let k = 0; k < copies && out.length < count; k++) {
      const c: [number, number, number] = [px, py, pz];
      c[stackAxis] += (k - (copies - 1) / 2) * gap;
      const s: [number, number, number] = [0, 0, 0];
      const l = len * (0.75 + 0.5 * r());
      const other = [0, 1, 2].filter((i) => i !== axis);
      s[axis] = l;
      s[other[0]!] = wa * (0.9 + 0.2 * r());
      s[other[1]!] = wb * (0.9 + 0.2 * r());
      // its whole travel must stay clear of the room
      for (let i = 0; i < 3; i++) {
        const reach = i === axis ? s[i] / 2 + amp : s[i] / 2 + 0.02;
        box.min[i] = c[i] - reach;
        box.max[i] = c[i] + reach;
      }
      if (forbidden.some((f) => hits(box, f))) continue;
      const d = Math.hypot(c[0] - cx, c[1] - cy, c[2] - cz);
      out.push({ c, s, axis, phase: (phase + k * 0.013) % 1, amp, look: [r(), tone, lineScale, hot], d });
    }
  }
  // near first: the depth test rejects what the near ones hide
  out.sort((a, b) => a.d - b.d);
  const n = out.length;
  const data: BlockData = { center: new Float32Array(n * 3), size: new Float32Array(n * 3), anim: new Float32Array(n * 4), look: new Float32Array(n * 4), count: n };
  // a rank per block for the quality levels (uKeep): random, so a lower level thins evenly
  const rr = rng(seed * 31 + 5);
  out.forEach((b, i) => {
    data.center.set(b.c, i * 3);
    data.size.set(b.s, i * 3);
    data.anim.set([b.axis, b.phase, b.amp, rr()], i * 4);
    data.look.set(b.look, i * 4);
  });
  return data;
}

export interface ThreadData {
  start: Float32Array;
  dir: Float32Array;
  look: Float32Array;
  count: number;
}

export function placeThreads(shell: RoomShell, seed: number, count: number): ThreadData {
  const r = rng(seed * 104729 + 3);
  const start: number[] = [];
  const dir: number[] = [];
  const look: number[] = [];
  const forbidden = keepOut(shell);
  // 1. the walls' slats carried on upward: thin vertical threads standing on the wall tops
  const walls: Array<[number, number, number, number]> = [
    [shell.x0, shell.z0, shell.x1, shell.z0],
    [shell.x0, shell.z1, shell.x1, shell.z1],
    [shell.x0, shell.z0, shell.x0, shell.z1],
    [shell.x1, shell.z0, shell.x1, shell.z1],
  ];
  const onWalls = Math.floor(count * 0.42);
  for (let i = 0; i < onWalls; i++) {
    const w = walls[i % 4]!;
    const t = r();
    const x = w[0] + (w[2] - w[0]) * t;
    const z = w[1] + (w[3] - w[1]) * t;
    const y = shell.top - 0.35 + r() * 0.5;
    const len = 2 + Math.pow(r(), 1.5) * 26;
    start.push(x, y, z);
    dir.push(1, len, 0.004 + 0.012 * Math.pow(r(), 2), r());
    look.push(r(), 0.08 + 0.3 * r(), 0.35 + r() * 1.2, r());
  }
  // 2. loose bundles in the lattice, mostly vertical, some along x and z
  const box: Aabb = { min: [0, 0, 0], max: [0, 0, 0] };
  const cx = (shell.x0 + shell.x1) / 2;
  const cz = (shell.z0 + shell.z1) / 2;
  let guard = 0;
  while (start.length / 3 < count && guard++ < count * 30) {
    const dist = 3.5 * Math.pow(40 / 3.5, r());
    const a = r() * Math.PI * 2;
    const dy = r() < 0.55 ? 0.25 + 0.75 * r() : r() * 2 - 1;
    const h = Math.sqrt(1 - dy * dy);
    const x = cx + Math.cos(a) * h * dist;
    const y = shell.top * 0.5 + dy * dist;
    const z = cz + Math.sin(a) * h * dist;
    const ra = r();
    const axis = ra < 0.6 ? 1 : ra < 0.8 ? 0 : 2;
    const scale = Math.max(1, dist / 7);
    const len = scale * (3 + Math.pow(r(), 1.3) * 18);
    const bundle = 1 + Math.floor(r() * 5);
    const spread = scale * 0.05;
    for (let k = 0; k < bundle && start.length / 3 < count; k++) {
      const s: [number, number, number] = [x + (r() - 0.5) * spread * 4, y, z + (r() - 0.5) * spread * 4];
      if (axis !== 1) s[1] += (r() - 0.5) * spread * 4;
      for (let i = 0; i < 3; i++) {
        box.min[i] = s[i] - 0.05;
        box.max[i] = s[i] + (i === axis ? len : 0) + 0.05;
      }
      if (forbidden.some((f) => hits(box, f))) continue;
      start.push(...s);
      dir.push(axis, len * (0.7 + 0.6 * r()), scale * (0.004 + 0.014 * Math.pow(r(), 2)), r());
      look.push(r(), (r() < 0.5 ? -1 : 1) * (0.1 + 0.5 * r()), 1 + r() * 4, r());
    }
  }
  const n = start.length / 3;
  return { start: new Float32Array(start), dir: new Float32Array(dir), look: new Float32Array(look), count: n };
}

// ---------------------------------------------------------------------------------------------
// The shell: ceiling away, walls dissolving

/** Names in the asset contract (room-src): the ceiling, its lamp, the merged wall mesh. */
const CEILING_NODES = new Set(['ceiling', 'near_lamp']);
const WALLS_NODE = 'walls';
const SHELL_TAG = 'roomShell';

export interface ShellInfo {
  /** The wall mesh's world box (null: the model has no `walls` node). */
  walls: Box3 | null;
  removedCeiling: boolean;
}

/**
 * Before prepareRoom (loader.ts): takes the ceiling (and the lamp hanging from it) out, and gives
 * the wall mesh a material of its own, tagged so the dissolve can find it after merging (a merged
 * mesh keeps its material; a material shared with other meshes would dissolve those too).
 */
export function openShell(root: Object3D, cfg: { ceilingOpen: boolean } = LATTICE): ShellInfo {
  root.updateMatrixWorld(true);
  const drop: Object3D[] = [];
  let walls: Box3 | null = null;
  root.traverse((o) => {
    if (cfg.ceilingOpen && CEILING_NODES.has(o.name)) drop.push(o);
    const mesh = o as Mesh;
    if (o.name === WALLS_NODE && mesh.isMesh && !Array.isArray(mesh.material)) {
      const own = (mesh.material as Material).clone();
      own.userData[SHELL_TAG] = 'walls';
      mesh.material = own;
      walls = new Box3().setFromObject(mesh);
    }
  });
  for (const o of drop) {
    o.removeFromParent();
    o.traverse((c) => {
      const m = c as Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    });
  }
  return { walls, removedCeiling: drop.some((o) => o.name === 'ceiling') };
}

export function shellFrom(info: ShellInfo): RoomShell {
  const b = info.walls;
  if (!b || b.isEmpty()) return DEFAULT_SHELL;
  // the walls' inner faces sit a few cm inside the box (wall thickness); the outer box is enough
  return { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, y0: Math.max(b.min.y, 0), top: b.max.y };
}

const DISSOLVE_VS = 'varying vec3 vDisW;\nvarying vec3 vDisN;\n';
const DISSOLVE_FS_PARS = /* glsl */ `
varying vec3 vDisW;
varying vec3 vDisN;
uniform vec4 uDisBox;
uniform vec4 uDisOpen;
uniform vec2 uDisBand;
uniform float uDisCut;
float disHash( float p ) {
	p = fract( p * 0.1031 );
	p *= p + 33.33;
	p *= p + p;
	return fract( p );
}
float disStripe( float x, float duty, float fw ) {
	float h = max( fw * 0.5, 1e-4 );
	float a = x - h;
	float b = x + h;
	float fa = floor( a ) * duty + min( fract( a ), duty );
	float fb = floor( b ) * duty + min( fract( b ), duty );
	return ( fb - fa ) / ( 2.0 * h );
}
// how high (0..1 of the band, can exceed 1) the slat at stripe id stands
float disTop( float id, float open ) {
	float g = disHash( floor( id / 9.0 ) * 3.7 + 1.0 );
	float f = disHash( id * 1.37 + 5.0 );
	float t = 0.5 * g + 0.5 * f;
	t = 0.25 + t * t * 1.4;
	return mix( 3.0, t, open );
}
`;
const DISSOLVE_FS_MAIN = /* glsl */ `
float disAlpha = 1.0;
float disGlow = 0.0;
{
	// derivatives first, outside any branch
	float bandH = max( uDisBand.y - uDisBand.x, 0.05 );
	float t = ( vDisW.y - uDisBand.x ) / bandH;
	// which wall: by the face's own direction (corners and wall tops by the nearest side)
	vec3 an = abs( vDisN );
	vec2 mid = vec2( uDisBox.x + uDisBox.y, uDisBox.z + uDisBox.w ) * 0.5;
	vec2 rel = ( vDisW.xz - mid ) / max( vec2( uDisBox.y - uDisBox.x, uDisBox.w - uDisBox.z ), vec2( 0.01 ) );
	bool sideX = an.x > an.z + 0.01 || ( an.y > max( an.x, an.z ) && abs( rel.x ) > abs( rel.y ) );
	float open = sideX ? ( rel.x < 0.0 ? uDisOpen.z : uDisOpen.w ) : ( rel.y < 0.0 ? uDisOpen.y : uDisOpen.x );
	// strands across the wall: each one narrows from full width to a line, then ends
	float x = ( sideX ? vDisW.z : vDisW.x ) * 52.0;
	float fw = max( fwidth( x ), 1e-4 );
	float ft = max( fwidth( t ), 1e-4 );
	if ( t > 0.0 && open > 0.001 ) {
		float id = floor( x );
		float life = disTop( id, open );
		float q = t / life;
		float duty = mix( 1.0, 0.12 + 0.3 * disHash( id * 3.3 + 2.0 ), smoothstep( 0.0, 0.3, q ) );
		// box-filtered centred stripe of this width (the neighbours' widths are close enough)
		float stripe = disStripe( x - 0.5 + duty * 0.5, duty, fw );
		float alive = clamp( ( 1.0 - q ) * life / ft + 0.5, 0.0, 1.0 );
		float cov = stripe * alive;
		// far away: the average share still standing
		float share = clamp( 1.0 - open * smoothstep( 0.0, 1.2, t ) * 0.85, 0.0, 1.0 );
		float detail = 1.0 - smoothstep( 0.45, 1.0, fw );
		disAlpha = mix( share, cov, detail );
		// the thin end of a strand is a line of light (the lattice's lines start here)
		disGlow = smoothstep( 0.2, 1.0, q ) * alive * detail * open * ( 0.3 + 0.7 * disHash( id * 7.7 ) );
		if ( disAlpha < uDisCut ) discard;
	}
}
`;

/**
 * After prepareRoom: the wall material (found by its tag) gets the dissolve. World space, so the
 * slats are continuous round corners and across merged parts. MSAA tiers resolve the slat edges by
 * alpha to coverage; without MSAA the cut is a plain discard at half coverage.
 */
export function dissolveWalls(root: Object3D, shell: RoomShell, uniforms: DissolveUniforms): Material[] {
  const found = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (m.userData?.[SHELL_TAG] === 'walls') found.add(m);
  });
  uniforms.uDisBox.value.set(shell.x0, shell.x1, shell.z0, shell.z1);
  for (const m of found) {
    m.alphaToCoverage = true;
    addShaderPatch(m, {
      key: 'dissolve',
      apply(shader) {
        Object.assign(shader.uniforms, uniforms);
        let vs = injectAfter(shader.vertexShader, '#include <common>', DISSOLVE_VS, 'dissolve');
        vs = injectAfter(vs, '#include <project_vertex>', 'vDisW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvDisN = normalize( mat3( modelMatrix ) * objectNormal );', 'dissolve');
        shader.vertexShader = vs;
        let fs = injectAfter(shader.fragmentShader, '#include <common>', DISSOLVE_FS_PARS, 'dissolve');
        fs = injectAfter(fs, '#include <clipping_planes_fragment>', DISSOLVE_FS_MAIN, 'dissolve');
        fs = injectAfter(fs, '#include <alphatest_fragment>', 'diffuseColor.a *= disAlpha;', 'dissolve');
        fs = injectBefore(fs, '#include <opaque_fragment>', 'outgoingLight = outgoingLight * ( 1.0 - 0.7 * disGlow ) + vec3( 1.0, 0.55, 0.24 ) * disGlow * 0.28;', 'dissolve');
        shader.fragmentShader = fs;
      },
    });
  }
  return [...found];
}

export interface DissolveUniforms {
  uDisBox: { value: Vector4 };
  uDisOpen: { value: Vector4 };
  uDisBand: { value: Vector2 };
  uDisCut: { value: number };
}

// ---------------------------------------------------------------------------------------------
// The sky behind the window

/**
 * The sky photo is a big plane outside the window. With the walls open above the window it would
 * show there too, as a blurred sky over the room; it is clipped to what the window frames while
 * the camera is inside (the fly-through to the portfolio passes the glass, and then sees all of it).
 */
export function clipSkyToWindow(material: Material, rect: Box3): void {
  const uWin = { value: new Vector4(rect.min.x - 0.03, rect.max.x + 0.03, rect.min.y - 0.03, rect.max.y + 0.03) };
  const uWinZ = { value: (rect.min.z + rect.max.z) / 2 };
  addShaderPatch(material, {
    key: 'skyclip',
    apply(shader) {
      shader.uniforms.uWin = uWin;
      shader.uniforms.uWinZ = uWinZ;
      let vs = injectAfter(shader.vertexShader, '#include <common>', 'varying vec3 vSkyW;', 'skyclip');
      vs = injectAfter(vs, '#include <project_vertex>', 'vSkyW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;', 'skyclip');
      shader.vertexShader = vs;
      let fs = injectAfter(shader.fragmentShader, '#include <common>', 'varying vec3 vSkyW;\nuniform vec4 uWin;\nuniform float uWinZ;', 'skyclip');
      fs = injectAfter(
        fs,
        '#include <clipping_planes_fragment>',
        `if ( cameraPosition.z < uWinZ && vSkyW.z > uWinZ ) {
	vec3 sd = vSkyW - cameraPosition;
	vec2 sh = cameraPosition.xy + sd.xy * ( ( uWinZ - cameraPosition.z ) / sd.z );
	if ( sh.x < uWin.x || sh.x > uWin.y || sh.y < uWin.z || sh.y > uWin.w ) discard;
}`,
        'skyclip',
      );
      shader.fragmentShader = fs;
    },
  });
}

// ---------------------------------------------------------------------------------------------
// The lattice object

export interface LatticeConfig {
  enabled: boolean;
  ceilingOpen: boolean;
  dissolveStart: number;
  walls: { window: number; door: number; left: number; right: number };
  density: number;
  speed: number;
  homeFps: number;
  brightness: number;
  fog: number;
  seed: number;
}

/** `?lattice=0` turns it off (comparison flag); `?lattice=<seed>` picks another layout. */
export function latticeConfigFromUrl(search: string, base: LatticeConfig = LATTICE): LatticeConfig {
  const v = new URLSearchParams(search).get('lattice');
  if (v === null) return { ...base, walls: { ...base.walls } };
  if (v === '0' || v === 'off') return { ...base, walls: { ...base.walls }, enabled: false, ceilingOpen: false };
  const n = Number(v);
  return { ...base, walls: { ...base.walls }, seed: Number.isFinite(n) && n > 0 ? n : base.seed };
}

export class Lattice {
  readonly config: LatticeConfig;
  readonly dissolve: DissolveUniforms;
  private readonly blocks: Mesh;
  private readonly threads: Mesh;
  private readonly uniforms = {
    uTime: { value: 0 },
    uKeep: { value: 1 },
    uPx: { value: 0.001 },
    uBright: { value: 1 },
    uWarm: { value: 1 },
    uFogK: { value: 1 / 17 },
    uPulse: { value: 1 },
    uFine: { value: 1 },
    uRoomC: { value: new Vector3(1.95, 1.35, -1.8) },
    uWin: { value: new Vector4(0, 0, 0, 0) },
    uWinZ: { value: 0 },
    uSkyMin: { value: new Vector3(1, 1, 1) },
    uSkyMax: { value: new Vector3(-1, -1, -1) },
  };
  private readonly threadUniforms: typeof this.uniforms;
  private time = 0;
  private level: LatticeLevel = 2;
  private readonly reducedMotion: boolean;
  // visibility: an occlusion query around the blocks' draw
  private gl2: WebGL2RenderingContext | null = null;
  private query: WebGLQuery | null = null;
  private queryOpen = false;
  private queryPending = false;
  private seen = true;
  private readonly bounds = new Box3();

  constructor(opts: { scene: Scene; shell: RoomShell; reducedMotion: boolean; config?: LatticeConfig }) {
    this.config = opts.config ?? { ...LATTICE, walls: { ...LATTICE.walls } };
    this.reducedMotion = opts.reducedMotion;
    const cfg = this.config;
    const s = opts.shell;
    this.uniforms.uRoomC.value.set((s.x0 + s.x1) / 2, s.top * 0.75, (s.z0 + s.z1) / 2);
    this.uniforms.uFogK.value = 1 / Math.max(2, cfg.fog);
    this.uniforms.uBright.value = cfg.brightness;

    const w = cfg.walls;
    this.dissolve = {
      uDisBox: { value: new Vector4(s.x0, s.x1, s.z0, s.z1) },
      // x: window wall (z1), y: door wall (z0), z: left (x0), w: right (x1)
      uDisOpen: { value: new Vector4(w.window, w.door, w.left, w.right) },
      uDisBand: { value: new Vector2(cfg.dissolveStart, s.top) },
      uDisCut: { value: 0.5 },
    };

    // blocks
    const bd = placeBlocks(s, cfg.seed, Math.round(BLOCK_COUNT * Math.max(0.1, cfg.density)));
    const box = new BoxGeometry(1, 1, 1);
    const g = new InstancedBufferGeometry();
    g.index = box.index;
    g.setAttribute('position', box.getAttribute('position'));
    g.setAttribute('normal', box.getAttribute('normal'));
    g.setAttribute('aCenter', new InstancedBufferAttribute(bd.center, 3));
    g.setAttribute('aSize', new InstancedBufferAttribute(bd.size, 3));
    g.setAttribute('aAnim', new InstancedBufferAttribute(bd.anim, 4));
    g.setAttribute('aLook', new InstancedBufferAttribute(bd.look, 4));
    g.instanceCount = bd.count;
    const bm = new ShaderMaterial({ name: 'lattice_blocks', glslVersion: GLSL3, vertexShader: BLOCK_VS, fragmentShader: BLOCK_FS, uniforms: this.uniforms });
    this.blocks = new Mesh(g, bm);
    this.blocks.name = 'lattice:blocks';
    this.blocks.frustumCulled = false;
    // after the room's opaque meshes: the walls hide most of it before it is shaded
    this.blocks.renderOrder = 10;
    this.blocks.matrixAutoUpdate = false;
    this.blocks.onBeforeRender = (renderer) => this.beginQuery(renderer);
    this.blocks.onAfterRender = () => this.endQuery();

    // threads
    const td = placeThreads(s, cfg.seed, Math.round(THREAD_COUNT * Math.max(0.1, cfg.density)));
    const quad = new PlaneGeometry(1, 1);
    const tg = new InstancedBufferGeometry();
    tg.index = quad.index;
    tg.setAttribute('position', quad.getAttribute('position'));
    tg.setAttribute('aStart', new InstancedBufferAttribute(td.start, 3));
    tg.setAttribute('aDir', new InstancedBufferAttribute(td.dir, 4));
    tg.setAttribute('aLook', new InstancedBufferAttribute(td.look, 4));
    tg.instanceCount = td.count;
    this.threadUniforms = { ...this.uniforms, uKeep: { value: 1 } };
    const tm = new ShaderMaterial({
      name: 'lattice_threads',
      glslVersion: GLSL3,
      vertexShader: THREAD_VS,
      fragmentShader: THREAD_FS,
      uniforms: this.threadUniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.threads = new Mesh(tg, tm);
    this.threads.name = 'lattice:threads';
    this.threads.frustumCulled = false;
    this.threads.renderOrder = 10;
    this.threads.matrixAutoUpdate = false;

    for (let i = 0; i < bd.count; i++) {
      const c = new Vector3().fromArray(bd.center, i * 3);
      this.bounds.expandByPoint(c);
    }
    if (cfg.enabled) {
      opts.scene.add(this.blocks);
      opts.scene.add(this.threads);
    }
    this.applyLevel();
  }

  /**
   * The window's rectangle and the box around the sky photo (both world space): the lattice is
   * never drawn through the glass, nor in front of the photo once the camera has gone out.
   */
  setWindow(rect: Box3 | null, sky: Box3 | null): void {
    if (!rect || rect.isEmpty()) return;
    const u = this.uniforms;
    u.uWin.value.set(rect.min.x, rect.max.x, rect.min.y, rect.max.y);
    u.uWinZ.value = (rect.min.z + rect.max.z) / 2;
    const box = rect.clone();
    if (sky && !sky.isEmpty()) box.union(sky);
    box.min.z = u.uWinZ.value;
    box.expandByScalar(0.3);
    u.uSkyMin.value.copy(box.min);
    u.uSkyMax.value.copy(box.max);
  }

  get enabled(): boolean {
    return this.config.enabled;
  }

  /** Lattice pixels reached the screen in the last frame the query answered for. */
  get onScreen(): boolean {
    return this.config.enabled && this.seen;
  }

  /** It moves (the frame loop must run at full rate while it is on screen). */
  get animating(): boolean {
    return this.onScreen && !this.reducedMotion && this.config.speed > 0;
  }

  /** Draw calls it adds. */
  get drawCalls(): number {
    return this.config.enabled ? 2 : 0;
  }

  get instances(): { blocks: number; threads: number } {
    const b = (this.blocks.geometry as InstancedBufferGeometry).instanceCount;
    const t = (this.threads.geometry as InstancedBufferGeometry).instanceCount;
    return { blocks: Math.round(b * this.uniforms.uKeep.value), threads: Math.round(t * this.threadUniforms.uKeep.value) };
  }

  setLevel(level: LatticeLevel): void {
    if (level === this.level) return;
    this.level = level;
    this.applyLevel();
  }

  private applyLevel(): void {
    const l = LEVELS[this.level];
    this.uniforms.uKeep.value = l.keep;
    this.threadUniforms.uKeep.value = l.threads;
    this.uniforms.uPulse.value = l.pulses;
    this.uniforms.uFine.value = l.fine;
  }

  /** MSAA on the scene target: the wall slats resolve by alpha to coverage, else a hard cut. */
  setSamples(samples: number): void {
    this.dissolve.uDisCut.value = samples > 0 ? 0.02 : 0.5;
  }

  /**
   * Per frame. `lampOn` 0..1 (the lamp's light-map mix): the warm spill from the room follows it.
   * `heightPx` is the drawing buffer's height in device pixels.
   */
  update(dt: number, camera: PerspectiveCamera, heightPx: number, lampOn: number): void {
    if (!this.reducedMotion) this.time += dt * this.config.speed;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, heightPx);
    this.uniforms.uWarm.value = 0.25 + 0.75 * lampOn;
    this.pollQuery();
  }

  private beginQuery(renderer: WebGLRenderer): void {
    if (this.queryPending || this.queryOpen) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.createQuery !== 'function') return;
    if (gl !== this.gl2 || !this.query) {
      this.gl2 = gl;
      this.query = gl.createQuery();
    }
    if (!this.query) return;
    gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, this.query);
    this.queryOpen = true;
  }

  private endQuery(): void {
    if (!this.queryOpen || !this.gl2) return;
    this.gl2.endQuery(this.gl2.ANY_SAMPLES_PASSED_CONSERVATIVE);
    this.queryOpen = false;
    this.queryPending = true;
  }

  private pollQuery(): void {
    const gl = this.gl2;
    if (!this.queryPending || !gl || !this.query) return;
    if (gl.isContextLost()) {
      this.queryPending = false;
      this.query = null;
      return;
    }
    if (!gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) return;
    this.seen = !!gl.getQueryParameter(this.query, gl.QUERY_RESULT);
    this.queryPending = false;
  }

  /** After a context loss the query object is gone. */
  resetQuery(): void {
    this.query = null;
    this.queryOpen = false;
    this.queryPending = false;
    this.seen = true;
  }

  dispose(): void {
    this.blocks.removeFromParent();
    this.threads.removeFromParent();
    this.blocks.geometry.dispose();
    this.threads.geometry.dispose();
    (this.blocks.material as Material).dispose();
    (this.threads.material as Material).dispose();
    if (this.query && this.gl2 && !this.gl2.isContextLost()) this.gl2.deleteQuery(this.query);
    this.query = null;
  }
}
