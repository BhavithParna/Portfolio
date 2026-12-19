"""Yearning skin: the added objects, built from the room's own geometry (no third-party models).

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        -P room-src/skins/yearning/build_objects.py -- [--only mug2,cardigan,blanket]

Opens .work/build/room.blend READ-ONLY (never saved) and writes one glb per object to
.work/skins/yr/models/<name>.glb plus .work/skins/yr/models/<name>.json with the `--at` to pass to
room-src/skin_object.py (the object's base centre in room coordinates), so the baked object lands
exactly where it was built:

* mug2      the desk mug's own mesh, in plain bone glaze, coffee in it, no steam; set down beside
            the first mug at the edge of the lamp pool, handle turned away.
* cardigan  a shell around the jacket on the chair (the jacket's surface pushed 2.5 mm out to both
            sides, so it covers it from every angle): a grey-oatmeal rib knit.
* blanket   a shell around the blanket on Luca's bed: oatmeal chunky knit, the red stripes gone
            but for one thin sky-blue stripe (the skin's one accent).

Then bake each one into the room (`at` from <name>.json; take the skins bake lock first):

    lockf -k /tmp/room-gpu.lock "$ROOM_BLENDER" -b --factory-startup -P room-src/skin_object.py -- \\
        --skin yearning --name mug2 --glb .work/skins/yr/models/mug2.glb --at <at> --size 256 --samples 256
    (cardigan, blanket: --size 512 --samples 256), then copy public/room/skins/yearning/<name>/ to
    site/public/room/skins/yearning/<name>/ (.work/skins/yr/bake.sh does all of it).

Knit textures are procedural shader patterns baked (Cycles, diffuse colour only) into a base-colour
map on a fresh UV unwrap, because a skin object carries one base-colour texture and its light map.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / ".work" / "skins" / "yr" / "models"


def args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = None
    if "--only" in a:
        only = set(a[a.index("--only") + 1].split(","))
    return only


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def components(bm, faces):
    """Face islands (edge-connected) among `faces`."""
    pool = set(faces)
    out = []
    while pool:
        f = pool.pop()
        comp, stack = [f], [f]
        while stack:
            g = stack.pop()
            for e in g.edges:
                for h in e.link_faces:
                    if h in pool:
                        pool.discard(h)
                        comp.append(h)
                        stack.append(h)
        out.append(comp)
    return out


def loop_color(bm, f):
    lay = bm.loops.layers.float_color.get("Col") or bm.loops.layers.color.get("Col")
    if lay is None:
        return (0.5, 0.5, 0.5)
    cs = [l[lay] for l in f.loops]
    return tuple(sum(c[k] for c in cs) / len(cs) for k in range(3))


def extract(src_name, keep, name):
    """A new object (world space, no modifiers) with the faces of `src_name` that keep(bm, face) accepts."""
    src = bpy.data.objects[src_name]
    bm = bmesh.new()
    bm.from_mesh(src.data)
    bm.transform(src.matrix_world)
    bm.faces.ensure_lookup_table()
    kill = [f for f in bm.faces if not keep(bm, f)]
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def shell(ob, thickness):
    """Solidify both ways around the surface and apply it: a closed skin over the original."""
    m = ob.modifiers.new("solid", "SOLIDIFY")
    m.thickness = thickness
    m.offset = 0.0
    m.use_even_offset = True
    m.use_quality_normals = True
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.scene.objects:
        o.select_set(o is ob)
    bpy.ops.object.modifier_apply(modifier="solid")


def strip_uvs(me):
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])


def plain(name, hexcol, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = srgb(hexcol)
    p.inputs["Roughness"].default_value = rough
    return m


def knit_bake_material(name, base_hex, stripe_hex=None, rib=0.006, row=0.005, fuzz=0.12):
    """Procedural wool knit (object space, metres): ribs, rows of stitches, fibre noise; an optional
    stripe from the vertex attribute 'stripe'. Used only to bake the base-colour map."""
    m = bpy.data.materials.new(name + "_bake")
    m.use_nodes = True
    nt = m.node_tree
    N, L = nt.nodes, nt.links
    p = N["Principled BSDF"]
    tc = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ")
    L.new(tc.outputs["Object"], sep.inputs[0])

    def wave(coord_socket, scale_m, distortion):
        w = N.new("ShaderNodeTexWave")
        w.wave_type = "BANDS"
        w.bands_direction = "X"
        w.wave_profile = "SIN"
        w.inputs["Scale"].default_value = 1.0 / scale_m
        w.inputs["Distortion"].default_value = distortion
        w.inputs["Detail"].default_value = 1.0
        cmb = N.new("ShaderNodeCombineXYZ")
        L.new(coord_socket, cmb.inputs[0])
        L.new(w.inputs["Vector"], cmb.outputs[0]) if False else None
        L.new(cmb.outputs[0], w.inputs["Vector"])
        return w

    # ribs run vertically (bands across x and y), rows of stitches stack up z; both a little wavy
    xy = N.new("ShaderNodeMath")
    xy.operation = "ADD"
    L.new(sep.outputs["X"], xy.inputs[0])
    L.new(sep.outputs["Y"], xy.inputs[1])
    ribs = wave(xy.outputs[0], rib * 6.283, 2.0)
    rows = wave(sep.outputs["Z"], row * 6.283, 1.5)
    fz = N.new("ShaderNodeTexNoise")
    fz.inputs["Scale"].default_value = 900.0
    fz.inputs["Detail"].default_value = 4.0
    L.new(tc.outputs["Object"], fz.inputs["Vector"])
    # stitch = ribs * (0.75 + 0.25 rows): bright crowns of each V, dark grooves
    mr = N.new("ShaderNodeMath")
    mr.operation = "MULTIPLY_ADD"
    mr.inputs[1].default_value = 0.3
    mr.inputs[2].default_value = 0.7
    L.new(rows.outputs["Fac"], mr.inputs[0])
    st = N.new("ShaderNodeMath")
    st.operation = "MULTIPLY"
    L.new(ribs.outputs["Fac"], st.inputs[0])
    L.new(mr.outputs[0], st.inputs[1])
    # brightness factor 1 - 0.22 .. 1 + 0.06, plus fuzz
    k = N.new("ShaderNodeMapRange")
    k.inputs["To Min"].default_value = 0.78
    k.inputs["To Max"].default_value = 1.06
    L.new(st.outputs[0], k.inputs["Value"])
    fk = N.new("ShaderNodeMapRange")
    fk.inputs["To Min"].default_value = 1.0 - fuzz
    fk.inputs["To Max"].default_value = 1.0 + fuzz * 0.5
    L.new(fz.outputs["Fac"], fk.inputs["Value"])
    kk = N.new("ShaderNodeMath")
    kk.operation = "MULTIPLY"
    L.new(k.outputs["Result"], kk.inputs[0])
    L.new(fk.outputs["Result"], kk.inputs[1])
    base = N.new("ShaderNodeRGB")
    base.outputs[0].default_value = srgb(base_hex)
    col = base.outputs[0]
    if stripe_hex:
        at = N.new("ShaderNodeAttribute")
        at.attribute_name = "stripe"
        sc = N.new("ShaderNodeRGB")
        sc.outputs[0].default_value = srgb(stripe_hex)
        mix = N.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        L.new(at.outputs["Fac"], mix.inputs["Factor"])
        L.new(base.outputs[0], mix.inputs["A"])
        L.new(sc.outputs[0], mix.inputs["B"])
        col = mix.outputs["Result"]
    mul = N.new("ShaderNodeVectorMath")
    mul.operation = "SCALE"
    L.new(col, mul.inputs[0])
    L.new(kk.outputs[0], mul.inputs["Scale"])
    L.new(mul.outputs[0], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = 0.95
    return m


def bake_base_color(ob, bake_mat, name, size):
    """Smart-UV the object, bake the material's diffuse colour into an image, and return a plain
    material that shows that image (what the glb carries)."""
    me = ob.data
    strip_uvs(me)
    me.uv_layers.new(name="uv0")
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.scene.objects:
        o.select_set(o is ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")
    me.materials.clear()
    me.materials.append(bake_mat)
    img = bpy.data.images.new(name + "_col", size, size, alpha=False)
    img.colorspace_settings.name = "sRGB"
    node = bake_mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = img
    bake_mat.node_tree.nodes.active = node
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 4
    sc.render.bake.use_pass_direct = False
    sc.render.bake.use_pass_indirect = False
    sc.render.bake.use_pass_color = True
    sc.render.bake.margin = 8
    bpy.ops.object.bake(type="DIFFUSE")
    path = OUT / f"{name}_col.png"
    img.filepath_raw = str(path)
    img.file_format = "PNG"
    img.save()
    # the shipped material: the baked map as base colour, nothing else
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(str(path))
    nt.links.new(t.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = 0.95
    me.materials.clear()
    me.materials.append(m)
    return m


def export(objs, name):
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    bpy.context.view_layer.objects.active = objs[0]
    vs = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    at = [(lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z]
    path = OUT / f"{name}.glb"
    bpy.ops.export_scene.gltf(filepath=str(path), use_selection=True, export_format="GLB", export_apply=True,
                              export_attributes=False, export_vertex_color="NONE")
    (OUT / f"{name}.json").write_text(json.dumps({"at": at, "lo": list(lo), "hi": list(hi)}, indent=1))
    print(f"YR wrote {path} at {at}")


def build_mug2():
    # the mug's own islands: glaze body + handle, and the coffee
    def keep(bm, f):
        return True
    ob = extract("mug", keep, "yr_mug2")
    me = ob.data
    glaze = plain("yr_mug2_glaze", "#C8C2B5", 0.25)
    coffee = plain("yr_mug2_coffee", "#1A0F0A", 0.15)
    me.materials.clear()
    me.materials.append(glaze)
    me.materials.append(coffee)
    bm = bmesh.new()
    bm.from_mesh(me)
    for f in bm.faces:
        c = loop_color(bm, f)
        f.material_index = 1 if max(c) < 0.1 else 0
    bm.to_mesh(me)
    bm.free()
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    strip_uvs(me)
    # move: from the first mug's centre to beside it, handle turned toward the window
    c0 = Vector((0.785, 0.5, 0.0))
    c1 = Vector((0.6, 0.815, 0.0))
    R = Matrix.Translation(c1) @ Matrix.Rotation(math.radians(-115), 4, "Z") @ Matrix.Translation(-c0)
    me.transform(R)
    me.update()
    export([ob], "mug2")


def build_cardigan():
    ob = extract("chair_hoodie", lambda bm, f: True, "yr_cardigan")
    for a in list(ob.data.color_attributes):
        ob.data.color_attributes.remove(a)
    shell(ob, 0.005)
    bake_base_color(ob, knit_bake_material("yr_cardigan", "#8E8A82", rib=0.0045, row=0.004, fuzz=0.1), "cardigan", 1024)
    export([ob], "cardigan")


def build_blanket():
    """luca_bed's blanket island (the largest pale fabric island over the bed's back rim)."""
    src = bpy.data.objects["luca_bed"]
    bm = bmesh.new()
    bm.from_mesh(src.data)
    bm.transform(src.matrix_world)
    mats = src.data.materials
    fabric = [f for f in bm.faces if mats[f.material_index].name == "pt_fabric"]
    comps = components(bm, fabric)

    def avg(comp):
        cs = [loop_color(bm, f) for f in comp]
        return [sum(c[k] for c in cs) / len(cs) for k in range(3)]
    blanket = max(comps, key=lambda c: avg(c)[0] + (len(c) > 500) * 1.0)
    print("YR blanket faces", len(blanket), "avg", avg(blanket))
    # red stripes: red faces, grouped; keep the longest one as the single blue stripe
    red = [f for f in blanket if (lambda c: c[0] > 0.08 and c[0] > c[1] * 2.5)(loop_color(bm, f))]
    groups = sorted(components(bm, red), key=len, reverse=True)
    print("YR red groups", [len(g) for g in groups])
    stripe = set(groups[0]) if groups else set()
    ids = {f.index for f in blanket}
    sid = {f.index for f in stripe}
    bm.free()
    ob = extract("luca_bed", lambda b, f: f.index in ids, "yr_blanket")
    # extract() keeps face order among survivors: map stripe flags by order
    order = sorted(ids)
    flags = [1.0 if i in sid else 0.0 for i in order]
    me = ob.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    at = me.attributes.new("stripe", "FLOAT", "FACE")
    for k, v in enumerate(flags):
        at.data[k].value = v
    # face attribute -> point attribute (smooth edge), so the shader reads it after solidify too
    shell(ob, 0.006)
    bake_base_color(ob, knit_bake_material("yr_blanket", "#B9AE9A", stripe_hex="#8FB3D9", rib=0.009, row=0.008, fuzz=0.14), "blanket", 1024)
    if "stripe" in ob.data.attributes:
        ob.data.attributes.remove(ob.data.attributes["stripe"])
    export([ob], "blanket")


def main():
    only = args()
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / ".work" / "build" / "room.blend"))
    # the room's own objects stay; only ours are exported (use_selection); the file is never saved
    for name, fn in (("mug2", build_mug2), ("cardigan", build_cardigan), ("blanket", build_blanket)):
        if only is None or name in only:
            fn()


if __name__ == "__main__":
    main()
