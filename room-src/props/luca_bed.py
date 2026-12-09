"""Luca's bed on the floor, his lead and collar on a hook on the back wall above it, a rope chew
toy on the floor. Look pass 11 (owner): Luca himself asleep in it, curled on the cushion: a
CC BY 4.0 scan of a curly doodle asleep, head on his paws ("Rocco Sleeping" by jtressle; look
pass 12, cut from its bedding by tools/prep_look12.py --as luca_dog; credit in plan/LICENSES.md
and the room footer), re-tinted to his apricot-brown coat, the throw over his rump. The bed is a soft round bolster bed: a plump bolster,
lower at the front where he steps in and a little uneven all round, a domed cushion with the
dent where he sleeps, and a striped throw rumpled over the back of it. The lead hangs as a
long loop over the hook with its snap clip, the collar hangs in front of it with a buckle,
D-ring and tag. The toy is a twisted two-tone rope with knots and frayed ends.
Local: bed centre at the origin, front toward -Y; the hook sits at local (-0.33, HY, 1.10),
i.e. on the back wall once placed (yaw 180)."""
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import layout as LY  # noqa: E402
from lib import common as C, geo as G, imported as IM, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

# look pass 6: the bed stands out of the corner (layout.PROPS), the hook stays on the back wall:
# its local y is the bed centre's distance from that wall (the bed is placed at yaw 180)
HX, HY, HZ = -0.33, float(LY.PROPS["luca_bed"]["at"][1]), 1.10       # hook base on the wall (local)
SPEC = dict(id="luca_bed", size=(0.89, round(HY + 0.44, 2), 1.13), tris=17000, lm_density=1.2, atlas="props")
DOG_GLB = C.ROOT / ".work" / "assets-prepped" / "luca_dog" / "luca_dog.glb"
# where he lies: centre of the curl's bounding box on the cushion (local), turned DOG_YAW degrees,
# sunk DOG_SINK into the cushion's foam
DOG_AT, DOG_YAW, DOG_SINK = (0.0, -0.02), 0.0, 0.004
SEG = 64                             # round the bed
CUSH = 0.088                         # cushion top at its rim
FRONT = -math.pi / 2                 # local -Y: where he gets in
# bolster cross-section, a = across (-1 inner foot, +1 outer side), f = share of the crest height
BEAN = [(-1.00, 0.00), (-0.97, 0.30), (-0.84, 0.64), (-0.58, 0.90), (-0.22, 1.00), (0.18, 0.985), (0.52, 0.93),
        (0.80, 0.80), (0.97, 0.62), (1.03, 0.42), (1.02, 0.22), (0.97, 0.07)]


def _crest(t):
    """Bolster centre radius, half-width and crest height at angle t."""
    entry = max(0.0, math.cos(t - FRONT)) ** 6
    rc = 0.292 + 0.004 * math.sin(3 * t + 0.7) + 0.003 * math.sin(5 * t + 2.1)
    w = 0.058 + 0.003 * math.sin(2 * t + 0.4) - 0.006 * entry
    hc = 0.164 - 0.046 * entry + 0.005 * math.sin(4 * t + 1.3) + 0.003 * math.sin(7 * t)
    return rc, w, hc


def _bean(t):
    """(r, z) points of the bolster's surface at angle t, from the inner foot (on the cushion)
    over the crest and down the outer side toward the floor."""
    rc, w, hc = _crest(t)
    out = []
    for a, f in BEAN:
        z = CUSH + (hc - CUSH) * f if a < 0.18 else 0.012 + (hc - 0.012) * f
        out.append((rc + w * a, z))
    return out


def _dent(x, y):
    return 0.016 * math.exp(-(((x - 0.09) / 0.13) ** 2 + ((y + 0.10) / 0.09) ** 2))


def _cushion_z(r, x, y, t):
    rc, w, _ = _crest(t)
    rim = rc - w + 0.012
    return CUSH + 0.014 * max(0.0, 1.0 - (r / rim) ** 2) - _dent(x, y)


def surface(x, y):
    """Height of the bed's top surface at (x, y) (what the throw lies on)."""
    r = math.hypot(x, y)
    t = math.atan2(y, x)
    rc, w, _ = _crest(t)
    if r <= rc - w + 0.01:
        return _cushion_z(r, x, y, t)
    prof = _bean(t)
    if r >= prof[9][0]:
        return 0.0
    best = 0.0
    for (r0, z0), (r1, z1) in zip(prof[:-2], prof[1:-2]):
        if min(r0, r1) <= r <= max(r0, r1) and abs(r1 - r0) > 1e-9:
            best = max(best, z0 + (z1 - z0) * (r - r0) / (r1 - r0))
    return max(best, _cushion_z(min(r, rc - w), x, y, t))


def drape(x, y, reach=0.017):
    """What a cloth resting at (x, y) lies on: the highest point of the bed within `reach`
    (cloth bridges hollows and wraps shoulders instead of following every dip)."""
    best = surface(x, y)
    for k in range(10):
        a = 2 * math.pi * k / 10
        best = max(best, surface(x + reach * math.cos(a), y + reach * math.sin(a)) - 0.002)
    return best


class Bed:
    def __init__(self):
        self.b = G.Builder()
        self.bm = self.b.bm

    def _faces(self, faces, paint, smooth=True):
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self.b._tag(faces, paint, smooth)
        return faces

    # ------------------------------------------------------------------ the bed
    def shell(self):
        """Bolster and base: one closed surface of revolution with a per-angle profile."""
        bm = self.bm
        rings = []
        for i in range(SEG):
            t = 2 * math.pi * i / SEG
            rc, w, hc = _crest(t)
            prof = [(rc - w, CUSH - 0.012)] + _bean(t) + [(rc + 0.90 * w, 0.0)]
            rings.append([bm.verts.new((r * math.cos(t), r * math.sin(t), z)) for r, z in prof])
        top_c = bm.verts.new((0, 0, CUSH - 0.012))
        bot_c = bm.verts.new((0, 0, 0.0))
        n = len(rings[0])
        faces = []
        for i in range(SEG):
            a, b_ = rings[i], rings[(i + 1) % SEG]
            for k in range(n - 1):
                faces.append(bm.faces.new((a[k], b_[k], b_[k + 1], a[k + 1])))
            faces.append(bm.faces.new((top_c, b_[0], a[0])))
            faces.append(bm.faces.new((bot_c, a[-1], b_[-1])))
        self._faces(faces, P.dogbed)
        for i in range(SEG):                    # the floor seam and the cushion seam stay crisp
            for k in (0, n - 2):
                e = bm.edges.get((rings[i][k], rings[(i + 1) % SEG][k]))
                if e:
                    e.smooth = False
        # piping along the outer shoulder of the bolster
        pts = []
        for i in range(SEG + 1):
            t = 2 * math.pi * i / SEG
            r, z = _bean(t)[7]
            pts.append((r * math.cos(t) * 1.006, r * math.sin(t) * 1.006, z))
        self.b.tube(P.dogbed_in, pts, 0.0042, seg=5, smooth_pts=False, cap=False)

    def cushion(self):
        bm = self.bm
        nr = 8
        rings = []
        for i in range(48):
            t = 2 * math.pi * i / 48
            rc, w, _ = _crest(t)
            rim = rc - w + 0.012
            ring = []
            for k in range(1, nr + 1):
                r = rim * (k / nr) ** 0.85
                x, y = r * math.cos(t), r * math.sin(t)
                ring.append(bm.verts.new((x, y, _cushion_z(r, x, y, t))))
            ring.append(bm.verts.new((rim * math.cos(t), rim * math.sin(t), CUSH - 0.012)))
            rings.append(ring)
        c = bm.verts.new((0, 0, CUSH + 0.014 - _dent(0, 0)))
        faces = []
        for i in range(48):
            a, b_ = rings[i], rings[(i + 1) % 48]
            faces.append(bm.faces.new((c, a[0], b_[0])))
            for k in range(nr):
                faces.append(bm.faces.new((a[k], a[k + 1], b_[k + 1], b_[k])))
        faces.append(bm.faces.new([r[-1] for r in rings][::-1]))
        self._faces(faces, P.dogbed_in)

    def dog(self):
        """Luca, asleep: the prepared scan (lib.imported: one mesh, base-colour map in uv0), laid
        on the cushion. Returns the object; its triangles also go into the throw's ray casts so the
        throw can lie over his back."""
        (ob,) = IM.import_model("luca_bed_dog", DOG_GLB, at=(0.0, 0.0, 0.0), yaw=0.0, atlas="props",
                                lm_density=SPEC["lm_density"], collide=False)
        me = ob.data
        bm = bmesh.new()                      # glTF splits vertices along UV seams: weld them back
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        me.transform(Matrix.Rotation(math.radians(DOG_YAW), 4, "Z"))
        vs = [v.co for v in me.vertices]
        cx = (min(v.x for v in vs) + max(v.x for v in vs)) / 2
        cy = (min(v.y for v in vs) + max(v.y for v in vs)) / 2
        x, y = DOG_AT
        me.transform(Matrix.Translation(Vector((x - cx, y - cy, _cushion_z(math.hypot(x, y), x, y, math.atan2(y, x))
                                                  - DOG_SINK))))
        me.update()
        ob.location = (0, 0, 0)
        for p in me.polygons:
            p.use_smooth = True
        self.dog_tris = [[me.vertices[i].co.copy() for i in p.vertices] for p in me.polygons]
        return ob

    def throw(self):
        """A striped throw rumpled over the back of the bed. Look pass 3: one draped sheet on a
        1.5 cm grid with soft, wide folds (smoothed), lying on the bed as built (ray-cast), and a
        skirt from its edge down onto the bed. Before, a two-layer throw on a 2.4 cm grid had
        tight creases, which the build's buried-face pass took for pockets and punched out
        (black holes), and its edges bridged the hollow by the bolster (a dark tent)."""
        bm = self.bm
        L, D = 0.44, 0.30
        cx, cy, rot = -0.16, 0.13, math.radians(30)      # look pass 12: over his rump and back, head and paws out
        stripes = (L / 2 - 0.075, L / 2 - 0.058, L / 2 - 0.046, L / 2 - 0.038)
        us = sorted(set([round(-L / 2 + L * i / 30, 6) for i in range(31)] + [-L / 2 + 0.008, L / 2 - 0.008]
                        + list(stripes)))
        vs = sorted(set([round(-D / 2 + D * j / 20, 6) for j in range(21)] + [-D / 2 + 0.008, D / 2 - 0.008]))
        ca, sa = math.cos(rot), math.sin(rot)

        def world(u, v):
            return cx + u * ca - v * sa, cy + u * sa + v * ca

        def soft(x, k=0.003):
            return 0.5 * (x + math.sqrt(x * x + k * k))

        def rumple(u, v):
            ridge = 0.014 * math.exp(-((v + 0.03 - 0.18 * u) / 0.046) ** 2) * (0.65 + 0.35 * math.cos(u * 8))
            ridge2 = 0.008 * math.exp(-((u + 0.12 + 0.3 * v) / 0.046) ** 2) * soft(0.5 - v / D, 0.1)
            return soft(0.006 * math.sin(u * 15 + 0.8) * (0.5 + 0.5 * math.sin(v * 10 + 0.3))
                        + 0.003 * math.sin(v * 20 + u * 5)) + ridge + ridge2

        def fade(u, v):
            de = min(L / 2 - abs(u), D / 2 - abs(v))
            t = min(1.0, max(0.0, (de - 0.003) / 0.045))
            return t * t * (3 - 2 * t)

        # lie on the bed as built (faceted bolster and cushion): ray-cast the mesh so far, each
        # grid point lifted to the highest point within 1.6 cm so the sheet clears the bolster's
        # convex shoulder between grid points
        from mathutils.bvhtree import BVHTree
        verts = [v.co.copy() for v in bm.verts]
        bm.verts.index_update()
        polys = [[v.index for v in f.verts] for f in bm.faces]
        for tri in getattr(self, "dog_tris", []):           # look pass 11: over Luca's back too
            polys.append(list(range(len(verts), len(verts) + len(tri))))
            verts += tri
        tree = BVHTree.FromPolygons(verts, polys)

        def hit(x, y):
            loc, *_ = tree.ray_cast(Vector((x, y, 0.6)), Vector((0, 0, -1)), 1.0)
            return loc.z if loc is not None else 0.0

        def lie(x, y, reach=0.016):
            best = hit(x, y)
            for k in range(8):
                a_ = 2 * math.pi * k / 8
                best = max(best, hit(x + reach * math.cos(a_), y + reach * math.sin(a_)))
            return best

        nu, nv = len(us), len(vs)
        S0 = [[hit(*world(u, v)) for u in us] for v in vs]
        SL = [[lie(*world(u, v)) for u in us] for v in vs]
        H = [[SL[j][i] + 0.0045 + (rumple(u, v) + 0.001) * fade(u, v) for i, u in enumerate(us)] for j, v in enumerate(vs)]
        for _ in range(3):                                       # soften the folds: [1 2 1] both ways
            H = [[(H[j][max(i - 1, 0)] + 2 * H[j][i] + H[j][min(i + 1, nu - 1)]) / 4 for i in range(nu)] for j in range(nv)]
            H = [[(H[max(j - 1, 0)][i] + 2 * H[j][i] + H[min(j + 1, nv - 1)][i]) / 4 for i in range(nu)] for j in range(nv)]
        top = [[bm.verts.new((*world(u, v), max(H[j][i], SL[j][i] + 0.0035))) for i, u in enumerate(us)]
               for j, v in enumerate(vs)]

        def band(um):
            return (stripes[0] < um < stripes[1]) or (stripes[2] < um < stripes[3])

        faces, stripe = [], []
        for j in range(nv - 1):
            for i in range(nu - 1):
                f = bm.faces.new((top[j][i], top[j][i + 1], top[j + 1][i + 1], top[j + 1][i]))
                (stripe if band((us[i] + us[i + 1]) / 2) else faces).append(f)
        ring = ([(0, i) for i in range(nu)] + [(j, nu - 1) for j in range(1, nv)]
                + [(nv - 1, i) for i in range(nu - 2, -1, -1)] + [(j, 0) for j in range(nv - 2, 0, -1)])
        ring_t = [top[j][i] for j, i in ring]
        ring_b = [bm.verts.new((*world(us[i], vs[j]), S0[j][i] + 0.0006)) for j, i in ring]
        m = len(ring)
        for k in range(m):
            f = bm.faces.new((ring_t[k], ring_b[k], ring_b[(k + 1) % m], ring_t[(k + 1) % m]))
            (j0, i0), (j1, i1) = ring[k], ring[(k + 1) % m]
            (stripe if j0 == j1 and band((us[i0] + us[i1]) / 2) else faces).append(f)
        self.b._tag(faces, P.linen, True)
        self.b._tag(stripe, P.hoodie, True)
        for k in range(m):                                       # the hem stays crisp
            e = bm.edges.get((ring_t[k], ring_t[(k + 1) % m]))
            if e:
                e.smooth = False

    # ------------------------------------------------------------------ on the wall
    def hook(self):
        y = HY
        self.b.cyl(P.steel, (HX, y - 0.003, HZ), 0.019, 0.006, rot=(90, 0, 0), seg=18)              # rose
        for dx in (-0.011, 0.011):
            self.b.cyl(P.steel, (HX + dx, y - 0.0068, HZ - 0.004), 0.0028, 0.0016, rot=(90, 0, 0), seg=8)   # screws
        arm = [(HX, y - 0.004, HZ), (HX, y - 0.030, HZ), (HX, y - 0.052, HZ + 0.004), (HX, y - 0.062, HZ + 0.020),
               (HX, y - 0.062, HZ + 0.030)]
        self.b.tube(P.steel, arm, 0.0055, seg=10, n=4)
        self.b.ell(P.steel, (HX, y - 0.062, HZ + 0.032), (0.0072, 0.0072, 0.0072), seg=12, rings=7)

    def lead(self):
        """The lead hangs as a long loop over the hook arm, face to the room, with its snap
        clip near the bottom of one side and the stitched handle at the top."""
        y = HY - 0.026
        pts = [(HX - 0.017, y, HZ - 0.012), (HX - 0.013, y, HZ + 0.006), (HX, y, HZ + 0.0135),
               (HX + 0.013, y, HZ + 0.006), (HX + 0.018, y, HZ - 0.014), (HX + 0.024, y + 0.001, HZ - 0.12),
               (HX + 0.034, y + 0.003, HZ - 0.30), (HX + 0.036, y + 0.004, HZ - 0.44), (HX + 0.020, y + 0.004, HZ - 0.505),
               (HX - 0.002, y + 0.004, HZ - 0.522), (HX - 0.024, y + 0.004, HZ - 0.50), (HX - 0.036, y + 0.004, HZ - 0.43),
               (HX - 0.032, y + 0.002, HZ - 0.26), (HX - 0.022, y + 0.001, HZ - 0.10), (HX - 0.017, y, HZ - 0.012)]
        P_ = G.catmull(pts, 5)
        self.b.ribbon(P.lead, [tuple(p) for p in P_], 0.016, normal=(0, -1, 0), thickness=0.0028)
        cx, cz = HX - 0.033, HZ - 0.36
        self.b.cyl(P.steel, (cx, y - 0.002, cz), 0.0062, 0.030, rot=(0, -4, 0), seg=10)                 # barrel
        self.b.arc(P.steel, (cx, cz - 0.022, -(y - 0.002)), 0.006, 0.0095, 180, 360, 0.0035, seg=8,
                   M=Matrix.Rotation(math.radians(90), 4, "X"))                                        # hook
        self.b.arc(P.steel, (cx, cz + 0.022, -(y - 0.002)), 0.0045, 0.0075, 0, 360, 0.0030, seg=10,
                   M=Matrix.Rotation(math.radians(90), 4, "X"))                                        # swivel eye

    def collar(self):
        """Collar on the hook, in front of the lead: a flat band ring, buckle, D-ring, tag."""
        y = HY - 0.046
        R0 = 0.055
        c = Vector((HX + 0.004, y, HZ + 0.0085 - R0))
        M = Matrix.Translation(c) @ Matrix.Rotation(math.radians(28), 4, "Z") @ Matrix.Rotation(math.radians(90), 4, "X")
        self.b.lathe(P.lead, [(R0, -0.0095), (R0 + 0.0042, -0.0095), (R0 + 0.0042, 0.0095), (R0, 0.0095)], seg=28,
                     closed=True, M=M)
        # buckle at the bottom of the ring: a frame round the band's section (band runs along x here)
        bot = M @ Vector((0, -R0 - 0.002, 0))
        Mb = Matrix.Translation(bot) @ Matrix.Rotation(math.radians(28), 4, "Z")
        for (py, pz, sy, sz) in ((0.0, 0.0056, 0.028, 0.0028), (0.0, -0.0056, 0.028, 0.0028),
                                 (-0.0126, 0.0, 0.0028, 0.0140), (0.0126, 0.0, 0.0028, 0.0140)):
            self.b.box(P.brass, (0.0, py, pz), (0.0030, sy, sz), M=Mb)
        d_at = M @ Vector((0.034, -R0 + 0.004, 0))
        Md = Matrix.Translation(d_at) @ Matrix.Rotation(math.radians(28), 4, "Z") @ Matrix.Rotation(math.radians(90), 4, "X")
        self.b.arc(P.brass, (0, -0.006, 0), 0.008, 0.0105, 180, 360, 0.003, seg=8, M=Md)            # D-ring
        tag_at = d_at + Vector((0.0, -0.004, -0.032))
        self.b.cyl(P.brass, tuple(tag_at), 0.014, 0.0018, rot=(90, 0, 28), seg=16)                   # name tag
        self.b.cyl(P.brass, tuple(tag_at + Vector((0, 0, 0.0155))), 0.0035, 0.0014, rot=(90, 0, 28), seg=8)

    # ------------------------------------------------------------------ the toy
    def toy(self):
        tx, ty = 0.40, -0.40
        rnd = random.Random(5)
        path = [(tx - 0.075, ty - 0.004, 0.013), (tx - 0.03, ty + 0.018, 0.013), (tx + 0.02, ty + 0.022, 0.013),
                (tx + 0.075, ty + 0.006, 0.013)]
        seg = 8
        fs = self.b.tube(P.ember, path, 0.0125, seg=seg, n=6)
        fs = list(fs)
        # twisted two-tone rope: a spiral of cream strands
        body = [f for f in fs if len(f.verts) == 4]
        for idx, f in enumerate(body):
            i, k = divmod(idx, seg)
            if ((k + i) // 2) % 2:
                self.b._tag([f], P.cream, True)
        for sx, (kx, ky) in ((-1, path[0][:2]), (1, path[-1][:2])):
            self.b.ell(P.ember, (kx + sx * 0.010, ky, 0.019), (0.023, 0.021, 0.019), seg=14, rings=8)
            for k in range(7):
                a = math.radians(-50 + k * 16) + (0 if sx > 0 else math.pi)
                L = rnd.uniform(0.026, 0.040)
                p0 = (kx + sx * 0.026, ky + 0.004 * (k - 3), 0.016 - 0.0012 * abs(k - 3))
                p1 = (p0[0] + math.cos(a) * L * 0.6, p0[1] + math.sin(a) * L * 0.6, 0.008)
                p2 = (p0[0] + math.cos(a) * L, p0[1] + math.sin(a) * L + rnd.uniform(-0.004, 0.004), 0.0035)
                self.b.tube(P.cream if k % 2 else P.ember, [p0, p1, p2], 0.0028, seg=5, n=3)

    def build(self):
        self.shell()
        self.cushion()
        dog = self.dog()
        self.throw()
        self.hook()
        self.lead()
        self.collar()
        self.toy()
        bed = self.b.finish("luca_bed_body")
        return G.join([bed, dog], "luca_bed")


def build():
    ob = Bed().build()
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
