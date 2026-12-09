"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import { useRef, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { prefersReducedMotion } from "./lenis";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

/*
  A line-mask reveal, played once when the block first comes into view:
  the text is split into lines, each line rises out of its own mask
  (yPercent 100 → 0, 0.9s power4.out, 0.08s apart). Lines are re-split when
  fonts load or the width changes, so the masks always match the layout.
  Reduced motion: a plain 0.6s fade.
*/

type Tag = "p" | "h1" | "h2" | "h3" | "div" | "span" | "blockquote" | "li";

export type RevealProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
  as?: Tag;
  /** seconds after the block enters view */
  delay?: number;
  className?: string;
  children: ReactNode;
};

export function Reveal({ as = "div", delay = 0, className, children, ...rest }: RevealProps) {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const trigger = { trigger: el, start: "top 88%", once: true };
      if (prefersReducedMotion()) {
        gsap.from(el, { autoAlpha: 0, duration: 0.6, ease: "power1.out", delay, scrollTrigger: trigger });
        return;
      }
      SplitText.create(el, {
        type: "lines",
        mask: "lines",
        linesClass: "ed-reveal-line",
        autoSplit: true,
        onSplit(self) {
          return gsap.from(self.lines, {
            yPercent: 100,
            duration: 0.9,
            ease: "power4.out",
            stagger: 0.08,
            delay,
            scrollTrigger: trigger,
          });
        },
      });
    },
    { scope: root },
  );

  const Tag = as as "div";
  return (
    <Tag {...rest} ref={root as RefObject<HTMLDivElement>} className={className ? `ed-reveal ${className}` : "ed-reveal"}>
      {children}
    </Tag>
  );
}

export default Reveal;
