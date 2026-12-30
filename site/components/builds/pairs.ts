/* Which character of one shape becomes which of another. Pure.

   Both are halved along the longer side of the second, again and again, until
   there is one character on one side. So neighbours stay neighbours, and a
   stream of them never crosses itself. */

export type Points = { x: ArrayLike<number>; y: ArrayLike<number> };

/** Pairs [from, to], and whoever is left over on either side. One character may become up to `most`. */
export function pair(a: Points, b: Points, most: number): { pairs: [number, number][]; leftA: number[] } {
  const pairs: [number, number][] = [],
    leftA: number[] = [];
  const cut = (ia: number[], ib: number[]) => {
    if (!ia.length) return;
    if (!ib.length) return void leftA.push(...ia);
    if (ia.length === 1 || ib.length === 1) {
      const n = ia.length === 1 ? Math.min(most, ib.length) : 1;
      for (let i = 0; i < n; i++) pairs.push([ia[0], ib[i]]);
      leftA.push(...ia.slice(1));
      return;
    }
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const i of ib) {
      x0 = Math.min(x0, b.x[i]);
      x1 = Math.max(x1, b.x[i]);
      y0 = Math.min(y0, b.y[i]);
      y1 = Math.max(y1, b.y[i]);
    }
    const [key, other] = x1 - x0 > y1 - y0 ? (["x", "y"] as const) : (["y", "x"] as const);
    ia.sort((p, q) => a[key][p] - a[key][q] || a[other][p] - a[other][q]);
    ib.sort((p, q) => b[key][p] - b[key][q] || b[other][p] - b[other][q]);
    const ma = ia.length >> 1,
      mb = ib.length >> 1;
    cut(ia.slice(0, ma), ib.slice(0, mb));
    cut(ia.slice(ma), ib.slice(mb));
  };
  cut(
    Array.from(a.x, (_, i) => i),
    Array.from(b.x, (_, i) => i),
  );
  return { pairs, leftA };
}
