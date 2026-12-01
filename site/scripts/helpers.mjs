// Shared by the walking tests: a seeded random source, a clearance measure, and a stand-in for the DOM.
import { setMaxListeners } from 'node:events';
import { PerspectiveCamera } from 'three';
import { WalkRig } from '../lib/room/engine/walk.ts';

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smallest margin of the player circle (radius 0) to any obstacle or wall; the circle is clear when >= radius. */
export function clearance(map, p, r = 0.25) {
  let m = Math.min(p.x - map.room.x[0], map.room.x[1] - p.x, p.z - map.room.z[0], map.room.z[1] - p.z) - r;
  for (const b of map.boxes) {
    const dx = Math.max(b.x[0] - p.x, 0, p.x - b.x[1]);
    const dz = Math.max(b.z[0] - p.z, 0, p.z - b.z[1]);
    m = Math.min(m, Math.hypot(dx, dz) - r);
  }
  return m;
}

export const CAMERAS = {
  home: { position: [3.55, 1.58, -3.42], target: [1.15, 1.0, -0.6], fov: 39.761 },
  frames: {
    drone: { position: [1.4, 1.2, -1.0], target: [1.0, 0.8, -0.4], fov: 35 },
    about: { position: [2.3, 1.0, -2.3], target: [3.9, 0.57, -1.12], fov: 39 },
  },
};

// the rig only needs addEventListener / getBoundingClientRect / pointer capture from the page
globalThis.Element ??= class Element {};
globalThis.window ??= new EventTarget();
setMaxListeners(0, globalThis.window);

export function makeRig(opts = {}) {
  const dom = new EventTarget();
  dom.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
  dom.setPointerCapture = () => {};
  dom.releasePointerCapture = () => {};
  const camera = new PerspectiveCamera(50, 16 / 9, 0.05, 50);
  const ac = new AbortController();
  const rig = new WalkRig(camera, dom, opts, ac.signal, CAMERAS);
  const key = (code, down) => {
    const e = new Event(down ? 'keydown' : 'keyup', { cancelable: true });
    Object.assign(e, { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false });
    window.dispatchEvent(e);
  };
  const pointer = (type, x, y, extra = {}) => {
    const e = new Event(type);
    Object.assign(e, { pointerId: 1, pointerType: 'touch', button: 0, clientX: x, clientY: y, ...extra });
    Object.defineProperty(e, 'timeStamp', { value: performance.now() });
    dom.dispatchEvent(e);
  };
  /** Runs `seconds` of 60 Hz frames, calling `each(i)` after every one. */
  const run = (seconds, each) => {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      rig.update(1 / 60);
      each?.(i);
    }
  };
  /** Runs frames until the pending flight promise settles. */
  const fly = async (promise) => {
    let done = false;
    let ok;
    promise.then((v) => ((done = true), (ok = v)));
    for (let i = 0; i < 1200 && !done; i++) {
      rig.update(1 / 60);
      await Promise.resolve();
    }
    await Promise.resolve();
    assert_done(done);
    return ok;
  };
  return { rig, camera, key, pointer, run, fly, abort: () => ac.abort() };
}

function assert_done(done) {
  if (!done) throw new Error('flight did not finish');
}
