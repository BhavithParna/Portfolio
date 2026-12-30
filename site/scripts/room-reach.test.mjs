// Unit test for the TV event's numbers: the arm's reach clamp and the red light's curve.
//   node --experimental-strip-types scripts/room/reach.test.mjs
import assert from "node:assert/strict";
import {
  REACH,
  clearOfLens,
  clearance,
  reachGoal,
  redLevel,
  redOut,
  reversals,
  stepReach,
} from "../lib/room/engine/reach.ts";

let n = 0;
const test = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok - ${name}`);
};

test("the hand stops the standoff short of the lens at any distance", () => {
  for (let d = REACH.standoff + REACH.minReach; d <= REACH.maxReach + REACH.standoff; d += 0.05) {
    const len = reachGoal(d);
    assert.ok(Math.abs(clearance(d, len) - REACH.standoff) < 1e-9, `clearance at ${d}`);
  }
  assert.ok(REACH.standoff > 0.03 * 5, "well outside the near plane (0.03 m)");
});

test("the arm grows as the visitor backs away, up to its longest", () => {
  let prev = 0;
  for (let d = 0; d < 12; d += 0.1) {
    const len = reachGoal(d);
    assert.ok(len >= prev - 1e-12);
    assert.ok(len <= REACH.maxReach && len >= REACH.minReach);
    prev = len;
  }
  assert.equal(reachGoal(100), REACH.maxReach);
  assert.ok(clearance(100, reachGoal(100)) > REACH.standoff);
});

test("very close to the screen the arm stays at its shortest and never reaches through the lens", () => {
  assert.equal(reachGoal(0), REACH.minReach);
  assert.equal(reachGoal(REACH.standoff), REACH.minReach);
  assert.equal(reachGoal(NaN), REACH.minReach);
  assert.equal(reachGoal(-3), REACH.minReach);
});

test("the wrist is never nearer the lens than minClear, from any side", () => {
  const lens = [1, 1.5, -2];
  for (let i = 0; i < 500; i++) {
    const w = [
      lens[0] + Math.sin(i) * (i % 7) * 0.2,
      lens[1] + Math.cos(i * 1.3) * (i % 5) * 0.2,
      lens[2] + Math.sin(i * 0.7) * (i % 3) * 0.3,
    ];
    const c = clearOfLens(w, lens);
    const d = Math.hypot(c[0] - lens[0], c[1] - lens[1], c[2] - lens[2]);
    assert.ok(d >= REACH.minClear - 1e-9, `clear ${d}`);
    const before = Math.hypot(w[0] - lens[0], w[1] - lens[1], w[2] - lens[2]);
    if (before >= REACH.minClear) assert.deepEqual(c, w);
  }
  // exactly at the lens: pushed out along the view direction
  assert.deepEqual(clearOfLens(lens, lens, 0.5, [0, 0, -1]), [1, 1.5, -2.5]);
  assert.ok(REACH.minClear > 10 * 0.03 && REACH.standoff > REACH.minClear);
});

test("stepReach moves at most speed * dt and lands exactly", () => {
  assert.equal(stepReach(0, 5, 0.1, 2), 0.2);
  assert.equal(stepReach(5, 0, 0.1, 2), 4.8);
  assert.equal(stepReach(4.95, 5, 0.1, 2), 5);
  assert.equal(stepReach(1, 5, 0, 2), 1);
  assert.equal(stepReach(1, 5, 0.1, 0), 1);
  // the same distance at any frame rate
  let a = 0;
  for (let i = 0; i < 100; i++) a = stepReach(a, 9, 0.01, REACH.growSpeed);
  let b = 0;
  for (let i = 0; i < 10; i++) b = stepReach(b, 9, 0.1, REACH.growSpeed);
  assert.ok(Math.abs(a - b) < 1e-9);
});

test("red eases in over about 0.6 s and holds near full", () => {
  assert.equal(redLevel(0), 0);
  assert.ok(redLevel(REACH.redIn) > 0.95);
  for (let t = 2; t < REACH.timeout; t += 0.05) assert.ok(redLevel(t) > 0.9 && redLevel(t) <= 1);
  for (let t = 0; t < 30; t += 0.01) assert.ok(redLevel(t) >= 0 && redLevel(t) <= 1);
});

test("the flicker stays under three flashes in any one second", () => {
  const dt = 1 / 240;
  const samples = [];
  for (let t = 0; t <= 30; t += dt) samples.push(redLevel(t));
  for (let start = 0; start + 240 < samples.length; start += 12) {
    const flashes = reversals(samples.slice(start, start + 241), 0.02) / 2;
    assert.ok(flashes < 3, `${flashes} flashes in the second from ${(start * dt).toFixed(2)} s`);
  }
  // and there is a flicker at all (two dips)
  assert.ok(reversals(samples.slice(0, 480), 0.02) >= 3);
});

test("reduced motion: a slow fade with no flicker", () => {
  const samples = [];
  for (let t = 0; t <= 10; t += 1 / 120) samples.push(redLevel(t, true));
  assert.equal(reversals(samples, 0.001), 0);
  assert.ok(redLevel(1, true) < 0.5 && redLevel(REACH.redInReduced, true) === 1);
});

test("red leaves over about 1.5 s", () => {
  assert.equal(redOut(0.9, 0), 0.9);
  assert.equal(redOut(0.9, REACH.redOut), 0);
  assert.ok(redOut(0.9, REACH.redOut / 2) > 0.3);
  const samples = [];
  for (let t = 0; t <= 2; t += 0.01) samples.push(redOut(1, t));
  assert.equal(reversals(samples, 0.001), 0);
});

console.log(`${n} tests passed`);
