import * as THREE from "three";

/*
  The world the books float in: the night of the hero photograph, made wide.

  Everything here is cut from the one photograph the site opens with (public/images/hero-bg.jpg):
  its clouds are masked out of it by their own brightness (as Hero.tsx does: red is high in the
  clouds, near zero in the navy sky) and laid out as large flat cards at real distances, in rings
  round the path, from a few dozen metres below the books out to a kilometre away at the horizon.
  Nearer cards are larger, lower and softer (a lens focused on the books); farther ones sink into
  the haze of the night; so as the eye moves the banks slide past each other. The sky is the
  photo's own navy, deepening upward, a little lighter where it meets the clouds; the moon is the
  photo's moon, small and high, at infinity.
*/

export const PHOTO = "/images/hero-bg.jpg";
/** the photo's size, for keeping cut-outs in proportion */
const PW = 2400, PH = 1600;

/** regions of the photo: u0, v0, u1, v1 (v down from the top) */
export const CROPS = {
  mass: [0.0, 0.37, 1.0, 1.0],
  tower: [0.5, 0.37, 0.93, 1.0],
  left: [0.0, 0.37, 0.55, 1.0],
  middle: [0.22, 0.37, 0.78, 1.0],
} as const;
type Crop = keyof typeof CROPS;

/** the night's own colours, read off the photo as the hero shows it (sRGB 0–1) */
export const NIGHT = {
  zenith: new THREE.Color().setRGB(7 / 255, 18 / 255, 34 / 255),
  high: new THREE.Color().setRGB(10 / 255, 29 / 255, 48 / 255),
  horizon: new THREE.Color().setRGB(24 / 255, 50 / 255, 74 / 255),
  below: new THREE.Color().setRGB(20 / 255, 26 / 255, 38 / 255),
  haze: new THREE.Color().setRGB(30 / 255, 48 / 255, 72 / 255),
};

const CLOUD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const CLOUD_FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform vec4 crop;
  uniform float flip, gain, haze, bias, k, fadeX;
  uniform vec3 hazeCol;
  varying vec2 vUv;
  void main() {
    float u = flip > 0.5 ? 1.0 - vUv.x : vUv.x;
    // the photo's v runs down from the top; the plane's up
    vec2 uv = vec2(mix(crop.x, crop.z, u), mix(crop.w, crop.y, vUv.y));
    // the prepared photo (cloudPhoto): the clouds' colour carried out over the sky, and how much
    // of each pixel is cloud in alpha, so softening it never brings the navy into an edge
    vec4 p = texture2D(map, uv, bias);
    vec3 c = p.rgb;
    float a = smoothstep(0.15, 0.75, p.a);
    // the card's sides fade, so no cloud ends in a straight cut
    a *= smoothstep(0.0, fadeX, vUv.x) * smoothstep(0.0, fadeX, 1.0 - vUv.x);
    // the night: the photo's dusk light lowered, deepest at the cloud's foot
    float foot = smoothstep(0.55, 0.0, vUv.y);
    c *= gain * mix(1.0, 0.55, foot);
    c = mix(c, hazeCol, haze);
    gl_FragColor = vec4(c * k, a);
  }
`;

/**
  The photo made ready to cut: each pixel's cloud cover (from its red: the clouds are bright and
  warm, the sky between them navy with almost no red) goes into alpha, and wherever a pixel is
  partly or wholly sky its colour is replaced by the clouds' own colour nearby (a wide blur of the
  cloud alone). So an edge, however softened, is cloud-coloured and fades out; it never shows the
  navy it was cut from as a dark outline. Rows run from the top of the photo (v down).
*/
export function cloudPhoto(img: HTMLImageElement | ImageBitmap, aniso: number) {
  const w = img.width, h = img.height;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const src = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const m = new Float32Array(n);
  const P = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const r = src[i * 4] / 255;
    const x = Math.min(1, Math.max(0, (r - 0.16) / 0.3));
    const a = x * x * (3 - 2 * x);
    m[i] = a;
    // the solid cloud only, for the colour carried outward
    const solid = a > 0.97 ? 1 : 0;
    for (let k = 0; k < 3; k++) P[k][i] = (src[i * 4 + k] / 255) * solid;
  }
  const M = new Float32Array(n);
  for (let i = 0; i < n; i++) M[i] = m[i] > 0.97 ? 1 : 0;
  // a wide box blur, twice, across then down
  const tmp = new Float32Array(n);
  const blur = (a: Float32Array, R: number) => {
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) {
        let s = 0;
        const row = y * w;
        for (let x = -R; x <= R; x++) s += a[row + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++) {
          tmp[row + x] = s / (2 * R + 1);
          s += a[row + Math.min(w - 1, x + R + 1)] - a[row + Math.max(0, x - R)];
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let y = -R; y <= R; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++) {
          a[y * w + x] = s / (2 * R + 1);
          s += tmp[Math.min(h - 1, y + R + 1) * w + x] - tmp[Math.max(0, y - R) * w + x];
        }
      }
    }
  };
  const R = Math.round(w / 160);
  blur(M, R);
  for (const c of P) blur(c, R);
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = m[i];
    const keep = a > 0.97 ? 1 : 0;
    const cover = M[i];
    for (let k = 0; k < 3; k++) {
      const orig = src[i * 4 + k] / 255;
      const fill = cover > 0.002 ? P[k][i] / cover : orig;
      out[i * 4 + k] = Math.round(255 * (keep ? orig : fill));
    }
    out[i * 4 + 3] = Math.round(255 * a);
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

export type Bank = {
  crop: Crop;
  /** where it stands: degrees round from straight ahead (positive to the right), metres away */
  az: number;
  dist: number;
  /** the card's width (m) and the height of its top edge (m, the eye is at 0) */
  w: number;
  top: number;
  flip?: boolean;
  /** how far into the night's haze (0 clear, 1 gone) */
  haze: number;
  /** softness: extra blur (mip levels) */
  soft: number;
  gain?: number;
};

/** One bank of cloud: a card cut from the photo. `centre` is the middle of the path. */
export function makeBank(map: THREE.Texture, b: Bank, centre: THREE.Vector3) {
  const c = CROPS[b.crop];
  const h = (b.w * (c[3] - c[1]) * PH) / ((c[2] - c[0]) * PW);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      map: { value: map },
      crop: { value: new THREE.Vector4(c[0], c[1], c[2], c[3]) },
      flip: { value: b.flip ? 1 : 0 },
      gain: { value: b.gain ?? 0.62 },
      haze: { value: b.haze },
      hazeCol: { value: NIGHT.haze },
      bias: { value: b.soft },
      k: { value: 1 },
      fadeX: { value: 0.12 },
    },
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(b.w, h), mat);
  const a = THREE.MathUtils.degToRad(b.az);
  m.position.set(centre.x + Math.sin(a) * b.dist, b.top - h / 2, centre.z - Math.cos(a) * b.dist);
  m.rotation.y = -a;
  m.frustumCulled = false;
  m.raycast = () => {};
  return m;
}

/**
  The banks, far to near. The horizon is a ring of small, hazy cards a kilometre out whose tops
  sit just under the eye; nearer rings are larger and lower; one great mass rises over the
  horizon to the right, as the hero's does.
*/
export function banks(narrow: boolean): Bank[] {
  const out: Bank[] = [];
  const crops: Crop[] = ["mass", "middle", "left", "mass", "tower", "middle"];
  // the horizon: a ring all the way round the front half, deep in the haze
  for (let i = -6; i <= 6; i++) out.push({ crop: crops[(i + 6) % crops.length], az: i * 13, dist: 1500, w: 520, top: -26 + 16 * Math.sin(i * 1.7) ** 2, flip: i % 2 === 0, haze: 0.66, soft: 0.6, gain: 0.55 });
  // far
  for (let i = -4; i <= 4; i++) out.push({ crop: crops[(i + 9) % crops.length], az: i * 17 + 6, dist: 700, w: 300, top: -40 + 14 * Math.sin(i * 2.3) ** 2, flip: i % 2 !== 0, haze: 0.46, soft: 0.8 });
  // the great mass, over the horizon to the right (nearer the middle on a phone, where it frames the books)
  out.push({ crop: "tower", az: narrow ? 12 : 27, dist: 520, w: 380, top: 30, haze: 0.36, soft: 0.8, gain: 0.64 });
  out.push({ crop: "left", az: -36, dist: 560, w: 300, top: -6, flip: true, haze: 0.42, soft: 0.8 });
  // middle distance
  for (let i = -3; i <= 3; i++) out.push({ crop: crops[(i + 4) % crops.length], az: i * 22 - 8, dist: 260, w: 170, top: -34 + 6 * Math.sin(i * 1.3) ** 2, flip: i % 2 === 0, haze: 0.26, soft: 1.4 });
  // near, below the books, out of focus
  for (let i = -2; i <= 2; i++) out.push({ crop: i % 2 ? "middle" : "left", az: i * 34 + 5, dist: 95, w: 150, top: -24 + 3 * Math.cos(i * 2), flip: i % 2 !== 0, haze: 0.16, soft: 3.6, gain: 0.48 });
  return out;
}

/**
  The haze where the clouds meet the night: a band of the night's own colour round the horizon,
  in front of the farthest clouds, densest just below the eye's level and gone a few degrees up.
*/
export function makeHaze(radius: number) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: { col: { value: NIGHT.horizon }, k: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = (modelMatrix * vec4(position, 0.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 col;
      uniform float k;
      varying vec3 vDir;
      void main() {
        float e = normalize(vDir).y;
        float a = 0.62 * exp(-pow((e + 0.004) / 0.03, 2.0)) + 0.25 * smoothstep(0.0, -0.05, e);
        gl_FragColor = vec4(col * k, min(a, 0.8));
      }
    `,
  });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, radius * 0.6, 64, 1, true), mat);
  m.frustumCulled = false;
  m.raycast = () => {};
  return m;
}

/** The sky: the photo's navy, deepening upward, lightening a little toward the cloud line. */
export function makeSky(radius: number) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: NIGHT.zenith },
      high: { value: NIGHT.high },
      horizon: { value: NIGHT.horizon },
      below: { value: NIGHT.below },
      k: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = (modelMatrix * vec4(position, 0.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith, high, horizon, below;
      uniform float k;
      varying vec3 vDir;
      void main() {
        float e = normalize(vDir).y;
        vec3 c = mix(horizon, high, smoothstep(0.0, 0.3, e));
        c = mix(c, zenith, smoothstep(0.3, 0.9, e));
        c = mix(c, below, smoothstep(0.0, -0.08, e));
        gl_FragColor = vec4(c * k, 1.0);
      }
    `,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  m.raycast = () => {};
  return m;
}

/** The moon: the photo's own, cut out round. Its centre in the photo, and its radius in pixels. */
const MOON = { u: 0.4975, v: 0.173, r: 47 };
export function makeMoon(map: THREE.Texture, size: number) {
  const half = 70;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      map: { value: map },
      centre: { value: new THREE.Vector2(MOON.u, MOON.v) },
      span: { value: new THREE.Vector2(half / PW, half / PH) },
      edge: { value: MOON.r / half },
      k: { value: 1 },
    },
    vertexShader: CLOUD_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec2 centre, span;
      uniform float edge, k;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        vec2 uv = centre + vec2(p.x, -p.y) * span;
        vec3 c = texture2D(map, uv).rgb;
        float a = smoothstep(edge + 0.03, edge - 0.04, length(p));
        // as the hero shows it: a little grey, not a lamp
        gl_FragColor = vec4(c * 0.78 * k, a);
      }
    `,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  m.frustumCulled = false;
  m.renderOrder = -9;
  m.raycast = () => {};
  return m;
}
