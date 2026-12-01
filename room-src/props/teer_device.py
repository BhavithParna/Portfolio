"""TEER meter on the bench (the owner's IITH instrument; provisional, no photo): a cream bench
instrument with grey side cheeks and a sloped dark front panel: a live green LCD with dark
7-segment digits over it, four soft keys, a range knob with a tick ring, two BNC sockets, red
and black 4 mm jacks, a power rocker and LED, an aluminium trim round the panel; vents and a
carry handle on top, power inlet and USB on the back, rubber feet. In front: a 12-well plate
with recessed wells of pink media and Transwell inserts in the middle row, and a chopstick
electrode held upright in a small lab stand, one prong in an insert and one in the well
round it, its black lead running over the bench to a BNC plug on the front panel.
Local: box front toward -Y; the plate sits at local (-0.06, -0.21) (room x 0.47, y 1.22 once
placed)."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="teer_device", size=(0.25, 0.33, 0.10), tris=7000, lm_density=2.0, atlas="props")
W, D, H = 0.20, 0.16, 0.09
SLOPE = 0.035     # the front panel leans back by this much over its height
Y0, Y1 = -D / 2, D / 2
ZF = 0.020        # top of the vertical front strip, where the slope starts
FOOT = 0.008      # body underside (rubber feet below)
PX, PY = -0.06, -0.21          # 12-well plate centre
PW, PD, PH = 0.1278, 0.0855, 0.0200
WELL_R = 0.0111
ANG = math.degrees(math.atan2(SLOPE, H - ZF))
MP = G.TRS((0, Y0 + SLOPE / 2 - 0.0005, (H + ZF) / 2 + 0.001), (-ANG, 0, 0))   # panel: x = u, -y = out, z = up the slope


def pp(u, w, v):
    """Panel coordinates (across, out of the panel, up the slope) -> local."""
    return MP @ Vector((u, -w, v))


def _seg7(b, ch, u0, v0, h=0.0125, wd=0.0068, t=0.0014, w=0.0024):
    segs = {"0": "abcdef", "1": "bc", "2": "abdeg", "3": "abcdg", "4": "bcfg", "5": "acdfg", "6": "acdefg",
            "7": "abc", "8": "abcdefg", "9": "abcdfg"}[ch]
    hh = h / 2
    pos = {"a": (u0 + wd / 2, v0 + h, wd - t, t), "g": (u0 + wd / 2, v0 + hh, wd - t, t), "d": (u0 + wd / 2, v0, wd - t, t),
           "f": (u0, v0 + hh * 1.5, t, hh - t), "b": (u0 + wd, v0 + hh * 1.5, t, hh - t),
           "e": (u0, v0 + hh * 0.5, t, hh - t), "c": (u0 + wd, v0 + hh * 0.5, t, hh - t)}
    for s in segs:
        cu, cv, su, sv = pos[s]
        b.box(P.lcd_off, (cu + 0.0012 * (cv - v0) / h, -w, cv), (su, 0.0004, sv), M=MP)


def _cell(b, x, y, half, r, z0, z1, n=16):
    """One deck cell of the well plate: a square (half size `half`) with a round well of radius
    r through it, from z0 to z1, as a closed solid."""
    import bmesh
    bm = b.bm
    ring = []
    for k in range(n):
        a = 2 * math.pi * k / n
        d = Vector((math.cos(a), math.sin(a)))
        sq = d / max(abs(d.x), abs(d.y)) * half
        ring.append(((x + r * d.x, y + r * d.y), (x + sq.x, y + sq.y)))
    V = [[bm.verts.new((c[0], c[1], z)) for z in (z0, z1)] + [bm.verts.new((s_[0], s_[1], z)) for z in (z0, z1)]
         for c, s_ in ring]                       # per k: inner bottom, inner top, outer bottom, outer top
    faces = []
    for k in range(n):
        a, c = V[k], V[(k + 1) % n]
        faces += [bm.faces.new((a[1], c[1], c[3], a[3])), bm.faces.new((a[0], a[2], c[2], c[0])),
                  bm.faces.new((a[0], c[0], c[1], a[1])), bm.faces.new((a[2], a[3], c[3], c[2]))]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    b._tag(set(faces), P.white, False)


def build():
    h = G.Builder()     # bevelled case parts
    b = G.Builder()     # fine parts
    # ---- case: cream body, grey side cheeks framing the sloped front, rubber feet
    prof = [(Y0, FOOT), (Y1, FOOT), (Y1, H), (Y0 + SLOPE, H), (Y0, ZF)]
    Mx = G.TRS((0, 0, 0), (90, 0, 90))     # prism XY -> (Y, Z), extrusion Z -> X
    h.prism(P.cream, prof, -W / 2 + 0.006, W / 2 - 0.006, M=Mx)
    big = [(Y0 - 0.003, FOOT - 0.002), (Y1 + 0.002, FOOT - 0.002), (Y1 + 0.002, H + 0.003),
           (Y0 + SLOPE - 0.003, H + 0.003), (Y0 - 0.003, ZF + 0.001)]
    for sx in (-1, 1):
        x0 = sx * (W / 2 - 0.006)
        h.prism(P.grey, big, min(x0, x0 + sx * 0.007), max(x0, x0 + sx * 0.007), M=Mx)
    for sx in (-1, 1):
        for y in (Y0 + 0.016, Y1 - 0.016):
            b.lathe(P.rubber, [(0, 0), (0.0075, 0), (0.0085, 0.002), (0.0085, FOOT - 0.0015), (0.0065, FOOT), (0, FOOT)],
                    seg=10, M=Matrix.Translation((sx * 0.078, y, 0)))
    # front panel (dark), recessed between the cheeks, with an aluminium trim
    h.box(P.grey, (0, 0.0010, 0), (W - 0.012, 0.003, 0.070), M=MP)
    for v in (-0.0345, 0.0345):
        b.box(P.alu, (0, -0.0006, v), (W - 0.014, 0.0012, 0.0016), M=MP)
    # LCD: black bezel, the live panel is teer_device_lcd, dark digits '124.6' and a unit mark
    h.box(P.black, (-0.045, -0.0011, 0.011), (0.074, 0.0016, 0.034), M=MP)
    for i, ch in enumerate("1246"):
        u = -0.073 + i * 0.0105 + (0.004 if i == 3 else 0.0)
        _seg7(b, ch, u, 0.0035)
    b.box(P.lcd_off, (-0.0413, -0.0024, 0.0042), (0.0016, 0.0004, 0.0016), M=MP)      # decimal point
    for k, (du, dv, su, sv) in enumerate(((0.0, 0.0, 0.0012, 0.006), (0.0045, 0.0, 0.0012, 0.006),
                                          (0.00225, 0.003, 0.0045, 0.0012), (-0.0012, -0.0027, 0.0024, 0.0011),
                                          (0.0057, -0.0027, 0.0024, 0.0011))):
        b.box(P.lcd_off, (-0.021 + du, -0.0024, 0.0065 + dv), (su, 0.0004, sv), M=MP)  # unit glyph
    b.box(P.lcd_off, (-0.071, -0.0024, 0.0228), (0.012, 0.0004, 0.0018), M=MP)       # mode bar
    b.box(P.lcd_off, (-0.030, -0.0024, 0.0228), (0.006, 0.0004, 0.0018), M=MP)
    # soft keys under the LCD, rocker and power LED
    for i in range(4):
        u = -0.074 + i * 0.0145
        b.box(P.lightgrey, (u, -0.0012, -0.0185), (0.0105, 0.0026, 0.0062), M=MP)
        b.box(P.white, (u, -0.0012, -0.0115), (0.006, 0.0004, 0.0009), M=MP)
    b.box(P.black, (-0.012, -0.0010, -0.020), (0.0095, 0.002, 0.0125), M=MP)
    b.box(P.ember, (-0.012, -0.0030, -0.0205), (0.0072, 0.0026, 0.0095), r=(8, 0, 0), M=MP)
    b.cyl(P.pcb_g, (0.0010, -0.0010, -0.0200), 0.0018, 0.002, rot=(90, 0, 0), seg=8, M=MP)
    # range knob with a tick ring
    ku, kv = 0.020, 0.008
    Mk = MP @ Matrix.Translation((ku, 0, kv)) @ Matrix.Rotation(math.radians(90), 4, "X")
    b.lathe(P.black, [(0, 0.0005), (0.0125, 0.0005), (0.0125, 0.0035), (0.0098, 0.0045), (0.0094, 0.0125),
                      (0.0086, 0.0138), (0, 0.0138)], seg=20, M=Mk)
    b.cyl(P.alu, (0, 0, 0.0141), 0.0062, 0.0008, seg=16, M=Mk)
    b.box(P.white, (0, 0.0108, 0.0038), (0.0013, 0.0040, 0.0008), M=Mk @ Matrix.Rotation(math.radians(-35), 4, "Z"))
    for k in range(9):
        a = math.radians(-135 + k * 33.75)
        b.box(P.white, (ku + 0.0168 * math.sin(a), -0.0002, kv + 0.0168 * math.cos(a)), (0.0008, 0.0006, 0.0028),
              r=(0, -math.degrees(a), 0), M=MP)
    # BNC sockets with labels; red and black 4 mm jacks under them
    bnc = []
    for i, u in enumerate((0.052, 0.077)):
        Mb = MP @ Matrix.Translation((u, 0, 0.010)) @ Matrix.Rotation(math.radians(90), 4, "X")
        b.cyl(P.chrome, (0, 0, 0.0018), 0.0068, 0.0026, seg=6, smooth=False, M=Mb)
        b.lathe(P.bnc, [(0.0048, 0.003), (0.0048, 0.0125), (0.0042, 0.0130), (0.0026, 0.0130), (0.0026, 0.010),
                        (0.0015, 0.010)], seg=14, M=Mb)
        b.cyl(P.white, (0, 0, 0.0105), 0.0026, 0.0008, seg=10, M=Mb)
        b.cyl(P.chrome, (0, 0, 0.0112), 0.0007, 0.0028, seg=6, M=Mb)
        for s in (-1, 1):
            b.cyl(P.chrome, (s * 0.0052, 0, 0.0095), 0.0008, 0.0024, rot=(0, 90, 0), seg=6, M=Mb)
        b.box(P.white, (u, -0.0002, 0.0235), (0.009, 0.0006, 0.0016), M=MP)
        bnc.append(Mb)
        c = P.red if i == 0 else P.black
        Mj = MP @ Matrix.Translation((u, 0, -0.0175)) @ Matrix.Rotation(math.radians(90), 4, "X")
        b.lathe(c, [(0.0062, 0.0), (0.0062, 0.0035), (0.0050, 0.0045), (0.0046, 0.0105), (0.0040, 0.0112),
                    (0.0022, 0.0112), (0.0022, 0.007), (0, 0.007)], seg=14, M=Mj)
    # carry handle over the top, pivots on the cheeks; vents; label plate
    for sx in (-1, 1):
        b.cyl(P.steel, (sx * (W / 2 + 0.0035), -0.030, H - 0.012), 0.0065, 0.004, rot=(0, 90, 0), seg=12)
    b.tube(P.steel, [(-(W / 2 + 0.006), -0.030, H - 0.012), (-(W / 2 + 0.006), -0.008, H + 0.002),
                     (-(W / 2 - 0.010), 0.004, H + 0.0055), ((W / 2 - 0.010), 0.004, H + 0.0055),
                     ((W / 2 + 0.006), -0.008, H + 0.002), ((W / 2 + 0.006), -0.030, H - 0.012)], 0.0038, seg=8, n=3)
    for k in range(7):
        b.boxb(P.grey, 0.010, 0.080, 0.016 + k * 0.0085, 0.0205 + k * 0.0085, H - 0.0004, H + 0.0004)
    b.boxb(P.alu, -0.085, -0.020, 0.026, 0.060, H - 0.0002, H + 0.0006)
    for k, (x0, x1) in enumerate(((-0.080, -0.048), (-0.080, -0.060), (-0.080, -0.036))):
        b.boxb(P.ink, x0, x1, 0.052 - k * 0.008, 0.0555 - k * 0.008, H + 0.0006, H + 0.0010)
    # rear: power inlet, USB-B, fan grille
    b.boxb(P.black, 0.045, 0.075, Y1 - 0.0008, Y1 + 0.002, 0.030, 0.050)
    b.boxb(P.pcb_k, 0.050, 0.070, Y1 + 0.0015, Y1 + 0.0025, 0.034, 0.046)
    b.boxb(P.chrome, -0.020, -0.008, Y1 - 0.0005, Y1 + 0.0015, 0.040, 0.051)
    b.lathe(P.grey, [(0.020, 0.0), (0.024, 0.0), (0.024, 0.0015), (0.020, 0.0015)], seg=20, closed=True,
            M=Matrix.Translation((-0.055, Y1 + 0.0002, 0.050)) @ Matrix.Rotation(math.radians(-90), 4, "X"))
    for k in range(5):
        b.boxb(P.grey, -0.075, -0.035, Y1, Y1 + 0.0012, 0.035 + k * 0.0075, 0.0365 + k * 0.0075)

    # ---- 12-well plate: body up to the media level, a perforated deck of 12 cells (each a
    # square with a round well through it), pink media at the well floors, Transwell inserts
    zt, zm = PH, 0.0105
    b.boxb(P.lightgrey, PX - PW / 2, PX + PW / 2, PY - PD / 2, PY + PD / 2, 0.0, 0.0025)       # skirt foot
    b.boxb(P.white, PX - PW / 2 + 0.0012, PX + PW / 2 - 0.0012, PY - PD / 2 + 0.0012, PY + PD / 2 - 0.0012, 0.0025, zm)
    gx, gy = 0.052, 0.039                                       # half extents of the 4 x 3 cell grid
    for x0, x1, y0, y1 in ((PX - PW / 2 + 0.0012, PX - gx, PY - PD / 2 + 0.0012, PY + PD / 2 - 0.0012),
                           (PX + gx, PX + PW / 2 - 0.0012, PY - PD / 2 + 0.0012, PY + PD / 2 - 0.0012),
                           (PX - gx, PX + gx, PY - PD / 2 + 0.0012, PY - gy), (PX - gx, PX + gx, PY + gy, PY + PD / 2 - 0.0012)):
        b.boxb(P.white, x0, x1, y0, y1, zm - 0.0005, zt)
    wells = []
    for i in range(4):
        for j in range(3):
            x, y = PX - 0.039 + i * 0.026, PY - 0.026 + j * 0.026
            wells.append((x, y))
            _cell(b, x, y, 0.013, WELL_R, zm - 0.0005, zt)
            b.cyl(P.media, (x, y, zm - 0.0008), WELL_R + 0.0002, 0.0024, seg=12)
    for i in range(4):                                                                          # inserts, middle row
        x, y = wells[i * 3 + 1]
        M = Matrix.Translation((x, y, 0))
        b.lathe(P.white, [(0.0062, 0.0045), (0.0062, zt + 0.0030), (0.0089, zt + 0.0030), (0.0089, zt + 0.0018),
                          (0.0069, zt + 0.0018), (0.0069, 0.0045)], seg=12, closed=True, M=M)
        b.cyl(P.media, (x, y, 0.0128), 0.0063, 0.0034, seg=12)
    b.boxb(P.ink, PX - PW / 2 + 0.004, PX - PW / 2 + 0.020, PY - PD / 2 + 0.0008, PY - PD / 2 + 0.0012, 0.006, 0.0085)

    # ---- chopstick electrode in a lab stand: short prong in the insert, long prong in the well
    ex, ey = wells[4]                    # second column, middle row
    pa, pb = Vector((ex + 0.0018, ey, 0.0)), Vector((ex - 0.0100, ey, 0.0))
    zh0, zh1 = 0.040, 0.080
    hx = (pa.x + pb.x) / 2
    h.boxb(P.lightgrey, hx - 0.0085, hx + 0.0085, ey - 0.0042, ey + 0.0042, zh0, zh1)          # handle
    b.boxb(P.white, hx - 0.006, hx + 0.006, ey - 0.0044, ey - 0.0040, zh1 - 0.022, zh1 - 0.006)
    b.boxb(P.ember, hx - 0.006, hx + 0.006, ey - 0.0044, ey - 0.0040, zh1 - 0.026, zh1 - 0.0235)
    for p, z_tip, hw in ((pa, 0.0150, 0.0017), (pb, 0.0075, 0.0008)):
        b.boxb(P.grey, p.x - hw, p.x + hw, ey - 0.0012, ey + 0.0012, z_tip + 0.004, zh0)
        b.boxb(P.chrome, p.x - hw * 0.8, p.x + hw * 0.8, ey - 0.0009, ey + 0.0009, z_tip, z_tip + 0.0042)
    b.cyl(P.black, (hx, ey, zh1 + 0.006), 0.0032, 0.012, seg=10)                                  # strain relief
    # stand: heavy base left of the plate, upright, cross arm, clamp round the handle
    sx_, sy_ = PX - PW / 2 - 0.0165, ey + 0.004
    h.boxb(P.black, sx_ - 0.016, sx_ + 0.016, sy_ - 0.020, sy_ + 0.020, 0.0, 0.010)
    b.cyl(P.chrome, (sx_, sy_, 0.042), 0.0028, 0.064, seg=10)
    b.cyl(P.black, (sx_, sy_, 0.070), 0.0055, 0.010, seg=10)                                      # boss
    b.cyl(P.chrome, ((sx_ + hx) / 2, sy_, 0.070), 0.0022, hx - sx_, rot=(0, 90, 0), seg=8)
    b.cyl(P.black, (sx_ - 0.007, sy_, 0.070), 0.0030, 0.006, rot=(0, 90, 0), seg=8)                # thumb screw
    b.boxb(P.black, hx - 0.011, hx + 0.011, ey - 0.0065, sy_ + 0.0035, 0.064, 0.076)              # clamp
    # lead: from the handle top, sagging over the bench, up into a BNC plug on the front panel
    Mb = bnc[0]
    plug0 = Mb @ Vector((0, 0, 0.0125))
    nrm = (Mb.to_3x3() @ Vector((0, 0, 1))).normalized()
    b.cyl(P.chrome, (0, 0, 0.022), 0.0058, 0.019, seg=12, M=Mb)                                   # plug body
    b.cyl(P.black, (0, 0, 0.0365), 0.0042, 0.011, r2=0.0030, seg=10, M=Mb)                        # boot
    lead0 = plug0 + nrm * 0.030
    b.tube(P.black, [(hx, ey, zh1 + 0.012), (hx + 0.004, ey + 0.005, zh1 + 0.018), (hx + 0.030, ey + 0.024, 0.060),
                     (0.010, -0.150, 0.010), (0.036, -0.128, 0.0032), (lead0.x - 0.002, lead0.y - 0.030, 0.0045),
                     tuple(lead0 + nrm * 0.018 + Vector((0, 0, -0.016))), tuple(lead0 + nrm * 0.006), tuple(lead0)],
           0.0022, seg=6, n=4)
    case = h.finish("teer_device_case", bevel=0.0015, bevel_seg=1)
    fine = b.finish("teer_device_fine")
    ob = G.join([case, fine], "teer_device")
    PR.baked(ob, SPEC)

    lcd = G.Builder()
    lcd.box(mat.led("teer_lcd", "#6f9a63", strength=0.5), (-0.045, -0.0021, 0.012), (0.066, 0.0004, 0.026), M=MP)
    lo = lcd.finish("teer_device_lcd")
    PR.live(lo, SPEC)
    G.parent(lo, ob)
    return [ob, lo]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
