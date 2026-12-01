"""Plantation-monitoring rig on the upper shelf (SIH 2023: a suspended mobile IoT unit for
geotagging plantations): two aluminium-extrusion posts on a black base with a taut steel
cable between their tops; a pulley trolley rides the cable and carries, on a bridle, a tray pod
over a sapling: a Raspberry Pi 4 (SoC, RAM, USB and Ethernet block, GPIO header, side ports),
a GPS module with its ceramic patch antenna (geotagging), a power bank underneath, and the
camera module on a bracket at the front edge looking down at the plant, its ribbon running
across to the Pi. The sapling grows in a terracotta pot on a saucer. The SIH lanyard hangs
over the cable by the right post; the Pi's green activity LED is live.
Local: front toward -Y (into the room); back edge at y +0.075 (the wall is at +0.11)."""
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="hydro_rig", size=(0.29, 0.17, 0.30), tris=9000, lm_density=2.0, atlas="props")
PX = -0.035                    # pot centre x
QX = 0.128                     # posts at x = +-QX
ZB = 0.008                     # base board top
ZCAB = 0.276                   # cable height
TX = -0.030                    # trolley / pod centre x
TZ0 = 0.222                    # pod tray underside
PI_X0, PI_Y0 = -0.0885, -0.028   # Pi 4 corner (port end, front edge)


def _leaf(b, p, d, n, L, w, paint, droop=0.25):
    """Folded lanceolate leaf as a thin closed solid: base at p, along d, upper side toward n."""
    d, n = d.normalized(), n.normalized()
    side = d.cross(n).normalized()
    bm = b.bm
    ts = (0.25, 0.5, 0.75)
    mid_t, mid_b, left, right = [], [], [], []
    for t in ts:
        c = p + d * (L * t) - n * (droop * L * t * t)
        hw = w / 2 * math.sin(math.pi * t) ** 0.75
        mid_t.append(bm.verts.new(c + n * 0.0006))
        mid_b.append(bm.verts.new(c - n * 0.0006))
        left.append(bm.verts.new(c + side * hw - n * 0.25 * hw))
        right.append(bm.verts.new(c - side * hw - n * 0.25 * hw))
    base = bm.verts.new(p)
    tip = bm.verts.new(p + d * L - n * droop * L)
    faces = []
    for mid, up in ((mid_t, True), (mid_b, False)):
        for edge in (left, right):
            loops = [(base, mid[0], edge[0])]
            for i in range(2):
                loops.append((mid[i], mid[i + 1], edge[i + 1], edge[i]))
            loops.append((mid[2], tip, edge[2]))
            for vs in loops:
                f = bm.faces.new(vs)
                f.normal_update()
                if (f.normal.dot(n) > 0) != up:
                    f.normal_flip()
                faces.append(f)
    b._tag(set(faces), paint, False)


def _extrusion(b, x, z0, z1, s=0.0075):
    b.boxb(P.alu, x - s, x + s, -s, s, z0, z1)
    for dx, dy, sx, sy in ((s, 0, 0.0006, 0.0024), (-s, 0, 0.0006, 0.0024), (0, s, 0.0024, 0.0006), (0, -s, 0.0024, 0.0006)):
        b.box(P.grey, (x + dx, dy, (z0 + z1) / 2 + 0.002), (sx * 2, sy * 2, z1 - z0 - 0.012))   # T-slot grooves


def _pi(b, h):
    def blk(c, u0, u1, v0, v1, z0, z1, bb=b):
        bb.boxb(c, PI_X0 + u0 / 1000, PI_X0 + u1 / 1000, PI_Y0 + v0 / 1000, PI_Y0 + v1 / 1000, zp + z0 / 1000, zp + z1 / 1000)
    zp = TZ0 + 0.003 + 0.004                                 # Pi PCB underside (on standoffs)
    blk(P.pcb_g, 0, 85, 0, 56, 0, 1.4, h)
    zp += 0.0014
    for u, v in ((3.5, 3.5), (61.5, 3.5), (3.5, 52.5), (61.5, 52.5)):
        b.cyl(P.brass, (PI_X0 + u / 1000, PI_Y0 + v / 1000, zp - 0.0014 - 0.002), 0.0022, 0.004, seg=6, smooth=False)
        b.cyl(P.chrome, (PI_X0 + u / 1000, PI_Y0 + v / 1000, zp + 0.0004), 0.0022, 0.0008, seg=8)
    # port end (-X): Ethernet and two stacked USB pairs, with their openings
    for v0, v1, top, hole in ((2.0, 18.0, 13.5, P.pcb_k), (21.0, 34.5, 16.0, P.pcb_b), (38.0, 51.5, 16.0, P.pcb_k)):
        blk(P.chrome, -3.0, 18.0, v0, v1, 0, top, h)
        if top > 14:
            for zz in (2.0, 9.5):
                blk(hole, -3.2, -2.6, v0 + 1.5, v1 - 1.5, zz, zz + 5.0)
        else:
            blk(hole, -3.2, -2.6, v0 + 3.0, v1 - 3.0, 2.0, 10.0)
    blk(P.chrome, 41.0, 56.0, 21.0, 36.0, 0, 2.6, h)                   # SoC heat spreader
    blk(P.black, 26.0, 37.0, 22.0, 36.0, 0, 1.2)                        # RAM
    blk(P.black, 62.0, 70.0, 25.0, 33.0, 0, 1.0)                        # USB controller
    # GPIO header along the front edge, pins on top
    blk(P.black, 27.0, 78.0, 1.0, 6.0, 0, 2.5, h)
    blk(P.chrome, 27.6, 77.4, 1.6, 5.4, 2.5, 8.0)
    # side ports on the back edge: USB-C, two micro-HDMI, audio
    for u0, u1, t in ((74.0, 83.0, 3.2), (59.0, 66.0, 3.0), (46.0, 53.0, 3.0)):
        blk(P.chrome, u0, u1, 50.0, 57.5, 0, t)
    b.cyl(P.black, (PI_X0 + 0.031, PI_Y0 + 0.0535, zp + 0.003), 0.003, 0.006, rot=(90, 0, 0), seg=10)
    # camera (CSI) connector; ribbon runs from it across the board to the camera at the front
    blk(P.black, 42.0, 64.0, 44.0, 47.0, 0, 5.0)
    blk(P.white, 42.5, 63.5, 44.6, 46.4, 5.0, 5.6)
    for k in range(3):                                                  # silkscreen
        blk(P.white, 8.0, 20.0 - 3 * k, 40.0 + 2.2 * k, 41.0 + 2.2 * k, 0, 0.1)
    return zp


def build():
    rnd = random.Random(11)
    b = G.Builder()
    h = G.Builder()          # bevelled blocks
    # ---- base, posts with T-slot grooves, corner brackets, caps; steel cable and eye bolts
    h.boxb(P.black, -0.145, 0.145, -0.080, 0.080, 0.0, ZB)
    for sx in (-1, 1):
        x = sx * QX
        _extrusion(b, x, ZB, ZCAB + 0.012)
        b.boxb(P.black, x - 0.0085, x + 0.0085, -0.0085, 0.0085, ZCAB + 0.012, ZCAB + 0.017)
        for bx, by, sxx, syy in ((-sx * 0.0135, 0, 0.012, 0.014), (0, 0.0135, 0.014, 0.012), (0, -0.0135, 0.014, 0.012)):
            b.box(P.chrome, (x + bx, by, ZB + 0.007), (sxx, syy, 0.014))
        e = Vector((x - sx * 0.0075, 0, ZCAB))
        b.cyl(P.chrome, (e.x - sx * 0.003, 0, ZCAB), 0.0018, 0.008, rot=(0, 90, 0), seg=8)
        b.lathe(P.chrome, [(0.0028, -0.0008), (0.0040, -0.0008), (0.0040, 0.0008), (0.0028, 0.0008)], seg=10, closed=True,
                M=Matrix.Translation((e.x - sx * 0.0095, 0, ZCAB)) @ Matrix.Rotation(math.radians(90), 4, "X"))
    b.tube(P.chrome, [(-QX + 0.010, 0, ZCAB), (QX - 0.010, 0, ZCAB)], 0.0011, seg=6, smooth_pts=False)
    # ---- trolley: two grooved pulleys on the cable between side plates, bridle to the tray
    wz = ZCAB + 0.0011 + 0.0062
    for dx in (-0.016, 0.016):
        b.lathe(P.chrome, [(0, -0.0032), (0.0072, -0.0032), (0.0078, -0.0025), (0.0062, 0.0), (0.0078, 0.0025),
                           (0.0072, 0.0032), (0, 0.0032)], seg=14,
                M=Matrix.Translation((TX + dx, 0, wz)) @ Matrix.Rotation(math.radians(90), 4, "X"))
        b.cyl(P.chrome, (TX + dx, 0, wz), 0.0016, 0.016, rot=(90, 0, 0), seg=6)
    for sy in (-1, 1):
        h.boxb(P.black, TX - 0.027, TX + 0.027, min(sy * 0.0042, sy * 0.0072), max(sy * 0.0042, sy * 0.0072),
               wz - 0.020, wz + 0.004)
    h.boxb(P.black, TX - 0.012, TX + 0.012, -0.0072, 0.0072, wz - 0.026, wz - 0.020)
    for ex in (-0.057, 0.057):
        for ey in (-0.0335, 0.0335):
            b.tube(P.chrome, [(TX + ex * 0.2, ey * 0.15, wz - 0.025), (TX + ex, ey, TZ0 + 0.003)], 0.0010, seg=6,
                   smooth_pts=False)
    # ---- pod: tray, Pi, GPS, power bank, camera on the front bracket
    tx0, tx1, ty0, ty1 = TX - 0.0625, TX + 0.0625, -0.0375, 0.0375
    h.boxb(P.white, tx0, tx1, ty0, ty1, TZ0, TZ0 + 0.003)
    for ex in (-0.057, 0.057):
        for ey in (-0.0335, 0.0335):
            b.cyl(P.chrome, (TX + ex, ey, TZ0 + 0.0038), 0.0022, 0.0016, seg=8)
    zp = _pi(b, h)
    gx0 = PI_X0 + 0.0905
    h.boxb(P.pcb_b, gx0, gx0 + 0.027, -0.0185, 0.0185, TZ0 + 0.003, TZ0 + 0.0046)                 # GPS board
    h.boxb(P.cream, gx0 + 0.001, gx0 + 0.026, -0.0125, 0.0125, TZ0 + 0.0046, TZ0 + 0.0086)        # patch antenna
    b.cyl(P.chrome, (gx0 + 0.0135, 0.0, TZ0 + 0.0089), 0.0042, 0.0006, seg=12)
    b.boxb(P.black, gx0 + 0.008, gx0 + 0.019, -0.0180, -0.0150, TZ0 + 0.0046, TZ0 + 0.0066)
    h.boxb(P.black, tx0 + 0.008, tx1 - 0.008, ty0 + 0.006, ty1 - 0.006, TZ0 - 0.016, TZ0)       # power bank
    b.boxb(P.ember, tx0 + 0.020, tx0 + 0.050, ty0 + 0.0058, ty0 + 0.0062, TZ0 - 0.012, TZ0 - 0.004)
    cx, cy = -0.040, ty0 - 0.010                                       # camera: bracket + module, lens down
    b.boxb(P.white, cx - 0.014, cx + 0.014, ty0 - 0.020, ty0 + 0.004, TZ0, TZ0 + 0.003)
    b.boxb(P.pcb_g, cx - 0.0125, cx + 0.0125, cy - 0.012, cy + 0.012, TZ0 + 0.003, TZ0 + 0.004)
    b.boxb(P.black, cx - 0.004, cx + 0.004, cy - 0.004, cy + 0.004, TZ0 - 0.006, TZ0)
    b.cyl(P.black, (cx, cy, TZ0 - 0.0085), 0.0032, 0.005, seg=12)
    b.cyl(P.pcb_k, (cx, cy, TZ0 - 0.0112), 0.0022, 0.0006, seg=10)
    b.boxb(P.black, cx - 0.0105, cx + 0.0105, cy + 0.0085, cy + 0.0115, TZ0 + 0.004, TZ0 + 0.0065)  # connector
    rib = [(cx, cy + 0.010, TZ0 + 0.0068), (cx, cy + 0.020, TZ0 + 0.012), (cx + 0.004, PI_Y0 + 0.012, zp + 0.012),
           (PI_X0 + 0.053, PI_Y0 + 0.030, zp + 0.010), (PI_X0 + 0.053, PI_Y0 + 0.0455, zp + 0.0058)]
    b.ribbon(P.white, rib, 0.016, normal=(0, 0, 1), thickness=0.0006)
    # ---- terracotta pot on its saucer, soil, sapling
    Mp = Matrix.Translation((PX, 0, 0))
    b.lathe(P.terracotta, [(0, ZB), (0.059, ZB), (0.066, ZB + 0.010), (0.062, ZB + 0.010), (0.056, ZB + 0.004),
                           (0, ZB + 0.004)], seg=28, M=Mp)
    zp0, zr = ZB + 0.004, 0.118
    b.lathe(P.terracotta, [(0, zp0), (0.048, zp0), (0.058, zr - 0.020), (0.0665, zr - 0.018), (0.0665, zr),
                           (0.0630, zr + 0.002), (0.0590, zr), (0.0575, zr - 0.010), (0, zr - 0.010)], seg=28, M=Mp)
    b.cyl(P.soil, (PX, 0, zr - 0.010), 0.0578, 0.002, seg=24)
    for k in range(5):                                                                            # pebbles
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0.02, 0.048)
        b.ell(P.lightgrey if k % 2 else P.kraft, (PX + r * math.cos(a), r * math.sin(a), zr - 0.009),
              (0.0042, 0.0032, 0.0022), rot=(0, 0, rnd.uniform(0, 180)), seg=8, rings=4)
    zs = zr - 0.009
    trunk = [(PX, 0.0, zs), (PX + 0.002, 0.001, zs + 0.028), (PX - 0.002, 0.003, zs + 0.052), (PX + 0.001, 0.0, zs + 0.070)]
    b.tube(P.walnut_dark, trunk, 0.0034, seg=6, n=3)
    branches = []
    for k, (a, z0, ln, lift) in enumerate(((20, 0.026, 0.044, 0.018), (140, 0.034, 0.042, 0.022), (255, 0.042, 0.040, 0.020),
                                         (330, 0.052, 0.034, 0.016), (80, 0.058, 0.032, 0.018))):
        ar = math.radians(a)
        p0 = Vector((PX, 0.001, zs + z0))
        p1 = p0 + Vector((math.cos(ar) * ln, math.sin(ar) * ln * 0.85, lift))
        b.tube(P.walnut_dark, [tuple(p0), tuple((p0 + p1) / 2 + Vector((0, 0, 0.005))), tuple(p1)], 0.0018, seg=5, n=2)
        branches.append((p0, p1, ar))
    tips = [(Vector(trunk[-1]), math.radians(rnd.uniform(0, 360)))] + [(p1, ar) for _, p1, ar in branches]
    k = 0
    for tip, ar in tips:                                                                          # leaf clusters
        nl = 6 if k else 7
        for j in range(nl):
            a = ar + math.radians(-100 + 200 * j / (nl - 1) + rnd.uniform(-10, 10))
            d = Vector((math.cos(a), math.sin(a) * 0.9, rnd.uniform(0.10, 0.45)))
            n = Vector((0, 0, 1)) - d.normalized() * d.normalized().z
            _leaf(b, tip + Vector((0, 0, -0.002)), d, n.normalized(), rnd.uniform(0.034, 0.046),
                  rnd.uniform(0.015, 0.020), P.leaf if (k + j) % 2 else P.leaf2, droop=0.30)
        k += 1
    for p0, p1, ar in branches[:4]:                                                               # leaves along branches
        m = (p0 + p1) / 2 + Vector((0, 0, 0.004))
        for s_ in (-1, 1):
            a = ar + s_ * math.radians(70)
            d = Vector((math.cos(a), math.sin(a) * 0.9, 0.25))
            n = (Vector((0, 0, 1)) - d.normalized() * d.normalized().z).normalized()
            _leaf(b, m, d, n, 0.032, 0.015, P.leaf2 if s_ > 0 else P.leaf, droop=0.28)
    # ---- SIH lanyard over the cable by the right post: blue strap both sides, card in front
    lx = 0.086
    for sy, dy in ((-1, 0.0), (1, 0.0)):
        pts = [(lx, 0.0, ZCAB + 0.0016), (lx + 0.002 * sy, sy * 0.006, ZCAB - 0.010), (lx + 0.003, sy * 0.010, ZCAB - 0.060),
               (lx + 0.004, -0.009 if sy < 0 else 0.004, 0.150), (lx + 0.004, -0.011, 0.128)]
        b.ribbon(P.pcb_b, pts, 0.010, normal=(0, 1, 0), thickness=0.0008)
    b.boxb(P.chrome, lx + 0.001, lx + 0.007, -0.0135, -0.0095, 0.118, 0.129)                     # clip
    b.boxb(P.lightgrey, lx - 0.024, lx + 0.032, -0.0140, -0.0120, 0.040, 0.120)                  # card holder
    b.boxb(P.white, lx - 0.022, lx + 0.030, -0.0146, -0.0140, 0.042, 0.117)                      # card
    b.boxb(P.pcb_b, lx - 0.022, lx + 0.030, -0.0150, -0.0144, 0.100, 0.117)
    b.boxb(P.ember, lx - 0.022, lx + 0.030, -0.0150, -0.0144, 0.042, 0.047)
    b.boxb(P.lightgrey, lx - 0.016, lx + 0.000, -0.0150, -0.0144, 0.060, 0.090)                  # photo
    for i, (x0, x1) in enumerate(((0.004, 0.026), (0.004, 0.020), (0.004, 0.024))):
        b.boxb(P.ink, lx + x0, lx + x1, -0.0150, -0.0144, 0.084 - i * 0.008, 0.087 - i * 0.008)
    for i, x0 in enumerate((-0.016, -0.005, 0.006)):                                              # 'SIH'
        b.boxb(P.white, lx + x0, lx + x0 + 0.008, -0.0154, -0.0148, 0.104, 0.113)
    fine = b.finish("hydro_rig_fine")
    hard = h.finish("hydro_rig_hard", bevel=0.0008, bevel_seg=1)
    ob = G.join([hard, fine], "hydro_rig")
    PR.baked(ob, SPEC)
    lb = G.Builder()
    lb.ell(mat.led("pi_green", "#38e070", strength=6.0), (PI_X0 + 0.0815, PI_Y0 + 0.0012, zp + 0.0010),
           (0.0012, 0.0012, 0.0010), seg=8, rings=5)
    led = lb.finish("hydro_rig_led")
    PR.live(led, SPEC)
    G.parent(led, ob)
    return [ob, led]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
