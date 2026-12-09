"""One generic hardcover for the /home Library (site/components/library3d), built from the room's
project-book geometry (props/books.py, `project_book`): a rounded cloth spine, a back board, a
page block standing a little in from the boards, and a front board on a hinge.

Unlike the room's books (one shared `paper_prints` atlas), this book has three materials so the
site can give each project its own canvas-drawn maps:
  cover   the front board's outside (UV 0..1 over the whole board, u from the hinge to the fore
          edge, v from the tail up); every other cloth face (back board, board edges, inner wrap)
          samples the plain-cloth band at u 0.01..0.05
  spine   the outside of the spine wrap (u 0..1 from the back board to the front board, as seen
          from the room; v from the tail up)
  pages   the first page under the cover (u 0..0.74), the page-block edges (u 0.80..1.0, page
          lines run across u) and the endpaper inside the front board (u 0.76..0.78)

glTF nodes (Y up; the book stands on y = 0, origin at the bottom centre of its footprint, the
spine faces +Z, the front cover is on +X):
  book             root
  book_body        MESH: spine wrap, back board, page block
  book_cover       EMPTY on the hinge line; rotate about +Y by a NEGATIVE angle to open
  book_cover_mesh  MESH: the front board

Size: t 0.044 x h 0.245 x d 0.168 m (the average of the room's eleven). The site scales it per
project to the room's t, h, d.

Run (nothing else in room-src is touched):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P room-src/scripts/export_library_book.py -- <out.glb>
then compress (meshopt) into the site:
  npx @gltf-transform/cli@4 meshopt <out.glb> site/public/models/library/book.glb"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector

# the room's constants (props/books.py)
TB = 0.0028           # board thickness
SQ = 0.003            # the boards stand this proud of the page block
T, H, D = 0.044, 0.245, 0.168
K = 6                 # spine arc segments

CLOTH_BAND = (0.01, 0.05)
TITLE_U = (0.0, 0.74)
ENDPAPER_U = (0.76, 0.78)
EDGE_U = (0.80, 1.0)


def material(name, rgb, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    return m


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = {
        "cover": material("cover", (0.35, 0.12, 0.08), 0.78),
        "spine": material("spine", (0.35, 0.12, 0.08), 0.72),
        "pages": material("pages", (0.80, 0.75, 0.64), 0.92),
    }
    order = ["cover", "spine", "pages"]

    a, bulge = T / 2, T * 0.16
    ys = -D / 2                                   # spine apex
    yh = ys + bulge + 0.004                       # hinge line
    yb = D / 2

    def arc(off=0.0):                             # +x board -> apex -> -x board
        out = []
        for i in range(K + 1):
            phi = math.pi * i / K
            c, s = math.cos(phi), math.sin(phi)
            p = Vector((a * c, bulge - bulge * s))
            nrm = Vector((c / a, -s / bulge)).normalized()
            q = p + nrm * off
            out.append((q.x, ys + q.y))
        return out

    def band(co):
        return (CLOTH_BAND[0] + (CLOTH_BAND[1] - CLOTH_BAND[0]) * ((co.y - ys) / D), co.z / H)

    def prism(bm, uvl, pts, z0, z1, paint, smooth):
        bot = [bm.verts.new((x, y, z0)) for x, y in pts]
        top = [bm.verts.new((x, y, z1)) for x, y in pts]
        n = len(pts)
        caps = [bm.faces.new(bot[::-1]), bm.faces.new(top)]
        sides = [bm.faces.new((bot[i], bot[(i + 1) % n], top[(i + 1) % n], top[i])) for i in range(n)]
        bmesh.ops.recalc_face_normals(bm, faces=caps + sides)
        for i, f in enumerate(sides):
            f.smooth = i in smooth
        for f in caps + sides:
            f.normal_update()
            mat, fn = paint(f)
            f.material_index = order.index(mat)
            for lp in f.loops:
                lp[uvl].uv = fn(lp.vert.co)

    def to_mesh(name, bm):
        me = bpy.data.meshes.new(name)
        bm.normal_update()
        bm.to_mesh(me)
        bm.free()
        for k in order:
            me.materials.append(mats[k])
        me.validate()
        me.update()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob

    # ---- body: the case (spine wrap + back board, one closed C) and the page block
    outer, inner = arc(), arc(-TB)
    case = ([(a, ys + bulge + 0.0005)] + outer[1:] + [(-a, yb), (-a + TB, yb)]
            + list(reversed(inner[1:])) + [(a - TB, ys + bulge + 0.0005)])
    pa = a - TB - 0.0004
    y_blk0 = ys + bulge * 0.55 + TB
    blk = [(pa, y_blk0), (-pa, y_blk0), (-pa, yb - SQ), (pa, yb - SQ)]

    def case_paint(f):
        n = f.normal
        if n.y < -0.02 and abs(n.z) < 0.5 and f.calc_center_median().y < ys + bulge + 0.001:
            def spine_uv(co):
                if co.y < ys + bulge:
                    ang = math.atan2(max(0.0, (ys + bulge) - co.y) / bulge, co.x / a)
                else:
                    ang = 0.0 if co.x > 0 else math.pi
                return (1.0 - ang / math.pi, co.z / H)
            return "spine", spine_uv
        return "cover", band

    def block_paint(f):
        n = f.normal
        if n.x > 0.9:                             # the first page, under the cover
            return "pages", lambda co: (TITLE_U[0] + (TITLE_U[1] - TITLE_U[0]) * (co.y - y_blk0) / (yb - SQ - y_blk0),
                                        (co.z - SQ) / (H - 2 * SQ))
        if abs(n.z) > 0.9:                        # head and tail: lines across the thickness
            return "pages", lambda co: (EDGE_U[0] + (EDGE_U[1] - EDGE_U[0]) * (co.x + pa) / (2 * pa),
                                        (co.y - y_blk0) / (yb - SQ - y_blk0))
        return "pages", lambda co: (EDGE_U[0] + (EDGE_U[1] - EDGE_U[0]) * (co.x + pa) / (2 * pa),
                                    (co.z - SQ) / (H - 2 * SQ))

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    prism(bm, uvl, case, 0.0, H, case_paint, set(range(0, K)))
    prism(bm, uvl, blk, SQ, H - SQ, block_paint, set())
    body = to_mesh("book_body", bm)

    # ---- front board, built at the hinge so its object origin is the hinge line
    hx, hy = a, yh
    cov = [(a - TB - hx, yh - hy), (a - hx, yh - hy), (a - hx, yb - hy), (a - TB - hx, yb - hy)]

    def cover_paint(f):
        n = f.normal
        if n.x > 0.9:
            return "cover", lambda co: ((co.y) / (yb - yh), co.z / H)
        if n.x < -0.9:
            return "pages", lambda co: (ENDPAPER_U[0] + (ENDPAPER_U[1] - ENDPAPER_U[0]) * co.y / (yb - yh), co.z / H)
        return "cover", lambda co: (CLOTH_BAND[0] + (CLOTH_BAND[1] - CLOTH_BAND[0]) * co.y / (yb - yh), co.z / H)

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    prism(bm, uvl, cov, 0.0, H, cover_paint, set())
    cover = to_mesh("book_cover_mesh", bm)

    root = bpy.data.objects.new("book", None)
    hinge = bpy.data.objects.new("book_cover", None)
    for o in (root, hinge):
        bpy.context.scene.collection.objects.link(o)
    hinge.location = (hx, hy, 0.0)
    body.parent = root
    hinge.parent = root
    cover.parent = hinge
    for o in (body, cover):
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = 0.0006
        mod.segments = 1
        mod.limit_method = "ANGLE"
    return root


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv else "library_book.glb"
    build()
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_apply=True,
                              export_materials="EXPORT", export_animations=False)
    print(f"[export_library_book] wrote {out}")


if __name__ == "__main__":
    main()
