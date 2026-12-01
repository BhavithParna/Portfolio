import {
  Color,
  Raycaster,
  Vector2,
  type Intersection,
  type Material,
  type Mesh,
  type Object3D,
  type PerspectiveCamera,
} from 'three';
import { addShaderPatch, injectAfter, injectBefore } from './shaderPatch';

/** Hover look (GLSL float literals). Lift multiplies the baked light; floor and rim are added. */
const HOVER_LIFT = '0.42';
const SCREEN_LIFT = '0.16';
const HOVER_FLOOR = '0.010';
const HOVER_RIM = '0.11';
/** The attract sweep: seconds each prop glints for, and how strong (1 = a full hover). */
const GLINT_SECONDS = 0.9;
const GLINT_STRENGTH = 0.55;

/** Walk up from a hit object to the nearest ancestor carrying a `prop` extra. */
export function resolvePropId(object: Object3D | null): string | null {
  for (let o: Object3D | null = object; o; o = o.parent) {
    const prop = o.userData?.prop;
    if (typeof prop === 'string' && prop.length > 0) return prop;
  }
  return null;
}

function isVisible(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function firstVisible(hits: Intersection[]): Intersection | null {
  for (const h of hits) if (isVisible(h.object)) return h;
  return null;
}

export interface PickResult {
  propId: string;
  hit: Intersection;
}

/**
 * Raycasts pickable props, then checks the nearest hit is not hidden behind a
 * non-pickable mesh (walls, furniture). Pointer moves are coalesced and picked
 * at most `rate` times per second from the frame loop.
 */
export class Picker {
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private pickables: Mesh[] = [];
  private occluders: Object3D[] = [];
  private pending: { x: number; y: number } | null = null;
  private lastPickAt = -Infinity;
  private hoveredId: string | null = null;
  lastHit: PickResult | null = null;
  enabled = true;

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly dom: HTMLElement,
    private readonly hooks: {
      /** Hovered prop changed (pointer or keyboard). */
      hover(propId: string | null, hit: PickResult | null): void;
      /** Every throttled pointer pick that lands on a prop. */
      move?(hit: PickResult): void;
    },
    private readonly rate = 30,
  ) {
    // the meshes carry three-mesh-bvh trees (engine/core.ts): stop at each mesh's nearest hit
    this.raycaster.firstHitOnly = true;
  }

  setTargets(pickables: Mesh[], occluders: Object3D[]): void {
    this.pickables = pickables;
    this.occluders = occluders.filter((o) => {
      const mat = (o as Mesh).material as Material | Material[] | undefined;
      const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
      // Glass and other see-through surfaces do not block picking.
      return !mats.some((m) => m.transparent && m.opacity < 0.95);
    });
  }

  get hovered(): string | null {
    return this.hoveredId;
  }

  pointerMove(clientX: number, clientY: number): void {
    this.pending = { x: clientX, y: clientY };
  }

  pointerLeave(): void {
    this.pending = null;
    this.setHovered(null, null);
  }

  /** Called every frame with elapsed seconds; runs at most `rate` raycasts per second. */
  update(now: number, suspended: boolean): void {
    if (!this.pending || !this.enabled) return;
    if (suspended) return;
    if (now - this.lastPickAt < 1 / this.rate) return;
    this.lastPickAt = now;
    const { x, y } = this.pending;
    this.pending = null;
    const result = this.pick(x, y);
    this.setHovered(result?.propId ?? null, result);
    if (result) this.hooks.move?.(result);
  }

  pick(clientX: number, clientY: number): PickResult | null {
    const rect = this.dom.getBoundingClientRect();
    return this.pickNdc(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  }

  /** The prop seen at normalised device coordinates, from this camera or another (a frame not yet flown to). */
  pickNdc(x: number, y: number, camera: PerspectiveCamera = this.camera): PickResult | null {
    if (!this.pickables.length) return null;
    this.ndc.set(x, y);
    this.raycaster.setFromCamera(this.ndc, camera);
    this.raycaster.far = Infinity;
    const hit = firstVisible(this.raycaster.intersectObjects(this.pickables, false));
    if (!hit) return null;
    const propId = resolvePropId(hit.object);
    if (!propId) return null;
    if (this.occluders.length) {
      this.raycaster.far = Math.max(0, hit.distance - 1e-3);
      const blocked = firstVisible(this.raycaster.intersectObjects(this.occluders, false));
      this.raycaster.far = Infinity;
      if (blocked) return null;
    }
    return { propId, hit };
  }

  /** Also used by the keyboard path so focus and hover look the same. */
  setHovered(propId: string | null, hit: PickResult | null): void {
    this.lastHit = hit;
    if (propId === this.hoveredId) return;
    this.hoveredId = propId;
    this.dom.style.cursor = propId ? 'pointer' : '';
    this.hooks.hover(propId, hit);
  }
}

/**
 * Hover and keyboard-focus feedback on the prop's own materials (each prop's materials are
 * cloned, so the uniform is per prop): the object lifts, as if it caught a little more of the
 * lamp, and gets a thin warm rim. On a dark baked scene a flat additive wash turns bright props
 * milky and leaves dark ones unchanged, so most of the effect multiplies the light already there
 * and only a small part is added. Eased over ~0.15 s; it cannot flicker faster than the pointer.
 *
 * sweep(): one soft glint across the given props, each for under a second (the first-visit
 * attract, T-604). Time-based, runs once, and a real hover always wins over it.
 */
export class HoverFx {
  private readonly uniforms = new Map<string, { value: number }>();
  private readonly goals = new Map<string, number>();
  private readonly color = { value: new Color('#ffdcae') };
  private glints: Array<{ id: string; at: number }> = [];
  private glintClock = 0;
  readonly rate = 14;

  uniformFor(propId: string): { value: number } {
    let u = this.uniforms.get(propId);
    if (!u) {
      u = { value: 0 };
      this.uniforms.set(propId, u);
    }
    return u;
  }

  patch(material: Material, propId: string): void {
    const uHover = this.uniformFor(propId);
    const uColor = this.color;
    addShaderPatch(material, {
      key: 'hover',
      apply(shader) {
        shader.uniforms.uHover = uHover;
        shader.uniforms.uHoverColor = uColor;
        const hasView = shader.fragmentShader.includes('vViewPosition');
        let fs = injectAfter(
          shader.fragmentShader,
          '#include <common>',
          'uniform float uHover;\nuniform vec3 uHoverColor;',
          'hover',
        );
        const rim = hasView
          ? `{
  vec3 hvView = normalize( vViewPosition );
  float hvRim = 1.0 - clamp( abs( dot( normalize( normal ), hvView ) ), 0.0, 1.0 );
  hvRim = hvRim * hvRim * hvRim * hvRim;
  outgoingLight = outgoingLight * ( 1.0 + ${HOVER_LIFT} * uHover ) + uHoverColor * uHover * ( ${HOVER_FLOOR} + ${HOVER_RIM} * hvRim );
}`
          : `outgoingLight = outgoingLight * ( 1.0 + ${SCREEN_LIFT} * uHover ) + uHoverColor * uHover * ${HOVER_FLOOR};`;
        fs = injectBefore(fs, '#include <opaque_fragment>', rim, 'hover');
        shader.fragmentShader = fs;
      },
    });
  }

  set(propId: string | null): void {
    for (const id of this.uniforms.keys()) this.goals.set(id, id === propId ? 1 : 0);
  }

  /** One glint per prop, `at` seconds from now. */
  sweep(glints: Array<{ id: string; at: number }>): void {
    this.glints = glints.filter((g) => this.uniforms.has(g.id));
    this.glintClock = 0;
  }

  /** Drops the attract sweep (the visitor has started exploring). */
  cancelSweep(): void {
    this.glints = [];
  }

  /** A hover is easing in or out, or the attract sweep is running. */
  get animating(): boolean {
    if (this.glints.length) return true;
    for (const [id, u] of this.uniforms) if (u.value !== (this.goals.get(id) ?? 0)) return true;
    return false;
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * this.rate);
    let glint: Map<string, number> | null = null;
    if (this.glints.length) {
      this.glintClock += dt;
      glint = new Map();
      let live = false;
      for (const g of this.glints) {
        const u = (this.glintClock - g.at) / GLINT_SECONDS;
        if (u < 1) live = true;
        if (u > 0 && u < 1) glint.set(g.id, GLINT_STRENGTH * Math.sin(Math.PI * u) ** 2);
      }
      if (!live) this.glints = [];
    }
    for (const [id, u] of this.uniforms) {
      const goal = this.goals.get(id) ?? 0;
      const g = glint?.get(id);
      if (g !== undefined && goal === 0) {
        u.value = g;
        continue;
      }
      if (u.value === goal) continue;
      u.value += (goal - u.value) * k;
      if (Math.abs(goal - u.value) < 1e-3) u.value = goal;
    }
  }
}
