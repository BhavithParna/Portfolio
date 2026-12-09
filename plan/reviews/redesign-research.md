# /home redesign research: motion, type, art direction

Date: 2026-12-09. Research only; no code was changed.
Screenshots are in `.work/shots/r3/research/`: `<site>-0.png` is the first view, and `-1` to `-5` follow wheel-scroll steps of 840px each. Our own pages are the `ours-*` files.

Sites captured (27): lusion, igloo, activetheory, bruno, robin (Noguier), dennis (Snellenberg), darkroom (ex-Studio Freight), aristide (Benoist), cyd (Stumpel), rauno, paco, emil, henry (Heffernan), olivier (Larose), jordan (Gilroy), ciechanowski, worrydream (Bret Victor), maggie (Appleton), pudding, obys, cuberto, basement, kinfolk, apartamento, unseen, amanda (Ghassaei), neuralink, plus the Codrops OnScrollTypography demo. locomotive.ca returned a Cloudflare challenge page, so there is nothing to see in it.

What I fingerprinted on each site (JS libraries, canvases, fonts, count of prefers-reduced-motion rules):
- **Lenis smooth scroll:** darkroom, cyd, olivier, jordan, cuberto, kinfolk.
- **GSAP + ScrollTrigger:** dennis, jordan, cuberto.
- **Full-screen WebGL:** lusion, igloo, activetheory, bruno, robin, aristide, henry, obys, basement, unseen.
- **Reduced-motion rules, with counts:**
  - Substantial: Cyd Stumpel 63, Kinfolk 29, darkroom 8, Maggie Appleton 8.
  - None: every WebGL showpiece (Lusion, Igloo, Active Theory, Bruno, Robin, Aristide, Henry, Obys, Dennis, Jordan) has 0 rules.
- **Loading gates:**
  - Lusion shows a "091" loader.
  - Bruno shows a loader.
  - Henry and Unseen show a "click start / Enter" gate.
  - Bruno ships 960 KB of JS; Basement ships 2.5 MB.

---

## 1. What's wrong with ours, and why it reads as "AI / vibe-coded"

I read Hero, About, Library and Contact (TSX and CSS), app/home/page.tsx, DockNav, globals.css and fonts.ts, and captured every scene (`ours-*`). The craft in the code is high: there are matchMedia branches, reduced-motion paths and sleeping canvases. The problem is not execution. It is that there is **no governing idea**, so the page reads as a sampler of well-known Awwwards moves, each built competently and none related to the others. That "every trick once, none of them meaning anything" quality is exactly what people recognise as generated.

Concretely:

1. **It's a tab app, not a page.**
   - `/home` swaps four "scenes" through `AnimatePresence` with an identical 0.45s opacity + 0.985 scale fade (page.tsx `sceneFade`), driven by a top nav bar.
   - Every move between sections is therefore the most generic transition in the React ecosystem, and there is no continuity: no shared element, nothing that carries from Hero into About.
   - Each scene also scrolls inside a nested `overflow:auto` `.scene` box. That rules out Lenis or any document-level smooth scroll, so scrubbed ScrollTriggers step with the raw wheel.

2. **The hero, our best asset, is inert.**
   - The photo is static and the name fades up once (`hero-enter 0.9s ease-out`).
   - The Playfair echo is a fixed offset, effectively a styled text-shadow. It never moves, never reacts to scroll, and never leaves.
   - There is nothing to scroll on the hero at all.

3. **Four sections, four art directions:**
   - About opens on a cream paper poster with a grey condensed-sans "BHAVITH" ghost and a halftone portrait, then flips to navy.
   - Library is a photoreal wood bookcase in a framed box.
   - Contact is a skeuomorphic air-mail envelope on the right of a two-column layout.
   - Each reads like a separate prompt ("make About feel like a poster", "make Contact a letter").

4. **A trope checklist, stacked.** Every item below is a recognisable 2022–2025 portfolio move, and seen all together they read as generated:
   - **Half-tone dot portrait that scatters.**
   - **Scroll-linked word-opacity paragraph**: the single most copied scroll effect (Codrops, Framer templates).
   - **Pinned horizontal photo reel with velocity skew.**
   - **ASCII-character portrait that "decodes".** This is a second portrait gimmick on the same page as the halftone.
   - **Dictionary gag "Bhavith (noun) …".** darkroom.engineering opens with exactly "[DARKROOM], NOUN 1. … 2. …" (`darkroom-0.png`).
   - **Giant list rows with a cursor-following image**: the Dennis Snellenberg / Olivier Larose index pattern.
   - **Six hobby rows that each enter with a different gimmick** (bounce, flicker, equaliser, drive, jitter, simmer). That is novelty per item, not a system.
   - **Radial ember glow rising behind the footer links.**
   - **Live local clock ("14:24 LOCAL · PROBABLY AWAKE")**: Jordan Gilroy, Dennis and half of Godly have this.
   - **"COPIED" rubber stamp on email copy.**
   - **Corner "+" crosshair marks on the nav.** They are lifted from Lusion (`lusion-3.png`, `lusion-0.png`) and now everywhere.
   - **Pill "Download CV ↓" button and a "Get in touch →" nav CTA.**

5. **Typography sends the strongest "AI" signal.**
   - **Geist Sans** is the Vercel/Next scaffold default and the font of every v0/AI-generated site. It sets the nav, the labels, the meta lines and the role line "Biomedical Engineer".
   - In total the page uses **five families**: Playfair, Newsreader, Geist, Geist Mono and Anton for the condensed ghost.
   - Playfair's echo is applied to every heading ("About me", "Biomedical Engineer", "The Library", "Send me a letter"). Used everywhere, the signature stops being special.

6. **The copy has the LLM register he hates.**
   - **Witty subtext under everything:** "edible. usually.", "nobody asked. everybody gets one.", "Nº 3 is a lifestyle", "this one opens.", "Browse the shelves. Every book opens a chapter.", "click to open".
   - **An uppercase eyebrow line:** "AIR MAIL · HYD → ANYWHERE".
   - **A contact blurb straight from the template:** "Open to collaborations, research, and interesting problems. If it sits at the edge of engineering and human health…"

7. **Contact is the canonical template.**
   - The left column holds an eyebrow, a two-line headline, a paragraph, label/value rows with arrows and a CV pill; the right column holds an illustrated widget.
   - The envelope is a floating card, which is exactly the "floating panel" he dislikes.

8. **The motion has no rhythm.**
   - Almost every reveal is the same `SplitText chars yPercent:120, expo.out, once:true`.
   - There are no holds, no silence and no single "big moment" per viewport. Everything arrives, and then nothing happens.
   - Nothing connects one section's motion to the next.

9. **His actual material is absent from the motion.**
   - He works with EEG, BCI, signal processing and a drone controller, yet the only trace of that is a photo reel.
   - No signal, no data and no instrument appear anywhere in the motion language. The strongest scientist and engineer portfolios (Ciechanowski, Bret Victor, Amanda Ghassaei) win precisely because the work itself is the interaction.

10. **Redundancy:** `/projects` (Workshop) duplicates the Library and adds a fifth look (Ferrofluid, cream posters). Remove it, as he wants.

**Keep:**
- the hero photo and moon;
- the Playfair name with its echo;
- the navy, cream and ember palette;
- the arrival from the room;
- the Library *idea* (projects as books);
- the build photos (they are authentic);
- the reduced-motion discipline already in the code.

---

## 2. Ranked technique catalogue (18)

Effort: S < 1 day, M 1–3 days, L > 3 days. Perf risk is for a mid-range laptop and phone.
Global easing tokens for everything below:
- `--ease-out: cubic-bezier(.16,1,.3,1)` (≈ expo.out) for reveals;
- `--ease-io: cubic-bezier(.65,0,.35,1)` for transitions and Flips;
- hover 0.35s on the same out curve.

### 1. Kinetic echo: the Playfair afterimage made scroll-aware ★ signature
- **Sources:**
  - Codrops "Typography That Leaves a Trace" / A Drift: https://tympanus.net/Demos/ADrift/ (article https://tympanus.net/codrops/?p=123703).
  - Codrops On-Scroll Text Repetition: http://tympanus.net/Development/TextRepetitionEffect/ (article https://tympanus.net/codrops/2022/04/13/on-scroll-text-repetition-animation).
- **How it works:**
  - Render the word as one filled layer plus N = 4 outline layers (`-webkit-text-stroke 1.25px`, transparent fill), absolutely stacked.
  - Layer `i` (1..4) has a rest offset of `(i·0.035em, i·0.035em)` and opacity `(1 − i/5)^1.35`. That opacity curve is the one A Drift uses.
  - **On scroll**, each layer gets its own lag. Use `gsap.quickTo(layer,'y',{duration: 0.25 + i*0.12, ease:'power3'})` fed from scroll velocity: `y = clamp(-40,40, velocity/30) * i * 0.35`.
  - The result: at rest the echoes sit at their designed offset; while scrolling they trail like a long-exposure photo; when the visitor stops they settle back one after another.
  - **Entrance:** all layers start at offset 0, hidden under the fill, then "exhale" out to rest offset over 1.6s `power4.out` with a 0.08s stagger.
  - **Variant (Playfair is variable, wght 400–900):** set the echoes at wght 400 and the fill at 800, so the afterimage reads thinner, like a decaying signal.
- **Where:** the hero name, and only one other headline (the Contact email). Remove the echo from "About me", "The Library" and "Send me a letter" so the signature means something again.
- **Effort:** S–M. **Perf:** negligible (transforms on 5 nodes).
- **Reduced motion:** static rest offset (what we have today).

### 2. One document, Lenis smooth scroll, no tab scenes
- **Sources:** darkroom.engineering (authors of Lenis), cuberto.com, kinfolk.com, olivierlarose.com, jordangilroy.com.
- **How it works:**
  - Make Hero → About → Library → Contact one continuous `<main>` and drop the nested `.scene` scroller.
  - Run `new Lenis({ lerp: 0.09, wheelMultiplier: 0.9, syncTouch: false })` and drive it from `gsap.ticker.add(t => lenis.raf(t*1000))`, with `gsap.ticker.lagSmoothing(0)` and `lenis.on('scroll', ScrollTrigger.update)`.
  - The dock becomes anchor links (`lenis.scrollTo('#about', { duration: 1.4, easing: t => 1 - Math.pow(1 - t, 4) })`).
- **Where:** global. It is the precondition for every scrub below.
- **Effort:** S–M (refactor page.tsx and DockNav).
- **Perf:** neutral.
- **A11y:**
  - Do not init Lenis under `prefers-reduced-motion: reduce`.
  - Never hijack touch scrolling.
  - Keep native focus scrolling (`anchors: true`).

### 3. Descent through the night sky (sticky parallax "camera")
- **Sources:** igloo.inc (one continuous scroll-driven camera through a single world, `igloo-0.png` / `igloo-3.png`), activetheory.net.
- **How it works:**
  - The hero photo becomes a `position: sticky` 100svh stage behind the first ~180vh of the page.
  - Split the photo into **3 layers**: sky+moon, far clouds and near clouds. Make the cut-outs as webp with alpha; one Photoshop pass, or reuse the room's cloud bake.
  - Scrub over 0 → 180vh with `scrub: 0.8`:
    - the sky goes from `scale 1.0 → 1.08, y 0 → −6%`;
    - the far clouds go from `y 0 → −35%`;
    - the near clouds go from `y 0 → −90%, scale 1 → 1.35`, so they rush past the camera;
    - a navy overlay goes `opacity 0 → 1` over the last 30%.
  - The visitor literally sinks through the clouds into About's navy, which continues the room's window flight.
- **Where:** Hero → About hand-off.
- **Effort:** M (asset prep is most of it). **Perf:** low–medium. Use 3 large layers with `will-change: transform` and cap the near clouds at 2400px.
- **Reduced motion:** layers static; overlay fades by section.

### 4. Masthead / folio chrome instead of nav and eyebrow lines
- **Sources:**
  - olivierlarose.com (`olivier-0.png`: "EDITION 026", "ST-HENRI 514" set as tiny side folios around a swash serif masthead);
  - kinfolk.com ("ISSUE 62 / THE CRAFT ISSUE");
  - jordangilroy.com (indexed `01 INFO 02 WORK` nav, `[01]` image numbers).
- **How it works:**
  - Replace the top tab bar with a running head:
    - left: `Bhavith Parna`, which the hero name Flips into (see #8);
    - right: `No. 04 · Night edition · 17.38°N 78.48°E`, set in ONE characterful mono at 11px;
    - optionally the current moon phase, computed from the date. That is personal, true and on theme, unlike a local clock.
  - Section changes swap the folio text with a 0.45s line-mask roll (old line yPercent 0 → −100, new 100 → 0).
- **Where:** global chrome.
- **Effort:** S. **Perf:** none.
- **Warning:** two corners maximum, or it turns into the subtext he hates.

### 5. Tick-ruler progress index
- **Sources:**
  - rauno.me (`rauno-0.png`, `rauno-3.png`: a row of ~16 hairline ticks top-centre, with a framed rectangle marking the current slide);
  - aristidebenoist.com (`aristide-0.png`, same device).
- **How it works:**
  - 40 ticks of 1px × 10px at 8px pitch; section starts are 18px tall.
  - A 24px outlined "window" slides along them: `x = progress * (rulerWidth − 24)` through `gsap.quickSetter`, fed by the Lenis scroll progress.
  - Clicking a tall tick scrolls to that section. Under the "lab" direction it doubles as an EEG time axis.
- **Where:** replaces the dock / tab nav, top-centre or bottom-centre.
- **Effort:** S. **Perf:** none. **A11y:** add a visually hidden `<nav>` with real links.

### 6. Shared-element Flip transitions (book spine → project page)
- **Sources:**
  - robin-noguier.com (a project plane grows into the case study);
  - Cyd Stumpel's View Transitions write-ups (cydstumpel.nl blog, `cyd-3.png`).
- **How it works:**
  - On book click, capture the spine `Flip.getState(spine)`, route to `/projects/[slug]` and Flip into the page header colour block.
  - Duration 0.9s, `ease: 'expo.inOut'`, `absolute: true`. The title text cross-scales from vertical (rotate −90°) to horizontal.
  - Alternatively use React 19 / Next 16 `<ViewTransition name={'book-'+slug}>` with `::view-transition-group(*) { animation-duration: .9s; animation-timing-function: cubic-bezier(.65,0,.35,1) }`.
- **Where:** Library → project; also Hero name → masthead logo.
- **Effort:** M. **Perf:** low.
- **Reduced motion:** 0.2s crossfade.

### 7. Slice / strip gallery: books as slices
- **Sources:** aristidebenoist.com (`aristide-0.png` → `-3.png`: ~20 narrow monochrome vertical slices that slide on scroll, with the image inside each slice parallaxing).
- **How it works:**
  - Each project is a 72–120px-wide vertical strip, which is literally a book spine, with `overflow: hidden` and its cover image inside at 3× width.
  - **On horizontal drag or vertical scroll**, the strip track moves `x` and the image inside each strip counter-moves `x × 0.3`, so each spine is a window onto its cover.
  - **On hover:** the hovered strip widens 96 → 320px (`flex-basis`, 0.6s `--ease-out`) and its neighbours compress, which reveals the cover.
  - **On click:** the widened strip goes to the Flip in #6.
- **Where:** the Library. It keeps the books metaphor without the photoreal wood box.
- **Effort:** M. **Perf:** low (DOM; animate `transform` and `clip-path` where possible; flex-basis on ≤20 items is fine).
- **Touch:** tap 1 widens, tap 2 opens.

### 8. Hero-name → running-head Flip, scrubbed
- **Sources:** olivierlarose.com masthead; the classic magazine cover-to-running-head move (also on kinfolk).
- **How it works:**
  - Over the first 0 → 60vh (`scrub: 0.6`), the giant BHAVITH/Parna scales down and travels into the masthead's left slot. Use `Flip.fit(heroName, mastheadName, { scale: true })` inside a scrubbed timeline.
  - The echo layers lag behind (#1), so the name visibly "leaves a trail" as it docks.
  - Once docked, the masthead name is the persistent logo.
- **Where:** Hero exit. This is the single "wow" moment, the one that makes the page feel authored.
- **Effort:** M. **Perf:** low.

### 9. Line-mask reveals, rationed
- **Sources:** lusion.co (`lusion-3.png`, a two-line headline revealed by line), kinfolk, dennissnellenberg.com.
- **How it works:**
  - `SplitText(el, { type:'lines', mask:'lines' })`; lines go `yPercent 105 → 0`, 1.1s `--ease-out`, stagger 0.09, trigger `top 80%`.
  - We already have this; the change is **rationing**: one reveal per viewport. Body text simply fades over 0.6s, or does not animate.
- **Where:** section openers only.
- **Effort:** S. **Perf:** none.

### 10. A signal trace as the page's spine (velocity-driven)
- **Sources:**
  - lusion.co (`lusion-3.png`: a single blue ribbon that weaves across the whole page as you scroll);
  - neuralink.com (logo trace).
- **How it works:**
  - A 1.5px ember line runs down the left gutter, as a canvas sized to the viewport and fixed in place.
  - It draws a scrolling EEG-like trace: `y(t) = Σ a_k sin(2π f_k t + φ_k)` with alpha 10Hz, beta 20Hz and noise.
  - **Amplitude follows Lenis velocity:** calm reading gives a flat, gentle alpha rhythm; a fast flick gives a beta burst. It decays with `amp += (target − amp) * 0.08` per frame.
  - **At section boundaries,** a sharp event marker (a vertical tick + label "ch2 · about") passes.
- **Where:** global in the "Lab" direction; optional in "Editorial".
- **Effort:** M. **Perf:** low (one 2D canvas, 2px wide polyline, pause when the tab is hidden).
- **Reduced motion:** a static drawn trace.

### 11. An explorable instrument (the personality piece)
- **Sources:**
  - ciechanow.ski (`ciechanowski-2.png`: every figure is a live, draggable simulation with pause control);
  - worrydream.com (Bret Victor);
  - amandaghassaei.com (`amanda-0.png`: the work is the visual).
- **How it works:** a small canvas "EEG bench" in About.
  - It shows 4 channels of synthetic EEG scrolling at 25mm/s.
  - The cursor position maps to an "attention" value, which morphs the alpha/beta ratio.
  - An **"eyes closed"** toggle triggers the Berger effect: alpha (8–12Hz) jumps ×3 on O1/O2 within 300ms. This is real physiology he can talk about in an interview.
  - A band-power bar (δ θ α β γ) updates at 10Hz.
  - Pause/play button, keyboard-operable.
- **Where:** About. It replaces the ASCII portrait and the "(noun)" definition.
- **Effort:** M–L. **Perf:** low if it only runs when in view (IntersectionObserver) and is capped at 30fps.
- This one element will do more to say "biomedical engineer with taste" than any text.

### 12. Constellation labels drawn into the sky
- **Sources:** igloo.inc (`igloo-0.png`: points joined by thin lines with numeric labels "28 / 27 / 49 / 21" overlaid on the 3D scene).
- **How it works:**
  - SVG polylines between 5–8 star points in the night sky. Each point gets a 10px mono label (a year, a project number).
  - The lines draw in with `DrawSVG 0% → 100%`, 1.2s `power2.inOut`, stagger 0.15. The dots pop in with `scale 0 → 1`, `back.out(2)`.
- **Where:**
  - Library in the "Sky" direction: each project is a constellation, and hovering lights it.
  - Or behind Contact, connecting Hyderabad to the visitor's timezone.
- **Effort:** S–M. **Perf:** none.

### 13. Annotated photographs (hand-drawn callouts)
- **Sources:**
  - the field-notebook convention, as on maggieappleton.com (`maggie-0.png`: hand illustration plus a serif);
  - Ciechanowski's labelled figures.
- **How it works:**
  - Build photos become full-bleed plates with a `Fig. 3` caption in mono.
  - When a plate reaches the centre, 1–2 SVG leader lines with a hand-drawn wobble draw out (`DrawSVG`, 0.9s) to labels such as "OpenBCI Cyton · 8 ch", "3D-printed 10–20 cap", "LCD, trial 2/10".
  - Labels type in with a 0.4s mono scramble (#17).
- **Where:** About. It replaces the horizontal reel, so each photo earns a beat instead of sliding past.
- **Effort:** S–M. **Perf:** none.

### 14. Big contact type with copy-on-click and magnetic pull
- **Sources:**
  - dennissnellenberg.com footer ("Let's work together", magnetic round button);
  - cuberto.com (magnetic cursor, `cuberto-1.png`).
- **How it works:**
  - The email address is set full-bleed in Playfair italic at ~9vw, with the echo (#1).
  - **On hover** it pulls toward the cursor (`quickTo x/y` of 0.25 × offset, 0.5s `power3`). On leave it returns with `elastic.out(1, 0.35)` over 0.9s.
  - **On click** it copies. The echo layers snap into the fill (offset → 0, 0.25s `power4.in`) and spring back out (0.8s `power4.out`): a typographic "stamp" in place of the rubber-stamp sticker.
  - An `aria-live` region announces "Email copied".
- **Where:** Contact.
- **Effort:** S. **Perf:** none.
- **Gimmick risk:** the magnetic effect is overused. Keep it to this ONE element and disable it on touch.

### 15. Film grain + vignette unifier
- **Sources:** activetheory (`activetheory-2.png`), darkroom (`darkroom-3.png`), igloo.
- **How it works:**
  - A fixed full-viewport `::after` with a 256px tiling noise PNG at `opacity: .07; mix-blend-mode: overlay`.
  - Animate `background-position` through 8 random offsets with `steps(8)` over 0.8s infinite, so the grain flickers at about 10fps on CSS alone.
  - Add a radial vignette from transparent at 60% to `rgba(5,10,20,.45)`.
  - This lets the photo, the type and any canvas sit in one material, which also bridges to the room's look.
- **Where:** global.
- **Effort:** S. **Perf:** low (compositor-only). Static under reduced motion.

### 16. Variable-weight breathing on display type
- **Sources:** cydstumpel.nl (`cyd-0.png`: Bueno-VF; hero type animates on its axes; also the best reduced-motion hygiene seen, with 63 rules).
- **How it works:**
  - Playfair Display (wght 400–900, plus italic) animates `font-variation-settings: 'wght'` from 400 to 800 over 1.2s when a headline enters, which reads as "ink settling".
  - On hover of Library titles, 600 → 800 over 0.35s.
- **Effort:** S.
- **Perf:** medium if overused. Variation changes re-lay out text, so restrict it to ≤ 2 headlines at once and never scrub it.

### 17. Mono scramble for marginalia only
- **Sources:** darkroom.engineering (`darkroom-0.png` HUD), igloo (mono labels).
- **How it works:**
  - 0.5s, 3 frames per char, pool `01·-+/`. Resolve left to right with `ScrambleTextPlugin` (`chars: '01·-+', speed: 0.6`).
  - Use it for folios, figure numbers and coordinates. **Never on headings or body text.** On headings it is the cliché.
- **Effort:** S. **Perf:** none.

### 18. CSS scroll-driven animations for secondary parallax
- **Sources:** Cyd Stumpel's blog posts on scroll-driven animations (`cyd-3.png`).
- **How it works:**
  - `animation-timeline: view(); animation-range: entry 0% exit 100%` for plate parallax (`translate: 0 8% → 0 −8%`). This runs off the main thread in Chromium and Safari 26.
  - Use `@supports (animation-timeline: view())` with GSAP as the fallback.
- **Where:** photo plates and small decorative drifts, which keeps GSAP for orchestration only.
- **Effort:** S. **Perf:** better than JS.

### Seen, and deliberately ranked out
- **Full-site WebGL worlds** (Bruno Simon, Active Theory, Igloo, Lusion hero, Basement):
  - They are spectacular, but we already have the room.
  - They need loaders: Lusion "091", Bruno spinner, Henry and Unseen "click start".
  - They ship 300 KB–2.5 MB of JS and had 0 reduced-motion rules.
  - /home should be the light, typographic counterpoint to the room.
- **Robin Noguier's velocity-curved WebGL image planes** (`robin-0.png`): beautiful, but L effort for one effect. CSS `skewY` from velocity gives 80% of it, and we already do this.
- **Custom cursor blobs, preloader counters, marquees of the name** (`dennis-0.png` "Snellenberg — De…"): all saturated, and a name marquee would fight the echo.
- **Horizontal pinned sections:** use at most once, or never. We already have one, and it is the dullest part of About.
- **Word-by-word opacity paragraphs:** retire.

---

## 3. Art directions

All three keep:
- the night sky photo and moon;
- the Playfair echo as the single signature (#1);
- the navy, cream and ember palette (`#0e2238`, `#f4ecd8`, `#e8763f`, teal `#3c7268`);
- arrival from the room's window.

All three drop:
- Geist Sans (and the Anton ghost);
- the tab scenes;
- crosshairs, eyebrow lines, captions under things, the clock and the envelope.

Type budget for every direction: **Playfair Display** (display), **Newsreader** (text, already loaded), and **one mono with character** for folios: Departure Mono (free), IBM Plex Mono or Commit Mono. Not Geist Mono, which is the scaffold default.

### A. "Night Edition": an editorial magazine set after dark
References: Kinfolk, Apartamento, Olivier Larose, Bret Victor's navy page (`worrydream-0.png`, which proves navy + cream + engraving works).

The page is one issue of a magazine printed at night:
- running head and folios (#4);
- a 12-column grid with hanging figure captions;
- a drop cap and one pull quote;
- footnote numerals that resolve in the margin.

Motion is slow and confident: long `--ease-out`, one big move per viewport, generous holds.

- **Hero (cover).**
  - The room handoff lands on the photo; the name's echo exhales outward (1.6s).
  - Scrolling sinks the camera through the cloud layers (#3) while the name Flips up into the running head, its echoes trailing (#8, #1).
  - By 100vh the cover has become the masthead, and the moon has shrunk to the folio dot beside "No. 04".
- **About (feature story).**
  - A full-width opener in Playfair: a drop-cap "I" 5 lines tall, with echo, then two columns of Newsreader at 21px/1.55.
  - Each footnote numeral, when its line reaches the centre, slides its note into the right margin (0.6s, mono 12px). Example: "¹ OpenBCI Cyton, 250 Hz, 8 ch".
  - Build photos are full-bleed plates (`Fig. 1–5`) with clip-inset reveals (1.2s) and annotated callouts (#13). One plate holds the explorable EEG bench (#11) as "Fig. 6, live".
  - A single pull quote, e.g. "a drone you steer by thinking", is set at 7vw and is the only other place the echo appears, trailing on scroll.
  - Hobbies become a short "Also in this issue" column of plain small-caps lines. No giant rows, no captions.
- **Library (contents page).**
  - A real table of contents: big old-style numerals, Playfair italic titles, dotted leaders to a "page" number. Those are the project years.
  - Above it sits one illustrated shelf plate, done as a line engraving in cream on navy (Bret Victor style), not photoreal wood. The spines slide in as a strip set (#7) as you arrive.
  - Hovering a TOC row widens the matching spine. Clicking Flips the spine into the article header (#6).
- **Contact (back cover / letters page).**
  - The sky at the page foot warms toward dawn (the ember horizon, used once, as the time of day).
  - The email is set huge in italic with the echo, magnetic, and copies on click (#14).
  - Under it, a real colophon in mono: typefaces, "set in Hyderabad", the photo credit (moved out of the hero corner), and "← back to the room", where the window icon returns to `/`.

### B. "Signal": a lab notebook / instrument
References: Ciechanowski, Neuralink, darkroom's HUD restraint, Rauno/Aristide tick rulers, Igloo labels.

The page is an EEG recording of one night:
- faint graph-paper grid (1px lines every 8px at 3% opacity, major lines every 40px at 6%);
- tick-ruler navigation as a time axis, with sections as channels `ch1 hero / ch2 about / ch3 library / ch4 contact` (#5);
- the velocity-driven trace running down the gutter (#10).

The Playfair echo is reinterpreted as **channels**: four outline copies of the name, each a sampled offset of the fill.

Motion is crisp: shorter durations (0.5–0.8s), `power3`, mono scrambles on labels (#17), DrawSVG for annotations.

- **Hero.**
  - The echo layers oscillate in phase at rest: a sine at 0.5Hz with ±1.5px amplitude and the phase offset per layer i × 0.4 rad. The name "breathes" like a live signal.
  - On scroll, the layers de-synchronise and fan vertically until they become four horizontal channel lines. These hand off to the gutter trace, so the name literally turns into the signal.
- **About (bench notes).**
  - Dated notebook entries (2019 → 2026) set in Newsreader with mono timestamps.
  - Photos are taped-down plates with drawn callouts (#13).
  - Centrepiece: the explorable EEG bench (#11), introduced as "Try it: close your eyes."
  - The trace in the gutter visibly reacts when the visitor uses the bench.
- **Library (recordings).**
  - Each project is a row with a 120×24 sparkline "signature", generated deterministically from the slug.
  - Hover plays the sparkline (stroke-dashoffset loop 1.2s). Click expands the trace (Flip) into the project header.
  - Books survive as the row's colour swatch (the cloth colour), which links back to the room's bookshelf.
- **Contact (transmit).**
  - The email on a baseline. Hovering fires one PQRST heartbeat complex along the full-width rule beneath it (DrawSVG 1.1s, `power2.inOut`).
  - Copying emits a short burst on the gutter trace.
  - The footer reads "end of recording · 06:12", the session's real elapsed time since arrival, and holds the link back to the room.

### C. "One Night": a continuous descent (cinematic)
References: Igloo Inc, Active Theory, Lusion's ribbon. Built in DOM and 2D canvas, not a full 3D world.

The whole page is one vertical camera move through the same night the room looks out on:
**sky → moon → cloud deck → city glow → dawn.**

Sections are altitudes. Text is placed in the sky as if projected, and the echo is literally an afterimage that trails the camera.

- **Hero.** The arrival from the window continues as a scrubbed descent (#3) with a 2D star field (≤ 1.5k points, one canvas, twinkle by alpha noise).
- **About.**
  - Inside the cloud deck: paragraphs fade up through soft cloud occluders, with the layers moving at 0.6× and 1.4×.
  - Photos appear as lit windows in the cloud and rest flat when centred.
- **Library.**
  - Below the clouds, the sky holds **constellations**: each project is a constellation of 4–7 stars joined by hairlines with mono labels (#12).
  - Hovering brightens one and shows its title in Playfair. Clicking zooms the camera into that star field (scale 1 → 4, 1.1s `expo.inOut`) and Flips to the project.
- **Contact.**
  - The camera reaches the horizon at dawn: the Hyderabad skyline silhouette (the same city as the room window), and the sky gradient warms to ember.
  - The big echo email sits above the skyline (#14). The last scroll pixel offers "fly back in", which reverses the room's window transition.

### Recommendation
Build **A ("Night Edition") as the structure** and borrow two pieces from B: the **explorable EEG bench (#11)** and, optionally, the **gutter trace (#10)**.

A is what makes Playfair, the echo and the cozy room cohere. B's instrument is what makes the site his rather than a designer's. C is the most spectacular, but it is the most effort, the riskiest on phones and for accessibility, and it competes with the room for the "wow".

Must-do changes, in order:
1. one document + Lenis (#2)
2. kinetic echo (#1)
3. cloud descent + name-to-masthead Flip (#3, #8)
4. masthead/folios + tick ruler replacing the tab bar (#4, #5)
5. About rebuilt as a feature story with plates + EEG bench (#11, #13)
6. Library as contents + spine strips + Flip into project (#7, #6)
7. Contact as big echo email + colophon (#14)
8. grain (#15)
9. delete `/projects` (Workshop) and Geist

**Motion rules to enforce:**
- One "event" per viewport, and nothing else moving.
- The echo appears in at most 3 places on the whole page.
- No caption or subtext under any item.
- Every scrubbed effect gets a static reduced-motion state.
- Lenis is off under reduced motion.
- No new full-screen WebGL on /home. The room is the 3D piece.
