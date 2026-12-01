"""Printed paper (look pass 5): the CV on the clipboard (props/cv_clipboard.py) and the award
certificate on the bench wall (props/certificate.py), drawn as real type into ONE shared texture.

Look pass 4 set both pages as geometry: every word and rule was a box 0.2 to 0.4 mm proud of the
paper, each its own light-map island of a few texels. Those islands baked as mush and, on the CV,
as a glowing smear and two black blocks (look4 review defect 4); their hundreds of tiny islands
and margins also cost the props atlas a share of its fill. Now each page is one smooth face of
paper whose base colour (UV0) is this atlas: crisp, legible type, one light-map island.

One 2048 x 1024 JPEG, two cells (each the exact aspect of its page) with an 8 px gutter of
repeated edge pixels, like lib/photos.py. Both props put it on ONE material, `paper_prints`, so the
print costs one extra primitive per prop, nothing more.

Type: P052 (a Palatino) for display lines, Noto Serif for body, JetBrains Mono for the
letterspaced small-caps labels (the site's label face). Paper #e5dcc6 (palette.P.paper, about
0.75 albedo), soft ink, ember and old-gold accents.

The pure layout part (CELLS, uv_rect, write_atlas) has no bpy import, so the system python can run
`python3 -P room-src/lib/prints.py <out.jpg>` to write the atlas for a look."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

SIZE = (2048, 2048)
QUALITY = 84
VERSION = 8          # bump when the layout, wording or tones change (rebuilds the cached JPEG)
GUTTER = 8

# page sizes in metres (the props build their paper to these)
CV_PAGE = (0.210, 0.279)
# cells (x0, y0, x1, y1) in atlas pixels, row 0 at the TOP of the image; aspect = the page's
CELLS = {
    "cv": (8, 8, 767, 1016),            # 759 x 1008 (0.753; page 0.7527)
}

PAPER = (229, 220, 198)       # palette.P.paper
INK = (58, 56, 54)
SOFT = (74, 71, 67)           # body text
FAINT = (112, 107, 99)
EMBER = (190, 94, 52)
GOLD = (168, 130, 63)


def uv_rect(key, inset=0.5):
    """(u0, v0, u1, v1) of a cell in Blender UV space (v = 0 at the image's bottom row)."""
    x0, y0, x1, y1 = CELLS[key]
    w, h = float(SIZE[0]), float(SIZE[1])
    return ((x0 + inset) / w, 1.0 - (y1 - inset) / h, (x1 - inset) / w, 1.0 - (y0 + inset) / h)


def page_uv(key, s, t):
    """UV of the point (s, t) of a page (0..1, s from the left edge, t from the bottom edge)."""
    u0, v0, u1, v1 = uv_rect(key)
    return (u0 + (u1 - u0) * s, v0 + (v1 - v0) * t)


# ----------------------------------------------------------------------------- drawing (Pillow)

FONTS = {
    "display": "/usr/share/fonts/urw-base35/P052-Roman.otf",
    "display_i": "/usr/share/fonts/urw-base35/P052-Italic.otf",
    "display_bi": "/usr/share/fonts/urw-base35/P052-BoldItalic.otf",
    "serif": "/usr/share/fonts/google-noto/NotoSerif-Regular.ttf",
    "serif_sb": "/usr/share/fonts/google-noto/NotoSerif-SemiBold.ttf",
    "serif_i": "/usr/share/fonts/google-noto/NotoSerif-Italic.ttf",
    "mono": "/usr/share/fonts/jetbrains-mono-fonts/JetBrainsMono-Regular.otf",
    "mono_m": "/usr/share/fonts/jetbrains-mono-fonts/JetBrainsMono-Medium.otf",
    "mono_sb": "/usr/share/fonts/jetbrains-mono-fonts/JetBrainsMono-SemiBold.otf",
}
# Where the Fedora faces are missing (macOS): the same Noto Serif and JetBrains Mono from the
# @fontsource npm packages in .work/tools (README: toolchain), and for P052 the face it clones,
# the system's Palatino (index into the .ttc). (path, ttc index)
_FS = Path(__file__).resolve().parents[2] / ".work" / "tools" / "node_modules" / "@fontsource"
FONT_FALLBACKS = {
    "display": [("/System/Library/Fonts/Palatino.ttc", 0)],
    "display_i": [("/System/Library/Fonts/Palatino.ttc", 1)],
    "display_bi": [("/System/Library/Fonts/Palatino.ttc", 3)],
    "serif": [(str(_FS / "noto-serif/files/noto-serif-latin-400-normal.woff"), 0)],
    "serif_sb": [(str(_FS / "noto-serif/files/noto-serif-latin-600-normal.woff"), 0)],
    "serif_i": [(str(_FS / "noto-serif/files/noto-serif-latin-400-italic.woff"), 0)],
    "mono": [(str(_FS / "jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff"), 0)],
    "mono_m": [(str(_FS / "jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff"), 0)],
    "mono_sb": [(str(_FS / "jetbrains-mono/files/jetbrains-mono-latin-600-normal.woff"), 0)],
}


def font_file(key):
    """(path, ttc index) of a type face: the Fedora file if present, else the fallback."""
    if Path(FONTS[key]).exists():
        return FONTS[key], 0
    for path, idx in FONT_FALLBACKS.get(key, ()):
        if Path(path).exists():
            return path, idx
    raise FileNotFoundError(f"font {key!r}: none of {FONTS[key]}, {FONT_FALLBACKS.get(key)} exists "
                            "(macOS: cd .work/tools && npm install @fontsource/noto-serif@5 @fontsource/jetbrains-mono@5)")


class _Page:
    """One page drawn at S x its cell size; coordinates in millimetres from the top-left."""

    def __init__(self, cell_px, page_m, S=3):
        from PIL import Image, ImageDraw, ImageFont
        self.ImageFont = ImageFont
        self.W, self.H = cell_px
        self.S = S
        self.k = self.W * S / (page_m[0] * 1000.0)        # supersampled px per mm
        self.im = Image.new("RGB", (self.W * S, self.H * S), PAPER)
        self.d = ImageDraw.Draw(self.im)
        self._f = {}

    def font(self, key, size_mm):
        px = max(4, round(size_mm * self.k))
        if (key, px) not in self._f:
            path, idx = font_file(key)
            self._f[(key, px)] = self.ImageFont.truetype(path, px, index=idx)      # a missing face fails loudly
        return self._f[(key, px)]

    def width(self, s, f, track_mm=0.0):
        if not track_mm:
            return self.d.textlength(s, font=f)
        return sum(self.d.textlength(c, font=f) for c in s) + track_mm * self.k * (len(s) - 1)

    def text(self, x_mm, base_mm, s, key, size_mm, fill, track_mm=0.0, align="left"):
        """Text with its baseline at base_mm; x is the left edge, centre or right edge."""
        f = self.font(key, size_mm)
        w = self.width(s, f, track_mm)
        x = x_mm * self.k
        if align == "center":
            x -= w / 2
        elif align == "right":
            x -= w
        y = base_mm * self.k
        if not track_mm:
            self.d.text((x, y), s, font=f, fill=fill, anchor="ls")
            return w / self.k
        for c in s:
            self.d.text((x, y), c, font=f, fill=fill, anchor="ls")
            x += self.d.textlength(c, font=f) + track_mm * self.k
        return w / self.k

    def rule(self, x0, x1, y_mm, w_mm, fill):
        k = self.k
        self.d.rectangle([x0 * k, (y_mm - w_mm / 2) * k, x1 * k, (y_mm + w_mm / 2) * k], fill=fill)

    def vrule(self, x_mm, y0, y1, w_mm, fill):
        k = self.k
        self.d.rectangle([(x_mm - w_mm / 2) * k, y0 * k, (x_mm + w_mm / 2) * k, y1 * k], fill=fill)

    def cross(self, x, y, arm, w, fill):
        self.rule(x - arm, x + arm, y, w, fill)
        self.vrule(x, y - arm, y + arm, w, fill)

    def done(self):
        from PIL import Image
        return self.im.resize((self.W, self.H), Image.LANCZOS)


def _draw_cv(cell_px):
    """The CV, A4-ish (210 x 279 mm): a real one-page layout from src/lib/site.ts and
    src/lib/projects.ts. Section heads are large, letterspaced mono caps so they read at the
    Contact zone's ~0.8 m; body lines are big for a CV (it is a prop seen at arm's length)."""
    p = _Page(cell_px, CV_PAGE)
    L, R = 16.0, 194.0
    p.text(L, 30.0, "Bhavith Parna", "display", 15.5, INK)
    p.text(L, 39.5, "Biomedical Engineering  ·  B.V. Raju Institute of Technology  ·  Class of 2027",
           "serif", 3.9, SOFT)
    p.text(L, 46.0, "bhavithparna6@gmail.com  ·  github.com/BhavithParna  ·  Hyderabad", "mono", 3.3, SOFT)
    p.rule(L, R, 51.5, 0.55, EMBER)

    y = 63.0

    def head(title):
        nonlocal y
        p.text(L, y, title, "mono_sb", 5.2, INK, track_mm=1.15)
        p.rule(L, R, y + 2.4, 0.22, FAINT)
        y += 9.6

    def entry(title, date, sub=None):
        nonlocal y
        p.text(L, y, title, "serif_sb", 4.3, INK)
        if date:
            p.text(R, y, date, "mono", 3.4, FAINT, align="right")
        y += 5.6
        if sub:
            p.text(L + 1.0, y, sub, "serif", 3.7, SOFT)
            y += 5.4
        y += 1.6

    head("EDUCATION")
    entry("B.Tech, Biomedical Engineering", "Class of 2027", "B.V. Raju Institute of Technology, Hyderabad")
    y += 3.0
    head("EXPERIENCE")
    entry("Non-Invasive BCI Drone Controller", "Feb 2026 \u2013 now", "Internship \u00b7 OpenBCI, LSL, PsychoPy, EEG")
    entry("Applied Signal Processing for Visual BCI", "Feb 2026 \u2013 now", "Research \u00b7 SSVEP and mVEP paradigms")
    entry("TEER Measurement Device", "2025", "Research internship, IIT Hyderabad")
    y += 3.0
    head("PROJECTS")
    entry("Gamified Rehab Device for Cerebral Palsy", "Jan 2026", "Led a team of four with a practising doctor")
    entry("Visual Reaction Timer", "Jan \u2013 Mar 2026")
    entry("Smart Helmet System", "2025")
    entry("TeerBench", "2026 \u2013 now")
    entry("Plantation Geotagging, Smart India Hackathon", "Dec 2023")
    y += 3.0
    head("AWARDS")
    entry("Appreciation Award, Anveshana Competition", "Jan 2026")
    y += 3.0
    head("SKILLS")
    p.text(L + 1.0, y, "Python \u00b7 EEG \u00b7 Signal processing \u00b7 OpenBCI \u00b7 Arduino", "serif", 3.7, SOFT)
    y += 5.4
    p.text(L + 1.0, y, "Raspberry Pi \u00b7 Instrumentation \u00b7 React \u00b7 TypeScript", "serif", 3.7, SOFT)
    p.rule(L, R, 268.0, 0.22, FAINT)
    p.text(R, 273.5, "1 / 1", "mono", 2.8, FAINT, align="right")
    return p.done()


# ----------------------------------------------------------------------------- look pass 7
# The eleven project books (props/books.py): titles and context lines copied from
# src/lib/projects.ts in file order. t, h, d = thickness, height, depth in metres; lean in degrees.
BOOKS = [
    dict(slug="bci-drone-controller", title="Non-Invasive BCI Drone Controller", context="Internship",
         cloth=(172, 84, 58), ink="light", t=0.046, h=0.252, d=0.172),
    dict(slug="gamified-rehab-cerebral-palsy", title="Gamified Rehab Device for Cerebral Palsy",
         context="Anveshana Competition", cloth=(46, 98, 96), ink="light", t=0.043, h=0.238, d=0.164, rule="ember"),
    dict(slug="iith-teer-device", title="TEER Measurement Device", context="IITH Internship",
         cloth=(190, 146, 58), ink="dark", t=0.047, h=0.258, d=0.176, vol="VOL. I"),
    dict(slug="teerbench", title="TeerBench", context="Companion Software",
         cloth=(184, 138, 52), ink="dark", t=0.034, h=0.214, d=0.146, vol="VOL. II", lean=8.0),
    dict(slug="smart-helmet", title="Smart Helmet System", context="Minor Project",
         cloth=(104, 114, 60), ink="light", t=0.041, h=0.242, d=0.166),
    dict(slug="visual-reaction-timer", title="Visual Reaction Timer", context="Third Year Project",
         cloth=(214, 202, 172), ink="dark", t=0.038, h=0.226, d=0.158),
    dict(slug="applied-signal-processing-bci", title="Applied Signal Processing for Visual BCI", context="Research",
         cloth=(86, 120, 154), ink="light", t=0.045, h=0.246, d=0.170),
    dict(slug="hydro-plantation-geotagging", title="Geotagging of Plantation in Hydro Project Catchment",
         context="Smart India Hackathon (SIH) 2023", cloth=(104, 64, 118), ink="light", t=0.043, h=0.239, d=0.164,
         rule="ember"),
    dict(slug="zerorisk", title="ZeroRisk", context="Web Build", cloth=(50, 74, 122), ink="light", title_ink="ember",
         t=0.044, h=0.243, d=0.166, rule="ember"),
    dict(slug="emergency-dashboard", title="Emergency Dashboard", context="Web Build",
         cloth=(122, 46, 64), ink="light", t=0.046, h=0.248, d=0.170),
    dict(slug="brainengine", title="BrainEngine", context="Classified", cloth=(52, 48, 46), ink="ember",
         title_ink="ember", t=0.048, h=0.254, d=0.174, rule="ember"),
]
SPINE_PX = (112, 640)      # the spine wrap (board to board), per book
CLOTH_PX = (48, 640)       # a cloth swatch for the boards
TITLE_PX = (160, 236)      # the first page under the cover
for _i, _b in enumerate(BOOKS):
    _x = 8 + _i * 176
    CELLS[f"spine:{_b['slug']}"] = (_x, 1040, _x + SPINE_PX[0], 1040 + SPINE_PX[1])
    CELLS[f"cloth:{_b['slug']}"] = (_x + SPINE_PX[0], 1040, _x + SPINE_PX[0] + CLOTH_PX[0], 1040 + SPINE_PX[1])
    CELLS[f"title:{_b['slug']}"] = (_x, 1700, _x + TITLE_PX[0], 1700 + TITLE_PX[1])
CELLS["bookpaper"] = (1960, 1040, 2040, 1680)
# posters and taped sheets (dressing.wall_prints): page sizes in metres
POSTERS = {
    "eeg": ((784, 8, 1204, 602), (0.297, 0.420)),
    "neuron": ((1220, 8, 1640, 602), (0.297, 0.420)),
    "bands": ((1656, 8, 2040, 551), (0.297, 0.420)),
    "blueprint": ((784, 620, 1344, 1016), (0.420, 0.297)),
    "sheet": ((1360, 620, 1640, 1016), (0.210, 0.297)),
    "calendar": ((1656, 620, 1936, 1016), (0.210, 0.297)),
}
for _k, (_c, _m) in POSTERS.items():
    CELLS[_k] = _c
INK_LIGHT = (236, 226, 204)
INK_DARK = (58, 42, 30)
INK_EMBER = (232, 122, 66)


def _np():
    import numpy as np
    return np


def _fbm2(h, w, seed, base=3, octaves=4):
    """Smooth fractal noise in 0..1 (random grids scaled up with Pillow)."""
    np = _np()
    from PIL import Image
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        g = base * 2 ** o
        a = (rng.random((g + 1, max(2, int(g * w / max(h, 1)) + 1))) * 255).astype(np.uint8)
        out += amp * np.asarray(Image.fromarray(a).resize((w, h), Image.BICUBIC), np.float64) / 255.0
        tot += amp
        amp *= 0.5
    return out / tot


def _age(im, seed, weave=0.0, stain=0.10, edge=0.10, fold=False):
    """Wear: stains, darker rubbed edges, an optional cloth weave, fine grain. PIL -> PIL."""
    np = _np()
    from PIL import Image
    a = np.asarray(im.convert("RGB"), np.float64)
    h, w = a.shape[:2]
    rng = np.random.default_rng(seed)
    f = _fbm2(h, w, seed)
    k = 1.0 + stain * (f - 0.55) * 2.0
    blot = np.clip((_fbm2(h, w, seed + 7, base=2, octaves=3) - 0.62) / 0.2, 0, 1)
    k *= 1.0 - 0.5 * stain * blot
    y, x = np.mgrid[0:h, 0:w]
    de = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)).astype(np.float64)
    k *= 1.0 - edge * np.exp(-de / (0.035 * max(w, h)))
    if weave:
        k *= 1.0 + weave * (np.sin(x * 2.4) * 0.5 + np.sin(y * 2.4) * 0.5)
    k *= 1.0 + 0.035 * (rng.random((h, w)) - 0.5)
    if fold:
        for fx in (w // 2,):
            k *= 1.0 - 0.07 * np.exp(-((x - fx) / 1.2) ** 2)
        k *= 1.0 - 0.06 * np.exp(-((y - h // 2) / 1.2) ** 2)
    a = a * k[..., None]
    # stains are warm: a touch more red than blue in the dark patches
    a[..., 2] *= 1.0 - 0.06 * blot
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def _rub(im, seed, amount=0.16):
    """Cloth rubbed pale at the head, the tail and along the joints, with scuffs. PIL -> PIL."""
    np = _np()
    from PIL import Image
    a = np.asarray(im.convert("RGB"), np.float64)
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    ends = np.exp(-np.minimum(y, h - 1 - y) / (0.018 * h))
    sides = np.exp(-np.minimum(x, w - 1 - x) / (0.05 * w))
    scuff = np.clip((_fbm2(h, w, seed + 3, base=5, octaves=3) - 0.63) / 0.12, 0, 1) * 0.6
    m = np.clip(np.maximum(np.maximum(ends, sides * 0.7), scuff) * _fbm2(h, w, seed + 5, base=8, octaves=2) * 1.7, 0, 1)
    pale = a * 0.45 + np.array([196.0, 184.0, 160.0]) * 0.55
    a = a * (1 - amount * 2.2 * m[..., None]) + pale * (amount * 2.2 * m[..., None])
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def _ink(b, key):
    v = b.get(key) or b["ink"]
    return {"light": INK_LIGHT, "dark": INK_DARK, "ember": INK_EMBER}[v]


def _wrap(p, s, f, maxw_px):
    if p.d.textlength(s, font=f) <= maxw_px:
        return [s]
    words = s.split()
    best = None
    for i in range(1, len(words)):
        a, c = " ".join(words[:i]), " ".join(words[i:])
        m = max(p.d.textlength(a, font=f), p.d.textlength(c, font=f))
        if best is None or m < best[0]:
            best = (m, [a, c])
    return best[1]


def _draw_spine(b, i):
    """One spine, as seen from the room: the context line in letterspaced small caps over a serif
    title, both running up the spine, thin paired rules at head and tail, VOL. marks on the pair."""
    from PIL import Image, ImageDraw
    hm, tm = b["h"] * 1000.0, b["t"] * 1000.0
    p = _Page((round(hm * 1.5), round(tm * 1.5)), (b["h"], b["t"]), S=3)
    p.d.rectangle([0, 0, p.im.size[0], p.im.size[1]], fill=b["cloth"])
    ink, tink = _ink(b, "ink"), _ink(b, "title_ink")
    rule = INK_EMBER if b.get("rule") == "ember" else ink
    soft = tuple(int(c * 0.72 + k * 0.28) for c, k in zip(ink, b["cloth"]))
    y0, y1 = tm * 0.17, tm * 0.83
    for x, w, col in ((hm * 0.045, 0.45, rule), (hm * 0.058, 0.2, soft), (hm * 0.955, 0.45, rule), (hm * 0.942, 0.2, soft)):
        p.vrule(x, y0, y1, w, col)
    cs = min(3.6, tm * 0.085)
    ts = min(9.0, tm * 0.20)
    f = p.font("display", ts)
    lines = _wrap(p, b["title"], f, hm * 0.72 * p.k)
    if len(lines) > 1:
        ts *= 0.80
        f = p.font("display", ts)
        lines = _wrap(p, b["title"], f, hm * 0.72 * p.k)
    block = cs + tm * 0.06 + len(lines) * ts * 1.12
    y = (tm - block) / 2 + cs
    cx = hm * (0.53 if b.get("vol") else 0.5)
    p.text(cx, y, b["context"].upper(), "mono_m", cs, soft, track_mm=cs * 0.24, align="center")
    y += tm * 0.06
    for ln in lines:
        y += ts * 1.02
        p.text(cx, y, ln, "display", ts, tink, align="center")
        y += ts * 0.10
    im = p.im.rotate(90, expand=True)
    if b.get("vol"):
        d = ImageDraw.Draw(im)
        fv = p.font("mono_m", min(2.3, tm * 0.07))
        w = d.textlength(b["vol"], font=fv)
        d.text((im.size[0] / 2 - w / 2, im.size[1] - hm * 0.115 * p.k), b["vol"], font=fv, fill=soft)
    im = im.resize(SPINE_PX, Image.LANCZOS)
    return _rub(_age(im, 40 + i, weave=0.035, stain=0.08, edge=0.0), 60 + i)


def _draw_cloth(b, i):
    from PIL import Image
    im = Image.new("RGB", CLOTH_PX, b["cloth"])
    return _rub(_age(im, 80 + i, weave=0.035, stain=0.10, edge=0.0), 90 + i, amount=0.10)


def _draw_titlepage(b, i):
    """The first page under the cover: the title set small, a rule, the context line."""
    pw, ph = (b["d"] - 0.012), (b["h"] - 0.008)
    p = _Page(TITLE_PX, (pw, ph), S=4)
    W, H = pw * 1000.0, ph * 1000.0
    f = p.font("display", 11.5)
    words, lines, cur = b["title"].split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if p.d.textlength(t, font=f) > W * 0.80 * p.k and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    lines.append(cur)
    y = H * 0.30
    for ln in lines:
        p.text(W / 2, y, ln, "display", 11.5, INK, align="center")
        y += 14.5
    p.rule(W / 2 - 16, W / 2 + 16, y - 4.0, 0.7, EMBER)
    p.text(W / 2, y + 7.5, b["context"].upper(), "mono_m", 5.0, FAINT, track_mm=0.9, align="center")
    p.text(W / 2, H * 0.90, "BHAVITH PARNA", "mono_m", 4.6, FAINT, track_mm=1.2, align="center")
    return _age(p.done(), 120 + i, stain=0.06, edge=0.05)


def _draw_bookpaper(size):
    from PIL import Image
    np = _np()
    w, h = size
    rng = np.random.default_rng(9)
    a = np.empty((h, w, 3))
    a[:] = (212, 201, 176)
    a *= (1.0 + 0.05 * (rng.random((h, 1, 1)) - 0.5)) * (1.0 + 0.03 * (rng.random((1, w, 1)) - 0.5))
    return _age(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)), 10, stain=0.08, edge=0.0)


# ---- posters: original graphic prints (no real artwork): his fields as paper on the walls

def _poster(key, bg, S=2):
    (x0, y0, x1, y1), page = POSTERS[key]
    p = _Page((x1 - x0, y1 - y0), page, S=S)
    p.d.rectangle([0, 0, p.im.size[0], p.im.size[1]], fill=bg)
    return p, page[0] * 1000.0, page[1] * 1000.0


def _draw_eeg(_cell):
    """Brain-wave print: eight channels of EEG in ink on toned paper, an alpha burst in ember."""
    import math
    import random
    p, W, H = _poster("eeg", (188, 174, 144))
    rnd = random.Random(4)
    p.text(22, 34, "ALPHA", "display", 21, INK, track_mm=3.0)
    p.text(24, 46, "8 – 12 Hz  ·  EYES CLOSED  ·  OCCIPITAL", "mono_m", 5.2, SOFT, track_mm=0.9)
    p.rule(22, W - 22, 54, 0.8, EMBER)
    names = ["Fp1", "Fp2", "C3", "C4", "P3", "P4", "O1", "O2"]
    for c, nm in enumerate(names):
        yc = 84 + c * 37.0
        p.text(22, yc + 2, nm, "mono_sb", 6.0, SOFT)
        pts, pts2 = [], []
        ph = rnd.uniform(0, 6)
        for k in range(0, 520):
            x = 48 + k * (W - 70) / 520.0
            t = k / 520.0
            burst = math.exp(-((t - 0.58) / 0.13) ** 2) * (0.35 + 0.65 * c / 7.0)
            v = (math.sin(k * 0.21 + ph) * 2.2 + math.sin(k * 0.047 + ph * 2) * 3.0 + rnd.uniform(-1.6, 1.6)
                 + burst * 12.0 * math.sin(k * 0.62 + ph))
            pts.append((x * p.k, (yc - v) * p.k))
        p.d.line(pts, fill=INK, width=max(2, int(0.55 * p.k)))
        if c >= 5:
            seg = [q for q in pts if 0.44 * (W - 70) + 48 <= q[0] / p.k <= 0.72 * (W - 70) + 48]
            p.d.line(seg, fill=EMBER, width=max(2, int(0.75 * p.k)))
    for k in range(6):
        x = 48 + k * (W - 70) / 5.0
        p.vrule(x, 66, H - 46, 0.18, FAINT)
        p.text(x, H - 36, f"{k}s", "mono", 4.6, FAINT, align="center")
    p.text(W - 22, H - 18, "PLATE II  ·  10 µV / DIV", "mono_m", 4.6, SOFT, track_mm=0.8, align="right")
    return _age(p.done(), 201, stain=0.14, edge=0.14, fold=True)


def _draw_neuron(_cell):
    """Graphic poster: a branching cell in cream on faded terracotta, a mustard sun behind it."""
    import math
    import random
    p, W, H = _poster("neuron", (164, 82, 58))
    k = p.k
    rnd = random.Random(11)
    cx, cy = W * 0.5, H * 0.44
    p.d.ellipse([(cx - 88) * k, (cy - 88) * k, (cx + 88) * k, (cy + 88) * k], fill=(204, 156, 70))
    for r in (104, 118):
        p.d.ellipse([(cx - r) * k, (cy - r) * k, (cx + r) * k, (cy + r) * k], outline=(214, 190, 150), width=int(0.6 * k))

    def branch(x, y, ang, ln, w, depth):
        x2, y2 = x + math.cos(ang) * ln, y + math.sin(ang) * ln
        p.d.line([x * k, y * k, x2 * k, y2 * k], fill=(232, 220, 196), width=max(2, int(w * k)))
        if depth > 0:
            for da in (rnd.uniform(0.25, 0.7), -rnd.uniform(0.25, 0.7)):
                branch(x2, y2, ang + da, ln * rnd.uniform(0.62, 0.8), w * 0.68, depth - 1)
        else:
            p.d.ellipse([(x2 - 1.4) * k, (y2 - 1.4) * k, (x2 + 1.4) * k, (y2 + 1.4) * k], fill=(232, 220, 196))

    for a in range(7):
        branch(cx, cy, a * 0.9 + 0.3, 38, 3.4, 4)
    branch(cx, cy, 1.45, 120, 4.2, 2)                      # the axon, down the page
    p.d.ellipse([(cx - 17) * k, (cy - 17) * k, (cx + 17) * k, (cy + 17) * k], fill=(232, 220, 196))
    p.d.ellipse([(cx - 7) * k, (cy - 7) * k, (cx + 7) * k, (cy + 7) * k], fill=(88, 40, 30))
    p.d.rectangle([0, (H - 86) * k, W * k, H * k], fill=(88, 40, 30))
    p.text(W / 2, H - 50, "SYNAPSE", "display", 30, (232, 220, 196), track_mm=6.0, align="center")
    p.text(W / 2, H - 28, "SIGNALS  ·  CIRCUITS  ·  HANDS", "mono_m", 6.4, (204, 156, 70), track_mm=1.4, align="center")
    return _age(p.done(), 202, stain=0.16, edge=0.16)


def _draw_bands(_cell):
    """Graphic poster: the five EEG bands as stacked colour fields, each with its wave."""
    import math
    p, W, H = _poster("bands", (40, 38, 40))
    k = p.k
    rows = [("DELTA", "0.5–4", (62, 82, 104), 1.0), ("THETA", "4–8", (46, 98, 96), 2.2),
            ("ALPHA", "8–12", (196, 150, 58), 4.0), ("BETA", "12–30", (172, 84, 58), 8.0),
            ("GAMMA", "30+", (122, 46, 64), 16.0)]
    top, bh = 62.0, (H - 62.0 - 40.0) / 5.0
    p.text(20, 40, "FIVE BANDS", "display", 22, (232, 220, 196), track_mm=3.2)
    for i, (nm, hz, col, fq) in enumerate(rows):
        y0 = top + i * bh
        p.d.rectangle([14 * k, y0 * k, (W - 14) * k, (y0 + bh - 5) * k], fill=col)
        pts = [((20 + t * (W - 40) / 400.0) * k,
                (y0 + bh * 0.56 + math.sin(t / 400.0 * fq * 2 * math.pi) * bh * 0.20) * k) for t in range(401)]
        p.d.line(pts, fill=(236, 226, 204), width=max(2, int(1.1 * k)))
        p.text(20, y0 + 14, nm, "mono_sb", 8.0, (236, 226, 204), track_mm=1.6)
        p.text(W - 20, y0 + 14, hz + " Hz", "mono_m", 6.6, (236, 226, 204), align="right")
    p.text(20, H - 16, "NEUROTECH LAB  ·  WALL CHART No. 3", "mono_m", 5.6, (170, 160, 140), track_mm=0.9)
    return _age(p.done(), 203, stain=0.10, edge=0.12, fold=True)


def _draw_blueprint(_cell):
    """Drone blueprint: a quadcopter in plan, pale lines on a faded slate-teal ground."""
    import math
    p, W, H = _poster("blueprint", (62, 88, 98))
    k = p.k
    ln, dim = (214, 222, 214), (150, 176, 176)
    lw = max(2, int(0.7 * k))
    for g in range(0, int(W), 20):
        p.vrule(g, 0, H, 0.15, (74, 100, 110))
    for g in range(0, int(H), 20):
        p.rule(0, W, g, 0.15, (74, 100, 110))
    p.d.rectangle([10 * k, 10 * k, (W - 10) * k, (H - 10) * k], outline=ln, width=lw)
    cx, cy, arm, rr = W * 0.40, H * 0.50, 78.0, 44.0
    for a in (45, 135, 225, 315):
        ex, ey = cx + arm * math.cos(math.radians(a)), cy + arm * math.sin(math.radians(a))
        p.d.line([cx * k, cy * k, ex * k, ey * k], fill=ln, width=int(2.6 * k))
        p.d.ellipse([(ex - rr) * k, (ey - rr) * k, (ex + rr) * k, (ey + rr) * k], outline=ln, width=lw)
        p.d.ellipse([(ex - rr + 5) * k, (ey - rr + 5) * k, (ex + rr - 5) * k, (ey + rr - 5) * k], outline=dim, width=max(1, lw // 2))
        p.d.ellipse([(ex - 7) * k, (ey - 7) * k, (ex + 7) * k, (ey + 7) * k], outline=ln, width=lw)
        p.cross(ex, ey, 12, 0.3, dim)
    p.d.rounded_rectangle([(cx - 30) * k, (cy - 22) * k, (cx + 30) * k, (cy + 22) * k], radius=6 * k,
                          fill=(62, 88, 98), outline=ln, width=lw)
    p.d.rectangle([(cx - 14) * k, (cy - 9) * k, (cx + 14) * k, (cy + 9) * k], outline=dim, width=max(1, lw // 2))
    p.rule(cx - arm * 0.707, cx + arm * 0.707, cy + arm * 0.707 + rr + 16, 0.3, dim)
    for sx in (-1, 1):
        p.vrule(cx + sx * arm * 0.707, cy + arm * 0.707 + rr + 10, cy + arm * 0.707 + rr + 22, 0.3, dim)
    p.text(cx, cy + arm * 0.707 + rr + 30, "110 mm  MOTOR TO MOTOR", "mono_m", 5.2, dim, align="center")
    tx = W * 0.72
    p.text(tx, 44, "QUAD  /  BCI", "mono_sb", 11.5, ln, track_mm=1.5)
    p.rule(tx, W - 22, 51, 0.5, ln)
    y = 68
    for a, c in (("FRAME", "X, 110 mm"), ("MOTORS", "4 x 1104"), ("PROPS", "2.5 in, ducted"), ("LINK", "LSL → MAVLink"),
                 ("INPUT", "mVEP, 4 class"), ("MASS", "86 g")):
        p.text(tx, y, a, "mono_m", 5.4, dim, track_mm=0.8)
        p.text(W - 22, y, c, "mono", 5.4, ln, align="right")
        y += 13
    p.d.rectangle([tx * k, (H - 74) * k, (W - 22) * k, (H - 22) * k], outline=ln, width=lw)
    p.rule(tx, W - 22, H - 48, 0.3, ln)
    p.text(tx + 4, H - 56, "DRAWN  B.P.", "mono_m", 5.0, ln)
    p.text(tx + 4, H - 30, "SHEET 1 / 3   SCALE 1:1", "mono_m", 5.0, ln)
    return _age(p.done(), 204, stain=0.16, edge=0.10, fold=True)


def _draw_sheet(_cell):
    """A torn-off notebook sheet: a filter sketch and a list, in pencil grey and ember."""
    import math
    p, W, H = _poster("sheet", (192, 182, 156))
    k = p.k
    for g in range(24, int(H), 9):
        p.rule(10, W - 10, g, 0.14, (176, 186, 190))
    p.vrule(26, 0, H, 0.2, (206, 150, 140))
    pen = (66, 64, 70)
    p.text(34, 30, "bandpass 8-30", "serif_i", 9.5, pen)
    pts = [((36 + t) * k, (92 - 44 * math.exp(-((t - 70) / 26.0) ** 4)) * k) for t in range(0, 150)]
    p.d.line(pts, fill=pen, width=max(2, int(0.6 * k)))
    p.rule(34, 190, 94, 0.4, pen)
    p.vrule(36, 40, 96, 0.4, pen)
    y = 128
    for txt, done in (("re-reference Cz", True), ("notch 50", True), ("epoch -200..800", True), ("LDA vs. CSP?", False),
                      ("fly it.", False)):
        p.d.rectangle([34 * k, (y - 7) * k, 41 * k, y * k], outline=pen, width=max(1, int(0.3 * k)))
        if done:
            p.d.line([34 * k, (y - 4) * k, 37 * k, y * k, 43 * k, (y - 10) * k], fill=EMBER, width=max(2, int(0.6 * k)))
        p.text(48, y, txt, "serif_i", 8.6, pen)
        y += 27
    p.d.ellipse([120 * k, 232 * k, 196 * k, 262 * k], outline=EMBER, width=max(2, int(0.7 * k)))
    p.text(158, 252, "62 %!", "serif_i", 10.5, EMBER, align="center")
    return _age(p.done(), 205, stain=0.14, edge=0.10, fold=True)


def _draw_calendar(_cell):
    """A month sheet with days crossed off and one ringed."""
    p, W, H = _poster("calendar", (194, 182, 154))
    k = p.k
    p.d.rectangle([0, 0, W * k, 58 * k], fill=(150, 62, 44))
    p.text(W / 2, 40, "NOVEMBER", "display", 19, (236, 226, 204), track_mm=3.4, align="center")
    cw, ch, x0, y0 = (W - 28) / 7.0, 34.0, 14.0, 84.0
    for i, dn in enumerate("MTWTFSS"):
        p.text(x0 + cw * (i + 0.5), 76, dn, "mono_sb", 5.6, FAINT, align="center")
    for d in range(1, 31):
        c, r = (d + 5) % 7, (d + 5) // 7
        x, y = x0 + cw * c, y0 + ch * r
        p.d.rectangle([x * k, y * k, (x + cw) * k, (y + ch) * k], outline=(170, 160, 140), width=max(1, int(0.2 * k)))
        p.text(x + 3, y + 10, str(d), "mono_m", 6.4, SOFT)
        if d < 18:
            p.d.line([(x + 5) * k, (y + 28) * k, (x + cw - 5) * k, (y + 12) * k], fill=(66, 64, 70), width=max(2, int(0.5 * k)))
        if d == 25:
            p.d.ellipse([(x + 1) * k, (y + 2) * k, (x + cw - 1) * k, (y + ch - 2) * k], outline=EMBER, width=max(2, int(0.9 * k)))
    p.text(W / 2, H - 16, "demo day", "serif_i", 9.0, EMBER, align="center")
    return _age(p.done(), 206, stain=0.12, edge=0.10)


def _cells_to_draw():
    out = [("cv", _draw_cv), ("eeg", _draw_eeg), ("neuron", _draw_neuron), ("bands", _draw_bands),
           ("blueprint", _draw_blueprint), ("sheet", _draw_sheet), ("calendar", _draw_calendar),
           ("bookpaper", lambda c: _draw_bookpaper(c))]
    for i, b in enumerate(BOOKS):
        out.append((f"spine:{b['slug']}", lambda c, b=b, i=i: _draw_spine(b, i)))
        out.append((f"cloth:{b['slug']}", lambda c, b=b, i=i: _draw_cloth(b, i)))
        out.append((f"title:{b['slug']}", lambda c, b=b, i=i: _draw_titlepage(b, i)))
    return out


def write_atlas(out_path):
    """Write the atlas JPEG with Pillow (system python). Returns the path."""
    import numpy as np
    from PIL import Image
    atlas = np.zeros((SIZE[1], SIZE[0], 3), np.uint8)
    atlas[:] = PAPER
    for key, draw in _cells_to_draw():
        x0, y0, x1, y1 = CELLS[key]
        a = np.asarray(draw((x1 - x0, y1 - y0)).convert("RGB"))
        assert a.shape[:2] == (y1 - y0, x1 - x0), (key, a.shape, (y1 - y0, x1 - x0))
        g = GUTTER
        a = np.pad(a, ((g, g), (g, g), (0, 0)), mode="edge")
        ys, xs = max(0, y0 - g), max(0, x0 - g)
        ye, xe = min(SIZE[1], y1 + g), min(SIZE[0], x1 + g)
        atlas[ys:ye, xs:xe] = a[ys - (y0 - g):a.shape[0] - ((y1 + g) - ye), xs - (x0 - g):a.shape[1] - ((x1 + g) - xe)]
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(atlas).save(out_path, "JPEG", quality=QUALITY, optimize=True, progressive=True, subsampling=0)
    return out_path


# ----------------------------------------------------------------------------- Blender side

def material():
    """The shared `paper_prints` material (base colour = the atlas on UV0), built once per run.
    The JPEG is cached in .work/build/tex and rebuilt when VERSION changes."""
    import bpy
    from . import surfaces as S
    m = bpy.data.materials.get("paper_prints")
    if m is not None:
        return m
    jpg = S.TEX_DIR / "paper_prints.jpg"
    stamp = S.TEX_DIR / "paper_prints.version"
    if not jpg.exists() or not stamp.exists() or stamp.read_text().strip() != str(VERSION):
        p = subprocess.run([S._system_python(), "-P", str(Path(__file__).resolve()), str(jpg)],
                           capture_output=True, text=True)
        if p.returncode != 0:
            raise RuntimeError(f"print atlas failed: {p.stderr[-1200:]}")
        stamp.write_text(str(VERSION))
    return S.image_material("paper_prints", jpg, roughness=0.85)


def set_page_uv(builder, faces, key, st):
    """UV0 of `faces` (bmesh faces on a Builder) from st(vertex) -> (s, t) page coordinates."""
    bm = builder.bm
    uvl = bm.loops.layers.uv.get("uv0") or bm.loops.layers.uv.new("uv0")
    for f in faces:
        for lp in f.loops:
            lp[uvl].uv = page_uv(key, *st(lp.vert.co))


def sheet(builder, key, x0, x1, z0, z1, y_front, y_back, M, edge, back):
    """A flat printed sheet on a Builder: a closed box whose front face (y = y_front, facing -Y)
    carries the page `key` upright (x0..x1, z0..z1 = the page), edges painted `edge`, back
    `back`; then M. One face of paper for the light map, the print only in the base colour."""
    import bmesh
    from mathutils import Vector
    bm = builder.bm
    uvl = bm.loops.layers.uv.get("uv0") or bm.loops.layers.uv.new("uv0")
    corners = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    fr = [bm.verts.new(M @ Vector((x, y_front, z))) for x, z in corners]
    bk = [bm.verts.new(M @ Vector((x, y_back, z))) for x, z in corners]
    front = bm.faces.new(fr)
    rear = bm.faces.new(bk[::-1])
    sides = [bm.faces.new((fr[(i + 1) % 4], fr[i], bk[i], bk[(i + 1) % 4])) for i in range(4)]
    allf = [front, rear] + sides
    bmesh.ops.recalc_face_normals(bm, faces=allf)
    builder._tag([front], material(), False)
    builder._tag([rear], back, False)
    builder._tag(sides, edge, False)
    st = {v: ((x - x0) / (x1 - x0), (z - z0) / (z1 - z0)) for v, (x, z) in zip(fr, corners)}
    for lp in front.loops:
        lp[uvl].uv = page_uv(key, *st[lp.vert])
    return front


if __name__ == "__main__":
    print(write_atlas(sys.argv[1] if len(sys.argv) > 1 else "paper_prints.jpg"))
