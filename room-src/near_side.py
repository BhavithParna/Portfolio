"""The near side of the room (front wall, right wall, the half nearest the home camera), furnished
with prepared CC0 Poly Haven models (.work/assets-prepped/<id>/<id>.glb, made by
tools/prep_near_side.py; licences in plan/LICENSES.md).

    import near_side
    near_side.build()          # in build.build_scene, right after the imported-model hook and
                               # before lights.build / the buried-face pass
    near_side.FOOTPRINTS       # [{id, x:[min,max], y:[min,max], top}] (filled by build())
    near_side.check()          # lib.checks results: overlaps, door swing, corridors, home frustum

Everything is built through lib.imported.import_model (one joined mesh per model, `near_` names,
tagged atlas + lm_density, `collide` on the floor-standing pieces so walk.blender_boxes picks them
up). Positions are room coordinates (layout.py): x 0..3.9 along the window wall, y 0..3.6 into
the room, z up; the front wall (y = 3.6) carries the door at x 2.72..3.54.

    bed + pillows      along the front wall, head (arm and built-in pillow) against the left wall
    nightstand         at the bed's foot end, 5 cm clear of the door casing; multimeter on top
    boxes              a stack of three against the right wall at y 2.0..2.5
    frames             two on the front wall (over the bed, over the nightstand), one on the right wall
    lamp               semi-flush globe at layout.CEILING_LIGHT (the bake agent's flush drum is then
                       redundant: skip it, or skip this)
    gamepad, toolbox   gamepad tossed on the bed; toolbox on the floor between the bed's foot and the door
    side wall          look pass 11 (owner: the wall round the cork board was a big blank): a floating
                       walnut shelf over Luca's cork board with a succulent (potted_plant_04), a stack
                       of paperbacks and an old camcorder (vintage_video_camera), and a framed ECG
                       strip (frame_d) between the Five Bands poster and the door corner
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

import layout as LY
from lib import common as C
from lib import imported as IM

PREPPED = C.ROOT / ".work" / "assets-prepped"
WALL_GAP = 0.03          # furniture stands this far off a wall (skirting boards, wall texture)

# look pass 11: the floating shelf over the cork board on the side wall (x = w): y range, top z,
# depth, thickness (props.luca_board hangs at y 0.60..1.30, z 0.58..1.08)
SIDE_SHELF = dict(y0=0.60, y1=1.32, z=1.46, d=0.17, t=0.028)

# name -> spec. at = base centre (x, y, z; frames: bottom edge centre) unless "rest_on"; yaw/tilt/roll in degrees (lib.prop.place
# convention: yaw 0 faces -Y into the room from the front wall; yaw 270 faces -X from the right wall)
D = LY.ROOM
def _size(asset, fallback):
    """(w, d, h) of a prepared model from its meta.json (written by tools/prep_near_side.py)."""
    try:
        import json
        return tuple(json.loads((PREPPED / asset / "meta.json").read_text())["size"])
    except (OSError, KeyError, ValueError):
        return fallback


BED_SZ = _size("vintage_day_bed", (1.9726, 0.7693, 1.1273))
NS_SZ = _size("ClassicNightstand_01", (0.5678, 0.4242, 0.7))
LAMP_H = _size("modern_ceiling_lamp_01", (0.32, 0.32, 0.43))[2]
BED_AT = (WALL_GAP + BED_SZ[0] / 2, D["d"] - WALL_GAP - BED_SZ[1] / 2, 0.0)
NS_AT = (BED_AT[0] + BED_SZ[0] / 2 + 0.03 + NS_SZ[0] / 2, D["d"] - WALL_GAP - NS_SZ[1] / 2, 0.0)
CL = getattr(LY, "CEILING_LIGHT", dict(at=(1.95, 1.80), r=0.17))

SPECS = [
    # furniture atlas
    dict(name="near_bed", asset="vintage_day_bed", at=BED_AT, yaw=0, atlas="furniture", lm=0.45, collide=True),
    dict(name="near_nightstand", asset="ClassicNightstand_01", at=NS_AT, yaw=0, atlas="furniture", lm=1.0,
         collide=True),
    dict(name="near_pillows", asset="throw_pillows_01", at=(BED_AT[0] + 0.28, BED_AT[1] + 0.06, 0.5), yaw=4,
         tilt=-16, low_frac=0.3, max_hit=0.8, atlas="furniture", lm=0.7, collide=False, rest_on="near_bed", sink=0.02),
    dict(name="near_lamp", asset="modern_ceiling_lamp_01", at=(CL["at"][0], CL["at"][1], D["h"] - LAMP_H), yaw=0,
         atlas="furniture", lm=0.4, collide=False),
    # props atlas (small, seen close)
    dict(name="near_box_1", asset="cardboard_box_01", at=(D["w"] - WALL_GAP - 0.1935, 2.34, 0.0), yaw=180, atlas="props",
         lm=0.5, collide=True),
    dict(name="near_box_2", asset="cardboard_box_01", at=(D["w"] - WALL_GAP - 0.20, 2.31, 0.34), yaw=168,
         atlas="props", lm=0.5, collide=True, rest_on="near_box_1", share="near_box_1"),
    dict(name="near_box_3", asset="cardboard_box_01", at=(D["w"] - WALL_GAP - 0.2, 2.40, 0.68), yaw=-2,
         atlas="props", lm=0.5, collide=True, rest_on="near_box_2", share="near_box_1"),
    dict(name="near_toolbox", asset="metal_toolbox", at=(2.25, 2.97, 0.0), yaw=24, atlas="props", lm=0.6,
         collide=True),
    dict(name="near_gamepad", asset="gamepad", at=(BED_AT[0] + 0.05, BED_AT[1] - 0.05, 0.5), yaw=205,
         atlas="props", lm=1.0, collide=False, rest_on="near_bed", sink=-0.004),
    dict(name="near_multimeter", asset="retro_multimeter", at=(NS_AT[0] + 0.02, NS_AT[1] + 0.02, 0.7), yaw=8,
         atlas="props", lm=1.0, collide=False, rest_on="near_nightstand", sink=-0.002),
    # wall pieces: at = centre of the frame's back on the wall; they hang a little off true
    dict(name="near_frame_1", asset="frame_b", at=(BED_AT[0] + 0.05, D["d"] - 0.0077, 1.33), yaw=0, roll=1.4,
         atlas="furniture", lm=0.5, collide=False, wall=True),
    dict(name="near_frame_2", asset="frame_a", at=(NS_AT[0] - 0.02, D["d"] - 0.0077, 1.22), yaw=0, roll=-2.1,
         atlas="furniture", lm=0.5, collide=False, wall=True),
    dict(name="near_frame_3", asset="frame_c", at=(D["w"] - 0.0077, 2.20, 1.32), yaw=270, roll=1.1,
         atlas="furniture", lm=0.5, collide=False, wall=True),
    # look pass 11: the side wall. A landscape ECG strip between the poster and the door corner,
    # its centre a little below the poster's; the shelf's things stand on near_side_shelf
    dict(name="near_frame_4", asset="frame_d", at=(D["w"] - 0.0077, 2.98, 1.39), yaw=270, roll=-1.3, scale=0.62,
         atlas="furniture", lm=0.5, collide=False, wall=True),
    dict(name="near_plant", asset="potted_plant_04", at=(D["w"] - 0.095, 0.73, SIDE_SHELF["z"]), yaw=250,
         scale=0.80, atlas="props", lm=1.0, collide=False, rest_on="near_side_shelf", sink=0.001),
    dict(name="near_camcorder", asset="vintage_video_camera", at=(D["w"] - 0.090, 1.19, SIDE_SHELF["z"]), yaw=215,
         atlas="props", lm=1.2, collide=False, rest_on="near_side_shelf", sink=0.001),
]

FOOTPRINTS: list[dict] = []
PLACED: dict[str, object] = {}


def _transform(ob, yaw, tilt, roll):
    R = (Euler((0, 0, math.radians(yaw)), "XYZ").to_matrix().to_4x4()
         @ Euler((math.radians(tilt), 0, 0), "XYZ").to_matrix().to_4x4()
         @ Euler((0, math.radians(roll), 0), "XYZ").to_matrix().to_4x4())
    ob.data.transform(R)
    ob.data.update()


def _world_bvh(obj):
    C.sync()
    mw = obj.matrix_world
    verts = [mw @ v.co for v in obj.data.vertices]
    polys = [tuple(p.vertices) for p in obj.data.polygons]
    return BVHTree.FromPolygons(verts, polys)


def _rest_on(ob, surface, sink, low_frac=1.0, max_hit=9.0):
    """Lower/raise `ob` (z only) so its lowest points sit on `surface` (with `sink` metres of
    penetration; negative = clearance), by ray-casting every vertex straight down onto it."""
    C.sync()
    bvh = _world_bvh(surface)
    mw = ob.matrix_world
    lift = None
    zs = [(mw @ v.co).z for v in ob.data.vertices]
    zcut = min(zs) + low_frac * (max(zs) - min(zs))     # only the underside decides how it sits
    for v in ob.data.vertices:
        p = mw @ v.co
        if p.z > zcut:
            continue
        hit = bvh.ray_cast(Vector((p.x, p.y, 4.0)), Vector((0, 0, -1)))
        if hit[0] is None or hit[0].z > max_hit:      # max_hit: ignore a backrest the item leans on
            continue
        need = hit[0].z - p.z
        lift = need if lift is None else max(lift, need)
    if lift is not None:
        ob.location.z += lift - sink
    C.sync()


def _share_materials(ob, src):
    """Re-use the first instance's materials (one image set in the export, not one per box)."""
    # only this model's own images: the room's original JPEGs have no users (materials point at
    # them by name in `export_image`, the glb swap in build.export_prep), and removing every
    # user-less image shipped the float linear twins as 60 MB of PNG (look pass 8)
    imgs = set()
    for i, m in enumerate(list(ob.data.materials)):
        if i < len(src.data.materials) and src.data.materials[i] is not None:
            old = m
            ob.data.materials[i] = src.data.materials[i]
            if old is not None and old.users == 0:
                if old.node_tree is not None:
                    imgs |= {n.image for n in old.node_tree.nodes if n.type == "TEX_IMAGE" and n.image is not None}
                bpy.data.materials.remove(old)
    for img in imgs:
        if img.users == 0:
            bpy.data.images.remove(img)


def side_shelf():
    """Look pass 11: a floating walnut shelf on the side wall (hidden bracket: a plain board, its
    back on the wall) and a stack of three paperbacks lying on it."""
    from lib import geo as G
    from lib.palette import BOOKS, P
    S = SIDE_SHELF
    w = D["w"]
    b = G.Builder()
    b.boxb(P.walnut, w - S["d"], w, S["y0"], S["y1"], S["z"] - S["t"], S["z"])
    # paperbacks: (y centre, w, depth, thickness, colour, turn)
    z = S["z"]
    yc = 0.97
    for k, (bw, bd, bt, col, rot) in enumerate(((0.130, 0.148, 0.024, 4, 3.0), (0.122, 0.140, 0.019, 9, -4.0),
                                                 (0.108, 0.128, 0.022, 12, 7.0))):
        M = (Matrix.Translation((w - 0.090, yc, z)) @ Matrix.Rotation(math.radians(rot), 4, "Z"))
        b.box(BOOKS[col], (0.0, 0.0, bt / 2), (bd, bw, bt), M=M)
        b.box(P.paper, (0.0035, 0.0, bt / 2), (bd - 0.004, bw - 0.010, bt - 0.004), M=M)      # page block
        z += bt
    ob = b.finish("near_side_shelf", bevel=0.0015, bevel_seg=1)
    C.tag(ob, atlas="props", lm_density=1.0)
    ob["near_side"] = 1
    return ob


def bbox(ob):
    C.sync()
    mw = ob.matrix_world
    pts = [mw @ v.co for v in ob.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def build():
    """Import and place everything; returns {name: object}. Idempotent per scene (call once)."""
    PLACED.clear()
    FOOTPRINTS.clear()
    PLACED["near_side_shelf"] = side_shelf()
    for s in SPECS:
        path = PREPPED / s["asset"] / f"{s['asset']}.glb"
        (ob,) = IM.import_model(s["name"], path, at=(0.0, 0.0, 0.0), yaw=0.0, atlas=s["atlas"],
                                lm_density=s["lm"], collide=s["collide"])
        if s.get("scale"):
            ob.data.transform(Matrix.Scale(s["scale"], 4))
        _transform(ob, s.get("yaw", 0.0), s.get("tilt", 0.0), s.get("roll", 0.0))
        ob.location = Vector(s["at"])
        C.sync()
        if s.get("share"):
            _share_materials(ob, PLACED[s["share"]])
        if s.get("rest_on"):
            _rest_on(ob, PLACED[s["rest_on"]], s.get("sink", 0.0), s.get("low_frac", 1.0), s.get("max_hit", 9.0))
        ob["near_side"] = 1
        PLACED[s["name"]] = ob
    for s in SPECS:
        if s["collide"]:
            lo, hi = bbox(PLACED[s["name"]])
            FOOTPRINTS.append(dict(id=s["name"], x=[round(lo.x, 3), round(hi.x, 3)],
                                   y=[round(lo.y, 3), round(hi.y, 3)], top=round(hi.z, 3)))
    return dict(PLACED)


# --------------------------------------------------------------------------- checks

# clutter on the floor that is not a collision box (layout.CLOTHES / LOOSE_SHEETS / power strip)
def _floor_clutter():
    out = []
    for (cx, cy), (sx, sy), _c, _s in LY.CLOTHES:
        out.append((f"clothes@{cx},{cy}", cx - sx / 2, cy - sy / 2, cx + sx / 2, cy + sy / 2))
    return out


def _rect_seg_dist(rect, a, b, n=40):
    x0, y0, x1, y1 = rect
    best = 9.0
    for i in range(n + 1):
        t = i / n
        px, py = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        dx = max(x0 - px, 0.0, px - x1)
        dy = max(y0 - py, 0.0, py - y1)
        best = min(best, math.hypot(dx, dy))
    return best


def home_frustum_report(margin_h=0.75, margin_v=0.5, aspects=(16 / 9, 16 / 10)):
    """Per object: vertices inside the home camera frustum widened by the engine's orbit limits and
    lean (margin_h / margin_v degrees each side), at several aspect ratios. -> {name: n_inside}"""
    import camera as CAM
    pos = Vector(CAM.HOME["position"])
    f, r, u = CAM._basis(pos, CAM.HOME["target"])
    vf16 = CAM.vfov_from_lens(CAM.HOME["lens"])
    out = {}
    for name, ob in PLACED.items():
        C.sync()
        mw = ob.matrix_world
        n_in = 0
        worst = 180.0
        for v in ob.data.vertices:
            d = mw @ v.co - pos
            fw = d.dot(f)
            if fw < 0.03:
                continue
            ang_h = math.degrees(math.atan2(d.dot(r), fw))
            ang_v = math.degrees(math.atan2(d.dot(u), fw))
            for asp in aspects:
                vf = CAM._effective_vfov(vf16, asp)
                hh = math.degrees(math.atan(math.tan(math.radians(vf) / 2) * asp))
                ex = max(abs(ang_h) - (hh + margin_h), abs(ang_v) - (vf / 2 + margin_v))
                worst = min(worst, ex)
                if ex < 0:
                    n_in += 1
                    break
        out[name] = (n_in, round(worst, 1))
    return out


def check(extra_boxes=None):
    """Run the near-side checks through lib.checks; returns the list of (name, ok, detail)."""
    from lib import checks as K
    from lib import walk as W
    res = []

    def rec(name, ok, detail):
        K.check_value(name, ok, detail)
        res.append((name, ok, detail))

    mine = {f["id"] for f in FOOTPRINTS}
    others = [(bid, x0, y0, x1, y1) for bid, (x0, y0), (x1, y1), _t in W.blender_boxes() if bid not in mine
              and not bid.startswith("near_")]
    others += _floor_clutter()
    tol = 0.02
    bad = []
    for f in FOOTPRINTS:
        for bid, x0, y0, x1, y1 in others:
            if f["x"][0] < x1 - tol and f["x"][1] > x0 + tol and f["y"][0] < y1 - tol and f["y"][1] > y0 + tol:
                bad.append(f"{f['id']} x {bid}")
    for i, a in enumerate(FOOTPRINTS):
        for b in FOOTPRINTS[i + 1:]:
            if a["x"][0] < b["x"][1] - tol and a["x"][1] > b["x"][0] + tol and a["y"][0] < b["y"][1] - tol \
                    and a["y"][1] > b["y"][0] + tol and not (a["id"].startswith("near_box") and b["id"].startswith("near_box")):
                bad.append(f"{a['id']} x {b['id']}")
    rec("near[overlap]", not bad, "footprints clear of furniture, clutter and each other" if not bad else str(bad))
    # inside the room, off the walls' outer faces
    out = [f["id"] for f in FOOTPRINTS if f["x"][0] < 0 or f["x"][1] > D["w"] or f["y"][1] > D["d"]]
    rec("near[inside]", not out, "all footprints inside the room" if not out else str(out))
    # door swing (+5 cm) and the door-side casing
    (sx0, sy0), (sx1, sy1) = LY.DOOR_SWING
    cas = LY.DOOR["casing"]
    swing = (sx0 - cas, sy0 - 0.05, sx1 + cas, sy1)
    hit = [f["id"] for f in FOOTPRINTS if f["x"][0] < swing[2] and f["x"][1] > swing[0] and f["y"][0] < swing[3]
           and f["y"][1] > swing[1]]
    rec("near[door]", not hit, "door swing and casing clear" if not hit else f"in the door swing: {hit}")
    # camera spot and 0.6 m corridors (0.3 m each side of the centre line)
    cam = (3.55, 3.42)
    close = [f["id"] for f in FOOTPRINTS if _rect_seg_dist((f["x"][0], f["y"][0], f["x"][1], f["y"][1]), cam, cam, 1) < 0.30]
    rec("near[camera]", not close, "home camera position has 0.3 m clear" if not close else f"too close: {close}")
    hub = (CL["at"][0], CL["at"][1])
    targets = {"window": (1.45, 0.62), "desk": (1.05, 1.0), "tv": (2.72, 0.75), "dog_bed": (3.51, 1.30),
               "door": (3.13, 2.95)}
    worst = []
    for tn, t in targets.items():
        for f in FOOTPRINTS:
            d = _rect_seg_dist((f["x"][0], f["y"][0], f["x"][1], f["y"][1]), hub, t)
            if d < 0.30:
                worst.append(f"{tn}:{f['id']} {d:.2f}")
    rec("near[corridors]", not worst, "0.6 m corridors from the centre to window, desk, TV, dog bed, door clear"
        if not worst else str(worst))
    # home frame
    rep = home_frustum_report()
    seen = {n: v for n, v in rep.items() if v[0] > 0}
    rec("near[home view]", not seen, "nothing added enters the home frustum (+0.75/+0.5 deg margin, 16:9 and 16:10)"
        if not seen else f"in view (verts, margin deg): {seen}")
    return res


def report():
    rows = []
    for name, ob in PLACED.items():
        lo, hi = bbox(ob)
        rows.append((name, [round(v, 3) for v in lo], [round(v, 3) for v in hi], tris(ob), ob["atlas"], ob["lm_density"]))
        C.log(f"near_side {name}: min {rows[-1][1]} max {rows[-1][2]} tris {rows[-1][3]} atlas {ob['atlas']} "
              f"lm_density {ob['lm_density']}")
    C.log(f"near_side total {sum(r[3] for r in rows)} triangles")
    return rows
