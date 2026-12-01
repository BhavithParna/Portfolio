import { Box3, Matrix4, Quaternion, Raycaster, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { BOOK, coverAt, fallAt } from './book-path';

/**
 * The project books (direction 2). Each `book__<slug>` node stands on the lower shelf. Chosen, it
 * tips out of the row, falls to the surface under the shelf, lands flat with the cover up and the
 * cover opens; closed, it goes back the way it came, quicker. One book is out at a time.
 *
 * Asset contract: origin at the bottom centre of the footprint, +Y up, spine to the room; the
 * child `book__<slug>__cover` is the front board with its origin on the hinge line and turns
 * about its local up axis. Which side the cover is on, and which way it opens, are read from the
 * geometry, so a book modelled either way round works. Timing is in book-path.ts.
 */

export const BOOK_PREFIX = 'book__';
const BOOK_NAME = /^book__([a-z0-9-]+)$/;
const COVER_SUFFIX = '__cover';

/** Gives every `book__<slug>` node (and what hangs under it) its own prop id, whatever the export tagged. */
export function tagBooks(root: Object3D): string[] {
  const ids: string[] = [];
  root.traverse((o) => {
    if (!BOOK_NAME.test(o.name)) return;
    ids.push(o.name);
    o.traverse((c) => {
      if (c === o || typeof c.userData.prop === 'string') c.userData.prop = o.name;
    });
  });
  return ids;
}

type Phase = 'shelf' | 'falling' | 'opening' | 'open' | 'closing' | 'returning';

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
  /** World-space geometry of the move; null until the book is first chosen. */
  move: Move | null;
  onOpened: (() => void) | null;
  thud: boolean;
}

interface Move {
  /** Centre of the book in its own space, scaled to world size. */
  centre: Vector3;
  q0: Quaternion;
  q1: Quaternion;
  c0: Vector3;
  c1: Vector3;
  /** Unit vector along the shelf's edge about which the book tips (top toward the room). */
  tipAxis: Vector3;
  landing: BookLanding;
}

export interface BookLanding {
  /** Middle of the open spread on the surface (world). */
  centre: Vector3;
  /** Horizontal unit vector from the shelf into the room. */
  toRoom: Vector3;
  /** Size of the open spread: across (both boards) and deep (the book's height), metres. */
  width: number;
  depth: number;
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
const DOWN = new Vector3(0, -1, 0);

function localBox(node: Object3D, skip: Object3D | null = null): Box3 {
  const box = new Box3();
  const inv = new Matrix4().copy(node.matrixWorld).invert();
  node.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    if (skip) for (let p: Object3D | null = o; p && p !== node; p = p.parent) if (p === skip) return;
    mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
    _box.copy(mesh.geometry.boundingBox!).applyMatrix4(_m.multiplyMatrices(inv, mesh.matrixWorld));
    box.union(_box);
  });
  return box;
}

export class Bookshelf {
  private readonly books = new Map<string, BookState>();
  private current: string | null = null;
  private readonly ray = new Raycaster();

  constructor(private readonly deps: BookshelfDeps) {
    deps.root.updateMatrixWorld(true);
    deps.root.traverse((o) => {
      if (!BOOK_NAME.test(o.name)) return;
      const cover = o.getObjectByName(`${o.name}${COVER_SUFFIX}`) ?? o.children.find((c) => c.name.endsWith(COVER_SUFFIX)) ?? null;
      this.books.set(o.name, {
        id: o.name,
        node: o,
        cover,
        coverHome: cover ? cover.quaternion.clone() : new Quaternion(),
        coverSign: 1,
        homePos: o.position.clone(),
        homeQuat: o.quaternion.clone(),
        phase: 'shelf',
        t: 0,
        move: null,
        onOpened: null,
        thud: false,
      });
    });
  }

  get size(): number {
    return this.books.size;
  }

  owns(id: string): boolean {
    return this.books.has(id);
  }

  /** A book is moving (falling, opening, closing or going back): the frame loop must keep running. */
  get moving(): boolean {
    for (const b of this.books.values()) if (b.phase !== 'shelf' && b.phase !== 'open') return true;
    return false;
  }

  /** The book that is out (falling, open or opening), if any. */
  get out(): string | null {
    return this.current;
  }

  /**
   * Takes the book out. Returns where it lands (for the camera), or null if it is unknown. A book
   * already out is sent back. `onOpened` runs once the cover is open.
   */
  open(id: string, onOpened: () => void): BookLanding | null {
    const book = this.books.get(id);
    if (!book) return null;
    if (this.current && this.current !== id) this.close();
    book.move ??= this.plan(book);
    this.current = id;
    book.onOpened = onOpened;
    if (book.phase === 'open') {
      onOpened();
      book.onOpened = null;
    } else if (book.phase === 'shelf' || book.phase === 'returning' || book.phase === 'closing') {
      // from the slot, or caught on its way back: fall (again) from wherever it is in the path
      const u = book.phase === 'returning' ? 1 - Math.min(1, book.t / BOOK.returnSeconds) : book.phase === 'closing' ? 1 : 0;
      book.phase = u >= 1 ? 'opening' : 'falling';
      book.t = u >= 1 ? 0 : u * BOOK.fallSeconds;
      book.thud = u > BOOK.land;
      if (u === 0) this.deps.cue('book-slide', id, 0.7);
    }
    if (this.deps.reducedMotion) this.finish(book);
    return book.move.landing;
  }

  /** Sends the book that is out back to its slot. */
  close(): void {
    const book = this.current ? this.books.get(this.current) : null;
    this.current = null;
    if (!book) return;
    book.onOpened = null;
    if (this.deps.reducedMotion) {
      this.reset(book);
      return;
    }
    if (book.phase === 'open' || book.phase === 'opening') {
      // close from however far open the cover is
      const angle = book.phase === 'open' ? BOOK.coverAngle : coverAt(book.t);
      book.phase = 'closing';
      book.t = BOOK.closeSeconds * (1 - Math.sqrt(Math.min(1, angle / BOOK.coverAngle)));
      this.deps.cue('book-page', book.id, 0.5);
    } else if (book.phase === 'falling') {
      book.phase = 'returning';
      book.t = BOOK.returnSeconds * (1 - Math.min(1, book.t / BOOK.fallSeconds));
    }
  }

  update(dt: number): void {
    for (const book of this.books.values()) {
      if (book.phase === 'shelf' || book.phase === 'open') continue;
      book.t += dt;
      switch (book.phase) {
        case 'falling': {
          const u = Math.min(1, book.t / BOOK.fallSeconds);
          this.place(book, u);
          if (!book.thud && u >= BOOK.land) {
            book.thud = true;
            this.deps.cue('book-thud', book.id);
          }
          if (u >= 1) {
            book.phase = 'opening';
            book.t = 0;
            if (book.cover) this.deps.cue('book-page', book.id);
          }
          break;
        }
        case 'opening': {
          const done = !book.cover || book.t >= BOOK.openSeconds;
          this.swing(book, done ? BOOK.coverAngle : coverAt(book.t));
          if (done) {
            book.phase = 'open';
            const fn = book.onOpened;
            book.onOpened = null;
            fn?.();
          }
          break;
        }
        case 'closing': {
          const done = !book.cover || book.t >= BOOK.closeSeconds;
          this.swing(book, done ? 0 : coverAt(book.t, true));
          if (done) {
            book.phase = 'returning';
            book.t = 0;
          }
          break;
        }
        case 'returning': {
          const u = 1 - Math.min(1, book.t / BOOK.returnSeconds);
          this.place(book, u, false);
          if (u <= 0) this.reset(book);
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

  private finish(book: BookState): void {
    this.place(book, 1);
    this.swing(book, BOOK.coverAngle);
    book.phase = 'open';
    const fn = book.onOpened;
    book.onOpened = null;
    fn?.();
  }

  private reset(book: BookState): void {
    book.node.position.copy(book.homePos);
    book.node.quaternion.copy(book.homeQuat);
    if (book.cover) book.cover.quaternion.copy(book.coverHome);
    book.phase = 'shelf';
    book.t = 0;
    book.thud = false;
  }

  private swing(book: BookState, angle: number): void {
    if (!book.cover) return;
    book.cover.quaternion.copy(book.coverHome).multiply(_q.setFromAxisAngle(UP, angle * book.coverSign));
  }

  /** The book `u` of the way along its fall. */
  private place(book: BookState, u: number, bounce = true): void {
    const mv = book.move;
    if (!mv) return;
    const s = fallAt(u);
    const q = _q.copy(mv.q0).slerp(mv.q1, s.turn);
    if (s.tip > 0) q.premultiply(_q2.setFromAxisAngle(mv.tipAxis, BOOK.tip * s.tip));
    const c = _v.copy(mv.c0);
    c.x += (mv.c1.x - mv.c0.x) * s.slide;
    c.z += (mv.c1.z - mv.c0.z) * s.slide;
    c.y = mv.c1.y + (mv.c0.y - mv.c1.y) * (1 - s.drop) + (bounce ? BOOK.bounce * s.lift : 0);
    // world pose of the node's origin, then into its parent's space
    const origin = c.sub(new Vector3().copy(mv.centre).applyQuaternion(q));
    const parent = book.node.parent;
    if (parent) {
      parent.updateWorldMatrix(true, false);
      parent.worldToLocal(origin);
      parent.getWorldQuaternion(_q2).invert();
      book.node.quaternion.copy(_q2).multiply(q);
    } else {
      book.node.quaternion.copy(q);
    }
    book.node.position.copy(origin);
  }

  /** Works out where the book lands and how it lies, from its geometry and the scene under it. */
  private plan(book: BookState): Move {
    const node = book.node;
    node.updateWorldMatrix(true, true);
    const scale = node.getWorldScale(new Vector3());
    const q0 = node.getWorldQuaternion(new Quaternion());
    const box = localBox(node);
    const size = box.getSize(new Vector3()).multiply(scale);
    const centreLocal = box.getCenter(new Vector3());
    const centre = centreLocal.clone().multiply(scale);
    const c0 = centreLocal.clone().applyMatrix4(node.matrixWorld);

    // local axes: Y up; the thinner of X and Z is the thickness, the other runs spine to fore-edge
    const thinX = size.x <= size.z;
    const thickness = thinX ? size.x : size.z;
    const depth = thinX ? size.z : size.x;
    const height = size.y;
    const depthAxis = new Vector3(thinX ? 0 : 1, 0, thinX ? 1 : 0);
    const thinAxis = new Vector3(thinX ? 1 : 0, 0, thinX ? 0 : 1);

    // the spine faces the room
    const toRoom = depthAxis.clone().applyQuaternion(q0);
    toRoom.y = 0;
    toRoom.normalize();
    const want = new Vector3().copy(this.deps.roomPoint).sub(c0);
    want.y = 0;
    if (toRoom.dot(want) < 0) toRoom.negate();

    // which side the front cover is on: the cover child if there is one, else a book read from the
    // room has its front board on the reader's right
    const normal = thinAxis.clone();
    if (book.cover) {
      const body = localBox(node, book.cover).getCenter(new Vector3());
      const inv = new Matrix4().copy(node.matrixWorld).invert();
      book.cover.updateWorldMatrix(true, true);
      const coverBox = new Box3();
      book.cover.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
        coverBox.union(_box.copy(mesh.geometry.boundingBox!).applyMatrix4(_m.multiplyMatrices(inv, mesh.matrixWorld)));
      });
      const coverCentre = coverBox.getCenter(new Vector3());
      if (coverCentre.clone().sub(body).dot(normal) < 0) normal.negate();
      // which way the board swings: its free edge must lift toward the cover side
      const hinge = book.cover.position.clone();
      const edge = coverCentre.clone().sub(hinge);
      const axis = UP.clone().applyQuaternion(book.coverHome);
      book.coverSign = new Vector3().crossVectors(axis, edge).dot(normal) >= 0 ? 1 : -1;
    } else {
      const right = new Vector3().crossVectors(toRoom.clone().negate(), UP);
      if (normal.clone().applyQuaternion(q0).dot(right) < 0) normal.negate();
    }

    // lying flat: the cover faces up, the top of the page points away from the room
    const away = toRoom.clone().negate();
    const local = new Matrix4().makeBasis(normal, UP, new Vector3().crossVectors(normal, UP));
    const world = new Matrix4().makeBasis(UP, away, new Vector3().crossVectors(UP, away));
    const q1 = new Quaternion().setFromRotationMatrix(world.multiply(local.transpose()));
    const across = new Vector3().crossVectors(UP, away); // along the shelf

    const spot = this.findSurface(c0, toRoom, across, depth, height);
    const c1 = spot.clone();
    c1.y += thickness / 2 + 0.002;
    // the spine, once the book lies there
    const spine = toRoom.clone().applyQuaternion(_q.copy(q0).invert()).applyQuaternion(q1);
    const landing: BookLanding = {
      centre: book.cover ? c1.clone().addScaledVector(spine, depth / 2) : c1.clone(),
      toRoom,
      width: book.cover ? depth * 2 : depth,
      depth: height,
    };
    // tipping: the top comes toward the room, about the axis along the shelf
    const tipAxis = new Vector3().crossVectors(UP, toRoom).normalize();
    return { centre, q0, q1, c0, c1, tipAxis, landing };
  }

  /** First level, clear place under the shelf edge: rays down from in front of the book. */
  private findSurface(c0: Vector3, toRoom: Vector3, across: Vector3, depth: number, height: number): Vector3 {
    const targets: Object3D[] = [];
    this.deps.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      for (let p: Object3D | null = o; p; p = p.parent) if (BOOK_NAME.test(p.name)) return;
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material | undefined;
      if (!mat || mat.transparent || mesh.name === 'sky_backdrop') return;
      targets.push(mesh);
    });
    const hitBelow = (p: Vector3): { y: number; flat: boolean } | null => {
      this.ray.set(p, DOWN);
      this.ray.far = 4;
      const hit = this.ray.intersectObjects(targets, false)[0];
      if (!hit) return null;
      const n = hit.face ? _v.copy(hit.face.normal).transformDirection(hit.object.matrixWorld) : UP;
      // furniture only: a book does not come down on the Lego or the laptop
      let onProp = false;
      for (let o: Object3D | null = hit.object; o; o = o.parent) if (typeof o.userData.prop === 'string') onProp = true;
      return { y: hit.point.y, flat: Math.abs(n.y) > 0.9 && !onProp };
    };
    let best: { p: Vector3; spread: number } | null = null;
    const hx = depth / 2;
    const hz = height / 2;
    for (const pull of [0.17, 0.26, 0.36, 0.48, 0.6]) {
      for (const side of [0, 0.14, -0.14, 0.3, -0.3, 0.46, -0.46]) {
        const p = c0.clone().addScaledVector(toRoom, pull + hz).addScaledVector(across, side);
        const mid = hitBelow(p);
        // the shelf itself, or nothing: not a landing place
        if (!mid || !mid.flat || c0.y - mid.y < 0.12) continue;
        let spread = 0;
        for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5]] as const) {
          const corner = hitBelow(p.clone().addScaledVector(across, a * hx).addScaledVector(toRoom, b * hz));
          spread = Math.max(spread, corner ? Math.abs(corner.y - mid.y) + (corner.flat ? 0 : 0.05) : 1);
        }
        const at = new Vector3(p.x, mid.y, p.z);
        if (spread < 0.015) return at;
        if (!best || spread < best.spread) best = { p: at, spread };
      }
    }
    if (best) return best.p;
    // nothing under the shelf at all: half a metre down, in front of the slot
    return c0.clone().addScaledVector(toRoom, 0.25 + hz).setY(c0.y - 0.5);
  }
}
