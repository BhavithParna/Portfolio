export const NAVY = '#0e2238';
export const CREAM = '#f4ecd8';
export const EMBER = '#e8763f';

export const MONO = '"JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
export const SERIF = '"Playfair Display", Georgia, "Times New Roman", serif';
export const TEXT = '"EB Garamond", Georgia, "Times New Roman", serif';

/** Deterministic PRNG so screens look the same on every visit. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gauss(rand: () => number): number {
  let s = 0;
  for (let i = 0; i < 4; i++) s += rand();
  return (s - 2) * 1.7320508; // variance ~1
}

/** Smooth 1-D value noise in [-1, 1]; period 1 per unit of x. */
export function makeNoise(seed: number): (x: number) => number {
  const rand = mulberry32(seed);
  const table = Array.from({ length: 256 }, () => rand() * 2 - 1);
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const a = table[((i % 256) + 256) % 256]!;
    const b = table[(((i + 1) % 256) + 256) % 256]!;
    const s = f * f * (3 - 2 * f);
    return a + (b - a) * s;
  };
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
