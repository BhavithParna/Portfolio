import { Box3, Matrix4, MeshBasicMaterial, Quaternion, Vector3, type Mesh, type Object3D, type Texture } from "three";
import { BOOK, coverAt, travelAt, turnAngle } from "./book-path";
import { effectiveFov, type CameraFrame, type Vec3 } from "./camera";
import { Leaf, pagePlane } from "./leaf";

/**
 * The project books. Each `book__<slug>` node stands on the shelf. Chosen, it slides straight out
 * of the row and is carried to a reading pose in front of the shelf, turning to face the reader
 * while the camera comes in close; the cover opens and the project is printed on its pages
 * (reading.ts supplies the pages). A page turn curls a leaf over the spine. Closed, it shuts and
 * goes back into its slot. One book is out at a time.
 *
 * Asset contract: origin at the bottom centre of the footprint, +Y up, spine to the room; the
 * child `book__<slug>__cover` is the front board with its origin on the hinge line and turns
 * about its local up axis. Which side the cover is on, and which way it opens, are read from the
 * geometry (meshes are found by name, never by vertex), so a rebuilt set still works. Timing is
 * in book-path.ts.
 */

export const BOOK_PREFIX = "book__";
const BOOK_NAME = /^book__([a-z0-9-]+)$/;
const COVER_SUFFIX = "__cover";

/** Gives every `book__<slug>` node (and what hangs under it) its own prop id, whatever the export tagged. */
export function tagBooks(root: Object3D): string[] {
  const ids: string[] = [];
  root.traverse((o) => {
    if (!BOOK_NAME.test(o.name)) return;
    ids.push(o.name);
    o.traverse((c) => {
      if (c === o || typeof c.userData.prop === "string") c.userData.prop = o.name;
    });
  });
  return ids;
}

type Phase = "shelf" | "out" | "opening" | "open" | "closing" | "back";

/** Where the reader is looking from (the canvas), for framing the open book. */
export interface ReadView {
  aspect: number;
  /** Narrow screen: the book sits in the top half (a sheet covers the bottom). */
  narrow: boolean;
}

/** Vertical field of view of reading frames, degrees at 16:9 (camera.ts effectiveFov). */
export const READ_FOV = 38;

interface Geo {
  /** Node-local, unscaled. */
  normal: Vector3;
  spineToFore: Vector3;
  hinge: Vector3;
  pageW: number;
  pageH: number;
  inset: number;
  rightCentre: Vector3;
  leftCentre: Vector3;
  scale: Vector3;
  /** World. */
  toRoom: Vector3;
  homeCentre: Vector3;
  homePosW: Vector3;
  homeQuatW: Quaternion;
  depthW: number;
}

interface Reading {
  posW: Vector3;
  quatW: Quaternion;
  frame: CameraFrame;
}

interface Turn {
  dir: 1 | -1;
  t: number;
  onDone: () => void;
}

interface BookState {
  id: string;
  node: Object3D;
  cover: Object3D | null;
  coverHome: Quaternion;
  coverSign: number;
  homePos: Vector3;
  homeQuat: Quaternion;
  phase: Phase;
  t: number;
  u: number;
  angle: number;
  geo: Geo | null;
  read: Reading | null;
  onOpened: (() => void) | null;
  left: Mesh | null;
  right: Mesh | null;
  leaf: Leaf | null;
  turn: Turn | null;
}

export interface BookshelfDeps {
  root: Object3D;
  reducedMotion: boolean;
  /** A point in the room the spines face (the home camera). */
  roomPoint: Vector3;
  cue(name: string, propId: string, volume?: number): void;
}

const _box = new Box3();
const _m = new Matrix4();
const _v = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const UP = new Vector3(0, 1, 0);
/** Paper is this far proud of the board it lies on, metres (world). */
const PROUD = 0.0009;

function localBox(node: Object3D, skip: Object3D | null = null): Box3 {
  const box = new Box3();
  const inv = new Matrix4().copy(node.matrixWorld).invert();
  node.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || o.name.startsWith("reading_")) return;
    if (skip) for (let p: Object3D | null = o; p && p !== node; p = p.parent) if (p === skip) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    _box.copy(mesh.geometry.boundingBox!).applyMatrix4(_m.multiplyMatrices(inv, mesh.matrixWorld));
    box.union(_box);
  });
  return box;
}

function basisQuat(x: Vector3, y: Vector3, z: Vector3): Quaternion {
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

export class Bookshelf {
  private readonly books = new Map<string, BookState>();
  private current: string | null = null;

  constructor(private readonly deps: BookshelfDeps) {
    deps.root.updateMatrixWorld(true);
    deps.root.traverse((o) => {
      if (!BOOK_NAME.test(o.name)) return;
      const cover =
        o.getObjectByName(`${o.name}${COVER_SUFFIX}`) ?? o.children.find((c) => c.name.endsWith(COVER_SUFFIX)) ?? null;
      this.books.set(o.name, {
        id: o.name,
        node: o,
        cover,
        coverHome: cover ? cover.quaternion.clone() : new Quaternion(),
        coverSign: 1,
        homePos: o.position.clone(),
        homeQuat: o.quaternion.clone(),
        phase: "shelf",
        t: 0,
        u: 0,
        angle: 0,
        geo: null,
        read: null,
        onOpened: null,
        left: null,
        right: null,
        leaf: null,
        turn: null,
      });
    });
  }

  get size(): number {
    return this.books.size;
  }

  owns(id: string): boolean {
    return this.books.has(id);
  }

  /** A book is moving (travelling, opening, closing, turning a page): keep the frame loop running. */
  get moving(): boolean {
    for (const b of this.books.values()) if ((b.phase !== "shelf" && b.phase !== "open") || b.turn) return true;
    return false;
  }

  /** The book that is out, if any. */
  get out(): string | null {
    return this.current;
  }

  /** The open book's pages, once it is open and still (for the type laid over them). */
  restingPages(): { left: Mesh; right: Mesh } | null {
    const b = this.current ? this.books.get(this.current) : null;
    if (!b || b.phase !== "open" || b.turn || !b.left || !b.right) return null;
    return { left: b.left, right: b.right };
  }

  get turning(): boolean {
    const b = this.current ? this.books.get(this.current) : null;
    return !!b?.turn;
  }

  /** Page size of a book in metres (width, height), for setting its type. */
  pageSize(id: string): { w: number; h: number } | null {
    const b = this.books.get(id);
    if (!b) return null;
    b.geo ??= this.measure(b);
    return { w: b.geo.pageW * b.geo.scale.x, h: b.geo.pageH * b.geo.scale.y };
  }

  /**
   * Takes the book out and plans its reading pose. Returns the camera frame to read it from, or
   * null if it is unknown. `onOpened` runs once the cover is open. A book already out goes back.
   */
  open(id: string, view: ReadView, onOpened: () => void): CameraFrame | null {
    const book = this.books.get(id);
    if (!book) return null;
    if (this.current && this.current !== id) this.close();
    book.geo ??= this.measure(book);
    book.read = this.plan(book, view);
    this.current = id;
    book.onOpened = onOpened;
    this.ensurePages(book);
    if (book.phase === "open") {
      book.onOpened = null;
      onOpened();
    } else if (book.phase === "shelf" || book.phase === "back") {
      if (book.phase === "shelf") this.deps.cue("book-slide", id, 0.7);
      book.phase = "out";
    } else if (book.phase === "closing") {
      book.phase = "opening";
    }
    if (this.deps.reducedMotion) this.finish(book);
    return book.read.frame;
  }

  /** Sends the book that is out back to its slot. */
  close(): void {
    const book = this.current ? this.books.get(this.current) : null;
    this.current = null;
    if (!book) return;
    book.onOpened = null;
    if (book.turn) this.endTurn(book);
    if (this.deps.reducedMotion) {
      this.reset(book);
      return;
    }
    if (book.phase === "open" || book.phase === "opening") {
      book.phase = "closing";
      this.deps.cue("book-page", book.id, 0.5);
    } else if (book.phase === "out") {
      book.phase = "back";
    }
  }

  /** Puts textures on the open book's two pages (null: blank paper the caller chose). */
  setPages(left: Texture | null, right: Texture | null): void {
    const b = this.current ? this.books.get(this.current) : null;
    if (!b?.left || !b.right) return;
    setMap(b.left, left);
    setMap(b.right, right);
  }

  /**
   * Turns a page: `dir` 1 forward (the right page goes over to the left), -1 back. `front` is the
   * leaf's face that lies on the right, `back` the face that lies on the left; `under` is what the
   * two pages show beneath the leaf while it moves. `onDone` runs when the leaf has landed.
   */
  turn(
    dir: 1 | -1,
    front: Texture | null,
    back: Texture | null,
    under: { left: Texture | null; right: Texture | null },
    onDone: () => void,
  ): boolean {
    const b = this.current ? this.books.get(this.current) : null;
    if (!b || b.phase !== "open" || !b.leaf || b.turn) return false;
    b.leaf.setMaps(front, back);
    this.setPages(under.left, under.right);
    if (this.deps.reducedMotion) {
      onDone();
      return true;
    }
    b.turn = { dir, t: 0, onDone };
    b.leaf.visible = true;
    b.leaf.set(dir === 1 ? 0 : BOOK.readAngle);
    this.deps.cue("book-page", b.id, 0.45);
    return true;
  }

  update(dt: number): void {
    for (const book of this.books.values()) {
      if (book.phase === "shelf") continue;
      switch (book.phase) {
        case "out": {
          book.u = Math.min(1, book.u + dt / BOOK.travelSeconds);
          this.place(book, book.u);
          if (book.u >= 1) {
            book.phase = "opening";
            book.t = 0;
            this.deps.cue("book-page", book.id);
          }
          break;
        }
        case "opening": {
          book.t += dt;
          // caught while closing: open from where the cover is
          const done = !book.cover || book.angle >= BOOK.readAngle - 1e-4 || book.t >= BOOK.openSeconds;
          book.angle = Math.max(book.angle, done ? BOOK.readAngle : coverAt(book.t));
          this.swing(book);
          if (done) {
            book.phase = "open";
            const fn = book.onOpened;
            book.onOpened = null;
            fn?.();
          }
          break;
        }
        case "open": {
          if (book.turn) this.stepTurn(book, dt);
          break;
        }
        case "closing": {
          book.angle = Math.max(0, book.angle - (BOOK.readAngle / BOOK.closeSeconds) * dt);
          this.swing(book);
          if (book.angle <= 0) {
            book.phase = "back";
            this.deps.cue("book-slide", book.id, 0.5);
          }
          break;
        }
        case "back": {
          book.u = Math.max(0, book.u - dt / BOOK.returnSeconds);
          this.place(book, book.u);
          if (book.u <= 0) this.reset(book);
          break;
        }
      }
    }
  }

  /** Puts every book back as it was loaded. */
  dispose(): void {
    for (const book of this.books.values()) this.reset(book);
    this.books.clear();
    this.current = null;
  }

  // ---------------------------------------------------------------------------------------

  private stepTurn(book: BookState, dt: number): void {
    const turn = book.turn!;
    turn.t += dt;
    const k = turnAngle(turn.t, BOOK.readAngle);
    const theta = turn.dir === 1 ? k : BOOK.readAngle - k;
    // the left page lies a board's thickness proud of the right: the leaf rises to it as it lands
    const g = book.geo!;
    const gap = g.rightCentre.distanceTo(g.leftCentre);
    book.leaf!.set(
      theta,
      0.0012 / Math.max(1e-6, g.scale.x) + (gap + 0.0006 / Math.max(1e-6, g.scale.x)) * (theta / BOOK.readAngle),
    );
    if (turn.t >= BOOK.turnSeconds) this.endTurn(book);
  }

  private endTurn(book: BookState): void {
    const turn = book.turn;
    book.turn = null;
    if (book.leaf) book.leaf.visible = false;
    turn?.onDone();
  }

  private finish(book: BookState): void {
    book.u = 1;
    this.place(book, 1);
    book.angle = BOOK.readAngle;
    this.swing(book);
    book.phase = "open";
    const fn = book.onOpened;
    book.onOpened = null;
    fn?.();
  }

  private reset(book: BookState): void {
    book.node.position.copy(book.homePos);
    book.node.quaternion.copy(book.homeQuat);
    if (book.cover) book.cover.quaternion.copy(book.coverHome);
    book.phase = "shelf";
    book.t = 0;
    book.u = 0;
    book.angle = 0;
    if (book.turn) this.endTurn(book);
    this.dropPages(book);
  }

  private swing(book: BookState): void {
    const open = book.angle > 0.06;
    if (book.left) book.left.visible = open;
    if (book.right) book.right.visible = open;
    if (!book.cover) return;
    book.cover.quaternion.copy(book.coverHome).multiply(_q.setFromAxisAngle(UP, book.angle * book.coverSign));
  }

  /** The book `u` of the way from its slot to the reading pose. */
  private place(book: BookState, u: number): void {
    const g = book.geo;
    const r = book.read;
    if (!g || !r) return;
    const s = travelAt(u);
    const slid = _v.copy(g.homePosW).addScaledVector(g.toRoom, g.depthW * BOOK.slideOut * s.slide);
    const pos = slid.lerp(r.posW, s.carry);
    pos.y += BOOK.arc * s.lift;
    const q = _q.copy(g.homeQuatW).slerp(r.quatW, s.carry);
    const parent = book.node.parent;
    if (parent) {
      parent.updateWorldMatrix(true, false);
      parent.worldToLocal(pos);
      parent.getWorldQuaternion(_q2).invert();
      book.node.quaternion.copy(_q2).multiply(q);
    } else {
      book.node.quaternion.copy(q);
    }
    book.node.position.copy(pos);
  }

  /** The book's own geometry: which side the cover is, where the spine is, the size of a page. */
  private measure(book: BookState): Geo {
    const node = book.node;
    // measured where it stands on the shelf
    node.position.copy(book.homePos);
    node.quaternion.copy(book.homeQuat);
    if (book.cover) book.cover.quaternion.copy(book.coverHome);
    node.updateWorldMatrix(true, true);
    const scale = node.getWorldScale(new Vector3());
    const homeQuatW = node.getWorldQuaternion(new Quaternion());
    const homePosW = node.getWorldPosition(new Vector3());
    const box = localBox(node);
    const size = box.getSize(new Vector3());
    const centre = box.getCenter(new Vector3());
    const homeCentre = centre.clone().applyMatrix4(node.matrixWorld);

    const sizeW = size.clone().multiply(scale);
    const thinX = sizeW.x <= sizeW.z;
    const depthAxis = new Vector3(thinX ? 0 : 1, 0, thinX ? 1 : 0);
    const normal = new Vector3(thinX ? 1 : 0, 0, thinX ? 0 : 1);
    const thick = thinX ? size.x : size.z;
    const depth = thinX ? size.z : size.x;

    // the spine faces the room
    const toRoom = depthAxis.clone().applyQuaternion(homeQuatW);
    toRoom.y = 0;
    toRoom.normalize();
    const want = new Vector3().copy(this.deps.roomPoint).sub(homeCentre);
    want.y = 0;
    const spineToFore = depthAxis.clone();
    if (toRoom.dot(want) < 0) toRoom.negate();
    else spineToFore.negate();

    let hinge = centre.clone().addScaledVector(spineToFore, -depth / 2);
    if (book.cover) {
      const body = localBox(node, book.cover).getCenter(new Vector3());
      const coverBox = new Box3();
      const inv = new Matrix4().copy(node.matrixWorld).invert();
      book.cover.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        coverBox.union(_box.copy(mesh.geometry.boundingBox!).applyMatrix4(_m.multiplyMatrices(inv, mesh.matrixWorld)));
      });
      const coverCentre = coverBox.getCenter(new Vector3());
      if (coverCentre.clone().sub(body).dot(normal) < 0) normal.negate();
      hinge = node.worldToLocal(book.cover.getWorldPosition(new Vector3()));
      // which way the board swings: its free edge must lift toward the cover side
      const edge = coverCentre.clone().sub(hinge);
      const axis = UP.clone().applyQuaternion(book.coverHome);
      book.coverSign = new Vector3().crossVectors(axis, edge).dot(normal) >= 0 ? 1 : -1;
    } else {
      const right = new Vector3().crossVectors(toRoom.clone().negate(), UP);
      if (normal.clone().applyQuaternion(homeQuatW).dot(right) < 0) normal.negate();
    }
    if (new Vector3().crossVectors(spineToFore, UP).dot(normal) < 0) {
      console.warn(`[room] ${book.id}: the cover is on the right of the spine; pages may read mirrored`);
    }
    hinge.y = centre.y;
    // the hinge sits on the cover's face
    hinge.addScaledVector(
      normal,
      centre
        .clone()
        .addScaledVector(normal, thick / 2)
        .sub(hinge)
        .dot(normal),
    );

    const inset = 0.004 / Math.max(1e-6, scale.x);
    const pageW = depth - 2 * inset;
    const pageH = size.y - 2 * inset;
    const proud = PROUD / Math.max(1e-6, scale.x);
    const rightCentre = hinge
      .clone()
      .addScaledVector(spineToFore, inset + pageW / 2)
      .addScaledVector(normal, proud);
    // the inside of the front board: the cover's thickness in from the face, on the same spot
    let coverThick = 0.003 / Math.max(1e-6, scale.x);
    if (book.cover) {
      const cb = new Box3();
      const inv = new Matrix4().copy(node.matrixWorld).invert();
      book.cover.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        cb.union(_box.copy(mesh.geometry.boundingBox!).applyMatrix4(_m.multiplyMatrices(inv, mesh.matrixWorld)));
      });
      const s = cb.getSize(new Vector3());
      coverThick = Math.max(1e-4, Math.abs(s.dot(normal)));
    }
    const leftCentre = rightCentre.clone().addScaledVector(normal, -coverThick - 2 * proud);

    return {
      normal,
      spineToFore,
      hinge,
      pageW,
      pageH,
      inset,
      rightCentre,
      leftCentre,
      scale,
      toRoom,
      homeCentre,
      homePosW,
      homeQuatW,
      depthW: depth * scale.x,
    };
  }

  /** The reading pose in front of the shelf, and the camera frame that reads it. */
  private plan(book: BookState, view: ReadView): Reading {
    const g = book.geo!;
    // held a little out from the shelf, at a comfortable height
    const R = g.homeCentre.clone().addScaledVector(g.toRoom, 0.3);
    R.y = Math.min(1.5, Math.max(1.08, R.y - 0.04));
    // the reader looks a little down at it
    const toward = g.toRoom.clone().multiplyScalar(Math.cos(0.17)).addScaledVector(UP, Math.sin(0.17)).normalize();
    const upW = UP.clone().addScaledVector(toward, -UP.dot(toward)).normalize();
    const rightW = new Vector3().crossVectors(upW, toward).normalize();

    // node-local basis (spine->fore, up, cover side) onto (right, up, toward)
    const local = basisQuat(g.spineToFore, UP, g.normal);
    const world = basisQuat(rightW, upW, toward);
    const quatW = world.multiply(local.invert());
    // the spread is a shallow V: tip the whole book so both pages lean in alike
    const lean = (Math.PI - BOOK.readAngle) / 2;
    quatW.premultiply(_q.setFromAxisAngle(upW, -lean));

    // the spine's middle at R
    const spineW = g.hinge.clone().multiply(g.scale).applyQuaternion(quatW);
    const posW = R.clone().sub(spineW);

    // the camera: the spread fills most of the picture (the top half on a narrow screen)
    const spreadW = 2 * (g.pageW + g.inset) * g.scale.x * 1.04;
    const spreadH = g.pageH * g.scale.y * 1.04;
    const vfov = (effectiveFov(READ_FOV, view.aspect) * Math.PI) / 180;
    const tv = Math.tan(vfov / 2);
    const th = tv * view.aspect;
    const fillW = view.narrow ? 0.94 : 0.8;
    const fillH = view.narrow ? 0.36 : 0.7;
    const d = Math.max(spreadW / (2 * th * fillW), spreadH / (2 * tv * fillH), 0.2);
    const C = R.clone().addScaledVector(toward, d);
    // on a narrow screen the book sits in the top half; on a wide one a touch low, clear of the bar
    const shift = view.narrow ? -0.4 : 0.04;
    const T = R.clone().addScaledVector(upW, shift * d * tv);
    const frame: CameraFrame = { position: C.toArray() as Vec3, target: T.toArray() as Vec3, fov: READ_FOV };
    return { posW, quatW, frame };
  }

  private ensurePages(book: BookState): void {
    if (book.left || !book.geo) return;
    const g = book.geo;
    const right = pagePlane(g.pageW, g.pageH, null);
    right.quaternion.copy(basisQuat(g.spineToFore, UP, g.normal));
    right.position.copy(g.rightCentre);
    right.visible = false;
    book.node.add(right);

    const left = pagePlane(g.pageW, g.pageH, null);
    const leftQ = basisQuat(g.spineToFore.clone().negate(), UP, g.normal.clone().negate());
    if (book.cover) {
      // a child of the front board, so it opens with it: placed where it lies while closed
      const coverM = new Matrix4().compose(book.cover.position, book.coverHome, book.cover.scale);
      const pageM = new Matrix4().compose(g.leftCentre, leftQ, new Vector3(1, 1, 1));
      const inCover = coverM.invert().multiply(pageM);
      inCover.decompose(left.position, left.quaternion, left.scale);
      book.cover.add(left);
    } else {
      left.quaternion.copy(leftQ);
      left.position.copy(g.leftCentre);
      book.node.add(left);
    }
    left.visible = false;

    const leaf = new Leaf(g.pageW, g.pageH);
    leaf.group.quaternion.copy(basisQuat(g.spineToFore, UP, g.normal));
    leaf.group.position.copy(g.hinge).addScaledVector(g.spineToFore, g.inset);
    leaf.visible = false;
    book.node.add(leaf.group);

    book.left = left;
    book.right = right;
    book.leaf = leaf;
  }

  private dropPages(book: BookState): void {
    for (const m of [book.left, book.right]) {
      if (!m) continue;
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as MeshBasicMaterial).dispose();
    }
    book.leaf?.dispose();
    book.left = book.right = null;
    book.leaf = null;
  }
}

function setMap(mesh: Mesh, map: Texture | null): void {
  const m = mesh.material as MeshBasicMaterial;
  if (m.map === map) return;
  m.map = map;
  m.needsUpdate = true;
}
