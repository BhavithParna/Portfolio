import type { Mesh } from 'three';
import { breath, makeActivity } from '../_shared/motion';
import { mulberry32 } from '../_shared/palette';
import { findPart, makeGlow, type Glow } from '../_shared/parts';
import { defineProp, type PropModule } from '../types';

/**
 * Indicator LEDs on the electronics (T-603). Each prop here has one small emissive part; only
 * that part changes, so the baked light around it is untouched.
 *   hydro_rig: the Pi's green activity LED, lit with a short soft dip now and then.
 *   speaker:   the amber standby LED, breathing slowly.
 * Elapsed-time driven, far under 3 Hz, and steady under reduced motion.
 */
const LEDS: Record<string, { part: string; level: () => (t: number) => number }> = {
  hydro_rig: { part: 'hydro_rig_led', level: () => makeActivity(mulberry32(23)) },
  speaker: { part: 'speaker_led', level: () => (t) => breath(t, 0.16, 5.2) - 0.1 },
};

export default defineProp({
  ids: Object.keys(LEDS),
  create(ctx): PropModule {
    const spec = LEDS[ctx.id];
    let glow: Glow | null = null;
    let level: ((t: number) => number) | null = null;
    let t = 0;
    let shown = 1;

    return {
      mount() {
        if (!spec) return;
        const led = findPart(ctx, spec.part) as Mesh | null;
        if (!led?.isMesh) {
          console.warn(`[room] ${ctx.id}: missing part ${spec.part}`);
          return;
        }
        glow = makeGlow(led);
        level = spec.level();
      },
      frame(dt) {
        if (!glow || !level || ctx.reducedMotion) return;
        t += dt;
        const k = level(t);
        if (Math.abs(k - shown) < 0.004) return;
        shown = k;
        glow.set(k);
      },
      pointer() {},
      focus() {},
      blur() {},
      dispose() {
        glow?.restore();
      },
    };
  },
});
