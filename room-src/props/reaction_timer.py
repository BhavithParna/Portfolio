"""Reaction timer: clear acrylic sandwich (top and bottom plates on brass hex standoffs, a front
plate with a window for the LCD; back and sides open) with frosted laser-cut edges. Inside: an
Arduino Uno on nylon standoffs (DIP ATmega in its socket, USB-B, DC jack, headers, crystal,
caps, reset button, silkscreen), a 16x2 LCD module screwed behind the front window (green PCB,
black bezel, I2C backpack with a blue trimmer), a mini breadboard with a resistor, loopy
dupont jumper wires, a 30 mm arcade button through the top plate (bezel, lock nut and
microswitch visible underneath) and a 5 mm LED through the front plate beside the LCD
(engine: src/room/props/reaction-timer).

Contract parts: reaction_timer__button (pivot; the engine moves it 2 mm down along its local up
axis), reaction_timer__led (live, exported unlit), screen 'timer_lcd' (0.064 x 0.017 quad).
Reference: room-src/ref/reaction-timer.webp, breadboard-lcd.webp. The browser draws acrylic at
10 % opacity, so the frosted plate edges, standoffs and screw heads carry the enclosure."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Matrix, Vector  # noqa: E402

from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="reaction_timer", size=(0.165, 0.10, 0.078), tris=7000, lm_density=3.0, atlas="props",
            parts=("reaction_timer__button", "reaction_timer__led"))
W, D, T = 0.16, 0.09, 0.003        # plates
Z0 = 0.0025                        # bottom plate underside (rubber feet below)
ZB = Z0 + T                        # bottom plate top
ZT = 0.058                         # top plate underside
ZTT = ZT + T                       # top plate top
YF = -D / 2                        # front plate front face
EDGE = 0.0007                      # frosted edge strip width
LX, ZC = -0.012, 0.0315            # LCD centre (x, z)
BX, BY = 0.045, -0.002             # arcade button centre
LEDX, LEDZ = 0.040, ZC + 0.0045    # LED through the front plate
UX, UY, UZ = -0.0660, -0.0190, ZB + 0.003   # Arduino Uno: left-front corner, PCB underside
BBX, BBY = 0.0155, 0.0010          # breadboard left-front corner


def _along(d):
    """Rotation matrix taking +Z to direction d."""
    return Vector(d).normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()


def _dupont(b, at, d, c=P.black, L=0.0068):
    """A dupont housing whose mating end sits at `at`, body extending along d. Returns the
    point where its wire leaves."""
    d = Vector(d).normalized()
    b.box(c, (0, 0, 0), (0.0026, 0.0026, L), M=Matrix.Translation(Vector(at) + d * (L / 2)) @ _along(d))
    return Vector(at) + d * L


def _wire(b, c, pts, r=0.00068):
    b.tube(c, [tuple(p) for p in pts], r, seg=5, n=3)


def _u(u, v, z=0.0):
    """Uno board coordinates (mm from its left-front corner and above the PCB top) -> local."""
    return (UX + u / 1000, UY + v / 1000, UZ + 0.0016 + z / 1000)


def _uno(h, b):
    pb, k = P.pcb_b, P.black
    h.boxb(pb, UX, UX + 0.0686, UY, UY + 0.0534, UZ, UZ + 0.0016)
    zt = UZ + 0.0016
    # nylon standoffs + screw heads at the four holes
    for u, v in ((14.0, 2.5), (15.3, 50.7), (66.1, 7.6), (66.1, 35.5)):
        x, y, _ = _u(u, v)
        b.cyl(P.white, (x, y, (ZB + UZ) / 2), 0.0022, UZ - ZB, seg=8)
        b.cyl(P.chrome, (x, y, zt + 0.0006), 0.0024, 0.0012, seg=10)

    def blk(c, u0, u1, v0, v1, z0, z1, bb=b):
        bb.boxb(c, UX + u0 / 1000, UX + u1 / 1000, UY + v0 / 1000, UY + v1 / 1000, zt + z0 / 1000, zt + z1 / 1000)
    # female headers: digital (10 + 8) along the back edge, power (8) + analog (6) along the front
    blk(k, 17.3, 42.7, 47.8, 50.4, 0, 8.5, h)
    blk(k, 44.5, 64.8, 47.8, 50.4, 0, 8.5, h)
    blk(k, 27.4, 47.7, 1.0, 3.6, 0, 8.5, h)
    blk(k, 50.0, 65.2, 1.0, 3.6, 0, 8.5, h)
    for u0, u1, v in ((17.3, 42.7, 49.1), (44.5, 64.8, 49.1), (27.4, 47.7, 2.3), (50.0, 65.2, 2.3)):
        blk(P.pcb_k, u0 + 0.6, u1 - 0.6, v - 0.45, v + 0.45, 8.5, 8.62)          # hole row
    for u0, u1, v in ((18, 64, 45.6), (28, 65, 5.0)):
        blk(P.white, u0, u1, v - 0.35, v + 0.35, 0, 0.08)                         # pin labels
    # USB-B (sticks out past the left edge) and the DC barrel jack
    blk(P.chrome, -6.2, 9.8, 31.0, 43.0, 0, 10.9, h)
    blk(P.pcb_k, -6.3, -5.0, 33.5, 40.5, 2.2, 8.6)
    blk(k, -1.8, 12.0, 2.5, 11.5, 0, 10.9, h)
    b.cyl(P.pcb_k, (UX - 0.0019, UY + 0.007, zt + 0.0062), 0.0028, 0.0006, rot=(0, 90, 0), seg=10)
    # ATmega328 in a DIP-28 socket with its legs
    blk(k, 29.0, 66.0, 7.0, 17.5, 0, 2.6, h)
    blk(P.pcb_k, 30.0, 65.0, 8.6, 15.9, 2.6, 5.4, h)
    b.cyl(P.grey, (UX + 0.0315, UY + 0.0123, zt + 0.0054), 0.0012, 0.0002, seg=8)  # pin-1 notch
    for i in range(14):
        u = 31.4 + i * 2.54
        for v0, v1 in ((7.9, 8.6), (15.9, 16.6)):
            blk(P.chrome, u - 0.35, u + 0.35, v0, v1, 2.0, 4.6)
    # 16U2, crystal, two aluminium caps, regulator, reset button, ICSP, status LEDs, silkscreen
    blk(P.pcb_k, 13.5, 19.5, 33.0, 39.0, 0, 1.0)
    x, y, _ = _u(24.5, 22.0)
    b.cyl(P.chrome, (x, y, zt + 0.0018), 0.0021, 0.0036, seg=12)
    b.box(P.chrome, (x, y, zt + 0.0018), (0.0062, 0.0042, 0.0036))
    for u, v in ((17.0, 6.0), (23.0, 6.0)):
        x, y, _ = _u(u, v)
        b.cyl(P.chrome, (x, y, zt + 0.0029), 0.0028, 0.0058, seg=10)
        b.cyl(P.pcb_k, (x, y, zt + 0.0059), 0.0021, 0.0003, seg=10)
    blk(k, 12.5, 18.0, 13.0, 17.0, 0, 1.6)
    blk(P.chrome, 2.6, 8.6, 44.8, 50.8, 0, 1.5)
    x, y, _ = _u(5.6, 47.8)
    b.cyl(P.ember, (x, y, zt + 0.0022), 0.0016, 0.0016, seg=10)
    blk(k, 60.8, 66.0, 23.8, 31.4, 0, 2.5)
    blk(P.chrome, 61.4, 65.4, 24.4, 30.8, 2.5, 8.2)
    for i, c in enumerate((P.ember, P.note_y, P.note_y, P.pcb_g)):
        blk(c, 25.5 + i * 2.6, 26.9 + i * 2.6, 38.5, 39.8, 0, 0.7)
    for i, (u0, u1) in enumerate(((38, 58), (40, 54), (38, 50))):
        blk(P.white, u0, u1, 24.0 + i * 2.6, 25.1 + i * 2.6, 0, 0.08)
    b.cyl(P.white, _u(55.5, 34.0, 0.04), 0.0042, 0.0001, seg=16)
    b.cyl(pb, _u(55.5, 34.0, 0.06), 0.0032, 0.0001, seg=16)


def _breadboard(h, b):
    x0, y0, z1 = BBX, BBY, ZB + 0.0085
    h.boxb(P.white, x0, x0 + 0.0465, y0, y0 + 0.0345, ZB, z1)
    for j in range(10):
        y = y0 + 0.0042 + j * 0.00254 + (0.0044 if j >= 5 else 0.0)
        b.boxb(P.lightgrey, x0 + 0.0022, x0 + 0.0443, y - 0.0005, y + 0.0005, z1 - 0.0002, z1 + 0.00012)
    yc = y0 + 0.0345 / 2
    b.boxb(P.lightgrey, x0 + 0.001, x0 + 0.0455, yc - 0.0011, yc + 0.0011, z1 - 0.0004, z1 + 0.00008)
    # 220R resistor bridging the channel
    rx, ry = x0 + 0.030, yc
    b.cyl(P.cream, (rx, ry, z1 + 0.0032), 0.0011, 0.0062, rot=(90, 0, 0), seg=6)
    for dy, c in ((-0.0018, P.lead), (-0.0006, P.lead), (0.0006, P.lead), (0.0019, P.brass)):
        b.cyl(c, (rx, ry + dy, z1 + 0.0032), 0.00118, 0.0006, rot=(90, 0, 0), seg=6)
    for s in (-1, 1):
        b.tube(P.chrome, [(rx, ry + s * 0.0031, z1 + 0.0032), (rx, ry + s * 0.0047, z1 + 0.0030),
                          (rx, ry + s * 0.0058, z1 + 0.0012), (rx, ry + s * 0.0060, z1 - 0.0003)],
               0.00028, seg=4, n=2)
    return z1


def build():
    h = G.Builder()      # bevelled: boards, bezel, breadboard, big blocks
    b = G.Builder()      # small parts, unbevelled
    # ---- frosted acrylic edges (the plates themselves are live glass, below)
    for z0 in (Z0, ZT):
        for s in (-1, 1):
            b.box(P.white, (0, s * (D / 2 - EDGE / 2), z0 + T / 2), (W, EDGE, T))
            b.box(P.white, (s * (W / 2 - EDGE / 2), 0, z0 + T / 2), (EDGE, D - 2 * EDGE, T))
    for s in (-1, 1):
        b.box(P.white, (s * (W / 2 - EDGE / 2), YF + T / 2, (ZB + ZT) / 2), (EDGE, T, ZT - ZB))
    # ---- rubber feet, brass hex standoffs, pan-head screws on top
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * 0.0715, sy * 0.0365
            b.lathe(P.rubber, [(0, 0), (0.0048, 0), (0.0052, 0.0012), (0.0046, Z0), (0, Z0)], seg=10,
                    M=Matrix.Translation((x, y, 0)))
            b.cyl(P.brass, (x, y, (ZB + ZT) / 2), 0.0029, ZT - ZB, seg=6, smooth=False)
            b.cyl(P.brass, (x, y, (ZB + ZT) / 2), 0.00305, 0.0012, seg=6, smooth=False)   # coupler joint
            b.lathe(P.chrome, [(0.0029, ZTT), (0.0029, ZTT + 0.0006), (0.0022, ZTT + 0.0016), (0, ZTT + 0.0019)],
                    seg=10, M=Matrix.Translation((x, y, 0)))
            b.boxb(P.grey, x - 0.0016, x + 0.0016, y - 0.00025, y + 0.00025, ZTT + 0.0015, ZTT + 0.00195)
    # ---- Arduino Uno
    _uno(h, b)
    # ---- breadboard
    zbb = _breadboard(h, b)
    # ---- 16x2 LCD behind the front window: green PCB, black bezel, dark glass, I2C backpack
    py0, py1 = YF + T + 0.0014, YF + T + 0.0030           # PCB faces
    h.boxb(P.pcb_g, LX - 0.040, LX + 0.040, py0, py1, ZC - 0.018, ZC + 0.018)
    by0 = YF - 0.0003                                      # bezel front (proud of the plate)
    h.boxb(P.black, LX - 0.0355, LX + 0.0355, by0, py0, ZC + 0.0093, ZC + 0.012)
    h.boxb(P.black, LX - 0.0355, LX + 0.0355, by0, py0, ZC - 0.012, ZC - 0.0093)
    h.boxb(P.black, LX - 0.0355, LX - 0.0328, by0, py0, ZC - 0.0093, ZC + 0.0093)
    h.boxb(P.black, LX + 0.0328, LX + 0.0355, by0, py0, ZC - 0.0093, ZC + 0.0093)
    b.boxb(P.lcd_off, LX - 0.0328, LX + 0.0328, YF + 0.0006, py0, ZC - 0.0093, ZC + 0.0093)
    for sx in (-1, 1):                                     # mounting screws through the front plate
        for sz in (-1, 1):
            x, z = LX + sx * 0.0375, ZC + sz * 0.0155
            b.cyl(P.chrome, (x, YF - 0.0006, z), 0.0024, 0.0012, rot=(90, 0, 0), seg=10)
            b.boxb(P.grey, x - 0.0015, x + 0.0015, YF - 0.00125, YF - 0.0011, z - 0.00025, z + 0.00025)
            b.cyl(P.brass, (x, (YF + T + py0) / 2, z), 0.0022, py0 - YF - T, rot=(90, 0, 0), seg=6, smooth=False)
    b.boxb(P.black, LX - 0.0365, LX - 0.0365 + 0.0406, py1, py1 + 0.0025, ZC + 0.0148, ZC + 0.0172)  # 16-pin header
    bk0 = py1 + 0.0025                                     # I2C backpack on the header
    h.boxb(P.pcb_k, LX - 0.037, LX + 0.005, bk0, bk0 + 0.0016, ZC - 0.004, ZC + 0.0155)
    b.boxb(P.pcb_b, LX - 0.022, LX - 0.0125, bk0 + 0.0016, bk0 + 0.0066, ZC + 0.002, ZC + 0.0115)   # trimmer
    b.cyl(P.white, (LX - 0.01725, bk0 + 0.0068, ZC + 0.00675), 0.0022, 0.0006, rot=(90, 0, 0), seg=10)
    b.boxb(P.black, LX - 0.008, LX + 0.002, bk0 + 0.0016, bk0 + 0.0034, ZC - 0.002, ZC + 0.006)    # PCF8574
    b.boxb(P.black, LX - 0.0395, LX - 0.037, bk0, bk0 + 0.0026, ZC - 0.0035, ZC + 0.0067)          # 4-pin header
    # ---- arcade button: bezel on the top plate; nut, housing and microswitch underneath
    MB = Matrix.Translation((BX, BY, 0))
    h.lathe(P.black, [(0.0121, ZTT + 0.0019), (0.0121, ZTT), (0.0166, ZTT), (0.0166, ZTT + 0.0011),
                      (0.0156, ZTT + 0.0029), (0.0128, ZTT + 0.0031)], seg=28, M=MB, closed=True)
    b.cyl(P.black, (BX, BY, ZTT + 0.0002), 0.0121, 0.0004, seg=20)
    b.cyl(P.black, (BX, BY, ZT - 0.0095), 0.0118, 0.019, seg=16)                  # threaded housing
    b.cyl(P.grey, (BX, BY, ZT - 0.0025), 0.0158, 0.005, seg=10, smooth=False)     # lock nut
    b.boxb(P.black, BX - 0.0100, BX + 0.0100, BY - 0.0033, BY + 0.0033, ZT - 0.0285, ZT - 0.0185)  # microswitch
    for i, dx in enumerate((-0.0068, 0.0, 0.0068)):
        b.boxb(P.chrome, BX + dx - 0.0012, BX + dx + 0.0012, BY - 0.0003, BY + 0.0003, ZT - 0.0325, ZT - 0.0285)
    # ---- LED: flange behind the front plate (the live dome is reaction_timer__led), short legs
    for s, c in ((-1, P.black), (1, P.lead)):
        lx = LEDX + s * 0.00127
        b.tube(P.chrome, [(lx, YF + T + 0.0012, LEDZ), (lx, YF + T + 0.004, LEDZ - 0.0005),
                          (lx, YF + T + 0.0075, LEDZ - 0.002)], 0.00028, seg=4, n=2)
        end = _dupont(b, (lx + s * 0.0004, YF + T + 0.0072, LEDZ - 0.0021), (s * 0.15, 0.6, -0.78), c=P.black)
        _wire(b, c, [end, end + Vector((s * 0.002, 0.004, -0.006)), (LEDX + s * 0.004 - 0.008, -0.004, zbb + 0.006),
                     (BBX + 0.024 + s * 0.0013, BBY + 0.0048, zbb + 0.009), (BBX + 0.024 + s * 0.0013, BBY + 0.0048, zbb + 0.002)])
        _dupont(b, (BBX + 0.024 + s * 0.0013, BBY + 0.0048, zbb - 0.0005), (0, 0, 1), c=P.black)

    # ---- jumper wires (dupont plugs at both ends), loopy like the reference
    def plug_uno(u, v):
        return _dupont(b, _u(u, v, 8.5), (0, 0, 1))

    def plug_bb(col, row):
        x = BBX + 0.0043 + col * 0.00254
        y = BBY + 0.0042 + row * 0.00254 + (0.0044 if row >= 5 else 0.0)
        return _dupont(b, (x, y, zbb - 0.0005), (0, 0, 1))
    hdr = [Vector((LX - 0.0395, bk0 + 0.0013, ZC - 0.0022 + i * 0.00254)) for i in range(4)]
    lcd_runs = [   # (colour, uno pin (u, v), arch height)
        (P.black, (32.5, 2.3), 0.050), (P.red, (35.0, 2.3), 0.047),
        (P.pcb_b, (60.0, 2.3), 0.042), (P.note_y, (62.6, 2.3), 0.039)]
    for i, (c, (u, v), top) in enumerate(lcd_runs):
        e0 = _dupont(b, hdr[i], (-1, 0.15, 0.1))
        e1 = plug_uno(u, v)
        x1, y1, z1 = e1
        _wire(b, c, [e0, e0 + Vector((-0.004, 0.002, 0.002)), (LX - 0.050 + i * 0.002, -0.026, top - 0.012),
                     (x1 - 0.004, y1 - 0.012 + i * 0.002, top), (x1, y1, z1 + 0.008), e1])
    runs = [   # (colour, start uno (u, v), end breadboard (col, row), arch)
        (P.ember, (38.0, 49.1), (2, 1), 0.052), (P.red, (40.4, 2.3), (0, 0), 0.040),
        (P.black, (42.9, 2.3), (0, 9), 0.036), (P.pcb_g, (61.0, 49.1), (14, 7), 0.049)]
    for c, (u, v), (col, row), top in runs:
        e0, e1 = plug_uno(u, v), plug_bb(col, row)
        m = (e0 + e1) / 2
        _wire(b, c, [e0, e0 + Vector((0, 0, 0.007)), (m.x, m.y + 0.008, top), e1 + Vector((0, 0.004, 0.009)), e1])
    for i, (c, col, row) in enumerate(((P.ember, 16, 3), (P.black, 13, 8))):   # microswitch tabs -> breadboard
        t0 = Vector((BX - 0.0068 + i * 0.0136, BY, ZT - 0.0325))
        e1 = plug_bb(col, row)
        _wire(b, c, [t0, t0 + Vector((0, 0.002, -0.004)), (e1.x + 0.006, e1.y - 0.004, zbb + 0.016),
                     e1 + Vector((0, 0, 0.006)), e1], r=0.0006)
    body_fine = b.finish("reaction_timer_fine")
    body_hard = h.finish("reaction_timer_hard", bevel=0.0005, bevel_seg=1)
    body = G.join([body_hard, body_fine], "reaction_timer")
    PR.baked(body, SPEC)

    # ---- acrylic: live glass plates (inside the frosted edges) and the windowed front plate
    a = G.Builder()
    acr = mat.glass("acrylic", tint="#f4f6f6", roughness=0.04)
    for z0 in (Z0, ZT):
        a.box(acr, (0, 0, z0 + T / 2), (W - 2 * EDGE, D - 2 * EDGE, T))
    wx0, wx1, wz0, wz1 = LX - 0.0356, LX + 0.0356, ZC - 0.0121, ZC + 0.0121
    a.boxb(acr, -W / 2 + EDGE, W / 2 - EDGE, YF, YF + T, ZB, wz0)
    a.boxb(acr, -W / 2 + EDGE, W / 2 - EDGE, YF, YF + T, wz1, ZT)
    a.boxb(acr, -W / 2 + EDGE, wx0, YF, YF + T, wz0, wz1)
    a.boxb(acr, wx1, W / 2 - EDGE, YF, YF + T, wz0, wz1)
    plates = a.finish("reaction_timer_acrylic")
    PR.live(plates, SPEC)
    G.parent(plates, body)

    lcd = G.screen_quad("reaction_timer_lcd", 0.064, 0.017, mat.screen("timer_lcd"), at=(LX, YF + 0.0004, ZC))
    PR.live(lcd, SPEC, screen="timer_lcd")
    G.parent(lcd, body)

    lb = G.Builder()   # 5 mm LED pointing out of the front (-Y): flange, body, dome
    lb.lathe(mat.led_off("timer_led"), [(0, 0), (0.0029, 0), (0.0029, 0.0011), (0.0025, 0.0011), (0.0025, 0.0058),
                                        (0.0022, 0.0071), (0.0013, 0.0080), (0, 0.0083)], seg=14,
             M=G.TRS((LEDX, YF + T + 0.0011, LEDZ), (90, 0, 0)))
    led = lb.finish("reaction_timer__led")
    PR.live(led, SPEC)
    G.parent(led, body)

    z_cap = ZTT + 0.0006
    piv = G.empty("reaction_timer__button", (BX, BY, z_cap))
    PR.node(piv, SPEC)
    bb = G.Builder()
    bb.lathe(P.red, [(0, -0.0003), (0.0116, -0.0003), (0.0116, 0.0072), (0.0110, 0.0089), (0.0088, 0.0100),
                     (0.0048, 0.0107), (0, 0.0109)], seg=28, M=Matrix.Translation((BX, BY, z_cap)))
    btn = bb.finish("reaction_timer_button_cap")
    PR.baked(btn, SPEC)
    G.parent(btn, piv)
    G.parent(piv, body)
    return [body, plates, lcd, led, piv, btn]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
