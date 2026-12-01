# State

| ID | Task | Status | Agent | Artifact | Judge result |
|---|---|---|---|---|---|
| T-001 | State files, kickoff asks | done | fable (orchestrator) | plan/STATE.md, DECISIONS.md, LICENSES.md, KICKOFF.md | files exist |
| T-002/3/6 | Portfolio baseline build and captures | n/a | - | - | Not applicable: standalone build, Portfolio repo untouched |
| T-004 | Blender toolchain proof, room-src/lib | done | opus | room-src/lib/, room-src/selftest.py, plan/reviews/blender-api.md | selftest exit 0, 30/30 checks; browser vs Cycles SSIM 0.9787 (1024), 0.9791 (2048). Ran on CPU only: system Blender has no CUDA/OptiX. GPU bake time and VRAM UNVERIFIED; lamp-off state never baked |
| T-201/202/209/211 | Engine core, Vite scaffold, capability gate, view switch, manifest skeleton, bench | done | opus | src/, .work/engine-smoke/ | typecheck 0, build 0, headless smoke all groups ok (placeholder + bake selftest fixture). Real-GPU behaviour UNVERIFIED |
| T-101 | Room layout spec | done | fable (orchestrator) | plan/room-spec.md | to be reviewed at T-104 |
| T-102/103 | Greybox + lighting sketch, 3 cameras | done | opus | room-src/greybox.py, .work/greybox/ | pending |
| T-104 | Gate A lenses 1, 2, 5 | done (owner sign-off NOT given) | fable (orchestrator) | plan/reviews/gate-a.md | 9 changes ordered |
| T-208 | Overlay UI: top bar, hover caption, paper sheet, loader, Pages styling | done, first pass | fable (orchestrator) | src/room/ui/, src/style.css, src/pages/pages.ts | typecheck 0; headless shots .work/shots/; look UNVERIFIED by owner |
| T-005 | Capture harness | done | fable (orchestrator) | scripts/room/capture.mjs | produces images |
| T-207 + screens/clock/lamp/ball/drawer modules | done | sonnet | src/room/props/ | typecheck 0, build 0, 7 unit tests pass, headless run1 clean on placeholder. Real model UNVERIFIED |

**PAUSED by owner 2026-11-17 15:40.** Nothing new launched after this point. Next step when resumed: on T-004's report, launch the production room build (greybox -> room.py/props, gate-A fixes from plan/reviews/gate-a.md, bake on/off, export, still, env panorama), then prop detail waves.

Open question for owner (raised at pause): use the official Blender 5.2.2 build in .work/tools/ for GPU (OptiX) baking? The greybox agent ran it; the pipeline agent was denied permission to run it and stayed on CPU.

**RESUMED by owner 2026-11-17 ("continue").** GPU build question not answered: proceeding on system Blender, CPU only.

| ID | Task | Status | Agent | Artifact | Judge result |
|---|---|---|---|---|---|
| T-203/205/210/301 | Production room build v1: room.py, furniture, props/<id>.py, layout, camera, lights, build.py, bake on/off, export, still, env, engine integration | running | opus | room-src/, public/room/ | pending |

## 2026-11-17 late — room v1 on localhost, pass 2 running
- Room build v1 done on GPU (official Blender, owner-approved): 126/126 checks, SSIM luma 0.917 vs Cycles still, 131 draw calls, ~4.3 MB before interactive. Shots: `.work/shots/final/`.
- Not owner-approved yet (gate A/B): first look is at http://localhost:3123/?room=1.
- Running in parallel: look pass v2 (walls/left side lift, wood grain, chair + hoodie, blind, lamp glow bar) and three prop-detail agents (bench hardware 7, desk/screens 11, personal 8).
- Next: when prop agents finish, one full rebuild + verify, fresh-context visual review, then content/sound/hardening.
- Unverified: real-GPU browser frame rate and feel, AVIF on real devices, 3 Hz flicker limit.

## 2026-11-18 — pass 3 running
- Look pass 2 + all three prop-detail agents done; full GPU build 126/126; shots `.work/shots/look2/`.
- Independent review: `plan/reviews/look2-review.md` — verdict "not ready": no focal point, lamp-off barely differs, window reads night, chair dominates, walls too cobalt, placeholder photos, zone cameras off, bake artifacts.
- Running: look pass v3 (lighting hierarchy, window, walls, chair, cameras, artifacts, sharpness) and prop fixes (rehab controller redesign, Luca board/frame prints, lego colours, book spines, lamp silhouette, etc.). Shots will land in `.work/shots/look3/`.
- Orchestrator: footer made quieter ("Detail: auto", lower opacity).
- Owner still has not given gate A/B verdict; needs from owner: Luca photos, portrait, real hardware photos (rehab controller, TEER), CV PDF.

## 2026-11-18 — look pass 3 landed
- Full GPU build 126/126, 0 console errors, 130 draw calls, ~5.0 MB before interactive. Shots `.work/shots/look3/` (compare_home.jpg, compare_zones.jpg).
- Lamp-off/on brightness ratio 0.387; clouds now second brightest; walls slate; chair turned; zone cameras redone; luca_bed has its own frame (manifest mapping removed by orchestrator).
- Open defects: white sparkle texels on lamp-shade and window-sash edges (bake.py/lamp.py); bright bar + blown rehab controller in the lamp pool; no visible bulb glow from home; About frame has 30% side wall; real Luca photos not yet used (exist in Portfolio repo public/images/luca, read-only copy possible); book titles placeholder.
- Next: small fix pass for the open defects, second independent review, then phase 4+ (content, sound, hardening). Owner gate A/B verdict still pending.

## 2026-11-18 — look pass 4 landed
- Full GPU build 126/126, 0 console errors, 133 draw calls, ~5.2 MB before interactive, off/on brightness 0.391. Shots `.work/shots/look4/`.
- Fixed: sparkle texels (window light linking, stitch hull clamp, sash bead crack), pool clutter, lamp glow skin, real Luca photos + owner photo (atlas `luca_photos.jpg`, sourced read-only from Portfolio repo thumbnails), About frame, bed frame, timer LED bloom, basketball in frame.
- Open: props atlas fill dropped to 18% (coarser prop light maps; `--fast` builds fail texels[props]); About frame subjects small; faint dots on blind roller; book titles placeholder; real-GPU frame rate untested; gate A/B owner verdict pending.
- Running: second independent review -> `plan/reviews/look4-review.md`.

## Look pass 5 + engine fixes (2026-11-18)

Full GPU build: 126 checks passed, 0 failed (`.work/look5/build_full2.log`). Verify: 0 console errors, 26/26 props pickable, 6/6 screens, timer through all five states (`.work/shots/look5/`, `.work/look5/verify_full2.log`).

- Lamp off: off/on ratio 0.549 (target 0.45-0.55, met). Pixels below L4 13.6% (target <10%, NOT met; was 60.6%). Corner above lamp L6.3, below the L8 aim.
- Budgets: 136 draw calls at home; 5.2 MiB before interactive; glb 3.6 MiB.
- Rebuilt: rehab controller (open fabric cuff), CV with real text, certificate text, book spines, Lego (bricks seated, gold band gone), under-desk content, left desk dressing, sky backdrop coverage, cork board moved to side wall above the bed.
- Cameras: photo_frame, monitor, books, CV, workshop, library, contact, about (30 mm equivalent, not 45) redone; all 30 frames validate.
- Engine (separate agent): sharp render after toggle, 0.48/0.42 s lamp fades, sky edge shader, quality tier climb-back, timer captures. Tests 7 + 8 pass.

Open:
- Under-L4 share in lamp-off (13.6%).
- Dotted highlights on lamp shade left silhouette (probably engine-side).
- Dog bed sliver bottom-left at 1440x900.
- Basketball frame still dark (mean L 17).
- Props atlas fill 18.8% (about 13,000 tiny islands).
- Certificate signature captions "Convener" / "Jury Chair" are invented: owner to confirm or supply.
- Unverified: real-GPU frame rate and look, mobile, AVIF on real devices.
- Third independent review: running (`plan/reviews/look5-review.md`).

## Look pass 6 + engine pass 6 (2026-11-18)

Third review (`plan/reviews/look5-review.md`): ready to show the owner as a first real look. Pass 6 acted on it.

Blender: full GPU build to staging via new `build.py --out DIR`, 126 checks passed, swapped into `public/room/` at 11:55 in one step (backup `.work/look6/public-room.before/`). Verify after swap: 0 errors, 43 shots in `.work/shots/look6/`.
- About: night light by the bed, cork board lowered 44 cm, `zone_about` reframed without the TV (mean L 23.5 -> 45.0).
- Window backdrop: blurred surround, no seam or red fill.
- Lamp off: ratio 0.556, below L4 12.1%, below L10 39.0% (was 52.0%), skirting and knee-hole no longer brighten when the lamp goes off. Corner above lamp L9.0.
- Rehab controller rebuilt as quilted open cradle; gold line under bench edge gone; Luca board dots were mesh cracks, fixed; portrait texels 714x1008; dog bed out of the home frame.

Engine: lamp-off state preloads in idle time (first toggle now about 0.45 s, was 1.2 s; costs about 1.1 MB after load); `ROOM_GL=hw` option in verify. Shade dots are a SwiftShader MSAA artefact, absent on a real GPU.

Open:
- Props atlas tiny-island merge not done (fill 19.5%).
- Skirting patch at home frame bottom-left (L67).
- `prop_luca_bed` rope toy cut by frame edge; `prop_luca_board` now bright (mean L 67).
- No lamp-off captures of zones or props.
- Portrait streaks are motion blur in the source photo: needs a different photo from the owner.
- Owner inputs: book titles, certificate signature captions, gate A/B verdict, real-GPU feel.

## Paused 2026-11-18 (owner: usage budget). Direction 2 in progress

Owner direction change is in `plan/DECISIONS.md` (last two rows); references in `plan/reference/direction2/`.

Done and live on :3123: sound (`audio.ts`), life pass (hover, hint, keyboard, flights, idle motion), light grade/grain (`grade.ts`, constants in `GRADE`), TV backrooms feed + red scare with reaching arm, window fly-through to the portfolio, falling/opening project books (need look-7 assets to show). Portfolio copied to `site/` (intro removed; `/` = room, `/home` = portfolio; `bash scripts/build-site.sh`; preview `next start` on :3124). Questionnaire: `plan/content/questions.md`. Code review: `plan/reviews/code-review-1.md`.

Resume in this order:
1. Look pass 7 (Blender): full bake FINISHED 15:15, `CHECKS: 123 passed, 0 failed`, `EXIT 0`, no Traceback (`.work/look7/build_full.log`). The set in `.work/look7/stage` is complete but NOT swapped and not yet looked at by anyone; `public/room/` is still the look-6 set. Follow `.work/look7/RESUME.md`: back up and swap into `public/room/`; run `ROOM_GL=hw node .work/build/verify.mjs .work/shots/look7`; look at it; check draw calls (22 book meshes) and bytes.
2. Code review fixes: `.work/fix1/RESUME.md`. Unverified: H2, M2, L2. Partial: H1, M4, L1. Not started: H3, M1, M3, M5, L5, L6, dispose/Escape-order checks.
3. Rerun `bash scripts/build-site.sh` after 1 and 2.
4. Rough edges: TV arm shape (stick fingers), opened-book first page, sky colour match at window hand-off, home orbit limits about 2 degrees.
5. Independent review of the direction-2 look; owner listen-test of sound.
Owner inputs still open: questionnaire answers, portrait photo, device photos, CV PDF; deploy needs a git repo rooted in this folder.

State at session exit (2026-11-18, about 15:20): no agents, builds or bakes running. Running servers: room dev server on :3123 (`npm run dev`, log `.work/dev.log`). Stopped: portfolio preview on :3124 (restart: `cd site && node node_modules/next/dist/bin/next start -p 3124`; rebuild first with `bash scripts/build-site.sh`). `.env.development.local` points the window at `http://localhost:3124/home`, so the window hand-off needs that preview running in dev. To resume in a new session: read this section top to bottom, then the three RESUME.md files (`.work/look7/`, `.work/fix1/`, `.work/site/`).
