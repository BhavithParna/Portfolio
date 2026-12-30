import type { Mesh, Object3D, Texture, Vector2, Vector3 } from "three";
import type { RoomEvents } from "../engine/events";
import type { LightState } from "../engine/lightmap";
import type { ManifestEntry } from "../manifest";
import type { MusicPlayer } from "../sound/music";

/**
 * Prop module contract (plan 4.4). A module owns one or more prop ids and talks
 * to the rest of the room only through its ctx: never import another prop, never
 * reach into the scene beyond ctx.nodes.
 */

export interface PropPointerEvent {
  type: "enter" | "leave" | "move" | "click";
  propId: string;
  /** World-space hit point, when the event came from a raycast. */
  point: Vector3 | null;
  uv: Vector2 | null;
  object: Object3D | null;
  source: "pointer" | "keyboard";
  originalEvent: PointerEvent | KeyboardEvent | MouseEvent | null;
  /** When the button went down (event timebase): a pointer click is delivered on release. */
  pressedAt?: number;
}

export interface AudioHook {
  /** True while sound is actually running (entered, switched on, tab visible). */
  readonly unlocked: boolean;
  /** Emits a `cue` event; the audio engine places it at this prop. `delay` is seconds. `loop` is unused (ambience lives in the engine). */
  play(name: string, opts?: { volume?: number; loop?: boolean; delay?: number }): void;
  stop(name: string): void;
}

export interface CameraHook {
  flyTo(frameId: string): Promise<boolean>;
  home(): Promise<boolean>;
  readonly frameId: string;
}

export interface ScreenOptions {
  /** Multiplier on the texture colour; above 1 lets bright screens bloom. */
  intensity?: number;
}

export interface PropContext {
  readonly id: string;
  readonly entry: ManifestEntry | null;
  /** Top-most scene nodes carrying this prop id. */
  readonly nodes: readonly Object3D[];
  /** Every mesh that resolves to this prop id (not merged; safe to animate). */
  readonly meshes: readonly Mesh[];
  /** Screen ids (`screen` extra) among this prop's meshes. */
  readonly screens: readonly string[];
  readonly events: RoomEvents;
  readonly camera: CameraHook;
  readonly audio: AudioHook;
  /** The background music's tapes (sound/music.ts): the cassette deck reads and changes them. */
  readonly music?: Pick<
    MusicPlayer,
    "state" | "transport" | "onChange" | "selectTape" | "next" | "volumePosition" | "setVolume" | "onVolume"
  >;
  readonly reducedMotion: boolean;
  /** Draws `texture` on this prop's meshes tagged `screen: screenId`. Returns an unregister function. */
  registerScreen(screenId: string, texture: Texture, opts?: ScreenOptions): () => void;
  setLightState(state: LightState): Promise<void>;
  /** Fetch a light state's maps without switching (e.g. on lamp hover). */
  preloadLightState(state: LightState): Promise<void>;
  lightState(): { state: LightState; mix: number };
  /** The room's red event (engine/scare.ts). Only the TV starts it; `active` lets a screen follow it. */
  readonly scare?: { readonly active: boolean; toggle(): void };
}

export interface PropModule {
  /** Scene is loaded and ctx.nodes are in place. */
  mount(): void;
  /** Elapsed seconds since the previous frame. */
  frame(dt: number): void;
  pointer(e: PropPointerEvent): void;
  /** The camera has been sent to this prop. */
  focus(): void;
  /** Focus moved elsewhere (home or another prop). */
  blur(): void;
  dispose(): void;
  /** True while it moves and wants every frame (otherwise frame() runs at the idle cadence when the room is still). */
  readonly animating?: boolean;
}

export interface PropDefinition {
  /** Prop ids this module drives. */
  ids: readonly string[];
  create(ctx: PropContext): PropModule;
}

export function defineProp(def: PropDefinition): PropDefinition {
  return def;
}

// ---------------------------------------------------------------------------
// registry

const registry = new Map<string, PropDefinition>();

export function registerProp(def: PropDefinition): void {
  for (const id of def.ids) {
    if (registry.has(id) && registry.get(id) !== def)
      console.warn(`[room] prop "${id}" registered twice; last one wins`);
    registry.set(id, def);
  }
}

export function propDefinitionFor(id: string): PropDefinition | undefined {
  return registry.get(id);
}

export function registeredPropIds(): string[] {
  return [...registry.keys()];
}
