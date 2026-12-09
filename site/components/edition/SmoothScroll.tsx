"use client";

import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useEffect } from "react";
import { prefersReducedMotion, setLenis, useLenisInstance } from "./lenis";

gsap.registerPlugin(ScrollTrigger);

/*
  Smooth scroll for an edition page. Lenis runs on the window (no wrapper,
  no nested scroller), ticks from GSAP's ticker and feeds ScrollTrigger, so
  every scrubbed trigger on the page moves with the eased scroll.
  Not started under prefers-reduced-motion. Touch keeps native scrolling.
*/
export function SmoothScroll({ children }: { children?: React.ReactNode }) {
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const lenis = new Lenis({
      lerp: 0.09,
      wheelMultiplier: 0.9,
      syncTouch: false,
      autoRaf: false,
      anchors: { offset: 0, duration: 1.4, easing: (t: number) => 1 - Math.pow(1 - t, 4) },
      stopInertiaOnNavigate: true,
    });
    const raf = (time: number) => lenis.raf(time * 1000);
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    setLenis(lenis);
    return () => {
      gsap.ticker.remove(raf);
      gsap.ticker.lagSmoothing(500, 33);
      setLenis(null);
      lenis.destroy();
    };
  }, []);

  return <>{children}</>;
}

/** The page's Lenis instance, or null (reduced motion, or no SmoothScroll mounted). */
export function useLenis(): Lenis | null {
  return useLenisInstance();
}

export default SmoothScroll;
