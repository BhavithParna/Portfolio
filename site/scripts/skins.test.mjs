// Room skins: tape -> skin mapping, selectors and the wave's maths (lib/room/skins).   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { skinForTape, TAPE_SKINS, hasSkin } from "../lib/room/skins/index.ts";
import { selectorMatches, patternMatches } from "../lib/room/skins/select.ts";
import {
  DEFAULT_SHAPE,
  waveDistance,
  maxDistance,
  frontRange,
  frontAt,
  coverageAt,
  easeWave,
  maskAt,
  passedBy,
  revealAt,
} from "../lib/room/skins/wave.ts";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test("a tape names its skin without regard to case or spaces", () => {
  assert.equal(skinForTape("Drake"), "drake");
  assert.equal(skinForTape("  YEARNING "), "yearning");
  assert.equal(skinForTape("Cigarettes After Sex"), null);
  assert.equal(skinForTape(""), null);
  assert.equal(skinForTape(null), null);
  assert.equal(skinForTape("drake", { drake: "gold" }), "gold");
  assert.equal(TAPE_SKINS["cigarettes after sex"], undefined);
});

test("the test skins are registered outside production", () => {
  assert.equal(hasSkin("test"), true);
  assert.equal(hasSkin("test-b"), true);
  assert.equal(hasSkin("nope"), false);
});

test("selectors: exact, glob, regexp, AND of fields, not", () => {
  const walls = { name: "walls_tex", meshNames: new Set(["walls"]), props: new Set(), atlases: new Set(["shell"]) };
  const tvSatin = {
    name: "pt_satin",
    meshNames: new Set(["tv_body"]),
    props: new Set(["tv"]),
    atlases: new Set(["props"]),
  };
  assert.ok(patternMatches("pt_*", "pt_satin"));
  assert.ok(!patternMatches("pt_*", "xpt_satin"));
  assert.ok(patternMatches(/^walls/, "walls_tex"));
  assert.ok(selectorMatches({ material: "walls_tex" }, walls));
  assert.ok(selectorMatches({}, walls));
  assert.ok(selectorMatches({ material: ["floor_tex", "walls_tex"] }, walls));
  assert.ok(!selectorMatches({ material: "walls_tex", atlas: "props" }, walls));
  assert.ok(selectorMatches({ material: "pt_*", prop: "tv" }, tvSatin));
  assert.ok(!selectorMatches({ material: "pt_*", not: { prop: "tv" } }, tvSatin));
  assert.ok(selectorMatches({ mesh: "tv_*" }, tvSatin));
});

test("travel distance: horizontal plus climb above the source, drop below", () => {
  const src = [0, 1, 0];
  near(waveDistance([3, 1, 4], src, 1.5, 0.5), 5);
  near(waveDistance([0, 3, 0], src, 1.5, 0.5), 3);
  near(waveDistance([0, 0, 0], src, 1.5, 0.5), 0.5);
  near(waveDistance([3, 2, 4], src, 2, 0.5), 7);
  // the furthest corner of a box
  near(maxDistance([0, 0, 0], [3, 2, 4], [0, 1, 0], 1, 1), 6);
});

test("front range: coverage 0 touches nothing, 1 covers everything including the band", () => {
  const s = { ...DEFAULT_SHAPE, bandSeconds: 1 };
  const r = frontRange(6, s);
  assert.ok(r.start <= -(s.edge + s.noiseAmp));
  assert.ok(r.end >= 6 + s.edge + s.noiseAmp + r.band);
  assert.ok(r.band > 0);
  near(r.speed, (r.end - r.start) / s.seconds);
  // outward: covered when distance < front
  near(frontAt(0, r, "out"), r.start);
  near(frontAt(1, r, "out"), r.end);
  // inward (a recede into the deck): the front comes back
  near(frontAt(0, r, "in"), r.end);
  near(frontAt(1, r, "in"), r.start);
  for (const c of [0, 0.15, 0.4, 0.7, 1]) {
    near(coverageAt(frontAt(c, r, "out"), r, "out"), c, 1e-9);
    near(coverageAt(frontAt(c, r, "in"), r, "in"), c, 1e-9);
  }
  assert.equal(frontAt(2, r, "out"), r.end);
  assert.equal(frontAt(-1, r, "out"), r.start);
});

test("mask: 1 behind the front, 0 ahead, 0.5 on it, mirrored for an inward wave", () => {
  near(maskAt(1, 3, 0.05, "out"), 1);
  near(maskAt(5, 3, 0.05, "out"), 0);
  near(maskAt(3, 3, 0.05, "out"), 0.5);
  near(maskAt(5, 3, 0.05, "in"), 1);
  near(maskAt(1, 3, 0.05, "in"), 0);
  assert.ok(maskAt(2.98, 3, 0.05, "out") > 0.5 && maskAt(2.98, 3, 0.05, "out") < 1);
  near(passedBy(2, 3, "out"), 1);
  near(passedBy(2, 3, "in"), -1);
});

test("easing is monotonic and pinned at the ends", () => {
  for (const e of ["out", "inOut", "linear"]) {
    near(easeWave(0, e), 0);
    near(easeWave(1, e), 1);
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const v = easeWave(t, e);
      assert.ok(v >= last - 1e-12, `${e} not monotonic at ${t}`);
      last = v;
    }
  }
  // 'out' spreads fast first (water with head)
  assert.ok(easeWave(0.3, "out") > 0.3);
});

test("reveal: starts when the front passes, takes its seconds at the mean speed, waits its delay", () => {
  const speed = 1;
  assert.equal(revealAt(2, 1.9, "out", speed, 0.5), 0);
  near(revealAt(2, 2.25, "out", speed, 0.5), 0.5);
  assert.equal(revealAt(2, 3, "out", speed, 0.5), 1);
  assert.equal(revealAt(2, 2.5, "out", speed, 0.5, 1), 0);
  near(revealAt(2, 3.25, "out", speed, 0.5, 1), 0.5);
  assert.equal(revealAt(2, 2.01, "out", speed, 0), 1);
  // inward: a point far out is reached first
  near(revealAt(4, 3.75, "in", speed, 0.5), 0.5);
});
