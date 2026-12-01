import { Color, type Mesh, type MeshBasicMaterial } from 'three';
import { breath } from '../_shared/motion';
import { findPart, makeGlow, type Glow } from '../_shared/parts';
import { isAbortError } from '../../engine/net';
import { defineProp, type PropModule } from '../types';

export default defineProp({
  ids: ['lamp'],
  create(ctx): PropModule {
    let glow: Glow | null = null;
    let shown = -1;
    // T-603: the filament breathes by about 2.5 % over nine seconds, almost below notice. Only
    // the bulb and the shade's glow skin change; the baked light stays as it is.
    let shade: { material: MeshBasicMaterial; base: Color } | null = null;
    let t = 0;

    return {
      mount() {
        const bulb = findPart(ctx, 'lamp__bulb') as Mesh | null;
        if (bulb) glow = makeGlow(bulb);
        else console.warn('[room] lamp: missing part lamp__bulb');
        const skin = findPart(ctx, 'lamp__glow') as Mesh | null;
        const material = skin?.isMesh && !Array.isArray(skin.material) ? (skin.material as MeshBasicMaterial) : null;
        if (material?.color) shade = { material, base: material.color.clone() };
      },
      frame(dt) {
        if (!glow) return;
        t += dt;
        const alive = ctx.reducedMotion ? 1 : breath(t, 0.025, 9.1);
        if (shade) shade.material.color.copy(shade.base).multiplyScalar(alive);
        // mix 0 is the lit state, 1 the unlit one; the bulb is dark when the lamp is off (the engine also hides it: extras states "on")
        const k = (1 - ctx.lightState().mix) * alive;
        if (k !== shown) {
          shown = k;
          glow.set(k);
        }
      },
      pointer(e) {
        // a switch or a preload cut short (the room unmounted, a newer switch) rejects with an
        // AbortError: that is not a failure
        const quiet = (err: unknown) => {
          if (!isAbortError(err)) console.warn('[room] lamp: light state failed', err);
        };
        if (e.type === 'enter') ctx.preloadLightState('off').catch(quiet);
        if (e.type === 'click') ctx.setLightState(ctx.lightState().state === 'on' ? 'off' : 'on').catch(quiet);
      },
      focus() {},
      blur() {},
      dispose() {
        if (shade) shade.material.color.copy(shade.base);
        glow?.restore();
      },
    };
  },
});
