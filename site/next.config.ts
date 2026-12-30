import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/*
  One app on one origin:

    /            the 3D room: a React Three Fiber scene mounted in the root layout
                 (components/room), with its models, light maps and textures in public/room/
                 (copied from ../public/room by `npm run sync:room`, run before dev and build)
    /home        the portfolio's home page (the Hero first)
    everything else is this app's own routes (/builds, /luca, ...).
*/
/*
  The room's files under /room/* keep their names, so each URL the engine and the pages request
  carries ?v=<this>: a hash of those files' contents. A new bake gives new URLs, which lets
  the files be cached for a year as immutable (headers below, and netlify.toml for the CDN).
*/
function roomVersion(): string {
  const dir = path.join(__dirname, "public/room");
  if (!existsSync(dir)) return "0";
  const h = createHash("sha1");
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const f = path.join(d, name);
      if (statSync(f).isDirectory()) walk(f);
      else if (!name.startsWith(".")) h.update(path.relative(dir, f)).update(readFileSync(f));
    }
  };
  walk(dir);
  return h.digest("hex").slice(0, 10);
}

const IMMUTABLE = "public, max-age=31536000, immutable";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_ROOM_VERSION: roomVersion() },
  async headers() {
    return [
      // versioned by ?v= (lib/room/engine/net.ts roomUrl): safe to keep for good
      // in dev the ?v= hash is computed once at server start, so a rebake mid-session would keep
      // the old files: never cache them in dev
      {
        source: "/room/:path*",
        headers: [{ key: "Cache-Control", value: process.env.NODE_ENV === "production" ? IMMUTABLE : "no-store" }],
      },
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
  // the old Workshop (/projects) is gone: its links land on the build log, at the project's entry
  async redirects() {
    return [
      // a route named "index" is served as "/" in a production build, so the Index lives at /channels
      { source: "/index", destination: "/channels", permanent: false },
      { source: "/projects", destination: "/builds", permanent: true },
      { source: "/projects/:slug", destination: "/builds#:slug", permanent: true },
    ];
  },
  // a second build output beside the default (verification builds must not overwrite a running one)
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // this app sits inside the room project, which has its own lockfile one
  // level up: pin the root here so Next does not pick the parent
  turbopack: { root: path.resolve(__dirname) },
  // three ships modern ESM with `three/addons/*` subpath exports
  transpilePackages: ["three"],
};

export default nextConfig;
