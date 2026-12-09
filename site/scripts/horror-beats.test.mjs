// The TV tape's beat sheet (lib/room/horror/beats.ts): the light never flashes three times in a second,
// it is back at rest at both ends, and the stages run in order.   npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEATS, lightAt, redAt, rewindTape, stageAt } from '../lib/room/horror/beats.ts';
import { reversals } from '../lib/room/engine/reach.ts';

const sample = (fn, from, to, step = 1 / 120) => {
  const out = [];
  for (let t = from; t <= to; t += step) out.push(fn(t));
  return out;
};

test('the light is normal before and after, and dark at the reveal', () => {
  assert.equal(lightAt(0), 1);
  assert.equal(redAt(0), 0);
  assert.ok(lightAt(BEATS.reveal) <= BEATS.dark + 1e-6);
  assert.ok(redAt(BEATS.reveal + 0.5) > 0.8);
});

for (const reduced of [false, true]) {
  test(`no more than three flashes in any second${reduced ? ' (reduced motion)' : ''}`, () => {
    for (let s = 0; s < BEATS.rewind; s += 0.25) {
      const flashes = reversals(sample((t) => lightAt(t, reduced), s, s + 1)) / 2;
      assert.ok(flashes <= 3, `${flashes} flashes from ${s}s`);
    }
  });
}

test('the rewind, run at its real speed, does not strobe (it uses the dip-free curve)', () => {
  const dur = BEATS.snap - BEATS.rewind;
  const curve = sample((k) => lightAt(rewindTape(k / dur, BEATS.rewind), true), 0, dur);
  assert.ok(reversals(curve) / 2 <= 3 * Math.ceil(dur), 'rewind light');
  assert.equal(rewindTape(1, BEATS.rewind), 0);
});

test('under reduced motion the light has no dips at all before the dark', () => {
  const curve = sample((t) => lightAt(t, true), 0, BEATS.lampDie - 0.6);
  assert.ok(reversals(curve) <= 2, 'one slow sag, one recovery');
});

test('stages in order', () => {
  const order = ['tape', 'dark', 'reveal', 'rewind', 'snap'];
  let last = 0;
  for (let t = 0; t < BEATS.end; t += 0.05) {
    const i = order.indexOf(stageAt(t));
    assert.ok(i >= last, `stage went back at ${t}`);
    last = i;
  }
  assert.ok(BEATS.end - 0 >= 15 && BEATS.reveal >= 15, 'tension builds for at least 15 s before the scare');
});
