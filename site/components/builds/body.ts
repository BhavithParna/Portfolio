import { COLS, ROWS } from "@/lib/builds/ascii";
import { MONO_FAMILY } from "@/lib/fonts";
import type { Lean } from "./lean";
import { pair } from "./pairs";
import { paintCells, penFor } from "./paint";
import { TONES, type Player } from "./player";
import { Wind } from "./wind";

/*
  The one body of type: a player's live grid, or on its way from one thing to
  the next: the word at the top of the page to the first picture, picture to
  picture, the last to the stills at the end.

  It is always the same kind of change, and the page itself carries it, as far
  along as `gone` says. What there was wears away from one side, piece by piece.
  The pieces go off in a stream, on a wind of their own (wind.ts), and build up
  what there is to be, from the thing in it that matters outwards. So half way
  there is some of both, whole, and a stream between them. Both scenes hold
  still meanwhile: there is nothing to draw but copies of pieces already painted.
*/

export type Place = { x: number; y: number; cw: number };

/** shares of the way: when the first piece goes, until when they go on going, and how long each is in the air */
const FIRST = 0.02,
  LEAVING = 0.62,
  AIR = 0.32;
const BANDS = 14; // how many lots they go in: a lot that leaves together lands together
const THIN = 0.3; // how much smaller characters are at the height of it, so the pieces show
const GATHER = 0.5; // how far they draw together on the way
const TURN = 0.16; // share of the way over which one character turns into the other
const AWAY = 26; // cells the pieces of the word that are not needed drift off
const SWEEP = 0.34; // s of wind the pieces of the word are off their way by, half way
const BREEZE = 0.13; // the same for the other changes, which have a way of their own to go
const SLACK = 0.045; // s over which the speed of a piece is taken
const BELOW = 26; // cells under its still that a piece comes up from
const GHOSTS = [0.34, 0.17]; // how solid each copy behind a scrolling picture is
const ECHO = "#2f5b5a"; // --ed-teal
const ALL_ECHO = { ink: ECHO, dim: ECHO, accent: ECHO, good: ECHO, alert: ECHO };

/** What an end of a journey is fixed to: the picture, the page as it scrolls, or nothing (it was caught in flight). */
const PICTURE = 0,
  PAGE = 1,
  CAUGHT = 2;

/** Something painted, cut up into cells. `full`: which of them are nothing but `colour`, and quicker to draw as that. */
export type Sheet = { canvas: HTMLCanvasElement; cols: number; rows: number; full?: Uint8Array; colour?: string };
/** What a character looks like: a cell of a player's picture (from FINE on, a quarter of one), or of something else that is painted. */
export type Face = { of: Player | Sheet; cell: number };
/** Characters anywhere on the page, in cells from the picture's place. No face: a place for one to come from or go to. */
export type Spots = { x: number[]; y: number[]; size: number[]; faces: (Face | null)[] };
/** A still at the end of the page. `row` is which row it is in, `col` which of the `cols` in that. */
export type Tile = Spots & {
  player: Player;
  left: number;
  top: number;
  cell: number;
  row: number;
  col: number;
  cols: number;
};
/** `at`: where each is in the flock it was taken from */
type Taken = Spots & { at?: number[] };
const noSpots = (): Spots => ({ x: [], y: [], size: [], faces: [] });

const FINE = COLS * ROWS;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (p: number) => p * p * (3 - 2 * p);

const between = (a: number, b: number) => a + Math.random() * (b - a);
const mean = (a: number[]) => a.reduce((sum, v) => sum + v, 0) / (a.length || 1);
/** The order things come in by `key`, from 0 for the first to 1 for the last. */
const ranks = (keys: number[]) => {
  const out: number[] = [];
  keys
    .map((_, i) => i)
    .sort((a, b) => keys[a] - keys[b])
    .forEach((k, n) => {
      out[k] = n / Math.max(1, keys.length - 1);
    });
  return out;
};

const FIELDS = [
  "x0",
  "y0",
  "x1",
  "y1",
  "size0",
  "size1",
  "solid0",
  "solid1",
  "wait",
  "long",
  "light",
  "turn",
  "fade",
  "until",
  "vx",
  "vy",
  "x",
  "y",
  "px",
  "py",
  "p",
  "solid",
  "size",
  "over",
] as const;

/** Everything in the air, an array to a property: they are run through every frame. */
class Flock {
  size = 0;
  /** what the faces are cut from */
  sources: (Player | Sheet)[] = [];
  /** the way out and back they all take, and to which side it bows, in cells */
  outX = 0;
  outY = 0;
  bowX = 0;
  bowY = 0;
  /** where they draw together, and how much */
  midX = 0;
  midY = 0;
  gather = 0;
  thin = 0;
  sweep = BREEZE;
  readonly f = {} as Record<(typeof FIELDS)[number], Float32Array>;
  /** source and cell of what each was and will be */
  readonly from: Int32Array;
  readonly fromCell: Int32Array;
  readonly to: Int32Array;
  readonly toCell: Int32Array;
  /** what each end is fixed to */
  readonly on0: Uint8Array;
  readonly on1: Uint8Array;

  constructor(room: number) {
    for (const name of FIELDS) this.f[name] = new Float32Array(room);
    const i = () => new Int32Array(room);
    this.from = i();
    this.fromCell = i();
    this.to = i();
    this.toCell = i();
    this.on0 = new Uint8Array(room);
    this.on1 = new Uint8Array(room);
  }
  private source(face: Face): number {
    const at = this.sources.indexOf(face.of);
    return at < 0 ? this.sources.push(face.of) - 1 : at;
  }
  /** One more, that looks like `was` and then like `will`. Everything not given here is for the caller to set. */
  add(
    was: Face,
    will: Face,
    on0: number,
    on1: number,
    x0: number,
    y0: number,
    size0: number,
    x1: number,
    y1: number,
    size1: number,
  ): number {
    const i = this.size++,
      { f } = this;
    f.x[i] = f.px[i] = f.x0[i] = x0;
    f.y[i] = f.py[i] = f.y0[i] = y0;
    f.x1[i] = x1;
    f.y1[i] = y1;
    f.size[i] = f.size0[i] = size0;
    f.size1[i] = size1;
    f.solid0[i] = f.solid1[i] = f.solid[i] = 1;
    f.light[i] = between(0.8, 1.2);
    // what is the same character all the way has nothing to turn into
    f.turn[i] = was.of === will.of && was.cell === will.cell ? 9 : between(0.5, 0.75);
    f.fade[i] = 0.25;
    f.until[i] = 9;
    this.from[i] = this.source(was);
    this.fromCell[i] = was.cell;
    this.to[i] = this.source(will);
    this.toCell[i] = will.cell;
    this.on0[i] = on0;
    this.on1[i] = on1;
    return i;
  }
}

type Plate = { canvas: HTMLCanvasElement; stamp: string };

export type Look = {
  dpr: number;
  scroll: number;
  /** how far a row trails the page, px. Null at rest. */
  lag: ((row: number) => number) | null;
  /** how far each teal copy trails the page, px, nearest first. As many as there are to be. */
  copies: readonly number[];
  lean: Lean;
};

export class Body {
  player: Player | null = null;
  /** how hard the wind blows, 1 being full */
  swing = 1;
  /** how many cells beside the picture are free for the stream */
  reach = 28;
  /** a picture comes apart into quarters of its characters */
  fine = true;
  /** how far along the change is, 0 to 1 */
  gone = 0;
  private flock: Flock | null = null;
  private readonly wind = new Wind();
  private last = 0;
  private scroll = 0; // where the page was when the change was made
  private readonly lift = [0, 0, 0]; // how far each kind of end has moved since, in cells
  private readonly plates = new Map<Player, Plate>();
  private readonly shade: Plate = { canvas: document.createElement("canvas"), stamp: "" };

  constructor(private readonly frontOf: (player: Player) => [number, number]) {}

  /** it is between two things */
  get moving(): boolean {
    return this.flock !== null;
  }

  /** Be there already. */
  set(player: Player | null): void {
    this.player = player;
    this.flock = null;
  }

  /** Have the pictures it may turn into next painted, and drop the rest. One at a time, so as not to be felt. */
  ready(players: Player[], cw: number): void {
    for (const p of this.plates.keys()) if (p !== this.player && !players.includes(p)) this.plates.delete(p);
    const next = players.find((p) => p !== this.player && !this.plates.has(p));
    if (next) this.plateOf(next, cw);
  }

  private begin(flock: Flock, scroll: number, gone: number): void {
    this.player = null;
    this.flock = flock;
    this.scroll = scroll;
    this.gone = gone;
    this.last = 0;
  }

  /** When each place in a picture is come down on, 0 to 1: first at the thing in it that matters. */
  private lateness(player: Player): (x: number, y: number) => number {
    const [fx, fy] = this.frontOf(player),
      far = Math.hypot(Math.max(fx, COLS - fx), Math.max(fy, ROWS - fy) * 2);
    return (x, y) => clamp01(Math.hypot(x - fx, y - fy * 2) / far);
  }

  /** What there is now, wherever it is. In the air, that is what can be seen of it. */
  private now(scroll: number, cell: number, high: number): Taken {
    if (this.player) return standing(this.player, this.fine);
    if (!this.flock) return noSpots();
    this.lift[PAGE] = (this.scroll - scroll) / cell;
    this.carry(this.flock, this.last);
    return airborne(this.flock, high);
  }

  /**
   * Off to `next` (a picture, or places on the page) from whatever there is now.
   * `way` is 1 going down the page and -1 going up; `cell` px to a cell, `high`
   * how many of them there are from the picture's top to the foot of the screen.
   */
  change(next: Player | Spots, way: number, scroll: number, cell: number, high: number): void {
    const old = this.flock,
      { wind, swing } = this,
      player = "grid" in next ? next : null;
    const src = this.now(scroll, cell, high),
      dst = player ? standing(player, this.fine) : (next as Spots),
      none = !src.x.length;
    // out over the free space on the side the next words come from, and round
    const outX = -this.reach * between(0.7, 1),
      outY = way * this.reach * between(0.2, 0.7),
      bow = (Math.random() < 0.5 ? -1 : 1) * between(0.3, 0.55);
    wind.rise(Math.atan2(outY, outX), 0.4, swing);
    if (none) {
      // nothing left of the last one to make it from (a jump down the page): it comes in from out there
      for (let i = 0; i < dst.x.length; i++) {
        src.x.push(dst.x[i] + outX);
        src.y.push(dst.y[i] + outY);
        src.size.push(dst.size[i]);
        src.faces.push(dst.faces[i]);
      }
    }

    // It wears away from the side where the next one starts, so that has room to grow.
    const [fx, fy] = player ? this.frontOf(player) : [COLS / 2, 0];
    const side =
      Math.hypot(COLS / 2 - fx, ROWS - fy * 2) > 5
        ? Math.atan2(ROWS - fy * 2, COLS / 2 - fx) + between(-0.5, 0.5)
        : between(0, 2 * Math.PI);
    const cx = Math.cos(side),
      cy = Math.sin(side),
      late = player ? this.lateness(player) : wind.ragged.bind(wind);
    const across = ({ x, y }: Spots) => {
      const along = x.map((v, i) => v * cx + y[i] * cy),
        a = along.reduce((m, v) => Math.min(m, v), Infinity),
        b = along.reduce((m, v) => Math.max(m, v), -Infinity);
      return along.map((v) => (v - a) / (b - a || 1));
    };
    const goes = ranks(across(src).map((v, i) => v + 0.3 * wind.ragged(src.x[i], src.y[i])));
    const comes = ranks(across(dst).map((v, i) => 0.45 * v + 0.8 * late(dst.x[i], dst.y[i])));

    const flock = new Flock(Math.max(src.x.length, dst.x.length)),
      { f } = flock;
    flock.outX = none ? 0 : outX;
    flock.outY = none ? 0 : outY;
    flock.bowX = -outY * bow;
    flock.bowY = outX * bow;
    flock.midX = COLS / 2;
    flock.midY = ROWS;
    flock.gather = none ? 0 : GATHER;
    flock.thin = THIN;
    inBands(src, dst, goes, comes, (s, d, first, last) => {
      const i = flock.add(
        src.faces[s]!,
        dst.faces[d]!,
        old || none ? CAUGHT : PICTURE,
        player ? PICTURE : PAGE,
        src.x[s],
        src.y[s],
        src.size[s],
        dst.x[d],
        dst.y[d],
        dst.size[d],
      );
      const own = Math.random(),
        k = old ? src.at![s] : -1,
        flying = old !== null && old.f.p[k] > 0 && old.f.p[k] < 1;
      // several out of one: the rest come off it before it goes itself. Several into one: the rest fade on it.
      f.solid0[i] = none || !first ? 0 : old ? old.f.solid[k] : 1;
      if (!last) {
        f.solid1[i] = 0;
        f.fade[i] = 0.8;
      }
      if (flying) {
        f.vx[i] = (old.f.x[k] - old.f.px[k]) / SLACK;
        f.vy[i] = (old.f.y[k] - old.f.py[k]) / SLACK;
      }
      const down = FIRST + LEAVING * comes[d] + AIR + 0.035 * own;
      f.wait[i] = flying || none ? 0 : FIRST + (old ? 0.4 : LEAVING) * goes[s] * (first ? 1 : 0.94);
      f.long[i] = Math.max(0.16, down - f.wait[i]);
      if (f.wait[i] + f.long[i] > 0.995) f.wait[i] = 0.995 - f.long[i];
    });
    this.begin(flock, scroll, 0);
  }

  /**
   * What there is now, ready to go into the stills at the end of the page. `rows` says between which
   * points of the way each row of them is made. Returns when each still is all there.
   */
  spread(
    tiles: Tile[],
    rows: readonly (readonly [number, number])[],
    scroll: number,
    cell: number,
    high: number,
    gone: number,
  ): number[] {
    const old = this.flock,
      { wind } = this,
      src = this.now(scroll, cell, high),
      done = tiles.map(() => 0);
    const tops = tiles.filter((t) => t.row === 0),
      dst = noSpots(),
      of: number[] = [],
      late: number[] = [];
    wind.rise(Math.PI / 2, 0.4, this.swing);
    // one after another along a row, each from the thing in it that matters
    const order = tiles.map((t) => {
      const near = this.lateness(t.player);
      return t.x.map(
        (x, i) =>
          (0.62 * t.col) / Math.max(1, t.cols - 1) + 0.38 * near((x - t.left) / t.cell, (t.y[i] - t.top) / t.cell),
      );
    });
    tiles.forEach((t, n) => {
      if (t.row) return;
      t.x.forEach((x, i) => {
        dst.x.push(x);
        dst.y.push(t.y[i]);
        dst.size.push(t.size[i]);
        dst.faces.push(t.faces[i]);
        of.push(n);
        late.push(order[n][i]);
      });
    });
    const goes = ranks(src.x.map((x, i) => -0.5 * x + 0.35 * src.y[i] + 22 * wind.ragged(x, src.y[i]))),
      comes = ranks(late);
    const flock = new Flock(
        Math.max(src.x.length, dst.x.length) + src.x.length + tiles.reduce((n, t) => n + (t.row ? t.x.length : 0), 0),
      ),
      { f } = flock;
    flock.thin = THIN * 0.6;
    const whole = rows[0][1],
      on = old ? CAUGHT : PICTURE;
    const land = (i: number, n: number, at: number, long: number) => {
      f.wait[i] = Math.max(0, at - long);
      f.long[i] = at - f.wait[i];
      done[n] = Math.max(done[n], at + 0.0005);
    };
    if (tops.length && src.x.length)
      inBands(src, dst, goes, comes, (s, d, first, last) => {
        const i = flock.add(
          src.faces[s]!,
          dst.faces[d]!,
          on,
          PAGE,
          src.x[s],
          src.y[s],
          src.size[s],
          dst.x[d],
          dst.y[d],
          dst.size[d],
        );
        if (!first) f.solid0[i] = 0;
        if (!last) {
          f.solid1[i] = 0;
          f.fade[i] = 0.8;
        }
        f.wait[i] = whole * (FIRST + 0.5 * goes[s] * (first ? 1 : 0.92));
        const at = whole * (0.42 + 0.57 * comes[d]);
        land(i, of[d], at, at - f.wait[i]);
      });
    // some go on past the foot of the screen, to the rows that are still to come
    if (rows.length > 1)
      src.x.forEach((x, s) => {
        if (Math.random() < (this.fine ? 0.7 : 0.4)) return;
        const face = src.faces[s]!,
          i = flock.add(
            face,
            face,
            on,
            PICTURE,
            x,
            src.y[s],
            src.size[s],
            x + between(-34, 6) * this.swing,
            high + 12,
            src.size[s],
          );
        f.solid0[i] = 0;
        f.wait[i] = whole * (FIRST + 0.5 * goes[s] * 0.94);
        f.long[i] = whole * between(0.4, 0.5);
      });
    // and there they come up into them
    tiles.forEach((t, n) => {
      if (!t.row && src.x.length) return;
      const [a, b] = rows[t.row],
        inward = (COLS / 2 - t.left - (COLS / 2) * t.cell) * 0.25;
      t.x.forEach((x, k) => {
        const i = flock.add(
          t.faces[k]!,
          t.faces[k]!,
          PAGE,
          PAGE,
          x + inward + between(-3, 3),
          t.y[k] + BELOW * between(0.8, 1.2) + 8 * order[n][k],
          t.size[k],
          x,
          t.y[k],
          t.size[k],
        );
        f.solid0[i] = 0;
        land(i, n, a + (b - a) * (0.4 + 0.58 * order[n][k] + 0.015 * Math.random()), (b - a) * 0.38);
      });
    });
    // once a still is all there the page shows it itself
    const still = new Map(tiles.map((t, n) => [t.faces[0]?.of, n]));
    for (let i = 0; i < flock.size; i++) {
      const n = still.get(flock.sources[flock.to[i]]);
      if (n !== undefined) f.until[i] = done[n];
    }
    this.begin(flock, scroll, gone);
    return done;
  }

  /** The word at the top, ready to come apart into `next` as `gone` goes from 0 to 1. The wind sets towards the picture. */
  loosen(next: Player, word: Spots, scroll: number, gone: number): void {
    const dst = standing(next, false),
      { wind } = this,
      { pairs, leftA } = pair(word, dst, 1),
      late = this.lateness(next);
    const flock = new Flock(pairs.length + leftA.length),
      { f } = flock;
    wind.rise(Math.atan2(ROWS - mean(word.y), COLS / 2 - mean(word.x)), 0.4, this.swing);
    flock.sweep = SWEEP;
    let lee = -Infinity,
      weather = Infinity;
    for (let i = 0; i < word.x.length; i++) {
      const along = word.x[i] * wind.east + word.y[i] * wind.south;
      lee = Math.max(lee, along);
      weather = Math.min(weather, along);
    }
    const add = (s: number, d: number) => {
      const was = word.faces[s]!,
        own = Math.random(),
        away = AWAY * this.swing * between(0.7, 1.3),
        x = word.x[s],
        y = word.y[s],
        size = word.size[s];
      const along = (lee - x * wind.east - y * wind.south) / (lee - weather || 1);
      const i =
        d >= 0
          ? flock.add(was, dst.faces[d]!, PAGE, PICTURE, x, y, size, dst.x[d], dst.y[d], 1)
          : flock.add(was, was, PAGE, PICTURE, x, y, size, x + wind.east * away, y + wind.south * away, size * 0.5);
      if (d < 0) f.solid1[i] = 0;
      f.wait[i] = 0.02 + 0.44 * clamp01(0.7 * along + 0.3 * wind.ragged(x, y)) + 0.06 * own;
      f.long[i] = 0.34 + 0.14 * (d >= 0 ? late(dst.x[d], dst.y[d]) : own);
      if (d >= 0) f.turn[i] = between(0.4, 0.6);
    };
    for (const [s, d] of pairs) add(s, d);
    for (const s of leftA) add(s, -1);
    this.begin(flock, scroll, gone);
  }

  /** Everything between, as far along as `gone` says; the air goes on moving about it. */
  private carry(flock: Flock, now: number): void {
    const { f, size, outX, outY, bowX, bowY, midX, midY, gather, thin, sweep, on0, on1 } = flock,
      { wind, gone, lift } = this;
    const {
      x0,
      y0,
      x1,
      y1,
      size0,
      size1,
      solid0,
      solid1,
      wait,
      long,
      light,
      turn,
      fade,
      vx,
      vy,
      x,
      y,
      px,
      py,
      solid,
      over,
    } = f;
    const keep = Math.exp(-Math.min(0.05, now - this.last) / SLACK);
    this.last = now;
    wind.blow(now * 0.5);
    for (let i = 0; i < size; i++) {
      const p = clamp01((gone - wait[i]) / long[i]),
        e = smooth(p),
        ay = y0[i] + lift[on0[i]],
        by = y1[i] + lift[on1[i]];
      let nx = x0[i] + (x1[i] - x0[i]) * e,
        ny = ay + (by - ay) * e,
        high = 0;
      f.p[i] = p;
      if (p > 0 && p < 1) {
        const q = 1 - p,
          own = light[i];
        high = 16 * p * p * q * q;
        wind.at(nx, ny, p);
        // together, out along the way and round to the other side of it, off it by the wind
        nx += (midX - nx) * gather * high + (outX + bowX * (q - p) * 2) * high * own + wind.vx * high * own * sweep;
        ny += (midY - ny) * gather * high + (outY + bowY * (q - p) * 2) * high * own + wind.vy * high * own * sweep;
        // what was already moving carries on, and comes round
        const drift = long[i] * p * q * q * q;
        nx += vx[i] * drift;
        ny += vy[i] * drift;
      }
      px[i] = nx + (px[i] - nx) * keep;
      py[i] = ny + (py[i] - ny) * keep;
      x[i] = nx;
      y[i] = ny;
      f.size[i] = (size0[i] + (size1[i] - size0[i]) * e) * (1 - thin * high);
      const a = solid0[i],
        b = solid1[i];
      solid[i] =
        a === b && a === 1
          ? 1
          : a * (1 - clamp01(p / 0.12)) +
            (p > 0 ? clamp01(p / 0.12) : 0) * (b ? 1 : 1 - smooth(clamp01((p - fade[i]) / Math.min(0.7, 1 - fade[i]))));
      over[i] = clamp01((p - turn[i]) / TURN);
    }
  }

  draw(ctx: CanvasRenderingContext2D, now: number, place: Place, look: Look): void {
    if (this.flock && !this.gone) this.warm(ctx, place, look);
    if (this.flock) this.drawFlock(ctx, this.flock, now, place, look);
    else if (this.player) this.drawHeld(ctx, this.player, place, look);
  }

  /** The word is whole, and the page shows it. Have what it will be cut from on the graphics card by the time it goes. */
  private warm(ctx: CanvasRenderingContext2D, place: Place, { dpr }: Look): void {
    ctx.globalAlpha = 0.004;
    for (const of of this.flock!.sources)
      ctx.drawImage("grid" in of ? this.plateOf(of, Math.round(place.cw * dpr)) : of.canvas, 0, 0, 2, 2, 0, 0, 2, 2);
    ctx.globalAlpha = 1;
  }

  private plateOf(player: Player, cw: number): HTMLCanvasElement {
    let plate = this.plates.get(player);
    if (!plate) this.plates.set(player, (plate = { canvas: document.createElement("canvas"), stamp: "" }));
    return this.paint(plate, player, cw);
  }

  /** A player's picture on a canvas of its own, painted once per scene frame. */
  private paint(plate: Plate, player: Player, cw: number, tones = TONES): HTMLCanvasElement {
    const { canvas } = plate,
      stamp = `${player.scene.alt}${player.version}:${cw}`;
    if (stamp === plate.stamp) return canvas;
    plate.stamp = stamp;
    canvas.width = cw * COLS;
    canvas.height = cw * 2 * ROWS;
    paintCells(penFor(canvas.getContext("2d")!, cw, MONO_FAMILY), player.grid.cells, 0, 0, tones);
    return canvas;
  }

  private drawFlock(
    ctx: CanvasRenderingContext2D,
    flock: Flock,
    now: number,
    place: Place,
    { dpr, scroll }: Look,
  ): void {
    const cw = Math.round(place.cw * dpr),
      left = Math.round(place.x * dpr),
      top = Math.round(place.y * dpr),
      high = ctx.canvas.height;
    this.lift[PAGE] = (this.scroll - scroll) / place.cw;
    this.carry(flock, now);
    const { f, size, from, to } = flock,
      { x, y, p, solid, over, until } = f,
      { gone } = this;
    for (let n = 0; n < flock.sources.length; n++) {
      const of = flock.sources[n],
        player = "grid" in of,
        image = player ? this.plateOf(of, cw) : of.canvas,
        cols = player ? COLS : of.cols;
      const sw = image.width / cols,
        sh = image.height / (player ? ROWS : of.rows),
        full = player ? undefined : of.full;
      if (!player && of.colour) ctx.fillStyle = of.colour;
      for (let i = 0; i < size; i++) {
        const was = from[i] === n,
          will = to[i] === n;
        if (!was && !will) continue;
        let w = f.size[i] * cw,
          py0 = top + y[i] * cw;
        if (solid[i] < 0.02 || gone >= until[i] || py0 > high || py0 < -2 * w) continue;
        let px0 = left + x[i] * cw;
        const o = over[i];
        // a piece that has not left, or has landed, is laid square, or there would be seams
        if (p[i] === 0 || p[i] === 1) {
          px0 = Math.round(px0);
          py0 = Math.round(py0);
          w = Math.round(w);
        }
        // the two overlap as one turns into the other, or it would dim between them
        for (let side = was && o < 1 ? 0 : 1; side < (will && o > 0 ? 2 : 1); side++) {
          let cell = side ? flock.toCell[i] : flock.fromCell[i],
            across = cols,
            cellW = sw,
            cellH = sh;
          if (player && cell >= FINE) {
            cell -= FINE;
            across *= 2;
            cellW /= 2;
            cellH /= 2;
          }
          const much = Math.min(1, side ? 2 * o : 2 - 2 * o);
          ctx.globalAlpha = solid[i] * much;
          if (full?.[cell]) ctx.fillRect(px0, py0, w, w * 2);
          else
            ctx.drawImage(
              image,
              (cell % across) * cellW,
              Math.floor(cell / across) * cellH,
              cellW,
              cellH,
              px0,
              py0,
              w,
              w * 2,
            );
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /* A held picture is laid down row by row, so rows and copies can trail the page for the price of a few copies. */
  private drawHeld(
    ctx: CanvasRenderingContext2D,
    player: Player,
    place: Place,
    { dpr, lag, copies, lean }: Look,
  ): void {
    const cw = Math.round(place.cw * dpr),
      rowH = cw * 2,
      w = cw * COLS,
      plate = this.plateOf(player, cw);
    const x = Math.round(place.x * dpr),
      y = Math.round(place.y * dpr);
    const down = (r: number) => Math.round((lag?.(r) ?? 0) * dpr);
    const rows = (from: HTMLCanvasElement, by: number) => {
      for (let r = 0; r < ROWS; r++) {
        // down to where the next one starts, or solid shapes would come apart in stripes
        const top = r * rowH + down(r),
          end = (r + 1) * rowH + down(Math.min(ROWS - 1, r + 1));
        ctx.drawImage(from, 0, r * rowH, w, rowH, x, y + top + by * dpr, w, end - top);
      }
    };
    if (copies.some((c) => Math.abs(c) * dpr >= 1)) {
      const shade = this.paint(this.shade, player, cw, ALL_ECHO);
      for (let i = copies.length - 1; i >= 0; i--) {
        ctx.globalAlpha = GHOSTS[i] * Math.min(1, (Math.abs(copies[i]) * dpr) / rowH);
        rows(shade, copies[i]);
      }
      ctx.globalAlpha = 1;
    }
    if (lag) rows(plate, 0);
    else ctx.drawImage(plate, x, y);
    if (!lean.active) return;

    // the cells about the pointer are taken out and laid back as one bent sheet: each reaches to where its neighbours are now
    const { x: lx, y: ly } = lean,
      near: number[] = [];
    for (let k = 0; k < lx.length; k++) if (lx[k] || ly[k]) near.push(k);
    for (const k of near)
      ctx.clearRect(x + (k % COLS) * cw, y + Math.floor(k / COLS) * rowH + down(Math.floor(k / COLS)), cw, rowH);
    for (const k of near) {
      const c = k % COLS,
        r = Math.floor(k / COLS),
        right = c < COLS - 1 ? lx[k + 1] : lx[k],
        under = r < ROWS - 1 ? ly[k + COLS] : ly[k];
      const x0 = (c + lx[k]) * cw,
        y0 = r * rowH + ly[k] * cw;
      ctx.drawImage(
        plate,
        c * cw,
        r * rowH,
        cw,
        rowH,
        x + x0,
        y + down(r) + y0,
        (c + 1 + right) * cw - x0,
        (r + 1) * rowH + under * cw - y0,
      );
    }
  }
}

/** A player's characters, each in its place, or the four quarters of each. */
function standing(player: Player, fine: boolean): Taken {
  const out = noSpots(),
    n = fine ? 2 : 1;
  player.grid.cells.forEach((c, cell) => {
    if (c.ch === " ") return;
    const x = cell % COLS,
      y = Math.floor(cell / COLS);
    for (let k = 0; k < n * n; k++) {
      const dx = k % n,
        dy = k >> 1;
      out.x.push(x + dx / n);
      out.y.push((y + dy / n) * 2);
      out.size.push(1 / n);
      out.faces.push({ of: player, cell: fine ? FINE + (y * 2 + dy) * COLS * 2 + x * 2 + dx : cell });
    }
  });
  return out;
}

/** What is in the air and on the screen, as it is; `at` is where each is in the flock. */
function airborne(flock: Flock, high: number): Taken {
  const out = noSpots(),
    at: number[] = [],
    { f } = flock;
  for (let i = 0; i < flock.size; i++) {
    if (f.solid[i] < 0.1 || f.y[i] > high || f.y[i] < -high) continue;
    const turned = f.over[i] >= 0.5;
    out.x.push(f.x[i]);
    out.y.push(f.y[i]);
    out.size.push(f.size[i]);
    out.faces.push({
      of: flock.sources[turned ? flock.to[i] : flock.from[i]],
      cell: turned ? flock.toCell[i] : flock.fromCell[i],
    });
    at.push(i);
  }
  return { ...out, at };
}

/**
 * Who becomes whom, when each side has its own order of going and coming (0 to 1).
 * The first to go are the first to come; among those of one lot, neighbours stay
 * neighbours. Where there are more on one side than the other, several share one:
 * `first` is false for all but one of those that come out of the same place, `last`
 * for all but one that go into the same.
 */
function inBands(
  a: Spots,
  b: Spots,
  goes: number[],
  comes: number[],
  each: (s: number, d: number, first: boolean, last: boolean) => void,
): void {
  const bands = Math.min(BANDS, a.x.length, b.x.length);
  const lots = (order: number[]) => {
    const out: number[][] = Array.from({ length: bands }, () => []);
    order.forEach((r, i) => out[Math.min(bands - 1, Math.floor(r * bands))].push(i));
    return out;
  };
  const from = lots(goes),
    into = lots(comes),
    of = ({ x, y }: Spots, l: number[]) => ({ x: l.map((i) => x[i]), y: l.map((i) => y[i]) });
  for (let n = 0; n < bands; n++) {
    const many = from[n].length > into[n].length,
      one = many ? into[n] : from[n],
      more = many ? from[n] : into[n],
      taken = new Set<number>();
    for (const [o, m] of pair(of(many ? b : a, one), of(many ? a : b, more), Infinity).pairs) {
      const only = !taken.has(o);
      taken.add(o);
      if (many) each(more[m], one[o], true, only);
      else each(one[o], more[m], only, true);
    }
  }
}
