import { DataTexture, Matrix3, RGBAFormat, Vector2, Vector3, Vector4 } from "three";
import { OutputShader } from "three/addons/shaders/OutputShader.js";

/**
 * Grade and grain (direction 2): the last step of the picture, folded into the output pass that
 * already tone-maps and encodes, so it adds no pass and no render target. Only the canvas is
 * affected; the chrome is DOM and stays sharp.
 *
 * ===== TUNE HERE =====
 * Every strength is one number. 0 switches that part off. `?grade=0` in the URL switches the whole
 * grade off to compare (the plain tone-mapped picture with the old one-code dither).
 */
export const GRADE = {
  /**
   * Film grain, in display units (0.02 = +-1 % of full scale): barely there, seen only when looked
   * for in the shadows. Owner feedback 2026-11-18: 0.085 was far too much. Keep under about 0.03.
   */
  grain: 0.018,
  /** Grain size in DEVICE pixels (1 = one value per rendered pixel, the finest; 2 = coarse). */
  grainSize: 1,
  /** New grain pattern this many times a second (film runs 24; lower reads as older stock). */
  grainFps: 14,
  /** How much less grain the highlights carry (0 = even, 1 = none in pure white). */
  grainHighlightFalloff: 1,
  /** Corner darkening: 0.3 = corners lose about 30 %. */
  vignette: 0.16,
  /** Where the vignette starts, as a fraction of the half diagonal. */
  vignetteStart: 0.5,
  /** Warm highlights (adds amber to bright areas). */
  warmHighlights: 0.045,
  /**
   * Cool shadows (reference review V7): the shadows and the window side lean blue-teal, like
   * moonlight, so the lamp's warm pool reads warm against something instead of the whole frame
   * being one amber band. Was green-brown (0.028) before 2026-12-09.
   */
  shadowTint: 0.05,
  /** Shadow tint colour (display-referred offset direction; blue-teal, red pulled down). */
  shadowColor: [-0.5, 0.06, 0.9] as readonly [number, number, number],
  /** Overall warmth: red up, blue down, as a white-balance shift (was 0.035). */
  warmth: 0.022,
  /** Lifted blacks: the darkest value on screen (0.03 = code 8 of 255), tinted cool slate. */
  blackLift: 0.014,
  /** Tint of the lifted blacks (was warm brown 1, 0.82, 0.62). */
  blackColor: [0.78, 0.86, 1.0] as readonly [number, number, number],
  /** Crushed blacks: how hard the toe pulls shadow detail together before the lift (0..1). */
  blackCrush: 0.16,
  /** Slight desaturation, like faded print (0..1). */
  fade: 0.04,
  /**
   * Halation: how red-orange the wide part of the lamp's bloom is (0 = the plain white bloom,
   * 1 = fully warm). It tints the bloom pass that is already there; no extra samples. The window
   * does not bleed: the sky is under the bloom threshold (renderer.ts DEFAULT_BLOOM).
   */
  halation: 0.6,
  /** Colour fringe at the frame edges, in CSS pixels at the corners. */
  fringe: 0.6,
  /** Softness at the frame edges (0..1): how much of the fringe taps' blur is mixed in. */
  edgeSoftness: 0.22,
  /** The red event: how far the whole picture is pulled to red on top of the red light maps (0..1). */
  redPull: 0.7,
} as const;

/**
 * The window hand-off: over the last of the camera's move the picture is eased from the room's
 * grade to the plain photo the portfolio's hero shows. Vignette, grain and fringe fade out, and a
 * small colour polynomial (display-referred, after AgX and the grade) brings the dome's colour to
 * the JPEG's. Fitted by regression of the settled dome frame on the hero photo (tools: the capture
 * in the commit notes), because AgX and the film grade are not invertible per pixel.
 */
export const SKY_MATCH = {
  /** Rows: output r, g, b from input r, g, b. */
  linear: [
    [0.5771, -0.3629, 0.078],
    [0.093, 0.1423, -0.0727],
    [0.0903, 0.1662, -0.3032],
  ] as ReadonlyArray<readonly [number, number, number]>,
  /** Rows: output from the squares of input r, g, b (the contrast AgX takes out of the highlights). */
  square: [
    [0.4169, 1.1612, -0.8507],
    [-0.2468, 1.3554, -0.0125],
    [-0.3246, 0.0176, 1.8104],
  ] as ReadonlyArray<readonly [number, number, number]>,
  offset: [0.0793, 0.1091, 0.171] as readonly [number, number, number],
};

/** On the Smooth tier and on Auto below pixel ratio 1: grain scaled by this. */
export const GRADE_LOW = { grain: 0.5 } as const;

/** Bloom tint per mip, narrow to wide, at halation 1 (linear RGB). */
export const HALATION_TINTS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 1, 1],
  [1, 0.86, 0.72],
  [1, 0.66, 0.42],
  [1, 0.5, 0.26],
  [1, 0.4, 0.18],
];

const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** One-code dither of the ungraded picture (what the output pass did before the grade). */
const DITHER_GLSL = `
	gl_FragColor.rgb += ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) / 255.0;
`;

const PARS = `
uniform float uGrade;
uniform float uGrainAmt;
uniform float uGradeSeed;
uniform float uGradeRed;
uniform vec2 uGradePx; // one CSS pixel in uv
uniform float uGradeScale; // device pixels per CSS pixel
uniform float uSkyMatch; // 0 = the room's grade, 1 = the hero photo's plain colour
uniform mat3 uSkyLin;
uniform mat3 uSkySq;
uniform vec3 uSkyOff;
// room skins (lib/room/skins): a screen-space grade faded in with the skin; 0 = off (skipped)
uniform float uSkinPost;
uniform vec4 uSkinPostA; // saturation, contrast, vignette, extra grain
uniform vec3 uSkinPostLift;
uniform vec3 uSkinPostGamma;
uniform vec3 uSkinPostGain;
uniform sampler2D uSkinCurve;
float gradeHash( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}
`;

/** Replaces the single scene sample: fringe and soft edges, in linear light. */
const SAMPLE = `
	vec2 gUv = vUv - 0.5;
	float gR = length( gUv ) * 1.41421356;
	float gEdge = smoothstep( 0.45, 1.0, gR );
	if ( uGrade > 0.5 ) {
		vec2 gOff = gUv * gEdge * uGradePx * ${f(GRADE.fringe)} * 2.0 * ( 1.0 - uSkyMatch );
		vec4 gC = texture2D( tDiffuse, vUv );
		vec3 gA = texture2D( tDiffuse, vUv + gOff ).rgb;
		vec3 gB = texture2D( tDiffuse, vUv - gOff ).rgb;
		vec3 gFr = vec3( gB.r, gC.g, gA.b );
		vec3 gSoft = ( gA + gB + gC.rgb ) / 3.0;
		gl_FragColor = vec4( mix( gFr, vec3( gSoft.r * 0.5 + gFr.r * 0.5, gSoft.g, gSoft.b * 0.5 + gFr.b * 0.5 ), gEdge * ${f(GRADE.edgeSoftness)} * ( 1.0 - uSkyMatch ) ), gC.a );
	} else {
		gl_FragColor = texture2D( tDiffuse, vUv );
	}
`;

/** After tone mapping and sRGB encoding (display-referred, 0..1). */
const FINISH = `
	if ( uGrade > 0.5 ) {
		vec3 c = clamp( gl_FragColor.rgb, 0.0, 1.0 );
		float l = dot( c, vec3( 0.299, 0.587, 0.114 ) );
		// the red event: everything not lit by the light maps (sky, screens, glow) follows the room
		if ( uGradeRed > 0.0 ) {
			vec3 red = vec3( l * 1.12 + 0.012, l * 0.11, l * 0.07 );
			c = mix( c, red, uGradeRed * ${f(GRADE.redPull)} );
			l = dot( c, vec3( 0.299, 0.587, 0.114 ) );
		}
		// faded print, overall warmth
		c = mix( c, vec3( l ), ${f(GRADE.fade)} );
		c *= vec3( 1.0 + ${f(GRADE.warmth)}, 1.0, 1.0 - ${f(GRADE.warmth)} * 1.4 );
		// split tone: cool shadows, amber highlights
		float sh = ( 1.0 - smoothstep( 0.0, 0.45, l ) );
		float hi = smoothstep( 0.45, 1.0, l );
		vec3 shadowTint = mix( vec3( ${GRADE.shadowColor.map(f).join(", ")} ), vec3( 1.0, -0.2, -0.4 ), uGradeRed );
		c += shadowTint * ${f(GRADE.shadowTint)} * sh * ( 0.25 + l );
		c += vec3( 1.0, 0.42, -0.75 ) * ${f(GRADE.warmHighlights)} * hi;
		// crushed toe, then lifted blacks
		vec3 toe = c * c * ( 3.0 - 2.0 * c );
		c = mix( c, toe, ${f(GRADE.blackCrush)} * ( 1.0 - smoothstep( 0.0, 0.5, l ) ) );
		vec3 lift = mix( vec3( ${GRADE.blackColor.map(f).join(", ")} ), vec3( 1.0, 0.25, 0.2 ), uGradeRed ) * ${f(GRADE.blackLift)};
		c = lift + c * ( 1.0 - lift );
		// vignette
		float vg = smoothstep( ${f(GRADE.vignetteStart)}, 1.05, gR );
		c *= 1.0 - ${f(GRADE.vignette)} * vg * ( 1.0 + 0.5 * uGradeRed ) * ( 1.0 - uSkyMatch );
		if ( uSkinPost > 0.0 ) {
			vec3 sc = clamp( c, 0.0, 1.0 ) * ( 255.0 / 256.0 ) + 0.5 / 256.0;
			sc = vec3( texture2D( uSkinCurve, vec2( sc.r, 0.5 ) ).r, texture2D( uSkinCurve, vec2( sc.g, 0.5 ) ).g, texture2D( uSkinCurve, vec2( sc.b, 0.5 ) ).b );
			sc = pow( max( sc * uSkinPostGain + uSkinPostLift * ( 1.0 - sc ), 0.0 ), 1.0 / max( uSkinPostGamma, vec3( 0.05 ) ) );
			sc = mix( vec3( dot( sc, vec3( 0.299, 0.587, 0.114 ) ) ), sc, uSkinPostA.x );
			sc = mix( sc, clamp( sc, 0.0, 1.0 ) * clamp( sc, 0.0, 1.0 ) * ( 3.0 - 2.0 * clamp( sc, 0.0, 1.0 ) ), uSkinPostA.y );
			sc *= 1.0 - uSkinPostA.z * vg * ( 1.0 - uSkyMatch );
			c = mix( c, sc, uSkinPost * ( 1.0 - uSkyMatch ) );
		}
		// grain: one value per device pixel, in the shadows and mids only
		vec2 gp = floor( gl_FragCoord.xy / ${f(GRADE.grainSize)} );
		float n = gradeHash( gp + uGradeSeed * 61.0 ) - 0.5;
		float gl = dot( c, vec3( 0.299, 0.587, 0.114 ) );
		float gw = ( 1.0 - ${f(GRADE.grainHighlightFalloff)} * smoothstep( 0.3, 0.95, gl ) ) * ( 0.45 + 0.55 * smoothstep( 0.0, 0.12, gl ) );
		c += n * ( uGrainAmt + uSkinPostA.w * uSkinPost ) * ( 1.0 - uSkyMatch ) * gw * vec3( 1.0, 0.97, 0.9 );
		c = mix( c, clamp( uSkyLin * c + uSkySq * ( c * c ) + uSkyOff, 0.0, 1.0 ), uSkyMatch );
		gl_FragColor.rgb = c;
	}
`;

export interface GradeUniforms {
  uGrade: { value: number };
  uGrainAmt: { value: number };
  uGradeSeed: { value: number };
  uGradeRed: { value: number };
  uGradePx: { value: Vector2 };
  uGradeScale: { value: number };
  uSkyMatch: { value: number };
  uSkyLin: { value: Matrix3 };
  uSkySq: { value: Matrix3 };
  uSkyOff: { value: Vector3 };
  uSkinPost: { value: number };
  uSkinPostA: { value: Vector4 };
  uSkinPostLift: { value: Vector3 };
  uSkinPostGamma: { value: Vector3 };
  uSkinPostGain: { value: Vector3 };
  uSkinCurve: { value: DataTexture };
}

/** The identity tone curve (256 x 1 RGBA) the skins' post grade starts from. */
export function identityCurve(): DataTexture {
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) data.set([i, i, i, 255], i * 4);
  const t = new DataTexture(data, 256, 1, RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export function gradeUniforms(): GradeUniforms {
  return {
    uGrade: { value: 1 },
    uGrainAmt: { value: GRADE.grain },
    uGradeSeed: { value: 0.37 },
    uGradeRed: { value: 0 },
    uGradePx: { value: new Vector2(1 / 1920, 1 / 1080) },
    uGradeScale: { value: 1 },
    uSkyMatch: { value: 0 },
    uSkyLin: {
      value: new Matrix3().set(
        ...(SKY_MATCH.linear.flat() as [number, number, number, number, number, number, number, number, number]),
      ),
    },
    uSkySq: {
      value: new Matrix3().set(
        ...(SKY_MATCH.square.flat() as [number, number, number, number, number, number, number, number, number]),
      ),
    },
    uSkyOff: { value: new Vector3(...SKY_MATCH.offset) },
    uSkinPost: { value: 0 },
    uSkinPostA: { value: new Vector4(1, 0, 0, 0) },
    uSkinPostLift: { value: new Vector3(0, 0, 0) },
    uSkinPostGamma: { value: new Vector3(1, 1, 1) },
    uSkinPostGain: { value: new Vector3(1, 1, 1) },
    uSkinCurve: { value: identityCurve() },
  };
}

/** three's output shader (tone mapping, sRGB) with the grade around it. */
export function gradedOutputShader(): string {
  let fs = OutputShader.fragmentShader;
  const sample = "gl_FragColor = texture2D( tDiffuse, vUv );";
  if (!fs.includes(sample)) {
    console.warn("[room] grade: output shader changed; the grade is off");
    const end = fs.lastIndexOf("}");
    return fs.slice(0, end) + DITHER_GLSL + fs.slice(end);
  }
  fs = fs.replace("void main() {", `${PARS}\nvoid main() {`);
  fs = fs.replace(sample, SAMPLE);
  const end = fs.lastIndexOf("}");
  return fs.slice(0, end) + FINISH + DITHER_GLSL + fs.slice(end);
}

/** The grain seed for a moment in time: steps `fps` times a second; constant under reduced motion. */
export function grainSeed(seconds: number, fps: number = GRADE.grainFps, still = false): number {
  if (still) return 0.37;
  const step = Math.floor(seconds * fps);
  // a short irrational walk: neighbouring steps are unrelated patterns
  return (step * 0.61803398875) % 1;
}

/** `?grade=0` switches the grade off (a comparison flag; anything else leaves it on). */
export function gradeEnabledFromUrl(search: string): boolean {
  return new URLSearchParams(search).get("grade") !== "0";
}
