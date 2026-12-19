"""Yearning skin: texture assets, regraded from the room's own pictures (no third-party images).

    .work/venv/bin/python room-src/skins/yearning/textures.py

Reads the room's base colours out of public/room/gl/room.glb and the sky from public/room/tex/sky.jpg;
writes public/room/skins/yearning/{sky.jpg, walls.webp, rug.webp, floor.webp} and copies them to
site/public/room/skins/yearning/.
"""
from __future__ import annotations

import io
import json
import shutil
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "public/room/skins/yearning"
SITE = ROOT / "site/public/room/skins/yearning"


def glb_images(path: Path) -> dict[str, Image.Image]:
    b = path.read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    base = 20 + n + 8
    out = {}
    for m in j["materials"]:
        bt = m.get("pbrMetallicRoughness", {}).get("baseColorTexture")
        if not bt:
            continue
        t = j["textures"][bt["index"]]
        src = t.get("source", t.get("extensions", {}).get("EXT_texture_webp", {}).get("source"))
        bv = j["bufferViews"][j["images"][src]["bufferView"]]
        o = base + bv.get("byteOffset", 0)
        out[m["name"]] = Image.open(io.BytesIO(b[o:o + bv["byteLength"]])).convert("RGB")
    return out


def to_lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def hexc(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def arr(im):
    return np.asarray(im).astype(np.float64) / 255


def img(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def lum(a):
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def gradient(h, stops):
    t = np.linspace(0, 1, h)
    xs = [s[0] for s in stops]
    cols = np.stack([hexc(s[1]) for s in stops])
    return np.stack([np.interp(t, xs, cols[:, k]) for k in range(3)], -1)


def sky():
    """The room's dusk sky turned to a wet November night: blue-hour gradient, a mauve haze low down,
    the clouds blue-grey and soft, the moon only a halo behind them."""
    src = arr(Image.open(ROOT / "public/room/tex/sky.jpg").convert("RGB"))
    h, w, _ = src.shape
    L = lum(to_lin(src))
    base = gradient(h, [(0, "#121B2E"), (0.30, "#1B2740"), (0.52, "#2C3D5B"), (0.64, "#4A5F7E"),
                        (0.73, "#6E6A80"), (0.84, "#5A5568"), (1, "#2E2E3A")])[:, None, :]
    base = np.repeat(base, w, 1)
    # clouds: the original's brightness, compressed (low contrast) and tinted blue-grey
    cl = smooth(0.06, 0.55, L)[..., None]
    shade = (L ** 0.6)[..., None]
    cloud = hexc("#2F3A50") * (1 - shade) + hexc("#7E899E") * shade
    out = base * (1 - cl * 0.8) + cloud * cl * 0.8
    # an overcast deck drifting over the upper sky: soft, low-contrast, uneven
    rng = np.random.default_rng(11)
    deck = np.zeros((h, w))
    for cells, amp in ((5, 0.55), (11, 0.3), (23, 0.15)):
        g = rng.random((cells, int(cells * w / h) + 1))
        deck += amp * np.asarray(Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)) / 255
    yy0 = np.linspace(0, 1, h)[:, None]
    cover = smooth(0.42, 0.75, deck) * (1 - smooth(0.45, 0.7, yy0)) * 0.75
    out = out * (1 - cover[..., None]) + (base * 0.55 + hexc("#46526A") * 0.45) * cover[..., None]
    # the moon: taken out, then a soft halo where it was (behind cloud)
    yy, xx = np.mgrid[0:h, 0:w]
    bright = (yy < h * 0.4) & (L > 0.3)
    my, mx = float(yy[bright].mean()), float(xx[bright].mean())
    r = np.hypot((xx - mx) / w, (yy - my) / w)
    disc = smooth(0.034, 0.024, r)[..., None]
    out = out * (1 - disc) + base * disc
    halo = np.exp(-(r / 0.06) ** 2) * 0.22 + np.exp(-(r / 0.018) ** 2) * 0.10
    out = out + halo[..., None] * hexc("#AEB8CC")
    im = img(out).filter(ImageFilter.GaussianBlur(5.0))
    im.save(OUT / "sky.jpg", quality=90)


def walls(src: Image.Image):
    """Same paper, bleached and cooled toward slate: the pattern and stains keep their values."""
    a = to_lin(arr(src))
    L = lum(a)
    m = float(np.median(L))
    rel = (L / m)[..., None]
    slate = to_lin(hexc("#6C767F"))
    out = slate * rel ** 0.85
    out = out * 0.82 + a / m * float(lum(slate[None, None, :])[0, 0]) * 0.18   # a little of the old warmth
    img(to_srgb(out)).save(OUT / "walls.webp", quality=88)


def rug(src: Image.Image):
    """Reds faded to dusty rose, cream to bone, navy to faded denim, the ochre border to oatmeal."""
    a = arr(src)
    im = Image.fromarray((a * 255).astype(np.uint8)).convert("HSV")
    hsv = np.asarray(im).astype(np.float64) / 255
    hue, sat, val = hsv[..., 0] * 360, hsv[..., 1], hsv[..., 2]
    red = (hue < 25) | (hue > 330)
    ochre = (hue >= 25) & (hue < 70)
    blue = (hue >= 180) & (hue < 260)
    sat2 = sat * 0.55
    sat2[red] = sat[red] * 0.42
    sat2[ochre] = sat[ochre] * 0.30
    sat2[blue] = sat[blue] * 0.55
    hue2 = hue.copy()
    hue2[red] = (hue[red] - 12) % 360
    hue2[blue] = hue[blue] + 6
    val2 = np.clip(val * 1.04 + 0.03, 0, 1)
    out = np.stack([hue2 / 360, sat2, val2], -1)
    rgb = Image.fromarray((out * 255 + 0.5).astype(np.uint8), "HSV").convert("RGB")
    rgb.save(OUT / "rug.webp", quality=90)


def floor(src: Image.Image):
    """Same planks, greyer and cooler, a little darker."""
    a = to_lin(arr(src))
    L = lum(a)[..., None]
    out = (a * 0.45 + L * 0.55) * np.array([0.92, 0.97, 1.06]) * 0.85
    img(to_srgb(out)).save(OUT / "floor.webp", quality=88)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ims = glb_images(ROOT / "public/room/gl/room.glb")
    sky()
    walls(ims["walls_tex"])
    rug(ims["rug_tex"])
    floor(ims["floor_tex"])
    SITE.mkdir(parents=True, exist_ok=True)
    for f in ("sky.jpg", "walls.webp", "rug.webp", "floor.webp"):
        shutil.copy2(OUT / f, SITE / f)
        print("wrote", OUT / f)


if __name__ == "__main__":
    main()
