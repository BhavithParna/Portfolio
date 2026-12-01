"""Round wall clock, cream face, thin hands; shows IST in the browser (engine: src/room/props/clock).
Spec: 0.26 diameter, 0.04 deep, on the back wall. Local: back on y = 0, face toward -Y.

A walnut case with a rounded front rim and a black inner step; a cream dial with a railway
minute track (an outer ring), bold hour bars, longer quarter bars and two small printed lines; tapered baton
hour and minute hands, a slim ember second hand with a disc near its tip and a counterweight;
a centre cap; a domed glass crystal over it all (the window's glass material).

Contract parts: clock__hour, clock__minute, clock__second are pivots at the clock centre; at zero
rotation each hand points to 12; in Blender a hand's local +Z points to 12 and local -Y out of the
face. Their meshes are children (quantisation would otherwise move the pivot)."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="clock", size=(0.26, 0.042, 0.26), tris=4000, lm_density=2.0, atlas="props",
            parts=("clock__hour", "clock__minute", "clock__second"))
R = 0.13
FACE_Y = -0.027      # face surface (local y); the face looks toward -Y
DIAL_R = 0.1118
SEG = 56


def _hand_poly(name):
    """Hand outline in (x, up) about the centre."""
    if name == "hour":
        return [(-0.0046, -0.0170), (0.0046, -0.0170), (0.0050, 0.0), (0.0036, 0.0590), (0.0, 0.0640),
                (-0.0036, 0.0590), (-0.0050, 0.0)]
    if name == "minute":
        return [(-0.0036, -0.0210), (0.0036, -0.0210), (0.0036, 0.0), (0.0021, 0.0900), (0.0, 0.0950),
                (-0.0021, 0.0900), (-0.0036, 0.0)]
    return [(-0.0021, -0.0300), (0.0021, -0.0300), (0.0008, 0.0), (0.0006, 0.0960), (-0.0006, 0.0960),
            (-0.0008, 0.0)]


def build():
    b = G.Builder()
    Rc = G.TRS((0, 0, R), (90, 0, 0))      # lathe axis +Z -> -Y (out of the face)
    case = [(0, 0.0), (R - 0.0060, 0.0), (R - 0.0018, 0.0016), (R, 0.0060), (R, 0.0260),
            (R - 0.0012, 0.0320), (R - 0.0045, 0.0372), (R - 0.0095, 0.0398), (R - 0.0140, 0.0392),
            (R - 0.0170, 0.0368), (0.1124, 0.0356), (0.1124, 0.0272), (0.1120, 0.0262), (0, 0.0262)]
    faces = b.lathe(P.walnut, case, seg=SEG, M=Rc, sharp_deg=40)
    b._tag(faces[9 * SEG:], P.black, True)                                          # inner step, black
    b.cyl(P.cream, (0, FACE_Y + 0.0010, R), DIAL_R, 0.0020, rot=(90, 0, 0), seg=SEG, smooth=False)   # dial
    # railway minute track: a thin outer ring with the minute ticks inside it
    fy = FACE_Y - 0.0001
    for r in (0.1052, ):
        b.lathe(P.black, [(r - 0.0005, 0.0), (r + 0.0005, 0.0), (r + 0.0005, 0.0005), (r - 0.0005, 0.0005)], seg=48,
                M=G.TRS((0, fy + 0.0004, R), (90, 0, 0)), closed=True, smooth=False)
    for h in range(60):
        a = math.radians(h * 6)
        if h % 5 == 0:
            L, w = (0.0200, 0.0056) if h % 15 == 0 else (0.0150, 0.0042)
            rr = 0.1048 - L / 2
        else:
            L, w = 0.0067, 0.0012
            rr = 0.10185
        b.box(P.black, (math.sin(a) * rr, fy, R + math.cos(a) * rr), (w, 0.0008, L), r=(0, math.degrees(a), 0))
    # printed lines under 12 and above 6
    b.box(P.ink, (0, fy + 0.0002, R + 0.050), (0.0230, 0.0004, 0.0026))
    b.box(P.ink, (0, fy + 0.0002, R + 0.0455), (0.0140, 0.0004, 0.0012))
    b.box(P.ink, (0, fy + 0.0002, R - 0.052), (0.0180, 0.0004, 0.0014))
    body = b.finish("clock")
    PR.baked(body, SPEC)

    out = [body]
    hands = (("hour", 0.0018, 0.0012, P.black, 0.0072),
             ("minute", 0.0034, 0.0010, P.black, 0.0058),
             ("second", 0.0050, 0.0008, P.ember, 0.0034))
    for name, dy, t, paint, boss in hands:
        y = FACE_Y - dy
        piv = G.empty(f"clock__{name}", (0, y, R))
        PR.node(piv, SPEC)
        PR.pivot(piv)
        hb = G.Builder()
        M = G.TRS((0, 0, R), (90, 0, 0))     # polygon (x, up) on the dial, extruded along -Y
        hb.prism(paint, _hand_poly(name), -(y + t / 2), -(y - t / 2), M=M)
        hb.cyl(paint, (0, y, R), boss, t, rot=(90, 0, 0), seg=16)
        if name == "second":
            hb.cyl(paint, (0, y, R + 0.0820), 0.0050, t, rot=(90, 0, 0), seg=16)        # disc near the tip
            hb.cyl(paint, (0, y, R - 0.0240), 0.0042, t, rot=(90, 0, 0), seg=14)        # counterweight
        hand = hb.finish(f"clock__{name}_mesh")
        PR.baked(hand, SPEC)
        # no baked hand shadow on the face (the hands move). Look pass 4: diffuse rays too; with
        # only shadow rays off, the hands (1-3 mm above the dial) still blocked the bounce light
        # that lights the face and baked a dark streak from 12 to 6 under their rest pose
        for a in ("visible_shadow", "visible_diffuse", "visible_glossy", "visible_transmission"):
            setattr(hand, a, False)
        G.parent(hand, piv)
        G.parent(piv, body)
        out += [piv, hand]
    cap = G.Builder()
    cap.cyl(P.black, (0, FACE_Y - 0.0064, R), 0.0042, 0.0016, rot=(90, 0, 0), seg=16)
    cap.cyl(P.ember, (0, FACE_Y - 0.0074, R), 0.0022, 0.0006, rot=(90, 0, 0), seg=12)
    capo = cap.finish("clock_cap")
    PR.baked(capo, SPEC)
    for a in ("visible_shadow", "visible_diffuse", "visible_glossy", "visible_transmission"):
        setattr(capo, a, False)
    G.parent(capo, body)
    out.append(capo)

    # domed crystal: 0.8 mm shell from the bezel seat to 8 mm proud at the centre
    rim_r, rim_z, apex = 0.1126, 0.0356, 0.0435
    h = apex - rim_z
    rs = (rim_r ** 2 + h ** 2) / (2 * h)
    prof = []
    for k in range(5):
        r = rim_r * (1 - k / 4) ** 0.8 if k < 4 else 0.0
        prof.append((r, apex - (rs - math.sqrt(rs * rs - r * r))))
    inner = [(r, z - 0.0008) for r, z in reversed(prof)]
    gb = G.Builder()
    gb.lathe(mat.glass("window_glass"), prof + inner, seg=40, M=Rc, closed=True)
    glass = gb.finish("clock_glass")
    PR.live(glass, SPEC)
    for a in ("visible_diffuse", "visible_shadow"):
        setattr(glass, a, False)            # the bake sees through it (bounce and shadow rays)
    G.parent(glass, body)
    out.append(glass)
    return out


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
