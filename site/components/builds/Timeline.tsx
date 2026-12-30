"use client";

import Link from "next/link";
import {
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
import { builds, type BuildEntry } from "@/lib/builds/entries";
import { isPaused, onPause, setPaused } from "./player";
import Rise from "./Rise";
import ScenePlayer from "./ScenePlayer";
import { startStage } from "./stage";
import StillScene from "./StillScene";

/*
  The page: words in the ordinary flow, and one picture that stays beside them
  (stage.ts), then all nine as stills. Under reduced motion there is no stage:
  each entry has its own finished still.
*/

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

export default function Timeline() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  const all = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const still = useMedia(REDUCE);
  const paused = useSyncExternalStore(onPause, isPaused, () => false);

  useEffect(() => {
    if (still || !root.current || !canvas.current || !art.current || !top.current || !list.current || !all.current)
      return;
    return startStage(builds, {
      root: root.current,
      canvas: canvas.current,
      heading: top.current.querySelector("h1")!,
      entries: Array.from(list.current.children) as HTMLElement[],
      all: all.current,
      art: art.current,
    });
  }, [still]);

  return (
    <div ref={root} className="bl-flow" data-live={still ? undefined : ""}>
      {!still && (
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
          {builds.map((b, i) => (
            <li
              key={b.slug}
              id={b.slug}
              className="bl-entry"
              style={{ "--gap": gap(i), "--after": gap(i + 1) } as CSSProperties}
            >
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
              {still && <StillScene scene={b.scene} />}
            </li>
          ))}
        </ol>
      </div>

      <All ref={all} />

      {!still && (
        <div className="bl-foot">
          <button type="button" className="bl-pause" onClick={() => setPaused(!paused)}>
            {paused ? "Play" : "Pause"}
          </button>
        </div>
      )}
    </div>
  );
}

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
function All({ ref }: { ref: Ref<HTMLElement> }) {
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = (slug: string) => setPlaying((now) => (now === slug ? null : now));
  return (
    <nav ref={ref} className="bl-all" aria-label="Builds">
      {builds.map((b) => (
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
function Shot({ build, playing, onTap }: { build: BuildEntry; playing: boolean; onTap: () => void }) {
  const link = useRef<HTMLAnchorElement>(null);
  const click = (e: MouseEvent) => {
    if ((e.nativeEvent as globalThis.PointerEvent).pointerType === "touch") onTap();
    else link.current?.click();
  };
  return (
    <>
      <div className="bl-tile-art" onClick={click}>
        <div inert>
          <ScenePlayer scene={build.scene} fps={15} playing={playing} />
        </div>
      </div>
      <Link ref={link} href={`#${build.slug}`} className="bl-tile-title">
        <span>{whole(build.title)}</span>
      </Link>
    </>
  );
}
