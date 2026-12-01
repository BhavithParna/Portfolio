"""Furniture: the L-shaped walnut desk with its black steel frame, the drawer unit under the
long arm (its middle drawer front is the `drawer` prop, props/drawer.py), the desk chair with a
rust-ember hoodie over the back, two wall shelves with brackets, and the low cabinet that
carries the TV. No bed corner (cut at gate A, change 7).

Each piece is built in local space (front toward -Y) and placed from layout.FURNITURE.
build() -> dict name -> Object. Atlas 'furniture'.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import layout as LY  # noqa: E402
from lib import common as C  # noqa: E402
from lib import geo as G  # noqa: E402
from lib import prop as PR  # noqa: E402
from lib import surfaces as S  # noqa: E402
from lib.palette import P  # noqa: E402

ATLAS = "furniture"


def _tag(o, density=1.0, albedo=None):
    C.tag(o, atlas=ATLAS, lm_density=density)
    if albedo:
        o["albedo"] = albedo
    return o


def build_desk():
    """L-shaped top in room coordinates: long arm x 0.02-2.20, y 0.02-0.74; short arm
    x 0.02-0.66, y 0.74-2.15; top at z 0.715-0.75, rounded edges."""
    z0, z1 = 0.715, LY.DESK_Z
    poly = [(0.02, 0.02), (2.20, 0.02), (2.20, 0.74), (0.66, 0.74), (0.66, 2.15), (0.02, 2.15)]
    b = G.Builder()
    # look pass 6 (review defect 5 residue, the thin gold line under the long arm's front edge): the
    # slab's lower front bevel, 4 mm of varnished walnut tilted down and out, is seen at a grazing
    # angle from every desk close-up and mirrored the reflection panorama's lamp-lit rug as a gold
    # line. The slab is built 2 cm too deep, bevelled, and cut off flat at its real underside, so
    # only the top edge is rounded and the front face runs straight down to a sharp lower edge
    b.prism(S.walnut_material("desk_walnut_proc", tone=1.05, roughness=0.58), poly, z0 - 0.02, z1)
    top = b.finish("desk", bevel=0.009, bevel_seg=3)
    _cut_flat_below(top, z0)
    _tag(top, 1.7, 2048)            # look pass 2: the hero surface, fine grain needs the texels
    top["albedo_np"] = "desk"       # numpy wood (lib/surfaces.np_albedo), grain through prop holes

    f = G.Builder()
    S_ = P.powder
    legs = ((2.16, 0.06), (2.16, 0.70), (0.06, 0.06), (0.62, 0.70), (0.06, 2.11), (0.62, 2.11))
    for (x, y) in legs:
        f.boxb(S_, x - 0.02, x + 0.02, y - 0.02, y + 0.02, 0.0, z0)
    a0, a1 = 0.655, z0
    f.boxb(S_, 0.08, 2.14, 0.045, 0.07, a0, a1)        # back rail, long arm
    f.boxb(S_, 0.045, 0.07, 0.08, 2.09, a0, a1)        # back rail, short arm
    f.boxb(S_, 2.14, 2.18, 0.08, 0.68, a0, a1)
    f.boxb(S_, 0.08, 0.60, 2.09, 2.13, a0, a1)
    f.boxb(S_, 0.60, 0.64, 0.74, 2.09, a0, a1)
    f.boxb(S_, 0.64, 2.14, 0.68, 0.72, a0, a1)
    # low stretchers between the legs
    f.boxb(S_, 0.08, 2.14, 0.05, 0.07, 0.10, 0.12)
    f.boxb(S_, 0.05, 0.07, 0.08, 2.09, 0.10, 0.12)
    frame = f.finish("desk_frame", bevel=0.002, bevel_seg=1)
    _tag(frame, 0.8)
    return [top, frame]


def _cut_flat_below(ob, z):
    """Remove everything of `ob` below height z and close the cut with one flat face (facing down)."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6, plane_co=(0, 0, z),
                                 plane_no=(0, 0, -1), clear_outer=True)
    edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
    caps = bmesh.ops.holes_fill(bm, edges=edges, sides=0)["faces"]
    assert caps, f"{ob.name}: the cut at z {z} did not close"
    mi = max((f.material_index for f in bm.faces), default=0)
    for f in caps:
        f.normal_update()
        if f.normal.z > 0:
            f.normal_flip()
        f.smooth = False
        f.material_index = min(f.material_index, mi)
    bm.to_mesh(ob.data)
    bm.free()
    me = ob.data
    me.update()
    # the cut's new corners carry interpolated custom normals (tilted up to 15 degrees): each takes
    # the normal of the corner straight above it on the same face, levelled; the cap looks down
    cn = [c.vector.copy() for c in me.corner_normals]
    for p in me.polygons:
        lis = list(p.loop_indices)
        cos = [me.vertices[me.loops[li].vertex_index].co for li in lis]
        for li, co in zip(lis, cos):
            if co.z > z + 1e-5:
                continue
            if p.normal.z < -0.9:
                cn[li] = Vector((0.0, 0.0, -1.0))
                continue
            above = [(lj, cj) for lj, cj in zip(lis, cos) if cj.z > z + 1e-5 and abs(cj.x - co.x) < 1e-5 and abs(cj.y - co.y) < 1e-5]
            n = cn[max(above, key=lambda t: t[1].z)[0]].copy() if above else p.normal.copy()
            n.z = 0.0
            cn[li] = n.normalized() if n.length > 1e-6 else p.normal.copy()
    me.normals_split_custom_set([tuple(n) for n in cn])
    me.update()


def build_drawers():
    """Drawer unit, local: x +-0.22, front at y -0.30, height 0.68. The middle slot
    (z 0.24-0.46) is left for the `drawer` prop."""
    b = G.Builder()
    W = P.walnut
    b.boxb(W, -0.22, 0.22, -0.30, 0.28, 0.03, 0.68)
    b.boxb(P.walnut_dark, -0.21, 0.21, -0.29, 0.27, 0.0, 0.03)
    for (z0, z1) in ((0.465, 0.675), (0.035, 0.235)):
        b.boxb(W, -0.215, 0.215, -0.32, -0.30, z0, z1)
        zc = (z0 + z1) / 2 + 0.06
        b.boxb(P.steel, -0.07, 0.07, -0.335, -0.32, zc - 0.006, zc + 0.006)
        for sx in (-1, 1):
            b.boxb(P.steel, sx * 0.07 - 0.005, sx * 0.07 + 0.005, -0.335, -0.32, zc - 0.012, zc + 0.006)
    ob = b.finish("drawers", bevel=0.003, bevel_seg=2)
    return [_tag(ob, 1.0)]


# ----------------------------------------------------------------------------- soft shapes
# Look pass 2: the chair and the hoodie were boxes and straight tubes (the most visible object
# in the home view, dead centre). These helpers give rounded cushions and swept, wrinkled cloth.

def _rrect(w, d, r, n=6):
    """Rounded rectangle w x d centred on the origin, corner radius r, counter-clockwise."""
    r = max(min(r, w / 2 - 1e-4, d / 2 - 1e-4), 1e-4)
    pts = []
    for (cx, cy, a0) in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180),
                         (w / 2 - r, -d / 2 + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def _cushion(b, paint, w, d, h, r_plan, r_edge, crown=0.0, warp=None, n=6, edge_rings=4):
    """Pillow-like slab, local: plan w x d (rounded rectangle) centred on the origin, z 0..h,
    edges rounded with r_edge, the top domed by `crown`. warp(x, y, z) -> (x, y, z) bends it
    into place. Closed and smooth; returns its faces."""
    re = min(r_edge, h / 2 - 1e-4)
    prof = []                                   # (inset, z), bottom to top
    for k in range(edge_rings + 1):
        phi = (math.pi / 2) * (1 - k / edge_rings)
        prof.append((re * (1 - math.cos(phi)), re * (1 - math.sin(phi))))
    for k in range(1, edge_rings + 1):
        phi = (math.pi / 2) * k / edge_rings
        prof.append((re * (1 - math.cos(phi)), h - re + re * math.sin(phi)))
    rings = [[(x, y, z) for (x, y) in _rrect(w - 2 * i, d - 2 * i, r_plan - i, n)] for (i, z) in prof]
    ti = prof[-1][0]
    for s in (0.75, 0.48, 0.22):
        rings.append([(x * s, y * s, h + crown * (1 - s * s)) for (x, y) in _rrect(w - 2 * ti, d - 2 * ti, r_plan - ti, n)])
    W = warp or (lambda x, y, z: (x, y, z))
    bm = b.bm
    V = [[bm.verts.new(W(*p)) for p in ring] for ring in rings]
    ct = bm.verts.new(W(0.0, 0.0, h + crown))
    cb = bm.verts.new(W(0.0, 0.0, 0.0))
    m = len(V[0])
    faces = []
    for i in range(len(V) - 1):
        a, c = V[i], V[i + 1]
        for k in range(m):
            faces.append(bm.faces.new((a[k], a[(k + 1) % m], c[(k + 1) % m], c[k])))
    for k in range(m):
        faces.append(bm.faces.new((V[-1][k], V[-1][(k + 1) % m], ct)))
        faces.append(bm.faces.new((V[0][(k + 1) % m], V[0][k], cb)))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return b._tag(faces, paint, True)


def _call(f, t):
    return f(t) if callable(f) else f


def _sweep(b, paint, pts, radius, *, seg=12, n=6, flat=1.0, flat_dir=None, wrinkle=None, cap=True):
    """Tube along a Catmull-Rom curve: radius(t), section flattened by flat(t) along flat_dir(t)
    (a world vector, the thin direction; default the curve's own frame), wrinkle(t, angle) a
    radial multiplier (t = 0..1 along the length). Returns faces."""
    Pp = G.catmull(pts, n)
    L = [0.0]
    for i in range(1, len(Pp)):
        L.append(L[-1] + (Pp[i] - Pp[i - 1]).length)
    tot = max(L[-1], 1e-9)
    T = []
    for i in range(len(Pp)):
        t = (Pp[min(i + 1, len(Pp) - 1)] - Pp[max(i - 1, 0)])
        T.append(t.normalized())
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    N = T[0].cross(up).normalized()
    bm = b.bm
    rings = []
    for i, p in enumerate(Pp):
        if i > 0:
            ax = T[i - 1].cross(T[i])
            if ax.length > 1e-9:
                N = Matrix.Rotation(T[i - 1].angle(T[i]), 3, ax.normalized()) @ N
        t = L[i] / tot
        if flat_dir is not None:
            fd = Vector(_call(flat_dir, t))
            pr = fd - T[i] * fd.dot(T[i])
            if pr.length > 1e-4 or i == 0:
                Bv = pr.normalized() if pr.length > 1e-9 else T[i].cross(N).normalized()
            Nv = Bv.cross(T[i]).normalized()
        else:
            Nv = N
            Bv = T[i].cross(N).normalized()
        r, f = _call(radius, t), _call(flat, t)
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            m = wrinkle(t, a) if wrinkle else 1.0
            ring.append(bm.verts.new(p + Nv * (math.cos(a) * r * m) + Bv * (math.sin(a) * r * f * m)))
        rings.append(ring)
    faces = []
    for i in range(len(rings) - 1):
        for k in range(seg):
            faces.append(bm.faces.new((rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k])))
    if cap:
        faces.append(bm.faces.new(rings[0][::-1]))
        faces.append(bm.faces.new(rings[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return b._tag(faces, paint, True)


def _sstep(e0, e1, x):
    t = min(max((x - e0) / (e1 - e0), 0.0), 1.0)
    return t * t * (3 - 2 * t)


# chair, local: sitter faces -Y, backrest at +Y, base centre on the floor
CHAIR = dict(seat_z=0.415, seat_h=0.065, seat_w=0.49, seat_d=0.47,
             back_z0=0.53, back_h=0.42, back_w=0.46, back_t=0.055, shell_t=0.018, back_y0=0.19, back_tilt=12.0, back_R=0.55)
CHAIR_FABRIC = G.paint("#5a524b", "fabric")      # warm mid grey: v1's near-black read as a dark slab
CHAIR_PLASTIC = G.paint("#1d1d1f", "satin")


def _back_front(x, z):
    """y of the backrest's front face (before its crown) at (x, z): leans back, wraps round the
    sitter in plan, a lumbar swell low down."""
    c = CHAIR
    return (c["back_y0"] + (z - c["back_z0"]) * math.tan(math.radians(c["back_tilt"])) - x * x / (2 * c["back_R"])
            - 0.016 * math.exp(-((z - 0.63) / 0.07) ** 2))


def _chair_body():
    c = CHAIR
    b = G.Builder()
    # 5-star base: tapered, drooping aluminium arms, twin-wheel castors turned every which way
    b.cyl(CHAIR_PLASTIC, (0, 0, 0.118), 0.040, 0.05, r2=0.034, seg=24)
    rng = __import__("random").Random(5)
    for k in range(5):
        a = math.radians(90 + 72 * k + 8)
        ca, sa = math.cos(a), math.sin(a)
        prof = [(0.02, 0.128), (0.10, 0.122), (0.19, 0.105), (0.27, 0.086), (0.305, 0.083)]
        pts = [(r * ca, r * sa, z) for (r, z) in prof]
        _sweep(b, P.alu, pts, lambda t: 0.021 - 0.007 * t, seg=12, n=4, flat=lambda t: 0.78 - 0.1 * t,
               flat_dir=(0, 0, 1))
        tip = Vector((0.297 * ca, 0.297 * sa, 0.0))
        b.cyl(CHAIR_PLASTIC, (tip.x, tip.y, 0.068), 0.011, 0.03, seg=12)                 # stem socket
        psi = math.radians(rng.uniform(0, 360))
        fwd = Vector((math.cos(psi), math.sin(psi), 0.0))
        wc = tip + fwd * 0.022 + Vector((0, 0, 0.025))
        side = Vector((-fwd.y, fwd.x, 0.0))
        rot = (90, 0, math.degrees(psi))
        for s in (-1, 1):
            q = wc + side * (0.0105 * s)
            b.cyl(CHAIR_PLASTIC, tuple(q), 0.025, 0.012, rot=rot, seg=20)               # wheels
        b.cyl(P.lightgrey, tuple(wc), 0.008, 0.033, rot=rot, seg=10)                     # axle cap
        hood = G.TRS(tuple(wc + Vector((0, 0, 0.012)) - fwd * 0.006), (0, 0, math.degrees(psi)))
        b.ell(CHAIR_PLASTIC, (0, 0, 0), (0.03, 0.0095, 0.027), M=hood, seg=16, rings=8, cut_below=0.0)
    # gas lift: telescoping shroud, chrome piston
    for (z, r, hh) in ((0.17, 0.027, 0.055), (0.225, 0.0245, 0.06), (0.275, 0.022, 0.05)):
        b.cyl(CHAIR_PLASTIC, (0, 0, z), r, hh, seg=24)
    b.cyl(P.chrome, (0, 0, 0.335), 0.0135, 0.08, seg=20)
    # mechanism, tension knob, height lever
    b.box(CHAIR_PLASTIC, (0, 0.02, 0.385), (0.20, 0.22, 0.04))
    b.cyl(CHAIR_PLASTIC, (0, -0.105, 0.382), 0.021, 0.035, rot=(90, 0, 0), seg=20)
    b.tube(CHAIR_PLASTIC, [(0.10, 0.07, 0.385), (0.17, 0.085, 0.38), (0.215, 0.075, 0.372)], 0.006, seg=8)
    b.box(CHAIR_PLASTIC, (0.225, 0.07, 0.371), (0.03, 0.022, 0.008), r=(0, -8, -10))
    # seat: shell and a cushion with a waterfall front edge
    sz = c["seat_z"]
    _cushion(b, CHAIR_PLASTIC, c["seat_w"] - 0.02, c["seat_d"] - 0.02, 0.022, 0.08, 0.008,
             warp=lambda x, y, z: (x, y, sz - 0.012 + z))

    def seat_warp(x, y, z):
        drop = 0.016 * _sstep(-0.10, -0.235, y) * (z / c["seat_h"] + 0.4)
        return (x, y, sz + z - drop)
    _cushion(b, CHAIR_FABRIC, c["seat_w"], c["seat_d"], c["seat_h"], 0.10, 0.03, crown=0.008, warp=seat_warp, n=7)
    # backrest: cushion and shell, curved round the sitter, leaning back
    zc = c["back_z0"] + c["back_h"] / 2

    def back_warp(t_tot, inset=0.0):
        def f(x, y, z):
            Z = zc + y
            return (x, _back_front(x, Z) + t_tot - z, Z)
        return f
    _cushion(b, CHAIR_FABRIC, c["back_w"], c["back_h"], c["back_t"], 0.075, 0.026, crown=0.010,
             warp=back_warp(c["back_t"]), n=7)
    _cushion(b, CHAIR_PLASTIC, c["back_w"] - 0.025, c["back_h"] - 0.03, c["shell_t"], 0.065, 0.008,
             warp=lambda x, y, z: (x, _back_front(x, zc + y) + c["back_t"] + c["shell_t"] - z, zc + y))
    # spine from the mechanism up behind the backrest
    yb = lambda z: _back_front(0.0, z) + c["back_t"] + c["shell_t"] + 0.011   # noqa: E731
    _sweep(b, CHAIR_PLASTIC, [(0, 0.08, 0.385), (0, 0.20, 0.372), (0, 0.27, 0.42), (0, yb(0.56), 0.56), (0, yb(0.70), 0.70)],
           0.032, seg=12, n=5, flat=0.33, flat_dir=(0, 1, 0))
    # armrests: bar under the seat, raked post, soft pad
    for s in (-1, 1):
        b.box(CHAIR_PLASTIC, (s * 0.19, 0.045, 0.392), (0.17, 0.05, 0.016))
        b.box(CHAIR_PLASTIC, (s * 0.268, 0.05, 0.515), (0.018, 0.05, 0.25), r=(-5, 0, 0))
        _cushion(b, CHAIR_PLASTIC, 0.074, 0.25, 0.026, 0.035, 0.011, crown=0.004,
                 warp=lambda x, y, z, s=s: (s * 0.268 + x, 0.035 + y, 0.636 + z))
    return b.finish("chair", bevel=0.0025, bevel_seg=2)


def _hoodie():
    """Rust hoodie thrown over the backrest: body hanging down the back with folds that grow
    toward the ribbed hem, shoulders over the top, the hood flopped forward over the front of the
    backrest with its drawstrings, one sleeve over the armrest, one hanging behind."""
    c = CHAIR
    H, Hd = P.hoodie, P.hoodie_dark
    rnd = __import__("random").Random(12)
    zc_top = c["back_z0"] + c["back_h"] - 0.0275          # centre of the backrest's rounded top edge
    t_all = c["back_t"] + c["shell_t"]

    def yc(x):
        return _back_front(x, zc_top) + t_all / 2

    rw = t_all / 2 + 0.0095                                 # wrap radius over the top

    def droop(x):
        return 0.12 * max(0.0, (abs(x) - 0.16) / 0.10) ** 2

    waves = [(rnd.uniform(0.045, 0.15), rnd.uniform(0, 6.283), rnd.uniform(0.4, 1.0)) for _ in range(7)]
    norm = sum(a for (_, _, a) in waves)

    def fold(x):
        return sum(a * math.sin(2 * math.pi * x / lam + ph) for (lam, ph, a) in waves) / norm

    # body sheet: a grid along x (u) and down the drape (s) -> solidified
    sb = G.Builder()
    nu, half = 34, 0.255
    path = []                                  # (kind, param) along the drape
    for k in range(5):
        path.append(("front", 0.07 * (1 - k / 5)))            # shoulders folding down the front
    for k in range(13):
        path.append(("arc", math.pi * (1 - k / 12)))
    hem0 = 0.44
    nback = 26
    for k in range(1, nback + 1):
        path.append(("back", (zc_top - hem0) * k / nback))
    rows = []
    for (kind, q) in path:
        row = []
        for i in range(nu + 1):
            x = -half + 2 * half * i / nu
            dz = droop(x)
            if kind == "front":
                z = zc_top - q                                     # follows the leaning backrest down
                y = _back_front(x, z) + t_all / 2 - rw - 0.007 - 0.006 * q / 0.07
            elif kind == "arc":
                rr = rw + 0.011 * max(0.0, -math.cos(q))          # stands a little off the cushion's face
                y, z = yc(x) + rr * math.cos(q), zc_top + rw * math.sin(q) * (1.0 + 0.25 * math.sin(q))
            else:
                s = q
                amp = 0.005 + 0.030 * _sstep(0.0, 0.34, s)
                y = yc(x) + rw + amp * fold(x + 0.04 * s) + 0.012 * _sstep(0.1, 0.4, s)
                z = zc_top - s + 0.010 * math.sin(2 * math.pi * x / 0.21 + 1.3) * _sstep(0.3, 0.48, s)
            row.append((x, y, z - dz))
        rows.append(row)
    bm = sb.bm
    V = [[bm.verts.new(p) for p in row] for row in rows]
    nrows = len(V)
    for j in range(nrows - 1):
        paint = Hd if j >= nrows - 4 else H                  # ribbed hem band
        fs = []
        for i in range(nu):
            fs.append(bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i])))
        sb._tag(fs, paint, True)

    # hood (look pass 3, review defect 4: v2's hood was a flat plate lying on the cushion, a bib):
    # now a soft bag draped OVER the backrest's top edge. It starts at the neck seam behind the top,
    # wraps over the edge with its crown puffed up off the cushion, and hangs ~11 cm down the front
    # to its opening, which has a rolled rim and the drawstrings. A little lopsided, a few creases.
    # (kept convex across the sheet: a dent let lib.prop's closed-pocket test take faces out)
    hood_x, skew = 0.012, 0.018
    q0, va, drop = 0.30 * math.pi, 0.62, 0.115

    def hood_g(u):
        return max(0.0, 1.0 - u * u) ** 0.75

    def hood_hw(v):
        return 0.118 - 0.022 * v + 0.010 * math.sin(math.pi * min(v / va, 1.0))

    def hood_puff(u, v):
        t = min(v / va, 1.0)
        arc = 0.040 * hood_g(u) * (0.42 + 0.58 * math.exp(-((t - 0.33) / 0.33) ** 2))
        if v <= va:
            return arc
        s_ = (v - va) / (1 - va)
        return arc * (1.0 - 0.55 * s_)

    def hood_pt(u, v):
        x = hood_x + u * hood_hw(v) + skew * v * (0.5 + 0.5 * u)
        crease = 0.0035 * math.sin(2.7 * math.pi * u + 3.1 * v + 0.6) * (1 - u * u) + 0.0025 * math.sin(5.0 * math.pi * v + 1.1 * u)
        off = 0.0105 + hood_puff(u, v) + crease * min(1.0, v * 3)
        if v <= va:
            q = q0 + (math.pi - q0) * (v / va)
            r = rw + off
            return (x, yc(x) + r * math.cos(q), zc_top + r * math.sin(q))
        z = zc_top - drop * (v - va) / (1 - va) - 0.012 * (1 - u * u) * ((v - va) / (1 - va)) ** 2
        return (x, _back_front(x, z) - (off + 0.0095), z)

    body = sb.finish("hoodie_body", solidify=0.006)

    h = G.Builder()
    nu_h, nv_h = 22, 22
    HV = [[h.bm.verts.new(hood_pt(-1 + 2 * i / nu_h, j / nv_h)) for i in range(nu_h + 1)] for j in range(nv_h + 1)]
    hf = [h.bm.faces.new((HV[j][i], HV[j][i + 1], HV[j + 1][i + 1], HV[j + 1][i])) for j in range(nv_h) for i in range(nu_h)]
    h.bm.normal_update()
    # outward: at the crown (v ~ va / 3) the outside faces up
    crown = [f for f in hf if abs(f.calc_center_median().x - hood_x) < 0.05]
    if sum(f.normal.z for f in crown) < 0:
        bmesh.ops.reverse_faces(h.bm, faces=hf)
    h._tag(hf, H, True)
    # the opening: a rolled rim along the front edge, the inside of the hood a dark crescent above it
    rim = [Vector(hood_pt(-1 + 2 * i / 14, 1.0)) for i in range(15)]
    rim = [Vector((p.x, p.y - 0.004, p.z - 0.003)) for p in rim]
    _sweep(h, Hd, [tuple(p) for p in rim], 0.0075, seg=10, n=3, flat=0.8, flat_dir=(0, 0, 1))
    # drawstrings: out of the opening's corners, hanging close to the cushion (thinner than v2's)
    for s_, sway in ((-1, 0.008), (1, -0.006)):
        e = Vector(hood_pt(s_ * 0.42, 1.0))
        a = Vector((e.x, _back_front(e.x, e.z - 0.008) - 0.013, e.z - 0.008))
        pts = [tuple(a), (a.x + 0.002 * s_, _back_front(a.x, a.z - 0.06) - 0.011, a.z - 0.06),
               (a.x + sway, _back_front(a.x, a.z - 0.13) - 0.010, a.z - 0.13),
               (a.x + sway * 1.3, _back_front(a.x, a.z - 0.175) - 0.009, a.z - 0.175)]
        _sweep(h, P.cream, pts, 0.0017, seg=6, n=5)
        end = Vector(pts[-1])
        h.cyl(P.lightgrey, tuple(end - Vector((0, 0, 0.007))), 0.0022, 0.014, seg=8)
    # sleeves (thin across their flat side, wrinkled, bunched toward the ribbed cuffs)
    def wr(seed):
        ph = [rnd.uniform(0, 6.283) for _ in range(3)]

        def f(t, a):
            bunch = 0.35 + 0.65 * _sstep(0.45, 0.95, t)
            return 1.0 + bunch * (0.075 * math.sin(2 * math.pi * t * 11 + ph[0] + 1.3 * math.cos(a))
                                  + 0.04 * math.sin(2 * math.pi * t * 23 + ph[1] + 2 * a))
        return f

    def fdir_r(t):
        w_on = _sstep(0.42, 0.52, t) * (1 - _sstep(0.62, 0.72, t))      # on the pad: thin vertically
        return (1.0 - w_on, 0.0, w_on * 1.2)

    sl = [(0.245, yc(0.245) + 0.02, zc_top + 0.02), (0.282, 0.22, 0.86), (0.296, 0.14, 0.765), (0.29, 0.075, 0.705),
          (0.27, 0.028, 0.692), (0.300, -0.010, 0.672), (0.322, -0.030, 0.60), (0.334, -0.038, 0.52), (0.338, -0.040, 0.47)]
    _sweep(h, H, sl, lambda t: 0.047 - 0.012 * t, seg=18, n=7, flat=0.52, flat_dir=fdir_r, wrinkle=wr(1), cap=False)
    _sweep(h, Hd, [(0.338, -0.040, 0.478), (0.339, -0.041, 0.445), (0.340, -0.041, 0.418)], 0.031, seg=14, n=3,
           flat=0.6, flat_dir=(1, 0, 0), wrinkle=lambda t, a: 1.0 + 0.03 * math.sin(a * 22))
    sl2 = [(-0.245, yc(-0.245) + 0.025, zc_top + 0.015), (-0.285, 0.30, 0.84), (-0.300, 0.33, 0.71), (-0.296, 0.345, 0.60),
           (-0.29, 0.342, 0.51)]
    _sweep(h, H, sl2, lambda t: 0.046 - 0.01 * t, seg=18, n=7, flat=0.55, flat_dir=(1, 0.15, 0), wrinkle=wr(2), cap=False)
    _sweep(h, Hd, [(-0.29, 0.342, 0.518), (-0.289, 0.341, 0.485), (-0.288, 0.34, 0.458)], 0.031, seg=14, n=3,
           flat=0.6, flat_dir=(1, 0, 0), wrinkle=lambda t, a: 1.0 + 0.03 * math.sin(a * 22))
    rest = h.finish("hoodie_parts")
    return _triangulate(G.join([body, rest], "chair_hoodie"))


def _triangulate(ob):
    """Cloth is curved everywhere, so its quads are not planar; the centre of such a quad lies a
    hair under its own surface, and lib.prop.remove_buried_faces' closed-pocket test then finds
    every ray blocked (by the quad's other triangle) and deletes the face: black holes in the
    hood and the sleeve. Triangles are planar, so their centres sit on the surface."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def build_chair():
    """Task chair (sitter faces local -Y, backrest at +Y) with the hoodie over the back."""
    body = _chair_body()
    hoodie = _hoodie()
    return [_tag(body, 1.0), _tag(hoodie, 1.3)]


def build_shelf(name, length, depth):
    """Wall shelf, local: back on y = 0, board toward -y, centred on x, board bottom at z 0."""
    b = G.Builder()
    b.boxb(S.walnut_material(f"{name}_walnut_proc", tone=0.95, roughness=0.62, axis="Y"), -length / 2, length / 2, -depth, 0.0, 0.0, 0.03)
    board = b.finish(name, bevel=0.003, bevel_seg=2)
    _tag(board, 1.0, 512)
    board["albedo_np"] = "shelf"
    k = G.Builder()
    # look pass 2: forged-look brackets: wall strap and arm with a quarter-circle brace, a small
    # scroll where the brace meets the strap, rounded ends, two screws
    from mathutils import Matrix as _M
    for x in (-length / 2 + 0.12, length / 2 - 0.12):
        k.boxb(P.steel, x - 0.011, x + 0.011, -0.006, 0.0, -0.15, 0.0)
        k.boxb(P.steel, x - 0.011, x + 0.011, -(depth - 0.035), 0.0, -0.007, 0.0)
        k.cyl(P.steel, (x, -0.003, -0.15), 0.011, 0.006, rot=(90, 0, 0), seg=16)
        k.cyl(P.steel, (x, -(depth - 0.035), -0.0035), 0.0035, 0.022, rot=(0, 90, 0), seg=10)
        L = 0.115
        Mb = _M.Translation((x, 0.0, 0.0)) @ _M.Rotation(math.radians(90), 4, "Y")
        k.arc(P.steel, (L, -L, 0.0), L - 0.0035, L + 0.0035, 90, 180, 0.008, seg=18, M=Mb)
        k.arc(P.steel, (0.135 - 0.012, -0.018, 0.0), 0.009, 0.0155, -60, 230, 0.008, seg=14, M=Mb)
        for zz in (-0.03, -0.12):
            k.cyl(P.chrome, (x, -0.0068, zz), 0.0038, 0.0025, rot=(90, 0, 0), seg=12)
    brackets = k.finish(f"{name}_brackets", bevel=0.001, bevel_seg=1)
    _tag(brackets, 0.8)
    return [board, brackets]


def build_cabinet():
    """Low cabinet, local: 0.80 x 0.40 x 0.48, two doors on the -y face, short tapered legs."""
    b = G.Builder()
    wal = S.walnut_material("cabinet_walnut_proc", tone=0.92, roughness=0.62)
    b.boxb(wal, -0.40, 0.40, -0.18, 0.20, 0.08, 0.48)
    for sx in (-1, 1):
        x0, x1 = (0.003, 0.395) if sx > 0 else (-0.395, -0.003)
        b.boxb(wal, x0, x1, -0.20, -0.18, 0.095, 0.465)
    body = b.finish("cabinet", bevel=0.004, bevel_seg=2)
    C.delete_faces(body, "+y")
    _tag(body, 1.0, 1024)
    body["albedo_np"] = "cabinet"
    h = G.Builder()
    for sx in (-1, 1):
        h.ell(P.brass, (sx * 0.035, -0.208, 0.33), (0.009, 0.009, 0.009), seg=12, rings=8)
        for sy in (-1, 1):
            h.cyl(P.walnut_dark, (sx * 0.35, sy * 0.15, 0.04), 0.018, 0.08, r2=0.012, seg=12)
    hw = h.finish("cabinet_hardware")
    _tag(hw, 1.0)
    return [body, hw]


def build():
    out = {}
    F = LY.FURNITURE
    for o in build_desk():
        out[o.name] = o
    objs = build_drawers()
    PR.place(objs, **F["drawers"])
    out.update({o.name: o for o in objs})
    objs = build_chair()
    PR.place(objs, **F["chair"])
    out.update({o.name: o for o in objs})
    for nm, sh in (("shelf_a", LY.SHELF_A), ("shelf_b", LY.SHELF_B)):
        objs = build_shelf(nm, sh["y1"] - sh["y0"], sh["x1"] - sh["x0"])
        PR.place(objs, **F[nm])
        out.update({o.name: o for o in objs})
    objs = build_cabinet()
    PR.place(objs, **F["cabinet"])
    out.update({o.name: o for o in objs})
    return out
