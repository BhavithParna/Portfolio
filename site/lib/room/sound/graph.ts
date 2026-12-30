/**
 * The room's mixing graph (docs/reviews/reference-felix.md S1, S3, S4, S9).
 *
 *   ambience ─► readDuck ─► tapeDuck ─┐                       (room tone, emitters: lamp hum, fan, CRT)
 *   outside ─► window LP ─► low shelf ─► windowGain ─► readDuck2 ─► tapeDuck2 ─┤
 *   props ────────────────────────────┤                       (foley one-shots, footsteps, clock)
 *   ui ───────────────────────────────┤                       (rare; not ducked)
 *   horror ───────────────────────────┤                       (the TV tape; lib/room/horror)
 *                                     ▼
 *   every voice also sends ─► reverb in ─► Convolver(small-bedroom IR) ─► wet ─► master
 *                                     master ─► DynamicsCompressor ─► out (destination)
 *
 * Each bus has its own level; ducking is two separate gain stages (reading, and the TV tape) so
 * the two never fight over one AudioParam. Works with any BaseAudioContext, so an
 * OfflineAudioContext renders the same mix (scripts/sound.test.mjs wires a fake context).
 */

import { MUSIC_LEVEL } from "./music";

export type BusName = "ambience" | "outside" | "props" | "ui" | "horror";
export const BUSES: readonly BusName[] = ["ambience", "outside", "props", "ui", "horror"];

/** Bus levels (linear). The mix is set here; individual sounds are levelled in catalog.ts. */
export const BUS_LEVEL: Record<BusName, number> = {
  ambience: 1,
  outside: 0.9,
  // the takes are levelled at -20 LUFS; the room's touches should sit clearly over its tone
  props: 2.3,
  ui: 0.6,
  // the TV tape was mixed against the old master level (0.5); keep it where it was
  horror: 0.5,
};

/** Reverb return level. */
export const WET = 0.55;

/** Master compressor: gentle glue, catches the odd stacked peak; never pumps on the beds. */
export const COMPRESSOR = { threshold: -12, knee: 10, ratio: 3, attack: 0.006, release: 0.25 } as const;

export interface RoomGraph {
  master: GainNode;
  compressor: DynamicsCompressorNode;
  bus: Record<BusName, GainNode>;
  /** The background music's bus (sound/music.ts), straight into the master: not ducked by reading or the tape. */
  music: GainNode;
  /** Input of the convolution reverb (sends go here). */
  reverb: GainNode;
  convolver: ConvolverNode;
  /** Window filter on the outside bus. */
  window: { lowpass: BiquadFilterNode; shelf: BiquadFilterNode; gain: GainNode };
  /** Ducks: reading (S9) and the TV tape (horror). Both act on ambience + outside. */
  readDuck: GainNode[];
  tapeDuck: GainNode[];
}

export function buildGraph(c: BaseAudioContext, out: AudioNode, ir: AudioBuffer | null): RoomGraph {
  const gain = (v: number) => {
    const g = c.createGain();
    g.gain.value = v;
    return g;
  };
  const master = gain(0);
  const compressor = c.createDynamicsCompressor();
  compressor.threshold.value = COMPRESSOR.threshold;
  compressor.knee.value = COMPRESSOR.knee;
  compressor.ratio.value = COMPRESSOR.ratio;
  compressor.attack.value = COMPRESSOR.attack;
  compressor.release.value = COMPRESSOR.release;
  master.connect(compressor);
  compressor.connect(out);

  const bus = {} as Record<BusName, GainNode>;
  for (const name of BUSES) bus[name] = gain(BUS_LEVEL[name]);

  const readDuck = [gain(1), gain(1)];
  const tapeDuck = [gain(1), gain(1)];

  // ambience: bus -> read duck -> tape duck -> master
  bus.ambience.connect(readDuck[0]!);
  readDuck[0]!.connect(tapeDuck[0]!);
  tapeDuck[0]!.connect(master);

  // outside: bus -> window lowpass -> low shelf -> window gain -> ducks -> master
  const lowpass = c.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 600;
  lowpass.Q.value = 0.4;
  const shelf = c.createBiquadFilter();
  shelf.type = "lowshelf";
  shelf.frequency.value = 180;
  shelf.gain.value = -3;
  const windowGain = gain(0.35);
  bus.outside.connect(lowpass);
  lowpass.connect(shelf);
  shelf.connect(windowGain);
  windowGain.connect(readDuck[1]!);
  readDuck[1]!.connect(tapeDuck[1]!);
  tapeDuck[1]!.connect(master);

  bus.props.connect(master);
  bus.ui.connect(master);
  bus.horror.connect(master);
  const music = gain(MUSIC_LEVEL);
  music.connect(master);

  // reverb send/return
  const reverb = gain(1);
  const convolver = c.createConvolver();
  convolver.normalize = true;
  if (ir) convolver.buffer = ir;
  const wet = gain(WET);
  reverb.connect(convolver);
  convolver.connect(wet);
  wet.connect(master);

  return {
    master,
    compressor,
    bus,
    music,
    reverb,
    convolver,
    window: { lowpass, shelf, gain: windowGain },
    readDuck,
    tapeDuck,
  };
}

/** Glide a gain toward `level` with a time constant `tau` (seconds) from now. */
export function glide(p: AudioParam, level: number, now: number, tau: number): void {
  p.cancelScheduledValues(now);
  p.setValueAtTime(p.value, now);
  p.setTargetAtTime(level, now, Math.max(0.002, tau));
}
