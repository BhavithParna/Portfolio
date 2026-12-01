"""Photo atlas (look pass 4): the owner's real photographs on the prints of Luca's cork board
(props/luca_board.py) and in the desk photo frame (props/photo_frame.py).

One 2048 x 1024 px JPEG (look pass 6; it was 1024 square) holds all fourteen pictures, each cropped to its print's image shape, with an
8 px gutter of repeated edge pixels round every cell (bilinear filtering and mips never reach the
next photo). Both props put it on ONE material, `luca_photos` (base colour on UV0), so the photos
cost one material and one extra draw call per prop, nothing more.

Grade: the photos are daylight phone shots of an apricot dog on white tiles. Printed and pinned in
a dusk room they are graded once, here, so they sit in the room's light instead of glowing like
screens: 22 % desaturated, a warm print tint, blacks lifted a little and whites held under paper
white. The owner's portrait (a dark, motion-blurred night shot) gets its shadows opened as well,
or it would print as a black square.

Sources (room-src/ref, the owner's own files): luca/<nnn>.webp (175 thumbnails of Luca) and
about-photo.jpg (the owner). Picked by eye for variety (balcony, floor, bed, close-ups; sitting,
lying, standing, playing) and for a subject that survives each print's crop.

The pure layout part (CELLS, SOURCES, uv_rect) has no bpy import, so the system python can run
`python3 -P room-src/lib/photos.py <out.jpg>` to write the atlas for a look."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

REF = Path(__file__).resolve().parents[1] / "ref"
SIZE = 1024          # atlas height; the Luca prints fill the left 1024 x 1024
WIDTH = 2048         # look pass 6: the right half holds the owner's portrait at 714 x 1008 px
QUALITY = 86
VERSION = 2          # bump when cells, crops or the grade change (rebuilds the cached JPEG)
GUTTER = 8

# cell rectangles in atlas pixels, (x0, y0, x1, y1), row 0 at the TOP of the image. Each cell has
# the exact aspect of the print area it fills (luca_board.CARDS image rects, the frame's window)
CELLS = {
    # row A, h 200: two wides (1.60) and a 4x6 landscape (1.55)
    "wide_a": (8, 8, 328, 208), "wide_b": (336, 8, 656, 208), "print_l_a": (664, 8, 974, 208),
    # row B: two more 4x6 landscapes, two minis (0.74)
    "print_l_b": (8, 216, 318, 416), "print_l_c": (326, 216, 636, 416),
    "mini_a": (644, 216, 792, 416), "mini_b": (800, 216, 948, 416),
    # row C: two minis, three squares
    "mini_c": (8, 424, 156, 624), "mini_d": (164, 424, 312, 624),
    "square_a": (320, 424, 520, 624), "square_b": (528, 424, 728, 624), "square_c": (736, 424, 936, 624),
    # row D, h 384: the 4x6 portrait (0.646)
    "print_p_a": (288, 632, 536, 1016),
    # look pass 6 (review new defect 5): the desk frame's print (0.709) had a 272 x 384 px cell and
    # its close-up shows it about 330 px wide, so it was magnified and soft. It now has the right
    # half of a 2048 x 1024 atlas to itself, 714 x 1008 px (the source crop is 1072 x 1512). The
    # motion blur in it is the photograph's own (a night shot), not the texture's
    "frame": (1040, 8, 1754, 1016),
}

# cell -> (source file under ref/, focus (x, y) in 0..1 of the photo, zoom: crop size as a share
# of the largest crop of the cell's aspect that fits; 1 = as wide as possible)
SOURCES = {
    "wide_a": ("luca/056.webp", (0.56, 0.55), 1.0),       # lying on the balcony tiles, tongue out
    "mini_a": ("luca/023.webp", (0.55, 0.52), 1.0),       # close-up on the balcony, looking up
    "print_l_a": ("luca/094.webp", (0.62, 0.50), 1.0),    # stretched out on the bed, face on
    "square_a": ("luca/006.webp", (0.52, 0.42), 0.92),    # close-up, sitting
    "mini_b": ("luca/124.webp", (0.50, 0.52), 1.0),       # sitting by the balcony rail
    "mini_c": ("luca/175.webp", (0.50, 0.42), 1.0),       # standing, grinning at the camera
    "print_p_a": ("luca/026.webp", (0.50, 0.50), 1.0),    # up on his hind legs for a treat
    "square_b": ("luca/158.webp", (0.50, 0.42), 1.0),     # chin on the checked rug
    "wide_b": ("luca/053.webp", (0.48, 0.55), 1.0),       # with his red ball on the floor
    "mini_d": ("luca/083.webp", (0.55, 0.58), 1.0),       # profile at the balcony
    "print_l_b": ("luca/167.webp", (0.55, 0.52), 1.0),    # curled up on a grey blanket
    "square_c": ("luca/135.webp", (0.50, 0.42), 1.0),     # lying on the tiles, front on
    "print_l_c": ("luca/008.webp", (0.52, 0.62), 1.0),    # on a cushion among boxes
    "frame": ("about-photo.jpg", (0.50, 0.45), 1.0),      # the owner
}


def uv_rect(key, inset=0.5):
    """(u0, v0, u1, v1) of a cell in Blender UV space (v = 0 at the image's bottom row), inset by
    `inset` texels so bilinear filtering stays inside the cell."""
    x0, y0, x1, y1 = CELLS[key]
    w, h = float(WIDTH), float(SIZE)
    return ((x0 + inset) / w, 1.0 - (y1 - inset) / h, (x1 - inset) / w, 1.0 - (y0 + inset) / h)


def write_atlas(out_path):
    """Write the atlas JPEG with Pillow (system python). Returns the path."""
    import numpy as np
    from PIL import Image

    def crop_box(w, h, aspect, focus, zoom):
        cw = min(w, h * aspect) * zoom
        ch = cw / aspect
        cx = min(max(focus[0] * w, cw / 2), w - cw / 2)
        cy = min(max(focus[1] * h, ch / 2), h - ch / 2)
        return (cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2)

    def grade(a, portrait=False):
        a = a.astype(np.float64) / 255.0
        if portrait:                                    # open the night portrait's shadows
            a = a ** 0.78
        lum = a @ np.array([0.2126, 0.7152, 0.0722])
        a = lum[..., None] + (a - lum[..., None]) * 0.78             # 22 % desaturated
        a = a * np.array([1.035, 1.0, 0.91])                          # warm print tint
        a = 0.035 + a * 0.90                                          # lifted blacks, whites under paper
        return np.clip(np.rint(a * 255.0), 0, 255).astype(np.uint8)

    atlas = np.full((SIZE, WIDTH, 3), 96, np.uint8)
    for key, (x0, y0, x1, y1) in CELLS.items():
        src, focus, zoom = SOURCES[key]
        im = Image.open(REF / src).convert("RGB")
        w, h = im.size
        box = crop_box(w, h, (x1 - x0) / (y1 - y0), focus, zoom)
        # cell plus gutter, filled by edge extension: crop the cell, then pad by repeating edges
        cell = im.resize((x1 - x0, y1 - y0), Image.LANCZOS, box=box)
        a = grade(np.asarray(cell), portrait=src.startswith("about"))
        g = GUTTER // 2 + 2
        a = np.pad(a, ((g, g), (g, g), (0, 0)), mode="edge")
        atlas[y0 - g:y1 + g, x0 - g:x1 + g] = a              # cells sit >= 8 px inside the atlas
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(atlas).save(out_path, "JPEG", quality=QUALITY, optimize=True, progressive=True)
    return out_path


# ----------------------------------------------------------------------------- Blender side

def material():
    """The shared `luca_photos` material (base colour = the atlas on UV0), built once per run.
    The JPEG is cached in .work/build/tex and rebuilt when VERSION changes."""
    import bpy
    from . import surfaces as S
    m = bpy.data.materials.get("luca_photos")
    if m is not None:
        return m
    jpg = S.TEX_DIR / "luca_photos.jpg"
    stamp = S.TEX_DIR / "luca_photos.version"
    if not jpg.exists() or not stamp.exists() or stamp.read_text().strip() != str(VERSION):
        p = subprocess.run([S._system_python(), "-P", str(Path(__file__).resolve()), str(jpg)],
                           capture_output=True, text=True)
        if p.returncode != 0:
            raise RuntimeError(f"photo atlas failed: {p.stderr[-1200:]}")
        stamp.write_text(str(VERSION))
    return S.image_material("luca_photos", jpg, roughness=0.55)


def photo_quad(builder, key, corners, M, depth=0.00008):
    """One photo on a Builder: a sliver `depth` thick whose front face carries the cell `key`
    upright seen from -Y. corners = (bottom-left, bottom-right, top-right, top-left) (x, y, z) of
    the front, in the frame M places; the back is `depth` further along +y (closed, so the prop
    judge can tell its outside; the back face lies on the card and is removed as buried)."""
    import bmesh
    from mathutils import Vector
    bm = builder.bm
    uvl = bm.loops.layers.uv.get("uv0") or bm.loops.layers.uv.new("uv0")
    fr = [bm.verts.new(M @ Vector(c)) for c in corners]
    bk = [bm.verts.new(M @ (Vector(c) + Vector((0.0, depth, 0.0)))) for c in corners]
    faces = [bm.faces.new(fr), bm.faces.new(bk[::-1])]
    faces += [bm.faces.new((fr[i], bk[i], bk[(i + 1) % 4], fr[(i + 1) % 4])) for i in range(4)]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    u0, v0, u1, v1 = uv_rect(key)
    uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    mid = ((u0 + u1) / 2, (v0 + v1) / 2)
    for f in faces:
        for lp in f.loops:
            lp[uvl].uv = uvs[fr.index(lp.vert)] if f is faces[0] else mid
    builder._tag(faces, material(), False)
    return faces[0]


if __name__ == "__main__":
    print(write_atlas(sys.argv[1] if len(sys.argv) > 1 else "luca_photos.jpg"))
