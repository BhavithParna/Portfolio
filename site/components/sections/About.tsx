"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import "./about.css";
import { MONO_FAMILY } from "@/lib/fonts";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

/*
  About.

  Same place as the Hero and Contact: night navy, cream and ember, Playfair
  with the offset outline. Five things, top to bottom, and nothing labelling
  them: the title on paper over the halftone portrait, one paragraph set large,
  the build photos on a sideways reel, the "definition" beside the portrait
  drawn in characters, the off-hours as full-width rows, the links.

  Motion is GSAP. The stage scrolls inside `.scene` (an overflow:auto box),
  so every ScrollTrigger names that element as its scroller. Pinning is done
  with position:sticky and scrubbed, which stays steady in a nested scroller.
  One idea per section:
    opening   the poster holds still (sticky) while the night rises over it as
              a dome; its dots blow apart and the layers drift at different depths
    paragraph words come up to full strength as you read
    reel      runs sideways while held; each photo has its own parallax and the
              strip leans with scroll speed
    concept   letters climb out of a mask, the character portrait decodes with
              scroll, the hairline draws and the year ticks through the degree
    off-hours each row arrives in its own way, and replays on a tap
    links     the ember horizon rises behind them as the page ends
  Phone and desktop get their own tuning through gsap.matchMedia. With reduced
  motion nothing is animated and everything is simply there (the reel becomes
  a plain swipeable strip).
*/

const PORTRAIT = "/images/about/portrait-cut.webp";
const EMAIL = "bhavithparna6@gmail.com";
const A = "/images/about/";

const SHOTS = [
  { src: A + "bci-headset.webp", w: 675, h: 1200, alt: "A 3D-printed EEG headset frame with an OpenBCI board wired to it" },
  { src: A + "smart-helmet.webp", w: 1200, h: 900, alt: "Bhavith wearing a helmet with sensor boards and wiring mounted on the side" },
  { src: A + "breadboard-lcd.webp", w: 675, h: 1200, alt: "An Arduino, an LCD and a breadboard joined by a tangle of jumper wires" },
  { src: A + "sensor-breadboard.webp", w: 1200, h: 900, alt: "A breadboard with a gas sensor and glowing red LEDs on a desk" },
  { src: A + "reaction-timer.webp", w: 675, h: 1200, alt: "Hands holding a clear box with a lit LCD reading Trial 2 of 10" },
  { src: A + "dog-headphones.webp", w: 560, h: 1200, alt: "A curly brown dog wearing headphones" },
];

/* `move` is how each row arrives (see the off-hours block below) */
const HOBBIES = [
  { name: "Cooking", note: "edible. usually.", move: "simmer" },
  { name: "Basketball", note: "pick-up games, questionable ankles", move: "bounce" },
  { name: "Making playlists", note: "nobody asked. everybody gets one.", move: "beat", src: A + "dog-headphones.webp" },
  { name: "Horror films", note: "2am, the scarier the better", move: "flicker" },
  { name: "Driving around", note: "no destination, good playlist", move: "drive" },
  { name: "Too much coffee", note: "№ 3 is a lifestyle", move: "jitter" },
] as const;

const LINKS = [
  { label: "Download CV", meta: "PDF", href: "/bhavith-parna-cv.pdf", download: true },
  { label: "GitHub", meta: "@BhavithParna", href: "https://github.com/BhavithParna" },
  { label: "LinkedIn", meta: "in/bhavith-parna", href: "https://www.linkedin.com/in/bhavith-parna-2920b0178/" },
  { label: "Email", meta: EMAIL, href: `mailto:${EMAIL}` },
];

/* A scroll-driven value handed to a canvas: GSAP tweens `p` (0..1) and calls
   `wake`, which asks the canvas to draw again (it sleeps when nothing is
   changing); the canvas registers its drawing loop with `on`. */
type Drive = { p: number; wake: () => void; on: (f: () => void) => () => void };
const idle = () => {};
function makeDrive(): Drive {
  let fn = idle;
  return {
    p: 0,
    wake: () => fn(),
    on: (f) => { fn = f; return () => { if (fn === f) fn = idle; }; },
  };
}

/* a failing bulb: dark, a blink, dark, half, dark, on */
const flicker = (t: number) =>
  t < 0.14 ? 0 : t < 0.2 ? 1 : t < 0.34 ? 0 : t < 0.4 ? 0.55 : t < 0.52 ? 0.08 : t < 0.58 ? 1 : t < 0.66 ? 0.3 : 1;

export default function About() {
  const root = useRef<HTMLElement>(null);
  const [scatter] = useState(makeDrive);   // 0..1 as the night covers the opening
  const [decode] = useState(makeDrive);    // 0..1 as the character portrait scrolls in

  useGSAP(
    () => {
      const el = root.current;
      const scroller = el?.closest<HTMLElement>(".scene");
      if (!el || !scroller) return;
      const q = gsap.utils.selector(el);
      const one = (s: string) => q(s)[0] as HTMLElement;
      const st = (vars: ScrollTrigger.Vars): ScrollTrigger.Vars => ({ scroller, ...vars });
      const mm = gsap.matchMedia();

      /* ── opening, on arrival: once, whatever the viewport ── */
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const titles = SplitText.create(q(".ab-t-main"), { type: "chars", aria: "none" });
        gsap
          .timeline({ defaults: { ease: "expo.out" } })
          .from(q(".ab-ghost span"), { yPercent: 18, opacity: 0, duration: 1.4 }, 0)
          .from(titles.chars, { yPercent: 120, duration: 1.2, stagger: 0.045 }, 0.35)
          .from(q(".ab-t-echo"), { opacity: 0, x: -14, y: -14, duration: 1.1, stagger: 0.12 }, 0.9)
          .from(q(".ab-open-note span, .ab-open .ab-cross"), { opacity: 0, y: 8, duration: 0.9, stagger: 0.06 }, 1.1);
      });

      mm.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          narrow: "(max-width: 820px)",
          tall: "(max-aspect-ratio: 4/5)",
          fine: "(hover: hover) and (pointer: fine)",
        },
        (ctx) => {
          const { motion, narrow, tall, fine } = ctx.conditions ?? {};
          if (!motion) return;
          const cleanups: (() => void)[] = [];

          /* ── opening → night: the poster holds still while the dome rises over it ── */
          const open = one(".ab-open");
          const dark = one(".ab-dark");
          gsap
            .timeline({
              defaults: { ease: "none" },
              scrollTrigger: st({ trigger: dark, start: "top bottom", end: "top top", scrub: 0.6 }),
            })
            .to(scatter, { p: 1, onUpdate: scatter.wake }, 0)
            // three depths: the ghost name barely moves, the portrait leans in, the title parts fastest
            .to(q(".ab-ghost"), tall ? { yPercent: -22, scale: 1.08 } : { xPercent: -8, scale: 1.16 }, 0)
            .to(q(".ab-portrait"), { scale: 1.07, yPercent: tall ? -5 : -3 }, 0)
            .to(q(".ab-t-about"), tall ? { yPercent: -95, xPercent: -6 } : { xPercent: -16, yPercent: -40 }, 0)
            .to(q(".ab-t-me"), tall ? { xPercent: 45, yPercent: -30 } : { xPercent: 26, yPercent: -20 }, 0)
            .to(q(".ab-open-note"), { opacity: 0, y: -20, duration: 0.35 }, 0);

          // once the night has covered it, stop painting the poster underneath
          ScrollTrigger.create(st({
            trigger: dark, start: "top top",
            onToggle: (self) => gsap.set(open, { visibility: self.isActive ? "hidden" : "visible" }),
          }));

          /* the night rises over the paper as a dome */
          let vw = scroller.clientWidth, vh = scroller.clientHeight;   // read on refresh, never per frame
          ScrollTrigger.create(st({
            trigger: dark, start: "top bottom", end: "top top", scrub: true,
            onRefresh: () => { vw = scroller.clientWidth; vh = scroller.clientHeight; },
            onUpdate: (self) => {
              const p = self.progress;
              if (p >= 0.995) { dark.style.clipPath = "none"; return; }
              const r = Math.max(vw, vh) * 0.95;
              const sag = r - Math.sqrt(Math.max(0, r * r - (vw * vw) / 4));
              dark.style.clipPath = `circle(${r}px at 50% ${p * vh * (1 - p) - sag * p + r}px)`;
            },
          }));
          cleanups.push(() => { dark.style.clipPath = ""; });

          /* ── the paragraph: words come up to full strength as you read ── */
          SplitText.create(q(".ab-say p"), {
            type: "words",
            aria: "none",
            autoSplit: true,
            onSplit: (self) =>
              gsap.fromTo(
                self.words,
                { opacity: 0.14 },
                {
                  opacity: 1, ease: "none", stagger: 0.08,
                  scrollTrigger: st({ trigger: one(".ab-say"), start: narrow ? "top 78%" : "top 72%", end: narrow ? "bottom 72%" : "bottom 62%", scrub: 0.5 }),
                },
              ),
          });

          /* ── the reel: held while it runs sideways ── */
          const reel = one(".ab-reel");
          const hold = one(".ab-reel-hold");
          const track = one(".ab-track");
          const shots = q(".ab-shot") as HTMLElement[];
          reel.dataset.pin = "";
          // pace: one pixel of scroll moves the strip about one pixel, so the hold
          // lasts exactly as long as the photos do, on any screen
          const pace = narrow ? 0.95 : 1.05;
          const run = () => Math.max(0, track.offsetWidth - scroller.clientWidth);
          const sizeReel = () => { reel.style.height = `${hold.offsetHeight + run() * pace}px`; };
          sizeReel();
          ScrollTrigger.addEventListener("refreshInit", sizeReel);
          cleanups.push(() => {
            ScrollTrigger.removeEventListener("refreshInit", sizeReel);
            reel.style.height = "";
            delete reel.dataset.pin;
          });

          // the strip leans into the direction of travel, harder the faster you scroll
          const lean = gsap.quickSetter(shots, "skewX", "deg") as (v: number) => void;
          const leanBy = gsap.utils.clamp(-6, 6);
          const tilt = { v: 0 };
          const slide = gsap.to(track, {
            x: () => -run(),
            ease: "none",
            scrollTrigger: st({
              trigger: reel, start: "top top", end: "bottom bottom", scrub: 0.8, invalidateOnRefresh: true,
              onUpdate: (self) => {
                const v = leanBy(self.getVelocity() / (narrow ? 240 : 360));
                if (Math.abs(v) > Math.abs(tilt.v)) {
                  tilt.v = v;
                  gsap.to(tilt, { v: 0, duration: 0.9, ease: "power3", overwrite: true, onUpdate: () => lean(tilt.v) });
                }
              },
            }),
          });
          gsap.fromTo(q(".ab-reel-rule i"), { scaleX: 0 }, {
            scaleX: 1, ease: "none",
            scrollTrigger: st({ trigger: reel, start: "top top", end: "bottom bottom", scrub: 0.8 }),
          });
          // each photo slides inside its frame as it crosses, and the frames drift
          // vertically against each other: the strip has depth rather than moving as a slab
          shots.forEach((shot) => {
            const drop = shot.dataset.drop === "true";
            const at = { trigger: shot, containerAnimation: slide, start: "left right", end: "right left", scrub: true };
            gsap.fromTo(shot.querySelector("img"), { xPercent: -8 }, { xPercent: 8, ease: "none", scrollTrigger: st(at) });
            gsap.fromTo(shot, { yPercent: drop ? 5 : -3 }, { yPercent: drop ? -5 : 3, ease: "none", scrollTrigger: st(at) });
          });
          // the first frames unroll upward as the reel arrives
          const arrive = st({ trigger: reel, start: "top 70%", once: true });
          gsap.from(shots, { clipPath: "inset(100% 0% 0% 0%)", duration: 1.25, ease: "expo.out", stagger: 0.09, scrollTrigger: arrive });
          gsap.from(q(".ab-shot img"), { scale: 1.3, duration: 1.7, ease: "expo.out", stagger: 0.09, scrollTrigger: { ...arrive } });

          /* ── the concept: heading, definition, the portrait in characters ── */
          const hChars = SplitText.create(q(".ab-h-main"), { type: "chars", aria: "none" });
          gsap
            .timeline({ defaults: { ease: "expo.out" }, scrollTrigger: st({ trigger: one(".ab-def-h"), start: "top 86%", once: true }) })
            .from(hChars.chars, { yPercent: 120, duration: 1.1, stagger: 0.032 }, 0)
            .from(q(".ab-h-echo"), { opacity: 0, x: -12, y: -12, duration: 1, stagger: 0.12 }, 0.55);
          gsap.from(q(".ab-def h3"), {
            opacity: 0, y: 16, duration: 0.9, ease: "expo.out",
            scrollTrigger: st({ trigger: one(".ab-def h3"), start: "top 90%", once: true }),
          });
          SplitText.create(q(".ab-def p"), {
            type: "lines",
            mask: "lines",
            aria: "none",
            autoSplit: true,
            onSplit: (self) =>
              gsap.from(self.lines, {
                yPercent: 105, duration: 1, ease: "expo.out", stagger: 0.07,
                scrollTrigger: st({ trigger: self.elements[0] as HTMLElement, start: "top 88%", once: true }),
              }),
          });

          // the rule draws across, the facts come up, and the year ticks through
          // the four years of the degree, a calendar page at a time
          const meta = one(".ab-def-meta");
          const year = one(".ab-def-big");
          const finalYear = year.textContent ?? "2027";
          const count = { v: Number(finalYear) - 4 };
          year.textContent = String(count.v);
          gsap
            .timeline({ scrollTrigger: st({ trigger: meta, start: "top 88%", once: true }) })
            .fromTo(meta, { "--draw": 0 }, { "--draw": 1, duration: 1.3, ease: "expo.inOut" }, 0)
            .from(q(".ab-def-meta > div"), { y: 18, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.08 }, 0.25)
            .to(count, { v: Number(finalYear), duration: 1.6, ease: "steps(4)", onUpdate: () => { year.textContent = String(Math.round(count.v)); } }, 0.5);
          cleanups.push(() => { year.textContent = finalYear; });

          // the character portrait decodes, top to bottom, as it scrolls into view
          const art = one(".ab-ascii-art");
          gsap.fromTo(decode, { p: 0 }, {
            p: 1, ease: "none",
            onUpdate: decode.wake,
            scrollTrigger: st({ trigger: art, start: "top 92%", end: narrow ? "center 50%" : "center 58%", scrub: 0.5 }),
          });
          gsap.fromTo(q(".ab-ascii-col"), { y: narrow ? 40 : 80 }, {
            y: narrow ? -40 : -80, ease: "none",
            scrollTrigger: st({ trigger: one(".ab-ascii"), start: "top bottom", end: "bottom top", scrub: 0.6 }),
          });

          /* ── off the clock: each row arrives in its own way ── */
          const rows = q(".ab-row") as HTMLElement[];
          gsap.fromTo(one(".ab-rows"), { "--line": 0 }, {
            "--line": 1, duration: 1.2, ease: "expo.inOut",
            scrollTrigger: st({ trigger: one(".ab-rows"), start: "top 90%", once: true }),
          });
          rows.forEach((row) => {
            // GSAP moves the inner ink; the hover nudge (CSS translate) stays on the outer name
            const name = row.querySelector<HTMLElement>(".ab-row-ink");
            const note = row.querySelector<HTMLElement>(".ab-row-note");
            if (!name || !note) return;
            const split = SplitText.create(name, { type: "chars", aria: "none", charsClass: "ab-c" });
            const c = split.chars;
            const tl = gsap.timeline({ paused: true, defaults: { ease: "expo.out" } });
            switch (row.dataset.move) {
              case "simmer":     // letters come up like bubbles, in no particular order
                tl.from(c, { yPercent: 115, duration: 0.8, ease: "back.out(2.2)", stagger: { each: 0.05, from: "random" } });
                break;
              case "bounce":     // dribbled in from above
                tl.from(c, { yPercent: -140, duration: 1, ease: "bounce.out", stagger: 0.045 });
                break;
              case "beat":       // an equaliser: each letter jumps to its own level and settles
                gsap.set(c, { scaleY: 0, transformOrigin: "50% 92%" });
                tl.set(c, { scaleY: 0 }, 0);
                c.forEach((ch, i) => {
                  const r = gsap.utils.random;
                  tl.to(ch, { keyframes: { scaleY: [r(1.15, 1.55), r(0.35, 0.75), r(1, 1.25), 1], easeEach: "sine.inOut" }, duration: 0.95, ease: "none" }, i * 0.035);
                });
                break;
              case "flicker":    // a failing bulb, letter by letter
                tl.from(c, { opacity: 0, duration: 1.1, ease: flicker, stagger: { each: 0.06, from: "random" } });
                break;
              case "drive":      // pulls in from off-screen, leans, and brakes
                tl.from(name, { x: () => -row.clientWidth * 0.85, duration: 1.2, ease: "expo.out" })
                  .from(name, { skewX: -24, duration: 1.3, ease: "back.out(4)" }, 0);
                break;
              case "jitter":     // arrives, then can't sit still
                tl.from(c, { yPercent: 115, duration: 0.6, stagger: 0.02 })
                  .to(name, { x: "random(-3, 3)", y: "random(-2, 2)", rotation: "random(-1, 1)", duration: 0.045, repeat: 13, repeatRefresh: true, ease: "none" }, 0.4)
                  .to(name, { x: 0, y: 0, rotation: 0, duration: 0.12, ease: "power2.out" });
                break;
            }
            gsap.fromTo(row, { "--line": 0 }, { "--line": 1, duration: 1.1, ease: "expo.inOut", scrollTrigger: st({ trigger: row, start: "top 92%", once: true }) });
            gsap.from(note, { opacity: 0, y: 12, duration: 0.8, ease: "expo.out", delay: 0.35, scrollTrigger: st({ trigger: row, start: "top 90%", once: true }) });
            ScrollTrigger.create(st({ trigger: row, start: "top 90%", once: true, onEnter: () => { tl.play(0); } }));
            // a tap (or click) plays it again
            const replay = () => { if (!tl.isActive()) tl.play(0); };
            row.addEventListener("click", replay);
            cleanups.push(() => row.removeEventListener("click", replay));
          });

          // on a phone (or anything without hover) the print sits in its row; it drops in, pinned
          const print = one(".ab-row-print");
          if (print && getComputedStyle(print).display !== "none") {
            gsap.from(print, {
              y: -40, rotation: -14, opacity: 0, duration: 1.1, ease: "back.out(1.6)",
              scrollTrigger: st({ trigger: print, start: "top 92%", once: true }),
            });
          }

          // with a mouse on a wide screen, the print follows the cursor over the row instead
          if (fine && !narrow) {
            const off = one(".ab-off");
            const card = one(".ab-follow");
            const cx = gsap.quickTo(card, "x", { duration: 0.45, ease: "power3" });
            const cy = gsap.quickTo(card, "y", { duration: 0.45, ease: "power3" });
            const show = gsap.quickTo(card, "opacity", { duration: 0.25 });
            const grow = gsap.quickTo(card, "scale", { duration: 0.35, ease: "power3" });
            const onMove = (e: PointerEvent) => {
              if (e.pointerType !== "mouse") return;
              const r = off.getBoundingClientRect();
              cx(e.clientX - r.left);
              cy(e.clientY - r.top);
              const hot = (e.target as HTMLElement).closest<HTMLElement>(".ab-row")?.dataset.card === "true";
              show(hot ? 1 : 0);
              grow(hot ? 1 : 0.6);
            };
            const onLeave = () => { show(0); grow(0.6); };
            off.addEventListener("pointermove", onMove);
            off.addEventListener("pointerleave", onLeave);
            cleanups.push(() => {
              off.removeEventListener("pointermove", onMove);
              off.removeEventListener("pointerleave", onLeave);
            });
          }

          /* ── the end: the ember horizon rises behind the links ── */
          const end = one(".ab-end");
          gsap.fromTo(q(".ab-glow"), { yPercent: 55, scaleX: 0.7, opacity: 0.15 }, {
            yPercent: 0, scaleX: 1, opacity: 1, ease: "none",
            scrollTrigger: st({ trigger: end, start: "top bottom", end: "bottom bottom", scrub: 0.6 }),
          });
          const labels = SplitText.create(q(".ab-l-label"), { type: "chars", aria: "none" });
          gsap
            .timeline({ defaults: { ease: "expo.out" }, scrollTrigger: st({ trigger: one(".ab-links"), start: "top 86%", once: true }) })
            .fromTo(one(".ab-links"), { "--draw": 0 }, { "--draw": 1, duration: 1.3, ease: "expo.inOut" }, 0)
            .fromTo(q(".ab-links li"), { "--line": 0 }, { "--line": 1, duration: 1.1, ease: "expo.inOut", stagger: 0.08 }, 0.1)
            .from(labels.chars, { yPercent: 120, duration: 1, stagger: 0.018 }, 0.2)
            .from(q(".ab-links b svg"), { xPercent: -80, yPercent: 80, opacity: 0, duration: 0.9, stagger: 0.08 }, 0.55)
            .from(q(".ab-links em"), { opacity: 0, duration: 0.8, ease: "power1.out", stagger: 0.08 }, 0.7);

          // the stage fades scenes in with a slight scale; measure again once it has settled
          const settle = gsap.delayedCall(0.7, () => ScrollTrigger.refresh());
          let live = true;
          document.fonts?.ready.then(() => { if (live) ScrollTrigger.refresh(); });
          cleanups.push(() => { settle.kill(); live = false; });

          return () => cleanups.forEach((f) => f());
        },
      );
    },
    { scope: root, dependencies: [scatter, decode] },
  );

  return (
    <section id="about" className="ab-page" ref={root}>
      {/* ── opening ── */}
      <div className="ab-open" data-dock-tone="light">
        <div className="ab-ghost" aria-hidden="true"><span>BHAVITH</span></div>

        <div className="ab-portrait">
          <Halftone drive={scatter} />
        </div>

        <h1 className="ab-title" aria-label="About me">
          <span className="ab-t-row ab-t-about" aria-hidden="true">
            <span className="ab-t-echo">About</span>
            <span className="ab-t-main">About</span>
          </span>
          <span className="ab-t-row ab-t-me" aria-hidden="true">
            <span className="ab-t-echo">me</span>
            <span className="ab-t-main">me</span>
          </span>
        </h1>

        <p className="ab-open-note"><span>Biomedical engineer,</span> <span>Hyderabad</span></p>
        <i className="ab-cross" data-at="bl" aria-hidden="true" />
        <i className="ab-cross" data-at="br" aria-hidden="true" />
      </div>

      <div className="ab-dark">
        {/* ── the paragraph ── */}
        <div className="ab-say">
          <p>
            I&rsquo;m Bhavith, a fourth-year biomedical engineering student in Hyderabad. I build things that sit
            between <em>people and machines</em>: a drone you steer with brain signals, a rehab game for kids with
            cerebral palsy. It started with Lego. <em>It never really stopped.</em>
          </p>
        </div>

        {/* ── the reel ── */}
        <div className="ab-reel">
          <div className="ab-reel-hold">
            <div className="ab-track">
              {SHOTS.map((s, i) => (
                <figure key={s.src} className="ab-shot" data-tall={s.h > s.w} data-drop={i % 2 === 1}>
                  <img src={s.src} alt={s.alt} width={s.w} height={s.h} draggable={false} decoding="async" />
                </figure>
              ))}
            </div>
            <div className="ab-reel-rule" aria-hidden="true"><i /></div>
          </div>
        </div>

        {/* ── the definition, beside the portrait in characters ── */}
        <div className="ab-ascii">
          <div className="ab-ascii-grid">
            <div className="ab-def">
              <h2 className="ab-def-h" aria-label="Biomedical Engineer">
                <span className="ab-h-row" aria-hidden="true">
                  <span className="ab-h-echo">Biomedical</span>
                  <span className="ab-h-main">Biomedical</span>
                </span>
                <span className="ab-h-row ab-h-em" aria-hidden="true">
                  <span className="ab-h-echo">Engineer</span>
                  <span className="ab-h-main">Engineer</span>
                </span>
              </h2>
              <h3>The concept of Bhavith</h3>
              <p>
                <b>Bhavith (noun):</b> a state of restless building, characterized by an inability to leave
                a working thing alone. Triggered by brain signals, loose wires and unsolved problems.
                Usually found between a breadboard and a deadline, reading EEG at an hour that should
                not exist. The condition is incredibly persistent and can only be managed with coffee.
              </p>
              <dl className="ab-def-meta">
                <div><dt>Studies</dt><dd>B.Tech, Biomedical Engineering<br />B.V. Raju Institute of Technology</dd></div>
                <div><dt>Class of</dt><dd className="ab-def-big">2027</dd></div>
                <div><dt>Based</dt><dd>Hyderabad, Telangana</dd></div>
                <div><dt>Status</dt><dd>Open to opportunities</dd></div>
              </dl>
            </div>
            <div className="ab-ascii-col">
              <AsciiPortrait drive={decode} />
            </div>
          </div>
        </div>

        {/* ── off the clock ── */}
        <div className="ab-off">
          <ul className="ab-rows">
            {HOBBIES.map((h) => (
              <li key={h.name} className="ab-row" data-move={h.move} data-card={"src" in h}>
                <span className="ab-sr">{h.name}</span>
                <span className="ab-row-name" aria-hidden="true"><span className="ab-row-ink">{h.name}</span></span>
                <span className="ab-row-note">{h.note}</span>
                {"src" in h && (
                  <span className="ab-row-print" aria-hidden="true">
                    <img src={h.src} alt="" draggable={false} decoding="async" />
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className="ab-follow" aria-hidden="true">
            <div className="ab-frame ab-frame-follow">
              <div className="ab-frame-art"><img src={A + "dog-headphones.webp"} alt="" /></div>
            </div>
          </div>
        </div>

        {/* ── links ── */}
        <div className="ab-end">
          <i className="ab-glow" aria-hidden="true" />
          <ul className="ab-links">
            {LINKS.map((l) => (
              <li key={l.label}>
                <a
                  href={l.href}
                  download={l.download || undefined}
                  target={l.download || l.href.startsWith("mailto") ? undefined : "_blank"}
                  rel="noopener noreferrer"
                >
                  <i className="ab-l-fill" aria-hidden="true" />
                  <span className="ab-l-label">{l.label}</span>
                  <em>{l.meta}</em>
                  <b aria-hidden="true">
                    <svg viewBox="0 0 20 20">{l.download ? <path d="M10 2v15M3.5 10.5 10 17l6.5-6.5" /> : <path d="M4 16 16 4M6.5 4H16v9.5" />}</svg>
                  </b>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* The portrait as a halftone print: one ink dot per cell, sized by how dark
   the photo is there. Dots grow in from the centre, part around the cursor
   (or a finger), and blow apart as the night covers the poster. It only
   draws while something is changing. */
function Halftone({ drive }: { drive: Drive }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;
    const host = wrap.closest<HTMLElement>(".ab-open") ?? wrap;

    const PAD = 0.22;            // canvas overhang on each side, as a fraction of the box
    let alive = true;
    let raf = 0;
    let start = 0;
    let visible = true;
    let dirty = true;
    let lastS = -1, lastK = -1;
    let n = 0;                   // dot count
    let N = 0;                   // grid columns
    let boxW = 0;                // the box width, read when sampling so drawing never forces layout
    let px = new Float32Array(0), py = px, rad = px, ax = px, ay = px, delay = px;
    // pointer: eased position, target, push strength (eased) and its target, radius in cells
    const ptr = { x: -9999, y: -9999, tx: -9999, ty: -9999, k: 0, kt: 0, reach: 7.5 };

    const img = new Image();
    img.src = PORTRAIT;

    const sample = () => {
      boxW = wrap.clientWidth;
      if (!img.naturalWidth || !boxW) return;
      N = boxW < 560 ? 72 : 118;
      // on a tall screen the print dissolves into the paper at its foot
      const fade = parseFloat(getComputedStyle(wrap).getPropertyValue("--fade")) || 0;
      const off = document.createElement("canvas");
      off.width = N; off.height = N;
      const o = off.getContext("2d", { willReadFrequently: true });
      if (!o) return;
      o.drawImage(img, 0, 0, N, N);
      const d = o.getImageData(0, 0, N, N).data;
      const X: number[] = [], Y: number[] = [], R: number[] = [], AX: number[] = [], AY: number[] = [], D: number[] = [];
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const i = (r * N + c) * 4;
          const a = d[i + 3] / 255;
          if (a < 0.4) continue;
          // stretch the tones so a flash-lit face still prints as dots
          const dark = Math.min(1, Math.max(0, (1 - d[i] / 255 - 0.04) / 0.72));
          let size = 0.16 + 0.84 * Math.pow(dark, 0.85);
          const x = (c + (r % 2 ? 0.5 : 0)) / N, y = (r + 0.5) / N;   // offset rows, like a real screen
          if (fade > 0) {
            const t = Math.min(1, (1 - y) / fade);
            size *= t * t * (3 - 2 * t);
            if (size < 0.06) continue;
          }
          const ang = Math.atan2(y - 0.55, x - 0.5) + (Math.random() - 0.5) * 1.2;
          const mag = 0.35 + Math.random() * 0.9;
          X.push(x); Y.push(y); R.push(size);
          AX.push(Math.cos(ang) * mag); AY.push(Math.sin(ang) * mag - 0.25);
          D.push(Math.hypot(x - 0.5, y - 0.45) * 0.9 + Math.random() * 0.25);
        }
      }
      n = X.length;
      px = Float32Array.from(X); py = Float32Array.from(Y); rad = Float32Array.from(R);
      ax = Float32Array.from(AX); ay = Float32Array.from(AY); delay = Float32Array.from(D);
      dirty = true;
    };

    const draw = (intro: number, s: number) => {
      const W = boxW;
      if (!W) return;
      const pad = W * PAD;
      const full = W + pad * 2;
      // a phone's 3x screen gains nothing from more than 1.5x here, and the fill cost is per pixel
      const dpr = Math.min(W < 560 ? 1.5 : 2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(full * dpr)) {
        canvas.width = canvas.height = Math.round(full * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, full, full);
      ctx.fillStyle = "#0e2238";
      const cell = W / N;
      const R = cell * ptr.reach, R2 = R * R;
      const push = cell * 3.2 * ptr.k;
      const spread = s * s * W * 1.5;
      const shrink = 1 - s * 0.72;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        let g = (intro * 1.75 - delay[i]) / 0.5;
        if (g <= 0) continue;
        if (g > 1) g = 1;
        g = 1 - (1 - g) * (1 - g);
        let x = pad + px[i] * W + ax[i] * spread;
        let y = pad + py[i] * W + ay[i] * spread;
        if (push > 0.01) {
          const dx = x - ptr.x, dy = y - ptr.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < R2 && d2 > 0.01) {
            const dd = Math.sqrt(d2);
            const f = 1 - dd / R;
            x += (dx / dd) * f * f * push;
            y += (dy / dd) * f * f * push;
          }
        }
        const r = rad[i] * cell * 0.66 * g * shrink;
        if (r < 0.3) continue;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 6.2832);
      }
      ctx.fill();
    };

    const frame = (now: number) => {
      raf = 0;
      if (!alive || !n) return;
      if (!start) start = now;
      const intro = Math.min(1, (now - start) / 1700);
      const s = Math.min(1, Math.max(0, drive.p));
      const mdx = ptr.tx - ptr.x, mdy = ptr.ty - ptr.y;
      const moving = Math.abs(mdx) + Math.abs(mdy) > 0.4;
      if (moving) { ptr.x += mdx * 0.2; ptr.y += mdy * 0.2; }
      const dk = ptr.kt - ptr.k;
      ptr.k = Math.abs(dk) < 0.01 ? ptr.kt : ptr.k + dk * 0.14;
      const covered = s >= 1 && lastS >= 1;
      if (!covered && (dirty || intro < 1 || s !== lastS || ptr.k !== lastK || (moving && ptr.k > 0))) draw(intro, s);
      dirty = false; lastS = s; lastK = ptr.k;
      // keep going only while something is still settling
      if (intro < 1 || (moving && ptr.k > 0) || ptr.k !== ptr.kt) kick();
    };
    const kick = () => {
      if (!raf && alive && visible && !reduce) raf = requestAnimationFrame(frame);
    };
    const unhook = drive.on(kick);

    const ready = () => {
      sample();
      if (reduce) draw(1, 0); else kick();
    };
    if (img.complete && img.naturalWidth) ready(); else img.onload = ready;

    const ro = new ResizeObserver(() => { sample(); if (reduce) draw(1, 0); else kick(); });
    ro.observe(wrap);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { dirty = true; kick(); } });
    io.observe(wrap);

    const aim = (cx: number, cy: number) => {
      const b = canvas.getBoundingClientRect();
      const sc = b.width / (wrap.clientWidth * (1 + PAD * 2)) || 1;   // the poster may be scaled by the scroll
      ptr.tx = (cx - b.left) / sc; ptr.ty = (cy - b.top) / sc;
      if (ptr.k < 0.02) { ptr.x = ptr.tx; ptr.y = ptr.ty; }
      kick();
    };
    // a mouse leans the dots away wherever it goes
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      ptr.reach = 7.5; ptr.kt = 1;
      aim(e.clientX, e.clientY);
    };
    const onOut = (e: PointerEvent) => { if (e.pointerType === "mouse") { ptr.kt = 0; kick(); } };
    // a finger parts them where it touches and they close up again when it lifts
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      ptr.reach = 9.5; ptr.kt = 1;
      aim(t.clientX, t.clientY);
    };
    const onLift = () => { ptr.kt = 0; kick(); };
    if (!reduce) {
      window.addEventListener("pointermove", onPointer, { passive: true });
      document.documentElement.addEventListener("pointerleave", onOut);
      host.addEventListener("touchstart", onTouch, { passive: true });
      host.addEventListener("touchmove", onTouch, { passive: true });
      host.addEventListener("touchend", onLift);
      host.addEventListener("touchcancel", onLift);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      unhook();
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onOut);
      host.removeEventListener("touchstart", onTouch);
      host.removeEventListener("touchmove", onTouch);
      host.removeEventListener("touchend", onLift);
      host.removeEventListener("touchcancel", onLift);
    };
  }, [drive]);

  return (
    <div className="ab-half" ref={wrapRef}>
      <canvas ref={canvasRef} role="img" aria-label="Halftone portrait of Bhavith, laughing, in round sunglasses" />
    </div>
  );
}

/* The portrait drawn in text characters. It decodes top to bottom as it
   scrolls in (the parent drives `p`), scrambles under the cursor or a finger,
   and shimmers faintly at rest while on screen. */
const RAMP = " .:^~!7?JY5PGB#&@";
// the figure's box inside the cut-out (the photo has empty paper above the hair)
const CROP = { x: 0.03, y: 0.17, w: 0.94, h: 0.83 };

function AsciiPortrait({ drive }: { drive: Drive }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    let alive = true;
    let raf = 0;
    let visible = false;
    let cols = 0, rows = 0;
    let boxW = 0, boxH = 0;                // read when sampling so drawing never forces layout
    let cells: Uint8Array | null = null;   // ramp index per cell
    let gate: Float32Array | null = null;  // reveal threshold per cell
    let lift = 0;
    const ptr = { x: -9999, y: -9999, reach: 5.5 };

    const img = new Image();
    img.src = PORTRAIT;

    const sample = () => {
      boxW = wrap.clientWidth; boxH = wrap.clientHeight;
      if (!img.naturalWidth || !boxW) return;
      cols = boxW < 600 ? 66 : 112;
      const nw = img.naturalWidth, nh = img.naturalHeight;
      const sw = nw * CROP.w, sh = nh * CROP.h;
      rows = Math.round(cols * (sh / sw) * 0.5);
      const off = document.createElement("canvas");
      off.width = cols; off.height = rows;
      const o = off.getContext("2d", { willReadFrequently: true });
      if (!o) return;
      o.drawImage(img, nw * CROP.x, nh * CROP.y, sw, sh, 0, 0, cols, rows);
      const d = o.getImageData(0, 0, cols, rows).data;
      cells = new Uint8Array(cols * rows);
      gate = new Float32Array(cols * rows);
      for (let i = 0; i < cols * rows; i++) {
        const a = d[i * 4 + 3] / 255;
        const lum = (d[i * 4] / 255) * a;
        // lift the mids so the shirt and face carry weight; alpha 0 → blank
        const t = a < 0.35 ? 0 : Math.min(1, 0.12 + Math.pow(lum, 0.8) * 1.05);
        const cy = Math.floor(i / cols) / rows;
        // the shoulders thin out into the night instead of stopping on a hard line
        const foot = (cy - 0.66) / 0.34;
        cells[i] = foot > 0 && Math.random() < foot * 0.94 ? 0 : Math.round(t * (RAMP.length - 1));
        gate[i] = cy * 0.62 + Math.random() * 0.24;   // resolves top to bottom, raggedly; done by p = 0.86
      }
    };

    const draw = (now: number) => {
      if (!cells || !gate) return;
      const W = boxW, H = boxH;
      if (!W || !H) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      const lh = H / rows;
      const fs = Math.min(lh / 1.12, W / cols / 0.6);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.font = `700 ${fs}px ${MONO_FAMILY}`;
      ctx.textBaseline = "top";
      const ink = ctx.createLinearGradient(0, 0, 0, H);   // cream at the head, cloud-peach to ember at the foot
      ink.addColorStop(0, "#f4ecd8");
      ink.addColorStop(0.6, "#f0b184");
      ink.addColorStop(1, "#e0622b");
      ctx.fillStyle = ink;
      const cw = ctx.measureText("M").width || fs * 0.6;
      const sx = W / (cols * cw);
      ctx.scale(sx, 1);

      const p = reduce ? 1 : drive.p;
      const live = !reduce;
      const touching = now < lift;
      const R = ptr.reach;
      const mcx = ptr.x / (cw * sx), mcy = ptr.y / lh;
      const n = RAMP.length;
      for (let r = 0; r < rows; r++) {
        let line = "";
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const v = cells[i];
          const gt = gate[i];
          let ch = " ";
          if (p >= gt) {
            ch = RAMP[v];
            if (v && live) {
              const near = touching && Math.hypot(c - mcx, (r - mcy) * 2) < R;
              // settling flicker, cursor scramble, and a faint idle shimmer
              if (p - gt < 0.12 || near || Math.random() < 0.004) ch = RAMP[1 + ((Math.random() * (n - 1)) | 0)];
            }
          }
          line += ch;
        }
        ctx.fillText(line, 0, r * lh);
      }
    };

    // ~15fps is plenty for type: draw on a frame, then sleep until the next tick is due
    let timer = 0;
    const frame = (now: number) => {
      raf = 0;
      if (!alive || !visible) return;
      draw(now);
      timer = window.setTimeout(() => { timer = 0; kick(); }, 60);
    };
    const kick = () => {
      if (!raf && !timer && alive && visible && !reduce) raf = requestAnimationFrame(frame);
    };
    const unhook = drive.on(kick);

    const start = () => { sample(); if (reduce) draw(0); };
    if (img.complete && img.naturalWidth) start(); else img.onload = start;

    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }, { threshold: 0.05 });
    io.observe(wrap);
    const ro = new ResizeObserver(() => { sample(); if (reduce) draw(0); });
    ro.observe(wrap);

    const at = (cx: number, cy: number) => {
      const b = canvas.getBoundingClientRect();
      ptr.x = cx - b.left; ptr.y = cy - b.top;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      ptr.reach = 5.5; lift = Infinity;
      at(e.clientX, e.clientY);
    };
    const onLeave = (e: PointerEvent) => { if (e.pointerType === "mouse") { ptr.x = ptr.y = -9999; lift = 0; } };
    // a finger scrambles a wider patch, which lingers for a moment after it lifts
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      ptr.reach = 7; lift = Infinity;
      at(t.clientX, t.clientY);
    };
    const onLift = () => { lift = performance.now() + 450; };
    if (!reduce) {
      wrap.addEventListener("pointermove", onMove);
      wrap.addEventListener("pointerleave", onLeave);
      wrap.addEventListener("touchstart", onTouch, { passive: true });
      wrap.addEventListener("touchmove", onTouch, { passive: true });
      wrap.addEventListener("touchend", onLift);
      wrap.addEventListener("touchcancel", onLift);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      unhook();
      io.disconnect();
      ro.disconnect();
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      wrap.removeEventListener("touchstart", onTouch);
      wrap.removeEventListener("touchmove", onTouch);
      wrap.removeEventListener("touchend", onLift);
      wrap.removeEventListener("touchcancel", onLift);
    };
  }, [drive]);

  return (
    <div className="ab-ascii-art" ref={wrapRef} style={{ aspectRatio: `${CROP.w} / ${CROP.h}` }}>
      <canvas ref={canvasRef} role="img" aria-label="Portrait of Bhavith drawn in text characters" />
    </div>
  );
}
