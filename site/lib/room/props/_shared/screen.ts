import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { defineProp, type PropContext, type PropDefinition, type PropModule } from '../types';

export interface ScreenSpec<S> {
  /** Prop id this module drives (also the manifest key). */
  prop: string;
  /** `screen` extra on the display mesh. */
  screen: string;
  width: number;
  height: number;
  /** Redraws per second; never above 12. Time is elapsed seconds, never frame count. */
  fps?: number;
  intensity?: number;
  /** Under reduced motion the display is drawn once and left; this is the elapsed time it shows (default 0). */
  stillAt?: number;
  /** Per-instance state, created once at mount. */
  init?(): S;
  /** Draw the display. `t` is elapsed seconds since mount; `dt` since the previous draw. */
  draw(g: CanvasRenderingContext2D, t: number, dt: number, w: number, h: number, state: S): void;
}

/**
 * Canvas-textured display prop. The engine only calls frame() while the room is
 * rendering, so redraws stop with the render loop. The canvas is redrawn on a
 * fixed budget (default 10 Hz) from accumulated elapsed seconds. Under reduced
 * motion it is drawn once, at `stillAt`, and stays still.
 */
export function defineScreenProp<S = undefined>(spec: ScreenSpec<S>): PropDefinition {
  const period = 1 / Math.min(12, spec.fps ?? 10);
  return defineProp({
    ids: [spec.prop],
    create(ctx: PropContext): PropModule {
      let canvas: HTMLCanvasElement | null = null;
      let g: CanvasRenderingContext2D | null = null;
      let texture: CanvasTexture | null = null;
      let unregister: (() => void) | null = null;
      let state: S;
      let elapsed = 0;
      let lastDraw = -Infinity;

      const render = () => {
        if (!g || !texture) return;
        const dt = Number.isFinite(lastDraw) ? elapsed - lastDraw : 0;
        lastDraw = elapsed;
        g.save();
        spec.draw(g, elapsed, dt, spec.width, spec.height, state);
        g.restore();
        texture.needsUpdate = true;
      };

      return {
        mount() {
          if (!ctx.screens.includes(spec.screen)) {
            console.warn(`[room] ${spec.prop}: no "${spec.screen}" screen mesh`);
            return;
          }
          canvas = document.createElement('canvas');
          canvas.width = spec.width;
          canvas.height = spec.height;
          g = canvas.getContext('2d');
          texture = new CanvasTexture(canvas);
          texture.colorSpace = SRGBColorSpace;
          texture.minFilter = LinearMipmapLinearFilter;
          texture.anisotropy = 4;
          state = spec.init ? spec.init() : (undefined as S);
          if (ctx.reducedMotion) elapsed = spec.stillAt ?? 0;
          render();
          unregister = ctx.registerScreen(spec.screen, texture, { intensity: spec.intensity ?? 1 });
        },
        frame(dt) {
          if (ctx.reducedMotion) return;
          elapsed += dt;
          if (elapsed - lastDraw >= period) render();
        },
        pointer() {},
        focus() {},
        blur() {},
        dispose() {
          unregister?.();
          unregister = null;
          texture?.dispose();
          texture = null;
          g = null;
          canvas = null;
        },
      };
    },
  });
}
