import { COLS, ROWS, type Cell } from "@/lib/builds/ascii";

/* Where a picture starts to come together from: the thing in it that everything
   else answers to. Scenes colour that thing, so it is found in the picture as it
   is at that moment, wherever it has moved to. */

/** Where the brightest thing is not the one that matters: a character to look
    for if it moves, or the cell it stays at. */
const NAMED: Record<string, string | [number, number]> = {
  "intraoperative-capnography": [27, 3], // the sensor
  "bci-drone-controller": "◉", // the drone, not a rotor
  "iith-teer-device": [17, 6], // the insert
  "visual-reaction-timer": [45, 7], // the light
  "gamified-rehab-cerebral-palsy": [12, 14], // the palm
  "smart-helmet": [27, 8], // the visor
};

const WORD = /[A-Za-z0-9]/;
const REACH = 5; // cells across; half as many down

export function frontOf(slug: string, cells: readonly Cell[]): [number, number] {
  const named = NAMED[slug];
  if (typeof named === "object") return named;
  const found = named ? cells.findIndex((c) => c.ch === named) : -1;
  if (found >= 0) return [found % COLS, Math.floor(found / COLS)];
  const weigh = (coloured: boolean) =>
    cells.map(({ ch, tone }) =>
      ch === " " || WORD.test(ch) || (coloured && tone !== "accent" && tone !== "alert") ? 0 : 1,
    );
  let ink = weigh(true);
  if (!ink.includes(1)) ink = weigh(false);
  let best = 0,
    at: [number, number] = [COLS / 2, ROWS / 2];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (!ink[y * COLS + x]) continue;
      let n = 0,
        sx = 0,
        sy = 0;
      for (let j = Math.max(0, y - 2); j <= Math.min(ROWS - 1, y + 2); j++) {
        for (let i = Math.max(0, x - REACH); i <= Math.min(COLS - 1, x + REACH); i++) {
          if (ink[j * COLS + i]) {
            n++;
            sx += i;
            sy += j;
          }
        }
      }
      if (n > best) {
        best = n;
        at = [sx / n, sy / n];
      }
    }
  }
  return at;
}
