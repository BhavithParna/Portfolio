"""Look pass 8: the room for a first-person walker.

  collision(objs_by_id)        -> dict for gl/collision.json (glTF axes, metres)
  walk_points(boxes, ...)      eye positions on the open floor (Blender axes)
  check_walkable(...)          ray-cast every direction from every walk point: no ray may reach
                               the void or a no_export (bounce-only) surface
  free_rects(...)              empty floor rectangles (for later furniture), greedy largest-first

Collision boxes are measured from the built meshes (world bounding boxes), never typed by hand;
which objects make up which obstacle is COLLIDE below (plus every mesh tagged `collide`, e.g.
lib.imported models). glTF axes: Blender (x, y, z) -> (x, z, -y), so a Blender y range [a, b]
becomes z [-b, -a].
"""
from __future__ import annotations

import math

import bpy
from mathutils import Vector

from . import common as C

# obstacle id -> object names (world bbox of their meshes). The L desk is two boxes, one per arm
# (its legs and frame are under the top); the drawer unit stands under the long arm.
COLLIDE = {
    "desk_long": ("desk", "desk_frame", "drawers", "drawer"),
    "desk_short": ("desk", "desk_frame"),
    "chair": ("chair", "chair_hoodie"),
    "cabinet": ("cabinet", "cabinet_hardware"),
    "luca_bed": ("luca_bed",),
    "basketball": ("basketball",),
}
# obstacles measured only below this height (Luca's bed: its lead and collar hang on the back wall)
ZMAX = {"luca_bed": 0.30}
# the L desk's arms in room coordinates (furniture.build_desk): the bbox of the whole desk is cut
# to these footprints
DESK_ARMS = {"desk_long": ((0.02, 0.02), (2.20, 0.74)), "desk_short": ((0.02, 0.74), (0.66, 2.15))}


def _bbox(names, zmax=None):
    C.sync()
    pts = []
    for n in names:
        ob = bpy.data.objects.get(n)
        if ob is None:
            continue
        for o in [ob] + [c for c in ob.children_recursive]:
            if o.type == "MESH" and not o.get("no_export"):
                mw = o.matrix_world
                pts += [mw @ v.co for v in o.data.vertices]
    if zmax is not None:
        pts = [p for p in pts if p.z <= zmax]
    if not pts:
        return None
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def blender_boxes():
    """[(id, (x0, y0), (x1, y1), top)] in Blender axes."""
    out = []
    for bid, names in COLLIDE.items():
        bb = _bbox(names, ZMAX.get(bid))
        if bb is None:
            continue
        lo, hi = bb
        if bid in DESK_ARMS:
            (ax0, ay0), (ax1, ay1) = DESK_ARMS[bid]
            lo = Vector((max(lo.x, ax0), max(lo.y, ay0), lo.z))
            hi = Vector((min(hi.x, ax1), min(hi.y, ay1), hi.z))
        out.append((bid, (lo.x, lo.y), (hi.x, hi.y), hi.z))
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and o.get("collide"):
            lo, hi = _bbox([o.name])
            out.append((o.name, (lo.x, lo.y), (hi.x, hi.y), hi.z))
    return out


def collision(room, boxes=None):
    boxes = boxes if boxes is not None else blender_boxes()
    r = lambda v: round(float(v), 3)
    return {
        "axes": "glTF (x right along the window wall, y up, z toward the window wall is negative); metres",
        "radius": 0.25,
        "eye_height": 1.58,
        "room": {"x": [0.0, room["w"]], "z": [-room["d"], 0.0], "height": room["h"]},
        "boxes": [{"id": bid, "x": [r(x0), r(x1)], "z": [r(-y1), r(-y0)], "top": r(top)}
                  for bid, (x0, y0), (x1, y1), top in boxes],
    }


def walk_points(room, boxes, step=0.20, radius=0.25, z=1.58):
    pts = []
    nx = int((room["w"] - 2 * radius) / step) + 1
    ny = int((room["d"] - 2 * radius) / step) + 1
    for i in range(nx):
        x = radius + i * (room["w"] - 2 * radius) / max(1, nx - 1)
        for j in range(ny):
            y = radius + j * (room["d"] - 2 * radius) / max(1, ny - 1)
            if any(x0 - radius < x < x1 + radius and y0 - radius < y < y1 + radius for _, (x0, y0), (x1, y1), _t in boxes):
                continue
            pts.append(Vector((x, y, z)))
    return pts


def sphere_dirs(n=320):
    out = []
    g = math.pi * (3 - math.sqrt(5))
    for k in range(n):
        zz = 1 - 2 * (k + 0.5) / n
        rr = math.sqrt(max(0.0, 1 - zz * zz))
        out.append(Vector((math.cos(g * k) * rr, math.sin(g * k) * rr, zz)))
    return out


def check_walkable(room, boxes, cast, heights=(1.58, 1.10), step=0.20, ndirs=320):
    """cast(origin, dir) -> (object, location) (camera._cast: looks through glass). Returns
    (number of rays, list of (point, dir, what))."""
    bad = []
    n = 0
    dirs = sphere_dirs(ndirs)
    for z in heights:
        for p in walk_points(room, boxes, step=step, z=z):
            for d in dirs:
                n += 1
                ob, loc = cast(p, d)
                if ob is None:
                    bad.append((tuple(round(v, 2) for v in p), tuple(round(v, 2) for v in d), "void"))
                elif ob.get("no_export"):
                    bad.append((tuple(round(v, 2) for v in p), tuple(round(v, 2) for v in d), ob.name))
    return n, bad


def free_rects(room, occupied, cell=0.05, min_side=0.5, keep=8):
    """Greedy largest empty axis-aligned rectangles on a `cell` grid of the floor, avoiding the
    `occupied` rectangles [((x0, y0), (x1, y1))] (Blender axes). Returns [((x0, y0), (x1, y1))]."""
    import numpy as np
    nx, ny = int(round(room["w"] / cell)), int(round(room["d"] / cell))
    occ = np.zeros((ny, nx), bool)
    for (x0, y0), (x1, y1) in occupied:
        i0, i1 = max(0, int(math.floor(x0 / cell))), min(nx, int(math.ceil(x1 / cell)))
        j0, j1 = max(0, int(math.floor(y0 / cell))), min(ny, int(math.ceil(y1 / cell)))
        occ[j0:j1, i0:i1] = True
    out = []
    for _ in range(keep):
        best, bb = 0, None
        h = np.zeros(nx, int)
        for j in range(ny):
            h = np.where(occ[j], 0, h + 1)
            stack = []
            for i in range(nx + 1):
                cur = h[i] if i < nx else 0
                start = i
                while stack and stack[-1][1] >= cur:
                    s, hh = stack.pop()
                    w = i - s
                    if w * cell >= min_side and hh * cell >= min_side and w * hh > best:
                        best, bb = w * hh, (s, j - hh + 1, i, j + 1)
                    start = s
                stack.append((start, cur))
        if bb is None:
            break
        i0, j0, i1, j1 = bb
        out.append(((round(i0 * cell, 2), round(j0 * cell, 2)), (round(i1 * cell, 2), round(j1 * cell, 2))))
        occ[j0:j1, i0:i1] = True
    return out
