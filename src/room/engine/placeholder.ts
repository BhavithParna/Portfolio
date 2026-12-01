import {
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  CircleGeometry,
  Color,
  DataTexture,
  DataUtils,
  Group,
  HalfFloatType,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import type { CamerasFile, Vec3 } from './camera';
import type { AtlasDescriptor, LightState } from './lightmap';

/**
 * Code-built stand-in for room.glb: a room corner at dusk with a desk, shelf,
 * bed edge and three tagged props. It follows the asset contract exactly
 * (extras in userData, light maps on UV1 per atlas, on/off states) so every
 * engine path runs against it. Its light maps come from a tiny analytic "bake"
 * (lamp + window + ambient, with box shadows), not from Cycles.
 *
 * Coordinates follow the contract: origin at the floor corner where the back
 * (window) wall meets the left wall; +x along the back wall, +y up, the room
 * extends toward -z.
 */

const W = 3.6;
const D = 3.4;
const H = 2.6;

type AtlasId = 'ph_shell' | 'ph_furniture';

interface BoxSpec {
  name: string;
  min: Vec3;
  max: Vec3;
  mat: string;
  atlas: AtlasId;
  prop?: string;
  /** Blocks baked light (shell and the lamp itself do not). */
  occluder?: boolean;
}

const LAMP_POS = new Vector3(0.29, 1.04, -0.87);
const WINDOW = { x0: 1.5, x1: 2.7, y0: 1.05, y1: 2.15 };

const BOXES: BoxSpec[] = [
  // shell
  { name: 'floor', min: [0, -0.04, -D], max: [W, 0, 0], mat: 'floor', atlas: 'ph_shell' },
  { name: 'wall_back', min: [0, 0, 0], max: [W, H, 0.06], mat: 'plaster', atlas: 'ph_shell' },
  { name: 'wall_left', min: [-0.06, 0, -D], max: [0, H, 0], mat: 'plaster', atlas: 'ph_shell' },
  { name: 'ceiling', min: [-0.06, H, -D], max: [W, H + 0.04, 0.06], mat: 'plaster', atlas: 'ph_shell' },
  // desk along the left wall (top + legs share a material: merged at load)
  { name: 'desk_top', min: [0.05, 0.72, -2.3], max: [0.85, 0.76, -0.7], mat: 'wood', atlas: 'ph_furniture', occluder: true },
  { name: 'desk_leg_1', min: [0.08, 0, -2.27], max: [0.12, 0.72, -2.23], mat: 'wood', atlas: 'ph_furniture', occluder: true },
  { name: 'desk_leg_2', min: [0.78, 0, -2.27], max: [0.82, 0.72, -2.23], mat: 'wood', atlas: 'ph_furniture', occluder: true },
  { name: 'desk_leg_3', min: [0.08, 0, -0.77], max: [0.12, 0.72, -0.73], mat: 'wood', atlas: 'ph_furniture', occluder: true },
  { name: 'desk_leg_4', min: [0.78, 0, -0.77], max: [0.82, 0.72, -0.73], mat: 'wood', atlas: 'ph_furniture', occluder: true },
  // window frame + shelf board (dark wood)
  { name: 'win_sill', min: [1.45, 1.0, -0.06], max: [2.75, 1.05, 0], mat: 'wood_dark', atlas: 'ph_furniture', occluder: true },
  { name: 'win_head', min: [1.45, 2.15, -0.04], max: [2.75, 2.2, 0], mat: 'wood_dark', atlas: 'ph_furniture', occluder: true },
  { name: 'win_left', min: [1.45, 1.05, -0.04], max: [1.5, 2.15, 0], mat: 'wood_dark', atlas: 'ph_furniture', occluder: true },
  { name: 'win_right', min: [2.7, 1.05, -0.04], max: [2.75, 2.15, 0], mat: 'wood_dark', atlas: 'ph_furniture', occluder: true },
  // shelf on the left wall above the desk
  { name: 'shelf', min: [0, 1.6, -2.15], max: [0.26, 1.63, -1.35], mat: 'wood_dark', atlas: 'ph_furniture', occluder: true },
  // books on the shelf (three materials: merged into three meshes)
  { name: 'book_1', min: [0.03, 1.63, -2.12], max: [0.22, 1.87, -2.08], mat: 'book_red', atlas: 'ph_furniture', occluder: true },
  { name: 'book_2', min: [0.03, 1.63, -2.075], max: [0.21, 1.84, -2.04], mat: 'book_navy', atlas: 'ph_furniture', occluder: true },
  { name: 'book_3', min: [0.03, 1.63, -2.035], max: [0.23, 1.9, -1.99], mat: 'book_cream', atlas: 'ph_furniture', occluder: true },
  { name: 'book_4', min: [0.03, 1.63, -1.985], max: [0.2, 1.83, -1.95], mat: 'book_red', atlas: 'ph_furniture', occluder: true },
  { name: 'book_5', min: [0.03, 1.63, -1.945], max: [0.22, 1.88, -1.9], mat: 'book_navy', atlas: 'ph_furniture', occluder: true },
  { name: 'book_6', min: [0.03, 1.63, -1.895], max: [0.21, 1.85, -1.86], mat: 'book_cream', atlas: 'ph_furniture', occluder: true },
  { name: 'book_7', min: [0.03, 1.63, -1.7], max: [0.22, 1.68, -1.5], mat: 'book_red', atlas: 'ph_furniture', occluder: true },
  { name: 'book_8', min: [0.04, 1.68, -1.68], max: [0.21, 1.72, -1.51], mat: 'book_navy', atlas: 'ph_furniture', occluder: true },
  // bed edge in the near corner (the home camera sits above it)
  { name: 'bed', min: [2.35, 0, -D], max: [W, 0.42, -2.15], mat: 'fabric', atlas: 'ph_furniture', occluder: true },
  // props
  { name: 'timer_body', min: [0.35, 0.76, -1.36], max: [0.6, 0.86, -1.1], mat: 'ember', atlas: 'ph_furniture', prop: 'reaction_timer', occluder: true },
  { name: 'frame_outer', min: [0.9, 1.35, -0.03], max: [1.25, 1.75, 0], mat: 'cream', atlas: 'ph_furniture', prop: 'photo_frame', occluder: true },
  { name: 'frame_photo', min: [0.94, 1.39, -0.035], max: [1.21, 1.71, -0.03], mat: 'navy', atlas: 'ph_furniture', prop: 'photo_frame', occluder: true },
  // stand-in bodies for the screen props (their display quads are added in buildPlaceholder)
  { name: 'monitor_body', min: [0.2, 0.78, -2.25], max: [0.3, 1.14, -1.75], mat: 'metal', atlas: 'ph_furniture', prop: 'monitor', occluder: true },
  { name: 'laptop_lid', min: [0.46, 0.78, -1.72], max: [0.475, 0.97, -1.42], mat: 'metal', atlas: 'ph_furniture', prop: 'laptop', occluder: true },
  { name: 'laptop_base', min: [0.475, 0.76, -1.72], max: [0.74, 0.78, -1.42], mat: 'metal', atlas: 'ph_furniture', prop: 'laptop', occluder: true },
  { name: 'phone_body', min: [0.7, 0.77, -1.045], max: [0.712, 0.96, -0.955], mat: 'metal', atlas: 'ph_furniture', prop: 'phone', occluder: true },
  { name: 'tv_body', min: [0.3, 0.98, -0.04], max: [0.82, 1.3, 0], mat: 'metal', atlas: 'ph_furniture', prop: 'tv', occluder: true },
  { name: 'wall_screen_body', min: [0, 1.15, -3.22], max: [0.03, 1.55, -2.54], mat: 'metal', atlas: 'ph_furniture', prop: 'wall_screen', occluder: true },
  { name: 'lamp_base', min: [0.2, 0.76, -0.95], max: [0.36, 0.785, -0.79], mat: 'metal', atlas: 'ph_furniture', prop: 'lamp' },
  { name: 'lamp_pole', min: [0.265, 0.785, -0.885], max: [0.295, 1.09, -0.855], mat: 'metal', atlas: 'ph_furniture', prop: 'lamp' },
  { name: 'lamp_shade', min: [0.18, 1.07, -0.98], max: [0.4, 1.17, -0.76], mat: 'metal', atlas: 'ph_furniture', prop: 'lamp' },
];

const MATERIALS: Record<string, { color: string; roughness: number; metalness?: number }> = {
  floor: { color: '#6b4a32', roughness: 0.75 },
  plaster: { color: '#9a958c', roughness: 0.95 },
  wood: { color: '#8a5d3b', roughness: 0.7 },
  wood_dark: { color: '#5a3d28', roughness: 0.7 },
  book_red: { color: '#8c3b2a', roughness: 0.8 },
  book_navy: { color: '#2f4a6e', roughness: 0.8 },
  book_cream: { color: '#d9c9a3', roughness: 0.8 },
  fabric: { color: '#4a5468', roughness: 1 },
  ember: { color: '#e8763f', roughness: 0.5 },
  cream: { color: '#f4ecd8', roughness: 0.6 },
  navy: { color: '#1f3654', roughness: 0.6 },
  metal: { color: '#2e2e33', roughness: 0.45, metalness: 0.2 },
};

const TEXELS_PER_METRE: Record<AtlasId, number> = { ph_shell: 40, ph_furniture: 96 };
const ATLAS_WIDTH: Record<AtlasId, number> = { ph_shell: 512, ph_furniture: 512 };
const PAD = 1;

// ---------------------------------------------------------------------------
// atlas layout

interface Face {
  mesh: number;
  /** Corner positions by uv: p00, p10, p01, p11. */
  corners: [Vector3, Vector3, Vector3, Vector3];
  normal: Vector3;
  rect: { x: number; y: number; w: number; h: number };
  shell: boolean;
}

function facesOf(geo: BufferGeometry, offset: Vector3, meshIndex: number, shell: boolean, tpm: number): Face[] {
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const nrm = geo.getAttribute('normal');
  const faces: Face[] = [];
  for (let f = 0; f < pos.count / 4; f++) {
    const corners: Vector3[] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      const slot = Math.round(uv.getX(i)) + 2 * Math.round(uv.getY(i));
      corners[slot]!.set(pos.getX(i), pos.getY(i), pos.getZ(i)).add(offset);
    }
    const [p00, p10, p01] = corners as [Vector3, Vector3, Vector3, Vector3];
    const w = Math.min(256, Math.max(4, Math.ceil(p00.distanceTo(p10) * tpm) + 2 * PAD));
    const h = Math.min(256, Math.max(4, Math.ceil(p00.distanceTo(p01) * tpm) + 2 * PAD));
    faces.push({
      mesh: meshIndex,
      corners: corners as Face['corners'],
      normal: new Vector3(nrm.getX(f * 4), nrm.getY(f * 4), nrm.getZ(f * 4)),
      rect: { x: 0, y: 0, w, h },
      shell,
    });
  }
  return faces;
}

/** Shelf packing; returns atlas height. */
function pack(faces: Face[], width: number): number {
  const sorted = [...faces].sort((a, b) => b.rect.h - a.rect.h);
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const f of sorted) {
    if (x + f.rect.w > width) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    f.rect.x = x;
    f.rect.y = y;
    x += f.rect.w;
    rowH = Math.max(rowH, f.rect.h);
  }
  return Math.ceil((y + rowH) / 4) * 4;
}

// ---------------------------------------------------------------------------
// analytic bake

interface Aabb {
  min: Vec3;
  max: Vec3;
}

function segmentBlocked(o: Vector3, to: Vector3, boxes: Aabb[]): boolean {
  const d = [to.x - o.x, to.y - o.y, to.z - o.z];
  const p = [o.x, o.y, o.z];
  outer: for (const b of boxes) {
    let tmin = 0;
    let tmax = 1;
    for (let a = 0; a < 3; a++) {
      const da = d[a]!;
      const pa = p[a]!;
      if (Math.abs(da) < 1e-9) {
        if (pa < b.min[a]! || pa > b.max[a]!) continue outer;
      } else {
        let t1 = (b.min[a]! - pa) / da;
        let t2 = (b.max[a]! - pa) / da;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue outer;
      }
    }
    return true;
  }
  return false;
}

const LAMP_COLOR = new Color(1.0, 0.56, 0.24);
const WINDOW_COLOR = new Color(0.42, 0.5, 0.95);
const AMBIENT = new Color(0.03, 0.04, 0.07);
const WINDOW_SAMPLES: Vector3[] = [
  [0.25, 0.3],
  [0.75, 0.3],
  [0.5, 0.75],
].map(([u, v]) => new Vector3(WINDOW.x0 + (WINDOW.x1 - WINDOW.x0) * u!, WINDOW.y0 + (WINDOW.y1 - WINDOW.y0) * v!, 0));

function bakeAtlas(faces: Face[], width: number, height: number, occluders: Aabb[]): { on: Float32Array; off: Float32Array } {
  const on = new Float32Array(width * height * 4);
  const off = new Float32Array(width * height * 4);
  const p = new Vector3();
  const o = new Vector3();
  const l = new Vector3();
  const tmp = new Vector3();
  const down = new Vector3(0, -1, 0);
  const lamp = new Vector3();
  const win = new Vector3();

  for (const f of faces) {
    const [p00, p10, p01, p11] = f.corners;
    const n = f.normal;
    const { x: rx, y: ry, w, h } = f.rect;
    for (let j = 0; j < h; j++) {
      const v = Math.min(1, Math.max(0, (j + 0.5 - PAD) / (h - 2 * PAD)));
      for (let i = 0; i < w; i++) {
        const u = Math.min(1, Math.max(0, (i + 0.5 - PAD) / (w - 2 * PAD)));
        // bilinear position on the face
        p.set(0, 0, 0)
          .addScaledVector(p00, (1 - u) * (1 - v))
          .addScaledVector(p10, u * (1 - v))
          .addScaledVector(p01, (1 - u) * v)
          .addScaledVector(p11, u * v);
        o.copy(p).addScaledVector(n, 0.003);

        // desk lamp: a shaded bulb that throws most of its light down
        lamp.set(0, 0, 0);
        l.copy(LAMP_POS).sub(p);
        const d2 = l.lengthSq();
        l.normalize();
        const cosN = n.dot(l);
        if (cosN > 0) {
          const spot = 0.12 + 0.88 * Math.min(1, Math.max(0, (tmp.copy(l).negate().dot(down) - 0.15) / 0.55));
          if (!segmentBlocked(o, LAMP_POS, occluders)) {
            const e = (0.55 * cosN * spot) / (d2 + 0.04);
            lamp.set(LAMP_COLOR.r * e, LAMP_COLOR.g * e, LAMP_COLOR.b * e);
          }
        }
        // soft fill from lamp light bouncing around the room
        const bounce = 0.05 / (1 + 0.8 * p.distanceToSquared(LAMP_POS));
        lamp.x += LAMP_COLOR.r * bounce;
        lamp.y += LAMP_COLOR.g * bounce;
        lamp.z += LAMP_COLOR.b * bounce;

        // dusk window: three samples across the opening for soft shadows
        win.set(0, 0, 0);
        for (const s of WINDOW_SAMPLES) {
          l.copy(s).sub(p);
          const wd2 = l.lengthSq();
          l.normalize();
          const c1 = n.dot(l);
          const c2 = -l.z; // window faces -z, into the room
          if (c1 <= 0 || c2 <= 0) continue;
          if (segmentBlocked(o, s, occluders)) continue;
          const e = (1.7 * c1 * c2) / (wd2 + 0.5) / WINDOW_SAMPLES.length;
          win.x += WINDOW_COLOR.r * e;
          win.y += WINDOW_COLOR.g * e;
          win.z += WINDOW_COLOR.b * e;
        }

        // ambient, darker in the room's corners and creases
        let ao = 1;
        if (f.shell) {
          const ax = Math.abs(p.x);
          const ay = Math.abs(p.y);
          const az = Math.abs(p.z);
          const onAxis = Math.abs(n.x) > 0.5 ? 'x' : Math.abs(n.y) > 0.5 ? 'y' : 'z';
          const dEdge = onAxis === 'x' ? Math.min(ay, az) : onAxis === 'y' ? Math.min(ax, az) : Math.min(ax, ay);
          ao = 1 - 0.45 * Math.exp(-dEdge / 0.2);
        }
        const amb = 0.75 + 0.25 * n.y;

        const idx = ((ry + j) * width + (rx + i)) * 4;
        const offR = (AMBIENT.r * amb + win.x) * ao;
        const offG = (AMBIENT.g * amb + win.y) * ao;
        const offB = (AMBIENT.b * amb + win.z) * ao;
        off[idx] = offR;
        off[idx + 1] = offG;
        off[idx + 2] = offB;
        off[idx + 3] = 1;
        on[idx] = offR + lamp.x * ao;
        on[idx + 1] = offG + lamp.y * ao;
        on[idx + 2] = offB + lamp.z * ao;
        on[idx + 3] = 1;
      }
    }
  }
  return { on, off };
}

function toHalfTexture(data: Float32Array, width: number, height: number, name: string): DataTexture {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = DataUtils.toHalfFloat(data[i]!);
  const tex = new DataTexture(half, width, height, RGBAFormat, HalfFloatType);
  tex.name = name;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// live surfaces

function skyTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#15233f');
  grad.addColorStop(0.45, '#3d3f66');
  grad.addColorStop(0.72, '#9a5a62');
  grad.addColorStop(0.86, '#e8763f');
  grad.addColorStop(1, '#3a2630');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export interface PlaceholderScene {
  root: Group;
  atlases: AtlasDescriptor[];
  cameras: CamerasFile;
}

/** A live display quad. +u runs to the viewer's right, +v up, as the contract says. */
function screenQuad(root: Group, name: string, prop: string, screen: string, size: [number, number], pos: Vec3, rotY: number): void {
  const mat = new MeshBasicMaterial({ color: '#0b1a2c' });
  mat.name = `screen_${screen}`;
  const quad = new Mesh(new PlaneGeometry(size[0], size[1]), mat);
  quad.name = name;
  quad.position.set(...pos);
  quad.rotation.y = rotY;
  quad.userData.prop = prop;
  quad.userData.screen = screen;
  quad.userData.live = 1;
  root.add(quad);
}

function liveBox(name: string, prop: string, size: Vec3, color: string, pos: Vec3): Mesh {
  const mat = new MeshBasicMaterial({ color });
  mat.name = `${name}_mat`;
  const m = new Mesh(new BoxGeometry(...size), mat);
  m.name = name;
  m.position.set(...pos);
  m.userData.prop = prop;
  m.userData.live = 1;
  return m;
}

/**
 * Stand-ins for the live-prop parts named in plan/contract.md ("Named parts for
 * live props"), following its axis conventions so the prop modules run
 * unchanged on the real model: clock hands point +Y at zero rotation with +Z out
 * of the face; the drawer's pull axis is local -Z; the ball's origin is its centre.
 */
function addStandIns(root: Group): void {
  // display quads (UV0 spans the display)
  screenQuad(root, 'monitor_screen', 'monitor', 'monitor', [0.5, 0.28], [0.3015, 0.96, -2.0], Math.PI / 2);
  screenQuad(root, 'laptop_screen', 'laptop', 'laptop', [0.28, 0.175], [0.4765, 0.875, -1.57], Math.PI / 2);
  screenQuad(root, 'wall_screen_screen', 'wall_screen', 'wall_screen', [0.62, 0.3488], [0.0315, 1.35, -2.88], Math.PI / 2);
  screenQuad(root, 'phone_screen', 'phone', 'phone', [0.08, 0.169], [0.7125, 0.865, -1.0], Math.PI / 2);
  screenQuad(root, 'tv_screen', 'tv', 'tv', [0.5, 0.28125], [0.56, 1.14, -0.0415], Math.PI);
  // reaction timer: LCD on its +x side, plus the LED and the button on top
  screenQuad(root, 'timer_screen', 'reaction_timer', 'timer_lcd', [0.2, 0.05], [0.6015, 0.81, -1.23], Math.PI / 2);
  root.add(liveBox('reaction_timer__led', 'reaction_timer', [0.02, 0.006, 0.02], '#3a0b08', [0.5, 0.863, -1.17]));
  root.add(liveBox('reaction_timer__button', 'reaction_timer', [0.06, 0.012, 0.06], '#d9d2bf', [0.42, 0.866, -1.3]));

  // wall clock above the window, face toward the room (-z): local +Z out of the face
  const clock = new Group();
  clock.name = 'clock';
  clock.position.set(2.1, 2.38, -0.012);
  clock.rotation.y = Math.PI;
  clock.userData.prop = 'clock';
  const face = new Mesh(new CircleGeometry(0.13, 48), new MeshBasicMaterial({ color: '#f4ecd8' }));
  face.name = 'clock__face';
  clock.add(face);
  const hand = (name: string, len: number, width: number, color: string, z: number) => {
    const geo = new BoxGeometry(width, len, 0.002);
    geo.translate(0, len / 2 - 0.012, 0); // pivot at the centre, a short tail behind it
    const m = new Mesh(geo, new MeshBasicMaterial({ color }));
    m.name = name;
    m.position.z = z;
    clock.add(m);
  };
  hand('clock__hour', 0.07, 0.009, '#0e2238', 0.002);
  hand('clock__minute', 0.105, 0.006, '#0e2238', 0.004);
  hand('clock__second', 0.115, 0.003, '#e8763f', 0.006);
  root.add(clock);

  // basketball resting on the floor, origin at its centre
  const ball = new Mesh(new SphereGeometry(0.12, 24, 16), new MeshBasicMaterial({ color: '#c8642a' }));
  ball.name = 'basketball';
  ball.position.set(1.6, 0.12, -1.5);
  ball.userData.prop = 'basketball';
  ball.userData.live = 1;
  root.add(ball);

  // locked drawer front under the desk top; local -Z points out of the front (+x here)
  const drawer = new Group();
  drawer.name = 'drawer';
  drawer.position.set(0.86, 0.63, -1.6);
  drawer.rotation.y = -Math.PI / 2;
  drawer.userData.prop = 'drawer';
  drawer.userData.live = 1;
  const front = new Mesh(new BoxGeometry(0.5, 0.12, 0.02), new MeshBasicMaterial({ color: '#4a3220' }));
  front.name = 'drawer_front';
  const handle = new Mesh(new BoxGeometry(0.1, 0.012, 0.016), new MeshBasicMaterial({ color: '#a09a8c' }));
  handle.name = 'drawer_handle';
  handle.position.z = -0.016;
  drawer.add(front, handle);
  root.add(drawer);
}

export function buildPlaceholder(): PlaceholderScene {
  const root = new Group();
  root.name = 'placeholder_room';

  const mats = new Map<string, Material>();
  for (const [key, spec] of Object.entries(MATERIALS)) {
    const m = new MeshStandardMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness ?? 0 });
    m.name = key;
    mats.set(key, m);
  }

  const facesByAtlas: Record<AtlasId, Face[]> = { ph_shell: [], ph_furniture: [] };
  const meshes: Mesh[] = [];
  const meshFaces: Face[][] = [];
  const occluders: Aabb[] = [];

  BOXES.forEach((b, index) => {
    const size = new Vector3(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    const center = new Vector3((b.max[0] + b.min[0]) / 2, (b.max[1] + b.min[1]) / 2, (b.max[2] + b.min[2]) / 2);
    const geo = new BoxGeometry(size.x, size.y, size.z);
    const mesh = new Mesh(geo, mats.get(b.mat)!);
    mesh.name = b.name;
    mesh.position.copy(center);
    mesh.userData.atlas = b.atlas;
    if (b.prop) mesh.userData.prop = b.prop;
    root.add(mesh);
    meshes.push(mesh);
    const faces = facesOf(geo, center, index, b.atlas === 'ph_shell', TEXELS_PER_METRE[b.atlas]);
    facesByAtlas[b.atlas].push(...faces);
    meshFaces.push(faces);
    if (b.occluder) occluders.push({ min: b.min, max: b.max });
  });

  // pack each atlas, write UV1, bake both light states
  const baked = new Map<AtlasId, { width: number; height: number; on: Float32Array; off: Float32Array }>();
  for (const atlas of Object.keys(facesByAtlas) as AtlasId[]) {
    const faces = facesByAtlas[atlas];
    const width = ATLAS_WIDTH[atlas];
    const height = pack(faces, width);
    baked.set(atlas, { width, height, ...bakeAtlas(faces, width, height, occluders) });
  }
  meshes.forEach((mesh, index) => {
    const atlas = BOXES[index]!.atlas;
    const { width, height } = baked.get(atlas)!;
    const faces = meshFaces[index]!;
    const uv = mesh.geometry.getAttribute('uv');
    const uv1 = new Float32Array(uv.count * 2);
    for (let i = 0; i < uv.count; i++) {
      const f = faces[Math.floor(i / 4)]!;
      const r = f.rect;
      uv1[i * 2] = (r.x + PAD + uv.getX(i) * (r.w - 2 * PAD)) / width;
      uv1[i * 2 + 1] = (r.y + PAD + uv.getY(i) * (r.h - 2 * PAD)) / height;
    }
    mesh.geometry.setAttribute('uv1', new BufferAttribute(uv1, 2));
  });

  // window: a live sky plane behind the frame
  const sky = new Mesh(
    new PlaneGeometry(WINDOW.x1 - WINDOW.x0, WINDOW.y1 - WINDOW.y0),
    new MeshBasicMaterial({ map: skyTexture(), color: new Color(1.3, 1.3, 1.3) }),
  );
  sky.name = 'window_sky';
  sky.position.set((WINDOW.x0 + WINDOW.x1) / 2, (WINDOW.y0 + WINDOW.y1) / 2, -0.002);
  sky.rotation.y = Math.PI;
  sky.userData.live = 1;
  root.add(sky);

  // lamp bulb: live, part of the lamp prop
  const bulbMat = new MeshBasicMaterial({ color: new Color(6, 3.4, 1.5) });
  bulbMat.name = 'bulb';
  const bulb = new Mesh(new SphereGeometry(0.03, 16, 12), bulbMat);
  bulb.name = 'lamp__bulb';
  bulb.position.copy(LAMP_POS);
  bulb.userData.prop = 'lamp';
  bulb.userData.live = 1;
  root.add(bulb);

  addStandIns(root);

  const atlases: AtlasDescriptor[] = [...baked.entries()].map(([id, b]) => ({
    id,
    encoding: { name: 'linear', params: {} },
    async load(state: LightState) {
      // The 'off' maps arrive late on purpose, like a lazily fetched file.
      if (state === 'off') await new Promise((r) => setTimeout(r, 250));
      return { texture: toHalfTexture(state === 'on' ? b.on : b.off, b.width, b.height, `${id}.${state}`) };
    },
  }));

  return {
    root,
    atlases,
    cameras: {
      home: { position: [3.15, 1.6, -3.05], target: [0.95, 0.95, -0.85], fov: 50 },
      frames: {},
    },
  };
}
