"""Models for the Drake room skin (lib/room/skins/drake): built here in ROOM coordinates (Blender,
metres, Z up: plan/contract.md), exported one glb per object to .work/skins/drake/models/<name>.glb
with <name>.json = {"at": [x, y, z]} (the bottom centre of its bounding box, what
room-src/skin_object.py's --at wants with --yaw 0). bake.sh then bakes each one inside the room's
light with skin_object.py.

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        -P room-src/skins/drake/models.py -- [--only owl,chain] [--preview]

Every model is original (no third-party geometry). No logos, marks or text anywhere.

Materials are plain Principled materials named drk_*: the bake zeroes metal, so the skin's code
(index.ts, setup) sets metalness and roughness on the gold, diamond and glass materials by name.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOMSRC = HERE.parents[1]
sys.path.insert(0, str(ROOMSRC))

from lib import common as C  # noqa: E402
from lib import geo as G  # noqa: E402
from lib import materials as M  # noqa: E402

OUT = C.WORK / "skins" / "drake" / "models"

DESK_Z = 0.75
CAB_Z = 0.48


def mat(name, color, rough, metal=0.0):
    return M.material(f"drk_{name}", color, roughness=rough, metallic=metal)


def MATS():
    return dict(
        gold=mat("gold", "#E2B65C", 0.22, 1.0),
        gold_brushed=mat("gold_brushed", "#D8AE5A", 0.38, 1.0),
        lacquer=mat("lacquer", "#0B0908", 0.12),
        suede=mat("suede", "#110D0B", 0.95),
        leather=mat("leather", "#0E0B0A", 0.5),
        diamond=mat("diamond", "#F2F3F5", 0.04),
        dial=mat("dial", "#09090A", 0.25),
        glass=mat("glass", "#E6ECEE", 0.03),
        wine=mat("wine", "#D9BE84", 0.05),
        bottle=mat("bottle", "#0A0B0A", 0.08),
        ice=mat("ice", "#D8E2E8", 0.12),
        onyx=mat("onyx", "#0A0909", 0.1),
        marble=mat("marble", "#151312", 0.14),
    )


def smooth(ob, angle=40):
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    try:
        ob.data.set_sharp_from_angle(angle=math.radians(angle))
    except AttributeError:
        pass


# ---------------------------------------------------------------------------- the plaques
# Two framed gold discs on the back wall (y = 0), over the two graphic posters (neuron x 2.50,
# bands x 2.86, centres z 1.89 / 1.85, 0.297 x 0.42). Black lacquer frame with a thin gold fillet,
# black suede mount, a gold disc with fine grooves and a raised centre, a small blank gold plate.

PW, PH, PD = 0.335, 0.455, 0.032     # frame outer width, height, depth


def plaque(b, m, cx, cz, disc_r=0.118, seed=0):
    y0 = 0.004                        # off the wall
    fw = 0.026                        # frame moulding width
    # frame: four bars, mitred look by overlap; lacquer
    hw, hh = PW / 2, PH / 2
    for (x0, x1, z0, z1) in ((-hw, hw, hh - fw, hh), (-hw, hw, -hh, -hh + fw), (-hw, -hw + fw, -hh, hh), (hw - fw, hw, -hh, hh)):
        b.boxb(m["lacquer"], cx + x0, cx + x1, y0, y0 + PD, cz + z0, cz + z1)
    # gold fillet just inside the moulding
    fi = 0.004
    iw, ih = hw - fw, hh - fw
    for (x0, x1, z0, z1) in ((-iw, iw, ih - fi, ih), (-iw, iw, -ih, -ih + fi), (-iw, -iw + fi, -ih, ih), (iw - fi, iw, -ih, ih)):
        b.boxb(m["gold"], cx + x0, cx + x1, y0 + PD - 0.012, y0 + PD - 0.004, cz + z0, cz + z1)
    # suede mount, recessed
    b.boxb(m["suede"], cx - iw + fi, cx + iw - fi, y0, y0 + PD - 0.016, cz - ih + fi, cz + ih - fi)
    # the disc (faces -Y... built facing +Y: the room side), centred a little above the middle
    dz = cz + 0.045
    yf = y0 + PD - 0.016
    prof = [(0.0, 0.0)]
    # centre label: raised flat
    prof += [(0.0, 0.0045), (0.036, 0.0045), (0.038, 0.0030)]
    # the grooves: a fine ripple between r 0.042 and the rim
    n = 46
    r0, r1 = 0.042, disc_r - 0.006
    for i in range(n + 1):
        r = r0 + (r1 - r0) * i / n
        prof.append((r, 0.0030 + (0.00035 if i % 2 else 0.0)))
    prof += [(disc_r - 0.002, 0.0030), (disc_r, 0.0018), (disc_r, 0.0)]
    # spindle hole ring
    Mx = Matrix.Translation((cx, yf, dz)) @ Matrix.Rotation(math.radians(-90), 4, "X")
    b.lathe(m["gold"], prof, seg=96, M=Mx, sharp_deg=60)
    b.cyl(m["onyx"], (cx, yf + 0.0048, dz), 0.0045, 0.0012, rot=(-90, 0, 0), seg=24)
    # small blank plate under the disc
    b.boxb(m["gold_brushed"], cx - 0.06, cx + 0.06, yf, yf + 0.0025, cz - hh + fw + 0.045, cz - hh + fw + 0.072)


def build_plaques(m):
    b = G.Builder()
    plaque(b, m, 2.50, 1.875)
    plaque(b, m, 2.86, 1.875)
    ob = b.finish("drk_plaques", bevel=0.0015, bevel_seg=2)
    return [ob]


# ---------------------------------------------------------------------------- the desk set
# A black leather valet tray with gold corners in the lamp pool (between the lamp base (0.50, 0.42)
# and the mug (0.80, 0.50)), holding a gold watch with a diamond-set bezel and a black dial on a
# black leather strap (the gold chain lies beside it: build_chain).

TRAY_C = Vector((0.665, 0.625))
TRAY_YAW = -8.0


def build_desk(m):
    out = []
    R = Matrix.Translation((TRAY_C.x, TRAY_C.y, DESK_Z)) @ Matrix.Rotation(math.radians(TRAY_YAW), 4, "Z")
    tw, td, th = 0.19, 0.125, 0.016
    b = G.Builder()
    # tray: base + four low walls, leather; gold corner caps
    b.boxb(m["leather"], -tw / 2, tw / 2, -td / 2, td / 2, 0.0, 0.004, M=R)
    wt = 0.008
    for (x0, x1, y0, y1) in ((-tw / 2, tw / 2, -td / 2, -td / 2 + wt), (-tw / 2, tw / 2, td / 2 - wt, td / 2),
                             (-tw / 2, -tw / 2 + wt, -td / 2, td / 2), (tw / 2 - wt, tw / 2, -td / 2, td / 2)):
        b.boxb(m["leather"], x0, x1, y0, y1, 0.0, th, M=R)
    cs = 0.016
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (tw / 2 - cs / 2 + 0.0008), sy * (td / 2 - cs / 2 + 0.0008)
            b.boxb(m["gold"], x - cs / 2, x + cs / 2, y - cs / 2, y + cs / 2, -0.0004, th + 0.0012, M=R)
    out.append(b.finish("drk_tray", bevel=0.0018, bevel_seg=2))

    # the watch, lying dial up in the tray, a little left of centre, turned
    W = R @ Matrix.Translation((-0.028, 0.004, 0.004)) @ Matrix.Rotation(math.radians(24), 4, "Z")
    b = G.Builder()
    cr = 0.0205                        # case radius (41 mm)
    zc = 0.0085                         # case top height above the tray floor (watch lies on its strap)
    # case: lathe profile (r, z), with a stepped bezel
    case = [(0.0, 0.0), (cr - 0.002, 0.0), (cr, 0.002), (cr, zc - 0.003), (cr - 0.0005, zc - 0.002), (0.0, zc - 0.002)]
    b.lathe(m["gold"], case, seg=64, M=W, sharp_deg=50)
    # bezel ring holding the stones
    bez = [(cr - 0.0045, zc - 0.002), (cr - 0.0045, zc + 0.0006), (cr - 0.0005, zc + 0.0006), (cr - 0.0005, zc - 0.002)]
    b.lathe(m["gold"], bez, seg=64, M=W, sharp_deg=50)
    # the stones: 30 brilliant-ish cut points around the bezel
    for i in range(30):
        a = 2 * math.pi * i / 30
        r = cr - 0.0025
        Mi = W @ Matrix.Translation((r * math.cos(a), r * math.sin(a), zc + 0.0006))
        prof = [(0.0, -0.0004), (0.00155, 0.0003), (0.0011, 0.0011), (0.0, 0.0012)]
        b.lathe(m["diamond"], prof, seg=8, M=Mi, smooth=False, sharp_deg=10)
    # dial, a hair below the bezel
    b.cyl(m["dial"], (0, 0, zc - 0.0015), cr - 0.0046, 0.001, seg=64, M=W)
    # baton indices and hands, gold
    for i in range(12):
        a = 2 * math.pi * i / 12
        r = cr - 0.0085
        L = 0.0042 if i % 3 == 0 else 0.0026
        b.box(m["gold"], (r * math.cos(a), r * math.sin(a), zc - 0.0007), (L, 0.0009, 0.0005), r=(0, 0, math.degrees(a)), M=W)
    b.box(m["gold"], (0.0035, 0.0018, zc - 0.0003), (0.0095, 0.0013, 0.0004), r=(0, 0, 28), M=W)    # hour
    b.box(m["gold"], (-0.0012, 0.0062, zc - 0.0001), (0.0012, 0.0135, 0.0004), r=(0, 0, 10), M=W)  # minute
    b.cyl(m["gold"], (0, 0, zc - 0.0001), 0.0012, 0.0008, seg=16, M=W)
    # crown (plain), at 3 o'clock
    b.cyl(m["gold"], (cr + 0.0018, 0, 0.0035), 0.0022, 0.003, rot=(0, 90, 0), seg=16, M=W)
    # lugs
    for sy in (-1, 1):
        for sx in (-1, 1):
            b.box(m["gold"], (sx * 0.0085, sy * (cr + 0.0028), 0.0028), (0.0035, 0.0075, 0.0045), M=W)
    # strap: black leather, laid in an open loop from one pair of lugs round to the other, with a
    # plain gold buckle where it closes (a strap, not a bracelet: no real watch's trade dress)
    pts = []
    for i in range(25):
        a = math.radians(62 + (298 - 62) * i / 24)
        x = -0.012 + 0.032 * math.cos(a)
        y = 0.028 * math.sin(a)
        z = 0.0022 + 0.0012 * max(0.0, abs(math.cos(a)) - 0.9) * 10 if x > -0.002 else 0.0022
        pts.append(Vector((x, y, z)))
    b.tube(m["leather"], pts, 0.0095, seg=12, flat=0.22, up=(0, 0, 1), M=W, smooth_pts=False)
    # buckle at the far end of the loop
    bx = -0.044
    for (dx, dy, sx, sy) in ((0.0, 0.0108, 0.006, 0.0016), (0.0, -0.0108, 0.006, 0.0016), (0.0028, 0.0, 0.0014, 0.0232), (-0.0028, 0.0, 0.0014, 0.0232)):
        b.box(m["gold"], (bx + dx, dy, 0.0045), (sx, sy, 0.0018), M=W)
    out.append(b.finish("drk_watch", bevel=0.0004, bevel_seg=1))

    return out


# ---------------------------------------------------------------------------- the chain
# A heavy curb chain (9 mm links) dropped in the valet tray beside the watch: one loose loop in the
# tray's right half, the end spilling over the tray's front wall (room side) onto the desk.


def chain_path():
    """Points (world) along the chain, in the tray's frame (models: TRAY_C, TRAY_YAW)."""
    R = Matrix.Translation((TRAY_C.x, TRAY_C.y, DESK_Z)) @ Matrix.Rotation(math.radians(TRAY_YAW), 4, "Z")
    lr = 0.0052                                   # half a link's thickness: lying on the tray floor
    floor = 0.004 + lr
    pts = []
    # the clasp end tucked near the watch, then a loose loop round the right half
    for i in range(15):
        a = math.radians(160 + 330 * i / 14)
        rx, ry = 0.034 - 0.004 * i / 14, 0.041 - 0.006 * i / 14
        pts.append(Vector((0.048 + rx * math.cos(a), 0.004 + ry * math.sin(a), floor + 0.0045 * (i in (7, 8)))))
    # out over the front wall (tray y +0.0625, the room side, 16 mm high) and down onto the desk
    x_out = 0.062
    pts += [Vector((x_out + 0.004, 0.050, floor + 0.004)), Vector((x_out + 0.007, 0.0625, 0.016 + lr + 0.001)),
            Vector((x_out + 0.010, 0.072, 0.010 + lr)), Vector((x_out + 0.012, 0.079, lr)),
            Vector((x_out + 0.022, 0.088, lr)), Vector((x_out + 0.038, 0.092, lr)), Vector((x_out + 0.052, 0.090, lr))]
    return [R @ p for p in G.catmull(pts, 6)]


def resample(pts, step):
    out = [pts[0]]
    acc = 0.0
    for a, b in zip(pts, pts[1:]):
        d = (b - a).length
        while acc + d >= step:
            t = (step - acc) / d
            a = a + (b - a) * t
            out.append(a)
            d = (b - a).length
            acc = 0.0
        acc += d
    return out


def build_chain(m):
    path = resample(chain_path(), 0.0074)
    b = G.Builder()
    bm = b.bm
    a_, b_, wire = 0.0064, 0.0046, 0.0024       # link half-length, half-width (centreline), wire radius
    seg_u, seg_v = 16, 8
    for i in range(1, len(path) - 1):
        p = path[i]
        t = (path[i + 1] - path[i - 1]).normalized()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        side = t.cross(up).normalized()
        up = side.cross(t).normalized()
        # alternate links turn 90 degrees about the tangent, plus a curb twist of 30 degrees
        ang = math.radians((90 if i % 2 else 0) + 30)
        u = up * math.cos(ang) + side * math.sin(ang)
        rings = []
        for k in range(seg_u):
            th = 2 * math.pi * k / seg_u
            c = p + t * (a_ * math.cos(th)) + u * (b_ * math.sin(th))
            # local frame of the wire
            tan = (t * (-a_ * math.sin(th)) + u * (b_ * math.cos(th))).normalized()
            nrm = (t * (math.cos(th) / a_) + u * (math.sin(th) / b_)).normalized()
            bi = tan.cross(nrm).normalized()
            # curb links are flattened across their face
            ring = [bm.verts.new(c + nrm * (wire * math.cos(2 * math.pi * j / seg_v)) + bi * (wire * 0.62 * math.sin(2 * math.pi * j / seg_v)))
                    for j in range(seg_v)]
            rings.append(ring)
        faces = []
        for k in range(seg_u):
            r0, r1 = rings[k], rings[(k + 1) % seg_u]
            for j in range(seg_v):
                faces.append(bm.faces.new((r0[j], r0[(j + 1) % seg_v], r1[(j + 1) % seg_v], r1[j])))
        bmesh.ops.recalc_face_normals(bm, faces=faces)
        b._tag(set(faces), m["gold"], True)
    ob = b.finish("drk_chain")
    smooth(ob, 80)
    return [ob]


# ---------------------------------------------------------------------------- the owl
# A small cast-gold owl, seated, wings folded, smooth stylised form (a metaball sculpt), on a
# black marble plinth. On the TV cabinet's top at the deck end (free x 2.957..3.12).

OWL_AT = Vector((3.040, 0.225, CAB_Z))
OWL_YAW = 200.0          # faces the room, turned a little toward the home camera


def build_owl(m):
    """Overlapping ellipsoids fused by a voxel remesh and smoothed: one cast form."""
    z = 0.024                                   # plinth height
    b = G.Builder()
    g = m["gold"]
    # body: a tall egg, fuller low down
    b.ell(g, (0, 0.002, z + 0.046), (0.031, 0.029, 0.047), seg=40, rings=20)
    b.ell(g, (0, 0.004, z + 0.030), (0.033, 0.031, 0.030), seg=40, rings=20)
    # head, sunk into the shoulders (owls have no neck)
    b.ell(g, (0, -0.001, z + 0.094), (0.029, 0.026, 0.024), seg=40, rings=20)
    # ear tufts, swept up and out
    for s in (-1, 1):
        b.ell(g, (s * 0.020, 0.004, z + 0.111), (0.0065, 0.0055, 0.0145), rot=(-10, s * 42, 0), seg=20, rings=12)
    # folded wings, proud of the sides, tips meeting over the tail
    for s in (-1, 1):
        b.ell(g, (s * 0.024, 0.008, z + 0.050), (0.012, 0.027, 0.040), rot=(12, s * -14, s * -6), seg=28, rings=16)
    b.ell(g, (0, 0.027, z + 0.016), (0.014, 0.010, 0.016), rot=(-20, 0, 0), seg=20, rings=10)
    # brow ridge between the eyes (the facial disc's V)
    b.ell(g, (0, -0.021, z + 0.101), (0.006, 0.006, 0.010), seg=16, rings=8)
    # feet: two rounded pads with three toes each
    for s in (-1, 1):
        for k in (-1, 0, 1):
            b.ell(g, (s * 0.011 + k * 0.0042, -0.0215, z + 0.0045), (0.0032, 0.0085, 0.0045), rot=(0, 0, k * 14), seg=12, rings=8)
    body = b.finish("drk_owl_body")
    md = body.modifiers.new("remesh", "REMESH")
    md.mode = "VOXEL"
    md.voxel_size = 0.0011
    md2 = body.modifiers.new("smooth", "CORRECTIVE_SMOOTH")
    md2.iterations = 6
    md2.factor = 0.5
    md2.use_only_smooth = True
    md3 = body.modifiers.new("dec", "DECIMATE")
    md3.ratio = 0.22
    from lib.geo import _apply_modifiers
    _apply_modifiers(body)
    body.data.materials.clear()
    body.data.materials.append(g)
    smooth(body, 180)
    # the face: two shallow onyx eye discs with gold pupils' rims, and a gold beak
    b = G.Builder()
    for s in (-1, 1):
        b.ell(m["onyx"], (s * 0.0115, -0.0225, z + 0.096), (0.0082, 0.0035, 0.0082), rot=(0, 0, 0), seg=24, rings=12)
        b.ell(m["gold"], (s * 0.0115, -0.0255, z + 0.0965), (0.0024, 0.0009, 0.0024), seg=12, rings=6)
    b.ell(m["gold"], (0, -0.0262, z + 0.086), (0.0038, 0.0045, 0.0085), rot=(-16, 0, 0), seg=16, rings=8)
    # the plinth: black marble, a gold line at its top edge
    b.cyl(m["marble"], (0, 0, z / 2 - 0.0012), 0.040, z - 0.0024, seg=48)
    b.cyl(m["gold"], (0, 0, z - 0.0012), 0.0402, 0.0024, seg=48)
    parts = b.finish("drk_owl_parts", bevel=0.0008, bevel_seg=1)
    objs = [body, parts]
    T = Matrix.Translation(OWL_AT) @ Matrix.Rotation(math.radians(OWL_YAW), 4, "Z")
    for o in objs:
        o.data.transform(T)
        o.data.update()
    return objs


# ---------------------------------------------------------------------------- the bucket
# A polished gold ice bucket with one black bottle (gold foil neck, no label) and ice, on the TV
# cabinet's top at the window end (free x 2.32..2.482): 13.5 cm across, 17 cm tall.

BUCKET_AT = Vector((2.402, 0.235, CAB_Z))


def build_bucket(m):
    b = G.Builder()
    T = Matrix.Translation(BUCKET_AT)
    R0, R1, H = 0.056, 0.0665, 0.170
    out = [(0.0, 0.0), (R0 - 0.004, 0.0), (R0, 0.004), (R0 + 0.001, 0.012), (R0 + 0.0005, 0.016)]
    for i in range(1, 9):
        t = i / 9
        out.append((R0 + (R1 - R0) * t ** 1.3, 0.016 + (H - 0.026) * t))
    out += [(R1, H - 0.006), (R1 + 0.0025, H - 0.003), (R1 + 0.0025, H), (R1 - 0.002, H + 0.0015), (R1 - 0.004, H - 0.002),
            (R1 - 0.0045, H - 0.02), (R0 - 0.004, 0.016), (0.0, 0.016)]
    b.lathe(m["gold"], out, seg=64, M=T, sharp_deg=45)
    # ring handles front and back (along y: x is tight against the TV)
    for s in (-1, 1):
        yy = s * (R1 - 0.002)
        Mh = T @ Matrix.Translation((0, yy + s * 0.004, H - 0.04)) @ Matrix.Rotation(math.radians(90), 4, "Z")
        pts = [(-0.018 * math.cos(a), 0.0, -0.018 * math.sin(a) - 0.004) for a in [math.pi * k / 10 for k in range(11)]]
        b.tube(m["gold"], [Vector(p) for p in pts], 0.0028, seg=10, M=Mh, smooth_pts=False)
        b.ell(m["gold"], (0, yy + s * 0.001, H - 0.04), (0.007, 0.004, 0.007), M=T, seg=16, rings=8)
    # ice: a dozen cubes at the top
    import random
    rnd = random.Random(7)
    for i in range(13):
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0.012, R1 - 0.016)
        x, y = r * math.cos(a), r * math.sin(a)
        if math.hypot(x, y - 0.006) < 0.03:
            continue
        s = rnd.uniform(0.017, 0.023)
        b.box(m["ice"], (x, y, H - 0.016 + rnd.uniform(-0.004, 0.004)), (s, s * 0.95, s * 0.9),
              r=(rnd.uniform(-25, 25), rnd.uniform(-25, 25), rnd.uniform(0, 90)), M=T)
    # the bottle: tilted 14 degrees toward the room and the window side
    B = T @ Matrix.Translation((0.0, -0.012, 0.018)) @ Matrix.Rotation(math.radians(-10), 4, "X") @ Matrix.Rotation(math.radians(3), 4, "Y")
    rb = 0.0375
    prof = [(0.0, 0.0), (rb - 0.004, 0.0), (rb, 0.005), (rb, 0.205), (rb - 0.004, 0.222), (0.022, 0.25), (0.0155, 0.275),
            (0.0148, 0.318), (0.0158, 0.322), (0.0158, 0.326), (0.0, 0.327)]
    b.lathe(m["bottle"], prof, seg=40, M=B, sharp_deg=40)
    # gold foil over the neck and shoulder, plain
    foil = [(0.0, 0.335), (0.0162, 0.334), (0.0166, 0.322), (0.0153, 0.300), (0.0158, 0.278), (0.0175, 0.268), (0.0, 0.268)]
    b.lathe(m["gold_brushed"], foil, seg=40, M=B, sharp_deg=50)
    ob = b.finish("drk_bucket", bevel=0.0008, bevel_seg=1)
    return [ob]


BUILDERS = dict(plaques=build_plaques, desk=build_desk, chain=build_chain, owl=build_owl, bucket=build_bucket)


def export(name, objs):
    OUT.mkdir(parents=True, exist_ok=True)
    C.sync()
    pts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    at = [(lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z]
    for o in objs:
        # the builder's white corner colours: the importer would wire them into the base colour,
        # and skin_object.py drops colour attributes, which leaves the albedo black (no bake)
        for a in list(o.data.color_attributes):
            o.data.color_attributes.remove(a)
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    path = OUT / f"{name}.glb"
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True, export_yup=True,
                              export_apply=True)
    tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
    (OUT / f"{name}.json").write_text(json.dumps(dict(at=[round(v, 4) for v in at], size=[round(v, 4) for v in (hi - lo)], tris=tris)))
    C.log(f"drake model {name}: at {at} size {tuple(round(v, 3) for v in (hi - lo))} tris {tris}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = None
    if "--only" in argv:
        only = argv[argv.index("--only") + 1].split(",")
    for name, fn in BUILDERS.items():
        if only and name not in only:
            continue
        C.reset_scene()
        m = MATS()
        objs = fn(m)
        export(name, objs)


if __name__ == "__main__":
    main()
