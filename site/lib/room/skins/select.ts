import type { NamePattern, Names, Selector } from "./types";

/** What a selector is tested against: one material and everything drawn with it. */
export interface Selectable {
  name: string;
  meshNames: ReadonlySet<string>;
  props: ReadonlySet<string>;
  atlases: ReadonlySet<string>;
}

const globCache = new Map<string, RegExp>();
function glob(p: string): RegExp {
  let r = globCache.get(p);
  if (!r) {
    r = new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    globCache.set(p, r);
  }
  return r;
}

export function patternMatches(p: NamePattern, name: string): boolean {
  if (typeof p !== "string") {
    p.lastIndex = 0;
    return p.test(name);
  }
  return p.includes("*") ? glob(p).test(name) : p === name;
}

export function namesMatch(names: Names, candidates: Iterable<string>): boolean {
  const list: readonly NamePattern[] = Array.isArray(names)
    ? (names as readonly NamePattern[])
    : [names as NamePattern];
  for (const c of candidates) for (const p of list) if (patternMatches(p, c)) return true;
  return false;
}

/** All given fields must match; `not` excludes. An empty selector matches everything. */
export function selectorMatches(s: Selector, t: Selectable): boolean {
  if (s.material !== undefined && !namesMatch(s.material, [t.name])) return false;
  if (s.mesh !== undefined && !namesMatch(s.mesh, t.meshNames)) return false;
  if (s.prop !== undefined && !namesMatch(s.prop, t.props)) return false;
  if (s.atlas !== undefined && !namesMatch(s.atlas, t.atlases)) return false;
  if (s.not && selectorMatches(s.not, t)) return false;
  return true;
}
