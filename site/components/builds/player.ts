import { Grid, type Input, type Scene, type SceneInstance, type Tone } from "@/lib/builds/ascii";

export const TONES: Record<Tone, string> = {
  ink: "#f1e9dc",
  dim: "#9c9fa3",
  accent: "#e5834a",
  good: "#93c79a",
  alert: "#f06464",
};
export const FRAME = 1 / 30;

/** One scene, its clock and its grid. A scene that throws stops where it was. */
export class Player {
  readonly grid = new Grid();
  readonly input: Input = { pointer: null };
  readonly pressable: boolean;
  t = 0;
  /** counts drawn frames, so a painter can tell when the grid changed */
  version = 0;
  private instance: SceneInstance | null = null;

  constructor(readonly scene: Scene) {
    this.attempt("start", () => {
      this.instance = scene.create();
    });
    this.pressable = Boolean(this.instance?.press);
  }

  get alive(): boolean {
    return this.instance !== null;
  }

  advance(dt: number): void {
    if (!this.instance) return;
    this.t += dt;
    this.version++;
    this.grid.clear();
    this.attempt("draw", () => this.instance?.draw(this.grid, this.t, dt, this.input));
  }

  /** Run the clock forward unseen, so a scene that builds up gets there. */
  skip(seconds: number): void {
    const steps = Math.max(1, Math.round(seconds / FRAME));
    for (let i = 0; i < steps; i++) this.advance(seconds / steps);
  }

  press(x: number, y: number): void {
    this.attempt("press", () => this.instance?.press?.(x, y, this.t));
  }

  private attempt(what: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      console.error(`ASCII scene failed (${what})`, err);
      this.instance = null;
    }
  }
}

/* ─── The page's one pause switch ─────────────────────────────── */
let paused = false;
const watchers = new Set<(paused: boolean) => void>();

export const isPaused = (): boolean => paused;

export function setPaused(next: boolean): void {
  if (next === paused) return;
  paused = next;
  watchers.forEach((fn) => fn(paused));
}

/** Called on every change of the switch; returns the way to stop listening. */
export function onPause(fn: (paused: boolean) => void): () => void {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}
