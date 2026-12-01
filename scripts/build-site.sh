#!/usr/bin/env bash
# Builds the one site: the portfolio (Next.js, ./site) with the 3D room at / as a React Three
# Fiber scene inside it (site/components/room, site/lib/room).
#
#   bash scripts/build-site.sh            build
#   bash scripts/build-site.sh --serve    ...then serve it: next start on port 3124
#
# Layout on the one origin:
#   /             the room (site/app/page.tsx + the Canvas mounted in site/app/layout.tsx)
#   /room/*       the room's models, light maps and textures: public/room/ copied into
#                 site/public/room/ by `npm run sync:room` (site's prebuild runs it)
#   /home         the portfolio's home page; /projects, /luca, ... are the portfolio's own routes
#
# The old Vite build of the room (root src/, kept as the reference implementation) is not part
# of the site any more.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE="$ROOT/site"
PORT="${PORT:-3124}"

[ -d "$SITE/node_modules" ] || npm ci --no-audit --no-fund --prefix "$SITE"

echo "== site: sync the room's assets + next build"
(cd "$SITE" && npm run build)

if [ "${1:-}" = "--serve" ]; then
  echo "== serving on http://localhost:$PORT  (/ = the room, /home = the portfolio)"
  # node directly: the npm/npx wrapper would sit in memory beside the server (about 85 MB)
  cd "$SITE" && exec node node_modules/next/dist/bin/next start -p "$PORT"
fi
