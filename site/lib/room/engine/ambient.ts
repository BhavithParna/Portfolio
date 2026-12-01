import type { Mesh } from 'three';
import { breath } from '../props/_shared/motion';
import { makeGlow, type Glow } from '../props/_shared/parts';

/**
 * Idle life for live meshes that belong to no prop (T-603): set dressing with its own light.
 * Only the emissive surface changes, never the baked light around it, and by so little that it
 * reads as a living filament rather than as a change. Elapsed-time driven; static under reduced
 * motion.
 */

const NIGHT_LIGHT = 'dressing_night_light_glow';

export interface Ambient {
  update(dt: number): void;
  dispose(): void;
}

export function createAmbient(live: readonly Mesh[], reducedMotion: boolean): Ambient {
  const nightLight: Glow[] = [];
  for (const mesh of live) {
    if (mesh.name === NIGHT_LIGHT || mesh.parent?.name === NIGHT_LIGHT) {
      const g = makeGlow(mesh);
      if (g) nightLight.push(g);
    }
  }
  let t = 0;
  return {
    update(dt) {
      if (reducedMotion || !nightLight.length) return;
      t += dt;
      const k = breath(t, 0.045, 7.3);
      for (const g of nightLight) g.set(k);
    },
    dispose() {
      for (const g of nightLight) g.restore();
    },
  };
}
