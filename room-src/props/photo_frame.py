"""Small black photo frame standing on its strut, leaning back a little. A mitred moulding swept
from a real profile (rounded outer edge, flat face, a stepped inner lip down to the mount), a
cream mount with a bevel-cut window showing its white core, bottom-weighted margins, the print
behind it (look pass 4: the owner's own portrait, room-src/ref/about-photo.jpg, from the photo
atlas it shares with Luca's board, lib/photos.py), and at the back a board with four turn
buttons, a hanging tab and a tapered strut on a cloth hinge.
Local: base centre at the origin, front toward -Y."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402
from lib import photos as PH  # noqa: E402

SPEC = dict(id="photo_frame", size=(0.13, 0.075, 0.18), tris=1500, lm_density=3.0, atlas="props")
FW, FH, FD = 0.13, 0.18, 0.016          # frame outside, depth (front y -FD/2, back y +FD/2)
LEAN = 11.0                              # degrees back from vertical
SIGHT = 0.0130                           # moulding width seen from the front
REBATE = 0.0085
MOUNT_Y = (-0.0031, -0.0016)             # mount front and back face
WIN = dict(side=0.016, top=0.021, bottom=0.029)     # mount margins inside the sight edge
BEVEL = 0.0015

# moulding cross-section (inset from the outer edge, y), front toward -y, closed loop
PROFILE = [(0.0, 0.0080), (0.0, -0.0052), (0.0004, -0.0068), (0.0016, -0.0077), (0.0032, -0.0080),
           (0.0098, -0.0080), (0.0112, -0.0077), (0.0121, -0.0070), (0.0126, -0.0061), (SIGHT, -0.0052),
           (SIGHT, -0.0031), (REBATE, -0.0031), (REBATE, 0.0080)]


class Frame:
    def __init__(self):
        self.b = G.Builder()

    def rings(self, paints, rects, M, sharp_deg=35.0):
        """Sweep round rectangles: rects[i] = (x0, x1, z0, z1, y), a closed loop of rings; the
        band between ring i and i+1 is painted paints[i]. Mitres and hard profile turns are
        sharp, the rest shades smooth."""
        bm = self.b.bm
        R = []
        for x0, x1, z0, z1, y in rects:
            R.append([bm.verts.new(M @ Vector(p)) for p in ((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1))])
        n = len(R)
        faces = []
        for i in range(n):
            a, b_ = R[i], R[(i + 1) % n]
            band = [bm.faces.new((a[k], a[(k + 1) % 4], b_[(k + 1) % 4], b_[k])) for k in range(4)]
            faces += band
            self.b._tag(band, paints[i], True)
        bmesh.ops.recalc_face_normals(bm, faces=faces)
        for i in range(n):                     # mitre edges (ring to ring at the corners)
            for k in range(4):
                e = bm.edges.get((R[i][k], R[(i + 1) % n][k]))
                if e:
                    e.smooth = False
        for i in range(n):                     # hard turns in the profile
            p0, p1, p2 = (Vector((rects[j][0], rects[j][4])) for j in ((i - 1) % n, i, (i + 1) % n))
            d1, d2 = p1 - p0, p2 - p1
            if d1.length > 1e-9 and d2.length > 1e-9 and math.degrees(d1.angle(d2)) > sharp_deg:
                for k in range(4):
                    e = bm.edges.get((R[i][k], R[i][(k + 1) % 4]))
                    if e:
                        e.smooth = False

    def flat(self, paint, pts_xz, y0, y1, M):
        """A flat shape outlined in (x, z), from y0 to y1."""
        bm = self.b.bm
        a = [bm.verts.new(M @ Vector((x, y0, z))) for x, z in pts_xz]
        b_ = [bm.verts.new(M @ Vector((x, y1, z))) for x, z in pts_xz]
        n = len(pts_xz)
        fs = [bm.faces.new(a), bm.faces.new(b_[::-1])]
        fs += [bm.faces.new((a[(i + 1) % n], a[i], b_[i], b_[(i + 1) % n])) for i in range(n)]
        bmesh.ops.recalc_face_normals(bm, faces=fs)
        self.b._tag(fs, paint, False)

    def box(self, paint, x0, x1, y0, y1, z0, z1, M):
        self.b.boxb(paint, x0, x1, y0, y1, z0, z1, M=M)

    # ----------------------------------------------------------------- parts
    def moulding(self, M):
        hw = FW / 2
        rects = [(-hw + d, hw - d, d, FH - d, y) for d, y in PROFILE]
        self.rings([P.black] * len(rects), rects, M)

    def mount(self, M):
        hw = FW / 2
        so = SIGHT - 0.0006                                  # tucked just under the lip
        x0, x1 = -hw + SIGHT + WIN["side"], hw - SIGHT - WIN["side"]
        z0, z1 = SIGHT + WIN["bottom"], FH - SIGHT - WIN["top"]
        yf, yb = MOUNT_Y
        rects = [(-hw + so, hw - so, so, FH - so, yf),
                 (x0 - BEVEL, x1 + BEVEL, z0 - BEVEL, z1 + BEVEL, yf),
                 (x0, x1, z0, z1, yb),
                 (-hw + so, hw - so, so, FH - so, yb)]
        self.rings([P.paper, P.cream, P.paper, P.paper], rects, M, sharp_deg=20)
        return x0, x1, z0, z1

    def photo(self, win, M):
        """The print behind the mount, 3 mm past the window on every side: the owner's portrait
        (lib/photos.py cell 'frame', the same atlas and material as Luca's board)."""
        x0, x1, z0, z1 = win
        x0, x1, z0, z1 = x0 - 0.003, x1 + 0.003, z0 - 0.003, z1 + 0.003
        f = MOUNT_Y[1] + 0.0002                              # picture face, just behind the mount
        PH.photo_quad(self.b, "frame", ((x0, f, z0), (x1, f, z0), (x1, f, z1), (x0, f, z1)), M)

    def back(self, M):
        hw = FW / 2
        yb = FD / 2 - 0.0006
        self.box(P.kraft, -hw + REBATE - 0.0004, hw - REBATE + 0.0004, MOUNT_Y[1] + 0.0006, yb,
                 REBATE - 0.0004, FH - REBATE + 0.0004, M)                     # backing board
        for (x, z, rot) in ((0.0, REBATE + 0.0005, 0), (0.0, FH - REBATE - 0.0005, 0),
                            (-hw + REBATE + 0.0005, FH / 2, 90), (hw - REBATE - 0.0005, FH / 2, 90)):
            Mt = M @ G.TRS((x, yb + 0.0005, z), (0, rot, 0))
            self.box(P.lightgrey, -0.006, 0.006, -0.0005, 0.0005, -0.0028, 0.0028, Mt)       # turn buttons
        self.box(P.lightgrey, -0.008, 0.008, yb, yb + 0.0008, FH - 0.032, FH - 0.026, M)                    # hanging tab

    def strut(self, M):
        """Tapered strut hinged on the back board, foot on the desk."""
        hz = 0.112                                              # hinge height on the board
        hinge = M @ Vector((0.0, FD / 2, hz))
        phi = math.radians(18.0)                                # from vertical, toward +y
        L = hinge.z / math.cos(phi)
        d = Vector((0.0, math.sin(phi), -math.cos(phi)))        # down the strut
        n = Vector((0.0, math.cos(phi), math.sin(phi)))         # strut's back face normal
        w0, w1, t = 0.034, 0.024, 0.0026
        Ms = Matrix((( 1, 0, 0, hinge.x), (0, n.y, -d.y, hinge.y), (0, n.z, -d.z, hinge.z), (0, 0, 0, 1)))
        # strut-local: x across, y through the board (+ = away from the frame), z up the strut (0 at hinge)
        outline = [(-w0 / 2, 0.0), (w0 / 2, 0.0), (w1 / 2, -L + 0.004), (w1 / 2 - 0.003, -L), (-w1 / 2 + 0.003, -L),
                   (-w1 / 2, -L + 0.004)]
        bm = self.b.bm
        a = [bm.verts.new(Ms @ Vector((x, 0.0, z))) for x, z in outline]
        b_ = [bm.verts.new(Ms @ Vector((x, t, z))) for x, z in outline]
        k = len(outline)
        fs = [bm.faces.new(a), bm.faces.new(b_[::-1])]
        fs += [bm.faces.new((a[(i + 1) % k], a[i], b_[i], b_[(i + 1) % k])) for i in range(k)]
        bmesh.ops.recalc_face_normals(bm, faces=fs)
        self.b._tag(fs, P.masonite, False)
        # cloth hinge: a strip lying across the joint between strut top and the board
        self.box(P.fabric, -w0 / 2 + 0.002, w0 / 2 - 0.002, FD / 2 - 0.0006, FD / 2 + 0.0004, hz - 0.004, hz + 0.012, M)

    def build(self):
        pivot = Vector((0.0, FD / 2, 0.0))                       # tips back about the bottom-back edge
        M = (Matrix.Translation(Vector((0.0, -0.012, 0.0)) + pivot) @ Matrix.Rotation(math.radians(-LEAN), 4, "X")
             @ Matrix.Translation(-pivot))
        self.moulding(M)
        win = self.mount(M)
        self.photo(win, M)
        self.back(M)
        self.strut(M)
        return self.b.finish("photo_frame")


def build():
    ob = Frame().build()
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
