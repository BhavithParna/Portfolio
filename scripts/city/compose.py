"""
The night outside the window composed offline the way site/lib/room/outside/shader.ts draws it
(sky, clouds, moon, stars, far city, near rooftops, switched windows, beacons) at time 0, with no
rain, no glass and no parallax: the dome as the hand-off fit sees it. Used for the portfolio's
hero (hero.py) and for previews.
"""
import math
import numpy as np


def fract(x):
    return x - np.floor(x)


def h12(px, py):
    px = np.asarray(px, np.float32); py = np.asarray(py, np.float32)
    a = fract(px * np.float32(0.1031)); b = fract(py * np.float32(0.1031)); c = a.copy()
    d = a * (b + np.float32(33.33)) + b * (c + np.float32(33.33)) + c * (a + np.float32(33.33))
    a, b, c = a + d, b + d, c + d
    return fract((a + b) * c)


def h22(px, py):
    px = np.asarray(px, np.float32); py = np.asarray(py, np.float32)
    a = fract(px * np.float32(0.1031)); b = fract(py * np.float32(0.1030)); c = fract(px * np.float32(0.0973))
    d = a * (b + np.float32(33.33)) + b * (c + np.float32(33.33)) + c * (a + np.float32(33.33))
    a, b, c = a + d, b + d, c + d
    return fract((a + b) * c), fract((a + c) * b)


def vnoise(x, y):
    ix, iy = np.floor(x), np.floor(y)
    fx, fy = x - ix, y - iy
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    a, b = h12(ix, iy), h12(ix + 1, iy)
    c, d = h12(ix, iy + 1), h12(ix + 1, iy + 1)
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy


def bilinear(img, u, v, wrap_u=False):
    H, W = img.shape[:2]
    x = u * W - 0.5
    y = np.clip(v * H - 0.5, 0, H - 1)
    if wrap_u:
        x = np.mod(x, W)
    else:
        x = np.clip(x, 0, W - 1)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int)
    x1 = (x0 + 1) % W if wrap_u else np.minimum(x0 + 1, W - 1)
    y1 = np.minimum(y0 + 1, H - 1)
    fx = (x - x0)[..., None]; fy = (y - y0)[..., None]
    top = img[y0, x0] * (1 - fx) + img[y0, x1] * fx
    bot = img[y1, x0] * (1 - fx) + img[y1, x1] * fx
    return top * (1 - fy) + bot * fy


def dot_light(az, el, paz, pel, r):
    dx = (az - paz) * math.cos(math.radians(pel)); dy = el - pel
    x = dx * dx + dy * dy
    return np.exp(-x / (r * r)) + 0.06 * np.exp(-np.sqrt(x) / (r * 4))


def sky(az, el, look, clouds, cloud_band=(0.0, 45.0), drift=0.0):
    z = np.array(look['zenith'], np.float32); h = np.array(look['horizon'], np.float32)
    g = np.exp(-np.maximum(el, 0) / look['glowEl'])[..., None]
    c = z + (h - z) * g
    cv = (cloud_band[1] - np.clip(el, cloud_band[0] + 0.2, cloud_band[1])) / (cloud_band[1] - cloud_band[0])
    cu = fract((drift - az) / 360.0 + look['cloudU0'])
    cl = bilinear(clouds, cu, cv, wrap_u=True)
    dens = (cl[..., 0] * np.clip((el + 1.5) / 3.0, 0, 1) ** 2 * (3 - 2 * np.clip((el + 1.5) / 3.0, 0, 1)))[..., None]
    mo = look['moon']
    dmx = (az - mo['az']) * math.cos(math.radians(mo['el'])); dmy = el - mo['el']
    md = np.sqrt(dmx * dmx + dmy * dmy)
    hi = np.array(look['cloudHi'], np.float32); lo = np.array(look['cloudLow'], np.float32)
    cc = (hi + (lo - hi) * g ** 0.8) * (0.45 + 1.1 * cl[..., 1:2])
    cc = cc + np.array([0.55, 0.6, 0.7], np.float32) * mo['i'] * 0.045 * cl[..., 1:2] * np.exp(-md / 9.0)[..., None]
    c = c + (cc - c) * dens
    # stars
    spx, spy = az * 2.6, el * 2.6
    sidx, sidy = np.floor(spx), np.floor(spy)
    ox, oy = h22(sidx, sidy)
    sh = h12(sidx + 17.3, sidy + 17.3)
    sdx = (fract(spx) - 0.2 - 0.6 * ox) / 2.6 * np.cos(np.radians(el)); sdy = (fract(spy) - 0.2 - 0.6 * oy) / 2.6
    s = np.exp(-(sdx * sdx + sdy * sdy) / (0.022 ** 2)) * (0.02 + 0.3 * h12(sidx + 3.1, sidy + 3.1) ** 4)
    tw = 0.75 + 0.25 * np.sin(sh * 90.0)
    elk = np.clip((el - 3) / 13, 0, 1); elk = elk * elk * (3 - 2 * elk)
    c = c + np.array([0.9, 0.95, 1.0], np.float32) * ((sh < 0.04) * s * tw * elk)[..., None] * (1 - dens)
    # moon
    r = md / mo['r']
    disc = np.clip((1.0 - r) / 0.14, 0, 1); disc = disc * disc * (3 - 2 * disc)
    mare = vnoise(dmx / mo['r'] * 2.3 + 4.0, dmy / mo['r'] * 2.3 + 4.0) * 0.6 + vnoise(dmx / mo['r'] * 5.0, dmy / mo['r'] * 5.0) * 0.4
    mk = np.clip((mare - 0.35) / 0.35, 0, 1); mk = mk * mk * (3 - 2 * mk)
    moon = np.array([1.0, 0.93, 0.8], np.float32) * mo['i'] * ((0.72 + 0.28 * mk) * (0.8 + 0.2 * np.sqrt(np.maximum(0, 1 - r * r))))[..., None]
    through = 1 - 0.9 * dens
    c = c + (moon - c) * (disc[..., None] * through)
    c = c + np.array([0.55, 0.58, 0.62], np.float32) * mo['i'] * (0.012 * np.exp(-md / 2.2) + 0.02 * np.exp(-md / (mo['r'] * 2)))[..., None] * (0.5 + 0.8 * dens)
    return c, dens[..., 0]


def decode(e):
    y = np.power(np.clip(e, 0, 1), 2.2)
    return y / np.maximum(1 - y, 0.03)


def compose(az, el, far, near, clouds, data, map_uv, windows_off=None, beacons=1.2, win_uv=None):
    """far / near: float RGBA images (linear rgb, alpha) sampled with map_uv(az, el) -> (u, v)."""
    look = data['look']
    c, dens = sky(az, el, look, clouds, tuple(data.get('cloudBand', (0, 45))))
    u, v = map_uv(az, el)
    wu, wv = (win_uv or map_uv)(az, el)
    f = bilinear(far, u, v)
    fc = f[..., :3]
    if windows_off is not None:
        fc = switch(fc, wu, wv, data['windows']['far'], windows_off[0])
    a = np.clip(f[..., 3:4], 0, 1) * ((v >= 0) & (v <= 1))[..., None]
    c = c + (fc - c) * a
    for av in data['aviation']:
        if av['layer'] == 'far':
            c = c + np.array([1.0, 0.07, 0.03], np.float32) * beacons * dot_light(az, el, av['az'], av['el'], 0.022)[..., None]
    n = bilinear(near, u, v)
    nc = n[..., :3]
    if windows_off is not None:
        nc = switch(nc, wu, wv, data['windows']['near'], windows_off[1])
    a = np.clip(n[..., 3:4], 0, 1) * ((v >= 0) & (v <= 1) & (u >= 0) & (u <= 1))[..., None]
    c = c + (nc - c) * a
    for av in data['aviation']:
        if av['layer'] == 'near':
            c = c + np.array([1.0, 0.07, 0.03], np.float32) * beacons * dot_light(az, el, av['az'], av['el'], 0.06)[..., None]
    return c


def switch(col, u, v, rects, off):
    for r, o in zip(rects, off):
        if o <= 0:
            continue
        m = (u > r[0]) & (u < r[2]) & (v > r[1]) & (v < r[3])
        if not m.any():
            continue
        lum = col[..., 0] * 0.3 + col[..., 1] * 0.5 + col[..., 2] * 0.2
        k = np.clip((lum - 0.02) / 0.1, 0, 1); k = k * k * (3 - 2 * k)
        w = (m * k * o)[..., None]
        col = col + (col * 0.04 + np.array([0.0012, 0.0014, 0.002], np.float32) - col) * w
    return col
