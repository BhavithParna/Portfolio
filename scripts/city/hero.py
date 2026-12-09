"""
The portfolio's hero picture: the night outside the window over the hero's directions
(site/lib/room/outside/hero.ts), composed as the room's dome draws it at time 0
(compose.py), then put through the room's display pipeline as measured (calibrate.py), so the
fly-through's last frame and /home's first are the same picture.

    <blender python> -I scripts/city/hero.py <render_dir> <pack_dir> <hdri_8k.hdr> <out.png> [calibration.json]

<render_dir> holds hero_far.exr / hero_near.exr / meta_hero.json (build_city.py --hero ...).
Writes <out.png> (2400 x 1600, sRGB) and <out>.lin.npy (linear, for calibration).
"""
import sys, json
from pathlib import Path
import numpy as np
import OpenImageIO as oiio

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import compose as C
import pack_city as P


def display(lin, cal):
    """Linear -> sRGB 0..1 as the room shows it at the end of the fly-through."""
    if cal:
        out = np.empty_like(lin)
        x = np.array(cal['x'], np.float32)
        for ch in range(3):
            # the curve is in log2 of linear: lin = 2^x
            lx = np.log2(np.maximum(lin[..., ch], 2.0 ** x[0]))
            out[..., ch] = np.interp(lx, x, np.array(cal['y'][ch], np.float32))
        M = np.array(cal.get('mix', np.eye(3).tolist()), np.float32)
        return np.clip(out @ M.T, 0, 1)
    c = lin * 4.0
    c = c / (1 + c)
    return np.clip(c, 0, 1) ** (1 / 2.2)


def main():
    rdir, pdir, hdri, out = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
    cal = json.loads(Path(sys.argv[5]).read_text()) if len(sys.argv) > 5 else None
    meta = json.loads((rdir / 'meta_hero.json').read_text())
    data = json.loads((pdir / 'city.json').read_text())
    h = meta['hero']
    F = P.load_exr(rdir / 'hero_far.exr')
    N = P.load_exr(rdir / 'hero_near.exr')
    H, W = F['Combined.A'].shape
    frgb, fa = P.layer(F, {'el0': 0, 'el1': 1})
    nrgb, na = P.layer(N, {'el0': 0, 'el1': 1}, haze=False)
    far = np.concatenate([frgb, fa[..., None]], -1)
    near = np.concatenate([nrgb, na[..., None]], -1)
    # each pixel's direction: a pinhole toward (az, el), no roll (site/lib/room/outside/hero.ts)
    r = np.radians
    Fw = np.array([np.cos(r(h['el'])) * np.sin(r(h['az'])), np.sin(r(h['el'])), np.cos(r(h['el'])) * np.cos(r(h['az']))])
    Rt = np.array([-Fw[2], 0.0, Fw[0]]) / np.hypot(Fw[2], Fw[0])
    Up = np.cross(Rt, Fw)
    t = h['tan']
    px = ((np.arange(W) + 0.5) / W * 2 - 1) * t
    py = (1 - (np.arange(H) + 0.5) / H * 2) * t * H / W
    d = Fw[None, None, :] + px[None, :, None] * Rt[None, None, :] + py[:, None, None] * Up[None, None, :]
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    az = np.degrees(np.arctan2(d[..., 0], d[..., 2]))
    el = np.degrees(np.arcsin(np.clip(d[..., 1], -1, 1)))
    U0 = ((np.arange(W) + 0.5) / W)[None, :].repeat(H, 0)
    V0 = ((np.arange(H) + 0.5) / H)[:, None].repeat(W, 1)
    hero_uv = lambda a, e: (U0, V0)
    mp = data['map']
    far_uv = lambda a, e: ((mp['az1'] - a) / (mp['az1'] - mp['az0']), (mp['el1'] - e) / (mp['el1'] - mp['el0']))
    # the clouds, from the 8k photo (the room's band is the 4k one: the same sky, sharper)
    a = oiio.ImageBuf(hdri).get_pixels(oiio.FLOAT)[:, :, :3]
    Hh = a.shape[0]
    band = a[int(round(45 / 180 * Hh)):int(round(90 / 180 * Hh))]
    Lm = band @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    clouds = np.stack([np.clip((Lm - 0.17) / 0.22, 0, 1) ** 0.8, np.clip(Lm / 0.85, 0, 1), np.zeros_like(Lm)], -1)
    nf, nn = len(data['windows']['far']), len(data['windows']['near'])
    offs = ([1 if (i * 7) % 10 < 3 else 0 for i in range(nf)], [1 if ((i + 3) * 7) % 10 < 3 else 0 for i in range(nn)])
    lin = C.compose(az, el, far, near, clouds, data, hero_uv, offs, beacons=1.5, win_uv=far_uv)
    np.save(str(out) + '.lin.npy', lin.astype(np.float32))
    P.save_png(out, display(lin, cal))
    print(f'hero {W}x{H} -> {out}')


if __name__ == '__main__':
    main()
