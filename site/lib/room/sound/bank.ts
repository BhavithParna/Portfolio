import { RoundRobin, jitter, type Jitter, type Rng } from "./variation";

/**
 * Recorded sounds (docs/reviews/reference-felix.md S1). A few AAC files under /room/sfx/, each a
 * loop or a sprite of one-shot takes (offset tables in sprites.ts, written by the build tool in
 * .work/audio/tools). Fetched only after the visitor's entry click, small and needed-first files
 * first. Until a file has decoded (or if it cannot), callers fall back to synthesized recipes.
 *
 * Stems only ever heard through the window filter decode at a lower sample rate (an
 * OfflineAudioContext decodes and resamples in one go), which keeps their memory small.
 */

export interface Take {
  /** Seconds into the file. */
  start: number;
  /** Seconds. */
  dur: number;
  /** Seconds after `start` where the event peaks (a car passing the window). */
  peak?: number;
}

export interface FileDef {
  /** File name under the sfx base URL. */
  file: string;
  /** Load group: decides when it is fetched. */
  group: LoadGroup;
  /** Decode at this sample rate (lower than the context's) to save memory. */
  rate?: number;
}

export type LoadGroup = "first" | "second" | "outside" | "rain";
export const GROUP_ORDER: readonly LoadGroup[] = ["first", "second", "outside"];

export interface SoundDef {
  file: string;
  takes: readonly Take[];
  /** Linear gain for this sound before position and bus. */
  gain: number;
  /** For loops: region inside the file that repeats seamlessly. */
  loop?: { start: number; end: number };
  /** Speed and level variation (0: none). Defaults 0.03 / 0.07. */
  vary?: { rate: number; gain: number };
}

export interface Picked {
  buffer: AudioBuffer;
  start: number;
  dur: number;
  take: number;
  jitter: Jitter;
  def: SoundDef;
}

export class SampleBank<N extends string> {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly robins = new Map<N, RoundRobin>();

  constructor(
    readonly base: string,
    readonly files: readonly FileDef[],
    readonly sounds: Readonly<Record<N, SoundDef>>,
    private readonly rng: Rng = Math.random,
  ) {}

  /** Fetch and decode every file of a group (once). Failures leave that file absent, never throw. */
  load(ctx: BaseAudioContext, group: LoadGroup, signal?: AbortSignal): Promise<void> {
    return Promise.all(this.files.filter((f) => f.group === group).map((f) => this.loadFile(ctx, f, signal))).then(
      () => undefined,
    );
  }

  loadFile(ctx: BaseAudioContext, f: FileDef, signal?: AbortSignal): Promise<void> {
    const hit = this.pending.get(f.file);
    if (hit) return hit;
    const p = (async () => {
      try {
        const res = await fetch(this.base + f.file, { signal });
        if (!res.ok) return;
        const data = await res.arrayBuffer();
        if (signal?.aborted) return;
        let buf: AudioBuffer;
        if (f.rate && f.rate < ctx.sampleRate && typeof OfflineAudioContext !== "undefined") {
          // decodes straight to the lower rate
          buf = await new OfflineAudioContext(1, 1, f.rate).decodeAudioData(data);
        } else {
          buf = await ctx.decodeAudioData(data);
        }
        if (!signal?.aborted) this.buffers.set(f.file, buf);
      } catch {
        // offline, aborted or undecodable: the recipes stand in
        this.pending.delete(f.file);
      }
    })();
    this.pending.set(f.file, p);
    return p;
  }

  /** Provide a decoded buffer directly (offline renders, tests). */
  put(file: string, buf: AudioBuffer): void {
    this.buffers.set(file, buf);
  }

  has(name: N): boolean {
    const d = this.sounds[name];
    return !!d && this.buffers.has(d.file);
  }

  buffer(file: string): AudioBuffer | null {
    return this.buffers.get(file) ?? null;
  }

  /** The next take of `name` (never the one just played) with a little speed and level variation. */
  pick(name: N): Picked | null {
    const def = this.sounds[name];
    if (!def) return null;
    const buffer = this.buffers.get(def.file);
    if (!buffer || !def.takes.length) return null;
    let rr = this.robins.get(name);
    if (!rr) {
      rr = new RoundRobin(def.takes.length, this.rng);
      this.robins.set(name, rr);
    }
    const i = rr.next();
    const t = def.takes[i]!;
    const v = def.vary ?? { rate: 0.03, gain: 0.07 };
    return { buffer, start: t.start, dur: t.dur, take: i, jitter: jitter(this.rng, v.rate, v.gain), def };
  }
}
