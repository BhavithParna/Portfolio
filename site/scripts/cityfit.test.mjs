// The window hand-off over the night city (lib/room/outside/hero.ts): with the dome's uv rewritten
// to the hero's perspective projection, the fitted fly-through pose registers the dome with the
// hero at every aspect, from outside the glass.
//   npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, BufferGeometry, Mesh, Vector3 } from 'three';
import { fitSkyToHero } from '../lib/room/engine/skyfit.ts';
import { HERO_IN_SKY, skyUv } from '../lib/room/outside/hero.ts';
import { domeCentre } from '../lib/room/outside/city.ts';

function dome() {
  // as room-src builds it: radius 10 about (1.45, 1.6, 0), cells of 10 degrees
  const pos = [], uv = [], idx = [];
  const azs = [], els = [];
  for (let a = -89; a < 89; a += 10) azs.push(a);
  azs.push(89);
  for (let e = -80; e < 88; e += 10) els.push(e);
  els.push(88);
  const c = new Vector3(1.45, 1.6, 0);
  for (const e of els) for (const a of azs) {
    const A = (a * Math.PI) / 180, E = (e * Math.PI) / 180;
    const d = new Vector3(Math.cos(E) * Math.sin(A), Math.sin(E), Math.cos(E) * Math.cos(A));
    pos.push(...d.clone().multiplyScalar(10).add(c).toArray());
    uv.push(...skyUv(d.x, d.y, d.z));
  }
  const N = azs.length;
  for (let j = 0; j < els.length - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = j * N + i;
    idx.push(a, a + 1, a + N + 1, a, a + N + 1, a + N);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return new Mesh(g);
}

test('the dome centre is found from its vertices', () => {
  const c = domeCentre([dome()]);
  assert.ok(c.distanceTo(new Vector3(1.45, 1.6, 0)) < 1e-3, c.toArray().join(','));
});

test('the fitted pose lands the city hero on the screen at every aspect', () => {
  const m = dome();
  for (const [w, h] of [[1600, 900], [1440, 900], [1024, 768], [390, 844]]) {
    const f = fitSkyToHero(m, { aspect: w / h, crop: HERO_IN_SKY, photoAspect: 1.5, focusY: 0.42, anchor: 0.05, minZ: 0.4, refHeight: h });
    assert.ok(f, `${w}x${h} fits`);
    assert.ok(f.maxErrorPx < 20 * (h / 900), `${w}x${h}: worst error ${f.maxErrorPx.toFixed(1)} px`);
    assert.ok(f.position.z >= 0.4 - 1e-9, 'stays outside the glass');
  }
});
