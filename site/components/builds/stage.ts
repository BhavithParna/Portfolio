import { COLS, ROWS } from "@/lib/builds/ascii";
import type { BuildEntry } from "@/lib/builds/entries";
import { onVelocity } from "@/components/edition/velocity";
import { MONO_FAMILY } from "@/lib/fonts";
import { Body, type Place, type Sheet, type Spots, type Tile } from "./body";
import { frontOf } from "./fronts";
import { Lean } from "./lean";
import { FRAME, isPaused, onPause, Player } from "./player";

/*
  The one picture beside the entries of /builds, on a canvas that stays while
  the page scrolls. How far the page is says what it should be: beside an entry
  its project, whole; between two, on its way from one to the other, as far as
  the page has come (body.ts). The word at the top comes before the first, and
  the stills of all nine after the last. If the page stops on the way, it goes
  on to the nearer. If the page is far ahead, it goes straight there.
*/

export type StageParts = {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  heading: HTMLElement;
  entries: HTMLElement[];
  /** the stills at the end, and what holds them */
  all: HTMLElement;
  /** the live picture's place, for the pointer and the keyboard */
  art: HTMLElement;
};

export const NARROW = "(max-width: 1000px)";
/** how closely the rows follow the page */
const FOLLOW = 0.16;
/** how far the teal copies trail at full speed, as a share of the picture's height, and how soon each follows */
const TRAILS = [0.035, 0.075];
const LERPS = [0.16, 0.1];

/** how much of a screen goes by while the word at the top becomes the first picture */
const OPENING = 0.66;
/** how closely a change follows the page (s), and when it goes on by itself; at most how fast (whole ways a second), and into the stills */
const NEARLY = 0.09,
  ITSELF = 0.26,
  FASTEST = 1.1,
  FASTEST_OUT = 0.75;
/** s the page has to be still before a change goes on by itself */
const STILL = 0.35;
/** what part of the way from one entry to the next the change takes up */
const BETWEEN = [0.2, 0.9];
/** px of scrolling over which the trailing copies are gone before a change */
const CALM = 220;
/** the width of the pieces the word is cut into, in the picture's cells */
const PIECE = 0.6;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function startStage(builds: BuildEntry[], parts: StageParts): () => void {
  const { root, canvas, heading, entries, all, art } = parts;
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const players = builds.map((b) => new Player(b.scene));
  const tiles = Array.from(all.children) as HTMLElement[];
  const END = builds.length; // the state after the last project
  const blocks = entries.map((el) => el.querySelector<HTMLElement>("[data-words]") ?? el);
  const body = new Body((p) => frontOf(builds[players.indexOf(p)].slug, p.grid.cells));
  const lean = new Lean();
  const narrowQuery = window.matchMedia(NARROW);

  let W = 0,
    H = 0,
    dpr = 1,
    narrow = false;
  let place: Place = { x: 0, y: 0, cw: 10 };
  /** where on the page each change begins and ends: the opening, then after each project */
  let legs: (readonly [number, number])[] = [];
  /** where in the last of them each row of stills is made, as shares of it, and the row each still is in */
  let rows: [number, number][] = [],
    rowOf: number[] = [];
  /** what is there, or, while it changes, what it comes from and what it goes to. -1 is the word at the top, null for wherever it was. */
  let from: number | null = null,
    to: number | null = null;
  /** it goes to `to` in its own time, not the page's */
  let jump = false;
  /** where the page has it, as a project and a share of the way to the next, and how long the page has been still */
  let want = 0,
    idle = 0;
  /** when each still is all there */
  let done: number[] = [];
  let ready = false,
    seen = false,
    gone = false;
  let last = 0,
    owed = 0,
    dirty = true;
  let pull = 0;
  let copies: number[] = [];
  let pointer: { x: number; y: number } | null = null;
  /** the word at the top, painted and cut up */
  let word: { sheet: Sheet; cells: number[]; size: number } | null = null;

  /* ─── Scenes start from their most telling moment; got ready a bit at a time ─── */
  /** which cells of each still have a character in them */
  const stills: number[][] = [];
  const owing = players.map((p) => Math.round(p.scene.still / FRAME));
  const prepare = (i: number, ms = Infinity) => {
    if (stills[i]) return;
    for (const from = performance.now(); owing[i] && performance.now() - from < ms; owing[i]--)
      players[i].advance(FRAME);
    if (!owing[i]) stills[i] = players[i].grid.cells.flatMap((c, k) => (c.ch === " " ? [] : [k]));
  };

  /* ─── Geometry ─── */
  const measure = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const at = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, bottom: r.bottom + window.scrollY };
    };
    const tops = blocks.map(at),
      foot = tiles.map((el) => at(el));
    const ratio = Math.min(narrowQuery.matches ? 1.5 : 2, window.devicePixelRatio || 1);
    if (w === W && h === H && ratio === dpr) return plan(tops, foot);
    W = w;
    H = h;
    dpr = ratio;
    narrow = narrowQuery.matches;
    word = null;
    copies = Array(narrow ? 1 : TRAILS.length).fill(0);
    labelled = undefined;
    pointer = null;
    lean.reset();
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    // whole device pixels to a cell, everywhere
    const whole = (v: number) => Math.max(2, Math.floor(v * dpr + 0.01)) / dpr;
    const size = (cw: number) => ({ w: cw * COLS, h: cw * ROWS * 2 });
    if (narrow) {
      const head = parseFloat(getComputedStyle(root).getPropertyValue("--mh-h")) || 56;
      const cw = whole(Math.min(W / COLS, (H * 0.3) / (ROWS * 2)));
      place = { x: (W - size(cw).w) / 2, y: head, cw };
      root.style.setProperty("--foot", `${head + size(cw).h}px`);
      root.style.removeProperty("--pad");
    } else {
      const side = parseFloat(getComputedStyle(heading.parentElement ?? heading).paddingLeft) || 72;
      const cw = whole(Math.min(((W - side * 2) * 0.44) / COLS, (H * 0.6) / (ROWS * 2)));
      // level with the words of an entry in the middle of the screen
      // the words (34vw in builds.css) and the picture sit together, centred as a pair
      const words = W * 0.34;
      const gap = Math.max(32, W * 0.035);
      const pad = Math.max(side, (W - words - gap - size(cw).w) / 2);
      root.style.setProperty("--pad", `${pad}px`);
      place = { x: pad + words + gap, y: (H - size(cw).h) / 2, cw };
    }
    Object.assign(art.style, {
      left: `${place.x}px`,
      top: `${place.y}px`,
      width: `${place.cw * COLS}px`,
      height: `${place.cw * ROWS * 2}px`,
    });
    body.swing = narrow ? 0.5 : 1;
    body.fine = !narrow;
    // the stream keeps off the words
    body.reach = narrow ? 9 : clamp((place.x - blocks[0].getBoundingClientRect().right) / place.cw, 8, 44);
    plan(tops, foot);
    // a new size is a new layout: be there already
    if (ready) settle();
  };

  type Edges = { top: number; bottom: number };
  /** Where on the page each change is to happen. */
  const plan = (tops: Edges[], stills: Edges[]) => {
    const under = narrow ? place.y + place.cw * ROWS * 2 : 0,
      most = document.documentElement.scrollHeight - H;
    // where the page is when an entry is in the middle of the screen
    const mid = tops.map(({ top, bottom }) => (top + bottom) / 2 - H / 2);
    legs = [[0, H * OPENING]];
    const after = (a: number, b: number) => {
      const start = Math.max(a, legs[legs.length - 1][1]);
      legs.push([start, Math.max(b, start + 1)]);
    };
    for (let i = 1; i < END; i++) {
      // in one column: as the next title comes up to its place under the picture
      if (narrow) after(tops[i].top - under - (H - under) * 0.92, tops[i].top - under - (H - under) * 0.25);
      else after(mid[i - 1] + (mid[i] - mid[i - 1]) * BETWEEN[0], mid[i - 1] + (mid[i] - mid[i - 1]) * BETWEEN[1]);
    }

    // the stills: each row is made as it comes up the screen
    const at: number[] = [];
    rowOf = stills.map(
      ({ top }) => (at.some((y) => Math.abs(y - top) < 4) || at.push(top), at.findIndex((y) => Math.abs(y - top) < 4)),
    );
    const high = place.cw && stills[0] ? stills[0].bottom - stills[0].top : 0;
    const step = Math.min(H * 0.48, at.length > 1 ? (at[at.length - 1] - at[0]) / (at.length - 1) : H);
    const ends = at.map((top, r) => Math.min(top + high / 2 - H * 0.68, most - 8 - (at.length - 1 - r) * step));
    after(Math.min(ends[0] - step, mid[END - 1] + (ends[0] - mid[END - 1]) * BETWEEN[0]), ends[ends.length - 1]);
    const [a, b] = legs[END],
      share = (y: number) => clamp((y - a) / (b - a), 0, 1);
    rows = ends.map((y, r) => [r ? share(y - step) : 0, share(y)]);
  };

  /* ─── The two ends of the page, as places for characters ─── */
  /** A page position in the picture's cells. */
  const cellsFrom = (x: number, y: number) => [(x - place.x) / place.cw, (y - place.y) / place.cw] as const;

  /** The word at the top: its own pixels, in pieces. */
  const inWord = (): Spots => {
    const el = heading.querySelector<HTMLElement>(".ed-echo-fill") ?? heading,
      box = el.getBoundingClientRect();
    // whole device pixels, so that the pieces still in place are the word exactly
    const left = Math.floor(box.left * dpr),
      top = Math.floor(box.top * dpr),
      pw = Math.max(2, Math.round(place.cw * PIECE * dpr));
    if (!word) {
      const style = getComputedStyle(el),
        text = el.textContent ?? "";
      const cols = Math.ceil((box.width * dpr) / pw) + 1,
        rows = Math.ceil((box.height * dpr) / (pw * 2)) + 1;
      const sheet = { canvas: document.createElement("canvas"), cols, rows };
      sheet.canvas.width = cols * pw;
      sheet.canvas.height = rows * pw * 2;
      const paint = (p: CanvasRenderingContext2D) => {
        p.scale(dpr, dpr);
        p.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        p.letterSpacing = style.letterSpacing;
        p.fillStyle = style.color;
        const m = p.measureText(text);
        p.fillText(
          text,
          box.left - left / dpr,
          box.top - top / dpr + (box.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2,
        );
      };
      paint(sheet.canvas.getContext("2d")!);
      // read from a copy: a canvas that is read is kept off the graphics card
      const probe = document.createElement("canvas");
      probe.width = sheet.canvas.width;
      probe.height = sheet.canvas.height;
      const p = probe.getContext("2d", { willReadFrequently: true })!;
      paint(p);
      const { data, width } = p.getImageData(0, 0, probe.width, probe.height),
        ink = new Uint32Array(cols * rows);
      for (let k = 3, n = 0; k < data.length; k += 4, n++)
        ink[Math.floor(n / width / (pw * 2)) * cols + Math.floor((n % width) / pw)] += data[k];
      const full = Uint8Array.from(ink, (v) => (v === 255 * pw * pw * 2 ? 1 : 0));
      word = {
        sheet: { ...sheet, full, colour: style.color },
        size: pw / dpr / place.cw,
        cells: Array.from(ink.keys()).filter((k) => ink[k] > 40),
      };
    }
    const { sheet, cells, size } = word,
      [x, y] = cellsFrom(left / dpr, top / dpr);
    return {
      x: cells.map((c) => x + (c % sheet.cols) * size),
      y: cells.map((c) => y + Math.floor(c / sheet.cols) * 2 * size),
      size: cells.map(() => size),
      faces: cells.map((cell) => ({ of: sheet, cell })),
    };
  };

  /** The stills at the end, every character of them. */
  const inStills = (): Tile[] =>
    tiles.flatMap((el, i) => {
      const canvas = el.querySelector("canvas"),
        r = canvas?.getBoundingClientRect();
      if (!canvas || !r?.width) return [];
      prepare(i);
      const [left, top] = cellsFrom(r.left, r.top),
        cell = r.width / COLS / place.cw,
        of = { canvas, cols: COLS, rows: ROWS },
        row = rowOf[i];
      return [
        {
          player: players[i],
          left,
          top,
          cell,
          row,
          col: i - rowOf.indexOf(row),
          cols: rowOf.filter((n) => n === row).length,
          x: stills[i].map((c) => left + (c % COLS) * cell),
          y: stills[i].map((c) => top + Math.floor(c / COLS) * 2 * cell),
          size: stills[i].map(() => cell),
          faces: stills[i].map((c) => ({ of, cell: c })),
        },
      ];
    });
  /** The page shows a still itself once it is all there. */
  const hand = () =>
    tiles.forEach((el, i) =>
      el.toggleAttribute("data-out", !(to === END && (from === END || body.gone >= (done[i] ?? 2)))),
    );

  /** The word's own letters are there only while it is whole. */
  const whole = () => {
    const apart = from !== -1 || body.gone > 0;
    heading.toggleAttribute("data-apart", apart);
    // the outlines behind them go as the pieces do
    heading.style.setProperty(
      "--outline",
      !apart ? "" : from === -1 ? clamp(1 - body.gone * 2.6, 0, 1).toFixed(2) : "0",
    );
  };

  /** Where the page has it: a project, and a share of the way to the next. */
  const reached = (scroll: number): number => {
    let k = END;
    while (k > 0 && scroll <= legs[k][0]) k--;
    const [a, b] = legs[k];
    return k - 1 + clamp((scroll - a) / (b - a), 0, 1);
  };
  /** The nearest place it can stay: a picture, or so many rows of stills. The opening can stay anywhere. */
  const rest = (at: number): number => {
    if (at < 0) return at;
    if (at <= END - 1) return Math.round(at);
    const g = at - END + 1,
      r = rows.findIndex(([, b]) => g < b);
    if (r < 0) return END;
    const a = r ? rows[r - 1][1] : 0,
      b = rows[r][1];
    // no row that has come up far enough to be missed is left out
    return END - 1 + (g - a > (b - a) * (r ? 0.25 : 0.5) ? b : a);
  };

  const high = () => (H - place.y) / place.cw;
  /** Stay: this project, the word, or the stills. */
  const be = (next: number) => {
    from = to = next;
    jump = false;
    done = [];
    if (next === -1) {
      to = 0; // whole, and ready to go; each time on another wind
      body.loosen(players[0], inWord(), window.scrollY, 0);
    } else body.set(players[next] ?? null);
  };
  /** Set off from what there is now. Between neighbours the page carries it, at `gone` of the way. */
  const go = (next: number, carried: boolean, gone = 0) => {
    const scroll = window.scrollY,
      way = Math.sign(next - (from ?? to ?? next)) || (want < next ? -1 : 1),
      { cw } = place;
    prepare(clamp(next, 0, END - 1));
    if (from === END && to === END) {
      // out of the stills: they are in the air again first
      body.set(players[END - 1]);
      body.spread(inStills(), rows, scroll, cw, high(), 1);
    }
    const settled = !body.moving && from === to ? from : null;
    if (next === END) done = body.spread(inStills(), rows, scroll, cw, high(), gone);
    else {
      body.change(next < 0 ? inWord() : players[next], way, scroll, cw, high());
      body.gone = gone;
      done = [];
    }
    from = carried || next === END ? settled : null;
    to = next;
    jump = !carried;
  };
  /** Off along the change between two neighbours, from either end of it. The first and the last are always the same way round. */
  const step = (at: number, way: number) => {
    if (at === 0 && way < 0) {
      be(-1);
      body.gone = 1;
    } else if (at === END) {
      body.set(players[END - 1]);
      from = to = END - 1;
      go(END, true, 1);
    } else go(at + way, true);
  };
  /** Be where the page is, at once, and whole: nothing is in the air. */
  const settle = () => {
    const at = reached(window.scrollY),
      near = isPaused() ? Math.round(at) : at;
    want = at < 0 ? near : rest(at);
    prepare(clamp(Math.round(want), 0, END - 1));
    if (want < 0) {
      be(-1);
      body.gone = want + 1;
    } else if (want > END - 1 && want < END) {
      be(END - 1);
      go(END, true, want - END + 1);
    } else be(want);
    whole();
    hand();
    lean.reset();
    pointer = null;
    dirty = true;
  };

  /** Where it should be now. The page still, it goes on to the nearest place it can stay, and never against the page's way. */
  const aimed = (scroll: number, v: number): number => {
    const at = reached(scroll);
    if (at < 0) return at;
    if (idle >= STILL) return rest(at);
    const shown = jump || from === null || to === null || from === to ? null : from + (to - from) * body.gone;
    if (shown === null || Math.abs(shown - at) > 1)
      return from !== null && from === to && Math.abs(from - at) < 1 && (at - from) * v < 0 ? from : at;
    return v > 0 ? Math.max(at, shown) : v < 0 ? Math.min(at, shown) : at;
  };

  /** The change, a moment later. */
  const move = (dt: number, scroll: number, v: number) => {
    want = aimed(scroll, v);
    if (from !== null && from === to) {
      const off = want - from;
      if (!off) return;
      if (Math.abs(off) <= 1) step(from, Math.sign(off));
      else go(ahead(scroll, v), false);
    } else if (
      jump
        ? Math.round(want) !== to && Math.abs(v) < 3 && !(to === END && want > END - 1)
        : from !== null && to !== null && passed(from, to)
    )
      go(ahead(scroll, v), false);

    const goal =
      from === null || to === null
        ? 1
        : jump && to !== END
          ? 1
          : clamp(from < to || to === END ? want - (to === END ? END - 1 : from) : from - want, 0, 1);
    const was = body.gone,
      fast = (to === END ? FASTEST_OUT : FASTEST) * dt;
    const by = clamp((goal - was) * (1 - Math.exp(-dt / (idle >= STILL ? ITSELF : NEARLY))), -fast, fast);
    body.gone = Math.abs(goal - was) < 0.002 ? goal : was + by;
    dirty = true;
    if (to === END && from !== END - 1 && body.gone >= rows[0][1]) {
      // it came from somewhere else; on the way back up it is the last project
      body.set(players[END - 1]);
      from = to = END - 1;
      go(END, true, body.gone);
    }
    if (body.gone === 1 && to !== null && goal === 1) be(to);
    else if (!body.gone && !goal && from !== null && was) be(from);
  };
  /** The page is well beyond where this change goes, or back beyond where it comes from. */
  const passed = (a: number, b: number) =>
    (body.gone < 0.8 && (want - b) * Math.sign(b - a) > 0.5) ||
    (body.gone > 0.2 && (want - a) * Math.sign(b - a) < -0.5);
  /** Where the page will have come to when it has run out. */
  const ahead = (scroll: number, v: number) => Math.round(clamp(reached(Math.max(0, scroll + v * 9)), -1, END));

  /* ─── The one loop ─── */
  const tick = (v: number) => {
    const now = performance.now() / 1000;
    const dt = clamp(now - last, 0, 0.1);
    last = now;
    if (!ready || !seen || document.hidden || !W) return;
    const paused = isPaused();

    const scroll = window.scrollY;
    idle = Math.abs(v) < 0.3 ? idle + dt : 0;
    if (from === null && to === null) settle();
    else if (paused) {
      const at = reached(scroll),
        near = at < 0 ? Math.round(at) : rest(at);
      if (near !== want) settle();
    } else move(dt, scroll, v);
    whole();
    hand();

    const held = body.player !== null,
      near = clamp(Math.round(want), 0, END - 1);
    // the nearest first, or one could be wanted before it is ready
    let next = -1;
    for (let i = 0; i < END; i++) if (!stills[i] && (next < 0 || Math.abs(i - near) < Math.abs(next - near))) next = i;
    if (next >= 0) prepare(next, v || !held ? 2 : 5);
    else if (!v && held)
      body.ready(
        [near - 1, near, near + 1].flatMap((i) => players[i] ?? []),
        Math.round(place.cw * dpr),
      );

    if (pull) dirty = true;
    // one thing at a time: while the picture is changing, nothing trails
    const drag = paused || !held ? 0 : clamp(v / 28, -1, 1);
    const calm = legs.reduce(
      (c, [a, b]) => Math.min(c, scroll < a ? (a - scroll) / CALM : scroll > b ? (scroll - b) / CALM : 0),
      1,
    );
    pull += (drag - pull) * FOLLOW;
    if (paused || (drag === 0 && Math.abs(pull) < 0.03)) pull = 0;
    copies.forEach((c, i) => {
      const to = drag * TRAILS[i] * place.cw * ROWS * 2;
      copies[i] = paused || (drag === 0 && Math.abs(c) < 0.5) ? 0 : c + (to - c) * LERPS[i];
      if (c) dirty = true;
    });
    if (paused) lean.reset();
    else lean.step(dt, held ? pointer : null);
    if (lean.moving) dirty = true;
    // on a phone the words pass under the picture's place as long as there is one
    root.toggleAttribute(
      "data-held",
      from !== -1 && to !== -1 && !(to === END && (from === END || body.gone >= rows[0][1])),
    );
    label(to === null || want < 0 || want > END - 0.5 ? null : players[near]);

    if (!paused) {
      owed += dt;
      if (owed >= FRAME - 0.004) {
        // in the air both scenes hold still
        if (body.player) {
          body.player.advance(owed);
          dirty = true;
        }
        owed = 0;
      }
    }
    if (!dirty) return;
    dirty = false;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // the lower a row, the further it trails: at most half a cell
    const most = place.cw;
    body.draw(ctx, now, place, {
      dpr,
      scroll,
      copies: copies.map((c) => c * calm),
      lean,
      lag: pull && calm ? (row) => most * pull * calm * (row / (ROWS - 1)) : null,
    });
  };

  /** The live picture's place, for the pointer and the keyboard. */
  let labelled: Player | null | undefined;
  const label = (player: Player | null) => {
    if (player === labelled) return;
    labelled = player;
    lean.reset();
    pointer = null;
    art.hidden = !player;
    art.setAttribute("aria-label", player?.scene.alt ?? "");
  };

  /* ─── Pointer, press ─── */
  const off = new AbortController();
  const { signal } = off;
  const cellAt = (e: MouseEvent) => {
    const r = art.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * COLS - 0.5, y: ((e.clientY - r.top) / r.height) * ROWS - 0.5 };
  };
  const aim = (e: PointerEvent) => {
    if (!body.player) return;
    const at = cellAt(e);
    body.player.input.pointer = at;
    pointer = narrow || e.pointerType === "touch" ? null : at;
  };
  const leave = () => {
    pointer = null;
    players.forEach((p) => {
      p.input.pointer = null;
    });
  };
  const press = (x: number, y: number) => {
    const p = body.player;
    if (!p) return;
    p.press(x, y);
    if (isPaused()) p.skip(1.2);
    dirty = true;
  };
  art.addEventListener("pointermove", aim, { signal });
  art.addEventListener("pointerdown", aim, { signal });
  art.addEventListener("pointerleave", leave, { signal });
  art.addEventListener("pointercancel", leave, { signal });
  art.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerType === "touch") leave();
    },
    { signal },
  );
  art.addEventListener(
    "click",
    (e) => {
      const c = cellAt(e);
      press(c.x, c.y);
    },
    { signal },
  );
  art.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (!e.repeat) press(COLS / 2, ROWS / 2);
    },
    { signal },
  );

  const offPause = onPause((paused) => {
    // stopping half way would leave a cloud: finish the change
    if (paused && ready) settle();
    dirty = true;
  });
  const io = new IntersectionObserver((list) => {
    seen = list[list.length - 1].isIntersecting;
  });
  const ro = new ResizeObserver(measure);
  let offTick = () => {};
  document.fonts
    .load(`500 16px ${MONO_FAMILY}`)
    .catch(() => [])
    .then(() => {
      if (gone) return;
      measure();
      ready = true;
      ro.observe(root);
      ro.observe(canvas);
      io.observe(canvas);
      offTick = onVelocity(tick);
    });

  return () => {
    gone = true;
    offTick();
    offPause();
    off.abort();
    io.disconnect();
    ro.disconnect();
    root.removeAttribute("data-held");
    heading.removeAttribute("data-apart");
    heading.style.removeProperty("--outline");
    tiles.forEach((el) => el.removeAttribute("data-out"));
  };
}
