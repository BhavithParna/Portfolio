"""The locked middle drawer of the drawer unit: walnut front, a CLASSIFIED label, a brass lock and
a steel handle (engine: src/room/props/drawer, rattles a few mm along Blender local +Y, which is
out of the drawer front once placed). Local: back on y = 0, front toward -Y, bottom at z 0.

The handle matches the unit's other drawers (same bar, posts and height). The lock is a brass
cylinder with a flange, a plug ring and a keyway. The label is a filing-cabinet card holder in
brass (top and bottom rolled rails, side tabs with screws) holding an ember card stencilled
CLASSIFIED in black block letters with stencil bridges, between two redaction bars."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lib import geo as G, prop as PR  # noqa: E402
from lib.palette import P  # noqa: E402

SPEC = dict(id="drawer", size=(0.43, 0.032, 0.22), tris=2500, lm_density=2.0, atlas="props")
FRONT = -0.020                 # drawer front face (local y)
HANDLE_Z = 0.170               # same height as the handles of the unit's other drawers
LABEL_Z, LABEL_W, LABEL_H = 0.090, 0.300, 0.038
CARD_Y = FRONT - 0.0012        # card face
LET_H, STROKE, GAP = 0.026, 0.0040, 0.0020


def _glyph(ch, W, H=LET_H, T=STROKE, g=GAP):
    """Stencil block letter as strokes: ('r', x0, x1, z0, z1) rectangles and ('d', xa, za, xb, zb)
    diagonal bars of width T, in letter space (origin bottom left)."""
    r = []
    if ch == "C":
        # open top-left and bottom-left corners (stencil bridges), terminals turned in on the right
        r += [("r", T + g, W, H - T, H), ("r", T + g, W, 0, T), ("r", 0, T, T * 0.8, H - T * 0.8),
              ("r", W - T, W, H - T - g - 0.10 * H, H - T - g)]
    elif ch == "L":
        r += [("r", 0, T, T + g, H), ("r", 0, W, 0, T)]
    elif ch == "A":
        r += [("d", T / 2, 0, W / 2 - g / 2 - T * 0.15, H), ("d", W - T / 2, 0, W / 2 + g / 2 + T * 0.15, H)]
        hc = 0.30 * H
        xl = (W / 2) * (hc + T / 2) / H + T * 0.55 + g * 0.6
        r += [("r", xl, W - xl, hc, hc + T)]
    elif ch == "S":
        # a block S: open top-left and bottom-right corners, the spine runs left-top to right-bottom
        r += [("r", T + g, W, H - T, H), ("r", 0, T, H / 2 + T / 2 + g, H - T * 0.8),
              ("r", T * 0.5, W - T * 0.5, H / 2 - T / 2, H / 2 + T / 2),
              ("r", W - T, W, T * 0.8, H / 2 - T / 2 - g), ("r", 0, W - T - g, 0, T)]
    elif ch == "I":
        r += [("r", 0, W, 0, H)]
    elif ch == "F":
        r += [("r", 0, T, 0, H - T - g), ("r", 0, W, H - T, H), ("r", T + g, 0.84 * W, 0.47 * H, 0.47 * H + T)]
    elif ch == "E":
        r += [("r", 0, T, T + g, H - T - g), ("r", 0, W, H - T, H), ("r", 0, W, 0, T),
              ("r", T + g, 0.84 * W, H / 2 - T / 2, H / 2 + T / 2)]
    elif ch == "D":
        c = 0.30
        r += [("r", 0, T, 0, H), ("r", T + g, (1 - c) * W, H - T, H), ("r", T + g, (1 - c) * W, 0, T),
              ("r", W - T, W, c * H, (1 - c) * H),
              ("d", (1 - c) * W - T * 0.2, H - T / 2, W - T / 2, (1 - c) * H + T * 0.2),
              ("d", (1 - c) * W - T * 0.2, T / 2, W - T / 2, c * H - T * 0.2)]
    return r


WIDTHS = {"C": 0.0185, "L": 0.0160, "A": 0.0205, "S": 0.0180, "I": STROKE * 1.15, "F": 0.0160, "E": 0.0160, "D": 0.0190}


def _word(b, p, word, cx, z0, y0, y1, track=0.0072):
    total = sum(WIDTHS[c] for c in word) + track * (len(word) - 1)
    x = cx - total / 2
    for ch in word:
        W = WIDTHS[ch]
        for s in _glyph(ch, W):
            if s[0] == "r":
                _, a0, a1, b0, b1 = s
                b.boxb(p, x + a0, x + a1, y0, y1, z0 + b0, z0 + b1)
            else:
                _, xa, za, xb, zb = s
                dx, dz = xb - xa, zb - za
                L = math.hypot(dx, dz)
                ang = math.degrees(math.atan2(dx, dz))
                b.box(p, (x + (xa + xb) / 2, (y0 + y1) / 2, z0 + (za + zb) / 2), (STROKE, y1 - y0, L), r=(0, ang, 0))
        x += W + track
    return total


def build():
    b = G.Builder()          # bevelled front and handle (matches furniture.build_drawers)
    b.boxb(P.walnut, -0.215, 0.215, FRONT, 0.0, 0.0, 0.22)
    b.boxb(P.steel, -0.07, 0.07, -0.032, FRONT, HANDLE_Z - 0.006, HANDLE_Z + 0.006)
    for sx in (-1, 1):
        b.boxb(P.steel, sx * 0.07 - 0.005, sx * 0.07 + 0.005, -0.032, FRONT, HANDLE_Z - 0.012, HANDLE_Z + 0.006)
    front = b.finish("drawer_front", bevel=0.0025, bevel_seg=2)

    d = G.Builder()          # lock, label holder, card and lettering (crisp)
    # lock: flange, barrel, plug ring, keyway
    lock = G.TRS((0.160, FRONT, HANDLE_Z), (90, 0, 0))
    d.lathe(P.brass, [(0, 0.0), (0.0118, 0.0), (0.0118, 0.0011), (0.0108, 0.0018), (0.0090, 0.0020),
                      (0.0088, 0.0046), (0.0082, 0.0052), (0, 0.0052)], seg=24, M=lock, sharp_deg=40)
    d.lathe(P.black, [(0.0054, 0.0050), (0.0062, 0.0050), (0.0062, 0.0054), (0.0054, 0.0054)], seg=20, M=lock,
            closed=True, smooth=False)
    d.boxb(P.black, 0.1592, 0.1608, FRONT - 0.0056, FRONT - 0.0050, HANDLE_Z - 0.0042, HANDLE_Z + 0.0030)
    d.cyl(P.black, (0.160, FRONT - 0.0053, HANDLE_Z + 0.0030), 0.0016, 0.0006, rot=(90, 0, 0), seg=10)
    # label holder: rails, side tabs with screws, the card
    x0, x1 = -LABEL_W / 2, LABEL_W / 2
    z0, z1 = LABEL_Z - LABEL_H / 2, LABEL_Z + LABEL_H / 2
    d.boxb(P.ember, x0, x1, CARD_Y, FRONT + 0.0004, z0, z1)
    for z in (z0 - 0.0002, z1 + 0.0002):
        d.cyl(P.brass, (0, FRONT - 0.0016, z), 0.0024, LABEL_W + 0.020, rot=(0, 90, 0), seg=10)
    for sx in (-1, 1):
        xa, xb = (x1 - 0.0004, x1 + 0.0110) if sx > 0 else (x0 - 0.0110, x0 + 0.0004)
        d.boxb(P.brass, xa, xb, FRONT - 0.0022, FRONT + 0.0004, z0 - 0.0028, z1 + 0.0028)
        d.cyl(P.brass, ((xa + xb) / 2, FRONT - 0.0030, LABEL_Z), 0.0030, 0.0016, rot=(90, 0, 0), seg=12)
        d.boxb(P.black, (xa + xb) / 2 - 0.0022, (xa + xb) / 2 + 0.0022, FRONT - 0.0039, FRONT - 0.0036,
               LABEL_Z - 0.0004, LABEL_Z + 0.0004)
    # CLASSIFIED in stencil block letters, between two redaction bars
    ly0, ly1 = CARD_Y - 0.0005, CARD_Y + 0.0003
    w = _word(d, P.black, "CLASSIFIED", 0.0, LABEL_Z - LET_H / 2, ly0, ly1)
    for sx in (-1, 1):
        a, c = w / 2 + 0.010, x1 - 0.010
        d.boxb(P.black, min(sx * a, sx * c), max(sx * a, sx * c), ly0, ly1, LABEL_Z - 0.0030, LABEL_Z + 0.0030)
    detail = d.finish("drawer_detail")
    ob = G.join([front, detail], "drawer")
    PR.baked(ob, SPEC)
    return [ob]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
