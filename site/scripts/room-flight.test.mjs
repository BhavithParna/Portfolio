// Unit tests for the pure logic of the life pass: camera easing/duration/path planning
// (flight.ts), Tab order (focus-order.ts) and idle curves (props/_shared/motion.ts).
//   node --test scripts/room/flight.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FLIGHT_MAX_S,
  FLIGHT_MIN_S,
  Occupancy,
  bezier,
  blockedSamples,
  carry,
  directionFrom,
  easeFlight,
  flightDuration,
  planPath,
  shortestAngle,
  yawPitch,
} from "../lib/room/engine/flight.ts";
import { focusOrder } from "../lib/room/engine/focus-order.ts";
import { breath, flashRate, makeActivity } from "../lib/room/props/_shared/motion.ts";

test("easing runs 0 to 1, monotonic, with no jump in speed", () => {
  assert.equal(easeFlight(0), 0);
  assert.equal(easeFlight(1), 1);
  let prev = 0;
  let prevV = 0;
  const h = 1 / 2000;
  for (let i = 1; i <= 2000; i++) {
    const v = easeFlight(i * h);
    assert.ok(v >= prev, "monotonic");
    const speed = (v - prev) / h;
    assert.ok(Math.abs(speed - prevV) < 0.02, `speed continuous at ${i * h}`);
    prev = v;
    prevV = speed;
  }
  assert.ok(prevV < 0.01, "arrives at rest");
  assert.ok(easeFlight(0.5) > 0.5, "longer settle than start");
});

test("duration scales with distance inside 0.7 to 1.4 s", () => {
  assert.equal(flightDuration(0), 0);
  assert.equal(flightDuration(0.2), FLIGHT_MIN_S);
  assert.equal(flightDuration(6), FLIGHT_MAX_S);
  const a = flightDuration(1);
  const b = flightDuration(2);
  assert.ok(a > FLIGHT_MIN_S && b > a && b <= FLIGHT_MAX_S);
  assert.ok(flightDuration(1, 1.5) > a, "a turn adds time");
});

test("angles: shorter way round, yaw/pitch round trip", () => {
  assert.ok(Math.abs(shortestAngle(3, -3) - (2 * Math.PI - 6)) < 1e-9);
  assert.ok(Math.abs(shortestAngle(0.1, 0.4) - 0.3) < 1e-9);
  const d = directionFrom(0.7, -0.3);
  const yp = yawPitch(d[0], d[1], d[2]);
  assert.ok(Math.abs(yp.yaw - 0.7) < 1e-9 && Math.abs(yp.pitch + 0.3) < 1e-9);
  assert.deepEqual(
    directionFrom(0, 0).map((v) => Math.round(v) + 0),
    [0, 0, -1],
  );
});

test("carry starts with the old velocity and ends at rest", () => {
  const tau = 0.5;
  assert.equal(carry(2, 0, tau), 0);
  assert.ok(Math.abs(carry(2, 1e-4, tau) / 1e-4 - 2) < 0.01, "slope v0 at the hand-over");
  assert.equal(carry(2, tau, tau), 0);
  assert.ok(Math.abs(carry(2, tau - 1e-4, tau)) < 1e-6);
  assert.ok(Math.max(...Array.from({ length: 50 }, (_, i) => carry(2, (i / 50) * tau, tau))) < 0.16);
});

function walledRoom() {
  // a wall across x = 2, from the floor to y = 1.2, in a 4 x 3 x 4 room
  const g = new Occupancy([0, 0, 0], [4, 3, 4], 0.1);
  g.markTriangle(2, 0, 0, 2, 0, 4, 2, 1.2, 0);
  g.markTriangle(2, 1.2, 0, 2, 0, 4, 2, 1.2, 4);
  return g;
}

test("occupancy marks triangles and tests clearance", () => {
  const g = walledRoom();
  assert.ok(!g.isFree(2.02, 0.5, 2));
  assert.ok(g.isFree(1, 0.5, 2));
  assert.ok(!g.isFree(1.85, 0.5, 2, 0.2), "within the clearance radius");
  assert.ok(g.isFree(2.02, 2, 2), "above the wall");
  assert.ok(g.isFree(-5, 0, 0), "outside the grid is free");
  assert.ok(!g.segmentFree(1, 0.5, 2, 3, 0.5, 2));
  assert.ok(g.segmentFree(1, 0.5, 2, 3, 0.5, 2, 1.2), "stops short of the wall");
});

test("path planning: straight when clear, over the wall when not", () => {
  const g = walledRoom();
  const free = (x, y, z, r) => g.isFree(x, y, z, r);
  const safe = [[2, 2.2, 2]];
  const clear = planPath([0.5, 2, 1], [3.5, 2, 3], safe, free);
  assert.equal(clear.candidate, 0);
  assert.equal(clear.blocked, 0);
  const a = [0.5, 0.6, 2];
  const b = [3.5, 0.6, 2];
  assert.ok(blockedSamples(a, [2, 0.6, 2], b, free) > 0, "the straight line hits the wall");
  const plan = planPath(a, b, safe, free);
  assert.equal(plan.blocked, 0);
  assert.ok(plan.candidate > 0);
  for (let i = 0; i <= 100; i++) {
    const p = bezier(a, plan.control, b, i / 100);
    assert.ok(g.isFree(p[0], p[1], p[2]), `sample ${i} is outside the wall`);
  }
  assert.equal(planPath(a, b, safe, null).candidate, 0, "no grid yet: straight");
});

test("focus order sweeps left to right, top first inside a column, off-screen last", () => {
  const items = [
    { id: "ball", zone: "room", x: 0.93, y: 0.9 },
    { id: "tv", zone: "room", x: 0.13, y: 0.7 },
    { id: "helmet", zone: "room", x: 0.17, y: 0.3 },
    { id: "mug", zone: "room", x: 0.54, y: 0.55 },
    { id: "clock", zone: "room", x: 0.538, y: 0.16 },
    { id: "bed", zone: "beyond", x: -0.1, y: 1.1 },
  ];
  const order = focusOrder(items, ["room", "beyond"], 1, 0.06).map((i) => i.id);
  assert.deepEqual(order, ["helmet", "tv", "clock", "mug", "ball", "bed"]);
  const again = focusOrder([...items].reverse(), ["room", "beyond"], 1, 0.06).map((i) => i.id);
  assert.deepEqual(again, order, "independent of input order");
});

test("idle curves stay under 3 Hz and inside their depth", () => {
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const led = makeActivity(rand);
  assert.ok(flashRate(led, 120) < 1, "activity LED");
  assert.ok(flashRate((t) => breath(t, 0.025, 9.1), 120) < 1, "lamp breath");
  assert.ok(flashRate((t) => breath(t, 0.16, 5.2), 120) < 1.5, "speaker LED");
  for (let t = 0; t < 60; t += 0.05) {
    const b = breath(t, 0.045, 7.3);
    assert.ok(b > 0.954 && b < 1.046);
  }
  const led2 = makeActivity(rand);
  for (let t = 0; t < 60; t += 0.01) {
    const v = led2(t);
    assert.ok(v >= 0.3 - 1e-9 && v <= 1);
  }
});
