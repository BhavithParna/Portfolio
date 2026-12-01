"""A half-built Lego modular on a 32 x 32 green baseplate: brick walls laid in running bond
(back and left walls up to their full height at the back corner, stepping down toward the
front, a low facade with a window and a door, the right wall only just started), tan quoins at
the corners, a dark grey plinth course, white window and door frames, a plank floor of tiles
half laid inside, a sidewalk of grey tiles half laid in front, loose bricks and tiles beside it
and the instruction booklet open at a step. Studs (8 mm pitch, 4.8 mm across) sit only where a
top is exposed. Each straight row of bricks or tiles is one prism with its joints painted in,
which keeps the light-map island count at the first-pass model's (about 1,600). Look pass 3: a
toned-down red with one brick in eight dark red, a cream string course, slate slope bricks begun
along the full-height back and left walls (no row of studs on the highest roofline), and the
painted joints kept to the wall faces (no dark slivers on the wall tops).
Local: base centre at the origin, front (the sidewalk) toward -Y."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import LEGO as LG, P  # noqa: E402

SPEC = dict(id="lego", size=(0.256, 0.364, 0.146), tris=12000, lm_density=2.5, atlas="props")
PITCH, PLATE, N = 0.008, 0.0032, 32
BASE_T = 0.0016                  # baseplate thickness
SR, SH, SEG = 0.0024, 0.0017, 6  # stud radius, height, sides
GAP = 0.0001                     # half the joint between neighbouring parts
JW = 0.0002                      # half-width of a painted joint inside a row of parts
X0 = -PITCH * N / 2
# look pass 3: three brick colours instead of one loud red mass: a toned-down red with a few dark
# red bricks mixed in (a set built from the bricks to hand), a cream string course, and the slate
# start of the roof on the full-height walls; the tan quoins stay
BRICK = G.paint("#93412f", "gloss")
DKRED = G.paint("#6c2b23", "gloss")
CREAM = G.paint("#d9ccab", "gloss")
SLATE = G.paint("#4b535c", "gloss")
STRING = 8                       # the cream course
ROOF = 15                        # slopes sit on the full-height walls' top course


def _brick(cell, course):
    """Colour of the brick starting at `cell` in `course`: the cream string course, else the
    toned-down red with about one brick in eight dark red."""
    if course == STRING:
        return CREAM
    h = (cell[0] * 73856093) ^ (cell[1] * 19349663) ^ (course * 83492791)
    return DKRED if (h >> 3) % 8 == 0 else BRICK


def X(i):
    return X0 + i * PITCH


def Z(lev):
    return BASE_T + lev * PLATE


class Set:
    def __init__(self):
        self.b = G.Builder()
        self.occ = set()          # (i, j, plate level) taken
        self.tops = []            # (i, j, level) of stud-bearing tops

    # ------------------------------------------------------------------ parts on the grid
    def row(self, along_x, fixed, width, spans, lev, h, studs=True):
        """Parts laid end to end along one grid line, built as ONE prism: the joints between the
        parts are thin dark bands in the same faces (the real joint is a 0.2 mm slot), so the row
        unwraps to one light-map island per side instead of one per part.
        spans: [(a0, a1, paint)] contiguous grid cells along the row; fixed/width: cells across."""
        spans = sorted(spans)
        side_joints = studs              # wall rows: joints show on the faces only, not on the top (no
        #                                  dark slivers along the roofline); tiles keep them on top
        for (a0, a1, p) in spans:
            for a in range(a0, a1):
                for w in range(fixed, fixed + width):
                    ij = (a, w) if along_x else (w, a)
                    for k in range(lev, lev + h):
                        self.occ.add(ij + (k,))
                    if studs:
                        self.tops.append(ij + (lev + h,))
        st, paints = [X(spans[0][0]) + GAP], []
        for n, (a0, a1, p) in enumerate(spans):
            paints.append((p, p))
            if n < len(spans) - 1:
                assert spans[n + 1][0] == a1, spans
                st += [X(a1) - JW, X(a1) + JW]
                dark = G.Paint(tuple(max(c * 0.28, 0.0035) for c in p.rgb), p.fin)
                paints.append((dark, p if side_joints else dark))
        st.append(X(spans[-1][1]) - GAP)
        c0, c1 = X(fixed) + GAP, X(fixed + width) - GAP
        z0, z1 = Z(lev), Z(lev + h) - GAP / 2
        bm = self.b.bm
        sec = ((c0, z0), (c1, z0), (c1, z1), (c0, z1))
        rings = [[bm.verts.new((a, c, z) if along_x else (c, a, z)) for (c, z) in sec] for a in st]
        faces = []
        for n in range(len(st) - 1):
            r0, r1 = rings[n], rings[n + 1]
            fs = [bm.faces.new((r0[q], r0[(q + 1) % 4], r1[(q + 1) % 4], r1[q])) for q in range(4)]
            faces.append((fs, paints[n]))
        caps = [bm.faces.new(rings[0]), bm.faces.new(rings[-1])]
        bmesh.ops.recalc_face_normals(bm, faces=[f for fs, _ in faces for f in fs] + caps)
        for fs, (side, flat) in faces:          # q 0 bottom, 1 and 3 the faces, 2 the top
            self.b._tag([fs[1], fs[3]], side, False)
            self.b._tag([fs[0], fs[2]], flat, False)
        self.b._tag(caps[:1], paints[0][0], False)
        self.b._tag(caps[1:], paints[-1][0], False)

    def slope_row(self, along_x, fixed, a0, a1, lev, inward, length=2):
        """Slate 45-degree slope bricks laid end to end on a wall top (the roof begun): one
        prism, high on the wall's outer side, falling to a short foot on the inside, joints
        painted on its faces; no studs. inward: +1 if the inside is toward +across."""
        for a in range(a0, a1):
            for k in range(lev, lev + 3):
                self.occ.add((a, fixed, k) if along_x else (fixed, a, k))
        st, paints = [X(a0) + GAP], []
        dark = G.Paint(tuple(max(c * 0.35, 0.0035) for c in SLATE.rgb), SLATE.fin)
        for b0 in range(a0, a1, length):
            b1 = min(b0 + length, a1)
            paints.append(SLATE)
            if b1 < a1:
                st += [X(b1) - JW, X(b1) + JW]
                paints.append(dark)
        st.append(X(a1) - GAP)
        lo, hi = X(fixed) + GAP, X(fixed + 1) - GAP
        c_out, c_in = (lo, hi) if inward > 0 else (hi, lo)
        z0, z1 = Z(lev), Z(lev + 3) - GAP / 2
        sec = ((c_out, z0), (c_in, z0), (c_in, z0 + 0.0028), (c_out, z1))
        bm = self.b.bm
        rings = [[bm.verts.new((a, c, z) if along_x else (c, a, z)) for (c, z) in sec] for a in st]
        faces = []
        for n in range(len(st) - 1):
            r0, r1 = rings[n], rings[n + 1]
            fs = [bm.faces.new((r0[q], r0[(q + 1) % 4], r1[(q + 1) % 4], r1[q])) for q in range(4)]
            faces.append((fs, paints[n]))
        caps = [bm.faces.new(rings[0]), bm.faces.new(rings[-1])]
        bmesh.ops.recalc_face_normals(bm, faces=[f for fs, _ in faces for f in fs] + caps)
        for fs, p in faces:
            self.b._tag(fs, p, False)
        self.b._tag(caps, SLATE, False)

    def stud(self, paint, c, M=None):
        """A stud: six smooth sides and a flat top, open underneath (it stands on a top face)."""
        bm = self.b.bm
        M = M or Matrix()
        lo, hi = [], []
        for k in range(SEG):
            a = 2 * math.pi * (k + 0.5) / SEG
            p = Vector((c[0] + SR * math.cos(a), c[1] + SR * math.sin(a), c[2]))
            lo.append(bm.verts.new(M @ p))
            hi.append(bm.verts.new(M @ (p + Vector((0, 0, SH)))))
        fs = [bm.faces.new((lo[k], lo[(k + 1) % SEG], hi[(k + 1) % SEG], hi[k])) for k in range(SEG)]
        top = bm.faces.new(hi)
        bmesh.ops.recalc_face_normals(bm, faces=fs + [top])
        self.b._tag(fs, paint, True)
        self.b._tag([top], paint, False)
        for k in range(SEG):
            e = bm.edges.get((hi[k], hi[(k + 1) % SEG]))
            if e:
                e.smooth = False

    def studs(self, paints):
        for (i, j, lev) in self.tops:
            if (i, j, lev) not in self.occ:
                self.stud(paints.get((i, j, lev), BRICK), ((X(i) + X(i + 1)) / 2, (X(j) + X(j + 1)) / 2, Z(lev) - GAP / 2))
        for i in range(N):
            for j in range(N):
                if (i, j, 0) not in self.occ:
                    self.stud(LG["green"], ((X(i) + X(i + 1)) / 2, (X(j) + X(j + 1)) / 2, Z(0)))

    # ------------------------------------------------------------------ walls
    def wall(self, cells, height, openings=(), quoins=(), colour=None):
        """Lay a one-stud wall course by course in running bond. cells: (i, j) along the wall;
        height(k) -> courses at cell k; openings: set of (k, course) left empty."""
        horiz = cells[0][1] == cells[-1][1]
        top_c = max(height(k) for k in range(len(cells)))
        ax = 0 if horiz else 1
        fixed = cells[0][1 - ax]
        for c in range(top_c):
            run, bricks = [], []

            def flush():                                       # close the brick being laid
                if not run:
                    return
                paint = colour(c, run) if colour else _brick(cells[run[0]], c)
                if c == 0:
                    paint = LG["dkgrey"]
                elif any(cells[k] in quoins for k in run) and c % 2 == 0:
                    paint = LG["tan"]
                a = [cells[k][ax] for k in run]
                bricks.append((min(a), max(a) + 1, paint))
                for k in run:
                    self.paint_of[cells[k] + (3 * c + 3,)] = paint
                run.clear()

            def emit():                                        # close the row of bricks
                flush()
                if bricks:
                    self.row(horiz, fixed, 1, bricks, 3 * c, 3)
                    bricks.clear()

            for k in range(len(cells)):
                here = height(k) > c and (k, c) not in openings
                if not here:
                    emit()
                    continue
                if run and (k + 3 * (c % 2)) % 6 == 0:        # brick joint (running bond, 1 x 6 bricks)
                    flush()
                if run and any(cells[q] in quoins for q in (k, run[-1])) and len(run) >= (2 if c % 2 == 0 else 1):
                    flush()
                run.append(k)
            emit()

    def window(self, cells, k0, n, c0, nc, horiz):
        """White frame filling an opening of n cells x nc courses starting at (k0, c0)."""
        a, b_ = cells[k0], cells[k0 + n - 1]
        lo_i, hi_i = min(a[0], b_[0]), max(a[0], b_[0]) + 1
        lo_j, hi_j = min(a[1], b_[1]), max(a[1], b_[1]) + 1
        z0, z1 = Z(3 * c0), Z(3 * (c0 + nc))
        x0, x1, y0, y1 = X(lo_i), X(hi_i), X(lo_j), X(hi_j)
        w = LG["white"]
        t = 0.0024
        if horiz:
            self.b.boxb(w, x0 + GAP, x1 - GAP, y0 - 0.001, y1 - GAP, z0, z0 + PLATE)            # sill, a little proud
            self.b.boxb(w, x0 + GAP, x1 - GAP, y0 + GAP, y1 - GAP, z1 - PLATE, z1 - GAP)        # head
            for xa, xb in ((x0 + GAP, x0 + t), (x1 - t, x1 - GAP), ((x0 + x1) / 2 - 0.0012, (x0 + x1) / 2 + 0.0012)):
                self.b.boxb(w, xa, xb, y0 + 0.002, y1 - 0.002, z0 + PLATE, z1 - PLATE)          # jambs, mullion
            self.b.boxb(w, x0 + t, x1 - t, y0 + 0.0035, y1 - 0.0035, (z0 + z1) / 2 - 0.0011,
                        (z0 + z1) / 2 + 0.0011)                                                 # transom
        else:
            self.b.boxb(w, x0 - 0.001, x1 - GAP, y0 + GAP, y1 - GAP, z0, z0 + PLATE)
            self.b.boxb(w, x0 + GAP, x1 - GAP, y0 + GAP, y1 - GAP, z1 - PLATE, z1 - GAP)
            for ya, yb in ((y0 + GAP, y0 + t), (y1 - t, y1 - GAP), ((y0 + y1) / 2 - 0.0012, (y0 + y1) / 2 + 0.0012)):
                self.b.boxb(w, x0 + 0.002, x1 - 0.002, ya, yb, z0 + PLATE, z1 - PLATE)
            self.b.boxb(w, x0 + 0.0035, x1 - 0.0035, y0 + t, y1 - t, (z0 + z1) / 2 - 0.0011, (z0 + z1) / 2 + 0.0011)
        for (i, j) in cells[k0:k0 + n]:
            for k in range(3 * c0, 3 * (c0 + nc)):
                self.occ.add((i, j, k))

    def door(self, cells, k0, n, nc):
        a, b_ = cells[k0], cells[k0 + n - 1]
        x0, x1, j = X(min(a[0], b_[0])), X(max(a[0], b_[0]) + 1), a[1]
        y0, y1 = X(j), X(j + 1)
        z0, z1 = Z(0), Z(3 * nc)
        w = LG["white"]
        t = 0.0026
        self.b.boxb(w, x0 + GAP, x0 + t, y0 + GAP, y1 - GAP, z0, z1 - GAP)
        self.b.boxb(w, x1 - t, x1 - GAP, y0 + GAP, y1 - GAP, z0, z1 - GAP)
        self.b.boxb(w, x0 + GAP, x1 - GAP, y0 + GAP, y1 - GAP, z1 - PLATE, z1 - GAP)
        self.b.boxb(LG["blue"], x0 + t, x1 - t, y0 + 0.0042, y0 + 0.0060, z0, z1 - PLATE)      # door leaf, set back
        for zc in (z0 + 0.012, z0 + 0.036):                                                      # panel lines
            self.b.boxb(LG["blue"], x0 + t + 0.004, x1 - t - 0.004, y0 + 0.0036, y0 + 0.0042, zc, zc + 0.016)
        self.b.cyl(LG["yellow"], (x1 - t - 0.0045, y0 + 0.0033, z0 + 0.034), 0.0014, 0.0018, rot=(90, 0, 0), seg=8)
        for (i, jj) in cells[k0:k0 + n]:
            for k in range(0, 3 * nc):
                self.occ.add((i, jj, k))

    # ------------------------------------------------------------------ the build
    def building(self):
        self.paint_of = {}
        q = {(0, 6), (0, 31), (31, 6), (31, 31)}
        back = [(i, 31) for i in range(1, 31)]
        left = [(0, j) for j in range(31, 5, -1)]                 # back corner to front corner
        front = [(i, 6) for i in range(1, 31)]
        right = [(31, j) for j in range(6, 32)]

        hb = lambda k: 15 if k < 10 else (11 if k < 20 else 7)   # noqa: E731
        win_b = {(k, c) for k in range(12, 16) for c in range(4, 8)}
        self.wall(back, hb, win_b, q)
        self.window(back, 12, 4, 4, 4, True)

        hl = lambda k: 15 if k < 10 else (12 if k < 18 else 8)   # noqa: E731
        win_l = {(k, c) for k in range(12, 16) for c in range(3, 7)}
        self.wall(left, hl, win_l, q)
        self.window(left, 12, 4, 3, 4, False)

        hf = lambda k: 8 if k < 18 else 3                          # noqa: E731
        win_f = {(k, c) for k in range(3, 9) for c in range(2, 6)}
        door_f = {(k, c) for k in range(12, 16) for c in range(0, 7)}
        self.wall(front, hf, win_f | door_f, q)
        self.window(front, 3, 6, 2, 4, True)
        self.door(front, 12, 4, 7)

        hr = lambda k: 7 if k >= 18 else (3 if k >= 6 else 2)     # noqa: E731
        self.wall(right, hr, (), q)
        # the roof begun: slate slopes along the full-height parts of the back and left walls
        self.slope_row(True, 31, 1, 11, 3 * ROOF, -1)
        self.slope_row(False, 0, 22, 32, 3 * ROOF, +1)

    def floors(self):
        tan, grey, dk = LG["tan"], LG["grey"], LG["dkgrey"]
        # plank floor inside: 2 x 4 tiles, running bond, laid from the front, the last rows unfinished
        def tiles(paint, j, width, start, stop, off):
            spans, i, first = [], start, True
            while i < stop:
                n = min((4 - off) if first else 4, stop - i)
                first = False
                spans.append((i, i + n, paint))
                i += n
            self.row(True, j, width, spans, 0, 1, studs=False)

        for r, j in enumerate(range(7, 31, 2)):
            tiles(tan, j, 2, 1, 31 if j < 29 else 21, 2 if r % 2 else 0)
        # sidewalk: dark kerb row, grey 2 x 4 slabs, a tan strip along the facade; the far end unfinished
        tiles(dk, 0, 1, 0, 26, 0)
        tiles(grey, 1, 2, 0, 30, 0)
        tiles(grey, 3, 2, 0, 26, 2)
        tiles(tan, 5, 1, 0, 32, 0)

    # ------------------------------------------------------------------ off the plate
    def loose(self, paint, nx, ny, h, at, rz, studs=True):
        """A loose part lying on the desk (z = 0), on the baseplate's studs (z = ZP) or on a laid
        tile (z = Z(1)), turned rz degrees."""
        M = Matrix.Translation(Vector(at)) @ Matrix.Rotation(math.radians(rz), 4, "Z")
        hz = h * PLATE
        self.b.box(paint, (0, 0, hz / 2), (nx * PITCH - 2 * GAP, ny * PITCH - 2 * GAP, hz), M=M)
        if studs:
            for a in range(nx):
                for c in range(ny):
                    self.stud(paint, ((a - (nx - 1) / 2) * PITCH, (c - (ny - 1) / 2) * PITCH, hz), M=M)

    def booklet(self):
        """Instruction booklet lying open at a step: two pages with a slight V at the spine. Look
        pass 5: in front of the set, its back edge resting on the sidewalk's kerb (the whole set
        has to fit the bench's short arm beside the laptop), so it tilts up 2.5 degrees."""
        cx, cy, rz = -0.030, -0.172, -3.0
        pw, ph, t = 0.094, 0.128, 0.0012
        lift = math.atan2(Z(1) + 0.0003, X0 - (cy - ph / 2))     # pivot on its front edge, over the kerb's edge
        Mb = (Matrix.Translation((cx, cy, 0.0)) @ Matrix.Rotation(math.radians(rz), 4, "Z")
              @ Matrix.Translation((0, -ph / 2, 0)) @ Matrix.Rotation(lift, 4, "X") @ Matrix.Translation((0, ph / 2, 0)))
        for s in (-1, 1):
            Mp = Mb @ Matrix.Translation((s * 0.0006, 0, 0.0)) @ Matrix.Rotation(math.radians(-s * 2.2), 4, "Y")
            x0, x1 = (0.0, pw) if s > 0 else (-pw, 0.0)
            self.b.boxb(P.cream, x0, x1, -ph / 2, ph / 2, 0.0, t, M=Mp)

            def ink(paint, a0, a1, b0, b1, rel=0.00012):
                xa, xb = (x0 + a0, x0 + a1) if s > 0 else (x1 - a1, x1 - a0)
                self.b.boxb(paint, xa, xb, -ph / 2 + b0, -ph / 2 + b1, t - 0.0001, t + rel, M=Mp)

            if s < 0:
                ink(P.ink, 0.010, 0.016, 0.106, 0.118)               # step number, two figures
                ink(P.ink, 0.018, 0.024, 0.106, 0.118)
                ink(P.paper, 0.010, 0.050, 0.074, 0.100)              # parts callout
                ink(BRICK, 0.014, 0.030, 0.088, 0.094, rel=0.0010)
                ink(LG["tan"], 0.034, 0.042, 0.088, 0.094, rel=0.0010)
                ink(P.ink, 0.015, 0.021, 0.079, 0.0815, rel=0.0002)
                ink(P.ink, 0.035, 0.041, 0.079, 0.0815, rel=0.0002)
                for k in range(4):                                     # the step drawing: a wall going up
                    ink(BRICK, 0.024 + 0.006 * (k % 2), 0.060 + 0.006 * (k % 2), 0.030 + k * 0.007,
                        0.036 + k * 0.007, rel=0.0008)
                ink(P.ink, 0.062, 0.078, 0.060, 0.0612, rel=0.0002)    # arrow
                ink(P.ink, 0.010, 0.016, 0.010, 0.014, rel=0.0002)     # page number
            else:
                ink(P.ink, 0.074, 0.084, 0.106, 0.118)
                for k in range(6):                                     # the build so far, drawn bigger
                    ink(BRICK if k != 4 else CREAM, 0.016 + 0.008 * (k % 2), 0.072 + 0.008 * (k % 2) - 0.012 * (k // 3),
                        0.020 + k * 0.0105, 0.029 + k * 0.0105, rel=0.0008)
                ink(LG["white"], 0.040, 0.056, 0.041, 0.060, rel=0.0010)
                ink(P.ink, 0.078, 0.084, 0.010, 0.014, rel=0.0002)

    def build(self):
        self.b.boxb(LG["green"], X(0), X(N), X(0), X(N), 0.0, BASE_T)
        self.building()
        self.floors()
        paints = dict(self.paint_of)
        self.studs({k: paints.get(k, BRICK) for k in set(self.tops)})
        # loose parts. Look pass 5 (review defect 5): v4 laid them beside the plate, which put three
        # past the end of the bench, in mid-air. Now on the plate's unfinished floor and sidewalk
        # (resting on the studs, or on a laid tile) and two in front of it, inside the footprint
        ZP = BASE_T + SH
        self.loose(BRICK, 6, 1, 3, (0.066, 0.112, ZP), 6)
        self.loose(CREAM, 2, 2, 3, (0.108, 0.112, ZP), 0)
        self.loose(LG["tan"], 2, 1, 3, (0.095, 0.094, Z(1)), 40)
        self.loose(LG["white"], 1, 4, 1, (0.100, -0.099, ZP), 92)
        self.loose(LG["grey"], 4, 2, 1, (0.100, -0.150, 0.0), -14, studs=False)
        self.loose(SLATE, 4, 1, 3, (0.098, -0.192, 0.0), 22)
        self.booklet()
        return self.b.finish("lego")


def build():
    ob = Set().build()
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
