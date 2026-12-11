import type { Page } from "../pages";

/*
  The open book, without three.js: how many steps a book has, which leaves are turned at a step,
  and where the open book sits on the screen (shared by the scene, which places it, and the app,
  which sets the reading controls under it).
*/

/** a wider lens: the nearest books clearly near, the far ones clearly far (layout.ts FOV_V) */
export const FOV = 42;
export const TAN_H = Math.tan(((FOV / 2) * Math.PI) / 180);
/** the export's page (book.glb, unscaled) */
export const PAGE_W = 0.158;
export const BASE_D = 0.168;

/**
  Steps of an open book. Wide screens read a spread per step (step k: pages 2k-1 and 2k), narrow
  screens a page per step. The end stops on the last page that has anything on it, so a padded
  empty back of the last leaf never becomes a blank spread of its own.
*/
export function stepInfo(pages: Page[], narrow: boolean) {
  const leaves = Math.ceil(pages.length / 2);
  let last = pages.length - 1;
  while (last > 0 && !pages[last].text.trim()) last--;
  // wide: the spread that shows page `last` (on the right at step last/2, on the left at (last+1)/2)
  const max = narrow ? last : last % 2 === 0 ? last / 2 : (last + 1) / 2;
  return { leaves, max: Math.max(0, max) };
}

export function spreadOf(step: number, narrow: boolean) {
  return narrow ? { turned: Math.ceil(step / 2), side: step % 2 === 1 ? -1 : 1 } : { turned: step, side: 0 };
}

/** How far in front of the camera the open book is held, so it fits with room for the controls. */
export function readDist(h: number, d: number, aspect: number, narrow: boolean) {
  const pw = PAGE_W * (d / BASE_D);
  const dist = narrow
    ? Math.max((h * 1.36) / (2 * TAN_H), (pw * 1.12) / (2 * TAN_H * aspect))
    : Math.max((h * 1.36) / (2 * TAN_H), (pw * 2.3) / (2 * TAN_H * aspect));
  return { dist, pw };
}

/** The open book's box on screen, as fractions of the viewport (for the controls). */
export function readBox(h: number, d: number, aspect: number, narrow: boolean) {
  const { dist, pw } = readDist(h, d, aspect, narrow);
  const vis = 2 * dist * TAN_H;
  const halfH = h / 2 / vis;
  const halfW = (narrow ? pw / 2 : pw) / (vis * aspect);
  return { top: 0.5 - halfH, bottom: 0.5 + halfH, left: 0.5 - halfW, right: 0.5 + halfW };
}
