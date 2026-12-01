"""Mesh builder for the room: primitives accumulate into one bmesh, each face carrying a
*paint* (a linear colour in the 'Col' corner attribute + a shared finish material), so one
prop is one or two materials, i.e. one or two draw calls in the browser.

Ported from the approved greybox (room-src/greybox.py, class MB) and extended.

    from lib import geo as G
    b = G.Builder()
    b.box(G.paint("#5e3b23", "satin"), (0, 0, 0.05), (0.2, 0.1, 0.1))
    b.cyl(G.paint("#1b1b1d", "metal"), (0, 0, 0.12), 0.01, 0.04)
    ob = b.finish("speaker", bevel=0.003)

Conventions (plan/contract.md + room-src/README.md):
  * metres, Blender Z-up; a prop is built in LOCAL space, base centre at the origin resting on
    z = 0, front toward local -Y; wall-mounted props have their back on the y = 0 plane.
  * paint colours: '#rrggbb' is sRGB (converted to linear), a 3-tuple is linear.
  * finishes: matte, satin, gloss, fabric, metal, chrome (roughness/metallic below). Metallic is
    kept modest because light-mapped metals are lit by the environment map in three.js.
  * a bpy Material can be passed instead of a paint (emissive, glass, textured); its faces get
    white vertex colour.

Public API
  paint(color, finish='matte') -> Paint
  finish_material(finish) -> Material
  Builder(): box, boxb, cyl, ell, tube, lathe, prism, quad, ribbon, finish(name, ...)
  screen_quad(name, w, h, mat, *, at, rot_deg, uv_top_is_v0=True) -> Object  (UV0 0..1 over the display)
  empty(name, at, rot_deg) -> Object
  TRS(t, r_deg, s) -> Matrix ; catmull(points, n)
"""
from __future__ import annotations

import math
from collections import namedtuple

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

from . import common as C
from . import materials as M

COL = "Col"   # corner colour attribute read by the finish materials (exported as COLOR_0)

FINISHES = {
    "matte": dict(roughness=0.86, metallic=0.0),
    "satin": dict(roughness=0.55, metallic=0.0),
    "gloss": dict(roughness=0.3, metallic=0.0),
    "fabric": dict(roughness=1.0, metallic=0.0),
    "metal": dict(roughness=0.4, metallic=0.55),
    "chrome": dict(roughness=0.2, metallic=0.7),
}

Paint = namedtuple("Paint", "rgb fin")


def paint(color, finish="matte"):
    if finish not in FINISHES:
        raise ValueError(f"finish {finish!r} not in {sorted(FINISHES)}")
    rgb = M.srgb(color)
    # never pure black: Cycles' lighting-only bake divides by the diffuse colour
    rgb = tuple(max(c, 0.0035) for c in rgb)
    return Paint(rgb, finish)


def finish_material(fin):
    """Shared Principled material whose base colour is the 'Col' corner attribute."""
    name = f"pt_{fin}"
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    spec = FINISHES[fin]
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    ca = nt.nodes.new("ShaderNodeVertexColor")
    ca.layer_name = COL
    nt.links.new(ca.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = spec["roughness"]
    p.inputs["Metallic"].default_value = spec["metallic"]
    mat.use_backface_culling = True
    mat.diffuse_color = (0.5, 0.5, 0.5, 1.0)
    mat["finish"] = fin
    return mat


def TRS(t=(0, 0, 0), r=(0, 0, 0), s=(1, 1, 1)):
    """Translation @ rotation (XYZ Euler, degrees) @ scale."""
    if isinstance(s, (int, float)):
        s = (s, s, s)
    return (Matrix.Translation(Vector(t)) @ Euler([math.radians(a) for a in r], "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal(Vector((s[0], s[1], s[2], 1.0))))


def catmull(pts, n=6):
    P_ = [Vector(p) for p in pts]
    if len(P_) < 3:
        return P_
    out = []
    for i in range(len(P_) - 1):
        p0 = P_[i - 1] if i > 0 else P_[i] + (P_[i] - P_[i + 1])
        p1, p2 = P_[i], P_[i + 1]
        p3 = P_[i + 2] if i + 2 < len(P_) else P_[i + 1] + (P_[i + 1] - P_[i])
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P_[-1])
    return out


class Builder:
    """Accumulates primitives (each face with its paint) into one mesh object.
    Every primitive takes an optional matrix M applied after its own placement."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new(COL)
        self.mats = []
        self.n_faces = 0

    # -------------------------------------------------------------------- internals
    def _mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def _faces_of(self, verts):
        """The faces using `verts`, in bmesh storage order (look pass 8: a set's order follows
        memory addresses, and it reached recalc_face_normals and friends: the same build gave
        different meshes from run to run)."""
        fs = set()
        for v in verts:
            fs.update(v.link_faces)
        self.bm.faces.index_update()
        return sorted(fs, key=lambda f: f.index)

    def _tag(self, faces, p, smooth):
        if isinstance(p, Paint):
            mat, rgba = finish_material(p.fin), (*p.rgb, 1.0)
        elif isinstance(p, bpy.types.Material):
            mat, rgba = p, (1.0, 1.0, 1.0, 1.0)
        else:
            raise TypeError(f"expected a Paint or a Material, got {p!r}")
        mi = self._mi(mat)
        for f in faces:
            f.material_index = mi
            f.smooth = smooth
            for lp in f.loops:
                lp[self.col] = rgba
        self.n_faces += len(faces)
        return faces

    @staticmethod
    def _sharp_ngons(faces):
        for f in faces:
            if len(f.verts) > 4:
                f.smooth = False
                for e in f.edges:
                    e.smooth = False

    # -------------------------------------------------------------------- primitives
    def box(self, p, c, size, r=(0, 0, 0), M=None):
        """Box centred at c with size (x, y, z), rotated by r (degrees)."""
        mtx = (M or Matrix()) @ TRS(c, r, size)
        v = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mtx)["verts"]
        return self._tag(self._faces_of(v), p, False)

    def boxb(self, p, x0, x1, y0, y1, z0, z1, M=None):
        """Box from its bounds."""
        return self.box(p, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), M=M)

    def cyl(self, p, c, r, h, r2=None, rot=(0, 0, 0), seg=24, smooth=True, M=None, caps=True):
        """Cylinder/frustum centred at c, axis local Z before rot."""
        mtx = (M or Matrix()) @ TRS(c, rot)
        v = bmesh.ops.create_cone(self.bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r,
                                  radius2=(r if r2 is None else r2), depth=h, matrix=mtx)["verts"]
        fs = self._tag(self._faces_of(v), p, smooth)
        if smooth:
            self._sharp_ngons(fs)
        return fs

    def ell(self, p, c, radii, rot=(0, 0, 0), seg=24, rings=12, M=None, cut_below=None):
        """Ellipsoid; cut_below (in unit-sphere z) removes the part under that height."""
        mtx = (M or Matrix()) @ TRS(c, rot, radii)
        v = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=rings, radius=1.0, matrix=Matrix())["verts"]
        if cut_below is not None:
            kill = [x for x in v if x.co.z < cut_below - 1e-6]
            bmesh.ops.delete(self.bm, geom=kill, context="VERTS")
            v = [x for x in v if x.is_valid]
            # close the cut with a flat cap
            edges = [e for x in v for e in x.link_edges if len(e.link_faces) == 1]
            if edges:
                self.bm.edges.index_update()
                res = bmesh.ops.holes_fill(self.bm, edges=sorted(set(edges), key=lambda e: e.index), sides=0)
                self.bm.verts.index_update()
                v = sorted(set(v) | {x for f in res["faces"] for x in f.verts}, key=lambda x: x.index)
        # recalc before the (possibly very flat) scaling: on a leaf-thin ellipsoid the
        # recalculation can pick the wrong side
        fs = self._faces_of(v)
        bmesh.ops.recalc_face_normals(self.bm, faces=list(fs))
        for x in v:
            x.co = mtx @ x.co
        if mtx.to_3x3().determinant() < 0:
            bmesh.ops.reverse_faces(self.bm, faces=list(fs))
        fs = self._tag(fs, p, True)
        self._sharp_ngons(fs)
        return fs

    def tube(self, p, pts, r, seg=8, smooth_pts=True, cap=True, flat=1.0, up=None, n=6, M=None):
        """Swept circle (or ellipse with `flat`) along a polyline / Catmull-Rom curve."""
        Pp = catmull(pts, n) if smooth_pts else [Vector(q) for q in pts]
        if M is not None:
            Pp = [M @ q for q in Pp]
        if len(Pp) < 2:
            return set()
        T = []
        for i in range(len(Pp)):
            if i == 0:
                t = Pp[1] - Pp[0]
            elif i == len(Pp) - 1:
                t = Pp[-1] - Pp[-2]
            else:
                t = Pp[i + 1] - Pp[i - 1]
            T.append(t.normalized() if t.length > 1e-9 else Vector((0, 0, 1)))
        upv = Vector(up) if up else (Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0)))
        N = T[0].cross(upv)
        N = N.normalized() if N.length > 1e-9 else Vector((1, 0, 0))
        rings_ = []
        for i in range(len(Pp)):
            if i > 0:
                b = T[i - 1].cross(T[i])
                if b.length > 1e-9:
                    N = Matrix.Rotation(T[i - 1].angle(T[i]), 3, b.normalized()) @ N
            B = T[i].cross(N).normalized()
            ring = [self.bm.verts.new(Pp[i] + N * (math.cos(2 * math.pi * k / seg) * r)
                                      + B * (math.sin(2 * math.pi * k / seg) * r * flat)) for k in range(seg)]
            rings_.append(ring)
        faces = []
        for i in range(len(rings_) - 1):
            for k in range(seg):
                faces.append(self.bm.faces.new((rings_[i][k], rings_[i][(k + 1) % seg],
                                                rings_[i + 1][(k + 1) % seg], rings_[i + 1][k])))
        if cap:
            faces.append(self.bm.faces.new(rings_[0][::-1]))
            faces.append(self.bm.faces.new(rings_[-1]))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        fs = self._tag(faces, p, True)
        self._sharp_ngons(fs)
        return fs

    def lathe(self, p, prof, seg=32, M=None, closed=False, smooth=True, sharp_deg=35):
        """Revolve a (radius, z) profile about local Z. Hard turns in the profile become sharp."""
        mtx = M or Matrix()
        rings_ = []
        for (r, z) in prof:
            if r < 1e-7:
                rings_.append([self.bm.verts.new(mtx @ Vector((0, 0, z)))])
            else:
                rings_.append([self.bm.verts.new(mtx @ Vector((r * math.cos(2 * math.pi * k / seg),
                                                               r * math.sin(2 * math.pi * k / seg), z)))
                               for k in range(seg)])
        pairs = list(zip(rings_[:-1], rings_[1:]))
        if closed:
            pairs.append((rings_[-1], rings_[0]))
        faces = []
        for a, b in pairs:
            if len(a) == 1 and len(b) == 1:
                continue
            for k in range(seg):
                k1 = (k + 1) % seg
                if len(a) == 1:
                    faces.append(self.bm.faces.new((a[0], b[k], b[k1])))
                elif len(b) == 1:
                    faces.append(self.bm.faces.new((a[k], a[k1], b[0])))
                else:
                    faces.append(self.bm.faces.new((a[k], a[k1], b[k1], b[k])))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self._tag(faces, p, smooth)
        n = len(prof)
        for i in range(n):
            if not closed and (i == 0 or i == n - 1):
                continue
            a, b, c = Vector((*prof[i - 1], 0)), Vector((*prof[i], 0)), Vector((*prof[(i + 1) % n], 0))
            d1, d2 = (b - a), (c - b)
            if d1.length < 1e-9 or d2.length < 1e-9 or len(rings_[i]) == 1:
                continue
            if math.degrees(d1.angle(d2)) > sharp_deg:
                ring = rings_[i]
                for k in range(seg):
                    e = self.bm.edges.get((ring[k], ring[(k + 1) % seg]))
                    if e:
                        e.smooth = False
        return faces

    def prism(self, p, poly, z0, z1, M=None):
        """Extrude a 2D polygon (x, y) from z0 to z1."""
        mtx = M or Matrix()
        bot = [self.bm.verts.new(mtx @ Vector((x, y, z0))) for x, y in poly]
        top = [self.bm.verts.new(mtx @ Vector((x, y, z1))) for x, y in poly]
        faces = [self.bm.faces.new(bot[::-1]), self.bm.faces.new(top)]
        n = len(poly)
        for i in range(n):
            j = (i + 1) % n
            faces.append(self.bm.faces.new((bot[i], bot[j], top[j], top[i])))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return self._tag(faces, p, False)

    def arc(self, p, c, r_in, r_out, a0, a1, depth, seg=16, scale=(1.0, 1.0), smooth=True, M=None):
        """Annular sector (a C-shaped band) in the local XY plane from angle a0 to a1 (degrees,
        from +X toward +Y), extruded along local Z by `depth` and centred at c; `scale`
        stretches the XY section (an elliptic band). Closed at both ends."""
        mtx = (M or Matrix()) @ Matrix.Translation(Vector(c))
        sx, sy = scale
        rings_ = []
        for k in range(seg + 1):
            a = math.radians(a0 + (a1 - a0) * k / seg)
            ca, sa = math.cos(a), math.sin(a)
            ring = []
            for (r, z) in ((r_out, -depth / 2), (r_out, depth / 2), (r_in, depth / 2), (r_in, -depth / 2)):
                ring.append(self.bm.verts.new(mtx @ Vector((ca * r * sx, sa * r * sy, z))))
            rings_.append(ring)
        faces = []
        for k in range(seg):
            a, b = rings_[k], rings_[k + 1]
            for i in range(4):
                j = (i + 1) % 4
                faces.append(self.bm.faces.new((a[i], b[i], b[j], a[j])))
        faces.append(self.bm.faces.new(rings_[0][::-1]))
        faces.append(self.bm.faces.new(rings_[-1]))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        fs = self._tag(faces, p, False)
        if smooth:
            # smooth across the sweep, sharp on the four section corners
            for f in fs:
                f.smooth = True
            for k in range(seg + 1):
                ring = rings_[k]
                for i in range(4):
                    e = self.bm.edges.get((ring[i], ring[(i + 1) % 4]))
                    if e:
                        e.smooth = False
            for i in range(4):
                for k in range(seg):
                    e = self.bm.edges.get((rings_[k][i], rings_[k + 1][i]))
                    if e:
                        e.smooth = False
        return fs

    def quad(self, p, pts):
        vs = [self.bm.verts.new(Vector(q)) for q in pts]
        f = self.bm.faces.new(vs)
        return self._tag({f}, p, False)

    def slab(self, p, pts, thickness, normal=None):
        """A thin plate: polygon `pts` (3D, planar) thickened along its normal (or `normal`)."""
        P_ = [Vector(q) for q in pts]
        nrm = Vector(normal) if normal else (P_[1] - P_[0]).cross(P_[2] - P_[0]).normalized()
        bot = [self.bm.verts.new(q) for q in P_]
        top = [self.bm.verts.new(q + nrm * thickness) for q in P_]
        faces = [self.bm.faces.new(bot[::-1]), self.bm.faces.new(top)]
        for i in range(len(P_)):
            j = (i + 1) % len(P_)
            faces.append(self.bm.faces.new((bot[i], bot[j], top[j], top[i])))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return self._tag(faces, p, False)

    def ribbon(self, p, pts, w, normal=(0, 1, 0), thickness=0.0):
        """A flat strip along pts (width w), optionally with thickness along `normal`."""
        nrm = Vector(normal)
        Pp = [Vector(q) for q in pts]
        left, right = [], []
        for i in range(len(Pp)):
            t = (Pp[min(i + 1, len(Pp) - 1)] - Pp[max(i - 1, 0)]).normalized()
            side = nrm.cross(t).normalized() * (w / 2)
            left.append(self.bm.verts.new(Pp[i] + side))
            right.append(self.bm.verts.new(Pp[i] - side))
        faces = []
        for i in range(len(Pp) - 1):
            faces.append(self.bm.faces.new((left[i], right[i], right[i + 1], left[i + 1])))
        if thickness > 0:
            # a closed strip: a copy offset along the normal, joined round the edges
            off = nrm.normalized() * thickness
            l2 = [self.bm.verts.new(v.co + off) for v in left]
            r2 = [self.bm.verts.new(v.co + off) for v in right]
            n = len(Pp)
            for i in range(n - 1):
                faces.append(self.bm.faces.new((l2[i + 1], r2[i + 1], r2[i], l2[i])))
                faces.append(self.bm.faces.new((left[i], left[i + 1], l2[i + 1], l2[i])))
                faces.append(self.bm.faces.new((right[i + 1], right[i], r2[i], r2[i + 1])))
            faces.append(self.bm.faces.new((left[0], l2[0], r2[0], right[0])))
            faces.append(self.bm.faces.new((left[-1], right[-1], r2[-1], l2[-1])))
            bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return self._tag(faces, p, False)

    # -------------------------------------------------------------------- output
    def finish(self, name, *, bevel=0.0, bevel_seg=2, bevel_angle=40.0, solidify=0.0, smooth_all=None):
        """Build the object (local space, origin at 0). bevel > 0 rounds every edge sharper than
        bevel_angle with harden normals (flat faces stay flat, bevels shade smooth); solidify
        gives single-surface parts thickness. Modifiers are applied, so light-map UVs see the
        final geometry."""
        name = C._new_name(name)
        if self.n_faces == 0:
            raise ValueError(f"{name}: builder has no faces")
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        self.bm = None
        for m in self.mats:
            me.materials.append(m)
        ob = C._link(bpy.data.objects.new(name, me))
        if bevel > 0 or solidify > 0:
            if solidify > 0:
                md = ob.modifiers.new("solidify", "SOLIDIFY")
                md.thickness = solidify
                md.offset = -1
                md.use_even_offset = True
            if bevel > 0:
                if smooth_all is not False:
                    for p_ in me.polygons:
                        p_.use_smooth = True
                md = ob.modifiers.new("bevel", "BEVEL")
                md.width = bevel
                md.segments = int(bevel_seg)
                md.limit_method = "ANGLE"
                md.angle_limit = math.radians(bevel_angle)
                md.use_clamp_overlap = True
                md.harden_normals = True
                md.miter_outer = "MITER_ARC"
            _apply_modifiers(ob)
        me = ob.data
        if C.UV0 not in me.uv_layers:
            C._box_project_uv0(me)
        me.validate()
        me.update()
        return ob


def _apply_modifiers(ob):
    C.sync()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    keep = old.name
    bpy.data.meshes.remove(old)
    me.name = keep
    return ob


def screen_quad(name, w, h, mat, *, at=(0, 0, 0), rot_deg=(0, 0, 0)):
    """A single display quad of w x h facing local -Y (before rot), centred at `at`.
    UV0 spans 0..1 over the display with Blender v = 0 at the TOP edge, so that after the glTF
    exporter's v flip the file (and three.js) has v = 1 at the top: '+V up' for the engine's
    canvas textures (plan/contract.md, screen ids)."""
    name = C._new_name(name)
    me = bpy.data.meshes.new(name)
    hw, hh = w / 2, h / 2
    verts = [(-hw, 0, -hh), (hw, 0, -hh), (hw, 0, hh), (-hw, 0, hh)]
    me.from_pydata(verts, [], [(0, 1, 2, 3)])
    me.update()
    R = TRS(at, rot_deg)
    me.transform(R)
    me.update()
    uv = me.uv_layers.new(name=C.UV0)
    corner = {0: (0.0, 1.0), 1: (1.0, 1.0), 2: (1.0, 0.0), 3: (0.0, 0.0)}   # (u, v) with v = 0 at the top
    for li, lp in enumerate(me.loops):
        uv.data[li].uv = corner[lp.vertex_index]
    me.materials.append(mat)
    # face must point toward -Y (local front): vertices above wind counter-clockwise seen from -Y
    ob = C._link(bpy.data.objects.new(name, me))
    C.sync()
    n = ob.data.polygons[0].normal
    want = (R.to_3x3() @ Vector((0, -1, 0))).normalized()
    if n.dot(want) < 0:
        ob.data.flip_normals()
    return ob


def join(objs, name):
    """Join builder outputs (local space, identity transforms) into one object `name`; the
    finish materials are shared, so this keeps a prop at one draw call per finish."""
    objs = [o for o in objs if o is not None]
    if len(objs) == 1:
        objs[0].name = name
        objs[0].data.name = name
        return objs[0]
    tmp = C._new_name(name + "_j")
    ob = C.join(objs, tmp)
    ob.name = name
    ob.data.name = name
    return ob


def empty(name, at=(0, 0, 0), rot_deg=(0, 0, 0)):
    """A pivot node (glTF node without a mesh). Used for parts the engine rotates, so mesh
    quantisation (which moves a leaf mesh node's origin) never moves the pivot."""
    name = C._new_name(name)
    ob = C._link(bpy.data.objects.new(name, None))
    ob.empty_display_type = "PLAIN_AXES"
    ob.empty_display_size = 0.02
    ob.matrix_world = TRS(at, rot_deg)
    return ob


def parent(child, par):
    """Parent keeping the child's world transform."""
    C.sync()
    mw = child.matrix_world.copy()
    child.parent = par
    child.matrix_parent_inverse = par.matrix_world.inverted()
    child.matrix_basis = mw
    C.sync()
    return child
