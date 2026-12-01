"""Small flat TV on two stub feet (engine: src/room/props/tv). Spec: 0.50 x 0.06 x 0.31.

A thin rounded panel with a raised bezel lip round the recessed screen; a chin bar with a
speaker slot, a logo and an IR window with a standby light; a tapered rear housing with a port
panel; two splayed feet (look pass 3: slim gunmetal bridges, toes forward and out, instead of
flat blades that read as sticks from the front)."""
import math
import sys
from pathlib import Path

import bmesh

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="tv", size=(0.50, 0.12, 0.31), tris=1500, lm_density=1.2, atlas="props")
SCR_W, SCR_H, SCR_Y, SCR_Z = 0.474, 0.255, -0.0158, 0.183      # screen quad (contract: unchanged)
UPRIGHT = G.TRS((0, 0, 0), (90, 0, 0))     # polygon (x, z) extruded along -Y: prism z = -y
SIDE = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # polygon (y, z) extruded along x
SQ = math.sqrt(0.5)
FOOT = G.paint("#4a4a50", "satin")         # gunmetal, on the satin finish the shell already uses
FOOT_X, FOOT_Y, FOOT_L, FOOT_T, FOOT_A = 0.180, 0.004, 0.128, 0.0070, 28.0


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


def _foot(b, sx):
    """One foot: a slim arched bridge (toes on the stand, a flat tab under the panel), turned in
    plan so its front toe points forward and out."""
    L = FOOT_L
    a = math.radians(FOOT_A)
    ax = Vector((sx * math.sin(a), -math.cos(a), 0))       # toward the front toe
    nx = Vector((math.cos(a), sx * math.sin(a), 0))       # across the foot
    c = Vector((sx * FOOT_X, FOOT_Y, 0))
    flat = L / 2 - 0.012

    def zb(s):
        s = abs(s)
        return 0.0 if s >= flat else 0.0155 * math.cos(0.5 * math.pi * s / flat) ** 2

    def zt(s):
        return min(0.036, zb(s) + 0.0055 + 0.022 * (1 - abs(s) / (L / 2)) ** 2.2)

    ss = [-L / 2, -0.056, -0.044, -0.030, -0.016, -0.008, 0.0, 0.008, 0.016, 0.030, 0.044, 0.056, L / 2]
    bm = b.bm
    ring = []
    for s_ in ss:
        p = c + ax * s_
        ring.append([bm.verts.new(p + nx * w + Vector((0, 0, z)))
                     for w, z in ((-FOOT_T / 2, zb(s_)), (FOOT_T / 2, zb(s_)), (FOOT_T / 2, zt(s_)), (-FOOT_T / 2, zt(s_)))])
    faces = []
    for r0, r1 in zip(ring[:-1], ring[1:]):
        for k in range(4):
            k1 = (k + 1) % 4
            faces.append(bm.faces.new((r0[k], r0[k1], r1[k1], r1[k])))
    faces.append(bm.faces.new(ring[0][::-1]))
    faces.append(bm.faces.new(ring[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    vol = sum(f.verts[0].co.dot(f.verts[i].co.cross(f.verts[i + 1].co))
              for f in faces for i in range(1, len(f.verts) - 1))
    if vol < 0:
        bmesh.ops.reverse_faces(bm, faces=faces)
    b._tag(faces, FOOT, False)


def build():
    z0, z1 = 0.0325, 0.3175
    zc = (z0 + z1) / 2
    b = G.Builder()          # bevelled shell and feet
    b.prism(P.black, _rr(0.500, z1 - z0, 0.0055, 3, 0, zc), -0.0035, 0.0150, M=UPRIGHT)      # panel
    b.cyl(P.black_matte, (0, 0, 0), SQ, 1.0, r2=SQ * 0.74, rot=(0, 0, 45), seg=4, smooth=False,
          M=G.TRS((0, 0.0135, 0.172), (-90, 0, 0), (0.40, 0.215, 0.034)))                   # rear housing
    for sx in (-1, 1):
        _foot(b, sx)
    shell = b.finish("tv_shell", bevel=0.0016, bevel_seg=2)

    d = G.Builder()          # crisp details
    outer = _rr(0.4970, z1 - z0 - 0.003, 0.0042, 3, 0, zc)
    inner = _rr(SCR_W + 0.0012, SCR_H + 0.0012, 0.0015, 3, 0, SCR_Z)
    _ring(d, P.black, outer, inner, 0.0148, 0.0167, UPRIGHT)                                  # bezel lip
    # chin: speaker slot, logo, IR window with a standby light
    d.prism(P.black_matte, _rr(0.300, 0.0040, 0.0019, 2, 0, 0.0435), 0.0166, 0.0170, M=UPRIGHT)
    d.boxb(P.grey, -0.016, 0.016, -0.0172, -0.0166, 0.0505, 0.0525)
    d.prism(P.grey, _rr(0.016, 0.0055, 0.0025, 2, 0.212, 0.0440), 0.0166, 0.0171, M=UPRIGHT)
    d.cyl(P.ember, (0.2060, -0.0172, 0.0440), 0.0011, 0.0004, rot=(90, 0, 0), seg=8)
    # rear port panel and a power inlet
    d.boxb(P.grey, 0.070, 0.150, 0.0300, 0.0312, 0.090, 0.124)
    for x in (0.082, 0.100, 0.118):
        d.boxb(P.black, x - 0.0065, x + 0.0065, 0.0311, 0.0316, 0.104, 0.110)
    d.boxb(P.black, -0.140, -0.120, 0.0300, 0.0312, 0.096, 0.110)
    detail = d.finish("tv_detail")
    body = G.join([shell, detail], "tv")
    PR.baked(body, SPEC)
    scr = G.screen_quad("tv_screen", SCR_W, SCR_H, mat.screen("tv"), at=(0, SCR_Y, SCR_Z))
    PR.live(scr, SPEC, screen="tv")
    G.parent(scr, body)
    # look pass 7 (contract): the centre of the screen surface; local -Y (glTF +Z) points out of the
    # screen into the room. The engine grows the reaching arm from here
    reach = PR.node(G.empty("tv__reach_origin", at=(0, SCR_Y, SCR_Z)), SPEC)
    G.parent(reach, body)
    return [body, scr, reach]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
