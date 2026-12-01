"""Light-map codec, fill and tone mapping. Pure numpy: no bpy, no PIL at import.

Used in two places:
  * inside Blender (bake.py imports it for fill/dilate and the AgX tone map), and
  * as a command-line tool run by the system python3 -P (Pillow with AVIF is in the user site, so not -I), which has PIL with AVIF/WebP
    and scikit-image (Blender's own Python may not):

      python3 -P room-src/lib/lmcodec.py encode  <master.npz> <out_stem> [--format avif] [--quality 90]
      python3 -P room-src/lib/lmcodec.py evaluate <master.npz> <out_dir> --albedo 0.6 --exposure 1.0
      python3 -P room-src/lib/lmcodec.py compare <cycles.png> <browser.png> <out.jpg>

Light-map values ("L") are what Cycles bakes as DIFFUSE with Direct+Indirect and no
Color: outgoing radiance per unit albedo, so a surface shows  albedo * L.
three.js wants irradiance E = pi * L (MeshStandardMaterial divides by pi).

Chosen web encoding, "log2-rgb8" (see plan/reviews/blender-api.md for the test):
    stored  v = round(255 * (log2(L) - lo) / (hi - lo))   per channel, 8-bit, AVIF 4:4:4
    decode  L = exp2(lo + (v / 255) * (hi - lo))           lo/hi per file, in the manifest
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

# ----------------------------------------------------------------------------- encoding

ENCODING = "log2-rgb8"          # the name the engine switches on (manifest "encoding.name")
DEFAULT_FORMAT = "avif"
DEFAULT_QUALITY = 90
MAX_STOPS = 16.0                # lo is never more than this many stops below hi
HI_CAP = 6.0                    # log2: bakes are clamped to L <= 64 (white at any sane exposure)


def log_range(L: np.ndarray, mask: np.ndarray) -> tuple[float, float]:
    """Pick [lo, hi] (log2) for one light map. hi: half a stop above the 99.9th percentile of
    the brightest channel (never above the true max), so a tiny hot spot right next to a bulb,
    usually hidden inside a shade, clips instead of stretching the range; lo: the 0.1th
    percentile of luminance inside islands, never more than MAX_STOPS below hi."""
    vals = L[mask]
    mxc = vals.max(-1) if vals.size else np.ones(1)
    mx = float(mxc.max())
    p = float(np.percentile(mxc, 99.9))
    hi = min(math.log2(max(min(p * 2 ** 0.5, mx * 1.035), 1e-6)), HI_CAP)
    lum = (0.2126 * vals[:, 0] + 0.7152 * vals[:, 1] + 0.0722 * vals[:, 2]) if vals.size else np.ones(1)
    pos = lum[lum > 0]
    p = float(np.percentile(pos, 0.1)) if pos.size else 2.0 ** (hi - MAX_STOPS)
    lo = max(math.log2(max(p, 1e-12)) - 0.25, hi - MAX_STOPS)
    return round(lo, 4), round(hi, 4)


def encode_log(L, lo, hi, dither=False, seed=0):
    v = (np.log2(np.maximum(L, 2.0 ** lo)) - lo) / (hi - lo)
    v = np.clip(v, 0.0, 1.0) * 255.0
    if dither:  # TPDF dither, +-1 LSB
        rng = np.random.default_rng(seed)
        v = v + rng.random(v.shape) - rng.random(v.shape)
    return np.clip(np.rint(v), 0, 255).astype(np.uint8)


def decode_log(v8, lo, hi):
    return np.exp2(lo + (v8.astype(np.float64) / 255.0) * (hi - lo))


def encode_sqrt(L, scale):
    v = np.sqrt(np.clip(L / scale, 0.0, 1.0)) * 255.0
    return np.clip(np.rint(v), 0, 255).astype(np.uint8)


def decode_sqrt(v8, scale):
    return (v8.astype(np.float64) / 255.0) ** 2 * scale


def encode_rgbm(L, M):
    """RGBM on sqrt(L): s = sqrt(L); a = ceil(max(s)/M*255)/255; rgb = s/(a*M)."""
    s = np.sqrt(np.maximum(L, 0.0))
    a = np.clip(np.max(s, axis=-1, keepdims=True) / M, 1.0 / 255.0, 1.0)
    a = np.ceil(a * 255.0) / 255.0
    rgb = np.clip(s / (a * M), 0.0, 1.0)
    return np.concatenate([np.rint(rgb * 255), np.rint(a * 255)], axis=-1).astype(np.uint8)


def decode_rgbm(v8, M):
    v = v8.astype(np.float64) / 255.0
    s = v[..., :3] * v[..., 3:4] * M
    return s * s


# ----------------------------------------------------------------------------- fill

def _neighbour_sum(a):
    """Sum of the 8 neighbours of each pixel (zero padded). a: HxW or HxWxC."""
    pad = [(1, 1), (1, 1)] + [(0, 0)] * (a.ndim - 2)
    p = np.pad(a, pad)
    h, w = a.shape[:2]
    out = np.zeros_like(a)
    for dy in (0, 1, 2):
        for dx in (0, 1, 2):
            if dy == 1 and dx == 1:
                continue
            out += p[dy:dy + h, dx:dx + w]
    return out


def dilate(img, mask, iters):
    """Grow valid pixels outward by `iters` pixels; each new pixel is the mean of its valid
    neighbours (like Blender's EXTEND margin). Returns (img, grown_mask)."""
    img = img.astype(np.float32, copy=True)
    m = mask.astype(bool, copy=True)
    for _ in range(int(iters)):
        mf = m.astype(np.float32)
        cnt = _neighbour_sum(mf)
        acc = _neighbour_sum(img * mf[..., None])
        new = (~m) & (cnt > 0)
        if not new.any():
            break
        img[new] = acc[new] / cnt[new][:, None]
        m |= new
    return img, m


def push_pull(img, mask):
    """Fill every pixel outside `mask` from a mip pyramid of the valid pixels."""
    img = img.astype(np.float32)
    w = mask.astype(np.float32)
    levels = []
    v = img * w[..., None]
    while True:
        levels.append((v, w))
        h, wd = w.shape
        if h <= 1 and wd <= 1:
            break
        ph, pw = h + (h & 1), wd + (wd & 1)
        v2 = np.zeros((ph, pw, v.shape[2]), np.float32); v2[:h, :wd] = v
        w2 = np.zeros((ph, pw), np.float32); w2[:h, :wd] = w
        v = v2.reshape(ph // 2, 2, pw // 2, 2, -1).sum(axis=(1, 3))
        w = w2.reshape(ph // 2, 2, pw // 2, 2).sum(axis=(1, 3))
    # pull, coarse to fine
    v, w = levels[-1]
    cur = np.where(w[..., None] > 0, v / np.maximum(w, 1e-12)[..., None], 0.0)
    for v, w in reversed(levels[:-1]):
        h, wd = w.shape
        up = np.repeat(np.repeat(cur, 2, axis=0), 2, axis=1)[:h, :wd]
        here = v / np.maximum(w, 1e-12)[..., None]
        cur = np.where(w[..., None] > 0, here, up)
    out = img.copy()
    out[~mask] = cur[~mask]
    return out


def fill(img, mask, dilate_px=8):
    """Dilate islands by `dilate_px`, then push-pull fill the rest: no black or NaN texels
    anywhere in the atlas, so bilinear filtering and mips never pull in black."""
    img = np.where(np.isfinite(img), img, 0.0).astype(np.float32)
    img, grown = dilate(img, mask, dilate_px)
    return push_pull(img, grown)


# ----------------------------------------------------------------------------- seam stitching

LOG_FLOOR = 2.0 ** -20          # log2 of black texels for stitching (far below any encoding's lo)


def _footprint(x, y, size):
    """Bilinear texel indices (n, 4) and weights (n, 4) at texel-space points (x = u*size - 0.5)."""
    x0 = np.floor(x).astype(np.int64)
    y0 = np.floor(y).astype(np.int64)
    fx, fy = x - x0, y - y0
    idx, w = [], []
    for dy, dx, ww in ((0, 0, (1 - fx) * (1 - fy)), (0, 1, fx * (1 - fy)), (1, 0, (1 - fx) * fy), (1, 1, fx * fy)):
        idx.append(np.clip(y0 + dy, 0, size - 1) * size + np.clip(x0 + dx, 0, size - 1))
        w.append(ww)
    return np.stack(idx, 1), np.stack(w, 1)


def stitch(L, mask, pairs, *, weight=8.0, margin_weight=0.1, iters=400, tol=1e-8,
           max_step=None, max_move_island=None, max_move_margin=None, hull=True, hull_slack=0.25):
    """Least-squares seam stitching. `pairs` (n, 4) = texel-space points (xa, ya, xb, yb): one
    surface point on a smooth UV seam, seen from the two islands. Texels in the two bilinear
    footprints move until both interpolate to the same value, in log2 space, which is the
    space the GPU filters in (the texture stores log2 codes). The data term keeps island
    texels near the bake (weight 1) and lets margin texels move more (margin_weight); the
    seam term has `weight`. Solved per channel by Jacobi-preconditioned conjugate gradients.

    Look pass 4 (sparkle texels): the solve may blend light, never invent it. Margin texels
    weigh only a few percent in a footprint, so chasing a sample's last bit of mismatch the
    unbounded solve pushed some by 5 to 20 stops, up to the 64 cap, and every pixel that
    sampled one at an island's edge lit up as a white dot (window sash edges, the lamp shade's
    rim). With `hull` every texel is clamped to the range of the island texels it is stitched
    with (both footprints of every sample it takes part in), +-`hull_slack` stops. On the
    look4 fast bake this keeps every seam sample of the smooth-seam judge within 4 display
    codes (as unbounded) while the brightest margin texel stays where it was before stitching.
    (`max_step` / `max_move_*` were a first try: leaving samples steeper than 1 stop alone
    left a third of the wall and furniture seams visibly stepped; kept for experiments.)
    Returns (L_stitched, report) with the seam steps before/after in stops (max over RGB)."""
    size = L.shape[0]
    pairs = np.asarray(pairs, np.float64).reshape(-1, 4)
    empty = {"pairs": 0, "texels": 0, "step_before_mean": 0.0, "step_before_max": 0.0,
             "step_after_mean": 0.0, "step_after_max": 0.0, "cg_iters": 0, "skipped_steep": 0,
             "hull_clamped": 0}
    if not len(pairs):
        return L, empty
    ia, wa = _footprint(pairs[:, 0], pairs[:, 1], size)
    ib, wb = _footprint(pairs[:, 2], pairs[:, 3], size)
    skipped = 0
    if max_step is not None:
        lg = np.log2(np.maximum(L.reshape(-1, 3).astype(np.float64), LOG_FLOOR))
        step0 = np.abs(np.einsum("nk,nkc->nc", wa, lg[ia]) - np.einsum("nk,nkc->nc", wb, lg[ib])).max(-1)
        keep = step0 <= max_step
        skipped = int((~keep).sum())
        pairs, ia, wa, ib, wb = pairs[keep], ia[keep], wa[keep], ib[keep], wb[keep]
        if not len(pairs):
            return L, dict(empty, skipped_steep=skipped)
    uniq, inv = np.unique(np.concatenate([ia, ib], 1), return_inverse=True)
    k, n = len(pairs), len(uniq)
    rows = np.repeat(np.arange(k), 8)
    cols = inv.reshape(-1)
    vals = np.concatenate([wa, -wb], 1).reshape(-1)
    flat = L.reshape(-1, 3)
    x0 = np.log2(np.maximum(flat[uniq].astype(np.float64), LOG_FLOOR))
    d = np.where(mask.reshape(-1)[uniq], 1.0, float(margin_weight))
    v2 = vals * weight
    diag = d + np.bincount(cols, v2 * v2, minlength=n)
    seam = lambda x: np.bincount(rows, vals * x[cols], minlength=k)          # A-side minus B-side
    op = lambda x: d * x + np.bincount(cols, v2 * np.bincount(rows, v2 * x[cols], minlength=k)[rows], minlength=n)
    out = x0.copy()
    its = 0
    for ch in range(3):
        b = d * x0[:, ch]
        x = x0[:, ch].copy()
        r = b - op(x)
        z = r / diag
        p = z.copy()
        rz = r @ z
        bn = np.linalg.norm(b) or 1.0
        for it in range(iters):
            ap = op(p)
            alpha = rz / (p @ ap)
            x += alpha * p
            r -= alpha * ap
            if np.linalg.norm(r) < tol * bn:
                break
            z = r / diag
            rz2 = r @ z
            p = z + (rz2 / rz) * p
            rz = rz2
        its = max(its, it + 1)
        out[:, ch] = x
    isl = mask.reshape(-1)[uniq]
    if max_move_island is not None or max_move_margin is not None:
        lim = np.where(isl, float(max_move_island or 99.0), float(max_move_margin or 99.0))[:, None]
        out = np.clip(out, x0 - lim, x0 + lim)
    clamped = 0
    if hull:
        # every texel stays inside the range of the island texels it is stitched with (both
        # footprints of every sample it takes part in), so the solve blends light, never invents it
        fi = inv.reshape(k, 8)
        isl8 = isl[fi]
        big = np.float64(1e9)
        lo = np.full((n, 3), big); hi = np.full((n, 3), -big)
        for c in range(3):
            v = x0[:, c][fi]
            smin = np.where(isl8, v, big).min(1)
            smax = np.where(isl8, v, -big).max(1)
            np.minimum.at(lo[:, c], fi.reshape(-1), np.repeat(smin, 8))
            np.maximum.at(hi[:, c], fi.reshape(-1), np.repeat(smax, 8))
        none = lo[:, 0] > hi[:, 0]
        lo[none] = x0[none]; hi[none] = x0[none]
        lo -= hull_slack; hi += hull_slack
        clamped = int(((out < lo) | (out > hi)).any(1).sum())
        out = np.clip(out, lo, hi)
    before = np.max([np.abs(seam(x0[:, c])) for c in range(3)], 0)
    after = np.max([np.abs(seam(out[:, c])) for c in range(3)], 0)
    res = flat.copy()
    res[uniq] = np.minimum(np.exp2(out), 2.0 ** HI_CAP).astype(np.float32)
    return res.reshape(L.shape), {
        "pairs": int(k), "texels": int(n), "cg_iters": int(its), "skipped_steep": skipped, "hull_clamped": clamped,
        "step_before_mean": round(float(before.mean()), 4), "step_before_max": round(float(before.max()), 3),
        "step_after_mean": round(float(after.mean()), 4), "step_after_max": round(float(after.max()), 3)}


# ----------------------------------------------------------------------------- tone mapping

# three.js r185 AgXToneMapping, ported line by line (tonemapping_pars_fragment.glsl.js).
# GLSL mat3(a, b, c) has columns a, b, c; for row vectors  out = v @ np.array([a, b, c]).
_REC2020_TO_SRGB = np.array([[1.6605, -0.1246, -0.0182], [-0.5876, 1.1329, -0.1006], [-0.0728, -0.0083, 1.1187]])
_SRGB_TO_REC2020 = np.array([[0.6274, 0.0691, 0.0164], [0.3293, 0.9195, 0.0880], [0.0433, 0.0113, 0.8956]])
_AGX_INSET = np.array([[0.856627153315983, 0.137318972929847, 0.11189821299995],
                       [0.0951212405381588, 0.761241990602591, 0.0767994186031903],
                       [0.0482516061458583, 0.101439036467562, 0.811302368396859]])
_AGX_OUTSET = np.array([[1.1271005818144368, -0.1413297634984383, -0.14132976349843826],
                        [-0.11060664309660323, 1.157823702216272, -0.11060664309660294],
                        [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405]])
_AGX_MIN_EV, _AGX_MAX_EV = -12.47393, 4.026069


def agx(rgb, exposure=1.0):
    """Linear-sRGB scene radiance -> linear-sRGB display value in [0,1], as three.js does."""
    c = np.asarray(rgb, np.float64)[..., :3] * exposure
    c = c @ _SRGB_TO_REC2020
    c = c @ _AGX_INSET
    c = np.log2(np.maximum(c, 1e-10))
    c = np.clip((c - _AGX_MIN_EV) / (_AGX_MAX_EV - _AGX_MIN_EV), 0.0, 1.0)
    x2 = c * c; x4 = x2 * x2
    c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232
    c = c @ _AGX_OUTSET
    c = np.power(np.maximum(c, 0.0), 2.2)
    c = c @ _REC2020_TO_SRGB
    return np.clip(c, 0.0, 1.0)


def srgb_oetf(c):
    """three.js sRGBTransferOETF."""
    c = np.asarray(c, np.float64)
    return np.where(c <= 0.0031308, c * 12.92, np.power(np.maximum(c, 0), 0.41666) * 1.055 - 0.055)


def display8(rgb_linear, exposure=1.0):
    """Scene-linear radiance -> 8-bit display codes (AgX + sRGB), as a three.js canvas shows it."""
    return np.clip(np.rint(srgb_oetf(agx(rgb_linear, exposure)) * 255.0), 0, 255).astype(np.uint8)


# ----------------------------------------------------------------------------- I/O (system python)

def load_master(npz_path):
    d = np.load(npz_path)
    return d["L"].astype(np.float32), d["mask"].astype(bool)


def _pil():
    from PIL import Image  # system python3 only
    return Image


def _save(arr8, path, fmt, quality):
    """arr8: HxWx3|4 uint8, row 0 = top of the image."""
    Image = _pil()
    mode = "RGBA" if arr8.shape[-1] == 4 else "RGB"
    im = Image.fromarray(arr8, mode)
    path = Path(path)
    if fmt == "avif":
        im.save(path, "AVIF", quality=quality, subsampling="4:4:4", speed=4)
    elif fmt == "avif420":
        im.save(path, "AVIF", quality=quality, subsampling="4:2:0", speed=4)
    elif fmt == "webp":
        im.save(path, "WEBP", quality=quality, method=6)
    elif fmt == "webpll":
        im.save(path, "WEBP", lossless=True, quality=100, method=6, exact=True)
    elif fmt == "png":
        im.save(path, "PNG", optimize=True)
    else:
        raise ValueError(fmt)
    return path.stat().st_size


def _load8(path):
    Image = _pil()
    im = Image.open(path)
    im = im.convert("RGBA" if im.mode in ("RGBA", "LA") else "RGB")
    return np.asarray(im)


def encode_file(npz_path, out_stem, fmt=DEFAULT_FORMAT, quality=DEFAULT_QUALITY):
    """Encode one master with the chosen encoding. Returns the manifest fragment."""
    L, mask = load_master(npz_path)
    lo, hi = log_range(L, mask)
    v8 = encode_log(L, lo, hi)
    v8 = np.flipud(v8)  # master rows are Blender's (bottom first); files are top first
    ext = {"avif": "avif", "avif420": "avif", "webp": "webp", "webpll": "webp", "png": "png"}[fmt]
    out = Path(f"{out_stem}.{ext}")
    nbytes = _save(v8, out, fmt, quality)
    # round-trip error report (display codes at a mid albedo, exposure 1)
    back = np.flipud(_load8(out))[..., :3]
    Ld = decode_log(back, lo, hi)
    # error in display codes (albedo 0.6, exposure 1) over texels inside the encoded range;
    # texels above 2^hi are clipped by design and counted separately
    clipped = mask & (L.max(-1) > 2.0 ** hi)
    sel = mask & ~clipped
    ref = display8(L[sel] * 0.6); got = display8(Ld[sel] * 0.6)
    err = np.abs(ref.astype(int) - got.astype(int)).max(-1)
    return {"file": out.name, "bytes": int(nbytes), "lo": lo, "hi": hi,
            "clipped_share": round(float(clipped.sum() / max(mask.sum(), 1)), 5),
            "roundtrip_max_code_err": int(err.max()) if err.size else 0,
            "roundtrip_p999_code_err": float(np.percentile(err, 99.9)) if err.size else 0.0,
            "roundtrip_mean_code_err": round(float(err.mean()), 3) if err.size else 0.0}


def ssim(a8, b8):
    """Mean SSIM (Wang et al. 2004: 11x11 Gaussian window, sigma 1.5) on BT.709 luma."""
    from skimage.metrics import structural_similarity
    def luma(x):
        x = x[..., :3].astype(np.float64)
        return 0.2126 * x[..., 0] + 0.7152 * x[..., 1] + 0.0722 * x[..., 2]
    return float(structural_similarity(luma(a8), luma(b8), data_range=255.0, gaussian_weights=True,
                                       sigma=1.5, use_sample_covariance=False))


def compare(cycles_png, browser_png, out_jpg):
    Image = _pil()
    a = _load8(cycles_png)[..., :3]; b = _load8(browser_png)[..., :3]
    if a.shape != b.shape:
        b = np.asarray(Image.fromarray(b).resize((a.shape[1], a.shape[0]), Image.LANCZOS))
    s = ssim(a, b)
    s_rgb = float(np.mean([ssim(np.repeat(a[..., i:i + 1], 3, -1), np.repeat(b[..., i:i + 1], 3, -1)) for i in range(3)]))
    diff = np.abs(a.astype(int) - b.astype(int)).sum(-1)
    mean_abs = float(np.abs(a.astype(int) - b.astype(int)).mean())
    heat = np.clip(diff * 4, 0, 255).astype(np.uint8)
    heat = np.stack([heat, heat // 2, 255 - heat], -1)
    h, w = a.shape[:2]
    sheet = Image.new("RGB", (w * 2, h + h // 2), (20, 20, 20))
    sheet.paste(Image.fromarray(a), (0, 0)); sheet.paste(Image.fromarray(b), (w, 0))
    sheet.paste(Image.fromarray(heat).resize((w // 2, h // 2)), (w // 2 + w // 4, h))
    try:
        from PIL import ImageDraw
        d = ImageDraw.Draw(sheet)
        d.text((12, 10), "Cycles (AgX via three.js formula)", fill=(255, 255, 255))
        d.text((w + 12, 10), "three.js r185 + baked light map (Chrome/SwiftShader)", fill=(255, 255, 255))
        d.text((w // 2 + w // 4 + 8, h + 8), f"|diff| x4   SSIM(luma) {s:.4f}   SSIM(rgb mean) {s_rgb:.4f}", fill=(255, 255, 255))
    except Exception:
        pass
    sheet.save(out_jpg, "JPEG", quality=90)
    return {"ssim_luma": round(s, 4), "ssim_rgb_mean": round(s_rgb, 4), "mean_abs_err_8bit": round(mean_abs, 2)}


# ----------------------------------------------------------------------------- encoding evaluation

def evaluate(npz_path, out_dir, albedo=0.6, exposure=1.0, region=None):
    """Try every candidate encoding on one master; report bytes and display-code error.

    Error is measured where it is seen: albedo * L through AgX + sRGB to 8-bit display codes,
    compared with the float master. `region` = (y0, y1, x0, x1) in master rows (bottom first)
    selects the dark gradient that the banding verdict is about; a 4x bilinear magnification
    of it is written per candidate for eyeballing, plain and contrast-stretched."""
    Image = _pil()
    out_dir = Path(out_dir); out_dir.mkdir(parents=True, exist_ok=True)
    L, mask = load_master(npz_path)
    lo, hi = log_range(L, mask)
    scale_sqrt = float(np.max(L[mask])) * 1.01
    M = math.sqrt(scale_sqrt)
    cands = []
    for fmt, q in (("avif", 70), ("avif", 80), ("avif", 90), ("avif420", 90), ("webp", 90), ("webpll", 100), ("png", 100)):
        cands.append(("log2", fmt, q, lambda x: encode_log(x, lo, hi), lambda v: decode_log(v, lo, hi)))
    for fmt, q in (("avif", 90), ("webpll", 100)):
        cands.append(("log2+dither", fmt, q, lambda x: encode_log(x, lo, hi, dither=True), lambda v: decode_log(v, lo, hi)))
    for fmt, q in (("avif", 90), ("webpll", 100)):
        cands.append(("sqrt", fmt, q, lambda x: encode_sqrt(x, scale_sqrt), lambda v: decode_sqrt(v, scale_sqrt)))
    for fmt, q in (("webpll", 100), ("png", 100)):
        cands.append(("rgbm", fmt, q, lambda x: encode_rgbm(x, M), lambda v: decode_rgbm(v, M)))

    ref_disp = display8(L * albedo, exposure)
    if region is None:
        region = (0, L.shape[0], 0, L.shape[1])
    y0, y1, x0, x1 = region
    rmask = np.zeros_like(mask); rmask[y0:y1, x0:x1] = True; rmask &= mask

    def mag(img8):  # 4x bilinear magnification of the region (what a close camera sees)
        crop = np.flipud(img8[y0:y1, x0:x1])
        im = Image.fromarray(crop.astype(np.uint8))
        return im.resize((crop.shape[1] * 4, crop.shape[0] * 4), Image.BILINEAR)

    def mag_lin(Lc):  # magnify in light-map space first (GPU filtering), then tone map
        crop = np.flipud(Lc[y0:y1, x0:x1]).astype(np.float32)
        chans = [np.asarray(Image.fromarray(crop[..., i], "F").resize((crop.shape[1] * 4, crop.shape[0] * 4), Image.BILINEAR)) for i in range(3)]
        return display8(np.stack(chans, -1) * albedo, exposure)

    ref_mag = mag_lin(L)
    Image.fromarray(ref_mag).save(out_dir / "region_ref.png")
    rows = []
    for name, fmt, q, enc, dec in cands:
        v8 = np.flipud(enc(L))
        ext = {"avif": "avif", "avif420": "avif", "webp": "webp", "webpll": "webp", "png": "png"}[fmt]
        tag = f"{name}_{fmt}_q{q}".replace("+", "_")
        path = out_dir / f"{tag}.{ext}"
        nbytes = _save(v8, path, fmt, q)
        back = np.flipud(_load8(path))
        if name != "rgbm":
            back = back[..., :3]
        Ld = dec(back)
        disp = display8(Ld * albedo, exposure)
        err = np.abs(disp.astype(int) - ref_disp.astype(int)).max(-1)
        e_all = err[mask]; e_reg = err[rmask]
        # banding in the magnified region: max deviation from the float reference, magnified
        got_mag = mag_lin(Ld)
        e_mag = np.abs(got_mag.astype(int) - ref_mag.astype(int)).max(-1)
        Image.fromarray(got_mag).save(out_dir / f"region_{tag}.png")
        rows.append({"encoding": name, "container": fmt, "quality": q, "bytes": nbytes,
                     "max_err_all": int(e_all.max()), "p999_err_all": float(np.percentile(e_all, 99.9)),
                     "mean_err_all": round(float(e_all.mean()), 3),
                     "max_err_dark": int(e_reg.max()) if e_reg.size else 0,
                     "p99_err_dark": float(np.percentile(e_reg, 99)) if e_reg.size else 0.0,
                     "max_err_dark_4x": int(e_mag.max()), "mean_err_dark_4x": round(float(e_mag.mean()), 3)})
    meta = {"lo": lo, "hi": hi, "sqrt_scale": scale_sqrt, "rgbm_M": M, "albedo": albedo,
            "exposure": exposure, "region": list(region), "size": list(L.shape[:2])}
    (out_dir / "results.json").write_text(json.dumps({"meta": meta, "rows": rows}, indent=1))
    return meta, rows


def _main(argv):
    import argparse
    ap = argparse.ArgumentParser(prog="lmcodec")
    sub = ap.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("encode"); e.add_argument("npz"); e.add_argument("out_stem")
    e.add_argument("--format", default=DEFAULT_FORMAT); e.add_argument("--quality", type=int, default=DEFAULT_QUALITY)
    v = sub.add_parser("evaluate"); v.add_argument("npz"); v.add_argument("out_dir")
    v.add_argument("--albedo", type=float, default=0.6); v.add_argument("--exposure", type=float, default=1.0)
    v.add_argument("--region", type=int, nargs=4, default=None)
    c = sub.add_parser("compare"); c.add_argument("cycles"); c.add_argument("browser"); c.add_argument("out")
    a = ap.parse_args(argv)
    if a.cmd == "encode":
        print(json.dumps(encode_file(a.npz, a.out_stem, a.format, a.quality)))
    elif a.cmd == "evaluate":
        meta, rows = evaluate(a.npz, a.out_dir, a.albedo, a.exposure, tuple(a.region) if a.region else None)
        print(json.dumps(meta))
        hdr = f"{'encoding':14s} {'container':9s} {'q':>3s} {'bytes':>9s} {'maxAll':>6s} {'p999':>5s} {'mean':>6s} {'maxDark':>7s} {'p99Dk':>5s} {'max4x':>5s} {'mean4x':>6s}"
        print(hdr)
        for r in sorted(rows, key=lambda r: r["bytes"]):
            print(f"{r['encoding']:14s} {r['container']:9s} {r['quality']:3d} {r['bytes']:9d} {r['max_err_all']:6d} "
                  f"{r['p999_err_all']:5.1f} {r['mean_err_all']:6.3f} {r['max_err_dark']:7d} {r['p99_err_dark']:5.1f} "
                  f"{r['max_err_dark_4x']:5d} {r['mean_err_dark_4x']:6.3f}")
    elif a.cmd == "compare":
        print(json.dumps(compare(a.cycles, a.browser, a.out)))


if __name__ == "__main__":
    _main(sys.argv[1:])
