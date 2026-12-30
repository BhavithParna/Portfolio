// The tapes by the cassette deck: the folder scan (scripts/music-index.mjs) and the room's reading of it (lib/room/sound/music.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { MAX_TAPES, buildIndex, songTitle, tapeLabel, writeIndex } from "./music-index.mjs";
import {
  MAX_TAPES as ROOM_MAX,
  MUSIC_LEVEL,
  MusicPlayer,
  VOLUME_DB,
  VOLUME_DEFAULT,
  VOLUME_STEPS,
  nextVolume,
  parseIndex,
  parseVolume,
  volumeGain,
  volumeLabel,
} from "../lib/room/sound/music.ts";

test("music index: labels and titles lose their sort numbers and extensions", () => {
  assert.equal(tapeLabel("01 Late drives"), "Late drives");
  assert.equal(tapeLabel("1. Late drives"), "Late drives");
  assert.equal(tapeLabel("02 - Late drives"), "Late drives");
  assert.equal(tapeLabel("Late drives"), "Late drives");
  assert.equal(tapeLabel("1999"), "1999");
  assert.equal(songTitle("03 - Song name.mp3"), "Song name");
  assert.equal(songTitle("3. Song name.m4a"), "Song name");
  assert.equal(songTitle("Song_name.ogg"), "Song name");
  assert.equal(MAX_TAPES, ROOM_MAX);
});

test("music index: one tape per folder, songs in order, loose track last, at most eight", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "tapes-"));
  try {
    assert.deepEqual(writeIndex(dir).tapes, [], "empty folder: no tapes");
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, "index.json"), "utf8")).tapes, []);
    for (let i = 10; i >= 1; i--) {
      mkdirSync(path.join(dir, `${String(i).padStart(2, "0")} Tape ${i}`));
      for (const f of ["10 Ten.mp3", "2 Two.mp3", "cover.jpg"])
        writeFileSync(path.join(dir, `${String(i).padStart(2, "0")} Tape ${i}`, f), "");
    }
    mkdirSync(path.join(dir, "Empty"));
    writeFileSync(path.join(dir, "track.mp3"), "");
    writeFileSync(path.join(dir, "README.txt"), "");
    const { tapes, skipped } = buildIndex(dir);
    assert.equal(tapes.length, 8);
    assert.equal(tapes[0].name, "Tape 1");
    assert.deepEqual(
      tapes[0].tracks.map((t) => t.title),
      ["Two", "Ten"],
    );
    assert.equal(tapes[0].tracks[0].src, "01%20Tape%201/2%20Two.mp3");
    assert.deepEqual(skipped, ["Tape 9", "Tape 10", "(loose files)"]);
    rmSync(path.join(dir, "09 Tape 9"), { recursive: true });
    rmSync(path.join(dir, "10 Tape 10"), { recursive: true });
    for (let i = 3; i <= 8; i++) rmSync(path.join(dir, `0${i} Tape ${i}`), { recursive: true });
    const two = buildIndex(dir).tapes;
    assert.deepEqual(
      two.map((t) => t.name),
      ["Tape 1", "Tape 2", ""],
    );
    assert.deepEqual(two[2].tracks, [{ title: "", src: "track.mp3" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("music: the room reads the index defensively and the player is safe before anything loads", () => {
  assert.deepEqual(parseIndex(null), []);
  assert.deepEqual(
    parseIndex({ tapes: [{ name: "A", tracks: [] }, { name: "B", tracks: [{ title: "x", src: "B/x.mp3" }] }, 5] }),
    [{ name: "B", tracks: [{ title: "x", src: "B/x.mp3" }] }],
  );
  const many = {
    tapes: Array.from({ length: 12 }, (_, i) => ({ name: `T${i}`, tracks: [{ title: "t", src: `T${i}/t.mp3` }] })),
  };
  assert.equal(parseIndex(many).length, ROOM_MAX);
  const m = new MusicPlayer();
  assert.equal(m.state.tape, -1);
  assert.equal(m.transport.playing, false);
  assert.doesNotThrow(() => {
    m.selectTape(2);
    m.next();
  });
});

test("volume knob: silent at 0, the old level at the top, a quiet default in the lower middle, always rising", () => {
  assert.equal(volumeGain(0), 0);
  assert.equal(volumeGain(1), 1);
  assert.ok(Math.abs(MUSIC_LEVEL * volumeGain(1) - 0.3) < 1e-9, "top = the old music level");
  let prev = -1;
  for (let i = 0; i <= 100; i++) {
    const g = volumeGain(i / 100);
    assert.ok(g > prev || (i === 0 && g === 0), `rises at ${i}`);
    prev = g;
  }
  assert.ok(VOLUME_DEFAULT > 0.2 && VOLUME_DEFAULT < 0.5);
  const dflt = volumeGain(VOLUME_DEFAULT);
  assert.ok(Math.abs(20 * Math.log10(dflt) + 10) < 0.01, "default is 10 dB under the old level");
  assert.equal(VOLUME_DB.length, VOLUME_STEPS + 1);
  assert.equal(volumeGain(-3), 0);
  assert.equal(volumeGain(9), 1);
  assert.equal(volumeGain(NaN), dflt);
});

test("volume knob: a click is one notch up and wraps from the top to silence; labels and storage", () => {
  assert.equal(nextVolume(0), 0.1);
  assert.equal(nextVolume(VOLUME_DEFAULT), 0.5);
  assert.equal(nextVolume(0.97), 0);
  assert.equal(nextVolume(1), 0);
  const seen = [];
  let p = 0;
  for (let i = 0; i < VOLUME_STEPS + 1; i++) {
    seen.push(volumeLabel(p));
    p = nextVolume(p);
  }
  assert.deepEqual(seen.slice(0, 3), ["VOL 0", "VOL 1", "VOL 2"]);
  assert.equal(seen[VOLUME_STEPS], "VOL 10");
  assert.equal(p, 0);
  assert.equal(parseVolume(null), VOLUME_DEFAULT);
  assert.equal(parseVolume("abc"), VOLUME_DEFAULT);
  assert.equal(parseVolume(""), VOLUME_DEFAULT);
  assert.equal(parseVolume("0.7"), 0.7);
  assert.equal(parseVolume("5"), 1);
  assert.equal(parseVolume("-1"), 0);
});

test("volume knob: the player keeps it, and it does not touch duck or reset", () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  try {
    const m = new MusicPlayer();
    assert.equal(m.volumePosition, VOLUME_DEFAULT);
    const heard = [];
    m.onVolume((p) => heard.push(p));
    m.setVolume(0.7);
    m.setVolume(7);
    assert.deepEqual(heard, [0.7, 1]);
    assert.equal(store.get("room-volume"), "1");
    m.duck(0.2, 1);
    m.reset(1);
    assert.equal(m.volumePosition, 1, "reset leaves the knob alone");
    assert.equal(new MusicPlayer().volumePosition, 1, "remembered by the next player");
    store.set("room-volume", "junk");
    assert.equal(new MusicPlayer().volumePosition, VOLUME_DEFAULT);
  } finally {
    delete globalThis.localStorage;
  }
});
