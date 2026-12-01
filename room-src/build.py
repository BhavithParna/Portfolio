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
Outputs: public/room/gl/room.glb, gl/cameras.json, bake/<atlas>.<state>.avif, bake/manifest.json,
tex/sky.jpg, tex/env.*.jpg, still.jpg/.avif; intermediates in .work/build/ and .work/bake/.
Exit code 0 only if every check printed PASS.
"""
from __future__ import annotations

import importlib
import json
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
SHELL_PROPS = {"window": "window__glass"}
TIMES = {}


def _args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = dict(only=None, bake=True, size=2048, samples=None, states=["on", "off"], still=False, env=False, fast=False,
             preview=None, off_size=None, out=None)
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
    shell = room.build(home_pos)
    sky_plane = shell.pop("sky_plane")
    objs["shell"] = shell
    objs["furniture"] = furniture.build()
    props = {}
    for pid in prop_ids():
        mod = importlib.import_module(f"props.{pid}")
        built = mod.build()
        PR.check(built, mod.SPEC, pid)
        PR.place(built, **LY.PROPS[pid])
        PR.check_placed(built, pid)
        props[pid] = built
    objs["props"] = props
    dmod = importlib.import_module("props.dressing")
    objs["dressing"] = dmod.build()
    lamp = importlib.import_module("props.lamp")
    objs["lights"] = lights.build(lamp.rig())
    # faces touching other geometry (prop bottoms, backs on walls, the floor under the rug) bake
    # black and nobody sees them: remove them before unwrapping
    removed = PR.remove_buried_faces([o for o in bpy.context.scene.objects if o.get("atlas")],
                                     refine=float(os.environ.get("ROOM_REFINE", "0.02")))
    K.check_value("geometry[buried]", True, f"{sum(removed.values())} hidden contact faces removed from {len(removed)} objects")
    return objs, sky_plane


def check_manifest_ids(props):
    """Every manifest prop id has a built, tagged main object."""
    src = (C.ROOT / "src" / "room" / "manifest.ts").read_text()
    import re
    body = src[src.index("export const manifest"):]
    body = body[:body.index("\n};")]
    ids = re.findall(r"^\s{2}([a-z0-9_]+):", body, re.M)
    # look pass 7: props the owner removed; the engine agent drops them from the manifest on its side
    ids = [i for i in ids if i not in REMOVED]
    # look pass 7: props that are part of the shell (id -> the tagged node), not a props/<id>.py module
    shell = {i: n for i, n in SHELL_PROPS.items() if i in ids}
    missing = [i for i in ids if i not in shell and (i not in props or bpy.data.objects.get(i) is None
                                                      or bpy.data.objects[i].get("prop") != i)]
    missing += [i for i, n in shell.items() if bpy.data.objects.get(n) is None or bpy.data.objects[n].get("prop") != i]
    K.check_value("manifest[ids]", not missing, f"{len(ids)} manifest ids, all built and tagged" if not missing else f"missing {missing}")
    return ids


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
    p = subprocess.run(["/usr/bin/python3", "-P", "-c", code, *map(str, args)], capture_output=True, text=True)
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
    hide = [o for o in (bpy.data.objects.get("bounce_ceiling"),) if o is not None]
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

def main():
    a = _args()
    t_all = time.time()
    C.log(f"build options {a}")
    if a["out"]:
        global PUB
        PUB = Path(a["out"]).resolve()
        C.PUBLIC_ROOM, C.GL_DIR, C.BAKE_DIR = PUB, PUB / "gl", PUB / "bake"
        for d in (PUB, C.GL_DIR, C.BAKE_DIR, PUB / "tex"):
            d.mkdir(parents=True, exist_ok=True)
        C.log(f"web assets go to {PUB} (not public/room)")
    BUILD.mkdir(parents=True, exist_ok=True)
    with timed("build"):
        C.reset_scene()
        objs, sky_plane = build_scene()
        ids = check_manifest_ids(objs["props"])
        check_contract_parts()
    if a["preview"]:
        cam = CAM.build_cameras(ids, check=False)[2]
        B.setup_cycles(32)
        for st in ("on", "off"):
            with light_state(st):
                res = B.render_still(cam, BUILD / f"preview_{a['preview']}_{st}", 960, 540, 32)
        C.log(f"preview written ({time.time() - t_all:.0f}s)")
        sys.stdout.flush()
        os._exit(0)
    # spend a GPU's speed on noise: 8x the bake samples, 5x the still's
    gpu = B.setup_cycles(64) != "CPU"
    if a["samples"] is None:
        a["samples"] = 2048 if gpu else 256
    if a["off_size"] is None:
        a["off_size"] = a["size"] if gpu else max(256, a["size"] // 2)
    still_spp = 16 if a["fast"] else (1024 if gpu else 192)
    env_spp = 24 if a["fast"] else (512 if gpu else 96)
    C.log(f"samples: bake {a['samples']}, still {still_spp}, env {env_spp}; off atlases {a['off_size']} px "
          f"({'GPU' if gpu else 'CPU'})")
    with timed("cameras"):
        cams, cam_report, home_cam = CAM.build_cameras(ids)
        cams.update(contract_nodes())
        CAM.write(C.GL_DIR / "cameras.json", cams)
    with timed("albedo"):
        B.setup_cycles(a["samples"])
        alb = S.bake_all_albedo()
        K.check_value("albedo[textures]", all(Path(p).exists() for p in alb.values()) and len(alb) >= 5,
                      f"{len(alb)} base-colour textures: {sorted(alb)}")
    sizes = {at: a["size"] for at in ATLASES}
    with timed("unwrap"):
        for at in ATLASES:
            # props are small and seen close: half the island margin (mip 1 stays clean)
            B.unwrap_lightmap(at, sizes[at], margin_px=max(4, sizes[at] // (512 if at == "props" else 256)))
            K.check_uv2(C.objects_in_atlas(at), label=at)
    only_atlas = None
    if a["only"]:
        o = a["only"]
        only_atlas = {"shell": "shell", "furniture": "furniture", "dressing": "furniture", "props": "props"}.get(o, "props")
    entries = []
    bake_times = {}
    if a["bake"]:
        for at in ATLASES:
            if only_atlas and at != only_atlas:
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
                    res = B.bake_lightmap(at, st, samples=a["samples"])
                    K.check_texels(res, objs=C.objects_in_atlas(at))
                    K.check_seams(C.objects_in_atlas(at), res)
                    entries.append(B.encode_lightmap(res))
                sc[B._SIZES], sc[B._MARGINS] = keep_s, keep_m
                bake_times[f"{at}.{st}"] = dict(bake_s=res.bake_seconds, denoise_s=res.denoise_seconds, total_s=TIMES[f"bake {at}.{st}"])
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
        K.check_value("glb[contract]", not rep["problems"], f"{rep['bytes'] / 1024:.0f} KiB, {rep['meshes']} meshes, "
                      f"{rep['triangles']} tris" + (f"; {rep['problems'][:5]}" if rep["problems"] else ""))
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
    C.save_blend(BUILD / "room.blend")
    TIMES["total"] = round(time.time() - t_all, 1)
    (BUILD / "build_report.json").write_text(json.dumps(dict(options=a, times=TIMES, bake=bake_times, cameras=cam_report,
                                                              albedo=alb), indent=1, default=str))
    C.log("timings: " + ", ".join(f"{k} {v}s" for k, v in TIMES.items()))
    ok = K.summary()
    sys.stdout.flush()
    os._exit(0 if ok else 1)


if __name__ == "__main__":
    main()
