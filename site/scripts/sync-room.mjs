// Copies the room's assets (models, light maps, textures, still) from the project root's
// public/room into this app's public/room, which Next serves at /room/*. Test fixtures
// (selftest.*) are left out. Run by `predev` and `prebuild`; safe to run any time.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_TAPES, writeIndex } from "./music-index.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const from = path.resolve(here, "../../public/room");
const to = path.resolve(here, "../public/room");

if (!existsSync(from)) {
  if (existsSync(to)) {
    console.log(`[sync:room] ${from} not found; keeping the existing public/room`);
    process.exit(0);
  }
  console.error(`[sync:room] ${from} not found and public/room is empty`);
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
cpSync(from, to, {
  recursive: true,
  filter: (src) => !/(^|[\\/])selftest[^\\/]*$/.test(src) && !src.endsWith(".DS_Store"),
});
// The model, gzipped beside itself: the engine fetches room.glb.gz first (about a fifth smaller
// than the glb on a host that does not compress model files) and falls back to room.glb.
const glb = path.join(to, "gl/room.glb");
if (existsSync(glb)) writeFileSync(`${glb}.gz`, gzipSync(readFileSync(glb), { level: 9 }));
// walking footprints: room-src's own when it has written them, else the engine's built-in table
const collision = path.join(to, "gl/collision.json");
if (!existsSync(collision)) cpSync(path.resolve(here, "../lib/room/collision.fallback.json"), collision);
// the tapes by the cassette deck: one per folder in music/ (scripts/music-index.mjs)
const tapes = writeIndex(path.join(to, "music"));
if (tapes.skipped.length)
  console.warn(`[sync:room] only ${MAX_TAPES} tapes fit by the deck; left out: ${tapes.skipped.join(", ")}`);
console.log(`[sync:room] ${from} -> ${to} (${tapes.tapes.length} tape${tapes.tapes.length === 1 ? "" : "s"})`);
