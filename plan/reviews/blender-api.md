# Blender 5.2.2 bake pipeline: what works (T-004)

Written 2026-11-17 by the T-004 agent (Opus 5.5). Every call below was run headless on this machine with
`/usr/bin/blender` 5.2.2 LTS (the Fedora package); nothing is quoted from memory or from older docs.

Library: `room-src/lib/` (`common.py`, `materials.py`, `bake.py`, `export.py`, `checks.py`, plus
`lmcodec.py`, a numpy-only module for the light-map codec, fill and the three.js AgX tone map).
Proof: `room-src/selftest.py`.

## 0. Verdict

The path works end to end on this machine: Python-built geometry, one shared UV2 atlas, Cycles
DIFFUSE bake (direct + indirect, no colour), OIDN denoise, margin fill, seam stitching, log2 encoding in AVIF,
meshopt `.glb` with both UV sets and contract extras, `cameras.json`, and a three.js r185 page that
loads all of it. The browser render matches a Cycles render of the same camera at
**SSIM 0.979 (luma) at 1024 and at 2048** (section 6), with no black seams and no seam steps on smooth surfaces.

**One blocker for the "on the GPU" part: `/usr/bin/blender` cannot use the GPU.** The Fedora build
ships no CUDA or OptiX kernels: `compute_device_type` only offers `('NONE', 'HIP')`. Every bake and
render in this report ran on the CPU (i7-11800H), with the printed warning. An official blender.org
5.2.2 build does see the RTX 3050 (the official 4.5.15 in `~/blender` lists `CUDA` and `OPTIX`
devices for it). I downloaded and checksum-verified `blender-5.2.2-linux-x64.tar.xz` into
`.work/tools/blender-5.2.2-linux-x64/` (1.2 GB), but running it was blocked by this session's
permission policy, so **GPU bake times and VRAM are not measured**. The library picks OPTIX, then
CUDA, then HIP, then CPU by itself, so switching binaries needs no code change. The owner or
orchestrator decides whether to allow that binary.

## 1. Environment facts that shape everything

| Fact | Consequence |
|---|---|
| Fedora `/usr/bin/blender` 5.2.2: `compute_device_type` enum is `('NONE','HIP')`; `_cycles.available_devices('CUDA')` lists only the CPU | CPU only. `bake.setup_cycles()` prints `WARNING: no OPTIX/CUDA/HIP GPU ...` and falls back |
| OCIO: `OpenColorIO 2.4.2 cannot load config version 2.5` -> "fallback mode" | View transforms: only `Standard`. No AgX/Filmic in Blender. Colour spaces: `Linear`, `Non-Color`, `sRGB`, `scene_linear` (official builds name them differently, e.g. `Linear Rec.709`) |
| Python is the system 3.14 with system site-packages; numpy 2.4.6 importable inside Blender | Light-map maths runs in numpy inside Blender |
| System Pillow (`/usr/lib64/...`) has no AVIF; the user-site Pillow 12.3 (`~/.local`) has AVIF + WebP | The encoder runs as `python3 -P lmcodec.py ...` (`-P` keeps the user site; `-I` would hide AVIF) |
| glTF exporter has `export_meshopt_compression_enable`, but `libbf_intern_meshopt_bridge.so` is missing in this package ("MeshOptimizer is not available") | Meshopt via `gltf-transform` 4.5.1 in `.work/tools/node_modules` |
| An uncaught exception in a `-P` script still exits 0; `sys.exit(n)` exits n | `selftest.py` catches everything and calls `sys.exit(1)` |

## 2. API calls per step (5.2.2, verified)

### Scene and geometry (`common.py`)
- Reset: `bpy.ops.wm.read_factory_settings(use_empty=True)`; then `scene.render.engine = 'CYCLES'`,
  `scene.unit_settings.system = 'METRIC'`.
- World: `bpy.data.worlds.new()` already has a node tree; find the node by type `BACKGROUND`.
  `Material.use_nodes` still works but warns "expected to be removed in Blender 6.0"; new materials
  already have nodes, so do not touch it.
- Primitives through bmesh (no operator context needed):
  `bmesh.ops.create_cube(bm, size=1.0)`, then `bmesh.ops.scale(bm, vec=..., verts=...)`;
  `bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=n, radius1=r, radius2=r_top, depth=h)`;
  `bmesh.ops.bevel(bm, geom=edges+verts, offset=b, offset_type='OFFSET', segments=n, profile=0.5, affect='EDGES', clamp_overlap=True)`;
  `bmesh.ops.solidify(bm, geom=faces, thickness=t)` (shells with thickness, e.g. a lampshade);
  `bmesh.ops.transform / translate / recalc_face_normals / delete(context='FACES'|'FACES_ONLY')`.
- Smoothing: auto-smooth is gone; use `Mesh.set_sharp_from_angle(angle=radians(30))` after marking polygons smooth.
- Boolean: modifier `BOOLEAN`, `solver='EXACT'`, `material_mode` in `('INDEX','TRANSFER')`. Apply
  without operators: `bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)`.
- Join: `bpy.ops.object.join()` inside `bpy.context.temp_override(active_object=..., selected_editable_objects=[...], selected_objects=[...])`.
  Weld: `bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)`, then `BMEdge.smooth = False` where the faces meet at 30 degrees or more.
- Shading flags in bmesh: `BMFace.smooth`, `BMEdge.smooth` (False = sharp) read back what `set_sharp_from_angle` wrote.
- Lights: `Light.use_temperature = True; Light.temperature = 2700` exists in 5.2 (no Blackbody node needed);
  `shadow_soft_size` for point radius.
- Camera: `sensor_fit='VERTICAL'` + `lens` gives a fixed vertical FOV (three.js semantics);
  `obj.calc_matrix_camera(depsgraph, x=1920, y=1080, scale_x=1, scale_y=1)` gives the projection to
  read the FOV back.
- Ray visibility: `Object.visible_camera / visible_diffuse / visible_glossy / visible_transmission / visible_shadow / visible_volume_scatter`.
- Custom properties `obj["prop"] = ...` export as glTF node extras with `export_extras=True`.
  **Crash found:** keeping a reference to an IDProperty group, deleting it, and assigning it back
  segfaults Blender (`export.py` strips non-contract props during export). Copy to Python first with `.to_dict()` / `.to_list()`.

### Light-map UV2 (`bake.unwrap_lightmap`)
- `mesh.uv_layers.new(name='lightmap')` as the 2nd layer; glTF exports layers in order, so
  index 0 -> `TEXCOORD_0`, index 1 -> `TEXCOORD_1` (verified in the glb).
- Multi-object edit mode with all atlas objects selected; `scene.tool_settings.use_uv_select_sync = True`.
- `bpy.ops.uv.smart_project(angle_limit=radians(66), island_margin=0, area_weight=0, correct_aspect=True, scale_to_bounds=False, margin_method='SCALED', rotate_method='AXIS_ALIGNED_Y')`
- `bpy.ops.uv.average_islands_scale(scale_uv=False, shear=False)` (uniform world texel density across objects).
- Per-object density: scale that object's UVs with `bmesh.from_edit_mesh` / `bmesh.update_edit_mesh`.
  **Gotcha:** `pack_islands(udim_source='CLOSEST_UDIM')` packs islands that wandered outside 0-1
  into *other* UDIM tiles, so the library first rescales everything back into the 0-1 tile.
- `bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, rotate_method='CARDINAL', scale=True, merge_overlap=False, margin_method='FRACTION', margin=margin_px/size, pin=False, shape_method='CONCAVE')`.
  Measured: `FRACTION` margin m/size gives a gap of about **2m texels** between islands (4 px asked,
  8 measured by `check_uv2` at 512 and 1024; 8 asked, 16 measured at 2048). The margin acts per island side.
  Default margin: max(4, size/256) px.
- Result: 0 overlapping texels; ceiling/floor density ratio 0.500 for an asked 0.5; fill about 70 % of the atlas.

### Bake (`bake.bake_lightmap`)
- Device: `prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'OPTIX'` (raises
  `TypeError` if absent) `; prefs.refresh_devices(); prefs.devices[...]`; `scene.cycles.device = 'GPU'|'CPU'`.
- Target: float RGBA image `bpy.data.images.new(name, s, s, alpha=True, float_buffer=True)` with
  `generated_color=(0,0,0,0)`, added as an **active** `ShaderNodeTexImage` in every material of
  every atlas object (not connected).
- `bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT','INDIRECT'}, uv_layer='lightmap', margin=0, use_clear=False, target='IMAGE_TEXTURES', save_mode='INTERNAL')`.
  Without `'COLOR'` the pass is lighting only (Cycles divides by the diffuse colour).
  With margin 0, the bake writes alpha 1 only on covered texels: **alpha = island mask**.
- Overrides during the bake, restored afterwards: `Metallic` and `Transmission Weight` set to 0 on
  every material (a metal's diffuse albedo is 0, so it would bake black: measured can L 0.39 vs
  diffuse cube 0.70); lights and emitters not in the bake's light state are hidden or set to
  emission 0 (`states` tag); live non-emissive meshes (glass) are made invisible to diffuse,
  glossy, transmission and shadow rays, so the sky lights the room through the window.
  `render_still` applies the same glass rule. Without it, Cycles' refractive glass blocks the
  sky's shadow rays: the first comparison had SSIM 0.75 and a navy wall in three.js only.
- Not available: Cycles has no denoiser and no adaptive sampling for bakes.
- Pixels: `image.pixels.foreach_get(np.empty(w*h*4, np.float32))`; rows run bottom to top (v up).

### Denoise (OIDN through the compositor)
- `_cycles.with_openimagedenoise` is `True`. Bakes are not denoised by Cycles, so the library
  renders a compositor graph in a throwaway **empty** scene (no camera needed, nothing is path traced, 1.6 s at 1024):
  ```python
  ng = bpy.data.node_groups.new("_denoise", "CompositorNodeTree")            # 5.x: compositor = node group
  ng.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
  img = ng.nodes.new("CompositorNodeImage"); den = ng.nodes.new("CompositorNodeDenoise")
  out = ng.nodes.new("NodeGroupOutput")                                       # replaces the Composite node
  den.inputs["HDR"].default_value = True                                      # was node.use_hdr
  den.inputs["Prefilter"].default_value = "Accurate"                          # menu sockets, were properties
  scene.compositing_node_group = ng; scene.render.use_compositing = True      # was scene.node_tree / use_nodes
  scene.render.compositor_denoise_final_quality = "HIGH"
  bpy.ops.render.render(write_still=True, scene=scene.name)                   # EXR out, read back
  ```
- Before denoising: clamp to L <= 2^6 (hue kept). Inside the lampshade, L reached 547; unclamped,
  that range bled through the denoiser into a neighbouring floor island. Dilate the islands, then
  push-pull fill the rest, so OIDN never sees black. After denoising: re-mask, dilate by the
  margin, push-pull. No black or NaN texel is left anywhere in the atlas.
- Masters: `.work/bake/<atlas>.<state>.exr` (half, ZIP, via `Image.save_render(path, scene=)` with
  `image_settings`) and `.npz` (float16 L + mask) for the encoder; also `.raw.exr` (noisy) and `.json` (stats).

### Seam stitching (`lmcodec.stitch`, on by default in `bake_lightmap`)
- Problem found by the seam judge: where a smooth surface is cut into two UV2 islands (the 4
  quadrant islands of a cylinder, for example), each island is baked, denoised and filled on its own grid,
  and the two sides interpolate to different values at the shared edge. In the first 1024 bake the
  steps along smooth seams averaged **0.64 stops** (max 4.7); the judge flagged 4 of 45 samples (bin and
  lamp shade, up to 13.9 display codes). The steps sit where the light changes fast (the lamp's penumbra
  on the bin); on large, smoothly lit faces the 1024 and 2048 bakes agree within 2-4 %.
- Fix (the standard least-squares seam stitch): `C.lightmap_seams(obj)` lists every UV2 seam where
  shading is continuous (edge not sharp and both faces smooth, or coplanar faces). Two sample
  points per texel along each one give pairs (same surface point, island A / island B). The texels in
  both bilinear footprints are solved so the two footprints interpolate to the same value, in **log2
  space** (the GPU filters the log2 codes, so this is the space the viewer interpolates in). Data
  term: island texels weight 1, margin texels 0.1; seam term weight 8; Jacobi-preconditioned
  conjugate gradients per channel, numpy only.
- Cost at 1024: 2,080 pairs, 4,367 texels touched (2,006 inside islands), 0.16 s. Steps after:
  mean 0.003 stops, max 0.03. Final selftest: 1024, 2,120 pairs, steps 0.62 -> 0.004 stops mean (max 4.8 -> 0.07);
  2048, 4,217 pairs, 0.50 -> 0.003 (max 5.3 -> 0.08).
  Edges between faces that meet at a hard angle are left alone: their light is allowed to differ.

### A hairline at the wall corner: three bugs found by the browser shot
- The browser shot had a dashed light-blue line down the wall corner that Cycles did not have.
  Not a geometry crack: rendered without light maps, the corner is clean (0 bright pixels, welded or not,
  quantised or not). It was the left wall's end face (at y = 0, facing -y, outside the room), whose
  light map is sky blue, z-fighting along the shared corner edge with the visible inner face.
- Bug 1, `delete_faces(..., within=)`: a new object's `matrix_world` stays **identity until the view
  layer updates**, so `within` tested local coordinates and the end face survived. Fixed: `C.sync()`
  (`bpy.context.view_layer.update()`) before any helper or check reads `matrix_world`.
- Bug 2, double-sided export: Blender materials default to `use_backface_culling = False`, which
  the glTF exporter writes as `doubleSided: true`, so three.js drew that back face. Fixed:
  `materials.material(..., double_sided=False)` sets backface culling, so the glb says `doubleSided: false`.
- Bug 3, in the selftest itself: `delete_faces(back, "-z")` also deleted the window lintel (it faces -z).
  Fixed with `within`.
- The walls are now one mesh, joined with `weld=1e-4` (vertices merged, corner edge marked sharp). That is tidy
  but was not the fix.

### Export (`export.export_glb`)
- `bpy.ops.export_scene.gltf(filepath, export_format='GLB', use_selection=True, export_yup=True, export_extras=True, export_texcoords=True, export_normals=True, export_apply=True, export_materials='EXPORT', export_cameras=False, export_lights=False, export_animations=False, export_vertex_color='NONE', check_existing=False)`.
- `Material.use_backface_culling = False` (Blender's default) exports as `doubleSided: true`. The library sets it True,
  so the glb says `doubleSided: false`.
- Non-contract custom properties (`lm_density`, scene bookkeeping) are stripped for the export and
  restored; `inspect_glb` re-reads the GLB JSON and fails on missing `TEXCOORD_1`, wrong or extra extras.
- Meshopt: `gltf-transform meshopt in out --level high --quantize-position 14 --quantize-normal 10 --quantize-texcoord 16`.
  16-bit texcoords keep UV2 error under 1/32 texel at 2048 (the default of 12 bits is 0.5 texel).
  UV0 is metric (outside 0-1), so gltf-transform leaves it as float. Result: `EXT_meshopt_compression` +
  `KHR_mesh_quantization`; the node transforms then carry the dequantisation scale/offset (three handles it).
  Selftest: 81.3 KiB raw -> 50.8 KiB (14 meshes, 1,310 triangles).
- `cameras.json`: Blender (x, y, z) -> glTF (x, z, -y); FOV = vertical degrees at 16:9 from the projection matrix.

### Reference stills (`bake.render_still`)
- Cycles render to a 32-bit EXR, then tone mapped in numpy with a line-by-line port of three.js
  r185 `AgXToneMapping` + `sRGBTransferOETF` (`lmcodec.agx`, `lmcodec.display8`). This is forced
  (Blender has no AgX here), and it is also what the loader still needs: the still uses the same
  tone curve as the live page. Note: three's AgX is Filament's polynomial approximation, not
  Blender's OCIO AgX, so this matches three, not Blender.

## 3. Light-map values and the runtime decode

- Stored value **L** = Cycles DIFFUSE direct + indirect, no colour = outgoing radiance per unit
  albedo. A surface shows `albedo * L`. three.js expects irradiance **E = pi * L**.
- Recommended engine shading (used by the viewer test): feed E into three's image-based-lighting
  path instead of `irradiance`, so dielectrics stay energy-conserving and **metals are not black**
  (a metal's diffuse is 0):
  ```glsl
  // replace #include <lights_fragment_maps> in MeshStandardMaterial (onBeforeCompile)
  #ifdef USE_LIGHTMAP
    vec3 lmL = exp2( mix( vec3( lmLo ), vec3( lmHi ), texture2D( lightMap, vLightMapUv ).rgb ) );
    vec3 lmE = lmL * lightMapIntensity;      // lightMapIntensity = PI
    iblIrradiance += lmE;                    // diffuse * (1 - F) * E/PI, plus multiscatter
    radiance += lmE * RECIPROCAL_PI;         // specular sees a uniform surround of radiance L
  #endif
  ```
  Texture: `flipY = false`, `colorSpace = NoColorSpace`, `channel = 1`, mipmaps on.
  Limitation: specular sees a uniform surround, so glossy and metal surfaces right under the lamp
  come out brighter than in Cycles (visible on the desk top and the lamp base in `compare.jpg`).
  A real reflection needs an env map or live spec; that is an engine decision.

## 4. Web encoding: chosen **log2-rgb8 in AVIF 4:4:4, quality 90**

`v = round(255 * (log2(L) - lo) / (hi - lo))` per channel; decode `L = exp2(lo + v/255 * (hi - lo))`.
`lo`, `hi` per file in the manifest: `hi` = 1/2 stop over the 99.9th percentile, capped at 2^6
(bakes are clamped there anyway); `lo` = 0.1th percentile, at most 16 stops below `hi`.

How it was tested (`lmcodec.py evaluate` plus a region script; outputs in `.work/enc_eval_1024/`,
`.work/enc_eval_2048/`): encode the denoised master, decode it with PIL (libavif/libwebp, as a
browser would, 8-bit), apply the decode, then `albedo * L` -> three's AgX -> sRGB 8-bit, and
compare with the float master in **display codes** (the units a viewer sees). The banding verdict
is about the darkest smooth gradient, the left wall's inner face (display codes 0-53, median 11),
judged on 3x bilinear magnifications at normal contrast and at x6 contrast.

Errors are in 8-bit display codes against the float master: "atlas" = every island texel (at
grey albedo 0.54 for rows without wall numbers, at the plaster albedo 0.58/0.53/0.45 linear for
rows with them); "wall" = the left wall's inner face at plaster albedo; "contours at x6" = what the
magnified, x6-contrast crops show (sheets: `.work/enc_eval_1024/wall_sheet.png`,
`wall_sheet_lowq.png`, `.work/enc_eval_2048/wall_sheet_x6.png`, `zoom_ref_q70_q80_q90.png`).

**1024 atlas** (first 1024 bake; whole-atlas sweep `.work/enc_eval_1024_all/results.json`, wall sweep `.work/enc_eval_1024/`):

| Encoding | Container | Bytes | Atlas max / p99.9 / mean | Wall max / p99 / mean | Contours at x6 |
|---|---|---:|---|---|---|
| sqrt (scale 64.6) | AVIF q90 | 13,649 | 74 / 25 / 7.17 | - | n/a (rejected by errors) |
| log2 [-10, 6] | AVIF q50 | 14,976 | 66 / 14 / 1.33 | 13 / 3 / 1.19 | rings + blocks |
| log2 | AVIF q60 | 19,153 | 58 / 12 / 1.26 | 24 / 3 / 1.13 | rings |
| log2 | AVIF q70 | 24,352 | 29 / 10 / 1.21 | 11 / 3 / 1.12 | faint rings |
| log2 | AVIF q80 | 33,153 | 37 / 9 / 1.16 | 10 / 3 / 1.11 | marginal |
| log2 | WebP lossy q90 (4:2:0) | 34,336 | 42 / 13 / 1.14 | - | - |
| log2 | AVIF 4:2:0 q90 | 49,063 | 42 / 10 / 1.14 | - | - |
| **log2** | **AVIF 4:4:4 q90** | **54,889** | **28 / 7 / 1.09** | **7 / 3 / 1.09** | **none** |
| log2 + TPDF dither | AVIF q90 | 55,740 | 29 / 7 / 1.12 | - | (no gain) |
| log2 | AVIF 4:2:0 q95 | 80,399 | 37 / 9 / 1.08 | 20 / 3 / 1.09 | - |
| sqrt | WebP lossless | 97,830 | 6 / 5 / 2.28 | 6 / 5 / 2.91 | **heavy banding** |
| log2 | AVIF q95 | 99,357 | 15 / 6 / 1.03 | 6 / 3 / 1.08 | none |
| log2 | AVIF q98 | 157,462 | 13 / 5 / 1.00 | 7 / 3 / 1.07 | none |
| log2 | WebP lossless | 380,758 | 2 / 1 / 0.38 | 1 / 1 / 0.40 | none |
| log2 | PNG | 498,120 | 2 / 1 / 0.39 | - | none |
| RGBM (sqrt, M 8.04) | WebP lossless | 841,686 | 1 / 1 / 0.12 | - | none |
| RGBM | PNG | 1,143,014 | 1 / 1 / 0.12 | - | none |

**2048 atlas** (second selftest geometry, with the bin; `.work/enc_eval_2048/wall_results.json`):

| Encoding | Container | Bytes | Atlas max / p99.9 / mean | Wall max / p99 / mean | Contours at x6 |
|---|---|---:|---|---|---|
| log2 [-10, 6] | AVIF q70 | 64,557 | 39 / 9 / 1.18 | 24 / 3 / 1.11 | blocky posterised patches |
| log2 | AVIF q80 | 91,900 | 32 / 8 / 1.14 | 17 / 3 / 1.09 | blotchy |
| **log2** | **AVIF 4:4:4 q90** | **165,988** | **21 / 7 / 1.09** | **9 / 3 / 1.09** | **none (grain like the master)** |
| log2 | AVIF 4:2:0 q90 | 145,820 | 38 / 7 / 1.12 | 21 / 3 / 1.11 | - |
| log2 | AVIF q95 | 319,278 | 17 / 6 / 1.05 | 6 / 3 / 1.08 | none |
| sqrt | WebP lossless | 324,264 | 6 / 6 / 2.33 | 6 / 5 / 2.88 | heavy banding |
| log2 | WebP lossless | 1,408,052 | 2 / 1 / 0.39 | 1 / 1 / 0.40 | none |

The sweeps ran on earlier bakes of the test room; the final selftest's AVIF q90 files are 61,411 B (1024) and 170,732 B (2048).

Findings:
- **sqrt** (8-bit) bands visibly in the dark wall: lossless sqrt shows clear contour rings at x6
  contrast and has a 2.9-code mean error on the wall. Rejected.
- **log2** spreads codes evenly per stop: lossless WebP is within 1 display code on the wall, but 381 KB at 1024.
- **log2 + AVIF:** q50-q70 show contour rings around the lamp pool at x6 contrast. AV1 smooths
  away the denoiser's fine noise, which was acting as dither, so the 8-bit log steps show. q80 is
  marginal. **q90 is the smallest without visible banding** (wall: max 7, p99 3 codes, no contours
  at x6). 4:2:0 is worse than 4:4:4 at the same quality (wall max 20).
- AVIF has a colour-dependent bias (about -0.6/+0.5/-0.8 log codes R/G/B, the same at q90 and q98).
  It comes from the 8-bit YUV round trip, not the AV1 quantiser. Its worst errors (5-28 codes, 0.04 % of
  texels > 8) sit in saturated warm areas near the lamp, not in dark gradients. Accepted: the browser
  comparison already includes it and reaches SSIM 0.979.
- RGBM lossless is the most precise (1 code) but over 2x the size of log2 lossless. Half-float EXR/KTX2
  was not built: the 1024 RGBA16F payload alone is 8 MB before compression. Gain-map JPEG
  (UltraHDR) and 10-bit AVIF need a decoder or browser-specific high-bit-depth upload; not tried.

## 5. Bake cost on this machine (CPU, i7-11800H; GPU not measurable, see section 0)

| | 1024 | 2048 |
|---|---|---|
| Unwrap (11 objects) | 140.3 texels/m, fill 73.7 %, island gap >= 8 px | 280.6 texels/m, fill 73.7 %, gap >= 16 px |
| Bake, 256 spp, CPU | **68.7 s** | **273.1 s** |
| Denoise (OIDN) + fill + stitch | 2.4 s | 9.8 s |
| Peak RSS (whole Blender process) | 1,191 MB | 3,130 MB |
| Black island texels | 0.62 % | 0.71 % |
| Light map, log2 AVIF q90 | 61,411 B | 170,732 B |
| Round trip, display codes mean / p99.9 / max | 1.16 / 7 / 26 | 1.14 / 7 / 28 |
| glb (meshopt) | 50.8 KiB (raw 81.3 KiB) | same |
| Reference still, 1600x900, 256 spp | 154.6 s | 172.7 s |
| Whole selftest | 285.9 s | 535.5 s |
| VRAM | not measurable (CPU) | not measurable (CPU) |

Bake time scales with texel count (x4 texels, x4.0 time). Still times vary by 10-20 % with other load on the machine.

Peak RSS is the whole Blender process. The GPU lock was held for every run. VRAM: not applicable
(CPU); an official build is needed to measure it.

## 6. Browser vs Cycles

`.work/selftest/compare.jpg` (left Cycles, right three.js r185 in headless Chrome 1600x900 via
SwiftShader, bottom |diff| x4). SSIM (luma, Gaussian sigma 1.5): **0.9787 at 1024** (RGB mean 0.9721, mean |diff| 1.65/255) and **0.9791 at 2048** (0.9722, 1.62). The target was 0.90.

What explains the gap, largest first:
1. Specular: Cycles reflects the real lamp and window; the viewer's light-map-as-uniform-surround
   over-brightens glossy/metal surfaces under the lamp (desk top, lamp base: the orange band in the diff).
2. Light-map resolution: contact shadows under the props are softer than Cycles' per-pixel ones.
3. Window glass: Cycles refracts, three's transmission pass does not.
4. Anti-aliasing: Cycles' pixel filter vs SwiftShader MSAA.
5. Faint low-frequency blotches from the denoiser in the darkest wall areas (256 spp on the CPU); more
   samples on the GPU should shrink them.
Both images use the same AgX formula and exposure, so tone mapping is not part of the gap.
Fixed along the way (section 2): a hairline at the wall corner (a back face, drawn because materials
exported double-sided) and a missing window lintel.

## 7. How a prop script uses the library

Tested as `.work/probe/example_prop.py` (exit 0, 5/5 checks). Pattern: `build()` only adds
objects, so `build.py` can import every prop into one scene and bake whole atlases; run directly,
the prop checks and exports itself.

```python
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))          # room-src/
from lib import common as C, materials as M, bake as B, export as E, checks as K

PROP, ATLAS = "speaker", "desk"
SIZE = (0.12, 0.10, 0.20)          # from the spec sheet, metres
TRI_BUDGET = 1500

def build(at=(0.0, 0.0, 0.0)):
    x, y, z = at
    wood = M.material("speaker_wood", "#4a3222", roughness=0.5)          # hex = sRGB
    cloth = M.material("speaker_cloth", "#1e1e22", roughness=0.95)
    led = M.material("speaker_led", "#000000", emission="#ff5a1f", strength=6.0)
    body = C.box(f"{PROP}_body", SIZE, (x, y, z), bevel=0.004, mat=wood)  # 'at' = bottom centre
    C.delete_faces(body, "-z")                     # sits on the desk: never seen, would bake black
    cone = C.cylinder(f"{PROP}_cone", 0.04, 0.006, (x, y + 0.05, z + 0.08), rot_deg=(-90, 0, 0), mat=cloth)
    C.delete_faces(cone, "-y")                     # buried in the front face
    part = C.join([body, cone], PROP)
    C.tag(part, prop=PROP, atlas=ATLAS)            # baked
    led_o = C.cylinder(f"{PROP}_led", 0.003, 0.003, (x + 0.04, y + 0.05, z + 0.17), rot_deg=(-90, 0, 0),
                       segments=12, mat=led)
    C.tag(led_o, prop=PROP, live=True)             # emissive -> live, never in an atlas
    return [part, led_o]

if __name__ == "__main__":
    C.reset_scene()
    objs = build()
    K.check_prop(objs, SIZE, TRI_BUDGET, PROP)     # size +-10 %, tris, normals, transforms
    B.unwrap_lightmap(ATLAS, 256)                  # preview atlas of just this prop
    K.check_uv2([o for o in objs if o.get("atlas")], label=PROP)
    E.export_glb(C.GL_DIR / f"{PROP}.glb", objs)
    sys.exit(0 if K.summary() else 1)
```
A room-level bake (the future `build.py`), under `flock /tmp/room-gpu.lock`:
```python
C.reset_scene(); M.world("#0b1a2c", 0.35); ...import each prop and call build()...
B.setup_cycles(256)
B.unwrap_lightmap("desk", 2048)                      # every mesh tagged atlas="desk"
res = B.bake_lightmap("desk", "on", samples=256)     # lights/emitters tagged states=("on",) are on
K.check_texels(res, objs=C.objects_in_atlas("desk")); K.check_seams(C.objects_in_atlas("desk"), res)
B.write_manifest([B.encode_lightmap(res)])           # public/room/bake/desk.on.avif + manifest.json
E.export_glb(C.GL_DIR / "room.glb"); E.write_cameras_json(C.GL_DIR / "cameras.json", home_cam, frames)
```

Rules the library enforces or the checks catch:
- A mesh is baked (`atlas`) or `live`, never both; emissive materials must be `live` (`tag`, `bake_lightmap` and `export_glb` all refuse).
- Materials are single-sided in the glb (`double_sided=False` default): a face is seen only from the side its
  normal points to. Give thin parts thickness rather than asking for `double_sided=True`.
- Delete faces nobody sees (resting on a surface, buried in a wall or ceiling, `delete_faces(..., within=box)`;
  use `within` when a direction would also catch a visible face, such as a window reveal).
  They waste texels and bake black; `check_texels` names the objects holding black texels (the first
  selftest had 2.1 % black from wall tops buried in the ceiling and leg tops under the desk; now 0.6 %, most of it
  the desk top under the book, mug, can, cube and lamp base, which is correct: it is never seen).
- Give thin baked surfaces thickness (`cylinder(..., wall=)`): a light map has one texel for both
  sides of a single-sided face.
- Lights exist only for the bake (`light()`), tagged with `states`; nothing is lit live.
- Small props near the camera may need `tag(..., lm_density=2..4)`: at 1024 the room gets about 140
  texels/m, about 1 texel per segment on a 3 cm can.
- Unique object names (`box`/`cylinder` raise on a duplicate); `rot_deg` is in degrees; hex colours are sRGB, tuples are linear.

## 8. Checks (plan 5.3) and what each proves

`checks.py` prints `PASS|FAIL <name>: <detail>` per check:
size (+-10 %), triangles, normals (winding consistent; closed parts positive volume; open parts agree
with Blender's recalculated outside), transforms (rotation 0, scale 1), UV2 (present at index 1, inside
0-1, 0 overlapping texels, islands never in neighbouring texels, smallest gap reported), texels (black or
NaN share inside islands, NaN in the fill, worst objects), seams (on every UV2 seam where shading is
continuous, the light map sampled ON the edge from both islands, bilinear in log2 space as the GPU does,
in display codes: the step may not exceed 4 codes plus half of each side's change over the next 2 texels;
margin texels darker than half their island edge).
Negative tests on the first 1024 bake, made before stitching existed (`.work/probe/stitchtest.py`, `.work/probe/negtest.py`):
- the **unstitched** master (the real bake before `stitch`) -> continuity FAIL, 4/45 edge samples (bin 2, lamp 2), largest step 13.9 codes;
- stitched, then every other bin island one stop brighter -> continuity FAIL (2/45; the bin's inner seams are too dark for 1 stop to reach 4 codes);
- stitched, then no margin fill -> margin bleed 100 % FAIL; 6 % of texels zeroed -> texels FAIL naming the objects.
At 1024 most cylinder faces (can, mug, stem, rims: 60 samples) are under 2 texels deep and cannot be judged;
they are still stitched.

## 9. Contract notes (`plan/contract.md`)

- **Addition:** an extras key `states` ("on", "on,off"...) on lights and emitters: the light states in
  which they are on. The bake uses it; the engine can use it to switch emissive live meshes per state.
- **Addition:** the manifest carries per-state params (`lo`, `hi`) because each bake has its own range,
  plus `uv: 1` and a `value` note (E = pi * L). Schema: `{version, value, encodings{name: {decode, texture, params}}, atlases: [{id, size, uv, encoding, files: {state: {url, bytes, params}}}]}`.
- **Test file names:** the selftest writes `public/room/gl/selftest.glb`, `public/room/gl/selftest.cameras.json`,
  `public/room/bake/selftest.on.avif` and `public/room/bake/selftest.manifest.json`, not `manifest.json`/`cameras.json`,
  so no test file can be mistaken for the room's. `write_manifest()` and `write_cameras_json()`
  default to the contract paths.
- **meshopt quantisation** puts scale/offset into node transforms. The contract already says positions
  come only from the glb, so nothing breaks, but the engine must use world matrices when merging meshes.
- **Contract line 13** says materials may carry a base-colour texture on UV0; the library's UV0 is a metric
  box projection (1 unit = 1 m), so tiling textures need a repeat in metres. Screens need UV0 0-1 over the
  display; there is no helper for that yet.
- **Materials are single-sided** in every glb (`doubleSided: false`). The engine should not force `side: DoubleSide`.
- Nothing in the contract was unworkable.

## 10. Unverified

- GPU bake time and peak VRAM at 1024/2048 (official build not runnable in this session).
- That an official 5.2.2 build behaves identically. Colour-space names differ (handled by try/except),
  and its OCIO AgX would be available (not used: stills use three's AgX on purpose).
- Banding judged on this test room at exposure 1. The lamp-off state, other exposures and real materials are unchecked.
- Firefox/Safari decoding of the AVIF light maps (only Chrome/SwiftShader tested); AVIF needs Safari 16+.
- Lamp-off light state: `states` and the manifest support it, but no `off` bake was run.
- Seam stitching runs on every smooth seam, but faces under 2 texels deep cannot be judged by `check_seams`
  (59 of 105 samples at 1024). The CG solve stops at 400 iterations; the steps left are at most 0.08 stops.
