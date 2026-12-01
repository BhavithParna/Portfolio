"""Baked-viewport renders: what the browser shows (base colour x light map, emission only, no
lights, no bounces), rendered by Cycles in a few seconds per frame from a saved build.

    $ROOM_BLENDER -b --factory-startup -P room-src/tools/shots.py -- \
        --blend .work/build/room.blend --bake-dir .work/bake --state on,off \
        [--cams home,centre_n,...|all] [--width 1280] [--spp 16] --out .work/shots/look8 [--tag x]

Light maps are the float masters <bake-dir>/<atlas>.<state>.exr (lib.bake.bake_lightmap); an
atlas missing there is taken from --fallback-dir. Screens, LEDs and the sky keep their own
emission (on-only emitters are switched off in 'off'); glass is hidden. Tone mapping is the
browser's (three.js AgX, lib.lmcodec.display8). Reflections (env map) are not modelled.

Writes <out>/<cam>_<state>[_<tag>].png. The walker cameras are WALKERS below (Blender axes, eye
height 1.58 m, 65 degree vertical field of view).
"""
from __future__ import annotations

import math
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from lib import bake as B  # noqa: E402
from lib import common as C  # noqa: E402
from lib import lmcodec  # noqa: E402
from lib import materials as M  # noqa: E402

EYE = 1.58
WALKERS = {
    # name: (position, target, vertical fov)
    "centre_n": ((1.95, 2.45, EYE), (1.95, 0.0, 1.30), 65.0),       # toward the window wall
    "centre_e": ((1.95, 2.45, EYE), (3.90, 2.45, 1.30), 65.0),      # toward the side (right) wall
    "centre_s": ((1.95, 2.45, EYE), (1.95, 3.60, 1.30), 65.0),      # toward the front (door) wall
    "centre_w": ((1.95, 2.45, EYE), (0.00, 2.45, 1.30), 65.0),      # toward the bench wall
    "window_out": ((1.45, 1.02, EYE), (1.45, -3.0, 1.75), 65.0),    # at the desk, looking out
    "window_side": ((2.55, 1.00, EYE), (1.10, -1.0, 1.60), 65.0),   # obliquely through the window
    "desk": ((1.30, 1.10, EYE), (0.90, 0.30, 0.78), 65.0),
    "door_back": ((3.15, 3.30, EYE), (1.40, 0.60, 1.10), 65.0),     # at the door, looking back in
    "dogbed_tv": ((3.45, 1.55, EYE), (2.72, 0.20, 0.70), 65.0),     # by Luca's bed, at the TV
    "near_side": ((1.20, 2.60, EYE), (3.20, 3.30, 0.70), 65.0),     # the empty near side
    "up_corner": ((2.40, 2.20, EYE), (0.40, 0.50, 2.70), 65.0),     # up at the ceiling over the bench
    "under_desk": ((1.50, 1.30, 0.90), (1.00, 0.30, 0.20), 65.0),   # crouched: the desk's underside
    "door_close": ((3.05, 2.55, EYE), (3.13, 3.60, 0.35), 65.0),    # down at the door and the light under it
    "bed_close": ((1.30, 2.35, EYE), (0.90, 3.40, 0.45), 65.0),     # the near-side bed from above
}


def _args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = dict(blend=str(C.WORK / "build" / "room.blend"), bake_dir=str(C.WORK / "bake"), fallback_dir=None,
             state="on,off", cams="all", width=1280, spp=16, out=str(C.WORK / "shots" / "preview"), tag="",
             frames_json="")
    i = 0
    while i < len(argv):
        k = argv[i].lstrip("-").replace("-", "_")
        a[k] = type(a[k])(argv[i + 1]) if a.get(k) is not None else argv[i + 1]
        i += 2
    return a


def _lm_image(atlas, state, dirs):
    for d in dirs:
        if d and (Path(d) / f"{atlas}.{state}.exr").exists():
            img = bpy.data.images.load(str(Path(d) / f"{atlas}.{state}.exr"), check_existing=False)
            try:
                img.colorspace_settings.name = "Non-Color"
            except TypeError:
                pass
            return img
    raise FileNotFoundError(f"no light map {atlas}.{state}.exr in {dirs}")


def _baked_material(m, img, cache):
    key = (m.name, img.name)
    if key in cache:
        return cache[key]
    mm = m.copy()
    mm.name = f"_bv_{m.name}_{img.name}"
    nt = mm.node_tree
    p = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
    if out is None:
        out = nt.nodes.new("ShaderNodeOutputMaterial")
    uv = nt.nodes.new("ShaderNodeUVMap"); uv.uv_map = C.LM_UV
    tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = img; tx.interpolation = "Linear"; tx.extension = "EXTEND"
    nt.links.new(uv.outputs["UV"], tx.inputs["Vector"])
    mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    base_in = p.inputs["Base Color"] if p is not None else None
    if base_in is not None and base_in.is_linked:
        nt.links.new(base_in.links[0].from_socket, mul.inputs["A"])
    else:
        mul.inputs["A"].default_value = tuple(base_in.default_value) if base_in is not None else (0.6, 0.6, 0.6, 1)
    nt.links.new(tx.outputs["Color"], mul.inputs["B"])
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs["Strength"].default_value = 1.0
    nt.links.new(mul.outputs["Result"], em.inputs["Color"])
    for lk in list(out.inputs["Surface"].links):
        nt.links.remove(lk)
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    cache[key] = mm
    return mm


def prepare(state, dirs):
    """Swap every baked mesh to albedo x light map; lights off; glass hidden; state emitters."""
    s = bpy.context.scene
    imgs = {}
    cache = {}
    for o in list(s.objects):
        if o.type == "LIGHT":
            o.hide_render = True
        elif o.type == "MESH":
            if o.get("no_export"):
                o.hide_render = True
                continue
            at = o.get("atlas")
            if at:
                if at not in imgs:
                    imgs[at] = _lm_image(at, state, dirs)
                for i, m in enumerate(o.data.materials):
                    if m is not None:
                        o.data.materials[i] = _baked_material(m, imgs[at], cache)
            elif o.get("live"):
                emissive = any(M.is_emissive(m) for m in o.data.materials if m)
                if not emissive and o.name != "sky_backdrop":
                    o.hide_render = True                 # glass
                st = o.get("states")
                if st is not None and state not in str(st).split(","):
                    for m in o.data.materials:
                        p = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m else None
                        if p is not None:
                            p.inputs["Emission Strength"].default_value = 0.0
    sky = bpy.data.objects.get("sky_backdrop")
    if sky is not None:
        sky.visible_camera = True
    w = s.world
    if w and w.node_tree:
        bg = next((n for n in w.node_tree.nodes if n.type == "BACKGROUND"), None)
        if bg is not None:
            bg.inputs["Strength"].default_value = 0.0
    s.cycles.max_bounces = 0
    s.cycles.diffuse_bounces = 0
    s.cycles.glossy_bounces = 0
    s.cycles.transmission_bounces = 0
    s.cycles.use_adaptive_sampling = False


def cameras(names, frames_json=None):
    """names: 'home', a walker, or '@<frame id>' / '@@' (every frame) from cameras.json (look pass 9)."""
    import json
    import camera as CAM
    out = {}
    if frames_json:
        fr = json.loads(Path(frames_json).read_text())["frames"]
        want = list(fr) if "@@" in names else [n[1:] for n in names if n.startswith("@")]
        for n in want:
            f = fr[n]
            conv = lambda v: (v[0], -v[2], v[1])
            out[f"frame_{n}"] = (conv(f["position"]), conv(f["target"]), f["fov"])
    if "home" in names:
        out["home"] = (CAM.HOME["position"], CAM.HOME["target"], CAM.vfov_from_lens(CAM.HOME["lens"]))
    for n in names:
        if n in WALKERS:
            out[n] = WALKERS[n]
    return out


def main():
    a = _args()
    names = list(WALKERS) + ["home"] if a["cams"] == "all" else a["cams"].split(",")
    fj = a["frames_json"] or None
    if a["cams"] == "all" and fj:        # look pass 9: the frames that moved or were reported
        names += ["@basketball", "@envelope", "@hydro_rig", "@lamp"]
    out = Path(a["out"]); out.mkdir(parents=True, exist_ok=True)
    for state in a["state"].split(","):
        bpy.ops.wm.open_mainfile(filepath=a["blend"])
        B.setup_cycles(int(a["spp"]))
        prepare(state, [a["bake_dir"], a["fallback_dir"]])
        s = bpy.context.scene
        for name, (pos, tgt, fov) in cameras(names, fj).items():
            cam = C.camera(f"_shot_{name}", pos, tgt, fov_deg=fov)
            cam.data.clip_start = 0.03
            w = int(a["width"]); h = int(round(w * 9 / 16))
            t0 = time.time()
            stem = out / (f"{name}_{state}" + (f"_{a['tag']}" if a["tag"] else ""))
            res = B.render_still(cam, stem, w, h, int(a["spp"]))
            Path(res["exr"]).unlink(missing_ok=True)
            C.log(f"shot {stem.name}.png in {time.time() - t0:.1f}s")
    sys.stdout.flush()
    import os
    os._exit(0)


if __name__ == "__main__":
    main()
