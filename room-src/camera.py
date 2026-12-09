"""Cameras: home, one focus frame per manifest prop, zone frames; written to
public/room/gl/cameras.json (plan/contract.md) in glTF/three coordinates.

home   gate A change 1: camera A widened to a 28 mm lens (36 mm horizontal sensor) and pulled
       back into the doorway corner so the helmet and the TV are whole. Fixed here.
props  solved per prop from the built scene: a direction in front of the prop (toward the room),
       distance so the prop fills about a third of the frame, the first candidate whose camera
       is inside the room, sees the prop unoccluded and has clearance for the near plane.
zones  authored: workshop (the bench arm), library (the book shelf square on), about (Luca's
       corner: board, lead and bed), contact (envelope and clipboard), with fallbacks.
       Props may carry an authored frame or a distance factor in HINTS.

Every frame carries orbit limits, and validate() ray-casts the frame's extreme poses (orbit
limits x the engine's cursor lean, at 16:9 and 16:10) against the built scene: no ray may hit a
bounce-only surface (unbuilt walls, ceiling) or escape into the void, and every ray through the
window must land on the sky backdrop. Limits shrink until that holds.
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
from lib import export as E  # noqa: E402
from lib import materials as M  # noqa: E402

SENSOR_W = 36.0
LEAN = (0.045, 0.025)          # engine CameraRig default lean (azimuth, polar), radians
NEAR = 0.03                    # engine near plane


def vfov_from_lens(lens_mm, aspect=16 / 9):
    h = 2 * math.atan(SENSOR_W / 2 / lens_mm)
    return math.degrees(2 * math.atan(math.tan(h / 2) / aspect))


HOME = dict(position=(3.55, 3.42, 1.58), target=(1.15, 0.60, 1.00), lens=28.0)
HOME_LIMITS = dict(azimuth=[-0.10, 0.07], polar=[-0.07, 0.05], distance=[0.90, 1.0])   # distance as x base radius

BOOKS_Y = 1.165        # room y of the middle of the eleven project books (props/books.py row)
# look pass 7: square through the glass from the room side; the engine pushes on from here into the sky
_W = LY.WINDOW
WINDOW_FRAME = dict(position=((_W["x0"] + _W["x1"]) / 2, 1.55, (_W["z0"] + _W["z1"]) / 2 + 0.02),
                    target=((_W["x0"] + _W["x1"]) / 2, -0.06, (_W["z0"] + _W["z1"]) / 2 + 0.02), fov=34.0)

ZONES = {
    # look pass 3 (review section 3): first candidate is the authored frame, later ones are the
    # look2 frames kept as fallbacks if a re-layout makes the first one invalid.
    # Workshop: the bench arm with the lamp and its pool at the left third; the shelf underside
    # sits above the top edge, so no book bodies are cut; the bench fills the middle
    # look pass 5 (review section 4): panned right 10 deg so the lamp shade leaves the frame cleanly
    # (it sat cut in the top-left corner; at 7.5 deg a rim sliver stayed at the left edge) and
    # tilted down 3 deg so the frame ends below the apron
    "workshop": [dict(position=(1.62, 1.82, 1.42), target=(0.240, 1.537, 0.804), fov=40.0),
                 dict(position=(1.62, 1.82, 1.42), target=(0.31, 1.30, 0.89), fov=40.0),
                 dict(position=(1.75, 1.75, 1.45), target=(0.35, 1.25, 0.95), fov=44.0)],
    # Library: at shelf height, square on to the lower shelf: books whole across ~70% of the
    # width, speaker at the right end, certificate below; no window, no chair
    # look pass 5: 12 % tighter and raised, so the bottom edge sits just under the certificate and
    # no desk item is cut (the lamp shade, meter, laptop and Lego tops were in the bottom 15 %)
    # look pass 7: closer and centred on the eleven project books (their spine titles must read)
    "library": [dict(position=(1.12, BOOKS_Y + 0.06, 1.56), target=(0.05, BOOKS_Y + 0.04, 1.56), fov=30.0),
                dict(position=(1.95, 1.42, 1.50), target=(0.10, 1.40, 1.50), fov=30.0),
                dict(position=(1.95, 1.42, 1.48), target=(0.10, 1.40, 1.36), fov=34.0),
                dict(position=(1.85, 1.60, 1.50), target=(0.10, 1.36, 1.40), fov=36.0),
                dict(position=(2.65, 2.75, 1.38), target=(1.0, 0.9, 1.22), fov=44.0)],
    # About: low (a dog's eye height) and turned off the side wall: the bed in the lower left
    # (its far corner at the frame's edge), the cork board whole and the lead above it, the TV cabinet in the middle, the locked
    # drawer's CLASSIFIED label whole at the right. Look pass 4: v3 looked square on to the
    # corner and the dark side wall took a third of the frame (and the board's top was cut); here
    # it takes 14 % (ray count at 16:9; v3: 34 %). The bed sits in the corner, so with the bed
    # and the board both whole the wall cannot drop much further (searched:
    # .work/look4/search_about*.py). From this low the top of the frame meets the unbuilt
    # ceiling at the orbit's extremes, so validate() trims the orbit to about 60 %. Needs the
    # right wall built to y 2.5 (layout.RIGHT_STUB) to orbit
    # look pass 5 (review section 4): v4 (54 deg) had a black side wall on the left 13 %, the TV in
    # the middle, the chair as a dark occluder on the right and the window, monitor and wall screen
    # competing top right. The cork board now hangs on the side wall (layout.PROPS), so that wall is
    # the subject, and the frame looks into Luca's corner from beside the cabinet: board upper
    # left, lead in the corner, bed whole below, the TV cabinet at the right edge; no chair, desk
    # or window. (A 45 mm push from v4's position, as the review asked, cannot hold the board and
    # the bed at once: they span ~45 deg vertically from anywhere in the room)
    # look pass 6 (review new defect 1): v5 still had the TV over the right 30 %, a flat wall over
    # the lower left 45 % and the helmet cut top right. The board now hangs 44 cm lower and the bed
    # stands under it (layout.PROPS), so the three fit a 39 degree frame aimed at the side wall
    # from the middle of the room: board upper middle, lead in the corner at the right, bed below,
    # the night light and its pool on the wall at the left; the cabinet's end is the right edge,
    # so no TV, no helmet. The side wall ends at y 2.5 (layout.RIGHT_STUB), which trims the orbit
    "about": [dict(position=(2.30, 2.30, 1.00), target=(3.90, 1.12, 0.57), fov=39.0),
              dict(position=(2.40, 2.35, 1.00), target=(3.90, 1.10, 0.57), fov=39.0),
              dict(position=(2.60, 2.50, 1.35), target=(3.55, 0.60, 0.78), fov=44.0),
              dict(position=(2.55, 2.60, 1.20), target=(3.55, 0.65, 0.80), fov=40.0),
              dict(position=(3.15, 2.30, 0.65), target=(2.60, 0.30, 0.68), fov=54.0),
              dict(position=(3.30, 2.20, 0.60), target=(2.70, 0.30, 0.70), fov=54.0),
              dict(position=(3.40, 2.50, 0.80), target=(3.30, 0.30, 0.64), fov=45.0)],
    # Contact: close and low over the long arm: envelope and pen lower-middle, the CV clipboard
    # upper-left, the phone between them; the desk's front edge just leaves the frame
    # look pass 5: closer to the paper and level with it: the clipboard whole upper left (its CV
    # legible), the envelope lower right, the phone between, the desk's front edge out of frame
    # (v4's bottom 20 % was empty desk)
    "contact": [dict(position=(2.25, 1.00, 1.05), target=(1.97, 0.38, 0.86), fov=36.0),
                dict(position=(2.17, 0.98, 1.05), target=(1.97, 0.45, 0.80), fov=36.0),
                dict(position=(2.25, 1.20, 1.12), target=(1.99, 0.42, 0.82), fov=32.0),
                dict(position=(2.35, 1.55, 1.38), target=(1.98, 0.40, 0.84), fov=38.0)],
}
ZONE_LIMITS = dict(azimuth=[-0.12, 0.12], polar=[-0.08, 0.08], distance=[0.85, 1.1])


# ----------------------------------------------------------------------------- orbit maths
# The engine orbits in three's Spherical around the target: theta = atan2(x, z), phi from +Y,
# in glTF axes. Blender (x, y, z) -> glTF (x, z, -y).

def _sph(pos, tgt):
    d = Vector(pos) - Vector(tgt)
    gx, gy, gz = d.x, d.z, -d.y
    r = d.length
    return r, math.acos(max(-1, min(1, gy / r))), math.atan2(gx, gz)


def _pos(tgt, r, phi, theta):
    gx = r * math.sin(phi) * math.sin(theta)
    gy = r * math.cos(phi)
    gz = r * math.sin(phi) * math.cos(theta)
    return Vector(tgt) + Vector((gx, -gz, gy))


def poses(frame, limits, lean=True):
    """Extreme camera positions allowed by the limits (+ lean)."""
    r0, p0, t0 = _sph(frame["position"], frame["target"])
    az, po, di = limits["azimuth"], limits["polar"], limits["distance"]
    la, lp = LEAN if lean else (0.0, 0.0)
    out = []
    rr = max(di)              # the far end of the dolly sees the most
    for da in (az[0] - la, 0.0, az[1] + la):
        for dp in (po[0] - lp, 0.0, po[1] + lp):
            out.append(_pos(frame["target"], rr, p0 + dp, t0 + da))
    out.append(_pos(frame["target"], min(di), p0, t0))
    return out


# ----------------------------------------------------------------------------- ray casting

def _cast(origin, d, maxd=50.0):
    """First hit that is not glass (live, non-emissive); returns (object, location) or (None, None)."""
    dg = bpy.context.evaluated_depsgraph_get()
    s = bpy.context.scene
    o = Vector(origin)
    left = maxd
    for _ in range(12):
        hit, loc, nrm, idx, ob, mw = s.ray_cast(dg, o, d, distance=left)
        if not hit:
            return None, None
        if ob.get("live") and ob.name != "sky_backdrop" and not ob.get("screen") and \
                not any(M.is_emissive(m) for m in ob.data.materials if m):
            left -= (loc - o).length + 1e-4          # glass, unlit LEDs: look through
            o = loc + d * 1e-4
            continue
        return ob, loc
    return None, None


# ----------------------------------------------------------------------------- frame placement checks
# look pass 9: a frame's camera must not stand inside a collision box (the walker's furniture
# footprints, lib.walk) and the straight line to its target must not be blocked by anything
# but the target's own prop (a bed under the lens, a chair back in front of the envelope).

POS_MARGIN = 0.03            # metres a camera keeps clear of a collision box's sides
TOP_MARGIN = 0.10            # and above its top (a chair back 6 cm under the lens fills the frame's bottom edge)
SIGHT_SLACK = 0.06           # a hit this close to the target counts as the target itself
_BOXES = None


def collision_boxes(refresh=False):
    global _BOXES
    if _BOXES is None or refresh:
        from lib import walk as WK
        _BOXES = WK.blender_boxes()
    return _BOXES


def in_collision(pos, margin=POS_MARGIN, only=None):
    """Id of the collision box (Blender axes) that contains `pos` grown by `margin` at the sides and
    TOP_MARGIN above, or None."""
    p = Vector(pos)
    for bid, (x0, y0), (x1, y1), top in collision_boxes():
        if only and not bid.startswith(only):
            continue
        if x0 - margin < p.x < x1 + margin and y0 - margin < p.y < y1 + margin and p.z < top + TOP_MARGIN:
            return bid
    return None


def blocker(pos, tgt, own=()):
    """Name of the first object between `pos` and `tgt` that is not one of `own` (objects, or prop
    ids as strings) and does not sit within SIGHT_SLACK of the target; None when the line is clear."""
    pos, tgt = Vector(pos), Vector(tgt)
    d = tgt - pos
    L = d.length
    if L < 1e-6:
        return None
    ob, loc = _cast(pos, d / L, L + 0.02)
    if ob is None or (loc - pos).length > L - SIGHT_SLACK:
        return None
    if ob in own or ob.get("prop") in own:
        return None
    return ob.name


def frame_problems(frame, own=()):
    out = []
    b = in_collision(frame["position"])
    if b:
        out.append(f"camera at {tuple(round(float(v), 2) for v in frame['position'])} is inside collision box {b}")
    o = blocker(frame["position"], frame["target"], own)
    if o:
        out.append(f"line of sight to the target is blocked by {o}")
    return out


def _basis(pos, tgt):
    f = (Vector(tgt) - Vector(pos)).normalized()
    r = f.cross(Vector((0, 0, 1))).normalized()
    u = r.cross(f)
    return f, r, u


def _effective_vfov(vfov16x9, aspect):
    ref = 16 / 9
    if aspect >= ref:
        return vfov16x9
    h = 2 * math.atan(math.tan(math.radians(vfov16x9) / 2) * ref)
    return math.degrees(2 * math.atan(math.tan(h / 2) / aspect))


def bad_rays(pos, tgt, vfov, aspect=16 / 9, nx=28, ny=16):
    """Rays of this view that hit an unbuilt (bounce-only) surface or the void."""
    f, r, u = _basis(pos, tgt)
    vf = math.radians(_effective_vfov(vfov, aspect))
    th = math.tan(vf / 2)
    tw = th * aspect
    bad = []
    for j in range(ny):
        for i in range(nx):
            x = (2 * (i + 0.5) / nx - 1) * tw
            y = (2 * (j + 0.5) / ny - 1) * th
            d = (f + r * x + u * y).normalized()
            ob, loc = _cast(pos, d)
            if ob is None:
                bad.append(("void", (round(x / tw, 2), round(y / th, 2))))
            elif ob.get("no_export"):
                bad.append((ob.name, (round(x / tw, 2), round(y / th, 2))))
    return bad


def validate(frame, limits, label, aspects=(16 / 9, 16 / 10), fast=False):
    issues = []
    if fast:
        aspects = (16 / 10,)
    for p in poses(frame, limits):
        # the right wall beyond the stub and the front wall are not built: the camera may stand
        # past them (nothing to clip), as long as every ray it casts lands on built surfaces
        # look pass 8: the room is closed; a camera must stand inside it. A centimetre is enough:
        # the near plane only matters for what is in front of the camera, and every ray is checked
        # below (home's orbit with the cursor lean comes within 2 cm of the front wall, looking away)
        R = LY.ROOM
        m = 0.01
        if not (m < p.x < R["w"] - m and m < p.y < R["d"] - m and 0.1 < p.z < R["h"] - 0.1):
            issues.append(f"camera outside the room at {tuple(round(v, 2) for v in p)}")
            continue
        # the orbit's extreme poses must not swing the lens into the near side's furniture either
        # (the older furniture's boxes are loose around the chair, so only the near_ ones are held to this)
        bx = in_collision(p, 0.0, only="near_")
        if bx:
            issues.append(f"camera inside collision box {bx} at {tuple(round(v, 2) for v in p)}")
            continue
        for a in aspects:
            b = bad_rays(p, frame["target"], frame["fov"], a, *((14, 8) if fast else (28, 16)))
            if b:
                kinds = sorted({k for k, _ in b})
                issues.append(f"{len(b)} rays at aspect {a:.2f} from {tuple(round(v, 2) for v in p)} hit {kinds}")
    return issues


def shrink_until_valid(frame, limits, label, steps=6, fast=False, quiet=False):
    """Validate; on failure scale the orbit limits toward the frame pose and try again."""
    lim = {k: list(v) for k, v in limits.items()}
    for k in range(steps):
        issues = validate(frame, lim, label, fast=fast)
        if not issues:
            return lim, []
        if not quiet:
            C.log(f"camera {label}: step {k} az {[round(v, 3) for v in lim['azimuth']]}: {issues[0]}")
        f = 0.6
        lim["azimuth"] = [v * f for v in lim["azimuth"]]
        lim["polar"] = [v * f for v in lim["polar"]]
        r0 = _sph(frame["position"], frame["target"])[0]
        lim["distance"] = [r0 + (lim["distance"][0] - r0) * f, r0 + (lim["distance"][1] - r0) * f]
    return lim, validate(frame, lim, label, fast=fast)


# ----------------------------------------------------------------------------- prop frames

def _prop_objects(pid):
    return [o for o in bpy.context.scene.objects if o.get("prop") == pid and o.type == "MESH" and not o.get("no_export")]


def _bbox(objs):
    C.sync()
    pts = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def _sees(pos, pt, own):
    d = Vector(pt) - Vector(pos)
    L = d.length
    ob, loc = _cast(pos, d.normalized(), L + 0.02)
    if ob is None:
        return True
    if ob in own:
        return True
    return (loc - Vector(pos)).length > L - 0.02


def _clearance(pos):
    best = 1e9
    for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1), (0.7, 0.7, 0), (-0.7, 0.7, 0),
              (0.7, -0.7, 0), (-0.7, -0.7, 0)):
        ob, loc = _cast(pos, Vector(d).normalized(), 2.0)
        if ob is not None:
            best = min(best, (loc - Vector(pos)).length)
    return best


# per-prop hints: preferred azimuth (degrees, room frame; 0 = looking along -Y at the back wall
# from the room) and fov; most props use their own front direction
HINTS = {
    # look pass 3: subjects that were ~15% of the frame. The headset's bounding box includes its
    # lead down to the pen pot, so the solver centred on the desk: authored, from the front-right
    # with the dusk window behind it. The Lego set: authored, house about a third of the width
    "eeg_headset": dict(fov=32, frame=dict(position=(1.75, 0.95, 1.30), target=(1.31, 0.22, 1.14), fov=32.0)),
    # look pass 11: the brick kaiju stands 24 cm tall (the house was 15): aim at its chest
    "lego": dict(fov=34, frame=dict(position=(1.02, 2.25, 1.14), target=(0.385, 1.98, 0.865), fov=34.0)),
    "teer_device": dict(fov=34, dist_k=0.6),
    # the drawer's own front direction put the camera where the chair is; from the front-left
    "drawer": dict(frame=dict(position=(1.68, 1.28, 0.62), target=(1.92, 0.66, 0.26), fov=36.0)),
    # look pass 5 (review defect 8): the solver gave desk overviews (monitor ~25 % of the width,
    # books ~45 % and from above); authored, the subject at 55-65 % of the width, square on
    "monitor": dict(fov=36, frame=dict(position=(1.30, 0.98, 1.16), target=(1.10, 0.24, 1.04), fov=36.0)),
    # look pass 7: the eleven project spines fill the frame, square on
    "books": dict(fov=30, frame=dict(position=(0.88, BOOKS_Y, 1.585), target=(0.05, BOOKS_Y, 1.575), fov=30.0)),
    # look pass 5: the board moved to the side wall above the bed; square on from the room, the
    # board ~60 % of the width (the solver framed it from 2 m, high and oblique, at ~20 %)
    # (look pass 6: the board hangs 44 cm lower; the frame follows it)
    "luca_board": dict(fov=34, frame=dict(position=(2.85, 1.25, 0.96), target=(3.89, 0.95, 0.83), fov=34.0)),
    # its own frame (look pass 3): the bed whole from above its front, towel and bolster. The
    # engine only uses it once the manifest stops sending luca_bed to the board's frame
    # (look pass 6: the bed moved to (3.51, 0.84); from the room side, the night light's pool behind it)
    "luca_bed": dict(fov=40, frame=dict(position=(2.95, 1.85, 0.95), target=(3.52, 0.84, 0.12), fov=40.0)),
    "wall_screen": dict(fov=34),
    "lamp": dict(fov=36),
    "helmet": dict(fov=34),
    "tv": dict(fov=34),
    # look pass 5: the ball close and from the room side (v4: L 26, a desk leg over the left 20 %)
    # look pass 6: 30 -> 23 degrees (the ball was a quarter of the width with a black wall over the
    # right third) and a soft fill on it (lights.py, ball_fill)
    # look pass 9: the day bed now fills y 2.80..3.57 behind the old position (0.75, 2.95): the lens
    # was inside its bedding. From the room side of the ball (east of it), clear of the bed so the orbit can swing
    "basketball": dict(fov=23, frame=dict(position=(0.97, 2.40, 0.50), target=(0.215, 2.25, 0.13), fov=23.0)),
    # look pass 5: the lamp's lower arm crossed the owner's face in the frame; from the right of the
    # frame, lower, the arm passes above the picture
    "photo_frame": dict(fov=26, frame=dict(position=(0.88, 0.55, 0.92), target=(0.517, 0.135, 0.84), fov=26.0)),
    # look pass 5: the rebuilt cuff at ~55 % of the width, three-quarter onto its opening (v4: ~30 %
    # of the frame, half of it an empty lamp pool)
    # (look pass 6: 30 -> 27 degrees, the laptop's corner was in the bottom right)
    "rehab_controller": dict(fov=27, frame=dict(position=(0.477, 1.223, 0.981), target=(0.150, 0.985, 0.787), fov=27.0)),
    # look pass 5: closer, the CV's name and section heads legible
    "cv_clipboard": dict(fov=30, frame=dict(position=(2.173, 0.899, 1.219), target=(2.05, 0.199, 0.902), fov=30.0)),
}


def prop_frame(pid, yaw_deg):
    own = set(_prop_objects(pid))
    hint = HINTS.get(pid, {})
    objs = list(own)
    for extra in hint.get("include", ()):
        objs += _prop_objects(extra)
    if "frame" in hint:
        # authored (look pass 3): used when it validates, else the solver below runs
        f = dict(hint["frame"])
        rr = _sph(f["position"], f["target"])[0]
        lim0 = dict(azimuth=[-0.3, 0.3], polar=[-0.18, 0.18], distance=[rr * 0.75, rr * 1.2])
        lim, iss = shrink_until_valid(f, lim0, pid, steps=3, fast=True, quiet=True)
        iss = iss or frame_problems(f, {pid, *hint.get("include", ())})
        if not iss:
            return f
        C.log(f"camera {pid}: authored frame rejected ({iss[0]}); solving")
    lo, hi = _bbox(objs)
    c = (lo + hi) / 2
    rad = max((hi - lo).length / 2, 0.06)
    fov = hint.get("fov", 30.0)
    th = math.tan(math.radians(fov) / 2)
    d0 = min(max(1.5 * rad / th, 0.45), hint.get("max_dist", 2.3))   # bounding sphere ~ a third of the frame height
    d0 *= hint.get("dist_k", 1.0)
    front = Vector((math.sin(math.radians(yaw_deg)), -math.cos(math.radians(yaw_deg)), 0))
    home = Vector(HOME["position"])
    to_home = (home - c)
    to_home.z = 0
    to_home.normalize()
    # bias the front toward the home camera side (the visitor arrives from there)
    base = (front * 0.6 + to_home * 0.4).normalized() if front.length > 0 else to_home
    if hint.get("from_home"):
        base = to_home
    if "from_dir" in hint:
        base = Vector((hint["from_dir"][0], hint["from_dir"][1], 0.0)).normalized()
    best = None
    tried = []
    for elev in (24, 32, 16, 40):
        for off in (0, 15, -15, 30, -30, 45, -45, 60, -60):
            ca, sa = math.cos(math.radians(off)), math.sin(math.radians(off))
            h = Vector((base.x * ca - base.y * sa, base.x * sa + base.y * ca, 0))
            for dist in (d0, d0 * 0.85, d0 * 1.15, d0 * 0.7):
                dirv = (h * math.cos(math.radians(elev)) + Vector((0, 0, math.sin(math.radians(elev))))).normalized()
                p = c + dirv * dist
                if not (0.15 < p.x < LY.ROOM["w"] - 0.15 and 0.15 < p.y < LY.ROOM["d"] - 0.15 and 0.3 < p.z < 2.35):
                    continue
                pts = [c, Vector((lo.x, lo.y, hi.z)), Vector((hi.x, hi.y, hi.z)), Vector((lo.x, hi.y, (lo.z + hi.z) / 2)),
                       Vector((hi.x, lo.y, (lo.z + hi.z) / 2))]
                vis = sum(_sees(p, q, own | set(objs)) for q in pts)
                if vis < 4 or not _sees(p, c, own | set(objs)):
                    continue
                if _clearance(p) < 0.12 or in_collision(p):
                    continue
                frame = dict(position=tuple(p), target=tuple(c), fov=fov)
                rr = _sph(frame["position"], frame["target"])[0]
                lim0 = dict(azimuth=[-0.3, 0.3], polar=[-0.18, 0.18], distance=[rr * 0.75, rr * 1.2])
                lim, iss = shrink_until_valid(frame, lim0, pid, steps=3, fast=True, quiet=True)
                if not iss:
                    best = frame
                    break
                tried.append((len(iss), frame))
            if best:
                break
        if best:
            break
    if best is None and tried:
        best = dict(min(tried, key=lambda t: t[0])[1], fallback=True)
    if best is None:
        p = c + (base * 0.9 + Vector((0, 0, 0.45))).normalized() * d0
        best = dict(position=tuple(p), target=tuple(c), fov=fov, fallback=True)
    return best


def _unglTF(v):
    """glTF (x, y, z) -> Blender (x, -z, y)."""
    return Vector((v[0], -v[2], v[1]))


def _json(frame, limits=None):
    out = {"position": E.to_gltf(frame["position"]), "target": E.to_gltf(frame["target"]), "fov": round(frame["fov"], 3)}
    if limits:
        out["limits"] = {k: [round(v, 4) for v in limits[k]] for k in ("azimuth", "polar", "distance")}
    return out


def build_cameras(prop_ids, *, check=True):
    """Returns (cameras_dict_for_json, report, blender_home_camera)."""
    from lib import checks as K
    vf = vfov_from_lens(HOME["lens"])
    home = dict(position=HOME["position"], target=HOME["target"], fov=vf)
    r0 = _sph(home["position"], home["target"])[0]
    hl = dict(azimuth=HOME_LIMITS["azimuth"], polar=HOME_LIMITS["polar"],
              distance=[r0 * HOME_LIMITS["distance"][0], r0 * HOME_LIMITS["distance"][1]])
    report = {}
    collision_boxes(refresh=True)
    hl, issues = shrink_until_valid(home, hl, "home")
    report["home"] = issues
    frames = {}
    for z, cands in ZONES.items():
        chosen = None
        for f in cands:
            rz = _sph(f["position"], f["target"])[0]
            lim = dict(azimuth=ZONE_LIMITS["azimuth"], polar=ZONE_LIMITS["polar"],
                       distance=[rz * ZONE_LIMITS["distance"][0], rz * ZONE_LIMITS["distance"][1]])
            lim, iss = shrink_until_valid(f, lim, z, steps=4)
            iss = iss + frame_problems(f)
            if not iss or chosen is None or len(iss) < len(chosen[2]):
                chosen = (f, lim, iss)
            if not iss:
                break
        f, lim, iss = chosen
        frames[z] = _json(f, lim)
        report[z] = iss
    for pid in prop_ids:
        if pid == "window":          # a shell prop: its frame is WINDOW_FRAME, below
            continue
        if pid not in LY.PROPS:
            report[pid] = ["not in layout"]
            continue
        f = prop_frame(pid, LY.PROPS[pid].get("yaw", 0))
        rr = _sph(f["position"], f["target"])[0]
        lim = dict(azimuth=[-0.35, 0.35], polar=[-0.2, 0.2], distance=[rr * 0.7, rr * 1.25])
        lim, iss = shrink_until_valid(f, lim, pid, steps=5)
        frames[pid] = _json(f, lim)
        report[pid] = iss + (["fallback direction (no clear candidate)"] if f.get("fallback") else [])
    wf = dict(WINDOW_FRAME)
    rw = _sph(wf["position"], wf["target"])[0]
    wl, iss = shrink_until_valid(wf, dict(azimuth=[-0.06, 0.06], polar=[-0.04, 0.04], distance=[rw * 0.9, rw * 1.05]),
                                 "window", steps=5)
    frames["window"] = _json(wf, wl)
    report["window"] = iss
    data = {"home": _json(home, hl), "frames": frames}
    sight = {}
    for k, v in [("home", data["home"])] + list(frames.items()):
        own = {k} if k in prop_ids else set()
        o = blocker(_unglTF(v["position"]), _unglTF(v["target"]), own)
        if o:
            sight[k] = o
    report["_sight"] = sight
    if check:
        K.check_value("cameras[home]", not report["home"], "orbit limits " + str({k: [round(v, 3) for v in hl[k]] for k in hl})
                      + ("; " + "; ".join(report["home"][:3]) if report["home"] else ": no unbuilt surface or void in any pose"))
        bad = {k: v for k, v in report.items() if k not in ("home", "_sight") and v}
        pos_bad = {k: in_collision(_unglTF(v["position"])) for k, v in [("home", data["home"])] + list(frames.items())}
        pos_bad = {k: v for k, v in pos_bad.items() if v}
        K.check_value("cameras[position]", not pos_bad, f"no frame's camera stands inside a collision box ({len(collision_boxes())} boxes, "
                      f"{POS_MARGIN * 100:.0f} cm at the sides, {TOP_MARGIN * 100:.0f} cm above)" if not pos_bad else f"inside a collision box: {pos_bad}")
        K.check_value("cameras[sight]", not report["_sight"], "every frame's line of sight to its target is clear of other geometry"
                      if not report["_sight"] else f"blocked: {report['_sight']}")
        K.check_value("cameras[frames]", not bad and all(p in frames for p in prop_ids),
                      f"{len(frames)} frames ({len(prop_ids)} props + {len(ZONES)} zones + window)"
                      + (f"; problems: {dict(list(bad.items())[:4])}" if bad else "; every frame validated"))
    cam = C.camera("cam_home", home["position"], home["target"], fov_deg=vf)
    return data, report, cam


def write(path, data):
    import json
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")
    return path
