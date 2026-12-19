# Room skins

A skin is a look for the whole room that belongs to a cassette. When its tape plays, the look
spreads out of the deck through the room like liquid; when a tape without a skin goes in (Cigarettes
After Sex), the skin draws back into the deck and the room is itself again. A skin is data plus
optional code: you never touch the engine.

```
lib/room/skins/
  index.ts        tape name -> skin id (TAPE_SKINS), skin id -> lazy loader (LOADERS)
  types.ts        the format, every field documented          <- read this
  wave.ts         the wave's maths (pure, unit-tested)
  select.ts       selector matching
  runtime/        the engine: controller.ts, materials.ts, glsl.ts, fx.ts
  test/           the proof skin (`test`, `test-b`): every capability, ugly on purpose
public/room/skins/<id>/    your skin's files (glb, textures, baked atlases); also copied to site/public/room/skins/
```

## Start a skin

1. `lib/room/skins/<id>/index.ts`, default export a `SkinDef` (types.ts). Copy `test/index.ts` and delete
   what you do not need.
2. Add the loader line in `index.ts`: `drake: () => import('./drake'),` (the tape names `Drake` and
   `Yearning` already map to the ids `drake` and `yearning`).
3. Files go in `<repo>/public/room/skins/<id>/` **and** `site/public/room/skins/<id>/` (the dev server's
   `predev` sync wipes and re-copies `site/public/room/` from the top-level folder; copy by hand while it runs).
4. Open `http://localhost:3000/?skin=<id>` (dev only), or in the console `__roomSkin.apply('<id>')`.

Console helpers (dev builds, or production with `?roomdebug`):

| call | does |
| --- | --- |
| `__roomSkin.apply(id, {instant})` | spread skin `id` (instant: no wave) |
| `__roomSkin.clear({instant})` | back to the normal room (the current skin's recede) |
| `__roomSkin.jump(c)` | hold the running wave at coverage `c` (0..1); `jump(null)` lets it run on. Call before `apply` to freeze the next wave |
| `__roomSkin.state()` | `{want, under, over, coverage, running, frozen, loading}` |
| `__roomSkin.groups()` | every addressable material with the meshes, props and atlases that draw with it |
| `__roomSkin.follow()` | hand control back to the tape in the deck |

## A complete example

```ts
import type { SkinDef } from '../types';

const skin: SkinDef = {
  id: 'example',
  // the arrival: ~7 s, a thin warm meniscus, two echo rings, a wet band that cures into the new finish
  wave: {
    seconds: 7, edge: 0.02, rimColor: '#D8BE88', rimIntensity: 0.8, rimWidth: 0.015,
    rings: 2, ringSpacing: 0.3, ringIntensity: 0.4, refraction: 6,
    band: { seconds: 0.6, look: 'new', darken: 0.3, gloss: 0.7 },
  },
  // leaving for the normal room: draws back into the deck, faster
  recede: { direction: 'in', seconds: 5 },
  surfaces: [
    { match: { material: 'walls_tex' }, tint: '#3a2a20' },                         // re-colour, keeps the pattern
    { match: { material: 'floor_tex' }, texture: { url: 'walnut.jpg', normal: 'walnut_n.jpg', scale: 0.8 }, roughness: 0.2 },
    { match: { material: ['pt_chrome', 'pt_metal'], not: { prop: 'tape_deck' } }, tint: '#A8864F', metalness: 1, roughness: 0.35 },
    { match: { material: 'pt_fabric' }, box: [[1.7, 0.55, -2.0], [2.7, 1.1, -1.1]], color: '#111111' }, // the jacket only
    { match: { not: { material: ['floor_tex', 'rug_tex'] } }, rim: 0 },             // meniscus on the floor only
  ],
  light: {
    ambient: { tint: '#9DB4CF', gain: 0.8 },   // light in both lamp states (window, fills)
    lamp: { tint: '#F2B35E', gain: 1 },        // light that goes when the lamp goes off
    gainOn: 0.8, gainOff: 0.7,
    pools: [{ at: [2.78, 0.7, -0.6], radius: 0.9, color: '#E0903A', intensity: 0.3 }], // TV glow
  },
  env: { tint: '#ffe0b0', gain: 1.2 },
  grade: { saturation: 0.65, keepLamp: 1, shadows: { color: '#1B2740', amount: 0.4 } },
  post: { contrast: 0.15, curve: [[0, 0.02], [0.5, 0.5], [1, 0.97]] },
  window: { sky: { gradient: [[0, '#0A1220'], [1, '#1A2436']] } },
  screens: { tv: { draw: (g, w, h, info) => { /* draw the idle picture */ }, fps: 15 } },
  objects: [{ id: 'bucket', url: 'bucket/object.glb', lightmaps: 'bucket/manifest.json', reveal: 'fade', revealSeconds: 0.4, settle: 0.97 }],
  emitters: [{ id: 'candle', shape: 'glow', at: [3.0, 0.55, -0.2], size: 0.03, color: '#ffb060', intensity: 3, flicker: { amount: 0.08, speed: 1.4 }, delay: 1 }],
  hide: [{ match: { mesh: 'string_lights__bulbs' } }],
  stop: [{ mesh: 'mug__steam', seconds: 20, uniform: 'uStrength' }],
  update(dt, coverage, ctx) {
    const p = ctx.pool(0);              // animate a pool (a light sweeping the ceiling)
    return false;                       // true while something animates
  },
};
export default skin;
```

## How the wave works

* **Distance** is not a sphere: horizontal distance from the deck plus height above it times `climb`
  (below it times `drop`). On the floor the front is a circle; on a wall it is an arch that rises, so
  it reads as liquid running across the floor and up the walls.
* **Edge**: the front is displaced by two octaves of 3D noise (`noiseAmp`, `noiseScale`) that drift
  (`flow`), so the edge has lobes and wobbles while it moves. `edge` is the softness either side:
  0.02 m is a crisp meniscus, 0.4 m a soak.
* **Rim**: a gaussian line of width `rimWidth` on the front: lit surfaces brighten under it and take a
  little of `rimColor`. `refraction` bends the surface's own texture across it (a lens profile, in
  pixels). `rings` echo the rim behind the front at `ringSpacing`. `rim: 0` on a surface rule keeps the
  rim off those surfaces.
* **Band**: `band.seconds` of travel behind the front. `look: 'new'` shows the new look darkened and
  glossy there (wet lacquer curing); `look: 'old'` keeps the old look, drained of colour, until the band
  has passed (ink bleeding: a two-stage fill).
* **Ends**: coverage 0 touches nothing, 1 covers everything (band, rings and noise included). The wave
  runs on the wall clock (a slow device shows fewer steps, never a longer wave).
* **Skin to skin**: the new skin spreads over the old one from the deck, no recede first. A tape
  changed while a wave runs makes the running wave finish in 0.7 s, then the next one starts.
* **Recede**: `recede.direction: 'in'` (default) contracts the skin into the deck; `'out'` spreads the
  normal room over it. Default length: the wave's seconds / 1.3.
* **Reduced motion**: a plain 1 s cross-fade, no travelling front.
* **The TV's tape**: when the horror event starts the skin recedes in 1.1 s; it spreads again after.
* **Lamp**: the light-map cross-fade works under every skin (`gainOn` / `gainOff` follow it).

## What the lighting can do (and cannot)

The light is baked by Cycles into light maps in two states: `on` (desk lamp and window) and `off`
(a dusk rig: the window split warm/cool, soft fills, the moon at a quarter). Nothing in the room is
lit live, so a skin can only re-weight what the maps hold, per pixel:

* **ambient vs lamp**: the engine splits the decoded light into `lamp = max(on - off, 0)` (what goes away
  when the lamp is switched off) and `ambient = the rest`. Each takes a tint and a gain. It is an
  approximation: the `off` state has its own dusk fills that the `on` state lacks, so where those are
  brighter than the lamp's light, `lamp` is 0 there. The `off` maps are fetched when the first skin is
  asked for; until they arrive `lamp` is 0 and everything is `ambient`.
* **gainOn / gainOff**: overall gain per lamp state, cross-fading with the lamp.
* **per-surface `light`**: tint and gain on the light of one material (e.g. darker walls, brighter rug).
* **pools** (up to 4 per skin, 8 on screen): ellipsoids of added light (`add`) or tinted light (`tint`)
  on baked surfaces: a TV glow, a window wash, a cove light's wash on a wall, a sodium bounce, a
  headlight moving over the ceiling (move `at` in `update`). They light surfaces inside the ellipsoid
  regardless of facing or occlusion: keep them soft and close to surfaces.
* **cannot**: move a baked light, cast new shadows, remove a light's baked contribution (switching the
  string bulbs off only hides the bulbs: their glow on the wall stays unless you tint it down with a
  `tint` pool), relight added objects that were not baked (they get a flat light: bake them, or make
  them `unlit`).
* **reflections**: `env` tints and scales the environment map (a panorama of the room per lamp state).
  A lacquered floor is roughness 0.1-0.2 on `floor_tex` plus `env`: you see a blurred reflection of
  the room's panorama, not a true mirror image (no planar reflections).
* **the red TV event** is applied after the skin's light, so it still reads.

## Surfaces you can address

Rules match per **material** (static meshes that share a material are merged into one mesh at load).
Interactive objects (`props` column non-empty) cannot be hidden, but their materials can be re-coloured;
`prop: 'tv'` narrows a shared material to that object (each object has its own copy). For one part of a
shared, merged material, use a rule `box` (one per material per skin) and check that the box does not
catch neighbours. Get the live list with `__roomSkin.groups()`.

Mesh names are as the loader sees them: a mesh with several materials is split into `<name>_1`,
`<name>_2` ..., so match with a glob (`mesh: 'chair_hoodie*'`). The ceiling is not in the list: the
lattice (the open sky above the walls) removes it at load. The deck's own volume knob (`tape_volume`,
added while this was written) has unnamed materials: address it with `prop: 'tape_volume'`.

<!-- GROUPS:BEGIN -->
Generated from the live room by `.work/skins/groups.mjs` (62 material names; a number in brackets = that many copies, one per interactive object plus the shared static one).

| material | what it is | meshes (pre-merge names) | interactive (props) | atlas |
| --- | --- | --- | --- | --- |
| `(unnamed)` (2) | parts of tape_volume | tape_volume__knob, tape_volume__pointer | tape_volume | deck |
| `acrylic` | parts of reaction_timer | reaction_timer_acrylic | reaction_timer | props |
| `blind_tex` | the roller blind | blind | - | shell |
| `cabinet_tex` | the TV cabinet (two doors) | cabinet | - | furniture |
| `cardboard_box_01` | the three cardboard boxes front-left | near_box_1, near_box_2, near_box_3 | - | props |
| `ClassicNightstand_01` | the nightstand (near side) | near_nightstand | - | furniture |
| `deck_shadow` (2) | the deck's contact-shadow decal (do not skin) | deck_shadow_floor, deck_shadow_wall | - | live |
| `desk_tex` | the L-shaped desk top | desk | - | furniture |
| `floor_tex` | the plank floor | floor | - | shell |
| `gamepad` | the gamepad (near side) | near_gamepad | - | props |
| `hanging_picture_frame_01` | near_frame_1_2 | near_frame_1_2 | - | furniture |
| `hanging_picture_frame_01_artwork` | near_frame_1_1 | near_frame_1_1 | - | furniture |
| `hanging_picture_frame_01_artwork.001` | near_frame_2_1 | near_frame_2_1 | - | furniture |
| `hanging_picture_frame_01_artwork.002` | near_frame_3_1 | near_frame_3_1 | - | furniture |
| `hanging_picture_frame_01_artwork.003` | near_frame_4_1 | near_frame_4_1 | - | furniture |
| `hanging_picture_frame_01.001` | near_frame_2_2 | near_frame_2_2 | - | furniture |
| `hanging_picture_frame_01.002` | near_frame_3_2 | near_frame_3_2 | - | furniture |
| `hanging_picture_frame_01.003` | near_frame_4_2 | near_frame_4_2 | - | furniture |
| `lamp_bulb` | the lamp bulb | lamp__bulb | lamp | props |
| `lamp_glow` | the lamp shade's glow skin (live, additive) | lamp__glow | lamp | props |
| `led_door_hall_glow` | the hall light under the door (live) | door__gap_glow | - | live |
| `led_night_light_warm` | Luca's night light (live) | dressing_night_light_glow | - | live |
| `led_pi_green` | parts of hydro_rig | hydro_rig_led | hydro_rig | props |
| `led_speaker_amber` | parts of speaker | speaker_led | speaker | props |
| `led_string_warm` | the string of bulbs on the bench wall (live) | string_lights__bulbs | - | live |
| `led_strip_ember` | the power strip LED (live) | dressing_power_strip_led | - | live |
| `led_teer_lcd` | parts of teer_device | teer_device_lcd | teer_device | props |
| `ledoff_timer_led` | parts of reaction_timer | reaction_timer__led | reaction_timer | props |
| `luca_dog` | Luca (the dog) | luca_bed_5 | luca_bed | props |
| `luca_photos` (2) | the pinboard and the photo frame prints | luca_board_3, photo_frame_3 | luca_board, photo_frame | props |
| `metal_toolbox` | the toolbox (near side) | near_toolbox | - | props |
| `paper_prints` (13) | the eleven project books and the CV clipboard pages | book__applied-signal-processing-bci__body, book__applied-signal-processing-bci__cover_mesh, book__bci-drone-controller__body, book__bci-drone-controller__cover_mesh, book__brainengine__body, book__brainengine__cover_mesh +18 | book__applied-signal-processing-bci, book__bci-drone-controller, book__brainengine, book__emergency-dashboard, book__gamified-rehab-cerebral-palsy, book__hydro-plantation-geotagging, book__iith-teer-device, book__smart-helmet +4 | furniture, props |
| `potted_plant_04` | the plant (near side) | near_plant | - | props |
| `print_tex` | the framed print by the window | dressing_print | - | furniture |
| `pt_chrome` (10) | shared chrome: lamp arm, chair base, tools | chair_3, dressing_iron_3, dressing_open_notebook_4, dressing_solder_2, drone_2, eeg_headset_3 +9 | drone, eeg_headset, helmet, hydro_rig, lamp, reaction_timer, speaker, teer_device +1 | furniture, props |
| `pt_fabric` (6) | shared fabric: chair, the jacket (`chair_hoodie`), clothes heaps, blind roller, Luca's bed | blind_roller_4, chair_4, chair_hoodie_1, dressing_clothes_0, dressing_clothes_1, dressing_clothes_2 +5 | luca_bed, photo_frame, rehab_controller, speaker | furniture, props, shell |
| `pt_gloss` (18) | shared gloss: mug glaze, Lego, helmet shell, lamp shade, deck and tapes | dressing_breadboard_1_2, dressing_breadboard_2_2, dressing_misc_1, dressing_multimeter_3, dressing_pen_pot_1, eeg_headset_1 +17 | eeg_headset, helmet, lamp, lego, mug, reaction_timer, speaker, tape_1 +9 | deck, decktapes, furniture, props |
| `pt_matte` (22) | shared matte finish: walls trim, boxes, many objects | basketball_ball, blind_roller_1, books_3, chair_hoodie_2, clock_2, cv_clipboard_3 +33 | basketball, books, clock, cv_clipboard, eeg_headset, envelope, helmet, hydro_rig +10 | deck, furniture, props, shell |
| `pt_metal` (25) | shared brushed metal: brackets, handles, object parts | blind_roller_3, books_1, cabinet_hardware_1, chair_2, cv_clipboard_2, door_2 +27 | books, cv_clipboard, drawer, envelope, helmet, hydro_rig, lamp, laptop +15 | deck, decktapes, furniture, props, shell |
| `pt_satin` (33) | shared satin finish: most furniture details, many objects (merged for static parts) | blind_roller_2, books_2, cabinet_hardware_2, chair_1, chair_hoodie_3, clock_1 +69 | books, clock, cv_clipboard, drawer, drone, eeg_headset, envelope, helmet +22 | deck, decktapes, furniture, props, shell |
| `retro_multimeter` | the multimeter (near side) | near_multimeter | - | props |
| `rug_tex` | the patterned rug | rug | - | shell |
| `screen:laptop` | parts of laptop | laptop_screen | laptop | props |
| `screen:monitor` | parts of monitor | monitor_screen | monitor | props |
| `screen:phone` | parts of phone | phone_screen | phone | props |
| `screen:tape_readout` | parts of tape_deck | tape_deck__readout | tape_deck | live |
| `screen:timer_lcd` | parts of reaction_timer | reaction_timer_lcd | reaction_timer | props |
| `screen:tv` | TV screen (use `screens.tv`) | tv_screen | tv | props |
| `screen:wall_screen` | the wall dashboard screen | wall_screen_display | wall_screen | props |
| `shelf_a_tex` | the lower wall shelf board | shelf_a | - | furniture |
| `shelf_b_tex` | the upper wall shelf board | shelf_b | - | furniture |
| `sky_backdrop` | the view out of the window (use `window.sky`) | sky_backdrop | - | live |
| `tape_glass` | the deck door window (live) | tape_deck__glass | tape_deck | live |
| `tape_label` (9) | cassette labels (deck; canvas-drawn) | tape_1__label, tape_2__label, tape_3__label, tape_4__label, tape_5__label, tape_6__label +3 | tape_1, tape_2, tape_3, tape_4, tape_5, tape_6, tape_7, tape_8 +1 | deck, decktapes |
| `tape_shell` (9) | cassette shells (deck) | tape_1, tape_2, tape_3, tape_4, tape_5, tape_6 +3 | tape_1, tape_2, tape_3, tape_4, tape_5, tape_6, tape_7, tape_8 +1 | deck, decktapes |
| `Television_01` | the CRT TV body | tv_1 | tv | props |
| `throw_pillows_01` | pillows on the day bed | near_pillows | - | furniture |
| `vintage_day_bed` | the day bed (near side) | near_bed | - | furniture |
| `vintage_video_camera` | the camcorder on the shelf | near_camcorder_1 | - | props |
| `vintage_video_camera_glass` | near_camcorder_2 | near_camcorder_2 | - | props |
| `walls_tex` | the striped wallpaper on all walls | walls | - | shell |
| `window_glass` (2) | window panes (prop `window`) and the clock glass (prop `clock`) | clock_glass, window__glass | clock, window | props |
<!-- GROUPS:END -->

Screens (by id, for `screens`): `tv`, `wall_screen`, `monitor`, `laptop`, `phone`, `tape_readout`,
`timer_lcd`. A screen painter gets the screen's own picture as `info.source` (re-theme it by drawing it
and compositing over it). The skin's picture replaces every read of the screen's own picture in its
shader, so the TV's CRT curve and scanlines still apply; it switches when the front reaches the screen.

Room coordinates (three.js, metres): floor y 0, ceiling about 2.7; x 0 (shelf wall) .. 3.9; z -3.6 ..
0 (window wall). The deck: [3.43, 0.4, -0.2]. TV screen centre [2.78, 0.67, -0.36]; window glass
x 0.84..2.06, y 1.08..2.12, z 0.06; desk top y 0.75; lamp bulb [0.63, 1.2, -0.6].

## Added objects

Two ways in:

* **Baked** (looks like it belongs): build or import the model, then bake it inside the room's light
  with `room-src/skin_object.py`. It opens the last full build (`.work/build/room.blend`), places the
  object, unwraps a light-map atlas `<skin>_<name>`, bakes both lamp states and writes
  `public/room/skins/<skin>/<name>/{object.glb, manifest.json, <atlas>.on.avif, <atlas>.off.avif}`:

  ```
  lockf -k /tmp/room-gpu.lock /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
    -P room-src/skin_object.py -- --skin drake --name bucket --glb ~/models/bucket.glb \
    --at 2.45,0.2,0.48 --yaw 0 --size 512 --samples 512
  ```

  `--at` is in Blender coordinates (x, y, z up) = three.js (x, -z, y); the glb comes out already in place,
  so its `SkinObject` needs no position. A small object: about 26 s at 256 px / 128 samples on this Mac
  (unwrap 15 s, each bake 2-5 s); expect a few minutes at 512 px / 512 samples. Baked light is only right
  where it was baked: move it, re-bake it. Glass and emissive materials are tagged live (not baked).
  Then copy the folder to `site/public/room/skins/<skin>/<name>/`.
* **Unbaked**: any glb with `unlit: 1` (its colours shown as they are, good for emissive or dark
  objects) or without (lit plainly by one flat warm light: fine for small things, wrong for big ones).

Every added object is never interactive (prop tags are stripped). `reveal`: `wave` (cut by the front per
pixel), `rise`, `scale`, `fade` (transparent while it fades); `settle` scales from e.g. 0.97 to 1 as it
appears; `delay` waits after the front passes.

## Other things a skin can do

* `emitters`: boxes, spheres, cylinders, planes and camera-facing `glow` sprites in emissive colour, with
  flicker. Bloom starts near intensity 4.
* `particles`: points drifting in a box (600 per system, 1500 per skin), shown only where the wave has
  arrived.
* `glints`: up to 64 star highlights per set on chosen surfaces (`match`, `box`), each flashing only near
  its mirror angle to the desk lamp, so they move as the camera moves; capped under the bloom threshold.
* `overlays`: a painted layer on surfaces, projected flat across their bounding box. `mode: 'refract'`
  reads the canvas as a drop map (R, G = view-ray offset, B = brightness, A = coverage) and shows the sky
  behind the window bent through each drop. The test skin's `rain` painter is a minimal example.
* `window.sky`: a picture, a gradient, or a painter; the view changes when the front reaches the glass.
* `hide`: whole non-interactive materials, or any material inside a `box` (merged clutter, the jacket).
* `stop`: fade an existing effect (`mug__steam`, with `uniform: 'uStrength'`) once the front reaches it.
* `move`: shift an unmerged, non-interactive mesh (`blind`).
* `grade` (per surface, follows the wave, linear light): exposure, saturation, contrast, `keepLamp`
  (spares the lamp's own light from desaturation), shadow / highlight tints. It does not touch the tour's
  or the reader's note cards.
* `post` (screen-space after tone mapping, fades with coverage): lift / gamma / gain, saturation,
  S-curve contrast, vignette, a tone curve, extra grain. It does touch everything on screen.
* `setup(ctx)` / `update(dt, coverage, ctx)` / `dispose(ctx)`: your own objects (`ctx.group`,
  `ctx.adopt(obj)` to make them follow the wave), textures, pools.

## Screenshots you can reproduce

Headless Chromium on SwiftShader (see `.work/skins/lib.mjs` and `session.mjs`): `/?room=1&skinwave=1`,
viewport 1440x900, `reducedMotion: 'reduce'` (much faster frames there: the TV video and the room's
idle motion stay off) with `skinwave=1` (dev only) so the travelling wave still runs instead of the
reduced-motion cross-fade, `sessionStorage['bp.tour'] = 'declined'`, then:

```js
__room.setQuality('full');                       // fixed resolution (Auto changes it with frame time)
__room.placeAt(__room.frame('home'));            // or placeAt({ position, target, fov })
__roomSkin.jump(0.4); __roomSkin.apply('drake'); // the wave held at 40 %
// wait until __roomSkin.state().loading is null, then a few frames; __room.debug.setTimeScale(0)
// stops the noise drift and the room's own animation for pixel-stable frames
```

On SwiftShader the first skin's compile blocks the page for one to two minutes and frames take 0.5-1 s
(about 30 % more with a skin showing); allow ten minutes for a session. A real GPU links the same
programs in well under a second.

## Cost

Nothing until the first skin is asked for (materials are patched then, once; the loop holds while the
new programs link, after every file of the skin has arrived). Each fetch (the skin's code, a texture, a
model, a manifest, its light maps) gets 15 s; a failed or late asset is left out and logged; a skin
whose code does not load leaves the room as it is (logged once). After that, with no skin showing: one uniform branch per fragment. With a skin:
per fragment about 2 noise octaves (16 hashes), two look evaluations (a few mixes each), 3 texture
reads per textured slot (world projection), up to 8 pool distance tests; particles and glints are one
draw each.
