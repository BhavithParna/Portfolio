# Night Edition: /home redesign spec (owner approved 2026-12-09)

Source research: plan/reviews/redesign-research.md (techniques, timings and sources), plan/reviews/content-and-workshop.md (facts and AI-tells), plan/reviews/library-assets.md (3D models).

## Hard rules from the owner
- The room (`/`, `site/lib/room/**`, `site/components/room/**`) is OFF LIMITS. The one exception is `projectUrl()` in `lib/room/site.ts` (Builds agent only).
- Keep the cloud/moon hero photo (`/images/hero-bg.jpg`, Ivan Levy credit) and the Playfair Display name with its outline "echo" layers. He loves both.
- He builds MANY kinds of things: devices, drones, software, games, dashboards. Do NOT centre anything on EEG/BCI, and no EEG demo.
- Nothing must look AI-made or templated:
  - no caption or subtext lines under things, no jokey quips, no uppercase label lines ("AIR MAIL · HYD → ANYWHERE");
  - no pill buttons, floating cards or panels, icon rows, skill-pill grids or "+" corner marks;
  - no "passionate / bridging / let's build something together".
- Change only what this spec covers. Anything else you think should change goes into your report as a suggestion.

## Concept
`/home` is one continuous page that reads like a night-time magazine issue ("the Night Edition"). It replaces the current tab/scene app. Smooth scroll uses Lenis, synced with GSAP ScrollTrigger on the window scroller, with no nested scroll containers. Order: Hero → About → Library → Contact. `/builds` replaces `/projects` (Workshop).

## Shared system (Shell agent owns it; the others import it)
`site/components/edition/` holds:
- `Echo.tsx`: the echo heading. Up to 4 outline copies that fan out from under the text on first view (1.6s, expo.out) and trail scroll velocity with different lag (lerp 0.08–0.2), settling back when scroll stops. Use the echo in at most 3 places on the page: the hero name, one About pull-quote, the Contact email.
- `Reveal.tsx`: a line mask reveal (SplitText lines, yPercent 100 → 0, 0.9s, power4.out, stagger 0.08), played once.
- `lenis.ts` / `SmoothScroll.tsx`: the provider and a hook.
- `edition.css`: tokens.
  - Colours: navy #0b1a2e (deep) and #0f2240, cream #f1e9dc, ember #d9773f, muted teal for the echo #2f5b5a.
  - Type: Playfair Display for display, Newsreader for body (17–19px, 1.6), and ONE characterful mono for tiny running-header text. Pick a free one that isn't Geist/Inter/JetBrains, e.g. "IBM Plex Mono" or "Martian Mono", and justify it.
  - Grain: one fixed full-screen SVG-noise layer at about 4% opacity.
- Running header: a magazine masthead line in place of the nav pill. "Bhavith Parna" (small Playfair) at left; section links (About, Library, Builds, Contact, The room) at right; the edition line uses the real current moon phase, e.g. "Waxing gibbous". No "Get in touch" CTA.
- Progress ticks: a thin column of ticks at the right edge showing scroll position. The current section's tick is longer and ember-coloured. It replaces the tab bar.
- `prefers-reduced-motion`: no Lenis, no velocity echo, no parallax. Reveals become a simple fade.

## Sections
1. **Hero (Shell).**
   - Load: the photo stays put; the name settles in and the echoes fan out.
   - Scroll, over the first ~180vh: split the photo into 3 depth layers (sky + moon, back clouds, front clouds; masks or CSS crops are fine, no new assets) that move at different speeds, so you sink down through the clouds into the navy of About.
   - Meanwhile the giant name scales down and docks into the masthead top-left (GSAP Flip or a scrubbed transform), its echoes trailing.
   - "Biomedical Engineer" stays as the one small line under the name.
   - The photo credit moves to the Contact credits.
2. **About (About agent).** A feature article.
   - A large Playfair drop cap.
   - A Newsreader body in a 2-column editorial grid, with short margin notes (small mono) that slide in beside the paragraph they annotate.
   - 2–3 full-bleed real photos (from `site/public/images/`, the real build photos) with thin drawn leader lines and labels pointing at parts.
   - One pull-quote with the echo.
   - Copy: plain, specific, first person, drawn from facts in lib/projects.ts and plan/content. Show his RANGE. Remove the halftone portrait, the ASCII portrait, the "(noun)" definition, the hobby rows with quips, the word-by-word paragraph and the reel unless reworked to fit.
   - The CV link: `public/bhavith-parna-cv.pdf` doesn't exist. Hide the link until the file exists; don't ship a dead link.
3. **Library (Library agent).**
   - A real 3D bookcase rendered with R3F in a canvas that mounts only near the viewport.
     - The shelf: Poly Haven `wooden_bookshelf_worn` (CC0).
     - The books: one owner-made hardcover GLB exported from `room-src/props/books.py` geometry, with cover, spine and pages materials and a hinge, plus per-project cover and spine textures drawn on a canvas in the room's book style.
   - Lighting: a warm night interior lamp against the navy page.
   - Hover pulls a book's spine out slightly and shows its title in the running type, not a tooltip card. Click opens the cover and transitions to `/builds#<slug>`.
   - It may have a small table of contents in Playfair beside it, as the magazine's "contents".
   - Budget: under 3 MB, lazy-loaded, with a static fallback image for reduced motion and no WebGL.
4. **Contact (About/Contact agent).**
   - As you approach, the background warms from navy toward a faint dawn (ember/rose at the bottom).
   - The email set huge in Playfair with the echo; click copies it, and the email itself briefly reads "copied", with no stamp or toast.
   - A plain line of real links (GitHub, LinkedIn, CV only if it exists).
   - Then a magazine "colophon" credits block: photo credit, fonts, "Back to the room". No envelope, no "AIR MAIL", no clock.
5. **Builds (Builds agent).**
   - `/builds` is a build log in the same edition style: a timeline spine with newest at top, and each project as an entry (date, title, what it is, what he built, the hardest part, one number), with photos where they exist.
   - Copy is drafted from real facts. Anything not known is marked as a visible TODO in the data, not invented: no fake numbers.
   - `/builds#slug` anchors. `/projects` and `/projects/:slug` redirect to `/builds` and `/builds#slug` (next.config).
   - Workshop is removed: `app/projects/page.tsx`, `layout.tsx`, `ProjectPosters.tsx`, the Workshop CSS in globals.css; delete Ferrofluid only if it's unused elsewhere.
   - `projectUrl()` in `lib/room/site.ts` now points at `/builds#slug`.
   - DockNav, if still used anywhere, swaps Workshop for Builds.

## Copy
Claude drafts; the owner edits. Every agent that writes copy also appends it to `plan/content/copy-draft.md` under its section heading, so he can edit it in one place. Plain, specific, no jokes, no em-dash flourishes, no triads.

## Verification
Each agent:
- runs `npx tsc --noEmit`, eslint on its files and `npm test`;
- takes screenshots (desktop 1440×900 and mobile 390×844) and short scroll sequences into `.work/shots/r3/build/<section>/`, and LOOKS at them;
- checks reduced-motion.

Dev server: :3000 (already running). Don't restart it unless needed, and don't commit.

## Fixed component API, so sections can be built in parallel
- `import { Echo } from "@/components/edition/Echo"`: `<Echo as="h1"|"h2"|"p" layers={4} className>{text}</Echo>`. It renders the cream fill plus the outline layers and handles the intro and velocity trail itself.
- `import { Reveal } from "@/components/edition/Reveal"`: `<Reveal as="p"|"h2"|"div" delay={0}>…</Reveal>`, a line mask reveal on first view.
- `import { useLenis } from "@/components/edition/SmoothScroll"`: returns the Lenis instance or null.
- Each section is a plain `<section id="about|library|contact">` in normal document flow. It has no fixed height, no internal scroll and no own scroll container, and uses ScrollTrigger with the default (window) scroller.
- Tokens are CSS vars from `edition.css`: `--ed-navy`, `--ed-navy-2`, `--ed-cream`, `--ed-ember`, `--ed-teal`, `--ed-display`, `--ed-body`, `--ed-mono`.

## File ownership (don't edit files you don't own; ask the coordinator)
- Shell: `app/home/page.tsx`, `components/sections/Hero.tsx`, `components/edition/**`, `app/layout.tsx` (fonts), `DockNav.tsx` / nav, the home-related parts of `globals.css`, `package.json` (lenis).
- About/Contact: `components/sections/About.tsx`, `about.css`, `Contact.tsx`, `contact.css`, `plan/content/copy-draft.md` (About and Contact headings).
- Library: `components/sections/Library.tsx`, `library.css`, `components/library3d/**`, `site/public/models/library/**` (also keep a source copy in root `public/models/library/` if the sync script would wipe it; check `scripts/sync-room.mjs`), a new `room-src/scripts/export_library_book.py`, its `plan/LICENSES.md` rows.
- Builds: `app/builds/**`, `app/projects/**`, `next.config.ts` (redirects only), `lib/projects.ts`, `projectUrl()` in `lib/room/site.ts`, `components/ProjectPosters.tsx`, the Workshop block in `globals.css`, `plan/content/copy-draft.md` (Builds heading).

## Reference only: his GitHub range (do NOT put these on the site)
The owner shared his repo list ONLY to show his range. Do not add these projects, names or links to the website. Use them only as background for the tone of copy that shows breadth:
- web products (ApplixWebsite, applix-site-redesign, Brewsy, Portfolio)
- apps (NIMS-APP, CretaScreen)
- medical devices (TEER, TeerBench)
- BCI (several repos)
- tools and visualisers (AgentVisualizer, Music-Visualizer, Visual-Reaction-Timer, VSAS, Manufacturing-Simulator)
- motion capture (EEG-MOCAP)
