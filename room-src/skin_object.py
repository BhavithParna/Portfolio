"""One extra object for a room skin (the runtime "room skins": a cassette's look spreading over the
room), baked into the room's own light. Added to the room at RUNTIME by the skins system, not part
of room.glb: the room's build is left untouched. Skin objects are scenery only, never interactive
(no prop or screen tags).

Lighting: like tape_deck.py, the object is baked INSIDE the saved room (.work/build/room.blend, the
last full build), so it gets the room's real light (lamp, night light, hall spill, both light
states) into its own light-map atlas `<skin>_<name>` (unique, so it can never collide with a room
atlas), decoded by the engine exactly like the room's atlases. The baked light is only right at the
position (and yaw, scale) it was baked at: move the object and it must be baked again.

    export ROOM_BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
    lockf -k /tmp/room-gpu.lock "$ROOM_BLENDER" -b --factory-startup -P room-src/skin_object.py -- \\
        --skin <id> --name <object id> (--glb <path.glb|.gltf> | --demo pedestal) --at x,y,z \\
        [--yaw deg] [--scale s] [--size 256|512|1024] [--samples N] [--states on,off] [--preview]

--skin, --name   ids ([a-z0-9_]+); the atlas id is `<skin>_<name>`.
--glb            a model to import. Its base centre goes to the origin (front assumed toward -Y, the
                 pipeline's convention), then --scale, --yaw and --at place it. Meshes whose material
                 is glass or emissive (transmission > 0, or emission strength > 0 with a colour) are
                 tagged live (lit at runtime, not baked); every other mesh is baked (metal,
                 transmission and emission zeroed, normal/roughness maps dropped, like lib/imported.py).
--demo pedestal  built-in test object: a 30 x 30 x 45 cm plinth with a 12 cm ball on top.
--at x,y,z       Blender room coordinates, metres, Z up (three.js: (x, z, -y)); z = 0 is the floor.
--yaw deg        about +Z; local front -Y turns to (sin yaw, -cos yaw) (layout.py).
--size           atlas size (default 512); --samples bake samples (default 512);
--states         light states to bake (default on,off).
--preview        the model alone, four views in .work/props/<skin>_<name>/ (no bake).

Outputs: public/room/skins/<skin>/<name>/{object.glb, manifest.json, <skin>_<name>.on.avif,
<skin>_<name>.off.avif}; bake intermediates and report.json (timings) in
.work/bake/skins/<skin>_<name>/. Copy the folder to site/public/room/skins/<skin>/<name>/ as well
(scripts/sync-room.mjs does it on the next dev start).
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import bake as B  # noqa: E402
from lib import common as C  # noqa: E402
from lib import export as E  # noqa: E402
from lib import geo as G  # noqa: E402
from lib import imported as IM  # noqa: E402
from lib import prop as PR  # noqa: E402
from lib.palette import plain  # noqa: E402

_ID = re.compile(r"^[a-z0-9_]+$")

# demo pedestal: plinth half width, height; ball radius
PW, PH, BR = 0.15, 0.45, 0.06


# ----------------------------------------------------------------------------- args

def _args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = dict(skin=None, name=None, glb=None, demo=None, at=None, yaw=0.0, scale=1.0, size=512, samples=512,
             states="on,off", preview=False)
    i = 0
    while i < len(argv):
        k = argv[i].lstrip("-").replace("-", "_")
        if k == "preview":
            a["preview"] = True
        elif k in a:
            a[k] = argv[i + 1]
            i += 1
        else:
            raise SystemExit(f"skin_object: unknown argument {argv[i]!r}")
        i += 1
    for k in ("skin", "name"):
        if not a[k] or not _ID.match(a[k]):
            raise SystemExit(f"skin_object: --{k} is required and must match [a-z0-9_]+")
    if bool(a["glb"]) == bool(a["demo"]):
        raise SystemExit("skin_object: give exactly one of --glb <path> or --demo pedestal")
    if a["demo"] and a["demo"] != "pedestal":
        raise SystemExit(f"skin_object: unknown demo {a['demo']!r} (only 'pedestal')")
    if a["at"] is None and not a["preview"]:
        raise SystemExit("skin_object: --at x,y,z is required (Blender room coordinates)")
    a["at"] = tuple(float(v) for v in a["at"].split(",")) if a["at"] else (0.0, 0.0, 0.0)
    if len(a["at"]) != 3:
        raise SystemExit("skin_object: --at takes x,y,z")
    a["yaw"], a["scale"] = float(a["yaw"]), float(a["scale"])
    a["size"], a["samples"] = int(a["size"]), int(a["samples"])
    if a["size"] not in (256, 512, 1024):
        raise SystemExit("skin_object: --size must be 256, 512 or 1024")
    a["states"] = [s for s in a["states"].split(",") if s]
    a["atlas"] = f"{a['skin']}_{a['name']}"
    return a


# ----------------------------------------------------------------------------- sources

def build_pedestal(prefix):
    """The demo: a plinth with a ball on top (local space, base centre at the origin), one mesh,
    two plain materials."""
    stone = bpy.data.materials.get(prefix + "_plinth") or plain(prefix + "_plinth", "#b3a891", roughness=0.8)
    ball = bpy.data.materials.get(prefix + "_ball") or plain(prefix + "_ball", "#8a5a3c", roughness=0.35)
    b = G.Builder()
    b.boxb(stone, -PW, PW, -PW, PW, 0.0, PH)
    b.ell(ball, (0.0, 0.0, PH + BR), (BR, BR, BR), seg=32, rings=16)
    ob = b.finish(prefix, bevel=0.004, bevel_seg=2)
    # the plinth's underside stands on the floor: nobody sees it, it would only cost texels
    C.delete_faces(ob, "-z", within=((-1, -1, -0.01), (1, 1, 0.001)))
    return [ob]


def _is_live_material(m):
    """Glass or emissive: transmission > 0, or emission strength > 0 with a colour (or a texture)."""
    if m is None or m.node_tree is None:
        return False
    for n in m.node_tree.nodes:
        if n.type == "EMISSION":
            return True
        if n.type == "BSDF_PRINCIPLED":
            t = n.inputs["Transmission Weight"]
            if t.is_linked or t.default_value > 0:
                return True
            s, c = n.inputs["Emission Strength"], n.inputs["Emission Color"]
            if (s.is_linked or s.default_value > 0) and (c.is_linked or max(c.default_value[:3]) > 0):
                return True
    return False


def _split_by(ob, keep_live):
    """A copy of `ob` holding only the faces whose material is live (keep_live) or baked."""
    o = ob.copy()
    o.data = ob.data.copy()
    bpy.context.scene.collection.objects.link(o)
    live = [_is_live_material(m) for m in o.data.materials]
    bm = bmesh.new()
    bm.from_mesh(o.data)
    kill = [f for f in bm.faces if live[f.material_index] != keep_live]
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    return o


def import_glb(path, prefix):
    """Import a .glb/.gltf: transforms baked into the meshes, every mesh kept (named
    `<prefix>__<i>`), meshes mixing glass/emissive and plain materials split in two. Returns
    (baked meshes, live meshes), local space, base centre at the origin."""
    path = Path(path)
    if not path.is_absolute():
        path = C.ROOT / path
    if not path.exists():
        raise FileNotFoundError(f"skin_object: {path} not found")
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
        raise ValueError(f"skin_object: no meshes in {path}")
    for o in meshes:                         # the importer may put objects in their own collection
        if o.name not in bpy.context.scene.collection.objects:
            for c in list(o.users_collection):
                c.objects.unlink(o)
            bpy.context.scene.collection.objects.link(o)
    # split meshes that mix live and baked materials
    parts = []
    for o in meshes:
        flags = {_is_live_material(m) for m in o.data.materials} or {False}
        if len(flags) == 2:
            parts += [_split_by(o, False), _split_by(o, True)]
            me = o.data
            bpy.data.objects.remove(o)
            if me.users == 0:
                bpy.data.meshes.remove(me)
        else:
            parts.append(o)
    baked, live = [], []
    for i, o in enumerate(parts):
        o.name = f"{prefix}__{i}"
        o.data.name = o.name
        me = o.data
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])
        if len(me.uv_layers) == 1:
            me.uv_layers[0].name = C.UV0
        else:
            C._box_project_uv0(me)
        if not me.materials:
            me.materials.append(IM._clean_material(None))
        if any(_is_live_material(m) for m in me.materials):
            live.append(o)
        else:
            for k, m in enumerate(me.materials):
                me.materials[k] = IM._clean_material(m)
            for a in list(me.color_attributes):
                me.color_attributes.remove(a)
            baked.append(o)
    # base centre on the origin (all parts together)
    vs = [v.co for o in baked + live for v in o.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    T = Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))
    for o in baked + live:
        o.data.transform(T)
        o.data.update()
    C.log(f"imported {path.name}: {len(baked)} baked meshes, {len(live)} live (glass/emissive)")
    return baked, live


def build(a):
    """(baked meshes, live meshes) in local space, scaled."""
    prefix = a["atlas"]
    if a["demo"]:
        baked, live = build_pedestal(prefix), []
    else:
        baked, live = import_glb(a["glb"], prefix)
    if a["scale"] != 1.0:
        S = Matrix.Scale(a["scale"], 4)
        for o in baked + live:
            o.data.transform(S)
            o.data.update()
    C.sync()
    return baked, live


def tag(baked, live, atlas):
    """One atlas for every baked mesh; glass/emissive live. No prop or screen tags."""
    for o in baked:
        C.tag(o, atlas=atlas, lm_density=1.0)
    for o in live:
        C.tag(o, live=True)


# ----------------------------------------------------------------------------- main

def preview(a):
    from lib import turntable
    spec = dict(id=a["atlas"], size=None, tris=200000)

    def _build():
        baked, live = build(a)
        return baked + live

    turntable.run(spec, _build)


def main():
    a = _args()
    if a["preview"]:
        preview(a)
        return
    atlas = a["atlas"]
    out = C.PUBLIC_ROOM / "skins" / a["skin"] / a["name"]
    work = C.WORK / "bake" / "skins" / atlas
    t_all = time.time()
    timings = {}
    bpy.ops.wm.open_mainfile(filepath=str(C.WORK / "build" / "room.blend"))
    timings["open"] = round(time.time() - t_all, 1)
    C.log(f"opened room.blend in {timings['open']}s")
    if C.objects_in_atlas(atlas):
        raise SystemExit(f"skin_object: atlas {atlas!r} already exists in room.blend")
    t = time.time()
    baked, live = build(a)
    objs = baked + live
    # local -> room (rotation and scale baked into the meshes, location kept)
    PR.place(objs, a["at"], a["yaw"])
    C.sync()
    tag(baked, live, atlas)
    timings["build"] = round(time.time() - t, 1)
    if not baked:
        raise SystemExit("skin_object: nothing to bake (every mesh is glass or emissive)")
    # TODO: no contact shadow on the floor/wall yet. If one is wanted, copy tape_deck.py's
    # shadow_patches() method: floor/wall patches baked with and without the object, alpha =
    # 1 - with / without, exported as a live multiply decal.
    out.mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True, exist_ok=True)
    B.setup_cycles(a["samples"])
    t = time.time()
    rep = B.unwrap_lightmap(atlas, a["size"])
    timings["unwrap"] = round(time.time() - t, 1)
    entries, bakes = [], {}
    for state in a["states"]:
        t = time.time()
        res = B.bake_lightmap(atlas, state, samples=a["samples"], out_dir=work)
        timings[f"bake_{state}"] = round(time.time() - t, 1)
        t = time.time()
        entries.append(B.encode_lightmap(res, out_dir=out))
        timings[f"encode_{state}"] = round(time.time() - t, 1)
        bakes[state] = res.as_dict()
    B.write_manifest(entries, out / "manifest.json")
    t = time.time()
    rep_glb = E.export_glb(out / "object.glb", objects=objs)
    timings["export"] = round(time.time() - t, 1)
    timings["total"] = round(time.time() - t_all, 1)
    report = dict(skin=a["skin"], name=a["name"], atlas=atlas, at=list(a["at"]), yaw=a["yaw"], scale=a["scale"],
                  at_three=[a["at"][0], a["at"][2], -a["at"][1]], source=a["glb"] or f"demo:{a['demo']}",
                  size=a["size"], samples=a["samples"], states=a["states"], baked=[o.name for o in baked],
                  live=[o.name for o in live], timings=timings, unwrap=rep, bakes=bakes, glb=rep_glb,
                  out=str(out))
    (work / "report.json").write_text(json.dumps(report, indent=1, default=str))
    C.log(f"skin object {atlas}: {json.dumps(timings)}")
    C.log(f"wrote {out} (copy to site/public/room/skins/{a['skin']}/{a['name']}/)")
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
