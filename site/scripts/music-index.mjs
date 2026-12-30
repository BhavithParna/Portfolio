// The room's tapes: scans public/room/music/ (this app's copy, written by sync-room.mjs) and writes
// public/room/music/index.json, which the room fetches after the visitor's entry click
// (lib/room/sound/music.ts). Run by sync-room.mjs (predev, prebuild); also on its own:
//   node scripts/music-index.mjs [musicDir]
//
// Layout (the owner adds these himself, in <repo>/public/room/music/):
//   <Playlist name>/<songs>   one folder = one tape; the folder name is the tape's label, less a
//                             leading sort prefix ("01 ", "1. ", "02 - "); songs play in filename order
//   track.mp3 (or any loose audio file at the top)   one more tape with no name, after the named ones
// At most MAX_TAPES tapes, in alphabetical order of the folder names; the rest are left out (a warning).
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_TAPES = 8;
export const AUDIO = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$/i;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const byName = (a, b) => collator.compare(a, b);

/** "01 Late drives" / "1. Late drives" / "02 - Late drives" -> "Late drives". */
export function tapeLabel(folder) {
  const s = folder.replace(/^\s*\d+\s*(?:[.)_-]\s*|\s+)/, "").trim();
  return s || folder.trim();
}

/** "03 - Song name.mp3" / "3. Song name.m4a" / "Song name.ogg" -> "Song name". */
export function songTitle(file) {
  const base = file.replace(/\.[^.]+$/, "");
  const s = base
    .replace(/^\s*\d+\s*(?:[.)_-]\s*|\s+)/, "")
    .replace(/_/g, " ")
    .trim();
  return s || base.trim();
}

const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
const visible = (n) => !n.startsWith(".") && !n.startsWith("_");

/** The index for one music folder: { tapes: [{ name, tracks: [{ title, src }] }], skipped: [...] }. */
export function buildIndex(dir) {
  const tapes = [];
  const loose = [];
  if (!existsSync(dir)) return { tapes, skipped: [] };
  const names = readdirSync(dir).filter(visible).sort(byName);
  for (const n of names) {
    const full = path.join(dir, n);
    const st = statSync(full);
    if (st.isDirectory()) {
      const tracks = readdirSync(full)
        .filter((f) => visible(f) && AUDIO.test(f) && statSync(path.join(full, f)).isFile())
        .sort(byName)
        .map((f) => ({ title: songTitle(f), src: enc(`${n}/${f}`) }));
      if (tracks.length) tapes.push({ name: tapeLabel(n), tracks });
    } else if (st.isFile() && AUDIO.test(n)) {
      loose.push({ title: n === "track.mp3" ? "" : songTitle(n), src: enc(n) });
    }
  }
  if (loose.length) tapes.push({ name: "", tracks: loose });
  const skipped = tapes.slice(MAX_TAPES).map((t) => t.name || "(loose files)");
  return { tapes: tapes.slice(0, MAX_TAPES), skipped };
}

export function writeIndex(dir) {
  const { tapes, skipped } = buildIndex(dir);
  // always written, empty too: the room then knows there is nothing to fetch (no 404 for track.mp3)
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "index.json");
  writeFileSync(file, JSON.stringify({ version: 1, tapes }, null, 1) + "\n");
  return { tapes, skipped, file };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dir = path.resolve(process.argv[2] ?? path.join(here, "../public/room/music"));
  const r = writeIndex(dir);
  console.log(
    `[music] ${r.tapes.length} tape(s)${r.tapes.length ? ": " + r.tapes.map((t) => `${t.name || "(no name)"} (${t.tracks.length})`).join(", ") : ""}`,
  );
  if (r.skipped.length)
    console.warn(`[music] only ${MAX_TAPES} tapes fit by the deck; left out: ${r.skipped.join(", ")}`);
}
