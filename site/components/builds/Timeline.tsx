"use client";

import Link from "next/link";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type Ref,
} from "react";
import { Echo } from "@/components/edition/Echo";
import type { BuildEntry } from "@/lib/builds/entries";
import { isPaused, onPause, setPaused } from "./player";
import Rise, { PHONE } from "./Rise";

/*
  The page: words in the ordinary flow, and one picture that stays beside them
  (stage.ts), then all nine as stills. Under reduced motion there is no stage:
  each entry has its own finished still. A phone has the words alone, on a line
  that fills as they are read (builds.css). The server cannot tell a phone, so
  it sends the wide page and builds.css hides the pictures until React drops them.
*/

type Entry = Pick<BuildEntry, "slug" | "title" | "dates" | "context" | "points">;

const pictures = () => import("./Picture");
const Picture = lazy(pictures);

const REDUCE = "(prefers-reduced-motion: reduce)";
const useMedia = (query: string) =>
  useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );

/** Months between an entry and the newer one above it. TEER is "Summer 2026", the helmet "2025": middles. */
const GAPS = [0, 1, 0, 2, 3, 1, 0, 7, 18];

const gap = (i: number) => Math.sqrt((GAPS[i] ?? 0) / 18).toFixed(3);

export default function Timeline({ entries }: { entries: Entry[] }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  const all = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const still = useMedia(REDUCE);
  const phone = useMedia(PHONE);
  const live = !still && !phone;
  const paused = useSyncExternalStore(onPause, isPaused, () => false);

  useEffect(() => {
    // a phone's first render is still the server's, the wide one: fetch nothing for it
    if (window.matchMedia(PHONE).matches) return;
    if (!live || !root.current || !canvas.current || !art.current || !top.current || !list.current || !all.current)
      return;
    const parts = {
      root: root.current,
      canvas: canvas.current,
      heading: top.current.querySelector("h1")!,
      entries: Array.from(list.current.children) as HTMLElement[],
      all: all.current,
      art: art.current,
    };
    let stop = () => {},
      gone = false;
    void pictures().then(({ builds, startStage }) => {
      if (!gone) stop = startStage(builds, parts);
    });
    return () => {
      gone = true;
      stop();
    };
  }, [live]);

  return (
    <div ref={root} className="bl-flow" data-live={live ? "" : undefined}>
      {live && (
        <div className="bl-rail">
          <div className="bl-stage">
            <div className="bl-cover" />
            <canvas ref={canvas} className="bl-type" aria-hidden="true" />
            <div ref={art} className="bl-live" role="img" tabIndex={0} hidden />
          </div>
        </div>
      )}

      <div className="bl-run">
        <header ref={top} className="bl-top">
          <Echo as="h1" layers={4} className="bl-title">
            Builds
          </Echo>
        </header>

        <ol className="bl-list" ref={list}>
          {entries.map((b, i) => (
            <li
              key={b.slug}
              id={b.slug}
              className="bl-entry"
              style={{ "--gap": gap(i), "--after": gap(i + 1) } as CSSProperties}
            >
              <Track />
              <article className="bl-words" data-words="">
                <header className="bl-head">
                  <Rise as="p" className="bl-when">
                    <span className="bl-date">{b.dates}</span> <span>{b.context}</span>
                  </Rise>
                  <Rise as="h2" className="bl-name">
                    {whole(b.title)}
                  </Rise>
                </header>
                {b.points.map((p) => (
                  <Rise key={p} as="p" className="bl-point">
                    {p}
                  </Rise>
                ))}
              </article>
              {still && !phone && (
                <Suspense fallback={<div className="bl-art bl-wait" />}>
                  <Picture slug={b.slug} />
                </Suspense>
              )}
            </li>
          ))}
        </ol>
      </div>

      {!phone && <All ref={all} entries={entries} />}

      {live && (
        <div className="bl-foot">
          <button type="button" className="bl-pause" onClick={() => setPaused(!paused)}>
            {paused ? "Play" : "Pause"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Phones: an entry's mark and the line down to the next. The ember in each stands still on the screen while the page goes by (builds.css). */
const Track = () => (
  <span className="bl-track" aria-hidden="true">
    <span className="bl-line">
      <span>
        <span />
      </span>
    </span>
    <span className="bl-mark">
      <span>
        <span />
      </span>
    </span>
  </span>
);

/** A title whose hyphened words stay in one piece. */
const whole = (title: string) =>
  title.split(/(\S+-\S+)/).map((s, i) =>
    i % 2 ? (
      <span key={i} className="bl-whole">
        {s}
      </span>
    ) : (
      s
    ),
  );

/** All nine, still. One plays while it is pointed at or its title has the focus, or on a touch screen from one tap to the next. */
function All({ ref, entries }: { ref: Ref<HTMLElement>; entries: Entry[] }) {
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = (slug: string) => setPlaying((now) => (now === slug ? null : now));
  return (
    <nav ref={ref} className="bl-all" aria-label="Builds">
      {entries.map((b) => (
        <div
          key={b.slug}
          className="bl-tile"
          onPointerEnter={(e: PointerEvent) => {
            if (e.pointerType !== "touch") setPlaying(b.slug);
          }}
          onPointerLeave={(e: PointerEvent) => {
            if (e.pointerType !== "touch") stop(b.slug);
          }}
          onFocus={(e: FocusEvent) => {
            if (e.target.matches(":focus-visible")) setPlaying(b.slug);
          }}
          onBlur={() => stop(b.slug)}
        >
          <Shot
            build={b}
            playing={playing === b.slug}
            onTap={() => setPlaying((now) => (now === b.slug ? null : b.slug))}
          />
        </div>
      ))}
    </nav>
  );
}

/** A picture over its title. The title is the link; a mouse can use the picture for it too. */
function Shot({ build, playing, onTap }: { build: Entry; playing: boolean; onTap: () => void }) {
  const link = useRef<HTMLAnchorElement>(null);
  const click = (e: MouseEvent) => {
    if ((e.nativeEvent as globalThis.PointerEvent).pointerType === "touch") onTap();
    else link.current?.click();
  };
  return (
    <>
      <div className="bl-tile-art" onClick={click}>
        <div inert>
          <Suspense fallback={<div className="bl-wait" />}>
            <Picture slug={build.slug} playing={playing} />
          </Suspense>
        </div>
      </div>
      <Link ref={link} href={`#${build.slug}`} className="bl-tile-title">
        <span>{whole(build.title)}</span>
      </Link>
    </>
  );
}
