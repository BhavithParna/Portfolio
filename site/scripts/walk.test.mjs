// WalkRig (lib/room/engine/walk.ts) against the real footprints: no tunnelling, sliding, click-to-walk, look limits, and
// returning from a prop.   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { FALLBACK_COLLISION as MAP, resolve, standable } from "../lib/room/engine/collision.ts";
import { WALK } from "../lib/room/engine/walk.ts";
import { clearance, makeRig, rng } from "./helpers.mjs";

const EPS = 1e-6;
const at = (rig) => ({ x: rig.pose().position[0], z: rig.pose().position[2] });
const mustBeClear = (rig, what) => {
  const p = at(rig);
  assert.ok(
    clearance(MAP, p) >= -EPS,
    `${what}: circle overlaps an obstacle or wall at ${p.x.toFixed(3)}, ${p.z.toFixed(3)}`,
  );
};
const teleport = (rig, x, z, yaw) => {
  rig.startWalking(); // leaves the untouched home pose (which would re-sync from the camera)
  rig.pos.set(x, WALK.eyeHeight, z);
  rig.yaw = rig.yawGoal = yaw;
  rig.vel.x = rig.vel.z = 0;
};

test("random keyboard walks never enter an obstacle or leave the room", () => {
  const rand = rng(1234);
  const KEYS = ["KeyW", "KeyA", "KeyS", "KeyD"];
  for (let trial = 0; trial < 40; trial++) {
    const { rig, key, run, abort } = makeRig();
    teleport(rig, 0.5 + rand() * 3, -0.5 - rand() * 3, rand() * 6.28);
    if (!standable(MAP, ...[rig.pose().position[0], rig.pose().position[2]])) continue;
    for (let leg = 0; leg < 12; leg++) {
      const held = KEYS.filter(() => rand() < 0.5);
      for (const k of held) key(k, true);
      rig.yawGoal = rig.yaw = rand() * 6.28;
      run(0.3 + rand() * 1.2, () => mustBeClear(rig, `trial ${trial}`));
      for (const k of held) key(k, false);
    }
    abort();
  }
});

test("random walkTo clicks never put the circle inside an obstacle or outside the room", () => {
  const rand = rng(99);
  const { rig, run } = makeRig();
  for (let i = 0; i < 300; i++) {
    rig.walkTo(-1 + rand() * 6, -5 + rand() * 6); // includes spots inside furniture and outside the walls
    run(0.5 + rand() * 2, () => mustBeClear(rig, `click ${i}`));
  }
});

test("diagonal pushes into room corners and furniture corners keep the circle clear", () => {
  const { rig, key, run } = makeRig();
  const corners = [];
  for (const x of MAP.room.x) for (const z of MAP.room.z) corners.push({ x, z, id: "room" });
  for (const b of MAP.boxes) for (const x of b.x) for (const z of b.z) corners.push({ x, z, id: b.id });
  let pushed = 0;
  for (const c of corners) {
    // stand a metre away in each of the diagonal directions, face the corner, hold W (+ D / A to skew it)
    for (const [sx, sz] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const x0 = c.x + sx * 0.7;
      const z0 = c.z + sz * 0.7;
      if (!standable(MAP, x0, z0)) continue;
      for (const skew of [[], ["KeyD"], ["KeyA"]]) {
        teleport(rig, x0, z0, 0);
        const yaw = Math.atan2(-(c.x - x0), -(c.z - z0)); // forward = (-sin yaw, -cos yaw)
        rig.yaw = rig.yawGoal = yaw;
        for (const k of ["KeyW", ...skew]) key(k, true);
        run(2.5, () => mustBeClear(rig, `corner ${c.id} ${c.x},${c.z}`));
        for (const k of ["KeyW", ...skew]) key(k, false);
        run(0.5);
        pushed++;
      }
    }
  }
  assert.ok(pushed > 50, "enough pushes were exercised");
});

test("walking along a wall or a furniture face slides instead of sticking", () => {
  const { rig, key, run } = makeRig();
  const cases = [];
  // [start x, start z, yaw so that forward is mostly into the surface, axis that must progress, direction sign, label]
  // forward = (-sin yaw, -cos yaw)
  cases.push({ x: 1.0, z: -3.0, dirx: 0.35, dirz: -0.94, axis: "x", sign: 1, label: "north wall z=-3.6 (into -z)" });
  cases.push({ x: 1.0, z: -3.0, dirx: -0.35, dirz: -0.94, axis: "x", sign: -1, label: "north wall, leftwards" });
  cases.push({ x: 3.5, z: -3.0, dirx: 0.94, dirz: 0.35, axis: "z", sign: 1, label: "east wall x=3.9" });
  cases.push({ x: 3.6, z: -2.2, dirx: -0.3, dirz: 0.95, axis: "x", sign: -1, label: "dog bed south face" });
  for (const c of cases) {
    teleport(rig, c.x, c.z, 0);
    if (!standable(MAP, c.x, c.z)) continue;
    const yaw = Math.atan2(-c.dirx, -c.dirz);
    rig.yaw = rig.yawGoal = yaw;
    key("KeyW", true);
    run(0.8); // reach the surface
    const p0 = at(rig);
    run(1.0, () => mustBeClear(rig, c.label));
    const p1 = at(rig);
    key("KeyW", false);
    run(0.5);
    const moved = (p1[c.axis] - p0[c.axis]) * c.sign;
    assert.ok(moved > 0.3, `${c.label}: slid only ${moved.toFixed(3)} m along the surface in 1 s`);
  }
});

test("click targets inside obstacles or outside the walls resolve to a reachable, standable point", () => {
  const targets = [];
  for (const b of MAP.boxes) targets.push([b.id, (b.x[0] + b.x[1]) / 2, (b.z[0] + b.z[1]) / 2]);
  targets.push(["outside west", -3, -1.5], ["outside north", 2, -9], ["room corner", 0, 0], ["desk edge", 2.19, -0.4]);
  // flood fill of the standable floor from the landing spot, 5 cm cells, radius 3 cm short so that the knife-edge
  // corridors (desk to chair is exactly one player wide) count as open
  const step = 0.05;
  const key = (x, z) => `${Math.round(x / step)},${Math.round(z / step)}`;
  // (the landing spot itself is 7 cm inside the wall margin: the first step pushes it onto the floor)
  const home = { x: 3.55, z: -3.42 };
  resolve(MAP, home);
  const seen = new Set([key(home.x, home.z)]);
  const q = [[home.x, home.z]];
  while (q.length) {
    const [x, z] = q.pop();
    for (const [dx, dz] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
    ]) {
      const nx = x + dx;
      const nz = z + dz;
      if (!seen.has(key(nx, nz)) && standable(MAP, nx, nz, 0.22)) {
        seen.add(key(nx, nz));
        q.push([nx, nz]);
      }
    }
  }
  for (const [label, x, z] of targets) {
    const { rig, run } = makeRig();
    rig.walkTo(x, z);
    const t = rig.target;
    assert.ok(t, `${label}: no walk target`);
    assert.ok(standable(MAP, t.x, t.z), `${label}: resolved target ${t.x},${t.z} is not standable`);
    // (targets sit exactly on a footprint's inflated edge, which the 5 cm grid may straddle: look one cell around)
    const near = [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => seen.has(key(t.x + i * step, t.z + j * step))));
    assert.ok(
      near,
      `${label}: resolved target ${t.x.toFixed(2)},${t.z.toFixed(2)} is not connected to the landing spot`,
    );
    run(12);
    mustBeClear(rig, label);
    assert.equal(rig.walking, false, `${label}: still walking after 12 s`);
  }
});

test("click-to-walk reaches an open-floor target", () => {
  const { rig, run } = makeRig();
  rig.walkTo(3.0, -2.6);
  run(6);
  const p = at(rig);
  assert.ok(Math.hypot(p.x - 3.0, p.z + 2.6) < 0.05, `ended ${p.x.toFixed(3)}, ${p.z.toFixed(3)}`);
});

test("pitch is clamped while looking, in free walk and at a frame", async () => {
  const { rig, pointer, run, fly } = makeRig();
  // drag far down then far up, in several strokes (more than the clamp could take in one)
  const drag = (dy) => {
    pointer("pointerdown", 600, 360);
    for (let i = 1; i <= 20; i++) pointer("pointermove", 600, 360 + (dy * i) / 20);
    pointer("pointerup", 600, 360 + dy);
  };
  for (let i = 0; i < 6; i++) drag(900);
  run(2);
  assert.ok(rig.pose().pitch <= WALK.pitchLimit + EPS, `down: ${rig.pose().pitch}`);
  for (let i = 0; i < 12; i++) drag(-900);
  run(2);
  assert.ok(rig.pose().pitch >= -WALK.pitchLimit - EPS, `up: ${rig.pose().pitch}`);
  assert.ok(Math.abs(rig.pitch) <= WALK.pitchLimit + EPS);

  await fly(rig.flyToFrame("drone"));
  const base = rig.basePitch;
  for (let i = 0; i < 6; i++) drag(900);
  run(2);
  assert.ok(Math.abs(rig.pitch - base) <= WALK.frameLook[1] + EPS, `frame look strays ${rig.pitch - base}`);
  for (let i = 0; i < 12; i++) drag(-900);
  run(2);
  assert.ok(Math.abs(rig.pitch - base) <= WALK.frameLook[1] + EPS);
});

for (const reducedMotion of [false, true]) {
  test(`returning from a prop restores the exact standing pose (reducedMotion=${reducedMotion})`, async () => {
    const { rig, key, run, fly, camera } = makeRig({ reducedMotion });
    key("KeyW", true);
    rig.yawGoal = rig.yaw = 2.2;
    run(1.2);
    key("KeyW", false);
    rig.pitchGoal = rig.pitch = -0.31;
    run(2.5); // settle fov, height
    const before = rig.rest();
    assert.equal(before.kind, "walk");
    const pose = structuredClone(before.pose);

    await fly(rig.flyToFrame("drone"));
    assert.equal(rig.mode, "frame");
    assert.equal(rig.rest().kind, "frame");
    await fly(rig.flyToPose(before.pose));
    run(0.5);

    assert.deepEqual(rig.pose(), pose, "pose() after return");
    assert.equal(rig.mode, "walk");
    assert.ok(
      Math.abs(camera.position.x - pose.position[0]) < 1e-6 && Math.abs(camera.position.z - pose.position[2]) < 1e-6,
    );
    assert.ok(Math.abs(camera.position.y - WALK.eyeHeight) < 1e-6);
    assert.ok(clearance(MAP, at(rig)) >= -EPS);
    assert.equal(rig.busy, false, "settled");
  });
}
