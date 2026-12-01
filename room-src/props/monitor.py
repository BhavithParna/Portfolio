"""Monitor: 24-inch flat panel on a stand, EEG traces on screen (engine: src/room/props/monitor).
Spec: panel 0.55 x 0.03 x 0.33, total height 0.46. Local front -Y.

A rounded panel (the v1 slab: the EEG headset hangs on its top corner and two sticky notes sit
on its bezel, so its front and corner stay where they were) with a chin carrying a logo bar,
power button and status light, menu buttons underneath; a tapered rear housing with vent slots,
a VESA block and ports; a tilt hinge barrel; a rounded neck (leaning a little forward, with a
cable pass-through) rising from a collar on a rounded foot plate."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="monitor", size=(0.55, 0.17, 0.46), tris=3000, lm_density=1.5, atlas="props")

SCR_W, SCR_H, SCR_Y, SCR_Z = 0.528, 0.300, -0.0158, 0.300     # screen quad (contract: unchanged)
PAN_W, PAN_Z0, PAN_Z1 = 0.550, 0.130, 0.460
UPRIGHT = G.TRS((0, 0, 0), (90, 0, 0))     # polygon (x, z) extruded along -Y: prism z = -y


def _rr(w, h, r, k=4, cx=0.0, cy=0.0):
    """Rounded rectangle, counter-clockwise, k segments per corner."""
    out = []
    for i, (sx, sy) in enumerate(((1, -1), (1, 1), (-1, 1), (-1, -1))):
        ox, oy = cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)
        a0 = -90 + 90 * i
        for j in range(k + 1):
            a = math.radians(a0 + 90 * j / k)
            out.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return out


def build():
    b = G.Builder()          # bevelled shell
    zc = (PAN_Z0 + PAN_Z1) / 2
    # panel: rounded slab, y -0.015 .. +0.015 as v1
    b.prism(P.black, _rr(PAN_W, PAN_Z1 - PAN_Z0, 0.008, 4, 0, zc), -0.0150, 0.0150, M=UPRIGHT)
    # rear housing (tapered) with the VESA block
    b.cyl(P.black_matte, (0, 0, 0), math.sqrt(0.5), 1.0, r2=math.sqrt(0.5) * 0.74, rot=(0, 0, 45), seg=4,
          smooth=False, M=G.TRS((0, 0.0270, 0.288), (-90, 0, 0), (0.42, 0.245, 0.026)))
    b.boxb(P.black_matte, -0.050, 0.050, 0.0360, 0.0500, 0.240, 0.318)
    # stand: foot plate, neck collar, neck, hinge barrel
    b.prism(P.steel, _rr(0.250, 0.170, 0.036, 5, 0, 0.030), 0.0, 0.0090)
    b.prism(P.steel, _rr(0.074, 0.034, 0.012, 3, 0, 0.082), 0.0080, 0.0150)
    lean = G.TRS((0, 0.082, 0.0100), (3.6, 0, 0))
    b.prism(P.steel, _rr(0.056, 0.0190, 0.0075, 3), 0.0, 0.292, M=lean)
    b.cyl(P.steel, (0, 0.0605, 0.2850), 0.0115, 0.070, rot=(0, 90, 0), seg=18)
    shell = b.finish("monitor_shell", bevel=0.0016, bevel_seg=2)

    d = G.Builder()          # crisp small parts (no bevel)
    # chin: logo bar, power button, status light
    d.boxb(P.grey, -0.016, 0.016, -0.0154, -0.0148, 0.1385, 0.1410)
    d.cyl(P.grey, (0.236, -0.0152, 0.1400), 0.0034, 0.0012, rot=(90, 0, 0), seg=12)
    d.boxb(P.lightgrey, 0.2245, 0.2275, -0.0154, -0.0148, 0.1390, 0.1410)
    # menu buttons under the bottom right edge
    for x in (0.150, 0.168, 0.186, 0.204):
        d.boxb(P.grey, x - 0.0045, x + 0.0045, -0.0110, -0.0060, PAN_Z0 - 0.0016, PAN_Z0 + 0.001)
    # vent slots on the back of the rear housing, ports under the VESA block
    for sx in (-1, 1):
        for i in range(6):
            x = sx * (0.072 + i * 0.011)
            d.boxb(P.black, x - 0.0018, x + 0.0018, 0.0396, 0.0406, 0.330, 0.370)
    for x, w in ((-0.030, 0.012), (-0.012, 0.010), (0.006, 0.010), (0.026, 0.016)):
        d.boxb(P.black, x - w / 2, x + w / 2, 0.0495, 0.0506, 0.248, 0.255)
    # cable pass-through in the neck: a dark rounded slot through it
    d.prism(P.black_matte, _rr(0.030, 0.050, 0.010, 3), -0.0105, 0.0105,
            M=G.TRS((0, 0.082, 0.0100), (3.6, 0, 0)) @ G.TRS((0, 0, 0.115), (90, 0, 0)))
    detail = d.finish("monitor_detail")
    body = G.join([shell, detail], "monitor")
    PR.baked(body, SPEC)
    scr = G.screen_quad("monitor_screen", SCR_W, SCR_H, mat.screen("monitor"), at=(0, SCR_Y, SCR_Z))
    PR.live(scr, SPEC, screen="monitor")
    G.parent(scr, body)
    return [body, scr]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
