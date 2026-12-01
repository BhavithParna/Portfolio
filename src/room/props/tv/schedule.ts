/**
 * The TV feed's programme: which level is on at a moment, and when it tears to the next. Pure and
 * deterministic (the same second always shows the same thing), so node can test it
 * (scripts/room/tv-schedule.test.mjs).
 *
 * ===== TUNE HERE =====
 */
export const TV_FEED = {
  /** Number of levels the feed cuts between (levels.ts draws them in this order). */
  levels: 5,
  /** Each level holds between these many seconds. */
  holdMin: 4.5,
  holdMax: 8,
  /** Length of the tear between two levels, seconds. */
  glitch: 0.6,
  /** The tear changes its pattern at most this often (seconds): three patterns a tear, under 3 Hz. */
  glitchStep: 0.2,
} as const;

export interface FeedState {
  /** Level on screen (during a tear: the one leaving). */
  level: number;
  /** The level after it. */
  next: number;
  phase: 'hold' | 'glitch';
  /** Progress through the phase, 0..1. */
  k: number;
  /** How many levels have been shown before this one. */
  index: number;
  /** Which tear pattern to use during a glitch (changes every TV_FEED.glitchStep). */
  step: number;
}

/** Hash of an integer to 0..1. */
export function hash01(n: number, salt = 0): number {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function holdSeconds(index: number, seed = 1): number {
  return TV_FEED.holdMin + hash01(index, seed) * (TV_FEED.holdMax - TV_FEED.holdMin);
}

/** The level shown `index` cuts in. Never the same as the one before it. */
export function levelFor(index: number, seed = 1, levels: number = TV_FEED.levels): number {
  let level = 0;
  for (let i = 1; i <= index; i++) level = (level + 1 + Math.floor(hash01(i, seed + 7) * (levels - 1))) % levels;
  return level;
}

export function feedAt(seconds: number, seed = 1, levels: number = TV_FEED.levels): FeedState {
  let t = Math.max(0, seconds);
  let index = 0;
  let level = 0;
  for (;;) {
    const hold = holdSeconds(index, seed);
    const next = (level + 1 + Math.floor(hash01(index + 1, seed + 7) * (levels - 1))) % levels;
    if (t < hold) return { level, next, phase: 'hold', k: t / hold, index, step: 0 };
    t -= hold;
    if (t < TV_FEED.glitch) {
      return { level, next, phase: 'glitch', k: t / TV_FEED.glitch, index, step: Math.floor(t / TV_FEED.glitchStep) };
    }
    t -= TV_FEED.glitch;
    index += 1;
    level = next;
  }
}
