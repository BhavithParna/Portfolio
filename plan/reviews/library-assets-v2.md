# Library assets, version 2 (2026-12-11)

Models: `site/public/models/library/v2/`. Textures: `site/public/textures/library/`. Stills of each: `.work/shots/library-assets/`. Licences: `plan/LICENSES.md`. All axes glTF, Y up. Load with GLTFLoader + MeshoptDecoder.

| File | What | Size (m) | Notes |
|---|---|---|---|
| book.glb | Detailed hardcover, 704 tris | 0.044 x 0.245 x 0.168 | Drop-in for the old book.glb: origin bottom centre, spine to +Z, front cover on +X; same `cover`, `spine`, `pages` materials and UV layout; extra `headband` material. Nodes: `book` > `spine`, `pages`, `headbands`; empty `book_cover` on the hinge at (0.022, 0, 0.073) holds `cover_front` (rotate about Y, negative angle, to open); empty `book_back` at (-0.022, 0, 0.073) holds `cover_back`. |
| bankers_lamp.glb | Green-glass banker's lamp, brass | 0.26 x 0.39 x 0.16 | Emissive materials `bulb`, `shade_inner`. Put the light at (0, 0.308, 0.012). |
| picture_light.glb | Brass picture light | 0.42 wide | Wall plate on z = 0, throws toward +Z. Light at (0, 0.095, 0.175). |
| bookend.glb | Bronze arched bookend | 0.12 x 0.17 x 0.14 | Books lean on its +X side. |
| book_stand.glb | Wooden stand, holds a book cover-forward | 0.24 x 0.29 x 0.19 | |
| display_table.glb | Wooden table (Poly Haven) | 1.80 x 0.55 x 0.66 | Only 0.55 high: scale Y about 1.38 for desk height. Its own texture is light honey; re-skin with wood-dark for a dark table. |
| wall_sconce.glb | Brass and black wall sconce | | 7k tris; use sparingly. |
| picture_frame.glb | Gilt frame | 0.60 x 0.46 | Canvas is its own node `fancy_picture_frame_01_canvas`. |
| marble_bust.glb | Marble bust | 0.52 tall | |

Textures (each `_color`, `_normal`, `_rough` .webp): `wood-dark` (tile 1.0 m), `floor-parquet` (tile 3.4 m, light: tint darker), `wall-panel` (dark panelled wood, tile 1.4 m), `wall-plaster` (tile 2.0 m, pale: tint). HDRI: `wooden_lounge_1k.hdr` (RGBELoader), use at low intensity.

Suggested use: one lit bookcase = book, picture_light over the case, wall-panel, floor-parquet, bookends, bust. Wall of five = book, sconces between cases, tinted plaster, one framed print, book stand for a featured title. Display table = table in wood-dark, two or three banker's lamps, one book on the stand, bookends, bust at the far end.
