# Library 3D asset scouting

Scope: free models for the /home Library shelf (R3F). Research only; no site code touched.
Downloads: `.work/assets/library/polyhaven/<slug>/` (glTF + 1k textures). Previews: `.work/shots/r3/library-assets/*.png` (Blender 5.3 headless, Cycles).
Poly Haven licence: CC0 1.0 for every asset (https://polyhaven.com/license). Credit not required.

## Shelves (all Poly Haven, CC0, glTF, downloaded at 1k)

| Asset | URL | Author | Tris | Tex (max / used) | Size (1k raw) | Notes |
|---|---|---|---|---|---|---|
| wooden_display_shelves_01 | https://polyhaven.com/a/wooden_display_shelves_01 | James Ray Cock | 3174 | 8k / 1k | 0.46 MB | Light beech cubby unit, 3x3 plus drawers, 1.08 x 0.37 x 1.56 m. Clean, but cubbies are too narrow for upright 25 cm books to read as a "shelf of spines". Warm, pairs well with the navy room. |
| wooden_bookshelf_worn | https://polyhaven.com/a/wooden_bookshelf_worn | Ulan Cabanilla | 10106 | 4k / 2k (2k = 10.3 MB raw, 1k = 2.8 MB) | 2.8 MB (1k) | Six open shelves, grey-brown worn timber, 1.37 x 0.58 x 2.06 m. Best bookcase silhouette. Already in the room (.work/assets/wooden_bookshelf_worn, listed "not yet shipped" in LICENSES.md). 10k tris is the heaviest here; trim fine. |
| Shelf_01 | https://polyhaven.com/a/Shelf_01 | Gabriel Radić | 182 | 4k / 1k | 0.60 MB | Tall painted-white distressed shelf, 7 levels, 1.0 x 0.26 x 2.08 m. Very cheap. Looks pale and a bit dead against navy. |
| painted_wooden_shelves | https://polyhaven.com/a/painted_wooden_shelves | Kirill Sannikov | 524 | 4k / 1k | 2.0 MB raw | Small red wall shelf, 0.5 x 0.37 x 1.1 m. Charming but only 2 shelves; too small for 10-11 books. |
| vintage_cabinet_01 | https://polyhaven.com/a/vintage_cabinet_01 | Rico Cilliers | 61096 | 8k | 2.8 MB raw | Rejected: 61k tris, cabinet not a bookcase. |

Top 3 shelf options: 1) wooden_bookshelf_worn, 2) wooden_display_shelves_01, 3) Shelf_01.

## Books

There is no free CC0 hardcover with a real opening-cover rig and per-project UVs that I could verify and download. Findings:

| Candidate | Licence | Verdict |
|---|---|---|
| **Room's own book (room-src/props/books.py -> public/room/gl/room.glb, nodes `book__<slug>`, `__body`, `__cover`, `__cover_mesh`)** | Owner's own work, no third-party licence | **Best.** 84 tris per book (0.174 x 0.048 x 0.254 m), board-thickness cover with a hinge empty (`__cover`, rotate about glTF +Y by a negative angle to open), page block with cream edges, rounded spine. Verified it imports (meshopt) and renders (room_book.png). Catch: all 11 share the single `paper_prints` atlas and the UVs point into atlas cells (spine, cloth swatch, title page), so per-project textures means either reusing that atlas (swap the atlas image) or re-running books.py with a new UV layout. Cheapest fix is a small Blender script that emits one generic book GLB with three materials (cover, spine, pages) and the same hinge, so R3F can set each map per project. Payload about 20 KB. |
| Poly Haven decorative_book_set_01 (James Ray Cock) | CC0 | 112k tris, only fbx/blend/usd listed (no glTF), covers baked into atlases per book. Reject for weight. |
| Poly Haven book_encyclopedia_set_01 (John Malcolm) | CC0 | 67k tris, 1k = 3.2 MB. Reject for weight. |
| Poly Haven binder_notebook (DaDrood) | CC0 | 18k tris, a flat binder, not a hardcover. Previewed; not useful. |
| markusdarius.itch.io/books-collection | CC0 (page) | 8 books, 44 tris each, glTF zip 76 KB, 8 textures. Cheap fallback; cover/spine UVs not verified, itch download needs a browser click-through so not downloaded. Plausible but unverified. |
| OpenGameArt "low poly books" | CC0 (search snippet) | .blend/x3d only (conversion), page returned 403 to me; unverified. |
| Kenney Furniture Kit | CC0 (page) | Stated CC0, 140 assets, but direct download link not reachable by script and flat-colour untextured meshes, so no per-project retexture. Not downloaded. |
| Sketchfab "Simple animated book" (ZIFS, 216 tris, CC-BY), "Book Set" (GruntWorks, CC-BY, animated), "Book" (zoging, CC-BY, 1228 tris, animated) | CC-BY | Found via the public search API with downloadable=true. Download needs a Sketchfab login, so not fetched and quality unseen. CC-BY requires credit. Fallback only if the owner wants to log in and grab one. Sketchfab CC0 search returned no usable books or bookcases (only a museum reliquary and a "Modular Wooden Bookshelf" 30k tris). |

Top 3 book options: 1) the room's own book rebuilt as a generic 3-material book with a hinge (own work), 2) markusdarius Books Collection (CC0, unverified UVs), 3) Sketchfab ZIFS "Simple animated book" (CC-BY, login required, unverified).

## Props (optional, Poly Haven CC0, downloaded at 1k)

| Asset | URL | Author | Tris | 1k raw |
|---|---|---|---|---|
| vintage_oil_lamp | https://polyhaven.com/a/vintage_oil_lamp | Monsta3D | 7208 | 2.0 MB |
| potted_plant_04 | https://polyhaven.com/a/potted_plant_04 | James Ray Cock | 6097 | 2.1 MB (already in .work/assets and room) |

Bookends: the room already builds steel L bookends in books.py (reuse). Lamp alternatives: modern_ceiling_lamp_01 is already in the room.

## Rejected or unverifiable

- CGTrader, Fab, Turbosquid, itch paid packs (e.g. polyplix Low Poly Bookcases): royalty-free or unstated licences, not CC0/CC-BY. Rejected.
- BlenderKit free tier: royalty-free for use in projects, but the source model must not be redistributed, and a GLB served to every visitor is arguably redistribution. Rejected, not searched.
- Meshy community "CC0" books: licence is a platform ToS claim and may not be the uploader's to give. Rejected.
- Not searched in depth, so no claim: Quaternius, Polypizza (search returned nothing relevant), Smithsonian 3D (no suitable hardcover expected), Khronos glTF samples (no book or shelf of use).

## Recommended combo

wooden_bookshelf_worn (CC0) as the case, plus 10-11 instances of one generic, self-built hardcover GLB (hinge cover, 3 materials, per-project cover/spine textures made at runtime or as small webp), plus the existing steel bookends and optionally potted_plant_04 on top and vintage_oil_lamp for the lamp glow the CSS version already has. Why: the only asset in this set that reads as a real bookcase with enough levels; everything is CC0 with no credit burden; the books are owner-made so UVs and the opening cover are exactly what the Library needs, and nothing third-party can fail a licence check. Fallback shelf: wooden_display_shelves_01 if the grey worn timber clashes with the navy palette.

## Expected payload (after meshopt, webp, 1k textures)

| Part | Estimate |
|---|---|
| wooden_bookshelf_worn, meshopt geometry + 3 maps at 1k webp (can drop AO/arm into one ORM) | 0.6 to 0.9 MB |
| Generic book GLB (84 tris) | about 0.02 MB |
| Per-project cover/spine textures, 11 x 512x768 webp | 0.3 to 0.5 MB |
| Plant, 1k webp | 0.4 to 0.6 MB |
| Oil lamp, 1k webp | 0.4 to 0.6 MB |
| Total with all props | about 1.8 to 2.7 MB; core (shelf + books) about 1.0 to 1.5 MB |

Estimates, not measured; I did not run gltf-transform (not in site/node_modules). Textures dominate; geometry is under 0.3 MB.

## LICENSES.md row text

```
| Library shelf: Poly Haven glTF model wooden_bookshelf_worn (1k, meshopt + webp re-encode) | public/models/library/shelf.glb | https://polyhaven.com/a/wooden_bookshelf_worn | Ulan Cabanilla | CC0 1.0 | 2026-12-09 |
| Library plant (optional): Poly Haven glTF model potted_plant_04 (1k) | public/models/library/plant.glb | https://polyhaven.com/a/potted_plant_04 | James Ray Cock | CC0 1.0 | 2026-12-09 |
| Library lamp (optional): Poly Haven glTF model vintage_oil_lamp (1k) | public/models/library/lamp.glb | https://polyhaven.com/a/vintage_oil_lamp | Monsta3D | CC0 1.0 | 2026-12-09 |
```
Books are the owner's own Blender build (room-src/props/books.py), so they need no row. Adjust the dest paths to wherever the files land.
