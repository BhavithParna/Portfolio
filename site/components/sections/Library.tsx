"use client";
import Link from "next/link";
import { useRef, useEffect, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import { shelveProjects } from "@/lib/projects";
import ScreamGate, { nextLevel } from "@/components/ScreamGate";
import type { Room } from "@/components/LiminalSpace";
import "./library.css";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

/*
  The Library.

  The same night as the Hero, About and Contact: a navy room, one bookcase
  painted to match, and a lamp coming up over two shelves of cloth-bound
  books. Every book is a link or a button; the look lives in library.css.

  Books are sized in "units" (roughly px at desktop). The case sets --sw and
  --sh per breakpoint, so a phone shows five books instead of two and a half.
  Motion is GSAP: the title rises, the lamp warms, the books drop onto the
  shelf. The scene scrolls inside `.scene`, so ScrollTriggers name it.
*/

/* ─── Bindings ─────────────────────────────────────────────────────
   One cloth colour per catalogue number. The light and shading are shared
   (library.css), so every book is lit by the same lamp. */
type Binding = { cloth: string; foil: string; w: number; h: number };

const bindings: Binding[] = [
  { cloth: "#a8482a", foil: "#f6ead0", w: 128, h: 306 }, // terracotta
  { cloth: "#276059", foil: "#ead9a8", w: 110, h: 288 }, // teal
  { cloth: "#b0801f", foil: "#2a1d0a", w: 120, h: 316 }, // mustard
  { cloth: "#5e5e28", foil: "#f6ecd0", w: 104, h: 294 }, // olive
  { cloth: "#dfd0a6", foil: "#5a4632", w: 96, h: 280 },  // bone
  { cloth: "#3f6078", foil: "#f6ecd0", w: 114, h: 300 }, // dusty blue
  { cloth: "#6a375c", foil: "#ebd6c0", w: 108, h: 290 }, // plum
  { cloth: "#243a5c", foil: "#f39a68", w: 112, h: 296 }, // ink blue, the web builds
  { cloth: "#742634", foil: "#f2e4c0", w: 118, h: 304 }, // burgundy
  { cloth: "#2e241a", foil: "#e0876a", w: 122, h: 310 }, // charcoal, the classified one
];

/* A book with no chapter behind it answers with a borrowed line instead. */

/* Books without an href are chapters that don't exist yet: they drop you in the backrooms too. */
const lifeBooks: {
  title: string; sub: string; cloth: string; foil: string; w: number; h: number;
  href?: string;
}[] = [
  {
    title: "Basketball",
    sub: "Pick-up Games",
    cloth: "#9a4518", foil: "#f2e4c0", w: 112, h: 298,
  },
  {
    title: "Reading",
    sub: "The Nightstand",
    cloth: "#2c5a30", foil: "#e8dcb0", w: 102, h: 284,
  },
  {
    href: "#music",
    title: "The Soundtrack",
    sub: "Music",
    cloth: "#32627a", foil: "#f2e4c0", w: 128, h: 312,
  },
  {
    href: "/luca",
    title: "Luca",
    sub: "The Good Boy",
    cloth: "#b58e22", foil: "#2a1f0a", w: 108, h: 304,
  },
  {
    href: "#horror",
    title: "Horror",
    sub: "After Dark",
    cloth: "#661614", foil: "#e0c29a", w: 116, h: 298,
  },
  {
    href: "/stare",
    title: "Something to Stare At",
    sub: "A Cool Animation",
    // teal cloth with a rust band down the middle
    cloth: "linear-gradient(to right, #2a625b 0%, #2a625b 34%, #7e4029 46%, #7e4029 54%, #2a625b 66%, #2a625b 100%)",
    foil: "#f0d690", w: 112, h: 292,
  },
  {
    title: "Recipes",
    sub: "The Kitchen",
    cloth: "#d6c598", foil: "#5a4632", w: 116, h: 300,
  },
];

/* Two volumes lying flat in a pile beside Recipes: the Kitchen's companion
   volumes, shelved the lazy way. */
const kitchenPile: {
  title: string; w: number; h: number; tilt: number; shift: number;
  cloth: string; foil: string;
}[] = [
  {
    title: "Coffee",
    w: 148, h: 34, tilt: -1.2, shift: 14,
    cloth: "#3a2412", foil: "#e8d5ac",
  },
  {
    title: "Food",
    w: 166, h: 44, tilt: 0, shift: 0,
    cloth: "#7c2a1a", foil: "#f2e0c4",
  },
];

/* A long title needs a thicker spine to stay legible on a phone, where the
   type shrinks less than the book does. Estimated for the phone scale and
   never thinner than the binding; library.css only uses it on phones. */
function spineWidth(w: number, h: number, title: string, context: string) {
  const sw = 0.6, sh = 0.68;
  const room = h * sh - 52;                        // px of spine left for type
  const tLines = Math.ceil(title.length / Math.max(8, Math.floor(room / 6.6)));
  const cLines = Math.ceil(context.length / Math.max(8, Math.floor(room / 7.2)));
  const need = 18 + tLines * 14.5 + cLines * 12.5 + 6;
  return Math.max(w, Math.round(need / sw));
}

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/* ─── A book standing on the shelf ─────────────────────────────── */
function SpineBook({
  href, title, context, award, volume, lean = 0, w, h, cloth, foil, onActivate, onOpen,
}: {
  href?: string; title: string; context: string; award?: boolean;
  volume?: string; lean?: number;
  w: number; h: number; cloth: string; foil: string;
  onActivate?: (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => void;
  /** Intercepts the link: the Library runs the first open through ScreamGate. */
  onOpen?: (href: string, e: React.MouseEvent<HTMLElement>) => void;
}) {
  const vars: Vars = {
    "--w": w,
    "--wp": spineWidth(w, h, title, context),
    "--h": h,
    "--cloth": cloth,
    "--foil": foil,
    "--lean": `${lean}deg`,
  };
  const label = volume ? `${title} (Vol. ${volume})` : title;

  const inner = (
    <>
      <span className="lb-band" data-at="head" aria-hidden="true">
        {award && <i className="lb-award" />}
        <i className="lb-rule" />
      </span>
      <span className="lb-spine">
        <span className="lb-spine-title">{title}</span>
        <span className="lb-spine-ctx">{context}</span>
      </span>
      <span className="lb-band" data-at="foot">
        {volume && <span className="lb-vol">Vol. {volume}</span>}
        <i className="lb-rule" aria-hidden="true" />
      </span>
    </>
  );

  return (
    <div className="lb-slot" style={vars} data-lean={lean ? "true" : undefined}>
      {href ? (
        <Link href={href} className="lb-book" title={label} onClick={onOpen ? (e) => onOpen(href, e) : undefined}>
          {inner}
        </Link>
      ) : (
        <div
          role="button"
          tabIndex={0}
          className="lb-book"
          title={label}
          onClick={onActivate}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onActivate?.(e); }
          }}
        >
          {inner}
        </div>
      )}
    </div>
  );
}

/* ─── A skinny volume lying on its side ────────────────────────── */
function FlatBook({
  title, w, h, tilt, shift, cloth, foil, onActivate,
}: {
  title: string; w: number; h: number; tilt: number; shift: number;
  cloth: string; foil: string;
  onActivate: (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => void;
}) {
  const vars: Vars = { "--w": w, "--h": h, "--cloth": cloth, "--foil": foil, "--tilt": `${tilt}deg`, "--shift": shift };
  return (
    <div
      role="button"
      tabIndex={0}
      title={title}
      className="lb-flat"
      style={vars}
      onClick={onActivate}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onActivate(e); }
      }}
    >
      <i className="lb-flat-rule" aria-hidden="true" />
      <span>{title}</span>
      <i className="lb-flat-rule" aria-hidden="true" />
    </div>
  );
}

/* ─── One shelf: a recessed bay that scrolls sideways, then the plank ───
   The bay fades at whichever edge has more books past it; with a mouse,
   the faded edge also takes a click to slide the shelf along. */
function Shelf({
  label, aside, children, overlay, wrapRef,
}: {
  label: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  overlay?: React.ReactNode;
  wrapRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = wrapRef ?? ownRef;
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const shelf = ref.current;
    const sc = scrollRef.current;
    if (!shelf || !sc) return;
    const edges = () => {
      const max = sc.scrollWidth - sc.clientWidth;
      shelf.dataset.start = String(sc.scrollLeft <= 2);
      shelf.dataset.end = String(sc.scrollLeft >= max - 2);
    };
    edges();
    sc.addEventListener("scroll", edges, { passive: true });
    const ro = new ResizeObserver(edges);
    ro.observe(sc);
    return () => {
      sc.removeEventListener("scroll", edges);
      ro.disconnect();
    };
  }, [ref]);

  const nudge = (dir: 1 | -1) => {
    const sc = scrollRef.current;
    if (!sc) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    sc.scrollBy({ left: dir * sc.clientWidth * 0.7, behavior: still ? "auto" : "smooth" });
  };

  return (
    <div className="lb-shelf" ref={ref} data-start="true" data-end="true">
      <div className="lb-bay">
        <div className="lb-lamp" aria-hidden="true" />
        <div className="lb-scroll" ref={scrollRef}>{children}</div>
        <div className="lb-shade" aria-hidden="true" />
        <button type="button" className="lb-nudge" data-dir="prev" tabIndex={-1} aria-hidden="true" onClick={() => nudge(-1)}>
          <svg viewBox="0 0 12 20"><path d="M10 1 1 10l9 9" /></svg>
        </button>
        <button type="button" className="lb-nudge" data-dir="next" tabIndex={-1} aria-hidden="true" onClick={() => nudge(1)}>
          <svg viewBox="0 0 12 20"><path d="m2 1 9 9-9 9" /></svg>
        </button>
      </div>
      <div className="lb-plank">
        <span className="lb-plank-label">{label}</span>
        {aside}
      </div>
      {overlay}
    </div>
  );
}

/* ─── A leader line under Luca's book: the one book that opens ───
   The shelf scrolls sideways (and so clips anything hung off a book), so the
   pointer lives in the shelf's wrapper and follows the book's position. The
   note sits on whichever side of the line has room. */
function LucaPointer({ wrap }: { wrap: React.RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<{ x: number; side: "l" | "r" } | null>(null);
  const noteRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let live = true;
    const shelf = el.querySelector<HTMLElement>(".lb-scroll");
    const book = el.querySelector<HTMLElement>('a[href="/luca"]');
    if (!shelf || !book) return;
    const place = () => {
      if (!live) return;
      const w = el.getBoundingClientRect();
      const b = book.getBoundingClientRect();
      const cx = b.left + b.width / 2 - w.left;
      const nw = noteRef.current?.offsetWidth ?? 130;
      // hide once the book slides under the faded edge
      if (cx < 32 || cx > w.width - 32) { setAt(null); return; }
      setAt({ x: cx, side: cx + 18 + nw < w.width - 8 ? "r" : "l" });
    };
    place();
    shelf.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    const ro = new ResizeObserver(place);
    ro.observe(el);
    document.fonts?.ready.then(place);
    return () => {
      live = false;
      shelf.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      ro.disconnect();
    };
  }, [wrap]);

  return (
    <div
      className="lb-pointer"
      data-side={at?.side ?? "r"}
      data-shown={at ? "true" : "false"}
      style={{ left: at?.x ?? 0 }}
      aria-hidden="true"
    >
      <svg className="lb-pointer-line" viewBox="0 0 12 44" preserveAspectRatio="none">
        <path d="M6 2v42M1.5 7.5 6 2l4.5 5.5" />
      </svg>
      <span className="lb-pointer-note" ref={noteRef}>this one opens.</span>
    </div>
  );
}

/* ─── Main export ────────────────────────────────────────────────── */
export default function Library() {
  const root = useRef<HTMLElement>(null);
  const lifeWrapRef = useRef<HTMLDivElement>(null);
  // The Horror book plays the scare, then opens. Luca's book opens his
  // photo sphere directly. Every other book drops
  // you in a liminal space and brings you back here. Modifier-clicks (new
  // tab) still open the real page. The Horror book plays the scare and
  // returns to the shelf; it has no page of its own.
  const [gate, setGate] = useState<{ mode: "scream" | "liminal"; href?: string; room?: Room } | null>(null);
  const openBook = (href: string, e: React.MouseEvent<HTMLElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (href === "/luca") return;          // Luca's book just opens: let the link through
    e.preventDefault();
    // BrainEngine is the classified one: it always opens on the Neon Maze
    setGate(href === "#horror" ? { mode: "scream" } : { mode: "liminal", room: href.endsWith("/brainengine") ? "neon" : nextLevel() });
  };

  // a book with no chapter behind it: same trip, no page
  const wander = () => setGate({ mode: "liminal", room: nextLevel() });

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const scroller = el.closest<HTMLElement>(".scene") ?? undefined;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const st = (vars: ScrollTrigger.Vars): ScrollTrigger.Vars => ({ scroller, ...vars });

        /* the title rises letter by letter, its outline settles in behind */
        const title = SplitText.create(q(".lb-t-main"), { type: "chars" });
        gsap
          .timeline({ defaults: { ease: "expo.out" } })
          .from(title.chars, { yPercent: 118, duration: 1.15, stagger: 0.04 }, 0.1)
          .from(q(".lb-t-echo"), { opacity: 0, x: -12, y: -12, duration: 1.1, stagger: 0.12 }, 0.6)
          .from(q(".lb-note"), { opacity: 0, y: 14, duration: 1 }, 0.55)
          .from(q(".lb-head .lb-cross"), { opacity: 0, duration: 0.8 }, 0.8)
          .from(q(".lb-head-rule"), { scaleX: 0, transformOrigin: "0 50%", duration: 1.4 }, 0.3);

        /* each shelf: the lamp comes up, then the books drop onto the plank */
        q(".lb-shelf").forEach((shelf, i) => {
          const books = shelf.querySelectorAll(".lb-slot");
          const landed = 0.1 + (books.length - 1) * 0.035 + 0.8;   // when the last book is down
          const tl = gsap.timeline({
            delay: i === 0 ? 0.25 : 0,
            scrollTrigger: st({ trigger: shelf, start: "top 88%", once: true }),
          });
          tl.from(shelf.querySelector(".lb-lamp"), { opacity: 0, duration: 1.4, ease: "power2.inOut" }, 0)
            // each book falls (accelerating, no bounce) and rocks square on landing
            .from(books, { y: -34, autoAlpha: 0, duration: 0.5, ease: "power2.in", stagger: 0.035 }, 0.1)
            .from(books, {
              rotation: () => gsap.utils.random(-3.5, 3.5),
              transformOrigin: "50% 100%",
              duration: 0.8,
              ease: "power3.out",
              stagger: 0.035,
              clearProps: "transform,opacity,visibility",   // not "all": the slot's style carries the book's size and cloth
            }, 0.1)
            .from(shelf.querySelectorAll(".lb-plank > *"), { opacity: 0, duration: 0.8, stagger: 0.1, clearProps: "opacity" }, 0.45);

          // the pile slides in as one, so its books keep their own tilt
          const pile = shelf.querySelector(".lb-pile");
          if (pile) tl.from(pile, { x: 28, autoAlpha: 0, duration: 0.7, ease: "power3.out", clearProps: "all" }, landed - 0.45);

          const pointer = shelf.querySelector(".lb-pointer");
          if (pointer) {
            tl.from(pointer.querySelector(".lb-pointer-line"), { scaleY: 0, transformOrigin: "50% 0%", duration: 0.7, ease: "expo.out" }, landed - 0.1)
              .from(pointer.querySelector(".lb-pointer-note"), { opacity: 0, y: -6, duration: 0.7, ease: "expo.out" }, landed + 0.15);
          }
        });

        // the stage fades scenes in with a slight scale; measure again once it has settled
        const settle = gsap.delayedCall(0.7, () => ScrollTrigger.refresh());
        return () => { settle.kill(); };
      });
    },
    { scope: root },
  );

  return (
    <section id="library" ref={root} className="lb-page" data-dock-tone="dark">
      <div className="lb-room" aria-hidden="true" />

      <header className="lb-head">
        <h1 className="lb-title" aria-label="The Library">
          <span className="lb-t-row" aria-hidden="true">
            <span className="lb-t-echo">The</span>
            <span className="lb-t-main">The</span>
          </span>{" "}
          <span className="lb-t-row lb-t-it" aria-hidden="true">
            <span className="lb-t-echo">Library</span>
            <span className="lb-t-main">Library</span>
          </span>
        </h1>
        <p className="lb-note">Browse the shelves. Every book opens a chapter.</p>
        <span className="lb-head-rule" aria-hidden="true" />
        <i className="lb-cross" data-at="l" aria-hidden="true" />
        <i className="lb-cross" data-at="r" aria-hidden="true" />
      </header>

      <div className="lb-case">
        {/* ── Projects ── */}
        <Shelf
          label="Selected work"
          aside={<Link href="/projects" className="lb-plank-link">Full catalogue<svg viewBox="0 0 16 10" aria-hidden="true"><path d="M0 5h14.5M10.5 1l4 4-4 4" /></svg></Link>}
        >
          {shelveProjects().map(({ project: p, volume, binding }) => {
            const m = bindings[binding % bindings.length];
            // A companion volume is bound to match its parent — same cloth and
            // foil, a slimmer, shorter book leaning against it.
            const companion = !!p.companionOf;
            return (
              <SpineBook
                key={p.slug}
                href={`/projects/${p.slug}`}
                title={p.title}
                context={p.context}
                volume={volume}
                award={!!p.award}
                w={companion ? Math.round(m.w * 0.7) : m.w}
                h={companion ? Math.round(m.h * 0.84) : m.h}
                cloth={m.cloth}
                foil={m.foil}
                lean={companion ? -5 : 0}
                onOpen={openBook}
              />
            );
          })}
        </Shelf>

        {/* ── Life ── */}
        <Shelf
          label="Beyond the lab"
          wrapRef={lifeWrapRef}
          overlay={
            <>
              <LucaPointer wrap={lifeWrapRef} />
            </>
          }
        >
          {lifeBooks.map((b) => (
            <SpineBook
              key={b.title}
              href={b.href}
              title={b.title}
              context={b.sub}
              w={b.w}
              h={b.h}
              cloth={b.cloth}
              foil={b.foil}
              onActivate={b.href ? undefined : wander}
              onOpen={openBook}
            />
          ))}

          {/* The Kitchen's companion volumes, lying flat beside Recipes */}
          <div className="lb-pile">
            {kitchenPile.map((b) => (
              <FlatBook
                key={b.title}
                title={b.title}
                w={b.w}
                h={b.h}
                tilt={b.tilt}
                shift={b.shift}
                cloth={b.cloth}
                foil={b.foil}
                onActivate={wander}
              />
            ))}
          </div>
        </Shelf>
      </div>

      {gate && <ScreamGate mode={gate.mode} href={gate.href} room={gate.room} onClose={() => setGate(null)} />}
    </section>
  );
}
