"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MUSIC_BASE, MUSIC_INDEX } from "@/lib/room/sound/music";

/* The room's three tapes, played plainly. Nothing sounds until play is called from a click. */

type Tape = { name: string; tracks: { title: string; src: string }[] };
const VOLUME = 0.25;

export function useTapes() {
  const [tapes, setTapes] = useState<Tape[]>([]);
  const [on, setOn] = useState<{ tape: number; song: string } | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let gone = false;
    fetch(MUSIC_BASE + MUSIC_INDEX)
      .then((r) => r.json())
      .then((d: { tapes: Tape[] }) => {
        if (!gone) setTapes(d.tapes);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      audio.current?.pause();
      audio.current = null;
    };
  }, []);

  const play = useCallback(
    async function start(tape: number, n = 0): Promise<void> {
      const t = tapes[tape];
      if (!t?.tracks[n]) return;
      const el = (audio.current ??= new Audio());
      el.volume = VOLUME;
      el.src = MUSIC_BASE + t.tracks[n].src;
      el.onended = () => void start(tape, (n + 1) % t.tracks.length);
      setOn({ tape, song: t.tracks[n].title });
      await el.play().catch(() => {
        if (audio.current === el && el.paused) setOn(null);
      });
    },
    [tapes],
  );
  const stop = useCallback(() => {
    audio.current?.pause();
    setOn(null);
  }, []);

  /** the play key: pause, carry on from there, or start the first tape */
  const last = useRef<{ tape: number; song: string } | null>(null);
  useEffect(() => {
    if (on) last.current = on;
  }, [on]);
  const toggle = useCallback(() => {
    const el = audio.current;
    if (el && !el.paused) return stop();
    if (!el || !last.current) return void play(0);
    setOn(last.current);
    el.play().catch(() => setOn(null));
  }, [play, stop]);

  return { tapes, on, play, stop, toggle };
}
