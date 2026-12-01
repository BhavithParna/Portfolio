"""The contact envelope on the desk, lying back up as the envelope everyone draws: a cream DL
envelope, sealed. Its pointed top flap comes down from the fold to just past the middle and is
held by an ember wax seal (a poured, irregular disc with a pressed ring); under it the bottom flap
rises in a broad curve from the lower corners, and the two side flaps show as narrow curved
wedges between them. Each flap is its own layer of paper a few tenths of a millimetre above the
last, with a darker cut edge, so the flaps read as layers; the body is puffed a little by the
letter inside and its edges show the stack of paper. The return address is printed on the flap
under the fold. A slim navy fountain pen with brass trim lies on the right-hand side, pointing
away from the reader (look pass 3: the review found a flat white card dominated by the pen).

Look pass 5 (look4 review: "a zero-thickness card ... the brightest paper on the desk, and the
pen has no contact shadow"): the body is 1.8 mm thick at its edges (was 0.8) with a flatter
puff, the paper is a step darker (it lies face up to the window and the sky fill), and the pen
rests on the paper at two points along its length (tilted to the surface, barrel and cap both
down) so the bake lays a contact shadow under it.

Local: base centre at the origin; the bottom edge (the flap's point) toward -Y, the fold toward +Y.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

SPEC = dict(id="envelope", size=(0.22, 0.11, 0.016), tris=1500, lm_density=3.0, atlas="props")
EW, EH = 0.220, 0.110         # DL envelope
Y0, Y1 = -EH / 2, EH / 2
E0 = 0.0018                   # the envelope's edge: front, back, the letter and the folds
PUFF = 0.0012                 # the letter inside lifts the back this much at the middle
STEP = 0.0003                 # each flap sits this much above the layer under it
SINK = 0.0002                 # how far a layer's underside dips into the one below
RIM = 0.0012                  # darker cut edge along each flap's free edge
T_TIP, B_TOP, S_IN = 0.064, 0.058, 0.050    # top flap depth, bottom flap rise, side flap reach
INK = 0.00012

PAPER = G.paint("#d8cfba", "matte")         # look pass 5: a step under P.cream (~0.63 albedo)
EDGE = G.paint("#9b907b", "matte")          # cut paper edges and the shadowed rim beside them
PEN = G.paint("#232a3c", "satin")           # navy lacquer, on the existing satin finish


def _tone(k):
    """The paper a little darker: lower layers sit in the shade of the ones above."""
    return G.Paint(tuple(c * k for c in PAPER.rgb), "matte")


SHADE = {0: _tone(0.93), 1: _tone(0.95), 2: _tone(0.975), 3: PAPER}    # body, side, bottom, top flap


def top(x, y):
    """Height of the envelope's back (the body, without flaps) at (x, y)."""
    s = min(1.0, abs(2 * x / EW))
    t = min(1.0, abs(2 * y / EH))
    return E0 + PUFF * (1 - s ** 2.2) ** 0.8 * (1 - t * t) ** 0.8


def _y_bottom_flap(x):
    s = min(1.0, abs(2 * x / EW))
    return Y0 + 0.003 + (B_TOP - 0.003) * (1 - s ** 1.5)


def _y_top_flap(x):
    """The top flap's free edge: straight from near the fold corners to a rounded point."""
    s = min(1.0, abs(2 * x / EW))
    rho = 0.07
    g = math.sqrt(s * s + rho * rho) - rho
    g1 = math.sqrt(1 + rho * rho) - rho
    return Y1 - 0.003 - (T_TIP - 0.003) * (1 - g / g1)


def _x_side_flap(y):
    t = min(1.0, abs(2 * y / EH))
    return EW / 2 - max(0.0015, S_IN * (1 - t * t) ** 0.6)


class Env:
    def __init__(self):
        self.b = G.Builder()

    def _closed(self, faces):
        """Orient a closed shell outward (recalc, then the signed volume as the referee)."""
        bm = self.b.bm
        bmesh.ops.recalc_face_normals(bm, faces=faces)
        vol = sum(f.verts[0].co.dot(f.verts[i].co.cross(f.verts[i + 1].co))
                  for f in faces for i in range(1, len(f.verts) - 1))
        if vol < 0:
            bmesh.ops.reverse_faces(bm, faces=faces)

    def sheet(self, rows, level, free, rim_rows=()):
        """A layer of paper over a ruled grid. rows: list of rows of (x, y), all the same length,
        whose outline is the layer's edge. Its top follows top() + off, its underside sinks SINK
        into the layer below. free(x, y) marks a free (cut) edge, which gets a dark wall; rows
        listed in rim_rows (and the free-edge vertices) are darkened as the cut edge's rim."""
        bm = self.b.bm
        nr, nc = len(rows), len(rows[0])
        off = level * STEP
        hi = [[bm.verts.new((x, y, top(x, y) + off)) for x, y in row] for row in rows]
        ring = ([(0, i) for i in range(nc)] + [(j, nc - 1) for j in range(1, nr)]
                + [(nr - 1, i) for i in range(nc - 2, -1, -1)] + [(j, 0) for j in range(nr - 2, 0, -1)])
        lo = {}
        for j, i in ring:
            x, y = rows[j][i]
            lo[(j, i)] = bm.verts.new((x, y, top(x, y) - SINK))
        face_top = [bm.faces.new((hi[j][i], hi[j][i + 1], hi[j + 1][i + 1], hi[j + 1][i]))
                    for j in range(nr - 1) for i in range(nc - 1)]
        n = len(ring)
        walls, cut = [], []
        for k in range(n):
            a, c = ring[k], ring[(k + 1) % n]
            f = bm.faces.new((hi[a[0]][a[1]], hi[c[0]][c[1]], lo[c], lo[a]))
            walls.append(f)
            (xa, ya), (xc, yc) = rows[a[0]][a[1]], rows[c[0]][c[1]]
            if free((xa + xc) / 2, (ya + yc) / 2):
                cut.append(f)
        bottom = bm.faces.new([lo[r] for r in ring][::-1])
        faces = face_top + walls + [bottom]
        self._closed(faces)
        self.b._tag(face_top + [bottom], SHADE[level], False)
        self.b._tag([w for w in walls if w not in cut], SHADE[level], False)
        self.b._tag(cut, EDGE, False)
        dark = {hi[j][i] for j in rim_rows for i in range(nc)}
        dark |= {hi[j][i] for j, i in ring if free(*rows[j][i])}
        for f in face_top:
            for lp in f.loops:
                if lp.vert in dark:
                    lp[self.b.col] = (*EDGE.rgb, 1.0)
        return faces

    # --------------------------------------------------------------- paper
    def body(self):
        """The envelope's back as a gently domed grid; its edges are the paper stack (dark)."""
        bm = self.b.bm
        nx, ny = 12, 7
        xs = [-EW / 2 + EW * i / (nx - 1) for i in range(nx)]
        ys = [Y0 + EH * j / (ny - 1) for j in range(ny)]
        tv = [[bm.verts.new((x, y, top(x, y))) for x in xs] for y in ys]
        faces = [bm.faces.new((tv[j][i], tv[j][i + 1], tv[j + 1][i + 1], tv[j + 1][i]))
                 for j in range(ny - 1) for i in range(nx - 1)]
        ring = ([tv[0][i] for i in range(nx)] + [tv[j][nx - 1] for j in range(1, ny)]
                + [tv[ny - 1][i] for i in range(nx - 2, -1, -1)] + [tv[j][0] for j in range(ny - 2, 0, -1)])
        lo = [bm.verts.new((v.co.x, v.co.y, 0.0)) for v in ring]
        n = len(ring)
        sides = [bm.faces.new((lo[i], lo[(i + 1) % n], ring[(i + 1) % n], ring[i])) for i in range(n)]
        base = bm.faces.new(lo[::-1])
        self._closed(faces + sides + [base])
        self.b._tag(faces + [base], SHADE[0], True)
        self.b._tag(sides, EDGE, False)

    def flaps(self):
        # side flaps: narrow wedges in from the left and right edges, lowest layer
        ny = 11
        for sx in (-1, 1):
            rows = []
            for j in range(ny):
                y = Y0 + EH * j / (ny - 1)
                xi = _x_side_flap(y)
                w = EW / 2 - xi
                ur = max(0.6, 1.0 - RIM / w)               # a rim column just inside the cut edge
                rows.append([(sx * (EW / 2 - w * u), y) for u in (0.0, 0.45, ur, 1.0)])
            if sx < 0:
                rows = [r[::-1] for r in rows]
            self.sheet(rows, 1, lambda x, y: abs(x) < EW / 2 - 1e-5)

        # bottom flap: up from the bottom edge in a broad curve
        cols = [-EW / 2 + EW * i / 10 for i in range(11)]
        rows = []
        for fr in (0.0, 0.55, None, 1.0):
            row = []
            for x in cols:
                yt = _y_bottom_flap(x)
                y = yt - RIM if fr is None else Y0 + (yt - Y0) * fr
                row.append((x, y))
            rows.append(row)
        self.sheet(rows, 2, lambda x, y: y > Y0 + 1e-5 and abs(x) < EW / 2 - 1e-5)

        # top flap: from the fold down to a rounded point, columns gathered at the point
        cols = [EW / 2 * math.copysign(abs(k / 6) ** 1.35, k) for k in range(-6, 7)]
        rows = []
        for fr in (0.0, None, 0.35, 0.7, 1.0):
            row = []
            for x in cols:
                yb = _y_top_flap(x)
                y = yb + RIM if fr is None else yb + (Y1 - yb) * fr
                row.append((x, y))
            rows.append(row)
        self.sheet(rows, 3, lambda x, y: y < Y1 - 1e-5 and abs(x) < EW / 2 - 1e-5)

    def return_address(self):
        """Three short lines printed on the flap under the fold."""
        z = lambda x, y: top(x, y) + 3 * STEP + INK      # noqa: E731
        for k, w in enumerate((0.044, 0.056, 0.032)):
            y = Y1 - 0.0110 - k * 0.0046
            h = 0.0015 if k == 0 else 0.0010
            self.print_(P.ink, -w / 2, w / 2, y, y + h, z)

    def print_(self, paint, x0, x1, y0, y1, zf):
        bm = self.b.bm
        pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        lo = [bm.verts.new((x, y, top(x, y))) for x, y in pts]
        hi = [bm.verts.new((x, y, zf(x, y))) for x, y in pts]
        fs = [bm.faces.new(lo[::-1]), bm.faces.new(hi)]
        fs += [bm.faces.new((lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i])) for i in range(4)]
        self._closed(fs)
        self.b._tag(fs, paint, False)

    def seal(self):
        """Ember wax seal over the flap's point, holding it to the bottom flap: a poured disc
        with a pressed ring and a raised boss."""
        cx, cy = 0.0, _y_top_flap(0.0) + 0.0035
        z0 = top(cx, cy) + 2 * STEP
        prof = [(0.0, 0.0021), (0.0040, 0.0021), (0.0047, 0.0028), (0.0068, 0.0028), (0.0092, 0.0019),
                (0.0110, 0.0006), (0.0114, 0.0), (0.0, 0.0)]
        fs = self.b.lathe(P.ember, prof, seg=18, M=G.TRS((cx, cy, z0)))
        vs = {v for f in fs for v in f.verts}
        for v in vs:                                       # an irregular, poured edge
            dx, dy = v.co.x - cx, v.co.y - cy
            rad = math.hypot(dx, dy)
            if rad > 0.0080:
                a = math.atan2(dy, dx)
                k = 1.0 + 0.07 * math.sin(3 * a + 0.4) + 0.04 * math.sin(5 * a + 2.0)
                v.co.x, v.co.y = cx + dx * k, cy + dy * k

    # --------------------------------------------------------------- the pen
    def surface(self, x, y):
        """Highest paper (or wax) under (x, y)."""
        h = top(x, y)
        if abs(x) > EW / 2 or abs(y) > EH / 2:
            return 0.0
        if y >= _y_top_flap(x):
            return h + 3 * STEP
        if y <= _y_bottom_flap(x):
            return h + 2 * STEP
        if abs(x) >= _x_side_flap(y):
            return h + STEP
        return h

    def pen(self):
        """Closed fountain pen, navy with a brass band and clip, lying on the right-hand side and
        pointing away from the reader, so from the desk it is foreshortened and stays secondary."""
        ang = math.radians(64)
        cx, cy = 0.070, -0.002
        L = 0.128
        rc, rb = 0.0056, 0.0050
        ux, uy = math.cos(ang), math.sin(ang)
        z0 = -L / 2
        # rest it on the paper: the lowest straight axis that clears the surface under the barrel
        # (radius rb), the band and the cap (rc), searched over a small pitch, keeping the
        # pitch with the smallest mean gap: it lies on two contact points, barrel and cap down
        ts = [z0 + L * i / 60 for i in range(61)]
        sup = []
        for t in ts:
            h = max(self.surface(cx + ux * t - uy * w, cy + uy * t + ux * w) for w in (-0.5 * rb, 0.0, 0.5 * rb))
            r = rb if t < z0 + 0.0700 else (rc + 0.0002 if t <= z0 + 0.0738 else rc)    # barrel, band, cap
            sup.append((t, h, r))
        best = None
        for k in range(-40, 41):
            slope = 0.03 * k / 40                              # up to a 3 % rise along the pen
            zm = max(h + r - slope * t for t, h, r in sup)
            gap = sum(zm + slope * t - r - h for t, h, r in sup) / len(sup)
            if best is None or gap < best[0]:
                best = (gap, slope, zm)
        _, slope, zc = best
        pitch = -math.degrees(math.asin(slope))
        M = G.TRS((cx, cy, zc), (0, 0, math.degrees(ang))) @ G.TRS((0, 0, 0), (0, 90 + pitch, 0))  # lathe Z -> along it
        print(f"[envelope] pen rests with pitch {pitch:.2f} deg, mean gap {best[0] * 1000:.2f} mm")
        barrel = [(0.0, z0), (0.0030, z0 + 0.0006), (0.0045, z0 + 0.0028), (rb, z0 + 0.0070),
                  (rb, z0 + 0.0700), (0.0, z0 + 0.0700)]
        band = [(0.0, z0 + 0.0700), (rc + 0.0002, z0 + 0.0700), (rc + 0.0002, z0 + 0.0738), (0.0, z0 + 0.0738)]
        cap = [(0.0, z0 + 0.0738), (rc, z0 + 0.0738), (rc, z0 + 0.1205), (0.0050, z0 + 0.1250),
               (0.0032, z0 + 0.1274), (0.0, z0 + 0.1280)]
        self.b.lathe(PEN, barrel, seg=12, M=M)
        self.b.lathe(P.brass, band, seg=12, M=M)
        self.b.lathe(PEN, cap, seg=12, M=M)
        # clip along the top of the cap: the (0, 90, 0) turn sends the lathe's local -X to world up
        # (the old pen had its clip underneath, in the paper)
        clip_M = M @ G.TRS((-(rc + 0.0005), 0, z0 + 0.0990), (0, 0, 0))
        self.b.box(P.brass, (0, 0, 0), (0.0010, 0.0026, 0.036), M=clip_M)
        self.b.cyl(P.brass, (-0.0002, 0, -0.0170), 0.0016, 0.0026, rot=(90, 0, 0), seg=8, M=clip_M)

    def build(self):
        self.body()
        self.flaps()
        self.return_address()
        self.seal()
        self.pen()
        return self.b.finish("envelope")


def build():
    ob = Env().build()
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
