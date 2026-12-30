# Builds page: timeline and archive references (researched 2026-12-29)

**How to read "Verified"**
- **Seen**: loaded in a headless browser at 1280x800 and 390x844; stills only, so the *feel* of motion was not judged. Phone means an emulated phone, not a real one.
- **RM test**: also loaded with reduced motion switched on.
- **Article**: the write-up states it. Articles were read through an extraction tool, so check a number at the source before relying on it.
- "Not stated" means the article is silent, not that the site lacks it.

## References

| # | Site | Structure, time and navigation | Mechanics (source numbers) | Phone / reduced motion | Verified |
|---|---|---|---|---|---|
| 1 | [10 Years of KOTA](https://10-years.kota.co.uk/) | One blob stays centred; years and captioned photos orbit it as you scroll, 2013 to 2025. Title and "Go deeper" persist; the end opens a hole in the blob | About 12 screens of native scroll for 13 years | Phone keeps the orbit but says "For the full experience please view on desktop". RM test: looked the same | Seen. Easing unknown |
| 2 | [Ten Years Away](https://ten.375.studio/en) ([article](https://tympanus.net/codrops/2026/07/08/ten-years-away-designing-an-interactive-comic-for-studio375s-tenth-anniversary/)) | One comic chapter per year; scroll moves a camera through panels. Fixed canvas, text layer above, "Years" menu | On a year change shadows dissolve, panels scatter, then align; next year preloads. DPR capped at 1.5 | Audio skipped on slow connections; layout not stated. RM test: cover only, no difference | Article; only cover and sound gate seen, not the chapters |
| 3 | [Histography](https://histography.io/) | Every event is a dot stacked at its date, so density draws the shape of history. A resizable bottom bar sets the period; categories at left | Not published | Phone: desktop layout shrunk to unreadable | Seen behind its intro overlay; bar not operated |
| 4 | [Mike Heavers, Work](https://mikeheavers.com/work.html) | Projects are bars with real start and end, overlapping in lanes, coloured by type. Drag to scrub, scroll to zoom, click to open; plain list below | Not published | Phone removes the chart, keeps the list | Seen; dragging not tested |
| 5 | [Deep-time diamond](https://www.prodiam.co.za/oldest/) ([article](https://dev.to/prodiamadmin/scroll-as-a-timeline-a-3-billion-year-diamond-story-in-webgl-gsap-lenis-gj3)) | One object persists while eras change behind it; scrolling up reverses it | Seven acts weighted 1.1, 3.6, 1.4, 1.4, 1.3, 1.7, 1.5 = 12 screens. Scrub 1.2, Lenis lerp 0.08 | Same 12 screens on phone; the object sits over the text in my still. RM: smoothing and scrub off | Article + seen (page height matches) |
| 6 | [Sticky Grid Scroll](https://tympanus.net/Tutorials/StickyGridScroll/) ([article](https://tympanus.net/codrops/2026/03/02/sticky-grid-scroll-building-a-scroll-driven-animated-grid/)) | Sticky stage in a tall block; one timeline with phases | 425vh. Enter 0-45%, expand 45-90%, text 90-95%, rest 95-100%. Item stagger 0.06 | Neither stated | Article |
| 7 | [Scrollable, draggable timeline](https://tympanus.net/codrops/2022/01/03/building-a-scrollable-and-draggable-timeline-with-gsap/) (2022) | Year links on a track past a fixed marker; page scroll and track drive each other | Scrub 0; drag suspends the ScrollTrigger; Tab to a year scrolls to it | RM: jumps, reveals skipped. No phone version | Article |
| 8 | [Houmahani Kane](https://houmahani.com/) ([article](https://tympanus.net/codrops/2026/11/26/houmahani-kane-portfolio/)) | One sphere becomes each project's object; plain directory for scanning. Not chronological | Same 128x128 mesh, about 1s per-vertex morph, colours blended | "Same experience, lighter". RM not stated | Article; live site failed to load for me |
| 9 | [Brandon Yasin](https://brandonyasin.com/) ([article](https://tympanus.net/codrops/2026/11/04/brandon-yasin-portfolio/)) | Header clock tints the site by local hour; drag it to travel the day. Pages shrink to strips, then open | Two 1.3s phases, scale 0.75; 12px drag threshold; one turn = 12h | Tap enlarges the dial for the thumb, shrinks after 2s. RM not stated | Article + home seen |
| 10 | [Mathias Adolfsson](https://mathiasadolfsson.dev/) ([article](https://tympanus.net/codrops/2026/11/05/mathias-adolfsson-portfolio/)) | Projects on a 180-degree arc; the clicked one *is* the case-study backdrop and returns to its slot. Real URLs | Distortion = velocity x 0.0022, clamped to 0.018 | Smaller textures, no cursor effects. Author says RM is missing; RM test agrees | Article + seen |
| 11 | [Au-rel.io](https://au-rel.io/) ([article](https://tympanus.net/codrops/2026/11/09/au-rel-io/)) | Uneven 12-column mosaic; a project may own several fragments. Label follows the cursor, then lands in the hero | 2px gaps; 0.8s across, 1.2s up from 0.4s | One looping column; the project at screen centre sets the label. RM not stated (one CSS rule found) | Article + seen |
| 12 | [197 Historias Ilustradas](https://www.197historiasilustradas.com/en) ([article](https://tympanus.net/codrops/2026/12/21/197-historias-ilustradas/)) | Same archive as grid, list and gallery; returns you to the exact spot. Exits spread from the chosen portrait | Starts within 0.15s, 0.35s each; 7 recycled planes | Phone keeps the drag grid. RM stated for About text only; RM test: intro still assembled | Article + seen |
| 13 | [HAOQI.DESIGN](https://haoqi.design/) ([article](https://tympanus.net/codrops/2026/08/15/inside-haoqi-design-letting-dom-and-webgl-share-a-retro-futurist-stage/)) | DOM owns layout and text; a fixed canvas draws into measured slots. One loop feeds both | Images "develop" in 0.8s; curl capped at 0.06, attack 0.025s, release 0.175s; 40ms text ticker | RM: images appear at once, but the starburst section still showed | Article + seen |
| 14 | [What the Rain Saw](https://whattherainsaw.byholm.co/) ([article](https://tympanus.net/codrops/2026/12/02/what-the-rain-saw/)) | The inverse of a timeline: time frozen at 21:47:03, scroll moves only the camera | 40,000 drops, 12,000 on phones | Quality steps down, never back up mid-scroll. RM: strokes still | Article |
| 15 | [DKTON](https://dkton.at) ([article](https://tympanus.net/codrops/2026/11/12/dkton/)) | Sound designer's site whose meters are the interface; meters widen into the showreel on scroll | Attack 0.45, release 0.11; intro under 2s | Hover becomes scroll or tap. RM: shorter intro, heavy effects off | Article |
| 16 | [ASCII renderer](https://tympanus.net/Tutorials/ASCIILogo/) ([article](https://tympanus.net/codrops/2026/09/04/beyond-the-luminance-ramp-a-shape-aware-ascii-renderer-in-three-js/)) | Technique only: glyphs chosen by shape, not brightness | About 4,600 cells; loop sleeps when settled or off-screen | RM: idle motion held, dragging still works | Article |

**Left out:** 200 Years (Awwwards nominee; its domain no longer resolves), Crafted by GC 2018 (certificate error). No strong museum timeline could be substantiated.

## 1. Six strongest transferable ideas

The applications to this page are my suggestions, not things the sources did.

1. **One body, nine states** (8, 5, 1). The same characters become every project; nothing is swapped. Kane's version works because every shape has identical points. A fixed 56x22 grid gives the same property: 1,232 cells, always.
   *Trap:* a uniform crossfade or random scramble. Each change needs a cause from the two projects it joins, and the held picture must last longer than the change.

2. **Scroll distance carries meaning** (5, 3, 4). Use one array of weights, set by real gaps between projects and by how much each deserves.
   *Trap:* literal scale makes dead scrolling and crushes busy years. Compress gaps and set a minimum and maximum. If dates are only known to the year, do not imply finer precision.

3. **Show overlap, not just order** (4, 3). Real projects run at once. A strand for an unfinished project could stay alive in the margin of the next: a portrait of how this person works that no template has.
   *Trap:* it becomes a Gantt chart with a colour legend. It also needs true start and end dates from the owner; do not invent them.

4. **The chosen thing becomes the place** (10, 11, 12). Selecting a picture grows that same picture into its entry, and going back returns it to its slot and your scroll position.
   *Trap:* breaking URLs, the back button and focus. Budget well under Yasin's 2.6s; it will be seen nine times.

5. **The instrument is the interface** (15, 9). DKTON's meters suit a sound designer. Here the live scene can be the control: the reaction timer times you, the drone obeys you. Fast attack, slow release makes signals feel physical.
   *Trap:* nine toys needing nine instructions. Each should do something from ordinary pointer movement or one press, and look complete untouched.

6. **A second, faster way through** (8, 12, 4). End with all nine pictures live together, or a plain list with years, each linking to its entry.
   *Trap:* making it a uniform card grid, or placing it only after a long scroll. Offer a quiet route to it near the top.

**Suggested spine:** 1 + 2, with 3 as the personal detail if the dates exist, and 6 as the ending. Ideas 4 and 5 support it. Using all six at equal volume would be a pile of effects.

**Length:** the two full scroll timelines measured are both about 12 screens. Treat that as a working ceiling, not a proven optimum. [NN/g](https://www.nngroup.com/articles/scrolljacking-101/) found most participants at least mildly disoriented by scrolljacking, and long sequences sometimes mistaken for bugs. Keep native vertical scroll, and keep essential text out of pinned animation.

## 2. Cliches to avoid

**Supported by a source**
- A tick ruler that swells at the focus point, with a label that retypes itself: this is now a [free Framer template](https://www.framer.com/marketplace/templates/infinite-timeline/).
- The same fade-in on everything; identical cards, radii and heights; floating 3D blobs ([925 Studios](https://www.925studios.co/blog/ai-slop-web-design-guide), an agency blog).
- Near-black with one acid accent; three equal columns ([21st.dev](https://21st.dev/blog/website-not-look-ai-generated), a vendor blog). Navy is close to this, so colour should come from the projects, not one neon.

**My judgement**
- A centre line with dots and alternating left/right cards, or a line that merely "draws" on scroll.
- Giant outlined years, 01/09 counters, progress rails, tiny monospaced labels, fake coordinates, local time and weather (13 and 11 use several; they are now common).
- Sideways scrolling "because time is horizontal".
- Text scrambling on every heading; with ASCII art it would be the obvious move. Let the pictures scramble and the words stay still.
- Green-on-black "hacker" ASCII, scanlines, fake terminal prompts.
- Percentage loaders, sound gates, "scroll to explore", custom cursors.
- Every project getting the same entrance, length and layout.

## 3. Phone and reduced motion

**Phone**
- Rebuild the navigation rather than shrink it. Best model: Au-rel.io, where the item at screen centre replaces hover. Yasin's enlarging dial is the best touch control. Histography shows the failure; KOTA's "view on desktop" is an admission of one.
- Keep the picture clear of the words; in 5 they collide.
- [The Pudding](https://pudding.cool/process/responsive-scrollytelling/) advises keeping scroll sequences on phones only when the transition carries meaning, and avoiding plain `vh` because browser bars resize. It recommends measured pixels; `svh` is a modern alternative (my suggestion).
- Ignore height-only resizes (9), step quality down and never back up mid-scroll (14), cap DPR at 1.5 (2), and pause anything settled or off-screen (16).

**Reduced motion**
- This is where even strong sites are weak: most articles never mention it, and 1 and 10 showed no visible change in my test. Doing it well is a cheap way to be better than the references.
- Best rule, from 16: remove motion imposed on the visitor, keep motion the visitor causes.
- For Builds: no smoothing, pinning or morphing; nine finished stills in normal flow at their real dates; presses still work; jumps are instant (7).
- Do not rely on hiding things: in the Au-rel.io test the first reduced-motion still had large blank tiles. The cause is unknown (possibly slow loading), but check that every picture is present on first paint.

## Main uncertainties
- Motion quality was not judged by eye in real time, on real phones, or with sound.
- No reference combines a chronological project timeline with one continuously transforming ASCII body. That suggests room for originality, but this was a sample, not a survey.
