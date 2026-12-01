import { Box3, Quaternion, Vector3 } from 'three';
import { defineProp, type PropModule } from '../types';

const DURATION = 1.7; // seconds until it is exactly at rest
const HOP = 0.055; // metres
const ROLL = 0.9; // radians of roll at the start

export default defineProp({
  ids: ['basketball'],
  create(ctx): PropModule {
    const node = ctx.nodes[0] ?? null;
    const basePos = new Vector3();
    const baseQuat = new Quaternion();
    const spin = new Quaternion();
    const zAxis = new Vector3(0, 0, 1);
    let radius = 0.12;
    let age = Infinity;

    return {
      mount() {
        if (!node) return;
        basePos.copy(node.position);
        baseQuat.copy(node.quaternion);
        const size = new Box3().setFromObject(node).getSize(new Vector3());
        if (size.y > 0) radius = size.y / 2;
      },
      frame(dt) {
        if (!node || age >= DURATION) return;
        age += dt;
        if (age >= DURATION) {
          node.position.copy(basePos);
          node.quaternion.copy(baseQuat);
          return;
        }
        const decay = Math.exp(-3 * age);
        // two small bounces that die away, touching the floor between them
        const y = HOP * decay * Math.abs(Math.sin(2 * Math.PI * 1.1 * age));
        // a roll forward and back: distance = angle x radius, so it rolls without slipping
        const angle = ROLL * Math.exp(-2.6 * age) * Math.sin(2 * Math.PI * 0.75 * age);
        node.position.set(basePos.x + angle * radius, basePos.y + y, basePos.z);
        spin.setFromAxisAngle(zAxis, -angle);
        node.quaternion.copy(spin).multiply(baseQuat);
      },
      pointer(e) {
        if (e.type === 'click' && node && !ctx.reducedMotion) {
          age = 0;
          // a nudge, then the small hop lands at 0.91 s (|sin(2 pi 1.1 t)| = 0)
          ctx.audio.play('bounce', { volume: 0.55 });
          ctx.audio.play('bounce', { volume: 0.25, delay: 0.91 });
        }
      },
      focus() {},
      blur() {},
      dispose() {
        if (!node) return;
        node.position.copy(basePos);
        node.quaternion.copy(baseQuat);
      },
    };
  },
});
