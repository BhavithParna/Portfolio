"""An old box CRT television on the cabinet (engine: site/lib/room/props/tv). Look pass 11 (owner):
the flat panel on feet became a portable CRT: Poly Haven "Television_01" (Gabriel Radic, CC0;
prepared by tools/prep_look11.py, tv_crt: brand marks painted out), a wood-grain box with a
silver front, two dials, a telescopic antenna folded on top and a deep black rear hump.

Contract (unchanged names): `tv` (the baked body, one mesh), `tv_screen` (the live canvas: a
curved grid laid 1.5 mm in front of the CRT's own bulging glass, TEXCOORD_0 0..1 across the
visible picture, v = 0 at the TOP in Blender like lib.geo.screen_quad), `tv__reach_origin` (empty
at the centre of the screen surface; local -Y, glTF +Z, points out of the screen).

The picture is 4:3 now (SCR_W x SCR_H below); the flat panel's was 0.474 x 0.255 (16:9)."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

from lib import common as C, geo as G, imported as IM, prop as PR  # noqa: E402
from lib.palette import mat  # noqa: E402

GLB = C.ROOT / ".work" / "assets-prepped" / "tv_crt" / "tv_crt.glb"
SRC_W = 0.600                      # prepared model's width (meta.json)
WIDTH = 0.46                       # a 14-inch portable
K = WIDTH / SRC_W
SPEC = dict(id="tv", size=(WIDTH, round(0.4708 * K, 3), round(0.4568 * K, 3)), tris=2600, lm_density=1.2,
            atlas="props")
# the picture on the glass, in the prepared model's space (ray casts, look pass 11: the glass runs
# x -0.255..0.125, z 0.115..0.405 and bulges 2 cm forward of its rim); 4:3, inset off the rim
SRC_CX, SRC_CZ, SRC_W43 = -0.065, 0.2605, 0.366
SCR_W, SCR_H = SRC_W43 * K, SRC_W43 * K * 3 / 4
SCR_X, SCR_Z = SRC_CX * K, SRC_CZ * K
GRID = (16, 12)                    # screen grid: columns, rows
LIFT = 0.0015                      # screen this far in front of the glass


def _screen(body):
    """The live screen: a grid on the glass's curve, UV 0..1 (v = 0 at the top)."""
    C.sync()
    me_b = body.data
    bvh = BVHTree.FromPolygons([v.co for v in me_b.vertices], [tuple(p.vertices) for p in me_b.polygons])
    nx, nz = GRID
    verts, uvs = [], []
    for j in range(nz + 1):
        for i in range(nx + 1):
            u, t = i / nx, j / nz
            x = SCR_X + (u - 0.5) * SCR_W
            z = SCR_Z + (0.5 - t) * SCR_H                    # t = 0 at the top
            hit = bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)), 2.0)
            y = hit[0].y if hit[0] is not None else -0.2 * K
            verts.append((x, y - LIFT, z))
            uvs.append((u, t))
    faces = []
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + nx + 1, a + nx + 2, a + 1))     # wound to face -Y
    name = C._new_name("tv_screen")
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    uv = me.uv_layers.new(name=C.UV0)
    for p in me.polygons:
        for li in p.loop_indices:
            uv.data[li].uv = uvs[me.loops[li].vertex_index]
    me.materials.append(mat.screen("tv"))
    for p in me.polygons:
        p.use_smooth = True
    ob = C._link(bpy.data.objects.new(name, me))
    C.sync()
    if sum(p.normal.y for p in me.polygons) > 0:
        ob.data.flip_normals()
    centre = verts[(nz // 2) * (nx + 1) + nx // 2]
    return ob, centre


def build():
    (body,) = IM.import_model("tv", GLB, at=(0.0, 0.0, 0.0), yaw=0.0, atlas="props", lm_density=SPEC["lm_density"],
                              size=(WIDTH, 9.0, 9.0), collide=False)
    PR.baked(body, SPEC)
    scr, centre = _screen(body)
    PR.live(scr, SPEC, screen="tv")
    G.parent(scr, body)
    # contract: the centre of the screen surface; local -Y (glTF +Z) points out of the screen into
    # the room. The engine grows the reaching arm from here
    reach = PR.node(G.empty("tv__reach_origin", at=centre), SPEC)
    G.parent(reach, body)
    return [body, scr, reach]


if __name__ == "__main__":
    from lib import turntable
    turntable.run(SPEC, build)
