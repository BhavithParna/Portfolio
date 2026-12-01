"""Laptop running the TeerBench GUI (engine: src/room/props/laptop). Spec: 0.32 x 0.22, base
0.016, screen 0.21. Local: the user sits at -Y, hinge at +Y, lid leaning back 16 degrees.

Aluminium unibody on four rubber feet: a full keyboard of tapered black caps (function row,
arrow cluster, wide space bar), speaker grilles either side, a trackpad with a dark outline,
ports in the sides; a black hinge barrel; the lid with a black glass bezel round the screen,
a webcam, and a logo on its back."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="laptop", size=(0.32, 0.27, 0.225), tris=3500, lm_density=1.6, atlas="props")
LID = -16.0      # degrees about X: top leans toward +Y
HINGE = (0, 0.108, 0.0135)
UPRIGHT = G.TRS((0, 0, 0), (90, 0, 0))     # polygon (x, z) extruded along -Y: prism z = -y
SQ = math.sqrt(0.5)


def _rr(w, h, r, k=4, cx=0.0, cy=0.0):
    """Rounded rectangle, counter-clockwise, k segments per corner."""
    out = []
    for i, (sx, sy) in enumerate(((1, -1), (1, 1), (-1, 1), (-1, -1))):
        ox, oy = cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)
        a0 = -90 + 90 * i
        for j in range(k + 1):
            a = math.radians(a0 + 90 * j / k)
            out.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return out


def _key(b, p, x, y, w, d, z0, h=0.0011, top=0.86):
    """A tapered key cap: w x d footprint on z0, top face `top` of that."""
    b.cyl(p, (0, 0, 0), SQ, 1.0, r2=SQ * top, rot=(0, 0, 45), seg=4, smooth=False,
          M=G.TRS((x, y, z0 + h / 2), (0, 0, 0), (w, d, h)))


# rows from the front: (centre y, depth, [(units, kind)]) ; kind 'h' = half-height arrow pair
ROWS = [
    (-0.0322, 0.0158, [1, 1, 1, 1.25, 5, 1.25, 1, "arrows"]),
    (-0.0136, 0.0158, [2.25] + [1] * 10 + [2.25]),
    (0.0050, 0.0158, [1.75] + [1] * 11 + [1.75]),
    (0.0236, 0.0158, [1.5] + [1] * 12 + [1.0]),
    (0.0422, 0.0158, [1] * 13 + [1.5]),
    (0.0578, 0.0098, [1.5] + [1] * 12 + [1.0]),
]
KB_W = 0.268
UNIT = KB_W / 14.5
GAP = 0.0030
DECK = 0.0150


def build():
    b = G.Builder()          # bevelled aluminium
    b.prism(P.alu, _rr(0.320, 0.220, 0.012, 4), 0.0016, DECK)
    hinge = G.TRS(HINGE, (LID, 0, 0))
    b.prism(P.alu, _rr(0.320, 0.213, 0.010, 4, 0, 0.1065), -0.0030, 0.0030, M=hinge @ UPRIGHT)
    shell = b.finish("laptop_shell", bevel=0.0017, bevel_seg=2)

    d = G.Builder()          # deck, keys and lid details (crisp)
    for sx in (-1, 1):
        for sy in (-1, 1):
            d.cyl(P.black, (sx * 0.128, sy * 0.086, 0.0009), 0.0065, 0.0018, seg=12)       # rubber feet
    # keyboard
    for yc, dep, keys in ROWS:
        x = -KB_W / 2
        for k in keys:
            if k == "arrows":
                w = UNIT - GAP
                hd = (dep - GAP) / 2
                # left, (up over down), right: half-height caps
                _key(d, P.black, x + UNIT * 0.5, yc - hd / 2 - GAP / 4, w, hd, DECK)
                _key(d, P.black, x + UNIT * 1.5, yc + hd / 2 + GAP / 4, w, hd, DECK)
                _key(d, P.black, x + UNIT * 1.5, yc - hd / 2 - GAP / 4, w, hd, DECK)
                _key(d, P.black, x + UNIT * 2.5, yc - hd / 2 - GAP / 4, w, hd, DECK)
                x += 3 * UNIT
                continue
            w = k * UNIT
            _key(d, P.black, x + w / 2, yc, w - GAP, dep, DECK)
            x += w
    # speaker grilles either side of the keyboard
    for sx in (-1, 1):
        d.prism(P.grey, _rr(0.0095, 0.096, 0.0035, 2, sx * 0.1475, 0.0130), DECK - 0.0002, DECK + 0.0002)
    # trackpad: dark outline under a satin pad
    d.prism(P.black, _rr(0.1212, 0.0612, 0.0070, 3, 0, -0.0745), DECK - 0.0002, DECK + 0.00015)
    d.prism(P.lightgrey, _rr(0.1200, 0.0600, 0.0064, 3, 0, -0.0745), DECK - 0.0002, DECK + 0.0003)
    # front finger scoop
    d.prism(P.grey, _rr(0.050, 0.0030, 0.0014, 2, 0, -0.1092), DECK - 0.0006, DECK + 0.0001)
    # ports: two USB-C on the left, one and a headphone jack on the right
    side = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))     # polygon (y, z), extruded along x
    for y in (-0.020, -0.004):
        d.prism(P.black, _rr(0.0090, 0.0032, 0.0015, 2, y, 0.0082), -0.1605, -0.1590, M=side)
    d.prism(P.black, _rr(0.0090, 0.0032, 0.0015, 2, -0.012, 0.0082), 0.1590, 0.1605, M=side)
    d.cyl(P.black, (0.1598, 0.010, 0.0082), 0.0018, 0.0010, rot=(0, 90, 0), seg=10)
    # hinge barrel
    d.cyl(P.black, HINGE, 0.0047, 0.262, rot=(0, 90, 0), seg=14)
    # lid: black glass bezel (front at y -0.0033, screen at -0.0036), webcam, logo on the back
    d.prism(P.black, _rr(0.3150, 0.2085, 0.0088, 4, 0, 0.1075), 0.0027, 0.0033, M=hinge @ UPRIGHT)
    d.cyl(P.grey, (0, -0.00345, 0.2050), 0.0021, 0.0003, rot=(90, 0, 0), seg=12, M=hinge)
    d.cyl(P.black, (0, -0.00360, 0.2050), 0.0011, 0.0003, rot=(90, 0, 0), seg=10, M=hinge)
    d.cyl(P.lightgrey, (0, 0.0031, 0.1200), 0.0125, 0.0004, rot=(90, 0, 0), seg=24, M=hinge)
    detail = d.finish("laptop_detail")
    body = G.join([shell, detail], "laptop")
    PR.baked(body, SPEC)
    scr = G.screen_quad("laptop_screen", 0.288, 0.180, mat.screen("laptop"), at=(0, -0.0036, 0.110))
    scr.data.transform(hinge)
    PR.live(scr, SPEC, screen="laptop")
    G.parent(scr, body)
    return [body, scr]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
