"""glTF export (Y-up, both UV sets, contract extras, meshopt) and cameras.json.

Public API
  export_glb(path, objects=None, *, meshopt=True)   -> dict report (bytes, meshes, triangles, ...)
  camera_json(cam)                                  -> {"position","target","fov"} in glTF/three coords
  write_cameras_json(path, home, frames=None)       contract: public/room/gl/cameras.json
  to_gltf(v)                                        Blender (x, y, z) -> glTF (x, z, -y)
"""
from __future__ import annotations

import json
import math
import os
import shutil
import struct
import subprocess
from pathlib import Path

import bpy
from mathutils import Vector

from . import common as C
from . import materials as M

TOOLS = C.WORK / "tools"
GLTF_TRANSFORM = TOOLS / "node_modules" / ".bin" / "gltf-transform"


def to_gltf(v):
    return [round(float(v[0]), 5), round(float(v[2]), 5), round(float(-v[1]), 5)]


# ----------------------------------------------------------------------------- glb helpers

def read_glb_json(path):
    b = Path(path).read_bytes()
    magic, version, length = struct.unpack_from("<III", b, 0)
    if magic != 0x46546C67:
        raise ValueError(f"{path}: not a GLB")
    clen, ctype = struct.unpack_from("<II", b, 12)
    return json.loads(b[20:20 + clen].decode("utf-8"))


def _validate(objs):
    """Contract checks before export. Raises with every problem listed."""
    problems = []
    for o in objs:
        if o.type != "MESH":
            continue
        uv = [l.name for l in o.data.uv_layers]
        if o.get("atlas"):
            if uv[:2] != [C.UV0, C.LM_UV]:
                problems.append(f"{o.name}: atlas mesh needs UV layers ['{C.UV0}', '{C.LM_UV}'], has {uv}")
            if o.get("live"):
                problems.append(f"{o.name}: both atlas and live")
            if any(M.is_emissive(m) for m in o.data.materials):
                problems.append(f"{o.name}: emissive material in an atlas mesh")
        else:
            if any(M.is_emissive(m) for m in o.data.materials) and not o.get("live"):
                problems.append(f"{o.name}: emissive mesh must be tagged live")
        if o.get("screen") and not o.get("live"):
            problems.append(f"{o.name}: screen without live")
    if problems:
        raise ValueError("export blocked:\n  " + "\n  ".join(problems))


def _strip_props(ids, keep):
    """Remove custom props not in `keep` from ID blocks; return an undo list."""
    removed = []
    for idb in ids:
        for k in list(idb.keys()):
            if k not in keep:
                v = idb[k]
                # copy to plain Python first: the IDProperty is freed by `del` (keeping it crashes Blender)
                v = v.to_dict() if hasattr(v, "to_dict") else v.to_list() if hasattr(v, "to_list") else v
                removed.append((idb, k, v))
                del idb[k]
    return removed


def _meshopt_gltf_transform(src, dst):
    """Raw glb -> web glb (look pass 9): tools/optimize_glb.cjs (gltf-transform): textures to WebP at
    per-texture sizes, untextured UV0 dropped, quantisation, EXT_meshopt_compression.
    Note: quantisation moves each leaf mesh node's origin to its bounding-box centre (the
    dequantisation transform goes into the node). Parts the engine ROTATES must therefore be
    empties (geo.empty) with the mesh as a child; translated parts are unaffected."""
    if not GLTF_TRANSFORM.exists():
        raise RuntimeError(f"gltf-transform not installed: cd {TOOLS} && npm install @gltf-transform/cli@4")
    script = Path(__file__).resolve().parents[1] / "tools" / "optimize_glb.cjs"
    p = subprocess.run(["node", str(script), str(TOOLS), str(src), str(dst), "--report"], capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"optimize_glb failed:\n{p.stdout[-1500:]}\n{p.stderr[-1500:]}")
    for line in p.stdout.splitlines():
        C.log("glb " + line)


# ----------------------------------------------------------------------------- export

def export_glb(path, objects=None, *, meshopt=True):
    """Export meshes to a .glb: Y-up, TEXCOORD_0 = uv0, TEXCOORD_1 = lightmap, node extras =
    the contract tags only (prop, atlas, live, screen, states), PBR materials, no lights or
    cameras. meshopt=True compresses with gltf-transform (EXT_meshopt_compression, 16-bit UVs).
    objects: defaults to every renderable mesh in the scene."""
    s = bpy.context.scene
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    objs = [o for o in (objects or s.objects)
            if o.type in ("MESH", "EMPTY") and not o.hide_render and not o.get("no_export")]
    if not any(o.type == "MESH" for o in objs):
        raise ValueError("export_glb: no meshes")
    _validate(objs)
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in s.objects:
        o.select_set(False)
    for o in objs:
        o.hide_set(False)
        o.select_set(True)
    ms = [o for o in objs if o.type == "MESH"]
    mats = {m for o in ms for m in o.data.materials if m}
    undo = _strip_props(objs, C.EXTRAS_KEYS)
    undo += _strip_props([o.data for o in ms], ())
    undo += _strip_props(mats, ())
    undo += _strip_props([s], ())
    raw = path.with_name(path.stem + ".raw.glb") if meshopt else path
    try:
        # vertex colours: 'MATERIAL' writes COLOR_0 for meshes whose material reads the 'Col'
        # attribute (geo.finish_material); other meshes carry none.
        bpy.ops.export_scene.gltf(
            filepath=str(raw), export_format="GLB", use_selection=True, export_yup=True,
            export_extras=True, export_texcoords=True, export_normals=True, export_apply=True,
            export_materials="EXPORT", export_cameras=False, export_lights=False,
            export_animations=False, export_skins=False, export_morph=False, export_tangents=False,
            export_attributes=False, export_vertex_color="MATERIAL", export_all_vertex_colors=False,
            export_image_format="AUTO", export_image_quality=90, check_existing=False)
    finally:
        for idb, k, v in undo:
            idb[k] = v
        for o in objs:
            o.select_set(False)
    if meshopt:
        _meshopt_gltf_transform(raw, path)
        raw_bytes = raw.stat().st_size
        if os.environ.get("ROOM_KEEP_RAW"):
            shutil.copy(raw, C.WORK / "build" / "room.raw.glb")
        raw.unlink()
    else:
        raw_bytes = path.stat().st_size
    return inspect_glb(path, raw_bytes=raw_bytes, expect=objs)


def inspect_glb(path, raw_bytes=None, expect=()):
    """Summarise a glb and verify contract details (UV sets, extras) against `expect` objects."""
    g = read_glb_json(path)
    nodes = {n.get("name"): n for n in g.get("nodes", [])}
    meshes = g.get("meshes", [])
    tris = 0
    accessors = g.get("accessors", [])
    for m in meshes:
        for p in m["primitives"]:
            if "indices" in p:
                tris += accessors[p["indices"]]["count"] // 3
    problems = []
    for o in expect:
        n = nodes.get(o.name)
        if n is None:
            problems.append(f"{o.name}: node missing"); continue
        ex = n.get("extras", {})
        for k in C.EXTRAS_KEYS:
            if k in o and str(ex.get(k)) != str(o[k]):
                problems.append(f"{o.name}: extras[{k}] = {ex.get(k)!r}, expected {o[k]!r}")
        bad = [k for k in ex if k not in C.EXTRAS_KEYS]
        if bad:
            problems.append(f"{o.name}: non-contract extras {bad}")
        mesh_idx = n.get("mesh")
        if mesh_idx is None and o.type == "MESH":
            # meshopt moved the mesh of a node with children into an unnamed child node
            for ci in n.get("children", []):
                c = g["nodes"][ci]
                if "mesh" in c and not c.get("name"):
                    mesh_idx = c["mesh"]
                    break
        if mesh_idx is not None and o.type == "MESH":
            attrs = [set(p["attributes"]) for p in meshes[mesh_idx]["primitives"]]
            # look pass 9: TEXCOORD_0 is dropped from primitives whose material has no texture
            want = {"TEXCOORD_1"} if o.get("atlas") else set()
            if not all(want <= a for a in attrs):
                problems.append(f"{o.name}: attributes {sorted(attrs[0])}, want {sorted(want)}")
    rep = {"path": str(path), "bytes": Path(path).stat().st_size, "raw_bytes": raw_bytes,
           "nodes": len(g.get("nodes", [])), "meshes": len(meshes), "triangles": tris,
           "extensions": g.get("extensionsUsed", []), "problems": problems}
    C.log(f"glb {Path(path).name}: {rep['bytes'] / 1024:.1f} KiB (raw {(raw_bytes or 0) / 1024:.1f} KiB), "
          f"{rep['meshes']} meshes, {tris} tris, ext {rep['extensions']}")
    return rep


# ----------------------------------------------------------------------------- cameras

def camera_json(cam):
    """Blender camera -> {"position", "target", "fov"} in glTF/three coordinates; fov is the
    vertical field of view in degrees at 16:9. Target: the camera's stored 'target' (set by
    common.camera) or a point 2 m ahead."""
    C.sync()
    s = bpy.context.scene
    mw = cam.matrix_world
    pos = mw.translation
    if "target" in cam:
        tgt = Vector(cam["target"])
    else:
        tgt = pos + (mw.to_3x3() @ Vector((0, 0, -1))) * 2.0
    dg = bpy.context.evaluated_depsgraph_get()
    P = cam.calc_matrix_camera(dg, x=1920, y=1080, scale_x=1.0, scale_y=1.0)
    fov = math.degrees(2.0 * math.atan(1.0 / P[1][1]))
    return {"position": to_gltf(pos), "target": to_gltf(tgt), "fov": round(fov, 3)}


def write_cameras_json(path, home, frames=None):
    """Contract file: {"home": {...}, "frames": {"<prop>": {...}}}. Values are camera objects
    or ready dicts."""
    conv = lambda c: c if isinstance(c, dict) else camera_json(c)
    data = {"home": conv(home), "frames": {k: conv(v) for k, v in (frames or {}).items()}}
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")
    return path
