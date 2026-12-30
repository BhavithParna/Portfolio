"use client";

import gsap from "gsap";
import { useEffect, useRef, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { prefersReducedMotion } from "./lenis";
import { onVelocity } from "./velocity";

/*
  The echo heading: the text in cream with up to four outline copies behind
  it, like a long exposure (after Codrops' "A Drift" / text repetition).

  - Rest: copy i sits (i·step, i·step) down-right of the fill, at opacity
    (1 − i/5)^1.35, so the trail fades out.
  - First view: the copies start under the fill and fan out to rest
    (1.6s expo.out, 0.08s apart).
  - Scroll: each copy follows the page's scroll velocity with its own lag
    (lerp 0.2 → 0.08), so the text leaves a trail while the page moves and
    the copies settle back one after another when it stops.
  - Reduced motion: the copies sit at rest; nothing moves.

  Colours come from CSS vars so a heading can retint its echo:
  --echo-fill (default cream), --echo-stroke (default teal), --echo-width,
  --echo-step (rest offset per copy, default 0.035em).
  Use it in at most three places on a page.
*/

type Tag = "h1" | "h2" | "h3" | "p" | "span" | "div";

export type EchoProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
  as?: Tag;
  /** outline copies, 1–4 */
  layers?: number;
  className?: string;
  /** seconds before the fan-out on first view */
  delay?: number;
  /** how far the copies trail on scroll (1 = default) */
  trail?: number;
  /**
    copies that stay visible at rest (default: all). The others only show
    while the echo fans out on first view and while it trails the scroll,
    then fold back onto the last resting copy and fade.
  */
  rest?: number;
  /** opacity of the first copy at rest (default (1 − 1/5)^1.35 ≈ 0.74) */
  restOpacity?: number;
  children: ReactNode;
};

function baseOpacity(i: number, n: number, restOpacity?: number): number {
  if (restOpacity === undefined) return Math.pow(1 - i / 5, 1.35);
  return restOpacity * Math.pow(1 - (i - 1) / (n + 1), 1.35);
}

const LERPS = [0.2, 0.16, 0.12, 0.08];

export function Echo({
  as = "h2",
  layers = 4,
  className,
  delay = 0,
  trail = 1,
  rest: restCount,
  restOpacity,
  children,
  ...rest
}: EchoProps) {
  const root = useRef<HTMLElement>(null);
  const n = Math.max(1, Math.min(4, Math.round(layers)));
  const r = Math.max(1, Math.min(n, Math.round(restCount ?? n)));

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      el.dataset.echo = "rest";
      return;
    }
    const nodes = Array.from(el.querySelectorAll<HTMLElement>(":scope > .ed-echo-layer"));
    const fill = el.querySelector<HTMLElement>(":scope > .ed-echo-fill") ?? el;
    let stepPx = 0;
    let fontPx = 16;
    const measure = () => {
      const cs = getComputedStyle(el);
      fontPx = parseFloat(getComputedStyle(fill).fontSize) || 16;
      const step = cs.getPropertyValue("--echo-step").trim();
      stepPx = step.endsWith("px") ? parseFloat(step) : (parseFloat(step) || 0.035) * fontPx;
    };
    measure();

    // nodes are in paint order (deepest copy first); index them by their --i
    const st = nodes.map((node) => {
      const i = Number(node.style.getPropertyValue("--i")) || 1;
      return {
        node,
        i,
        ri: Math.min(i, r), // where it sits at rest
        k: 0, // entrance: 0 = under the fill, 1 = fanned out
        y: 0, // trail offset, px
        lx: NaN,
        ly: NaN,
        lo: NaN,
        lm: false,
        base: baseOpacity(i, n, restOpacity),
      };
    });
    // 1 while the extra copies are fanned out, 0 once they have folded away
    const fold = { spread: r < n ? 1 : 0 };
    el.dataset.echo = "live";

    let vel = 0;
    let running = false;
    let entering = false;

    const write = () => {
      let busy = entering;
      const maxTrail = fontPx * 0.22 * trail;
      const t = Math.max(-1, Math.min(1, vel / 28));
      for (const s of st) {
        const target = t * maxTrail * (s.i / n);
        const lerp = LERPS[Math.min(LERPS.length - 1, s.i - 1)];
        s.y += (target - s.y) * lerp;
        if (Math.abs(target - s.y) > 0.05) busy = true;
        else s.y = target;
        const extra = s.i > s.ri;
        const at = s.ri + (s.i - s.ri) * fold.spread;
        const x = stepPx * at * s.k;
        const y = stepPx * at * s.k + s.y;
        const moving = entering || Math.abs(target - s.y) > 0.05 || Math.abs(s.y) > 0.05;
        let o = s.base * Math.min(1, s.k * 2.5);
        if (extra) o *= Math.max(fold.spread, Math.min(1, Math.abs(s.y) / (fontPx * 0.04)));
        if (o < 0.01) o = 0;
        if (!(Math.abs(x - s.lx) <= 0.01 && Math.abs(y - s.ly) <= 0.01) || moving !== s.lm) {
          s.lm = moving;
          // moving: its own GPU layer, whole pixels. At rest: a plain 2D offset
          // painted with the text, as crisp as the original absolute outline.
          s.node.style.transform = moving
            ? `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
            : `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
          s.lx = x;
          s.ly = y;
        }
        if (!(Math.abs(o - s.lo) <= 0.002)) {
          s.node.style.opacity = o.toFixed(3);
          s.lo = o;
        }
      }
      return busy;
    };

    // the per-frame loop only runs while the heading is on screen
    const onV = (v: number) => {
      vel = v;
      write();
    };
    let off: (() => void) | null = null;
    const start = () => {
      if (running) return;
      running = true;
      off = onVelocity(onV);
    };
    const stop = () => {
      running = false;
      off?.();
      off = null;
    };

    let played = false;
    const play = () => {
      if (played) return;
      played = true;
      entering = true;
      gsap.to(st, {
        k: 1,
        duration: 1.6,
        ease: "expo.out",
        stagger: 0.08,
        delay,
        onUpdate: () => {
          if (!running) write();
        },
        onComplete: () => {
          if (r >= n) entering = false;
        },
      });
      if (r < n) {
        // then the extra copies fold back onto the resting outline
        gsap.to(fold, {
          spread: 0,
          duration: 1.1,
          ease: "power3.inOut",
          delay: delay + 1.05,
          onUpdate: () => {
            if (!running) write();
          },
          onComplete: () => {
            entering = false;
          },
        });
      }
    };

    write();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            play();
            start();
          } else stop();
        }
      },
      { threshold: 0.01 },
    );
    io.observe(el);
    const ro = new ResizeObserver(() => {
      measure();
      st.forEach((s) => (s.lx = NaN));
      write();
    });
    ro.observe(el);

    return () => {
      io.disconnect();
      ro.disconnect();
      stop();
      gsap.killTweensOf(st);
      gsap.killTweensOf(fold);
      delete el.dataset.echo;
      for (const s of st) {
        s.node.style.transform = "";
        s.node.style.opacity = "";
      }
    };
  }, [n, r, delay, trail, restOpacity]);

  const copies = [];
  for (let i = 1; i <= n; i++) {
    copies.push(
      <span
        key={i}
        className="ed-echo-layer"
        aria-hidden="true"
        style={{
          ["--i" as string]: i,
          ["--ri" as string]: Math.min(i, r),
          ["--o" as string]: i > r ? 0 : baseOpacity(i, n, restOpacity),
        }}
      >
        {children}
      </span>,
    );
  }

  // one element type for the ref; the tag itself is whatever `as` says
  const Tag = as as "div";
  return (
    <Tag {...rest} ref={root as RefObject<HTMLDivElement>} className={className ? `ed-echo ${className}` : "ed-echo"}>
      {/* copies first so the fill paints over them */}
      {copies.reverse()}
      <span className="ed-echo-fill">{children}</span>
    </Tag>
  );
}

export default Echo;
