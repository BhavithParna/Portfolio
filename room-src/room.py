"""The shell: floor, the two visible walls (one welded mesh), skirting, window (frame,
mullion, casing, sill, apron, glass), roller blind, rug, the sky backdrop outside the window,
and the bounce-only geometry that is baked against but never exported (right wall, front wall,
ceiling).

build() -> dict of name -> Object. Everything is in room coordinates (layout.py).
Atlas 'shell' holds the floor, walls, skirting, window wood, blind and rug.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import layout as LY  # noqa: E402
from lib import common as C  # noqa: E402
from lib import geo as G  # noqa: E402
from lib import materials as M  # noqa: E402
from lib import surfaces as S  # noqa: E402
from lib.palette import P, mat, plain  # noqa: E402

ATLAS = "shell"
REF = Path(__file__).resolve().parent / "ref"
SKY_STRENGTH = 1.05          # emission of the photo (Cycles units = three.js MeshBasic colour); look
                             # pass 3: about a stop up from 0.38, the window is the second-brightest region
# wall paint: night navy desaturated ~30 % toward slate ink (look pass 3: the cobalt walls tipped the
# frame into "too much blue"; palette.P.plaster is the same paint)
WALL = "#80684a"     # look pass 7: the mean of the worn ochre-grey paper (lib/weartex.py), for the unbuilt walls


def _bounce_only(o):
    """Baked against (it reflects light) but never exported and never in an atlas."""
    o["no_export"] = 1
    return o


RIGHT_STUB = LY.RIGHT_STUB  # the right wall is built (exported) from the back corner to this y


def _grid(ob, step=0.10):
    """Cut the wall/floor faces into step-sized cells (bisect planes on the room grid) so the
    cells hidden behind wall-mounted things or under floor-standing ones can be removed
    (prop.remove_buried_faces) instead of baking black."""
    import bmesh
    R = LY.ROOM
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for axis, extent in ((0, R["w"]), (1, R["d"]), (2, R["h"])):
        k = 1
        while k * step < extent - 1e-6:
            co = [0.0, 0.0, 0.0]
            co[axis] = k * step
            no = [0.0, 0.0, 0.0]
            no[axis] = 1.0
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
            k += 1
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def build_walls():
    """Look pass 8 (walkable room): all four walls, one welded mesh. The front wall (y = d, behind
    the home camera) has the door opening (layout.DOOR); the right wall runs the whole depth."""
    R, W, D = LY.ROOM, LY.WINDOW, LY.DOOR
    t = R["wall"]
    plaster = plain("plaster", WALL, roughness=0.92)
    z0, z1 = -0.01, R["h"] + 0.01
    back = C.box("wall_back", (R["w"], t, z1 - z0), (0.0, -t, z0), anchor="min", mat=plaster)
    cutter = C.box("_win_cut", (W["x1"] - W["x0"], t * 3, W["z1"] - W["z0"]),
                   ((W["x0"] + W["x1"]) / 2, -t / 2, W["z0"]), mat=plaster)
    C.cut(back, cutter)
    C.delete_faces(back, "-y")
    C.delete_faces(back, "-x", within=((-1, -1, -1), (0.01, 1, 4)))
    C.delete_faces(back, "+x", within=((R["w"] - 0.01, -1, -1), (R["w"] + 1, 1, 4)))
    C.delete_faces(back, "-z", within=((-1, -1, z0 - 0.01), (5, 1, z0 + 0.01)))
    C.delete_faces(back, "+z", within=((-1, -1, z1 - 0.01), (5, 1, z1 + 0.01)))
    left = C.box("wall_left", (t, R["d"], z1 - z0), (-t, 0.0, z0), anchor="min", mat=plaster)
    C.delete_faces(left, "-x", "-z", "+z")
    C.delete_faces(left, "-y", within=((-1, -1, -1), (0.01, 0.01, 4)))
    C.delete_faces(left, "+y", within=((-1, R["d"] - 0.01, -1), (0.01, R["d"] + 1, 4)))
    right = C.box("wall_right", (t, R["d"], z1 - z0), (R["w"], 0.0, z0), anchor="min", mat=plaster)
    C.delete_faces(right, "+x", "-z", "+z")
    C.delete_faces(right, "-y", within=((R["w"] - 1, -1, -1), (R["w"] + 1, 0.01, 4)))
    C.delete_faces(right, "+y", within=((R["w"] - 1, R["d"] - 0.01, -1), (R["w"] + 1, R["d"] + 1, 4)))
    front = C.box("wall_front", (R["w"], t, z1 - z0), (0.0, R["d"], z0), anchor="min", mat=plaster)
    L = DOOR_LINING
    dc = C.box("_door_cut", (D["x1"] - D["x0"] + 2 * L, t * 3, D["h"] + L - z0 + 0.01),
               ((D["x0"] + D["x1"]) / 2, R["d"] + t / 2, z0 - 0.01), mat=plaster)
    C.cut(front, dc)
    C.delete_faces(front, "+y", "-z")
    C.delete_faces(front, "+z", within=((-1, R["d"] - 1, z1 - 0.01), (5, R["d"] + 1, z1 + 0.01)))
    C.delete_faces(front, "-x", within=((-1, -1, -1), (0.01, R["d"] + 1, 4)))
    C.delete_faces(front, "+x", within=((R["w"] - 0.01, -1, -1), (R["w"] + 1, R["d"] + 1, 4)))
    walls = C.join([back, left, right, front], "walls", weld=1e-4)
    _grid(walls)
    _wall_uv0(walls)
    walls["rb_grid"] = 1          # merged back after prop.remove_buried_faces
    # look pass 8: x1.1 (the ceiling and two more walls share the atlas; the walker stands close)
    C.tag(walls, atlas=ATLAS, lm_density=1.1)
    return walls


def _wall_uv0(ob):
    """Look pass 7/8: UV0 onto the worn wallpaper image (lib/weartex.py: four strips at 376 px/m in
    two rows: back wall and bench wall above, side wall and front wall below; z bottom to top)."""
    from lib import weartex as WT
    R = LY.ROOM
    me = ob.data
    if C.UV0 not in me.uv_layers:
        me.uv_layers.new(name=C.UV0)
    uv = me.uv_layers[C.UV0].data
    W_, H_ = WT.WALL_SIZE
    rows = H_ // WT.ROW_H
    for poly in me.polygons:
        n = poly.normal
        xs = [me.vertices[v].co.x for v in poly.vertices]
        ys = [me.vertices[v].co.y for v in poly.vertices]
        if n.x > 0.5 and max(xs) < 0.01:
            strip, ax = "left", 1
        elif n.x < -0.5 and min(xs) > R["w"] - 0.01:
            strip, ax = "right", 1
        elif n.y < -0.5 and min(ys) > R["d"] - 0.01:
            strip, ax = "front", 0
        else:
            strip, ax = "back", 0
        x0, row, length = WT.STRIPS[strip]
        v0 = (rows - 1 - row) / rows          # row 0 is the top of the image
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            a = min(max(co[ax], 0.0), length)
            uv[li].uv = ((x0 + a * WT.PXM) / W_, v0 + min(max((co.z - WT.Z0) / WT.ZH, 0.0), 1.0) / rows)
    for i in range(len(me.materials)):
        me.materials[i] = S.wall_material()
    ob["uv0_ready"] = 1


# look pass 8: the door's lining (jamb boards) thickness; the wall opening is the leaf plus this
DOOR_LINING = 0.025
CEILING = "#cdbf9f"      # look pass 7: yellowed


def build_ceiling(step=0.30):
    """Look pass 8: the ceiling is exported and light-mapped (it was a bounce-only box). A grid of
    step-sized cells facing down at z = h (cells let the unwrap cut it into bands)."""
    R = LY.ROOM
    nx, ny = max(1, round(R["w"] / step)), max(1, round(R["d"] / step))
    verts = [(i * R["w"] / nx, j * R["d"] / ny, R["h"]) for j in range(ny + 1) for i in range(nx + 1)]
    faces = [(j * (nx + 1) + i, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1, j * (nx + 1) + i + 1)
             for j in range(ny) for i in range(nx)]
    me = bpy.data.meshes.new("ceiling")
    me.from_pydata(verts, [], faces)
    me.update()
    C._finish_mesh(me)
    assert all(p.normal.z < -0.99 for p in me.polygons), "ceiling must face down"
    me.materials.append(plain("ceiling", CEILING, roughness=0.9))
    ob = C._link(bpy.data.objects.new("ceiling", me))
    C.tag(ob, atlas=ATLAS, lm_density=0.4)      # smooth light, seen from 1.1 m away at least
    ob["rb_grid"] = 1
    return ob


def build_bounce():
    """Look pass 8: nothing is bounce-only any more (the walls and the ceiling are built)."""
    return []


def build_floor(step=0.05):
    """The floor as a grid of step-sized cells (one light-map island) so the cells under the
    rug, the drawer unit and Luca's bed can be removed instead of baking black."""
    R = LY.ROOM
    nx, ny = round(R["w"] / step), round(R["d"] / step)
    verts = [(i * R["w"] / nx, j * R["d"] / ny, 0.0) for j in range(ny + 1) for i in range(nx + 1)]
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i)
             for j in range(ny) for i in range(nx)]
    me = bpy.data.meshes.new("floor")
    me.from_pydata(verts, [], faces)
    me.update()
    uv = me.uv_layers.new(name=C.UV0)
    for li, lp in enumerate(me.loops):
        v = me.vertices[lp.vertex_index].co
        uv.data[li].uv = (v.x / R["w"], v.y / R["d"])
    me.materials.append(S.floor_tex_material())       # look pass 7: worn boards (lib/weartex.py)
    ob = C._link(bpy.data.objects.new("floor", me))
    C.tag(ob, atlas=ATLAS, lm_density=0.85)
    ob["uv0_ready"] = 1
    ob["rb_grid"] = 1             # merged back after prop.remove_buried_faces
    return ob


def _skirt_profile():
    """Skirting section (depth from the wall, height): a plain board under a small step and a
    rounded top bead (look pass 2: v1 was a flat box)."""
    pr = [(0.0, 0.0), (0.016, 0.0), (0.016, 0.068), (0.0135, 0.0705), (0.0135, 0.0765)]
    pr += [(0.0065 + 0.007 * math.cos(math.radians(a)), 0.0765 + 0.007 * math.sin(math.radians(a))) for a in (20, 45, 70, 90)]
    pr += [(0.0045, 0.0835), (0.0045, 0.092), (0.0, 0.092)]
    return pr


def build_skirting():
    from mathutils import Matrix
    R = LY.ROOM
    b = G.Builder()
    pr = _skirt_profile()
    # back wall: profile (y, z), run along +x
    b.prism(P.skirting, pr, 0.0, R["w"], M=_along_x(0.0, 0.0, 0.0))
    # bench wall (x = 0): profile (x, z), run along +y from the back wall's skirting
    d = 0.016
    M_left = Matrix(((1, 0, 0, 0), (0, 0, 1, d), (0, 1, 0, 0), (0, 0, 0, 1)))
    b.prism(P.skirting, pr, 0.0, R["d"] - d, M=M_left)
    # the side wall (x = w): mirrored, the whole depth (look pass 8)
    M_right = Matrix(((-1, 0, 0, R["w"]), (0, 0, 1, d), (0, 1, 0, 0), (0, 0, 0, 1)))
    b.prism(P.skirting, pr, 0.0, R["d"] - d, M=M_right)
    # the front wall (y = d), either side of the door's architrave (look pass 8)
    D = LY.DOOR
    M_front = Matrix(((0, 0, 1, 0.0), (-1, 0, 0, R["d"]), (0, 1, 0, 0), (0, 0, 0, 1)))
    ca0 = D["x0"] - DOOR_LINING - D["casing"]
    ca1 = D["x1"] + DOOR_LINING + D["casing"]
    b.prism(P.skirting, pr, d, ca0, M=M_front)
    b.prism(P.skirting, pr, ca1, R["w"] - d, M=M_front)
    ob = b.finish("skirting", bevel=0.0015, bevel_seg=1)
    C.delete_faces(ob, "-z")
    C.delete_faces(ob, "-y", within=((-1, -1, -1), (R["w"] + 1, 0.001, 1)))
    C.delete_faces(ob, "-x", within=((-1, -1, -1), (0.001, R["d"] + 1, 1)))
    C.delete_faces(ob, "+x", within=((R["w"] - 0.001, -1, -1), (R["w"] + 1, R["d"] + 1, 1)))
    C.delete_faces(ob, "+y", within=((-1, R["d"] - 0.001, -1), (R["w"] + 1, R["d"] + 1, 1)))
    C.tag(ob, atlas=ATLAS)
    return ob


def build_window():
    W = LY.WINDOW
    F = P.frame
    b = G.Builder()
    yf0, yf1 = -0.09, -0.03
    x0, x1, z0, z1, f = W["x0"], W["x1"], W["z0"], W["z1"], W["frame"]
    b.boxb(F, x0, x0 + f, yf0, yf1, z0, z1)
    b.boxb(F, x1 - f, x1, yf0, yf1, z0, z1)
    b.boxb(F, x0 + f, x1 - f, yf0, yf1, z1 - f, z1)
    b.boxb(F, x0 + f, x1 - f, yf0, yf1, z0, z0 + f)
    mx = W["mullion_x"]
    b.boxb(F, mx - 0.03, mx + 0.03, yf0 + 0.005, yf1 - 0.005, z0 + f, z1 - f)
    # look pass 2: a sash in each pane (stiles and rails stepped in from the frame, deeper
    # bottom rail) with a thin bead round the glass, so the window has a profile, not one plane
    sw, ys0, ys1 = 0.034, -0.078, -0.040
    for (a0, a1) in ((x0 + f, mx - 0.03), (mx + 0.03, x1 - f)):
        zb, zt = z0 + f, z1 - f
        b.boxb(F, a0, a0 + sw, ys0, ys1, zb, zt)
        b.boxb(F, a1 - sw, a1, ys0, ys1, zb, zt)
        b.boxb(F, a0 + sw, a1 - sw, ys0, ys1, zt - sw, zt)
        b.boxb(F, a0 + sw, a1 - sw, ys0, ys1, zb, zb + sw + 0.012)
        # look pass 4: each bead is sunk 3 mm into the stile or rail it sits on. Flush, the two
        # bevels met in a V-groove; the buried-face pass took the rail's chamfer strip under the
        # bead, and rays threading the groove looked into the hollow rail and out at the sky:
        # a row of bright dots along the bottom rail and up the stiles
        k = 0.003
        for (c0, c1, e0, e1) in ((a0 + sw - k, a0 + sw + 0.008, zb + sw + 0.012 - k, zt - sw + k),
                                 (a1 - sw - 0.008, a1 - sw + k, zb + sw + 0.012 - k, zt - sw + k),
                                 (a0 + sw - k, a1 - sw + k, zt - sw - 0.008, zt - sw + k),
                                 (a0 + sw - k, a1 - sw + k, zb + sw + 0.012 - k, zb + sw + 0.020)):
            b.boxb(F, c0, c1, ys1 - 0.004, ys1 + 0.004, e0, e1)
    # jamb linings (look pass 3): wood boards on the reveal between the frame's front (y -0.03) and
    # the casing, so no plaster reveal shows between them (it caught the window light grazing and
    # read as a saturated blue strip down the side of the window)
    lt = 0.010
    b.boxb(F, x0, x0 + lt, yf1 - 0.002, 0.016, z0, z1)
    b.boxb(F, x1 - lt, x1, yf1 - 0.002, 0.016, z0, z1)
    b.boxb(F, x0 + lt, x1 - lt, yf1 - 0.002, 0.016, z1 - lt, z1)
    # interior casing (architrave): flat face with a raised back band on its outer edge
    cw, bb = 0.058, 0.013
    b.boxb(F, x0 - cw, x0, 0.0, 0.016, z0 - 0.03, z1 + cw)
    b.boxb(F, x1, x1 + cw, 0.0, 0.016, z0 - 0.03, z1 + cw)
    b.boxb(F, x0 - cw, x1 + cw, 0.0, 0.016, z1, z1 + cw)
    b.boxb(F, x0 - cw, x0 - cw + bb, 0.0, 0.023, z0 - 0.03, z1 + cw)
    b.boxb(F, x1 + cw - bb, x1 + cw, 0.0, 0.023, z0 - 0.03, z1 + cw)
    b.boxb(F, x0 - cw, x1 + cw, 0.0, 0.023, z1 + cw - bb, z1 + cw)
    # sill board with a rounded nose and horns past the casing, a cove under it, the apron below
    sz, sd = W["sill_z"], W["sill_depth"]
    nose = [(sd - 0.015 + 0.015 * math.cos(math.radians(a)), sz + 0.005 + 0.015 * math.sin(math.radians(a)))
            for a in (90, 60, 30, 0, -30, -60, -90)]
    sill = [(-0.06, sz - 0.01), (-0.06, sz + 0.02)] + nose
    b.prism(F, sill, 0.0, (x1 + 0.085) - (x0 - 0.085), M=_along_x(x0 - 0.085, 0.0, 0.0))
    b.cyl(F, ((x0 + x1) / 2, 0.020, sz - 0.0115), 0.0085, (x1 - x0) + 0.07, rot=(0, 90, 0), seg=10)
    b.boxb(F, x0 - 0.035, x1 + 0.035, 0.0, 0.016, sz - 0.075, sz - 0.01)
    b.boxb(F, x0 - 0.035, x1 + 0.035, 0.0, 0.020, sz - 0.075, sz - 0.066)
    ob = b.finish("window", bevel=0.0025, bevel_seg=2)
    C.tag(ob, atlas=ATLAS, lm_density=1.2)
    glass = G.Builder()
    for (a0, a1) in ((x0 + f, mx - 0.03), (mx + 0.03, x1 - f)):
        glass.boxb(mat.glass("window_glass"), a0, a1, -0.064, -0.058, z0 + f, z1 - f)
    g = glass.finish("window__glass")      # look pass 7 (contract): the pickable pane, prop 'window'
    C.tag(g, live=True, prop="window")
    return ob, g


def _along_x(x0, y, z):
    """Matrix taking a prism built in (local x, local y) -> (world y, world z), extruded along
    local z -> world x, to world, with its local origin at (x0, y, z)."""
    from mathutils import Matrix
    return Matrix(((0, 0, 1, x0), (1, 0, 0, y), (0, 1, 0, z), (0, 0, 0, 1)))


def _arc_pts(cy, cz, r, a0, a1, n):
    return [(cy + r * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * k / n)))
            for k in range(n + 1)]


def build_blind():
    """Roller blind in the reveal, rolled most of the way up (look pass 2: the v1 blind hid ~40 %
    of the sky): a slim cassette with a rounded front under the head of the opening, a short drop
    of linen, an aluminium bottom bar and the pull cord with a wooden toggle."""
    W = LY.WINDOW
    yb = -0.017                                   # fabric plane, in the reveal
    xa, xb = W["x0"] + 0.006, W["x1"] - 0.006     # cassette between the reveal faces
    zt, zb = W["blind_z1"], W["blind_z0"]         # cassette underside, top of the bottom bar
    b = G.Builder()
    b.boxb(S.blind_material(), xa + 0.012, xb - 0.012, yb - 0.0012, yb + 0.0012, zb, zt + 0.004)
    ob = b.finish("blind")
    S.planar_uv0(ob, axis="y", rect=(xa + 0.012, zb, xb - 0.012, zt + 0.004))
    C.tag(ob, atlas=ATLAS, lm_density=1.2)
    ob["albedo"] = S.BLIND["size"]
    h = G.Builder()
    # cassette: flat back against the frame head, rounded lower front edge (profile in y, z)
    top = W["z1"] - 0.004
    prof = [(-0.031, zt), *_arc_pts(-0.022, zt + 0.020, 0.020, -90, 0, 8), (-0.002, top), (-0.031, top)]
    prof = [(y, z - zt) for (y, z) in prof]
    h.prism(P.cream, prof, 0.012, (xb - xa) - 0.012, M=_along_x(xa, 0.0, zt))
    for xe in (xa, xb - 0.012):                                   # end caps
        h.prism(P.lightgrey, [(y, z) for (y, z) in prof], 0.0, 0.012, M=_along_x(xe, 0.0, zt))
    # bottom bar, slim aluminium with a rounded face
    h.cyl(P.alu, ((xa + xb) / 2, yb, zb - 0.009), 0.0085, xb - xa - 0.03, rot=(0, 90, 0), seg=14)
    for xe in (xa + 0.016, xb - 0.016):
        h.cyl(P.lightgrey, (xe, yb, zb - 0.009), 0.0095, 0.004, rot=(0, 90, 0), seg=14)
    # pull cord and toggle, hanging from the bottom bar
    xc = xb - 0.21
    h.tube(P.linen, [(xc, yb, zb - 0.016), (xc + 0.001, yb + 0.002, zb - 0.10), (xc + 0.002, yb + 0.003, zb - 0.19)], 0.0014,
           seg=6)
    h.lathe(P.walnut_mid, [(0, 0), (0.005, 0.002), (0.0065, 0.012), (0.005, 0.026), (0.002, 0.03), (0, 0.03)], seg=14,
            M=G.TRS((xc + 0.002, yb + 0.003, zb - 0.222), (0, 0, 0)))
    hw = h.finish("blind_roller", bevel=0.0015, bevel_seg=1)
    C.tag(hw, atlas=ATLAS)
    return ob, hw


def _fringe(b, side, w, d, rnd, n=82, L=0.036, t=0.0016):
    """A flat fringe strip along the short end at x = side * w / 2: heading band 7 mm wide, then n
    tassels as a comb of narrow spikes ~1.7 cm apart (tips L +- 30 %, notches cut to 8-18 % of
    L) so it reads as loose strands; look pass 3's first comb (34 teeth, shallow notches) read as
    a printed sawtooth border."""
    import bmesh as _bm
    paint = G.paint("#bfb294", "fabric")
    x_in = side * w / 2
    y0, y1 = -d / 2 + 0.02, d / 2 - 0.02
    head = 0.007
    outer = []                                     # (x, y) along the outer edge
    for k in range(2 * n + 1):
        y = y0 + (y1 - y0) * k / (2 * n)
        if k % 2:                                  # a tassel tip, a little skewed
            ln = L * rnd.uniform(0.7, 1.3)
            y += rnd.uniform(-0.003, 0.003)
        else:                                      # the notch between two tassels
            ln = L * rnd.uniform(0.08, 0.18)
        outer.append((x_in + side * (head + ln), y))
    inner = [(x_in - side * 0.0005, y0 + (y1 - y0) * k / (2 * n)) for k in range(2 * n + 1)]
    mid = [(x_in + side * head, y0 + (y1 - y0) * k / (2 * n)) for k in range(2 * n + 1)]
    bm = b.bm
    rows = []
    for pts in (inner, mid, outer):
        rows.append([(bm.verts.new((x, y, 0.0004)), bm.verts.new((x, y, 0.0004 + t))) for (x, y) in pts])
    faces = []
    m = 2 * n + 1
    for r in range(2):
        A, B_ = rows[r], rows[r + 1]
        for k in range(m - 1):
            faces.append(bm.faces.new((A[k][1], A[k + 1][1], B_[k + 1][1], B_[k][1])))     # top
            faces.append(bm.faces.new((A[k][0], B_[k][0], B_[k + 1][0], A[k + 1][0])))     # bottom
    for row in (rows[0], rows[2]):                                                       # long edges
        for k in range(m - 1):
            faces.append(bm.faces.new((row[k][0], row[k + 1][0], row[k + 1][1], row[k][1])))
    for k in (0, m - 1):                                                                 # ends
        for r in range(2):
            A, B_ = rows[r], rows[r + 1]
            faces.append(bm.faces.new((A[k][0], A[k][1], B_[k][1], B_[k][0])))
    _bm.ops.recalc_face_normals(bm, faces=faces)
    b._tag(faces, paint, False)
    return faces


def build_rug():
    R = LY.RUG
    (cx, cy), (w, d), t = R["centre"], R["size"], R["t"]
    b = G.Builder()
    b.boxb(S.rug_material(), -w / 2, w / 2, -d / 2, d / 2, 0.0, t)
    ob = b.finish("rug_body", bevel=0.002, bevel_seg=1)
    # fringe (look pass 3): v2's loose three-strand tassels rendered as white tick marks scattered on
    # the floorboards. Now one continuous strip per short end, flat on the floor: a woven heading
    # band against the rug and a comb of tassels with uneven tips, in the rug's faded cream
    fb = G.Builder()
    import random
    rnd = random.Random(8)
    for side in (-1, 1):
        _fringe(fb, side, w, d, rnd)
    fr = fb.finish("rug_fringe")
    ob.name = ob.data.name = "rug"
    S.planar_uv0(ob, axis="z", rect=(-w / 2, -d / 2, w / 2, d / 2))
    from lib import prop as PR
    PR.place([ob, fr], (cx, cy, 0.0), yaw=R["yaw"])
    C.tag(ob, atlas=ATLAS, lm_density=1.0)
    ob["albedo"] = S.RUG["size"]
    # look pass 8: the fringe is its own object and the buried-face pass skips it (neither removed
    # nor counted as cover): as cover, its comb took the floor cells under it, and a walker looking
    # down between the tassels saw through the floor
    C.tag(fr, atlas=ATLAS, lm_density=1.0)
    fr["rb_skip"] = 1
    return ob, fr


# ----------------------------------------------------------------------------- door (look pass 8)
DOOR_PAINT = "#a99d84"        # old satin trim paint, a shade warmer than the skirting
DOOR_ATLAS = "furniture"


def build_door():
    """A closed four-panel door in the front wall (layout.DOOR): painted linings, a stop bead and an
    architrave round the opening, an oak threshold, the leaf (stiles and rails proud of four
    recessed panels) hinged at its x1 edge with two brass knuckles and a brass lever and keyhole
    plate at x0, and behind the 12 mm gap under the leaf a warm strip (`door__gap_glow`, live) for
    the hall light. Frame and leaf are light-mapped in the furniture atlas. Returns objects."""
    from lib.geo import paint
    R, D = LY.ROOM, LY.DOOR
    d, t, L = R["d"], R["wall"], DOOR_LINING
    x0, x1, h = D["x0"], D["x1"], D["h"]
    trim = paint(DOOR_PAINT, "satin")
    oak = paint("#5a4128", "satin")
    f = G.Builder()
    # linings (jambs and head) over the reveal of the wall opening, the full wall depth
    f.boxb(trim, x0 - L, x0, d, d + t, 0.0, h + L)
    f.boxb(trim, x1, x1 + L, d, d + t, 0.0, h + L)
    f.boxb(trim, x0, x1, d, d + t, h, h + L)
    # stop bead behind the leaf (the leaf closes against it): hides the edge gaps
    yl0, yl1 = d + 0.032, d + 0.072              # leaf faces (room side, hall side)
    f.boxb(trim, x0, x0 + 0.016, yl1, yl1 + 0.014, 0.008, h)
    f.boxb(trim, x1 - 0.016, x1, yl1, yl1 + 0.014, 0.008, h)
    f.boxb(trim, x0, x1, yl1, yl1 + 0.014, h - 0.016, h)
    # architrave: flat face with a raised back band on its outer edge (like the window casing)
    # it overlaps the lining's edge by `ov` (as fitted: the joint between lining and plaster is
    # covered; a ray could otherwise slip between the bevelled lining and the wall into the void)
    cw, bb, pr, ov = D["casing"], 0.014, 0.018, 0.006
    a0, a1 = x0 - L - cw, x1 + L + cw
    f.boxb(trim, a0, x0 - L + ov, d - pr, d, 0.0, h + L + cw)
    f.boxb(trim, x1 + L - ov, a1, d - pr, d, 0.0, h + L + cw)
    f.boxb(trim, x0 - L + ov, x1 + L - ov, d - pr, d, h + L - ov, h + L + cw)
    f.boxb(trim, a0, a0 + bb, d - pr - 0.006, d, 0.0, h + L + cw)
    f.boxb(trim, a1 - bb, a1, d - pr - 0.006, d, 0.0, h + L + cw)
    f.boxb(trim, a0, a1, d - pr - 0.006, d, h + L + cw - bb, h + L + cw)
    # oak threshold across the opening (the floor ends at the wall plane)
    f.boxb(oak, x0 - L, x1 + L, d - 0.012, d + t, 0.0, 0.008)
    frame = f.finish("door_frame", bevel=0.0015, bevel_seg=1)
    C.delete_faces(frame, "-z")
    C.delete_faces(frame, "+y", within=((-1, d + t - 0.001, -1), (R["w"] + 1, d + 1, 4)))
    C.tag(frame, atlas=DOOR_ATLAS, lm_density=1.0)
    # the buried-face pass leaves the door alone: it took the jambs' inner faces beside the leaf's
    # 3 mm gap as a closed pocket, and a walker saw the void through the gap
    frame["rb_skip"] = 1
    # the leaf: stiles and rails (full thickness) round four recessed panels
    lb = G.Builder()
    gx, gz = 0.003, 0.020                         # side gap, gap under the leaf
    lx0, lx1, lz0, lz1 = x0 + gx, x1 - gx, gz, h - 0.003
    st, tr, mr, br, mu = 0.115, 0.115, 0.17, 0.21, 0.10
    zm = 0.92                                     # bottom of the middle (lock) rail
    xm = (lx0 + lx1) / 2
    for (a, b, c, e) in ((lx0, lx0 + st, lz0, lz1), (lx1 - st, lx1, lz0, lz1),
                         (lx0 + st, lx1 - st, lz1 - tr, lz1), (lx0 + st, lx1 - st, lz0, lz0 + br),
                         (lx0 + st, lx1 - st, zm, zm + mr),
                         (xm - mu / 2, xm + mu / 2, lz0 + br, zm), (xm - mu / 2, xm + mu / 2, zm + mr, lz1 - tr)):
        lb.boxb(trim, a, b, yl0, yl1, c, e)
    pz = ((lz0 + br, zm), (zm + mr, lz1 - tr))
    px = ((lx0 + st, xm - mu / 2), (xm + mu / 2, lx1 - st))
    for (c, e) in pz:
        for (a, b) in px:
            lb.boxb(trim, a - 0.002, b + 0.002, yl0 + 0.009, yl1 - 0.009, c - 0.002, e + 0.002)
            # a small ovolo bead round the panel, in the corner against the stiles and rails
            for (q0, q1, r0, r1) in ((a, b, c, c + 0.008), (a, b, e - 0.008, e), (a, a + 0.008, c, e), (b - 0.008, b, c, e)):
                lb.boxb(trim, q0, q1, yl0 + 0.004, yl0 + 0.010, r0, r1)
    brass = P.brass
    # lever handle on a round rose, and a keyhole plate under it (room side, at the x0 edge)
    hx, hz = lx0 + 0.062, 1.00
    lb.cyl(brass, (hx, yl0 - 0.004, hz), 0.026, 0.008, rot=(90, 0, 0), seg=24)
    lb.cyl(brass, (hx, yl0 - 0.026, hz), 0.009, 0.040, rot=(90, 0, 0), seg=14)
    lb.box(brass, (hx + 0.060, yl0 - 0.050, hz), (0.130, 0.016, 0.014))
    lb.cyl(brass, (hx + 0.122, yl0 - 0.050, hz), 0.010, 0.016, rot=(90, 0, 0), seg=14)
    lb.box(brass, (hx, yl0 - 0.002, hz - 0.085), (0.034, 0.004, 0.064))
    lb.box(P.black, (hx, yl0 - 0.0045, hz - 0.090), (0.008, 0.002, 0.018))
    for zk in (0.24, 1.80):                       # hinge knuckles at the x1 edge
        lb.cyl(brass, (lx1 + 0.001, yl0 - 0.004, zk), 0.008, 0.10, seg=12)
    leaf = lb.finish("door", bevel=0.0015, bevel_seg=1)
    C.delete_faces(leaf, "+y", within=((-1, yl1 - 0.001, -1), (R["w"] + 1, d + 1, 4)))
    C.tag(leaf, atlas=DOOR_ATLAS, lm_density=1.0, prop=None)
    leaf["rb_skip"] = 1
    # the hall light under the door: a warm emissive strip behind the gap (live; no prop)
    gb = G.Builder()
    from lib.palette import mat
    gb.boxb(mat.led("door_hall_glow", "#ffc285", strength=3.0), x0, x1, d + 0.095, d + 0.100, 0.0, 0.06)
    glow = gb.finish("door__gap_glow")
    C.tag(glow, live=True)
    return [frame, leaf, glow]


# ----------------------------------------------------------------------------- sky dome (look pass 8)
SKY_DOME = dict(radius=10.0, centre_z=1.60, az=(-89.0, 89.0), el=(-80.0, 88.0), step=10.0, stretch_to=30.0)

MOON_Z = 1.835
CLOUD_Z = 1.47


def sky_plane(home_pos):
    """Backdrop placement (gate A change 3): the moon in the upper right pane from home, the
    cloud filling the lower window. Solved from the home camera position."""
    W = LY.WINDOW
    y_sky = -1.45
    cam = Vector(home_pos)
    moon_uv = (0.497, 0.174)          # in hero-bg.jpg, from the top-left
    cloud_v = 0.46                     # the cloud tops either side of the moon's column
    pane_x = (W["x0"] + W["frame"] + W["mullion_x"] - 0.03) / 2      # centre of the right pane in the picture
    # look pass 3 (review defect 3): v2 sank the cloud band to a sliver at the sill to get the moon
    # into the upper right pane. Now the moon sits high in that pane, just under the blind, and the
    # cloud tops reach ~45 % of the way up both panes (visible glass z ~1.13 to 1.94)
    moon_win = Vector((pane_x - 0.02, -0.06, MOON_Z))
    cloud_win = Vector((pane_x + 0.08, -0.06, CLOUD_Z))

    def hit(p):
        d = p - cam
        s = (y_sky - cam.y) / d.y
        return cam + d * s

    pm, pc = hit(moon_win), hit(cloud_win)
    H = (pm.z - pc.z) / (cloud_v - moon_uv[1])
    Wd = H * 1.5
    # seen from the room (looking -Y) picture-right is -X, so u runs from x1 down to x0
    x1 = pm.x + moon_uv[0] * Wd
    ztop = pm.z + moon_uv[1] * H
    return dict(x0=x1 - Wd, x1=x1, z0=ztop - H, z1=ztop, y=y_sky)


# look pass 5 (review defect 6): close-up cameras looked through the window at steep angles and
# saw the plane far past the photo (photo UV -0.45..1.64 across, -0.72..1.32 up, measured over the
# 30 frames at their orbit extremes: .work/look5/skyuv.py), where the texture mirrored into a
# Rorschach seam. Now the texture carries its own surround: the photo at full size in the middle
# and a soft graded band round it (edge pixels carried out, blurred more with distance; the top
# toward a deeper navy, the bottom toward a dusky haze under the cloud bank), and the plane is a
# 3 x 3 grid whose outer ring maps onto that band. Every UV on the plane is inside 0..1, so the
# texture's wrap mode never matters.
SKY_TEX = dict(width=2048, pad_x=256, pad_y=192, quality=86, version=2)
# Look pass 6 (review defect 6, what replaced the mirror): the band was the photo's edge pixels
# carried straight out and blurred by at most 64 px, so every cloud edge on the border became a
# streak across the band (vertical streaks under the photo, a stretched smear beside it), the
# photo ended in a visible seam, and the bottom band was graded to a saturated red. Now the blur
# grows with the distance from the photo, from nothing 56 px inside its border to 340 px (96 px
# beside the photo) a third of the way into the band: a blur that wide runs along the border, so
# the band keeps only the border's slow colour profile (navy above, peach where the cloud bank is)
# and no streak survives;
# there is no seam because the blur starts inside the photo. The bottom band then falls from the
# cloud bank's peach to a dusky slate, the top to a deeper navy, both taken from the photo.
_SKY_CODE = r"""
import sys
import numpy as np
from PIL import Image, ImageFilter
src, dst, W, P, Q, q = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])
im = Image.open(src).convert("RGB")
im = im.crop((4, 4, im.size[0] - 4, im.size[1] - 4))      # the photo's own border rows are dark
if im.size[0] != W:
    im = im.resize((W, round(im.size[1] * W / im.size[0])), Image.LANCZOS)
a = np.asarray(im).astype(np.float32) / 255.0
H = a.shape[0]
big = np.pad(a, ((Q, Q), (P, P), (0, 0)), mode="edge")
def blur(x, r):
    u8 = (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
    small = Image.fromarray(u8)
    if r > 40:                                           # wide blurs at quarter size (smooth anyway)
        w, h = small.size
        small = small.resize((w // 4, h // 4), Image.BOX).filter(ImageFilter.GaussianBlur(r / 4)).resize((w, h), Image.BICUBIC)
    else:
        small = small.filter(ImageFilter.GaussianBlur(r))
    return np.asarray(small).astype(np.float32) / 255.0
# under and over the photo the border's profile runs across the picture (cloud tops): the widest
# blur. Beside it the profile runs up the picture (navy down to the cloud bank) and must survive:
# a blur just wide enough to take the row streaks out
def pyramid(radii):
    return [big] + [blur(big, r) for r in radii]
lev_tb, lev_side = pyramid((6.0, 20.0, 60.0, 160.0, 340.0)), pyramid((6.0, 16.0, 36.0, 64.0, 96.0))
yy, xx = np.mgrid[0:H + 2 * Q, 0:W + 2 * P]
dx = np.maximum(P - xx, xx - (P + W - 1)).astype(np.float32)      # signed: < 0 inside the photo
dy = np.maximum(Q - yy, yy - (Q + H - 1)).astype(np.float32)
e = np.where((dx > 0) & (dy > 0), np.sqrt(np.maximum(dx, 0) ** 2 + np.maximum(dy, 0) ** 2), np.maximum(dx, dy))
# blur level along the signed distance: level 0 up to 56 px inside, the widest from 70 px outside
stops = (-56.0, -36.0, -18.0, 0.0, 28.0, 70.0)
lv = np.interp(e, stops, np.arange(len(stops), dtype=np.float32))
side = np.clip((dx - dy) / 96.0 + 0.5, 0.0, 1.0)[..., None]       # 1 beside the photo, 0 above/below
out = np.zeros_like(big)
for i in range(len(lev_tb)):
    wgt = np.clip(1.0 - np.abs(lv - i), 0.0, 1.0)[..., None]
    out += (lev_side[i] * side + lev_tb[i] * (1.0 - side)) * wgt
top = (np.clip((Q - yy) / Q, 0, 1) ** 1.2)[..., None]
bot = (np.clip((yy - (Q + H - 1)) / Q, 0, 1) ** 0.8)[..., None]
navy = a[:8].reshape(-1, 3).mean(0)
edge = a[-8:].reshape(-1, 3).mean(0)
lum = float(edge @ np.array([0.2126, 0.7152, 0.0722]))
# under the cloud bank: the bank's own colour, half way to grey, pulled toward the sky's navy and darker
haze = (0.5 * edge + 0.5 * lum) * 0.45 + navy * 0.40
out = out * (1 - 0.8 * top) + (navy * 0.7) * 0.8 * top
out = out * (1 - 0.85 * bot) + haze * 0.85 * bot
Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)).save(dst, "JPEG", quality=q, optimize=True,
                                                                     progressive=True)
print(out.shape[1], out.shape[0], H)
"""


def sky_texture():
    """The padded sky (see SKY_TEX), cached in .work/build/tex. Returns (path, (W, H), photo_h)."""
    import subprocess
    tex = S.TEX_DIR / "sky_padded.jpg"
    stamp = S.TEX_DIR / "sky_padded.version"
    T = SKY_TEX
    key = f"{T['version']}:{T['width']}:{T['pad_x']}:{T['pad_y']}:{T['quality']}"
    if not tex.exists() or not stamp.exists() or stamp.read_text().strip() != key:
        tex.parent.mkdir(parents=True, exist_ok=True)
        p = subprocess.run([S._system_python(), "-P", "-c", _SKY_CODE, str(REF / "hero-bg.jpg"), str(tex),
                            str(T["width"]), str(T["pad_x"]), str(T["pad_y"]), str(T["quality"])],
                           capture_output=True, text=True)
        if p.returncode != 0:
            raise RuntimeError(f"sky texture failed: {p.stderr[-1200:]}")
        stamp.write_text(key)
    img = bpy.data.images.load(str(tex), check_existing=True)
    w, h = img.size
    return tex, img, (w, h), h - 2 * T["pad_y"]


def _dome_dir(az, el):
    """Unit direction from the dome centre: az (degrees) from -Y toward +X, el up from horizontal."""
    a, e = math.radians(az), math.radians(el)
    return Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))


def _dome_angles(p, centre):
    d = (Vector(p) - centre).normalized()
    return math.degrees(math.atan2(d.x, -d.y)), math.degrees(math.asin(max(-1.0, min(1.0, d.z))))


def build_sky(home_pos):
    """Look pass 8: the sky is a dome segment (radius SKY_DOME, centred on the window at its
    middle height) instead of a flat plane 1.45 m out: walking up to the window gives it real
    parallax and no reachable eye position sees an edge (it covers every direction out of the
    window: azimuth +-89, elevation -80..88 degrees). UV0 maps the padded sky texture (room.
    sky_texture) linearly in azimuth and elevation, the photo in the middle cell exactly where the
    home camera saw it on the old plane (its corners are projected from home onto the dome), the
    soft band round it stretched to the dome's edges."""
    sp = sky_plane(home_pos)
    _tex, img, (TW, TH), PH = sky_texture()
    try:
        img.colorspace_settings.name = "sRGB"
    except TypeError:
        pass
    m = bpy.data.materials.new("sky_photo")
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = S.linear_twin(img)
    tex.extension = "EXTEND"
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = SKY_STRENGTH
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    m.cycles.emission_sampling = "NONE"
    m.use_backface_culling = True
    W = LY.WINDOW
    SD = SKY_DOME
    centre = Vector(((W["x0"] + W["x1"]) / 2, 0.0, SD["centre_z"]))
    cam = Vector(home_pos)

    def onto_dome(p):
        """Where the ray from home through p (on the old plane) meets the dome."""
        dvec = (Vector(p) - cam).normalized()
        oc = cam - centre
        b = oc.dot(dvec)
        c = oc.dot(oc) - SD["radius"] ** 2
        tt = -b + math.sqrt(b * b - c)
        return cam + dvec * tt

    zm = (sp["z0"] + sp["z1"]) / 2
    xm = (sp["x0"] + sp["x1"]) / 2
    az_x1 = _dome_angles(onto_dome((sp["x1"], sp["y"], zm)), centre)[0]     # picture-left edge (u = px)
    az_x0 = _dome_angles(onto_dome((sp["x0"], sp["y"], zm)), centre)[0]     # picture-right edge
    el_z0 = _dome_angles(onto_dome((xm, sp["y"], sp["z0"])), centre)[1]
    el_z1 = _dome_angles(onto_dome((xm, sp["y"], sp["z1"])), centre)[1]
    px, py = SKY_TEX["pad_x"] / TW, SKY_TEX["pad_y"] / TH
    import numpy as _np
    # u falls as azimuth rises (+X is picture-left from the room); v rises with elevation.
    # The home camera sees the photo through the window between az_home_lo and az_home_hi; that
    # stretch is mapped exactly as the old plane showed it. The photo's part picture-left of it is
    # stretched out to SD["stretch_to"] degrees, so looking straight out of the window (azimuth
    # about 0) still meets the photo's clouds rather than the soft band round it
    u_lin = lambda az: px + (az_x1 - az) / (az_x1 - az_x0) * (1.0 - 2 * px)
    home_az = [_dome_angles(onto_dome(cam + (Vector((xw, 0.0, zw)) - cam) * 1.0), centre)[0]
               for xw in (W["x0"], W["x1"]) for zw in (W["z0"], W["z1"])]
    az_keep = max(home_az) + 4.0                 # + orbit and lean margin
    if az_x0 < az_keep < az_x1:
        pts = [(SD["az"][1], 0.0), (SD["stretch_to"], px), (az_keep, u_lin(az_keep)), (az_x0, 1.0 - px), (SD["az"][0], 1.0)]
    else:
        pts = [(SD["az"][1], 0.0), (az_x1, px), (az_x0, 1.0 - px), (SD["az"][0], 1.0)]
    u_of = lambda az: float(_np.interp(-az, [-a for a, _u in pts], [u for _a, u in pts]))
    v_of = lambda el: float(__import__("numpy").interp(el, [SD["el"][0], el_z0, el_z1, SD["el"][1]], [0.0, py, 1.0 - py, 1.0]))
    # grid lines: regular steps plus the photo's own edges (so the middle cell is exact)
    def lines(lo, hi, extra):
        vals = set(round(lo + k * SD["step"], 4) for k in range(int((hi - lo) / SD["step"]) + 1))
        vals |= {round(v, 4) for v in extra} | {lo, hi}
        return sorted(vals)
    azs = lines(SD["az"][0], SD["az"][1], [a for a, _u in pts] + [(az_x0 + az_x1) / 2])
    els = lines(SD["el"][0], SD["el"][1], (el_z0, el_z1, (el_z0 + el_z1) / 2))
    verts, uvv = [], []
    for el in els:
        for az in azs:
            verts.append(tuple(centre + _dome_dir(az, el) * SD["radius"]))
            uvv.append((u_of(az), v_of(el)))
    na = len(azs)
    faces = [(j * na + i, j * na + i + 1, (j + 1) * na + i + 1, (j + 1) * na + i) for j in range(len(els) - 1) for i in range(na - 1)]
    me = bpy.data.meshes.new("sky_backdrop")
    me.from_pydata(verts, [], faces)
    me.update()
    uv = me.uv_layers.new(name=C.UV0)
    for li, lp in enumerate(me.loops):
        uv.data[li].uv = uvv[lp.vertex_index]
    me.materials.append(m)
    ob = C._link(bpy.data.objects.new("sky_backdrop", me))
    # every cell must face the dome's centre (into the room)
    flip = sum(1 for p in me.polygons if p.normal.dot(centre - p.center) < 0) > len(me.polygons) / 2
    if flip:
        me.flip_normals()
    assert all(p.normal.dot(centre - p.center) > 0 for p in me.polygons), "sky dome cells must face the room"
    C.tag(ob, live=True)
    ob.visible_diffuse = False
    ob.visible_shadow = False
    ob["sky_strength"] = SKY_STRENGTH
    sp = dict(sp, dome=dict(SD, centre=tuple(centre), az_photo=(az_x0, az_x1), el_photo=(el_z0, el_z1)))
    C.log(f"sky dome r {SD['radius']} m: photo at azimuth {az_x0:.1f}..{az_x1:.1f} (home sees up to {az_keep:.1f}; "
          f"stretched to {SD['stretch_to']}), elevation {el_z0:.1f}..{el_z1:.1f} deg; {len(faces)} cells")
    return ob, sp


def export_material_for_sky(ob):
    """Flat emission stand-in used for the glb (the engine draws public/room/tex/sky.jpg on it
    with this strength); keeps the photo out of the glb."""
    m = bpy.data.materials.get("sky_export") or M.material("sky_export", "#000000", roughness=1.0,
                                                             emission=(1.0, 1.0, 1.0), strength=SKY_STRENGTH)
    return m


def build(home_pos):
    walls = build_walls()
    ceiling = build_ceiling()
    door_frame, door, door_glow = build_door()
    floor = build_floor()
    skirting = build_skirting()
    window, glass = build_window()
    blind, roller = build_blind()
    rug, rug_fringe = build_rug()
    sky, sp = build_sky(home_pos)
    bounce = build_bounce()
    return dict(walls=walls, ceiling=ceiling, floor=floor, skirting=skirting, window=window, window_glass=glass,
                blind=blind, blind_roller=roller, rug=rug, rug_fringe=rug_fringe, sky_backdrop=sky, bounce=bounce, door_frame=door_frame,
                door=door, door__gap_glow=door_glow, sky_plane=sp)
