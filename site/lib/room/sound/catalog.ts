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
  | 'wind'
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
  // outside the window
  | 'gust';

/**
 * Levels (linear, before distance, bus and master). The files are loudness-normalised (beds to
 * -20 LUFS, one-shots to -18 LUFS short-term), so these are mix decisions, not corrections.
 */
export const LEVEL: Record<SoundName, number> = {
  'room-tone': 0.45,
  wind: 0.4,
  rain: 0.25,
  hum: 0.05,
  fan: 0.035,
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
  'step-wood': 0.22,
  'step-rug': 0.17,
  creak: 0.12,
  tick: 0.18,
  gust: 0.3,
};

/** Variation per sound where the default (±3 % speed, ±7 % level) is wrong. */
const VARY: Partial<Record<SoundName, { rate: number; gain: number }>> = {
  'room-tone': { rate: 0, gain: 0 },
  wind: { rate: 0, gain: 0 },
  rain: { rate: 0, gain: 0 },
  hum: { rate: 0, gain: 0 },
  fan: { rate: 0, gain: 0 },
  tick: { rate: 0.01, gain: 0.05 },
  beep: { rate: 0, gain: 0.03 },
  'step-wood': { rate: 0.015, gain: 0.08 },
  'step-rug': { rate: 0.015, gain: 0.08 },
};

export const FILES: readonly FileDef[] = GEN_FILES;

export const SOUNDS = Object.fromEntries(
  (Object.keys(LEVEL) as SoundName[]).map((n) => {
    const s = SPRITES[n];
    const def: SoundDef = { file: s.file, takes: s.takes, gain: LEVEL[n], loop: s.loop, vary: VARY[n] };
    return [n, def];
  }),
) as Record<SoundName, SoundDef>;
