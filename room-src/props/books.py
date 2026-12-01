"""The project shelf (look pass 7): the owner's eleven projects as cloth-bound books, in the
order of src/lib/projects.ts, between two steel L bookends on the lower shelf, plus a short
decorative stack past the right bookend (never between the eleven).

Contract (plan/contract.md, "Project books"). Per book, in Blender axes:
  book__<slug>                 EMPTY, origin at the bottom centre of the book's footprint, local +Z
                               up the book (the leaning companion carries its lean here), local -Y
                               out of the spine (toward the room), local +X toward the front cover
  book__<slug>__body           MESH: spine, back board, page block (cream on the three open sides,
                               the first page a flat cream face with the title printed small)
  book__<slug>__cover          EMPTY on the hinge line (front board meets the spine, shelf level);
                               rotating it about its local +Z (glTF +Y) by a NEGATIVE angle opens
  book__<slug>__cover_mesh     MESH: the front board only
Every mesh uses the one `paper_prints` material (lib/prints.py: spine, cloth swatch, title page
and paper cells per book), so a book is two draw calls. The books are tagged rb_skip (they are
never 'cover' for the buried-face pass: the shelf under a book and the faces between two books
stay) and cast no shadow and block no bounce in the bake (a removed book leaves no dark slab).

Local: the row runs along X (centred), the shelf's wall edge is at y +0.105, shelf top z 0.
Spines face -Y."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import common as C, geo as G, prints as PRN, prop as PR  # noqa: E402
from lib.palette import BOOKS as CLOTHS, P  # noqa: E402

BACK = 0.105          # wall side of the shelf
FRONT = -0.092        # where the spines sit
END_T = 0.0015        # bookend sheet thickness
END_L = 0.095
END_R = 0.004
GAP = 0.0016
X0 = -0.440           # inner face of the left bookend
TB = 0.0028           # board thickness
SQ = 0.003            # the boards stand this proud of the page block
SPEC = dict(id="books", size=(0.94, 0.20, 0.262), tris=9000, lm_density=1.6, atlas="props", tol=0.2)


def _uv(key, s, t):
    return PRN.page_uv(key, min(1.0, max(0.0, s)), min(1.0, max(0.0, t)))


def _mesh(name, parts):
    """parts: list of (outline [(x, y)], z0, z1, uv function(face, loop) or None). Each part is
    a closed prism. Returns the object (one material: paper_prints)."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new(C.UV0)
    for pts, z0, z1, paint, smooth in parts:
        bot = [bm.verts.new((x, y, z0)) for x, y in pts]
        top = [bm.verts.new((x, y, z1)) for x, y in pts]
        n = len(pts)
        faces = [bm.faces.new(bot[::-1]), bm.faces.new(top)]
        sides = [bm.faces.new((bot[i], bot[(i + 1) % n], top[(i + 1) % n], top[i])) for i in range(n)]
        bmesh.ops.recalc_face_normals(bm, faces=faces + sides)
        for i, f in enumerate(sides):
            f.smooth = i in smooth
        for f in faces + sides:
            f.normal_update()
            for lp in f.loops:
                lp[uvl].uv = paint(f, lp.vert.co)
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.materials.append(PRN.material())
    me.validate()
    me.update()
    return C._link(bpy.data.objects.new(name, me))


def project_book(bk):
    """One project book in its own frame (origin bottom centre of the footprint)."""
    slug, t, h, d = bk["slug"], bk["t"], bk["h"], bk["d"]
    a, bulge, k = t / 2, t * 0.16, 6
    ys = -d / 2                                          # spine apex
    yh = ys + bulge + 0.004                              # hinge line (y)
    yb = d / 2
    cloth, spine, paper, title = f"cloth:{slug}", f"spine:{slug}", "bookpaper", f"title:{slug}"

    def arc(off=0.0):                                    # +x board -> apex -> -x board
        out = []
        for i in range(k + 1):
            phi = math.pi * i / k
            c, s = math.cos(phi), math.sin(phi)
            p = Vector((a * c, bulge - bulge * s))
            nrm = Vector((c / a, -s / bulge)).normalized()
            q = p + nrm * off
            out.append((q.x, ys + q.y))
        return out

    def cloth_uv(f, co):
        return _uv(cloth, (co.y - ys) / d, co.z / h)

    def spine_uv(f, co):
        n = f.normal
        if n.y < -0.02 and abs(n.z) < 0.5 and f.calc_center_median().y < ys + bulge + 0.001:               # the wrap, as seen from the room: u from -x to +x
            ang = math.atan2(max(0.0, (ys + bulge) - co.y) / bulge, co.x / a) if co.y < ys + bulge else (0.0 if co.x > 0 else math.pi)
            return _uv(spine, 1.0 - ang / math.pi, co.z / h)
        return cloth_uv(f, co)

    outer, inner = arc(), arc(-TB)
    # case: the spine wrap and the back board (-x), one closed C
    case = ([(a, ys + bulge + 0.0005)] + outer[1:] + [(-a, yb), (-a + TB, yb)]
            + list(reversed(inner[1:])) + [(a - TB, ys + bulge + 0.0005)])
    pa = a - TB - 0.0004
    y_blk0 = ys + bulge * 0.55 + TB
    blk = [(pa, y_blk0), (-pa, y_blk0), (-pa, yb - SQ), (pa, yb - SQ)]

    def page_uv(f, co):
        n = f.normal
        if n.x > 0.9:                                    # the first page, under the cover
            return _uv(title, (co.y - y_blk0) / (yb - SQ - y_blk0), (co.z - SQ) / (h - 2 * SQ))
        return _uv(paper, 0.5 + co.x / t * 0.6, co.z / h)

    body = _mesh(f"book__{slug}__body", [(case, 0.0, h, spine_uv, set(range(0, k))),
                                         (blk, SQ, h - SQ, page_uv, set())])
    cov = [(a - TB, yh), (a, yh), (a, yb), (a - TB, yb)]

    def cover_uv(f, co):
        if f.normal.x < -0.9:                            # the inside: endpaper
            return _uv(paper, 0.5, co.z / h)
        return cloth_uv(f, co)

    cover = _mesh(f"book__{slug}__cover_mesh", [(cov, 0.0, h, cover_uv, set())])
    root = G.empty(f"book__{slug}")
    hinge = G.empty(f"book__{slug}__cover", at=(a, yh, 0.0))
    for o in (body, cover):
        PR.baked(o, SPEC)
        o["rb_skip"] = 1
        # lit as if alone on the shelf: no shadow on (or bounce blocked for) its neighbours, the
        # shelf, or its own first page, so sliding one out never uncovers a black slab
        o.visible_shadow = False
        o.visible_diffuse = False
    for o in (root, hinge):
        PR.node(o, SPEC)
        PR.pivot(o)
    G.parent(body, root)
    G.parent(hinge, root)
    G.parent(cover, hinge)
    return root, [root, body, hinge, cover]


class Deco:
    """Bookends and the decorative stack (static, one mesh named `books`)."""

    def __init__(self):
        self.b = G.Builder()

    def prism(self, paint, pts, z0, z1, M, smooth=(), caps=None):
        bm = self.b.bm
        bot = [bm.verts.new(M @ Vector((x, y, z0))) for x, y in pts]
        top = [bm.verts.new(M @ Vector((x, y, z1))) for x, y in pts]
        cap = [bm.faces.new(bot[::-1]), bm.faces.new(top)]
        sd = [bm.faces.new((bot[i], bot[(i + 1) % len(pts)], top[(i + 1) % len(pts)], top[i]))
              for i in range(len(pts))]
        bmesh.ops.recalc_face_normals(bm, faces=cap + sd)
        self.b._tag(cap, caps or paint, False)
        self.b._tag([f for i, f in enumerate(sd) if i in smooth], paint, True)
        self.b._tag([f for i, f in enumerate(sd) if i not in smooth], paint, False)

    def bookend(self, x_in, sign):
        y0, y1, H, rr = FRONT + 0.006, FRONT + 0.128, 0.162, 0.016
        outline = [(y0, END_R)]
        outline += [(y0 + rr - rr * math.cos(math.pi / 2 * i / 4), H - rr + rr * math.sin(math.pi / 2 * i / 4))
                    for i in range(5)]
        outline += [(y1 - rr + rr * math.sin(math.pi / 2 * i / 4), H - rr + rr * math.cos(math.pi / 2 * i / 4))
                    for i in range(5)]
        outline += [(y1, END_R)]
        xo = x_in - sign * END_T
        x0, x1 = sorted((xo, x_in))
        swap = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        self.prism(P.steel, outline, x0, x1, swap, smooth=set(range(1, 10)))
        # the base runs AWAY from the books (a project book slides out over a clear shelf)
        bx0, bx1 = sorted((xo, xo - sign * END_L))
        self.b.boxb(P.steel, bx0, bx1, y0, y1, 0.0, END_T)

    def flat_book(self, t, ln, d, cover, x, y, z, yaw=0.0):
        """A closed book lying flat: boards, a paler page block showing on three sides."""
        M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(yaw), 4, "Z")
        self.b.boxb(cover, 0.0, ln, 0.0, d, 0.0, 0.0028, M=M)
        self.b.boxb(cover, 0.0, ln, 0.0, d, t - 0.0028, t, M=M)
        self.b.boxb(cover, 0.0, ln, 0.0, 0.004, 0.0028, t - 0.0028, M=M)             # spine, toward the room
        self.b.boxb(P.paper, 0.004, ln - 0.004, 0.004, d - 0.004, 0.0028, t - 0.0028, M=M)


def build():
    out, x = [], X0 + 0.0006
    deco = Deco()
    deco.bookend(X0, +1)
    prev = None
    for bk in PRN.BOOKS:
        t, h = bk["t"], bk["h"]
        root, objs = project_book(bk)
        y = FRONT + bk["d"] / 2
        y += {1: 0.003, 4: 0.005, 6: 0.002, 8: 0.004}.get(len(out) // 4, 0.0)      # spines a little uneven
        lean = bk.get("lean", 0.0)
        if lean:
            # the companion leans on its parent: its top left edge on the parent's right board
            th = math.radians(lean)
            x_foot = x - GAP + h * math.sin(th) + 0.001
            root.matrix_world = (Matrix.Translation((x_foot, y, 0.0)) @ Matrix.Rotation(-th, 4, "Y")
                                 @ Matrix.Translation((t / 2, 0.0, 0.0)))
            x = x_foot + t * math.cos(th) + 0.004
        else:
            root.matrix_world = Matrix.Translation((x + t / 2, y, 0.0))
            x += t + GAP
        C.sync()
        out += objs
    x_end = x + 0.001
    deco.bookend(x_end, -1)
    # a short ragged stack past the bookend, spines to the room
    sx, z = x_end + 0.125, 0.0
    for i, (t, ln, d, cover) in enumerate(((0.036, 0.230, 0.160, CLOTHS[12]), (0.024, 0.205, 0.136, CLOTHS[6]),
                                           (0.030, 0.190, 0.142, CLOTHS[0]))):
        deco.flat_book(t, ln, d, cover, sx + (0.0, 0.012, 0.004)[i], FRONT + (0.004, 0.012, 0.0)[i], z, yaw=(1.5, -4.0, 3.0)[i])
        z += t + 0.0004
    main = deco.b.finish("books", bevel=0.0008, bevel_seg=1)
    PR.baked(main, SPEC)
    for o in out:
        if o.parent is None:
            G.parent(o, main)
    return [main] + out


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
