// The room's sound (lib/room/sound, engine/audio.ts pure maths): variation, the mixing graph's wiring,
// footsteps, the city's event clock, the window filter, the catalog.   npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RoundRobin,
  jitter,
  seeded,
  windowOpenness,
  windowFilter,
  airCutoff,
  reverbSend,
} from "../lib/room/sound/variation.ts";
import { buildGraph, BUSES } from "../lib/room/sound/graph.ts";
import { Stepper, surfaceAt } from "../lib/room/sound/steps.ts";
import { CityClock, MIN_GAP, isCityEvent, nextSecond } from "../lib/room/sound/city.ts";
import { SOUNDS, FILES, LEVEL } from "../lib/room/sound/catalog.ts";
import { SampleBank } from "../lib/room/sound/bank.ts";
import {
  loopGain,
  clampRate,
  MUSIC_LEVEL,
  MUSIC_FADE_IN,
  MUSIC_BASE,
  MUSIC_FILE,
  MusicPlayer,
} from "../lib/room/sound/music.ts";
import {
  distanceGain,
  panFor,
  shouldRun,
  parseStored,
  nearGain,
  LEAVE_FADE,
  AMBIENCE_ENABLED,
} from "../lib/room/engine/audio.ts";

test("round robin never repeats a take and uses them all", () => {
  for (const n of [2, 3, 5, 8]) {
    const rr = new RoundRobin(n, seeded(n));
    const seen = new Array(n).fill(0);
    let last = -1;
    for (let i = 0; i < 4000; i++) {
      const k = rr.next();
      assert.ok(k >= 0 && k < n);
      assert.notEqual(k, last, `n=${n}: take ${k} twice in a row`);
      last = k;
      seen[k]++;
    }
    // roughly uniform
    for (const c of seen) assert.ok(c > (4000 / n) * 0.8 && c < (4000 / n) * 1.2, `n=${n}: uneven ${seen}`);
  }
  const one = new RoundRobin(1);
  assert.equal(one.next(), 0);
  assert.equal(one.next(), 0);
  // rng returning exactly 1 must not escape the range
  const edge = new RoundRobin(3, () => 0.9999999999);
  for (let i = 0; i < 10; i++) assert.ok(edge.next() < 3);
});

test("jitter stays within ±3 % speed and ±7 % level", () => {
  const r = seeded(1);
  for (let i = 0; i < 2000; i++) {
    const j = jitter(r);
    assert.ok(j.rate >= 0.97 && j.rate <= 1.03);
    assert.ok(j.gain >= 0.93 && j.gain <= 1.07);
  }
});

// a fake BaseAudioContext that records every connection
function fakeContext() {
  const edges = [];
  let id = 0;
  const param = (v) => ({ value: v, cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {} });
  const node = (kind, extra = {}) => {
    const n = {
      kind,
      id: id++,
      connect(to) {
        edges.push([n, to]);
        return to;
      },
      disconnect() {},
      ...extra,
    };
    return n;
  };
  return {
    edges,
    sampleRate: 48000,
    currentTime: 0,
    createGain: () => node("gain", { gain: param(1) }),
    createBiquadFilter: () => node("biquad", { type: "lowpass", frequency: param(350), Q: param(1), gain: param(0) }),
    createDynamicsCompressor: () =>
      node("compressor", {
        threshold: param(-24),
        knee: param(30),
        ratio: param(12),
        attack: param(0.003),
        release: param(0.25),
      }),
    createConvolver: () => node("convolver", { buffer: null, normalize: true }),
  };
}

test("graph: every bus reaches the destination through master and the compressor; ducks sit on ambience and outside", () => {
  const c = fakeContext();
  const dest = { kind: "destination" };
  const g = buildGraph(c, dest, null);
  const next = (n) => c.edges.filter(([a]) => a === n).map(([, b]) => b);
  const reaches = (from, to, seen = new Set()) => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return next(from).some((n) => reaches(n, to, seen));
  };
  const path = (from) => {
    const out = [from];
    let n = from;
    while (n !== dest) {
      const ns = next(n);
      assert.equal(ns.length, 1, `node ${n.kind} fans out on the dry path`);
      n = ns[0];
      out.push(n);
    }
    return out;
  };
  for (const b of BUSES) {
    assert.ok(reaches(g.bus[b], dest), `${b} does not reach the destination`);
    const p = path(g.bus[b]);
    assert.ok(p.includes(g.master) && p.includes(g.compressor), `${b} skips master/compressor`);
    assert.equal(p.at(-2), g.compressor, "compressor is last before the destination");
  }
  const amb = path(g.bus.ambience);
  const out = path(g.bus.outside);
  assert.ok(amb.includes(g.readDuck[0]) && amb.includes(g.tapeDuck[0]), "ambience is ducked");
  assert.ok(out.includes(g.readDuck[1]) && out.includes(g.tapeDuck[1]), "outside is ducked");
  assert.ok(out.includes(g.window.lowpass) && out.includes(g.window.shelf), "outside goes through the window filter");
  for (const b of ["props", "ui", "horror"]) {
    const p = path(g.bus[b]);
    assert.ok(
      !g.readDuck.some((d) => p.includes(d)) && !g.tapeDuck.some((d) => p.includes(d)),
      `${b} must not be ducked`,
    );
  }
  // the reverb returns into master
  assert.ok(reaches(g.reverb, g.convolver) && reaches(g.convolver, g.master));
  assert.equal(g.master.gain.value, 0, "master starts silent (ramped after resume)");
  assert.ok(g.compressor.ratio.value <= 4 && g.compressor.threshold.value <= -10, "gentle compressor");
});

test("window filter opens with proximity; air dulls distance; far sources get more room", () => {
  assert.equal(windowOpenness(10), 0);
  assert.equal(windowOpenness(0.2), 1);
  assert.ok(windowOpenness(1.5) > windowOpenness(2.5));
  const shut = windowFilter(0);
  const open = windowFilter(1);
  assert.ok(shut.cutoff >= 500 && shut.cutoff <= 800, "shut: a dark wash");
  assert.ok(open.cutoff > 4000);
  assert.equal(windowOpenness(2), 0, "opens only right at the glass");
  assert.ok(open.gain > shut.gain);
  assert.ok(airCutoff(0) > airCutoff(3) && airCutoff(3) > airCutoff(6));
  assert.ok(reverbSend(0.2) > reverbSend(1));
});

test("footsteps: one per stride, alternating feet, rug and wood, a creaky board, a closing step", () => {
  const rug = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
  const s = new Stepper({ rug, creaks: [{ x: 2.5, z: 0.5 }] });
  const dt = 1 / 60;
  const v = 1.5;
  const steps = [];
  let x = 0.2;
  for (let i = 0; i < 180; i++) {
    x += v * dt;
    const e = s.update(x, 0.5, dt, true);
    if (e) steps.push(e);
  }
  // 4.5 m walked: about 4.5 / 0.65 strides (the first a little early)
  assert.ok(steps.length >= 6 && steps.length <= 8, `${steps.length} steps`);
  for (let i = 1; i < steps.length; i++) assert.notEqual(steps[i].foot, steps[i - 1].foot);
  assert.equal(steps[0].surface, "rug");
  assert.equal(steps.at(-1).surface, "wood");
  assert.equal(steps.filter((e) => e.creak).length, 1, "the board creaks once as you cross it");
  const stop = s.update(x, 0.5, dt, false);
  if (stop) assert.ok(stop.last);
  // standing still makes no steps; a teleport is not a step
  assert.equal(s.update(x, 0.5, dt, false), null);
  s.update(0, 0, dt, true);
  assert.equal(s.update(5, 5, dt, true), null);
  assert.equal(surfaceAt(0.5, 0.5, rug), "rug");
  assert.equal(surfaceAt(2, 0.5, null), "wood");
});

test("outside: rare soft gusts only, never two within MIN_GAP, quiet while the window drives", () => {
  const c = new CityClock(seeded(3), 0);
  const times = [];
  for (let t = 0; t < 3600; t += 0.5) if (c.tick(t)) times.push(t);
  assert.ok(times.length > 5 && times.length < 30, `${times.length} events an hour`);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= MIN_GAP);
  const w = new CityClock(seeded(4), 0);
  let own = 0;
  for (let t = 0; t < 600; t += 0.5) {
    if (t % 30 === 0) w.heard(t, "gust");
    if (w.tick(t)) own++;
  }
  assert.equal(own, 0, "no own events while the window sends its own");
  const k = new CityClock(seeded(5), 0);
  for (const kind of ["car", "siren", "train", "plane", "dog", "horn"])
    assert.equal(k.heard(50, kind), false, `${kind} is never played`);
  assert.equal(k.heard(100, "gust"), true);
  assert.equal(k.heard(150, "gust"), false, "gusts at least two minutes apart");
  assert.equal(k.heard(221, "gust"), true);
  assert.ok(isCityEvent({ kind: "car", pan: 0, distance: 0.5 }));
  assert.ok(!isCityEvent({ phase: "start", seconds: 1 }));
  assert.deepEqual(nextSecond(12_250), { at: 750, second: 13 });
});

test("catalog: every sound has takes in a known file; loops have regions; levels are sane", () => {
  const files = new Set(FILES.map((f) => f.file));
  for (const [name, d] of Object.entries(SOUNDS)) {
    assert.ok(files.has(d.file), `${name}: ${d.file} not in FILES`);
    assert.ok(d.takes.length > 0, `${name}: no takes`);
    for (const t of d.takes) assert.ok(t.dur > 0 && t.start >= 0);
    assert.ok(LEVEL[name] > 0 && LEVEL[name] <= 1);
  }
  for (const n of ["room-tone", "wind", "hum", "fan", "rain"])
    assert.ok(SOUNDS[n].loop && SOUNDS[n].loop.end > SOUNDS[n].loop.start);
  // the bank's pick honours round robin per sound
  const bank = new SampleBank("/x/", FILES, SOUNDS, seeded(9));
  bank.put("foley.m4a", { duration: 60 });
  let last = -1;
  for (let i = 0; i < 50; i++) {
    const p = bank.pick("step-wood");
    assert.ok(p);
    assert.notEqual(p.take, last);
    last = p.take;
  }
  assert.equal(bank.pick("gust"), null, "not loaded yet: null, so the caller falls back");
  for (const n of ["car", "siren", "train", "plane", "dog", "horn", "city"])
    assert.equal(SOUNDS[n], undefined, `${n} no longer ships`);
});

test("positional maths unchanged", () => {
  assert.equal(distanceGain(0.5), 1);
  assert.ok(distanceGain(4) < distanceGain(2));
  assert.ok(panFor([0, 0, 0], [1, 0, 0], [3, 0, 0]) > 0.5);
  assert.equal(shouldRun({ entered: true, enabled: true, hidden: false }), true);
  assert.equal(parseStored("0"), false);
});

test("leaving the room stops the sound; small sources are heard only close", () => {
  assert.equal(shouldRun({ entered: true, enabled: true, hidden: false, away: true }), false);
  assert.equal(shouldRun({ entered: true, enabled: true, hidden: false, away: false }), true);
  assert.ok(LEAVE_FADE >= 0.8 && LEAVE_FADE <= 1.2);
  assert.equal(nearGain(0.3), 1);
  assert.ok(nearGain(1.4) < 0.25);
  assert.ok(nearGain(3) < 0.06);
});

test("music: loop seam fades, level is soft, controls are safe with no context or file", () => {
  assert.equal(loopGain(60, 120), 1);
  assert.equal(loopGain(0, 120), 0);
  assert.ok(loopGain(0.6, 120) > 0 && loopGain(0.6, 120) < 1);
  assert.ok(loopGain(119.4, 120) < 1 && loopGain(120, 120) === 0);
  assert.equal(loopGain(1, NaN), 1, "unknown duration: no seam fade");
  assert.equal(loopGain(1, 2), 1, "a very short file is left alone");
  assert.equal(clampRate(0.6), 0.6);
  assert.equal(clampRate(0), 0.25);
  assert.equal(clampRate(NaN), 1);
  assert.ok(MUSIC_LEVEL > 0 && MUSIC_LEVEL <= 0.4, "soft background level");
  assert.ok(MUSIC_FADE_IN >= 3 && MUSIC_FADE_IN <= 5);
  assert.equal(MUSIC_BASE + MUSIC_FILE, "/room/music/track.mp3");
  const m = new MusicPlayer();
  assert.doesNotThrow(() => {
    m.duck(0.3, 1);
    m.setRate(0.6, 1);
    m.setLowpass(800, 1);
    m.setLowpass(null, 1);
    m.reset(1);
    m.setActive(true);
    m.setActive(false);
  });
  assert.equal(AMBIENCE_ENABLED, false, "the everyday room sound is off");
});
