/**
 * The TV tape, "Occupants" (engine/scare.ts): the beat sheet as pure numbers. No three.js and no
 * DOM here, so node can test it (scripts/horror-beats.test.mjs): the light never changes more than
 * three times a second, the screen never cuts more than three times a second, and everything is
 * back at rest when the tape ends. Design and research: plan/reviews/horror-research.md.
 *
 * The shape (seconds after the second click on the TV):
 *
 *   0     the set comes on: black, fine snow. The song goes muffled and a little slow, as if it were
 *         in the next room; the room's light sinks a little.
 *   2     card: a message for the person in this room, recorded tonight (the visitor's own date
 *         and time).
 *   9     card: stay where you are.
 *  13     card: the room will be shown on this screen.
 *  16.5   the room, filmed from the TV. The visitor's own local time runs in the corner. They are
 *         not on it. Held: nothing happens.
 *  25     on the screen only, far back by the door and half behind the boxes, someone is standing
 *         in the dark. The count still says 1. Not pointed out.
 *  30     card: do not turn around (3 s), then the room again. Whoever it was is gone.
 *  33     the strip of light under the door, behind the visitor, is broken by two shadows: someone
 *         is standing outside. Real, in the room as well as on the screen. One faint creak.
 *  39     the count in the corner goes from 1 to 2.
 *  44     the shadows go; the light under the door goes out, and stays out.
 *  46     on the screen, someone stands exactly where the visitor stands, hood up, in a hoodie
 *         like the one on the desk chair. It moves when they move.
 *  55     it falls behind them: 0.3 s, then 0.8 s late.
 *  59     it stops following and holds, perfectly still.
 *  61     it turns its head, slowly, toward the door. Then back to the screen.
 *  69     the count goes back to 1. The song stops.
 *  70     card: thank you, you may continue.
 *  73.5   the set goes off.
 *  75     the end: the site comes back; the song returns, slowly. The light under the door stays
 *         out until the page is reloaded.
 *
 * ===== TUNE HERE =====
 */
export const BEATS = {
  /** First click arms the tape (a VCR prompt on the TV); it disarms by itself after this long. */
  armTimeout: 8,
  card1: 2,
  card2: 9,
  card3: 13,
  feedOn: 16.5,
  /** Someone in the far corner, on the screen only: from, to (hidden under the card that follows). */
  corner: [25, 30] as readonly [number, number],
  /** "Do not turn around": from, to. */
  card4: [30, 33] as readonly [number, number],
  feetOn: 33,
  creak: 33.4,
  feetShift: 37.5,
  count2: 39,
  feetOff: 44,
  doorDark: 44.6,
  figureOn: 46,
  /** The lag behind the visitor grows between these times, to `lagMax` seconds. */
  lag: [55, 58] as readonly [number, number],
  lagMax: 0.8,
  freeze: 59,
  /** The head turns toward the door over [from, to], and back over [back, backTo]. */
  turn: [61, 64.5] as readonly [number, number],
  turnBack: [66.5, 69] as readonly [number, number],
  count1: 69,
  silence: 69.5,
  card5: 70,
  tvOff: 73.5,
  /** The picture shrinks to a line and fades, this long. */
  tvOffFor: 0.6,
  end: 75,
  /** The room's light sinks to this (of normal) over the first seconds and comes back at the end. */
  roomDim: 0.82,
  roomDimFor: 12,
  /** Escape: the set goes off this fast, then the room is back. */
  skipFor: 0.45,
  /** Reduced motion: the figure is redrawn as a still this often. */
  stillEvery: 2,
  /** Cards fade in/out over this long under reduced motion (they cut otherwise). */
  cardFade: 0.6,
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smooth = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** The room's light, 0..1 of normal (a multiplier on exposure), `t` seconds into the tape. One slow sag, one slow return. */
export function roomLight(t: number): number {
  if (t <= 0 || t >= BEATS.end) return 1;
  const down = smooth(t / BEATS.roomDimFor);
  const up = smooth((t - BEATS.tvOff) / (BEATS.end - BEATS.tvOff));
  return 1 - (1 - BEATS.roomDim) * down * (1 - up);
}

/** The cards, in order. Text is drawn by screen.ts. */
export const CARDS = {
  c1: ['THIS MESSAGE IS FOR', 'THE PERSON IN', 'THIS ROOM.'],
  c2: ['STAY WHERE', 'YOU ARE.'],
  c3: ['THE ROOM WILL BE', 'SHOWN ON', 'THIS SCREEN.'],
  c4: ['DO NOT', 'TURN AROUND.'],
  c5: ['THANK YOU.', 'YOU MAY CONTINUE.'],
} as const;
export type CardId = keyof typeof CARDS;

/** What the screen shows at `t`. */
export type ScreenState =
  | { kind: 'black' }
  | { kind: 'card'; card: CardId; since: number; until: number }
  | { kind: 'feed' }
  | { kind: 'off'; k: number };

export function screenAt(t: number): ScreenState {
  if (t >= BEATS.tvOff) return { kind: 'off', k: clamp((t - BEATS.tvOff) / BEATS.tvOffFor, 0, 1) };
  if (t >= BEATS.card5) return { kind: 'card', card: 'c5', since: BEATS.card5, until: BEATS.tvOff };
  const [c4a, c4b] = BEATS.card4;
  if (t >= c4a && t < c4b) return { kind: 'card', card: 'c4', since: c4a, until: c4b };
  if (t >= BEATS.feedOn) return { kind: 'feed' };
  if (t >= BEATS.card3) return { kind: 'card', card: 'c3', since: BEATS.card3, until: BEATS.feedOn };
  if (t >= BEATS.card2) return { kind: 'card', card: 'c2', since: BEATS.card2, until: BEATS.card3 };
  if (t >= BEATS.card1) return { kind: 'card', card: 'c1', since: BEATS.card1, until: BEATS.card2 };
  return { kind: 'black' };
}

/** Every moment the picture changes at once (a cut). The test keeps them more than a third of a second apart. */
export const CUTS: readonly number[] = [
  0,
  BEATS.card1,
  BEATS.card2,
  BEATS.card3,
  BEATS.feedOn,
  BEATS.card4[0],
  BEATS.card4[1],
  BEATS.card5,
  BEATS.tvOff,
];

/** The count in the feed's corner. */
export function occupantsAt(t: number): number {
  return t >= BEATS.count2 && t < BEATS.count1 ? 2 : 1;
}

/** How many seconds behind the visitor the figure moves; Infinity once it has stopped following. */
export function figureLag(t: number): number {
  if (t >= BEATS.freeze) return Infinity;
  const [a, b] = BEATS.lag;
  if (t < a) return 0;
  // two steps, not a smooth slide: 0.3 s, then the full lag
  return t < (a + b) / 2 ? 0.3 : BEATS.lagMax;
}

/** The head's turn toward the door, 0..1 (0: where it was when it froze, 1: at the door). */
export function headTurn(t: number, reduced = false): number {
  const [a, b] = BEATS.turn;
  const [c, d] = BEATS.turnBack;
  if (reduced) return t >= (a + b) / 2 && t < (c + d) / 2 ? 1 : 0;
  // eased slowly at both ends: the turn takes far longer than a person's would
  return smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c)));
}

/** The shadows under the door: 0..1 how present (they fade in and out over half a second). */
export function feetAt(t: number): number {
  return smooth((t - BEATS.feetOn) / 0.5) * (1 - smooth((t - BEATS.feetOff) / 0.5));
}

/** The light under the door, 0..1 of normal. */
export function doorGlow(t: number): number {
  return 1 - smooth((t - BEATS.doorDark) / 0.8);
}

/** Card opacity for reduced motion (a fade at each end); 1 otherwise. */
export function cardAlpha(t: number, since: number, until: number, reduced: boolean): number {
  if (!reduced) return 1;
  const f = BEATS.cardFade;
  return smooth((t - since) / f) * (1 - smooth((t - (until - f)) / f));
}
