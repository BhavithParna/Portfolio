# The Room — build plan and handover

**Project:** rebuild Bhavith Parna's portfolio as one cozy, explorable 3D room at dusk.
**Written:** 2026-11-17, for handover to a Fable orchestrator that will command Opus, Sonnet and Haiku subagents.
**Repo:** `/home/bhavith/Documents/port/Portfolio` (GitHub `BhavithParna/Portfolio`, branch `main`, deployed on Netlify at `bhavithparna.netlify.app`).

Read sections 0 to 5 before spawning anything. Sections 6 to 9 are the work. Section 10 onward is reference.

---

## 0. How to use this document (orchestrator)

1. You are the orchestrator. You plan, brief, gate, integrate and report. You do not model, bake or write feature code yourself except to unblock.
2. The owner (Bhavith) has explicitly agreed to subagents on mixed models for this project. That agreement covers this plan only.
3. Work phase by phase. Each phase ends at a **gate**. Gates A, B and F need the owner's eyes. Do not pass an owner gate on your own judgement.
4. Keep three files current in `plan/` (create them at kickoff):
   - `plan/STATE.md`: task ID, status, agent, artifact path, judge result. Update after every task.
   - `plan/DECISIONS.md`: every decision with date, who decided, and why.
   - `plan/reviews/`: one file per review or QA pass, unedited findings.
5. Every subagent brief uses the template in section 5.4. A brief is the only context a fresh agent has.
6. The maker never checks their own work. Section 5.3 says who checks what.
7. If a judge fails three rounds, stop that task and report the failing output to the owner. Never change a judge, a target or the data to make a check pass.
8. Before any code that touches Next.js, read the relevant guide in `node_modules/next/dist/docs/` (`01-app`, `03-architecture`). `AGENTS.md` requires it: this is Next 16.2.5 and differs from older versions.
9. Do not commit or push unless the owner has said so. See kickoff item K2.

---

## 1. The request, verbatim

The owner's words are the reference for every later check. Do not paraphrase them into requirements.

> "right now as the portfolio stands i feel as though this is very bland and just generic although theres cool touches to it its nothing that really stands out i came across this website called https://felixrieseberg.com/ and i just love how it is its like a little environment withthin a webpage and it looks stunning and wants me to just explore more and its just amazing i love it i also want my website to be something similar [...] i wanna do something like that high quality and high detail but really cool and gets my projects across and showcases my website skills"

> "i want a cozy enviroment"

> "go, dusk and lived-in messy and create an extensive plan [...] i just need really good utcomes"

### Ambition rewrite (method from the `ambition-calibrator` skill at `~/.claude/skills/ambition-calibrator/SKILL.md`)

- **Goal ladder**
  1. Base task: a portfolio that is a small 3D environment in the page.
  2. Direct result: visitors explore it, and in doing so meet his projects and see his web skill.
  3. Outcome: a recruiter, lab or collaborator remembers him and contacts him. Observable only through contact volume, which is not instrumented. Missing prerequisite, listed in section 12.
- **Raw inputs:** the repo and its change log (`CONTEXT.md`, 1,213 lines), `lib/projects.ts`, the owner's photos, Felix's shipped scripts and build post, the owner's recorded taste (section 3).
- **Methods:** greybox before detail, one fixed camera, path-traced light baked into textures, one module per prop, a benchmark harness, pixel-diff regression, maker and checker separated.
- **Lenses and the check each runs:** section 5.5.
- **Target:** section 4.6 (all `proposed`; the owner stated none).
- **Outside judges:** section 5.3.
- **Out of scope and follow-ups:** section 12.
- **Cost and side effects:** section 11.

---

## 2. Why this is being done

`CONTEXT.md` records about ten full re-skins since June 2026: scrapbook, print poster, night sky, black-and-white file, navy GSAP, plus five intros and five navigation designs. Each section became its own concept, so the site reads as a set of effects. The owner's word for it is "generic".

The reference site works for the opposite reason. It is one place, and the content is the objects in that place. The plan therefore fixes **one concept** first and makes every later decision serve it. The main risk to this project is the same churn repeating. Gates A and B exist to stop it: nothing detailed is built until a cheap still is approved.

---

## 3. The concept (decided)

**His room at dusk, lived-in and messy. The workbench is one corner of it.**

Decided by the owner on 2026-11-17: cozy, dusk (not night), lived-in messy (not tidy).

### 3.1 Look

- **Light:** one amber desk lamp and the glow of screens, against a dusk sky in the window. Warm walnut and amber objects on a night-navy room. This pairing was approved for the Library on 2026-11-17.
- **Sky:** the Hero's own photo, `public/images/hero-bg.jpg` (Ivan Levy, Unsplash, handle `@ilevyv`). The credit must stay visible somewhere in the room UI.
- **Camera:** a three-quarter view of a room corner, as if from the bed or the doorway. Not a head-on desk in front of a window.
- **Mess:** cables, breadboards, a solder spool, sticky notes, a hoodie on the chair, cup rings. Mess is set dressing with intent, not noise: section 5.5 lens 1 tests it.

### 3.2 Palette and type (already the site's language; keep it)

| Token | Value |
|---|---|
| Night navy | `#0e2238` (browser theme colour `#0b1a2c`) |
| Cream | `#f4ecd8` |
| Ember | `#e8763f` |
| Display | Playfair Display, with the offset outline echo |
| Labels | JetBrains Mono, small caps |
| Body | EB Garamond |

Fonts load from a `<link>` in `app/layout.tsx`. A CSS `@import` for Google Fonts is silently dropped by the bundler.

### 3.3 The owner's taste, from memory and the change log

Treat these as constraints on every overlay, panel and prop.

- **Rejected:** hand-drawn icons and mascot characters; handwriting display type; name badges, pill tags, eyebrow labels and stacks of sub-headings; pale typewriter body text; an all-navy scene ("too much blue... ugly"); childish gags (the mug-spill and meteor iterations).
- **Liked:** typography first; paper artefacts; few elements with large readable copy; GSAP motion; hairline rules and + registration marks; a top bar of mono caps links.
- **How he judges:** from a full-window desktop screenshot at about 2000×1125. Check that size as well as 1440×900. He reacts to what he sees, so show stills early and expect iteration.
- **One viewport:** scenes other than About are expected to fit one desktop viewport with no scroll.

### 3.4 Not a copy

The room must not be describable as "Felix's site but mine". Do not reuse his mechanics or wording:

- No VHS tapes that play on a TV as the project mechanic.
- No rainy neon city, no Berlin skyline.
- No "HI-FI / LO-FI" labels. Use "Room" and "Pages".
- No CRT loading screen with his wording.

What is his alone is the idea of content as objects in one baked scene. That idea is fair to learn from, and section 10 records how he executed it.

### 3.5 Object inventory

Every project is a real thing he built, so it is modelled as itself. `lib/projects.ts` is the single source for project text.

| # | Object | Carries | Reference available | Interaction |
|---|---|---|---|---|
| 1 | EEG headset hung on the monitor, small quadcopter on the shelf | `bci-drone-controller` | `public/images/about/bci-headset.webp` | Opens the project |
| 2 | Main monitor showing slow EEG traces | `applied-signal-processing-bci` | none | Opens the project. No flashing above 3 Hz |
| 3 | Wearable rehab controller, award certificate pinned above | `gamified-rehab-cerebral-palsy` | none: ask owner | Opens the project |
| 4 | Benchtop TEER box with electrodes and a well plate | `iith-teer-device` | none: ask owner | Opens the project |
| 5 | Laptop running the TeerBench GUI, beside object 4 | `teerbench` (companion of 4) | none: ask owner for a screenshot | Opens the project |
| 6 | Helmet on a hook | `smart-helmet` | `public/images/about/smart-helmet.webp` | Opens the project |
| 7 | Reaction timer on the desk | `visual-reaction-timer` | `public/images/about/reaction-timer.webp` | Playable: press when the LED lights, shows your time |
| 8 | Raspberry Pi and camera rig beside a potted plant, SIH lanyard | `hydro-plantation-geotagging` | none | Opens the project |
| 9 | Phone leaning on a stand | `zerorisk` | none | Opens the project. Content is a placeholder |
| 10 | Small second screen on the wall | `emergency-dashboard` | none | Opens the project. Content is a placeholder |
| 11 | Locked drawer with a CLASSIFIED strip | `brainengine` | n/a | Rattles, stays locked |
| 12 | Bookshelf | Library (quote books, existing `Library.tsx` data) | existing | Pull a book, read the quote |
| 13 | Small TV | Horror at 2am | existing `LiminalSpace.tsx`, `ScreamGate.tsx` | Renders the existing liminal scene into the screen |
| 14 | Speaker | Playlists | owner to supply a playlist link | Toggles ambient loop; link out |
| 15 | Half-built Lego set | About (how it started) | none | Small idle or click animation |
| 16 | Coffee mug, the fourth | About | none | Steam; click count |
| 17 | Luca's bed and lead, pinboard of his photos | `/luca` | `public/images/luca/{t,f}/` (175 photos) | Opens the existing photo wall |
| 18 | Basketball in the corner | About | none | Nudge and settle |
| 19 | Envelope on the desk | Contact | existing `Contact.tsx` envelope | Opens the compose flow |
| 20 | Printed CV on a clipboard | CV download | **PDF missing** | Downloads the CV |
| 21 | Framed photo | About | `public/images/about-photo.jpg`, `portrait-cut.webp` | Opens About |
| 22 | Desk lamp | n/a | n/a | Switches the room's light state |
| 23 | Window | Sky; `/stare` | `public/images/hero-bg.jpg` | Parallax; optional link to `/stare` |
| 24 | Wall clock | Real time in Hyderabad (IST) | n/a | Live |
| 25 | Set dressing: breadboards, multimeter, solder, cables, sticky notes, hoodie | none | `breadboard-lcd.webp`, `sensor-breadboard.webp`, six JPEGs in `images/` | None |

No dog model. A modelled animal is the likeliest thing here to look wrong, and the owner dislikes characters. Luca is present through his things and his photographs.

---

## 4. Architecture (decided unless a gate overturns it)

### 4.1 Progressive enhancement

- The server keeps rendering today's site. That is the **Pages** view: it is the text version, the no-WebGL fallback, the SEO surface and the reduced-motion experience. Nothing existing is deleted.
- On `/`, a client-only **Room** mounts over the stage when the device can run it. Load it with `next/dynamic` and `ssr: false` so none of its code is in the Pages bundle.
- A visible switch moves between Room and Pages. Persist the choice in `localStorage` under `bp.view`, wrapped in try/catch.
- `/projects/[slug]`, `/projects`, `/luca`, `/stare`, `/mirror` stay as real routes. A room object opens an in-room panel fed from `lib/projects.ts`, with a link to the full page.
- The top bar (`components/DockNav.tsx`, items Home, About, Library, Workshop, Contact) stays. In Room view its links move the camera to the matching zone instead of swapping scenes.
- `components/DuskIntro.tsx` plays only in Pages view. In Room view the loader replaces it (4.4).

### 4.2 Current code the room must fit into

| File | What it is |
|---|---|
| `app/layout.tsx` | Root layout: fonts, `DuskIntro`, `AnimatedBackground`, `DockNav` |
| `app/page.tsx` | Client stage; swaps `Hero`, `About`, `Library`, `Contact` by scene |
| `lib/sceneStore.ts` | Tiny `useSyncExternalStore` scene store (`home`, `about`, `library`, `contact`) |
| `lib/projects.ts` | 11 projects, `shelveProjects()`, companion model |
| `components/sections/*.tsx` + `.css` | The four scenes |
| `components/LiminalSpace.tsx`, `ScreamGate.tsx`, `LucaWall.tsx`, `Balatro.tsx` | Reusable set pieces |
| `components/LiquidEther.tsx`, `FaultyTerminal.tsx`, `Ferrofluid.tsx` | Mostly unused; see known issues in 4.7 |
| `netlify.toml` | Build `npm run build`, `NODE_VERSION = "20"`, `@netlify/plugin-nextjs` |

Dependencies already installed: `three ^0.185.1`, `@types/three`, `gsap ^3.15.1`, `@gsap/react`, `framer-motion ^12`, `ogl`, `@mediapipe/tasks-vision`, `lucide-react`, Tailwind 4. No new runtime dependency is needed: `GLTFLoader`, the meshopt decoder, `EffectComposer` and `OrbitControls` ship in `three/addons`.

### 4.3 Proposed layout of new files

```
room-src/                 Blender Python sources (committed). .blend and renders are gitignored.
  lib/                    common.py, materials.py, bake.py, export.py, checks.py
  props/<name>.py         one script per prop; each builds, checks and exports itself
  room.py  camera.py  build.py
  ref/                    reference photos and dimension notes per prop
public/room/              shipped assets
  gl/*.glb                geometry, meshopt-compressed
  bake/*.avif (+ .jpg)    light maps per atlas and light state
  tex/  audio/  still.avif
components/room/
  Room.tsx                client mount, capability gate, view switch
  engine/                 renderer, camera frames, loader, picking, light states, quality tiers
  props/<name>/index.ts   one module per interactive prop
  panels/                 DOM overlays (project panel, credits, options)
lib/room/manifest.ts      object ↔ content ↔ camera-frame mapping; single source
scripts/room/             bench, capture, pixel-diff, budget check, licence check
plan/                     this file, STATE.md, DECISIONS.md, reviews/, reference/
```

### 4.4 Engine decisions

- **Plain three.js, no React Three Fiber.** One imperative engine inside one client component. The reference does the same, and it keeps the frame loop out of React.
- **One canvas per mount.** Create the canvas in the effect and remove it in cleanup. React StrictMode double-mounts in dev, and a reused canvas hands back a lost WebGL context. This exact bug hit `ProjectPosters.tsx` in July.
- **Prop module contract.** Every interactive prop exports `create(ctx)` returning `{ mount(), frame(dt), pointer(e), focus(), blur(), dispose() }`. Modules never touch each other; they talk through `ctx` events.
- **Light is baked.** Cycles path-traces the room; the result is stored in light-map atlases on a second UV channel. Two light states to start: lamp on, lamp off. The lamp-off maps load on first hover of the lamp. Only moving things (screens, LEDs, the reaction timer, steam) are lit live.
- **Camera.** Constrained orbit with damping and no pan, plus a named camera frame per focusable object in `lib/room/manifest.ts`. The camera leans a little with the cursor.
- **Colour.** AgX tone mapping, sRGB output, a light bloom pass.
- **Geometry.** glTF binary, meshopt-compressed. Static meshes sharing a material are merged at load to cut draw calls.
- **Loader.** A still rendered in Blender from the exact home camera (`public/room/still.avif`) shows immediately. Progress is drawn in the room's own language. The room fades in over the identical picture, then waits for one click, which also unlocks audio.
- **Capability gate.** Send the visitor to Pages when any of these hold: no WebGL2; `failIfMajorPerformanceCaveat` fails; the renderer string matches `swiftshader|llvmpipe|softpipe|lavapipe|software|basic render`; `prefers-reduced-motion`. Query flags: `?room=1` forces Room, `?plain=1` forces Pages, `?bench=1` runs the benchmark.
- **Quality tiers.** Full, Auto, Smooth. Auto lowers the pixel-ratio cap when frames drag and never raises it again in that session.
- **Phones.** Version 1: phones get the still and the Pages view, with an "enter the room" button. A portrait camera frame and touch controls are task T-710, after the desktop room is solid.
- **Sound.** Off until the entry click. Every sound is synthesized or CC0. No licensed music or film footage ships; the repo already follows this rule.

### 4.5 Accessibility

- Every interactive object has a keyboard path: Tab cycles focusable objects in a sensible order, Enter opens, Esc returns.
- Every object has a DOM equivalent with a real name, so a screen reader meets a list of links, not a canvas.
- Reduced motion routes to Pages.
- Nothing flashes faster than 3 Hz. This matters for the EEG and SSVEP props, whose real-world stimuli flicker.
- Sound has a visible switch and starts off.

### 4.6 Targets (all `proposed`; report the number actually achieved)

| Measure | Acceptance | Stretch | Reference (Felix, measured 2026-11-17) |
|---|---|---|---|
| Bytes before the room is interactive | ≤ 8 MB | ≤ 4 MB | 11.4 MB (`LOAD_BYTES` in his `boot.js`) |
| Total bytes in a full session | ≤ 20 MB | ≤ 12 MB | about 30 MB, 292 requests |
| Still image visible | ≤ 1.5 s | ≤ 1.0 s | n/a |
| Frame rate, owner's laptop at 1080p | 60 fps median, p95 frame ≤ 20 ms | same at 1440p | n/a |
| Draw calls at the home view | ≤ 150 | ≤ 80 | about 650 before he merged meshes |
| Room code in the Pages bundle | 0 bytes | 0 bytes | n/a |
| Stranger finds a project and contact | ≤ 30 s | ≤ 15 s | n/a |

### 4.7 Environment facts (checked 2026-11-17)

- **Machine:** 14 cores, 15 GB RAM (10 GB in use at the time), NVIDIA RTX 3050 Laptop, **4 GB VRAM**.
- **Blender:** `/usr/bin/blender`, 5.2.2 LTS. A Flatpak 5.1 also exists; use `/usr/bin/blender`. Run it headless: `blender -b -P script.py`. Blender 5.x Python differs from older documentation, so verify any API against the installed build before relying on it.
- **Blender MCP:** configured, but **not connected** when checked ("Could not connect to Blender"). It needs Blender open with the addon enabled. Headless scripting does not need it. Use the MCP only for live looks the owner wants to watch.
- **Node:** v22.22.2 locally; Netlify builds on 20.
- **Dev server:** run the portfolio on port **3123** (`npx next dev -p 3123`). Port 3000 may belong to another project (`~/applix-site-redesign`). Check `readlink /proc/<pid>/cwd` before trusting a port, and never kill 3000.
- **Never `pkill -f "next dev"`.** It kills the agent's own shell. Free a port with `fuser -k 3123/tcp`.
- **Turbopack stale cache.** After many hot reloads the dev server can serve old CSS or a broken WebGL state. Fix: `fuser -k 3123/tcp && rm -rf .next`, restart. Rule out a real bug first; the July "cache" diagnosis was wrong once.
- **Headless capture:** install `playwright-core` in the scratchpad, never in the repo. Launch `/usr/bin/google-chrome` with `--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader`. Headless Chrome cannot reach Google Fonts; route `fonts.(googleapis|gstatic).com` through `curl` with `page.route`. Screenshots lag the compositor by 0.5 to 1 s under SwiftShader, so mid-animation frames are approximate. Software rendering gives about 5 fps, so **headless numbers are not performance numbers**; real frame rates come from the owner's GPU.
- **Working tree:** 23 modified and 5 untracked paths, uncommitted, as of 2026-11-17. See K2.
- **Open issues inherited:** `/bhavith-parna-cv.pdf` is linked from About and Contact and does not exist. A GitHub token pasted in chat on 2026-06-28 was never revoked. `components/LiquidEther.tsx` had type errors because its `// @ts-nocheck` sits after `"use client"`; whether `next build` passes today is unknown and is task T-002.

---

## 5. How the work is run

### 5.1 Models and what each is for

| Model | Agent `model` value | Use it for | Do not use it for |
|---|---|---|---|
| Fable 5.2 | `fable` | Orchestration; art direction; reading renders against the concept; cross-cutting integration; the final call at gates before the owner | Bulk modelling, routine code |
| Opus 5.5 | `opus` | The engine; the bake and export pipeline; shaders; performance work; hero props with hard geometry; adversarial QA | Mechanical conversion, inventories |
| Sonnet 5.5 | `sonnet` | One prop script from a written spec; one prop module; panels; tests; accessibility fixes; content drafting from owner answers | Architecture decisions |
| Haiku 5.5 | `haiku` | Inventories, file conversion, running a benchmark and collating numbers, licence ledger checks, link checks, screenshot capture | Anything needing judgement |

Rule of thumb: the cheaper model does the task when a written spec plus a mechanical judge fully define "done". Move up a tier when the task needs a decision the spec cannot make.

### 5.2 Limits on parallelism

- **One Cycles job at a time.** 4 GB of VRAM cannot hold two bakes. All bakes and reference renders go through one queue guarded by a lock: `flock /tmp/room-gpu.lock blender -b ...`. Modelling and export on CPU may run in parallel.
- **At most three headless Blender processes at once**, given 15 GB of RAM.
- **One dev server**, on 3123. Agents that need the running site share it; agents that edit code in parallel work in separate git worktrees (`isolation: "worktree"`) and merge through the orchestrator.
- **A workflow run stays under 10 agents** unless the owner raises the limit. Load the `workflow-authoring` skill before writing a Workflow script.
- Props are independent of each other, so prop work is the place to go wide. Engine work is not.

### 5.3 Judges: who checks what

| Work | Judge (in order of preference) |
|---|---|
| Prop script | Exits 0 headless; `room-src/lib/checks.py` passes (real-world size within 10% of the spec, triangle count within budget, no flipped normals, UV2 present and non-overlapping, origin and scale applied); then a fresh-context reviewer compares four turntable renders against the reference photo and the spec |
| Bake | Texel check script (share of black or NaN texels below threshold; no light leaks on a seam test); browser screenshot against the Cycles render from the same camera, SSIM ≥ 0.90 `proposed` |
| Engine and module code | `npx tsc --noEmit`, `npm run lint`, `npm run build`, a Playwright smoke run with zero console errors; then `code-review` by a different model than the author |
| Performance | `scripts/room/bench` numbers against 4.6, taken on the owner's GPU, not headless |
| A speed or size change | Pixel diff of screenshots from the fixed camera frames before and after; any visible change is a failure unless intended |
| Content | Facts reconciled against `lib/projects.ts` and the owner's answers; then the owner |
| Look and feel | No deterministic judge. A fresh-context Fable review against section 3, then the owner at the gate. Record as `UNVERIFIED` until the owner signs |

A reviewer receives the output and the requirement only, never the maker's reasoning. Use a different model from the maker where possible.

### 5.4 Subagent brief template

```
GOAL: <one sentence: what exists when you are done>
WHY: <what this unblocks, so you can make sensible small calls>
READ FIRST: plan/plan.md sections <n>; <exact file paths>
INPUTS: <reference photos, spec, upstream artifacts with paths>
DO: <the task, narrow>
DO NOT: <scope fence: files and systems you must not touch>
SKILLS TO LOAD: <names>
CONSTRAINTS: <budgets, taste rules from 3.3, environment rules from 4.7>
DONE WHEN: <the exact judge command and the result it must print>
RETURN: <paths written; the judge output unedited; what you could not verify>
```

Tell every agent to return raw judge output, not a summary of it, and to list what it did not verify.

### 5.5 Lenses (procedures, not voices)

Run each at the phase named. Each ends in a specific change or a written reason none was needed.

1. **Environment artist: silhouette test.** Render the scene flat grey with no textures. A reviewer who has not seen the inventory names every object. Any object not named is reshaped or cut. Run at gate A and after each prop wave.
2. **Lighting: value check.** Convert the home render to greyscale and blur it. The eye must land on the bench first, then the window. Run at gates A and C.
3. **Performance engineer: budget ledger.** `scripts/room/budget` lists bytes per file against 4.6 on every merge. Anything over budget blocks the merge.
4. **Editor: the thirty-second test.** Someone who has never seen the site is asked to find a named project and the contact route, timed. Run at gates B and F with a real person, arranged by the owner.
5. **Skeptic: the clone test.** A fresh-context reviewer is shown the reference captures in `plan/reference/` and ours, and lists every shared idea. Anything on the list beyond "objects in a baked room" is changed. Run at gates A and F.

### 5.6 Skills and tools to use

| Area | Skills |
|---|---|
| Orchestration | `workflow-authoring`, `ambition-calibrator` (apply its depth questions when writing each phase's briefs) |
| Next.js 16 | `vercel:nextjs`, `vercel:react-best-practices`, `vercel:turbopack`; the docs in `node_modules/next/dist/docs/` win over any skill |
| 3D runtime | `threejs-webgl`, `threejs-shaders` |
| Motion | `gsap-framer-scroll-animation`, `interaction-design:animation-principles`, `interaction-design:micro-interaction-spec` |
| Interaction design | `interaction-design:design-interaction`, `interaction-design:map-states`, `interaction-design:loading-states`, `interaction-design:feedback-patterns`, `interaction-design:onboarding-design`, `interaction-design:fitts-law` |
| Visual review | `visual-critique:critique-composition`, `visual-critique:critique-color`, `visual-critique:critique-visual-hierarchy`, `visual-critique:critique-affordance`, `design-for-ai:exam`, `design-for-ai:brand` (to strip AI tells) |
| Overlay UI | `frontend-design`, `impeccable`, `ui-design:type-system`, `ui-design:responsive-audit` |
| Quality | `performance`, `accessibility`, `design-systems:accessibility-audit`, `code-review`, `simplify`, `security-review`, `vercel:verification`, `run` |
| Writing | `humanizer` for the project write-ups |
| Prop specs | `dimensional-drawing` (optional: a dimensioned sheet per hero prop from its photo) |

Other resources:

- **Poly Haven** and **ambientCG**: CC0 models, textures and HDRIs for generic furniture. Reachable through the Blender MCP `search_assets` and `import_asset` when Blender is open, or by direct download.
- **Blender MCP** `look` for live viewport checks; `generate_3d` may spend the owner's credits, so ask first.
- **`playwright-core`** in the scratchpad for capture; **`pixelmatch`** or ImageMagick `compare` for diffs, also in the scratchpad.
- **`gltf-transform`** via `npx` for meshopt compression and inspection. Do not add it to `package.json` without the owner's say.
- **`ffmpeg`** for audio and image conversion; **`avifenc`** or `sharp` via `npx` for AVIF.

Every third-party asset is entered in `plan/LICENSES.md` with source URL, author and licence at the moment it is added. Only CC0 or the owner's own material ships unless the owner approves an attribution licence.

---

## 6. Kickoff: what the orchestrator needs from the owner

Ask these once, together, before phase 1. Carry on with everything that does not depend on the answers.

| ID | Ask | Blocks |
|---|---|---|
| K1 | Confirm the concept in section 3 and the "Room / Pages" architecture in 4.1 | Everything |
| K2 | The working tree has uncommitted changes. May the orchestrator commit them and work on a branch named `room`, committing as it goes? Pushing stays with the owner | Worktrees, all code |
| K3 | Reference photos of the hardware with no photo yet: rehab device, TEER device, TeerBench screen, hydro rig. Rough dimensions help | Props 3, 4, 5, 8 |
| K4 | Project write-ups. The detail pages are placeholders. A Sonnet agent will send a short questionnaire per project (T-501) | Phase 5 |
| K5 | Confirm or correct the TEER dates and details, and the `zerorisk` and `emergency-dashboard` entries, which the change log marks as placeholders | Phase 5 |
| K6 | The CV PDF, to place at `public/bhavith-parna-cv.pdf` | Object 20 |
| K7 | A playlist link for the speaker | Object 14 |
| K8 | Phones in version 1: still plus Pages (planned), or hold launch for a phone room? | T-710 |
| K9 | May agents add dev-only tools to `package.json`, or must they stay in the scratchpad? | Tooling |
| K10 | Someone for the thirty-second test at gates B and F | Lens 4 |
| K11 | Revoke the GitHub token pasted in chat on 2026-06-28 (github.com/settings/tokens). Not part of this build; it is still open | Nothing |

---

## 7. Phases and gates at a glance

| Phase | Outcome | Gate |
|---|---|---|
| 0 Preflight | Known-good baseline, tools proven, state files in place | Orchestrator |
| 1 Greybox | The room in grey boxes, the camera, one still | **A: owner approves one still** |
| 2 Vertical slice | Room shell, window, one finished prop, loader, view switch, bench harness | **B: owner tries it on laptop and phone** |
| 3 Pipeline | Bake and export hardened; final room shell and furniture | C: judges only |
| 4 Props | All objects modelled, baked and interactive | D: silhouette test, budgets |
| 5 Content | Real write-ups in the panels and pages | E: owner approves copy |
| 6 Life | Sound, light states, idle motion, small secrets | Orchestrator |
| 7 Hardening | Performance, accessibility, devices, QA fleet | **F: owner, plus the thirty-second test** |
| 8 Launch | Deployed, Pages view intact, handoff written | Owner pushes |

An honest size estimate: the reference took about 60 parallel agent threads and about 60 iterations. Expect the same order here. Calendar time depends mostly on how fast the owner clears gates A, B, E and F and supplies K3 to K7.

---

## 8. Tasks

Columns: **Model** is the Agent `model` value. **Deps** are task IDs. **Judge** refers to 5.3. Tasks in the same wave with no dependency between them run in parallel, within the limits in 5.2.

### Phase 0: Preflight

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-001 | Create `plan/STATE.md`, `plan/DECISIONS.md`, `plan/LICENSES.md`, `plan/reviews/`; send the kickoff asks K1 to K11 | fable | n/a | n/a | State files | Files exist |
| T-002 | Baseline: run `npx tsc --noEmit`, `npm run lint`, `npm run build`; record every error unedited. Fix nothing yet | haiku | `run` | K2 | `plan/reviews/baseline.md` | Raw output saved |
| T-003 | Fix the baseline so build is green (the `LiquidEther.tsx` directive order is the known suspect) | sonnet | `vercel:nextjs` | T-002 | Green build | `npm run build` exits 0 |
| T-004 | Prove the Blender toolchain: a headless script that builds a cube, unwraps UV2, bakes a light map on the GPU, exports a meshopt `.glb`. Record the exact API calls that work on 5.2.2 | opus | n/a | n/a | `room-src/lib/` skeleton, `plan/reviews/blender-api.md` | Script exits 0; `.glb` loads in three |
| T-005 | Capture harness: Playwright script in the scratchpad that screenshots given routes at 2000×1125 and 1440×900 with fonts routed through curl | haiku | n/a | n/a | `scripts/room/capture.*` | Produces images |
| T-006 | Capture today's site, every scene and route, as the "before" set and the Pages regression baseline | haiku | n/a | T-003, T-005 | `plan/reference/before/` | Images present |
| T-007 | Asset inventory: every owner photo with path, size, subject, and which prop it serves | haiku | n/a | n/a | `room-src/ref/INDEX.md` | Reconciled against `ls` |
| T-008 | Read the Next 16 docs for dynamic import, client components, static assets and metadata; write the rules the room must follow | sonnet | `vercel:nextjs` | n/a | `plan/reviews/next16-notes.md` | Cites doc file paths |

### Phase 1: Greybox (cheap, fast, owner-facing)

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-101 | Room layout spec: a metric floor plan placing all 25 inventory items, the window, the lamp; three candidate camera positions with lens and reasoning | fable | `visual-critique:critique-composition` | K1 | `plan/room-spec.md` | Reviewed by T-104 |
| T-102 | Greybox in Blender from the spec: boxes and cylinders at true size, named per the inventory | sonnet | n/a | T-004, T-101 | `room-src/room.py`, greybox `.blend` | `checks.py` sizes pass |
| T-103 | Lighting sketch: dusk sky through the window, one amber lamp, screen glow; render the three cameras in Cycles at low samples | opus | `visual-critique:critique-color` | T-102 | Three stills, each also as flat grey and as blurred greyscale | GPU lock respected |
| T-104 | Run lenses 1, 2 and 5 on the three stills with fresh context | fable | `visual-critique:*`, `design-for-ai:exam` | T-103 | `plan/reviews/gate-a.md` | Findings listed per lens |
| T-105 | Apply the findings; render the recommended camera plus one alternative | sonnet | n/a | T-104 | Final greybox stills | n/a |

**Gate A.** Show the owner the recommended still, the alternative, and the grey silhouette version, at 2000×1125. Ask one question: is this the room? If no, loop T-101 to T-105. Do not start phase 2 until yes. Record the answer in `DECISIONS.md`.

### Phase 2: Vertical slice

One prop taken all the way through every stage, so every later prop follows a proven path. Use the **reaction timer** (object 7): it has a reference photo, it is small, and it is playable, so it exercises modelling, baking, picking, a live-lit part and a panel.

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-201 | Engine core: renderer, canvas-per-mount, resize, AgX and bloom, constrained orbit, cursor lean, glTF and light-map loading on UV2, static-mesh merging | opus | `threejs-webgl`, `threejs-shaders` | T-008, gate A | `components/room/engine/` | Code judge |
| T-202 | `Room.tsx`: dynamic client mount on `/`, capability gate, `?room=1` `?plain=1`, Room/Pages switch persisted as `bp.view`, DuskIntro limited to Pages | opus | `vercel:nextjs`, `vercel:react-best-practices` | T-201 | `components/room/Room.tsx`, edits to `app/page.tsx`, `app/layout.tsx` | Code judge; Pages screenshots match T-006 |
| T-203 | Room shell v1: walls, floor, window frame, desk, shelf, modelled properly; procedural materials | opus | n/a | gate A | `room-src/room.py` | Prop judge |
| T-204 | Window: the Hero sky as a backdrop with cursor parallax; photo credit shown in the room UI | sonnet | `threejs-shaders` | T-201 | `components/room/props/window/` | Code judge |
| T-205 | Bake v1: light-map atlases for the shell, lamp-on state; export; texel check | opus | n/a | T-203 | `public/room/gl/`, `public/room/bake/` | Bake judge |
| T-206 | Reaction timer model from `reaction-timer.webp` | sonnet | `dimensional-drawing` | T-004 | `room-src/props/reaction_timer.py` | Prop judge |
| T-207 | Reaction timer module: picking, focus camera frame, playable test with live LED, result readout | sonnet | `interaction-design:micro-interaction-spec`, `interaction-design:map-states` | T-201, T-206 | `components/room/props/reaction-timer/` | Code judge |
| T-208 | Project panel: DOM overlay fed from `lib/projects.ts`, in the site's type and palette, link to the full page; keyboard and screen-reader path | sonnet | `frontend-design`, `impeccable`, `accessibility` | T-202 | `components/room/panels/` | Code judge; taste review against 3.3 |
| T-209 | `lib/room/manifest.ts`: object, content and camera frame mapping; nav links drive the camera | sonnet | n/a | T-201 | Manifest | Type-checks; every project slug resolves |
| T-210 | Loader: Blender still from the home camera, progress display, fade-in over the identical picture, click to enter | sonnet | `interaction-design:loading-states` | T-205 | `public/room/still.avif`, loader code | Still and first frame diff below threshold |
| T-211 | Bench harness: `?bench=1` records load steps, long frames, draw calls, bytes; a script prints the table in 4.6 | opus | `performance` | T-201 | `scripts/room/bench.*` | Runs and prints numbers |
| T-212 | Budget ledger script (lens 3) | haiku | n/a | T-205 | `scripts/room/budget.*` | Prints bytes per file |
| T-213 | Review the slice: `code-review` by a model other than each author; adversarial pass for the StrictMode double-mount, route changes, and tab hide/show | opus | `code-review` | T-201 to T-211 | `plan/reviews/slice.md` | Findings fixed or waived in writing |

**Gate B.** The owner opens it on the laptop and a phone, and one stranger does the thirty-second test. Report the bench numbers from the owner's GPU. If the feel is wrong, change the slice, not the plan for twenty more props.

### Phase 3: Pipeline hardening

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-301 | Turn the slice's bake and export into `room-src/build.py`: one command rebuilds any prop or the whole room, incremental, with the GPU lock built in | opus | n/a | Gate B | Build script, `room-src/README.md` | Clean rebuild reproduces the slice within pixel-diff threshold |
| T-302 | Second light state (lamp off): bake, lazy load on lamp hover, cross-fade | opus | `threejs-shaders` | T-301 | Lamp-off maps, engine support | Bake judge both states |
| T-303 | Material library: walnut, plaster, fabric, plastics, metal, paper, screen glass, all procedural | opus | n/a | T-301 | `room-src/lib/materials.py` | Sphere-ball render sheet reviewed |
| T-304 | Final furniture: desk, chair with hoodie, shelf, bed edge, pinboard, hooks; Poly Haven where it fits the look | sonnet ×2 | n/a | T-303 | Prop scripts, licence entries | Prop judge; `LICENSES.md` complete |
| T-305 | Prop spec sheets for all remaining objects: dimensions, triangle budget, texture budget, reference, interaction, camera frame | fable | `dimensional-drawing` | Gate B, K3 | `room-src/ref/<prop>.md` | Reviewed by an Opus pass for buildability |
| T-306 | Pixel-diff regression script over the fixed camera frames | haiku | n/a | T-301 | `scripts/room/pixeldiff.*` | Detects a seeded change |

**Gate C.** Judges only: clean rebuild, both light states, budgets on track.

### Phase 4: Props (go wide here)

Each prop is two tasks: a **model** task (Blender script to spec) and, where interactive, a **module** task. Run them as waves of up to three Blender processes. Baking is serialized by the lock.

| Wave | Props | Model task | Module task |
|---|---|---|---|
| 4a Hero props | 1 EEG headset and drone; 4 TEER device; 6 helmet | opus | sonnet |
| 4b Screens | 2 main monitor; 5 laptop with TeerBench; 9 phone; 10 wall screen; 13 small TV | sonnet (models), opus (screen shaders and render-to-texture) | sonnet |
| 4c Bench props | 3 rehab controller; 8 Pi and camera rig; 11 locked drawer; 22 lamp | sonnet | sonnet |
| 4d Room life | 12 bookshelf; 14 speaker; 15 Lego; 16 mug; 18 basketball; 24 clock | sonnet | sonnet |
| 4e Personal | 17 Luca's corner and pinboard; 19 envelope; 20 CV clipboard; 21 framed photo | sonnet | sonnet |
| 4f Mess | 25 set dressing, scattered by a seeded script so it is reproducible | sonnet | none |

Per-wave tasks:

| ID | Task | Model | Deps | Judge |
|---|---|---|---|---|
| T-4x1 | Model each prop in the wave to its spec sheet | per table | T-305 | Prop judge |
| T-4x2 | Fresh-context visual review of each prop's turntable against its reference | fable | T-4x1 | Findings fixed |
| T-4x3 | Place in the room, rebake the affected atlases | opus | T-4x2 | Bake judge |
| T-4x4 | Write each interactive module | sonnet | T-4x1 | Code judge |
| T-4x5 | Budget ledger and pixel diff after the wave merges | haiku | T-4x3, T-4x4 | Within 4.6 |

Specific notes:

- **Object 13, the small TV:** render the existing `components/LiminalSpace.tsx` scene into a render target on the screen. Pause it when the TV is off-screen or unfocused.
- **Object 12, the bookshelf:** reuse the quote-book data in `components/sections/Library.tsx`. The scare stays on the Horror book only.
- **Object 19, the envelope:** reuse the compose-and-send flow from `components/sections/Contact.tsx`.
- **Object 17:** build a small thumbnail atlas from `public/images/luca/t/`; clicking opens `/luca`.
- **Object 2:** slow traces only. No flicker above 3 Hz.
- **Object 11:** never opens. `brainengine` is `classified: true` in the data.

**Gate D.** Silhouette test (lens 1) on the full room; budgets met; every manifest entry resolves to a working object.

### Phase 5: Content (starts at kickoff, runs alongside phases 1 to 4)

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-501 | Questionnaire per project: the problem, what he built, what was hard, the result, numbers, his role, what he would change | sonnet | n/a | K4 | `plan/content/questions.md` | Covers all 11 slugs |
| T-502 | Draft write-ups from his answers, in his voice, plain and specific | sonnet | `humanizer` | Owner answers | Drafts in `plan/content/` | Facts reconciled against answers and `lib/projects.ts` |
| T-503 | Fact and tone check with fresh context; flag anything not traceable to an answer | opus | n/a | T-502 | `plan/reviews/content.md` | No unsupported claim |
| T-504 | Wire the approved copy into `lib/projects.ts`, the panels and `/projects/[slug]`; remove the "Looks like I got lazy again" placeholders | sonnet | `vercel:nextjs` | Gate E | Code | Code judge |
| T-505 | CV: place the PDF, wire object 20 and the existing links | haiku | n/a | K6 | Working download | Link returns 200 |

**Gate E.** The owner approves the copy. Nothing invented ships.

### Phase 6: Life

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-601 | Sound design: room tone, a murmur from the TV, the lamp switch, small prop sounds; synthesized with Web Audio or CC0 sources | sonnet | n/a | Gate D | `public/room/audio/`, licence entries | Total audio within budget; ledger complete |
| T-602 | Audio engine: starts on the entry click, visible switch, per-prop positional gain, pauses on tab hide | sonnet | `accessibility` | T-601 | `components/room/engine/audio` | Code judge |
| T-603 | Idle motion: steam, screen traces, LED blink, curtain drift, the clock on IST | sonnet | `interaction-design:animation-principles` | Gate D | Module updates | No frame-budget regression in bench |
| T-604 | First ten seconds: how a visitor learns the room is explorable without a tutorial (hover glow, cursor change, one quiet hint that fades) | fable (design), sonnet (build) | `interaction-design:onboarding-design`, `visual-critique:critique-affordance` | Gate D | Spec and code | Thirty-second test at gate F |
| T-605 | Three small secrets tied to things he likes (for example the basketball, the Lego, the Horror book). Nothing childish; see 3.3 | fable (ideas), sonnet (build) | n/a | T-603 | Code | Owner at gate F |
| T-606 | Camera choreography between zones for the nav links and focus frames | sonnet | `gsap-framer-scroll-animation` | Gate D | Engine update | Elapsed-time driven, not frame-count |

Motion must be driven by elapsed time. A frame-count animation ran at double speed on a 120 Hz display in July.

### Phase 7: Hardening

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-701 | Performance pass: hill-climb draw calls, bytes and frame time against 4.6; each change pixel-diffed | opus | `performance` | Phase 6 | Changes plus `plan/reviews/perf.md` | Bench on the owner's GPU |
| T-702 | Texture and geometry packing: AVIF with JPEG fallback, meshopt, atlas trimming, lazy loading of everything not in the home view | opus | n/a | T-701 | Smaller `public/room/` | Budget ledger |
| T-703 | Quality tiers and the options panel (Full, Auto, Smooth; sound; view switch; credits) | sonnet | `frontend-design` | T-701 | Panel | Code judge |
| T-704 | Accessibility audit and fixes against 4.5 | sonnet | `accessibility`, `design-systems:accessibility-audit` | Phase 6 | `plan/reviews/a11y.md` | Keyboard-only run completes every task |
| T-705 | Capability gate tests: software renderer, no WebGL2, reduced motion, context loss and restore, slow network | opus | n/a | Phase 6 | Tests | Each case lands in the right view |
| T-706 | QA fleet: four fresh-context agents each try to break one area (navigation and history, rapid object switching, resize and zoom, tab hide and audio) | opus ×2, sonnet ×2 | n/a | Phase 6 | `plan/reviews/qa-*.md` | Every finding fixed or waived in writing |
| T-707 | Fix round from T-706, then rerun the same four passes | sonnet | n/a | T-706 | Fixes | Reruns clean, three rounds at most |
| T-708 | Pages view regression: screenshots against T-006; confirm zero room code in the Pages bundle | haiku | n/a | T-707 | Report | Diff clean; bundle check |
| T-709 | Security pass on new code and query flags | sonnet | `security-review` | T-707 | Report | No findings open |
| T-710 | Phone: per K8, either polish the still-plus-Pages path or build a portrait camera frame with touch controls and the Auto tier | opus | `ui-design:responsive-audit` | K8, T-701 | Phone experience | Real-device check by the owner |
| T-711 | Final look review with fresh context against section 3, lenses 2 and 5 | fable | `visual-critique:*`, `design-for-ai:exam` | T-707 | `plan/reviews/gate-f.md` | Findings fixed |

**Gate F.** The owner walks the room at 2000×1125 and on a phone; the stranger repeats the thirty-second test; the bench table is filled in with achieved numbers.

### Phase 8: Launch

| ID | Task | Model | Skills | Deps | Output | Judge |
|---|---|---|---|---|---|---|
| T-801 | Production build locally; confirm asset paths and cache headers suit Netlify; confirm the Node 20 build | sonnet | `vercel:nextjs` | Gate F | Build report | `npm run build` exits 0 |
| T-802 | Metadata: title, description, a social image rendered from the room | haiku | n/a | Gate F | `app/layout.tsx` metadata, image | Validates |
| T-803 | Update `CONTEXT.md` with the change; write `room-src/README.md` on rebuilding the room; credits and `LICENSES.md` final | sonnet | n/a | T-801 | Docs | Paths in docs exist |
| T-804 | Handoff report in the form of section 13 | fable | n/a | T-803 | `plan/HANDOFF.md` | Owner reads it |

The owner pushes. After deploy, check the live site once on a real phone and a real desktop.

---

## 9. Agent roster summary

| Role | Model | Roughly how many agent runs | Phases |
|---|---|---|---|
| Orchestrator | fable | 1 (this session) | All |
| Art direction and visual review | fable | 12 to 18 | 1, 3, 4, 6, 7 |
| Engine, pipeline, shaders, performance | opus | 12 to 16 | 0, 2, 3, 7 |
| Hero prop modelling | opus | 3 to 5 | 4 |
| Prop modelling to spec | sonnet | 20 to 25 | 2, 3, 4 |
| Prop modules, panels, fixes | sonnet | 25 to 30 | 2, 4, 6, 7 |
| Content | sonnet, opus | 4 to 6 | 5 |
| QA and review | opus, sonnet | 10 to 14 | 2, 7 |
| Inventory, capture, ledgers, benchmarks | haiku | 15 to 20 | All |

These counts are estimates, not a budget. Iteration at gates A and B is the main multiplier.

---

## 10. Reference: how felixrieseberg.com is built

Measured on 2026-11-17 from his shipped scripts and his post "Made by mechanical means" (27 September 2026). Captures: `plan/reference/felix-loading.png`, `felix-room.png`, `felix-room-lean.png`. These are for study, not for copying.

- **Runtime:** plain three.js 0.169 loaded through an import map. `GLTFLoader`, `OrbitControls`, `EffectComposer` with `UnrealBloomPass`. One 400 KB scene script and a 21 KB boot script on a Ghost blog theme.
- **Structure:** about 33 prop modules, one folder each: coffee, clock, calculator, pager, floppy, CD player, books, notepad, heater, plant, glasses, pencil, and so on.
- **Light:** baked in Blender's Cycles into atlases, with several maps per atlas for different light states. The desk-lamp-off maps and their reflection panorama are fetched the first time the pointer finds the lamp. Only tapes, knobs, LEDs and screens are lit live.
- **Renderer settings:** AgX tone mapping at exposure 1.8; soft shadow maps for the live items; pixel ratio capped by `min(devicePixelRatio, cap, sqrt(4.2e6 / (width × height)))`, and the cap only ever drops.
- **Camera:** orbit with damping 0.06, no pan, distance 0.3 to 2.6, polar angle 0.95 to 1.72, azimuth about −1.3 to 1.2; a named frame per page.
- **Draw calls:** about 650 per frame before static meshes sharing a material were merged.
- **Loading:** 11.4 MB counted before the room is built. Progress steps at 80% (scene parsed), 87% (room built), 94% (shaders compiled), 100% (first frame). A still image holds the screen; the room waits for a click.
- **Whole session:** 292 requests and about 30 MB by content-length. The figure counts one video twice.
- **Fallback:** a static page with the same content. Software renderers are detected by the renderer string and by `failIfMajorPerformanceCaveat`, and sent there. Flags: `?room=1`, `?plain=1`, `?view=flat`, `?bench=1`.
- **Quality options:** Full, Auto, Smooth; phones default to Auto. A phone is `(hover: none) and (pointer: coarse)` with the short side under 500 px.
- **Assets:** some furniture from Poly Haven (CC0); most props modelled by Blender Python scripts, about 3,000 lines in total; materials are procedural noise, not photographs. The window view is a photo with a small depth map for parallax.
- **Process:** one coordinating thread and about 60 worker threads, mostly parallel; about 60 iterations. Separate QA threads tested in a headless browser and wrote about 3,000 lines of findings. Speed changes were verified by comparing screenshots pixel by pixel.

---

## 11. Cost and side effects

- **Tokens:** well over a hundred agent runs across four models. Opus and Fable runs dominate the cost; keep them for the rows in 5.1.
- **Time on the owner's machine:** Cycles bakes on a 4 GB card. Expect minutes per atlas at 2K, more for final quality. Bakes are serial.
- **Disk:** `.blend` files and renders are large; gitignore them. `public/images` is already 22 MB.
- **Repo writes:** new `room-src/`, `public/room/`, `components/room/`, `lib/room/`, `scripts/room/`; edits to `app/page.tsx`, `app/layout.tsx`, `components/DockNav.tsx`, `lib/projects.ts`, `.gitignore`.
- **Hard to reverse:** nothing, provided the work stays on a branch and the Pages view is kept intact. That is why K2 matters.
- **Installs:** none required at runtime. Dev tools run from the scratchpad or `npx` unless K9 says otherwise.

---

## 12. Out of scope and follow-ups

Not part of this build. Raise each with the owner only after launch.

- Analytics or a contact counter to observe the outcome rung of the goal ladder.
- A depth map for window parallax (needs a model download).
- Time-of-day lighting beyond the two baked states.
- A CMS or any content pipeline.
- Moving hosting. The site stays on Netlify.
- Rewriting the Pages view. It is kept as it is.

---

## 13. Handoff report format (T-804)

- The goal ladder, and how far up it the result can be shown to reach.
- The targets table from 4.6 with the achieved numbers and the device they were measured on.
- Each lens and what it changed.
- Each judge command with its unedited final output.
- A list headed **Unverified**.
- Decisions and trade-offs, from `DECISIONS.md`.
- What remains manual: rebuilding the room (`room-src/build.py`), adding a project (data, prop, manifest entry), the push to deploy.

---

## 14. What is verified and what is not, as of this plan

**Verified by inspection on 2026-11-17**

- The repo structure, dependencies, project data and configuration quoted in sections 3 and 4.
- The machine, Blender and Node versions in 4.7.
- The reference site's measurements in section 10, from its own scripts and one headless load.
- Every existing file path this plan cites was checked to exist when the plan was written.

**Unverified**

- That the concept will look good. No judge exists until gate A.
- Every target in 4.6. They are proposals, not measurements.
- That the Blender 5.2.2 Python API supports this bake path as described. T-004 proves or refutes it first.
- That `npm run build` passes today. T-002 finds out.
- That a 4 GB GPU bakes the full room at the wanted quality in acceptable time.
- The agent counts in section 9.
- The Blender MCP connection, which was down when checked.
