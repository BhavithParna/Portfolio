import type { SkinDef } from "./types";

/**
 * Skin registry. A tape (music/index.json folder name, matched without case) names a skin id; the
 * skin's code and assets load the first time that tape is chosen (lazy `import()`).
 *
 * To add a skin: create `lib/room/skins/<id>/index.ts` (default export SkinDef) and its assets in
 * `public/room/skins/<id>/`, then add one line to LOADERS below. A tape bound to an id with no
 * loader simply has no skin (logged once).
 */

/** Tape name (lower case, trimmed) -> skin id. Tapes not listed have no skin (the normal room). */
export const TAPE_SKINS: Readonly<Record<string, string>> = {
  drake: "drake",
  yearning: "yearning",
};

type Loader = () => Promise<{ default: SkinDef }>;

const LOADERS: Record<string, Loader> = {
  drake: () => import("./drake"),
  yearning: () => import("./yearning"),
};

// the test skin: development builds only (the condition is constant-folded, so production has no chunk)
if (process.env.NODE_ENV !== "production") {
  LOADERS.test = () => import("./test");
  LOADERS["test-b"] = () => import("./test").then((m) => ({ default: m.testB }));
}

/** Skin id for a tape name, or null. Case and surrounding space are ignored. */
export function skinForTape(
  name: string | null | undefined,
  table: Readonly<Record<string, string>> = TAPE_SKINS,
): string | null {
  if (!name) return null;
  return table[name.trim().toLowerCase()] ?? null;
}

export function hasSkin(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(LOADERS, id);
}

const cache = new Map<string, Promise<SkinDef | null>>();
const warned = new Set<string>();

/** Loads a skin definition once (null when unknown or broken; logged once). */
export function loadSkinDef(id: string): Promise<SkinDef | null> {
  let p = cache.get(id);
  if (!p) {
    const loader = LOADERS[id];
    if (!loader) {
      if (!warned.has(id)) {
        warned.add(id);
        console.info(`[skin] no skin "${id}" registered (lib/room/skins/index.ts LOADERS)`);
      }
      return Promise.resolve(null);
    }
    p = loader()
      .then((m) => m.default)
      .catch((err: unknown) => {
        console.warn(`[skin] "${id}" failed to load`, err);
        return null;
      });
    cache.set(id, p);
  }
  return p;
}

/** Where a skin's files are served. */
export function skinBase(assetBase: string, id: string): string {
  return `${assetBase}skins/${id}/`;
}
