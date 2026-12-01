# Look 4 review: independent art direction and QA, 2026-11-18

Reviewer: independent (did not build this). Read-only, except this file.
Inputs: `.work/shots/look4/` (home_on, home_on_full, home_on_again, home_off, home_on_ui, home_1440, 4 zones, 26 props, 4 timer states, report.json; there is no `extra/` folder), `plan/plan.md` section 3, `plan/reviews/gate-a.md`, `plan/reviews/look2-review.md`, `plan/room-spec.md` section 1.
Coordinates are pixels in the 2000x1125 frames (home_1440 uses its own 1440x900 space). Luminance (L) is the Rec.709 mean on a 0 to 255 scale, measured on the PNGs. Sharpness is the mean absolute Laplacian.

## The pass in one paragraph

This is a real step up. The lamp-on home frame now has a clear value order: lamp pool L 189, clouds 148, then the paper props at 110 to 130. The window reads as dusk, not night. Blue pixels fell from 48% to 15% of the frame. The TV shows the liminal corridor, and Luca's board and the photo frame carry real photographs. At 2000x1125 the frame looks cosy and specific. What still lets it down is everything that happens after the first frame: the lamp-off state is mostly crushed to black; the render goes soft after a toggle; the rehab controller now reads as something alarming; and the paper props, which the owner likes most, are mush or glitched. The type in the chrome is still a fallback font.

---

## 1. Status of the look-2 defects

| # | Look-2 defect | Status | Evidence in look 4 |
|---|---|---|---|
| 1 | No focal point | **Fixed** | Lamp pool 189 is the clear peak, clouds 148 come second, then envelope 130, certificate 113, clipboard 110, shade 104, blind 94. The greyscale pass shows one peak with the window second. |
| 2 | Lamp off does almost nothing | **Fixed, overshot** | The off/on mean is 0.39 (target was 0.6 or less). But 61% of the off frame is below L 4 and 71% is below L 10. See new defect 1. |
| 3 | Window reads as night | **Fixed** | Peach clouds fill the lower ~45% of both panes. The upper sky is L 55 against L 13 on the left wall, so the window is now the cool second-brightest area. Still missing: any glass sheen and any spill into the room. The backdrop also shows a seam from oblique cameras (new defect 6). |
| 4 | Chair and hoodie own the centre | **Partly** | The hoodie is a deeper rust (mean 38,11,6) with real drape and sleeves. The chair turned only about 15 to 20 degrees and is still the largest mass, dead centre (730-1165, 665-1125). The hoodie is still clay-smooth with no knit. |
| 5 | Cobalt walls, too much blue | **Fixed** (residue) | Blue pixels fell from 48% to 15%. The corner gets warm bounce (48,33,21). The far right wall is still saturated cobalt (21,28,55 at 1850-1990, 400-600), and with the lamp off it is pure blue (2,21,53). |
| 6 | Owner surfaces are placeholders | **Partly** | Fixed: Luca photos, the portrait, and the dark TeerBench laptop UI. Not fixed: book spines, which are still white label blocks and blur, plus mush text on the CV and the certificate. |
| 7 | Dead black TV with green spill | **Fixed** | The liminal corridor runs at 0.3 intensity and the spill is gone. |
| 8 | Zone cameras miss their subjects | **Partly** | Library and Contact are now well framed, Workshop is decent, and luca_bed has its own shot. About is still weak (section 4). |
| 9 | Bake and geometry artifacts | **Partly** | (a) Casing leak: fixed. (b) Sparkle texels: **not fixed**. They still trace both silhouettes of the lamp shade (home_on 1128-1195, 440-520), the certificate's top edge, the TV's top edge and the timer case's bottom edge. (c) Ribbon alpha boxes: fixed. (d) Towel holes: fixed. (e) Blind blotches: fixed. (f) Puck noise: gone, because the pucks were removed. (g) About-wall banding: faint, mostly fixed. New artifacts in this pass: floating bricks, gold edges on the desk legs and sides, and a mirrored sky. |
| 10 | Key props don't read from home | **Partly** | Fixed: the lamp (both arms in profile, glowing shade, speaker moved to the shelf), the helping-hands (gone) and the pucks (gone). The rehab controller was redesigned but still fails, and worse (new defect 2). |
| 11 | Soft, aliased render | **Partly** | The first load is DPR 1.0 and 36% sharper than look 2 (6.23 vs 4.59). After a lamp toggle the frame is half as sharp: on the unchanged wall screen, 13.95 → 7.25, and on the clouds, 9.84 → 5.57, in home_on_again and home_off. SMAA is off, and the shade edges stair-step. |
| 12 | UI chrome | **Not fixed** | The wordmark is still the Times/Liberation fallback at 21 px with no echo. "DETAIL: AUTO" is still in the default chrome (renamed and dimmed). "WORKSHOP" still sits on the hydro-rig camera head. |

"Also noted" items from look 2: Fixed: rug fringe (now a continuous strip, though it reads a little like teeth), basketball whole, certificate clear of the bracket, mouse clear of the timer, sticky note clear of the casing, EEG lead now ends at the desk, helmet hook stub, LED glow, clock streak gone, thinner jumpers. Partly fixed: the floor cable now coils at the strip but runs as a ruler-straight diagonal from the desk edge. Not fixed: corkboard sliver at the home frame's left edge (0-75, 265-535); dog-bed sliver at 1440 (0-70, 860-900); Lego still touching the laptop; timer state captures.

---

## 2. The 10 most damaging remaining defects, ranked

### 1. Lamp off crushes the room to black, and the window lights nothing
- **Image:** `home_off.png`.
- **Where:** 61% of pixels are below L 4.
  - Lost: the left wall (220-450, 450-650) at L 2.9, the back-wall corner above the lamp (1180-1300, 100-300) at L 1.2, the TV cabinet (60-480, 880-1000) at L 2.2, and the drawer pedestal and chair.
  - The walls and jambs around the window are pure black while the window holds a bright warm sky (clouds L 145), so it reads as a poster on a black wall.
  - The only lit wall is the far end of the bench wall, a pure-blue wash (2,21,53, zero red) that reads as an off-screen blue spotlight.
- **Why it matters:** this is dusk, not midnight. Gate A #4 says no crushed black, and the lamp is the room's main interaction: the owner's first click lands here.
- **Fix:**
  - Raise the window portal light about 1.5 stops in the off bake. Tint it from the photo (warm low, navy high) so it throws a visible cool-warm sheen on the sill, jambs, clipboard, chair back and the near wall.
  - Add a floor of sky/env fill so no wall is below about L 8.
  - Pull the blue wash toward slate (about `#2a3550`) so it carries some red.
  - Targets: off/on 0.45 to 0.55, under 10% of pixels below L 4, and the furniture silhouettes still separable.

### 2. Rehab controller reads as a pipe bomb
- **Images:** `prop_rehab_controller.png` (690-1335, 430-690); also `prop_teer_device.png` (320-770, 265-415) and `zone_workshop.png` (705-890, 515-580).
- **Where:** a closed perforated cylinder with a digital module and wires strapped on top, beside a black cylinder on a disc. That is the stock shorthand for an improvised device. Nothing says forearm, wearable or children's rehab.
- **Why it matters:** it is a clickable project, and for a portfolio this is the worst possible misread.
- **Fix:**
  - Rebuild it as an open C-section cuff (about 270-degree wrap, opening toward the camera, about 20 cm), with two fabric straps and D-ring buckles.
  - Give it a small rounded sensor pod (no LCD, no exposed wires) and a soft grip ball in teal or ember.
  - Lay it at an angle, not parallel to the wall.
  - Better: model it from the owner's hardware photo, which is still pending.

### 3. Chrome typography is still wrong
- **Image:** `home_on_ui.png`.
- **Where:**
  - The wordmark "Bhavith Parna" (28-150, 20-45) is Times/Liberation Serif fallback shapes, not Playfair Display. It is 21 px with no offset echo. The owner judges typography first, so this is the one element he is sure to read.
  - "DETAIL: AUTO" (1660-1750, 1083-1097) is still debug chrome. The Unsplash credit is grey on the busy rug.
  - The "WORKSHOP" baseline (1688-1760, about 37) sits on the hydro-rig camera head (1625-1700, 40-85).
- **Fix:**
  - Self-host Playfair Display as woff2 and use `font-display: block` for the wordmark. Assert `document.fonts.check('30px "Playfair Display"')` in the capture harness before shooting. Set the wordmark at 30 px with the echo.
  - Move Detail into a settings popover.
  - Put the credit on a small scrim bottom-left over the dark cabinet or floor.
  - Tilt the home camera down 3 degrees or lower the hydro rig 8 cm, so at least 60 px of wall sits under the nav.

### 4. The paper props carry mush or glitches, and the Library's spines are still blank
- **Images:**
  - `prop_cv_clipboard.png`: a glowing white smear (820-905, 433-447) and two black blocks (830-880, 478-500 and 840-882, 588-615). The same marks are plainly visible in `zone_contact.png` (395-500, 5-15; 415-470, 55-82; 435-487, 195-222).
  - `prop_certificate.png` (735-1300, 345-760): dashed placeholder text, with sparkle along the top edge (710-1310, 335-360).
  - `zone_library.png` (440-1410, 230-475): every spine is a white block plus blur, in the zone whose subject is the books.
- **Why it matters:** paper artefacts are what the owner likes most, and here they look unfinished or broken.
- **Fix:**
  - Find the CV texture bug. The smear and black blocks look like an emissive or alpha channel leaking from the text atlas, or a mip/bleed problem. Render the CV page from the real CV layout so the name and section heads read at the Contact zone.
  - Put real award wording on the certificate.
  - Texture the spines from the Library data (titles in small caps, gilt rules) on a 2K atlas.

### 5. Floating bricks and mismatched edges on the bench's right end
- **Images:**
  - `prop_lego.png` (1475-1585, 735-950): three Lego bricks hang in mid-air past the desk edge, below the desktop. The same is visible in `prop_laptop.png` (1640-1720, 670-775) and `home_on.png` (1790-1820, 728-748).
  - The black desk legs and the desk's side faces carry a bright gold/olive band: `home_on.png` legs at x 1690-1702, y 760-1120 and x 1825-1840, y 740-990; `prop_lego.png` (1440-1600, 520-1125). It reads as a material or lightmap seam.
  - The tall Lego wall shows a tan back face and a white light-leak sliver (`prop_lego.png` 735-775, 330-800).
  - The laptop's right corner is still jammed into that wall (715-770, 590-730).
- **Fix:**
  - Raycast-drop every scatter brick onto the desktop, and delete any below desk height.
  - Assign the leg/side faces to the dark-metal material, or re-UV them out of the wood lightmap island.
  - Close the Lego wall's back face.
  - Move the Lego 4 cm away from the laptop.

### 6. The window backdrop mirrors, and smears, from close-up cameras
- **Images:** `prop_helmet.png` (1480-1960, 600-820); `prop_wall_screen.png` (0-290, 690-930); `prop_lamp.png` (0-200, 300-800).
- **Where:**
  - In the helmet and wall-screen shots the clouds fold into a Rorschach mirror line (helmet y about 705). The camera is seeing past the photo's lower edge into a mirrored repeat.
  - In the lamp shot the photo is magnified to a soft smear with a dark blob.
- **Fix:**
  - Use clamp-to-edge rather than mirrored repeat.
  - Enlarge the backdrop plane or curve it, so every camera ray through the glass lands inside the photo. Extend the photo's bottom with a soft graded fill.
  - Check all 30 cameras, not just home.

### 7. The render goes soft after a toggle, and the fades are 6 to 8 seconds
- **Images:** `home_on_again.png` and `home_off.png` vs `home_on.png`; `report.json` (`fadeOffMs` 8322, `fadeOnMs` 5749).
- **Where:** after the lamp round-trip, sharpness on regions that did not change is halved: wall screen 13.95 → 7.25, clouds 9.84 → 5.57. The auto tier apparently downgrades during the fade and never recovers. Shade edges stair-step, and SMAA is off. An 8-second fade on a light switch will also feel like lag.
- **Fix:**
  - Exclude transition frames from the tier's frame-time sampling.
  - Add hysteresis that climbs back after about 2 s of good frames.
  - Turn on SMAA whenever DPR is below 1.
  - Make the fade 300 to 600 ms (a brief warm ramp on, quicker off).

### 8. Close-ups and About frame that miss their subject
- **Images and where:**
  - `prop_photo_frame.png`: now that the real portrait is in the frame, the lamp's lower arm cuts diagonally across the face (arm 380-1300, 150-900; face 900-1100, 420-700), and the elbow joint fills the top-left foreground.
  - `zone_about.png`:
    - The left 13% is a near-black side wall (0-270).
    - The TV is the centre of the frame.
    - The chair is a cut, dark foreground occluder over the right 25% (1500-2000, 240-1125).
    - The window, monitor and wall screen compete in the upper right (1150-1860, 0-560).
  - `prop_monitor.png`: a desk overview, with the monitor at about 25% of the width.
  - `prop_books.png`: shot from above, books about 45% of the width.
  - `prop_basketball.png`: L about 26 overall, with a desk leg filling the left 20%.
  - `prop_rehab_controller.png`: the subject is about 30% of the frame, with half the frame an empty lamp pool.
- **Fix:** zone-by-zone reframes are in section 4. Photo frame: move the camera about 25 degrees left, or orbit low, so the arm passes beside the frame, not across the face. Monitor and books: push in until the subject is 55 to 65% of the width.

### 9. The one playable interaction is still unverified
- **Images:** the `timer_*.png` set.
- **Where:**
  - `timer_0.png` frames the wall screen and clock.
  - `timer_1_armed.png` frames the monitor, with the timer out of frame.
  - `timer_3_result.png` shows "Trial 2 of 5 / Wait..." (870-1080, 615-660), not a result.
  - Only `timer_2_led.png` is right: the LED now glows and "NOW!" shows. LCD text is still about 14 px tall.
- **Fix:**
  - Wait for the camera to settle before each capture.
  - Drive the state machine through to a real result.
  - Push the timer camera about 30% closer, or echo the time in the UI.

### 10. Centre mass, black voids and edge slivers
- **Images:** `home_on.png`, `home_1440.png`.
- **Where:**
  - The chair is still the largest shape in the frame, dead centre.
  - The under-desk area (1180-1850, 690-960) is a flat L < 4 slab; 24% of the lamp-on frame is below L 10.
  - Corkboard sliver at the left edge (0-75, 265-535); dog-bed sliver at 1440 (0-70, 860-900; Gate A #7).
  - The left desk is sparse (clipboard, phone, timer, envelope on bare wood), so "lived-in messy" reads as curated-tidy.
- **Fix:**
  - Swing the chair another 20 degrees toward the left desk and slide it 30 cm left.
  - Give the under-desk void a little bounce (a rug-coloured fill) so the leg silhouettes read.
  - Either include the corkboard whole or pan it out; fix the 1440 crop.
  - Add two or three pieces of intentional clutter to the left desk: a breadboard with jumpers, a solder spool, a folded datasheet.

---

## 3. Per-prop verdicts

| Prop | Verdict | Reason |
|---|---|---|
| basketball | weak | Smooth ball with a simple cross seam; reads as a generic orange ball, no pebble grain. Close-up is very dark (L about 26), and a desk leg fills the left 20%. Now whole in the home frame. |
| books | weak | Varied heights, colours and a laid stack help, but every spine is a white block plus blur, with no titles. The close-up is from above and too wide. |
| certificate | weak | Seal and ribbon are clean now (alpha boxes gone) and the bracket clash is fixed. Text is dashed placeholder, sparkle runs along the top edge, and it is framed small and oblique. |
| clock | reads | Clean dial, live IST hands, streak gone. The brand text is still placeholder bars. |
| cv_clipboard | weak | Clipboard and paper read. The CV has a glowing smear and two black glyph blocks, at close-up and in the Contact zone. |
| drawer | reads | The CLASSIFIED plate and lock read instantly; the chair no longer occludes it. |
| drone | reads | Ducted quad with salmon props, well framed. Front ducts overhang the shelf edge slightly. |
| eeg_headset | reads | Tight framing: the Ultracortex frame, board and leads read, with the traces behind. The royal blue still looks toy-like from home, and there is no visible hook on the monitor. |
| envelope | weak | Reads as an envelope with a pen, but it is a zero-thickness card with printed flap lines, the brightest paper on the desk, and the pen has no contact shadow. |
| helmet | weak | Better: there is now a band, PCB, strap and hook stub. Still a smooth hemisphere with no vents or rim thickness. The close-up is wide (helmet about 20%), and the window beside it shows the mirrored-sky seam. |
| hydro_rig | reads | Gantry, camera, Pi, plant and SIH lanyard are all legible; well framed. |
| lamp | reads | Both arms in profile from home, the shade glows, and the speaker has moved off it. Sparkle texels still trace both shade silhouettes. The close-up has the EEG headset as a foreground occluder bottom-left and a smeared sky. |
| laptop | reads | The dark TeerBench UI sits at the right brightness. Its corner is still jammed into the Lego wall. |
| lego | weak | The half-built house reads. Bricks float in mid-air past the desk edge, there is a light leak and tan back face on the tall wall, and the desk edge beside it has the gold band. |
| luca_bed | reads | Own shot now: bed whole, striped towel, rope toy. The towel is a stiff flat sheet with a lifted edge. |
| luca_board | reads | Real Luca photos and a "LUCA" card. The close-up is dim and small: the board is about 32% of the width, the left 25% is black side wall, and each photo is about 90 px. |
| monitor | reads | Traces, channel labels and 250 Hz are calm and legible. The close-up is a desk overview (monitor about 25%). |
| mug | reads | Handle, coffee, ember stripe and a cup ring; the best small prop. |
| phone | reads | The ZeroRisk "All clear" screen is crisp and on-brand. |
| photo_frame | fails | The real portrait is in now, but in its own close-up the lamp arm cuts across the face and the elbow joint dominates the foreground. |
| reaction_timer | reads | Still the best project prop; the LCD is legible and the mouse is clear. A faint dashed sparkle runs along the case's bottom edge. |
| rehab_controller | fails | A closed perforated cylinder with a strapped-on digital module and wires reads as a pipe bomb or foam roller, not a wearable cuff. |
| speaker | reads | Moved to the shelf with a bookend; clean model and framing. |
| teer_device | reads | The "124.6 Ω" meter, well plate, electrode stand and iron sell lab gear; tight framing. |
| tv | reads | The liminal corridor at low intensity; the green spill is gone. |
| wall_screen | reads | The Operations dashboard is legible. The mirrored-sky seam shows at the left edge of the close-up. |

Tally: 17 read, 7 weak, 2 fail (look 2: 11 / 10 / 5).

---

## 4. Per-zone framing verdicts

| Zone | Verdict | What is wrong | Concrete reframe |
|---|---|---|---|
| Workshop (`zone_workshop.png`) | good, needs trims | The bench fills the frame, with the pool anchoring the left and the Lego the right; this works. But the lamp shade, the brightest object, is cut by the top-left corner (0-280, 140-410), and a wall-screen sliver is cut at top-left (0-130, 0-95). Shelf brackets dangle from the top edge, and the bottom 20% is the black under-desk void with the white cable. | Pan right about 4 degrees so the shade leaves cleanly or sits whole, and tilt down 3 degrees so the frame ends just below the desk apron. |
| Library (`zone_library.png`) | good framing, weak content | The shelf runs straight on at about 70% of the width with every book whole; that is right. But the spines are blank, and the bottom 15% catches cut tops of desk items (lamp shade at 0-70, 840-1000; meter; laptop; Lego). The lower 40% is mostly empty blue wall. | Tighten about 12% and raise the frame, so the bottom edge sits just under the certificate and no desk item is cut. Then fix the spines (defect 4). |
| About (`zone_about.png`) | weak | The subject triangle (board, lead, bed) is good and sits in the left 45%, but the left 13% is black side wall and the TV is the centre of the frame. The chair is a cut dark occluder over the right 25%. The window, monitor, wall screen and CLASSIFIED drawer compete on the right. | Push to about 45 mm and aim at the corkboard-to-bed axis (frame centre near x 650, y 600 of the current shot). The right edge then lands on the TV cabinet's left door, and the chair, desk and window leave. |
| Contact (`zone_contact.png`) | good, content defect | The envelope sits lower-middle at about 38% of the width, with the clipboard upper-left and the phone upper-right; a clear hierarchy. But the CV glitches (smear, black blocks) are in plain view, the envelope is a zero-thickness card, and the bottom 20% is empty desk. | Drop the camera 5 cm and tilt down 3 degrees so the desk edge is just out of frame. Fix the CV texture (defect 4) and give the envelope 1-2 mm thickness and a contact shadow. |

---

## 5. Verdict

**Yes, as a stills-only first look:** the lamp-on home at 2000x1125 and 1440, plus the Workshop, Library and Contact zones, once the wordmark renders in Playfair. **No, as a live build:** his first clicks would hit the black lamp-off state, the soft post-toggle render, the pipe-bomb rehab controller, the floating bricks and the glitched CV.

---

## Do not change: these now work

- **Lamp-on value hierarchy:** pool first, clouds second, paper third. Keep the exposure and the pool's shape.
- **The window plate:** peach clouds in the lower panes, navy above, moon upper right. It finally says dusk.
- **Wall chroma in the lit half:** slate walls with warm bounce in the corner. Do not push blue back in.
- **Real photographs on Luca's board and in the frame.** Keep them and push resolution, not stylisation.
- **TV liminal corridor** at its current intensity.
- **Screens:** monitor traces, ZeroRisk phone, Operations dashboard, dark TeerBench. Typographic, calm and on-palette.
- **Reaction timer, TEER cluster, drawer plate, hydro rig, drone, mug, speaker.**
- **Lamp silhouette from home:** both arms in profile, separated from the speaker.
