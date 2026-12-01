"use client";

import gsap from "gsap";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { projects, shelveProjects, type Project } from "@/lib/projects";
import type { RoomCore } from "@/lib/room/engine/core";
import { manifest, type ManifestEntry } from "@/lib/room/manifest";
import { ABOUT, CONTACT, OWNER, projectUrl } from "@/lib/room/site";
import Echo from "./Echo";

/*
  The sheet: a printed page that lies over the room when an object is chosen (port of the Vite
  build's ui/panel.ts). Project objects read from lib/projects.ts; the framed photo is About; the
  envelope is Contact; everything else shows its short note. Back (and Escape) steps out to where
  the visitor was standing.
*/

const shelved = shelveProjects(projects);

function Foot({ link, onBack }: { link?: { label: string; href: string }; onBack: () => void }) {
  return (
    <div className="sheet-foot">
      {link ? (
        link.href.startsWith("/") ? (
          <Link href={link.href}>{link.label}</Link>
        ) : (
          <a href={link.href} target="_blank" rel="noopener">
            {link.label}
          </a>
        )
      ) : (
        <span />
      )}
      <button type="button" onClick={onBack}>
        Back · Esc
      </button>
    </div>
  );
}

const Title = ({ text }: { text: string }) => <Echo as="h2" className="sheet-title" text={text} id="sheet-title" tabIndex={-1} />;

const Meta = ({ left, right }: { left: string; right: string }) => (
  <p className="sheet-meta">
    <span>{left}</span>
    <span>{right}</span>
  </p>
);

function ProjectSheet({ p, onBack }: { p: Project; onBack: () => void }) {
  const s = shelved.find((x) => x.project.slug === p.slug);
  if (p.classified) {
    return (
      <>
        <div className="sheet-scroll">
          <span className="sheet-no" aria-hidden="true">{s?.number ?? ""}</span>
          <Title text={p.title} />
          <Meta left={p.context} right={p.dates} />
          <p className="sheet-summary">{p.summary}</p>
          <div className="sheet-redact" aria-hidden="true">
            {[100, 92, 97, 64, 0, 100, 88, 41].map((w, i) => (
              <i key={i} style={{ width: `${w}%`, visibility: w ? undefined : "hidden" }} />
            ))}
          </div>
        </div>
        <Foot onBack={onBack} />
      </>
    );
  }
  return (
    <>
      <div className="sheet-scroll">
        <span className="sheet-no" aria-hidden="true">{s?.number ?? ""}</span>
        <Title text={p.title} />
        <Meta left={p.context} right={p.dates} />
        {p.award && <p className="sheet-award">{p.award}</p>}
        <p className="sheet-summary">{p.summary}</p>
        {p.bullets.length > 0 && (
          <ul className="sheet-rows">
            {p.bullets.map((b) => (
              <li key={b}>
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}
        {p.tags.length > 0 && <p className="sheet-tags">{p.tags.join("  /  ")}</p>}
      </div>
      <Foot link={{ label: "The full page", href: projectUrl(p.slug) }} onBack={onBack} />
    </>
  );
}

function AboutSheet({ onBack }: { onBack: () => void }) {
  return (
    <>
      <div className="sheet-scroll">
        <Title text={OWNER} />
        <Meta left="Biomedical engineer" right="Hyderabad" />
        <p className="sheet-summary">{ABOUT.lead}</p>
        <p className="sheet-summary">{ABOUT.definition}</p>
        <dl className="sheet-facts">
          {ABOUT.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Foot onBack={onBack} />
    </>
  );
}

function ContactSheet({ onBack }: { onBack: () => void }) {
  return (
    <>
      <div className="sheet-scroll">
        <Title text="Write to me" />
        <Meta left="Contact" right="Open to opportunities" />
        <ul className="sheet-links">
          {CONTACT.map((c) => (
            <li key={c.label}>
              <a href={c.href} {...(c.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener" })}>
                {c.label}
                <span>{c.value}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      <Foot onBack={onBack} />
    </>
  );
}

function NoteSheet({ entry, onBack }: { entry: ManifestEntry; onBack: () => void }) {
  const note = entry.note ?? { title: entry.label, body: [] };
  return (
    <>
      <div className="sheet-scroll">
        <Title text={note.title} />
        <Meta left={entry.label} right={entry.zone} />
        {note.body.map((line) => (
          <p key={line} className="sheet-summary">
            {line}
          </p>
        ))}
      </div>
      <Foot link={note.link} onBack={onBack} />
    </>
  );
}

function contentFor(propId: string, onBack: () => void): ReactNode {
  const entry = manifest[propId]!;
  const project = entry.projectSlug ? projects.find((p) => p.slug === entry.projectSlug) : undefined;
  if (project) return <ProjectSheet p={project} onBack={onBack} />;
  if (entry.kind === "contact") return <ContactSheet onBack={onBack} />;
  if (entry.note) return <NoteSheet entry={entry} onBack={onBack} />;
  return <AboutSheet onBack={onBack} />;
}

export default function Sheet({ core, hostRef }: { core: RoomCore; hostRef: RefObject<HTMLDivElement | null> }) {
  /** What is shown, and a counter so re-opening animates again. */
  const [shown, setShown] = useState<{ propId: string; n: number; wasOpen: boolean } | null>(null);
  const [closing, setClosing] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  const lastFocus = useRef<Element | null>(null);
  const reduced = core.reducedMotion;
  const onBack = () => void core.back();
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = !!shown && !closing;
  }, [shown, closing]);

  useEffect(() => {
    let n = 0;
    const show = (propId: string) => {
      const entry = manifest[propId];
      if (!entry || entry.kind === "toy" || entry.kind === "none") return;
      if (entry.sheet === false) {
        hide();
        return;
      }
      n += 1;
      const wasOpen = isOpen.current;
      if (!wasOpen) lastFocus.current = document.activeElement;
      isOpen.current = true;
      setClosing(false);
      setShown({ propId, n, wasOpen });
    };
    const hide = () => {
      if (!isOpen.current) return;
      isOpen.current = false;
      setClosing(true);
    };
    // a book's sheet opens from the frame loop (when the book lands): defer the React update
    const later = (fn: () => void) => window.setTimeout(fn, 0);
    const offs = [
      core.events.on("select", (id) => later(() => show(id))),
      core.events.on("home", () => later(hide)),
      core.events.on("close", () => later(hide)),
    ];
    return () => offs.forEach((off) => off());
  }, [core]);

  // open: animate in, focus the title, mark the host (the foot and the hint move aside)
  useLayoutEffect(() => {
    const el = sheet.current;
    const host = hostRef.current;
    if (!el || !shown || closing) return;
    if (host) host.dataset.sheet = "1";
    gsap.killTweensOf(el);
    if (!reduced) {
      const was = shown.wasOpen;
      gsap.fromTo(
        el,
        { x: was ? 14 : 48, opacity: was ? 0.6 : 0, rotate: was ? 0 : 0.6 },
        { x: 0, opacity: 1, rotate: 0, duration: was ? 0.35 : 0.7, ease: "power3.out", delay: was ? 0 : 0.25 },
      );
      gsap.from(el.querySelectorAll(".sheet-scroll > *"), { y: 14, opacity: 0, duration: 0.6, ease: "power3.out", stagger: 0.045, delay: was ? 0.05 : 0.4 });
    }
    el.querySelector<HTMLElement>("#sheet-title")?.focus({ preventScroll: true });
  }, [shown, closing, reduced, hostRef]);

  // close: animate out, then unmount; focus goes back where it came from
  useEffect(() => {
    const el = sheet.current;
    const host = hostRef.current;
    if (!closing || !el) return;
    if (host) delete host.dataset.sheet;
    const active = document.activeElement;
    const adrift = !active || active === document.body || el.contains(active);
    const back = lastFocus.current;
    lastFocus.current = null;
    if (adrift && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    else if (adrift) host?.focus({ preventScroll: true });
    gsap.killTweensOf(el);
    const done = () => {
      setShown(null);
      setClosing(false);
    };
    if (reduced) done();
    else gsap.to(el, { x: 36, opacity: 0, duration: 0.3, ease: "power2.in", onComplete: done });
  }, [closing, reduced, hostRef]);

  if (!shown) return null;
  return (
    <aside ref={sheet} key={shown.propId} className="sheet" role="dialog" aria-modal="false" aria-labelledby="sheet-title" data-prop={shown.propId}>
      <div className="sheet-frame" aria-hidden="true" />
      {contentFor(shown.propId, onBack)}
    </aside>
  );
}
