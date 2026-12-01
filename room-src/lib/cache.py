"""Build cache (look pass 8: bake speed). Content hashes decide what is redone; everything lives in
.work/cache/. `build.py --no-cache` ignores (and does not write) it. When in doubt it misses.

Three levels:

  scene    key = every source file the geometry comes from (room-src/**/*.py except tools/,
           room-src/ref/**, src/room/manifest.ts), the Blender version and the options that change
           the scene. Value: the .blend after geometry, checks, cameras, albedo and light-map UVs,
           plus the check lines, cameras.json and report pieces those stages produced. A hit skips
           straight to the bakes.
  unwrap   per atlas: key = world-space geometry of the atlas's meshes (positions, topology, UV0,
           density tags), atlas size and margin, lib/bake.py and the Blender version. Value: each
           mesh's light-map UVs. A hit skips Smart UV Project, packing and the overlap repair.
  bake     per atlas and light state: key = the atlas's light-map UVs + everything that can change
           the light in that state: every render-visible mesh (geometry, materials, colour
           attributes, ray visibility), every image a material reads (pixels), every light with its
           on/off state in that light state, light linking, the world, the Cycles settings, the
           bake samples/size/options, lib/bake.py and lib/lmcodec.py, the Blender version. Value:
           the float master (.npz/.exr/.json), so checks and encoding still run on it.

Hashes are blake2b over numpy buffers; a full scene hash takes a few seconds.
"""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

import bpy
import numpy as np

from . import common as C

ROOT_SRC = C.ROOT / "room-src"
DIR = C.WORK / "cache"
ENABLED = True


def _h():
    return hashlib.blake2b(digest_size=16)


def _upd(h, *vals):
    for v in vals:
        if isinstance(v, np.ndarray):
            h.update(str(v.dtype).encode() + str(v.shape).encode())
            h.update(np.ascontiguousarray(v).tobytes())
        elif isinstance(v, (bytes, bytearray)):
            h.update(v)
        else:
            h.update(repr(v).encode())
            h.update(b"\0")


def file_hash(paths):
    h = _h()
    for p in sorted(Path(p) for p in paths):
        _upd(h, str(p.relative_to(C.ROOT)) if p.is_absolute() else str(p), p.read_bytes())
    return h.hexdigest()


def source_files():
    # lights.py is not a geometry source: build.py builds the lights after loading a cached scene
    out = [p for p in ROOT_SRC.rglob("*.py") if "tools" not in p.parts and "__pycache__" not in p.parts
           and p.name != "lights.py"]
    out += [p for p in (ROOT_SRC / "ref").rglob("*") if p.is_file()]
    prepped = C.WORK / "assets-prepped"            # look pass 8: prepared imported models (near_side.py)
    if prepped.exists():
        out += [p for p in prepped.rglob("*") if p.is_file()]
    man = C.ROOT / "src" / "room" / "manifest.ts"
    if man.exists():
        out.append(man)
    return out


def scene_key(options):
    h = _h()
    _upd(h, "scene-v1", bpy.app.version_string, file_hash(source_files()), sorted(options.items()))
    return h.hexdigest()


# ----------------------------------------------------------------------------- mesh / scene hashing

def _arr(coll, attr, n, dtype=np.float32, k=1):
    a = np.empty(n * k, dtype)
    if n:
        coll.foreach_get(attr, a)
    return a


def light_mesh_hash(h, o):
    """What a mesh contributes to the light, independent of vertex and loop ORDER (a few builder
    ops order loops differently from run to run): every triangle as its corners' world positions
    and corner normals (corners rotated to a canonical start, triangles sorted), with its
    material slot and smooth flag."""
    me = o.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    if nt == 0:
        _upd(h, o.name, 0)
        return
    tv = _arr(me.loop_triangles, "vertices", nt, np.int32, 3).reshape(-1, 3)
    tl = _arr(me.loop_triangles, "loops", nt, np.int32, 3).reshape(-1, 3)
    tm = _arr(me.loop_triangles, "material_index", nt, np.int32)
    co = _arr(me.vertices, "co", len(me.vertices), k=3).reshape(-1, 3)
    mw = np.array(o.matrix_world, np.float64)
    wco = co @ mw[:3, :3].T + mw[:3, 3]
    try:
        cn = _arr(me.corner_normals, "vector", len(me.loops), k=3).reshape(-1, 3)
    except (AttributeError, RuntimeError):
        cn = np.zeros((len(me.loops), 3), np.float32)
    P = np.round(wco[tv], 5)                         # (T, 3 corners, 3)
    N = np.round(cn[tl], 3)
    # canonical corner start: the lexicographically smallest corner position (keeps winding)
    keys = P[..., 0] * 1e6 + P[..., 1] * 1e3 + P[..., 2]
    st = np.argmin(keys, axis=1)
    idx = (st[:, None] + np.arange(3)[None, :]) % 3
    P = np.take_along_axis(P, idx[..., None], 1).reshape(nt, 9)
    N = np.take_along_axis(N, idx[..., None], 1).reshape(nt, 9)
    rows = np.concatenate([P, N, tm[:, None].astype(np.float64)], 1)
    rows = rows[np.lexsort(rows.T[::-1])]
    _upd(h, o.name, rows.astype(np.float32), [m.name if m else None for m in me.materials])


def mesh_hash(h, o, *, uv_layers=None):
    """World-space geometry, topology, UV layers (all, or the named ones), colour attributes."""
    me = o.data
    nv, nl, np_ = len(me.vertices), len(me.loops), len(me.polygons)
    co = _arr(me.vertices, "co", nv, k=3).reshape(-1, 3)
    mw = np.array(o.matrix_world, np.float64)
    wco = (co @ mw[:3, :3].T + mw[:3, 3]).astype(np.float32)
    _upd(h, o.name, wco, _arr(me.loops, "vertex_index", nl, np.int32), _arr(me.polygons, "loop_start", np_, np.int32),
         _arr(me.polygons, "material_index", np_, np.int32), _arr(me.polygons, "use_smooth", np_, np.bool_))
    try:
        _upd(h, _arr(me.corner_normals, "vector", nl, k=3))
    except (AttributeError, RuntimeError):
        pass
    for lay in me.uv_layers:
        if uv_layers is None or lay.name in uv_layers:
            _upd(h, lay.name, _arr(lay.data, "uv", nl, k=2))
    if uv_layers is None:
        for a in me.color_attributes:
            n = len(a.data)
            _upd(h, a.name, a.domain, _arr(a.data, "color", n, k=4))
    _upd(h, [m.name if m else None for m in me.materials])


_IMG_CACHE = {}


def image_hash(img):
    if img is None:
        return None
    key = (img.name, img.size[0], img.size[1], img.filepath, img.is_dirty)
    if key in _IMG_CACHE:
        return _IMG_CACHE[key]
    h = _h()
    w, hh = img.size
    if w * hh:
        px = np.empty(w * hh * img.channels, np.float32)
        img.pixels.foreach_get(px)
        _upd(h, img.colorspace_settings.name, (px * 4096).astype(np.int32))
    v = h.hexdigest()
    _IMG_CACHE[key] = v
    return v


def _socket_val(s):
    v = getattr(s, "default_value", None)
    if v is None:
        return None
    try:
        return tuple(round(float(x), 6) for x in v)
    except TypeError:
        return round(float(v), 6) if isinstance(v, (int, float)) else str(v)


def tree_hash(h, nt, seen=None):
    seen = seen if seen is not None else set()
    if nt is None or nt.name in seen:
        return
    seen.add(nt.name)
    for n in sorted(nt.nodes, key=lambda n: n.name):
        _upd(h, n.name, n.bl_idname, [(i.identifier, _socket_val(i), i.is_linked) for i in n.inputs])
        for attr in ("blend_type", "data_type", "operation", "interpolation", "extension", "projection",
                     "uv_map", "attribute_name", "layer_name", "distribution", "subsurface_method"):
            if hasattr(n, attr):
                _upd(h, attr, getattr(n, attr))
        if getattr(n, "image", None) is not None:
            _upd(h, image_hash(n.image))
        if getattr(n, "node_tree", None) is not None:
            tree_hash(h, n.node_tree, seen)
    _upd(h, sorted((l.from_node.name, l.from_socket.identifier, l.to_node.name, l.to_socket.identifier) for l in nt.links))


def _vis(o):
    return [getattr(o, a, None) for a in ("hide_render", "visible_camera", "visible_diffuse", "visible_glossy",
                                          "visible_transmission", "visible_shadow", "visible_volume_scatter")]


def _linking(o):
    ll = getattr(o, "light_linking", None)
    if ll is None:
        return None
    out = []
    for c in (ll.receiver_collection, ll.blocker_collection):
        if c is None:
            out.append(None)
        else:
            out.append((sorted(x.name for x in c.all_objects),
                        sorted(str(co.light_linking.link_state) for co in c.collection_objects)))
    return out


_LS = {}


def light_scene_hash(state):
    """Everything that can change the baked light in light state `state` (memoised per run: the
    scene does not change between the bakes)."""
    if state in _LS:
        return _LS[state]
    _LS[state] = v = _light_scene_hash(state)
    return v


class _Tee:
    """A hash that also keeps per-item digests (ROOM_CACHE_DEBUG=1: dumped beside the key, so two
    runs that should agree can be diffed item by item)."""
    def __init__(self):
        self.h = _h()
        self.items = {}
        self.cur = None

    def update(self, b):
        self.h.update(b)
        if self.cur is not None:
            self.items.setdefault(self.cur, _h()).update(b)

    def hexdigest(self):
        return self.h.hexdigest()


def _light_scene_hash(state):
    import os
    # matrix_world of an object whose transform was just set (the lights) is stale until the view
    # layer updates; a fresh build and a cached one reached this point with and without such an
    # update and hashed different light matrices (every 'on' bake missed)
    C.sync()
    s = bpy.context.scene
    h = _Tee()
    mats = set()
    for o in sorted(s.objects, key=lambda o: o.name):
        h.cur = "obj:" + o.name
        st = o.get("states")
        on = st is None or state in str(st).split(",")
        if o.type == "MESH":
            if o.hide_render:
                continue
            light_mesh_hash(h, o)
            for a in o.data.color_attributes:          # vertex colours are albedo (bounce colour)
                _upd(h, a.name, a.domain, np.sort(np.round(_arr(a.data, "color", len(a.data), k=4), 4)))
            _upd(h, _vis(o), on, _linking(o), o.get("live"))
            mats.update(m for m in o.data.materials if m)
        elif o.type == "LIGHT":
            d = o.data
            if not (on and not o.hide_render):
                _upd(h, o.name, "off")          # a light that is off in this state cannot change it
                continue
            _upd(h, o.name, True, d.type, round(d.energy, 6), tuple(d.color), d.use_temperature,
                 d.temperature, getattr(d, "shadow_soft_size", 0), getattr(d, "spot_size", 0), getattr(d, "spot_blend", 0),
                 getattr(d, "size", 0), getattr(d, "size_y", 0), getattr(d, "shape", ""), getattr(d, "spread", 0),
                 np.array(o.matrix_world, np.float32), _vis(o), _linking(o))
    for m in sorted(mats, key=lambda m: m.name):
        h.cur = "mat:" + m.name
        _upd(h, m.name, getattr(m.cycles, "emission_sampling", None))
        tree_hash(h, m.node_tree)
    h.cur = "world"
    if s.world is not None:
        tree_hash(h, s.world.node_tree)
    h.cur = "cycles"
    cy = s.cycles
    _upd(h, [getattr(cy, a, None) for a in ("max_bounces", "diffuse_bounces", "glossy_bounces", "transmission_bounces",
                                            "transparent_max_bounces", "sample_clamp_direct", "sample_clamp_indirect",
                                            "caustics_reflective", "caustics_refractive", "blur_glossy",
                                            "light_sampling_threshold", "use_light_tree")])
    if os.environ.get("ROOM_CACHE_DEBUG"):
        dd = DIR / "debug"; dd.mkdir(parents=True, exist_ok=True)
        tag = os.environ.get("ROOM_CACHE_DEBUG")
        (dd / f"{state}_{tag}.json").write_text(json.dumps({k: v.hexdigest() for k, v in sorted(h.items.items())}, indent=0))
    return h.hexdigest()


def code_hash(*names):
    return file_hash([ROOT_SRC / "lib" / n for n in names])


def atlas_geometry_key(atlas, size, margin):
    h = _h()
    _upd(h, "unwrap-v1", bpy.app.version_string, code_hash("bake.py", "common.py"), atlas, size, margin)
    for o in C.objects_in_atlas(atlas):
        mesh_hash(h, o, uv_layers=(C.UV0,))
        _upd(h, float(o.get("lm_density", 1.0)))
    return h.hexdigest()


def atlas_uv2_hash(atlas):
    h = _h()
    for o in C.objects_in_atlas(atlas):
        me = o.data
        _upd(h, o.name, _arr(me.uv_layers[C.LM_UV].data, "uv", len(me.loops), k=2))
    return h.hexdigest()


def bake_key(atlas, state, size, margin, options):
    h = _h()
    _upd(h, "bake-v2", bpy.app.version_string, code_hash("bake.py", "lmcodec.py"), atlas, state, size, margin,
         sorted(options.items()), atlas_uv2_hash(atlas), light_scene_hash(state))
    return h.hexdigest()


# ----------------------------------------------------------------------------- store

def _dir(kind, key):
    return DIR / kind / key


def get_unwrap(key):
    if not ENABLED:
        return None
    f = _dir("unwrap", key) / "uv2.npz"
    return dict(np.load(f)) if f.exists() else None


def put_unwrap(key, atlas):
    if not ENABLED:
        return
    d = _dir("unwrap", key); d.mkdir(parents=True, exist_ok=True)
    arrs = {o.name: _arr(o.data.uv_layers[C.LM_UV].data, "uv", len(o.data.loops), k=2) for o in C.objects_in_atlas(atlas)}
    np.savez_compressed(d / "uv2.npz", **arrs)


def apply_unwrap(arrs, atlas):
    objs = C.objects_in_atlas(atlas)
    if sorted(o.name for o in objs) != sorted(arrs):
        return False
    for o in objs:
        me = o.data
        if len(arrs[o.name]) != 2 * len(me.loops):
            return False
    for o in objs:
        me = o.data
        if C.LM_UV not in me.uv_layers:
            me.uv_layers.new(name=C.LM_UV)
        me.uv_layers[C.LM_UV].data.foreach_set("uv", arrs[o.name])
        me.uv_layers.active = me.uv_layers[C.LM_UV]
        me.update()
    return True


def get_bake(key, atlas, state, out_dir):
    """Copy a cached master into out_dir; returns the BakeResult dict (paths rewritten) or None."""
    if not ENABLED:
        return None
    d = _dir("bake", key)
    meta = d / f"{atlas}.{state}.json"
    if not meta.exists():
        return None
    out_dir = Path(out_dir); out_dir.mkdir(parents=True, exist_ok=True)
    r = json.loads(meta.read_text())
    for kind, suffix in (("npz", ".npz"), ("exr", ".exr"), ("raw_exr", ".raw.exr")):
        src = d / f"{atlas}.{state}{suffix}"
        if src.exists():
            dst = out_dir / src.name
            shutil.copy2(src, dst)
            r[kind] = str(dst)
    (out_dir / meta.name).write_text(json.dumps(r, indent=1))
    return r


def put_bake(key, result):
    if not ENABLED:
        return
    d = _dir("bake", key); d.mkdir(parents=True, exist_ok=True)
    r = result.as_dict()
    for kind in ("npz", "exr", "raw_exr"):
        p = Path(r[kind])
        if p.exists():
            shutil.copy2(p, d / p.name)
    (d / f"{result.atlas}.{result.state}.json").write_text(json.dumps(r, indent=1))


def scene_dir(key):
    return _dir("scene", key)


def prune(kind, keep=6):
    """Keep the newest `keep` entries of a kind."""
    base = DIR / kind
    if not base.exists():
        return
    ents = sorted((p for p in base.iterdir() if p.is_dir()), key=lambda p: p.stat().st_mtime, reverse=True)
    for p in ents[keep:]:
        shutil.rmtree(p, ignore_errors=True)
