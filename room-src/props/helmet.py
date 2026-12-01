"""Smart helmet hung on a wall hook: a red-brown half-helmet shell (high at the forehead, low at
the nape) with a black EPS liner inside, black rubber edge trim and a short black peak, a white
'Hellolite' band with dark lettering, two chrome visor screws on top. The electronics on the
room side: a perfboard hung under the shell edge from two perf strips bolted to the shell,
carrying a NodeMCU (ESP-12 can, USB, headers), an MPU-6050 and a GPS module with its ceramic
patch antenna; a perf strip down the front carrying the MQ-3 alcohol sensor; jumper wires
looping under the board and running over the shell to the front strip; a white chin strap
with a buckle; a side-mount steel wall hook, out from the wall beside the peak and up into the dome. Reference: room-src/ref/smart-helmet.webp.
Local: back toward the wall on y = 0; the electronics side faces -Y (into the room once
placed), the face (peak) faces -X."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

SPEC = dict(id="helmet", size=(0.31, 0.29, 0.35), tris=12000, lm_density=2.0, atlas="props")
C = Vector((0.0, -0.137, 0.20))           # shell centre
R = Vector((0.15, 0.13, 0.15))            # shell radii (face axis X, ear axis Y, up Z)
LINER = 0.017                             # shell + EPS thickness at the rim
NPHI = 48                                 # segments round the shell
YB = -0.2690                              # perfboard back face (room side)


def zedge(phi):
    """Unit height of the shell's lower edge at azimuth phi (radians, 0 = back +X, pi = face)."""
    return -0.2325 - 0.215 * math.cos(phi) + 0.0675 * math.cos(2 * phi)


def spt(phi, zu, s=1.0, rad=None):
    rad = rad or R
    rr = math.sqrt(max(0.0, 1 - zu * zu))
    return C + Vector((rad.x * s * rr * math.cos(phi), rad.y * s * rr * math.sin(phi), rad.z * s * zu))


def snorm(p):
    return Vector(((p.x - C.x) / R.x ** 2, (p.y - C.y) / R.y ** 2, (p.z - C.z) / R.z ** 2)).normalized()


def sframe(phi_deg, zu, s=1.0):
    """Frame on the shell: x along increasing azimuth, y into the shell, z up the meridian."""
    phi = math.radians(phi_deg)
    p = spt(phi, zu, s)
    n = snorm(p)
    t = Vector((-R.x * math.sin(phi), R.y * math.cos(phi), 0)).normalized()
    up = t.cross(-n).normalized()
    t = (-n).cross(up).normalized()
    M = Matrix((t, -n, up)).transposed().to_4x4()
    M.translation = p
    return M


def _shell(b):
    """Outer shell (gloss), inner liner (matte black) and the rim between them, as one closed
    solid. Returns the rim's mid loop (for the trim)."""
    bm = b.bm
    Ri = R - Vector((LINER, LINER, LINER))
    phis = [2 * math.pi * k / NPHI for k in range(NPHI)]

    def sheet(rad, nth):
        rows = []
        for ph in phis:
            th_e = math.acos(zedge(ph))
            rows.append([bm.verts.new(C + Vector((rad.x * math.sin(th_e * (1 - j / nth)) * math.cos(ph),
                                                  rad.y * math.sin(th_e * (1 - j / nth)) * math.sin(ph),
                                                  rad.z * math.cos(th_e * (1 - j / nth)))))
                         for j in range(nth)])
        pole = bm.verts.new(C + Vector((0, 0, rad.z)))
        faces = []
        for k in range(NPHI):
            a, c = rows[k], rows[(k + 1) % NPHI]
            for j in range(nth - 1):
                faces.append(bm.faces.new((a[j], c[j], c[j + 1], a[j + 1])))
            faces.append(bm.faces.new((a[nth - 1], c[nth - 1], pole)))
        return rows, faces
    out_rows, out_f = sheet(R, 15)
    in_rows, in_f = sheet(Ri, 9)
    rim_f = [bm.faces.new((out_rows[k][0], in_rows[k][0], in_rows[(k + 1) % NPHI][0], out_rows[(k + 1) % NPHI][0]))
             for k in range(NPHI)]
    import bmesh
    bmesh.ops.recalc_face_normals(bm, faces=out_f + in_f + rim_f)
    b._tag(set(out_f), P.helmet, True)
    b._tag(set(in_f), P.black_matte, True)
    b._tag(set(rim_f), P.black, False)
    return [(out_rows[k][0].co + in_rows[k][0].co) / 2 for k in range(NPHI)]


def _peak(b):
    """Short black peak over the forehead: a drooping crescent along the front edge."""
    import bmesh
    bm = b.bm
    n = 12
    top, bot = [], []
    for i in range(n + 1):
        t = i / n
        ph = math.radians(146 + 68 * t)
        e = spt(ph, zedge(ph) + 0.012, 1.0)
        o = Vector((math.cos(ph) * R.x, math.sin(ph) * R.y, 0)).normalized()
        w = 0.002 + 0.026 * math.sin(math.pi * t) ** 0.7
        tip = e + o * w + Vector((0, 0, -0.30 * w))
        for lst, dz in ((top, 0.0018), (bot, -0.0018)):
            lst.append((bm.verts.new(e + o * -0.004 + Vector((0, 0, dz))), bm.verts.new(tip + Vector((0, 0, dz * 0.6)))))
    faces = []
    for i in range(n):
        (ti, to), (tj, tq) = top[i], top[i + 1]
        (bi, bo), (bj, bq) = bot[i], bot[i + 1]
        faces += [bm.faces.new((ti, tj, tq, to)), bm.faces.new((bi, bo, bq, bj)),
                  bm.faces.new((to, tq, bq, bo)), bm.faces.new((ti, bi, bj, tj))]
    faces += [bm.faces.new((top[0][0], top[0][1], bot[0][1], bot[0][0])),
              bm.faces.new((top[n][0], bot[n][0], bot[n][1], top[n][1]))]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    b._tag(set(faces), P.black, True)


def _band(b, ph0, ph1, z0, z1, n, s=1.006, th=0.0009):
    """White sticker band on the shell surface."""
    import bmesh
    bm = b.bm
    rows = []
    for i in range(n + 1):
        ph = math.radians(ph0 + (ph1 - ph0) * i / n)
        rows.append([bm.verts.new(spt(ph, z, s + d)) for z, d in ((z0, 0), (z1, 0), (z1, th / 0.13), (z0, th / 0.13))])
    faces = []
    for i in range(n):
        a, c = rows[i], rows[i + 1]
        for k in range(4):
            faces.append(bm.faces.new((a[k], c[k], c[(k + 1) % 4], a[(k + 1) % 4])))
    faces += [bm.faces.new(rows[0][::-1]), bm.faces.new(rows[-1])]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    b._tag(set(faces), P.white, False)


# glyphs for 'Hellolite' (bars in a 1 x 1 em box: x0, x1, z0, z1), italic in the frame below
_GLYPH = {
    "H": [(0, 0.2, 0, 1), (0.6, 0.8, 0, 1), (0.2, 0.6, 0.42, 0.6)],
    "e": [(0, 0.16, 0, 0.62), (0.16, 0.62, 0, 0.13), (0.16, 0.62, 0.49, 0.62), (0.46, 0.62, 0.30, 0.49),
          (0.16, 0.46, 0.27, 0.38)],
    "l": [(0, 0.2, 0, 1)],
    "o": [(0, 0.16, 0, 0.62), (0.46, 0.62, 0, 0.62), (0.16, 0.46, 0, 0.13), (0.16, 0.46, 0.49, 0.62)],
    "i": [(0, 0.2, 0, 0.62), (0, 0.2, 0.78, 0.96)],
    "t": [(0.1, 0.3, 0, 0.9), (0, 0.45, 0.5, 0.64)],
}


def _word(b, ph_start, zu, em=0.0125):
    x = 0.0
    adv = {"H": 1.0, "e": 0.8, "l": 0.38, "o": 0.8, "i": 0.38, "t": 0.6}
    for ch in "Hellolite":
        for (x0, x1, z0, z1) in _GLYPH[ch]:
            cx, cz = x + (x0 + x1) / 2 * em, (z0 + z1) / 2 * em
            # arc length -> azimuth on the band
            ph = ph_start + math.degrees(cx / (R.y * 0.99))
            M = sframe(ph, zu, 1.0)
            sh = Matrix(((1, 0, 0.22, 0), (0, 1, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))    # italic
            b.box(P.black, (0, -0.0013, cz - em * 0.42), ((x1 - x0) * em, 0.0010, (z1 - z0) * em), M=M @ sh)
        x += adv[ch] * em


def _perf_holes(b, x0, z0, cols, rows, y, pitch=0.00254, Mf=None):
    """Hole grid on a perfboard face at y (facing -Y): each hole a tiny dark open pyramid, apex
    out (3 triangles; convex, so its outside is unambiguous)."""
    import bmesh
    Mf = Mf or Matrix()
    bm = b.bm
    ring = [(0.00068 * math.cos(math.radians(a)), 0.00068 * math.sin(math.radians(a))) for a in (90, 210, 330)]
    faces = []
    for i in range(cols):
        for j in range(rows):
            x, z = x0 + i * pitch, z0 + j * pitch
            vs = [bm.verts.new(Mf @ Vector((x + dx, y + 0.00005, z + dz))) for dx, dz in ring]
            ap = bm.verts.new(Mf @ Vector((x, y - 0.0003, z)))
            fs = [bm.faces.new((vs[k], vs[(k + 1) % 3], ap)) for k in range(3)]
            bmesh.ops.recalc_face_normals(bm, faces=fs)
            faces += fs
    b._tag(set(faces), P.stain, False)


def build():
    sb = G.Builder()
    rim = _shell(sb)
    shell = sb.finish("helmet_shell")

    b = G.Builder()
    b.tube(P.black, rim + [rim[0]], 0.0062, seg=8, smooth_pts=True, cap=False, n=2)      # rubber edge trim
    _peak(b)
    for ph in (165, 195):                                                              # visor screws
        M = sframe(ph, 0.42, 1.0)
        b.cyl(P.chrome, (0, -0.0012, 0), 0.0045, 0.003, rot=(90, 0, 0), seg=12, M=M)
        b.box(P.grey, (0, -0.0028, 0), (0.005, 0.0008, 0.0011), M=M)
    # white band with lettering round the room side, a dark vent rivet above it
    _band(b, 196, 338, 0.040, 0.142, 36)
    _word(b, 212, 0.069)
    _word(b, 281, 0.069)
    M = sframe(300, 0.30, 1.0)
    b.cyl(P.black, (0, 0, 0), 0.0065, 0.004, rot=(90, 0, 0), seg=12, M=M)

    # ---- electronics on the room side (-Y)
    yf = YB - 0.0016                         # board front face
    bx0, bx1, bz0, bz1 = -0.046, 0.044, 0.090, 0.163
    b.boxb(P.perf, bx0, bx1, yf, YB, bz0, bz1)
    Mi = Matrix()
    _perf_holes(b, bx0 + 0.003, bz0 + 0.003, 3, 26, yf, Mf=Mi)                      # exposed hole columns
    _perf_holes(b, bx1 - 0.0083, bz0 + 0.003, 3, 10, yf, Mf=Mi)
    for sx, sz in ((bx0 + 0.004, bz0 + 0.004), (bx1 - 0.004, bz0 + 0.004)):
        b.cyl(P.chrome, (sx, yf - 0.001, sz), 0.0026, 0.002, rot=(90, 0, 0), seg=8)
    # two perf strips up the shell, bolted on: a vertical lower piece behind the board and an
    # upper piece tilted to lie on the shell
    def surf_y(x, z):
        return C.y - R.y * math.sqrt(max(0.0, 1 - (x / R.x) ** 2 - ((z - C.z) / R.z) ** 2)) - 0.0012
    for x, top in ((-0.024, 0.262), (0.031, 0.248)):
        ys, zlo = surf_y(x, 0.20), bz1 - 0.040
        b.boxb(P.perf, x - 0.0085, x + 0.0085, ys - 0.0016, ys, zlo, 0.2008)
        _perf_holes(b, x - 0.0064, bz1 + 0.0015, 6, int((0.20 - bz1 - 0.001) / 0.00254), ys - 0.0016, Mf=Mi)
        yt = surf_y(x, top)
        ang = math.atan2(yt - ys, top - 0.20)
        L = math.hypot(yt - ys, top - 0.20)
        Mu = Matrix.Translation((0, ys, 0.20)) @ Matrix.Rotation(-ang, 4, "X")
        b.boxb(P.perf, x - 0.0085, x + 0.0085, -0.0016, 0.0, 0.0, L, M=Mu)
        _perf_holes(b, x - 0.0064, 0.0019, 6, int(L / 0.00254) - 1, -0.0016, Mf=Mu)
        for M, z in ((Mu, L - 0.008), (Matrix.Translation((0, ys, 0)), bz1 + 0.004)):
            b.cyl(P.chrome, (x, -0.0028, z), 0.0040, 0.0024, rot=(90, 0, 0), seg=12, M=M)
            b.box(P.grey, (x, -0.0041, z), (0.0045, 0.0006, 0.0010), M=M)
    # NodeMCU on female headers
    nx0, nx1, nz0, nz1 = -0.0415, -0.0155, 0.097, 0.146
    for x in (nx0 + 0.0012, nx1 - 0.0012):
        b.boxb(P.black, x - 0.0013, x + 0.0013, yf - 0.0085, yf, nz0 + 0.004, nz1 - 0.006)
    ny = yf - 0.0085
    b.boxb(P.pcb_k, nx0, nx1, ny - 0.0016, ny, nz0, nz1)
    b.boxb(P.chrome, nx0 + 0.005, nx1 - 0.005, ny - 0.0045, ny - 0.0016, nz1 - 0.0255, nz1 - 0.0075)   # ESP-12 can
    b.boxb(P.pcb_b, nx0 + 0.005, nx1 - 0.005, ny - 0.0022, ny - 0.0016, nz1 - 0.0072, nz1 - 0.001)    # PCB antenna
    for k in range(3):
        b.boxb(P.note_y, nx0 + 0.0065 + k * 0.0045, nx0 + 0.0075 + k * 0.0045, ny - 0.0024, ny - 0.0021,
               nz1 - 0.0068, nz1 - 0.0016)
    b.boxb(P.chrome, -0.0315, -0.0255, ny - 0.0045, ny - 0.0016, nz0 - 0.001, nz0 + 0.004)         # micro-USB
    b.boxb(P.black, -0.033, -0.024, ny - 0.0028, ny - 0.0016, nz0 + 0.012, nz0 + 0.021)           # CP2102
    for x in (nx0 + 0.003, nx1 - 0.003):
        b.boxb(P.chrome, x - 0.0018, x + 0.0018, ny - 0.0030, ny - 0.0016, nz0 + 0.003, nz0 + 0.0066)
        b.cyl(P.black, (x, ny - 0.0033, nz0 + 0.0048), 0.0009, 0.0008, rot=(90, 0, 0), seg=6)
    for k in range(4):
        b.boxb(P.white, nx0 + 0.006, nx0 + 0.006 + (0.012 if k % 2 else 0.009), ny - 0.00175, ny - 0.0016,
               nz0 + 0.025 + k * 0.0025, nz0 + 0.026 + k * 0.0025)
    # MPU-6050 (GY-521) and GPS module with ceramic patch antenna
    b.boxb(P.pcb_b, 0.001, 0.0225, yf - 0.0046, yf - 0.003, 0.140, 0.1555)
    b.boxb(P.black, 0.001, 0.0225, yf - 0.003, yf, 0.1405, 0.1430)                                # header under it
    b.boxb(P.pcb_k, 0.0095, 0.0145, yf - 0.0056, yf - 0.0046, 0.1455, 0.1505)
    b.boxb(P.white, 0.003, 0.016, yf - 0.0048, yf - 0.0046, 0.1525, 0.1535)
    b.boxb(P.pcb_b, -0.0005, 0.0275, yf - 0.0046, yf - 0.003, 0.100, 0.1335)
    b.boxb(P.black, 0.0, 0.027, yf - 0.003, yf, 0.1005, 0.103)
    b.boxb(P.cream, 0.0035, 0.0235, yf - 0.0086, yf - 0.0046, 0.1085, 0.1285)                    # patch antenna
    b.cyl(P.chrome, (0.0135, yf - 0.0088, 0.1185), 0.0035, 0.0006, rot=(90, 0, 0), seg=10)
    b.cyl(P.lead, (0.0255, yf - 0.0049, 0.131), 0.0011, 0.0006, rot=(90, 0, 0), seg=6)             # fix LED (unlit)
    # MQ-3 alcohol sensor on a perf strip down the front
    Mq = Matrix.Translation((-0.126, -0.218, 0.168)) @ Matrix.Rotation(math.radians(-36), 4, "Z") \
        @ Matrix.Rotation(math.radians(-14), 4, "Y")
    b.boxb(P.perf, -0.007, 0.007, -0.0016, 0.0, -0.075, 0.035, M=Mq)
    _perf_holes(b, -0.0051, -0.040, 5, 28, -0.0016, Mf=Mq)
    b.cyl(P.chrome, (0, -0.0028, 0.022), 0.0038, 0.0024, rot=(90, 0, 0), seg=12, M=Mq)
    b.boxb(P.pcb_b, -0.0115, 0.0115, -0.0052, -0.0036, -0.095, -0.062, M=Mq)
    b.boxb(P.black, -0.0115, 0.0115, -0.0036, -0.0016, -0.064, -0.061, M=Mq)
    b.cyl(P.ember, (0, -0.0052, -0.0815), 0.0095, 0.0032, rot=(90, 0, 0), seg=14, M=Mq)          # sensor base
    b.cyl(P.lightgrey, (0, -0.0102, -0.0815), 0.0082, 0.0068, rot=(90, 0, 0), seg=14, M=Mq)      # mesh cap
    b.cyl(P.grey, (0, -0.0137, -0.0815), 0.0048, 0.0004, rot=(90, 0, 0), seg=12, M=Mq)
    b.boxb(P.chrome, -0.0095, -0.0055, -0.0062, -0.0052, -0.070, -0.066, M=Mq)                    # trimmer
    # wires: loops under the board (red, green, blue), white and pink up over the shell to the
    # MQ-3 strip, black from the MPU to the NodeMCU
    for i, c in enumerate((P.red, P.pcb_g, P.pcb_b)):
        b.tube(c, [(-0.030 + i * 0.003, yf - 0.009, nz0 - 0.002), (-0.026 + i * 0.002, yf - 0.014, bz0 - 0.010 - i * 0.004),
                   (0.004, yf - 0.012, bz0 - 0.016 - i * 0.004), (0.022 - i * 0.002, yf - 0.010, bz0 - 0.008),
                   (0.020 - i * 0.004, yf - 0.006, 0.1005)], 0.0013, seg=6, n=4)
    for i, c in enumerate((P.white, P.media)):
        top = Mq @ Vector((0.0, -0.002, 0.030))
        pts = [(-0.020 - i * 0.004, yf - 0.006, nz1 + 0.001), (-0.022 - i * 0.004, yf - 0.012, 0.175)]
        for ph, zu in ((262 - i * 4, 0.20), (246 - i * 4, 0.52), (222, 0.55 - i * 0.05), (205, 0.30)):
            pts.append(tuple(sframe(ph, zu, 1.045 + 0.01 * i).translation))
        pts.append(tuple(top + Vector((-0.004, -0.010, 0.012))))
        pts.append(tuple(top))
        b.tube(c, pts, 0.0013, seg=6, n=4)
    b.tube(P.black, [(0.004, yf - 0.006, 0.1405), (-0.004, yf - 0.012, 0.139), (-0.014, yf - 0.012, 0.135)], 0.0011, seg=5, n=3)
    # chin strap: from both ears down in a U, with a side-release buckle
    ya, yb = C.y - R.y * 0.90, C.y + R.y * 0.90
    zs = C.z + R.z * zedge(math.radians(270)) + 0.004
    b.tube(P.strap, [(-0.028, ya + 0.004, zs + 0.004), (-0.036, ya + 0.016, zs - 0.075), (-0.042, C.y - 0.045, 0.030),
                     (-0.044, C.y - 0.012, 0.018)], 0.0085, seg=8, flat=0.20, up=(1, 0, 0))
    b.tube(P.strap, [(-0.044, C.y + 0.012, 0.018), (-0.042, C.y + 0.045, 0.030), (-0.036, yb - 0.016, zs - 0.075),
                     (-0.028, yb - 0.004, zs + 0.004)], 0.0085, seg=8, flat=0.20, up=(1, 0, 0))
    b.box(P.black, (-0.044, C.y - 0.006, 0.0185), (0.007, 0.018, 0.020), r=(0, 0, 0))
    b.box(P.black, (-0.044, C.y + 0.009, 0.0185), (0.005, 0.014, 0.016))
    b.box(P.black, (-0.034, ya + 0.012, zs - 0.045), (0.006, 0.010, 0.016))                   # strap divider
    # wall hook (look pass 4): v3's rosette sat under the rim, hidden by the perfboard, so the
    # helmet read as glued to the wall. Now a side-mount L hook: a rosette on the wall beside the
    # face side, the rod straight out from the wall, then in under the forehead edge and up to a
    # rubber knob the dome sits on. The run from the wall shows from home and in the close-up.
    hx, hz = -0.162, 0.150
    b.cyl(P.steel, (hx, -0.003, hz), 0.018, 0.006, rot=(90, 0, 0), seg=18)
    b.cyl(P.steel, (hx, -0.0075, hz), 0.008, 0.004, rot=(90, 0, 0), seg=12)
    b.tube(P.steel, [(hx, -0.008, hz), (hx, -0.070, hz), (hx + 0.020, -0.118, hz + 0.006),
                     (-0.090, -0.135, hz + 0.010), (-0.030, -0.135, hz + 0.040),
                     (0.0, -0.135, C.z + R.z - LINER - 0.012)], 0.0055, seg=8, n=5)
    b.cyl(P.rubber, (0.0, -0.135, C.z + R.z - LINER - 0.010), 0.0075, 0.010, seg=10)
    parts = b.finish("helmet_parts")
    ob = G.join([shell, parts], "helmet")
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
