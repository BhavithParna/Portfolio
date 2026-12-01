# Code review 1: the room engine (`src/`)

Reviewer: independent code review, 2026-11-18, 13:22 to 13:46 IST. Read-only; nothing in `src/` was edited.

Two other agents were editing `src/room/` throughout (audio, idle motion, hover hints, camera moves,
keyboard path). Line numbers below are as of the time given; `engine.ts` changed five times during the
review (13:25, 13:34, 13:45, 13:46), so its numbers are from the 13:47 copy. To keep probes stable against the
dev server's reloads, findings were re-run against a production build of the code as it stood at 13:38
(`vite build` into the session scratchpad, served on port 3199 by a static server; the dev server on
3123 was not touched). Real-GPU runs used `ROOM_GL=hw` (RTX 3050 laptop, ANGLE on OpenGL, headless
Chrome); the probe scripts are in `.work/review/` and their screenshots in `.work/review/out/`.

**When each file was read:** engine.ts 13:22 in full, 13:33 and 13:37 re-read in full, 13:47 line
numbers refreshed; lightmap.ts, loader.ts, net.ts, shaderPatch.ts 13:23 (unchanged since); camera.ts
13:23 (old 436-line version), pointer handlers re-read 13:35 (622-line version); quality.ts,
renderer.ts, picking.ts, capability.ts, events.ts, keyboard.ts 13:23 (keyboard.ts re-read 13:37);
main.ts, room-view.ts, ui/chrome.ts, ui/panel.ts, ui/loader.ts, ui/dom.ts 13:24 (panel.ts re-read 13:43);
manifest.ts, props/* 13:24 to 13:25 (reaction-timer re-read 13:34 and 13:44); bench.ts, pages/pages.ts,
lib/site.ts 13:26; placeholder.ts skimmed 13:26.

Verdicts: **CONFIRMED** = reproduced, or certain from reading the code. **PLAUSIBLE** = reasoned, not
reproduced.

Count: 3 high, 5 medium, 9 low (17).

---

## High

### H1. AVIF-only light maps, and the "no light maps" fallback never fires: a dark room on browsers that cannot decode AVIF

- **Where:** `public/room/bake/manifest.json` (each atlas lists one `.avif` per state, no other format);
  `src/room/engine/lightmap.ts:168-180` (the `.avif` then `.jpg` default list applies only when the
  manifest lists nothing for a state); `src/room/engine/loader.ts:155` and `:162`;
  `src/room/engine/engine.ts:998`.
- **Defect:** `prepareRoom` counts a mesh as light-mapped when it names a known atlas (`:162`), even when
  `lightMaps.attach()` failed because that atlas has no texture (`:155`), so the engine's hemisphere-light
  fallback (`lightMapped === 0`) cannot trigger once the GLB has atlas extras.
- **Scenario:** any browser whose `createImageBitmap` cannot decode AVIF (for example Safari on macOS 12
  and earlier, older Edge) passes the WebGL2 gate, every `*.on.avif` fails to decode, every atlas is
  missing, and the room renders with no light at all except the reflection environment. Reproduced by
  serving garbage for `/room/bake/*.avif` (`.work/review/gl.mjs avif`): mean frame RGB 10/8/10 against
  45/28/26 normally, `lightMapped: 161`, `atlasMissing: [props, shell, furniture]`, 0 hemisphere lights,
  no visible error. The same miscount leaves a mesh black when only one atlas 404s.
- **Verdict:** CONFIRMED.
- **Fix:** ship a lossless fallback per atlas and state (PNG of the same log2 8-bit codes) and list it after
  the AVIF in `bake/manifest.json`; count `lightMapped` only when `attach()` returns true, and light any
  mesh whose atlas is missing (per-atlas fallback rather than all-or-nothing).

### H2. Main-thread freezes of about 0.8 to 1.3 s during load and again about 1 s after "ready"

- **Where:** `src/room/engine/engine.ts:1003-1006` (room added to the scene; sky and environment started
  but not awaited), `:1052` (`compileAsync`), `:1219` (`start()` at mount, so `tick` renders during load),
  `:1158-1170` (`updateEnv` sets `scene.environment` whenever the PMREM is ready).
- **Defect:** the frame loop renders the half-loaded scene while `compileAsync` is pending, and the
  reflection environment and the sky material arrive after `ready`, so every lit material is compiled a
  second time, synchronously, inside a frame.
- **Scenario:** measured with `.work/review/perf.mjs` on the 13:38 build (hw GPU): one frame of 818 ms
  CPU during the `compile` stage (the loader's hairline stops); `ready` at 1.32 s; `scene.environment`
  set at 2.29 s with a frame of 774 ms CPU (programs 35 to 47); sky material at 2.56 s with a 246 ms
  frame (the window first shows the exported stand-in, then pops to the photo). An earlier dev-server run
  gave 1267 ms, 1183 ms and 190 ms. The second freeze lands just after "Come in" appears, which is when a
  visitor clicks it; plan 4.6 asks for p95 frames under 20 ms.
- **Verdict:** CONFIRMED.
- **Fix:** await `loadEnv('on')` and `applySkyBackdrop()` (48 KB and 215 KB) before compiling, and keep
  the room out of the rendered scene until the compile resolves (compile it with
  `compileAsync(room.root, camera, scene)`, then `scene.add`), or skip `rr.render` in `tick` until the
  load has finished.

### H3. While the reaction timer is open, Enter and Space are taken from the sheet's buttons and links and the view switch

- **Where:** `src/room/props/reaction-timer/index.ts:140-147` (window `keydown` listener added at `:177`).
- **Defect:** once the timer is the active prop, `onKey` calls `preventDefault()` on every Enter/Space
  whose target is not inside `.foot` or `.bar`, which cancels the default action of whatever has focus.
- **Scenario:** a keyboard visitor opens the reaction timer (pointer, or its list item and Enter), Tabs to
  "Back · Esc" in the sheet and presses Enter: the sheet stays open and the timer starts a trial
  (`B_afterEnterOnBack`: sheet still `reaction_timer`, timer `waiting`). Enter on the "Pages" switch does
  nothing (`B_afterEnterOnViewSwitch`: view still `room`). "The full page" link in the sheet is cancelled
  the same way (by reading). Escape still works. `.work/review/keys2.mjs`, 13:38 build. (The `.bar` and
  `.foot` exemption arrived at 13:30 during this review; before it the top bar's links were swallowed
  too.)
- **Verdict:** CONFIRMED.
- **Fix:** press only when the key event is not aimed at an interactive element, for example
  `if (e.target instanceof Element && e.target.closest('a, button, input, select, textarea, [role="button"]') && !e.target.closest('[data-prop="reaction_timer"]')) return;`,
  or listen on the timer's own list item and the canvas instead of `window`.

## Medium

### M1. Enter or Space on "Read the pages instead" enters the room

- **Where:** `src/room/ui/loader.ts:54-60`.
- **Defect:** the loader's window `keydown` handler treats any Enter or Space as "Come in" once the room is
  ready, whatever element has focus, and its `preventDefault()` cancels that element's click.
- **Scenario:** the room finishes loading, the visitor Tabs from "Come in" to "Read the pages instead"
  and presses Enter (or Space): the loader leaves and the room is shown; the view stays `room`
  (`A_afterEnter`, `A_afterSpace` in `keys2.mjs`). This is the opt-out a keyboard visitor who does not
  want the 3D view would use.
- **Verdict:** CONFIRMED.
- **Fix:** act only when the target is the "Come in" button or `document.body`
  (`if (e.target !== enter && e.target !== document.body) return;`).

### M2. After a WebGL context restore the reflection environment is empty

- **Where:** `src/room/engine/engine.ts:1136` (keeps only the PMREM render target's texture),
  `:1143` (the load promise is cached per state), `:891-900` (the restore handler re-sizes and restarts but
  rebuilds nothing).
- **Defect:** PMREM output lives only in a GPU render target; after a restore three re-creates it empty,
  and `envLoads` stops the environment from being filtered again.
- **Scenario:** a GPU reset (driver update, sleep/wake, another tab exhausting the GPU) and restore:
  every glossy surface (window glass, metal, screens' surrounds) loses its reflections for the rest of the
  session. `.work/review/gl.mjs ctx`: after restore the frame differs from the frame with
  `scene.environment = null` by a mean of 0.055 per channel, against 1.53 between two normal frames (and
  2.66 from the pre-loss frame).
- **Verdict:** CONFIRMED.
- **Fix:** on `webglcontextrestored`, clear `envTextures`, `envLoads`, `envShown` and `pmrem` so
  `updateEnv` filters the environment again (the JPEGs are cached by the browser).

### M3. Auto quality drops to its lowest step on any device whose frame rate is capped below 50 Hz

- **Where:** `src/room/engine/quality.ts:105` and `:200` (and the comment's "vsync at 60 Hz" assumption at
  `:107-110`).
- **Defect:** the governor judges speed from the rAF interval alone (median above 20 ms = slow), so a
  display or power mode that caps rAF reads as a slow GPU.
- **Scenario:** an iPad in Low Power Mode or a laptop browser in battery saver (rAF at 30 Hz), or a 48 Hz
  panel: frames cost 3 ms, yet Auto steps to cap 0.75 with MSAA off and SMAA on within about 10 s and stays
  there, because a 30 Hz window is never "good". `node --experimental-strip-types
  .work/review/quality30.mjs`: 60 Hz stays at step 0; 30 Hz (DPR 1 or 2) and 48 Hz end at step 4, cap
  0.75. Lowering resolution cannot raise a capped frame rate, so this is pure loss of sharpness. At 50 Hz
  the median sits exactly on the 20 ms line and jitter decides.
- **Verdict:** CONFIRMED (governor behaviour); which devices cap rAF is PLAUSIBLE per device.
- **Fix:** estimate the refresh interval (lowest stable interval over the first seconds) and treat a
  window as slow only when frames miss it by a margin and the frame's own cost (`cpuMs`, or a GPU timer
  query where available) is high.

### M4. A missing `room.glb` in production shows the developer placeholder room

- **Where:** `src/room/engine/engine.ts:949-963` (`load()`, the `if (!root)` branch).
- **Defect:** a 404 (or an HTML fallback page) for `room.glb` silently switches to `buildPlaceholder()`,
  with the normal "Come in" flow.
- **Scenario:** a deploy that misses `public/room/gl/room.glb`, or a CDN that serves its SPA page for it:
  the visitor is shown the grey-box test room as if it were the site (`.work/review/gl.mjs glb404`:
  `ready: true`, `source: placeholder`; screenshot `.work/review/out/glb404-home.png`).
- **Verdict:** CONFIRMED.
- **Fix:** use the placeholder only for `?debug=boxes` or `import.meta.env.DEV`; otherwise emit `error`
  so the loader shows its message and the "Read the pages instead" button.

### M5. Failures after the visitor has entered are silent

- **Where:** `src/room/engine/engine.ts:881-887` (`contextlost` emitted, nobody listens; grep finds no
  consumer), `:841-844` (render failure emits `error`); `src/room/ui/loader.ts:77-81` (the only `error`
  consumer, removed 1.2 s after entry).
- **Defect:** no UI reacts to a lost context or a render failure once the loader is gone.
- **Scenario:** the context is lost and not restored (Chrome stops restoring after repeated GPU crashes),
  or `render()` throws: the canvas goes blank or freezes, the hover caption stays up, and there is no
  message and no route to Pages. `.work/review/lost.mjs`: the frame turns to the plain navy background
  (mean RGB 12/26/44), no status element, view still `room` (`out/lost-after.png`). If `error` fires while
  the loader is in its "ready" state, "Come in" is hidden but a click on the loader still enters the
  stopped room.
- **Verdict:** CONFIRMED.
- **Fix:** have the room view listen to `contextlost`, `contextrestored` and `error`: show a short note
  ("Restoring the room…"), and after a few seconds without a restore (or on `error`) offer Pages or switch
  to it.

## Low

### L1. Each pointer press on the reaction timer rebuilds its sheet and re-flies the camera

- **Where:** `src/room/engine/engine.ts:348-354` (`onTap` calls `select()` on every click),
  `:568-579` (`focusProp` re-emits `frame` and calls `rig.flyTo` even when the prop is already active);
  `src/room/ui/panel.ts:167` (`select` → `show` rebuilds).
- **Defect:** a click on the prop that is already open is treated as a fresh selection.
- **Scenario:** playing the timer with the mouse (about ten presses for five trials): every press replaces
  the sheet's DOM, replays its entrance animation, moves keyboard focus to the sheet title and starts a
  camera flight back to the frame (`.work/review/timerclick.mjs`: `sheetRebuilt: true` after each click,
  focus on `sheet-title`).
- **Verdict:** CONFIRMED.
- **Fix:** in `onTap`, when `result.propId === activeProp`, forward the pointer event and skip `select()`;
  and let `show()` return early when the same prop's sheet is already open.

### L2. Reaction times from a mouse include the time the button is held

- **Where:** `src/room/engine/camera.ts:612` (tap fires from `pointerup`, passing that event),
  `src/room/engine/engine.ts:353`, `src/room/props/reaction-timer/index.ts:208`
  (`press(e.originalEvent?.timeStamp)`).
- **Defect:** the press time used for a mouse or touch press is the `pointerup` timestamp, while the
  keyboard path uses `keydown`.
- **Scenario:** a visitor reacts at 250 ms and releases the button 90 ms later: the LCD shows about 340 ms;
  keyboard results for the same reaction read 250 ms.
- **Verdict:** CONFIRMED (from reading).
- **Fix:** pass the drag's `t0` (the `pointerdown` timestamp) through `onTap` and use it as the press time.

### L3. The Pages view drops content the room has

- **Where:** `src/pages/pages.ts:29-40`, `:93-99`.
- **Defect:** About and Library list only object labels; manifest notes (books, TV, speaker, Lego, mug,
  basketball, CV), the Luca photo-wall link (a `note.link` on an `about` entry, not a `link` entry) and
  `ABOUT.facts` are not rendered.
- **Scenario:** reduced-motion, no-WebGL and phone visitors (all routed to Pages) cannot reach the Luca
  page or read the notes that room visitors see.
- **Verdict:** CONFIRMED (from reading).
- **Fix:** render each entry's `note` (title, body lines, link) and `ABOUT.facts` in Pages.

### L4. Disposing the room while `compileAsync` is pending throws an uncaught TypeError

- **Where:** `src/room/engine/engine.ts:1052` with `dispose()` at `:1229-1256`.
- **Defect:** three's `compileAsync` polls `properties.get(material).currentProgram.isReady()` every 10 ms
  with no cancellation; after `disposeObject3D` and `renderer.dispose()` the entry is empty.
- **Scenario:** the visitor clicks "Read the pages instead" during the compile stage:
  `pageerror: TypeError: Cannot read properties of undefined (reading 'isReady')` (`gl.mjs compile`, hw
  GPU; SwiftShader has no `KHR_parallel_shader_compile` and does not hit it). Console noise only.
- **Verdict:** CONFIRMED.
- **Fix:** replace `compileAsync` with `renderer.compile()` plus an abortable poll of
  `renderer.properties.get(m).currentProgram?.isReady()` that stops on the abort signal.

### L5. Keyboard focus falls to `<body>` when the visitor comes in

- **Where:** `src/room/ui/loader.ts:37-47`.
- **Defect:** `leave()` hides the focused "Come in" button without moving focus anywhere.
- **Scenario:** after Enter on "Come in", `document.activeElement` is `BODY` at once
  (`keys2.mjs afterComeIn`); a screen-reader user is left nowhere and the next Tab starts from the top.
- **Verdict:** CONFIRMED.
- **Fix:** before hiding the loader, move focus to the first top-bar link or a labelled room region.

### L6. Debug hooks ship in production

- **Where:** `src/main.ts:89-108` (`window.__roomApp`: `show`, `strictRemount`, the handle with
  `debug.scene`, `renderer`, `loseContext`); `src/room/props/reaction-timer/index.ts` `frame()`
  (`data-hold-phase` freezes the timer's clock).
- **Defect:** test hooks are not gated on `import.meta.env.DEV` (confirmed present in the built
  `index-*.js` and `room-view-*.js`).
- **Scenario:** no secret is exposed, but any script on the page (an extension, a future embed) can drive
  or break the room, and the hooks are public API by accident. `?assets=` is correctly dev-only.
- **Verdict:** CONFIRMED.
- **Fix:** gate them on `import.meta.env.DEV` or an explicit `?debug` flag that the capture scripts pass.

### L7. `ready` never settles if the first render throws

- **Where:** `src/room/engine/engine.ts:840-845`.
- **Defect:** the render-failure branch stops the loop and returns before `resolveFirstFrame`, so a
  failure before the first frame leaves `handle.ready` pending for ever.
- **Scenario:** a shader that fails to link on one GPU: the loader shows the error, but `runBench` and
  anything else awaiting `ready` hang.
- **Verdict:** CONFIRMED (from reading).
- **Fix:** call `resolveFirstFrame(false)` in the catch branch.

### L8. Unhandled AbortError rejections from the lamp

- **Where:** `src/room/props/lamp/index.ts:27-28` (`void ctx.preloadLightState('off')`,
  `void ctx.setLightState(...)`).
- **Defect:** both promises reject with `AbortError` when the room is disposed while the off maps load,
  and nothing catches them.
- **Scenario:** hover the lamp, then switch to Pages within a second: "Uncaught (in promise) AbortError"
  in the console.
- **Verdict:** PLAUSIBLE (the rejection path is certain from reading; not reproduced).
- **Fix:** `.catch(() => undefined)` in the lamp, or have `preloadLightState` swallow `AbortError`.

### L9. Picking raycasts about 196,000 triangles without an acceleration structure

- **Where:** `src/room/engine/picking.ts` `pick()` (pickables, then occluders, up to 30 times a second).
- **Defect:** merged static meshes have room-sized bounding spheres, so the occluder test walks every
  triangle on every pick.
- **Scenario:** `.work/review/pickcost.mjs`: 102 pickables (126,831 triangles) and 23 occluders (68,809);
  frame CPU with the pointer still: median 3.1 ms, max 5.3 ms; moving: median 2.9 ms, p90 4.9 ms, max
  15.7 ms on this machine's fast CPU. A CPU three or four times slower would see 50 ms spikes while
  hovering.
- **Verdict:** PLAUSIBLE (cost measured here; impact on slow CPUs reasoned).
- **Fix:** keep occluders unmerged for picking (or simplified proxies), or add a BVH (three-mesh-bvh).

---

## Checked and found sound

- Mount, dispose, mount (`strictRemount`) and Room/Pages/Room churn during load: one canvas, one host,
  one keyboard list, no console errors (`gl.mjs remount`).
- Unmount during fetch, GLB parse and light-map load: aborts cleanly; `disposeObject3D(root)` covers a GLB
  that resolves after dispose.
- Lamp races: off then on before the off maps exist, on during the off fade, quality tier change mid-fade:
  `uLightMix` ends at 0 each time (`lamp.mjs`). Light-map shader anchors exist in three r185; the per-atlas
  decode, centroid UV and env-diffuse removal patch as intended; light maps are read as data
  (`NoColorSpace`, no colour conversion, no premultiply), sky and environment as sRGB.
- Governor hysteresis (climb probation and ceiling) behaves as documented at 60 Hz.
- Query flags: only `plain`, `room`, `bench`, `debug` are read in production and none reaches HTML; no
  `innerHTML` anywhere in `src/`.

## Fixed by the other agents during this review (re-run on newer code)

- Top-bar zone links did not update `aria-current` (13:28: frame `library`, current still "Home"); fixed
  by `goPlace` and the `zone` event (13:34).
- Escape from a sheet opened from the keyboard list handed focus back to the list item, which re-focused
  the prop (nav stuck on "Workshop" at home; the reaction timer kept capturing keys at home); fixed by the
  13:34 keyboard path (`reveal`, `closeActive`).
- Enter on the reaction timer's list item started a trial instead of opening its sheet; fixed at 13:34.

## Not reviewed, and why

- `src/room/engine/audio.ts`, `ambient.ts`, `flight.ts`, `clearance.ts`, `focus-order.ts`, the flight half
  of `camera.ts`, and the hover-hint and attract code in `picking.ts` and `chrome.ts`: new or mid-edit by
  the other agents during the review (brief: do not flag half-finished work).
- CSS (`style.css`, `ui.css`) beyond the canvas, `sr-only` and loader rules; `lib/projects.ts`;
  `placeholder.ts` beyond a skim (dev scene); `scripts/`.
- Not run: real Safari or Firefox (AVIF and `createImageBitmap` option support were simulated, not
  observed), real low-power or 30 Hz devices, a screen reader, devicePixelRatio changes from moving a
  window between monitors, hidden-tab behaviour under real throttling, and devices without
  `EXT_color_buffer_float` (the composer and bloom use half-float targets with 4x MSAA; untested where that
  extension is missing). Context loss during the compile stage was tried once and recovered.
