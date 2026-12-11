/*
  The portrait smear: one full-frame triangle sampling the photo.

  Every pixel is the photo smeared along one vector:
    - a global, symmetric smear along the photo's own streak angle (about 12 degrees,
      rising to the right), sized by uSmear;
    - plus, inside a soft circle around the pointer, a one-sided drag (uDrag) that
      pulls the image along the pointer's direction of travel.
  The taps are summed with a gaussian falloff; red and blue weigh the taps with their
  centres pushed to opposite ends, which gives a small colour split that grows with the
  smear and costs no extra texture reads. A per-pixel jitter of the taps turns the
  stepping between taps into grain instead of hard ghost copies.

  Split draws three such exposures, offset horizontally by -s*18%, 0 and +s*18% of the
  frame, the side ones at 55% screened over the centre. At 0 smear and 0 split the
  output is the photo, sample for sample.

  TAPS is defined in front of the fragment source by the component (24, or 12 on phones).
*/

export const smearVertex = /* glsl */ `
attribute vec2 uv;
attribute vec2 position;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

export const smearFragment = /* glsl */ `
precision highp float;

uniform sampler2D uTex;
uniform vec2 uCover;      // object-fit: cover, as a uv scale about the centre
uniform float uAspect;    // frame width / height, keeps the pointer circle round
uniform float uSmear;     // 0..1
uniform float uSplit;     // 0..1
uniform vec2 uDir;        // unit streak direction, uv space
uniform vec2 uPtr;        // pointer, uv space (y up)
uniform vec2 uDrag;       // pointer drag vector, uv space

varying vec2 vUv;

const float MAX_LEN = 0.1;    // half-length of the full smear, in frame widths
const float LENS_IN = 0.05;   // pointer circle: solid core radius
const float LENS_OUT = 0.17;  // pointer circle: soft edge; about 22% of the frame across at half strength

vec3 photo(vec2 uv) {
  return texture2D(uTex, (uv - 0.5) * uCover + 0.5).rgb;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

vec3 smeared(vec2 uv, vec2 gv, vec2 dv) {
  float len = length(gv) + length(dv);
  if (len < 0.0004) return photo(uv);

  // colour split: red and blue weigh opposite ends of the streak
  float ca = clamp(len * 2.0, 0.0, 0.16);
  float jitter = (hash(gl_FragCoord.xy) - 0.5) * 2.0 / float(TAPS - 1);

  vec3 acc = vec3(0.0);
  vec3 wsum = vec3(0.0);
  for (int i = 0; i < TAPS; i++) {
    float t = clamp(float(i) / float(TAPS - 1) * 2.0 - 1.0 + jitter, -1.0, 1.0);
    vec2 p = uv + gv * t - dv * (t * 0.5 + 0.5);
    vec3 c = photo(p);
    vec3 d = vec3(t - ca, t, t + ca);
    // a peaked core keeps him there; the long tail is the streak, and light carries
    // further along it than shadow, like a long exposure
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 w = exp(-d * d * 24.0) + (0.2 + 1.6 * lum * lum) * exp(-d * d * 1.2);
    acc += c * w;
    wsum += w;
  }
  return acc / wsum;
}

float inside(vec2 uv) {
  return smoothstep(0.0, 0.05, uv.x) * smoothstep(1.0, 0.95, uv.x);
}

void main() {
  vec2 uv = vUv;

  float a = uSmear;
  vec2 gv = uDir * (MAX_LEN * a * (0.6 + 0.4 * a));

  vec2 dp = uv - uPtr;
  dp.x *= uAspect;
  float lens = 1.0 - smoothstep(LENS_IN, LENS_OUT, length(dp));
  vec2 dv = uDrag * lens;

  vec3 c = smeared(uv, gv, dv);

  if (uSplit > 0.0005) {
    float o = uSplit * 0.18;
    vec2 lu = uv + vec2(o, 0.0);   // the exposure moved left by o
    vec2 ru = uv - vec2(o, 0.0);   // the exposure moved right by o
    // the side exposures carry a little smear of their own, so they read as afterimages
    // and the sharp centre stays the one you look at
    vec2 sv = gv + uDir * (0.035 * smoothstep(0.0, 0.5, uSplit));
    vec3 l = smeared(lu, sv, dv);
    vec3 r = smeared(ru, sv, dv);
    // side strength reaches 55% quickly, so 0 stays the photo without a jump
    float w = 0.55 * smoothstep(0.0, 0.25, uSplit);
    // screen only their light: ghosts show in his bright parts, the centre's shadows hold
    l = l * l * 1.6 * w * inside(lu);
    r = r * r * 1.6 * w * inside(ru);
    c = 1.0 - (1.0 - c) * (1.0 - l) * (1.0 - r);
  }

  gl_FragColor = vec4(c, 1.0);
}
`;
