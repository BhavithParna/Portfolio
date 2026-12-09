"""Prop helpers: tagging, placement from layout.py, and the prop judge.

A prop module (room-src/props/<id>.py) exposes
    SPEC = {"id": "<prop_id>", "size": (w, d, h), "tris": budget, "lm_density": 1.0, "atlas": "props"}
    def build() -> list[Object]      # LOCAL space, base centre at the origin, front toward -Y
and ends with
    if __name__ == "__main__":
        from lib import turntable; turntable.run(SPEC, build)

Public API
  baked(obj, spec, density=None)      tag a mesh as part of the prop, light-mapped in spec['atlas']
  live(obj, spec, screen=None, states=None)   tag a live mesh (emissive, glass, screen)
  pivot(obj)                          keep this object's rotation through placement (rotating parts)
  place(objs, at, yaw=0, tilt=0)      move local-space objects into the room
  check(objs, spec, label=None)       size, triangles, normals (local space)
  check_placed(objs, label)           transforms applied (pivots and their children excepted)
"""
from __future__ import annotations

import math
import os

import bpy
from mathutils import Euler, Matrix, Vector

from . import checks as K
from . import common as C

KEEP_ROT = "_keep_rot"   # custom prop (stripped at export): object keeps its rotation


def baked(obj, spec, density=None):
    d = density if density is not None else spec.get("lm_density", 1.0)
    C.tag(obj, prop=spec["id"], atlas=spec.get("atlas", "props"), lm_density=d)
    return obj


def live(obj, spec, screen=None, states=None):
    C.tag(obj, prop=spec["id"], live=True, screen=screen, states=states)
    return obj


def node(obj, spec):
    """Tag a pivot/empty with the prop id (no atlas: it has no mesh)."""
    obj["prop"] = spec["id"]
    return obj


def pivot(obj):
    obj[KEEP_ROT] = 1
    return obj


def _keeps_rot(o):
    return bool(o.get(KEEP_ROT))


def _in_pivot_subtree(o):
    p = o
    while p is not None:
        if _keeps_rot(p):
            return True
        p = p.parent
    return False


def place(objs, at, yaw=0.0, tilt=0.0, roll=0.0):
    """Apply the layout transform L = T(at) Rz(yaw) Rx(tilt) Ry(roll) (degrees) to objects built
    in local space. Rotation is baked into each mesh (objects end with rotation 0 and scale 1),
    except pivots (and everything parented under them), which keep their rotation."""
    objs = list(objs)
    C.sync()
    L = (Matrix.Translation(Vector(at)) @ Euler((0, 0, math.radians(yaw)), "XYZ").to_matrix().to_4x4()
         @ Euler((math.radians(tilt), 0, 0), "XYZ").to_matrix().to_4x4()
         @ Euler((0, math.radians(roll), 0), "XYZ").to_matrix().to_4x4())
    parents = {o.name: o.parent for o in objs}
    worlds = {o.name: o.matrix_world.copy() for o in objs}
    keep = {o.name: _in_pivot_subtree(o) for o in objs}
    for o in objs:
        o.parent = None
    for o in objs:
        W = L @ worlds[o.name]
        if o.type == "MESH" and not keep[o.name]:
            loc = W.to_translation()
            m3 = W.to_3x3().to_4x4()
            o.data.transform(m3)
            if m3.determinant() < 0:
                o.data.flip_normals()
            o.data.update()
            o.matrix_world = Matrix.Translation(loc)
        else:
            o.matrix_world = W
    C.sync()
    for o in objs:
        p = parents[o.name]
        if p is not None:
            mw = o.matrix_world.copy()
            o.parent = p
            o.matrix_parent_inverse = p.matrix_world.inverted()
            o.matrix_basis = mw
    C.sync()
    return objs


def layout_matrix(pid):
    """The placement matrix layout.PROPS[pid] gives place()."""
    import layout as LY
    d = LY.PROPS[pid]
    return (Matrix.Translation(Vector(d["at"])) @ Euler((0, 0, math.radians(d.get("yaw", 0))), "XYZ").to_matrix().to_4x4()
            @ Euler((math.radians(d.get("tilt", 0)), 0, 0), "XYZ").to_matrix().to_4x4()
            @ Euler((0, math.radians(d.get("roll", 0)), 0), "XYZ").to_matrix().to_4x4())


def to_local(pid, pts):
    """Room-space points -> the prop's local space (for parts that must meet the room, such as
    leads that run down to the desk)."""
    Li = layout_matrix(pid).inverted()
    return [tuple(Li @ Vector(p)) for p in pts]


def _world_tree(o):
    """(BVH tree in world space, bbox min, bbox max) of a mesh object (modifiers are applied by
    geo.Builder.finish, so the mesh data is what renders)."""
    from mathutils.bvhtree import BVHTree
    mw = o.matrix_world
    vs = [mw @ v.co for v in o.data.vertices]
    if not vs:
        return None
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return BVHTree.FromPolygons(vs, [tuple(p.vertices) for p in o.data.polygons], epsilon=0.0), lo, hi


_CUT = "rb_cut"     # face attribute (temporary): face came from a refinement cut


def _pocket_dirs():
    """Unit directions in a normal-up frame: the normal, a ring at 40 deg, a ring at 70 deg."""
    out = [(0.0, 0.0, 1.0)]
    for tilt, k in ((40, 6), (70, 8)):
        t = math.radians(tilt)
        for i in range(k):
            a = 2 * math.pi * (i + 0.5 * (tilt == 70)) / k
            out.append((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)))
    return out


_POCKET = _pocket_dirs()


def remove_buried_faces(objs, tol=0.002, label="scene", refine=0.02, pocket=0.05, grow=0.006,
                        refine_small=0.01, grow_small=0.002):
    """Delete faces nobody can see because something touches them: the bottom of a prop on the
    desk, the back of a frame on the wall, a block inside another block, the floor under the rug.
    Such faces bake black and bleed into their neighbours.

    A test point is covered when (a) a ray along the face normal hits geometry within `tol`
    metres (a gap contact, or the point lies inside another solid), or (b) an opposite-facing
    face passes through the point (a flush contact, which a ray started just off the surface
    would skip). A face goes when its centre and its corners (pushed `grow` metres outward, so
    the cover overlaps the hole's rim) are all covered. Faces that are only partly covered (a desk top under a prop, a wall behind a
    board) and larger than 2 x `refine` are first cut into a `refine` grid along their own axes,
    so the covered cells can go and only a thin contact rim keeps baking dark. Glass and other
    passive live meshes do not count as cover. All kills are found before any deletion, so both
    faces of a touching pair go.

    A point also counts as covered when it sits in a closed pocket: every one of 15 rays over
    its hemisphere (the normal, rings at 40 and 70 degrees) meets geometry before rising
    `pocket` metres above the face (the desk under a laptop on its feet, the inside of a hoodie
    over the chair back, a mug below its coffee). No light reaches such points and no camera
    does either. Returns {object name: faces removed}."""
    import bmesh as _bm
    C.sync()
    s = bpy.context.scene
    cover = [o for o in s.objects if o.type == "MESH" and not o.hide_render and not o.get("rb_skip") and not (
        o.get("live") and not o.get("screen"))]
    trees = {}
    for o in cover:
        t = _world_tree(o)
        if t:
            trees[o.name] = t
    pad = tol + 1e-3
    reach = pocket / math.cos(math.radians(70)) + 1e-3
    targets = [o for o in objs if o.type == "MESH" and o.get("atlas") and o.name in trees]

    import numpy as _np

    class _Cands(list):
        """Candidate trees with their boxes as arrays (look pass 8): `near(p, pad)` is the bbox
        pre-filter done in numpy (it was a Python loop over every candidate for every test point,
        and the walls' box spans the room); same members, same order, so the result is identical."""
        def __init__(self, items):
            super().__init__(items)
            self.lo = _np.array([list(a) for _n, _t, a, _b in items], _np.float64).reshape(-1, 3)
            self.hi = _np.array([list(b) for _n, _t, _a, b in items], _np.float64).reshape(-1, 3)

        def near(self, p, pad):
            if not len(self):
                return ()
            q = _np.array((p[0], p[1], p[2]))
            m = ((self.lo - pad <= q) & (q <= self.hi + pad)).all(1)
            return [self[i] for i in _np.flatnonzero(m)]

    def candidates(o, pad):
        _, lo, hi = trees[o.name]
        out = []
        for name, (t, a, b) in trees.items():
            if all(a[i] - pad <= hi[i] and lo[i] <= b[i] + pad for i in range(3)):
                out.append((name, t, a, b))
        return _Cands(out)

    def touching(p, n, own, fi, cands):
        for name, t, a, b in cands.near(p, pad):
            is_own = name == own
            loc, nrm, idx, dist = t.ray_cast(p + n * 1e-5, n, tol)
            if loc is not None and not (is_own and idx == fi):
                return True
            for loc, nrm, idx, dist in t.find_nearest_range(p, 5e-5):
                if is_own and idx == fi:
                    continue
                if nrm.dot(n) < -0.5:
                    return True
        return False

    def hits(p, d, limit, cands, own=None, fi=-1):
        q = p + d * 1e-5
        for name, t, a, b in cands:
            if not all(a[i] - limit <= p[i] <= b[i] + limit for i in range(3)):
                continue
            o2, left = q, limit
            while left > 0:
                loc, nrm, idx, dist = t.ray_cast(o2, d, left)
                if loc is None:
                    break
                if name == own and idx == fi:
                    # the face itself: the median centre of a non-planar quad (a domed cushion, a
                    # draped sleeve) lies just under its own triangles, and every pocket ray
                    # would hit them; a face is never its own pocket, so look past it
                    left -= dist + 1e-5
                    o2 = loc + d * 1e-5
                    continue
                return True
        return False

    def enclosed(p, n, cands, own=None, fi=-1):
        t1 = n.orthogonal().normalized()
        t2 = n.cross(t1)
        # the widest limit any pocket ray uses; hits() still applies each ray's own limit
        cands = cands.near(p, reach)
        if not cands:
            return False
        for x, y, z in _POCKET:
            d = (t1 * x + t2 * y + n * z).normalized()
            if not hits(p, d, pocket / z, cands, own, fi):
                return False
        return True

    def covered(p, n, own, fi, cands, pcands):
        return touching(p, n, own, fi, cands) or (pcands is not None and enclosed(p, n, pcands, own, fi))

    def pocket_cands(o):
        # never for the room shell: a hole cut in a wall or the floor behind a gap shows the void
        # past the room (and leaks the bake's light out); only flush contacts go there
        if pocket <= 0 or o.get("atlas") == "shell":
            return None
        return candidates(o, reach)

    def frame(f):
        e = max(f.edges, key=lambda e: e.calc_length())
        t1 = (e.verts[1].co - e.verts[0].co).normalized()
        return t1, f.normal.cross(t1).normalized()

    def sizes(o):
        """(refine, grow) for an object: the shell keeps the coarse grid and the wide overlap (a
        crack in a wall or the floor shows the void); furniture and props use a finer grid and
        a 2 mm overlap, so the strips left at contact rims are thin."""
        return (refine, grow) if o.get("atlas") == "shell" else (refine_small, grow_small)

    def grid_points(f, mw, refine):
        """Points on a `refine` grid inside a large face (local -> world)."""
        t1, t2 = frame(f)
        poly = [(v.co.dot(t1), v.co.dot(t2)) for v in f.verts]
        x0, x1 = min(p[0] for p in poly), max(p[0] for p in poly)
        y0, y1 = min(p[1] for p in poly), max(p[1] for p in poly)
        if max(x1 - x0, y1 - y0) <= 2 * refine:
            return []
        base = f.verts[0].co - t1 * poly[0][0] - t2 * poly[0][1]
        out = []
        nx, ny = max(1, int((x1 - x0) / refine)), max(1, int((y1 - y0) / refine))
        for i in range(nx):
            x = x0 + (x1 - x0) * (i + 0.5) / nx
            for j in range(ny):
                y = y0 + (y1 - y0) * (j + 0.5) / ny
                inside = False
                for k in range(len(poly)):
                    (ax, ay), (bx, by) = poly[k - 1], poly[k]
                    if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
                        inside = not inside
                if inside:
                    out.append(mw @ (base + t1 * x + t2 * y))
        return out

    def judge(o, bm, faces, cands, pcands, dense=False):
        """face -> (covered test points, test points). Test points: the centre and the corners
        (pulled 10 % in); with dense, large faces also get a `refine` grid of points so a prop in
        the middle of a desk top is noticed."""
        mw = o.matrix_world
        n3 = mw.to_3x3().inverted().transposed()
        refine, grow = sizes(o)
        out = {}
        for f in faces:
            n = n3 @ f.normal
            if n.length < 1e-9:
                continue
            n.normalize()
            cl = f.calc_center_median()
            c = mw @ cl
            # corners pushed `grow` OUTSIDE the face: a face only goes when its cover reaches past
            # it on every side, so the hole is always tucked under the cover (no crack to see
            # through where the two meet)
            pts = [c] + [mw @ (v.co + (v.co - cl).normalized() * grow) for v in f.verts]
            extra = grid_points(f, mw, refine) if dense else []
            k = 0
            if extra:
                for p in pts + extra:
                    if covered(p, n, o.name, f.index, cands, pcands):
                        k += 1
                out[f] = (k, len(pts) + len(extra))
                continue
            for p in pts:
                if covered(p, n, o.name, f.index, cands, pcands):
                    k += 1
                elif k == 0 and p is not c:
                    break      # centre not covered and one corner open: partial at most
            out[f] = (k, len(pts))
        return out

    # look pass 8: deterministic element order. Sets of bmesh elements iterate in memory order, and
    # that order reached bisect_plane and dissolve_limit: two builds of the same sources gave
    # different topology (and so different light-map UVs and bake-cache keys)
    # The order is bmesh's own storage order (element indices after index_update): it follows the
    # sequence of operations, which is itself deterministic once every list is ordered this way
    # (geometric keys tie on duplicate vertices and coincident faces)
    def _kv(v):
        return v.index

    def _ke(e):
        return e.index

    def _kf(f):
        return f.index

    _cur_bm = [None]

    def _geom(faces_):
        return _ordered(faces_)

    def _ordered(faces_):
        b = _cur_bm[0]
        b.verts.index_update(); b.edges.index_update(); b.faces.index_update()
        faces_ = sorted(faces_, key=_kf)
        vs = sorted({x for g in faces_ for x in g.verts}, key=_kv)
        es = sorted({x for g in faces_ for x in g.edges}, key=_ke)
        return vs + es + faces_

    def _sorted_faces(it):
        _cur_bm[0].faces.index_update()
        return sorted(it, key=_kf)

    import time as _time
    _t0 = _time.time()
    _tj = 0.0
    _cut_t = {}
    # pass 1: find partly covered faces and cut them into a grid (this changes the meshes, so the
    # trees are rebuilt afterwards)
    refined = 0
    for o in targets:
        cands, pcands = candidates(o, pad), pocket_cands(o)
        bm = _bm.new()
        bm.from_mesh(o.data)
        _cur_bm[0] = bm
        lay = bm.faces.layers.int.get(_CUT) or bm.faces.layers.int.new(_CUT)   # before any face is held
        bm.faces.ensure_lookup_table()
        _tq = _time.time()
        part = [f for f, (k, n) in judge(o, bm, bm.faces, cands, pcands, dense=True).items() if 0 < k < n]
        _tj += _time.time() - _tq
        _tc = _time.time()
        if o.get("imported"):
            # look pass 8: imported models (lib/imported.py) are not cut into a grid: their dense,
            # layered meshes (upholstery shells) made thousands of partly covered faces; whole faces
            # that are fully covered still go in pass 2
            part = []
        if os.environ.get("ROOM_DEBUG_BURIED"):
            print("PARTIAL", o.name, len(part), "of", len(bm.faces))
        o_refine = sizes(o)[0]
        cut = 0
        # look pass 8 (bake speed): bisect_plane clears the tags of the WHOLE mesh on every call, so
        # cutting face by face (about 20 calls per face, 45,000 faces on the room shell) was quadratic:
        # 314 of the build stage's 390 s. Faces whose normal lies along a local axis (wall, floor
        # and ceiling cells, desk and shelf tops: most of them) are cut together by planes every
        # `refine` metres along the other two axes, a few hundred calls per object. Cells are still
        # at most `refine` across; only their alignment differs (a common grid, not each face
        # divided evenly). Other faces are cut one by one as before.
        axes = (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
        groups = {}
        rest = []
        for f in part:
            ax_n = next((i for i in range(3) if abs(f.normal[i]) > 0.999), None)
            if ax_n is None:
                rest.append(f)
            else:
                groups.setdefault(ax_n, []).append(f)
        for ax_n, fs in groups.items():
            faces = set(fs)
            first = True
            for ai in (i for i in range(3) if i != ax_n):
                ax = axes[ai]
                r = o_refine

                def ext(g, ai=ai):
                    vals = [v.co[ai] for v in g.verts]
                    return min(vals), max(vals)
                buckets = {}

                def enroll(g, after=None, ai=ai, buckets=buckets):
                    lo_v, hi_v = ext(g)
                    for k in range(int(math.ceil((lo_v + 1e-6) / r)), int(math.floor((hi_v - 1e-6) / r)) + 1):
                        if after is None or k > after:
                            buckets.setdefault(k, set()).add(g)
                for g in _sorted_faces(g for g in faces if g.is_valid):
                    lo_v, hi_v = ext(g)
                    # a face narrower than 2 x refine stays whole (as the per-face cut did), on the
                    # first axis; pieces of cut faces always take the second axis's planes
                    if first and hi_v - lo_v < 2 * r:
                        continue
                    enroll(g)
                for k in sorted(buckets):
                    d = k * r
                    hit = []
                    for g in _sorted_faces(buckets.pop(k, ())):
                        if g.is_valid:
                            lo_v, hi_v = ext(g)
                            if lo_v < d - 1e-6 and hi_v > d + 1e-6:
                                hit.append(g)
                    if not hit:
                        continue
                    geom = _geom(hit)
                    res = _bm.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=ax * d, plane_no=ax)
                    new = {g for x in res["geom_cut"] if isinstance(x, _bm.types.BMEdge) for g in x.link_faces}
                    new = _sorted_faces(g for g in new if g.is_valid and abs(g.normal[ax_n]) > 0.999)
                    for g in new:
                        if g not in faces:
                            faces.add(g)
                            enroll(g, after=k)
                first = False
                faces = {g for g in faces if g.is_valid}
            for g in faces:
                if g.is_valid:
                    g[lay] = 1
            cut += len(fs)
        for f in rest:
            if not f.is_valid:
                continue
            vs = [v.co.copy() for v in f.verts]
            nrm = f.normal.copy()
            e = max(f.edges, key=lambda e: e.calc_length())
            t1 = (e.verts[1].co - e.verts[0].co).normalized()
            t2 = nrm.cross(t1).normalized()
            faces = {f}
            for ax in (t1, t2):
                ds = [v.dot(ax) for v in vs]
                d0, d1 = min(ds), max(ds)
                steps = int((d1 - d0) / o_refine)
                if steps < 2:
                    continue
                for j in range(1, steps + 1):
                    d = d0 + (d1 - d0) * j / (steps + 1)
                    live = _sorted_faces(g for g in faces if g.is_valid)
                    if not live:
                        break
                    geom = _geom(live)
                    res = _bm.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=ax * d, plane_no=ax)
                    new = {g for x in res["geom_cut"] if isinstance(x, _bm.types.BMEdge) for g in x.link_faces}
                    faces = {g for g in live if g.is_valid} | {g for g in new if g.normal.dot(nrm) > 0.99}
            for g in faces:
                if g.is_valid:
                    g[lay] = 1
            cut += 1
        if cut:
            bm.to_mesh(o.data)
            o.data.update()
            refined += cut
        bm.free()
        _cut_t[o.name] = (round(_time.time() - _tc, 1), len(part))
    if refined:
        for o in targets:
            trees[o.name] = _world_tree(o)

    _t1 = _time.time()
    # pass 2: everything fully covered goes
    kills = {}
    for o in targets:
        cands, pcands = candidates(o, pad), pocket_cands(o)
        bm = _bm.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        dead = [f.index for f, (k, n) in judge(o, bm, bm.faces, cands, pcands).items() if k == n]
        bm.free()
        if dead:
            kills[o.name] = dead
    _t2 = _time.time()
    # delete, then merge what is left of the cut grids (and of the room's floor and wall grids)
    # back into large flat polygons: the grids were only needed to find the covered cells
    merged_before = merged_after = 0
    for o in targets:
        idx = kills.get(o.name, [])
        has_cut = _CUT in o.data.attributes
        grid = bool(o.get("rb_grid"))
        if not idx and not has_cut and not grid:
            continue
        bm = _bm.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        if idx:
            _bm.ops.delete(bm, geom=[bm.faces[i] for i in idx], context="FACES")
            loose = [v for v in bm.verts if not v.link_faces]
            _bm.ops.delete(bm, geom=loose, context="VERTS")
        lay = bm.faces.layers.int.get(_CUT)
        flat = [f for f in bm.faces if grid or (lay is not None and f[lay] == 1)]
        # look pass 6: an object tagged rb_no_merge keeps its cut grid. Merged, the cork of Luca's
        # board was ONE 167-corner polygon, the holes under the cards joined to its outline by
        # zero-width slits; the slits rasterised as dotted lines below the cards (review new defect 7)
        # Its cut cells stay, and every face left with more than four corners (a whole cell beside a
        # cut one carries the cut's corners on the shared edge) is fanned from its centre: left to
        # the exporter, such a face is triangulated across those corners and the T-junctions
        # crack open as the same dotted line
        if o.get("rb_no_merge"):
            flat = []
            ngons = [f for f in bm.faces if len(f.verts) > 4]
            if ngons:
                _bm.ops.poke(bm, faces=ngons)
        if flat:
            bm.verts.index_update(); bm.edges.index_update()
            fs = set(flat)
            edges = sorted((e for e in {e for f in flat for e in f.edges} if len(e.link_faces) == 2
                            and all(g in fs for g in e.link_faces)), key=_ke)
            verts = sorted({v for f in flat for v in f.verts}, key=_kv)
            n0 = len(bm.faces)
            _bm.ops.dissolve_limit(bm, angle_limit=math.radians(0.05), use_dissolve_boundaries=False,
                                   verts=verts, edges=edges, delimit={"MATERIAL", "SEAM", "UV"})
            merged_before += n0
            merged_after += len(bm.faces)
        if lay is not None:
            bm.faces.layers.int.remove(lay)
        bm.to_mesh(o.data)
        bm.free()
        o.data.update()
        if _CUT in o.data.attributes:
            o.data.attributes.remove(o.data.attributes[_CUT])
    _t3 = _time.time()
    slow = sorted(_cut_t.items(), key=lambda kv: -kv[1][0])[:6]
    C.log(f"buried faces timing: pass 1 {_t1 - _t0:.0f}s (judging {_tj:.0f}s, cutting {_t1 - _t0 - _tj:.0f}s; slowest "
          + ", ".join(f"{n} {t}s/{c} faces" for n, (t, c) in slow) + f"), pass 2 {_t2 - _t1:.0f}s, delete + merge {_t3 - _t2:.0f}s")
    n = sum(len(v) for v in kills.values())
    C.log(f"buried faces removed ({label}): {n} in {len(kills)} objects ({refined} partly covered faces cut "
          f"into a {refine * 100:.0f} cm grid (shell) / {refine_small * 100:.0f} cm (the rest); the remaining grid faces "
          f"merged {merged_before} -> {merged_after})")
    return {k: len(v) for k, v in kills.items()}


def meshes(objs):
    return [o for o in objs if o.type == "MESH"]


def check(objs, spec, label=None):
    """The prop judge (plan 5.3) on local-space geometry: size within 10 % of spec['size'],
    triangles within spec['tris'], normals consistent and outward."""
    ms = meshes(objs)
    lab = label or spec["id"]
    # screen quads are single open faces whose side is set (and asserted) by geo.screen_quad;
    # the open-part heuristic in check_normals cannot judge a lone quad
    solid = [o for o in ms if not o.get("screen")]
    out = [K.check_size(ms, spec["size"], spec.get("tol", 0.10), lab),
           K.check_tris(ms, spec["tris"], lab),
           K.check_normals(solid, lab, trust_open={o.name for o in solid if o.get("imported")})]
    names = {o.name for o in objs}
    if spec["id"] not in names:
        out.append(K.check_value(f"main[{lab}]", False, f"no object named exactly {spec['id']!r}"))
    bad = [o.name for o in objs if o.get("prop") != spec["id"]]
    if bad:
        out.append(K.check_value(f"tags[{lab}]", False, f"objects without prop={spec['id']!r}: {bad}"))
    for part in spec.get("parts", ()):
        if part not in names:
            out.append(K.check_value(f"parts[{lab}]", False, f"named part {part!r} missing"))
    return all(r.ok for r in out)


def check_placed(objs, label):
    ms = [o for o in meshes(objs) if not _in_pivot_subtree(o)]
    if not ms:
        return True
    return K.check_transforms(ms, label).ok
