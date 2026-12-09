import type { FileDef, SoundDef } from './bank';
import { SPRITES, FILES as GEN_FILES } from './sprites';

/**
 * Every recorded sound in the room and how loud it sits (sources and licences: plan/LICENSES.md;
 * all CC0 Freesound recordings, cut, cleaned and loudness-matched by .work/audio/tools/build.py,
 * which also writes the offset tables in sprites.ts).
 */

export const SFX_BASE = '/room/sfx/';

export type SoundName =
  // beds and emitters (loops)
  | 'room-tone'
  | 'city'
  | 'rain'
  | 'hum'
  | 'fan'
  // foley
  | 'switch-on'
  | 'switch-off'
  | 'drawer'
  | 'book-slide'
  | 'book-thud'
  | 'book-page'
  | 'clipboard'
  | 'mug'
  | 'phone'
  | 'keys'
  | 'bounce'
  | 'button'
  | 'beep'
  | 'tv-on'
  | 'envelope'
  | 'latch'
  | 'cloth'
  | 'step-wood'
  | 'step-rug'
  | 'creak'
  | 'tick'
  // the city (outside the window)
  | 'car'
  | 'siren'
  | 'train'
  | 'plane'
  | 'dog'
  | 'gust'
  | 'horn';

/**
 * Levels (linear, before distance, bus and master). The files are loudness-normalised (beds to
 * -20 LUFS, one-shots to -18 LUFS short-term), so these are mix decisions, not corrections.
 */
export const LEVEL: Record<SoundName, number> = {
  'room-tone': 0.55,
  city: 0.65,
  rain: 0.6,
  hum: 0.09,
  fan: 0.07,
  'switch-on': 0.6,
  'switch-off': 0.6,
  drawer: 0.55,
  'book-slide': 0.5,
  'book-thud': 0.55,
  'book-page': 0.45,
  clipboard: 0.45,
  mug: 0.5,
  phone: 0.45,
  keys: 0.35,
  bounce: 0.75,
  button: 0.5,
  beep: 0.22,
  'tv-on': 0.45,
  envelope: 0.45,
  latch: 0.55,
  cloth: 0.16,
  'step-wood': 0.28,
  'step-rug': 0.22,
  creak: 0.26,
  tick: 0.22,
  car: 0.8,
  siren: 0.45,
  train: 0.7,
  plane: 0.5,
  dog: 0.35,
  gust: 0.6,
  horn: 0.4,
};

/** Variation per sound where the default (±3 % speed, ±7 % level) is wrong. */
const VARY: Partial<Record<SoundName, { rate: number; gain: number }>> = {
  'room-tone': { rate: 0, gain: 0 },
  city: { rate: 0, gain: 0 },
  rain: { rate: 0, gain: 0 },
  hum: { rate: 0, gain: 0 },
  fan: { rate: 0, gain: 0 },
  tick: { rate: 0.01, gain: 0.05 },
  beep: { rate: 0, gain: 0.03 },
  'step-wood': { rate: 0.04, gain: 0.1 },
  'step-rug': { rate: 0.04, gain: 0.1 },
};

export const FILES: readonly FileDef[] = GEN_FILES;

export const SOUNDS = Object.fromEntries(
  (Object.keys(LEVEL) as SoundName[]).map((n) => {
    const s = SPRITES[n];
    const def: SoundDef = { file: s.file, takes: s.takes, gain: LEVEL[n], loop: s.loop, vary: VARY[n] };
    return [n, def];
  }),
) as Record<SoundName, SoundDef>;

/** Where in a take the event peaks (the car passing the window), seconds; for syncing to pictures. */
export function peakOf(n: SoundName, take: number): number | null {
  return SPRITES[n].takes[take]?.peak ?? null;
}
