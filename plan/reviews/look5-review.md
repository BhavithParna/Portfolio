# Look 5 review: independent art direction and QA, 2026-11-18

Reviewer: independent (did not build this). Read-only, except this file.
Inputs: every PNG in `.work/shots/look5/` (home_on, home_on_ui, home_on_full, home_on_pre, home_on_again, home_off, home_off_full, home_1440, 4 zones, 26 props, 5 timer states, 5 LCD textures), `report.json`, `plan/reviews/look4-review.md`, `plan/room-spec.md`.
Coordinates are pixels in the 2000x1125 frames (home_1440 uses its own 1440x900 space). Luminance (L) is the Rec.709 mean on a 0 to 255 scale, measured on the PNGs. These are software-renderer captures, so frame rate and fade smoothness are not judged.

## 1. Verdict

**Yes, show it to the owner as a first real look, live, with a short known-issues list.** Every look-4 item that would have embarrassed the build on a first click is gone: the rehab controller no longer reads as a pipe bomb, the CV and certificate carry clean real text, the bricks sit on the desk, the lamp-off state is a navy room and not a black one, the render no longer goes soft after a toggle, the wordmark is Playfair with its echo, and the reaction timer plays through to a real result on camera. The lamp-on home frame holds its value order (pool L 174, clouds 137, papers 109) and still looks cosy and specific. It is not finished. The room's right-hand "life" side (About zone, Luca's corner, basketball, drawer) is dim and flat, the Library's spines are still blank labels, sparkle texels still trace the lamp shade, the window backdrop still breaks from three close-up cameras, and the lamp-off state is readable but sits at the dark end of acceptable. None of these is a "what is that?" defect, which is the bar for a first look.

---

## 2. Status of the look-4 ranked defects

| # | Look-4 defect | Status | Evidence in look 5 |
|---|---|---|---|
| 1 | Lamp off crushes to black | **Fixed, at the low end** | `home_off.png`: 13.6% of pixels below L 4 (was 61%); the claim checks out. Off/on mean 0.55 (target 0.45 to 0.55). Walls are navy, not black: left wall L 7.6 (3,8,18), above the lamp L 6.3. The far wall wash is now slate (9,15,28), no longer a blue spotlight. Still: 52% of the frame is below L 10 and 74% below L 16, and the walls sit just under the L 8 floor that look 4 asked for. No visible window sheen on the sill, jambs or chair. See section 5. |
| 2 | Rehab controller reads as a pipe bomb | **Fixed as a misread, partly as a prop** | `prop_rehab_controller.png`: an open trough with a cream liner, a rounded sensor pod, a strap with a D-ring, a loose strap end and a red squeeze ball. No one will read it as a device to fear. It reads as a rigid forearm splint rather than a padded brace: the shell has no visible padding or fabric, and the liner shows blocky lightmap squares (780-1200, 500-800). At zone distance (`zone_workshop.png` 420-620, 450-580; `prop_laptop.png` 120-380, 490-660) it reads as a cut length of pipe or a scoop. |
| 3 | Chrome typography | **Mostly fixed** | `home_on_ui.png`: wordmark (28-215, 22-52) is Playfair Display at 28 px, weight 600, with the ember echo. Not fixed: "WORKSHOP" (1688-1760, 30-42) still sits on the hydro-rig camera head (1625-1740, 35-90); "DETAIL: AUTO" (1660-1752, 1085-1095) is still in the default chrome; the sky credit is still dim grey on the floor and ball. |
| 4 | Paper props mush or glitched, blank spines | **Partly** | CV: fixed. `prop_cv_clipboard.png` and `zone_contact.png` show a clean page with name, section heads and entries; no smear, no black blocks. Certificate: fixed. `prop_certificate.png` reads "Certificate of Appreciation / Anveshana Competition / Bhavith Parna"; the top-edge sparkle is gone. Spines: **not fixed**. `zone_library.png` (370-1470, 345-625) and `prop_books.png`: every spine now has a label block and gilt rules, but no title on any book. |
| 5 | Floating bricks, gold band on legs | **Fixed, one residue** | `prop_lego.png`: bricks sit on the base plate, two loose bricks lie on the desk (1150-1300, 980-1100), no tan back face or light leak. Legs are dark in `home_on.png` (1690-1702, 760-1120). The laptop is clear of the Lego wall in `zone_workshop.png` (gap at x 1290-1330). Residue: a thin gold line still runs along the underside of the long arm's front edge, `timer_*.png` and `prop_reaction_timer.png` (1560-2000, 915-1000), `prop_envelope.png` (1700-2000, 740-760). |
| 6 | Window backdrop mirrors and smears | **Partly** | The mirrored Rorschach seam is gone. In its place: (a) `prop_helmet.png` (1480-1960, 680-830) and `prop_wall_screen.png` (0-290, 700-1000): the lower sky is a flat red-pink fill with vertical streaks, like a curtain; (b) `prop_eeg_headset.png` (0-130, 330-560): a hard vertical edge with a stretched, blurred smear beside it, which is the photo's left edge clamped; (c) `prop_lamp.png` (0-200, 0-800): the sky is still a magnified red-to-blue smear. |
| 7 | Soft render after toggle, 6 to 8 s fades | **Fixed** | `report.json`: sharpness ratio after the round trip is 1.00 (frame), 1.03 (wall screen), 0.99 (clock). Fades are 680 ms off and 1183 ms on (full tier 860 / 923 ms). The on-fade is about twice the 300 to 600 ms target. Note the round-trip shots ran at DPR 0.75 with SMAA; only the first-load `home_on.png` is DPR 1. |
| 8 | Close-ups and About frame miss the subject | **Partly** | Fixed: `prop_photo_frame.png` (arm now passes top-right, clear of the face), `prop_monitor.png` (panel fills about 60% of the width), `prop_luca_board.png` (board about 58%), `zone_about.png` (chair, desk and window are out). Not fixed: `prop_basketball.png` (still dark, see below), `prop_books.png` (still wide, speaker cut at the right edge), `prop_rehab_controller.png` (better, about 55% wide, laptop corner intrudes bottom-right), `prop_certificate.png` (about 30% wide, seen from below, shelf bracket hanging in at 840-900, 0-240). |
| 9 | Timer interaction unverified | **Fixed** | `timer_0_idle` to `timer_4_summary` all hold the same framing on the timer. LCD reads "Press to start", "Trial 1 of 5 / Wait...", "NOW!" with the LED lit, "Trial 2 of 5 / 245 ms", "Avg 258 ms / Best 217 ms". `lcd_*.png` textures are crisp. LCD text is about 20 px tall in frame and legible. |
| 10 | Centre mass, black voids, edge slivers | **Partly** | The chair and hoodie are unchanged: still the largest shape, dead centre (730-1165, 665-1125). Under the desk is no longer a flat slab (L 20, legs and cables read). The corkboard sliver is gone; a whole framed 10-20 print sits there (55-205, 305-480). The dog-bed sliver remains: `home_1440.png` (0-70, 830-900) and `home_on.png` (0-50, 1080-1125). The left desk is better dressed (notebook, pen, sticky pad, tape). |

Also carried from look 4: sparkle texels on the lamp shade are **not fixed**, and they are on both silhouettes, not only the left edge (`home_on.png` 1128-1195, 440-520; about 14 dots on the left edge and 8 on the right at 6x zoom).

---

## 3. New defects since look 4, ranked by how much a visitor would notice

1. **The About side is a dim, flat room.** `zone_about.png`: the left wall is one unmodulated charcoal plane over the whole lower-left 45% (0-950, 480-1125), mean frame L 23.5. The corkboard, the only bright thing, sits in the top-left; the TV and cabinet still take the right 30% and the helmet is cut by the top-right corner (1720-1970, 0-170). `prop_luca_bed.png` has a black wall over the left 30%. This is the personal zone, and it has the least light and the least to look at.
2. **Lamp off makes the knee-hole brighter.** `home_off.png` vs `home_on.png`: the skirting under the desk goes from L 14 to L 25 and reads as a glowing cream strip (1190-1560, 800-870); the wall panel beside the drawers goes lavender (830-900, 760-860, L 27); the chair back rises from L 7 to L 11. Switching a lamp off should not light the floor line. It draws the eye to the cables.
3. **Red curtain sky.** `prop_helmet.png` (1480-1960, 680-830), `prop_wall_screen.png` (0-290, 700-1000): the graded fill below the photo is a saturated red with vertical streaks. It is better than the mirror but still reads as synthetic. Listed under defect 6 above; ranked here because it is a new look.
4. **Backdrop edge smear behind the EEG headset.** `prop_eeg_headset.png` (0-130, 330-560): hard vertical seam plus a stretched blur in the left pane. This is the hero project's close-up.
5. **The portrait is soft and streaky at its own close-up.** `prop_photo_frame.png` (835-1160, 320-780): hair and glasses show directional smearing; the face has no sharp feature. The lamp spring enters top-right as a chunky faceted zig-zag with white glints (1730-2000, 80-480); the same spring is in `prop_mug.png` (1700-2000, 0-290). I cannot tell if the blur is in the source photo (see section 7).
6. **Milky haze patches on the long desk.** `prop_phone.png` (1150-1750, 640-900), `prop_envelope.png` (300-900, 380-520), `timer_*.png` (400-750, 400-600): soft whitish clouds on the wood that do not match any light source. Reads as a low-resolution lightmap or fog on the varnish.
7. **Dotted white texels on Luca's board.** `prop_luca_board.png`: a dotted vertical line below the second photo (750, 330-410) and below the fifth (1355, 320-350). Same family as the shade sparkle.
8. **Monitor header is hidden by the headset.** `prop_monitor.png`: the title reads "10-20 ·ntage" and the first channel label is covered (500-640, 200-300); a sticky note covers the end of the O2 trace (1445-1580, 745-880).
9. **Rehab liner lightmap blocks.** `prop_rehab_controller.png` (780-1200, 500-800): visible square patches inside the trough.
10. **Thick white cable off the bench edge.** `zone_workshop.png` (990-1040, 740-1125) and `prop_laptop.png` (1010-1030, 790-1125): a ruler-straight white rope drops down the middle of the bottom edge. Present in look 4; now more prominent because the void behind it is lit.
11. **Dashed stitching on the chair back.** `home_off.png` and `home_on_again.png` (1005-1040, 800-900): the two seam lines break into dashes at DPR 0.75.
12. **Shelf crack.** `prop_speaker.png` (0-450, 800-870): a dark slit along the shelf's front face.

---

## 4. Per-prop verdicts

| Prop | Reads as the object? | Frame good? | Note |
|---|---|---|---|
| basketball | yes | no | Claim confirmed: close-up mean L 16, 56% below L 10. The ball is about 26% of the width; the right 35% is black wall. Smooth, no pebble grain. |
| books | partly | no | Label blocks and gilt rules on every spine, no titles. Close-up still wide; speaker cut at the right edge. |
| certificate | yes | weak | Clean real wording and seal. Framed small, skewed, from below; a shelf bracket hangs into the top. |
| clock | yes | yes | Clean dial, live hands. Brand marks are still placeholder bars. |
| cv_clipboard | yes | yes | Clean, legible to the skills line. Left 30% of the frame is black wall. |
| drawer | yes | weak | CLASSIFIED plate and lock read at once. Frame is very dark (mean L 12, 87% below L 16) and tilted. |
| drone | yes | yes | Ducted quad, salmon props. Good. |
| eeg_headset | yes | yes | Frame, board and leads read against the traces. Backdrop seam in the left pane. |
| envelope | yes | yes | Now has thickness, a wax seal and a pen. Bottom third of the frame is the desk's dark front. |
| helmet | yes | weak | Band, perfboard and strap read. Still a smooth hemisphere with no rim; about 20% of the width; red curtain sky on the right. The new 10-20 print beside it is a good addition. |
| hydro_rig | yes | yes | Gantry, Pi, plant, lanyard. Good. |
| lamp | yes | yes | Shade gradient from enamel to glow is lovely in close-up. Sparkle on both shade edges from home; smeared sky at the left; a blown white blob on a headset wire (440-500, 770-800). |
| laptop | yes | yes | TeerBench UI is dim but legible at close range. White cable cuts the bottom edge. |
| lego | yes | yes | Half-built house, booklet, loose bricks on the desk. The best fix of this pass. |
| luca_bed | partly | weak | Round cushion, striped towel, rope toy. Reads as a pouf until you see the toy. Left 30% black. |
| luca_board | yes | yes | Board fills the frame; real photos. Photos are dim and sepia; dotted texels; the LUCA card has a pin over the name and placeholder bars. |
| monitor | yes | yes | Panel fills the frame, traces calm. Headset hides the header. |
| mug | yes | yes | Still the best small prop. Lamp spring intrudes top-right. |
| phone | yes | yes | ZeroRisk screen crisp. Phone is only about 13% of the width; haze on the desk beside it. |
| photo_frame | yes | partly | Claim confirmed: the arm no longer crosses the face. The portrait itself is soft and streaky; spring in the top-right corner. |
| reaction_timer | yes | yes | Best project prop. All five states verified. Gold line on the desk edge bottom-right. |
| rehab_controller | partly | partly | Reads as a rigid arm splint with a squeeze ball, not a pipe and not a threat. Not yet "padded brace"; reads as a pipe offcut at zone distance. |
| speaker | yes | yes | Clean model with a lit LED. Shelf crack lower-left. |
| teer_device | yes | yes | Meter, well plate, electrode stand, iron. Strong frame. |
| tv | yes | yes | Liminal corridor, right intensity. Left half of the frame is empty wall. |
| wall_screen | yes | weak | Dashboard legible. Shot from below at a tilt; red curtain sky on the left. |

Tally: 22 read, 4 partly (books, luca_bed, rehab_controller, and photo_frame on frame only). Look 4 was 17 / 7 / 2. No prop fails outright.

---

## 5. Zone verdicts and lamp-off verdict

| Zone | Verdict | Notes |
|---|---|---|
| Workshop (`zone_workshop.png`) | **Good** | Pool on the left, Lego on the right, real certificate above. Trims: two bracket stubs hang from the top edge (470-500, 0-45; 1490-1530, 0-65); the component drawers are cut at the left edge (0-110, 330-490); the white cable and a bright skirting band fill the bottom 20%. |
| Library (`zone_library.png`) | **Good frame, unfinished content** | Shelf straight on, every book whole, speaker whole, no cut desk items. The spines are still untitled, and this zone's subject is the books. The wall splits hard into brown on the left and saturated cobalt on the right (1100-2000, 150-1125), close to the blue that look 4 said not to bring back. |
| About (`zone_about.png`) | **Weak** | Better aimed than look 4, but dim and empty: a flat charcoal wall over the lower-left 45%, the TV still taking the right 30%, the helmet cut at the top-right. See new defect 1. |
| Contact (`zone_contact.png`) | **Good** | Best zone. Clean CV upper-left, phone centre, envelope and notebook lower-right. Trims: the left 17% is black wall (0-340); the timer is cut by the right edge (1810-2000, 600-800). |

**Lamp off (`home_off.png`, `home_off_full.png`): a moody, readable room, at the dark end.** The claim is true: 13.6% of pixels are below L 4, and both tiers match (14.3% at full). Every piece of furniture separates from the wall, the walls are navy and not black, the window no longer looks like a poster, the shade keeps a dull orange, and the screens, LCD and power-strip LED become the points of interest. It is not "just dark". Three reservations: half the frame is below L 10, so on a laptop in a bright room it will look darker than it does here; the window still casts no visible light on the sill, jambs or chair, so the moon and clouds light nothing; and the knee-hole gets brighter when the lamp goes off (new defect 2).

---

## 6. Top 5 fixes, in order

1. **Light the About side.** Add a low warm source or bounce for Luca's corner (a small practical, or more TV and window spill) so the left wall has a gradient and the bed, lead and board sit in one pool. Reframe `zone_about` so the TV leaves and the helmet is not cut. Lift `prop_basketball` and `prop_drawer` by about a stop.
2. **Finish the window backdrop for every camera.** Enlarge or curve the plane so no ray reaches the photo edge (`prop_eeg_headset`), replace the red streaked fill with a soft navy-to-peach grade (`prop_helmet`, `prop_wall_screen`), and re-check `prop_lamp`.
3. **Kill the sparkle and lightmap residue.** Dilate the lightmap islands or pad UVs on the lamp shade and Luca's board, fix the gold line under the long arm's front edge, the rehab liner blocks, and the haze patches on the long desk.
4. **Put titles on the spines.** Small-caps titles from the Library data on the existing label blocks. This is the last placeholder surface in a zone whose subject it is.
5. **Tune the lamp-off bake.** Raise the wall floor to about L 10, add a visible cool sheen from the window on the sill, jambs and chair back, and stop the skirting and knee-hole wall from brightening when the lamp goes off. Shorten the on-fade to about 600 ms.

Next in line: turn the chair another 20 degrees and slide it left (unchanged since look 2); give the rehab controller visible padding and fabric; move "WORKSHOP" off the hydro rig and "Detail" out of the default chrome; crop out the dog-bed sliver; check the portrait source.

---

## 7. Not judged, and inferred

Not judged:
- Frame rate, fade smoothness and the feel of the lamp toggle (software renderer; `report.json` shows 1 frame during each fade).
- How the auto tier behaves on a real GPU. Here it settled at DPR 0.75 with SMAA for the round-trip shots.
- Lamp-off versions of the zones and props. Every zone and prop shot is lamp-on.
- Hover, focus and click states, labels, the orbit limits, and any phone-width layout.
- Whether the CV and certificate facts are correct. I judged legibility only.

Inferred, not seen:
- That the portrait's blur comes from the source photo or its texture size. I only see that it is soft and streaky in `prop_photo_frame.png`.
- That the EEG-shot smear is the photo's left edge under clamp-to-edge, and that the haze patches and liner blocks are lightmap resolution. These are readings of the artefact shapes.
- That the brighter knee-hole in lamp-off comes from a fill light in the off bake.
- That the gold line is the same material or lightmap seam as look 4's gold band.

---

## Do not change: these now work

- Everything on look 4's list still holds: the lamp-on value order, the window plate from the home camera, real photographs, the TV corridor, the screens, the timer, TEER cluster, drawer plate, hydro rig, drone, mug, speaker, and the lamp silhouette.
- The CV page and the certificate. Clean, real, legible at zone distance.
- The Lego house, booklet and loose bricks.
- The reaction timer's five states and its camera.
- The Contact zone composition.
- The wordmark in Playfair with the ember echo.
- The framed 10-20 print by the helmet.
- The lamp-off wall colour (navy, with red in the far wash). Lift it; do not re-tint it.
