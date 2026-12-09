# tv-horror: the tape on the room's TV

A 40 s looping found-footage VHS clip, made with [HyperFrames](https://hyperframes.heygen.com)
(HTML + GSAP + canvas, rendered to MP4 in headless Chrome). It plays muted on the TV in the
room (`site/lib/room/props/tv/index.ts`).

Output (served at `/room/video/*`):

- `public/room/video/tv-horror.mp4`: H.264 Main 640x480 30 fps (2-pass ~700 kb/s), AAC mono 64k, faststart, ~3.8 MB
- `public/room/video/tv-horror.webm`: VP9 + Opus, ~3.4 MB (fallback source)
- `public/room/video/tv-horror-poster.jpg`: frame at 5 s (shown until the video plays, and under reduced motion)

`public/room` is the source of truth; `site/scripts/sync-room.mjs` copies it into
`site/public/room` on `npm run dev` / `build`. `render.sh` writes both.

## What is on the tape (v2, night pass)

The daytime CCTV is multiplied down to 2 AM (`.night` layers: shadow everywhere except two
failing fluorescent pools), with a grey-green `color` cast and extra snow in the shadows. Light
changes are hard cuts at least 0.35 s apart (under 3 Hz).

| time | shot |
|---|---|
| 0.0-0.6 | tape static, `PLAY ▶ SP` |
| 0.6-12 | corridor at night, `CAM 4 AM 2:25:46 NOV.18 1998`; the far bank stutters three times |
| 12-21 | two people stand backlit at the edge of the far light; zoom in (13-17.6 s), hold ~3.4 s; the bank drops out once while we hold |
| 21-23.5 | dropout; same zoom, nobody there; zoom snaps out |
| 23.5-26.5 | `◀◀ REW`: the tape rewinds, clock runs backwards |
| 26.9-28.5 | a departure board flipping, tinted, `PM 9:25` (Final Destination nod) |
| 28.8-39 | the corridor again from 2:25:46; banks die far-to-near (30.6, 32.4, 34.2, then all), a red door is left at the end with its light on the wet floor, the camera creeps toward it (Insidious nod) |
| 39-40 | tracking roll into static (the loop seam sits inside static) |

Everything VHS is done in the composition: HyperFrames' own seekable tape shader on every
`<video>` (`grade-soft.json` for the corridor, `grade-heavy.json` for static, rewind and board;
applied with `npm run grade`), plus a canvas layer in `index.html` (snow, dropout flecks,
tracking tears, head-switching band, interlace, a half-resolution character-generator OSD), all
a pure function of composition time.

## Re-render

Needs Node >= 22.19. FFmpeg comes from npm (`ffmpeg-static`, `@ffprobe-installer/ffprobe`), not
the system; HyperFrames downloads its own chrome-headless-shell on first render.

```bash
cd room-src/video/tv-horror
npm install
# ffmpeg-static and esbuild have install scripts; if npm skipped them:
(cd node_modules/ffmpeg-static && node install.js); (cd node_modules/esbuild && node install.js)
npm run prep      # download sources (archive.org, Wikimedia Commons) and cut 640x480 proxies into assets/
npm run grade     # (only after editing grade-*.json) write the tape treatment onto the <video> tags
npm run render    # HyperFrames render -> out/master.mp4, then the shipping encodes + poster
```

For a look before rendering: `npm run snapshot` (PNG frames + contact sheet in
`.hyperframes/artifacts/snapshots/`). Commands need these in the environment (render.sh sets
them itself):

```bash
export HYPERFRAMES_FFMPEG_PATH=$PWD/node_modules/ffmpeg-static/ffmpeg
export HYPERFRAMES_FFPROBE_PATH=$(node -p "require('@ffprobe-installer/ffprobe').path")
export HF_CLI_TELEMETRY_DISABLED=1
```

`sources/`, `assets/*.mp4|wav`, `out/` and `.hyperframes/` are git-ignored and rebuilt by the
scripts. Sources and licences: `plan/LICENSES.md` (public-domain US government CCTV and CC0
Wikimedia Commons footage; the hum/hiss bed is generated).
