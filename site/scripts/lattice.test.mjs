// The lattice (lib/room/engine/lattice.ts): nothing it places can ever reach into the room or the
// window's way out, whatever its slide and growth; the layout is the same for a seed; the URL flag.
//   npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SHELL, LATTICE, keepOut, latticeConfigFromUrl, placeBlocks, placeThreads } from '../lib/room/engine/lattice.ts';

const hits = (a, b) => [0, 1, 2].every((i) => a.min[i] < b.max[i] && a.max[i] > b.min[i]);

test('no block can slide or grow into the room or the way out of the window', () => {
  for (const seed of [1, 7, 42]) {
    const d = placeBlocks(DEFAULT_SHELL, seed, 3000);
    assert.ok(d.count > 2500, `placed ${d.count}`);
    const no = keepOut(DEFAULT_SHELL);
    for (let i = 0; i < d.count; i++) {
      const axis = d.anim[i * 4];
      const amp = d.anim[i * 4 + 2];
      const box = { min: [0, 0, 0], max: [0, 0, 0] };
      for (let k = 0; k < 3; k++) {
        // the vertex shader's slide is amp * sin(), its growth at most the authored length
        const reach = d.size[i * 3 + k] / 2 + (k === axis ? amp : 0);
        box.min[k] = d.center[i * 3 + k] - reach;
        box.max[k] = d.center[i * 3 + k] + reach;
      }
      assert.ok(!no.some((f) => hits(box, f)), `block ${i} (seed ${seed}) reaches a keep-out box`);
    }
  }
});

test('threads stay out of the keep-out boxes too', () => {
  const t = placeThreads(DEFAULT_SHELL, 7, 900);
  const no = keepOut(DEFAULT_SHELL);
  // the wall-top threads stand on the walls by design: the first ones; the loose bundles must be clear
  for (let i = Math.floor(900 * 0.42); i < t.count; i++) {
    const axis = t.dir[i * 4];
    const len = t.dir[i * 4 + 1];
    const s = [t.start[i * 3], t.start[i * 3 + 1], t.start[i * 3 + 2]];
    const e = s.slice();
    e[axis] += len;
    const box = { min: s.map((v, k) => Math.min(v, e[k])), max: s.map((v, k) => Math.max(v, e[k])) };
    assert.ok(!no.some((f) => hits(box, f)), `thread ${i}`);
  }
});

test('the layout is fixed by its seed', () => {
  const a = placeBlocks(DEFAULT_SHELL, 7, 500);
  const b = placeBlocks(DEFAULT_SHELL, 7, 500);
  const c = placeBlocks(DEFAULT_SHELL, 8, 500);
  assert.deepEqual(a.center, b.center);
  assert.notDeepEqual(a.center, c.center);
});

test('?lattice= flag', () => {
  assert.equal(latticeConfigFromUrl('').enabled, LATTICE.enabled);
  const off = latticeConfigFromUrl('?lattice=0');
  assert.equal(off.enabled, false);
  assert.equal(off.ceilingOpen, false);
  assert.equal(latticeConfigFromUrl('?lattice=12').seed, 12);
});
