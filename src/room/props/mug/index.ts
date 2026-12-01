import { AdditiveBlending, Box3, Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Sphere, Vector3 } from 'three';
import { defineProp, type PropModule } from '../types';

/**
 * Steam off the coffee (T-603). The asset has no `mug__steam` quad (contract: optional), so the
 * module makes its own: one small plane above the rim, turned to the camera about the vertical
 * in its vertex shader, with two thin wisps that sway as they rise and thin out. It is drawn
 * additively and faintly, like vapour catching the lamp, and dims with the lamp. One draw call;
 * nothing baked is touched. Elapsed-time driven; a still wisp under reduced motion.
 */

const WIDTH = 0.08; // metres
const HEIGHT = 0.15;
/** Radiance of the densest vapour with the lamp on (scene-linear, before tone mapping). */
const STRENGTH = 0.21;
const COLOR = new Color(1.0, 0.86, 0.68);

const VERT = /* glsl */ `
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  // the plane is WIDTH x HEIGHT metres standing on the origin; vUv is x -0.5..0.5, y 0..1
  vUv = position.xy / uSize;
  vec3 base = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  vec3 toCam = cameraPosition - base;
  toCam.y = 0.0;
  vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), toCam ) );
  vec3 world = base + right * position.x + vec3( 0.0, position.y, 0.0 );
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uStrength;
uniform vec3 uColor;
varying vec2 vUv;
float wisp( float x, float v, float phase, float speed ) {
  // sways more the higher it is, and widens as it thins
  float sway = v * ( 0.13 * sin( v * 4.6 - uTime * speed + phase ) + 0.05 * sin( v * 10.5 + uTime * speed * 0.55 + phase * 2.1 ) );
  float width = 0.045 + 0.11 * v;
  float d = ( x - sway ) / width;
  return exp( -d * d );
}
void main() {
  float x = vUv.x;
  float v = vUv.y;
  float body = 0.62 * wisp( x + 0.05, v, 0.0, 0.85 ) + 0.5 * wisp( x - 0.07, v, 2.4, 0.6 );
  // slow density bands drifting up through it
  float bands = 0.72 + 0.28 * sin( v * 13.0 - uTime * 1.15 + 5.0 * x );
  float fade = smoothstep( 0.0, 0.16, v ) * ( 1.0 - smoothstep( 0.3, 0.98, v ) );
  float edge = 1.0 - smoothstep( 0.36, 0.5, abs( x ) );
  float a = body * bands * fade * edge * uStrength;
  gl_FragColor = vec4( uColor, a );
}`;

export default defineProp({
  ids: ['mug'],
  create(ctx): PropModule {
    let steam: Mesh | null = null;
    let material: ShaderMaterial | null = null;
    let t = 2.0;

    return {
      mount() {
        const node = ctx.nodes[0];
        if (!node) return;
        const box = new Box3();
        for (const n of ctx.nodes) box.expandByObject(n);
        if (box.isEmpty()) return;
        const geometry = new PlaneGeometry(WIDTH, HEIGHT);
        geometry.translate(0, HEIGHT / 2, 0); // the plane stands on the rim
        // it turns to the camera in the shader, so cull by a sphere that holds every turn
        geometry.boundingSphere = new Sphere(new Vector3(0, HEIGHT / 2, 0), HEIGHT);
        material = new ShaderMaterial({
          vertexShader: VERT,
          fragmentShader: FRAG,
          uniforms: {
            uTime: { value: t },
            uStrength: { value: STRENGTH },
            uColor: { value: COLOR },
            uSize: { value: [WIDTH, HEIGHT] },
          },
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          side: DoubleSide,
        });
        material.name = 'mug_steam';
        steam = new Mesh(geometry, material);
        steam.name = 'mug__steam';
        steam.userData.noClearance = true;
        steam.renderOrder = 2;
        const top = box.getCenter(new Vector3());
        top.y = box.max.y - 0.012; // just inside the rim
        steam.position.copy(top);
        node.attach(steam); // keeps that world position under the mug's node
      },
      frame(dt) {
        if (!material) return;
        if (!ctx.reducedMotion) {
          t += dt;
          material.uniforms.uTime!.value = t;
        }
        // vapour shows because the lamp lights it: mostly gone with the lamp off
        material.uniforms.uStrength!.value = STRENGTH * (1 - 0.72 * ctx.lightState().mix);
      },
      pointer() {},
      focus() {},
      blur() {},
      dispose() {
        if (!steam) return;
        steam.removeFromParent();
        steam.geometry.dispose();
        material?.dispose();
        steam = null;
        material = null;
      },
    };
  },
});
