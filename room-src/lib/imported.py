"""Imported models (look pass 8): bring a glTF/GLB model (e.g. a CC0 furniture piece) into the
room so it is light-mapped into an atlas and exported like the procedural pieces.

    from lib import imported as IM
    objs = IM.import_model("chest", ".work/assets/chest.glb", at=(3.2, 3.1, 0.0), yaw=180,
                           atlas="furniture", lm_density=0.8, size=(0.9, 0.45, 0.8))

What it does, so the rest of the pipeline treats the result like any other baked mesh:
  * imports with Blender's glTF importer into an empty collection, drops cameras, lights,
    empties and armatures (transforms are baked first), and joins the meshes into ONE object
    named `name` (materials kept as slots; one draw call per material in the browser);
  * scales it uniformly to fit `size` (w, d, h metres; the largest ratio that fits) if given,
    puts its base centre on the origin (front assumed toward -Y, the pipeline's convention; pass
    `yaw_fix` if the model faces another way), then places it with lib.prop.place(at, yaw);
  * UV layers: the model's first UV map becomes `uv0` (TEXCOORD_0; its base-colour texture keeps
    working), the rest are removed (bake.unwrap_lightmap adds `lightmap`); a model without UVs gets
    the metric box projection;
  * materials: anything that is not a Principled BSDF is replaced by a plain grey one; emission,
    transmission and metalness are zeroed (light-mapped meshes cannot be emissive; the bake treats
    metal as diffuse anyway); normal and roughness maps are dropped unless keep_maps=True (the
    contract ships base-colour textures only); alpha blending is turned off;
  * tags it (atlas, lm_density, optional prop) and returns [obj].

Call it from build.build_scene through the hook layout.IMPORTS (list of dicts with these keyword
arguments plus `name` and `path`). It runs before lights and the buried-face pass, so contacts
with the floor and walls are cleaned the same way. Collision boxes (build.write_collision) pick it
up when `collide` is true (default for floor-standing pieces).

Licensing is the caller's job: record every third-party file in plan/LICENSES.md.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

from . import common as C
from . import materials as M


def _clean_material(m, keep_maps=False):
    if m is None or m.node_tree is None:
        return M.material(f"imp_grey_{len(bpy.data.materials)}", "#8a8580", roughness=0.7)
    p = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if p is None:
        return M.material(m.name + "_plain", "#8a8580", roughness=0.7)
    for k, v in (("Metallic", 0.0), ("Transmission Weight", 0.0), ("Emission Strength", 0.0), ("Alpha", 1.0)):
        if k in p.inputs:
            for lk in list(p.inputs[k].links):
                m.node_tree.links.remove(lk)
            p.inputs[k].default_value = v
    if not keep_maps:
        # the contract carries a base-colour texture only (the light map is the shading): normal
        # and roughness maps would ship as dead bytes in room.glb
        if p.inputs["Roughness"].is_linked:
            for lk in list(p.inputs["Roughness"].links):
                m.node_tree.links.remove(lk)
            p.inputs["Roughness"].default_value = 0.7
        for lk in list(p.inputs["Normal"].links):
            m.node_tree.links.remove(lk)
        used = {l.from_node for l in m.node_tree.links}
        for n in [n for n in m.node_tree.nodes if n.type in ("TEX_IMAGE", "NORMAL_MAP", "SEPARATE_COLOR", "SEPRGB")
                  and n not in used]:
            m.node_tree.nodes.remove(n)
    try:
        m.surface_render_method = "DITHERED"
    except (AttributeError, TypeError):
        pass
    return m


def import_model(name, path, at=(0.0, 0.0, 0.0), yaw=0.0, *, atlas="furniture", lm_density=1.0, size=None,
                 yaw_fix=0.0, prop=None, collide=True, keep_maps=False):
    path = Path(path)
    if not path.is_absolute():
        path = C.ROOT / path
    if not path.exists():
        raise FileNotFoundError(f"import_model {name}: {path} not found")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    new = [o for o in bpy.data.objects if o not in before]
    C.sync()
    meshes = []
    for o in new:
        if o.type == "MESH":
            mw = o.matrix_world.copy()
            o.parent = None
            o.data = o.data.copy()          # instanced meshes: one user each before transforming
            o.data.transform(mw)
            if mw.determinant() < 0:
                o.data.flip_normals()
            o.matrix_world = Matrix.Identity(4)
            meshes.append(o)
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    if not meshes:
        raise ValueError(f"import_model {name}: no meshes in {path}")
    for o in meshes:                         # glTF importer may put objects in their own collection
        if o.name not in bpy.context.scene.collection.objects:
            for c in list(o.users_collection):
                c.objects.unlink(o)
            bpy.context.scene.collection.objects.link(o)
        me = o.data
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])
        if len(me.uv_layers) == 1:
            me.uv_layers[0].name = C.UV0
        for i, m in enumerate(me.materials):
            me.materials[i] = _clean_material(m, keep_maps)
        if not me.materials:
            me.materials.append(_clean_material(None))
        for a in [a for a in me.color_attributes]:
            me.color_attributes.remove(a)
    ob = C.join(meshes, name, weld=0.0) if len(meshes) > 1 else meshes[0]
    if ob.name != name:
        ob.name = name
    ob.data.name = name
    me = ob.data
    if C.UV0 not in me.uv_layers:
        C._box_project_uv0(me)
    # normalise: optional fix-up turn, base centre on the origin, uniform fit into `size`
    if yaw_fix:
        me.transform(Matrix.Rotation(math.radians(yaw_fix), 4, "Z"))
    vs = [v.co for v in me.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    me.transform(Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
    if size:
        ext = hi - lo
        k = min(size[i] / max(ext[i], 1e-6) for i in range(3))
        me.transform(Matrix.Scale(k, 4))
    me.update()
    ob.location = (0, 0, 0)
    from . import prop as PR
    PR.place([ob], at, yaw=yaw)
    C.tag(ob, atlas=atlas, lm_density=lm_density, prop=prop)
    ob["imported"] = str(path.name)
    if collide:
        ob["collide"] = 1
    C.log(f"imported {name} from {path.name}: {len(me.polygons)} faces, {len(me.materials)} materials, atlas {atlas}")
    return [ob]


def import_all(entries):
    """layout.IMPORTS -> {name: [obj]} (the build hook)."""
    out = {}
    for e in entries:
        e = dict(e)
        name, path = e.pop("name"), e.pop("path")
        out[name] = import_model(name, path, **e)
    return out
