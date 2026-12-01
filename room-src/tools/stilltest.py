"""Render the home still from a saved build at N samples (sample study for --still).
    $ROOM_BLENDER -b --factory-startup -P room-src/tools/stilltest.py -- <blend> <spp> <out stem>"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bpy  # noqa: E402
argv = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.open_mainfile(filepath=argv[0])
import build  # noqa: E402
from lib import bake as B  # noqa: E402
B.setup_cycles(int(argv[1]))
cam = bpy.data.objects["cam_home"]
with build.light_state("on"):
    r = B.render_still(cam, Path(argv[2]), 2000, 1125, int(argv[1]))
print("STILL", r["seconds"], r["png"])
import os
os._exit(0)
