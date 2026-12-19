"""The cassette deck in the corner between the TV cabinet and Luca's corner: an upturned pine crate,
a front-loading cassette deck on it, eight cassettes lying on the deck's lid and one in the deck's
door. Added to the room at RUNTIME (site/lib/room/engine/tape-deck-load.ts), not part of room.glb:
the owner's playlists decide how many tapes show, and the room's own build is left untouched.

Lighting: the parts are baked INSIDE the saved room (.work/build/room.blend, the last full build),
so they get the room's real light (lamp, night light, hall spill, both light states) into their own
light-map atlas `deck`, decoded by the engine exactly like the room's atlases. Their contact shadow
on the floor and wall is a multiply decal: floor and wall patches baked with and without the deck,
alpha = 1 - with / without.

    export ROOM_BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
    lockf -k /tmp/room-gpu.lock "$ROOM_BLENDER" -b --factory-startup -P room-src/tape_deck.py -- [--preview] [--samples N]

--preview: the model alone, four views in .work/props/tape_deck/ (no bake).
Default: open room.blend, place, unwrap, bake (on, off; shadow patches on with and without),
encode, export: public/room/deck/{deck.glb, manifest.json, deck.on.avif, deck.off.avif, shadow.png}.
Copy that folder to site/public/room/deck/ (scripts/sync-room.mjs does it on the next dev start).

Ids: tape_deck (deck body, its door and the tape in the door), tape_1 .. tape_8 (the tapes on the
lid, front row left to right then back row, as the visitor sees them), node `tape_deck__door`
(pivot, opens about its local X), `tape_deck__cassette` (the tape in the door, child of the door),
`<tape>__hub_l` / `__hub_r` (reel pivots), meshes `*__label` (canvas label, UV0 0..1 over it),
screen `tape_readout` (the deck's display), `deck_shadow_floor` / `deck_shadow_wall` (decals).
"""
from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from lib import bake as B  # noqa: E402
from lib import common as C  # noqa: E402
from lib import export as E  # noqa: E402
from lib import geo as G  # noqa: E402
from lib import materials as M  # noqa: E402
from lib import prop as PR  # noqa: E402
from lib.palette import P, mat, plain  # noqa: E402

# where it stands (room coordinates): against the back wall, right of the TV cabinet (x 2.32 .. 3.12),
# clear of Luca's bed (y >= 0.47) and of his lead on the hook at x ~3.84
AT, YAW = (3.425, 0.185, 0.0), 180
OUT = C.PUBLIC_ROOM / "deck"
ATLAS, TAPES_ATLAS, SHADOW_ATLAS = "deck", "decktapes", "deckshadow"

# crate (upturned): local x, y half sizes and height
CW, CD, CH, T = 0.26, 0.165, 0.27, 0.014
# deck body
DW, DD, DH, FEET = 0.215, 0.13, 0.11, 0.008
DY = -0.015                        # deck centre y on the crate (front 2 cm in from the crate's front)
DZ = CH                            # deck feet on the crate top
FRONT = DY - DD                    # deck front face (local y)
TOP = DZ + FEET + DH               # deck lid
# cassette (upright local frame: X across, Z up, face toward -Y)
KW, KH, KT = 0.1002, 0.0635, 0.0122
LABEL = (-0.046, 0.046, -0.019, 0.0295)        # x0, x1, z0, z1
HOLE = (-0.0315, 0.0315, -0.0065, 0.0135)
HUB_X, HUB_Z, HUB_R = 0.0215, 0.0035, 0.0068
# the door well and the tape in it
DOOR_X = -0.12
WELL = (DOOR_X - 0.075, DOOR_X + 0.075, DZ + FEET + 0.012, DZ + FEET + 0.098)    # x0, x1, z0, z1
WELL_DEPTH = 0.026
HINGE = (DOOR_X, FRONT - 0.003, WELL[2] - 0.002)
# the tapes on the lid: (x, y, yaw jitter deg)
GRID = []
for row, y in enumerate((FRONT + 0.009 + KH / 2, FRONT + 0.009 + KH * 1.5 + 0.009)):
    for col, x in enumerate((-0.1575, -0.0525, 0.0525, 0.1575)):
        GRID.append((x + (0.002, -0.003, 0.001, 0.003)[col] * (1 if row else -1), y + (0.002, -0.001, 0.003, 0.0)[col],
                     (-2.5, 1.5, -1.0, 3.0, 1.0, -3.0, 2.0, -1.5)[row * 4 + col]))

PINE = [G.paint(c, "matte") for c in ("#664830", "#5b412b", "#6f5035", "#553d29")]
PINE_END = G.paint("#45311f", "matte")
DECK_BODY = G.paint("#33302d", "satin")
DECK_FACE = G.paint("#3b3834", "satin")
DECK_DARK = G.paint("#141312", "matte")
DECK_KEY = G.paint("#7c7b77", "satin")
DECK_KNOB = G.paint("#a3a29e", "metal")
SMOKE = G.paint("#1d1915", "gloss")
HUB = G.paint("#d9d2c2", "satin")
SCREW = G.paint("#8d8c88", "metal")


def _materials():
    shell = bpy.data.materials.get("tape_shell") or plain("tape_shell", "#262422", roughness=0.45)
    label = bpy.data.materials.get("tape_label") or plain("tape_label", "#e7dfcc", roughness=0.85)
    # an image on the label keeps its UV0 through the web export (optimize_glb.cjs drops UV0 on untextured
    # materials); the engine replaces it with the tape's own label
    if not any(n.type == "TEX_IMAGE" for n in label.node_tree.nodes):
        img = bpy.data.images.new("tape_label_blank", 4, 4)
        img.pixels = [0.79, 0.74, 0.63, 1.0] * 16
        img.pack()
        tex = label.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = img
        bsdf = next(n for n in label.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        label.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    screen = bpy.data.materials.get("screen_tape") or M.material("screen_tape", "#000000", roughness=0.4,
                                                                    emission="#ffb060", strength=0.012)
    return shell, label, screen


# ----------------------------------------------------------------------------- parts

def build_crate():
    b = G.Builder()
    k = 0
    # the old bottom, now the top: four slats with gaps
    gap = 0.007
    w = (2 * CD - 3 * gap) / 4
    for i in range(4):
        y0 = -CD + i * (w + gap)
        b.boxb(PINE[k % 4], -CW, CW, y0, y0 + w, CH - T, CH)
        k += 1
    # long sides (front and back): two boards each, a gap between
    for y0, y1 in ((-CD, -CD + T), (CD - T, CD)):
        for z0, z1 in ((0.0, 0.112), (0.138, CH - T)):
            b.boxb(PINE[k % 4], -CW + T, CW - T, y0, y1, z0, z1)
            k += 1
    # ends: two boards each, darker end grain look
    for x0, x1 in ((-CW, -CW + T), (CW - T, CW)):
        for z0, z1 in ((0.0, 0.112), (0.138, CH - T)):
            b.boxb(PINE[k % 4], x0, x1, -CD, CD, z0, z1)
            k += 1
    # corner posts inside
    for sx in (-1, 1):
        for sy in (-1, 1):
            x = sx * (CW - T - 0.013)
            y = sy * (CD - T - 0.013)
            b.boxb(PINE_END, x - 0.013, x + 0.013, y - 0.013, y + 0.013, 0.0, CH - T)
    return b.finish("tape_crate", bevel=0.0018, bevel_seg=1)


def build_deck(screen_mat):
    """Body with the door well cut in, front panel details, display, feet, vents. Returns
    (body, screen, glass_parent_items)."""
    b = G.Builder()
    z0, z1 = DZ + FEET, TOP
    yb = FRONT + WELL_DEPTH                      # back of the well
    wx0, wx1, wz0, wz1 = WELL
    # the lid and everything above the well: one piece, so the lid has no seam
    b.boxb(DECK_BODY, -DW, DW, FRONT, DY + DD, wz1, z1)
    # below it: the body behind the well's back, and the front around the well's sides and floor
    b.boxb(DECK_BODY, -DW, DW, yb, DY + DD, z0, wz1)
    b.boxb(DECK_BODY, -DW, wx0, FRONT, yb, z0, wz1)
    b.boxb(DECK_BODY, wx1, DW, FRONT, yb, z0, wz1)
    b.boxb(DECK_BODY, wx0, wx1, FRONT, yb, z0, wz0)
    # the well's back: dark, with the two reel spindles and the head block
    b.boxb(DECK_DARK, wx0 + 0.001, wx1 - 0.001, yb - 0.0008, yb, wz0 + 0.001, wz1 - 0.001)
    for sx in (-1, 1):
        b.cyl(DECK_KEY, (DOOR_X + sx * HUB_X, yb - 0.004, (wz0 + wz1) / 2 + 0.006), 0.0035, 0.008, rot=(90, 0, 0), seg=10)
    b.boxb(DECK_KEY, DOOR_X - 0.012, DOOR_X + 0.012, yb - 0.009, yb, wz0 + 0.001, wz0 + 0.012)
    # front panel (right of the door): display surround, transport keys, knobs
    face = FRONT - 0.0008
    b.boxb(DECK_FACE, wx1 + 0.012, DW - 0.008, face, FRONT, z0 + 0.004, z1 - 0.004)
    b.boxb(DECK_DARK, 0.004, 0.196, face - 0.0012, face, z0 + 0.064, z0 + 0.094)     # display window
    for i in range(6):
        x = 0.006 + i * 0.0262
        b.boxb(DECK_KEY, x, x + 0.022, face - 0.0045, face, z0 + 0.042, z0 + 0.052)
    for x in (0.152, 0.188):
        b.cyl(DECK_KNOB, (x, face - 0.006, z0 + 0.022), 0.0105, 0.012, rot=(90, 0, 0), seg=24)
        b.boxb(DECK_DARK, x - 0.0008, x + 0.0008, face - 0.0122, face - 0.0118, z0 + 0.024, z0 + 0.031)
    b.boxb(DECK_KEY, 0.006, 0.026, face - 0.004, face, z0 + 0.015, z0 + 0.025)        # power
    # lid vents
    for i in range(12):
        x = -0.165 + i * 0.03
        b.boxb(DECK_DARK, x, x + 0.018, DY + 0.06, DY + 0.112, z1, z1 + 0.0004)
    # feet
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.cyl(DECK_DARK, (sx * (DW - 0.03), DY + sy * (DD - 0.03), DZ + FEET / 2), 0.012, FEET, seg=16)
    body = b.finish("tape_deck", bevel=0.0012, bevel_seg=1)
    scr = G.screen_quad("tape_deck__readout", 0.186, 0.024, screen_mat,
                        at=(0.100, face - 0.0014, z0 + 0.079))
    return body, scr


def build_door():
    """Door frame (child of the hinge pivot) and its smoked glass."""
    wx0, wx1, wz0, wz1 = WELL
    y0, y1 = FRONT - 0.006, FRONT - 0.0005
    b = G.Builder()
    m = 0.012                                    # frame width
    b.boxb(DECK_BODY, wx0 - 0.003, wx1 + 0.003, y0, y1, wz0 - 0.002, wz0 + m)
    b.boxb(DECK_BODY, wx0 - 0.003, wx1 + 0.003, y0, y1, wz1 - 0.008, wz1 + 0.002)
    b.boxb(DECK_BODY, wx0 - 0.003, wx0 + m, y0, y1, wz0 + m, wz1 - 0.008)
    b.boxb(DECK_BODY, wx1 - m, wx1 + 0.003, y0, y1, wz0 + m, wz1 - 0.008)
    b.boxb(DECK_KEY, DOOR_X - 0.012, DOOR_X + 0.012, y0 - 0.002, y0, wz1 - 0.006, wz1 - 0.001)   # eject tab
    frame = b.finish("tape_deck__door_frame", bevel=0.0008, bevel_seg=1)
    glass = G.screen_quad("tape_deck__glass", (wx1 - wx0) - 2 * m + 0.006, (wz1 - wz0) - m - 0.006,
                          mat.glass("tape_glass", tint="#5a5550", roughness=0.08),
                          at=(DOOR_X, y1 - 0.002, (wz0 + m + wz1 - 0.008) / 2))
    return frame, glass


def build_cassette(name, shell_mat, label_mat):
    """One cassette in its upright local frame (origin at its centre, face toward -Y). Returns
    (shell, label, [hub pivots], every object)."""
    b = G.Builder()
    hy = KT / 2
    b.boxb(shell_mat, -KW / 2, KW / 2, -hy, hy, -KH / 2, KH / 2)
    # the head opening's raised trapezoid on both faces
    trap = [(-0.034, -KH / 2), (0.034, -KH / 2), (0.028, -KH / 2 + 0.0125), (-0.028, -KH / 2 + 0.0125)]
    up = G.TRS((0, 0, 0), (90, 0, 0))            # polygon (x, z) extruded along -Y: prism z = -y
    for s in (-1, 1):
        y0, y1 = sorted((s * hy, s * (hy + 0.0009)))
        b.prism(shell_mat, trap, -y1, -y0, M=up)
    shell = b.finish(name, bevel=0.0010, bevel_seg=1)
    d = G.Builder()
    for s in (-1, 1):
        y = s * (hy + 0.0002)
        # smoked window under the label's hole (both faces)
        d.boxb(SMOKE, HOLE[0] + 0.001, HOLE[1] - 0.001, min(y, s * hy), max(y, s * hy), HOLE[2] + 0.001, HOLE[3] - 0.001)
        for x, z in ((-0.045, 0.028), (0.045, 0.028), (-0.045, -0.028), (0.045, -0.028), (0.0, -0.026)):
            d.cyl(SCREW, (x, s * (hy + 0.0003), z), 0.0016, 0.0006, rot=(90, 0, 0), seg=8)
    det = d.finish(name + "__detail")
    # label: a frame around the window hole, UV0 0..1 over the outer rectangle (v = 0 at the top in
    # Blender, like geo.screen_quad: three.js gets +V up)
    x0, x1, z0, z1 = LABEL
    hx0, hx1, hz0, hz1 = HOLE
    y = -(hy + 0.00045)
    xs, zs = (x0, hx0, hx1, x1), (z0, hz0, hz1, z1)
    verts = [(x, y, z) for z in zs for x in xs]
    faces = []
    for j in range(3):
        for i in range(3):
            if i == 1 and j == 1:
                continue
            a = j * 4 + i
            faces.append((a, a + 1, a + 5, a + 4))
    me = bpy.data.meshes.new(name + "__label")
    me.from_pydata(verts, [], faces)
    me.update()
    uv = me.uv_layers.new(name=C.UV0)
    for li, lp in enumerate(me.loops):
        vx, _, vz = verts[lp.vertex_index]
        uv.data[li].uv = ((vx - x0) / (x1 - x0), 1.0 - (vz - z0) / (z1 - z0))
    me.materials.append(label_mat)
    lab = C._link(bpy.data.objects.new(name + "__label", me))
    C.sync()
    if lab.data.polygons[0].normal.y > 0:
        lab.data.flip_normals()
    hubs = []
    for side, sx in (("l", -1), ("r", 1)):
        h = G.Builder()
        hz = HUB_Z
        # cream hub ring with six teeth, on the visible face, rotating about the face normal (local Y)
        h.lathe(HUB, [(HUB_R * 0.55, 0.0), (HUB_R, 0.0), (HUB_R, 0.0012), (HUB_R * 0.55, 0.0012)], seg=20,
                M=G.TRS((0, 0, 0), (90, 0, 0)), closed=True, sharp_deg=30)
        for t in range(6):
            a = math.radians(t * 60)
            h.box(HUB, (math.cos(a) * HUB_R * 0.45, -0.0006, math.sin(a) * HUB_R * 0.45), (0.0016, 0.0012, 0.0024),
                  r=(0, -t * 60 + 90, 0))
        hub = h.finish(f"{name}__hubmesh_{side}")
        piv = G.empty(f"{name}__hub_{side}", at=(sx * HUB_X, -(hy + 0.0003), hz))
        hub.location = (sx * HUB_X, -(hy + 0.0003), hz)
        G.parent(hub, piv)
        PR.pivot(piv)
        hubs.append((piv, hub))
    parts = [shell, det, lab] + [o for pair in hubs for o in pair]
    return shell, lab, hubs, parts


def _orient(parts, M_):
    """Move a group built around the origin by M_ (parents keep their children)."""
    C.sync()
    roots = [o for o in parts if o.parent is None or o.parent not in parts]
    for o in roots:
        o.matrix_world = M_ @ o.matrix_world
    C.sync()


def build_all():
    shell_mat, label_mat, screen_mat = _materials()
    out = {"crate": [], "deck": [], "tapes": [], "door": None, "dtape": None}
    crate = build_crate()
    out["crate"].append(crate)
    body, scr = build_deck(screen_mat)
    out["deck"] += [body, scr]
    frame, glass = build_door()
    door = G.empty("tape_deck__door", at=HINGE)
    PR.pivot(door)
    for o in (frame, glass):
        G.parent(o, door)
    out["deck"] += [door, frame, glass]
    # the tape in the door: upright, its face toward the room, inside the well
    shell, lab, hubs, parts = build_cassette("tape_deck__cassette", shell_mat, label_mat)
    wx0, wx1, wz0, wz1 = WELL
    _orient(parts, Matrix.Translation(Vector((DOOR_X, FRONT + KT / 2 + 0.003, (wz0 + wz1) / 2 + 0.002))))
    for o in [shell] + [p for p in parts if p.parent is None]:
        if o is not shell:
            G.parent(o, shell)
    G.parent(shell, door)
    out["deck"] += parts
    out["dtape"] = (shell, lab, hubs)
    # the tapes on the lid: face up, the label's top toward the wall, reading from the front
    flat = Matrix.Rotation(math.radians(-90), 4, "X")
    for i, (x, y, jit) in enumerate(GRID):
        nm = f"tape_{i + 1}"
        shell, lab, hubs, parts = build_cassette(nm, shell_mat, label_mat)
        M_ = Matrix.Translation(Vector((x, y, TOP + 0.0004 + KT / 2 + 0.0004))) @ Matrix.Rotation(math.radians(jit), 4, "Z") @ flat
        _orient(parts, M_)
        out["tapes"].append((nm, shell, lab, hubs, parts))
    return out


def tag_all(parts, baked_atlas=ATLAS):
    """Contract tags: props, atlas for the light-mapped meshes, live for screen and glass."""
    C.tag(parts["crate"][0], atlas=baked_atlas, lm_density=1.0)

    def walk(o):
        yield o
        for c in o.children:
            yield from walk(c)

    deck_objs = set()
    for o in parts["deck"]:
        deck_objs.update(walk(o))
    for o in deck_objs:
        if o.type == "EMPTY":
            PR.node(o, {"id": "tape_deck"})
        elif o.name == "tape_deck__readout":
            C.tag(o, prop="tape_deck", screen="tape_readout")
        elif o.name == "tape_deck__glass":
            C.tag(o, prop="tape_deck", live=True)
        else:
            dens = 3.5 if "cassette" in o.name else 1.6
            C.tag(o, prop="tape_deck", atlas=baked_atlas, lm_density=dens)
    for nm, shell, lab, hubs, parts_ in parts["tapes"]:
        for o in parts_:
            if o.type == "EMPTY":
                PR.node(o, {"id": nm})
            else:
                C.tag(o, prop=nm, atlas=TAPES_ATLAS, lm_density=3.5)


def all_objects(parts):
    objs = list(parts["crate"]) + list(parts["deck"])
    for t in parts["tapes"]:
        objs += t[4]
    seen, out = set(), []

    def walk(o):
        if o.name in seen:
            return
        seen.add(o.name)
        out.append(o)
        for c in o.children:
            walk(c)

    for o in objs:
        walk(o)
    return out


def place_all(objs):
    """Local -> room (layout.place keeps pivots' rotation, bakes the rest into the meshes)."""
    PR.place([o for o in objs if o.parent is None], AT, YAW)
    C.sync()


# ----------------------------------------------------------------------------- shadow patches

def shadow_patches():
    """Floor and wall patches around the crate (room coordinates) for the contact-shadow decal."""
    gm = plain("deck_shadow", "#7a6650", roughness=0.9)
    out = []
    x0, x1 = 3.13, 3.88
    for name, verts in (("deck_shadow_floor", [(x0, 0.004, 0.0009), (x1, 0.004, 0.0009), (x1, 0.60, 0.0009), (x0, 0.60, 0.0009)]),
                        ("deck_shadow_wall", [(x0, 0.0009, 0.0), (x1, 0.0009, 0.0), (x1, 0.0009, 0.78), (x0, 0.0009, 0.78)])):
        bm = bmesh.new()
        vs = [bm.verts.new(Vector(v)) for v in verts]
        f = bm.faces.new(vs)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=7, use_grid_fill=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(gm)
        ob = C._link(bpy.data.objects.new(name, me))
        C.sync()
        want = Vector((0, 0, 1)) if "floor" in name else Vector((0, 1, 0))
        if ob.data.polygons[0].normal.dot(want) < 0:
            ob.data.flip_normals()
        C._box_project_uv0(ob.data)
        C.tag(ob, atlas=SHADOW_ATLAS, lm_density=1.0)
        out.append(ob)
    return out


# ----------------------------------------------------------------------------- main

def _args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = dict(preview=False, samples=1024, size=1024, shadow_samples=512)
    i = 0
    while i < len(argv):
        k = argv[i].lstrip("-").replace("-", "_")
        if k == "preview":
            a["preview"] = True
        else:
            a[k] = int(argv[i + 1])
            i += 1
        i += 1
    return a


def preview():
    from lib import turntable
    spec = dict(id="tape_deck", size=None, tris=60000)

    def build():
        parts = build_all()
        return all_objects(parts)

    turntable.run(spec, build)


def _encode(res, out_dir):
    entry = B.encode_lightmap(res, out_dir=out_dir)
    return entry


def main():
    a = _args()
    if a["preview"]:
        preview()
        return
    t_all = time.time()
    bpy.ops.wm.open_mainfile(filepath=str(C.WORK / "build" / "room.blend"))
    C.log(f"opened room.blend in {time.time() - t_all:.1f}s")
    parts = build_all()
    objs = all_objects(parts)
    place_all(objs)
    tag_all(parts)
    patches = shadow_patches()
    OUT.mkdir(parents=True, exist_ok=True)
    work = C.WORK / "bake" / "deck"
    work.mkdir(parents=True, exist_ok=True)
    B.setup_cycles(a["samples"])
    timings = {}
    t = time.time()
    rep = B.unwrap_lightmap(ATLAS, a["size"])
    B.unwrap_lightmap(TAPES_ATLAS, 512)
    B.unwrap_lightmap(SHADOW_ATLAS, 512)
    timings["unwrap"] = round(time.time() - t, 1)
    entries = []
    # the deck and crate with the lid's tapes hidden (how many lie there depends on the owner's
    # playlists, so none may leave a shadow on the lid); the tapes with everything in place
    lid = [o for t in parts["tapes"] for o in t[4] if o.type == "MESH"]
    for state in ("on", "off"):
        t = time.time()
        for o in lid:
            o.hide_render = True
        res = B.bake_lightmap(ATLAS, state, samples=a["samples"], out_dir=work)
        for o in lid:
            o.hide_render = False
        entries.append(_encode(res, OUT))
        res = B.bake_lightmap(TAPES_ATLAS, state, samples=a["samples"], out_dir=work)
        entries.append(_encode(res, OUT))
        timings[f"bake_{state}"] = round(time.time() - t, 1)
    # shadow: the patches with the deck, then without (the deck's meshes hidden from every ray)
    t = time.time()
    with_ = B.bake_lightmap(SHADOW_ATLAS, "on", samples=a["shadow_samples"], out_dir=work / "with", stitch=False)
    hidden = [o for o in objs if o.type == "MESH"]
    for o in hidden:
        o.hide_render = True
    without = B.bake_lightmap(SHADOW_ATLAS, "on", samples=a["shadow_samples"], out_dir=work / "without", stitch=False)
    for o in hidden:
        o.hide_render = False
    timings["bake_shadow"] = round(time.time() - t, 1)
    Lw = np.load(with_.npz)["L"].astype(np.float32)
    Lo = np.load(without.npz)["L"].astype(np.float32)
    mask = np.load(with_.npz)["mask"]
    lum = lambda L: L[..., 0] * 0.2126 + L[..., 1] * 0.7152 + L[..., 2] * 0.0722  # noqa: E731
    lo_, lw_ = lum(Lo), lum(Lw)
    ratio = np.where(lo_ > 1e-6, lw_ / np.maximum(lo_, 1e-6), 1.0)
    # where the floor is nearly dark without the deck too (under the bed, behind the cabinet) the
    # ratio is noise: fade it out
    thr = float(np.median(lo_[mask])) * 0.08 if mask.any() else 0.0
    trust = np.clip(lo_ / max(thr, 1e-6) - 0.5, 0.0, 1.0)
    alpha = np.clip(1.0 - ratio, 0.0, 0.92) * trust
    alpha = np.where(mask, alpha, 0.0)
    np.save(work / "shadow_alpha.npy", alpha.astype(np.float32))
    # PNG (rows top-first for the file; the npz is bottom-first like Blender's pixels)
    code = ("import sys, numpy as np; from PIL import Image\n"
            "a = np.load(sys.argv[1]); a = np.flipud(a)\n"
            "Image.fromarray((a * 255 + 0.5).clip(0, 255).astype('uint8'), 'L').save(sys.argv[2], optimize=True)\n")
    subprocess.run([C.helper_python(), "-P", "-c", code, str(work / "shadow_alpha.npy"), str(OUT / "shadow.png")], check=True)
    # patches: their UV0 becomes the light-map UV (the decal's alpha texture), then they are live decals
    for p in patches:
        me = p.data
        lm = me.uv_layers[C.LM_UV]
        u0 = me.uv_layers[C.UV0]
        for i, d in enumerate(lm.data):
            u0.data[i].uv = d.uv
        me.uv_layers.remove(me.uv_layers[C.LM_UV])
        del p["atlas"]
        C.tag(p, live=True)
    # manifest (same format as bake/manifest.json) and the model
    B.write_manifest(entries, OUT / "manifest.json")
    t = time.time()
    rep_glb = E.export_glb(OUT / "deck.glb", objects=objs + patches)
    timings["export"] = round(time.time() - t, 1)
    timings["total"] = round(time.time() - t_all, 1)
    (work / "report.json").write_text(json.dumps(dict(timings=timings, unwrap=rep, glb=rep_glb), indent=1, default=str))
    C.log(f"tape deck: {json.dumps(timings)}")
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
