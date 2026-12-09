"""Where everything goes: the single source for positions (room-src/README.md).

Units metres, Blender axes (plan/contract.md): origin on the floor at the inner corner of the
back (window) wall, plane y = 0, and the left (bench) wall, plane x = 0. +Y into the room, +Z up.

Every prop and furniture piece is built in LOCAL space (base centre at the origin on z = 0,
front toward local -Y; wall-mounted pieces have their back on the local y = 0 plane) and moved
here by lib.prop.place(objs, at, yaw, tilt, roll). `yaw` (degrees, about +Z) turns the local
front -Y to world (sin yaw, -cos yaw): yaw 180 faces +Y (into the room, e.g. on the back wall),
yaw 90 faces +X (on the left wall, toward the window side of the room).

Sources: plan/room-spec.md sections 2-4, the greybox agent's recorded nudges
(.work/greybox/run_meta.json) and plan/reviews/gate-a.md. Changes from the spec are listed in
NUDGES with the reason.
"""
from __future__ import annotations

ROOM = dict(w=3.9, d=3.6, h=2.7, wall=0.12)
# the right wall (x = w) is built from the back corner to this y; past it only a bounce-only wall.
# Look pass 3: 1.70 -> 2.50, so the About frame (square on to Luca's corner) can orbit without
# looking past the wall's end; the home camera never sees this wall
RIGHT_STUB = 2.50

# Look pass 8 (walkable room): the room is closed. The front wall (plane y = d, behind the home
# camera) carries the door: a closed four-panel door in a painted frame, hinged at its x1 edge
# (the side-wall end), opening INTO the room; a warm hall light leaks under it. x0..x1 is the clear
# opening (the leaf), the architrave adds `casing` on each side. DOOR_SWING is the floor the leaf
# sweeps when it opens (x0..x1, y d - (x1 - x0)..d): keep furniture out of it.
DOOR = dict(wall="front", x0=2.72, x1=3.54, h=2.04, casing=0.07, hinge="x1", opens="in")
DOOR_SWING = ((DOOR["x0"], ROOM["d"] - (DOOR["x1"] - DOOR["x0"])), (DOOR["x1"], ROOM["d"]))
# the ceiling light fitting (centre, room coordinates; a flush drum on the ceiling, never lit)
CEILING_LIGHT = dict(at=(1.95, 1.80), r=0.17)
# imported models (lib/imported.py): list of dicts for imported.import_model (name, path, at, yaw,
# atlas, lm_density, size, ...). Example (no third-party file ships in this pass):
#   IMPORTS = [dict(name="near_chest", path=".work/assets/chest.glb", at=(1.10, 3.30, 0.0), yaw=180,
#                   atlas="furniture", lm_density=0.8, size=(0.90, 0.45, 0.80))]
IMPORTS = []

# window opening in the back wall (spec section 2)
# blind_z0 = top of the blind's bottom bar, blind_z1 = underside of its cassette (look pass 2:
# rolled up from z 1.825 so the panes show more sky)
WINDOW = dict(x0=0.78, x1=2.12, z0=1.02, z1=2.18, mullion_x=1.45, frame=0.06, sill_z=1.00, sill_depth=0.16,
              blind_z0=1.965, blind_z1=2.105)

DESK_Z = 0.75          # desk top surface
CHAIR_AT, CHAIR_YAW = (2.15, 1.55, 0.0), 88
SHELF_A = dict(x0=0.0, x1=0.24, y0=0.80, y1=2.10, z=1.42, t=0.03)
SHELF_B = dict(x0=0.0, x1=0.22, y0=1.00, y1=1.90, z=1.86, t=0.03)

# furniture: at = base point of the piece (see each builder), yaw in degrees
FURNITURE = {
    "desk": dict(at=(0.0, 0.0, 0.0), yaw=0),            # built in room coordinates (L-shape)
    "drawers": dict(at=(1.92, 0.36, 0.0), yaw=180),     # front at y 0.66
    # look pass 3 (review defect 4): swung 40 deg toward the window desk (seat facing the picture's
    # left, the backrest about 50 deg off the camera instead of square-on) and slid ~40 cm to the
    # picture's left, so the mug, the keyboard and the lamp pool are clear from home
    "chair": dict(at=CHAIR_AT, yaw=CHAIR_YAW),
    "shelf_a": dict(at=(0.0, 1.45, 1.42), yaw=90),      # back on the left wall, board bottom at z 1.42
    "shelf_b": dict(at=(0.0, 1.45, 1.86), yaw=90),
    "cabinet": dict(at=(2.72, 0.22, 0.0), yaw=180),
}

RUG = dict(centre=(1.75, 1.55), size=(2.0, 1.4), yaw=8.0, t=0.012)

# Lamp (gate A change 5: two-arm design; aim kept on the desk corner so nothing spills on the rug).
# Points are in room coordinates; the lamp is built around them (props/lamp.py).
LAMP = dict(base=(0.50, 0.42, 0.75), elbow=(0.40, 0.33, 1.13), shade=(0.62, 0.60, 1.17),
            aim=(0.47, 0.70, 0.75))

# Props: at = base point in room coordinates (bottom centre; for wall pieces the bottom centre
# of the back plane), yaw/tilt/roll in degrees.
PROPS = {
    "monitor": dict(at=(1.10, 0.22, DESK_Z), yaw=168),
    # hangs over the monitor's top-right corner (greybox rot (0, 14, -12))
    "eeg_headset": dict(at=(1.33, 0.205, 1.055), yaw=168, roll=-14),
    # look pass 2: 2.5 cm off the wall (the rebuilt drone is 0.28 m across; at x 0.12 its rotor
    # guard went 2 cm into the wall and no camera frame could see it whole)
    "drone": dict(at=(0.145, 1.30, SHELF_B["z"] + SHELF_B["t"]), yaw=105),
    # look pass 4: against the wall under its certificate (where the component drawers stood), at
    # the pool's far soft edge. At (0.35, 1.00) its top still took L 43-58 in the bake and its
    # shell read white from home. Look pass 5: the open cuff lies across the bench, 70 deg off the
    # wall (yaw 126 + its own 34 deg turn), ball end at the wall; home and its close-up see the
    # opening and the elbow end three-quarter on. Its dark back faces the lamp
    "rehab_controller": dict(at=(0.135, 1.00, DESK_Z), yaw=126),
    "teer_device": dict(at=(0.26, 1.28, DESK_Z), yaw=90),
    # look pass 3: 3.5 cm off the Lego's wall; look pass 5: 4 cm further toward the teer box, so the
    # Lego set (now square to the bench) stands 4.5 cm clear of it (review defect 5)
    "laptop": dict(at=(0.34, 1.605, DESK_Z), yaw=70),
    "helmet": dict(at=(2.48, 0.0, 1.36), yaw=180),
    "reaction_timer": dict(at=(1.52, 0.52, DESK_Z), yaw=160),
    # gate A changes 9 and the clone test: off the sill (the plant left of the window echoed the
    # reference, and the Pi sat behind the plant); now on the upper shelf, Pi beside the plant
    "hydro_rig": dict(at=(0.11, 1.68, SHELF_B["z"] + SHELF_B["t"]), yaw=90),
    "phone": dict(at=(1.72, 0.30, DESK_Z), yaw=158),
    "wall_screen": dict(at=(0.36, 0.0, 1.28), yaw=180),
    "drawer": dict(at=(1.92, 0.66, 0.24), yaw=180),      # middle drawer front of the drawer unit
    "books": dict(at=(0.125, 1.34, SHELF_A["z"] + SHELF_A["t"]), yaw=90),
    # look pass 11: an old box CRT (0.46 x 0.36 deep): 1.5 cm further out so its back clears the wall
    "tv": dict(at=(2.72, 0.215, 0.48), yaw=177),
    # look pass 3: off the desk corner, where it sat right behind the lamp from home (one merged
    # silhouette, and its close-up was blocked by the shade); now on the book shelf past the books
    "speaker": dict(at=(0.115, 1.985, SHELF_A["z"] + SHELF_A["t"]), yaw=96),
    # look pass 5 (review defect 5): turned square to the bench (yaw 118 put the baseplate's corner
    # past the bench's end) and its loose parts moved onto the plate; the facade faces the room
    "lego": dict(at=(0.385, 1.995, DESK_Z), yaw=96),
    "mug": dict(at=(0.80, 0.50, DESK_Z), yaw=200),
    # greybox nudge +0.09 x (cleared the cabinet). Look pass 6 (review defect 10, the cream sliver
    # at the home frame's bottom-left corner at 16:10): 32 cm out of the corner along the side wall
    # and 4 cm toward it, under the cork board; no ray of the home frame reaches it at 16:9 or 16:10
    # (.work/look6/tools/homevis.py). Its hook and lead stay on the back wall (luca_bed.HY)
    "luca_bed": dict(at=(3.51, 0.84, 0.0), yaw=180),
    # look pass 5: off the window wall onto the side wall above the bed (yaw 270 faces -X). On the
    # window wall it was a sliver at the home frame's left edge (review defect 10) and the About
    # frame could not hold it and the bed without a blank side wall filling a third of the picture
    # look pass 6: 44 cm lower (a dog's board at a dog's height). At z 1.02 the board, the lead and
    # the bed spanned 45 degrees of height from anywhere in the room, so no About frame could hold
    # them without the TV; now they fit a 38 degree frame aimed at the side wall
    "luca_board": dict(at=(3.9, 0.95, 0.58), yaw=270),
    # look pass 4: fully inside the home frame (it was a quarter cut by the bottom-right corner):
    # at the bench's far end by the wall, ~75 px clear of the edges at 2000x1125 and 1440x900
    "basketball": dict(at=(0.20, 2.25, 0.0), yaw=30),
    "envelope": dict(at=(1.95, 0.56, DESK_Z), yaw=168),
    # leans on the sill board's front edge (y 0.16, z 0.99-1.02); the spec's y 0.10 put its top
    # inside the sill board
    "cv_clipboard": dict(at=(2.05, 0.257, DESK_Z), yaw=180),
    "photo_frame": dict(at=(0.52, 0.14, DESK_Z), yaw=155),
    "lamp": dict(at=LAMP["base"], yaw=0),
    "clock": dict(at=(0.36, 0.0, 1.85), yaw=180),
}

# Look pass 6: Luca's plug-in night light on the side wall (x = w), between his board and the
# wall's end; at = centre of its back on the wall. The fixture is props/dressing.night_light, its
# light lights.py (both lamp states)
NIGHT_LIGHT = dict(at=(ROOM["w"], 1.75, 0.30))

# Set dressing (props/dressing.py): at, yaw. No prop tag.
DRESSING = {
    "keyboard": dict(at=(1.10, 0.50, DESK_Z), yaw=176),
    "mouse": dict(at=(1.355, 0.45, DESK_Z), yaw=172),       # look pass 3: off the reaction timer's case
    # look pass 4: into the dim back corner behind the lamp; at (0.25, 0.60) their page edges faced
    # the bulb from 0.4 m and baked at the codec's cap (the glowing bar in the pool)
    "notebooks": dict(at=(0.28, 0.20, DESK_Z), yaw=195),
    "pen_pot": dict(at=(1.42, 0.10, DESK_Z), yaw=0),
    "tape": dict(at=(1.30, 0.66, DESK_Z), yaw=0),
    "breadboard_1": dict(at=(0.58, 1.58, DESK_Z), yaw=92),
    "breadboard_2": dict(at=(0.56, 1.195, DESK_Z), yaw=88),  # look pass 4: 15.5 cm on, clear of the pool, 7 mm off the iron stand
    "multimeter": dict(at=(0.10, 1.45, DESK_Z), yaw=90),
    "solder": dict(at=(0.58, 1.80, DESK_Z), yaw=0),
    "iron": dict(at=(0.56, 1.34, DESK_Z), yaw=90),
    "component_drawers": dict(at=(0.08, 0.24, DESK_Z), yaw=90),   # look pass 4: back corner (the rehab cuff took its place)
    "power_strip": dict(at=(0.36, 1.30, 0.0), yaw=90),
    # look pass 5 (review defect 10, the left desk read curated-tidy): an open notebook with a second
    # pen between the timer and the envelope, a sticky-note pad in front of the timer
    "open_notebook": dict(at=(1.715, 0.525, DESK_Z), yaw=96),
    "sticky_pad": dict(at=(1.42, 0.665, DESK_Z), yaw=8),
    # look pass 3: framed 10-20 chart on the window wall between the cork board and the helmet
    # (at = bottom centre of the frame, back on the wall)
    "print": dict(at=(2.86, 0.0, 1.27)),
}

# Look pass 7: prints and taped sheets on the walls (props/dressing.wall_prints):
# (cell in lib/prints.POSTERS, wall, centre along the wall, centre z, roll in degrees: nothing hangs true)
WALL_PRINTS = [
    ("blueprint", "left", 0.97, 1.155, -2.2),      # where the certificate hung
    ("eeg", "left", 0.41, 1.76, 1.6),
    ("sheet", "left", 1.745, 1.20, 3.2),
    ("calendar", "left", 2.27, 1.52, -1.8),
    ("neuron", "back", 2.50, 1.89, 2.4),
    ("bands", "back", 2.86, 1.85, -3.1),
]
# a string of small warm bulbs pinned along the bench wall above the shelves (dressing.string_lights,
# lights.py): pins (y, z) on the wall x = 0; the wire sags between them
STRING = dict(pins=[(0.10, 2.30), (0.62, 2.36), (1.18, 2.31), (1.74, 2.37), (2.30, 2.30), (2.74, 2.35)], sag=0.085,
              pitch=0.155, off=0.014)


def string_path(n=14):
    """Points (x, y, z) of the wire, and the bulbs hanging under it every `pitch` metres."""
    import math
    S = STRING
    pts = []
    for (y0, z0), (y1, z1) in zip(S["pins"], S["pins"][1:]):
        for k in range(n):
            t = k / n
            pts.append((S["off"], y0 + (y1 - y0) * t, z0 + (z1 - z0) * t - S["sag"] * 4 * t * (1 - t)))
    pts.append((S["off"], S["pins"][-1][0], S["pins"][-1][1]))
    bulbs, acc = [], S["pitch"] * 0.5
    for a, b in zip(pts, pts[1:]):
        d = math.dist(a, b)
        while acc < d:
            t = acc / d
            bulbs.append(tuple(a[i] + (b[i] - a[i]) * t for i in range(3)))
            acc += S["pitch"]
        acc -= d
    return pts, bulbs


# floor clutter (dressing.py): heaps of clothes (centre x, y, size, colour, seed) and loose sheets
CLOTHES = [((1.12, 1.80), (0.46, 0.36), "#a48a52", 3), ((2.50, 0.95), (0.42, 0.32), "#7d8f86", 8),
           ((0.44, 2.30), (0.34, 0.28), "#8c7f6c", 5)]
LOOSE_SHEETS = [(0.66, 2.06, 14), (0.74, 2.00, -22), (0.60, 1.98, 41), (0.80, 2.12, 73), (2.92, 1.02, -12)]

# sticky notes: (surface, a, z, rot, colour) - back wall a = x, left wall a = y
NOTES = [
    # look pass 3: the back-wall column 2 cm further from the window casing (it clipped its edge)
    ("back", 0.635, 1.41, 4, "note_y"), ("back", 0.655, 1.31, -6, "cream"), ("back", 0.64, 1.20, 3, "ember"),
    ("back", 0.652, 1.09, -3, "note_y"),
    ("left", 1.22, 1.13, 5, "cream"), ("left", 1.33, 1.21, -4, "note_y"), ("left", 1.50, 1.09, 7, "ember"),
]

NUDGES = [
    {"id": "chair", "delta_m": [0.15, -0.02, 0.0], "why": "greybox nudge (+0.11, -0.10) for camera B, then gate A change 6: "
                                                         "turned to yaw 128 (seat three-quarter to camera) and moved 4 cm toward the bench"},
    {"id": "luca_bed", "delta_m": [0.09, 0.0, 0.0], "why": "greybox: cleared the cabinet corner"},
    {"id": "lamp aim", "delta_m": [-0.15, 0.04, 0.0], "why": "greybox moved the aim onto the corner; gate A change 5 kills the rug spill"},
    {"id": "hydro_rig", "delta_m": "sill x 1.80 -> shelf_b y 1.68", "why": "gate A change 9 and the clone test (plant left of the window)"},
    {"id": "cv_clipboard", "delta_m": [0.0, 0.157, 0.0], "why": "its top was inside the sill board; now leans on the sill's front edge"},
    {"id": "eeg_headset", "delta_m": [0.0, -0.005, -0.015], "why": "rim sits on the monitor corner"},
    {"id": "reaction_timer", "delta_m": "yaw 15 -> 20 deg", "why": "faces the home camera a little more"},
    {"id": "tv", "delta_m": "yaw 10 -> 3 deg", "why": "faces the home camera"},
    {"id": "drone", "delta_m": [0.025, 0.0, 0.0], "why": "look pass 2: the rebuilt drone is 0.28 m across; at x 0.12 its "
                                                         "rotor guard sat 2 cm inside the wall and no camera frame was clear"},
    {"id": "notebooks", "delta_m": [-0.05, -0.02, 0.0], "why": "look pass 2: out of the centre of the lamp pool (v1's "
                                                                "glowing slab)"},
    {"id": "blind", "delta_m": "bottom z 1.825 -> 1.965", "why": "look pass 2: rolled up so the panes show more sky"},
    {"id": "rehab_controller", "delta_m": [-0.01, 0.08, 0.0], "why": "look pass 2: its white case sat in the lamp pool's "
                                                                       "hot centre and bloomed like a light source"},
    {"id": "chair", "delta_m": "(2.00, 1.10) yaw 128 -> (2.15, 1.55) yaw 88", "why": "look pass 3: turned 40 degrees "
                                                                                      "toward the long arm and pulled back so mug, "
                                                                                      "keyboard, pool and drawer plate show from home"},
    {"id": "rehab_controller", "delta_m": "(0.35, 1.00) -> (0.075, 0.955)", "why": "look pass 4: out of the lamp pool, to the "
                                                                                  "wall under its certificate (soft edge)"},
    {"id": "notebooks", "delta_m": "(0.25, 0.60) -> (0.28, 0.20)", "why": "look pass 4: out of the pool (glowing bar)"},
    {"id": "component_drawers", "delta_m": "(0.08, 0.93) -> (0.08, 0.24)", "why": "look pass 4: the rehab cuff took its place"},
    {"id": "breadboard_2", "delta_m": [0.0, 0.155, 0.0], "why": "look pass 4: its white board read near-white at the pool's edge; moved clear of it"},
    {"id": "speaker", "delta_m": "desk behind the lamp -> shelf A y 1.985", "why": "look pass 3: separated from the lamp "
                                                                                 "silhouette (review 9)"},
    {"id": "laptop", "delta_m": [0.0, -0.035, 0.0], "why": "look pass 3: 3.5 cm off the Lego's wall"},
]
