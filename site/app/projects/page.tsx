"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { shelveProjects, primaryCount, type Shelved } from "@/lib/projects";
import BackLink from "@/components/BackLink";
import Ferrofluid from "@/components/Ferrofluid";
import ProjectPosters from "@/components/ProjectPosters";

/*
  Opening a project stows its slug; coming back to the Workshop spends it, so
  you land on the poster you left rather than being thrown back to 01. It's
  spent on read, so arriving here any other way (the dock, a fresh visit)
  still opens on 01.
*/
const RESUME_KEY = "workshop:resume";

function stowResume(slug: string) {
  try { sessionStorage.setItem(RESUME_KEY, slug); } catch {}
}

function spendResume(entries: Shelved[]) {
  if (typeof window === "undefined") return 0;
  try {
    const slug = sessionStorage.getItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
    const i = entries.findIndex(e => e.project.slug === slug);
    return i >= 0 ? i : 0;
  } catch {
    return 0;
  }
}

export default function ProjectsPage() {
  const [active, setActive] = useState(0);
  // Set the moment a poster is clicked: the chrome fades and a cream veil
  // washes in behind the diving poster, so the hand-off to the (also cream)
  // project page has nothing to cut against.
  const [opening, setOpening] = useState(false);
  const router = useRouter();
  // Stable identity — ProjectPosters rebuilds its whole scene when this changes.
  const entries = useMemo(() => shelveProjects(), []);
  // Read once per mount. Safe to differ from the server (0): it only seeds the
  // WebGL scroll, and the caption follows whatever poster ends up centred.
  const startIndex = useMemo(() => spendResume(entries), [entries]);
  const current = entries[active];
  // The poster stack sizes and centres itself in the space these leave free
  // wherever they cross its column (on a phone: under the heading, above the
  // counter).
  const mastRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const keepClearOf = useCallback(() => [mastRef.current, captionRef.current], []);

  return (
    <main>
      <section className="sb-page wk-page" data-dock-tone="light">
        <span className="sb-deckle sb-deckle-bottom" />

        {/* Ferrofluid ink churning under the paper */}
        <Ferrofluid
          colors={["#BC5A3C", "#2F6E66", "#C28A33"]}
          speed={0.3}
          scale={1.1}
          rimWidth={0.16}
          sharpness={3}
          glow={2.2}
          opacity={0.85}
          mixBlendMode="multiply"
        />

        {/* Masthead */}
        <div ref={mastRef} className={opening ? "wk-mast wk-chrome-out" : "wk-mast"}>
          <BackLink href="/home" label="Home" />
          <h1 className="wk-h">
            <span className="wk-h-echo" aria-hidden="true"><em>The</em> Workshop</span>
            <span className="wk-h-main"><em>The</em> Workshop</span>
          </h1>
          <p className="wk-hint">
            <span className="wk-hint-fine">scroll to rifle through · click one to open it</span>
            <span className="wk-hint-touch">drag to rifle through · tap one to open it</span>
          </p>
        </div>

        {/* Flying posters */}
        <div style={{ position: "absolute", inset: 0, zIndex: 3 }}>
          <ProjectPosters
            entries={entries}
            initialIndex={startIndex}
            keepClearOf={keepClearOf}
            onActiveChange={setActive}
            onOpenStart={() => setOpening(true)}
            onSelect={i => {
              const { slug } = entries[i].project;
              stowResume(slug);
              router.push(`/projects/${slug}`);
            }}
          />
        </div>

        {/* Cream wash that swallows the diving poster */}
        <div className={opening ? "wk-veil wk-veil-in" : "wk-veil"} aria-hidden="true" />

        {/* Caption for the poster at center stage */}
        <div ref={captionRef} className="wk-caption-wrap">
          <div key={current?.project.slug} className={opening ? "wk-caption wk-chrome-out" : "wk-caption"}>
            <p className="wk-cap-num">
              {current?.number}
              <span> / {String(primaryCount).padStart(2, "0")}</span>
            </p>
            {current?.volume && <p className="wk-cap-vol">Vol. {current.volume}</p>}
            <p className="wk-cap-title">{current?.project.title}</p>
            <p className="wk-cap-meta">
              {current?.project.context} · {current?.project.dates}
            </p>
          </div>
        </div>

        <style>{`
          @keyframes sbCaptionIn {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
          .wk-caption { animation: sbCaptionIn 0.45s ease both; }

          /* opening a poster: masthead + caption step back, cream washes in */
          @keyframes wkChromeOut {
            to { opacity: 0; transform: translateY(6px); }
          }
          .wk-chrome-out { animation: wkChromeOut 0.3s ease forwards; }

          .wk-veil {
            position: absolute;
            inset: 0;
            z-index: 8;
            background: var(--paper);
            opacity: 0;
            pointer-events: none;
          }
          .wk-veil-in {
            animation: wkVeilIn 0.42s ease-in 0.33s forwards;
          }
          @keyframes wkVeilIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          @media (prefers-reduced-motion: reduce) {
            .wk-caption, .wk-chrome-out { animation: none; }
            .wk-veil-in { animation: wkVeilIn 0.2s linear 0.4s forwards; }
          }
        `}</style>
      </section>
    </main>
  );
}
