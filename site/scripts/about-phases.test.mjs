// About stage phase maths (components/sections/aboutPhases.ts).   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { PHASES, phaseAt, phaseLocal, rangeStep, openAmount, splitAmount } from "../components/sections/aboutPhases.ts";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test("phaseAt picks the phase, boundaries belong to the later one", () => {
  assert.equal(phaseAt(-1), "arrival");
  assert.equal(phaseAt(0.12), "who");
  assert.equal(phaseAt(0.1199), "arrival");
  assert.equal(phaseAt(0.64), "atOnce");
  assert.equal(phaseAt(0.8), "fact");
  assert.equal(phaseAt(0.86), "handoff");
  assert.equal(phaseAt(0.5), "range");
  assert.equal(phaseAt(1), "handoff");
  assert.equal(phaseAt(2), "handoff");
});

test("phaseLocal is 0..1 within the phase and clamped", () => {
  near(phaseLocal(0.44, "range"), 0.5);
  assert.equal(phaseLocal(0.9, "who"), 1);
  assert.equal(phaseLocal(0, "who"), 0);
});

test("rangeStep", () => {
  assert.equal(rangeStep(0.2), -1);
  assert.equal(rangeStep(0.3), -1);
  assert.equal(rangeStep(0.3199), -1);
  assert.equal(rangeStep(0.321), 0);
  assert.equal(rangeStep(0.4), 1);
  assert.equal(rangeStep(0.639), 5);
  assert.equal(rangeStep(0.9), 5);
});

test("openAmount", () => {
  near(openAmount(0.06), 0.5);
  assert.equal(openAmount(0.5), 1);
});

test("splitAmount", () => {
  assert.equal(splitAmount(0.5), 0);
  assert.equal(splitAmount(0.72), 1);
  assert.equal(splitAmount(0.8), 0);
});

test("phase index and rangeStep never decrease", () => {
  const ids = PHASES.map((x) => x.id);
  let lastPhase = 0,
    lastStep = -1;
  for (let i = 0; i <= 1000; i++) {
    const p = i / 1000;
    const k = ids.indexOf(phaseAt(p));
    const s = rangeStep(p);
    assert.ok(k >= lastPhase, `phase decreased at ${p}`);
    assert.ok(s >= lastStep, `rangeStep decreased at ${p}`);
    lastPhase = k;
    lastStep = s;
  }
});
