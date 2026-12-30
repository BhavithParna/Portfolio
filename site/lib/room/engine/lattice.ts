import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  Color,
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
} from "three";
import { addShaderPatch, injectAfter, injectBefore } from "./shaderPatch";

/**
 * The lattice: an endless, ordered structure of striped shafts and corridors around and above the
 * room (owner, 2026-12: "behind these walls and above I want an infinite labyrinth ... that's
 * shifting"; then, against a still of the tesseract: "more like this, it's too disorganized").
 * The room is one cell of it: an open-topped box standing at the foot of a shaft. The ceiling is
 * taken away at runtime; above the furniture the walls' light falls off smoothly into a warm dusk
 * (dissolveWalls), and the lattice rises out of that same dusk by its angle over the wall tops
 * (latRise), so the room and the structure meet in one soft gradient rather than at an edge.
 * Nothing in the model changes; nothing here lights it.
 *
 * Structure (placed once, seeded; `buildLattice`):
 *   - A 3D grid of cells the size of the room plus a margin all round (one bay = 5.1 x 3 x 4.8 m
 *     for the 3.9 x 2.7 x 3.6 m room), the room being cell (0, 0, 0). Every cell starts solid.
 *   - Voids are carved into it: the shaft rising from the room, a few corridors crossing that
 *     shaft (what the views up at 45 degrees look down), then long random shafts along x, y and z,
 *     and a few halls. Everything stays on the grid, so every edge lines up with every other.
 *   - Each wall between a void and a solid cell is a slab, or two or three ledges stepped at
 *     different depths, like shelving; at most bay boundaries along a shaft a rib frames the void.
 *     Looking down any shaft, the ribs are frames within frames running to its vanishing point.
 *
 * Drawing (two draw calls, all motion on the GPU):
 *   - SLABS: one instanced box mesh, opaque, drawn after the room so the walls reject it early.
 *     Every face is a barcode: bands of the room's colours (cream paper, khaki, tan, walnut,
 *     charcoal, now and then dusk blue) of varied widths running along the face, with fine dark
 *     lines between them, box-filtered per pixel so they average to a tone instead of shimmering
 *     once finer than a pixel. Stripes run along the shaft; ribs and some bays turn them a
 *     quarter, so neighbouring faces alternate. Light is faked: a warm spill from the room, a tone
 *     per bay, side faces darker than floors, slow pulses travelling up the shafts, fog to black.
 *   - GLOW: one instanced additive mesh: translucent striped sheets hanging in a few shafts (the
 *     ghosting where layers overlap) and a few lit edges along ribs.
 * Motion is ordered: some bays' ledges slide slowly along their stripes, together; bands drift
 * along their length; pulses run up the shafts. Brightness is authored for the HDR chain: bodies
 * far below the bloom threshold (renderer.ts, 4.0), the few lit bands near the room above it.
 *
 * Frame pacing: the slabs are drawn inside an occlusion query, so the engine knows whether any
 * lattice pixel reached the screen last frame. Only then does the frame loop run at full rate.
 *
 * ===== TUNE HERE =====
 */
export const LATTICE = {
  /** The whole thing on or off (off: the room as modelled, ceiling and all). `?lattice=0` too. */
  enabled: true,
  /** Take the ceiling away (and the ceiling lamp hanging from it). */
  ceilingOpen: true,
  /**
   * Walls keep the room's light up to this height (metres above the floor); above it they fall off
   * smoothly into the dusk at their tops (the colour the lattice rises out of).
   */
  dissolveStart: 1.9,
  /**
   * How far each wall falls into the dusk at its top, 0 (lit to the top) .. 1 (fully dark).
   * Window wall (z = 0), door wall (z = -3.6), left (x = 0), right (x = 3.9).
   */
  walls: { window: 1, door: 1, left: 1, right: 1 },
  /**
   * Above the walls: the lattice is the dusk itself up to `start` metres over the wall tops, and
   * comes out of it over the next `length` metres (so the junction is one soft gradient, and the
   * structure reads as something far above, not a pattern on a ceiling).
   */
  rise: { start: 0.2, length: 6 },
  /** The dusk (sRGB, at the lamp on; dimmer with it off): the dark the walls and the lattice share. */
  dusk: "#1c130d",
  /** How strongly the stripes read, 0 (each face one even tone) .. 1 (the full barcode). */
  stripeContrast: 0.3,
  /** The bay: the room's footprint plus this margin (m) on every side, and the storey height (m). */
  cell: { margin: 0.6, height: 3 },
  /** How many bays the structure reaches out (sideways, down, up) before the fog. */
  reach: { side: 9, down: 5, up: 15 },
  /** 1 = the full reach (QUALITY trims the far part further on lower tiers). */
  density: 1,
  /** How much is carved out: 0 a solid block round the room's shaft .. 1 a dense warren. */
  shafts: 0.55,
  /** Share of bay boundaries along a shaft that carry a rib (the frames within frames). */
  ribs: 0.8,
  /**
   * Lines per metre across a face (the medium octave). Broad tonal bands are ~0.15x that, the
   * hairlines ~4.3x, the finest dark gaps ~13x; each fades to its mean once finer than a pixel.
   */
  stripes: 11,
  /** Band colours (sRGB) and their shares: cream, khaki, grey-green, charcoal, walnut, cool white. */
  palette: ["#e4dcc4", "#aea886", "#7c826c", "#25261f", "#76573a", "#d2deef"],
  paletteShare: [0.22, 0.24, 0.22, 0.18, 0.09, 0.05],
  /** How much the light pools (0 even .. 1 a few bright pockets in a lot of dark). */
  contrast: 0.5,
  /** In-scattered haze along the view (0 none). */
  hazeGlow: 1,
  /** Share of bays with shelves: blocks stacked out from a wall, stepping into the void. */
  shelves: 0.35,
  /** Share of bays lit as if from within. */
  litBays: 0.1,
  /** Share of bays whose ledges slide along their stripes. */
  moving: 0.3,
  /** Share of ribs with a translucent ghost beside them (doubled edges). */
  ghosts: 0.3,
  /** Translucent sheets hanging in the shafts: 0 none .. 1 the authored count. */
  haze: 1,
  /** Motion: 1 = the authored drift; 0 = still. */
  speed: 1,
  /**
   * Frames per second while only the lattice moves and the visitor rests at the landing view (where
   * it is a strip along the top edge). Anywhere else it draws at the display's full rate while any of
   * it is on screen; with none on screen, the room's idle cadence (14).
   */
  homeFps: 30,
  /** Overall brightness of the lattice. */
  brightness: 0.75,
  /** Fog distance (m): where the structure has dimmed to about a third. */
  fog: 22,
  /** The seed of the layout: another number is another lattice. */
  seed: 7,
};

/** Per quality level (0 = lowest): reach (m), sheets kept, pulses, fine-line octave. */
const LEVELS = [
  { far: 30, haze: 0, pulses: 0, fine: 0 },
  { far: 44, haze: 0.5, pulses: 1, fine: 1 },
  { far: 58, haze: 1, pulses: 1, fine: 1 },
] as const;
export type LatticeLevel = 0 | 1 | 2;

/** How far a slab reaches back into its solid cell (m): steps never show a gap behind them. */
const BACK = 0.3;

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
vec3 latAxis( float a ) {
	return a < 0.5 ? vec3( 1.0, 0.0, 0.0 ) : ( a < 1.5 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 ) );
}
// band widths vary (a monotonic warp of the band coordinate: 0.3x .. 1.7x)
float latWarp( float x, float seed ) {
	return x + 0.35 * sin( 0.83 * x + seed ) + 0.2 * sin( 2.1 * x + 2.0 * seed );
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

const paletteGlsl = (share: readonly number[]) => {
  const cum: number[] = [];
  const total = share.reduce((a, b) => a + b, 0) || 1;
  share.reduce((acc, s) => (cum.push((acc + s) / total), acc + s), 0);
  const f = (v: number) => v.toFixed(4);
  return /* glsl */ `
uniform vec3 uPal[ 6 ];
uniform vec3 uPalMean;
uniform float uHotK;
uniform float uStripeK;
vec3 latPal( float h ) {
	if ( h < ${f(cum[0]!)} ) return uPal[ 0 ];
	if ( h < ${f(cum[1]!)} ) return uPal[ 1 ];
	if ( h < ${f(cum[2]!)} ) return uPal[ 2 ];
	if ( h < ${f(cum[3]!)} ) return uPal[ 3 ];
	if ( h < ${f(cum[4]!)} ) return uPal[ 4 ];
	return uPal[ 5 ];
}
// a value per line id (its hash), box-filtered across the pixel, its mean once finer than a pixel
float latIdLum( float x, float fw, float seed ) {
	float xa = x - 0.5 * fw;
	float xb = x + 0.5 * fw;
	float ia = floor( xa );
	float ib = floor( xb );
	float v = latHash( ia * 1.37 + seed );
	if ( ib > ia ) v = mix( v, latHash( ib * 1.37 + seed ), clamp( ( xb - ib ) / max( fw, 1e-4 ), 0.0, 1.0 ) );
	return mix( v, 0.5, smoothstep( 0.4, 1.0, fw ) );
}
// the share of the pixel on lines whose hash is over thr (a few lit lines), gone once sub-pixel
float latIdHot( float x, float fw, float seed, float thr ) {
	float xa = x - 0.5 * fw;
	float xb = x + 0.5 * fw;
	float ia = floor( xa );
	float ib = floor( xb );
	float v = step( thr, latHash( ia * 3.91 + seed ) );
	if ( ib > ia ) v = mix( v, step( thr, latHash( ib * 3.91 + seed ) ), clamp( ( xb - ib ) / max( fw, 1e-4 ), 0.0, 1.0 ) );
	return v * ( 1.0 - smoothstep( 0.5, 1.0, fw ) );
}
// a broad band: one colour at one tone; mostly mid to dark, now and then a bright or a black bar
vec3 latBroad( float id, float seed ) {
	float h = latHash( id * 1.731 + seed );
	float h2 = latHash( id * 0.613 + seed * 3.7 + 11.0 );
	float tone = h2 < 0.12 ? 0.07 : ( h2 > 0.9 ? 1.7 : 0.3 + 0.8 * h2 );
	return latPal( h ) * tone;
}
/*
 * The stripes of a face, across coordinate v and along u (metres): broad tonal bands, medium lines
 * that streak along their length with soft ends (drifting slowly), hairlines, the finest dark gaps.
 * 'hot': the few lines that glow (to be lit apart from the body). fine < 0.5: the two fine octaves
 * as their means (the lowest tier).
 */
vec3 latStripes( float v, float u, float seed, float dens, float t, float fine, out vec3 hot ) {
	float x0 = latWarp( v * dens * 0.15, seed );
	float f0 = fwidth( x0 );
	float a0 = x0 - 0.5 * f0;
	float b0 = x0 + 0.5 * f0;
	float i0 = floor( a0 );
	float j0 = floor( b0 );
	vec3 c = latBroad( i0, seed );
	if ( j0 > i0 ) c = mix( c, latBroad( j0, seed ), clamp( ( b0 - j0 ) / max( f0, 1e-4 ), 0.0, 1.0 ) );
	c = mix( c, uPalMean, smoothstep( 0.45, 1.0, f0 ) );
	c = mix( uPalMean, c, uStripeK );

	float x1 = latWarp( v * dens, seed * 1.9 + 3.0 );
	float f1 = fwidth( x1 );
	float id1 = floor( x1 );
	float h1 = latHash( id1 * 2.17 + seed );
	float sm = latNoise( u * ( 0.12 + 0.3 * h1 ) + id1 * 7.13 - t * ( 0.06 + 0.14 * h1 ) );
	float seg = smoothstep( 0.2, 0.85, sm );
	float far1 = smoothstep( 0.4, 1.0, f1 );
	float m1 = latIdLum( x1, f1, seed + 5.0 );
	float lum1 = ( 0.45 + 0.9 * m1 ) * mix( 0.35 + 0.9 * seg, 0.8, far1 );
	float hk = latIdHot( x1, f1, seed + 2.0, 0.972 ) * mix( 0.25 + 0.75 * seg, 0.0, far1 );
	hot = ( latHash( id1 * 5.3 + seed ) > 0.7 ? vec3( 0.78, 0.88, 1.0 ) : vec3( 1.0, 0.92, 0.76 ) ) * hk * uHotK * uStripeK;
	lum1 = mix( 0.8, lum1, uStripeK );

	float lum2 = 1.0;
	float lum3 = 1.0 - 0.7 * 0.35;
	if ( fine > 0.5 ) {
		float x2 = v * dens * 4.3;
		// linear in the filtered value, so its mean does not drift as it fades with distance
		lum2 = 0.15 + 1.7 * latIdLum( x2, fwidth( x2 ), seed + 9.0 );
		float x3 = v * dens * 13.0;
		// (faded to its mean before it nears a pixel: a box filter leaves a faint ripple there)
		float f3 = fwidth( x3 );
		lum3 = 1.0 - 0.7 * mix( latStripe( x3, 0.35, f3 ), 0.35, smoothstep( 0.25, 0.7, f3 ) );
	}
	lum2 = mix( 1.0, lum2, uStripeK );
	lum3 = mix( 1.0 - 0.7 * 0.35, lum3, uStripeK );
	return c * lum1 * lum2 * lum3;
}
`;
};

const FOG_GLSL = /* glsl */ `
uniform float uFogK;
uniform float uFar;
uniform vec2 uRise; // y where the lattice starts to come out of the dusk, and over how many metres
uniform vec4 uRoomBox; // the room's footprint (x0, x1, z0, z1)
uniform vec3 uDusk;
// 0 at the wall tops (all dusk) .. 1 well above them (the structure in its own light). By the
// angle over the walls' rim, not height alone: from inside, whatever is seen just over a wall top
// (low and near, or far off to the side) is in the dusk, so the walls never end against a
// pattern; straight up, the shaft comes out of it over uRise.y metres.
float latRise( vec3 w ) {
	vec2 o = max( max( vec2( uRoomBox.x - w.x, uRoomBox.z - w.z ), vec2( w.x - uRoomBox.y, w.z - uRoomBox.w ) ), 0.0 );
	float r = clamp( ( w.y - uRise.x ) * 3.0 / ( length( o ) + 3.0 ) / max( uRise.y, 0.01 ), 0.0, 1.0 );
	return r * r * ( 3.0 - 2.0 * r );
}
float latFog( float d ) {
	return exp( -pow( d * uFogK, 1.5 ) ) * ( 1.0 - smoothstep( uFar * 0.72, uFar, d ) );
}
`;

// ---------------------------------------------------------------------------------------------
// Slabs

const FIELD_GLSL = /* glsl */ `
// the light in the structure: a smooth field over a couple of bays, pooled (a few bright pockets)
float latField( vec3 w ) {
	vec3 g = ( w - uOrigin ) / uPitch * 0.55 + uField.x;
	vec3 i = floor( g );
	vec3 f = fract( g );
	f = f * f * ( 3.0 - 2.0 * f );
	float n = dot( i, vec3( 1.0, 57.0, 113.0 ) );
	float a = mix( mix( latHash( n ), latHash( n + 1.0 ), f.x ), mix( latHash( n + 57.0 ), latHash( n + 58.0 ), f.x ), f.y );
	float b = mix( mix( latHash( n + 113.0 ), latHash( n + 114.0 ), f.x ), mix( latHash( n + 170.0 ), latHash( n + 171.0 ), f.x ), f.y );
	float v = mix( a, b, f.z );
	return mix( 0.6, pow( v, 3.0 ) * 4.0, uField.y );
}
`;

const SLAB_VS = /* glsl */ `
in vec3 aCenter;
in vec3 aSize;
in vec4 aAxes; // stripe axis (0 x, 1 y, 2 z), shaft axis (3: none), slide amplitude (m), bay phase
in vec4 aLook; // seed, bay tone, band density scale, shaft phase
uniform float uTime;
uniform float uFar;
uniform vec3 uRoomC;
uniform vec3 uOrigin;
uniform vec3 uPitch;
uniform vec3 uField; // field seed offset, contrast, haze
out vec3 vWorld;
out vec3 vRide;
out vec3 vLocal;
out float vField;
out vec3 vHaze;
flat out vec3 vN;
flat out vec3 vSize;
flat out vec4 vAxes;
flat out vec4 vLook;
${HASH_GLSL}
${FIELD_GLSL}

void main() {
	if ( distance( aCenter, uRoomC ) - 0.5 * length( aSize ) > uFar ) {
		gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
		return;
	}
	vec3 S = latAxis( aAxes.x );
	// a bay's ledges slide along their stripes together: a slow ease, about a minute a cycle
	float slide = aAxes.z * sin( uTime * 0.105 + aAxes.w * 6.2831853 );
	vec3 local = position * aSize;
	vRide = aCenter + local;
	vWorld = vRide + S * slide;
	vLocal = local;
	vN = normal;
	vSize = aSize;
	vAxes = aAxes;
	vLook = aLook;
	vField = latField( vWorld );
	// haze: light scattered along the view, as lit as the structure halfway there
	float d = distance( vWorld, cameraPosition );
	float hz = latField( mix( cameraPosition, vWorld, 0.5 ) );
	float dR = distance( mix( cameraPosition, vWorld, 0.5 ), uRoomC );
	vec3 hc = mix( vec3( 0.5, 0.5, 0.44 ), vec3( 0.75, 0.55, 0.36 ), 1.0 / ( 1.0 + dR * dR * 0.03 ) );
	vHaze = hc * ( 0.012 + 0.035 * hz ) * ( 1.0 - exp( -d / 14.0 ) ) * uField.z;
	gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
}
`;

const slabFs = (share: readonly number[]) => /* glsl */ `
precision highp float;
in vec3 vWorld;
in vec3 vRide;
in vec3 vLocal;
in float vField;
in vec3 vHaze;
flat in vec3 vN;
flat in vec3 vSize;
flat in vec4 vAxes;
flat in vec4 vLook;
uniform float uTime;
uniform float uBright;
uniform float uWarm;
uniform float uPulse;
uniform float uFine;
uniform float uDens;
uniform vec2 uLight; // base, near-room spill
uniform vec3 uRoomC;
uniform vec3 uOrigin;
uniform vec3 uPitch;
out vec4 outColour;
${WINDOW_GLSL}
${HASH_GLSL}
${paletteGlsl(share)}
${FOG_GLSL}

void main() {
	if ( latBehindWindow( vWorld ) ) discard;
	vec3 an = abs( vN );
	vec3 inPlane = vec3( 1.0 ) - an;
	// stripes run along the slab's stripe axis; on the faces it ends in, along their longer side
	vec3 A = latAxis( vAxes.x ) * inPlane;
	if ( dot( A, A ) < 0.5 ) {
		vec3 s = vSize * inPlane;
		A = s.x >= max( s.y, s.z ) ? vec3( 1.0, 0.0, 0.0 ) : ( s.y >= s.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 ) );
	}
	vec3 B = inPlane - A;
	float u = dot( vRide, A );
	float seed = vLook.x * 97.0;
	vec3 hot;
	vec3 col = latStripes( dot( vRide, B ), u, seed, uDens * vLook.z, uTime, uFine, hot );
	// the edges of every slab: a soft dark seam, so the masses read
	vec3 hs = vSize * 0.5 - abs( vLocal ) + an * 1e3;
	float e = min( hs.x, min( hs.y, hs.z ) );
	float fe = fwidth( e );
	col *= mix( 0.4, 1.0, smoothstep( 0.0, max( 0.07, fe * 2.0 ), e ) );

	float d = distance( vWorld, cameraPosition );
	float fog = latFog( d );
	if ( fog < 0.002 ) {
		outColour = vec4( mix( uDusk, vHaze, latRise( vWorld ) ), 1.0 );
		return;
	}
	// the corners of every bay fall into shadow: the light pools in the middle of its walls
	vec3 g = ( vWorld - uOrigin ) / uPitch;
	vec3 fr = min( fract( g ), 1.0 - fract( g ) ) * uPitch + an * 1e3;
	float ao = mix( 0.18, 1.0, smoothstep( 0.0, 1.5, min( fr.x, min( fr.y, fr.z ) ) ) );

	// light: the field, the room's spill, a tone per bay; floors brightest, undersides darkest
	float faceK = an.y > 0.5 ? ( vN.y > 0.0 ? 1.15 : 0.7 ) : ( an.x > 0.5 ? 0.95 : 0.82 );
	float dR = distance( vWorld, uRoomC );
	float spill = 1.0 / ( 1.0 + dR * dR * 0.012 );
	vec3 warm = mix( vec3( 1.0 ), vec3( 1.0, 0.76, 0.5 ), 0.6 * spill );
	float lamp = mix( 1.0, uWarm, spill );
	float L = uBright * ( uLight.x * vField + uLight.y * spill * lamp ) * vLook.y * ao;
	// now and then a slow swell of light travels up (or along) the shaft
	if ( uPulse > 0.5 && vAxes.y < 2.5 ) {
		float w = dot( vWorld, latAxis( vAxes.y ) );
		float q = ( fract( ( w - uTime * 1.1 ) / 41.0 + vLook.w ) - 0.5 ) * 41.0;
		L *= 1.0 + 0.9 * exp( -q * q * 0.1 );
	}
	// the lit lines glow where there is light to catch (over the bloom threshold in bright pockets)
	vec3 lit = ( col * faceK * L + hot * uBright * ( 0.15 + 0.85 * min( vField, 2.5 ) ) * vLook.y * ao ) * warm;
	// never glare right behind the room's walls
	float cap = mix( 7.0, 2.5, smoothstep( 6.0, 3.0, dR ) );
	lit *= min( 1.0, cap / max( max( lit.r, lit.g ), 1e-3 ) );
	outColour = vec4( mix( uDusk, lit * fog + vHaze, latRise( vWorld ) ), 1.0 );
}
`;

// ---------------------------------------------------------------------------------------------
// Glow (additive): translucent sheets and lit edges

const GLOW_VS = /* glsl */ `
in vec3 aCenter;
in vec3 aSize;
in vec4 aAxes; // normal axis, stripe axis, slide amplitude (m), phase
in vec4 aLook; // seed, intensity, kind (0 sheet, 1 edge), rank
uniform float uTime;
uniform float uFar;
uniform float uKeep;
uniform float uPx;
uniform vec3 uRoomC;
out vec3 vWorld;
out vec2 vUV; // along (m from the centre), across (-0.5 .. 0.5)
flat out vec4 vLook;
flat out vec3 vLen; // length, the thin edges' dimming, width
${HASH_GLSL}

void main() {
	if ( aLook.w > uKeep || distance( aCenter, uRoomC ) - 0.5 * length( aSize ) > uFar ) {
		gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
		return;
	}
	vec3 N = latAxis( aAxes.x );
	vec3 S = latAxis( aAxes.y );
	vec3 O = vec3( 1.0 ) - N - S;
	float len = dot( aSize, S );
	float wid = dot( aSize, O );
	float slide = aAxes.z * sin( uTime * 0.09 + aAxes.w * 6.2831853 );
	// lit edges keep at least a pixel and a half (and dim to match): no sparkle far away
	float dim = 1.0;
	if ( aLook.z > 0.5 ) {
		float w = max( wid, uPx * distance( aCenter, cameraPosition ) * 1.5 );
		dim = wid / w;
		wid = w;
	}
	vWorld = aCenter + S * ( position.x * len + slide ) + O * position.y * wid;
	vUV = vec2( position.x * len, position.y );
	vLook = aLook;
	vLen = vec3( len, dim, wid );
	gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
}
`;

const glowFs = (share: readonly number[]) => /* glsl */ `
precision highp float;
in vec3 vWorld;
in vec2 vUV;
flat in vec4 vLook;
flat in vec3 vLen;
uniform float uTime;
uniform float uBright;
uniform float uWarm;
uniform float uDens;
uniform vec3 uRoomC;
out vec4 outColour;
${WINDOW_GLSL}
${HASH_GLSL}
${paletteGlsl(share)}
${FOG_GLSL}

void main() {
	if ( latBehindWindow( vWorld ) ) discard;
	float seed = vLook.x * 97.0;
	vec3 hot;
	vec3 bars = latStripes( vUV.y * vLen.z, vUV.x, seed, uDens, uTime, 1.0, hot );
	float fog = latFog( distance( vWorld, cameraPosition ) );
	float hl = 0.5 * vLen.x;
	float ends = smoothstep( 0.0, vLook.z > 0.5 ? min( 1.5, hl ) : hl * 0.8, hl - abs( vUV.x ) );
	vec3 c;
	if ( vLook.z > 0.5 ) {
		// a lit edge: a line of light with a slow streak running along it
		float s = latNoise( vUV.x * 0.35 - uTime * 0.3 + seed );
		c = vec3( 1.0, 0.8, 0.56 ) * ( 0.35 + 0.65 * s ) * ( 1.0 - smoothstep( 0.15, 0.5, abs( vUV.y ) ) ) * vLen.y;
	} else {
		// a sheet: the barcode across its length, ghosted, fading at every border
		float across = 1.0 - smoothstep( 0.0, 0.5, abs( vUV.y ) );
		c = ( bars * 1.6 + hot * 0.3 ) * across * across;
	}
	float dR = distance( vWorld, uRoomC );
	float lamp = mix( 1.0, uWarm, 1.0 / ( 1.0 + dR * dR * 0.012 ) );
	outColour = vec4( c * vLook.y * ends * lamp * fog * uBright * latRise( vWorld ), 1.0 );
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

/** A stable 0..1 hash of integers (the same shaft gets the same pulse phase in every bay). */
function ihash(...v: number[]): number {
  let h = 2166136261;
  for (const x of v) h = Math.imul(h ^ (x | 0), 16777619) ^ (h >>> 13);
  return ((Math.imul(h ^ (h >>> 16), 2246822507) >>> 0) % 100003) / 100003;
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
  a.min[0] < b.max[0] &&
  a.max[0] > b.min[0] &&
  a.min[1] < b.max[1] &&
  a.max[1] > b.min[1] &&
  a.min[2] < b.max[2] &&
  a.max[2] > b.min[2];

/** Where nothing may stand: the room (and a hair round it), and the way out through the window. */
export function keepOut(s: RoomShell): Aabb[] {
  return [
    { min: [s.x0 - 0.06, s.y0 - 0.5, s.z0 - 0.06], max: [s.x1 + 0.06, s.top + 0.02, s.z1 + 0.06] },
    // the camera's first steps out through the window (outside.ts); beyond, latBehindWindow()
    { min: [s.x0 - 0.3, s.y0 - 0.3, s.z1], max: [s.x1 + 0.3, s.top, s.z1 + 2.5] },
  ];
}

/** Instances: centre, size, axes, look (see the vertex shaders for what each lane holds). */
export interface InstanceData {
  center: Float32Array;
  size: Float32Array;
  axes: Float32Array;
  look: Float32Array;
  count: number;
}

export interface LatticeData {
  slabs: InstanceData;
  glow: InstanceData;
  /** The bay (m) and the room cell's min corner. */
  pitch: [number, number, number];
  origin: [number, number, number];
  cells: number;
  voids: number;
}

type Vec3 = [number, number, number];
interface Inst {
  min: Vec3;
  max: Vec3;
  axes: [number, number, number, number];
  look: [number, number, number, number];
}

function pack(list: Inst[], centre: Vec3): InstanceData {
  const d = (b: Inst) =>
    Math.hypot(
      (b.min[0] + b.max[0]) / 2 - centre[0],
      (b.min[1] + b.max[1]) / 2 - centre[1],
      (b.min[2] + b.max[2]) / 2 - centre[2],
    );
  // near first: the depth test rejects what the near ones hide
  const sorted = list.map((b) => ({ b, d: d(b) })).sort((p, q) => p.d - q.d);
  const n = sorted.length;
  const out: InstanceData = {
    center: new Float32Array(n * 3),
    size: new Float32Array(n * 3),
    axes: new Float32Array(n * 4),
    look: new Float32Array(n * 4),
    count: n,
  };
  sorted.forEach(({ b }, i) => {
    for (let k = 0; k < 3; k++) {
      out.center[i * 3 + k] = (b.min[k] + b.max[k]) / 2;
      out.size[i * 3 + k] = b.max[k] - b.min[k];
    }
    out.axes.set(b.axes, i * 4);
    out.look.set(b.look, i * 4);
  });
  return out;
}

/** The box a slab sweeps over its whole slide. */
export function sweptBox(center: ArrayLike<number>, size: ArrayLike<number>, axes: ArrayLike<number>, i: number): Aabb {
  const box: Aabb = { min: [0, 0, 0], max: [0, 0, 0] };
  const s = Math.round(axes[i * 4]!);
  const amp = Math.abs(axes[i * 4 + 2]!);
  for (let k = 0; k < 3; k++) {
    const reach = size[i * 3 + k]! / 2 + (k === s ? amp : 0);
    box.min[k] = center[i * 3 + k]! - reach;
    box.max[k] = center[i * 3 + k]! + reach;
  }
  return box;
}

type BuildConfig = Pick<
  LatticeConfig,
  "seed" | "cell" | "reach" | "density" | "shafts" | "ribs" | "shelves" | "litBays" | "moving" | "haze" | "ghosts"
>;

export function buildLattice(shell: RoomShell, cfg: BuildConfig): LatticeData {
  const r = rng(cfg.seed * 7919 + 17);
  const m = Math.max(0.3, cfg.cell.margin);
  const pitch: Vec3 = [
    shell.x1 - shell.x0 + 2 * m,
    Math.max(cfg.cell.height, shell.top - shell.y0 + 0.1),
    shell.z1 - shell.z0 + 2 * m,
  ];
  const origin: Vec3 = [shell.x0 - m, shell.top - pitch[1], shell.z0 - m];
  const k = Math.max(0.3, cfg.density);
  const RX = Math.max(3, Math.round(cfg.reach.side * k));
  const RD = Math.max(1, Math.round(cfg.reach.down * k));
  const RU = Math.max(3, Math.round(cfg.reach.up * k));
  const lo: Vec3 = [-RX, -RD, -RX];
  const hi: Vec3 = [RX, RU, RX];
  const n: Vec3 = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
  const grid = new Uint8Array(n[0] * n[1] * n[2]);
  const inGrid = (c: Vec3) =>
    c[0] >= lo[0] && c[0] <= hi[0] && c[1] >= lo[1] && c[1] <= hi[1] && c[2] >= lo[2] && c[2] <= hi[2];
  const at = (c: Vec3) => ((c[0] - lo[0]) * n[1] + (c[1] - lo[1])) * n[2] + (c[2] - lo[2]);
  const isVoid = (c: Vec3) => inGrid(c) && grid[at(c)]! > 0;
  const carve = (c: Vec3) => {
    if (inGrid(c) && grid[at(c)] === 0) grid[at(c)] = 1;
  };
  const line = (ax: number, c: Vec3, from: number, to: number) => {
    for (let t = from; t <= to; t++) {
      const p: Vec3 = [...c];
      p[ax] = t;
      carve(p);
    }
  };
  const ROOM = 2;
  grid[at([0, 0, 0])] = ROOM;
  // the shaft rising from the room, and the way out of the window
  line(1, [0, 0, 0], 1, hi[1]);
  line(2, [0, 0, 0], 1, 2);
  // from the second bay up it widens to one side and steps back again higher up: the view
  // straight up is not a square tube on its centre line
  line(1, [1, 0, 0], 2, hi[1]);
  line(1, [1, 0, -1], 5, hi[1]);
  // corridors crossing the room's shaft: what the views up at 45 degrees look down
  line(0, [0, 1, 0], lo[0], hi[0]);
  line(2, [0, 2, 0], lo[2], hi[2]);
  line(0, [0, 4, 0], 0, hi[0]);
  line(2, [0, 6, 0], lo[2], 0);
  const cells = n[0] * n[1] * n[2];
  // long shafts along x, y and z
  const lines = Math.round((Math.max(0, cfg.shafts) * cells) / 120);
  for (let i = 0; i < lines; i++) {
    const ra = r();
    const ax = ra < 0.36 ? 1 : ra < 0.68 ? 0 : 2;
    const c: Vec3 = [lo[0] + Math.floor(r() * n[0]), lo[1] + Math.floor(r() * n[1]), lo[2] + Math.floor(r() * n[2])];
    const len = 4 + Math.floor(Math.pow(r(), 0.8) * (n[ax] - 4));
    const from = c[ax] - Math.floor(r() * len);
    line(ax, c, from, from + len - 1);
  }
  // halls: open voids to look down into
  const halls = Math.round((Math.max(0, cfg.shafts) * cells) / 900);
  for (let i = 0; i < halls; i++) {
    const c: Vec3 = [lo[0] + Math.floor(r() * n[0]), lo[1] + Math.floor(r() * n[1]), lo[2] + Math.floor(r() * n[2])];
    const s: Vec3 = [2 + Math.floor(r() * 2), 1 + Math.floor(r() * 3), 2 + Math.floor(r() * 2)];
    for (let a = 0; a < s[0]; a++)
      for (let b = 0; b < s[1]; b++) for (let d = 0; d < s[2]; d++) carve([c[0] + a, c[1] + b, c[2] + d]);
  }

  const forbidden = keepOut(shell);
  const centre: Vec3 = [(shell.x0 + shell.x1) / 2, shell.top * 0.75, (shell.z0 + shell.z1) / 2];
  const cellMin = (c: Vec3, a: number) => origin[a] + c[a] * pitch[a];
  const runOf = (c: Vec3, ax: number) => {
    let len = 1;
    for (const dir of [-1, 1]) {
      const p: Vec3 = [...c];
      for (;;) {
        p[ax] += dir;
        if (!isVoid(p)) break;
        len++;
      }
    }
    return len;
  };
  const slabs: Inst[] = [];
  const glow: Inst[] = [];
  // a slab that would touch the room or the way out gives up its protrusion, then its slide, then itself
  const place = (b: Inst, normalAx: number, side: number, depth: number) => {
    for (let tries = 0; tries < 4; tries++) {
      const d = tries < 3 ? depth * [1, 0.5, 0.2][tries]! : 0;
      if (tries === 3) b.axes[2] = 0;
      const box: Aabb = { min: [...b.min], max: [...b.max] };
      const face = side > 0 ? b.max[normalAx] - BACK : b.min[normalAx] + BACK;
      if (side > 0) box.min[normalAx] = face - d;
      else box.max[normalAx] = face + d;
      const sa = b.axes[0];
      const amp = Math.abs(b.axes[2]);
      const swept: Aabb = { min: [...box.min], max: [...box.max] };
      swept.min[sa] -= amp;
      swept.max[sa] += amp;
      if (!forbidden.some((f) => hits(swept, f))) {
        slabs.push({ ...b, min: box.min, max: box.max });
        return;
      }
    }
  };

  let voids = 0;
  for (let i = lo[0]; i <= hi[0]; i++)
    for (let j = lo[1]; j <= hi[1]; j++)
      for (let l = lo[2]; l <= hi[2]; l++) {
        const c: Vec3 = [i, j, l];
        if (!isVoid(c)) continue;
        voids++;
        const room = grid[at(c)] === ROOM;
        // a tone per bay; now and then a bay lit as if from within
        const tone = r() < cfg.litBays ? 1.6 + 0.6 * r() : 0.65 + 0.5 * r();
        const bayPhase = r();
        const moving = r() < cfg.moving;
        const runs = [runOf(c, 0), runOf(c, 1), runOf(c, 2)];
        // walls
        for (let ax = 0; ax < 3; ax++)
          for (const side of [-1, 1]) {
            const nb: Vec3 = [...c];
            nb[ax] += side;
            if (isVoid(nb)) continue;
            if (room && ax === 1 && side < 0) continue; // under the floor
            const [a, b] = [0, 1, 2].filter((q) => q !== ax) as [number, number];
            const q = runs[a]! >= runs[b]! ? a : b;
            const shaft = runs[q]! >= 2 ? q : 3;
            const other = q === a ? b : a;
            const S = shaft < 3 ? (r() < 0.72 ? q : other) : (i + j + l + ax) % 2 ? a : b;
            const T = S === a ? b : a;
            const plane = cellMin(c, ax) + (side > 0 ? pitch[ax] : 0);
            const strips = r() < 0.5 ? 1 : 2 + Math.floor(r() * 2);
            const weights = Array.from({ length: strips }, () => 0.5 + r());
            const wsum = weights.reduce((x, y) => x + y, 0);
            let t0 = cellMin(c, T);
            for (let s = 0; s < strips; s++) {
              const t1 = s === strips - 1 ? cellMin(c, T) + pitch[T] : t0 + (pitch[T] * weights[s]!) / wsum;
              const depth =
                strips === 1 ? [0, 0.08, 0.18][Math.floor(r() * 3)]! : [0, 0.12, 0.26, 0.42][Math.floor(r() * 4)]!;
              const amp = moving && strips > 1 ? (s % 2 ? 1 : -1) * (0.25 + 0.35 * r()) : 0;
              const min: Vec3 = [0, 0, 0];
              const max: Vec3 = [0, 0, 0];
              min[S] = cellMin(c, S);
              max[S] = min[S] + pitch[S];
              min[T] = t0;
              max[T] = t1;
              // where the next wall round the void is solid, run on into it: the ends are buried
              // there instead of meeting it face to face (no z-fighting in the corners)
              for (const e of [S, T])
                for (const dir of [-1, 1]) {
                  if (e === T && (dir < 0 ? s > 0 : s < strips - 1)) continue;
                  const nb2: Vec3 = [...c];
                  nb2[e] += dir;
                  if (isVoid(nb2)) continue;
                  if (dir < 0) min[e] -= BACK * 0.9;
                  else max[e] += BACK * 0.9;
                }
              // the slab stands in the solid cell; place() sets how far it steps out into the void
              if (side > 0) {
                min[ax] = plane;
                max[ax] = plane + BACK;
              } else {
                min[ax] = plane - BACK;
                max[ax] = plane;
              }
              const shaftPhase = shaft < 3 ? ihash(cfg.seed, shaft, ...c.filter((_, z) => z !== shaft)) : 0;
              place(
                { min, max, axes: [S, shaft, amp, bayPhase], look: [r(), tone, 0.8 + 0.45 * r(), shaftPhase] },
                ax,
                side,
                depth,
              );
              t0 = t1;
            }
          }
        // ribs: a frame round the void at its boundary with the next bay along a shaft
        for (let ax = 0; ax < 3; ax++) {
          const nb: Vec3 = [...c];
          nb[ax] += 1;
          // (none round the room itself: its walls are its frame)
          if (!isVoid(nb) || room || r() > cfg.ribs) continue;
          const boundary = cellMin(nb, ax);
          const w = 0.28 + 0.3 * r();
          const depth = 0.3 + 0.3 * r();
          const shaftPhase = ihash(cfg.seed, ax, ...c.filter((_, z) => z !== ax));
          const seed = r();
          for (const b of [0, 1, 2].filter((z) => z !== ax))
            for (const side of [-1, 1]) {
              const o = 3 - ax - b;
              // the two pairs differ a little in width: where they cross in the corners, one wins
              const wb = b === Math.min(...[0, 1, 2].filter((z) => z !== ax)) ? w : w * 0.92;
              const wall = cellMin(c, b) + (side > 0 ? pitch[b] : 0);
              const min: Vec3 = [0, 0, 0];
              const max: Vec3 = [0, 0, 0];
              min[ax] = boundary - wb / 2;
              max[ax] = boundary + wb / 2;
              min[o] = cellMin(c, o);
              max[o] = min[o] + pitch[o];
              if (side > 0) {
                min[b] = wall;
                max[b] = wall + BACK;
              } else {
                min[b] = wall - BACK;
                max[b] = wall;
              }
              const before = slabs.length;
              place(
                { min, max, axes: [o, ax, 0, bayPhase], look: [seed, tone * 1.05, 1.1, shaftPhase] },
                b,
                side,
                depth,
              );
              const placed = slabs[before];
              // a ghost of the rib, offset along the shaft: the doubled edges where layers overlap
              if (placed && r() < cfg.ghosts && Math.hypot(wall - centre[b], boundary - centre[ax]) < 32) {
                const off = (r() < 0.5 ? -1 : 1) * (wb / 2 + 0.12 + 0.4 * r());
                const gm: Vec3 = [...placed.min];
                const gM: Vec3 = [...placed.max];
                gm[ax] = gM[ax] = boundary + off;
                // only the part standing out into the void, and a little beyond
                const inner = side > 0 ? placed.min[b] : placed.max[b];
                gm[b] = Math.min(inner, wall) - (side > 0 ? 0.1 : 0);
                gM[b] = Math.max(inner, wall) + (side > 0 ? 0 : 0.1);
                const gbox: Aabb = { min: [...gm], max: [...gM] };
                gbox.min[o] -= 0.35;
                gbox.max[o] += 0.35;
                if (!forbidden.some((f) => hits(gbox, f)))
                  glow.push({
                    min: gm,
                    max: gM,
                    axes: [ax, o, 0.15 + 0.2 * r(), r()],
                    look: [r(), 0.16 + 0.14 * r(), 0, r()],
                  });
              }
              // a few lit edges along the ribs near the room
              if (placed && r() < 0.06 && Math.hypot(wall - centre[b], boundary - centre[ax]) < 26) {
                const edge = side > 0 ? placed.min[b] : placed.max[b];
                const gm: Vec3 = [...placed.min];
                const gM: Vec3 = [...placed.max];
                gm[ax] = gM[ax] = placed.min[ax] - 0.004;
                gm[b] = edge - 0.0125;
                gM[b] = edge + 0.0125;
                glow.push({ min: gm, max: gM, axes: [ax, o, 0, 0], look: [r(), 1.6 + 1.6 * r(), 1, r()] });
              }
            }
        }
        // shelves: blocks stacked out from one wall, stepping into the void (above the room's level,
        // and not in the bay right over it)
        const shaftAx = runs.indexOf(Math.max(...runs));
        const central = i === 0 && l === 0;
        // the room's own shaft steps more often: the view straight up is never a bare tube
        if (
          j >= 1 &&
          (!central || j >= 2) &&
          runs[shaftAx]! >= 2 &&
          r() < (central ? Math.max(cfg.shelves, 0.7) : cfg.shelves)
        ) {
          const q = shaftAx;
          const walls2 = [0, 1, 2].filter((z) => z !== q);
          const b = walls2[Math.floor(r() * 2)]!;
          const o = 3 - q - b;
          const side = r() < 0.5 ? -1 : 1;
          const nbw: Vec3 = [...c];
          nbw[b] += side;
          if (!isVoid(nbw)) {
            const wall = cellMin(c, b) + (side > 0 ? pitch[b] : 0);
            const S = r() < 0.6 ? o : q;
            let at = cellMin(c, q) + r() * pitch[q] * 0.4;
            const end = cellMin(c, q) + pitch[q];
            const shelfSeed = r();
            for (let k2 = 0; k2 < 3 && at < end - 0.3; k2++) {
              const h = Math.min(end - at, 0.3 + 0.6 * r());
              const depth = pitch[b] * (0.18 + 0.24 * r());
              const min: Vec3 = [0, 0, 0];
              const max: Vec3 = [0, 0, 0];
              min[q] = at;
              max[q] = at + h;
              min[o] = cellMin(c, o);
              max[o] = min[o] + pitch[o];
              for (const dir of [-1, 1]) {
                const nb2: Vec3 = [...c];
                nb2[o] += dir;
                if (isVoid(nb2)) continue;
                if (dir < 0) min[o] -= BACK * 0.9;
                else max[o] += BACK * 0.9;
              }
              if (side > 0) {
                min[b] = wall;
                max[b] = wall + BACK;
              } else {
                min[b] = wall - BACK;
                max[b] = wall;
              }
              const amp = moving && S === o ? (k2 % 2 ? 1 : -1) * (0.3 + 0.3 * r()) : 0;
              place(
                {
                  min,
                  max,
                  axes: [S, q, amp, bayPhase],
                  look: [
                    shelfSeed + k2 * 0.137,
                    tone,
                    0.9 + 0.3 * r(),
                    ihash(cfg.seed, q, ...c.filter((_, z) => z !== q)),
                  ],
                },
                b,
                side,
                depth,
              );
              at += h + 0.25 + 0.5 * r();
            }
          }
        }
        // sheets hanging in long shafts: the ghosting where layers overlap
        const longest = runs.indexOf(Math.max(...runs));
        if (!room && (i !== 0 || l !== 0) && runs[longest]! >= 4 && r() < 0.1 * cfg.haze) {
          const q = longest;
          const [a, b] = [0, 1, 2].filter((z) => z !== q) as [number, number];
          const nAx = r() < 0.5 ? a : b;
          const o = nAx === a ? b : a;
          const side = r() < 0.5 ? -1 : 1;
          const at0 = cellMin(c, nAx) + (side > 0 ? pitch[nAx] - 0.8 - 0.9 * r() : 0.8 + 0.9 * r());
          const span = pitch[q] * (1 + Math.floor(r() * 2));
          const min: Vec3 = [0, 0, 0];
          const max: Vec3 = [0, 0, 0];
          min[nAx] = max[nAx] = at0;
          min[q] = cellMin(c, q) + pitch[q] / 2 - span / 2;
          max[q] = min[q] + span;
          min[o] = cellMin(c, o) + 0.4;
          max[o] = cellMin(c, o) + pitch[o] - 0.4;
          const box: Aabb = { min: [...min], max: [...max] };
          box.min[q] -= 1.2;
          box.max[q] += 1.2;
          if (!forbidden.some((f) => hits(box, f)))
            glow.push({ min, max, axes: [nAx, q, 0.6 + 0.6 * r(), r()], look: [r(), 0.08 + 0.08 * r(), 0, r()] });
        }
      }
  return { slabs: pack(slabs, centre), glow: pack(glow, centre), pitch, origin, cells, voids };
}

// ---------------------------------------------------------------------------------------------
// The shell: ceiling away, walls dissolving

/** Names in the asset contract (room-src): the ceiling, its lamp, the merged wall mesh. */
const CEILING_NODES = new Set(["ceiling", "near_lamp"]);
const WALLS_NODE = "walls";
const SHELL_TAG = "roomShell";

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
      own.userData[SHELL_TAG] = "walls";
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
  return { walls, removedCeiling: drop.some((o) => o.name === "ceiling") };
}

export function shellFrom(info: ShellInfo): RoomShell {
  const b = info.walls;
  if (!b || b.isEmpty()) return DEFAULT_SHELL;
  // the walls' inner faces sit a few cm inside the box (wall thickness); the outer box is enough
  return { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, y0: Math.max(b.min.y, 0), top: b.max.y };
}

const DISSOLVE_VS = "varying vec3 vDisW;\nvarying vec3 vDisN;\n";
const DISSOLVE_FS_PARS = /* glsl */ `
varying vec3 vDisW;
varying vec3 vDisN;
uniform vec4 uDisBox;
uniform vec4 uDisOpen;
uniform vec2 uDisBand;
uniform vec3 uDisDusk;
`;
const DISSOLVE_FS_MAIN = /* glsl */ `
float disK = 0.0;
{
	// which wall: by the face's own direction (corners and wall tops by the nearest side)
	vec3 an = abs( vDisN );
	vec2 mid = vec2( uDisBox.x + uDisBox.y, uDisBox.z + uDisBox.w ) * 0.5;
	vec2 rel = ( vDisW.xz - mid ) / max( vec2( uDisBox.y - uDisBox.x, uDisBox.w - uDisBox.z ), vec2( 0.01 ) );
	bool sideX = an.x > an.z + 0.01 || ( an.y > max( an.x, an.z ) && abs( rel.x ) > abs( rel.y ) );
	float open = sideX ? ( rel.x < 0.0 ? uDisOpen.z : uDisOpen.w ) : ( rel.y < 0.0 ? uDisOpen.y : uDisOpen.x );
	// a soft falloff over the band: the room's light gives out toward the top of the walls, and
	// they end in the same dusk the lattice rises out of (no cut, no pattern: one smooth ramp)
	float t = clamp( ( vDisW.y - uDisBand.x ) / max( uDisBand.y - uDisBand.x, 0.05 ), 0.0, 1.0 );
	disK = open * t * t * ( 3.0 - 2.0 * t ) * mix( 0.85, 1.0, t );
}
`;

/**
 * After prepareRoom: the wall material (found by its tag) gets the falloff. World space, so it is
 * continuous round corners and across merged parts. Opaque: nothing is cut or discarded.
 */
export function dissolveWalls(root: Object3D, shell: RoomShell, uniforms: DissolveUniforms): Material[] {
  const found = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
      if (m.userData?.[SHELL_TAG] === "walls") found.add(m);
  });
  uniforms.uDisBox.value.set(shell.x0, shell.x1, shell.z0, shell.z1);
  for (const m of found) {
    addShaderPatch(m, {
      key: "dissolve",
      apply(shader) {
        Object.assign(shader.uniforms, uniforms);
        let vs = injectAfter(shader.vertexShader, "#include <common>", DISSOLVE_VS, "dissolve");
        vs = injectAfter(
          vs,
          "#include <project_vertex>",
          "vDisW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvDisN = normalize( mat3( modelMatrix ) * objectNormal );",
          "dissolve",
        );
        shader.vertexShader = vs;
        let fs = injectAfter(shader.fragmentShader, "#include <common>", DISSOLVE_FS_PARS, "dissolve");
        fs = injectAfter(fs, "#include <clipping_planes_fragment>", DISSOLVE_FS_MAIN, "dissolve");
        fs = injectBefore(
          fs,
          "#include <opaque_fragment>",
          "outgoingLight = mix( outgoingLight, uDisDusk, disK );",
          "dissolve",
        );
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
  /** The dusk at the top of the walls (linear HDR): the colour the lattice rises out of. */
  uDisDusk: { value: Vector3 };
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
    key: "skyclip",
    apply(shader) {
      shader.uniforms.uWin = uWin;
      shader.uniforms.uWinZ = uWinZ;
      let vs = injectAfter(shader.vertexShader, "#include <common>", "varying vec3 vSkyW;", "skyclip");
      vs = injectAfter(
        vs,
        "#include <project_vertex>",
        "vSkyW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;",
        "skyclip",
      );
      shader.vertexShader = vs;
      let fs = injectAfter(
        shader.fragmentShader,
        "#include <common>",
        "varying vec3 vSkyW;\nuniform vec4 uWin;\nuniform float uWinZ;",
        "skyclip",
      );
      fs = injectAfter(
        fs,
        "#include <clipping_planes_fragment>",
        `if ( cameraPosition.z < uWinZ && vSkyW.z > uWinZ ) {
	vec3 sd = vSkyW - cameraPosition;
	vec2 sh = cameraPosition.xy + sd.xy * ( ( uWinZ - cameraPosition.z ) / sd.z );
	if ( sh.x < uWin.x || sh.x > uWin.y || sh.y < uWin.z || sh.y > uWin.w ) discard;
}`,
        "skyclip",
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
  rise: { start: number; length: number };
  dusk: string;
  stripeContrast: number;
  cell: { margin: number; height: number };
  reach: { side: number; down: number; up: number };
  density: number;
  shafts: number;
  ribs: number;
  shelves: number;
  litBays: number;
  stripes: number;
  palette: readonly string[];
  paletteShare: readonly number[];
  contrast: number;
  hazeGlow: number;
  moving: number;
  haze: number;
  ghosts: number;
  speed: number;
  homeFps: number;
  brightness: number;
  fog: number;
  seed: number;
}

const copyConfig = (c: LatticeConfig): LatticeConfig => ({
  ...c,
  walls: { ...c.walls },
  rise: { ...c.rise },
  cell: { ...c.cell },
  reach: { ...c.reach },
  palette: [...c.palette],
  paletteShare: [...c.paletteShare],
});

/** `?lattice=0` turns it off (comparison flag); `?lattice=<seed>` picks another layout. */
export function latticeConfigFromUrl(search: string, base: LatticeConfig = LATTICE): LatticeConfig {
  const v = new URLSearchParams(search).get("lattice");
  const c = copyConfig(base);
  if (v === null) return c;
  if (v === "0" || v === "off") return { ...c, enabled: false, ceilingOpen: false };
  const n = Number(v);
  return { ...c, seed: Number.isFinite(n) && n > 0 ? n : base.seed };
}

/** Lit bands' strength (HDR): with the room's spill they reach the bloom threshold, far ones do not. */
const HOT_K = 9;
/** Light: everywhere, and the extra spill near the room. */
const LIGHT = { base: 0.5, near: 0.34 };

function latticeUniforms(
  cfg: LatticeConfig,
  s: RoomShell,
  pal: Vector3[],
  mean: Vector3,
  grid: { origin: number[]; pitch: number[] },
) {
  return {
    uTime: { value: 0 },
    uPx: { value: 0.001 },
    uBright: { value: cfg.brightness },
    uWarm: { value: 1 },
    uFogK: { value: 1 / Math.max(4, cfg.fog) },
    uFar: { value: 58 },
    uPulse: { value: 1 },
    uFine: { value: 1 },
    uDens: { value: cfg.stripes },
    uLight: { value: new Vector2(LIGHT.base, LIGHT.near) },
    uPal: { value: pal },
    uPalMean: { value: mean },
    uHotK: { value: HOT_K },
    uStripeK: { value: Math.max(0, Math.min(1, cfg.stripeContrast)) },
    uRise: { value: new Vector2(s.top + cfg.rise.start, cfg.rise.length) },
    uRoomBox: { value: new Vector4(s.x0, s.x1, s.z0, s.z1) },
    uDusk: { value: new Vector3() },
    uRoomC: { value: new Vector3((s.x0 + s.x1) / 2, s.top * 0.75, (s.z0 + s.z1) / 2) },
    uOrigin: { value: new Vector3(...grid.origin) },
    uPitch: { value: new Vector3(...grid.pitch) },
    uField: {
      value: new Vector3(
        ((cfg.seed * 0.618) % 1) * 50,
        Math.max(0, Math.min(1, cfg.contrast)),
        Math.max(0, cfg.hazeGlow),
      ),
    },
    uWin: { value: new Vector4(0, 0, 0, 0) },
    uWinZ: { value: 0 },
    uSkyMin: { value: new Vector3(1, 1, 1) },
    uSkyMax: { value: new Vector3(-1, -1, -1) },
  };
}

export class Lattice {
  readonly config: LatticeConfig;
  readonly dissolve: DissolveUniforms;
  private readonly slabs: Mesh;
  private readonly glow: Mesh;
  private readonly uniforms: ReturnType<typeof latticeUniforms>;
  private readonly glowKeep = { value: 1 };
  private readonly duskBase = new Vector3();
  private time = 0;
  private level: LatticeLevel = 2;
  private readonly reducedMotion: boolean;
  // visibility: an occlusion query around the slabs' draw
  private gl2: WebGL2RenderingContext | null = null;
  private query: WebGLQuery | null = null;
  private queryOpen = false;
  private queryPending = false;
  private seen = true;

  constructor(opts: { scene: Scene; shell: RoomShell; reducedMotion: boolean; config?: LatticeConfig }) {
    this.config = opts.config ?? copyConfig(LATTICE);
    this.reducedMotion = opts.reducedMotion;
    const cfg = this.config;
    const s = opts.shell;

    // the palette, linear, and its mean as the broad bands average it
    const pal = cfg.palette.slice(0, 6).map((h) => {
      const c = new Color(h);
      return new Vector3(c.r, c.g, c.b);
    });
    while (pal.length < 6) pal.push(pal[pal.length - 1]?.clone() ?? new Vector3(0.5, 0.45, 0.35));
    const share = [...cfg.paletteShare.slice(0, 6)];
    while (share.length < 6) share.push(0);
    const total = share.reduce((a, b) => a + b, 0) || 1;
    const mean = new Vector3();
    // the broad bands' mean tone: 0.12 x 0.07 + 0.1 x 1.7 + 0.78 x (0.3 + 0.8 x 0.51)
    pal.forEach((p, i) => mean.addScaledVector(p, ((share[i] ?? 0) / total) * 0.73));

    const w = cfg.walls;
    this.dissolve = {
      uDisBox: { value: new Vector4(s.x0, s.x1, s.z0, s.z1) },
      // x: window wall (z1), y: door wall (z0), z: left (x0), w: right (x1)
      uDisOpen: { value: new Vector4(w.window, w.door, w.left, w.right) },
      uDisBand: { value: new Vector2(cfg.dissolveStart, s.top) },
      uDisDusk: { value: new Vector3() },
    };
    const dusk = new Color(cfg.dusk);
    this.duskBase.set(dusk.r, dusk.g, dusk.b);

    const data = buildLattice(s, cfg);
    this.uniforms = latticeUniforms(cfg, s, pal, mean, data);
    // one colour for both: the walls end in exactly the dark the lattice rises out of
    this.uniforms.uDusk.value = this.dissolve.uDisDusk.value;
    const mk = (geo: BoxGeometry | PlaneGeometry, d: InstanceData) => {
      const g = new InstancedBufferGeometry();
      g.index = geo.index;
      g.setAttribute("position", geo.getAttribute("position"));
      if (geo.getAttribute("normal")) g.setAttribute("normal", geo.getAttribute("normal"));
      g.setAttribute("aCenter", new InstancedBufferAttribute(d.center, 3));
      g.setAttribute("aSize", new InstancedBufferAttribute(d.size, 3));
      g.setAttribute("aAxes", new InstancedBufferAttribute(d.axes, 4));
      g.setAttribute("aLook", new InstancedBufferAttribute(d.look, 4));
      g.instanceCount = d.count;
      return g;
    };

    const sm = new ShaderMaterial({
      name: "lattice_slabs",
      glslVersion: GLSL3,
      vertexShader: SLAB_VS,
      fragmentShader: slabFs(share),
      uniforms: this.uniforms,
    });
    this.slabs = new Mesh(mk(new BoxGeometry(1, 1, 1), data.slabs), sm);
    this.slabs.name = "lattice:slabs";
    this.slabs.frustumCulled = false;
    // after the room's opaque meshes: the walls hide most of it before it is shaded
    this.slabs.renderOrder = 10;
    this.slabs.matrixAutoUpdate = false;
    this.slabs.onBeforeRender = (renderer) => this.beginQuery(renderer);
    this.slabs.onAfterRender = () => this.endQuery();

    const gm = new ShaderMaterial({
      name: "lattice_glow",
      glslVersion: GLSL3,
      vertexShader: GLOW_VS,
      fragmentShader: glowFs(share),
      uniforms: { ...this.uniforms, uKeep: this.glowKeep },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.glow = new Mesh(mk(new PlaneGeometry(1, 1), data.glow), gm);
    this.glow.name = "lattice:glow";
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 11;
    this.glow.matrixAutoUpdate = false;

    if (cfg.enabled) {
      opts.scene.add(this.slabs);
      opts.scene.add(this.glow);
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
    return this.config.enabled ? (this.glow.visible ? 2 : 1) : 0;
  }

  get instances(): { slabs: number; glow: number } {
    const g = (this.glow.geometry as InstancedBufferGeometry).instanceCount;
    return { slabs: (this.slabs.geometry as InstancedBufferGeometry).instanceCount, glow: this.glow.visible ? g : 0 };
  }

  setLevel(level: LatticeLevel): void {
    if (level === this.level) return;
    this.level = level;
    this.applyLevel();
  }

  private applyLevel(): void {
    const l = LEVELS[this.level];
    this.uniforms.uFar.value = l.far;
    this.uniforms.uPulse.value = l.pulses;
    this.uniforms.uFine.value = l.fine;
    this.glowKeep.value = l.haze * Math.min(1, this.config.haze);
    this.glow.visible = l.haze > 0 && this.config.haze > 0;
  }

  /**
   * Per frame. `lampOn` 0..1 (the lamp's light-map mix): the warm spill from the room follows it.
   * `heightPx` is the drawing buffer's height in device pixels.
   */
  update(dt: number, camera: PerspectiveCamera, heightPx: number, lampOn: number): void {
    if (!this.reducedMotion) this.time += dt * this.config.speed;
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, heightPx);
    u.uWarm.value = 0.3 + 0.7 * lampOn;
    // the dusk at the wall tops follows the lamp: dimmer with it off
    this.dissolve.uDisDusk.value.copy(this.duskBase).multiplyScalar(0.45 + 0.55 * lampOn);
    this.pollQuery();
  }

  private beginQuery(renderer: WebGLRenderer): void {
    if (this.queryPending || this.queryOpen) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.createQuery !== "function") return;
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
    this.slabs.removeFromParent();
    this.glow.removeFromParent();
    this.slabs.geometry.dispose();
    this.glow.geometry.dispose();
    (this.slabs.material as Material).dispose();
    (this.glow.material as Material).dispose();
    if (this.query && this.gl2 && !this.gl2.isContextLost()) this.gl2.deleteQuery(this.query);
    this.query = null;
  }
}
