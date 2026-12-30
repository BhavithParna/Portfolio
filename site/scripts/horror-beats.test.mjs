// The TV tape's beat sheet (lib/room/horror/beats.ts): the room's light never flashes, the screen
// never cuts more than three times in any second, everything is at rest at both ends, the build is
// slow, and reduced motion has no continuous movement of the figure.   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BEATS,
  CARDS,
  CUTS,
  cardAlpha,
  doorGlow,
  feetAt,
  figureLag,
  headTurn,
  occupantsAt,
  roomLight,
  screenAt,
} from "../lib/room/horror/beats.ts";
import { reversals } from "../lib/room/engine/reach.ts";

const sample = (fn, from, to, step = 1 / 120) => {
  const out = [];
  for (let t = from; t <= to; t += step) out.push(fn(t));
  return out;
};

test("the room is at rest before and after the tape", () => {
  assert.equal(roomLight(0), 1);
  assert.equal(roomLight(BEATS.end), 1);
  assert.equal(feetAt(0), 0);
  assert.equal(feetAt(BEATS.end), 0);
  assert.equal(headTurn(0), 0);
  assert.equal(headTurn(BEATS.end), 0);
  assert.equal(occupantsAt(0), 1);
  assert.equal(occupantsAt(BEATS.end), 1);
  assert.equal(screenAt(BEATS.end).kind, "off");
});

test("the room's light: one slow sag and one slow return, never a flash", () => {
  const curve = sample(roomLight, 0, BEATS.end);
  assert.ok(reversals(curve) <= 1, "down once, up once");
  for (let s = 0; s < BEATS.end; s += 0.25) {
    const flashes = reversals(sample(roomLight, s, s + 1)) / 2;
    assert.ok(flashes <= 3, `${flashes} flashes from ${s}s`);
  }
  assert.ok(Math.min(...curve) >= BEATS.roomDim - 1e-6, "never darker than the sag");
});

test("the light under the door and the shadows in it change slowly, at most once each way", () => {
  assert.ok(reversals(sample(doorGlow, 0, BEATS.end)) <= 1);
  assert.ok(reversals(sample(feetAt, 0, BEATS.end)) <= 1);
  assert.equal(doorGlow(BEATS.end), 0, "the light under the door stays out");
});

for (const reduced of [false, true]) {
  test(`the screen never changes more than three times in any second${reduced ? " (reduced motion)" : ""}`, () => {
    const cuts = [...CUTS].sort((a, b) => a - b);
    for (let s = 0; s < BEATS.end; s += 0.05) {
      const n = cuts.filter((c) => c >= s && c < s + 1).length;
      assert.ok(n <= 3, `${n} cuts from ${s}s`);
    }
    for (let i = 1; i < cuts.length; i++)
      assert.ok(cuts[i] - cuts[i - 1] > 1 / 3, `cuts at ${cuts[i - 1]} and ${cuts[i]}`);
    // every change of what the screen shows is one of the listed cuts
    let last = JSON.stringify(screenAt(0).kind === "card" ? screenAt(0).card : screenAt(0).kind);
    for (let t = 0; t < BEATS.tvOff; t += 1 / 60) {
      const st = screenAt(t);
      const now = JSON.stringify(st.kind === "card" ? st.card : st.kind);
      if (now !== last)
        assert.ok(
          cuts.some((c) => Math.abs(c - t) < 1 / 30),
          `unlisted cut at ${t.toFixed(2)}s`,
        );
      last = now;
      if (st.kind === "card" && reduced) {
        const a = sample((x) => cardAlpha(x, st.since, st.until, true), st.since, st.until);
        assert.ok(reversals(a) <= 1, "a card fades in once and out once");
      }
    }
  });
}

test("it builds slowly: nothing in the room for half a minute, the figure only after 45 s", () => {
  assert.ok(BEATS.feetOn >= 30);
  assert.ok(BEATS.figureOn >= 45);
  assert.ok(BEATS.end >= 60 && BEATS.end <= 80, "about a minute and a quarter");
  assert.ok(BEATS.card1 <= 3, "the first card is up within three seconds");
});

test("the figure follows, falls behind, then stops", () => {
  assert.equal(figureLag(BEATS.figureOn + 1), 0);
  assert.ok(figureLag(BEATS.lag[0] + 0.1) > 0);
  assert.ok(figureLag(BEATS.lag[1] + 0.1) >= figureLag(BEATS.lag[0] + 0.1));
  assert.equal(figureLag(BEATS.freeze + 0.1), Infinity);
  assert.ok(BEATS.turn[0] > BEATS.freeze, "it turns only after it has stopped following");
});

test("under reduced motion the head turn is two stills, not a movement", () => {
  const values = new Set(sample((t) => headTurn(t, true), 0, BEATS.end, 1 / 30));
  assert.deepEqual([...values].sort(), [0, 1]);
});

test("cards are short and plain", () => {
  for (const [id, lines] of Object.entries(CARDS)) {
    assert.ok(lines.length <= 3, `${id}: at most three lines`);
    for (const l of lines) assert.ok(l.length <= 20, `${id}: "${l}" fits the screen`);
  }
});
