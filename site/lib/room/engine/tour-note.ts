import {
  Box3,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Vector3,
  type Object3D,
} from "three";
import { INK, fontCss } from "../reading/layout";
import { paintPaper } from "../reading/paint";
import { effectiveFov, type CameraFrame } from "./camera";
import { canvasTexture, pagePlane } from "./leaf";
import type { TourHint } from "../tour";
import {
  clearSight,
  frameFault,
  placeNote,
  solveFrame,
  solveLog,
  type Placement,
  type Probe,
  type Sight,
} from "./notes";

/**
 * The guided tour's note (components/room/Tour.tsx): at each stop, a small paper card in the room
 * beside the object, pinned to the wall when the object is on or against one, standing on the
 * desk beside it otherwise, with the stop's title and one sentence, pencil dots for the progress
 * and hand-drawn "back" / "next" marks in its bottom corners.
 *
 * Built from the reading's pieces so it looks like the props' own notes: where it goes and where
 * the camera stands come from notes.ts (placeNote, solveFrame: flush on a real surface, clear of
 * everything, in sight, and a camera pose clear of geometry); the paper is reading/paint.ts on a
 * leaf.ts page plane, the type the reading's faces. The words are painted into the texture at
 * several times their size on screen (mipmapped, anisotropic) so they stay crisp at rest.
 */

export interface TourNoteText {
  title: string;
  text: string;
  index: number;
  count: number;
}

export interface TourNoteDeps {
  scene: Object3D;
  camera: PerspectiveCamera;
  probe: Probe;
  /** The prop's box and meshes (null when it is not in the room). */
  object(propId: string): { box: Box3; meshes: Mesh[] } | null;
  /** The authored camera frame (cameras.json) for a frame id. */
  frameFor(frameId: string): CameraFrame | null;
  aspect(): number;
  viewport(): { w: number; h: number };
  anisotropy: number;
  reducedMotion: boolean;
  wake(): void;
  onFrame(cb: () => void): () => void;
}

export type NoteHit = "next" | "back" | "note" | null;

/** A 13 x 10 cm card. */
const NOTE_W = 0.13;
const NOTE_H = 0.1;
/** Texture size: about five times the card's size on screen at rest. */
const TEX_W = 1300;
const TEX_H = 1000;
const FOV = 36;
const UP = new Vector3(0, 1, 0);

/** A stop's own note spot (tour.ts hints): flat on a wall or frame, or standing on the desk leaning back a little. */
function fixedSpot(n: NonNullable<TourHint["note"]>, h: number): Placement {
  const level = new Vector3(n.facing[0], 0, n.facing[2]).normalize();
  const lean = n.mount === "desk" ? 0.2 : 0;
  const normal = level.clone().multiplyScalar(Math.cos(lean)).addScaledVector(UP, Math.sin(lean)).normalize();
  const up = UP.clone().addScaledVector(normal, -normal.dot(UP)).normalize();
  const right = new Vector3().crossVectors(up, normal).normalize();
  const centre = new Vector3(...n.at);
  if (n.mount === "desk") centre.addScaledVector(up, h / 2 + 0.002).addScaledVector(normal, 0.002);
  return { centre, normal, up, right, mount: n.mount === "desk" ? "desk" : "wall", side: 1 };
}

/** Tooling: how tall the card stands on screen from `frame`, in pixels. */
function cardHeightPx(frame: CameraFrame, corners: Vector3[], aspect: number, viewH: number): number {
  const cam = new PerspectiveCamera(effectiveFov(frame.fov, aspect), aspect, 0.03, 60);
  cam.position.set(...frame.position);
  cam.lookAt(...frame.target);
  cam.updateMatrixWorld(true);
  const ys = corners.map((c) => c.clone().project(cam).y);
  return ((Math.max(...ys) - Math.min(...ys)) / 2) * viewH;
}

/** Regions of the card in texture pixels: [x0, y0, x1, y1]. */
type Rect = [number, number, number, number];

function basis(x: Vector3, y: Vector3, z: Vector3): Quaternion {
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

/** Seeded wobble: the same stroke each time a card is drawn. */
function wobble(seed: number): () => number {
  let s = seed * 9301 + 49297;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > max && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** A pencil line through `pts`, a little unsteady. */
function pencil(g: CanvasRenderingContext2D, pts: [number, number][], rnd: () => number, width: number): void {
  g.lineWidth = width;
  g.lineCap = "round";
  g.lineJoin = "round";
  for (let pass = 0; pass < 2; pass++) {
    g.globalAlpha = pass ? 0.45 : 0.9;
    g.beginPath();
    pts.forEach(([x, y], i) => {
      const jx = x + rnd() * 3;
      const jy = y + rnd() * 3;
      if (i) g.lineTo(jx, jy);
      else g.moveTo(jx, jy);
    });
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** Paints the card; returns where the back and next marks are. */
function paintCard(
  g: CanvasRenderingContext2D,
  t: TourNoteText,
  mount: Placement["mount"],
): { back: Rect | null; next: Rect } {
  const c = INK.paper;
  const rnd = wobble(t.index + 7);
  paintPaper(g, TEX_W, TEX_H, "paper", "none");
  // a strip of tape holds it to the wall
  if (mount === "wall") {
    g.save();
    g.translate(TEX_W / 2, 18);
    g.rotate(-0.04);
    g.fillStyle = "rgba(236, 226, 196, 0.72)";
    g.fillRect(-150, -26, 300, 64);
    g.fillStyle = "rgba(120, 100, 70, 0.10)";
    g.fillRect(-150, 30, 300, 8);
    g.restore();
  }
  const M = 86;
  const maxW = TEX_W - 2 * M;
  g.textBaseline = "alphabetic";
  g.fillStyle = c.ink;
  let size = 124;
  g.font = fontCss("serifMedium", size);
  while (g.measureText(t.title).width > maxW && size > 72) {
    size -= 4;
    g.font = fontCss("serifMedium", size);
  }
  let y = M + 110;
  g.fillText(t.title, M, y);

  // the sentence: as large as fits in three lines
  let body = 84;
  let lines: string[] = [];
  for (; body >= 56; body -= 4) {
    g.font = fontCss("serif", body);
    lines = wrap(g, t.text, maxW);
    if (lines.length <= 3) break;
  }
  g.fillStyle = c.ink;
  y += body * 0.3 + 30;
  for (const l of lines) {
    y += body * 1.28;
    g.fillText(l, M, y);
  }

  // the foot: pencil dots on the left, back / next on the right
  const footY = TEX_H - 92;
  g.strokeStyle = c.soft;
  g.fillStyle = c.soft;
  for (let i = 0; i < t.count; i++) {
    const x = M + 10 + i * 44;
    const r = i === t.index ? 14 : 10;
    g.beginPath();
    g.arc(x + rnd() * 2, footY - 14 + rnd() * 2, r, 0, Math.PI * 2);
    g.lineWidth = 3.5;
    if (i <= t.index) {
      g.globalAlpha = i === t.index ? 0.95 : 0.55;
      g.fill();
    } else {
      g.globalAlpha = 0.6;
      g.stroke();
    }
  }
  g.globalAlpha = 1;

  const last = t.index === t.count - 1;
  g.font = fontCss("sans", 66);
  const nextLabel = last ? "done" : "next";
  const nw = g.measureText(nextLabel).width;
  const arrowW = 84;
  const nx1 = TEX_W - M;
  const nx0 = nx1 - nw - 18 - arrowW;
  g.fillStyle = c.accent;
  g.strokeStyle = c.accent;
  g.fillText(nextLabel, nx0, footY);
  // the arrow, drawn
  const ay = footY - 17;
  pencil(
    g,
    [
      [nx1 - arrowW, ay],
      [nx1 - arrowW * 0.45, ay + 1],
      [nx1, ay],
    ],
    rnd,
    5,
  );
  pencil(
    g,
    [
      [nx1 - 20, ay - 15],
      [nx1, ay],
      [nx1 - 21, ay + 14],
    ],
    rnd,
    5,
  );
  // underlined by hand
  pencil(
    g,
    [
      [nx0 - 4, footY + 16],
      [(nx0 + nx1) / 2, footY + 13],
      [nx1 - 4, footY + 18],
    ],
    rnd,
    3,
  );
  const next: Rect = [nx0 - 40, footY - 80, TEX_W, TEX_H];

  let back: Rect | null = null;
  if (t.index > 0) {
    const bw = g.measureText("back").width;
    const bx1 = nx0 - 70;
    const bx0 = bx1 - bw - 18 - 46;
    g.fillStyle = c.soft;
    g.strokeStyle = c.soft;
    g.fillText("back", bx0 + 46 + 18, footY);
    pencil(
      g,
      [
        [bx0 + 46, ay],
        [bx0, ay + 1],
      ],
      rnd,
      4,
    );
    pencil(
      g,
      [
        [bx0 + 15, ay - 11],
        [bx0, ay],
        [bx0 + 15, ay + 11],
      ],
      rnd,
      4,
    );
    back = [bx0 - 30, footY - 80, bx1 + 30, TEX_H];
  }
  return { back, next };
}

export class TourNote {
  private group: Group | null = null;
  private face: Mesh | null = null;
  private edge: Mesh | null = null;
  private texture: CanvasTexture | null = null;
  private regions: { back: Rect | null; next: Rect } | null = null;
  private appear = 0;
  private goal = 0;
  private last = 0;
  private readonly offFrame: () => void;
  private readonly _p = new Vector3();
  /** Tooling: how the last card was set down and whether a view of it was found. */
  private w = NOTE_W;
  private h = NOTE_H;
  info: {
    mount: Placement["mount"] | "none";
    view: "solved" | "authored";
    faults?: Record<string, number>;
    cardPx?: number;
  } = { mount: "none", view: "authored" };

  constructor(private readonly deps: TourNoteDeps) {
    this.offFrame = deps.onFrame(() => this.step());
  }

  /**
   * Sets the card down beside `stop.anchor` (hidden until reveal) and returns the camera frame
   * that shows the card and the whole object, or the stop's own frame when nothing passes.
   */
  place(stop: { anchor: string; frame: string; hint?: TourHint }, text: TourNoteText): CameraFrame | null {
    this.remove();
    const d = this.deps;
    const hint = stop.hint ?? {};
    const authored = d.frameFor(stop.frame) ?? d.frameFor(stop.anchor);
    const object = d.object(stop.anchor);
    this.info = { mount: "none", view: "authored" };
    if (!object || !authored) return authored;
    this.w = hint.size ?? NOTE_W;
    this.h = this.w * (NOTE_H / NOTE_W);
    const { w, h } = this;
    const eye = new Vector3(...authored.position);
    const centre = object.box.getCenter(new Vector3());
    let spot = hint.note ? fixedSpot(hint.note, h) : placeNote(object, eye, w, h, d.probe);
    if (!spot) spot = this.inAir(eye, centre);
    if (!spot) return authored;
    this.info.mount = spot.mount;

    // the card: paper face, a darker edge just behind it
    const { canvas, g } = this.canvas();
    this.regions = paintCard(g, text, spot.mount);
    this.texture = canvasTexture(canvas, d.anisotropy);
    const group = new Group();
    group.name = "tour_note";
    const edge = new Mesh(
      new PlaneGeometry(w * 1.02, h * 1.025),
      new MeshBasicMaterial({ color: new Color("#3b2d20"), side: DoubleSide, transparent: true, opacity: 0 }),
    );
    edge.position.z = -0.0006;
    edge.raycast = () => undefined;
    const face = pagePlane(w, h, this.texture);
    const fm = face.material as MeshBasicMaterial;
    fm.transparent = true;
    fm.opacity = 0;
    group.add(edge, face);
    group.position.copy(spot.centre);
    group.quaternion.copy(basis(spot.right, spot.up, spot.normal));
    // set down by hand: never quite square
    group.rotateZ((spot.side === 1 ? -1 : 1) * 0.02);
    d.scene.add(group);
    this.group = group;
    this.face = face;
    this.edge = edge;
    this.appear = 0;
    this.goal = 0;

    // what the camera must show whole: the aimed meshes (or the prop) and the card
    const aimBox = new Box3();
    const aimMeshes: Mesh[] = [];
    if (hint.aim?.length) {
      d.scene.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh && hint.aim!.some((n) => m.name.startsWith(n))) aimMeshes.push(m);
      });
    }
    for (const m of aimMeshes) aimBox.union(new Box3().setFromObject(m));
    if (aimBox.isEmpty()) aimBox.copy(object.box);
    const corners = (b: Box3) => {
      const out: Vector3[] = [];
      for (const x of [b.min.x, b.max.x])
        for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) out.push(new Vector3(x, y, z));
      return out;
    };
    const cardAt = (a: number, b: number) =>
      spot.centre
        .clone()
        .addScaledVector(spot.right, a * w)
        .addScaledVector(spot.up, b * h)
        .addScaledVector(spot.normal, 0.004);
    const cardCorners = [cardAt(-0.5, -0.5), cardAt(0.5, -0.5), cardAt(-0.5, 0.5), cardAt(0.5, 0.5)];
    const fitPts = [...corners(aimBox), ...cardCorners];
    const all = new Box3().setFromPoints(fitPts);
    const target = all.getCenter(new Vector3());

    // the whole card in sight (a grid across it: a pen or a lamp arm must not cross it), and the
    // object's middle and top with it
    const notePts: Vector3[] = [];
    for (const a of [-0.47, -0.16, 0.16, 0.47]) for (const b of [-0.47, 0, 0.47]) notePts.push(cardAt(a, b));
    // (on the object's near face: its middle may be a window's mullion or behind a book's spine)
    const aimC = aimBox.getCenter(new Vector3());
    const aimHalf = aimBox.getSize(new Vector3()).multiplyScalar(0.5);
    const own = new Set<Object3D>([...object.meshes, ...aimMeshes]);
    const sight = (frame?: CameraFrame): Sight => {
      const toCam = frame ? new Vector3(...frame.position).sub(aimC).normalize() : new Vector3();
      const out = Math.abs(toCam.x) * aimHalf.x + Math.abs(toCam.y) * aimHalf.y + Math.abs(toCam.z) * aimHalf.z + 0.01;
      const face = aimC.clone().addScaledVector(toCam, out);
      return { points: [...notePts, face, face.clone().setY(face.y + aimHalf.y * 0.4)], own, need: 1 };
    };

    // distance: everything inside the picture, clear of the top bar and the footer
    const aspect = d.aspect();
    const fov = hint.fov ?? FOV;
    const tv = Math.tan((effectiveFov(fov, aspect) * Math.PI) / 360);
    const fit = (dir: Vector3): number => {
      const r = new Vector3().crossVectors(UP, dir).normalize();
      const u = new Vector3().crossVectors(dir, r).normalize();
      let dist = 0;
      for (const p of fitPts) {
        const o = p.clone().sub(target);
        const z = o.dot(dir);
        dist = Math.max(dist, z + Math.abs(o.dot(r)) / (tv * aspect * 0.88), z + Math.abs(o.dot(u)) / (tv * 0.8));
      }
      // never so close that the card fills more than half the picture
      return Math.max(dist, h / (2 * tv * 0.5));
    };
    const make = (dir: Vector3, scale: number): CameraFrame => ({
      position: target
        .clone()
        .addScaledVector(dir, fit(dir) * scale)
        .toArray() as [number, number, number],
      target: target.toArray() as [number, number, number],
      fov,
    });
    // from where the stop's own frame looks, turned toward the card's face so it reads square-ish
    const from = hint.from
      ? new Vector3(...hint.from).normalize()
      : eye
          .clone()
          .sub(new Vector3(...authored.target))
          .normalize();
    const dir0 = from.dot(spot.normal) > 0.8 ? from : from.clone().lerp(spot.normal, 0.4).normalize();
    const turns = { yaw: [0, 0.1, -0.1, 0.22, -0.22], pitch: [0, 0.08, -0.08], scale: [1, 1.1, 1.25] };
    const solved = solveFrame(dir0, make, aspect, sight, d.probe, turns);
    const chosen = solved ?? authored;
    const first = solved ? null : frameFault(make(dir0, 1), aspect, sight(make(dir0, 1)), d.probe);
    this.info = {
      ...this.info,
      view: solved ? "solved" : "authored",
      faults: { ...solveLog, ...(first ? { [first]: 0 } : {}) },
      cardPx: Math.round(cardHeightPx(chosen, cardCorners, aspect, d.viewport().h)),
    };
    return chosen;
  }

  /** Tooling: the first solid hit along a ray (for authoring the stops' note spots). */
  ray(
    from: [number, number, number],
    dir: [number, number, number],
  ): { point: number[]; normal: number[] | null; name: string } | null {
    const rc = new Raycaster(new Vector3(...from), new Vector3(...dir).normalize(), 0, 5);
    const hit = rc.intersectObjects(this.deps.probe.solids, false)[0];
    if (!hit) return null;
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
    const r = (v: Vector3) => v.toArray().map((x) => +x.toFixed(3));
    return { point: r(hit.point), normal: n && r(n), name: hit.object.name };
  }

  private inAir(eye: Vector3, centre: Vector3): Placement | null {
    const look = centre.clone().sub(eye);
    const len = look.length();
    if (len < 0.2) return null;
    look.divideScalar(len);
    const right = new Vector3().crossVectors(look, UP).normalize();
    const p = eye
      .clone()
      .addScaledVector(look, Math.min(0.55, len * 0.6))
      .addScaledVector(right, 0.12);
    if (!clearSight(this.deps.probe, eye, p, new Set())) return null;
    const n = eye.clone().sub(p).setY(0).normalize();
    const r = new Vector3().crossVectors(UP, n).normalize();
    return { centre: p, normal: n, up: UP.clone(), right: r, mount: "air", side: 1 };
  }

  private canvas(): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
    const canvas = document.createElement("canvas");
    canvas.width = TEX_W;
    canvas.height = TEX_H;
    return { canvas, g: canvas.getContext("2d")! };
  }

  /** The camera has arrived: the card comes up. */
  reveal(): void {
    this.goal = 1;
    if (this.deps.reducedMotion) this.appear = 1;
    this.last = performance.now();
    this.apply();
    this.deps.wake();
  }

  hide(): void {
    if (!this.group) return;
    this.goal = 0;
    this.last = performance.now();
    if (this.deps.reducedMotion) this.remove();
    this.deps.wake();
  }

  private step(): void {
    if (!this.group || this.appear === this.goal) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const rate = this.goal > this.appear ? 1 / 0.35 : 1 / 0.2;
    this.appear = this.goal > this.appear ? Math.min(1, this.appear + dt * rate) : Math.max(0, this.appear - dt * rate);
    this.apply();
    if (this.appear === 0 && this.goal === 0) this.remove();
    else this.deps.wake();
  }

  private apply(): void {
    if (!this.face || !this.edge || !this.group) return;
    const k = this.appear;
    (this.face.material as MeshBasicMaterial).opacity = k;
    (this.edge.material as MeshBasicMaterial).opacity = k * 0.9;
    const s = 0.96 + 0.04 * k;
    this.group.scale.set(s, s, 1);
  }

  /** What is under a point of the canvas (CSS pixels from its top-left): a mark on the card, the card, or nothing. */
  hit(x: number, y: number): NoteHit {
    if (!this.face || !this.regions || this.appear < 0.5) return null;
    const inside = (r: Rect) => this.contains(r, x, y);
    if (this.regions.back && inside(this.regions.back)) return "back";
    if (inside(this.regions.next)) return "next";
    if (inside([0, 0, TEX_W, TEX_H])) return "note";
    return null;
  }

  private contains(r: Rect, x: number, y: number): boolean {
    const face = this.face!;
    const { w, h } = this.deps.viewport();
    face.updateWorldMatrix(true, false);
    const cam = this.deps.camera;
    const pts = [
      [r[0], r[1]],
      [r[2], r[1]],
      [r[2], r[3]],
      [r[0], r[3]],
    ].map(([u, v]) => {
      this._p
        .set((u! / TEX_W - 0.5) * this.w, (0.5 - v! / TEX_H) * this.h, 0)
        .applyMatrix4(face.matrixWorld)
        .project(cam);
      return [((this._p.x + 1) / 2) * w, ((1 - this._p.y) / 2) * h] as const;
    });
    // inside the projected quad (convex): same side of every edge
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[(i + 1) % 4]!;
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (cross === 0) continue;
      const s = Math.sign(cross);
      if (sign && s !== sign) return false;
      sign = s;
    }
    return true;
  }

  private remove(): void {
    if (this.group) {
      this.group.removeFromParent();
      for (const m of [this.face, this.edge]) {
        if (!m) continue;
        m.geometry.dispose();
        (m.material as MeshBasicMaterial).dispose();
      }
    }
    this.texture?.dispose();
    this.group = this.face = this.edge = null;
    this.texture = null;
    this.regions = null;
    this.appear = this.goal = 0;
  }

  dispose(): void {
    this.offFrame();
    this.remove();
  }
}
