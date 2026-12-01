# room-src

The room, built entirely from Python inside Blender: shell, furniture, every prop, the bake
lights, the cameras, the base-colour textures, the light-map atlases for both light states, and
the web export in `public/room/`.

Run everything headless. Every command that bakes or renders takes the shared lock, so only
one Cycles job runs at a time:

    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/build.py -- --still --env

## Which Blender

One setting, `ROOM_BLENDER`. Whichever Blender you start, `build.py` and every
`props/<id>.py` re-run themselves (same arguments, factory settings) in:

1. `ROOM_BLENDER=/path/to/blender` if it is set;
2. otherwise the official 5.2.2 build in `.work/tools/blender-5.2.2-linux-x64/blender`
   (OptiX/CUDA on the RTX 3050, working OCIO);
3. otherwise `/usr/bin/blender` (Fedora's build: CPU only, OCIO config fails to load).

`ROOM_BLENDER=/usr/bin/blender` forces the CPU build. The logic is
`lib.common.run_in_preferred_blender()`; the first log line says which Blender ran.

Cycles picks OptiX, then CUDA, then CPU (`lib.bake.setup_cycles`). On a GPU the defaults go
up: 2048 bake samples (CPU 256), `off` atlases at full size (CPU half), a 1024-sample still
(CPU 192) and 512-sample panoramas (CPU 96). Bakes run without adaptive sampling: it stopped
dim, bounce-lit texels early and the denoiser turned the rest into blotches on the walls. The
card has 4 GB: if a bake fails or comes back empty, that atlas is baked again with 512 px
tiles, then on CPU, and the log says so with a `WARNING` line; the next atlas starts on the GPU
again.

## Rebuild everything

    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/build.py -- --still --env

Prints one `PASS`/`FAIL` line per check, a timing line per stage, and exits 0 only when every
check passed. Useful options (full list at the top of `build.py`):

| option | what it does |
| --- | --- |
| `--fast` | quick look: 1024 px atlases, 32 samples, 500 px still |
| `--no-bake` | geometry, checks, cameras, UVs and export only; keeps the last light maps |
| `--only <atlas or prop id>` | re-bake one atlas (`shell`, `furniture`, `props`; a prop id or `dressing` maps to its atlas) |
| `--size 1024\|2048` | atlas size for the `on` state (default 2048) |
| `--off-size N` | atlas size for the `off` state (default `--size` on a GPU, half of it on CPU) |
| `--samples N` | bake samples per texel (default 2048 on a GPU, 256 on CPU) |
| `--states on,off` | which light states to bake |
| `--preview <name>` | lighting work: build, then two 960x540 Cycles stills from home (lamp on and off) in `.work/build/preview_<name>_<state>.png`, nothing else |
| `--out DIR` | write the web asset set into `DIR` instead of `public/room/` (see "Build to staging, then swap") |

Outputs: `public/room/gl/room.glb`, `gl/cameras.json`, `bake/<atlas>.<state>.avif` and
`bake/manifest.json`, `tex/` (base colours, `sky.jpg`, `env.on.jpg`, `env.off.jpg`),
`still.jpg` and `still.avif`. Intermediates (EXR masters, the `.blend`, `build_report.json`)
go to `.work/build/` and `.work/bake/`.

## Build to staging, then swap

The live page reads `public/room/` while you work. A build writes `room.glb` minutes before its
light maps, and a glb with the previous build's light maps is a scrambled room (new UV layout,
old atlases). So never build into `public/room/` while someone is looking at the page:

    S=.work/lookN/stage
    mkdir -p $S && cp -a public/room/. $S/          # --only and --no-bake need the last full set
    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/build.py -- --still --env --out $S
    # look at it before it is live: the dev server serves any folder through /@fs/ and the page
    # takes ?assets= in dev (src/main.ts), e.g.
    #   http://localhost:3123/?room=1&assets=/@fs/<absolute path, spaces as %20>/.work/lookN/stage/
    # .work/look6/snap.mjs (a few frames) and .work/look6/tools/mkverify.sh (a copy of
    # .work/build/verify.mjs pointed at the staging folder) do this headless
    cp -a public/room .work/lookN/public-room.before
    cp -a $S/. public/room/                          # the swap: one quick copy of the whole set

`room.glb`, `cameras.json`, the six `.avif` atlases, `manifest.json`, `tex/` and the stills belong
together; copy all of them or none. Intermediates still go to `.work/build/` and `.work/bake/`.

## Rebuild or review one prop

Each prop is one file, `props/<prop_id>.py`, built in its own local space (base centre at the
origin, front toward -Y). Run it on its own for the checks and a four-view sheet:

    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/props/<prop_id>.py

This writes `.work/props/<prop_id>/view1..4.jpg` and `sheet.jpg` (900x900 views) in about 10
seconds on the GPU (20 to 60 on CPU). Then put the change into the room with a props-only
re-bake:

    flock /tmp/room-gpu.lock /usr/bin/blender -b -P room-src/build.py -- --only props

## Add a prop

1. Add the id to `src/room/manifest.ts` (the build checks that every manifest id is built).
2. Write `props/<prop_id>.py` with `SPEC = {"id", "size": (w, d, h), "tris", "lm_density",
   "atlas": "props"}` and `build()` returning the objects. Name the main object exactly
   `<prop_id>`, parts `<prop_id>__<part>`, and tag them with `lib.prop.baked()` (light-mapped)
   or `lib.prop.live()` (emissive, glass, screens). A part that rotates in the browser is an
   empty pivot (`lib.prop.pivot()`) with the mesh as its child.
3. End the file with `if __name__ == "__main__": turntable.run(SPEC, build)` and iterate on it
   alone until the sheet looks right and the checks pass.
4. Put it in the room in `layout.py` (`PROPS[<prop_id>] = {"at": ..., "yaw": ...}`). Camera
   frames are solved automatically (`camera.py`); add a hint to `camera.HINTS` if the default
   framing is poor.
5. Rebuild (`--only props`, or everything).

## Files

| file | contents |
| --- | --- |
| `build.py` | the one command: build, checks, cameras, albedo, UV2, bakes, export |
| `layout.py` | every position in the room (room size, window, furniture, prop placements) |
| `room.py` | shell: walls, floor, skirting, window frame and glass, blind, rug, sky backdrop, bounce-only walls and ceiling (baked, never exported) |
| `furniture.py` | L desk with steel frame, drawer unit, chair and hoodie, two shelves, low cabinet |
| `props/<id>.py` | one file per manifest prop; `props/dressing.py` holds the unnamed desk clutter |
| `lights.py` | bake lights: lamp and window (state `on`), the dusk set (state `off`), hall spill, under-desk bounce, Luca's night light, near-black world |
| `camera.py` | home camera, prop and zone frames, orbit limits; every frame is validated by ray casts |
| `lib/` | geometry builder, materials, prop helpers and judge, bake/encode, checks, turntable; `weartex.py` draws the worn wall and floor textures, `prints.py` the print atlas (CV, wall prints, the project books' spines) |
| `ref/` | reference photos (and `hero-bg.jpg`, the sky) |
| `greybox.py` | the original greybox (kept for reference; it re-executes itself under another Blender, do not run it) |

## Timings

Full build, `--still --env`, both light states at 2048 px. GPU column: the official build on
the RTX 3050 (OptiX), 2048 bake samples per texel, 1024-sample still, 512-sample panoramas
(29 min). CPU column: `ROOM_BLENDER=/usr/bin/blender` on the 14-core CPU with
`--off-size 2048`, 256 adaptive bake samples, 192-sample still, 96-sample panoramas (29 min;
the bakes now run without adaptive sampling, so a CPU build takes longer than this).

| stage | GPU | CPU |
| --- | --- | --- |
| build (geometry, prop checks, buried-face pass) | 162 s | 248 s |
| cameras | 10 s | 17 s |
| albedo textures | 27 s | 64 s |
| light-map UVs | 91 s | 109 s |
| bake shell on / off | 226 s / 221 s | 198 s / 147 s |
| bake furniture on / off | 197 s / 194 s | 149 s / 138 s |
| bake props on / off | 264 s / 262 s | 207 s / 196 s |
| export | 2 s | 1 s |
| env panoramas (two states) | 27 s | 62 s |
| loader still (2000x1125) | 67 s | 211 s |

Look pass 6 full build on the GPU: 35 min (build 260 s, unwrap 158 s, six bakes 234 to 276 s,
still 108 s); 126 checks.

`--fast` (1024 px, 32 samples) takes about 8 minutes on CPU and is mostly the geometry stage
on a GPU (10 min in look pass 6). At 1024 px the props atlas keeps its 4 px margin round 13,000
islands and drops to about 42 texels/m, so `texels[props.on]` fails and small props show hot or
blocky texels: a `--fast` build is for crashes, cameras, the shell and the furniture, not for
judging props. One prop on its own (`props/<id>.py`) takes about 10 seconds on the GPU. Peak memory
during a bake: about 3.1 GB on the GPU path, 4.8 GB on CPU; the 2048 px atlases fit in the
card's 4 GB.

## Notes

* Colour management: Fedora's Blender cannot load its OCIO config (config 2.5, library 2.4), so
  there it reads 8-bit image textures as linear whatever their colour space says.
  `lib/surfaces.linear_twin()` gives Cycles a float, linearised copy of each sRGB texture (correct
  in both builds); the export swaps the original JPEG back in. Stills are tone-mapped in numpy with
  three.js's AgX (`lib/lmcodec.agx`), so they match the browser. Blender's own AgX (available in
  the official build) was tried on the same render and matches the browser less well: equal luma
  SSIM (0.917 vs 0.916) but RGB SSIM 0.868 vs 0.895 and mean error 8.0 vs 4.6 display codes; it is
  darker and warmer than three.js's AgX.
* Glass is IOR 1.0 with a clear-coat layer in the bake: bake rays cannot see through real
  refraction, and a refracting pane shifted the sky (the moon disappeared).
* Faces that touch other geometry (prop bottoms, backs on walls, the floor under the rug) or sit
  in a closed pocket (the desk under a laptop's feet, inside the hoodie) are deleted before
  unwrapping (`lib.prop.remove_buried_faces`): a face goes only when its cover reaches past it
  on every side (6 mm on the room shell, 2 mm elsewhere), so no crack opens where the two meet.
  Partly covered large faces are cut into a grid first (2 cm on the shell, 1 cm elsewhere), and
  what is left of the grids is merged back into large polygons. The room shell only loses faces
  under flush contacts (a hole there would show the void).
* The few texels still unlit after that (contact rims) are filled from their lit neighbours in
  the bake (texel invalidation, `lib.bake.bake_lightmap`); `texels[...]` reports how many and
  fails above 5 %.
* Light-map UVs: Smart UV Project, folded islands split, blown-up islands clamped, long islands
  cut into 2 m bands, packed into one atlas per group, and any face still sharing a texel moved
  to its own island. Seams are stitched only where both sides are at least 1.5 texels deep.
* Seam stitching may blend light, never invent it (look pass 4, `lib.lmcodec.stitch`): after
  the solve every texel is held inside the range of the island texels it is stitched with
  (+-0.25 stop). Unbounded, the solve pushed margin texels (a few percent of a footprint) up
  to the 64 cap, and they showed as white dots along sash edges and the lamp shade's rim.
  Margins are also refilled from every island texel after the contact-texel fill, so a wholly
  unlit thin island no longer gets a bright push-pull margin. `seams[...]` fails when more
  than 10 margin texels are 4x brighter than every island texel within 2 texels and brighter
  than 99 % of island texels.
* The window light (a large area light 1 cm behind the frame, radiance about 32) is linked away
  from the window, blind and roller (`lights.WINDOW_PARTS`); a dim `window_sky` light at the
  drawn sky's radiance lights those parts instead. At 1 cm the full light baked their thin edge
  faces 200x brighter than their faces, which read as dotted white lines.
* Screens light the desk in the bake with the colour the browser actually draws:
  `lib/palette.SCREENS` holds the mean linear colour of each live canvas times its intensity,
  measured headless. Re-measure if a screen module changes its look.
* Lamp off is a dusk room, not a black one (look pass 5, `lights.py`). The `off` state has its own
  lights: the window split into a warm lower and a cool upper half (spread 80 degrees, linked away
  from the frame and blind, which get their own dim light), a soft ambient panel over the whole
  front wall and one on the ceiling, a cool fill linked only to the floor, rug and furniture
  (walnut under a warm fill has almost no green, so almost no luminance), and two warm wall fills
  linked only to the walls and skirting; a neutral panel linked only to the walnut and black
  finishes (window frame, desk frame, pedestal, cabinet, black electronics) and a strip along the
  foot of the front wall linked to the low surfaces; and the moon and sky fill at a quarter and a
  half of their lamp-on power (each is one light per state, so the lamp-on bake is unchanged).
  Two faint warm panels under the desk (both states) keep the leg silhouettes and the cable tray
  readable. Each lift costs frame mean, which the off/on target caps: about 1 point fewer pixels
  under L 4 per 1 L of mean, so the share of near-black pixels stays near 13 % at off/on 0.55. Tuned on Cycles stills from `.work/build/room.blend`
  (about 3 s per state at 960 px), which tracked the browser closely in look pass 4.
* Env panoramas hide the bounce-only ceiling from camera rays (`build.render_env`): lit by the
  lamp it was a saturated yellow disc in `env.on.jpg`, and every metal edge and satin desk edge
  reflected it as a gold band. The desk frame is a dark satin powder coat (`palette.powder`).
* The sky backdrop texture is padded (`room.sky_texture`, `.work/build/tex/sky_padded.jpg`) and
  the plane is a 3x3 grid that keeps the photo where the home camera wants it. Look pass 6: the
  surround is a blur of the photo that widens with the distance from it, starting 56 px inside
  the photo's border (so there is no seam) and reaching 340 px above and below it and 96 px beside
  it a third of the way into the band. A blur that wide runs along the border, so the band keeps
  the border's slow colours (navy above, peach beside the cloud bank) and nothing streaks; the
  bottom then falls to a dusky slate taken from the photo, the top to a deeper navy. (Look 5
  carried the border pixels straight out with at most a 64 px blur: vertical streaks under the
  photo, a smear beside it, and a saturated red fill.) No camera ray through the window can reach
  the plane's edge: over all 30 frames at their orbit limits, at 16:9 and 16:10, the rays reach
  photo UV -0.57..1.64 in u and -0.72..1.09 in v, and the plane covers -1.12..2.12 and
  -0.89..1.89 (`.work/look5/skyuv.py -- <cameras.json>` on `.work/build/room.blend`).
* The props atlas fills only about 19 % of its texels: some 13,000 islands, 12,000 of them under
  6 texels across (Lego studs, book parts, the headset's cable), and every island pays a 4-texel
  margin, so padded island boxes already ask for about 62 % of the atlas. Recovering fill needs
  fewer islands (or a smaller margin for tiny ones), not a different packer setting.
  `.work/look5/tools/uvwaste.py` prints the per-object breakdown. Not done in look pass 6: the
  packer treats every island separately, so grouping the tiny ones needs a pre-packed block
  placed through a proxy island and mapped back after every repack (the overlap repair repacks up
  to 14 times); shrinking them instead frees about 15 % of the atlas, 7 % in texel density.
* Look pass 6, Luca's corner. The cork board hangs 44 cm lower and the bed stands under it, 32 cm
  out of the corner (its hook and lead stay on the back wall), because board, lead and bed at
  their old heights spanned 45 degrees from anywhere in the room and no 16:9 frame could hold them
  without the TV. The About frame now looks at the side wall. The bed is also out of the home
  frame at 16:9 and 16:10 (`.work/look6/tools/homevis.py` ray-casts the home frame for one prop).
  The corner's light is a plug-in night light on the side wall (`dressing.night_light`,
  `layout.NIGHT_LIGHT`): a live emissive dome, a 1 W point at it for the halo and a 5 W panel a
  hand off the wall for its reach, in both lamp states. The home camera never sees that wall.
* Look pass 6, lamp off. The low fill and the floor fill no longer light the walls or the
  skirting (the knee-hole wall and the skirting under the bench were brighter with the lamp off
  than on); the walls take a ceiling-level panel linked to them alone, so they are lit from the
  top down and the bench shades the wall under it. The under-bench bounces run at 0.6 with the
  lamp off. A saturated blue spot from the moon's side, linked to the window's own parts, puts a
  cool grey strip on the sill (the light map is diffuse: under a pale blue light walnut stays
  brown). With the lamp on, the moon is 2000 W, not 5000 (its patch on the long arm read as haze
  on the varnish), a warm panel linked to the drawer pedestal lifts the drawer close-up, and a
  soft spot lifts the basketball's. Measured in the browser (`.work/shots/look6`, look 5 in
  brackets): off/on mean 0.556 (0.549), pixels under L 4 12.1 % (13.6), under L 10 39 % (52);
  corner above the lamp L 9.0 (6.3), left wall 13.8 (8.9); skirting under the bench 13.7 on and
  11.0 off (13.4 and 23.7), knee-hole wall 24.1 and 15.1 (24.2 and 27.0), sill 18.8 off (12.9);
  lamp on, the pool, clouds and papers are where they were (134.6, 103.7, 93.8).
* Light tuning without a build: `.work/look6/tools/lx.sh <tag> <spp> <width> on,off '<json>'`
  re-makes the bake lights from the current `lights.py` on `.work/build/room.blend` and renders
  any frames (home, `@<frame id>` from a cameras.json, or explicit ones) in about 3 s each, with
  `LV` overrides in the JSON. `.work/look6/tools/ls.py on.png off.png` prints the off/on ratio,
  the dark shares and region means.
* The bench top's underside is cut flat (`furniture._cut_flat_below`): a bevelled lower front edge
  is a 4 mm strip of varnish seen at a grazing angle, and it mirrored the reflection panorama's
  rug as a gold line. Only the top edge is rounded now.
* T-junctions crack. `remove_buried_faces` cuts partly covered faces into a grid and merges what
  is left; a merged polygon joined to its holes by zero-width slits, or a whole cell beside a cut
  one, is triangulated by the exporter across corners that lie on its edges, and the hairline
  gaps show as dotted lines (Luca's board, below the cards). An object tagged `rb_no_merge` keeps
  its cut cells and has every face with more than four corners fanned from its centre.
* The photo atlas is 2048 x 1024 (`lib/photos.py`): the Luca prints in the left half as before,
  the owner's portrait at 714 x 1008 px in the right (it was 272 x 384 and magnified in its
  close-up). The motion blur in the portrait is the photograph's own.

* Look pass 7 (owner's direction 2: warm, worn, textured, lived-in; quick, not perfect). How
  materials reach the browser: small things are vertex colours on five shared finish materials
  (`lib/geo.py`); large surfaces carry a base-colour JPEG on UV0 inside the glb. So wear goes into
  those JPEGs, and there are no roughness maps (roughness is one number per material; the wood and
  the floor went from 0.4-0.5 to 0.6-0.7).
  * Walls: `lib/weartex.py walls` draws one 4096 x 1024 image, three strips at 376 px/m (back
    wall, bench wall, side stub); `room._wall_uv0` maps UV0 onto it. Aged ochre-grey wallpaper
    (stripe and lozenge repeat), uneven fading, damp, grime above the skirting, scuffs, water runs
    and a nicotine band under the ceiling, cracks, chips, and paler rectangles with tape ends
    where things hung (`weartex.GHOSTS`, in wall metres).
  * Floor: `lib/weartex.py floor`, 2048 px, worn oak boards with open gaps, knots, scratches, a
    worn path and dirt along the walls. The Cycles albedo bake of the old plank shader is gone.
  * Walnut (desk, shelves, cabinet): `surfaces._wood_wear` on top of the numpy wood: blotchy
    varnish, hairline scratches, dust on the tops, edges rubbed through to pale wood, stronger and
    more cup rings (`DESK_STAINS`).
  * Both textures are drawn by the system python and cached in `.work/build/tex/` (stamp =
    `WEAR_VERSION` and the file's mtime); `.work/look7/tools/woodtest.py` previews the wood wear
    without a build.
  * Print atlas (`lib/prints.py`) is 2048 x 2048: the CV, six wall prints (`dressing.wall_prints`,
    `layout.WALL_PRINTS`, each hung a few degrees off true with tape ends), and per project book a
    spine wrap (112 x 640), a cloth swatch and a title page. `python3 -P room-src/lib/prints.py out.jpg`
    writes it for a look.
  * Project books (`props/books.py`, contract in `plan/contract.md`): eleven separate books, each an
    empty at the foot of the book, a body mesh, a hinge empty and a cover mesh, all on the one
    `paper_prints` material. They are tagged `rb_skip` (the buried-face pass neither removes their
    faces nor counts them as cover, so the shelf under them stays whole) and have shadow and
    diffuse ray visibility off, so in the bake each book is lit as if alone: sliding one out in the
    browser uncovers lit faces, at the price of no contact shadow under the row.
  * The certificate prop is gone. `build.REMOVED` lists ids the manifest may still carry.
  * Light: the lamp cone is 96 degrees (70) at 400 W and 2250 K, the fill from behind the camera
    is a dim warm grey, the lamp-off wall fills are cut to about 40 % (the paper has three times
    the navy paint's albedo), and a string of small bulbs on the bench wall (`layout.STRING`,
    `dressing.string_lights`, `lights.py` `str_*`) glows in both lamp states.
  * `cameras.json` also carries `frames.window`, and the top-level keys `books` and `nodes`
    (node names and positions for the engine).
