#!/usr/bin/env bash
# Builds the one combined site: the 3D room (Vite) inside the portfolio (Next.js, ./site).
#
#   bash scripts/build-site.sh            build everything
#   bash scripts/build-site.sh --serve    ...then serve it: next start on port 3124
#
# Layout on the one origin (see site/next.config.ts):
#   /             the room        site/public/room-app/index.html (a beforeFiles rewrite)
#   /room-app/*   the room's app shell: index.html + Vite's hashed assets (Vite base /room-app/)
#   /room/*       the room's models, light maps and textures (public/room/, loaded by absolute path)
#   /home         the portfolio's home page; /projects, /luca, ... are the portfolio's own routes
#
# The room is built into .work/site/room-dist (not dist/), then copied into site/public/.
# The room's window leads to VITE_PORTFOLIO_URL, set to /home here (src/lib/site.ts).
# Neither the dev server on 3123 nor anything in src/ or public/ is touched.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE="$ROOT/site"
OUT="$ROOT/.work/site/room-dist"
PORT="${PORT:-3124}"

cd "$ROOT"
[ -d node_modules ] || npm ci --no-audit --no-fund
[ -d "$SITE/node_modules" ] || npm ci --no-audit --no-fund --prefix "$SITE"

echo "== room: typecheck + vite build (base /room-app/, portfolio at /home)"
npx tsc --noEmit
VITE_PORTFOLIO_URL=/home npx vite build --base=/room-app/ --outDir "$OUT" --emptyOutDir

echo "== copy the room into site/public"
[ -f "$OUT/index.html" ] && [ -d "$OUT/room" ] || { echo "room build is missing index.html or room/" >&2; exit 1; }
rm -rf "$SITE/public/room-app" "$SITE/public/room"
mkdir -p "$SITE/public/room-app"
cp -r "$OUT/room" "$SITE/public/room"
for entry in "$OUT"/*; do
  [ "$(basename "$entry")" = room ] || cp -r "$entry" "$SITE/public/room-app/"
done

echo "== portfolio: next build"
(cd "$SITE" && npm run build)

if [ "${1:-}" = "--serve" ]; then
  echo "== serving on http://localhost:$PORT  (/ = the room, /home = the portfolio)"
  # node directly: the npm/npx wrapper would sit in memory beside the server (about 85 MB)
  cd "$SITE" && exec node node_modules/next/dist/bin/next start -p "$PORT"
fi
