"""Basketball on the floor (engine: src/room/props/basketball, nudge and settle).
Contract: origin at the ball centre. The main object is a pivot empty at the centre (mesh
quantisation would move a mesh node's origin); the ball mesh is its child.

An eight-panel ball with recessed seam channels: two great circles (the equator, which runs
through the centres of the two curved seams, and the meridian square to it) and the two curved
seams, each a closed oval round one side pole that reaches almost to the meridian at top and
bottom. The mesh is a grid aligned to all four seams (rings follow the curved seams and the
meridian, columns bend to follow the equator), so every channel gets its own rows: a black
rubber floor and walls, and an orange shoulder that rolls down into it. One small valve, and a
maker's mark printed on the panel that faces the room. The pebble grain itself is below this
mesh's resolution; mottled, grimier-at-the-seams leather colour stands in for it."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

# look pass 3: browner leather than P.ball, mottled and darker on the shoulders of each channel
# (grime collects in the grain there); a printed black logo on one panel. All vertex colour on
# the shared matte finish, as before.
LEATHER = G.paint("#a8502b", "matte")

SPEC = dict(id="basketball", size=(0.242, 0.242, 0.242), tris=4000, lm_density=2.0, atlas="props")
R = 0.12
# look pass 3: turned so the two great circles cross toward the home and close-up cameras, with
# both curved seams in view either side (the classic "(+)" face of a ball); was (12, -18, 25)
ROT = (154.6, -18.2, 83.9)
HALF_W = 0.0028            # channel half-width (u = 1), metres
DEPTH = 0.0014             # channel depth
DL = HALF_W / R            # the same in radians
U = (-1.5, -1.0, -0.6, 0.0, 0.6, 1.0, 1.5)     # rows across one channel, in half-widths
A0, A1 = math.radians(48), math.radians(32)    # curved seam: 48 deg from its pole at the equator, 80 at top
NI, NB, NF = 6, 2, 18      # rings inside a curved seam, rings between it and the meridian, free columns per side


def _smooth(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def _g(u):
    """Channel depth profile (0..1) at |u| half-widths from the centre line."""
    u = abs(u)
    if u <= 0.6:
        return 1.0
    if u < 1.0:
        return 1.0 - 0.55 * _smooth((u - 0.6) / 0.4)
    if u < 1.5:
        return 0.45 * (1.0 - _smooth((u - 1.0) / 0.5))
    return 0.0


def _seam_a(psi):
    return A0 + A1 * math.cos(psi) ** 2


def _seam_dl(psi, alpha):
    """Half-width of the curved seam measured along alpha (wider where the seam runs slantwise)."""
    slope = abs(A1 * math.sin(2 * psi)) / max(math.sin(alpha), 1e-3)
    return DL * math.sqrt(1 + slope * slope)


def _dir(alpha, psi):
    """alpha from +X, psi round X from +Z toward +Y."""
    s = math.sin(alpha)
    return Vector((math.cos(alpha), s * math.sin(psi), s * math.cos(psi)))


def _ring_alpha(r, psi):
    """Ring r (0-based, pole excluded) at azimuth psi."""
    half = NI + len(U) + NB + 3
    if r == half:
        return math.pi / 2
    if r > half:
        return math.pi - _ring_alpha(2 * half - r, psi)
    a_s = _seam_a(psi)
    dl = _seam_dl(psi, a_s)
    if r < NI:
        # the first ring sits just outside the equator channel that runs through the pole, so the
        # pole fan only spans the channel (no funnel where the equator crosses the pole)
        a0 = 1.6 * DL
        return a0 + (a_s + U[0] * dl - a0) * r / NI
    r -= NI
    if r < len(U):
        return a_s + U[r] * dl
    r -= len(U)
    if r < NB:
        a, b = a_s + U[-1] * dl, math.pi / 2 - 1.5 * DL
        return a + (b - a) * (r + 1) / (NB + 1)
    r -= NB
    return math.pi / 2 + (-1.5, -1.0, -0.6)[r] * DL


def _col_psi(c, alpha):
    """Column c at polar angle alpha: two blocks of len(U) columns follow the equator channel
    (z = u * half-width), NF free columns fill each gap between them."""
    s = max(math.sin(alpha), 1e-6)
    k = len(U)

    def eq(u):     # azimuth (0..pi) where z / R = u * DL on this ring
        return math.acos(max(-1.0, min(1.0, u * DL / s)))

    if c < k:                                   # block round psi = 90 deg (+Y side), u = +1.5 first
        return eq(-U[c])
    c -= k
    if c < NF:                                  # free: block 1 end -> block 2 start (through -Z)
        a, b = eq(U[0]), 2 * math.pi - eq(U[0])
        return a + (b - a) * (c + 1) / (NF + 1)
    c -= NF
    if c < k:                                   # block round psi = 270 deg
        return 2 * math.pi - eq(U[c])
    c -= k
    a, b = 2 * math.pi - eq(U[-1]), 2 * math.pi + eq(U[-1])   # free: through +Z
    return a + (b - a) * (c + 1) / (NF + 1)


def _depth(d):
    """Channel depth at unit direction d (max over the four seams)."""
    u_eq = math.asin(min(1.0, abs(d.z))) / DL
    u_mer = math.asin(min(1.0, abs(d.x))) / DL
    a = math.acos(max(-1.0, min(1.0, abs(d.x))))
    psi = math.atan2(d.y, d.z)
    u_loop = abs(a - _seam_a(psi)) / _seam_dl(psi, a)
    return DEPTH * max(_g(u_eq), _g(u_mer), _g(u_loop)), min(u_eq, u_mer, u_loop)


def _mottle(d):
    """Slow value changes over the leather (worn and handled patches), 1 +- about 7 %."""
    return 1.0 + (0.035 * math.sin(7.0 * d.x + 1.3) * math.sin(6.0 * d.y + 0.4)
                  + 0.025 * math.sin(11.0 * d.z - 4.0 * d.x + 2.1)
                  + 0.020 * math.sin(17.0 * d.y + 9.0 * d.z + 0.7))


def _logo(b, M):
    """A printed maker's mark on the panel that faces the room (between the right curved seam
    and the meridian, above the equator): an oval outline round a short word of block capitals
    on an underline, and a line of small print under it. Flat ink 0.3 mm proud of the leather,
    each piece one connected strip (a lone quad has no defined outside)."""
    c = Vector((0.40, 0.86, 0.33)).normalized()
    t1 = (Vector((0, 0, 1)) - c * c.z).normalized()       # along the panel, toward the top
    t2 = c.cross(t1)                                      # (t1, t2, c) right-handed: CCW in (a, b) faces out
    lift = R + 0.0003
    bm = b.bm
    cache = {}

    def v(a, bb):
        k = (round(a, 7), round(bb, 7))
        if k not in cache:
            cache[k] = bm.verts.new(M @ ((c + (t1 * a + t2 * bb) / R).normalized() * lift))
        return cache[k]

    faces = []

    def quad(a0, b0, a1, b1):
        faces.append(bm.faces.new((v(a0, b0), v(a1, b0), v(a1, b1), v(a0, b1))))

    ea, eb, w, n = 0.0215, 0.0102, 0.0014, 20             # the oval
    for i in range(n):
        ts = (2 * math.pi * i / n, 2 * math.pi * (i + 1) / n)
        o = [v(ea * math.cos(t), eb * math.sin(t)) for t in ts]
        q = [v((ea - w) * math.cos(t), (eb - w) * math.sin(t)) for t in ts]
        faces.append(bm.faces.new((o[0], o[1], q[1], q[0])))
    xs, x = [], -0.0128                                   # the word: six capitals on an underline
    for wd in (0.0034, 0.0029, 0.0037, 0.0029, 0.0034, 0.0027):
        xs.append((x, x + wd))
        x += wd + 0.0010
    yb, yt, yu = -0.0030, 0.0028, -0.0043
    cuts = [-0.0140] + [e for pair in xs for e in pair] + [x - 0.0010 + 0.0012]
    for a0, a1 in zip(cuts[:-1], cuts[1:]):
        quad(a0, yu, a1, yb)
    for a0, a1 in xs:
        quad(a0, yb, a1, yt)
    for k in range(4):                                    # small print under the oval
        quad(-0.0105 + 0.00525 * k, -0.0158, -0.0105 + 0.00525 * (k + 1), -0.0145)
    n_out = M.to_3x3() @ c
    for f in faces:
        f.normal_update()
        if f.normal.dot(n_out) < 0:
            f.normal_flip()
    b._tag(faces, P.rubber, False)


def _ball(b, M):
    bm = b.bm
    c0 = M.to_translation()
    half = NI + len(U) + NB + 3
    n_ring = 2 * half + 1
    n_col = 2 * len(U) + 2 * NF
    rings = []
    for r in range(n_ring):
        ring = []
        for c in range(n_col):
            psi = _col_psi(c, math.pi / 2)
            for _ in range(6):
                alpha = _ring_alpha(r, psi)
                psi = _col_psi(c, alpha)
            ring.append(_dir(alpha, psi))
        rings.append(ring)
    # built on the unit sphere in the ball's own frame; displaced and placed at the end
    vr = [[bm.verts.new(d) for d in ring] for ring in rings]
    vp = [bm.verts.new((1, 0, 0)), bm.verts.new((-1, 0, 0))]
    for r in range(n_ring - 1):
        for c in range(n_col):
            c1 = (c + 1) % n_col
            bm.faces.new((vr[r][c], vr[r][c1], vr[r + 1][c1], vr[r + 1][c]))
    for c in range(n_col):
        c1 = (c + 1) % n_col
        bm.faces.new((vp[0], vr[0][c1], vr[0][c]))
        bm.faces.new((vp[1], vr[-1][c], vr[-1][c1]))
    # the equator runs straight through both side poles: slice the two pole fans along the
    # channel's edges so the black band keeps its width across them
    cap = math.cos(1.7 * DL)
    for zc in (DL, -DL):
        geom = [f for f in bm.faces if all(abs(v.co.x) >= cap - 1e-9 for v in f.verts)]
        geom = geom + list({e for f in geom for e in f.edges}) + list({v for f in geom for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-9, plane_co=(0, 0, zc), plane_no=(0, 0, 1))
    faces = list(bm.faces)
    verts = list(bm.verts)
    umin = {}
    for v in verts:
        d = v.co.normalized()
        dep, umin[v] = _depth(d)
        v.co = M @ (d * (R - dep))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    # look pass 3: recalc can pick a sliver from the pole bisect as its outside probe and turn the
    # whole ball inside out for some orientations; the signed volume settles it
    o = Vector(c0)
    vol = sum((f.verts[0].co - o).dot((f.verts[i].co - o).cross(f.verts[i + 1].co - o))
              for f in faces for i in range(1, len(f.verts) - 1))
    if vol < 0:
        bmesh.ops.reverse_faces(bm, faces=faces)
    # a face is rubber when every corner lies inside the black band (|u| <= 1): per corner, so
    # the band edge follows the rows exactly instead of flickering with face centres
    black, orange = [], []
    for f in faces:
        (black if max(umin[v] for v in f.verts) <= 1.0 + 1e-3 else orange).append(f)
    b._tag(black, P.rubber, True)
    b._tag(orange, LEATHER, True)
    col, rgb = b.col, LEATHER.rgb
    for f in orange:
        for lp in f.loops:
            d = lp.vert.co.copy()
            d = (M.inverted() @ d).normalized()
            k = _mottle(d) * (0.86 + 0.14 * _smooth((umin[lp.vert] - 1.0) / 1.6))
            lp[col] = (rgb[0] * k, rgb[1] * k * 0.985, rgb[2] * k * 0.96, 1.0)
    _logo(b, M)
    # valve: a small dark disc on an outer panel, between a curved seam and the meridian
    a = (_seam_a(math.radians(35)) + math.pi / 2) / 2
    d = _dir(a, math.radians(35))
    rot = d.to_track_quat("Z", "Y").to_euler()
    b.cyl(P.rubber, tuple(d * (R - 0.0003)), 0.0026, 0.0012, rot=tuple(math.degrees(x) for x in rot), seg=10, M=M)


def build():
    c = (0, 0, R)
    piv = G.empty("basketball", c, ROT)
    PR.node(piv, SPEC)
    PR.pivot(piv)
    b = G.Builder()
    _ball(b, G.TRS(c, ROT))
    ball = b.finish("basketball_ball")
    PR.baked(ball, SPEC)
    G.parent(ball, piv)
    return [piv, ball]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
