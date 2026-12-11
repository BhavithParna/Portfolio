# About section redesign: "Doesn't sit still"

Date: 2026-12-10. Status: waiting for the owner's approval. Scope: the About section of `/home` only.

## Why

The owner finds the current About flat and AI-looking: a 350-word article with photo plates that fade up. He wants it grand, dynamic and clearly directed by a person. He also said what it is for: it is about him, not his builds. Every project and hobby already lives as a book in the Library, so the About must not repeat them.

## Goals

- A visitor meets the person first: his portrait, and a few short lines.
- One governing idea drives every motion: he doesn't sit still. His own portrait is motion-blurred, and the hero name already has the echo trail, so blur and echo are the motif.
- It feels continuous with the hero's night sky and hands off to the Library.

## Not in scope

- Hero, Contact, Library, Builds, masthead, the room. Do not change them.
- The Library's "too many books" problem. That is the next job, with its own design.

## What would make it a failure

- Listing builds, project photos, awards, the college, the city, or the hobbies.
- Anything from the owner's no-list: scroll or tick rails, meta tags, mono all-caps labels, numbered notes or lists, full-bleed photos, small text, sub-lines under headings, huge text that clips, panels or cards, faint links.
- Storytelling copy: origin stories, mottos, pull-quotes, cute asides.
- A sampler of unrelated effects. Every motion must be the blur/echo idea.

## Approaches considered

1. **Afterimage on one fixed stage (chosen).** The portrait and the lines arrive smeared and settle sharp. The owner said yes to this on 2026-12-10 and asked for more content and a grander staging.
2. **Power On.** Build photos light up one by one. Dropped: it is about the builds.
3. **One Table.** Build photos rearranged on a tabletop. Dropped for the same reason.

## Copy (draft by Claude, owner edits)

1. `Bhavith.` (the heading, Playfair with the echo)
2. `Biomedical engineer.`
3. `I don't stay in one field.`
4. `I work on` + one rolling word: `devices` / `wearables` / `drones` / `software` / `research` / `dashboards`
5. `Usually more than one thing at once.`
6. `Graduating in 2027.` (Claude's addition; owner may cut)
7. `The work is in the Library.` ("the Library" is a clear link to `/library`)

## The scene

One tall section (about 500vh on desktop) holding one stage that stays fixed on screen (`position: sticky`, 100svh). Scroll is the clock; the stage moves through six phases. Text is set by time when its phase starts (it is never scrubbed word by word), so it always finishes cleanly.

Layout on desktop: portrait in a contained square frame, right of centre, about min(40vw, 68vh). Lines sit to its left in large Playfair (roughly 2.4rem to 4.5rem, never wider than their column, wrapping instead of clipping). On a phone: portrait on top at about 62vw, lines under it, same phases.

Portrait source: `site/public/images/about-photo.jpg` (the colour night shot, 1512px square). It is drawn on a WebGL plane inside the frame (`ogl` is already installed) with a shader that smears the image along one direction with several taps and a slight colour split. Smear strength follows scroll speed (`components/edition/velocity.ts`) plus phase "kicks".

Pointer lens (added 2026-12-10, after the owner asked to draw on the siteinone.app prompt library; its "Liminal" prompt has a portrait that reacts under the pointer): moving the pointer over the portrait drags a local smear through it in the direction of travel, which settles when the pointer stops.

Phases:

1. **Arrival.** The hero's clouds give way to plain night. The frame opens from a thin vertical slit to the full square while the photo inside settles from a slight zoom. The portrait is heavily smeared and pulls sharp as the frame finishes opening. `Bhavith.` fans out its echo.
2. **Who.** `Biomedical engineer.` rises line by line from a mask (SplitText lines). The portrait holds still and sharp. Moving the pointer tilts the frame a few degrees and shifts the photo inside it, for depth.
3. **Range.** `I don't stay in one field.` sets. Then `I work on ___`: the last word rolls like a slot as you scroll, one field per step. Each change kicks a short smear through the portrait, so the photo flinches with every word.
4. **At once.** `Usually more than one thing at once.` The portrait splits into three offset exposures of him across the frame, drifts, and collapses back into one. This is the big moment.
5. **Fact.** `Graduating in 2027.` Quiet beat, everything still.
6. **Hand-off.** The frame shrinks and drifts aside; `The work is in the Library.` takes the centre, large, with the link underlined by a line that draws in. The stage releases into Contact.

While scrolling fast at any point the portrait smears again and the echo on the heading trails; when the scroll stops, both settle. That is the whole idea, used everywhere.

## Reference moves this borrows

- One fixed stage with named scroll phases: Codrops Sticky Grid Scroll (March 2026).
- Person first, about 60 words: Artem Shcherban (Awwwards site of the day, April 2026), aengel.io.
- One short line per beat while the subject changes state: joseph-san.com.
- Masked line reveals: Joffrey Spitzer.
- Scroll-speed image distortion in WebGL: the Aristide Benoist / Robin Noguier school noted in `plan/reviews/redesign-research.md`.
- CSS sticky instead of ScrollTrigger pin on phones: San Rita.

Full notes: `plan/reviews/about-references.md`. That research could read pages but not watch them move, so treat it as direction, and judge the build by looking at it.

## Constraints

- Files: rewrite `site/components/sections/About.tsx` and `about.css`; new helpers go under `site/components/sections/` or `site/components/edition/`. Reuse `Echo`, `Reveal`, `velocity.ts`, Lenis and GSAP (ScrollTrigger, SplitText are in the installed `gsap`). No new dependencies.
- `site/AGENTS.md`: this Next.js version differs from older ones; read the guide in `node_modules/next/dist/docs/` before writing code.
- Fonts through the existing CSS variables: Playfair for display, Newsreader for reading, Geist for UI.
- The echo is used once in this section (the heading). The old pull-quote echo goes.
- Removed from the section: the old copy, the title "A bench in Hyderabad", the drop cap, the three build plates and their leader-line labels, the pull-quote. The image files stay; other pages use them.
- Reduced motion: no fixed stage and no shader. A sharp still portrait, every line visible, and the rolling word shown as one plain sentence naming the fields.
- No WebGL: fall back to a plain image; the rest still works.
- Phone: works at 390px wide; the shader may use fewer taps.
- The WebGL canvas sleeps when the section is off screen.

## Left to the builder

Exact durations and eases, the shader's maths, section height per phase, where the pointer tilt is disabled (touch), and how the hero-to-About cloud transition is tuned without touching `Hero.tsx`.

## How it gets checked

- `npm run typecheck`, `npm run lint` and `npm run build` in `site/` pass.
- Screenshots at 1440x900 and 390x844 at each of the six phases, plus reduced motion, reviewed by the overseer (not only by the building agent).
- No console errors; hero, Contact and Library unchanged.

## Revision 2 (2026-12-10, after the owner saw the first build on localhost)

The owner rejected the portrait-only stage: "why is it literally just a picture of me that moves around... it needs to be grand". He asked for 3D models of the six fields (devices, wearables, drones, software, research, dashboards) "falling into place or raining or something cool". This revision overrides the sections above wherever they disagree.

What changes:
- The centrepiece is now six 3D objects, taken from the owner's own room model (`public/room/gl/room.glb`), so they are the same objects a visitor sees in the room: devices = `reaction_timer`, wearables = `helmet`, drones = `drone`, software = `laptop`, research = `teer_device`, dashboards = `monitor`. They are extracted into one small file for the About (`site/public/models/about/objects.glb`); `room.glb` itself is not changed.
- They are drawn on a transparent WebGL layer that covers the whole stage, behind the text.
- The portrait stays only as the opening (arrival and "Biomedical engineer."), then gives the stage to the objects. (Claude's call; the owner may drop the portrait entirely.)

Choreography by phase:
1. Arrival and Who: as before, with the portrait and the first two lines.
2. Range, "I don't stay in one field.": the portrait frame shrinks away and all six objects rain down through the stage from above, tumbling, at different depths and speeds, and fall out of the bottom.
3. Range, "I work on ___": for each word its object drops in from above and lands in the open space beside the text, large, settling with a small overshoot and then turning slowly; when the word changes, that object falls away below as the next drops in.
4. At once: all six drop in together and settle into one floating cluster, each turning at its own rate. This is the big moment.
5. Fact: the cluster holds almost still.
6. Hand-off: the objects fall away below as "The work is in the Library." arrives.

Throughout: scroll speed adds tumble to the objects (the "doesn't sit still" idea), and on a fine pointer the group leans a few degrees toward the pointer. Falls are played on time with a gravity feel when a phase or word changes, but what is on screen is a pure function of phase and step, so a jump or reload lands on the right state. Lighting suits the night: a warm key, a cool rim, the navy showing through.

Fallbacks: reduced motion or no WebGL shows one still picture of the settled cluster (rendered from the same scene and saved as an image) in the stacked layout. The 3D layer does not render while the section is off screen. Target: the objects file under about 2 MB.

## Revision 3 (2026-12-11, owner)

- The drone is removed. The BCI headset model (`eeg_headset` in `room.glb`) takes its place, and the rolling word "drones" becomes "BCIs" (the word is Claude's call; the owner asked only for the model swap).
- The line "Graduating in 2027." is removed. During the fact phase the cluster holds with "Usually more than one thing at once." still on screen.
