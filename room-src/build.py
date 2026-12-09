"""Build the room: geometry, checks, base-colour textures, light-map UVs, Cycles bakes for both
light states, web encoding, glb, cameras, loader still and reflection panoramas.

    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/build.py -- [options]

Whichever Blender starts it, the build runs in ROOM_BLENDER if that is set, else in the official
build at .work/tools/blender-5.2.2-linux-x64/blender (OptiX/CUDA), else in /usr/bin/blender (CPU)
(lib.common.run_in_preferred_blender). A GPU bake that fails (out of memory on the 4 GB card)
is retried with 512 px tiles, then on CPU, for that atlas only.
The CALLER takes the lock (every Cycles bake/render must run under it; this script never calls
flock itself). Options:
    --only shell|furniture|props|dressing|<prop_id>   re-bake only that part's atlas (the others
                                  keep their light maps from the last build; geometry and UV2 are
                                  deterministic, so their maps still fit). Default: everything.
    --no-bake                     build, check, unwrap and export; no light-map bake
    --size 1024|2048              light-map atlas size for 'on' (default 2048; see --off-size)
    --samples N                   bake samples, every texel (default 2048 on a GPU, 256 on CPU)
    --states on,off               light states to bake (default on,off)
    --off-size N                  bake the 'off' state at N px (default: the atlas size on a GPU,
                                  half of it on CPU; the same UV2 layout, so the engine samples
                                  it the same way)
    --still                       Cycles loader still from home -> public/room/still.jpg + .avif
    --env                         reflection panoramas -> public/room/tex/env.<state>.jpg
    --fast                        quick look: 1024 px atlases, 32 samples, quarter-size still
    --preview <name>              light tuning: build, then only a 960x540 Cycles still from home in
                                  both states -> .work/build/preview_<name>_<state>.png (no bake/export)
    --out DIR                     write the web asset set (gl/, bake/, tex/, still.*) into DIR instead
                                  of public/room/ (look pass 6: build to a staging folder, verify,
                                  then copy the whole set over in one step; the live page never sees
                                  a half-written set). With --only or --no-bake, DIR must already
                                  hold the last full set (the other atlases and the manifest)
    --no-cache                    ignore and do not write .work/cache (look pass 8, lib/cache.py): by default
                                  an unchanged scene is reloaded, unchanged atlases are not unwrapped again and
                                  an atlas/state whose light inputs are unchanged is not baked again
    --atlases shell,furniture     bake only these atlases (the others must already be in --out)
    --samples N / --adaptive T / --adaptive-min N
                                  bake samples (default per device, DEFAULT_SPP: 512 on METAL, 2048 on
                                  OPTIX/CUDA/HIP, 256 on CPU); optional adaptive sampling (off by default)
    --lm-quality Q                AVIF quality of the light maps (default LM_QUALITY, 84)
    --shots DIR                   after the build, baked-viewport walker renders (tools/shots.py) into DIR
Outputs: public/room/gl/room.glb, gl/cameras.json, gl/collision.json, bake/<atlas>.<state>.avif, bake/manifest.json,
tex/sky.jpg, tex/env.*.jpg, still.jpg/.avif; intermediates in .work/build/ and .work/bake/.
Exit code 0 only if every check printed PASS.
"""
from __future__ import annotations

import importlib
import json
import re
import math
import os
import shutil
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import camera as CAM  # noqa: E402
import furniture  # noqa: E402
import layout as LY  # noqa: E402
import lights  # noqa: E402
import room  # noqa: E402
from lib import bake as B  # noqa: E402
from lib import cache as CA  # noqa: E402
from lib import checks as K  # noqa: E402
from lib import common as C  # noqa: E402
from lib import export as E  # noqa: E402
from lib import lmcodec  # noqa: E402
from lib import prop as PR  # noqa: E402
from lib import surfaces as S  # noqa: E402

if __name__ == "__main__":
    C.run_in_preferred_blender()   # ROOM_BLENDER, else the official GPU build, else /usr/bin/blender

BUILD = C.WORK / "build"
PUB = C.PUBLIC_ROOM
ATLASES = ("shell", "furniture", "props")
REMOVED = ("certificate",)
# look pass 8: AVIF quality of the light maps. 90 (lmcodec's default) put the lamp-on maps at 1.63 MB
# with the closed shell and the near-side furniture; 84 gives 1.31 MB for +0.1-0.2 display codes of
# mean round-trip error (the codec's own error is ~2)
LM_QUALITY = 84
GLB_BUDGET = 4608 * 1024          # look pass 9: 4 MiB (6.6 MB in look 8; WebP textures, trimmed attributes). Look pass 11: raised to 4.5 MiB on purpose for the owner's four changes (sleeping dog scan, CRT, brick kaiju, side-wall shelf)
SHELL_PROPS = {"window": "window__glass"}
TIMES = {}
SUB = {}         # build-stage breakdown (look pass 8)


def _args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = dict(only=None, bake=True, size=2048, samples=None, states=["on", "off"], still=False, env=False, fast=False,
             preview=None, off_size=None, out=None, no_cache=False, atlases=None, shots=None, adaptive=None,
             adaptive_min=0, lm_quality=LM_QUALITY, keys_only=False)
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--only":
            a["only"] = argv[i + 1]; i += 1
        elif k == "--no-bake":
            a["bake"] = False
        elif k == "--size":
            a["size"] = int(argv[i + 1]); i += 1
        elif k == "--samples":
            a["samples"] = int(argv[i + 1]); i += 1
        elif k == "--states":
            a["states"] = [s for s in argv[i + 1].split(",") if s]; i += 1
        elif k == "--still":
            a["still"] = True
        elif k == "--env":
            a["env"] = True
        elif k == "--fast":
            a["fast"] = True
        elif k == "--off-size":
            a["off_size"] = int(argv[i + 1]); i += 1
        elif k == "--preview":
            a["preview"] = argv[i + 1]; i += 1
        elif k == "--out":
            a["out"] = argv[i + 1]; i += 1
        elif k == "--no-cache":
            a["no_cache"] = True
        elif k == "--atlases":
            a["atlases"] = [x for x in argv[i + 1].split(",") if x]; i += 1
        elif k == "--shots":
            a["shots"] = argv[i + 1]; i += 1
        elif k == "--adaptive":
            a["adaptive"] = None if argv[i + 1] == "none" else float(argv[i + 1]); i += 1
        elif k == "--keys-only":
            a["keys_only"] = True
        elif k == "--lm-quality":
            a["lm_quality"] = int(argv[i + 1]); i += 1
        elif k == "--adaptive-min":
            a["adaptive_min"] = int(argv[i + 1]); i += 1
        else:
            raise SystemExit(f"unknown option {k}")
        i += 1
    if a["fast"]:
        a["size"], a["samples"] = 1024, a["samples"] or 32
    return a


@contextmanager
def timed(name):
    t0 = time.time()
    yield
    TIMES[name] = round(time.time() - t0, 1)
    C.log(f"time {name}: {TIMES[name]}s")


def prop_ids():
    return sorted(p.stem for p in (HERE / "props").glob("*.py") if p.stem not in ("dressing", "__init__"))


# ----------------------------------------------------------------------------- build

def build_scene():
    objs = {}
    home_pos = CAM.HOME["position"]
    t = time.time()
    shell = room.build(home_pos)
    sky_plane = shell.pop("sky_plane")
    objs["shell"] = shell
    SUB["shell"] = round(time.time() - t, 1); t = time.time()
    objs["furniture"] = furniture.build()
    SUB["furniture"] = round(time.time() - t, 1)
    props = {}
    for pid in prop_ids():
        t = time.time()
        mod = importlib.import_module(f"props.{pid}")
        built = mod.build()
        PR.check(built, mod.SPEC, pid)
        PR.place(built, **LY.PROPS[pid])
        PR.check_placed(built, pid)
        props[pid] = built
        SUB[f"prop {pid}"] = round(time.time() - t, 2)
    objs["props"] = props
    t = time.time()
    dmod = importlib.import_module("props.dressing")
    objs["dressing"] = dmod.build()
    SUB["dressing"] = round(time.time() - t, 1); t = time.time()
    # look pass 8: imported models (lib/imported.py): the layout.IMPORTS hook, then the near side
    # of the room (near_side.py: prepared CC0 models, `near_` names)
    from lib import imported as IM
    objs["imports"] = IM.import_all(getattr(LY, "IMPORTS", []))
    near = None
    if (HERE / "near_side.py").exists() and not os.environ.get("ROOM_NO_NEAR"):
        import near_side as near
        objs["near_side"] = near.build()
        near.report()
    SUB["imports"] = round(time.time() - t, 1); t = time.time()
    # faces touching other geometry (prop bottoms, backs on walls, the floor under the rug) bake
    # black and nobody sees them: remove them before unwrapping
    removed = PR.remove_buried_faces([o for o in bpy.context.scene.objects if o.get("atlas")],
                                     refine=float(os.environ.get("ROOM_REFINE", "0.02")))
    SUB["buried faces"] = round(time.time() - t, 1)
    if near is not None:
        near.check()
    K.check_value("geometry[buried]", True, f"{sum(removed.values())} hidden contact faces removed from {len(removed)} objects")
    props_t = sum(v for k, v in SUB.items() if k.startswith("prop "))
    slow = sorted(((v, k) for k, v in SUB.items() if k.startswith("prop ")), reverse=True)[:4]
    C.log("build stage: " + ", ".join(f"{k} {v}s" for k, v in SUB.items() if not k.startswith("prop "))
          + f", props {props_t:.1f}s (slowest {', '.join(f'{k[5:]} {v}s' for v, k in slow)})")
    return objs, sky_plane


def build_lights():
    """Look pass 8: the bake lights come after the geometry (they never change it, and the buried-
    face pass ignores them), so a cached scene can take a re-tuned rig without rebuilding."""
    t = time.time()
    lamp = importlib.import_module("props.lamp")
    out = lights.build(lamp.rig())
    SUB["lights"] = round(time.time() - t, 1)
    return out


def manifest_ids():
    """Prop ids of the viewer's manifest, minus REMOVED. Look pass 9: the manifest now lives in
    site/lib/room/manifest.ts (src/room/ is the old copy)."""
    import re
    mpath = next(p for p in (C.ROOT / "site" / "lib" / "room" / "manifest.ts", C.ROOT / "src" / "room" / "manifest.ts")
                 if p.exists())
    src = mpath.read_text()
    body = src[src.index("export const manifest"):]
    body = body[:body.index("\n};")]
    ids = re.findall(r"^\s{2}([a-z0-9_]+):", body, re.M)
    # look pass 7: props the owner removed; the engine agent drops them from the manifest on its side
    return [i for i in ids if i not in REMOVED]


def check_manifest_ids(props):
    """Every manifest prop id has a built, tagged main object."""
    ids = manifest_ids()
    # look pass 7: props that are part of the shell (id -> the tagged node), not a props/<id>.py module
    shell = {i: n for i, n in SHELL_PROPS.items() if i in ids}
    missing = [i for i in ids if i not in shell and (i not in props or bpy.data.objects.get(i) is None
                                                      or bpy.data.objects[i].get("prop") != i)]
    missing += [i for i, n in shell.items() if bpy.data.objects.get(n) is None or bpy.data.objects[n].get("prop") != i]
    K.check_value("manifest[ids]", not missing, f"{len(ids)} manifest ids, all built and tagged" if not missing else f"missing {missing}")
    return ids


def check_glb_props(ids, glb, cameras):
    """Look pass 9: every manifest prop id is in the exported glb as a node with a `prop` extra and a
    mesh at or below it (the viewer picks by walking up from a mesh to the extra), and has a frame in
    cameras.json (the zone frames stand in for the book ids)."""
    g = E.read_glb_json(glb)
    nodes = g["nodes"]
    pickable = set()

    def walk(i, inherited):
        n = nodes[i]
        own = (n.get("extras") or {}).get("prop")
        prop = own or inherited
        found = {prop} if (prop and "mesh" in n) else set()
        for c in n.get("children", []):
            found |= walk(c, prop)
        if own:
            tagged.add(own)
            if found:
                pickable.update({own} & found)
        return found

    tagged = set()
    for sc in g.get("scenes", [{"nodes": list(range(len(nodes)))}]):
        for r in sc["nodes"]:
            walk(r, None)
    missing = [i for i in ids if i not in tagged or i not in pickable]
    nameless = [i for i in ids if i not in cameras["frames"]]
    K.check_value("glb[props]", not missing and not nameless,
                  f"all {len(ids)} manifest props are in the glb with a `prop` extra and a mesh, and have a camera frame"
                  if not (missing or nameless) else f"not in the glb (no extra or no mesh): {missing}; no frame: {nameless}")


def check_glb_uv0(glb):
    """Look pass 10: meshes the viewer textures at runtime (live / screen / mat extras, the sky
    backdrop) keep TEXCOORD_0, with real (not all-zero) UVs in the scene they were exported from."""
    g = E.read_glb_json(glb)
    need = []
    for n in g["nodes"]:
        if "mesh" not in n:
            continue
        ex = n.get("extras") or {}
        if ex.get("live") or ex.get("screen") or ex.get("mat") or n.get("name") == "sky_backdrop":
            need.append((n.get("name"), g["meshes"][n["mesh"]]))
    lost = [nm for nm, m in need if not all("TEXCOORD_0" in p["attributes"] for p in m["primitives"])]
    flat = []
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and (o.get("screen") or o.name == "sky_backdrop") and C.UV0 in o.data.uv_layers:
            a = np.empty(len(o.data.uv_layers[C.UV0].data) * 2, np.float32)
            o.data.uv_layers[C.UV0].data.foreach_get("uv", a)
            if not a.any() or (a.max() - a.min()) < 1e-4:
                flat.append(o.name)
    scr = [nm for nm, _m in need if nm in ("sky_backdrop", "monitor_screen", "laptop_screen", "phone_screen", "tv_screen",
                                           "wall_screen_display", "reaction_timer_lcd")]
    missing = sorted({"sky_backdrop", "monitor_screen", "laptop_screen", "phone_screen", "tv_screen", "wall_screen_display",
                      "reaction_timer_lcd"} - set(scr))
    K.check_value("glb[uv0]", not lost and not flat and not missing,
                  f"TEXCOORD_0 kept with non-degenerate UVs on all {len(need)} live/screen meshes incl. the sky and 6 screens"
                  if not (lost or flat or missing) else f"lost UV0: {lost}; degenerate UVs: {flat}; not found: {missing}")


def check_contract_parts():
    want = {"clock__hour": "EMPTY", "clock__minute": "EMPTY", "clock__second": "EMPTY", "lamp__bulb": "MESH",
            "lamp__shade": "MESH", "reaction_timer__led": "MESH", "reaction_timer__button": "EMPTY", "drawer": "MESH",
            "basketball": "EMPTY", "tv": "MESH", "tv_screen": "MESH", "tv__reach_origin": "EMPTY",
            "window__glass": "MESH"}
    from lib import prints as PRN
    for bk in PRN.BOOKS:
        want.update({f"book__{bk['slug']}": "EMPTY", f"book__{bk['slug']}__body": "MESH",
                     f"book__{bk['slug']}__cover": "EMPTY", f"book__{bk['slug']}__cover_mesh": "MESH"})
    K.check_value("contract[books]", len(PRN.BOOKS) == 11 and "certificate" not in bpy.data.objects,
                  f"{len(PRN.BOOKS)} project books, no certificate")
    bad = [f"{n} ({t})" for n, t in want.items() if (bpy.data.objects.get(n) is None or bpy.data.objects[n].type != t)]
    screens = sorted(o["screen"] for o in bpy.context.scene.objects if o.get("screen"))
    want_s = sorted(["monitor", "laptop", "wall_screen", "phone", "tv", "timer_lcd"])
    ok = not bad and screens == want_s
    K.check_value("contract[parts]", ok, f"named parts present, screens {screens}" if ok else f"bad parts {bad}, screens {screens}")


def contract_nodes():
    """Look pass 7: the named nodes the engine animates, written beside the frames in
    cameras.json (glTF axes: +Y up; positions in metres, room coordinates)."""
    from lib import prints as PRN
    C.sync()
    books = []
    for i, bk in enumerate(PRN.BOOKS):
        o = bpy.data.objects[f"book__{bk['slug']}"]
        h = bpy.data.objects[f"book__{bk['slug']}__cover"]
        books.append(dict(index=i, slug=bk["slug"], node=o.name, body=o.name + "__body", cover=h.name,
                          cover_mesh=h.name + "_mesh", title=bk["title"], context=bk["context"],
                          thickness=bk["t"], height=bk["h"], depth=bk["d"], lean_deg=bk.get("lean", 0.0),
                          cloth="#%02x%02x%02x" % tuple(bk["cloth"]),
                          position=E.to_gltf(o.matrix_world.translation),
                          hinge=E.to_gltf(h.matrix_world.translation)))
    r = bpy.data.objects["tv__reach_origin"]
    out_dir = r.matrix_world.to_3x3() @ __import__("mathutils").Vector((0, -1, 0))
    return {"books": books,
            "nodes": {"window": dict(glass="window__glass", prop="window", frame="window"),
                      "tv": dict(body="tv", screen="tv_screen", reach_origin="tv__reach_origin",
                                 reach_position=E.to_gltf(r.matrix_world.translation),
                                 reach_forward=E.to_gltf(out_dir))}}



# ----------------------------------------------------------------------------- walker (look pass 8)

def write_collision():
    """gl/collision.json from the built meshes (lib.walk), plus the near-side footprints a module
    may add (layout or near_side FOOTPRINTS: [(id, (x0, y0), (x1, y1), top)] in room axes)."""
    from lib import walk as WK
    boxes = WK.blender_boxes()
    known = {b[0] for b in boxes}
    for mod_name in ("near_side",):
        try:
            mod = importlib.import_module(mod_name)
        except ImportError:
            continue
        for fp in getattr(mod, "FOOTPRINTS", ()):
            if isinstance(fp, dict):
                fp = (fp["id"], (fp["x"][0], fp["y"][0]), (fp["x"][1], fp["y"][1]), fp["top"])
            if fp[0] not in known:
                boxes.append(tuple(fp))
    data = WK.collision(LY.ROOM, boxes)
    path = C.GL_DIR / "collision.json"
    path.write_text(json.dumps(data, indent=1) + "\n")
    C.log(f"collision.json: {len(boxes)} boxes ({', '.join(b[0] for b in boxes)})")
    return boxes


def check_walkable(boxes):
    """Look pass 8: from a 20 cm grid of eye positions on the open floor (1.58 m and 1.10 m), 320
    directions each, no ray may reach the void or a bounce-only surface."""
    from lib import walk as WK
    t0 = time.time()
    n, bad = WK.check_walkable(LY.ROOM, boxes, CAM._cast)
    pts = len(WK.walk_points(LY.ROOM, boxes))
    K.check_value("walk[rays]", not bad, f"{n} rays from {pts} eye positions x 2 heights ({time.time() - t0:.0f}s): "
                  + ("none reach the void or a bounce-only surface" if not bad else f"{len(bad)} bad, e.g. {bad[:4]}"))
    occupied = [((x0, y0), (x1, y1)) for _id, (x0, y0), (x1, y1), _t in boxes]
    occupied += [LY.DOOR_SWING] if hasattr(LY, "DOOR_SWING") else []
    rug = bpy.data.objects.get("rug")
    if rug is not None:
        from lib import walk as _W
        lo_hi = _W._bbox(["rug"])
        if lo_hi:
            occupied.append(((lo_hi[0].x, lo_hi[0].y), (lo_hi[1].x, lo_hi[1].y)))
    rects = WK.free_rects(LY.ROOM, occupied)
    C.log("free floor rectangles (room axes, metres; clear of furniture, the rug and the door swing): "
          + "; ".join(f"x {a[0]:.2f}-{b[0]:.2f} y {a[1]:.2f}-{b[1]:.2f}" for a, b in rects))
    return rects


# ----------------------------------------------------------------------------- states

def _principled(m):
    if m is None or m.node_tree is None:
        return None
    return next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


@contextmanager
def light_state(state):
    undo = []
    try:
        for o in bpy.context.scene.objects:
            st = o.get("states")
            if st is None:
                continue
            on = state in str(st).split(",")
            if o.type == "LIGHT":
                undo.append((o, "hide_render", o.hide_render))
                o.hide_render = not on
            elif o.type == "MESH" and not on:
                for m in o.data.materials:
                    p = _principled(m)
                    if p is not None:
                        sock = p.inputs["Emission Strength"]
                        undo.append((sock, "default_value", sock.default_value))
                        sock.default_value = 0.0
        yield
    finally:
        for owner, attr, v in reversed(undo):
            setattr(owner, attr, v)


# ----------------------------------------------------------------------------- export prep

@contextmanager
def export_prep(sky):
    """Sky gets its flat export material (the engine draws tex/sky.jpg on it); untextured meshes
    get UV0 zeroed (nothing samples it; it compresses to nothing)."""
    keep = list(sky.data.materials)
    sky.data.materials.clear()
    sky.data.materials.append(room.export_material_for_sky(sky))
    swapped = []
    for m in bpy.data.materials:
        orig = bpy.data.images.get(m.get("export_image", "")) if m.get("export_image") else None
        if orig is None or m.node_tree is None:
            continue
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image is not None and n.image.name.endswith("__lin"):
                swapped.append((n, n.image))
                n.image = orig
    zeroed = []
    for o in bpy.context.scene.objects:
        if o.type != "MESH" or o.get("screen") or o.name == "sky_backdrop" or o.get("no_export"):
            continue
        textured = any(m and m.node_tree and any(n.type == "TEX_IMAGE" for n in m.node_tree.nodes) for m in o.data.materials)
        if textured or C.UV0 not in o.data.uv_layers:
            continue
        uv = o.data.uv_layers[C.UV0].data
        old = np.empty(len(uv) * 2, np.float32)
        uv.foreach_get("uv", old)
        uv.foreach_set("uv", np.zeros_like(old))
        zeroed.append((o, old))
    try:
        yield
    finally:
        sky.data.materials.clear()
        for m in keep:
            sky.data.materials.append(m)
        for o, old in zeroed:
            o.data.uv_layers[C.UV0].data.foreach_set("uv", old)
        for n, img in swapped:
            n.image = img


# ----------------------------------------------------------------------------- images

def _pil(code, *args):
    p = subprocess.run([C.helper_python(), "-P", "-c", code, *map(str, args)], capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(p.stderr[-1500:])
    return p.stdout.strip()


def write_sky():
    """The padded sky texture (room.sky_texture: the photo plus its soft surround) as the engine's
    tex/sky.jpg; the backdrop's UV0 maps onto exactly this image."""
    dst = PUB / "tex" / "sky.jpg"
    dst.parent.mkdir(parents=True, exist_ok=True)
    src, img, size, ph = room.sky_texture()
    shutil.copy(src, dst)
    C.log(f"sky.jpg {size} (photo {ph} px tall inside a soft band), {dst.stat().st_size / 1024:.0f} KiB")
    return dst


def write_still(png, avif=True):
    jpg = PUB / "still.jpg"
    _pil("import sys; from PIL import Image\nim = Image.open(sys.argv[1]).convert('RGB')\n"
         "im.save(sys.argv[2], quality=88, optimize=True, progressive=True)\n"
         "try:\n im.save(sys.argv[3], quality=70)\nexcept Exception as e: print('avif failed', e)",
         png, jpg, PUB / "still.avif")
    C.log(f"still.jpg {jpg.stat().st_size / 1024:.0f} KiB" + (f", still.avif {(PUB / 'still.avif').stat().st_size / 1024:.0f} KiB"
                                                             if (PUB / "still.avif").exists() else ""))


# The panorama's viewpoint (room coordinates). Look pass 5: it was (1.15, 0.65, 1.15), 0.5 m from the
# lamp just above the desk, so the lower half of the panorama was the lamp-lit desk top at the clamp;
# every desk edge and leg face seen from above mirrored it as a gold band. Above the corner of the
# L, 1.4 m up, the lower half is floor and rug and the lamp pool a small patch at the edge
ENV_AT = (1.40, 1.25, 1.40)


def render_env(state, size=(1024, 512), samples=64):
    """Equirect panorama from ENV_AT (above the corner of the bench), laid out for three.js
    (EquirectangularReflectionMapping: image centre = glTF +X, u toward +Z, top = up). Linear
    radiance x 1, clamped, sRGB-encoded."""
    s = bpy.context.scene
    cd = bpy.data.cameras.new(f"env_{state}")
    cd.type = "PANO"
    try:
        cd.panorama_type = "EQUIRECTANGULAR"
    except (AttributeError, TypeError):
        cd.cycles.panorama_type = "EQUIRECTANGULAR"
    cam = bpy.data.objects.new(f"env_{state}", cd)
    s.collection.objects.link(cam)
    cam.location = ENV_AT
    cam.rotation_euler = (math.radians(90), 0, math.radians(-90))
    # look pass 5 (review defect 5, the gold band): the unexported ceiling carries the lamp's
    # bounce (lights.lamp_ceiling) and in the panorama it was a saturated yellow sky at the clamp;
    # every leg, rail and desk edge seen at a grazing angle mirrored it. The browser has no ceiling
    # to see, so the panorama leaves it out of its camera rays (it still bounces light)
    hide = [o for o in (bpy.data.objects.get("bounce_ceiling"), bpy.data.objects.get("ceiling")) if o is not None]
    keep = [(o, o.visible_camera) for o in hide]
    for o in hide:
        o.visible_camera = False
    try:
        with light_state(state):
            res = B.render_still(cam, BUILD / f"env.{state}", size[0], size[1], samples)
    finally:
        for o, v in keep:
            o.visible_camera = v
    rgb = np.flipud(B._load_exr(res["exr"]))
    enc = (lmcodec.srgb_oetf(np.clip(rgb, 0, 1)) * 255 + 0.5).astype(np.uint8)
    png = BUILD / f"env.{state}.lin.png"
    B._write_png8(enc, png)
    dst = PUB / "tex" / f"env.{state}.jpg"
    _pil("import sys; from PIL import Image\nImage.open(sys.argv[1]).convert('RGB').save(sys.argv[2], quality=85)", png, dst)
    bpy.data.objects.remove(cam)
    C.log(f"env.{state}.jpg {dst.stat().st_size / 1024:.0f} KiB ({res['seconds']}s)")
    return dst


# ----------------------------------------------------------------------------- main

# samples by Cycles device: (bake per texel, loader still, env panoramas). Look pass 8 (README "Bake
# speed"): on METAL 512 bake samples are within 1.4x of the noise floor between two 2048-sample
# bakes (shell.on mean 1.43 vs 1.06 display codes, props.on 3.44 vs 2.46) and indistinguishable by
# eye in the rendered frames; 4x faster. The still at 256 matches the 1024-sample still as well as
# 512 does (SSIM 0.995). --samples overrides the bake count
DEFAULT_SPP = {"OPTIX": (2048, 1024, 512), "CUDA": (2048, 1024, 512), "HIP": (2048, 1024, 512),
               "METAL": (512, 256, 128), "CPU": (256, 192, 96)}
DEFAULT_ADAPTIVE = {}       # device -> (threshold, min samples); absent = every texel gets every sample


def _samples(a, device):
    gpu = device != "CPU"
    bake_spp, still_spp, env_spp = DEFAULT_SPP.get(device, (2048, 1024, 512) if gpu else (256, 192, 96))
    if a["samples"] is None:
        a["samples"] = bake_spp
        if a["adaptive"] is None and device in DEFAULT_ADAPTIVE:
            a["adaptive"], a["adaptive_min"] = DEFAULT_ADAPTIVE[device]
    if a["off_size"] is None:
        a["off_size"] = a["size"] if gpu else max(256, a["size"] // 2)
    if a["fast"]:
        still_spp, env_spp = 16, 24
    C.log(f"samples: bake {a['samples']} (adaptive {a['adaptive']}), still {still_spp}, env {env_spp}; off atlases "
          f"{a['off_size']} px ({device})")
    return still_spp, env_spp


def _unwrap_all(sizes):
    for at in ATLASES:
        # props are small and seen close: half the island margin (mip 1 stays clean)
        margin = max(4, sizes[at] // (512 if at == "props" else 256))
        ukey = CA.atlas_geometry_key(at, sizes[at], margin)
        hit = CA.get_unwrap(ukey)
        if hit is not None and CA.apply_unwrap(hit, at):
            sc = bpy.context.scene
            sz = dict(sc.get(B._SIZES, {})); sz[at] = sizes[at]; sc[B._SIZES] = sz
            mg = dict(sc.get(B._MARGINS, {})); mg[at] = margin; sc[B._MARGINS] = mg
            C.log(f"unwrap {at}: cached ({ukey[:10]})")
        else:
            B.unwrap_lightmap(at, sizes[at], margin_px=margin)
            CA.put_unwrap(ukey, at)
        K.check_uv2(C.objects_in_atlas(at), label=at)


def main():
    a = _args()
    t_all = time.time()
    CA.ENABLED = not a["no_cache"]
    C.log(f"build options {a}")
    if a["out"]:
        global PUB
        PUB = Path(a["out"]).resolve()
        C.PUBLIC_ROOM, C.GL_DIR, C.BAKE_DIR = PUB, PUB / "gl", PUB / "bake"
        for d in (PUB, C.GL_DIR, C.BAKE_DIR, PUB / "tex"):
            d.mkdir(parents=True, exist_ok=True)
        C.log(f"web assets go to {PUB} (not public/room)")
    BUILD.mkdir(parents=True, exist_ok=True)
    sizes = {at: a["size"] for at in ATLASES}
    skey = CA.scene_key({"size": a["size"]})
    sdir = CA.scene_dir(skey)
    if CA.ENABLED and not a["preview"] and (sdir / "meta.json").exists() and (sdir / "scene.blend").exists():
        # look pass 8: nothing the geometry comes from changed: reload the scene as it stood after
        # the light-map UVs (checks replayed from the run that made it)
        with timed("scene cache"):
            bpy.ops.wm.open_mainfile(filepath=str(sdir / "scene.blend"))
            meta = json.loads((sdir / "meta.json").read_text())
            for n, ok, d in meta["checks"]:
                K.check_value(n, ok, d + " [cached scene]")
            cams, cam_report, alb = meta["cams"], meta["cam_report"], meta["albedo"]
            CAM.write(C.GL_DIR / "cameras.json", cams)
            home_cam = bpy.data.objects["cam_home"]
            build_lights()
            write_collision()
            device = B.setup_cycles(64)
            still_spp, env_spp = _samples(a, device)
            B.setup_cycles(a["samples"])
            C.log(f"scene cache hit {skey[:10]}: geometry, cameras, albedo and UVs reused")
    else:
        with timed("build"):
            C.reset_scene()
            objs, sky_plane = build_scene()
            ids = check_manifest_ids(objs["props"])
            check_contract_parts()
        if a["preview"]:
            build_lights()
            cam = CAM.build_cameras(ids, check=False)[2]
            B.setup_cycles(32)
            for st in ("on", "off"):
                with light_state(st):
                    res = B.render_still(cam, BUILD / f"preview_{a['preview']}_{st}", 960, 540, 32)
            C.log(f"preview written ({time.time() - t_all:.0f}s)")
            sys.stdout.flush()
            os._exit(0)
        device = B.setup_cycles(64)
        still_spp, env_spp = _samples(a, device)
        with timed("cameras"):
            cams, cam_report, home_cam = CAM.build_cameras(ids)
            cams.update(contract_nodes())
            CAM.write(C.GL_DIR / "cameras.json", cams)
        with timed("albedo"):
            B.setup_cycles(a["samples"])
            alb = S.bake_all_albedo()
            K.check_value("albedo[textures]", all(Path(p).exists() for p in alb.values()) and len(alb) >= 5,
                          f"{len(alb)} base-colour textures: {sorted(alb)}")
        with timed("unwrap"):
            _unwrap_all(sizes)
        with timed("walker"):
            boxes = write_collision()
            if bpy.data.objects.get("ceiling") is not None:     # look pass 8: the closed room
                check_walkable(boxes)
        if CA.ENABLED:
            with timed("scene cache save"):
                sdir.mkdir(parents=True, exist_ok=True)
                bpy.ops.wm.save_as_mainfile(filepath=str(sdir / "scene.blend"), copy=True, compress=False)
                (sdir / "meta.json").write_text(json.dumps(dict(
                    checks=[(r.name, r.ok, r.detail) for r in K.results()], cams=cams, cam_report=cam_report,
                    albedo={k: str(v) for k, v in alb.items()}), indent=1, default=str))
                CA.prune("scene", keep=4)
                CA.prune("unwrap", keep=24)
        build_lights()
    only_atlases = None
    if a["only"]:
        o = a["only"]
        only_atlases = [{"shell": "shell", "furniture": "furniture", "dressing": "furniture", "props": "props"}.get(o, "props")]
    if a["atlases"]:
        only_atlases = a["atlases"]
    entries = []
    bake_times = {}
    if a["bake"]:
        opts = dict(samples=a["samples"], adaptive=a["adaptive"], adaptive_min=a["adaptive_min"], denoise=True, stitch=True)
        for at in ATLASES:
            if only_atlases and at not in only_atlases:
                continue
            for st in a["states"]:
                sc = bpy.context.scene
                keep_s, keep_m = dict(sc[B._SIZES]), dict(sc[B._MARGINS])
                if st == "off":
                    osz = a["off_size"] or max(256, a["size"] // 2)
                    f = osz / sizes[at]
                    sz, mg = dict(keep_s), dict(keep_m)
                    sz[at] = osz
                    mg[at] = max(2, int(round(keep_m[at] * f)))
                    sc[B._SIZES], sc[B._MARGINS] = sz, mg
                with timed(f"bake {at}.{st}"):
                    t0 = time.time()
                    bkey = CA.bake_key(at, st, sc[B._SIZES][at], sc[B._MARGINS][at], opts)
                    hash_s = time.time() - t0
                    if a["keys_only"]:
                        C.log(f"bake key {at}.{st}: {bkey}")
                        sc[B._SIZES], sc[B._MARGINS] = keep_s, keep_m
                        continue
                    hit = CA.get_bake(bkey, at, st, C.WORK / "bake")
                    if hit is not None:
                        import dataclasses
                        res = B.BakeResult(**{f.name: hit.get(f.name) for f in dataclasses.fields(B.BakeResult)})
                        C.log(f"bake {at}.{st}: cached ({bkey[:10]}; key {hash_s:.1f}s)")
                    else:
                        res = B.bake_lightmap(at, st, samples=a["samples"], adaptive=a["adaptive"],
                                              adaptive_min=a["adaptive_min"])
                        CA.put_bake(bkey, res)
                    K.check_texels(res, objs=C.objects_in_atlas(at))
                    K.check_seams(C.objects_in_atlas(at), res)
                    t1 = time.time()
                    entries.append(B.encode_lightmap(res, **({"quality": a["lm_quality"]} if a["lm_quality"] else {})))
                    enc_s = time.time() - t1
                sc[B._SIZES], sc[B._MARGINS] = keep_s, keep_m
                bake_times[f"{at}.{st}"] = dict(bake_s=res.bake_seconds, denoise_s=res.denoise_seconds, encode_s=round(enc_s, 1),
                                                cached=hit is not None, total_s=TIMES[f"bake {at}.{st}"])
        CA.prune("bake", keep=60)
        man = B.write_manifest(entries)
        data = json.loads(man.read_text())
        data["env"] = {st: {"url": f"../tex/env.{st}.jpg", "encoding": "srgb-linear-clamp1"} for st in ("on", "off")}
        data["sky"] = {"url": "../tex/sky.jpg", "strength": room.SKY_STRENGTH}
        man.write_text(json.dumps(data, indent=2) + "\n")
        on_bytes = sum(f["files"]["on"]["bytes"] for f in data["atlases"] if "on" in f["files"])
        K.check_value("bake[budget]", on_bytes <= 6 * 1024 * 1024, f"'on' light maps {on_bytes / 1024:.0f} KiB (budget 6144 KiB)")
    with timed("export"):
        sky = bpy.data.objects["sky_backdrop"]
        with export_prep(sky):
            rep = E.export_glb(C.GL_DIR / "room.glb")
        check_glb_props(manifest_ids(), C.GL_DIR / "room.glb", json.loads((C.GL_DIR / "cameras.json").read_text()))
        check_glb_uv0(C.GL_DIR / "room.glb")
        K.check_value("glb[contract]", not rep["problems"], f"{rep['bytes'] / 1024:.0f} KiB, {rep['meshes']} meshes, "
                      f"{rep['triangles']} tris" + (f"; {rep['problems'][:5]}" if rep["problems"] else ""))
        # look pass 8: the working float twins (`__lin`) must never ship, and the glb stays in budget
        imgs = [(im.get("name", ""), im.get("mimeType")) for im in E.read_glb_json(C.GL_DIR / "room.glb").get("images", [])]
        lin = [n for n, _m in imgs if n.endswith("__lin") or "__lin." in n]
        K.check_value("glb[budget]", rep["bytes"] <= GLB_BUDGET and not lin,
                      f"{rep['bytes'] / 1024:.0f} KiB (budget {GLB_BUDGET // 1024} KiB), {len(imgs)} images"
                      + (f"; linear working images exported: {lin}" if lin else ", all originals"))
        write_sky()
    if a["env"]:
        with timed("env"):
            for st in ("on", "off"):
                render_env(st, samples=env_spp)
    if a["still"]:
        with timed("still"):
            w, h = (500, 281) if a["fast"] else (2000, 1125)
            with light_state("on"):
                res = B.render_still(home_cam, BUILD / "still", w, h, still_spp)
            write_still(res["png"])
            shutil.copy(res["png"], BUILD / "still_cycles.png")
    with timed("save blend"):
        C.save_blend(BUILD / "room.blend")
    if a["shots"]:
        with timed("shots"):
            env = dict(os.environ, ROOM_BLENDER_CHILD="1")
            subprocess.run([bpy.app.binary_path, "-b", "--factory-startup", "-P", str(HERE / "tools" / "shots.py"), "--",
                            "--blend", str(BUILD / "room.blend"), "--bake-dir", str(C.WORK / "bake"), "--out", a["shots"],
                            "--state", ",".join(a["states"]),
                            "--frames-json", str(C.GL_DIR / "cameras.json")], env=env, check=False)
    TIMES["total"] = round(time.time() - t_all, 1)
    (BUILD / "build_report.json").write_text(json.dumps(dict(options=a, times=TIMES, build_stage=SUB, bake=bake_times,
                                                              cameras=cam_report, albedo=alb), indent=1, default=str))
    C.log("timings: " + ", ".join(f"{k} {v}s" for k, v in TIMES.items()))
    ok = K.summary()
    sys.stdout.flush()
    os._exit(0 if ok else 1)


if __name__ == "__main__":
    main()
