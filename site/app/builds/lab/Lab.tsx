"use client";

import { useSyncExternalStore } from "react";
import ScenePlayer from "@/components/builds/ScenePlayer";
import { isPaused, onPause, setPaused } from "@/components/builds/player";
import { builds } from "@/lib/builds/entries";

export default function Lab({ slug, at }: { slug?: string; at?: number }) {
  const paused = useSyncExternalStore(onPause, isPaused, () => false);
  const shown = slug ? builds.filter((b) => b.slug === slug) : builds;
  return (
    <main
      style={{
        background: "var(--ed-navy)",
        color: "var(--ed-cream)",
        minHeight: "100svh",
        padding: "6rem 1rem 4rem",
        font: "1rem/1.5 var(--font-ui)",
      }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gap: "4rem" }}>
        <button type="button" onClick={() => setPaused(!paused)} style={{ justifySelf: "start", color: "inherit" }}>
          {paused ? "Play" : "Pause"}
        </button>
        {shown.map((b) => (
          <section key={b.slug}>
            <p style={{ marginBottom: "0.75rem" }}>
              <a href={`?scene=${b.slug}`}>{b.slug}</a>
            </p>
            <ScenePlayer scene={b.scene} at={at} />
          </section>
        ))}
        {!shown.length && <p>No scene called {slug}</p>}
      </div>
    </main>
  );
}
