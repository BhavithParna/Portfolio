"""Small quadcopter on the upper shelf (the EEG-piloted drone): a carbon X plate with round motor
pads, a white canopy over the flight stack with a tilted FPV camera at the front and a LiPo
strapped on top, four brushless motors (bell, cap, shaft) with three-blade props, a lipped duct
guard round each prop on three spokes, motor wires along the arms, a whip antenna at the back
and four landing feet. Only the satin and chrome finishes (two draw calls, as in v1).
Local: front (camera) toward -Y, feet on z 0."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

SPEC = dict(id="drone", size=(0.25, 0.25, 0.075), tris=7000, lm_density=2.0, atlas="props")

ARM = 0.099                 # motor distance from the centre (diagonal)
MX = ARM / math.sqrt(2)     # motor x, y
ZP0, ZP1 = 0.014, 0.0165    # carbon plate bottom / top
R_IN, R_OUT, R_LIP = 0.0505, 0.0532, 0.0552   # duct inner, outer, top lip radius
ZD0, ZD1 = 0.0175, 0.0425   # duct bottom / top
ZPROP = 0.0375              # prop disc height


def _arc(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def _x_plate(w=0.016, rp=0.0135, u0=0.026):
    """Outline (CCW) of an X frame: four arms of width w ending in round motor pads of radius
    rp at distance ARM, joined round a central plate."""
    pts = []
    s = math.sqrt(rp * rp - (w / 2) ** 2)
    for k in range(4):
        a = math.radians(45 + 90 * k)
        d = Vector((math.cos(a), math.sin(a)))
        n = Vector((-d.y, d.x))
        def uv(u, v):   # noqa: E306
            p = d * u + n * v
            return (p.x, p.y)
        pts.append(uv(u0, -w / 2))
        pts.append(uv(ARM - s, -w / 2))
        a0 = math.degrees(math.atan2(-w / 2, -s))
        # arc CCW round the outside of the pad, from a0 (about -145) up through 0 to -a0
        for i in range(1, 12):
            t = math.radians(a0 + (-2 * a0) * i / 12)
            p = d * (ARM + rp * math.cos(t)) + n * (rp * math.sin(t))
            pts.append((p.x, p.y))
        pts.append(uv(ARM - s, w / 2))
        pts.append(uv(u0, w / 2))
    return pts


def _blade(r0=0.0055, r1=0.045):
    """Prop blade outline along +X (CCW): wide near the root, rounded tip, swept trailing edge."""
    lead, trail = [], []
    n = 4
    xe = r1 - 0.0028
    for i in range(n + 1):
        t = i / n
        x = r0 + (xe - r0) * t
        c = 0.0050 + 0.0062 * math.sin(math.pi * (0.2 + 0.8 * t))   # chord: widest at 40 %
        lead.append((x, c * 0.40))
        trail.append((x, -c * 0.60))
    yc = (lead[-1][1] + trail[-1][1]) / 2
    rt = (lead[-1][1] - trail[-1][1]) / 2
    tip = [(xe + rt * math.cos(math.radians(a)), yc + rt * math.sin(math.radians(a))) for a in (-55, -20, 20, 55)]
    return trail + tip + lead[::-1]


def build():
    # ---- hard parts, bevelled: plate, canopy, camera, battery
    h = G.Builder()
    h.prism(P.pcb_k, _x_plate(), ZP0, ZP1)
    # flight-stack bottom plate peeking out under the canopy (darker carbon edge)
    h.boxb(P.grey, -0.030, 0.030, -0.040, 0.040, ZP1, ZP1 + 0.002)
    # LiPo on top: wrapped pack with a label band, velcro strap round it
    zb0, zb1 = 0.0505, 0.0645
    h.boxb(P.grey, -0.016, 0.016, -0.022, 0.034, zb0, zb1)
    h.boxb(P.ember, -0.0163, 0.0163, 0.004, 0.020, zb0 + 0.002, zb1 + 0.0003)
    h.boxb(P.black, -0.0172, 0.0172, -0.013, -0.003, zb0 - 0.003, zb1 + 0.0009)   # strap
    h.boxb(P.lightgrey, -0.005, 0.005, -0.0136, -0.0024, zb1 + 0.0006, zb1 + 0.0016)  # strap buckle
    # FPV camera at the front: housing between two side plates, tilted up
    Mc = G.TRS((0, -0.043, 0.033), (18, 0, 0))
    h.box(P.black, (0, 0, 0), (0.019, 0.016, 0.018), M=Mc)
    for sx in (-1, 1):
        h.box(P.grey, (sx * 0.0115, 0.002, -0.001), (0.003, 0.020, 0.024), M=Mc)
    # canopy (separate builder for its bigger round-over)
    cb = G.Builder()
    rr = []
    for cx, cy, a0 in ((0.022, 0.032, 0), (-0.022, 0.032, 90), (-0.022, -0.021, 180), (0.022, -0.021, 270)):
        rr += _arc(cx, cy, 0.013, a0, a0 + 90, 4)
    cb.prism(P.white, rr, ZP1 + 0.002, 0.050)
    canopy = cb.finish("drone_canopy", bevel=0.0065, bevel_seg=3)

    # ---- round and fine parts (no bevel: smooth shading, sharp lathe/cap edges)
    b = G.Builder()
    for k in range(4):
        a = 45 + 90 * k
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        mx, my = ARM * ca, ARM * sa
        # motor: base mount, bell, cap ring, shaft, prop nut
        b.lathe(P.grey, [(0, ZP1), (0.0115, ZP1), (0.0115, ZP1 + 0.003), (0.0108, ZP1 + 0.003)], seg=16,
                M=Matrix.Translation((mx, my, 0)))
        b.lathe(P.ember, [(0.0108, ZP1 + 0.003), (0.0110, ZP1 + 0.0035), (0.0110, ZP1 + 0.0062),
                          (0.0108, ZP1 + 0.0065)], seg=16, M=Matrix.Translation((mx, my, 0)))   # bell band
        b.lathe(P.black, [(0.0108, ZP1 + 0.0065), (0.0108, ZP1 + 0.0128), (0.0098, ZP1 + 0.0140),
                          (0.0080, ZP1 + 0.0140)], seg=16, M=Matrix.Translation((mx, my, 0)))
        b.lathe(P.chrome, [(0.0080, ZP1 + 0.0140), (0.0072, ZP1 + 0.0152), (0.0016, ZP1 + 0.0152),
                           (0.0016, ZPROP + 0.0055), (0, ZPROP + 0.0055)], seg=16, M=Matrix.Translation((mx, my, 0)))
        # prop: hub + three pitched blades
        b.cyl(P.black, (mx, my, ZPROP), 0.0058, 0.0048, seg=12)
        b.cyl(P.chrome, (mx, my, ZPROP + 0.0036), 0.0032, 0.0024, seg=6, smooth=False, caps=True)
        blade = _blade()
        phase = 17 + 47 * k
        for j in range(3):
            Mb = G.TRS((mx, my, ZPROP), (0, 0, phase + 120 * j)) @ G.TRS((0, 0, 0), (13, 0, 0))
            b.prism(P.ember, blade, -0.0006, 0.0006, M=Mb)
        # landing foot under the pad
        b.lathe(P.grey, [(0, 0), (0.0052, 0), (0.0055, 0.0025), (0.0040, 0.0035), (0.0040, ZP0), (0, ZP0)],
                seg=10, M=Matrix.Translation((mx, my, 0)))
        # duct guard: a lipped ring on three spokes
        b.lathe(P.grey, [(R_IN, ZD0), (R_OUT, ZD0), (R_OUT, ZD1 - 0.004), (R_LIP, ZD1 - 0.0015),
                         (R_LIP, ZD1), (R_IN, ZD1)], seg=28, M=Matrix.Translation((mx, my, 0)), closed=True)
        for sp in (-50, 50, 180):
            t = math.radians(a + sp)
            ux, uy = math.cos(t), math.sin(t)
            r0, r1 = 0.010, R_IN + 0.0012
            b.box(P.grey, (mx + ux * (r0 + r1) / 2, my + uy * (r0 + r1) / 2, ZP0 + 0.0022),
                  (r1 - r0, 0.0042, 0.0034), r=(0, 0, math.degrees(t)))
        # three motor wires along the arm into the body
        for i, c in enumerate((P.black, P.lead, P.grey)):
            off = (i - 1) * 0.0022
            nx, ny = -sa * off, ca * off
            p0 = (mx - ca * 0.010 + nx, my - sa * 0.010 + ny, ZP1 + 0.003)
            p1 = (mx - ca * 0.030 + nx, my - sa * 0.030 + ny, ZP1 + 0.0012)
            p2 = (mx - ca * 0.060 + nx, my - sa * 0.060 + ny, ZP1 + 0.0012)
            b.tube(c, [p0, p1, p2], 0.0008, seg=4, n=2)
    # camera lens: barrel, chrome ring, dark glass
    b.cyl(P.black, (0, -0.0105, 0.0), 0.0065, 0.008, rot=(90, 0, 0), seg=16, M=Mc)
    b.cyl(P.chrome, (0, -0.0148, 0.0), 0.0058, 0.0016, rot=(90, 0, 0), seg=16, M=Mc)
    b.cyl(P.pcb_k, (0, -0.0152, 0.0), 0.0042, 0.0012, rot=(90, 0, 0), seg=16, M=Mc)
    for sx in (-1, 1):
        b.cyl(P.chrome, (sx * 0.0132, 0.002, -0.001), 0.0022, 0.0012, rot=(0, 90, 0), seg=8, M=Mc)
    # battery leads out of the back of the pack to the XT30 plug on the canopy
    yb = 0.034
    for i, c in enumerate((P.lead, P.black)):
        x = (i - 0.5) * 0.007
        b.tube(c, [(x, yb - 0.004, 0.058), (x, yb + 0.006, 0.0585), (x * 1.4, yb + 0.012, 0.054),
                   (x * 1.2, 0.044, 0.050)], 0.0016, seg=6, n=4)
    b.boxb(P.perf, -0.0085, 0.0085, 0.040, 0.048, 0.0465, 0.0535)                   # XT30 plug
    # whip antenna at the back: SMA nut, black tube, ember cap
    b.cyl(P.chrome, (0.018, 0.041, 0.040), 0.0028, 0.006, rot=(-62, 0, 0), seg=8)
    b.tube(P.black, [(0.018, 0.043, 0.0415), (0.019, 0.052, 0.054), (0.020, 0.058, 0.066),
                     (0.021, 0.061, 0.0725)], 0.0019, seg=8, n=3)
    b.cyl(P.ember, (0.021, 0.0612, 0.0725), 0.0024, 0.004, seg=8)
    # status LED window and vents on the canopy back, gold pads of the stack under the side
    b.boxb(P.ember, -0.008, 0.008, 0.0446, 0.0456, 0.030, 0.034)
    for k in range(4):
        b.boxb(P.grey, -0.014 + k * 0.008, -0.010 + k * 0.008, 0.0444, 0.0454, 0.022, 0.0275)
    fine = b.finish("drone_parts")
    hard = h.finish("drone_hard", bevel=0.0012, bevel_seg=1)
    ob = G.join([hard, canopy, fine], "drone")
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
