# Asset contract between room-src (Blender) and the web engine

Both sides build against this. Change it only through the orchestrator.

- Units: metres. Blender is Z-up; glTF export is Y-up (`export_yup=True`). Room origin: floor level at the inner room corner where the window wall (plane y = 0, runs along +X) meets the bench wall (plane x = 0, runs along +Y). +Z up. Seen from the home camera (which sits at +X, +Y looking at the corner) the window wall is on the LEFT of the picture and the bench wall on the RIGHT. `plan/room-spec.md` calls the x = 0 wall the "left wall": that is a name, not a screen side. The engine reads positions only from the glb and `cameras.json`, never hard-codes them.
- Geometry: `public/room/gl/room.glb` (static shell, furniture, static props) plus optional `public/room/gl/<prop>.glb` for lazily loaded props. Meshopt-compressed.
- UVs: `TEXCOORD_0` = material UV (may be unused). `TEXCOORD_1` = light-map UV, non-overlapping, inside one atlas.
- Node/mesh `extras` (Blender custom properties, exported with `export_extras=True`):
  - `prop`: string id from `plan/room-spec.md` (e.g. `reaction_timer`). Every mesh that belongs to an inventory object carries it. Picking resolves a hit to its `prop`.
  - `atlas`: string id of the light-map atlas this mesh uses (e.g. `shell`, `desk`). Absent means not light-mapped.
  - `live`: 1 if the mesh is lit live or emissive at runtime (screens, LEDs, glass); the engine gives it its own material by `mat` name.
  - `screen`: string id if the mesh is a display surface the engine draws into (e.g. `monitor`, `tv`, `laptop`, `timer_lcd`). UV0 of that mesh spans 0..1 over the display.
- Materials: glTF PBR base colour factor, roughness, metallic, and optional base-colour texture on UV0. The path-traced light comes only from the light map.
- Light maps: `public/room/bake/<atlas>.<state>.<ext>`, states `on` (lamp on) and `off`. `public/room/bake/manifest.json` lists each atlas: id, size, files per state, and the encoding the engine must decode (name plus numeric parameters).
- Cameras and frames: `public/room/gl/cameras.json`, written by `room-src/camera.py`, in glTF/three coordinates: `{ "home": {position:[x,y,z], target:[x,y,z], fov: <vertical degrees at 16:9>}, "frames": { "<prop>": {...} } }`.
- Loader still: `public/room/still.avif` and `still.jpg`, Cycles render from `home` at 2000x1125.
- Sky: `public/room/tex/sky.jpg` (from `room-src/ref/hero-bg.jpg`), drawn by the engine on a backdrop plane named `sky_backdrop` (`live`: 1) that sits outside the window.

- Reflections: light maps feed diffuse only in three.js, so metals and glossy surfaces need an environment map. `room-src` renders one equirect panorama per light state from the desk centre to `public/room/tex/env.<state>.jpg` (1024x512); the engine uses it as `scene.environment` (PMREM) with low intensity. Keep metalness modest on light-mapped meshes.

## Named parts for live props (added 2026-11-17)

A prop's moving or live parts are separate objects named `<prop>__<part>`, parented to the prop's main object (named exactly `<prop>`), and tagged with the same `prop` extra.

| Node | Convention |
|---|---|
| `clock__hour`, `clock__minute`, `clock__second` | Origin at the clock centre. At zero rotation the hand points to 12. In Blender the hand's local +Z points to 12 and local -Y points out of the face (so in glTF: +Y to 12, +Z out of the face). The engine rotates about the outward axis |
| `lamp__bulb` | Emissive, `live` 1. The engine dims it in the `off` state |
| `lamp__shade` | Light-mapped; nothing special |
| `reaction_timer__led` | Emissive, `live` 1, small. Off by default; the engine lights it |
| `reaction_timer__button` | The press button; the engine moves it down 2 mm along its local up axis on press |
| `drawer` | The locked drawer front is its own object so it can rattle a few mm along its pull axis (Blender local +Y points out of the drawer front) |
| `basketball` | Origin at the ball centre |
| `mug__steam` | Optional: a thin quad above the mug, `live` 1 |

Screen ids (`screen` extra, UV0 spans the display 0..1, +V up): `monitor`, `laptop`, `wall_screen`, `phone`, `tv`, `timer_lcd`. Screen meshes are `live` 1 and are single quads.

## Look pass 7 (2026-11-18): project books, window, TV reach origin, certificate removed

The `certificate` prop is gone (model, layout, camera frame, checks). A drone blueprint print hangs in its place (set dressing, not pickable). `room-src/build.py` ignores a `certificate` id still present in `src/room/manifest.ts`; `cameras.json` has no `certificate` frame.

Axes below are glTF/three (Y up). Blender local +Z is glTF local +Y; Blender local -Y is glTF local +Z.

### Project books (prop `books`)

Eleven books on the lower shelf, left to right as seen from the room, in the order of `src/lib/projects.ts`. Every node below carries `extras.prop = "books"`; the book a hit belongs to is its nearest ancestor (or self) whose name starts with `book__`.

| Node | Type | Convention |
|---|---|---|
| `books` | mesh | static: the two steel bookends and a short decorative stack past the right bookend. Parent of the eleven book nodes |
| `book__<slug>` | transform node (no mesh of its own) | Origin at the bottom centre of the book's footprint, on the shelf. Local +Y up the book, local +Z out of the spine toward the room, local +X toward the front cover (the viewer's right). The leaning companion (`teerbench`) carries its 8 degree lean in this node's rotation. Move/rotate this node to slide the book out |
| `book__<slug>__body` | mesh, child of the book node, identity transform | Spine, back board and page block. The page block is cream on its three open sides; its +X face (the first page, under the cover) is a flat cream face with the project title printed small. Light-mapped (atlas `props`) in both lamp states. Never merged with anything |
| `book__<slug>__cover` | transform node, child of the book node | Origin on the hinge line (where the front board meets the spine), at shelf level, axes parallel to the book node. Rotating it about its local +Y by a NEGATIVE angle opens the book (0 = closed; about -2.9 rad lies the cover flat open) |
| `book__<slug>__cover_mesh` | mesh, child of the cover node | The front cover board only (cloth outside, cream endpaper inside). Light-mapped |

The mesh nodes are separate children (not the named book node itself) because meshopt quantisation moves a mesh node's origin to its bounding-box centre; the two transform nodes keep the origins stated above. All 22 book meshes use the one material `paper_prints` (shared with the CV page and the wall prints): two draw calls per book. The engine must leave them out of its static merge.

Slugs, in shelf order, with thickness x height x depth in metres and cloth colour:

| # | slug | t x h x d | cloth |
|---|---|---|---|
| 1 | `bci-drone-controller` | 0.046 x 0.252 x 0.172 | terracotta |
| 2 | `gamified-rehab-cerebral-palsy` | 0.043 x 0.238 x 0.164 | teal |
| 3 | `iith-teer-device` | 0.047 x 0.258 x 0.176 | mustard, spine marked VOL. I |
| 4 | `teerbench` | 0.034 x 0.214 x 0.146 | mustard, VOL. II, leans 8 degrees onto #3 |
| 5 | `smart-helmet` | 0.041 x 0.242 x 0.166 | olive |
| 6 | `visual-reaction-timer` | 0.038 x 0.226 x 0.158 | cream |
| 7 | `applied-signal-processing-bci` | 0.045 x 0.246 x 0.170 | slate blue |
| 8 | `hydro-plantation-geotagging` | 0.043 x 0.239 x 0.164 | purple |
| 9 | `zerorisk` | 0.044 x 0.243 x 0.166 | navy, title in ember |
| 10 | `emergency-dashboard` | 0.046 x 0.248 x 0.170 | burgundy |
| 11 | `brainengine` | 0.048 x 0.254 x 0.174 | charcoal, title in ember, context CLASSIFIED |

The same list, with each book node's world position and hinge position, is in `cameras.json` under the top-level key `books` (array in shelf order: `index, slug, node, body, cover, cover_mesh, title, context, thickness, height, depth, lean_deg, cloth, position, hinge`).

Light: the book meshes cast no shadow and block no bounce light in the bake, and the buried-face pass ignores them, so the shelf under a book, the faces between two books and the first page under a cover are all lit; a removed book leaves no dark slab (and no contact shadow under the row).

Frames: `frames.books` (the eleven spines across about three quarters of the width, square on) and `frames.library` (the zone: the same row at about half the width).

### Window

| Node | Convention |
|---|---|
| `window__glass` | mesh, `live` 1, `extras.prop = "window"`: the two panes (one mesh). Pick target for the window. Was `window_glass` with no prop |
| `sky_backdrop` | unchanged; `tex/sky.jpg` unchanged |

`frames.window`: a camera on the room side looking square through the glass (position 1.6 m in front of the panes at their centre height, target on the glass). The engine pushes forward from it into the sky. Also `cameras.json` `nodes.window`.

### TV

| Node | Convention |
|---|---|
| `tv` | mesh: the TV body (light-mapped), prop `tv` |
| `tv_screen` | mesh: the screen quad, `screen` = `tv`, `live` 1, child of `tv` |
| `tv__reach_origin` | transform node (no mesh), child of `tv`, prop `tv`: at the centre of the screen surface; its local +Z points out of the screen into the room, local +Y up. `cameras.json` `nodes.tv` repeats its world position (`reach_position`) and outward direction (`reach_forward`) |

### Other new nodes

`string_lights__bulbs`: mesh, `live` 1, emissive (a string of small warm bulbs on the bench wall, lit in both lamp states; no prop).

## Look pass 8 (2026-12-01): a closed room for a walker, door, sky dome, collision

Axes as above (glTF, Y up). Nothing existing is renamed; these are additions.

### Shell

| Node | Convention |
|---|---|
| `walls` | unchanged name; now all four walls (window wall, bench wall, the whole side wall, and the front wall with the door opening). Light-mapped, atlas `shell` |
| `ceiling` | mesh, light-mapped (atlas `shell`), faces down at y = 2.7. Was a bounce-only box that was never exported |
| `skirting` | unchanged name; now on all four walls, broken by the door's architrave |
| `rug_fringe` | mesh, light-mapped (atlas `shell`): the rug's two tassel strips, split out of `rug` (which keeps its name and texture). No prop |
| `door_frame` | mesh, light-mapped (atlas `furniture`): linings, stop bead, architrave and an oak threshold round the door opening in the front wall (glTF z = -3.6), opening x 2.72 to 3.54, 2.04 high |
| `door` | mesh, light-mapped (atlas `furniture`): the closed leaf with its brass lever, keyhole plate and hinge knuckles; hinged on its x 3.54 edge, opens into the room. Static (no pivot node yet) |
| `door__gap_glow` | mesh, `live` 1, emissive warm strip behind the 12 mm gap under the door (the hall light). No prop |
| `sky_backdrop` | same name, same `tex/sky.jpg` on UV0, same emissive stand-in material; the mesh is now a dome segment (radius 10 m, centred on the window at its middle height, facing the room) instead of a flat plane. UV0 is linear in azimuth and elevation; the photo's middle cell is where the home camera saw it before. The engine's far plane (60) clears it |

No mesh in room.glb is bounce-only any more; every surface a walker can see is exported.

### Collision: `gl/collision.json`

Written next to `room.glb`, generated from the built meshes (`room-src/lib/walk.py`), glTF axes, metres:

    { "axes": "...", "radius": 0.25, "eye_height": 1.58,
      "room": { "x": [0, 3.9], "z": [-3.6, 0], "height": 2.7 },
      "boxes": [ { "id": "desk_long", "x": [min, max], "z": [min, max], "top": 0.75 }, ... ] }

One axis-aligned box per floor-standing obstacle (the L desk as two arms, chair, cabinet, Luca's bed
(the bed only, not the lead on the wall), the basketball, and every imported model flagged to
collide: the near-side day bed, nightstand, box stack and toolbox); `top` is its highest point. The walker's body is a 0.25 m circle; the engine inflates the boxes by it.
The closed door does not block (it is in the wall).

### Cameras

`frames.window` (look pass 7) stays; `cameras.json` `home` keeps its position, target and fov.

### Imported models

Models brought in through `room-src/lib/imported.py` (e.g. the near-side CC0 furniture, node names
prefixed `near_`) are ordinary light-mapped meshes: one node per model, `atlas` extra, no `prop`
unless given. Their materials are plain PBR (base colour texture on UV0 allowed).
