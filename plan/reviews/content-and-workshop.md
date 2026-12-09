# Content inventory, AI-tells audit, Workshop replacement

Research only. Read: app/*, components/*, lib/projects.ts, lib/room/site.ts, manifest.ts, tour.ts, reading/content.ts, plan/KICKOFF, STATE, DECISIONS, plan/content/questions.md. Nothing in the site was edited.

## 1. Content inventory

### 1.1 Real facts (source: lib/projects.ts, site.ts, About.tsx)
- Name: Bhavith Parna. Hyderabad, Telangana. Biomedical engineering, B.Tech, B.V. Raju Institute of Technology, class of 2027 ("fourth-year"). Status "Open to opportunities".
- Links: bhavithparna6@gmail.com, github.com/BhavithParna, linkedin.com/in/bhavith-parna-2920b0178.
- Awards: Anveshana Appreciation Award (Jan 2026); SIH 2023 Finalist (Dec 2023). The room had an Anveshana certificate; the owner removed it (DECISIONS 2026-11-18). Its signature captions were invented and never confirmed.
- Experience: IITH research internship, TEER (2025); BCI drone internship (Feb 2026 to now); visual BCI signal-processing research (Feb 2026 to now).
- Interests (About.tsx HOBBIES): cooking, basketball (pick-up), making playlists, horror films, driving around, coffee. Origin line: "It started with Lego" (the room has a brick-built Lego kaiju).
- Luca: his dog. 175 photos (public/images/luca, lib/lucaPhotos.ts) on /luca as an endless drag wall. Also "dog-headphones" photo.
- Photos that exist (public/images/about): bci-headset (3D-printed EEG frame with OpenBCI board), smart-helmet (him wearing it), breadboard-lcd (Arduino + LCD), sensor-breadboard (gas sensor, red LEDs), reaction-timer (hands holding a clear box, LCD "Trial 2 of 10"), dog-headphones, portrait-cut. The portrait in the room desk frame is motion-blurred; he needs to supply a better one.
- Tools named in projects: OpenBCI Cyton, Lab Streaming Layer, PsychoPy, Python, SSVEP, mVEP, Arduino, GPS/accelerometer/alcohol sensor, Raspberry Pi + camera, Next.js/React/TypeScript.
- Hidden pages: /luca (photo wall), /mirror (webcam + mic foggy mirror, MediaPipe hand pen), /stare (Balatro swirl). Library "Beyond the lab" shelf also has Basketball, Reading, Soundtrack, Horror, Recipes, Coffee, Food, mostly stubs that "drop you in the backrooms".

### 1.2 Projects (11 in lib/projects.ts)

| # | Slug | Real | Placeholder / unverified |
|---|---|---|---|
| 1 | bci-drone-controller | Title, internship, Feb 2026-now, OpenBCI Cyton + LSL, PsychoPy mVEP, Python ML pipeline, photo exists | "high-fidelity brainwaves" is a claim: no accuracy, classes, latency, subjects. Has the drone flown? Unknown. |
| 2 | gamified-rehab-cerebral-palsy | Anveshana, Jan 2026, team of four, doctor's input, Appreciation Award | "highly engaging", "custom-engineered": no detail on sensors, exercise, results. No photos (K3 open). |
| 3 | iith-teer-device | IITH internship 2025, TEER meaning | "custom low-noise analog front-end": no noise figure, range, comparison. No photos. |
| 4 | teerbench | Desktop GUI, live impedance plot, session log | Stack, update rate, export format unknown. Needs screenshot. |
| 5 | smart-helmet | Minor project 2025, GPS + accelerometer + alcohol sensor, crash alert, web dashboard, photo exists | Threshold, tests, alert path unknown. |
| 6 | visual-reaction-timer | Third-year, Jan-Mar 2026, team of two, hardware + web dashboard, photo exists | "high precision" has no ms figure. |
| 7 | applied-signal-processing-bci | Research Feb 2026-now, SSVEP/mVEP, PsychoPy | Thinnest write-up: no question, result, plot. |
| 8 | hydro-plantation-geotagging | SIH 2023 finalist, Pi + camera, colour variation for growth | Team size, round reached, prototype status unknown. |
| 9 | zerorisk | Web build 2026, Next.js | Placeholder by owner's own admission (KICKOFF K5): the copy does not say what it assesses. No link, no screenshots. |
| 10 | emergency-dashboard | Web build 2026 | Same: placeholder. |
| 11 | brainengine | Classified | Intentionally redacted. |

The 67-question questionnaire (plan/content/questions.md) has every answer blank. K3, K4, K5, K6 are all still open. Practically none of the depth below the summary line exists, which is why every project page is empty.

### 1.3 What /projects/[slug] shows today
app/projects/[slug]/page.tsx renders: back link "All Projects", the title in echo-outline type, and then ONE line chosen from `excuses[]`: "Looks like I got lazy again — come back after a while." / "The write-up is still in the darkroom..." / "I was going to document this. Then I made coffee instead..." / "Under construction — the intern (me) is on an indefinite break." / "The ink hasn't dried on this one yet." Classified gets a CLASSIFIED stamp. A companion gets "Bound with <TeerBench/TEER>". It does NOT show the summary, bullets, tags, dates or photos, even though lib/projects.ts has them. Eleven pages that are apology notes. This is the single worst thing on the site. The room's in-world sheets (reading/content.ts) show the real data (summary, bullets, "Made with ..." tags, photo for 3 projects) and link out "The full page" to these empty pages.

### 1.4 What Workshop shows that the Library does not
Almost nothing. Workshop (app/projects/page.tsx + ProjectPosters.tsx, OGL WebGL) is a flying-poster carousel of the same 10 shelved entries (catalogue number "03 / 10", Vol. II for companions, title). It shows no data the Library lacks. The Library spine shows title, context, volume and an award mark, and links to the same /projects/[slug]. The Library also has the "Beyond the lab" shelf. So Workshop is a duplicate index in another costume; the only unique things are the poster typography and the ferrofluid ink. Removal loses no content. Both lead to the same empty slug pages.

Room side: the "workshop" zone is the workbench (laptop, EEG headset, drone, rehab controller, etc.). Each prop opens an in-room sheet fed by lib/projects.ts, with a "The full page" link to /projects/[slug]. The Library books do the same.

### 1.5 Gaps worth knowing
- /bhavith-parna-cv.pdf does not exist anywhere (find found none). "Download CV" in About and Contact is a dead link. The room clipboard says "The PDF is not here yet."
- No ECG print exists in the code or manifest I could find (grep "ecg" returns nothing in lib/ or components/; room-spec says "no CRT"). If the owner means props baked into the GLB, I could not verify; treat "ECG print" as unconfirmed.
- Contact is a mailto: letter with no backend, and the dock still shows "Get in touch".

## 2. AI-tells audit (quoted)

Rule of thumb applied: generic abstraction in place of a specific; rhythm devices (triads, "X, not Y", em-dash reveals); decoration that fills space (ghost text, crosses, eyebrow tags); self-referential cleverness.

### Hero (Hero.tsx)
- "BHAVITH / Parna" in offset-outline Playfair with orange stroke echo, role "Biomedical Engineer". Not copy-AI, but the echo-outline display type is repeated on EVERY page title (About, Library, Workshop, Contact, project h1) and reads as a template.

### About (About.tsx)
- Lead: "I'm Bhavith, a fourth-year biomedical engineering student in Hyderabad. I build things that sit between *people and machines*: a drone you steer with brain signals, a rehab game for kids with cerebral palsy. It started with Lego. *It never really stopped.*" Tells: "things that sit between X and Y" is stock; "It started with X. It never really stopped." is the classic callback closer; italic emphasis on the two punchlines. The two examples (drone, rehab) are the only good part: specific.
- "The concept of Bhavith" with a dictionary entry: "Bhavith (noun): a state of restless building, characterized by an inability to leave a working thing alone. Triggered by brain signals, loose wires and unsolved problems. Usually found between a breadboard and a deadline, reading EEG at an hour that should not exist. The condition is incredibly persistent and can only be managed with coffee." Tells: the mock-definition format is a genre cliche; "triggered by A, B and C" triad; "between a breadboard and a deadline"; "at an hour that should not exist"; "incredibly persistent" is filler; coffee joke. Reads like a model writing "witty personal bio".
- Opening note: "Biomedical engineer, Hyderabad" (fine, plain), plus giant ghost "BHAVITH" behind and "About me" in echo type, a halftone portrait, registration crosses (`ab-cross`).
- Heading "Biomedical / Engineer" repeated a third time under a ghost heading already saying it.
- Spec list: "Studies / Class of / Based / Status: Open to opportunities". A key-value fact grid; "Open to opportunities" is a LinkedIn phrase.
- Hobby rows (HOBBIES) are the heaviest tell: each is a name + a cute quip, six in a list with per-row animation ("simmer", "bounce", "beat", "flicker", "drive", "jitter"):
  - "Cooking: edible. usually."
  - "Basketball: pick-up games, questionable ankles"
  - "Making playlists: nobody asked. everybody gets one."
  - "Horror films: 2am, the scarier the better"
  - "Driving around: no destination, good playlist"
  - "Too much coffee: № 3 is a lifestyle"
  Tells: six lowercase quips of identical shape; self-deprecating-cute register; "№ 3 is a lifestyle"; "nobody asked" jokes. The room reuses these verbatim (manifest.ts notes, Lego, mug, basketball, speaker), so the same quips repeat in two places.
- Link block: four large hover-fill rows (CV, GitHub, LinkedIn, Email) each with an arrow icon: icon-row pattern, and CV is dead.
- Six-photo sideways reel of build photos: this is actually his best content (real photos), but it is presented as decorative parallax with no captions or project names.
- Alt text is good and specific.

### Contact (Contact.tsx)
- Eyebrow: "AIR MAIL · HYD → ANYWHERE" (cute-travel stock).
- Headline: "Send me / a letter." with echo type.
- Note: "Open to collaborations, research, and interesting problems. If it sits at the edge of engineering and human health, I want to hear about it." Tells: triad "collaborations, research, and interesting problems"; "interesting problems"; "at the edge of X and Y"; the inviting-solicitation tone of every portfolio ("let's build something together" family).
- Detail rail: Email / Based / GitHub / LinkedIn in uppercase mono with live Hyderabad clock (the clock is a nice real touch), "Download CV ↓" (dead).
- Envelope skeuomorph: stamp "HYD INDIA · 2026", postmark "AFTER DARK · AFTER DARK ·", "click to open", "Dear Bhavith,", placeholder "write anything — a project, a question, a song I should hear…" (triad again, em dash), buttons "never mind" and "Send it ✈", sent note "off it goes. I usually reply after dark." Tells: every surface has a themed micro-caption; "after dark" appears three times (postmark, sent note, concept line "an hour that should not exist"), so the conceit is forced. It still only does mailto, so "Send it" opens the mail app: promises more than it does.
- Footer: "Bhavith Parna / © 2026 · Hyderabad, India" repeats the details above it; the nav also has a "Get in touch →" CTA.

### Library (Library.tsx)
- "The Library" echo title; note "Browse the shelves. Every book opens a chapter." (generic metaphor narration; and it is false: books open to empty pages).
- Shelf labels "Selected work" and "Beyond the lab" ("Beyond the lab" is stock portfolio language; also on /stare: "Beyond the Lab — Something to Stare At").
- "Full catalogue →" link goes to /projects (will break).
- Spine strings: "Something to Stare At / A Cool Animation", "Basketball / Pick-up Games", "Reading / The Nightstand", "Luca / The Good Boy", "Horror / After Dark", "Recipes / The Kitchen", flat books "Coffee", "Food". Each hobby needlessly gets a book. Several have no page ("Books without an href are chapters that don't exist yet: they drop you in the backrooms"), and the pointer note "this one opens." Metaphor as a navigation system in which half the books are jokes.
- Design: ten cloth bindings in a six-colour palette, foil titles, ember lamp, GSAP drop-in. Good craft but the books carry no more info than a spine title, so it is a card grid dressed as a shelf.

### Workshop (page.tsx, ProjectPosters.tsx)
- Title "The Workshop" echo type; poster counter "03 / 10"; "Vol. II"; ferrofluid in terra/teal/mustard "ink churning under the paper" with multiply blend. Generated typographic paper posters with no photos (file comment: "posters are generated typographic paper cards (no photos)"). Purely an effect: an impressive WebGL carousel of ten titles and numbers, no information. This is the poster child of "high visual effort, zero content".
- "The Workshop" naming duplicates what the room calls the workbench, and projects are named "catalogue", "volume", "bound with", "chapters", "shelf", "workshop", "darkroom", "ink": four metaphors stacked.

### Cross-cutting
- Mood-copy in lowercase quips; em dashes in project copy ("— quantifying the barrier integrity...", "— making it highly engaging...") with that "bridging X and Y" register: "bridging neurological signals and physical hardware control", "Advanced Visual Neuroinformatics research", "Architected a scalable Python-based ML pipeline", "high-fidelity brainwaves", "Real-time cognitive performance tracking and data visualization". These are resume-bullet puffery with no numbers.
- ZeroRisk summary: "keeping the people using it one step ahead of trouble." Emergency Dashboard: "status at a glance, the right numbers big, nothing in the way when seconds matter." Pure filler (no real facts behind them).
- Tag clouds: every project ends with tag lists ("Python, OpenBCI, LSL, PsychoPy, EEG, Machine Learning"). In the room these become "Made with A, B and C." (fine, but still the skill list).
- Excuses on project pages ("I got lazy again", "the intern (me)") are cutesy self-deprecation standing in for content.
- Visual repetition: echo-outline Playfair, registration crosses, ember glow, "dock" ruled bar with cross marks, grain. Consistent, but identical gestures on five pages feel like a theme.

What is NOT an AI tell and should stay: the real photos, the live Hyderabad clock, the Luca wall, the specific first sentence about the drone and the rehab game, "Lego".

## 3. Replacing Workshop: options

Constraint from owner memory: no subtext lines, no panels, no AI-looking fonts. Anything must be mostly real artifacts, not copy. The biggest blocker for every option is the questionnaire: his answers do not exist. Without them the site can only show what he already has: photos (7), project summaries, and what he can generate fast (screens, traces).

### A. Signal (live traces page) - rank 1
A single full-screen page: a scrolling EEG trace (multi-channel) that visitors can poke. Controls: toggle eyes open/closed (alpha at 8-12 Hz appears), SSVEP stimulus flicker at 8/10/12 Hz shown beside the spectrum with the peak rising in an FFT plot, an mVEP epoch average that builds as you "blink" trials, and an ECG strip (PQRST) with heart-rate slider. Each trace is labelled with the project it belongs to and links to the in-room sheet.
- Needs from him: one real recording or screenshot of his EEG/SSVEP (even a 10 s CSV from OpenBCI Cyton) for authenticity; otherwise synthetic and must be labelled "synthetic". Channel count, sample rate (Cyton is 250 Hz, 8 ch: real fact about the hardware), the filter chain he uses (bandpass, notch 50 Hz India). I can build a faithful synthetic version from textbook values.
- Do we have it: partly. Hardware names and signal types exist (OpenBCI Cyton, LSL, SSVEP, mVEP, PsychoPy). No data, no filter settings.
- Room link: strongest. The monitor prop is already "Monitor, EEG traces" and the ECG print on the wall (if baked) is a natural entry; the CRT/TV is horror. A click on the monitor opens /signal fed to the same canvas. It also shows web skill, which was a stated goal (plan 1: "showcases my website skills").
- Effort: medium. Canvas 2D + Web Audio-free; 2 to 3 days for polished, 1 for a good first version. No new dependencies needed.
- Risk: synthetic data posing as real work. Mitigation: label, and swap in real CSV when he has it.

### B. Build log / field notes (timeline of builds) - rank 2
A plain chronological page, newest first, one entry per project in his voice: date, a photo, 2 to 4 sentences of what happened, one real detail (the thing that broke). Replaces the empty /projects/[slug] pages and the Library as the home for project detail. Could be one page with anchors, no dedicated card UI.
- Needs from him: the questionnaire answers (even 2 lines per project: the hard part, what he built himself), photos. Photos he already has cover 5 of 11.
- Do we have it: summaries, dates, 7 photos. Voice and specifics missing.
- Room link: the lab notebook can physically be on the desk (open book on the bench); the bookshelf books fall open into entries (already planned in direction 2). Replaces the "excuse" pages.
- Effort: low to build (1 day), high on his side (writing). It is the content that actually fixes the site. Recommend building the shell now and filling as he answers.

### C. Teardown of one device (interactive) - rank 3
Pick the TEER instrument (most "real engineering"): a scroll-through exploded view with hotspots: electrode, analog front-end, ADC, MCU, serial to TeerBench, with the schematic block diagram and one measured plot. Could pair with TeerBench screenshot.
- Needs: photos of the device (K3 open), block diagram, BOM, measured values (noise floor, range, calibration against reference resistor). We have none of this.
- Room link: the TEER instrument and the laptop (TeerBench) are already props on the bench.
- Effort: high (3D or illustrated exploded view), and totally content-blocked. Do as a later single showpiece once data exists.

### D. Now page - rank 4
"Now": what he is working on this month (BCI drone, signal-processing research, final-year work), what he is reading/building, and where. One short, dated page.
- Needs: five lines from him, updated occasionally; photos optional.
- Have: current activities (BCI drone and SP research are "Present"), status "open to opportunities".
- Room link: the wall calendar or clock; the timer on the desk. Low.
- Effort: very low (0.5 day). Gives a reason to return, but a stale "now" page looks worse than none; only do it if he will update it. Could be merged into B as the top entry.

### E. Research / writing page - rank 5
A short list of write-ups: what SSVEP vs mVEP is in plain words, how Cyton + LSL + PsychoPy line up, TEER explained. Real educational value; strong with recruiters in neurotech.
- Needs: him writing, or posters/papers (none exist; no paper known). 
- Effort: high on his side, low to build. Reads as AI if not in his voice. Best as 2 to 3 short pieces inside B rather than a page of its own.

### F. Timeline of builds only (CV as scroll) - rank 6
A horizontal/vertical timeline 2023 SIH, 2025 IITH, Smart helmet, 2026 BCI, with awards. Data exists fully (dates, awards). Reads like a resume as a graphic; least distinctive, and overlaps B. Cheap (1 day). Fold into B as the spine of the page rather than its own destination.

### Ranking and recommendation
1. Signal (A), because it is the one thing nobody else's portfolio has, it is rooted in what he actually does (EEG, ECG, SSVEP), reuses the monitor prop, shows web skill, and can be built mostly from public knowledge today.
2. Build log (B), fused with the timeline (F) and the Now entry (D) as its top line. This is the necessary content fix: it makes /projects/[slug] stop being an apology. Name it e.g. "/builds". Needs his answers.
3. Teardown (C), later, one device, once photos and numbers exist.
4. Writing (E): only if he wants to write; slot into B.

Practical plan: ship A + B together. B replaces the 11 empty pages with real entries (start with the 3 projects that have photos: BCI drone, smart helmet, reaction timer), and delete the excuses array.

## 4. Navigation after removing Workshop

### Every link to /projects (grep, site/)
- components/DockNav.tsx:36 `{ id: "workshop", href: "/projects", label: "Workshop" }` (and :73 tone guess `pathname.startsWith("/projects")`, comment :21).
- components/sections/Library.tsx:444 `<Link href="/projects" className="lb-plank-link">Full catalogue</Link>`.
- components/sections/Library.tsx:454 each book `href={`/projects/${p.slug}`}`.
- app/projects/[slug]/page.tsx:31 BackLink to "/projects"; :60 companion link.
- app/projects/page.tsx:90 `router.push(`/projects/${slug}`)`.
- lib/room/site.ts:28 `projectUrl(slug)` -> /projects/<slug>; used by lib/room/reading/content.ts:77 and :174 ("The full page" link in every project sheet).
- lib/room/manifest.ts / Chrome.tsx:22 NAV `["workshop","Workshop"]` and tour.ts:57-61 frame 'workshop' ("The workbench", "Everything on this desk is something I built, and clicking one opens its project").
- next.config.ts:13 comment only. app/projects/layout.tsx viewport color. globals.css:679 to ~806 Workshop and project-detail styles. app/layout.tsx:15 comment.
- Plan docs: plan.md:151, 474, 565; DECISIONS.md; code-review-1.md; mention only.

The room's zone type `Zone = 'home'|'about'|'library'|'workshop'|'contact'` (manifest.ts:11-13) is used by the camera frames and Chrome's top nav; "workshop" there is the workbench camera zone, not the /projects page. Do not delete the zone; rename its label.

### Recommended nav
Web dock (DockNav ITEMS): Home | About | Library | Signal (or Builds) | Contact. i.e. replace the Workshop slot in place with the new page, which keeps five items so the mobile layout (five tap-targets edge to edge) stays unchanged. Keep "The room" link and drop the extra "Get in touch" CTA (it is a duplicate of Contact and reads as sales copy).
Room top bar (Chrome.tsx NAV): ["home","Home"], ["about","About"], ["library","Library"], ["workshop", "Bench"], ["contact","Contact"]. The bench zone camera and the project props stay. Rename the label to match what is behind it, not the deleted page.

### The workbench
Keep the physical bench and every prop; they are the best part of the room and the in-room sheets are fed by lib/projects.ts, not by /projects. What changes is where their "The full page" link goes:
- Change `projectUrl()` in site.ts (single place) to the new page, e.g. `/builds#<slug>` (or drop the link for projects with no write-up yet, so no one lands on a blank page).
- Specific props can deep-link to Signal: monitor (EEG traces) and eeg_headset -> /signal.
- Update tour.ts 'workbench' text: "Everything on this desk is something I built." (drop ", and clicking one opens its project" only if the link target changes).
- Library: remove the "Full catalogue" link (or point it at /builds). Books point to `/builds#slug`.

### Redirects and files to remove
- Add redirects in next.config.ts: `/projects` -> `/builds` (or `/home`), `/projects/:slug` -> `/builds#:slug` (permanent), so old shared links do not 404.
- Delete: app/projects/page.tsx, components/ProjectPosters.tsx, components/Ferrofluid.tsx (check no other use), the Workshop CSS in globals.css (~679-806 plus project-detail), app/projects/layout.tsx. Keep `lib/projects.ts` (source for the room and Library; its `shelveProjects`, `companionOf` stay used).
- Check `data-dock-tone="light"` pages: only Workshop and project pages used cream; once gone, the tone guess at DockNav:73 can be removed.

## 5. Order of work I would suggest (not done)
1. Owner answers a trimmed 3-question version per project (hardest part, what he built, one number) plus 5 photos. The 67-question form is the blocker.
2. Delete Workshop + redirects; point Library and room links at the new page.
3. Build /builds with the three photo-backed projects fully written, others as short real entries; remove the `excuses` array.
4. Build /signal with clearly-labelled synthetic traces; swap in a real recording when available.
5. Rewrite About and Contact: keep the first sentence about the drone and the rehab game, cut the definition and hobby quips down to the two or three he actually wants (Luca, basketball), put the real photos with captions, write Contact as a plain two-line note with the address and a working CV. Make the CV PDF exist or remove the button.
