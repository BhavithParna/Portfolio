// Unit test for the book's fall from the shelf (timing only; books.ts applies it).
//   node --experimental-strip-types scripts/room/book-path.test.mjs
import assert from 'node:assert/strict';
import { BOOK, coverAt, fallAt, heightAt } from '../../src/room/engine/book-path.ts';

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log(`ok - ${name}`); };
const steps = Array.from({ length: 901 }, (_, i) => i / 900);

test('starts in the slot and ends at rest on the surface', () => {
  assert.deepEqual(fallAt(0), { slide: 0, drop: 0, lift: 0, turn: 0, tip: 0 });
  const end = fallAt(1);
  assert.equal(end.slide, 1); assert.equal(end.drop, 1); assert.equal(end.turn, 1);
  assert.equal(end.lift, 0); assert.equal(end.tip, 0);
  assert.deepEqual(fallAt(-1), fallAt(0));
  assert.deepEqual(fallAt(2), fallAt(1));
});

test('never goes below the surface, and never above where it started', () => {
  for (const u of steps) {
    const h = heightAt(u, 0.8);
    assert.ok(h >= -1e-9, `height ${h} at ${u}`);
    assert.ok(h <= 0.8 + 1e-9, `height ${h} at ${u}`);
  }
});

test('slides and turns one way only; it does not drop before it has tipped', () => {
  let prev = fallAt(0);
  for (const u of steps) {
    const s = fallAt(u);
    assert.ok(s.slide >= prev.slide - 1e-9 && s.turn >= prev.turn - 1e-9 && s.drop >= prev.drop - 1e-9);
    if (u <= BOOK.fallStart) assert.equal(s.drop, 0);
    prev = s;
  }
  assert.ok(fallAt(BOOK.fallStart).tip > 0.95, 'fully tipped when the fall starts');
});

test('lands once, then exactly one small bounce', () => {
  assert.equal(heightAt(BOOK.land, 0.8), 0);
  let peaks = 0;
  let rising = false;
  let top = 0;
  let last = 0;
  for (const u of steps.filter((x) => x >= BOOK.land)) {
    const h = heightAt(u, 0.8);
    if (h > last + 1e-12) rising = true;
    else if (h < last - 1e-12 && rising) { peaks += 1; rising = false; }
    top = Math.max(top, h);
    last = h;
  }
  assert.equal(peaks, 1);
  assert.ok(Math.abs(top - BOOK.bounce) < 1e-4, `bounce height ${top}`);
  assert.equal(heightAt(BOOK.bounceEnd, 0.8), 0);
});

test('the whole sequence fits the brief: about 0.9 s to land, about 0.5 s to open', () => {
  assert.ok(BOOK.fallSeconds >= 0.8 && BOOK.fallSeconds <= 1.0);
  assert.ok(BOOK.openSeconds >= 0.4 && BOOK.openSeconds <= 0.6);
  assert.ok(BOOK.closeSeconds + BOOK.returnSeconds < BOOK.fallSeconds + BOOK.openSeconds, 'the way back is quicker');
});

test('the cover opens to its angle and closes to zero, without overshoot', () => {
  assert.equal(coverAt(0), 0);
  assert.equal(coverAt(BOOK.openSeconds), BOOK.coverAngle);
  assert.equal(coverAt(9), BOOK.coverAngle);
  assert.equal(coverAt(0, true), BOOK.coverAngle);
  assert.equal(coverAt(BOOK.closeSeconds, true), 0);
  let prev = 0;
  for (let t = 0; t <= BOOK.openSeconds; t += 0.01) { const a = coverAt(t); assert.ok(a >= prev - 1e-9 && a <= BOOK.coverAngle + 1e-9); prev = a; }
});

console.log(`${n} tests passed`);
