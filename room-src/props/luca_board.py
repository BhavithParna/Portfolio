"""Cork pinboard of Luca's photo prints on the back wall: a walnut frame with a rounded profile
standing proud of mottled cork, thirteen prints (instant minis, squares and wides with their
deep bottom margins, and plain 4x6 prints) pinned slightly crooked, overlapping here and there,
a few lifting off the cork at the bottom, and a ruled index card typed LUCA. Every print has one
push pin. Look pass 4: the pictures are the owner's real photographs of Luca (room-src/ref/luca),
cropped to each print's shape in one shared photo atlas (lib/photos.py: one JPEG, one material,
shared with the desk photo frame). Local: back on y = 0, front toward -Y, bottom edge at z 0,
centred on x."""
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402
from lib import materials as MT  # noqa: E402
from lib import photos as PH  # noqa: E402

SPEC = dict(id="luca_board", size=(0.70, 0.027, 0.50), tris=4000, lm_density=1.6, atlas="props")
BW, BH = 0.70, 0.50
CORK_Y = -0.016               # cork face
FRAME = [(0.0, 0.0), (0.0, -0.0172), (0.0012, -0.0206), (0.0036, -0.0220), (0.0172, -0.0220),
         (0.0198, -0.0206), (0.0214, -0.0182), (0.0220, -0.0160), (0.0220, 0.0)]
INNER = 0.0218                # cork reaches under the frame to here

# card types: (width, height, image (x0, x1, z0, z1) in card units from its bottom-left, border paint)
CARDS = {
    "mini": (0.054, 0.086, (0.004, 0.050, 0.018, 0.080)),
    "square": (0.062, 0.074, (0.004, 0.058, 0.015, 0.069)),
    "wide": (0.108, 0.086, (0.0045, 0.1035, 0.018, 0.080)),
    "print_l": (0.102, 0.068, (0.003, 0.099, 0.003, 0.065)),
    "print_p": (0.068, 0.102, (0.003, 0.065, 0.003, 0.099)),
}
# (type, centre x, centre z, in-plane turn (deg), lift at the bottom (deg), layer, photo (a cell of
# lib/photos.py), pin paint)
PRINTS = [
    ("wide", -0.236, 0.392, -2.5, 0.0, 0, "wide_a", "ember"),
    ("mini", -0.118, 0.384, 4.0, 3.0, 1, "mini_a", "cream"),
    ("print_l", 0.006, 0.398, -1.5, 0.0, 0, "print_l_a", "black"),
    ("square", 0.128, 0.386, 3.0, 0.0, 1, "square_a", "ember"),
    ("mini", 0.252, 0.380, -5.0, 2.5, 0, "mini_b", "white"),
    ("mini", -0.268, 0.252, 3.0, 0.0, 1, "mini_c", "black"),
    ("print_p", -0.170, 0.226, -3.5, 3.5, 2, "print_p_a", "ember"),
    ("square", -0.058, 0.250, -1.0, 0.0, 0, "square_b", "cream"),
    ("card", 0.070, 0.262, 2.0, 0.0, 1, None, "ember"),
    ("wide", 0.208, 0.238, 1.5, 0.0, 0, "wide_b", "black"),
    ("mini", -0.252, 0.098, -4.0, 0.0, 0, "mini_d", "white"),
    ("print_l", -0.112, 0.096, 2.5, 2.0, 1, "print_l_b", "cream"),
    ("square", 0.040, 0.106, -3.0, 0.0, 0, "square_c", "ember"),
    ("print_l", 0.178, 0.094, 1.0, 0.0, 1, "print_l_c", "black"),
]
PINS = {"ember": P.ember, "cream": P.cream, "black": P.black, "white": P.white}
PIN_PROFILE = [(0.0, 0.0), (0.0042, 0.0), (0.0021, 0.0024), (0.0021, 0.0064),
               (0.0044, 0.0080), (0.0043, 0.0096), (0.0, 0.0104)]


class Board:
    def __init__(self):
        self.b = G.Builder()
        self.rnd = random.Random(31)

    # ----------------------------------------------------------------- frame and cork
    def frame(self):
        bm = self.b.bm
        hw = BW / 2
        R = [[bm.verts.new(p) for p in ((-hw + d, y, d), (hw - d, y, d), (hw - d, y, BH - d), (-hw + d, y, BH - d))]
             for d, y in FRAME]
        n = len(R)
        fs = []
        for i in range(n):
            a, c = R[i], R[(i + 1) % n]
            fs += [bm.faces.new((a[k], a[(k + 1) % 4], c[(k + 1) % 4], c[k])) for k in range(4)]
        bmesh.ops.recalc_face_normals(bm, faces=fs)
        self.b._tag(fs, P.walnut, True)
        for i in range(n):
            for k in range(4):
                e = bm.edges.get((R[i][k], R[(i + 1) % n][k]))
                if e:
                    e.smooth = False
        for i in (0, 1, 4, 7, 8):                       # hard turns of the profile
            for k in range(4):
                e = bm.edges.get((R[i][k], R[i][(k + 1) % 4]))
                if e:
                    e.smooth = False

    def cork(self):
        """Cork slab with a smooth mottle in its vertex colour (no texture, no extra material)."""
        bm = self.b.bm
        x0, x1, z0, z1 = -BW / 2 + INNER, BW / 2 - INNER, INNER, BH - INNER
        nx, nz = 23, 16
        xs = [x0 + (x1 - x0) * i / (nx - 1) for i in range(nx)]
        zs = [z0 + (z1 - z0) * j / (nz - 1) for j in range(nz)]
        fr = [[bm.verts.new((x, CORK_Y, z)) for x in xs] for z in zs]
        faces = [bm.faces.new((fr[j][i], fr[j + 1][i], fr[j + 1][i + 1], fr[j][i + 1]))
                 for j in range(nz - 1) for i in range(nx - 1)]
        ring = ([fr[0][i] for i in range(nx)] + [fr[j][nx - 1] for j in range(1, nz)]
                + [fr[nz - 1][i] for i in range(nx - 2, -1, -1)] + [fr[j][0] for j in range(nz - 2, 0, -1)])
        bk = [bm.verts.new((v.co.x, -0.0005, v.co.z)) for v in ring]
        n = len(ring)
        faces.append(bm.faces.new(bk))
        faces += [bm.faces.new((ring[i], ring[(i + 1) % n], bk[(i + 1) % n], bk[i])) for i in range(n)]
        bmesh.ops.recalc_face_normals(bm, faces=faces)
        self.b._tag(faces, P.cork, False)
        ph = [self.rnd.uniform(0, 6.28) for _ in range(8)]

        def mottle(x, z):
            k = (0.06 * math.sin(x * 23 + ph[0]) * math.sin(z * 19 + ph[1])
                 + 0.05 * math.sin(x * 61 + z * 13 + ph[2]) + 0.04 * math.sin(z * 71 - x * 29 + ph[3])
                 + 0.03 * math.sin(x * 140 + ph[4]) * math.sin(z * 120 + ph[5]))
            return 1.0 + k

        rgb = P.cork.rgb
        for f in faces:
            for lp in f.loops:
                k = mottle(lp.vert.co.x, lp.vert.co.z)
                lp[self.b.col] = (rgb[0] * k, rgb[1] * k * 0.995, rgb[2] * k * 0.98, 1.0)

    # ----------------------------------------------------------------- prints
    def slab(self, paint, x0, x1, z0, z1, y0, y1, M):
        self.b.boxb(paint, x0, x1, y0, y1, z0, z1, M=M)

    def shape(self, paint, pts, y0, y1, M):
        """A flat outline (x, z) from y0 to y1 (a silhouette printed on the photo)."""
        bm = self.b.bm
        lo = [bm.verts.new(M @ Vector((x, y0, z))) for x, z in pts]
        hi = [bm.verts.new(M @ Vector((x, y1, z))) for x, z in pts]
        k = len(pts)
        fs = [bm.faces.new(lo), bm.faces.new(hi[::-1])]
        fs += [bm.faces.new((lo[(i + 1) % k], lo[i], hi[i], hi[(i + 1) % k])) for i in range(k)]
        bmesh.ops.recalc_face_normals(bm, faces=fs)
        self.b._tag(fs, paint, False)

    def picture(self, cell, x0, x1, z0, z1, yf, M, seed):
        """Fill the image area (card units) with one of the owner's photographs (lib/photos.py
        cell), a hair in front of the card's face."""
        y = yf - 0.00008
        PH.photo_quad(self.b, cell, ((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)), M)

    def index_card(self, M):
        """A ruled index card typed LUCA (letters as hairline strokes) with a date line."""
        cw, ch = 0.102, 0.064
        self.slab(P.cream, -cw / 2, cw / 2, -ch / 2, ch / 2, -0.0004, 0.0, M)
        yf = -0.0004
        r0 = yf - 0.00008
        self.slab(P.ember, -cw / 2 + 0.003, cw / 2 - 0.003, ch / 2 - 0.0165, ch / 2 - 0.0160, r0, yf, M)
        for k in range(3):                                                     # ruled hairlines
            z = ch / 2 - 0.0255 - k * 0.0095
            self.slab(P.ink, -cw / 2 + 0.003, cw / 2 - 0.003, z, z + 0.00028, r0, yf, M)
        # LUCA in capitals, 9 mm tall, 1.1 mm strokes
        cap, st = 0.0090, 0.0011
        x, zb = -cw / 2 + 0.010, ch / 2 - 0.0140
        r1 = yf - 0.00012

        def stroke(xa, xb, za, zb_):
            self.slab(P.ink, xa, xb, za, zb_, r1, yf, M)

        stroke(x, x + st, zb, zb + cap)                                         # L
        stroke(x, x + 0.0055, zb, zb + st)
        x += 0.0085
        stroke(x, x + st, zb + 0.0015, zb + cap)                                # U
        stroke(x + 0.0055 - st, x + 0.0055, zb + 0.0015, zb + cap)
        stroke(x + 0.0008, x + 0.0055 - 0.0008, zb, zb + st)
        stroke(x, x + 0.0012, zb + 0.0006, zb + 0.0018)
        stroke(x + 0.0043, x + 0.0055, zb + 0.0006, zb + 0.0018)
        x += 0.0085
        stroke(x, x + st, zb + 0.0012, zb + cap - 0.0012)                       # C
        stroke(x + 0.0008, x + 0.0055, zb, zb + st)
        stroke(x + 0.0008, x + 0.0055, zb + cap - st, zb + cap)
        stroke(x + 0.0002, x + 0.0016, zb + 0.0006, zb + 0.0016)
        stroke(x + 0.0002, x + 0.0016, zb + cap - 0.0016, zb + cap - 0.0006)
        x += 0.0085
        bm = self.b.bm                                                          # A: two slanted strokes
        for xa, xb in ((x, x + 0.0030), (x + 0.0060, x + 0.0030)):
            d = Vector((xb - xa, 0.0, cap)).normalized()
            nrm = Vector((-d.z, 0.0, d.x)) * (st / 2)
            p0, p1 = Vector((xa, 0.0, zb)), Vector((xb, 0.0, zb + cap))
            self.shape(P.ink, [(q.x, q.z) for q in (p0 - nrm, p0 + nrm, p1 + nrm, p1 - nrm)], r1, yf, M)
        stroke(x + 0.0014, x + 0.0046, zb + 0.0028, zb + 0.0028 + st * 0.9)
        _ = bm
        # date and a short line under the rules, greeked
        for k, (a, w) in enumerate(((0.0, 0.026), (0.030, 0.012), (0.0, 0.044))):
            z = ch / 2 - 0.0255 + 0.0012 - (1 + k // 2) * 0.0095 + (0 if k < 2 else 0.0095)
            if k == 2:
                z = ch / 2 - 0.0255 + 0.0012 - 2 * 0.0095
            self.slab(P.ink, -cw / 2 + 0.010 + a, -cw / 2 + 0.010 + a + w, z + 0.0004, z + 0.0018, r0 - 0.00004, yf, M)
        return ch

    def prints(self):
        for idx, (kind, cx, cz, turn, lift, layer, scene, pin) in enumerate(PRINTS):
            y_back = CORK_Y - 0.0002 - layer * 0.0011
            if kind == "card":
                ch = 0.064
                top_v = ch / 2
            else:
                cw, ch, img = CARDS[kind]
                top_v = ch / 2
            # card frame: centre at (cx, y_back, cz), turned in plane, tipped out about its top edge
            M = (Matrix.Translation((cx, y_back, cz)) @ Matrix.Rotation(math.radians(turn), 4, "Y")
                 @ Matrix.Translation((0, 0, top_v)) @ Matrix.Rotation(math.radians(lift), 4, "X")
                 @ Matrix.Translation((0, 0, -top_v)))
            if kind == "card":
                self.index_card(M)
                pin_v, front = top_v - 0.007, -0.0004
            else:
                thick = 0.0009 if kind in ("mini", "square", "wide") else 0.0004
                border = P.white
                self.slab(border, -cw / 2, cw / 2, -ch / 2, ch / 2, -thick, 0.0, M)
                ix0, ix1, iz0, iz1 = img
                self.picture(scene, -cw / 2 + ix0, -cw / 2 + ix1, -ch / 2 + iz0, -ch / 2 + iz1, -thick, M, seed=idx * 7)
                pin_v, front = top_v - (0.0045 if kind.startswith("print") else 0.0035), -thick
            # one push pin near the top edge, through the card into the cork
            Mp = M @ G.TRS((self.rnd.uniform(-0.004, 0.004), front, pin_v), (90, 0, 0))
            self.b.lathe(PINS[pin], PIN_PROFILE, seg=6, M=Mp)

    def build(self):
        self.frame()
        self.cork()
        self.prints()
        return self.b.finish("luca_board")


def build():
    ob = Board().build()
    PR.baked(ob, SPEC)
    ob["rb_no_merge"] = 1          # lib.prop.remove_buried_faces: keep the cork's cut grid (no slit polygons)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
