// Unit test for the pure parts of room sound (gain, pan, run rule, stored choice).
//   node --experimental-strip-types scripts/room/audio.test.mjs
import assert from "node:assert/strict";
import {
  distanceGain,
  panFor,
  spatialFor,
  shouldRun,
  parseStored,
  encodeChoice,
  MASTER_LEVEL,
} from "../lib/room/engine/audio.ts";

let n = 0;
const test = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok - ${name}`);
};

test("distance gain: full inside the reference, monotonic falloff, floored", () => {
  assert.equal(distanceGain(0), 1);
  assert.equal(distanceGain(1.5), 1);
  let prev = 1;
  for (let d = 1.6; d < 40; d += 0.7) {
    const g = distanceGain(d);
    assert.ok(g <= prev + 1e-12 && g >= 0.18 && g <= 1);
    prev = g;
  }
  assert.equal(distanceGain(1000), 0.18);
});

test("pan: right of the listener is positive, left negative, ahead is centred", () => {
  const L = [0, 1.5, 0],
    R = [1, 0, 0];
  assert.ok(panFor(L, R, [3, 1.5, -2]) > 0.3);
  assert.ok(panFor(L, R, [-3, 1.5, -2]) < -0.3);
  assert.ok(Math.abs(panFor(L, R, [0, 1.5, -3])) < 1e-9);
});

test("pan: capped at the spread and eased to zero when the source is on top of the listener", () => {
  const L = [0, 0, 0],
    R = [1, 0, 0];
  assert.ok(Math.abs(panFor(L, R, [5, 0, 0])) <= 0.75 + 1e-12);
  assert.equal(panFor(L, R, [0, 0, 0]), 0);
  assert.ok(Math.abs(panFor(L, R, [0.06, 0, 0])) < 0.1);
});

test("spatialFor combines both", () => {
  const s = spatialFor([0, 0, 0], [1, 0, 0], [4, 0, 0]);
  assert.ok(s.gain < 1 && s.gain >= 0.18 && s.pan > 0);
});

test("run rule: needs entry click, the switch on, and a visible tab", () => {
  const base = { entered: true, enabled: true, hidden: false };
  assert.equal(shouldRun(base), true);
  assert.equal(shouldRun({ ...base, entered: false }), false);
  assert.equal(shouldRun({ ...base, enabled: false }), false);
  assert.equal(shouldRun({ ...base, hidden: true }), false);
});

test("stored choice round-trips; junk and missing mean no choice", () => {
  assert.equal(parseStored(encodeChoice(true)), true);
  assert.equal(parseStored(encodeChoice(false)), false);
  for (const v of [null, undefined, "", "yes", "2"]) assert.equal(parseStored(v), null);
});

test("master level is modest", () => assert.ok(MASTER_LEVEL > 0 && MASTER_LEVEL <= 0.6));
console.log(`${n} passing`);
