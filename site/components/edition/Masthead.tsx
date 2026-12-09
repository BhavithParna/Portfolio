"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";
import { scrollToTarget } from "./lenis";
import { sectionAtReadingLine, useDocked, type HomeSection } from "./dock";

/*
  The running header of the Night Edition, on every page but the room ("/",
  which has its own chrome). A magazine head, not a nav bar:
    left    the name, small, in Playfair (on /home the hero name docks here)
    centre  "Night edition" and tonight's real moon phase, in mono
    right   About, Library, Builds, Contact, The room
  A hairline rule underneath; a night scrim fades in behind it once the page
  has scrolled under it. On /home the section links glide (Lenis); from any
  other page they go to /home#section.
*/

const HOME = "/home";

type Item = { label: string; section?: HomeSection; href: string };
const LINKS: Item[] = [
  { label: "About", section: "about", href: `${HOME}#about` },
  { label: "Library", href: "/library" },
  { label: "Builds", href: "/builds" },
  { label: "Contact", section: "contact", href: `${HOME}#contact` },
  { label: "The room", href: "/" },
];

export default function Masthead() {
  const pathname = usePathname();
  const onHome = pathname === HOME;
  const onLibrary = pathname.startsWith("/library");
  const docked = useDocked();
  const [scrim, setScrim] = useState(false);
  const [moved, setMoved] = useState(false);
  const [active, setActive] = useState<HomeSection>("hero");

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      // on /home the cover photo is the header's backdrop until it has gone
      const y = window.scrollY;
      const s = onLibrary ? false : onHome ? y > window.innerHeight * 0.9 : y > 8;
      setScrim((p) => (p === s ? p : s));
      const m = y > 4;
      setMoved((p) => (p === m ? p : m));
      if (onHome) {
        const a = sectionAtReadingLine();
        setActive((p) => (p === a ? p : a));
      }
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    queue();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, [onHome, onLibrary]);

  if (pathname === "/") return null;

  const go = (e: MouseEvent, target: string | number) => {
    if (!onHome) return; // a normal link to /home#…
    e.preventDefault();
    scrollToTarget(target);
  };

  return (
    // data-docking: the hero name is on its way up here (phones clear the link row for it)
    <header className="mh" data-scrim={scrim ? "1" : "0"} data-docking={onHome && moved && !docked ? "1" : "0"}>
      <Link
        href={HOME}
        className="mh-brand"
        data-hidden={onHome && !docked ? "1" : "0"}
        aria-label="Bhavith Parna, cover"
        onClick={(e) => go(e, 0)}
      >
        <span data-dock="first">BHAVITH</span>
        <span data-dock="last">Parna</span>
      </Link>

      <nav className="mh-links" aria-label="Sections">
        {LINKS.map((l) => {
          const current = l.section ? onHome && active === l.section : !!l.href && l.href !== "/" && pathname.startsWith(l.href);
          return (
            <Link
              key={l.label}
              href={l.href}
              className="mh-link"
              aria-current={current ? (l.section ? "location" : "page") : undefined}
              onClick={l.section ? (e) => go(e, `#${l.section}`) : undefined}
            >
              {l.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
