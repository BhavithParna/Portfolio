"""Look pass 12: Luca, round 2. Cut a sleeping dog out of a photogrammetry scan of a dog in its bed,
lay him on z = 0, decimate, bake the scan's own texture onto the low mesh and re-tint it apricot:

    caffeinate -is lockf -k /tmp/room-gpu.lock /Applications/Blender.app/Contents/MacOS/Blender -b \
        --factory-startup -P room-src/tools/prep_look12.py -- <candidate> [--debug] [--as luca_dog]

The scans (Sketchfab, CC BY 4.0, read from the Objaverse mirror into .work/assets/dogcand/<uid>/)
come with the bedding they were scanned on. The dog is told from the bedding by colour (the coat
is saturated tan, the bedding grey and white), the mask smoothed over the mesh so the nose and
eyes stay in, the largest piece kept. "Up" is the normal of a plane fitted to the bedding round
him. Output .work/assets-prepped/<out>/<out>.glb (+ meta.json), default out = luca_dog_<candidate>.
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

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prep_near_side as PN  # noqa: E402

ROOT = PN.ROOT
DST = PN.DST
log = PN.log

CANDS = {
    # "Rocco Sleeping" by jtressle: a curly doodle curled up, head on his paws, in a grey bed
    "rocco": dict(uid="aa1b62997735447099132d491ea90aeb", who="jtressle", name="Rocco Sleeping",
                  sat=0.08, length=0.44, up=(-0.022, -0.288, 0.957),
                  # his outline seen from above (up-aligned scan units), traced on a top-view raster
                  # (700 px over the scan: x = -4.2534 + px / 64.06, y = 0.4926 - py / 64.06)
                  poly_px=[(100, 260), (150, 205), (250, 183), (350, 178), (450, 188), (545, 198),
                           (600, 220), (645, 255), (668, 320), (660, 375), (625, 398), (560, 400),
                           (505, 405), (490, 445), (430, 470), (425, 500), (340, 505), (300, 485),
                           (250, 455), (200, 445), (150, 430), (110, 400), (95, 330)],
                  grid=(-4.2534, 0.4926, 64.06), head_px=(630, 330), zs=1.3),
    # "Rocco resting" by jtressle: the same dog, lying with his chin on a blanket
    "rocco2": dict(uid="594408945af84e2b971c134bc09d85fb", who="jtressle", name="Rocco resting",
                   sat=0.14, length=0.44),
}

COAT = np.array((0.50, 0.30, 0.165), np.float32)     # Luca's apricot-brown, mid curl (sRGB)
LIGHT = np.array((0.70, 0.47, 0.28), np.float32)     # sun-bleached tips
DARK = np.array((0.30, 0.15, 0.08), np.float32)      # the curls' shadowed roots, redder
NOSE = np.array((0.10, 0.065, 0.05), np.float32)
TRIS = 5200
PX = 512


def face_colours(me):
    nl = len(me.loops)
    uv = np.zeros(nl * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    n = len(me.polygons)
    ls = np.zeros(n, np.int64)
    lt = np.zeros(n, np.int64)
    mi = np.zeros(n, np.int64)
    me.polygons.foreach_get("loop_start", ls)
    me.polygons.foreach_get("loop_total", lt)
    me.polygons.foreach_get("material_index", mi)
    cu = np.add.reduceat(uv, ls) / lt[:, None]
    col = np.zeros((n, 3), np.float32)
    for i, m in enumerate(me.materials):
        im = next((nd.image for nd in m.node_tree.nodes if nd.type == "TEX_IMAGE"), None) if m else None
        if im is None:
            continue
        a = PN.img_array(im)
        h, w = a.shape[:2]
        s = mi == i
        x = np.clip((cu[s, 0] % 1) * w, 0, w - 1).astype(int)
        y = np.clip((cu[s, 1] % 1) * h, 0, h - 1).astype(int)
        col[s] = a[y, x, :3]
    return col


def smooth_mask(me, m, iters):
    """Majority smoothing over the surface: face -> vertex mean -> face mean."""
    n = len(me.polygons)
    nv = len(me.vertices)
    lt = np.zeros(n, np.int64)
    me.polygons.foreach_get("loop_total", lt)
    lv = np.zeros(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", lv)
    fidx = np.repeat(np.arange(n), lt)
    cnt = np.bincount(lv, minlength=nv).astype(np.float32)
    v = m.astype(np.float32)
    for _ in range(iters):
        vs = np.bincount(lv, weights=v[fidx], minlength=nv) / np.maximum(cnt, 1)
        v = np.bincount(fidx, weights=vs[lv], minlength=n) / lt
    return v > 0.5


def _in_poly(x, y, poly):
    inside = np.zeros(len(x), bool)
    n = len(poly)
    for i in range(n):
        (xa, ya), (xb, yb) = poly[i], poly[(i + 1) % n]
        c = ((ya > y) != (yb > y)) & (x < (xb - xa) * (y - ya) / (yb - ya + 1e-12) + xa)
        inside ^= c
    return inside


def components(bm):
    seen, comps = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, comp = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        comps.append(comp)
    return comps


def keep_faces(ob, keep):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep[f.index]], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def largest(ob, min_faces=None):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()
    comps = sorted(components(bm), key=len, reverse=True)
    if min_faces is None:
        drop = [f for c in comps[1:] for f in c]
    else:
        drop = [f for c in comps if len(c) < min_faces for f in c]
    log("components", [len(c) for c in comps[:6]], "dropped faces", len(drop))
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def verts(ob):
    a = np.zeros(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def debug_render(ob, out, mask=None):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "TEXTURE" if mask is None else "MATERIAL"
    sc.render.resolution_x = sc.render.resolution_y = 600
    if mask is not None:
        me = ob.data
        a = bpy.data.materials.new("dbg_dog")
        a.diffuse_color = (0.9, 0.3, 0.1, 1)
        b = bpy.data.materials.new("dbg_bed")
        b.diffuse_color = (0.3, 0.4, 0.9, 1)
        k = len(me.materials)
        me.materials.append(a)
        me.materials.append(b)
        me.polygons.foreach_set("material_index", np.where(mask, k, k + 1).astype(np.int32))
    v = verts(ob)
    lo, hi = Vector(v.min(0).tolist()), Vector(v.max(0).tolist())
    c, r = (lo + hi) / 2, max(hi - lo)
    for nm, d in (("a", (0, 0, 1)), ("b", (0, -1, 0.5)), ("c", (1, 0.2, 0.5)), ("d", (-0.7, 0.7, 0.5))):
        cam = bpy.data.cameras.new(nm)
        cam.type = "ORTHO"
        cam.ortho_scale = r * 1.15
        co = bpy.data.objects.new(nm, cam)
        sc.collection.objects.link(co)
        co.location = c + Vector(d).normalized() * r * 3
        co.rotation_euler = (c - co.location).to_track_quat("-Z", "Y").to_euler()
        sc.camera = co
        sc.render.filepath = f"{out}_{nm}.png"
        bpy.ops.render.render(write_still=True)


def emit_materials(me):
    """Every material -> emission of its own base-colour map (the scans' materials may be unlit)."""
    for m in me.materials:
        if not m:
            continue
        nt = m.node_tree
        im = next((nd.image for nd in nt.nodes if nd.type == "TEX_IMAGE"), None)
        for nd in list(nt.nodes):
            nt.nodes.remove(nd)
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        em = nt.nodes.new("ShaderNodeEmission")
        tx = nt.nodes.new("ShaderNodeTexImage")
        tx.image = im
        nt.links.new(tx.outputs["Color"], em.inputs["Color"])
        nt.links.new(em.outputs[0], out.inputs["Surface"])


def retint(a, px):
    rgb = a[..., :3]
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    valid = a[..., 3] > 0.5
    m = float(np.median(lum[valid])) if valid.any() else 0.5
    rel = lum / max(m, 1e-4)
    # the scan's own curls (light tips, dark roots) carry over as a ramp dark -> coat -> light
    t_lo = np.clip((rel - 0.35) / 0.65, 0, 1)[..., None]
    t_hi = np.clip((rel - 1.0) / 0.55, 0, 1)[..., None]
    col = DARK * (1 - t_lo) + COAT * t_lo
    col = col * (1 - t_hi) + LIGHT * t_hi
    # nose, eye slits and lip line: genuinely dark in the scan -> near-black brown
    t_n = np.clip((0.30 - rel) / 0.14, 0, 1)[..., None] * 0.85
    col = col * (1 - t_n) + NOSE * t_n
    # a fine curl grain on top (small blobs), so flat-lit parts of the coat are not one tan
    g = PN.noise(px, px, 31, 6)
    g = (g - g.mean()) / (g.std() + 1e-6)
    col = col * (1.0 + 0.04 * np.clip(g, -2.5, 2.5))[..., None] * (1 - t_n) + col * t_n
    col[~valid] = COAT
    out = a.copy()
    out[..., :3] = np.clip(col, 0, 1)
    out[..., 3] = 1
    return out


def prep(key, debug=False, out_id=None):
    cd = CANDS[key]
    out_id = out_id or f"luca_dog_{key}"
    dbg = ROOT / ".work" / "look12" / "dbg"
    dbg.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src = ROOT / ".work" / "assets" / "dogcand" / cd["uid"] / "model.glb"
    hi_ob = PN.join(PN.import_meshes(src), "dog_hi")
    me = hi_ob.data
    col = face_colours(me)
    mx, mn = col.max(1), col.min(1)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    m0 = (sat > cd["sat"]) & (mx > 0.12)
    n = len(me.polygons)
    ctr = np.zeros(n * 3, np.float32)
    me.polygons.foreach_get("center", ctr)
    ctr = ctr.reshape(-1, 3)
    if "up" in cd:
        up = np.array(cd["up"], np.float64)
        up /= np.linalg.norm(up)
    else:                                  # plane through the bedding round the dog
        mk = smooth_mask(me, m0, 6)
        dc = ctr[mk].mean(0)
        dr = np.percentile(np.linalg.norm(ctr[mk] - dc, axis=1), 90)
        near = (~mk) & (np.linalg.norm(ctr - dc, axis=1) < dr * 1.6)
        bp = ctr[near]
        bc = bp.mean(0)
        _, _, vt = np.linalg.svd(bp - bc, full_matrices=False)
        up = vt[2] if np.dot(dc - bc, vt[2]) > 0 else -vt[2]
    R = np.array(Vector(up.tolist()).to_track_quat("Z", "Y").to_matrix().inverted())
    if "poly_px" in cd:
        x0, y1, k = cd["grid"]
        poly = np.array([(x0 + px / k, y1 - py / k) for px, py in cd["poly_px"]])
        q = ctr @ R.T
        inside = _in_poly(q[:, 0], q[:, 1], poly)
        # inside the outline: drop only clear bedding (grey, unsaturated), smoothed so curls stay
        bed = smooth_mask(me, ~m0, 8) & smooth_mask(me, sat < cd["sat"] * 0.6, 4)
        mask = smooth_mask(me, inside & ~bed, 3) & inside
    else:
        mask = smooth_mask(me, m0, 6)
    log(key, "faces", n, "raw dog", int(m0.sum()), "mask", int(mask.sum()), "up", np.round(up, 3))
    if debug:
        debug_render(hi_ob, str(dbg / f"{key}_mask"), mask)
    keep_faces(hi_ob, mask)
    bm = bmesh.new()                          # the scan comes in pieces: weld before counting parts
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.004)
    bm.to_mesh(me)
    bm.free()
    largest(hi_ob, min_faces=400)
    # orient: up -> +Z, the long horizontal axis -> X
    me.transform(Matrix(R.tolist()).to_4x4())
    v = verts(hi_ob)
    xy = v[:, :2] - v[:, :2].mean(0)
    _, _, vt = np.linalg.svd(xy, full_matrices=False)
    ang = math.atan2(vt[0][1], vt[0][0])
    if "head_px" in cd:                    # head toward +X
        x0, y1, kk = cd["grid"]
        hx, hy = x0 + cd["head_px"][0] / kk, y1 - cd["head_px"][1] / kk
        cx, cy = v[:, 0].mean(), v[:, 1].mean()
        if math.cos(ang) * (hx - cx) + math.sin(ang) * (hy - cy) < 0:
            ang += math.pi
    me.transform(Matrix.Rotation(-ang, 4, "Z"))
    v = verts(hi_ob)
    lo, hi = v.min(0), v.max(0)
    k = cd["length"] / (hi[0] - lo[0])
    me.transform(Matrix.Diagonal((1.0, 1.0, cd.get("zs", 1.0), 1.0))
                 @ Matrix.Scale(k, 4) @ Matrix.Translation(Vector((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))))
    me.update()
    # the cut runs along the bedding: its bottom centimetre is ragged flaps of scan. Trim it (he
    # sinks into the cushion by about that much), keep the big piece, set him back on z = 0
    fc = np.zeros(len(me.polygons) * 3, np.float32)
    me.polygons.foreach_get("center", fc)
    keep_faces(hi_ob, fc.reshape(-1, 3)[:, 2] > cd.get("trim", 0.012))
    largest(hi_ob, min_faces=400)
    v = verts(hi_ob)
    me.transform(Matrix.Translation(Vector((0, 0, -v[:, 2].min()))))
    me.update()
    v = verts(hi_ob)
    log(key, "high", PN.tri_count(hi_ob), "tris, size", (v.max(0) - v.min(0)).round(3))
    # low copy
    lo_ob = hi_ob.copy()
    lo_ob.data = hi_ob.data.copy()
    lo_ob.name = lo_ob.data.name = "luca_dog"
    bpy.context.scene.collection.objects.link(lo_ob)
    for a in list(lo_ob.data.color_attributes):
        lo_ob.data.color_attributes.remove(a)
    bm = bmesh.new()
    bm.from_mesh(lo_ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0006)
    bm.to_mesh(lo_ob.data)
    bm.free()
    lo_ob.data.materials.clear()
    PN.decimate(lo_ob, TRIS)
    largest(lo_ob, min_faces=60)
    bm = bmesh.new()
    bm.from_mesh(lo_ob.data)
    # close the small gaps the cut left (between a leg and the chest, round the paws); the open
    # underside is one long loop and stays open, it lies on the cushion
    bmesh.ops.holes_fill(bm, edges=bm.edges, sides=48)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(lo_ob.data)
    bm.free()
    for p in lo_ob.data.polygons:
        p.use_smooth = True
    while lo_ob.data.uv_layers:
        lo_ob.data.uv_layers.remove(lo_ob.data.uv_layers[0])
    lo_ob.data.uv_layers.new(name="UVMap")
    # a lying dog is near enough a height field: one top-down projection gives a single island
    # (the scan's curls run on across it, no seams; the flanks stretch a little)
    lv = verts(lo_ob)
    lo2, hi2 = lv[:, :2].min(0), lv[:, :2].max(0)
    li = np.zeros(len(lo_ob.data.loops), np.int64)
    lo_ob.data.loops.foreach_get("vertex_index", li)
    uv = (lv[li, :2] - lo2) / (hi2 - lo2)
    uv = 0.01 + 0.98 * uv
    lo_ob.data.uv_layers[0].data.foreach_set("uv", uv.astype(np.float32).reshape(-1))
    emit_materials(hi_ob.data)
    img = bpy.data.images.new("luca_dog_coat", PX, PX, alpha=True)
    lm = bpy.data.materials.new("luca_dog")
    lm.use_nodes = True
    lnt = lm.node_tree
    bsdf = next(nd for nd in lnt.nodes if nd.type == "BSDF_PRINCIPLED")
    tex = lnt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    lo_ob.data.materials.append(lm)
    lnt.nodes.active = tex
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    sc.render.bake.use_selected_to_active = True
    sc.render.bake.cage_extrusion = 0.006
    sc.render.bake.max_ray_distance = 0.02
    sc.render.bake.margin = 0
    for s in bpy.context.selected_objects:
        s.select_set(False)
    hi_ob.select_set(True)
    lo_ob.select_set(True)
    bpy.context.view_layer.objects.active = lo_ob
    a0 = np.zeros((PX, PX, 4), np.float32)
    PN.set_img(img, a0)
    bpy.ops.object.bake(type="EMIT")
    a = PN.img_array(img)
    a[..., 3] = (a[..., :3].max(-1) > 0.002).astype(np.float32)
    a = retint(a, PX)
    # bleed the islands' colour outwards a few pixels (no margin from the bake: alpha told us where)
    PN.set_img(img, a)
    img.alpha_mode = "NONE"
    img.pack()
    lnt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.88
    bpy.data.objects.remove(hi_ob)
    if debug:
        debug_render(lo_ob, str(dbg / f"{key}_low"))
    return _export(lo_ob, out_id, dict(source=f"sketchfab {cd['uid']} ({cd['who']}, CC BY 4.0), '{cd['name']}'",
                                       tex_px=PX))


def _export(ob, out_id, extra):
    out = DST / out_id
    out.mkdir(parents=True, exist_ok=True)
    glb = out / f"{out_id}.glb"
    for s in bpy.context.selected_objects:
        s.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=str(glb), export_format="GLB", use_selection=True,
                              export_image_format="JPEG", export_jpeg_quality=88, export_yup=True,
                              export_apply=False, export_cameras=False, export_lights=False)
    lo, hi = PN.bounds(ob)
    meta = dict(id=out_id, size=[round(v, 4) for v in (hi - lo)], tris=PN.tri_count(ob),
                glb_bytes=glb.stat().st_size)
    meta.update(extra)
    (out / "meta.json").write_text(json.dumps(meta, indent=1))
    log(out_id, meta)
    return meta


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    dbg_on = "--debug" in args
    as_id = args[args.index("--as") + 1] if "--as" in args else None
    for k in [a for a in args if a in CANDS]:
        prep(k, dbg_on, as_id)
