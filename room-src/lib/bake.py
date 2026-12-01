"""Light-map UV2 atlases, Cycles bakes, denoise, web encoding, manifest, reference stills.

Run every script that calls bake_lightmap or render_still under the GPU lock:
    flock /tmp/room-gpu.lock /usr/bin/blender -b -P <script.py>

Public API
  setup_cycles(samples=256, *, device='AUTO')         -> 'OPTIX' | 'CUDA' | 'HIP' | 'CPU'
  unwrap_lightmap(atlas, size, *, margin_px=None, angle_deg=66) -> dict report
  bake_lightmap(atlas, state='on', *, samples=256, denoise=True, stitch=True) -> BakeResult
  encode_lightmap(result, *, out_dir=BAKE_DIR, fmt='avif', quality=90) -> manifest entry
  write_manifest(entries, path=BAKE_DIR/'manifest.json')            merges by atlas id + state
  render_still(camera, path, width, height, samples, *, exposure=1.0) -> {'exr','png','seconds'}

What the bake stores (L): Cycles DIFFUSE, Direct + Indirect, no Color = outgoing radiance
per unit albedo. A surface shows albedo * L; three.js irradiance is E = pi * L.
"""
from __future__ import annotations

import json
import math
import os
import resource
import shutil
import subprocess
import time
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from . import common as C
from . import lmcodec
from . import materials as M

_SIZES = "lm_atlas_size"      # scene id-prop {atlas: size}   (stripped at export)
_MARGINS = "lm_atlas_margin"  # scene id-prop {atlas: margin px}
LMCODEC = Path(lmcodec.__file__).resolve()


def _scene():
    return bpy.context.scene


def _system_python():
    return C.helper_python()


def _peak_rss_mb():
    import sys
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss      # KiB on Linux, bytes on macOS
    return rss / (1024.0 * 1024.0) if sys.platform == "darwin" else rss / 1024.0


# ----------------------------------------------------------------------------- device

def setup_cycles(samples=256, *, device="AUTO"):
    """Cycles on the best GPU backend: OPTIX, then CUDA, then HIP, then METAL (macOS); CPU with
    a warning. Returns the backend used."""
    s = _scene()
    s.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    order = ["OPTIX", "CUDA", "HIP", "METAL"] if device == "AUTO" else [device]
    chosen = "CPU"
    for kind in order:
        if kind == "CPU":
            break
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.refresh_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            chosen = kind
            break
    if chosen == "CPU":
        try:
            prefs.compute_device_type = "NONE"
        except TypeError:
            pass
        s.cycles.device = "CPU"
        if device != "CPU":
            print("WARNING: no OPTIX/CUDA/HIP/METAL GPU available to this Blender build; Cycles falls back to CPU "
                  "(Fedora's /usr/bin/blender ships without CUDA/OptiX kernels).", flush=True)
    else:
        s.cycles.device = "GPU"
    s.cycles.samples = int(samples)
    s.cycles.use_adaptive_sampling = True
    s.cycles.denoising_use_gpu = chosen != "CPU"
    s.cycles.caustics_reflective = False
    s.cycles.caustics_refractive = False
    s.cycles.sample_clamp_indirect = 10.0
    s.cycles.diffuse_bounces = 6
    s["lm_device"] = chosen
    C.log(f"cycles device: {chosen}")
    return chosen


# ----------------------------------------------------------------------------- UV2

def _ensure_uv_layers(o):
    me = o.data
    names = [l.name for l in me.uv_layers]
    if not names:
        C._box_project_uv0(me)
        names = [C.UV0]
    if C.LM_UV in names:
        if names.index(C.LM_UV) != 1:
            raise RuntimeError(f"{o.name}: light-map UV must be the second UV layer, found {names}")
    else:
        if len(names) != 1:
            raise RuntimeError(f"{o.name}: expected one UV layer before adding '{C.LM_UV}', found {names}")
        me.uv_layers.new(name=C.LM_UV)
    me.uv_layers.active = me.uv_layers[C.LM_UV]


def _mesh_areas(o):
    """(world surface area m^2, light-map UV area)."""
    me = o.data
    mw = o.matrix_world
    uv = me.uv_layers[C.LM_UV].data
    wa = ua = 0.0
    me.calc_loop_triangles()
    for t in me.loop_triangles:
        a, b, c = (mw @ me.vertices[i].co for i in t.vertices)
        wa += (b - a).cross(c - a).length / 2
        p, q, r = (uv[li].uv for li in t.loops)
        ua += abs((q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y)) / 2
    return wa, ua


def _uv_islands(bm, uvl):
    """Faces grouped into UV islands (connected through edges whose two loops agree in UV)."""
    seen, out = set(), []
    for f0 in bm.faces:
        if f0.index in seen:
            continue
        seen.add(f0.index)
        isl, stack = [], [f0]
        while stack:
            f = stack.pop()
            isl.append(f)
            for l in f.loops:
                e = l.edge
                for l2 in e.link_loops:
                    g = l2.face
                    if g.index in seen or g is f:
                        continue
                    # l runs a->b, l2 on the other face runs b->a: compare both ends
                    a, b = l[uvl].uv, l.link_loop_next[uvl].uv
                    c, d = l2[uvl].uv, l2.link_loop_next[uvl].uv
                    if l2.vert is l.vert:
                        same = (a - c).length < 1e-6 and (b - d).length < 1e-6
                    else:
                        same = (a - d).length < 1e-6 and (b - c).length < 1e-6
                    if same:
                        seen.add(g.index)
                        stack.append(g)
        out.append(isl)
    return out


def _tri_cells(tri, x0, y0, cell, res):
    """Grid cells (res x res over the island box) whose centres lie strictly inside a UV triangle."""
    (ax, ay), (bx, by), (cx, cy) = tri
    det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if abs(det) < 1e-14:
        return []
    i0 = max(0, int((min(ax, bx, cx) - x0) / cell)); i1 = min(res - 1, int((max(ax, bx, cx) - x0) / cell))
    j0 = max(0, int((min(ay, by, cy) - y0) / cell)); j1 = min(res - 1, int((max(ay, by, cy) - y0) / cell))
    out = []
    for j in range(j0, j1 + 1):
        py = y0 + (j + 0.5) * cell
        for i in range(i0, i1 + 1):
            px = x0 + (i + 0.5) * cell
            w1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det
            w2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det
            if w1 > 1e-9 and w2 > 1e-9 and 1 - w1 - w2 > 1e-9:
                out.append(j * res + i)
    return out


def _split_folded_islands(bm, uvl, res=96, only=None):
    """Smart UV Project folds an island over itself when a run of similar normals curls round
    (a helix, a coiled cord): those texels would receive two surfaces' light. Split such islands
    greedily (breadth first) into chunks that do not overlap, and move each extra chunk away so
    the packer treats it as its own island. With `only` (face indices), just the islands holding
    one of those faces are examined. Returns the number of islands split; the indices of the faces
    in split islands are added to `handled` when given."""
    split = 0
    for isl in _uv_islands(bm, uvl):
        if only is not None:
            if not any(f.index in only for f in isl):
                continue
        elif len(isl) < 3:
            continue
        us = [l[uvl].uv for f in isl for l in f.loops]
        x0 = min(u.x for u in us); y0 = min(u.y for u in us)
        span = max(max(u.x for u in us) - x0, max(u.y for u in us) - y0, 1e-9)
        cell = span / res
        tris = {}
        for f in isl:
            uv = [l[uvl].uv for l in f.loops]
            cells = []
            for k in range(1, len(uv) - 1):
                cells += _tri_cells(((uv[0].x, uv[0].y), (uv[k].x, uv[k].y), (uv[k + 1].x, uv[k + 1].y)), x0, y0, cell, res)
            tris[f] = list(set(cells))     # a concave n-gon's fan may cover a cell twice itself
        occ = {}
        folded = False
        for f, cells in tris.items():
            for c in cells:
                if c in occ:
                    folded = True
                    break
                occ[c] = 1
            if folded:
                break
        # faces whose UV winding is opposite to the island's (slivers folded at the angle limit)
        signed = {}
        for f in isl:
            uv = [l[uvl].uv for l in f.loops]
            signed[f] = sum(uv[i].x * uv[i - 1].y - uv[i - 1].x * uv[i].y for i in range(len(uv)))
        tot = sum(signed.values())
        flipped = [f for f, a in signed.items() if a * tot < 0 and abs(a) > 1e-14]
        if not folded and not flipped:
            continue
        if not folded:
            for k, f in enumerate(flipped, start=1):
                for l in f.loops:
                    l[uvl].uv.x += 3.0 * k
            split += 1
            continue
        # greedy BFS chunks
        inisl = set(isl)
        chunk_of = {}
        chunks = []
        for start in isl:
            if start in chunk_of:
                continue
            occ = set()
            members = []
            queue = [start]
            chunk_of[start] = len(chunks)
            while queue:
                f = queue.pop(0)
                cells = tris[f]
                if any(c in occ for c in cells):
                    del chunk_of[f]
                    continue
                occ.update(cells)
                members.append(f)
                for e in f.edges:
                    for g in e.link_faces:
                        if g in inisl and g not in chunk_of:
                            chunk_of[g] = len(chunks)
                            queue.append(g)
            chunks.append(members)
        for k, members in enumerate(chunks[1:], start=1):
            # every loop of a chunk moves; loops of faces outside the chunk keep their UV, so the
            # chunk's border edges stop matching and it becomes its own island
            for f in members:
                for l in f.loops:
                    l[uvl].uv.x += 3.0 * k
        if len(chunks) > 1:
            split += 1
            _split_folded_islands.handled.update(f.index for f in isl)
    return split


_split_folded_islands.handled = set()


def _overlapping_faces(objs, size):
    """{object: face indices} of faces whose light-map triangles share a texel centre with
    another face (edit-mode meshes; same raster rule as checks.check_uv2)."""
    owner = np.full((size, size), -1, np.int64)
    stamp = np.full((size, size), -1, np.int64)
    tri_id = 0
    ids = []
    bad = set()
    eps = 1e-7
    for o in objs:
        bm = bmesh.from_edit_mesh(o.data); uvl = bm.loops.layers.uv[C.LM_UV]
        bm.faces.ensure_lookup_table()
        base = len(ids)
        ids += [(o, f.index) for f in bm.faces]
        for tri in bm.calc_loop_triangles():
            q = np.array([l[uvl].uv[:] for l in tri], np.float64) * size - 0.5
            x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int)
            x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, size - 1), min(y1, size - 1)
            if x1 < x0 or y1 < y0:
                continue
            (ax, ay), (bx, by), (cx, cy) = q
            area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
            if abs(area) < 1e-12:
                continue
            xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            sg = 1.0 if area > 0 else -1.0
            w0 = sg * ((bx - xs) * (cy - ys) - (cx - xs) * (by - ys))
            w1 = sg * ((cx - xs) * (ay - ys) - (ax - xs) * (cy - ys))
            w2 = sg * ((ax - xs) * (by - ys) - (bx - xs) * (ay - ys))
            inside = (w0 > eps) & (w1 > eps) & (w2 > eps)
            if not inside.any():
                continue
            yy, xx = ys[inside], xs[inside]
            me = base + tri[0].face.index
            prev = owner[yy, xx]
            clash = (prev >= 0) & (prev != me)
            if clash.any():
                bad.add(me)
                bad.update(int(v) for v in np.unique(prev[clash]))
            if ((prev == me) & (stamp[yy, xx] != tri_id)).any():
                bad.add(me)           # the face's own triangles overlap: a twisted UV polygon
            owner[yy, xx] = np.where(prev >= 0, prev, me)
            stamp[yy, xx] = np.where(prev >= 0, stamp[yy, xx], tri_id)
            tri_id += 1
    out = {}
    for i in bad:
        o, fi = ids[i]
        out.setdefault(o, set()).add(fi)
    return out


def _fit_unit(bms, margin):
    """Uniformly scale and move all light-map UVs into [margin, 1 - margin] (the packer can leave
    an island a few texels past the tile edge)."""
    lo, hi = [1e9, 1e9], [-1e9, -1e9]
    for bm, uvl in bms.values():
        for f in bm.faces:
            for l in f.loops:
                u, v = l[uvl].uv
                lo = [min(lo[0], u), min(lo[1], v)]; hi = [max(hi[0], u), max(hi[1], v)]
    if lo[0] >= margin and lo[1] >= margin and hi[0] <= 1 - margin and hi[1] <= 1 - margin:
        return 1.0
    span = max(hi[0] - lo[0], hi[1] - lo[1])
    k = min(1.0, (1 - 2 * margin) / span)
    ox = margin - lo[0] * k if (lo[0] < margin or hi[0] * k > 1 - margin) else 0.0
    oy = margin - lo[1] * k if (lo[1] < margin or hi[1] * k > 1 - margin) else 0.0
    for bm, uvl in bms.values():
        for f in bm.faces:
            for l in f.loops:
                u, v = l[uvl].uv
                l[uvl].uv = (u * k + ox, v * k + oy)
    return k


def _bands(faces, uvl, max_uv):
    us = [l[uvl].uv for f in faces for l in f.loops]
    lo = (min(u.x for u in us), min(u.y for u in us))
    ext = (max(u.x for u in us) - lo[0], max(u.y for u in us) - lo[1])
    if len(faces) < 2 or max(ext) <= max_uv:
        return [faces]
    ax = 0 if ext[0] >= ext[1] else 1
    nb = int(math.ceil(ext[ax] / max_uv))
    w = ext[ax] / nb
    bands = [[] for _ in range(nb)]
    for f in faces:
        c = sum(l[uvl].uv[ax] for l in f.loops) / len(f.loops)
        bands[min(nb - 1, int((c - lo[ax]) / w))].append(f)
    bands = [b for b in bands if b]
    if len(bands) == 1:
        return bands
    out = []
    for b in bands:
        out += _bands(b, uvl, max_uv)
    return out


def _split_long_islands(bm, uvl, max_uv):
    """Cut UV islands longer than max_uv into bands (along face boundaries), each moved away so
    the packer treats it as its own island. Returns the number of islands cut."""
    n = 0
    for isl in _uv_islands(bm, uvl):
        parts = _bands(isl, uvl, max_uv)
        if len(parts) < 2:
            continue
        for k, part in enumerate(parts[1:], start=1):
            for f in part:
                for l in f.loops:
                    l[uvl].uv.y += 3.0 * k
        n += 1
    return n


def unwrap_lightmap(atlas, size, *, margin_px=None, angle_deg=66.0, max_island_m=2.0):
    """Give every mesh tagged atlas=<atlas> a light-map UV (layer 'lightmap', TEXCOORD_1) and
    pack them all into ONE square atlas of `size` texels with `margin_px` texels between islands.
    Texel density is uniform in world space, times each object's lm_density tag.
    Returns a report with the achieved texels per metre per object."""
    C.sync()
    s = _scene()
    objs = C.objects_in_atlas(atlas)
    if not objs:
        raise ValueError(f"no meshes tagged atlas={atlas!r}")
    if size not in (256, 512, 1024, 2048, 4096):
        raise ValueError("atlas size must be a power of two from 256 to 4096")
    margin_px = int(margin_px or max(4, size // 256))
    for o in objs:
        sc = o.matrix_world.to_scale()
        if any(abs(v - 1) > 1e-4 for v in sc):
            raise ValueError(f"{o.name}: apply scale before unwrapping (common.apply_transforms)")
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in s.objects:
        o.select_set(False)
    for o in objs:
        o.hide_set(False)
        o.select_set(True)
        _ensure_uv_layers(o)
    bpy.context.view_layer.objects.active = objs[0]
    s.tool_settings.use_uv_select_sync = True
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.reveal()
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle_deg), island_margin=0.0, area_weight=0.0,
                             correct_aspect=False, scale_to_bounds=False, margin_method="SCALED",
                             rotate_method="AXIS_ALIGNED_Y")
    folded = 0
    for o in objs:
        bm = bmesh.from_edit_mesh(o.data)
        n = _split_folded_islands(bm, bm.loops.layers.uv[C.LM_UV])
        if n:
            folded += n
            bmesh.update_edit_mesh(o.data)
    bpy.ops.uv.average_islands_scale(scale_uv=False, shear=False)
    # per-object density multiplier, then bring everything back inside the 0-1 tile
    bms = {}
    ratios = []
    isls = {}
    for o in objs:
        bm = bmesh.from_edit_mesh(o.data)
        uvl = bm.loops.layers.uv[C.LM_UV]
        isls[o] = _uv_islands(bm, uvl)
        for isl in isls[o]:
            wa = sum(f.calc_area() for f in isl)
            ua = sum(abs(sum(u[i].x * u[i - 1].y - u[i - 1].x * u[i].y for i in range(len(u)))) / 2
                     for u in ([l[uvl].uv for l in f.loops] for f in isl))
            if wa > 1e-8 and ua > 0:
                ratios.append(math.sqrt(ua / wa))
        bms[o] = (bm, uvl)
    # UV units per metre after average_islands_scale (the median island: a degenerate island,
    # all faces seen edge-on, gets blown up by that operator and must not set the scale)
    per_m = float(np.median(ratios)) if ratios else 1.0
    # ...and clamp such blown-up islands back to their real size
    clamped = 0
    for o, (bm, uvl) in bms.items():
        for isl in isls[o]:
            vs = [v.co for f in isl for v in f.verts]
            dw = (Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
                  - Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))).length
            us = [l[uvl].uv for f in isl for l in f.loops]
            lo_u = Vector((min(u.x for u in us), min(u.y for u in us)))
            du = (Vector((max(u.x for u in us), max(u.y for u in us))) - lo_u).length
            if du > 1.5 * dw * per_m + 1e-9:
                k = dw * per_m / du
                for f in isl:
                    for l in f.loops:
                        l[uvl].uv = lo_u + (l[uvl].uv - lo_u) * k
                clamped += 1
    # long islands (a skirting top running round a corner, a whole floor) set the packer's scale
    # and leave most of the atlas empty: cut them into bands no longer than max_island_m
    banded = 0
    lo, hi = [1e9, 1e9], [-1e9, -1e9]
    for o, (bm, uvl) in bms.items():
        d = float(o.get("lm_density", 1.0))
        for f in bm.faces:
            for l in f.loops:
                if d != 1.0:
                    l[uvl].uv *= d
        banded += _split_long_islands(bm, uvl, max_island_m * per_m)
        for f in bm.faces:
            for l in f.loops:
                u, v = l[uvl].uv
                lo = [min(lo[0], u), min(lo[1], v)]
                hi = [max(hi[0], u), max(hi[1], v)]
    def normalise_and_pack():
        lo, hi = [1e9, 1e9], [-1e9, -1e9]
        for o in objs:
            bm = bmesh.from_edit_mesh(o.data); uvl = bm.loops.layers.uv[C.LM_UV]
            for f in bm.faces:
                for l in f.loops:
                    u, v = l[uvl].uv
                    lo = [min(lo[0], u), min(lo[1], v)]; hi = [max(hi[0], u), max(hi[1], v)]
        span = max(hi[0] - lo[0], hi[1] - lo[1], 1e-9)
        for o in objs:
            bm = bmesh.from_edit_mesh(o.data); uvl = bm.loops.layers.uv[C.LM_UV]
            for f in bm.faces:
                for l in f.loops:
                    u, v = l[uvl].uv
                    l[uvl].uv = ((u - lo[0]) / span, (v - lo[1]) / span)
            bmesh.update_edit_mesh(o.data)
        bpy.ops.uv.pack_islands(udim_source="CLOSEST_UDIM", rotate=True, rotate_method="CARDINAL", scale=True,
                                merge_overlap=False, margin_method="FRACTION", margin=margin_px / size,
                                pin=False, shape_method=os.environ.get("ROOM_PACK_SHAPE", "CONCAVE"))
        fit = _fit_unit({o: (lambda bm: (bm, bm.loops.layers.uv[C.LM_UV]))(bmesh.from_edit_mesh(o.data))
                         for o in objs}, 0.5 * margin_px / size)
        for o in objs:
            bmesh.update_edit_mesh(o.data)
        return fit

    fit = normalise_and_pack()
    # texels claimed by two faces (folds the island split missed, slivers): move those faces
    # into islands of their own and pack again
    repaired = 0
    for it in range(14):      # look pass 6: 6 -> 14 (a repack can open a new overlap; furniture needed 7)
        bad = _overlapping_faces(objs, size)
        if not bad:
            break
        C.log(f"unwrap {atlas}: pass {it + 1}, {sum(len(v) for v in bad.values())} faces share texels: "
              + ", ".join(f"{o.name} {len(v)}" for o, v in bad.items()))
        k = 0
        wa = ua = 0.0
        for o in objs:
            bm = bmesh.from_edit_mesh(o.data); uvl = bm.loops.layers.uv[C.LM_UV]
            for f in bm.faces:
                uv = [l[uvl].uv for l in f.loops]
                wa += f.calc_area() * float(o.get("lm_density", 1.0)) ** 2
                ua += abs(sum(uv[i].x * uv[i - 1].y - uv[i - 1].x * uv[i].y for i in range(len(uv)))) / 2
        per_m = math.sqrt(ua / wa) if wa > 0 else 1.0
        for o, idxs in bad.items():
            bm = bmesh.from_edit_mesh(o.data); uvl = bm.loops.layers.uv[C.LM_UV]
            bm.faces.ensure_lookup_table()
            # a fold finer than the first search: split the island again at a finer grid
            _split_folded_islands.handled = set()
            _split_folded_islands(bm, uvl, res=512, only=set(idxs))
            idxs = set(idxs) - _split_folded_islands.handled
            sc = per_m * float(o.get("lm_density", 1.0))
            # the rest become islands of their own, flat on their own plane; polygons are split
            # into triangles first (a twisted quad stays twisted however it is projected)
            fs = [bm.faces[i] for i in sorted(idxs)]
            polys = [f for f in fs if len(f.verts) > 3]
            if polys:
                fs = [f for f in fs if len(f.verts) == 3] + list(
                    bmesh.ops.triangulate(bm, faces=polys, quad_method="BEAUTY", ngon_method="BEAUTY")["faces"])
            for f in fs:
                k += 1
                f.normal_update()
                n = f.normal
                t1 = (f.verts[1].co - f.verts[0].co)
                t1 = (t1 - n * t1.dot(n)).normalized() if t1.length > 1e-12 else n.orthogonal().normalized()
                t2 = n.cross(t1)
                o0 = f.verts[0].co
                for l in f.loops:
                    d = l.vert.co - o0
                    l[uvl].uv = (3.0 * k + d.dot(t1) * sc, d.dot(t2) * sc)
            bmesh.update_edit_mesh(o.data)
        repaired += k
        fit = normalise_and_pack()
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        o.select_set(False)
    sizes = dict(s.get(_SIZES, {})); sizes[atlas] = size; s[_SIZES] = sizes
    margins = dict(s.get(_MARGINS, {})); margins[atlas] = margin_px; s[_MARGINS] = margins
    report = {"atlas": atlas, "size": size, "margin_px": margin_px, "objects": {}}
    tot_w = tot_u = 0.0
    for o in objs:
        wa, ua = _mesh_areas(o)
        tot_w += wa; tot_u += ua
        uvs = [d.uv for d in o.data.uv_layers[C.LM_UV].data]
        report["objects"][o.name] = {"area_m2": round(wa, 4), "uv_area": round(ua, 5),
                                     "texels_per_m": round(size * math.sqrt(ua / wa), 1) if wa > 0 else 0,
                                     "density": float(o.get("lm_density", 1.0)),
                                     "uv_bbox": [round(min(u.x for u in uvs), 5), round(min(u.y for u in uvs), 5),
                                                 round(max(u.x for u in uvs), 5), round(max(u.y for u in uvs), 5)]}
    report["uv_fill"] = round(tot_u, 4)
    report["texels_per_m"] = round(size * math.sqrt(tot_u / tot_w), 1) if tot_w else 0
    report["folded_islands_split"] = folded
    report["long_islands_cut"] = banded
    report["blown_islands_clamped"] = clamped
    report["overlap_faces_moved"] = repaired
    report["fit_scale"] = round(fit, 4)
    C.log(f"unwrap {atlas}: {len(objs)} objects, {size}px, margin {margin_px}px, "
          f"fill {tot_u:.1%}, {report['texels_per_m']} texels/m at density 1, {folded} folded islands split, {banded} long islands cut, {repaired} overlapping faces moved, "
          f"fit x{fit:.3f}")
    return report


# ----------------------------------------------------------------------------- bake

@dataclass
class BakeResult:
    atlas: str
    state: str
    size: int
    samples: int
    device: str
    exr: str            # denoised, filled float master (half EXR)
    npz: str            # same data for the encoder: L (float16, rows bottom-first) + mask
    raw_exr: str        # noisy bake before denoise
    bake_seconds: float
    denoise_seconds: float
    nonfinite_texels: int
    black_share: float  # share of island texels that are black or NaN after denoise
    island_texels: int
    peak_rss_mb: float
    seams: dict = None  # lmcodec.stitch report: pairs, texels, step before/after (stops)
    unlit_texels: int = 0   # island texels with no light after denoising (filled from neighbours)

    def as_dict(self):
        return asdict(self)


def _principled(mat):
    if mat is None or mat.node_tree is None:
        return None
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


# Live meshes without emission (window glass, screen glass) never block light, in bakes and in
# reference renders alike: Cycles' refractive glass would stop the sky's shadow rays (refractive
# caustics are off), while the real room is lit through the window.
_PASS_LIGHT = ("visible_diffuse", "visible_transmission", "visible_shadow", "visible_volume_scatter")


def _passive_live(s):
    return [o for o in s.objects if o.type == "MESH" and o.get("live") and not o.hide_render
            and not any(M.is_emissive(m) for m in o.data.materials)]


@contextmanager
def _bake_overrides(state, objs, img):
    """Temporarily: lights/emitters not in `state` off; metals and transmission treated as
    diffuse; live non-emissive meshes (glass) invisible to light; bake target node active."""
    s = _scene()
    undo = []  # (obj, attr, old)

    def setv(owner, attr, value):
        undo.append((owner, attr, getattr(owner, attr)))
        setattr(owner, attr, value)

    nodes = []
    try:
        for o in s.objects:
            st = o.get("states")
            if st is None:
                continue
            on = state in str(st).split(",")
            if o.type == "LIGHT" and not on:
                setv(o, "hide_render", True)
            elif o.type == "MESH" and not on:
                for m in o.data.materials:
                    p = _principled(m)
                    if p is not None:
                        setv(p.inputs["Emission Strength"], "default_value", 0.0)
        used = {m for o in s.objects if o.type == "MESH" and not o.hide_render for m in o.data.materials if m}
        for m in used:
            p = _principled(m)
            if p is None:
                continue
            for k in ("Metallic", "Transmission Weight"):
                if p.inputs[k].default_value != 0.0:
                    setv(p.inputs[k], "default_value", 0.0)
        for o in _passive_live(s):
            for a in _PASS_LIGHT + ("visible_glossy",):
                setv(o, a, False)
        for m in {m for o in objs for m in o.data.materials}:
            n = m.node_tree.nodes.new("ShaderNodeTexImage")
            n.name = "_lm_bake"
            n.image = img
            undo.append((m.node_tree.nodes, "active", m.node_tree.nodes.active))
            m.node_tree.nodes.active = n
            nodes.append((m, n))
        yield
    finally:
        for owner, attr, old in reversed(undo):
            setattr(owner, attr, old)
        for m, n in nodes:
            m.node_tree.nodes.remove(n)


def _pixels(img):
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)


def _save_exr(rgb, path, half=True):
    """Write HxWx3 float (rows bottom-first) as EXR via a Blender image."""
    h, w = rgb.shape[:2]
    img = bpy.data.images.new("_exr_out", w, h, alpha=True, float_buffer=True)
    rgba = np.concatenate([rgb.astype(np.float32), np.ones((h, w, 1), np.float32)], -1)
    img.pixels.foreach_set(rgba.ravel())
    s = _scene()
    ims = s.render.image_settings
    keep = (ims.file_format, ims.color_depth, ims.exr_codec, ims.color_mode)
    ims.file_format = "OPEN_EXR"; ims.color_depth = "16" if half else "32"; ims.exr_codec = "ZIP"; ims.color_mode = "RGB"
    try:
        img.save_render(str(path), scene=s)
    finally:
        ims.file_format, ims.color_depth, ims.exr_codec, ims.color_mode = keep
        bpy.data.images.remove(img)
    return Path(path)


def _load_exr(path):
    img = bpy.data.images.load(str(path), check_existing=False)
    try:
        return _pixels(img)[..., :3].copy()
    finally:
        bpy.data.images.remove(img)


def _set_menu(sock, label):
    try:
        sock.default_value = label
    except (TypeError, ValueError):
        pass


def _oidn(rgb, work_dir):
    """Denoise HxWx3 float with OpenImageDenoise through a compositor node group rendered in
    a throwaway empty scene (no path tracing happens)."""
    h, w = rgb.shape[:2]
    tmp = Path(work_dir) / "_denoise_tmp.exr"
    src = bpy.data.images.new("_dn_src", w, h, alpha=True, float_buffer=True)
    src.pixels.foreach_set(np.concatenate([rgb.astype(np.float32), np.ones((h, w, 1), np.float32)], -1).ravel())
    sc = bpy.data.scenes.new("_denoise")
    ng = bpy.data.node_groups.new("_denoise", "CompositorNodeTree")
    try:
        ng.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        ni = ng.nodes.new("CompositorNodeImage"); ni.image = src
        nd = ng.nodes.new("CompositorNodeDenoise")
        nd.inputs["HDR"].default_value = True
        _set_menu(nd.inputs["Prefilter"], "Accurate")
        _set_menu(nd.inputs["Quality"], "High")
        no = ng.nodes.new("NodeGroupOutput")
        ng.links.new(ni.outputs["Image"], nd.inputs["Image"])
        ng.links.new(nd.outputs["Image"], no.inputs[0])
        sc.compositing_node_group = ng
        r = sc.render
        r.engine = "CYCLES"
        sc.cycles.samples = 1
        r.use_compositing = True
        r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
        r.image_settings.file_format = "OPEN_EXR"
        r.image_settings.color_depth = "32"
        r.image_settings.color_mode = "RGB"
        r.filepath = str(tmp)
        try:
            r.compositor_denoise_final_quality = "HIGH"
            r.compositor_denoise_device = os.environ.get("ROOM_OIDN_DEVICE", "AUTO")
        except (TypeError, AttributeError):
            pass
        bpy.ops.render.render(write_still=True, scene=sc.name)
        out = _load_exr(tmp)
    finally:
        bpy.data.scenes.remove(sc)
        bpy.data.node_groups.remove(ng)
        bpy.data.images.remove(src)
        tmp.unlink(missing_ok=True)
    return out


def _side_depth(u0, u1, fuv, size):
    """How far (texels) a face reaches from its seam edge into its island."""
    d = u1 - u0
    if d.length < 1e-12:
        return 0.0
    perp = Vector((-d.y, d.x)).normalized()
    return max(abs((p - u0).dot(perp)) for p in fuv) * size


def _seam_pairs(objs, size, min_depth=1.5):
    """Texel-space sample pairs (xa, ya, xb, yb) along every smooth UV2 seam, 2 per texel.
    Seams where a face on either side is thinner than min_depth texels (bevel strips, thin
    edges) are left out: their light is a blend of neighbouring texels anyway, and pulling the
    margins to match them only darkens the margins."""
    out = []
    for o in objs:
        for sd in C.lightmap_seams(o):
            (a0, a1, fa), (b0, b1, fb) = sd["a"], sd["b"]
            if _side_depth(a0, a1, fa, size) < min_depth or _side_depth(b0, b1, fb, size) < min_depth:
                continue
            n = max(2, math.ceil(2.0 * size * max((a1 - a0).length, (b1 - b0).length)))
            for i in range(n):
                t = (i + 0.5) / n
                pa, pb = a0.lerp(a1, t), b0.lerp(b1, t)
                out.append((pa.x * size - 0.5, pa.y * size - 0.5, pb.x * size - 0.5, pb.y * size - 0.5))
    return np.array(out, np.float64).reshape(-1, 4)


def bake_lightmap(atlas, state="on", *, samples=256, denoise=True, stitch=True, out_dir=None, adaptive=None,
                  adaptive_min=0):
    """Bake lighting only (direct + indirect diffuse, no albedo) for every mesh in `atlas`
    with the lights and emitters of light state `state`. Writes .work/bake/<atlas>.<state>.exr
    (denoised and filled) and .npz. Call unwrap_lightmap first.
    stitch: least-squares seam stitching (lmcodec.stitch) so the light map interpolates to the
    same value on both sides of every smooth UV2 seam (C.lightmap_seams).
    adaptive: None (every texel gets every sample, the default) or a noise threshold for Cycles'
    adaptive sampling, with adaptive_min samples per texel at least (0 = Cycles' automatic)."""
    s = _scene()
    sizes = s.get(_SIZES, {})
    if atlas not in sizes:
        raise RuntimeError(f"atlas {atlas!r} has no UV2 yet: call unwrap_lightmap first")
    size = int(sizes[atlas]); margin = int(s.get(_MARGINS, {}).get(atlas, 4))
    objs = C.objects_in_atlas(atlas)
    for o in objs:
        names = [l.name for l in o.data.uv_layers]
        if names[1:2] != [C.LM_UV]:
            raise RuntimeError(f"{o.name}: missing light-map UV (re-run unwrap_lightmap after adding objects)")
        if not o.data.materials or any(m is None for m in o.data.materials):
            raise ValueError(f"{o.name}: every slot needs a material to bake")
        bad = [m.name for m in o.data.materials if M.is_emissive(m)]
        if bad:
            raise ValueError(f"{o.name}: emissive material {bad} in atlas {atlas!r}; emissive meshes must be live")
    out_dir = Path(out_dir or C.WORK / "bake"); out_dir.mkdir(parents=True, exist_ok=True)
    device = str(s.get("lm_device") or setup_cycles(samples))
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in s.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    s.render.bake.margin = 0
    s.render.bake.use_clear = False
    # GPU first; if the card runs out of memory (4 GB) or returns an empty bake, the same atlas
    # again with 512 px tiles, then on CPU. The next atlas starts on the GPU again.
    tries = [(device, None)] if device == "CPU" else [(device, None), (device, 512), ("CPU", None)]
    keep_tile = (s.cycles.use_auto_tile, s.cycles.tile_size)
    # Every texel gets every sample: adaptive sampling stops dim, indirect-lit texels early and
    # OIDN turns what is left into blotches (shell.on at 1024 spp vs a 4096 spp reference: mean
    # error 3.4% adaptive, 1.9% without; the wall under the certificate showed it).
    keep_adaptive = s.cycles.use_adaptive_sampling
    px = None
    for dev, tile in tries:
        if dev == "CPU" and device != "CPU":
            setup_cycles(samples, device="CPU")
        s.cycles.samples = int(samples)
        s.cycles.use_adaptive_sampling = adaptive is not None
        if adaptive is not None:
            s.cycles.adaptive_threshold = float(adaptive)
            s.cycles.adaptive_min_samples = int(adaptive_min)
        if tile:
            s.cycles.use_auto_tile, s.cycles.tile_size = True, tile
        img = bpy.data.images.new(f"_lm_{atlas}_{state}", size, size, alpha=True, float_buffer=True)
        img.generated_color = (0.0, 0.0, 0.0, 0.0)
        C.log(f"bake {atlas}.{state}: {len(objs)} objects, {size}px, {samples} spp on {dev}"
              + (f", {tile} px tiles" if tile else ""))
        err = None
        try:
            with _bake_overrides(state, objs, img):
                t0 = time.time()
                bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer=C.LM_UV, margin=0,
                                    use_clear=False, target="IMAGE_TEXTURES", save_mode="INTERNAL")
                bake_s = time.time() - t0
            px = _pixels(img)
            m = px[..., 3] > 0.5
            if not m.any() or float((px[..., :3].max(-1)[m] > 0).mean()) < 0.5:
                err = "empty bake (no light in most texels)"
        except RuntimeError as e:
            err = str(e).strip().splitlines()[0][:240] if str(e).strip() else "bake failed"
        finally:
            bpy.data.images.remove(img)
            s.cycles.use_auto_tile, s.cycles.tile_size = keep_tile
            s.cycles.use_adaptive_sampling = keep_adaptive
        if err is None:
            break
        if dev == "CPU":
            raise RuntimeError(f"bake {atlas}.{state} failed on CPU: {err}")
        C.log(f"WARNING: bake {atlas}.{state} on {dev}" + (f" ({tile} px tiles)" if tile else "") + f" failed: {err}")
        px = None
    if dev != device:
        setup_cycles(samples)
        device = f"{dev} (fallback from {device})"
    for o in objs:
        o.select_set(False)
    mask = px[..., 3] > 0.5
    raw = px[..., :3]
    nonfinite = int((~np.isfinite(raw[mask])).any(-1).sum())
    raw = np.where(np.isfinite(raw), np.maximum(raw, 0.0), 0.0).astype(np.float32)
    stem = out_dir / f"{atlas}.{state}"
    raw_exr = _save_exr(lmcodec.fill(raw, mask, margin), f"{stem}.raw.exr")
    # Clamp before denoising: texels brighter than 2^HI_CAP (inside a lampshade, next to a bulb)
    # show as white at any sane exposure, and their extreme values would bleed through the
    # denoiser and the margin fill into neighbouring islands. Hue is kept (scaled, not clipped).
    peak = raw.max(-1, keepdims=True)
    cap = np.float32(2.0 ** lmcodec.HI_CAP)
    raw = np.where(peak > cap, raw * (cap / np.maximum(peak, 1e-12)), raw).astype(np.float32)
    # Texel invalidation: island texels that received no light at all lie under something that
    # touches them (the rim of a cell under a prop, the strip of wall behind a shelf board that
    # is left after prop.remove_buried_faces). Nobody sees them; treated as valid they would
    # pull black into the visible texels next to them (bilinear, mips, denoiser). They are
    # filled from their lit neighbours like the margin.
    # (Judged after denoising: at low sample counts the raw bake also has zero texels that are
    # only noise in dark corners; the denoiser fills those, contact regions stay at zero.)
    t1 = time.time()
    if denoise:
        den = _oidn(lmcodec.fill(raw, mask, 2 * margin), out_dir)
        den = np.clip(np.where(np.isfinite(den), den, 0.0), 0.0, cap)
    else:
        den = raw
    lum_den = 0.2126 * den[..., 0] + 0.7152 * den[..., 1] + 0.0722 * den[..., 2]
    valid = mask & (lum_den > 1e-6)
    invalid = int((mask & ~valid).sum())
    final = lmcodec.fill(np.where(valid[..., None], den, 0.0), valid, margin)
    # ...then the margins once more from every island texel (look pass 4): where a whole thin
    # island was unlit, the fill above reached its margin only by push-pull, from islands far
    # away, and left texels many times brighter than the island beside them
    final = lmcodec.fill(np.where(mask[..., None], final, 0.0), mask, margin)
    seams = None
    if stitch:
        final, seams = lmcodec.stitch(final, mask, _seam_pairs(objs, size))
    den_s = time.time() - t1
    exr = _save_exr(final, f"{stem}.exr")
    npz = Path(f"{stem}.npz")
    np.savez_compressed(npz, L=final.astype(np.float16), mask=mask)
    lum = final[..., 0] * 0.2126 + final[..., 1] * 0.7152 + final[..., 2] * 0.0722
    black = ((lum < 1e-6) | ~np.isfinite(lum))[mask]
    res = BakeResult(atlas, state, size, int(samples), device, str(exr), str(npz), str(raw_exr), round(bake_s, 2),
                     round(den_s, 2), nonfinite, float(black.mean()) if black.size else 1.0, int(mask.sum()),
                     round(_peak_rss_mb(), 1), seams, invalid)
    (out_dir / f"{atlas}.{state}.json").write_text(json.dumps(res.as_dict(), indent=1))
    C.log(f"baked {atlas}.{state} in {bake_s:.1f}s (+{den_s:.1f}s denoise/fill/stitch), "
          f"{invalid} unlit contact texels ({invalid / max(1, int(mask.sum())):.2%}) filled from neighbours, "
          f"black after fill {res.black_share:.3%}, peak RSS {res.peak_rss_mb:.0f} MB")
    if seams:
        C.log(f"stitched {seams['pairs']} seam samples ({seams['texels']} texels, {seams['cg_iters']} CG iterations; "
              f"{seams.get('hull_clamped', 0)} held inside the light of their islands): "
              f"step mean {seams['step_before_mean']} -> {seams['step_after_mean']} stops, "
              f"max {seams['step_before_max']} -> {seams['step_after_max']}")
    return res


# ----------------------------------------------------------------------------- encode + manifest

def encode_lightmap(result, *, out_dir=None, fmt=lmcodec.DEFAULT_FORMAT, quality=lmcodec.DEFAULT_QUALITY):
    """Encode a BakeResult for the web as <out_dir>/<atlas>.<state>.avif (log2-rgb8).
    Runs the system python3 (PIL with AVIF). Returns the manifest entry."""
    out_dir = Path(out_dir or C.BAKE_DIR); out_dir.mkdir(parents=True, exist_ok=True)
    stem = out_dir / f"{result.atlas}.{result.state}"
    cmd = [_system_python(), "-P", str(LMCODEC), "encode", result.npz, str(stem), "--format", fmt,
           "--quality", str(quality)]
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"encode failed: {p.stderr.strip()[-2000:]}")
    info = json.loads(p.stdout.strip().splitlines()[-1])
    entry = {"id": result.atlas, "size": result.size, "state": result.state, "file": info["file"],
             "bytes": info["bytes"], "lo": info["lo"], "hi": info["hi"], "clipped_share": info["clipped_share"],
             "roundtrip_max_code_err": info["roundtrip_max_code_err"],
             "roundtrip_p999_code_err": info["roundtrip_p999_code_err"],
             "roundtrip_mean_code_err": info["roundtrip_mean_code_err"]}
    C.log(f"encoded {info['file']}: {info['bytes'] / 1024:.0f} KiB, log2 range [{info['lo']}, {info['hi']}], "
          f"{info['clipped_share']:.3%} texels clipped at hi, round-trip error mean "
          f"{info['roundtrip_mean_code_err']} / max {info['roundtrip_max_code_err']} display codes")
    return entry


ENCODINGS = {
    "log2-rgb8": {
        "decode": "L = exp2(lo + v * (hi - lo)), v = texel.rgb in [0,1]",
        "texture": "8-bit RGB; sample as data (colorSpace NoColorSpace), flipY false, channel 1 (TEXCOORD_1)",
        "params": ["lo", "hi"],
    }
}


def write_manifest(entries, path=None):
    """Merge entries from encode_lightmap into the manifest (contract: public/room/bake/manifest.json)."""
    path = Path(path or C.BAKE_DIR / "manifest.json")
    data = json.loads(path.read_text()) if path.exists() else {}
    data.setdefault("version", 1)
    data["value"] = ("L: outgoing radiance per unit albedo (Cycles DIFFUSE direct+indirect, no colour). "
                     "A surface shows albedo * L. three.js irradiance E = PI * L (lightMapIntensity = PI).")
    data["encodings"] = ENCODINGS
    atl = {a["id"]: a for a in data.get("atlases", [])}
    for e in entries:
        a = atl.setdefault(e["id"], {"id": e["id"], "size": e["size"], "uv": 1, "encoding": lmcodec.ENCODING, "files": {}})
        a["size"] = e["size"]
        a["encoding"] = lmcodec.ENCODING
        a["files"][e["state"]] = {"url": e["file"], "bytes": e["bytes"], "params": {"lo": e["lo"], "hi": e["hi"]}}
    data["atlases"] = sorted(atl.values(), key=lambda a: a["id"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")
    return path


# ----------------------------------------------------------------------------- reference stills

def _write_png8(arr8, path):
    """HxWx3 uint8, row 0 = top -> PNG, no colour transform."""
    h, w = arr8.shape[:2]
    img = bpy.data.images.new("_png_out", w, h, alpha=False, float_buffer=False)
    try:
        img.colorspace_settings.name = "Non-Color"
    except TypeError:
        pass
    rgba = np.concatenate([np.flipud(arr8).astype(np.float32) / 255.0, np.ones((h, w, 1), np.float32)], -1)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = str(path)
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return Path(path)


def render_still(camera, path, width, height, samples, *, exposure=1.0):
    """Cycles render from `camera`, denoised (OIDN). Writes <path>.exr (linear) and <path>.png,
    tone mapped with three.js's AgX at `exposure`, so it matches what the browser shows."""
    s = _scene()
    if "lm_device" not in s:
        setup_cycles(samples)
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    keep_cam = s.camera
    s.camera = camera
    r = s.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = int(width), int(height), 100
    r.film_transparent = False
    r.use_compositing = False
    s.cycles.samples = int(samples)
    s.cycles.use_denoising = True
    try:
        s.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    r.image_settings.color_mode = "RGB"
    exr = path.with_suffix(".exr")
    r.filepath = str(exr)
    glass = [(o, a, getattr(o, a)) for o in _passive_live(s) for a in _PASS_LIGHT]
    t0 = time.time()
    try:
        for o, a, _ in glass:
            setattr(o, a, False)
        bpy.ops.render.render(write_still=True)
    finally:
        for o, a, v in glass:
            setattr(o, a, v)
        s.camera = keep_cam
    secs = time.time() - t0
    rgb = np.flipud(_load_exr(exr))
    png = _write_png8(lmcodec.display8(rgb, exposure), path.with_suffix(".png"))
    C.log(f"still {png.name}: {width}x{height}, {samples} spp, {secs:.1f}s")
    return {"exr": str(exr), "png": str(png), "seconds": round(secs, 1)}
