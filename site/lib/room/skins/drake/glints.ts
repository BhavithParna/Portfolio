import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  PerspectiveCamera,
  Points,
  ShaderMaterial,
  Vector3,
  type Camera,
} from "three";

/**
 * Glints on the watch's stones. The engine's `glints` sample the room's own surfaces only (not a
 * skin's added objects), so the watch gets its own small set here, made the same way: a star
 * sprite per stone that shows only near the mirror angle between the desk lamp and the camera,
 * so stones flash on and off as the camera moves, plus a slow, brief twinkle. Kept under the
 * bloom threshold (peak about 2.4).
 */

const VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform vec3 uLight;
uniform float uSize;
uniform float uPx;
uniform float uFade;
varying float vA;
void main() {
  vec3 p = position;
  vec3 N = normalize( normal );
  vec3 L = normalize( uLight - p );
  vec3 V = normalize( cameraPosition - p );
  vec3 H = normalize( L + V );
  float spec = pow( max( dot( N, H ), 0.0 ), 90.0 );
  float beat = smoothstep( 0.86, 1.0, 0.5 + 0.5 * sin( uTime * ( 0.7 + aSeed * 1.3 ) + aSeed * 40.0 ) );
  vA = uFade * clamp( spec * 1.4 + beat * 0.55 * step( 0.05, spec * 8.0 ), 0.0, 1.0 );
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.01 ? uSize * uPx / max( -mv.z, 0.05 ) : 0.0;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float core = pow( max( 1.0 - length( c ) * 4.0, 0.0 ), 2.0 );
  float star = exp( -abs( c.x ) * 40.0 ) * exp( -abs( c.y ) * 6.0 ) + exp( -abs( c.y ) * 40.0 ) * exp( -abs( c.x ) * 6.0 );
  float a = ( core + star * 0.6 ) * vA;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( uColor * a, a );
}
`;

export interface StoneGlints {
  points: Points;
  /** Fade (0..1), the time and the camera's pixel scale. */
  update(time: number, fade: number, camera: Camera): void;
}

/** Points (three.js room coordinates) with normals tipped a little off the dial's up. */
export function stoneGlints(
  at: readonly (readonly [number, number, number])[],
  light: readonly [number, number, number],
  seed = 3,
): StoneGlints {
  const n = at.length;
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const sd = new Float32Array(n);
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < n; i++) {
    const p = at[i]!;
    pos.set(p, i * 3);
    // a facet: up, tipped up to ~40 degrees in a random direction
    const a = rnd() * Math.PI * 2;
    const t = rnd() * 0.7;
    const v = new Vector3(Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)).normalize();
    nrm.set([v.x, v.y, v.z], i * 3);
    sd[i] = rnd();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new BufferAttribute(nrm, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(sd, 1));
  geometry.computeBoundingSphere();
  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uLight: { value: new Vector3(...light) },
      uSize: { value: 0.011 },
      uPx: { value: 800 },
      uFade: { value: 0 },
      uColor: { value: new Color(1, 0.97, 0.9).multiplyScalar(2.4) },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  material.name = "skin:drake:stones";
  const points = new Points(geometry, material);
  points.name = "skin_drake_stones";
  points.renderOrder = 4;
  points.frustumCulled = false;
  return {
    points,
    update(time, fade, camera) {
      const u = material.uniforms;
      u.uTime!.value = time;
      u.uFade!.value = fade;
      const cam = camera as PerspectiveCamera;
      const hpx = typeof window !== "undefined" ? window.innerHeight : 900;
      u.uPx!.value = cam.isPerspectiveCamera ? hpx / (2 * Math.tan((cam.fov * Math.PI) / 360)) : 800;
    },
  };
}
