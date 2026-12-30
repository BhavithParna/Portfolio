// Walking collision (lib/room/engine/collision.ts): the player circle stays out of every box and inside the room.
//   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { FALLBACK_COLLISION as MAP, PLAYER_RADIUS as R, resolve, standable } from "../lib/room/engine/collision.ts";
import { rng, clearance } from "./helpers.mjs";

const EPS = 1e-9;

test("resolve leaves a free point alone and pushes overlapping points to the surface", () => {
  const free = { x: 3.0, z: -3.0 };
  assert.equal(resolve(MAP, free), false);
  assert.deepEqual(free, { x: 3.0, z: -3.0 });
  const rand = rng(7);
  for (let i = 0; i < 20000; i++) {
    const p = { x: -1 + rand() * 6, z: -5 + rand() * 6 }; // also well outside the room
    resolve(MAP, p);
    assert.ok(clearance(MAP, p) >= -EPS, `inside an obstacle or outside the room at ${p.x},${p.z}`);
    assert.equal(standable(MAP, p.x, p.z), true, "a resolved point is stable");
  }
});

test("a point at the dead centre of a box is pushed out through a face", () => {
  for (const b of MAP.boxes) {
    const p = { x: (b.x[0] + b.x[1]) / 2, z: (b.z[0] + b.z[1]) / 2 };
    resolve(MAP, p);
    assert.ok(clearance(MAP, p) >= -EPS, b.id);
  }
});

test("the room walls hold the circle at its radius", () => {
  for (const [x, z] of [
    [-9, -1],
    [9, -1],
    [1, 9],
    [1, -9],
  ]) {
    const p = { x, z };
    resolve(MAP, p);
    assert.ok(p.x >= MAP.room.x[0] + R - EPS && p.x <= MAP.room.x[1] - R + EPS);
    assert.ok(p.z >= MAP.room.z[0] + R - EPS && p.z <= MAP.room.z[1] - R + EPS);
  }
});
