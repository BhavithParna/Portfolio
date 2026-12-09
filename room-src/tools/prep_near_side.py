"""Prepare the Poly Haven (CC0) models that room-src/near_side.py places: geometry and texture work
only, CPU, no Cycles.

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        -P room-src/tools/prep_near_side.py -- [id ...]

Reads .work/assets/<id>/<id>_2k.gltf through Blender's glTF importer (nothing in those folders is
executed), and writes .work/assets-prepped/<id>/<id>.glb (+ meta.json: size, tris, bytes) with
  * all meshes joined into ONE object, bottom centre at the origin, front toward -Y (glTF import
    already faces Poly Haven models that way), real-world metres;
  * glass faces removed (light-mapped meshes cannot be transparent), decimated to a budget;
  * textures downscaled to 1024 px (512 for small items), base colour + normal + roughness kept,
    exported as JPEG q85;
  * per-asset tweaks: pillows and quilt desaturated, bed sheet aged with the cotton_jersey set,
    placeholder picture artwork replaced by generated prints, lamp shortened to a semi-flush globe.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / ".work" / "assets"
DST = ROOT / ".work" / "assets-prepped"

# id -> dict(out=output id, tex=px, tris={per-object-name-substring or "*": target tris})
JOBS = {
    "vintage_day_bed": dict(tex=1024, tris={"*": 2715}, mirror_x=True, squash_y=0.9),   # pillow end to -X (the head against the left wall)
    "throw_pillows_01": dict(tex=512, tris={"*": 1200}),
    "ClassicNightstand_01": dict(tex=1024, tris={"*": 2002}),
    "cardboard_box_01": dict(tex=1024, tris={"*": 2600}),
    "hanging_picture_frame_01": dict(tex=512, tris={"*": 700}, out="frame_a", art="a"),
    "hanging_picture_frame_01#b": dict(tex=512, tris={"*": 700}, out="frame_b", art="b", roll=90),
    "hanging_picture_frame_01#c": dict(tex=512, tris={"*": 700}, out="frame_c", art="c"),
    "modern_ceiling_lamp_01": dict(tex=512, tris={"*": 1700}),
    "gamepad": dict(tex=512, tris={"*": 2200}),
    "metal_toolbox": dict(tex=512, tris={"*": 3200}),
    "retro_multimeter": dict(tex=512, tris={"cables": 450, "*": 0.55}),
    # look pass 11: the side-wall shelf (a succulent, an old camcorder) and an ECG-strip print
    "potted_plant_04": dict(tex=512, tris={"*": 1700}),
    "vintage_video_camera": dict(tex=512, tris={"*": 1500}, plain_glass=True),
    "hanging_picture_frame_01#d": dict(tex=512, tris={"*": 700}, out="frame_d", art="d", roll=90),
}


def log(*a):
    print("PREP", *a, flush=True)


# --------------------------------------------------------------------------- geometry helpers

def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def import_meshes(gltf):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(gltf))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    meshes = []
    for o in new:
        if o.type == "MESH":
            mw = o.matrix_world.copy()
            o.parent = None
            o.data = o.data.copy()
            o.data.transform(mw)
            if mw.determinant() < 0:
                o.data.flip_normals()
            o.matrix_world = Matrix.Identity(4)
            meshes.append(o)
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    return meshes


def delete_material_faces(o, match):
    me = o.data
    idx = {i for i, m in enumerate(me.materials) if m and match in m.name}
    if not idx:
        return 0
    bm = bmesh.new()
    bm.from_mesh(me)
    kill = [f for f in bm.faces if f.material_index in idx]
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(me)
    bm.free()
    me.update()
    return len(kill)


def triangulate(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()


def decimate(o, target):
    """Planar dissolve, then collapse to about `target` triangles (target < 1 = ratio)."""
    triangulate(o)
    n0 = tri_count(o)
    want = int(n0 * target) if target < 1 else int(target)
    if want >= n0:
        return n0
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.5), verts=bm.verts, edges=bm.edges,
                             delimit={"UV", "MATERIAL"})
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    n1 = tri_count(o)
    if n1 > want:
        md = o.modifiers.new("dec", "DECIMATE")
        md.ratio = max(0.02, want / n1)
        bpy.context.view_layer.objects.active = o
        for s in bpy.context.selected_objects:
            s.select_set(False)
        o.select_set(True)
        bpy.ops.object.modifier_apply(modifier=md.name)
    return tri_count(o)


def join(objs, name):
    for s in bpy.context.selected_objects:
        s.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = name
    return ob


def bounds(o):
    vs = [v.co for v in o.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return lo, hi


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    for s in bpy.context.selected_objects:
        s.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    except Exception as e:      # noqa: BLE001
        log("smooth by angle failed", e)


# --------------------------------------------------------------------------- image helpers

def img_array(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def set_img(img, a):
    img.pixels.foreach_set(a.reshape(-1))
    img.update()


def shrink(img, px):
    if img.size[0] > px or img.size[1] > px:
        img.scale(px, px)


def hsv_adjust(rgb, sat=1.0, val=1.0, tint=(1, 1, 1)):
    g = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    out = g[..., None] + (rgb - g[..., None]) * sat
    return np.clip(out * val * np.array(tint, np.float32), 0, 1)


def noise(h, w, seed, octaves=5):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        n = 4 * 2 ** o
        base = rng.random((n + 1, n + 1)).astype(np.float32)
        ys = np.linspace(0, n, h, endpoint=False)
        xs = np.linspace(0, n, w, endpoint=False)
        y0, x0 = ys.astype(int), xs.astype(int)
        fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        a = base[y0][:, x0] * (1 - fx) + base[y0][:, x0 + 1] * fx
        b = base[y0 + 1][:, x0] * (1 - fx) + base[y0 + 1][:, x0 + 1] * fx
        out += (a * (1 - fy) + b * fy) * amp
        tot += amp
        amp *= 0.5
    return out / tot


def art_a(h, w):
    """Dusk landscape print: warm sky, a pale sun, three layers of dark hills."""
    y = np.linspace(0, 1, h)[:, None] * np.ones((1, w))
    x = np.linspace(0, 1, w)[None, :] * np.ones((h, 1))
    top, mid, low = np.array([0.20, 0.25, 0.36]), np.array([0.78, 0.50, 0.34]), np.array([0.90, 0.72, 0.52])
    t = np.clip(y / 0.7, 0, 1)[..., None]
    sky = np.where(t < 0.55, top + (mid - top) * (t / 0.55), mid + (low - mid) * ((t - 0.55) / 0.45))
    d = np.hypot((x - 0.62) * w / h, y - 0.55)[..., None]
    sky = sky + np.clip(1 - d / 0.14, 0, 1) ** 2 * np.array([0.12, 0.10, 0.06])
    img = sky
    for k, (base, col) in enumerate([(0.62, (0.42, 0.34, 0.33)), (0.72, (0.27, 0.24, 0.27)), (0.84, (0.14, 0.14, 0.17))]):
        n = noise(1, w, 11 + k, 4)[0]
        ridge = base + (n - 0.5) * 0.22 + 0.04 * np.sin(x[0] * (5 + 3 * k) + k)
        m = (y > ridge[None, :])[..., None]
        img = np.where(m, np.array(col) * (0.9 + 0.2 * noise(h, w, 30 + k, 3))[..., None], img)
    grain = (noise(h, w, 77, 3) - 0.5)[..., None] * 0.05
    return np.clip(img + grain, 0, 1)


def art_b(h, w):
    """Abstract print: nested arcs in ochre, rust and cream on a faded teal ground."""
    y = np.linspace(0, 1, h)[:, None] * np.ones((1, w))
    x = np.linspace(0, 1, w)[None, :] * np.ones((h, 1))
    ground = np.array([0.20, 0.34, 0.35])
    img = np.ones((h, w, 3)) * ground
    cols = [(0.86, 0.80, 0.66), (0.72, 0.44, 0.24), (0.80, 0.62, 0.30), (0.26, 0.20, 0.20)]
    cx, cy = 0.5 * w / h, 1.05
    r = np.hypot(x * w / h - cx, y - cy)
    for k in range(7):
        r0 = 0.12 + 0.11 * k
        m = ((r > r0) & (r < r0 + 0.075))[..., None]
        img = np.where(m, np.array(cols[k % 4]), img)
    sun = (np.hypot(x * w / h - 0.2 * w / h, y - 0.2) < 0.07)[..., None]
    img = np.where(sun, np.array((0.88, 0.80, 0.62)), img)
    grain = (noise(h, w, 91, 3) - 0.5)[..., None] * 0.07
    return np.clip(img * (0.95 + 0.1 * noise(h, w, 5, 3))[..., None] + grain, 0, 1)


def art_c(h, w):
    """Colour-field print: three faded blocks and a thin rule on warm paper."""
    img = np.ones((h, w, 3)) * np.array([0.80, 0.74, 0.63])
    y = np.arange(h)[:, None] / h
    blocks = [(0.12, 0.46, (0.55, 0.30, 0.22)), (0.50, 0.74, (0.30, 0.36, 0.33)), (0.78, 0.86, (0.84, 0.66, 0.34))]
    for a, b, col in blocks:
        m = ((y > a) & (y < b) & (np.arange(w)[None, :] > 0.12 * w) & (np.arange(w)[None, :] < 0.88 * w))[..., None]
        img = np.where(m, np.array(col), img)
    rule = ((y > 0.925) & (y < 0.935))[..., None] & (np.arange(w)[None, :, None] > 0.12 * w)
    img = np.where(rule, np.array((0.25, 0.22, 0.20)), img)
    grain = (noise(h, w, 3, 4) - 0.5)[..., None] * 0.10
    return np.clip(img * (0.93 + 0.14 * noise(h, w, 8, 3))[..., None] + grain, 0, 1)


def art_d(h, w):
    """Look pass 11: an ECG strip, framed: pink grid paper (1 mm and 5 mm lines), a black
    lead-II trace of a few calm beats and a typed caption line. frame_d hangs landscape (the
    frame is rolled a quarter turn), so the strip is drawn landscape and turned into the
    portrait texture rectangle."""
    return np.rot90(_ecg(w, h), ART_D_TURN)[:h, :w]


ART_D_TURN = 1


def _ecg(h, w):
    img = np.ones((h, w, 3)) * np.array([0.93, 0.86, 0.82])
    yy, xx = np.mgrid[0:h, 0:w]
    mm = w / 160.0                               # the strip is 160 mm wide on the print
    fine = ((xx % mm) < 0.9) | ((yy % mm) < 0.9)
    bold = ((xx % (5 * mm)) < 1.6) | ((yy % (5 * mm)) < 1.6)
    img = np.where(fine[..., None], np.array([0.90, 0.70, 0.68]), img)
    img = np.where(bold[..., None], np.array([0.84, 0.52, 0.50]), img)
    # PQRST, one beat every 0.8 s at 25 mm/s = 20 mm
    def beat(t):
        g = lambda c, s_, a: a * np.exp(-((t - c) / s_) ** 2)          # noqa: E731
        return g(0.16, 0.035, 0.12) - g(0.245, 0.010, 0.10) + g(0.27, 0.012, 1.0) - g(0.295, 0.012, 0.25) \
            + g(0.48, 0.06, 0.28)
    xs = np.arange(w)
    t = (xs / mm / 25.0) % 0.8
    base_y = 0.58 * h
    yv = base_y - beat(t) * 18 * mm
    trace = np.zeros((h, w), bool)
    for x in range(w - 1):
        y0, y1 = sorted((int(yv[x]), int(yv[x + 1])))
        trace[max(y0 - 1, 0):min(y1 + 2, h), x] = True
    img = np.where(trace[..., None], np.array([0.10, 0.09, 0.10]), img)
    cap = (yy > 0.86 * h) & (yy < 0.875 * h) & (xx > 0.06 * w) & (xx < 0.44 * w)
    img = np.where(cap[..., None], np.array([0.30, 0.26, 0.28]), img)
    grain = (noise(h, w, 17, 3) - 0.5)[..., None] * 0.02
    return np.clip(img + grain, 0, 1)


# --------------------------------------------------------------------------- per asset

def image_of(m, slot_hint):
    if m is None or m.node_tree is None:
        return None
    for n in m.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None and slot_hint in n.image.name:
            return n.image
    return None


def fix_frame(o, job):
    log("frame: glass faces removed", delete_material_faces(o, "glass"))
    # artwork UV rect (faces of the artwork material)
    me = o.data
    ai = next(i for i, m in enumerate(me.materials) if "artwork" in m.name)
    uvl = me.uv_layers.active.data
    us, vs = [], []
    for p in me.polygons:
        if p.material_index == ai:
            for li in p.loop_indices:
                us.append(uvl[li].uv.x); vs.append(uvl[li].uv.y)
    return dict(art_uv=(min(us), min(vs), max(us), max(vs)), art_mat=ai)


def paint_art(o, job, info):
    img = image_of(o.data.materials[info["art_mat"]], "diff")
    px = 512
    img.scale(px, px)
    u0, v0, u1, v1 = info["art_uv"]
    x0, x1, y0, y1 = int(u0 * px), int(u1 * px), int(v0 * px), int(v1 * px)   # v up = array row 0 is the bottom
    h, w = y1 - y0, x1 - x0
    # the sheet is mapped over the rectangle; a rolled frame needs the print turned the same way
    art = dict(a=art_a, b=art_b, c=art_c, d=art_d)[job["art"]](h, w)
    if job.get("roll"):
        art = np.rot90(art, 1)[:h, :w] if art.shape[0] == art.shape[1] else art
    a = img_array(img)
    a[...] = np.array([0.55, 0.55, 0.55, 1.0], np.float32)
    # art arrays are top-down; image rows are bottom-up
    a[y0:y1, x0:x1, :3] = np.flipud(art)[:h, :w]
    a[y0:y1, x0:x1, 3] = 1
    set_img(img, a)
    # normal and roughness of the artwork: flat and mid
    for hint, val in (("nor", (0.5, 0.5, 1.0, 1.0)), ("rough", (0.6, 0.6, 0.6, 1.0))):
        im = image_of(o.data.materials[info["art_mat"]], hint)
        if im is not None:
            im.scale(64, 64)
            arr = img_array(im)
            arr[...] = np.array(val, np.float32)
            set_img(im, arr)


def fix_lamp(o):
    log("lamp: bulb faces removed", delete_material_faces(o, "modern_ceiling_globe"))
    me = o.data
    # the opaque globe: a plain opal material in place of the glass
    for i, m in enumerate(me.materials):
        if "glass" in m.name:
            nm = bpy.data.materials.new("lamp_opal")
            nm.use_nodes = True
            p = next(n for n in nm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            p.inputs["Base Color"].default_value = (0.86, 0.82, 0.72, 1)
            p.inputs["Roughness"].default_value = 0.45
            me.materials[i] = nm
    # shorten the cable: z 0.68..1.10 -> 0.68..0.71 and lift what is above it
    z0, z1, newlen = 0.68, 1.10, 0.03
    k = newlen / (z1 - z0)
    for v in me.vertices:
        z = v.co.z
        if z > z1:
            v.co.z = z - (z1 - z0) + newlen
        elif z > z0:
            v.co.z = z0 + (z - z0) * k
    me.update()
    me.transform(Matrix.Scale(0.75, 4))      # a 32 cm globe


def age_bed(o, px):
    me = o.data
    img = image_of(me.materials[0], "diff")
    img.scale(px, px)
    a = img_array(img)
    rgb = a[..., :3]
    # whole texture a little duller; the loud quilt (bottom-left of the sheet) most of all
    rgb[...] = hsv_adjust(rgb, sat=0.82, val=0.94)
    qy0, qy1, qx0, qx1 = int(0.00 * px), int(0.40 * px), int(0.0 * px), int(0.21 * px)   # image bottom-left = quilt
    rgb[qy0:qy1, qx0:qx1] = hsv_adjust(rgb[qy0:qy1, qx0:qx1], sat=0.62, val=0.88, tint=(1.0, 0.97, 0.92))
    # the cream sheet island (x .21-.44, y .02-.46 from the bottom): cotton_jersey overlay + stains
    sx0, sx1, sy0, sy1 = int(0.205 * px), int(0.44 * px), int(0.02 * px), int(0.47 * px)
    jer = bpy.data.images.load(str(SRC / "cotton_jersey" / "cotton_jersey_diff_2k.jpg"), check_existing=False)
    jer.scale(256, 256)
    j = img_array(jer)[..., :3]
    jt = np.tile(j, (math.ceil(px / 256), math.ceil(px / 256), 1))[:px, :px]
    jl = jt.mean(axis=2, keepdims=True)
    jl = jl / max(jl.mean(), 1e-3)
    sheet = rgb[sy0:sy1, sx0:sx1]
    sheet = sheet * (0.55 + 0.45 * np.clip(jl[sy0:sy1, sx0:sx1], 0, 1.6))
    st = noise(sy1 - sy0, sx1 - sx0, 4, 4)
    stain = np.clip((st - 0.58) * 4.0, 0, 1)[..., None]
    sheet = sheet * (1 - 0.30 * stain) * np.array([1.0, 0.97, 0.90]) * 0.9
    rgb[sy0:sy1, sx0:sx1] = np.clip(sheet, 0, 1)
    a[..., :3] = rgb
    set_img(img, a)
    bpy.data.images.remove(jer)


def tame_pillows(o):
    img = image_of(o.data.materials[0], "diff")
    a = img_array(img)
    a[..., :3] = hsv_adjust(a[..., :3], sat=0.5, val=0.8, tint=(1.0, 0.96, 0.90))
    set_img(img, a)


def split_art(o, ai):
    """Move the artwork quad(s) (material index ai) into a new object so the decimation keeps them."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    art_faces = [f for f in bm.faces if f.material_index == ai]
    bm2 = bmesh.new()
    for name in bm.loops.layers.uv.keys():
        bm2.loops.layers.uv.new(name)
    vm = {}
    for f in art_faces:
        vs = []
        for v in f.verts:
            if v not in vm:
                vm[v] = bm2.verts.new(v.co)
            vs.append(vm[v])
        nf = bm2.faces.new(vs)
        nf.material_index = ai
        for l, nl in zip(f.loops, nf.loops):
            for name in bm.loops.layers.uv.keys():
                nl[bm2.loops.layers.uv[name]].uv = l[bm.loops.layers.uv[name]].uv
    bmesh.ops.delete(bm, geom=art_faces, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    me = bpy.data.meshes.new("art")
    bm2.to_mesh(me)
    bm2.free()
    for m in o.data.materials:
        me.materials.append(m)
    ao = bpy.data.objects.new("art", me)
    bpy.context.scene.collection.objects.link(ao)
    return ao


def prep(key, job):
    src_id = key.split("#")[0]
    out_id = job.get("out", src_id)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    meshes = import_meshes(SRC / src_id / f"{src_id}_2k.gltf")
    info = {}
    for o in meshes:
        if src_id == "hanging_picture_frame_01":
            info = fix_frame(o, job)
        if "glass" in "".join(m.name for m in o.data.materials) and src_id == "retro_multimeter":
            log("multimeter glass faces", delete_material_faces(o, "glass"))
    if src_id == "modern_ceiling_lamp_01":
        for o in meshes:
            fix_lamp(o)
    if job.get("plain_glass"):           # look pass 11: the lens as plain dark glass, no second image in the glb
        for o in meshes:
            for m in o.data.materials:
                if m and "glass" in m.name and m.node_tree:
                    for n in [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]:
                        m.node_tree.nodes.remove(n)
                    pb = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
                    if pb:
                        pb.inputs["Base Color"].default_value = (0.02, 0.022, 0.025, 1.0)
    # decimate each object in proportion
    tris = job["tris"]
    star = tris.get("*", 1.0)
    total0 = sum(tri_count(o) for o in meshes)
    extra = []
    for o in list(meshes):
        tgt = next((v for k, v in tris.items() if k != "*" and k in o.name), None)
        if tgt is None:
            tgt = star if star < 1 else max(8, int(star * tri_count(o) / total0))
        if src_id == "hanging_picture_frame_01":
            extra.append(split_art(o, info["art_mat"]))
        decimate(o, tgt)
    meshes += extra
    ob = join(meshes, out_id)
    if job.get("mirror_x"):
        ob.data.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
        ob.data.flip_normals()
    if job.get("squash_y"):       # a slightly slimmer day bed keeps its front rail out of the home frame
        ob.data.transform(Matrix.Diagonal((1.0, job["squash_y"], 1.0, 1.0)))
    # frame_b is hung landscape: roll the mesh a quarter turn about Y (front stays toward -Y)
    if job.get("roll"):
        ob.data.transform(Matrix.Rotation(math.radians(job["roll"]), 4, "Y"))
    lo, hi = bounds(ob)
    ob.data.transform(Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
    ob.data.update()
    smooth(ob)
    # textures
    for im in list(bpy.data.images):
        if im.users and im.size[0]:
            shrink(im, job["tex"])
    if src_id == "hanging_picture_frame_01":
        paint_art(ob, job, info)
    if src_id == "vintage_day_bed":
        age_bed(ob, job["tex"])
    if src_id == "throw_pillows_01":
        tame_pillows(ob)
    # export
    out = DST / out_id
    out.mkdir(parents=True, exist_ok=True)
    glb = out / f"{out_id}.glb"
    for s in bpy.context.selected_objects:
        s.select_set(False)
    ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(glb), export_format="GLB", use_selection=True,
                              export_image_format="JPEG", export_jpeg_quality=85, export_yup=True,
                              export_apply=False, export_cameras=False, export_lights=False)
    lo, hi = bounds(ob)
    meta = dict(id=out_id, size=[round(v, 4) for v in (hi - lo)], tris=tri_count(ob), glb_bytes=glb.stat().st_size,
                materials=[m.name for m in ob.data.materials], tex_px=job["tex"])
    (out / "meta.json").write_text(json.dumps(meta, indent=1))
    log(out_id, meta)


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    for key, job in JOBS.items():
        if args and key not in args and job.get("out", key) not in args:
            continue
        prep(key, job)


if __name__ == "__main__":
    main()
