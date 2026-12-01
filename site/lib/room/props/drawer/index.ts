import { Vector3 } from 'three';
import { defineProp, type PropModule } from '../types';

const DURATION = 0.55; // seconds; under the 0.6 s budget
const AMPLITUDE = 0.004; // metres
/** Contract: Blender +Y points out of the drawer front, which is glTF local -Z. */
const PULL = new Vector3(0, 0, -1);

export default defineProp({
  ids: ['drawer'],
  create(ctx): PropModule {
    const node = ctx.nodes[0] ?? null;
    const base = new Vector3();
    const axis = new Vector3();
    let age = Infinity;

    return {
      mount() {
        if (node) base.copy(node.position);
      },
      frame(dt) {
        if (!node || age >= DURATION) return;
        age += dt;
        if (age >= DURATION) {
          node.position.copy(base);
          return;
        }
        // it is locked: it only ever moves out from closed and snaps back, a few times
        const d = AMPLITUDE * Math.exp(-8 * age) * Math.abs(Math.sin(2 * Math.PI * 8 * age));
        axis.copy(PULL).applyQuaternion(node.quaternion);
        node.position.copy(base).addScaledVector(axis, d);
      },
      pointer(e) {
        if (e.type === 'click' && node && !ctx.reducedMotion) {
          age = 0;
          ctx.audio.play('drawer');
        }
      },
      focus() {},
      blur() {},
      dispose() {
        if (node) node.position.copy(base);
      },
    };
  },
});
