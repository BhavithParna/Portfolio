// Unit test for the reaction-timer state machine.
//   node --experimental-strip-types scripts/room/reaction-timer.test.mjs
import assert from "node:assert/strict";
import { ReactionTimer } from "../lib/room/props/reaction-timer/machine.ts";

const seq = (...v) => {
  let i = 0;
  return () => v[i++ % v.length];
};
let n = 0;
const test = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok - ${name}`);
};

/** Run one trial: wait for the LED, react after `ms`. Returns the clock. */
function trial(rt, t, ms) {
  assert.equal(rt.phase, "waiting");
  assert.equal(rt.ledOn, false);
  t = rt.goAtForTest();
  rt.tick(t - 1);
  assert.equal(rt.phase, "waiting");
  rt.tick(t);
  assert.equal(rt.phase, "go");
  assert.equal(rt.ledOn, true);
  assert.deepEqual([...rt.lines], ["NOW!", ""]);
  rt.press(t + ms);
  assert.equal(rt.phase, "result");
  assert.equal(rt.ledOn, false);
  assert.equal(rt.lines[1], `${ms} ms`);
  return t + ms;
}
ReactionTimer.prototype.goAtForTest = function () {
  return this.goAt;
};

test("idle screen, then start", () => {
  const rt = new ReactionTimer();
  assert.deepEqual([...rt.lines], ["Reaction timer", "Press to start"]);
  rt.press(1000);
  assert.deepEqual([...rt.lines], ["Trial 1 of 5", "Wait..."]);
});

test("delay is within 1.5 to 4 s", () => {
  for (const [r, lo, hi] of [
    [0, 1500, 1500],
    [0.999999, 3999, 4000],
  ]) {
    const rt = new ReactionTimer({ rand: () => r });
    rt.press(0);
    assert.ok(rt.goAtForTest() >= lo && rt.goAtForTest() <= hi, `goAt ${rt.goAtForTest()}`);
  }
});

test("normal run: five trials, summary, then idle", () => {
  const rt = new ReactionTimer({ rand: seq(0.1, 0.5, 0.9, 0.3, 0.7) });
  rt.press(0);
  const times = [248, 231, 280, 301, 250];
  let t = 0;
  times.forEach((ms, i) => {
    assert.equal(rt.lines[0], `Trial ${i + 1} of 5`);
    t = trial(rt, t, ms);
    t += 2000;
    rt.tick(t); // result hold elapsed
  });
  assert.equal(rt.phase, "summary");
  assert.deepEqual([...rt.lines], ["Avg 262 ms", "Best 231 ms"]);
  rt.press(t + 10);
  assert.equal(rt.phase, "idle");
  assert.deepEqual([...rt.lines], ["Reaction timer", "Press to start"]);
});

test("too soon repeats the same trial", () => {
  const rt = new ReactionTimer({ rand: () => 0.5 });
  rt.press(0);
  rt.tick(100);
  rt.press(200);
  assert.equal(rt.phase, "toosoon");
  assert.equal(rt.lines[0], "Too soon!");
  assert.equal(rt.results.length, 0);
  rt.press(300); // ignored while the message is up
  assert.equal(rt.phase, "toosoon");
  rt.tick(200 + 1500);
  assert.equal(rt.phase, "waiting");
  assert.deepEqual([...rt.lines], ["Trial 1 of 5", "Wait..."]);
});

test("too soon on trial 3 keeps earlier results", () => {
  const rt = new ReactionTimer({ rand: () => 0.2 });
  rt.press(0);
  let t = 0;
  for (const ms of [200, 210]) {
    t = trial(rt, t, ms) + 2000;
    rt.tick(t);
  }
  assert.equal(rt.lines[0], "Trial 3 of 5");
  rt.press(t + 50);
  assert.equal(rt.phase, "toosoon");
  rt.tick(t + 2000);
  assert.equal(rt.lines[0], "Trial 3 of 5");
  assert.deepEqual(rt.results, [200, 210]);
});

test("a press during a result skips it, but not a double tap", () => {
  const rt = new ReactionTimer({ rand: () => 0.2 });
  rt.press(0);
  const t = trial(rt, 0, 250);
  rt.press(t + 100);
  assert.equal(rt.phase, "result");
  rt.press(t + 600);
  assert.equal(rt.phase, "waiting");
  assert.equal(rt.lines[0], "Trial 2 of 5");
});

test("blur resets to idle from every phase", () => {
  for (const setup of [
    (rt) => {},
    (rt) => rt.press(0),
    (rt) => {
      rt.press(0);
      rt.tick(rt.goAtForTest());
    },
    (rt) => {
      rt.press(0);
      trial(rt, 0, 240);
    },
    (rt) => {
      rt.press(0);
      rt.press(50);
    },
  ]) {
    const rt = new ReactionTimer({ rand: () => 0.1 });
    setup(rt);
    rt.blur();
    assert.equal(rt.phase, "idle");
    assert.equal(rt.ledOn, false);
    assert.deepEqual(rt.results, []);
    rt.press(9000);
    assert.deepEqual([...rt.lines], ["Trial 1 of 5", "Wait..."]);
  }
});

console.log(`${n} tests passed`);
