# About section: references and direction concepts

Date: 2026-12-10. Research only; no product code was changed.

## 0. Limits of this research (read first)

My web tools return page text as markdown. They cannot run a site's JavaScript or watch a scroll. So for most sites below I could not observe the motion myself. Each row says where its facts come from:

- **Article** = the Codrops or Awwwards write-up states it.
- **Inferred** = I am guessing from markup or labels. Treat it as a hint.
- **Not seen** = the source says nothing about the About part.

Most Codrops case studies talk about the home page, loaders and WebGL, and say little about the About part. That is why several rows are thin. The two rows with solid, specific mechanics (Sticky Grid Scroll and Never Ending Story) are tutorials with code, so they are the most reliable. Before building, someone should scroll 4 to 5 of these live (see section 3).

Not loadable or useless: cydstumpel.nl (403), henryheffernan.com (returned only a title), brunosimon.com (the domain now shows a hosting registrar page), akshatdesign.com (the Awwwards link is a Projects page, not an About), gsap.com/showcase (names only, no descriptions). I found no Awwwards or FWA entry for a hardware maker who stages photos of physical builds in the About part. The nearest was a Hack Club student site built as a notebook with grid paper and hand-drawn margin notes, which is not award-level.

## 1. References

| # | URL | What happens in the About / story part | Source | Idea worth borrowing |
|---|---|---|---|---|
| 1 | https://tympanus.net/Tutorials/StickyGridScroll/ (Codrops, March 2026) | One block 425vh tall; its inner wrapper is `position: sticky; top: 0`, so a single stage holds still. Text sits centred over a 3-column, 12-image grid. One scrubbed timeline runs in phases: 0-45% grid reveal (outer columns fall in from above, middle column rises from below, 0.06s stagger), 45-90% grid zooms to 2.05x while the side columns push out +-40%, 90-95% text and button fade in, then the scene settles. The title fades in once, on time, not scrubbed. | Article (with code) | Treat scroll as a clock. Build one pinned stage with named phases, so the section reads as states of one scene and not as separate effects. |
| 2 | https://tympanus.net/Tutorials/InfiniteScrollParallax/ (Codrops, May 2026) | Each panel is 100svh with `overflow: clip`. The picture inside moves `yPercent -50 to 50` with `ease: none`, scrubbed, so it slides against the panel. Lenis drives ScrollTrigger from the GSAP ticker. Snap (mandatory, 0.9s, quartic out) rests on each panel. Text overlays are not shown. iOS Safari fix: fixed-height wrapper, `scrollerProxy`, `pinType: transform`. | Article (with code) | A photo inside a clipped window that drifts against its frame gives depth without full-bleed. The iOS notes are useful because our About must work on a phone. |
| 3 | https://sanrita.ca | Scrolling moves a camera over a 3D map. The story text is a few short paragraphs plus one founder quote; visuals carry the page. The team tried a ScrollTrigger sticky setup, found it buggy on mobile, and replaced it with a fixed visual layer behind the page plus an empty "hole" in normal flow whose height sets the scroll length. | Article | On phones, prefer CSS `position: sticky` or a fixed layer over ScrollTrigger `pin`. Keep text short and let the visual do the work. |
| 4 | https://artemshcherban.com/ (Awwwards SOTD, April 2026) | About opens with a video that plays as you scroll; he fades out of frame as the story of who he is begins. Later a shape expands on scroll to reveal a full-height image, then the page flips to black. The live page text is two short paragraphs (about 60 words) plus six links. Filenames suggest DrawSVG and clip-path. | Article; word count from the live page; draw/clip is inferred | The person is shown first and the words come second. A single colour flip marks the change of subject. |
| 5 | https://joseph-san.com (Codrops, April 2026) | A scroll-driven 3D world. The personal story switches to snap-block mode: four moments lock in one at a time, each with one short line. A small astronaut character changes pose (falling, walking, idle) on each snap, crossfading. Text is sparse by design. | Article | Give each beat a single short line and let the object change state on the same snap, so the bio reads as moments. |
| 6 | https://www.theycallmegiulio.com/ (Codrops, April 2026) | The About scene is the first scene. Hovering About makes the android lift his head; clicking glides the camera in, dissolves the world and leaves him alone under a spotlight. Rain, traffic and idle animation run on the render loop, not on scroll. Text is drawn inside the 3D scene and distorted by a low-res mouse history. | Article | Isolate the subject: everything else dims and one thing is lit. (Used in concept C.) |
| 7 | https://joffreyspitzer.com/ (Codrops, February 2026) | The About link in the menu becomes the page title through a GSAP Flip (`Flip.fit`, 0.9s, `expo.inOut`) and reverses on leave. Titles split to words and characters; paragraphs split to masked lines (yPercent 105, 0.04 stagger, 0.9s). Gallery images rise from yPercent 100 with 0.1 stagger. Lenis site-wide. Timing of these reveals is inferred to be time-based, not scrubbed. | Article; time-based is inferred | One element physically becomes the next heading, so the move between pages feels authored. |
| 8 | https://aengel.io/about (Awwwards Honorable Mention, October 2026) | Awwwards lists an "About Scene" as a video "from Scroll". The page is one headline ("I render the unseen"), one paragraph of about four sentences (about 100 words), then four short process lines that appear one after another. A lite version for mobile exists. | Live text; line-by-line reveal and scramble are inferred | The whole About is about 100 words. Brevity plus one strong scene reads as confident. A separate lite mobile path is acceptable at this level. |
| 9 | https://stefanvitasovic.dev (Codrops, March 2025) | The About is "an editorial bit" inside an infinite scroll loop. The loop measures each section's height and offset once and transforms only the section currently in view, inside the frame loop. The mobile version drops WebGL for native video. | Article; photo and text entrances not described | Measure once, move only what is visible: a cheap way to do heavy scroll scenes on a phone. |
| 10 | https://pellmell.fr/ (Codrops, March 2026) | Blocks start at opacity 0 and 40px down; an IntersectionObserver adds a class and they rise over 0.8s. No pinning and no scroll-linked scale. Only card hover scales (1.03, 0.5s). | Article | Evidence that the "restraint" end of the range exists: type and spacing carry the page, motion is one plain rise. Useful as the floor, not the goal. |
| 11 | https://jonasreymondin.com (Codrops, March 2026) | About covers background, approach, services and contact with one touch of orange. Text effects: a terminal reveal (typed with a blinking block cursor that vanishes) and a glitch scramble that resolves to the real text. Image entrance on About not described. | Article | Caution: both text effects are the tropes this owner dislikes. Noted so we do not drift into them. |
| 12 | https://corentinbernadou.com/ (Codrops, March 2026) | Bio is one line ("Freelance Developer. Obsessed with motion, editorial design, and typefaces."). Clicking a central cross measures a title's bounding box with `getBoundingClientRect()` and fades four 1px guide lines to its edges. | Article | One short bio line with one hand-placed gesture around the heading. |
| 13 | https://www.thibaultguignand.com/ (Codrops, May 2026) | Short bio block ("My name is Thibault Guignand..."). A shared text utility pairs a character scramble with a left-to-right clip-path wipe so only the resolved part is visible. About scroll behaviour not described. | Article; About motion not seen | Clip-path wipe plus a resolving effect on one line. (We would use the wipe only, no scramble.) |
| 14 | https://jackiezhang.co.za (Codrops, March 2026) | Scroll, not click, flips each card; the card passes edge-on through delayed in-between states before showing its other face. About content not described. | Article | A scrubbed card flip that feels like turning a physical thing. Needs care: "cards" are on the owner's no list, so only the edge-on idea transfers. |
| 15 | https://robin-noguier.com/about | Fetched as text only. Structure: intro and bio, "At work", "In life" (a keyword list repeated three times, suggesting a marquee), clients, experience timeline, press, awards, contact. Mostly one or two lines per section. Motion not observable. | Live text; marquee inferred | Personal facts get their own plain heading ("In life") and are short. |
| 16 | https://darkroom.engineering/about | Two short paragraphs (80-90 words) and three links. No photos, no animation hooks in the markup. | Live text | A reminder that top studios keep About copy to under 100 words. Ours is about 350. |
| 17 | https://daveholloway.uk (Awwwards Honorable Mention) | Awwwards lists "About Section with Pure CSS 3D stadium and interactive football mini-game". Mechanics not described. | Listing only | The About is a small playable object tied to the person's real interest, not a layout. |
| 18 | https://www.raviklaassens.com/ (Codrops, April 2026) | Time-driven clip-path intro: a small centred opening in a full layer expands in stages (0.3s, 1.1s, 0.8s on a shared ease), with the WebGL background triggered mid-reveal. A distorted portrait in the hero. No About description. | Article | An opening that expands from a small window, staged in three timed steps. |
| 19 | https://arnaudrocca.fr/ (Codrops, March 2026) | Reusable GSAP motion system. Reduced motion swaps heavy effects for a simple cross-fade. About not described. | Article | A clean reduced-motion rule: same layout, cross-fade instead of travel. |
| 20 | https://tympanus.net/Tutorials/SVGMaskScrollTransition/ (Codrops, March 2026) | Four scrubbed full-screen mask transitions (30 horizontal slits, random grid, 12 vertical blinds, column-wave grid), scrub 2.0-2.5, Lenis. Images are full-screen, which we cannot use. | Article (with code) | Masks can be reused at contained size: a portrait that opens in columns left to right. Only the mechanism transfers. |

### What the references show, in plain terms

1. The strongest About parts are short. Where I could read the copy, it is 60 to 100 words (Artem Shcherban, aengel.io, Darkroom). Our 350 words is the outlier.
2. Where motion is described in detail, it is one stage doing several things in order (Sticky Grid Scroll), or one subject isolated and lit (Giulio), or one object changing state per beat (Santamaria). It is not a fade-up on every paragraph.
3. Mobile reliability comes from fixed or sticky layers and measured transforms, not from heavy pinning (San Rita, Never Ending Story, Vitasović).
4. The text effects that are everywhere (typed, scrambled, split-lines) are the ones to avoid.
5. Nobody I could verify staged physical-build photos well. That is open ground for this site.

## 2. Existing assets and facts

Photos in `site/public/images/about/`, which I looked at:

- `portrait-cut.webp`: black and white, motion-blurred, smiling, round sunglasses, cut out on pure white. The blur is already an afterimage.
- `smart-helmet.webp` (1200x900): red helmet in profile with perfboard, NodeMCU-style board and sensor modules screwed on; a lit lab bench behind.
- `sensor-breadboard.webp` (1200x900): breadboard on a dark leather desk with a glowing red LED, orange gas sensor, many jumper wires.
- `breadboard-lcd.webp` (675x1200): Arduino, big breadboard, tangled coloured wires, a green-lit 16x2 LCD, button.
- `reaction-timer.webp` (675x1200): hands holding a clear case with a lit green LCD reading Trial 2 of 10, Wait.
- `bci-headset.webp` (675x1200): blue 3D-printed headset frame with an OpenBCI board.
- `dog-headphones.webp` (560x1200): Luca, a copper-coloured poodle, wearing black headphones.

Facts from the current copy: started with Lego; fourth-year B.Tech biomedical, B.V. Raju Institute of Technology, Hyderabad, finishing 2027; 2023 Smart India Hackathon finalist (Raspberry Pi and camera tracking plant growth by colour); 2025 helmet that detects a crash (accelerometer, GPS, alcohol sensor, live web dashboard); IIT Hyderabad internship building a TEER benchtop instrument and now TeerBench, a desktop app that plots live; January 2026 Anveshana, led a team of four on a wearable that turns physiotherapy for children with cerebral palsy into a game, Appreciation Award; reaction timer in a clear case with ten trials, LCD and web dashboard (January to March 2026); drone-by-EEG internship since February; Next.js and TypeScript; cooks, pick-up basketball, playlists, horror films, dog Luca. Pull-quote: "I build the thing, then find out where it breaks."

## 3. Direction concepts

Every concept below follows the owner's rules: no rails, ticks or progress marks; no meta tags, mono caps, numbered notes or lists; no full-bleed photos; no text under about 18px; no subtext lines under headings; no side panels or cards; Playfair with echo for headings, Newsreader for reading, Geist for UI. EEG appears once, as one item among many. Photo labels are dropped. Each concept stays within the installed stack (GSAP, ScrollTrigger, DrawSVG, Flip if registered, Lenis, framer-motion). I did not check that the Flip plugin is registered in this repo; the earlier research assumes it is.

Common phone rule for all of them: use CSS `position: sticky` and `matchMedia`, not ScrollTrigger `pin` (San Rita and Never Ending Story both hit iOS problems). Common reduced-motion rule: the final, fully lit or fully placed state is the static layout, and the Lenis scroll is not initialised.

### A. "One Table": one pinned surface where the photos live

**Idea:** the build photos never leave. They sit on one dark tabletop, and the story is the table being rearranged as you read. Scroll is the clock (Sticky Grid Scroll, row 1).

**Storyboard**

1. The headline sets in with its echo and the first paragraph (Lego, the degree) comes up in Newsreader, about 70 words. The tabletop is empty navy, continuing straight from the hero's night.
2. The stage becomes sticky. The helmet photo slides in from below to the table's middle, lands with a 2 degree tilt and a soft shadow. Paragraph two (Hackathon, helmet) shows beside it.
3. Scroll continues. The helmet shrinks and drifts to the table's upper left while the breadboard (sensor) and the LCD breadboard drop in around it, each at its own tilt. Scrubbed, with a different stagger per photo.
4. Paragraph three (TEER, TeerBench, Anveshana): the tabletop dims except for the reaction timer, which is lifted forward (scale 1.12, tilt 0, shadow deeper). The others lose brightness to 55%.
5. The pull-quote line appears once, in Playfair with echo, over the dimmed table. The other lines keep their place.
6. The headset and Luca arrive last. Luca's photo lands closest to the viewer, tilt 0. The final paragraph (cook, basketball, playlists, horror, Luca) sets under it.
7. The stage unsticks and the table scrolls away as a whole.

**Why it is not template:** one object (the table) is the governing idea and everything follows from it. **Risk:** tilted photos can read as "polaroids on a wall"; keep tilt small and the surface dark and plain.
**Phone:** the table becomes a narrower sticky stage (about 60svh) with the text under it, one photo lifted per paragraph.
**Cost:** medium; two photo sizes and a Flip or transform timeline.

### B. "One Sentence": a single sentence that grows, with photos as its words

**Idea:** the whole story is one long Playfair sentence set in the reading column. At the end of each clause a photo sits inline at word height. As you scroll it swells to a contained plate and the Newsreader paragraph for that clause appears under it; then it shrinks back inline and the sentence continues.

**Storyboard**

1. "I started with Lego" sets in with the echo, in one line, never clipped (use `clamp()`, test at 320px).
2. The first inline photo (portrait-cut, on a white plate) swells in the line, then opens to a contained plate about 520px wide with the degree paragraph below.
3. The plate shrinks back inline; the sentence continues "and I still learn by building" and the helmet photo takes the inline slot, swells, shows the Hackathon and helmet paragraph.
4. The sentence continues through the IIT internship (no photo, just the line) and Anveshana (no photo), so not every clause has an image. This keeps the rhythm uneven.
5. "then I find out where it breaks" closes with the pull-quote's echo layers fanning out and settling.
6. Inline slots for the reaction timer and the headset swell one after the other; EEG gets one short clause among the others.
7. The sentence ends on Luca's photo at inline size and the last paragraph; Luca stays inline and does not swell.

**Why it is not template:** the sentence is the layout. **Risk:** inline-image headlines are common now; the difference is that this one is scroll-grown and carries the whole bio. Playfair at display sizes could wrap awkwardly on a phone, so each clause needs a manual line-break plan.
**Phone:** the same, with plates at full column width.
**Cost:** medium; layout-heavy rather than animation-heavy.

### C. "Power On": the section is dark and the real LEDs in the photos light up

**Idea:** his photos already contain light sources: the red LED on the sensor board, the green LCD on the timer and the breadboard. The section starts dim, and as each photo reaches the middle of the screen its own lights come on. The story is the lab being powered up, which is also continuous with the hero's night.

**Storyboard**

1. The headline and first paragraph (Lego, degree) set in over plain navy. The portrait plate sits beside the text, unlit (brightness 40%, contrast down).
2. The portrait "wakes": brightness scrubs up to 100% over about 40vh and the sunglasses glint is the highlight. One move, nothing else.
3. The helmet photo comes into the column dimmed. As it centres, a small glow (a radial gradient with `mix-blend-mode: screen` positioned at pixel coordinates of the board and sensor, as About.tsx already does for leader lines) fades in on the boards; the photo's brightness rises. Hackathon and helmet paragraph.
4. The sensor breadboard follows; the red LED glow pulses once (opacity 0 to 1, a short ease, then holds). A scrubbed pulse, no loop.
5. Paragraphs on TEER and Anveshana use no photo. The column is empty navy for about one screen. This silence is deliberate.
6. The reaction timer plate lights its LCD green; the wait-then-go text on the LCD can switch from "Wait" to "Go" as the scrub passes 50%. Pull-quote with echo sits here.
7. The headset plate powers up. EEG is one of five lit objects, not the centre.
8. Luca's photo is the last one; the headphones get a faint warm glow, and the section ends fully lit.

**Why it is not template:** the governing idea comes from his own photos, and nothing is labelled. **Risk:** the glow positions must be authored per photo (about 10 coordinates) and re-checked at each crop; the current code already has a method for that. Brightness changes on a phone-camera JPEG can look flat if too strong; keep it to 40% to 100%.
**Reduced motion:** all photos at full brightness with LEDs on.
**Phone:** the same logic with a normal column; triggers use `top 60%`.
**Cost:** medium; mostly authoring.

### D. "Afterimage": the hero's echo becomes the portrait's smear and then the other photos'

**Idea:** the hero name has outline echo layers; his portrait is literally a smear. Make that the motif: a photo enters as four offset copies, like the echo, and snaps to one sharp copy when you stop scrolling.

**Storyboard**

1. The hero name's echo layers lag with scroll velocity (as research #1 proposes); the portrait plate sits under the heading with its own four layers.
2. As you scroll, the portrait's layers trail by velocity (via `quickTo`); at rest they settle into one. The portrait reads as his motion captured.
3. Paragraph one (Lego, degree) sets in without animation. The reading text is never echoed.
4. Each build photo enters with the same behaviour: layers fan 24px apart while it travels into place, then collapse in 0.8s `power4.out`. Helmet, sensor board, LCD board.
5. The pull-quote is the one place the echo is set large, and it trails on scroll.
6. Reaction timer, headset and Luca follow with the same behaviour at smaller offsets, so the effect fades out by the end; Luca arrives with no echo at all, as if he is the only still thing.
7. The last paragraph is plain.

**Why it is not template:** it is one motion applied to one motif. **Risk:** it overlaps the hero and the research's rule that the echo should appear in at most three places; applying it to photos stretches that rule, so it needs the owner's okay. A blurred ghost layer can look like a rendering bug on a slow phone.
**Phone:** two layers instead of four.
**Cost:** low to medium.

### E. "Snap Together": things click into place, the way Lego does

**Idea:** he says he started with Lego and learns by building. The story is assembled in front of you: each photo and paragraph drops in and clicks into a shared grid with a small settle.

**Storyboard**

1. A flat grid of faint dots (a stud grid) sits behind the headline. The dots are visible only through the gaps between pieces.
2. The portrait plate drops in from 60px above with an overshoot of 4px and a settle (`back.out(1.7)`, 0.5s), the grid dots dimming where it lands.
3. Paragraph one sets in as a block that slides in from the side and clicks.
4. The helmet plate drops in; its edge lines up exactly with the paragraph block. Same for the sensor board, which locks to the LCD board.
5. TEER and Anveshana paragraphs fill the gaps between photos as blocks, so the section reads as a wall.
6. The pull-quote block is the one piece that is larger and set in Playfair with echo.
7. Reaction timer, headset and Luca fill the final row; the wall is complete and holds still.

**Why it is not template:** the metaphor is personal. **Risk:** highest of the five. It can read as childish, as a card grid, or as the side-panel look the owner dislikes if blocks look like cards. Plates must be photos with no frame or chrome, and blocks must be plain type on the page, not boxes.
**Phone:** blocks stack in one column, with the same drop and settle.
**Cost:** medium.

## 4. Which I would pick

**C, "Power On".** It is the only concept whose idea comes from his own photos, so no other portfolio can have it. It needs no labels, no extra copy and no new motifs, and it carries on from the hero's night. It also has a natural reduced-motion state (everything lit) and a natural pause (the quiet screen at beat 5), which the previous research said the page lacks.

Combine C with the "less copy" finding: cut the copy to roughly 150 words and let the photos carry the rest, as Artem Shcherban and aengel.io do. Use A's single sticky stage as the layout only if the staging in C feels too scattered once built. Keep B as a spare idea for a different section.

Before building, someone should scroll the live versions of rows 1, 2, 4, 8 and 17 to check how they actually feel, since this research could not watch them.
