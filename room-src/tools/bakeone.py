"""Bake ONE atlas/state from a saved build (.blend with light-map UVs), for sample studies and
quick re-bakes without rebuilding the room.

    $ROOM_BLENDER -b --factory-startup -P room-src/tools/bakeone.py -- \
        --blend .work/build/room.blend --atlas shell --state on --samples 256 \
        [--adaptive 0.01 --adaptive-min 32] [--size 1024] [--bounces 6] --out .work/study/shell_256

Writes <out>/<atlas>.<state>.npz/.exr/.json (lib.bake.bake_lightmap) and prints the timing.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import bpy  # noqa: E402

from lib import bake as B  # noqa: E402
from lib import common as C  # noqa: E402


def _args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = dict(blend=str(C.WORK / "build" / "room.blend"), atlas="shell", state="on", samples=256, adaptive=None,
             adaptive_min=0, size=None, bounces=None, out=None, denoise=True, seed=0)
    i = 0
    while i < len(argv):
        k = argv[i].lstrip("-").replace("-", "_")
        if k == "no_denoise":
            a["denoise"] = False
        else:
            v = argv[i + 1]
            a[k] = type(a[k])(v) if a.get(k) is not None and not isinstance(a[k], bool) else v
            i += 1
        i += 1
    return a


def main():
    a = _args()
    bpy.ops.wm.open_mainfile(filepath=a["blend"])
    s = bpy.context.scene
    dev = B.setup_cycles(int(a["samples"]))
    s.cycles.seed = int(a["seed"])
    if a["bounces"] is not None:
        s.cycles.diffuse_bounces = int(a["bounces"])
    if a["size"]:
        sz = dict(s[B._SIZES]); mg = dict(s[B._MARGINS])
        f = int(a["size"]) / sz[a["atlas"]]
        sz[a["atlas"]] = int(a["size"]); mg[a["atlas"]] = max(2, int(round(mg[a["atlas"]] * f)))
        s[B._SIZES], s[B._MARGINS] = sz, mg
    out = Path(a["out"] or C.WORK / "study" / f"{a['atlas']}_{a['state']}_{a['samples']}")
    t0 = time.time()
    res = B.bake_lightmap(a["atlas"], a["state"], samples=int(a["samples"]), out_dir=out, denoise=a["denoise"],
                          adaptive=None if a["adaptive"] in (None, "none") else float(a["adaptive"]),
                          adaptive_min=int(a["adaptive_min"]))
    total = time.time() - t0
    rep = dict(res.as_dict(), total_s=round(total, 1), device=dev, args=a)
    (out / "bakeone.json").write_text(json.dumps(rep, indent=1, default=str))
    C.log(f"bakeone {a['atlas']}.{a['state']} {a['samples']} spp adaptive {a['adaptive']}: bake {res.bake_seconds}s, "
          f"denoise {res.denoise_seconds}s, total {total:.1f}s -> {out}")
    sys.stdout.flush()
    import os
    os._exit(0)


if __name__ == "__main__":
    main()
