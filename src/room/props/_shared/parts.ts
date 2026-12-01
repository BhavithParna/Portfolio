import { Color, type Material, type Mesh, type Object3D } from 'three';
import type { PropContext } from '../types';

/** A named part (`<prop>__<part>`) among this prop's nodes, their descendants or meshes. */
export function findPart(ctx: PropContext, name: string): Object3D | null {
  for (const n of ctx.nodes) {
    if (n.name === name) return n;
    const hit = n.getObjectByName(name);
    if (hit) return hit;
  }
  return ctx.meshes.find((m) => m.name === name) ?? null;
}

export interface Glow {
  /** 0 = off, 1 = fully on; values above 1 push further into bloom. */
  set(k: number): void;
  restore(): void;
}

interface GlowOptions {
  /** Colour when lit. Needed for parts exported dark (an LED that is off by default). */
  onColor?: Color;
  onIntensity?: number;
}

type Lit = Material & {
  color?: Color;
  emissive?: Color;
  emissiveIntensity?: number;
  isMeshBasicMaterial?: boolean;
};

/** Drives a live mesh's brightness, whether the exporter gave it an emissive standard material or a basic one. */
export function makeGlow(mesh: Mesh, opts: GlowOptions = {}): Glow | null {
  const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Lit | undefined;
  if (!mat) return null;
  const color0 = mat.color?.clone();
  const emissive0 = mat.emissive?.clone();
  const intensity0 = mat.emissiveIntensity ?? 1;
  const onColor = opts.onColor;
  const onIntensity = opts.onIntensity ?? 1;
  const tmp = new Color();
  return {
    set(k) {
      if (mat.emissive && !mat.isMeshBasicMaterial) {
        if (onColor) {
          mat.emissive.copy(onColor);
          mat.emissiveIntensity = onIntensity * k;
        } else {
          mat.emissiveIntensity = intensity0 * k;
        }
      } else if (mat.color && color0) {
        if (onColor) {
          const f = Math.min(1, Math.max(0, k));
          mat.color.copy(color0).lerp(tmp.copy(onColor).multiplyScalar(onIntensity), f);
        } else {
          mat.color.copy(color0).multiplyScalar(k);
        }
      }
    },
    restore() {
      if (color0 && mat.color) mat.color.copy(color0);
      if (emissive0 && mat.emissive) mat.emissive.copy(emissive0);
      if (mat.emissive) mat.emissiveIntensity = intensity0;
    },
  };
}
