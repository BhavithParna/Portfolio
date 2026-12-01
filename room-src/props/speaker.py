"""Small bookshelf speaker on the desk corner: a walnut cabinet with rounded edges; a black front baffle carrying a woofer (trim ring, rubber surround, paper cone, dust cap)
behind a wire guard, a silk-dome tweeter in a shallow waveguide, a chrome volume knob and an
amber power LED; a flared bass port and a terminal plate with binding posts at the back."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P, mat  # noqa: E402

SPEC = dict(id="speaker", size=(0.14, 0.15, 0.22), tris=2500, lm_density=2.0, atlas="props")
UPRIGHT = G.TRS((0, 0, 0), (90, 0, 0))     # polygon (x, z) extruded along -Y: prism z = -y
FACE = -0.0712                             # baffle front (local y)
WOOF_Z, TWEET_Z = 0.088, 0.172
SEG = 36                                   # woofer and wire guard segments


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


def _driver(b, z, prof, bands, seg):
    """Lathe a driver profile (r, forward distance) out of the baffle at height z; `bands` paints
    consecutive profile segments: [(n_segments, paint), ...]."""
    M = G.TRS((0, FACE, z), (90, 0, 0))     # lathe +Z -> -Y (out of the baffle)
    faces = b.lathe(bands[0][1], prof, seg=seg, M=M, closed=True, sharp_deg=30)
    i = 0
    for n, p in bands:
        b._tag(faces[i * seg:(i + n) * seg], p, True)
        i += n


def build():
    b = G.Builder()          # bevelled cabinet
    b.prism(P.walnut, _rr(0.140, 0.140, 0.011, 3), 0.0, 0.220)
    cab = b.finish("speaker_cab", bevel=0.0028, bevel_seg=2)

    d = G.Builder()
    d.prism(P.black, _rr(0.126, 0.204, 0.0075, 3, 0, 0.114), 0.0690, -FACE, M=UPRIGHT)    # baffle
    # woofer: grey trim ring, black rubber surround, dark paper cone, black dust cap
    # look pass 3: 36 segments (was 24) on a leaner profile, so the rings read round in close-up
    woof = [(0, 0.0), (0.0530, 0.0), (0.0530, 0.0070), (0.0502, 0.0089), (0.0484, 0.0066),
            (0.0464, 0.0095), (0.0436, 0.0097), (0.0414, 0.0064),
            (0.0292, 0.0040), (0.0168, 0.0016),
            (0.0156, 0.0040), (0.0100, 0.0078), (0, 0.0092)]
    _driver(d, WOOF_Z, woof, [(4, P.grey), (3, P.black), (2, P.fabric), (3, P.black)], SEG)
    # wire guard over the woofer: an outer and an inner ring on four spokes
    M = G.TRS((0, FACE, WOOF_Z), (90, 0, 0))
    for r in (0.0468, 0.0290):           # round wire: a three-sided section, its ridge facing out
        d.lathe(P.black, [(r - 0.0009, 0.0108), (r + 0.0009, 0.0108), (r, 0.0124)], seg=SEG, M=M, closed=True)
    for a in (45, 135):
        d.box(P.black, (0, FACE - 0.0115, WOOF_Z), (0.0016, 0.0014, 0.0960), r=(0, a, 0))
    d.cyl(P.black, (0, FACE - 0.0115, WOOF_Z), 0.0062, 0.0016, rot=(90, 0, 0), seg=10)
    for a in (45, 135, 225, 315):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        d.box(P.black, (ca * 0.0505, FACE - 0.0058, WOOF_Z + sa * 0.0505), (0.0030, 0.0112, 0.0030))
    # tweeter: black faceplate and waveguide, silk dome
    tw = [(0, 0.0), (0.0232, 0.0), (0.0232, 0.0042), (0.0212, 0.0057), (0.0150, 0.0040), (0.0112, 0.0031),
          (0.0090, 0.0063), (0.0050, 0.0082), (0, 0.0088)]
    _driver(d, TWEET_Z, tw, [(5, P.black), (3, P.lightgrey)], 28)
    # volume knob (chrome, with a pointer) and the LED bezel
    knob = G.TRS((-0.042, FACE, 0.026), (90, 0, 0))
    d.lathe(P.chrome, [(0, 0.0), (0.0096, 0.0), (0.0096, 0.0020), (0.0089, 0.0072), (0.0080, 0.0084), (0, 0.0087)],
            seg=16, M=knob)
    d.box(P.black, (-0.042, FACE - 0.0089, 0.0310), (0.0012, 0.0006, 0.0060))
    d.cyl(P.grey, (0.042, FACE - 0.0006, 0.026), 0.0046, 0.0012, rot=(90, 0, 0), seg=12)
    # back: flared bass port and a terminal plate with binding posts (look pass 3: fewer segments,
    # the back faces the wall on shelf A)
    port = G.TRS((0, 0.070, 0.160), (-90, 0, 0))
    d.lathe(P.black, [(0.0140, 0.0), (0.0215, 0.0), (0.0215, 0.0016), (0.0188, 0.0042), (0.0158, 0.0042),
                      (0.0140, 0.0020)], seg=10, M=port, closed=True)
    d.cyl(P.black, (0, 0.0705, 0.160), 0.0141, 0.0010, rot=(90, 0, 0), seg=10)
    d.prism(P.black, _rr(0.064, 0.034, 0.005, 1, 0, 0.052), -0.0716, -0.0700, M=UPRIGHT)
    for x, p in ((-0.016, P.red), (0.016, P.black)):
        d.cyl(p, (x, 0.0740, 0.052), 0.0058, 0.0056, rot=(90, 0, 0), seg=6)
        d.cyl(P.chrome, (x, 0.0772, 0.052), 0.0030, 0.0020, rot=(90, 0, 0), seg=6)
    det = d.finish("speaker_detail")
    ob = G.join([cab, det], "speaker")
    PR.baked(ob, SPEC)
    lb = G.Builder()
    lb.ell(mat.led("speaker_amber", "#ffb050", strength=5.0), (0.042, FACE - 0.0013, 0.026), (0.0026, 0.0026, 0.0026),
           seg=8, rings=4)
    led = lb.finish("speaker_led")
    PR.live(led, SPEC)
    G.parent(led, ob)
    return [ob, led]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
