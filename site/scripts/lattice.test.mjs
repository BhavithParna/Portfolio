// The lattice (lib/room/engine/lattice.ts): nothing it places can ever reach into the room or the
// window's way out, whatever its slide; it is built on the room's grid; the layout is the same for a
// seed; the room's shaft is open to the top; the URL flag.
//   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SHELL,
  LATTICE,
  buildLattice,
  keepOut,
  latticeConfigFromUrl,
  sweptBox,
} from "../lib/room/engine/lattice.ts";

// overlap by more than 0.1 mm (instances are float32: boxes that touch a face may round across it)
const EPS = 1e-4;
const hits = (a, b) => [0, 1, 2].every((i) => a.min[i] < b.max[i] - EPS && a.max[i] > b.min[i] + EPS);

test("no slab can slide into the room or the way out of the window", () => {
  for (const seed of [1, 7, 42]) {
    const d = buildLattice(DEFAULT_SHELL, { ...LATTICE, seed });
    assert.ok(d.slabs.count > 2500, `placed ${d.slabs.count}`);
    const no = keepOut(DEFAULT_SHELL);
    for (let i = 0; i < d.slabs.count; i++) {
      // the vertex shader's slide is amp * sin() along the stripe axis
      const box = sweptBox(d.slabs.center, d.slabs.size, d.slabs.axes, i);
      assert.ok(!no.some((f) => hits(box, f)), `slab ${i} (seed ${seed}) reaches a keep-out box`);
    }
    for (let i = 0; i < d.glow.count; i++) {
      const box = sweptBox(d.glow.center, d.glow.size, [d.glow.axes[i * 4 + 1], 0, d.glow.axes[i * 4 + 2], 0], 0);
      for (let k = 0; k < 3; k++) {
        box.min[k] =
          d.glow.center[i * 3 + k] -
          d.glow.size[i * 3 + k] / 2 -
          (k === d.glow.axes[i * 4 + 1] ? Math.abs(d.glow.axes[i * 4 + 2]) : 0);
        box.max[k] =
          d.glow.center[i * 3 + k] +
          d.glow.size[i * 3 + k] / 2 +
          (k === d.glow.axes[i * 4 + 1] ? Math.abs(d.glow.axes[i * 4 + 2]) : 0);
      }
      assert.ok(!no.some((f) => hits(box, f)), `glow ${i} (seed ${seed}) reaches a keep-out box`);
    }
  }
});

test("the bay is the room plus its margin, and slabs stand on its grid", () => {
  const d = buildLattice(DEFAULT_SHELL, LATTICE);
  const m = LATTICE.cell.margin;
  assert.deepEqual(
    d.pitch.map((v) => +v.toFixed(6)),
    [3.9 + 2 * m, LATTICE.cell.height, 3.6 + 2 * m].map((v) => +v.toFixed(6)),
  );
  // a slab's static box reaches at most a protrusion / rib depth / run-on (< 0.45 of the bay plus
  // the run-on) away from a grid plane on each axis: nothing floats off the grid
  const near = (v, a) => {
    const t = (v - d.origin[a]) / d.pitch[a];
    return Math.abs(t - Math.round(t)) * d.pitch[a];
  };
  let off = 0;
  for (let i = 0; i < d.slabs.count; i++) {
    for (let a = 0; a < 3; a++) {
      const c = d.slabs.center[i * 3 + a];
      const h = d.slabs.size[i * 3 + a] / 2;
      if (Math.min(near(c - h, a), near(c + h, a)) > 0.45 * d.pitch[a] + 0.3) off++;
    }
  }
  assert.equal(off, 0);
});

test("the bay over the room is open (shelves step into its shaft only higher up)", () => {
  const d = buildLattice(DEFAULT_SHELL, LATTICE);
  const s = DEFAULT_SHELL;
  const column = {
    min: [s.x0 + 0.05, s.top + 0.05, s.z0 + 0.05],
    max: [s.x1 - 0.05, s.top + d.pitch[1] - 0.05, s.z1 - 0.05],
  };
  for (let i = 0; i < d.slabs.count; i++) {
    const box = sweptBox(d.slabs.center, d.slabs.size, d.slabs.axes, i);
    assert.ok(!hits(box, column), `slab ${i} stands over the room`);
  }
});

test("the layout is fixed by its seed", () => {
  const a = buildLattice(DEFAULT_SHELL, LATTICE);
  const b = buildLattice(DEFAULT_SHELL, LATTICE);
  const c = buildLattice(DEFAULT_SHELL, { ...LATTICE, seed: 8 });
  assert.deepEqual(a.slabs.center, b.slabs.center);
  assert.notDeepEqual(a.slabs.center, c.slabs.center);
});

test("?lattice= flag", () => {
  assert.equal(latticeConfigFromUrl("").enabled, LATTICE.enabled);
  const off = latticeConfigFromUrl("?lattice=0");
  assert.equal(off.enabled, false);
  assert.equal(off.ceilingOpen, false);
  assert.equal(latticeConfigFromUrl("?lattice=12").seed, 12);
  // a copy: changing it leaves the defaults alone
  const c = latticeConfigFromUrl("");
  c.cell.margin = 9;
  assert.notEqual(LATTICE.cell.margin, 9);
});
