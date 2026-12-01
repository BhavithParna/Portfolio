"""Bake lights (Cycles only; nothing is lit live in the browser, plan/contract.md).

State 'on' = lamp on. State 'off' = the lamp lights removed; the bulb's emission is zeroed by
its `states` tag.

Look pass 3 (review defects 1, 2, 5): the lamp is the room's one light switch. v2 lit the room
with constant fills (a warm doorway spill and a cool sky fill from behind the camera) that were
the same in both states, so switching the lamp off changed only the desk pool, and every
camera-facing white thing (certificate, CV, blind) out-shone the pool. Now:
  lamp state 'on' only:
  * lamp: the spot at the bulb along the shade's axis: the pool, the key and the peak
  * lamp glow: a point deep in the shade, lights the shade's inside and its rim
  * lamp ceiling: a wide spot from the shade's top that lights ONLY the (unexported) ceiling
    (Cycles light linking): stands in for the light the bright pool and the shade throw up into
    the room. The ceiling then bounces it, warm, onto the corner above the bench, the upper walls
    and, much weaker, the far side: the lamp carries the room's warm bounce
  * hall spill: a soft warm spot from behind the home camera into Luca's corner, so the About
    zone reads dim rather than black (lamp-on only, so lamp-off stays sky plus screens)
  both states:
  * window: a dusk-blue area light filling the opening (the sky photo itself is camera-only)
  * moon: a soft, cool spot from high outside the window, through the panes
  * sky fill: a faint cool light from behind the camera onto the window wall (cut to half)
  * screens and LEDs: their emissive materials (props/*.py, palette.SCREENS); the TV's spill on
    its cabinet is its screen's own emission (v2's separate teal 'TV glow' panel was ~2000x the
    screen's radiance and baked a green stain under a black screen)
  * world: near black
Look pass 5 (review defect 1, lamp off crushed to black): the window light above is state 'on'
only; state 'off' gets the dusk set instead (two-tone window, sill sheen, front-wall and ceiling
ambient, a cool floor fill and warm wall fills, each light-linked; see LV), and a faint rug bounce
under the bench in both states (review defect 10).

Levels are in Blender watts and were tuned against three.js's AgX at exposure 1 (lmcodec.agx),
the tone map the browser uses: desk pool amber and the brightest thing in the room, the clouds
second, walls a readable slate navy, the Luca side dim but legible.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mathutils import Vector  # noqa: E402

import layout as LY  # noqa: E402
from lib import common as C  # noqa: E402
from lib import materials as M  # noqa: E402

LV = dict(
    lamp_w=400.0,          # spot at the bulb along the shade's axis: the pool, with a soft edge
    lamp_k=2250,           # (look pass 3: +0.4 stop over v2's 320 W, the pool is the one peak;
                           # look pass 4: 430 -> 350, the pool's centre baked at R 122, past the
                           # codec's 64 cap, and bare walnut there read cream-white (255, 216, 184);
                           # at 300 the pool's box fell just under the brightest cloud's)
    lamp_radius=0.03,      # about the bulb's size
    lamp_cone_deg=96.0,    # full cone, about the shade's own cut-off; the blend sets the pool's soft
    lamp_blend=0.5,        # falloff. Rays only 23 deg off the axis clear the L's inner corner
                           # (0.66, 0.74), so the cone alone cannot keep the pool off the rug: the
                           # floor and the rug are light-linked out of both lamp lights (LAMP_DARK)
    glow_w=22.0,           # weak point light deep in the shade (near its apex): lights the inside
                           # of the shade and its rolled rim (look pass 3: 9 -> 22 W, the rim glows)
    ceil_w=170.0,          # lamp bounce via the ceiling (state 'on'; see the module notes)
    ceil_k=2400,
    ceil_cone_deg=140.0,
    ceil_aim=(0.10, 1.35, 2.70),   # the warm patch sits over the bench corner, not the window wall
    ceil_wide_w=95.0,     # and a weak, wide one straight up: the bounce's long reach to the far side
    window_w=140.0,        # area light in the opening, toward +Y
    window_color="#7882a6",
    window_spread_deg=95.0,    # look pass 3: the sky reaches the room through a deep reveal, mostly
                               # straight in (180 lit the certificate on the side wall like a lamp)
    moon_w=2000.0,         # spot from outside, high and to the bench side (look pass 6: 5000 -> 2000
                           # with the lamp on: its patch on the long arm, between the phone and the
                           # envelope, read as a milky haze on the varnish in the close-ups)
    moon_color="#a4b6e0",
    moon_dir=(0.60, 0.78, -1.20),  # direction the light travels (into the room, down, toward +X); look
                                   # pass 3: steeper, the patch stays on the desk front and the floor
                                   # by the drawers instead of the pulled-back chair's seat
    moon_dist=4.2,         # from the window centre back along moon_dir
    moon_radius=0.32,      # big source: the patch's edges and the mullion shadow stay soft
    moon_spot_deg=36.0,
    moon_blend=0.6,
    fill_w=14.0,           # sky fill from the ceiling behind the camera (look pass 3: 46 -> 22)
    fill_color="#a3988c",
    fill_at=(2.30, 3.40, 2.50),
    fill_size=(2.6, 0.9),
    fill_aim=(2.40, 0.0, 1.20),
    hall_w=85.0,          # hall spill (lamp-on only, so lamp-off stays sky plus screens): a soft
    hall_k=3000,           # warm spot from behind the home camera into Luca's corner (bed, lead,
    hall_at=(2.85, 3.40, 2.30),    # board and the side wall beside them), so the About zone reads dim
    hall_aim=(3.70, 0.55, 0.55),   # rather than black. v2's was a 180-degree area light that lit every
    hall_cone_deg=38.0,            # camera-facing white thing in the room
    # look pass 4 (sparkle texels): the window light has a radiance of about 32 (Cycles,
    # P / (pi A)), ~170x the sky photo the engine draws behind it (mean ~0.18 through the panes),
    # and sits 1 cm behind the frame. Every edge of the frame, sash, sill, blind and cassette
    # that faced it baked at L 3 to 10, brighter than the sky itself; seen edge-on from home they
    # aliased into rows of white dots. Those parts (WINDOW_PARTS) now take no direct light from
    # the window light or the moon; this light, linked to them only, gives them what the drawn
    # sky would: radiance ~0.25 over the opening (P = L pi A)
    window_sky_radiance=0.25,
    world="#0b1626",
    world_strength=0.0015,
    # look pass 5 (review defect 1): with the lamp off 61 % of the home frame fell below L 4 (the
    # AgX toe: L 4 is ~0.004 scene-linear, L 8 ~0.006) and the window read as a poster on a black
    # wall. The window light above is now state 'on' only; with the lamp off these take over.
    # State 'off' only unless noted, so the approved lamp-on frame does not move. Tuned on Cycles
    # stills from home (.work/look5/light/lightexp.py; on the look-4 build the stills matched the
    # browser's off/on mean to 0.015 and its share of pixels under L 4 to 1.3 points):
    #  * dusk window: the opening's light in two halves, the lower peach (the cloud bank), the
    #    upper slate-navy, narrower than the 'on' window light, so the spill on the sill, the desk
    #    front, the chair and the floor carries the sky's warm-to-cool grade instead of one blue,
    #    and the far end of the bench wall is no longer a pure-blue wash
    dusk_low_w=11.0, dusk_low_color="#c9a59a",
    dusk_high_w=9.0, dusk_high_color="#8790b4",
    dusk_spread_deg=80.0,
    #  * dusk window parts: the sill, jambs, blind and roller (which take no window light, see
    #    window_sky_radiance) get a stronger, peach sky term: the sheen on the sill
    dusk_parts_radiance=0.9,
    #  * ambient: the whole front wall (behind the home camera) and the ceiling as dim emitters,
    #    the room's own inter-reflection of the dusk light, which the closed, near-black bake room
    #    otherwise lacks. Mostly the front wall: a source beside the camera lights what the camera
    #    sees, so it lifts shadows without drawing new ones
    amb_front_w=4.0, amb_ceil_w=3.2, amb_color="#a9a39c",
    #  * floor fill: the ceiling's bounce, light-linked to the floor-level furniture only (CF_ONLY),
    #    and cool: dusk-lit walnut goes to a saturated (17, 2, 0), L 5, under a warm light
    cf_w=20.0, cf_color="#a8b0c0", cf_size=(3.6, 3.3), cf_z=2.64,
    #  * wall fills, light-linked to the walls (and skirting) only, warm grey so the blue paint
    #    reads slate rather than cobalt: (power W, at, aim, size). One into the corner behind the
    #    lamp (both walls at 45 deg, under the shelves, behind the monitor), one onto the far end
    #    of the window wall (TV, cork board)
    wf_color="#b3a594",
    wf_corner=(1.4, (1.50, 1.50, 1.30), (0.0, 0.0, 1.30), (1.2, 1.2)),
    wf_back=(1.2, (3.05, 2.30, 1.00), (3.05, 0.0, 0.35), (1.6, 1.0)),
    #  * under the bench, BOTH states (review defect 10): the rug's warm bounce into the void under
    #    the short arm, and a weak one under the long arm, so the legs, the power strip and the
    #    cables read instead of a flat black slab
    ud_w=8.0, ud_color="#b67a62", ud_at=(0.95, 1.40, 0.22), ud_size=(0.5, 1.2), ud_aim=(0.0, 1.40, 0.40),
    ud2_w=5.0, ud2_at=(1.20, 0.50, 0.20), ud2_size=(0.8, 0.3), ud2_aim=(1.20, 0.0, 0.35),
    # Second dusk set (after the first full build): in the browser the first set gave off/on 0.587
    # and 15.5 % of pixels under L 4, half of those walnut and black finishes. Lights that lift
    # what sits in the dark (the two linked fills below) and dimmer broad ones (front ambient,
    # moon and sky fill with the lamp off, the dusk pair) trade about 1 point of that share per
    # 1 L of frame mean; Cycles proxy 0.502 and 12.8 % (browser expected ~0.545 and ~13.4 %).
    #  * dark-finish fill: a neutral panel over the front wall, linked to the walnut and black
    #    finishes only (DK_ONLY: window frame, desk frame, pedestal, cabinet, black electronics),
    #    so they read as dark wood and black metal, not holes
    dk_w=32.0, dk_color="#b9bcc4",
    #  * the moon and the sky fill with the lamp off, as fractions of their lamp-on power (each is
    #    two lights, one per state, so the lamp-on bake does not change)
    moon_off_k=0.72, fill_off_k=0.5,    # look pass 6: the lamp-off moon 1250 -> 1750 W (the window lights the desk front)
    #  * low fill: a strip along the foot of the front wall, linked to the low dark surfaces the
    #    camera looks down onto (LF_ONLY: walls, floor, skirting, desk frame, pedestal, cabinet);
    #    the chair and the rug are left out (near the source; the rug is the brightest floor)
    lf_w=11.0, lf_color="#b3aca4", lf_z=0.35, lf_h=0.6,
    cf_skip=(),            # CF_ONLY names to leave out (tuning)
    # ---- look pass 6 (plan/reviews/look5-review.md)
    #  * Luca's night light (BOTH states): a plug-in night light on the side wall beside his bed
    #    (props/dressing.night_light, layout.NIGHT_LIGHT). A small point at the diffuser gives the
    #    halo on the wall, and a soft panel a hand's width off the wall, facing the corner, carries
    #    its reach over the bed, the lead and the board, so that corner has a pool of its own in
    #    both lamp states. The home camera never sees the side wall; from home only the bed-side
    #    floor and the cabinet's end pick it up, far below the desk pool
    nl_w=1.0, nl_k=2300, nl_off=0.075,              # point: watts, kelvin, distance off the wall
    nlb_w=5.0, nlb_size=(0.30, 0.22), nlb_off=0.22,  # panel: watts, size, distance off the wall
    nlb_aim=(3.90, 0.95, 0.80), nlb_spread_deg=110.0,
    #  * drawer fill (state 'on'): the locked drawer's close-up was L 12 and the pedestal read
    #    brighter with the lamp OFF (9.5 on, 18 off). A warm panel in front of the pedestal, linked
    #    to it and the drawer front only: the lamp's bounce off the rug
    dr_w=6.0, dr_color="#d9a37c", dr_at=(2.25, 1.45, 0.50), dr_size=(0.5, 0.4),
    #  * ball fill (state 'on'): the basketball's close-up was L 16. A soft warm spot from the
    #    room side onto the ball, the floor and the wall round it: the lamp's spill past the bench end
    bf_w=30.0, bf_k=2700, bf_at=(1.25, 3.20, 1.55), bf_cone_deg=22.0,
    #  * lamp-off walls: the low fill and the floor fill no longer light the walls or the skirting
    #    (the knee-hole wall and the skirting under the bench were brighter, and lavender, with the
    #    lamp off). The walls get a ceiling-level panel instead, linked to them only: brightest at
    #    the top, falling toward the floor, and shadowed by the bench top where the low fill was not
    wc_w=3.2, wc_color="#a59d97",
    #  * sill sheen (state 'off'): a spot from the moon's side, linked to the window's own parts
    #    only, so the sill board and the jambs carry the sky's light. Saturated blue on purpose:
    #    the light map is diffuse only, and walnut under a pale blue light stays brown; under this
    #    one the sill top reads as a cool grey strip
    ss_w=9000.0, ss_color="#5a86ff", ss_cone_deg=30.0,
    #  * the under-bench bounces with the lamp off, as a fraction of their lamp-on power
    ud_off_k=0.6,
    ud_skip_desk=True,
    # ---- look pass 7 (owner: warm, worn, lived-in): the walls are ochre-grey paper now (about 3x the
    # navy paint's albedo), so the lamp-off wall fills above are cut to match; the lamp's pool is wider
    # and deeper amber, the fill from behind the camera is a dim warm grey instead of sky blue (the
    # window is the room's one cool accent), and a string of small bulbs along the bench wall
    # (layout.STRING) glows in BOTH lamp states: a point every second bulb, a hand off the wall
    str_w=0.55, str_k=2200, str_off=0.085, str_radius=0.03,
    # ---- look pass 8 (walkable room): the front wall, the side wall and the ceiling are real now
    #  * the front-wall panels (dusk ambient, dark-finish fill, low fill) sit 10 cm off the wall (3-5
    #    cm before): the door's architrave and lever stand 2-6 cm proud of it
    front_off=0.10,
    #  * the hall light under the door (BOTH states): a thin warm panel in the 12 mm gap, facing the
    #    room, plus the live glow strip behind it (room.build_door) that the eye sees
    hl_w=0.35, hl_k=2600, hl_spread_deg=150.0,
    #  * near-side fill (per state): the CC0 furniture along the front wall stands where the front
    #    panels are, so they ignore it (lights._ignore); this soft ceiling-level panel, linked to the
    #    `near_*` models only, gives them the room's bounce instead (power W per state, at, aim, size)
    nf_on=7.0, nf_off=6.0, nf_color="#b7a894", nf_at=(1.55, 2.75, 2.55), nf_aim=(1.40, 3.35, 0.35), nf_size=(3.2, 1.0),
    #  * look pass 9, nightstand lamp off: its near-black lacquer read as a hole in the front wall (the
    #    near fill reaches it at a grazing angle). A soft warm panel above it, linked to it and what
    #    stands on it alone (power W, at, aim, size)
    ns_off=16.0, ns_color="#d2b89a", ns_at=(2.30, 3.05, 1.55), ns_aim=(2.32, 3.45, 0.50), ns_size=(0.7, 0.7),
)
WF_ONLY = ("walls",)
LF_ONLY = ("floor", "desk_frame", "drawers", "drawer", "cabinet", "cabinet_hardware")
DK_ONLY = ("window", "desk_frame", "drawers", "drawer", "cabinet", "cabinet_hardware", "tv", "speaker", "monitor",
           "lamp", "laptop")
CF_ONLY = ("floor", "rug", "rug_fringe", "desk", "desk_frame", "drawers", "drawer", "cabinet", "cabinet_hardware", "chair",
           "chair_hoodie", "luca_bed", "tv")


# gate A: no lamp light on the rug. These objects get no DIRECT light from the lamp lights (Cycles
# light linking, honoured by the bake); the lamp's bounce off the desk still reaches them
LAMP_DARK = ("floor", "rug", "rug_fringe")
# the window's own parts: no direct light from the window light or the moon (see window_sky_radiance)
WINDOW_PARTS = ("window", "blind", "blind_roller")
# look pass 4: the lamp's shade takes no direct window light or moonlight either. 0.6 m from the
# window light its terracotta outside baked as a bright orange cone with the lamp off, so the
# lamp read half lit in the dark room; now it is lit by the fill, the bounce and (lamp on) its
# own bulb, and reads plainly dark when off
SHADE_DARK = ("lamp__shade",)


def _unlit_by(lights, names, coll_name="lamp_receivers"):
    import bpy
    coll = bpy.data.collections.new(coll_name)    # not linked to the scene: never exported
    for n in names:
        ob = bpy.data.objects.get(n)
        assert ob is not None, f"lights: light-linking target {n!r} missing"
        coll.objects.link(ob)
    for co in coll.collection_objects:
        co.light_linking.link_state = "EXCLUDE"          # only exclusions: everything else stays lit
    for lo in lights:
        lo.light_linking.receiver_collection = coll


def _only_lit(light, names):
    """Light linking with INCLUDE: only these objects receive `light`'s direct light."""
    import bpy
    coll = bpy.data.collections.new(f"{light.name}_receivers")
    for n in names:
        ob = bpy.data.objects.get(n)
        assert ob is not None, f"lights: light-linking target {n!r} missing"
        coll.objects.link(ob)
    for co in coll.collection_objects:
        co.light_linking.link_state = "INCLUDE"
    light.light_linking.receiver_collection = coll


def _ignore(lights, names, tag):
    """Look pass 8: these lights neither light nor are shadowed by `names` (light AND shadow
    linking, exclusion). For the stand-in panels along the front wall, which the near-side
    furniture now stands in front of: they keep lighting the room as the 'light from behind the
    camera' they always were, and the bed does not take a hot spot from a panel 7 cm behind it."""
    import bpy
    names = [n for n in names if bpy.data.objects.get(n) is not None]
    if not names:
        return
    coll = bpy.data.collections.new(f"{tag}_ignore")
    for n in names:
        coll.objects.link(bpy.data.objects[n])
    for co in coll.collection_objects:
        co.light_linking.link_state = "EXCLUDE"
    for lo in lights:
        ll = lo.light_linking
        if ll.receiver_collection is None:
            ll.receiver_collection = coll
        ll.blocker_collection = coll


def _hide_from_camera(o):
    o.visible_camera = False
    o.visible_glossy = False
    o.visible_transmission = False
    return o


def _aim(o, target):
    o.rotation_euler = (Vector(target) - o.location).to_track_quat("-Z", "Y").to_euler()
    return o


def build(lamp_rig):
    """lamp_rig: props.lamp.rig() (room coordinates). Returns the light objects."""
    import math
    import bpy
    out = []
    lamp = C.light("lamp_light", "SPOT", lamp_rig["bulb"], power=LV["lamp_w"], kelvin=LV["lamp_k"],
                   radius=LV["lamp_radius"], states="on")
    lamp.data.spot_size = math.radians(LV["lamp_cone_deg"])
    lamp.data.spot_blend = LV["lamp_blend"]
    if "axis" in lamp_rig:
        axis = Vector(lamp_rig["axis"]).normalized()
    else:
        axis = (Vector(lamp_rig.get("aim", LY.LAMP["aim"])) - Vector(lamp_rig["bulb"])).normalized()
    lamp.rotation_euler = axis.to_track_quat("-Z", "Y").to_euler()
    out.append(lamp)
    glow_at = Vector(lamp_rig["bulb"]) - axis * 0.035
    glow = C.light("lamp_glow", "POINT", tuple(glow_at), power=LV["glow_w"], kelvin=LV["lamp_k"], radius=0.012,
                   states="on")
    out.append(_hide_from_camera(glow))
    _unlit_by((lamp, glow), LAMP_DARK)
    # the lamp's bounce, via the ceiling only (light-linked): above the shade, pointing up
    top = Vector(lamp_rig.get("apex", lamp_rig["bulb"])) + Vector((0.0, 0.0, 0.06))
    ceil = C.light("lamp_ceiling", "SPOT", tuple(top), power=LV["ceil_w"], kelvin=LV["ceil_k"], radius=0.25,
                   states="on")
    ceil.data.spot_size = math.radians(LV["ceil_cone_deg"])
    ceil.data.spot_blend = 1.0
    _aim(ceil, LV["ceil_aim"])                     # shines along its -Z: up, toward the bench corner
    _only_lit(ceil, ("ceiling",))
    out.append(_hide_from_camera(ceil))
    wide = C.light("lamp_ceiling_wide", "SPOT", tuple(top), power=LV["ceil_wide_w"], kelvin=LV["ceil_k"], radius=0.25,
                   states="on")
    wide.data.spot_size = math.radians(170.0)
    wide.data.spot_blend = 1.0
    wide.rotation_euler = Vector((0, 0, 1)).to_track_quat("-Z", "Y").to_euler()
    _only_lit(wide, ("ceiling",))
    out.append(_hide_from_camera(wide))

    W = LY.WINDOW
    wc = Vector(((W["x0"] + W["x1"]) / 2, -0.10, (W["z0"] + W["z1"]) / 2))
    # look pass 5: state 'on' only; with the lamp off the dusk pair below takes its place
    win = C.light("window_light", "AREA", tuple(wc), power=LV["window_w"],
                  size=(W["x1"] - W["x0"], W["z1"] - W["z0"]), rot_deg=(90, 0, 0), states="on")
    assert light_dir_ok(win, (1.45, 2.0, 1.0)), "window light must face into the room"
    win.data.use_temperature = False
    win.data.color = M.srgb(LV["window_color"])
    win.data.spread = math.radians(LV["window_spread_deg"])
    out.append(_hide_from_camera(win))

    d = Vector(LV["moon_dir"]).normalized()
    moons = []
    # look pass 5: with the lamp off the moon and the sky fill are their own, dimmer, lights
    # (moon_off_k, fill_off_k), so the dark room keeps its lamp-on/lamp-off ratio near 1:2
    for name, k, st in ((("moon_light", 1.0, None),) if LV["moon_off_k"] == 1.0 else
                        (("moon_light", 1.0, "on"), ("moon_light_off", LV["moon_off_k"], "off"))):
        moon = C.light(name, "SPOT", tuple(wc - d * LV["moon_dist"]), power=LV["moon_w"] * k,
                       radius=LV["moon_radius"], states=st)
        moon.data.spot_size = math.radians(LV["moon_spot_deg"])
        moon.data.spot_blend = LV["moon_blend"]
        moon.data.use_temperature = False
        moon.data.color = M.srgb(LV["moon_color"])
        moon.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        assert light_dir_ok(moon, (1.45, 2.0, 0.5)), "moon light must point into the room"
        out.append(_hide_from_camera(moon))
        moons.append(moon)
    _unlit_by((win, *moons), WINDOW_PARTS + SHADE_DARK, "window_receivers")
    area_m2 = (W["x1"] - W["x0"]) * (W["z1"] - W["z0"])
    wsky = C.light("window_sky", "AREA", tuple(wc), power=LV["window_sky_radiance"] * math.pi * area_m2,
                   size=(W["x1"] - W["x0"], W["z1"] - W["z0"]), rot_deg=(90, 0, 0))
    wsky.data.use_temperature = False
    wsky.data.color = M.srgb(LV["window_color"])
    _only_lit(wsky, WINDOW_PARTS)
    out.append(_hide_from_camera(wsky))

    for name, k, st in ((("sky_fill", 1.0, None),) if LV["fill_off_k"] == 1.0 else
                        (("sky_fill", 1.0, "on"), ("sky_fill_off", LV["fill_off_k"], "off"))):
        fill = C.light(name, "AREA", LV["fill_at"], power=LV["fill_w"] * k, size=LV["fill_size"], states=st)
        _aim(fill, LV["fill_aim"])
        fill.data.use_temperature = False
        fill.data.color = M.srgb(LV["fill_color"])
        out.append(_hide_from_camera(fill))

    hall = C.light("hall_spill", "SPOT", LV["hall_at"], power=LV["hall_w"], kelvin=LV["hall_k"], radius=0.35,
                   states="on")
    hall.data.spot_size = math.radians(LV["hall_cone_deg"])
    hall.data.spot_blend = 1.0
    _aim(hall, LV["hall_aim"])
    out.append(_hide_from_camera(hall))

    # ---- look pass 5: the dusk set (state 'off'; the under-bench bounce in both; see LV)
    def area(name, at, power, size, color, *, aim=None, rot=(0, 0, 0), states="off"):
        lo = C.light(name, "AREA", at, power=power, size=size, rot_deg=rot, states=states)
        if aim is not None:
            _aim(lo, aim)
        lo.data.use_temperature = False
        lo.data.color = M.srgb(color)
        out.append(_hide_from_camera(lo))
        return lo

    hz = (W["z1"] - W["z0"]) / 2
    dusk = []
    for key, z in (("low", W["z0"] + hz / 2), ("high", W["z0"] + hz * 1.5)):
        dl = area(f"dusk_window_{key}", (wc.x, wc.y, z), LV[f"dusk_{key}_w"], (W["x1"] - W["x0"], hz),
                  LV[f"dusk_{key}_color"], rot=(90, 0, 0))
        dl.data.spread = math.radians(LV["dusk_spread_deg"])
        assert light_dir_ok(dl, (1.45, 2.0, 1.0)), "dusk window light must face into the room"
        dusk.append(dl)
    _unlit_by(dusk, WINDOW_PARTS + SHADE_DARK, "dusk_receivers")
    dparts = area("dusk_window_parts", tuple(wc), LV["dusk_parts_radiance"] * math.pi * area_m2,
                  (W["x1"] - W["x0"], W["z1"] - W["z0"]), LV["dusk_low_color"], rot=(90, 0, 0))
    _only_lit(dparts, WINDOW_PARTS)
    R = LY.ROOM
    front = area("dusk_ambient_front", (R["w"] / 2, R["d"] - LV["front_off"], R["h"] / 2), LV["amb_front_w"],
                 (R["w"] - 0.1, R["h"] - 0.1), LV["amb_color"], rot=(-90, 0, 0))
    assert light_dir_ok(front, (1.5, 1.0, 1.0)), "front ambient must face into the room"
    area("dusk_ambient_ceiling", (R["w"] / 2, R["d"] / 2, R["h"] - 0.03), LV["amb_ceil_w"],
         (R["w"] - 0.1, R["d"] - 0.1), LV["amb_color"])             # AREA lights face -Z: down
    cf = area("dusk_floor_fill", (R["w"] / 2, R["d"] / 2, LV["cf_z"]), LV["cf_w"], LV["cf_size"], LV["cf_color"])
    _only_lit(cf, [n for n in CF_ONLY if bpy.data.objects.get(n) is not None and n not in LV["cf_skip"]])
    for key in ("corner", "back"):
        pw, at, aim, size = LV[f"wf_{key}"]
        _only_lit(area(f"dusk_wall_fill_{key}", at, pw, size, LV["wf_color"], aim=aim), WF_ONLY)
    if LV["dk_w"] > 0:
        dk = area("dusk_dark_fill", (R["w"] / 2, R["d"] - LV["front_off"], R["h"] / 2), LV["dk_w"],
                  (R["w"] - 0.1, R["h"] - 0.1), LV["dk_color"], rot=(-90, 0, 0))
        _only_lit(dk, [n for n in DK_ONLY if bpy.data.objects.get(n) is not None])
    if LV["lf_w"] > 0:
        lf = area("dusk_low_fill", (R["w"] / 2, R["d"] - LV["front_off"], LV["lf_z"]), LV["lf_w"],
                  (R["w"] - 0.1, LV["lf_h"]), LV["lf_color"], rot=(-90, 0, 0))
        _only_lit(lf, [n for n in LF_ONLY if bpy.data.objects.get(n) is not None])
    # look pass 6: the bench top takes none of this light. Its lower front bevel, 4 mm of walnut
    # facing down and out, caught the panel half a metre below it and baked as a thin gold line
    # under the long arm's front edge (review defect 5 residue)
    uds = []
    for sfx, k, st in (("", 1.0, "on"), ("_off", LV["ud_off_k"], "off")):
        uds.append(area("under_desk_bounce" + sfx, LV["ud_at"], LV["ud_w"] * k, LV["ud_size"], LV["ud_color"],
                        aim=LV["ud_aim"], states=st))
        uds.append(area("under_desk_bounce_long" + sfx, LV["ud2_at"], LV["ud2_w"] * k, LV["ud2_size"], LV["ud_color"],
                        aim=LV["ud2_aim"], states=st))
    if LV["ud_skip_desk"]:
        _unlit_by(uds, ("desk",), "under_desk_receivers")

    # ---- look pass 6 (see LV)
    if LV["wc_w"] > 0:
        wcl = area("dusk_wall_ceiling", (R["w"] / 2, R["d"] / 2, R["h"] - 0.04), LV["wc_w"],
                   (R["w"] - 0.1, R["d"] - 0.1), LV["wc_color"])
        _only_lit(wcl, ("walls",))
    if LV["ss_w"] > 0:
        ss = C.light("dusk_sill_sheen", "SPOT", tuple(wc - d * LV["moon_dist"]), power=LV["ss_w"],
                     radius=LV["moon_radius"], states="off")
        ss.data.spot_size = math.radians(LV["ss_cone_deg"])
        ss.data.spot_blend = 0.8
        ss.data.use_temperature = False
        ss.data.color = M.srgb(LV["ss_color"])
        ss.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        _only_lit(ss, WINDOW_PARTS)
        out.append(_hide_from_camera(ss))
    NL = LY.NIGHT_LIGHT
    nx, ny, nz = NL["at"]
    if LV["nl_w"] > 0:
        nl = C.light("night_light", "POINT", (nx - LV["nl_off"], ny, nz + 0.035), power=LV["nl_w"], kelvin=LV["nl_k"],
                     radius=0.018)
        skip = [n for n in ("dressing_night_light", "dressing_night_light_glow") if bpy.data.objects.get(n) is not None]
        if skip:
            _unlit_by((nl,), skip, "night_light_receivers")
        out.append(_hide_from_camera(nl))
    if LV["nlb_w"] > 0:
        nb = C.light("night_light_reach", "AREA", (nx - LV["nlb_off"], ny, nz + 0.05), power=LV["nlb_w"],
                     kelvin=LV["nl_k"], size=LV["nlb_size"])
        _aim(nb, LV["nlb_aim"])
        nb.data.spread = math.radians(LV["nlb_spread_deg"])
        out.append(_hide_from_camera(nb))
    if LV["dr_w"] > 0:
        dr = area("drawer_fill", LV["dr_at"], LV["dr_w"], LV["dr_size"], LV["dr_color"],
                  aim=(LY.PROPS["drawer"]["at"][0], LY.PROPS["drawer"]["at"][1], 0.30), states="on")
        _only_lit(dr, [n for n in ("drawers", "drawer") if bpy.data.objects.get(n) is not None])
    if LV["bf_w"] > 0:
        bx, by, _bz = LY.PROPS["basketball"]["at"]
        bf = C.light("ball_fill", "SPOT", LV["bf_at"], power=LV["bf_w"], kelvin=LV["bf_k"], radius=0.20, states="on")
        bf.data.spot_size = math.radians(LV["bf_cone_deg"])
        bf.data.spot_blend = 1.0
        _aim(bf, (bx, by, 0.12))
        _unlit_by((bf,), ("rug", "rug_fringe"), "ball_fill_receivers")
        out.append(_hide_from_camera(bf))

    if LV["str_w"] > 0:
        _pts, bulbs = LY.string_path()
        sl = []
        for k, (x, y, z) in enumerate(bulbs[::2]):
            lo = C.light(f"string_light_{k}", "POINT", (LV["str_off"], y, z - 0.03), power=LV["str_w"], kelvin=LV["str_k"],
                         radius=LV["str_radius"])
            sl.append(_hide_from_camera(lo))
        skip = [n for n in ("dressing_string_wire",) if bpy.data.objects.get(n) is not None]
        if skip:
            _unlit_by(sl, skip, "string_receivers")
        out += sl
    if LV["hl_w"] > 0:
        D = LY.DOOR
        hl = C.light("door_hall_leak", "AREA", ((D["x0"] + D["x1"]) / 2, R["d"] + 0.028, 0.0145), power=LV["hl_w"],
                     kelvin=LV["hl_k"], size=(D["x1"] - D["x0"] - 0.01, 0.010), rot_deg=(-90, 0, 0))
        hl.data.spread = math.radians(LV["hl_spread_deg"])
        assert light_dir_ok(hl, (3.0, 2.0, 0.0)), "hall leak must face into the room"
        skip = [n for n in ("door", "door__gap_glow") if bpy.data.objects.get(n) is not None]
        if skip:
            _unlit_by((hl,), skip, "hall_leak_receivers")
        out.append(_hide_from_camera(hl))
    near = [o.name for o in bpy.context.scene.objects if o.name.startswith("near_") and o.type == "MESH"]
    panels = [bpy.data.objects[n] for n in ("dusk_ambient_front", "dusk_dark_fill", "dusk_low_fill")
              if bpy.data.objects.get(n) is not None]
    _ignore(panels, near, "front_panels")
    if near:
        for st in ("on", "off"):
            nf = area(f"near_fill_{st}", LV["nf_at"], LV[f"nf_{st}"], LV["nf_size"], LV["nf_color"], aim=LV["nf_aim"],
                      states=st)
            _only_lit(nf, near)
    if bpy.data.objects.get("near_nightstand") is not None:
        ns = area("near_stand_off", LV["ns_at"], LV["ns_off"], LV["ns_size"], LV["ns_color"], aim=LV["ns_aim"], states="off")
        _only_lit(ns, [n for n in ("near_nightstand", "near_multimeter") if bpy.data.objects.get(n) is not None])
    M.world(LV["world"], LV["world_strength"])
    return out


def light_dir_ok(obj, toward):
    """True if an area/spot light at obj faces `toward` (its -Z axis points at it)."""
    d = (Vector(toward) - obj.location).normalized()
    ax = obj.rotation_euler.to_matrix() @ Vector((0, 0, -1))
    return ax.dot(d) > 0
