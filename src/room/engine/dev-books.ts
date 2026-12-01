import { BoxGeometry, Box3, Group, Mesh, MeshBasicMaterial, Vector3, type Object3D } from 'three';
import { projects } from '../../lib/projects';
import { BOOK_PREFIX } from './books';

/**
 * Development only (`?devbooks=1`): stands eleven plain box books on the lower shelf when the
 * asset set has no `book__<slug>` nodes yet, built to the asset contract (origin at the bottom
 * centre, spine to the room, a `__cover` child hinged at the spine), so the bookshelf code can be
 * tried before the modelled books arrive. Never called in a production build.
 */
const COLOURS = ['#b5533c', '#2f6b68', '#b98a2e', '#c49a3a', '#5d6b34', '#d9cfae', '#4b6f8f', '#6a3b6e', '#2d4a78', '#7c2f3e', '#2a2623'];

export function addDevBooks(root: Object3D): boolean {
  root.updateMatrixWorld(true);
  const shelf = root.getObjectByName('shelf_a');
  if (!shelf) return false;
  const box = new Box3().setFromObject(shelf);
  const size = box.getSize(new Vector3());
  // the shelf runs along its longer horizontal side; the room is on the side away from the wall
  const alongZ = size.z >= size.x;
  const length = alongZ ? size.z : size.x;
  const old = root.getObjectByName('books');
  if (old) old.visible = false;
  const n = projects.length;
  const span = Math.min(length * 0.8, n * 0.05);
  projects.forEach((p, i) => {
    const h = 0.2 + 0.03 * ((i * 7) % 4);
    const t = 0.028 + 0.006 * ((i * 5) % 3);
    const d = 0.145;
    const book = new Group();
    book.name = `${BOOK_PREFIX}${p.slug}`;
    book.userData.prop = book.name;
    const mat = new MeshBasicMaterial({ color: COLOURS[i % COLOURS.length]! });
    mat.color.multiplyScalar(0.3);
    const page = new MeshBasicMaterial({ color: '#4d4636' });
    // local: X runs fore-edge to spine (+X is the spine), Z is the thickness, the front board on -Z
    const body = new Mesh(new BoxGeometry(d, h, t), page);
    body.position.y = h / 2;
    const spine = new Mesh(new BoxGeometry(0.004, h, t + 0.008), mat);
    spine.position.set(d / 2, h / 2, 0);
    const backBoard = new Mesh(new BoxGeometry(d + 0.004, h, 0.004), mat);
    backBoard.position.set(0, h / 2, t / 2 + 0.002);
    const coverGeo = new BoxGeometry(d + 0.004, h, 0.004);
    coverGeo.translate(-(d + 0.004) / 2, h / 2, 0);
    const cover = new Mesh(coverGeo, mat);
    cover.name = `${book.name}__cover`;
    cover.position.set(d / 2 + 0.002, 0, -t / 2 - 0.002);
    book.add(body, spine, backBoard, cover);
    const u = (i + 0.5) / n - 0.5;
    if (alongZ) {
      // wall on the low-x side (the shelf hangs on the x = 0 wall): spine toward +x
      book.position.set((box.min.x + box.max.x) / 2 - 0.02, box.max.y, (box.min.z + box.max.z) / 2 + u * span);
    } else {
      book.position.set((box.min.x + box.max.x) / 2 + u * span, box.max.y, (box.min.z + box.max.z) / 2 - 0.02);
      book.rotation.y = Math.PI / 2;
    }
    root.add(book);
  });
  return true;
}
