#!/usr/bin/env bash
# Downloads the public-domain / CC0 source footage (see ../README.md and plan/LICENSES.md)
# into sources/ (git-ignored) and cuts the 640x480 H.264 proxies the composition plays
# into assets/. Re-running is safe; downloads are skipped when present.
set -euo pipefail
cd "$(dirname "$0")/.."
FF=node_modules/ffmpeg-static/ffmpeg
mkdir -p sources assets
UA="tv-horror-asset-prep/1.0"

get() { [ -s "sources/$1" ] || curl -fsSL -A "$UA" -o "sources/$1" "$2"; }

# US Dept. of the Interior security-camera clips, released under FOIA (US federal work, public domain)
get doi-north-164335.mp4 "https://archive.org/download/InteriorVideoFloor4NorthHallway/14_20171206t164335_20171206t164500.mp4"
get doi-north-162845.mp4 "https://archive.org/download/InteriorVideoFloor4NorthHallway/14_20171206t162845_20171206t162915.mp4"
# Wikimedia Commons, CC0
get splitflap.webm "https://upload.wikimedia.org/wikipedia/commons/6/64/Split-flap_display_at_German_train_station.webm"
get vhs-static.webm "https://upload.wikimedia.org/wikipedia/commons/9/93/Old_VHS_tape_ending_black_screen_static.webm"

ENC=(-c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -g 15 -movflags +faststart -an)
V=(-v error -y)

# The corridor, empty (82 s of ~1 fps time-lapse CCTV), normalised to 30 fps CFR.
$FF "${V[@]}" -i sources/doi-north-164335.mp4 -vf "fps=30,scale=640:480:flags=lanczos" "${ENC[@]}" assets/hall-empty.mp4
# Same camera, a man standing still at the far end of the corridor.
$FF "${V[@]}" -i sources/doi-north-162845.mp4 -vf "fps=30,scale=640:480:flags=lanczos" "${ENC[@]}" assets/hall-figure.mp4
# The same clip from 8 s on (no one near the camera) run backwards at 7x, for the rewind.
$FF "${V[@]}" -ss 8 -i sources/doi-north-162845.mp4 -vf "fps=30,scale=640:480:flags=lanczos,reverse,setpts=PTS/7" -r 30 "${ENC[@]}" assets/hall-rewind.mp4
# Departure board, cropped to the flapping destinations (no operator logo).
$FF "${V[@]}" -i sources/splitflap.webm -vf "crop=440:330:60:110,scale=640:480:flags=lanczos,fps=30" "${ENC[@]}" assets/board.mp4
# Real tape run-out static (black with dropouts), cropped to 4:3, and its sound.
$FF "${V[@]}" -i sources/vhs-static.webm -vf "crop=960:720:160:0,scale=640:480:flags=lanczos,fps=30" "${ENC[@]}" assets/tape-static.mp4
$FF "${V[@]}" -i sources/vhs-static.webm -vn -ac 1 -ar 48000 -c:a pcm_s16le assets/tape-static.wav

# Room tone: 60 Hz mains hum with its harmonics plus tape hiss, generated (no third-party audio).
$FF "${V[@]}" -f lavfi -i "sine=f=60:d=40:sample_rate=48000" -f lavfi -i "sine=f=120:d=40:sample_rate=48000" \
  -f lavfi -i "sine=f=180:d=40:sample_rate=48000" -f lavfi -i "anoisesrc=d=40:c=pink:r=48000:a=1:s=7" \
  -filter_complex "[0]volume=0.05[a];[1]volume=0.025[b];[2]volume=0.012[c];[3]highpass=f=1500,lowpass=f=9000,volume=0.05[d];[a][b][c][d]amix=inputs=4:normalize=0,afade=t=in:d=0.05,afade=t=out:st=39.95:d=0.05" \
  -ac 1 -c:a pcm_s16le assets/room-tone.wav

ls -la assets
