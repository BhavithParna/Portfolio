import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  FrontSide,
  Group,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
  type Side,
  type Texture,
} from "three";
import { curlPoint } from "./book-path";

/**
 * Page surfaces: flat page planes and the curling leaf of a page turn. Unlit on purpose: the
 * page has to read whatever the lamp is doing (the room's grade still passes over it).
 */

/** Paper is drawn a little brighter than the canvas colour: AgX and the grade take some back. */
export const PAGE_GAIN = 1.3;

export function canvasTexture(canvas: HTMLCanvasElement, anisotropy: number): CanvasTexture {
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  return t;
}

export function pageMaterial(map: Texture | null, side: Side = FrontSide, gain = PAGE_GAIN): MeshBasicMaterial {
  const m = new MeshBasicMaterial({
    map,
    side,
    color: new Color(gain, gain, gain),
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.name = "reading_page";
  return m;
}

/** A flat page: a plane `w` by `h` metres, +x across, +y up, facing +z. */
export function pagePlane(w: number, h: number, map: Texture | null, gain = PAGE_GAIN): Mesh {
  const mesh = new Mesh(new PlaneGeometry(w, h), pageMaterial(map, FrontSide, gain));
  mesh.name = "reading_page";
  mesh.renderOrder = 2;
  mesh.raycast = () => undefined;
  return mesh;
}

/**
 * The turning leaf, in its own frame: pivot along +y through the origin, lying along +x when
 * theta is 0, facing +z. Front shows the page it turns away; back the page it brings.
 */
export class Leaf {
  readonly group = new Group();
  private readonly front: Mesh;
  private readonly back: Mesh;
  private readonly geoFront: BufferGeometry;
  private readonly geoBack: BufferGeometry;
  private readonly pos: BufferAttribute;
  private readonly col: BufferAttribute;
  private readonly cols: number;
  private readonly rows: number;
  private readonly n = new Vector3();

  constructor(
    private readonly w: number,
    private readonly h: number,
    segX = 26,
    segY = 8,
  ) {
    this.cols = segX + 1;
    this.rows = segY + 1;
    const count = this.cols * this.rows;
    this.pos = new BufferAttribute(new Float32Array(count * 3), 3);
    this.col = new BufferAttribute(new Float32Array(count * 3), 3);
    const uvF = new Float32Array(count * 2);
    const uvB = new Float32Array(count * 2);
    const idx: number[] = [];
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const k = j * this.cols + i;
        const s = i / segX;
        const v = j / segY;
        uvF[k * 2] = s;
        uvF[k * 2 + 1] = v;
        uvB[k * 2] = 1 - s;
        uvB[k * 2 + 1] = v;
        if (i < segX && j < segY) {
          const a = k;
          const b = k + 1;
          const c = k + this.cols;
          const d = c + 1;
          idx.push(a, b, d, a, d, c);
        }
      }
    }
    const make = (uv: Float32Array) => {
      const g = new BufferGeometry();
      g.setAttribute("position", this.pos);
      g.setAttribute("color", this.col);
      g.setAttribute("uv", new BufferAttribute(uv, 2));
      g.setIndex(idx);
      return g;
    };
    this.geoFront = make(uvF);
    this.geoBack = make(uvB);
    const mat = (side: Side) => {
      const m = pageMaterial(null, side);
      m.vertexColors = true;
      m.polygonOffset = false;
      return m;
    };
    this.front = new Mesh(this.geoFront, mat(FrontSide));
    this.back = new Mesh(this.geoBack, mat(BackSide));
    for (const m of [this.front, this.back]) {
      m.frustumCulled = false;
      m.renderOrder = 3;
      m.raycast = () => undefined;
      this.group.add(m);
    }
    this.group.name = "reading_leaf";
    this.set(0);
  }

  setMaps(front: Texture | null, back: Texture | null): void {
    (this.front.material as MeshBasicMaterial).map = front;
    (this.back.material as MeshBasicMaterial).map = back;
    (this.front.material as MeshBasicMaterial).needsUpdate = true;
    (this.back.material as MeshBasicMaterial).needsUpdate = true;
  }

  /** Bends the leaf to `theta` (radians at the spine). `lift` raises it off the page, metres. */
  set(theta: number, lift = 0.0012): void {
    const p = this.pos.array as Float32Array;
    const c = this.col.array as Float32Array;
    for (let j = 0; j < this.rows; j++) {
      const v = j / (this.rows - 1);
      for (let i = 0; i < this.cols; i++) {
        const s = i / (this.cols - 1);
        const q = curlPoint(s, v, theta);
        const k = (j * this.cols + i) * 3;
        p[k] = q.x * this.w;
        p[k + 1] = (v - 0.5) * this.h;
        p[k + 2] = q.z * this.w + lift;
        // shade: the leaf darkens as it turns edge-on to the reader, a little more in the bend
        this.n.set(-Math.sin(q.slope), 0, Math.cos(q.slope));
        const facing = Math.abs(this.n.z);
        const shade = 0.62 + 0.38 * facing;
        c[k] = c[k + 1] = c[k + 2] = shade;
      }
    }
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }

  set visible(on: boolean) {
    this.group.visible = on;
  }

  dispose(): void {
    this.geoFront.dispose();
    this.geoBack.dispose();
    (this.front.material as MeshBasicMaterial).dispose();
    (this.back.material as MeshBasicMaterial).dispose();
    this.group.removeFromParent();
  }
}
