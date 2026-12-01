"""room-src library: build props in Blender 5.2.2 headless, bake light maps, export for three.js.

Use from a prop script:
    import sys, pathlib; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
    from lib import common as C, materials as M, bake as B, export as E, checks as K
"""
