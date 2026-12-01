# Look 2 review: independent art direction and QA, 2026-11-18

Reviewer: independent (did not build this). Read-only, except this file.
Inputs: `.work/shots/look2/` (home_on, home_off, home_on_ui, home_1440, 4 zones, 26 props, 4 timer states, report.json), `plan/plan.md` section 3, `plan/reviews/gate-a.md`, `plan/reference/` (quality bar only).
Coordinates are pixels in the 2000x1125 frames (home_1440 in its own 1440x900 space). Luminance numbers are Rec.709 means (0 to 255) measured on the PNGs.

## Quality-bar gap against the reference, in one paragraph

The reference works because one light source visibly emits (bulb under the shade, bloom, falloff), the window is the brightest and most detailed layer, and every surface carries print (real labels, real titles, wear). This build has the prop density and the corner camera, but none of those three things. The light is an even fill with a small lamp pool added, the window is about as dark as the walls, and the surfaces that carry the owner (photos, spines, the laptop screen) are placeholder flats. Most of the defects below come from those three gaps.

---

## 1. The 12 most damaging defects, ranked

### 1. No focal point: five highlights tie for first
- **Image:** `home_on.png`, whole frame.
- **Where:** measured luminance: certificate (1380-1460, 445-510) 155; lamp pool (1180-1320, 600-640) 152; laptop screen (1590-1690, 595-665) 135; clipboard (530-620, 580-680) 135; roller blind (500-950, 60-150) 121. Clouds 57, monitor 24. Gate A's order ("lamp pool first, cloud second, monitor third") no longer holds. The eye bounces between the left edge, the right edge and the cream band at the top, and the lamp pool is half hidden behind the chair.
- **Fix:** make lamp plus pool the only peak: a visible bulb or glowing inner rim under the shade, a little bloom, and the pool raised by half a stop. Drop the blind about one stop. Nothing lights it from the front, so it should read as a warm-grey shape backlit by the sky. Run the laptop screen at about 0.35 intensity with a dark TeerBench theme. Bring the certificate and the CV paper down half to one stop by using 0.75-albedo paper instead of white. Then check a greyscale pass: one peak, with the window and the monitor as seconds.

### 2. Turning the lamp off does almost nothing
- **Image:** `home_off.png` vs `home_on.png`.
- **Where:** mean frame luminance falls only 6% (0.131 to 0.123). The left wall (26,28,39 to 27,29,39), right wall, blind (148,116,94 to 144,115,93), TV cabinet and sky are effectively unchanged. Only the desk pool goes. The lamp is the room's one light switch, and switching it has no visible effect.
- **Fix:** the room's base light is a constant fill. Cut it, and let the lamp bake carry the warm bounce on the right wall, the corner above the bench and the desk front. The off bake should be sky and moon through the window plus screens only: walls at or below 50% of their on value, the window as the brightest area, and a cool screen bounce on the desk. Target: off/on mean of 0.6 or less, with a visible change on every wall.

### 3. The window reads as night and is no brighter than the wall
- **Image:** `home_on.png`, window (520-960, 150-510).
- **Where:** sky luminance 27 against a left wall of 22, in the same saturated navy, with a full moon. The warm peach cloud band, which `prop_eeg_headset.png`, `prop_helmet.png` and `timer_0.png` show is in the photo, is pushed down to a sliver about 60 px tall at the sill. The plan says dusk, not night. Gate A #3 (moon in the upper-right pane) was met by sinking the clouds.
- **Fix:** re-place the backdrop so the peach cloud band fills the lower 40 to 50% of both panes, keeping the moon upper right. Raise sky exposure about one stop and add a faint warm gradient toward the sill. The window should become the cool second-brightest region and throw a faint cool sheen onto the sill and clipboard.

### 4. Chair and hoodie own the centre of the frame
- **Images:** `home_on.png` (880-1230, 620-1125); `home_1440.png` (630-890, 490-900).
- **Where:** the most saturated large mass in the frame (saturation 0.76) sits dead centre and blocks the middle of the desk: mug, keyboard, lamp base and half the pool. The hoodie is clay-smooth, with no knit and no real folds, and the hood is a flat plate, so it reads as moulded plastic. Gate A #6 asked for the chair to be turned more; it still faces away from the camera, square on.
- **Fix:** swing the chair 35 to 45 degrees toward the left desk and slide it about 40 cm left so the pool and keyboard open up. Take the hoodie down to a deeper, less chromatic rust (around `#7a3420`). Give it a knit normal map and a real drape (cloth sim, then bake), and thinner drawstrings.

### 5. Cobalt walls tip the scene into "too much blue"
- **Image:** `home_on.png`.
- **Where:** the right wall (1250-2000, 0-560) renders at about (9,21,45), saturation 0.81; the left wall is (15,23,36). With a navy sky, navy phone UI, navy wall screen and navy monitor UI on top, blue covers roughly 60% of the frame. This is the owner's rejected "all-navy" look ("too much blue... ugly"). The right wall 60 cm from a lit lamp shows no warm bounce at all.
- **Fix:** desaturate the wall albedo about 30% and darken it slightly toward slate ink, so navy reads as paint in shadow rather than glowing cobalt. Let the lamp's bounce warm the right wall and the corner above the bench. Keep saturated navy for screens only. Check with a hue histogram: blue pixels at 40% of the frame or less.

### 6. The surfaces that carry the owner are placeholders
- **Images and where:**
  - `prop_luca_board.png` (680-1320, 350-750): the polaroids are flat brown blobs on beige. They read as potatoes, and the flat cartoon look is the style the owner rejected.
  - `prop_photo_frame.png` (835-1160, 330-800): clip-art of two silhouettes, not `about-photo.jpg`.
  - `prop_laptop.png` (870-1240, 370-600): the TeerBench GUI is a near-blank white sheet.
  - `prop_books.png`: the spines are blank slabs with white label rectangles. This is the Library, and its spines are greybox.
- **Fix:**
  - Build a texture atlas from the real `public/images/luca/` photos for the polaroids.
  - Put the real portrait in the frame.
  - Use a dark-theme TeerBench screenshot on the laptop (ask the owner for one).
  - Texture the spines with real titles from the Library data: small caps, gilt rules, varied heights, two or three books leaning.

### 7. The TV is a dead black slab with an unexplained green spill
- **Images:** `home_on.png` (120-400, 700-890); `prop_tv.png`; `zone_about.png` (900-1175, 625-800).
- **Where:** screen luminance 11, the darkest object in the room, while the cabinet top under it glows sickly yellow-green. That is Gate A #8's "TV glow" baked in with no picture on the TV. The Horror-at-2am content (item 13) is missing.
- **Fix:** show a dim, slow frame of the liminal scene at about 0.3 intensity (nothing flashing above 3 Hz) and re-bake the spill in that frame's hue. If the TV must stay off until clicked, delete the spill and add a red standby LED instead.

### 8. Zone cameras miss their subjects
- **Images:** `zone_about.png`, `zone_library.png`, `zone_workshop.png`, `zone_contact.png`, `prop_luca_bed.png`.
- **Where:**
  - About: the left 25% is a near-black adjoining wall, the dead TV is the centre of the frame, the bed is cut by the bottom edge, and the chair intrudes at right with the drawer label cut to "CLASS".
  - Library: the books are about 15% of the frame (1190-1820, 290-470), and the window, clock and hoodie dominate.
  - `prop_luca_bed.png` is pixel-identical in framing to `prop_luca_board.png`; the bed is not in the shot.
  - Workshop and Contact have crop and subject-size problems.
- **Fix:** see section 3, zone by zone.

### 9. Bake and geometry artifacts
- **Images and where:**
  - (a) A saturated blue strip runs through a gap between window casing members (`timer_0.png` x 800-830, full height; `prop_monitor.png` along the sill, y about 540). Light is leaking through a geometry gap.
  - (b) White sparkle dots trace silhouettes: the lamp shade edges (`home_on.png` 1125-1195, 440-520), a dashed line along the window glass (`timer_0.png` x 585-600) and the Lego roofline. This is UV-border bleed.
  - (c) Black alpha boxes sit behind the certificate's ribbon tails (`prop_certificate.png` 965-1040, 690-720).
  - (d) Black holes in the dog-bed towel (`zone_about.png` about 460-530, 975-1010).
  - (e) Letter-like ghost blotches on the roller blind (`home_on.png` 600-900, 90-140), which suggests lightmap UV overlap or atlas bleed.
  - (f) Mottled noise on the tops of the black desk pucks and the keyboard side (`prop_mug.png` 780-1450, 225-330; `prop_photo_frame.png` 640-950, 850-1000).
  - (g) Faint concentric banding on the About wall (`zone_about.png` 350-1000, 380-700).
- **Fix:**
  - Close the casing gaps, or give the casing back faces.
  - Use lightmap padding of at least 4 px at final resolution, plus dilation, and check for UV overlap on the blind.
  - Alpha-test or premultiply the ribbon texture.
  - Fix the towel's normals and holes.
  - Raise bake samples or denoise the props atlas.
  - Add blue-noise dither to the wall lightmap before 8-bit quantisation.

### 10. Key props don't read from the home camera
- **Images:** `prop_rehab_controller.png`, `home_on.png`.
- **Where:**
  - Rehab controller (`prop_rehab_controller.png` 680-1330, 450-700): a brown tube with teal straps, a white box and an orange ball. It reads as a foam roller with a remote taped on and a clown nose, and nothing says "wearable". Its white module clips to pure white under the lamp (855-1050, 460-560).
  - Lamp (`home_on.png` 1110-1200, 430-625): the two arms Gate A asked for exist, but they are edge-on to the home camera, so it reads as a cone on a spring stick, merged with the speaker parked directly behind it. No bulb, no glow.
  - Helping-hands behind the Lego (`home_on.png` 1740-1800, 625-700): reads as a TV antenna on the Lego house's roof.
  - The three black pucks behind the mug: not identifiable as any object.
- **Fix:**
  - Rebuild the rehab controller as an open forearm cuff (strap, buckle, sensor pod, grip ball), about 20 cm long, with module albedo of 0.75 or less.
  - Rotate the lamp about 60 degrees so both arms show in profile from home, and move the speaker at least 25 cm so the two silhouettes separate.
  - Light the shade's inner rim.
  - Move the helping-hands to the left of the Lego, or cut it.
  - Make the pucks read as something (desk speakers, a hub) or remove them.

### 11. Soft, aliased render at the size the owner judges
- **Images:** `home_off.png`, `home_on_ui.png`, `home_on_again.png` vs `home_on.png`.
- **Where:** the auto tier rendered at pixelRatio 0.75 (`report.json` stats). Edge sharpness (Laplacian mean) of `home_off.png` is about 31% below `home_on.png`. Shelf edges stair-step under the nav (`home_on_ui.png` 1390-1870, 170-200), and the CV, certificate and helmet lettering turn to mush. The owner judges from 2000x1125 screenshots, and this is what he will see.
- **Fix:** default desktop to DPR 1.0 or higher (cap at 1.5 on DPR-2 screens) and downgrade only after measured, sustained frame-time misses. Add SMAA below 1.0. Capture comparison shots at the same tier.

### 12. UI chrome
- **Image:** `home_on_ui.png`.
- **Where:**
  - The footer "QUALITY: AUTO | SKY: IVAN LEVY, UNSPLASH" (1625-1975, 1080-1100) puts a debug label in the default chrome, grey on brown, over the busiest patch (rug fringe, chair caster, basketball).
  - The wordmark "Bhavith Parna" (28-150, 20-45) is 21 px and renders in what looks like a fallback serif (Times/Liberation shapes, not Playfair's stroke contrast), without the outline echo. It is tiny for a 2000 px frame.
  - The nav "WORKSHOP / CONTACT" baseline (y about 37) sits about 10 px above the top bar of the hydro rig (1615-1740, y about 45). The two nearly touch.
- **Fix:**
  - Move "Quality" out of the default chrome, into a settings menu.
  - Keep the credit, on a small scrim over flat floor bottom-left.
  - Self-host the three fonts and confirm Playfair actually renders in the capture harness.
  - Set the wordmark at 28 to 32 px with the echo.
  - Tilt the home camera down 3 to 4 degrees, or lower the rig, so at least 70 px of empty wall sits under the bar.

### Also noted (below the cut, still to fix)
- **Rug fringe:** rendered as white tick marks scattered on the floorboards, detached from the rug edge (`home_on.png` 1180-1680, 965-1110). It reads as noise or grass. Model a continuous tassel strip, or delete it. The rug's border pattern is also low-res and stair-stepped.
- **Floor cable:** the white cable from the breadboard to the power strip is a ruler-straight line (`home_on.png` 1420-1475, 700-1020). Give it sag and a loop at the strip.
- **Home frame edges:**
  - The corkboard is a sliver at the left edge (0-75, 265-530).
  - The basketball is a quarter cut by the bottom-right corner.
  - At 1440 a sliver of the dog bed pokes in bottom-left (0-60, 860-900). Gate A #7 meant this to be gone.
  - Include each one fully or exclude it.
- **Certificate and bracket:** the shelf-bracket foot lands on the certificate's top edge (`prop_certificate.png` 850-900, 130-365). Move the certificate about 6 cm.
- **Lego and laptop:** the Lego house wall and the laptop's palm-rest corner occupy the same space (`prop_laptop.png` about 1150-1190, 640-760). Separate them by 3 to 4 cm.
- **Small intersections:**
  - The mouse is jammed against the reaction-timer case (`timer_2_led.png` 1190-1320, 440-585).
  - A sticky note clips the window casing (`prop_wall_screen.png` 495-515, 690-790).
- **Floating or abrupt geometry:**
  - The EEG lead bundle ends in cut tips in mid-air above the desk (`prop_phone.png` 1475-1550, 500-575). End it in a connector, or let it pool on the desk.
  - The helmet has no hook and looks glued to the wall.
- **Timer set:**
  - `timer_0.png` frames the wall screen, and `timer_1_armed.png` frames the monitor with the timer cut off at the bottom. Either these were captured mid-tween or the state cameras are wrong. Re-capture after the camera settles; the armed state is currently unverified.
  - In `timer_2_led.png` the LED cue is a pink dot about 10 px across, behind the LCD bezel, with no glow. Light the button cap and give it bloom.
  - The `timer_3_result.png` text is about 14 px tall (about 10 px at 1440). Move the camera about 30% closer, or echo the time in the UI.
- **Clock:** a vertical bright streak runs down the face from 12 to 6 (`prop_clock.png` 980-1020, 330-650).
- **Breadboard jumpers:** pipe-cleaner thick (`prop_rehab_controller.png` 540-760, 780-940). Halve their radius.

### Gate A orders, status
| # | Order | Status |
|---|---|---|
| 1 | 28 mm, helmet and TV whole | Done |
| 3 | Moon upper-right pane | Done, but it sank the clouds (defect 3) |
| 4 | No crushed black | Done in home; the zone_about left wall is near black again |
| 5 | Kill rug spill; two-arm lamp | Spill gone; lamp built but unreadable from home (defect 10) |
| 6 | Rust-ember hoodie; chair turned | Hoodie is saturated orange; chair still square-on (defect 4) |
| 7 | Bed corner cut | Dog bed still peeks in at 1440 |
| 8 | Luca side lit by TV glow, window, warm bounce | Green spill with a black TV (defect 7) |
| 9 | Pi rig out from behind plant | Done |

---

## 2. Per-prop verdicts

| Prop | Verdict | Reason | Close-up framing |
|---|---|---|---|
| basketball | weak | Smooth plastic sphere with three seam lines reads as a toy or beach ball: no pebble grain, wrong panel layout. In home it is a quarter cut by the corner. | Centred, whole |
| books | weak | Uniform slab spines with blank white label rectangles: no titles, no wear. The Library's books are greybox. | Too wide: books are about 45% of width; drone, rig, lamp and drawers fill the rest |
| certificate | weak | Seal and border read, but there are black alpha boxes on the ribbon, a bracket foot on its top edge, and the text is mush. | Centred |
| clock | reads | Clear dial with live hands. A vertical bright streak down the face; placeholder bars for the brand text. | Centred; about 80% empty wall, could be tighter |
| cv_clipboard | reads | Clip, paper stack and CV layout read. The text is soft mush, and two black blocks look like missing glyphs. | Centred-left; phone competes |
| drawer | reads | The CLASSIFIED stencil plate and lock read instantly. | Chair arm and seat fill the right 40% |
| drone | reads | Ducted quad with orange props. | Centred |
| eeg_headset | weak | True to an Ultracortex, but the saturated royal-blue plastic reads as a wire toy. In home it is a 70 px blue spider on the monitor corner. | Too wide: headset is about 15% of the frame, a desk overview |
| envelope | weak | Reads as an envelope with a pen, but it is a flat white card: no flap, no paper thickness. | Centred, uncropped, small; empty desk front below |
| helmet | weak | Bare hemisphere shell with no vents, rim thickness or liner. Reads as a red bowl or hard hat at home distance, with no hook. | Centred |
| hydro_rig | reads | Gantry, camera, Pi, plant and SIH lanyard are all legible. Very dark. | Centred |
| lamp | weak | The two-arm build reads only in close-up. From home it is a cone on a spring stick fused with the speaker. No bulb or glow; sparkle dots on the shade edge. | Centred |
| laptop | weak | Hardware reads. The screen is a near-white blank and the brightest flat area on the right of home. | Centred; Lego crowds and possibly clips it |
| lego | reads | Studs, half-built walls, instruction sheet and loose bricks. The helping-hands reads as a rooftop antenna; loud red. | Too wide: subject is about 15% of the frame, right 40% empty wall and floor |
| luca_bed | fails | Its close-up is the luca_board shot; the bed is not in frame. The towel has black holes (zone_about). | Wrong target |
| luca_board | fails | Polaroids are flat brown blobs, potato-like and cartoonish. Not Luca's photos. | Board about 30% of the frame; left third near-black wall |
| monitor | reads | EEG traces calm and legible; the best screen. | Centred |
| mug | reads | Clean mug, ember stripe, coffee. No steam in the still. | Centred; right 25% is blown lamp pool |
| phone | reads | ZeroRisk "All clear" UI is legible. | Centred |
| photo_frame | weak | The frame reads; the picture is clip-art silhouettes, not the owner. | Centred; lamp spring cuts the right edge, noisy puck in the foreground |
| reaction_timer | reads | Acrylic case, LCD text, red button, standoffs. The clearest project prop. | Centred |
| rehab_controller | fails | A foam roller with a remote and a clown-nose ball. Nothing says wearable; the module clips to white. | Centred |
| speaker | weak | Good bookshelf-speaker model, parked directly behind the lamp. | Lamp shade covers the left 35% |
| teer_device | reads | Meter reading "124.6 Ω", well plate and electrode stand sell lab gear. | Too wide: box is about 16% of the frame; laptop and rehab tube compete |
| tv | fails | Dead black screen with a tiny clock: the darkest object in the room. The liminal content is missing, and there is a sickly green spill on the cabinet. | Centred |
| wall_screen | reads | Operations dashboard legible and on-palette. | Oblique; right third empty |

Tally: 11 read, 10 weak, 5 fail.

---

## 3. Per-zone framing verdicts

| Zone | Verdict | What is wrong | Concrete reframe |
|---|---|---|---|
| Workshop (`zone_workshop.png`) | weak | The subject is right: bench cluster with the lamp pool anchoring the left third. But books are sliced by the top edge (y 0-95), the wall screen by the left edge, the keyboard bottom-left, and the bottom ~20% is dead desk apron and under-desk void. | Tilt down about 5 degrees and slide right about 5%, so the wall screen leaves cleanly and the shelf underside is the top boundary with no book bodies. The bench should fill the middle 60%. |
| Library (`zone_library.png`) | fails | Books are about 15% of the frame, upper right. Window, clock, wall screen and the hoodie (bottom-centre 25%) dominate. The moon is half cut by the jamb, and the right end of the shelf is cut. | Camera at shelf height, facing the lower shelf straight on. The shelf spans about 60% of the width, all books whole, certificate below as secondary. No chair, no window. |
| About (`zone_about.png`) | fails | The left 25% is a near-black adjoining wall. The centre is the dead TV, the bed is cut by the bottom edge, and the chair and "CLASS" label intrude bottom-right. No subject. | Swing right about 15 degrees and drop the camera, so the dark wall leaves the frame. Compose corkboard, lead and bed as a triangle, with the bed whole in the lower third. The TV goes to the edge or out. |
| Contact (`zone_contact.png`) | weak | The envelope is centred but only about 15% of the width, out-shone by the brighter, larger clipboard. The bottom ~40% is empty desk front and drawer; hoodie bottom-right, TV corner left. | Move about 40% closer and lower. Envelope at 30-35% of the width in the lower-middle, clipboard as secondary upper-left, desk edge just out of frame. |

The prop close-ups that need re-aiming are listed in the framing column of section 2. The worst: luca_bed (wrong target), speaker (lamp occludes), drawer (chair occludes), eeg_headset, lego and teer_device (subject too small).

---

## 4. Do not change: these work

- **Corner camera and L-desk layout.** The three-quarter corner reads as a real room and is clearly not the reference's head-on desk.
- **Reaction timer.** The acrylic case, legible LCD and red button make it the best prop. Keep the model; fix only the LED cue and the timer cameras.
- **Screen content on monitor, phone and wall screen.** EEG traces, the ZeroRisk "All clear" screen and the Operations dashboard are typographic, calm, on-palette and legible. They follow the owner's taste better than anything else in the scene.
- **The CLASSIFIED drawer plate with lock.** It reads instantly and its tone is dry, not a gag.
- **The bench cluster's density.** The TEER meter, well plate and electrode stand, soldering stand with sponge, multimeter, breadboards and component drawers are credible, intentional mess.
- **Lamp pool shape and colour.** It is the right key light. It needs to dominate, not change.
- **Walnut wood and the warm-props-on-dark-room idea.** Keep the pairing; only the wall chroma is wrong.
- **The Lego half-built house with its instruction sheet.** It reads as a half-built set. Move the helping-hands; keep the set.
- **Clock.** Live IST, legible, wood rim.
- **Top shelf.** Drone and hydro rig, with the Pi rig out from behind the plant, read cleanly.
- **Top-bar structure.** Mono-caps nav, ember underline on the active item, dark gradient scrim. This is the owner's "top bar of mono caps links"; fix the size and font, not the idea.
- **Paper artefacts as interaction points.** The CV clipboard and the envelope fit the owner's stated liking for paper.
