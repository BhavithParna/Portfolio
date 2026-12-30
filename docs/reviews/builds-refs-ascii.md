# /builds: ASCII craft research (2026-12-29)

Status words: **Source** = I read the code. **Fetched** = I read the page (via a summarising fetcher, so quotes are not verbatim).
**Listing** = only a third-party listing was seen. **Measured** = tested here in headless Chrome, macOS.
I read about these sites; I did not watch any of them move. Recommendations marked *(judgement)* have no source.

## 1. References

| # | Reference | What it does | Technique worth knowing | Verified |
|---|---|---|---|---|
| 1 | [Play, manual](https://play.ertdfgcvb.xyz/abc.html) | Andreas Gysin's text-only playground | One function per cell, like a fragment shader; cell aspect passed to every program; pointer in fractional cells plus previous position; 30 fps default | Fetched |
| 2 | [play.core `canvas.js`](https://github.com/ertdfgcvb/play.core/blob/HEAD/src/renderers/canvas.js) | His canvas renderer | Plain `fillText` per cell, no atlas; width averaged over 50 characters; row height rounded to whole px "no seams" | Source |
| 3 | [play.core `sort.js`](https://github.com/ertdfgcvb/play.core/blob/HEAD/src/modules/sort.js) | Builds a density ramp | Draws each character in the actual font, sums alpha, sorts by ink | Source |
| 4 | [play.core `gol_double_res.js`](https://github.com/ertdfgcvb/play.core/blob/HEAD/src/programs/demos/gol_double_res.js), [`two_circles.js`](https://github.com/ertdfgcvb/play.core/blob/HEAD/src/programs/sdf/two_circles.js) | Game of Life; a circle that merges with the cursor | `▀▄█` for two pixels per cell; distance field with smooth union, ramped by `1 - exp(-5·abs(d))` | Source |
| 5 | [Alex Harri, ASCII rendering](https://alexharri.com/blog/ascii-rendering) | Sharp image-to-ASCII | Picks characters by shape: six sampling circles per cell, nearest match; contrast exponent; neighbours influence edges | Fetched |
| 6 | [Codrops, Beyond the Luminance Ramp](https://tympanus.net/codrops/2026/09/04/beyond-the-luminance-ramp-a-shape-aware-ascii-renderer-in-three-js/) (Sep 2026) | Draggable solid logo in ASCII | Same idea on the GPU, 95 glyphs, about 4,600 cells; domed faces because flat ones give every cell one tone; loop stops when settled | Fetched |
| 7 | [Codrops, Efecto](https://tympanus.net/codrops/2026/01/04/efecto-building-real-time-ascii-and-dithering-effects-with-webgl-shaders/) (Jan 2026) | ASCII and dither effects | Glyphs as 5x7 bitmaps in shader code, eight character sets; its CRT finish is what to avoid here | Fetched |
| 8 | [Codrops, OGL ASCII shader](https://tympanus.net/codrops/2024/11/13/creating-an-ascii-shader-using-ogl/) (Nov 2024) | Noise field as ASCII | 16 px blocks, 5x5 glyphs packed in integers. The generic look, useful as a baseline to beat | Fetched |
| 9 | [living-ascii](https://tympanus.net/codrops/discover/living-ascii/) | Still image becomes swaying ASCII | Stroke glyph follows strand angle; glyph weights normalised by direction; tips lag roots; whole-cycle loop | Fetched |
| 10 | [Modus, Fantik](https://discourse.threejs.org/t/modus-a-webgl-landing-where-the-cursor-stirs-a-fluid-drawn-in-ascii/96991) | Cursor stirs ink drawn in ASCII | Strokes feed a persistent buffer that spreads along noise and fades; a ramp of about six glyphs. It does use bloom | Fetched (author's post) |
| 11 | [Unseen Studio 2025](https://2025.unseen.co/) | Studio year in review | [Awwwards](https://www.awwwards.com/inspiration/desktop-unseen-studio-2025-wrapped) lists an "Ascii Liquid Sim Effect"; method unknown | Listing |
| 12 | [xterm.js `TextureAtlas.ts`](https://github.com/xtermjs/xterm.js/blob/master/addons/addon-webgl/src/TextureAtlas.ts) and custom glyphs | Terminal renderer | Glyph atlas with padding; box, block, braille, Powerline and legacy-computing glyphs from definitions, not the font | Source |
| 13 | [qwertty-term-sprite](https://docs.rs/qwertty-term-sprite), port of Ghostty's sprite code | Procedural terminal glyphs | Also draws geometric shapes; edge rounding makes neighbours share a pixel boundary | Fetched |
| 14 | [Lord Soth's ANSI tips](https://roysac.com/tutorial/LordSothAnsiTips.html) | ANSI-scene drawing rules | Must look right in solid blocks before shading; shading only as a short transition between two colours; subdued backgrounds | Fetched |
| 15 | [web.dev, a million letters](https://web.dev/articles/webgl-million-letters) | Whole book in one draw call | 16x16 atlas, one quad per letter, motion in the vertex shader | Fetched |

**Not verified:** no design essay by Gysin was found (his site has none; the one interview page is a summary). Ghostty's
homepage animation, Acerola's edge shader and Lumena's ASCII section turned up only second-hand. No type foundry example was found.

## What separates the good work

1. **Form decides the character, not just brightness** (5, 6, 9). Edges get `/ \ | _ ( )`; ramps are for interiors.
2. **The font is measured, not assumed** (2, 3).
3. **The field has memory** (10). The pointer leaves something behind that spreads and settles.
4. **Something physical is simulated and type merely prints it** (4, 6, 9, 10).
5. **Few characters, chosen.** Modus uses about six.

## 2. Rendering craft

The current `glyphs.ts` already draws box, block and braille characters as geometry on rounded cell edges. Keep that. What to change or check:

**Metrics**
- Geist Mono: advance 0.6 em, cap height 0.71 em, natural line 1.3 em. Our 1:2 cell is therefore a 1.2 em line: slightly
  tight, good for pictures.
- Round text baselines to whole device pixels, once per row. `type()` currently leaves them fractional, which softens
  horizontal strokes. Round while still; allow fractions while moving.
- Prefer a whole number of device pixels per cell. Rounded edges otherwise give cells that differ by 1 px, which shows most in `░▒▓`.

**fillText or atlas** (Measured, 2880x1800 canvas, median ms per frame, including a forced readback)

| Characters | fillText | drawImage atlas, GPU canvas | drawImage atlas, CPU canvas |
|---|---|---|---|
| 1,232 (one picture) | 1.2 | 8.7 | 2.6 |
| 5,000 | 4.0 | 17.1 | 10.3 |

- The usual advice ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)) favours pre-rendering, but in this
  test direct text won. Readback distorts the numbers and Safari and phones were not tested. **Profile the travelling state on a real phone before assuming its atlas helps.**
- An atlas earns its place for expensive procedural glyphs (`░▒▓`, braille), or in WebGL with one instanced draw. If used:
  key by character, tone and size; 2 px padding; rasterise at the exact device size; never scale up; rebuild when DPR changes.
- Changing between atlas and direct drawing can visibly change weight. Compare the first held frame with the last moving one.

**Which characters are safe**

| Range | Geist Mono as served by this site | Do |
|---|---|---|
| ASCII, `· • ¯ × ° ±` | Present, exact width | Use the font |
| Box U+2500-257F, block U+2580-259F | Present in the font | Draw as geometry (done) |
| Braille U+2800-28FF | Absent; the fallback measured 1.14 cells wide | Draw as geometry (done) |
| Geometric `▲▼◄►●○◉▦▪` | **Absent.** The full font has some, Google's served subsets have none | **Draw as geometry (not done)** |
| `≈`, `→ ←` | Absent from the served subset; `↑ ↓` present | Draw, or avoid |

On this Mac Menlo hides the problem (1.003 cells). On Windows and Android another font will be chosen, with unknown shape,
width and possibly emoji styling for some symbols. Nine shapes are about 40 lines of path code.

**Ink** (Measured, Geist Mono 500, share of a 1:2 cell covered)
- Even ramp: space 0, `.` 2.7, `:` 5.6, `=` 12, `L` 17, `o` 21, `b` 26, `8` 30, `M` 35.
- **Letters stop at 35%.** Drawn shades continue it: `░` 25, `▒` 50, `▓` 75, `█` 100. So solid mass needs blocks, and `░` is lighter than `M`.
- Relative luminance of the tones: ink 0.82, good 0.49, dim 0.35, accent 0.33, alert 0.29. Dim, accent and alert are almost
  equally bright, so they separate by hue only. **Depth must come from ink coverage or ink against dim.**

**Sub-cell resolution** on 56x22: half-blocks give 56x44 square pixels, best for solid moving things. Braille gives 112x88 dots, best for thin
traces and trajectories. Braille allows one tone per cell, so crossing traces cannot keep separate colours.

## 3. Making it feel alive

Numbers here are starting points *(judgement)* unless a reference is given.

**Between two pictures**
- **Ink-matched pairing.** Within each region, sort both pictures' characters by ink, pair them in order, and move. `M` becomes `W` or `▒`, never `.`.
  Swap the character once, at peak speed, where it is least visible. This replaces scrambling.
- **Dissolve by density.** For cells that stay put, step along the ramp: old character thins to `·`, new one thickens from it.
  Four to six steps over 250-400 ms. No random characters.
- **Wipe with a front.** Offset each cell's start by its distance from a meaningful point (the drone, the crash, the button).
  Total 600-900 ms, front three to five cells wide.
- **Lines draw, mass fills.** Outlines travel along their path first; interiors follow 80-150 ms later.

**Pointer**
- Keep the sprung field in `field.ts`. Its settings (stiffness 95, drag 7.5) swing at about 1.5 Hz and are clearly underdamped; drag near 14 would settle with about one overshoot and feel heavier.
- Displace, then change the character: where the field is strongly sheared, choose `/ - \ |` by its direction (as in 9), so type looks combed, not merely shifted.
- Better than any generic effect: let the pointer be something in the scene, such as a gas source, target or load.
- Reveal: within four to six cells of the pointer, show a second layer (skeleton, wiring, raw signal). Fall off by density, not opacity.

**Depth and glow without bloom**
- Two or three layers: far in `dim` with sparse characters, near in `ink` with dense ones. Shift 0, 0.3 and 0.6 cells with the pointer.
- Clear one empty cell around near objects. That gap reads as depth better than a shadow.
- Glow is falloff in characters: the source in `ink`, then rings of `accent` thinning `*`, `+`, `:`, `·` over three or four cells.

**Scroll speed**
- Lag by row, or by depth layer, reads as material. Lag from a per-cell hash reads as noise; `hold()` currently uses a hash. Try both.
- Cap displacement near one cell height; settle in 250-400 ms; exactly zero and pixel-sharp at rest.

**Timing**
- Simulate smoothly, print at 12-15 fps for mechanical scenes and 30 for signals. Do not let every cell change on the same frame: offset by up to 80 ms along the direction of motion.
- Give each cell hysteresis: change character only when the value passes the ramp boundary by 15-20% of a step. This stops shimmer and is the cheapest quality gain here.
- Most of the picture should be still. One or two moving things per scene.

## 4. Avoid

- Falling glyph rain, green on black, scanlines, curvature, chromatic fringes, fake prompts, blinking cursors, typed-out text, random-character decoding.
- Photographs or video run through a brightness ramp. It is now a [marketplace component](https://www.framer.com/marketplace/components/ascii-live/).
- Shading before the silhouette works. Test: replace every character with `█`; the object should still be recognisable (14).

**Accessibility**
- **Flashes** ([WCAG 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html)): no more than three per second, unless small. A flash is a pair of opposite luminance changes of 0.1 or more with the darker state
  below 0.8. The usual area limit is a quarter of a 341x256 px block, about 21,800 CSS px²: only about 75 cells at 12x24 px.
- Ink to navy or to dim counts; accent to alert (0.05) does not. Fine balanced patterns are exempt, but do not rely on that.
- The visual-BCI scene needs a specific check. Show stimulation as slow phase or a frequency trace, not real flicker. Target at most two flashes a second for any large area.
- `alert` is not a saturated red by the WCAG test (0.77 against 0.8), but only just. Do not make it redder.
- **Pause** ([WCAG 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)): motion that starts itself, lasts over five seconds and sits beside other content needs a way to pause it. I found no such control
  in the Builds components. Options: one page-wide control, or scenes that settle within five seconds until touched.
- **Reduced motion:** the existing stacked stills are right. Choose each still as a composed picture; let a press step it, not animate it.
- **Screen readers:** W3C's [H86](https://www.w3.org/WAI/WCAG22/Techniques/html/H86.html) wants a text alternative, for example `role="img"` with a label. The current hidden stage plus labelled button is sound.
  Label what the scene shows and what pressing does. Never announce frames through a live region.
