import {
  BoxGeometry,
  CanvasTexture,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Raycaster,
  Vector3,
  type Material,
  type Object3D,
} from "three";

/**
 * What the tape changes in the room itself (engine/scare.ts): two shadows stand in the strip of light
 * under the door, then the light goes out and stays out until the page is reloaded. The door is not
 * a prop: nothing here can be clicked or walked into, so none of it can get in the way.
 *
 * (Taking the hoodie off the desk chair was tried and dropped: the chair's mesh is unfinished under
 * the hoodie, so the bare chair looked broken rather than wrong.)
 */

/**
 * The light under the door and what happens to it. What the eye reads as that light is mostly
 * baked into the door and the floor (the live strip, door__gap_glow, sits behind the leaf), so the
 * shadows are drawn in front of the door:
 *   - feet: two soft shadows standing in the gap (rounded, unequal, a little apart, blurred into the
 *     light), on a thin upright card against the leaf, plus their spill a few centimetres onto the
 *     floor inside the room, on a card lying on the floor. One small canvas draws both.
 *   - the light going out: one dark strip the width of the door over the gap. It stays after the
 *     tape; the feet go with it.
 */
export class DoorGap {
  private readonly glow: Mesh | null;
  private readonly base: { intensity: number } | null;
  private readonly feet: Mesh[] = [];
  private seal: Mesh | null = null;
  private readonly along = new Vector3();
  private readonly out = new Vector3();
  private readonly foot = new Vector3();
  private width = 0.8;
  private shift = -1;
  private gapCanvas: HTMLCanvasElement | null = null;
  private floorCanvas: HTMLCanvasElement | null = null;
  private readonly textures: CanvasTexture[] = [];
  private readonly mats: MeshBasicMaterial[] = [];

  constructor(
    private readonly root: Object3D,
    /** Any point inside the room (the TV): which side of the door is in. */
    inside: Vector3,
  ) {
    this.glow = (root.getObjectByName("door__gap_glow") as Mesh | undefined) ?? null;
    const m = this.glow?.material as (Material & { emissiveIntensity?: number }) | undefined;
    // its own level, remembered on the mesh the first time (a later tape may find it already out)
    if (this.glow && m) this.glow.userData.horrorGlow ??= m.emissiveIntensity ?? 1;
    this.base = this.glow && m ? { intensity: this.glow.userData.horrorGlow as number } : null;
    this.seal = (root.getObjectByName("horror:door-seal") as Mesh | undefined) ?? null;
    const g = this.glow;
    if (!g || typeof document === "undefined") return;
    g.geometry.computeBoundingBox();
    const box = g.geometry.boundingBox!.clone().applyMatrix4(g.matrixWorld);
    const size = box.getSize(new Vector3());
    const centre = box.getCenter(new Vector3());
    // the strip runs along its longer horizontal side; `out` points into the room
    const alongX = size.x >= size.z;
    this.along.set(alongX ? 1 : 0, 0, alongX ? 0 : 1);
    this.width = alongX ? size.x : size.z;
    this.out.set(alongX ? 0 : 1, 0, alongX ? 1 : 0);
    if (this.out.dot(_d.copy(inside).sub(centre)) < 0) this.out.negate();
    // the face of the door leaf, found by looking back at it from the room just above the floor
    const from = _d
      .copy(centre)
      .addScaledVector(this.out, 1)
      .setY(box.min.y + 0.03);
    const ray = new Raycaster(from, this.out.clone().negate(), 0, 1.2);
    const hit = ray.intersectObject(root, true).find((h) => !h.object.name.startsWith("horror:"));
    this.foot.copy(hit ? hit.point : centre).setY(box.min.y);
    this.foot.addScaledVector(this.out, 0.004);
    // the two cards: upright in the gap, and flat on the floor in front of it
    const yaw = Math.atan2(this.out.x, this.out.z);
    this.gapCanvas = makeCanvas(256, 32);
    this.floorCanvas = makeCanvas(256, 32);
    for (const [cv, upright] of [
      [this.gapCanvas, true],
      [this.floorCanvas, false],
    ] as const) {
      const tex = new CanvasTexture(cv);
      const mat = new MeshBasicMaterial({
        color: 0x000000,
        alphaMap: tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: DoubleSide,
      });
      // the floor card sits on the floor: lift it a hair and let it win the depth test
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      const deep = SPILL;
      const card = new Mesh(new PlaneGeometry(FEET_SPAN, upright ? FEET_GAP : deep), mat);
      card.name = "horror:feet";
      card.raycast = () => undefined;
      card.visible = false;
      if (upright) {
        card.rotation.set(0, yaw, 0);
        // over the lit band the eye reads as the gap (it stands a little proud of the leaf)
        card.position
          .copy(this.foot)
          .addScaledVector(this.out, BAND)
          .setY(this.foot.y + FEET_GAP / 2);
      } else {
        // flat, its top edge (v = 1) against the door, reaching SPILL into the room
        card.rotation.set(-Math.PI / 2, 0, 0, "XYZ");
        card.rotateOnWorldAxis(_up, yaw);
        card.position
          .copy(this.foot)
          .addScaledVector(this.out, deep / 2)
          .setY(this.foot.y + SILL);
      }
      card.updateMatrixWorld(true);
      root.add(card);
      this.feet.push(card);
      this.textures.push(tex);
      this.mats.push(mat);
    }
    this.drawFeet(0);
  }

  /** The shadows: 0..1 present; `shift` 0..1 through the one weight change. */
  setFeet(k: number, shift = 0): void {
    if (!this.feet.length) return;
    const [gapMat, floorMat] = this.mats;
    if (gapMat) gapMat.opacity = 0.55 * k;
    if (floorMat) floorMat.opacity = 0.92 * k;
    for (const f of this.feet) f.visible = k > 0.002;
    if (Math.abs(shift - this.shift) > 0.02 || (shift === 1 && this.shift !== 1)) this.drawFeet(shift);
  }

  /** Two feet, seen from the room through the gap; `shift` moves the weight onto the left one. */
  private drawFeet(shift: number): void {
    this.shift = shift;
    const w = 256;
    const h = 32;
    // positions and widths in metres across FEET_SPAN (centred on the door's middle, a little off it)
    const feet = [
      { x: -0.085 - 0.012 * shift, w: 0.07 + 0.012 * shift },
      { x: 0.06 + 0.028 * shift, w: 0.085 - 0.01 * shift },
    ];
    const px = (m: number) => (m / FEET_SPAN + 0.5) * w;
    for (const [cv, floor] of [
      [this.gapCanvas, false],
      [this.floorCanvas, true],
    ] as const) {
      const g = cv?.getContext("2d");
      if (!cv || !g) continue;
      g.clearRect(0, 0, w, h);
      g.filter = `blur(${floor ? 6 : 3}px)`;
      g.fillStyle = "#fff";
      for (const f of feet) {
        const x0 = px(f.x - f.w / 2);
        const x1 = px(f.x + f.w / 2);
        g.beginPath();
        // rounded ends; on the floor the spill narrows and fades away from the door (v = 0 is the room side)
        if (floor) {
          // the spill on the floor in front of the leaf: rounded, fading into the room
          g.ellipse((x0 + x1) / 2, 0, (x1 - x0) / 2 + 2, h * 0.85, 0, 0, Math.PI);
        } else g.roundRect(x0, 4, x1 - x0, h - 4, 8);
        g.fill();
      }
      g.filter = "none";
      if (floor) {
        // fade out into the room
        g.globalCompositeOperation = "destination-in";
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = "source-over";
      }
    }
    for (const t of this.textures) t.needsUpdate = true;
  }

  /** The light under the door, 0..1 of normal. Below 1 a dark strip covers the gap. */
  setGlow(k: number): void {
    const g = this.glow;
    if (!g || !this.base) return;
    const m = g.material as Material & { emissiveIntensity?: number };
    if (m.emissiveIntensity !== undefined) m.emissiveIntensity = this.base.intensity * k;
    g.visible = k > 0.01;
    if (k < 0.999 && !this.seal) {
      const s = new Mesh(
        new BoxGeometry(1, 1, 1),
        new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false }),
      );
      s.name = "horror:door-seal";
      s.raycast = () => undefined;
      const alongX = this.along.x !== 0;
      s.scale.set(alongX ? this.width : SEAL_DEEP, GAP, alongX ? SEAL_DEEP : this.width);
      // deep enough to cover the warm line on the floor just in front of the gap too
      s.position
        .copy(this.foot)
        .addScaledVector(this.out, SEAL_DEEP / 2 - 0.002)
        .setY(this.foot.y + GAP / 2);
      s.updateMatrixWorld(true);
      this.root.add(s);
      this.seal = s;
    }
    if (this.seal) {
      (this.seal.material as MeshBasicMaterial).opacity = 0.97 * (1 - k);
      this.seal.visible = k < 0.999;
    }
  }

  /** The feet go; the dark strip (if the light went out) stays in the room. */
  dispose(): void {
    for (const f of this.feet) {
      f.removeFromParent();
      f.geometry.dispose();
    }
    this.feet.length = 0;
    for (const m of this.mats) m.dispose();
    for (const t of this.textures) t.dispose();
    this.gapCanvas = this.floorCanvas = null;
  }
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Height of the gap under the door that reads as lit, metres. */
const GAP = 0.03;
/** How far the dark strip reaches out over the floor from the door, metres. */
const SEAL_DEEP = 0.045;
/** Width of the cards the feet are drawn on, and how far their shadow spills into the room, metres. */
const FEET_SPAN = 0.48;
const SPILL = 0.06;
/** Height of the feet's card against the foot of the leaf (the lit band the eye reads as the gap). */
const FEET_GAP = 0.03;
/** How far in front of the leaf's face that lit band is, metres (found by eye in the room). */
const BAND = 0.025;
/** Height of the lit sill in front of the leaf that the floor card lies on, metres (found by eye). */
const SILL = 0.018;
const _d = new Vector3();
const _up = new Vector3(0, 1, 0);
