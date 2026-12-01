"""Set dressing: everything on and around the desk that is not an inventory prop (no `prop`
tag, not pickable). Seeded, so a rebuild gives the same scatter. Light-mapped in the
'furniture' atlas. Positions: layout.DRESSING / layout.NOTES; a few pieces that must meet the
room (meter leads, cables) are drawn in room coordinates.

    blender -b -P room-src/props/dressing.py     # turntable of the whole dressing set
"""
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mathutils import Vector  # noqa: E402

import layout as LY  # noqa: E402
from lib import common as C, geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="dressing", size=None, tris=60000, lm_density=1.5, atlas="furniture")
ATLAS = "furniture"


def _tag(o, d=1.5):
    C.tag(o, atlas=ATLAS, lm_density=d)
    return o


def keyboard():
    b = G.Builder()
    b.box(P.grey, (0, 0, 0.009), (0.36, 0.13, 0.018), r=(-3, 0, 0))
    for r in range(5):
        for c in range(14):
            w = 0.021 if not (r == 0 and 4 <= c <= 9) else 0.0
            if w == 0.0:
                continue
            b.box(P.black, (-0.162 + c * 0.025, -0.045 + r * 0.023, 0.0195 + r * 0.0012), (0.021, 0.019, 0.006))
    b.box(P.black, (-0.01, -0.045, 0.0195), (0.145, 0.019, 0.006))                       # space bar
    return b.finish("dressing_keyboard", bevel=0.0012, bevel_seg=1)


def mouse():
    b = G.Builder()
    b.ell(P.black, (0, 0, 0.0), (0.031, 0.05, 0.034), seg=20, rings=10, cut_below=0.0)
    b.box(P.grey, (0, -0.03, 0.03), (0.003, 0.03, 0.004))
    return b.finish("dressing_mouse")


def headphones():
    b = G.Builder()
    for sx in (-1, 1):
        b.cyl(P.black, (sx * 0.085, 0, 0.018), 0.045, 0.036, seg=24)
        b.cyl(P.fabric, (sx * 0.085, 0, 0.0375), 0.037, 0.004, seg=24)
    b.tube(P.black, [(-0.085, 0.04, 0.03), (-0.07, 0.12, 0.012), (0.0, 0.16, 0.009), (0.07, 0.12, 0.012), (0.085, 0.04, 0.03)],
           0.009, seg=8, flat=0.5)
    return b.finish("dressing_headphones")


def notebooks():
    """Three hardback notebooks. Look pass 2: in v1 the cream covers' sides faced the lamp from
    0.4 m and read as a glowing slab; now every cover is dark, the spines (local -x) face the
    lamp, and the page blocks sit recessed between the boards in a dull, used cream."""
    b = G.Builder()
    pages = G.paint("#b9ad92", "matte")
    for k, (col, rz) in enumerate(((G.paint("#2f4a3a", "satin"), 0), (P.kraft, 6), (P.black, -4))):
        M = G.TRS((k * 0.005, k * 0.004, k * 0.0148), (0, 0, rz))
        t = 0.0018
        b.box(col, (0, 0, t / 2), (0.15, 0.21, t), M=M)                                   # back board
        b.box(col, (0, 0, 0.0145 - t / 2), (0.15, 0.21, t), M=M)                          # front board
        b.box(col, (-0.0735, 0, 0.00725), (0.003, 0.21, 0.0145), M=M)                    # spine
        b.box(pages, (0.0015, 0, 0.00725), (0.143, 0.204, 0.0145 - 2 * t + 0.0002), M=M)
    b.box(P.ember, (0.03, -0.075, 0.0445), (0.006, 0.05, 0.0005), r=(0, 0, -4))        # bookmark ribbon
    return b.finish("dressing_notebooks", bevel=0.0012, bevel_seg=1)


def pen_pot():
    b = G.Builder()
    b.lathe(P.ceramic, [(0, 0), (0.038, 0), (0.038, 0.10), (0.034, 0.10), (0.034, 0.006), (0, 0.006)], seg=24)
    for i, (col, ax, ay) in enumerate(((P.black, 8, 4), (P.ember, -6, 10), (P.pcb_b, 3, -9), (P.note_y, -10, -4))):
        b.cyl(col, (0.008 * math.cos(i * 1.7), 0.008 * math.sin(i * 1.7), 0.08), 0.0045, 0.15, rot=(ax, ay, 0), seg=8)
    return b.finish("dressing_pen_pot")


def tape():
    """Masking tape on its card core (look pass 3: v2's black ring read as one more unexplained
    black puck on the desk)."""
    b = G.Builder()
    b.lathe(G.paint("#cdbf98", "matte"), [(0.0215, 0), (0.031, 0), (0.031, 0.019), (0.0215, 0.019)], seg=32, closed=True)
    b.lathe(P.kraft, [(0.019, 0), (0.0215, 0), (0.0215, 0.019), (0.019, 0.019)], seg=32, closed=True)
    return b.finish("dressing_tape", bevel=0.0008, bevel_seg=1)


def breadboard(name, rnd, lcd=False):
    b = G.Builder()
    b.box(P.white, (0, 0, 0.005), (0.165, 0.055, 0.01))
    b.box(P.lightgrey, (0, 0, 0.0102), (0.16, 0.004, 0.0004))
    wc = [P.ember, P.red, P.pcb_b, P.note_y, P.pcb_g, P.black, P.white]
    for i in range(7):
        x0 = rnd.uniform(-0.07, 0.07)
        x1 = x0 + rnd.uniform(-0.05, 0.05)
        y0 = rnd.choice((-0.02, 0.02))
        b.tube(wc[i % len(wc)], [(x0, y0, 0.010), ((x0 + x1) / 2, 0.0, 0.010 + rnd.uniform(0.012, 0.03)), (x1, -y0, 0.010)], 0.0009, seg=5)
    b.box(P.pcb_k, (rnd.uniform(-0.04, 0.04), 0, 0.013), (0.02, 0.008, 0.005))
    if lcd:
        b.box(P.pcb_g, (0.03, 0.0, 0.03), (0.08, 0.036, 0.002), r=(70, 0, 0))
        b.box(P.lcd_off, (0.03, -0.0012, 0.03), (0.064, 0.016, 0.0008), r=(70, 0, 0))
    return b.finish(name)


def multimeter():
    b = G.Builder()
    R = G.TRS((0, 0, 0), (-25, 0, 0))                # leans back on its tilt foot
    b.box(P.note_y, (0, 0, 0.09), (0.09, 0.04, 0.18), M=R)
    b.box(P.black, (0, -0.0205, 0.13), (0.07, 0.002, 0.04), M=R)
    b.box(P.lcd_off, (0, -0.0215, 0.13), (0.062, 0.001, 0.03), M=R)
    b.cyl(P.black, (0, -0.022, 0.07), 0.022, 0.006, rot=(90, 0, 0), seg=20, M=R)
    for x in (-0.025, 0.0, 0.025):
        b.cyl(P.black, (x, -0.021, 0.022), 0.004, 0.004, rot=(90, 0, 0), seg=10, M=R)
    return b.finish("dressing_multimeter", bevel=0.002, bevel_seg=1)


def solder():
    b = G.Builder()
    b.lathe(P.black, [(0, 0), (0.032, 0), (0.032, 0.004), (0.02, 0.004), (0.02, 0.031), (0.032, 0.031), (0.032, 0.035), (0, 0.035)], seg=28)
    b.cyl(P.chrome, (0, 0, 0.0175), 0.029, 0.026, seg=28)
    b.tube(P.chrome, [(0.029, 0, 0.02), (0.05, 0.02, 0.003), (0.08, 0.0, 0.002)], 0.0012, seg=5)
    return b.finish("dressing_solder")


def iron():
    b = G.Builder()
    b.box(P.black, (0, 0, 0.006), (0.11, 0.07, 0.012))
    b.box(P.note_y, (-0.03, 0, 0.016), (0.035, 0.035, 0.01))
    helix = [(0.03 + 0.06 * t / 40, 0.012 * math.cos(t * 0.9), 0.04 + 0.03 * t / 40 + 0.012 * math.sin(t * 0.9)) for t in range(41)]
    b.tube(P.chrome, helix, 0.0012, seg=5, smooth_pts=False)
    b.tube(P.chrome, [(0.03, 0, 0.012), (0.03, 0, 0.04)], 0.003, seg=6, smooth_pts=False)
    b.cyl(P.pcb_b, (0.03, 0, 0.065), 0.009, 0.10, rot=(0, 62, 0), seg=10)
    b.cyl(P.chrome, (0.09, 0, 0.095), 0.003, 0.05, rot=(0, 62, 0), seg=8)
    return b.finish("dressing_iron")


def helping_hands():
    """Cast base, a short rod off centre with a crossbar, two uneven clip arms reaching down to
    the work and the magnifier on its own arm, tilted low over it (a standing ring on a centred
    rod read as a little figure)."""
    b = G.Builder()
    b.cyl(P.steel, (0, 0, 0.01), 0.045, 0.02, seg=24)
    b.cyl(P.chrome, (-0.02, 0.0, 0.065), 0.004, 0.11, seg=8)
    b.box(P.chrome, (-0.02, 0.0, 0.118), (0.11, 0.008, 0.008))
    b.tube(P.chrome, [(-0.07, 0.0, 0.118), (-0.09, 0.03, 0.10), (-0.075, 0.06, 0.068)], 0.003, seg=6)
    b.box(P.chrome, (-0.072, 0.07, 0.062), (0.006, 0.022, 0.006), r=(35, 0, 15))
    b.tube(P.chrome, [(0.03, 0.0, 0.118), (0.055, 0.015, 0.132), (0.065, 0.045, 0.10)], 0.003, seg=6)
    b.box(P.chrome, (0.067, 0.055, 0.094), (0.006, 0.022, 0.006), r=(50, 0, -10))
    b.tube(P.chrome, [(-0.02, 0.0, 0.122), (-0.005, 0.02, 0.15), (0.012, 0.045, 0.152)], 0.0025, seg=6)
    b.lathe(P.black, [(0.034, -0.003), (0.040, -0.003), (0.040, 0.003), (0.034, 0.003)], seg=28,
            M=G.TRS((0.02, 0.075, 0.14), (-30, 0, 10)), closed=True)
    return b.finish("dressing_helping_hands")


def component_drawers():
    b = G.Builder()
    b.box(P.lightgrey, (0, 0, 0.08), (0.20, 0.12, 0.16))
    for r in range(4):
        for c in range(4):
            b.box(P.cream if (r + c) % 3 == 0 else P.white, (-0.075 + c * 0.05, -0.0612, 0.022 + r * 0.038), (0.044, 0.003, 0.032))
            b.box(P.ember if (r * 4 + c) % 5 == 0 else P.pcb_b, (-0.075 + c * 0.05, -0.0635, 0.014 + r * 0.038), (0.012, 0.003, 0.003))
    return b.finish("dressing_component_drawers", bevel=0.0012, bevel_seg=1)


def power_strip():
    b = G.Builder()
    b.box(P.white, (0, 0, 0.02), (0.30, 0.06, 0.04))
    for i in range(4):
        b.box(P.black, (-0.09 + i * 0.05, 0, 0.0405), (0.03, 0.03, 0.002))
    return b.finish("dressing_power_strip", bevel=0.003, bevel_seg=1)


def open_notebook():
    """Look pass 5 (review defect 10, the left desk read curated-tidy): an A6 notebook lying open
    beside the phone, spiral at the spine, a few pages fanned under the right one, a ribbon, and a
    second pen across it (resting on the pages, so the bake gives it a contact shadow). Local:
    spine along y at x 0, pages toward +-x."""
    b = G.Builder()
    page = G.paint("#cfc5ad", "matte")
    cover = G.paint("#33414a", "satin")
    pw, ph, t = 0.105, 0.148, 0.0016
    for sx in (-1, 1):                                     # boards, a hair wider than the pages
        x0, x1 = sorted((0.0, sx * (pw + 0.003)))
        b.boxb(cover, x0, x1, -ph / 2 - 0.002, ph / 2 + 0.002, 0.0, t)
    for sx, n in ((-1, 3), (1, 5)):                        # page blocks, a slight V to the spine
        for k in range(n):
            z0 = t + k * 0.0011
            x0, x1 = sorted((sx * 0.004, sx * (pw - 0.002 - 0.0012 * k)))
            b.boxb(page, x0, x1, -ph / 2 + 0.001, ph / 2 - 0.001, z0, z0 + 0.0009)
    for k in range(9):                                     # spiral rings over the spine
        y = -ph / 2 + 0.012 + k * (ph - 0.024) / 8
        b.lathe(P.alu, [(0.0040, -0.0009), (0.0058, -0.0009), (0.0058, 0.0009), (0.0040, 0.0009)], seg=10,
                M=G.TRS((0.0, y, 0.0062), (90, 0, 0)), closed=True)
    zr = t + 5 * 0.0011                                    # ribbon: over the page edge, then on the desk
    b.boxb(P.ember, 0.012, 0.018, -ph / 2 + 0.0005, -ph / 2 + 0.02, zr, zr + 0.0004)
    b.box(P.ember, (0.015, -ph / 2 - 0.0035, zr / 2), (0.006, 0.0004, zr + 0.0004))
    b.boxb(P.ember, 0.013, 0.019, -ph / 2 - 0.026, -ph / 2 - 0.0035, 0.0, 0.0004)
    # the second pen, lying across the right page
    zt = t + 5 * 0.0011 + 0.0045
    b.cyl(G.paint("#1d2a44", "satin"), (0.055, 0.0, zt), 0.0045, 0.135, rot=(90, 0, 28), seg=10)
    b.cyl(P.chrome, (0.055 + 0.064 * math.sin(math.radians(28)) * -1, 0.064 * math.cos(math.radians(28)), zt), 0.0047,
          0.012, rot=(90, 0, 28), seg=10)
    return b.finish("dressing_open_notebook", bevel=0.0006, bevel_seg=1)


def sticky_pad():
    """A pad of square sticky notes, the top sheet curling a little."""
    b = G.Builder()
    b.boxb(P.note_y, -0.038, 0.038, -0.038, 0.038, 0.0, 0.011)
    b.boxb(G.paint("#e9dc98", "matte"), -0.038, 0.038, -0.038, 0.038, 0.011, 0.0118)
    return b.finish("dressing_sticky_pad", bevel=0.0008, bevel_seg=1)


def under_bench():
    """Look pass 5 (review defect 10): the void under the bench's short arm was a flat black slab.
    A wire cable tray hung under the desk at the wall with cables sagging out of it, a cardboard
    box pushed under at the far end, and the laptop's power brick on the floor on its cable.
    Room coordinates."""
    b = G.Builder()
    tray = P.powder
    x0, x1, y0, y1, zb, zt = 0.075, 0.175, 0.86, 1.92, 0.600, 0.650
    b.boxb(tray, x0, x1, y0, y1, zb, zb + 0.003)                       # floor of the tray
    for xa, xb in ((x0, x0 + 0.003), (x1 - 0.003, x1)):               # its two walls
        b.boxb(tray, xa, xb, y0, y1, zb, zt)
    for y in (0.95, 1.38, 1.83):                                       # hangers up to the desk underside
        b.boxb(tray, x0 + 0.02, x0 + 0.026, y - 0.01, y + 0.01, zt, 0.715)
        b.boxb(tray, x1 - 0.026, x1 - 0.02, y - 0.01, y + 0.01, zt, 0.715)
    for k, (col, dz) in enumerate(((P.black, 0.008), (P.grey, 0.014), (P.black, 0.020))):
        xc = 0.11 + 0.02 * k
        b.tube(col, [(xc, y0 + 0.02, zb + dz), (xc + 0.004, 1.30, zb + dz + 0.002), (xc - 0.003, y1 - 0.02, zb + dz)],
               0.0035, seg=6)
    # two cables sag out of the tray toward the strip
    b.tube(P.black, [(0.17, 1.20, 0.64), (0.22, 1.24, 0.52), (0.27, 1.27, 0.30), (0.31, 1.29, 0.10), (0.33, 1.31, 0.045)],
           0.0035, seg=6)
    b.tube(P.grey, [(0.17, 1.62, 0.64), (0.24, 1.60, 0.48), (0.30, 1.55, 0.25), (0.34, 1.47, 0.06), (0.35, 1.44, 0.045)],
           0.0035, seg=6)
    # cardboard box pushed under the far end
    box = P.kraft
    M = G.TRS((0.24, 1.86, 0.0), (0, 0, 7))
    b.box(box, (0, 0, 0.13), (0.36, 0.28, 0.26), M=M)
    b.box(G.paint("#b9a27a", "matte"), (0, 0, 0.2605), (0.36, 0.05, 0.0012), M=M)     # tape over the flaps
    b.box(G.paint("#7e6142", "matte"), (0.0, -0.1405, 0.17), (0.12, 0.0012, 0.05), M=M)  # a label
    # the laptop charger's brick on the floor, on its cable's loop
    b.box(P.black, (0.0, 0.0, 0.014), (0.105, 0.052, 0.028), M=G.TRS((0.53, 1.402, 0.0), (0, 0, 22)))
    return b.finish("dressing_under_bench", bevel=0.0015, bevel_seg=1)


def framed_print():
    """Look pass 3: the empty stretch of window wall between the cork board and the helmet gets a
    quiet framed print: the 10-20 electrode-placement chart in navy ink on cream (his EEG work, as
    paper, typographic). Thin black frame, dark taupe mat, toned paper, the print on a base-colour texture
    (surfaces.print_material). Room coordinates: back on the wall (y = 0), facing +Y."""
    from lib import surfaces as S
    at = LY.DRESSING["print"]["at"]
    fw, fh, fd, rail = 0.25, 0.33, 0.016, 0.014       # frame outside size, depth, moulding width
    mat_in = 0.035                                   # mat border
    x0, x1 = at[0] - fw / 2, at[0] + fw / 2
    z0, z1 = at[2], at[2] + fh
    b = G.Builder()
    blk = G.paint("#1a1a1c", "satin")
    b.boxb(blk, x0, x1, 0.0, fd, z0, z0 + rail)
    b.boxb(blk, x0, x1, 0.0, fd, z1 - rail, z1)
    b.boxb(blk, x0, x0 + rail, 0.0, fd, z0 + rail, z1 - rail)
    b.boxb(blk, x1 - rail, x1, 0.0, fd, z0 + rail, z1 - rail)
    # mat, a little behind the moulding's face, with the print window cut as four strips
    ym = fd - 0.005
    ix0, ix1, iz0, iz1 = x0 + rail, x1 - rail, z0 + rail, z1 - rail
    px0, px1, pz0, pz1 = ix0 + mat_in, ix1 - mat_in, iz0 + mat_in + 0.006, iz1 - mat_in + 0.006
    mat = G.paint("#6f675b", "matte")                # a dark taupe mat: quiet beside the cork board
    for (a0, a1, c0, c1) in ((ix0, ix1, iz0, pz0), (ix0, ix1, pz1, iz1), (ix0, px0, pz0, pz1), (px1, ix1, pz0, pz1)):
        b.boxb(mat, a0, a1, 0.002, ym, c0, c1)
    frame = b.finish("dressing_print_frame", bevel=0.0015, bevel_seg=1)
    pb = G.Builder()
    # one quad, not a box: the sheet's 1.5 mm edges were UV2 slivers the packer set against the
    # chair's islands (uv2 gap 0)
    yp = ym - 0.0015
    pb.quad(S.print_material(), [(px1, yp, pz0), (px0, yp, pz0), (px0, yp, pz1), (px1, yp, pz1)])
    sheet = pb.finish("dressing_print")
    S.planar_uv0(sheet, axis="y", rect=(px1, pz0, px0, pz1))       # seen from +Y: u runs toward -X
    return [frame, sheet]


def night_light():
    """Look pass 6: Luca's plug-in night light on the side wall beside his bed (room coordinates,
    layout.NIGHT_LIGHT; back on the wall x = w, facing -X): a socket plate, a white plug body
    and a frosted half-dome that glows warm in both lamp states (its light: lights.py)."""
    x, y, z = LY.NIGHT_LIGHT["at"]
    b = G.Builder()
    wht = G.paint("#d9d4c8", "satin")
    b.boxb(G.paint("#cfc9bc", "satin"), x - 0.006, x, y - 0.043, y + 0.043, z - 0.062, z + 0.062)     # socket plate
    b.boxb(wht, x - 0.034, x - 0.006, y - 0.027, y + 0.027, z - 0.030, z + 0.012)                     # plug body
    b.boxb(wht, x - 0.038, x - 0.006, y - 0.031, y + 0.031, z + 0.012, z + 0.020)                     # collar under the dome
    body = b.finish("dressing_night_light", bevel=0.003, bevel_seg=2)
    gb = G.Builder()
    gb.ell(mat.led("night_light_warm", "#ffb46a", strength=2.2), (x - 0.022, y, z + 0.022), (0.017, 0.029, 0.050),
           seg=20, rings=10)
    glow = gb.finish("dressing_night_light_glow")
    C.tag(glow, live=True)
    return body, glow


def wall_prints():
    """Look pass 7: prints taped to the walls, none of them true: a drone blueprint where the
    certificate hung, an EEG plate, two graphic posters, a notebook sheet and a month sheet
    (lib/prints.py draws them; one material, one mesh). Tape ends over the top corners."""
    from mathutils import Matrix
    from lib import prints as PRN
    b = G.Builder()
    tape = G.paint("#c9bc92", "matte")
    for (key, wall, a, z, roll) in LY.WALL_PRINTS:
        w, h = PRN.POSTERS[key][1]
        T = Matrix.Translation((a, 0.0, z)) @ Matrix.Rotation(math.radians(180), 4, "Z") if wall == "back" else \
            Matrix.Translation((0.0, a, z)) @ Matrix.Rotation(math.radians(90), 4, "Z")
        M_ = T @ Matrix.Rotation(math.radians(roll), 4, "Y")
        PRN.sheet(b, key, -w / 2, w / 2, -h / 2, h / 2, -0.0014, 0.0, M_, G.paint("#a89f88", "matte"), P.paper)
        for sx in (-1, 1):
            b.box(tape, (sx * (w / 2 - 0.012), -0.0017, h / 2 - 0.006), (0.044, 0.0006, 0.017), r=(0, sx * 38, 0), M=M_)
    return b.finish("dressing_wall_prints")


def _cloth_heap(name, centre, size, colour, seed):
    """A dropped garment: a quilted sheet pushed into a heap, folds running off the middle."""
    import bmesh
    rnd = random.Random(seed)
    b = G.Builder()
    bm = b.bm
    n, (cx, cy), (sx, sy) = 18, centre, size
    yaw = rnd.uniform(0, math.pi)
    ph = [rnd.uniform(0, 6.28) for _ in range(6)]
    paint = G.paint(colour, "fabric")
    vs = {}
    for j in range(n + 1):
        for i in range(n + 1):
            u, v = i / n * 2 - 1, j / n * 2 - 1
            r = math.hypot(u, v)
            edge = 1.0 + 0.16 * math.sin(3 * math.atan2(v, u) + ph[0]) + 0.10 * math.sin(5 * math.atan2(v, u) + ph[1])
            rr = min(1.0, r / max(edge, 0.5))
            lift = max(0.0, 1.0 - rr * rr)
            z = (0.016 if cx > 0.76 and 0.86 < cy < 2.24 else 0.004) + (0.075 * lift ** 0.8 * (0.65 + 0.35 * math.sin(u * 3.1 + ph[2]) * math.cos(v * 2.7 + ph[3]))
                         + 0.016 * lift ** 0.3 * abs(math.sin(u * 7.0 + v * 4.0 + ph[4])) + 0.010 * lift * math.sin(v * 9.0 + ph[5]))
            x, y = u * sx / 2 * edge * 0.9, v * sy / 2 * edge * 0.9
            c, s_ = math.cos(yaw), math.sin(yaw)
            vs[i, j] = bm.verts.new((cx + x * c - y * s_, cy + x * s_ + y * c, z))
    faces = [bm.faces.new((vs[i, j], vs[i + 1, j], vs[i + 1, j + 1], vs[i, j + 1])) for j in range(n) for i in range(n)]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    if faces[len(faces) // 2].normal.z < 0:
        bmesh.ops.reverse_faces(bm, faces=faces)
    b._tag(faces, paint, True)
    return b.finish(name, solidify=0.004)


def floor_clutter():
    """Look pass 7: lived-in floor: clothes where they fell, loose sheets by the box."""
    out = [_cloth_heap(f"dressing_clothes_{k}", c, sz, col, seed) for k, (c, sz, col, seed) in enumerate(LY.CLOTHES)]
    b = G.Builder()
    for k, (x, y, yaw) in enumerate(LY.LOOSE_SHEETS):
        b.box((P.paper, P.cream, G.paint("#cdbf9c", "matte"))[k % 3], (x, y, 0.0012 + 0.0011 * k), (0.21, 0.297, 0.001), r=(0, 0, yaw))
    out.append(b.finish("dressing_loose_sheets"))
    return out


def string_lights():
    """Look pass 7: the room's second warm practical, a string of small bulbs pinned along the
    bench wall above the shelves (layout.STRING; its light: lights.py, both lamp states)."""
    pts, bulbs = LY.string_path()
    b = G.Builder()
    b.tube(P.black, pts, 0.0016, seg=5, smooth_pts=False)
    for (y, z) in LY.STRING["pins"]:
        b.cyl(P.brass, (0.004, y, z), 0.004, 0.008, rot=(0, 90, 0), seg=8)
    for (x, y, z) in bulbs:
        b.cyl(P.black, (x, y, z - 0.008), 0.0045, 0.012, seg=8)
    wire = b.finish("dressing_string_wire")
    g = G.Builder()
    for (x, y, z) in bulbs:
        g.ell(mat.led("string_warm", "#ffb262", strength=7.0), (x, y, z - 0.024), (0.0095, 0.0095, 0.012), seg=10, rings=6)
    glow = g.finish("string_lights__bulbs")
    C.tag(glow, live=True)
    return wire, glow


def build():
    rnd = random.Random(41)
    out = []
    D = LY.DRESSING
    # look pass 3: the headphones (two black pucks behind the mug, unreadable, noisy tops) and the
    # helping-hands (a TV antenna on the Lego house's roof from home) are out
    for name, fn in (("keyboard", keyboard), ("mouse", mouse), ("notebooks", notebooks),
                     ("pen_pot", pen_pot), ("tape", tape), ("multimeter", multimeter), ("solder", solder), ("iron", iron),
                     ("component_drawers", component_drawers), ("power_strip", power_strip)):
        o = fn()
        PR.place([o], **D[name])
        out.append(o)
    for name, lcd in (("breadboard_1", False), ("breadboard_2", True)):
        o = breadboard(f"dressing_{name}", rnd, lcd)
        PR.place([o], **D[name])
        out.append(o)
    for name, fn in (("open_notebook", open_notebook), ("sticky_pad", sticky_pad)):
        o = fn()
        PR.place([o], **D[name])
        out.append(o)
    out.append(under_bench())
    nl_body, nl_glow = night_light()
    out.append(nl_body)
    # power strip switch LED (live, ember)
    lb = G.Builder()
    lb.box(mat.led("strip_ember", "#ff7a3a", strength=4.0), (0.125, 0, 0.0412), (0.02, 0.012, 0.0024))
    led = lb.finish("dressing_power_strip_led")
    PR.place([led], **D["power_strip"])
    C.tag(led, live=True)

    # sticky notes on the walls (room coordinates)
    b = G.Builder()
    for (surf, a, z, rot, col) in LY.NOTES:
        if surf == "back":
            b.box(getattr(P, col), (a, -0.0013 + 0.0026, z), (0.076, 0.0012, 0.076), r=(0, rot, 0))
        else:
            b.box(getattr(P, col), (0.0013, a, z), (0.0012, 0.076, 0.076), r=(rot, 0, 0))
    notes = b.finish("dressing_notes_wall")
    out.append(notes)
    # two notes on the monitor bezel, in the monitor's frame
    b = G.Builder()
    b.box(P.note_y, (-0.245, -0.0162, 0.43), (0.06, 0.0008, 0.06), r=(0, 8, 0))
    b.box(P.ember, (0.245, -0.0162, 0.17), (0.06, 0.0008, 0.06), r=(0, -6, 0))
    mn = b.finish("dressing_notes_monitor")
    PR.place([mn], **LY.PROPS["monitor"])
    out.append(mn)
    # multimeter leads across the bench, cables under it (room coordinates)
    b = G.Builder()
    b.tube(P.red, [(0.13, 1.47, 0.77), (0.20, 1.50, 0.7525), (0.32, 1.47, 0.753), (0.45, 1.52, 0.7535), (0.54, 1.57, 0.765)], 0.0022, seg=6)
    b.tube(P.black, [(0.13, 1.44, 0.77), (0.22, 1.42, 0.7525), (0.30, 1.44, 0.753), (0.40, 1.42, 0.7525), (0.55, 1.36, 0.755)], 0.0022, seg=6)
    # cables from the power strip (look pass 2: routed along the floor to the wall corner and up
    # behind the back rail, or hanging off the desk edge in a soft bow, instead of straight rods)
    cols = [P.black, P.grey, P.black, P.white, P.black]
    paths = [
        [(0.33, 1.24, 0.045), (0.27, 1.22, 0.010), (0.14, 1.12, 0.006), (0.06, 1.04, 0.03), (0.034, 1.02, 0.25),
         (0.038, 1.03, 0.50), (0.05, 1.05, 0.68), (0.08, 1.10, 0.735)],
        [(0.33, 1.34, 0.045), (0.27, 1.40, 0.010), (0.14, 1.58, 0.006), (0.06, 1.70, 0.05), (0.034, 1.72, 0.35),
         (0.05, 1.71, 0.66), (0.09, 1.70, 0.735)],
        [(0.39, 1.21, 0.045), (0.47, 1.16, 0.010), (0.52, 1.00, 0.006), (0.40, 0.88, 0.006), (0.18, 0.78, 0.010),
         (0.06, 0.72, 0.06), (0.036, 0.70, 0.40), (0.05, 0.68, 0.70)],
        # laptop charger: over the desk's front edge, then a slack bow out into the room (look pass 3:
        # v2's drop was ruler-straight from home), a loose loop on the floor, back to the strip
        [(0.48, 1.62, 0.7535), (0.62, 1.628, 0.7535), (0.664, 1.625, 0.745), (0.685, 1.622, 0.70),
         (0.725, 1.615, 0.58), (0.775, 1.595, 0.42), (0.808, 1.565, 0.25), (0.818, 1.535, 0.10), (0.806, 1.50, 0.012),
         (0.77, 1.47, 0.0045), (0.70, 1.475, 0.0045), (0.655, 1.515, 0.0045), (0.668, 1.565, 0.0045),
         (0.715, 1.56, 0.0060), (0.735, 1.52, 0.0050), (0.70, 1.455, 0.0045), (0.58, 1.415, 0.0045), (0.46, 1.39, 0.006),
         (0.39, 1.36, 0.045)],
        [(0.28, 1.22, 0.03), (0.35, 1.05, 0.010), (0.70, 0.95, 0.006), (0.95, 0.60, 0.008), (1.05, 0.10, 0.2), (1.08, 0.05, 0.70)],
    ]
    for i, pth in enumerate(paths):
        b.tube(cols[i], pth, 0.0035, seg=6)
    # slack coiled loosely on the floor beside the strip: two uneven loops
    for (cx, cy, r0, ph) in ((0.52, 1.42, 0.075, 0.0), (0.24, 1.55, 0.06, 1.7)):
        pts = []
        for a in range(0, 30):
            t = a * 0.42 + ph
            rr = r0 * (1.0 + 0.16 * math.sin(a * 1.3 + ph) + 0.004 * a)
            pts.append((cx + rr * math.cos(t) + 0.0015 * a, cy + 0.8 * rr * math.sin(t), 0.0042 + 0.0035 * (a > 15)))
        b.tube(P.black, pts, 0.0035, seg=6, n=3)
    # look pass 5: the phone's charging cable, from the stand over the desk's back edge
    b.tube(P.white, [(1.725, 0.262, 0.7545), (1.70, 0.17, 0.7535), (1.63, 0.08, 0.7535), (1.60, 0.035, 0.7535),
                     (1.595, 0.012, 0.735), (1.592, 0.008, 0.62)], 0.0018, seg=5)
    # (the cup rings are faint stains in the desk's base colour now: lib/surfaces.DESK_STAINS)
    misc = b.finish("dressing_misc")
    out.append(misc)
    out += framed_print()
    out.append(wall_prints())
    out += floor_clutter()
    wire, string_glow = string_lights()
    out.append(wire)
    for o in out:
        _tag(o, 2.0 if o.name in ("dressing_notes_wall", "dressing_misc") else 1.5)
    return out + [led, nl_glow, string_glow]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
