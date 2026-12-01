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
    R, W = LY.ROOM, LY.WINDOW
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
    # a stub of the right wall, so frames on the Luca side never look past the room's edge;
    # its open end is hidden from every validated camera (camera.py)
    right = C.box("wall_right", (t, RIGHT_STUB, z1 - z0), (R["w"], 0.0, z0), anchor="min", mat=plaster)
    C.delete_faces(right, "+x", "-z", "+z")
    C.delete_faces(right, "-y", within=((R["w"] - 1, -1, -1), (R["w"] + 1, 0.01, 4)))
    walls = C.join([back, left, right], "walls", weld=1e-4)
    _grid(walls)
    _wall_uv0(walls)
    walls["rb_grid"] = 1          # merged back after prop.remove_buried_faces
    C.tag(walls, atlas=ATLAS)
    return walls


def _wall_uv0(ob):
    """Look pass 7: UV0 onto the worn wallpaper image (lib/weartex.py: three strips at 376 px/m,
    back wall along x, bench wall along y, side stub along y; z bottom to top)."""
    from lib import weartex as WT
    R = LY.ROOM
    me = ob.data
    if C.UV0 not in me.uv_layers:
        me.uv_layers.new(name=C.UV0)
    uv = me.uv_layers[C.UV0].data
    W_, H_ = WT.WALL_SIZE
    for poly in me.polygons:
        n = poly.normal
        xs = [me.vertices[v].co.x for v in poly.vertices]
        if n.x > 0.5 and max(xs) < 0.01:
            strip, ax = "left", 1
        elif n.x < -0.5 and min(xs) > R["w"] - 0.01:
            strip, ax = "right", 1
        else:
            strip, ax = "back", 0
        x0, length = WT.STRIPS[strip]
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            a = min(max(co[ax], 0.0), length)
            uv[li].uv = ((x0 + a * WT.PXM) / W_, min(max((co.z - WT.Z0) / WT.ZH, 0.0), 1.0))
    for i in range(len(me.materials)):
        me.materials[i] = S.wall_material()
    ob["uv0_ready"] = 1


def build_bounce():
    R = LY.ROOM
    t = R["wall"]
    plaster = plain("plaster", WALL, roughness=0.92)
    ceil_m = plain("ceiling", "#cdbf9f", roughness=0.9)     # look pass 7: yellowed
    right = _bounce_only(C.box("bounce_wall_right", (t, R["d"] + t - RIGHT_STUB, R["h"] + 0.2), (R["w"], RIGHT_STUB, -0.05),
                               anchor="min", mat=plaster))
    front = _bounce_only(C.box("bounce_wall_front", (R["w"] + 2 * t, t, R["h"] + 0.2), (-t, R["d"], -0.05),
                               anchor="min", mat=plaster))
    ceiling = _bounce_only(C.box("bounce_ceiling", (R["w"] + 2 * t, R["d"] + 2 * t, 0.12), (-t, -t, R["h"]),
                                 anchor="min", mat=ceil_m))
    return [right, front, ceiling]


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
    # the right-wall stub (x = w): mirrored
    M_right = Matrix(((-1, 0, 0, R["w"]), (0, 0, 1, d), (0, 1, 0, 0), (0, 0, 0, 1)))
    b.prism(P.skirting, pr, 0.0, RIGHT_STUB - d, M=M_right)
    ob = b.finish("skirting", bevel=0.0015, bevel_seg=1)
    C.delete_faces(ob, "-z")
    C.delete_faces(ob, "-y", within=((-1, -1, -1), (R["w"] + 1, 0.001, 1)))
    C.delete_faces(ob, "-x", within=((-1, -1, -1), (0.001, R["d"] + 1, 1)))
    C.delete_faces(ob, "+x", within=((R["w"] - 0.001, -1, -1), (R["w"] + 1, R["d"] + 1, 1)))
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
    ob = C.join([ob, fr], "rug")
    S.planar_uv0(ob, axis="z", rect=(-w / 2, -d / 2, w / 2, d / 2))
    from lib import prop as PR
    PR.place([ob], (cx, cy, 0.0), yaw=R["yaw"])
    C.tag(ob, atlas=ATLAS, lm_density=1.0)
    ob["albedo"] = S.RUG["size"]
    return ob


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


def build_sky(home_pos):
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
    tex.extension = "EXTEND"      # never reached: every UV on the plane is inside 0..1
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = SKY_STRENGTH
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    m.cycles.emission_sampling = "NONE"
    m.use_backface_culling = True
    me = bpy.data.meshes.new("sky_backdrop")
    x0, x1, z0, z1, y = sp["x0"], sp["x1"], sp["z0"], sp["z1"], sp["y"]
    # the photo spans (x0..x1, z0..z1); the plane runs well past it so that every camera pose
    # the engine allows sees sky through the window. 3 x 3 grid: the middle cell is the photo, the
    # outer ring maps onto the texture's padding band (sky_texture)
    mx, mz = 3.0, 1.6
    px, py = SKY_TEX["pad_x"] / TW, SKY_TEX["pad_y"] / TH          # band widths in UV
    # seen from the room (looking -Y) picture-right is -X, so u runs from x1 + mx down to x0 - mx
    xs = [(x1 + mx, 0.0), (x1, px), (x0, 1.0 - px), (x0 - mx, 1.0)]
    zs = [(z0 - mz, 0.0), (z0, py), (z1, 1.0 - py), (z1 + mz, 1.0)]
    verts = [(xv, y, zv) for (zv, _) in zs for (xv, _) in xs]
    faces = [(j * 4 + i, j * 4 + i + 1, (j + 1) * 4 + i + 1, (j + 1) * 4 + i) for j in range(3) for i in range(3)]
    me.from_pydata(verts, [], faces)
    me.update()
    uvv = [(u, v) for (_, v) in zs for (_, u) in xs]
    uv = me.uv_layers.new(name=C.UV0)
    for li, lp in enumerate(me.loops):
        uv.data[li].uv = uvv[lp.vertex_index]
    me.materials.append(m)
    ob = C._link(bpy.data.objects.new("sky_backdrop", me))
    if ob.data.polygons[0].normal.y < 0:      # must face +Y (into the room)
        ob.data.flip_normals()
    assert all(p.normal.y > 0 for p in ob.data.polygons), "sky backdrop cells must face the room"
    C.tag(ob, live=True)
    # the window area light lights the room; the photo is for the camera and reflections
    ob.visible_diffuse = False
    ob.visible_shadow = False
    ob["sky_strength"] = SKY_STRENGTH
    return ob, sp


def export_material_for_sky(ob):
    """Flat emission stand-in used for the glb (the engine draws public/room/tex/sky.jpg on it
    with this strength); keeps the photo out of the glb."""
    m = bpy.data.materials.get("sky_export") or M.material("sky_export", "#000000", roughness=1.0,
                                                             emission=(1.0, 1.0, 1.0), strength=SKY_STRENGTH)
    return m


def build(home_pos):
    walls = build_walls()
    floor = build_floor()
    skirting = build_skirting()
    window, glass = build_window()
    blind, roller = build_blind()
    rug = build_rug()
    sky, sp = build_sky(home_pos)
    bounce = build_bounce()
    return dict(walls=walls, floor=floor, skirting=skirting, window=window, window_glass=glass, blind=blind,
                blind_roller=roller, rug=rug, sky_backdrop=sky, bounce=bounce, sky_plane=sp)
