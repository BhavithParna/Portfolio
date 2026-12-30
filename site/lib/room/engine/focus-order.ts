/**
 * Tab order of the room's objects (T-604, plan 4.5), free of three.js for the node test.
 *
 * Objects are walked place by place, in the order of the top bar's links, and inside a place
 * from left to right as the home camera sees them (top first when two sit in one column). The
 * focus mark therefore sweeps across the picture instead of jumping about, and the camera only
 * has to move when the walk enters a place it cannot show from where it is.
 */

export interface FocusItem {
  id: string;
  zone: string;
  /** Screen position seen from the home frame, any consistent unit (x right, y down). */
  x: number;
  y: number;
}

/** Objects closer than this in x (fraction of the picture width) count as one column. */
export const COLUMN = 0.035;

export function focusOrder<T extends FocusItem>(
  items: readonly T[],
  zoneOrder: readonly string[],
  width = 1,
  column = COLUMN,
): T[] {
  const rank = (zone: string) => {
    const i = zoneOrder.indexOf(zone);
    return i < 0 ? zoneOrder.length : i;
  };
  const col = column * width;
  // columns are assigned by walking each zone's objects in x: a new column starts when the
  // gap to the column's first object exceeds the column width (so the order is a strict one)
  const byZone = new Map<string, T[]>();
  for (const item of items) {
    const list = byZone.get(item.zone) ?? [];
    list.push(item);
    byZone.set(item.zone, list);
  }
  const out: Array<{ item: T; zone: number; column: number }> = [];
  for (const [zone, list] of byZone) {
    const sorted = [...list].sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
    let column = -1;
    let start = -Infinity;
    for (const item of sorted) {
      if (item.x - start > col) {
        column += 1;
        start = item.x;
      }
      out.push({ item, zone: rank(zone), column });
    }
  }
  out.sort(
    (a, b) => a.zone - b.zone || a.column - b.column || a.item.y - b.item.y || a.item.id.localeCompare(b.item.id),
  );
  return out.map((o) => o.item);
}
