# /builds design (2026-12-29, decided by the orchestrator; supersedes the earlier note)

Research behind it: `builds-refs-timelines.md`, `builds-refs-ascii.md`, scene research `builds-research-a/b/c.md`.
Owner's brief: a timeline from the CV, a dynamic ASCII visual per project, as dynamic and interactive as the About
section, intricate and personal, not a template.

## The idea: one body of type, nine builds
There is a single 56x22 body of characters on the page, the same 1,232 cells from top to bottom. It is the first
project's live picture; as the next entry arrives its characters travel and become that project's picture. Nothing
is swapped or faded. It mirrors the About (one sticky stage, scroll as the clock, his objects changing place) in
the medium this page is about.

Personal, and true to the CV: he usually has more than one thing running (his own About line). Where the CV's
months overlap (`concurrent()` in `lib/builds/entries.ts`), the projects that were running at the same time are
on stage too, small and live, and each is a way to that entry.

## Structure
1. Opening: the Playfair echo heading "Builds". Nothing else.
2. The timeline. Classic sticky-picture layout, because text must stay real and native:
   - Entries are ordinary DOM in normal flow (`<article id=slug>`): dates and context as one plain line, the title
     large in Playfair, the points in Newsreader at reading size. They scroll natively. Deep links and the
     `/projects/:slug` redirects land on them.
   - The body of type is `position: sticky`, large, on the navy with no frame. Desktop: right side, about 55-60%
     of the width, vertically centred; text on the left like the About. Phone: the body sticks under the masthead
     at full width and the text passes beneath it, never under the characters.
   - The entry nearest the reading line is the active one.
   - Distance between entries carries time: one weight array from the real gaps, compressed (min about 90svh,
     max about 150svh). Whole page at most about 12 screens. No ruler, no ticks, no year numerals, no counters.
3. Ending, "at once": all nine pictures live together, loosely arranged (not a uniform card grid), each with its
   title as a clear link back to its entry. This is also the fast way through.

## Motion
- **Change of project** (time-based, about 0.8-1.0 s, starts when the active entry changes, interruptible and
  correct after a jump or reload): pair the two pictures' characters by ink weight within regions and move them;
  swap each character once at peak speed; start cells in a front that spreads from a meaningful point of the
  incoming picture (the drone, the button, the crash); outlines arrive first, mass 80-150 ms later; rows lag. The
  incoming scene is already running while it lands. No random characters, no crossfade, no falling-glyph rain.
  The held picture always lasts far longer than the change.
- **Scroll speed**: rows lag like material (cap about one cell height) and one or two teal ghost copies trail,
  the same language as the Echo headings (`components/edition/velocity.ts`). Exactly zero and pixel-sharp at rest.
- **Pointer and press**: the scene's own behaviour is the interaction (the timer times you, the drone obeys).
  No generic displacement field on top. No instruction text; each scene must do something from ordinary pointer
  movement and look complete untouched.
- **Concurrent pictures**: small (about a third), in the dim tone, low frame rate, unframed, placed off the main
  body's edge; they arrive and leave with the same travelling language, simplified. Each is a real link.
- Text: entries rise once, masked by line, like the About. Words never scramble.

## Rendering
- Canvas 2D. Letters with `fillText` (measured faster than an atlas here); box, block, shade, braille, scan-line
  (`⎺⎻─⎼⎽`) and geometric symbols (`▲▼◄►●○◉▦▪≈→←` and whatever the scenes use) drawn as geometry so they join
  and keep width in any fallback font. Whole device pixels per cell, baselines rounded at rest, DPR capped at 2
  (1.5 on phones).
- Tones: ink cream, dim cream, accent ember, good soft green, alert warm red (not redder than now). Depth comes
  from ink density, since dim/accent/alert are close in brightness.
- Only what is on screen runs. 30 fps cap. Hidden tab pauses.

## Accessibility
- One quiet page control to pause and resume all motion (WCAG 2.2.2). A real button, UI font, readable size.
- Each picture: `role="img"` with the scene's `alt`; interactive ones are focusable, Enter/Space press.
- Flashing: nothing above 3 per second over more than about 75 cells; the visual-BCI scene must be checked.
- Reduced motion: no sticky body, no travel, no smoothing. Nine finished stills in normal flow beside their
  entries, all present on first paint; a press steps the still.

## Not doing
Cards or panels, centre line with dots, alternating sides, tick or progress rails, numbering, giant years,
tracked caps mono labels, subtext lines, scrambled headings, terminal prompts, green on black, scanlines, bloom,
"scroll to explore", custom cursor, any copy that is not in `entries.ts`.

## Build order
1. Renderer, single-scene player, dev-only lab page (`/builds/lab`).
2. Stage and page (in parallel with 1, on the existing `drawGlyph` API).
3. Scene polish in the real renderer, three agents, judged by screenshots.
4. Orchestrator review at 1440 and 390, reduced motion, console, typecheck, lint, build.
