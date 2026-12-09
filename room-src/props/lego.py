"""A brick-built kaiju on a 24 x 24 baseplate (look pass 11, owner: "Star Wars or Godzilla"; an
homage, no names or logos on anything). A green-grey monster in mid-roar: thick legs in a wide
stance, a heavy body leaning forward, short arms, the head thrown up with its jaw open (white
teeth, a dark red mouth, yellow eyes), three rows of stepped pale-grey plates down its back and
tail, and the tail sweeping round behind it across the plate. Built on the real grid: every part
sits on 8 mm studs, bricks are 9.6 mm courses laid in running bond, studs (4.8 mm) only where a
top is exposed. Each straight run of bricks in a course is one prism with its joints painted in
(the light-map island count stays low). The instruction booklet lies open in front at a step of
the back plates; a few loose bricks wait beside the tail. The front of the plate is a tiled street.
Local: base centre at the origin, front (where it roars) toward -Y."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import LEGO as LG, P  # noqa: E402

SPEC = dict(id="lego", size=(0.216, 0.316, 0.243), tris=24000, lm_density=2.5, atlas="props")
PITCH, PLATE, N = 0.008, 0.0032, 24     # look pass 11: a 24 x 24 plate (was 32 x 32)
BASE_T = 0.0016                  # baseplate thickness
SR, SH, SEG = 0.0024, 0.0017, 6  # stud radius, height, sides
GAP = 0.0001                     # half the joint between neighbouring parts
JW = 0.0002                      # half-width of a painted joint inside a row of parts
X0 = -PITCH * N / 2
COURSE = 3 * PLATE               # one brick
OFF_Y = -0.012                   # the monster sits this far forward of the plate's centre
# look pass 11: the kaiju's colours (Lego-like ABS: gloss). Green-grey hide with one brick in six
# darker, pale bluish-grey back plates, a dark bluish-grey city baseplate
HIDE = G.paint("#55644f", "gloss")
HIDE_DK = G.paint("#3c473a", "gloss")
BELLY = G.paint("#77806a", "gloss")
FIN = G.paint("#a9adab", "gloss")
MOUTH = G.paint("#5e1c1a", "gloss")
BASE = LG["dkgrey"]
BRICK = HIDE                     # the booklet's ink and the default stud colour
CREAM = FIN


def _brick(cell, course, belly=False):
    """Colour of the brick starting at `cell` in `course`: the hide, about one in six darker,
    the lighter belly on the chest's front."""
    h = (cell[0] * 73856093) ^ (cell[1] * 19349663) ^ (course * 83492791)
    if belly:
        return BELLY
    return HIDE_DK if (h >> 3) % 6 == 0 else HIDE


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
                    self.stud(BASE, ((X(i) + X(i + 1)) / 2, (X(j) + X(j + 1)) / 2, Z(0)))

    # ------------------------------------------------------------------ the kaiju
    @staticmethod
    def shape(x, y, z):
        """Inside the monster? (local metres, front -Y; z from the plate's top)."""
        def ell(c, r):
            return sum(((v - cv) / rv) ** 2 for v, cv, rv in zip((x, y, z), c, r)) <= 1.0

        def cap(a, b, ra, rb):
            ax, ay, az = a
            bx, by, bz = b
            dx, dy, dz = bx - ax, by - ay, bz - az
            L2 = dx * dx + dy * dy + dz * dz
            t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L2))
            px, py, pz = ax + dx * t, ay + dy * t, az + dz * t
            return (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2 <= (ra + (rb - ra) * t) ** 2

        y = y - OFF_Y
        if -0.050 <= x <= -0.016 and -0.034 <= y <= 0.022 and z <= 0.019:        # feet, one forward
            return True
        if 0.014 <= x <= 0.048 and -0.014 <= y <= 0.040 and z <= 0.019:
            return True
        if ell((-0.033, -0.002, 0.046), (0.022, 0.026, 0.044)) or ell((0.031, 0.014, 0.046), (0.022, 0.026, 0.044)):
            return True                                                            # thighs
        if ell((0.0, 0.020, 0.082), (0.050, 0.046, 0.052)):                         # hips and belly
            return True
        if ell((0.0, -0.002, 0.128), (0.040, 0.034, 0.048)):                        # chest, leaning in
            return True
        if ell((0.0, -0.016, 0.166), (0.027, 0.026, 0.026)):                        # neck
            return True
        if ell((0.0, -0.040, 0.194), (0.022, 0.036, 0.016)):                        # skull, thrown up
            return True
        if ell((0.0, -0.036, 0.168), (0.018, 0.032, 0.010)):                        # lower jaw
            return True
        for sx in (-1, 1):                                                         # short arms
            if cap((sx * 0.030, -0.012, 0.140), (sx * 0.038, -0.044, 0.118), 0.011, 0.008):
                return True
        tail = [((0.0, 0.046, 0.072), 0.034), ((0.006, 0.070, 0.046), 0.026), ((0.026, 0.088, 0.026), 0.018),
                ((0.052, 0.092, 0.014), 0.012), ((0.074, 0.078, 0.008), 0.008)]
        for (p0, r0), (p1, r1) in zip(tail[:-1], tail[1:]):
            if cap(p0, p1, r0, r1):
                return True
        return False

    def kaiju(self):
        """Voxelise the shape on the stud grid (8 mm cells, 9.6 mm courses), carve the open mouth,
        and lay each course as runs of bricks in running bond (rows alternate direction by course)."""
        self.paint_of = {}
        cells = set()
        for c in range(26):
            z = (c + 0.5) * COURSE
            for i in range(N):
                for j in range(N):
                    x, y = (X(i) + X(i + 1)) / 2, (X(j) + X(j + 1)) / 2
                    if self.shape(x, y, z):
                        cells.add((i, j, c))
        # the open mouth: course 18 is the gap between the jaws at the front of the head
        MC = 18
        self.mouth = []
        for (i, j, c) in list(cells):
            y = (X(j) + X(j + 1)) / 2
            if c == MC and y < -0.026:
                cells.discard((i, j, c))
        jaw_front = min(j for (i, j, c) in cells if c == MC + 1)
        self.cells = cells
        # only the shell is built: a cell with all six neighbours filled is never seen (the hollow
        # inside also keeps the glb small)
        nb = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
        shell = {q for q in cells if q[2] == 0 or any((q[0] + a, q[1] + b_, q[2] + c_) not in cells for a, b_, c_ in nb)}
        cells_all = cells
        cells = shell
        self.mc = MC
        ci = N // 2
        for c in range(26):
            along_x = c % 2 == 0
            lines = {}
            for (i, j, cc) in cells:
                if cc != c:
                    continue
                key, a = (j, i) if along_x else (i, j)
                lines.setdefault(key, []).append(a)
            for fixed, alist in lines.items():
                alist.sort()
                runs, cur = [], [alist[0]]
                for a in alist[1:]:
                    if a == cur[-1] + 1:
                        cur.append(a)
                    else:
                        runs.append(cur)
                        cur = [a]
                runs.append(cur)
                for run in runs:
                    spans, start = [], run[0]
                    for a in run[1:] + [run[-1] + 1]:
                        cut = a == run[-1] + 1 or (a + 2 * (c % 2) + fixed % 2) % 4 == 0
                        if cut:
                            cell = (start, fixed) if along_x else (fixed, start)
                            y_front = all((ii, jj - 1, c) not in cells_all for ii, jj in
                                          [((k, fixed) if along_x else (fixed, k)) for k in range(start, a)])
                            belly = (6 <= c <= 15 and y_front and not along_x and abs(fixed - ci + 0.5) < 4) or \
                                    (6 <= c <= 15 and along_x and y_front and fixed <= 15)
                            p = _brick(cell, c, belly)
                            if c == MC and ((fixed if along_x else start) <= jaw_front + 1):
                                p = MOUTH                                    # the back of the mouth
                            spans.append((start, a, p))
                            for k in range(start, a):
                                ij = (k, fixed) if along_x else (fixed, k)
                                self.paint_of[ij + (3 * c + 3,)] = p
                            start = a
                    self.row(along_x, fixed, 1, spans, 3 * c, 3)
        self.jaw_front = jaw_front

    def top_course(self, i, j):
        cs = [c for (ii, jj, c) in self.cells if ii == i and jj == j]
        return max(cs) if cs else None

    def plates(self):
        """Back plates: stepped stacks of pale-grey bricks (3, 2, 1 studs long) standing on the
        spine, in three rows on the back (the middle row taller) and one down the tail."""
        def stack(i, j, along_y, sizes):
            c = self.top_course(i, j)
            if c is None:
                return
            lev = 3 * (c + 1)
            for n, L in enumerate(sizes):
                a0 = (j if along_y else i) - (L - 1) // 2
                fixed = i if along_y else j
                for k in range(a0, a0 + L):                  # the stack is free-standing: clear its cells
                    ij = (fixed, k) if along_y else (k, fixed)
                    self.paint_of[ij + (lev + 3 * (n + 1),)] = FIN
                self.row(not along_y, fixed, 1, [(a0, a0 + L, FIN)], lev + 3 * n, 3)

        ci = N // 2 - 1          # spine column (x just below 0)
        d = round(OFF_Y / PITCH) + (N - 32) // 2                              # rows were laid out on the 32 plate
        for jj in (12 + d, 15 + d, 18 + d, 21 + d):                           # middle row, on the back
            stack(ci, jj, True, (3, 2, 1) if jj < 20 + d else (3, 2))
        for jj in (13 + d, 17 + d, 20 + d):                                   # side rows, smaller
            stack(ci - 2, jj, True, (2, 1))
            stack(ci + 2, jj, True, (2, 1))
        for (x, y) in ((0.004, 0.064), (0.014, 0.080), (0.030, 0.092), (0.052, 0.096)):   # down the tail
            i, j = int((x - X0) // PITCH), int((y + OFF_Y - X0) // PITCH)
            stack(i, j, abs(x) < 0.01, (2, 1) if y < 0.09 else (1,))

    def face(self):
        """Eyes, teeth, tongue: small parts on the head."""
        mc = self.mc
        zt = Z(3 * mc)                               # top of the lower jaw
        zu = Z(3 * (mc + 1))                         # underside of the upper jaw
        jf = self.jaw_front
        ys = X(jf)                                   # front face of the jaws
        head = [(i, j) for (i, j, c) in self.cells if c == mc + 1]
        xs = [i for i, j in head]
        i0, i1 = min(xs), max(xs) + 1
        # tongue: a dark red tile on the lower jaw
        self.b.boxb(MOUTH, X(i0) + 0.003, X(i1) - 0.003, ys + 0.004, ys + 0.020, zt - 0.0002, zt + 0.0016)
        # teeth: white 1 x 1 "tooth" plates along the front of both jaws (points toward the gap)
        w = LG["white"]
        for k in range(i0, i1):
            xc = (X(k) + X(k + 1)) / 2
            self.b.cyl(w, (xc, ys + 0.0035, zu), 0.0022, 0.0042, r2=0.0004, rot=(180, 0, 0), seg=5)
            self.b.cyl(w, (xc, ys + 0.0035, zt + 0.0016), 0.0019, 0.0034, r2=0.0004, seg=5)
        # eyes: round yellow 1 x 1 plates on the skull's sides, a little above the jaw line
        cs = [(i, j) for (i, j, c) in self.cells if c == mc + 2]
        jy = min(j for i, j in cs) + 1
        row = [i for i, j in cs if j == jy]
        for sx, i in ((-1, min(row)), (1, max(row) + 1)):
            xe = X(i)
            zc = Z(3 * (mc + 2)) + 0.5 * COURSE
            self.b.cyl(LG["yellow"], (xe + sx * 0.0008, (X(jy) + X(jy + 1)) / 2, zc), 0.0030, 0.0016,
                       rot=(0, 90, 0), seg=10)
            self.b.cyl(P.ink, (xe + sx * 0.0017, (X(jy) + X(jy + 1)) / 2, zc), 0.0012, 0.0004, rot=(0, 90, 0), seg=8)
        # claws: three white 1 x 1 tiles at the front of each foot
        for x0, y0 in ((-0.050, -0.034 + OFF_Y), (0.014, -0.014 + OFF_Y)):
            for k in range(3):
                xc = x0 + 0.0055 + k * 0.0115
                self.b.cyl(w, (xc, y0 - 0.0015, 0.004), 0.0028, 0.006, r2=0.0006, rot=(90, 0, 0), seg=5)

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
        cx, rz = -0.018, -3.0
        pw, ph, t = 0.094, 0.128, 0.0012
        cy = X0 - ph / 2 + 0.010                                  # its back edge 1 cm onto the plate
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
                for k in range(4):                                     # the step drawing: back plates going on
                    ink(FIN, 0.034 + 0.004 * k, 0.058 - 0.004 * k, 0.030 + k * 0.007, 0.036 + k * 0.007, rel=0.0008)
                ink(BRICK, 0.022, 0.070, 0.022, 0.030, rel=0.0008)
                ink(P.ink, 0.062, 0.078, 0.060, 0.0612, rel=0.0002)    # arrow
                ink(P.ink, 0.010, 0.016, 0.010, 0.014, rel=0.0002)     # page number
            else:
                ink(P.ink, 0.074, 0.084, 0.106, 0.118)
                # the model so far, drawn bigger: legs, body, the head up and to the right, plates
                for (a0, a1, b0, b1, pp) in ((0.020, 0.030, 0.012, 0.040, BRICK), (0.044, 0.054, 0.012, 0.040, BRICK),
                                             (0.016, 0.060, 0.040, 0.074, BRICK), (0.028, 0.058, 0.074, 0.096, BRICK),
                                             (0.040, 0.072, 0.096, 0.110, BRICK), (0.058, 0.074, 0.084, 0.092, MOUTH),
                                             (0.010, 0.016, 0.050, 0.070, FIN), (0.006, 0.012, 0.062, 0.080, FIN),
                                             (0.060, 0.082, 0.020, 0.028, BRICK)):
                    ink(pp, a0, a1, b0, b1, rel=0.0008)
                ink(P.ink, 0.078, 0.084, 0.010, 0.014, rel=0.0002)

    def build(self):
        self.b.boxb(BASE, X(0), X(N), X(0), X(N), 0.0, BASE_T)
        # a city street in front of it: light grey 2 x 4 tiles in running bond (no studs), a dark kerb
        for r, j in enumerate(range(0, 6, 2)):
            off = 2 if r % 2 else 0
            spans, i = [], 0
            while i < N:
                n = min((4 - off) if i == 0 and off else 4, N - i)
                spans.append((i, i + n, LG["grey"]))
                i += n
            self.row(True, j, 2, spans, 0, 1, studs=False)
        self.row(True, 6, 1, [(i, min(i + 6, N), BASE) for i in range(0, N, 6)], 0, 1, studs=False)
        self.kaiju()
        self.plates()
        paints = dict(self.paint_of)
        self.studs({k: paints.get(k, HIDE) for k in set(self.tops)})
        self.face()
        # loose parts beside the tail and in front: the last bricks of the build, a spare plate
        ZP = BASE_T + SH
        self.loose(HIDE, 4, 1, 3, (-0.066, 0.070, ZP), 12)
        self.loose(HIDE_DK, 2, 2, 3, (-0.076, 0.036, ZP), 0)
        self.loose(FIN, 3, 1, 3, (-0.046, 0.084, ZP), 75)
        self.loose(FIN, 2, 1, 3, (0.072, -0.074, Z(1)), 92)                # on the street tiles
        self.loose(HIDE, 4, 2, 1, (0.084, -0.142, 0.0), -14, studs=False)
        self.loose(HIDE_DK, 4, 1, 3, (0.084, -0.186, 0.0), 22)
        self.booklet()
        return self.b.finish("lego")


def build():
    ob = Set().build()
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
