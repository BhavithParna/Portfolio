"""Cream ceramic mug with coffee (its three old ring stains are set dressing, props/dressing.py).

A thrown-looking body: a recessed base inside a foot ring, a slight belly, a thin amber
pinstripe, a rounded lip with real wall thickness; coffee with a meniscus where it meets the
wall; an ear-shaped strap handle (oval section, thinner in the middle, flaring into the body at
both joins)."""
import math
import sys
from pathlib import Path

import bmesh

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

SPEC = dict(id="mug", size=(0.118, 0.085, 0.095), tris=3000, lm_density=3.0, atlas="props")
SEG = 40
COFFEE_Z = 0.0800


def _sweep(b, p, ctrl, radii, seg=10, n=4):
    """Closed tube along a Catmull-Rom curve through ctrl (3D) with an elliptic section whose
    half-axes (in-plane, across) are interpolated from radii[i] at ctrl[i]."""
    pts = G.catmull(ctrl, n)
    rad = []
    for i in range(len(ctrl) - 1):
        for k in range(n):
            t = k / n
            rad.append(tuple(radii[i][j] * (1 - t) + radii[i + 1][j] * t for j in range(2)))
    rad.append(radii[-1])
    T = []
    for i in range(len(pts)):
        a, c = pts[max(i - 1, 0)], pts[min(i + 1, len(pts) - 1)]
        T.append((c - a).normalized())
    across = Vector((0, 1, 0))
    bm = b.bm
    rings = []
    for i, q in enumerate(pts):
        N = across.cross(T[i]).normalized()          # in the plane of the loop
        ring = [bm.verts.new(q + N * (math.cos(2 * math.pi * k / seg) * rad[i][0])
                             + across * (math.sin(2 * math.pi * k / seg) * rad[i][1])) for k in range(seg)]
        rings.append(ring)
    faces = []
    for i in range(len(rings) - 1):
        a, c = rings[i], rings[i + 1]
        for k in range(seg):
            faces.append(bm.faces.new((a[k], a[(k + 1) % seg], c[(k + 1) % seg], c[k])))
    faces.append(bm.faces.new(rings[0][::-1]))
    faces.append(bm.faces.new(rings[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    fs = b._tag(set(faces), p, True)
    b._sharp_ngons(fs)
    return fs


def build():
    b = G.Builder()
    # body: one lathe from the base centre, round the foot ring, up the belly, over the lip, down
    # the inside to the cavity floor under the coffee
    prof = [(0, 0.0016), (0.0300, 0.0016), (0.0335, 0.0004), (0.0362, 0.0), (0.0382, 0.0010),
            (0.0396, 0.0040), (0.0406, 0.0110), (0.0416, 0.0280), (0.0423, 0.0500),
            (0.04255, 0.0640), (0.04262, 0.0675),                      # pinstripe band (segment 9)
            (0.0427, 0.0850), (0.0426, 0.0912), (0.0421, 0.0937), (0.0412, 0.0950), (0.0401, 0.0948),
            (0.0393, 0.0935), (0.0389, 0.0905), (0.0387, 0.0850), (0.0386, COFFEE_Z - 0.0010),
            (0, COFFEE_Z - 0.0010)]
    faces = b.lathe(P.ceramic, prof, seg=SEG, sharp_deg=70)
    b._tag(faces[9 * SEG:10 * SEG], P.shade, True)
    # coffee with a meniscus climbing the wall
    b.lathe(P.coffee, [(0, COFFEE_Z - 0.0016), (0.0389, COFFEE_Z - 0.0016), (0.0389, COFFEE_Z + 0.0014),
                       (0.0381, COFFEE_Z + 0.0006), (0.0360, COFFEE_Z + 0.0001), (0, COFFEE_Z)],
            seg=SEG, closed=True, sharp_deg=70)
    # handle in the XZ plane, +X side
    ctrl = [(0.0401, 0, 0.0808), (0.0490, 0, 0.0822), (0.0605, 0, 0.0800), (0.0695, 0, 0.0725),
            (0.0728, 0, 0.0595), (0.0714, 0, 0.0465), (0.0655, 0, 0.0360), (0.0560, 0, 0.0292),
            (0.0458, 0, 0.0262), (0.0375, 0, 0.0256)]
    radii = [(0.0072, 0.0090), (0.0052, 0.0074), (0.0045, 0.0068), (0.0042, 0.0064), (0.0041, 0.0062),
             (0.0041, 0.0062), (0.0042, 0.0062), (0.0045, 0.0065), (0.0052, 0.0072), (0.0066, 0.0084)]
    _sweep(b, P.ceramic, [Vector(c) for c in ctrl], radii, seg=10, n=4)
    ob = b.finish("mug")
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
