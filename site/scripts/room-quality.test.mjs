// Unit test for the Auto quality governor (step down, freeze, climb back, no oscillation).
//   node --experimental-strip-types scripts/room/quality.test.mjs
import assert from "node:assert/strict";
import {
  AUTO_STEPS,
  CLIMB_WINDOWS,
  PROBATION_SECONDS,
  QualityGovernor,
  STEP_WINDOWS,
  SUSTAIN_WINDOWS,
  resetQualitySession,
} from "../lib/room/engine/quality.ts";

let n = 0;
const test = (name, fn) => {
  resetQualitySession();
  fn();
  n += 1;
  console.log(`ok - ${name}`);
};

/** A governor on a screen where every cap gives min(cap, dpr) (no area limit). */
function rig(dpr = 1) {
  const changes = [];
  const q = new QualityGovernor(
    "auto",
    (s) => changes.push(s),
    (cap) => Math.min(cap, dpr),
  );
  const clock = { t: 10 };
  /** Feed `seconds` of frames at `ms` each. */
  const run = (seconds, ms) => {
    const end = clock.t + seconds;
    while (clock.t < end) {
      clock.t += ms / 1000;
      q.sample(ms, clock.t);
    }
  };
  const cap = () => q.settings().cap;
  return { q, changes, clock, run, cap };
}

test("DPR 1: the first step drops MSAA at pixel ratio 1, then below 1 only after a sustained run", () => {
  const { q, run, cap } = rig(1);
  assert.equal(cap(), 1.5);
  assert.equal(q.settings().samples, 4);
  run(STEP_WINDOWS - 0.5, 40);
  assert.equal(cap(), 1.5, "one slow window is not enough");
  run(1.2, 40);
  assert.equal(cap(), 1, "caps 1.5 and 1.25 render the same at DPR 1: step to 1 (MSAA off)");
  assert.equal(q.settings().samples, 0);
  run(1 + SUSTAIN_WINDOWS - 0.5, 40); // 1 s step hold + all but the last window
  assert.equal(cap(), 1, "below 1 needs SUSTAIN_WINDOWS slow windows");
  run(1, 40);
  assert.equal(cap(), 0.85);
});

test("a freeze (lamp cross-fade) blocks sampling and steps, then holds briefly", () => {
  const { q, run, cap, clock } = rig(1);
  q.setFrozen(true, clock.t);
  run(30, 200); // a very slow fade: nothing happens
  assert.equal(cap(), 1.5);
  q.setFrozen(false, clock.t);
  run(0.4, 200); // thaw hold
  assert.equal(cap(), 1.5);
  run(2.5, 16.7);
  assert.equal(cap(), 1.5, "good frames after the fade change nothing at the top");
});

test("Auto climbs back after sustained good frames", () => {
  const { run, cap } = rig(2);
  run(3.5, 40);
  assert.equal(cap(), 1.25);
  run(3.5, 40);
  assert.equal(cap(), 1);
  run(1 + CLIMB_WINDOWS + 0.2, 16.7);
  assert.equal(cap(), 1.25, "one step up after ~2 s of vsync frames");
  run(1 + CLIMB_WINDOWS + 0.2, 16.7);
  assert.equal(cap(), 1.5, "and up again");
});

test("frames that are not slow but not clearly good neither drop nor climb", () => {
  const { run, cap } = rig(2);
  run(3.5, 40);
  assert.equal(cap(), 1.25);
  run(20, 19); // between goodFrameMs and slowFrameMs
  assert.equal(cap(), 1.25);
});

test("a window with dropped frames (p90 over the slow line) is not good", () => {
  const { q, clock, cap, run } = rig(2);
  run(3.5, 40);
  assert.equal(cap(), 1.25);
  // 80 % vsync frames, 20 % dropped (33 ms): median is good, p90 is not
  for (let i = 0; i < 600; i++) {
    const ms = i % 5 === 0 ? 33.4 : 16.7;
    clock.t += ms / 1000;
    q.sample(ms, clock.t);
  }
  assert.equal(cap(), 1.25);
});

test("a failed climb sets a ceiling: no oscillation", () => {
  const { q, run, cap } = rig(2);
  run(3.5, 40); // 1.5 -> 1.25
  assert.equal(cap(), 1.25);
  let steps = 0;
  let last = cap();
  // a device that is fast at 1.25 and slow at 1.5, for a long time
  for (let i = 0; i < 40; i++) {
    run(0.5, cap() >= 1.5 ? 40 : 16.7);
    if (cap() !== last) {
      steps += 1;
      last = cap();
    }
  }
  assert.equal(cap(), 1.25, "settles below the level that failed");
  assert.ok(steps <= 2, `at most one climb and one fall back, saw ${steps} changes`);
  assert.equal(q.autoStep.ceiling, AUTO_STEPS.indexOf(1.25));
});

test("a step down long after a climb does not set a ceiling", () => {
  const { q, run, cap } = rig(2);
  run(3.5, 40);
  run(1 + CLIMB_WINDOWS + 0.2, 16.7);
  assert.equal(cap(), 1.5);
  run(PROBATION_SECONDS + 1, 16.7);
  run(3.5, 40);
  assert.equal(cap(), 1.25);
  assert.equal(q.autoStep.ceiling, 0);
  run(1 + CLIMB_WINDOWS + 0.2, 16.7);
  assert.equal(cap(), 1.5);
});

test("Full and Smooth never step", () => {
  for (const tier of ["full", "smooth"]) {
    resetQualitySession();
    const changes = [];
    const q = new QualityGovernor(
      tier,
      (s) => changes.push(s),
      (cap) => cap,
    );
    let t = 0;
    for (let i = 0; i < 1000; i++) q.sample(60, (t += 0.06));
    assert.equal(changes.length, 0);
  }
});

console.log(`${n} tests passed`);
