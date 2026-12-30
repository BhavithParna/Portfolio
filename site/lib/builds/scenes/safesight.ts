/* A forklift waiting in its lane, and a worker. When the worker steps into the lane
   the detection box closes round them. */
import type { Grid, Scene, Tone } from "../ascii";

const LOOP = 15;
const LANE0 = 8,
  LANE1 = 19; // rows of the lane's edges
const MIN_X = 37,
  MAX_X = 45,
  MIN_Y = 7,
  MAX_Y = 17;
const SAFE = { x: 45, y: MIN_Y },
  IN = { x: 41, y: 16 };
const HOLD = 5; // seconds a press lasts

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (v: number) => {
  const k = clamp(v, 0, 1);
  return k * k * (3 - 2 * k);
};

/** The worker's own round: on the walkway, into the lane, and back. 0 = safe, 1 = in the lane. */
const round = (u: number) => smooth((u - 2) / 3.5) * (1 - smooth((u - 9) / 3.5));

const TRUCK_X = 5,
  TRUCK_Y = 11;
const TRUCK = [
  "   ▄▄▄▄▄▄▄▄▄▄▄   ┃┃",
  "    █       ▐    ┃┃",
  "    █ ▄▄    ▐    ┃┃",
  "    █ ██▄▄  ▐    ┃┃",
  "▗▄▄▄█▄██████▟▄▄▄▖┃┃",
  "▐███████████████▌┃┃",
  "▐█     ███     █▌┃┃",
  "                 ┗┻━━━━━",
];
const WHEELS = [3, 11];

// The worker in half cells: # ink, v the vest. Two sets of legs.
const BODY = ["..###..", ".#####.", "..###..", ".......", ".#vvv#.", "##vvv##", "#.vvv.#", "#.vvv.#", "..###.."];
const STAND = ["..#.#..", "..#.#..", ".##.##."];
const STRIDE = [".##.#..", ".#..##.", "##...##"];

function worker(g: Grid, x: number, feet: number, stride: boolean): void {
  const rows = [...BODY, ...(stride ? STRIDE : STAND)];
  const l = Math.round(x) - 3,
    top = Math.round((feet + 1) * 2) - rows.length;
  // Clear air around the figure, so the lane's edge never touches it.
  for (let y = Math.floor(top / 2); y <= Math.floor((top + rows.length - 1) / 2); y++)
    for (let c = -1; c <= 7; c++) {
      const a = rows[y * 2 - top]?.[c] ?? ".",
        b = rows[y * 2 + 1 - top]?.[c] ?? ".";
      const ch = a !== "." && b !== "." ? "█" : a !== "." ? "▀" : b !== "." ? "▄" : " ";
      g.put(l + c, y, ch, a === "v" || b === "v" ? "accent" : "ink");
    }
}

/** Detection box; k = 0..1 closes the corners in, then draws the sides. */
function box(g: Grid, x: number, feet: number, k: number): void {
  const pad = Math.round((1 - k) * 2),
    tone: Tone = "alert";
  const l = Math.round(x) - 5 - pad,
    r = Math.round(x) + 5 + pad,
    b = Math.round(feet) + 1,
    t = b - 8;
  const whole = k >= 1;
  for (let c = l + 1; c < r; c++)
    if (whole || c < l + 3 || c > r - 3) {
      g.put(c, t, "─", tone);
      g.put(c, b, "─", tone);
    }
  for (let y = t + 1; y < b; y++)
    if (whole || y === t + 1 || y === b - 1) {
      g.put(l, y, "│", tone);
      g.put(r, y, "│", tone);
    }
  g.put(l, t, "┌", tone);
  g.put(r, t, "┐", tone);
  g.put(l, b, "└", tone);
  g.put(r, b, "┘", tone);
}

export const scene: Scene = {
  alt: "A forklift waits in its marked lane; a worker steps into the lane and a red detection box closes round them.",
  still: 7.5,
  create() {
    let started = false;
    let x = SAFE.x,
      y = SAFE.y,
      walked = 0,
      seen = 0;
    let goal = SAFE,
      until = -1;

    return {
      draw(g, t, dt, input) {
        const k = round(t % LOOP),
          p = input.pointer;
        let to = { x: SAFE.x + (IN.x - SAFE.x) * k, y: SAFE.y + (IN.y - SAFE.y) * k };
        if (p) to = { x: clamp(p.x, MIN_X, MAX_X), y: clamp(p.y + 2, MIN_Y, MAX_Y) };
        else if (t < until) to = goal;

        if (!started) {
          started = true;
          x = to.x;
          y = to.y;
          seen = y > LANE0 + 1 ? 1 : 0;
        }
        const e = 1 - Math.exp(-dt * 2.5),
          mx = (to.x - x) * e,
          my = (to.y - y) * e;
        x += mx;
        y += my;
        const went = Math.hypot(mx, my * 2);
        walked += went;
        const moving = went > dt * 0.8;
        seen = clamp(seen + (y > LANE0 + 1 ? dt : -dt) / 0.5, 0, 1);

        for (let c = 4; c < 52; c++)
          if (c % 6 < 4) {
            g.put(c, LANE0, "─", "dim");
            g.put(c, LANE1, "─", "dim");
          }
        TRUCK.forEach((row, r) => g.text(TRUCK_X, TRUCK_Y + r, row));
        for (const c of WHEELS) {
          g.text(TRUCK_X + c, TRUCK_Y + 6, "▟█▙", "dim");
          g.text(TRUCK_X + c, TRUCK_Y + 7, "▜█▛", "dim");
        }
        worker(g, x, y, moving && Math.floor(walked / 2.5) % 2 === 1);
        if (seen > 0 && y > LANE0) box(g, x, y, seen);
      },
      /** The worker walks to the press; from the keyboard (dead centre) in or out of the lane. */
      press(px, py, t) {
        goal =
          Math.abs(px - 27.5) <= 1 && Math.abs(py - 10.5) <= 1
            ? y > LANE0 + 1
              ? SAFE
              : IN
            : { x: clamp(px, MIN_X, MAX_X), y: clamp(py + 2, MIN_Y, MAX_Y) };
        until = t + HOLD;
      },
    };
  },
};
