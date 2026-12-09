"""Look pass 11: prepare the two third-party models the props use (geometry and texture work; the
dog's colour bake runs Cycles on the CPU, a few seconds, so take the GPU lock anyway):

    caffeinate -is lockf -k /tmp/room-gpu.lock /Applications/Blender.app/Contents/MacOS/Blender -b \
        --factory-startup -P room-src/tools/prep_look11.py -- [luca_dog] [tv_crt]

luca_dog  "sleeping dog" by hcwiley (Sketchfab 4b7fff53282542fbac14b5d0519a9253, CC BY 4.0), a
          photogrammetry scan of a curly-coated dog lying head-on-paws, read from the Objaverse
          mirror (.work/assets/sleeping_dog_hcwiley/model.glb, vertex colours, no UVs). The floor
          and paper scanned round it are cut away, the 250k-triangle scan is decimated, laid along
          +X and bent round a vertical axis into a curl that fits Luca's round bed, scaled to a toy
          poodle, Smart-UV unwrapped, and its scanned colour baked (high -> low, Cycles CPU) into a
          512 px base-colour map re-tinted to Luca's apricot-brown (the scan's own light and dark
          curls kept as the variation). Output .work/assets-prepped/luca_dog/luca_dog.glb + meta.json.
tv_crt    Poly Haven "Television_01" (Gabriel Radic, CC0): a wood-grain portable CRT with two
          dials. The brand marks (front plate, rear side plate, rear sticker) are painted out (no
          trademark), the texture shrunk to 1024 px (base colour only ships); front -Y, base centre
          at the origin, real size.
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

# Luca, apricot-brown (room-src/ref/luca): mid coat in sRGB, the scan's light/dark curls ride on it
DOG_COAT = (0.47, 0.285, 0.155)
DOG_LEN = 0.52          # nose to tail along the spine before the curl, metres (toy poodle, legs out)
DOG_BEND = 150.0        # degrees of curl round a vertical axis
DOG_TRIS = 4800
DOG_Z = 1.22         # height stretch after the curl
FLOOR_CUT = 0.012     # scan metres above the fitted floor


def _export(ob, out_id, extra=None, img_fmt="JPEG"):
    out = DST / out_id
    out.mkdir(parents=True, exist_ok=True)
    glb = out / f"{out_id}.glb"
    for s in bpy.context.selected_objects:
        s.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=str(glb), export_format="GLB", use_selection=True,
                              export_image_format=img_fmt, export_jpeg_quality=88, export_yup=True,
                              export_apply=False, export_cameras=False, export_lights=False)
    lo, hi = PN.bounds(ob)
    meta = dict(id=out_id, size=[round(v, 4) for v in (hi - lo)], tris=PN.tri_count(ob),
                glb_bytes=glb.stat().st_size, materials=[m.name for m in ob.data.materials])
    meta.update(extra or {})
    (out / "meta.json").write_text(json.dumps(meta, indent=1))
    log(out_id, meta)
    return meta


# --------------------------------------------------------------------------- the dog

def _components(bm):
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


def prep_dog():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src = ROOT / ".work" / "assets" / "sleeping_dog_hcwiley" / "model.glb"
    meshes = PN.import_meshes(src)
    hi_ob = PN.join(meshes, "dog_hi")
    me = hi_ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)
    bm.faces.ensure_lookup_table()
    # the scan's floor: a near-flat sheet at the bottom. Fit z = a x + b y + c to the lowest band
    zs = np.array([v.co.z for v in bm.verts])
    zf0 = np.percentile(zs, 2)
    low = [v.co for v in bm.verts if v.co.z < zf0 + 0.02]
    A = np.array([[p.x, p.y, 1.0] for p in low])
    coef, *_ = np.linalg.lstsq(A, np.array([p.z for p in low]), rcond=None)

    def h(p):                     # height over the fitted floor
        return p.z - (coef[0] * p.x + coef[1] * p.y + coef[2])

    # the floor sheet only: low AND facing up (paws, chin and tail lie on it within a centimetre)
    kill = [f for f in bm.faces if h(f.calc_center_median()) < FLOOR_CUT and f.normal.z > 0.75
            or h(f.calc_center_median()) < 0.003]
    log("dog: floor fit", [round(float(c), 4) for c in coef], "faces cut", len(kill), "of", len(bm.faces))
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()
    comps = sorted(_components(bm), key=len, reverse=True)
    keep = comps[0]
    log("dog: components", [len(c) for c in comps[:6]], "kept", len(keep))
    drop = [f for c in comps[1:] for f in c]
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(me)
    bm.free()
    me.update()
    # lay it on z = 0 (the fitted floor), spine along +X with the head at -X... measure first
    R = Matrix.Rotation(-math.atan2(coef[0], 1.0), 4, "Y") @ Matrix.Rotation(math.atan2(coef[1], 1.0), 4, "X")
    me.transform(R)
    # the scan lies along Y with the head toward -Y: turn it so the spine runs along X, head at +X
    me.transform(Matrix.Rotation(math.radians(90), 4, "Z"))
    lo, hi = PN.bounds(hi_ob)
    me.transform(Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
    k = DOG_LEN / (hi.x - lo.x)
    me.transform(Matrix.Scale(k, 4))
    me.update()
    # curl: bend round a vertical axis (SimpleDeform bends about Z along X)
    md = hi_ob.modifiers.new("bend", "SIMPLE_DEFORM")
    md.deform_method = "BEND"
    md.deform_axis = "Z"
    md.angle = math.radians(DOG_BEND)
    bpy.context.view_layer.objects.active = hi_ob
    for s in bpy.context.selected_objects:
        s.select_set(False)
    hi_ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=md.name)
    me.transform(Matrix.Diagonal((1.0, 1.0, DOG_Z, 1.0)))       # a toy poodle's fluff stands higher
    lo, hi = PN.bounds(hi_ob)
    me.transform(Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
    me.update()
    log("dog: high-res", PN.tri_count(hi_ob), "tris, size", [round(v, 3) for v in (hi - lo)])
    # low-res copy
    lo_ob = hi_ob.copy()
    lo_ob.data = hi_ob.data.copy()
    lo_ob.name = lo_ob.data.name = "luca_dog"
    bpy.context.scene.collection.objects.link(lo_ob)
    for a in list(lo_ob.data.color_attributes):
        lo_ob.data.color_attributes.remove(a)
    PN.decimate(lo_ob, DOG_TRIS)
    bm = bmesh.new()                       # decimation leaves crumbs: keep the big parts only
    bm.from_mesh(lo_ob.data)
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()
    crumbs = [f for c in _components(bm) if len(c) < 60 for f in c]
    bmesh.ops.delete(bm, geom=crumbs, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)     # the collapse left a few edges wound both ways
    bm.to_mesh(lo_ob.data)
    bm.free()
    log("dog: crumbs removed", len(crumbs))
    PN.smooth(lo_ob)
    for p in lo_ob.data.polygons:
        p.use_smooth = True
    while lo_ob.data.uv_layers:
        lo_ob.data.uv_layers.remove(lo_ob.data.uv_layers[0])
    lo_ob.data.uv_layers.new(name="UVMap")
    for s in bpy.context.selected_objects:
        s.select_set(False)
    lo_ob.select_set(True)
    bpy.context.view_layer.objects.active = lo_ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.006)
    bpy.ops.object.mode_set(mode="OBJECT")
    # colour bake: emission = the scan's vertex colour, high -> low
    px = 512
    img = bpy.data.images.new("luca_dog_coat", px, px, alpha=False)
    hm = bpy.data.materials.new("dog_hi_emit")
    hm.use_nodes = True
    nt = hm.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    va = nt.nodes.new("ShaderNodeVertexColor")
    cols = hi_ob.data.color_attributes
    va.layer_name = cols[0].name if len(cols) else ""
    nt.links.new(va.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    hi_ob.data.materials.clear()
    hi_ob.data.materials.append(hm)
    lm = bpy.data.materials.new("luca_dog")
    lm.use_nodes = True
    lnt = lm.node_tree
    bsdf = next(n for n in lnt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = lnt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    lo_ob.data.materials.clear()
    lo_ob.data.materials.append(lm)
    lnt.nodes.active = tex
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    sc.render.bake.use_selected_to_active = True
    sc.render.bake.cage_extrusion = 0.006
    sc.render.bake.max_ray_distance = 0.02
    sc.render.bake.margin = 6
    for s in bpy.context.selected_objects:
        s.select_set(False)
    hi_ob.select_set(True)
    lo_ob.select_set(True)
    bpy.context.view_layer.objects.active = lo_ob
    bpy.ops.object.bake(type="EMIT")
    a = PN.img_array(img)
    rgb = a[..., :3]
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    valid = lum > 0.002
    m = float(np.median(lum[valid])) if valid.any() else 0.5
    rel = np.clip(lum / max(m, 1e-4), 0.3, 1.3) ** 1.6
    coat = np.array(DOG_COAT, np.float32)                  # a byte image's pixels are in its own (sRGB) space
    dark = np.array((0.34, 0.17, 0.09), np.float32)        # the curls' shadowed roots, redder brown
    t = np.clip((1.0 - rel) * 1.4, 0, 1)[..., None]
    col = (coat * rel[..., None]) * (1 - t) + dark * rel[..., None] * t
    col[~valid] = coat
    a[..., :3] = np.clip(col, 0, 1)
    a[..., 3] = 1
    PN.set_img(img, a)
    img.pack()
    nt_links = lnt.links
    nt_links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    bpy.data.objects.remove(hi_ob)
    return _export(lo_ob, "luca_dog", dict(source="sketchfab 4b7fff53282542fbac14b5d0519a9253 (hcwiley, CC BY 4.0)",
                                            tex_px=px, bend_deg=DOG_BEND))


# --------------------------------------------------------------------------- the CRT

def prep_tv():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    meshes = PN.import_meshes(ROOT / ".work" / "assets" / "Television_01" / "Television_01_2k.gltf")
    ob = PN.join(meshes, "tv_crt")
    lo, hi = PN.bounds(ob)
    ob.data.transform(Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
    ob.data.update()
    lo, hi = PN.bounds(ob)
    # paint out the brand plate (upper right of the front, above the dials): the plate's own dark grey
    img = next((im for im in bpy.data.images if "diff" in im.name), None)
    for im in list(bpy.data.images):
        if im.size[0]:
            PN.shrink(im, 1024)
    if img is not None:
        _paint_out_logo(ob, img)
    # no vertex colours: the glTF importer multiplies base colour by COLOR_0, and the room import
    # drops colour attributes, which left the TV black-brown (look pass 11)
    for a in list(ob.data.color_attributes):
        ob.data.color_attributes.remove(a)
    ob.data.update()
    PN.smooth(ob)
    # the screen glass (measured by ray casts along +Y in this space, look pass 11): x -0.255..0.125,
    # z 0.115..0.405, bulging 2 cm forward of its rim to y -0.2153 at (-0.07, 0.26); props/tv.py
    # lays the live screen over it
    return _export(ob, "tv_crt", dict(tex_px=1024, source="polyhaven Television_01 (CC0)"))


# brand marks in Television_01_diff (fractions of the image, top-down x0, y0, x1, y1) and the fill:
# "median" = the patch's own median (a plate's ground under lighter lettering), "dark" = its 30th
# percentile (dark ground under light lettering)
LOGOS = [((380 / 1024, 709 / 1024, 476 / 1024, 730 / 1024), "median"),    # front plate above the dials
         ((513 / 1024, 757 / 1024, 535 / 1024, 846 / 1024), "dark"),      # rear side plate
         ((854 / 1024, 54 / 1024, 880 / 1024, 115 / 1024), "median")]     # the rear sticker's lettering


def _paint_out_logo(ob, img):
    a = PN.img_array(img)
    hpx, wpx = a.shape[:2]
    rng = np.random.default_rng(3)
    for (x0, y0, x1, y1), mode in LOGOS:
        c0, c1 = int(x0 * wpx), int(math.ceil(x1 * wpx))
        r0, r1 = int((1 - y1) * hpx), int(math.ceil((1 - y0) * hpx))      # pixel rows run bottom-up
        patch = a[r0:r1, c0:c1, :3]
        flat = patch.reshape(-1, 3)
        lum = flat @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        if mode == "dark":
            base = np.median(flat[lum <= np.percentile(lum, 30)], axis=0)
        else:
            base = np.median(flat[lum <= np.percentile(lum, 55)], axis=0)
        a[r0:r1, c0:c1, :3] = base * (1 + 0.025 * rng.standard_normal((r1 - r0, c1 - c0, 1)).astype(np.float32))
    PN.set_img(img, a)
    log("tv: brand marks painted out", len(LOGOS))


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if not args or "luca_dog" in args:
        prep_dog()
    if not args or "tv_crt" in args:
        prep_tv()


if __name__ == "__main__":
    main()
