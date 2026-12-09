import type { Metadata, Viewport } from "next";
import { projects } from "@/lib/projects";
// Shell owns the edition primitives and the masthead (components/edition). The masthead
// is drawn by the root layout's nav until the Shell agent swaps it; nothing to import here.
import { Echo } from "@/components/edition/Echo";
import { Reveal } from "@/components/edition/Reveal";
import FadeIn from "./FadeIn";
import "./builds.css";

export const metadata: Metadata = {
  title: "Builds | Bhavith Parna",
  description: "A log of what I have built: devices, software and research, newest first.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

const entries = projects
  .filter((p) => p.log)
  .sort((a, b) => b.log!.sort - a.log!.sort);

export default function BuildsPage() {
  return (
    <main className="bl-page" data-dock-tone="dark">
      <header className="bl-head">
        <Echo as="h1" layers={3} className="bl-title">Builds</Echo>
      </header>

      <ol className="bl-spine">
        {entries.map((p) => {
          const log = p.log!;
          const photo = log.photos?.[0];
          const hasBody = log.built || log.hardest;
          return (
            <li key={p.slug} id={p.slug} className="bl-entry">
              <div className="bl-when">
                <span className="bl-date">{p.dates}</span>
                <span className="bl-ctx">{p.context}</span>
              </div>
              <span className="bl-dot" aria-hidden="true" />
              <article className="bl-body">
                <Reveal as="h2" className="bl-name">{p.title}</Reveal>
                <Reveal as="p" className="bl-what">{log.what}</Reveal>
                {(hasBody || photo || log.number) && (
                  <div className={"bl-detail" + (photo ? " has-photo" : "")}>
                    <div className="bl-text">
                      {log.built && (
                        <FadeIn as="div" className="bl-row">
                          <h3 className="bl-k">What I built</h3>
                          <p>{log.built}</p>
                        </FadeIn>
                      )}
                      {log.hardest && (
                        <FadeIn as="div" className="bl-row">
                          <h3 className="bl-k">The hardest part</h3>
                          <p>{log.hardest}</p>
                        </FadeIn>
                      )}
                      {log.number && (
                        <FadeIn as="div" className="bl-num">
                          <span className="bl-fig">{log.number.value}</span>
                          <span className="bl-figk">{log.number.label}</span>
                        </FadeIn>
                      )}
                    </div>
                    {photo && (
                      <FadeIn as="figure" className={"bl-photo" + (photo.h > photo.w ? " tall" : "")} style={{ aspectRatio: `${photo.w} / ${photo.h}` }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo.src} width={photo.w} height={photo.h} alt={photo.alt} loading="lazy" decoding="async" />
                      </FadeIn>
                    )}
                  </div>
                )}
              </article>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
