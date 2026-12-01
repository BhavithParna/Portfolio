"""Compare light-map masters or renders (helper python: numpy, Pillow, scikit-image).

    python -P room-src/tools/lmcompare.py maps <ref.npz> <test.npz> [--albedo 0.5] [--crops out.jpg]
    python -P room-src/tools/lmcompare.py images <ref.png> <test.png> [--diff out.jpg]

maps: on the island texels of the reference (same layout required), both shown as the browser
would (albedo x L, three.js AgX, sRGB 8-bit): SSIM of the display images, mean / p99 / p99.9 / max
absolute display-code error, and the mean log2 luma error (stops). --crops writes the 8 tiles
(256 px) with the largest error, reference above test, for a look by eye.
images: SSIM and display-code error of two renders; --diff writes |a - b| x 8.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from skimage.metrics import structural_similarity

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
import lmcodec  # noqa: E402


def _disp(L, albedo):
    return lmcodec.display8(L * albedo).astype(np.float32)


def maps(ref, test, albedo=0.5, crops=None):
    La, ma = lmcodec.load_master(ref)
    Lb, mb = lmcodec.load_master(test)
    if La.shape != Lb.shape:
        raise SystemExit(f"layouts differ: {La.shape} vs {Lb.shape}")
    a, b = _disp(La, albedo), _disp(Lb, albedo)
    m = ma
    ga, gb = a.mean(-1), b.mean(-1)
    ss, smap = structural_similarity(ga, gb, data_range=255.0, full=True)
    err = np.abs(a - b).max(-1)[m]
    la = np.log2(np.maximum(La @ [0.2126, 0.7152, 0.0722], 1e-6))[m]
    lb = np.log2(np.maximum(Lb @ [0.2126, 0.7152, 0.0722], 1e-6))[m]
    out = dict(ssim_island=round(float(smap[m].mean()), 5), ssim=round(float(ss), 5),
               code_err_mean=round(float(err.mean()), 3), p99=float(np.percentile(err, 99)),
               p999=float(np.percentile(err, 99.9)), max=float(err.max()),
               stops_mean=round(float(np.abs(la - lb).mean()), 4), stops_bias=round(float((lb - la).mean()), 4))
    if crops:
        n = a.shape[0]
        t = 256
        e2 = np.abs(a - b).max(-1) * m
        tiles = []
        for y in range(0, n, t):
            for x in range(0, n, t):
                if m[y:y + t, x:x + t].mean() > 0.3:
                    tiles.append((float(e2[y:y + t, x:x + t].mean()), y, x))
        tiles = sorted(tiles, reverse=True)[:8]
        sheet = np.zeros((2 * t, t * len(tiles), 3), np.uint8)
        for k, (_, y, x) in enumerate(tiles):
            sheet[:t, k * t:(k + 1) * t] = np.flipud(a[y:y + t, x:x + t])
            sheet[t:, k * t:(k + 1) * t] = np.flipud(b[y:y + t, x:x + t])
        Image.fromarray(sheet).save(crops, quality=90)
    return out


def images(ref, test, diff=None):
    a = np.asarray(Image.open(ref).convert("RGB")).astype(np.float32)
    b = np.asarray(Image.open(test).convert("RGB")).astype(np.float32)
    ss = structural_similarity(a.mean(-1), b.mean(-1), data_range=255.0)
    e = np.abs(a - b).max(-1)
    if diff:
        Image.fromarray(np.clip(e * 8, 0, 255).astype(np.uint8)).save(diff, quality=90)
    return dict(ssim=round(float(ss), 5), code_err_mean=round(float(e.mean()), 3), p99=float(np.percentile(e, 99)),
                p999=float(np.percentile(e, 99.9)), max=float(e.max()))


if __name__ == "__main__":
    args = sys.argv[1:]
    opt = {args[i].lstrip("-"): args[i + 1] for i in range(len(args)) if args[i].startswith("--")}
    pos = [x for i, x in enumerate(args) if not x.startswith("--") and not (i and args[i - 1].startswith("--"))]
    if pos[0] == "maps":
        print(json.dumps(maps(pos[1], pos[2], float(opt.get("albedo", 0.5)), opt.get("crops"))))
    else:
        print(json.dumps(images(pos[1], pos[2], opt.get("diff"))))
