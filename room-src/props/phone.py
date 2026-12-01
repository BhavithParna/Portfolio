"""Phone leaning on a small stand (engine: src/room/props/phone). Spec: phone 0.072 x 0.009 x 0.150.

Phone: rounded satin frame, black glass front with an earpiece slot, dark glass back with a
camera bump (two lenses and a flash), volume and power keys, a USB-C port. Stand: a rounded
foot plate, a cradle plate the phone leans on with a ledge and a split front lip (cable notch),
held up by a hinged strut from the back of the foot."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="phone", size=(0.075, 0.095, 0.155), tris=2000, lm_density=2.0, atlas="props")
LEAN = -20.0
UPRIGHT = G.TRS((0, 0, 0), (90, 0, 0))     # polygon (x, z) extruded along -Y: prism z = -y
SIDE = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # polygon (y, z) extruded along x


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


def _bar(b, p, p0, p1, w, t, normal_hint=(1, 0, 0)):
    """A flat bar from p0 to p1, w wide along normal_hint, t thick."""
    p0, p1 = Vector(p0), Vector(p1)
    ax = (p1 - p0)
    x = Vector(normal_hint).normalized()
    z = ax.normalized()
    y = z.cross(x).normalized()
    M = Matrix((tuple(x), tuple(y), tuple(z))).transposed().to_4x4()
    M.translation = (p0 + p1) / 2
    b.box(p, (0, 0, 0), (w, t, ax.length), M=M)


def build():
    ph = G.TRS((0, -0.016, 0.083), (LEAN, 0, 0))
    up = ph @ UPRIGHT

    b = G.Builder()          # bevelled solids
    b.prism(P.lightgrey, _rr(0.072, 0.150, 0.0095, 4), -0.0045, 0.0045, M=up)          # phone frame
    # stand: foot plate, cradle plate behind the phone, strut
    b.prism(P.black, _rr(0.070, 0.100, 0.012, 3, 0, -0.004), 0.0, 0.0065)
    b.prism(P.black, _rr(0.062, 0.110, 0.008, 3, 0, -0.025), -0.0098, -0.0048, M=up)
    b.boxb(P.black, -0.031, 0.031, -0.0078, 0.0098, -0.0812, -0.0752, M=ph)            # ledge
    for sx in (-1, 1):                                                                   # split front lip
        b.boxb(P.black, sx * 0.0085 if sx > 0 else -0.031, 0.031 if sx > 0 else -0.0085,
               -0.0080, -0.0058, -0.0812, -0.0700, M=ph)
    top = ph @ Vector((0, 0.0110, -0.004))
    _bar(b, P.black, (0, 0.040, 0.0060), (0, top.y + 0.0012, top.z - 0.0022), 0.022, 0.0048)
    shell = b.finish("phone_shell", bevel=0.0018, bevel_seg=2)

    d = G.Builder()          # glass, keys, camera, hinges (crisp)
    d.prism(P.black, _rr(0.0696, 0.1476, 0.0083, 4), 0.0043, 0.0049, M=up)              # front glass
    d.prism(P.grey, _rr(0.0696, 0.1476, 0.0083, 4), -0.0049, -0.0043, M=up)             # back glass
    d.prism(P.grey, _rr(0.0110, 0.0012, 0.0005, 2, 0, 0.0712), 0.0049, 0.0052, M=up)    # earpiece
    d.cyl(P.grey, (-0.0110, -0.0050, 0.0712), 0.0011, 0.0004, rot=(90, 0, 0), seg=10, M=ph)
    # camera bump on the back (top left seen from behind = +X here)
    d.prism(P.grey, _rr(0.0250, 0.0300, 0.0068, 3, 0.0170, 0.0520), -0.0062, -0.0046, M=up)
    for z in (0.0605, 0.0435):
        d.cyl(P.lightgrey, (0.0170, 0.0066, z), 0.0058, 0.0012, rot=(90, 0, 0), seg=18, M=ph)
        d.cyl(P.black, (0.0170, 0.0071, z), 0.0040, 0.0010, rot=(90, 0, 0), seg=16, M=ph)
    d.cyl(P.lightgrey, (0.0075, 0.0064, 0.0520), 0.0018, 0.0006, rot=(90, 0, 0), seg=10, M=ph)
    # keys: volume pair on the left, power on the right; USB-C port in the bottom edge
    for z0, z1 in ((0.026, 0.038), (0.010, 0.022)):
        d.prism(P.lightgrey, _rr(0.0034, z1 - z0, 0.0015, 2, 0, (z0 + z1) / 2), -0.0368, -0.0355, M=ph @ SIDE)
    d.prism(P.lightgrey, _rr(0.0034, 0.0180, 0.0015, 2, 0, 0.0280), 0.0355, 0.0368, M=ph @ SIDE)
    d.boxb(P.black, -0.0045, 0.0045, -0.0014, 0.0014, -0.0755, -0.0749, M=ph)
    # strut hinges: at the foot and under the cradle
    d.cyl(P.grey, (0, 0.040, 0.0080), 0.0034, 0.026, rot=(0, 90, 0), seg=12)
    d.cyl(P.grey, (top.x, top.y, top.z), 0.0032, 0.026, rot=(0, 90, 0), seg=12)
    detail = d.finish("phone_detail")
    body = G.join([shell, detail], "phone")
    PR.baked(body, SPEC)
    scr = G.screen_quad("phone_screen", 0.064, 0.136, mat.screen("phone"), at=(0, -0.0051, 0.0))
    scr.data.transform(ph)
    PR.live(scr, SPEC, screen="phone")
    G.parent(scr, body)
    return [body, scr]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
