"""One prop, on its own: build it, judge it, and render a four-view sheet for review.

    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/props/<id>.py

(The caller takes the lock: this module never calls flock itself, so it can also run inside a
caller that already holds it.) Writes .work/props/<id>/view1..4.jpg (front 3/4, back 3/4, side,
top-down; 900x900) and sheet.jpg (2x2), then prints the check lines. Exit code 1 if a check
failed. Neutral backdrop, soft warm key from front-left above, cool fill, low-sample Cycles with
OIDN, three.js AgX in numpy (what the browser shows). Runs in the preferred Blender
(lib.common.run_in_preferred_blender: ROOM_BLENDER, else the official GPU build). About
20-60 s per prop on CPU.

    turntable.run(SPEC, build)          from a prop module's __main__
    turntable.run(SPEC, build, views=False)   checks only (no render)
"""
from __future__ import annotations

import math
import os
import subprocess
import sys
import time
from pathlib import Path

import bpy
from mathutils import Vector

from . import bake as B
from . import checks as K
from . import common as C
from . import materials as M
from . import prop as PR

OUT = C.WORK / "props"
VIEWS = (("view1", (-0.75, -1.0, 0.55)),     # front three-quarter (front is -Y)
         ("view2", (0.8, 1.0, 0.5)),         # back three-quarter
         ("view3", (1.0, -0.12, 0.18)),      # side
         ("view4", (0.0, -0.08, 1.0)))       # top-down


def _bbox(objs):
    C.sync()
    pts = [o.matrix_world @ v.co for o in objs if o.type == "MESH" for v in o.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def _stage(lo, hi):
    c = (lo + hi) / 2
    r = max((hi - lo).length / 2, 0.03)
    grey = M.material("tt_backdrop", "#8a8781", roughness=0.9)
    me = bpy.data.meshes.new("tt_floor")
    s = 40 * r
    z = lo.z - 0.0005
    me.from_pydata([(c.x - s, c.y - s, z), (c.x + s, c.y - s, z), (c.x + s, c.y + s, z), (c.x - s, c.y + s, z)], [], [(0, 1, 2, 3)])
    me.materials.append(grey)
    C._link(bpy.data.objects.new("tt_floor", me))
    M.world("#3a3c40", 0.15)
    key = C.light("tt_key", "AREA", c + Vector((-2.2, -2.6, 3.0)) * r, power=90 * (r / 0.3) ** 2, kelvin=3300,
                  size=(2.4 * r, 2.4 * r))
    key.rotation_euler = (c - key.location).to_track_quat("-Z", "Y").to_euler()
    fill = C.light("tt_fill", "AREA", c + Vector((3.0, -1.2, 1.4)) * r, power=22 * (r / 0.3) ** 2, kelvin=7500,
                   size=(3 * r, 3 * r))
    fill.rotation_euler = (c - fill.location).to_track_quat("-Z", "Y").to_euler()
    rim = C.light("tt_rim", "AREA", c + Vector((1.0, 3.0, 2.4)) * r, power=40 * (r / 0.3) ** 2, kelvin=4200,
                  size=(2 * r, 2 * r))
    rim.rotation_euler = (c - rim.location).to_track_quat("-Z", "Y").to_euler()
    return c, r


def _jpgs(pngs, out_dir):
    code = (
        "import sys; from PIL import Image\n"
        "out = sys.argv[1]; ims = [Image.open(p).convert('RGB') for p in sys.argv[2:]]\n"
        "for i, im in enumerate(ims): im.save(f'{out}/view{i + 1}.jpg', quality=88)\n"
        "w, h = ims[0].size; sh = Image.new('RGB', (w * 2, h * 2), (40, 40, 40))\n"
        "for i, im in enumerate(ims): sh.paste(im, ((i % 2) * w, (i // 2) * h))\n"
        "sh.resize((w, h), Image.LANCZOS).save(f'{out}/sheet.jpg', quality=88)\n")
    subprocess.run(["/usr/bin/python3", "-P", "-c", code, str(out_dir)] + [str(p) for p in pngs], check=True)


def run(spec, build, *, views=True, size=900, samples=24):
    C.run_in_preferred_blender()
    t0 = time.time()
    C.reset_scene()
    objs = build()
    label = spec["id"]
    meshes = PR.meshes(objs)
    if spec.get("size"):
        PR.check(objs, spec, label)
    else:
        K.check_tris(meshes, spec["tris"], label)
        K.check_normals(meshes, label)
    C.log(f"{label}: {len(objs)} objects, built in {time.time() - t0:.1f}s")
    if views:
        lo, hi = _bbox(objs)
        c, r = _stage(lo, hi)
        out_dir = OUT / label
        out_dir.mkdir(parents=True, exist_ok=True)
        B.setup_cycles(samples)
        bpy.context.scene.cycles.use_adaptive_sampling = True
        pngs = []
        for name, d in VIEWS:
            d = Vector(d).normalized()
            fov = 34.0
            dist = r / math.sin(math.radians(fov / 2)) * 1.08
            cam = C.camera(f"tt_{name}", c + d * dist, c, fov_deg=fov)
            res = B.render_still(cam, out_dir / name, size, size, samples, exposure=1.0)
            pngs.append(res["png"])
            Path(res["exr"]).unlink(missing_ok=True)
        _jpgs(pngs, out_dir)
        for p in pngs:
            Path(p).unlink(missing_ok=True)
        C.log(f"{label}: views in {out_dir} ({time.time() - t0:.1f}s total)")
    ok = K.summary()
    sys.stdout.flush()
    if not ok:
        os._exit(1)
    return ok
