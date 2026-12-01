# Room spec v1 (T-101)

Written 2026-11-17 by the orchestrator. Units are metres, Blender axes per `plan/contract.md`:
origin on the floor at the inner corner where the **back wall** (window wall, runs along +X)
meets the **left wall** (runs along +Y). +Y comes into the room toward the camera. +Z is up.

## 1. The picture

A corner of a small bedroom at dusk, seen from across the room at standing-to-sitting height.
An L-shaped walnut desk fills the corner: the long arm under the window is where he sits, the
short arm along the left wall is the electronics bench. One amber lamp near the corner lights
both arms and warms the navy walls around it; the far edges of the frame fall back to blue
from the window. Outside the window: deep navy sky, a pale moon, one big cloud lit orange from
below (the Hero photo). To the right of the desk the room relaxes: a low cabinet with a small
TV, a helmet on a hook, Luca's bed and lead under a pinboard of his photos. A chair with a
hoodie over it is pushed back from the desk. A rug. The corner of a bed in the near right.

Value plan (lens 2): brightest = the lamp pool on the desk corner and bench; second = the
orange cloud in the window; third = screens. Everything else is two stops down.
Colour plan: walnut, amber, cream paper and ember accents against navy walls. Blue is the
background, never the subject. Screens are the only cool lights and stay small.

Not Felix's room (plan 3.4): three-quarter corner view, not a head-on desk; a sky, not a city;
no rain; no tape stack; no CRT; a roller blind, not twin curtains; a flat monitor.

## 2. Shell

| Part | Geometry |
|---|---|
| Floor | x 0 to 3.9, y 0 to 3.6, z 0. Dark oak planks running along X, 0.12 wide |
| Back wall | plane y = 0, x 0 to 3.9, z 0 to 2.7, 0.12 thick behind. Navy plaster `#1b3350` range |
| Left wall | plane x = 0, y 0 to 3.6, z 0 to 2.7. Same plaster |
| Right wall, front wall, ceiling | present for light bounce only; never seen. Ceiling off-white at z 2.7 |
| Skirting | 0.09 high, 0.015 thick, on both visible walls, cream-grey |
| Window | opening in the back wall, x 0.78 to 2.12, z 1.02 to 2.18. Walnut-stained frame 0.06, one vertical mullion at x 1.45, sill board 0.16 deep at z 1.00 projecting into the room |
| Roller blind | fabric blind rolled a third of the way down, x 0.80 to 2.10, z 1.82 to 2.16, 0.01 off the glass, warm linen, with a pull cord |
| Sky backdrop | plane 6.0 wide by 4.0 high at y = -2.2, centred on x 1.45, z 1.9, named `sky_backdrop`, emissive with `room-src/ref/hero-bg.jpg`, `live` = 1 |
| Rug | 2.0 by 1.4, centred x 1.75, y 1.55, rotated 8 degrees, 0.012 thick, faded rust and cream weave |

## 3. Furniture

| Id | Object | Size (w, d, h) | Position (centre x, y; base z) | Notes |
|---|---|---|---|---|
| desk | L-shaped desk top | long arm x 0.02 to 2.20, y 0.02 to 0.74; short arm x 0.02 to 0.66, y 0.74 to 2.15; top 0.035 thick at z 0.715 to 0.75 | n/a | Walnut. Black steel frame legs. Rounded front edge |
| drawers | Drawer unit under the long arm | 0.44, 0.60, 0.68 | x 1.92, y 0.36; z 0 | Three drawers facing +Y. The middle one is the locked drawer (prop `drawer`) |
| chair | Desk chair | 0.52, 0.52, seat 0.46, back top 0.90 | x 1.55, y 1.38, rotated 32 degrees toward the camera | Wooden or fabric task chair. Hoodie over the back. Must not hide desk-top props from the home camera |
| shelf_a | Wall shelf, left wall | 0.24 deep, 1.30 long, 0.03 thick | x 0 to 0.24, y 0.80 to 2.10, z 1.42 | Walnut, two black brackets. Carries the books |
| shelf_b | Wall shelf, left wall, upper | 0.22 deep, 0.90 long | x 0 to 0.22, y 1.00 to 1.90, z 1.86 | Carries the quadcopter and a small plant |
| cabinet | Low cabinet | 0.80, 0.40, 0.48 | x 2.72, y 0.22; z 0 | Walnut, two doors, short legs. Carries the TV |
| bed | Bed corner in the near right | visible part 1.2 by 1.0, mattress top z 0.50 | x 3.3 to 3.9+, y 2.5 to 3.6+ | Rumpled blanket, ember-rust wool, one cream pillow edge. Foreground mass only |

## 4. Inventory placement

`prop` is the id used in glTF extras, the manifest and file names.

| # | prop | Object | Size (w, d, h) | Position (x, y, base z) and facing | Zone |
|---|---|---|---|---|---|
| 1 | `eeg_headset` | Ultracortex-style open blue frame, white octagonal board on the back, coloured jumper leads | 0.20, 0.22, 0.18 | hung over the top-right corner of the main monitor: x 1.33, y 0.21, z 1.07 | workshop |
| 1b | `drone` | Small quadcopter, 4 arms, prop guards | 0.25, 0.25, 0.08 | on shelf_b: x 0.12, y 1.30, z 1.89 | workshop |
| 2 | `monitor` | 24 inch flat monitor on a stand, EEG traces | panel 0.55, 0.03, 0.33; total h 0.46 | x 1.10, y 0.22, z 0.75; yawed 12 degrees toward +X so it faces the chair and camera | workshop |
| 3 | `rehab_controller` | Wearable forearm controller: fabric strap, small enclosure, flex sensor strip, 2 buttons (provisional, no photo) | 0.22, 0.09, 0.05 | short arm: x 0.36, y 0.90, z 0.75 | workshop |
| 3b | `certificate` | A4 certificate, landscape, pinned | 0.297, 0.004, 0.21 | left wall x 0.005, centre y 0.98, z 1.06 to 1.27 | workshop |
| 4 | `teer_device` | Benchtop box, front panel with display and BNC sockets, chopstick electrodes on a lead, 12-well plate (provisional) | box 0.20, 0.16, 0.09; plate 0.128, 0.085, 0.02 | short arm: box x 0.26, y 1.28; plate x 0.47, y 1.22; z 0.75 | workshop |
| 5 | `laptop` | Open laptop, TeerBench GUI | 0.32, 0.22, base 0.016, screen 0.21 | short arm: x 0.34, y 1.68, z 0.75; screen faces +X and 20 degrees toward -Y (toward the camera side of the corner) | workshop |
| 6 | `helmet` | Red-brown open-face helmet with perfboard and sensor modules on the side, white strap band | 0.26, 0.30, 0.22 | on a wall hook, back wall: x 2.48, y 0.14, z 1.52 | workshop |
| 7 | `reaction_timer` | Clear acrylic sandwich enclosure, 16x2 green LCD, Arduino and wiring visible inside, one arcade button, one LED | 0.16, 0.09, 0.07 | long arm, front: x 1.52, y 0.52, z 0.75, yawed 15 degrees | workshop |
| 8 | `hydro_rig` | Raspberry Pi with camera module on a short gantry arm over a potted plant; SIH lanyard draped over | rig 0.18, 0.12, 0.26; pot 0.14 dia, plant to 0.30 | window sill, right half: x 1.80, y 0.08, z 1.02 | workshop |
| 9 | `phone` | Phone leaning on a small stand | 0.072, 0.009, 0.150 | long arm: x 1.72, y 0.30, z 0.75, yawed toward the camera | workshop |
| 10 | `wall_screen` | Small wall-mounted screen, dashboard | 0.46, 0.03, 0.27 | back wall between corner and window: centre x 0.36, y 0.03, z 1.28 to 1.55 | workshop |
| 11 | `drawer` | Middle drawer of the drawer unit, CLASSIFIED strip, small lock | n/a | see furniture | workshop |
| 12 | `books` | Row of about 14 books with two bookends | row 0.95 long, up to 0.23 tall | on shelf_a: y 0.86 to 1.82, z 1.45 | library |
| 13 | `tv` | Small flat TV on two stub feet | 0.50, 0.06, 0.31 | on the cabinet: x 2.72, y 0.20, z 0.48, yawed 10 degrees toward the camera | library |
| 14 | `speaker` | Small bookshelf speaker, fabric grille, one knob | 0.14, 0.14, 0.22 | desk corner: x 0.20, y 0.20, z 0.75, yawed 45 degrees into the room | library |
| 15 | `lego` | Half-built set on a base plate, loose bricks, an instruction booklet | 0.26, 0.26, 0.14 | short arm, near end: x 0.38, y 1.98, z 0.75 | about |
| 16 | `mug` | Cream ceramic mug, coffee, three older ring stains nearby | 0.085 dia, 0.095 | long arm: x 0.80, y 0.50, z 0.75 | about |
| 17 | `luca_bed` | Round dog bed, a lead and collar hung on a hook, a chew toy | bed 0.70 dia, 0.16 | floor: x 3.38, y 0.52 | about |
| 17b | `luca_board` | Cork pinboard with about 14 pinned photo prints | 0.70, 0.02, 0.50 | back wall: x 2.98 to 3.68, z 1.18 to 1.68 | about |
| 18 | `basketball` | Basketball | 0.24 dia | floor by the left wall, past the bench: x 0.30, y 2.52 | about |
| 19 | `envelope` | Cream envelope with an ember wax-colour seal dot, a pen across it | 0.22, 0.11, 0.004 | long arm, front right: x 1.95, y 0.56, z 0.75, rotated -12 degrees | contact |
| 20 | `cv_clipboard` | Clipboard with a printed page | 0.23, 0.32, 0.012 | long arm, propped against the wall at 70 degrees: x 2.05, y 0.10, z 0.75 | contact |
| 21 | `photo_frame` | Small framed photo with a strut | 0.13, 0.02, 0.18 | long arm: x 0.52, y 0.14, z 0.75, yawed 25 degrees | about |
| 22 | `lamp` | Desk lamp: weighted base, two-part arm, amber enamel cone shade | reach 0.45, h 0.50 | base x 0.50, y 0.42, z 0.75; shade over x 0.62, y 0.62, z 1.16, aimed down and slightly at the bench | home |
| 23 | `window` | see shell | | | home |
| 24 | `clock` | Round wall clock, cream face, thin hands | 0.26 dia, 0.04 | back wall: centre x 0.36, z 1.98 | home |
| 25 | set dressing | 2 breadboards with jumper wires, multimeter with leads, solder spool, soldering iron in a stand, helping hands, component drawers, cable tangle and a power strip under the bench, 9 sticky notes on the wall and monitor bezel, keyboard and mouse, headphones, a stack of 3 notebooks, pen pot, tape roll | | bench short arm y 0.80 to 2.10 and desk gaps; sticky notes on the back wall x 0.62 to 0.76 and the left wall above the bench | none |

Keyboard (0.36 by 0.13) at x 1.10, y 0.50; mouse at x 1.40, y 0.46. Headphones on the desk at x 0.72, y 0.22.

## 5. Lights

| Light | Spec |
|---|---|
| Lamp | Spot or small area light inside the shade, 2300 K amber (about `#ffb060`), pointing down at x 0.62, y 0.66. Strong enough that the desk pool reads near white-amber after AgX and the two walls within 1 m glow warm. Shade is slightly translucent at the rim. In the `off` state this light is removed |
| Sky | The backdrop plane emits the photo. Add a dusk-blue area light at the window (portal-sized, about `#3f62a8`, low) so the right side of the room reads blue against the amber |
| Monitor | Emissive panel, dim teal-white, about 1/15 of the lamp pool luminance on nearby surfaces |
| Laptop, wall screen, TV, phone | Emissive panels, each dimmer than the monitor; TV slightly green-grey |
| LEDs | Small emissive dots: reaction timer LCD (yellow-green), power strip switch (ember), Pi (green), speaker (amber) |

## 6. Camera candidates

All 16:9. `fov` below is vertical. The engine orbits around the target within limits.

| Id | Position | Target | Focal (36 mm sensor width) | Why |
|---|---|---|---|---|
| A `doorway` (expected pick) | 2.75, 3.05, 1.52 | 1.02, 0.50, 0.98 | 32 mm | Standing just inside the door. Both desk arms, the window and the Luca side all in frame; lamp pool sits left of centre, window right of centre |
| B `bed` | 3.05, 2.75, 1.08 | 1.05, 0.45, 1.00 | 35 mm | Sitting on the bed. Lower, more intimate, blanket in the foreground; desk-top props overlap more |
| C `bench` | 2.20, 2.55, 1.42 | 0.85, 0.45, 0.98 | 36 mm | Tighter on the corner. Bigger props, loses the Luca side |

Orbit limits around home: azimuth plus or minus 22 degrees, polar 62 to 86 degrees, distance 0.6 to 1.15 of home distance. The camera must never see the unbuilt walls or the ceiling.

## 7. Scale check

Door-frame sanity: desk top 0.75, window sill 1.00, monitor top about 1.21, shelf 1.42, standing eye 1.52. A 0.16 m reaction timer is about 85 px wide at 2000 px from camera A; it is found by its glowing LCD and enlarged by its focus frame.
