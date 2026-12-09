"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { useRef } from "react";
import { Echo } from "@/components/edition/Echo";
import { setDocked } from "@/components/edition/dock";
import { prefersReducedMotion } from "@/components/edition/lenis";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/*
  The cover of the Night Edition.

  At scroll 0 this is exactly the old hero: the room at "/" flies through its
  window into this same photo (same cover fit, same 42% crop, same gradient)
  and then navigates here, so .hs-bg must be on screen from the first paint
  and framed identically. Only the type settles in, and the name's echoes
  fan out.

  Then, over the first ~180vh of scroll (the stage is sticky inside a tall
  track):
  - Sink: the photo is three depth layers cut from the one image at runtime
    (sky + moon / the cloud mass / the near lower clouds, alpha masks drawn
    on a canvas from the photo's own red channel). The sky drifts up and
    away, the clouds swell toward the camera at different rates, and the
    night closes in, into the navy of About.
  - Dock: BHAVITH and Parna each fly to their own word in the masthead's top
    left (a scrubbed transform measured from the two rects), scaling down
    with their echoes trailing on the scroll velocity. When they land the
    masthead shows its own small name and these hide.

  Reduced motion: a plain full-screen cover, no sink, no dock.
*/

const IMG = "/images/hero-bg.jpg";

/** Cut the cloud masks out of the photo: red is high in the clouds, low in the navy sky. */
function cloudMasks(img: HTMLImageElement): { sky: string; back: string; front: string; top: string; low: string } | null {
  const w = 480;
  const h = Math.round((w * img.naturalHeight) / img.naturalWidth) || 320;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, h);
  const sky = ctx.createImageData(w, h);
  const back = ctx.createImageData(w, h);
  const front = ctx.createImageData(w, h);
  const ss = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  // the sky's own colour, high up and down at the horizon between the clouds,
  // for the night the layers leave behind them
  const acc = { top: [0, 0, 0, 0], low: [0, 0, 0, 0] };
  for (let y = 0; y < h; y++) {
    const fy = y / h;
    const below = ss(0.28, 0.4, fy); // under the moon: the cloud tops start at ~38%
    const low = ss(0.6, 0.8, fy); // the near clouds: the lower, warmer band
    const skyA = 1 - ss(0.36, 0.52, fy); // the sky layer: everything above the cloud tops
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = src.data[i];
      const a = ss(40, 120, r) * below;
      sky.data[i + 3] = Math.round(skyA * 255);
      back.data[i + 3] = Math.round(a * 255);
      front.data[i + 3] = Math.round(a * low * 255);
      const bucket = fy < 0.08 ? acc.top : fy > 0.4 && fy < 0.55 && r < 40 ? acc.low : null;
      if (bucket) {
        bucket[0] += r;
        bucket[1] += src.data[i + 1];
        bucket[2] += src.data[i + 2];
        bucket[3]++;
      }
    }
  }
  const rgb = (b: number[], fb: string) => (b[3] ? `rgb(${Math.round(b[0] / b[3])} ${Math.round(b[1] / b[3])} ${Math.round(b[2] / b[3])})` : fb);
  const out = (d: ImageData) => {
    ctx.clearRect(0, 0, w, h);
    ctx.putImageData(d, 0, 0);
    return c.toDataURL("image/png");
  };
  return { sky: out(sky), back: out(back), front: out(front), top: rgb(acc.top, "#0b1d38"), low: rgb(acc.low, "#123559") };
}

export default function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const section = root.current;
      if (!section) return;
      const stage = section.querySelector<HTMLElement>(".hs-stage")!;
      const photo = section.querySelector<HTMLImageElement>(".hs-bg")!;
      const layers = section.querySelector<HTMLElement>(".hs-layers")!;
      const sky = section.querySelector<HTMLElement>(".hs-l-sky")!;
      const back = section.querySelector<HTMLElement>(".hs-l-back")!;
      const front = section.querySelector<HTMLElement>(".hs-l-front")!;
      const night = section.querySelector<HTMLElement>(".hs-night")!;
      const role = section.querySelector<HTMLElement>(".hs-role")!;
      const rows = Array.from(section.querySelectorAll<HTMLElement>("[data-dock-from]"));

      if (prefersReducedMotion()) {
        section.dataset.motion = "off";
        // no dock: the small masthead name shows once the cover is mostly gone
        const st = ScrollTrigger.create({
          trigger: section,
          start: "bottom 30%",
          onToggle: (self) => setDocked(self.isActive || self.progress === 1),
          onLeave: () => setDocked(true),
          onEnterBack: () => setDocked(false),
        });
        setDocked(st.progress === 1);
        return () => setDocked(false);
      }

      // ── the three layers ──
      const cut = () => {
        const m = cloudMasks(photo);
        if (!m) return;
        layers.style.background = `linear-gradient(180deg, ${m.top} 0%, ${m.low} 45%, #0f2240 100%)`;
        layers.dataset.ready = "1";
        for (const [el, url] of [[sky, m.sky], [back, m.back], [front, m.front]] as const) {
          el.style.backgroundImage = `url(${IMG})`;
          el.style.maskImage = `url(${url})`;
          el.style.webkitMaskImage = `url(${url})`;
          el.dataset.ready = "1";
        }
      };
      if (photo.complete && photo.naturalWidth) cut();
      else photo.addEventListener("load", cut, { once: true });

      const sink = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: { trigger: section, start: "top top", end: "bottom bottom", scrub: 0.8 },
      });
      // At 0 the untouched photo covers the three layers (they add up to it);
      // it steps aside as soon as the sink begins, so no cloud is ever doubled.
      sink
        .to(photo, { autoAlpha: 0, duration: 0.03 }, 0)
        .to(sky, { yPercent: -10, scale: 1.04, duration: 1 }, 0)
        .to(back, { scale: 1.45, duration: 1, ease: "power1.in" }, 0)
        .to(front, { scale: 2.5, yPercent: 10, duration: 1, ease: "power2.in" }, 0)
        .fromTo(night, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power1.in" }, 0.3);

      // ── the dock ──
      const targets = rows.map((r) => document.querySelector<HTMLElement>(`.mh-brand [data-dock="${r.dataset.dockFrom}"]`));
      const delta = rows.map(() => ({ x: 0, y: 0, s: 1 }));
      const measure = () => {
        const sr = stage.getBoundingClientRect();
        rows.forEach((r, i) => {
          const t = targets[i];
          if (!t) return;
          const prev = r.style.transform;
          r.style.transform = "none";
          const a = r.getBoundingClientRect();
          r.style.transform = prev;
          const b = t.getBoundingClientRect();
          // the stage is pinned at the top while the dock runs, so measure from it
          delta[i] = { x: b.left - (a.left - sr.left), y: b.top - (a.top - sr.top), s: b.width / a.width };
        });
      };
      measure();

      const dock = gsap.timeline({
        scrollTrigger: {
          trigger: section,
          start: "top top",
          end: () => `+=${Math.round(window.innerHeight * 0.75)}`,
          scrub: 0.6,
          invalidateOnRefresh: true,
          onRefreshInit: measure,
        },
        onUpdate() {
          const done = this.progress() > 0.995;
          section.dataset.docked = done ? "1" : "0";
          setDocked(done);
        },
      });
      dock.to(role, { autoAlpha: 0, y: -12, duration: 0.18, ease: "power1.in" }, 0);
      // BHAVITH leads and Parna follows a beat behind, so on the way in Parna
      // is always below and to the right of the word it lands beside
      rows.forEach((r, i) => {
        dock.to(r, { x: () => delta[i].x, y: () => delta[i].y, scale: () => delta[i].s, duration: 0.9, ease: "power3.inOut" }, i * 0.1);
      });

      return () => {
        setDocked(false);
        delete section.dataset.docked;
      };
    },
    { scope: root },
  );

  return (
    <section className="hs-hero" id="hero" ref={root}>
      <div className="hs-stage">
        <div className="hs-layers" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="hs-bg" src={IMG} alt="" fetchPriority="high" decoding="sync" draggable={false} />
          <div className="hs-l hs-l-sky" />
          <div className="hs-l hs-l-back" />
          <div className="hs-l hs-l-front" />
        </div>
        <div className="hs-overlay" />
        <div className="hs-night" />

        <div className="hs-content">
          <h1 className="hs-name" aria-label="Bhavith Parna">
            <span className="hs-name-row" data-dock-from="first">
              <Echo as="span" layers={4} rest={1} restOpacity={0.55} delay={0.35} className="hs-word hs-word-first hero-item" style={{ animationDelay: "0.25s" }}>
                BHAVITH
              </Echo>
            </span>
            <span className="hs-name-row" data-dock-from="last">
              <Echo as="span" layers={4} rest={1} restOpacity={0.55} delay={0.45} className="hs-word hs-word-last hero-item" style={{ animationDelay: "0.35s" }}>
                Parna
              </Echo>
            </span>
          </h1>

          <p className="hs-role hero-item" style={{ animationDelay: "0.4s" }}>
            Biomedical Engineer
          </p>
        </div>
      </div>
    </section>
  );
}
