"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import { useRef, type ReactNode, type RefObject } from "react";
import { isPaused, onPause } from "./player";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

/*
  A block of an entry's words, moving as the lines of the About section do: the
  lines rise out of their masks as the entry arrives, and go on up out of them
  as it leaves. Coming back up the page it is the same the other way. In one
  column the words pass under the picture instead, so they only arrive.
  Paused, the lines are simply there or not. Reduced motion, or a phone: plain text.
*/

/** a phone, upright or on its side; the same query as in builds.css */
export const PHONE = "(max-width: 760px), (pointer: coarse) and (max-height: 500px)";
const MEDIA = { motion: "(prefers-reduced-motion: no-preference)", wide: "(min-width: 1001px)", phone: PHONE };

const IN = { yPercent: 0, duration: 0.9, ease: "power4.out", stagger: 0.08 };
const OUT = { duration: 0.45, ease: "power2.in", stagger: 0.04 };

export default function Rise({
  as = "p",
  className,
  children,
}: {
  as?: "p" | "h2";
  className?: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      gsap.matchMedia().add(MEDIA, ({ conditions }) => {
        if (!conditions?.motion || conditions.phone) return;
        let trigger: ScrollTrigger | undefined, move: gsap.core.Tween | undefined;
        const split = SplitText.create(el, {
          type: "lines",
          mask: "lines",
          linesClass: "ed-reveal-line",
          autoSplit: true,
          onSplit({ lines }) {
            trigger?.kill();
            const go = (vars: gsap.TweenVars) => {
              move = gsap.to(lines, { ...vars, overwrite: true });
              if (isPaused()) move.progress(1);
            };
            const rise = (from: number) => () => {
              gsap.set(lines, { yPercent: from });
              go(IN);
            };
            gsap.set(lines, { yPercent: 105 });
            trigger = ScrollTrigger.create({
              trigger: el,
              start: "top 80%",
              end: "bottom 12%",
              onEnter: rise(105),
              ...(conditions.wide
                ? {
                    onLeave: () => go({ yPercent: -105, ...OUT }),
                    onEnterBack: rise(-105),
                    onLeaveBack: () => go({ yPercent: 105, ...OUT }),
                  }
                : { once: true }),
            });
          },
        });
        const offPause = onPause((paused) => {
          if (paused) move?.progress(1);
        });
        return () => {
          offPause();
          trigger?.kill();
          split.revert();
        };
      });
    },
    { scope: root },
  );

  const Tag = as as "p";
  return (
    <Tag ref={root as RefObject<HTMLParagraphElement>} className={className}>
      {children}
    </Tag>
  );
}
