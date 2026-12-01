"""EEG headset (OpenBCI Ultracortex-style, with a Cyton board): a 3D-printed blue frame of
hexagonal and pentagonal cells (a Goldberg pattern: the dual of an icosphere) with a round
socket at every junction and a white insert in each, dark thumb-nut electrode holders with
chrome comb tips pointing at the scalp at the 10-20 sites, the octagonal Cyton board in its
case on standoffs over the back, jumper wires from its header arcing over the frame to the
electrodes, and coloured leads running round the monitor's corner and down to the desk.
Hung over the monitor's corner. The board side is local -Y (toward the room once placed,
where the prop camera looks). Reference: room-src/ref/bci-headset.webp. Local: frame bottom
near z 0 (the leads reach below, to the desk)."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

SPEC = dict(id="eeg_headset", size=(0.33, 0.24, 0.46), tris=9000, lm_density=2.0, atlas="props")
RX, RY, RZ, ZC = 0.10, 0.11, 0.15, 0.041      # frame ellipsoid (same fit on the monitor as v1)
ZCUT = -0.20                                  # keep cells whose corners are all above this unit z
STRUT = 0.0058                                # printed strut width / thickness
BOARD = (0.0, -0.64, 0.77)                    # Cyton board direction (unit sphere, -Y side)


def ell(u):
    """Unit-sphere direction -> point on the frame ellipsoid."""
    return Vector((RX * u.x, RY * u.y, ZC + RZ * u.z))


def nrm(p):
    """Outward normal of the ellipsoid at p."""
    return Vector((p.x / RX ** 2, p.y / RY ** 2, (p.z - ZC) / RZ ** 2)).normalized()


def frame_at(p, along=0.0):
    n = nrm(p)
    return Matrix.Translation(p + n * along) @ n.to_track_quat("Z", "Y").to_matrix().to_4x4()


def _cells():
    """Goldberg cells: one polygon (unit directions, CCW seen from outside) per icosphere
    vertex, rotated so the pattern is mirror-symmetric about x = 0."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Z"))
    bm.faces.ensure_lookup_table()
    cen = {f.index: f.calc_center_median().normalized() for f in bm.faces}
    cells = []
    for v in bm.verts:
        n = v.co.normalized()
        t1 = n.orthogonal().normalized()
        t2 = n.cross(t1)
        fs = sorted((f.index for f in v.link_faces),
                    key=lambda i: math.atan2((cen[i] - n).dot(t2), (cen[i] - n).dot(t1)))
        cells.append(fs)
    bm.free()
    return cen, cells


def _frame(b):
    """Struts (wireframe of the kept cells) and returns the junction directions."""
    cen, cells = _cells()
    keep = [c for c in cells if all(cen[i].z > ZCUT for i in c)]
    used = sorted({i for c in keep for i in c})
    bm = b.bm
    vmap = {i: bm.verts.new(ell(cen[i])) for i in used}
    faces = [bm.faces.new([vmap[i] for i in c]) for c in keep]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    res = bmesh.ops.wireframe(bm, faces=faces, thickness=STRUT, offset=0.0, use_replace=True,
                              use_boundary=True, use_even_offset=True)
    b._tag(set(res["faces"]), P.eeg, False)
    return [cen[i] for i in used]


def _slerp(a, b, t):
    om = a.angle(b)
    if om < 1e-6:
        return a.copy()
    return (a * math.sin((1 - t) * om) + b * math.sin(t * om)) / math.sin(om)


def build():
    b = G.Builder()
    nodes = _frame(b)
    # sockets at every junction: printed boss + white insert on its outer face
    for u in nodes:
        M = frame_at(ell(u))
        b.cyl(P.eeg, (0, 0, 0.0005), 0.0076, 0.0092, seg=8, M=M)
        b.cyl(P.white, (0, 0, 0.0051), 0.0051, 0.0009, seg=8, M=M)
    # electrode holders at 10-20-like sites (+Y is the forehead, the board sits at the back)
    sites = [(78, 72), (78, 108), (50, 50), (50, 130), (40, 0), (40, 180), (0, 0), (50, -50), (50, -130),
             (82, -72), (82, -108), (88, 10), (88, 170), (25, 90)]
    board_u = Vector(BOARD).normalized()
    elec = []
    for th, ph in sites:
        t, p = math.radians(th), math.radians(ph)
        want = Vector((math.sin(t) * math.cos(p), math.sin(t) * math.sin(p), math.cos(t)))
        u = min(nodes, key=lambda q: (q - want).length)
        if u in elec or u.angle(board_u) < math.radians(24):
            continue
        elec.append(u)
        M = frame_at(ell(u))
        b.cyl(P.pcb_k, (0, 0, 0.0088), 0.0074, 0.0066, seg=8, smooth=False, M=M)     # thumb nut
        b.cyl(P.pcb_k, (0, 0, 0.0139), 0.0044, 0.0040, seg=8, M=M)                  # snap stud
        b.cyl(P.chrome, (0, 0, 0.0163), 0.0023, 0.0012, seg=8, M=M)
        b.cyl(P.chrome, (0, 0, -0.0062), 0.0034, 0.0048, seg=8, M=M)                # comb electrode
        for k in range(4):
            a = math.radians(45 + 90 * k)
            b.cyl(P.chrome, (0.0022 * math.cos(a), 0.0022 * math.sin(a), -0.0098), 0.0007, 0.003, seg=4, M=M)
    # Cyton board in its octagonal case, on four standoffs over the back
    pb = ell(board_u)
    nb = nrm(pb)
    up = Vector((0, 0, 1))
    xb = up.cross(nb).normalized() if abs(nb.z) < 0.99 else Vector((1, 0, 0))
    yb = nb.cross(xb)
    MB = Matrix((tuple(xb) + (0,), tuple(yb) + (0,), tuple(nb) + (0,), (0, 0, 0, 1))).transposed()
    MB = Matrix.Translation(pb + nb * 0.013) @ MB          # board frame: z out of the head, y toward the crown
    oct_ = [(0.031 * math.cos(math.radians(22.5 + 45 * k)), 0.031 * math.sin(math.radians(22.5 + 45 * k))) for k in range(8)]
    case = [(x * 1.12, y * 1.12) for x, y in oct_]
    b.prism(P.lightgrey, case, -0.0045, -0.0025, M=MB)                                  # case floor
    for k in range(8):                                                                  # case wall
        (x0, y0), (x1, y1) = case[k], case[(k + 1) % 8]
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        ln = math.hypot(x1 - x0, y1 - y0)
        b.box(P.white, (mx, my, -0.0006), (ln, 0.0012, 0.0078), r=(0, 0, math.degrees(math.atan2(y1 - y0, x1 - x0))), M=MB)
    b.prism(P.white, oct_, 0.0, 0.0016, M=MB)                                           # Cyton PCB
    b.boxb(P.pcb_k, -0.004, 0.009, -0.006, 0.007, 0.0016, 0.0032, M=MB)                  # PIC32
    b.boxb(P.pcb_k, -0.016, -0.007, -0.016, -0.007, 0.0016, 0.0028, M=MB)               # ADS1299
    b.boxb(P.pcb_k, 0.012, 0.020, -0.014, -0.006, 0.0016, 0.0026, M=MB)                 # RFduino
    b.boxb(P.chrome, -0.020, -0.014, 0.004, 0.0065, 0.0016, 0.0034, M=MB)               # crystal
    for i, (x, y) in enumerate(((0.010, 0.012), (-0.012, 0.010), (0.016, 0.003), (-0.003, -0.013), (0.005, -0.019))):
        b.boxb(P.grey, x - 0.0018, x + 0.0018, y - 0.0011, y + 0.0011, 0.0016, 0.0024, M=MB)
    b.boxb(P.pcb_b, -0.020, -0.012, -0.022, -0.018, 0.0016, 0.0026, M=MB)               # logo patch
    b.boxb(P.black, -0.026, -0.019, -0.006, 0.006, 0.0016, 0.0050, M=MB)                # JST socket (leads)
    b.boxb(P.black, -0.0205, 0.0205, 0.0175, 0.0215, 0.0016, 0.0101, M=MB)              # 2x8 header
    for k in range(4):                                                                  # standoffs, screws
        a = math.radians(22.5 + 90 * k)
        x, y = 0.024 * math.cos(a), 0.024 * math.sin(a)
        b.cyl(P.white, (x, y, -0.0105), 0.0024, 0.013, seg=8, M=MB)
        b.cyl(P.chrome, (x, y, 0.0022), 0.0021, 0.0012, seg=8, M=MB)
    # jumpers: header -> each electrode's snap, arcing over the frame
    cols = (P.ember, P.pcb_b, P.note_y, P.pcb_g, P.red, P.white, P.media, P.lead)
    targets = sorted(elec, key=lambda u: u.angle(board_u))[:8]
    targets.sort(key=lambda u: math.atan2(u.dot(xb), u.dot(yb)))
    for i, (c, u) in enumerate(zip(cols, targets)):
        hx = -0.0175 + i * 0.005
        b.box(P.black, (hx, 0.0195, 0.0136), (0.0026, 0.0026, 0.007), M=MB)               # dupont housing
        h1 = MB @ Vector((hx, 0.0195, 0.0171))
        pe = ell(u)
        ne = nrm(pe)
        top = pe + ne * 0.0168
        pts = [h1, h1 + nb * 0.010 + yb * 0.004]
        lift = 0.006 + 0.004 * (i % 3)
        for t in (0.3, 0.55, 0.8):
            d = _slerp(board_u, u, t).normalized()
            q = ell(d)
            pts.append(q + nrm(q) * (lift * math.sin(math.pi * (t * 0.9 + 0.05)) + 0.016))
        pts += [top + ne * 0.012, top + ne * 0.004]
        b.tube(c, [tuple(p) for p in pts], 0.0011, seg=5, n=3)
        b.cyl(P.black, (0, 0, 0.0195), 0.0028, 0.0055, seg=8, M=frame_at(pe))          # snap lead clip
    head = b.finish("eeg_headset_frame")

    # leads: off the board's JST side (-X), over the outside of the frame, then down beside the
    # monitor's corner to the desk (the lower points are room positions)
    lb = G.Builder()
    start = MB @ Vector((-0.026, 0.0, 0.0033))
    side_u = Vector((-0.95, 0.12, 0.02)).normalized()
    lcols = (P.ember, P.note_y, P.pcb_g, P.red, P.white)
    for i, c in enumerate(lcols):
        x = 1.385 + i * 0.006
        # look pass 4: the leads reach the desk, run on along it for a few cm (fanning a little)
        # and end in a black DuPont housing each, lying on the walnut; they used to stop 5 mm
        # above the desk with cut ends
        dz = 0.75 + 0.0013
        world = [(x + 0.045, 0.16 + i * 0.01, 1.0), (x + 0.04, 0.17 + i * 0.012, 0.85),
                 (x + 0.05 + i * 0.008, 0.20 + i * 0.008, dz + 0.004), (x + 0.060 + i * 0.008, 0.212 + i * 0.008, dz),
                 (x + 0.078 + i * 0.006, 0.226 + i * 0.009, dz)]
        loc = PR.to_local(SPEC["id"], world)
        pts = [tuple(start + yb * (0.0035 * (i - 2))), tuple(start - xb * 0.010 + yb * (0.0035 * (i - 2)) + nb * 0.004)]
        for t in (0.3, 0.65, 1.0):
            d = _slerp(board_u, side_u, t).normalized()
            q = ell(d)
            pts.append(tuple(q + nrm(q) * (0.017 + 0.0024 * i) + Vector((0, 0.003 * (i - 2), 0))))
        lb.tube(c, pts + loc, 0.0012, seg=5, n=3)
        e0, e1 = Vector(loc[-2]), Vector(loc[-1])
        up = Vector(PR.to_local(SPEC["id"], [(world[-1][0], world[-1][1], dz + 0.01)])[0]) - e1
        fwd = (e1 - e0).normalized()
        side = up.cross(fwd).normalized()
        up = fwd.cross(side).normalized()
        Mh = Matrix((fwd, side, up)).transposed().to_4x4()
        Mh.translation = e1 + fwd * 0.0035
        lb.box(P.black, (0, 0, 0), (0.0085, 0.0026, 0.0026), M=Mh)
    leads = lb.finish("eeg_headset_leads")
    ob = G.join([head, leads], "eeg_headset")
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
