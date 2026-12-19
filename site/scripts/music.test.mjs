// The tapes by the cassette deck: the folder scan (scripts/music-index.mjs) and the room's reading of it (lib/room/sound/music.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MAX_TAPES, buildIndex, songTitle, tapeLabel, writeIndex } from './music-index.mjs';
import { MAX_TAPES as ROOM_MAX, MusicPlayer, parseIndex } from '../lib/room/sound/music.ts';

test('music index: labels and titles lose their sort numbers and extensions', () => {
  assert.equal(tapeLabel('01 Late drives'), 'Late drives');
  assert.equal(tapeLabel('1. Late drives'), 'Late drives');
  assert.equal(tapeLabel('02 - Late drives'), 'Late drives');
  assert.equal(tapeLabel('Late drives'), 'Late drives');
  assert.equal(tapeLabel('1999'), '1999');
  assert.equal(songTitle('03 - Song name.mp3'), 'Song name');
  assert.equal(songTitle('3. Song name.m4a'), 'Song name');
  assert.equal(songTitle('Song_name.ogg'), 'Song name');
  assert.equal(MAX_TAPES, ROOM_MAX);
});

test('music index: one tape per folder, songs in order, loose track last, at most eight', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tapes-'));
  try {
    assert.deepEqual(writeIndex(dir).tapes, [], 'empty folder: no tapes');
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8')).tapes, []);
    for (let i = 10; i >= 1; i--) {
      mkdirSync(path.join(dir, `${String(i).padStart(2, '0')} Tape ${i}`));
      for (const f of ['10 Ten.mp3', '2 Two.mp3', 'cover.jpg']) writeFileSync(path.join(dir, `${String(i).padStart(2, '0')} Tape ${i}`, f), '');
    }
    mkdirSync(path.join(dir, 'Empty'));
    writeFileSync(path.join(dir, 'track.mp3'), '');
    writeFileSync(path.join(dir, 'README.txt'), '');
    const { tapes, skipped } = buildIndex(dir);
    assert.equal(tapes.length, 8);
    assert.equal(tapes[0].name, 'Tape 1');
    assert.deepEqual(tapes[0].tracks.map((t) => t.title), ['Two', 'Ten']);
    assert.equal(tapes[0].tracks[0].src, '01%20Tape%201/2%20Two.mp3');
    assert.deepEqual(skipped, ['Tape 9', 'Tape 10', '(loose files)']);
    rmSync(path.join(dir, '09 Tape 9'), { recursive: true });
    rmSync(path.join(dir, '10 Tape 10'), { recursive: true });
    for (let i = 3; i <= 8; i++) rmSync(path.join(dir, `0${i} Tape ${i}`), { recursive: true });
    const two = buildIndex(dir).tapes;
    assert.deepEqual(two.map((t) => t.name), ['Tape 1', 'Tape 2', '']);
    assert.deepEqual(two[2].tracks, [{ title: '', src: 'track.mp3' }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('music: the room reads the index defensively and the player is safe before anything loads', () => {
  assert.deepEqual(parseIndex(null), []);
  assert.deepEqual(parseIndex({ tapes: [{ name: 'A', tracks: [] }, { name: 'B', tracks: [{ title: 'x', src: 'B/x.mp3' }] }, 5] }), [
    { name: 'B', tracks: [{ title: 'x', src: 'B/x.mp3' }] },
  ]);
  const many = { tapes: Array.from({ length: 12 }, (_, i) => ({ name: `T${i}`, tracks: [{ title: 't', src: `T${i}/t.mp3` }] })) };
  assert.equal(parseIndex(many).length, ROOM_MAX);
  const m = new MusicPlayer();
  assert.equal(m.state.tape, -1);
  assert.equal(m.transport.playing, false);
  assert.doesNotThrow(() => {
    m.selectTape(2);
    m.next();
  });
});
