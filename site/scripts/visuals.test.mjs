// Runtime visuals (lib/room/visual, engine/ambient.ts): per-bulb phases, camera life that never
// accumulates and stays off under reduced motion, the gloss and detail tables.   npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, BufferGeometry, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { islandPhases } from '../lib/room/engine/ambient.ts';
import { CameraLife, LIFE } from '../lib/room/visual/breath.ts';
import { detailFor, glossFor } from '../lib/room/visual/surface.ts';

test('islandPhases: one phase per bulb, seams joined', () => {
  // two triangles far apart, and a third sharing positions (not indices) with the first
  const p = [0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  const ph = islandPhases(g);
  assert.equal(ph[0], ph[1]);
  assert.equal(ph[0], ph[8]);
  assert.equal(ph[3], ph[5]);
  assert.notEqual(ph[0], ph[3]);
  for (const v of ph) assert.ok(v >= 0 && v < 1);
});

function cam() {
  const c = new PerspectiveCamera(50, 16 / 9, 0.03, 60);
  c.position.set(1, 1.58, -1);
  c.lookAt(0, 1.2, -2);
  return c;
}

test('CameraLife: breathing starts after idling, stays tiny, never accumulates', () => {
  const c = cam();
  const base = c.quaternion.clone();
  const basePos = c.position.clone();
  const life = new CameraLife(c, false);
  const still = { free: true, moving: false, walking: false };
  let maxAngle = 0;
  for (let i = 0; i < 60 * 40; i++) {
    life.update(1 / 60, still); // nothing re-poses the camera: the offset must be undone each frame
    maxAngle = Math.max(maxAngle, c.quaternion.angleTo(base));
    if (i === 60 * (LIFE.idleS - 1)) assert.ok(c.quaternion.angleTo(base) < 1e-6, 'no breathing before the idle time');
  }
  assert.ok(maxAngle > 0.0005, `breathing too small: ${maxAngle}`);
  assert.ok(maxAngle < 0.005, `breathing too large: ${maxAngle}`);
  assert.ok(c.position.distanceTo(basePos) < 1e-9, 'breathing does not move the eye');
  // a frame takes over: the offset is gone at once
  life.update(1 / 60, { free: false, moving: true, walking: false });
  assert.ok(c.quaternion.angleTo(base) < 1e-6);
});

test('CameraLife: head-bob follows walking and a step event lands a footfall', () => {
  const c = cam();
  const life = new CameraLife(c, false);
  const walk = { free: true, moving: true, walking: true };
  let minDip = 0;
  const q = new Quaternion();
  const pos = new Vector3(1, 1.58, -1);
  for (let i = 0; i < 120; i++) {
    // the rig re-poses the camera every frame, walking 1.3 m/s along -z
    pos.z -= 1.3 / 60;
    c.position.copy(pos);
    c.quaternion.copy(q);
    life.update(1 / 60, walk);
    minDip = Math.min(minDip, c.position.y - 1.58);
    if (i === 60) life.step();
  }
  assert.ok(minDip < -LIFE.bob * 0.5, `bob too small: ${minDip}`);
  assert.ok(minDip >= -LIFE.bob - 1e-9, `bob too large: ${minDip}`);
});

test('CameraLife: off under reduced motion', () => {
  const c = cam();
  const base = c.quaternion.clone();
  const life = new CameraLife(c, true);
  for (let i = 0; i < 60 * 20; i++) life.update(1 / 60, { free: true, moving: false, walking: false });
  assert.ok(c.quaternion.angleTo(base) < 1e-6);
  assert.equal(life.active, false);
});

test('gloss and detail tables', () => {
  assert.ok(glossFor('desk_tex'));
  assert.ok(glossFor('hanging_picture_frame_01_artwork.002'));
  assert.ok(glossFor('screen:monitor'));
  assert.equal(glossFor('walls_tex'), null);
  assert.equal(detailFor('walls_tex')?.ch, 0);
  assert.equal(detailFor('rug_tex')?.ch, 2);
  assert.equal(detailFor('pt_gloss'), null);
});
