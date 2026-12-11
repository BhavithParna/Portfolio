# Library assets, version 3: space (2026-12-11)

Status: DONE (2026-12-11). Total added weight 7.7 MB (sky 3.36, Moon 1.86, materials 2.46, models 0.04). Nothing under `site/components` or `site/app` was touched; v2 files are unchanged.

Textures: `site/public/textures/space/` (sky, Moon) and `site/public/textures/library/v3/` (materials). Models: `site/public/models/library/v3/`. Stills: `.work/shots/space-assets/`. Licences: `plan/LICENSES.md`. Test viewer: `.work/space-assets/viewer.html` + `shoot.mjs`.

## Sky: the real Milky Way (NASA SVS Deep Star Maps 2020, galactic coordinates)

| File | Size | Use |
|---|---|---|
| `textures/space/milkyway_8k.webp` | 8192 x 4096, 2.54 MB | desktop background |
| `textures/space/milkyway_4k.webp` | 4096 x 2048, 0.73 MB | phones / any GPU with `maxTextureSize < 8192` |
| `textures/space/milkyway_1k.webp` | 1024 x 512, 0.09 MB | environment lighting (PMREM) only, never as the visible background |

- Projection: equirectangular, galactic coordinates. The Milky Way band runs along the image equator; the galactic centre is the image centre. Large and Small Magellanic Clouds sit below the band, right of centre.
- three.js: `t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; scene.background = t`. With the default orientation the galactic centre is in the **+X** direction (camera looking along +X sees the bright core), anticentre −X, galactic north pole +Y. Turn it with `scene.backgroundRotation` (Euler, three r162+) to tilt the band diagonally across the frame, checked: `backgroundRotation.set(0, Math.PI/2, 0)` puts the core straight ahead of a camera looking down −Z (`.work/shots/space-assets/sky_rotated_test.png`); add a Z component (e.g. 0.4) to tilt the band. Rotate the PMREM environment the same way (`scene.environmentRotation`).
- Already tone-mapped for display (asinh stretch, black point, faint-star grain folded into the glow, saturation 1.35): put it on with `scene.backgroundIntensity` 0.7 to 1.0 and do NOT let it be tone-mapped twice (backgrounds are not affected by `toneMapping` in three, which is right). If the scene's exposure is raised, lower `backgroundIntensity` to keep the sky black.
- Pick the file at runtime: `renderer.capabilities.maxTextureSize >= 8192 && !isMobile ? 8k : 4k`. Set `anisotropy` to the max and keep the default mipmaps (stars stay crisp at a 45 to 65 degree field of view; checked at 60 degrees).
- For IBL use `milkyway_1k.webp` through PMREMGenerator with `scene.environmentIntensity` about 0.15 to 0.3: the sky alone is a very dim, warm light; the key light must come from a directional "sun" or lamps.

## Moon: NASA SVS CGI Moon Kit (LRO LROC colour, LOLA elevation)

| File | Size | Use |
|---|---|---|
| `textures/space/moon_color_4k.webp` | 4096 x 2048, 0.99 MB | colour (sRGB) |
| `textures/space/moon_color_2k.webp` | 2048 x 1024, 0.24 MB | phone fallback |
| `textures/space/moon_normal_2k.webp` | 2048 x 1024, 0.63 MB | tangent-space normal map (OpenGL/+Y north), linear, relief exaggerated 4x |

- Equirectangular, centred on 0 degrees longitude, east to the right, north up. Made for `THREE.SphereGeometry(r, 128, 64)` (no tangents needed; three derives them).
- Material: `MeshStandardMaterial({ map: color, normalMap: normal, normalScale: (1,1), roughness: 1, metalness: 0 })`; set `color.colorSpace = SRGBColorSpace`, `normal.colorSpace = NoColorSpace`, `wrapT = ClampToEdgeWrapping` on both. `normalScale` 0.6 to 1.5 to taste; 1.0 already reads crisp at the terminator.
- Orientation: with `mesh.rotation.y = -Math.PI / 2` the Earth-facing near side (maria, Tycho) faces +Z. Rotation 0 shows the western limb.
- Light it from the side (a directional light 70 to 90 degrees off the view axis, intensity 2.5 to 3.5 with ACES) so craters read along the terminator; add almost no ambient (0.03 to 0.05) so the night side stays black.
- Checked: craters render as bowls (lit wall away from the light), not domes.

## Book cover, page and paper materials (`textures/library/v3/`, all 1024 px, tileable, webp)

Each set is `<name>_color.webp` (sRGB), `<name>_normal.webp` (OpenGL, linear), `<name>_rough.webp` (greyscale, linear). Colour maps of cloth and leather are **neutral grey** (mean about 0.72 sRGB): tint with `material.color`.

| Set | Source | Sizes (color / normal / rough) | Notes |
|---|---|---|---|
| `book-cloth` | Poly Haven `book_pattern` (real bookbinding cloth, one tile = 0.30 m) | 412 / 177 / 421 KB | Fine linen weave. On the book's cover UVs use `repeat (1.23, 0.82)` for true scale; 2x that for a finer weave. Roughness map already right (about 0.8). |
| `book-leather` | ambientCG `Leather037` | 4 / 295 / 225 KB | Smooth leather with pebbled grain; the colour map is flat grey (grain lives in normal + roughness), so you can skip it and just set `color`. Use `repeat (2.7, 1.8)` on the cover UVs. |
| `paper` | ambientCG `Paper002` | 64 / 81 / 6 KB | Warm off-white, for the `endpaper` material (pastedowns, first/last leaf). Repeat 1. |
| `page-edge` | made here (procedural, 128 leaves per tile, paper fibre from Paper002) | 58 / 50 / 21 KB | For the `pages` material. Leaves run along **U** and are stacked along **V**. Repeat (1, 1) gives 128 leaves across the block (0.29 mm each); raise `repeat.y` for finer leaves. Off-white already; tint lightly if needed. |

In three r152+ every map has its own `repeat`/`offset`, so the cover atlas (title artwork) can stay at repeat 1 while the cloth normal/roughness maps on the same material tile at their own scale. Set `wrapS = wrapT = RepeatWrapping` and `anisotropy` 8 on the tiled maps.

## Platform and metal (`textures/library/v3/`)

| Set | Source | Size | Use |
|---|---|---|---|
| `stone-black` (2048 px) | ambientCG `Marble016`, colour darkened to 55% so the white veins are restrained | 453 / 8 / 55 KB | Polished black marble. `MeshStandardMaterial` (or Physical with `clearcoat 0.6, clearcoatRoughness 0.08` for a wet polish), roughness map as is (mean about 0.11), metalness 0. ambientCG gives no physical size; one tile per 0.8 to 1.2 m of platform looks right (veins a few cm wide). Needs an environment map to read as polished: use the 1K Milky Way PMREM plus a key light. |
| `wood-dark` (v2, kept) | `textures/library/wood-dark_*` | unchanged | Alternative platform. |
| `brass-brushed` (normal + rough only) | ambientCG `Metal009` (brushed metal) | — / 29 / 69 KB | Brushed brass: `color #c9a15a, metalness 1`, roughness map, normal map. Brush direction runs along U. Best of the two metals. |
| `brass` (color + normal + rough) | ambientCG `Metal048B` | 19 / 2 / 14 KB | Polished, slightly worn gold-brass; near mirror, so it needs the environment map. |

## Models (`models/library/v3/`, meshopt; load with GLTFLoader + MeshoptDecoder)

### `book.glb` (24.5 KB, 1112 tris): v2 book with real UVs and bevels
- Same size (0.044 x 0.245 x 0.168 m), origin (bottom centre), axes (spine to +Z, front cover on +X), node names and hinge empties as v2: `book` > `spine`, `pages`, `headbands`, `book_cover` (empty at (0.022, 0, 0.073)) > `cover_front`, `book_back` (empty at (-0.022, 0, 0.073)) > `cover_back`. Open the cover by rotating `book_cover` about Y by a negative angle. Meshes with two materials load in three as a Group with child meshes (`cover_front` > two Mesh children), so find meshes by `material.name`, not node name.
- Bevels: boards 0.8 mm (2 segments), page block 0.6 mm, spine shell 0.4 mm; weighted normals keep the flat faces flat.
- Materials: `cover` (outside and edges of both boards), `spine` (spine cloth), `pages` (head, tail, fore-edge of the block), `endpaper` (inside of the boards, first and last leaf, inside of the spine), `headband`.
- **Cover atlas** (used by `cover` and `spine`; three.js / glTF UV space, origin at the TOP-left, v down; give the atlas texture `flipY = false`). Laid out like a printed book jacket, left to right back | spine | front, full height, aspect 1.506 : 1 (e.g. 2048 x 1360):

| Region | u | v | Orientation |
|---|---|---|---|
| back cover | 0.000 to 0.425 | 0 (head) to 1 (tail) | upright when viewed from −X; spine side at u = 0.425 |
| spine | 0.425 to 0.575 | 0 (head) to 1 (tail) | back-cover side at u 0.425, front-cover side at u 0.575; draw spine titles rotated 90 degrees clockwise (reading head to tail) |
| front cover | 0.575 to 1.000 | 0 (head) to 1 (tail) | upright when viewed from +X; spine side at u = 0.575, fore-edge at u = 1 |

  Board edges sample the outermost texels of their cover region, so leave a 1 to 2% bleed of the cover colour at the outer borders. Test atlas and stills: `.work/shots/space-assets/book_uv_atlas.png`, `book_uv_open.png`.
- **Pages** (`pages` material, tiled, not in the atlas): V = across the leaves, 0 at the back board to 1 at the front board, on all three edges; U = distance along the edge / 0.25 m (head and tail: 0 at the spine side to about 0.64 at the fore-edge; fore-edge: 0.01 at the head to 0.97 at the tail). With `page-edge_*` the leaf lines run the right way on all three edges.
- **Endpaper**: each face 0..1 (pastedown: u from hinge to fore-edge, v head to tail).

### `easel.glb` (12.8 KB, 548 tris): slim brass display easel
- Nodes: `easel` > `easel_rods` (mesh, material `brass`: factors only, color (0.80, 0.58, 0.28), roughness 0.32, metalness 1; crude planar UVs (untested with maps; factors alone look right in the still)), `book_seat` (empty).
- Size 0.126 x 0.219 x 0.156 m; stands on y = 0, faces +Z (frame leans back 12 degrees, rear leg to z = −0.109, ledge lips in front).
- To show a book: `easel.getObjectByName('book_seat').add(bookScene)` with the book at identity transform. The seat is at (0, 0.0389, 0.0175), rotation Euler XYZ (−12°, −90°, 0) = quaternion (−0.0739, −0.7032, 0.0739, 0.7032): front cover faces +Z, spine on −X, tail resting on the arms, back cover on the frame. Still: `.work/shots/space-assets/easel_with_book.png`.

## Not shipped
- Deep-sky sprites (item 3): every Hubble/Webb image checked carries an ESA co-credit (e.g. M104 Sombrero is "NASA/ESA and The Hubble Heritage Team", hosted on esahubble.org under CC BY 4.0), and Spitzer/JPL images are "NASA/JPL-Caltech" with Caltech terms; none was clearly public domain without attribution, so none ships. The sky map itself already contains the Magellanic Clouds and real dust lanes.
- A 1K linear `.hdr` of the sky (2 MB) was dropped; PMREM from `milkyway_1k.webp` is enough for a dim space environment.

## How it was made (reproducible)
- Sky: `.work/space-assets/scripts/tone.py` (scripts expect the downloads in the session scratchpad; sources: see LICENSES.md) (asinh stretch, exposure 1.6, softening 30, black point 0.035, saturation 1.35, gamma 1.25, faint-star grain below 0.003 + 0.8 x local glow folded into the glow) on `starmap_2020_8k_gal.exr`, encoded by sharp (8K webp q66, 4K q72, 1K q85). Crispness compared at 1:1 against the unencoded image: no visible smearing at q66.
- Moon normal: from `ldem_16.tif` (LOLA, km), central differences with cos(latitude) correction, relief x4, Lanczos to 2048.
- Book and easel: `.work/space-assets/build_v3.py` (Blender 5.3, helpers from v2's `build_props.py`), then `gltf-transform optimize --compress meshopt --prune false --flatten false --join false --instance false --simplify false` (v2 lost its UVs because `prune` drops texture coordinates from untextured materials; keep `--prune false`).
- Viewer used for every still: `.work/space-assets/viewer.html` + `shoot.mjs`.
