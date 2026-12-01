"""Small wall-mounted screen showing a dashboard (engine: src/room/props/wall-screen).
Spec: 0.46 x 0.03 x 0.27 on the back wall. Local: back on y = 0, front toward -Y.

A slim rounded panel with a raised bezel lip round the recessed screen, vent slots in its top
edge and a status light on the bottom right of the bezel; a tapered rear housing hung on a
low-profile tilt mount (two hook arms and a cross bar on a wall plate held by four screws)."""
import math
import sys
from pathlib import Path

import bmesh

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="wall_screen", size=(0.46, 0.045, 0.27), tris=1500, lm_density=1.4, atlas="props")
SCR_W, SCR_H, SCR_Y, SCR_Z = 0.44, 0.25, -0.0458, 0.135      # screen quad (contract: unchanged)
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


def _ring(b, p, outer, inner, z0, z1, M):
    """A flat ring between two loops with the same point count, extruded z0..z1, mapped by M."""
    bm = b.bm
    n = len(outer)
    vs = {}
    for key, loop in (("o", outer), ("i", inner)):
        for zk, z in (("0", z0), ("1", z1)):
            vs[key + zk] = [bm.verts.new(M @ Vector((x, y, z))) for x, y in loop]
    o0, o1, i0, i1 = vs["o0"], vs["o1"], vs["i0"], vs["i1"]
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append(bm.faces.new((o1[i], o1[j], i1[j], i1[i])))
        faces.append(bm.faces.new((o0[j], o0[i], i0[i], i0[j])))
        faces.append(bm.faces.new((o0[i], o0[j], o1[j], o1[i])))
        faces.append(bm.faces.new((i0[j], i0[i], i1[i], i1[j])))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return b._tag(set(faces), p, False)


def _taper(b, p, c, front, back_scale, depth):
    """Box tapering toward +Y: front (w, h) at y = c.y - depth/2, scaled by back_scale at the back."""
    b.cyl(p, (0, 0, 0), SQ, 1.0, r2=SQ * back_scale, rot=(0, 0, 45), seg=4, smooth=False,
          M=G.TRS(c, (-90, 0, 0), (front[0], front[1], depth)))


def build():
    zc = 0.135
    b = G.Builder()          # bevelled shell and mount
    b.prism(P.black, _rr(0.460, 0.270, 0.0065, 3, 0, zc), 0.0330, 0.0444, M=UPRIGHT)        # panel
    _taper(b, P.black, (0, -0.0255, zc), (0.37, 0.205), 0.74, 0.0160)                        # rear housing
    b.prism(P.steel, _rr(0.150, 0.110, 0.008, 2, 0, zc), 0.0, 0.0040, M=UPRIGHT)             # wall plate
    for sx in (-1, 1):                                                                        # hook arms
        b.boxb(P.steel, sx * 0.050 - 0.009, sx * 0.050 + 0.009, -0.0185, -0.0035, zc - 0.068, zc + 0.062)
        b.boxb(P.steel, sx * 0.050 - 0.009, sx * 0.050 + 0.009, -0.0060, -0.0035, zc + 0.054, zc + 0.070)
    b.boxb(P.steel, -0.062, 0.062, -0.0175, -0.0045, zc - 0.060, zc - 0.046)                # cross bar
    shell = b.finish("wall_screen_shell", bevel=0.0013, bevel_seg=2)

    d = G.Builder()          # crisp details
    outer = _rr(0.4565, 0.2665, 0.0048, 3, 0, zc)
    inner = _rr(SCR_W + 0.0012, SCR_H + 0.0012, 0.0015, 3, 0, SCR_Z)
    _ring(d, P.black, outer, inner, 0.0442, 0.0464, UPRIGHT)                                  # bezel lip
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):                                       # wall screws
        d.cyl(P.chrome, (sx * 0.062, -0.0046, zc + sz * 0.042), 0.0042, 0.0012, rot=(90, 0, 0), seg=12)
        d.boxb(P.steel, sx * 0.062 - 0.0030, sx * 0.062 + 0.0030, -0.0054, -0.0050,
               zc + sz * 0.042 - 0.0005, zc + sz * 0.042 + 0.0005)
    for i in range(10):                                                                      # top vents
        x = -0.135 + i * 0.030
        d.boxb(P.steel, x - 0.009, x + 0.009, -0.0420, -0.0360, 0.2696, 0.2702)
    # status light on the bottom right of the bezel
    d.cyl(P.chrome, (0.2050, -0.0466, 0.0056), 0.0016, 0.0006, rot=(90, 0, 0), seg=8)
    detail = d.finish("wall_screen_detail")
    body = G.join([shell, detail], "wall_screen")
    PR.baked(body, SPEC)
    scr = G.screen_quad("wall_screen_display", SCR_W, SCR_H, mat.screen("wall_screen"), at=(0, SCR_Y, SCR_Z))
    PR.live(scr, SPEC, screen="wall_screen")
    G.parent(scr, body)
    return [body, scr]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
