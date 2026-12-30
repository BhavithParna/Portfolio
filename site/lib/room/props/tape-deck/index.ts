import {
  CanvasTexture,
  LinearMipmapLinearFilter,
  Matrix4,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { TAPE_DECK_ID, TAPE_IDS, TAPE_VOLUME_ID } from "../../engine/tape-deck-load";
import { clampVolume, nextVolume, volumeLabel, type MusicState } from "../../sound/music";
import { MONO, READ } from "../_shared/palette";
import { defineProp, type PropContext, type PropModule, type PropPointerEvent } from "../types";

/**
 * The cassette deck by the TV and its tapes (engine/tape-deck-load.ts adds them to the room).
 * One tape per playlist (sound/music.ts reads music/index.json after the entry click); the tape in
 * the deck is playing. Clicking a tape takes it into the deck (the one there goes back to its place)
 * and the music changes to it; at the deck, clicking the deck skips to the next song. Everything is
 * on the objects: each tape's label carries its playlist name, the deck's display the song.
 * The deck's right-hand knob is the volume (prop `tape_volume`, engine/tape-deck-load.ts): drag, wheel or click it,
 * the display says `VOL n` for a moment, the level is remembered (sound/music.ts).
 * The reels turn while the music element plays (its own state and rate: sound off, a hidden tab or
 * the TV's horror event slowing the song all show in the reels).
 */

/** Shell colours, by slot (deck order). */
const SHELLS = ["#2a2725", "#d6cebd", "#3a2c24", "#232a31", "#c4bba8", "#2f2d2b", "#4a3a2c", "#dcd5c6"];
/** The thin coloured band on each label. */
const STRIPES = ["#8a3b2e", "#3f5d73", "#6b7a3c", "#b0873a", "#5e4466", "#2f6b62", "#9a5a3a", "#4a4f8a"];
const PAPER = "#e4dac3";
const INK = "#1c1612";
/** Seconds: door opens, a tape flies, door closes. */
const T_DOOR = 0.3;
const T_FLY = 0.62;
const DOOR_OPEN = (22 * Math.PI) / 180;
/** Reel speeds (radians a second at rate 1): the supply reel is fuller, so slower. */
const REEL = { l: 1.6, r: 2.3 };
/** The volume knob turns this far either side of straight up (radians): 0 at -135 degrees, 10 at +135. */
const KNOB_SWEEP = (135 * Math.PI) / 180;
/** Seconds the display shows `VOL n` after the knob last moved. */
const VOL_SHOW = 1.4;
/** Pixels of drag (up or right) for the knob's whole travel, and of wheel per notch. */
const DRAG_PX = 240;
const WHEEL_PX = 90;

// ---------------------------------------------------------------------------------------------
// canvases

const LW = 768;
const LH = 405;
/** The label's window hole, as fractions of its width / height from the top (room-src/tape_deck.py). */
const HOLE_TOP = 0.33;
const HOLE_BOTTOM = 0.742;

function paintLabel(g: CanvasRenderingContext2D, name: string, slot: number): void {
  g.fillStyle = PAPER;
  g.fillRect(0, 0, LW, LH);
  // a little unevenness in the paper
  const grad = g.createLinearGradient(0, 0, LW, LH);
  grad.addColorStop(0, "rgba(255,250,235,0.18)");
  grad.addColorStop(1, "rgba(90,70,40,0.10)");
  g.fillStyle = grad;
  g.fillRect(0, 0, LW, LH);
  // ruled line under the name, the coloured band at the foot
  const band = HOLE_TOP * LH;
  g.fillStyle = "rgba(60,45,30,0.35)";
  g.fillRect(LW * 0.06, band - 16, LW * 0.88, 2);
  g.fillStyle = STRIPES[slot % STRIPES.length]!;
  g.fillRect(0, HOLE_BOTTOM * LH + 26, LW, 30);
  if (!name) return;
  g.fillStyle = INK;
  g.textBaseline = "alphabetic";
  g.textAlign = "center";
  const maxW = LW * 0.86;
  let size = 96;
  let text = name;
  g.font = `500 ${size}px ${READ}`;
  while (g.measureText(text).width > maxW && size > 50) {
    size -= 2;
    g.font = `500 ${size}px ${READ}`;
  }
  while (g.measureText(text).width > maxW && text.length > 2) text = `${text.slice(0, -2).trimEnd()}…`;
  g.fillText(text, LW / 2, band - 26);
}

const RW = 744;
const RH = 96;

function paintReadout(g: CanvasRenderingContext2D, title: string, time: string, on: boolean): void {
  g.fillStyle = "#0d0905";
  g.fillRect(0, 0, RW, RH);
  if (!on) return;
  g.fillStyle = "#d99a4e";
  g.textBaseline = "middle";
  g.font = `400 46px ${MONO}`;
  g.textAlign = "right";
  const tw = time ? g.measureText(time).width : 0;
  if (time) g.fillText(time, RW - 22, RH / 2 + 2);
  g.textAlign = "left";
  const maxW = RW - 44 - (tw ? tw + 30 : 0);
  let text = title;
  while (text.length > 1 && g.measureText(text).width > maxW) text = `${text.slice(0, -2).trimEnd()}…`;
  g.fillText(text, 22, RH / 2 + 2);
}

function canvasTex(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: CanvasTexture } {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return { c, g, t };
}

// ---------------------------------------------------------------------------------------------
// the shared deck (one per room: every module of this definition talks to it)

const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

interface Flight {
  node: Object3D;
  from: { p: Vector3; q: Quaternion };
  to: { p: Vector3; q: Quaternion };
  t0: number;
  dur: number;
  lift: number;
}

function find(nodes: readonly Object3D[], name: string): Object3D | null {
  for (const n of nodes) {
    const o = n.name === name ? n : n.getObjectByName(name);
    if (o) return o;
  }
  return null;
}

function meshesUnder(o: Object3D | null): Mesh[] {
  const out: Mesh[] = [];
  o?.traverse((x) => {
    if ((x as Mesh).isMesh) out.push(x as Mesh);
  });
  return out;
}

function materialsOf(m: Mesh): Material[] {
  return Array.isArray(m.material) ? m.material : [m.material];
}

/** The label's and the shell's own materials on one tape (cloned per prop by the loader). */
function tapeMaterials(
  root: Object3D | null,
  labelName: string,
): { label: MeshStandardMaterial[]; shell: MeshStandardMaterial[] } {
  const label: MeshStandardMaterial[] = [];
  const shell: MeshStandardMaterial[] = [];
  for (const m of meshesUnder(root)) {
    for (const mat of materialsOf(m) as MeshStandardMaterial[]) {
      if (/tape_label/.test(mat.name) || m.name.startsWith(labelName)) {
        if (!label.includes(mat)) label.push(mat);
      } else if (/tape_shell/.test(mat.name) && !shell.includes(mat)) shell.push(mat);
    }
  }
  return { label, shell };
}

/** The hub's turning axis in its pivot's space: the thin direction of the hub mesh. */
function hubAxis(pivot: Object3D): Vector3 {
  const mesh = meshesUnder(pivot)[0];
  if (!mesh) return new Vector3(0, 0, 1);
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const s = mesh.geometry.boundingBox!.getSize(new Vector3());
  const local =
    s.x <= s.y && s.x <= s.z ? new Vector3(1, 0, 0) : s.y <= s.z ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1);
  // mesh space -> pivot space (the mesh's own rotation, if any)
  return local.applyQuaternion(mesh.quaternion).normalize();
}

class Deck {
  readonly ctxs = new Map<string, PropContext>();
  private mounted = false;
  private door: Object3D | null = null;
  private doorRest = new Quaternion();
  private doorAxis = new Vector3(1, 0, 0);
  private dtape: Object3D | null = null;
  private dmats: ReturnType<typeof tapeMaterials> = { label: [], shell: [] };
  private dhubs: { node: Object3D; axis: Vector3; speed: number }[] = [];
  /** The deck tape's left hub at rest, in its parent's space (the hub itself turns). */
  private dhubRest = new Matrix4();
  private tapes: {
    id: string;
    group: Object3D;
    home: { p: Vector3; q: Quaternion };
    hub: Object3D | null;
    mats: ReturnType<typeof tapeMaterials>;
    label: ReturnType<typeof canvasTex> | null;
  }[] = [];
  private readout: ReturnType<typeof canvasTex> | null = null;
  private unregister: (() => void) | null = null;
  private music: PropContext["music"] | undefined;
  private offMusic: (() => void) | null = null;
  private st: MusicState | null = null;
  /** Tape in the deck as shown (it changes once the tape is in). */
  private inDeck = -1;
  private count = 0;
  private queue: number | null = null;
  private time = 0;
  private busyUntil = 0;
  private doorTarget = 0;
  private doorAngle = 0;
  private flights: Flight[] = [];
  private steps: { at: number; run: () => void }[] = [];
  private readoutKey = "";
  focused = false;
  /** The pointer is over the volume knob (set by its module). */
  knobHover = false;
  private knob: Object3D | null = null;
  private knobAngle = 0;
  private showVolUntil = -1;
  private reduced = false;

  get volumePosition(): number {
    return this.music?.volumePosition ?? 0.4;
  }

  get hasTapes(): boolean {
    return this.count > 0;
  }

  get animating(): boolean {
    return (
      this.time < this.busyUntil ||
      this.flights.length > 0 ||
      (this.focused && !!this.music?.transport.playing) ||
      this.time < this.showVolUntil ||
      this.knobMoving
    );
  }

  private get knobGoal(): number {
    return (clampVolume(this.music?.volumePosition ?? 0.4) - 0.5) * 2 * KNOB_SWEEP;
  }

  private get knobMoving(): boolean {
    return !!this.knob && Math.abs(this.knobGoal - this.knobAngle) > 0.002;
  }

  /** Turn the volume knob to `position` (0..1): the music follows, the display says so for a moment. */
  setVolume(position: number): void {
    if (!this.music) return;
    this.music.setVolume(position);
    this.showVolUntil = this.time + VOL_SHOW;
    this.readoutKey = "";
  }

  /** One notch up; from the top back to silence. */
  stepVolume(): void {
    if (this.music) this.setVolume(nextVolume(this.music.volumePosition));
  }

  nudgeVolume(by: number): void {
    if (this.music) this.setVolume(this.music.volumePosition + by);
  }

  register(ctx: PropContext): void {
    this.ctxs.set(ctx.id, ctx);
  }

  /** Once every module is created (the deck's mount runs after all of them have registered). */
  mount(): void {
    if (this.mounted) return;
    const deck = this.ctxs.get(TAPE_DECK_ID);
    if (!deck) return;
    this.mounted = true;
    this.reduced = deck.reducedMotion;
    this.music = deck.music;
    this.door = find(deck.nodes, "tape_deck__door");
    if (this.door) {
      this.doorRest.copy(this.door.quaternion);
      // the hinge turns about the deck's side-to-side axis: the pivot's local X (room-src builds it with no rotation of its own)
      this.doorAxis.set(1, 0, 0);
    }
    this.knob = this.ctxs.get(TAPE_VOLUME_ID)?.nodes[0] ?? null;
    if (this.knob) {
      this.knobAngle = this.knobGoal;
      this.knob.rotation.z = this.knobAngle;
    }
    this.dtape = find(deck.nodes, "tape_deck__cassette");
    this.dmats = tapeMaterials(this.dtape, "tape_deck__cassette__label");
    for (const [side, speed] of [
      ["l", REEL.l],
      ["r", REEL.r],
    ] as const) {
      const node = find(deck.nodes, `tape_deck__cassette__hub_${side}`);
      if (node) this.dhubs.push({ node, axis: hubAxis(node), speed });
      if (node && side === "l") this.dhubRest.compose(node.position, node.quaternion, node.scale);
    }
    for (const id of TAPE_IDS) {
      const c = this.ctxs.get(id);
      const group = c?.nodes[0] ?? null;
      if (!c || !group) continue;
      const mats = tapeMaterials(group, `${id}__label`);
      this.tapes.push({
        id,
        group,
        home: { p: group.position.clone(), q: group.quaternion.clone() },
        hub: find(c.nodes, `${id}__hub_l`),
        mats,
        label: null,
      });
      group.visible = false;
    }
    if (this.dtape) this.dtape.visible = false;
    this.readout = canvasTex(RW, RH);
    paintReadout(this.readout.g, "", "", false);
    this.unregister = deck.registerScreen("tape_readout", this.readout.t, { intensity: 0.55 });
    if (this.music) {
      this.offMusic = this.music.onChange((s) => this.onMusic(s));
      this.onMusic(this.music.state);
    }
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    void fonts?.ready.then(() => this.relabel());
  }

  private relabel(): void {
    if (!this.st) return;
    this.tapes.forEach((t, i) => {
      if (!t.label) return;
      paintLabel(t.label.g, this.st!.tapes[i]?.name ?? "", i);
      t.label.t.needsUpdate = true;
    });
    this.readoutKey = "";
  }

  private onMusic(s: MusicState): void {
    const first = !this.st?.ready && s.ready;
    this.st = s;
    if (!first) return;
    // the index has arrived: show as many tapes as there are, label them, put the chosen one in the deck
    this.count = Math.min(s.tapes.length, this.tapes.length);
    this.tapes.forEach((t, i) => {
      const tape = s.tapes[i];
      const entry = this.ctxs.get(t.id)?.entry;
      if (!tape) {
        t.group.visible = false;
        return;
      }
      t.label = canvasTex(LW, LH);
      paintLabel(t.label.g, tape.name, i);
      for (const m of t.mats.label) {
        m.map = t.label.t;
        m.color.set(0xffffff);
        m.needsUpdate = true;
      }
      for (const m of t.mats.shell) m.color.set(SHELLS[i % SHELLS.length]!);
      if (entry) {
        entry.label = tape.name ? `Tape, ${tape.name}` : `Tape ${i + 1}`;
        entry.action = tape.name ? `Play ${tape.name}` : "Play this tape";
      }
    });
    this.show(s.tape);
  }

  /** Put tape `i` in the deck at once (no animation). */
  private show(i: number): void {
    this.inDeck = i;
    this.tapes.forEach((t, k) => {
      t.group.visible = k < this.count && k !== i;
      t.group.position.copy(t.home.p);
      t.group.quaternion.copy(t.home.q);
    });
    const t = this.tapes[i];
    if (this.dtape) this.dtape.visible = !!t;
    if (t?.label) {
      for (const m of this.dmats.label) {
        m.map = t.label.t;
        m.color.set(0xffffff);
        m.needsUpdate = true;
      }
      for (const m of this.dmats.shell) m.color.set(SHELLS[i % SHELLS.length]!);
    }
  }

  /** Where tape `i`'s group must be for its hub to sit on the deck tape's hub (door as it is now). */
  private deckPose(i: number): { p: Vector3; q: Quaternion } | null {
    const t = this.tapes[i];
    const dh = this.dhubs[0]?.node;
    if (!t?.hub || !dh?.parent) return null;
    const parent = t.group.parent!;
    parent.updateMatrixWorld(true);
    // hub in group space, at home
    const g0 = new Matrix4().compose(t.home.p, t.home.q, new Vector3(1, 1, 1));
    const hubWorldHome = new Matrix4().multiplyMatrices(parent.matrixWorld, g0);
    const saved = { p: t.group.position.clone(), q: t.group.quaternion.clone() };
    t.group.position.copy(t.home.p);
    t.group.quaternion.copy(t.home.q);
    t.group.updateMatrixWorld(true);
    const hubInGroup = new Matrix4().copy(hubWorldHome).invert().multiply(t.hub.matrixWorld);
    t.group.position.copy(saved.p);
    t.group.quaternion.copy(saved.q);
    t.group.updateMatrixWorld(true);
    dh.parent.updateWorldMatrix(true, false);
    // group world = deck hub world (at rest) * (hub in group)^-1 ; local = parent^-1 * that
    const gw = new Matrix4().multiplyMatrices(dh.parent.matrixWorld, this.dhubRest).multiply(hubInGroup.invert());
    const local = new Matrix4().copy(parent.matrixWorld).invert().multiply(gw);
    const p = new Vector3();
    const q = new Quaternion();
    local.decompose(p, q, new Vector3());
    return { p, q };
  }

  private fly(
    node: Object3D,
    from: { p: Vector3; q: Quaternion },
    to: { p: Vector3; q: Quaternion },
    at: number,
    lift: number,
  ): void {
    node.visible = true;
    node.position.copy(from.p);
    node.quaternion.copy(from.q);
    this.flights.push({ node, from, to, t0: at, dur: T_FLY, lift });
  }

  /** A tape was clicked. */
  play(i: number): void {
    if (!this.st?.ready || i >= this.count || !this.st.tapes[i]) return;
    if (this.time < this.busyUntil || this.flights.length) {
      this.queue = i;
      return;
    }
    if (i === this.inDeck) return;
    const from = this.inDeck;
    if (this.reduced || !this.dtape || !this.door) {
      this.show(i);
      this.music?.selectTape(i);
      return;
    }
    const t0 = this.time;
    this.doorTarget = 1;
    // door open: the tape in it comes out and goes home
    this.steps.push({
      at: t0 + T_DOOR,
      run: () => {
        if (from >= 0 && this.tapes[from]) {
          const pose = this.deckPose(from);
          if (this.dtape) this.dtape.visible = false;
          if (pose) this.fly(this.tapes[from]!.group, pose, this.tapes[from]!.home, this.time, 0.07);
          else this.tapes[from]!.group.visible = true;
        }
        const t = this.tapes[i]!;
        const to = this.deckPose(i);
        if (to)
          this.fly(
            t.group,
            { p: t.group.position.clone(), q: t.group.quaternion.clone() },
            to,
            this.time + (from >= 0 ? 0.22 : 0),
            0.09,
          );
      },
    });
    const inAt = t0 + T_DOOR + (from >= 0 ? 0.22 : 0) + T_FLY;
    this.steps.push({
      at: inAt,
      run: () => {
        this.tapes[i]!.group.visible = false;
        this.show(i);
        this.doorTarget = 0;
      },
    });
    this.steps.push({ at: inAt + T_DOOR * 0.6, run: () => this.music?.selectTape(i) });
    this.busyUntil = inAt + T_DOOR + 0.05;
  }

  next(): void {
    this.music?.next();
  }

  frame(dt: number): void {
    this.time += dt;
    // steps
    if (this.steps.length) {
      const due = this.steps.filter((s) => s.at <= this.time);
      this.steps = this.steps.filter((s) => s.at > this.time);
      for (const s of due) s.run();
    }
    // flights: an arc up and over, turning on the way
    for (const f of [...this.flights]) {
      const k = (this.time - f.t0) / f.dur;
      if (k < 0) continue;
      const e = ease(k);
      f.node.position.lerpVectors(f.from.p, f.to.p, e);
      f.node.position.y += Math.sin(Math.PI * Math.min(1, k)) * f.lift;
      f.node.quaternion.slerpQuaternions(f.from.q, f.to.q, e);
      if (k >= 1) this.flights.splice(this.flights.indexOf(f), 1);
    }
    // door
    if (this.door) {
      const goal = this.doorTarget;
      const step = dt / T_DOOR;
      this.doorAngle =
        goal > this.doorAngle ? Math.min(goal, this.doorAngle + step) : Math.max(goal, this.doorAngle - step);
      this.door.quaternion
        .copy(this.doorRest)
        .multiply(new Quaternion().setFromAxisAngle(this.doorAxis, ease(this.doorAngle) * DOOR_OPEN));
    }
    if (this.queue !== null && this.time >= this.busyUntil && !this.flights.length) {
      const q = this.queue;
      this.queue = null;
      this.play(q);
    }
    // the volume knob eases to its position
    if (this.knob) {
      const goal = this.knobGoal;
      this.knobAngle = this.reduced ? goal : this.knobAngle + (goal - this.knobAngle) * Math.min(1, dt * 18);
      if (Math.abs(goal - this.knobAngle) < 0.002) this.knobAngle = goal;
      this.knob.rotation.z = this.knobAngle;
    }
    // reels follow the music element
    const tr = this.music?.transport;
    if (tr?.playing && !this.reduced && this.dtape?.visible) {
      for (const h of this.dhubs) h.node.rotateOnAxis(h.axis, -h.speed * tr.rate * dt);
    }
    this.drawReadout();
  }

  private drawReadout(): void {
    const r = this.readout;
    if (!r) return;
    const s = this.st;
    const dbg = (this.music as unknown as { debug?: { time: number | null } } | undefined)?.debug;
    const tape = s && s.tape >= 0 ? s.tapes[s.tape] : undefined;
    const on = !!tape;
    let title = tape ? s!.title || tape.name || `Tape ${s!.tape + 1}` : "";
    const sec = dbg?.time ?? null;
    let time =
      on && sec !== null && Number.isFinite(sec)
        ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`
        : "";
    // while the knob turns the display gives the level instead of the song (even with no tape in)
    const vol = this.time < this.showVolUntil && this.music;
    if (vol) {
      title = volumeLabel(this.music!.volumePosition);
      time = "";
    }
    const key = `${title}|${time}|${on || !!vol}`;
    if (key === this.readoutKey) return;
    this.readoutKey = key;
    paintReadout(r.g, title, time, on || !!vol);
    r.t.needsUpdate = true;
  }

  dispose(): void {
    this.offMusic?.();
    this.unregister?.();
    this.readout?.t.dispose();
    for (const t of this.tapes) t.label?.t.dispose();
    this.flights = [];
    this.steps = [];
  }
}

const decks = new WeakMap<object, Deck>();

/**
 * Turning the knob with the camera at the deck: drag (up or right is louder), the wheel, or a click (one notch).
 * The press is taken before the room's own look-around drag sees it, only while the pointer is over the knob.
 */
function listenKnob(d: Deck, signal: AbortSignal): void {
  if (typeof window === "undefined") return;
  let g: { id: number; x: number; y: number; p0: number; moved: boolean; el: HTMLElement } | null = null;
  const over = () => d.focused && d.knobHover;
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || !over() || !(e.target instanceof HTMLCanvasElement)) return;
      e.stopPropagation();
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, p0: d.volumePosition, moved: false, el: e.target };
      try {
        e.target.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic events have no active pointer */
      }
    },
    { capture: true, signal },
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (!g.moved && Math.hypot(dx, dy) < 4) return;
      g.moved = true;
      d.setVolume(g.p0 + (dx - dy) / DRAG_PX);
    },
    { signal },
  );
  const end = (e: PointerEvent, cancelled: boolean) => {
    if (!g || e.pointerId !== g.id) return;
    const done = g;
    g = null;
    try {
      done.el.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    if (!done.moved && !cancelled) d.stepVolume();
  };
  window.addEventListener("pointerup", (e) => end(e, false), { signal });
  window.addEventListener("pointercancel", (e) => end(e, true), { signal });
  window.addEventListener(
    "wheel",
    (e) => {
      if (!over() || !(e.target instanceof HTMLCanvasElement)) return;
      e.preventDefault();
      const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      d.nudgeVolume(-Math.max(-300, Math.min(300, px)) / (WHEEL_PX * 10));
    },
    { capture: true, passive: false, signal },
  );
}

export default defineProp({
  ids: [TAPE_DECK_ID, TAPE_VOLUME_ID, ...TAPE_IDS],
  create(ctx: PropContext): PropModule {
    let deck = decks.get(ctx.events);
    if (!deck) {
      deck = new Deck();
      decks.set(ctx.events, deck);
    }
    const d = deck;
    d.register(ctx);
    const isDeck = ctx.id === TAPE_DECK_ID;
    const isKnob = ctx.id === TAPE_VOLUME_ID;
    const gesture = new AbortController();
    const slot = (TAPE_IDS as readonly string[]).indexOf(ctx.id);
    const entry = ctx.entry;
    const away = entry?.action;
    return {
      mount() {
        // every module of the room is created before any is mounted: the deck can see all its tapes
        d.mount();
        if (isKnob) listenKnob(d, gesture.signal);
      },
      frame(dt) {
        if (isDeck) d.frame(dt);
      },
      pointer(e: PropPointerEvent) {
        if (isKnob) {
          if (e.type === "enter") d.knobHover = e.source === "pointer";
          else if (e.type === "leave") d.knobHover = false;
          // a click that reached the room (from afar, by touch, from the keyboard list): one notch up. A mouse
          // press at the deck is the knob's own (listenKnob), which never lets the room see it.
          else if (e.type === "click") d.stepVolume();
          return;
        }
        if (e.type !== "click") return;
        if (isDeck) {
          // the first click takes you to the deck; once there, a click is the next song
          if (d.focused) d.next();
        } else if (slot >= 0) d.play(slot);
      },
      focus() {
        if (!isDeck) return;
        d.focused = true;
        // with no tapes there is nothing to skip: the caption stays as it was
        if (entry && d.hasTapes) entry.action = "Next song";
      },
      blur() {
        if (!isDeck) return;
        d.focused = false;
        if (entry) entry.action = away;
      },
      dispose() {
        if (isKnob) gesture.abort();
        if (isDeck) {
          d.dispose();
          decks.delete(ctx.events);
        }
      },
      get animating() {
        return isDeck && d.animating;
      },
    };
  },
});
