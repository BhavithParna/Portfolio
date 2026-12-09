# Reference teardown: felixrieseberg.com, and what our room should take from it

Date: 2026-12-09. Research only, no repo code changed.
Screenshots: `.work/shots/r2/reference/` (`01`–`13` are the reference, `ours-*` are our room at localhost:3000 with `bp.tour=declined`).
How it was captured: headless Chromium (playwright-core, Metal ANGLE, GPU on) at 1400x800. All 292 network responses were logged, the AudioContext factory methods were instrumented, the public ES-module sources were saved and read, and hover labels were swept.

Rule for this whole document: **take techniques, not assets.** None of the reference's recordings, textures, code, layout, or its TV/VCR/desk concept should be copied. Where a CC0 source is named below, it is a source we pick ourselves.

---

## 1. The reference: what it is built from

### Stack
- **Plain three.js r169** as unbundled ES modules from `/assets/vendor/three-0.169.0/` (EffectComposer, RenderPass, UnrealBloomPass, ShaderPass, OutputPass, GLTFLoader, OrbitControls, RectAreaLight libs). No R3F, no Spline, no Babylon. Globals are `__THREE__`, `__scene` (a debug handle) and `__BM` (config).
- Hosted inside a **Ghost** blog theme. The scene assets come from a Cloudflare Pages origin (`berlin-monitor-scene.pages.dev/<hash>/…`). The JS is **not minified**, and it is heavily commented with a dated changelog ("Felix, 26 Sep …"). It is not open source: there is no public repo among the author's GitHub repos, and no write-up beyond a Hacker News thread (around 200 points), where commenters say it was built in about 24 hours with Claude.
- Code is split per prop (`clock/clock.js`, `coffee/coffee.js`, `cdplayer/`, `vcrdoor/`, `desk-plant/`, `desk-glasses/` …). Each module gets `{THREE, scene, interact, audio:()=>({ctx,out,verb}), reduce, view}` and owns its own animation and sounds. Content "channels" (one JS module each) are lazy-loaded.

### Loading
- `still.jpg` (a 177 KB render of the exact first frame) is the page background before any JS runs, so there is no blank canvas and no layout jump (`01-load-early.png`).
- Progress is shown **in the world**: the TV in the still shows `LOADING 32%`. The 3D then replaces the still pixel for pixel.
- Geometry is split into `scene.0-5.bin` plus prop bins, decoded off base64 chunks. Textures are AVIF throughout. Content modules load after first paint.
- Headless runs skip the entry gate. Real visitors get a gate offering sound on or off, and **sound starts on the entry click** (later clicks never start it).

### Lighting: baked, recomposed live (the most transferable visual idea)
- Lighting is **Cycles-baked, diffuse only** (no GTAO and no DOF; comments: "AO and light are baked, so no GTAO; no depth of field either (it read as blur)").
- Each atlas ships as **albedo + one lightmap per light group**: `*_albedo.avif`, `*_lkA.avif` (desk/room lamps), `*_lkB.avif` (the TV), `*_lkD.avif` (a second lamp). The shader multiplies them back together at runtime, with per-atlas scales from `bake/look.json`.
- The TV's map packs **three lights into RGB**: the screen's left, middle and right thirds. Up to 15 times a second the GPU reduces the TV picture to 3 colours, reads them back asynchronously, and eases those colours into the room. **The room is lit by whatever is playing.** Switch the lamp off and the room really does go TV-blue (`07-click-lamp.png`).
- Real-time lights are used for **highlights only**. The bake is diffuse, so the lamps add analytic specular "glare" on the varnished desk, glass and glaze. Specular is faded off glass when you zoom in to read.
- **Detail textures over the bake**: tiled `micro`, `relief` (wood), `plaster`, `linen` and `floor/relief` maps add surface grain and normal relief that the lightmap resolution can't carry, so surfaces hold up close. The bookshelf and nightstand get procedural grain and wear (`woodwork.js`). The curtains get their own drape and lightmap (`cloth.js`).
- Poly Haven CC0 props (1k diff/arm/nor) use PBR shading with the baked environment (`env.avif`, `env_off.avif`).

### Post
One composer: RenderPass (HalfFloat, MSAA 4x), then UnrealBloom (strength .28, radius .5, threshold .88), then one folded grade pass. The grade does slight barrel distortion, lateral chromatic aberration toward the corners, vignette (`1 - r²·0.8`), and film grain applied **after** tone mapping, weighted to the shadows. It also has a NaN/Inf guard so one bad pixel can't bloom into a black box. That's all. Nothing exotic.

### The window (a big share of the immersion)
- A layered, parallaxed night city: a photo placed 30 m out with a **depth map** (`city/assets/depth.png`) and a **window-light mask** (`windows.png`). Shaders light windows on and off over time and animate signs. A water/rain layer (`water.js`, `nightrain.js`) puts drops on the glass and drives showers through a `city.weather` value. Low cloud drifts, lit sodium orange. Trains pass (`10-window.png`).
- Visual and audio weather are **one state**: rain gain follows `city.weather` (×0.65 in drizzle, ×1.35 in a downpour). A train's sound and its picture are scheduled together every 42–67 s.

### Camera, idle, interaction
- A **fixed seat**. There is no walking: OrbitControls are clamped, and camera "flights" go to framed shots per page (ABOUT/WORK/POSTS/ONLINE are desk close-ups). Keys: C computer, M CD player, Z zoom TV, 1–6 monitor buttons, ESC back.
- **Idle camera drift**: a slow breathing offset. Cards are positioned against a drift-free camera so the text doesn't creep.
- Hover: one pick per frame, and the cursor goes `pointer` or `grab`. A **verb label** appears (`COFFEE · SIP`, `PLANT · RUSTLE`, `GLASSES · TRY ON`, `LOOK OUTSIDE`, `SWITCH OFF`). There are no outlines or glows, and fidget toys deliberately get no label.
- Every prop does something physical and small. Sipping the coffee lowers its level, sloshes it, and the steam stops when it's empty. The plant sways when brushed. The clock's battery can be pulled out, and the ticking stops. The glasses go on. A pager receives a page. Dust drifts in the light (frame loop line ~4066).
- Text/UI: content lives on **diegetic surfaces** (TV channels, a notepad, a teletext page, a reply card, a credits card that slides off a drum). DOM chrome is limited to the top nav, three pills (CREDITS / SOUND / LO-FI) and a key-hint line. LO-FI is a full text version.

### Sound architecture (read from `desktop.js` §audio, `clock.js`, `coffee.js`)
Graph, as created at the entry click:
```
sources ─► gain ─► StereoPanner(fixed pan per prop) ─┬─► master(gain) ─► DynamicsCompressor(-16 dB, 2.5:1, knee 12) ─► out
                                                      └─► Convolver(IR) ─► gain .2 ─► master
outside stems ─► "window" lowpass 1700 Hz Q.4 ─► lowshelf -3 dB @180 ─► gain .55 ─► master
TV program ─► HP170 ─► peak +4 dB @2.2k ─► tanh waveshaper ─► LP6.5k ─► tv gain ─► master (+verb)   (a small worn speaker)
music bus ─► duck gain (driven by an Analyser RMS on the TV bus: −5 dB while a tape plays, another −5 dB while it speaks, 80 ms attack / 400–600 ms release)
CRT: 15.625 kHz line whine (gain .0025) + 50 Hz saw hum through LP200, on while the TV is on
```
- **Beds (recorded, looped, random start offset, 1.2 s fade-in)**: `room.mp3` (room tone, 550 KB), `rain.mp3` (1.2 MB), `city.mp3` (2.0 MB, through the window filter, level tied to the city's traffic animation). One-shot `sbahn.mp3` (387 KB) is scheduled with the train's picture. All MP3 (about 6.5 MB of audio including music), lazy-fetched after the room is up.
- **Memory trick**: stems that are only heard through the 1.7 kHz window filter are decoded at **16 kHz** via `OfflineAudioContext`, a third of the RAM.
- **One-shots**: recorded `vcr_insert`, `vcr_eject`, `crt_on`, `button_click`, `channel_static`, `walkman insert`, `slurps` (4 slurps plus "air at the bottom" in **one sprite file with offset tables**), `clock.mp3` (6 tick variants plus battery out/in in one sprite).
- **Variation**: round-robin with **no immediate repeat** (`names.filter(n => n !== last)`), playbackRate ±2–4 % and gain ±7 %. Static bursts start at a random offset.
- **Clock**: the ticks are **scheduled on the audio clock, ahead of time, locked to the rendered second hand**. A frame that arrives late skips a tick rather than playing it late. The original room-tone recording had a different clock in it, so those ticks were edited out of the bed to avoid two clocks out of step.
- **Synth fallbacks**: many interactions (button, relay, switch, drawer-like "clunk", handset, "tick") are **synthesised noise-burst + pitched-thump recipes**, the same technique as our `audio.ts`, used where no recording exists or before one has loaded. The impulse response itself is synthetic too: 0.9 s of decaying noise, not a measured room.
- **Positional**: none in 3D. Each prop has a fixed stereo pan because the seat is fixed. Pan comes from screen position (`where()` in clock/coffee), and each prop sets its own reverb send (clock .12, coffee .5).
- **Platform care**: `navigator.audioSession.type = "playback"` on iOS, so the silent switch doesn't mute the room (with a silent looping `<audio>` fallback). The context is suspended when the tab is hidden or the canvas is off-screen. A tap resumes after iOS interruptions.

### What actually makes the reference feel immersive (in order)
1. **The room is never silent and never static**: recorded room tone, rain and city run constantly, and *events* interrupt them (a train, a shower building) on random timers. The window shows the same events.
2. **Every touch answers with a real recorded sound and a small physical consequence** (coffee level, steam, sway, a ticking clock that can stop).
3. **Light contrast and motivated light**: a warm lamp pool against a cool blue night. Turning a lamp off really relights the room from the TV, and the TV's light follows the picture.
4. **Surfaces hold up close** (detail maps plus live specular on top of a diffuse bake).
5. **Restraint**: one fixed composition, minimal DOM, diegetic content, no outlines, no DOF, mild post.

Note: it is not technically exotic. The audio is about 200 lines, the IR is synthetic, there is no HRTF, and many clicks are synthesised. The effect comes from consistent, layered, *recorded* beds plus tying sound and picture to shared state.

---

## 2. Ours today (read from code plus `ours-*.png`)

**Sound (`site/lib/room/engine/audio.ts`, 743 lines)**
- Everything is synthesised: room tone is pink noise LP320 at .05; "city" is the same noise BP650/LP1.3k with a 0.06 Hz LFO; the "TV murmur" is noise through three drifting formant bandpasses. All one-shots are noise-burst/thump recipes (`lamp-on/off`, `focus`, `close`, `timer-*`, `bounce`, `drawer`, `book-slide/thud/page`, `scare-*`).
- Spatial: `distanceGain` + `panFor`, giving a StereoPanner per cue and a self-throttled update for the TV. That is sensible, and better than the reference for a walkable room.
- Missing: **no convolver, no compressor/limiter, no buses beyond `amb`**, no sample loader for room sounds, no round-robin, no footsteps, no clock tick (the `clock` prop steps a second hand but makes no sound), no lamp hum, no outside events, no reading duck (only the horror tape's `duck()`), and no `navigator.audioSession`.
- Recorded audio exists only for the horror tape (`public/room/horror/sfx/*.m4a`, 11 CC0 files, logged in `plan/LICENSES.md`). The pipeline for licensed, recorded m4a is already proven there.
- `ambient.ts` only breathes the night-light emissive.

**Visuals (`grade.ts`, `renderer.ts`, `lightmap.ts`, bake manifest)**
- Post is already richer than the reference's: AgX, bloom (threshold 4.0 linear), grain after the grade (0.018, 14 fps), vignette, warm highlights, shadow tint, black lift/crush, fade, halation-tinted bloom, edge fringe, SMAA tier, red-event pull, window hand-off grade. **Post is not where we are behind.**
- Bake: **two whole-scene states** (`*.on.avif` / `*.off.avif`, log2-rgb8, diffuse-only per manifest), crossfaded for the lamp. There are no per-light components, so screens can't light the room live.
- `ours-home.png`: the whole frame sits in one amber-brown band. Walls, desk, floor and ceiling all have similar value and hue. There is no cool counter-light, and the window (a blue sky photo with a moon and *daylit* cumulus) doesn't agree with the warm night interior. Practical lights (string lights, lamp) barely bloom.
- `ours-corner.png`: up close, the wallpaper and door are soft (lightmap and albedo resolution) and have no specular, so they read as cardboard.
- Alive already: mug steam (`props/mug`), monitor and wall-screen content, the clock's second hand, LEDs, the night-light breath, the TV horror tape.

---

## 3. Prioritised change list

Impact is H/M/L. Effort is S (≤1 day), M (2–4 days), L (a week or more, or a Blender rebake).

### Sound

| # | Change | Impact | Effort | Where |
|---|---|---|---|---|
| S1 | **Sample engine plus bus graph.** Add a `SampleBank` to `audio.ts`: fetch + `decodeAudioData` of m4a (AAC, which Safari decodes; already used by horror), loaded lazily after `enter()`. Support sprites (one file, offset table) and **round-robin with no immediate repeat, ±3 % rate, ±1.5 dB gain**. Keep every existing `RECIPES` entry as the fallback while loading or on decode failure. Buses: `master → DynamicsCompressor (≈-18 dB, 2:1, soft knee) → destination`, with `amb`, `fx`, `foley`, `tv`, `outside`. Every cue gets a dry path plus a **send to one ConvolverNode**. | H | M | `site/lib/room/engine/audio.ts` (new `samples.ts` beside it), `public/room/sfx/` |
| S2 | **Recorded room-tone bed** in place of pink noise: a 60–120 s bedroom/HVAC room tone, made into a seamless loop (crossfade the tail into the head), started at a random offset with a 1.5 s fade-in. Edit out any tick, voice or car in it. | H | S | `buildAmbience()` in `audio.ts` |
| S3 | **Outside through a "window" filter**: an evening-suburb bed (distant traffic wash, a breeze, faint insects if the season fits) through a lowpass at ≈1.5–2 kHz and a −3 dB low shelf. **Open the filter (to ≈6 kHz) and raise the level as the camera nears the window**, and during the outside flight in `outside.ts`. Add **event one-shots on random timers** (car pass every 40–120 s with a slow pan across, a far dog, wind gust), never two within 15 s. Decode outside stems at 16 kHz via `OfflineAudioContext` to save memory (a technique, not code). | H | M | `audio.ts`, `engine/outside.ts` (proximity), `core.ts` frame hook |
| S4 | **Convolution reverb from a real small-room IR.** Best option: the owner records one in their own bedroom (pop a balloon or clap with a phone 1–2 m from the walls, then deconvolve or just trim; owner's own material, no licence issue). Target RT60 0.3–0.5 s, wet .10–.18, **more wet as distance grows** (`wet = 0.08 + 0.1·(1 − distanceGain)`) for cheap depth. Fallback: a synthetic decaying-noise IR (what the reference uses) tuned to 0.4 s. Avoid OpenAIR IRs unless the owner approves: most are CC BY, not CC0. | H | S | `audio.ts` |
| S5 | **Footstep foley on WASD**: emit a `step` event from `walk.ts` every ≈0.65 m travelled (cadence follows speed; a soft scuff on stop). Choose the surface by position: rug bounds give soft, muffled steps, bare floor gives wood. Use 6–8 recorded variants per surface, round-robin, at −20 dB, slightly left/right alternating (pan ±0.08). Add rare **floorboard creaks at two or three fixed spots** (deterministic, so they feel like *this* floor; ties into the horror set). | H | M | `engine/walk.ts` (event), `engine/events.ts` (type), `audio.ts` (`foley` bus) |
| S6 | **Clock tick, spatialised and locked to the second hand**: in `props/clock/index.ts`, where `sec !== cachedSecond`, schedule the next tick on `ctx.currentTime` slightly ahead. Skip rather than play late. Use 4–6 tick variants, no repeat, ±1 % rate, positioned at the clock (it then naturally gets louder as you walk to it). | M-H | S | `props/clock/index.ts`, `audio.ts` (persistent emitter API) |
| S7 | **Persistent emitters**: an `emitter(propId, buffer, {loop, gain})` API that `update()` already knows how to place (generalise the TV block). Use it for: **lamp hum/buzz** (recorded mains buzz, very low, fades with `lightstate`), **laptop fan / monitor coil whine** (tiny), the **TV murmur** (replace the formant synth with a muffled recorded "TV in the next room" or keep the synth), **string-light** faint buzz. Add a distance lowpass (air: cutoff 18 kHz → 6 kHz over 0–5 m) so far sources are dull, not just quiet. | M | M | `audio.ts`, `core.ts` locate |
| S8 | **Replace synthesised interaction cues with recorded foley**, keeping cue names. `lamp-on/off`: a real rocker or pull-chain switch. `drawer`: wooden drawer slide plus stop. `book-slide/thud/page`: book off shelf, set down, page turns (4–6 page variants). `bounce`: basketball on wood. `timer-*`: a real hardware button or relay click. `focus/close`: soft cloth/body movement or nothing. **Never a UI blip.** | H | M | `audio.ts` RECIPES → sample map; props already call `ctx.audio.play` |
| S9 | **Ducking when reading or focused**: on `reading.ts` open (and while the horror tape plays, which already works), duck `amb` + `outside` by −6 dB with an 80 ms attack and 600 ms release, and lower the outside lowpass a little (attention narrows). Generalise `horror().duck` into a `duck(bus, level, tau)` helper. | M | S | `audio.ts`, `engine/reading.ts` |
| S10 | **iOS silent switch**: set `navigator.audioSession.type = 'playback'` before creating the context (Safari 16.4+). Resume on the next tap after an `interrupted` state. Optional: suspend when the canvas is off-screen (IntersectionObserver), not only when the tab is hidden. | M | S | `audio.ts` `ensure()` / `sync()` |
| S11 | **Hover micro-sounds** (optional; the reference has none): only on mouse, rate-limited to 1 per 250 ms, −32 dB, a soft fabric or finger-on-wood touch per *material* class (wood, paper, plastic), not per prop. Off on touch. Test whether it's charming or fussy; drop it if the owner finds it busy. | L-M | S | `engine/picking.ts` hover → `audio.ts` |
| S12 | **Credits for sound**: add every file to `plan/LICENSES.md` (source URL, author, licence, edit made) and to the site's credits/colophon, even for CC0 (good practice; the reference does this). | — | S | `plan/LICENSES.md`, site credits |

**Where to get authentic recordings (all must be logged in `plan/LICENSES.md`)**
- **Owner-recorded foley (first choice for the props that are "his")**: his own lamp switch, drawer, books, basketball, a room-tone take and the IR. A phone in a quiet room is enough (record at 48 kHz, no AGC/noise suppression: use a voice-memo app with "lossless" or a field-recorder app). It is the most authentic option and has no licence question.
- **Freesound with the licence filter set to "Creative Commons 0"** (`freesound.org/search/?f=license:"Creative Commons 0"`). Searches that tend to return usable CC0 material: `room tone bedroom`, `room tone night`, `light switch click`, `pull chain lamp`, `drawer wood open close`, `book page turn`, `book put down table`, `footsteps wood floor indoor`, `footsteps carpet`, `floorboard creak`, `wall clock tick`, `basketball bounce indoor`, `mains hum 50hz buzz`, `fluorescent buzz`, `distant traffic night`, `car pass by night`, `suburb night ambience`. Prefer 48 kHz WAV/FLAC sources, check each file page says CC0 (packs can mix licences), and avoid anything with voices.
- **Sonniss GDC Game Audio Bundles** (free yearly bundles, many GB of pro foley and ambiences). Their licence allows royalty-free commercial use in projects without attribution, but **forbids redistributing the sounds as sound files or a library**. A website that serves `.m4a` files is arguably shipping them inside a product, much like a game. Our repo rule says CC0 or owner material unless the owner approves, so **treat Sonniss as owner-approval-required**: read the bundle's licence PDF, log it, and keep the raw files out of git (only processed, trimmed, mixed derivatives in `public/`).
- **Not suitable without approval**: BBC Sound Effects (RemArc licence, personal/educational only), Pixabay audio (its own licence, not CC0), OpenAIR IRs (mostly CC BY), YouTube "no copyright" packs.
- Processing: trim, high-pass at 40 Hz, loudness-normalise to roughly −20 LUFS (beds) and −16 LUFS (one-shots) before encoding, then **AAC m4a ~96 kbps mono** for one-shots and stereo for beds, with sprites for variant sets. The tooling can live beside `room-src/tools/` (ffmpeg loudnorm).

### Visuals: runtime (no rebake)

| # | Change | Impact | Effort | Where |
|---|---|---|---|---|
| V1 | **Make the window agree with the room and come alive.** The daylit cumulus in a night interior is the weakest element in `ours-home.png`. Without breaking the hero hand-off (`outside.ts` / `skyfit.ts` align the final crop to `hero-bg.jpg`): dim and cool the dome when seen from inside (a uniform that fades to the hero grade during the flight, the way `uSkyMatch` already does), add a **slow cloud drift** (UV-offset only the cloud mask, a few px per minute), a **faint room reflection on the glass** (the lamp and string lights mirrored at 4–8 % with fresnel), and an optional **mid-layer silhouette** (tree or rooftop cut-out on a separate quad for parallax as you walk). | H | M | sky material in `core.ts`/`outside.ts`, `grade.ts` |
| V2 | **Live specular on top of the diffuse bake**: the bake is diffuse-only (manifest), which is why surfaces look matte up close. Add highlights only from the desk lamp and the window (analytic point and directional, GGX, no diffuse term) on glossy materials: desk varnish, monitor and frame glass, mug glaze, the basketball, laptop lid. Fade with the lamp state. A `shaderPatch.ts` hook on lightmapped materials, roughness per material name. | H | M | `engine/shaderPatch.ts`, `engine/lightmap.ts` |
| V3 | **Detail maps over the bake**: tiled CC0 micro-normal + roughness (Poly Haven / ambientCG plaster, wallpaper/paper fibre, wood grain, fabric), blended in by distance (full at <1.2 m, gone by 3 m) so walls, door and desk hold up when walking close (`ours-corner.png`). Triplanar or UV2-independent world-space mapping avoids UV work. | M-H | M | `shaderPatch.ts`, new `public/room/tex/detail/*` |
| V4 | **Dust motes in the lamp cone**: one instanced `Points` mesh (200–400 points), slow curl drift. Visible only inside the desk-lamp cone (cone test in the shader) and only when the lamp is on, with additive blending and a depth fade. Static under reduced motion. | M | S | `engine/ambient.ts` |
| V5 | **Idle camera breath** while the visitor is idle for 4 s and not reading: ±0.15° yaw/pitch at 0.07–0.11 Hz. Add subtle head-bob in sync with S5 footsteps (2–3 mm). Off under reduced motion. Keep the reading and DOM-anchored views drift-free, the way the reference does with a drift-free camera. | M | S | `engine/camera.ts`, `engine/walk.ts` |
| V6 | **Let practicals bloom**: the threshold of 4.0 linear keeps the string lights, lamp bulb and screens from glowing. Give emissive bulbs a higher emissive intensity (they're live meshes) rather than lowering the global threshold, so the window still doesn't bleed. Make the string lights **flicker very subtly per bulb** (±3 %, independent phases, like the existing night-light breath). | M | S | `renderer.ts` DEFAULT_BLOOM, `ambient.ts`, `props/leds` |
| V7 | **Split-tone the grade toward cool shadows**: `shadowTint` currently pushes green-brown, which flattens everything into amber. Try cool blue-teal shadows (moonlight) with the existing warm highlights, so the lamp pool reads warm *against* something. A quick A/B with `?grade=` variants. | M-H | S | `engine/grade.ts` GRADE |
| V8 | **Screens light the room** (runtime half of R1): until per-light bakes exist, fake it with a soft additive light-cookie quad or decal on the desk/wall in front of the monitor, TV and wall screen, coloured by a 1×1 mip of the screen's texture read every ~4 frames. This is the cheap version of the reference's best trick, and it makes the horror tape's flicker land in the room. | M-H | M | `props/tv/crt.ts`, `props/monitor`, `props/wall-screen` |
| V9 | **Volumetric light, very restrained**: a soft cone mesh under the desk lamp (fresnel and height falloff, about 3 % additive), visible only with dust (V4). Skip window god-rays at night. Raymarched volumetrics are not worth the cost here. | L-M | S | `ambient.ts` / lamp prop |
| V10 | **Verb hover labels** in place of the generic "everything here opens": `LAMP · SWITCH OFF`, `BOOK · READ`, `DRAWER · OPEN`, `CLOCK`, `BASKETBALL · BOUNCE`. Small, next to the cursor, no outlines. | M | S | `engine/picking.ts`, `components/room/Chrome.tsx` |
| — | **Not recommended**: DOF in free walk (the reference removed it, and it hides our detail; allow a mild one only in reading close-ups), SSAO/GTAO (AO is baked), SSR (cost and artefacts; V2 plus env maps cover the glossy cases). | | | |

### Visuals: Blender rebake (`room-src/`)

| # | Change | Impact | Effort | Where |
|---|---|---|---|---|
| R1 | **Bake per light group instead of two whole states**: separate diffuse lightmaps for (a) desk lamp, (b) ceiling and string lights, (c) window/moon/sky, (d) screens (monitor, TV, wall screen; pack three screens or three screen regions into RGB as luminance-only), plus an albedo or "room at zero" base. Recombine in `lightmap.ts` with runtime colours and intensities: the lamp switch becomes a blend of (a), screens light the room with their live colour (replacing V8), and the horror "red event" becomes a light tint instead of a grade pull. To save bytes, store groups as single-channel luminance where the light has one colour. | H | L | `room-src/build.py`, bake scripts, `lightmap.ts`, bake manifest schema |
| R2 | **Rebalance the light for contrast**: lower the world/fill so corners fall to a deep (not black) value, add a **cool moonlight** through the window (colour temperature around 7000–8000 K, soft), warm the desk lamp (2700 K) with a tighter pool, and let the string lights give small warm scallops on the wall. Aim for one bright warm pool, cool ambient, and dark corners; at present all are amber. Check value structure by desaturating a screenshot. | H | M | `room-src/layout.py` / lights, rebake |
| R3 | **Texel density where the walk path gets close** (walls by the door, the door, the desk top). Raise atlas resolution or give those surfaces their own atlas; V3 carries the micro detail. | M | M | `room-src/build.py` atlas packing |
| R4 | **Glossy hints in albedo/roughness exports**: export a roughness value per material into the glb so V2 knows which surfaces are varnished, glass or glaze, rather than a name table in code. | M | S | `room-src/lib/prop.py`, glTF export |

### Interaction

| # | Change | Impact | Effort | Where |
|---|---|---|---|---|
| I1 | **Every touch has a physical consequence plus a recorded sound**: drawer overshoot and settle (exists?), books tilt neighbours, the basketball rolls to a stop with a roll loop, the lamp head wobbles once on switch, and **the clock can be stopped** (tie S6 and the hands together). Small and physical, not menus. | H | M | `site/lib/room/props/*` |
| I2 | **Shared world state drives picture and sound together**: one `ambience` state (time/wind/events) owns both the window visuals (V1) and the outside bed and events (S3), so a car's headlight sweep across the ceiling (a soft additive quad moving across the ceiling) coincides with its pass-by sound. That pairing is the strongest single "it's alive" cue in the reference (its train). | H | M | new `engine/ambience-state.ts`, `audio.ts`, `ambient.ts` |
| I3 | **Loading parity**: check that `still.avif` is the exact first frame at the current camera, and consider an in-world progress indicator (for example on the wall screen) rather than chrome. | L-M | S | `site/lib/room/still.ts`, `components/room/Intro.tsx` |

### Suggested order
1. **This week (small effort, large gain)**: S1, S2, S4, S6, S10, V7, V4, V5, V6, V10.
2. **Next**: S3 + V1 + I2 together (the living window, audio and visuals as one), S5, S8, S9, V2.
3. **With the next rebake**: R2 (light contrast), then R1 (per-light maps, which also retires V8), R3/R4 with V3.

### Honest summary
Our post-processing and spatial maths are already at or above the reference. We are behind on three things: (1) **recorded, layered, ever-present sound with events**, (2) **lighting contrast and a believable living window**, and (3) **surfaces that hold up close (specular and detail on top of the bake)**. Because our room is walkable, positional sound (footsteps, a clock that gets louder as you approach, a window that opens up acoustically as you near it) can give us immersion the fixed-seat reference can't have.
