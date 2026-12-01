"""Wearable rehab controller (gamified hand and arm therapy for cerebral palsy) lying on the
bench (provisional, no hardware photo yet).

Look pass 6 (review look5: "reads as a rigid splint, and as a pipe offcut from zone distance"):
v5 was a smooth 270 degree C-section, 9 mm thick, with a cream liner and cream piping, so in the
lamp's warm light it was one pale tube with a slot. Now it is a soft wrap lying OPEN:
  * a shallow padded cradle (220 degree wrap, 20 cm long, 10.4 cm wide inside at the elbow end
    tapering to 8 cm at the wrist, 14 mm of padding), opening up and rolled 12 degrees toward the
    prop's front, so every camera above the bench looks into the liner;
  * the padding is quilted on both faces: six pillows round the section and four along it, the
    liner's pillows proud of 4 mm deep stitched channels, the channels a darker thread colour
    (the relief is in the vertex colour as well as the shape, so it survives the light map);
  * a colour break at every edge: deep teal fabric outside, warm grey liner inside, and a dark
    slate binding rolled right round both lips and both ends (a full 7 mm radius, no hard rim);
  * two slate straps sewn to the front lip and lying out open across the bench toward the room,
    each with a pale hook patch near its end (one end curled up), and their two D-rings on short
    tabs on the back lip: undone, the way a brace is left on a desk. The straps and the taper are
    what break the tube silhouette at zone distance;
  * a small rounded sensor pod on the outside under the front lip (warm light grey shell on a
    darker base, one teal LED dot), and a soft ember grip ball on a short stalk out of the wrist
    end, resting on the desk where the hand would hold it.
Built with the forearm axis along X (elbow at -X, wrist and ball at +X), the opening up and
rolled toward -Y, the underside on z 0; then the whole prop is turned TURN degrees about Z, so
the prop's front (local -Y, where the home camera and the close-up look from) sees the liner and
the elbow end three-quarter on."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402

SPEC = dict(id="rehab_controller", size=(0.279, 0.265, 0.092), tris=7000, lm_density=2.6, atlas="props")

# calm medical palette; nothing large near white (it sits at the lamp pool's soft edge)
SHELL = G.paint("#3d6763", "fabric")      # outer fabric, deep grey-teal
SHELL_D = G.paint("#2f504d", "fabric")    # its quilting channels
LINER = G.paint("#8d8372", "fabric")      # warm grey liner inside, quilted into pillows
LINER_D = G.paint("#4f483f", "fabric")    # the stitched channels: a darker thread, clearly drawn
BIND = G.paint("#2b3b42", "fabric")       # slate binding rolled over every edge (the colour break)
STRAP = G.paint("#2f3b44", "fabric")      # straps, slate
HOOK = G.paint("#9a9c98", "fabric")       # hook patches, pale grey
RING = G.paint("#9d9c98", "metal")        # D-rings
POD = G.paint("#cfc9bc", "satin")         # sensor pod shell (~0.6 albedo)
POD_BASE = G.paint("#7b7872", "satin")
LED = G.paint("#3fa596", "satin")         # one small teal status dot
STALK = G.paint("#8f8b84", "satin")
BALL = G.paint("#bd5a31", "matte")        # soft foam grip ball, ember

X0, X1 = -0.135, 0.065                   # cuff ends (elbow, wrist)
T = 0.014                                # padding thickness
H = T / 2
RY0, RZ0 = 0.052 + H, 0.034 + H          # mid-surface radii at the elbow end (10.4 cm wide inside)
RY1, RZ1 = 0.040 + H, 0.027 + H          # ... at the wrist end
OPEN_C, OPEN_W = 90.0, 140.0             # opening centre (deg; 180 = -Y, 90 = up) and width
B0 = OPEN_C + OPEN_W / 2                 # front lip (160)
B1 = OPEN_C - OPEN_W / 2 + 360.0         # back lip (380 = 20)
ROLL = math.radians(12.0)                # the cradle lies rolled toward -Y: the opening faces the front
TIP = (85.0, 65.0, 40.0, 15.0)           # lip rounding stations (deg from the lip's tangent)
BALL_R = 0.0215
STRAP_W, STRAP_T = 0.028, 0.0024
PILLOWS_ARC, PILLOWS_X = 6, 4            # quilting: pillows round the section and along the cuff
CH = 0.0130                              # half width of a stitched channel, as a share of the arc
TURN = 34.0                              # the cuff lies turned in its own frame: local -Y (the prop's
                                         # front, where the cameras come from) sees the liner and the
                                         # elbow end three-quarter on


def _stations(n, d, mids):
    """Quilting stations over 0..1 for n pillows: [(position, pillow height, is channel)]. Each
    pillow rises from its channels (height 0) through `mids` to its crown (height 1)."""
    out = [(0.0, 0.55, False)]
    for p in range(n):
        a, b = p / n, (p + 1) / n
        out.append((a + d, 0.62, False))
        for f, hgt in mids:
            out.append((a + (b - a) * f, hgt, False))
        out.append((b - d, 0.62, False))
        if p < n - 1:
            out.append((b, 0.0, True))
    out.append((1.0, 0.55, False))
    return out


ARC = _stations(PILLOWS_ARC, CH, ((0.33, 1.0), (0.67, 1.0)))


def radii(x):
    t = min(1.0, max(0.0, (x - X0) / (X1 - X0)))
    return RY0 + (RY1 - RY0) * t, RZ0 + (RZ1 - RZ0) * t


def zc(x):
    """Section centre height: the rolled cradle's outside touches the desk at its lowest line."""
    ry, rz = radii(x)
    return math.hypot(ry * math.sin(ROLL), rz * math.cos(ROLL)) + H


def _roll(v):
    c, s_ = math.cos(ROLL), math.sin(ROLL)
    return Vector((v.x, v.y * c - v.z * s_, v.y * s_ + v.z * c))


def _frame(x, beta):
    """Mid-surface point, outward normal and tangent (toward increasing beta) in the (y, z)
    section at x (rolled by ROLL about the section's centre); returned as 3D vectors."""
    ry, rz = radii(x)
    b = math.radians(beta)
    p = _roll(Vector((0.0, ry * math.cos(b), rz * math.sin(b)))) + Vector((x, 0.0, zc(x)))
    n = _roll(Vector((0.0, math.cos(b) / ry, math.sin(b) / rz)).normalized())
    t = _roll(Vector((0.0, -ry * math.sin(b), rz * math.cos(b))).normalized())
    return p, n, t


def pt(x, beta, r):
    """Point r from the mid-surface along the outward normal (r = +H: outside face)."""
    p, n, _ = _frame(x, beta)
    return p + n * r


def lip(x, end, phi, r):
    """Point on the rolled lip at `end` (0: front lip B0, 1: back lip B1): phi 0 = on the
    outside face, 90 = the lip's extremity, 180 = inside face; r from the lip's centre line."""
    beta = B0 if end == 0 else B1
    p, n, t = _frame(x, beta)
    if end == 0:
        t = -t                                  # beyond the front lip beta decreases
    a = math.radians(phi)
    return p + (n * math.cos(a) + t * math.sin(a)) * r


def _section(x, h, hx=1.0, chan_x=False):
    """Closed section at x with half thickness h: list of (outer, inner) pairs from the front
    lip's rounded tip round to the back lip's. hx: the lengthwise pillow height here (0 in a
    transverse channel); the liner's pillows stand 0.42 h .. 1.15 h off the mid-surface, the
    outside's 0.84 h .. 1.03 h."""
    pairs = []
    for phi in TIP:                                             # front lip, extremity first
        pairs.append((lip(x, 0, 90 - phi, h), lip(x, 0, 90 + phi, h)))
    for f, ha, _ in ARC:
        beta = B0 + (B1 - B0) * f
        k = 0.0 if chan_x else ha * hx                          # pillow height here, 0 in any channel
        pairs.append((pt(x, beta, h * (0.84 + 0.19 * k)), pt(x, beta, -h * (0.42 + 0.73 * k))))
    for phi in reversed(TIP):                                   # back lip, extremity last
        pairs.append((lip(x, 1, 90 - phi, h), lip(x, 1, 90 + phi, h)))
    return pairs


def _cuff(b):
    """The padded cradle as one closed solid: sections along x, ends rolled over (the thickness
    closes in a quarter circle), outside teal, inside warm grey, lips and ends bound in slate."""
    # (x, half thickness, bound, lengthwise pillow height, transverse channel)
    xs = [(X0 + H * (1 - math.cos(math.radians(a))), H * math.sin(math.radians(a)), True, 0.55, False) for a in (14, 38, 64, 90)]
    xs.append((X0 + H + 0.004, H, True, 0.55, False))               # binding band, 4 mm in from the roll
    xa, xb = X0 + H + 0.006, X1 - H - 0.006
    for f, hgt, chan in _stations(PILLOWS_X, 0.016, ((0.5, 1.0),))[1:-1]:
        xs.append((xa + (xb - xa) * f, H, False, hgt, chan))
    xs.append((X1 - H - 0.004, H, True, 0.55, False))
    xs += [(X1 - H * (1 - math.cos(math.radians(a))), H * math.sin(math.radians(a)), True, 0.55, False) for a in (90, 64, 38, 14)]
    bm = b.bm
    rings = []
    for x, h, _, hx, chan in xs:
        prs = _section(x, h, hx, chan)
        loop = [o for o, _ in prs] + [i for _, i in reversed(prs)]
        rings.append([bm.verts.new(v) for v in loop])
    N = len(_section(X0, H))
    L = 2 * N
    ntip = len(TIP)
    faces = {"shell": [], "shell_d": [], "liner": [], "liner_d": [], "bind": []}
    chan_j = {ntip + i for i, st in enumerate(ARC) if st[2]}     # pair index of each arc channel

    def kind(k, bound, seam):
        if bound:
            return "bind"
        if k < N - 1:                                           # outer edge pair k -> k + 1
            j = k
            side = "shell"
        elif k == N - 1 or k == L - 1:                          # across a lip extremity
            return "bind"
        else:                                                   # inner edge
            j = L - 2 - k
            side = "liner"
        if j < ntip or j >= N - ntip - 1:                       # on a rolled lip
            return "bind"
        if seam or j in chan_j or j + 1 in chan_j:
            return side + "_d"
        return side

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        bound = xs[i][2] and xs[i + 1][2]
        seam = xs[i][4] or xs[i + 1][4]
        for k in range(L):
            f = bm.faces.new((r0[k], r0[(k + 1) % L], r1[(k + 1) % L], r1[k]))
            faces[kind(k, bound, seam)].append(f)
    for r in (rings[0], rings[-1]):                             # end caps: quad strips across the wall
        for k in range(N - 1):
            faces["bind"].append(bm.faces.new((r[k], r[k + 1], r[L - 2 - k], r[L - 1 - k])))
    allf = [f for v in faces.values() for f in v]
    bmesh.ops.recalc_face_normals(bm, faces=allf)
    vol = sum(f.verts[0].co.dot(f.verts[i].co.cross(f.verts[i + 1].co)) for f in allf for i in range(1, len(f.verts) - 1))
    if vol < 0:                                                 # a deep quilted shell can come out inside out
        bmesh.ops.reverse_faces(bm, faces=allf)
    b._tag(faces["shell"], SHELL, True)
    b._tag(faces["shell_d"], SHELL_D, True)
    b._tag(faces["liner"], LINER, True)
    b._tag(faces["liner_d"], LINER_D, True)
    b._tag(faces["bind"], BIND, True)


def _band(b, paint, stations, x, w, r0, r1):
    """A strap band of width w at x over `stations` (callables (x, r) -> point), between radii
    r0 and r1 from the cuff's mid-surface: a closed solid, smooth along the sweep."""
    bm = b.bm
    rows = [[bm.verts.new(s(x + dx, r)) for dx, r in ((-w / 2, r0), (w / 2, r0), (w / 2, r1), (-w / 2, r1))]
            for s in stations]
    faces = []
    for k in range(len(rows) - 1):
        a, c = rows[k], rows[k + 1]
        for i in range(4):
            faces.append(bm.faces.new((a[i], a[(i + 1) % 4], c[(i + 1) % 4], c[i])))
    caps = [bm.faces.new(rows[0][::-1]), bm.faces.new(rows[-1])]
    bmesh.ops.recalc_face_normals(bm, faces=faces + caps)
    b._tag(faces, paint, True)
    b._tag(caps, paint, False)
    for k in range(len(rows) - 1):
        for i in range(4):
            e = bm.edges.get((rows[k][i], rows[k + 1][i]))
            if e:
                e.smooth = False
    return rows


def _on(beta):
    return lambda x, r: pt(x, beta, r)


def _on_lip(end, phi):
    return lambda x, r: lip(x, end, phi, r)


def _d_ring(b, centre, bar_dir, out_dir, w=0.027, depth=0.012, r=0.0013):
    """A metal D-ring: straight bar along bar_dir (length w) at `centre`, the curve bulging
    `depth` along out_dir."""
    bar_dir, out_dir = Vector(bar_dir).normalized(), Vector(out_dir).normalized()
    c = Vector(centre)
    arc = []
    for k in range(9):
        a = math.pi * k / 8
        arc.append(c + bar_dir * (math.cos(a) * w / 2) + out_dir * (math.sin(a) * depth))
    b.tube(RING, [tuple(p) for p in arc], r, seg=6, n=2)
    b.tube(RING, [tuple(arc[0]), tuple(arc[-1])], r, seg=6, smooth_pts=False)


def _straps(b):
    """Both straps undone. Each is sewn to the outside under the front lip, comes down to the
    bench and lies out across it toward the front, a pale hook patch near its end; its D-ring
    waits on a short tab on the back lip."""
    X = Vector((1, 0, 0))
    r0, r1 = H * 1.03 + 0.0004, H * 1.03 + 0.0004 + STRAP_T
    for x, reach, drift, curl in ((X1 - 0.045, 0.085, 0.016, True), (X0 + 0.042, 0.068, -0.012, False)):
        # sewn length on the outside, from just under the lip's binding down the front
        betas = (B0 + 7, B0 + 14, B0 + 22, B0 + 30)
        _band(b, STRAP, [_on(be) for be in betas], x, STRAP_W, r0, r1)
        e = pt(x, betas[-1], r0)
        y1 = e.y - e.z * 0.75                                   # where it reaches the bench
        path = [(x, e.y + 0.0006, e.z + 0.0012), (x + drift * 0.05, e.y - e.z * 0.45, e.z * 0.42),
                (x + drift * 0.15, y1, 0.0016), (x + drift * 0.45, y1 - reach * 0.35, 0.0012),
                (x + drift * 0.80, y1 - reach * 0.75, 0.0012)]
        if curl:                                                # this end lifts and curls back
            path += [(x + drift, y1 - reach, 0.0045), (x + drift * 1.05, y1 - reach - 0.008, 0.0125)]
        else:
            path += [(x + drift, y1 - reach, 0.0014)]
        b.ribbon(STRAP, [tuple(q) for q in G.catmull(path, 3)], STRAP_W, normal=(0, 0, 1), thickness=STRAP_T)
        hx, hy = x + drift * 0.62, y1 - reach * 0.55
        b.boxb(HOOK, hx - STRAP_W * 0.36, hx + STRAP_W * 0.36, hy - 0.016, hy + 0.012, 0.0012 + STRAP_T,
               0.0012 + STRAP_T + 0.0008)
        # the D-ring on a tab over the back lip, standing a little proud of it
        _band(b, STRAP, [_on_lip(1, phi) for phi in (10, 40, 70, 95)], x, STRAP_W * 0.7, H + 0.0002, H + 0.0020)
        q = lip(x, 1, 95, H + 0.0040)
        _, n1, t1 = _frame(x, B1)
        _d_ring(b, q, X, (t1 * 0.8 + n1 * 0.6).normalized(), w=STRAP_W + 0.004, depth=0.011)


def _pod():
    """Sensor pod on the cuff's outside, under the front lip between the straps: a rounded pebble
    (light shell on a darker base) with one teal LED dot. Built in its own frame, then set on."""
    px, pb = -0.036, B0 + 24.0
    p, n, _ = _frame(px, pb)
    o = p + n * (H * 0.98)
    xa = Vector((1, 0, 0))
    xa = (xa - n * xa.dot(n)).normalized()
    ya = n.cross(xa)
    Mf = Matrix((
        (xa.x, ya.x, n.x, o.x),
        (xa.y, ya.y, n.y, o.y),
        (xa.z, ya.z, n.z, o.z),
        (0, 0, 0, 1)))

    def rr(w, d, r, k=4):
        pts_ = []
        for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180),
                           (w / 2 - r, -d / 2 + r, 270)):
            for i in range(k + 1):
                a = math.radians(a0 + 90 * i / k)
                pts_.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        return pts_

    base = G.Builder()
    base.prism(POD_BASE, rr(0.046, 0.034, 0.012), -0.003, 0.0045, M=Mf)
    base_ob = base.finish("rehab_controller_podbase", bevel=0.0018, bevel_seg=2)
    top = G.Builder()
    top.prism(POD, rr(0.043, 0.031, 0.0115), 0.0040, 0.0145, M=Mf)
    top_ob = top.finish("rehab_controller_pod", bevel=0.0042, bevel_seg=3)
    led = G.Builder()
    led.cyl(LED, (0.0135, 0.0, 0.0), 0.0014, 0.0012, seg=10, M=Mf @ G.TRS((0, 0, 0.01455)))
    led_ob = led.finish("rehab_controller_led")
    return [base_ob, top_ob, led_ob]


def _grip(b):
    """Grip ball on a short stalk out of the wrist end, from a pad on the liner inside."""
    xa = X1 - 0.030
    low = min((pt(xa, be, -H * 1.1) for be in range(200, 341, 5)), key=lambda v: v.z)   # liner's lowest line
    b.ell(STALK, (xa + 0.004, low.y, low.z), (0.016, 0.011, 0.0042), seg=16, rings=8)        # mount pad
    ball_c = Vector((X1 + 0.040, low.y - 0.004, BALL_R))
    s0 = Vector((xa + 0.004, low.y, low.z + 0.002))
    s3 = ball_c - Vector((BALL_R * 0.8, 0.0, 0.0))
    path = [s0, Vector((X1 - 0.010, low.y, low.z + 0.0045)), Vector((X1 + 0.008, low.y - 0.002, ball_c.z - 0.004)), s3]
    b.tube(STALK, [tuple(v) for v in path], 0.0050, seg=10, n=4)
    b.cyl(STALK, tuple(ball_c - Vector((BALL_R * 0.92, 0, 0))), 0.0078, 0.006, rot=(0, 90, 0), seg=14)   # collar
    b.ell(BALL, tuple(ball_c), (BALL_R, BALL_R, BALL_R), seg=22, rings=13)


def build():
    b = G.Builder()
    _cuff(b)
    soft = b.finish("rehab_controller_cuff")
    s = G.Builder()
    _straps(s)
    _grip(s)
    straps = s.finish("rehab_controller_straps")
    ob = G.join([soft, straps] + _pod(), "rehab_controller")
    ob.data.transform(Matrix.Rotation(math.radians(TURN), 4, "Z"))
    ob.data.update()
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
