"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/* Fades and lifts its child once, the first time it scrolls into view. With
   reduced motion, or before hydration, it simply shows. */
export default function FadeIn({
  as: Tag = "div",
  className,
  style,
  children,
}: {
  as?: "div" | "figure";
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.dataset.fade = "wait";
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          el.dataset.fade = "in";
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag ref={ref as never} className={className} style={style}>
      {children}
    </Tag>
  );
}
