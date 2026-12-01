"""Desk lamp (gate A change 5: a two-arm lamp), modelled after a sprung architect's lamp:
a heavy two-step cast base on a rubber foot ring with a push switch and a cable grommet, a
swivel turret carrying a fork; a lower arm of twin rods with two extension springs hooked
between a fork lug and a hanger halfway up; a knuckle with a tension knob at each joint; an
upper arm of twin rods with a parallel link rod underneath; a cone shade (domed back, seam
bead, straight conical skirt, rolled rim) in amber enamel with a cream inside, a neck, a switch
button and a warm bulb; the mains cable runs from the shade neck down the arms into the base.

Contract parts: lamp__shade (light-mapped), lamp__bulb (emissive, live; the engine dims it in
the 'off' state). The light itself is a point light at the bulb (lights.py uses rig()): the shade
shapes the pool and its inside glows from the bulb, as a real one does.

Built around layout.LAMP (room coordinates) and expressed relative to the base point, so the
prop's local origin is the base centre; placed with yaw 0."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

import layout as LY  # noqa: E402
from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="lamp", size=(0.31, 0.38, 0.53), tris=12000, lm_density=2.0, atlas="props",
            parts=("lamp__shade", "lamp__bulb"))
SHADE_LEN, SHADE_R = 0.165, 0.076
JOINT_Z = 0.058          # base knuckle height above the desk
NECK = 0.046             # shade knuckle: this far behind the shade apex, on the light axis
BASE_R = 0.0705
# look pass 3: the arms swing about the line from the base knuckle to the shade knuckle, so their
# plane faces the home camera instead of lying edge-on to it (the elbow comes in a little, REACH,
# to stay inside the SPEC box); the bulb, the light axis, the shade (layout.LAMP shade/aim) and
# the base do not move, so rig()['bulb'/'axis'/'apex'] are unchanged
SWING = 92.0
REACH = 0.90             # elbow offset from that line, relative to layout.LAMP's (fits SPEC size)

Z = Vector((0.0, 0.0, 1.0))


def rig(world=True):
    """Key points of the lamp. world=True: room coordinates; else relative to the base."""
    base = Vector(LY.LAMP["base"])
    o = base if not world else Vector((0, 0, 0))
    shade_c, aim, elbow0 = Vector(LY.LAMP["shade"]), Vector(LY.LAMP["aim"]), Vector(LY.LAMP["elbow"])
    d = (aim - shade_c).normalized()                # light axis (out of the opening)
    apex = shade_c - d * 0.085
    pivot = apex - d * NECK
    bulb = apex + d * 0.05
    joint = base + Vector((0, 0, JOINT_Z))
    ax = (pivot - joint).normalized()
    foot = joint + ax * (elbow0 - joint).dot(ax)
    elbow = foot + Matrix.Rotation(math.radians(SWING), 3, ax) @ (elbow0 - foot) * REACH
    q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return dict(base=base - o, joint=base + Vector((0, 0, JOINT_Z)) - o, elbow=elbow - o, pivot=pivot - o,
                apex=apex - o, bulb=bulb - o, aim=aim - o, axis=d, Msh=Matrix.Translation(apex - o) @ q)


# ----------------------------------------------------------------------------- helpers

def _along(c, axis):
    """Matrix putting local +Z along `axis` at point c."""
    q = Vector(axis).normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
    return Matrix.Translation(Vector(c)) @ q


def _cyl(b, p, c, axis, r, h, off=0.0, r2=None, seg=16, smooth=True):
    """Cylinder of length h along `axis`, centred at c + axis * off."""
    return b.cyl(p, (0, 0, off), r, h, r2=r2, seg=seg, smooth=smooth, M=_along(c, axis))


def _rod(b, p, p0, p1, r, seg=10):
    ax = p1 - p0
    return _cyl(b, p, (p0 + p1) / 2, ax, r, ax.length, seg=seg)


def _frame(o, u, v, w):
    """Right-handed frame (w flipped if needed, so boxes built in it are never inside out)."""
    if Vector(u).cross(Vector(v)).dot(Vector(w)) < 0:
        w = -Vector(w)
    M = Matrix((tuple(u), tuple(v), tuple(w))).transposed().to_4x4()
    M.translation = Vector(o)
    return M


def _hull(pts):
    pts = sorted(set((round(x, 6), round(y, 6)) for x, y in pts))

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, hi = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], p) <= 0:
            hi.pop()
        hi.append(p)
    return lo[:-1] + hi[:-1]


def _circle(cx, cy, r, k=14):
    return [(cx + r * math.cos(2 * math.pi * i / k), cy + r * math.sin(2 * math.pi * i / k)) for i in range(k)]


def _spring(b, p0, p1, side, r=0.0052, wire=0.00105, turns=20, k=6):
    """Extension spring from pin p0 to pin p1: close-hooked ends, open coil between."""
    ax = p1 - p0
    L = ax.length
    t = ax.normalized()
    u = (side - t * side.dot(t)).normalized()
    w = t.cross(u)
    a0, a1 = 0.09 * L, 0.91 * L
    pts = [p0, p0 + t * (0.05 * L)]
    n = turns * k
    for i in range(n + 1):
        a = 2 * math.pi * i / k
        s = a0 + (a1 - a0) * i / n
        pts.append(p0 + t * s + u * (math.cos(a) * r) + w * (math.sin(a) * r))
    pts += [p0 + t * (0.95 * L), p1]
    b.tube(P.chrome, [tuple(q) for q in pts], wire, seg=4, smooth_pts=False, cap=True)


def _knuckle(b, c, n, hub_r, half, knob_r, knob_side=-1.0):
    """Hub along n spanning +-half, an axle, a faceted tension knob with a chrome cap on the
    knob side and a hex nut on the other."""
    _cyl(b, P.steel, c, n, hub_r, 2 * half, seg=20)
    _cyl(b, P.chrome, c, n, 0.0042, 2 * half + 0.016, seg=12)
    ks = knob_side
    _cyl(b, P.black, c, n, knob_r, 0.009, off=ks * (half + 0.0085), seg=8, smooth=False)
    _cyl(b, P.chrome, c, n, knob_r * 0.5, 0.003, off=ks * (half + 0.0135), seg=14)
    _cyl(b, P.black, c, n, 0.0062, 0.004, off=-ks * (half + 0.004), seg=6, smooth=False)


# ----------------------------------------------------------------------------- build

def build():
    R = rig(world=False)
    J, E, Pv, Msh, d = R["joint"], R["elbow"], R["pivot"], R["Msh"], R["axis"]
    n = (E - J).cross(Pv - E).normalized()          # normal of the arm plane (knuckle axes)
    t1 = (E - J).normalized()
    t2 = (Pv - E).normalized()
    s1 = n.cross(t1).normalized()                    # in-plane, off the lower arm toward the upper arm
    s2 = n.cross(t2).normalized()                    # in-plane, under the upper arm
    u = Z.cross(n).normalized()                      # horizontal, in the arm plane

    b = G.Builder()          # bevelled hard parts
    # base: rubber foot ring, a heavy lower disc, a sloped upper step
    b.lathe(P.black, [(BASE_R - 0.0065, 0.0), (BASE_R - 0.0012, 0.0), (BASE_R - 0.0010, 0.0028),
                      (BASE_R - 0.0065, 0.0028)], seg=48, closed=True)
    b.lathe(P.steel, [(0, 0.0026), (BASE_R - 0.003, 0.0026), (BASE_R - 0.0004, 0.0042), (BASE_R, 0.0070),
                      (BASE_R, 0.0128), (BASE_R - 0.0016, 0.0158), (BASE_R - 0.0055, 0.0172), (0.050, 0.0178),
                      (0.0478, 0.0196), (0.0452, 0.0262), (0.0418, 0.0282), (0, 0.0286)], seg=48)
    # swivel turret with a chrome collar
    b.cyl(P.steel, (0, 0, 0.0330), 0.0175, 0.0092, seg=28)
    b.cyl(P.chrome, (0, 0, 0.0388), 0.0182, 0.0026, seg=28)
    # fork: two cheeks with a lug toward s1 for the springs' lower pin
    pin_lo = J + s1 * 0.019 - t1 * 0.004
    pl = pin_lo - J
    cheek = _hull([(-0.0125, 0.0372 - JOINT_Z), (0.0125, 0.0372 - JOINT_Z)] + _circle(0, 0, 0.0122)
                  + _circle(pl.dot(u), pl.dot(Z), 0.0062))
    for sgn in (-1, 1):
        w0 = sgn * 0.0178
        w1 = sgn * 0.0218
        b.prism(P.steel, cheek, min(w0, w1), max(w0, w1), M=_frame(J, u, Z, n))
    _cyl(b, P.chrome, pin_lo, n, 0.0026, 0.040, seg=10)
    _knuckle(b, J, n, 0.0108, 0.0165, 0.0125)
    # base push switch (toward the camera side, +X) and the cable grommet behind the turret
    b.cyl(P.black, (0.050, 0.0, 0.0188), 0.0072, 0.0028, seg=18)
    b.cyl(P.chrome, (0.050, 0.0, 0.0212), 0.0046, 0.0036, seg=16)
    gro = Vector((0, 0, 0)) - Vector((s1.x, s1.y, 0)).normalized() * 0.032 + Vector((0, 0, 0.0262))
    b.cyl(P.black, tuple(gro), 0.0052, 0.0032, seg=14)

    # lower arm: twin rods, a spring hanger halfway up
    L1 = (E - J).length
    for sgn in (-1, 1):
        _rod(b, P.steel, J + n * (sgn * 0.0125), E + n * (sgn * 0.0125), 0.0040)
    pin_hi = J + t1 * (0.56 * L1) + s1 * 0.019
    for sgn in (-1, 1):
        c = J + t1 * (0.56 * L1) + s1 * 0.0095 + n * (sgn * 0.0125)
        b.box(P.steel, (0, 0, 0), (0.0095, 0.024, 0.0028), M=_frame(c, t1, s1, n))
    _cyl(b, P.chrome, pin_hi, n, 0.0024, 0.030, seg=10)
    # elbow knuckle, with a lever toward s2 for the link rod
    _knuckle(b, E, n, 0.0118, 0.0170, 0.0135)
    lev_e = E + s2 * 0.021
    b.box(P.steel, (0, 0, 0), (0.010, 0.026, 0.0036), M=_frame(E + s2 * 0.011, t2, s2, n))
    _cyl(b, P.chrome, lev_e, n, 0.0024, 0.009, seg=10)
    # upper arm: twin rods + the parallel link rod underneath
    for sgn in (-1, 1):
        _rod(b, P.steel, E + n * (sgn * 0.0105), Pv + n * (sgn * 0.0105), 0.0036)
    lev_p = Pv + s2 * 0.021
    _rod(b, P.steel, lev_e + t2 * 0.004, lev_p - t2 * 0.004, 0.0024, seg=8)
    b.box(P.steel, (0, 0, 0), (0.009, 0.026, 0.0034), M=_frame(Pv + s2 * 0.011, t2, s2, n))
    _cyl(b, P.chrome, lev_p, n, 0.0022, 0.008, seg=10)
    # shade knuckle
    _knuckle(b, Pv, n, 0.0098, 0.0140, 0.0112)
    # cable clips on the upper and lower arm
    clips = [(E + (Pv - E) * f, n, t2) for f in (0.32, 0.70)] + [(J + (E - J) * f, n, t1) for f in (0.30, 0.74)]
    for c, nn, tt in clips:
        b.box(P.black, (0, 0, 0), (0.0055, 0.0072, 0.0165), M=_frame(c + nn * 0.0185, tt, tt.cross(nn), nn))
    hard = b.finish("lamp_hard", bevel=0.0011, bevel_seg=1)

    # springs and the mains cable (no bevel)
    w = G.Builder()
    for sgn in (-1, 1):
        o = n * (sgn * 0.0064)
        _spring(w, pin_lo + o, pin_hi + o, n)
    cab = [Msh @ Vector((0.0, -0.004, -0.036)), Pv + n * 0.010 - d * 0.004 + s2 * 0.006, Pv + n * 0.026 + s2 * 0.010]
    for f, sag in ((0.20, 0.010), (0.32, 0.012), (0.52, 0.016), (0.70, 0.012), (0.86, 0.012)):
        cab.append(Pv + (E - Pv) * f + n * 0.0255 + s2 * sag)
    cab += [E + n * 0.030 + s2 * 0.006 - t1 * 0.004, E + n * 0.029 - s1 * 0.012 - t1 * 0.030]
    for f, off in ((0.74, 0.010), (0.52, 0.013), (0.30, 0.010), (0.16, 0.014)):
        cab.append(J + (E - J) * f + n * 0.0255 - s1 * off)
    cab += [J + n * 0.031 - s1 * 0.030 - t1 * 0.010, gro + n * 0.010 + Vector((0, 0, 0.012)), gro + Vector((0, 0, 0.003))]
    w.tube(P.black, [tuple(q) for q in cab], 0.0017, seg=5, n=3)
    soft = w.finish("lamp_soft")
    arm = G.join([hard, soft], "lamp")
    PR.baked(arm, SPEC)

    # shade: one closed lathe solid; amber enamel outside and on the rolled rim, cream inside.
    # Local +Z of Msh runs from the apex out of the opening; local +Y is the shade's top.
    dome = [(0.040 * math.sin(math.radians(a)), 0.010 - 0.040 * math.cos(math.radians(a))) for a in (18, 36, 54, 70, 82, 90)]
    dome_in = [(0.0378 * math.sin(math.radians(a)), 0.010 - 0.0378 * math.cos(math.radians(a))) for a in (90, 75, 58, 40, 20)]
    outer = ([(0, -0.0300)] + dome
             + [(0.0418, 0.0115), (0.0418, 0.0172)]                                           # seam bead
             + [(0.0450, 0.0380), (0.0521, 0.0680), (0.0591, 0.0980), (0.0661, 0.1280),       # straight cone
                (0.0716, 0.1520), (0.0748, 0.1645)]
             # rolled rim, look pass 3: three bands of 6-8 mm instead of five of 3-5 mm (thin
             # bands baked into slivers of light map and sparkled along the shade's edges)
             + [(0.0800, 0.1700), (0.0730, 0.1714)])
    inner = ([(0.0721, 0.1650), (0.0692, 0.1520), (0.0638, 0.1280), (0.0568, 0.0980), (0.0497, 0.0680),
              (0.0428, 0.0380), (0.0382, 0.0200)] + dome_in + [(0, -0.0278)])
    seg = 36
    s = G.Builder()
    faces = s.lathe(P.shade, outer + inner, seg=seg, M=Msh, closed=True, sharp_deg=30)
    s._tag(faces[len(outer) * seg:], P.shade_inner, True)
    s.cyl(P.black, (0, 0, -(NECK + 0.028) / 2), 0.0084, NECK - 0.028, seg=16, M=Msh)  # neck
    s.cyl(P.black, (0, 0, -0.0290), 0.0130, 0.0040, seg=20, M=Msh)                   # neck collar on the dome
    s.cyl(P.black, (0, 0, 0.0115), 0.0158, 0.0300, seg=18, M=Msh)                    # bulb socket
    s.cyl(P.black, (0, 0, 0.0285), 0.0168, 0.0030, seg=18, M=Msh)                    # socket ring
    sw = Msh @ Vector((0.0, 0.0306, -0.0157))
    swa = Msh.to_3x3() @ Vector((0, 0.766, -0.643))
    s.cyl(P.black, (0, 0, 0.0005), 0.0064, 0.0050, seg=16, M=_along(sw, swa))          # switch housing
    s.cyl(P.black, (0, 0, 0.0045), 0.0040, 0.0040, seg=14, M=_along(sw, swa))          # push button
    shade = s.finish("lamp__shade")
    PR.baked(shade, SPEC, density=3.0)
    G.parent(shade, arm)

    bb = G.Builder()
    bb.ell(mat.bulb(), tuple(Msh @ Vector((0, 0, 0.05))), (0.026, 0.026, 0.026), seg=16, rings=10)
    bulb = bb.finish("lamp__bulb")
    PR.live(bulb, SPEC, states="on")
    for a in ("visible_diffuse", "visible_glossy", "visible_transmission", "visible_shadow", "visible_volume_scatter"):
        setattr(bulb, a, False)
    G.parent(bulb, arm)
    glow = _glow_shell(Msh)
    G.parent(glow, arm)
    return [arm, shade, bulb, glow]


# look pass 4 (lamp reads as lit): the shade's mouth faces ~100 degrees away from the home camera,
# so neither the bulb nor the lit inside is ever seen from home. lamp__glow is a skin 0.7 mm
# outside the lower skirt and the rolled rim whose vertex colour runs 0 at mid-cone to 1 at the
# rim; the engine draws it additively in warm amber, faded by the light state (engine.ts,
# GLOW_MATERIAL), so the enamel reads as glowing through at its edge when the lamp is on and is
# plainly dark when it is off. Cycles never sees it (no camera or light rays): bakes, the loader
# still and the panoramas are unchanged, and the pool does not move.
GLOW_FROM = 0.080        # profile height (from the apex) where the glow starts
GLOW_GAMMA = 1.7


def _glow_material():
    import bpy
    m = bpy.data.materials.get("lamp_glow")
    if m is not None:
        return m
    m = bpy.data.materials.new("lamp_glow")
    nt = m.node_tree
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    ca = nt.nodes.new("ShaderNodeVertexColor")
    ca.layer_name = G.COL
    nt.links.new(ca.outputs["Color"], p.inputs["Base Color"])     # makes the exporter write COLOR_0
    p.inputs["Roughness"].default_value = 1.0
    m.use_backface_culling = True
    return m


def _glow_shell(Msh, seg=36, off=0.0007):
    outer = [(0.0450, 0.0380), (0.0521, 0.0680), (0.0591, 0.0980), (0.0661, 0.1280), (0.0716, 0.1520),
             (0.0748, 0.1645), (0.0800, 0.1700)]
    # the skirt from GLOW_FROM to the rim, 2 samples per profile segment, each pushed out along
    # the profile's outward normal (r, z plane; the skirt widens toward +z, so it leans to -z)
    pts = []
    for i in range(len(outer) - 1):
        (r0, z0), (r1, z1) = outer[i], outer[i + 1]
        n = Vector((z1 - z0, -(r1 - r0))).normalized()
        for k in range(2):
            t = k / 2
            pts.append((r0 + (r1 - r0) * t, z0 + (z1 - z0) * t, n))
    pts.append((outer[-1][0], outer[-1][1], n))
    prof = []
    for j, (r, z, n) in enumerate(pts):
        if z < GLOW_FROM:
            continue
        if not prof and j:
            rp, zp, _ = pts[j - 1]
            t = (GLOW_FROM - zp) / (z - zp)
            prof.append((rp + (r - rp) * t + n.x * off, GLOW_FROM + n.y * off))
        prof.append((r + n.x * off, z + n.y * off))
    b = G.Builder()
    gm = _glow_material()
    b.lathe(gm, prof, seg=seg, M=Msh, closed=False)
    z_lo, z_hi = prof[0][1], prof[-1][1]
    Mi = Msh.inverted()
    R = Mi.to_3x3()
    inward = 0
    for f in b.bm.faces:
        c = Mi @ f.calc_center_median()
        nl = R @ f.normal
        inward += 1 if (nl.x * c.x + nl.y * c.y) < 0 else -1
        for lp in f.loops:
            z = (Mi @ lp.vert.co).z
            t = min(1.0, max(0.0, (z - z_lo) / (z_hi - z_lo))) ** GLOW_GAMMA
            lp[b.col] = (t, t, t, 1.0)
    if inward > 0:                       # back-face culled in the browser: it must face outward
        for f in b.bm.faces:
            f.normal_flip()
    glow = b.finish("lamp__glow")
    PR.live(glow, SPEC, states="on")
    for a in ("visible_camera", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_shadow",
              "visible_volume_scatter"):
        setattr(glow, a, False)
    return glow


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
