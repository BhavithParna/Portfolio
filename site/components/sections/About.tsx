"use client";

import { useRef, type CSSProperties } from "react";
import Image from "next/image";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { useGSAP } from "@gsap/react";
import { Echo } from "@/components/edition/Echo";
import { Reveal } from "@/components/edition/Reveal";
import "./about.css";

gsap.registerPlugin(ScrollTrigger, DrawSVGPlugin, useGSAP);

/*
  About: a feature article in the Night Edition.

  A Playfair headline, then the story in Newsreader in one centred reading
  column. The build photos are contained plates a little wider than the
  column, and thin leader lines draw out from the parts to their labels when
  a plate is in view. One line of the story comes back as the pull-quote,
  with the echo.

  Plates crop like object-fit: cover, but by sizing the whole image box
  (photo, lines and labels together) so a point given in image pixels stays
  on the part it marks at every crop. See .ab-plate-img in about.css.

  Every ScrollTrigger uses the window scroller (Lenis drives it). Reduced
  motion: labels are simply there, lines already drawn.
*/

const A = "/images/about/";

/* a point on the photo (x, y) and where its label sits (lx, ly), in image pixels */
type Side = "l" | "r";
/* `m` moves the label for a phone, where the plate is narrow: [lx, ly, side] */
type Mark = { x: number; y: number; lx: number; ly: number; text: string; side: Side; m?: [number, number, Side] };
type Shot = {
  src: string; w: number; h: number; alt: string;
  /* which part of the photo stays in frame when it has to crop, 0..1 */
  fx?: number; fy?: number;
  /* how much night to lay over a bright photo so the labels hold, 0..1 */
  dim?: number;
  marks: Mark[];
};

const HELMET: Shot = {
  src: A + "smart-helmet.webp", w: 1200, h: 900,
  alt: "Bhavith in profile wearing a red helmet with perfboards, a microcontroller and sensor modules screwed to the side",
  marks: [
    { x: 742, y: 512, lx: 880, ly: 300, text: "MPU-6050 accelerometer", side: "r", m: [560, 160, "l"] },
    { x: 760, y: 592, lx: 900, ly: 700, text: "GPS module", side: "r", m: [1010, 820, "l"] },
    { x: 628, y: 585, lx: 420, ly: 745, text: "Microcontroller", side: "l", m: [430, 830, "l"] },
  ],
};

const TIMER: Shot = {
  src: A + "reaction-timer.webp", w: 675, h: 1200, fy: 0.22,
  alt: "Two hands holding a clear case with a lit green LCD that reads Trial 2 of 10, Wait",
  marks: [
    { x: 300, y: 382, lx: 330, ly: 150, text: "16×2 character LCD", side: "r" },
    { x: 250, y: 520, lx: 130, ly: 760, text: "Wiring in a clear case", side: "r" },
  ],
};

const HEADSET: Shot = {
  src: A + "bci-headset.webp", w: 675, h: 1200, fy: 0.5, dim: 0.34,
  alt: "A blue 3D-printed EEG headset frame on a white desk with an OpenBCI board wired to its electrode holders",
  marks: [
    { x: 395, y: 650, lx: 520, ly: 950, text: "OpenBCI Cyton board", side: "l" },
    { x: 362, y: 292, lx: 110, ly: 240, text: "3D-printed frame", side: "r" },
  ],
};

/* the leader lines drawn at this width (each mark has a desktop and a phone line) */
const shown = (els: NodeListOf<SVGPathElement>) =>
  Array.from(els).filter((l) => getComputedStyle(l).display !== "none");

export default function About() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();

      mm.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          wide: "(min-width: 900px)",
        },
        (ctx) => {
          const { motion, wide } = ctx.conditions ?? {};
          if (!motion) return;

          /* the drop cap settles like ink, the first paragraph comes up under it */
          gsap.timeline({ scrollTrigger: { trigger: q(".ab-lede")[0], start: "top 82%", once: true } })
            .from(q(".ab-cap"), { opacity: 0, yPercent: 12, duration: 1.4, ease: "expo.out" }, 0)
            .from(q(".ab-lede"), { opacity: 0, y: 14, duration: 1.1, ease: "power3.out" }, 0.15);

          /* each later paragraph: a quiet fade up as it enters */
          for (const p of q(".ab-txt:not(.ab-lede)") as HTMLElement[]) {
            gsap.from(p, {
              opacity: 0, y: 16, duration: 1, ease: "power3.out",
              scrollTrigger: { trigger: p, start: "top 88%", once: true },
            });
          }

          /* plates: each rises a little and opens from a slight inset, the
             photo settles from a touch of zoom, then the leader lines draw */
          for (const fig of q(".ab-plate-fig") as HTMLElement[]) {
            const frame = fig.querySelector<HTMLElement>(".ab-plate-frame");
            const img = fig.querySelector<HTMLElement>(".ab-plate-img");
            gsap.timeline({ scrollTrigger: { trigger: fig, start: "top 88%", once: true } })
              .from(fig, { y: 28, opacity: 0, duration: 1.1, ease: "power3.out" }, 0)
              .fromTo(frame, { clipPath: "inset(3% 3% 3% 3%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 1.3, ease: "expo.out" }, 0)
              .fromTo(img, { scale: 1.05 }, { scale: 1, duration: 1.6, ease: "expo.out" }, 0);

            gsap.timeline({ scrollTrigger: { trigger: fig, start: wide ? "top 60%" : "top 70%", once: true } })
              .from(fig.querySelectorAll(".ab-lead-dot"), { scale: 0, transformOrigin: "50% 50%", duration: 0.5, ease: "back.out(2.4)", stagger: 0.2 }, 0)
              .fromTo(shown(fig.querySelectorAll(".ab-lead-line")), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.9, ease: "power2.inOut", stagger: 0.2 }, 0.15)
              .from(fig.querySelectorAll(".ab-tag > span"), { yPercent: 110, duration: 0.7, ease: "power4.out", stagger: 0.2 }, 0.7);
          }
        },
      );

      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section id="about" ref={root} className="ab">
      <header className="ab-head">
        <Reveal as="h2" className="ab-title">A bench in Hyderabad</Reveal>
      </header>

      <p className="ab-txt ab-lede">
        <span className="ab-cap" aria-hidden="true">I</span>
        <span className="sr-only">I</span>&rsquo;m Bhavith. I&rsquo;m in my fourth year of a B.Tech in
        biomedical engineering at B.V. Raju Institute of Technology in Hyderabad, and I finish in
        2027. I started with Lego, and I still learn the same way: I build the thing, then find out
        where it breaks.
      </p>

      <p className="ab-txt">
        The builds don&rsquo;t stay in one field. In 2023 our team was a finalist at the Smart India
        Hackathon with a Raspberry Pi and a camera that tracked plant growth in a hydro
        project&rsquo;s catchment by reading changes in colour. In 2025, for my minor project, I
        built a helmet that knows when its rider has crashed: an accelerometer for the impact, GPS
        for the location, an alcohol sensor, and a web dashboard that shows the readings live.
      </p>

      <Plate shots={[HELMET]} />

      <p className="ab-txt">
        The same year I spent a research internship at IIT Hyderabad building a benchtop instrument
        for TEER, trans-epithelial electrical resistance, which tells you how tightly a layer of
        cultured cells holds together. Now I&rsquo;m writing TeerBench, the desktop app that drives
        it, plots the reading live and logs each session.
      </p>

      <p className="ab-txt">
        Some builds start with a person. For the Anveshana competition in January 2026 I led a team
        of four on a wearable that turns physiotherapy for children with cerebral palsy into a game.
        We designed it around what a practising doctor told us their patients needed, and it won an
        Appreciation Award.
      </p>

      <figure className="ab-quote">
        <blockquote>
          <Echo as="p" layers={4} className="ab-quote-text">I build the thing, then find out where it breaks.</Echo>
        </blockquote>
      </figure>

      <p className="ab-txt">
        From January to March 2026, for a third-year project, a teammate and I built a reaction
        timer in a clear case. It runs you through ten trials on a small LCD and sends the times to
        a web dashboard. Since February I&rsquo;ve been on an internship working on controlling a
        drone with EEG, with an OpenBCI Cyton board streaming into a Python pipeline. I also build
        for the web, mostly in Next.js and TypeScript.
      </p>

      <Plate shots={[TIMER, HEADSET]} />

      <p className="ab-txt">
        Away from the bench I cook, play pick-up basketball, make playlists and watch horror films.
        I also have a dog, Luca.
      </p>
    </section>
  );
}

/* a leader line with a slight bow, so it reads as drawn rather than ruled */
function bow(x: number, y: number, lx: number, ly: number): string {
  const cx = (x + lx) / 2 + (ly - y) * 0.12;
  const cy = (y + ly) / 2 - (lx - x) * 0.12;
  return `M${x} ${y}Q${cx} ${cy} ${lx} ${ly}`;
}

function Plate({ shots }: { shots: Shot[] }) {
  return (
    <div className={`ab-plate ${shots.length > 1 ? "ab-plate-pair" : "ab-plate-one"}`}>
      {shots.map((s) => (
        <figure key={s.src} className="ab-plate-fig">
          <div className="ab-plate-frame">
            <div
              className="ab-plate-img"
              style={{ "--ar": s.w / s.h, "--fx": s.fx ?? 0.5, "--fy": s.fy ?? 0.5, "--dim": s.dim ?? 0.14 } as CSSProperties}
            >
              <Image src={s.src} alt={s.alt} fill sizes={shots.length > 1 ? "(min-width: 900px) 450px, 100vw" : "(min-width: 960px) 900px, 100vw"} />
              <svg className="ab-lead" viewBox={`0 0 ${s.w} ${s.h}`} preserveAspectRatio="none" aria-hidden="true">
                {s.marks.flatMap((m) => {
                  const at: [string, number, number][] = m.m ? [["wide", m.lx, m.ly], ["narrow", m.m[0], m.m[1]]] : [["both", m.lx, m.ly]];
                  return at.map(([fit, lx, ly]) => (
                    <path key={m.text + fit} className="ab-lead-line" data-fit={fit} d={bow(m.x, m.y, lx, ly)} />
                  ));
                })}
                {s.marks.map((m) => (
                  <circle key={m.text} className="ab-lead-dot" cx={m.x} cy={m.y} r={s.w * 0.0055} />
                ))}
              </svg>
              {s.marks.map((m) => {
                const [mlx, mly, mside] = m.m ?? [m.lx, m.ly, m.side];
                return (
                  <span
                    key={m.text}
                    className="ab-tag"
                    data-side={m.side}
                    data-mside={mside}
                    style={{
                      "--lx": `${(m.lx / s.w) * 100}%`, "--ly": `${(m.ly / s.h) * 100}%`,
                      "--mlx": `${(mlx / s.w) * 100}%`, "--mly": `${(mly / s.h) * 100}%`,
                    } as CSSProperties}
                  >
                    <span>{m.text}</span>
                  </span>
                );
              })}
            </div>
          </div>
        </figure>
      ))}
    </div>
  );
}
