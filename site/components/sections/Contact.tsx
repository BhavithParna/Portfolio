"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { Echo } from "@/components/edition/Echo";
import "./contact.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/*
  Contact: the back page of the Night Edition.

  As the visitor reaches it, the night warms toward dawn from the bottom of
  the page. The email is set huge with the echo. A click
  copies it, and the address itself turns over to read "copied" for a moment
  before turning back. Then a plain line of links and the colophon, which
  carries the cover photo credit and the way back to the room.

  The CV link appears only once /bhavith-parna-cv.pdf exists (a HEAD request
  on mount), so the page never ships a dead link.
*/

const EMAIL = "bhavithparna6@gmail.com";
const CV = "/bhavith-parna-cv.pdf";

/* does the CV exist yet? checked once per visit */
function useCvExists(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(CV, { method: "HEAD" })
      .then((r) => {
        if (live && r.ok && !r.headers.get("content-type")?.includes("text/html")) setOk(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return ok;
}

export default function Contact() {
  const root = useRef<HTMLElement>(null);
  const mail = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [rolling, setRolling] = useState(false);
  const busy = useRef(false);
  const cv = useCvExists();

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        /* dawn: rises as the section comes up the screen, full by the time the colophon is in view */
        gsap.fromTo(
          q(".ct-dawn"),
          { opacity: 0, yPercent: 18 },
          {
            opacity: 1,
            yPercent: 0,
            ease: "none",
            scrollTrigger: { trigger: el, start: "top 85%", end: "bottom bottom", scrub: 1 },
          },
        );
        gsap.from(q(".ct-links a, .ct-colophon > *"), {
          opacity: 0,
          y: 16,
          duration: 1,
          ease: "power3.out",
          stagger: 0.09,
          scrollTrigger: { trigger: q(".ct-links")[0], start: "top 92%", once: true },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  /* the address turns over: out the top, "copied" in from below, and back */
  const turn = (to: boolean) => {
    const box = mail.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!box || reduce) {
      setCopied(to);
      return Promise.resolve();
    }
    return new Promise<void>((done) => {
      gsap
        .timeline({ onComplete: done })
        .to(box, { yPercent: -105, duration: 0.38, ease: "power3.in" })
        .add(() => setCopied(to))
        .fromTo(box, { yPercent: 105 }, { yPercent: 0, duration: 0.6, ease: "power4.out", immediateRender: false });
    });
  };

  const onCopy = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await navigator.clipboard.writeText(EMAIL);
    } catch {
      busy.current = false;
      window.location.href = `mailto:${EMAIL}`;
      return;
    }
    setRolling(true);
    await turn(true);
    await new Promise((r) => setTimeout(r, 1400));
    await turn(false);
    setRolling(false);
    busy.current = false;
  };

  return (
    <section id="contact" ref={root} className="ct">
      <div className="ct-dawn" aria-hidden="true" />

      <div className="ct-body">
        <div
          className="ct-mail"
          data-rolling={rolling ? "" : undefined}
          role="button"
          tabIndex={0}
          aria-label={`Copy email address, ${EMAIL}`}
          title="Copy email address"
          onClick={onCopy}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onCopy();
            }
          }}
        >
          <div className="ct-mail-roll" ref={mail}>
            <Echo as="p" layers={4} className="ct-mail-text">
              {copied ? "copied" : EMAIL}
            </Echo>
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          {copied ? "Email address copied" : ""}
        </p>

        <p className="ct-links">
          <a href="https://github.com/BhavithParna" target="_blank" rel="noreferrer">
            GitHub
            <Arrow />
          </a>
          <a href="https://www.linkedin.com/in/bhavith-parna-2920b0178/" target="_blank" rel="noreferrer">
            LinkedIn
            <Arrow />
          </a>
          {cv && (
            <a href={CV} download>
              CV
              <Arrow down />
            </a>
          )}
        </p>
      </div>

      <footer className="ct-colophon">
        <h2 className="ct-colophon-h">Colophon</h2>
        <p>
          Cover photograph by{" "}
          <a href="https://unsplash.com/@ilevyv" target="_blank" rel="noreferrer">
            Ivan Levy
          </a>{" "}
          on Unsplash.
        </p>
        <p>Set in Playfair Display, Newsreader and Martian Mono.</p>
        <p>&copy; 2026 Bhavith Parna, Hyderabad.</p>
        <p>
          <Link href="/" className="ct-room">
            Back to the room
          </Link>
        </p>
      </footer>
    </section>
  );
}

/* a small drawn arrow after each link: out of the page, or down for the PDF */
function Arrow({ down }: { down?: boolean }) {
  return (
    <svg className="ct-arrow" viewBox="0 0 12 12" aria-hidden="true">
      {down ? <path d="M6 1.5v8M2.5 6l3.5 3.5L9.5 6" /> : <path d="M3 9l6-6M4 3h5v5" />}
    </svg>
  );
}
