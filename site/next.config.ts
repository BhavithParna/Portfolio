import path from "node:path";
import type { NextConfig } from "next";

/*
  One origin, two apps.

    /            the 3D room: a static Vite build copied into public/ by the
                 project root's `npm run build:site` (scripts/build-site.sh)
                   public/room-app/   index.html + hashed assets (Vite base /room-app/)
                   public/room/       the room's models, light maps, textures
    /home        this app's home page (the Hero first)
    everything else is this app's own routes (/projects, /luca, ...).

  There is no app/page.tsx: "/" is rewritten to the room's index.html. The
  rule sits in beforeFiles so it wins before any page or public file is
  checked. Both public folders are build output (see .gitignore).
*/
const nextConfig: NextConfig = {
  // this app sits inside the room project, which has its own lockfile one
  // level up: pin the root here so Next does not pick the parent
  turbopack: { root: path.resolve(__dirname) },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/", destination: "/room-app/index.html" }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
