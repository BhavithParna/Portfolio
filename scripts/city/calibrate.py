"""
Measures the room's display pipeline at the end of the window's fly-through (tone map, grade and
the hand-off colour match, engine/grade.ts) against the hero's linear composite, so hero.py can
put the hero through the same curve.

    <blender python> -I scripts/city/calibrate.py <screenshot.png> <hero.png.lin.npy> <out.json> [focusY]

<screenshot.png>: the canvas alone at the fly-through's last pose (hero layer hidden), any size;
it shows the hero's cover crop (object-position: center <focusY>).
Writes per-channel curves: x = log2(linear) grid, y[c] = displayed sRGB 0..1.
"""
import sys, json
import numpy as np
import OpenImageIO as oiio

sys.path.insert(0, __import__('os').path.dirname(__file__))
import pack_city as P


def main():
    shot = oiio.ImageBuf(sys.argv[1]).get_pixels(oiio.FLOAT)[:, :, :3]
    lin = np.load(sys.argv[2]).astype(np.float32)
    out = sys.argv[3]
    focus = float(sys.argv[4]) if len(sys.argv) > 4 else 0.42
    Hs, Ws = shot.shape[:2]
    Hh, Wh = lin.shape[:2]
    asp, pa = Ws / Hs, Wh / Hh
    fx, fy = min(1, asp / pa), min(1, pa / asp)
    # hero pixel for each screen pixel (cover crop)
    u = (1 - fx) / 2 + (np.arange(Ws) + 0.5) / Ws * fx
    v = (1 - fy) * focus + (np.arange(Hs) + 0.5) / Hs * fy
    xs = np.clip((u * Wh).astype(int), 0, Wh - 1)
    ys = np.clip((v * Hh).astype(int), 0, Hh - 1)
    # compare soft versions of both: a few pixels of fit error must not matter
    k = max(2, int(Wh / Ws * 4))
    lin_s = P.blur(lin, k)[ys][:, xs]
    shot_s = P.blur(shot, 4)
    # leave out the moving and the very local (the moon's disc, beacons): only smooth areas
    g = np.abs(P.blur(shot.mean(-1), 2) - P.blur(shot.mean(-1), 10))
    keep = g < 0.02
    keep[:int(Hs * 0.03)] = False                   # the top edge (page chrome)
    keep[int(Hs * 0.9):, :int(Ws * 0.12)] = False   # the status chip
    x = np.linspace(-14, 3, 69)
    # the bright end (lights, the moon) never sits in a smooth area: pair the peaks of small blocks
    lin_p = P.blur(lin, max(1, int(Wh / Ws)))[ys][:, xs]
    B = 6
    hb, wb = Hs // B, Ws // B
    def peaks(img):
        return img[:hb * B, :wb * B].reshape(hb, B, wb, B, -1).max((1, 3))
    lp, sp = peaks(lin_p), peaks(shot)
    bk = peaks(keep[..., None].astype(np.float32))[..., 0] >= 0  # all blocks
    bk[:int(hb * 0.03)] = False
    bk[int(hb * 0.9):, :int(wb * 0.12)] = False
    ys_out = []
    for c in range(3):
        lx = np.log2(np.maximum(lin_s[..., c][keep], 2.0 ** -14))
        sv = shot_s[..., c][keep]
        hi = np.log2(np.maximum(lp[..., c][bk], 2.0 ** -14))
        sel = hi > -3.0
        lx = np.concatenate([lx, hi[sel]])
        sv = np.concatenate([sv, sp[..., c][bk][sel]])
        idx = np.clip(np.digitize(lx, x) - 1, 0, len(x) - 1)
        y = np.full(len(x), np.nan)
        for i in range(len(x)):
            m = idx == i
            if m.sum() > 12:
                y[i] = np.median(sv[m])
        # fill the gaps and keep it monotone
        ok = ~np.isnan(y)
        y = np.interp(x, x[ok], y[ok])
        y = np.maximum.accumulate(y)
        for _ in range(3):
            y = np.convolve(np.pad(y, 1, mode='edge'), [0.25, 0.5, 0.25], mode='valid')
        ys_out.append([round(float(a), 5) for a in y])
        print('channel', c, 'samples', int(keep.sum()), 'range', x[ok][0], x[ok][-1])
    json.dump({'x': [round(float(a), 4) for a in x], 'y': ys_out}, open(out, 'w'))
    # how close: apply and compare
    pred = np.stack([np.interp(np.log2(np.maximum(lin_s[..., c], 2.0 ** -14)), x, ys_out[c]) for c in range(3)], -1)
    err = np.abs(pred - shot_s)[keep]
    print('mean abs error', err.mean(0).round(4), 'p95', np.percentile(err, 95, axis=0).round(4))


if __name__ == '__main__':
    main()
