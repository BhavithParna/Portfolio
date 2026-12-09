import { Quaternion, Vector3, type Object3D } from 'three';
import { findPart } from '../_shared/parts';
import { defineProp, type PropModule } from '../types';

const ZONE = 'Asia/Kolkata';
const TICK = 0.16; // seconds the second hand takes to step
const AXIS = new Vector3(0, 0, 1); // contract: the outward axis of the face (glTF +Z)

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
});

export interface ClockTime {
  h: number;
  m: number;
  s: number;
}

/** Wall-clock time in Hyderabad (IST), independent of the visitor's own time zone. */
export function timeInZone(ms: number): ClockTime {
  let h = 0;
  let m = 0;
  let s = 0;
  for (const p of fmt.formatToParts(ms)) {
    if (p.type === 'hour') h = Number(p.value);
    else if (p.type === 'minute') m = Number(p.value);
    else if (p.type === 'second') s = Number(p.value);
  }
  return { h: h % 24, m, s };
}

const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);

export default defineProp({
  ids: ['clock'],
  create(ctx): PropModule {
    const hands: Array<{ node: Object3D; base: Quaternion } | null> = [];
    const rot = new Quaternion();
    let cachedSecond = -1;
    let time: ClockTime = { h: 0, m: 0, s: 0 };

    const setAngle = (i: number, degrees: number) => {
      const hand = hands[i];
      if (!hand) return;
      // positive rotation about the outward axis is counter-clockwise seen from the front
      rot.setFromAxisAngle(AXIS, (-degrees * Math.PI) / 180);
      hand.node.quaternion.copy(hand.base).multiply(rot);
    };

    const update = () => {
      const now = Date.now();
      const sec = Math.floor(now / 1000);
      if (sec !== cachedSecond) {
        cachedSecond = sec;
        time = timeInZone(now);
      }
      const { h, m, s } = time;
      if (ctx.reducedMotion) {
        // still: the hands show the minute and move once a minute; the second hand rests at 12
        setAngle(0, ((h % 12) + m / 60) * 30);
        setAngle(1, m * 6);
        setAngle(2, 0);
        return;
      }
      let second = s * 6;
      const since = (now % 1000) / 1000;
      if (since < TICK) second -= 6 * (1 - easeOutCubic(since / TICK));
      setAngle(0, ((h % 12) + m / 60 + s / 3600) * 30);
      setAngle(1, (m + s / 60) * 6);
      setAngle(2, second);
    };

    return {
      mount() {
        for (const name of ['clock__hour', 'clock__minute', 'clock__second']) {
          const node = findPart(ctx, name);
          if (!node) console.warn(`[room] clock: missing part ${name}`);
          hands.push(node ? { node, base: node.quaternion.clone() } : null);
        }
        update();
      },
      frame() {
        // the TV tape stops the clock (engine/scare.ts); it catches up with the time when the tape ends
        if (ctx.scare?.active) return;
        update();
      },
      pointer() {},
      focus() {},
      blur() {},
      dispose() {
        for (const h of hands) if (h) h.node.quaternion.copy(h.base);
      },
    };
  },
});
