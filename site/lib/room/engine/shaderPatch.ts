import type { Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three';

/**
 * Lets several independent shader patches (light-map decode, hover rim, ...)
 * share one material's onBeforeCompile without overwriting each other.
 */
export interface ShaderPatch {
  /** Part of the program cache key: same key + same base shader = same program. */
  key: string;
  apply(shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer): void;
}

const patches = new WeakMap<Material, ShaderPatch[]>();

export function addShaderPatch(material: Material, patch: ShaderPatch): void {
  let list = patches.get(material);
  if (!list) {
    list = [];
    patches.set(material, list);
    const own = list;
    material.onBeforeCompile = (shader, renderer) => {
      for (const p of own) p.apply(shader, renderer);
    };
    material.customProgramCacheKey = () => own.map((p) => p.key).join('|');
  }
  const existing = list.findIndex((p) => p.key.split(':')[0] === patch.key.split(':')[0]);
  if (existing >= 0) list[existing] = patch;
  else list.push(patch);
  material.needsUpdate = true;
}

export function hasShaderPatch(material: Material, name: string): boolean {
  return (patches.get(material) ?? []).some((p) => p.key.split(':')[0] === name);
}

/** Replace `search` once in `source`; warn if the anchor vanished in a three.js update. */
export function injectAfter(source: string, search: string, addition: string, label: string): string {
  if (!source.includes(search)) {
    console.warn(`[room] shader patch "${label}": anchor ${search} not found`);
    return source;
  }
  return source.replace(search, `${search}\n${addition}`);
}

export function injectBefore(source: string, search: string, addition: string, label: string): string {
  if (!source.includes(search)) {
    console.warn(`[room] shader patch "${label}": anchor ${search} not found`);
    return source;
  }
  return source.replace(search, `${addition}\n${search}`);
}
