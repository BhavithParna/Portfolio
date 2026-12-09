import {
  Box3,
  BufferAttribute,
  Color,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type CanvasTexture,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import type { Manifest } from '../manifest';
import { docFor, type ReadDoc } from '../reading/content';
import { PAGE_H, fontsReady, layoutDoc, resetMeasure, type Page, type Theme } from '../reading/layout';
import { pageCanvas, paintInk, paintPaper, type Gutter } from '../reading/paint';
import { READ_FOV, type Bookshelf, type ReadView } from './books';
import { effectiveFov, type CameraFrame, type Vec3 } from './camera';
import { canvasTexture, pagePlane } from './leaf';

/**
 * Reading in the room: whatever an object has to say is set on the object itself. A book opens
 * with the project on its pages (books.ts), the CV is printed on the clipboard's paper, the
 * monitor, laptop, phone and wall screen show theirs on their own glass, and everything else gets
 * a card standing beside it. The camera comes in square to the page.
 *
 * Every page is a texture while it moves (opening, turning, the camera flying in). At rest the
 * page shows blank paper and the overlay (components/room/Sheet.tsx) lays the same type over it
 * as DOM text, placed with the page's projected corners: as sharp as the screen allows, whatever
 * the canvas's pixel ratio or the grain does. Both are drawn from one layout (reading/layout.ts).
 */

export type SurfaceKind = 'book' | 'paper' | 'screen' | 'card';

export interface ReadFace {
  key: string;
  /** Pages side by side on this face (a wide screen shows two columns). */
  pages: Page[];
  /** Width of the face in layout units (height is PAGE_H), and the columns across it. */
  w: number;
  cols: 1 | 2;
  theme: Theme;
  /** Screen corners in CSS pixels: top-left, top-right, bottom-right, bottom-left. */
  corners: [number, number][];
}

export interface ReadState {
  propId: string | null;
  doc: ReadDoc | null;
  kind: SurfaceKind | null;
  /** Spread (or page) being read, and how many there are. */
  view: number;
  views: number;
  /** Open and still: the type is laid over the page. */
  resting: boolean;
  narrow: boolean;
}

export interface ReadingDeps {
  root: Object3D;
  scene: Object3D;
  camera: PerspectiveCamera;
  bookshelf: Bookshelf | null;
  manifest: Manifest;
  screens: Map<string, Mesh[]>;
  propMeshes(propId: string): Mesh[];
  /** The authored camera frame for a prop (cameras.json), if any. */
  frameFor(propId: string): CameraFrame | null;
  home(): Vector3;
  occluders: Mesh[];
  anisotropy: number;
  reducedMotion: boolean;
  flying(): boolean;
  viewport(): { w: number; h: number };
  cue(name: string, propId: string, volume?: number): void;
  wake(): void;
}

/** Objects that show their words on their own screen; the CV goes on its paper. */
const SCREENS: Record<string, string> = { monitor: 'monitor', laptop: 'laptop', phone: 'phone', wall_screen: 'wall_screen' };
const PAPER = 'cv_clipboard';

interface Surface {
  kind: SurfaceKind;
  group: Group | null;
  face: Mesh | null;
  /** Layout units across the face, and columns on it. */
  w: number;
  cols: 1 | 2;
  theme: Theme;
  appear: number;
}

const UP = new Vector3(0, 1, 0);
const _v = new Vector3();
const _p = new Vector3();

export class Reading {
  private propId: string | null = null;
  private doc: ReadDoc | null = null;
  private pages: Page[] = [];
  private surface: Surface | null = null;
  private view = 0;
  private opened = false;
  private narrow = false;
  private readonly ink = new Map<string, CanvasTexture>();
  private readonly blanks = new Map<string, CanvasTexture>();
  private readonly listeners = new Set<() => void>();
  private lastResting = false;
  /** The view whose type the overlay is showing, or -1. */
  private overlay = -1;
  private disposed = false;

  constructor(private readonly deps: ReadingDeps) {
    void fontsReady().then(() => {
      if (this.disposed) return;
      resetMeasure();
      if (this.propId && this.doc) this.relayout();
    });
  }

  readable(propId: string): boolean {
    return !!docFor(propId, this.deps.manifest);
  }

  get isOpen(): boolean {
    return !!this.propId;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch (err) {
        console.error('[room] reading listener failed', err);
      }
    }
  }

  state(): ReadState {
    return {
      propId: this.propId,
      doc: this.doc,
      kind: this.surface?.kind ?? null,
      view: this.view,
      views: this.views(),
      resting: this.resting(),
      narrow: this.narrow,
    };
  }

  private views(): number {
    const per = this.surface?.kind === 'book' || this.surface?.cols === 2 ? 2 : 1;
    return Math.max(1, Math.ceil(this.pages.length / per));
  }

  private resting(): boolean {
    if (!this.propId || !this.surface || !this.opened || this.deps.flying()) return false;
    if (this.surface.kind === 'book') return !!this.deps.bookshelf?.restingPages();
    return this.surface.appear >= 1;
  }

  /**
   * Opens `propId` for reading: sets its pages, puts them on the object, and returns the camera
   * frame to read from. `onOpened` runs once it can be read (a book: when the cover is open).
   */
  open(propId: string, view: ReadView, onOpened: () => void): CameraFrame | null {
    if (this.propId) this.close();
    const doc = docFor(propId, this.deps.manifest);
    if (!doc) return null;
    this.narrow = view.narrow;
    const shelf = this.deps.bookshelf;
    let frame: CameraFrame | null = null;
    this.propId = propId;
    this.doc = doc;
    this.view = 0;
    this.opened = false;
    if (shelf?.owns(propId)) {
      const size = shelf.pageSize(propId)!;
      this.surface = { kind: 'book', group: null, face: null, w: (PAGE_H * size.w) / size.h, cols: 1, theme: 'paper', appear: 1 };
      this.setPages();
      frame = shelf.open(propId, view, () => {
        this.opened = true;
        onOpened();
        this.notify();
      });
      // the cover opens on the first spread, in ink
      this.showMoving();
    } else {
      const built = this.build(propId, view);
      if (!built) {
        this.propId = null;
        this.doc = null;
        return null;
      }
      this.surface = built.surface;
      this.setPages();
      this.showMoving();
      frame = built.frame;
      this.opened = true;
      onOpened();
    }
    this.deps.wake();
    this.notify();
    return frame;
  }

  close(): void {
    if (!this.propId) return;
    const s = this.surface;
    if (s?.kind === 'book') {
      // the cover closes on what was showing, in ink
      this.showMoving();
      this.deps.bookshelf?.close();
    }
    if (s?.group) {
      const group = s.group;
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (m.material as MeshBasicMaterial).dispose();
      });
    }
    this.propId = null;
    this.doc = null;
    this.surface = null;
    this.opened = false;
    this.overlay = -1;
    this.lastResting = false;
    // a closing book still shows its ink for a moment: free the textures once it is shut
    const ink = [...this.ink.values()];
    this.ink.clear();
    window.setTimeout(() => ink.forEach((t) => t.dispose()), 1600);
    this.notify();
  }

  /** Next (1) or previous (-1) spread. False at either end or mid-turn. */
  turn(dir: 1 | -1): boolean {
    const s = this.surface;
    if (!s || !this.propId || !this.opened) return false;
    const next = this.view + dir;
    if (next < 0 || next >= this.views()) return false;
    if (s.kind === 'book') {
      const shelf = this.deps.bookshelf!;
      if (shelf.turning) return false;
      const L = (v: number) => this.pageTex(v * 2, 'right');
      const Rt = (v: number) => this.pageTex(v * 2 + 1, 'left');
      const cur = this.view;
      // forward: the leaf carries this right page away and brings the next left page;
      // the pages under it already show the next right page and still this left page
      const ok =
        dir === 1
          ? shelf.turn(1, Rt(cur), L(next), { left: L(cur), right: Rt(next) }, () => this.afterTurn(next))
          : shelf.turn(-1, Rt(next), L(cur), { left: L(next), right: Rt(cur) }, () => this.afterTurn(next));
      if (ok) {
        this.notify();
        this.deps.wake();
      }
      return ok;
    }
    this.view = next;
    this.overlay = -1;
    this.showMoving();
    this.deps.cue('book-page', this.propId, 0.35);
    this.notify();
    this.deps.wake();
    return true;
  }

  private afterTurn(view: number): void {
    this.view = view;
    this.overlay = -1;
    this.showMoving();
    this.notify();
  }

  /**
   * The overlay shows the type of view `view` over the pages now (-1: it shows nothing). Only
   * then do the pages go blank, so the words never blink out between the two.
   */
  setOverlay(view: number): void {
    if (view === this.overlay) return;
    this.overlay = view;
    if (view >= 0 && view === this.view && this.lastResting) this.showRest();
    else this.showMoving();
    this.deps.wake();
  }

  get moving(): boolean {
    const s = this.surface;
    return !!s && s.appear < 1;
  }

  update(dt: number): void {
    const s = this.surface;
    if (s && s.appear < 1) {
      s.appear = this.deps.reducedMotion ? 1 : Math.min(1, s.appear + dt / 0.55);
      if (s.group) {
        const k = 1 - (1 - s.appear) ** 3;
        if (s.kind === 'card') s.group.scale.set(1, Math.max(0.001, k), 1);
        for (const m of s.group.children as Mesh[]) {
          const mat = m.material as MeshBasicMaterial;
          mat.opacity = k;
          mat.transparent = k < 1;
        }
      }
    }
    const rest = this.resting();
    if (rest !== this.lastResting) {
      this.lastResting = rest;
      if (!rest) {
        this.overlay = -1;
        this.showMoving();
      }
      this.notify();
    }
  }

  /** The faces of the current view and what is set on them (no screen position). */
  facesPlan(): Omit<ReadFace, 'corners'>[] {
    const s = this.surface;
    if (!s) return [];
    if (s.kind === 'book') {
      const lp = this.pages[this.view * 2];
      const rp = this.pages[this.view * 2 + 1];
      return [
        { key: 'left', pages: lp ? [lp] : [], w: s.w, cols: 1, theme: 'paper' },
        { key: 'right', pages: rp ? [rp] : [], w: s.w, cols: 1, theme: 'paper' },
      ];
    }
    const per = s.cols;
    return [{ key: 'face', pages: this.pages.slice(this.view * per, this.view * per + per), w: s.w, cols: s.cols, theme: s.theme }];
  }

  /** The faces at rest with their projected corners (empty while anything moves). */
  faces(): ReadFace[] {
    const s = this.surface;
    if (!s || !this.lastResting) return [];
    const { w: vw, h: vh } = this.deps.viewport();
    const cam = this.deps.camera;
    const corners = (mesh: Mesh): [number, number][] | null => {
      const pos = mesh.geometry.getAttribute('position') as BufferAttribute;
      // PlaneGeometry: 0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right
      const out: [number, number][] = [];
      mesh.updateWorldMatrix(true, false);
      for (const i of [0, 1, 3, 2]) {
        _p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        _v.copy(_p).applyMatrix4(cam.matrixWorldInverse);
        if (_v.z > -cam.near) return null;
        _p.project(cam);
        out.push([((_p.x + 1) / 2) * vw, ((1 - _p.y) / 2) * vh]);
      }
      return out;
    };
    if (s.kind === 'book') {
      const pages = this.deps.bookshelf?.restingPages();
      if (!pages) return [];
      const l = corners(pages.left);
      const r = corners(pages.right);
      const out: ReadFace[] = [];
      const lp = this.pages[this.view * 2];
      const rp = this.pages[this.view * 2 + 1];
      if (l) out.push({ key: 'left', pages: lp ? [lp] : [], w: s.w, cols: 1, theme: 'paper', corners: l });
      if (r) out.push({ key: 'right', pages: rp ? [rp] : [], w: s.w, cols: 1, theme: 'paper', corners: r });
      return out;
    }
    if (!s.face) return [];
    const c = corners(s.face);
    if (!c) return [];
    const per = s.cols;
    return [{ key: 'face', pages: this.pages.slice(this.view * per, this.view * per + per), w: s.w, cols: s.cols, theme: s.theme, corners: c }];
  }

  dispose(): void {
    this.disposed = true;
    this.close();
    for (const t of this.blanks.values()) t.dispose();
    this.blanks.clear();
    this.listeners.clear();
  }

  // --- pages and their textures ----------------------------------------------------------------

  private setPages(): void {
    const s = this.surface;
    if (!s || !this.doc) return;
    const colW = s.cols === 2 ? s.w / 2 : s.w;
    const scale = s.kind === 'screen' ? (s.cols === 2 ? 1.12 : 1.02) : s.kind === 'paper' ? 0.9 : 1;
    this.pages = layoutDoc(this.doc, { w: colW, scale, twoUp: s.kind === 'book' || s.cols === 2, folio: s.kind === 'book' });
  }

  private relayout(): void {
    for (const t of this.ink.values()) t.dispose();
    this.ink.clear();
    this.setPages();
    this.view = Math.min(this.view, this.views() - 1);
    this.overlay = -1;
    this.showMoving();
    this.notify();
  }

  /** A book page's texture in ink (blank paper past the last page). */
  private pageTex(i: number, gutter: Gutter): Texture {
    const s = this.surface!;
    const page = this.pages[i];
    if (!page) return this.blank(s.theme, gutter, s.w);
    const key = `p${i}`;
    let t = this.ink.get(key);
    if (!t) {
      const { canvas, g, scale } = pageCanvas(s.w);
      const draw = () => {
        paintPaper(g, canvas.width, canvas.height, s.theme, gutter);
        paintInk(g, page, s.theme, scale, 0, () => {
          draw();
          if (t) t.needsUpdate = true;
          this.deps.wake();
        });
      };
      draw();
      t = canvasTexture(canvas, this.deps.anisotropy);
      this.ink.set(key, t);
    }
    return t;
  }

  /** A surface's view `v` in ink (one face, one or two columns). */
  private faceTex(v: number): Texture {
    const s = this.surface!;
    const key = `f${v}`;
    let t = this.ink.get(key);
    if (!t) {
      const { canvas, g, scale } = pageCanvas(s.w);
      const per = s.cols;
      const draw = () => {
        paintPaper(g, canvas.width, canvas.height, s.theme, 'none');
        for (let c = 0; c < per; c++) {
          const page = this.pages[v * per + c];
          if (!page) continue;
          paintInk(g, page, s.theme, scale, (c * s.w) / per, () => {
            draw();
            if (t) t.needsUpdate = true;
            this.deps.wake();
          });
        }
      };
      draw();
      t = canvasTexture(canvas, this.deps.anisotropy);
      this.ink.set(key, t);
    }
    return t;
  }

  private blank(theme: Theme, gutter: Gutter, w: number): Texture {
    const key = `${theme}|${gutter}|${Math.round(w)}`;
    let t = this.blanks.get(key);
    if (!t) {
      const { canvas, g } = pageCanvas(w);
      paintPaper(g, canvas.width, canvas.height, theme, gutter);
      t = canvasTexture(canvas, this.deps.anisotropy);
      this.blanks.set(key, t);
    }
    return t;
  }

  /** Ink on the pages (while they move, or are seen from afar). */
  private showMoving(): void {
    const s = this.surface;
    if (!s) return;
    if (s.kind === 'book') this.deps.bookshelf?.setPages(this.pageTex(this.view * 2, 'right'), this.pageTex(this.view * 2 + 1, 'left'));
    else if (s.face) setMap(s.face, this.faceTex(this.view));
  }

  /** Blank paper under the type laid over it. */
  private showRest(): void {
    const s = this.surface;
    if (!s || !this.lastResting || this.overlay !== this.view) return;
    if (s.kind === 'book') this.deps.bookshelf?.setPages(this.blank('paper', 'right', s.w), this.blank('paper', 'left', s.w));
    else if (s.face) setMap(s.face, this.blank(s.theme, 'none', s.w));
  }

  // --- surfaces other than books -------------------------------------------------------------

  private build(propId: string, view: ReadView): { surface: Surface; frame: CameraFrame } | null {
    const screenId = SCREENS[propId];
    const screen = screenId ? this.deps.screens.get(screenId)?.[0] : undefined;
    if (screen) {
      const plane = fitPlane([screen], this.viewerFor(propId));
      if (plane) return this.flat(plane, 'screen', view, 0.025, 0.0015);
    }
    if (propId === PAPER) {
      const meshes = this.deps.propMeshes(propId);
      const paper = meshes.find((m) => /paper/i.test(materialName(m))) ?? largestFlat(meshes);
      const plane = paper ? fitPlane([paper], this.viewerFor(propId)) : null;
      // the clip holds the top of the sheet
      if (plane) return this.flat(plane, 'paper', view, 0.012, 0.0012);
    }
    return this.card(propId, view);
  }

  private viewerFor(propId: string): Vector3 {
    const f = this.deps.frameFor(propId);
    return f ? new Vector3(...f.position) : this.deps.home();
  }

  /** Type on a flat part of the object: a screen's glass, the clipboard's sheet. */
  private flat(plane: Plane, kind: 'paper' | 'screen', view: ReadView, inset: number, proud: number, topCut = 0): { surface: Surface; frame: CameraFrame } {
    const w = plane.w * (1 - 2 * inset);
    const h = plane.h * (1 - 2 * inset - topCut);
    const centre = plane.centre.clone().addScaledVector(plane.normal, proud).addScaledVector(plane.up, (-topCut * plane.h) / 2);
    const theme: Theme = kind === 'screen' ? 'screen' : 'paper';
    const aspect = w / h;
    const cols: 1 | 2 = kind === 'screen' && aspect > 1.25 ? 2 : 1;
    const group = new Group();
    group.name = 'reading_surface';
    const face = pagePlane(w, h, null, theme === 'screen' ? 1.15 : undefined);
    (face.material as MeshBasicMaterial).transparent = true;
    (face.material as MeshBasicMaterial).opacity = 0;
    group.add(face);
    group.position.copy(centre);
    group.quaternion.copy(basis(plane.right, plane.up, plane.normal));
    this.deps.scene.add(group);
    const surface: Surface = { kind, group, face, w: PAGE_H * aspect, cols, theme, appear: this.deps.reducedMotion ? 1 : 0 };
    return { surface, frame: this.frameFor(centre, plane.normal, plane.up, w, h, view) };
  }

  /**
   * A card beside the object: the object on the left of the picture, the card on the right,
   * held between the reader and the object (so nothing in the room stands in front of it).
   */
  private card(propId: string, view: ReadView): { surface: Surface; frame: CameraFrame } | null {
    const meshes = this.deps.propMeshes(propId);
    if (!meshes.length) return null;
    const box = new Box3();
    for (const m of meshes) box.union(new Box3().setFromObject(m));
    const size = box.getSize(new Vector3());
    const centre = box.getCenter(new Vector3());
    const eye = this.viewerFor(propId);
    const look = centre.clone().sub(eye);
    // level-ish: the reader looks a little down at it
    const flat = Math.hypot(look.x, look.z) || 1;
    look.y = Math.max(-0.45 * flat, Math.min(0.1 * flat, look.y));
    if (look.lengthSq() < 1e-6) look.set(0, -0.2, -1);
    look.normalize();
    const right = new Vector3().crossVectors(look, UP).normalize();
    const upC = new Vector3().crossVectors(right, look).normalize();

    const vfov = (effectiveFov(READ_FOV, view.aspect) * Math.PI) / 180;
    const tv = Math.tan(vfov / 2);
    const th = tv * view.aspect;
    const radius = Math.max(0.04, size.length() / 2);
    // the object fills the left part of the picture (all of it, above a sheet, on a narrow screen)
    const sideShare = view.narrow ? 0 : 0.42;
    const d = Math.max(radius / (th * (view.narrow ? 0.8 : 0.4)), radius / (tv * (view.narrow ? 0.4 : 0.7)), 0.32);
    const C = centre.clone().addScaledVector(look, -d);
    const T = centre.clone().addScaledVector(right, sideShare * d * th);
    if (view.narrow) T.addScaledVector(upC, -0.5 * d * tv);
    const frame: CameraFrame = { position: C.toArray() as Vec3, target: T.toArray() as Vec3, fov: READ_FOV };

    const fwd = T.clone().sub(C).normalize();
    const rC = new Vector3().crossVectors(fwd, UP).normalize();
    const uC = new Vector3().crossVectors(rC, fwd).normalize();
    const dc = d * 0.62;
    let cardH = 2 * dc * tv * (view.narrow ? 0.4 : 0.74);
    let cardW = cardH * 0.74;
    const maxW = 2 * dc * th * (view.narrow ? 0.5 : 0.44);
    if (cardW > maxW) {
      cardW = maxW;
      cardH = cardW / 0.74;
    }
    const cardC = C.clone()
      .addScaledVector(fwd, dc)
      .addScaledVector(rC, (view.narrow ? 0 : 0.47) * dc * th)
      .addScaledVector(uC, (view.narrow ? 0.45 : 0.02) * dc * tv);
    const n = fwd.clone().negate();

    const group = new Group();
    group.name = 'reading_surface';
    const back = new Mesh(new PlaneGeometry(cardW * 1.025, cardH * 1.018), new MeshBasicMaterial({ color: new Color('#3b2d20'), side: DoubleSide, transparent: true, opacity: 0 }));
    back.position.set(0, cardH / 2, -0.0012 * (dc / 0.3));
    back.raycast = () => undefined;
    const face = pagePlane(cardW, cardH, null);
    face.position.set(0, cardH / 2, 0);
    (face.material as MeshBasicMaterial).transparent = true;
    (face.material as MeshBasicMaterial).opacity = 0;
    group.add(back, face);
    // the group's origin is the card's foot: it rises from there
    group.position.copy(cardC).addScaledVector(uC, -cardH / 2);
    group.quaternion.copy(basis(rC, uC, n));
    this.deps.scene.add(group);
    const surface: Surface = { kind: 'card', group, face, w: PAGE_H * (cardW / cardH), cols: 1, theme: 'paper', appear: this.deps.reducedMotion ? 1 : 0 };
    return { surface, frame };
  }

  /** A frame square to a surface (`normal` toward the reader) that fills most of the picture. */
  private frameFor(centre: Vector3, normal: Vector3, up: Vector3, w: number, h: number, view: ReadView): CameraFrame {
    const vfov = (effectiveFov(READ_FOV, view.aspect) * Math.PI) / 180;
    const tv = Math.tan(vfov / 2);
    const th = tv * view.aspect;
    const fillW = view.narrow ? 0.92 : 0.78;
    const fillH = view.narrow ? 0.36 : 0.7;
    const d = Math.max(w / (2 * th * fillW), h / (2 * tv * fillH), 0.16);
    const C = centre.clone().addScaledVector(normal, d);
    const upV = up.clone().addScaledVector(normal, -up.dot(normal)).normalize();
    const shift = view.narrow ? -0.4 : 0.04;
    const T = centre.clone().addScaledVector(upV, shift * d * tv);
    return { position: C.toArray() as Vec3, target: T.toArray() as Vec3, fov: READ_FOV };
  }
}

// --- helpers ----------------------------------------------------------------------------------

interface Plane {
  centre: Vector3;
  normal: Vector3;
  up: Vector3;
  right: Vector3;
  w: number;
  h: number;
}

function materialName(m: Mesh): string {
  const mat = Array.isArray(m.material) ? m.material[0] : m.material;
  return mat?.name ?? '';
}

function worldPoints(m: Mesh, max = 4000): Vector3[] {
  const pos = m.geometry.getAttribute('position');
  if (!pos) return [];
  m.updateWorldMatrix(true, false);
  const step = Math.max(1, Math.floor(pos.count / max));
  const out: Vector3[] = [];
  for (let i = 0; i < pos.count; i += step) out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  return out;
}

function areaNormal(m: Mesh): Vector3 {
  const g = m.geometry;
  const pos = g.getAttribute('position');
  const idx = g.getIndex();
  const n = new Vector3();
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const count = idx ? idx.count : pos.count;
  const step = Math.max(3, Math.floor(count / 3 / 3000) * 3);
  for (let i = 0; i + 2 < count; i += step) {
    const ia = idx ? idx.getX(i) : i;
    const ib = idx ? idx.getX(i + 1) : i + 1;
    const ic = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib);
    c.fromBufferAttribute(pos, ic);
    const tri = b.sub(a).cross(c.sub(a));
    // fold every face onto one side so a two-sided sheet does not cancel out
    if (n.lengthSq() > 0 && tri.dot(n) < 0) tri.negate();
    n.add(tri);
  }
  return n.transformDirection(m.matrixWorld).normalize();
}

/** The flat sheet or glass of a mesh: its plane, facing `viewer`. */
function fitPlane(meshes: Mesh[], viewer: Vector3): Plane | null {
  const pts = meshes.flatMap((m) => worldPoints(m));
  if (pts.length < 3) return null;
  const centre = new Vector3();
  for (const p of pts) centre.add(p);
  centre.divideScalar(pts.length);
  const normal = areaNormal(meshes[0]!);
  if (!(normal.lengthSq() > 0.5)) return null;
  if (normal.dot(viewer.clone().sub(centre)) < 0) normal.negate();
  let up = UP.clone().addScaledVector(normal, -UP.dot(normal));
  if (up.lengthSq() < 0.05) {
    // lying flat: "up" is away from the viewer
    up = centre.clone().sub(viewer).setY(0);
    up.addScaledVector(normal, -up.dot(normal));
  }
  up.normalize();
  const right = new Vector3().crossVectors(up, normal).normalize();
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    _v.copy(p).sub(centre);
    const x = _v.dot(right);
    const y = _v.dot(up);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
    z1 = Math.max(z1, _v.dot(normal));
  }
  const c = centre.clone().addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2).addScaledVector(normal, z1);
  return { centre: c, normal, up, right, w: x1 - x0, h: y1 - y0 };
}

function largestFlat(meshes: Mesh[]): Mesh | null {
  let best: Mesh | null = null;
  let score = -1;
  for (const m of meshes) {
    const s = new Box3().setFromObject(m).getSize(new Vector3());
    const dims = [s.x, s.y, s.z].sort((a, b) => a - b);
    const flatness = dims[2]! * dims[1]! * (1 - dims[0]! / Math.max(1e-6, dims[1]!));
    if (flatness > score) {
      score = flatness;
      best = m;
    }
  }
  return best;
}

function basis(x: Vector3, y: Vector3, z: Vector3): Quaternion {
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

function setMap(mesh: Mesh, map: Texture | null): void {
  const m = mesh.material as MeshBasicMaterial;
  if (m.map === map) return;
  m.map = map;
  m.needsUpdate = true;
}
