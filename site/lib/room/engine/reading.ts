import {
  Box3,
  BufferAttribute,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
  type CanvasTexture,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
} from "three";
import type { Manifest } from "../manifest";
import { docFor, noteFor, type PropNote, type ReadDoc } from "../reading/content";
import { PAGE_H, fontsReady, layoutDoc, resetMeasure, type Page, type Theme } from "../reading/layout";
import { pageCanvas, pageImage, paintInk, paintPaper, type Gutter } from "../reading/paint";
import { READ_FOV, type Bookshelf, type ReadView } from "./books";
import { effectiveFov, type CameraFrame, type Vec3 } from "./camera";
import { canvasTexture, pagePlane } from "./leaf";
import {
  boxPoints,
  clearSight,
  placeLog,
  fitDistance,
  frameAt,
  frameFault,
  placeNote,
  rectGrid,
  rectPoints,
  solveFrame,
  type Placement,
  type Probe,
  type Sight,
} from "./notes";

/**
 * Reading in the room: whatever an object has to say is set on the object itself. A book opens
 * with the project on its pages (books.ts), the CV is printed on the clipboard's paper, the
 * monitor, laptop, phone and wall screen show theirs on their own glass. Everything else gets a
 * small note on a real surface beside it (notes.ts), or, for a single line, just that line by the
 * object. Every camera pose is checked against the room before it is flown (notes.ts).
 *
 * Every page is a texture while it moves (opening, turning, the camera flying in). At rest the
 * page shows blank paper and the overlay (components/room/Sheet.tsx) lays the same type over it
 * as DOM text, placed with the page's projected corners: as sharp as the screen allows, whatever
 * the canvas's pixel ratio or the grain does. Both are drawn from one layout (reading/layout.ts).
 */

export type SurfaceKind = "book" | "paper" | "screen" | "note" | "caption";

export interface ReadFace {
  key: string;
  /** Pages side by side on this face (a wide screen shows two columns). */
  pages: Page[];
  /** Width of the face in layout units (height is PAGE_H), and the columns across it. */
  w: number;
  /** Height in layout units (PAGE_H but for a note sized to its words). */
  h: number;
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
  /** A single line shown by the object (kind 'caption'). */
  caption: { line: string; title: string; link?: { label: string; href: string } } | null;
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
  /** Everything solid (static geometry and props), for sight lines and placing notes. */
  solids: Mesh[];
  /** Occupancy: is a sphere of `r` metres here clear? (true while unknown) */
  isFree(x: number, y: number, z: number, r: number): boolean;
  anisotropy: number;
  reducedMotion: boolean;
  flying(): boolean;
  viewport(): { w: number; h: number };
  cue(name: string, propId: string, volume?: number): void;
  wake(): void;
}

/** Objects that show their words on their own screen; the CV goes on its paper. */
const SCREENS: Record<string, string> = {
  monitor: "monitor",
  laptop: "laptop",
  phone: "phone",
  wall_screen: "wall_screen",
};
const PAPER = "cv_clipboard";

interface Surface {
  kind: SurfaceKind;
  group: Group | null;
  face: Mesh | null;
  /** Layout units across the face, and columns on it. */
  w: number;
  h: number;
  cols: 1 | 2;
  theme: Theme;
  appear: number;
  /** A note's own short text (the whole of it stays the doc, for the sheet and screen readers). */
  noteDoc?: ReadDoc;
  caption?: Extract<PropNote, { kind: "caption" }>;
  /** World box of the object (captions anchor to it). */
  box?: Box3;
  /** Where a note went. */
  mount?: Placement["mount"];
}

/** A note's width in layout units, and its type size. */
const NOTE_U = 540;
const NOTE_SCALE = 1.45;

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
  /** What the current camera pose is there to show (check()). */
  private sight: Sight | null = null;
  /** Tooling: why spots for the last note were turned down. */
  placeWhy: Record<string, number> = {};
  private readonly probe: Probe;

  constructor(private readonly deps: ReadingDeps) {
    this.probe = { solids: deps.solids, isFree: (x, y, z, r) => deps.isFree(x, y, z, r) };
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
        console.error("[room] reading listener failed", err);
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
      caption: this.surface?.caption
        ? { line: this.surface.caption.line, title: this.surface.caption.title, link: this.surface.caption.link }
        : null,
    };
  }

  private views(): number {
    const per = this.surface?.kind === "book" || this.surface?.cols === 2 ? 2 : 1;
    return Math.max(1, Math.ceil(this.pages.length / per));
  }

  private resting(): boolean {
    if (!this.propId || !this.surface || !this.opened || this.deps.flying()) return false;
    if (this.surface.kind === "book") return !!this.deps.bookshelf?.restingPages();
    if (this.surface.kind === "caption") return true;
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
      this.surface = {
        kind: "book",
        group: null,
        face: null,
        w: (PAGE_H * size.w) / size.h,
        h: PAGE_H,
        cols: 1,
        theme: "paper",
        appear: 1,
      };
      this.setPages();
      frame = shelf.open(propId, view, () => {
        this.opened = true;
        onOpened();
        this.notify();
      });
      // the cover opens on the first spread, in ink
      this.showMoving();
      if (frame) {
        const own = new Set<Object3D>(this.deps.propMeshes(propId));
        const T = new Vector3(...frame.target);
        frame = this.safe(propId, frame, T, view, () => ({ points: [T], own, need: 1 }));
      }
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
    if (s?.kind === "book") {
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
        const mat = m.material as MeshBasicMaterial;
        if (mat.userData.ownMap) mat.map?.dispose();
        mat.dispose();
      });
    }
    this.sight = null;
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
    if (s.kind === "book") {
      const shelf = this.deps.bookshelf!;
      if (shelf.turning) return false;
      const L = (v: number) => this.pageTex(v * 2, "right");
      const Rt = (v: number) => this.pageTex(v * 2 + 1, "left");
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
    this.deps.cue("book-page", this.propId, 0.35);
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
        if (s.kind === "note") s.group.scale.setScalar(0.92 + 0.08 * k);
        for (const m of s.group.children as Mesh[]) {
          const mat = m.material as MeshBasicMaterial;
          const full = (mat.userData.opacity as number | undefined) ?? 1;
          mat.opacity = k * full;
          mat.transparent = k < 1 || full < 1;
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
  facesPlan(): Omit<ReadFace, "corners">[] {
    const s = this.surface;
    if (!s) return [];
    if (s.kind === "book") {
      const lp = this.pages[this.view * 2];
      const rp = this.pages[this.view * 2 + 1];
      return [
        { key: "left", pages: lp ? [lp] : [], w: s.w, h: s.h, cols: 1, theme: "paper" },
        { key: "right", pages: rp ? [rp] : [], w: s.w, h: s.h, cols: 1, theme: "paper" },
      ];
    }
    if (!s.face) return [];
    const per = s.cols;
    return [
      {
        key: "face",
        pages: this.pages.slice(this.view * per, this.view * per + per),
        w: s.w,
        h: s.h,
        cols: s.cols,
        theme: s.theme,
      },
    ];
  }

  /** The faces at rest with their projected corners (empty while anything moves). */
  faces(): ReadFace[] {
    const s = this.surface;
    if (!s || !this.lastResting) return [];
    const { w: vw, h: vh } = this.deps.viewport();
    const cam = this.deps.camera;
    const corners = (mesh: Mesh): [number, number][] | null => {
      const pos = mesh.geometry.getAttribute("position") as BufferAttribute;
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
    if (s.kind === "book") {
      const pages = this.deps.bookshelf?.restingPages();
      if (!pages) return [];
      const l = corners(pages.left);
      const r = corners(pages.right);
      const out: ReadFace[] = [];
      const lp = this.pages[this.view * 2];
      const rp = this.pages[this.view * 2 + 1];
      if (l) out.push({ key: "left", pages: lp ? [lp] : [], w: s.w, h: s.h, cols: 1, theme: "paper", corners: l });
      if (r) out.push({ key: "right", pages: rp ? [rp] : [], w: s.w, h: s.h, cols: 1, theme: "paper", corners: r });
      return out;
    }
    if (!s.face) return [];
    const c = corners(s.face);
    if (!c) return [];
    const per = s.cols;
    return [
      {
        key: "face",
        pages: this.pages.slice(this.view * per, this.view * per + per),
        w: s.w,
        h: s.h,
        cols: s.cols,
        theme: s.theme,
        corners: c,
      },
    ];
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
    if (s.kind === "caption") {
      this.pages = [];
      return;
    }
    if (s.noteDoc) {
      this.pages = noteLayout(s.noteDoc, s.w).map((p) => ({ ...p, h: s.h }));
      return;
    }
    const colW = s.cols === 2 ? s.w / 2 : s.w;
    const scale = s.kind === "screen" ? (s.cols === 2 ? 1.12 : 1.02) : s.kind === "paper" ? 0.9 : 1;
    this.pages = layoutDoc(this.doc, {
      w: colW,
      scale,
      twoUp: s.kind === "book" || s.cols === 2,
      folio: s.kind === "book",
    });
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
    if (!page) return this.blank(s.theme, gutter, s.w, s.h);
    const key = `p${i}`;
    let t = this.ink.get(key);
    if (!t) {
      const { canvas, g, scale } = pageCanvas(s.w, s.h);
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
      const { canvas, g, scale } = pageCanvas(s.w, s.h);
      const per = s.cols;
      const draw = () => {
        paintPaper(g, canvas.width, canvas.height, s.theme, "none");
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

  private blank(theme: Theme, gutter: Gutter, w: number, h = PAGE_H): Texture {
    const key = `${theme}|${gutter}|${Math.round(w)}|${Math.round(h)}`;
    let t = this.blanks.get(key);
    if (!t) {
      const { canvas, g } = pageCanvas(w, h);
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
    if (s.kind === "book")
      this.deps.bookshelf?.setPages(this.pageTex(this.view * 2, "right"), this.pageTex(this.view * 2 + 1, "left"));
    else if (s.face) setMap(s.face, this.faceTex(this.view));
  }

  /** Blank paper under the type laid over it. */
  private showRest(): void {
    const s = this.surface;
    if (!s || !this.lastResting || this.overlay !== this.view) return;
    if (s.kind === "book")
      this.deps.bookshelf?.setPages(this.blank("paper", "right", s.w), this.blank("paper", "left", s.w));
    else if (s.face) setMap(s.face, this.blank(s.theme, "none", s.w, s.h));
  }

  // --- surfaces other than books -------------------------------------------------------------

  private build(propId: string, view: ReadView): { surface: Surface; frame: CameraFrame; doc?: ReadDoc } | null {
    const screenId = SCREENS[propId];
    const screen = screenId ? this.deps.screens.get(screenId)?.[0] : undefined;
    if (screen) {
      const plane = fitPlane([screen], this.viewerFor(propId));
      if (plane) return this.flat(propId, plane, "screen", view, 0.025, 0.0015);
    }
    if (propId === PAPER) {
      const meshes = this.deps.propMeshes(propId);
      const paper = meshes.find((m) => /paper/i.test(materialName(m))) ?? largestFlat(meshes);
      const plane = paper ? fitPlane([paper], this.viewerFor(propId)) : null;
      // the clip holds the top of the sheet
      if (plane) return this.flat(propId, plane, "paper", view, 0.012, 0.0012);
    }
    const n = noteFor(propId, this.deps.manifest);
    if (!n) return null;
    return n.kind === "note" ? this.note(propId, view, n) : this.caption(propId, view, n);
  }

  private viewerFor(propId: string): Vector3 {
    const f = this.deps.frameFor(propId);
    return f ? new Vector3(...f.position) : this.deps.home();
  }

  /** Type on a flat part of the object: a screen's glass, the clipboard's sheet. */
  private flat(
    propId: string,
    plane: Plane,
    kind: "paper" | "screen",
    view: ReadView,
    inset: number,
    proud: number,
    topCut = 0,
  ): { surface: Surface; frame: CameraFrame } {
    const w = plane.w * (1 - 2 * inset);
    const h = plane.h * (1 - 2 * inset - topCut);
    const centre = plane.centre
      .clone()
      .addScaledVector(plane.normal, proud)
      .addScaledVector(plane.up, (-topCut * plane.h) / 2);
    const theme: Theme = kind === "screen" ? "screen" : "paper";
    const aspect = w / h;
    const cols: 1 | 2 = kind === "screen" && aspect > 1.25 ? 2 : 1;
    const group = new Group();
    group.name = "reading_surface";
    const face = pagePlane(w, h, null, theme === "screen" ? 1.15 : undefined);
    (face.material as MeshBasicMaterial).transparent = true;
    (face.material as MeshBasicMaterial).opacity = 0;
    group.add(face);
    group.position.copy(centre);
    group.quaternion.copy(basis(plane.right, plane.up, plane.normal));
    this.deps.scene.add(group);
    const surface: Surface = {
      kind,
      group,
      face,
      w: PAGE_H * aspect,
      h: PAGE_H,
      cols,
      theme,
      appear: this.deps.reducedMotion ? 1 : 0,
    };
    const own = new Set<Object3D>(this.deps.propMeshes(propId));
    const rect: Placement = { centre, normal: plane.normal, up: plane.up, right: plane.right, mount: "wall", side: 1 };
    const pts = rectPoints(rect, w, h);
    const frame = this.safe(propId, this.frameFor(centre, plane.normal, plane.up, w, h, view), centre, view, () => ({
      points: pts,
      own,
      need: 0.8,
    }));
    return { surface, frame };
  }

  /**
   * A frame that passes the room's checks (notes.ts frameFault): `ideal` if it does, else the
   * nearest turn or pull-back of it that does, else the prop's authored frame, else `ideal`.
   */
  private safe(
    propId: string,
    ideal: CameraFrame,
    centre: Vector3,
    view: ReadView,
    sight: (f: CameraFrame) => Sight,
  ): CameraFrame {
    const keep = (f: CameraFrame) => {
      this.sight = sight(f);
      return f;
    };
    if (!frameFault(ideal, view.aspect, sight(ideal), this.probe)) return keep(ideal);
    const C = new Vector3(...ideal.position);
    const T = new Vector3(...ideal.target);
    const d = C.distanceTo(centre);
    const dir0 = C.clone().sub(centre).normalize();
    const shift = T.clone().sub(centre);
    const solved = solveFrame(
      dir0,
      (dir, scale) => ({
        position: centre
          .clone()
          .addScaledVector(dir, d * scale)
          .toArray() as Vec3,
        target: centre.clone().add(shift).toArray() as Vec3,
        fov: ideal.fov,
      }),
      view.aspect,
      sight,
      this.probe,
      { yaw: [0, 0.18, -0.18, 0.35, -0.35], pitch: [0, 0.14, -0.1], scale: [1, 1.2, 1.45] },
    );
    if (solved) return keep(solved);
    const authored = this.deps.frameFor(propId);
    if (authored) {
      console.warn(`[room] ${propId}: no clear reading pose; using its authored frame`);
      return keep(authored);
    }
    return keep(ideal);
  }

  /** A small note beside the object, pinned to the wall or standing on the desk, sized to its words. */
  private note(
    propId: string,
    view: ReadView,
    n: Extract<PropNote, { kind: "note" }>,
  ): { surface: Surface; frame: CameraFrame; doc: ReadDoc } | null {
    const meshes = this.deps.propMeshes(propId);
    if (!meshes.length) return null;
    const box = focusBox(meshes);
    const eye = this.viewerFor(propId);

    // the words first: the note is as long as they need
    // as wide as its longest unbreakable line (an address) needs
    // a line or two is set larger on the same card
    const chars = n.doc.blocks.reduce((k, b) => k + ("text" in b ? b.text.length : 60), 0);
    const base = chars < 120 ? 400 : NOTE_U;
    let unitsW = base;
    let pages = noteLayout(n.doc, unitsW);
    let reach = 0;
    for (const p of pages) for (const r of p.runs) reach = Math.max(reach, r.x + r.w);
    if (reach > base - 56) {
      unitsW = Math.ceil(reach + 60);
      pages = noteLayout(n.doc, unitsW);
    }
    // one side of one card: wider rather than a second page
    if (pages.length > 1) {
      unitsW = Math.round(unitsW * 1.4);
      pages = noteLayout(n.doc, unitsW);
    }
    const used = pages.length === 1 ? contentHeight(pages[0]!, NOTE_SCALE) : PAGE_H;
    // 9.5 to 15 cm across: bigger beside a bigger object, so it still reads in the same picture
    const objectSize = box.getSize(new Vector3()).length();
    const noteW = Math.min(
      0.16,
      Math.min(0.15, Math.max(n.image ? 0.11 : 0.095, 0.08 + 0.08 * objectSize)) * (unitsW / base),
    );
    const noteH = (noteW * used) / unitsW;
    let photoW = 0;
    let photoH = 0;
    if (n.image) {
      const a = n.image.w / n.image.h;
      photoH = Math.min(Math.max(noteH, 0.07), 0.1);
      photoW = photoH * a;
      if (photoW > 0.1) {
        photoW = 0.1;
        photoH = photoW / a;
      }
    }
    const gap = 0.012;
    const groupW = noteW + (n.image ? photoW + gap : 0);
    const groupH = Math.max(noteH, photoH);

    // the camera for a spot: the object and its note together, near enough that the note reads,
    // all of the note in sight
    const own = new Set<Object3D>(meshes);
    const faceAt = (at: Placement) => {
      const align = at.mount === "wall" ? 1 : -1;
      const noteX = at.side > 0 ? groupW / 2 - noteW / 2 : -groupW / 2 + noteW / 2;
      return { noteX, faceY: (align * (groupH - noteH)) / 2, align };
    };
    let sight: Sight | null = null;
    const poseFor = (at: Placement): CameraFrame | null => {
      const { noteX, faceY } = faceAt(at);
      const noteRect: Placement = {
        ...at,
        centre: at.centre.clone().addScaledVector(at.right, noteX).addScaledVector(at.up, faceY),
      };
      const union = box.clone();
      for (const q of rectPoints(at, groupW / 0.84, groupH / 0.84)) union.expandByPoint(q);
      const mid = union.getCenter(new Vector3());
      const toEye = eye.clone().sub(mid).normalize();
      // square-ish to the note, but from the reader's side of the object
      const dir0 = toEye
        .clone()
        .add(at.normal.clone().multiplyScalar(at.mount === "air" ? 0 : 1.2))
        .normalize();
      const corners: Vector3[] = [];
      for (let i = 0; i < 8; i++)
        corners.push(
          new Vector3(
            i & 1 ? union.max.x : union.min.x,
            i & 2 ? union.max.y : union.min.y,
            i & 4 ? union.max.z : union.min.z,
          ),
        );
      const tv = Math.tan((effectiveFov(READ_FOV, view.aspect) * Math.PI) / 360);
      const make = (dir: Vector3, scale: number): CameraFrame => {
        const r = new Vector3().crossVectors(UP, dir).normalize();
        const u = new Vector3().crossVectors(dir, r).normalize();
        let w = 0;
        let h = 0;
        for (const c of corners) {
          const q = c.clone().sub(mid);
          w = Math.max(w, 2 * Math.abs(q.dot(r)));
          h = Math.max(h, 2 * Math.abs(q.dot(u)));
        }
        const fit = fitDistance(w, h, view.aspect, READ_FOV, view.narrow ? 0.9 : 0.78, view.narrow ? 0.38 : 0.7);
        // a little closer if that is what it takes for the note to read (an eighth of the picture's height)
        const readable = noteH / (2 * tv * (view.narrow ? 0.08 : 0.125));
        const d = Math.max(0.26, Math.min(fit, Math.max(readable, fit * 0.75))) * scale;
        return frameAt(mid, dir, d, view.aspect, READ_FOV, view.narrow ? -0.4 : 0.02);
      };
      const s: Sight = {
        points: boxPoints(box),
        own,
        need: 0.7,
        all: rectGrid(noteRect, noteW * 0.96, noteH * 0.96, 4),
      };
      const f = solveFrame(dir0, make, view.aspect, () => s, this.probe, {
        yaw: [0, 0.15, -0.15, 0.3, -0.3, 0.5, -0.5],
        pitch: [0, 0.12, -0.08, 0.24],
        scale: [1, 1.15, 1.35, 1.6],
      });
      if (f) sight = s;
      return f;
    };
    let frame: CameraFrame | null = null;
    let at = placeNote({ box, meshes }, eye, groupW, groupH, this.probe, (p) => !!(frame = poseFor(p)));
    this.placeWhy = { ...placeLog };
    if (!at) {
      // nothing in the room has room: just off the object's side, facing the reader
      const centre = box.getCenter(new Vector3());
      const toEye = eye.clone().sub(centre).setY(0).normalize();
      const right = new Vector3().crossVectors(UP, toEye).normalize();
      const size = box.getSize(new Vector3());
      const half = (Math.abs(size.x * right.x) + Math.abs(size.z * right.z)) / 2;
      at = {
        centre: centre
          .clone()
          .addScaledVector(right, half + groupW / 2 + 0.04)
          .addScaledVector(toEye, 0.04),
        normal: toEye,
        up: UP.clone(),
        right,
        mount: "air",
        side: 1,
      };
      console.warn(`[room] ${propId}: no surface for its note; it stands beside the object`);
      frame = poseFor(at);
    }
    if (!frame) {
      console.warn(`[room] ${propId}: no clear pose for its note; using its authored frame`);
      frame = this.deps.frameFor(propId) ?? frameAt(at.centre, at.normal, 0.5, view.aspect, READ_FOV, 0);
    }
    this.sight = sight ?? { points: boxPoints(box), own, need: 0.7 };
    const { noteX, align } = faceAt(at);
    const photoX = at.side > 0 ? -groupW / 2 + photoW / 2 : groupW / 2 - photoW / 2;

    const group = new Group();
    group.name = "reading_surface";
    const shadow = (w: number, h: number, x: number, y: number) => {
      const m = new Mesh(
        new PlaneGeometry(w * 1.03, h * 1.03),
        new MeshBasicMaterial({ color: new Color("#1a120b"), transparent: true, opacity: 0, depthWrite: false }),
      );
      (m.material as MeshBasicMaterial).userData.opacity = 0.32;
      m.position.set(x + 0.0012, y - 0.0018, -0.001);
      m.raycast = () => undefined;
      return m;
    };
    const face = pagePlane(noteW, noteH, null);
    face.position.set(noteX, (align * (groupH - noteH)) / 2, 0);
    (face.material as MeshBasicMaterial).transparent = true;
    (face.material as MeshBasicMaterial).opacity = 0;
    group.add(shadow(noteW, noteH, face.position.x, face.position.y), face);
    const pins: Vector3[] = [];
    if (at.mount === "wall") pins.push(new Vector3(noteX, face.position.y + noteH / 2 - 0.008, 0.002));
    if (n.image) {
      const print = photoPrint(n.image.src, photoW, photoH, this.deps.anisotropy, () => this.deps.wake());
      print.position.set(photoX, (align * (groupH - photoH)) / 2, 0.0004);
      print.rotation.z = at.side > 0 ? 0.03 : -0.03;
      const sh = shadow(photoW, photoH, print.position.x, print.position.y);
      sh.rotation.z = print.rotation.z;
      group.add(sh, print);
      if (at.mount === "wall") pins.push(new Vector3(photoX, print.position.y + photoH / 2 - 0.007, 0.0024));
    }
    for (const p of pins) {
      const pin = new Mesh(
        new SphereGeometry(0.0032, 12, 8),
        new MeshBasicMaterial({ color: new Color("#9b3f24"), transparent: true, opacity: 0 }),
      );
      pin.position.copy(p);
      pin.raycast = () => undefined;
      group.add(pin);
    }
    group.position.copy(at.centre);
    group.quaternion.copy(basis(at.right, at.up, at.normal));
    this.deps.scene.add(group);
    group.updateMatrixWorld(true);

    const surface: Surface = {
      kind: "note",
      group,
      face,
      w: unitsW,
      h: used,
      cols: 1,
      theme: "paper",
      appear: this.deps.reducedMotion ? 1 : 0,
      noteDoc: n.doc,
      box,
      mount: at.mount,
    };
    return { surface, frame, doc: n.doc };
  }

  /** A single line: the camera goes to the object, the line stands by it (the overlay draws it). */
  private caption(
    propId: string,
    view: ReadView,
    n: Extract<PropNote, { kind: "caption" }>,
  ): { surface: Surface; frame: CameraFrame; doc: ReadDoc } | null {
    const meshes = this.deps.propMeshes(propId);
    if (!meshes.length) return null;
    const box = focusBox(meshes);
    const own = new Set<Object3D>(meshes);
    const sight = (): Sight => ({ points: boxPoints(box), own, need: 0.6 });
    const centre = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    const authored = this.deps.frameFor(propId);
    let frame: CameraFrame | null =
      authored && !frameFault(authored, view.aspect, sight(), this.probe) ? authored : null;
    if (!frame) {
      const eye = this.viewerFor(propId);
      const dir0 = eye.clone().sub(centre).normalize();
      const r = size.length();
      const d = Math.max(0.35, fitDistance(r, r, view.aspect, READ_FOV, 0.45, 0.45));
      frame =
        solveFrame(
          dir0,
          (dir, scale) => frameAt(centre, dir, d * scale, view.aspect, READ_FOV, 0),
          view.aspect,
          sight,
          this.probe,
          {
            yaw: [0, 0.2, -0.2, 0.4, -0.4],
            pitch: [0, 0.15, -0.1],
            scale: [1, 1.25, 1.5],
          },
        ) ??
        authored ??
        frameAt(centre, dir0, d, view.aspect, READ_FOV, 0);
    }
    this.sight = sight();
    const doc: ReadDoc = { id: propId, title: n.title, blocks: [{ t: "para", text: n.line }], link: n.link };
    const surface: Surface = {
      kind: "caption",
      group: null,
      face: null,
      w: 0,
      h: 0,
      cols: 1,
      theme: "paper",
      appear: 1,
      caption: n,
      box,
    };
    return { surface, frame, doc };
  }

  /** Where the object is on screen now (CSS pixels), or null: a caption stands by it. */
  anchor(): { x0: number; y0: number; x1: number; y1: number } | null {
    const s = this.surface;
    if (!s?.box || !this.lastResting) return null;
    const { w: vw, h: vh } = this.deps.viewport();
    const cam = this.deps.camera;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      _p.set(i & 1 ? s.box.max.x : s.box.min.x, i & 2 ? s.box.max.y : s.box.min.y, i & 4 ? s.box.max.z : s.box.min.z);
      _v.copy(_p).applyMatrix4(cam.matrixWorldInverse);
      if (_v.z > -cam.near) return null;
      _p.project(cam);
      const x = ((_p.x + 1) / 2) * vw;
      const y = ((1 - _p.y) / 2) * vh;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    return { x0, y0, x1, y1 };
  }

  /**
   * Tooling (the per-prop check): from where the camera is now, is it in free space, and how many
   * of the points it is there to show are on screen with nothing in the way?
   */
  check(): {
    propId: string | null;
    kind: SurfaceKind | null;
    mount?: string;
    cameraFree: boolean;
    seen: number;
    total: number;
    facePx: number;
  } {
    const cam = this.deps.camera;
    const C = cam.position;
    const sight = this.sight;
    let seen = 0;
    if (sight) {
      cam.updateMatrixWorld(true);
      for (const p of [...sight.points, ...(sight.all ?? [])]) {
        const s = _v.copy(p).project(cam);
        if (s.z > 1 || Math.abs(s.x) > 1 || Math.abs(s.y) > 1) continue;
        if (clearSight(this.probe, C, p, sight.own, sight.all?.includes(p) ? 0.006 : 0.02)) seen++;
      }
    }
    const face = this.faces()[0];
    const facePx = face
      ? Math.hypot(face.corners[3]![0] - face.corners[0]![0], face.corners[3]![1] - face.corners[0]![1])
      : 0;
    return {
      propId: this.propId,
      kind: this.surface?.kind ?? null,
      mount: this.surface?.mount,
      cameraFree: this.deps.isFree(C.x, C.y, C.z, 0.1),
      seen,
      total: (sight?.points.length ?? 0) + (sight?.all?.length ?? 0),
      facePx,
    };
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

/**
 * The object's box, without parts of it that hang well away from the main mass (a lead on a hook
 * above the dog's bed, say), so the camera frames what the eye takes for the object.
 */
function focusBox(meshes: Mesh[]): Box3 {
  const boxes = meshes.map((m) => new Box3().setFromObject(m));
  const all = new Box3();
  for (const b of boxes) all.union(b);
  let main = 0;
  meshes.forEach((m, i) => {
    if (
      (m.geometry.getAttribute("position")?.count ?? 0) > (meshes[main]!.geometry.getAttribute("position")?.count ?? 0)
    )
      main = i;
  });
  const core = boxes[main]!.clone();
  const reach = core.clone().expandByScalar(0.1);
  if (all.getSize(_v).length() < 1.8 * core.getSize(_p).length()) return all;
  const out = core.clone();
  for (const b of boxes) if (reach.containsPoint(b.getCenter(_v))) out.union(b);
  return out;
}

/** A note's pages: its link right under the words, not at the foot of a full page. */
function noteLayout(doc: ReadDoc, w: number): Page[] {
  const pages = layoutDoc(doc, { w, scale: NOTE_SCALE });
  const last = pages[pages.length - 1];
  const link = doc.link && last?.runs[last.runs.length - 1];
  if (!last || !link || link.href !== doc.link!.href) return pages;
  let y = 0;
  for (const r of last.runs) if (r !== link) y = Math.max(y, r.top + r.lh);
  for (const b of last.boxes) y = Math.max(y, b.y + b.h);
  const top = y + 30 * NOTE_SCALE;
  if (top >= link.top) return pages;
  const dy = top - link.top;
  last.runs[last.runs.length - 1] = { ...link, top: link.top + dy, base: link.base + dy };
  return pages;
}

/** How far down a page its words and pictures reach, plus a bottom margin (layout units). */
function contentHeight(page: Page, k: number): number {
  let y = 0;
  for (const r of page.runs) y = Math.max(y, r.top + r.lh);
  for (const b of page.boxes) y = Math.max(y, b.y + b.h);
  return Math.min(PAGE_H, Math.max(220, y + 64 * k));
}

/** A small photographic print with a white border, on its own texture (disposed with it). */
function photoPrint(src: string, w: number, h: number, anisotropy: number, wake: () => void): Mesh {
  const canvas = document.createElement("canvas");
  const px = 900;
  canvas.width = Math.round(px * Math.min(1, w / h));
  canvas.height = Math.round(px * Math.min(1, h / w));
  const g = canvas.getContext("2d")!;
  const tex = canvasTexture(canvas, anisotropy);
  const draw = () => {
    g.fillStyle = "#f3efe6";
    g.fillRect(0, 0, canvas.width, canvas.height);
    const b = Math.round(Math.min(canvas.width, canvas.height) * 0.055);
    const img = pageImage(src, () => {
      draw();
      wake();
    });
    const iw = canvas.width - 2 * b;
    const ih = canvas.height - 2 * b;
    if (img) {
      const k = Math.max(iw / img.naturalWidth, ih / img.naturalHeight);
      const sw = iw / k;
      const sh = ih / k;
      g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, b, b, iw, ih);
    } else {
      g.fillStyle = "#d8d2c6";
      g.fillRect(b, b, iw, ih);
    }
    tex.needsUpdate = true;
  };
  draw();
  const mesh = pagePlane(w, h, tex);
  const mat = mesh.material as MeshBasicMaterial;
  mat.userData.ownMap = true;
  mat.transparent = true;
  mat.opacity = 0;
  mesh.name = "reading_photo";
  return mesh;
}

function materialName(m: Mesh): string {
  const mat = Array.isArray(m.material) ? m.material[0] : m.material;
  return mat?.name ?? "";
}

function worldPoints(m: Mesh, max = 4000): Vector3[] {
  const pos = m.geometry.getAttribute("position");
  if (!pos) return [];
  m.updateWorldMatrix(true, false);
  const step = Math.max(1, Math.floor(pos.count / max));
  const out: Vector3[] = [];
  for (let i = 0; i < pos.count; i += step)
    out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  return out;
}

function areaNormal(m: Mesh): Vector3 {
  const g = m.geometry;
  const pos = g.getAttribute("position");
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
  const c = centre
    .clone()
    .addScaledVector(right, (x0 + x1) / 2)
    .addScaledVector(up, (y0 + y1) / 2)
    .addScaledVector(normal, z1);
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
