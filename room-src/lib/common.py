"""Scene, geometry and tagging helpers for room-src scripts (Blender 5.2.2, run headless).

Conventions (plan/contract.md):
  * Metres, Blender Z-up. Room origin = floor level at the inner corner of the back (window)
    wall and the left wall. +X along the back wall, +Y into the room, +Z up.
  * Every helper bakes rotation and size into the mesh, so objects come out with
    rotation 0 and scale 1 (checks.check_transforms passes). Location is the anchor point.
  * UV0 ("uv0", glTF TEXCOORD_0) is a metric box projection: 1 UV unit = 1 m.
    UV1 ("lightmap", TEXCOORD_1) is made by bake.unwrap_lightmap.
  * `rot_deg` is Euler XYZ in DEGREES.

Public API
  reset_scene()                                   -> Scene
  box(name, size, at, *, anchor, rot_deg, bevel, bevel_segments, mat)        -> Object
  cylinder(name, radius, height, at, *, radius_top, segments, caps, wall,
           anchor, rot_deg, smooth, mat)                                       -> Object
  cut(obj, *cutters)                              boolean difference, applied; cutters deleted
  delete_faces(obj, *dirs, within=None)           drop faces facing '+x' '-x' '+y' '-y' '+z' '-z'
  join(objs, name, *, weld=0.0)                   -> Object (weld=1e-4 merges vertices where parts meet)
  apply_transforms(*objs)                         bake rotation/scale into the mesh
  sync()                                          update matrix_world (new objects read identity until then)
  tag(obj, *, prop, atlas, live, screen, states, lm_density) -> Object
  light(name, kind, at, *, power, kelvin, radius, size, rot_deg, states)  -> Object (not exported)
  camera(name, at, target, *, fov_deg)            -> Object (vertical FOV, three.js style)
  objects_in_atlas(atlas)                         -> list[Object]
  lightmap_seams(obj)                             UV2 seams the light must cross smoothly
  save_blend(path)
  log(*msg)
"""
from __future__ import annotations

import math
import re
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".work"
PUBLIC_ROOM = ROOT / "public" / "room"
GL_DIR = PUBLIC_ROOM / "gl"
BAKE_DIR = PUBLIC_ROOM / "bake"

UV0 = "uv0"            # glTF TEXCOORD_0, material UV
LM_UV = "lightmap"     # glTF TEXCOORD_1, light-map UV

# custom properties that are exported as glTF extras (contract) - everything else is stripped
EXTRAS_KEYS = ("prop", "atlas", "live", "screen", "states")
_ID_RE = re.compile(r"^[a-z0-9_]+$")
_ANCHORS = ("bottom", "top", "center", "min")


def log(*msg):
    print("[room]", *msg, flush=True)


# ----------------------------------------------------------------------------- which Blender

# The one setting for which Blender runs the build: ROOM_BLENDER=<path> if set, else the official
# 5.2.2 build in .work/tools (OptiX/CUDA kernels, working OCIO), else Fedora's /usr/bin/blender
# (CPU only). ROOM_BLENDER=/usr/bin/blender forces the CPU build.
OFFICIAL_BLENDER = ROOT / ".work" / "tools" / "blender-5.2.2-linux-x64" / "blender"
MAC_BLENDER = Path("/Applications/Blender.app/Contents/MacOS/Blender")
SYSTEM_BLENDER = Path("/usr/bin/blender")


def preferred_blender() -> Path:
    import os
    env = os.environ.get("ROOM_BLENDER")
    if env:
        return Path(env)
    if OFFICIAL_BLENDER.is_file() and os.access(OFFICIAL_BLENDER, os.X_OK):
        return OFFICIAL_BLENDER
    if MAC_BLENDER.is_file():           # macOS: the app bundle (Cycles on METAL)
        return MAC_BLENDER
    return SYSTEM_BLENDER


def helper_python() -> str:
    """The interpreter for the image helpers that need Pillow (with AVIF), numpy and
    scikit-image, which Blender's own Python lacks: ROOM_PYTHON if set, else .work/venv (made with
    any Python >= 3.11; `-P` is passed), else /usr/bin/python3, else python3 on PATH."""
    import os
    import shutil
    env = os.environ.get("ROOM_PYTHON")
    if env:
        return env
    for p in (ROOT / ".work" / "venv" / "bin" / "python", Path("/usr/bin/python3")):
        if p.exists():
            return str(p)
    p = shutil.which("python3")
    if p:
        return p
    raise RuntimeError("no helper python3 with Pillow found: set ROOM_PYTHON or create .work/venv (README)")


def run_in_preferred_blender():
    """Call first thing in an entry script (build.py, turntable.run). If this process is not the
    preferred Blender, run the same script with the same arguments there (factory settings,
    headless) and exit with its code. The caller's flock stays held: this process waits."""
    import os
    import subprocess
    import sys
    if os.environ.get("ROOM_BLENDER_CHILD"):
        return
    want = preferred_blender()
    here = Path(bpy.app.binary_path).resolve()
    if not want.is_file():
        log(f"WARNING: ROOM_BLENDER {want} not found; running in {here}")
        return
    if want.resolve() == here:
        return
    argv = sys.argv
    flag = next((f for f in ("-P", "--python") if f in argv), None)
    if flag is None:
        return
    script = str(Path(argv[argv.index(flag) + 1]).resolve())
    rest = argv[argv.index("--") + 1:] if "--" in argv else []
    log(f"running under {want} (was {here}; set ROOM_BLENDER to choose)")
    env = dict(os.environ, ROOM_BLENDER_CHILD="1")
    code = subprocess.call([str(want), "-b", "--factory-startup", "-P", script, "--", *rest], env=env)
    sys.stdout.flush()
    os._exit(code)


# ----------------------------------------------------------------------------- scene

def reset_scene():
    """Empty factory scene: metric units, Cycles, no objects, a black world."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = "METRIC"
    s.unit_settings.scale_length = 1.0
    s.render.engine = "CYCLES"
    s.render.resolution_percentage = 100
    w = bpy.data.worlds.new("World")
    s.world = w
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0, 0, 0, 1)
    return s


def _link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _new_name(name):
    if name in bpy.data.objects:
        raise ValueError(f"object name {name!r} already exists; names must be unique")
    return name


# ----------------------------------------------------------------------------- mesh internals

def _box_project_uv0(me):
    """Metric box projection into the 'uv0' layer (created at index 0 if missing)."""
    if UV0 not in me.uv_layers:
        lay = me.uv_layers.new(name=UV0)
        if me.uv_layers[0].name != UV0:
            raise RuntimeError(f"{me.name}: UV0 must be the first UV layer")
    uv = me.uv_layers[UV0].data
    co = [v.co for v in me.vertices]
    for p in me.polygons:
        n = p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        sgn = 1.0 if n[ax] >= 0 else -1.0
        for li in p.loop_indices:
            c = co[me.loops[li].vertex_index]
            # mirror so the projection reads the right way round from outside
            u = c[a] * (sgn if ax != 1 else -sgn)
            uv[li].uv = (u, c[b])


def _finish_mesh(me, smooth_angle_deg=30.0):
    me.update()
    _box_project_uv0(me)
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(smooth_angle_deg))
    me.validate()
    me.update()


def _anchor_offset(lo, hi, anchor):
    if anchor not in _ANCHORS:
        raise ValueError(f"anchor must be one of {_ANCHORS}")
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    if anchor == "bottom":
        return Vector((-cx, -cy, -lo.z))
    if anchor == "top":
        return Vector((-cx, -cy, -hi.z))
    if anchor == "min":
        return -lo
    return -(lo + hi) / 2


def _place(bm, at, anchor, rot_deg):
    """Rotate bm about its own origin, then shift so `anchor` of the rotated bounds is at 0."""
    if any(rot_deg):
        R = Euler([math.radians(a) for a in rot_deg], "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=R, verts=bm.verts)
    xs = [v.co for v in bm.verts]
    lo = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs)))
    hi = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
    bmesh.ops.translate(bm, vec=_anchor_offset(lo, hi, anchor), verts=bm.verts)


def _object_from_bm(name, bm, at, mat):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    _finish_mesh(me)
    ob = _link(bpy.data.objects.new(name, me))
    ob.location = Vector(at)
    if mat is not None:
        me.materials.append(mat)
    return ob


# ----------------------------------------------------------------------------- primitives

def box(name, size, at=(0, 0, 0), *, anchor="bottom", rot_deg=(0, 0, 0), bevel=0.0, bevel_segments=2, mat=None):
    """Axis-aligned box of `size` = (x, y, z) metres. `at` is where the anchor lands:
    'bottom' (centre of the bottom face, default), 'top', 'center' or 'min' (min corner).
    `bevel` > 0 rounds every edge by that many metres."""
    name = _new_name(name)
    sx, sy, sz = size
    if min(size) <= 0:
        raise ValueError(f"{name}: size must be positive, got {size}")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((sx, sy, sz)), verts=bm.verts)
    if bevel > 0:
        if bevel * 2 >= min(size):
            raise ValueError(f"{name}: bevel {bevel} too large for size {size}")
        bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=bevel, offset_type="OFFSET",
                        segments=max(1, int(bevel_segments)), profile=0.5, affect="EDGES", clamp_overlap=True)
    _place(bm, at, anchor, rot_deg)
    return _object_from_bm(name, bm, at, mat)


def cylinder(name, radius, height, at=(0, 0, 0), *, radius_top=None, segments=32, caps=(True, True), wall=0.0,
             anchor="bottom", rot_deg=(0, 0, 0), smooth=True, mat=None):
    """Cylinder (or cone frustum when radius_top differs) along +Z before rotation.
    caps=(bottom, top) chooses which ends are closed. `wall` > 0 gives the surface that
    thickness (inwards), making a closed shell, e.g. a lampshade open at the bottom.
    An open end without a wall leaves a single-sided surface: avoid that for baked
    objects, a light map has one texel for both sides."""
    name = _new_name(name)
    rt = radius if radius_top is None else radius_top
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=int(segments),
                          radius1=radius, radius2=rt, depth=height)
    bot, top = caps
    kill = [f for f in bm.faces if len(f.verts) == segments and
            ((not bot and f.normal.z < -0.99) or (not top and f.normal.z > 0.99))]
    if kill:
        bmesh.ops.delete(bm, geom=kill, context="FACES_ONLY")
    if wall > 0:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=wall)
    _place(bm, at, anchor, rot_deg)
    ob = _object_from_bm(name, bm, at, mat)
    if not smooth:
        for p in ob.data.polygons:
            p.use_smooth = False
    return ob


def cut(obj, *cutters):
    """Boolean difference (exact solver) of each cutter from obj, applied. Cutters are deleted.
    Faces created by the cut take obj's first material."""
    for i, c in enumerate(cutters):
        m = obj.modifiers.new(f"cut{i}", "BOOLEAN")
        m.operation = "DIFFERENCE"
        m.solver = "EXACT"
        m.object = c
        if hasattr(m, "material_mode"):
            m.material_mode = "INDEX"
        c.hide_render = True
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    keep_name = old.name
    bpy.data.meshes.remove(old)
    me.name = keep_name
    for c in cutters:
        cm = c.data
        bpy.data.objects.remove(c)
        if cm.users == 0:
            bpy.data.meshes.remove(cm)
    for p in me.polygons:
        p.material_index = min(p.material_index, max(0, len(me.materials) - 1))
    _finish_mesh(me)
    return obj


_DIRS = {"+x": (0, 1), "-x": (0, -1), "+y": (1, 1), "-y": (1, -1), "+z": (2, 1), "-z": (2, -1)}


def sync():
    """Bring matrix_world up to date. A new object's matrix_world stays identity until the
    view layer updates, so anything reading world positions right after creation must call this."""
    bpy.context.view_layer.update()


def delete_faces(obj, *dirs, within=None):
    """Delete faces whose world normal points along any of `dirs` ('+x', '-z', ...),
    optionally only those whose centre lies inside the world box within=((x0,y0,z0),(x1,y1,z1)).
    Use it for faces nobody sees (the floor's underside, a wall's outside, a wall top buried
    in the ceiling): they cost light-map texels and bake black. Use `within` whenever a
    direction would also catch a face that is seen (a window's lintel also faces -z)."""
    sync()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    rot = obj.matrix_world.to_3x3().normalized()
    mw = obj.matrix_world
    kill = []
    for f in bm.faces:
        if within is not None:
            c = mw @ f.calc_center_median()
            (x0, y0, z0), (x1, y1, z1) = within
            if not (x0 <= c.x <= x1 and y0 <= c.y <= y1 and z0 <= c.z <= z1):
                continue
        n = rot @ f.normal
        for d in dirs:
            ax, sg = _DIRS[d]
            if n[ax] * sg > 0.999:
                kill.append(f)
                break
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return obj


def join(objs, name, *, weld=0.0):
    """Join meshes into one object called `name` (materials are merged into slots).
    weld > 0 merges vertices closer than `weld` metres (1e-4 for parts built to meet edge to
    edge, such as two walls at a corner) and marks the new edges sharp where the faces meet at
    30 degrees or more."""
    objs = list(objs)
    if not objs:
        raise ValueError("join: nothing to join")
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    if name != ob.name:
        if name in bpy.data.objects:
            raise ValueError(f"object name {name!r} already exists")
        ob.name = name
    ob.data.name = name
    for o in bpy.context.selected_objects:
        o.select_set(False)
    if weld > 0:
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=float(weld))
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.link_faces[0].normal.angle(e.link_faces[1].normal, 0.0) >= math.radians(30.0):
                e.smooth = False
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.validate()
        ob.data.update()
    return ob


def apply_transforms(*objs):
    """Bake each object's rotation and scale into its mesh (location is kept)."""
    sync()
    for o in objs:
        loc = o.matrix_world.translation.copy()
        m = o.matrix_world.to_3x3().to_4x4()
        if o.type == "MESH":
            o.data.transform(m)
            if m.determinant() < 0:
                o.data.flip_normals()
            o.data.update()
        o.matrix_world = Matrix.Translation(loc)
    return objs


# ----------------------------------------------------------------------------- tags

def tag(obj, *, prop=None, atlas=None, live=None, screen=None, states=None, lm_density=None):
    """Set contract custom properties (exported as glTF extras).
    prop       inventory id, e.g. 'reaction_timer' (lowercase, digits, underscore)
    atlas      light-map atlas id this mesh is baked into, e.g. 'shell'
    live       True for meshes lit live or emissive at runtime (screens, LEDs, glass, bulbs)
    screen     display id; implies live
    states     light states in which this light/emitter is ON, e.g. ('on',). Untagged = always on
    lm_density light-map texel-density multiplier for this object (default 1.0; not exported)
    A mesh is either baked (atlas) or live, never both."""
    for key, val in (("prop", prop), ("atlas", atlas), ("screen", screen)):
        if val is not None and not _ID_RE.match(val):
            raise ValueError(f"{obj.name}: {key}={val!r} must match [a-z0-9_]+")
    if screen is not None:
        live = True
    if atlas is not None and (live or obj.get("live")):
        raise ValueError(f"{obj.name}: a mesh cannot be both baked (atlas) and live")
    if live and obj.get("atlas"):
        raise ValueError(f"{obj.name}: already in atlas {obj['atlas']!r}, cannot be live")
    if prop is not None:
        obj["prop"] = prop
    if atlas is not None:
        if obj.type != "MESH":
            raise ValueError(f"{obj.name}: only meshes go into an atlas")
        obj["atlas"] = atlas
    if live is not None:
        if live:
            obj["live"] = 1
        elif "live" in obj:
            del obj["live"]
    if screen is not None:
        obj["screen"] = screen
    if states is not None:
        states = (states,) if isinstance(states, str) else tuple(states)
        for st in states:
            if not _ID_RE.match(st):
                raise ValueError(f"{obj.name}: state {st!r} must match [a-z0-9_]+")
        obj["states"] = ",".join(states)
    if lm_density is not None:
        if lm_density <= 0:
            raise ValueError("lm_density must be > 0")
        obj["lm_density"] = float(lm_density)
    return obj


def objects_in_atlas(atlas):
    return sorted((o for o in bpy.context.scene.objects if o.type == "MESH" and o.get("atlas") == atlas),
                  key=lambda o: o.name)


def lightmap_seams(obj, max_normal_deg=2.0):
    """UV2 seams across which shading is continuous: at both ends of the edge, the two faces'
    corner (split) normals agree within max_normal_deg. That follows what the bake and the
    browser actually shade with (custom normals from bevel harden, sharp edges, flat faces), so
    a box's hard corner or a wall corner is not a seam to smooth over, while a cut across a flat
    floor or round a smooth cylinder is. There the baked light is physically continuous, so the
    light map must be too. Used by bake (seam stitching) and checks (seam judge). Returns a list
    of {"a": (u0, u1, face_uvs), "b": (u0, u1, face_uvs)}: 0-1 UV Vectors, both sides running
    from the same vertex, face_uvs = that face's UV corners."""
    import numpy as np
    me = obj.data
    nl = len(me.loops)
    if nl == 0 or LM_UV not in me.uv_layers:
        return []
    lv = np.empty(nl, np.int64); me.loops.foreach_get("vertex_index", lv)
    le = np.empty(nl, np.int64); me.loops.foreach_get("edge_index", le)
    np_ = len(me.polygons)
    ps = np.empty(np_, np.int64); me.polygons.foreach_get("loop_start", ps)
    pt = np.empty(np_, np.int64); me.polygons.foreach_get("loop_total", pt)
    poly_of = np.repeat(np.arange(np_), pt)
    li = np.arange(nl)
    nxt = ps[poly_of] + (li - ps[poly_of] + 1) % pt[poly_of]
    N = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get("vector", N); N = N.reshape(-1, 3)
    UV = np.empty(nl * 2, np.float32); me.uv_layers[LM_UV].data.foreach_get("uv", UV); UV = UV.reshape(-1, 2)
    ev = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get("vertices", ev); ev = ev.reshape(-1, 2)
    order = np.argsort(le, kind="stable")
    cnt = np.bincount(le, minlength=len(me.edges))
    first = np.concatenate([[0], np.cumsum(cnt)[:-1]])
    two = np.nonzero(cnt == 2)[0]
    la = order[first[two]]; lb = order[first[two] + 1]

    def side(l, e):
        fwd = lv[l] == ev[e, 0]
        a = np.where(fwd, l, nxt[l]); b = np.where(fwd, nxt[l], l)
        return a, b
    a0, a1 = side(la, two)
    b0, b1 = side(lb, two)
    cos = math.cos(math.radians(max_normal_deg))
    smooth = ((N[a0] * N[b0]).sum(1) > cos) & ((N[a1] * N[b1]).sum(1) > cos)
    seam = (np.abs(UV[a0] - UV[b0]).max(1) > 1e-6) | (np.abs(UV[a1] - UV[b1]).max(1) > 1e-6)
    out = []
    for k in np.nonzero(smooth & seam)[0]:
        sides = []
        for l0, l1, l in ((a0[k], a1[k], la[k]), (b0[k], b1[k], lb[k])):
            p = poly_of[l]
            fuv = [Vector(UV[j]) for j in range(ps[p], ps[p] + pt[p])]
            sides.append((Vector(UV[l0]), Vector(UV[l1]), fuv))
        out.append({"a": sides[0], "b": sides[1]})
    return out


# ----------------------------------------------------------------------------- lights, camera

def light(name, kind, at, *, power, kelvin=2700, radius=0.02, size=None, rot_deg=(0, 0, 0), states=None):
    """A Cycles light used only for baking (lights are not exported; nothing is lit live).
    kind: 'POINT' | 'SPOT' | 'AREA'. power in Blender watts. radius = soft-shadow radius.
    AREA lights point down -Z before rotation; size = (x, y) metres."""
    name = _new_name(name)
    ld = bpy.data.lights.new(name, kind)
    ld.energy = float(power)
    ld.use_temperature = True
    ld.temperature = float(kelvin)
    ld.color = (1, 1, 1)
    if kind == "AREA":
        sx, sy = size or (0.1, 0.1)
        ld.shape = "RECTANGLE"
        ld.size, ld.size_y = sx, sy
    else:
        ld.shadow_soft_size = radius
    ob = _link(bpy.data.objects.new(name, ld))
    ob.location = Vector(at)
    ob.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
    if states is not None:
        tag(ob, states=states)
    return ob


def camera(name, at, target, *, fov_deg=50.0):
    """Camera at `at` looking at `target`, with a VERTICAL field of view of fov_deg (what
    three.js PerspectiveCamera.fov means). The target is stored for export.camera_json."""
    name = _new_name(name)
    cd = bpy.data.cameras.new(name)
    cd.sensor_fit = "VERTICAL"
    cd.sensor_height = 24.0
    cd.lens = cd.sensor_height / (2.0 * math.tan(math.radians(fov_deg) / 2.0))
    cd.clip_start, cd.clip_end = 0.05, 100.0
    ob = _link(bpy.data.objects.new(name, cd))
    ob.location = Vector(at)
    d = Vector(target) - Vector(at)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    ob["target"] = list(target)
    bpy.context.scene.camera = ob if bpy.context.scene.camera is None else bpy.context.scene.camera
    return ob


# ----------------------------------------------------------------------------- files

def save_blend(path):
    path = Path(path)
    if str(path).startswith("/tmp"):
        raise ValueError("do not write .blend files to /tmp (RAM disk); use .work/")
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
    return path
