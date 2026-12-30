import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
  Vector3,
  Vector4,
  type Scene,
} from "three";

/**
 * Dust in the light (reference review V4): a few hundred GPU points drifting slowly in the desk
 * lamp's cone, and a sparser, cooler few in the moonlight by the window. A mote is lit only
 * where a light reaches it (the cone test runs per point in the vertex shader), so the dust is
 * seen in the beam and nowhere else; with the lamp off the lamp's motes are dark. Soft discs,
 * additive, depth-tested but not depth-written, faded by distance from the eye (no giant motes
 * in front of the lens, none in the far distance). One draw call; no textures.
 *
 * The drift is a sum of slow sines per mote (no allocation, no CPU work per frame beyond three
 * uniforms). Static under reduced motion. Off on the low tier (setLevel).
 */

/** ===== TUNE HERE ===== */
export const DUST = {
  /** Motes in the lamp's volume and in the window's. */
  lampCount: 200,
  windowCount: 90,
  /** Fewer on the Auto tier's lower steps. */
  reducedShare: 0.6,
  /** Point size in metres (a mote is ~0.3 mm; this is its blur at the eye). */
  size: 0.0048,
  /** Drift speed scale (metres per second at the peak of a sine) and how far a mote wanders. */
  speed: 0.012,
  wander: 0.05,
  /** Brightness per unit of light (linear radiance, below the bloom threshold). */
  lampGain: 0.055,
  windowGain: 0.12,
  lampColor: new Color(1.0, 0.72, 0.45),
  windowColor: new Color(0.62, 0.74, 1.0),
  /** Distance fade from the eye (metres): in from near0..near1, out from far0..far1. */
  near: [0.12, 0.35] as const,
  far: [2.2, 3.4] as const,
} as const;

const VERT = /* glsl */ `
attribute vec4 seed; // xyz phases, w which light (0 lamp, 1 window)
uniform float uTime;
uniform float uSize;
uniform float uScale; // pixels per unit at depth 1 (projection * viewport height / 2)
uniform vec4 uLamp; // xyz position, w strength (0 = off)
uniform vec3 uLampAxis;
uniform vec2 uCone;
uniform vec4 uWin; // xyz window centre, w strength
uniform vec3 uWinDir; // into the room
uniform vec2 uNear;
uniform vec2 uFar;
uniform float uSpeed;
uniform float uWander;
varying float vLight;
varying float vKind;
void main() {
	vec3 p = position;
	float t = uTime * uSpeed;
	// slow wandering: three incommensurate sines per axis; a faint settle downward
	p += uWander * vec3(
		sin( t * 1.7 + seed.x * 6.283 ) + 0.5 * sin( t * 3.1 + seed.y * 9.1 ),
		sin( t * 1.3 + seed.y * 6.283 ) * 0.7 + 0.4 * sin( t * 2.3 + seed.z * 7.7 ),
		sin( t * 1.1 + seed.z * 6.283 ) + 0.5 * sin( t * 2.9 + seed.x * 5.3 )
	);
	float light = 0.0;
	if ( seed.w < 0.5 ) {
		vec3 L = p - uLamp.xyz;
		float d = length( L );
		float c = dot( L / max( d, 1e-4 ), uLampAxis );
		light = uLamp.w * smoothstep( uCone.y, uCone.x, c ) / max( d * d, 0.04 ) * smoothstep( 0.05, 0.12, d );
	} else {
		// a slab of moonlight in front of the glass, thinning with depth into the room
		vec3 q = p - uWin.xyz;
		float depth = -dot( q, uWinDir );
		light = uWin.w * smoothstep( 1.4, 0.1, abs( depth - 0.6 ) * 1.2 );
	}
	vec4 mv = modelViewMatrix * vec4( p, 1.0 );
	float z = -mv.z;
	light *= smoothstep( uNear.x, uNear.y, z ) * ( 1.0 - smoothstep( uFar.x, uFar.y, z ) );
	// twinkle: a mote turns as it drifts and catches the light now and then (slow, < 0.5 Hz)
	light *= 0.55 + 0.45 * sin( uTime * ( 0.6 + seed.y * 1.6 ) + seed.x * 31.0 );
	vLight = light;
	vKind = seed.w;
	gl_Position = projectionMatrix * mv;
	gl_PointSize = light > 0.002 ? clamp( uSize * uScale / z, 1.0, 9.0 ) : 0.0;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uLampColor;
uniform vec3 uWinColor;
varying float vLight;
varying float vKind;
void main() {
	if ( vLight <= 0.002 ) discard;
	vec2 c = gl_PointCoord * 2.0 - 1.0;
	float r2 = dot( c, c );
	if ( r2 > 1.0 ) discard;
	float a = exp( -r2 * 3.2 );
	gl_FragColor = vec4( mix( uLampColor, uWinColor, vKind ) * vLight * a, 1.0 );
}
`;

export interface DustOptions {
  scene: Scene;
  lamp: { position: Vector3; axis: Vector3 } | null;
  /** The window's glass: its centre, size and the direction into the room. */
  window: { center: Vector3; width: number; height: number; inward: Vector3 } | null;
  reducedMotion: boolean;
  coneInner: number;
  coneOuter: number;
}

export interface Dust {
  update(dt: number, lampOn: number, red: number, viewportHeight: number, fovDeg: number): void;
  setLevel(level: "full" | "reduced" | "off"): void;
  readonly visible: boolean;
  dispose(): void;
}

/** A seeded random (the motes stay where they were between visits). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDust(opts: DustOptions): Dust {
  const rand = rng(1907);
  const lampN = opts.lamp ? DUST.lampCount : 0;
  const winN = opts.window ? DUST.windowCount : 0;
  const n = lampN + winN;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 4);
  const up = new Vector3(0, 1, 0);
  const tmp = new Vector3();
  const side = new Vector3();
  const side2 = new Vector3();
  if (opts.lamp) {
    const { position, axis } = opts.lamp;
    side.crossVectors(axis, Math.abs(axis.y) > 0.9 ? new Vector3(1, 0, 0) : up).normalize();
    side2.crossVectors(axis, side).normalize();
    const tanOuter = Math.tan(Math.acos(opts.coneOuter));
    for (let i = 0; i < lampN; i++) {
      // along the cone from just past the bulb to near the desk; denser near the axis
      const along = 0.08 + Math.pow(rand(), 0.8) * 0.42;
      const rad = Math.sqrt(rand()) * tanOuter * along * 1.05;
      const a = rand() * Math.PI * 2;
      tmp
        .copy(position)
        .addScaledVector(axis, along)
        .addScaledVector(side, Math.cos(a) * rad)
        .addScaledVector(side2, Math.sin(a) * rad);
      pos.set([tmp.x, tmp.y, tmp.z], i * 3);
      seed.set([rand(), rand(), rand(), 0], i * 4);
    }
  }
  if (opts.window) {
    const { center, width, height, inward } = opts.window;
    const across = new Vector3().crossVectors(up, inward).normalize();
    for (let i = lampN; i < n; i++) {
      tmp
        .copy(center)
        .addScaledVector(across, (rand() - 0.5) * width)
        .addScaledVector(up, (rand() - 0.5) * height)
        .addScaledVector(inward, 0.1 + rand() * 1.1);
      pos.set([tmp.x, tmp.y, tmp.z], i * 3);
      seed.set([rand(), rand(), rand(), 1], i * 4);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("seed", new BufferAttribute(seed, 4));
  geometry.computeBoundingSphere();

  const lamp = opts.lamp;
  const win = opts.window;
  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: DUST.size },
      uScale: { value: 800 },
      uLamp: { value: new Vector4(lamp?.position.x ?? 0, lamp?.position.y ?? 0, lamp?.position.z ?? 0, 0) },
      uLampAxis: { value: lamp ? lamp.axis.clone() : new Vector3(0, -1, 0) },
      uCone: { value: { x: opts.coneInner, y: opts.coneOuter } },
      uWin: { value: new Vector4(win?.center.x ?? 0, win?.center.y ?? 0, win?.center.z ?? 0, 0) },
      uWinDir: { value: win ? win.inward.clone() : new Vector3(0, 0, -1) },
      uNear: { value: { x: DUST.near[0], y: DUST.near[1] } },
      uFar: { value: { x: DUST.far[0], y: DUST.far[1] } },
      uSpeed: { value: opts.reducedMotion ? 0 : 1 },
      uWander: { value: DUST.wander },
      uLampColor: { value: DUST.lampColor.clone() },
      uWinColor: { value: DUST.windowColor.clone() },
    },
  });
  material.name = "room_dust";
  const points = new Points(geometry, material);
  points.name = "room_dust";
  points.frustumCulled = false;
  points.renderOrder = 10;
  points.matrixAutoUpdate = false;
  if (n > 0) opts.scene.add(points);

  // the drift's own clock: speed is folded into uTime so a changed speed never jumps
  let t = 0;
  const u = material.uniforms as Record<string, { value: unknown }>;
  return {
    get visible() {
      return points.visible && n > 0;
    },
    update(dt, lampOn, red, viewportHeight, fovDeg) {
      if (!points.visible || n === 0) return;
      if (!opts.reducedMotion) t += dt * (DUST.speed / 0.012);
      u.uTime!.value = t;
      u.uScale!.value = viewportHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
      const calm = 1 - red;
      (u.uLamp!.value as Vector4).w = DUST.lampGain * lampOn * calm;
      (u.uWin!.value as Vector4).w = DUST.windowGain * calm;
    },
    setLevel(level) {
      points.visible = level !== "off";
      // reduced: a share of the lamp's motes only (they are first in the buffer), none at the window
      geometry.setDrawRange(0, level === "reduced" ? Math.round(lampN * DUST.reducedShare) : n);
    },
    dispose() {
      points.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
