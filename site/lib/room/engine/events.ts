import type { LightState } from './lightmap';
import type { QualityTier } from './quality';
import type { StepEvent } from '../sound/steps';

export type PropId = string;

export type LoadStage = 'manifest' | 'glb' | 'lightmaps' | 'compile' | 'first-frame';

export interface LoadProgress {
  stage: LoadStage;
  /** Bytes (or items, for stages without bytes) done in this stage. */
  loaded: number;
  /** Bytes (or items) expected in this stage; null when unknown. */
  total: number | null;
  unit: 'bytes' | 'items';
  done: boolean;
  /** 0..1 across the whole load. */
  overall: number;
  /** performance.now() when the event fired. */
  at: number;
}

/**
 * Something happening in the city outside the window (engine/outside.ts shows it; engine/audio.ts
 * plays it in step). Sent on `outside` beside the window flight's phases: tell them apart by `kind`.
 */
export interface OutsideCityEvent {
  kind: 'car' | 'siren' | 'train' | 'plane' | 'gust' | 'rain' | 'dog' | 'horn';
  /** Across the window, -1 (left) .. 1 (right). */
  pan: number;
  /** 0 near .. 1 far. */
  distance: number;
  /** Seconds the picture shows it for (rain: how long the shower lasts). */
  duration?: number;
}

export interface RoomEventMap {
  progress: LoadProgress;
  ready: { source: 'glb' | 'placeholder'; at: number };
  error: { message: string; error?: unknown };
  /** Pointer or keyboard hover over a pickable prop; null when nothing is hovered. */
  hover: PropId | null;
  /** A prop was chosen (click, tap, or Enter on its keyboard item). */
  select: PropId;
  /** The camera has started moving to a named frame. */
  frame: { frameId: string; propId: PropId | null };
  /** The camera has returned (or is returning) to the home frame. */
  home: undefined;
  /**
   * The open prop was closed and nothing replaced it (Escape, the sheet's Back, a nav link, the
   * name). The camera is on its way back to where the visitor was: a zone or home. `home` fires
   * as well only when that place is home, so a "close" sound belongs here, not on `home`.
   */
  close: { propId: PropId };
  /** The place the camera is in, or is heading to, changed: 'home' or one of the four zones. */
  zone: { zone: string };
  /**
   * Keyboard focus moved onto an object's entry in the object list (Tab), or left the list (null).
   * The object is marked in the scene and named; it is not opened (that is `select`).
   */
  focus: PropId | null;
  /**
   * A camera move began or ended. `seconds` is its length (0.7 to 1.4; 0 for a reduced-motion
   * cut); `arrived` is false on 'end' when another move replaced it mid-way.
   */
  flight: { phase: 'start' | 'end'; frameId: string; seconds: number; arrived: boolean };
  /** The visitor started dragging the view round. */
  drag: undefined;
  lightstate: { state: LightState; phase: 'start' | 'end' };
  quality: { tier: QualityTier; cap: number; pixelRatio: number; samples: number };
  /** A prop asks for a sound (ctx.audio.play). Heard only once the visitor has entered and sound is on. */
  cue: { name: string; propId: PropId | null; volume?: number; delay?: number };
  /**
   * The window (outside.ts): 'start' the camera leaves for the glass; 'cover' the full-screen sky
   * should fade in over `seconds`; 'arrived' the sky covers the room (rendering pauses, and
   * ui/outside.ts opens the portfolio); 'return' the sky should fade out while the camera comes
   * back; 'inside' the room has the camera again.
   */
  outside: { phase: 'start' | 'cover' | 'arrived' | 'return' | 'inside'; seconds: number } | OutsideCityEvent;
  /**
   * A foot landed while the visitor walks (core.ts feeds sound/steps.ts). Sound plays the footstep;
   * the camera may bob in time with it.
   */
  step: StepEvent;
  /** The TV's red event began or ended (scare.ts). */
  scare: { active: boolean };
  contextlost: undefined;
  contextrestored: undefined;
}

type Handler<T> = (payload: T) => void;

/** Small typed event bus. Handlers are isolated: one throwing does not stop the rest. */
export class EventBus<M extends object> {
  private handlers = new Map<keyof M, Set<Handler<never>>>();

  on<K extends keyof M>(type: K, fn: Handler<M[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(fn as Handler<never>);
    return () => this.off(type, fn);
  }

  once<K extends keyof M>(type: K, fn: Handler<M[K]>): () => void {
    const off = this.on(type, (payload) => {
      off();
      fn(payload);
    });
    return off;
  }

  off<K extends keyof M>(type: K, fn: Handler<M[K]>): void {
    this.handlers.get(type)?.delete(fn as Handler<never>);
  }

  emit<K extends keyof M>(type: K, payload: M[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        (fn as Handler<M[K]>)(payload);
      } catch (err) {
        console.error(`[room] "${String(type)}" handler failed`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}

export type RoomEvents = EventBus<RoomEventMap>;
