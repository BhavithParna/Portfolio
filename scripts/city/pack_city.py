"""
Packs the city renders (build_city.py) for the room: haze, the 8-bit encoding the shader decodes,
the windows that switch, the aviation lights and the car paths.

    <blender python> -I scripts/city/pack_city.py <render_dir> <out_dir> <hdri.hdr>

Writes <out_dir>/far.png, near.png, clouds.png (then encode with encode.mjs) and city.json.
Encoding (site/lib/room/outside/shader.ts cDec): y = c / (1 + c); stored = y ^ (1 / 2.2).
"""
import sys, json, math, random
from pathlib import Path
import numpy as np
import OpenImageIO as oiio

HERE = Path(__file__).resolve().parent
LOOK = json.loads((HERE / 'look.json').read_text())
rnd = random.Random(11)


def load_exr(path):
    inp = oiio.ImageInput.open(str(path))
    out, k = {}, 0
    while inp.seek_subimage(k, 0):
        spec = inp.spec()
        px = inp.read_image(k, 0, 0, spec.nchannels, oiio.FLOAT)
        for i, n in enumerate(spec.channelnames):
            out[n.split('.', 1)[1]] = px[:, :, i]
        k += 1
    inp.close()
    return out


def save_png(path, arr):
    u = (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)
    o = oiio.ImageOutput.create(str(path))
    spec = oiio.ImageSpec(u.shape[1], u.shape[0], u.shape[2], oiio.UINT8)
    spec.attribute('oiio:UnassociatedAlpha', 1)     # the colour is already straight: store it as is
    o.open(str(path), spec)
    o.write_image(np.ascontiguousarray(u))
    o.close()


def sky_grad(el):
    z, h = np.array(LOOK['zenith'], np.float32), np.array(LOOK['horizon'], np.float32)
    g = np.exp(-np.maximum(el, 0.0) / LOOK['glowEl'])[..., None]
    return z + (h - z) * g


def blur(a, r):
    """Separable box blur x3 (~gaussian), edge clamped."""
    if r < 1:
        return a
    out = a.astype(np.float32)
    for _ in range(3):
        for ax in (0, 1):
            pad = [(0, 0)] * out.ndim
            pad[ax] = (r + 1, r)
            c = np.cumsum(np.pad(out, pad, mode='edge'), axis=ax)
            n = out.shape[ax]
            out = (np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=ax) - np.take(c, np.arange(0, n), axis=ax)) / (2 * r + 1)
    return out


def bleed(rgb, a):
    """Carry colour into the transparent area so filtering and mips do not pull in black."""
    # simple and robust: blend toward the widest available fill where alpha is low
    fills = []
    for r in (3, 12, 48):
        num = blur(rgb * a[..., None], r)
        den = blur(a, r)[..., None]
        fills.append((num / np.maximum(den, 1e-6), den))
    best = fills[-1][0]
    for f, den in reversed(fills[:-1]):
        best = np.where(den > 0.02, f, best)
    w = (1 - a)[..., None]
    return rgb * (1 - w) + best * w


def encode(c):
    y = c / (1.0 + c)
    return np.power(np.clip(y, 0, 1), 1 / 2.2)


def layer(L, mapping, haze=True):
    a = L['Combined.A']
    rgb = np.stack([L['Combined.R'], L['Combined.G'], L['Combined.B']], -1)
    rgb = rgb / np.maximum(a, 0.02)[..., None]
    rgb *= LOOK['cityGain']
    H, W = a.shape
    el = mapping['el1'] - (np.arange(H) + 0.5) / H * (mapping['el1'] - mapping['el0'])
    if haze and 'Depth.Z' in L:
        z = np.minimum(L['Depth.Z'], 30000.0)
        # an edge pixel's depth is the sky's (infinite): take the nearest depth around it, so the
        # building's rim gets the building's haze and not a bright line of horizon glow
        zp = np.pad(z, 2, mode='edge')
        z = np.min([zp[dy:dy + z.shape[0], dx:dx + z.shape[1]] for dy in range(5) for dx in range(5)], axis=0)
        t = np.exp(-z / LOOK['haze'])[..., None]
        hz = sky_grad(np.zeros_like(el))[:, None, :] * LOOK['hazeGain']
        rgb = rgb * t + hz * (1 - t)
    rgb = bleed(rgb, np.clip(a, 0, 1))
    return rgb, a


def components(mask, max_size=80):
    """Connected 4-neighbour components of a boolean mask: list of (x0, y0, x1, y1, n)."""
    seen = np.zeros_like(mask, bool)
    ys, xs = np.nonzero(mask)
    H, W = mask.shape
    out = []
    for y, x in zip(ys.tolist(), xs.tolist()):
        if seen[y, x]:
            continue
        stack = [(y, x)]
        seen[y, x] = True
        x0 = x1 = x
        y0 = y1 = y
        n = 0
        while stack:
            cy, cx = stack.pop()
            n += 1
            x0, x1, y0, y1 = min(x0, cx), max(x1, cx), min(y0, cy), max(y1, cy)
            for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        if x1 - x0 < max_size and y1 - y0 < max_size:
            out.append((x0, y0, x1 + 1, y1 + 1, n))
    return out


def pick_windows(L, mapping, count, min_px, max_dist, home=None):
    cand = L.get('cand.X')
    if cand is None:
        return []
    m = cand > 0.5
    if 'Depth.Z' in L:
        m &= L['Depth.Z'] < max_dist
    comps = [c for c in components(m) if (c[2] - c[0]) >= min_px and (c[3] - c[1]) >= min_px and c[4] >= (c[2] - c[0]) * (c[3] - c[1]) * 0.6]
    H, W = m.shape
    def az_of(x):
        return mapping['az1'] - x / W * (mapping['az1'] - mapping['az0'])
    def el_of(y):
        return mapping['el1'] - y / H * (mapping['el1'] - mapping['el0'])
    # favour what the room sees: the window from home (az -50..-14, el -9..6) and straight out
    def score(c):
        az, el = az_of((c[0] + c[2]) / 2), el_of((c[1] + c[3]) / 2)
        s = rnd.random()
        if home and home[0] <= az <= home[1] and home[2] <= el <= home[3]:
            s += 2.0
        return s
    comps.sort(key=score, reverse=True)
    picked = []
    for c in comps:
        if any(not (c[2] + 2 < p[0] or p[2] + 2 < c[0] or c[3] + 2 < p[1] or p[3] + 2 < c[1]) for p in picked):
            continue
        picked.append(c)
        if len(picked) >= count:
            break
    pad = 0.6
    return [[round((c[0] - pad) / W, 6), round((c[1] - pad) / H, 6), round((c[2] + pad) / W, 6), round((c[3] + pad) / H, 6)] for c in picked]


def main():
    rdir, odir, hdri = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
    odir.mkdir(parents=True, exist_ok=True)
    meta = json.loads((rdir / 'meta.json').read_text())
    mp = meta['map']
    F = load_exr(rdir / 'far.exr')
    N = load_exr(rdir / 'near.exr')
    frgb, fa = layer(F, mp)
    nrgb, na = layer(N, mp, haze=False)
    save_png(odir / 'far.png', np.concatenate([encode(frgb), fa[..., None]], -1))
    save_png(odir / 'near.png', np.concatenate([encode(nrgb), na[..., None]], -1))
    np.save(odir / 'far_lin.npy', np.concatenate([frgb, fa[..., None]], -1).astype(np.float16))
    np.save(odir / 'near_lin.npy', np.concatenate([nrgb, na[..., None]], -1).astype(np.float16))

    H, W = fa.shape
    zf = F['Depth.Z']
    home = (-50.0, -14.0, -9.0, 6.0)
    win_far = pick_windows(F, mp, 24, 2, 1400.0, home)
    win_near = pick_windows(N, mp, 16, 4, 400.0, (-60.0, 10.0, -40.0, 0.0))

    def uv(az, el):
        return (mp['az1'] - az) / (mp['az1'] - mp['az0']), (mp['el1'] - el) / (mp['el1'] - mp['el0'])

    def visible(az, el, dist, layer_z):
        u, v = uv(az, el)
        if not (0 <= u < 1 and 0 <= v < 1):
            return False
        x, y = int(u * W), int(v * H)
        zz = layer_z[max(0, y - 1):y + 2, max(0, x - 1):x + 2]
        return bool(np.max(zz) > dist * 0.97 - 25)

    avi = []
    zn = N['Depth.Z'] if 'Depth.Z' in N else None
    for a in meta['aviation']:
        az, el, dist = a['ae']
        if not (mp['az0'] < az < mp['az1']):
            continue
        if a['layer'] == 'far':
            if not visible(az, el - 0.02, dist, zf):
                continue
        avi.append({'az': round(az, 4), 'el': round(el, 4), 'd': round(dist, 1), 'layer': a['layer'], 'blink': a['blink']})
    far_avi = sorted([a for a in avi if a['layer'] == 'far'], key=lambda a: -a['el'])[:12]
    near_avi = [a for a in avi if a['layer'] == 'near'][:4]
    for a in far_avi + near_avi:
        a['phase'] = round(rnd.random() * 1.5, 3)

    paths = {}
    for name, pts in meta['paths'].items():
        out = []
        for az, el, dist in pts:
            vis = visible(az, el + 0.01, dist, zf)
            out.append([round(az, 4), round(el, 4), round(dist, 1), 1 if vis else 0])
        paths[name] = out

    # the clouds: a 360 degree band, el 0..45, from the HDRI (density in R, light in G)
    a = oiio.ImageBuf(hdri).get_pixels(oiio.FLOAT)[:, :, :3]
    Hh, Wh = a.shape[:2]
    r0, r1 = int(round(45 / 180 * Hh)), int(round(90 / 180 * Hh))
    band = a[r0:r1]
    Lm = band @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    dens = np.clip((Lm - 0.17) / 0.22, 0, 1) ** 0.8
    shade = np.clip(Lm / 0.85, 0, 1)
    tex = np.stack([dens, shade, np.zeros_like(dens)], -1)
    if tex.shape[1] > 4096:
        tex = tex.reshape(tex.shape[0] // 2, 2, tex.shape[1] // 2, 2, 3).mean((1, 3))
    save_png(odir / 'clouds.png', tex)

    city = {
        'map': {k: round(v, 6) for k, v in mp.items()},
        'look': {k: v for k, v in LOOK.items() if k != '_'},
        'windows': {'far': win_far, 'near': win_near},
        'aviation': far_avi + near_avi,
        'paths': paths,
        'cloudBand': [0, 45],
    }
    (odir / 'city.json').write_text(json.dumps(city, separators=(',', ':')))
    print(f'far windows {len(win_far)}, near windows {len(win_near)}, aviation {len(far_avi)}+{len(near_avi)}, '
          f'paths ' + ', '.join(f'{k}: {sum(p[3] for p in v)}/{len(v)} visible' for k, v in paths.items()))


if __name__ == '__main__':
    main()
