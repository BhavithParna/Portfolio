"""Clipboard with a printed CV, propped on the desk against the window sill's nose at about
70 degrees. Local: bottom edge on z 0 at y 0, the board leans back toward +Y.

A masonite board with rounded corners; a riveted base plate, a hinge roll and a curved lever
clip with a hanging slot (aluminium); two sheets of paper (the second peeks out askew). Look pass
5: the CV is real type in the shared print texture (lib/prints.py, cell 'cv': name, role and
contact lines, an ember rule, EDUCATION / EXPERIENCE / PROJECTS / AWARDS / SKILLS) on ONE smooth
face of paper. Look pass 4 set it as ~90 line boxes 0.2-0.6 mm proud of the sheet, each its own
light-map island of a few texels: they baked as a glowing smear and two black blocks (look4
review defect 4)."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib import prints as PRN  # noqa: E402
from lib.palette import P  # noqa: E402

SPEC = dict(id="cv_clipboard", size=(0.23, 0.12, 0.31), tris=1500, lm_density=2.2, atlas="props")
LEAN = 20.0
UPRIGHT = G.TRS((0, 0, 0), (90, 0, 0))     # polygon (x, z) extruded along -Y: prism z = -y
SIDE = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # polygon (y, z) extruded along x
PAPER_Y = -0.0037                          # front of the top sheet (board frame)
EDGE = G.paint("#b3aa96", "matte")        # cut paper edge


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


def _band(pts, t):
    """Closed outline of a polyline (y, z) thickened by t."""
    P_ = [Vector(p) for p in pts]
    a, b = [], []
    for i in range(len(P_)):
        d = (P_[min(i + 1, len(P_) - 1)] - P_[max(i - 1, 0)]).normalized()
        n = Vector((-d.y, d.x))
        a.append(tuple(P_[i] + n * (t / 2)))
        b.append(tuple(P_[i] - n * (t / 2)))
    return a + b[::-1]


def build():
    R = G.TRS((0, 0.003, 0.0012), (-LEAN, 0, 0))     # lean back: the top moves toward +Y
    b = G.Builder()          # bevelled board and clip
    b.prism(P.masonite, _rr(0.230, 0.320, 0.011, 3, 0, 0.160), -0.003, 0.003, M=R @ UPRIGHT)
    b.prism(P.alu, _rr(0.104, 0.030, 0.006, 2, 0, 0.303), 0.0030, 0.0044, M=R @ UPRIGHT)        # base plate
    lever = [(-0.0098, 0.3165), (-0.0128, 0.3080), (-0.0136, 0.2970), (-0.0124, 0.2880), (-0.0094, 0.2815),
             (-0.0060, 0.2775), (-0.0049, 0.2755), (-0.0054, 0.2735)]
    b.prism(P.alu, _band(lever, 0.0013), -0.046, 0.046, M=R @ SIDE)
    b.cyl(P.alu, (0, -0.0074, 0.3155), 0.0036, 0.100, rot=(0, 90, 0), seg=12, M=R)               # hinge roll
    board = b.finish("cv_board", bevel=0.0010, bevel_seg=1)

    d = G.Builder()          # paper and print (crisp)
    for x in (-0.040, 0.040):
        d.cyl(P.alu, (x, -0.0046, 0.2960), 0.0026, 0.0008, rot=(90, 0, 0), seg=10, M=R)          # rivets
    d.prism(P.black, _rr(0.024, 0.0055, 0.0026, 2, 0, 0.2990), 0.01425, 0.01445, M=R @ UPRIGHT)  # hang slot
    # sheets: the lower one askew, the top one square and printed (its cut edges a shade darker,
    # so a sub-texel edge strip never reads brighter than the page)
    d.box(P.cream, (0.004, -0.0032, 0.1465), (0.210, 0.0004, 0.281), M=R @ G.TRS((0, 0, 0), (0, -1.6, 0)))
    PRN.sheet(d, "cv", -0.105, 0.105, 0.010, 0.289, PAPER_Y, -0.0033, R, EDGE, P.paper)
    paper = d.finish("cv_paper")
    ob = G.join([board, paper], "cv_clipboard")
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
