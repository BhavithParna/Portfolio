"""Re-solve and check every camera frame on a saved build (no bake, a few seconds).

    $ROOM_BLENDER -b --factory-startup -P room-src/tools/camcheck.py -- [--blend .work/build/room.blend]

Prints the frames that fail the position / line-of-sight checks and the new frame for each prop
(Blender axes are converted to glTF in the printout). Nothing is saved."""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
import bpy  # noqa: E402

import camera as CAM  # noqa: E402
from lib import common as C  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
blend = argv[argv.index("--blend") + 1] if "--blend" in argv else str(C.WORK / "build" / "room.blend")
bpy.ops.wm.open_mainfile(filepath=blend)
ids = sorted(p.stem for p in (HERE / "props").glob("*.py") if p.stem not in ("dressing", "__init__", "certificate")) + ["window"]
if bpy.data.objects.get("cam_home"):
    bpy.data.objects.remove(bpy.data.objects["cam_home"])
data, report, _ = CAM.build_cameras(ids)
print("SIGHT", report["_sight"])
print("PROBLEMS", {k: v for k, v in report.items() if v and k != "_sight"})
for k in argv[argv.index("--show") + 1].split(",") if "--show" in argv else ():
    print("FRAME", k, json.dumps(data["frames"].get(k)))
sys.stdout.flush()
import os
os._exit(0)
