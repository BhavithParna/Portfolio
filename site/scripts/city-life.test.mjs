// What happens outside the window (lib/room/outside/life.ts): events for the sound, beacons under
// 1 Hz, rain that comes and goes.
//   npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { Life, LIFE } from '../lib/room/outside/life.ts';

const data = JSON.parse(readFileSync(new URL('../../public/room/tex/city/city.json', import.meta.url), 'utf8'));

function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

test('an hour outside: cars, planes, rain and gusts, each with a pan and a distance', () => {
  const events = [];
  const life = new Life(data, { reducedMotion: false, random: seeded(3), emit: (e) => events.push(e) });
  for (let t = 0; t < 3600; t += 0.1) life.update(0.1);
  const kinds = new Set(events.map((e) => e.kind));
  for (const k of ['car', 'plane', 'rain', 'gust']) assert.ok(kinds.has(k), `no ${k} in an hour`);
  for (const e of events) {
    assert.ok(e.pan >= -1 && e.pan <= 1 && e.distance >= 0 && e.distance <= 1, JSON.stringify(e));
    if (e.kind !== 'gust') assert.ok(e.duration > 0, JSON.stringify(e));
  }
  const planes = events.filter((e) => e.kind === 'plane').length;
  assert.ok(planes >= 8 && planes <= 26, `${planes} planes in an hour`);
});

test('beacons blink slower than once a second', () => {
  assert.ok(1 / LIFE.beaconPeriod < 1);
  const life = new Life(data, { reducedMotion: false, random: seeded(5), emit: () => {} });
  const i = data.aviation.findIndex((a) => a.blink);
  assert.ok(i >= 0);
  let rises = 0, prev = 0;
  for (let t = 0; t < 30; t += 0.02) {
    life.update(0.02);
    const on = life.beacon[i] > LIFE.beaconLevel * 0.5 ? 1 : 0;
    if (on && !prev) rises++;
    prev = on;
  }
  assert.ok(rises >= 15 && rises <= 30, `${rises} flashes in 30 s`);
});

test('?outside=rain starts wet; reduced motion keeps cars and planes still', () => {
  const ev = [];
  const wet = new Life(data, { reducedMotion: false, mode: 'rain', random: seeded(7), emit: (e) => ev.push(e) });
  wet.update(0.1);
  assert.ok(wet.rain > 0.5 && ev.some((e) => e.kind === 'rain'));
  const calm = new Life(data, { reducedMotion: true, random: seeded(9), emit: () => {} });
  for (let t = 0; t < 600; t += 0.5) calm.update(0.5);
  assert.equal(calm.drift, 0);
  assert.ok(calm.carB.every((v) => v === 0) && calm.plane[2] === 0);
});
