"""The Drake skin's wall-covering: a seamless art-deco fan (scallop) pattern, fine champagne-gold
lines on espresso, with roughness in alpha (the lines a little shinier). Original, procedural.

    .work/venv/bin/python room-src/skins/drake/wallpaper.py
writes public/room/skins/drake/deco.png (and the site copy).
"""
import math
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
N = 1024                     # pixels per tile
COLS = 4                     # fans across a tile
GROUND = np.array([0x68, 0x58, 0x4C], float)
LINE = np.array([0xD2, 0xAA, 0x62], float)
ROUGH_GROUND, ROUGH_LINE = 0.78, 0.38

y, x = np.mgrid[0:N, 0:N].astype(float) + 0.5
r_fan = N / COLS / 2          # fan radius = half a column
row_h = r_fan                 # rows overlap by half (the classic scallop)
d = np.full((N, N), 1e9)      # distance to the nearest line, in pixels
inside_best = np.full((N, N), -1e9)
# each pixel belongs to the top-most fan covering it (fans of a lower row overlap the row above)
cover = np.zeros((N, N), bool)
dist = np.full((N, N), 1e9)
rows = int(N / row_h) + 2
for ri in range(rows, -2, -1):        # paint from bottom rows up: later (upper) rows lie under lower ones
    pass
# fans: centres on the bottom edge of each scallop; row k at y = k * row_h, offset by half a column on odd rows
fans = []
for k in range(-1, rows + 1):
    off = (r_fan if k % 2 else 0.0)
    for c in range(-1, COLS + 2):
        fans.append((c * 2 * r_fan + off, k * row_h))
# order: a fan at larger y (lower on the page) is on top
fans.sort(key=lambda f: f[1])
owner = np.full((N, N), -1)
for i, (cx, cy) in enumerate(fans):
    for dx in (-N, 0, N):
        for dy in (-N, 0, N):
            rr = np.hypot(x - (cx + dx), y - (cy + dy))
            m = (rr <= r_fan) & (y <= cy + dy)
            owner[m] = i * 9 + (dx // N + 1) * 3 + (dy // N + 1)
lines = np.zeros((N, N))
w = 3.4                       # line half-width, px
for i, (cx, cy) in enumerate(fans):
    for dx in (-N, 0, N):
        for dy in (-N, 0, N):
            key = i * 9 + (dx // N + 1) * 3 + (dy // N + 1)
            m = owner == key
            if not m.any():
                continue
            px, py = x[m] - (cx + dx), y[m] - (cy + dy)
            rr = np.hypot(px, py)
            ang = np.arctan2(-py, px)              # 0..pi over the fan
            v = np.zeros(rr.shape)
            # the rim and two inner arcs
            for rad in (r_fan - w, r_fan * 0.66, r_fan * 0.36):
                v = np.maximum(v, np.clip(1.0 - np.abs(rr - rad) / w, 0, 1))
            # rays between the inner arc and the second arc
            for a in np.linspace(0, math.pi, 9)[1:-1]:
                dd = np.abs(rr * np.sin(ang - a))
                ray = np.clip(1.0 - dd / (w * 0.8), 0, 1) * ((rr > r_fan * 0.36) & (rr < r_fan * 0.66)) * (np.cos(ang - a) > 0)
                v = np.maximum(v, ray)
            lines[m] = v
rgb = GROUND[None, None, :] * (1 - lines[..., None]) + LINE[None, None, :] * lines[..., None]
rough = ROUGH_GROUND * (1 - lines) + ROUGH_LINE * lines
img = np.dstack([rgb, rough * 255]).clip(0, 255).astype(np.uint8)
out = ROOT / "public/room/skins/drake/deco.png"
out.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray(img, "RGBA").save(out, optimize=True)
site = ROOT / "site/public/room/skins/drake/deco.png"
site.parent.mkdir(parents=True, exist_ok=True)
shutil.copy(out, site)
print("wrote", out, out.stat().st_size)
