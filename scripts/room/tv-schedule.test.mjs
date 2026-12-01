// Unit test for the TV feed's programme (which level is on, when it tears to the next).
//   node --experimental-strip-types scripts/room/tv-schedule.test.mjs
import assert from 'node:assert/strict';
import { TV_FEED, feedAt, holdSeconds, levelFor } from '../../src/room/props/tv/schedule.ts';

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log(`ok - ${name}`); };

test('starts on level 0, holding', () => {
  const f = feedAt(0);
  assert.equal(f.level, 0); assert.equal(f.phase, 'hold'); assert.equal(f.index, 0); assert.equal(f.k, 0);
  assert.deepEqual(feedAt(-5), f);
});

test('each level holds a few seconds, then a short tear to a different level', () => {
  let t = 0;
  for (let i = 0; i < 200; i++) {
    const hold = holdSeconds(i);
    assert.ok(hold >= TV_FEED.holdMin && hold <= TV_FEED.holdMax);
    const a = feedAt(t + hold * 0.5);
    assert.equal(a.phase, 'hold'); assert.equal(a.index, i); assert.equal(a.level, levelFor(i));
    const g = feedAt(t + hold + TV_FEED.glitch * 0.5);
    assert.equal(g.phase, 'glitch'); assert.equal(g.level, levelFor(i)); assert.equal(g.next, levelFor(i + 1));
    assert.notEqual(g.next, g.level, 'never cuts to the level it is on');
    assert.ok(g.next >= 0 && g.next < TV_FEED.levels);
    t += hold + TV_FEED.glitch;
    assert.equal(feedAt(t + 1e-6).index, i + 1);
  }
});

test('shows every level within a couple of minutes', () => {
  const seen = new Set();
  for (let t = 0; t < 120; t += 0.5) seen.add(feedAt(t).level);
  assert.equal(seen.size, TV_FEED.levels);
});

test('is deterministic, and time-based (the same second shows the same thing)', () => {
  for (const t of [0.3, 7.7, 31.2, 250.01]) assert.deepEqual(feedAt(t), feedAt(t));
  assert.notDeepEqual([1, 2, 3, 4, 5, 6].map((i) => levelFor(i, 1)), [1, 2, 3, 4, 5, 6].map((i) => levelFor(i, 2)));
});

test('nothing changes faster than three times a second', () => {
  // cuts: at most one per holdMin + glitch
  assert.ok(1 / (TV_FEED.holdMin + TV_FEED.glitch) < 3);
  // tear patterns within a glitch: steps of glitchStep, counted as changes per second
  const patterns = Math.ceil(TV_FEED.glitch / TV_FEED.glitchStep);
  assert.ok(patterns <= 3, `${patterns} patterns in one tear`);
  // a flash is a pair of opposing changes: the tear's pattern changes (start, steps, end) over its length
  const changes = patterns + 1;
  assert.ok(changes / 2 / (TV_FEED.glitch + 2 * TV_FEED.glitchStep) < 3);
  let last = -1; let lastStep = -1; let stepChanges = 0;
  for (let t = 0; t < 60; t += 0.01) {
    const f = feedAt(t);
    if (f.phase === 'glitch') { if (f.index !== last) { last = f.index; lastStep = -1; } if (f.step !== lastStep) { lastStep = f.step; stepChanges += 1; assert.ok(f.step >= 0 && f.step < patterns); } }
  }
  assert.ok(stepChanges > 0);
});

console.log(`${n} tests passed`);
