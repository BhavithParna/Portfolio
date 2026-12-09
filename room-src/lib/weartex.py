"""Look pass 7: worn base-colour textures for the walls and the floor, drawn in numpy/Pillow by
the SYSTEM python (no bpy here; lib/surfaces.py runs this file and caches the JPEGs):

    python3 -P room-src/lib/weartex.py walls <out.jpg>
    python3 -P room-src/lib/weartex.py floor <out.jpg>

walls  one 4096 x 1024 image, three strips side by side at 376 px/m (STRIPS: back wall along x,
       bench wall along y, side-wall stub along y), z from -0.01 to 2.71 bottom to top. Aged
       ochre-grey wallpaper: a faded stripe and a small lozenge repeat, uneven fading, grime
       above the skirting, scuffs, a nicotine band and water runs under the ceiling, hairline
       cracks, chips to the plaster, and paler rectangles with tape ends where things once hung.
floor  2048 x 2048 over the 3.9 x 3.6 m floor (u = x / w, v = y / d): boards along x, 12 cm wide,
       open gaps, per-board tone, grain, knots, scratches, a worn path from the door to the desk,
       dirt along the walls.
room-src/room.py maps UV0 to these layouts."""
import math
import sys

import numpy as np
try:                                   # Blender's python has no Pillow; it only reads the layout constants
    from PIL import Image, ImageDraw, ImageFilter
except ImportError:
    Image = ImageDraw = ImageFilter = None

PXM = 376.0
# look pass 8: four walls in two rows of 1024 px (row 0 = the top of the image): back and bench
# wall above, side and front wall below
WALL_SIZE = (3072, 2048)
ROW_H = 1024
Z0, ZH = -0.01, 2.72
STRIPS = {"back": (8, 0, 3.9), "left": (1490, 0, 3.6), "right": (8, 1, 3.6), "front": (1378, 1, 3.9)}  # x px, row, m
WALL_BASE = (128, 104, 72)        # sRGB, the mean paper tone (ochre-grey)
# paler rectangles where something hung: strip, u0, u1, z0, z1 (metres). Look pass 11 (owner: "ghost
# rectangles" on the side wall round the cork board, the lead and the Five Bands poster): the two on
# the side wall (y 1.55..1.95 and 2.85..3.30) and the one on the back wall by the lead (x 3.28..3.62)
# are gone; they read as baked shadows of frames that were not there
GHOSTS = [("left", 2.52, 2.94, 1.18, 1.74), ("left", 0.10, 0.34, 1.10, 1.40),
          ("back", 2.26, 2.44, 1.78, 2.02), ("left", 3.05, 3.25, 1.50, 1.78),
          ("front", 0.55, 1.25, 1.10, 1.70), ("front", 1.70, 1.92, 1.48, 1.78)]


def fbm(h, w, seed, base=3, octaves=5, aspect=None):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    asp = aspect if aspect is not None else w / max(h, 1)
    for o in range(octaves):
        g = base * 2 ** o
        a = rng.random((g + 2, max(2, int(g * asp) + 2))).astype(np.float32)
        im = Image.fromarray(a, mode="F").resize((w, h), Image.BICUBIC)
        out += amp * np.asarray(im, np.float32)
        tot += amp
        amp *= 0.5
    return out / tot


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def wall_strip(name, length, seed):
    w, h = int(round(length * PXM)), ROW_H
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    U = (x + 0.5) / PXM                               # metres along the wall
    Z = Z0 + (h - 0.5 - y) / h * ZH                   # metres up
    rng = np.random.default_rng(seed)
    k = np.ones((h, w), np.float32)                   # luminance factor
    warm = np.zeros((h, w), np.float32)               # + toward brown stain
    pale = np.zeros((h, w), np.float32)               # + toward bare plaster
    # the paper: a 9 cm stripe and a small lozenge on a 9 x 13.5 cm half-drop
    stripe = (np.floor(U / 0.09) % 2)
    k *= 1.0 + 0.10 * (stripe - 0.5)
    k *= 1.0 - 0.05 * np.exp(-((np.mod(U, 0.09) - 0.045) / 0.0028) ** 2) * (stripe > 0)       # a pin line in every other stripe
    col = np.floor(U / 0.09)
    zz = np.mod(Z + 0.0675 * (col % 2), 0.135) - 0.0675
    uu = np.mod(U, 0.09) - 0.045
    loz = (np.abs(uu) / 0.013 + np.abs(zz) / 0.022)
    k *= 1.0 + 0.15 * ((loz < 1.0) & (loz > 0.55)) + 0.12 * (loz < 0.25)
    # seams between the drops, every 0.54 m: a hairline, some lifting
    seam = np.exp(-((np.mod(U + 0.2, 0.54) - 0.27) / 0.0016) ** 2)
    k *= 1.0 - 0.10 * seam * (0.4 + fbm(h, w, seed + 1, base=4, octaves=2))
    # uneven fading and damp
    big = fbm(h, w, seed + 2, base=2, octaves=4)
    k *= 0.86 + 0.28 * big
    damp = sstep(0.60, 0.80, fbm(h, w, seed + 3, base=3, octaves=4))
    k *= 1.0 - 0.16 * damp
    warm += 0.5 * damp
    # grime above the skirting, heavier in patches; scuffs
    low = np.exp(-np.maximum(Z - 0.09, 0) / 0.16) * (0.5 + fbm(h, w, seed + 4, base=6, octaves=3))
    k *= 1.0 - 0.26 * np.clip(low, 0, 1)
    warm += 0.3 * np.clip(low, 0, 1)
    # under the ceiling: a nicotine band and water runs
    top = sstep(2.30, 2.70, Z)
    k *= 1.0 - 0.14 * top
    warm += 0.5 * top
    runs = np.zeros((h, w), np.float32)
    for _ in range(int(length * 2.2)):
        u0 = rng.uniform(0.05, length - 0.05)
        ln, wd = rng.uniform(0.25, 1.1), rng.uniform(0.006, 0.03)
        wob = 0.012 * np.sin(Z * rng.uniform(6, 14) + rng.uniform(0, 6))
        runs += np.exp(-((U - u0 - wob) / wd) ** 2) * sstep(2.70 - ln, 2.70 - ln * 0.4, Z) * rng.uniform(0.4, 1.0)
    runs = np.clip(runs, 0, 1)
    k *= 1.0 - 0.20 * runs
    warm += 0.6 * runs
    # where things hung: paler, cleaner paper with a dust line round it and tape ends
    im = Image.new("L", (w, h), 0)
    line = Image.new("L", (w, h), 0)
    tape = Image.new("L", (w, h), 0)
    d, dl, dt = ImageDraw.Draw(im), ImageDraw.Draw(line), ImageDraw.Draw(tape)

    def px(u, z):
        return (u * PXM, (1.0 - (z - Z0) / ZH) * h)

    for (s, u0, u1, z0, z1) in GHOSTS:
        if s != name:
            continue
        a, b = px(u0, z1), px(u1, z0)
        d.rectangle([a[0], a[1], b[0], b[1]], fill=255)
        dl.rectangle([a[0], a[1], b[0], b[1]], outline=255, width=3)
        for (cu, cz) in ((u0, z1), (u1, z1), (u0, z0), (u1, z0)):
            c = px(cu + rng.uniform(-0.008, 0.008), cz + rng.uniform(-0.008, 0.008))
            hw, hh = (0.024 * PXM, 0.009 * PXM) if rng.random() < 0.6 else (0.009 * PXM, 0.024 * PXM)
            if rng.random() < 0.8:
                dt.rectangle([c[0] - hw, c[1] - hh, c[0] + hw, c[1] + hh], fill=255)
    ghost = np.asarray(im.filter(ImageFilter.GaussianBlur(2.0)), np.float32) / 255.0
    gl = np.asarray(line.filter(ImageFilter.GaussianBlur(2.5)), np.float32) / 255.0
    tp = np.asarray(tape.filter(ImageFilter.GaussianBlur(0.8)), np.float32) / 255.0
    k *= 1.0 + 0.17 * ghost - 0.10 * np.clip(gl * 1.5, 0, 1)
    warm -= 0.35 * ghost
    # cracks: a few wandering hairlines from the ceiling and the corners
    cr = Image.new("L", (w, h), 0)
    dc = ImageDraw.Draw(cr)
    for _ in range(int(length * 1.3) + 1):
        u, z = rng.uniform(0.0, length), rng.choice([2.70, 2.70, rng.uniform(0.9, 2.2)])
        ang = rng.uniform(-2.2, -0.9)
        pts = [px(u, z)]
        for _s in range(rng.integers(8, 30)):
            ang += rng.normal(0, 0.35)
            u += math.cos(ang) * 0.035
            z += math.sin(ang) * 0.035
            pts.append(px(u, z))
        dc.line(pts, fill=255, width=1)
    crack = np.asarray(cr.filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255.0
    k *= 1.0 - 0.45 * np.clip(crack * 1.6, 0, 1)
    # chips: the paper gone to the plaster in small ragged patches, mostly low and at the seams
    chipn = fbm(h, w, seed + 5, base=24, octaves=3)
    where = 0.06 + 0.035 * np.exp(-np.maximum(Z - 0.09, 0) / 0.5) + 0.05 * seam + 0.04 * np.clip(crack * 2, 0, 1)
    if name == "right":        # look pass 11: the side wall round Luca's board read blotchy (pale marks)
        where = where * np.where(Z > 0.45, 0.35, 1.0)
    chip = sstep(1.0 - where * 1.25, 1.0 - where * 1.05, chipn / chipn.max())
    pale += chip
    pale += 0.55 * tp
    # scuffs: short dark strokes at chair and shoe height
    sc = Image.new("L", (w, h), 0)
    ds = ImageDraw.Draw(sc)
    for _ in range(int(length * 14)):
        u, z = rng.uniform(0, length), rng.choice([rng.uniform(0.10, 0.34), rng.uniform(0.55, 0.95)])
        ln, a = rng.uniform(0.03, 0.22), rng.normal(0, 0.12)
        ds.line([px(u, z), px(u + ln * math.cos(a), z + ln * math.sin(a))], fill=int(rng.uniform(80, 255)), width=int(rng.integers(1, 4)))
    scuff = np.asarray(sc.filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255.0
    k *= 1.0 - 0.22 * scuff
    # grain: paper tooth and a coarser mottling
    k *= 1.0 + 0.16 * (rng.random((h, w), dtype=np.float32) - 0.5)
    k *= 0.90 + 0.20 * fbm(h, w, seed + 6, base=48, octaves=2)
    base = np.array(WALL_BASE, np.float32)
    img = base[None, None, :] * k[..., None]
    stain = np.array([0.90, 0.74, 0.52], np.float32)             # brown damp: less green, much less blue
    wk = np.clip(warm, -0.4, 1.0)[..., None]
    img = img * (1.0 + (stain[None, None, :] - 1.0) * wk * 0.55)
    plaster = np.array([176, 164, 142], np.float32) * (0.9 + 0.2 * big[..., None])
    pk = np.clip(pale, 0, 1)[..., None]
    img = img * (1 - pk) + plaster * pk
    return np.clip(img, 0, 255).astype(np.uint8)


def walls(out):
    atlas = np.zeros((WALL_SIZE[1], WALL_SIZE[0], 3), np.uint8)
    atlas[:] = WALL_BASE
    for i, (name, (x0, row, length)) in enumerate(STRIPS.items()):
        a = wall_strip(name, length, 100 + 17 * i)
        a = np.pad(a, ((0, 0), (8, 8), (0, 0)), mode="edge")
        atlas[row * ROW_H:(row + 1) * ROW_H, x0 - 8:x0 - 8 + a.shape[1]] = a
    Image.fromarray(atlas).save(out, "JPEG", quality=80, optimize=True, progressive=True)


# ----------------------------------------------------------------------------- floor

FLOOR_SIZE = 2048
ROOM_W, ROOM_D = 3.9, 3.6


def floor(out):
    n = FLOOR_SIZE
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    X = (x + 0.5) / n * ROOM_W
    Y = (n - 0.5 - y) / n * ROOM_D                      # row 0 = v 1 = y 3.6
    rng = np.random.default_rng(7)
    bw = 0.12
    row = np.floor(Y / bw).astype(np.int64)
    tab = rng.random((64, 8)).astype(np.float32)
    off = tab[row % 64, 0] * 1.31
    ln = 1.05 + 0.6 * tab[row % 64, 1]
    seg = np.floor((X + off) / ln).astype(np.int64)
    bid = (row * 31 + seg * 7) % 4096
    pt = rng.random((4096, 4)).astype(np.float32)
    tone = 0.80 + 0.40 * pt[bid, 0]
    hue = pt[bid, 1] - 0.5
    fy = np.mod(Y, bw)
    fx = np.mod(X + off, ln)
    gap_w = 0.0016 + 0.0030 * pt[bid, 2] ** 2
    gap = np.maximum(np.exp(-(np.minimum(fy, bw - fy) / gap_w) ** 2), np.exp(-(np.minimum(fx, ln - fx) / 0.0016) ** 2))
    # grain: long streaks along x, per-board phase
    g1 = fbm(n, n, 21, base=3, octaves=4, aspect=0.06)          # stretched along x
    g2 = fbm(n, n, 22, base=40, octaves=3, aspect=0.04)
    grain = 1.0 + 0.30 * (g1 - 0.5) + 0.26 * (g2 - 0.5)
    rings = 0.5 + 0.5 * np.sin((fy / bw * 9.0 + g1 * 9.0 + pt[bid, 3] * 6.0) * 2.0)
    grain *= 1.0 - 0.06 * rings
    k = tone * grain
    # knots
    for _ in range(26):
        kx, ky, r = rng.uniform(0, ROOM_W), rng.uniform(0, ROOM_D), rng.uniform(0.008, 0.02)
        d = np.hypot((X - kx) * 0.6, Y - ky)
        k *= 1.0 - 0.45 * np.exp(-(d / r) ** 2) + 0.10 * np.exp(-((d - r * 1.8) / (r * 0.5)) ** 2)
    # the worn path: from the door side (camera) to the chair and along the bench; paler, flatter
    path = np.zeros((n, n), np.float32)
    for (ax, ay, bx, by, wd) in ((3.6, 3.5, 2.4, 2.4, 0.42), (2.4, 2.4, 1.2, 2.35, 0.36), (2.4, 2.4, 2.9, 0.9, 0.34),
                                 (1.2, 2.35, 0.95, 1.2, 0.30)):
        vx, vy = bx - ax, by - ay
        t = np.clip(((X - ax) * vx + (Y - ay) * vy) / (vx * vx + vy * vy), 0, 1)
        d = np.hypot(X - (ax + t * vx), Y - (ay + t * vy))
        path = np.maximum(path, np.exp(-(d / wd) ** 2))
    path *= 0.45 + 0.9 * fbm(n, n, 23, base=5, octaves=4)
    path = np.clip(path, 0, 1)
    # dirt along the walls and in blotches
    edge = np.exp(-np.minimum(np.minimum(X, ROOM_W - X), np.minimum(Y, ROOM_D - Y)) / 0.10)
    blot = sstep(0.62, 0.82, fbm(n, n, 24, base=4, octaves=4))
    k *= 1.0 - 0.22 * edge * (0.5 + fbm(n, n, 25, base=8, octaves=2)) - 0.20 * blot
    # scratches: fine pale lines, many along the path, some long drags
    sc = Image.new("L", (n, n), 0)
    ds = ImageDraw.Draw(sc)

    def px(a, b):
        return (a / ROOM_W * n, (1.0 - b / ROOM_D) * n)

    for i in range(900):
        if i < 600:
            a, b = rng.uniform(0.7, 3.9), rng.uniform(0.8, 3.6)
        else:
            a, b = rng.uniform(0, 3.9), rng.uniform(0, 3.6)
        L, ang = rng.gamma(2.0, 0.07), rng.uniform(0, math.pi)
        ds.line([px(a, b), px(a + L * math.cos(ang), b + L * math.sin(ang))], fill=int(rng.uniform(64, 255)), width=1)
    for _ in range(14):                                  # dragged furniture: long, slightly curved
        a, b, ang = rng.uniform(0.8, 3.6), rng.uniform(1.0, 3.4), rng.uniform(0, math.pi)
        pts = []
        for s in range(12):
            pts.append(px(a, b))
            ang += rng.normal(0, 0.06)
            a += 0.07 * math.cos(ang)
            b += 0.07 * math.sin(ang)
        ds.line(pts, fill=255, width=2)
    scr = np.asarray(sc.filter(ImageFilter.GaussianBlur(0.7)), np.float32) / 255.0
    k *= 1.0 + 0.9 * np.clip(scr, 0, 1) * 0.35
    k *= 1.0 + 0.13 * (rng.random((n, n), dtype=np.float32) - 0.5)
    base = np.array([104, 72, 44], np.float32)          # worn oak, warmer and lighter than look 6
    img = base[None, None, :] * k[..., None]
    img[..., 0] *= 1.0 + 0.10 * hue
    img[..., 2] *= 1.0 - 0.14 * hue
    worn = np.array([140, 112, 80], np.float32) * (0.85 + 0.3 * g1[..., None])
    pk = (0.62 * path)[..., None]
    img = img * (1 - pk) + worn * pk
    img *= (1.0 - 0.80 * gap)[..., None]
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(out, "JPEG", quality=80, optimize=True, progressive=True)


if __name__ == "__main__":
    {"walls": walls, "floor": floor}[sys.argv[1]](sys.argv[2])
