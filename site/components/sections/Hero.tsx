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
  - Into the clouds: the name stays centred and sinks slowly (~14vh while the
    page moves ~80vh) while the clouds rise over it. The name can't sit
    between the sky and cloud layers (at scroll 0 it must paint over the
    untouched photo), so it carries a mask instead: the cloud mass's own
    silhouette, softened and filled downward, scaled exactly like the cloud
    layer and starting a little below the letters, rising to meet the real
    cloud line. The letters go behind the cloud tops from the bottom up; what
    still shows through the gaps fades as the night closes in. The echo
    outlines spread a little as it goes. Once it has gone, the masthead's own
    small name fades in (and back out when scrolling up to it).

  Reduced motion: a plain full-screen cover, no sink.
*/

/** Where on the sink timeline (0–1 of the track) the name has fully gone. */
const EXIT_END = 0.5;

const IMG = "/images/hero-bg.jpg";

/** Cut the cloud masks out of the photo: red is high in the clouds, low in the navy sky. */
function cloudMasks(img: HTMLImageElement): {
  sky: string;
  back: string;
  front: string;
  veil: string;
  tops: Float32Array;
  band: number;
  top: string;
  low: string;
} | null {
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
  const rgb = (b: number[], fb: string) =>
    b[3] ? `rgb(${Math.round(b[0] / b[3])} ${Math.round(b[1] / b[3])} ${Math.round(b[2] / b[3])})` : fb;
  // the veil the name goes behind: the cloud mass's top line, per column,
  // smoothed sideways and filled solid below with a soft edge, so the
  // letters slip behind a cloud-shaped line rather than through holes
  const raw = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h && back.data[(y * w + x) * 4 + 3] < 128) y++;
    raw[x] = y;
  }
  const tops = new Float32Array(w);
  const R = 4;
  for (let x = 0; x < w; x++) {
    let s = 0;
    let n = 0;
    for (let k = -R; k <= R; k++) {
      const j = Math.min(w - 1, Math.max(0, x + k));
      s += raw[j];
      n++;
    }
    tops[x] = s / n;
  }
  const band = 7; // rows of soft edge either side of the line
  const veil = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      veil.data[(y * w + x) * 4 + 3] = Math.round(ss(tops[x] - band, tops[x] + band, y) * 255);
    }
  }
  for (let x = 0; x < w; x++) tops[x] = (tops[x] - band) / h; // where the veil starts, 0–1 of the height
  const out = (d: ImageData) => {
    ctx.clearRect(0, 0, w, h);
    ctx.putImageData(d, 0, 0);
    return c.toDataURL("image/png");
  };
  return {
    sky: out(sky),
    back: out(back),
    front: out(front),
    veil: out(veil),
    tops,
    band: (2 * band) / h,
    top: rgb(acc.top, "#0b1d38"),
    low: rgb(acc.low, "#123559"),
  };
}

export default function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const section = root.current;
      if (!section) return;
      const host: HTMLElement = section;
      const stage = section.querySelector<HTMLElement>(".hs-stage")!;
      const photo = section.querySelector<HTMLImageElement>(".hs-bg")!;
      const layers = section.querySelector<HTMLElement>(".hs-layers")!;
      const sky = section.querySelector<HTMLElement>(".hs-l-sky")!;
      const back = section.querySelector<HTMLElement>(".hs-l-back")!;
      const front = section.querySelector<HTMLElement>(".hs-l-front")!;
      const night = section.querySelector<HTMLElement>(".hs-night")!;
      const role = section.querySelector<HTMLElement>(".hs-role")!;
      const name = section.querySelector<HTMLElement>(".hs-name")!;
      const rows = Array.from(section.querySelectorAll<HTMLElement>(".hs-name-row"));

      if (prefersReducedMotion()) {
        section.dataset.motion = "off";
        // the small masthead name shows once the cover is mostly gone
        // (a pure function of the scroll position, so reloads and resizes agree)
        const show = (self: ScrollTrigger) => setDocked(self.scroll() >= self.start);
        const st = ScrollTrigger.create({
          trigger: section,
          start: "bottom 30%",
          onRefresh: show,
          onUpdate: show,
          onToggle: show,
        });
        show(st);
        return () => setDocked(false);
      }

      // the veil the name goes behind (see cloudMasks), and where it sits
      const veil: { url: string; tops: Float32Array; band: number } = { url: "", tops: new Float32Array(0), band: 0 };
      const geo = { W: 0, H: 0, ix: 0, iy: 0, iw: 0, ih: 0, hx: 0, hy: 0, d0: 0, drift: 0 };

      // ── the three layers ──
      const cut = () => {
        const m = cloudMasks(photo);
        if (!m) return;
        veil.url = m.veil;
        veil.tops = m.tops;
        veil.band = m.band;
        measure();
        paint();
        layers.style.background = `linear-gradient(180deg, ${m.top} 0%, ${m.low} 45%, #0f2240 100%)`;
        layers.dataset.ready = "1";
        for (const [el, url] of [
          [sky, m.sky],
          [back, m.back],
          [front, m.front],
        ] as const) {
          el.style.backgroundImage = `url(${IMG})`;
          el.style.maskImage = `url(${url})`;
          el.style.webkitMaskImage = `url(${url})`;
          el.dataset.ready = "1";
        }
      };
      // the name's own progress through its exit: sink 0→1 drives the drift
      // and the echo spread, veil 0→1 brings the veil up to the real cloud line
      const exit = { sink: 0, veil: 0 };
      let on = false;

      const sink = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: section,
          start: "top top",
          end: "bottom bottom",
          scrub: 0.8,
          onRefresh: (self) => {
            measure();
            paint();
            showMasthead(self);
          },
          onUpdate: showMasthead,
        },
        onUpdate: () => paint(),
      });
      // At 0 the untouched photo covers the three layers (they add up to it);
      // it steps aside as soon as the sink begins, so no cloud is ever doubled.
      sink
        .to(photo, { autoAlpha: 0, duration: 0.03 }, 0)
        .to(sky, { yPercent: -10, scale: 1.04, duration: 1 }, 0)
        .to(back, { scale: 1.45, duration: 1, ease: "power1.in" }, 0)
        .to(front, { scale: 2.5, yPercent: 10, duration: 1, ease: "power2.in" }, 0)
        .fromTo(night, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power1.in" }, 0.3)
        // ── the name goes into the clouds ──
        .to(role, { autoAlpha: 0, duration: 0.08, ease: "power1.in" }, 0)
        .to(exit, { sink: 1, duration: EXIT_END }, 0)
        .to(exit, { veil: 1, duration: EXIT_END * 0.8, ease: "sine.inOut" }, 0)
        .to(name, { autoAlpha: 0, duration: EXIT_END * 0.3, ease: "power1.in" }, EXIT_END * 0.7);

      // Geometry, in stage pixels with the name and cloud layer untransformed:
      // the photo's cover rect, the name's border box, and how far below the
      // real cloud line the veil starts so that at scroll 0 it covers nothing.
      function measure() {
        const sr = stage.getBoundingClientRect();
        const nw = photo.naturalWidth;
        const nh = photo.naturalHeight;
        if (!sr.width || !nw || !nh) return;
        const c = Math.max(sr.width / nw, sr.height / nh);
        geo.W = sr.width;
        geo.H = sr.height;
        geo.iw = nw * c;
        geo.ih = nh * c;
        geo.ix = (sr.width - geo.iw) * 0.5;
        geo.iy = (sr.height - geo.ih) * 0.42;
        const ty = Number(gsap.getProperty(name, "y")) || 0;
        const nr = name.getBoundingClientRect();
        geo.hx = nr.left - sr.left;
        geo.hy = nr.top - sr.top - ty;
        geo.drift = sr.height * 0.14;
        if (!veil.tops.length) return;
        // the letters' own extent (plus the resting echo and a margin)
        let l = Infinity;
        let r = -Infinity;
        let t = Infinity;
        let b = -Infinity;
        for (const row of rows) {
          const rr = row.getBoundingClientRect();
          const fs = parseFloat(getComputedStyle(row.firstElementChild ?? row).fontSize) || 100;
          l = Math.min(l, rr.left - sr.left);
          r = Math.max(r, rr.right - sr.left + 0.1 * fs);
          t = Math.min(t, rr.top - sr.top - ty);
          b = Math.max(b, rr.bottom - sr.top - ty + 0.16 * fs);
        }
        const n = veil.tops.length;
        const under: number[] = [];
        for (let x = Math.floor(l); x <= r; x += 2) {
          const i = Math.round(((x - geo.ix) / geo.iw) * n);
          if (i >= 0 && i < n) under.push(geo.iy + veil.tops[i] * geo.ih);
        }
        if (!under.length) return;
        under.sort((p, q) => p - q);
        geo.d0 = Math.max(0, b - under[0]);
        // sink just far enough that the letters end under the cloud line as
        // it stands when they have gone (the layer is scaled about its
        // bottom edge), within 10–18% of the screen
        const sEnd = 1 + 0.45 * EXIT_END * EXIT_END;
        const lineEnd = sr.height + (under[under.length >> 1] - sr.height) * sEnd;
        geo.drift = Math.min(sr.height * 0.18, Math.max(sr.height * 0.1, lineEnd - t + 0.15 * (b - t)));
      }

      function paint() {
        const p = exit.sink;
        if (p <= 0.0001) {
          if (on) {
            on = false;
            delete host.dataset.exit;
            gsap.set(name, { clearProps: "transform" });
            name.style.removeProperty("--hs-spread");
            for (const k of [
              "mask-image",
              "mask-size",
              "mask-position",
              "mask-repeat",
              "mask-composite",
              "mask-origin",
              "mask-clip",
            ])
              name.style.removeProperty(k);
          }
        } else {
          if (!on) {
            on = true;
            host.dataset.exit = "1";
          }
          const ty = p * geo.drift;
          gsap.set(name, { y: ty, "--hs-spread": `${(p * 0.04).toFixed(4)}em` });
          if (veil.url && geo.iw) {
            // the veil rides the cloud layer: scaled about its origin (50% 100%)
            const s = Number(gsap.getProperty(back, "scale")) || 1;
            const x = geo.W / 2 + (geo.ix - geo.W / 2) * s;
            const y = geo.H + (geo.iy - geo.H) * s + geo.d0 * (1 - exit.veil);
            if (!name.style.getPropertyValue("mask-image")) {
              // everything, minus the veil
              name.style.setProperty("mask-image", `linear-gradient(#000, #000), url(${veil.url})`);
              name.style.setProperty("mask-repeat", "no-repeat");
              name.style.setProperty("mask-composite", "subtract, add");
              name.style.setProperty("mask-origin", "border-box");
              name.style.setProperty("mask-clip", "border-box");
            }
            name.style.setProperty("mask-size", `100% 100%, ${(geo.iw * s).toFixed(1)}px ${(geo.ih * s).toFixed(1)}px`);
            name.style.setProperty(
              "mask-position",
              `0 0, ${(x - geo.hx).toFixed(1)}px ${(y - geo.hy - ty).toFixed(1)}px`,
            );
          }
        }
      }

      // the masthead's small name shows once the scroll is past the point where
      // this one has gone: read from the scroll position itself (not the
      // scrubbed timeline), so it is right after a reload or resize anywhere
      function showMasthead(self: ScrollTrigger) {
        setDocked(self.progress >= EXIT_END);
      }

      measure();
      if (sink.scrollTrigger) showMasthead(sink.scrollTrigger);
      if (photo.complete && photo.naturalWidth) cut();
      else photo.addEventListener("load", cut, { once: true });

      return () => {
        setDocked(false);
        delete section.dataset.exit;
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
            <span className="hs-name-row">
              <Echo
                as="span"
                layers={4}
                rest={1}
                restOpacity={0.55}
                delay={0.35}
                className="hs-word hs-word-first hero-item"
                style={{ animationDelay: "0.25s" }}
              >
                BHAVITH
              </Echo>
            </span>
            <span className="hs-name-row">
              <Echo
                as="span"
                layers={4}
                rest={1}
                restOpacity={0.55}
                delay={0.45}
                className="hs-word hs-word-last hero-item"
                style={{ animationDelay: "0.35s" }}
              >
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
