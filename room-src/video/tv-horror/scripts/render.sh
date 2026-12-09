#!/usr/bin/env bash
# Renders the composition with HyperFrames, then encodes the files the room ships:
#   public/room/video/tv-horror.mp4  (H.264 640x480, AAC mono, faststart)
#   public/room/video/tv-horror.webm (VP9 + Opus)
#   public/room/video/tv-horror-poster.jpg
# into the repo's public/room (the source of truth; site/scripts/sync-room.mjs copies it into
# site/public/room on dev/build) and straight into site/public/room so a running dev server sees it.
set -euo pipefail
cd "$(dirname "$0")/.."
export HYPERFRAMES_FFMPEG_PATH="$PWD/node_modules/ffmpeg-static/ffmpeg"
export HYPERFRAMES_FFPROBE_PATH="$(node -p "require('@ffprobe-installer/ffprobe').path")"
export HF_CLI_TELEMETRY_DISABLED=1
FF="$HYPERFRAMES_FFMPEG_PATH"
OUT=../../../public/room/video
SITE=../../../site/public/room/video
mkdir -p out "$OUT"

npx hyperframes render -q delivery --fps 30 -o out/master.mp4

# Shipping encodes. Keyframe every 2 s so seeking/looping is cheap; mono 64k audio (the room
# starts it muted). -tune grain keeps the tape noise from turning to mush at this bitrate.
X264=(-c:v libx264 -preset veryslow -tune grain -profile:v main -b:v 700k -maxrate 900k -bufsize 1800k -pix_fmt yuv420p -g 60 -keyint_min 60 -sc_threshold 0)
$FF -v error -y -i out/master.mp4 "${X264[@]}" -pass 1 -passlogfile out/x264 -an -f mp4 /dev/null
$FF -v error -y -i out/master.mp4 "${X264[@]}" -pass 2 -passlogfile out/x264 -c:a aac -b:a 64k -ac 1 -ar 44100 -movflags +faststart "$OUT/tv-horror.mp4"
$FF -v error -y -i out/master.mp4 -c:v libvpx-vp9 -b:v 600k -minrate 300k -maxrate 900k -deadline good -cpu-used 2 -row-mt 1 -g 60 \
  -pix_fmt yuv420p -c:a libopus -b:a 48k -ac 1 "$OUT/tv-horror.webm"
# Poster: the empty corridor, early on.
$FF -v error -y -ss 5 -i out/master.mp4 -frames:v 1 -q:v 4 "$OUT/tv-horror-poster.jpg"
mkdir -p "$SITE" && cp "$OUT"/tv-horror.mp4 "$OUT"/tv-horror.webm "$OUT"/tv-horror-poster.jpg "$SITE"/
ls -la "$OUT"
