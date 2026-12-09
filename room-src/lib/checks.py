"""Mechanical judges (plan 5.3). Every check prints one line, 'PASS <name>: ...' or
'FAIL <name>: ...', and is recorded; summary() prints the totals and returns True if all passed.

Public API
  check_prop(objs, size, tri_budget, label=None)   size + tris + normals + transforms (+ uv2)
  check_size(objs, expected, tol=0.10, label=None) world bounding box vs expected (x, y, z) m; None skips an axis
  check_tris(objs, budget, label=None)
  check_normals(objs, label=None)                  winding consistent, closed parts outward
  check_transforms(objs, label=None)               rotation 0, scale 1
  check_uv2(objs, size=None, label=None)           present, inside 0-1, no overlap, islands not touching
  check_texels(result, max_black=0.02, objs=None, label=None) baked atlas: black/NaN share inside islands
  check_seams(objs, result, label=None)            smooth UV seams continuous; no black margin bleed
  check_value(name, ok, detail)                    record any other judgement (e.g. SSIM)
  summary() -> bool
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from . import common as C
from . import lmcodec

_RESULTS = []


@dataclass
class Result:
    name: str
    ok: bool
    detail: str


def _record(name, ok, detail):
    r = Result(name, bool(ok), detail)
    _RESULTS.append(r)
    print(f"{'PASS' if ok else 'FAIL'} {name}: {detail}", flush=True)
    return r


def check_value(name, ok, detail):
    return _record(name, ok, detail)


def results():
    return list(_RESULTS)


def summary():
    n_fail = sum(not r.ok for r in _RESULTS)
    print(f"CHECKS: {len(_RESULTS) - n_fail} passed, {n_fail} failed", flush=True)
    return n_fail == 0


def _label(objs, label):
    return label or (objs[0].name if len(objs) == 1 else f"{objs[0].name}+{len(objs) - 1}")


def _world_verts(o):
    C.sync()
    mw = o.matrix_world
    return [mw @ v.co for v in o.data.vertices]


# ----------------------------------------------------------------------------- geometry

def check_size(objs, expected, tol=0.10, label=None):
    pts = [p for o in objs for p in _world_verts(o)]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    dims = hi - lo
    devs = []
    for i in range(3):
        if expected[i] is not None:
            devs.append(abs(dims[i] - expected[i]) / expected[i])
    worst = max(devs) if devs else 0.0
    exp = " x ".join("-" if e is None else f"{e:.3f}" for e in expected)
    return _record(f"size[{_label(objs, label)}]", worst <= tol,
                   f"{dims.x:.3f} x {dims.y:.3f} x {dims.z:.3f} m vs {exp} (worst {worst:.1%}, tol {tol:.0%})")


def _tris(o):
    me = o.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def check_tris(objs, budget, label=None):
    n = sum(_tris(o) for o in objs)
    return _record(f"tris[{_label(objs, label)}]", n <= budget, f"{n} triangles, budget {budget}")


def check_transforms(objs, label=None):
    C.sync()
    bad = []
    for o in objs:
        m = o.matrix_world.to_3x3()
        if any(abs(m[i][j] - (1.0 if i == j else 0.0)) > 1e-4 for i in range(3) for j in range(3)):
            bad.append(o.name)
    return _record(f"transforms[{_label(objs, label)}]", not bad,
                   "rotation and scale applied" if not bad else f"not applied on {bad}")


def _components(bm):
    seen, comps = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, comp = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        comps.append(comp)
    return comps


def check_normals(objs, label=None, trust_open=()):
    """Fails on inconsistent winding, on closed parts with negative volume (inside out), and on
    open parts where most faces disagree with Blender's recalculated outside. Objects named in
    `trust_open` (third-party models, look pass 11: their decals and single-sided trims are
    authored to face the right way, which the heuristic cannot judge) skip the open-part test."""
    C.sync()
    issues, n_open = [], 0
    for o in objs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.transform(o.matrix_world)
        bm.faces.ensure_lookup_table()
        incons = 0
        for e in bm.edges:
            lf = e.link_loops
            if len(lf) == 2 and lf[0].vert is lf[1].vert:
                incons += 1
        if incons:
            issues.append(f"{o.name}: {incons} edges with inconsistent winding")
        ref = bm.copy()
        bmesh.ops.recalc_face_normals(ref, faces=ref.faces)
        ref.faces.ensure_lookup_table()
        for comp in _components(bm):
            closed = all(len(e.link_faces) == 2 for f in comp for e in f.edges)
            if closed:
                # about the part's own centre: mathutils is single precision, and a millimetre part
                # a metre or two from the origin otherwise sums to noise (look pass 5, spiral rings)
                cv = {v for f in comp for v in f.verts}
                c = sum((v.co for v in cv), Vector()) / len(cv)
                vol = 0.0
                for f in comp:
                    vs = [v.co - c for v in f.verts]
                    for i in range(1, len(vs) - 1):
                        vol += vs[0].dot(vs[i].cross(vs[i + 1])) / 6.0
                if vol < 0:
                    issues.append(f"{o.name}: closed part of {len(comp)} faces is inside out (volume {vol:.4f})")
            else:
                n_open += 1
                if o.name in trust_open:
                    continue
                flipped = sum(1 for f in comp if f.normal.dot(ref.faces[f.index].normal) < 0)
                if flipped > len(comp) / 2:
                    issues.append(f"{o.name}: open part, {flipped}/{len(comp)} faces point inward")
        ref.free()
        bm.free()
    note = f" ({n_open} open parts)" if n_open else ""
    return _record(f"normals[{_label(objs, label)}]", not issues, ("consistent and outward" + note) if not issues else "; ".join(issues))


# ----------------------------------------------------------------------------- UV2

def _uv_islands(o):
    """Per-loop-triangle island id for the light-map UV of one object."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    uvl = bm.loops.layers.uv[C.LM_UV]
    bm.faces.ensure_lookup_table()
    parent = list(range(len(bm.faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for e in bm.edges:
        ls = e.link_loops
        if len(ls) != 2:
            continue
        a, b = ls
        a0, a1 = a[uvl].uv, a.link_loop_next[uvl].uv
        if a.vert is b.vert:  # same direction (inconsistent winding): compare directly
            b0, b1 = b[uvl].uv, b.link_loop_next[uvl].uv
        else:
            b0, b1 = b.link_loop_next[uvl].uv, b[uvl].uv
        if (a0 - b0).length < 1e-6 and (a1 - b1).length < 1e-6:
            ra, rb = find(a.face.index), find(b.face.index)
            if ra != rb:
                parent[ra] = rb
    roots = [find(i) for i in range(len(bm.faces))]
    bm.free()
    return roots  # indexed by polygon index


def _raster_uv2(objs, size):
    """Rasterise every light-map triangle at texel centres. Returns (count, island_id, n_out_of_range)."""
    count = np.zeros((size, size), np.uint16)
    ids = np.full((size, size), -1, np.int64)
    out = 0
    base = 0
    eps = 1e-7
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        uv = me.uv_layers[C.LM_UV].data
        isl = _uv_islands(o)
        nmax = max(isl) + 1 if isl else 0
        for t in me.loop_triangles:
            p = np.array([uv[li].uv[:] for li in t.loops], np.float64)
            if (p < -1e-6).any() or (p > 1 + 1e-6).any():
                out += 1
            q = p * size - 0.5
            x0, y0 = np.floor(q.min(0)).astype(int)
            x1, y1 = np.ceil(q.max(0)).astype(int)
            x0, y0 = max(x0, 0), max(y0, 0)
            x1, y1 = min(x1, size - 1), min(y1, size - 1)
            if x1 < x0 or y1 < y0:
                continue
            xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            (ax, ay), (bx, by), (cx, cy) = q
            area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
            if abs(area) < 1e-12:
                continue
            s = 1.0 if area > 0 else -1.0
            w0 = s * ((bx - xs) * (cy - ys) - (cx - xs) * (by - ys))
            w1 = s * ((cx - xs) * (ay - ys) - (ax - xs) * (cy - ys))
            w2 = s * ((ax - xs) * (by - ys) - (bx - xs) * (ay - ys))
            inside = (w0 > eps) & (w1 > eps) & (w2 > eps)
            if inside.any():
                yy, xx = ys[inside], xs[inside]
                count[yy, xx] += 1
                ids[yy, xx] = base + isl[t.polygon_index]
        base += nmax
    return count, ids, out


def check_uv2(objs, size=None, label=None):
    """Light-map UV present as the 2nd layer, inside 0-1, no overlapping texels, and distinct
    islands never in neighbouring texels. Also reports the smallest island gap in texels."""
    name = f"uv2[{_label(objs, label)}]"
    missing = [o.name for o in objs if [l.name for l in o.data.uv_layers][1:2] != [C.LM_UV]]
    if missing:
        return _record(name, False, f"no '{C.LM_UV}' UV at index 1 on {missing}")
    if size is None:
        atl = {o.get("atlas") for o in objs}
        sizes = bpy.context.scene.get("lm_atlas_size", {})
        size = int(max(sizes.get(a, 1024) for a in atl))
    count, ids, out = _raster_uv2(objs, size)
    overlap = int((count > 1).sum())
    cov = count > 0
    def hits(shifts):
        n = 0
        for dy, dx in shifts:
            a = ids[max(0, dy):size + min(0, dy), max(0, dx):size + min(0, dx)]
            b = ids[max(0, -dy):size + min(0, -dy), max(0, -dx):size + min(0, -dx)]
            n += int(((a >= 0) & (b >= 0) & (a != b)).sum())
        return n

    # distinct islands in 8-neighbouring texels = fail; then the smallest gap along the axes
    # and diagonals (texels with no baked centre between two islands), searched up to 16
    touching = hits([(dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx])
    gap = 0 if touching else None
    if gap is None:
        for r in range(2, 17):
            if hits([(r * dy, r * dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx]):
                gap = r - 1
                break
    gap_s = ">= 16" if gap is None else str(gap)
    ok = overlap == 0 and out == 0 and touching == 0
    return _record(name, ok, f"{size}px, {cov.mean():.1%} texels covered, {overlap} overlapping texels, "
                             f"{out} triangles outside 0-1, min island gap {gap_s} texels")


# ----------------------------------------------------------------------------- baked texels

def _load_master(result):
    d = np.load(result.npz)
    return d["L"].astype(np.float32), d["mask"].astype(bool)


def check_texels(result, max_black=0.02, objs=None, label=None, max_unlit=0.05):
    """Share of island texels that are black (or NaN) in the shipped master must stay under
    max_black. Black island texels are almost always faces nobody sees (buried in other
    geometry, resting on a surface): delete them (prop.remove_buried_faces) rather than raising
    the limit. The few left at contact rims are filled from their lit neighbours by the bake
    (texel invalidation); how many there were is reported and capped at max_unlit, so a
    geometry problem still fails here. With `objs`, the objects holding most black texels are
    named."""
    L, mask = _load_master(result)
    lum = 0.2126 * L[..., 0] + 0.7152 * L[..., 1] + 0.0722 * L[..., 2]
    bad = ((lum < 1e-6) | ~np.isfinite(lum))
    share = float(bad[mask].mean()) if mask.any() else 1.0
    fill_nonfinite = int((~np.isfinite(L[~mask])).any(-1).sum())
    worst = ""
    if objs:
        per = []
        for o in objs:
            cnt, _, _ = _raster_uv2([o], L.shape[0])
            sel = (cnt > 0) & mask
            if sel.any():
                per.append((float(bad[sel].mean()), o.name))
        per = [f"{n} {s:.1%}" for s, n in sorted(per, reverse=True)[:3] if s > 0.005]
        worst = f"; most black: {', '.join(per)}" if per else ""
    unlit = getattr(result, "unlit_texels", 0) / max(1, int(mask.sum()))
    ok = share <= max_black and result.nonfinite_texels == 0 and fill_nonfinite == 0 and unlit <= max_unlit
    return _record(f"texels[{label or result.atlas + '.' + result.state}]", ok,
                   f"{share:.3%} of {mask.sum()} island texels black/NaN (max {max_black:.0%}), "
                   f"{unlit:.2%} unlit contact texels filled from neighbours (max {max_unlit:.0%}), "
                   f"{result.nonfinite_texels} NaN in raw bake, {fill_nonfinite} NaN in the margin fill{worst}")


def _bilinear(L, u, v):
    size = L.shape[0]
    x = u * size - 0.5
    y = v * size - 0.5
    x0 = int(math.floor(x)); y0 = int(math.floor(y))
    fx, fy = x - x0, y - y0
    x0c, x1c = np.clip([x0, x0 + 1], 0, size - 1)
    y0c, y1c = np.clip([y0, y0 + 1], 0, size - 1)
    a = L[y0c, x0c] * (1 - fx) + L[y0c, x1c] * fx
    b = L[y1c, x0c] * (1 - fx) + L[y1c, x1c] * fx
    c = a * (1 - fy) + b * fy
    return float(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])


def _disp(v):
    """Light-map value -> display code (0-255 float) for a mid-grey surface at exposure 1."""
    c = lmcodec.agx(np.array([[v * 0.5] * 3]))
    return float(lmcodec.srgb_oetf(c)[0, 1] * 255.0)


def _bilinear_log2(LL, u, v):
    """Bilinear in log2 space (what the GPU does with log2-encoded texels), back to luminance."""
    size = LL.shape[0]
    x = u * size - 0.5
    y = v * size - 0.5
    x0 = int(math.floor(x)); y0 = int(math.floor(y))
    fx, fy = x - x0, y - y0
    x0c, x1c = np.clip([x0, x0 + 1], 0, size - 1)
    y0c, y1c = np.clip([y0, y0 + 1], 0, size - 1)
    a = LL[y0c, x0c] * (1 - fx) + LL[y0c, x1c] * fx
    b = LL[y1c, x0c] * (1 - fx) + LL[y1c, x1c] * fx
    c = np.exp2(a * (1 - fy) + b * fy)
    return float(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])


def check_seams(objs, result, step_codes=4.0, bleed_ratio=0.5, max_share=0.02, hot_ratio=4.0, max_hot=10, label=None):
    """Light-map seam judges on the baked master.
    (1) Continuity, judged as the viewer sees it: on every UV2 seam the light must cross
        smoothly (C.lightmap_seams: shading continuous), the light map is sampled ON the edge
        from each island, bilinear in log2 space like the GPU filtering log2-encoded texels,
        and taken to display codes (mid-grey albedo 0.5, three's AgX, sRGB). The two values
        may differ by at most step_codes plus half of each side's change over the next 2
        texels (texel-grid phase on a steep gradient). Samples at t = 0.25, 0.5, 0.75 of each
        seam edge; faces less than 2 texels deep cannot be judged and are counted apart.
    (2) Margin bleed (the "black seam"): every texel outside the islands that touches an island
        texel must hold at least bleed_ratio x that texel's value, so bilinear filtering and
        mips at an island edge never pull in black.
    Each judge fails when more than max_share of its samples are bad. Faces buried in other
    geometry are caught by check_texels (black share per object), not here."""
    L, mask = _load_master(result)
    size = L.shape[0]
    tx = 1.0 / size
    LL = np.log2(np.maximum(L, lmcodec.LOG_FLOOR))
    lum = 0.2126 * L[..., 0] + 0.7152 * L[..., 1] + 0.0722 * L[..., 2]
    med = float(np.median(lum[mask]))
    seam_n = seam_bad = untestable = 0
    worst_step = 0.0
    per_obj = {}

    def on_island(p):
        ix, iy = int(p.x * size), int(p.y * size)
        return 0 <= ix < size and 0 <= iy < size and bool(mask[iy, ix])

    for o in objs:
        for sd in C.lightmap_seams(o):
            sides = []
            for u0, u1, fuv in (sd["a"], sd["b"]):
                d = u1 - u0
                if d.length < 1e-9:
                    break
                perp = Vector((-d.y, d.x)).normalized()
                cen = sum(fuv, Vector((0.0, 0.0))) / len(fuv)
                if (cen - u0).dot(perp) < 0:
                    perp = -perp
                depth = max((p - u0).dot(perp) for p in fuv) / tx
                sides.append((u0, u1, perp, depth))
            if len(sides) != 2:
                continue
            for t in (0.25, 0.5, 0.75):
                ends = []
                for u0, u1, perp, depth in sides:
                    if depth < 2.0:
                        break
                    pe = u0.lerp(u1, t)
                    p2 = pe + perp * (2 * tx)
                    if not (on_island(pe + perp * (0.5 * tx)) and on_island(p2)):
                        break
                    ends.append((_disp(_bilinear_log2(LL, pe.x, pe.y)), _disp(_bilinear_log2(LL, p2.x, p2.y))))
                if len(ends) != 2:
                    untestable += 1
                    continue
                seam_n += 1
                (a0, a2), (b0, b2) = ends
                worst_step = max(worst_step, abs(a0 - b0))
                if abs(a0 - b0) > abs(a0 - a2) / 2 + abs(b0 - b2) / 2 + step_codes:
                    seam_bad += 1
                    per_obj[o.name] = per_obj.get(o.name, 0) + 1
    # (2) margin bleed, vectorised over the 4-neighbourhood
    bleed_n = bleed_bad = 0
    lit = mask & (lum > 0.05 * med)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        ys = slice(max(0, -dy), size - max(0, dy)); yn = slice(max(0, dy), size - max(0, -dy))
        xs = slice(max(0, -dx), size - max(0, dx)); xn = slice(max(0, dx), size - max(0, -dx))
        pair = lit[ys, xs] & ~mask[yn, xn]
        bleed_n += int(pair.sum())
        bleed_bad += int((pair & (lum[yn, xn] < bleed_ratio * lum[ys, xs])).sum())
    # (3) hot margin (look pass 4, the "sparkle" texels): a margin texel within 2 texels of an
    # island may not be brighter than hot_ratio x the brightest island texel within 2 texels of
    # it AND brighter than 99 % of all island texels. Pixels at an island's edge sample it
    # bilinearly; seam stitching once pushed such texels up to the 64 cap and they showed as
    # white dots along silhouettes. (A stitched margin texel may legitimately carry the light
    # of the island across the seam, which lies elsewhere in the atlas: hence the margin.)
    vis = np.where(mask, lum, -1.0)
    near_max = vis.copy()
    pad = np.pad(vis, 2, constant_values=-1.0)
    for dy in range(5):
        for dx in range(5):
            near_max = np.maximum(near_max, pad[dy:dy + size, dx:dx + size])
    p99 = float(np.percentile(lum[mask], 99.0)) if mask.any() else 0.0
    hot = (~mask) & (near_max > 0) & (lum > hot_ratio * near_max + 1e-4) & (lum > p99)
    hot_n = int(hot.sum())
    s1 = seam_bad / seam_n if seam_n else 0.0
    s2 = bleed_bad / bleed_n if bleed_n else 0.0
    ok = s1 <= max_share and s2 <= max_share and hot_n <= max_hot
    worst = sorted(per_obj.items(), key=lambda kv: -kv[1])[:4]
    return _record(f"seams[{label or result.atlas + '.' + result.state}]", ok,
                   f"smooth seams: {seam_bad}/{seam_n} edge samples step > {step_codes:g} display codes beyond the local "
                   f"gradient ({s1:.2%}, largest step {worst_step:.1f}), {untestable} on faces "
                   f"too thin to judge; margin texels darker than {bleed_ratio}x their island edge: {bleed_bad}/{bleed_n} "
                   f"({s2:.2%}); max {max_share:.0%}; margin texels brighter than {hot_ratio:g}x every island texel within "
                   f"2 texels and than 99% of island texels: {hot_n} (max {max_hot})" + (f"; flagged in {worst}" if worst else ""))


# ----------------------------------------------------------------------------- bundle

def check_prop(objs, size, tri_budget, label=None, tol=0.10):
    """The prop judge from plan 5.3, minus the visual review."""
    objs = list(objs)
    out = [check_size(objs, size, tol, label), check_tris(objs, tri_budget, label),
           check_normals(objs, label), check_transforms(objs, label)]
    if any(o.get("atlas") for o in objs) and all(C.LM_UV in o.data.uv_layers for o in objs):
        out.append(check_uv2(objs, label=label))
    return all(r.ok for r in out)
