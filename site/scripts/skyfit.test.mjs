// The window fly-through's last pose (lib/room/engine/skyfit.ts): on a dome whose uv is linear in
// azimuth / elevation (as the room's sky_backdrop is), the solved camera registers the dome with the
// hero crop at every aspect, from a position near the dome's centre, with the sky's anamorphic aspect.
//   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferAttribute, BufferGeometry, Mesh } from "three";
import { fitSkyToHero } from "../lib/room/engine/skyfit.ts";

function dome() {
  const N = 60,
    pos = [],
    uv = [],
    idx = [];
  const az0 = (-50 * Math.PI) / 180,
    az1 = (-19 * Math.PI) / 180,
    el0 = (15 * Math.PI) / 180,
    el1 = (-25 * Math.PI) / 180;
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const u = i / N,
        v = j / N,
        az = az0 + (az1 - az0) * (1 - u),
        el = el0 + (el1 - el0) * v;
      pos.push(10 * Math.cos(el) * Math.sin(az) + 1.45, 10 * Math.sin(el) + 1.6, 10 * Math.cos(el) * Math.cos(az));
      uv.push(u, v);
    }
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      idx.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return new Mesh(g);
}

test("the fitted pose lands the hero crop on the screen at every aspect", () => {
  const m = dome();
  const crop = { u: [0.02, 0.98], v: [0.02, 0.98] };
  for (const [w, h] of [
    [1600, 900],
    [1440, 900],
    [1024, 768],
    [390, 844],
  ]) {
    const f = fitSkyToHero(m, { aspect: w / h, crop, photoAspect: 1.5, focusY: 0.42, minZ: 0.46, refHeight: h });
    assert.ok(f, `${w}x${h} fits`);
    assert.ok(f.maxErrorPx < 0.02 * Math.max(w, h), `${w}x${h}: worst error ${f.maxErrorPx.toFixed(1)} px`);
    assert.ok(f.position.z >= 0.46 - 1e-9, "stays outside the glass");
    assert.ok(f.fov > 5 && f.fov < 60);
  }
});
